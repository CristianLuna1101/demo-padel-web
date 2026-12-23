import { LEVELS, loadOptions, saveOptions } from '../config/options.js';

// Opciones del menú. No depende de los gráficos, así que responde mientras el resto del juego aún se descarga.
const LEVEL_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'];

export const options = loadOptions();
let onChange = () => {};
export const onOptionChange = (fn) => (onChange = fn);

export function setOption(key, value) {
  options[key] = value;
  saveOptions(options);
  showOption(key);
  onChange(key);
}

// Cada grupo de botones lleva data-option (qué cambia) y cada botón, su data-value.
const optionValue = (b) => (b.parentElement.dataset.option === 'doubles' ? b.dataset.value === 'true' : b.dataset.value);
function showOption(key) {
  for (const b of document.querySelectorAll(`[data-option="${key}"] button`)) b.classList.toggle('selected', optionValue(b) === options[key]);
}

for (const b of document.querySelectorAll('[data-option] button')) b.addEventListener('click', () => setOption(b.parentElement.dataset.option, optionValue(b)));
for (const key of Object.keys(options)) showOption(key);

// 1, 2 y 3 cambian la dificultad, también en mitad de un partido.
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement) return;
  const level = LEVELS[LEVEL_KEYS.indexOf(e.code) % LEVELS.length];
  if (level) setOption('level', level);
});
