import { LOOK, randomLook } from '../config/look.js';
import { profile, setLook } from './Profile.js';

// Pantalla «Tu jugador»: el aspecto se elige por pestañas y se ve al momento en el jugador de al lado.
// view: qué enseña la cámara mientras tanto (ver Showcase.js).
const TABS = [
  { label: 'Cara', view: 'face', parts: ['skin', 'beard'] },
  { label: 'Pelo', view: 'face', parts: ['hair', 'hairColor'] },
  { label: 'Gorra', view: 'face', parts: ['hat', 'hatColor'] },
  { label: 'Ropa', view: 'body', parts: ['shirt', 'bottom', 'bottomColor'] },
  { label: 'Material', view: 'racket', parts: ['racket', 'shoes'] },
];

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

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
  }

  show(tab = TABS[0]) {
    this.tab = tab;
    this.tabs.forEach((b, i) => b.classList.toggle('selected', TABS[i] === tab));
    $('look-parts').replaceChildren(...tab.parts.map((part) => this.#row(part)));
    this.#mark();
    this.onView(tab.view);
  }

  #row(part) {
    const { label, options, colors } = LOOK[part];
    const box = document.createElement('div');
    box.dataset.part = part;
    const title = document.createElement('h2');
    title.textContent = label;
    const row = document.createElement('div');
    row.className = colors ? 'row swatches' : 'row chips';
    row.append(...(colors ?? options).map((option, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (colors) {
        [b.title] = option;
        b.setAttribute('aria-label', option[0]);
        b.style.setProperty('--color', hex(option[1]));
      } else b.textContent = option;
      b.addEventListener('click', () => this.#set({ ...profile.look, [part]: i }));
      return b;
    }));
    box.append(title, row);
    return box;
  }

  #set(look) {
    setLook(look);
    this.#mark();
    this.onChange();
  }

  #mark() {
    for (const box of $('look-parts').children) {
      [...box.lastElementChild.children].forEach((b, i) => {
        const on = profile.look[box.dataset.part] === i;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on);
      });
    }
    // Sin nada en la cabeza no hay color que elegir.
    const hatColor = $('look-parts').querySelector('[data-part="hatColor"]');
    if (hatColor) hatColor.classList.toggle('off', !profile.look.hat);
  }
}
