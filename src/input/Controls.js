import { Gamepads, facesOf } from './Gamepads.js';

// Quién lleva a cada jugador y qué hace cada tecla. Con una persona, todo es suyo: el teclado, el ratón y los mandos. Dos
// en el mismo ordenador se reparten el teclado: una juega con la izquierda (y el ratón) y la otra con la derecha. Si hay
// un mando, es de la segunda; si hay dos, uno para cada una.
const SIDES = [
  {
    moves: { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] },
    hits: { Space: 'flat', KeyE: 'lob', KeyF: 'drop', KeyG: 'contrapared' },
    names: { move: 'W A S D', flat: 'Espacio', lob: 'E', drop: 'F', contrapared: 'G' },
  },
  {
    moves: { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] },
    hits: { KeyL: 'flat', KeyK: 'lob', KeyJ: 'drop', KeyI: 'contrapared' },
    names: { move: '← ↑ ↓ →', flat: 'L', lob: 'K', drop: 'J', contrapared: 'I' },
  },
];
const TOUCH_NAMES = { move: 'Dedo', flat: 'GOLPE', lob: 'GLOBO', drop: 'DEJADA', contrapared: 'PARED' };
const MOUSE_HITS = { 0: 'flat', 2: 'lob' };
// Los cuatro botones de la derecha y, para quien apunta con la palanca, los de detrás.
const PAD_HITS = ['flat', 'lob', 'drop', 'contrapared', 'lob', 'flat', 'lob', 'flat'];
export const PAD = { OK: 0, BACK: 1, START: 9 };
// Quien apunta con el ratón puede golpear con el teclado. Si lleva un rato sin moverlo (ms), es que juega solo con teclas.
const MOUSE_STILL = 3000;

export const isMoveKey = (code) => SIDES.some(({ moves }) => moves[code]);
function padNames(pad) {
  const [flat, lob, drop, contrapared] = facesOf(pad);
  return { move: 'Palanca', flat, lob, drop, contrapared };
}

