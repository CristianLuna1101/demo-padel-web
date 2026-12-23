import test from 'node:test';
import assert from 'node:assert/strict';
import { createBallState, resetContacts, stepBall } from '../src/physics/PhysicsEngine.js';
import { MatchManager } from '../src/game/MatchManager.js';
import { TeamCoordinator } from '../src/game/TeamCoordinator.js';
import { AIController } from '../src/entities/AIController.js';
import { MirroredAI } from '../src/entities/MirroredAI.js';
import { Player } from '../src/entities/Player.js';
import { DT, play, repeatableRandom } from './ayuda.js';

const WIDE = { x: 3.6, z: -6 };

function newMatch(options) {
  const ball = createBallState();
  const teams = { player: [new Player()], ai: [new AIController('medium')] };
  const match = new MatchManager(options);
  match.prepareServe(ball, teams);
  return { match, ball, teams };
}

// Saca y espera a que termine: bote dentro (RALLY), falta, saque repetido o punto.
function serve({ match, ball, teams }, power, aim = WIDE) {
  match.startServe(ball, { power, aim });
  play(match, ball, teams, () => match.state === 'RALLY');
  play(match, ball, teams, () => match.state !== 'RALLY' || ball.bounces > 0);
  return match.state;
}

// Una bola golpeada por hitter en mitad de un punto, con los jugadores quietos: quién lo gana y por qué.
function rally(hitter, pos, vel) {
  const m = newMatch();
  m.match.state = 'RALLY';
  Object.assign(m.ball.pos, pos);
  Object.assign(m.ball.vel, vel);
  m.ball.active = true;
  resetContacts(m.ball);
  m.ball.lastHitBy = hitter;
  play(m.match, m.ball, m.teams, () => m.match.state !== 'RALLY');
  return { winner: m.match.lastPoint?.winner, kind: m.match.lastPoint?.kind, text: m.match.bannerText.split(' · ')[0] };
}

test('un saque flojo nunca es falta, se apunte donde se apunte', () => {
  repeatableRandom(3);
  for (let i = 0; i < 400; i++) {
    const m = newMatch();
    const aim = { x: (Math.random() - 0.5) * 12, z: -0.5 - Math.random() * 10 };
    assert.equal(serve(m, 0.3, aim), 'RALLY', JSON.stringify(aim));
    // Después de botar dentro tampoco puede dar en la reja.
    play(m.match, m.ball, m.teams, () => m.match.state !== 'RALLY');
    assert.equal(m.match.lastPoint?.winner, 'player', `${m.match.bannerText} apuntando a ${JSON.stringify(aim)}`);
  }
});

test('a toda fuerza falla a veces: hay segundo saque y, si también falla, punto del rival', () => {
  repeatableRandom(5);
  const seen = { FAULT: 0, double: 0, repeat: 0 };
  for (let i = 0; i < 400; i++) {
    const m = newMatch();
    const { match, ball, teams } = m;
    for (let tries = 0; tries < 20; tries++) {
      const before = match.serveTry;
      const state = serve(m, 1);
      if (state === 'RALLY') break;
      if (state === 'POINT_OVER') {
        assert.equal(before, 2, 'solo se pierde el punto con el segundo saque');
        assert.deepEqual([match.lastPoint.kind, match.lastPoint.winner], ['double', 'ai']);
        assert.equal(match.score.points.ai, 1);
        seen.double++;
        break;
      }
      const repeat = match.bannerText.startsWith('Toca la red');
      seen[repeat ? 'repeat' : 'FAULT']++;
      assert.equal(match.serveTry, repeat ? before : 2);
      assert.deepEqual(match.score.points, { player: 0, ai: 0 });
      play(match, ball, teams, () => match.state === 'SERVE_WAIT');
      assert.equal(match.server, 'player');
    }
  }
  assert.ok(seen.FAULT > 60 && seen.double > 10 && seen.repeat > 3, JSON.stringify(seen));
});

