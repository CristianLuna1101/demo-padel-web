import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Arena } from './scene/Arena.js';
import { Practice3D } from './scene/Practice3D.js';
import { Confetti } from './scene/Confetti.js';
import { CourtLights } from './scene/CourtLights.js';
import { COURT, PHYSICS, COLORS } from './config/constants.js';
import { CourtBuilder } from './scene/CourtBuilder.js';
import { BallMesh } from './scene/BallMesh.js';
import { createBallState, stepBall, resetContacts } from './physics/PhysicsEngine.js';
import { PlayerMesh } from './scene/PlayerMesh.js';
import { Impacts, speedOf } from './scene/Impacts.js';
import { Player, CHARGE_TIME, SWING_TIME } from './entities/Player.js';
import { AIController, DIFFICULTY } from './entities/AIController.js';
import { MirroredAI } from './entities/MirroredAI.js';
import { TeamCoordinator } from './game/TeamCoordinator.js';
import { MatchManager, SERVE_LIMIT } from './game/MatchManager.js';
import { FORMATS, DEUCE_RULES } from './game/Scoring.js';
import { SERVE_CHARGE_TIME, SERVE_SAFE_POWER, serveBoxOf, serveTarget } from './game/Serve.js';
import { Practice, DRILLS } from './game/Practice.js';
import { Lesson } from './game/Lesson.js';
import { levelOf, levelText } from './game/Rating.js';
import { loadRecord, saveRecord } from './config/options.js';
import { COACH, wear } from './config/rivals.js';
import { cssColor, randomLook, unpackLook } from './config/look.js';
import { KITS, shirtColors } from './config/shirts.js';
import { PHRASES } from './config/phrases.js';
import { options, onOptionChange, rating, setOption, showSummary } from './ui/Menu.js';
import { profile } from './ui/Profile.js';
import { LookScreen } from './ui/LookScreen.js';
import { TournamentScreens } from './ui/TournamentScreens.js';
import { PlayerTags } from './ui/PlayerTags.js';
import { QuickChat } from './ui/QuickChat.js';
import { saveCopy } from './ui/Offline.js';
import { renderSummary } from './ui/MatchSummary.js';
import { predictPlayerHit, StablePrediction } from './game/ShotAssist.js';
import { ShotMarker } from './scene/ShotMarker.js';
import { Replays } from './scene/Replays.js';
import { Challenges } from './game/Challenges.js';
import { ChallengeScreen } from './ui/ChallengeScreen.js';
import { LessonScreen } from './ui/LessonScreen.js';
import { RoundTable } from './ui/RoundTable.js';
import { Showcase } from './scene/Showcase.js';
import { Trophy } from './scene/Trophy.js';
import { REMATE_CHARGE, KILL } from './game/ShotPlanner.js';
import { TouchControls } from './input/TouchControls.js';
import { OnlineLobby } from './net/OnlineLobby.js';
import { OnlineView } from './net/OnlineView.js';
import { watchOnline } from './net/OnlineStatus.js';

// Encuadre: el fondo propio (jugador y bola junto al cristal) tiene que verse entero.
const CAMERA_POS = { x: 0, y: 7.5, z: 17 };
const CAMERA_TARGET = { x: 0, y: 0, z: 1.5 };
const CAMERA_FOV = 55;
// En móvil (controles táctiles) la pantalla es pequeña: la cámara se aleja y cierra el zoom, como en la tele.
// Así el rival del fondo se ve un tercio más grande y tu campo sigue entero. Más arriba o más atrás
// se meterían en el encuadre las cerchas del techo o la grada.
const CAMERA_POS_TOUCH = { x: 0, y: 9.8, z: 22 };
const CAMERA_TARGET_TOUCH = { x: 0, y: 0, z: 0.4 };
const CAMERA_FOV_TOUCH = 31;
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

// Efectos y sonidos de impactos. Effekseer se descarga cuando la página ya está lista; con todo descargado se guarda
// la copia para jugar sin conexión.
const impacts = new Impacts(renderer, camera);
setTimeout(() => impacts.load().then(saveCopy), 800);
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
const arena = new Arena();
arena.build(scene);
const practice3D = new Practice3D(scene);
const confetti = new Confetti(scene);

const ball = createBallState();
const ballMesh = new BallMesh(scene, camera);
// Golpe: efecto, sonido y estela fina detrás de la bola.
const hitFx = (pos, speed, shot) => {
  impacts.hit(pos, speed, shot);
  ballMesh.kickTrail(speed);
};
ballMesh.update(ball.pos);
const replays = new Replays({ camera, getFov: () => viewFov, setFov, ballMesh, impacts });

