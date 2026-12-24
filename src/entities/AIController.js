import { COURT, PLAYER } from '../config/constants.js';
import { predictTrajectory, resetContacts } from '../physics/PhysicsEngine.js';
import { planShot, planOutsideReturn, planMiss, OVERHEAD_Y, KILL, SHOT } from '../game/ShotPlanner.js';
import { constrainMove, nextWaypoint, pathLength, canReachAcross, isHittableBy, regionOf, outsideZRange, OUT_MAX_X } from '../game/CourtBounds.js';

const BOUNDS = { X_MIN: -4.5, X_MAX: 4.5, Z_MIN: -9.4, Z_MAX: -0.8 };
const Z_RANGE = [BOUNDS.Z_MIN, BOUNDS.Z_MAX];
const OUT_Z_RANGE = outsideZRange(-1, Z_RANGE);
const TARGET = { X_MAX: 4.0, Z_MAX: 8.8 };
// A dónde apunta cada nivel (m desde el centro y hasta la red), salvo que su nivel diga otra cosa.
const AIM = { X: [1.5, 4.0], Z: [4.5, 8.8] };
// Bola de peloteo: profunda, sin forzar y a no más de `spread` m del rival. El resto de las veces (1 - patience) busca el hueco.
const RALLY = { X_MAX: 3.8, Z: [5.6, 8.4], POWER: 0.8 };
const RALLY_SHOTS = new Set(['flat', 'soft', 'lob', 'bandeja']);
const HOME = { x: 0, z: -7.5 };
const HIT_CENTER_Y = 1.0;
const HIT_RADIUS = 1.6;
const REACH = 0.9;
const SWING_TIME = 0.25;
const COOLDOWN = 0.4;
const PREDICT = { DT: 1 / 60, HORIZON: 3.2, REFRESH: 0.1, Y_MIN: 0.25, Y_MAX: 1.5, OVERHEAD_MAX: 2.5 };
const SCORE = { IDEAL_Y: 1.0, HEIGHT: 1.0, TIME: 0.12, CORNER_Z: -9.2, CORNER: 0.6, FENCE: 0.5, BACK_GLASS: 0.15, OUTSIDE: 0.4 };
const WALL_LOB_BONUS = 0.2;
const FLAT_SPEED = { MIN: 13, MAX: 19 };
const OVERHEAD_SCORE = 0.25;
const SMASH_ZONE_Z = -5.5;
const DROP = { OPP_Z: 6.5, FROM_Z: -6.5, MAX_Y: 1.3 };
const CONTRA = { Z: -7.8, PLAN_Z: -8.2, MAX_Y: 1.4, BONUS: 0.6 };
const NET_RUSH_Z = 4.5;
// Globo defensivo: IA metida al fondo con la bola baja.
const PRESSURE = { Z: -8.3, Y: 0.9, LOB: 0.25 };
const NET_LOB_FACTOR = 0.3;
// Cambios de ritmo: bola lenta (a los pies si el rival está en la red) o bola rápida.
const SOFT_FEET_Z = [2.2, 4];
const FAST_SPEED = 22;
// Subida a la red tras sacar, tras un globo o tras un buen golpe desde media pista.
const NET_HOME = { Z: -3.6, FOLLOW_X: 0.4, FOLLOW_X_DOUBLES: 0.2, FROM_Z: -6.5 };
const NET_APPROACH_SHOTS = new Set(['lob', 'bandeja', 'remate', 'flat', 'soft']);

// Cuanto más ha tenido que correr hasta la bola (m), más falla: hasta `forced` de más. Colocarla bien da puntos.
const FORCED = { FROM: 1.5, FULL: 4.5 };
// Pero si le mandas lejos siempre la misma clase de bola (globo, corta o profunda), se la espera: reacciona antes y
// falla menos, según `learns`. MEMORY: cuánto pesa cada bola nueva. FROM y FULL: desde qué parte de las bolas cuenta.
const HABIT = { FAR: 2.5, LOB_Y: 3, SHORT_Z: -4.5, MEMORY: 0.2, FROM: 0.35, FULL: 0.85, REACTION: 0.6, FORCED: 0.8 };

