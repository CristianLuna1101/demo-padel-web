import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Arena } from './scene/Arena.js';
import { CourtLights } from './scene/CourtLights.js';
import { COURT, PHYSICS, COLORS } from './config/constants.js';
import { CourtBuilder } from './scene/CourtBuilder.js';
import { BallMesh } from './scene/BallMesh.js';
import { createBallState, stepBall, resetContacts } from './physics/PhysicsEngine.js';
import { PlayerMesh } from './scene/PlayerMesh.js';
import { Impacts, speedOf } from './scene/Impacts.js';
import { Player, SWING_TIME } from './entities/Player.js';
import { AIController, DIFFICULTY, DIFFICULTY_KEYS } from './entities/AIController.js';
import { MirroredAI } from './entities/MirroredAI.js';
import { TeamCoordinator } from './game/TeamCoordinator.js';
import { MatchManager, SERVE_LIMIT } from './game/MatchManager.js';
import { predictPlayerHit, StablePrediction } from './game/ShotAssist.js';
import { ShotMarker } from './scene/ShotMarker.js';
import { REMATE_CHARGE, KILL } from './game/ShotPlanner.js';
import { TouchControls } from './input/TouchControls.js';
import { OnlineLobby } from './net/OnlineLobby.js';
import { OnlineView } from './net/OnlineView.js';

// Encuadre: el fondo propio (jugador y bola junto al cristal) tiene que verse entero.
const CAMERA_POS = { x: 0, y: 7.5, z: 17 };
const CAMERA_TARGET = { x: 0, y: 0, z: 1.5 };
// En móvil (controles táctiles) la pantalla es pequeña: cámara más cerca y algo más baja, mirando un poco
// más hacia tu campo para que tus pies sigan dentro del encuadre.
const CAMERA_POS_TOUCH = { x: 0, y: 6.4, z: 14.5 };
const CAMERA_TARGET_TOUCH = { x: 0, y: 0, z: 2.3 };
const CAMERA_FOV = 55;
const MIN_ASPECT = 1.3;
const CAMERA_FOLLOW_X = 0.3;
// Fuera de la pista la cámara acompaña más al jugador para no perderlo detrás de la reja.
const CAMERA_OUT = { START: 4.6, FOLLOW: 0.75, LOOK: 0.3 };
// La retícula puede salir de la pista: con globo o remate la bola bota dentro y sale por ese lado (x3/x4).
const AIM_BOUNDS = { X_MIN: -8, X_MAX: 8, Z_MIN: -12.5, Z_MAX: -0.5 };
const ASSIST_REFRESH = 0.05;
const MATCH_OVER_DELAY = 2.2;
// La ayuda de controles se ve unos segundos al empezar, en pausa y con F1.
const HELP_TIME = 6;
// La tecla R (bola de prueba) solo funciona abriendo el juego con ?debug en la URL.
const DEBUG = new URLSearchParams(location.search).has('debug');
let helpTimer = 0;
let helpPinned = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.BACKGROUND);

const camera = new THREE.PerspectiveCamera(CAMERA_FOV, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(CAMERA_POS.x, CAMERA_POS.y, CAMERA_POS.z);
camera.lookAt(CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z);

const renderer = new THREE.WebGLRenderer({ antialias: true });
// En móviles (pantalla táctil sin ratón) se limita la resolución para que vaya fluido.
const MAX_PIXEL_RATIO = matchMedia('(pointer: coarse)').matches ? 1.5 : 2;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
document.body.appendChild(renderer.domElement);

// Efectos y sonidos de impactos. Effekseer se descarga cuando la página ya está lista.
const impacts = new Impacts(renderer, camera);
setTimeout(() => impacts.load(), 800);
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => impacts.unlock(), { capture: true });
function renderFrame() {
  renderer.render(scene, camera);
  impacts.draw();
}

// Pabellón de noche: focos en torres, luz de cielo y suelo, y reflejos suaves para cristal y metal.
new CourtLights().build(scene, renderer);

const SUN_POS = { x: 6, y: 14, z: 8 };
const sun = new THREE.DirectionalLight(0xfff4e5, 2.0);
sun.position.set(SUN_POS.x, SUN_POS.y, SUN_POS.z);
sun.castShadow = true;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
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
new Arena().build(scene);

const ball = createBallState();
const ballMesh = new BallMesh(scene, camera);
// Golpe: efecto, sonido y estela fina detrás de la bola.
const hitFx = (pos, speed, shot) => {
  impacts.hit(pos, speed, shot);
  ballMesh.kickTrail(speed);
};
ballMesh.update(ball.pos);

