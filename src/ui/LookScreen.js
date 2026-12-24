import { LOOK, cssColor, randomLook } from '../config/look.js';
import { profile, setLook } from './Profile.js';

// Pantalla «Tu jugador»: el aspecto se elige por pestañas y se ve al momento en el jugador de al lado.
// view: qué enseña la cámara mientras tanto (ver Showcase.js).
const TABS = [
  { label: 'Cara', view: 'face', parts: ['skin', 'beard'] },
  { label: 'Pelo', view: 'face', parts: ['hair', 'hairColor'] },
  { label: 'Gorra', view: 'face', parts: ['hat', 'hatColor'] },
  { label: 'Camiseta', view: 'body', parts: ['shirt', 'shirtColor'] },
  { label: 'Pantalón', view: 'body', parts: ['bottom', 'bottomColor'] },
  { label: 'Material', view: 'racket', parts: ['racket', 'shoes'] },
];

// Sin color propio: el del equipo, que puede ser el rojo o el azul.
const TEAM = 'linear-gradient(135deg, #e63946 50%, #2563eb 50%)';

const $ = (id) => document.getElementById(id);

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
