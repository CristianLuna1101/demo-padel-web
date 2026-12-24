import { DRILLS, MACHINE_POS, Practice } from './Practice.js';

// Primeros pasos: lo justo para empezar a jugar, en la pista y en un minuto. Es una práctica que cambia de ejercicio
// cuando el anterior sale bien (`need` veces). Quien no lo consigue tras unos intentos sigue adelante: nadie se atasca.
const TRIES = 5;
const RESULT = { move: '¡Bien! Ahora a este otro', more: '¡Bien! Otra vez', done: '¡Eso es!', stuck: 'Ya te saldrá. Seguimos' };

// spots: círculos a los que hay que llegar. El resto, como en los ejercicios de la práctica.
export const STEPS = [
  {
    label: 'Muévete',
    desk: 'Ve hasta el círculo verde con W, A, S y D o con las flechas.',
    touch: 'Ve hasta el círculo verde: arrastra el dedo por la mitad izquierda de la pantalla.',
    pad: 'Ve hasta el círculo verde con la palanca izquierda.',
    spots: [{ x: 2.4, z: 5.4, r: 0.9 }, { x: -2.4, z: 7.4, r: 0.9 }],
    need: 2,
  },
  {
    ...DRILLS.golpe,
    label: 'Golpea',
    desk: 'Colócate en el círculo que sale en el suelo. Mantén pulsado el clic y suéltalo cuando te llegue la bola. El ratón apunta.',
    touch: 'Colócate en el círculo que sale en el suelo. Mantén GOLPE y suéltalo cuando te llegue la bola.',
    pad: 'Colócate en el círculo que sale en el suelo. Mantén {flat} y suéltalo cuando te llegue la bola. La palanca derecha apunta.',
    feed: () => ({ x: (Math.random() - 0.5) * 2, z: 5.2, t: 1.35 }),
    target: () => null,
    need: 2,
  },
  {
    ...DRILLS.pared,
    label: 'Usa el cristal',
    desk: 'En el pádel la bola sigue viva al rebotar en el cristal. Déjala pasar y golpéala cuando vuelva.',
    touch: 'En el pádel la bola sigue viva al rebotar en el cristal. Déjala pasar y golpéala cuando vuelva.',
    pad: 'En el pádel la bola sigue viva al rebotar en el cristal. Déjala pasar y golpéala cuando vuelva.',
    target: () => null,
    need: 1,
  },
  {
    ...DRILLS.saque,
    label: 'Saca',
    desk: 'Mantén pulsado el clic y suelta. Cuanto más aguantes, más rápido va, pero también es más fácil fallar.',
    touch: 'Mantén SAQUE y suelta. Cuanto más aguantes, más rápido va, pero también es más fácil fallar.',
    pad: 'Mantén {flat} y suelta. Cuanto más aguantes, más rápido va, pero también es más fácil fallar.',
    target: () => null,
    need: 1,
  },
];

export class Lesson extends Practice {
  constructor() {
    super('golpe');
    this.id = null;
    this.step = 0;
    this.done = 0;
    this.tries = 0;
    this.finished = false;
    this.drill = STEPS[0];
  }

  // Tras cada bola: repite, pasa al ejercicio siguiente o termina.
  prepareServe(ball, teams, again = false) {
    if (this.done >= this.drill.need || this.tries >= TRIES) {
      this.step++;
      this.done = this.tries = 0;
      if (this.step === STEPS.length) {
        this.finished = true;
        return;
      }
      this.drill = STEPS[this.step];
    }
    if (!this.drill.spots) return super.prepareServe(ball, teams, again);
    this.target = this.drill.spots[this.done];
    this.state = 'MOVE';
    this.stateTimer = 0;
    this.bannerText = '';
    ball.active = false;
    Object.assign(ball.pos, MACHINE_POS);
  }

  update(dt, ball, physEvents, playerHit, aiHit, teams) {
    if (this.finished) return;
    if (this.state !== 'MOVE') return super.update(dt, ball, physEvents, playerHit, aiHit, teams);
    const { pos } = teams.player[0];
    if (Math.hypot(pos.x - this.target.x, pos.z - this.target.z) <= this.target.r) this.result(true);
  }

  result(ok, text) {
    this.tries++;
    if (ok) this.done++;
    const last = this.done >= this.drill.need || this.tries >= TRIES;
    super.result(ok, ok ? RESULT[last ? 'done' : this.drill.spots ? 'move' : 'more'] : last ? RESULT.stuck : text);
  }
}
