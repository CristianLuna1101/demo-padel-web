import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { OnlineMatch, TICK, SEATS } from './OnlineMatch.js';

// Servidor del modo online: salas privadas con código de 4 letras (1 contra 1 o 2 contra 2, con bots
// si faltan personas) y partido autoritativo a 60 Hz.
// También sirve el juego (index.html y src/) para poder probarlo todo en http://localhost:3000.
const PORT = Number(process.env.PORT) || 3000;
// Retardo artificial (ms, cada sentido) para probar cómo se juega con mala conexión.
const LAG_MS = Number(process.env.LAG_MS) || 0;
const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const SNAPSHOT_EVERY = 2;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_IDLE_MS = 30 * 60 * 1000;
const HEARTBEAT_MS = 15000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.efkefc': 'application/octet-stream', '.webmanifest': 'application/manifest+json' };

export const rooms = new Map();
const LEVELS = new Set(['easy', 'medium', 'hard']);
// Orden en que se sientan los que entran: primero el equipo contrario al anfitrión, luego su compañero.
const JOIN_ORDER = { '1v1': ['a0'], '2v2': ['a0', 'p1', 'a1'] };
const MODE_SEATS = { '1v1': ['p0', 'a0'], '2v2': SEATS };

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

// Nombre elegido por el jugador: sin caracteres de control, espacios simples y como mucho NAME_MAX letras.
const NAME_MAX = 16;
function cleanName(v) {
  if (typeof v !== 'string') return '';
  return [...v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim()]
    .slice(0, NAME_MAX).join('').trim();
}

// Sala: hasta 4 personas (2 contra 2) o 2 (1 contra 1). El anfitrión elige modo, bots y cuándo empezar.
class Room {
  constructor(code, host, { golden, level, name }) {
    this.code = code;
    this.golden = golden;
    this.level = level;
    this.mode = '1v1';
    this.bots = false;
    this.host = host;
    this.seats = { p0: host, p1: null, a0: null, a1: null };
    this.names = new Map();
    this.nextName = 1;
    this.setName(host, name);
    this.match = null;
    this.rematch = new Set();
    this.timer = null;
    this.created = Date.now();
  }

  get clients() {
    return SEATS.map((s) => this.seats[s]).filter(Boolean);
  }

  seatOf(ws) {
    return SEATS.find((s) => this.seats[s] === ws) ?? null;
  }

  get humans() {
    return this.clients.length;
  }

  // Se puede empezar con todos los puestos ocupados, o con al menos 2 personas si se completa con bots.
  get canStart() {
    const needed = MODE_SEATS[this.mode].length;
    return !this.match && (this.humans === needed || (this.bots && this.mode === '2v2' && this.humans >= 2));
  }

  get waitText() {
    const free = MODE_SEATS[this.mode].length - this.humans;
    if (this.canStart) return free > 0 ? `Listo: ${free === 1 ? 'el hueco libre lo ocupa un bot' : `los ${free} huecos libres los ocupan bots`}` : 'Listos para jugar';
    if (this.mode === '2v2' && this.bots) return 'Hace falta al menos otra persona';
    return free === 1 ? 'Falta 1 jugador' : `Faltan ${free} jugadores`;
  }

  broadcast(msg) {
    for (const ws of this.clients) send(ws, msg);
  }

  sendLobby() {
    const seats = {};
    for (const s of MODE_SEATS[this.mode]) seats[s] = this.seats[s] ? this.names.get(this.seats[s]) : null;
    for (const ws of this.clients) {
      send(ws, {
        t: 'lobby', code: this.code, mode: this.mode, bots: this.bots, seats, you: this.seatOf(ws),
        host: ws === this.host, canStart: this.canStart, wait: this.waitText, playing: !!this.match,
      });
    }
  }

  join(ws, name) {
    const seat = JOIN_ORDER[this.mode].find((s) => !this.seats[s]);
    if (!seat) return false;
    this.seats[seat] = ws;
    this.setName(ws, name);
    ws.room = this;
    return true;
  }

  // Sin nombre se queda "Jugador N". Si otro de la sala ya lo usa se le añade un número ("Ana 2").
  setName(ws, raw) {
    let name = cleanName(raw);
    if (!name || /^bot( \d+)?$/i.test(name)) name = this.names.get(ws) ?? `Jugador ${this.nextName++}`;
    const taken = (n) => [...this.names].some(([w, other]) => w !== ws && other.toLowerCase() === n.toLowerCase());
    let unique = name;
    for (let i = 2; taken(unique); i++) unique = `${[...name].slice(0, NAME_MAX - 1 - String(i).length).join('')} ${i}`;
    this.names.set(ws, unique);
  }

  rename(ws, raw) {
    if (this.match || !this.seatOf(ws)) return;
    this.setName(ws, raw);
    this.sendLobby();
  }

  // Cambiar de equipo: al primer puesto libre del otro equipo.
  switchTeam(ws) {
    const seat = this.seatOf(ws);
    if (!seat || this.match) return;
    const otherTeam = seat[0] === 'p' ? 'a' : 'p';
    const target = MODE_SEATS[this.mode].find((s) => s[0] === otherTeam && !this.seats[s]);
    if (!target) return send(ws, { t: 'error', msg: 'El otro equipo está completo' });
    this.seats[seat] = null;
    this.seats[target] = ws;
    this.#compact();
    this.sendLobby();
  }

