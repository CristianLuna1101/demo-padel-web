import { LOOK } from './look.js';

// Retos: qué hay que hacer y qué se gana. El premio es una opción más de una parte del aspecto (ver look.js).
// Cuentan los partidos contra la IA y los de online. `goal` son las veces que hay que hacerlo (una, si no se dice).
//   point: con cada punto acabado: { won, kind, type, rally, out, mine (sacabas tú), behind (perdías el juego 0-40) }
//   match: con cada partido acabado: { won, doubles, online, hard (en Difícil de principio a fin) }
//   cup: torneo que hay que ganar (ver Tournament.js)
export const CHALLENGES = [
  { id: 'victoria', title: 'Primera victoria', how: 'Gana un partido', prize: { part: 'glasses', option: 1 }, match: (m) => m.won },
  { id: 'peloteo', title: 'Ni una se escapa', how: 'Gana un punto de 15 golpes', prize: { part: 'glasses', option: 2 }, point: (p) => p.won && p.rally >= 15 },
  { id: 'saques', title: 'Manda tu saque', how: 'Haz 5 saques directos', goal: 5, prize: { part: 'glasses', option: 3 }, point: (p) => p.won && p.mine && p.kind === 'ace' },
  { id: 'fuera', title: 'Se va por arriba', how: 'Gana 3 puntos por 3 o por 4', goal: 3, prize: { part: 'glasses', option: 4 }, point: (p) => p.won && p.out },
  { id: 'dificil', title: 'Sin miedo', how: 'Gana a la IA en Difícil', prize: { part: 'party', option: 1 }, match: (m) => m.won && m.hard },
  { id: 'remontada', title: 'La remontada', how: 'Dale la vuelta a un 0-40', prize: { part: 'party', option: 2 }, point: (p) => p.won && p.behind && p.type !== 'point' },
  { id: 'online', title: 'Cara a cara', how: 'Acaba un partido online', prize: { part: 'party', option: 3 }, match: (m) => m.online },
  { id: 'dobles', title: 'En buena compañía', how: 'Gana 3 partidos de dobles', goal: 3, prize: { part: 'party', option: 4 }, match: (m) => m.won && m.doubles },
  { id: 'club', title: 'Copa del Club', how: 'Gana el torneo fácil', prize: { part: 'racket', option: 12 }, cup: 'club' },
  { id: 'open', title: 'Open de la Ciudad', how: 'Gana el torneo medio', prize: { part: 'racket', option: 13 }, cup: 'open' },
  { id: 'premio', title: 'Gran Premio', how: 'Gana el torneo difícil', prize: { part: 'racket', option: 14 }, cup: 'premio' },
  { id: 'master', title: 'Máster Mundial', how: 'Gana el torneo muy difícil', prize: { part: 'racket', option: 15 }, cup: 'master' },
];

// Cómo se llama el premio de un reto.
const PRIZE = { racket: (name) => `Pala de ${name}`, glasses: (name) => `Gafas ${name}`, party: (name) => `Celebrar con ${name}` };
export function prizeName({ prize: { part, option } }) {
  const { colors, options } = LOOK[part];
  return PRIZE[part]((colors ? colors[option][0] : options[option]).toLowerCase());
}
