import * as THREE from 'three';
import { drawnTexture } from '../textures.js';
import { addGround, addWithShadow, Parts, repeatable, time } from './parts.js';
import { addRidge, addSky } from './sky.js';
import { addBoards, addPeople, addStands, END_Z, SIDE_X } from './stands.js';

// Playa a pleno sol: el mar al fondo y, al cambiar de lado, el chiringuito y el paseo con sus casas.
const SHORE = -17.5;
const PROMENADE = 30;
const SAND = '#ead7ab';
const WOOD = { light: 0xc9a473, dark: 0x8a6440, white: 0xf4f1e8 };
const SUN = [6, 15, 7];
const SHADOW = { from: SUN, color: 0xb49b6c };
const HOUSES = [0xfaf6ec, 0xf6e3c5, 0xf3c9a5, 0xe9a987, 0xfdf3da, 0xd8e6ea, 0xf7d9a0];
const PARASOLS = [[0xe23b3b, 0xffffff], [0x1f78c8, 0xffffff], [0xf4b72e, 0xffffff], [0x17a398, 0xfff3d6], [0xf2674a, 0xffe2b8]];
const SHIRTS = [0xffffff, 0xf4a261, 0x2a9d8f, 0xe63946, 0x8ecae6, 0xf7d046, 0xff8fa3, 0x3d7dd8, 0xf1faee, 0xe0ac69, 0xc68642];
const TOWELS = [0xe94f64, 0x2a9d8f, 0xf4a261, 0x3d7dd8, 0xf7d046, 0xffffff];

export const beach = {
  light: {
    exposure: 0.9,
    background: 0xcfeaf5,
    reflections: 0.4,
    around: { sky: 0xc4e4ff, ground: 0xe6cfa0, power: 1.25, all: 0.15 },
    sun: { color: 0xfff1d6, power: 3.6, from: SUN },
    spots: 0,
  },

  build(group) {
    const random = repeatable(23);
    addSky(group, (brush) => paintSky(brush, random));
    addHills(group);
    addSand(group, random);
    addSea(group);
    addStands(group, [{ x: -1, length: 18 }, { x: 1, length: 18 }], { rows: 4, stepColor: WOOD.white, seatColors: [0x17a398, 0x1c8fc0, 0xf2f2ee], shirts: SHIRTS, seed: 31 });
    addBoards(group, [-5, 5], 'TORNEO DE VERANO');
    const props = new Parts();
    const people = addParasols(props, random);
    addBar(props, random);
    addPromenade(props, random);
    addHut(props, -17.5, -14.5);
    addBoats(props);
    addWithShadow(group, props.mesh(), SHADOW);
    const palms = new Parts();
    addPalms(palms, random);
    addWithShadow(group, palms.mesh(swayMaterial()), SHADOW);
    addPeople(group, people, random, SHIRTS);
  },
};

