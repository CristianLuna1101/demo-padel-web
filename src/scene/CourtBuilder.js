import * as THREE from 'three';
import { COURT, COLORS } from '../config/constants.js';

const GROUND_COLOR = 0x8a8f94;
// Texturas propias (tools/texturas/generar_texturas.py). Se cargan en segundo plano: la pista sale al momento con su color.
const TEX_URL = new URL('../../assets/texturas/', import.meta.url).href;
const loader = new THREE.TextureLoader();
const ANISOTROPY = 4;
function texture(name, { repeat = [1, 1], color = false } = {}) {
  const t = loader.load(`${TEX_URL}${name}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = ANISOTROPY;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// UV en metros: una sola textura repetida sirve para paños de cualquier tamaño.
function uvMeters(geo, w, h, tile) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
  return geo;
}
const FENCE_TILE = 0.2;
const NET_TILE = 0.18;

export class CourtBuilder {
  build(scene) {
    const court = new THREE.Group();
    court.name = 'court';

    this.#buildFloor(court);
    this.#buildLines(court);
    this.#buildNet(court);
    this.#buildGlass(court);
    this.#buildFences(court);

    court.traverse((obj) => {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    });
    scene.add(court);
    court.updateMatrixWorld(true);
    return court;
  }

  #buildFloor(group) {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: GROUND_COLOR, map: texture('hormigon.jpg', { repeat: [15, 15], color: true }), roughness: 0.95, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    group.add(ground);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(COURT.WIDTH, COURT.LENGTH),
      new THREE.MeshStandardMaterial({
        map: texture('cesped.jpg', { repeat: [5, 10], color: true }),
        normalMap: texture('cesped_normal.jpg', { repeat: [5, 10] }),
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.92,
        metalness: 0,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);
  }

  #buildLines(group) {
    const mat = new THREE.MeshStandardMaterial({ color: COLORS.LINE, roughness: 0.85, metalness: 0 });
    const w = COURT.LINE_WIDTH;
    const y = COURT.LINE_HEIGHT;
    const addLine = (sx, sz, x, z) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, y, z);
      group.add(line);
    };

    for (const s of [-1, 1]) {
      addLine(COURT.WIDTH, w, 0, s * COURT.SERVICE_LINE_Z);
      addLine(w, COURT.SERVICE_LINE_Z, 0, s * COURT.SERVICE_LINE_Z / 2);
    }
  }

  #buildNet(group) {
    const { NET, WIDTH, HALF_WIDTH } = COURT;
    const segX = 40;
    const segY = 12;
    const geo = new THREE.PlaneGeometry(WIDTH, 1, segX, segY);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = (pos.getY(i) + 0.5);
      const top = NET.HEIGHT_CENTER + (NET.HEIGHT_POST - NET.HEIGHT_CENTER) * (x / HALF_WIDTH) ** 2;
      pos.setY(i, t * top);
    }
    geo.computeVertexNormals();

    const net = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0x2a2a2a,
        map: texture('reja.png', { color: true }),
        transparent: true,
        depthWrite: false,
        alphaTest: 0.02,
        side: THREE.DoubleSide,
        roughness: 0.9,
      })
    );
    uvMeters(geo, WIDTH, 1, NET_TILE);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, (pos.getY(i) / NET_TILE));
    net.position.z = NET.Z;
    group.add(net);

    const tapePts = [];
    for (let i = 0; i <= segX; i++) {
      const x = -HALF_WIDTH + (WIDTH * i) / segX;
      const yTop = NET.HEIGHT_CENTER + (NET.HEIGHT_POST - NET.HEIGHT_CENTER) * (x / HALF_WIDTH) ** 2;
      tapePts.push(new THREE.Vector3(x, yTop - NET.TAPE_HEIGHT / 2, NET.Z));
    }
    const tape = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), segX, NET.TAPE_HEIGHT / 2, 4, false),
      new THREE.MeshStandardMaterial({ color: COLORS.NET_TAPE, roughness: 0.6 })
    );
    group.add(tape);

    const postGeo = new THREE.BoxGeometry(NET.POST_SIZE, NET.HEIGHT_POST, NET.POST_SIZE);
    const postMat = new THREE.MeshStandardMaterial({ color: COLORS.POST, metalness: 0.6, roughness: 0.4 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(s * (HALF_WIDTH - NET.POST_SIZE / 2), NET.HEIGHT_POST / 2, NET.Z);
      group.add(post);
    }
  }

  #buildGlass(group) {
    const { GLASS, WIDTH, HALF_WIDTH, HALF_LENGTH } = COURT;
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS.GLASS,
      transparent: true,
      opacity: 0.13,
      alphaMap: texture('cristal.jpg', { repeat: [3, 1.2] }),
      roughness: 0.05,
      metalness: 0,
      envMapIntensity: 0.7,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const edgeMat = new THREE.LineBasicMaterial({ color: COLORS.FRAME });

    const addPanel = (w, h, x, z, rotY) => {
      const geo = new THREE.BoxGeometry(w, h, GLASS.THICKNESS);
      const panel = new THREE.Mesh(geo, mat);
      panel.position.set(x, h / 2, z);
      panel.rotation.y = rotY;
      panel.renderOrder = 1;
      group.add(panel);

      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      edges.position.copy(panel.position);
      edges.rotation.y = rotY;
      group.add(edges);
    };

    for (const sz of [-1, 1]) {
      addPanel(WIDTH, GLASS.BACK.HEIGHT, 0, sz * HALF_LENGTH, 0);
      for (const sx of [-1, 1]) {
        for (const part of [GLASS.SIDE_TALL, GLASS.SIDE_LOW]) {
          const len = part.Z_MAX - part.Z_MIN;
          const zc = sz * (part.Z_MIN + len / 2);
          addPanel(len, part.HEIGHT, sx * HALF_WIDTH, zc, Math.PI / 2);
        }
      }
    }
  }

  #buildFences(group) {
    const { FENCE, HALF_WIDTH, DOOR } = COURT;
    const len = FENCE.Z_MAX - FENCE.Z_MIN;
    const meshMat = new THREE.MeshStandardMaterial({
      color: COLORS.FENCE,
      map: texture('reja.png', { color: true }),
      transparent: true,
      depthWrite: false,
      alphaTest: 0.02,
      side: THREE.DoubleSide,
      metalness: 0.55,
      roughness: 0.45,
    });
    const frameMat = new THREE.MeshStandardMaterial({ color: COLORS.FRAME, metalness: 0.7, roughness: 0.4 });
    const postGeo = new THREE.BoxGeometry(FENCE.FRAME_SIZE, FENCE.HEIGHT, FENCE.FRAME_SIZE);
    const railGeo = new THREE.BoxGeometry(FENCE.FRAME_SIZE, FENCE.FRAME_SIZE, len);
    const doorW = DOOR.Z_MAX - DOOR.Z_MIN;
    const lintelGeo = new THREE.BoxGeometry(FENCE.FRAME_SIZE, FENCE.FRAME_SIZE, doorW);
    // Reja en tres paños: antes de la puerta, después y encima del dintel.
    const panels = [
      { z0: FENCE.Z_MIN, z1: DOOR.Z_MIN, y0: 0 },
      { z0: DOOR.Z_MAX, z1: FENCE.Z_MAX, y0: 0 },
      { z0: DOOR.Z_MIN, z1: DOOR.Z_MAX, y0: DOOR.HEIGHT },
    ].map((p) => {
      const w = p.z1 - p.z0;
      const h = FENCE.HEIGHT - p.y0;
      const geo = uvMeters(new THREE.PlaneGeometry(w, h), w, h, FENCE_TILE);
      return { geo, zc: p.z0 + w / 2, yc: p.y0 + h / 2 };
    });

    for (const sx of [-1, 1]) {
      const x = sx * HALF_WIDTH;
      for (const sz of [-1, 1]) {
        const zc = sz * (FENCE.Z_MIN + len / 2);

        for (const p of panels) {
          const wire = new THREE.Mesh(p.geo, meshMat);
          wire.position.set(x, p.yc, sz * p.zc);
          wire.rotation.y = Math.PI / 2;
          group.add(wire);
        }

        const rail = new THREE.Mesh(railGeo, frameMat);
        rail.position.set(x, FENCE.HEIGHT - FENCE.FRAME_SIZE / 2, zc);
        group.add(rail);

        const lintel = new THREE.Mesh(lintelGeo, frameMat);
        lintel.position.set(x, DOOR.HEIGHT, sz * (DOOR.Z_MIN + doorW / 2));
        group.add(lintel);

        const postZ = [DOOR.Z_MIN, DOOR.Z_MAX];
        for (let z = FENCE.Z_MIN; z <= FENCE.Z_MAX; z += 2) postZ.push(z);
        for (const z of postZ) {
          const post = new THREE.Mesh(postGeo, frameMat);
          post.position.set(x, FENCE.HEIGHT / 2, sz * z);
          group.add(post);
        }
      }
    }
  }
}
