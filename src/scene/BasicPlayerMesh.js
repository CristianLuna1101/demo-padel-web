import * as THREE from 'three';

const SKIN = 0xe0ac69;
const SHORTS = 0x1d232b;
const SHOE = 0xf2f2f2;
const SOLE = 0x2b2b2b;
const CAP = 0x111111;
const FRAME = 0x151515;
const FACE = 0xe9e9e9;
const GRIP = 0xf7f7f7;

const HIP_Y = 0.92;
const MAX_YAW = 0.6;
const STRIDE = 2.4;
const RUN_SPEED_REF = 5;
const JUMP_HEIGHT = 0.28;
const DROP_SCALE = 0.55;
const TURN_RATE = 14;

const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function blendPose(a, b, t) {
  const out = {};
  for (const key in a) out[key] = lerp(a[key], b[key], t);
  return out;
}

function samplePoses(keys, t) {
  const f = t * (keys.length - 1);
  const i = Math.min(keys.length - 2, Math.floor(f));
  return blendPose(keys[i], keys[i + 1], f - i);
}

const POSE = {
  rest: { z: 0.35, y: 0.2, x: 0.55, elbow: 0.7, twist: 0.07, lx: 0.25, lz: -0.18, le: 0.4 },
  forehand: [
    { z: 1.25, y: -1.35, x: 0.1, elbow: 0.35, twist: -0.47, lx: 1.15, lz: -0.48, le: 0.4 },
    { z: 0.75, y: 1.45, x: 0.25, elbow: 0.25, twist: 0.5, lx: 0.61, lz: -0.3, le: 0.4 },
  ],
  backhand: [
    { z: -0.85, y: 1.0, x: 0.35, elbow: 1.0, twist: 0.7, lx: 0.6, lz: 0.25, le: 1.1 },
    { z: -0.1, y: 0, x: 1.2, elbow: 0.25, twist: 0.25, lx: 1.0, lz: 0.35, le: 0.5 },
    { z: 1.2, y: 0.5, x: 0.7, elbow: 0.3, twist: -0.35, lx: 0.7, lz: 0.2, le: 0.6 },
  ],
  bandeja: [
    { z: 2.5, y: -0.6, x: 0.0, elbow: 1.6, twist: -0.6, lx: 2.2, lz: -0.3, le: 0.2, lean: -0.1 },
    { z: 2.7, y: 0.3, x: 0.6, elbow: 0.25, twist: -0.1, lx: 1.2, lz: -0.4, le: 0.6, lean: 0.05 },
    { z: 1.0, y: 1.2, x: 0.9, elbow: 0.4, twist: 0.45, lx: 0.5, lz: -0.2, le: 0.5, lean: 0.15 },
  ],
  smash: [
    { z: 2.6, y: -1.0, x: -0.3, elbow: 2.0, twist: -0.8, lx: 2.6, lz: -0.2, le: 0.1, lean: -0.2 },
    { z: 3.0, y: 0, x: 0.3, elbow: 0.1, twist: 0.0, lx: 1.4, lz: -0.4, le: 0.6, lean: 0.1 },
    { z: 0.6, y: 0.8, x: 1.4, elbow: 0.3, twist: 0.7, lx: 0.4, lz: -0.3, le: 0.8, lean: 0.35 },
  ],
};
for (const key in POSE) {
  if (Array.isArray(POSE[key])) for (const k of POSE[key]) k.lean ??= 0;
  else POSE[key].lean ??= 0;
}
POSE.dropForehand = POSE.forehand.map((k) => blendPose(POSE.rest, k, DROP_SCALE));
POSE.dropBackhand = POSE.backhand.map((k) => blendPose(POSE.rest, k, DROP_SCALE));

