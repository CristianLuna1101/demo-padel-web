// Efectos de impacto con Effekseer (runtime WebGL en assets/effekseer, efectos CC0 en assets/efectos).
// Se descarga aparte cuando el juego ya está en marcha; si no carga, el juego sigue sin efectos.
const ASSETS = new URL('../../assets/', import.meta.url).href;
const FILES = {
  golpe: 'efectos/golpe.efkefc',
  bote: 'efectos/bote.efkefc',
  cristal: 'efectos/cristal.efkefc',
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.effekseer) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`No carga ${src}`));
    document.head.appendChild(s);
  });
}

export class ImpactEffects {
  constructor(renderer) {
    this.renderer = renderer;
    this.ctx = null;
    this.effects = {};
    this.handles = [];
    this.loading = null;
  }

  load() {
    this.loading ??= (async () => {
      await loadScript(`${ASSETS}effekseer/effekseer.min.js`);
      await new Promise((resolve, reject) => window.effekseer.initRuntime(`${ASSETS}effekseer/effekseer.wasm`, resolve, reject));
      const ctx = window.effekseer.createContext();
      ctx.init(this.renderer.getContext(), { instanceMaxCount: 600, squareMaxCount: 3000 });
      ctx.setRestorationOfStatesFlag(false);
      await Promise.all(
        Object.entries(FILES).map(
          ([name, file]) =>
            new Promise((resolve) => {
              const effect = ctx.loadEffect(`${ASSETS}${file}`, 1, () => {
                this.effects[name] = effect;
                resolve();
              }, resolve);
            })
        )
      );
      this.ctx = ctx;
    })().catch((err) => console.warn('Efectos de impacto desactivados:', err?.message ?? err));
    return this.loading;
  }

  // opts: scale, color [r, g, b, a] (0-255), rot [x, y, z] en radianes, speed, life (segundos hasta quitarlo).
  // Algunos efectos de ejemplo se repiten sin fin: siempre se cortan al acabar su vida.
  play(name, pos, { scale = 1, color = null, rot = null, speed = 1, life = 0.4 } = {}) {
    const effect = this.ctx && this.effects[name];
    if (!effect) return;
    const h = this.ctx.play(effect, pos.x, pos.y, pos.z);
    if (!h) return;
    h.setScale(scale, scale, scale);
    if (rot) h.setRotation(rot[0], rot[1], rot[2]);
    if (color) h.setAllColor(color[0], color[1], color[2], color[3] ?? 255);
    if (speed !== 1) h.setSpeed(speed);
    this.handles.push({ h, left: life });
  }

  update(dt) {
    if (!this.ctx) return;
    for (const e of this.handles) if ((e.left -= dt) <= 0) e.h.stop();
    this.ctx.update(dt * 60);
    this.handles = this.handles.filter((e) => e.h.exists);
  }

  // Después de renderer.render: Effekseer dibuja encima con la misma cámara y profundidad.
  draw(camera) {
    if (!this.ctx || this.handles.length === 0) return;
    this.ctx.setProjectionMatrix(camera.projectionMatrix.elements);
    this.ctx.setCameraMatrix(camera.matrixWorldInverse.elements);
    this.ctx.draw();
    this.renderer.resetState();
  }

  clear() {
    this.ctx?.stopAll();
    this.handles = [];
  }
}
