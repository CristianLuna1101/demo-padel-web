// Aspecto de los jugadores: que cualquier combinación sea válida y tenga sus piezas en el modelo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_LOOK, LOOK, LOOK_PARTS, cleanLook, packLook, randomLook, unpackLook } from '../src/config/look.js';
import { bodyPieces, racketPieces } from '../src/scene/outfit.js';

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
  for (const bad of [undefined, null, 5, {}, '', 'zzzzzzzzzzz', '99999999999', '<b>']) assert.equal(cleanLook(bad), usual);
  assert.equal(cleanLook('4').slice(0, 1), '4');
  assert.equal(cleanLook(`${usual}999`).length, LOOK_PARTS.length);
});

test('el modelo tiene las piezas de cada opción', () => {
  for (const part of LOOK_PARTS) {
    const count = (LOOK[part].options ?? LOOK[part].colors).length;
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

test('la camiseta lleva siempre el color del equipo', () => {
  for (let i = 0; i < 50; i++) assert.equal(bodyPieces(randomLook(), 0x123456).camiseta, 0x123456);
});
