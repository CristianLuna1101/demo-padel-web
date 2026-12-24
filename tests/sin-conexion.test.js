// Copia para jugar sin conexión (sw.js), con un navegador y una red simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const HOME = 'https://juego.test/padel/';
const CDN = 'https://cdn.test/three@1/three.js';
const FILES = [`${HOME}src/main.js`, `${HOME}src/otro.js`, CDN];

// Lo que hay «en internet»: site.version va dentro de cada archivo del juego.
function browser() {
  const site = { version: 1, online: true, delay: 0, status: 200, broken: null, asked: [], open: new Set() };
  const stores = new Map();
  const urlOf = (r) => (typeof r === 'string' ? r : r.url);
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (r, { cacheName }) => stores.get(cacheName)?.get(urlOf(r))?.clone(),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      return { put: async (r, res) => void stores.get(name).set(urlOf(r), new Response(await res.arrayBuffer(), res)) };
    },
  };
  // En el mismo sitio puede haber páginas de otros proyectos, con sus propias copias.
  stores.set('otro-proyecto', new Map());
  const fetch = async (r) => {
    const url = urlOf(r);
    site.asked.push(url);
    if (site.delay) await new Promise((resolve) => setTimeout(resolve, site.delay));
    if (!site.online || site.broken === url) throw new TypeError('Failed to fetch');
    return new Response(`${url.split('?')[0]} v${site.version}`, { status: site.status, headers: { etag: `"${site.version}"` } });
  };
  const listeners = {};
  // Los segundos de espera, cien veces más cortos.
  const quick = (fn, ms, ...args) => setTimeout(fn, ms / 100, ...args);
  const self = { registration: { scope: HOME }, clients: { claim() {}, get: async (id) => (site.open.has(id) ? { id } : undefined) }, skipWaiting() {}, addEventListener: (type, fn) => (listeners[type] = fn) };
  vm.runInNewContext(CODE, { self, caches, fetch, Response, URL, setTimeout: quick, Date });

  const dispatch = (type, event) => {
    let answer = null;
    listeners[type]({ ...event, respondWith: (p) => (answer = p), waitUntil: (p) => (answer = p) });
    return answer;
  };
  let pages = 0;
  return {
    site,
    stores,
    // Abre la página: devuelve su texto y cómo pide después cada archivo (null: directamente a internet).
    async load(url = HOME) {
      const id = `p${++pages}`;
      site.open.add(id);
      const res = await dispatch('fetch', { request: { url, mode: 'navigate', method: 'GET' }, resultingClientId: id, clientId: '' });
      const file = async (u, extra) => (await dispatch('fetch', { request: { url: u, mode: 'cors', method: 'GET', ...extra }, clientId: id }))?.text() ?? null;
      return { id, text: await res.text(), file };
    },
    say: (t, files = FILES, id = 'p0') => new Promise((resolve) => dispatch('message', { data: { t, files, page: `${HOME}?sala=ABCD` }, source: { id }, ports: [{ postMessage: resolve }] })),
  };
}
const saved = async () => {
  const b = browser();
  assert.equal(await b.say('save'), 'first');
  return b;
};

test('con internet todo llega de internet, haya copia o no', async () => {
  const b = await saved();
  b.site.version = 2;
  const page = await b.load();
  assert.equal(page.text, `${HOME} v2`);
  assert.equal(await page.file(FILES[0]), null);
});

test('sin internet se abre entero con la copia, también con el enlace de una sala', async () => {
  const b = await saved();
  b.site.online = false;
  for (const url of [HOME, `${HOME}index.html`, `${HOME}?sala=ABCD`]) {
    const page = await b.load(url);
    assert.equal(page.text, `${HOME} v1`, url);
    for (const file of FILES) assert.equal(await page.file(file, { cache: 'reload' }), `${file} v1`);
    await assert.rejects(page.file(`${HOME}estado`), 'lo que no está en la copia se pide a internet');
  }
});

test('la copia también sirve si internet va lentísimo o el servidor falla', async () => {
  const b = await saved();
  b.site.version = 2;
  b.site.delay = 200;
  assert.equal((await b.load()).text, `${HOME} v1`);
  b.site.delay = 0;
  b.site.status = 503;
  assert.equal((await b.load()).text, `${HOME} v1`);
});

test('cada página es entera de una versión, aunque haya dos abiertas', async () => {
  const b = await saved();
  b.site.online = false;
  const old = await b.load();
  b.site.online = true;
  b.site.version = 2;
  const fresh = await b.load();
  assert.equal(fresh.text, `${HOME} v2`);
  assert.equal(await fresh.file(FILES[0]), null);
  assert.equal(await old.file(FILES[0]), `${FILES[0]} v1`);
  assert.equal(await b.say('save', FILES, fresh.id), 'updated');
  assert.equal(await old.file(FILES[1]), `${FILES[1]} v1`, 'sigue con la suya aunque ya haya otra más nueva');
  // La que se abrió con la copia no la cambia, aunque haya vuelto internet.
  b.site.version = 3;
  await b.say('save', FILES, old.id);
  b.site.open.delete(old.id);
  assert.equal(await b.say('save', FILES, fresh.id), 'updated');
  assert.equal(b.stores.size, 2, 'cerrada la página, su copia se borra');
  b.site.online = false;
  assert.equal((await b.load()).text, `${HOME} v3`);
});

test('al cambiar de versión la copia se renueva entera, y si algo falla se queda la de antes', async () => {
  const b = await saved();
  assert.equal(await b.say('save'), 'same');
  b.site.version = 2;
  b.site.broken = FILES[1];
  assert.equal(await b.say('save'), null);
  b.site.online = false;
  assert.equal(await (await b.load()).file(FILES[0]), `${FILES[0]} v1`);
  b.site.open.clear();
  b.site.online = true;
  b.site.broken = null;
  b.site.asked = [];
  assert.equal(await b.say('save', [FILES[0], `${HOME}src/nuevo.js`, CDN]), 'updated');
  assert.ok(!b.site.asked.includes(CDN), 'three.js no se vuelve a descargar');
  assert.deepEqual([...b.stores.keys()].length, 2, 'la copia vieja se borra, y la de otros proyectos no');
  assert.ok(![...b.stores.values()].at(-1).has(FILES[1]), 'lo que ya no se usa no se guarda');
  b.site.online = false;
  const page = await b.load();
  assert.deepEqual([page.text, await page.file(FILES[0])], [`${HOME} v2`, `${FILES[0]} v2`]);
});

test('mientras se cambia una copia por otra, vale la más nueva que esté completa', async () => {
  const b = await saved();
  const [name, files] = [...b.stores].at(-1);
  const later = (extra) => `padel-copia-${Number(name.split('-').at(-1)) + extra}`;
  const newer = new Map([...files].map(([url]) => [url, new Response(`${url} v2`)]));
  b.stores.set(later(5), newer);
  b.stores.set(later(9), new Map([[HOME, new Response('a medias')]]));
  b.site.online = false;
  assert.equal((await b.load()).text, `${HOME} v2`);
});

test('si internet falla a medio cargar, se puede pedir que la próxima vez se use la copia', async () => {
  assert.equal(await browser().say('use'), false, 'sin copia no');
  const b = await saved();
  b.site.version = 2;
  assert.equal(await b.say('use'), true);
  assert.equal((await b.load()).text, `${HOME} v1`);
});

test('las demás páginas del sitio no pasan por la copia', async () => {
  const b = await saved();
  b.site.online = false;
  await assert.rejects(b.load(`${HOME}estado`));
});
