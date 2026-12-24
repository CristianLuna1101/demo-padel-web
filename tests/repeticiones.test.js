// Repeticiones: que la cinta guarde el punto como fue, y que solo se vuelva a ver lo que merece la pena.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PointTape, TAIL, interest, sample } from '../src/game/PointTape.js';
import { Replays } from '../src/scene/Replays.js';

const MESH = { aimMarker: { visible: true }, update() {} };
const POINT = { winner: 'player', kind: 'winner', type: 'point', rally: 6, out: false };

// Graba `seconds` segundos a `fps`, con la bola y el jugador avanzando un metro por segundo.
function record(tape, seconds, fps = 60) {
  const from = tape.time;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const t = tape.time - from;
    tape.pose(MESH, { x: t, z: 5 }, { x: 0, z: -t });
    tape.frame(1 / fps, { x: t, y: 1, z: -t });
  }
}

test('la cinta guarda entre 50 y 100 fotos por segundo, o todas si la pantalla va más lenta', () => {
  for (const fps of [30, 60, 75, 90, 120, 144, 165, 240]) {
    const tape = new PointTape();
    record(tape, 5, fps);
    const each = tape.frames.length / 5;
    assert.ok(each <= 101 && each >= Math.min(fps, 50) - 1, `a ${fps} fps guarda ${each} por segundo`);
  }
});

test('de un peloteo larguísimo se guarda solo el final', () => {
  const tape = new PointTape();
  record(tape, 45);
  const { frames } = tape.cut(POINT);
  const length = frames.at(-1).t - frames[0].t;
  assert.ok(length > 19 && length <= 20.1, `${length} s`);
  assert.equal(tape.frames.length, 0);
});

test('cada golpe y cada bote queda en su momento', () => {
  const tape = new PointTape();
  record(tape, 1);
  const pos = { x: 1, y: 0.9, z: 2 };
  tape.event('hit', pos, 20, 'smash');
  pos.x = 99;
  record(tape, 0.5);
  tape.event('floor', { x: 0, y: 0, z: -3 }, 9);
  record(tape, 0.5);
  const { events } = tape.cut(POINT);
  assert.deepEqual(events.map((e) => [e.kind, +e.t.toFixed(2), e.pos.x, e.shot]), [['hit', 1.02, 1, 'smash'], ['floor', 1.52, 0, undefined]]);
});

test('se puede volver a cualquier momento de la cinta', () => {
  const tape = new PointTape();
  record(tape, 3);
  const clip = tape.cut(POINT);
  for (const t of [0.5, 1.234, 2.9]) {
    const { ball, players } = sample(clip, t);
    const at = t - 1 / 60;
    assert.ok(Math.abs(ball.x - at) < 1e-6 && Math.abs(ball.z + at) < 1e-6, `bola en ${t}`);
    assert.ok(Math.abs(players.get(MESH).pos.x - at) < 1e-6 && Math.abs(players.get(MESH).aim.z + at) < 1e-6, `jugador en ${t}`);
  }
  assert.deepEqual(sample(clip, -5).ball, clip.frames[0].ball);
  assert.deepEqual(sample(clip, 50).ball, clip.frames.at(-1).ball);
});

test('el gesto del golpe se adelanta y no se deshace hacia atrás al acabar', () => {
  const tape = new PointTape();
  const swings = [0, 0, 0.2, 0.6, 1, 0, 0];
  for (const swing of swings) {
    tape.pose(MESH, { x: 0, z: 5 }, { x: 0, z: 0 }, swing, 0.5, 'backhand', 'smash');
    tape.frame(0.1, { x: 0, y: 1, z: 0 });
  }
  const clip = tape.cut(POINT);
  const swing = (t, lead) => +sample(clip, t, lead).players.get(MESH).swing.toFixed(2);
  assert.equal(swing(0.35), 0.4);
  assert.equal(swing(0.15, 0.2), 0.4);
  assert.equal(swing(0.55), 1);
  assert.equal(swing(0.65), 0);
  assert.equal(sample(clip, 0.35).players.get(MESH).charge, 0);
});

