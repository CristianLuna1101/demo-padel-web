import * as THREE from 'three';

const RING = { INNER: 0.18, OUTER: 0.26, SEGMENTS: 32, Y: 0.01 };
const BOUNCE_COLOR = 0xffffff;
const WALL_COLOR = { glass: 0x38e1ff, fence: 0xffb347, out: 0xff5ccf };
const GHOST_RADIUS = 0.08;

function ring(color) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(RING.INNER, RING.OUTER, RING.SEGMENTS),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

export class ShotMarker {
  constructor(scene) {
    this.enabled = true;
    this.bounceRing = ring(BOUNCE_COLOR);
    this.wallRing = ring(WALL_COLOR.glass);
    this.ghost = new THREE.Mesh(
      new THREE.SphereGeometry(GHOST_RADIUS, 16, 10),
      new THREE.MeshBasicMaterial({ color: WALL_COLOR.glass, transparent: true, opacity: 0.45, depthWrite: false })
    );
    this.stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 1, 6),
      new THREE.MeshBasicMaterial({ color: WALL_COLOR.glass, transparent: true, opacity: 0.4, depthWrite: false })
    );
    this.ghost.visible = false;
    this.stem.visible = false;
    scene.add(this.bounceRing, this.wallRing, this.ghost, this.stem);
  }

  update({ bounce, wall }) {
    const showBounce = this.enabled && !!bounce;
    const showWall = this.enabled && !!wall;
    this.bounceRing.visible = showBounce;
    this.wallRing.visible = this.ghost.visible = this.stem.visible = showWall;
    if (showBounce) this.bounceRing.position.set(bounce.x, RING.Y, bounce.z);
    if (!showWall) return;
    const color = WALL_COLOR[wall.type] ?? WALL_COLOR.glass;
    this.wallRing.material.color.setHex(color);
    this.ghost.material.color.setHex(color);
    this.stem.material.color.setHex(color);
    this.wallRing.position.set(wall.x, RING.Y, wall.z);
    this.ghost.position.set(wall.x, wall.y, wall.z);
    this.stem.scale.y = wall.y;
    this.stem.position.set(wall.x, wall.y / 2, wall.z);
  }
}
