import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

// El servidor de verdad, arrancado en un puerto libre: archivos del juego y una partida por la red.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
let server;
let port;
const errors = [];

const freePort = () => new Promise((resolve) => {
  const probe = net.createServer().listen(0, () => {
    const { port: free } = probe.address();
    probe.close(() => resolve(free));
  });
});
const get = (path, headers) => fetch(`http://localhost:${port}${path}`, { headers });

// Petición escrita a mano: fetch corrige las direcciones raras antes de enviarlas.
const rawStatus = (path) => new Promise((resolve, reject) => {
  const socket = net.connect(port, 'localhost', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
  let data = '';
  socket.on('data', (d) => (data += d)).on('end', () => resolve(Number(data.split(' ')[1]))).on('error', reject);
});

before(async () => {
  port = await freePort();
  server = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...process.env, PORT: port } });
  server.stderr.on('data', (d) => errors.push(String(d)));
  await new Promise((resolve) => server.stdout.once('data', resolve));
});
after(() => server.kill());

test('sirve el juego y responde al estado', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /<title>Pádel 3D<\/title>/);
  assert.equal((await get('/src/main.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  for (const path of ['/health', '/estado']) assert.equal((await (await get(path)).json()).ok, true);
});

test('quien ya tiene un archivo no lo vuelve a descargar', async () => {
  const first = await get('/src/main.js');
  const etag = first.headers.get('etag');
  assert.ok(etag);
  const again = await get('/src/main.js', { 'If-None-Match': `"otra", ${etag}` });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), '');
  assert.equal((await get('/src/main.js', { 'If-None-Match': '"vieja"' })).status, 200);
});

test('solo se ven los archivos del juego', async () => {
  for (const path of ['/package.json', '/server/server.js', '/src/../package.json', '/src/%2e%2e/server/Room.js', '/assets/../../etc/passwd', '/.git/config', '/src/', '/src/nada.js', '/tests/ayuda.js']) {
    assert.equal(await rawStatus(path), 404, path);
  }
});

test('las direcciones mal escritas no tumban el servidor', async () => {
  for (const path of ['/%', '/%E0%A4%A', '//', '/src/%00.js']) assert.ok([400, 404].includes(await rawStatus(path)), path);
  assert.equal((await get('/health')).status, 200);
});

test('el enlace de una sala lleva su código en el título al compartirlo', async () => {
  assert.match(await (await get('/?sala=abcd')).text(), /og:title" content="Únete a la sala ABCD · Pádel 3D"/);
  for (const bad of ['AB', 'ABCDE', '%22%3E%3Cscript%3E', 'AB<D']) {
    assert.match(await (await get(`/?sala=${bad}`)).text(), /og:title" content="Pádel 3D"/, bad);
  }
});

// Persona conectada al servidor. next('start') espera el siguiente mensaje de ese tipo.
class Client {
  constructor() {
    this.waiting = [];
    this.ws = new WebSocket(`ws://localhost:${port}/ws`);
    this.ws.on('message', (data) => {
      const msg = JSON.parse(data);
      this.waiting = this.waiting.filter(([type, ok, resolve]) => msg.t !== type || !ok(msg) || resolve(msg));
    });
    this.open = new Promise((resolve) => this.ws.once('open', resolve));
  }
  send(msg) {
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  next(type, ok = () => true) {
    return new Promise((resolve, reject) => {
      this.waiting.push([type, ok, resolve]);
      setTimeout(() => reject(new Error(`No llega ${type}`)), 5000).unref();
    });
  }
}

test('una partida online de principio a fin por la red: sala, saque, corte y vuelta', async () => {
  const [ana, beto] = [new Client(), new Client()];
  await Promise.all([ana.open, beto.open]);
  let lobby = ana.next('lobby');
  ana.send({ t: 'create', name: 'Ana', format: 'short', deuce: 'star' });
  const { code } = await lobby;
  const wrong = beto.next('error');
  beto.send({ t: 'join', code: '????' });
  assert.match((await wrong).msg, /No hay ninguna sala/);
  lobby = beto.next('lobby');
  beto.send({ t: 'join', code: code.toLowerCase(), name: 'Beto' });
  const room = await lobby;
  assert.deepEqual([room.seats.p0, room.seats.a0, room.format, room.deuce], ['Ana', 'Beto', 'short', 'star']);

  const starts = [ana.next('start'), beto.next('start')];
  ana.send({ t: 'start' });
  await Promise.all(starts);
  const alive = setInterval(() => [ana, beto].forEach((c) => c.ws.readyState === 1 && c.send({ t: 'in', s: 0, d: 0.016, mx: 0, mz: 0, ax: 2, az: -5 })), 50);
  const playing = beto.next('s', (s) => s.m.st === 'RALLY');
  ana.send({ t: 'serve', p: 0.3 });
  assert.equal((await playing).bh, 'player');

  const waiting = ana.next('wait');
  beto.ws.terminate();
  assert.equal((await waiting).name, 'Beto');
  const beto2 = new Client();
  await beto2.open;
  const back = beto2.next('start');
  beto2.send({ t: 'join', code, key: room.key, back: true });
  assert.equal((await back).back, true);
  const resumed = ana.next('resume');
  beto2.send({ t: 'in', s: 1, d: 0.016, mx: 0, mz: 0, ax: 0, az: -6 });
  assert.match((await resumed).msg, /Beto ha vuelto/);
  clearInterval(alive);
  ana.ws.terminate();
  beto2.ws.terminate();
});

test('buscar rival por la red: se encuentran, dicen que sí y empieza el partido', async () => {
  const [ana, beto] = [new Client(), new Client()];
  await Promise.all([ana.open, beto.open]);
  const finding = ana.next('finding');
  ana.send({ t: 'find', name: 'Ana' });
  assert.equal((await finding).waiting, 1);
  assert.equal((await (await get('/estado')).json()).searching, 1);
  const found = [ana.next('found'), beto.next('found')];
  beto.send({ t: 'find', name: 'Beto' });
  assert.deepEqual((await Promise.all(found)).map((m) => m.name), ['Beto', 'Ana']);
  const starts = [ana.next('start'), beto.next('start')];
  for (const c of [ana, beto]) c.send({ t: 'answer', yes: true });
  assert.equal((await Promise.all(starts))[0].mode, '1v1');
  const left = beto.next('left');
  ana.send({ t: 'leave' });
  assert.match((await left).msg, /Ana ha abandonado/);
  const alone = beto.next('finding');
  beto.send({ t: 'find', name: 'Beto' });
  await alone;
  ana.ws.terminate();
  beto.ws.terminate();
});

test('los mensajes sin sentido no afectan a nadie', async () => {
  const client = new Client();
  await client.open;
  for (const msg of ['', '{', 'null', '[]', '{"t":5}', '{"t":"join"}', '{"t":"in"}', '{"t":"serve","p":{}}', '{"t":"config","mode":"x"}', '{"t":"create","format":{},"deuce":[],"name":{}}', '{"t":"start"}', '{"t":"rematch"}', '{"t":"switch"}', '{"t":"answer"}', '{"t":"unfind"}', '{"t":"find","name":{}}', '{"t":"answer","yes":[]}']) client.send(msg);
  const pong = client.next('pong');
  client.send({ t: 'ping', c: 1 });
  assert.equal((await pong).c, 1);
  const closed = new Promise((resolve) => client.ws.once('close', resolve));
  client.send(JSON.stringify({ t: 'name', name: 'x'.repeat(9000) }));
  await closed;
  assert.equal((await get('/health')).status, 200);
  assert.deepEqual(errors, []);
});
