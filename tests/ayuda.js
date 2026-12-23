import { stepBall } from '../src/physics/PhysicsEngine.js';

// Utilidades de las pruebas. Se lanzan todas con: npm test
export const DT = 1 / 60;

// Azar repetible: con la misma semilla, las pruebas salen siempre igual.
export function repeatableRandom(seed = 1) {
  let a = seed;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Avanza la bola y las reglas hasta que se cumpla until (o se acabe el tiempo). Devuelve si se ha cumplido.
export function play(match, ball, teams, until, seconds = 20) {
  for (let t = 0; t < seconds; t += DT) {
    if (until()) return true;
    match.update(DT, ball, stepBall(ball, DT), false, false, teams);
  }
  return until();
}

// Dónde da el primer bote una bola golpeada desde from con esa velocidad, y si antes ha tocado algo.
export function firstBounce(createBall, from, vel, spin = null) {
  const ball = createBall();
  Object.assign(ball.pos, from);
  Object.assign(ball.vel, vel);
  ball.spin = spin;
  const touched = [];
  for (let t = 0; t < 6 && ball.active; t += DT) {
    const events = stepBall(ball, DT);
    touched.push(...events.filter((e) => e !== 'floor'));
    if (ball.bounces > 0) return { x: ball.pos.x, z: ball.pos.z, t, touched };
  }
  return null;
}

// Adelanta el reloj del servidor: las salas y la cola miran la hora, no el tiempo que pasa.
let clockShift = 0;
const realNow = Date.now;
Date.now = () => realNow() + clockShift;
export const wait = (seconds) => (clockShift += seconds * 1000);

// Conexión simulada. Guarda el último mensaje de cada tipo que le manda el servidor: ws.lobby, ws.start, ws.wait...
export class FakeSocket {
  OPEN = 1;
  readyState = 1;
  send(data) {
    const msg = JSON.parse(data);
    this[msg.t] = msg;
  }
  close() {
    this.readyState = 3;
  }
}
