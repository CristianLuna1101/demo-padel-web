// Los controles: quién lleva a cada jugador, qué hace cada tecla o botón del mando y hacia dónde va la bola sin ratón.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBallState } from '../src/physics/PhysicsEngine.js';
import { AIController } from '../src/entities/AIController.js';
import { Player } from '../src/entities/Player.js';
import { MatchManager } from '../src/game/MatchManager.js';
import { Rating } from '../src/game/Rating.js';
import { Controls } from '../src/input/Controls.js';
import { facesOf } from '../src/input/Gamepads.js';
import { Pilot } from '../src/input/Pilot.js';
import { DT } from './ayuda.js';

let pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
// Lo que hace el navegador al conectar o quitar un mando: avisar al juego.
let tell = null;
globalThis.addEventListener = (type, listener) => (tell = listener);
const plug = (...list) => {
  pads = list;
  tell();
};
const fakePad = (index, id = 'Xbox') => ({
  index,
  id,
  connected: true,
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
});

// Dos personas con sus controles, en mitad de un punto. served: con qué fuerza ha sacado cada una.
function people({ duo = true, swapped = false, touching = false } = {}) {
  const make = () => {
    const player = new Player();
    const state = { player, serving: null, pointOver: false, served: [] };
    state.pilot = new Pilot({
      player: () => player,
      playing: () => true,
      serving: () => state.serving,
      pointOver: () => state.pointOver,
      serve: () => state.served.push(player.charge),
    });
    return state;
  };
  const me = make();
  const mate = make();
  const lost = [];
  const onPads = (without) => lost.push(without);
  const controls = new Controls({ me: me.pilot, mate: mate.pilot, touching: () => touching, onPad: () => false, onPads });
  controls.pads.poll();
  controls.split(duo, swapped);
  const key = (code, down = true, more = {}) => controls[down ? 'keyDown' : 'keyUp']({ code, repeat: false, shiftKey: false, ...more });
  const frames = (n = 1) => {
    for (let i = 0; i < n; i++) {
      controls.read();
      me.pilot.update(DT);
      mate.pilot.update(DT);
    }
  };
  return { me, mate, controls, key, frames, lost };
}

const moves = ({ pilot }) => [pilot.input.moveX, pilot.input.moveZ];
const hitting = ({ pilot }) => (pilot.input.isCharging ? pilot.input.hitType : null);

test('una persona sola juega con todo el teclado, con el ratón y con cualquier mando', () => {
  pads = [fakePad(0)];
  const { me, mate, controls, key, frames } = people({ duo: false });
  for (const [code, x, z] of [['KeyW', 0, -1], ['KeyD', 1, 0], ['ArrowLeft', -1, 0], ['ArrowDown', 0, 1]]) {
    key(code);
    frames();
    assert.deepEqual(moves(me), [x, z], code);
    key(code, false);
  }
  const hits = { Space: 'flat', KeyE: 'lob', KeyF: 'drop', KeyG: 'contrapared', KeyL: 'flat', KeyK: 'lob', KeyJ: 'drop', KeyI: 'contrapared' };
  for (const [code, type] of Object.entries(hits)) {
    key(code);
    assert.equal(hitting(me), type, code);
    key(code, false);
    assert.equal(hitting(me), null, `al soltar ${code}`);
  }
  controls.mouseDown({ button: 2 });
  assert.equal(hitting(me), 'lob', 'el clic derecho es un globo');
  controls.mouseUp({ button: 2 });
  controls.mouseDown({ button: 0, shiftKey: true });
  assert.equal(hitting(me), 'drop', 'con Shift, una dejada');
  controls.mouseUp({ button: 0 });
  pads[0].axes[0] = 1;
  pads[0].buttons[0].pressed = true;
  frames();
  assert.deepEqual(moves(me), [1, 0]);
  assert.equal(hitting(me), 'flat');
  assert.deepEqual([moves(mate), hitting(mate)], [[0, 0], null], 'la segunda persona no existe');
});