test('si nadie toca el saque es un saque directo', () => {
  repeatableRandom(9);
  const m = newMatch();
  assert.equal(serve(m, 0.5), 'RALLY');
  play(m.match, m.ball, m.teams, () => m.match.state === 'POINT_OVER');
  assert.deepEqual([m.match.lastPoint.kind, m.match.lastPoint.winner, m.match.stats.aces.player], ['ace', 'player', 1]);
});

test('cómo se gana y se pierde cada punto', () => {
  repeatableRandom(11);
  const cases = [
    ['botar dos veces', 'player', { x: 0, y: 1, z: 7 }, { x: 0.5, y: 5, z: -11 }, 'player', 'winner', 'Doble bote'],
    ['a la red', 'player', { x: 0, y: 0.7, z: 5 }, { x: 0, y: 0, z: -16 }, 'ai', 'error', 'Red'],
    ['al cristal sin botar', 'player', { x: 0, y: 1.2, z: 7 }, { x: 0, y: 5.5, z: -22 }, 'ai', 'error', 'Cristal directo'],
    ['a la reja sin botar', 'player', { x: 0, y: 1.2, z: 5 }, { x: 9, y: 4.5, z: -14 }, 'ai', 'error', 'Reja directa'],
    ['botar en tu propio campo', 'player', { x: 0, y: 1, z: 7 }, { x: 0, y: -1, z: -5 }, 'ai', 'error', 'Bote en campo propio'],
    ['la IA la deja en la red', 'ai', { x: 0, y: 0.7, z: -5 }, { x: 0, y: 0, z: 16 }, 'player', 'error', 'Red'],
  ];
  for (const [name, hitter, pos, vel, winner, kind, text] of cases) assert.deepEqual(rally(hitter, pos, vel), { winner, kind, text }, name);
});

test('partidos enteros entre máquinas: terminan y las estadísticas cuadran', () => {
  repeatableRandom(21);
  const middle = (list) => ({ x: list.reduce((s, m) => s + m.pos.x, 0) / list.length, y: 0, z: list.reduce((s, m) => s + m.pos.z, 0) / list.length });
  for (const [doubles, level, format, deuce] of [[false, 'easy', 'short', 'golden'], [false, 'hard', 'short', 'star'], [true, 'medium', 'short', 'advantage']]) {
    const player = [new MirroredAI(level)];
    const ai = [new AIController(level, { doubles })];
    if (doubles) {
      player.push(new MirroredAI(level));
      ai.push(new AIController(level, { doubles }));
      [player[0].homeLane, player[1].homeLane, ai[0].homeLane, ai[1].homeLane] = [1, -1, -1, 1];
    }
    const teams = { player, ai };
    const coordinators = doubles ? [new TeamCoordinator(1, player), new TeamCoordinator(-1, ai)] : [];
    const match = new MatchManager({ deuce, format });
    Object.defineProperty(match, 'humanServes', { get: () => false, set() {} });
    match.onNewPoint = () => coordinators.forEach((c) => c.newPoint());
    const ball = createBallState();
    match.prepareServe(ball, teams);
    for (let t = 0; t < 3600 && !match.isOver; t += DT) {
      const flight = match.serveInPlay && ball.bounces === 0;
      coordinators.forEach((c) => c.update(ball));
      const hits = { player: false, ai: false };
      if (!match.isServing) {
        for (const [team, list, rivals] of [['player', player, ai], ['ai', ai, player]]) {
          for (const m of list) if (!hits.player && !hits.ai) hits[team] = m.update(DT, ball, middle(rivals), !(flight && match.server !== team));
        }
      }
      match.update(DT, ball, stepBall(ball, DT), hits.player, hits.ai, teams);
    }
    const { stats, score } = match;
    assert.ok(match.isOver, `${level} no termina`);
    const total = stats.points.player + stats.points.ai;
    assert.equal(total, stats.winners.player + stats.winners.ai + stats.errors.player + stats.errors.ai + stats.doubles.player + stats.doubles.ai);
    assert.ok(total >= 16 && stats.longest > 1 && stats.time > 30, `${total} puntos`);
    assert.equal(score.winner, score.sets[0].player > score.sets[0].ai ? 'player' : 'ai');
  }
});
