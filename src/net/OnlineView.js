import { stepBall } from '../physics/PhysicsEngine.js';
import { Player } from '../entities/Player.js';

// Lo que ve cada jugador online, siempre en su propio sistema: él en Z > 0 y el rival en Z < 0
// (el invitado ve la pista girada 180°). Aquí se compensa el retardo:
// - tu jugador se mueve al momento (predicción) y se corrige con lo que confirma el servidor;
// - en tu campo la bola se adelanta con la física local hasta el instante en que tus controles llegarán
//   al servidor; junto al rival va sin adelantar, para que su golpe no la haga saltar atrás.
//   Entre medias el adelanto cambia poco a poco y los saltos al corregirla se suavizan;
// - los demás (compañero y rivales) se interpolan entre las últimas posiciones recibidas.
// Puestos: p0/p1 equipo Rojo ('player' en el servidor), a0/a1 equipo Azul ('ai').
const TICK_RATE = 60;
const BALL_SMOOTH = 0.07;
const BALL_SNAP = 3;
const ME_SMOOTH = 0.08;
const ME_SNAP = 1;
const RIVAL_DELAY_TICKS = 3;
// Desde aquí (Z en tu sistema) hacia tu campo la bola va adelantada del todo.
const FULL_LEAD_Z = 0.5;
const MAX_LEAD = 0.5;
const STEP = 1 / 60;
const SERVING = new Set(['SERVE_WAIT', 'SERVE_BOUNCE']);

const decay = (dt, tau) => Math.exp(-dt / tau);
const seatTeam = (seat) => (seat[0] === 'p' ? 'player' : 'ai');

export class OnlineView {
  // seats: { p0: { name, bot }, a0: ..., p1?: ..., a1?: ... } tal como llega en el mensaje de inicio.
  constructor(seat, seats) {
    this.seat = seat;
    this.side = seatTeam(seat);
    this.s = this.side === 'player' ? 1 : -1;
    this.info = seats;
    this.others = Object.keys(seats)
      .filter((k) => k !== seat)
      .map((k) => ({
        seat: k,
        rel: seatTeam(k) === this.side ? 'mate' : 'rival',
        buffer: [],
        pos: { x: 0, y: 0, z: seatTeam(k) === this.side ? 7.5 : -7.5 },
        aim: { x: 0, z: 0 }, swing: 0, charge: 0, side: 'forehand', type: 'flat',
      }));
    this.ball = { pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.0335, bounces: 0, walls: 0, lastWall: null, rolling: false, spin: null, lastHitBy: null, active: false, predict: true };
    this.ballOffset = { x: 0, y: 0, z: 0 };
    this.ballDisplay = { x: 0, y: 1, z: 0 };
    this.meOffset = { x: 0, z: 0 };
    this.meDisplay = { x: 0, y: 0, z: 7.5 };
    this.ghost = new Player();
    this.history = [];
    this.me = null;
    this.match = null;
    this.events = [];
    this.impacts = [];
    this.tickOffset = null;
    this.latestTick = 0;
    this.hasSnapshot = false;
  }

  team(t) {
    if (t == null) return null;
    return t === this.side ? 'player' : 'ai';
  }

  rel(seat) {
    if (seat === this.seat) return 'me';
    return seatTeam(seat) === this.side ? 'mate' : 'rival';
  }

  isBot(seat) {
    return !!this.info[seat]?.bot;
  }