// Saque: fuerza por nivel (servePower en DIFFICULTY) y a qué parte del cuadro. El segundo va siempre seguro.
const SERVE = { SECOND_POWER: [0.1, 0.35], X: [0.7, 3.6], Z: [4.2, 6] };
// Un saque rápido es más difícil de controlar: hasta EXTRA de fallos de más al restarlo (según su velocidad, m/s).
const FAST_SERVE = { FROM: 15.5, FULL: 21.5, EXTRA: 0.18 };
// Saque ajustado al cristal lateral: cuanto antes lo toque tras botar (s), más difícil es de restar.
const TIGHT_SERVE = { FROM: 0.4, FULL: 0.2 };

// serveReaction: reacción al saque, contada desde el golpe (vuela ~1 s). serveGlass: fallo extra con un saque muy ajustado al cristal.
// Equilibrado con partidos simulados: un jugador medio gana el 80 % de los puntos en Fácil, el 45 % en Medio y el 35 % en
// Difícil (en dobles, el 43 % en Medio y el 40 % en Difícil). Un principiante, el 60 % en Fácil y el 30 % en Medio; uno
// bueno, el 70 % en Medio y el 50 % en Difícil. Un punto dura unos 5 golpes de media, y 7 si se juega bien.
export const DIFFICULTY = {
  easy: { label: 'Fácil', reaction: 0.55, serveReaction: 1.05, serveGlass: 0.3, servePower: [0, 0.2], learns: 0, patience: 1, spread: 1.2, speed: 0.68, readError: 0.85, wallRead: 0.9, leaveSense: 0.3, aimError: 0.9, aimX: [0.4, 2.4], aimZ: [4.8, 7.2], whiffChance: 0.06, errorChance: 0.08, forced: 0.3, power: 0.62, lobChance: 0.3, lobDeepChance: 0.06, softChance: 0.2, fastChance: 0, netChance: 0.05, overhead: 0.2, smashChance: 0.15, killChance: 0, dropChance: 0.02, contraChance: 0, goesOut: false },
  medium: { label: 'Medio', reaction: 0.28, serveReaction: 0.85, serveGlass: 0.17, servePower: [0.4, 0.75], learns: 0.7, patience: 0.95, spread: 1, speed: 0.85, readError: 0.5, wallRead: 0.5, leaveSense: 0.7, aimError: 0.8, whiffChance: 0.04, errorChance: 0.05, forced: 0.3, power: 0.88, lobChance: 0.5, lobDeepChance: 0.12, softChance: 0.15, fastChance: 0.05, netChance: 0.2, overhead: 0.6, smashChance: 0.25, killChance: 0.3, dropChance: 0.05, contraChance: 0.3, goesOut: true },
  hard: { label: 'Difícil', reaction: 0.22, serveReaction: 0.7, serveGlass: 0.1, servePower: [0.55, 0.92], learns: 1, patience: 0.7, spread: 2, speed: 0.92, readError: 0.38, wallRead: 0.34, leaveSense: 0.95, aimError: 0.6, whiffChance: 0.025, errorChance: 0.05, forced: 0.22, power: 0.94, lobChance: 0.6, lobDeepChance: 0.15, softChance: 0.18, fastChance: 0.15, netChance: 0.3, overhead: 0.9, smashChance: 0.4, killChance: 0.5, dropChance: 0.1, contraChance: 0.45, goesOut: true },
  // Modo práctica: llega a casi todo, no falla y la devuelve cómoda.
  coach: { label: 'Entrenador', reaction: 0.15, serveReaction: 0.5, serveGlass: 0, servePower: [0, 0.2], speed: 1.15, readError: 0.1, wallRead: 0.1, leaveSense: 1, aimError: 0.35, aimX: [0.4, 1.8], aimZ: [5.6, 7.2], whiffChance: 0, errorChance: 0, power: 0.72, lobChance: 0.1, lobDeepChance: 0.05, softChance: 0, fastChance: 0, netChance: 0, overhead: 0.5, smashChance: 0, killChance: 0, dropChance: 0, contraChance: 0.2, goesOut: true },
};
// Rivales en dobles: con dos cubriendo la pista importan menos la reacción y la velocidad,
// así que la diferencia entre niveles se marca con los fallos y la precisión.
export const DOUBLES_ADJUST = {
  easy: { errorChance: 0.1, aimError: 1.2 },
  medium: { errorChance: 0.08 },
  hard: { errorChance: 0.05, aimError: 0.5 },
};

