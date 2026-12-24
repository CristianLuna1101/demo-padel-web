import { randomUUID } from 'node:crypto';
import { cleanLook, packLook, randomLook } from '../src/config/look.js';
import { PHRASES, SAY_LIMIT } from '../src/config/phrases.js';
import { validDeuce, validFormat, validRoundPoints } from '../src/game/Scoring.js';
import { Americano } from '../src/game/Americano.js';
import { OnlineMatch, TICK, SEATS } from './OnlineMatch.js';
import { cleanName, shorten } from './names.js';
import { send } from './send.js';

// Salas del modo online: quién ocupa cada puesto, el partido y qué pasa cuando a alguien se le corta la conexión.
const SNAPSHOT_EVERY = 2;
const LOOP_MS = 4;
// Si el servidor se atasca, como mucho recupera este tiempo (s) de golpe.
const MAX_CATCH_UP = TICK * 6;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_IDLE_MS = 30 * 60 * 1000;
// Jugando, si no llegan los controles de alguien en este tiempo es que no está (sin cobertura, móvil bloqueado...).
const AWAY_MS = Number(process.env.AWAY_MS) || 5000;
// Lo que se guarda el sitio de quien pierde la conexión. Si no queda nadie más en la sala de espera se guarda
// más: lo normal es haber salido del juego para mandar el enlace a los amigos.
const KEEP_MS = Number(process.env.KEEP_MS) || 2 * 60 * 1000;
const KEEP_ALONE_MS = KEEP_MS * 5;
// Contra un desconocido se espera menos, y si alguien lleva este tiempo sin tocar nada se acaba la partida.
const KEEP_QUICK_MS = KEEP_MS / 3;
const IDLE_MS = Number(process.env.IDLE_MS) || 45000;
// A partir de aquí, cada sala nueva cierra la más antigua que se haya quedado sin nadie.
const MAX_ROOMS = 500;
// Orden en que se sientan los que entran: primero el equipo contrario al anfitrión, luego su compañero.
const JOIN_ORDER = { '1v1': ['a0', 'p0'], '2v2': ['a0', 'p1', 'a1', 'p0'], americano: ['a0', 'p1', 'a1', 'p0'] };
const MODE_SEATS = { '1v1': ['p0', 'a0'], '2v2': SEATS, americano: SEATS };
// Descanso entre dos rondas de un americano, para ver la clasificación. Si todos dan a «Listo», se empieza antes.
const BREAK_MS = Number(process.env.BREAK_MS) || 15000;

export const rooms = new Map();

