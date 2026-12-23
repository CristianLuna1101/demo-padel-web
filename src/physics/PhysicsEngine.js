import { COURT, PHYSICS } from '../config/constants.js';

const REST_VY = 0.4;
const NO_SPIN = { bounce: 1, slide: 1 };
const { HALF_WIDTH, HALF_LENGTH, NET, GLASS, FENCE, DOOR, OUTSIDE } = COURT;

export function createBallState() {
  return {
    pos: { x: 0, y: 1.2, z: 6 },
    vel: { x: 0, y: 0, z: 0 },
    radius: PHYSICS.BALL_RADIUS,
    bounces: 0,
    walls: 0,
    lastWall: null,
    rolling: false,
    spin: null,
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

// La bola cabe por el hueco de la puerta (sin tocar el marco ni el dintel).
export function inDoorway(absZ, y, r = PHYSICS.BALL_RADIUS) {
  return absZ >= DOOR.Z_MIN + r && absZ <= DOOR.Z_MAX - r && y + r < DOOR.HEIGHT;
}

export const isOutside = (pos) => Math.abs(pos.x) > HALF_WIDTH;

function sideWallBounce(ball, events) {
  const { vel } = ball;
  if (Math.abs(ball.pos.z) >= FENCE.Z_MAX) {
    vel.x = -vel.x * PHYSICS.RESTITUTION.GLASS;
    vel.y *= PHYSICS.FRICTION.GLASS;
    vel.z *= PHYSICS.FRICTION.GLASS;
    wallHit(ball, 'glass', events);
    return;
  }
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  const n = ball.predict ? 0 : PHYSICS.FENCE_NOISE * speed;
  vel.x = -vel.x * PHYSICS.RESTITUTION.FENCE;
  vel.y = vel.y * PHYSICS.FRICTION.FENCE + (Math.random() - 0.5) * n;
  vel.z = vel.z * PHYSICS.FRICTION.FENCE + (Math.random() - 0.5) * n;
  wallHit(ball, 'fence', events);
}

function push(events, evt) {
  if (events[events.length - 1] !== evt) events.push(evt);
}

function wallHit(ball, type, events) {
  ball.walls++;
  ball.lastWall = { type, side: Math.sign(ball.pos.z) || 1, bounces: ball.bounces };
  push(events, type);
}

export function resetContacts(ball) {
  ball.bounces = 0;
  ball.walls = 0;
  ball.lastWall = null;
  ball.rolling = false;
  ball.spin = null;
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
      const spin = ball.spin ?? NO_SPIN;
      ball.spin = null;
      vel.y = -vel.y * PHYSICS.RESTITUTION.FLOOR * spin.bounce;
      vel.x *= PHYSICS.FRICTION.FLOOR * spin.slide;
      vel.z *= PHYSICS.FRICTION.FLOOR * spin.slide;
      ball.bounces++;
      ball.rolling = false;
      push(events, 'floor');
    } else {
      if (!ball.rolling) {
        ball.rolling = true;
        ball.spin = null;
        ball.bounces++;
        push(events, 'floor');
      }
      vel.y = 0;
      const roll = Math.max(0, 1 - 1.5 * h);
      vel.x *= roll;
      vel.z *= roll;
    }
  }

  const crossedNet = (prevZ - NET.Z) * (pos.z - NET.Z) <= 0 && prevZ !== pos.z;
  const netY = crossedNet && Math.abs(pos.x) <= HALF_WIDTH ? netHeightAt(pos.x) : 0;
  if (netY && pos.y > netY && pos.y - r <= netY) {
    // Roza la cinta por arriba: pasa al otro lado frenada.
    const [hopMin, hopMax] = PHYSICS.TAPE.HOP;
    vel.x *= PHYSICS.TAPE.KEEP_X;
    vel.z *= PHYSICS.TAPE.KEEP_Z;
    vel.y = hopMin + (ball.predict ? 0.5 : Math.random()) * (hopMax - hopMin);
    pos.y = netY + r;
    push(events, 'tape');
  } else if (netY && pos.y - r <= netY) {
    const side = Math.sign(prevZ - NET.Z) || 1;
    pos.z = NET.Z + side * r;
    vel.z = -vel.z * PHYSICS.RESTITUTION.NET;
    vel.x *= 0.5;
    vel.y *= 0.5;
    push(events, 'net');
  }

  const absZ = Math.abs(pos.z);
  const apx = Math.abs(prevX);
  // z donde la trayectoria corta el plano del lateral: decide si pasa por la puerta, por encima o choca.
  const wallSolid = (side) => {
    const f = pos.x !== prevX ? Math.min(1, Math.max(0, (side * HALF_WIDTH - prevX) / (pos.x - prevX))) : 1;
    const zc = Math.abs(prevZ + (pos.z - prevZ) * f);
    return zc <= HALF_LENGTH + r && pos.y <= sideWallHeight(Math.min(zc, HALF_LENGTH)) && !inDoorway(zc, pos.y, r);
  };
  if (apx <= HALF_WIDTH) {
    const side = Math.sign(pos.x);
    if (Math.abs(pos.x) >= HALF_WIDTH - r && Math.sign(vel.x) === side && wallSolid(side)) {
      pos.x = side * (HALF_WIDTH - r);
      sideWallBounce(ball, events);
    }
  } else {
    // Bola por fuera de la pista: la cara exterior de cristal y reja también es sólida.
    const side = Math.sign(prevX);
    if (side * pos.x <= HALF_WIDTH + r && side * vel.x < 0 && wallSolid(side)) {
      pos.x = side * (HALF_WIDTH + r);
      sideWallBounce(ball, events);
    }
  }
  if (Math.abs(prevX) <= HALF_WIDTH && Math.abs(pos.x) > HALF_WIDTH) push(events, 'exit');
  else if (Math.abs(prevX) > HALF_WIDTH && Math.abs(pos.x) <= HALF_WIDTH) push(events, 'enter');

  if (
    Math.abs(pos.x) <= HALF_WIDTH &&
    absZ >= HALF_LENGTH - r &&
    Math.sign(vel.z) === Math.sign(pos.z) &&
    Math.abs(prevZ) <= HALF_LENGTH &&
    pos.y <= GLASS.BACK.HEIGHT
  ) {
    pos.z = Math.sign(pos.z) * (HALF_LENGTH - r);
    vel.z = -vel.z * PHYSICS.RESTITUTION.GLASS;
    vel.x *= PHYSICS.FRICTION.GLASS;
    vel.y *= PHYSICS.FRICTION.GLASS;
    wallHit(ball, 'glass', events);
  }

  if (Math.abs(pos.x) > HALF_WIDTH + OUTSIDE.BALL_LIMIT || Math.abs(pos.z) > HALF_LENGTH) {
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

export function predictTrajectory(ball, horizon, dt = 1 / 60) {
  const sim = { ...ball, pos: { ...ball.pos }, vel: { ...ball.vel }, predict: true };
  const samples = [];
  for (let t = dt; t <= horizon && sim.active; t += dt) {
    const events = stepBall(sim, dt);
    samples.push({
      t,
      x: sim.pos.x,
      y: sim.pos.y,
      z: sim.pos.z,
      vy: sim.vel.y,
      vz: sim.vel.z,
      bounces: sim.bounces,
      walls: sim.walls,
      wall: sim.lastWall,
      events,
      active: sim.active,
    });
  }
  return samples;
}
