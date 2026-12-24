// Retos: que cada uno se consiga con lo que dice, que su premio exista y que lo guardado aguante cualquier cosa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, prizeName } from '../src/config/challenges.js';
import { LOOK } from '../src/config/look.js';
import { CUPS, addTrophy } from '../src/game/Tournament.js';
import { Challenges } from '../src/game/Challenges.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const fresh = () => (store.clear(), new Challenges());

const SERVE = { mine: true, score: ['0', '0'], level: 'easy' };
const POINT = { winner: 'player', kind: 'winner', type: 'point', rally: 6, out: false };
const MATCH = { won: true, doubles: false, online: false };
const ids = (got) => got.map((c) => c.id);

test('cada reto da algo que existe, y todo lo que tiene candado se gana con un solo reto', () => {
  assert.equal(new Set(CHALLENGES.map((c) => c.id)).size, CHALLENGES.length);
  const prizes = CHALLENGES.map(({ prize }) => `${prize.part} ${prize.option}`);
  const locked = Object.entries(LOOK).filter(([, { free }]) => free).flatMap(([part, { free, colors, options }]) => Array.from({ length: (colors ?? options).length - free }, (_, i) => `${part} ${free + i}`));
  assert.deepEqual([...prizes].sort(), locked.sort());
  for (const c of CHALLENGES) {
    assert.ok(prizeName(c).length > 8 && !/undefined/.test(prizeName(c)), prizeName(c));
    assert.equal([c.point, c.match, c.cup].filter(Boolean).length, 1, c.id);
    if (c.cup) assert.ok(CUPS[c.cup], c.cup);
  }
});

test('ganar un partido, y en Difícil solo si ha sido en Difícil de principio a fin', () => {
  const c = fresh();
  c.serve(SERVE);
  assert.deepEqual(ids(c.match({ ...MATCH, won: false })), []);
  assert.deepEqual(ids(c.match(MATCH)), ['victoria']);
  assert.deepEqual(ids(c.match(MATCH)), [], 'cada reto se consigue una vez');
  c.startMatch();
  c.serve({ ...SERVE, level: 'medium' });
  c.serve({ ...SERVE, level: 'hard' });
  assert.deepEqual(ids(c.match(MATCH)), [], 'se subió a Difícil a mitad');
  c.startMatch();
  c.serve({ ...SERVE, level: null });
  assert.deepEqual(ids(c.match({ ...MATCH, online: true })), ['online']);
  c.startMatch();
  c.serve({ ...SERVE, level: 'hard' });
  assert.deepEqual(ids(c.match(MATCH)), ['dificil']);
});

test('los puntos: peloteo de 15, saques directos, bolas que se van y remontar un 0-40', () => {
  const c = fresh();
  c.serve(SERVE);
  assert.deepEqual(ids(c.point({ ...POINT, rally: 14 })), []);
  assert.deepEqual(ids(c.point({ ...POINT, rally: 15, winner: 'ai' })), []);
  assert.deepEqual(ids(c.point({ ...POINT, rally: 15 })), ['peloteo']);
  // Los saques directos de tu pareja no cuentan.
  c.serve({ ...SERVE, mine: false });
  for (let i = 0; i < 20; i++) assert.deepEqual(ids(c.point({ ...POINT, kind: 'ace' })), []);
  c.serve(SERVE);
  for (let i = 0; i < 4; i++) assert.deepEqual(ids(c.point({ ...POINT, kind: 'ace' })), []);
  assert.deepEqual(ids(c.point({ ...POINT, kind: 'ace' })), ['saques']);
  for (const got of [[], [], ['fuera']]) {
    c.point({ ...POINT, winner: 'ai', out: true });
    assert.deepEqual(ids(c.point({ ...POINT, out: true })), got);
  }
  const behind = { ...SERVE, score: ['0', '40'] };
  c.serve(behind);
  c.point(POINT);
  c.serve({ ...SERVE, score: ['15', '40'] });
  c.point({ ...POINT, winner: 'ai', type: 'game' });
  c.serve(SERVE);
  assert.deepEqual(ids(c.point({ ...POINT, type: 'game' })), [], 'el juego del 0-40 fue el anterior');
  c.serve(behind);
  assert.deepEqual(ids(c.point({ ...POINT, type: 'set' })), ['remontada']);
});

test('tres partidos de dobles ganados, y lo que se lleva sigue al volver a abrir', () => {
  const c = fresh();
  c.match({ ...MATCH, doubles: true });
  c.match({ ...MATCH, doubles: true, won: false });
  c.match({ ...MATCH, doubles: true });
  const again = new Challenges();
  const doubles = CHALLENGES.find(({ id }) => id === 'dobles');
  assert.deepEqual(again.progress(doubles), { times: 2, goal: 3, done: false });
  assert.deepEqual(ids(again.match({ ...MATCH, doubles: true })), ['dobles']);
  assert.ok(again.news);
  again.look();
  assert.ok(!new Challenges().news, 'ya se han visto');
});

test('las copas de antes de que hubiera retos también cuentan, en individual o en dobles', () => {
  fresh();
  addTrophy('club', false);
  addTrophy('premio', true);
  const c = new Challenges();
  assert.deepEqual(ids(c.done), ['club', 'premio']);
  assert.ok(c.news);
  addTrophy('open', false);
  assert.deepEqual(ids(c.match(MATCH)), ['victoria', 'open']);
});

test('los candados: solo en lo que se gana y mientras no se ha ganado', () => {
  const c = fresh();
  assert.equal(c.lockOf('glasses', 0), null);
  assert.equal(c.lockOf('glasses', 1).id, 'victoria');
  assert.equal(c.lockOf('racket', 11), null);
  assert.equal(c.lockOf('racket', 12).id, 'club');
  assert.equal(c.lockOf('hat', 4), null);
  assert.equal(c.lockOf('number', 100), null);
  c.match(MATCH);
  assert.equal(c.lockOf('glasses', 1), null);
});

test('si lo guardado está estropeado, se empieza de cero sin fallar', () => {
  for (const text of ['', '{', 'null', '7', '"hola"', '[]', '{"times":7}', '{"times":{"saques":"9","victoria":-1,"dobles":1.5},"seen":"x"}']) {
    store.clear();
    store.set('padel.retos', text);
    const c = new Challenges();
    assert.equal(c.done.length, 0, text);
    assert.ok(!c.news, text);
  }
  // De más no pasa.
  store.set('padel.retos', '{"times":{"saques":99999}}');
  assert.deepEqual(ids(new Challenges().done), ['saques']);
  store.clear();
  // Sin permiso para guardar.
  const { getItem, setItem } = localStorage;
  localStorage.getItem = localStorage.setItem = () => { throw new Error('no se puede'); };
  assert.deepEqual(ids(new Challenges().match(MATCH)), ['victoria']);
  Object.assign(localStorage, { getItem, setItem });
});
