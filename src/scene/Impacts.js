import { COURT } from '../config/constants.js';
import { ImpactEffects } from './ImpactEffects.js';
import { ImpactSounds } from '../audio/ImpactSounds.js';

// Une efectos (Effekseer) y sonidos de cada impacto: golpe de pala, bote, cristal, reja y red.
const { HALF_WIDTH, HALF_LENGTH } = COURT;
const SPEED_REF = 25;
const STRONG = new Set(['remate', 'kill']);

const FX = {
  golpe: { scale: 0.045, color: [255, 246, 214, 255], speed: 2.2, life: 0.16 },
  fuerte: { scale: 0.09, color: [255, 222, 150, 255], speed: 2, life: 0.28 },
  bote: { scale: 0.08, color: [235, 245, 255, 200], speed: 1.5, life: 0.35 },
  cristal: { scale: 0.13, color: [190, 225, 255, 120], speed: 2.2, life: 0.25 },
  reja: { scale: 0.035, color: [190, 200, 210, 220], speed: 2.4, life: 0.15 },
};

const speedOf = (v) => Math.hypot(v.x, v.y, v.z);

export class Impacts {
  constructor(renderer, camera) {
    this.camera = camera;
    this.effects = new ImpactEffects(renderer);
    this.sounds = new ImpactSounds();
    // Se avisa de cada golpe y de cada choque: (kind, pos, speed, shotType), con kind 'hit' en los golpes.
    this.onImpact = null;
  }

  load() {
    return this.effects.load();
  }

  unlock() {
    this.sounds.unlock();
  }

  get soundOn() {
    return !this.sounds.muted;
  }

  toggleMute() {
    return this.sounds.toggleMute();
  }

  get crowd() {
    return this.sounds.crowd;
  }

  get sea() {
    return this.sounds.sea;
  }

  chime() {
    this.sounds.play('diana', 0.6, 0, 4);
  }

  message() {
    this.sounds.play('mensaje', 0.5, 0, 4);
  }

  // Lo lejano se agranda un poco para que se lea igual en el campo rival.
  #fx(name, pos, opts) {
    const cam = this.camera.position;
    const dist = Math.hypot(pos.x - cam.x, pos.y - cam.y, pos.z - cam.z);
    this.effects.play(name, pos, { ...opts, scale: opts.scale * Math.min(1.25, Math.max(1, dist / 16)) });
  }

  #sound(kind, pos, power) {
    const cam = this.camera.position;
    const dist = Math.hypot(pos.x - cam.x, pos.y - cam.y, pos.z - cam.z);
    this.sounds.play(kind, power, (pos.x - cam.x) / 7, dist);
  }

  hit(pos, speed, shotType = 'flat') {
    this.onImpact?.('hit', pos, speed, shotType);
    const power = Math.min(1, speed / SPEED_REF);
    this.#fx('golpe', pos, STRONG.has(shotType) ? FX.fuerte : FX.golpe);
    this.#sound('golpe', pos, STRONG.has(shotType) ? 1 : power);
  }

  // kind: 'floor' | 'glass' | 'fence' | 'net' | 'tape' (eventos de stepBall), en la posición de la bola.
  at(kind, pos, speed) {
    this.onImpact?.(kind, pos, speed);
    const power = Math.min(1, speed / SPEED_REF);
    if (kind === 'floor') {
      if (speed < 1.2) return;
      this.#fx('bote', { x: pos.x, y: 0.02, z: pos.z }, FX.bote);
      this.#sound('bote', pos, power);
    } else if (kind === 'glass' || kind === 'fence') {
      const side = Math.abs(pos.x) >= HALF_WIDTH - 0.15;
      const p = side
        ? { x: Math.sign(pos.x) * (HALF_WIDTH + (Math.abs(pos.x) > HALF_WIDTH ? 0.03 : -0.03)), y: pos.y, z: pos.z }
        : { x: pos.x, y: pos.y, z: Math.sign(pos.z) * (HALF_LENGTH - 0.03) };
      if (kind === 'glass') {
        // Discreta y que no tape la bola: en tu cristal del fondo (entre la cámara y la jugada) casi transparente.
        const own = !side && p.z > 0;
        const color = own ? [190, 225, 255, 55] : FX.cristal.color;
        this.#fx('cristal', p, { ...FX.cristal, color, rot: side ? [0, Math.PI / 2, 0] : null });
      }
      else this.#fx('golpe', p, FX.reja);
      this.#sound(kind === 'glass' ? 'cristal' : 'reja', p, power);
    } else if (kind === 'net' || kind === 'tape') {
      this.#sound('red', pos, power);
    }
  }

  physics(events, ball) {
    for (const e of events) this.at(e, ball.pos, speedOf(ball.vel));
  }

  update(dt) {
    this.effects.update(dt);
  }

  draw() {
    this.effects.draw(this.camera);
  }
}

export { speedOf };