await PlayerMesh.preload();
let player = new Player();
const [RED, AMBER] = KITS.p;
const [BLUE, SKY] = KITS.a;
const playerMesh = new PlayerMesh(scene, RED);
let ai = new AIController();
const aiMesh = new PlayerMesh(scene, BLUE, false);
// Dobles: compañero IA en tu lado y un segundo rival.
// Tu compañero juega siempre a nivel Medio: la dificultad elegida es la de los rivales.
const PARTNER_LEVEL = 'medium';
let partner = null;
let ai2 = null;
const partnerMesh = new PlayerMesh(scene, AMBER, false);
const ai2Mesh = new PlayerMesh(scene, SKY, false);
partnerMesh.root.visible = false;
ai2Mesh.root.visible = false;
// Pantallas con un jugador de cerca: la cámara se la lleva el escaparate.
const showcase = new Showcase(camera);
const trophy = new Trophy();
// Online: una malla por puesto. El color de su equipo (Rojo p0/p1, Azul a0/a1) es el de la retícula, y solo se ve la tuya.
const SEAT_COLORS = { p0: RED, p1: AMBER, a0: BLUE, a1: SKY };
const seatMeshes = Object.fromEntries(Object.entries(SEAT_COLORS).map(([seat, color]) => [seat, new PlayerMesh(scene, color)]));
function showMesh(mesh, on, marker = false) {
  mesh.root.visible = on;
  mesh.aimMarker.visible = on && marker;
}
for (const m of Object.values(seatMeshes)) showMesh(m, false);
// Nombre y mensajes encima de cada jugador online.
const TAG_HEIGHT = 2.15;
const tags = new PlayerTags(Object.keys(SEAT_COLORS));
const tagPos = new THREE.Vector3();
function overHead(seat) {
  tagPos.copy(seatMeshes[seat].root.position).setY(TAG_HEIGHT).project(camera);
  if (tagPos.z > 1 || appState === 'over') return null;
  return { x: ((tagPos.x + 1) / 2) * window.innerWidth, y: ((1 - tagPos.y) / 2) * window.innerHeight };
}
// Los que están en un lado de la pista, tú el primero.
const seatsOf = (seats, me, mine) => Object.keys(seats).filter((s) => (s[0] === me[0]) === mine).sort((a, b) => (b === me) - (a === me));
// Viste a cada uno con su aspecto y su color de camiseta, y pone ese color junto a su nombre en el marcador.
function dressAll(meshes, looks, me) {
  const shirts = shirtColors(looks, me);
  const { style } = document.getElementById('hud');
  for (const [name, seats] of [['mine', seatsOf(looks, me, true)], ['theirs', seatsOf(looks, me, false)]]) {
    if (!seats.length) continue;
    style.setProperty(`--${name}`, cssColor(shirts[seats[0]]));
    style.setProperty(`--${name}-2`, cssColor(shirts[seats.at(-1)]));
  }
  for (const seat of Object.keys(looks)) {
    meshes[seat].dress(looks[seat], shirts[seat]);
    tags.setColor(seat, cssColor(shirts[seat]));
  }
}
// Contra la IA: tú, tu pareja en dobles y los rivales.
function dressOffline(rivals = [], mate = null, mine = profile.look) {
  const looks = { p0: { ...mine, name: profile.name } };
  if (mate) looks.p1 = mate;
  rivals.forEach((look, i) => (looks[`a${i}`] = look));
  dressAll({ p0: playerMesh, p1: partnerMesh, a0: aiMesh, a1: ai2Mesh }, looks, 'p0');
}
dressOffline([randomLook()]);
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
  namePlayer: document.getElementById('name-player'),
  nameAi: document.getElementById('name-ai'),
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
  serveHint: document.getElementById('serve-hint'),
  difficulty: document.getElementById('difficulty'),
  shot: document.getElementById('shot'),
  charge: document.getElementById('charge'),
  chargeFill: document.getElementById('charge-fill'),
  waitTime: document.getElementById('wait-time'),
  practiceName: document.getElementById('practice-name'),
  practiceStreak: document.getElementById('practice-streak'),
  practiceBest: document.getElementById('practice-best'),
  practiceBulls: document.getElementById('practice-bulls'),
  practiceTip: document.getElementById('practice-tip'),
};
document.getElementById('charge-remate').style.left = `${REMATE_CHARGE * 100}%`;
document.getElementById('charge-kill').style.left = `${KILL.CHARGE * 100}%`;
hud.charge.style.setProperty('--safe', `${SERVE_SAFE_POWER * 100}%`);
let shotLabel = '';
let shotLabelTimer = 0;
let serveFx = false;
const hudCache = {};

function setHud(key, value) {
  if (hudCache[key] === value) return;
  hudCache[key] = value;
  hud[key].textContent = value;
}

// Barra de fuerza de los golpes y del saque.
function updateChargeBar() {
  const pct = `${Math.round(player.charge * 100)}%`;
  if (hudCache.chargePct !== pct) {
    hudCache.chargePct = pct;
    hud.chargeFill.style.width = pct;
    hud.charge.classList.toggle('active', player.charge > 0);
  }
  const mine = isMyServe();
  if (hudCache.chargeServe !== mine) {
    hudCache.chargeServe = mine;
    hud.charge.classList.toggle('serve', mine);
  }
  const hint = touch.active ? 'Mantén SAQUE para darle fuerza y suelta' : 'Mantén clic o Espacio para darle fuerza y suelta';
  setHud('serveHint', mine && serveWaiting() ? hint : '');
}

const practising = () => !online && match instanceof Practice;
const learning = () => !online && match instanceof Lesson;

function updatePracticeHud() {
  setHud('difficulty', 'Práctica');
  if (learning()) {
    setHud('banner', '');
    return lesson.update(match, touch.active);
  }
  setHud('practiceName', match.drill.label);
  setHud('practiceStreak', String(match.streak));
  setHud('practiceBest', String(match.best));
  setHud('practiceBulls', String(match.bulls));
  setHud('practiceTip', touch.active ? match.drill.touch : match.drill.desk);
  setHud('banner', match.bannerText);
}

function updateHud() {
  setHud('shot', shotLabelTimer > 0 ? shotLabel : '');
  updateChargeBar();
  if (practising()) return updatePracticeHud();
  const sets = match.score.sets;
  setHud('setsPlayer', sets.map((s) => s.player).join(' '));
  setHud('setsAi', sets.map((s) => s.ai).join(' '));
  setHud('servePlayer', !match.isOver && match.server === 'player' ? '●' : '');
  setHud('serveAi', !match.isOver && match.server === 'ai' ? '●' : '');
  setHud('scoreTag', match.score.tag);
  const live = !match.isOver;
  setHud('gamesPlayer', live ? String(match.games.player) : '');
  setHud('gamesAi', live ? String(match.games.ai) : '');
  setHud('pointsPlayer', live ? match.pointLabel('player') : '');
  setHud('pointsAi', live ? match.pointLabel('ai') : '');
  setHud('banner', match.bannerText);
  setHud('difficulty', cupMatch ? cupMatch.title : `IA: ${rivalLabel()}`);
}

// Al acabar un punto: aplausos, gestos de los jugadores y, si ganas el partido, confeti.
const LONG_RALLY = 8;
const BIG_POINT = { game: 0.6, set: 0.85, match: 1 };
// Lo que duran los gestos (s): el de un juego, un set o el partido es el que cada uno ha elegido en «Tu jugador».
const FIST_TIME = 1.3;
const PARTY_TIME = 1.5;
const END_TIME = 6;
function celebrate({ winner, kind, type, rally }, meshes) {
  const nice = kind === 'ace' || rally >= LONG_RALLY ? 0.5 : kind === 'winner' ? 0.35 : 0.2;
  const level = Math.max(BIG_POINT[type] ?? 0, nice);
  arena.cheer(level, winner === 'player' ? 0.8 : 0.45);
  impacts.crowd.cheer(level);
  const match = type === 'match';
  const react = (who, mood, seconds) => meshes[who].forEach((m) => replays.react(m, mood, match ? END_TIME : seconds));
  if (type !== 'point') react(winner, 'celebra', PARTY_TIME);
  else if (level >= 0.35) react(winner, 'puno', FIST_TIME);
  if (kind === 'error' || kind === 'double' || match) react(winner === 'player' ? 'ai' : 'player', 'lamenta', FIST_TIME);
  if (match && winner === 'player') confetti.start();
}

