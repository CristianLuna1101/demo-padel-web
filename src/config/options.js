import { FORMATS, DEUCE_RULES } from '../game/Scoring.js';

// Opciones del menú y mejores rachas de la práctica. Se guardan en el navegador para la próxima vez.
const STORAGE_KEY = 'padel.opciones';
const RECORDS_KEY = 'padel.practica';
// 'auto': el rival juega a tu nivel (ver Rating.js).
export const LEVELS = ['easy', 'medium', 'hard', 'auto'];
const DEFAULTS = { level: 'auto', doubles: false, format: 'set', deuce: 'golden' };
const VALID = {
  level: (v) => LEVELS.includes(v),
  doubles: (v) => typeof v === 'boolean',
  format: (v) => Object.hasOwn(FORMATS, v),
  deuce: (v) => Object.hasOwn(DEUCE_RULES, v),
};

// Lo que se guarda en el navegador. Sin permiso para guardar datos, o si están estropeados, se empieza de cero.
export function readStore(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
}

export function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function loadOptions() {
  const saved = readStore(STORAGE_KEY);
  const options = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (VALID[k](saved[k])) options[k] = saved[k];
  return options;
}

export const saveOptions = (options) => writeStore(STORAGE_KEY, options);

// Mejor racha de cada ejercicio: { golpe: 12, ... }
export function loadRecord(drill) {
  const n = readStore(RECORDS_KEY)[drill];
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export const saveRecord = (drill, best) => writeStore(RECORDS_KEY, { ...readStore(RECORDS_KEY), [drill]: best });
