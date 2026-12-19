import { COURT, PHYSICS } from '../config/constants.js';
import { resetContacts } from '../physics/PhysicsEngine.js';

const POINT_LABELS = ['0', '15', '30', '40'];
const SERVE_Z = 7.4;
const SERVE_X = 2.2;
const RECEIVE_Z = 8.6;
const SERVE_HEIGHT = 1.1;
const SERVE_DROP_VY = -1.5;
const SERVE_HIT_HEIGHT = 0.75;
const SERVE_HIT_DELAY = 0.45;
const SERVE_FLIGHT_TIME = 0.95;
const SERVE_LINE_Z = 6.95;
const SERVE_BOX_X = 4.6;
const SWING_TIME = 0.25;
const AI_SERVE_DELAY = 1.0;
const POINT_OVER_TIME = 1.5;
const NET_CLEARANCE = 0.95 + PHYSICS.BALL_RADIUS;
const NAMES = { player: 'Jugador', ai: 'IA' };

const rand = (min, max) => min + Math.random() * (max - min);
const rival = (who) => (who === 'player' ? 'ai' : 'player');
const fieldSign = (who) => (who === 'player' ? 1 : -1);

function launchVelocity(from, target, t) {
  const g = PHYSICS.GRAVITY;
  const k = 1 + PHYSICS.AIR_DRAG * t * 0.5;
  const vel = {
    x: ((target.x - from.x) / t) * k,
    y: ((target.y - from.y - 0.5 * g * t * t) / t) * k,
    z: ((target.z - from.z) / t) * k,
  };
  const tn = (Math.abs(from.z) * k) / Math.abs(vel.z);
  const yNet = from.y + (vel.y / k) * tn + 0.5 * g * tn * tn;
  return { vel, clearsNet: yNet >= NET_CLEARANCE };
}

export class MatchManager {
  constructor() {
    this.state = 'SERVE_WAIT';
    this.server = 'player';
    this.serveSide = 'right';
    this.points = { player: 0, ai: 0 };
    this.games = { player: 0, ai: 0 };
    this.bannerText = '';
    this.stateTimer = 0;
    this.bounceTimer = -1;
    this.hitReady = false;
    this.serveBoxSign = 0;
    this.serveInPlay = false;
  }

  get isServing() {
    return this.state === 'SERVE_WAIT' || this.state === 'SERVE_BOUNCE';
  }

  get serveReady() {
    return this.state === 'SERVE_BOUNCE' && this.hitReady;
  }

  get isGoldenPoint() {
    return this.points.player === 3 && this.points.ai === 3;
  }

  pointLabel(who) {
    return POINT_LABELS[this.points[who]];
  }

