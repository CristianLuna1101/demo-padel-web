import { CrowdSounds } from './CrowdSounds.js';
import { SeaSounds } from './SeaSounds.js';

// Sonidos de pala, bote, cristal, reja y red sintetizados con Web Audio: no hay archivos que descargar.
const STORAGE_KEY = 'padel.sonido';
const MIN_GAP = 0.035;

export class ImpactSounds {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(STORAGE_KEY) === 'off';
    this.last = {};
    this.crowd = new CrowdSounds();
    this.sea = new SeaSounds();
  }

  // Los navegadores solo dejan sonar audio después de un clic o una tecla.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.crowd.start(this.ctx, this.master, this.noise);
      this.sea.start(this.ctx, this.master);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(STORAGE_KEY, this.muted ? 'off' : 'on');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.8;
    return !this.muted;
  }

  // power 0..1 (fuerza del impacto), pan -1..1, dist en metros a la cámara.
  play(kind, power = 0.5, pan = 0, dist = 8) {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (t - (this.last[kind] ?? -1) < MIN_GAP) return;
    this.last[kind] = t;
    const out = ctx.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan));
    const vol = ctx.createGain();
    vol.gain.value = (0.35 + 0.65 * Math.min(1, power)) / (1 + dist / 14);
    vol.connect(out).connect(this.master);
    const p = Math.min(1, power);
    if (kind === 'golpe') this.#paddle(vol, t, p);
    else if (kind === 'bote') this.#floor(vol, t, p);
    else if (kind === 'cristal') this.#glass(vol, t, p);
    else if (kind === 'reja') this.#fence(vol, t, p);
    else if (kind === 'red') this.#net(vol, t);
    else if (kind === 'diana') this.#chime(vol, t);
    else if (kind === 'mensaje') this.#tone(vol, t, 'sine', 520, 780, 0.006, 0.12, 0.45);
  }

  #env(dest, t, attack, decay, peak = 1) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }

  #tone(dest, t, type, f0, f1, attack, decay, peak) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    o.connect(this.#env(dest, t, attack, decay, peak));
    o.start(t);
    o.stop(t + attack + decay + 0.02);
  }

  #noise(dest, t, filterType, freq, q, attack, decay, peak) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(this.#env(dest, t, attack, decay, peak));
    const offset = Math.random() * 0.5;
    src.start(t, offset, attack + decay + 0.02);
  }

  // "Poc" seco de la pala: golpe de ruido medio-agudo y un tono corto que cae.
  #paddle(dest, t, p) {
    this.#noise(dest, t, 'bandpass', 1500 + 700 * p, 1.4, 0.002, 0.07, 1);
    this.#tone(dest, t, 'triangle', 560 - 120 * p, 300, 0.002, 0.11, 0.8);
    this.#tone(dest, t, 'sine', 190, 130, 0.002, 0.08, 0.5 * p);
  }

  // Bote en el césped: golpe grave y apagado.
  #floor(dest, t, p) {
    this.#tone(dest, t, 'sine', 160 + 40 * p, 70, 0.003, 0.09, 0.9);
    this.#noise(dest, t, 'lowpass', 900, 0.7, 0.002, 0.04, 0.5);
  }

  // Cristal: "bum" grave del panel y un leve zumbido metálico.
  #glass(dest, t, p) {
    this.#tone(dest, t, 'sine', 95, 70, 0.004, 0.22, 1);
    this.#noise(dest, t, 'bandpass', 650, 0.9, 0.002, 0.12, 0.7);
    for (const [f, a] of [[1180, 0.12], [1760, 0.08], [2490, 0.05]]) this.#tone(dest, t, 'sine', f, f * 0.98, 0.002, 0.3 + 0.1 * p, a);
  }

  // Reja: traqueteo metálico (varios chasquidos agudos seguidos).
  #fence(dest, t, p) {
    const n = 4 + Math.round(3 * p);
    for (let i = 0; i < n; i++) {
      const ti = t + i * (0.022 + Math.random() * 0.018);
      this.#noise(dest, ti, 'bandpass', 3000 + Math.random() * 1800, 2.5, 0.001, 0.04, 1.6 * (1 - i / (n + 1)));
    }
    this.#tone(dest, t, 'square', 2900, 2700, 0.001, 0.08, 0.08);
  }

  // Acierto en el modo práctica: dos notas que suben.
  #chime(dest, t) {
    this.#tone(dest, t, 'sine', 660, 660, 0.005, 0.16, 0.5);
    this.#tone(dest, t + 0.09, 'sine', 990, 990, 0.005, 0.28, 0.5);
  }

  #net(dest, t) {
    this.#noise(dest, t, 'lowpass', 700, 0.8, 0.005, 0.16, 1.2);
    this.#tone(dest, t, 'sine', 120, 90, 0.004, 0.08, 0.3);
  }
}
