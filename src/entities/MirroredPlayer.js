import { Player } from './Player.js';
import { resetContacts } from '../physics/PhysicsEngine.js';
import { TEAM_VIEW, mirroredVector, flip } from './MirroredAI.js';

// Jugador humano en Z < 0 (el invitado online). Ve la pista girada 180°, como si jugara en Z > 0,
// así que sus controles (mover y apuntar) llegan ya en su propio sistema y se usan tal cual.
export class MirroredPlayer {
  constructor() {
    this.inner = new Player();
    this.pos = mirroredVector(this.inner.pos);
    this.view = { pos: {}, vel: {} };
    this.human = true;
  }

  get swingTimer() { return this.inner.swingTimer; }
  set swingTimer(t) { this.inner.swingTimer = t; }
  get charge() { return this.inner.charge; }
  set charge(c) { this.inner.charge = c; }
  get shotSide() { return this.inner.shotSide; }
  get shotType() { return this.inner.shotType; }
  get lastShot() { return this.inner.lastShot; }
  get lastMiss() { return this.inner.lastMiss; }
  get spent() { return this.inner.spent; }

  move(dt, input) {
    this.inner.move(dt, input);
  }

  #syncView(ball) {
    const v = this.view;
    Object.assign(v, ball, { pos: flip(ball.pos), vel: flip(ball.vel), lastHitBy: TEAM_VIEW[ball.lastHitBy] ?? null });
    v.lastWall = ball.lastWall && { ...ball.lastWall, side: -ball.lastWall.side };
    return v;
  }

  update(dt, input, ball) {
    const view = this.#syncView(ball);
    const hit = this.inner.update(dt, input, view);
    if (!hit) return false;
    Object.assign(ball.vel, flip(view.vel));
    resetContacts(ball);
    ball.spin = view.spin;
    ball.lastHitBy = 'ai';
    return true;
  }
}
