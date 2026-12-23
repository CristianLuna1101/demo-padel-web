// Prueba en un navegador de verdad: el juego carga, se practica, se juega contra la IA y se entra en una sala online.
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
  if (THREE_DIR) await page.route(CDN, async (route) => route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: await readFile(join(THREE_DIR, route.request().url().replace(CDN, ''))) }));
  await page.goto(`http://localhost:${port}/?server=http://localhost:${port}${room && `&sala=${room}`}`);
  await page.waitForSelector('#boot', { state: 'hidden' });
  return page;
}
const playing = (page) => page.waitForSelector('#hud.playing', { state: 'attached' });
// El marcador y los avisos se ponen al día en el fotograma siguiente: se espera a que digan lo que toca.
const shows = (page, id, text) => page.waitForFunction(([i, t]) => new RegExp(t).test(document.getElementById(i).textContent), [id, text]);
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

  step('Modo práctica');
  await page.click('[data-action="drills"]');
  assert.equal(await page.locator('#drill-list button').count(), 8);
  await page.click('#drill-list button');
  await playing(page);
  await shows(page, 'practice-name', '^Golpe$');
  await pauseAndLeave(page);

  step('Partido contra la IA: sacar y jugar un punto');
  await page.click('[data-value="short"]');
  await page.click('[data-action="start"]');
  await playing(page);
  await shows(page, 'banner', '^Tu saque$');
  await page.keyboard.down('Space');
  await page.waitForSelector('#charge.serve.active');
  await page.keyboard.up('Space');
  await shows(page, 'banner', '^$');
  await shows(page, 'banner', 'Punto|Falta|se repite');
  await pauseAndLeave(page);

  step('Sala online con dos personas');
  await page.evaluate(stopDrawing);
  await page.click('[data-action="online"]');
  await page.fill('[data-step="lobby"] .player-name', 'Ana');
  await page.click('[data-online="create"]');
  await page.waitForSelector('#room-code', { state: 'visible' });
  const code = (await page.textContent('#room-code')).trim();
  assert.match(code, /^[A-Z]{4}$/);
  const guest = await openGame(code);
  await page.waitForFunction(() => !document.querySelector('[data-online="start"]').disabled);
  await page.click('[data-online="start"]');
  await Promise.all([playing(page), playing(guest)]);
  await shows(guest, 'name-ai', 'Ana');

  assert.deepEqual(errors, []);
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
