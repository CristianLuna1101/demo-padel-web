import { readStore, writeStore } from '../config/options.js';
import { STEPS } from '../game/Lesson.js';

// Primeros pasos: a quien juega por primera vez se le propone aprender lo básico, y una tarjeta explica cada paso.
const KEY = 'padel.guia';
// Si al abrir la página ya hay algo de esto guardado, no es la primera vez.
const PLAYED = ['padel.opciones', 'padel.retos', 'padel.practica', 'padel.torneo', 'padel.copas', 'padel.nivel'];

export class LessonScreen {
  constructor() {
    this.fresh = !readStore(KEY).seen && !PLAYED.some((key) => Object.keys(readStore(key)).length);
    this.shown = '';
    this.card = document.getElementById('lesson');
    this.dots = STEPS.map(() => document.createElement('i'));
    this.card.querySelector('.dots').append(...this.dots);
  }

  // Ya se ha propuesto: no se vuelve a preguntar.
  answered() {
    if (!this.fresh) return;
    this.fresh = false;
    writeStore(KEY, { seen: true });
  }

  // Qué hay que hacer ahora y, tras cada intento, cómo ha ido.
  update({ step, drill, state, lastPoint, bannerText }, touching) {
    const how = drill[touching ? 'touch' : 'desk'];
    const result = state === 'POINT_OVER' ? (lastPoint.winner === 'player' ? 'good' : 'bad') : '';
    const text = result ? bannerText : how;
    const now = `${step} ${result} ${text}`;
    if (now === this.shown) return;
    this.shown = now;
    this.card.querySelector('b').textContent = drill.label;
    const p = this.card.querySelector('p');
    p.textContent = text;
    p.className = result;
    this.dots.forEach((dot, i) => (dot.className = i < step ? 'done' : i === step ? 'now' : ''));
    // En el móvil brilla el botón que hay que usar (ver index.html).
    document.getElementById('hud').dataset.use = drill.spots ? 'move' : 'hit';
  }
}