function paintSky(brush, random) {
  brush.gradient([[90, '#2a78cf'], [50, '#4c9ce2'], [22, '#86c5f1'], [7, '#bfe3f7'], [0, '#dcf0f8'], [-14, '#dcf0f8']]);
  const [x, y, z] = SUN;
  const side = (Math.atan2(x, -z) * 180) / Math.PI;
  const up = (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
  for (const [size, strength] of [[34, 0.5], [12, 0.8], [5, 1]]) brush.glow(side, up, size / Math.cos((up * Math.PI) / 180), size, '255, 251, 235', strength);
  // Cúmulos: por debajo grises y planos, por arriba blancos y a bultos.
  for (let i = 0; i < 17; i++) {
    const at = i * 21.2 + random.between(-8, 8);
    const base = random.between(5, 26);
    const wide = random.between(4, 9) * (0.6 + base / 40);
    const puffs = 14;
    for (let k = 0; k < puffs; k++) brush.glow(at + random.between(-wide, wide), base + 0.4, wide * 0.42, wide * 0.13, '176, 203, 224', 0.4);
    for (let k = 0; k < puffs * 2; k++) {
      const off = random.between(-1, 1);
      const lift = (1 - off * off) * random.next();
      const size = wide * random.between(0.2, 0.38) * (1.1 - Math.abs(off) * 0.5);
      brush.glow(at + off * wide, base + wide * 0.12 + lift * wide * 0.42, size * 1.25, size * 0.8, '255, 255, 255', 0.62);
    }
  }
}

function addHills(group) {
  // k: de 0 a 1 a lo largo de la franja. Detrás del paseo, dos filas de colinas; en el mar, un cabo a la derecha.
  const hill = (k) => Math.sqrt(Math.sin(k * Math.PI * 0.999));
  addRidge(group, { from: 100, to: 262, radius: 150, top: '#8fb6c0', foot: '#cfe6ee', height: (k) => 13 * hill(k) * (1 + 0.3 * Math.sin(k * 18 + 1) + 0.16 * Math.sin(k * 44)) });
  addRidge(group, { from: 108, to: 250, radius: 128, top: '#7da07a', foot: '#bcd3b8', height: (k) => 8.5 * hill(k) * (1 + 0.34 * Math.sin(k * 23 + 4) + 0.14 * Math.sin(k * 53)) });
  addRidge(group, { from: 38, to: 101, radius: 140, top: '#83a9b4', foot: '#c3dde6', height: (k) => 12 * k * (1 + 0.12 * Math.sin(k * 25) + 0.06 * Math.sin(k * 57)) });
}

// ---------- Arena, tarima y mar ----------
function addSand(group, random) {
  const map = drawnTexture(512, 512, (g, w, h) => {
    g.fillStyle = SAND;
    g.fillRect(0, 0, w, h);
    const dot = (color, x, y, rx, ry) => {
      g.fillStyle = color;
      for (const [ox, oy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
        g.beginPath();
        g.ellipse(x - ox, y - oy, rx, ry, 0, 0, 7);
        g.ellipse(x - ox + w, y - oy + h, rx, ry, 0, 0, 7);
        g.fill();
      }
    };
    // Manchas grandes, huellas y granos.
    for (let i = 0; i < 40; i++) dot(random.next() < 0.5 ? 'rgba(255, 244, 212, .16)' : 'rgba(196, 164, 112, .12)', random.between(0, w), random.between(0, h), random.between(20, 60), random.between(14, 40));
    for (let i = 0; i < 420; i++) {
      const [x, y, r] = [random.between(0, w), random.between(0, h), random.between(2, 4.5)];
      dot('rgba(150, 118, 72, .20)', x, y, r, r * 0.7);
      dot('rgba(255, 248, 224, .34)', x + 1.4, y + 1.6, r * 0.9, r * 0.6);
    }
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = random.next() < 0.5 ? 'rgba(255, 252, 238, .35)' : 'rgba(130, 98, 60, .22)';
      g.fillRect(random.between(0, w), random.between(0, h), 1.3, 1.3);
    }
  }, [18, 13]);
  addGround(group, { width: 252, length: 182, z: 65, material: new THREE.MeshLambertMaterial({ map }) });

  const planks = drawnTexture(512, 512, (g, w, h) => {
    const n = 24;
    for (let i = 0; i < n; i++) {
      const y = (i * h) / n;
      const seam = random.between(0, w);
      g.fillStyle = `hsl(${random.between(30, 35)} ${random.between(28, 36)}% ${random.between(61, 68)}%)`;
      g.fillRect(0, y, w, h / n);
      for (let k = 0; k < 7; k++) {
        g.fillStyle = `rgba(96, 62, 30, ${random.between(0.05, 0.14)})`;
        g.fillRect(random.between(-w / 2, w), y + random.between(3, h / n - 4), random.between(w / 4, w), 1);
      }
      g.fillStyle = 'rgba(58, 38, 20, .55)';
      g.fillRect(0, y, w, 1.6);
      if (i % 3 === 0) g.fillRect(seam, y, 1.6, h / n);
    }
  }, [(2 * SIDE_X) / 3.6, (2 * END_Z) / 3.6]);
  addGround(group, { width: 2 * SIDE_X, length: 2 * END_Z, y: -0.01, material: new THREE.MeshLambertMaterial({ map: planks }) });
}

const SEA = {
  vertex: `
    varying vec2 vAt;
    varying vec3 vWorld;
    void main() {
      vAt = position.xz;
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragment: `
    uniform float uTime;
    uniform vec3 uShallow, uSea, uDeep, uSky, uFoam;
    varying vec2 vAt;
    varying vec3 vWorld;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f *= f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      // Metros mar adentro. La orilla hace curvas y el agua va y viene.
      float bend = noise(vec2(vAt.x * 0.05, 3.0));
      float d = ${SHORE.toFixed(1)} - 2.4 * bend - 0.4 * sin(vAt.x * 0.23) - vAt.y;
      float s = d + 0.9 * sin(uTime * 0.55 + bend * 9.0) + 0.25 * noise(vec2(vAt.x * 0.9, uTime * 0.4));
      if (s < 0.0) discard;
      vec3 view = cameraPosition - vWorld;
      float far = length(view);
      vec3 color = mix(uShallow, uSea, smoothstep(0.0, 14.0, d));
      color = mix(color, uDeep, smoothstep(10.0, 75.0, d));
      float ripple = noise(vAt * vec2(0.5, 1.4) + vec2(uTime * 0.3, uTime * 0.7)) * 0.6 + noise(vAt * vec2(1.3, 3.1) - vec2(uTime * 0.5, -uTime * 0.9)) * 0.4;
      color *= 1.0 + (ripple - 0.5) * 0.5 / (1.0 + far * 0.012);
      color = mix(color, uSky, 0.55 * pow(1.0 - clamp(view.y / far, 0.0, 1.0), 6.0));
      // Olas que rompen cerca de la orilla, y la espuma del borde.
      float lace = noise(vAt * 2.3 + uTime * 0.25);
      float wave = fract(d * 0.16 + uTime * 0.11 + bend * 2.0 + 0.12 * noise(vAt * vec2(0.3, 0.1)));
      float crest = smoothstep(0.80, 0.97, wave) * smoothstep(1.0, 0.985, wave) * smoothstep(17.0, 5.0, d) * smoothstep(0.35, 0.62, noise(vec2(vAt.x * 0.11, floor(d * 0.16 + uTime * 0.11 + bend * 2.0) * 7.3)) + 0.2 * lace);
      float edge = smoothstep(1.1, 0.0, s) * (0.55 + 0.45 * lace) + smoothstep(0.55, 0.75, lace) * smoothstep(3.6, 0.6, s) * 0.55;
      color = mix(color, uFoam, clamp(crest * 0.9 + edge, 0.0, 1.0));
      // Destellos del sol.
      float glint = smoothstep(0.80, 0.98, noise(vAt * vec2(2.6, 5.5) + vec2(uTime * 1.1, -uTime * 1.6))) * smoothstep(6.0, 26.0, d) / (1.0 + far * 0.02);
      gl_FragColor = vec4(color + glint * 0.5, smoothstep(0.0, 0.35, s) * mix(0.72, 1.0, smoothstep(0.0, 5.0, d)));
      #include <colorspace_fragment>
    }`,
};

function addSea(group) {
  const color = (hex) => ({ value: new THREE.Color(hex) });
  const material = new THREE.ShaderMaterial({
    vertexShader: SEA.vertex,
    fragmentShader: SEA.fragment,
    transparent: true,
    uniforms: { uTime: time, uShallow: color('#62cfc6'), uSea: color('#1c9fbb'), uDeep: color('#146fae'), uSky: color('#bfe3f2'), uFoam: color('#ffffff') },
  });
  const geo = new THREE.PlaneGeometry(330, 150).rotateX(-Math.PI / 2).translate(0, 0, SHORE + 3 - 75);
  const sea = new THREE.Mesh(geo, material);
  sea.renderOrder = -1;
  group.add(sea);
}

// ---------- Lo que hay en la arena ----------
// Sombrilla de gajos de dos colores, con su palo.
function parasol(parts, x, z, [one, two]) {
  const cone = new THREE.ConeGeometry(1.35, 0.55, 10, 1, true).toNonIndexed();
  const { array } = cone.attributes.position;
  // Cada gajo son dos triángulos (18 números) y uno de ellos no tiene superficie.
  for (const [k, color] of [one, two].entries()) {
    const points = [];
    for (let i = k; i < 10; i += 2) points.push(...array.slice(i * 18, (i + 1) * 18));
    const slices = new THREE.BufferGeometry();
    slices.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    slices.computeVertexNormals();
    parts.add(slices.rotateZ(0.1).translate(x, 2.25, z), color);
  }
  parts.add(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 5).translate(x, 1.2, z), 0xf2f2f2);
}

// Tumbona con el respaldo levantado hacia el paseo, y su toalla.
function lounger(parts, x, z, towel) {
  parts.box(0.7, 0.07, 1.35, x, 0.34, z - 0.3, WOOD.white);
  parts.box(0.56, 0.05, 1.3, x, 0.39, z - 0.3, towel);
  parts.add(new THREE.BoxGeometry(0.7, 0.07, 0.8).translate(0, 0, 0.4).rotateX(-0.75).translate(x, 0.34, z + 0.36), WOOD.white);
  parts.add(new THREE.BoxGeometry(0.56, 0.05, 0.76).translate(0, 0.055, 0.4).rotateX(-0.75).translate(x, 0.34, z + 0.36), towel);
  for (const s of [-0.28, 0.28]) parts.box(0.05, 0.32, 1.2, x + s, 0.16, z - 0.3, WOOD.light);
}

// Sombrillas a los dos lados, delante del mar y detrás de las gradas. Devuelve quién toma el sol.
function addParasols(parts, random) {
  const people = [];
  const spots = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) spots.push([s * (7.4 + i * 5.1), -14.6 - (i % 2) * 0.9]);
    for (let i = 0; i < 6; i++) spots.push([s * (7 + i * 6.4), 16 + (i % 2) * 3.4]);
    for (let i = 0; i < 4; i++) spots.push([s * (20.5 + (i % 2) * 5), -7 + i * 5.2]);
    for (let i = 0; i < 12; i++) spots.push([s * (43 + (i % 6) * 6.5), i < 6 ? -13.5 : -5 + (i % 3) * 7]);
  }
  for (const [x0, z0] of spots) {
    if (random.next() < 0.12 || (x0 < -14 && x0 > -21 && z0 < -13)) continue;
    const x = x0 + random.between(-0.6, 0.6);
    const z = z0 + random.between(-0.5, 0.5);
    parasol(parts, x, z, random.pick(PARASOLS));
    for (const s of [-1, 1]) lounger(parts, x + s * 0.85, z, random.pick(TOWELS));
    if (random.next() < 0.6) people.push({ pos: new THREE.Vector3(x + (random.next() < 0.5 ? -0.85 : 0.85), 0.36, z + 0.1), faceY: Math.PI });
  }
  // Gente de pie en la orilla y en el agua.
  for (let i = 0; i < 13; i++) people.push({ pos: new THREE.Vector3(random.between(-42, 42), random.between(-0.15, 0.3), SHORE + random.between(-3.5, 1.2)), faceY: random.between(0, 6) });
  return people;
}

// Chiringuito con tejado de paja, barra y taburetes.
function addBar(parts, random) {
  const [x, z] = [-13, 23.5];
  parts.box(8.4, 0.16, 5.6, x, 0.06, z, WOOD.light);
  for (const sx of [-3.8, 3.8]) for (const sz of [-2.4, 2.4]) parts.box(0.18, 2.8, 0.18, x + sx, 1.4, z + sz, WOOD.dark);
  parts.add(new THREE.ConeGeometry(6.4, 2.3, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.72).translate(x, 3.85, z), 0xc6a052);
  parts.add(new THREE.ConeGeometry(6.6, 0.7, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.72).translate(x, 2.95, z), 0xa98338);
  parts.box(7.2, 1.05, 0.7, x, 0.6, z - 1.9, 0x2a9d8f);
  parts.box(7.5, 0.09, 0.95, x, 1.17, z - 1.9, WOOD.white);
  parts.box(6.8, 2.2, 0.2, x, 1.2, z + 2.2, 0xe7c98f);
  for (let i = 0; i < 22; i++) parts.box(0.12, random.between(0.28, 0.42), 0.12, x - 3 + (i % 11) * 0.6, i < 11 ? 1.35 : 1.95, z + 2, random.pick([0xd8442e, 0x2a9d8f, 0xf4b72e, 0xffffff, 0x6a3d9a]));
  for (const y of [1.12, 1.72]) parts.box(6.6, 0.06, 0.3, x, y, z + 2, WOOD.dark);
  for (let i = 0; i < 6; i++) {
    parts.add(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 8).translate(x - 3 + i * 1.2, 0.8, z - 2.9), 0xf2674a);
    parts.add(new THREE.CylinderGeometry(0.03, 0.05, 0.8, 5).translate(x - 3 + i * 1.2, 0.4, z - 2.9), 0x777777);
  }
  // Mesas con sombrilla de paja.
  for (const [tx, tz] of [[-4.5, 22], [-3, 26], [-22, 20.5], [-23.5, 25]]) {
    parts.add(new THREE.ConeGeometry(1.5, 0.75, 9, 1).translate(tx, 2.5, tz), 0xc6a052);
    parts.add(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 5).translate(tx, 1.15, tz), WOOD.dark);
    parts.add(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 10).translate(tx, 0.76, tz), WOOD.white);
    for (let a = 0; a < 4; a++) parts.box(0.36, 0.46, 0.36, tx + Math.cos(a * 1.57 + 0.6) * 1.05, 0.23, tz + Math.sin(a * 1.57 + 0.6) * 1.05, WOOD.light);
  }
}

// Paseo marítimo: el muro, las farolas y una fila de casas con sus ventanas.
function addPromenade(parts, random) {
  parts.box(250, 0.9, 0.5, 0, 0.43, PROMENADE, 0xf3ede0);
  parts.box(250, 0.12, 0.8, 0, 0.94, PROMENADE, 0xffffff);
  parts.box(250, 0.5, 9, 0, 0.2, PROMENADE + 4.7, 0xd9b48f);
  for (let x = -57; x <= 57; x += 9.5) {
    parts.add(new THREE.CylinderGeometry(0.05, 0.08, 4, 5).translate(x, 2.4, PROMENADE + 1.2), 0x39505c);
    parts.add(new THREE.SphereGeometry(0.24, 7, 5).translate(x, 4.5, PROMENADE + 1.2), 0xfffbe8);
  }
  const front = PROMENADE + 10;
  for (let x = -92; x < 92;) {
    const wide = random.between(7, 13);
    const floors = 2 + Math.floor(random.next() * 3.4);
    const high = floors * 3 + 0.9;
    const color = random.pick(HOUSES);
    const cx = x + wide / 2;
    // Las fachadas miran al mar, de espaldas al sol.
    parts.box(wide - 0.15, high, 9, cx, high / 2, front + 4.5, color, 1.7);
    if (random.next() < 0.45) parts.add(new THREE.ConeGeometry(0.71, 1, 4, 1).rotateY(Math.PI / 4).scale(wide + 0.6, 1.9, 9.8).translate(cx, high + 0.95, front + 4.5), 0xc4623a);
    else parts.box(wide * 0.3, 1.5, 3, cx + wide * 0.2, high + 0.7, front + 5, color, 1.7);
    const windows = Math.max(2, Math.floor(wide / 2.6));
    const shutters = random.pick([0x2f7fb0, 0x3a8f7a, 0x8a5a3a, 0x5b7f95]);
    for (let f = 0; f < floors; f++) {
      for (let w = 0; w < windows; w++) {
        const wx = x + ((w + 0.5) * wide) / windows;
        const wy = f * 3 + 1.75;
        parts.box(0.95, f ? 1.5 : 2.2, 0.1, wx, f ? wy : 1.4, front - 0.02, 0x3d5566);
        if (f) for (const s of [-1, 1]) parts.box(0.4, 1.6, 0.12, wx + s * 0.7, wy, front - 0.05, shutters);
      }
      if (f && random.next() < 0.5) parts.box(wide * 0.8, 0.12, 1.1, cx, f * 3 + 0.8, front - 0.5, 0xffffff);
    }
    // Toldo de la tienda de abajo.
    if (random.next() < 0.6) parts.add(new THREE.BoxGeometry(wide * 0.8, 0.08, 1.9).rotateX(0.35).translate(cx, 2.85, front - 0.85), random.pick(PARASOLS)[0]);
    x += wide;
  }
}

// Caseta del socorrista, sobre patas y con su bandera.
function addHut(parts, x, z) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.box(0.14, 1.8, 0.14, x + sx, 0.9, z + sz, WOOD.dark);
  parts.box(3, 0.14, 3, x, 1.8, z, WOOD.light);
  parts.box(2.1, 1.7, 1.9, x, 2.7, z + 0.3, 0xe8452f);
  parts.box(1.2, 0.8, 0.06, x, 2.9, z - 0.66, 0x2b3b46);
  parts.box(2.14, 0.3, 1.94, x, 2.2, z + 0.3, 0xffffff);
  parts.add(new THREE.BoxGeometry(2.7, 0.1, 1.6).rotateX(-0.35).translate(x, 3.78, z - 0.42), 0xffffff);
  parts.add(new THREE.BoxGeometry(2.7, 0.1, 1.6).rotateX(0.35).translate(x, 3.78, z + 1.02), 0xffffff);
  parts.add(new THREE.BoxGeometry(0.9, 0.08, 3).rotateX(0.62).translate(x, 0.93, z + 2.6), WOOD.light);
  parts.add(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 5).translate(x + 1.35, 3.1, z - 1.3), 0xffffff);
  parts.box(0.9, 0.55, 0.03, x + 1.82, 4.1, z - 1.3, 0x2fb457);
}

// Un embarcadero con barcas, veleros a lo lejos y las boyas de la zona de baño (rojas: que no parezcan la bola).
function addBoats(parts) {
  const [x, end] = [38, -48];
  parts.box(2.4, 0.16, -14 - end, x, 0.7, (end - 14) / 2, WOOD.light);
  for (let z = -16; z > end; z -= 4) for (const s of [-1, 1]) parts.box(0.2, 1.6, 0.2, x + s * 1.05, 0.5, z, WOOD.dark);
  const hull = (bx, bz, size, color, turn) => {
    const boat = new THREE.CylinderGeometry(0.75, 0.45, 0.8, 4, 1).rotateY(Math.PI / 4).scale(size * 0.9, size, size * 2.6);
    parts.add(boat.rotateY(turn).translate(bx, 0.32 * size, bz), color);
  };
  for (const [s, z, color] of [[-1, -24, 0xffffff], [1, -29, 0x1f78c8], [-1, -36, 0xe23b3b], [1, -42, 0xffffff]]) hull(x + s * 2.5, z, 1, color, 0.1 * s);
  for (const [bx, bz, size, turn] of [[-46, -72, 2.2, 1.1], [-14, -104, 2.4, 1.8], [17, -84, 2, 1.3], [-84, -98, 2.6, 0.8]]) {
    hull(bx, bz, size, 0xffffff, turn);
    const sail = new THREE.BufferGeometry();
    sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.8, 0.25, 0, 0.8, 2.6, 0, 6, 0.25, 0, 0.8, -0.25, 0, 0.8, -1.9, 0, 5, -0.25], 3));
    sail.computeVertexNormals();
    parts.add(sail.scale(size * 0.62, size * 0.62, size * 0.62).rotateY(turn).translate(bx, 0.4, bz), 0xffffff, 2.2);
  }
  for (let bx = -60; bx <= 30; bx += 5) parts.add(new THREE.SphereGeometry(0.28, 6, 4).translate(bx, 0.08, -44), 0xe2452f);
}

// ---------- Palmeras ----------
function swayMaterial() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float lift = max(0.0, position.y - 2.0);
        float gust = sin(uTime * 0.9 + position.x * 0.12) + 0.5 * sin(uTime * 2.1 + position.z * 0.4 + position.x * 0.7);
        transformed.x += 0.0042 * lift * lift * gust;`);
  };
  return material;
}

