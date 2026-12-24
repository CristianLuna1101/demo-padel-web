// Jugar sin conexión: con el juego ya cargado, el navegador guarda una copia entera (sw.js) y, si otro día no hay
// internet, se abre con ella. Y si el navegador lo permite, el menú ofrece instalarlo como una aplicación.
const CDN = 'https://cdn.jsdelivr.net/';
const BASE = new URL('./', location.href).href;
const NOTE_TIME = 6000;
const PATIENCE = { save: 60000, use: 1500 };
// En local no se guarda nada, para ver siempre los últimos cambios (salvo con ?copia, para probarlo).
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !new URLSearchParams(location.search).has('copia');
const workers = LOCAL ? null : navigator.serviceWorker;

const $ = (id) => document.getElementById(id);

function ask(worker, message, patience) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => resolve(e.data);
    setTimeout(resolve, patience, null);
    worker.postMessage(message, [port2]);
  });
}

// Todo lo que ha usado esta página: el juego, three.js, el modelo, las texturas y los efectos.
function usedFiles() {
  const links = [...document.querySelectorAll('link[rel="modulepreload"], link[rel="icon"], link[rel="manifest"]')].map((l) => l.href);
  const loaded = performance.getEntriesByType('resource').map((r) => r.name);
  return [...new Set([...links, ...loaded])].filter((url) => [`${BASE}src/`, `${BASE}assets/`, CDN].some((from) => url.startsWith(from)));
}

export async function saveCopy() {
  try {
    if (!workers) return;
    await workers.register('sw.js');
    const { active } = await workers.ready;
    const message = { t: 'save', page: location.href.split('#')[0], files: usedFiles() };
    if ((await ask(active, message, PATIENCE.save)) !== 'first') return;
    $('offline-note').hidden = false;
    setTimeout(() => ($('offline-note').hidden = true), NOTE_TIME);
  } catch (e) {
    console.warn('Sin copia para jugar sin conexión:', e.message);
  }
}

// La conexión ha fallado a medio cargar: si hay copia, se abre el juego con ella.
export async function openCopy() {
  const worker = workers?.controller;
  if (!worker || !(await ask(worker, { t: 'use' }, PATIENCE.use))) return false;
  location.reload();
  return true;
}

let install = null;
const installBtn = $('install-btn');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  install = e;
  installBtn.hidden = false;
});
window.addEventListener('appinstalled', () => (installBtn.hidden = true));

export function installApp() {
  installBtn.hidden = true;
  install?.prompt();
}
