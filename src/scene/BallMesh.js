import * as THREE from 'three';
import { COLORS } from '../config/constants.js';

const VISUAL_RADIUS = 0.08;
// Un borde oscuro, para que destaque también contra la arena o el cielo.
const EDGE = { SIZE: 1.3, COLOR: 0x1d2a08, OPACITY: 0.6 };

// Estela fina detrás de la bola tras cada golpe: una cinta que mira a la cámara, más estrecha y
// transparente hacia la cola, que se apaga sola en menos de un segundo.
const TRAIL = {
  POINTS: 22,        // puntos guardados de la trayectoria
  STEP: 0.11,        // metros entre puntos (no depende de los FPS)
  WIDTH: 0.045,      // ancho junto a la bola (la bola mide 0.16)
  FADE: 1.2,         // por segundo: la estela dura ~0.3-0.8 s según la fuerza del golpe
  MIN_SPEED: 4,      // golpes más lentos (dejadas suaves) apenas dejan estela
  FULL_SPEED: 20,
  JUMP: 2,           // un salto mayor es un saque/reinicio: se borra la estela
  COLOR: new THREE.Color(0xf4ffc8),
};

export class BallMesh {
  constructor(scene, camera = null) {
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(VISUAL_RADIUS, 20, 14),
      new THREE.MeshStandardMaterial({
        color: COLORS.BALL,
        emissive: COLORS.BALL,
        emissiveIntensity: 0.35,
        roughness: 0.6,
      })
    );
    this.mesh.castShadow = true;
    this.mesh.add(new THREE.Mesh(
      new THREE.SphereGeometry(VISUAL_RADIUS * EDGE.SIZE, 20, 14),
      new THREE.MeshBasicMaterial({ color: EDGE.COLOR, side: THREE.BackSide, transparent: true, opacity: EDGE.OPACITY, depthWrite: false })
    ));
    scene.add(this.mesh);

    this.camera = camera;
    this.points = [];
    this.strength = 0;
    const n = TRAIL.POINTS + 1;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const index = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    this.trail = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    scene.add(this.trail);
    this.last = null;
  }

  // Llamar en cada golpe (también el saque) con la velocidad de salida de la bola.
  kickTrail(speed) {
    const k = (speed - TRAIL.MIN_SPEED) / (TRAIL.FULL_SPEED - TRAIL.MIN_SPEED);
    this.strength = Math.min(1, Math.max(0.35, k));
    this.points.length = 0; // lo de antes del golpe es la bola que venía: no forma parte de la estela
  }

  update(pos, dt = 1 / 60) {
    const y = Math.max(pos.y, VISUAL_RADIUS);
    this.mesh.position.set(pos.x, y, pos.z);
    this.#track(pos.x, y, pos.z, dt);
  }

  #track(x, y, z, dt) {
    const p = this.mesh.position;
    if (this.last && this.last.distanceTo(p) > TRAIL.JUMP) {
      this.points.length = 0;
      this.strength = 0;
    }
    this.last = (this.last ?? new THREE.Vector3()).copy(p);
    const head = this.points[0];
    if (!head || head.distanceTo(p) >= TRAIL.STEP) {
      this.points.unshift(new THREE.Vector3(x, y, z));
      if (this.points.length > TRAIL.POINTS) this.points.pop();
    }
    this.strength = Math.max(0, this.strength - TRAIL.FADE * dt);
    if (this.strength <= 0 || !this.camera || !this.mesh.visible || this.points.length < 2) {
      this.trail.visible = false;
      return;
    }
    this.#build();
  }

  #build() {
    const pos = this.trail.geometry.attributes.position;
    const col = this.trail.geometry.attributes.color;
    const pts = [this.mesh.position, ...this.points];
    const n = pts.length;
    const cam = this.camera.position;
    const dir = new THREE.Vector3();
    const view = new THREE.Vector3();
    const side = new THREE.Vector3();
    const c = TRAIL.COLOR;
    for (let i = 0; i < TRAIL.POINTS + 1; i++) {
      const j = Math.min(i, n - 1);
      const p = pts[j];
      const a = pts[Math.max(0, j - 1)];
      const b = pts[Math.min(n - 1, j + 1)];
      dir.subVectors(a, b);
      view.subVectors(cam, p);
      side.crossVectors(dir, view).normalize();
      const t = j / (n - 1);                  // 0 en la bola, 1 en la cola
      const w = TRAIL.WIDTH * (1 - t) * 0.5;
      const alpha = i < n ? this.strength * (1 - t) ** 1.5 * 0.85 : 0;
      for (let s = 0; s < 2; s++) {
        const k = i * 2 + s;
        const sign = s ? -1 : 1;
        pos.setXYZ(k, p.x + side.x * w * sign, p.y + side.y * w * sign, p.z + side.z * w * sign);
        col.setXYZW(k, c.r, c.g, c.b, alpha);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.trail.visible = true;
  }
}
