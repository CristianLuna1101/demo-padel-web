import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MACHINE_POS } from '../game/Practice.js';

// Lo que se ve en la pista en el modo práctica: la máquina que lanza las bolas y el círculo al que apuntar.
const TARGET_COLOR = 0x4ade80;
const FLASH_TIME = 0.5;

function machine() {
  const paint = (geo, hex) => {
    const c = new THREE.Color(hex);
    const n = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    return geo;
  };
  const parts = [
    paint(new THREE.BoxGeometry(0.62, 0.62, 0.55).translate(0, 0.5, 0), 0x1d232b),
    paint(new THREE.BoxGeometry(0.64, 0.1, 0.57).translate(0, 0.62, 0), 0xd8f53a),
    paint(new THREE.CylinderGeometry(0.42, 0.28, 0.3, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.96, 0), 0x3a4656),
    paint(new THREE.CylinderGeometry(0.09, 0.09, 0.4, 14).rotateX(Math.PI / 2 - 0.35).translate(0, 0.88, 0.36), 0x6b7480),
  ];
  for (const x of [-0.27, 0.27]) parts.push(paint(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 16).rotateZ(Math.PI / 2).translate(x, 0.14, -0.1), 0x111111));
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => g.toNonIndexed())), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }));
  mesh.position.set(MACHINE_POS.x, 0, MACHINE_POS.z - 0.35);
  mesh.castShadow = true;
  return mesh;
}

export class Practice3D {
  constructor(scene) {
    this.machine = machine();
    const mat = { color: TARGET_COLOR, transparent: true, depthWrite: false };
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48), new THREE.MeshBasicMaterial({ ...mat, opacity: 0.95 }));
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ ...mat, opacity: 0.22 }));
    this.target = new THREE.Group().add(this.ring, this.disc);
    this.target.rotation.x = -Math.PI / 2;
    this.target.position.y = 0.015;
    this.flash = 0;
    scene.add(this.machine, this.target);
    this.hide();
  }

  hide() {
    this.machine.visible = this.target.visible = false;
  }

  hit() {
    this.flash = FLASH_TIME;
  }

  // Al acertar, el círculo del punto anterior destella antes de pasar al siguiente.
  update(practice, dt) {
    const { drill, target } = practice;
    this.machine.visible = !drill.serve && !drill.coach;
    this.target.visible = !!target;
    if (!target) return;
    this.flash = Math.max(0, this.flash - dt);
    const f = this.flash / FLASH_TIME;
    this.target.position.x = target.x;
    this.target.position.z = target.z;
    this.target.scale.setScalar(target.r * (1 + 0.12 * f));
    this.disc.material.opacity = 0.22 + 0.5 * f;
  }
}
