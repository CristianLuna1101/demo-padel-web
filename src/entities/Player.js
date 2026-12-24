import { PLAYER, COURT } from '../config/constants.js';
import { predictTrajectory, resetContacts } from '../physics/PhysicsEngine.js';
import { planShot, planOutsideReturn, planExitShot, planMiss, resolveShotType } from '../game/ShotPlanner.js';
import { constrainMove, doorMagnet, canReachAcross, isHittableBy } from '../game/CourtBounds.js';

const Z_RANGE = [0.6, 9.6];
const REACH = { H: 1.45, Y_MIN: 0.08, Y_MAX: 2.75, SWEET_H: 0.75, SWEET_BAND: 0.3 };
export const CHARGE_TIME = 0.7;
const CHARGE_MOVE_SLOW = 0.8;
const HIT_WINDOW = 0.14;
// Ayuda del nivel Fácil: se llega un poco más lejos, se perdona soltar algo pronto y se falla la mitad.
const ASSIST = { REACH: 0.2, WINDOW: 0.12, RISK: 0.5 };
// Última ocasión: con el botón pulsado, si la bola se escapa la pala sale sola. Se espera si va a volver tras una pared
// con altura y tiempo de sobra (s) a donde se puede llegar (RUN, m/s).
const LAST_CHANCE = { HORIZON: 2.5, DT: 1 / 60, RUN: 2.4, REBOUND_Y: 0.45, REBOUND_TIME: 0.13 };
const SCATTER = 1.2;
// Riesgo de fallo (red o fuera) de cada golpe: base por tipo + mal contacto + exceso de carga + bola baja + apuntar a la línea.
const MISS_BASE = { flat: 0.02, lob: 0.03, drop: 0.07, bandeja: 0.03, remate: 0.06, kill: 0.12, contrapared: 0.1 };
const MISS_NET_SHARE = { flat: 0.5, lob: 0.15, drop: 0.8, bandeja: 0.4, remate: 0.5, kill: 0.55, contrapared: 0.6 };
const RISK = { CONTACT: 0.4, OVERCHARGE_FROM: 0.85, OVERCHARGE: 0.12, LOW_Y: 0.35, LOW: 0.1, LINE_X: 4.2, LINE_Z: 9.2, NET_Z: 1.2, LINE: 0.15, MAX: 0.6 };
const POWER_SHOTS = new Set(['flat', 'remate', 'kill']);
// Retícula fuera de la pista: globo y remate buscan bote dentro y salida (x3/x4); el resto apunta al borde de la pista.
// Si la retícula está fuera de la pista, el resto de golpes van hacia ese borde pero con margen para no salir directos.
const COURT_AIM = { X: 4.8, Z_MIN: -9.8 };
const EDGE_AIM = { X: 4.2, Z_MIN: -9.2 };
const courtAim = (a) => {
  const out = Math.abs(a.x) > COURT_AIM.X || a.z < COURT_AIM.Z_MIN;
  const lim = out ? EDGE_AIM : COURT_AIM;
  return { x: clamp(a.x, -lim.X, lim.X), z: Math.max(lim.Z_MIN, a.z) };
};
const HARD_SHOTS = new Set(['drop', 'remate', 'kill', 'contrapared']);
export const SWING_TIME = 0.25;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

export class Player {
  constructor({ assist = false } = {}) {
    this.human = true;
    this.assist = assist;
    this.pos = { x: 0, y: 0, z: 7.5 };
    this.charge = 0;
    this.swingTimer = 0;
    this.shotSide = 'forehand';
    this.shotType = 'flat';
    this.pending = null;
    // Ya se ha golpeado sin soltar el botón: hasta soltarlo no cuenta.
    this.spent = false;
    this.lastShot = null;
    this.lastQuality = 1;
    this.lastMiss = null;
  }

  // Calidad del contacto: 1 en la zona dulce de la pala, baja si la bola llega pegada al cuerpo o muy estirado.
  static contactQuality(dx, dz) {
    const h = Math.hypot(dx, dz);
    const off = Math.max(0, Math.abs(h - REACH.SWEET_H) - REACH.SWEET_BAND) / (REACH.H - REACH.SWEET_H - REACH.SWEET_BAND);
    return clamp(1 - 0.45 * off, 0.4, 1);
  }

  // Probabilidad de fallar el golpe y el motivo principal (para el rótulo).
  static missRisk(type, quality, charge, ballY, aim) {
    const parts = {
      shot: MISS_BASE[type] ?? 0,
      contact: (1 - quality) * RISK.CONTACT,
      charge: POWER_SHOTS.has(type) ? (Math.max(0, charge - RISK.OVERCHARGE_FROM) / (1 - RISK.OVERCHARGE_FROM)) * RISK.OVERCHARGE : 0,
      low: type !== 'lob' && type !== 'contrapared' ? (Math.max(0, RISK.LOW_Y - ballY) / RISK.LOW_Y) * RISK.LOW : 0,
      line:
        (Math.max(0, Math.abs(aim.x) - RISK.LINE_X) / (COURT.HALF_WIDTH - RISK.LINE_X) +
          Math.max(0, -aim.z - RISK.LINE_Z) / (COURT.HALF_LENGTH - RISK.LINE_Z) +
          (type === 'drop' ? Math.max(0, RISK.NET_Z + aim.z) / RISK.NET_Z : 0)) *
        RISK.LINE,
    };
    const chance = Math.min(RISK.MAX, Object.values(parts).reduce((a, b) => a + b, 0));
    const main = Object.entries(parts).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const reason = main === 'shot' && !HARD_SHOTS.has(type) ? 'unforced' : main;
    return { chance, reason };
  }

