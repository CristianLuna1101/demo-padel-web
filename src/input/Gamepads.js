// Mandos. El navegador no avisa cuando se mueve una palanca o se pulsa un botón, así que se leen en cada fotograma. Solo
// los enseña después de que se pulse algo en ellos.
const DEAD = 0.2;
const PRESSED = 0.35;
const STICKS = { MOVE: 0, LOOK: 2 };
const CROSS = { UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const RUMBLE = { duration: 70, weakMagnitude: 0.7, strongMagnitude: 0.35 };
// Cómo se llaman los cuatro botones de la derecha (abajo, derecha, izquierda y arriba) en cada marca.
const FACES = ['A', 'B', 'X', 'Y'];
const MAKERS = [
  { id: /054c|dualsense|dualshock|playstation/i, faces: ['✕', '○', '□', '△'] },
  { id: /057e|nintendo|joy-con/i, faces: ['B', 'A', 'Y', 'X'] },
];

export const facesOf = (pad) => MAKERS.find(({ id }) => id.test(pad?.id))?.faces ?? FACES;

// Fuera de la zona muerta, de 0 a 1 con suavidad; dentro, null.
function stick({ axes }, first) {
  const x = axes[first] ?? 0;
  const z = axes[first + 1] ?? 0;
  const size = Math.hypot(x, z);
  if (size < DEAD) return null;
  const scale = Math.min(1, (size - DEAD) / (1 - DEAD)) / size;
  return { x: x * scale, z: z * scale };
}

export class Gamepads {
  // onPress(mando, botón) y onRelease(mando, botón), con el número del botón; onChange(), al conectar o quitar uno.
  constructor({ onPress, onRelease, onChange }) {
    Object.assign(this, { onPress, onRelease });
    this.list = [];
    this.held = new Map();
    for (const ev of ['gamepadconnected', 'gamepaddisconnected']) {
      globalThis.addEventListener?.(ev, () => {
        this.poll();
        onChange();
      });
    }
  }

  poll() {
    const all = globalThis.navigator?.getGamepads?.() ?? [];
    this.list = [...all].filter((pad) => pad?.connected);
    for (const pad of this.list) {
      const before = this.held.get(pad.index) ?? new Set();
      const now = new Set();
      pad.buttons.forEach((b, i) => (b.pressed || b.value > PRESSED) && now.add(i));
      this.held.set(pad.index, now);
      for (const i of now) if (!before.has(i)) this.onPress(pad, i);
      for (const i of before) if (!now.has(i)) this.onRelease(pad, i);
    }
  }

  // Hacia dónde se empuja la palanca izquierda o la cruceta.
  push(pad) {
    const down = (i) => (pad.buttons[i]?.pressed ? 1 : 0);
    return stick(pad, STICKS.MOVE) ?? { x: down(CROSS.RIGHT) - down(CROSS.LEFT), z: down(CROSS.DOWN) - down(CROSS.UP) };
  }

  // Hacia dónde apunta la palanca derecha, o null si está quieta.
  look(pad) {
    return stick(pad, STICKS.LOOK);
  }

  buzz(index) {
    this.list.find((pad) => pad.index === index)?.vibrationActuator?.playEffect?.('dual-rumble', RUMBLE).catch(() => {});
  }
}