await PlayerMesh.preload();
let player = new Player();
const playerMesh = new PlayerMesh(scene, COLORS.PLAYER);
let ai = new AIController();
const aiMesh = new PlayerMesh(scene, 0x2563eb, false);
// Dobles: compañero IA en tu lado y un segundo rival.
const PARTNER_COLOR = 0xf59e0b;
const AI2_COLOR = 0x0ea5e9;
// Tu compañero juega siempre a nivel Medio: la dificultad elegida es la de los rivales.
const PARTNER_LEVEL = 'medium';
let partner = null;
let ai2 = null;
const partnerMesh = new PlayerMesh(scene, PARTNER_COLOR, false);
const ai2Mesh = new PlayerMesh(scene, AI2_COLOR, false);
partnerMesh.root.visible = false;
ai2Mesh.root.visible = false;
// Online: una malla por puesto con el color de su equipo (Rojo p0/p1, Azul a0/a1). Solo la tuya lleva retícula.
const SEAT_COLORS = { p0: COLORS.PLAYER, p1: PARTNER_COLOR, a0: 0x2563eb, a1: AI2_COLOR };
const seatMeshes = Object.fromEntries(Object.entries(SEAT_COLORS).map(([seat, color]) => [seat, new PlayerMesh(scene, color)]));
function showMesh(mesh, on, marker = false) {
  mesh.root.visible = on;
  mesh.aimMarker.visible = on && marker;
}
for (const m of Object.values(seatMeshes)) showMesh(m, false);
// Nombre encima de cada jugador online (menos el tuyo).
const NAME_TAG_HEIGHT = 2.15;
const nameTags = Object.fromEntries(Object.keys(SEAT_COLORS).map((seat) => {
  const tag = document.createElement('div');
  tag.className = `name-tag ${seat[0] === 'p' ? 'red' : 'blue'}`;
  tag.hidden = true;
  document.getElementById('hud').appendChild(tag);
  return [seat, tag];
}));
const tagPos = new THREE.Vector3();
function placeNameTags() {
  for (const [k, tag] of Object.entries(nameTags)) {
    if (tag.hidden) continue;
    tagPos.copy(seatMeshes[k].root.position).setY(NAME_TAG_HEIGHT).project(camera);
    const off = tagPos.z > 1 || appState === 'over';
    tag.style.visibility = off ? 'hidden' : '';
    tag.style.transform = `translate(-50%, -100%) translate(${((tagPos.x + 1) / 2) * window.innerWidth}px, ${((1 - tagPos.y) / 2) * window.innerHeight}px)`;
  }
}
let teams = { player: [player], ai: [ai] };
let coordinators = [];
let match = new MatchManager();
const shotMarker = new ShotMarker(scene);
const NO_PREDICTION = { bounce: null, wall: null };
let assistTimer = 0;
let prediction = NO_PREDICTION;
const stablePrediction = new StablePrediction();
match.prepareServe(ball, teams);

const hud = {
  setsPlayer: document.getElementById('sets-player'),
  setsAi: document.getElementById('sets-ai'),
  servePlayer: document.getElementById('serve-player'),
  serveAi: document.getElementById('serve-ai'),
  scoreTag: document.getElementById('score-tag'),
  gamesPlayer: document.getElementById('games-player'),
  pointsPlayer: document.getElementById('points-player'),
  gamesAi: document.getElementById('games-ai'),
  pointsAi: document.getElementById('points-ai'),
  banner: document.getElementById('banner'),
  difficulty: document.getElementById('difficulty'),
  shot: document.getElementById('shot'),
  charge: document.getElementById('charge'),
  chargeFill: document.getElementById('charge-fill'),
  waitTime: document.getElementById('wait-time'),
};
document.getElementById('charge-remate').style.left = `${REMATE_CHARGE * 100}%`;
document.getElementById('charge-kill').style.left = `${KILL.CHARGE * 100}%`;
let shotLabel = '';
let shotLabelTimer = 0;
let serveFx = false;
const hudCache = {};

function setHud(key, value) {
  // En el móvil no hay clic ni espacio: el saque se hace tocando GOLPE.
  if (touch.active && typeof value === 'string') value = value.replace('(Clic o Espacio)', '(toca SAQUE)');
  if (hudCache[key] === value) return;
  hudCache[key] = value;
  hud[key].textContent = value;
}

function scoreTag() {
  const sc = match.score;
  if (match.isOver) return 'Final';
  if (sc.tiebreak) return 'Tie-break';
  if (sc.isGoldenPoint) return 'Punto de oro';
  return `Set ${sc.sets.length + 1}${sc.goldenPoint ? '' : ' · Ventaja'}`;
}

