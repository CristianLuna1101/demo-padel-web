import './ui/Menu.js';
import { toggleFullscreen, closeIosTip } from './ui/Fullscreen.js';
import { installApp, openCopy } from './ui/Offline.js';

// Arranque. El menú se ve y responde enseguida; la pista, los jugadores y los gráficos (main.js) se descargan
// mientras tanto. Lo que se pulse antes de tiempo se hace en cuanto todo está listo. Si algo falla, se explica
// y se puede reintentar.
const SLOW_AFTER = 8000;
const STUCK_AFTER = 25000;
const RELOAD_KEY = 'padel.recarga';
const TEXT = {
  loading: 'Cargando el juego…',
  pressed: 'Cargando… Se abre solo en cuanto esté listo.',
  slow: 'La conexión va lenta, pero sigue cargando…',
  stuck: 'Está tardando mucho. Puedes esperar o volver a intentarlo.',
  checking: 'Comprobando la conexión…',
  failed: 'No se ha podido cargar el juego. Comprueba la conexión a internet y vuelve a intentarlo.',
  webgl: 'Este navegador no puede mostrar gráficos 3D. Activa la aceleración por hardware en sus ajustes o prueba con otro navegador.',
  old: 'Este navegador es demasiado antiguo para el juego. Actualízalo o prueba con otro.',
};

const $ = (id) => document.getElementById(id);
const boot = $('boot');
const retryBtn = $('boot-retry');
const say = (text) => ($('boot-text').textContent = text);

// Estos botones no necesitan el juego: funcionan aunque aún se esté descargando.
const EARLY = { fullscreen: toggleFullscreen, iosTipClose: closeIosTip, install: installApp };
const UNTIL_READY = { setup: () => showSetup(true), menu: () => showSetup(false) };
let game = null;
let pressed = null;

function showSetup(on) {
  $('setup').hidden = !on;
  $('menu').hidden = on;
}

function press(button) {
  const action = button.dataset.action;
  if (EARLY[action]) return EARLY[action]();
  if (game) return game.ACTIONS[action]();
  if (UNTIL_READY[action]) return UNTIL_READY[action]();
  pressed?.classList.remove('waiting');
  pressed = button;
  pressed.classList.add('waiting');
  say(TEXT.pressed);
}
for (const b of document.querySelectorAll('[data-action]')) b.addEventListener('click', () => press(b));
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && !game) press(document.querySelector('[data-action="start"]'));
});

const room = new URLSearchParams(location.search).get('sala') ?? '';
if (/^[a-z]{4}$/i.test(room)) say(`Entrando en la sala ${room.toUpperCase()}…`);
const timers = [
  setTimeout(() => say(TEXT.slow), SLOW_AFTER),
  setTimeout(() => {
    say(TEXT.stuck);
    boot.classList.add('can-retry');
  }, STUCK_AFTER),
];

function ready(module) {
  game = module;
  timers.forEach(clearTimeout);
  boot.hidden = true;
  try { sessionStorage.removeItem(RELOAD_KEY); } catch {}
  if (!pressed) return;
  pressed.classList.remove('waiting');
  // Un enlace de sala o volver a una partida mandan sobre lo que se haya pulsado.
  if (!$('menu').hidden || !$('setup').hidden) press(pressed);
}

// Pide todos los archivos otra vez: al publicar una versión, el navegador puede tener guardados algunos de la anterior.
// Si ni la página responde es que no hay conexión, y recargar solo enseñaría el error del navegador.
async function refreshFiles() {
  const urls = [location.href, ...[...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.href)];
  const got = await Promise.allSettled(urls.map((url) => fetch(url, { cache: 'reload' })));
  return got.every((r) => r.status === 'fulfilled' && r.value.ok);
}

function showFailure(text) {
  say(text);
  document.body.classList.add('boot-failed');
}

async function retry() {
  retryBtn.disabled = true;
  say(TEXT.checking);
  if (await refreshFiles()) return location.reload();
  retryBtn.disabled = false;
  showFailure(TEXT.failed);
}
retryBtn.onclick = retry;

// La primera vez se reintenta solo; si no puede recordarlo, no, para no recargar sin parar.
function firstFailure() {
  try {
    if (sessionStorage.getItem(RELOAD_KEY)) return false;
    sessionStorage.setItem(RELOAD_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

async function failed(error) {
  console.error('No se ha podido abrir el juego:', error);
  timers.forEach(clearTimeout);
  if (!HTMLScriptElement.supports?.('importmap')) return showFailure(TEXT.old);
  if (!document.createElement('canvas').getContext('webgl2')) return showFailure(TEXT.webgl);
  if (firstFailure()) {
    if (await refreshFiles()) return location.reload();
    if (await openCopy()) return;
  }
  showFailure(TEXT.failed);
  window.addEventListener('online', retry, { once: true });
}

import('./main.js').then(ready, failed);
