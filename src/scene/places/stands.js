import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURT } from '../../config/constants.js';
import { repeatable, time } from './parts.js';

// Gradas con público y vallas de publicidad. Sin sombras y con pocas llamadas de dibujo (mallas fusionadas e instanciadas).
const STAND = { STEP_H: 0.45, STEP_D: 0.8, GAP: 0.6 };
const SEAT_GAP = 0.55;
export const SIDE_X = COURT.HALF_WIDTH + COURT.OUTSIDE.RUN + 1.6;
export const END_Z = COURT.HALF_LENGTH + 2.5;
const BOARD = { H: 0.9, Y: 0.45, AHEAD: 0.25 };
const FILL = 0.62;
const SHIRTS = [0xe63946, 0x2a9d8f, 0xf4a261, 0xffffff, 0x264653, 0xe9c46a, 0x8ecae6, 0x6d597a, 0x111111, 0xf1faee];
const SKINS = [0xe0ac69, 0xc68642, 0x8d5524, 0xf1c27d, 0xffdbac];
const adsOf = (cup) => ['PÁDEL 3D', cup, 'CLUB LA RED', 'DEMO PADEL WEB', 'PÁDEL 3D · BETA', 'BANDEJA · GLOBO · REMATE'];

// El público se mueve en el shader: un vaivén suave siempre y saltos cuando celebra. Cada espectador lleva su ritmo.
const CHEER_FADE = 2.4;
const mood = { uTime: time, uCheer: { value: 0 }, uFans: { value: 0 } };

// level 0..1: con cuánta fuerza celebra. fans 0..1: qué parte del público lo hace.
export function cheer(level, fans) {
  if (level < mood.uCheer.value) return;
  mood.uCheer.value = level;
  mood.uFans.value = fans;
}

export const calmDown = (dt) => (mood.uCheer.value = Math.max(0, mood.uCheer.value - dt / CHEER_FADE));

function crowdMaterial() {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mood);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uCheer;\nuniform float uFans;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        float jump = step(ph, uFans) * uCheer * abs(sin(uTime * (4.5 + 2.5 * fract(ph * 7.0)) + ph * 40.0));
        transformed.y += 0.24 * jump;
        transformed.x += 0.02 * sin(uTime * (0.5 + ph) + ph * 40.0) * position.y;`);
  };
  return mat;
}

const UP = new THREE.Vector3(0, 1, 0);
const turned = (m, pos, angle, size = 1) => m.compose(pos, new THREE.Quaternion().setFromAxisAngle(UP, angle), new THREE.Vector3(size, size, size));

// Público sentado: cuerpo (con el color de la camiseta) y cabeza. people: [{ pos, faceY }]
export function addPeople(group, people, random, shirts = SHIRTS) {
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  const mat = crowdMaterial();
  const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.42, 2, 6).translate(0, 0.42, 0), mat, people.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 4).translate(0, 0.92, 0), mat, people.length);
  people.forEach((p, i) => {
    const size = random.between(0.9, 1.1);
    turned(m, p.pos, p.faceY + random.between(-0.25, 0.25), size);
    bodies.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
    bodies.setColorAt(i, color.setHex(random.pick(shirts)));
    heads.setColorAt(i, color.setHex(random.pick(SKINS)));
  });
  group.add(bodies, heads);
}

// Gradas escalonadas. Cada una va a un lado (x: -1 o 1) o a un fondo (z: -1 o 1) y mide `length`.
export function addStands(group, stands, { rows, stepColor, seatColors, shirts, seed }) {
  const random = repeatable(seed);
  const steps = [];
  const seats = [];
  const people = [];
  const along = (st, deep, width, height, y) => (st.x
    ? new THREE.BoxGeometry(width, height, st.length).translate(st.x * (SIDE_X + deep), y, 0)
    : new THREE.BoxGeometry(st.length, height, width).translate(0, y, st.z * (END_Z + deep)));
  for (const st of stands) {
    const faceY = st.x ? -st.x * (Math.PI / 2) : st.z > 0 ? Math.PI : 0;
    for (let r = 0; r < rows; r++) {
      const h = (r + 1) * STAND.STEP_H;
      const d = STAND.GAP + r * STAND.STEP_D + STAND.STEP_D / 2;
      steps.push(along(st, d, STAND.STEP_D, h, h / 2));
      for (let p = -st.length / 2 + 0.4; p < st.length / 2 - 0.3; p += SEAT_GAP) {
        const pos = st.x ? new THREE.Vector3(st.x * (SIDE_X + d + 0.1), h, p) : new THREE.Vector3(p, h, st.z * (END_Z + d + 0.1));
        seats.push({ pos, faceY });
        if (random.next() < FILL) people.push({ pos, faceY });
      }
    }
  }
  // Barandilla delante de cada grada.
  for (const st of stands) steps.push(along(st, 0.3, 0.06, 1, 0.5));
  group.add(new THREE.Mesh(mergeGeometries(steps), new THREE.MeshLambertMaterial({ color: stepColor })));

  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  const seatMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.12, 0.42).translate(0, 0.06, 0), new THREE.MeshLambertMaterial(), seats.length);
  seats.forEach((s, i) => {
    seatMesh.setMatrixAt(i, turned(m, s.pos, s.faceY));
    seatMesh.setColorAt(i, color.setHex(seatColors[i % seatColors.length]));
  });
  group.add(seatMesh);
  addPeople(group, people, random, shirts);
}

function adTexture(text, hue) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 96;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, `hsl(${hue} 70% 32%)`);
  grad.addColorStop(1, `hsl(${hue} 70% 20%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 96);
  g.fillStyle = '#ffffff';
  g.font = 'bold 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Vallas de publicidad: a los lados, una por cada z, y dos en cada fondo. cup: el torneo que anuncian.
export function addBoards(group, sides, cup) {
  const ads = adsOf(cup);
  let n = 0;
  const add = (w, x, z, rotY) => {
    const mat = new THREE.MeshBasicMaterial({ map: adTexture(ads[n % ads.length], (n * 47) % 360) });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(w, BOARD.H), mat);
    board.position.set(x, BOARD.Y, z);
    board.rotation.y = rotY;
    group.add(board);
    n++;
  };
  for (const s of [-1, 1]) for (const z of sides) add(9.6, s * (SIDE_X + BOARD.AHEAD), z, -s * (Math.PI / 2));
  for (const s of [-1, 1]) for (const x of [-4.6, 4.6]) add(9, x, s * (END_Z + BOARD.AHEAD), s > 0 ? Math.PI : 0);
}