test('vale más un peloteo largo, un golpe ganador o una bola que se va por 3 que un fallo', () => {
  const worth = (more) => interest({ ...POINT, ...more });
  assert.equal(worth({ kind: 'double', rally: 0 }), 0);
  assert.ok(worth({ kind: 'error' }) < worth({ winner: 'ai' }));
  assert.ok(worth({ winner: 'ai' }) < worth({}));
  assert.ok(worth({}) < worth({ out: true }));
  assert.ok(worth({}) < worth({ type: 'set' }) && worth({ type: 'set' }) < worth({ type: 'match' }));
  assert.ok(worth({ rally: 4 }) < worth({ rally: 12 }));
  assert.equal(worth({ rally: 16 }), worth({ rally: 60 }));
  for (const kind of ['winner', 'ace', 'error', 'double']) for (const type of ['point', 'game', 'set', 'match']) assert.ok(Number.isFinite(worth({ kind, type })), `${kind} ${type}`);
});

// Un punto entero, desde el saque hasta un poco después de acabar. Devuelve el que se propone repetir ya, si lo hay.
function playPoint(replays, point, over = 'POINT_OVER') {
  let shown = null;
  const run = (seconds, state) => {
    for (let i = 0; i < seconds * 60; i++) {
      replays.pose(MESH, { x: 0, z: 5 }, { x: 0, z: 0 });
      const clip = replays.track(1 / 60, { x: 0, y: 1, z: 0 }, state, point);
      assert.ok(!clip || !shown, 'se propone una sola vez');
      shown ??= clip;
    }
  };
  run(0.5, 'SERVE_WAIT');
  run(3, 'RALLY');
  run(TAIL + 1, over);
  return shown;
}

// Cuántos puntos iguales hacen falta para que salga una repetición.
function pointsUntilReplay(replays, point) {
  for (let i = 1; i < 60; i++) if (playPoint(replays, point)) return i;
  return Infinity;
}

test('se repiten solos los mejores puntos, y nunca dos casi seguidos', () => {
  const replays = new Replays({ impacts: {} });
  const great = { ...POINT, rally: 14 };
  assert.equal(playPoint(replays, { ...POINT, rally: 3 }), null);
  const clip = playPoint(replays, great);
  assert.equal(clip.point, great);
  assert.ok(Math.abs(clip.end - 3) < 0.05 && Math.abs(clip.frames.at(-1).t - 3 - TAIL) < 0.05, `acaba en ${clip.end}`);
  const next = pointsUntilReplay(replays, great);
  assert.ok(next > 4 && next < 10, `otro muy bueno se repite a los ${next} puntos`);
  const good = pointsUntilReplay(replays, { ...POINT, rally: 6 });
  assert.ok(good > 10 && good < 25, `uno solo bueno, a los ${good} puntos`);
  assert.equal(pointsUntilReplay(replays, { ...POINT, kind: 'error', rally: 4 }), Infinity);
  assert.equal(playPoint(replays, great, 'MATCH_OVER'), null);
});

test('si se quitan no sale ninguno, pero el mejor del partido se guarda igual', () => {
  const replays = new Replays({ impacts: {} });
  replays.toggle();
  assert.equal(replays.auto, false);
  const best = { ...POINT, rally: 15 };
  for (const rally of [3, 9]) assert.equal(playPoint(replays, { ...POINT, rally }), null);
  assert.equal(playPoint(replays, best), null);
  assert.equal(playPoint(replays, { ...POINT, rally: 5, type: 'match' }, 'MATCH_OVER'), null);
  assert.equal(replays.best.point, best);
  replays.reset();
  assert.equal(replays.best, null);
  assert.equal(replays.track(1 / 60, { x: 0, y: 1, z: 0 }, 'POINT_OVER', best), null);
});
