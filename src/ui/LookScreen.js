import { LOOK, cssColor, randomLook, shirtNumber } from '../config/look.js';
import { profile, setLook } from './Profile.js';

// Pantalla «Tu jugador»: el aspecto se elige por pestañas y se ve al momento en el jugador de al lado.
// view: qué enseña la cámara mientras tanto (ver Showcase.js).
const TABS = [
  { label: 'Cara', view: 'face', parts: ['skin', 'beard'] },
  { label: 'Pelo', view: 'face', parts: ['hair', 'hairColor'] },
  { label: 'Gorra', view: 'face', parts: ['hat', 'hatColor'] },
  { label: 'Camiseta', view: 'body', parts: ['shirt', 'shirtColor'] },
  { label: 'Dorsal', view: 'back', parts: ['number'] },
  { label: 'Pantalón', view: 'body', parts: ['bottom', 'bottomColor'] },
  { label: 'Material', view: 'racket', parts: ['racket', 'shoes'] },
];

// Sin color propio: el del equipo, que puede ser el rojo o el azul.
const TEAM = 'linear-gradient(135deg, #e63946 50%, #2563eb 50%)';

// Botones de sumar y restar: al mantenerlos pulsados siguen solos (ms).
const HOLD = { WAIT: 380, REPEAT: 75 };

const $ = (id) => document.getElementById(id);

function element(tag, props, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

function holdable(button, act) {
  let timer = null;
  const again = (wait) => {
    act();
    timer = setTimeout(again, wait, HOLD.REPEAT);
  };
  button.addEventListener('pointerdown', (e) => e.button === 0 && again(HOLD.WAIT));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(ev, () => clearTimeout(timer));
  // Con el teclado no hay puntero.
  button.addEventListener('click', (e) => e.detail === 0 && act());
  return button;
}

export class LookScreen {
  constructor({ onChange, onView }) {
    this.onChange = onChange;
    this.onView = onView;
    this.tabs = TABS.map((tab) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = tab.label;
      b.addEventListener('click', () => this.show(tab));
      return b;
    });
    $('look-tabs').replaceChildren(...this.tabs);
    $('look-random').addEventListener('click', () => this.#set(randomLook()));
    // El nombre se lee en la espalda según se escribe.
    document.querySelector('#look .player-name').addEventListener('input', () => this.onChange());
  }

  show(tab = TABS[0]) {
    this.tab = tab;
    this.tabs.forEach((b, i) => b.classList.toggle('selected', TABS[i] === tab));
    $('look-parts').replaceChildren(...tab.parts.map((part) => (LOOK[part].count ? this.#number(part) : this.#row(part))));
    this.#mark();
    this.onView(tab.view);
  }

  #row(part) {
    const { options, colors, shown = (colors ?? options).map((_, i) => i) } = LOOK[part];
    const box = document.createElement('div');
    box.dataset.part = part;
    const row = document.createElement('div');
    row.className = colors ? 'row swatches' : 'row chips';
    row.append(...shown.map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.value = n;
      if (colors) {
        [b.title] = colors[n];
        b.setAttribute('aria-label', colors[n][0]);
        b.style.setProperty('--color', colors[n][1] === null ? TEAM : cssColor(colors[n][1]));
      } else b.textContent = options[n];
      b.addEventListener('click', () => this.#set({ ...profile.look, [part]: n }));
      return b;
    }));
    box.append(document.createElement('h2'), row);
    return box;
  }

  // Dorsal: se escribe, o se cambia de uno en uno. Se guarda sumándole uno, porque el cero es sin número.
  #number(part) {
    const total = LOOK[part].count - 1;
    const choose = (n) => this.#set({ ...profile.look, [part]: n });
    const step = (by) => {
      const now = profile.look[part];
      choose(now ? ((now - 1 + by + total) % total) + 1 : by > 0 ? 2 : total);
    };
    this.field = element('input', { type: 'text', inputMode: 'numeric', maxLength: 2, placeholder: '–', autocomplete: 'off', ariaLabel: LOOK[part].label });
    this.field.addEventListener('input', () => {
      this.field.value = this.field.value.replace(/\D/g, '');
      choose(this.field.value === '' ? 0 : Number(this.field.value) + 1);
    });
    this.field.addEventListener('blur', () => this.#mark());
    this.field.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.field.blur();
    });
    const none = element('button', { type: 'button', value: 0 }, 'Sin número');
    none.addEventListener('click', () => choose(0));
    const box = element('div', {}, element('h2', {}),
      element('div', { className: 'row dorsal' },
        holdable(element('button', { type: 'button', ariaLabel: 'Número anterior' }, '−'), () => step(-1)),
        this.field,
        holdable(element('button', { type: 'button', ariaLabel: 'Número siguiente' }, '+'), () => step(1))),
      element('p', {}, 'Encima va tu nombre, el que escribas arriba.'),
      element('div', { className: 'row chips' }, none));
    box.dataset.part = part;
    return box;
  }

  #set(look) {
    setLook(look);
    this.#mark();
    this.onChange();
  }

  #mark() {
    for (const box of $('look-parts').children) {
      const { label, colors } = LOOK[box.dataset.part];
      const chosen = profile.look[box.dataset.part];
      box.firstElementChild.textContent = colors ? `${label}: ${colors[chosen][0].toLowerCase()}` : label;
      if (box.contains(this.field) && document.activeElement !== this.field) this.field.value = shirtNumber(profile.look);
      for (const b of box.lastElementChild.children) {
        const on = Number(b.value) === chosen;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
      }
    }
    // Sin nada en la cabeza no hay color que elegir.
    const hatColor = $('look-parts').querySelector('[data-part="hatColor"]');
    if (hatColor) hatColor.classList.toggle('off', !profile.look.hat);
  }
}