function updateHud() {
  const sets = match.score.sets;
  setHud('setsPlayer', sets.map((s) => s.player).join(' '));
  setHud('setsAi', sets.map((s) => s.ai).join(' '));
  setHud('servePlayer', !match.isOver && match.server === 'player' ? '●' : '');
  setHud('serveAi', !match.isOver && match.server === 'ai' ? '●' : '');
  setHud('scoreTag', scoreTag());
  const live = !match.isOver;
  setHud('gamesPlayer', live ? String(match.games.player) : '');
  setHud('gamesAi', live ? String(match.games.ai) : '');
  setHud('pointsPlayer', live ? match.pointLabel('player') : '');
  setHud('pointsAi', live ? match.pointLabel('ai') : '');
  setHud('banner', match.bannerText);
  setHud('difficulty', `IA: ${DIFFICULTY[ai.level].label}`);
  setHud('shot', shotLabelTimer > 0 ? shotLabel : '');
  const pct = `${Math.round(player.charge * 100)}%`;
  if (hudCache.chargePct !== pct) {
    hudCache.chargePct = pct;
    hud.chargeFill.style.width = pct;
    hud.charge.classList.toggle('active', player.charge > 0);
  }
}

function showNotice(text) {
  shotLabel = text;
  shotLabelTimer = NOTICE_TIME;
}

function tryPlayerServe() {
  if (online) return tryOnlineServe();
  if (appState !== 'playing' || !match.isServing || !match.humanServes) return false;
  if (match.state === 'SERVE_WAIT') match.startServe(ball);
  else if (match.serveReady) match.serveHit(ball, teams, aim);
  else match.queueServe(aim);
  return true;
}

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function launchTestBall() {
  Object.assign(ball.pos, { x: rand(-3, 3), y: 1.2, z: -7 });
  Object.assign(ball.vel, { x: rand(-3, 3), y: rand(3.5, 5), z: rand(10, 14) });
  resetContacts(ball);
  ball.lastHitBy = 'ai';
  ball.active = true;
}

const DIGIT_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'];
const keys = new Set();
const aim = { x: 0, z: -6 };
const input = { moveX: 0, moveZ: 0, aimX: 0, aimZ: -6, hitType: 'flat', isCharging: false, releaseHit: false, blockHit: false };
let chargeButton = -1;
let orbitMode = false;

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

function readMovement() {
  input.moveX = 0;
  input.moveZ = 0;
  for (const code of keys) {
    const m = MOVE_KEYS[code];
    if (!m) continue;
    input.moveX += m[0];
    input.moveZ += m[1];
  }
  input.moveX = clamp(input.moveX + touch.moveX, -1, 1);
  input.moveZ = clamp(input.moveZ + touch.moveZ, -1, 1);
}

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (MOVE_KEYS[e.code] || e.code === 'Space' || e.code === 'F1') e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') return togglePause();
  if (e.code === 'Enter' && appState === 'menu') return startMatch();
  if (e.code === 'F1') return toggleHelp();
  if (e.code === 'KeyM') return showNotice(toggleSound());
  const level = DIFFICULTY_KEYS[DIGIT_KEYS.indexOf(e.code) % 3];
  if (level) setDifficulty(level);
  if (appState !== 'playing') return;
  if (e.code === 'KeyR' && DEBUG && !online && !match.isServing) launchTestBall();
  if (e.code === 'Space') tryPlayerServe();
  if (e.code === 'KeyC') toggleOrbit();
  if (e.code === 'KeyH') shotMarker.enabled = !shotMarker.enabled;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
// Al cambiar de pestaña o de ventana el partido se pausa solo.
function autoPause() {
  keys.clear();
  touch.reset();
  input.isCharging = false;
  player.charge = 0;
  if (appState === 'playing') setAppState('paused');
}
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoPause();
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

renderer.domElement.addEventListener('pointermove', (e) => {
  if (orbitMode || e.pointerType === 'touch') return;
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return;
  aim.x = clamp(hitPoint.x, AIM_BOUNDS.X_MIN, AIM_BOUNDS.X_MAX);
  aim.z = clamp(hitPoint.z, AIM_BOUNDS.Z_MIN, AIM_BOUNDS.Z_MAX);
});

const BUTTON_SHOT = { 0: 'flat', 2: 'lob' };

function shotRequest(e) {
  if (keys.has('KeyQ')) return 'contrapared';
  if (e.shiftKey && e.button === 0) return 'drop';
  return BUTTON_SHOT[e.button];
}