function showNotice(text) {
  shotLabel = text;
  shotLabelTimer = NOTICE_TIME;
}

// ¿Me toca sacar? Contra la IA y online.
const onlineServe = () => (online?.view.match?.srvRel === 'me' && online.view.serving ? online.view.match.st : null);
const serveState = () => (online ? onlineServe() : match.isServing && match.humanServes ? match.state : null);
const isMyServe = () => serveState() !== null;
const serveWaiting = () => serveState() === 'SERVE_WAIT';
// Al sacar, la retícula enseña el punto del cuadro al que irá la bola.
const shownAim = () => (isMyServe() ? serveTarget(aim, serveBoxOf(player), 1) : aim);
// Saque: mantener pulsado da fuerza y al soltar se bota la bola, que se golpea sola en lo alto.
// Hasta entonces se puede seguir apuntando. serveHold dice qué se mantiene pulsado (ratón, tecla o botón táctil).
let serveHold = null;
let wasMyServe = false;
// Lo que se ha pulsado con el punto ya acabado: si se mantiene hasta que toca sacar, da fuerza al saque.
let serveEarly = null;
const pointOver = () => ['POINT_OVER', 'FAULT'].includes(online ? online.view.match?.st : match.state);

// Devuelve si la pulsación era para sacar (y entonces no prepara un golpe).
function serveDown(source) {
  if (appState !== 'playing') return false;
  if (pointOver()) serveEarly = source;
  if (!isMyServe()) return false;
  if (serveWaiting() && !serveHold) {
    serveHold = source;
    player.charge = 0;
    // En el móvil la ayuda taparía la barra de fuerza.
    if (touch.active && helpTimer > 0) {
      helpTimer = 0;
      updateHelp();
    }
  }
  return true;
}

function serveUp(source) {
  if (serveEarly === source) serveEarly = null;
  if (serveHold !== source) return;
  serveHold = null;
  if (appState !== 'playing' || !serveWaiting()) return;
  if (online) online.net.send({ t: 'serve', aim: { x: aim.x, z: aim.z }, p: player.charge });
  else match.startServe(ball, { power: player.charge, aim });
}

function updateServe(dt) {
  const mine = isMyServe();
  if (mine) {
    // Lo que se estuviera pulsando desde antes de acabar el punto no cuenta.
    if (input.isCharging) {
      input.isCharging = false;
      player.charge = 0;
    }
    if (serveWaiting() && !wasMyServe) serveHold ??= serveEarly;
    if (serveHold && serveWaiting()) player.charge = Math.min(1, player.charge + dt / SERVE_CHARGE_TIME);
    else if (serveWaiting() && !wasMyServe) player.charge = 0;
  } else if (wasMyServe) player.charge = 0;
  if (!serveWaiting()) serveHold = null;
  if (!pointOver()) serveEarly = null;
  wasMyServe = mine;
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
  if (appState === 'replay' && e.code !== 'KeyM') return e.repeat || replays.skip();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'Escape' && appState === 'look') return ACTIONS.lookDone();
  if (e.code === 'Escape' && SUBMENUS.has(appState)) return ACTIONS.menu();
  if (e.code === 'Escape' || e.code === 'KeyP') return togglePause();
  if (e.code === 'Enter' && (appState === 'menu' || appState === 'setup') && !(e.target instanceof HTMLButtonElement)) return ACTIONS.start();
  if (e.code === 'Enter' && appState === 'bracket' && !(e.target instanceof HTMLButtonElement)) return ACTIONS.cupMatch();
  if (e.code === 'F1') return toggleHelp();
  if (e.code === 'KeyM') return showNotice(toggleSound());
  if (appState !== 'playing') return;
  if (e.code === 'KeyR' && DEBUG && !online && !match.isServing) launchTestBall();
  if (e.code === 'Space') serveDown('key');
  if (e.code === 'KeyC') toggleOrbit();
  if (e.code === 'KeyH') shotMarker.enabled = !shotMarker.enabled;
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space') serveUp('key');
});
// Al cambiar de pestaña o de ventana el partido se pausa solo. Si pilla en una repetición, al acabar esta.
let away = false;
function autoPause() {
  away = true;
  if (appState === 'playing') return pause();
  keys.clear();
  touch.reset();
}
window.addEventListener('blur', autoPause);
window.addEventListener('focus', () => (away = false));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoPause();
  else away = false;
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
  if (e.button === 0 && serveDown('mouse')) return;
  input.hitType = shotRequest(e);
  input.isCharging = true;
  chargeButton = e.button;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) serveUp('mouse');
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
    if (serveDown('touch')) return;
    input.hitType = type;
    input.isCharging = true;
    chargeButton = -1;
  },
  onHitUp(fire) {
    if (serveEarly === 'touch') serveEarly = null;
    if (serveHold === 'touch') {
      if (fire) return serveUp('touch');
      serveHold = null;
      player.charge = 0;
    }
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
let viewFov = CAMERA_FOV;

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
  const fov = touch.active ? CAMERA_FOV_TOUCH : CAMERA_FOV;
  setFov(Math.abs(fov - viewFov) < 0.05 ? fov : viewFov + (fov - viewFov) * t);
}

const screens = {
  menu: document.getElementById('menu'),
  setup: document.getElementById('setup'),
  look: document.getElementById('look'),
  cups: document.getElementById('cups'),
  goals: document.getElementById('goals'),
  bracket: document.getElementById('bracket'),
  drills: document.getElementById('drills'),
  welcome: document.getElementById('welcome'),
  ready: document.getElementById('ready'),
  online: document.getElementById('online'),
  paused: document.getElementById('pause'),
  waiting: document.getElementById('wait'),
  replay: document.getElementById('replay'),
  over: document.getElementById('over'),
};
// Pantallas que se abren desde el menú y vuelven a él.
const SUBMENUS = new Set(['setup', 'look', 'cups', 'goals', 'bracket', 'drills', 'welcome', 'ready']);
const isMenu = (state) => state === 'menu' || state === 'online' || SUBMENUS.has(state);
let appState = 'menu';

