import { COURT, PHYSICS } from '../config/constants.js';
import { predictTrajectory } from '../physics/PhysicsEngine.js';

const NET_CLEARANCE = 0.95 + PHYSICS.BALL_RADIUS;
const SIM_DT = 1 / 60;
const SIM_DT_COARSE = 1 / 20;
const SIM_HORIZON = 3.5;
const SAFE_NET_Y = 1.15;

export const OVERHEAD_Y = 1.55;
export const REMATE_CHARGE = 0.7;
export const KILL = { CHARGE: 0.95, Y: 2.1, NET_DIST: 4.2, LATERAL_X: 2.2, MAX_DEPTH: 4 };

export const SHOT = {
  flat: { label: 'Golpe plano', speed: [12, 24] },
  lob: { label: 'Globo', time: [1.6, 2.1], depth: [6, 9] },
  soft: { label: 'Bola lenta', speed: [8, 11], depth: [2, 8.8] },
  drop: { label: 'Dejada', speed: 7, depth: [0.9, 2.4], spin: { bounce: 0.55, slide: 0.55 } },
  bandeja: { label: 'Bandeja', speed: [13, 17], depth: [6.2, 9.2], spin: { bounce: 0.72, slide: 0.8 } },
  remate: { label: 'Remate', speed: [19, 26], depth: [4.5, 8.8], spin: { bounce: 1.12, slide: 1.08 } },
  kill: { label: 'Remate x3/x4', speed: [22, 26, 30], spin: { bounce: 1.15, slide: 1.08 } },
  contrapared: { label: 'Contrapared' },
  outside: { label: 'Devolución desde fuera', time: [0.5, 3], step: 0.1, depth: [4, 8.5], maxX: 3.8 },
};

// Golpes fallados: a la red (bola baja y corta) o fuera (larga al fondo o abierta a la reja).
export const MISS = { NET_Y: [0.15, 0.7], NET_X: 4.5, NET_SPEED: 20, LONG_Z: [10.6, 11.6], WIDE_X: 5.6, LONG_SHARE: 0.6, LOB_TIME: [1.7, 2.0] };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = ([min, max]) => min + Math.random() * (max - min);
const touchesNet = (s) => s.events.includes('net') || s.events.includes('tape');

export function solveFlight(from, target, t) {
  const g = PHYSICS.GRAVITY;
  const k = 1 + PHYSICS.AIR_DRAG * t * 0.5;
  const vel = {
    x: ((target.x - from.x) / t) * k,
    y: ((target.y - from.y - 0.5 * g * t * t) / t) * k,
    z: ((target.z - from.z) / t) * k,
  };
  const tn = (Math.abs(from.z) * k) / Math.max(1e-6, Math.abs(vel.z));
  const yNet = from.y + (vel.y / k) * tn + 0.5 * g * tn * tn;
  return { vel, clearsNet: yNet >= NET_CLEARANCE };
}

function bySpeed(from, target, speed, floor = 3) {
  const dist = Math.hypot(target.x - from.x, target.z - from.z);
  let shot = solveFlight(from, target, dist / speed);
  while (!shot.clearsNet && speed > floor) {
    speed *= 0.92;
    shot = solveFlight(from, target, dist / speed);
  }
  return shot.vel;
}

function byTime(from, target, t) {
  let shot = solveFlight(from, target, t);
  while (!shot.clearsNet && t < 4) shot = solveFlight(from, target, (t *= 1.1));
  return shot.vel;
}

// side: +1 si golpea el jugador (Z > 0), -1 si golpea la IA. Devuelve la z del objetivo en campo rival.
const depthZ = (side, z, [min, max]) => -side * clamp(Math.abs(z), min, max);

export function resolveShotType(request, ballY, charge, distToNet) {
  if (request !== 'flat') return request;
  if (ballY < OVERHEAD_Y) return 'flat';
  if (charge < REMATE_CHARGE) return 'bandeja';
  const kill = charge >= KILL.CHARGE && ballY >= KILL.Y && distToNet <= KILL.NET_DIST;
  return kill ? 'kill' : 'remate';
}

function simBall(from, vel, spin) {
  return {
    pos: { ...from },
    vel: { ...vel },
    radius: PHYSICS.BALL_RADIUS,
    bounces: 0,
    walls: 0,
    lastWall: null,
    rolling: false,
    spin: spin ?? null,
    active: true,
  };
}

