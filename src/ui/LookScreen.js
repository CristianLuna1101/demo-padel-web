import { LOOK, cssColor, randomLook, shirtNumber } from '../config/look.js';
import { prizeName } from '../config/challenges.js';
import { profile } from './Profile.js';

// Pantalla «Tu jugador»: el aspecto se elige por pestañas y se ve al momento en el jugador de al lado.
// view: qué enseña la cámara mientras tanto (ver Showcase.js), y views, si con alguna parte enseña otra cosa.
const TABS = [
  { label: 'Cara', view: 'face', parts: ['skin', 'beard'] },
  { label: 'Pelo', view: 'face', parts: ['hair', 'hairColor'] },
  { label: 'Gorra', view: 'face', parts: ['hat', 'hatColor'] },
  { label: 'Camiseta', view: 'body', parts: ['shirt', 'shirtColor'] },
  { label: 'Dorsal', view: 'back', parts: ['number'] },
  { label: 'Pantalón', view: 'body', parts: ['bottom', 'bottomColor'] },
  { label: 'Material', view: 'racket', parts: ['racket', 'shoes'], views: { shoes: 'feet' } },
  { label: 'Extras', view: 'face', parts: ['glasses', 'party'], views: { party: 'body' } },
];
const LOCKED = 'Lo que tiene candado se gana con los retos.';

// Sin color propio: el del equipo, que puede ser el rojo o el azul.
const TEAM = 'linear-gradient(135deg, #e63946 50%, #2563eb 50%)';
const shiny = (color) => `linear-gradient(135deg, #fff, ${color} 45%, ${color} 60%, #0007), ${color}`;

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
  // onChange(aspecto): el que hay que enseñar. onView(vista) y onParty(): qué mira la cámara y que lo celebre.
  // lockOf(parte, opción): el reto que falta para poder llevarla, si falta alguno (ver Challenges.js).
  constructor({ onChange, onView, onParty, lockOf }) {
    Object.assign(this, { onChange, onView, onParty, lockOf });
    // Algo con candado que se está probando: se ve puesto, pero no se guarda.
    this.trying = null;
    this.who = profile;
    this.tabs = TABS.map((tab) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = tab.label;
      b.addEventListener('click', () => this.show(tab));
      return b;
    });
    $('look-tabs').replaceChildren(...this.tabs);
    $('look-random').addEventListener('click', () => this.#random());
    // El nombre se lee en la espalda según se escribe.
    for (const n of document.querySelectorAll('#look .name-field input')) n.addEventListener('input', () => this.onChange(this.look));
  }

  get look() {
    return this.trying ? { ...this.who.look, [this.trying.part]: this.trying.option } : this.who.look;
  }

  // who: a quién se viste (ver Profile.js), a ti o a quien juega contigo en el mismo ordenador.
  dress(who) {
    this.who = who;
    $('look-title').textContent = who === profile ? 'Tu jugador' : 'Tu pareja';
    for (const field of document.querySelectorAll('#look .name-field')) field.hidden = !who.inputs.includes(field.querySelector('input'));
  }

  show(tab = TABS[0]) {
    this.tab = tab;
    this.drop();
    this.tabs.forEach((b, i) => b.classList.toggle('selected', TABS[i] === tab));
    $('look-parts').replaceChildren(...tab.parts.map((part) => (LOOK[part].count ? this.#number(part) : this.#row(part))));
    if (tab.parts.some((part) => LOOK[part].free)) $('look-parts').append(element('p', { className: 'lock-note' }));
    this.#mark();
    this.onView(tab.view);
  }

  // Se quita lo que se estaba probando.
  drop() {
    if (this.trying) this.#set(this.who.look);
  }

  // Abre la pestaña de una parte y se pone esa opción, o la prueba si todavía tiene candado.
  pick(part, option) {
    this.show(TABS.find(({ parts }) => parts.includes(part)));
    this.#choose(part, option);
  }

  // Al azar, contando también lo que ya se ha ganado. La celebración no se ve, así que se queda como estaba.
  #random() {
    const look = { ...randomLook(), party: this.who.look.party };
    for (const part of ['racket', 'glasses']) {
      const own = (LOOK[part].colors ?? LOOK[part].options).map((_, n) => n).filter((n) => !this.lockOf(part, n));
      look[part] = own[Math.floor(Math.random() * own.length)];
    }
    this.#set(look);
  }

  #choose(part, option) {
    const lock = this.lockOf(part, option);
    if (lock) {
      this.trying = { part, option, lock };
      this.#mark();
      this.onChange(this.look);
    } else this.#set({ ...this.who.look, [part]: option });
    this.onView(this.tab.views?.[part] ?? this.tab.view);
    if (part === 'party') this.onParty();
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
        const color = colors[n][1] === null ? TEAM : cssColor(colors[n][1]);
        b.style.setProperty('--color', n >= LOOK[part].free ? shiny(color) : color);
      } else b.textContent = options[n];
      b.addEventListener('click', () => this.#choose(part, n));
      return b;
    }));
    box.append(document.createElement('h2'), row);
    return box;
  }

  // Dorsal: se escribe, o se cambia de uno en uno. Se guarda sumándole uno, porque el cero es sin número.
  #number(part) {
    const total = LOOK[part].count - 1;
    const choose = (n) => this.#set({ ...this.who.look, [part]: n });
    const step = (by) => {
      const now = this.who.look[part];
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
    this.trying = null;
    this.who.setLook(look);
    this.#mark();
    this.onChange(look);
  }

  #mark() {
    for (const box of $('look-parts').querySelectorAll('[data-part]')) {
      const { part } = box.dataset;
      const { label, colors } = LOOK[part];
      const chosen = this.look[part];
      box.firstElementChild.textContent = colors ? `${label}: ${colors[chosen][0].toLowerCase()}` : label;
      if (box.contains(this.field) && document.activeElement !== this.field) this.field.value = shirtNumber(this.who.look);
      for (const b of box.lastElementChild.children) {
        const on = Number(b.value) === chosen;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
        const locked = !!this.lockOf(part, Number(b.value));
        b.classList.toggle('locked', locked);
        b.ariaDescription = locked ? 'Con candado' : null;
      }
    }
    const note = $('look-parts').querySelector('.lock-note');
    if (note) note.textContent = this.trying ? `${prizeName(this.trying.lock)}: reto «${this.trying.lock.title}». ${this.trying.lock.how}.` : LOCKED;
    // Sin nada en la cabeza no hay color que elegir.
    const hatColor = $('look-parts').querySelector('[data-part="hatColor"]');
    if (hatColor) hatColor.classList.toggle('off', !this.who.look.hat);
  }
}
