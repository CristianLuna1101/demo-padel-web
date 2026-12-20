import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COURT } from '../config/constants.js';

// Iluminación de pabellón: 4 focos colgados del techo sobre las esquinas de la pista (sin sombras, solo la
// luz principal de main.js las proyecta), luz de cielo/suelo y un entorno para que cristal y metal reflejen.
const TOWER = { X: COURT.HALF_WIDTH + 1.1, Z: COURT.HALF_LENGTH - 2.5, HEIGHT: 10.2 };
const SPOT = { COLOR: 0xfff1dc, INTENSITY: 52, ANGLE: 0.85, PENUMBRA: 0.6, DECAY: 1.1, DISTANCE: 35 };
const HANGER = 1.2; // varilla desde la cercha hasta el foco

export class CourtLights {
  build(scene, renderer) {
    scene.add(new THREE.HemisphereLight(0xcfdcff, 0x23303f, 0.6));
    scene.add(new THREE.AmbientLight(0xffffff, 0.12));

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.35;
    pmrem.dispose();

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.7, roughness: 0.4 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff3dd, emissiveIntensity: 2.2 });
    const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, HANGER, 6);
    const headGeo = new THREE.BoxGeometry(0.9, 0.35, 0.12);
    const group = new THREE.Group();
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * TOWER.X;
        const z = sz * TOWER.Z;
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(x, TOWER.HEIGHT + HANGER / 2, z);
        const head = new THREE.Mesh(headGeo, lampMat);
        head.position.set(x, TOWER.HEIGHT, z);
        head.lookAt(0, 0, sz * 3);
        group.add(pole, head);

        const spot = new THREE.SpotLight(SPOT.COLOR, SPOT.INTENSITY, SPOT.DISTANCE, SPOT.ANGLE, SPOT.PENUMBRA, SPOT.DECAY);
        spot.position.set(x, TOWER.HEIGHT, z);
        spot.target.position.set(-sx * 1.5, 0, sz * 3);
        group.add(spot, spot.target);
      }
    }
    group.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    scene.add(group);
    group.updateMatrixWorld(true);
  }
}
