import { readStore, writeStore } from '../config/options.js';
import { levelText } from '../game/Rating.js';
import { pair, profile } from './Profile.js';

// Pantalla «Dos jugadores»: quién juega con cada lado del teclado o con un mando, cómo se llaman y su nivel. También la
// ayuda que se ve durante el partido.
const KEY = 'padel.pareja';
const ROWS = { move: 'Moverse', flat: 'Golpe y saque', lob: 'Globo', drop: 'Dejada', contrapared: 'Contrapared' };
const PADS = [
  '¿Tenéis un mando? Conectadlo y pulsad un botón.',
  'El mando es para quien juega a la derecha.',
  'Un mando para cada uno.',
];

const $ = (id) => document.getElementById(id);

function row(...cells) {
  const tr = document.createElement('tr');
  tr.append(...cells.map((text) => Object.assign(document.createElement('td'), { textContent: text })));
  return tr;
}

export class DuoScreen {
  // onSwap(): se han cambiado de lado.
  constructor({ controls, rating, onSwap }) {
    Object.assign(this, { controls, rating });
    $('duo-swap').addEventListener('click', () => {
      writeStore(KEY, { swapped: !this.swapped });
      this.show();
      onSwap();
    });
  }

  // Quien juega con la izquierda del teclado va a la izquierda en la pista y en la pantalla: tú, si no se ha cambiado.
  // Con el dedo solo puedes jugar tú.
  get swapped() {
    return readStore(KEY).swapped === true && !this.controls.touching();
  }

  // El tuyo y el de tu pareja.
  get names() {
    return [profile.name || 'Jugador 1', pair.name || 'Jugador 2'];
  }

  show() {
    const inputs = ['.player-name', '.mate-name'].map((name) => $('duo').querySelector(name));
    if (this.swapped) inputs.reverse();
    [...$('duo').querySelectorAll('th')].forEach((th, side) => th.append(inputs[side]));
    const keys = [0, 1].map((side) => this.controls.sideNames(side));
    $('duo-keys').replaceChildren(...Object.entries(ROWS).map(([k, label]) => row(label, ...keys.map((names) => names[k]))));
    $('duo-swap').hidden = this.controls.touching();
    $('duo-pads').textContent = PADS[Math.min(2, this.controls.pads.list.length)];
    $('duo-level').textContent = `Vuestro nivel: ${levelText(this.rating.level)} de 7. Cambia con cada punto.`;
  }

  // Los controles de cada uno, en una línea.
  showHelp() {
    const { me, mate } = this.controls;
    const lines = [me, mate].map((pilot, i) => {
      const { move, ...hits } = this.controls.names(pilot);
      const list = Object.entries(hits).map(([k, key]) => `${key}: ${ROWS[k].toLowerCase()}`);
      return Object.assign(document.createElement('div'), { textContent: `${this.names[i]} | ${move}: moverse | ${list.join(' | ')}` });
    });
    $('duo-help').replaceChildren(...lines);
  }
}
