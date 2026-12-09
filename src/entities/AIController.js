import { PHYSICS, PLAYER } from '../config/constants.js';
import { stepBall } from '../physics/PhysicsEngine.js';

const BOUNDS = { X_MIN: -4.5, X_MAX: 4.5, Z_MIN: -9.4, Z_MAX: -0.8 };
const TARGET = { X_MIN: -4.0, X_MAX: 4.0, Z_MIN: 4.5, Z_MAX: 8.8 };
const HOME = { x: 0, z: -7.5 };
const HIT_CENTER_Y = 1.0;
const HIT_RADIUS = 1.6;
const REACH = 0.9;
const NET_CLEARANCE = 0.95 + PHYSICS.BALL_RADIUS;
const SWING_TIME = 0.25;
const COOLDOWN = 0.4;
const PREDICT = { DT: 1 / 60, HORIZON: 2.5, REFRESH: 0.1, Y_MIN: 0.25, Y_MAX: 1.5 };
const FLAT_SPEED = { MIN: 13, MAX: 19, FLOOR: 3 };
const LOB_TIME = { MIN: 1.7, MAX: 2.0 };
const NET_RUSH_Z = 3.5;
const LOB_CHANCE = 0.6;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const rand = (min, max) => min + Math.random() * (max - min);

function solveFlight(from, target, t) {
  const g = PHYSICS.GRAVITY;
  const k = 1 + PHYSICS.AIR_DRAG * t * 0.5;
  const vel = {
    x: ((target.x - from.x) / t) * k,
    y: ((target.y - from.y - 0.5 * g * t * t) / t) * k,
    z: ((target.z - from.z) / t) * k,
  };
  const tn = (-from.z * k) / vel.z;
  const yNet = from.y + (vel.y / k) * tn + 0.5 * g * tn * tn;
  return { vel, clearsNet: yNet >= NET_CLEARANCE };
}

export class AIController {
  constructor() {
    this.pos = { x: HOME.x, y: 0, z: HOME.z };
    this.swingTimer = 0;
    this.shotSide = 'forehand';
    this.aimPos = { x: 0, y: 0, z: 7 };
    this.cooldown = 0;
    this.moveTarget = { x: HOME.x, z: HOME.z };
    this.predictTimer = 0;
  }

  update(dt, ball, opponentPos = null) {
    this.swingTimer = Math.max(0, this.swingTimer - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.predictTimer -= dt;

    const incoming = ball.active && (ball.vel.z < 0 || ball.pos.z < 0) && ball.lastHitBy !== 'ai';

    if (incoming) {
      if (this.predictTimer <= 0) {
        this.#predictIntercept(ball);
        this.predictTimer = PREDICT.REFRESH;
      }
      if (this.swingTimer <= 0) this.shotSide = ball.pos.x > this.pos.x ? 'backhand' : 'forehand';

      const dist = Math.hypot(ball.pos.x - this.pos.x, ball.pos.y - HIT_CENTER_Y, ball.pos.z - this.pos.z);
      if (dist <= HIT_RADIUS && ball.pos.z < 0 && this.cooldown <= 0) {
        this.#hit(ball, opponentPos);
        return true;
      }
    } else {
      this.moveTarget.x = HOME.x;
      this.moveTarget.z = HOME.z;
    }

    this.#moveTowards(this.moveTarget, dt);
    return false;
  }

  #predictIntercept(ball) {
    const sim = { ...ball, pos: { ...ball.pos }, vel: { ...ball.vel } };
    let fallback = null;
    for (let t = PREDICT.DT; t <= PREDICT.HORIZON && sim.active; t += PREDICT.DT) {
      stepBall(sim, PREDICT.DT);
      const { x, y, z } = sim.pos;
      if (z > BOUNDS.Z_MAX) continue;
      const tx = clamp(x, BOUNDS.X_MIN, BOUNDS.X_MAX);
      const tz = clamp(z, BOUNDS.Z_MIN, BOUNDS.Z_MAX);
      if (y < PREDICT.Y_MIN || y > PREDICT.Y_MAX) continue;
      fallback ??= { x: tx, z: tz };
      const travel = Math.hypot(tx - this.pos.x, tz - this.pos.z) - REACH;
      if (travel <= PLAYER.SPEED * t) {
        this.moveTarget.x = tx;
        this.moveTarget.z = tz;
        return;
      }
    }
    if (fallback) Object.assign(this.moveTarget, fallback);
  }

  #hit(ball, opponentPos) {
    const from = ball.pos;
    const lob = opponentPos && opponentPos.z < NET_RUSH_Z && Math.random() < LOB_CHANCE;
    const crossCourt = Math.random() < 0.55;
    const side = Math.sign(from.x) || (Math.random() < 0.5 ? -1 : 1);
    const target = {
      x: clamp((crossCourt ? -side : side) * rand(1.5, 4.0), TARGET.X_MIN, TARGET.X_MAX),
      y: 0,
      z: lob ? rand(7.2, TARGET.Z_MAX) : rand(TARGET.Z_MIN, TARGET.Z_MAX),
    };

    let shot;
    if (lob) {
      let t = rand(LOB_TIME.MIN, LOB_TIME.MAX);
      shot = solveFlight(from, target, t);
      while (!shot.clearsNet && t < 4) shot = solveFlight(from, target, (t *= 1.1));
    } else {
      const dist = Math.hypot(target.x - from.x, target.z - from.z);
      let speed = rand(FLAT_SPEED.MIN, FLAT_SPEED.MAX);
      shot = solveFlight(from, target, dist / speed);
      while (!shot.clearsNet && speed > FLAT_SPEED.FLOOR) {
        speed *= 0.92;
        shot = solveFlight(from, target, dist / speed);
      }
    }

    Object.assign(ball.vel, shot.vel);
    ball.bounces = 0;
    ball.lastHitBy = 'ai';
    this.aimPos.x = target.x;
    this.aimPos.z = target.z;
    this.swingTimer = SWING_TIME;
    this.cooldown = COOLDOWN;
  }

  #moveTowards(target, dt) {
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-3) {
      const step = Math.min(d, PLAYER.SPEED * dt);
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
    }
    this.pos.x = clamp(this.pos.x, BOUNDS.X_MIN, BOUNDS.X_MAX);
    this.pos.z = clamp(this.pos.z, BOUNDS.Z_MIN, BOUNDS.Z_MAX);
  }
}
