import { LOOK, lookColor } from './look.js';

// De qué color se ve la camiseta de cada uno. Quien ha elegido color lleva el suyo, y quien no, el de su equipo. Si el
// de un rival se confunde con el tuyo o el de tu pareja, en tu pantalla lleva otro, como una segunda equipación.
const COLORS = LOOK.shirtColor.colors.slice(1).map(([, color]) => color);
const [BLACK, WHITE, NAVY, SKY, GREEN, YELLOW, ORANGE, PINK, RED, BLUE, PURPLE, GREY] = COLORS;
const AMBER = 0xf59e0b;

// Colores de cada equipo (ver los puestos en OnlineView.js) y otros por si los dos se confunden.
export const KITS = { p: [RED, AMBER], a: [BLUE, SKY] };
const SPARE = [GREEN, WHITE];

// Los que se parecen demasiado vistos de lejos.
const ALIKE = [[BLACK, NAVY], [NAVY, BLUE, SKY], [NAVY, BLUE, PURPLE], [RED, PINK], [RED, ORANGE], [ORANGE, AMBER, YELLOW], [WHITE, GREY]];
export const alike = (a, b) => a === b || ALIKE.some((group) => group.includes(a) && group.includes(b));

// looks: aspecto de cada puesto ('p0', 'p1', 'a0', 'a1'). me: el tuyo. Devuelve el color de cada uno.
export function shirtColors(looks, me) {
  const seats = Object.keys(looks);
  const mine = seats.filter((s) => s[0] === me[0]);
  const theirs = seats.filter((s) => s[0] !== me[0]);
  const colors = {};
  // Dentro de una pareja mandan los colores elegidos: el otro lleva uno que no se confunda.
  const dress = (pair, kit, allowed = () => true) => {
    const chosen = pair.map((s) => lookColor(looks[s], 'shirtColor')).map((c) => (c !== null && allowed(c) ? c : null));
    pair.forEach((s, i) => {
      const n = Number(s[1]);
      colors[s] = chosen[i] ?? [kit[n], kit[1 - n], ...COLORS].find((c) => allowed(c) && !alike(c, chosen[1 - i]));
    });
  };
  dress(mine, KITS[me[0]]);
  const free = (c) => mine.every((s) => !alike(c, colors[s]));
  const kits = [KITS[me[0] === 'p' ? 'a' : 'p'], KITS[me[0]], SPARE];
  dress(theirs, kits.find((kit) => theirs.every((s) => free(kit[s[1]]))), free);
  return colors;
}
