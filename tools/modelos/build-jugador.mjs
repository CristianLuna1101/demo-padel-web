// Genera assets/modelos/jugador.glb: jugador con esqueleto, pala en la mano derecha y animaciones
// (parado, carrera, golpes y gestos), comprimido con meshoptimizer. Uso: cd tools/modelos && npm i && npm run build
// El cuerpo va en piezas sueltas (peinados, gorras, faldas...): el juego junta las del aspecto elegido y les da color
// (src/scene/PlayerMesh.js, src/config/look.js).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, prune, resample, quantize, reorder, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
      this.onloadend?.();
    });
  }
};

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../assets/modelos/jugador.glb');

// ---------- Esqueleto (mismas medidas que el muñeco anterior para que la pala llegue igual a la bola) ----------
const PELVIS_Y = 0.95;
const B = {};
function bone(name, parent, x, y, z = 0) {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  if (parent) B[parent].add(b);
  B[name] = b;
  return b;
}
bone('root', null, 0, 0);
bone('pelvis', 'root', 0, PELVIS_Y);
bone('torso', 'pelvis', 0, 0);
bone('head', 'torso', 0, 0.62);
bone('shoulderL', 'torso', -0.22, 0.46);
bone('elbowL', 'shoulderL', 0, -0.3);
bone('handL', 'elbowL', 0, -0.28);
bone('shoulderR', 'torso', 0.22, 0.46);
bone('elbowR', 'shoulderR', 0, -0.3);
bone('handR', 'elbowR', 0, -0.28);
bone('thighL', 'pelvis', -0.1, -0.03);
bone('kneeL', 'thighL', 0, -0.45);
bone('thighR', 'pelvis', 0.1, -0.03);
bone('kneeR', 'thighR', 0, -0.45);
const BONES = Object.values(B);
const IDX = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

// ---------- Geometría con pesos ----------
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function skin(geo, weightFn) {
  for (const name of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(name)) geo.deleteAttribute(name);
  const pos = geo.attributes.position;
  const si = new Uint16Array(pos.count * 4);
  const sw = new Float32Array(pos.count * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const w = weightFn(v).filter(([, wt]) => wt > 1e-3).slice(0, 4);
    const total = w.reduce((s, [, wt]) => s + wt, 0);
    w.forEach(([name, wt], j) => {
      si[i * 4 + j] = IDX[name];
      sw[i * 4 + j] = wt / total;
    });
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}
const rigid = (name) => () => [[name, 1]];
const blend = (a, b, t) => [[a, 1 - t], [b, t]];

// LatheGeometry necesita el perfil de abajo arriba para que las caras miren hacia fuera.
function lathe(profile, segments = 14, zScale = 1) {
  if (profile[0][1] > profile[profile.length - 1][1]) profile = [...profile].reverse();
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.scale(1, 1, zScale);
  return g;
}
const at = (g, x, y, z = 0) => g.translate(x, y, z);

// Cada pieza es una malla con su nombre. Al jugar se ven unas u otras según el aspecto.
const parts = {};
const add = (piece, geo, wfn) => (parts[piece] ??= []).push(skin(geo, wfn));

// Tronco: la camiseta va por fuera y tapa la cintura. Abajo sigue a la pelvis (y un poco a los muslos, que la empujan al
// correr) y arriba al torso.
const torsoW = (v) => blend('pelvis', 'torso', smooth(0.97, 1.1, v.y));
const DEPTH = 0.62;
const HEM = { y: 0.915, depth: 0.71, push: 0.3 };
const TORSO = [[0.186, HEM.y], [0.1845, 0.935], [0.174, 1.0], [0.16, 1.08], [0.165, 1.18], [0.19, 1.3], [0.206, 1.38], [0.197, 1.435], [0.168, 1.475], [0.12, 1.5], [0.07, 1.513]];
{
  // El bajo dobla hacia dentro hasta la cintura, para que la tela tenga grosor y desde abajo no se vea el hueco. Es más
  // hondo que el resto: la cadera cabe holgada.
  const g = lathe([[0.142, HEM.y + 0.04], [0.18, HEM.y - 0.003], ...TORSO, [0.0, 1.517]], 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * lerp(HEM.depth, DEPTH, smooth(HEM.y, 1.08, p.getY(i))));
  add('camiseta', smoothed(g), (v) => {
    if (v.y > 0.97) return torsoW(v);
    const push = HEM.push * smooth(0.97, HEM.y, v.y);
    const right = smooth(-0.1, 0.1, v.x);
    return [['pelvis', 1 - push], ['thighL', push * (1 - right)], ['thighR', push * right]];
  });
}
add('franja', lathe([[0.1665, 1.172], [0.171, 1.18], [0.186, 1.26], [0.181, 1.267]], 18, 0.63), torsoW);
add('blanco', lathe([[0.062, 1.49], [0.068, 1.505], [0.062, 1.52]], 14, 0.9), rigid('torso'));
add('piel', at(new THREE.CylinderGeometry(0.048, 0.055, 0.14, 12), 0, 1.56), (v) => blend('torso', 'head', smooth(1.53, 1.6, v.y)));

// ---------- Cabeza (mira hacia -Z) ----------
const H = 1.68;
const SKULL = { x: 0.1121, y: 0.1298, z: 0.1204 };
const head = rigid('head');
add('piel', at(new THREE.SphereGeometry(0.118, 18, 14).scale(0.95, 1.1, 1.02), 0, H), head);
for (const x of [-1, 1]) {
  add('piel', at(new THREE.SphereGeometry(0.026, 8, 6).scale(0.5, 1, 0.8), x * 0.112, H - 0.01), head);
  add('blanco', at(new THREE.SphereGeometry(0.0185, 10, 8).scale(1, 1.12, 0.42).rotateY(-x * 0.36), x * 0.0405, H + 0.018, -0.1105), head);
  add('ojos', at(new THREE.SphereGeometry(0.0108, 8, 6).scale(1, 1.15, 0.5).rotateY(-x * 0.36), x * 0.0395, H + 0.017, -0.1185), head);
  add('cejas', at(new THREE.CapsuleGeometry(0.0046, 0.027, 3, 6).rotateZ(Math.PI / 2 - x * 0.04).rotateY(-x * 0.4), x * 0.043, H + 0.0495, -0.1095), head);
}
add('piel', at(new THREE.SphereGeometry(0.0165, 8, 6).scale(0.85, 1.05, 1.2), 0, H - 0.014, -0.122), head);
add('boca', at(new THREE.TorusGeometry(0.03, 0.0042, 5, 10, 1.7).rotateZ(-Math.PI / 2 - 0.85).scale(1, 0.8, 1).rotateX(-0.28), 0, H - 0.031, -0.1105), head);

// Capa sobre el cráneo: cubre desde la coronilla hasta el ángulo que diga `edge(vuelta)` (vuelta: 0 delante, 1 detrás),
// con el grosor que diga `thick(vuelta, altura, x)`. En el borde se mete en la cabeza para que no se vea hueco.
function shell({ edge, thick, from = 0, cols = 28, rows = 9, sweep = Math.PI }) {
  const pos = [], index = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const a = ((c / cols) * 2 - 1) * sweep;
      const turn = Math.abs(a) / Math.PI;
      const start = typeof from === 'function' ? from(turn) : from;
      const v = r / rows;
      const th = start + (edge(turn) - start) * v;
      const dir = new THREE.Vector3(Math.sin(a) * Math.sin(th), Math.cos(th), -Math.cos(a) * Math.sin(th));
      const fade = (from ? Math.min(1, v * 5) : 1) * Math.sqrt(Math.max(0, 1 - v ** 5));
      const t = -0.003 + (thick(turn, SKULL.y * dir.y, a, th) + 0.003) * fade;
      pos.push(dir.x * (SKULL.x + t), H + dir.y * (SKULL.y + t), dir.z * (SKULL.z + t));
      if (r < rows && c < cols) {
        const i = r * (cols + 1) + c;
        index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return smoothed(g);
}
// Une los vértices repetidos (costura y coronilla) para que la luz no marque la junta.
function smoothed(g) {
  for (const n of Object.keys(g.attributes)) if (n !== 'position') g.deleteAttribute(n);
  const m = mergeVertices(g, 1e-5);
  m.computeVertexNormals();
  return m;
}
const deg = (d) => (d * Math.PI) / 180;
// Línea del pelo: frente, lados (por encima de las orejas) y nuca, en grados desde la coronilla.
const hairline = (front, side, back) => (t) => deg(t < 0.5 ? lerp(front, side, smooth(0.12, 0.5, t)) : lerp(side, back, smooth(0.5, 0.85, t)));
// Con la gorra puesta el pelo se aplasta de la cinta hacia arriba y en las sienes.
const CAP_LINE = 0.052;
const underCap = (thick) => (t, y, a, th) => lerp(0.004, lerp(thick(t, y, a, th), 0.002, smooth(CAP_LINE - 0.055, CAP_LINE - 0.012, y)), smooth(0.3, 0.55, t));

// Tubo que se estrecha: coleta y mechones.
function tail(points, radii, segments = 12, sides = 9) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, segments, 1, sides);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const c = curve.getPointAt(i / segments);
    const f = (i / segments) * (radii.length - 1);
    const k = Math.min(radii.length - 2, Math.floor(f));
    const r = lerp(radii[k], radii[k + 1], f - k);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  return smoothed(g);
}

