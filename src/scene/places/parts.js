import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Lo común de los sitios donde se juega: el reloj, el azar, el suelo y muchas piezas dibujadas de una vez.

// Mueve al público, las olas y las palmeras (lo lleva Arena.js).
export const time = { value: 0 };

// Azar repetible: cada sitio sale siempre igual.
export function repeatable(seed) {
  let s = seed;
  const next = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return { next, between: (a, b) => a + (b - a) * next(), pick: (list) => list[Math.floor(next() * list.length)] };
}

// Piezas de un color cada una que se juntan en una sola malla.
const tint = new THREE.Color();
export class Parts {
  #list = [];

  // shine: por encima de 1, más clara de lo que saldría con la luz que le da.
  add(geo, color, shine = 1) {
    const piece = geo.index ? geo.toNonIndexed() : geo;
    piece.deleteAttribute('uv');
    const colors = new Float32Array(piece.attributes.position.count * 3);
    tint.set(color).multiplyScalar(shine);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.#list.push(piece);
    return this;
  }

  box(w, h, d, x, y, z, color, shine) {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, shine);
  }

  mesh(material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })) {
    return new THREE.Mesh(mergeGeometries(this.#list), material);
  }
}

export function addGround(group, { width, length, x = 0, y = -0.02, z = 0, material }) {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(x, y, z);
  ground.receiveShadow = true;
  group.add(ground);
}

// Una malla con su sombra en el suelo: ella misma, aplastada en la dirección de la luz. Donde se juntan varias sombras no
// oscurece más, porque se queda el color más oscuro de los dos.
export function addWithShadow(group, mesh, { from: [x, y, z], color }) {
  const flat = new THREE.Matrix4().set(1, -x / y, 0, 0, 0, 0, 0, -0.005, 0, -z / y, 1, 0, 0, 0, 0, 1);
  const geo = new THREE.BufferGeometry().setAttribute('position', mesh.geometry.attributes.position.clone()).applyMatrix4(flat);
  const shadow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MinEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  }));
  shadow.renderOrder = -1;
  group.add(shadow, mesh);
}
