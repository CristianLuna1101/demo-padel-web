import { predictTrajectory, isOutside } from '../physics/PhysicsEngine.js';
import { WALL_OUTER, OUT_MAX_X } from './CourtBounds.js';

const HORIZON = 3.2;
const DT = 1 / 60;
const HIT_Y = { MIN: 0.4, MAX: 1.4, IDEAL: 1.0 };
const RISING_VY = 0.3;

// Predice dónde bota la bola en el campo del jugador y dónde podrá golpearla tras salir de la pared
// o, si sale de la pista tras botar, dónde alcanzarla por fuera.
export function predictPlayerHit(ball) {
  const result = { bounce: null, wall: null };
  if (!ball.active || ball.lastHitBy === 'player') return result;

  const w = ball.lastWall;
  let wallSeen = !!w && w.side > 0 && w.bounces >= 1;
  let bestErr = Infinity;
  let outType = isOutside(ball.pos) && ball.bounces >= 1 ? 'out' : null;
  for (const s of predictTrajectory(ball, HORIZON, DT)) {
    if (s.bounces >= 2 || !s.active) break;
    if (s.bounces === 0 && (s.events.includes('exit') || (s.walls > ball.walls && s.wall.side > 0))) break;
    if (s.bounces >= 1 && s.events.includes('exit') && s.z > 0) outType = 'out';
    if (outType) {
      if (Math.abs(s.x) < WALL_OUTER || Math.abs(s.x) > OUT_MAX_X + 1 || s.y < HIT_Y.MIN || s.y > HIT_Y.MAX + 0.4) continue;
      const err = Math.abs(s.y - HIT_Y.IDEAL);
      if (!result.wall || result.wall.type !== 'out' || err < bestErr) {
        bestErr = err;
        result.wall = { x: s.x, y: s.y, z: s.z, type: 'out' };
      }
      continue;
    }
    if (!result.bounce && s.bounces > ball.bounces && s.events.includes('floor')) {
      if (s.z <= 0) break;
      result.bounce = { x: s.x, z: s.z };
    }
    if (s.bounces >= 1 && s.walls > ball.walls && s.wall.side > 0) wallSeen = true;
    // Solo cuando la bola ya baja: justo al salir de la pared sube pegada al cristal y no es buen sitio para golpear.
    if (!wallSeen || s.vz >= 0 || s.vy > RISING_VY || s.y < HIT_Y.MIN || s.y > HIT_Y.MAX) continue;
    const err = Math.abs(s.y - HIT_Y.IDEAL);
    if (!result.wall || err < bestErr) {
      bestErr = err;
      result.wall = { x: s.x, y: s.y, z: s.z, type: s.wall.type };
    }
  }
  return result;
}

const JUMP = 0.7;
const CONFIRM = 2;
const REACHED = 0.8;
const same = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < JUMP;

// Evita que el marcador parpadee entre dos sitios: con la bola en el mismo tramo (mismo golpe, paredes
// y botes) un cambio grande o que desaparezca solo se acepta si se repite en varias predicciones seguidas.
export class StablePrediction {
  constructor() {
    this.reset();
  }

  reset() {
    this.key = '';
    this.current = { bounce: null, wall: null };
    this.pending = { bounce: null, wall: null };
  }

  update(ball, raw) {
    const key = `${ball.lastHitBy}|${ball.walls}|${ball.bounces}|${ball.active}`;
    if (key !== this.key) {
      this.key = key;
      this.current = raw;
      this.pending = { bounce: null, wall: null };
      return raw;
    }
    // Cuando la bola llega al punto marcado (o lo pasa) el marcador se queda quieto: si no, la persigue.
    const w = this.current.wall;
    const reached = w && (Math.hypot(ball.pos.x - w.x, ball.pos.z - w.z) < REACHED || (ball.vel.z < 0 && ball.pos.z < w.z));
    this.current = { bounce: this.#pick('bounce', raw.bounce), wall: reached ? w : this.#pick('wall', raw.wall) };
    return this.current;
  }

  #pick(part, next) {
    const cur = this.current[part];
    if (!cur || (next && same(cur, next) && (next.type ?? '') === (cur.type ?? ''))) {
      this.pending[part] = null;
      return next;
    }
    const p = this.pending[part];
    const repeat = p && (next ? p.value && same(p.value, next) : !p.value);
    this.pending[part] = { value: next, count: repeat ? p.count + 1 : 1 };
    return this.pending[part].count >= CONFIRM ? next : cur;
  }
}