const HAIR = {
  rapado: { edge: hairline(56, 80, 116), thick: () => 0.006 },
  corto: {
    edge: hairline(52, 82, 122),
    // Más volumen en el flequillo, peinado hacia un lado.
    thick: (t, y, a, th) => 0.018 + 0.016 * smooth(0.5, 0.05, t) * smooth(0.15, 0.75, th) * (1 + 0.4 * Math.sin(a)),
  },
  rizado: {
    edge: hairline(50, 92, 128),
    cols: 40, rows: 15,
    thick: (t, y, a, th) => 0.043 + 0.0075 * smooth(0, 0.35, th) * (Math.sin(a * 11 + Math.sin(th * 7) * 1.4) * Math.sin(th * 13) + 0.5 * Math.sin(a * 6 - th * 9)),
  },
  melena: { edge: hairline(47, 104, 132), thick: (t, y) => 0.017 + 0.008 * smooth(0.02, -0.08, y) * smooth(0.25, 0.5, t) },
  // Para la coleta y el moño. Con gorra se ve igual que el corto.
  recogido: { edge: hairline(46, 82, 124), thick: () => 0.0125 },
};
for (const [name, h] of Object.entries(HAIR)) {
  add(`pelo_${name}`, shell(h), head);
  if (name !== 'recogido') add(`pelo_${name}_gorra`, shell({ ...h, from: (t) => Math.min(h.edge(t) - 0.05, deg(63)), rows: Math.ceil((h.rows ?? 9) * 0.6), thick: underCap(h.thick) }), head);
}
// Lo que cuelga por detrás se ve igual con gorra que sin ella, menos la coleta y el moño si va hacia atrás: la visera
// los obliga a ir en la nuca.
{
  // Melena: cae hasta los hombros por detrás y por los lados del cuello.
  const pos = [], index = [], cols = 20, rows = 10;
  for (const [layer, inset] of [[0, 0], [1, 0.022]]) {
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const a = lerp(-0.6, 0.6, c / cols) * Math.PI;
        const v = r / rows;
        const side = Math.abs(c / cols - 0.5) * 2;
        const y = lerp(0.07, -0.235 + 0.035 * side ** 3, v);
        const wave = 0.0035 * Math.sin(a * 9) * v;
        const rad = lerp(0.098, 0.139, smooth(0, 0.42, v)) + wave - inset * smooth(0, 0.3, v) - 0.012 * smooth(0.8, 1, v) - 0.013 * smooth(0.8, 1, side);
        pos.push(Math.sin(a) * rad * lerp(1, 0.95, v), H + y, Math.cos(a) * rad * 1.06);
        if (r < rows && c < cols) {
          const i = layer * (rows + 1) * (cols + 1) + r * (cols + 1) + c;
          const q = [i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2];
          index.push(...(layer ? q.reverse() : q));
        }
      }
    }
  }
  // Bordes entre la capa de fuera y la de dentro.
  const at2 = (layer, r, c) => layer * (rows + 1) * (cols + 1) + r * (cols + 1) + c;
  for (let c = 0; c < cols; c++) index.push(at2(0, rows, c), at2(1, rows, c), at2(0, rows, c + 1), at2(0, rows, c + 1), at2(1, rows, c), at2(1, rows, c + 1));
  for (let r = 0; r < rows; r++) {
    index.push(at2(0, r, 0), at2(1, r, 0), at2(0, r + 1, 0), at2(0, r + 1, 0), at2(1, r, 0), at2(1, r + 1, 0));
    index.push(at2(0, r, cols), at2(0, r + 1, cols), at2(1, r, cols), at2(1, r, cols), at2(0, r + 1, cols), at2(1, r + 1, cols));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  add('melena', smoothed(g), head);
}
add('coleta', tail([[0, H + 0.035, 0.122], [0, H + 0.06, 0.17], [0, H + 0.03, 0.212], [0, H - 0.06, 0.222], [0, H - 0.16, 0.2], [0, H - 0.215, 0.205]], [0.016, 0.022, 0.034, 0.036, 0.026, 0.004]), head);
add('mono', at(new THREE.SphereGeometry(0.047, 14, 10).scale(1, 0.92, 0.86), 0, H + 0.052, 0.158), head);
add('goma', at(new THREE.TorusGeometry(0.0205, 0.0065, 6, 12).rotateX(0.55), 0, H + 0.052, 0.143), head);
add('coleta_nuca', tail([[0, H - 0.04, 0.108], [0, H - 0.036, 0.15], [0, H - 0.062, 0.184], [0, H - 0.13, 0.196], [0, H - 0.21, 0.18], [0, H - 0.26, 0.186]], [0.016, 0.022, 0.034, 0.036, 0.026, 0.004]), head);
add('mono_nuca', at(new THREE.SphereGeometry(0.043, 14, 10).scale(1, 0.9, 0.86), 0, H - 0.032, 0.146), head);
add('goma_nuca', at(new THREE.TorusGeometry(0.0205, 0.0065, 6, 12), 0, H - 0.038, 0.131), head);

