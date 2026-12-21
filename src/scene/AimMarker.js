import * as THREE from 'three';
import { COURT } from '../config/constants.js';

// Retícula de apuntado (anillo + punto en el suelo). Fuera de la pista se dibuja por encima de
// cristales y reja y algo más grande, para que se vea al apuntar un globo o remate por 3 / por 4.
const OUT_SCALE = 1.5;
const OUT_RENDER_ORDER = 10;

export function createAimMarker(scene, color, visible) {
  const marker = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 32), mat);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), mat);
  ring.rotation.x = dot.rotation.x = -Math.PI / 2;
  marker.add(ring, dot);
  marker.visible = visible;
  marker.userData = { mat, out: false };
  scene.add(marker);
  return marker;
}

export function placeAimMarker(marker, aimPos, charge) {
  const out = Math.abs(aimPos.x) > COURT.WIDTH / 2 || Math.abs(aimPos.z) > COURT.LENGTH / 2;
  const d = marker.userData;
  if (out !== d.out) {
    d.out = out;
    d.mat.depthTest = !out;
    for (const m of marker.children) m.renderOrder = out ? OUT_RENDER_ORDER : 0;
  }
  marker.position.set(aimPos.x, 0.02, aimPos.z);
  marker.scale.setScalar((1 + charge * 0.6) * (out ? OUT_SCALE : 1));
}
