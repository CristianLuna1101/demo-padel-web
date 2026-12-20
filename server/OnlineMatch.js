import { createBallState, stepBall } from '../src/physics/PhysicsEngine.js';
import { Player } from '../src/entities/Player.js';
import { MirroredPlayer } from '../src/entities/MirroredPlayer.js';
import { MatchManager } from '../src/game/MatchManager.js';

// Partido online 1 contra 1 que corre en el servidor: lleva la física y las reglas.
// 'player' es quien crea la sala (campo Z > 0) y 'ai' quien se une (campo Z < 0, ve la pista girada).
export const TICK = 1 / 60;
export const SIDES = ['player', 'ai'];
const HIT_TYPES = new Set(['flat', 'lob', 'drop', 'contrapared']);
const AIM = { X: 4.8, Z_MIN: -9.8, Z_MAX: -0.5 };
const MAX_MSG_DT = 0.05;
// Tiempo de movimiento que se acepta por adelantado (los mensajes llegan a ráfagas).
const TIME_BANK_MAX = 0.3;
const CHARGE_TOLERANCE = 0.2;
const QUEUE_MAX = 240;
const QUEUE_CATCH_UP = 20;

const clamp = (v, min, max) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : 0));
const round = (v) => Math.round(v * 1000) / 1000;
const emptyInput = () => ({ moveX: 0, moveZ: 0, aimX: 0, aimZ: -6, hitType: 'flat', isCharging: false, releaseHit: false, blockHit: false, externalMove: true });

function scoreTag(match) {
  const sc = match.score;
  if (match.isOver) return 'Final';
  if (sc.tiebreak) return 'Tie-break';
  if (sc.isGoldenPoint) return 'Punto de oro';
  return `Set ${sc.sets.length + 1}${sc.goldenPoint ? '' : ' · Ventaja'}`;
}

export class OnlineMatch {
  constructor({ goldenPoint = true } = {}) {
    this.ball = createBallState();
    const host = new Player();
    host.human = true;
    this.players = { player: host, ai: new MirroredPlayer() };
    this.teams = { player: [host], ai: [this.players.ai] };
    this.inputs = { player: emptyInput(), ai: emptyInput() };
    this.queues = { player: [], ai: [] };
    this.bank = { player: TIME_BANK_MAX, ai: TIME_BANK_MAX };
    this.ack = { player: 0, ai: 0 };
    this.releases = { player: null, ai: null };
    this.serves = { player: null, ai: null };
    this.match = new MatchManager({ goldenPoint, online: true });
    this.match.prepareServe(this.ball, this.teams);
    this.tick = 0;
    this.events = [];
  }

  // Mensaje de controles de un jugador, en su propio sistema (siempre se ve en Z > 0).
  pushInput(side, msg) {
    const q = this.queues[side];
    if (q.length < QUEUE_MAX) q.push(msg);
  }

  // Saque: los dos son personas, así que cada uno saca con su clic cuando le toca.
  serve(side, aim) {
    const a = { x: clamp(aim?.x, -AIM.X, AIM.X), z: clamp(aim?.z, AIM.Z_MIN, AIM.Z_MAX) };
    this.serves[side] = side === 'ai' ? { x: -a.x, z: -a.z } : a;
  }