test('dos personas se reparten el teclado, y nadie mueve al otro', () => {
  pads = [];
  for (const swapped of [false, true]) {
    const { me, mate, key, frames } = people({ swapped });
    const [left, right] = swapped ? [mate, me] : [me, mate];
    key('KeyA');
    key('ArrowUp');
    frames();
    assert.deepEqual([moves(left), moves(right)], [[-1, 0], [0, -1]]);
    key('KeyE');
    assert.deepEqual([hitting(left), hitting(right)], ['lob', null]);
    key('KeyL');
    key('KeyE', false);
    assert.deepEqual([hitting(left), hitting(right)], [null, 'flat'], 'soltar una tecla no suelta la del otro');
  }
  // El Shift de quien juega con la izquierda no cambia los golpes del otro.
  const { mate, key } = people();
  key('ShiftLeft', true, { shiftKey: true });
  key('KeyL', true, { shiftKey: true });
  assert.equal(hitting(mate), 'flat');
});

test('con un mando juega la segunda persona, y con dos, una con cada uno', () => {
  pads = [fakePad(0)];
  const one = people();
  assert.deepEqual([one.me.pilot.device, one.mate.pilot.device], ['keys', 'pad']);
  pads[0].buttons[3].pressed = true;
  one.frames();
  assert.deepEqual([hitting(one.me), hitting(one.mate)], [null, 'contrapared']);

  pads = [fakePad(1), fakePad(3)];
  const two = people();
  assert.deepEqual([two.me.pilot.pad, two.mate.pilot.pad], [1, 3]);
  pads[0].axes[1] = -1;
  pads[1].buttons[1].pressed = true;
  two.frames();
  assert.deepEqual([moves(two.me), moves(two.mate)], [[0, -1], [0, 0]]);
  assert.deepEqual([hitting(two.me), hitting(two.mate)], [null, 'lob']);

  pads = [fakePad(0)];
  const tablet = people({ touching: true });
  assert.deepEqual([tablet.me.pilot.device, tablet.mate.pilot.device], ['touch', 'pad'], 'en una tableta, dedo y mando');
});

test('un mando es de la misma persona todo el partido, y si se queda sin él, el juego se entera', () => {
  const [first, second] = [fakePad(0), fakePad(1)];
  pads = [first];
  const { me, mate, controls, frames, lost } = people();
  plug(first, second);
  first.axes[0] = -1;
  second.axes[0] = 1;
  frames();
  assert.deepEqual([moves(me), moves(mate)], [[1, 0], [-1, 0]], 'el que llega es para quien no tenía');
  assert.deepEqual([me.pilot.device, mate.pilot.device], ['pad', 'pad']);
  plug(second);
  assert.deepEqual(lost, [false, true]);
  assert.equal(mate.pilot.device, 'keys');
  assert.equal(controls.names(mate.pilot).flat, 'L', 'sigue con su lado del teclado');
  frames();
  assert.deepEqual([moves(me), moves(mate)], [[1, 0], [0, 0]]);
  plug(first, second);
  frames();
  assert.deepEqual([moves(me), moves(mate)], [[1, 0], [-1, 0]], 'al volver a conectarlo, es suyo');

  // Al acabar, quien empieza a jugar solo con ese mando juega con él, aunque antes lo llevara el otro.
  plug(first);
  frames();
  controls.split(false);
  assert.deepEqual([me.pilot.device, controls.names(me.pilot).flat], ['pad', 'A']);
  plug();
  assert.equal(lost.at(-1), true);
  controls.split(false);
  assert.equal(me.pilot.device, 'keys');
});

