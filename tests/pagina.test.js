import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentBlock, gameModules, preloadBlock } from '../tools/precarga/precarga.mjs';

// La página y el código tienen que encajar: un cambio en uno sin el otro rompería el juego al abrirlo.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const filesIn = (dir) => readdirSync(join(ROOT, dir), { recursive: true }).map((f) => join(dir, f).replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));
const html = read('index.html');
const src = Object.fromEntries(filesIn('src').map((f) => [f, read(f)]));
const code = Object.values(src).join('\n');
const all = (text, re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))];

test('cada elemento que busca el código existe en la página', () => {
  const ids = new Set(all(`${html}\n${code}`, /\bid="([\w-]+)"/g).concat(all(code, /\.id = '([\w-]+)'/g)));
  const used = all(code, /getElementById\('([\w-]+)'\)|\$\('([\w-]+)'\)/g).concat(all(code, /\$\('([\w-]+)'\)/g)).filter(Boolean);
  assert.ok(used.length > 50);
  assert.deepEqual(used.filter((id) => !ids.has(id)), []);
});

test('no hay identificadores repetidos', () => {
  const ids = [...html.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test('cada botón hace algo', () => {
  const handled = all(`${src['src/main.js'].match(/ACTIONS = \{([\s\S]*?)\n\};/)[1]}\n${src['src/start.js'].match(/EARLY = \{(.*?)\}/)[1]}`, /(\w+)(?=:|,\n|: )/g);
  for (const action of all(html, /data-action="(\w+)"/g)) assert.ok(handled.includes(action), `data-action="${action}"`);
  const lobby = src['src/net/OnlineLobby.js'];
  for (const action of all(html, /data-online="([\w-]+)"/g)) assert.ok(lobby.includes(`a === '${action}'`), `data-online="${action}"`);
});

test('la lista de módulos para descargar a la vez está al día', () => {
  assert.equal(currentBlock(), preloadBlock(), 'Ejecuta: npm run precarga');
  const { local } = gameModules();
  const server = filesIn('server').map(read).join('\n');
  const unused = Object.keys(src).filter((f) => !local.includes(f) && !server.includes(f));
  assert.deepEqual(unused, [], 'archivos de src/ que no usa nadie');
});

test('las reglas y la física no dependen de los gráficos ni de la página', () => {
  for (const [file, text] of Object.entries(src)) {
    if (!/^src\/(game|physics|entities)\//.test(file)) continue;
    assert.doesNotMatch(text, /from 'three|document\.|window\.|localStorage/, file);
  }
});

test('existen los archivos que enlaza la página y se pide el mismo modelo que usa el juego', () => {
  for (const url of all(html, /(?:href|src)="(?!https?:|#)([^"]+)"/g)) assert.ok(existsSync(join(ROOT, url.split('?')[0])), url);
  const [preloaded] = all(html, /(jugador\.glb[^"]*)"/g);
  assert.ok(src['src/scene/PlayerMesh.js'].includes(preloaded), preloaded);
});

test('la imagen para compartir el enlace es válida', () => {
  const [url] = all(html, /og:image" content="([^"]+)"/g);
  assert.match(url, /^https:\/\/.+\/assets\/compartir\.jpg$/);
  const file = join(ROOT, 'assets/compartir.jpg');
  const jpg = readFileSync(file);
  assert.ok(statSync(file).size < 300 * 1024, 'WhatsApp no enseña imágenes grandes');
  // Medidas de un JPEG: marcador SOF0 o SOF2, y detrás alto y ancho.
  let at = 2;
  while (![0xc0, 0xc2].includes(jpg[at + 1])) at += 2 + jpg.readUInt16BE(at + 2);
  assert.deepEqual([jpg.readUInt16BE(at + 7), jpg.readUInt16BE(at + 5)], [1200, 630]);
});