function setAppState(next) {
  if (next !== 'replay') replays.cancel();
  if (appState === 'look') lookScreen.drop();
  appState = next;
  document.activeElement?.blur();
  if (showcase.active) closeShowcase();
  for (const [name, el] of Object.entries(screens)) el.hidden = name !== next;
  document.getElementById('hud').classList.toggle('in-menu', isMenu(next) || next === 'replay');
  document.getElementById('hud').classList.toggle('in-over', next === 'over');
  document.getElementById('hud').classList.toggle('playing', next === 'playing');
  updateHelp();
  keys.clear();
  touch.reset();
  if (next === 'playing') touch.enterFullscreen();
  impacts.crowd.setActive(['playing', 'over', 'replay'].includes(next) && !(match instanceof Practice));
  if (isMenu(next) || next === 'replay') confetti.stop();
  input.isCharging = false;
  input.releaseHit = false;
  serveHold = serveEarly = null;
  player.charge = 0;
  if (orbitMode && next !== 'playing') toggleOrbit();
}

// Un jugador de cerca junto al panel de una pantalla; los demás se quitan de en medio.
function openShowcase(meshes, screen, view) {
  for (const m of [playerMesh, aiMesh, partnerMesh, ai2Mesh]) showMesh(m, meshes.includes(m));
  ballMesh.mesh.visible = false;
  showcase.open(meshes, screens[screen], view);
}

function closeShowcase() {
  showcase.shut();
  trophy.remove();
  screens.over.classList.remove('side');
  for (const m of showcase.meshes) m.react(null, 0);
  fitCamera();
  ballMesh.mesh.visible = true;
  showOfflineMeshes();
  updateOfflineMeshes();
}

function showOfflineMeshes() {
  showMesh(playerMesh, true, true);
  showMesh(aiMesh, !!ai);
  showMesh(partnerMesh, !!partner);
  showMesh(ai2Mesh, !!ai2);
}

const challenges = new Challenges();
const lookScreen = new LookScreen({
  onChange: (look) => dressOffline([], null, look),
  onView: (view) => showcase.look(view),
  onParty: () => playerMesh.react('celebra', 2 * PARTY_TIME),
  lockOf: (part, option) => challenges.lockOf(part, option),
});

// prize: si se viene de los retos, el premio que hay que enseñar puesto (ver challenges.js). Al salir se vuelve a ellos.
let lookPrize = null;
function openLook(prize = null) {
  lookPrize = prize;
  setAppState('look');
  openShowcase([playerMesh], 'look', 'face');
  if (prize) lookScreen.pick(prize.part, prize.option);
  else lookScreen.show();
}

// Retos: se les cuenta cada saque, cada punto y cada partido, y dicen cuáles se acaban de conseguir.
const goals = new ChallengeScreen({ challenges, onPick: ({ prize }) => openLook(prize) });

function reward(got) {
  if (goals.add(got)) impacts.chime();
}

// Torneo: sus pantallas y, si el partido que se juega es de un torneo, sus datos (ver TournamentScreens.nextMatch).
let cupMatch = null;
const cups = new TournamentScreens({
  show(screen, looks = [], mate = null) {
    setAppState(screen);
    if (!looks.length) return;
    dressOffline(looks, mate);
    openShowcase([aiMesh, ai2Mesh].slice(0, looks.length), screen);
  },
});

// La dificultad también se puede cambiar en mitad de un partido contra la IA.
onOptionChange((key) => {
  if (key === 'doubles' && appState === 'cups') cups.renderCups();
  if (key !== 'level' || online || cupMatch || practising()) return;
  player.assist = rivalForce() < ASSIST_FORCE;
  setRivals();
});

// Fuerza de la IA (ver skillAt en AIController.js): la del torneo, la de tu nivel o la que se haya elegido.
const FORCE = { easy: 0, medium: 1, hard: 2 };
const rivalForce = () => cupMatch?.force ?? FORCE[options.level] ?? rating.rivalForce;
const rivalLabel = () => (options.level === 'auto' ? `nivel ${levelText(levelOf(rivalForce()))}` : DIFFICULTY[options.level].label);
// Con los rivales más flojos se juega con ayuda.
const ASSIST_FORCE = 0.5;
// Tu pareja no baja de Medio, aunque los rivales sean más flojos.
const MATE_FORCE = 1;

// A tu nivel, la IA cambia un poco tras cada punto.
function setRivals() {
  for (const bot of [ai, ai2]) bot?.setForce(rivalForce());
  if (partner && !cupMatch) partner.setForce(Math.max(MATE_FORCE, options.level === 'auto' ? rivalForce() : MATE_FORCE));
}
const startMatch = () => beginMatch(null);

// Partido contra la IA: con las opciones del menú o, con cup, el que toca en el torneo.
function beginMatch(cup) {
  if (online) leaveOnline();
  setOnlineLook(null);
  cupMatch = cup;
  const doubles = cup ? cup.doubles : options.doubles;
  const rival = (i) => Object.assign(new AIController(undefined, { doubles, force: rivalForce(), style: cup?.rivals[i] }), { name: cup?.rivals[i].name });
  player = new Player({ assist: rivalForce() < ASSIST_FORCE });
  ai = rival(0);
  ai2 = doubles ? rival(1) : null;
  partner = doubles ? Object.assign(new MirroredAI(PARTNER_LEVEL, { force: cup?.mateForce }), { name: cup?.mate.name }) : null;
  // Lado fijo de cada uno para el resto (mirando a la red): tú a la derecha, tu compañero a la izquierda.
  player.homeLane = 1;
  if (partner) partner.homeLane = -1;
  ai.homeLane = doubles ? -1 : undefined;
  if (ai2) ai2.homeLane = 1;
  teams = { player: partner ? [player, partner] : [player], ai: ai2 ? [ai, ai2] : [ai] };
  coordinators = doubles ? [new TeamCoordinator(1, [partner], player), new TeamCoordinator(-1, [ai, ai2])] : [];
  const look = (who) => who?.wear ?? randomLook();
  dressOffline(teams.ai.map((_, i) => look(cup?.rivals[i])), doubles ? { ...look(cup?.mate), shirtColor: 0 } : null);
  const names = cup?.names ?? (profile.name ? { player: profile.name } : {});
  if (cup) {
    hud.namePlayer.textContent = names.player;
    hud.nameAi.textContent = names.ai;
  }
  match = new MatchManager(cup ? { deuce: 'golden', format: 'short', names } : { deuce: options.deuce, format: options.format, names });
  match.onNewPoint = () => {
    coordinators.forEach((c) => c.newPoint());
    if (options.level === 'auto' && !cup) setRivals();
  };
  practice3D.hide();
  beginOffline();
}

