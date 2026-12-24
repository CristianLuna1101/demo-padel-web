import { readStore, writeStore } from './options.js';

// Dónde se juega y de qué color es el suelo. Solo cambia lo que ve cada uno: online, el otro puede tener otra pista.
const KEY = 'padel.pista';
export const PLACES = {
  hall: { label: 'Pabellón', about: 'De noche, con la grada llena' },
  beach: { label: 'Playa', about: 'A pleno sol, junto al mar' },
  roof: { label: 'Atardecer', about: 'En una azotea, sobre la ciudad' },
};
export const FLOORS = {
  blue: { label: 'Azul', color: 0x164ea0 },
  green: { label: 'Verde', color: 0x0f5a3e },
  clay: { label: 'Tierra', color: 0x8c3d20 },
  purple: { label: 'Morado', color: 0x51359a },
  pink: { label: 'Rosa', color: 0x9c3768 },
  black: { label: 'Negro', color: 0x2b3038 },
};
const DEFAULTS = { place: 'hall', floor: 'blue' };

export function loadCourt() {
  const { place, floor } = readStore(KEY);
  return {
    place: Object.hasOwn(PLACES, place) ? place : DEFAULTS.place,
    floor: Object.hasOwn(FLOORS, floor) ? floor : DEFAULTS.floor,
  };
}

export const saveCourt = ({ place, floor }) => writeStore(KEY, { place, floor });
