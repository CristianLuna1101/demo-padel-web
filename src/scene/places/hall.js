import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { texture } from '../textures.js';
import { addGround } from './parts.js';
import { addBoards, addStands, SIDE_X } from './stands.js';

// Pabellón de noche: nave con techo y cerchas, y gradas llenas a los lados y en los dos fondos.
const HALL = { HALF_X: 21, HALF_Z: 25, HEIGHT: 12 };
// Focos colgados del techo sobre las esquinas de la pista, con la varilla que los sujeta a la cercha.
const LAMP = { X: 6.1, Y: 10.2, Z: 7.5, HANGER: 1.2 };

export const hall = {
  light: {
    exposure: 0.95,
    background: 0x111820,
    reflections: 0.35,
    around: { sky: 0xcfdcff, ground: 0x23303f, power: 0.6, all: 0.12 },
    sun: { color: 0xfff4e5, power: 2, from: [6, 14, 8] },
    spots: 52,
  },

  build(group) {
    addGround(group, {
      width: 60,
      length: 60,
      material: new THREE.MeshStandardMaterial({ color: 0x8a8f94, map: texture('hormigon.jpg', { repeat: [15, 15], color: true }), roughness: 0.95, metalness: 0 }),
    });
    addHall(group);
    addLamps(group);
    const [side, end] = [2 * (HALL.HALF_Z - 4), 2 * (SIDE_X - 1.5)];
    // La grada de detrás de la cámara queda por debajo de ella.
    const stands = [-1, 1].flatMap((s) => [{ x: s, length: side }, { z: s, length: end }]);
    addStands(group, stands, { rows: 7, stepColor: 0x5b6470, seatColors: [0x1d4ed8, 0x1e40af, 0x2563eb], seed: 11 });
    addBoards(group, [-15, -5, 5, 15], 'TORNEO DE INVIERNO');
  },
};

function addHall(group) {
  const { HALF_X, HALF_Z, HEIGHT } = HALL;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(HALF_X * 2, HEIGHT, HALF_Z * 2), new THREE.MeshLambertMaterial({ color: 0x3a4656, side: THREE.BackSide }));
  walls.position.y = HEIGHT / 2 - 0.1;
  group.add(walls);

  // Franja clara a media altura y cerchas del techo.
  const parts = [];
  for (const s of [-1, 1]) {
    parts.push(new THREE.BoxGeometry(0.1, 0.5, HALF_Z * 2).translate(s * (HALF_X - 0.05), 6.2, 0));
    parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.5, 0.1).translate(0, 6.2, s * (HALF_Z - 0.05)));
  }
  for (let z = -HALF_Z + 2.5; z < HALF_Z; z += 5) {
    parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.35, 0.25).translate(0, HEIGHT - 0.6, z));
    parts.push(new THREE.BoxGeometry(HALF_X * 2, 0.12, 0.12).translate(0, HEIGHT - 1.6, z));
    for (let x = -HALF_X + 3; x < HALF_X; x += 3) parts.push(new THREE.BoxGeometry(0.08, 1.1, 0.08).translate(x, HEIGHT - 1.1, z));
  }
  for (const x of [-12, -4, 4, 12]) parts.push(new THREE.BoxGeometry(0.25, 0.3, HALF_Z * 2).translate(x, HEIGHT - 0.5, 0));
  group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0x6b7480 })));

  // Paneles de luz del techo (solo brillan; la luz de verdad es la de CourtLights.js).
  const panels = [];
  for (let z = -HALF_Z + 2.5; z < HALF_Z; z += 5) {
    for (const x of [-14, -7, 7, 14]) panels.push(new THREE.BoxGeometry(1.6, 0.08, 0.6).translate(x, HEIGHT - 1.75, z));
  }
  group.add(new THREE.Mesh(mergeGeometries(panels), new THREE.MeshBasicMaterial({ color: 0xfff6e6 })));
}

function addLamps(group) {
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.7, roughness: 0.4 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff3dd, emissiveIntensity: 2.2 });
  const rodGeo = new THREE.CylinderGeometry(0.04, 0.04, LAMP.HANGER, 6);
  const lampGeo = new THREE.BoxGeometry(0.9, 0.35, 0.12);
  for (const x of [-LAMP.X, LAMP.X]) {
    for (const s of [-1, 1]) {
      const rod = new THREE.Mesh(rodGeo, rodMat);
      rod.position.set(x, LAMP.Y + LAMP.HANGER / 2, s * LAMP.Z);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, LAMP.Y, s * LAMP.Z);
      lamp.lookAt(0, 0, s * 3);
      group.add(rod, lamp);
    }
  }
}