// Practicar un golpe, con la máquina de bolas o con el entrenador (ver Practice.js).
const startPractice = (drill) => beginPractice(new Practice(drill, loadRecord(drill)));

function beginPractice(practice) {
  if (online) leaveOnline();
  setOnlineLook(null);
  cupMatch = null;
  match = practice;
  player = new Player({ assist: learning() });
  ai = match.drill.coach ? new AIController('coach') : null;
  if (ai) dressOffline([wear(COACH)]);
  partner = ai2 = null;
  teams = { player: [player], ai: ai ? [ai] : [] };
  coordinators = [];
  beginOffline();
}

function beginOffline() {
  const hudClass = document.getElementById('hud').classList;
  hudClass.toggle('practice', practising());
  hudClass.toggle('lesson', learning());
  confetti.stop();
  replays.reset();
  goals.startMatch();
  rating.startMatch();
  lastPoint = null;
  match.prepareServe(ball, teams);
  prediction = NO_PREDICTION;
  shotLabelTimer = 0;
  helpTimer = practising() ? 0 : HELP_TIME;
  showOfflineMeshes();
  setAppState('playing');
}

// Fin de cada bola: en un partido se celebra; en la práctica suena el acierto y se guarda la mejor racha.
let lastPoint = null;
function checkPoint() {
  if (match.state === 'SERVE_WAIT' && !practising()) {
    const score = [match.pointLabel('player'), match.pointLabel('ai')];
    challenges.serve({ mine: match.humanServes, score, level: cupMatch ? null : options.level });
  }
  if (match.lastPoint === lastPoint) return;
  lastPoint = match.lastPoint;
  if (!practising()) {
    celebrate(lastPoint, { player: partner ? [playerMesh, partnerMesh] : [playerMesh], ai: ai2 ? [aiMesh, ai2Mesh] : [aiMesh] });
    reward(challenges.point(lastPoint));
    rating.point(lastPoint.winner === 'player', rivalForce(), !!partner);
    return;
  }
  if (lastPoint.winner !== 'player') return;
  impacts.chime();
  practice3D.hit();
}

function saveStreak() {
  if (match.id && match.best > loadRecord(match.id)) saveRecord(match.id, match.best);
}

// Primeros pasos (ver Lesson.js). Al acabar o al saltárselos, al partido o de vuelta a los ejercicios.
const lesson = new LessonScreen();
let lessonFrom = null;
function startLesson(from) {
  lesson.answered();
  lessonFrom = from;
  beginPractice(new Lesson());
}

function showDrills() {
  const list = document.getElementById('drill-list');
  list.replaceChildren(...Object.entries(DRILLS).map(([id, d]) => {
    const b = document.createElement('button');
    b.dataset.drill = id;
    b.append(d.label);
    const best = document.createElement('small');
    const n = loadRecord(id);
    best.textContent = n ? `Mejor racha: ${n}` : 'Sin estrenar';
    b.append(best);
    b.addEventListener('click', () => startPractice(id));
    return b;
  }));
  setAppState('drills');
}

function toggleHelp() {
  const visible = helpPinned || helpTimer > 0;
  helpPinned = !visible;
  helpTimer = 0;
  updateHelp();
}
function updateHelp() {
  const show = helpPinned || (helpTimer > 0 && appState !== 'over') || appState === 'paused';
  document.getElementById('controls').classList.toggle('hidden', !show);
}

// Menú de pausa, con los botones que tocan en este partido.
function pause() {
  document.getElementById('pause-online').hidden = document.getElementById('pause-chat').hidden = !online;
  document.getElementById('pause-restart').hidden = !!online || !!cupMatch || practising();
  document.getElementById('pause-cup').hidden = !!online || !cupMatch;
  document.getElementById('pause-drills').hidden = !practising();
  document.getElementById('pause-replays').hidden = !!online || practising();
  setAppState('paused');
}

function togglePause() {
  if (appState === 'playing') pause();
  else if (appState === 'paused') setAppState('playing');
}

const soundBtn = document.getElementById('sound-btn');
const soundLabel = () => (impacts.soundOn ? 'Sonido: sí' : 'Sonido: no');
function toggleSound() {
  impacts.toggleMute();
  return (soundBtn.textContent = soundLabel());
}
soundBtn.textContent = soundLabel();

// Vuelve a jugar un punto grabado y, al acabar o al tocar para saltarlo, sigue con lo que estaba.
function showReplay(clip, title, after) {
  document.getElementById('replay-title').textContent = title;
  setAppState('replay');
  replays.play(clip, after);
}
// Con el clic entero y no al pulsar: si no, el mismo toque llegaría a los botones de la pantalla que viene detrás.
screens.replay.addEventListener('click', () => replays.skip());
const replaysBtn = document.getElementById('pause-replays');
const replaysLabel = () => (replaysBtn.textContent = `Repeticiones: ${replays.auto ? 'sí' : 'no'}`);
replaysLabel();

const rulesText = (sc) => `${FORMATS[sc.format]?.long ?? 'Al mejor de 3 sets'} · ${DEUCE_RULES[sc.deuce]?.label ?? 'Punto de oro'}`;

function showStats(stats) {
  renderSummary(document.getElementById('over-stats'), stats, { player: hud.namePlayer.textContent, ai: hud.nameAi.textContent });
}

// Tras ganar a la IA se ofrece subir de nivel.
const HARDER = { easy: 'medium', medium: 'hard' };
function offerHarder(on) {
  const btn = document.getElementById('harder');
  btn.hidden = !on || !HARDER[options.level];
  if (!btn.hidden) btn.textContent = `Subir a ${DIFFICULTY[HARDER[options.level]].label}`;
}

function playHarder() {
  setOption('level', HARDER[options.level]);
  startMatch();
}

