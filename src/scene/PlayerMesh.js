import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_LOOK, lookColor } from '../config/look.js';
import { BasicPlayerMesh } from './BasicPlayerMesh.js';
import { createAimMarker, placeAimMarker } from './AimMarker.js';

// Jugador 3D (assets/modelos/jugador.glb, generado con tools/modelos y comprimido con meshoptimizer)
// animado con AnimationMixer: piernas (parado/carrera) y tronco (parado/carrera/golpe/gesto) se mezclan por separado.
// El modelo trae el cuerpo en piezas (peinados, gorras, faldas...). Al vestir a un jugador se juntan las de su
// aspecto en una sola malla con sus colores, y así dibujarlo cuesta lo mismo lleve lo que lleve.
const MODEL_URL = new URL('../../assets/modelos/jugador.glb?v=3', import.meta.url).href;

const MAX_YAW = 0.6;
const STRIDE = 2.4;
const RUN_SPEED_REF = 5;
const JUMP_HEIGHT = 0.28;
const DROP_SCALE = 0.55;
const TURN_RATE = 14;
// Gestos: repeticiones por segundo y saltito al celebrar.
const MOOD_RATE = { celebra: 1.6, puno: 1.9, lamenta: 0.4 };
const MOOD_JUMP = 0.16;
const TAU = Math.PI * 2;

const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function shotClip(shotType, shotSide) {
  if (shotType === 'bandeja') return 'golpe_bandeja';
  if (shotType === 'remate' || shotType === 'kill') return 'golpe_smash';
  return shotSide === 'backhand' ? 'golpe_backhand' : 'golpe_forehand';
}

const WHITE = 0xf4f4f4;
const DARK = 0x15181d;
const HAIR_PIECES = [null, 'rapado', 'corto', 'rizado', 'melena', 'recogido', 'recogido'];
const HAIR_UNDER_CAP = [null, 'rapado', 'corto', 'rizado', 'melena', 'corto', 'corto'];
const HAIR_EXTRA = [null, null, null, null, 'melena', 'coleta', 'mono'];
const HATS = [null, 'gorra', 'visera', 'cinta'];
const BOTTOMS = ['pantalon', 'falda', 'mallas'];
const CAP = 1;
const [WHITE_SLEEVES, STRIPE, SLEEVELESS] = [1, 2, 3];

// Piezas y color de cada una para un aspecto y un color de equipo.
function outfit(look, team) {
  const skin = lookColor(look, 'skin');
  const hair = lookColor(look, 'hairColor');
  const hat = lookColor(look, 'hatColor');
  const bottom = lookColor(look, 'bottomColor');
  const pieces = {
    piel: skin, ojos: DARK, boca: 0x8c3b33, cejas: hair, blanco: WHITE, camiseta: team, cadera: bottom,
    [BOTTOMS[look.bottom]]: bottom, zapatilla: lookColor(look, 'shoes'), suela: 0x2b2b2b,
  };
  const cut = look.hat === CAP ? HAIR_UNDER_CAP[look.hair] : HAIR_PIECES[look.hair];
  if (cut) pieces[`pelo_${cut}${look.hat === CAP ? '_gorra' : ''}`] = hair;
  if (HAIR_EXTRA[look.hair]) pieces[HAIR_EXTRA[look.hair]] = hair;
  if (HAIR_EXTRA[look.hair] === 'coleta') pieces.goma = hat;
  if (look.beard) pieces.barba = hair;
  if (HATS[look.hat]) pieces[HATS[look.hat]] = hat;
  if (look.hat === CAP) pieces.gorra_boton = hat === WHITE ? DARK : WHITE;
  if (look.shirt === SLEEVELESS) pieces.hombro = skin;
  else pieces.manga = look.shirt === WHITE_SLEEVES ? WHITE : team;
  if (look.shirt === STRIPE) pieces.franja = WHITE;
  return pieces;
}

function racket(look) {
  const face = lookColor(look, 'racket');
  const dark = face === DARK;
  return { pala_marco: dark ? 0xe9e9e9 : 0x151515, pala_cara: dark ? 0x23272e : face, pala_puno: WHITE, pala_agujeros: dark ? 0xe9e9e9 : 0x151515 };
}