renderer.domElement.addEventListener('mousedown', (e) => {
  if (appState !== 'playing' || orbitMode || !BUTTON_SHOT[e.button] || input.isCharging) return;
  if (e.button === 0 && tryPlayerServe()) return;
  input.hitType = shotRequest(e);
  input.isCharging = true;
  chargeButton = e.button;
});
window.addEventListener('mouseup', (e) => {
  if (orbitMode || !input.isCharging || e.button !== chargeButton) return;
  input.isCharging = false;
  input.releaseHit = true;
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

// Móvil: GOLPE/GLOBO hacen lo mismo que el clic izquierdo/derecho (mantener = cargar, soltar = golpear).
// La derecha, el revés, la bandeja y el remate salen solos según la bola, como con el ratón.
const touch = new TouchControls({
  onHitDown(type) {
    if (appState !== 'playing' || input.isCharging) return;
    if (tryPlayerServe()) return;
    input.hitType = type;
    input.isCharging = true;
    chargeButton = -1;
  },
  onHitUp(fire) {
    if (!input.isCharging || chargeButton !== -1) return;
    input.isCharging = false;
    input.releaseHit = fire;
    if (!fire) player.charge = 0;
  },
  onPause: () => togglePause(),
  onFirstTouch() {
    if (appState === 'playing') touch.enterFullscreen();
  },
});
// En vertical no se puede jugar bien: se pausa y se pide girar el móvil.
function checkOrientation() {
  if (touch.portrait && appState === 'playing') togglePause();
}
window.addEventListener('resize', checkOrientation);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.05;
controls.minDistance = 3;
controls.maxDistance = 22;
controls.enabled = false;
controls.update();

const camLook = new THREE.Vector3(CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z);

function toggleOrbit() {
  orbitMode = !orbitMode;
  controls.enabled = orbitMode;
  input.isCharging = false;
  if (orbitMode) {
    controls.target.copy(camLook);
    controls.update();
  }
}

function updateGameCamera(dt) {
  const px = player.pos.x;
  const over = Math.max(0, Math.abs(px) - CAMERA_OUT.START);
  const targetX = px * CAMERA_FOLLOW_X + Math.sign(px) * over * CAMERA_OUT.FOLLOW;
  const t = 1 - Math.exp(-6 * dt);
  const pos = touch.active ? CAMERA_POS_TOUCH : CAMERA_POS;
  const target = touch.active ? CAMERA_TARGET_TOUCH : CAMERA_TARGET;
  camera.position.x += (targetX - camera.position.x) * t;
  camera.position.y += (pos.y - camera.position.y) * t;
  camera.position.z += (pos.z - camera.position.z) * t;
  const cx = camera.position.x;
  const lookX = cx - Math.sign(cx) * Math.max(0, Math.abs(cx) - CAMERA_OUT.START * CAMERA_FOLLOW_X) * CAMERA_OUT.LOOK;
  camLook.set(lookX, target.y, camLook.z + (target.z - camLook.z) * t);
  camera.lookAt(camLook);
}

const screens = {
  menu: document.getElementById('menu'),
  online: document.getElementById('online'),
  paused: document.getElementById('pause'),
  waiting: document.getElementById('wait'),
  over: document.getElementById('over'),
};
const options = { level: 'medium', goldenPoint: true, doubles: false };
const levelButtons = document.querySelectorAll('[data-level]');
const goldenButtons = document.querySelectorAll('[data-golden]');
const modeButtons = document.querySelectorAll('[data-mode]');
let appState = 'menu';

function setAppState(next) {
  appState = next;
  document.activeElement?.blur();
  for (const [name, el] of Object.entries(screens)) el.hidden = name !== next;
  document.getElementById('hud').classList.toggle('in-menu', next === 'menu' || next === 'online');
  document.getElementById('hud').classList.toggle('in-over', next === 'over');
  document.getElementById('hud').classList.toggle('playing', next === 'playing');
  updateHelp();
  keys.clear();
  touch.reset();
  if (next === 'playing') touch.enterFullscreen();
  input.isCharging = false;
  input.releaseHit = false;
  player.charge = 0;
  if (orbitMode && next !== 'playing') toggleOrbit();
}

function setDifficulty(level) {
  options.level = level;
  for (const bot of [ai, ai2]) bot?.setDifficulty(level);
  setHud('difficulty', `IA: ${DIFFICULTY[ai.level].label}`);
  for (const b of levelButtons) b.classList.toggle('selected', b.dataset.level === level);
}

function setMode(doubles) {
  options.doubles = doubles;
  for (const b of modeButtons) b.classList.toggle('selected', (b.dataset.mode === 'doubles') === doubles);
}

function setGoldenPoint(on) {
  options.goldenPoint = on;
  for (const b of goldenButtons) b.classList.toggle('selected', (b.dataset.golden === 'on') === on);
}

function startMatch() {
  if (online) leaveOnline();
  setOnlineLook(null);
  player = new Player();
  ai = new AIController(options.level, { doubles: options.doubles });
  partner = options.doubles ? new MirroredAI(PARTNER_LEVEL) : null;
  ai2 = options.doubles ? new AIController(options.level, { doubles: true }) : null;
  // Lado fijo de cada uno para el resto (mirando a la red): tú a la derecha, tu compañero a la izquierda.
  player.homeLane = 1;
  if (partner) partner.homeLane = -1;
  ai.homeLane = options.doubles ? -1 : undefined;
  if (ai2) ai2.homeLane = 1;
  teams = { player: partner ? [player, partner] : [player], ai: ai2 ? [ai, ai2] : [ai] };
  coordinators = options.doubles ? [new TeamCoordinator(1, [partner], player), new TeamCoordinator(-1, [ai, ai2])] : [];
  partnerMesh.root.visible = !!partner;
  ai2Mesh.root.visible = !!ai2;
  match = new MatchManager({ goldenPoint: options.goldenPoint });
  match.onNewPoint = () => coordinators.forEach((c) => c.newPoint());
  match.prepareServe(ball, teams);
  prediction = NO_PREDICTION;
  shotLabelTimer = 0;
  helpTimer = HELP_TIME;
  setAppState('playing');
}

function toggleHelp() {
  const visible = helpPinned || helpTimer > 0;
  helpPinned = !visible;
  helpTimer = 0;
  updateHelp();
}
function updateHelp() {
  const show = helpPinned || helpTimer > 0 || appState === 'paused';
  document.getElementById('controls').classList.toggle('hidden', !show);
}

function togglePause() {
  document.getElementById('pause-online').hidden = !online;
  document.getElementById('pause-restart').hidden = !!online;
  if (appState === 'playing') setAppState('paused');
  else if (appState === 'paused') setAppState('playing');
}

const soundBtn = document.getElementById('sound-btn');
const soundLabel = () => (impacts.soundOn ? 'Sonido: sí' : 'Sonido: no');
function toggleSound() {
  impacts.toggleMute();
  return (soundBtn.textContent = soundLabel());
}
soundBtn.textContent = soundLabel();

function showMatchOver() {
  const won = match.score.winner === 'player';
  document.getElementById('over-title').textContent = won ? '¡Has ganado!' : 'Gana la IA';
  document.getElementById('over-sets').textContent = match.score.setsText();
  document.getElementById('over-detail').textContent =
    `${options.doubles ? 'Dobles' : 'Individual'} · Sets ${match.score.setsWon.player}-${match.score.setsWon.ai} · IA ${DIFFICULTY[ai.level].label} · ` +
    (match.score.goldenPoint ? 'Punto de oro' : 'Ventaja');
  setAppState('over');
}

// Botón del menú para jugar en pantalla completa (en móvil, además, se pone sola al empezar).
// Safari de iPhone no tiene pantalla completa para páginas: ahí el botón explica cómo añadir el juego
// a la pantalla de inicio, que lo abre sin barras (ver assets/app.webmanifest).
const fullscreenBtn = document.getElementById('fullscreen-btn');
const iosTip = document.getElementById('ios-tip');
const IOS_TIP_KEY = 'padel.avisoIphone';
const docEl = document.documentElement;
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
function toggleFullscreen() {
  if (fullscreenElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  else if (docEl.requestFullscreen && touch.active) touch.enterFullscreen(); // también gira a horizontal
  else if (docEl.requestFullscreen) docEl.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
  else iosTip.hidden = false;
}
function closeIosTip() {
  iosTip.hidden = true;
  try { localStorage.setItem(IOS_TIP_KEY, '1'); } catch {}
}
const standalone = navigator.standalone || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
if (standalone) fullscreenBtn.hidden = true;
// En iPhone el aviso sale solo la primera vez; luego, al tocar el icono de pantalla completa.
let iosTipSeen = false;
try { iosTipSeen = !!localStorage.getItem(IOS_TIP_KEY); } catch {}
if (!standalone && !docEl.requestFullscreen && !docEl.webkitRequestFullscreen && !iosTipSeen) iosTip.hidden = false;
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => {
    const on = !!fullscreenElement();
    const label = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    fullscreenBtn.classList.toggle('on', on);
    fullscreenBtn.title = label;
    fullscreenBtn.setAttribute('aria-label', label);
  });
}

for (const b of levelButtons) b.addEventListener('click', () => setDifficulty(b.dataset.level));
for (const b of goldenButtons) b.addEventListener('click', () => setGoldenPoint(b.dataset.golden === 'on'));
for (const b of modeButtons) b.addEventListener('click', () => setMode(b.dataset.mode === 'doubles'));
const ACTIONS = {
  start: startMatch,
  resume: togglePause,
  restart: startMatch,
  rematch: () => (online ? requestRematch() : startMatch()),
  menu: () => {
    if (online) leaveOnline();
    setAppState('menu');
  },
  online: () => lobby.open(),
  sound: toggleSound,
  fullscreen: toggleFullscreen,
  iosTipClose: closeIosTip,
};
for (const b of document.querySelectorAll('[data-action]')) b.addEventListener('click', () => ACTIONS[b.dataset.action]());
setDifficulty(options.level);
setGoldenPoint(options.goldenPoint);
setMode(options.doubles);
setAppState('menu');

// ---------- Modo online (1 contra 1 o 2 contra 2) ----------
let online = null;
const lobby = new OnlineLobby({
  onShow: () => setAppState('online'),
  onStart: (seat, net, msg) => beginOnlineMatch(seat, net, msg),
  onExit: () => {
    online = null;
    setOnlineLook(null);
    setAppState('menu');
  },
  getGolden: () => options.goldenPoint,
  getLevel: () => options.level,
});

// Colores, nombres del marcador y mallas según tu puesto (null = partido contra la IA).
function setOnlineLook(seat, seats = {}) {
  showMesh(playerMesh, !seat, true);
  showMesh(aiMesh, !seat);
  if (seat) {
    showMesh(partnerMesh, false);
    showMesh(ai2Mesh, false);
  }
  for (const [k, m] of Object.entries(seatMeshes)) showMesh(m, !!seat && k in seats, k === seat);
  const doubles = Object.keys(seats).length === 4;
  document.getElementById('score').classList.toggle('guest', !!seat && seat[0] === 'a');
  // Online, el marcador lleva los nombres de cada equipo (tu equipo arriba, tú primero).
  const team = (mine) => Object.keys(seats).filter((k) => (k[0] === seat?.[0]) === mine).sort((a, b) => (b === seat) - (a === seat));
  const names = (list) => list.map((k) => seats[k].name).join(' / ');
  document.getElementById('name-player').textContent = seat ? names(team(true)) : 'Jugador';
  document.getElementById('name-ai').textContent = seat ? names(team(false)) : 'IA';
  for (const [k, tag] of Object.entries(nameTags)) {
    tag.textContent = seat && k in seats && k !== seat ? seats[k].name : '';
    tag.hidden = !tag.textContent;
  }
  for (const k of Object.keys(hudCache)) delete hudCache[k];
}

function beginOnlineMatch(seat, net, msg) {
  player = new Player();
  online = { seat, net, view: new OnlineView(seat, msg.seats), seq: 0, rematchSent: false, doubles: msg.mode === '2v2' };
  net.on('s', (snap) => online?.net === net && online.view.onSnapshot(snap, performance.now(), net.rtt, player));
  net.on('rematch', (m) => setStatus('over-status', m.total > 2 ? `Revancha: ${m.ready} de ${m.total} listos` : `${m.by ?? 'Tu rival'} quiere la revancha`));
  // Alguien se ha ido (juega un bot en su sitio) o ha vuelto.
  net.on('notice', (m) => {
    const info = online?.view.info;
    if (!info?.[m.seat]) return;
    Object.assign(info[m.seat], { name: m.name, bot: m.bot });
    setOnlineLook(seat, info);
    showNotice(m.msg);
    setStatus('over-status', m.msg);
  });
  net.on('wait', (m) => online && showWait(m));
  net.on('resume', (m) => {
    if (!online) return;
    if (appState === 'waiting' || appState === 'paused') setAppState('playing');
    checkOrientation();
    showNotice(m.msg);
  });
  setOnlineLook(seat, msg.seats);
  prediction = NO_PREDICTION;
  shotLabelTimer = 0;
  helpTimer = msg.back ? 0 : HELP_TIME;
  document.getElementById('rematch').textContent = 'Revancha';
  setStatus('over-status', '');
  setAppState('playing');
}

const NOTICE_TIME = 3.5;
const SERVE_WARN = 10;

// En 1 contra 1 la partida se para mientras el rival no está. Al volver, o al acabarse el tiempo, avisa el servidor.
function showWait(m) {
  online.waitEnd = performance.now() + m.left * 1000;
  document.getElementById('wait-title').textContent = `Esperando a ${m.name}`;
  if (appState !== 'waiting') setAppState('waiting');
}

function waitClock(now) {
  const s = Math.max(0, Math.ceil((online.waitEnd - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function setStatus(id, text) {
  document.getElementById(id).textContent = text;
}

function leaveOnline() {
  online = null;
  lobby.close();
  setOnlineLook(null);
}

function requestRematch() {
  if (online.rematchSent) return;
  online.rematchSent = true;
  online.net.send({ t: 'rematch' });
  document.getElementById('rematch').textContent = online.doubles ? 'Esperando a los demás…' : 'Esperando a tu rival…';
}

function tryOnlineServe() {
  const m = online.view.match;
  if (appState !== 'playing' || !m || !online.view.serving || m.srvRel !== 'me') return false;
  online.net.send({ t: 'serve', aim: { x: aim.x, z: aim.z } });
  return true;
}

function seatName(seat) {
  return online.view.info[seat]?.name ?? 'Bot';
}

function onlineBanner(m) {
  if (m.st === 'SERVE_WAIT') {
    const left = Math.ceil(SERVE_LIMIT - m.tm);
    const who = m.srvRel === 'me' ? 'Tu saque (Clic o Espacio)' : m.srvSeat ? `Saca ${seatName(m.srvSeat)}` : '';
    return m.tag + who + (left <= SERVE_WARN ? ` · ${left} s` : '');
  }
  if (m.st === 'SERVE_BOUNCE') return m.srvRel === 'me' && m.rdy ? '¡Golpea! (Clic o Espacio)' : '';
  return m.ban;
}

function updateOnlineHud(m) {
  const live = m.st !== 'MATCH_OVER';
  setHud('setsPlayer', m.sets.map((s) => s.player).join(' '));
  setHud('setsAi', m.sets.map((s) => s.ai).join(' '));
  setHud('servePlayer', live && m.srv === 'player' ? '●' : '');
  setHud('serveAi', live && m.srv === 'ai' ? '●' : '');
  setHud('scoreTag', m.stag);
  setHud('gamesPlayer', live ? String(m.games.player) : '');
  setHud('gamesAi', live ? String(m.games.ai) : '');
  setHud('pointsPlayer', live ? m.pts.player : '');
  setHud('pointsAi', live ? m.pts.ai : '');
  setHud('banner', onlineBanner(m));
  setHud('difficulty', `Online · Sala ${lobby.code ?? ''} · ${Math.round(online.net.rtt * 1000)} ms`);
}

function showOnlineOver(m) {
  const won = m.win === 'player';
  const d = online.doubles;
  const rivals = Object.keys(online.view.info).filter((k) => online.view.rel(k) === 'rival').map(seatName);
  document.getElementById('over-title').textContent = won ? (d ? '¡Habéis ganado!' : '¡Has ganado!') : `Gana${rivals.length > 1 ? 'n' : ''} ${rivals.join(' y ')}`;
  document.getElementById('over-sets').textContent = m.setsText;
  document.getElementById('over-detail').textContent =
    `Online · ${d ? '2 contra 2' : '1 contra 1'} · Sets ${m.won.player}-${m.won.ai} · ` + (m.golden ? 'Punto de oro' : 'Ventaja');
  setAppState('over');
}


function onlineFrame(dt, now) {
  const v = online.view;
  const active = appState === 'playing';
  if (active) readMovement();
  else input.moveX = input.moveZ = 0;
  touch.updateAim(aim, player.pos, dt);
  touch.setServe(!!v.match && v.serving && v.match.srvRel === 'me');
  input.aimX = aim.x;
  input.aimZ = aim.z;
  const serving = v.serving || !v.hasSnapshot;
  const release = input.releaseHit && !serving;
  const releaseCharge = player.charge;
  if (!serving) player.move(dt, input);
  const seq = ++online.seq;
  online.net.send({
    t: 'in', s: seq, d: dt, mx: input.moveX, mz: input.moveZ, ch: input.isCharging && !serving,
    rel: release, cv: releaseCharge, ht: input.hitType, ax: aim.x, az: aim.z,
  });
  v.recordMove(seq, dt, input, !serving);
  // En local solo se anima (carga, swing, lado del golpe): quien decide si hay golpe es el servidor.
  if (serving) {
    player.charge = 0;
    input.isCharging = false;
  } else {
    player.update(dt, { ...input, releaseHit: release, externalMove: true }, { ...v.ball, lastHitBy: 'player' });
  }
  input.releaseHit = false;
  v.update(dt, now, player);

  for (const e of v.takeEvents()) {
    if (e.rel === 'me') touch.buzz();
    hitFx(v.ballDisplay, speedOf(v.ball.vel), e.shot);
  }
  for (const f of v.takeImpacts()) {
    if (f.kind === 'serve') hitFx(f.pos, f.speed, 'serve');
    else impacts.at(f.kind, f.pos, f.speed);
  }
  impacts.update(dt);
  shotLabelTimer = Math.max(0, shotLabelTimer - dt);
  if (helpTimer > 0 && (helpTimer -= dt) <= 0) updateHelp();
  setHud('shot', shotLabelTimer > 0 ? shotLabel : '');
  const pct = `${Math.round(player.charge * 100)}%`;
  if (hudCache.chargePct !== pct) {
    hudCache.chargePct = pct;
    hud.chargeFill.style.width = pct;
    hud.charge.classList.toggle('active', player.charge > 0);
  }

  const m = v.match;
  if (appState === 'waiting') setHud('waitTime', waitClock(now));
  if (m) {
    updateOnlineHud(m);
    const sign = m.ends ? -1 : 1;
    sun.position.set(SUN_POS.x * sign, SUN_POS.y, SUN_POS.z * sign);
    if (m.st === 'MATCH_OVER' && m.tm >= MATCH_OVER_DELAY && appState !== 'over') showOnlineOver(m);
  }
  ballMesh.update(v.ballDisplay, dt);

  assistTimer -= dt;
  if (!m || m.st !== 'RALLY') prediction = NO_PREDICTION;
  else if (assistTimer <= 0) {
    prediction = stablePrediction.update(v.ball, predictPlayerHit(v.ball));
    assistTimer = ASSIST_REFRESH;
  }
  shotMarker.update(prediction);

  const swingProgress = player.swingTimer > 0 ? 1 - player.swingTimer / SWING_TIME : 0;
  seatMeshes[online.seat].update(v.meDisplay, aim, swingProgress, player.charge, player.shotSide, player.shotType);
  for (const r of v.others) seatMeshes[r.seat].update(r.pos, r.aim, r.swing > 0 ? 1 - r.swing / SWING_TIME : 0, r.charge, r.side, r.type);
  placeNameTags();

  if (orbitMode) controls.update(dt);
  else updateGameCamera(dt);
  renderFrame();
}

const joinParam = new URLSearchParams(location.search).get('sala');
if (joinParam) lobby.open(joinParam.toUpperCase().slice(0, 4));
else if (!lobby.resume() && new URLSearchParams(location.search).has('online')) lobby.open();

function applyEnds() {
  const sign = match.endsSwapped ? -1 : 1;
  sun.position.set(SUN_POS.x * sign, SUN_POS.y, SUN_POS.z * sign);
}

const MENU_ORBIT_SPEED = 0.08;
let menuAngle = 0;

function updateMenuCamera(dt) {
  menuAngle += dt * MENU_ORBIT_SPEED;
  camera.position.set(Math.sin(menuAngle) * 17, 8, Math.cos(menuAngle) * 17);
  camLook.set(0, 0.5, 0);
  camera.lookAt(camLook);
}

// En ventanas estrechas se abre el FOV vertical para no perder los laterales de la pista.
function fitCamera() {
  const aspect = window.innerWidth / window.innerHeight;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2)) * Math.max(1, MIN_ASPECT / aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan));
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', fitCamera);
fitCamera();

let last = performance.now();
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 });

function updateBotMesh(mesh, bot) {
  mesh.update(bot.pos, bot.aimPos, bot.swingTimer > 0 ? 1 - bot.swingTimer / SWING_TIME : 0, 0, bot.shotSide, bot.shotType);
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, PHYSICS.MAX_DT);
  last = now;

  if (online && appState !== 'online') return onlineFrame(dt, now);
  if (appState !== 'playing') {
    if (appState === 'menu' || appState === 'online') updateMenuCamera(dt);
    renderFrame();
    return;
  }

  readMovement();
  touch.updateAim(aim, player.pos, dt);
  touch.setServe(match.isServing && match.humanServes);
  input.aimX = aim.x;
  input.aimZ = aim.z;
  const serving = match.isServing;
  const serveFlight = match.serveInPlay && ball.bounces === 0;
  // El equipo que resta no puede tocar el saque antes de que bote (la IA sí lo ve venir y se coloca).
  const blockPlayerTeam = serveFlight && match.server === 'ai';
  const blockAiTeam = serveFlight && match.server === 'player';
  input.blockHit = blockPlayerTeam;
  const playerHit = !serving && player.update(dt, input, ball);
  input.releaseHit = false;
  for (const c of coordinators) c.update(ball);
  const rivalsPos = partner ? midpoint(player.pos, partner.pos) : player.pos;
  const partnerHit = !!partner && !serving && !playerHit && partner.update(dt, ball, midpoint(ai.pos, ai2.pos), !blockPlayerTeam);
  const aiHit = !serving && ai.update(dt, ball, rivalsPos, !blockAiTeam);
  const ai2Hit = !!ai2 && !serving && !aiHit && ai2.update(dt, ball, rivalsPos, !blockAiTeam);
  // Sin rótulo por golpe: solo se anuncian los puntos (fuera, red, por 3...) en el marcador.
  if (playerHit) touch.buzz();
  for (const [hit, who] of [[playerHit, player], [partnerHit, partner], [aiHit, ai], [ai2Hit, ai2]]) if (hit) hitFx(ball.pos, speedOf(ball.vel), who.lastShot);
  shotLabelTimer = Math.max(0, shotLabelTimer - dt);
  if (helpTimer > 0 && (helpTimer -= dt) <= 0) updateHelp();

  const physEvents = stepBall(ball, dt);
  match.update(dt, ball, physEvents, playerHit || partnerHit, aiHit || ai2Hit, teams);
  impacts.physics(physEvents, ball);
  if (match.serveInPlay && !serveFx) hitFx(ball.pos, speedOf(ball.vel), 'serve');
  serveFx = match.serveInPlay;
  impacts.update(dt);
  applyEnds();
  updateHud();
  if (match.isOver && match.stateTimer >= MATCH_OVER_DELAY) showMatchOver();
  ballMesh.update(ball.pos, dt);

  assistTimer -= dt;
  if (match.state !== 'RALLY') prediction = NO_PREDICTION;
  else if (assistTimer <= 0) {
    prediction = stablePrediction.update(ball, predictPlayerHit(ball));
    assistTimer = ASSIST_REFRESH;
  }
  shotMarker.update(prediction);

  const swingProgress = player.swingTimer > 0 ? 1 - player.swingTimer / SWING_TIME : 0;
  playerMesh.update(player.pos, aim, swingProgress, player.charge, player.shotSide, player.shotType);
  updateBotMesh(aiMesh, ai);
  if (partner) updateBotMesh(partnerMesh, partner);
  if (ai2) updateBotMesh(ai2Mesh, ai2);

  if (orbitMode) controls.update(dt);
  else updateGameCamera(dt);
  renderFrame();
}

requestAnimationFrame(loop);
