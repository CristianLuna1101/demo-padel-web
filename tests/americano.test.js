// Americano: que cada uno juegue una vez con cada uno, que las cuentas salgan y que las rondas se sucedan pase lo que pase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/Room.js';
import { TICK } from '../server/OnlineMatch.js';
import { createBallState } from '../src/physics/PhysicsEngine.js';
import { Americano } from '../src/game/Americano.js';
import { MatchManager } from '../src/game/MatchManager.js';
import { ROUND_POINTS, RoundScore, validRoundPoints } from '../src/game/Scoring.js';
import { FakeSocket, wait } from './ayuda.js';

const NAMES = ['Ana', 'Beto', 'Carla', 'Dani'];

test('en tres rondas cada uno juega una vez con cada uno, y los puntos se suman bien', () => {
  const cup = new Americano(NAMES.map((name) => ({ name })));
  const mates = Object.fromEntries(NAMES.map((n) => [n, []]));
  for (const points of [{ player: 9, ai: 7 }, { player: 4, ai: 12 }, { player: 8, ai: 8 }]) {
    assert.equal(cup.isOver, false);
    for (const p of cup.people) mates[p.name].push(cup.pairing(p).mate.name);
    cup.finish(points);
  }
  assert.ok(cup.isOver);
  for (const [name, list] of Object.entries(mates)) assert.equal(new Set([name, ...list]).size, 4, `${name}: ${list}`);
  const { table } = cup;
  assert.equal(table.reduce((sum, r) => sum + r.total, 0), 2 * 48, 'cada punto lo suman dos personas');
  assert.deepEqual(table.map((r) => [r.place, r.person.name, r.total]), [[1, 'Beto', 29], [2, 'Dani', 27], [3, 'Ana', 21], [4, 'Carla', 19]]);
  cup.finish({ player: 16, ai: 0 });
  assert.equal(cup.results.length, 3, 'después de la última no se suma nada');
});

test('con los mismos puntos va delante quien ha ganado más rondas, y si no, comparten puesto', () => {
  const cup = new Americano(NAMES.map((name) => ({ name })));
  cup.finish({ player: 8, ai: 8 });
  assert.deepEqual(cup.table.map((r) => r.place), [1, 1, 1, 1]);
  cup.finish({ player: 10, ai: 6 });
  cup.finish({ player: 6, ai: 10 });
  assert.deepEqual(cup.table.map((r) => [r.place, r.total, r.wins]), [[1, 28, 2], [2, 24, 1], [2, 24, 1], [4, 20, 0]]);
});

test('una ronda dura los puntos justos, puede empatar y los cuatro sacan lo mismo', () => {
  for (const total of ROUND_POINTS) {
    const seats = ['p0', 'p1', 'a0', 'a1'].map((name) => ({ name, human: true, pos: { x: 0, y: 0, z: 0 } }));
    const teams = { player: seats.slice(0, 2), ai: seats.slice(2) };
    const match = new MatchManager({ points: total, online: true });
    const ball = createBallState();
    const serves = {};
    for (let i = 0; i < total; i++) {
      assert.equal(match.isOver, false);
      match.prepareServe(ball, teams);
      assert.equal(match.bannerText.startsWith('Último punto'), i === total - 1);
      const { name } = match.serverOf(teams);
      serves[name] = (serves[name] ?? 0) + 1;
      match.state = 'RALLY';
      match.endPoint(i % 2 ? 'ai' : 'player', 'Prueba', 'winner');
    }
    assert.ok(match.isOver);
    assert.match(match.bannerText, /Fin de la ronda$/);
    assert.deepEqual(serves, { p0: total / 4, a0: total / 4, p1: total / 4, a1: total / 4 });
    assert.deepEqual([match.score.winner, match.score.setsText()], [null, `${total / 2}-${total / 2}`]);
  }
  const score = new RoundScore({ total: 16 });
  for (let i = 0; i < 16; i++) score.pointWon(i < 9 ? 'ai' : 'player');
  assert.deepEqual([score.winner, score.setsText('player'), score.setsText('ai'), score.tag], ['ai', '7-9', '9-7', 'Final']);
  for (const bad of ['16', 17, null, undefined, {}, Infinity]) assert.equal(validRoundPoints(bad), 16);
});

