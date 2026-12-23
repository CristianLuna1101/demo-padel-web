import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURT } from '../config/constants.js';

// Pabellón alrededor de la pista: nave con techo y cerchas, gradas con público a los lados y al fondo,
// y vallas de publicidad. Sin sombras y con pocas llamadas de dibujo (mallas fusionadas e instanciadas).
export const HALL = { HALF_X: 21, HALF_Z: 25, HEIGHT: 12 };
const STAND = { ROWS: 7, STEP_H: 0.45, STEP_D: 0.8, GAP: 0.6 };
const SIDE_STAND_X = COURT.HALF_WIDTH + COURT.OUTSIDE.RUN + 1.6;
const END_STAND_Z = COURT.HALF_LENGTH + 2.5;
const BOARD = { H: 0.9, Y: 0.45 };

const WALL_COLOR = 0x3a4656;
const STEP_COLOR = 0x5b6470;
const SEAT_COLORS = [0x1d4ed8, 0x1e40af, 0x2563eb];
const SHIRTS = [0xe63946, 0x2a9d8f, 0xf4a261, 0xffffff, 0x264653, 0xe9c46a, 0x8ecae6, 0x6d597a, 0x111111, 0xf1faee];
const SKINS = [0xe0ac69, 0xc68642, 0x8d5524, 0xf1c27d, 0xffdbac];
const FILL = 0.62;
const ADS = ['PÁDEL 3D', 'TORNEO DE INVIERNO', 'CLUB LA RED', 'DEMO PADEL WEB', 'PÁDEL 3D · BETA', 'BANDEJA · GLOBO · REMATE'];

// El público se mueve en el shader: un vaivén suave siempre y saltos cuando celebra. Cada espectador lleva su ritmo.
const crowdUniforms = { uTime: { value: 0 }, uCheer: { value: 0 }, uFans: { value: 0 } };
const CHEER_FADE = 2.4;
function crowdMaterial() {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, crowdUniforms);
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

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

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

export class Arena {
  // level 0..1: con cuánta fuerza celebra. fans 0..1: qué parte del público lo hace.
  cheer(level, fans = 0.8) {
    if (level < crowdUniforms.uCheer.value) return;
    crowdUniforms.uCheer.value = level;
    crowdUniforms.uFans.value = fans;
  }

  update(dt) {
    crowdUniforms.uTime.value += dt;
    crowdUniforms.uCheer.value = Math.max(0, crowdUniforms.uCheer.value - dt / CHEER_FADE);
  }

  build(scene) {
    const group = new THREE.Group();
    group.name = 'arena';
    this.#hall(group);
    const stands = [];
    // Laterales (largos) y los dos fondos. La grada de detrás de la cámara queda por debajo de ella.
    for (const s of [-1, 1]) {
      stands.push({ x0: s * SIDE_STAND_X, dirX: s, dirZ: 0, len: 2 * (HALL.HALF_Z - 4) });
      stands.push({ z0: s * END_STAND_Z, dirX: 0, dirZ: s, len: 2 * (SIDE_STAND_X - 1.5) });
    }
    this.#stands(group, stands);
    this.#boards(group);
    group.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    scene.add(group);
    group.updateMatrixWorld(true);
    scene.background = new THREE.Color(0x111820);
    return group;
  }

  #hall(group) {
    const { HALF_X, HALF_Z, HEIGHT } = HALL;
    const wallMat = new THREE.MeshLambertMaterial({ color: WALL_COLOR, side: THREE.BackSide });
    const box = new THREE.Mesh(new THREE.BoxGeometry(HALF_X * 2, HEIGHT, HALF_Z * 2), wallMat);
    box.position.y = HEIGHT / 2 - 0.1;
    group.add(box);

