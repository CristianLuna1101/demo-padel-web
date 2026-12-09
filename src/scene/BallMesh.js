import * as THREE from 'three';
import { COLORS } from '../config/constants.js';

const VISUAL_RADIUS = 0.08;

export class BallMesh {
  constructor(scene) {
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
    scene.add(this.mesh);
  }

  update(pos) {
    this.mesh.position.set(pos.x, Math.max(pos.y, VISUAL_RADIUS), pos.z);
  }
}