// Cómo ha quedado tu nivel tras un partido contra la IA.
function showLevel(on) {
  const el = document.getElementById('over-level');
  el.hidden = !on;
  if (!on) return;
  const { change } = rating;
  el.textContent = `Tu nivel: ${levelText(rating.level)}`;
  const by = document.createElement('span');
  by.className = change < 0 ? 'down' : 'up';
  by.textContent = change ? `${change > 0 ? '▲' : '▼'} ${levelText(Math.abs(change))}` : 'sin cambios';
  el.append(' ', by);
  showSummary();
}

function showMatchOver() {
  const sc = match.score;
  const won = sc.winner === 'player';
  const end = cupMatch ? cups.finish(won, [sc.sets[0].player, sc.sets[0].ai]) : {
    title: won ? '¡Has ganado!' : 'Gana la IA',
    detail: `${options.doubles ? 'Dobles' : 'Individual'} · IA ${rivalLabel()} · ${rulesText(sc)}`,
    next: 'Revancha',
  };
  document.getElementById('over-title').textContent = end.title;
  document.getElementById('over-sets').textContent = sc.setsText();
  document.getElementById('over-detail').textContent = end.detail;
  setStatus('over-status', end.status ?? '');
  document.getElementById('rematch').textContent = end.next;
  showStats(match.stats);
  offerHarder(won && !cupMatch);
  showLevel(true);
  document.getElementById('find-again').hidden = true;
  reward(challenges.match({ won, doubles: !!partner, online: false }));
  showOver(() => end.champion && liftCup(end.color));
}

// Pantalla final, con el mejor punto para volver a verlo. dress: lo que lleva además (la copa del que gana un torneo).
let openOver = null;
function showOver(dress = () => {}) {
  openOver = () => {
    setAppState('over');
    dress();
  };
  document.getElementById('best-point').hidden = !replays.best;
  goals.showGot();
  openOver();
}

// Has ganado un torneo: tu jugador (y tu pareja) levanta la copa entre confeti.
function liftCup(color) {
  screens.over.classList.add('side');
  // Sin marcador ni avisos: solo la copa.
  document.getElementById('hud').classList.add('in-menu');
  // Tú a la derecha: la copa va en la mano de ese lado y tu pareja no la tapa.
  openShowcase(partner ? [partnerMesh, playerMesh] : [playerMesh], 'over', 'cup');
  trophy.give(playerMesh, color);
  // Con la copa en alto, así que nada de bailes.
  for (const m of showcase.meshes) m.react('celebra', Infinity, true);
  confetti.start();
}

// Qué hace cada botón con data-action (los conecta src/start.js).
export const ACTIONS = {
  start: () => (lesson.fresh ? setAppState('welcome') : startMatch()),
  firstMatch: () => {
    lesson.answered();
    startMatch();
  },
  lesson: () => startLesson('start'),
  lessonAgain: () => startLesson('drills'),
  lessonSkip: () => ACTIONS[lessonFrom](),
  setup: () => setAppState('setup'),
  look: () => openLook(),
  lookDone: () => ACTIONS[lookPrize ? 'goals' : 'menu'](),
  goals: () => {
    setAppState('goals');
    goals.open();
  },
  tournament: () => cups.open(),
  cupMatch: () => beginMatch(cups.nextMatch()),
  cupQuit: () => cups.quit(),
  resume: togglePause,
  restart: startMatch,
  rematch: () => (online ? requestRematch() : cupMatch ? cups.next() : startMatch()),
  harder: playHarder,
  bestPoint: () => showReplay(replays.best, 'El mejor punto', openOver),
  replays: () => {
    replays.toggle();
    replaysLabel();
  },
  menu: () => {
    if (online) leaveOnline();
    setAppState('menu');
  },
  online: () => (lobby.search.active ? lobby.find() : lobby.open()),
  findAgain: () => {
    online = null;
    setOnlineLook(null);
    lobby.find();
  },
  drills: showDrills,
  sound: toggleSound,
  chat: () => chat.toggle(),
};
// Las opciones del partido se pueden abrir antes de que acabe de cargar todo.
setAppState(screens.setup.hidden ? 'menu' : 'setup');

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
  getOptions: () => options,
  // Ha aparecido un rival mientras se jugaba contra la IA o se miraba el menú.
  onFound: () => {
    impacts.chime();
    if (appState === 'playing') togglePause();
  },
  onNotice: showNotice,
  playMeanwhile: startMatch,
});

watchOnline(document.getElementById('online-summary'), { visible: () => appState === 'menu', searching: () => lobby.search.active });

// Mensajes rápidos. Al acabar el partido no se ven los jugadores: salen sobre el resultado.
const chat = new QuickChat({ send: (n) => online?.net.send({ t: 'say', n }) });
let saidTimer = null;
function heard({ seat, n }) {
  const text = PHRASES[n];
  if (!online || !text || !chat.on) return;
  tags.say(seat, text);
  if (seat !== online.seat) impacts.message();
  const said = document.getElementById('over-say');
  said.textContent = `${seat === online.seat ? 'Tú' : seatName(seat)}: ${text}`;
  said.hidden = false;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => (said.hidden = true), OVER_SAY_TIME);
}

// En la espalda, los bots de relleno van sin nombre, y quien se ha ido deja el suyo en la del bot.
const backName = (name) => name.replace(/^Bot( \d)?$| \(bot\)$/, '');

// Colores, nombres del marcador, aspecto y mallas según tu puesto (null = partido contra la IA).
function setOnlineLook(seat, seats = {}) {
  document.getElementById('hud').classList.toggle('online', !!seat);
  if (!seat) {
    chat.stop();
    tags.clear();
    document.getElementById('over-say').hidden = true;
  }
  showMesh(playerMesh, !seat, true);
  showMesh(aiMesh, !seat);
  if (seat) {
    showMesh(partnerMesh, false);
    showMesh(ai2Mesh, false);
  }
  for (const [k, m] of Object.entries(seatMeshes)) showMesh(m, !!seat && k in seats, k === seat);
  if (seat) dressAll(seatMeshes, Object.fromEntries(Object.entries(seats).map(([k, s]) => [k, { ...unpackLook(s.look), name: backName(s.name) }])), seat);
  const doubles = Object.keys(seats).length === 4;
  // Online, el marcador lleva los nombres de cada equipo (tu equipo arriba, tú primero).
  const names = (mine) => seatsOf(seats, seat, mine).map((k) => seats[k].name).join(' / ');
  hud.namePlayer.textContent = seat ? names(true) : profile.name || 'Jugador';
  hud.nameAi.textContent = seat ? names(false) : 'IA';
  for (const k of Object.keys(seats)) tags.setName(k, k === seat ? '' : seats[k].name);
  for (const k of Object.keys(hudCache)) delete hudCache[k];
}

