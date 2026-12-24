import { FLOORS, PLACES, loadCourt, saveCourt } from '../config/courts.js';
import { cssColor } from '../config/look.js';

// Pantalla «Pista»: dónde se juega y de qué color es el suelo. Se ve al momento en la pista de detrás.
const ART = {
  hall: 'radial-gradient(circle at 50% 0, #fff6e6, #3a4656 45%, #111820)',
  beach: 'linear-gradient(#8fcbf2 36%, #1f9cc0 36% 62%, #ead7ab 62%)',
  roof: 'linear-gradient(#5b4a90, #ee8f80 42%, #fdc37c 66%, #3a3448 66%)',
};
const $ = (id) => document.getElementById(id);

function button(value, onPick, ...children) {
  const b = Object.assign(document.createElement('button'), { type: 'button', value });
  b.append(...children);
  b.addEventListener('click', () => onPick(value));
  return b;
}

const text = (tag, textContent) => Object.assign(document.createElement(tag), { textContent });

export class CourtScreen {
  // onChange({ place, floor }): la pista que hay que enseñar.
  constructor({ onChange }) {
    this.onChange = onChange;
    this.court = loadCourt();
    $('court-places').append(...Object.entries(PLACES).map(([place, { label, about }]) => {
      const words = document.createElement('span');
      words.append(text('b', label), text('small', about));
      const b = button(place, () => this.#choose({ place }), words);
      b.style.setProperty('--art', ART[place]);
      return b;
    }));
    $('court-floors').append(...Object.entries(FLOORS).map(([floor, { label, color }]) => {
      const b = button(floor, () => this.#choose({ floor }));
      b.title = b.ariaLabel = label;
      b.style.setProperty('--color', cssColor(color));
      return b;
    }));
    this.#mark();
  }

  #choose(change) {
    Object.assign(this.court, change);
    saveCourt(this.court);
    this.#mark();
    this.onChange(this.court);
  }

  #mark() {
    const { place, floor } = this.court;
    const color = FLOORS[floor].label.toLowerCase();
    for (const [row, chosen] of [['court-places', place], ['court-floors', floor]]) {
      for (const b of $(row).children) {
        b.classList.toggle('selected', b.value === chosen);
        b.setAttribute('aria-pressed', b.value === chosen);
      }
    }
    $('court-floor').textContent = `Suelo: ${color}`;
    $('court-summary').textContent = `${PLACES[place].label} · ${color}`;
  }
}
