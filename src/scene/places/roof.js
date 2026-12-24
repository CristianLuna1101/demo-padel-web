import * as THREE from 'three';
import { drawnTexture } from '../textures.js';
import { addGround, addWithShadow, Parts, repeatable } from './parts.js';
import { addSky } from './sky.js';
import { addBoards, addPeople, addStands } from './stands.js';

// Azotea al atardecer: el sol se pone detrás de la ciudad y, al cambiar de lado, están la terraza y el bar.
const ROOF = { X: 17.5, FAR: -14.6, NEAR: 26 };
const SUN = [-7, 12, -11];
// Hacia dónde está el sol en el cielo (grados, ver sky.js).
const SUNSET = { side: -32, up: 2.6 };
const BACK = 'fondo';
const DARK = 0x2d2f3b;
const METAL = 0x8d8f9c;
const WARM = 0xffb765;
const STREET = -46;
const BLOCK = 17;
const FACADES = [0x7a6e8c, 0x937a7d, 0x5f5c80, 0xa1857b, 0x6e6380, 0x8a8199, 0x55577a, 0xa08f8a];

export const roof = {
  light: {
    exposure: 0.95,
    background: 0xe39a86,
    reflections: 0.4,
    around: { sky: 0xd3b3e6, ground: 0x7a5a5c, power: 1.15, all: 0.2 },
    sun: { color: 0xffab66, power: 3, from: SUN },
    spots: 20,
  },

  build(group) {
    const random = repeatable(47);
    addSky(group, (brush) => paintSunset(brush, random));
    addCity(group, random);
    addTerrace(group, random);
    addStands(group, [{ x: -1, length: 18 }, { x: 1, length: 18 }], { rows: 4, stepColor: DARK, seatColors: [0xe2703a, 0xf0ede6, 0xe2703a], seed: 53 });
    addBoards(group, [-5, 5], 'TORNEO DE LA AZOTEA');
    const props = new Parts();
    addRailing(props);
    addPlants(props, random);
    const people = addLounge(props, random);
    addWithShadow(group, props.mesh(), { from: SUN, color: 0x7d6470 });
    addPeople(group, people, random);
    addGarlands(group);
  },

  // Tras cambiar de lado, las guirnaldas del fondo quedarían delante de la cámara.
  turn(group, swapped) {
    group.getObjectByName(BACK).visible = !swapped;
  },
};

function paintSunset(brush, random) {
  brush.gradient([[90, '#262c63'], [58, '#43458a'], [36, '#7a5a9c'], [20, '#c1709a'], [10, '#ee8f80'], [3, '#fdb87c'], [-14, '#f7b48a']]);
  // Al otro lado del sol ya está anocheciendo.
  brush.glow(SUNSET.side + 180, 4, 120, 46, '96, 88, 158', 0.62);
  for (const [wide, high, color, strength] of [[70, 26, '255, 176, 96', 0.5], [30, 14, '255, 206, 120', 0.7], [11, 9, '255, 232, 170', 0.9]]) brush.glow(SUNSET.side, SUNSET.up, wide, high, color, strength);
  // Nubes finas y largas, encendidas por debajo.
  for (let i = 0; i < 64; i++) {
    const side = random.between(-180, 180);
    const up = 3 + 30 * random.next() ** 1.4;
    const near = Math.max(0, Math.cos(((side - SUNSET.side) * Math.PI) / 180));
    const wide = random.between(7, 20);
    const lit = near > 0.4 ? (up < 12 ? '255, 214, 150' : '255, 160, 140') : up < 14 ? '214, 132, 160' : '138, 104, 168';
    for (let k = 0; k < 5; k++) brush.glow(side + random.between(-wide, wide) * 0.6, up + random.between(-0.7, 0.7), wide * random.between(0.4, 0.8), random.between(0.35, 0.9), lit, 0.3);
    brush.glow(side, up + 0.8, wide * 0.8, 0.6, '92, 74, 140', 0.22);
  }
  for (const [size, strength] of [[3.2, 0.8], [2.3, 1], [2.3, 1]]) brush.glow(SUNSET.side, SUNSET.up, size, size, '255, 250, 226', strength);
}

