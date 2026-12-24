import { resetContacts, isOutside } from '../physics/PhysicsEngine.js';
import { solveFlight } from './ShotPlanner.js';
import { MatchManager } from './MatchManager.js';

// Modo práctica: una máquina lanza bolas para repetir un golpe, se saca a un objetivo o se pelotea con un
// entrenador que no falla. Usa las reglas del partido, pero cada bola cuenta como buena o mala, sin marcador.
export const MACHINE_POS = { x: 0, y: 1, z: -7.8 };
const FEED_DELAY = { FIRST: 1.6, NEXT: 0.7 };
const RESULT_TIME = 1.1;

const rand = (min, max) => min + Math.random() * (max - min);
const side = () => (Math.random() < 0.5 ? -1 : 1);
const corner = () => ({ x: side() * 2.7, z: -7.2, r: 1.6 });

// start: dónde empiezas. feed: dónde bota la bola que te lanzan (x, z) y cuánto tarda (t, en segundos).
// good: si vale un golpe { type, wall, x, z } que ya ha botado dentro; si no, wrong explica qué falta.
// target: círculo al que apuntar; acertar en él es una diana.
export const DRILLS = {
  golpe: {
    label: 'Golpe',
    desk: 'Colócate junto a la bola, mantén el clic y suéltalo cuando te llegue. El ratón apunta.',
    touch: 'Colócate junto a la bola, mantén GOLPE y suéltalo cuando te llegue. Desliza para apuntar.',
    pad: 'Colócate junto a la bola, mantén {flat} y suéltalo cuando te llegue. La palanca derecha apunta.',
    start: { x: 0, z: 7 },
    feed: () => ({ x: side() * rand(0.7, 1.9), z: rand(4.6, 5.3), t: rand(1.15, 1.3) }),
    good: () => true,
    target: corner,
  },
  pared: {
    label: 'Salida de pared',
    desk: 'Deja que la bola bote y rebote en el cristal del fondo. Golpéala cuando vuelva hacia ti.',
    touch: 'Deja que la bola bote y rebote en el cristal del fondo. Golpéala cuando vuelva hacia ti.',
    pad: 'Deja que la bola bote y rebote en el cristal del fondo. Golpéala cuando vuelva hacia ti.',
    start: { x: 0, z: 6.6 },
    feed: () => ({ x: side() * rand(0.6, 2), z: rand(6.6, 7.2), t: rand(0.98, 1.08) }),
    good: (s) => s.wall,
    wrong: 'Espera a que salga del cristal',
    target: corner,
  },
  globo: {
    label: 'Globo',
    desk: 'Clic derecho o E. Que pase alta y bote cerca del fondo.',
    touch: 'Usa GLOBO. Que pase alta y bote cerca del fondo.',
    pad: 'Usa {lob}. Que pase alta y bote cerca del fondo.',
    start: { x: 0, z: 7 },
    feed: () => ({ x: side() * rand(0.7, 1.9), z: rand(4.6, 5.3), t: rand(1.15, 1.3) }),
    good: (s) => s.type === 'lob' && s.z < -5.5,
    wrong: 'Tiene que ser un globo que bote al fondo',
    target: () => ({ x: side() * 2.5, z: -8.2, r: 1.5 }),
  },
  remate: {
    label: 'Bandeja y remate',
    desk: 'Golpea la bola por encima de la cabeza, antes de que bote. Clic corto: bandeja. Clic largo: remate.',
    touch: 'Golpea la bola por encima de la cabeza, antes de que bote. GOLPE corto: bandeja. Largo: remate.',
    pad: 'Golpea la bola por encima de la cabeza, antes de que bote. {flat} corto: bandeja. Largo: remate.',
    start: { x: 0, z: 4 },
    feed: () => ({ x: side() * rand(0.3, 1.2), z: rand(4.8, 5.4), t: rand(1.9, 2.05) }),
    good: (s) => s.type === 'bandeja' || s.type === 'remate' || s.type === 'kill',
    wrong: 'Golpéala más arriba, antes de que bote',
    target: corner,
  },
  dejada: {
    label: 'Dejada',
    desk: 'Shift + clic, o F. Que caiga suave, cerca de la red.',
    touch: 'Usa DEJADA. Que caiga suave, cerca de la red.',
    pad: 'Usa {drop}. Que caiga suave, cerca de la red.',
    start: { x: 0, z: 4.2 },
    feed: () => ({ x: side() * rand(0.5, 1.6), z: rand(2.3, 2.9), t: rand(1.2, 1.35) }),
    good: (s) => s.type === 'drop' && s.z > -4.2,
    wrong: 'Tiene que ser una dejada, cerca de la red',
    target: () => ({ x: side() * 2.6, z: -1.9, r: 1.2 }),
  },
  contra: {
    label: 'Contrapared',
    desk: 'Q + clic, o G, cuando la bola te supere: la juegas contra tu propio cristal.',
    touch: 'Usa PARED cuando la bola te supere: la juegas contra tu propio cristal.',
    pad: 'Usa {contrapared} cuando la bola te supere: la juegas contra tu propio cristal.',
    start: { x: 0, z: 8 },
    feed: () => ({ x: side() * rand(0.4, 1.4), z: rand(6.8, 7.3), t: rand(1.1, 1.25) }),
    good: (s) => s.type === 'contrapared',
    wrong: 'Tiene que ir contra tu propio cristal',
    target: () => ({ x: 0, z: -5.5, r: 2.2 }),
  },
  saque: {
    label: 'Saque',
    desk: 'Mantén clic o Espacio y suelta. Con más fuerza va más rápido, pero puede irse fuera.',
    touch: 'Mantén SAQUE y suelta. Con más fuerza va más rápido, pero puede irse fuera.',
    pad: 'Mantén {flat} y suelta. Con más fuerza va más rápido, pero puede irse fuera.',
    serve: true,
    good: () => true,
    target: (boxSign) => ({ x: boxSign * (Math.random() < 0.5 ? 0.9 : 3.3), z: -5.7, r: 1.1 }),
  },
  peloteo: {
    label: 'Peloteo',
    desk: 'El entrenador te devuelve todas las bolas. ¿Cuántas seguidas aguantas?',
    touch: 'El entrenador te devuelve todas las bolas. ¿Cuántas seguidas aguantas?',
    pad: 'El entrenador te devuelve todas las bolas. ¿Cuántas seguidas aguantas?',
    start: { x: 0, z: 7 },
    coach: true,
    feed: () => ({ x: side() * rand(0.5, 1.6), z: rand(5, 5.8), t: rand(1.2, 1.35) }),
    good: () => true,
    target: () => null,
  },
};

