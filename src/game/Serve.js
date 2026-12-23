import { COURT } from '../config/constants.js';
import { solveFlight } from './ShotPlanner.js';

// Saque: se bota la bola y se golpea en lo alto del bote, a la altura de la cintura. Con más fuerza va más
// rápida y tensa, pero pasa más justa sobre la red y con más error: la falta sale de la propia trayectoria
// (se queda en la red, se va larga o toca la cinta y se repite).
export const SERVE_CHARGE_TIME = 0.9;
// Hasta aquí es un saque seguro; a partir de aquí la barra se pone roja.
export const SERVE_SAFE_POWER = 0.6;
const FLIGHT = [1.0, 0.66]; // s hasta el bote, con la fuerza mínima y la máxima
const ERROR = { BASE: 0.05, POWER: 0.34, CURVE: 2.4, SIDE: 0.8 }; // m/s de error al golpear
const BOX = { X: [0.5, 3.8], Z: [2, 6.05] };
const CENTER = { X: 2.2, Z: 5 };
// Corto y muy abierto botaría dentro, pero de ahí iría a la reja, que es falta: cuanto más corto, menos se abre.
const WIDEST = { SHORT: 2.3, SLOPE: 0.55 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

// Punto del cuadro al que va el saque: el más cercano a donde se apunta o, sin apuntar, el centro.
// boxSign: lado del cuadro (x); side: campo del que saca (z).
export function serveTarget(aim, boxSign, side) {
  const { x, z } = aim ?? { x: boxSign * CENTER.X, z: CENTER.Z };
  const depth = clamp(Math.abs(z), ...BOX.Z);
  const widest = Math.min(BOX.X[1], WIDEST.SHORT + WIDEST.SLOPE * (depth - BOX.Z[0]));
  return { x: boxSign * clamp(x * boxSign, BOX.X[0], widest), y: 0, z: -side * depth };
}

// Lado (x) del cuadro al que saca un jugador: el contrario al suyo.
export const serveBoxOf = (server) => -Math.sign(server.pos.x || 1);

export function planServe(from, target, power) {
  const p = clamp(power, 0, 1);
  let t = lerp(FLIGHT[0], FLIGHT[1], p);
  let shot = solveFlight(from, target, t);
  while (!shot.clearsNet && t < 2.5) shot = solveFlight(from, target, (t *= 1.03));
  const err = ERROR.BASE + ERROR.POWER * p ** ERROR.CURVE;
  const { x, y, z } = shot.vel;
  return { x: x + gauss() * err * ERROR.SIDE, y: y + gauss() * err, z };
}

// ¿Ha botado dentro del cuadro de saque?
export function inServeBox(pos, boxSign, side) {
  return Math.sign(pos.z) === -side && Math.abs(pos.z) <= COURT.SERVICE_LINE_Z && pos.x * boxSign >= -0.05;
}