add('barba', shell({ sweep: Math.PI * 0.5, cols: 22, rows: 7, from: (t) => deg(lerp(118, 88, smooth(0.13, 0.42, t))), edge: () => deg(158), thick: () => 0.011 }), head);
add('barba', at(new THREE.TorusGeometry(0.05, 0.0066, 6, 12, 1.24).rotateZ(Math.PI / 2 - 0.62).scale(1, 0.55, 1), 0, H - 0.0655, -0.1165), head);

// Gorra, visera y cinta. La gorra deja fuera la nuca; la visera y la cinta van por encima del pelo.
const CROWN = { x: 0.1237, y: 0.1275, z: 0.1326, up: 0.037, edge: Math.PI / 2.1 };
const brim = (tilt = 0.16) => at(new THREE.CylinderGeometry(0.104, 0.104, 0.011, 20, 1, false, Math.PI / 2, Math.PI).scale(1, 1, 1.3).rotateX(-tilt), 0, H + 0.056, -0.098);
add('gorra', at(new THREE.SphereGeometry(1, 20, 9, 0, Math.PI * 2, 0, CROWN.edge).scale(CROWN.x, CROWN.y, CROWN.z), 0, H + CROWN.up), head);
add('gorra', brim(), head);
add('gorra_boton', at(new THREE.SphereGeometry(0.013, 8, 6).scale(1, 0.6, 1), 0, H + 0.165), head);
// Trozo de la copa entre dos ángulos desde lo alto, que pueden cambiar con la vuelta. Los bordes llegan hasta el
// cráneo para que no se vea hueco.
function crown({ from, to, sweep = Math.PI, cols, rows }) {
  const pos = [], index = [];
  for (let r = -1; r <= rows + 1; r++) {
    for (let c = 0; c <= cols; c++) {
      const a = ((c / cols) * 2 - 1) * sweep;
      const turn = Math.abs(a) / Math.PI;
      const th = lerp(from(turn), to(turn), Math.min(1, Math.max(0, r / rows)));
      const p = [Math.sin(a) * Math.sin(th) * CROWN.x, CROWN.up + Math.cos(th) * CROWN.y, -Math.cos(a) * Math.sin(th) * CROWN.z];
      const k = r < 0 || r > rows ? 1 / Math.hypot(p[0] / SKULL.x, p[1] / SKULL.y, p[2] / SKULL.z) : 1;
      pos.push(p[0] * k, H + p[1] * k, p[2] * k);
      if (r <= rows && c < cols) {
        const i = (r + 1) * (cols + 1) + c;
        index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return smoothed(g);
}
// Gorra hacia atrás: la visera cae por la nuca y en la frente queda el hueco redondo con su tira.
const HOLE = { half: 0.2, top: deg(54), strap: deg(75) };
add('gorra_atras', crown({ from: () => 0, to: (t) => lerp(CROWN.edge, HOLE.top, Math.sqrt(Math.max(0, 1 - (t / HOLE.half) ** 2))), cols: 50, rows: 7 }), head);
add('gorra_atras', crown({ from: () => HOLE.strap, to: () => CROWN.edge, sweep: Math.PI * (HOLE.half + 0.02), cols: 12, rows: 1 }), head);
add('gorra_atras', brim(0.3).rotateY(Math.PI), head);
const HAIR_ROOM = 0.0235;
function band(y0, y1, extra) {
  const pos = [], index = [], cols = 32;
  const rings = [[y0, -0.004], [y0, extra], [(y0 + y1) / 2, extra + 0.0025], [y1, extra], [y1, -0.004]];
  rings.forEach(([y, e], r) => {
    for (let c = 0; c <= cols; c++) {
      const a = ((c / cols) * 2 - 1) * Math.PI;
      const room = lerp(0.004, HAIR_ROOM, smooth(0.1, 0.42, Math.abs(a) / Math.PI));
      const k = Math.sqrt(1 - (y / SKULL.y) ** 2);
      const out = e < 0 ? e : e + room;
      pos.push(Math.sin(a) * (SKULL.x * k + out), H + y, -Math.cos(a) * (SKULL.z * k + out));
      if (r < rings.length - 1 && c < cols) {
        const i = r * (cols + 1) + c;
        index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index.reverse());
  return smoothed(g);
}
add('visera', band(0.044, 0.074, 0.002), head);
add('visera', brim(), head);
add('cinta', band(0.05, 0.079, 0.002), head);

// ---------- Gafas: montura y cristales por separado, para darles color ----------
// Algo plano se curva para que siga la cara. from: lo que se separa de la piel; thick: grosor.
function curved(g, from) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const out = from + p.getZ(i);
    const x = -p.getX(i);
    p.setXYZ(i, x, H + p.getY(i), -(SKULL.z + out) * Math.sqrt(1 - (x / (SKULL.x + out)) ** 2));
  }
  return smoothed(g);
}
const worn = (shape, from, thick, curveSegments = 2) => curved(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments }), from);
// Tira de lado a lado entre dos alturas, por columnas para que no corte la curva de la cara.
function strip(low, high, from, thick) {
  const g = new THREE.BoxGeometry(0.206, 1, thick, 24, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), lerp(low(p.getX(i)), high(p.getX(i)), p.getY(i) + 0.5), p.getZ(i) + thick / 2);
  return curved(g, from);
}
// Polígono con las esquinas redondeadas.
function rounded(points, r) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    const toward = ([a, b]) => {
      const k = Math.min(0.5, r / Math.hypot(a - x, b - y));
      return [lerp(x, a, k), lerp(y, b, k)];
    };
    const from = toward(points.at(i - 1));
    if (i) shape.lineTo(...from);
    else shape.moveTo(...from);
    shape.quadraticCurveTo(x, y, ...toward(points[(i + 1) % points.length]));
  });
  return shape;
}
const circle = (x, y, r) => new THREE.Shape().absarc(x, y, r, 0, Math.PI * 2);
const star = (x, y, r) => rounded(Array.from({ length: 10 }, (_, i) => {
  const [a, k] = [(i * Math.PI) / 5 + Math.PI / 2, i % 2 ? r * 0.53 : r];
  return [x + Math.cos(a) * k, y + Math.sin(a) * k];
}), 0.004);
// Montura alrededor de un cristal: el contorno de fuera con el hueco del de dentro.
function rim(outer, inner) {
  outer.holes.push(inner);
  return outer;
}
const LENS = { FROM: 0.0145, THICK: 0.003 };
const RIM = { FROM: 0.0135, THICK: 0.006 };
const EYE_Y = 0.016;
// Forma de cada cristal (s: lado; grow: cuánto se agranda para la montura) y lo que las une por encima de la nariz.
const FRAMES = {
  sol: { grow: 0.0055, bridge: 0.007, shape: (s, g) => rounded([[0.013 - g, 0.036 + g], [0.077 + g, 0.04 + g], [0.068 + g * 0.8, -0.006 - g], [0.021 - g * 0.8, -0.006 - g]].map(([x, y]) => [x * s, y]), 0.013) },
  redondas: { grow: 0.0036, bridge: 0.004, round: 9, shape: (s, g) => circle(s * 0.042, EYE_Y, 0.0265 + g) },
  estrella: { grow: 0.0065, bridge: 0.007, shape: (s, g) => star(s * 0.0455, EYE_Y - 0.001, 0.036 + g) },
};
const temple = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.1, 0.028, -0.0745], [0.1205, 0.027, -0.035], [0.1245, 0.022, 0.012], [0.121, -0.004, 0.03]].map(([x, y, z]) => new THREE.Vector3(x * s, H + y, z))), 5, 0.0034, 4);
for (const [name, { grow, bridge, round, shape }] of Object.entries(FRAMES)) {
  for (const s of [-1, 1]) {
    add(`gafas_${name}_cristal`, worn(shape(s, 0), LENS.FROM, LENS.THICK, round), head);
    add(`gafas_${name}`, worn(rim(shape(s, grow), shape(s, 0)), RIM.FROM, RIM.THICK, round), head);
    add(`gafas_${name}`, temple(s), head);
    // Del cristal a la patilla.
    add(`gafas_${name}`, worn(rounded([[0.066, 0.033], [0.102, 0.0315], [0.102, 0.0235], [0.066, 0.022]].map(([x, y]) => [x * s, y]), 0.002), RIM.FROM, 0.004), head);
  }
  add(`gafas_${name}`, worn(rounded([[-0.02, 0.026 + bridge / 2], [0.02, 0.026 + bridge / 2], [0.02, 0.026 - bridge / 2], [-0.02, 0.026 - bridge / 2]], 0.001), RIM.FROM, 0.005), head);
}
// Las deportivas son un solo cristal de lado a lado, con la barra de la montura por arriba.
{
  const nose = (x) => smooth(0.03, 0.008, Math.abs(x)) * 0.02;
  const low = (x) => lerp(-0.014, 0.014, smooth(0.06, 0.103, Math.abs(x))) + nose(x);
  const high = (x) => 0.041 - 0.006 * smooth(0.05, 0.103, Math.abs(x));
  add('gafas_deporte_cristal', strip(low, high, LENS.FROM, LENS.THICK), head);
  add('gafas_deporte', strip((x) => high(x) - 0.001, (x) => high(x) + 0.0085, RIM.FROM, RIM.THICK), head);
  for (const s of [-1, 1]) add('gafas_deporte', temple(s), head);
}

