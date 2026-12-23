import { readStore, writeStore } from '../config/options.js';
import { RIVAL_IDS } from '../config/rivals.js';

// Torneo contra la IA: ocho participantes, cuartos de final, semifinal y final a partidos cortos. Quien pierde
// queda fuera. Aquí están el cuadro, los resultados y las copas ganadas; se guardan en el navegador.
export const ROUNDS = ['Cuartos de final', 'Semifinal', 'Final'];
// force: nivel del rival en cada ronda (0 es Fácil, 1 Medio y 2 Difícil). mate: el de tu pareja en dobles.
export const CUPS = {
  club: { name: 'Copa del Club', the: 'la Copa del Club', level: 'Fácil', force: [0, 0.15, 0.3], mate: 1, color: 0xc9824a },
  open: { name: 'Open de la Ciudad', the: 'el Open de la Ciudad', level: 'Medio', force: [0.5, 0.7, 0.9], mate: 1, color: 0xc4ccd6 },
  premio: { name: 'Gran Premio', the: 'el Gran Premio', level: 'Difícil', force: [1, 1.3, 1.6], mate: 1.3, color: 0xf5c02f },
  master: { name: 'Máster Mundial', the: 'el Máster Mundial', level: 'Muy difícil', force: [1.8, 2.1, 2.4], mate: 1.7, color: 0x5fd4f5 },
};
const SIZE = 8;
const STORAGE_KEY = 'padel.torneo';
const TROPHIES_KEY = 'padel.copas';
// Resultados posibles de un partido corto entre rivales.
const SCORES = [[4, 0], [4, 1], [4, 2], [5, 3], [5, 4]];

function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Un torneo: teams son los ocho participantes (el 0 eres tú, el resto uno o dos rivales) y results, por rondas,
// quién ha ganado cada partido (winner, número de participante) y los juegos de cada lado.
export class Tournament {
  constructor({ cup, doubles, teams, results = [[]] }) {
    Object.assign(this, { cup, doubles, teams, results });
  }

  static start(cup, doubles, random = Math.random) {
    const size = doubles ? 2 : 1;
    const ids = shuffled(RIVAL_IDS, random);
    const teams = [null, ...Array.from({ length: SIZE - 1 }, (_, i) => ids.slice(i * size, (i + 1) * size))];
    return new Tournament({ cup, doubles, teams });
  }

  // Ronda que toca jugar, o la última jugada si ya ha acabado.
  get round() {
    return Math.min(this.results.filter((r) => r.length).length, ROUNDS.length - 1);
  }

  get winner() {
    return this.results[ROUNDS.length - 1]?.[0]?.winner ?? null;
  }

  get won() {
    return this.winner === 0;
  }

  // Ronda en la que te han eliminado, o -1.
  get lostIn() {
    return this.results.findIndex((r) => r.length && r[0].winner !== 0);
  }

  get over() {
    return this.won || this.lostIn >= 0;
  }

  // Los dos participantes de un partido (null si aún no se sabe quién llega).
  players(round, match) {
    if (round === 0) return [match * 2, match * 2 + 1];
    return [match * 2, match * 2 + 1].map((m) => this.results[round - 1]?.[m]?.winner ?? null);
  }

  // Con quién te toca: [id] o [id, id].
  get rivals() {
    return this.teams[this.players(this.round, 0)[1]];
  }

  get force() {
    return CUPS[this.cup].force[this.round];
  }

  // Acaba tu partido (games: juegos tuyos y del rival) y se juegan los demás de la ronda. Si pierdes, se juega
  // también el resto del torneo, para ver quién lo gana.
  finish(won, games, random = Math.random) {
    const first = this.round;
    this.#play(first, { winner: this.players(first, 0)[won ? 0 : 1], games }, random);
    if (!won) for (let r = first + 1; r < ROUNDS.length; r++) this.#play(r, null, random);
  }

  #play(round, mine, random) {
    const matches = SIZE / 2 / 2 ** round;
    this.results[round] = Array.from({ length: matches }, (_, m) => {
      if (m === 0 && mine) return mine;
      const [a, b] = this.players(round, m);
      const score = SCORES[Math.floor(random() * SCORES.length)];
      return random() < 0.5 ? { winner: a, games: [...score] } : { winner: b, games: [score[1], score[0]] };
    });
  }

  toJSON() {
    const { cup, doubles, teams, results } = this;
    return { cup, doubles, teams, results };
  }
}

const isNumber = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

// Un torneo guardado solo vale si está entero: puede ser de otra versión o estar estropeado.
function restore(data) {
  if (!Object.hasOwn(CUPS, data?.cup) || typeof data.doubles !== 'boolean') return null;
  const { teams, results } = data;
  const size = data.doubles ? 2 : 1;
  const goodTeam = (t) => Array.isArray(t) && t.length === size && t.every((id) => RIVAL_IDS.includes(id));
  if (!Array.isArray(teams) || teams.length !== SIZE || !teams.slice(1).every(goodTeam)) return null;
  if (!Array.isArray(results) || results.length > ROUNDS.length) return null;
  const goodRound = (r, i) => Array.isArray(r) && (r.length === SIZE / 2 / 2 ** i || (r.length === 0 && i === results.length - 1))
    && r.every((m) => isNumber(m?.winner, SIZE - 1) && Array.isArray(m.games) && m.games.length === 2 && m.games.every((g) => isNumber(g, 9)));
  if (!results.every(goodRound)) return null;
  const t = new Tournament(data);
  const known = results.every((r, i) => r.every((m, k) => t.players(i, k).includes(m.winner)));
  return known ? t : null;
}

export const loadTournament = () => restore(readStore(STORAGE_KEY));
export const saveTournament = (t) => writeStore(STORAGE_KEY, t);

const kind = (doubles) => (doubles ? 'doubles' : 'single');

// Veces que has ganado una copa.
export function trophies(cup, doubles) {
  const n = readStore(TROPHIES_KEY)[cup]?.[kind(doubles)];
  return isNumber(n, 9999) ? n : 0;
}

export function addTrophy(cup, doubles) {
  const all = readStore(TROPHIES_KEY);
  writeStore(TROPHIES_KEY, { ...all, [cup]: { ...all[cup], [kind(doubles)]: trophies(cup, doubles) + 1 } });
}
