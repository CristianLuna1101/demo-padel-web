import { sample } from '../game/PointTape.js';

// Vuelve a jugar un punto grabado (ver PointTape.js) desde otras cámaras: primero desde una esquina alta y, para el golpe
// que lo decide, desde la red y a cámara lenta.
const HITS_SHOWN = 3;
const LEAD_IN = 0.5;
const LENGTH = { MIN: 2.2, MAX: 4.4 };
const RATE = 0.95;
const SLOW = { RATE: 0.3, BEFORE: 0.2, AFTER: 0.38, EASE: 0.12 };
// Cuánto antes del golpe decisivo se cambia de cámara, y lo que se queda al final.
const CLOSE_BEFORE = 0.85;
const HOLD = 0.35;
// Mitad del gesto del golpe (SWING_TIME en Player.js): a esas alturas la pala pasa por delante.
const SWING_LEAD = 0.12;

// Las dos cámaras. En la de la red, `near` es lo que se ve de alto (m) alrededor de quien golpea, y `top`, hasta qué
// altura se sigue la bola: más arriba solo hay techo. Cuando la bola se acerca, en vez de mirar al suelo se abre más; y
// si pasa a menos de `beside`, no se sigue hasta que se aleja.
const CORNER = { x: 6.2, y: 6, z: 11.6, fov: 52 };
const NET = { x: 4.65, y: 1.95, z: 0.3, near: 3.3, minFov: 24, followFov: 50, wideFov: 68, tilt: 0.49, top: 3, beside: 1.9, ease: 9 };
// Desde un lado de la red se ve bien a quien golpea si no está pegado a la cámara y nadie pasa por delante (m).
const CLEAR = { FROM: 3.2, ASIDE: 0.8 };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, k) => a + (b - a) * k;
const ease = (k) => k * k * (3 - 2 * k);
// Lo que se separa un punto de la recta entre otros dos.
const aside = (p, a, b) => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const k = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
};

export class Replay {
  // getFov() y setFov(grados): cómo está de abierta la cámara. play() dice qué hacer al acabar.
  constructor({ camera, getFov, setFov, ballMesh, impacts }) {
    Object.assign(this, { camera, getFov, setFov, ballMesh, impacts });
    this.clip = null;
  }

  get active() {
    return !!this.clip;
  }

  play(clip, onEnd) {
    this.clip = clip;
    this.onEnd = onEnd;
    const { position, quaternion } = this.camera;
    this.back = { position: position.clone(), quaternion: quaternion.clone(), fov: this.getFov() };
    // En las repeticiones no se ve la retícula.
    const meshes = [...clip.frames[0].poses.keys()];
    this.markers = meshes.map((mesh) => mesh.aimMarker).filter((m) => m.visible);
    for (const m of this.markers) m.visible = false;
    // Hasta que acabe el punto, nadie lo celebra.
    this.moods = meshes.map((mesh) => [mesh, mesh.mood, mesh.moodLeft]);
    for (const mesh of meshes) mesh.react(null, 0);
    const hits = clip.events.filter((e) => e.kind === 'hit' && e.t <= clip.end);
    this.last = hits.at(-1) ?? null;
    const first = clip.frames[0].t;
    const start = (hits.at(-HITS_SHOWN) ?? hits[0])?.t ?? first;
    this.from = Math.max(first, clamp(start - LEAD_IN, clip.end - LENGTH.MAX, clip.end - LENGTH.MIN));
    this.to = clip.frames.at(-1).t;
    this.t = this.from;
    this.held = 0;
    this.shown = 0;
    this.clock = performance.now();
    this.next = clip.events.findIndex((e) => e.t > this.t);
    this.look = null;
    // Quién da el golpe decisivo: el que está más cerca de la bola.
    this.hitter = null;
    if (this.last) {
      const { pos } = this.last;
      const far = ([, p]) => Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      [this.hitter] = [...sample(clip, this.last.t).players].sort((a, b) => far(a) - far(b))[0] ?? [null];
      this.half = Math.sign(pos.z) || 1;
      // La cámara de la red va al lado contrario, salvo que desde el otro se vea mejor.
      const side = -Math.sign(pos.x) || 1;
      this.side = !this.#clear(side) && this.#clear(-side) ? -side : side;
    }
  }