// ---------- Brazos: el codo dobla con mezcla suave de pesos ----------
for (const [side, x] of [['L', -0.22], ['R', 0.22]]) {
  const sh = `shoulder${side}`, el = `elbow${side}`, ha = `hand${side}`;
  const armW = (v) => blend(sh, el, smooth(1.15, 1.07, v.y));
  const shoulderW = (v) => blend('torso', sh, smooth(1.47, 1.4, v.y));
  add('piel', at(lathe([[0, 1.43], [0.046, 1.42], [0.05, 1.33], [0.045, 1.2], [0.04, 1.11], [0.041, 1.0], [0.034, 0.88], [0.03, 0.86], [0, 0.855]], 12), x, 0), armW);
  add('piel', at(new THREE.SphereGeometry(0.044, 10, 8).scale(0.85, 1.2, 1), x, 0.82), rigid(ha));
  add('manga', at(lathe([[0, 1.487], [0.026, 1.483], [0.047, 1.467], [0.059, 1.437], [0.0625, 1.4], [0.062, 1.325], [0.057, 1.314], [0, 1.31]], 14), x, 0), shoulderW);
  add('hombro', at(lathe([[0, 1.475], [0.026, 1.471], [0.044, 1.456], [0.0545, 1.428], [0.056, 1.4], [0.0495, 1.33], [0, 1.32]], 14), x, 0), shoulderW);
  if (side === 'R') add('blanco', at(lathe([[0.04, 0.9], [0.043, 0.905], [0.043, 0.95], [0.04, 0.955]], 12), x, 0), rigid(el));
}

