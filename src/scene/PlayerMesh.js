import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { BasicPlayerMesh } from './BasicPlayerMesh.js';

// Jugador 3D (assets/modelos/jugador.glb, generado con tools/modelos y comprimido con meshoptimizer)
// animado con AnimationMixer: piernas (parado/carrera) y tronco (parado/carrera/golpe) se mezclan por separado.
const MODEL_URL = new URL('../../assets/modelos/jugador.glb', import.meta.url).href;

const MAX_YAW = 0.6;
const STRIDE = 2.4;
const RUN_SPEED_REF = 5;
const JUMP_HEIGHT = 0.28;
const DROP_SCALE = 0.55;
const TURN_RATE = 14;
const TAU = Math.PI * 2;

const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function shotClip(shotType, shotSide) {
  if (shotType === 'bandeja') return 'golpe_bandeja';
  if (shotType === 'remate' || shotType === 'kill') return 'golpe_smash';
  return shotSide === 'backhand' ? 'golpe_backhand' : 'golpe_forehand';
}

let template = null;

export class PlayerMesh {
  // Carga el modelo una vez antes de crear jugadores. Si falla se usa el muñeco de piezas.
  static async preload() {
    try {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      template = await loader.loadAsync(MODEL_URL);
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
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      // La malla animada puede salirse de su caja original al golpear; no la recortamos.
      o.frustumCulled = false;
      if (o.material.name === 'shirt') {
        o.material = o.material.clone();
        o.material.color.set(color);
      }
    });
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

    this.aimMarker = new THREE.Group();
    const markerMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 32), markerMat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), markerMat);
    ring.rotation.x = dot.rotation.x = -Math.PI / 2;
    this.aimMarker.add(ring, dot);
    this.aimMarker.visible = showAimMarker;
    scene.add(this.aimMarker);

    this.prevPos = null;
    this.prevTime = performance.now();
    this.phase = 0;
    this.runAmp = 0;
    this.turn = 0;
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
    this.aimMarker.position.set(aimPos.x, 0.02, aimPos.z);
    this.aimMarker.scale.setScalar(1 + charge * 0.6);
    if (!this.root.visible) return;

    const facing = aimPos.z > pos.z ? Math.PI : 0;
    let yaw = Math.atan2(-(aimPos.x - pos.x), -(aimPos.z - pos.z)) - facing;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const swinging = swingProgress > 0;
    const backTurn = shotType === 'contrapared' && (swinging || charge > 0) ? Math.PI : 0;
    this.turn = lerp(this.turn, backTurn, 1 - Math.exp(-TURN_RATE * dt));
    this.root.rotation.y = facing + this.turn + Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw * 0.5)) * (1 - this.turn / Math.PI);
    const jumping = swinging && (shotType === 'remate' || shotType === 'kill');
    this.body.position.y = jumping ? Math.sin(Math.PI * swingProgress) * JUMP_HEIGHT : 0;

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
    const upperFree = 1 - Math.min(1, shotTotal);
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
}
