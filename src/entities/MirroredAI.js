import { AIController } from './AIController.js';
import { resetContacts } from '../physics/PhysicsEngine.js';

// Compañero IA del jugador en dobles. Reutiliza AIController (pensado para jugar en Z < 0)
// viendo la pista girada 180°: x → -x, z → -z, y los equipos intercambiados.
export const TEAM_VIEW = { player: 'ai', ai: 'player' };

// Vector en coordenadas del mundo que lee y escribe el vector interno girado.
export function mirroredVector(inner) {
  const v = {};
  for (const [k, sign] of [['x', -1], ['y', 1], ['z', -1]]) {
    Object.defineProperty(v, k, { enumerable: true, get: () => sign * inner[k], set: (val) => (inner[k] = sign * val) });
  }
  return v;
}

export const flip = (v) => ({ x: -v.x, y: v.y, z: -v.z });

export class MirroredAI {
  constructor(level, { force = null } = {}) {
    this.ai = new AIController(level, { partner: true, force });
    this.pos = mirroredVector(this.ai.pos);
    this.aimPos = mirroredVector(this.ai.aimPos);
    this.view = { pos: {}, vel: {} };
  }

  get level() { return this.ai.level; }
  get swingTimer() { return this.ai.swingTimer; }
  set swingTimer(t) { this.ai.swingTimer = t; }
  get shotSide() { return this.ai.shotSide; }
  get shotType() { return this.ai.shotType; }
  get lastShot() { return this.ai.lastShot; }
  get assigned() { return this.ai.assigned; }
  set assigned(a) { this.ai.assigned = a; }
  get laneX() { return -this.ai.laneX; }
  set laneX(x) { this.ai.laneX = -x; }

  setForce(force) {
    this.ai.setForce(force);
  }

  setDifficulty(level) {
    this.ai.setDifficulty(level);
  }

  newPoint() {
    this.ai.newPoint();
  }

  serveChoice(second, boxSign) {
    return this.ai.serveChoice(second, boxSign);
  }

  #syncView(ball) {
    const v = this.view;
    Object.assign(v, ball, { pos: flip(ball.pos), vel: flip(ball.vel), lastHitBy: TEAM_VIEW[ball.lastHitBy] ?? null });
    v.lastWall = ball.lastWall && { ...ball.lastWall, side: -ball.lastWall.side };
    return v;
  }

  update(dt, ball, opponentPos = null, canHit = true) {
    const view = this.#syncView(ball);
    const hit = this.ai.update(dt, view, opponentPos && flip(opponentPos), canHit);
    if (!hit) return false;
    Object.assign(ball.vel, flip(view.vel));
    resetContacts(ball);
    ball.spin = view.spin;
    ball.lastHitBy = 'player';
    return true;
  }
}
