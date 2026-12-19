import { PLAYER } from '../config/constants.js';
import { resetContacts } from '../physics/PhysicsEngine.js';
import { planShot, planOutsideReturn, resolveShotType } from '../game/ShotPlanner.js';
import { constrainMove, doorMagnet, canReachAcross, isHittableBy } from '../game/CourtBounds.js';

const Z_RANGE = [0.6, 9.6];
const REACH = { H: 1.3, Y_MIN: 0.08, Y_MAX: 2.75, SWEET_H: 0.75, SWEET_BAND: 0.3 };
const CHARGE_TIME = 0.7;
const CHARGE_MOVE_SLOW = 0.8;
const HIT_WINDOW = 0.14;
const SCATTER = 1.2;
export const SWING_TIME = 0.25;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

export class Player {
  constructor() {
    this.pos = { x: 0, y: 0, z: 7.5 };
    this.charge = 0;
    this.swingTimer = 0;
    this.shotSide = 'forehand';
    this.shotType = 'flat';
    this.pending = null;
    this.lastShot = null;
    this.lastQuality = 1;
  }

  // Calidad del contacto: 1 en la zona dulce de la pala, baja si la bola llega pegada al cuerpo o muy estirado.
  static contactQuality(dx, dz) {
    const h = Math.hypot(dx, dz);
    const off = Math.max(0, Math.abs(h - REACH.SWEET_H) - REACH.SWEET_BAND) / (REACH.H - REACH.SWEET_H - REACH.SWEET_BAND);
    return clamp(1 - 0.45 * off, 0.4, 1);
  }

  inReach(ball) {
    if (!ball.active || ball.lastHitBy === 'player' || !isHittableBy(ball, 1) || !canReachAcross(this.pos.x, ball)) return false;
    const h = Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    return h <= REACH.H && ball.pos.y >= REACH.Y_MIN && ball.pos.y <= REACH.Y_MAX;
  }

  update(dt, input, ball) {
    const len = Math.hypot(input.moveX, input.moveZ);
    if (len > 0) {
      const slow = input.isCharging ? CHARGE_MOVE_SLOW : 1;
      const s = (PLAYER.SPEED * slow * dt) / Math.max(1, len);
      doorMagnet(this.pos, input.moveX, 1, dt);
      const next = { x: this.pos.x + input.moveX * s, z: this.pos.z + input.moveZ * s };
      Object.assign(this.pos, constrainMove(this.pos, next, 1, Z_RANGE, true));
    }

    this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (ball.active && this.swingTimer <= 0) {
      const ballLeft = ball.pos.x < this.pos.x;
      this.shotSide = ballLeft ? 'backhand' : 'forehand';
    }
    if (input.isCharging) {
      this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
      this.shotType = resolveShotType(input.hitType, ball.pos.y, this.charge, this.pos.z);
    }

    if (input.releaseHit) {
      this.pending = { hitType: input.hitType, charge: this.charge, timer: HIT_WINDOW };
      this.shotType = resolveShotType(input.hitType, ball.pos.y, this.charge, this.pos.z);
      this.charge = 0;
      this.swingTimer = SWING_TIME;
    }
    if (!this.pending) return false;

    if (input.blockHit || !this.inReach(ball)) {
      this.pending.timer -= dt;
      if (this.pending.timer <= 0) this.pending = null;
      return false;
    }

    const { hitType, charge } = this.pending;
    this.pending = null;
    return this.#strike(ball, hitType, charge, input);
  }

  #strike(ball, hitType, charge, input) {
    const from = { ...ball.pos };
    const quality = Player.contactQuality(from.x - this.pos.x, from.z - this.pos.z);
    const type = resolveShotType(hitType, from.y, charge, this.pos.z);
    const scatter = (1 - quality) * SCATTER;
    const aim = { x: input.aimX + gauss() * scatter, z: input.aimZ + gauss() * scatter };
    const power = charge * (0.85 + 0.15 * quality);
    const shot = planOutsideReturn(from, aim, power, 1, type) ?? planShot(type, from, aim, power, 1);

    Object.assign(ball.vel, shot.vel);
    resetContacts(ball);
    ball.spin = shot.spin;
    ball.lastHitBy = 'player';
    this.shotType = shot.type;
    this.lastShot = shot.type;
    this.lastQuality = quality;
    return true;
  }
}
