// El mar en la pista de la playa: olas que llegan, rompen y se retiran, sintetizadas como los demás sonidos.
// Va por el mismo volumen general que los impactos, así que el botón de sonido también lo quita.
const LEVEL = 0.1;
const FADE = 0.9;
// Cada capa: hasta qué tono llega, con cuánta fuerza, cada cuántos segundos viene una ola y por qué lado se oye.
const WAVES = [
  { tone: 450, level: 1, every: 9.1, side: -0.35 },
  { tone: 1300, level: 0.5, every: 7.3, side: 0.35 },
  { tone: 4200, level: 0.18, every: 11.9, side: 0.1 },
];
// Una ola viene deprisa y se va despacio.
const SWELL = [1, 0.45, 0.2];
const NOISE_TIME = 5;

export class SeaSounds {
  constructor() {
    this.ctx = null;
    this.active = false;
  }

  start(ctx, master) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.master = master;
    this.setActive(this.active);
  }

  setActive(on) {
    this.active = on;
    if (!this.ctx || (!on && !this.out)) return;
    this.out ??= this.#build();
    this.out.gain.setTargetAtTime(on ? LEVEL : 0, this.ctx.currentTime, FADE / 3);
  }

  // Solo se monta si alguien juega en la playa.
  #build() {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    const noise = ctx.createBuffer(1, ctx.sampleRate * NOISE_TIME, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const swell = ctx.createPeriodicWave(new Float32Array(SWELL.length + 1), Float32Array.from([0, ...SWELL]));

    WAVES.forEach(({ tone, level, every, side }, i) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = tone;
      filter.Q.value = 0.3;
      const volume = ctx.createGain();
      volume.gain.value = level * 0.55;
      const pan = ctx.createStereoPanner();
      pan.pan.value = side;
      const wave = ctx.createOscillator();
      wave.setPeriodicWave(swell);
      wave.frequency.value = 1 / every;
      const depth = ctx.createGain();
      depth.gain.value = level * 0.45;
      wave.connect(depth).connect(volume.gain);
      src.connect(filter).connect(volume).connect(pan).connect(out);
      src.start(0, (NOISE_TIME * i) / WAVES.length);
      wave.start();
    });
    return out;
  }
}