// ---------- La ciudad ----------

// Edificios con sus ventanas, unas encendidas y otras no. La luz va en el propio material, que cuesta menos: el sol da siempre
// en las mismas caras. A lo lejos se pierden en la bruma, más cálida hacia el sol.
function cityMaterial() {
  const material = new THREE.MeshBasicMaterial();
  const color = (hex) => ({ value: new THREE.Color(hex) });
  const angle = (SUNSET.side * Math.PI) / 180;
  const uniforms = {
    uSun: { value: new THREE.Vector3(...SUN).normalize() },
    uToSun: { value: new THREE.Vector2(Math.sin(angle), -Math.cos(angle)) },
    uLit: color('#ff9a5c'),
    uShade: color('#a78bb0'),
    uWarm: color('#fbb67e'),
    uCool: color('#a77fa6'),
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWall;
        varying vec2 vPlace;
        varying float vHasWindows;
        flat varying float vSeed;
        uniform vec3 uSun, uLit, uShade;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        vColor.rgb *= uShade + uLit * max(0.0, dot(normal, uSun));
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWall = vec2(abs(normal.x) > 0.5 ? position.z * size.z : position.x * size.x, position.y * size.y);
        vHasWindows = abs(normal.y) < 0.5 && size.y > 9.0 ? 1.0 : 0.0;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) + normal.x * 0.37 + normal.z * 0.11;
        vPlace = (instanceMatrix * vec4(position, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWall;
        varying vec2 vPlace;
        varying float vHasWindows;
        flat varying float vSeed;
        uniform vec2 uToSun;
        uniform vec3 uWarm, uCool;
        float dice(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vSeed * 91.7) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 cell = vec2(vWall.x / 2.5, (vWall.y + 1.0) / 3.2);
        vec2 room = floor(cell);
        vec2 at = abs(fract(cell) - 0.5);
        vec2 soft = fwidth(cell);
        float pane = vHasWindows * (1.0 - smoothstep(0.27 - soft.x, 0.27 + soft.x, at.x)) * (1.0 - smoothstep(0.25 - soft.y, 0.25 + soft.y, at.y)) * step(cell.y, 0.0);
        float on = step(0.60, dice(room)) * pane;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.035, 0.09), pane * 0.8)
          + on * mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.60, 0.22), dice(room + 7.0)) * (0.35 + 0.5 * dice(room + 19.0));`)
      .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>
        float far = length(vPlace);
        float glow = 0.5 + 0.5 * dot(vPlace / far, uToSun);
        float mist = (1.0 - exp(-pow(far / 125.0, 1.8))) * (1.0 - 0.55 * on);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uCool, uWarm, glow * glow), 0.85 * mist);`);
  };
  return material;
}

