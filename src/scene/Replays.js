import { PointTape, TAIL } from '../game/PointTape.js';
import { Replay } from './Replay.js';

// Repeticiones: graba cada punto, propone volver a ver los mejores según acaban y guarda el mejor del partido.
const KEY = 'padel.repeticiones';
// Al empezar no se salta: lo que se pulsa en ese instante era todavía para el punto.
const SKIP_AFTER = 0.4;
// Contra la IA se repite solo un punto que lo merezca (ver interest en PointTape.js), y nunca dos casi seguidos. Cuantos
// más puntos pasan sin ninguna repetición, menos hace falta: así salen una o dos por partido en cualquier nivel.
const AUTO = { GAP: 6, WORTH: 0.9, LESS: 0.0125, MIN: 0.65 };
const SERVING = new Set(['SERVE_WAIT', 'FAULT']);
const OVER = new Set(['POINT_OVER', 'MATCH_OVER']);

function read() {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export class Replays {
  constructor(stage) {
    this.replay = new Replay(stage);
    this.tape = new PointTape();
    this.auto = read();
    stage.impacts.onImpact = (...what) => !this.active && this.tape.event(...what);
    this.reset();
  }

  get active() {
    return this.replay.active;
  }

  // Partido nuevo.
  reset() {
    this.tape.clear();
    this.best = null;
    this.since = AUTO.GAP;
    this.done = true;
  }

  toggle() {
    this.auto = !this.auto;
    try {
      localStorage.setItem(KEY, this.auto ? '1' : '0');
    } catch {}
  }

  // Mueve la malla de un jugador y lo apunta en la cinta.
  pose(mesh, ...how) {
    mesh.update(...how);
    this.tape.pose(mesh, ...how);
  }

  // Celebra o lamenta un punto, y lo apunta para que en la repetición haga lo mismo.
  react(mesh, mood, seconds) {
    mesh.react(mood, seconds);
    this.tape.mood(mesh, mood, seconds);
  }

  // Cada fotograma de partido. state y point: estado y último punto (ver MatchManager.js). Poco después de acabar un
  // punto que merece repetirse ya, lo devuelve.
  track(dt, ball, state, point) {
    if (SERVING.has(state)) {
      if (this.tape.frames.length || this.tape.events.length) this.tape.clear();
      this.done = false;
      return null;
    }
    if (this.done) return null;
    this.tape.frame(dt, ball);
    if (!OVER.has(state)) return null;
    this.tape.endAt ??= this.tape.time;
    if (this.tape.time - this.tape.endAt < TAIL) return null;
    this.done = true;
    const clip = this.tape.cut(point);
    if (clip.interest >= (this.best?.interest ?? 0)) this.best = clip;
    this.since++;
    const worth = Math.max(AUTO.MIN, AUTO.WORTH - AUTO.LESS * this.since);
    if (!this.auto || state !== 'POINT_OVER' || this.since <= AUTO.GAP || clip.interest < worth) return null;
    this.since = 0;
    return clip;
  }

  play(clip, onEnd) {
    this.replay.play(clip, onEnd);
  }

  update(dt) {
    this.replay.update(dt);
  }

  skip() {
    if (this.replay.shown >= SKIP_AFTER) this.replay.stop();
  }

  // Se deja a medias porque se cambia de pantalla.
  cancel() {
    this.replay.onEnd = null;
    this.replay.stop();
  }
}
