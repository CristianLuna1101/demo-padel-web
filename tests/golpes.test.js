import test from 'node:test';
import assert from 'node:assert/strict';
import { COURT } from '../src/config/constants.js';
import { createBallState, stepBall } from '../src/physics/PhysicsEngine.js';
import { planMiss, planShot, resolveShotType } from '../src/game/ShotPlanner.js';
import { DT, firstBounce, repeatableRandom } from './ayuda.js';

const between = (a, b) => a + Math.random() * (b - a);
const FROM = { flat: [0.4, 1.3], lob: [0.3, 1.3], drop: [0.5, 1.3], bandeja: [1.8, 2.5], remate: [1.9, 2.6] };

test('cada golpe pasa la red y bota dentro del campo contrario, desde los dos lados', () => {
  repeatableRandom(2);
  for (const side of [1, -1]) {
    for (const [type, height] of Object.entries(FROM)) {
      let good = 0;
      const total = 250;
      for (let i = 0; i < total; i++) {
        const from = { x: between(-4, 4), y: between(...height), z: side * between(type === 'drop' ? 2 : 3, 8.5) };
        const aim = { x: between(-3.8, 3.8), z: -side * between(4, 8.8) };
        const shot = planShot(type, from, aim, between(0, 1), side);
        const b = firstBounce(createBallState, from, shot.vel, shot.spin);
        if (b && !b.touched.length && b.z * side < 0 && Math.abs(b.x) <= COURT.HALF_WIDTH) good++;
      }
      assert.ok(good / total > 0.97, `${type} desde el lado ${side}: ${good} de ${total}`);
    }
  }
});

test('un golpe fallado acaba en la red o fuera, nunca dentro', () => {
  repeatableRandom(4);
  for (const kind of ['net', 'out']) {
    for (let i = 0; i < 200; i++) {
      const from = { x: between(-3, 3), y: between(0.6, 1.2), z: between(5, 8.5) };
      const shot = planMiss(kind, 'flat', from, { x: between(-3, 3), z: -7 }, between(0, 1), 1);
      const b = firstBounce(createBallState, from, shot.vel, shot.spin);
      assert.ok(!b || b.touched.length || b.z > 0 || Math.abs(b.x) > COURT.HALF_WIDTH, `${kind}: bota en ${JSON.stringify(b)}`);
    }
  }
});

test('la altura de la bola y la carga deciden entre golpe, bandeja y remate', () => {
  assert.equal(resolveShotType('flat', 1, 1, 3), 'flat');
  assert.equal(resolveShotType('flat', 2, 0.3, 3), 'bandeja');
  assert.equal(resolveShotType('flat', 2, 0.8, 3), 'remate');
  assert.equal(resolveShotType('flat', 2.3, 1, 3), 'kill');
  assert.equal(resolveShotType('lob', 2.3, 1, 3), 'lob');
});

test('la bola nunca atraviesa la red ni el cristal del fondo', () => {
  repeatableRandom(6);
  for (let i = 0; i < 2000; i++) {
    const ball = createBallState();
    Object.assign(ball.pos, { x: between(-4.5, 4.5), y: between(0.3, 2.5), z: between(1, 9.5) });
    Object.assign(ball.vel, { x: between(-10, 10), y: between(-4, 6), z: between(-28, 28) });
    let prev = { ...ball.pos };
    for (let t = 0; t < 3 && ball.active; t += DT) {
      const events = stepBall(ball, DT);
      const p = ball.pos;
      const crossed = prev.z * p.z < 0 && Math.abs(p.x) < COURT.HALF_WIDTH && Math.max(prev.y, p.y) < 0.8;
      assert.ok(!crossed || events.length, `atraviesa la red en ${JSON.stringify(p)}`);
      assert.ok(Math.abs(p.z) <= COURT.HALF_LENGTH || p.y > COURT.GLASS.BACK.HEIGHT - 0.6 || Math.abs(p.x) > COURT.HALF_WIDTH, `atraviesa el fondo en ${JSON.stringify(p)}`);
      assert.ok([p.x, p.y, p.z].every(Number.isFinite) && p.y > -0.05);
      prev = { ...p };
    }
  }
});
