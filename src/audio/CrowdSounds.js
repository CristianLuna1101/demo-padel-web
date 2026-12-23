// Sonido del público, sintetizado como los golpes: murmullo de fondo, aplausos y vítores.
// Va por el mismo volumen general que los impactos, así que el botón de sonido también lo quita.
const MURMUR = 0.015;
const FADE = 0.6;
const APPLAUSE = { TIME: 3, CLAPS: 900 };

export class CrowdSounds {
  constructor() {
    this.ctx = null;
    this.active = false;
  }

  // Con el mismo contexto de audio, ruido y salida que los impactos (cuando el navegador ya deja sonar).
  start(ctx, master, noise) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.noise = noise;
    this.out = ctx.createGain();
    this.out.connect(master);
    this.clapBuffer = this.#renderClaps();

    // Murmullo: ruido filtrado a la altura de la voz que sube y baja despacio.
    this.murmur = ctx.createGain();
    this.murmur.gain.value = 0;
    this.murmur.connect(this.out);
    for (const [freq, q, level, rate] of [[420, 0.9, 1, 0.13], [900, 1.1, 0.5, 0.21], [240, 0.8, 0.7, 0.09]]) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.playbackRate.value = 0.8 + rate;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = level * 0.35;
      lfo.connect(depth).connect(g.gain);
      src.connect(f).connect(g).connect(this.murmur);
      src.start();
      lfo.start();
    }
    this.setActive(this.active);
  }

  // Solo hay público mientras se juega: en los menús y en pausa se calla.
  setActive(on) {
    this.active = on;
    if (!this.ctx) return;
    this.murmur.gain.setTargetAtTime(on ? MURMUR : 0, this.ctx.currentTime, FADE / 3);
    this.out.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, FADE / 3);
  }

  // Muchas palmadas sueltas, cada una un chasquido corto con su tono y su distancia.
  #renderClaps() {
    const rate = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(2, rate * APPLAUSE.TIME, rate);
    const len = Math.floor(rate * 0.02);
    for (let i = 0; i < APPLAUSE.CLAPS; i++) {
      const at = Math.floor(Math.random() * (buf.length - len));
      const level = 0.15 + Math.random() ** 3 * 0.85;
      const pan = Math.random();
      const k = 0.25 + Math.random() * 0.4;
      let low = 0;
      let prev = 0;
      const [l, r] = [buf.getChannelData(0), buf.getChannelData(1)];
      for (let n = 0; n < len; n++) {
        const white = Math.random() * 2 - 1;
        low += (white - low) * k;
        const v = (low - prev * 0.6) * level * Math.exp((-6 * n) / len);
        prev = low;
        l[at + n] += v * (1 - pan * 0.7);
        r[at + n] += v * (0.3 + pan * 0.7);
      }
    }
    return buf;
  }

  // level 0..1: de unas palmas sueltas a la grada en pie.
  cheer(level) {
    const ctx = this.ctx;
    if (!ctx || !this.active || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const hold = 0.5 + 1.6 * level;
    const claps = ctx.createBufferSource();
    claps.buffer = this.clapBuffer;
    claps.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 + 0.16 * level, t + 0.25);
    g.gain.setValueAtTime(0.05 + 0.16 * level, t + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + hold + 1.4);
    claps.connect(g).connect(this.out);
    claps.start(t, Math.random() * APPLAUSE.TIME);
    claps.stop(t + hold + 1.5);
    if (level < 0.45) return;
    // Vítores: un "¡eeeh!" de grada, ruido con las resonancias de la voz que crece y se apaga.
    for (const [freq, q, peak] of [[560, 3, 0.5], [1750, 4, 0.22], [2500, 4, 0.1]]) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(freq * 0.88, t);
      f.frequency.linearRampToValueAtTime(freq * 1.06, t + 0.35);
      f.frequency.linearRampToValueAtTime(freq * 0.92, t + hold + 1);
      const v = ctx.createGain();
      v.gain.setValueAtTime(0.0001, t);
      v.gain.exponentialRampToValueAtTime(peak * level, t + 0.3);
      v.gain.exponentialRampToValueAtTime(0.0001, t + hold + 1);
      src.connect(f).connect(v).connect(this.out);
      src.start(t, Math.random() * 0.5);
      src.stop(t + hold + 1.1);
    }
  }
}
