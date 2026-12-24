import { readStore, writeStore } from '../config/options.js';

// Tu nivel, del 1 al 7 como en los clubes. Se mueve con cada punto contra la IA: ganárselo a un rival mejor sube más que
// ganárselo a uno peor, y perderlo, al revés. Los primeros puntos cuentan más, para acertar pronto.
const LEVEL = { MIN: 1, MAX: 7, START: 2 };
const STEP = { FIRST: 0.27, LATER: 0.07, POINTS: 25 };
// En dobles la mitad del punto es de tu pareja.
const DOUBLES_SHARE = 0.5;
// Con «A tu nivel», el rival juega un poco por debajo del tuyo, para que ganes algo más de lo que pierdes.
const EASE = 0.1;

// La fuerza de la IA (ver skillAt en AIController.js) y el nivel miden lo mismo: Fácil es un 2, Medio un 4 y Difícil un 6.
export const levelOf = (force) => 2 + 2 * force;
const forceOf = (level) => (level - 2) / 2;
// Lo que cambia la probabilidad de ganar un punto: de Fácil a Medio se nota más que de Medio a Difícil (medido con
// partidos simulados).
const strength = (force) => (force < 1 ? 1.4 * force : 1.4 + 0.6 * (force - 1));

export const levelText = (level) => level.toFixed(1).replace('.', ',');

export class Rating {
  // key: dónde se guarda. Dos personas en el mismo ordenador tienen un nivel aparte, como pareja.
  constructor(key = 'padel.nivel') {
    this.key = key;
    const { level, points } = readStore(key);
    this.level = level >= LEVEL.MIN && level <= LEVEL.MAX ? level : LEVEL.START;
    this.points = Number.isInteger(points) && points > 0 ? points : 0;
    this.startMatch();
  }

  startMatch() {
    this.before = this.level;
  }

  // Lo que ha cambiado en este partido, con un decimal como se enseña.
  get change() {
    return (Math.round(this.level * 10) - Math.round(this.before * 10)) / 10;
  }

  // Fuerza de un rival a tu nivel.
  get rivalForce() {
    return forceOf(this.level) - EASE;
  }

  // won: si has ganado el punto. force: la del rival.
  point(won, force, doubles = false) {
    const expected = 1 / (1 + Math.exp(strength(force) - strength(forceOf(this.level))));
    const step = (STEP.LATER + STEP.FIRST * Math.exp(-this.points / STEP.POINTS)) * (doubles ? DOUBLES_SHARE : 1);
    this.level = Math.min(LEVEL.MAX, Math.max(LEVEL.MIN, this.level + step * ((won ? 1 : 0) - expected)));
    this.points++;
    writeStore(this.key, { level: Math.round(this.level * 1000) / 1000, points: this.points });
  }
}