// Compañero del jugador en dobles: falla menos que un rival del mismo nivel.
export const PARTNER_ADJUST = {
  easy: { errorChance: 0.09 },
  medium: { errorChance: 0.06 },
  hard: { errorChance: 0.05 },
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Rival de un nivel intermedio y con su forma de jugar. force: 0 es Fácil, 1 Medio y 2 Difícil; por encima de 2 sigue
// subiendo al mismo ritmo. style: { times, plus }, lo que multiplica y lo que suma a su nivel.
const STEPS = ['easy', 'medium', 'hard'];
const MIN_ERROR = 0.02;
export function skillAt(force, { times = {}, plus = {} } = {}, adjust = null) {
  const i = clamp(Math.floor(force), 0, STEPS.length - 2);
  const [from, to] = [STEPS[i], STEPS[i + 1]].map((level) => ({ aimX: AIM.X, aimZ: AIM.Z, ...DIFFICULTY[level], ...adjust?.[level] }));
  const blend = (a, b) => Math.max(0, a + (b - a) * (force - i));
  const skill = {};
  for (const key of Object.keys(to)) {
    const tune = (v) => v * (times[key] ?? 1) + (plus[key] ?? 0);
    if (Array.isArray(to[key])) skill[key] = to[key].map((v, n) => tune(blend(from[key][n], v)));
    else if (typeof to[key] === 'number') skill[key] = tune(blend(from[key], to[key]));
    else skill[key] = force - i < 0.5 ? from[key] : to[key];
  }
  skill.servePower = skill.servePower.map((p) => Math.min(1, p));
  skill.power = Math.min(1, skill.power);
  skill.learns = Math.min(1, skill.learns);
  skill.errorChance = Math.max(MIN_ERROR, skill.errorChance);
  return skill;
}
const rand = (min, max) => min + Math.random() * (max - min);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;

export class AIController {
  // Con force (y style) juega a un nivel intermedio, el de los rivales del torneo (ver skillAt).
  constructor(level = 'medium', { doubles = false, partner = false, force = null, style } = {}) {
    this.adjust = partner ? PARTNER_ADJUST : doubles ? DOUBLES_ADJUST : null;
    this.setDifficulty(level);
    if (force !== null) this.setForce(force, style);
    this.pos = { x: HOME.x, y: 0, z: HOME.z };
    this.swingTimer = 0;
    this.shotSide = 'forehand';
    this.shotType = 'flat';
    this.lastShot = null;
    this.aimPos = { x: 0, y: 0, z: 7 };
    this.cooldown = 0;
    this.moveTarget = { x: HOME.x, z: HOME.z };
    this.predictTimer = 0;
    this.wasIncoming = false;
    this.reactionTimer = 0;
    this.readOffset = { x: 0, z: 0 };
    this.wallOffset = { x: 0, z: 0 };
    this.plan = null;
    this.wantsContra = false;
    this.leaving = false;
    this.returning = false;
    this.servePressure = 0;
    this.willWhiff = false;
    this.ballDone = false;
    this.ran = 0;
    this.habits = { lob: 0, short: 0, deep: 0 };
    this.expected = 0;
    this.home = { ...HOME };
    // Dobles: carril propio (x de espera) y si esta bola le toca a él (lo decide TeamCoordinator).
    this.laneX = HOME.x;
    this.assigned = true;
    this.pace = 'normal';
    this.lastBallHitter = null;
  }

  setDifficulty(level) {
    if (!DIFFICULTY[level]) return;
    this.level = level;
    this.skill = this.adjust ? { ...DIFFICULTY[level], ...this.adjust[level] } : DIFFICULTY[level];
  }

  setForce(force, style) {
    this.skill = skillAt(force, style, this.adjust);
  }

  get speed() {
    return PLAYER.SPEED * this.skill.speed;
  }

  // Con qué fuerza y a dónde saca (ver Serve.js).
  serveChoice(second, boxSign) {
    return { power: rand(...(second ? SERVE.SECOND_POWER : this.skill.servePower)), aim: { x: boxSign * rand(...SERVE.X), z: rand(...SERVE.Z) } };
  }

  // canHit = false: saque rival en vuelo. Lo lee y se coloca, pero no puede tocarlo hasta que bote.
  update(dt, ball, opponentPos = null, canHit = true) {
    this.swingTimer = Math.max(0, this.swingTimer - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.predictTimer -= dt;
    this.#updateHome(ball);

    const incoming = ball.active && (ball.vel.z < 0 || ball.pos.z < 0 || (regionOf(ball.pos.x) !== 0 && ball.bounces >= 1)) && ball.lastHitBy !== 'ai';

    if (incoming && !this.wasIncoming) this.#onNewBall(ball, !canHit);
    this.wasIncoming = incoming;
    this.reactionTimer = Math.max(0, this.reactionTimer - dt);

    if (incoming && this.reactionTimer > 0) {
      // Todavía no ha "leído" la bola: se queda quieto.
    } else if (incoming && !this.assigned) {
      // La bola es del compañero: cubre su lado de la pista.
      this.moveTarget.x = this.home.x;
      this.moveTarget.z = this.home.z;
    } else if (incoming && this.leaving) {
      this.moveTarget.x = this.home.x;
      this.moveTarget.z = this.home.z;
    } else if (incoming) {
      if (this.predictTimer <= 0) {
        this.#predictIntercept(ball);
        this.predictTimer = PREDICT.REFRESH;
      }
      if (this.swingTimer <= 0) this.shotSide = ball.pos.x > this.pos.x ? 'backhand' : 'forehand';

      const dist = Math.hypot(ball.pos.x - this.pos.x, ball.pos.y - HIT_CENTER_Y, ball.pos.z - this.pos.z);
      const planReady = !this.plan || (ball.walls >= this.plan.walls && ball.bounces >= this.plan.bounces);
      if (canHit && dist <= HIT_RADIUS && isHittableBy(ball, -1) && canReachAcross(this.pos.x, ball) && this.cooldown <= 0 && !this.ballDone && !this.leaving && planReady) {
        this.ballDone = true;
        if (this.willWhiff) {
          this.swingTimer = SWING_TIME;
          this.cooldown = COOLDOWN;
        } else {
          this.#hit(ball, opponentPos);
          return true;
        }
      }
    } else {
      this.moveTarget.x = this.home.x;
      this.moveTarget.z = this.home.z;
    }

    this.#moveTowards(this.moveTarget, dt);
    return false;
  }

  #onNewBall(ball, isServe) {
    const { reaction, serveReaction, serveGlass, readError, wallRead, leaveSense, whiffChance } = this.skill;
    this.returning = isServe;
    this.servePressure = isServe ? clamp((Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z) - FAST_SERVE.FROM) / (FAST_SERVE.FULL - FAST_SERVE.FROM), 0, 1) : 0;
    this.expected = isServe ? 0 : this.#learn(ball);
    this.reactionTimer = (isServe ? serveReaction : reaction * (1 - HABIT.REACTION * this.expected)) * rand(0.8, 1.2);
    this.readOffset.x = gauss() * readError;
    this.readOffset.z = gauss() * readError;
    this.wallOffset.x = gauss() * wallRead;
    this.wallOffset.z = gauss() * wallRead;
    this.willWhiff = Math.random() < whiffChance + (isServe ? serveGlass * AIController.#serveTightness(ball) : 0);
    this.wantsContra = Math.random() < this.skill.contraChance;
    this.leaving = (AIController.#isLosingShot(ball) || (isServe && AIController.#isFenceServe(ball))) && Math.random() < leaveSense;
    this.plan = null;
    this.ballDone = false;
    this.ran = 0;
    this.predictTimer = 0;
  }

  // Cuánto se esperaba esta bola (0 a 1). Y la apunta, para las siguientes.
  #learn(ball) {
    const kind = this.#farKind(ball);
    const known = kind ? clamp((this.habits[kind] - HABIT.FROM) / (HABIT.FULL - HABIT.FROM), 0, 1) : 0;
    for (const k of Object.keys(this.habits)) this.habits[k] += ((k === kind ? 1 : 0) - this.habits[k]) * HABIT.MEMORY;
    return known * (this.skill.learns ?? 0);
  }

  // Qué clase de bola es, si bota lejos de donde está. Si no, null.
  #farKind(ball) {
    let top = 0;
    for (const s of predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT)) {
      top = Math.max(top, s.y);
      if (!s.active) return null;
      if (s.bounces === ball.bounces) continue;
      if (Math.hypot(s.x - this.pos.x, s.z - this.pos.z) < HABIT.FAR) return null;
      return top > HABIT.LOB_Y ? 'lob' : s.z > HABIT.SHORT_Z ? 'short' : 'deep';
    }
    return null;
  }

  // Bola que irá directa a nuestra pared o fuera sin botar: el punto es nuestro si no la tocamos.
  static #isLosingShot(ball) {
    if (ball.bounces > 0) return false;
    for (const s of predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT)) {
      if (s.events.includes('net') || s.bounces > 0) return false;
      if (!s.active || s.events.includes('exit') || (s.walls > ball.walls && s.wall.side < 0)) return true;
    }
    return false;
  }

  // 0 = saque normal, 1 = toca el cristal lateral nada más botar.
  static #serveTightness(ball) {
    let bounceT = null;
    for (const s of predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT)) {
      if (s.bounces >= 2) return 0;
      if (bounceT === null && s.bounces === 1) bounceT = s.t;
      if (s.walls === ball.walls) continue;
      const lateral = Math.abs(s.x) > COURT.HALF_WIDTH - 0.3 && Math.abs(s.z) < COURT.HALF_LENGTH - 0.3;
      if (bounceT === null || !lateral) return 0;
      return clamp((TIGHT_SERVE.FROM - (s.t - bounceT)) / (TIGHT_SERVE.FROM - TIGHT_SERVE.FULL), 0, 1);
    }
    return 0;
  }

  // Saque que tras botar toca la reja: es falta, conviene dejarlo pasar.
  static #isFenceServe(ball) {
    const s = predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT).find((p) => p.walls > ball.walls);
    return !!s && s.wall.type === 'fence' && s.wall.bounces === 1;
  }

  #predictIntercept(ball) {
    let best = null;
    let fallback = null;
    for (const s of predictTrajectory(ball, PREDICT.HORIZON, PREDICT.DT)) {
      if (this.returning && s.bounces === 0) continue; // el saque no se puede volear
      const out = regionOf(s.x) !== 0;
      if (s.bounces >= 2 || s.z > (out ? OUT_Z_RANGE[1] : BOUNDS.Z_MAX)) continue;
      if (s.bounces === 0 && s.walls > ball.walls && s.wall.side < 0) break;
      if (out && (!this.skill.goesOut || s.bounces === 0)) continue;
      const overhead = s.y > PREDICT.Y_MAX;
      if (s.y < PREDICT.Y_MIN || s.y > PREDICT.OVERHEAD_MAX || (overhead && this.skill.overhead <= 0)) continue;
      const tx = out ? Math.sign(s.x) * clamp(Math.abs(s.x) + 0.3, 0, OUT_MAX_X) : clamp(s.x, BOUNDS.X_MIN, BOUNDS.X_MAX);
      const tz = out ? clamp(s.z, OUT_Z_RANGE[0], OUT_Z_RANGE[1]) : clamp(s.z, BOUNDS.Z_MIN, BOUNDS.Z_MAX);
      const walls = s.walls - ball.walls;
      const contra = this.wantsContra && s.bounces >= 1 && walls === 0 && s.vz < 0 && s.z < CONTRA.PLAN_Z && s.y <= CONTRA.MAX_Y;
      const cand = { x: tx, z: tz, bounces: s.bounces, walls: s.walls, wallPlay: walls > 0, contra, out };
      fallback ??= cand;
      const travel = pathLength(this.pos, cand, -1) - REACH;
      if (travel > this.speed * Math.max(0, s.t - this.reactionTimer)) continue;
      const heightCost = overhead ? OVERHEAD_SCORE + (1 - this.skill.overhead) * 1.5 : Math.abs(s.y - SCORE.IDEAL_Y) * SCORE.HEIGHT;
      const score =
        heightCost +
        s.t * SCORE.TIME +
        (s.z < SCORE.CORNER_Z ? SCORE.CORNER : 0) +
        (walls > 0 ? walls * (s.wall.type === 'fence' ? SCORE.FENCE : SCORE.BACK_GLASS) : 0) +
        (out ? SCORE.OUTSIDE : 0) -
        (contra ? CONTRA.BONUS : 0);
      if (!best || score < best.score) best = { ...cand, score };
    }
    this.plan = best ?? fallback;
    if (!this.plan) return;
    const off = this.plan.wallPlay || this.plan.out ? 1 : 0;
    const x = this.plan.x + this.readOffset.x + this.wallOffset.x * off;
    this.moveTarget.x = this.plan.out ? Math.sign(this.plan.x) * clamp(Math.abs(x), COURT.HALF_WIDTH + 0.5, OUT_MAX_X) : clamp(x, BOUNDS.X_MIN, BOUNDS.X_MAX);
    const zr = this.plan.out ? OUT_Z_RANGE : Z_RANGE;
    this.moveTarget.z = clamp(this.plan.z + this.readOffset.z + this.wallOffset.z * off, zr[0], zr[1]);
  }

  #chooseShot(ball, opponentPos) {
    const { y, z } = ball.pos;
    const { lobChance, lobDeepChance, softChance, fastChance, smashChance, killChance, dropChance } = this.skill;
    this.pace = 'normal';
    if (this.plan?.contra && ball.bounces > 0 && ball.vel.z < 0 && z < CONTRA.Z && y <= CONTRA.MAX_Y) return 'contrapared';
    if (y >= OVERHEAD_Y) {
      const nearNet = z > SMASH_ZONE_Z;
      if (!nearNet || Math.random() >= smashChance) return 'bandeja';
      const killable = y >= KILL.Y && -z <= KILL.NET_DIST;
      return killable && Math.random() < killChance ? 'kill' : 'remate';
    }
    const oppDeep = opponentPos && opponentPos.z > DROP.OPP_Z;
    if (oppDeep && z > DROP.FROM_Z && y <= DROP.MAX_Y && Math.random() < dropChance) return 'drop';
    const oppAtNet = opponentPos && opponentPos.z < NET_RUSH_Z;
    let lob = (oppAtNet ? lobChance : lobDeepChance) + (ball.walls > 0 ? WALL_LOB_BONUS : 0);
    if (this.pos.z < PRESSURE.Z && y < PRESSURE.Y) lob += PRESSURE.LOB;
    if (this.home.z === NET_HOME.Z) lob *= NET_LOB_FACTOR;
    if (Math.random() < lob) return 'lob';
    const r = Math.random();
    this.pace = r < softChance ? 'soft' : r < softChance + fastChance ? 'fast' : 'normal';
    return this.pace === 'soft' ? 'soft' : 'flat';
  }

  // Potencia equivalente a la carga del jugador (0-1) para cada tipo de golpe.
  #shotPower(type, rallying) {
    const power = this.skill.power * (rallying ? RALLY.POWER : 1);
    if (type === 'lob') return rand(0.2, 0.8);
    if (type === 'soft') return rand(0, 1);
    const speed = this.pace === 'fast' ? rand(FLAT_SPEED.MAX, FAST_SPEED) : rand(FLAT_SPEED.MIN, FLAT_SPEED.MAX);
    if (type === 'flat') return clamp((speed * power - SHOT.flat.speed[0]) / (SHOT.flat.speed[1] - SHOT.flat.speed[0]), 0, 1);
    return power * rand(0.75, 1);
  }

  #hit(ball, opponentPos) {
    const from = { ...ball.pos };
    const { aimError, errorChance, forced = 0, patience = 0, spread = 2, aimX = AIM.X, aimZ = AIM.Z } = this.skill;
    let type = this.#chooseShot(ball, opponentPos);
    const rallying = !!opponentPos && RALLY_SHOTS.has(type) && Math.random() < patience;
    const crossCourt = Math.random() < 0.55;
    const side = Math.sign(from.x) || (Math.random() < 0.5 ? -1 : 1);
    const target = {
      x: clamp((crossCourt ? -side : side) * rand(...aimX), -TARGET.X_MAX, TARGET.X_MAX),
      y: 0,
      z: type === 'lob' ? rand(7.2, TARGET.Z_MAX) : rand(...aimZ),
    };
    if (rallying) {
      target.x = clamp(opponentPos.x + rand(-spread, spread), -RALLY.X_MAX, RALLY.X_MAX);
      if (type !== 'lob') target.z = rand(...RALLY.Z);
    }
    if (type === 'soft' && opponentPos && opponentPos.z < NET_RUSH_Z) target.z = rand(...SOFT_FEET_Z);
    if (type === 'kill') target.x = Math.random() < 0.5 ? side * rand(2.5, 4) : rand(-1, 1);
    target.x += gauss() * aimError;
    target.z += gauss() * aimError;

    const outside = planOutsideReturn(from, target, this.#shotPower('flat'), -1, Math.random() < 0.5 ? 'lob' : 'flat');
    const error = !outside && Math.random() < errorChance + this.servePressure * FAST_SERVE.EXTRA + forced * (1 - HABIT.FORCED * this.expected) * clamp((this.ran - FORCED.FROM) / (FORCED.FULL - FORCED.FROM), 0, 1) ? (Math.random() < 0.5 ? 'net' : 'out') : null;
    let shot;
    if (outside) shot = outside;
    else if (error) shot = planMiss(error, type, from, target, this.#shotPower('flat'), -1);
    else shot = planShot(type, from, target, this.#shotPower(type, rallying), -1);

    Object.assign(ball.vel, shot.vel);
    resetContacts(ball);
    ball.spin = shot.spin;
    ball.lastHitBy = 'ai';
    this.shotType = shot.type;
    this.lastShot = shot.type;
    this.aimPos.x = target.x;
    this.aimPos.z = target.z;
    this.swingTimer = SWING_TIME;
    this.cooldown = COOLDOWN;
    this.#chooseHome(error ? null : shot.type, from.z);
  }

  // Tras cada golpe decide si se queda al fondo o sube a la red.
  #chooseHome(type, fromZ) {
    const approach = type && NET_APPROACH_SHOTS.has(type) && (type === 'lob' || fromZ > NET_HOME.FROM_Z) && Math.random() < this.skill.netChance;
    this.home.z = approach ? NET_HOME.Z : HOME.z;
  }

  // Olvida la bola anterior: si no, tras un golpe al aire la IA ignoraría los saques siguientes.
  #resetRead() {
    this.wasIncoming = false;
    this.returning = false;
    this.servePressure = 0;
    this.ballDone = false;
    this.leaving = false;
    this.willWhiff = false;
    this.wantsContra = false;
    this.plan = null;
    this.reactionTimer = 0;
    this.predictTimer = 0;
    this.cooldown = 0;
    // Espera donde le ha colocado MatchManager, no camino del centro.
    this.moveTarget.x = this.pos.x;
    this.moveTarget.z = this.pos.z;
  }

  // Lo llama MatchManager al preparar cada saque.
  newPoint() {
    this.#resetRead();
    this.home.x = this.laneX;
    this.home.z = HOME.z;
    this.lastBallHitter = null;
  }

  #updateHome(ball) {
    const hitter = ball.lastHitBy;
    if (hitter === 'ai' && this.lastBallHitter === null) this.#chooseHome('flat', 0); // sube tras su saque
    this.lastBallHitter = hitter;
    const follow = this.laneX ? NET_HOME.FOLLOW_X_DOUBLES : NET_HOME.FOLLOW_X;
    const atNet = this.home.z === NET_HOME.Z && ball.active;
    this.home.x = atNet ? clamp(this.laneX + ball.pos.x * follow, BOUNDS.X_MIN, BOUNDS.X_MAX) : this.laneX;
  }

  #moveTowards(target, dt) {
    let budget = this.speed * dt;
    for (let i = 0; i < 3 && budget > 1e-4; i++) {
      const wp = nextWaypoint(this.pos, target, -1);
      const dx = wp.x - this.pos.x;
      const dz = wp.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d <= 1e-3) break;
      const step = Math.min(d, budget);
      budget -= step;
      this.ran += step;
      const next = { x: this.pos.x + (dx / d) * step, z: this.pos.z + (dz / d) * step };
      Object.assign(this.pos, constrainMove(this.pos, next, -1, Z_RANGE, true));
      if (wp === target) break;
    }
  }
}
