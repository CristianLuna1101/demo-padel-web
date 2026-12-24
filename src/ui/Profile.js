import { packLook, randomLook, unpackLook } from '../config/look.js';

// Nombre y aspecto de cada persona, guardados en el navegador.
const NAME_MAX = 16;

function read(key) {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

const listeners = [];
export const onProfileChange = (fn) => listeners.push(fn);
const changed = () => listeners.forEach((fn) => fn());

class Person {
  #nameKey;
  #lookKey;

  // inputs: las casillas de la página que son su nombre; todas van a una.
  constructor(nameKey, lookKey, inputs, look) {
    this.#nameKey = nameKey;
    this.#lookKey = lookKey;
    this.name = read(nameKey);
    this.look = read(lookKey) || !look ? unpackLook(read(lookKey)) : look;
    this.inputs = [...document.querySelectorAll(inputs)];
    for (const n of this.inputs) this.#listen(n);
  }

  #listen(n) {
    n.maxLength = NAME_MAX;
    n.value = this.name;
    n.addEventListener('input', () => {
      this.name = [...n.value].slice(0, NAME_MAX).join('').trim();
      for (const other of this.inputs) if (other !== n) other.value = this.name;
      write(this.#nameKey, this.name);
    });
    n.addEventListener('change', changed);
    n.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') n.blur();
    });
  }

  setLook(look) {
    this.look = look;
    write(this.#lookKey, packLook(look));
    changed();
  }
}

export const profile = new Person('padel.nombre', 'padel.aspecto', '.player-name');
// La segunda persona, cuando se juega en el mismo ordenador. Mientras no se elija su aspecto, uno al azar.
export const pair = new Person('padel.pareja.nombre', 'padel.pareja.aspecto', '.mate-name', randomLook());
