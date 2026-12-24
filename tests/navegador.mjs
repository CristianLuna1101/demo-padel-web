// Prueba en un navegador de verdad: el juego carga, se cambia de aspecto y de pista, se practica, se juega contra la IA
// (también dos personas) y un torneo, se maneja con un mando, se entra en una sala online y se abre sin conexión.
// Necesita Chrome y playwright-core, que no forman parte del proyecto:
//   npm install --no-save playwright-core
//   npm run test:navegador
// CHROME: ruta del navegador, si no es la habitual. THREE_DIR: copia local de three.js, para probar sin internet.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { CHROME, THREE_DIR } = process.env;
const CDN = /^https:\/\/cdn\.jsdelivr\.net\/npm\/three@[\d.]+\//;
const errors = [];
const pages = [];
const step = (text) => console.log(`- ${text}`);

const port = await new Promise((resolve) => {
  const probe = net.createServer().listen(0, () => {
    const { port: free } = probe.address();
    probe.close(() => resolve(free));
  });
});
const server = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...process.env, PORT: port } });
server.stderr.on('data', (d) => errors.push(`servidor: ${d}`));
await new Promise((resolve) => server.stdout.once('data', resolve));

const browser = await chromium.launch({
  ...(CHROME ? { executablePath: CHROME } : { channel: 'chrome' }),
  // Sin tarjeta gráfica: WebGL por software.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

// Sin tarjeta gráfica, dibujar dos partidas a la vez es lentísimo: en la parte online solo se comprueba el resto.
const stopDrawing = () => {
  for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) WebGL2RenderingContext.prototype[f] = () => {};
};

// El modo online tiene que hablar con el servidor de esta prueba, nunca con el publicado.
async function openGame(room = '') {
  const context = await browser.newContext({ viewport: { width: 640, height: 400 } });
  if (room) await context.addInitScript(stopDrawing);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  pages.push(page);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.modules = [];
  page.on('request', (r) => r.resourceType() === 'script' && page.modules.push(r.url()));
  page.on('websocket', (ws) => ws.url().includes(`localhost:${port}/`) || errors.push(`se conecta a ${ws.url()}`));
  if (THREE_DIR) await context.route(CDN, async (route) => route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: await readFile(join(THREE_DIR, route.request().url().replace(CDN, ''))) }));
  // copia: en local no se guarda la copia para jugar sin conexión si no se pide.
  await page.goto(`http://localhost:${port}/?copia&server=http://localhost:${port}${room && `&sala=${room}`}`);
  await page.waitForSelector('#boot', { state: 'hidden' });
  return page;
}
const playing = (page) => page.waitForSelector('#hud.playing', { state: 'attached' });
const visible = (page, selector) => page.waitForSelector(selector, { state: 'visible' });
// El marcador y los avisos se ponen al día en el fotograma siguiente: se espera a que digan lo que toca.
const shows = (page, id, text) => page.waitForFunction(([i, t]) => new RegExp(t).test(document.getElementById(i).textContent), [id, text]);
// Un mando de mentira, y pulsar uno de sus botones el tiempo de que el juego lo lea.
const plugPad = (page) => page.evaluate(() => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  navigator.getGamepads = () => [{ index: 0, id: 'Xbox', connected: true, axes: [0, 0, 0, 0], buttons }];
});
const unplugPad = (page) => page.evaluate(() => { navigator.getGamepads = () => []; });
const pressPad = (page, button) => page.evaluate(async (i) => {
  const [{ buttons }] = navigator.getGamepads();
  for (const pressed of [true, false]) {
    buttons[i] = { pressed, value: Number(pressed) };
    for (let frames = 0; frames < 2; frames++) await new Promise(requestAnimationFrame);
  }
}, button);
const pauseAndLeave = async (page) => {
  await page.keyboard.press('Escape');
  await page.click('#pause [data-action="menu"]');
};

