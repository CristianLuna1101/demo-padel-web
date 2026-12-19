import { predictTrajectory, isOutside } from '../physics/PhysicsEngine.js';
import { WALL_OUTER, OUT_MAX_X } from './CourtBounds.js';

const HORIZON = 3.2;
const DT = 1 / 60;
const HIT_Y = { MIN: 0.4, MAX: 1.4, IDEAL: 1.0 };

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
    if (!wallSeen || s.vz >= 0 || s.y < HIT_Y.MIN || s.y > HIT_Y.MAX) continue;
    const err = Math.abs(s.y - HIT_Y.IDEAL);
    if (!result.wall || err < bestErr) {
      bestErr = err;
      result.wall = { x: s.x, y: s.y, z: s.z, type: s.wall.type };
    }
  }
  return result;
}
