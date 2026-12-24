// Copia del juego en el navegador, para abrirlo sin internet o con tan poca cobertura que no responde.
//
// Con conexión no cambia nada: la página y sus archivos llegan de internet, siempre los últimos. Cuando el juego ha
// terminado de cargar, manda la lista de lo que ha usado (src/ui/Offline.js) y se guarda aquí. Una página se abre
// entera de internet o entera de una copia: nunca se mezclan archivos de dos versiones.
// Si algún día hay que quitarla, basta con publicar un sw.js que haga: self.registration.unregister()
const PREFIX = 'padel-copia-';
const HOME = self.registration.scope;
const PAGES = [HOME, `${HOME}index.html`];
// Marca de que una copia está completa: se pone al final.
const DONE = `${HOME}copia-completa`;
// Con copia, lo que se espera a que internet responda (ms) antes de usarla.
const PATIENCE = 3500;

// Páginas abiertas con una copia: { página: copia }. Si el navegador no dice qué página se abre, va en ANY.
const ANY = '*';
const opened = new Map();
let copyUntil = 0;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.mode === 'navigate') {
    if (PAGES.includes(request.url.split(/[?#]/)[0])) e.respondWith(openPage(e));
    return;
  }
  // Lo que no está en la copia, como el estado del servidor, se pide a internet.
  const copy = opened.get(e.clientId) ?? opened.get(ANY);
  if (copy && request.method === 'GET') e.respondWith(fromCopy(copy, request).then((res) => res ?? fetch(request)));
});

async function openPage({ request, resultingClientId }) {
  const copy = await lastCopy().catch(() => null);
  if (!copy) return fetch(request);
  const page = resultingClientId || ANY;
  const live = Date.now() < copyUntil ? null : await inTime(fetch(request));
  if (live) {
    opened.delete(page);
    return live;
  }
  opened.set(page, copy);
  return fromCopy(copy, HOME);
}

// La respuesta de internet, o null si falla, tarda demasiado o el servidor no está bien.
function inTime(response) {
  return Promise.race([
    response.then((res) => (res.status < 500 ? res : null), () => null),
    new Promise((resolve) => setTimeout(resolve, PATIENCE, null)),
  ]);
}

const fromCopy = (copy, request) => caches.match(request, { cacheName: copy, ignoreVary: true });
// Nombres de las copias, la más nueva primero.
const copies = async () => (await caches.keys()).filter((name) => name.startsWith(PREFIX)).sort().reverse();

// La última copia completa, si la hay.
async function lastCopy() {
  for (const name of await copies()) if (await fromCopy(name, DONE)) return name;
  return null;
}

// Mensajes de la página: guardar una copia de lo que ha cargado, o usar la que hay en la próxima carga porque internet
// ha fallado a medias. Una página abierta con la copia no la cambia: podría juntar archivos viejos y nuevos.
self.addEventListener('message', (e) => {
  const { t, page, files } = e.data;
  const saving = t === 'save' && !opened.has(e.source.id);
  e.waitUntil((saving ? save(page, files) : useCopy(t === 'use')).then((answer) => e.ports[0].postMessage(answer)));
});

async function useCopy(now) {
  if (now) copyUntil = Date.now() + PATIENCE;
  return (await lastCopy()) !== null;
}

// De una en una, por si hay varias pestañas. Devuelve 'first' la primera vez, 'updated', 'same' o null si no ha podido.
let queue = Promise.resolve();
function save(page, files) {
  queue = queue.then(() => newCopy(page, files)).catch(() => null);
  return queue;
}

async function newCopy(page, files) {
  const old = await lastCopy();
  const urls = [HOME, ...new Set(files)];
  // Hasta que no están todos no se toca nada: si falla uno, sigue valiendo la copia de antes.
  const changed = await Promise.all(urls.map((url) => download(old, url, url === HOME ? page : url)));
  if (old && !changed.some(Boolean)) return 'same';
  const name = `${PREFIX}${Date.now()}`;
  const copy = await caches.open(name);
  for (const [i, url] of urls.entries()) await copy.put(url, changed[i] ?? (await fromCopy(old, url)));
  await copy.put(DONE, new Response('ok'));
  const inUse = await copiesInUse();
  for (const other of await copies()) if (other !== name && !inUse.has(other)) await caches.delete(other);
  return old ? 'updated' : 'first';
}

// Copias de las páginas que siguen abiertas: puede que alguna aún esté cargando.
async function copiesInUse() {
  for (const page of [...opened.keys()]) if (!(await self.clients.get(page))) opened.delete(page);
  return new Set(opened.values());
}

// Un archivo entero, o null si es el mismo que ya está guardado. Con force-cache es justo lo que el navegador acaba de
// descargar para la página, sin volver a pedirlo.
async function download(old, url, from) {
  const saved = old && (await fromCopy(old, url));
  // Lo de fuera (three.js) lleva la versión en su dirección: no cambia nunca.
  if (saved && !url.startsWith(HOME)) return null;
  const res = await fetch(from, { cache: 'force-cache' });
  if (!res.ok) throw new Error(from);
  if (saved && stamp(saved) && stamp(saved) === stamp(res)) return null;
  await res.clone().arrayBuffer();
  return res;
}

const stamp = (res) => res.headers.get('etag') ?? res.headers.get('last-modified');
