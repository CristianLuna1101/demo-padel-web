import * as THREE from 'three';

// Texturas propias (tools/texturas/generar_texturas.py). Se cargan en segundo plano: la pista sale al momento con su color.
const TEX_URL = new URL('../../assets/texturas/', import.meta.url).href;
const ANISOTROPY = 4;
const loader = new THREE.TextureLoader();

function setUp(t, repeat, color) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = ANISOTROPY;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const texture = (name, { repeat = [1, 1], color = false } = {}) => setUp(loader.load(`${TEX_URL}${name}`), repeat, color);

// Dibujada aquí mismo, sin descargar nada. draw(lienzo, ancho, alto).
export function drawnTexture(width, height, draw, repeat = [1, 1]) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  draw(canvas.getContext('2d'), width, height);
  return setUp(new THREE.CanvasTexture(canvas), repeat, true);
}

// UV en metros: una sola textura repetida sirve para paños de cualquier tamaño.
export function uvMeters(geo, w, h, tile) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
  return geo;
}
