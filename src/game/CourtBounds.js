import { COURT, PLAYER } from '../config/constants.js';

const { HALF_WIDTH, DOOR, OUTSIDE } = COURT;
const R = PLAYER.RADIUS;
export const WALL_INNER = HALF_WIDTH - R - 0.1;
export const WALL_OUTER = HALF_WIDTH + R + 0.1;
export const OUT_MAX_X = HALF_WIDTH + OUTSIDE.RUN;
export const DOOR_CENTER = (DOOR.Z_MIN + DOOR.Z_MAX) / 2;
const DOOR_HALF = (DOOR.Z_MAX - DOOR.Z_MIN) / 2 - R;
const MAGNET = { RANGE: 1.2, SPEED: 3.5 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// side: +1 campo del jugador (Z > 0), -1 campo de la IA.
export const doorZ = (side) => side * DOOR_CENTER;
export const inDoorLane = (z, side) => Math.abs(z - doorZ(side)) <= DOOR_HALF;
export const regionOf = (x) => (Math.abs(x) <= HALF_WIDTH ? 0 : Math.sign(x));

// Fuera de la pista no hay red: se puede correr hasta PAST_NET metros por el lado rival.
export function outsideZRange(side, zRange) {
  return side > 0 ? [-OUTSIDE.PAST_NET, zRange[1]] : [zRange[0], OUTSIDE.PAST_NET];
}

// Mueve de prev a next sin atravesar cristal ni reja: solo se cruza el lateral por el hueco de la puerta.
export function constrainMove(prev, next, side, zRange, allowOutside) {
  let x = allowOutside ? clamp(next.x, -OUT_MAX_X, OUT_MAX_X) : clamp(next.x, -WALL_INNER, WALL_INNER);
  const range = Math.abs(x) > HALF_WIDTH ? outsideZRange(side, zRange) : zRange;
  let z = clamp(next.z, range[0], range[1]);
  if (!allowOutside) return { x, z };
  const ax = Math.abs(x);
  const apx = Math.abs(prev.x);
  if (ax > WALL_INNER && ax < WALL_OUTER && !inDoorLane(z, side)) {
    if (apx <= WALL_INNER) x = Math.sign(x) * WALL_INNER;
    else if (apx >= WALL_OUTER) x = Math.sign(x) * WALL_OUTER;
    else z = clamp(z, doorZ(side) - DOOR_HALF, doorZ(side) + DOOR_HALF);
  }
  return { x, z };
}

// Empuja suavemente hacia el centro de la puerta al ir contra el lateral cerca de ella.
export function doorMagnet(pos, moveX, side, dt) {
  const toWall = Math.sign(moveX) === Math.sign(pos.x) && Math.abs(pos.x) > WALL_INNER - 0.3 && Math.abs(pos.x) < WALL_INNER + 0.05;
  const fromOut = Math.sign(moveX) === -Math.sign(pos.x) && Math.abs(pos.x) > WALL_OUTER - 0.05 && Math.abs(pos.x) < WALL_OUTER + 0.3;
  if (!moveX || !(toWall || fromOut)) return;
  const dz = doorZ(side) - pos.z;
  if (Math.abs(dz) > MAGNET.RANGE || Math.abs(dz) < 0.02) return;
  pos.z += Math.sign(dz) * Math.min(Math.abs(dz), MAGNET.SPEED * dt);
}

// Siguiente punto de paso hacia target: si hay que cruzar el lateral, primero la puerta.
export function nextWaypoint(pos, target, side) {
  const from = regionOf(pos.x);
  const to = regionOf(target.x);
  if (from === to) return target;
  const sx = from !== 0 ? from : to;
  const dz = doorZ(side);
  const crossing = Math.abs(pos.x) > WALL_INNER - 0.2 && Math.abs(pos.x) < WALL_OUTER + 0.2;
  if (crossing && Math.abs(pos.z - dz) <= DOOR_HALF) {
    const dir = from === 0 ? 1 : -1;
    return { x: sx * (HALF_WIDTH + dir * (R + 0.5)), z: dz };
  }
  return { x: sx * (from === 0 ? WALL_INNER : WALL_OUTER), z: dz };
}

// Longitud del camino (pasando por la puerta si hace falta).
export function pathLength(pos, target, side) {
  if (regionOf(pos.x) === regionOf(target.x)) return Math.hypot(target.x - pos.x, target.z - pos.z);
  const sx = regionOf(pos.x) || regionOf(target.x);
  const door = { x: sx * HALF_WIDTH, z: doorZ(side) };
  return Math.hypot(door.x - pos.x, door.z - pos.z) + Math.hypot(target.x - door.x, target.z - door.z);
}

// Bola que se puede golpear desde ese campo: en su mitad de pista o, si salió tras botar, en cualquier punto de fuera.
export function isHittableBy(ball, side) {
  if (regionOf(ball.pos.x) !== 0) return ball.bounces >= 1;
  return side * ball.pos.z > 0;
}

// Pala y bola al mismo lado del lateral, o la bola pasando por la puerta.
export function canReachAcross(playerX, ball) {
  if (regionOf(playerX) === regionOf(ball.pos.x)) return true;
  return Math.abs(Math.abs(ball.pos.z) - DOOR_CENTER) <= DOOR_HALF + R && ball.pos.y < DOOR.HEIGHT;
}
