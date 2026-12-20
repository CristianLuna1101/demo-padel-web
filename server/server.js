import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { OnlineMatch, TICK, SIDES } from './OnlineMatch.js';

// Servidor del modo online: salas privadas con código de 4 letras y partido autoritativo a 60 Hz.
// También sirve el juego (index.html y src/) para poder probarlo todo en http://localhost:3000.
const PORT = Number(process.env.PORT) || 3000;
// Retardo artificial (ms, cada sentido) para probar cómo se juega con mala conexión.
const LAG_MS = Number(process.env.LAG_MS) || 0;
const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const SNAPSHOT_EVERY = 2;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_IDLE_MS = 30 * 60 * 1000;
const HEARTBEAT_MS = 15000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

export const rooms = new Map();
const other = (side) => (side === 'player' ? 'ai' : 'player');

function newCode() {
  for (let i = 0; i < 1000; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Sin códigos libres');
}

function send(ws, msg) {
  if (!ws || ws.readyState !== ws.OPEN) return;
  const data = JSON.stringify(msg);
  if (LAG_MS) setTimeout(() => ws.readyState === ws.OPEN && ws.send(data), LAG_MS);
  else ws.send(data);
}

class Room {
  constructor(code, golden) {
    this.code = code;
    this.golden = golden;
    this.clients = { player: null, ai: null };
    this.match = null;
    this.rematch = { player: false, ai: false };
    this.timer = null;
    this.created = Date.now();
  }

  broadcast(msg) {
    for (const side of SIDES) send(this.clients[side], msg);
  }

  start() {
    this.stop();
    this.match = new OnlineMatch({ goldenPoint: this.golden });
    this.rematch = { player: false, ai: false };
    this.broadcast({ t: 'start', golden: this.golden });
    let last = performance.now();
    let acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      acc = Math.min(acc + (now - last) / 1000, TICK * 6);
      last = now;
      while (acc >= TICK) {
        acc -= TICK;
        this.match.step();
        if (this.match.tick % SNAPSHOT_EVERY === 0) this.broadcast(this.match.snapshot());
      }
    }, 4);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  close(leaver) {
    this.stop();
    rooms.delete(this.code);
    for (const side of SIDES) {
      const ws = this.clients[side];
      if (!ws) continue;
      ws.room = null;
      if (side !== leaver) send(ws, { t: 'left' });
    }
  }
}

function handle(ws, msg) {
  const room = ws.room;
  switch (msg.t) {
    case 'ping':
      return send(ws, { t: 'pong', c: msg.c, k: room?.match?.tick ?? 0 });
    case 'create': {
      if (room) room.close(ws.side);
      const code = newCode();
      const r = new Room(code, msg.golden !== false);
      r.clients.player = ws;
      rooms.set(code, r);
      ws.room = r;
      ws.side = 'player';
      return send(ws, { t: 'room', code, side: 'player' });
    }
    case 'join': {
      const code = String(msg.code ?? '').toUpperCase().trim();
      const r = rooms.get(code);
      if (!r) return send(ws, { t: 'error', msg: 'No hay ninguna sala con ese código' });
      if (r.clients.ai) return send(ws, { t: 'error', msg: 'Esa sala ya está llena' });
      if (r.clients.player === ws) return send(ws, { t: 'error', msg: 'No puedes unirte a tu propia sala' });
      if (room) room.close(ws.side);
      r.clients.ai = ws;
      ws.room = r;
      ws.side = 'ai';
      send(ws, { t: 'joined', code, side: 'ai' });
      return r.start();
    }
    case 'in':
      return room?.match?.pushInput(ws.side, msg);
    case 'serve':
      return room?.match?.serve(ws.side, msg.aim);
    case 'rematch': {
      if (!room?.match?.match.isOver) return;
      room.rematch[ws.side] = true;
      if (room.rematch[other(ws.side)]) return room.start();
      return send(room.clients[other(ws.side)], { t: 'rematch' });
    }
    case 'leave':
      return room?.close(ws.side);
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  // /health lo usa Render; el juego pregunta a /estado (algunas extensiones bloquean /health).
  if (url.pathname === '/health' || url.pathname === '/estado') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = normalize(join(ROOT, path));
  const allowed = path === '/index.html' || (path.startsWith('/src/') && file.startsWith(join(ROOT, 'src')));
  if (!allowed) {
    res.writeHead(404);
    return res.end('No encontrado');
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('No encontrado');
  }
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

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
    if (!msg || typeof msg.t !== 'string') return;
    if (LAG_MS) setTimeout(() => handle(ws, msg), LAG_MS);
    else handle(ws, msg);
  });
  ws.on('close', () => ws.room?.close(ws.side));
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
  const now = Date.now();
  for (const r of rooms.values()) if (!r.clients.ai && now - r.created > ROOM_IDLE_MS) r.close(null);
}, HEARTBEAT_MS);

server.listen(PORT, () => console.log(`Servidor de pádel online en http://localhost:${PORT}${LAG_MS ? ` (retardo simulado ${LAG_MS} ms)` : ''}`));
