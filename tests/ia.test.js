import test from 'node:test';
import assert from 'node:assert/strict';
import { AIController } from '../src/entities/AIController.js';
import { createBallState } from '../src/physics/PhysicsEngine.js';
import { planShot } from '../src/game/ShotPlanner.js';
import { DT, repeatableRandom } from './ayuda.js';

const FROM = { x: 0, y: 1, z: 7 };
const BALLS = {
  globo: ['lob', { x: 3, z: -8.5 }],
  corta: ['flat', { x: 3.6, z: -3.6 }],
  profunda: ['flat', { x: 3.8, z: -8 }],
  alCentro: ['flat', { x: 0, z: -7 }],
};

// Le manda una bola a la IA, colocada en su sitio, y devuelve cuánto se la esperaba (0 a 1).
function send(ai, name) {
  const [type, aim] = BALLS[name];
  const shot = planShot(type, FROM, aim, 0.4, 1);
  const ball = createBallState();
  Object.assign(ball.pos, FROM);
  Object.assign(ball.vel, shot.vel);
  ball.spin = shot.spin;
  ball.lastHitBy = 'player';
  Object.assign(ai.pos, { x: 0, z: -7.5 });
  ai.update(DT, ball, FROM);
  ball.lastHitBy = 'ai';
  ai.update(DT, ball, FROM);
  return ai.expected;
}
const sendAll = (ai, names) => names.map((name) => send(ai, name));
const repeat = (names, times) => Array.from({ length: times }, () => names).flat();

test('la IA se espera la bola que le repites, más cuanto mejor es', () => {
  repeatableRandom(11);
  for (const name of ['globo', 'corta', 'profunda']) {
    const [easy, medium, hard] = ['easy', 'medium', 'hard'].map((level) => sendAll(new AIController(level), repeat([name], 9)));
    assert.equal(hard[0], 0, `${name}: la primera la pilla por sorpresa`);
    assert.ok(hard.at(-1) > 0.8, `${name} en Difícil: ${hard.at(-1)}`);
    assert.ok(medium.at(-1) > 0.5 && medium.at(-1) < hard.at(-1), `${name} en Medio: ${medium.at(-1)}`);
    assert.equal(Math.max(...easy), 0, `${name} en Fácil`);
  }
});

test('variar las bolas la vuelve a sorprender, y la que va a donde está no cuenta', () => {
  repeatableRandom(12);
  const hard = () => new AIController('hard');
  assert.equal(Math.max(...sendAll(hard(), repeat(['globo', 'corta', 'profunda'], 5))), 0);
  const ai = hard();
  sendAll(ai, repeat(['corta'], 9));
  assert.equal(send(ai, 'globo'), 0);
  assert.equal(Math.max(...sendAll(hard(), repeat(['alCentro'], 9))), 0);
});