function addCity(group, random) {
  const boxes = [];
  const add = (w, top, d, x, z, color, bottom = STREET) => boxes.push({ size: new THREE.Vector3(w, top - bottom, d), pos: new THREE.Vector3(x, top, z), color });
  const cells = Math.floor(158 / BLOCK);
  for (let i = -cells; i <= cells; i++) {
    for (let j = -cells; j <= cells; j++) {
      const x = i * BLOCK + random.between(-1.6, 1.6);
      const z = j * BLOCK + 5 + random.between(-1.6, 1.6);
      const far = Math.hypot(x, z);
      if (far > 162 || (Math.abs(x) < ROOF.X + 10 && z > ROOF.FAR - 10 && z < ROOF.NEAR + 10)) continue;
      const wide = random.between(9.5, 14);
      const deep = random.between(9.5, 14);
      // Cerca, por debajo de la azotea. A lo lejos asoman torres, pero no detrás de la pista ni delante del sol.
      const side = (Math.atan2(x, -z) * 180) / Math.PI;
      const clear = Math.abs(x) < 26 || Math.abs(side - SUNSET.side) < 13;
      let top = random.between(-0.2 * far - 1, 1 - 0.055 * far);
      if (!clear && far > 56 && random.next() < 0.22) top = random.between(3, 8 + far * 0.13);
      add(wide, top, deep, x, z, random.pick(FACADES));
      if (far > 110) continue;
      // Pretil, casetas y aparatos de aire en los tejados; alguno tiene jardín o piscina.
      const extra = random.next();
      if (extra < 0.24) add(wide * 0.62, top + 0.3, deep * 0.5, x, z - deep * 0.12, extra < 0.09 ? 0x3fc3d6 : 0x5f8a58, top);
      for (const s of [-1, 1]) {
        add(wide, top + 0.7, 0.35, x, z + s * (deep / 2 - 0.17), 0xa3969f, top);
        add(0.35, top + 0.7, deep, x + s * (wide / 2 - 0.17), z, 0xa3969f, top);
      }
      for (let k = 0; k < 3; k++) {
        const high = random.between(0.7, 2.2);
        add(random.between(1, 2.8), top + high, random.between(1, 2.4), x + random.between(-0.34, 0.34) * wide, z + random.between(-0.34, 0.34) * deep, random.pick([0x9d95a6, 0x857f92, 0xb3a5a4]), top);
      }
    }
  }
  // La torre de comunicaciones.
  for (const [w, top] of [[7, 14], [4, 34], [1.2, 52]]) add(w, top, w, -52, -118, 0x8d88a5);
  add(11, 23, 11, -52, -118, 0xb8a4a8, 18);

  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), cityMaterial(), boxes.length);
  const m = new THREE.Matrix4();
  const still = new THREE.Quaternion();
  const color = new THREE.Color();
  boxes.forEach((b, i) => {
    city.setMatrixAt(i, m.compose(b.pos, still, b.size));
    city.setColorAt(i, color.setHex(b.color));
  });
  group.add(city);
}

// ---------- La terraza ----------
function addTerrace(group, random) {
  const tiles = drawnTexture(512, 512, (g, w, h) => {
    const n = 4;
    for (let i = 0; i < n * n; i++) {
      const [x, y] = [((i % n) * w) / n, (Math.floor(i / n) * h) / n];
      g.fillStyle = `hsl(${random.between(18, 28)} ${random.between(5, 9)}% ${random.between(51, 56)}%)`;
      g.fillRect(x, y, w / n, h / n);
      for (let k = 0; k < 70; k++) {
        g.fillStyle = `rgba(${random.next() < 0.5 ? '255, 240, 230' : '40, 26, 34'}, .07)`;
        g.fillRect(x + random.between(0, w / n - 8), y + random.between(0, h / n - 4), random.between(2, 9), 2);
      }
      g.strokeStyle = 'rgba(52, 40, 48, .45)';
      g.lineWidth = 2;
      g.strokeRect(x, y, w / n, h / n);
    }
  }, [(2 * ROOF.X) / 4, (ROOF.NEAR - ROOF.FAR) / 4]);
  const [width, length, z] = [2 * ROOF.X, ROOF.NEAR - ROOF.FAR, (ROOF.NEAR + ROOF.FAR) / 2];
  addGround(group, { width, length, z, material: new THREE.MeshLambertMaterial({ map: tiles }) });
  // El propio edificio, por debajo.
  const walls = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, -STREET, length + 0.5), new THREE.MeshLambertMaterial({ color: 0x6d6072 }));
  walls.position.set(0, STREET / 2 - 0.1, z);
  group.add(walls);
  // Tira de luz al pie de la barandilla.
  const strips = new Parts();
  for (const s of [-1, 1]) strips.box(0.08, 0.06, length - 0.6, s * (ROOF.X - 0.35), 0.03, z, WARM);
  for (const at of [ROOF.FAR + 0.35, ROOF.NEAR - 0.35]) strips.box(width - 0.6, 0.06, 0.08, 0, 0.03, at, WARM);
  group.add(strips.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
  // Barandilla de cristal: deja ver la ciudad.
  const glass = new THREE.MeshBasicMaterial({ color: 0xf3d3dc, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  for (const [w, x, at, turn] of [[width, 0, ROOF.FAR, 0], [width, 0, ROOF.NEAR, 0], [length, ROOF.X, z, Math.PI / 2], [length, -ROOF.X, z, Math.PI / 2]]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.05), glass);
    pane.position.set(x, 0.55, at);
    pane.rotation.y = turn;
    group.add(pane);
  }
}

