import { SERVE_SAFE_POWER } from '../game/Serve.js';
import { KILL, REMATE_CHARGE } from '../game/ShotPlanner.js';

// Barra de fuerza de los golpes y del saque. Las dos marcas dicen desde dónde una bola alta es un remate y desde dónde
// busca salir por 3.
export class ChargeBar {
  constructor(el) {
    this.el = el;
    this.fill = el.appendChild(document.createElement('i'));
    for (const at of [REMATE_CHARGE, KILL.CHARGE]) el.appendChild(document.createElement('b')).style.left = `${at * 100}%`;
    el.style.setProperty('--safe', `${SERVE_SAFE_POWER * 100}%`);
  }

  // charge: de 0 a 1. serve: si es la fuerza del saque.
  set(charge, serve) {
    const pct = Math.round(charge * 100);
    if (pct === this.pct && serve === this.serve) return;
    Object.assign(this, { pct, serve });
    this.fill.style.width = `${pct}%`;
    this.el.classList.toggle('active', pct > 0);
    this.el.classList.toggle('serve', serve);
  }
}