// ---------- Piernas: rodilla, calcetín, zapatilla y lo que se lleve encima ----------
const LEG = [[0.075, 0.76], [0.068, 0.62], [0.056, 0.5], [0.054, 0.44], [0.062, 0.34], [0.05, 0.22], [0.038, 0.12]];
const LEG_X = 0.1;
for (const [side, x] of [['L', -LEG_X], ['R', LEG_X]]) {
  const kn = `knee${side}`;
  add('pierna', at(lathe([[0, 0.79], [0.06, 0.785], ...LEG, [0, 0.1]], 12), x, 0), (v) => blend(`thigh${side}`, kn, smooth(0.53, 0.42, v.y)));
  add('blanco', at(lathe([[0.04, 0.09], [0.045, 0.1], [0.044, 0.17], [0.04, 0.18]], 12), x, 0), rigid(kn));
  add('zapatilla', at(new THREE.CapsuleGeometry(0.052, 0.17, 4, 10).rotateX(Math.PI / 2).scale(1, 0.75, 1), x, 0.05, -0.045), rigid(kn));
  add('suela', at(new THREE.BoxGeometry(0.096, 0.02, 0.262), x, 0.01, -0.045), rigid(kn));
}

// Pantalón y mallas son una sola prenda, sin costuras a la vista. La forma sale de fundir la cadera (un óvalo que se
// redondea por abajo) con el muslo (un cilindro). Cada mitad es una tela enrollada alrededor de su pierna: por debajo
// de la entrepierna se cierra sobre sí misma y por encima acaba en el centro, donde se junta con la otra mitad.
const HIP = { y: 0.93, x: 0.16, front: 0.102, back: 0.112, drop: 0.115, blend: 0.05 };
const WAIST = 0.955;
const AROUND = 18;

function legRadius(profile, y) {
  const i = Math.min(profile.length - 1, Math.max(1, profile.findIndex(([, h]) => h >= y)));
  const [[r0, y0], [r1, y1]] = [profile[i - 1], profile[i]];
  return lerp(r0, r1, Math.min(1, Math.max(0, (y - y0) / (y1 - y0))));
}