  #serverX(who) {
    const right = this.serveSide === 'right' ? 1 : -1;
    return who === 'player' ? right * SERVE_X : -right * SERVE_X;
  }

  prepareServe(ball, player, ai) {
    const actors = { player, ai };
    const server = actors[this.server];
    const receiver = actors[rival(this.server)];
    const sx = this.#serverX(this.server);
    const s = fieldSign(this.server);

    server.pos.x = sx;
    server.pos.z = s * SERVE_Z;
    receiver.pos.x = -sx;
    receiver.pos.z = -s * RECEIVE_Z;

    ball.active = false;
    resetContacts(ball);
    ball.lastHitBy = null;
    Object.assign(ball.vel, { x: 0, y: 0, z: 0 });
    Object.assign(ball.pos, { x: sx + 0.35 * Math.sign(sx || 1), y: SERVE_HEIGHT, z: s * (SERVE_Z - 0.4) });

    this.state = 'SERVE_WAIT';
    this.stateTimer = 0;
    this.bounceTimer = -1;
    this.hitReady = false;
    this.serveInPlay = false;
    const golden = this.isGoldenPoint ? 'Punto de oro · ' : '';
    this.bannerText = golden + (this.server === 'player' ? 'Tu saque (Clic o Espacio)' : 'Saca la IA');
  }

  startServe(ball) {
    if (this.state !== 'SERVE_WAIT') return false;
    Object.assign(ball.vel, { x: 0, y: SERVE_DROP_VY, z: 0 });
    ball.active = true;
    resetContacts(ball);
    ball.lastHitBy = null;
    this.state = 'SERVE_BOUNCE';
    this.stateTimer = 0;
    this.bounceTimer = -1;
    this.hitReady = false;
    this.bannerText = '';
    return true;
  }

  serveHit(ball, player, ai, aim = null) {
    if (this.state !== 'SERVE_BOUNCE' || ball.bounces < 1) return false;
    const server = this.server === 'player' ? player : ai;
    const s = fieldSign(this.server);
    const boxSign = -Math.sign(server.pos.x || 1);

    const target = aim
      ? {
          x: boxSign * Math.min(SERVE_BOX_X - 0.8, Math.max(0.5, Math.abs(aim.x))),
          y: 0,
          z: -s * Math.min(SERVE_LINE_Z - 0.9, Math.max(2, Math.abs(aim.z))),
        }
      : { x: boxSign * rand(1.2, 3.2), y: 0, z: -s * rand(4.2, 6.2) };

    let t = SERVE_FLIGHT_TIME;
    let shot = launchVelocity(ball.pos, target, t);
    while (!shot.clearsNet && t < 2.5) shot = launchVelocity(ball.pos, target, (t *= 1.1));

    Object.assign(ball.vel, shot.vel);
    resetContacts(ball);
    ball.lastHitBy = this.server;
    server.swingTimer = SWING_TIME;
    if (server === ai) Object.assign(ai.aimPos, { x: target.x, z: target.z });

    this.serveBoxSign = boxSign;
    this.serveInPlay = true;
    this.state = 'RALLY';
    this.stateTimer = 0;
    this.bannerText = '';
    return true;
  }

  update(dt, ball, physEvents, playerHit, aiHit, player, ai) {
    this.stateTimer += dt;

    if (this.state === 'SERVE_WAIT') {
      if (this.server === 'ai' && this.stateTimer >= AI_SERVE_DELAY) this.startServe(ball);
      return;
    }

    if (this.state === 'SERVE_BOUNCE') {
      if (ball.bounces < 1) return;
      this.bounceTimer = this.bounceTimer < 0 ? 0 : this.bounceTimer + dt;
      this.hitReady ||= (ball.pos.y >= SERVE_HIT_HEIGHT && ball.vel.y > 0) || this.bounceTimer >= SERVE_HIT_DELAY;
      if (this.server === 'player' && this.hitReady) this.bannerText = '¡Golpea! (Clic o Espacio)';
      if ((this.server === 'ai' && this.hitReady) || ball.bounces >= 2) this.serveHit(ball, player, ai);
      return;
    }

    if (this.state === 'POINT_OVER') {
      if (this.stateTimer >= POINT_OVER_TIME) this.prepareServe(ball, player, ai);
      return;
    }

    const hitter = ball.lastHitBy;
    if (!hitter) return;
    const other = rival(hitter);
    const wall = physEvents.includes('glass') || physEvents.includes('fence') ? ball.lastWall : null;
    if (playerHit || aiHit) this.serveInPlay = false;

    if (this.serveInPlay) {
      if (wall && wall.bounces === 0) return this.#endPoint(other, 'Saque a la pared');
      if (wall && wall.type === 'fence' && wall.bounces === 1) return this.#endPoint(other, 'Saque a la reja');
      if (physEvents.includes('floor') && ball.bounces === 1) {
        const inBox =
          Math.sign(ball.pos.z) === -fieldSign(hitter) &&
          Math.abs(ball.pos.z) <= SERVE_LINE_Z &&
          ball.pos.x * this.serveBoxSign >= -0.05;
        if (!inBox) return this.#endPoint(other, 'Saque fuera');
      }
      if (!ball.active && ball.bounces === 0) return this.#endPoint(other, 'Saque fuera');
    }

    if (physEvents.includes('net') && Math.sign(ball.vel.z) === fieldSign(hitter)) {
      return this.#endPoint(other, 'Red');
    }
    if (wall && wall.bounces === 0 && wall.side !== fieldSign(hitter)) {
      return this.#endPoint(other, wall.type === 'glass' ? 'Cristal directo' : 'Reja directa');
    }
    if (physEvents.includes('floor')) {
      const landedOn = ball.pos.z > 0 ? 'player' : 'ai';
      if (ball.bounces === 1 && landedOn === hitter) return this.#endPoint(other, 'Bote en campo propio');
      if (ball.bounces >= 2) return this.#endPoint(hitter, 'Doble bote');
    }
    if (!ball.active) {
      if (ball.bounces === 0) return this.#endPoint(other, 'Bola fuera');
      const lateral = Math.abs(ball.pos.x) > COURT.HALF_WIDTH;
      return this.#endPoint(hitter, lateral ? '¡Por 3! Sale por el lateral' : '¡Por 4! Sale por el fondo');
    }
  }

  #endPoint(winner, reason) {
    const loser = rival(winner);
    let text = `${reason} · Punto ${NAMES[winner]}`;

    if (this.points[winner] === 3) {
      this.games[winner]++;
      this.points.player = 0;
      this.points.ai = 0;
      this.server = rival(this.server);
      this.serveSide = 'right';
      text = `${reason} · Juego ${NAMES[winner]}`;
    } else {
      this.points[winner]++;
      this.serveSide = this.serveSide === 'right' ? 'left' : 'right';
    }

    if (this.points[loser] === 3 && this.points[winner] === 3) text += ' · Punto de oro';
    this.bannerText = text;
    this.state = 'POINT_OVER';
    this.stateTimer = 0;
    this.serveInPlay = false;
  }
}
