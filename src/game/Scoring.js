export const SCORING = { TIEBREAK_POINTS: 7, TIEBREAK_ENDS_EVERY: 6 };

// Duración del partido. El corto es el "set a cuatro" del reglamento: a 4 juegos y, con 4-4, tie-break.
export const FORMATS = {
  short: { label: 'Corto', long: 'Un set a 4 juegos', tag: 'A 4 juegos', setGames: 4, setsToWin: 1 },
  set: { label: '1 set', long: 'Un set', tag: 'A un set', setGames: 6, setsToWin: 1 },
  best3: { label: '3 sets', long: 'Al mejor de 3 sets', setGames: 6, setsToWin: 2 },
};

// Qué pasa con 40-40. decidesAt: puntos de cada equipo con los que el siguiente punto decide el juego.
// Star Point (circuito profesional desde 2026): dos ventajas y, si se vuelve a iguales, punto decisivo.
export const DEUCE_RULES = {
  golden: { label: 'Punto de oro', decidesAt: 3 },
  star: { label: 'Star Point', decidesAt: 5 },
  advantage: { label: 'Ventaja', decidesAt: Infinity },
};

// Puntos de cada ronda de un americano (ver Americano.js). Con cualquiera de ellos los cuatro sacan lo mismo.
export const ROUND_POINTS = [16, 24, 32];
export const validRoundPoints = (v, fallback = ROUND_POINTS[0]) => (ROUND_POINTS.includes(v) ? v : fallback);
const SERVES_IN_A_ROW = 2;

// Duración y regla válidas, vengan del menú, de lo guardado en el navegador o de la red.
const has = (table, key) => typeof key === 'string' && Object.hasOwn(table, key);
export const validFormat = (v, fallback = 'best3') => (has(FORMATS, v) ? v : fallback);
export const validDeuce = (v, fallback = 'golden') => (has(DEUCE_RULES, v) ? v : fallback);

const POINT_LABELS = ['0', '15', '30', '40'];
const rival = (who) => (who === 'player' ? 'ai' : 'player');
const zero = () => ({ player: 0, ai: 0 });

export class MatchScore {
  constructor({ deuce, format, firstServer = 'player' } = {}) {
    this.deuce = validDeuce(deuce);
    this.format = validFormat(format);
    this.sets = [];
    this.setsWon = zero();
    this.games = zero();
    this.points = zero();
    this.tiebreak = false;
    this.tiebreakServer = null;
    this.gameServer = firstServer;
    this.endsSwapped = false;
    this.winner = null;
  }

  get server() {
    if (!this.tiebreak) return this.gameServer;
    const turn = Math.floor((this.points.player + this.points.ai + 1) / 2);
    return turn % 2 === 0 ? this.tiebreakServer : rival(this.tiebreakServer);
  }

  get serveSide() {
    return (this.points.player + this.points.ai) % 2 === 0 ? 'right' : 'left';
  }

  // Punto de oro o Star Point: quien lo gana se lleva el juego.
  get isDecisive() {
    const { player, ai } = this.points;
    return !this.tiebreak && player === ai && player === DEUCE_RULES[this.deuce].decidesAt;
  }

  get isDeuce() {
    return !this.tiebreak && !this.isDecisive && this.points.player >= 3 && this.points.player === this.points.ai;
  }

  get advantage() {
    if (this.tiebreak) return null;
    const { player, ai } = this.points;
    if (Math.min(player, ai) < 3 || player === ai) return null;
    return player > ai ? 'player' : 'ai';
  }

  // Lo que se está jugando, para el marcador.
  get tag() {
    if (this.winner) return 'Final';
    if (this.tiebreak) return 'Tie-break';
    if (this.isDecisive) return DEUCE_RULES[this.deuce].label;
    const set = this.setsToWin > 1 ? `Set ${this.sets.length + 1}` : FORMATS[this.format].tag;
    return this.deuce === 'golden' ? set : `${set} · ${DEUCE_RULES[this.deuce].label}`;
  }

  get setsToWin() {
    return FORMATS[this.format].setsToWin;
  }

  pointLabel(who) {
    if (this.tiebreak) return String(this.points[who]);
    const adv = this.advantage;
    if (adv) return adv === who ? 'AD' : '40';
    return POINT_LABELS[Math.min(3, this.points[who])];
  }

