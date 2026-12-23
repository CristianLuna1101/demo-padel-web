import test from 'node:test';
import assert from 'node:assert/strict';
import { createBallState, stepBall } from '../src/physics/PhysicsEngine.js';
import { planShot } from '../src/game/ShotPlanner.js';
import { DRILLS, Practice } from '../src/game/Practice.js';
import { AIController } from '../src/entities/AIController.js';
import { Player } from '../src/entities/Player.js';
import { DT, play, repeatableRandom } from './ayuda.js';

function drill(id, best) {
  const player = new Player();
  const teams = { player: [player], ai: DRILLS[id].coach ? [new AIController('coach')] : [] };
  const match = new Practice(id, best);
  const ball = createBallState();
  match.prepareServe(ball, teams);
  return { match, ball, teams, player };
}

// El jugador golpea la bola donde esté con ese tipo de golpe, y se espera a que acabe.
function hit({ match, ball, teams, player }, type, aim) {
  const shot = planShot(type, ball.pos, aim, 0.4, 1);
  Object.assign(ball, { spin: shot.spin, bounces: 0, walls: 0, lastWall: null, lastHitBy: 'player' });
  Object.assign(ball.vel, shot.vel);
  player.lastShot = type;
  match.update(DT, ball, stepBall(ball, DT), true, false, teams);
  play(match, ball, teams, () => match.state === 'POINT_OVER');
}

const launched = (d) => play(d.match, d.ball, d.teams, () => d.match.state === 'RALLY');

test('la máquina lanza todas las bolas a tu campo, sin tocar la red', () => {
  repeatableRandom(8);
  for (const id of Object.keys(DRILLS).filter((k) => !DRILLS[k].serve)) {
    for (let i = 0; i < 60; i++) {
      const d = drill(id);
      launched(d);
      const touched = [];
      while (!d.ball.bounces && d.ball.active) touched.push(...stepBall(d.ball, DT).filter((e) => e !== 'floor'));
      assert.ok(d.ball.pos.z > 0.5 && !touched.length, `${id}: bota en z ${d.ball.pos.z.toFixed(1)} ${touched}`);
    }
  }
});

test('un golpe bueno suma a la racha y uno que no es el del ejercicio la corta', () => {
  repeatableRandom(10);
  const d = drill('globo', 5);
  for (let i = 1; i <= 3; i++) {
    launched(d);
    play(d.match, d.ball, d.teams, () => d.ball.bounces === 1 && d.ball.pos.y > 0.6);
    hit(d, 'lob', { x: 1, z: -8 });
    assert.deepEqual([d.match.streak, d.match.lastPoint.winner], [i, 'player']);
  }
  launched(d);
  play(d.match, d.ball, d.teams, () => d.ball.bounces === 1 && d.ball.pos.y > 0.6);
  hit(d, 'flat', { x: 1, z: -7 });
  assert.deepEqual([d.match.streak, d.match.good, d.match.total, d.match.best], [0, 3, 4, 5]);
  assert.match(d.match.bannerText, /globo/);
});

test('si se escapa la bola cuenta como mala y sale otra', () => {
  repeatableRandom(12);
  const d = drill('golpe');
  launched(d);
  assert.ok(play(d.match, d.ball, d.teams, () => d.match.state === 'POINT_OVER'));
  assert.deepEqual([d.match.total, d.match.good], [1, 0]);
  assert.ok(launched(d));
});

test('acertar en el círculo es una diana', () => {
  repeatableRandom(14);
  const d = drill('saque');
  for (let i = 0; i < 12; i++) {
    play(d.match, d.ball, d.teams, () => d.match.state === 'SERVE_WAIT');
    d.match.startServe(d.ball, { power: 0.2, aim: d.match.target });
    play(d.match, d.ball, d.teams, () => d.match.state === 'POINT_OVER');
  }
  assert.ok(d.match.bulls >= 9 && d.match.good >= d.match.bulls, `${d.match.bulls} dianas de ${d.match.total}`);
});
