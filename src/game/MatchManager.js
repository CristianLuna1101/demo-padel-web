import { COURT } from '../config/constants.js';
import { resetContacts, isOutside } from '../physics/PhysicsEngine.js';
import { MatchScore, RoundScore, DEUCE_RULES } from './Scoring.js';
import { MatchStats } from './MatchStats.js';
import { planServe, serveBoxOf, serveTarget, inServeBox } from './Serve.js';

const SERVE_Z = 7.4;
const SERVE_X = 2.2;
const RECEIVE_Z = 8.6;
// Dobles: el compañero del que saca espera en la red y el del que resta, en el fondo de su lado.
const SERVER_MATE_Z = 3.2;
const RECEIVER_MATE_Z = 7.6;
const SERVE_HEIGHT = 1.1;
// Se bota la bola con fuerza para que suba hasta la cintura (~0.95 m) y se golpea en lo alto.
const SERVE_DROP_VY = -3.4;
const SWING_TIME = 0.25;
const AI_SERVE_DELAY = 1.0;
// Saque de quien no elige (se le acaba el tiempo): flojo y al medio del cuadro.
const DEFAULT_SERVE = { power: 0.25, aim: null };
const FAULT_TIME = 1.2;
// Online, segundos para sacar (los 20 del reglamento). Al acabarse, el saque sale solo.
export const SERVE_LIMIT = 20;
const POINT_OVER_TIME = 1.5;
const CHANGE_ENDS_TIME = 1.5;
const NAMES = { player: 'Jugador', ai: 'IA' };
// Online los dos equipos son personas: se nombran por el color de su camiseta.
const ONLINE_NAMES = { player: 'Rojo', ai: 'Azul' };

const rival = (who) => (who === 'player' ? 'ai' : 'player');
const fieldSign = (who) => (who === 'player' ? 1 : -1);
const speedOf = (v) => Math.hypot(v.x, v.y, v.z);

export class MatchManager {
  // teams en cada llamada: { player: [jugador, compañero?], ai: [rival, rival?] }. El jugador es teams.player[0].
  // names: cómo se llama a cada equipo; si los de la IA tienen nombre propio, se dice quién saca.
  // points: en un americano, los puntos de la ronda. duo: los dos del equipo del jugador son personas.
  constructor({ deuce, format, points, online = false, duo = false, names = {} } = {}) {
    this.score = points ? new RoundScore({ total: points }) : new MatchScore({ deuce, format });
    this.stats = new MatchStats();
    this.online = online;
    this.duo = duo;
    this.names = { ...(online ? ONLINE_NAMES : NAMES), ...names };
    this.serveTag = '';
    // Rotación del saque en dobles: cada vez que a un equipo le vuelve a tocar sacar, saca el otro miembro.
    this.serverIndex = { player: 0, ai: 0 };
    this.servedBefore = { player: false, ai: false };
    this.turnServer = null;
    this.humanServes = false;
    this.onNewPoint = null;
    this.state = 'SERVE_WAIT';
    this.endsSwapped = false;
    this.pauseTime = POINT_OVER_TIME;
    this.bannerText = '';
    this.stateTimer = 0;
    // Primer o segundo saque, y la fuerza y puntería elegidas para él.
    this.serveTry = 1;
    this.serve = DEFAULT_SERVE;
    this.serveBoxSign = 0;
    this.serveInPlay = false;
    this.serveTouchedTape = false;
    this.lastHitter = null;
    // Cómo ha acabado el último punto: { winner, kind, type, rally, out }, con out si la bola se ha ido de la pista tras
    // botar (por 3 o por 4). Lo usan el público, las celebraciones y las repeticiones.
    this.lastPoint = null;
  }

  get isServing() {
    return this.state === 'SERVE_WAIT' || this.state === 'SERVE_BOUNCE';
  }

  get server() {
    return this.score.server;
  }

  get serveSide() {
    return this.score.serveSide;
  }

  get games() {
    return this.score.games;
  }

  get isOver() {
    return this.state === 'MATCH_OVER';
  }

  pointLabel(who) {
    return this.score.pointLabel(who);
  }