export class Controls {
  // me: tus controles; mate: los de la segunda persona. touching(): si se juega con el dedo. onPad(botón) devuelve si ese
  // botón ya está atendido (en los menús y en la pausa); onPads(lost), al conectar o quitar un mando: lost, si alguien se
  // ha quedado sin el suyo.
  constructor({ me, mate, touching, onPad, onPads }) {
    Object.assign(this, { me, mate, touching });
    this.duo = false;
    this.swapped = false;
    this.keys = new Set();
    this.mouseAt = -MOUSE_STILL;
    // Si lo último que se ha tocado es un mando, los menús se manejan con él. lastPad: cuál.
    this.padInUse = false;
    this.lastPad = null;
    this.pads = new Gamepads({
      onPress: (pad, button) => this.#padDown(pad, button, onPad),
      onRelease: (pad, button) => this.#padPilot(pad).release(`pad${pad.index}.${button}`),
      onChange: () => onPads(this.#dropPads()),
    });
  }

  // Reparte los controles para el partido que empieza. swapped: con los dos lados cambiados.
  split(duo, swapped = false) {
    this.duo = duo;
    this.swapped = swapped;
    const give = (pilot, pad) => Object.assign(pilot, { pad: pad?.index, device: pad ? 'pad' : this.#withoutPad(pilot) });
    if (duo) return [0, 1].forEach((side) => give(this.pilotOf(side), this.#padOf(side)));
    give(this.me, this.padInUse ? this.#padAt(this.lastPad) : null);
    give(this.mate);
  }

  #padAt(at) {
    return this.pads.list.find(({ index }) => index === at);
  }

  #withoutPad(pilot) {
    return pilot === this.me && this.touching() ? 'touch' : 'keys';
  }

  // Quien se queda sin su mando sigue con el teclado o con el dedo. Devuelve si le ha pasado a alguien.
  #dropPads() {
    if (!this.#padAt(this.lastPad)) this.padInUse = false;
    const lost = [this.me, this.mate].filter(({ pad }) => pad !== undefined && !this.#padAt(pad));
    const playing = lost.some(({ device }) => device === 'pad');
    for (const pilot of lost) Object.assign(pilot, { device: this.#withoutPad(pilot), pad: undefined });
    return playing;
  }

  // side: 0, la izquierda del teclado y el ratón; 1, la derecha.
  pilotOf(side) {
    return this.duo && (side === 1) !== this.swapped ? this.mate : this.me;
  }

  // El mando que le toca a cada lado al empezar.
  #padOf(side) {
    const { list } = this.pads;
    return list.length > 1 ? list[side] : list[side - 1];
  }

  // De quién es un mando. Mientras se juega no cambia: si se conecta otro, es de quien no tiene.
  #padPilot({ index }) {
    if (!this.duo) return this.me;
    const people = [this.pilotOf(1), this.pilotOf(0)];
    return people.find((p) => p.pad === index) ?? people.find((p) => p.pad === undefined) ?? people[0];
  }

  // Cómo se llaman los controles con los que está jugando.
  names(pilot) {
    if (pilot.device === 'pad') return padNames(this.#padAt(pilot.pad));
    if (pilot.device === 'touch') return TOUCH_NAMES;
    return SIDES[pilot === this.pilotOf(0) ? 0 : 1].names;
  }

  // Los del mando con el que se manejan los menús, si se usa uno.
  get menuNames() {
    return this.padInUse ? padNames(this.#padAt(this.lastPad)) : null;
  }

  // Y los que le tocan a cada lado cuando juegan dos.
  sideNames(side) {
    const pad = this.#padOf(side);
    if (pad) return padNames(pad);
    return !side && this.touching() ? TOUCH_NAMES : SIDES[side].names;
  }

  // Un texto con los botones entre llaves ('Mantén {flat}'), con el nombre que tienen en su mando.
  padText(text) {
    const names = this.names(this.me);
    return text.replace(/\{(\w+)\}/g, (_, key) => names[key]);
  }

  // Con Shift o Q a la vez, el golpe es otro.
  #variant(type, shift) {
    if (this.keys.has('KeyQ')) return 'contrapared';
    return shift && type === 'flat' ? 'drop' : type;
  }

  keyDown({ code, repeat, shiftKey }) {
    this.keys.add(code);
    this.padInUse = false;
    const side = SIDES.findIndex(({ hits }) => hits[code]);
    if (repeat || side < 0) return;
    const type = SIDES[side].hits[code];
    const pilot = this.pilotOf(side);
    pilot.press(code, side ? type : this.#variant(type, shiftKey), type === 'flat');
    // Quien saca con Espacio y apunta con el ratón sigue apuntando con él.
    const still = pilot.device !== 'mouse' || performance.now() - this.mouseAt > MOUSE_STILL;
    if (pilot.input.isCharging && !pilot.early && still) pilot.device = 'keys';
  }

  keyUp({ code }) {
    this.keys.delete(code);
    for (const pilot of [this.me, this.mate]) pilot.release(code);
  }

  mouseDown({ button, shiftKey }) {
    const type = MOUSE_HITS[button];
    if (!type) return;
    this.#useMouse().press(`mouse${button}`, this.#variant(type, shiftKey), type === 'flat');
  }

  mouseUp({ button }) {
    for (const pilot of [this.me, this.mate]) pilot.release(`mouse${button}`);
  }

  // Adónde apunta el ratón en la pista.
  pointAt(x, z) {
    Object.assign(this.#useMouse().aim, { x, z });
  }

  #useMouse() {
    const pilot = this.pilotOf(0);
    pilot.device = 'mouse';
    this.mouseAt = performance.now();
    this.padInUse = false;
    return pilot;
  }

  #usePad(pad) {
    const pilot = this.#padPilot(pad);
    pilot.device = 'pad';
    pilot.pad = this.lastPad = pad.index;
    this.padInUse = true;
    return pilot;
  }

  #padDown(pad, button, onPad) {
    const pilot = this.#usePad(pad);
    if (!onPad(button) && PAD_HITS[button]) pilot.press(`pad${pad.index}.${button}`, PAD_HITS[button], PAD_HITS[button] === 'flat');
  }

  // Lee los mandos y hacia dónde se mueve cada uno. Hay que llamarlo en cada fotograma.
  read() {
    this.pads.poll();
    for (const pilot of [this.me, this.mate]) {
      pilot.input.moveX = pilot.input.moveZ = 0;
      pilot.look = null;
    }
    SIDES.forEach(({ moves }, side) => {
      for (const code of this.keys) if (moves[code]) this.#push(this.pilotOf(side), ...moves[code]);
    });
    for (const pad of this.pads.list) {
      const { x, z } = this.pads.push(pad);
      const look = this.pads.look(pad);
      if (!x && !z && !look) continue;
      const pilot = this.#usePad(pad);
      this.#push(pilot, x, z);
      pilot.look = look;
    }
  }

  #push({ input }, x, z) {
    input.moveX = Math.min(1, Math.max(-1, input.moveX + x));
    input.moveZ = Math.min(1, Math.max(-1, input.moveZ + z));
  }

  // Hacia dónde se empuja en los menús.
  get menuPush() {
    return this.pads.list.map((pad) => this.pads.push(pad)).find(({ x, z }) => x || z) ?? { x: 0, z: 0 };
  }

  buzz({ device, pad }) {
    if (device === 'pad') this.pads.buzz(pad);
  }

  reset() {
    this.keys.clear();
    this.me.reset();
    this.mate.reset();
  }
}