// Remate de definición: busca un bote en campo rival que haga salir la bola de la pista (lateral = x3, fondo = x4).
function planKill(from, aim, side) {
  const lateral = Math.abs(aim.x) >= KILL.LATERAL_X;
  const sx = Math.sign(aim.x) || 1;
  const spin = SHOT.kill.spin;
  const tries = [];
  for (const speed of SHOT.kill.speed) {
    for (let d = 1; d <= KILL.MAX_DEPTH; d += 0.5) {
      if (lateral) for (let bx = 1.5; bx <= 4; bx += 0.5) tries.push({ speed, x: sx * bx, z: -side * d });
      else for (const bx of [0, -0.8, 0.8]) tries.push({ speed, x: clamp(aim.x * 0.4 + bx, -3, 3), z: -side * d });
    }
  }
  let fallback = null;
  for (const t of tries) {
    const shot = solveFlight(from, { x: t.x, y: 0, z: t.z }, Math.hypot(t.x - from.x, t.z - from.z) / t.speed);
    if (!shot.clearsNet) continue;
    const exit = killExit(from, shot.vel, spin, side);
    if (!exit) continue;
    if (exit.kind === (lateral ? 'x3' : 'x4')) return { vel: shot.vel, spin, exit: exit.kind };
    fallback ??= { vel: shot.vel, spin, exit: exit.kind };
  }
  return fallback;
}

// Apuntar fuera de la pista: x3 si la retícula pasa del lateral, x4 si pasa del fondo.
export function exitTarget(aim, side) {
  const overX = Math.abs(aim.x) - COURT.HALF_WIDTH;
  const overZ = -side * aim.z - COURT.HALF_LENGTH;
  if (overX <= 0 && overZ <= 0) return null;
  return overX >= overZ ? 'x3' : 'x4';
}

// Globo o remate que bota en campo rival y sale de la pista por donde apunta la retícula.
// Elige, entre las trayectorias válidas, la que cruza el lateral/fondo más cerca del punto apuntado.
export function planExitShot(type, from, aim, power, side) {
  const kind = exitTarget(aim, side);
  if (!kind || !EXIT[type]) return null;
  const cfg = EXIT[type];
  const p = clamp(power, 0, 1);
  const sx = Math.sign(aim.x) || 1;
  const bounces = [];
  if (kind === 'x3') {
    for (const bx of cfg.x3.x) for (const d of cfg.x3.depth) bounces.push({ x: sx * bx, z: -side * d });
  } else {
    const cx = clamp(aim.x, -cfg.x4.maxX, cfg.x4.maxX);
    for (const dx of cfg.x4.dx) for (const d of cfg.x4.depth) bounces.push({ x: clamp(cx + dx, -4.2, 4.2), z: -side * d });
  }
  const flights = cfg.speed ? cfg.speed(p).map((v) => ({ speed: v })) : cfg.times(p).map((t) => ({ t }));
  const found = [];
  for (const b of bounces) {
    for (const f of flights) {
      const dist = Math.hypot(b.x - from.x, b.z - from.z);
      const shot = solveFlight(from, { x: b.x, y: 0, z: b.z }, f.t ?? dist / f.speed);
      if (!shot.clearsNet) continue;
      const exit = killExit(from, shot.vel, cfg.spin, side);
      if (!exit || exit.kind !== kind) continue;
      found.push({ err: kind === 'x3' ? Math.abs(exit.z - aim.z) : Math.abs(exit.x - aim.x), vel: shot.vel });
    }
  }
  // Las salidas justas (rozando el cristal o la reja) se descartan comprobando también con pasos de 1/30 y 1/144.
  found.sort((a, b) => a.err - b.err);
  const best = found.slice(0, 6).find((c) => EXIT_CHECK_DT.every((dt) => killExitAt(from, c.vel, cfg.spin, side, dt)?.kind === kind));
  return best ? { type, vel: best.vel, spin: cfg.spin, exit: kind } : null;
}

const EXIT_CHECK_DT = [1 / 30, 1 / 144];

const range = (a, b, step) => {
  const out = [];
  for (let v = a; v <= b + 1e-6; v += step) out.push(+v.toFixed(3));
  return out;
};
const EXIT = {
  lob: {
    spin: null,
    times: (p) => range(lerp(1.7, 2.1, p), 3.0, 0.1),
    x3: { x: range(3.2, 4.3, 0.275), depth: range(3, 9.5, 0.5) },
    x4: { maxX: 4, dx: [0, -1, 1], depth: range(7.5, 9.8, 0.25) },
  },
  remate: {
    spin: SHOT.kill.spin,
    speed: (p) => [lerp(21, 26, p), lerp(24, 30, p)],
    x3: { x: range(1.5, 4.5, 0.5), depth: range(1, 6, 0.5) },
    x4: { maxX: 3, dx: [0, -0.8, 0.8], depth: range(1, 7, 0.5) },
  },
};
EXIT.kill = { ...EXIT.remate, speed: () => SHOT.kill.speed };

