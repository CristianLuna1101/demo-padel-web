// Aspecto de un jugador: cara, pelo, ropa y pala. No depende de los gráficos: lo usan el menú, los rivales de la IA y
// el servidor. De cada parte se guarda el número de la opción elegida, y todo el aspecto cabe en un texto con una cifra
// (o una letra, a partir de la décima) por parte; el dorsal ocupa dos. Para que valgan los aspectos ya guardados, las
// opciones y las partes nuevas van al final de su lista; `shown` dice en qué orden se enseñan. Lo que se gana con los
// retos (ver challenges.js) va detrás de lo que es de todos: `free` dice cuántas opciones lo son.
const CLOTHES = [
  ['Negro', 0x15181d], ['Blanco', 0xf4f4f4], ['Azul marino', 0x1e3a6e], ['Celeste', 0x38a3e0],
  ['Verde', 0x2f9e5b], ['Amarillo', 0xf2c21a], ['Naranja', 0xf07c1f], ['Rosa', 0xe85a9b],
  ['Rojo', 0xe63946], ['Azul', 0x2563eb], ['Morado', 0x7c3fb8], ['Gris', 0x8a9099],
];
const RAINBOW = [0, 11, 1, 5, 6, 8, 7, 10, 2, 9, 3, 4];
const METALS = [['Bronce', 0xc9824a], ['Plata', 0xc4ccd6], ['Oro', 0xf5c02f], ['Diamante', 0x5fd4f5]];
const clothes = (label) => ({ label, colors: CLOTHES, shown: RAINBOW });

export const LOOK = {
  skin: { label: 'Piel', colors: [['Muy clara', 0xf7d7ba], ['Clara', 0xebba90], ['Morena clara', 0xd9a066], ['Morena', 0xb57a47], ['Oscura', 0x85522f], ['Muy oscura', 0x583620]] },
  hair: { label: 'Peinado', options: ['Sin pelo', 'Rapado', 'Corto', 'Rizado', 'Melena', 'Coleta', 'Moño'] },
  hairColor: { label: 'Color del pelo', colors: [['Negro', 0x17120f], ['Castaño', 0x3a2618], ['Castaño claro', 0x75492a], ['Pelirrojo', 0xa8461c], ['Rubio', 0xd6a94f], ['Canoso', 0xa9adb3], ['Rosa', 0xe0609f], ['Azul', 0x2f6fd0]] },
  beard: { label: 'Barba', options: ['Sin barba', 'Con barba'] },
  hat: { label: 'En la cabeza', options: ['Nada', 'Gorra', 'Visera', 'Cinta', 'Gorra hacia atrás'], shown: [0, 1, 4, 2, 3] },
  hatColor: clothes('Color'),
  shirt: { label: 'Modelo', options: ['Lisa', 'Bicolor', 'Franja', 'Sin mangas'] },
  bottom: { label: 'Pantalón o falda', options: ['Pantalón', 'Falda', 'Mallas'] },
  bottomColor: clothes('Color'),
  shoes: clothes('Zapatillas'),
  racket: { label: 'Pala', colors: [...CLOTHES, ...METALS], shown: [...RAINBOW, 12, 13, 14, 15], free: CLOTHES.length },
  // El primero no es un color: la camiseta va del color del equipo (ver shirts.js).
  shirtColor: { label: 'Color', colors: [['El de tu equipo', null], ...CLOTHES], shown: [0, ...RAINBOW.map((n) => n + 1)] },
  // Dorsal: 0 es sin número, y del 1 al 100, los números del 0 al 99. Ocupa dos cifras.
  number: { label: 'Número en la espalda', count: 101, width: 2 },
  glasses: { label: 'Gafas', options: ['Sin gafas', 'De sol', 'Deportivas', 'Redondas', 'De estrella'], free: 1 },
  party: { label: 'Lo celebras con', options: ['Saltos', 'Un giro', 'El avión', 'Un baile', 'Una reverencia'], free: 1 },
};
export const LOOK_PARTS = Object.keys(LOOK);
export const DEFAULT_LOOK = Object.freeze({ skin: 2, hair: 2, hairColor: 1, beard: 0, hat: 1, hatColor: 0, shirt: 0, bottom: 0, bottomColor: 0, shoes: 1, racket: 1, shirtColor: 0, number: 0, glasses: 0, party: 0 });

const countOf = (part) => LOOK[part].count ?? (LOOK[part].colors ?? LOOK[part].options).length;
export const lookColor = (look, part) => LOOK[part].colors[look[part]][1];
export const cssColor = (color) => `#${color.toString(16).padStart(6, '0')}`;

export const shirtNumber = (look) => (look.number ? String(look.number - 1) : '');

export const packLook = (look) => LOOK_PARTS.map((part) => look[part].toString(36).padStart(LOOK[part].width ?? 1, '0')).join('');

// Lo que falte o no exista se queda como el aspecto de siempre (el texto puede venir de otra versión o de otra persona).
export function unpackLook(text) {
  const look = { ...DEFAULT_LOOK };
  if (typeof text !== 'string') return look;
  let at = 0;
  for (const part of LOOK_PARTS) {
    const { width = 1 } = LOOK[part];
    const n = parseInt(text.slice(at, at + width), 36);
    if (n >= 0 && n < countOf(part)) look[part] = n;
    at += width;
  }
  return look;
}

export const cleanLook = (text) => packLook(unpackLook(text));

// Aspecto al azar, creíble: pocos pelos de colores, barba solo a veces y nada que haya que ganarse.
export function randomLook(random = Math.random) {
  const pick = (part, limit = LOOK[part].free ?? countOf(part)) => Math.floor(random() * limit);
  const look = {};
  for (const part of LOOK_PARTS) look[part] = pick(part);
  if (random() < 0.85) look.hairColor = pick('hairColor', 6);
  look.bottom = random() < 0.55 ? 0 : 1 + pick('bottom', 2);
  look.beard = look.bottom !== 1 && look.hair < 4 && random() < 0.35 ? 1 : 0;
  look.number = 1 + pick('number', 100);
  return look;
}
