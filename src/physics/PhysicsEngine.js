import { COURT, PHYSICS } from '../config/constants.js';

const REST_VY = 0.4;
const { HALF_WIDTH, HALF_LENGTH, NET, GLASS, FENCE } = COURT;

export function createBallState() {
  return {
    pos: { x: 0, y: 1.2, z: 6 },
    vel: { x: 0, y: 0, z: 0 },
    radius: PHYSICS.BALL_RADIUS,
    bounces: 0,
    lastHitBy: null,
    active: true,
  };
}

function netHeightAt(x) {
  const t = x / HALF_WIDTH;
  return NET.HEIGHT_CENTER + (NET.HEIGHT_POST - NET.HEIGHT_CENTER) * t * t;
}

function sideWallHeight(absZ) {
  if (absZ >= GLASS.SIDE_TALL.Z_MIN) return GLASS.SIDE_TALL.HEIGHT;
  if (absZ >= GLASS.SIDE_LOW.Z_MIN) return GLASS.SIDE_LOW.HEIGHT;
  return FENCE.HEIGHT;
}

function push(events, evt) {
  if (events[events.length - 1] !== evt) events.push(evt);
}

function subStep(ball, h, events) {
  const { pos, vel, radius: r } = ball;

  vel.y += PHYSICS.GRAVITY * h;
  const drag = Math.max(0, 1 - PHYSICS.AIR_DRAG * h);
  vel.x *= drag;
  vel.y *= drag;
  vel.z *= drag;

  const prevX = pos.x;
  const prevZ = pos.z;
  pos.x += vel.x * h;
  pos.y += vel.y * h;
  pos.z += vel.z * h;

  if (pos.y <= r) {
    pos.y = r;
    if (vel.y < -REST_VY) {
      vel.y = -vel.y * PHYSICS.RESTITUTION.FLOOR;
      vel.x *= PHYSICS.FRICTION.FLOOR;
      vel.z *= PHYSICS.FRICTION.FLOOR;
      ball.bounces++;
      push(events, 'floor');
    } else {
      vel.y = 0;
      const roll = Math.max(0, 1 - 1.5 * h);
      vel.x *= roll;
      vel.z *= roll;
    }
  }

  const crossedNet = (prevZ - NET.Z) * (pos.z - NET.Z) <= 0 && prevZ !== pos.z;
  if (crossedNet && pos.y - r <= netHeightAt(pos.x)) {
    const side = Math.sign(prevZ - NET.Z) || 1;
    pos.z = NET.Z + side * r;
    vel.z = -vel.z * PHYSICS.RESTITUTION.NET;
    vel.x *= 0.5;
    vel.y *= 0.5;
    push(events, 'net');
  }

  const absZ = Math.abs(pos.z);
  if (Math.abs(pos.x) >= HALF_WIDTH - r && Math.sign(vel.x) === Math.sign(pos.x)) {
    if (Math.abs(prevX) <= HALF_WIDTH && pos.y <= sideWallHeight(absZ)) {
      pos.x = Math.sign(pos.x) * (HALF_WIDTH - r);
      if (absZ >= FENCE.Z_MAX) {
        vel.x = -vel.x * PHYSICS.RESTITUTION.GLASS;
        vel.y *= PHYSICS.FRICTION.GLASS;
        vel.z *= PHYSICS.FRICTION.GLASS;
        push(events, 'glass');
      } else {
        const speed = Math.hypot(vel.x, vel.y, vel.z);
        const n = PHYSICS.FENCE_NOISE * speed;
        vel.x = -vel.x * PHYSICS.RESTITUTION.FENCE;
        vel.y = vel.y * PHYSICS.FRICTION.FENCE + (Math.random() - 0.5) * n;
        vel.z = vel.z * PHYSICS.FRICTION.FENCE + (Math.random() - 0.5) * n;
        push(events, 'fence');
      }
    }
  }

  if (absZ >= HALF_LENGTH - r && Math.sign(vel.z) === Math.sign(pos.z) && Math.abs(prevZ) <= HALF_LENGTH && pos.y <= GLASS.BACK.HEIGHT) {
    pos.z = Math.sign(pos.z) * (HALF_LENGTH - r);
    vel.z = -vel.z * PHYSICS.RESTITUTION.GLASS;
    vel.x *= PHYSICS.FRICTION.GLASS;
    vel.y *= PHYSICS.FRICTION.GLASS;
    push(events, 'glass');
  }

  if (Math.abs(pos.x) > HALF_WIDTH || Math.abs(pos.z) > HALF_LENGTH) {
    ball.active = false;
  }
}

export function stepBall(ball, dt) {
  const events = [];
  if (!ball.active) return events;
  const h = dt / PHYSICS.SUB_STEPS;
  for (let i = 0; i < PHYSICS.SUB_STEPS && ball.active; i++) {
    subStep(ball, h, events);
  }
  return events;
}