test('los botones se llaman como en cada marca de mando', () => {
  assert.deepEqual(facesOf({ id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)' }), ['A', 'B', 'X', 'Y']);
  assert.deepEqual(facesOf({ id: 'DualSense Wireless Controller (Vendor: 054c Product: 0ce6)' }), ['✕', '○', '□', '△']);
  assert.deepEqual(facesOf({ id: 'Pro Controller (Vendor: 057e Product: 2009)' }), ['B', 'A', 'Y', 'X']);
  pads = [fakePad(0, 'DualSense')];
  const { controls, frames } = people({ duo: false });
  pads[0].axes[0] = 1;
  frames();
  assert.equal(controls.padText('Mantén {flat} o usa {lob}.'), 'Mantén ✕ o usa ○.');
});

test('sin ratón, la bola va hacia donde se empuja y siempre dentro, salvo al buscar la salida por 3', () => {
  pads = [];
  const { me, key, frames } = people();
  me.player.pos.x = 3;
  frames(60);
  assert.ok(me.pilot.aim.x < -1 && me.pilot.aim.z < -6, 'sin empujar, cruzada y profunda');
  for (const [code, good] of [
    ['KeyD', ({ x }) => x > 3 && x < 4.6],
    ['KeyA', ({ x }) => x < -3 && x > -4.6],
    ['KeyW', ({ z }) => z < -8.5 && z > -10],
    ['KeyS', ({ z }) => z > -4.5 && z < -3],
  ]) {
    key(code);
    frames(60);
    assert.ok(good(me.pilot.aim), `${code}: ${JSON.stringify(me.pilot.aim)}`);
    key(code, false);
  }
  key('KeyE');
  key('KeyD');
  me.player.charge = 1;
  me.player.shotType = 'lob';
  frames(60);
  assert.ok(me.pilot.aim.x > 6, 'un globo con toda la fuerza busca salir');
  // Al soltar y correr hacia el otro lado, el golpe sigue yendo a donde se apuntó.
  key('KeyE', false);
  key('KeyD', false);
  key('KeyA');
  frames(12);
  assert.ok(me.pilot.aim.x > 6);
});

test('al sacar con teclas basta un toque para elegir el sitio, y mantener da fuerza', () => {
  pads = [];
  const { me, mate, key, frames } = people();
  mate.serving = 'SERVE_WAIT';
  frames(20);
  const before = mate.pilot.aim.x;
  key('ArrowRight');
  frames(3);
  key('ArrowRight', false);
  frames(60);
  assert.ok(mate.pilot.aim.x - before > 1, 'se queda donde se ha elegido');
  key('Space');
  key('KeyL');
  frames(30);
  key('KeyL', false);
  key('Space', false);
  assert.equal(mate.served.length, 1);
  assert.ok(mate.served[0] > 0.2 && mate.served[0] < 1, `fuerza ${mate.served[0]}`);
  assert.equal(me.served.length, 0, 'solo saca a quien le toca');
  // Quien ya mantiene el botón al acabar el punto saca al soltarlo.
  me.pointOver = true;
  key('Space');
  frames(5);
  Object.assign(me, { pointOver: false, serving: 'SERVE_WAIT' });
  frames(20);
  key('Space', false);
  assert.equal(me.served.length, 1);
  assert.ok(me.served[0] > 0);
});

test('en un partido de dos personas sacan las dos, y los textos les hablan a las dos', () => {
  const teams = { player: [new Player(), new Player()], ai: [new AIController(0, { doubles: true }), new AIController(0, { doubles: true })] };
  Object.assign(teams.player[0], { name: 'Ana' });
  Object.assign(teams.player[1], { name: 'Leo' });
  const match = new MatchManager({ duo: true, names: { player: 'Ana y Leo' } });
  const ball = createBallState();
  const servers = new Set();
  while (match.state !== 'MATCH_OVER') {
    match.prepareServe(ball, teams);
    assert.equal(match.humanServes, match.server === 'player', 'la IA saca sola');
    if (match.humanServes) {
      const { name } = match.serverOf(teams);
      servers.add(name);
      assert.equal(match.bannerText.replace(/^.* · /, ''), `Saca ${name}`);
    }
    match.state = 'RALLY';
    match.endPoint('player', 'Prueba', 'winner');
  }
  assert.deepEqual([...servers].sort(), ['Ana', 'Leo']);
  assert.match(match.bannerText, /¡Partido para vosotros!/);
});

test('la pareja tiene su propio nivel, aparte del tuyo', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const mine = new Rating();
  const pair = new Rating('padel.nivelPareja');
  for (let i = 0; i < 20; i++) pair.point(true, 1, true);
  assert.ok(pair.level > 2.5);
  assert.equal(new Rating().level, mine.level);
  assert.equal(new Rating('padel.nivelPareja').points, 20);
});
