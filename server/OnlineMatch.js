import { createBallState, stepBall } from '../src/physics/PhysicsEngine.js';
import { Player } from '../src/entities/Player.js';
import { MirroredPlayer } from '../src/entities/MirroredPlayer.js';
import { AIController } from '../src/entities/AIController.js';
import { MirroredAI } from '../src/entities/MirroredAI.js';
import { TeamCoordinator } from '../src/game/TeamCoordinator.js';
import { MatchManager } from '../src/game/MatchManager.js';

// Partido online que corre en el servidor: lleva la física y las reglas.
// Puestos: p0/p1 equipo Rojo ('player', campo Z > 0) y a0/a1 equipo Azul ('ai', campo Z < 0, ve la pista girada).
// Cada puesto es una persona o un bot. En 1 contra 1 solo hay p0 y a0.
export const TICK = 1 / 60;
export const SEATS = ['p0', 'p1', 'a0', 'a1'];
export const seatTeam = (seat) => (seat[0] === 'p' ? 'player' : 'ai');
const HIT_TYPES = new Set(['flat', 'lob', 'drop', 'contrapared']);
const AIM = { X: 8, Z_MIN: -12.5, Z_MAX: -0.5 };
const MAX_MSG_DT = 0.05;
// Tiempo de movimiento que se acepta por adelantado (los mensajes llegan a ráfagas).
const TIME_BANK_MAX = 0.5;
const CHARGE_TOLERANCE = 0.2;
const QUEUE_MAX = 240;
const QUEUE_CATCH_UP = 20;
// Fuerza del saque para un navegador con el juego de antes, que solo manda el momento de sacar.
const DEFAULT_SERVE_POWER = 0.3;
// Lado fijo de cada puesto en dobles (mirando a la red, como en el modo contra la IA).
const HOME_LANE = { p0: 1, p1: -1, a0: -1, a1: 1 };

const clamp = (v, min, max) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : 0));
const round = (v) => Math.round(v * 1000) / 1000;
const midpoint = (list) => ({ x: list.reduce((s, m) => s + m.pos.x, 0) / list.length, y: 0, z: list.reduce((s, m) => s + m.pos.z, 0) / list.length });
const emptyInput = () => ({ moveX: 0, moveZ: 0, aimX: 0, aimZ: -6, hitType: 'flat', isCharging: false, releaseHit: false, blockHit: false, externalMove: true });

function makeHuman(seat) {
  const p = seatTeam(seat) === 'player' ? new Player() : new MirroredPlayer();
  p.human = true;
  return p;
}

function makeBot(seat, level, doubles) {
  return seatTeam(seat) === 'player' ? new MirroredAI(level) : new AIController(level, { doubles });
}

export class OnlineMatch {
  // seats: { p0: 'human' | 'bot', a0: ..., p1?: ..., a1?: ... }. points: en un americano, los de la ronda.
  constructor({ deuce, format, points, seats = { p0: 'human', a0: 'human' }, level = 'medium' } = {}) {
    this.ball = createBallState();
    this.level = level;
    this.seats = SEATS.filter((s) => seats[s]);
    this.doubles = this.seats.length === 4;
    this.members = {};
    this.state = {};
    for (const seat of this.seats) {
      this.members[seat] = seats[seat] === 'bot' ? makeBot(seat, level, this.doubles) : makeHuman(seat);
      this.#resetSeat(seat);
    }
    this.#buildTeams();
    this.match = new MatchManager({ deuce, format, points, online: true });
    this.match.onNewPoint = () => this.coordinators.forEach((c) => c.newPoint());
    this.match.prepareServe(this.ball, this.teams);
    this.tick = 0;
    this.events = [];
    this.fx = [];
    this.serveFx = false;
  }