// profile: radio de la pernera a cada altura, de abajo arriba. rows: alturas de las filas por debajo de la entrepierna.
// side: -1 la mitad izquierda, 1 la derecha. fold: filas del bajo, que dobla hacia dentro ([altura, cuánto se mete]).
function garment(profile, rows, side, fold = []) {
  const outside = (x, y, z) => {
    const hip = (Math.hypot(x / HIP.x, Math.min(0, y - HIP.y) / HIP.drop, z / (z < 0 ? HIP.front : HIP.back)) - 1) * HIP.front;
    const leg = Math.hypot(x - LEG_X, z) - legRadius(profile, y);
    const melt = Math.max(0, 1 - Math.abs(hip - leg) / HIP.blend);
    return Math.min(hip, leg) - (melt * melt * HIP.blend) / 4;
  };
  const cross = (f, inside, out) => {
    for (let i = 0; i < 26; i++) {
      const mid = (inside + out) / 2;
      if (f(mid) < 0) inside = mid;
      else out = mid;
    }
    return inside;
  };
  const crotch = cross((y) => outside(0, y, 0), HIP.y, rows[rows.length - 1]);
  const above = [0, 0.025, 0.08, 0.17, 0.31, 0.49, 0.68, 0.84, 1].map((t) => lerp(crotch, WAIST, t));
  const position = [];
  const normal = [];
  const index = [];
  const n = new THREE.Vector3();
  const E = 0.004;
  [...fold, ...[...rows, ...above].map((y) => [y, 0])].forEach(([y, inset], j) => {
    // Hasta dónde llega la tela por delante y por detrás: al centro, o a dar la vuelta entera a la pierna.
    const edge = (sign) => (y <= crotch ? 0 : cross((z) => outside(0, y, sign * z), 0, 0.2));
    const [front, back] = [edge(-1), edge(1)];
    const [from, to] = [-Math.PI + Math.atan2(front, LEG_X), Math.PI - Math.atan2(back, LEG_X)];
    for (let i = 0; i <= AROUND; i++) {
      const a = lerp(from, to, i / AROUND);
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      const far = cross((t) => outside(LEG_X + t * dx, y, t * dz), 0, 0.2) - inset;
      const x = Math.max(0, LEG_X + far * dx);
      const z = far * dz;
      position.push(x * side, y, z);
      if (inset) n.set(-dx, -2, -dz);
      else n.set(outside(x + E, y, z) - outside(x - E, y, z), outside(x, y + E, z) - outside(x, y - E, z), outside(x, y, z + E) - outside(x, y, z - E));
      if (y > crotch) n.x *= smooth(0, 0.03, x);
      n.normalize();
      normal.push(n.x * side, n.y, n.z);
      if (!j || i === AROUND) continue;
      const k = j * (AROUND + 1) + i;
      const [a0, a1] = side > 0 ? [k, k + 1] : [k + 1, k];
      const [b0, b1] = [a0 - AROUND - 1, a1 - AROUND - 1];
      index.push(b0, a0, b1, b1, a0, a1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

const SHORTS = [[0.0985, 0.668], [0.0975, 0.79], [0.0955, 0.84], [0.088, 0.88], [0.07, 0.915], [0.02, 0.97]];
const TIGHTS = [[0.0475, 0.145], ...LEG.slice(0, -1).reverse().map(([r, y]) => [r + 0.005, y]), [0.087, 0.84], [0.082, 0.88], [0.068, 0.915], [0.02, 0.97]];
const UNDER_SKIRT = [[0.0825, 0.752], ...TIGHTS.slice(-4)];
for (const [side, s] of [['L', -1], ['R', 1]]) {
  const [own, other, kn] = [`thigh${side}`, side === 'L' ? 'thighR' : 'thighL', `knee${side}`];
  // En la entrepierna la tela va con las dos piernas a la vez, y se estira entre ellas al correr.
  const clothW = (v) => {
    if (v.y < 0.6) return blend(own, kn, smooth(0.53, 0.42, v.y));
    const follow = smooth(0.97, 0.84, v.y);
    const shared = 0.5 * (1 - smooth(0, 0.07, Math.abs(v.x))) * smooth(0.7, 0.8, v.y);
    return [['pelvis', 1 - follow], [own, follow * (1 - shared)], [other, follow * shared]];
  };
  add('pantalon', garment(SHORTS, [0.668, 0.7, 0.735, 0.765], s, [[0.705, 0.03], [0.667, 0.009]]), clothW);
  add('mallas', garment(TIGHTS, [0.145, 0.18, 0.22, 0.28, 0.34, 0.39, 0.42, 0.45, 0.48, 0.51, 0.56, 0.62, 0.69, 0.75], s), clothW);
  add('falda', garment(UNDER_SKIRT, [0.752, 0.775], s, [[0.775, 0.015], [0.751, 0.006]]), clothW);
}
{
  // Falda con tablas, con un pantalón corto debajo: por arriba sigue a la cadera y el bajo acompaña a las piernas.
  const profile = [[0.152, 1.0], [0.16, 0.95], [0.171, 0.915], [0.189, 0.87], [0.214, 0.8], [0.238, 0.72], [0.226, 0.722], [0.18, 0.84]];
  const g = lathe(profile, 48);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const pleat = 1 + 0.045 * smooth(0.92, 0.74, y) * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 16);
    p.setXYZ(i, p.getX(i) * pleat, y, p.getZ(i) * pleat * lerp(DEPTH, 0.82, smooth(0.95, 0.84, y)));
  }
  add('falda', smoothed(g), (v) => {
    const follow = smooth(0.97, 0.74, v.y) * 0.62;
    const right = smooth(-0.1, 0.1, v.x);
    return [['pelvis', 1 - follow], ['thighL', follow * (1 - right)], ['thighR', follow * right]];
  });
}

// ---------- Pala (hija de la mano derecha, rígida) ----------
function paddleGeometry() {
  const frame = [], face = [], grip = [], dark = [];
  const head = (g) => g.scale(1, 1.2, 1).translate(0, -0.3, 0);
  frame.push(head(new THREE.TorusGeometry(0.12, 0.016, 8, 32)));
  face.push(head(new THREE.CylinderGeometry(0.118, 0.118, 0.02, 32).rotateX(Math.PI / 2)));
  for (let r = -3; r <= 3; r++) {
    for (let c = -3; c <= 3; c++) {
      const hx = c * 0.03 + (r % 2 ? 0.015 : 0);
      const hy = r * 0.026;
      if (hx * hx + hy * hy < 0.085 * 0.085) {
        dark.push(head(new THREE.CircleGeometry(0.0075, 8).translate(hx, hy, 0.0105)));
        dark.push(head(new THREE.CircleGeometry(0.0075, 8).rotateY(Math.PI).translate(hx, hy, -0.0105)));
      }
    }
  }
  frame.push(new THREE.CylinderGeometry(0.022, 0.03, 0.08, 10).translate(0, -0.16, 0));
  grip.push(new THREE.CylinderGeometry(0.019, 0.017, 0.15, 10).translate(0, -0.06, 0));
  frame.push(new THREE.CylinderGeometry(0.021, 0.021, 0.012, 10).translate(0, 0.016, 0));
  const strip = (arr) => arr.map((g) => {
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal'].includes(n)) g.deleteAttribute(n);
    return g;
  });
  return { frame: mergeGeometries(strip(frame)), face: mergeGeometries(strip(face)), grip: mergeGeometries(strip(grip)), dark: mergeGeometries(strip(dark)) };
}

// ---------- Piezas (el color de cada una se pone al jugar) ----------
const plain = (name) => {
  const m = new THREE.MeshStandardMaterial();
  m.name = name;
  return m;
};

const bodyNames = Object.keys(parts);
const bodyGeo = mergeGeometries(bodyNames.map((k) => mergeGeometries(parts[k])), true);
const body = new THREE.SkinnedMesh(bodyGeo, bodyNames.map(plain));
body.name = 'cuerpo';

const scene = new THREE.Scene();
const model = new THREE.Group();
model.name = 'jugador';
model.add(B.root, body);
scene.add(model);
model.updateMatrixWorld(true);
body.bind(new THREE.Skeleton(BONES));

const pg = paddleGeometry();
const PADDLE = { frame: 'pala_marco', face: 'pala_cara', grip: 'pala_puno', dark: 'pala_agujeros' };
const paddle = new THREE.Mesh(mergeGeometries(Object.keys(PADDLE).map((k) => pg[k]), true), Object.values(PADDLE).map(plain));
paddle.name = 'pala';
paddle.rotation.x = 0.25;
B.handR.add(paddle);

// ---------- Animaciones (mismas poses que el muñeco anterior, ahora como clips para AnimationMixer) ----------
const POSE = {
  rest: { z: 0.35, y: 0.2, x: 0.55, elbow: 0.7, twist: 0.07, lx: 0.25, lz: -0.18, le: 0.4, lean: 0 },
  forehand: [
    { z: 1.25, y: -1.35, x: 0.1, elbow: 0.35, twist: -0.47, lx: 1.15, lz: -0.48, le: 0.4, lean: 0 },
    { z: 0.75, y: 1.45, x: 0.25, elbow: 0.25, twist: 0.5, lx: 0.61, lz: -0.3, le: 0.4, lean: 0 },
  ],
  backhand: [
    { z: -0.85, y: 1.0, x: 0.35, elbow: 1.0, twist: 0.7, lx: 0.6, lz: 0.25, le: 1.1, lean: 0 },
    { z: -0.1, y: 0, x: 1.2, elbow: 0.25, twist: 0.25, lx: 1.0, lz: 0.35, le: 0.5, lean: 0 },
    { z: 1.2, y: 0.5, x: 0.7, elbow: 0.3, twist: -0.35, lx: 0.7, lz: 0.2, le: 0.6, lean: 0 },
  ],
  bandeja: [
    { z: 2.5, y: -0.6, x: 0.0, elbow: 1.6, twist: -0.6, lx: 2.2, lz: -0.3, le: 0.2, lean: -0.1 },
    { z: 2.7, y: 0.3, x: 0.6, elbow: 0.25, twist: -0.1, lx: 1.2, lz: -0.4, le: 0.6, lean: 0.05 },
    { z: 1.0, y: 1.2, x: 0.9, elbow: 0.4, twist: 0.45, lx: 0.5, lz: -0.2, le: 0.5, lean: 0.15 },
  ],
  smash: [
    { z: 2.6, y: -1.0, x: -0.3, elbow: 2.0, twist: -0.8, lx: 2.6, lz: -0.2, le: 0.1, lean: -0.2 },
    { z: 3.0, y: 0, x: 0.3, elbow: 0.1, twist: 0.0, lx: 1.4, lz: -0.4, le: 0.6, lean: 0.1 },
    { z: 0.6, y: 0.8, x: 1.4, elbow: 0.3, twist: 0.7, lx: 0.4, lz: -0.3, le: 0.8, lean: 0.35 },
  ],
  // Gestos al acabar un punto. Se repiten: la última pose es la primera.
  celebra: [
    { z: 2.75, y: 0, x: 0.2, elbow: 0.35, twist: 0.06, lx: 0.2, lz: -2.75, le: 0.35, lean: -0.12, nod: -0.15 },
    { z: 2.2, y: 0, x: 0.35, elbow: 1.35, twist: -0.06, lx: 0.35, lz: -2.2, le: 1.35, lean: -0.04, nod: 0 },
    { z: 2.75, y: 0, x: 0.2, elbow: 0.35, twist: 0.06, lx: 0.2, lz: -2.75, le: 0.35, lean: -0.12, nod: -0.15 },
  ],
  puno: [
    { z: 0.3, y: 0.2, x: 0.35, elbow: 0.5, twist: -0.15, lx: 1.35, lz: -0.25, le: 1.7, lean: 0, nod: 0 },
    { z: 0.3, y: 0.2, x: 0.25, elbow: 0.5, twist: -0.25, lx: 0.55, lz: -0.3, le: 2.1, lean: 0.12, nod: 0.12 },
    { z: 0.3, y: 0.2, x: 0.35, elbow: 0.5, twist: -0.15, lx: 1.35, lz: -0.25, le: 1.7, lean: 0, nod: 0 },
  ],
  lamenta: [
    { z: 0.14, y: 0, x: 0.05, elbow: 0.12, twist: 0.08, lx: 0.05, lz: -0.12, le: 0.12, lean: 0.2, nod: 0.5 },
    { z: 0.14, y: 0, x: 0.08, elbow: 0.15, twist: -0.08, lx: 0.08, lz: -0.12, le: 0.15, lean: 0.24, nod: 0.55 },
    { z: 0.14, y: 0, x: 0.05, elbow: 0.12, twist: 0.08, lx: 0.05, lz: -0.12, le: 0.12, lean: 0.2, nod: 0.5 },
  ],
  // Celebraciones que se ganan con los retos: planear como un avión, bailar y saludar al público.
  avion: [
    { z: 1.5, y: 0, x: 0.1, elbow: 0.08, twist: 0.12, lx: 0.1, lz: -1.5, le: 0.08, lean: 0.3, nod: -0.25, roll: 0.34 },
    { z: 1.5, y: 0, x: 0.1, elbow: 0.08, twist: -0.12, lx: 0.1, lz: -1.5, le: 0.08, lean: 0.3, nod: -0.25, roll: -0.34 },
    { z: 1.5, y: 0, x: 0.1, elbow: 0.08, twist: 0.12, lx: 0.1, lz: -1.5, le: 0.08, lean: 0.3, nod: -0.25, roll: 0.34 },
  ],
  baile: [
    { z: 2.5, y: 0, x: 0.3, elbow: 0.25, twist: 0.3, lx: 0.5, lz: -0.75, le: 1.9, lean: -0.04, nod: 0, roll: 0.16 },
    { z: 1.5, y: 0, x: 0.8, elbow: 1.5, twist: 0, lx: 0.8, lz: -1.5, le: 1.5, lean: 0.06, nod: 0.1, roll: 0 },
    { z: 0.75, y: 0, x: 0.5, elbow: 1.9, twist: -0.3, lx: 0.3, lz: -2.5, le: 0.25, lean: -0.04, nod: 0, roll: -0.16 },
    { z: 1.5, y: 0, x: 0.8, elbow: 1.5, twist: 0, lx: 0.8, lz: -1.5, le: 1.5, lean: 0.06, nod: 0.1, roll: 0 },
    { z: 2.5, y: 0, x: 0.3, elbow: 0.25, twist: 0.3, lx: 0.5, lz: -0.75, le: 1.9, lean: -0.04, nod: 0, roll: 0.16 },
  ],
  reverencia: [
    { z: 0.9, y: 0, x: 0.2, elbow: 0.2, twist: 0, lx: 0.2, lz: -0.4, le: 0.4, lean: -0.05, nod: -0.1, roll: 0 },
    { z: 1.25, y: 0, x: 0.1, elbow: 0.15, twist: 0.1, lx: 0.85, lz: 0.35, le: 1.5, lean: 0.85, nod: 0.3, roll: 0 },
    { z: 1.25, y: 0, x: 0.1, elbow: 0.15, twist: 0.1, lx: 0.85, lz: 0.35, le: 1.5, lean: 0.9, nod: 0.35, roll: 0 },
    { z: 0.9, y: 0, x: 0.2, elbow: 0.2, twist: 0, lx: 0.2, lz: -0.4, le: 0.4, lean: -0.05, nod: -0.1, roll: 0 },
  ],
};
function samplePoses(keys, t) {
  const f = t * (keys.length - 1);
  const i = Math.min(keys.length - 2, Math.floor(f));
  const out = {};
  for (const k in keys[i]) out[k] = lerp(keys[i][k], keys[i + 1][k], f - i);
  return out;
}

const q = new THREE.Quaternion();
const e = new THREE.Euler();
const quat = (x, y, z) => q.setFromEuler(e.set(x, y, z)).toArray();

function upperFrame(p, runS = 0, run = 0) {
  return {
    shoulderR: quat(p.x + runS * 0.35 * run, p.y, p.z),
    elbowR: quat(p.elbow, 0, 0),
    shoulderL: quat(p.lx - runS * 0.6 * run, 0, p.lz),
    elbowL: quat(p.le + 0.5 * run, 0, 0),
    torso: quat(-0.12 * run - p.lean, p.twist, p.roll ?? 0),
    head: quat(-(p.nod ?? 0), -p.twist * 0.8, 0),
  };
}
function lowerFrame(s, amp) {
  return {
    thighL: quat(s * 0.7 * amp + 0.08, 0, 0),
    thighR: quat(-s * 0.7 * amp + 0.08, 0, 0),
    kneeL: quat(-(0.15 + 0.9 * Math.max(0, -s)) * amp - 0.12, 0, 0),
    kneeR: quat(-(0.15 + 0.9 * Math.max(0, s)) * amp - 0.12, 0, 0),
  };
}

function clip(name, steps, frameAt, pelvisAt) {
  const times = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  const frames = times.map(frameAt);
  const tracks = Object.keys(frames[0]).map(
    (b) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, frames.flatMap((f) => f[b]))
  );
  if (pelvisAt) tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, times.flatMap((t) => [0, pelvisAt(t), 0])));
  return new THREE.AnimationClip(name, 1, tracks);
}