  #serveTag() {
    const sc = this.score;
    if (sc.tiebreak) return sc.points.player + sc.points.ai === 0 ? 'Tie-break · ' : '';
    if (sc.isDecisive) return `${DEUCE_RULES[sc.deuce].label} · `;
    if (sc.isDeuce) return 'Iguales · ';
    if (sc.advantage) return `Ventaja ${this.names[sc.advantage]} · `;
    if (sc.isLast) return 'Último punto · ';
    return '';
  }

  #serverX(who) {
    const right = this.serveSide === 'right' ? 1 : -1;
    return who === 'player' ? right * SERVE_X : -right * SERVE_X;
  }

  serverOf(teams) {
    const team = teams[this.server];
    return team[this.serverIndex[this.server] % team.length];
  }

  #rotateServer() {
    const team = this.server;
    if (team === this.turnServer) return;
    if (this.servedBefore[team]) this.serverIndex[team] ^= 1;
    this.servedBefore[team] = true;
    this.turnServer = team;
  }

  // again: se repite el saque o toca el segundo, con el mismo jugador.
  prepareServe(ball, teams, again = false) {
    if (!again) this.serveTry = 1;
    this.#rotateServer();
    const server = this.serverOf(teams);
    const sx = this.#serverX(this.server);
    const s = fieldSign(this.server);
    this.humanServes = !!server.human;

    server.pos.x = sx;
    server.pos.z = s * SERVE_Z;
    const serverMate = teams[this.server].find((m) => m !== server);
    if (serverMate) Object.assign(serverMate.pos, { x: -sx, z: s * SERVER_MATE_Z });
    // Resta el del lado en diagonal (cada uno tiene su lado fijo: homeLane).
    const receivers = teams[rival(this.server)];
    const receiver = receivers.find((m) => m.homeLane === -Math.sign(sx)) ?? receivers[0];
    if (receiver) Object.assign(receiver.pos, { x: -sx, z: -s * RECEIVE_Z });
    const receiverMate = receivers.find((m) => m !== receiver);
    if (receiverMate) Object.assign(receiverMate.pos, { x: sx, z: -s * RECEIVER_MATE_Z });

    for (const m of [...teams.player, ...teams.ai]) m.newPoint?.();
    ball.active = false;
    resetContacts(ball);
    ball.lastHitBy = null;
    Object.assign(ball.vel, { x: 0, y: 0, z: 0 });
    Object.assign(ball.pos, { x: sx + 0.35 * Math.sign(sx || 1), y: SERVE_HEIGHT, z: s * (SERVE_Z - 0.4) });

    this.state = 'SERVE_WAIT';
    this.stateTimer = 0;
    this.serveInPlay = false;
    this.stats.rally = 0;
    this.endsSwapped = this.score.endsSwapped;
    this.serveTag = this.#serveTag();
    this.bannerText = this.serveTag + this.#whoServes(server.name);
    this.onNewPoint?.();
  }

  #whoServes(name = this.online ? this.names[this.server] : this.server === 'player' ? 'tu compañero' : 'la IA') {
    const second = this.serveTry === 2;
    if (this.humanServes && !this.online && !this.duo) return second ? 'Tu segundo saque' : 'Tu saque';
    return `${second ? 'Segundo saque de' : 'Saca'} ${name}`;
  }

  // Se anula el punto y se vuelve a sacar (a alguien se le ha cortado la conexión). Devuelve si ya se estaba jugando.
  replayPoint(ball, teams) {
    if (this.state === 'POINT_OVER' || this.state === 'MATCH_OVER') return false;
    const started = this.state !== 'SERVE_WAIT';
    this.prepareServe(ball, teams);
    return started;
  }

  // choice: { power (0-1), aim }. aim se lee al golpear, así que hasta entonces se puede seguir apuntando.
  startServe(ball, choice = null) {
    if (this.state !== 'SERVE_WAIT') return false;
    this.serve = { ...DEFAULT_SERVE, ...choice };
    Object.assign(ball.vel, { x: 0, y: SERVE_DROP_VY, z: 0 });
    ball.active = true;
    resetContacts(ball);
    ball.lastHitBy = null;
    this.state = 'SERVE_BOUNCE';
    this.stateTimer = 0;
    this.bannerText = '';
    return true;
  }

  serveHit(ball, teams) {
    const server = this.serverOf(teams);
    const side = fieldSign(this.server);
    const boxSign = serveBoxOf(server);
    const target = serveTarget(this.serve.aim, boxSign, side);
    Object.assign(ball.vel, planServe(ball.pos, target, this.serve.power));
    resetContacts(ball);
    ball.lastHitBy = this.server;
    server.swingTimer = SWING_TIME;
    if (!this.humanServes) Object.assign(server.aimPos, { x: target.x, z: target.z });

    this.serveBoxSign = boxSign;
    this.serveInPlay = true;
    this.serveTouchedTape = false;
    this.stats.hit(this.server, speedOf(ball.vel));
    this.state = 'RALLY';
    this.stateTimer = 0;
    this.bannerText = '';
  }

  update(dt, ball, physEvents, playerHit, aiHit, teams) {
    this.stateTimer += dt;
    this.stats.time += dt;

    if (this.state === 'SERVE_WAIT') {
      const limit = !this.humanServes ? AI_SERVE_DELAY : this.online ? SERVE_LIMIT : Infinity;
      if (this.stateTimer < limit) return;
      const server = this.serverOf(teams);
      this.startServe(ball, this.humanServes ? null : server.serveChoice(this.serveTry === 2, serveBoxOf(server)));
      return;
    }

    if (this.state === 'SERVE_BOUNCE') {
      if (ball.bounces >= 1 && (ball.vel.y <= 0 || ball.bounces >= 2)) this.serveHit(ball, teams);
      return;
    }

    if (this.state === 'FAULT') {
      if (this.stateTimer >= FAULT_TIME) this.prepareServe(ball, teams, true);
      return;
    }
    if (this.state === 'POINT_OVER') {
      if (this.stateTimer >= this.pauseTime) this.prepareServe(ball, teams);
      return;
    }
    if (this.state === 'MATCH_OVER') return;

    const hitter = ball.lastHitBy;
    if (!hitter) return;
    this.lastHitter = hitter;
    const other = rival(hitter);
    const wall = physEvents.includes('glass') || physEvents.includes('fence') ? ball.lastWall : null;
    const outside = isOutside(ball.pos);
    if (playerHit || aiHit) {
      this.stats.hit(hitter, speedOf(ball.vel));
      this.serveInPlay = false;
      this.bannerText = '';
    }

    if (this.serveInPlay) {
      if (physEvents.includes('tape')) this.serveTouchedTape = true;
      if (physEvents.includes('net')) return this.fault('a la red');
      if (wall && wall.bounces === 0) return this.fault('a la pared');
      if (wall && wall.type === 'fence' && wall.bounces === 1) return this.fault('a la reja');
      if (ball.bounces === 0 && (physEvents.includes('exit') || !ball.active)) return this.fault('fuera');
      if (physEvents.includes('floor') && ball.bounces === 1) {
        if (outside || !inServeBox(ball.pos, this.serveBoxSign, fieldSign(hitter))) return this.fault('fuera');
        if (this.serveTouchedTape) return this.#serveAgain('Toca la red y entra: se repite el saque');
      }
    }

    if (physEvents.includes('exit') && ball.bounces === 0) return this.endPoint(other, 'Bola fuera');

    if (physEvents.includes('net') && Math.sign(ball.vel.z) === fieldSign(hitter)) {
      return this.endPoint(other, 'Red');
    }
    if (wall && wall.bounces === 0 && wall.side !== fieldSign(hitter)) {
      return this.endPoint(other, wall.type === 'glass' ? 'Cristal directo' : 'Reja directa');
    }
    if (physEvents.includes('floor') && outside) {
      // Bote fuera de la pista: si es el primero, la bola iba fuera; si ya botó dentro, nadie la devolvió a tiempo.
      if (ball.bounces === 1) return this.endPoint(other, 'Bola fuera');
      return this.endPoint(hitter, '¡Por 3! Bota fuera de la pista');
    }
    if (physEvents.includes('floor')) {
      const landedOn = ball.pos.z > 0 ? 'player' : 'ai';
      if (ball.bounces === 1 && landedOn === hitter) return this.endPoint(other, 'Bote en campo propio');
      if (ball.bounces >= 2) return this.endPoint(hitter, 'Doble bote');
    }
    if (physEvents.includes('exit')) {
      const chase = this.duo ? ' Salid por la puerta a por ella' : ' Sal por la puerta a por ella';
      this.bannerText = `¡Sale de la pista!${other === 'player' && !this.online ? chase : ''}`;
    }
    if (!ball.active) {
      if (ball.bounces === 0) return this.endPoint(other, 'Bola fuera');
      const lateral = Math.abs(ball.pos.x) > COURT.HALF_WIDTH;
      return this.endPoint(hitter, lateral ? '¡Por 3! Nadie la alcanza' : '¡Por 4! Sale por el fondo');
    }
  }

  #matchFor(winner) {
    if (this.online) return `Partido para ${this.names[winner]}`;
    if (winner === 'player') return this.duo ? '¡Partido para vosotros!' : '¡Partido para ti!';
    return `Partido para ${this.names.ai === NAMES.ai ? 'la IA' : this.names.ai}`;
  }

  // Saque fallado: con el primero toca el segundo; con el segundo se pierde el punto.
  fault(reason) {
    if (this.serveTry === 2) return this.endPoint(rival(this.server), `Doble falta, ${reason}`, 'double');
    this.serveTry = 2;
    this.#serveAgain(`Falta: ${reason}`);
  }

  #serveAgain(text) {
    this.bannerText = text;
    this.state = 'FAULT';
    this.stateTimer = 0;
    this.serveInPlay = false;
  }

  endPoint(winner, reason, kind = winner === this.lastHitter ? 'winner' : 'error') {
    if (this.serveInPlay && kind === 'winner') {
      kind = 'ace';
      reason = '¡Saque directo!';
    }
    const res = this.score.pointWon(winner);
    this.stats.point(winner, kind);
    this.lastPoint = { winner, kind, type: res.type, rally: this.stats.rally, out: reason.startsWith('¡Por') };
    const labels = {
      point: `Punto ${this.names[winner]}`,
      game: `Juego ${this.names[winner]}`,
      set: `Set ${this.names[winner]}`,
      match: this.score instanceof RoundScore ? 'Fin de la ronda' : this.#matchFor(winner),
    };
    let text = `${reason} · ${labels[res.type]}`;
    if (res.decisive) text += ` (${DEUCE_RULES[this.score.deuce].label})`;
    if (res.changeEnds) text += ' · Cambio de lado';

    this.bannerText = text;
    this.state = res.type === 'match' ? 'MATCH_OVER' : 'POINT_OVER';
    this.pauseTime = POINT_OVER_TIME + (res.changeEnds ? CHANGE_ENDS_TIME : 0);
    this.stateTimer = 0;
    this.serveInPlay = false;
  }
}
