// Torneo contra la IA: cuadro, resultados, lo que se guarda y el nivel de los rivales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLook } from '../src/config/look.js';
import { MATE, RIVALS, teamName } from '../src/config/rivals.js';
import { AIController, DIFFICULTY, DOUBLES_ADJUST, skillAt } from '../src/entities/AIController.js';
import { CUPS, ROUNDS, Tournament, addTrophy, loadTournament, saveTournament, trophies } from '../src/game/Tournament.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const reload = (t) => {
  saveTournament(t);
  return loadTournament();
};

test('ganando los tres partidos se gana el torneo', () => {
  for (const doubles of [false, true]) {
    let t = Tournament.start('open', doubles);
    const met = [];
    for (let r = 0; r < ROUNDS.length; r++) {
      assert.equal(t.round, r);
      assert.equal(t.force, CUPS.open.force[r]);
      assert.equal(t.rivals.length, doubles ? 2 : 1);
      met.push(...t.rivals);
      t.finish(true, [4, 2]);
      assert.equal(t.results[r].length, 4 / 2 ** r);
      t = reload(t);
    }
    assert.ok(t.won && t.over);
    assert.equal(t.lostIn, -1);
    assert.equal(new Set(met).size, met.length, 'no se repite rival');
  }
});

test('perdiendo se queda fuera y el torneo lo gana otro', () => {
  for (let round = 0; round < ROUNDS.length; round++) {
    const t = Tournament.start('club', false);
    for (let r = 0; r < round; r++) t.finish(true, [4, 0]);
    t.finish(false, [1, 4]);
    assert.ok(t.over && !t.won);
    assert.equal(t.lostIn, round);
    assert.ok(t.winner > 0);
    assert.deepEqual(reload(t).toJSON(), t.toJSON());
  }
});

test('un torneo guardado que está mal no se usa', () => {
  const good = () => JSON.parse(JSON.stringify(Tournament.start('club', false)));
  const bad = [
    null, 5, {}, { ...good(), cup: 'otra' }, { ...good(), doubles: 'sí' }, { ...good(), teams: [null] },
    { ...good(), teams: [null, ...Array(7).fill(['nadie'])] }, { ...good(), results: [[{ winner: 9, games: [4, 0] }]] },
    { ...good(), results: [Array(4).fill({ winner: 0, games: [4, 0] })] }, { ...good(), results: 'x' },
  ];
  for (const data of bad) {
    store.set('padel.torneo', JSON.stringify(data));
    assert.equal(loadTournament(), null, JSON.stringify(data));
  }
  store.set('padel.torneo', '{roto');
  assert.equal(loadTournament(), null);
});

test('las copas ganadas se cuentan por modalidad', () => {
  assert.equal(trophies('club', false), 0);
  addTrophy('club', false);
  addTrophy('club', false);
  addTrophy('club', true);
  assert.equal(trophies('club', false), 2);
  assert.equal(trophies('club', true), 1);
  assert.equal(trophies('open', false), 0);
});

test('cada rival tiene nombre, frase y un aspecto que existe', () => {
  const all = [...Object.values(RIVALS), MATE];
  assert.equal(new Set(all.map((r) => r.name.split(' ')[0])).size, all.length, 'nombres distintos, también en dobles');
  for (const r of all) assert.equal(cleanLook(r.look), r.look, r.name);
  for (const r of Object.values(RIVALS)) {
    assert.ok(r.says.length > 10 && r.says.length < 60, r.name);
    for (const key of Object.keys({ ...r.times, ...r.plus })) assert.ok(key in DIFFICULTY.medium || key === 'aimX', `${r.name}: ${key}`);
  }
  assert.equal(teamName(['globo']), 'Paco Globo');
  assert.equal(teamName(['globo', 'remate']), 'Paco y Rita');
});

test('los niveles intermedios pasan por los tres de siempre y no se salen de rango', () => {
  for (const [force, level] of [[0, 'easy'], [1, 'medium'], [2, 'hard']]) {
    const skill = skillAt(force);
    for (const [key, value] of Object.entries(DIFFICULTY[level])) if (key !== 'label') assert.deepEqual(skill[key], value, `${level}: ${key}`);
    assert.equal(skillAt(force, {}, DOUBLES_ADJUST).errorChance, DOUBLES_ADJUST[level].errorChance);
  }
  const forces = Object.values(CUPS).flatMap((c) => [...c.force, c.mate]);
  for (const force of forces) {
    for (const style of [{}, ...Object.values(RIVALS)]) {
      const s = skillAt(force, style);
      for (const [key, value] of Object.entries(s)) for (const v of [value].flat()) if (typeof v === 'number') assert.ok(Number.isFinite(v) && v >= 0, `${key} ${v}`);
      assert.ok(s.speed < 1.15 && s.power <= 1 && s.servePower[1] <= 1 && s.learns <= 1 && s.errorChance > 0);
    }
  }
  assert.ok(new AIController('medium', { force: 1.5 }).speed > new AIController('medium', { force: 1 }).speed);
});
