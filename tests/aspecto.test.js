// Aspecto de los jugadores: que cualquier combinación sea válida y tenga sus piezas en el modelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_LOOK, LOOK, LOOK_PARTS, cleanLook, packLook, randomLook, shirtNumber, unpackLook } from '../src/config/look.js';
import { bodyPieces, racketPieces } from '../src/scene/outfit.js';
import { KITS, alike, shirtColors } from '../src/config/shirts.js';
import { COACH, MATE, RIVALS, wear } from '../src/config/rivals.js';

const glb = readFileSync(new URL('../assets/modelos/jugador.glb', import.meta.url));
const model = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
const pieces = new Set(model.materials.map((m) => m.name));

test('el aspecto se guarda y se recupera igual', () => {
  assert.deepEqual(unpackLook(packLook(DEFAULT_LOOK)), DEFAULT_LOOK);
  for (let i = 0; i < 200; i++) {
    const look = randomLook();
    assert.deepEqual(unpackLook(packLook(look)), look);
  }
});

test('lo que llega mal se queda como el aspecto de siempre', () => {
  const usual = packLook(DEFAULT_LOOK);
  for (const bad of [undefined, null, 5, {}, '', 'zzzzzzzzzzzz', '<>/ -+.,;:_@', '<b>']) assert.equal(cleanLook(bad), usual, String(bad));
  assert.equal(cleanLook('4').slice(0, 1), '4');
  assert.equal(cleanLook(`${usual}999`), usual);
  for (const number of ['-1', '-0', '2t', 'zz', '%%']) assert.equal(cleanLook(usual.slice(0, 12) + number + usual.slice(14)), usual, number);
});

test('los aspectos guardados antes de que hubiera color de camiseta o dorsal siguen valiendo', () => {
  const old = unpackLook('24403221356');
  assert.deepEqual(old, { skin: 2, hair: 4, hairColor: 4, beard: 0, hat: 3, hatColor: 2, shirt: 2, bottom: 1, bottomColor: 3, shoes: 5, racket: 6, shirtColor: 0, number: 0, glasses: 0, party: 0 });
  assert.deepEqual(unpackLook('244032213569'), { ...old, shirtColor: 9 });
  assert.deepEqual(unpackLook('2440322135690b'), { ...old, shirtColor: 9, number: 11 });
});

test('el dorsal va del 0 al 99, o no se lleva', () => {
  const wearing = (number) => ({ ...DEFAULT_LOOK, number });
  assert.equal(shirtNumber(DEFAULT_LOOK), '');
  for (let n = 0; n < 100; n++) assert.equal(shirtNumber(unpackLook(packLook(wearing(n + 1)))), String(n));
  for (let i = 0; i < 300; i++) assert.match(shirtNumber(randomLook()), /^\d{1,2}$/);
  assert.equal(shirtNumber(randomLook(() => 0.9999)), '99');
});

test('los rivales del torneo llevan su apellido y un número distinto cada uno', () => {
  assert.deepEqual([wear(RIVALS.canon).name, shirtNumber(wear(RIVALS.canon))], ['Cañón', '99']);
  assert.equal(wear(MATE).name, 'Alba');
  const numbers = [MATE, ...Object.values(RIVALS)].map((who) => shirtNumber(wear(who)));
  assert.equal(new Set(numbers).size, numbers.length);
  assert.ok(numbers.every(Boolean));
});

test('cada opción se enseña una vez y los personajes del juego tienen un aspecto completo', () => {
  for (const { options, colors, shown } of Object.values(LOOK)) if (shown) assert.deepEqual([...shown].sort((a, b) => a - b), (colors ?? options).map((_, i) => i));
  for (const { look } of [MATE, COACH, ...Object.values(RIVALS)]) assert.equal(cleanLook(look), look);
});

test('el modelo tiene las piezas de cada opción', () => {
  for (const part of LOOK_PARTS) {
    const count = LOOK[part].count ?? (LOOK[part].options ?? LOOK[part].colors).length;
    for (let n = 0; n < count; n++) {
      for (let hat = 0; hat < LOOK.hat.options.length; hat++) {
        const look = { ...DEFAULT_LOOK, hat, [part]: n };
        for (const [name, color] of Object.entries({ ...bodyPieces(look, 0xff0000), ...racketPieces(look) })) {
          assert.ok(pieces.has(name), `falta la pieza ${name}`);
          assert.ok(Number.isInteger(color), `${name} sin color`);
        }
      }
    }
  }
});

// ---------- Color de la camiseta de cada uno ----------
const SHIRTS = LOOK.shirtColor.colors;
const inShirt = (n) => ({ ...DEFAULT_LOOK, shirtColor: n });
// Todas las combinaciones de camisetas de unos puestos.
function* combos(seats) {
  for (let i = 0; i < SHIRTS.length ** seats.length; i++) yield Object.fromEntries(seats.map((s, k) => [s, inShirt(Math.floor(i / SHIRTS.length ** k) % SHIRTS.length)]));
}

test('quien no elige color de camiseta lleva el de su equipo', () => {
  const looks = { p0: inShirt(0), p1: inShirt(0), a0: inShirt(0), a1: inShirt(0) };
  for (const me of Object.keys(looks)) assert.deepEqual(shirtColors(looks, me), { p0: KITS.p[0], p1: KITS.p[1], a0: KITS.a[0], a1: KITS.a[1] });
});

test('quien elige color se ve siempre con él, y ningún rival se confunde con los de su lado', () => {
  for (const seats of [['p0'], ['p0', 'a0'], ['p0', 'p1', 'a0', 'a1']]) {
    for (const looks of combos(seats)) {
      for (const me of seats) {
        const colors = shirtColors(looks, me);
        const near = seats.filter((s) => s[0] === me[0]);
        for (const s of near) if (looks[s].shirtColor) assert.equal(colors[s], SHIRTS[looks[s].shirtColor][1]);
        for (const s of seats) assert.ok(Number.isInteger(colors[s]));
        for (const r of seats.filter((s) => s[0] !== me[0])) for (const s of near) assert.ok(!alike(colors[r], colors[s]), `${me}: ${JSON.stringify(colors)}`);
      }
    }
  }
});

test('un rival lleva el color que ha elegido si no se confunde con nadie de tu lado', () => {
  for (const looks of combos(['p0', 'a0'])) {
    const colors = shirtColors(looks, 'p0');
    const wanted = SHIRTS[looks.a0.shirtColor][1];
    if (wanted !== null && !alike(wanted, colors.p0)) assert.equal(colors.a0, wanted);
  }
});

test('los dos de una pareja se ven con los mismos colores, y quien no elige no se confunde con el otro', () => {
  for (const looks of combos(['p0', 'p1', 'a0'])) {
    const [mine, theirs] = ['p0', 'p1'].map((me) => shirtColors(looks, me));
    assert.deepEqual([mine.p0, mine.p1], [theirs.p0, theirs.p1]);
    if (!looks.p0.shirtColor || !looks.p1.shirtColor) assert.ok(!alike(mine.p0, mine.p1));
  }
});

test('la franja y las mangas de otro color se ven también con la camiseta blanca', () => {
  for (const [, color] of SHIRTS.slice(1)) {
    assert.notEqual(bodyPieces({ ...DEFAULT_LOOK, shirt: 1 }, color).manga, color);
    assert.notEqual(bodyPieces({ ...DEFAULT_LOOK, shirt: 2 }, color).franja, color);
    assert.equal(bodyPieces({ ...DEFAULT_LOOK, shirt: 0 }, color).camiseta, color);
  }
});
