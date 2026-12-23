// Genera assets/modelos/jugador.glb: jugador con esqueleto, pala en la mano derecha y animaciones
// (parado, carrera, golpes y gestos), comprimido con meshoptimizer. Uso: cd tools/modelos && npm i && npm run build
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, quantize, reorder, meshopt } from '@gltf-transform/functions';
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

const parts = { skin: [], shirt: [], trim: [], shorts: [], shoe: [], sole: [], cap: [], hair: [], dark: [] };
const add = (mat, geo, wfn) => parts[mat].push(skin(geo, wfn));

// Tronco: cadera (pantalón) y camiseta. Abajo sigue a la pelvis, arriba al torso.
const torsoW = (v) => blend('pelvis', 'torso', smooth(0.97, 1.1, v.y));
add('shorts', lathe([[0.0, 0.8], [0.11, 0.805], [0.162, 0.845], [0.172, 0.89], [0.17, 0.95], [0.162, 1.01], [0.0, 1.02]], 18, 0.64), torsoW);
add(
  'shirt',
  lathe([[0.0, 0.93], [0.168, 0.935], [0.164, 1.0], [0.155, 1.08], [0.165, 1.18], [0.19, 1.3], [0.205, 1.38], [0.19, 1.44], [0.13, 1.49], [0.07, 1.51], [0.0, 1.515]], 18, 0.62),
  torsoW
);
add('trim', lathe([[0.062, 1.49], [0.068, 1.505], [0.062, 1.52]], 14, 0.9), rigid('torso'));
add('skin', at(new THREE.CylinderGeometry(0.048, 0.055, 0.14, 12), 0, 1.56), (v) => blend('torso', 'head', smooth(1.53, 1.6, v.y)));

// Cabeza, gorra, pelo, orejas, nariz y ojos (mira hacia -Z).
const H = 1.68;
add('skin', at(new THREE.SphereGeometry(0.118, 18, 14).scale(0.95, 1.1, 1.02), 0, H), rigid('head'));
add('skin', at(new THREE.SphereGeometry(0.026, 8, 6).scale(0.5, 1, 0.8), -0.112, H - 0.01), rigid('head'));
add('skin', at(new THREE.SphereGeometry(0.026, 8, 6).scale(0.5, 1, 0.8), 0.112, H - 0.01), rigid('head'));
add('skin', at(new THREE.ConeGeometry(0.017, 0.045, 6).rotateX(-Math.PI / 2), 0, H - 0.02, -0.122), rigid('head'));
add('dark', at(new THREE.SphereGeometry(0.012, 6, 5), -0.04, H + 0.015, -0.107), rigid('head'));
add('dark', at(new THREE.SphereGeometry(0.012, 6, 5), 0.04, H + 0.015, -0.107), rigid('head'));
add('hair', at(new THREE.SphereGeometry(0.124, 16, 10, -0.35, Math.PI + 0.7, Math.PI * 0.3, Math.PI * 0.42).scale(0.97, 1.08, 1.05), 0, H, 0.008), rigid('head'));
add('cap', at(new THREE.SphereGeometry(0.126, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.15).scale(0.97, 1.0, 1.05), 0, H + 0.03), rigid('head'));
add('cap', at(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 18, 1, false, Math.PI / 2, Math.PI).scale(1, 1, 1.25).rotateX(-0.15), 0, H + 0.045, -0.105), rigid('head'));
add('trim', at(new THREE.SphereGeometry(0.016, 8, 6), 0, H + 0.155), rigid('head'));

// Brazos: el codo dobla con mezcla suave de pesos; manga y hombro con la camiseta.
for (const [side, x] of [['L', -0.22], ['R', 0.22]]) {
  const sh = `shoulder${side}`, el = `elbow${side}`, ha = `hand${side}`;
  const armW = (v) => blend(sh, el, smooth(1.15, 1.07, v.y));
  add('skin', at(lathe([[0, 1.43], [0.046, 1.42], [0.05, 1.33], [0.045, 1.2], [0.04, 1.11], [0.041, 1.0], [0.034, 0.88], [0.03, 0.86], [0, 0.855]], 12), x, 0), armW);
  add('shirt', at(lathe([[0, 1.48], [0.052, 1.47], [0.062, 1.42], [0.059, 1.33], [0.056, 1.315], [0, 1.31]], 14), x, 0), (v) => blend('torso', sh, smooth(1.47, 1.4, v.y)));
  add('skin', at(new THREE.SphereGeometry(0.044, 10, 8).scale(0.85, 1.2, 1), x, 0.82), rigid(ha));
  if (side === 'R') add('trim', at(lathe([[0.04, 0.9], [0.043, 0.905], [0.043, 0.95], [0.04, 0.955]], 12), x, 0), rigid(el));
}

