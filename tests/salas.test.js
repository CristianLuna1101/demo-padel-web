import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, rooms } from '../server/Room.js';
import { OnlineMatch, TICK } from '../server/OnlineMatch.js';
import { cleanLook, unpackLook } from '../src/config/look.js';
import { PHRASES, PHRASES_FOR, SAY_LIMIT } from '../src/config/phrases.js';
import { FakeSocket, repeatableRandom, wait } from './ayuda.js';

// Salas del modo online con conexiones simuladas y el reloj adelantado, sin red.

function newRoom(people, config, options = {}) {
  const sockets = Array.from({ length: people }, () => new FakeSocket());
  const room = new Room(sockets[0], { deuce: 'golden', format: 'set', level: 'medium', name: 'Ana', ...options });
  if (config) room.configure(sockets[0].member, config);
  sockets.slice(1).forEach((ws, i) => room.join(ws, ['Beto', 'Carla', 'Dani'][i]));
  return [room, ...sockets];
}

const cut = (room, ws) => {
  const { member } = ws;
  ws.readyState = 3;
  room.lost(member);
  return member;
};
const comeBack = (room, member) => {
  const ws = new FakeSocket();
  room.comeBack(member, ws);
  room.input(member, { t: 'in', s: 1, d: TICK });
  return ws;
};

test('crear una sala, entrar, cambiar las reglas y empezar', () => {
  const [room, ana, beto] = newRoom(2);
  assert.match(room.code, /^[A-Z]{4}$/);
  assert.equal(beto.lobby.canStart, true);
  room.configure(beto.member, { format: 'short' });
  assert.equal(room.format, 'set', 'solo el anfitrión cambia las reglas');
  room.configure(ana.member, { format: 'short', deuce: 'star' });
  assert.deepEqual([beto.lobby.format, beto.lobby.deuce], ['short', 'star']);
  room.configure(ana.member, { format: 'raro', deuce: 'constructor' });
  assert.deepEqual([room.format, room.deuce], ['short', 'star']);
  room.start();
  assert.deepEqual([ana.start.you, beto.start.you], ['p0', 'a0']);
  assert.equal(room.match.match.score.format, 'short');
  room.close();
  assert.equal(rooms.has(room.code), false);
});

test('los nombres repetidos llevan número y nadie se puede llamar Bot', () => {
  const [room, , beto] = newRoom(2);
  room.rename(beto.member, 'ana');
  assert.equal(beto.member.name, 'ana 2');
  room.rename(beto.member, 'Bot 3');
  assert.equal(beto.member.name, 'ana 2');
  room.rename(beto.member, `  Un\u0000 nombre   larguísimo de verdad `);
  assert.equal(beto.member.name, 'Un nombre larguí');
  room.close();
});

test('cada uno ve a los demás con el aspecto que han elegido, y los bots llevan uno cualquiera', () => {
  const [room, ana, beto] = newRoom(2, { mode: '2v2', bots: true }, { look: '43202111317a0b' });
  // Beto tiene abierta la versión de antes de los dorsales.
  room.rename(beto.member, 'Beto', '165011025260');
  room.start();
  room.stop();
  const looks = () => Object.fromEntries(Object.entries(ana.start.seats).map(([seat, { look }]) => [seat, look]));
  assert.deepEqual([looks().p0, looks().a0], ['43202111317a0b00', '1650110252600000']);
  assert.deepEqual(beto.start.seats, ana.start.seats);
  for (const look of Object.values(looks())) assert.equal(cleanLook(look), look);
  for (const bot of ['p1', 'a1']) assert.equal(unpackLook(looks()[bot]).shirtColor, 0, 'los bots llevan el color de su equipo');
  const member = cut(room, beto);
  assert.equal(ana.notice.look, '1650110252600000', 'el bot que le sustituye lleva su aspecto');
  const back = comeBack(room, member);
  assert.equal(back.start.seats.a0.look, '1650110252600000');
  room.close();
});

test('los mensajes rápidos llegan a todos, con freno y solo si son de la lista', () => {
  const [room, ana, beto] = newRoom(2);
  const said = [];
  ana.send = (data) => JSON.parse(data).t === 'say' && said.push(JSON.parse(data));
  room.say(beto.member, 0);
  assert.equal(said.length, 0, 'en la sala de espera no');
  room.start();
  room.stop();
  room.say(beto.member, 1);
  assert.deepEqual(said, [{ t: 'say', seat: 'a0', n: 1 }]);
  assert.equal(beto.say.n, 1, 'también le llega a quien lo manda');
  room.say(beto.member, 2);
  assert.equal(said.length, 1, 'dos seguidos no');
  wait(20);
  for (const n of ['length', 'constructor', -1, 99, 1.5, null, undefined, {}]) room.say(beto.member, n);
  assert.equal(said.length, 1);
  for (let i = 0; i < 12; i++) {
    room.say(beto.member, 3);
    wait(1);
  }
  assert.equal(said.length, 1 + SAY_LIMIT.COUNT, 'y como mucho unos pocos cada rato');
  room.close();
  for (const list of Object.values(PHRASES_FOR)) {
    assert.equal(new Set(list).size, 9);
    assert.ok(list.every((n) => PHRASES[n]));
  }
});

test('1 contra 1: si a uno se le corta, el otro espera, y al volver se repite el punto', () => {
  const [room, ana, beto] = newRoom(2);
  room.start();
  room.stop();
  room.match.match.startServe(room.match.ball);
  const member = cut(room, beto);
  assert.deepEqual([room.paused, ana.wait.name], [true, 'Beto']);
  const back = comeBack(room, member);
  assert.equal(room.paused, false);
  assert.equal(back.start.back, true);
  assert.match(ana.resume.msg, /Beto ha vuelto: se repite el punto/);
  assert.equal(room.match.match.state, 'SERVE_WAIT');
  room.close();
});

