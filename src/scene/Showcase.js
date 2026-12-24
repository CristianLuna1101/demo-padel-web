// Escaparate: uno o dos jugadores de frente junto al panel de la pantalla, con la pista detrás. Sirve para elegir
// tu aspecto, para presentar a los rivales del torneo y para levantar la copa. Se giran arrastrando.
const SPOT_Z = 2.6;
// Adónde se mira (x, y), alto que tiene que caber (m), hueco entre los dos jugadores, para enseñar la pala, en qué
// momento del golpe se queda, y cuánto se giran (de espaldas, media vuelta).
const VIEWS = {
  body: { x: 0, y: 1.02, height: 2.35, gap: 1.2, swing: 0, spin: 0 },
  face: { x: 0, y: 1.62, height: 0.85, gap: 1.2, swing: 0, spin: 0 },
  back: { x: 0, y: 1.3, height: 1.25, gap: 1.2, swing: 0, spin: Math.PI },
  racket: { x: -0.47, y: 1.14, height: 1.6, gap: 1.2, swing: 0.45, spin: 0 },
  feet: { x: 0, y: 0.42, height: 1.15, gap: 1.2, swing: 0, spin: 0 },
  cup: { x: 0, y: 1.24, height: 2.75, gap: 1.6, swing: 0, spin: 0 },
};
const WIDTH = 1.7;
const FOV = { MIN: 30, MAX: 58 };
// Más lejos la cámara se metería en el cristal del fondo.
const MAX_DISTANCE = 6.6;
const TURN_PER_PIXEL = 0.011;
const IDLE = { ANGLE: 0.3, SPEED: 0.7 };
const EASE = 5;

const mix = (a, b, t) => a + (b - a) * t;

export class Showcase {
  constructor(camera) {
    this.camera = camera;
    this.meshes = [];
    this.screen = null;
    this.view = 'body';
    this.now = { ...VIEWS.body };
    this.turn = 0;
    this.time = 0;
    this.drag = null;
  }

  get active() {
    return !!this.screen;
  }

  // meshes: jugadores que se enseñan. screen: pantalla con su panel; el resto del hueco es para ellos.
  open(meshes, screen, view = 'body') {
    if (this.screen !== screen) this.#listen(screen);
    this.meshes = meshes;
    this.screen = screen;
    this.view = view;
    this.now = { ...VIEWS[view] };
    this.turn = 0;
    this.time = 0;
    this.drag = null;
  }

  // Cambia lo que se enseña. Lo que se haya girado arrastrando se deshace poco a poco.
  look(view) {
    this.view = view;
    this.now.spin += this.turn;
    this.turn = 0;
  }

  shut() {
    this.screen = null;
    this.camera.clearViewOffset();
  }

  #listen(screen) {
    if (screen.dataset.drag) return;
    screen.dataset.drag = 'on';
    screen.addEventListener('pointerdown', (e) => {
      if (e.target === screen) this.drag = { x: e.clientX, turn: this.turn };
    });
    window.addEventListener('pointermove', (e) => {
      if (this.drag) this.turn = this.drag.turn + (e.clientX - this.drag.x) * TURN_PER_PIXEL;
    });
    for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => (this.drag = null));
  }

  update(dt) {
    this.time += dt;
    const k = 1 - Math.exp(-EASE * dt);
    for (const [key, goal] of Object.entries(VIEWS[this.view])) this.now[key] = mix(this.now[key], goal, k);
    const turn = this.turn + this.now.spin + Math.sin(this.time * IDLE.SPEED) * IDLE.ANGLE;
    this.meshes.forEach((m, i) => {
      const x = (i - (this.meshes.length - 1) / 2) * this.now.gap;
      m.update({ x, y: 0, z: SPOT_Z }, { x, z: SPOT_Z + 6 }, this.now.swing > 0.02 ? this.now.swing : 0);
      m.root.rotation.y += turn;
    });
    this.#frame();
  }

  // Encaja a los jugadores en el hueco que deja el panel: a su izquierda o, en vertical, encima.
  #frame() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const panel = this.screen.querySelector('.panel').getBoundingClientRect();
    const beside = panel.left > w * 0.25;
    const free = beside ? { x: panel.left / 2, y: h / 2, w: panel.left, h } : { x: w / 2, y: panel.top / 2, w, h: Math.max(80, panel.top) };
    const width = (WIDTH + (this.meshes.length - 1) * this.now.gap) * (this.now.height / VIEWS.body.height);
    const metres = h / Math.min(free.h / this.now.height, free.w / width);
    const fov = Math.min(FOV.MAX, Math.max(FOV.MIN, (Math.atan(metres / 2 / MAX_DISTANCE) * 360) / Math.PI));
    const distance = metres / 2 / Math.tan((fov * Math.PI) / 360);
    const { camera } = this;
    camera.fov = fov;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, w / 2 - free.x, h / 2 - free.y, w, h);
    camera.position.set(this.now.x, this.now.y + distance * 0.09, SPOT_Z + distance);
    camera.lookAt(this.now.x, this.now.y, SPOT_Z);
  }
}
