import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COURT, PHYSICS, COLORS } from './config/constants.js';
import { CourtBuilder } from './scene/CourtBuilder.js';
import { BallMesh } from './scene/BallMesh.js';
import { createBallState, stepBall } from './physics/PhysicsEngine.js';

const CAMERA_POS = { x: 0, y: 5.5, z: 14.5 };
const CAMERA_TARGET = { x: 0, y: 0.8, z: -1 };

const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.BACKGROUND);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(CAMERA_POS.x, CAMERA_POS.y, CAMERA_POS.z);
camera.lookAt(CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.6));

const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 14, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const sc = sun.shadow.camera;
sc.left = -COURT.HALF_WIDTH - 1;
sc.right = COURT.HALF_WIDTH + 1;
sc.top = COURT.HALF_LENGTH + 1;
sc.bottom = -COURT.HALF_LENGTH - 1;
sc.near = 1;
sc.far = 40;
scene.add(sun);
scene.add(sun.target);

new CourtBuilder().build(scene);

const ball = createBallState();
const ballMesh = new BallMesh(scene);
ballMesh.update(ball.pos);

const rand = (min, max) => min + Math.random() * (max - min);

function launchTestBall() {
  Object.assign(ball.pos, { x: 0, y: 1.5, z: 7 });
  Object.assign(ball.vel, { x: rand(-7, 7), y: rand(2, 6), z: rand(-22, -12) });
  ball.bounces = 0;
  ball.lastHitBy = null;
  ball.active = true;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyR') launchTestBall();
});

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.05;
controls.minDistance = 3;
controls.maxDistance = 40;
controls.update();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, PHYSICS.MAX_DT);
  last = now;
  stepBall(ball, dt);
  ballMesh.update(ball.pos);
  controls.update(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(loop);