function poseKeys(shotType, shotSide) {
  if (shotType === 'bandeja') return POSE.bandeja;
  if (shotType === 'remate' || shotType === 'kill') return POSE.smash;
  if (shotType === 'drop') return shotSide === 'backhand' ? POSE.dropBackhand : POSE.dropForehand;
  return POSE[shotSide] ?? POSE.forehand;
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

// Muñeco hecho con piezas de three.js: solo se usa si no carga assets/modelos/jugador.glb.
export class BasicPlayerMesh {
  constructor(scene, color, showAimMarker = true) {
    const mat = {
      shirt: new THREE.MeshStandardMaterial({ color, roughness: 0.7 }),
      skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8 }),
      shorts: new THREE.MeshStandardMaterial({ color: SHORTS, roughness: 0.8 }),
      shoe: new THREE.MeshStandardMaterial({ color: SHOE, roughness: 0.6 }),
      sole: new THREE.MeshStandardMaterial({ color: SOLE, roughness: 0.9 }),
      cap: new THREE.MeshStandardMaterial({ color: CAP, roughness: 0.6 }),
      frame: new THREE.MeshStandardMaterial({ color: FRAME, roughness: 0.35, metalness: 0.3 }),
      face: new THREE.MeshStandardMaterial({ color: FACE, roughness: 0.5, side: THREE.DoubleSide }),
      grip: new THREE.MeshStandardMaterial({ color: GRIP, roughness: 0.9 }),
    };

    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    this.body.add(mesh(new THREE.BoxGeometry(0.32, 0.16, 0.2), mat.shorts, 0, HIP_Y + 0.03, 0));
    this.legL = this.#buildLeg(mat, -0.1);
    this.legR = this.#buildLeg(mat, 0.1);

    this.torso = new THREE.Group();
    this.torso.position.y = HIP_Y + 0.03;
    this.body.add(this.torso);

    const chest = mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.5, 12), mat.shirt, 0, 0.27, 0);
    chest.scale.z = 0.65;
    const sleeveGeo = new THREE.SphereGeometry(0.075, 10, 8);
    this.torso.add(
      chest,
      mesh(sleeveGeo, mat.shirt, -0.2, 0.47, 0),
      mesh(sleeveGeo, mat.shirt, 0.2, 0.47, 0),
      mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), mat.skin, 0, 0.56, 0)
    );

    this.head = this.#buildHead(mat);
    this.torso.add(this.head);

    this.armL = this.#buildArm(mat, -0.22, false);
    this.armR = this.#buildArm(mat, 0.22, true);

    this.body.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    scene.add(this.root);

    this.aimMarker = new THREE.Group();
    const markerMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 32), markerMat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), markerMat);
    ring.rotation.x = dot.rotation.x = -Math.PI / 2;
    this.aimMarker.add(ring, dot);
    this.aimMarker.visible = showAimMarker;
    scene.add(this.aimMarker);

    this.prevPos = null;
    this.prevTime = performance.now();
    this.phase = 0;
    this.runAmp = 0;
    this.armPose = { ...POSE.rest };
    this.turn = 0;
  }

  #buildLeg(mat, x) {
    const hip = new THREE.Group();
    hip.position.set(x, HIP_Y, 0);
    hip.add(
      mesh(new THREE.CylinderGeometry(0.09, 0.085, 0.24, 10), mat.shorts, 0, -0.1, 0),
      mesh(new THREE.CylinderGeometry(0.07, 0.058, 0.45, 10), mat.skin, 0, -0.225, 0)
    );

    const knee = new THREE.Group();
    knee.position.y = -0.45;
    knee.add(
      mesh(new THREE.CylinderGeometry(0.056, 0.045, 0.42, 10), mat.skin, 0, -0.21, 0),
      mesh(new THREE.BoxGeometry(0.11, 0.07, 0.27), mat.shoe, 0, -0.43, -0.05),
      mesh(new THREE.BoxGeometry(0.115, 0.02, 0.28), mat.sole, 0, -0.465, -0.05)
    );
    hip.add(knee);
    hip.userData.knee = knee;
    this.body.add(hip);
    return hip;
  }

  #buildHead(mat) {
    const head = new THREE.Group();
    head.position.y = 0.71;
    head.add(mesh(new THREE.SphereGeometry(0.12, 16, 12), mat.skin));

    const crown = mesh(
      new THREE.SphereGeometry(0.127, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2),
      mat.cap,
      0,
      0.01,
      0
    );
    const brim = mesh(new THREE.BoxGeometry(0.2, 0.015, 0.13), mat.cap, 0, 0.045, -0.15);
    brim.rotation.x = -0.12;
    const noseGeo = new THREE.ConeGeometry(0.018, 0.045, 6);
    const nose = mesh(noseGeo, mat.skin, 0, -0.01, -0.125);
    nose.rotation.x = -Math.PI / 2;
    head.add(crown, brim, nose);
    return head;
  }

  #buildArm(mat, x, withPaddle) {
    const shoulder = new THREE.Group();
    shoulder.position.set(x, 0.46, 0);
    shoulder.add(mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.3, 8), mat.skin, 0, -0.15, 0));

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    elbow.add(
      mesh(new THREE.CylinderGeometry(0.041, 0.034, 0.26, 8), mat.skin, 0, -0.13, 0),
      mesh(new THREE.SphereGeometry(0.045, 8, 6), mat.skin, 0, -0.28, 0)
    );
    shoulder.add(elbow);
    shoulder.userData.elbow = elbow;

    if (withPaddle) elbow.add(this.#buildPaddle(mat));
    this.torso.add(shoulder);
    return shoulder;
  }

  #buildPaddle(mat) {
    const paddle = new THREE.Group();
    paddle.position.y = -0.28;
    paddle.rotation.x = 0.25;

    paddle.add(mesh(new THREE.CylinderGeometry(0.019, 0.017, 0.15, 10), mat.grip, 0, -0.06, 0));

    const head = new THREE.Group();
    head.position.y = -0.3;
    head.scale.set(1, 1.2, 1);
    head.add(
      mesh(new THREE.TorusGeometry(0.12, 0.016, 8, 28), mat.frame),
      mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.022, 28).rotateX(Math.PI / 2), mat.face)
    );

    const holeOffsets = [];
    for (let r = -3; r <= 3; r++) {
      for (let c = -3; c <= 3; c++) {
        const hx = c * 0.03 + (r % 2 ? 0.015 : 0);
        const hy = r * 0.026;
        if (hx * hx + hy * hy < 0.085 * 0.085) holeOffsets.push([hx, hy]);
      }
    }
    const holes = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.026, 6).rotateX(Math.PI / 2),
      mat.frame,
      holeOffsets.length
    );
    const m = new THREE.Matrix4();
    holeOffsets.forEach(([hx, hy], i) => holes.setMatrixAt(i, m.makeTranslation(hx, hy, 0)));
    head.add(holes);

    const throat = mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.08, 8), mat.frame, 0, -0.16, 0);
    paddle.add(head, throat);
    return paddle;
  }

  update(pos, aimPos, swingProgress, charge = 0, shotSide = 'forehand', shotType = 'flat') {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(1e-3, (now - this.prevTime) / 1000));
    this.prevTime = now;

    const moved = this.prevPos ? Math.hypot(pos.x - this.prevPos.x, pos.z - this.prevPos.z) : 0;
    this.prevPos = { x: pos.x, z: pos.z };
    const speed = moved / dt;
    const k = 1 - Math.exp(-12 * dt);
    this.runAmp = lerp(this.runAmp, Math.min(1, speed / RUN_SPEED_REF), k);
    this.phase += speed * STRIDE * dt;

    const amp = this.runAmp;
    const s = Math.sin(this.phase);

    this.root.position.set(pos.x, pos.y, pos.z);
    const facing = aimPos.z > pos.z ? Math.PI : 0;
    let yaw = Math.atan2(-(aimPos.x - pos.x), -(aimPos.z - pos.z)) - facing;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const swinging = swingProgress > 0;
    const backTurn = shotType === 'contrapared' && (swinging || charge > 0) ? Math.PI : 0;
    this.turn = lerp(this.turn, backTurn, 1 - Math.exp(-TURN_RATE * dt));
    this.root.rotation.y = facing + this.turn + Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw * 0.5)) * (1 - this.turn / Math.PI);
    const jumping = swinging && (shotType === 'remate' || shotType === 'kill');
    const jump = jumping ? Math.sin(Math.PI * swingProgress) * JUMP_HEIGHT : 0;
    this.body.position.y = Math.abs(s) * 0.04 * amp + jump;

    this.legL.rotation.x = s * 0.7 * amp + 0.08;
    this.legR.rotation.x = -s * 0.7 * amp + 0.08;
    this.legL.userData.knee.rotation.x = -(0.15 + 0.9 * Math.max(0, -s)) * amp - 0.12;
    this.legR.userData.knee.rotation.x = -(0.15 + 0.9 * Math.max(0, s)) * amp - 0.12;

    const keys = poseKeys(shotType, shotSide);
    if (swinging) {
      this.armPose = samplePoses(keys, easeInOut(swingProgress));
    } else {
      const target = blendPose(POSE.rest, keys[0], charge);
      target.x += s * 0.35 * amp * (1 - charge);
      for (const key in target) this.armPose[key] = lerp(this.armPose[key], target[key], k);
    }

    const pose = this.armPose;
    this.armR.rotation.set(pose.x, pose.y, pose.z);
    this.armR.userData.elbow.rotation.x = pose.elbow;

    const run = 1 - Math.max(charge, swinging ? 1 : 0);
    this.armL.rotation.set(pose.lx - s * 0.6 * amp * run, 0, pose.lz);
    this.armL.userData.elbow.rotation.x = pose.le + 0.5 * amp * run;

    this.torso.rotation.y = pose.twist;
    this.torso.rotation.x = -0.12 * amp - pose.lean;
    this.head.rotation.y = -this.torso.rotation.y * 0.8;

    this.aimMarker.position.set(aimPos.x, 0.02, aimPos.z);
    this.aimMarker.scale.setScalar(1 + charge * 0.6);
  }
}
