// Aspecto de un jugador: cara, pelo, ropa y pala. La camiseta lleva siempre el color de su equipo, para que se
// distinga quién es quién. No depende de los gráficos: lo usan el menú, los rivales de la IA y el servidor.
// De cada parte se guarda el número de la opción elegida, y todo el aspecto cabe en un texto con una cifra por parte.
const CLOTHES = [
  ['Negro', 0x15181d], ['Blanco', 0xf4f4f4], ['Azul marino', 0x1e3a6e], ['Celeste', 0x38a3e0],
  ['Verde', 0x2f9e5b], ['Amarillo', 0xf2c21a], ['Naranja', 0xf07c1f], ['Rosa', 0xe85a9b],
];

export const LOOK = {
  skin: { label: 'Piel', colors: [['Muy clara', 0xf7d7ba], ['Clara', 0xebba90], ['Morena clara', 0xd9a066], ['Morena', 0xb57a47], ['Oscura', 0x85522f], ['Muy oscura', 0x583620]] },
  hair: { label: 'Peinado', options: ['Sin pelo', 'Rapado', 'Corto', 'Rizado', 'Melena', 'Coleta', 'Moño'] },
  hairColor: { label: 'Color del pelo', colors: [['Negro', 0x17120f], ['Castaño', 0x3a2618], ['Castaño claro', 0x75492a], ['Pelirrojo', 0xa8461c], ['Rubio', 0xd6a94f], ['Canoso', 0xa9adb3], ['Rosa', 0xe0609f], ['Azul', 0x2f6fd0]] },
  beard: { label: 'Barba', options: ['Sin barba', 'Con barba'] },
  hat: { label: 'En la cabeza', options: ['Nada', 'Gorra', 'Visera', 'Cinta'] },
  hatColor: { label: 'Color', colors: CLOTHES },
  shirt: { label: 'Camiseta', options: ['Lisa', 'Bicolor', 'Franja', 'Sin mangas'] },
  bottom: { label: 'Pantalón o falda', options: ['Pantalón', 'Falda', 'Mallas'] },
  bottomColor: { label: 'Color', colors: CLOTHES },
  shoes: { label: 'Zapatillas', colors: CLOTHES },
  racket: { label: 'Pala', colors: CLOTHES },
};
export const LOOK_PARTS = Object.keys(LOOK);
export const DEFAULT_LOOK = Object.freeze({ skin: 2, hair: 2, hairColor: 1, beard: 0, hat: 1, hatColor: 0, shirt: 0, bottom: 0, bottomColor: 0, shoes: 1, racket: 1 });

const choices = (part) => LOOK[part].colors ?? LOOK[part].options;
export const lookColor = (look, part) => LOOK[part].colors[look[part]][1];

export const packLook = (look) => LOOK_PARTS.map((part) => look[part]).join('');

// Lo que falte o no exista se queda como el aspecto de siempre (el texto puede venir de otra versión o de otra persona).
export function unpackLook(text) {
  const look = { ...DEFAULT_LOOK };
  if (typeof text !== 'string') return look;
  LOOK_PARTS.forEach((part, i) => {
    const n = text.charCodeAt(i) - 48;
    if (n >= 0 && n < choices(part).length) look[part] = n;
  });
  return look;
}

export const cleanLook = (text) => packLook(unpackLook(text));

// Aspecto al azar, creíble: pocos pelos de colores y barba solo a veces.
export function randomLook(random = Math.random) {
  const pick = (part, limit = choices(part).length) => Math.floor(random() * limit);
  const look = {};
  for (const part of LOOK_PARTS) look[part] = pick(part);
  if (random() < 0.85) look.hairColor = pick('hairColor', 6);
  look.bottom = random() < 0.55 ? 0 : 1 + pick('bottom', 2);
  look.beard = look.bottom !== 1 && look.hair < 4 && random() < 0.35 ? 1 : 0;
  return look;
}
