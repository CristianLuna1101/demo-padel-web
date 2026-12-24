import { CHALLENGES } from '../config/challenges.js';
import { LOOK } from '../config/look.js';
import { readStore, writeStore } from '../config/options.js';
import { trophies } from './Tournament.js';

// Cómo van los retos de esta persona. Se guardan en el navegador. No depende de los gráficos: el juego le cuenta cada
// punto y cada partido, y devuelve los retos que se acaban de conseguir.
const KEY = 'padel.retos';
const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);
const goalOf = (c) => c.goal ?? 1;

export class Challenges {
  constructor() {
    const saved = readStore(KEY);
    this.times = Object.fromEntries(CHALLENGES.map((c) => [c.id, Math.min(goalOf(c), count(saved.times?.[c.id]))]));
    // Cuántos había conseguidos la última vez que se miraron.
    this.seen = count(saved.seen);
    this.startMatch();
    // Las copas ganadas antes de que hubiera retos también cuentan.
    this.cups();
  }

  startMatch() {
    this.turn = { mine: false, behind: false };
    // Si se ha jugado todo en Difícil; antes del primer saque no se sabe.
    this.hard = null;
  }

  progress(c) {
    return { times: this.times[c.id], goal: goalOf(c), done: this.times[c.id] >= goalOf(c) };
  }

  get done() {
    return CHALLENGES.filter((c) => this.progress(c).done);
  }

  get news() {
    return this.done.length > this.seen;
  }

  look() {
    this.seen = this.done.length;
    this.#save();
  }

  // El reto que hay que conseguir para poder llevar una opción del aspecto, o null si ya se puede.
  lockOf(part, option) {
    if (option < (LOOK[part].free ?? Infinity)) return null;
    const c = CHALLENGES.find(({ prize }) => prize.part === part && prize.option === option);
    return c && !this.progress(c).done ? c : null;
  }

  // Antes de cada saque. mine: sacas tú; score: puntos tuyos y del rival, como en el marcador; level: el de la IA.
  serve({ mine, score, level }) {
    this.turn.mine = mine;
    this.turn.behind ||= score[0] === '0' && score[1] === '40';
    this.hard = this.hard !== false && level === 'hard';
  }

  point({ winner, kind, type, rally, out }) {
    const { mine, behind } = this.turn;
    if (type !== 'point') this.turn.behind = false;
    return this.#add((c) => c.point?.({ won: winner === 'player', kind, type, rally, out: !!out, mine, behind }));
  }

  match({ won, doubles, online }) {
    const got = this.#add((c) => c.match?.({ won, doubles, online, hard: this.hard === true }));
    return [...got, ...this.cups()];
  }

  cups() {
    return this.#add((c) => c.cup && trophies(c.cup, false) + trophies(c.cup, true) > 0);
  }

  #add(counts) {
    const got = CHALLENGES.filter((c) => {
      const { times, goal, done } = this.progress(c);
      if (done || !counts(c)) return false;
      this.times[c.id] = times + 1;
      this.changed = true;
      return times + 1 >= goal;
    });
    if (this.changed) this.#save();
    this.changed = false;
    return got;
  }

  #save() {
    writeStore(KEY, { times: this.times, seen: this.seen });
  }
}