try {
  step('El juego carga y el menú sale entero');
  const page = await openGame();
  const listed = await page.$$eval('link[rel="modulepreload"]', (links) => links.map((l) => l.href));
  const unlisted = page.modules.filter((url) => !listed.includes(url) && !url.includes('/effekseer/'));
  assert.deepEqual(unlisted, [], 'módulos que faltan en la lista de precarga: npm run precarga');

  step('Tu jugador');
  await page.click('[data-action="look"]');
  await visible(page, '#look-parts button');
  await page.fill('#look .player-name', 'Ana');
  await page.click('#look-random');
  await page.click('#look [data-action="lookDone"]');
  await shows(page, 'name-summary', '^Ana$');

  step('Pista: jugar en la playa y con el suelo de tierra');
  await page.click('[data-action="court"]');
  assert.equal(await page.locator('#court-places button').count(), 3);
  await page.click('#court-places [value="beach"]');
  await page.click('#court-floors [value="clay"]');
  await shows(page, 'court-floor', '^Suelo: tierra$');
  await page.click('#court [data-action="menu"]');
  await shows(page, 'court-summary', '^Playa · tierra$');

  step('Retos: el premio se prueba, pero todavía no se puede llevar');
  await page.click('[data-action="goals"]');
  assert.equal(await page.locator('#goal-list button').count(), 12);
  await page.click('#goal-list button');
  await visible(page, '#look-parts .selected.locked');
  assert.match(await page.textContent('.lock-note'), /Gana un partido/);
  await page.click('#look [data-action="lookDone"]');
  await visible(page, '#goal-list button');
  await page.click('#goals [data-action="menu"]');

  step('Modo práctica');
  await page.click('[data-action="drills"]');
  assert.equal(await page.locator('#drill-list button').count(), 8);
  await page.click('#drill-list button');
  await playing(page);
  await shows(page, 'practice-name', '^Golpe$');
  await pauseAndLeave(page);

  step('Primeros pasos: se proponen la primera vez, y se pueden saltar');
  await page.click('[data-action="setup"]');
  await page.click('[data-value="short"]');
  await shows(page, 'match-summary', '^A tu nivel .*Corto$');
  await page.click('#setup [data-action="start"]');
  await page.click('#welcome [data-action="lesson"]');
  await playing(page);
  await shows(page, 'lesson', 'Muévete');
  await page.click('#lesson button');

  step('Partido contra la IA: sacar y jugar un punto');
  await playing(page);
  await shows(page, 'banner', '^Tu saque$');
  await shows(page, 'difficulty', '^IA: nivel');
  await page.keyboard.down('Space');
  await page.waitForSelector('#charge.serve.active');
  await page.keyboard.up('Space');
  await shows(page, 'banner', '^$');
  await shows(page, 'banner', 'Punto|Falta|se repite');
  await pauseAndLeave(page);

  step('Dos jugadores en el mismo ordenador: saca cada uno con su lado del teclado');
  await page.evaluate(stopDrawing);
  await page.click('[data-action="duo"]');
  await page.fill('#duo .mate-name', 'Leo');
  assert.equal(await page.locator('#duo-keys tr').count(), 5);
  await page.click('#duo [data-action="duoStart"]');
  await playing(page);
  await shows(page, 'name-player', '^Ana y Leo$');
  await shows(page, 'banner', '^Saca Ana$');
  await page.keyboard.down('Space');
  await visible(page, '.player-tag .charge.serve.active');
  await page.keyboard.up('Space');
  await shows(page, 'banner', 'Punto|Falta|se repite');
  await pauseAndLeave(page);

  step('Con un mando se elige en el menú, se saca y se para el partido');
  await plugPad(page);
  await pressPad(page, 13);
  await visible(page, '#menu .primary.pad-focus');
  // Recién salida una pantalla, el botón espera un momento.
  for (let i = 0; i < 60 && (await page.locator('#menu').isVisible()); i++) await pressPad(page, 0);
  await playing(page);
  await shows(page, 'serve-hint', '^Mantén A ');
  await pressPad(page, 9);
  await visible(page, '#pause');
  await unplugPad(page);
  await page.click('#pause [data-action="menu"]');

  step('Torneo: elegir copa y jugar el primer partido');
  await page.click('[data-action="tournament"]');
  await page.click('#cup-list button');
  await visible(page, '#rival-name');
  assert.equal(await page.locator('#draw .tie').count(), 7);
  await page.click('#cup-play');
  await playing(page);
  await shows(page, 'difficulty', 'Copa del Club');
  await pauseAndLeave(page);
  await shows(page, 'cup-summary', 'cuartos');

  step('Sala online con dos personas, y se mandan un mensaje');
  await page.click('[data-action="online"]');
  await page.click('[data-online="create"]');
  await page.waitForSelector('#room-code', { state: 'visible' });
  const code = (await page.textContent('#room-code')).trim();
  assert.match(code, /^[A-Z]{4}$/);
  const guest = await openGame(code);
  await page.waitForFunction(() => !document.querySelector('[data-online="start"]').disabled);
  await page.click('[data-online="start"]');
  await Promise.all([playing(page), playing(guest)]);
  await shows(guest, 'name-ai', 'Ana');
  await page.keyboard.press('Digit1');
  await visible(guest, '.player-tag .bubble');

  step('Sin conexión: con el servidor apagado, el juego se abre y se juega');
  await pauseAndLeave(page);
  await guest.context().close();
  await page.evaluate(async () => {
    const done = new URL('copia-completa', location.href).href;
    while (!(await caches.match(done))) await new Promise((resolve) => setTimeout(resolve, 300));
  });
  assert.deepEqual(errors, []);
  server.kill();
  await page.reload();
  await page.waitForSelector('#boot', { state: 'hidden' });
  await shows(page, 'court-summary', '^Playa · tierra$');
  await page.click('[data-action="start"]');
  await playing(page);

  // Sin servidor, el navegador avisa de lo que no ha podido pedirle.
  assert.deepEqual(errors.filter((e) => !/Failed to load resource|fetching the script/.test(e)), []);
  console.log('Todo bien');
} catch (e) {
  // Qué se veía en cada página al fallar.
  console.log('Avisos:', errors);
  for (const p of pages) console.log('Pantalla:', await p.evaluate(() => `${document.visibilityState} | ${document.body.innerText.replace(/\s+/g, ' ').trim()}`).catch(String));
  throw e;
} finally {
  await browser.close();
  server.kill();
}
