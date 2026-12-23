import { packLook, unpackLook } from '../config/look.js';

// Tu nombre y tu aspecto, guardados en el navegador. Todas las casillas de nombre de la página van a una.
const NAME_KEY = 'padel.nombre';
const LOOK_KEY = 'padel.aspecto';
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

export const profile = { name: read(NAME_KEY), look: unpackLook(read(LOOK_KEY)) };
const listeners = [];
export const onProfileChange = (fn) => listeners.push(fn);
const changed = () => listeners.forEach((fn) => fn());

const nameInputs = [...document.querySelectorAll('.player-name')];
for (const n of nameInputs) {
  n.maxLength = NAME_MAX;
  n.value = profile.name;
  n.addEventListener('input', () => {
    profile.name = [...n.value].slice(0, NAME_MAX).join('').trim();
    for (const other of nameInputs) if (other !== n) other.value = profile.name;
    write(NAME_KEY, profile.name);
  });
  n.addEventListener('change', changed);
  n.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') n.blur();
  });
}

export function setLook(look) {
  profile.look = look;
  write(LOOK_KEY, packLook(look));
  changed();
}