test('1 contra 1: si no vuelve en 2 minutos, la partida termina', () => {
  const [room, ana, beto] = newRoom(2);
  room.start();
  room.stop();
  cut(room, beto);
  wait(110);
  room.input(ana.member, { t: 'in', s: 1, d: TICK });
  room.check();
  assert.ok(rooms.has(room.code));
  wait(15);
  room.input(ana.member, { t: 'in', s: 2, d: TICK });
  room.check();
  assert.match(ana.left.msg, /Beto no ha vuelto/);
  assert.equal(rooms.has(room.code), false);
});

test('2 contra 2: un bot juega por quien se va y le devuelve el sitio', () => {
  const [room, ana, beto, carla] = newRoom(3, { mode: '2v2', bots: true });
  room.start();
  room.stop();
  const seat = room.seatOf(carla.member);
  const member = cut(room, carla);
  assert.equal(room.match.isBot(seat), true);
  assert.equal(room.paused, false);
  assert.match(ana.notice.msg, /juega un bot hasta que vuelva/);
  comeBack(room, member);
  assert.equal(room.match.isBot(seat), false);
  assert.equal(beto.notice.msg, 'Carla ha vuelto');
  room.close();
});

test('si se va el anfitrión antes de empezar, la sala pasa a otro', () => {
  const [room, ana, beto] = newRoom(2);
  room.leave(ana.member);
  assert.equal(room.host, beto.member);
  assert.match(beto.info.msg, /Ahora la sala es tuya/);
  room.close();
});

// ---------- El partido en el servidor ----------
const input = (extra) => ({ t: 'in', s: 1, d: TICK, mx: 0, mz: 0, ax: 2, az: -5, ht: 'flat', ...extra });
function run(match, until, seconds = 30) {
  for (let i = 0; i < seconds / TICK && !until(); i++) match.step();
  return until();
}

test('solo saca quien tiene el saque, con la fuerza que manda y donde apunta', () => {
  repeatableRandom(16);
  const m = new OnlineMatch({});
  m.serve('a0', 1);
  m.step();
  assert.equal(m.match.state, 'SERVE_WAIT');
  m.pushInput('p0', input());
  m.serve('p0', 0.4);
  m.step();
  assert.deepEqual([m.match.state, m.match.serve.power], ['SERVE_BOUNCE', 0.4]);
  m.pushInput('p0', input({ s: 2, ax: -3, az: -3.5 }));
  run(m, () => m.match.state === 'RALLY' && m.ball.bounces > 0);
  assert.ok(Math.abs(m.ball.pos.x + 3) < 0.7 && Math.abs(m.ball.pos.z + 3.5) < 0.8, JSON.stringify(m.ball.pos));
});

test('fuerzas raras y navegadores antiguos: el saque sale normal', () => {
  for (const [power, used] of [[undefined, 0.3], [null, 0.3], ['x', 0.3], [NaN, 0.3], [1e9, 1], [-3, 0]]) {
    const m = new OnlineMatch({});
    m.serve('p0', power);
    m.step();
    assert.equal(m.match.serve.power, used, String(power));
  }
});

test('a los 20 segundos el saque sale solo', () => {
  const m = new OnlineMatch({});
  run(m, () => m.match.state !== 'SERVE_WAIT', 19.5);
  assert.equal(m.match.state, 'SERVE_WAIT');
  assert.ok(run(m, () => m.match.state !== 'SERVE_WAIT', 1));
});

test('da igual que los controles lleguen uno a uno o a ráfagas', () => {
  const travelled = (burst) => {
    const m = new OnlineMatch({});
    m.match.state = 'RALLY';
    const { pos } = m.members.p0;
    const from = pos.x;
    for (let i = 1; i <= 60; i++) {
      if (i % burst === 0) for (let k = 0; k < burst; k++) m.pushInput('p0', input({ s: i - burst + k + 1, mx: -1 }));
      m.step();
    }
    assert.equal(m.state.p0.ack, 60);
    return from - pos.x;
  };
  const steady = travelled(1);
  assert.ok(Math.abs(steady - 5) < 0.01, `${steady} m en un segundo`);
  for (const burst of [4, 12]) assert.ok(Math.abs(travelled(burst) - steady) < 0.01, `ráfagas de ${burst}`);
});

test('nadie corre más por mandar más controles', () => {
  const m = new OnlineMatch({});
  m.match.state = 'RALLY';
  const { pos } = m.members.p0;
  let run = 0;
  for (let i = 1; i <= 180; i++) {
    const { x } = pos;
    // Diez veces más movimiento del que toca, siempre de un lado a otro.
    for (let k = 0; k < 10; k++) m.pushInput('p0', input({ s: i * 10 + k, mx: Math.floor(i / 40) % 2 ? 1 : -1 }));
    m.step();
    run += Math.abs(pos.x - x);
  }
  assert.ok(run <= 5 * (3 + 0.5) + 0.01, `${run} m en 3 segundos`);
  assert.ok(m.state.p0.queue.length < 20, 'sin retardo acumulado');
});

test('contra un desconocido, quien no toca nada deja la partida', () => {
  const [room, ana, beto] = newRoom(2, null, { quick: true });
  room.start();
  room.match.tick = 44 / TICK;
  room.check();
  assert.equal(ana.left, undefined);
  room.input(ana.member, input({ mx: 1 }));
  room.match.step();
  room.match.tick = 50 / TICK;
  room.check();
  assert.match(beto.left.msg, /Has estado fuera/);
  assert.match(ana.left.msg, /Beto no ha vuelto/);
  assert.equal(rooms.size, 0);
});
