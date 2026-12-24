import * as THREE from 'three';
import { COURT } from '../config/constants.js';

// Retícula de apuntado (anillo + punto en el suelo). Fuera de la pista se dibuja por encima de
// cristales y reja y algo más grande, para que se vea al apuntar un globo o remate por 3 / por 4.
const OUT_SCALE = 1.5;
const OUT_RENDER_ORDER = 10;

export function createAimMarker(scene, color, visible) {
  const marker = new THREE.Group();
  const flat = (geo, tint) => new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.85, depthWrite: false }));
  // El borde blanco la separa del suelo cuando los dos son del mismo color.
  marker.add(flat(new THREE.RingGeometry(0.32, 0.42, 32), color), flat(new THREE.CircleGeometry(0.07, 12), color), flat(new THREE.RingGeometry(0.42, 0.455, 32), 0xffffff));
  marker.visible = visible;
  marker.userData = { out: false };
  scene.add(marker);
  return marker;
}

export function placeAimMarker(marker, aimPos, charge) {
  const out = Math.abs(aimPos.x) > COURT.WIDTH / 2 || Math.abs(aimPos.z) > COURT.LENGTH / 2;
  const d = marker.userData;
  if (out !== d.out) {
    d.out = out;
    for (const m of marker.children) {
      m.material.depthTest = !out;
      m.renderOrder = out ? OUT_RENDER_ORDER : 0;
    }
  }
  marker.position.set(aimPos.x, 0.02, aimPos.z);
  marker.scale.setScalar((1 + charge * 0.6) * (out ? OUT_SCALE : 1));
}
