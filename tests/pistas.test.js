// Las pistas: que se guarde la elegida, que lo guardado aguante cualquier cosa y que cada sitio esté entero.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FLOORS, PLACES, loadCourt, saveCourt } from '../src/config/courts.js';

let saved;
beforeEach(() => {
  saved = {};
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => (saved[k] = v) };
});

test('al principio, el pabellón con el suelo azul; después, la pista elegida', () => {
  assert.deepEqual(loadCourt(), { place: 'hall', floor: 'blue' });
  saveCourt({ place: 'beach', floor: 'clay' });
  assert.deepEqual(loadCourt(), { place: 'beach', floor: 'clay' });
});

test('lo guardado que no vale se ignora, sin perder lo que sí vale', () => {
  for (const bad of ['{', 'null', '[]', '3', '{"place":"luna","floor":7}', '{"place":"toString","floor":"constructor"}']) {
    saved['padel.pista'] = bad;
    assert.deepEqual(loadCourt(), { place: 'hall', floor: 'blue' }, bad);
  }
  saved['padel.pista'] = '{"place":"roof","floor":"cuadros"}';
  assert.deepEqual(loadCourt(), { place: 'roof', floor: 'blue' });
});

test('cada sitio tiene su escena y su muestra en la pantalla «Pista»', () => {
  const file = (path) => new URL(`../src/${path}`, import.meta.url);
  const screen = readFileSync(file('ui/CourtScreen.js'), 'utf8');
  const arena = readFileSync(file('scene/Arena.js'), 'utf8').match(/PLACES = \{(.*?)\}/)[1];
  assert.deepEqual(arena.split(',').map((name) => name.trim()).sort(), Object.keys(PLACES).sort());
  for (const [place, { label, about }] of Object.entries(PLACES)) {
    assert.ok(label && about, place);
    assert.ok(existsSync(file(`scene/places/${place}.js`)), place);
    assert.match(screen, new RegExp(`^  ${place}: '`, 'm'));
  }
});

test('las líneas blancas se leen en todos los suelos', () => {
  const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (const [floor, { label, color }] of Object.entries(FLOORS)) {
    const [r, g, b] = [16, 8, 0].map((shift) => channel(((color >> shift) & 255) / 255));
    const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
    assert.ok(label && contrast > 4.5, `${floor}: ${contrast.toFixed(1)}`);
  }
});