  #applyServe(side) {
    const aim = this.serves[side];
    this.serves[side] = null;
    const m = this.match;
    if (!aim || !m.isServing || !m.humanServes || m.server !== side) return;
    if (m.state === 'SERVE_WAIT') m.startServe(this.ball);
    else if (m.serveReady) m.serveHit(this.ball, this.teams, aim);
    else m.queueServe(aim);
  }

  #drainInputs(side, serving) {
    const p = this.players[side];
    const input = this.inputs[side];
    const q = this.queues[side];
    this.bank[side] = Math.min(TIME_BANK_MAX, this.bank[side] + TICK);
    while (q.length) {
      const msg = q[0];
      const dt = clamp(msg.d, 0, MAX_MSG_DT);
      // Si se acumulan muchos mensajes (servidor lento) se procesan igual para no meter retardo.
      if (dt > this.bank[side] && q.length < QUEUE_CATCH_UP) break;
      q.shift();
      this.bank[side] -= dt;
      input.moveX = clamp(msg.mx, -1, 1);
      input.moveZ = clamp(msg.mz, -1, 1);
      input.aimX = clamp(msg.ax, -AIM.X, AIM.X);
      input.aimZ = clamp(msg.az, AIM.Z_MIN, AIM.Z_MAX);
      input.isCharging = !!msg.ch;
      if (HIT_TYPES.has(msg.ht)) input.hitType = msg.ht;
      if (!serving) p.move(dt, input);
      if (msg.rel && HIT_TYPES.has(msg.ht)) this.releases[side] = { hitType: msg.ht, charge: clamp(msg.cv, 0, 1) };
      if (Number.isInteger(msg.s)) this.ack[side] = msg.s;
    }
  }

  step() {
    const { ball, match, teams } = this;
    for (const side of SIDES) if (this.serves[side]) this.#applyServe(side);
    const serving = match.isServing;
    const serveFlight = match.serveInPlay && ball.bounces === 0;
    const block = { player: serveFlight && match.server === 'ai', ai: serveFlight && match.server === 'player' };
    const hits = { player: false, ai: false };
    for (const side of SIDES) {
      this.#drainInputs(side, serving);
      const p = this.players[side];
      const input = this.inputs[side];
      const rel = this.releases[side];
      this.releases[side] = null;
      if (serving) {
        p.charge = 0;
        continue;
      }
      if (rel) {
        input.releaseHit = true;
        input.hitType = rel.hitType;
        p.charge = Math.min(rel.charge, p.charge + CHARGE_TOLERANCE);
      }
      input.blockHit = block[side];
      const charging = input.isCharging;
      if (rel) input.isCharging = false;
      hits[side] = !(side === 'ai' && hits.player) && p.update(TICK, input, ball);
      input.isCharging = charging;
      input.releaseHit = false;
      if (hits[side]) this.events.push({ side, shot: p.lastShot, miss: p.lastMiss });
    }
    const physEvents = stepBall(ball, TICK);
    match.update(TICK, ball, physEvents, hits.player, hits.ai, teams);
    this.tick++;
  }

  #playerState(side) {
    const p = this.players[side];
    const inp = this.inputs[side];
    const s = side === 'ai' ? -1 : 1;
    return {
      x: round(p.pos.x), z: round(p.pos.z),
      ax: round(inp.aimX * s), az: round(inp.aimZ * s),
      sw: round(p.swingTimer), ch: round(p.charge), sd: p.shotSide, ty: p.shotType,
      ack: this.ack[side],
    };
  }

  snapshot() {
    const { ball: b, match: m } = this;
    const sc = m.score;
    const events = this.events;
    this.events = [];
    return {
      t: 's',
      k: this.tick,
      b: [b.pos.x, b.pos.y, b.pos.z, b.vel.x, b.vel.y, b.vel.z].map(round),
      ba: b.active, bb: b.bounces, bw: b.walls, lw: b.lastWall, br: b.rolling, bs: b.spin, bh: b.lastHitBy,
      p: { player: this.#playerState('player'), ai: this.#playerState('ai') },
      m: {
        st: m.state, tm: round(m.stateTimer), srv: m.server, rdy: m.serveReady, inPlay: m.serveInPlay,
        tag: m.serveTag, ban: m.bannerText, ends: m.endsSwapped, stag: scoreTag(m),
        sets: sc.sets.map((s) => ({ player: s.player, ai: s.ai })), games: { ...m.games },
        pts: { player: m.pointLabel('player'), ai: m.pointLabel('ai') },
        won: { ...sc.setsWon }, win: sc.winner, golden: sc.goldenPoint,
        txt: { player: sc.setsText('player'), ai: sc.setsText('ai') },
      },
      ev: events,
    };
  }
}