// Sala con americano ya empezado. play(a, b): acaba la ronda con esos puntos.
function cupRoom(people, bots = false) {
  const sockets = Array.from({ length: people }, () => new FakeSocket());
  const room = new Room(sockets[0], { deuce: 'golden', format: 'set', level: 'medium', name: NAMES[0] });
  room.configure(sockets[0].member, { mode: 'americano', bots, points: 24 });
  sockets.slice(1).forEach((ws, i) => room.join(ws, NAMES[i + 1]));
  const begin = () => {
    room.start();
    room.stop();
  };
  const play = (player, ai) => {
    const { match } = room.match;
    Object.assign(match.score.points, { player: player - 1, ai });
    match.state = 'RALLY';
    match.endPoint('player', 'Prueba', 'winner');
    room.step();
  };
  // Pasa el tiempo con todos delante de la pantalla.
  const pass = (seconds) => {
    for (let i = 0; i < seconds; i++) {
      wait(1);
      for (const m of room.present) room.input(m, { t: 'in', s: 1, d: TICK });
      room.check();
      room.stop();
    }
  };
  return { room, sockets, begin, play, pass };
}
const mateOf = (ws) => Object.entries(ws.start.seats).find(([seat]) => seat !== ws.start.you && seat[0] === ws.start.you[0])[1].name;

test('la sala: tres rondas con otra pareja cada vez, y al final otro americano', () => {
  const { room, sockets, begin, play, pass } = cupRoom(4);
  const [ana] = sockets;
  assert.deepEqual([ana.lobby.mode, ana.lobby.points, ana.lobby.canStart], ['americano', 24, true]);
  begin();
  assert.deepEqual([ana.start.cup, room.match.match.score.total], [{ round: 1, rounds: 3 }, 24]);
  const mates = [mateOf(ana)];
  play(15, 9);
  assert.deepEqual([ana.table.round, ana.table.over, ana.table.rows.find((r) => r.me).total], [1, false, 15]);
  const { mate } = ana.table.next;
  pass(10);
  assert.equal(ana.start.cup.round, 1, 'todavía es el descanso');
  pass(8);
  assert.equal(ana.start.cup.round, 2, 'la siguiente empieza sola');
  mates.push(mateOf(ana));
  assert.equal(mates[1], mate, 'con la pareja que se había dicho');
  for (const ws of sockets) assert.equal(room.seats[ws.start.you], ws.member, 'cada uno en su sitio nuevo');
  play(12, 12);
  for (const ws of sockets) room.requestRematch(ws.member);
  room.stop();
  assert.equal(ana.start.cup.round, 3, 'si todos están listos no se espera');
  mates.push(mateOf(ana));
  assert.equal(new Set(mates).size, 3);
  play(20, 4);
  assert.ok(sockets.every((ws) => ws.table.over && ws.table.next === null));
  assert.equal(ana.table.rows.reduce((sum, r) => sum + r.total, 0), 2 * 72);
  pass(30);
  assert.equal(ana.start.cup.round, 3, 'después del final no empieza nada solo');
  for (const ws of sockets) room.requestRematch(ws.member);
  room.stop();
  assert.equal(ana.start.cup.round, 1);
  play(24, 0);
  assert.deepEqual(ana.table.rows.map((r) => r.total), [24, 24, 0, 0], 'se cuenta de cero');
  room.close();
});

test('si alguien se va, un bot sigue con sus puntos; si vuelve en el descanso, ve la clasificación', () => {
  const { room, sockets, begin, play, pass } = cupRoom(3, true);
  const [ana, beto, carla] = sockets;
  begin();
  play(14, 10);
  const before = ana.table.rows.find((r) => r.name === 'Beto').total;
  // Beto recarga la página.
  const { member } = beto;
  beto.readyState = 3;
  room.lost(member);
  const back = new FakeSocket();
  room.comeBack(member, back);
  room.input(member, { t: 'in', s: 1, d: TICK });
  assert.equal(back.table.rows.find((r) => r.me).total, before);
  assert.equal(back.start.cup.round, 1);
  // Carla se va del todo.
  room.leave(carla.member);
  pass(20);
  assert.equal(ana.start.cup.round, 2);
  assert.ok(Object.values(ana.start.seats).some((s) => s.name === 'Carla (bot)' && s.bot));
  play(12, 12);
  const row = ana.table.rows.find((r) => r.name === 'Carla (bot)');
  assert.deepEqual([row.rounds.length, row.rounds[1]], [2, 12]);
  room.close();
});

test('en 2 contra 2 y 1 contra 1 no hay rondas ni clasificación', () => {
  for (const mode of ['1v1', '2v2']) {
    const { room, sockets } = cupRoom(2, true);
    room.configure(sockets[0].member, { mode });
    room.start();
    room.stop();
    assert.equal(sockets[0].start.cup, undefined);
    assert.equal(room.match.match.score.total, undefined);
    const { match } = room.match;
    match.score.setsWon.player = 1;
    match.state = 'MATCH_OVER';
    room.step();
    assert.equal(sockets[0].table, undefined);
    room.close();
  }
});
