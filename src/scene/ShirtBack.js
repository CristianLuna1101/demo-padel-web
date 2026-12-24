import * as THREE from 'three';
import { cssColor, shirtNumber } from '../config/look.js';

// Nombre y número en la espalda: un trozo de tela del color de la camiseta, con el texto pintado, pegado al tronco.
// Medidas del modelo (tools/modelos/build-jugador.mjs): radio de la camiseta a cada altura, franja y fondo respecto al ancho.
const SHIRT = [[1.08, 0.155], [1.18, 0.165], [1.3, 0.19], [1.38, 0.206], [1.435, 0.197], [1.475, 0.168]];
const STRIPE = { BOTTOM: 1.172, TOP: 1.267 };
const DEPTH = 0.62;
const TORSO_Y = 0.95;

// Trozo de espalda que cubre (m). GAP lo separa lo justo de la camiseta y de la franja.
const CLOTH = { BOTTOM: 1.1, TOP: 1.462, HALF: 0.15, GAP: 0.011 };
const GRID = { X: 14, Y: 10 };
const PIXELS = 1000;
const WIDTH = CLOTH.HALF * 2 * PIXELS;
const HEIGHT = (CLOTH.TOP - CLOTH.BOTTOM) * PIXELS;

// Letra de cada texto: altura de las mayúsculas, dónde apoya y ancho máximo (m).
const NAME = { cap: 0.036, base: 1.399, width: 0.262 };
const NUMBER = { cap: 0.19, base: 1.188, width: 0.22 };
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const CAP_HEIGHT = 0.72;
// Lo más que se estrecha una letra; a partir de ahí se hace más pequeña.
const NARROWEST = 0.72;

const WHITE = '#f4f4f4';
const DARK = '#15181d';
// A partir de esta luminosidad de la camiseta se lee mejor en oscuro.
const LIGHT = 0.3;

function radiusAt(y) {
  const i = Math.max(1, SHIRT.findIndex(([h]) => h >= y));
  const [[y0, r0], [y1, r1]] = [SHIRT[i - 1], SHIRT[i]];
  return { r: r0 + ((y - y0) / (y1 - y0)) * (r1 - r0), slope: (r1 - r0) / (y1 - y0) };
}

let cloth = null;
function buildCloth() {
  const position = [];
  const normal = [];
  const uv = [];
  const index = [];
  const n = new THREE.Vector3();
  for (let j = 0; j <= GRID.Y; j++) {
    const v = j / GRID.Y;
    const y = CLOTH.BOTTOM + v * (CLOTH.TOP - CLOTH.BOTTOM);
    const { r, slope } = radiusAt(y);
    const R = r + CLOTH.GAP;
    for (let i = 0; i <= GRID.X; i++) {
      const u = i / GRID.X;
      const x = (u * 2 - 1) * CLOTH.HALF;
      const z = DEPTH * Math.sqrt(R * R - x * x);
      position.push(x, y - TORSO_Y, z);
      n.set(x, -R * slope, z / (DEPTH * DEPTH)).normalize();
      normal.push(n.x, n.y, n.z);
      uv.push(u, v);
      if (i === GRID.X || j === GRID.Y) continue;
      const a = j * (GRID.X + 1) + i;
      const b = a + GRID.X + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const tint = new THREE.Color();
function inkOn(shirt) {
  tint.set(shirt);
  return 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b > LIGHT ? DARK : WHITE;
}

// Escribe centrado y apoyado en su altura, más estrecho o más pequeño si no cabe. El borde del color de la camiseta
// lo separa de la franja.
function write(ctx, text, { cap, base, width }, ink, edge) {
  const size = (cap / CAP_HEIGHT) * PIXELS;
  ctx.font = `900 ${size}px ${FONT}`;
  const fit = Math.min(1, (width * PIXELS) / ctx.measureText(text).width);
  const small = Math.min(1, fit / NARROWEST);
  ctx.save();
  ctx.translate(WIDTH / 2, (CLOTH.TOP - base) * PIXELS);
  ctx.scale(fit, small);
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = edge;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = ink;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export class ShirtBack {
  // torso: el hueso del tronco del jugador.
  constructor(torso) {
    this.torso = torso;
    this.mesh = null;
    this.printed = '';
  }

  // look: aspecto con `name` (lo que se lee encima del número). stripe: color de la franja, si lleva.
  print(look, shirt, stripe = null) {
    const name = (look.name ?? '').toLocaleUpperCase('es');
    const number = shirtNumber(look);
    const wanted = JSON.stringify([name, number, shirt, stripe]);
    if (wanted === this.printed) return;
    this.printed = wanted;
    const blank = !name && !number;
    if (blank && !this.mesh) return;
    if (!this.mesh) this.#build();
    this.mesh.visible = !blank;
    if (!blank) this.#paint(name, number, shirt, stripe);
  }

  #build() {
    const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
    this.ctx = canvas.getContext('2d');
    this.ctx.textAlign = 'center';
    this.ctx.lineJoin = 'round';
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh((cloth ??= buildCloth()), new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.7 }));
    this.mesh.name = 'dorsal';
    this.torso.add(this.mesh);
  }

  #paint(name, number, shirt, stripe) {
    const { ctx } = this;
    const edge = cssColor(shirt);
    const ink = inkOn(shirt);
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    if (stripe !== null) {
      ctx.fillStyle = cssColor(stripe);
      ctx.fillRect(0, (CLOTH.TOP - STRIPE.TOP) * PIXELS, WIDTH, (STRIPE.TOP - STRIPE.BOTTOM) * PIXELS);
    }
    if (number) write(ctx, number, NUMBER, ink, edge);
    if (name) write(ctx, name, NAME, ink, edge);
    this.texture.needsUpdate = true;
  }
}