function addRailing(parts) {
  const [length, z] = [ROOF.NEAR - ROOF.FAR, (ROOF.NEAR + ROOF.FAR) / 2];
  for (const s of [-1, 1]) {
    parts.box(0.08, 0.07, length, s * ROOF.X, 1.12, z, METAL);
    for (let at = ROOF.FAR; at <= ROOF.NEAR + 0.1; at += length / 14) parts.box(0.06, 1.1, 0.06, s * ROOF.X, 0.55, at, METAL);
  }
  for (const at of [ROOF.FAR, ROOF.NEAR]) {
    parts.box(2 * ROOF.X, 0.07, 0.08, 0, 1.12, at, METAL);
    for (let x = -ROOF.X; x <= ROOF.X + 0.1; x += ROOF.X / 6) parts.box(0.06, 1.1, 0.06, x, 0.55, at, METAL);
  }
}

// Maceteros con setos y arbolitos, en las esquinas y junto a las gradas.
function addPlants(parts, random) {
  const greens = [0x4f7a4c, 0x5d8a52, 0x456e4d];
  const bush = (x, y, z, r) => parts.add(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.85, 1).translate(x, y, z), random.pick(greens));
  const planter = (w, d, x, z) => {
    parts.box(w, 0.6, d, x, 0.3, z, 0x4a4552);
    const n = Math.max(1, Math.round(Math.max(w, d) / 0.75));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n - 0.5;
      bush(x + (w > d ? k * w : random.between(-0.1, 0.1)), 0.78 + random.between(-0.05, 0.1), z + (d >= w ? k * d : random.between(-0.1, 0.1)), random.between(0.42, 0.56));
    }
  };
  const tree = (x, z) => {
    parts.box(1.1, 0.75, 1.1, x, 0.37, z, 0x4a4552);
    parts.add(new THREE.CylinderGeometry(0.05, 0.08, 1.7, 5).translate(x, 1.5, z), 0x6b5140);
    for (let i = 0; i < 5; i++) bush(x + random.between(-0.4, 0.4), 2.55 + random.between(-0.3, 0.5), z + random.between(-0.4, 0.4), random.between(0.5, 0.72));
  };
  for (const s of [-1, 1]) {
    planter(4.6, 0.8, s * 12.4, ROOF.FAR + 1);
    tree(s * 16.2, ROOF.FAR + 1.3);
    planter(0.8, 3.4, s * 16.4, -7);
    planter(0.8, 3.4, s * 16.4, 6);
    tree(s * 16.2, 11.4);
    planter(5, 0.8, s * 6, 14.2);
  }
}

