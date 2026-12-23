import * as THREE from 'three';

// Confeti al ganar el partido: papelitos que caen girando sobre la pista durante unos segundos.
const COUNT = 220;
const TIME = 5;
const COLORS = [0xffd166, 0xff6b75, 0x6ea0ff, 0x4ade80, 0xffffff];
const AREA = { X: 7, Z: 8, Y: [5, 9] };
const rand = (min, max) => min + Math.random() * (max - min);

export class Confetti {
  constructor(scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.18), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const c = new THREE.Color();
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, c.setHex(COLORS[i % COLORS.length]));
    this.bits = Array.from({ length: COUNT }, () => ({ pos: new THREE.Vector3(), rot: new THREE.Euler(), fall: 0, spin: 0, sway: 0 }));
    this.dummy = new THREE.Object3D();
    this.left = 0;
    scene.add(this.mesh);
  }

  start() {
    for (const b of this.bits) {
      b.pos.set(rand(-AREA.X, AREA.X), rand(...AREA.Y), rand(-AREA.Z, AREA.Z));
      b.rot.set(rand(0, 6), rand(0, 6), rand(0, 6));
      Object.assign(b, { fall: rand(0.9, 1.9), spin: rand(2, 7), sway: rand(0, 6) });
    }
    this.left = TIME;
    this.mesh.visible = true;
  }

  stop() {
    this.left = 0;
    this.mesh.visible = false;
  }

  update(dt) {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) return this.stop();
    this.bits.forEach((b, i) => {
      b.sway += dt * 2.5;
      if (b.pos.y > 0.03) {
        b.pos.y = Math.max(0.03, b.pos.y - b.fall * dt);
        b.pos.x += Math.sin(b.sway) * 0.5 * dt;
        b.rot.x += b.spin * dt;
        b.rot.y += b.spin * 0.6 * dt;
      } else b.rot.set(-Math.PI / 2, 0, b.rot.z);
      this.dummy.position.copy(b.pos);
      this.dummy.rotation.copy(b.rot);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