  get reach() {
    return REACH.H + (this.assist ? ASSIST.REACH : 0);
  }

  inReach(ball) {
    if (!ball.active || ball.lastHitBy === 'player' || !isHittableBy(ball, 1) || !canReachAcross(this.pos.x, ball)) return false;
    const h = Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    return h <= this.reach && ball.pos.y >= REACH.Y_MIN && ball.pos.y <= REACH.Y_MAX;
  }

  // ¿Se escapa ya la bola y no habrá otra ocasión de darle antes de perder el punto?
  #isLastChance(ball, dt) {
    if (!this.inReach(ball)) return false;
    const dist = (p) => Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
    const { pos, vel } = ball;
    const next = { x: pos.x + vel.x * dt, z: pos.z + vel.z * dt };
    const dying = ball.bounces > 0 && pos.y + vel.y * dt < REACH.Y_MIN;
    if (!dying && dist(next) <= this.reach) return false;
    let rebound = 0;
    for (const s of predictTrajectory(ball, LAST_CHANCE.HORIZON, LAST_CHANCE.DT)) {
      // Va directa al cristal o fuera: mejor dejarla pasar.
      if (s.bounces === 0 && (!s.active || s.walls > ball.walls)) return false;
      if (!s.active || s.bounces > 1) return true;
      if (s.walls === ball.walls || s.y < LAST_CHANCE.REBOUND_Y || s.y > REACH.Y_MAX || dist(s) > this.reach + LAST_CHANCE.RUN * s.t) continue;
      if ((rebound += LAST_CHANCE.DT) >= LAST_CHANCE.REBOUND_TIME) return false;
    }
    return true;
  }

  // La pala sale sola: lo que siga pulsado ya no cuenta.
  swingAlone() {
    this.charge = 0;
    this.swingTimer = SWING_TIME;
    this.spent = true;
  }

  // Solo el desplazamiento: es determinista, así que el online lo repite igual en el navegador y en el servidor.
  move(dt, input) {
    const len = Math.hypot(input.moveX, input.moveZ);
    if (len === 0) return;
    const slow = input.isCharging ? CHARGE_MOVE_SLOW : 1;
    const s = (PLAYER.SPEED * slow * dt) / Math.max(1, len);
    doorMagnet(this.pos, input.moveX, 1, dt);
    const next = { x: this.pos.x + input.moveX * s, z: this.pos.z + input.moveZ * s };
    Object.assign(this.pos, constrainMove(this.pos, next, 1, Z_RANGE, true));
  }

  // input.externalMove: el movimiento ya se aplicó aparte con move() (online).
  update(dt, input, ball) {
    if (!input.externalMove) this.move(dt, input);

    this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (ball.active && this.swingTimer <= 0) {
      const ballLeft = ball.pos.x < this.pos.x;
      this.shotSide = ballLeft ? 'backhand' : 'forehand';
    }
    const charging = input.isCharging && !this.spent;
    const release = input.releaseHit && !this.spent;
    if (!input.isCharging || input.releaseHit) this.spent = false;
    if (charging) {
      this.charge = Math.min(1, this.charge + dt / CHARGE_TIME);
      this.shotType = resolveShotType(input.hitType, ball.pos.y, this.charge, this.pos.z);
    }

    if (release) {
      this.pending = { hitType: input.hitType, charge: this.charge, timer: HIT_WINDOW + (this.assist ? ASSIST.WINDOW : 0) };
      this.shotType = resolveShotType(input.hitType, ball.pos.y, this.charge, this.pos.z);
      this.charge = 0;
      this.swingTimer = SWING_TIME;
    }
    if (charging && !this.pending && !input.blockHit && this.#isLastChance(ball, dt)) {
      this.pending = { hitType: input.hitType, charge: this.charge, timer: 0 };
      this.swingAlone();
    }
    if (!this.pending) return false;

    if (input.blockHit || !this.inReach(ball)) {
      this.pending.timer -= dt;
      if (this.pending.timer <= 0) this.pending = null;
      return false;
    }

    const { hitType, charge } = this.pending;
    this.pending = null;
    return this.#strike(ball, hitType, charge, input);
  }

  #strike(ball, hitType, charge, input) {
    const from = { ...ball.pos };
    const quality = Player.contactQuality(from.x - this.pos.x, from.z - this.pos.z);
    const type = resolveShotType(hitType, from.y, charge, this.pos.z);
    const scatter = (1 - quality) * SCATTER;
    const rawAim = { x: input.aimX + gauss() * scatter, z: input.aimZ + gauss() * scatter };
    const aim = courtAim(rawAim);
    const power = charge * (0.85 + 0.15 * quality);
    const outside = planOutsideReturn(from, aim, power, 1, type);
    const risk = Player.missRisk(type, quality, charge, from.y, courtAim({ x: input.aimX, z: input.aimZ }));
    const chance = risk.chance * (this.assist ? ASSIST.RISK : 1);
    const miss = !outside && Math.random() < chance ? (Math.random() < MISS_NET_SHARE[type] ? 'net' : 'out') : null;
    const exitShot = !outside && !miss ? planExitShot(type, from, rawAim, power, 1) : null;
    const shot = outside ?? exitShot ?? (miss ? planMiss(miss, type, from, aim, power, 1) : planShot(type, from, aim, power, 1));

    Object.assign(ball.vel, shot.vel);
    resetContacts(ball);
    ball.spin = shot.spin;
    ball.lastHitBy = 'player';
    this.shotType = shot.type;
    this.lastShot = shot.type;
    this.lastQuality = quality;
    this.lastMiss = miss && { kind: miss, reason: risk.reason };
    return true;
  }
}