// La terraza de detrás: bar, sofás y mesas altas. Devuelve quién está sentado.
function addLounge(parts, random) {
  const people = [];
  const [x, z] = [-9.5, 23];
  parts.box(8, 1.1, 0.8, x, 0.55, z - 1.4, 0x5b3f36);
  parts.box(8.4, 0.08, 1.1, x, 1.14, z - 1.4, 0xe9ddd0);
  parts.box(8, 2.6, 0.2, x, 1.3, z + 1.6, 0x3b2f3a);
  for (const y of [1, 1.6, 2.2]) {
    parts.box(7.4, 0.06, 0.34, x, y, z + 1.35, 0x8a5f45);
    for (let i = 0; i < 15; i++) parts.box(0.13, random.between(0.26, 0.4), 0.13, x - 3.5 + i * 0.5, y + 0.2, z + 1.35, random.pick([0xe2703a, 0x4f9b7a, 0xf3c55b, 0xe8e2da, 0x9a4f7d]), 1.5);
  }
  // Pérgola de lamas.
  for (const sx of [-4.4, 4.4]) for (const sz of [-2.3, 2]) parts.box(0.16, 3, 0.16, x + sx, 1.5, z + sz, DARK);
  for (let i = 0; i < 19; i++) parts.box(0.12, 0.16, 4.9, x - 4.5 + i * 0.5, 3.05, z - 0.15, DARK);
  for (let i = 0; i < 6; i++) {
    parts.add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8).translate(x - 3.2 + i * 1.28, 0.82, z - 2.4), 0xe2703a);
    parts.add(new THREE.CylinderGeometry(0.03, 0.06, 0.8, 5).translate(x - 3.2 + i * 1.28, 0.4, z - 2.4), 0x20202a);
    if (i % 2) people.push({ pos: new THREE.Vector3(x - 3.2 + i * 1.28, 0.75, z - 2.4), faceY: 0 });
  }
  // Rincones de sofás alrededor de una mesa baja.
  for (const [sx, sz] of [[2.5, 20.5], [9.5, 20.5], [6, 24], [13.5, 23.5]]) {
    parts.add(new THREE.CylinderGeometry(0.6, 0.5, 0.42, 10).translate(sx, 0.21, sz), 0xcbb6a4);
    for (const s of [-1, 1]) {
      parts.box(0.85, 0.42, 2.1, sx + s * 1.6, 0.21, sz, 0xefe6dd);
      parts.box(0.25, 0.85, 2.1, sx + s * 1.95, 0.42, sz, 0xd9cbc0);
      for (const c of [-0.6, 0.6]) {
        parts.box(0.14, 0.4, 0.45, sx + s * 1.78, 0.62, sz + c, random.pick([0xe2703a, 0x6a4f8c, 0x3f7f86]));
        if (random.next() < 0.5) people.push({ pos: new THREE.Vector3(sx + s * 1.5, 0.4, sz + c), faceY: (s * -Math.PI) / 2 });
      }
    }
  }
  return people;
}

// Guirnaldas de bombillas entre postes de 4 metros.
const BULB = { GAP: 0.75, POLE: 4 };
const bulbLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2e).multiplyScalar(1.25) });

class Garlands {
  constructor() {
    this.poles = new Parts();
    this.bulbs = [];
  }

  pole(x, z) {
    this.poles.add(new THREE.CylinderGeometry(0.05, 0.06, BULB.POLE + 0.1, 6).translate(x, BULB.POLE / 2, z), 0x3a3644);
    return this;
  }

  // De un poste a otro, colgando un poco en medio.
  line([x0, z0], [x1, z1], sag = 0.7) {
    const at = (k) => new THREE.Vector3(x0 + (x1 - x0) * k, BULB.POLE - sag * 4 * k * (1 - k), z0 + (z1 - z0) * k);
    const n = Math.round(at(0).distanceTo(at(1)) / BULB.GAP);
    for (let i = 0; i < n; i++) {
      const [p, q] = [at(i / n), at((i + 1) / n)];
      const wire = new THREE.BoxGeometry(0.02, 0.02, p.distanceTo(q));
      wire.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.clone().sub(p).normalize()));
      this.poles.add(wire.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), 0x2a2630);
      if (i) this.bulbs.push(p);
    }
    return this;
  }

  addTo(group) {
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 6, 5), bulbLight, this.bulbs.length);
    const m = new THREE.Matrix4();
    this.bulbs.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y - 0.09, p.z)));
    group.add(this.poles.mesh(), mesh);
  }
}

function addGarlands(group) {
  const [x, near] = [ROOF.X - 0.7, ROOF.NEAR - 0.7];
  const far = ROOF.FAR + 0.5;
  // A los lados y cruzadas sobre la terraza.
  const around = new Garlands();
  for (const s of [-1, 1]) {
    for (const z of [-4.7, 4.7, 14, near]) around.pole(s * x, z);
    around.line([s * x, -4.7], [s * x, 4.7]).line([s * x, 4.7], [s * x, 14]).line([s * x, 14], [-s * x, near], 1);
  }
  around.addTo(group);
  // Las del fondo, detrás de la pista.
  const behind = new Garlands();
  for (const at of [-x, -5.6, 5.6, x]) behind.pole(at, far);
  behind.line([-x, -4.7], [-x, far]).line([x, -4.7], [x, far]).line([-x, far], [-5.6, far]).line([-5.6, far], [5.6, far]).line([5.6, far], [x, far]);
  const back = new THREE.Group();
  back.name = BACK;
  behind.addTo(back);
  group.add(back);
}
