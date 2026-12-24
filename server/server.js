import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { validDeuce, validFormat } from '../src/game/Scoring.js';
import { keepAwake, visits } from './awake.js';
import { Room, rooms } from './Room.js';
import { answer, checkQueue, find, searching, stopFinding } from './Queue.js';
import { send, LAG_MS } from './send.js';

// Servidor del modo online: salas privadas con código de 4 letras (1 contra 1 o 2 contra 2, con bots
// si faltan personas) y partido autoritativo a 60 Hz.
// También sirve el juego (index.html y src/) para poder probarlo todo en http://localhost:3000.
const PORT = Number(process.env.PORT) || 3000;
const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const HEARTBEAT_MS = 15000;
const ROOM_CHECK_MS = 1000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.efkefc': 'application/octet-stream', '.webmanifest': 'application/manifest+json' };
const LEVELS = new Set(['easy', 'medium', 'hard']);

// Entrar en una sala con su código. Quien trae la clave de un sitio que se quedó libre lo recupera, aunque se
// esté jugando. Con back solo se quiere volver a ese sitio; con same es la misma página, que ha perdido la conexión.
function joinRoom(ws, msg) {
  const code = typeof msg.code === 'string' ? msg.code.toUpperCase().trim() : '';
  const current = ws.member;
  const room = rooms.get(code);
  if (!room) return send(ws, { t: 'error', msg: 'No hay ninguna sala con ese código' });
  if (current?.room === room) return;
  const seat = typeof msg.key === 'string' ? room.members.find((m) => m.key === msg.key) : null;
  if (seat && room.canReturn(seat, msg.same === true)) {
    current?.room.leave(current);
    return room.comeBack(seat, ws);
  }
  if (room.match) return send(ws, { t: 'error', msg: 'Esa sala ya está jugando' });
  if (msg.back === true && msg.same !== true) return send(ws, { t: 'error', msg: 'Ya no tienes sitio en esa sala' });
  current?.room.leave(current);
  if (!room.join(ws, msg.name, msg.look)) send(ws, { t: 'error', msg: 'Esa sala ya está llena' });
}

function handle(ws, msg) {
  const member = ws.member;
  const room = member?.room;
  if (member) member.heardAt = Date.now();
  if (msg.t === 'create' || msg.t === 'join') stopFinding(ws);
  switch (msg.t) {
    case 'ping':
      return send(ws, { t: 'pong', c: msg.c, k: room?.match?.tick ?? 0 });
    case 'create':
      room?.leave(member);
      new Room(ws, {
        // golden lo manda el juego de antes, que solo tenía punto de oro sí o no.
        deuce: validDeuce(msg.deuce, msg.golden === false ? 'advantage' : 'golden'),
        format: validFormat(msg.format),
        level: LEVELS.has(msg.level) ? msg.level : 'medium',
        name: msg.name,
        look: msg.look,
      });
      return;
    case 'join':
      return joinRoom(ws, msg);
    case 'find':
      room?.leave(member);
      return find(ws, msg.name, msg.look);
    case 'answer':
      return answer(ws, msg.yes === true);
    case 'unfind':
      return stopFinding(ws);
    case 'config':
      return room?.configure(member, msg);
    case 'name':
      return room?.rename(member, msg.name, msg.look);
    case 'switch':
      return room?.switchTeam(member);
    case 'start':
      if (room && member === room.host && room.canStart) room.start();
      return;
    case 'in':
      return room?.input(member, msg);
    case 'serve':
      return room?.serve(member, msg.p);
    case 'say':
      return room?.say(member, msg.n);
    case 'rematch':
      return room?.requestRematch(member);
    case 'leave':
      return room?.leave(member);
  }
}

// Huella (ETag) de cada archivo: quien ya lo tiene igual no lo vuelve a descargar. Solo se recalcula si el archivo cambia.
const etags = new Map();
async function etagOf(file) {
  const { mtimeMs, size } = await stat(file);
  const known = etags.get(file);
  if (known?.mtimeMs === mtimeMs && known.size === size) return known.etag;
  const etag = `W/"${createHash('sha1').update(await readFile(file)).digest('base64url').slice(0, 16)}"`;
  etags.set(file, { mtimeMs, size, etag });
  return etag;
}

// El enlace de una sala lleva su código en el título que enseñan WhatsApp y los demás al compartirlo.
const ROOM_CODE = /^[a-z]{4}$/i;
const roomPage = (html, code) => html.replace(/(<meta property="og:title" content=")[^"]*/, `$1Únete a la sala ${code.toUpperCase()} · Pádel 3D`);

async function sendFile(req, res, file, room) {
  const headers = { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' };
  let body;
  if (room) body = roomPage(await readFile(file, 'utf8'), room);
  else {
    headers.ETag = await etagOf(file);
    if (req.headers['if-none-match']?.split(', ').includes(headers.ETag)) {
      res.writeHead(304, headers);
      return res.end();
    }
    body = await readFile(file);
  }
  res.writeHead(200, headers);
  res.end(body);
}

async function serveStatic(req, res) {
  let path;
  let room;
  try {
    const url = new URL(req.url, 'http://x');
    path = decodeURIComponent(url.pathname);
    room = url.searchParams.get('sala') ?? '';
  } catch {
    res.writeHead(400);
    return res.end('Ruta no válida');
  }
  // /health lo usa Render; el juego pregunta a /estado (algunas extensiones bloquean /health).
  if (path === '/health' || path === '/estado') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, searching: searching(), people: wss.clients.size, up: Math.round(process.uptime()), visits }));
  }
  if (path === '/') path = '/index.html';
  const file = normalize(join(ROOT, path));
  const allowed =
    path === '/index.html' ||
    path === '/sw.js' ||
    (path.startsWith('/src/') && file.startsWith(join(ROOT, 'src'))) ||
    (path.startsWith('/assets/') && file.startsWith(join(ROOT, 'assets')));
  if (!allowed) {
    res.writeHead(404);
    return res.end('No encontrado');
  }
  try {
    await sendFile(req, res, file, path === '/index.html' && ROOM_CODE.test(room) ? room : null);
  } catch {
    res.writeHead(404);
    res.end('No encontrado');
  }
}

const server = http.createServer((req, res) => {
  serveStatic(req, res).catch((e) => {
    console.error('Petición web:', e);
    res.destroy();
  });
});
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

// Nada de lo que mande un navegador puede tumbar el servidor: se llevaría por delante todas las partidas.
function guard(what, fn) {
  try {
    fn();
  } catch (e) {
    console.error(`${what}:`, e);
  }
}

// Con LAG_MS, lo que manda cada jugador llega más tarde pero en el mismo orden, también su desconexión.
const receive = (what, fn) => (LAG_MS ? setTimeout(guard, LAG_MS, what, fn) : guard(what, fn));

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg && typeof msg.t === 'string') receive(`Mensaje ${msg.t.slice(0, 20)}`, () => handle(ws, msg));
  });
  // Mensaje demasiado grande o mal formado: la conexión se cierra sola y salta 'close'.
  ws.on('error', () => {});
  ws.on('close', () => receive('Desconexión', () => {
    stopFinding(ws);
    ws.member?.room.lost(ws.member);
  }));
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);
setInterval(() => {
  for (const r of rooms.values()) guard(`Sala ${r.code}`, () => r.check());
  guard('Cola', checkQueue);
}, ROOM_CHECK_MS);
keepAwake(process.env.RENDER_EXTERNAL_URL);

server.listen(PORT, () => console.log(`Servidor de pádel online en http://localhost:${PORT}${LAG_MS ? ` (retardo simulado ${LAG_MS} ms)` : ''}`));