  #clear(side) {
    const camera = { x: NET.x * side, z: NET.z * this.half };
    return [-0.6, 0, SLOW.AFTER].every((dt) => {
      const { players } = sample(this.clip, this.last.t + dt);
      const who = players.get(this.hitter)?.pos;
      if (!who || Math.hypot(who.x - camera.x, who.z - camera.z) < CLEAR.FROM) return !who;
      return [...players].every(([mesh, { pos }]) => mesh === this.hitter || aside(pos, camera, who) > CLEAR.ASIDE);
    });
  }

  stop() {
    if (!this.clip) return;
    this.clip = null;
    this.camera.position.copy(this.back.position);
    this.camera.quaternion.copy(this.back.quaternion);
    this.setFov(this.back.fov);
    for (const m of this.markers) m.visible = true;
    for (const [mesh, mood, left] of this.moods) mesh.react(mood, left, true);
    const { onEnd } = this;
    this.onEnd = null;
    onEnd?.();
  }

  #rate() {
    if (!this.last) return RATE;
    const away = Math.max(this.last.t - SLOW.BEFORE - this.t, this.t - this.last.t - SLOW.AFTER);
    return mix(SLOW.RATE, RATE, ease(clamp(away / SLOW.EASE, 0, 1)));
  }

  update(dt) {
    this.shown += dt;
    const step = Math.min(dt * this.#rate(), this.to - this.t);
    this.t += step;
    if (this.t >= this.to - 1e-6 && (this.held += dt) >= HOLD) return this.stop();
    this.clock += step * 1000;
    const now = sample(this.clip, this.t, SWING_LEAD);
    for (const [mesh, p] of now.players) mesh.update(p.pos, p.aim, p.swing, p.charge, p.side, p.type, this.clock);
    const { events } = this.clip;
    for (; this.next >= 0 && this.next < events.length && events[this.next].t <= this.t; this.next++) this.#again(events[this.next]);
    this.ballMesh.update(now.ball, step);
    this.#aim(now, dt);
  }

  #again({ kind, pos, speed, shot, mesh, mood, seconds }) {
    if (kind === 'mood') mesh.react(mood, seconds);
    else if (kind === 'hit') {
      this.impacts.hit(pos, speed, shot);
      this.ballMesh.kickTrail(speed);
    } else this.impacts.at(kind, pos, speed);
  }

  #aim({ ball, players }, dt) {
    const { camera, last } = this;
    if (!last || this.t < last.t - CLOSE_BEFORE) {
      const half = this.half ?? 1;
      camera.position.set(CORNER.x * (this.side ?? 1), CORNER.y, -CORNER.z * half);
      this.setFov(CORNER.fov);
      camera.lookAt(ball.x * 0.25, 0, ball.z * 0.15 - half * 1.5);
      return;
    }
    // Hasta el golpe se mira a quien lo da; después, a la bola.
    const who = players.get(this.hitter)?.pos ?? ball;
    const gone = ease(clamp((this.t - last.t) / 0.25, 0, 1));
    camera.position.set(NET.x * this.side, NET.y, NET.z * this.half);
    const beside = gone === 1 && Math.hypot(ball.x - camera.position.x, ball.z - camera.position.z) < NET.beside;
    if (!beside) this.goal = { x: mix(mix(who.x, ball.x, 0.25), ball.x, gone), y: mix(1.15, clamp(ball.y, 0.6, NET.top), gone), z: mix(mix(who.z, ball.z, 0.25), ball.z, gone) };
    const { goal } = this;
    const k = this.look ? 1 - Math.exp(-NET.ease * dt) : 1;
    this.look ??= { ...goal };
    for (const axis of ['x', 'y', 'z']) this.look[axis] = mix(this.look[axis], goal[axis], k);
    const far = Math.hypot(who.x - camera.position.x, who.z - camera.position.z);
    const close = clamp((Math.atan(NET.near / 2 / far) * 360) / Math.PI, NET.minFov, NET.followFov);
    const { x, y, z } = this.look;
    const away = Math.hypot(x - camera.position.x, z - camera.position.z);
    const follow = mix(NET.wideFov, NET.followFov, clamp((away - 1.5) / 2.5, 0, 1));
    this.setFov(mix(close, follow, gone));
    camera.lookAt(x, Math.max(y, NET.y - away * NET.tilt), z);
  }
}
