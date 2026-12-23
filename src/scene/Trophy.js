import * as THREE from 'three';

// Copa de metal que levanta quien gana un torneo.
const PROFILE = [[0, 0], [0.062, 0], [0.064, 0.022], [0.046, 0.034], [0.018, 0.056], [0.015, 0.1], [0.028, 0.124], [0.07, 0.158], [0.09, 0.205], [0.098, 0.275], [0.091, 0.276], [0.083, 0.21], [0.06, 0.168], [0, 0.152]];
const HAND_DROP = 0.045;

export class Trophy {
  constructor() {
    // Con reflejos tan suaves, un metal puro se vería casi negro: se le da algo de luz propia.
    this.material = new THREE.MeshStandardMaterial({ metalness: 0.55, roughness: 0.22, emissiveIntensity: 0.22 });
    this.root = new THREE.Group();
    const cup = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 32);
    const handle = () => new THREE.TorusGeometry(0.042, 0.0085, 8, 18, Math.PI * 1.15).rotateZ(-Math.PI * 0.58);
    const parts = [cup, handle().translate(0.088, 0.215, 0), handle().rotateY(Math.PI).translate(-0.088, 0.215, 0)];
    for (const g of parts) {
      const m = new THREE.Mesh(g, this.material);
      m.castShadow = true;
      this.root.add(m);
    }
    // Se sujeta por el pie: con el brazo en alto, la mano queda boca abajo.
    this.root.rotation.x = Math.PI;
    this.root.position.y = -HAND_DROP;
  }

  // La pone en la mano izquierda de un jugador (ver PlayerMesh).
  give(mesh, color) {
    this.material.color.set(color);
    this.material.emissive.set(color);
    mesh.root.getObjectByName('handL')?.add(this.root);
  }

  remove() {
    this.root.removeFromParent();
  }
}
