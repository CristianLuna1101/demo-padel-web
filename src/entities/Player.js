import { PHYSICS, PLAYER } from '../config/constants.js';
import { resetContacts } from '../physics/PhysicsEngine.js';

const BOUNDS = { X_MIN: -4.6, X_MAX: 4.6, Z_MIN: 0.6, Z_MAX: 9.6 };
const HIT_CENTER_Y = 1.0;
const HIT_RADIUS = 1.6;
const NET_CLEARANCE = 0.95 + PHYSICS.BALL_RADIUS;
const CHARGE_TIME = 0.8;
export const SWING_TIME = 0.25;
const FLAT_SPEED = { MIN: 12, MAX: PLAYER.FLAT_POWER + 6, FLOOR: 3 };
const LOB_TIME = { MIN: 1.6, MAX: 2.1 };
const LOB_DEPTH = { MIN: -9, MAX: -6 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;

function solveFlight(from, target, t) {
  const g = PHYSICS.GRAVITY;
  const k = 1 + PHYSICS.AIR_DRAG * t * 0.5;
  const vel = {
    x: ((target.x - from.x) / t) * k,
    y: ((target.y - from.y - 0.5 * g * t * t) / t) * k,
    z: ((target.z - from.z) / t) * k,
  };
  const tn = (from.z * k) / -vel.z;
  const yNet = from.y + (vel.y / k) * tn + 0.5 * g * tn * tn;
  return { vel, clearsNet: yNet >= NET_CLEARANCE };
}

export class Player {
  constructor() {
    this.pos = { x: 0, y: 0, z: 7.5 };
    this.charge = 0;
    this.swingTimer = 0;
    this.shotSide = 'forehand';
  }

  update(dt, input, ball) {
    const len = Math.hypot(input.moveX, input.moveZ);
    if (len > 0) {
      const s = (PLAYER.SPEED * dt) / Math.max(1, len);
      this.pos.x = clamp(this.pos.x + input.moveX * s, BOUNDS.X_MIN, BOUNDS.X_MAX);
      this.pos.z = clamp(this.pos.z + input.moveZ * s, BOUNDS.Z_MIN, BOUNDS.Z_MAX);
    }

    this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (ball.active && this.swingTimer <= 0) {
      const ballLeft = this.pos.z >= 0 ? ball.pos.x < this.pos.x : ball.pos.x > this.pos.x;
      this.shotSide = ballLeft ? 'backhand' : 'forehand';
    }
    if (input.isCharging) this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
    if (!input.releaseHit) return false;

    const charge = this.charge;
    this.charge = 0;
    this.swingTimer = SWING_TIME;

    const dx = ball.pos.x - this.pos.x;
    const dy = ball.pos.y - HIT_CENTER_Y;
    const dz = ball.pos.z - this.pos.z;
    if (!ball.active || ball.pos.z <= 0 || Math.hypot(dx, dy, dz) > HIT_RADIUS) return false;

    const from = ball.pos;
    let shot;
    if (input.hitType === 'lob') {
      const target = { x: input.aimX, y: 0, z: clamp(input.aimZ, LOB_DEPTH.MIN, LOB_DEPTH.MAX) };
      let t = lerp(LOB_TIME.MIN, LOB_TIME.MAX, charge);
      shot = solveFlight(from, target, t);
      while (!shot.clearsNet && t < 4) shot = solveFlight(from, target, (t *= 1.1));
    } else {
      const target = { x: input.aimX, y: 0, z: input.aimZ };
      const dist = Math.hypot(target.x - from.x, target.z - from.z);
      let speed = lerp(FLAT_SPEED.MIN, FLAT_SPEED.MAX, charge);
      shot = solveFlight(from, target, dist / speed);
      while (!shot.clearsNet && speed > FLAT_SPEED.FLOOR) {
        speed *= 0.92;
        shot = solveFlight(from, target, dist / speed);
      }
    }

    Object.assign(ball.vel, shot.vel);
    resetContacts(ball);
    ball.lastHitBy = 'player';
    return true;
  }
}