const MISS = { Red: 'A la red', 'Cristal directo': 'Directa al cristal', 'Reja directa': 'Directa a la reja', 'Bote en campo propio': 'Ha botado en tu campo', 'Doble bote': 'Se te ha escapado' };

export class Practice extends MatchManager {
  constructor(drill, best = 0) {
    super();
    this.id = DRILLS[drill] ? drill : 'golpe';
    this.drill = DRILLS[this.id];
    this.best = best;
    this.streak = 0;
    this.good = 0;
    this.total = 0;
    this.bulls = 0;
    this.target = null;
    this.shot = null;
    this.contact = { walls: 0, bounces: 0 };
    this.delay = FEED_DELAY.FIRST;
  }

  get server() {
    return this.drill.serve ? 'player' : 'ai';
  }

  get serveSide() {
    return this.total % 2 === 0 ? 'right' : 'left';
  }

  // Prepara la bola siguiente. Al empezar coloca también al jugador (y al entrenador).
  prepareServe(ball, teams, again = false) {
    this.shot = null;
    if (this.drill.serve) {
      super.prepareServe(ball, teams, again);
      this.serveTry = 1;
      this.bannerText = '';
      if (!again) this.target = this.drill.target(-Math.sign(teams.player[0].pos.x));
      return;
    }
    if (this.state === 'SERVE_WAIT') Object.assign(teams.player[0].pos, this.drill.start);
    for (const m of teams.ai) m.newPoint?.();
    this.target = this.drill.target();
    this.state = 'FEED';
    this.stateTimer = 0;
    this.bannerText = '';
    this.serveInPlay = false;
    ball.active = false;
    resetContacts(ball);
    ball.lastHitBy = null;
    Object.assign(ball.vel, { x: 0, y: 0, z: 0 });
    Object.assign(ball.pos, this.#feedFrom(teams));
  }

  #feedFrom(teams) {
    const coach = teams.ai[0];
    return coach ? { x: coach.pos.x, y: 1, z: coach.pos.z + 0.4 } : { ...MACHINE_POS };
  }

