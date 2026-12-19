export const SCORING = { SET_GAMES: 6, TIEBREAK_POINTS: 7, SETS_TO_WIN: 2, TIEBREAK_ENDS_EVERY: 6 };

const POINT_LABELS = ['0', '15', '30', '40'];
const rival = (who) => (who === 'player' ? 'ai' : 'player');
const zero = () => ({ player: 0, ai: 0 });

export class MatchScore {
  constructor({ goldenPoint = true, firstServer = 'player' } = {}) {
    this.goldenPoint = goldenPoint;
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

  get isGoldenPoint() {
    return this.goldenPoint && !this.tiebreak && this.points.player === 3 && this.points.ai === 3;
  }

  get isDeuce() {
    return !this.goldenPoint && !this.tiebreak && this.points.player >= 3 && this.points.player === this.points.ai;
  }

  get advantage() {
    if (this.goldenPoint || this.tiebreak) return null;
    const { player, ai } = this.points;
    if (Math.min(player, ai) < 3 || player === ai) return null;
    return player > ai ? 'player' : 'ai';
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
    const wasGolden = this.isGoldenPoint;
    this.points[winner]++;
    const p = this.points;

    if (this.tiebreak) {
      if (p[winner] >= SCORING.TIEBREAK_POINTS && p[winner] - p[loser] >= 2) {
        const result = this.#gameWon(winner, { ...p });
        this.gameServer = rival(this.tiebreakServer);
        return result;
      }
      return this.#result('point', (p.player + p.ai) % SCORING.TIEBREAK_ENDS_EVERY === 0, wasGolden);
    }

    if (p[winner] >= 4 && (this.goldenPoint || p[winner] - p[loser] >= 2)) {
      this.gameServer = rival(this.gameServer);
      return { ...this.#gameWon(winner, null), golden: wasGolden };
    }
    return this.#result('point', false, wasGolden);
  }

  #gameWon(winner, tiebreakPoints) {
    const loser = rival(winner);
    const g = this.games;
    g[winner]++;
    this.points = zero();
    this.tiebreak = false;
    const changeEnds = (g.player + g.ai) % 2 === 1;

    const setOver = tiebreakPoints || (g[winner] >= SCORING.SET_GAMES && g[winner] - g[loser] >= 2);
    if (!setOver) {
      if (g.player === SCORING.SET_GAMES && g.ai === SCORING.SET_GAMES) {
        this.tiebreak = true;
        this.tiebreakServer = this.gameServer;
      }
      return this.#result('game', changeEnds, false, winner);
    }

    this.sets.push({ player: g.player, ai: g.ai, tiebreak: tiebreakPoints });
    this.setsWon[winner]++;
    this.games = zero();
    if (this.setsWon[winner] >= SCORING.SETS_TO_WIN) {
      this.winner = winner;
      return this.#result('match', false, false, winner);
    }
    return this.#result('set', changeEnds, false, winner);
  }

  #result(type, changeEnds, golden, winner = null) {
    if (changeEnds) this.endsSwapped = !this.endsSwapped;
    return { type, changeEnds, golden, winner };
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
