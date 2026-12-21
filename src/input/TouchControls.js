// Controles táctiles para móvil: joystick flotante a la izquierda, botones GOLPE y GLOBO a la derecha.
// No sabe nada del partido: main.js le pasa callbacks y lee move/aim cada frame.

const STICK_RADIUS = 56;      // px que recorre el pulgar hasta velocidad máxima
const STICK_DEAD = 0.14;      // zona muerta (fracción del radio)
const SWIPE_START = 14;       // px de arrastre en el botón para empezar a apuntar
const SWIPE_FULL = 80;        // px de arrastre hacia delante/atrás que cubre la profundidad de la pista
const AIM_HOLD = 0.45;        // s que se mantiene el apuntado tras soltar (el golpe sale en ese margen)
const AUTO_AIM = { CROSS: 0.6, X_MAX: 3.4, Z: -7.2 };
const SWIPE_AIM = { X_MAX: 4.3, Z_DEEP: -9.3, Z_SHORT: -3.5, Z_RANGE: 3.5 };
// Pasado el borde, el dedo sigue llevando la retícula fuera de la pista (globo o remate por 3 / por 4).
// El lateral llega al borde en 50 px para que desde GOLPE, pegado a la derecha, quede sitio para salir.
const SWIPE_OUT = { X_EDGE_PX: 50, X_OUT_PX: 30, X_MAX: 7.5, Z_OUT_PX: 40, Z_MAX: -12 };
const HIT_BUZZ_MS = 18;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export class TouchControls {
  // opts: { onHitDown(type), onHitUp(), onPause(), onFirstTouch() }
  constructor(opts) {
    this.opts = opts;
    this.active = false;
    this.moveX = 0;
    this.moveZ = 0;
    this.stick = null;    // { id, x0, y0 }
    this.hit = null;      // { id, type, x0, y0, aiming }
    this.aimHold = 0;
    this.aimed = { x: 0, z: AUTO_AIM.Z };
    this.#build();
    const coarse = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches);
    this.#setActive(coarse);
    // Se activan con el primer toque y se ocultan si se usa un ratón de verdad.
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        this.#setActive(true);
        this.opts.onFirstTouch?.();
      } else if (e.pointerType === 'mouse') this.#setActive(false);
    }, { capture: true });
  }

  #build() {
    const root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="t-zone" id="t-zone"><div class="t-base" id="t-base"><div class="t-knob" id="t-knob"></div></div></div>
      <button class="t-btn t-small t-drop" id="t-drop" type="button">DEJADA</button>
      <button class="t-btn t-small t-wall" id="t-wall" type="button">PARED</button>
      <button class="t-btn t-lob" id="t-lob" type="button">GLOBO</button>
      <button class="t-btn t-hit" id="t-hit" type="button">GOLPE</button>
      <button class="t-pause" id="t-pause" type="button" aria-label="Pausa">❚❚</button>`;
    const hud = document.getElementById('hud');
    hud.insertBefore(root, hud.querySelector('.screen'));
    const rotate = document.createElement('div');
    rotate.id = 'rotate';
    rotate.innerHTML = '<div><div class="rotate-icon">📱</div><p>Gira el móvil para jugar</p></div>';
    hud.appendChild(rotate);
    this.root = root;
    this.base = root.querySelector('#t-base');
    this.knob = root.querySelector('#t-knob');
    this.hitBtn = root.querySelector('#t-hit');
    this.lobBtn = root.querySelector('#t-lob');

    // Sin esto el navegador manda también ratón simulado, zoom con doble toque o scroll.
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    const zone = root.querySelector('#t-zone');
    zone.addEventListener('pointerdown', (e) => this.#stickDown(e));
    zone.addEventListener('pointermove', (e) => this.#stickMove(e));
    for (const ev of ['pointerup', 'pointercancel']) zone.addEventListener(ev, (e) => this.#stickUp(e));

    const buttons = [[this.hitBtn, 'flat'], [this.lobBtn, 'lob'], [root.querySelector('#t-drop'), 'drop'], [root.querySelector('#t-wall'), 'contrapared']];
    for (const [btn, type] of buttons) {
      btn.addEventListener('pointerdown', (e) => this.#hitDown(e, btn, type));
      btn.addEventListener('pointermove', (e) => this.#hitMove(e));
      btn.addEventListener('pointerup', (e) => this.#hitUp(e, true));
      btn.addEventListener('pointercancel', (e) => this.#hitUp(e, false));
    }
    root.querySelector('#t-pause').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.opts.onPause();
    });
  }

  #setActive(on) {
    if (this.active === on) return;
    this.active = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.reset();
  }

  #stickDown(e) {
    if (this.stick) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    this.stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
    this.base.style.left = `${e.clientX - r.left}px`;
    this.base.style.top = `${e.clientY - r.top}px`;
    this.base.classList.add('on');
    this.#stickMove(e);
  }

  #stickMove(e) {
    const s = this.stick;
    if (!s || e.pointerId !== s.id) return;
    let dx = e.clientX - s.x0;
    let dy = e.clientY - s.y0;
    const len = Math.hypot(dx, dy);
    // Si el pulgar se pasa del borde, la base le sigue (joystick "flotante").
    if (len > STICK_RADIUS) {
      const k = (len - STICK_RADIUS) / len;
      s.x0 += dx * k;
      s.y0 += dy * k;
      dx -= dx * k;
      dy -= dy * k;
      const r = this.root.querySelector('#t-zone').getBoundingClientRect();
      this.base.style.left = `${s.x0 - r.left}px`;
      this.base.style.top = `${s.y0 - r.top}px`;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.hypot(dx, dy) / STICK_RADIUS;
    if (m < STICK_DEAD) {
      this.moveX = this.moveZ = 0;
      return;
    }
    // Fuera de la zona muerta la velocidad va de 0 a 1 con suavidad.
    const scale = Math.min(1, (m - STICK_DEAD) / (1 - STICK_DEAD)) / m;
    this.moveX = (dx / STICK_RADIUS) * scale;
    this.moveZ = (dy / STICK_RADIUS) * scale;
  }

  #stickUp(e) {
    if (!this.stick || e.pointerId !== this.stick.id) return;
    this.stick = null;
    this.moveX = this.moveZ = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('on');
  }

  #hitDown(e, btn, type) {
    e.preventDefault();
    if (this.hit) return;
    btn.setPointerCapture(e.pointerId);
    this.hit = { id: e.pointerId, btn, type, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, aiming: false };
    btn.classList.add('pressed');
    this.opts.onHitDown(type);
  }

  #hitMove(e) {
    const h = this.hit;
    if (!h || e.pointerId !== h.id) return;
    h.dx = e.clientX - h.x0;
    h.dy = e.clientY - h.y0;
    if (!h.aiming && Math.hypot(h.dx, h.dy) > SWIPE_START) h.aiming = true;
  }

  #hitUp(e, fire) {
    const h = this.hit;
    if (!h || e.pointerId !== h.id) return;
    this.#hitMove(e);
    this.hit = null;
    h.btn.classList.remove('pressed');
    if (h.aiming) {
      this.aimed = this.#swipeAim(h);
      this.aimHold = AIM_HOLD;
    }
    this.opts.onHitUp(fire);
  }

  #swipeAim(h) {
    const ax = Math.abs(h.dx);
    const x = ax <= SWIPE_OUT.X_EDGE_PX
      ? (ax / SWIPE_OUT.X_EDGE_PX) * SWIPE_AIM.X_MAX
      : SWIPE_AIM.X_MAX + Math.min(1, (ax - SWIPE_OUT.X_EDGE_PX) / SWIPE_OUT.X_OUT_PX) * (SWIPE_OUT.X_MAX - SWIPE_AIM.X_MAX);
    // Hacia arriba = más profundo. Pasado el fondo se sigue hasta salir por 4.
    const z = AUTO_AIM.Z + (h.dy / SWIPE_FULL) * SWIPE_AIM.Z_RANGE;
    const dyEdge = ((SWIPE_AIM.Z_DEEP - AUTO_AIM.Z) / SWIPE_AIM.Z_RANGE) * SWIPE_FULL;   // px (negativo) hasta el fondo
    const zDeep = h.dy >= dyEdge ? Math.max(SWIPE_AIM.Z_DEEP, z)
      : SWIPE_AIM.Z_DEEP + Math.min(1, (dyEdge - h.dy) / SWIPE_OUT.Z_OUT_PX) * (SWIPE_OUT.Z_MAX - SWIPE_AIM.Z_DEEP);
    return { x: Math.sign(h.dx) * x, z: Math.min(SWIPE_AIM.Z_SHORT, zDeep) };
  }

  // Escribe en aim el punto de destino: al deslizar en el botón, hacia donde va el dedo;
  // si no, cruzado al lado contrario del jugador y profundo.
  updateAim(aim, playerPos, dt) {
    if (!this.active) return;
    this.aimHold = Math.max(0, this.aimHold - dt);
    let target;
    if (this.hit?.aiming) target = this.#swipeAim(this.hit);
    else if (this.aimHold > 0) target = this.aimed;
    else target = { x: clamp(-playerPos.x * AUTO_AIM.CROSS, -AUTO_AIM.X_MAX, AUTO_AIM.X_MAX), z: AUTO_AIM.Z };
    aim.x = target.x;
    aim.z = target.z;
  }

  // Cuando te toca sacar, el botón grande pone SAQUE.
  setServe(on) {
    if (this.serveLabel === on) return;
    this.serveLabel = on;
    this.hitBtn.textContent = on ? 'SAQUE' : 'GOLPE';
    this.hitBtn.classList.toggle('serve', on);
  }

  get charging() {
    return !!this.hit;
  }

  buzz(ms = HIT_BUZZ_MS) {
    if (this.active && navigator.vibrate) navigator.vibrate(ms);
  }

  // Pantalla completa y horizontal; solo funciona desde un toque y no en todos los móviles.
  enterFullscreen() {
    if (!this.active || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  }

  get portrait() {
    return this.active && window.innerHeight > window.innerWidth;
  }

  reset() {
    this.stick = null;
    this.moveX = this.moveZ = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('on');
    if (this.hit) this.hit.btn.classList.remove('pressed');
    this.hit = null;
    this.aimHold = 0;
  }
}