  pointWon(winner) {
    if (this.winner) return { type: 'match', changeEnds: false };
    const loser = rival(winner);
    const decisive = this.isDecisive;
    this.points[winner]++;
    const p = this.points;

    if (this.tiebreak) {
      if (p[winner] >= SCORING.TIEBREAK_POINTS && p[winner] - p[loser] >= 2) {
        const result = this.#gameWon(winner, { ...p });
        this.gameServer = rival(this.tiebreakServer);
        return result;
      }
      return this.#result('point', (p.player + p.ai) % SCORING.TIEBREAK_ENDS_EVERY === 0);
    }

    if (decisive || (p[winner] >= 4 && p[winner] - p[loser] >= 2)) {
      this.gameServer = rival(this.gameServer);
      return { ...this.#gameWon(winner, null), decisive };
    }
    return this.#result('point', false);
  }

  #gameWon(winner, tiebreakPoints) {
    const loser = rival(winner);
    const g = this.games;
    g[winner]++;
    this.points = zero();
    this.tiebreak = false;
    const changeEnds = (g.player + g.ai) % 2 === 1;
    const { setGames, setsToWin } = FORMATS[this.format];

    const setOver = tiebreakPoints || (g[winner] >= setGames && g[winner] - g[loser] >= 2);
    if (!setOver) {
      if (g.player === setGames && g.ai === setGames) {
        this.tiebreak = true;
        this.tiebreakServer = this.gameServer;
      }
      return this.#result('game', changeEnds, winner);
    }

    this.sets.push({ player: g.player, ai: g.ai, tiebreak: tiebreakPoints });
    this.setsWon[winner]++;
    this.games = zero();
    if (this.setsWon[winner] >= setsToWin) {
      this.winner = winner;
      return this.#result('match', false, winner);
    }
    return this.#result('set', changeEnds, winner);
  }

  #result(type, changeEnds, winner = null) {
    if (changeEnds) this.endsSwapped = !this.endsSwapped;
    return { type, changeEnds, winner };
  }

  // "6-4 3-6 7-6(5)": el número entre paréntesis son los puntos del perdedor del tie-break.
  setsText(first = 'player') {
    const second = rival(first);
    return this.sets
      .map((s) => {
        const tb = s.tiebreak ? `(${Math.min(s.tiebreak.player, s.tiebreak.ai)})` : '';
        return `${s[first]}-${s[second]}${tb}`;
      })
      .join('  ');
  }
}

// Ronda de un americano: se juega un número fijo de puntos y cada uno vale uno, así que puede acabar en empate.
export class RoundScore {
  constructor({ total, firstServer = 'player' }) {
    this.total = validRoundPoints(total);
    this.firstServer = firstServer;
    this.points = zero();
    this.winner = null;
    // Lo que en un partido lleva juegos y sets, y aquí no cuenta.
    this.deuce = 'golden';
    this.format = null;
    this.sets = [];
    this.setsWon = zero();
    this.games = zero();
    this.tiebreak = this.isDecisive = this.isDeuce = this.endsSwapped = false;
    this.advantage = null;
  }

  get played() {
    return this.points.player + this.points.ai;
  }

  get isLast() {
    return this.played === this.total - 1;
  }

  get server() {
    return Math.floor(this.played / SERVES_IN_A_ROW) % 2 === 0 ? this.firstServer : rival(this.firstServer);
  }

  get serveSide() {
    return this.played % 2 === 0 ? 'right' : 'left';
  }

  get tag() {
    return this.played === this.total ? 'Final' : `Punto ${this.played + 1} de ${this.total}`;
  }

  pointLabel(who) {
    return String(this.points[who]);
  }

  pointWon(winner) {
    if (this.played < this.total) this.points[winner]++;
    const over = this.played === this.total;
    const { player, ai } = this.points;
    if (over && player !== ai) this.winner = player > ai ? 'player' : 'ai';
    return { type: over ? 'match' : 'point', changeEnds: false, winner: this.winner };
  }

  setsText(first = 'player') {
    return `${this.points[first]}-${this.points[rival(first)]}`;
  }
}
