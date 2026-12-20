import { predictTrajectory } from '../physics/PhysicsEngine.js';

// Dobles: reparte cada bola entre los dos jugadores de un equipo según el carril (lado de la pista)
// por el que va a llegar. Si va por el centro, la toma el que esté más cerca.
const LANE_X = 2.3;
const CENTER = 0.5;
// El compañero del jugador se coloca siempre en el lado contrario al tuyo (con margen para no cambiar a cada paso).
const HUMAN_SIDE_X = 0.8;
const PREDICT = { HORIZON: 3.5, DT: 1 / 30 };

const dist2 = (a, x, z) => (a.pos.x - x) ** 2 + (a.pos.z - z) ** 2;

export class TeamCoordinator {
  // side: +1 equipo del jugador (Z > 0), -1 equipo rival. human: el jugador (no se le asigna nada, juega lo que quiera).
  constructor(side, bots, human = null) {
    this.side = side;
    this.team = side > 0 ? 'player' : 'ai';
    this.bots = bots;
    this.human = human;
    this.key = '';
  }

  // Al preparar cada saque: cada uno se queda en el lado en el que empieza el punto.
  newPoint() {
    for (const b of this.bots) {
      b.lane = Math.sign(b.pos.x) || 1;
      b.laneX = b.lane * LANE_X;
    }
    this.key = '';
  }

  update(ball) {
    if (this.human && Math.abs(this.human.pos.x) > HUMAN_SIDE_X) {
      const lane = -Math.sign(this.human.pos.x);
      for (const b of this.bots) {
        b.lane = lane;
        b.laneX = lane * LANE_X;
      }
    }
    const key = `${ball.lastHitBy}|${ball.walls}|${ball.active}`;
    if (key === this.key) return;
    this.key = key;
    if (!ball.active || !ball.lastHitBy || ball.lastHitBy === this.team) return;
    const p = this.#arrival(ball) ?? ball.pos;
    const mates = this.human ? [...this.bots, this.human] : this.bots;
    const byLane = Math.abs(p.x) > CENTER ? mates.find((m) => (m.lane ?? Math.sign(m.pos.x)) === Math.sign(p.x)) : null;
    const taker = byLane ?? mates.reduce((a, b) => (dist2(b, p.x, p.z) < dist2(a, p.x, p.z) ? b : a));
    for (const b of this.bots) b.assigned = b === taker;
  }

  // Primer bote en nuestro campo (o último punto en nuestro lado si no llega a botar).
  #arrival(ball) {
    let last = null;
    for (const s of predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT)) {
      if (Math.sign(s.z) !== this.side) continue;
      if (s.bounces >= 1) return { x: s.x, z: s.z };
      last = { x: s.x, z: s.z };
      if (!s.active) break;
    }
    return last;
  }
}