  #launch(ball, teams) {
    const { x, z, t } = this.drill.feed();
    const from = this.#feedFrom(teams);
    Object.assign(ball.pos, from);
    Object.assign(ball.vel, solveFlight(from, { x, y: 0, z }, t).vel);
    ball.active = true;
    resetContacts(ball);
    ball.lastHitBy = 'ai';
    if (teams.ai[0]) teams.ai[0].swingTimer = 0.25;
    this.state = 'RALLY';
    this.stateTimer = 0;
    this.delay = FEED_DELAY.NEXT;
  }

  update(dt, ball, physEvents, playerHit, aiHit, teams) {
    if (this.state === 'FEED') {
      this.stateTimer += dt;
      if (this.stateTimer >= this.delay) this.#launch(ball, teams);
      return;
    }
    if (playerHit) this.shot = { type: teams.player[0].lastShot, wall: this.contact.walls > 0 };
    else if (aiHit) this.shot = null;
    this.contact = { walls: ball.walls, bounces: ball.bounces };
    const serving = this.serveInPlay;
    super.update(dt, ball, physEvents, playerHit, aiHit, teams);
    if (this.state !== 'RALLY' || ball.lastHitBy !== 'player' || ball.bounces !== 1 || !physEvents.includes('floor')) return;
    if (ball.pos.z < 0 && !isOutside(ball.pos)) this.#landed(ball.pos, serving);
  }

  // La bola del jugador ha botado dentro del campo contrario.
  #landed(pos, serving) {
    const s = { type: 'serve', wall: false, ...this.shot, x: pos.x, z: pos.z };
    this.shot = null;
    if (!serving && !this.drill.good(s)) return this.result(false, this.drill.wrong);
    const t = this.target;
    const bull = !!t && Math.hypot(pos.x - t.x, pos.z - t.z) <= t.r;
    if (bull) this.bulls++;
    this.#count(true);
    if (this.drill.coach) return;
    this.result(true, bull ? '¡Diana!' : '¡Dentro!');
  }

  #count(ok) {
    this.total++;
    if (ok) this.good++;
    this.streak = ok ? this.streak + 1 : 0;
    this.best = Math.max(this.best, this.streak);
  }

  // Acaba la bola, buena o mala, y dice por qué.
  result(ok, text) {
    if (!ok) this.#count(false);
    this.lastPoint = { winner: ok ? 'player' : 'ai', kind: ok ? 'winner' : 'error', type: 'practice', rally: 1 };
    this.bannerText = text;
    this.state = 'POINT_OVER';
    this.pauseTime = RESULT_TIME;
    this.stateTimer = 0;
    this.serveInPlay = false;
  }

  // Las reglas del partido dicen quién gana cada bola. Si el que falla es el entrenador, no cuenta.
  endPoint(winner, reason) {
    if (winner === 'player') {
      this.result(true, this.drill.coach ? 'Esta no la alcanza el entrenador' : '¡Dentro!');
      return;
    }
    this.result(false, MISS[reason] ?? reason.split(' · ')[0]);
  }

  fault(reason) {
    this.result(false, `Falta: ${reason}`);
  }
}
