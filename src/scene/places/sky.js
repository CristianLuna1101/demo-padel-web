import * as THREE from 'three';

// El cielo: media esfera pintada en un lienzo, desde lo más alto hasta un poco por debajo del horizonte, y las montañas
// del fondo. No les afecta la luz: se ven del color que se les da.
const SKY = { RADIUS: 170, BELOW: 14, WIDTH: 2048, HEIGHT: 1024 };
const DEG = Math.PI / 180;

// Pincel del cielo, en grados: `side` da la vuelta desde el fondo de la pista hacia la derecha y `up` es la altura.
class Brush {
  constructor() {
    this.canvas = Object.assign(document.createElement('canvas'), { width: SKY.WIDTH, height: SKY.HEIGHT });
    this.g = this.canvas.getContext('2d');
    this.perSide = SKY.WIDTH / 360;
    this.perUp = SKY.HEIGHT / (90 + SKY.BELOW);
  }

  // Degradado de arriba abajo: [[altura, color], ...]
  gradient(stops) {
    const fill = this.g.createLinearGradient(0, 0, 0, SKY.HEIGHT);
    for (const [up, color] of stops) fill.addColorStop((90 - up) / (90 + SKY.BELOW), color);
    this.g.fillStyle = fill;
    this.g.fillRect(0, 0, SKY.WIDTH, SKY.HEIGHT);
  }

  // Mancha redonda que se apaga hacia fuera: el resplandor del sol o un trozo de nube. color: 'r, g, b'.
  glow(side, up, wide, high, color, strength) {
    const { g } = this;
    const x = ((1.75 - side / 360) % 1) * SKY.WIDTH;
    const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, k] of [[0, 1], [0.35, 0.72], [0.7, 0.2], [1, 0]]) fill.addColorStop(at, `rgba(${color}, ${strength * k})`);
    g.fillStyle = fill;
    // Lo que se sale por un borde sigue por el otro.
    for (const at of [x - SKY.WIDTH, x, x + SKY.WIDTH]) {
      if (Math.abs(at - SKY.WIDTH / 2) > SKY.WIDTH / 2 + wide * this.perSide) continue;
      g.setTransform(wide * this.perSide, 0, 0, high * this.perUp, at, (90 - up) * this.perUp);
      g.fillRect(-1, -1, 2, 2);
    }
    g.resetTransform();
  }
}

export function addSky(group, paint) {
  const brush = new Brush();
  paint(brush);
  const map = new THREE.CanvasTexture(brush.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const geo = new THREE.SphereGeometry(SKY.RADIUS, 48, 24, 0, 2 * Math.PI, 0, (90 + SKY.BELOW) * DEG);
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, depthWrite: false, toneMapped: false }));
  sky.renderOrder = -2;
  group.add(sky);
}

// Montañas a lo lejos: una franja de `from` a `to` grados cuya altura (en metros) da height(k), con k de 0 a 1.
export function addRidge(group, { from, to, radius, height, top, foot, step = 1.5 }) {
  const [high, low] = [new THREE.Color(top), new THREE.Color(foot)];
  const position = [];
  const color = [];
  const index = [];
  const n = Math.ceil((to - from) / step);
  for (let i = 0; i <= n; i++) {
    const side = (from + ((to - from) * i) / n) * DEG;
    const x = Math.sin(side) * radius;
    const z = -Math.cos(side) * radius;
    position.push(x, -30, z, x, height(i / n), z);
    color.push(...low.toArray(), ...high.toArray());
    if (i < n) index.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  const ridge = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
  ridge.renderOrder = -1;
  group.add(ridge);
}
