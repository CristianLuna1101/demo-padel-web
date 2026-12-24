import { SERVE_CHARGE_TIME, serveBoxOf } from '../game/Serve.js';

// Los controles de una persona: a dónde va, a dónde apunta y qué golpe o saque prepara. Los mueven el teclado, el ratón,
// el móvil o un mando (ver Controls.js), y main.js se los pasa a su jugador en cada fotograma.

// Sin ratón ni dedo, la bola va hacia donde se empuja al soltar. Sin empujar, cruzada y profunda. Un globo o un remate
// con toda la fuerza y hacia un lado busca salir por 3.
const PUSH = { X: 3.4, X_OUT: 7.5, OUT_CHARGE: 0.9, Z: -7.2, Z_DEEP: -9.2, Z_SHORT: -4, CROSS: 0.6 };
const EXITS = new Set(['lob', 'remate', 'kill']);
// La palanca de apuntar del mando llega a toda la pista y, al final de su recorrido, fuera de ella.
const LOOK = { EDGE: 0.85, X: 4.3, X_OUT: 7.5, Z_DEEP: -9.3, Z_OUT: -12, Z_SHORT: -3.5 };
const SERVE = { X: 2.2, X_RANGE: 1.7, Z: 5.4, Z_RANGE: 1.9 };
const AIM_SPEED = 18;
// Al soltar, se sigue apuntando al mismo sitio lo que puede tardar en salir el golpe (s).
const AIM_HOLD = 0.45;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const mix = (a, b, t) => a + (b - a) * t;

export class Pilot {
  // game: player() es su jugador; playing(), si se está jugando; serving(), cómo va el saque si le toca a él (o null);
  // pointOver(), si el punto ya ha acabado; serve(), sacar con la fuerza que lleva; onHold(), empieza a cargar el saque.
  constructor(game) {
    this.game = game;
    // Con qué juega ahora: 'keys', 'mouse', 'touch' o 'pad'.
    this.device = 'keys';
    this.look = null;
    this.aim = { x: 0, z: -6 };
    this.goal = { ...this.aim };
    this.input = { moveX: 0, moveZ: 0, aimX: 0, aimZ: -6, hitType: 'flat', isCharging: false, releaseHit: false, blockHit: false };
    this.reset();
  }

  reset() {
    this.input.isCharging = this.input.releaseHit = false;
    // Qué botón se mantiene para golpear y cuál para sacar. early: el que se ha pulsado con el punto ya acabado; si se
    // mantiene hasta que toca sacar, da fuerza al saque.
    this.button = this.hold = this.early = null;
    this.aimHold = 0;
    this.pushed = { x: 0, z: 0 };
  }

  get serving() {
    return this.game.serving() !== null;
  }

  get canServe() {
    return this.game.serving() === 'SERVE_WAIT';
  }

  // Con el ratón o con el dedo se apunta aparte; si no, con la dirección.
  get points() {
    return this.device === 'mouse' || this.device === 'touch';
  }

  // Mantener pulsado: da fuerza al golpe o, si toca sacar, al saque. serves: si con ese botón se saca.
  press(button, hitType, serves = true) {
    if (!this.game.playing() || this.input.isCharging) return;
    if (serves) {
      if (this.game.pointOver()) this.early = button;
      if (this.serving) {
        if (!this.canServe || this.hold) return;
        this.hold = button;
        this.game.player().charge = 0;
        this.game.onHold?.();
        return;
      }
    }
    this.input.hitType = hitType;
    this.input.isCharging = true;
    this.button = button;
  }

  // Soltar: golpea o saca. fire: false si se ha cancelado.
  release(button, fire = true) {
    const { input } = this;
    if (this.early === button) this.early = null;
    if (this.hold === button) {
      this.hold = null;
      if (!fire) this.game.player().charge = 0;
      else if (this.game.playing() && this.canServe) this.game.serve();
      return;
    }
    if (!input.isCharging || this.button !== button) return;
    input.isCharging = false;
    input.releaseHit = fire;
    this.aimHold = AIM_HOLD;
    if (!fire) this.game.player().charge = 0;
  }

  // Saque: mantener pulsado da fuerza y al soltar se bota la bola, que se golpea sola en lo alto. Hasta entonces se puede
  // seguir apuntando con el ratón.
  update(dt) {
    const { input, serving, canServe } = this;
    const player = this.game.player();
    if (serving) {
      // Lo que se estuviera pulsando desde antes de acabar el punto no cuenta.
      if (input.isCharging) {
        input.isCharging = false;
        player.charge = 0;
      }
      if (canServe && !this.wasServing) this.hold ??= this.early;
      if (this.hold && canServe) player.charge = Math.min(1, player.charge + dt / SERVE_CHARGE_TIME);
      else if (canServe && !this.wasServing) player.charge = 0;
    } else if (this.wasServing) player.charge = 0;
    if (!canServe) this.hold = null;
    if (!this.game.pointOver()) this.early = null;
    this.wasServing = serving;
    if (!this.points) this.#aimByPush(player, dt);
    input.aimX = this.aim.x;
    input.aimZ = this.aim.z;
  }

  #aimByPush(player, dt) {
    this.aimHold = Math.max(0, this.aimHold - dt);
    if (this.serving) this.goal = this.#serveGoal(player);
    else {
      this.pushed = { x: 0, z: 0 };
      if (!this.aimHold) this.goal = this.look ? this.#lookGoal() : this.#pushGoal(player);
    }
    const t = 1 - Math.exp(-AIM_SPEED * dt);
    this.aim.x = mix(this.aim.x, this.goal.x, t);
    this.aim.z = mix(this.aim.z, this.goal.z, t);
  }

  // Al sacar no hay que correr: basta un toque hacia donde se quiere. Una vez suelto ya no cambia.
  #serveGoal(player) {
    const { x, z } = this.look ?? { x: this.input.moveX, z: this.input.moveZ };
    if (this.canServe && (x || z)) this.pushed = { x, z };
    return { x: serveBoxOf(player) * SERVE.X + this.pushed.x * SERVE.X_RANGE, z: -SERVE.Z + this.pushed.z * SERVE.Z_RANGE };
  }

  #pushGoal(player) {
    const { moveX, moveZ } = this.input;
    const out = this.input.isCharging && player.charge > PUSH.OUT_CHARGE && EXITS.has(player.shotType);
    return {
      x: moveX ? moveX * (out ? PUSH.X_OUT : PUSH.X) : clamp(-player.pos.x * PUSH.CROSS, -PUSH.X, PUSH.X),
      z: mix(PUSH.Z, moveZ < 0 ? PUSH.Z_DEEP : PUSH.Z_SHORT, Math.abs(moveZ)),
    };
  }

  #lookGoal() {
    const { x, z } = this.look;
    const reach = (v, edge, out) => (v <= LOOK.EDGE ? (v / LOOK.EDGE) * edge : mix(edge, out, (v - LOOK.EDGE) / (1 - LOOK.EDGE)));
    return {
      x: Math.sign(x) * reach(Math.abs(x), LOOK.X, LOOK.X_OUT),
      z: z > 0 ? mix(PUSH.Z, LOOK.Z_SHORT, z) : PUSH.Z + reach(-z, LOOK.Z_DEEP - PUSH.Z, LOOK.Z_OUT - PUSH.Z),
    };
  }
}
