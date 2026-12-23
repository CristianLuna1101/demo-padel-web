import { lookColor } from '../config/look.js';

// Qué piezas del modelo (tools/modelos/build-jugador.mjs) lleva cada aspecto y de qué color.
const WHITE = 0xf4f4f4;
const DARK = 0x15181d;
const HAIR_PIECES = [null, 'rapado', 'corto', 'rizado', 'melena', 'recogido', 'recogido'];
const HAIR_UNDER_CAP = [null, 'rapado', 'corto', 'rizado', 'melena', 'corto', 'corto'];
const HAIR_EXTRA = [null, null, null, null, 'melena', 'coleta', 'mono'];
const HATS = [null, 'gorra', 'visera', 'cinta'];
const BOTTOMS = ['pantalon', 'falda', 'mallas'];
const CAP = 1;
const [WHITE_SLEEVES, STRIPE, SLEEVELESS] = [1, 2, 3];

// Piezas del cuerpo y color de cada una para un aspecto y un color de equipo.
export function bodyPieces(look, team) {
  const skin = lookColor(look, 'skin');
  const hair = lookColor(look, 'hairColor');
  const hat = lookColor(look, 'hatColor');
  const bottom = lookColor(look, 'bottomColor');
  const pieces = {
    piel: skin, ojos: DARK, boca: 0x8c3b33, cejas: hair, blanco: WHITE, camiseta: team, cadera: bottom,
    [BOTTOMS[look.bottom]]: bottom, zapatilla: lookColor(look, 'shoes'), suela: 0x2b2b2b,
  };
  const cut = look.hat === CAP ? HAIR_UNDER_CAP[look.hair] : HAIR_PIECES[look.hair];
  if (cut) pieces[`pelo_${cut}${look.hat === CAP ? '_gorra' : ''}`] = hair;
  if (HAIR_EXTRA[look.hair]) pieces[HAIR_EXTRA[look.hair]] = hair;
  if (HAIR_EXTRA[look.hair] === 'coleta') pieces.goma = hat;
  if (look.beard) pieces.barba = hair;
  if (HATS[look.hat]) pieces[HATS[look.hat]] = hat;
  if (look.hat === CAP) pieces.gorra_boton = hat === WHITE ? DARK : WHITE;
  if (look.shirt === SLEEVELESS) pieces.hombro = skin;
  else pieces.manga = look.shirt === WHITE_SLEEVES ? WHITE : team;
  if (look.shirt === STRIPE) pieces.franja = WHITE;
  return pieces;
}

export function racketPieces(look) {
  const face = lookColor(look, 'racket');
  const dark = face === DARK;
  return { pala_marco: dark ? 0xe9e9e9 : 0x151515, pala_cara: dark ? 0x23272e : face, pala_puno: WHITE, pala_agujeros: dark ? 0xe9e9e9 : 0x151515 };
}
