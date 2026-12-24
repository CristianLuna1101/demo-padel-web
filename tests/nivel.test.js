// Tu nivel y los primeros pasos: que el nivel acierte y que nadie se quede atascado aprendiendo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBallState } from '../src/physics/PhysicsEngine.js';
import { AIController, skillAt } from '../src/entities/AIController.js';
import { Player } from '../src/entities/Player.js';
import { Lesson, STEPS } from '../src/game/Lesson.js';
import { Rating, levelOf, levelText } from '../src/game/Rating.js';
import { DT, play, repeatableRandom } from './ayuda.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const fresh = () => (store.clear(), new Rating());

// Puntos seguidos de alguien que juega a la fuerza `real`, contra la que elija `rival`.
function season(rating, real, points, rival = (r) => r.rivalForce) {
  let won = 0;
  for (let i = 0; i < points; i++) {
    const force = rival(rating);
    const strength = (f) => (f < 1 ? 1.4 * f : 1.4 + 0.6 * (f - 1));
    const wins = Math.random() < 1 / (1 + Math.exp(strength(force) - strength(real)));
    if (wins) won++;
    rating.point(wins, force);
  }
  return won / points;
}

test('el nivel encuentra al jugador en un par de sets, y a su nivel se gana algo más de la mitad', () => {
  repeatableRandom(4);
  // A quien es muy bueno le cuesta más: en los niveles altos cada escalón se nota menos.
  for (const [real, points, margin] of [[0.2, 80, 0.35], [0.9, 100, 0.35], [1.9, 300, 0.6]]) {
    const levels = [];
    let share = 0;
    for (let i = 0; i < 30; i++) {
      const r = fresh();
      season(r, real, points);
      levels.push(r.level);
      share += season(r, real, 200) / 30;
    }
    const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
    assert.ok(Math.abs(mean - levelOf(real)) < margin, `${levelOf(real)}: tras ${points} puntos, ${mean.toFixed(2)}`);
    assert.ok(share > 0.5 && share < 0.58, `gana el ${(share * 100).toFixed(0)} %`);
  }
});

test('también acierta jugando siempre en Fácil o en Difícil', () => {
  repeatableRandom(5);
  for (const force of [0, 2]) {
    const levels = Array.from({ length: 20 }, () => {
      const r = fresh();
      season(r, 1, 300, () => force);
      return r.level;
    });
    const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
    assert.ok(Math.abs(mean - 4) < 0.45, `contra fuerza ${force}: ${mean.toFixed(2)}`);
  }
});

test('el nivel va del 1 al 7, se guarda y aguanta datos estropeados', () => {
  const r = fresh();
  for (let i = 0; i < 400; i++) r.point(false, 0);
  assert.equal(r.level, 1);
  for (let i = 0; i < 900; i++) r.point(true, 2.4);
  assert.equal(r.level, 7);
  assert.equal(levelText(r.level), '7,0');
  assert.equal(new Rating().level, 7);
  for (const bad of ['', '{}', 'no', '{"level":"x"}', '{"level":99,"points":-3}', '{"level":null}']) {
    store.set('padel.nivel', bad);
    const s = new Rating();
    assert.deepEqual([s.level, s.points], [2, 0], bad);
  }
});

test('lo que cambia el nivel en un partido, y en dobles la mitad', () => {
  const r = fresh();
  assert.equal(r.change, 0);
  r.point(true, 0);
  const alone = r.level - 2;
  assert.ok(alone > 0.1 && r.change === Math.round(alone * 10) / 10);
  r.startMatch();
  assert.equal(r.change, 0);
  const d = fresh();
  d.point(true, 0, true);
  assert.ok(Math.abs(d.level - 2 - alone / 2) < 1e-9);
});

test('por debajo de Fácil la IA es más floja, pero sigue siendo válida', () => {
  const [low, easy] = [skillAt(-0.6), skillAt(0)];
  assert.ok(low.speed < easy.speed && low.speed > 0.4 && low.reaction > easy.reaction);
  for (const [k, v] of Object.entries(low)) for (const n of [v].flat()) if (typeof n === 'number') assert.ok(Number.isFinite(n) && n >= 0, `${k}: ${n}`);
  const ai = new AIController();
  ai.setForce(0.5);
  assert.equal(ai.skill.speed, skillAt(0.5).speed);
});

function lesson() {
  const player = new Player({ assist: true });
  const teams = { player: [player], ai: [] };
  const match = new Lesson();
  const ball = createBallState();
  match.prepareServe(ball, teams);
  return { match, ball, teams, player, wait: (until) => play(match, ball, teams, until) };
}

test('primeros pasos: hay que llegar a los dos círculos, y luego llegan las bolas', () => {
  const { match, player, wait } = lesson();
  assert.equal(match.state, 'MOVE');
  for (const spot of STEPS[0].spots) {
    assert.deepEqual(match.target, spot);
    Object.assign(player.pos, { x: spot.x, z: spot.z });
    wait(() => match.state === 'POINT_OVER');
    assert.equal(match.lastPoint.winner, 'player');
    wait(() => match.state !== 'POINT_OVER');
  }
  assert.equal(match.step, 1);
  assert.equal(match.state, 'FEED');
});

test('primeros pasos: quien falla todo acaba igual', () => {
  repeatableRandom(6);
  const { match, ball, player, wait } = lesson();
  for (const spot of STEPS[0].spots) {
    Object.assign(player.pos, { x: spot.x, z: spot.z });
    wait(() => match.state === 'POINT_OVER');
    wait(() => match.state !== 'POINT_OVER');
  }
  const seen = [];
  for (let i = 0; i < 40 && !match.finished; i++) {
    if (match.state === 'SERVE_WAIT') match.startServe(ball, { power: 1, aim: { x: 0, z: -9 } });
    wait(() => match.state === 'POINT_OVER' || match.finished);
    if (match.finished) break;
    seen.push(`${match.step} ${match.lastPoint.winner}`);
    wait(() => match.state !== 'POINT_OVER' || match.finished);
  }
  assert.ok(match.finished, seen.join(', '));
  assert.equal(seen.filter((s) => s === '1 ai').length, 5);
  assert.equal(seen.filter((s) => s === '2 ai').length, 5);
});
