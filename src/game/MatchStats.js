const zero = () => ({ player: 0, ai: 0 });
const rival = (who) => (who === 'player' ? 'ai' : 'player');

// Datos del partido para la pantalla final. Cada punto acaba de una de estas formas (kind):
// 'winner' golpe ganador, 'ace' saque directo, 'error' fallo del último que golpeó y 'double' doble falta.
export class MatchStats {
  constructor() {
    this.time = 0;
    this.rally = 0;
    this.longest = 0;
    this.points = zero();
    this.winners = zero();
    this.errors = zero();
    this.aces = zero();
    this.doubles = zero();
    this.speed = zero();
  }

  hit(team, speed) {
    this.rally++;
    this.speed[team] = Math.max(this.speed[team], speed);
  }

  point(winner, kind) {
    this.points[winner]++;
    this.longest = Math.max(this.longest, this.rally);
    if (kind === 'double') this.doubles[rival(winner)]++;
    else if (kind === 'error') this.errors[rival(winner)]++;
    else this.winners[winner]++;
    if (kind === 'ace') this.aces[winner]++;
  }

  // Lo que se manda al navegador al acabar un partido online.
  toJSON() {
    const { time, longest, points, winners, errors, aces, doubles, speed } = this;
    return { time, longest, points, winners, errors, aces, doubles, speed };
  }
}
