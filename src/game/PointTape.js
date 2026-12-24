// Graba el punto que se está jugando para poder repetirlo: dónde está la bola, cómo está cada jugador, y los golpes y
// botes. No depende de los gráficos (quien lo repite es src/scene/Replay.js).
// Lo que pasa como poco entre dos fotos (s): con una pantalla muy rápida no hacen falta todas.
const GAP = 0.0098;
// De un peloteo larguísimo solo se guarda el final (s).
const MAX_TIME = 20;
// Lo que se sigue grabando después de acabar el punto.
export const TAIL = 0.9;

export class PointTape {
  constructor() {
    this.clear();
  }

  clear() {
    this.time = 0;
    this.endAt = null;
    this.frames = [];
    this.events = [];
    // Golpes, choques y gestos de este fotograma, que todavía no se ha grabado.
    this.news = [];
    this.poses = new Map();
  }

  // Cómo está un jugador en este fotograma: lo mismo que recibe su malla para dibujarse (PlayerMesh.update).
  pose(mesh, pos, aim, swing = 0, charge = 0, side = 'forehand', type = 'flat') {
    this.poses.set(mesh, { x: pos.x, z: pos.z, ax: aim.x, az: aim.z, swing, charge, side, type });
  }

  // Golpe ('hit') o choque de la bola ('floor', 'glass', 'fence', 'net' o 'tape').
  event(kind, { x, y, z }, speed, shot) {
    this.news.push({ t: 0, kind, pos: { x, y, z }, speed, shot });
  }

  // Un jugador celebra o lamenta el punto.
  mood(mesh, mood, seconds) {
    this.news.push({ t: 0, kind: 'mood', mesh, mood, seconds });
  }

  frame(dt, { x, y, z }) {
    this.time += dt;
    for (const e of this.news.splice(0)) this.events.push({ ...e, t: this.time });
    const { frames } = this;
    if (frames.length && this.time - frames.at(-1).t < GAP) return;
    frames.push({ t: this.time, ball: { x, y, z }, poses: new Map(this.poses) });
    if (this.time - frames[0].t > MAX_TIME) frames.shift();
  }

  // El punto ha acabado: devuelve lo grabado, con cómo ha sido (ver MatchManager.lastPoint), y empieza otra cinta.
  cut(point) {
    const { frames, events, time, endAt } = this;
    this.clear();
    return { frames, events, point, end: endAt ?? time, interest: interest(point) };
  }
}

// Cuánto merece la pena volver a ver un punto. Cuentan los peloteos largos, los golpes ganadores, sobre todo si la bola
// se va de la pista por encima, y los puntos que cierran un set o el partido. Los fallos, solo por el peloteo.
const WORTH = { winner: 0.3, ace: 0.3, out: 0.3, set: 0.15, match: 0.25, mine: 0.1 };
const PER_HIT = 0.05;

export function interest({ winner, kind, type, rally, out }) {
  if (kind === 'double') return 0;
  let worth = Math.min(rally, 16) * PER_HIT;
  if (kind === 'error') return worth;
  worth += WORTH[kind] + (WORTH[type] ?? 0);
  if (out) worth += WORTH.out;
  if (winner === 'player') worth += WORTH.mine;
  return worth;
}

const mix = (a, b, k) => a + (b - a) * k;

// Cómo estaba todo en un momento de la cinta, entre las dos fotos más cercanas. swingLead: cuánto se adelanta el gesto
// del golpe, para que a cámara lenta la pala llegue a la bola justo al golpearla.
export function sample({ frames }, t, swingLead = 0) {
  const at = (time) => {
    let [low, high] = [0, frames.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (frames[middle].t <= time) low = middle;
      else high = middle;
    }
    const [a, b] = [frames[low], frames[high]];
    return { a, b, k: b.t > a.t ? Math.min(1, Math.max(0, (time - a.t) / (b.t - a.t))) : 0 };
  };
  const { a, b, k } = at(t);
  const ahead = at(t + swingLead);
  const ball = { x: mix(a.ball.x, b.ball.x, k), y: mix(a.ball.y, b.ball.y, k), z: mix(a.ball.z, b.ball.z, k) };
  const players = new Map();
  for (const [mesh, p] of a.poses) {
    const q = b.poses.get(mesh) ?? p;
    const s = ahead.a.poses.get(mesh) ?? p;
    const next = ahead.b.poses.get(mesh) ?? s;
    players.set(mesh, {
      pos: { x: mix(p.x, q.x, k), y: 0, z: mix(p.z, q.z, k) },
      aim: { x: mix(p.ax, q.ax, k), z: mix(p.az, q.az, k) },
      // Al acabar el golpe el gesto vuelve a cero de un salto: ahí no se mezcla.
      swing: next.swing < s.swing ? s.swing : mix(s.swing, next.swing, ahead.k),
      charge: s.swing > 0 ? 0 : p.charge, side: s.side, type: s.type,
    });
  }
  return { ball, players };
}