// Se valida con dos pasos de simulación para que el resultado no dependa de los FPS.
function killExit(from, vel, spin, side) {
  const exit = killExitAt(from, vel, spin, side, SIM_DT);
  return exit && exit.kind === killExitAt(from, vel, spin, side, SIM_DT_COARSE)?.kind ? exit : null;
}

function killExitAt(from, vel, spin, side, dt) {
  const sim = simBall(from, vel, spin);
  let prevZ = from.z;
  for (const s of predictTrajectory(sim, SIM_HORIZON, dt)) {
    if (touchesNet(s)) return null;
    if (Math.sign(prevZ) !== Math.sign(s.z) && s.y < SAFE_NET_Y) return null;
    prevZ = s.z;
    // Sin pared antes del bote ni reja después (el rebote en la reja es aleatorio).
    if (s.bounces >= 2 || (s.walls > 0 && (s.bounces === 0 || s.wall.type === 'fence'))) return null;
    if (s.bounces === 1 && s.events.includes('floor') && Math.sign(s.z) !== -side) return null;
    if (!s.active || s.events.includes('exit')) {
      if (s.bounces !== 1 || Math.sign(s.z) !== -side) return null;
      return { kind: Math.abs(s.x) > COURT.HALF_WIDTH ? 'x3' : 'x4', x: s.x, z: s.z };
    }
  }
  return null;
}

// Contrapared: golpe contra el cristal propio que vuelve por encima de la red y bota en campo rival.
function contraLanding(from, vel, side) {
  const sim = simBall(from, vel, null);
  let ownWall = false;
  let walls = 0;
  let prevZ = from.z;
  for (const s of predictTrajectory(sim, SIM_HORIZON, SIM_DT)) {
    if (touchesNet(s) || s.events.includes('exit') || !s.active) return null;
    if (s.walls > walls) {
      walls = s.walls;
      if (s.wall.type === 'fence' || s.wall.side !== side || s.bounces > 0) return null;
      ownWall = true;
    }
    if (Math.sign(prevZ) !== Math.sign(s.z) && s.y < SAFE_NET_Y) return null;
    prevZ = s.z;
    if (s.bounces > 0) {
      if (!ownWall || Math.sign(s.z) !== -side) return null;
      return { x: s.x, z: s.z, t: s.t };
    }
  }
  return null;
}

function planContrapared(from, aim, side) {
  const target = { x: aim.x, z: depthZ(side, aim.z, [3, 9]) };
  let best = null;
  const tryVel = (vy, vz) => {
    const base = { x: 0, y: vy, z: side * vz };
    const land = contraLanding(from, base, side);
    if (!land) return;
    const err = Math.abs(land.z - target.z);
    if (!best || err < best.err) best = { base, land, err, vy, vz };
  };
  for (let vy = 3; vy <= 10; vy += 1) for (let vz = 5; vz <= 24; vz += 2) tryVel(vy, vz);
  if (!best) return null;
  const { vy: cy, vz: cz } = best;
  for (const dy of [-0.5, 0, 0.5]) for (const dz of [-1, 0, 1]) if (dy || dz) tryVel(cy + dy, cz + dz);
  const { base, land } = best;
  const probe = contraLanding(from, { ...base, x: 1 }, side);
  let vel = base;
  if (probe && Math.abs(probe.x - land.x) > 1e-3) {
    const vx = clamp((target.x - land.x) / (probe.x - land.x), -6, 6);
    const tuned = { ...base, x: vx };
    if (contraLanding(from, tuned, side)) vel = tuned;
  }
  return { vel, spin: null };
}

// Bola golpeada desde fuera: tiene que volver a entrar (por la puerta o por encima) y botar en campo rival sin tocar pared.
function outsideLanding(from, vel, side, dt) {
  const sim = simBall(from, vel, null);
  for (const s of predictTrajectory(sim, SIM_HORIZON, dt)) {
    if (touchesNet(s) || s.walls > 0 || !s.active) return null;
    if (s.bounces > 0) {
      const inside = Math.abs(s.x) < COURT.HALF_WIDTH - 0.1 && Math.abs(s.z) < COURT.HALF_LENGTH - 0.1;
      return inside && Math.sign(s.z) === -side ? { x: s.x, z: s.z } : null;
    }
  }
  return null;
}