let template = null;
const tint = new THREE.Color();

// Junta piezas del modelo en una geometría, con el color de cada una en sus vértices.
function assemble(pieces) {
  const parts = [];
  for (const [name, hex] of Object.entries(pieces)) {
    const source = template.pieces[name];
    if (!source) continue;
    const g = source.clone();
    const colors = new Float32Array(g.attributes.position.count * 3);
    tint.set(hex);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

// Deja el modelo con una malla para el cuerpo y otra para la pala, y guarda las piezas aparte.
function prepare(gltf) {
  const pieces = {};
  const meshes = { body: [], paddle: [] };
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    pieces[o.material.name] = o.geometry;
    meshes[o.isSkinnedMesh ? 'body' : 'paddle'].push(o);
  });
  for (const [kind, [first, ...rest]] of Object.entries(meshes)) {
    first.name = kind;
    first.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'body' ? 0.7 : 0.5 });
    for (const m of rest) m.removeFromParent();
  }
  return { scene: gltf.scene, animations: gltf.animations, pieces };
}

export class PlayerMesh {
  // Carga el modelo una vez antes de crear jugadores. Si falla se usa el muñeco de piezas.
  static async preload() {
    try {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      template = prepare(await loader.loadAsync(MODEL_URL));
    } catch (err) {
      console.warn('No se pudo cargar el modelo del jugador, uso el muñeco simple.', err);
    }
    return !!template;
  }

  constructor(scene, color, showAimMarker = true) {
    if (!template) return new BasicPlayerMesh(scene, color, showAimMarker);

    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const model = cloneSkinned(template.scene);
    this.body.add(model);
    this.meshes = {};
    model.traverse((o) => {
      if (!o.isMesh) return;
      this.meshes[o.name] = o;
      o.castShadow = true;
      // La malla animada puede salirse de su caja original al golpear; no la recortamos.
      o.frustumCulled = false;
    });
    this.team = color;
    this.dressed = false;
    this.dress(DEFAULT_LOOK);
    scene.add(this.root);

    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const clip of template.animations) {
      const action = this.mixer.clipAction(clip);
      action.play();
      action.paused = true;
      action.setEffectiveWeight(0);
      this.actions[clip.name] = action;
    }
    this.shotNames = Object.keys(this.actions).filter((n) => n.startsWith('golpe_'));
    this.shotWeight = Object.fromEntries(this.shotNames.map((n) => [n, 0]));
    this.lastShot = null;
    this.mood = null;
    this.moodLeft = 0;
    this.moodWeight = Object.fromEntries(Object.keys(MOOD_RATE).map((n) => [n, 0]));

    this.aimMarker = createAimMarker(scene, color, showAimMarker);