function beginOnlineMatch(seat, net, msg) {
  player = new Player();
  online = { seat, net, view: new OnlineView(seat, msg.seats), seq: 0, rematchSent: false, doubles: msg.mode === '2v2', cup: msg.cup };
  net.on('s', (snap) => online?.net === net && online.view.onSnapshot(snap, performance.now(), net.rtt, player));
  net.on('rematch', (m) => {
    if (online?.cup) ranking.ready = `${m.ready} de ${m.total} listos`;
    else setStatus('over-status', m.total > 2 ? `Revancha: ${m.ready} de ${m.total} listos` : `${m.by ?? 'Tu rival'} quiere la revancha`);
  });
  net.on('table', (m) => {
    ranking.set(m, performance.now());
    if (online && appState === 'over') showRoundOver(online.view.match);
  });
  // Alguien se ha ido (juega un bot en su sitio) o ha vuelto.
  net.on('notice', (m) => {
    const info = online?.view.info;
    if (!info?.[m.seat]) return;
    Object.assign(info[m.seat], { name: m.name, bot: m.bot });
    setOnlineLook(seat, info);
    showNotice(m.msg);
    setStatus('over-status', m.msg);
  });
  net.on('say', heard);
  net.on('wait', (m) => online && showWait(m));
  net.on('resume', (m) => {
    if (!online) return;
    if (appState === 'waiting' || appState === 'paused') setAppState('playing');
    checkOrientation();
    showNotice(m.msg);
  });
  setOnlineLook(seat, msg.seats);
  chat.start(msg.mode);
  document.getElementById('hud').classList.remove('practice');
  practice3D.hide();
  confetti.stop();
  replays.reset();
  goals.startMatch();
  prediction = NO_PREDICTION;
  shotLabelTimer = 0;
  helpTimer = msg.back ? 0 : HELP_TIME;
  document.getElementById('rematch').textContent = 'Revancha';
  setStatus('over-status', '');
  ranking.hide();
  setAppState('playing');
  if (online.cup && !msg.back) showNotice(`Ronda ${online.cup.round} de ${online.cup.rounds}: juegas con ${matesOf('mate').join(' y ')}`);
}

const NOTICE_TIME = 3.5;
const OVER_SAY_TIME = 5000;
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

function seatName(seat) {
  return online.view.info[seat]?.name ?? 'Bot';
}

// Cómo se llaman tu pareja ('mate') o tus rivales ('rival').
const matesOf = (rel) => Object.keys(online.view.info).filter((k) => online.view.rel(k) === rel).map(seatName);

function onlineBanner(m) {
  if (m.st === 'SERVE_WAIT') {
    const left = Math.ceil(SERVE_LIMIT - m.tm);
    const second = m.try === 2;
    const who = m.srvRel === 'me' ? (second ? 'Tu segundo saque' : 'Tu saque')
      : m.srvSeat ? `${second ? 'Segundo saque de' : 'Saca'} ${seatName(m.srvSeat)}` : '';
    return m.tag + who + (left <= SERVE_WARN ? ` · ${left} s` : '');
  }
  if (m.st === 'SERVE_BOUNCE') return '';
  return m.ban;
}

function updateOnlineHud(m) {
  const live = m.st !== 'MATCH_OVER';
  setHud('setsPlayer', m.sets.map((s) => s.player).join(' '));
  setHud('setsAi', m.sets.map((s) => s.ai).join(' '));
  setHud('servePlayer', live && m.srv === 'player' ? '●' : '');
  setHud('serveAi', live && m.srv === 'ai' ? '●' : '');
  setHud('scoreTag', online.cup ? `Ronda ${online.cup.round} · ${m.stag}` : m.stag);
  // En un americano no hay juegos: solo puntos.
  const games = live && !online.cup;
  setHud('gamesPlayer', games ? String(m.games.player) : '');
  setHud('gamesAi', games ? String(m.games.ai) : '');
  setHud('pointsPlayer', live ? m.pts.player : '');
  setHud('pointsAi', live ? m.pts.ai : '');
  setHud('banner', onlineBanner(m));
  setHud('difficulty', `${touch.active ? '' : 'Online · '}Sala ${lobby.code ?? ''} · ${Math.round(online.net.rtt * 1000)} ms`);
}

// Americano: la clasificación tras cada ronda y, al acabar la última, quién gana.
const ranking = new RoundTable();
function showRoundOver(m) {
  if (!ranking.table) return;
  const { champion, title, detail, next } = ranking.texts(m.win && m.win === 'player', matesOf('rival'));
  document.getElementById('over-title').textContent = title;
  document.getElementById('over-sets').textContent = ranking.table.over ? '' : m.setsText;
  document.getElementById('over-detail').textContent = detail;
  if (!online.rematchSent) document.getElementById('rematch').textContent = next;
  document.getElementById('over-stats').hidden = true;
  ranking.show(true);
  if (!ranking.table.over || online.cupOver) return;
  online.cupOver = true;
  reward(challenges.match({ won: champion, doubles: true, online: true }));
  if (champion) confetti.start();
}

function showOnlineOver(m) {
  const won = m.win === 'player';
  const d = online.doubles;
  const rivals = matesOf('rival');
  document.getElementById('over-title').textContent = won ? (d ? '¡Habéis ganado!' : '¡Has ganado!') : `Gana${rivals.length > 1 ? 'n' : ''} ${rivals.join(' y ')}`;
  document.getElementById('over-sets').textContent = m.setsText;
  document.getElementById('over-detail').textContent =
    `Online · ${d ? '2 contra 2' : '1 contra 1'} · ${rulesText(m)}`;
  showStats(m.stats);
  offerHarder(false);
  showLevel(false);
  document.getElementById('find-again').hidden = !lobby.room?.quick;
  if (online.cup) showRoundOver(m);
  else reward(challenges.match({ won, doubles: d, online: true }));
  showOver();
}