function newCode() {
  for (let i = 0; i < 1000; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Sin códigos libres');
}

// Persona de una sala. Si se le corta la conexión recupera su sitio con su clave, que solo conoce su navegador.
class Member {
  constructor(room, ws, look) {
    this.room = room;
    this.key = randomUUID();
    this.name = '';
    this.look = cleanLook(look);
    this.said = [];
    this.ws = null;
    this.away = false;
    this.lostAt = 0;
    this.heardAt = 0;
    this.inputAt = 0;
    this.connect(ws);
  }

  connect(ws) {
    if (this.ws && this.ws !== ws) {
      this.ws.member = null;
      send(this.ws, { t: 'left', title: 'Abierto en otra ventana', msg: 'La partida sigue en la última ventana que has abierto.' });
    }
    this.ws = ws;
    ws.member = this;
    this.heardAt = Date.now();
  }
}

// Sala: hasta 4 personas (2 contra 2 o americano) o 2 (1 contra 1). El anfitrión elige modo, bots, duración y cuándo
// empezar.
export class Room {
  constructor(ws, { deuce, format, level, name, look, quick = false }) {
    this.code = newCode();
    // Partido rápido contra alguien de la cola (ver Queue.js).
    this.quick = quick;
    this.deuce = deuce;
    this.format = format;
    this.level = level;
    this.mode = '1v1';
    this.bots = false;
    this.points = validRoundPoints();
    this.seats = { p0: null, p1: null, a0: null, a1: null };
    this.info = {};
    this.nextName = 1;
    this.match = null;
    // El americano que se está jugando (ver Americano.js) y cuándo empieza la ronda siguiente.
    this.cup = null;
    this.breakEnd = 0;
    this.paused = false;
    this.replay = false;
    this.rematch = new Set();
    this.timer = null;
    this.created = Date.now();
    this.joinedAt = 0;
    this.host = this.#sit('p0', ws, name, look);
    if (rooms.size >= MAX_ROOMS) [...rooms.values()].find((r) => !r.present.length)?.close();
    rooms.set(this.code, this);
    this.sendLobby();
  }

  get members() {
    return SEATS.map((s) => this.seats[s]).filter(Boolean);
  }

  get present() {
    return this.members.filter((m) => !m.away);
  }

  seatOf(member) {
    return SEATS.find((s) => this.seats[s] === member) ?? null;
  }

  get humans() {
    return this.members.length;
  }

  get isOver() {
    return !!this.match?.match.isOver;
  }

  get doubles() {
    return this.mode !== '1v1';
  }

  // Se puede empezar con todos los puestos ocupados, o con al menos 2 personas si se completa con bots.
  get canStart() {
    if (this.match || this.present.length < this.humans) return false;
    return this.humans === MODE_SEATS[this.mode].length || (this.bots && this.doubles && this.humans >= 2);
  }

  get waitText() {
    const lost = this.members.find((m) => m.away);
    if (lost) return `Esperando a que vuelva ${lost.name}`;
    const free = MODE_SEATS[this.mode].length - this.humans;
    if (this.canStart) return free > 0 ? `Listo: ${free === 1 ? 'el hueco libre lo ocupa un bot' : `los ${free} huecos libres los ocupan bots`}` : 'Listos para jugar';
    if (this.doubles && this.bots) return 'Hace falta al menos otra persona';
    return free === 1 ? 'Falta 1 jugador' : `Faltan ${free} jugadores`;
  }

  broadcast(msg) {
    for (const m of this.members) send(m.ws, msg);
  }

  #sendLobbyTo(member) {
    const seats = {};
    for (const s of MODE_SEATS[this.mode]) seats[s] = this.seats[s]?.name ?? null;
    send(member.ws, {
      t: 'lobby', code: this.code, key: member.key, mode: this.mode, bots: this.bots, seats, you: this.seatOf(member),
      deuce: this.deuce, format: this.format, points: this.points,
      off: MODE_SEATS[this.mode].filter((s) => this.seats[s]?.away),
      host: member === this.host, canStart: this.canStart, wait: this.waitText, playing: !!this.match, quick: this.quick,
    });
  }

  sendLobby() {
    for (const m of this.members) this.#sendLobbyTo(m);
  }

  #sendStart(member, back = false) {
    const you = this.seatOf(member);
    this.#sendLobbyTo(member);
    send(member.ws, {
      t: 'start', mode: this.doubles ? '2v2' : '1v1', seats: { ...this.info, [you]: { name: member.name, look: member.look, bot: false } }, you, back,
      cup: this.cup ? { round: this.isOver ? this.cup.results.length : this.cup.round, rounds: this.cup.rounds } : undefined,
    });
  }

  // Clasificación del americano al acabar cada ronda, y con quién toca en la siguiente.
  #sendTable(member) {
    const { cup } = this;
    const me = cup.people.find((p) => p.member === member);
    const { mate, rivals } = cup.pairing(me);
    send(member.ws, {
      t: 'table', over: cup.isOver, round: cup.results.length, rounds: cup.rounds,
      rows: cup.table.map(({ person, rounds, total, place }) => ({ name: person.name, rounds, total, place, me: person === me })),
      next: cup.isOver ? null : { mate: mate.name, rivals: rivals.map((p) => p.name), left: Math.max(0, Math.ceil((this.breakEnd - Date.now()) / 1000)) },
    });
  }

  #endRound() {
    this.cup.finish(this.match.match.score.points);
    this.breakEnd = Date.now() + BREAK_MS;
    for (const m of this.members) this.#sendTable(m);
  }

  #sit(seat, ws, name, look) {
    const member = new Member(this, ws, look);
    this.seats[seat] = member;
    this.setName(member, name);
    return member;
  }

  join(ws, name, look) {
    const seat = JOIN_ORDER[this.mode].find((s) => !this.seats[s]);
    if (!seat) return false;
    this.#sit(seat, ws, name, look);
    this.joinedAt = Date.now();
    this.sendLobby();
    return true;
  }

  // Sin nombre se queda "Jugador N". Si otro de la sala ya lo usa se le añade un número ("Ana 2").
  setName(member, raw) {
    let name = cleanName(raw);
    if (!name || /^bot( \d+)?$/i.test(name)) name = member.name || `Jugador ${this.nextName++}`;
    const taken = (n) => this.members.some((m) => m !== member && m.name.toLowerCase() === n.toLowerCase());
    let unique = name;
    for (let i = 2; taken(unique); i++) unique = shorten(name, String(i));
    member.name = unique;
  }

  rename(member, raw, look) {
    if (this.match) return;
    this.setName(member, raw);
    member.look = cleanLook(look);
    this.sendLobby();
  }

  // Cambiar de equipo: al primer puesto libre del otro equipo.
  switchTeam(member) {
    if (this.match) return;
    const seat = this.seatOf(member);
    const otherTeam = seat[0] === 'p' ? 'a' : 'p';
    const target = MODE_SEATS[this.mode].find((s) => s[0] === otherTeam && !this.seats[s]);
    if (!target) return send(member.ws, { t: 'error', msg: 'El otro equipo está completo' });
    this.seats[seat] = null;
    this.seats[target] = member;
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

  configure(member, msg) {
    if (member !== this.host || this.match) return;
    if (typeof msg.mode === 'string' && Object.hasOwn(MODE_SEATS, msg.mode)) {
      if (msg.mode === '1v1' && this.humans > 2) return send(member.ws, { t: 'error', msg: 'Hay más de 2 personas en la sala' });
      if (msg.mode === '1v1') {
        // Uno en cada equipo (si estaban juntos, uno pasa al otro).
        const [a, b] = this.members;
        this.seats = { p0: a ?? null, p1: null, a0: b ?? null, a1: null };
      }
      this.mode = msg.mode;
    }
    if (typeof msg.bots === 'boolean') this.bots = msg.bots;
    this.deuce = validDeuce(msg.deuce, this.deuce);
    this.format = validFormat(msg.format, this.format);
    this.points = validRoundPoints(msg.points, this.points);
    this.sendLobby();
  }

  // Quién juega en cada puesto: las personas de la sala y, en los huecos, bots.
  #lineUp() {
    const seats = MODE_SEATS[this.mode];
    const free = seats.filter((s) => !this.seats[s]).length;
    let bots = 0;
    return Object.fromEntries(seats.map((s) => {
      const member = this.seats[s];
      if (member) return [s, { member, name: member.name, look: member.look }];
      return [s, { member: null, name: free > 1 ? `Bot ${++bots}` : 'Bot', look: packLook({ ...randomLook(), shirtColor: 0 }) }];
    }));
  }

  // En un americano, la primera ronda es con los equipos de la sala y en las demás cambia cada uno de sitio.
  #nextRound() {
    if (!this.cup || this.cup.isOver) this.cup = new Americano(Object.values(this.#lineUp()));
    const { seats } = this.cup;
    for (const s of SEATS) this.seats[s] = seats[s].member;
    return seats;
  }

  start() {
    this.stop();
    const people = this.mode === 'americano' ? this.#nextRound() : this.#lineUp();
    const kinds = {};
    this.info = {};
    for (const [s, { member, name, look }] of Object.entries(people)) {
      const bot = !member || member.away;
      kinds[s] = bot ? 'bot' : 'human';
      this.info[s] = { name: member ? this.#shownName(member) : name, look, bot };
    }
    this.breakEnd = 0;
    this.match = new OnlineMatch({ deuce: this.deuce, format: this.format, points: this.cup ? this.points : undefined, seats: kinds, level: this.level });
    this.rematch = new Set();
    this.paused = false;
    for (const m of this.members) {
      m.inputAt = Date.now();
      this.#sendStart(m);
    }
    let last = performance.now();
    let acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      acc = this.paused ? 0 : acc + (now - last) / 1000;
      last = now;
      if (acc > MAX_CATCH_UP) {
        this.match.addTime(acc - MAX_CATCH_UP);
        acc = MAX_CATCH_UP;
      }
      try {
        while (acc >= TICK) {
          acc -= TICK;
          this.step();
        }
      } catch (e) {
        // Un fallo en esta partida no puede acabar con las demás.
        console.error(`Sala ${this.code}:`, e);
        this.close('Ha habido un problema y la partida se ha cerrado.');
      }
    }, LOOP_MS);
  }

  // Un paso del partido: lo que se ve va a todos y, si acaba una ronda de un americano, la clasificación.
  step() {
    this.match.step();
    if (this.match.tick % SNAPSHOT_EVERY === 0) this.broadcast(this.match.snapshot());
    if (this.cup && this.isOver && !this.breakEnd) this.#endRound();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  // Mientras juega un bot en su sitio, se ve en su nombre.
  #shownName(member) {
    return member.away ? `${member.name} (bot)` : member.name;
  }

  #notice(seat, msg) {
    this.broadcast({ t: 'notice', msg, seat, ...this.info[seat] });
  }

  input(member, msg) {
    if (!this.match) return;
    member.inputAt = Date.now();
    if (member.away) this.#returned(member);
    if (!this.paused) this.match.pushInput(this.seatOf(member), msg);
  }

  serve(member, power) {
    if (!this.paused) this.match?.serve(this.seatOf(member), power);
  }

  // Mensaje rápido para todos los de la partida, también para quien lo manda.
  say(member, n) {
    if (!this.match || !Number.isInteger(n) || !PHRASES[n]) return;
    const now = Date.now();
    const said = member.said.filter((at) => now - at < SAY_LIMIT.WINDOW * 1000);
    if (said.length >= SAY_LIMIT.COUNT || now - said.at(-1) < SAY_LIMIT.EVERY * 1000) return;
    member.said = [...said, now];
    this.broadcast({ t: 'say', seat: this.seatOf(member), n });
  }

  requestRematch(member) {
    if (!this.isOver) return;
    this.rematch.add(member);
    if (this.#tryRematch()) return;
    this.broadcast({ t: 'rematch', ready: this.rematch.size, total: this.mode === '1v1' ? this.humans : this.present.length, by: member.name });
  }

  // La revancha empieza cuando la piden todos los que siguen ahí (en 1 contra 1, los dos).
  #tryRematch() {
    const here = this.present;
    if (!this.isOver || !here.length || (this.mode === '1v1' && here.length < 2) || !here.every((m) => this.rematch.has(m))) return false;
    this.start();
    return true;
  }

  // ¿Puede volver esta persona con una conexión nueva? Si su sitio lo sigue usando otra ventana abierta, no.
  canReturn(member, samePage) {
    return samePage || !member.ws || Date.now() - member.heardAt > AWAY_MS;
  }

  // Vuelve con una conexión nueva. Si se está jugando hay que mandarle la partida entera, y cuenta como presente
  // cuando llegan sus controles: un móvil bloqueado puede conectarse sin que nadie lo esté mirando.
  comeBack(member, ws) {
    member.connect(ws);
    if (!this.match) return this.#returned(member);
    this.match.resetInput(this.seatOf(member));
    this.#sendStart(member, true);
    send(ws, this.match.snapshot());
    if (this.cup && this.isOver) this.#sendTable(member);
  }

  // Se le ha cortado la conexión.
  lost(member) {
    member.ws = null;
    this.#gone(member);
  }

  // Deja de estar, pero se le guarda el sitio: en 1 contra 1 se le espera y en 2 contra 2 juega un bot por él.
  #gone(member) {
    if (member.away) return;
    member.away = true;
    member.lostAt = Date.now();
    if (!this.match) return this.sendLobby();
    if (this.doubles) {
      const seat = this.seatOf(member);
      this.match.replaceWithBot(seat);
      this.info[seat] = { name: this.#shownName(member), look: member.look, bot: true };
      this.#notice(seat, `${member.name} se ha desconectado${this.isOver ? '' : ': juega un bot hasta que vuelva'}`);
    }
    this.#updatePause();
    this.#tryRematch();
  }

  // Vuelve a estar.
  #returned(member) {
    const wasPaused = this.paused;
    member.away = false;
    if (!this.match) return this.sendLobby();
    const seat = this.seatOf(member);
    const { doubles } = this;
    if (doubles) {
      this.match.replaceWithHuman(seat);
      this.info[seat] = { name: member.name, look: member.look, bot: false };
    }
    this.#updatePause();
    if (this.#tryRematch()) return;
    if (doubles) {
      this.#notice(seat, `${member.name} ha vuelto`);
      send(member.ws, { t: 'resume', msg: 'Has vuelto a la partida' });
    } else if (wasPaused && !this.paused) {
      const text = this.replay ? ': se repite el punto' : '';
      for (const m of this.members) send(m.ws, { t: 'resume', msg: (m === member ? 'Has vuelto' : `${member.name} ha vuelto`) + text });
    }
  }

  // En 1 contra 1 no se juega si falta uno: se le espera y se repite el punto. En 2 contra 2, solo si no queda nadie.
  #updatePause() {
    const single = this.mode === '1v1';
    const lost = this.members.filter((m) => m.away);
    const stop = !this.isOver && (single ? lost.length > 0 : lost.length === this.humans);
    if (stop && !this.paused && single) {
      this.replay = this.match.replayPoint();
      this.broadcast(this.match.snapshot());
    }
    this.paused = stop;
    if (!stop || !single) return;
    const left = Math.max(0, Math.ceil((lost[0].lostAt + this.keepMs - Date.now()) / 1000));
    for (const m of this.present) send(m.ws, { t: 'wait', name: lost[0].name, left });
  }

  // Cada segundo: quién ha dejado de responder y a quién se le acaba el tiempo para volver.
  check() {
    const now = Date.now();
    if (this.match) {
      for (const m of this.members) if (!m.away && now - m.inputAt > AWAY_MS) this.#gone(m);
      if (this.quick && !this.paused && !this.isOver) {
        const idle = this.members.find((m) => this.match.idleTime(this.seatOf(m)) * 1000 > IDLE_MS);
        if (idle) return this.leave(idle, true);
      }
      // Tras el descanso, la ronda siguiente.
      if (this.breakEnd && now > this.breakEnd && !this.cup.isOver && this.present.length) this.start();
    } else if (now - this.created > ROOM_IDLE_MS) {
      return this.close('La sala se ha cerrado porque llevaba mucho tiempo sin empezar.');
    }
    for (const m of this.members) if (m.away && now > this.#keepUntil(m)) this.leave(m, true);
  }

  get keepMs() {
    return this.quick ? KEEP_QUICK_MS : KEEP_MS;
  }

  #keepUntil(member) {
    const alone = !this.present.length;
    if (!this.match) return alone ? member.lostAt + KEEP_ALONE_MS : Math.max(member.lostAt, this.joinedAt) + KEEP_MS;
    return this.mode === '1v1' || alone ? member.lostAt + this.keepMs : Infinity;
  }

  // Alguien sale de la sala, o se le acaba el tiempo para volver. En 1 contra 1 termina la partida; en dobles
  // se queda un bot en su sitio. Si era el anfitrión, la sala pasa a otro.
  leave(member, expired = false) {
    const seat = this.seatOf(member);
    if (!seat) return;
    if (member.ws) {
      member.ws.member = null;
      if (expired) send(member.ws, { t: 'left', msg: 'Has estado fuera demasiado tiempo.' });
    }
    this.seats[seat] = null;
    this.rematch.delete(member);
    if (!this.humans || (this.match && this.mode === '1v1')) {
      const win = this.quick && !this.isOver ? ' ¡Has ganado!' : '';
      return this.close(`${member.name} ${expired ? 'no ha vuelto a' : 'ha abandonado'} la partida.${win}`);
    }
    const newHost = member === this.host;
    if (newHost) this.host = this.present[0] ?? this.members[0];
    if (this.match) {
      if (!member.away) this.match.replaceWithBot(seat);
      this.bots = true;
      this.info[seat] = { name: `${member.name} (bot)`, look: member.look, bot: true };
      const person = this.cup?.people.find((p) => p.member === member);
      if (person) Object.assign(person, { member: null, name: this.info[seat].name });
      this.#notice(seat, `${member.name} se ha ido: le sustituye un bot`);
      this.#updatePause();
      if (this.#tryRematch()) return;
    } else {
      this.#compact();
    }
    this.sendLobby();
    if (newHost && !this.match) send(this.host.ws, { t: 'info', msg: `${member.name} se ha ido. Ahora la sala es tuya.` });
  }

  close(msg) {
    this.stop();
    rooms.delete(this.code);
    for (const m of this.members) {
      if (!m.ws) continue;
      m.ws.member = null;
      send(m.ws, { t: 'left', msg });
    }
  }
}