    this.prevPos = null;
    this.prevTime = performance.now();
    this.phase = 0;
    this.runAmp = 0;
    this.turn = 0;
  }

  // Pone un aspecto (ver config/look.js). La camiseta lleva el color del equipo.
  dress(look, team = this.team) {
    this.team = team;
    for (const [name, pieces] of [['body', outfit(look, team)], ['paddle', racket(look)]]) {
      if (this.dressed) this.meshes[name].geometry.dispose();
      this.meshes[name].geometry = assemble(pieces);
    }
    this.dressed = true;
  }

  // Gesto al acabar un punto ('celebra', 'puno' o 'lamenta') durante unos segundos, o hasta que vuelva a golpear.
  react(mood, seconds) {
    this.mood = mood;
    this.moodLeft = seconds;
  }

  update(pos, aimPos, swingProgress, charge = 0, shotSide = 'forehand', shotType = 'flat') {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(1e-3, (now - this.prevTime) / 1000));
    this.prevTime = now;

    const moved = this.prevPos ? Math.hypot(pos.x - this.prevPos.x, pos.z - this.prevPos.z) : 0;
    this.prevPos = { x: pos.x, z: pos.z };
    const speed = moved / dt;
    const k = 1 - Math.exp(-12 * dt);
    this.runAmp = lerp(this.runAmp, Math.min(1, speed / RUN_SPEED_REF), k);
    this.phase = (this.phase + speed * STRIDE * dt) % TAU;

    this.root.position.set(pos.x, pos.y, pos.z);
    placeAimMarker(this.aimMarker, aimPos, charge);
    if (!this.root.visible) return;

    const facing = aimPos.z > pos.z ? Math.PI : 0;
    let yaw = Math.atan2(-(aimPos.x - pos.x), -(aimPos.z - pos.z)) - facing;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const swinging = swingProgress > 0;
    const backTurn = shotType === 'contrapared' && (swinging || charge > 0) ? Math.PI : 0;
    this.turn = lerp(this.turn, backTurn, 1 - Math.exp(-TURN_RATE * dt));
    this.root.rotation.y = facing + this.turn + Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw * 0.5)) * (1 - this.turn / Math.PI);
    const jumping = swinging && (shotType === 'remate' || shotType === 'kill');
    const moodTotal = this.#updateMood(dt, swinging || charge > 0);
    const hop = Math.abs(Math.sin(this.actions.gesto_celebra.time * Math.PI)) * MOOD_JUMP * this.moodWeight.celebra;
    this.body.position.y = jumping ? Math.sin(Math.PI * swingProgress) * JUMP_HEIGHT : hop;

    // Golpe: durante el swing el clip va fijado al progreso; al cargar se queda en su primera pose.
    const name = shotClip(shotType, shotSide);
    const scale = shotType === 'drop' ? DROP_SCALE : 1;
    const target = {};
    if (swinging) {
      for (const n of this.shotNames) this.shotWeight[n] = 0;
      this.shotWeight[name] = scale;
      this.actions[name].time = easeInOut(swingProgress) * this.actions[name].getClip().duration;
      this.lastShot = name;
    } else {
      if (charge > 0 && (name !== this.lastShot || this.shotWeight[name] < 0.05)) {
        if (name === this.lastShot) this.lastShot = null;
        this.actions[name].time = 0;
        target[name] = charge * scale;
      }
      for (const n of this.shotNames) this.shotWeight[n] = lerp(this.shotWeight[n], target[n] ?? 0, k);
    }

    let shotTotal = 0;
    for (const n of this.shotNames) shotTotal += this.shotWeight[n];
    const norm = shotTotal > 1 ? 1 / shotTotal : 1;
    for (const n of this.shotNames) this.actions[n].setEffectiveWeight(this.shotWeight[n] * norm);
    const upperShot = 1 - Math.min(1, shotTotal);
    for (const n in MOOD_RATE) this.actions[`gesto_${n}`].setEffectiveWeight(upperShot * this.moodWeight[n]);
    const upperFree = upperShot * (1 - moodTotal);
    const amp = this.runAmp;

    const cycle = this.phase / TAU;
    this.actions.carrera_arriba.time = cycle;
    this.actions.carrera_abajo.time = cycle;
    this.actions.parado_arriba.setEffectiveWeight(upperFree * (1 - amp));
    this.actions.carrera_arriba.setEffectiveWeight(upperFree * amp);
    this.actions.parado_abajo.setEffectiveWeight(1 - amp);
    this.actions.carrera_abajo.setEffectiveWeight(amp);
    this.mixer.update(0);
  }

  // Devuelve cuánto pesan los gestos en total (0-1).
  #updateMood(dt, cut) {
    this.moodLeft = cut ? 0 : Math.max(0, this.moodLeft - dt);
    const k = 1 - Math.exp(-9 * dt);
    let total = 0;
    for (const [n, rate] of Object.entries(MOOD_RATE)) {
      const a = this.actions[`gesto_${n}`];
      a.time = (a.time + dt * rate) % 1;
      this.moodWeight[n] = lerp(this.moodWeight[n], this.moodLeft > 0 && n === this.mood ? 1 : 0, k);
      total += this.moodWeight[n];
    }
    return Math.min(1, total);
  }
}