function addPalms(parts, random) {
  const spots = [];
  for (const s of [-1, 1]) {
    spots.push([s * 19.5, -11.6], [s * 25, -14], [s * 32, -10], [s * 18.6, 12], [s * 24, 7.5], [s * 27, -2], [s * 33, 15]);
    spots.push([s * 45, 9], [s * 55, -3], [s * 66, 14], [s * 80, 2]);
    for (let x = 4.75; x < 70; x += 9.5) spots.push([s * x, PROMENADE + 2.6]);
  }
  for (const [x, z] of spots) palm(parts, x + random.between(-0.8, 0.8), z + random.between(-0.4, 0.4), random.between(6, 9), random);
}

function palm(parts, x, z, high, random) {
  const lean = random.between(0.4, 1.5);
  const way = random.between(0, 2 * Math.PI);
  // El tronco se curva al subir.
  const at = (t) => new THREE.Vector3(x + Math.cos(way) * lean * t * t, high * t, z + Math.sin(way) * lean * t * t);
  const RINGS = 7;
  for (let i = 0; i < RINGS; i++) {
    const [a, b] = [at(i / RINGS), at((i + 1) / RINGS)];
    const width = 0.24 - (0.1 * i) / RINGS;
    const piece = new THREE.CylinderGeometry(width * 0.92, width * 1.12, a.distanceTo(b) * 1.04, 6, 1, true);
    piece.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    parts.add(piece.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), i % 2 ? 0x9a7a55 : 0x86684a);
  }
  const top = at(1);
  const FRONDS = 13;
  for (let i = 0; i < FRONDS; i++) {
    // Las de fuera cuelgan y las de dentro suben.
    const low = i % 3 === 0;
    frond(parts, top, (i / FRONDS) * 2 * Math.PI + random.between(-0.2, 0.2), random.between(2.5, 3.2), low ? random.between(-0.1, 0.15) : random.between(0.45, 0.95), low ? 0x5d8f3a : random.pick([0x3f9142, 0x4a9d45, 0x62aa48]));
  }
  for (let i = 0; i < 4; i++) parts.add(new THREE.SphereGeometry(0.13, 5, 4).translate(top.x + Math.cos(i * 1.7) * 0.22, top.y - 0.16, top.z + Math.sin(i * 1.7) * 0.22), 0x6b4a2a);
}

// Una hoja: el nervio se arquea hacia abajo y a cada lado lleva una fila de hojas finas.
function frond(parts, top, angle, long, rise, color) {
  const LEAVES = 11;
  const [cx, cz] = [Math.cos(angle), Math.sin(angle)];
  const spine = (t) => {
    const out = long * (t - 0.16 * t * t);
    return [top.x + cx * out, top.y + long * (rise * t - (0.55 + rise * 0.55) * t * t), top.z + cz * out];
  };
  const points = [];
  for (let i = 0; i < LEAVES; i++) {
    const t = (i + 0.6) / LEAVES;
    const a = spine(t - 0.055);
    const b = spine(Math.min(1, t + 0.055));
    const size = long * (0.1 + 0.2 * Math.sin(Math.PI * (0.12 + 0.8 * t)));
    for (const s of [-1, 1]) {
      const tip = [b[0] + cx * size * 0.55 - s * cz * size, b[1] - size * 0.5, b[2] + cz * size * 0.55 + s * cx * size];
      points.push(...a, ...b, ...tip);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  // Todas miran hacia arriba: la copa se ve como una masa iluminada por el sol.
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(points.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  parts.add(geo, color);
}