  #resetSeat(seat) {
    this.state[seat] = { input: emptyInput(), queue: [], bank: TIME_BANK_MAX, ack: 0, release: null, serve: null, busyAt: this.tick ?? 0, aim: null };
    if (this.doubles) this.members[seat].homeLane = HOME_LANE[seat];
  }

  #buildTeams() {
    const team = (t) => this.seats.filter((s) => seatTeam(s) === t).map((s) => this.members[s]);
    this.teams = { player: team('player'), ai: team('ai') };
    this.coordinators = [];
    if (!this.doubles) return;
    for (const [t, side] of [['player', 1], ['ai', -1]]) {
      const list = this.teams[t];
      const bots = list.filter((m) => !m.human);
      if (bots.length) this.coordinators.push(new TeamCoordinator(side, bots, list.find((m) => m.human) ?? null));
    }
  }

  isBot(seat) {
    return !this.members[seat]?.human;
  }

  // Alguien se va o vuelve en mitad del partido: un bot ocupa su sitio, o lo recupera, en la misma posición.
  replaceWithBot(seat) {
    if (!this.isBot(seat)) this.#replace(seat, makeBot(seat, this.level, this.doubles));
  }

  replaceWithHuman(seat) {
    if (this.isBot(seat)) this.#replace(seat, makeHuman(seat));
  }

  #replace(seat, member) {
    const old = this.members[seat];
    Object.assign(member.pos, { x: old.pos.x, z: old.pos.z });
    this.members[seat] = member;
    this.#resetSeat(seat);
    this.#buildTeams();
    for (const c of this.coordinators) c.newPoint();
    if (this.match.isServing && this.match.serverOf(this.teams) === member) {
      this.match.humanServes = !!member.human;
      this.match.stateTimer = 0;
    }
  }

  // Conexión nueva de la misma persona: sus controles empiezan a contar de cero.
  resetInput(seat) {
    this.#resetSeat(seat);
  }

  // Tiempo (s) que lleva una persona sin tocar nada.
  idleTime(seat) {
    return this.isBot(seat) ? 0 : (this.tick - this.state[seat].busyAt) * TICK;
  }

  // Tiempo de verdad que el servidor no ha podido simular (iba lento): se puede recuperar moviéndose.
  addTime(seconds) {
    for (const st of Object.values(this.state)) st.bank = Math.min(TIME_BANK_MAX, st.bank + seconds);
  }

  replayPoint() {
    return this.match.replayPoint(this.ball, this.teams);
  }

  // Mensaje de controles de una persona, en su propio sistema (siempre se ve en Z > 0).
  pushInput(seat, msg) {
    const st = this.state[seat];
    if (st && !this.isBot(seat) && st.queue.length < QUEUE_MAX) st.queue.push(msg);
  }

  serve(seat, power) {
    const st = this.state[seat];
    if (st && !this.isBot(seat)) st.serve = { power: Number.isFinite(power) ? clamp(power, 0, 1) : DEFAULT_SERVE_POWER };
  }

  #applyServe(seat) {
    const st = this.state[seat];
    const { power } = st.serve;
    st.serve = null;
    const m = this.match;
    if (m.state !== 'SERVE_WAIT' || !m.humanServes || m.serverOf(this.teams) !== this.members[seat]) return;
    // Va a donde apunte al golpear: sus controles siguen llegando mientras bota la bola.
    m.startServe(this.ball, { power, aim: { get x() { return st.input.aimX; }, get z() { return st.input.aimZ; } } });
  }

  #drainInputs(seat, serving) {
    const p = this.members[seat];
    const st = this.state[seat];
    const { input, queue: q } = st;
    st.bank = Math.min(TIME_BANK_MAX, st.bank + TICK);
    while (q.length) {
      const msg = q[0];
      const dt = clamp(msg.d, 0, MAX_MSG_DT);
      // Si se acumulan muchos mensajes se atienden igual, para no meter retardo, pero sin regalar movimiento:
      // nadie puede correr más tiempo del que ha pasado.
      if (dt > st.bank && q.length < QUEUE_CATCH_UP) break;
      q.shift();
      const step = Math.min(dt, st.bank);
      st.bank -= step;
      input.moveX = clamp(msg.mx, -1, 1);
      input.moveZ = clamp(msg.mz, -1, 1);
      input.aimX = clamp(msg.ax, -AIM.X, AIM.X);
      input.aimZ = clamp(msg.az, AIM.Z_MIN, AIM.Z_MAX);
      input.isCharging = !!msg.ch;
      if (HIT_TYPES.has(msg.ht)) input.hitType = msg.ht;
      if (!serving) p.move(step, input);
      const aim = `${input.aimX} ${input.aimZ}`;
      if (input.moveX || input.moveZ || input.isCharging || msg.rel || aim !== st.aim) st.busyAt = this.tick;
      st.aim = aim;
      if (msg.rel && HIT_TYPES.has(msg.ht)) st.release = { hitType: msg.ht, charge: clamp(msg.cv, 0, 1) };
      if (Number.isInteger(msg.s)) st.ack = msg.s;
    }
  }

  #humanUpdate(seat, block) {
    const p = this.members[seat];
    const st = this.state[seat];
    const input = st.input;
    const rel = st.release;
    st.release = null;
    if (rel) {
      input.releaseHit = true;
      input.hitType = rel.hitType;
      p.charge = Math.min(rel.charge, p.charge + CHARGE_TOLERANCE);
    }
    input.blockHit = block;
    const charging = input.isCharging;
    if (rel) input.isCharging = false;
    const hit = p.update(TICK, input, this.ball);
    input.isCharging = charging;
    input.releaseHit = false;
    return hit;
  }

  step() {
    const { ball, match, teams } = this;
    for (const seat of this.seats) if (this.state[seat].serve) this.#applyServe(seat);
    const serving = match.isServing;
    const serveFlight = match.serveInPlay && ball.bounces === 0;
    const block = { player: serveFlight && match.server === 'ai', ai: serveFlight && match.server === 'player' };
    const teamHit = { player: false, ai: false };
    for (const seat of this.seats) if (!this.isBot(seat)) this.#drainInputs(seat, serving);
    for (const c of this.coordinators) c.update(ball);
    for (const seat of this.seats) {
      const team = seatTeam(seat);
      const p = this.members[seat];
      if (serving) {
        if (p.human) p.charge = 0;
        continue;
      }
      // Un solo golpe por fotograma; las personas siguen moviendo la animación y la carga.
      const someoneHit = teamHit.player || teamHit.ai;
      let hit = false;
      if (p.human) hit = this.#humanUpdate(seat, block[team] || someoneHit);
      else if (!someoneHit) hit = p.update(TICK, ball, midpoint(teams[team === 'player' ? 'ai' : 'player']), !block[team]);
      if (hit) {
        teamHit[team] = true;
        this.events.push({ seat, shot: p.lastShot, miss: p.human ? p.lastMiss : null, auto: !!p.spent });
      }
    }
    const physEvents = stepBall(ball, TICK);
    match.update(TICK, ball, physEvents, teamHit.player, teamHit.ai, teams);
    // Impactos para los efectos y sonidos de los clientes: botes, paredes, red y el saque.
    const v = ball.vel;
    const impact = (kind) => this.fx.push([kind, round(ball.pos.x), round(ball.pos.y), round(ball.pos.z), round(Math.hypot(v.x, v.y, v.z))]);
    for (const e of physEvents) {
      if (e === 'floor' || e === 'glass' || e === 'fence' || e === 'net') impact(e);
      else if (e === 'tape') impact('net');
    }
    if (match.serveInPlay && !this.serveFx) impact('serve');
    this.serveFx = match.serveInPlay;
    this.tick++;
  }

  #seatState(seat) {
    const p = this.members[seat];
    const s = seatTeam(seat) === 'ai' ? -1 : 1;
    const st = this.state[seat];
    const aim = p.human ? { x: st.input.aimX * s, z: st.input.aimZ * s } : p.aimPos;
    return {
      x: round(p.pos.x), z: round(p.pos.z), ax: round(aim.x), az: round(aim.z),
      sw: round(p.swingTimer), ch: round(p.human ? p.charge : 0), sd: p.shotSide, ty: p.shotType,
      ack: st.ack, bot: !p.human,
    };
  }

  snapshot() {
    const { ball: b, match: m } = this;
    const sc = m.score;
    const events = this.events;
    this.events = [];
    const fx = this.fx;
    this.fx = [];
    const server = m.serverOf(this.teams);
    const p = {};
    for (const seat of this.seats) p[seat] = this.#seatState(seat);
    return {
      t: 's',
      k: this.tick,
      b: [b.pos.x, b.pos.y, b.pos.z, b.vel.x, b.vel.y, b.vel.z].map(round),
      ba: b.active, bb: b.bounces, bw: b.walls, lw: b.lastWall, br: b.rolling, bs: b.spin, bh: b.lastHitBy,
      p,
      m: {
        st: m.state, tm: round(m.stateTimer), srv: m.server, srvSeat: this.seats.find((s) => this.members[s] === server),
        try: m.serveTry, inPlay: m.serveInPlay, tag: m.serveTag, ban: m.bannerText, ends: m.endsSwapped, stag: sc.tag,
        sets: sc.sets.map((s) => ({ player: s.player, ai: s.ai })), games: { ...m.games },
        pts: { player: m.pointLabel('player'), ai: m.pointLabel('ai') },
        won: { ...sc.setsWon }, win: sc.winner, golden: sc.deuce !== 'advantage', deuce: sc.deuce, format: sc.format,
        txt: { player: sc.setsText('player'), ai: sc.setsText('ai') },
        last: m.lastPoint, stats: m.isOver ? m.stats : undefined,
      },
      ev: events,
      fx,
    };
  }
}