// Aplausos y gestos cuando el servidor dice que ha acabado el punto.
function checkOnlinePoint(m) {
  if (m.st === 'SERVE_WAIT') challenges.serve({ mine: m.srvRel === 'me', score: [m.pts.player, m.pts.ai], level: null });
  const over = m.st === 'POINT_OVER' || m.st === 'MATCH_OVER';
  if (over && !online.pointOver && m.last) {
    const meshes = { player: [], ai: [] };
    for (const k of Object.keys(online.view.info)) meshes[online.view.rel(k) === 'rival' ? 'ai' : 'player'].push(seatMeshes[k]);
    // Una ronda de un americano la celebra quien la gana, aunque el último punto sea del otro.
    celebrate(online.cup && m.st === 'MATCH_OVER' ? { ...m.last, type: m.win ? 'match' : 'point', winner: m.win ?? m.last.winner } : m.last, meshes);
    reward(challenges.point(m.last));
  }
  online.pointOver = over;
}

function onlineFrame(dt, now) {
  const v = online.view;
  const active = appState === 'playing';
  if (active) readMovement();
  else input.moveX = input.moveZ = 0;
  touch.updateAim(aim, player.pos, dt);
  touch.setServe(isMyServe());
  updateServe(dt);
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
    if (!isMyServe()) player.charge = 0;
    input.isCharging = false;
  } else {
    player.update(dt, { ...input, releaseHit: release, externalMove: true }, { ...v.ball, lastHitBy: 'player' });
  }
  input.releaseHit = false;
  v.update(dt, now, player);

  for (const e of v.takeEvents()) {
    if (e.rel === 'me') touch.buzz();
    // La pala ha salido sola con el botón pulsado (salvo que ya sea una pulsación nueva).
    if (e.rel === 'me' && e.auto && input.isCharging && player.charge * CHARGE_TIME > online.net.rtt) player.swingAlone();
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
  updateChargeBar();

  const m = v.match;
  if (appState === 'waiting') setHud('waitTime', waitClock(now));
  const clock = appState === 'over' ? ranking.clock(now) : null;
  if (clock !== null) setStatus('over-status', clock);
  if (m) {
    updateOnlineHud(m);
    checkOnlinePoint(m);
    const sign = m.ends ? -1 : 1;
    sun.position.set(SUN_POS.x * sign, SUN_POS.y, SUN_POS.z * sign);
    if (m.st === 'MATCH_OVER' && m.tm >= MATCH_OVER_DELAY && appState !== 'over' && appState !== 'replay') showOnlineOver(m);
  }
  if (replays.active) {
    replays.update(dt);
    return renderFrame();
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
  replays.pose(seatMeshes[online.seat], v.meDisplay, shownAim(), swingProgress, player.charge, player.shotSide, player.shotType);
  for (const r of v.others) replays.pose(seatMeshes[r.seat], r.pos, r.aim, r.swing > 0 ? 1 - r.swing / SWING_TIME : 0, r.charge, r.side, r.type);
  // Online no se para el juego para repetir un punto: el mejor se puede ver al acabar.
  if (m) replays.track(dt, v.ballDisplay, m.st, m.last);
  tags.place(overHead);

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
  setFov(CAMERA_FOV);
  camera.position.set(Math.sin(menuAngle) * 17, 8, Math.cos(menuAngle) * 17);
  camLook.set(0, 0.5, 0);
  camera.lookAt(camLook);
}

// En ventanas estrechas se abre el FOV vertical para no perder los laterales de la pista.
function fitCamera() {
  const aspect = window.innerWidth / window.innerHeight;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(viewFov / 2)) * Math.max(1, MIN_ASPECT / aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan));
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}
function setFov(fov) {
  if (fov === viewFov) return;
  viewFov = fov;
  fitCamera();
}
window.addEventListener('resize', () => {
  fitCamera();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
fitCamera();

let last = performance.now();
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: 0, z: (a.z + b.z) / 2 });

function updateBotMesh(mesh, bot) {
  replays.pose(mesh, bot.pos, bot.aimPos, bot.swingTimer > 0 ? 1 - bot.swingTimer / SWING_TIME : 0, 0, bot.shotSide, bot.shotType);
}

function updateOfflineMeshes() {
  const swingProgress = player.swingTimer > 0 ? 1 - player.swingTimer / SWING_TIME : 0;
  replays.pose(playerMesh, player.pos, shownAim(), swingProgress, player.charge, player.shotSide, player.shotType);
  for (const [mesh, bot] of [[aiMesh, ai], [partnerMesh, partner], [ai2Mesh, ai2]]) if (bot) updateBotMesh(mesh, bot);
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, PHYSICS.MAX_DT);
  last = now;

  if (appState !== 'paused' || online) arena.update(dt);
  confetti.update(dt);
  if (online && appState !== 'online') return onlineFrame(dt, now);
  if (appState !== 'playing') {
    if (showcase.active) showcase.update(dt);
    else if (replays.active) {
      replays.update(dt);
      impacts.update(dt);
    } else if (appState === 'over') updateOfflineMeshes();
    else if (appState !== 'paused') updateMenuCamera(dt);
    renderFrame();
    return;
  }

  readMovement();
  touch.updateAim(aim, player.pos, dt);
  touch.setServe(isMyServe());
  updateServe(dt);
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
  const aiHit = !!ai && !serving && ai.update(dt, ball, rivalsPos, !blockAiTeam);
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
  checkPoint();
  if (practising()) {
    practice3D.update(match, dt);
    saveStreak();
    if (match.finished) return setAppState('ready');
  }
  if (match.isOver && match.stateTimer >= MATCH_OVER_DELAY) showMatchOver();
  ballMesh.update(ball.pos, dt);

  assistTimer -= dt;
  if (match.state !== 'RALLY') prediction = NO_PREDICTION;
  else if (assistTimer <= 0) {
    prediction = stablePrediction.update(ball, predictPlayerHit(ball));
    assistTimer = ASSIST_REFRESH;
  }
  shotMarker.update(prediction);

  updateOfflineMeshes();

  if (orbitMode) controls.update(dt);
  else updateGameCamera(dt);
  renderFrame();
  const clip = !practising() && replays.track(dt, ball.pos, match.state, match.lastPoint);
  // Si mientras tanto se ha cambiado de ventana o se ha puesto el móvil en vertical, se queda en pausa.
  if (clip) showReplay(clip, 'Repetición', () => (away || touch.portrait ? pause() : setAppState('playing')));
}

requestAnimationFrame(loop);