const TAU = Math.PI * 2;
const clips = [
  clip('parado_arriba', 1, () => upperFrame(POSE.rest)),
  clip('carrera_arriba', 16, (t) => upperFrame(POSE.rest, Math.sin(t * TAU), 1)),
  clip('parado_abajo', 1, () => lowerFrame(0, 0), () => PELVIS_Y),
  clip('carrera_abajo', 16, (t) => lowerFrame(Math.sin(t * TAU), 1), (t) => PELVIS_Y + Math.abs(Math.sin(t * TAU)) * 0.04),
  ...['forehand', 'backhand', 'bandeja', 'smash'].map((k) => clip(`golpe_${k}`, 24, (t) => upperFrame(samplePoses(POSE[k], t)))),
  ...['celebra', 'puno', 'lamenta', 'avion', 'baile', 'reverencia'].map((k) => clip(`gesto_${k}`, 12, (t) => upperFrame(samplePoses(POSE[k], t)))),
];

// ---------- Exportar y comprimir ----------
const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.readBinary(new Uint8Array(glb));
await MeshoptEncoder.ready;
// Cada pieza, con sus propios vértices: el juego solo junta las que se ven.
for (const mesh of doc.getRoot().listMeshes()) mesh.listPrimitives().forEach((p) => compactPrimitive(p));
// Medio milímetro de precisión en las posiciones y 8 bits en las normales: no se nota y pesa bastante menos.
const precision = { quantizePosition: 12, quantizeNormal: 8 };
await doc.transform(dedup({ keepUniqueNames: true }), prune({ keepLeaves: true }), resample(), reorder({ encoder: MeshoptEncoder }), quantize(precision), meshopt({ encoder: MeshoptEncoder, level: 'medium', ...precision }));
const out = await io.writeBinary(doc);
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, out);
console.log(`jugador.glb: ${(glb.byteLength / 1024).toFixed(1)} KB sin comprimir → ${(out.byteLength / 1024).toFixed(1)} KB con meshopt`);
console.log(`piezas: ${bodyNames.map((k) => `${k} ${parts[k].reduce((n, g) => n + g.attributes.position.count, 0)}`).join(', ')}`);
console.log(`vértices cuerpo: ${bodyGeo.attributes.position.count}, pala: ${paddle.geometry.attributes.position.count}, clips: ${clips.map((c) => c.name).join(', ')}`);
