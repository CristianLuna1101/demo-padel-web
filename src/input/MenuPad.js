// Los menús con un mando: la cruceta o la palanca pasa de un botón a otro, y otro botón lo pulsa.
const REPEAT = { FIRST: 0.4, NEXT: 0.14 };
const TILT = 0.55;
// Moverse en línea recta cuesta menos que hacia un lado.
const ACROSS = 2.5;
// Al salir una pantalla en mitad del juego, lo que se estuviera pulsando no cuenta (s).
const GUARD = 0.6;

const shown = (el) => el.getClientRects().length > 0 && !el.disabled && getComputedStyle(el).visibility !== 'hidden';
const middle = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
const directionOf = ({ x, z }) => {
  if (Math.max(Math.abs(x), Math.abs(z)) < TILT) return null;
  return Math.abs(x) > Math.abs(z) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(z) };
};
const same = (a, b) => a?.x === b?.x && a?.y === b?.y;

export class MenuPad {
  constructor() {
    this.at = null;
    this.screen = null;
    this.held = null;
    this.wait = 0;
    this.guard = 0;
  }

  // La pantalla de encima de todas.
  #screen() {
    return [...document.querySelectorAll('.screen:not([hidden])')].at(-1) ?? null;
  }

  get buttons() {
    return this.screen ? [...this.screen.querySelectorAll('button')].filter(shown) : [];
  }

  #focus(el) {
    if (el === this.at) return;
    this.at?.classList.remove('pad-focus');
    this.at = el ?? null;
    this.at?.classList.add('pad-focus');
    this.at?.scrollIntoView({ block: 'nearest' });
  }

  // push: hacia dónde se empuja; si se mantiene, sigue pasando de uno a otro. active: si se está usando el mando.
  update(push, dt, active) {
    const screen = active ? this.#screen() : null;
    if (screen !== this.screen) {
      this.screen = screen;
      this.guard = GUARD;
    }
    this.guard -= dt;
    if (!screen) return this.#focus(null);
    const { buttons } = this;
    const known = buttons.includes(this.at);
    // Al llegar a una pantalla, el botón principal. Quien coge el mando con la pantalla ya abierta ve primero dónde está.
    if (!known) this.#focus(buttons.find((b) => b.matches('.primary, .stack .selected')) ?? buttons[0]);
    const dir = directionOf(push);
    if (!same(dir, this.held)) {
      this.held = dir;
      this.wait = REPEAT.FIRST;
    } else if (!dir || (this.wait -= dt) > 0) return;
    else this.wait = REPEAT.NEXT;
    if (dir && known) this.#focus(this.#next(buttons, dir) ?? this.at);
  }

  #next(buttons, dir) {
    const from = middle(this.at.getBoundingClientRect());
    let best = null;
    for (const el of buttons) {
      const to = middle(el.getBoundingClientRect());
      const along = (to.x - from.x) * dir.x + (to.y - from.y) * dir.y;
      const across = Math.abs((to.x - from.x) * dir.y) + Math.abs((to.y - from.y) * dir.x);
      const cost = along + ACROSS * across;
      if (el !== this.at && along > 4 && !(best?.cost <= cost)) best = { el, cost };
    }
    return best?.el;
  }

  press() {
    if (this.guard <= 0) this.at?.click();
  }
}
