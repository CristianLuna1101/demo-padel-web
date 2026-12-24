import { LOOK, lookColor } from '../config/look.js';

// Qué piezas del modelo (tools/modelos/build-jugador.mjs) lleva cada aspecto y de qué color.
const WHITE = 0xf4f4f4;
const DARK = 0x15181d;
const HAIR_PIECES = [null, 'rapado', 'corto', 'rizado', 'melena', 'recogido', 'recogido'];
const HAIR_UNDER_CAP = [null, 'rapado', 'corto', 'rizado', 'melena', 'corto', 'corto'];
const HAIR_EXTRA = [null, null, null, null, 'melena', 'coleta', 'mono'];
const HATS = [null, 'gorra', 'visera', 'cinta', 'gorra_atras'];
const BOTTOMS = ['pantalon', 'falda', 'mallas'];
// Gafas: pieza, y color de la montura y de los cristales.
const GLASSES = [null, ['gafas_sol', DARK, 0x2f3a47], ['gafas_deporte', WHITE, 0xf07c1f], ['gafas_redondas', 0xd6a94f, 0x3d5c49], ['gafas_estrella', 0xe85a9b, 0x6a2358]];
const [CAP, CAP_BACK] = [1, 4];
const [TWO_TONE, STRIPE, SLEEVELESS] = [1, 2, 3];

// Piezas del cuerpo y color de cada una para un aspecto y un color de camiseta (ver shirts.js).
export function bodyPieces(look, shirt) {
  const skin = lookColor(look, 'skin');
  const hair = lookColor(look, 'hairColor');
  const hat = lookColor(look, 'hatColor');
  const bottom = lookColor(look, 'bottomColor');
  const trim = shirt === WHITE ? DARK : WHITE;
  const capped = look.hat === CAP || look.hat === CAP_BACK;
  const pieces = {
    piel: skin, ojos: DARK, boca: 0x8c3b33, cejas: hair, blanco: WHITE, camiseta: shirt,
    [BOTTOMS[look.bottom]]: bottom, zapatilla: lookColor(look, 'shoes'), suela: 0x2b2b2b,
  };
  // Las mallas tapan la pierna entera.
  if (BOTTOMS[look.bottom] !== 'mallas') pieces.pierna = skin;
  const cut = capped ? HAIR_UNDER_CAP[look.hair] : HAIR_PIECES[look.hair];
  if (cut) pieces[`pelo_${cut}${capped ? '_gorra' : ''}`] = hair;
  // Con la gorra hacia atrás, el pelo asoma por el hueco de la frente, y la coleta y el moño van en la nuca.
  if (cut && look.hat === CAP_BACK) pieces[cut === 'rapado' ? 'pelo_rapado' : 'pelo_recogido'] = hair;
  const extra = HAIR_EXTRA[look.hair];
  const nape = look.hat === CAP_BACK && extra !== 'melena' ? '_nuca' : '';
  if (extra) pieces[extra + nape] = hair;
  if (extra === 'coleta') pieces[`goma${nape}`] = hat;
  if (look.beard) pieces.barba = hair;
  if (HATS[look.hat]) pieces[HATS[look.hat]] = hat;
  if (capped) pieces.gorra_boton = hat === WHITE ? DARK : WHITE;
  if (look.shirt === SLEEVELESS) pieces.hombro = skin;
  else pieces.manga = look.shirt === TWO_TONE ? trim : shirt;
  if (look.shirt === STRIPE) pieces.franja = trim;
  if (GLASSES[look.glasses]) {
    const [name, frame, lens] = GLASSES[look.glasses];
    pieces[name] = frame;
    pieces[`${name}_cristal`] = lens;
    // Los cristales no son transparentes, así que detrás no hace falta nada.
    delete pieces.ojos;
  }
  return pieces;
}

// Las palas de los torneos son de metal: brillan (ver PlayerMesh.js), con la cara más oscura que el marco.
export const isMetal = (look) => look.racket >= LOOK.racket.free;
const darker = (color, k) => [16, 8, 0].reduce((out, shift) => out | (Math.round(((color >> shift) & 255) * k) << shift), 0);

export function racketPieces(look) {
  const face = lookColor(look, 'racket');
  if (isMetal(look)) return { pala_marco: face, pala_cara: darker(face, 0.72), pala_puno: DARK, pala_agujeros: DARK };
  const dark = face === DARK;
  return { pala_marco: dark ? 0xe9e9e9 : 0x151515, pala_cara: dark ? 0x23272e : face, pala_puno: WHITE, pala_agujeros: dark ? 0xe9e9e9 : 0x151515 };
}
