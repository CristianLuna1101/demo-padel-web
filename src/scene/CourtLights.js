import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COURT } from '../config/constants.js';

// La luz de la pista: la principal, que es la única que da sombras; cuatro focos sobre las esquinas; la que llega de
// todas partes, y un entorno para que cristal y metal reflejen. Cada sitio dice la suya (ver places/).
const SPOT = { X: COURT.HALF_WIDTH + 1.1, Y: 10.2, Z: COURT.HALF_LENGTH - 2.5, COLOR: 0xfff1dc, ANGLE: 0.85, PENUMBRA: 0.6, DECAY: 1.1, DISTANCE: 35 };

export class CourtLights {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.around = new THREE.HemisphereLight();
    this.all = new THREE.AmbientLight();
    this.sun = this.#makeSun();
    this.spots = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => this.#makeSpot(sx, sz)));
    scene.add(this.around, this.all, this.sun, this.sun.target, ...this.spots.flatMap((spot) => [spot, spot.target]));
    for (const { target } of this.spots) target.updateMatrixWorld();
  }

  set({ exposure, background, reflections, around, sun, spots }) {
    this.renderer.toneMappingExposure = exposure;
    this.scene.background = new THREE.Color(background);
    this.scene.environmentIntensity = reflections;
    this.around.color.set(around.sky);
    this.around.groundColor.set(around.ground);
    this.around.intensity = around.power;
    this.all.intensity = around.all;
    this.sun.color.set(sun.color);
    this.sun.intensity = sun.power;
    this.from = sun.from;
    for (const spot of this.spots) {
      spot.intensity = spots;
      spot.visible = spots > 0;
    }
  }

  // swapped: tras cambiar de lado, la luz viene de la otra punta.
  turn(swapped) {
    const [x, y, z] = this.from;
    const sign = swapped ? -1 : 1;
    this.sun.position.set(x * sign, y, z * sign);
  }

  #makeSun() {
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    sun.shadow.mapSize.set(1024, 1024);
    // Las sombras se dibujan a lo largo de la pista, que si no en dos de las esquinas no habría, y llegan hasta donde se puede
    // salir por la puerta.
    const { camera } = sun.shadow;
    camera.up.set(0, 0, -1);
    camera.right = COURT.HALF_WIDTH + 4.5;
    camera.left = -camera.right;
    camera.top = COURT.HALF_LENGTH + 2;
    camera.bottom = -camera.top;
    camera.near = 1;
    camera.far = 40;
    return sun;
  }

  #makeSpot(sx, sz) {
    const spot = new THREE.SpotLight(SPOT.COLOR, 0, SPOT.DISTANCE, SPOT.ANGLE, SPOT.PENUMBRA, SPOT.DECAY);
    spot.position.set(sx * SPOT.X, SPOT.Y, sz * SPOT.Z);
    spot.target.position.set(-sx * 1.5, 0, sz * 3);
    return spot;
  }
}