    // Franja clara a media altura y cerchas del techo.
    const parts = [];
    for (const s of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.1, 0.5, HALF_Z * 2).translate(s * (HALF_X - 0.05), 6.2, 0));
      parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.5, 0.1).translate(0, 6.2, s * (HALF_Z - 0.05)));
    }
    for (let z = -HALF_Z + 2.5; z < HALF_Z; z += 5) {
      parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.35, 0.25).translate(0, HEIGHT - 0.6, z));
      parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.12, 0.12).translate(0, HEIGHT - 1.6, z));
      for (let x = -HALF_X + 3; x < HALF_X; x += 3) {
        parts.push(new THREE.BoxGeometry(0.08, 1.1, 0.08).translate(x, HEIGHT - 1.1, z));
      }
    }
    for (const x of [-12, -4, 4, 12]) parts.push(new THREE.BoxGeometry(0.25, 0.3, HALF_Z * 2).translate(x, HEIGHT - 0.5, 0));
    group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0x6b7480 })));

    // Paneles de luz del techo (solo brillan; la luz real la dan los focos de CourtLights).
    const panels = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.6, 0.08, 0.6),
      new THREE.MeshBasicMaterial({ color: 0xfff6e6 }),
      40
    );
    const m = new THREE.Matrix4();
    let i = 0;
    for (let z = -HALF_Z + 2.5; z < HALF_Z && i < 40; z += 5) {
      for (const x of [-14, -7, 7, 14]) panels.setMatrixAt(i++, m.makeTranslation(x, HEIGHT - 1.75, z));
    }
    panels.count = i;
    group.add(panels);
  }

  // Grada escalonada: escalones fusionados, asientos y espectadores instanciados.
  #stands(group, stands) {
    const steps = [];
    const seats = [];
    const people = [];
    for (const st of stands) {
      for (let r = 0; r < STAND.ROWS; r++) {
        const h = (r + 1) * STAND.STEP_H;
        const d = STAND.GAP + r * STAND.STEP_D + STAND.STEP_D / 2;
        const geo = st.dirX
          ? new THREE.BoxGeometry(STAND.STEP_D, h, st.len).translate(st.x0 + st.dirX * d, h / 2, 0)
          : new THREE.BoxGeometry(st.len, h, STAND.STEP_D).translate(0, h / 2, st.z0 + st.dirZ * d);
        steps.push(geo);
        for (let p = -st.len / 2 + 0.4; p < st.len / 2 - 0.3; p += 0.55) {
          const pos = st.dirX
            ? new THREE.Vector3(st.x0 + st.dirX * (d + 0.1), h, p)
            : new THREE.Vector3(p, h, st.z0 + st.dirZ * (d + 0.1));
          const faceY = st.dirX ? (st.dirX > 0 ? -Math.PI / 2 : Math.PI / 2) : (st.dirZ > 0 ? Math.PI : 0);
          seats.push({ pos, faceY });
          if (rand() < FILL) people.push({ pos, faceY });
        }
      }
    }
    // Barandilla delante de cada grada.
    for (const st of stands) {
      const geo = st.dirX
        ? new THREE.BoxGeometry(0.06, 1, st.len).translate(st.x0 + st.dirX * 0.3, 0.5, 0)
        : new THREE.BoxGeometry(st.len, 1, 0.06).translate(0, 0.5, st.z0 + st.dirZ * 0.3);
      steps.push(geo);
    }
    group.add(new THREE.Mesh(mergeGeometries(steps), new THREE.MeshLambertMaterial({ color: STEP_COLOR })));

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();
    const seatMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.12, 0.42), new THREE.MeshLambertMaterial(), seats.length);
    seats.forEach((s, i) => {
      seatMesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.pos.x, s.pos.y + 0.06, s.pos.z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.faceY), one));
      seatMesh.setColorAt(i, color.setHex(SEAT_COLORS[i % SEAT_COLORS.length]));
    });
    group.add(seatMesh);

    // Público sentado: cuerpo (con el color de la camiseta) y cabeza.
    const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.42, 2, 6).translate(0, 0.42, 0);
    const headGeo = new THREE.SphereGeometry(0.11, 6, 4).translate(0, 0.92, 0);
    const mat = crowdMaterial();
    const bodies = new THREE.InstancedMesh(bodyGeo, mat, people.length);
    const heads = new THREE.InstancedMesh(headGeo, mat, people.length);
    people.forEach((p, i) => {
      const s = 0.9 + rand() * 0.2;
      m.compose(p.pos, q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.faceY + (rand() - 0.5) * 0.5), new THREE.Vector3(s, s, s));
      bodies.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      bodies.setColorAt(i, color.setHex(SHIRTS[Math.floor(rand() * SHIRTS.length)]));
      heads.setColorAt(i, color.setHex(SKINS[Math.floor(rand() * SKINS.length)]));
    });
    group.add(bodies, heads);
  }

  // Vallas de publicidad al pie de las gradas y en el fondo detrás de la cámara.
  #boards(group) {
    const add = (text, hue, w, x, z, rotY) => {
      const mat = new THREE.MeshBasicMaterial({ map: adTexture(text, hue) });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(w, BOARD.H), mat);
      board.position.set(x, BOARD.Y, z);
      board.rotation.y = rotY;
      group.add(board);
    };
    const sideX = SIDE_STAND_X + 0.25;
    let k = 0;
    for (const s of [-1, 1]) {
      for (let z = -15; z <= 15; z += 10) add(ADS[k % ADS.length], (k++ * 47) % 360, 9.6, s * sideX, z, -s * Math.PI / 2);
    }
    for (const s of [-1, 1]) {
      for (const x of [-4.6, 4.6]) add(ADS[k % ADS.length], (k++ * 47) % 360, 9, x, s * (END_STAND_Z + 0.25), s > 0 ? Math.PI : 0);
    }
  }
}