  // En cada equipo, el puesto 0 se ocupa antes que el 1 (es quien saca primero y juega a la derecha).
  #compact() {
    for (const t of ['p', 'a']) {
      if (!this.seats[`${t}0`] && this.seats[`${t}1`]) {
        this.seats[`${t}0`] = this.seats[`${t}1`];
        this.seats[`${t}1`] = null;
      }
    }
  }

  configure(ws, msg) {
    if (ws !== this.host || this.match) return;
    if (msg.mode === '1v1' || msg.mode === '2v2') {
      if (msg.mode === '1v1' && this.humans > 2) return send(ws, { t: 'error', msg: 'Hay más de 2 personas en la sala' });
      if (msg.mode === '1v1') {
        // Uno en cada equipo (si estaban juntos, uno pasa al otro).
        const [a, b] = this.clients;
        this.seats = { p0: a ?? null, p1: null, a0: b ?? null, a1: null };
      }
      this.mode = msg.mode;
    }
    if (typeof msg.bots === 'boolean') this.bots = msg.bots;
    this.sendLobby();
  }

  start() {
    this.stop();
    const seats = {};
    for (const s of MODE_SEATS[this.mode]) seats[s] = this.seats[s] ? 'human' : 'bot';
    this.match = new OnlineMatch({ goldenPoint: this.golden, seats, level: this.level });
    this.rematch = new Set();
    const info = {};
    let bots = 0;
    const free = MODE_SEATS[this.mode].filter((s) => !this.seats[s]).length;
    for (const s of MODE_SEATS[this.mode]) info[s] = { name: this.seats[s] ? this.names.get(this.seats[s]) : free > 1 ? `Bot ${++bots}` : 'Bot', bot: !this.seats[s] };
    for (const ws of this.clients) send(ws, { t: 'start', golden: this.golden, mode: this.mode, seats: info, you: this.seatOf(ws) });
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

  requestRematch(ws) {
    if (!this.match?.match.isOver) return;
    this.rematch.add(ws);
    if (this.clients.every((c) => this.rematch.has(c))) return this.start();
    this.broadcast({ t: 'rematch', ready: this.rematch.size, total: this.humans, by: this.names.get(ws) });
  }

  // Alguien se va. Si es el anfitrión, o en 1 contra 1, se cierra la sala. En dobles le sustituye un bot.
  leave(ws) {
    const seat = this.seatOf(ws);
    if (!seat) return;
    ws.room = null;
    if (ws === this.host || (this.match && this.mode === '1v1') || this.humans <= 1) return this.close(ws);
    this.seats[seat] = null;
    this.rematch.delete(ws);
    const name = this.names.get(ws);
    this.names.delete(ws);
    if (this.match) {
      this.match.replaceWithBot(seat);
      this.bots = true;
      this.broadcast({ t: 'notice', msg: `${name} se ha ido: le sustituye un bot`, seat });
      if (this.match.match.isOver && this.clients.every((c) => this.rematch.has(c))) this.start();
    } else {
      this.#compact();
    }
    this.sendLobby();
  }

  close(leaver) {
    this.stop();
    rooms.delete(this.code);
    const hostLeft = leaver === this.host;
    for (const ws of this.clients) {
      ws.room = null;
      if (ws !== leaver) send(ws, { t: 'left', msg: hostLeft ? `${this.names.get(leaver)} (anfitrión) ha cerrado la sala.` : `${this.names.get(leaver) ?? 'Tu rival'} ha abandonado la partida.` });
    }
  }
}

function handle(ws, msg) {
  const room = ws.room;
  const seat = room?.seatOf(ws);
  switch (msg.t) {
    case 'ping':
      return send(ws, { t: 'pong', c: msg.c, k: room?.match?.tick ?? 0 });
    case 'create': {
      room?.leave(ws);
      const code = newCode();
      const r = new Room(code, ws, { golden: msg.golden !== false, level: LEVELS.has(msg.level) ? msg.level : 'medium', name: msg.name });
      rooms.set(code, r);
      ws.room = r;
      return r.sendLobby();
    }
    case 'join': {
      const code = String(msg.code ?? '').toUpperCase().trim();
      const r = rooms.get(code);
      if (!r) return send(ws, { t: 'error', msg: 'No hay ninguna sala con ese código' });
      if (r === room) return;
      if (r.match) return send(ws, { t: 'error', msg: 'Esa sala ya está jugando' });
      room?.leave(ws);
      if (!r.join(ws, msg.name)) return send(ws, { t: 'error', msg: 'Esa sala ya está llena' });
      return r.sendLobby();
    }
    case 'config':
      return room?.configure(ws, msg);
    case 'name':
      return room?.rename(ws, msg.name);
    case 'switch':
      return room?.switchTeam(ws);
    case 'start':
      if (room && ws === room.host && room.canStart) room.start();
      return;
    case 'in':
      return seat && room.match?.pushInput(seat, msg);
    case 'serve':
      return seat && room.match?.serve(seat, msg.aim);
    case 'rematch':
      return room?.requestRematch(ws);
    case 'leave':
      return room?.leave(ws);
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  // /health lo usa Render; el juego pregunta a /estado (algunas extensiones bloquean /health).
  if (url.pathname === '/health' || url.pathname === '/estado') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  let path;
  try {
    path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  } catch {
    // Una ruta con % mal formado tumbaba el servidor entero.
    res.writeHead(400);
    return res.end('Ruta no válida');
  }
  const file = normalize(join(ROOT, path));
  const allowed =
    path === '/index.html' ||
    (path.startsWith('/src/') && file.startsWith(join(ROOT, 'src'))) ||
    (path.startsWith('/assets/') && file.startsWith(join(ROOT, 'assets')));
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
  ws.on('close', () => ws.room?.leave(ws));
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
  for (const r of rooms.values()) if (!r.match && now - r.created > ROOM_IDLE_MS) r.close(null);
}, HEARTBEAT_MS);

server.listen(PORT, () => console.log(`Servidor de pádel online en http://localhost:${PORT}${LAG_MS ? ` (retardo simulado ${LAG_MS} ms)` : ''}`));