  #pair(obj) {
    const rival = this.side === 'player' ? 'ai' : 'player';
    return { player: obj[this.side], ai: obj[rival] };
  }

  get serving() {
    return !this.match || SERVING.has(this.match.st);
  }

  // Cada fotograma: el movimiento que se ha aplicado ya en local (para repetirlo al corregir).
  recordMove(seq, dt, input, applied) {
    this.history.push({ seq, dt, moveX: applied ? input.moveX : 0, moveZ: applied ? input.moveZ : 0, isCharging: input.isCharging });
    if (this.history.length > 400) this.history.shift();
  }

  onSnapshot(snap, now, rtt, player) {
    const s = this.s;
    const m = snap.m;
    this.latestTick = snap.k;
    const cand = snap.k - (now / 1000) * TICK_RATE;
    if (this.tickOffset === null || Math.abs(cand - this.tickOffset) > 30) this.tickOffset = cand;
    else this.tickOffset += (cand - this.tickOffset) * 0.05;

    this.match = {
      st: m.st, tm: m.tm, try: m.try, inPlay: m.inPlay, tag: m.tag, ban: m.ban, ends: m.ends, stag: m.stag,
      srv: this.team(m.srv), srvSeat: m.srvSeat, srvRel: m.srvSeat ? this.rel(m.srvSeat) : null, win: this.team(m.win), deuce: m.deuce, format: m.format,
      sets: m.sets.map((x) => this.#pair(x)), games: this.#pair(m.games), pts: this.#pair(m.pts), won: this.#pair(m.won),
      setsText: m.txt[this.side],
      last: m.last && { ...m.last, winner: this.team(m.last.winner) },
      stats: m.stats && Object.fromEntries(Object.entries(m.stats).map(([k, v]) => [k, typeof v === 'object' ? this.#pair(v) : v])),
    };
    for (const e of snap.ev) this.events.push({ ...e, rel: this.rel(e.seat), bot: this.isBot(e.seat) });
    for (const [kind, x, y, z, speed] of snap.fx ?? []) this.impacts.push({ kind, pos: { x: x * this.s, y, z: z * this.s }, speed });
    for (const [k, p] of Object.entries(snap.p)) if (this.info[k]) this.info[k].bot = p.bot;

    this.#syncBall(snap, rtt, now);
    this.me = snap.p[this.seat];
    this.#reconcile(player);
    for (const o of this.others) {
      const r = snap.p[o.seat];
      if (!r) continue;
      o.buffer.push({ k: snap.k, x: r.x * s, z: r.z * s, ax: r.ax * s, az: r.az * s, sw: r.sw, ch: r.ch, sd: r.sd, ty: r.ty });
      if (o.buffer.length > 30) o.buffer.shift();
    }
    this.hasSnapshot = true;
  }

  #syncBall(snap, rtt, now) {
    const s = this.s;
    const [x, y, z, vx, vy, vz] = snap.b;
    const prev = this.ballDisplay;
    const b = this.ball;
    Object.assign(b.pos, { x: x * s, y, z: z * s });
    Object.assign(b.vel, { x: vx * s, y: vy, z: vz * s });
    b.active = snap.ba;
    b.bounces = snap.bb;
    b.walls = snap.bw;
    b.lastWall = snap.lw && { ...snap.lw, side: snap.lw.side * s };
    b.rolling = snap.br;
    b.spin = snap.bs;
    b.lastHitBy = this.team(snap.bh);
    // Adelanto: lo que tarda la foto en llegar + lo que tardan tus controles en llegar al servidor.
    if (b.active) {
      // Desde el rival más cercano a la red hacia atrás, sin adelanto.
      const rivals = this.others.filter((o) => o.rel === 'rival');
      const rz = Math.min(-1, Math.max(...rivals.map((o) => o.pos.z)));
      const f = Math.min(1, Math.max(0, (b.pos.z - rz) / (FULL_LEAD_Z - rz)));
      let lead = Math.min(MAX_LEAD, rtt + STEP / 2) * f;
      // Sin el ruido aleatorio de la reja: si no, cada foto adelantaría la bola a un sitio distinto.
      b.predict = true;
      while (lead > 1e-4 && b.active) {
        const h = Math.min(STEP, lead);
        stepBall(b, h);
        lead -= h;
      }
      b.predict = false;
    }
    const o = this.ballOffset;
    const ex = prev.x - b.pos.x;
    const ey = prev.y - b.pos.y;
    const ez = prev.z - b.pos.z;
    const far = Math.hypot(ex, ey, ez) > BALL_SNAP || !b.active || !this.hasSnapshot;
    Object.assign(o, far ? { x: 0, y: 0, z: 0 } : { x: ex, y: ey, z: ez });
    this.#updateBallDisplay();
  }

  #updateBallDisplay() {
    const { pos } = this.ball;
    const o = this.ballOffset;
    Object.assign(this.ballDisplay, { x: pos.x + o.x, y: Math.max(pos.y + o.y, this.ball.radius), z: pos.z + o.z });
  }

  #reconcile(player) {
    const me = this.me;
    const s = this.s;
    const server = { x: me.x * s, z: me.z * s };
    this.history = this.history.filter((h) => h.seq > me.ack);
    let target = server;
    if (!this.serving) {
      Object.assign(this.ghost.pos, { x: server.x, y: 0, z: server.z });
      for (const h of this.history) this.ghost.move(h.dt, h);
      target = { x: this.ghost.pos.x, z: this.ghost.pos.z };
    }
    const ex = target.x - player.pos.x;
    const ez = target.z - player.pos.z;
    player.pos.x = target.x;
    player.pos.z = target.z;
    if (Math.hypot(ex, ez) > ME_SNAP) Object.assign(this.meOffset, { x: 0, z: 0 });
    else {
      this.meOffset.x -= ex;
      this.meOffset.z -= ez;
    }
  }

  update(dt, now, player) {
    if (this.ball.active) stepBall(this.ball, dt);
    const kb = decay(dt, BALL_SMOOTH);
    const o = this.ballOffset;
    o.x *= kb;
    o.y *= kb;
    o.z *= kb;
    this.#updateBallDisplay();

    const km = decay(dt, ME_SMOOTH);
    this.meOffset.x *= km;
    this.meOffset.z *= km;
    Object.assign(this.meDisplay, { x: player.pos.x + this.meOffset.x, y: 0, z: player.pos.z + this.meOffset.z });

    for (const o of this.others) this.#interpolate(o, now);
  }

  #interpolate(r, now) {
    const buf = r.buffer;
    if (!buf.length) return;
    const k = Math.min(this.latestTick, (now / 1000) * TICK_RATE + this.tickOffset - RIVAL_DELAY_TICKS);
    let a = buf[0];
    let b = buf[buf.length - 1];
    for (let i = buf.length - 1; i > 0; i--) {
      if (buf[i - 1].k <= k) {
        a = buf[i - 1];
        b = buf[i];
        break;
      }
    }
    const t = b.k > a.k ? Math.min(1, Math.max(0, (k - a.k) / (b.k - a.k))) : 1;
    const lerp = (p, q) => p + (q - p) * t;
    const jump = Math.hypot(b.x - a.x, b.z - a.z) > 2;
    const src = jump ? b : null;
    r.pos.x = src ? b.x : lerp(a.x, b.x);
    r.pos.z = src ? b.z : lerp(a.z, b.z);
    r.aim.x = lerp(a.ax, b.ax);
    r.aim.z = lerp(a.az, b.az);
    r.swing = b.sw > 0 && a.sw > 0 ? lerp(a.sw, b.sw) : b.sw;
    r.charge = b.ch;
    r.side = b.sd;
    r.type = b.ty;
  }

  takeImpacts() {
    const f = this.impacts;
    this.impacts = [];
    return f;
  }

  takeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