// Devuelve null si la bola está dentro de la pista. type 'lob' prefiere la trayectoria más alta posible.
export function planOutsideReturn(from, aim, power, side, type = 'flat') {
  if (Math.abs(from.x) <= COURT.HALF_WIDTH) return null;
  const cfg = SHOT.outside;
  const depth = clamp(Math.abs(aim.z), cfg.depth[0], cfg.depth[1]);
  const xs = [clamp(aim.x, -cfg.maxX, cfg.maxX), 0, -Math.sign(from.x) * 2];
  const times = [];
  for (let t = cfg.time[0]; t <= cfg.time[1] + 1e-6; t += cfg.step) times.push(t);
  if (type === 'lob') times.reverse();
  const depths = [depth, lerp(depth, 6.5, 0.5), 6.5];
  for (const x of xs) {
    for (const d of depths) {
      const target = { x, y: 0, z: -side * d };
      for (const t of times) {
        const vel = solveFlight(from, target, t).vel;
        if (outsideLanding(from, vel, side, SIM_DT) && outsideLanding(from, vel, side, SIM_DT_COARSE)) {
          return { type: 'outside', vel, spin: null };
        }
      }
    }
  }
  const target = { x: xs[0], y: 0, z: -side * depth };
  return { type: 'outside', vel: solveFlight(from, target, lerp(1.6, 2.4, clamp(power, 0, 1))).vel, spin: null };
}

// Devuelve { type, vel, spin } listo para aplicar a la bola. power ∈ [0, 1].
export function planShot(type, from, aim, power, side) {
  const p = clamp(power, 0, 1);
  const cfg = SHOT[type];
  if (type === 'kill') {
    const kill = planKill(from, aim, side);
    if (kill) return { type, ...kill };
    return planShot('remate', from, aim, p, side);
  }
  if (type === 'contrapared') {
    const contra = planContrapared(from, aim, side);
    if (contra) return { type, ...contra };
    return planShot('lob', from, aim, p, side);
  }
  if (type === 'lob') {
    const target = { x: aim.x, y: 0, z: depthZ(side, aim.z, cfg.depth) };
    return { type, vel: byTime(from, target, lerp(cfg.time[0], cfg.time[1], p)), spin: null };
  }
  if (type === 'soft') {
    const target = { x: aim.x, y: 0, z: depthZ(side, aim.z, cfg.depth) };
    return { type, vel: bySpeed(from, target, lerp(cfg.speed[0], cfg.speed[1], p)), spin: null };
  }
  if (type === 'drop') {
    const target = { x: aim.x, y: 0, z: depthZ(side, aim.z, cfg.depth) };
    const dist = Math.hypot(target.x - from.x, target.z - from.z);
    return { type, vel: byTime(from, target, dist / cfg.speed), spin: cfg.spin };
  }
  if (type === 'bandeja' || type === 'remate') {
    const target = { x: aim.x, y: 0, z: depthZ(side, aim.z, cfg.depth) };
    const t = type === 'bandeja' ? p / REMATE_CHARGE : p;
    return { type, vel: bySpeed(from, target, lerp(cfg.speed[0], cfg.speed[1], clamp(t, 0, 1))), spin: cfg.spin };
  }
  const target = { x: aim.x, y: 0, z: aim.z };
  return { type: 'flat', vel: bySpeed(from, target, lerp(SHOT.flat.speed[0], SHOT.flat.speed[1], p)), spin: null };
}

// kind 'net' | 'out'. Devuelve { type, vel, spin } de un golpe que acaba en la red o fuera.
export function planMiss(kind, type, from, aim, power, side) {
  if (kind === 'net') {
    // Apunta a un punto de la propia red por debajo de la cinta: siempre se queda en ella.
    const target = { x: clamp(aim.x, -MISS.NET_X, MISS.NET_X), y: rand(MISS.NET_Y), z: 0 };
    const dist = Math.hypot(target.x - from.x, target.z - from.z);
    return { type, vel: solveFlight(from, target, dist / MISS.NET_SPEED).vel, spin: null };
  }
  const target = { x: aim.x, y: 0, z: aim.z };
  if (Math.random() < MISS.LONG_SHARE) target.z = -side * rand(MISS.LONG_Z);
  else target.x = Math.sign(aim.x || 1) * MISS.WIDE_X;
  if (type === 'lob') return { type, vel: solveFlight(from, target, rand(MISS.LOB_TIME)).vel, spin: null };
  return { ...planShot('flat', from, target, power, side), type };
}
