import { PHRASES, PHRASES_FOR, SAY_LIMIT } from '../config/phrases.js';
import { readStore, writeStore } from '../config/options.js';

// Mensajes rápidos online: con las teclas 1 a 9 o con el botón de arriba a la derecha, que abre la lista. Al acabar el
// partido salen los de despedida. En el menú de pausa se pueden quitar: ni se ven ni se mandan.
const STORAGE_KEY = 'padel.mensajes';
const GOODBYE = ['¡Buena partida!', '¿Otra?', 'Gracias'];
const CLOSE_AFTER = 6000;
const KEYS = /^(?:Digit|Numpad)([1-9])$/;

const $ = (id) => document.getElementById(id);

// Con otro dedo en la palanca, Safari no manda «click»: se responde al tocar. Con el teclado sí llega.
function onPress(button, fn) {
  button.type = 'button';
  button.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fn();
  });
  button.addEventListener('click', (e) => e.detail === 0 && fn());
  return button;
}

export class QuickChat {
  // send(n): manda la frase número n.
  constructor({ send }) {
    this.send = send;
    this.phrases = null;
    this.saidAt = -Infinity;
    this.timer = null;
    this.on = readStore(STORAGE_KEY).off !== true;
    onPress($('chat-btn'), () => this.open($('chat-list').hidden));
    $('over-chat').append(...GOODBYE.map((text) => this.#button(PHRASES.indexOf(text))));
    // Antes que nadie: en una partida online los números no cambian la dificultad de la IA.
    window.addEventListener('keydown', (e) => this.#key(e), { capture: true });
    this.#show();
  }

  // Empieza una partida online ('1v1' o '2v2').
  start(mode) {
    this.phrases = PHRASES_FOR[mode];
    $('chat-list').replaceChildren(...this.phrases.map((n, i) => this.#button(n, i + 1)));
    this.#show();
  }

  stop() {
    this.phrases = null;
    this.#show();
  }

  toggle() {
    this.on = !this.on;
    writeStore(STORAGE_KEY, { off: !this.on });
    this.#show();
  }

  open(on) {
    clearTimeout(this.timer);
    $('chat-list').hidden = !on;
    $('chat-btn').setAttribute('aria-expanded', String(on));
    if (on) this.timer = setTimeout(() => this.open(false), CLOSE_AFTER);
  }

  #show() {
    const on = this.on && !!this.phrases;
    $('chat').hidden = $('over-chat').hidden = !on;
    $('pause-chat').textContent = this.on ? 'Mensajes: sí' : 'Mensajes: no';
    this.open(false);
  }

  #button(n, key) {
    const b = document.createElement('button');
    if (key) b.innerHTML = `<kbd>${key}</kbd>`;
    b.append(PHRASES[n]);
    return onPress(b, () => this.say(n));
  }

  #key(e) {
    const key = KEYS.exec(e.code)?.[1];
    if (!key || !this.phrases || e.target instanceof HTMLInputElement) return;
    e.stopImmediatePropagation();
    if (!e.repeat && this.on) this.say(this.phrases[key - 1]);
  }

  say(n) {
    this.open(false);
    const now = performance.now();
    if (now - this.saidAt < SAY_LIMIT.EVERY * 1000) return;
    this.saidAt = now;
    this.send(n);
  }
}