// Piernas: pernera del pantalón, pierna con rodilla, calcetín y zapatilla.
for (const [side, x] of [['L', -0.1], ['R', 0.1]]) {
  const th = `thigh${side}`, kn = `knee${side}`;
  const legW = (v) => (v.y > 0.86 ? blend('pelvis', th, smooth(0.95, 0.86, v.y)) : blend(th, kn, smooth(0.53, 0.42, v.y)));
  add('shorts', at(lathe([[0, 0.98], [0.094, 0.97], [0.098, 0.86], [0.093, 0.7], [0.09, 0.68], [0, 0.675]], 14), x, 0), legW);
  add('skin', at(lathe([[0, 0.8], [0.075, 0.78], [0.068, 0.62], [0.056, 0.5], [0.054, 0.44], [0.062, 0.34], [0.05, 0.22], [0.038, 0.12], [0, 0.1]], 12), x, 0), legW);
  add('trim', at(lathe([[0.04, 0.09], [0.045, 0.1], [0.044, 0.17], [0.04, 0.18]], 12), x, 0), rigid(kn));
  add('shoe', at(new THREE.CapsuleGeometry(0.052, 0.17, 4, 10).rotateX(Math.PI / 2).scale(1, 0.75, 1), x, 0.05, -0.045), rigid(kn));
  add('sole', at(new THREE.BoxGeometry(0.096, 0.02, 0.262), x, 0.01, -0.045), rigid(kn));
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

// ---------- Materiales (la camiseta se tiñe en el juego con el color de cada jugador) ----------
const M = {
  skin: { color: 0xd9a066, roughness: 0.75 },
  shirt: { color: 0xffffff, roughness: 0.65 },
  trim: { color: 0xf4f4f4, roughness: 0.7 },
  shorts: { color: 0x1d232b, roughness: 0.8 },
  shoe: { color: 0xf2f2f2, roughness: 0.55 },
  sole: { color: 0x2b2b2b, roughness: 0.9 },
  cap: { color: 0x15181d, roughness: 0.6 },
  hair: { color: 0x3a2618, roughness: 0.9 },
  dark: { color: 0x15181d, roughness: 0.5 },
  frame: { color: 0x151515, roughness: 0.35, metalness: 0.3 },
  face: { color: 0xe9e9e9, roughness: 0.5 },
  grip: { color: 0xf7f7f7, roughness: 0.9 },
};
const mat = (name) => {
  const m = new THREE.MeshStandardMaterial(M[name]);
  m.name = name;
  return m;
};

const bodyNames = Object.keys(parts).filter((k) => parts[k].length);
const bodyGeo = mergeGeometries(bodyNames.map((k) => mergeGeometries(parts[k])), true);
const body = new THREE.SkinnedMesh(bodyGeo, bodyNames.map(mat));
body.name = 'cuerpo';

const scene = new THREE.Scene();
const model = new THREE.Group();
model.name = 'jugador';
model.add(B.root, body);
scene.add(model);
model.updateMatrixWorld(true);
body.bind(new THREE.Skeleton(BONES));

const pg = paddleGeometry();
const paddleNames = ['frame', 'face', 'grip', 'dark'];
const paddle = new THREE.Mesh(mergeGeometries(paddleNames.map((k) => pg[k]), true), paddleNames.map((k) => mat(k === 'dark' ? 'frame' : k)));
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
};
const lerp = (a, b, t) => a + (b - a) * t;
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
    torso: quat(-0.12 * run - p.lean, p.twist, 0),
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
  ...['celebra', 'puno', 'lamenta'].map((k) => clip(`gesto_${k}`, 12, (t) => upperFrame(samplePoses(POSE[k], t)))),
];

// ---------- Exportar y comprimir ----------
const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.readBinary(new Uint8Array(glb));
await MeshoptEncoder.ready;
await doc.transform(dedup(), prune({ keepLeaves: true }), resample(), reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const out = await io.writeBinary(doc);
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, out);
console.log(`jugador.glb: ${(glb.byteLength / 1024).toFixed(1)} KB sin comprimir → ${(out.byteLength / 1024).toFixed(1)} KB con meshopt`);
console.log(`vértices cuerpo: ${bodyGeo.attributes.position.count}, pala: ${paddle.geometry.attributes.position.count}, clips: ${clips.map((c) => c.name).join(', ')}`);
