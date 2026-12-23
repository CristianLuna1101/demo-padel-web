import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Navegador simulado: solo hace falta donde se guardan los datos.
let saved;
beforeEach(() => {
  saved = {};
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => (saved[k] = v) };
});
const { loadOptions, saveOptions, loadRecord, saveRecord } = await import('../src/config/options.js');
const DEFAULTS = { level: 'medium', doubles: false, format: 'set', deuce: 'golden' };

test('las opciones del menú se guardan para la próxima vez', () => {
  assert.deepEqual(loadOptions(), DEFAULTS);
  const mine = { level: 'hard', doubles: true, format: 'short', deuce: 'star' };
  saveOptions(mine);
  assert.deepEqual(loadOptions(), mine);
});

test('lo guardado que no vale se ignora', () => {
  for (const bad of ['{', 'null', '[]', '3', '{"level":"imposible","doubles":"sí","format":"toString","deuce":null}']) {
    saved['padel.opciones'] = bad;
    assert.deepEqual(loadOptions(), DEFAULTS, bad);
  }
});

test('la mejor racha de cada ejercicio, por separado', () => {
  saveRecord('globo', 12);
  saveRecord('saque', 4);
  assert.deepEqual([loadRecord('globo'), loadRecord('saque'), loadRecord('golpe')], [12, 4, 0]);
  saved['padel.practica'] = '{"globo":-3,"saque":"mucho"}';
  assert.deepEqual([loadRecord('globo'), loadRecord('saque')], [0, 0]);
});

test('sin permiso para guardar datos se juega igual', () => {
  globalThis.localStorage = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  saveOptions(DEFAULTS);
  saveRecord('globo', 3);
  assert.deepEqual([loadOptions(), loadRecord('globo')], [DEFAULTS, 0]);
});
