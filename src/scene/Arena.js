import * as THREE from 'three';
import { FLOORS } from '../config/courts.js';
import { CourtBuilder } from './CourtBuilder.js';
import { CourtLights } from './CourtLights.js';
import { beach } from './places/beach.js';
import { hall } from './places/hall.js';
import { time } from './places/parts.js';
import { roof } from './places/roof.js';
import { calmDown, cheer } from './places/stands.js';

// La pista y el sitio donde está, con su luz (ver courts.js). Cada sitio se monta la primera vez que se elige.
const PLACES = { hall, beach, roof };

export class Arena {
  constructor(scene, renderer) {
    this.scene = scene;
    this.court = new CourtBuilder(scene);
    this.lights = new CourtLights(scene, renderer);
    this.groups = {};
  }

  set({ place, floor }) {
    this.court.paint(FLOORS[floor].color);
    if (place === this.place) return;
    this.place = place;
    this.groups[place] ??= this.#build(place);
    for (const [name, group] of Object.entries(this.groups)) group.visible = name === place;
    this.lights.set(PLACES[place].light);
    this.turn(this.turned);
  }

  // Al cambiar de lado se ve la otra punta.
  turn(swapped = false) {
    this.turned = swapped;
    this.lights.turn(swapped);
    const group = this.groups[this.place];
    const angle = swapped ? Math.PI : 0;
    if (group.rotation.y === angle) return;
    PLACES[this.place].turn?.(group, swapped);
    group.rotation.y = angle;
    group.updateMatrix();
    group.updateMatrixWorld(true);
  }

  // level 0..1: con cuánta fuerza celebra. fans 0..1: qué parte del público lo hace.
  cheer(level, fans = 0.8) {
    cheer(level, fans);
  }

  update(dt) {
    time.value += dt;
    calmDown(dt);
  }

  #build(place) {
    const group = new THREE.Group();
    PLACES[place].build(group);
    group.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
    this.scene.add(group);
    group.updateMatrixWorld(true);
    return group;
  }
}
