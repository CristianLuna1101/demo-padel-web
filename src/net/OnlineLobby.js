import { NetClient, resolveServerUrls, blockedFallbackUrl } from './NetClient.js';
import { RivalSearch } from './RivalSearch.js';
import { FORMATS, DEUCE_RULES, ROUND_POINTS } from '../game/Scoring.js';
import { packLook } from '../config/look.js';
import { onProfileChange, profile } from '../ui/Profile.js';

// Pantallas del modo online: carga del servidor, crear o unirse a una sala y avisos.
const TIPS = [
  'Mantén el clic para cargar potencia y suéltalo justo cuando llegue la bola.',
  'Si no sueltas a tiempo, la pala sale sola en el último momento, pero le darás peor.',
  'Clic derecho: globo · Shift + clic: dejada · Q + clic: contrapared.',
  'Con la bola alta: carga corta para bandeja, larga para remate.',
  'Cuando la bola sale por la puerta puedes salir a por ella.',
  'Pasa el enlace de la sala y tus amigos entrarán directos.',
  'En 2 contra 2 puedes completar los huecos con bots.',
  'En un americano cambias de pareja en cada ronda y sumas tus propios puntos.',
];
const TIP_EVERY = 5;
const SLOW_AFTER = 10;
// Estimación de la barra: un arranque en frío de Render suele tardar entre 30 s y 1 min.
const FILL_TAU = 22;
const FILL_MAX = 0.95;
const CODE_RE = /^[A-Z]{4}$/;
const SEAT_KEY = 'padel.sala';
// Al abrir el juego solo se vuelve a una partida reciente.
const SEAT_MAX_AGE = 10 * 60 * 1000;
// Intentos de volver tras un corte (2 minutos o más: es lo que el servidor guarda el sitio) y al abrir el juego.
const BACK_TRIES = { page: 80, load: 4 };
const BACK_EVERY = 1500;

// Tu sitio en la sala (código y clave) se guarda por si se recarga la página o el móvil cierra el juego.
// El de esta pestaña manda sobre el último que se usó en el navegador.
const SEAT_STORES = ['sessionStorage', 'localStorage'];
function savedSeat() {
  for (const store of SEAT_STORES) {
    try {
      const s = JSON.parse(window[store].getItem(SEAT_KEY));
      if (s && Date.now() - s.at < SEAT_MAX_AGE) return s;
    } catch {}
  }
  return null;
}
function saveSeat(seat) {
  for (const store of SEAT_STORES) {
    try {
      if (seat) window[store].setItem(SEAT_KEY, JSON.stringify(seat));
      else window[store].removeItem(SEAT_KEY);
    } catch {}
  }
}

// La opción siguiente a la elegida: cada toque del anfitrión pasa a la que viene después.
function nextKey(table, key) {
  const keys = Object.keys(table);
  return keys[(keys.indexOf(key) + 1) % keys.length];
}

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class OnlineLobby {
  constructor({ onShow, onStart, onExit, onFound, onNotice, playMeanwhile, getOptions }) {
    this.getOptions = getOptions;
    this.playMeanwhile = playMeanwhile;
    this.onShow = onShow;
    this.onStart = onStart;
    this.onExit = onExit;
    this.net = null;
    this.seat = null;
    this.code = null;
    this.key = null;
    this.room = null;
    this.retry = null;
    this.inMatch = false;
    // Volviendo a tu sitio: 'page' tras un corte, 'load' al abrir el juego.
    this.returning = null;
    this.screen = $('online');
    this.search = new RivalSearch({
      watching: () => !this.screen.hidden && !this.screen.querySelector('[data-step="find"]').hidden,
      onFound,
      onNotice,
      onStop: (msg) => (this.search.watching() ? this.#message('Búsqueda parada', msg, true, 'Buscar otra vez') : onNotice(msg)),
    });
    this.screen.querySelector('[data-online="share"]').hidden = !navigator.share;
    for (const b of this.screen.querySelectorAll('[data-online]')) b.addEventListener('click', () => this.#action(b.dataset.online));
    const input = $('join-code');
    input.addEventListener('input', () => (input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)));
    input.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.#join(input.value);
    });
    // Quien ya está en una sala y cambia de nombre lo manda al servidor.
    onProfileChange(() => {
      if (this.room && !this.room.playing) this.net?.send({ t: 'name', ...this.#me() });
    });
  }

  // Lo que ven los demás de ti.
  #me() {
    return { name: profile.name, look: packLook(profile.look) };
  }

  #step(name) {
    for (const s of this.screen.querySelectorAll('[data-step]')) s.hidden = s.dataset.step !== name;
    this.onShow();
    this.search.refresh();
  }

  #action(a) {
    if (a === 'create') {
      this.#status('lobby-status', 'Creando sala…');
      const { deuce, format, level } = this.getOptions();
      return this.net?.send({ t: 'create', deuce, format, golden: deuce !== 'advantage', level, ...this.#me() });
    }
    if (a === 'find') return this.find();
    if (a === 'find-ai') {
      this.playMeanwhile();
      return this.search.refresh();
    }
    if (a === 'unfind') {
      this.search.stop();
      return this.#lobby();
    }
    if (a === 'mode-1v1' || a === 'mode-2v2' || a === 'mode-americano') return this.net?.send({ t: 'config', mode: a.slice(5) });
    if (a === 'bots') return this.net?.send({ t: 'config', bots: !this.room?.bots });
    if (a === 'format') return this.net?.send({ t: 'config', format: nextKey(FORMATS, this.room?.format) });
    if (a === 'deuce') return this.net?.send({ t: 'config', deuce: nextKey(DEUCE_RULES, this.room?.deuce) });
    if (a === 'points') return this.net?.send({ t: 'config', points: ROUND_POINTS[(ROUND_POINTS.indexOf(this.room?.points) + 1) % ROUND_POINTS.length] });
    if (a === 'switch') return this.net?.send({ t: 'switch' });
    if (a === 'start') return this.net?.send({ t: 'start' });
    if (a === 'join') return this.#join($('join-code').value);
    if (a === 'share') return this.#shareLink();
    if (a === 'copy') return this.#copyLink();
    if (a === 'retry') return this.retry?.();
    if (a === 'cancel') return this.exit();
  }

  #lobby() {
    this.#step('lobby');
    this.#status('lobby-status', '');
  }

  // Buscar rival, o volver a la pantalla de búsqueda si ya se estaba buscando.
  find() {
    if (!this.search.active) {
      this.#leftRoom();
      this.retry = () => this.find();
      this.search.start(this.net, this.#me());
    }
    this.#step('find');
  }

  #join(code) {
    code = code.toUpperCase().trim();
    if (!CODE_RE.test(code)) return this.#status('lobby-status', 'El código tiene 4 letras');
    this.#status('lobby-status', 'Entrando en la sala…');
    const seat = savedSeat();
    this.net?.send({ t: 'join', code, ...this.#me(), key: seat?.code === code ? seat.key : null });
  }

  #status(id, text) {
    $(id).textContent = text;
  }

  get link() {
    const url = new URL(location.href);
    url.search = '';
    const server = new URLSearchParams(location.search).get('server');
    if (server) url.searchParams.set('server', server);
    url.searchParams.set('sala', this.code);
    return url.toString();
  }

  // El menú de compartir del móvil o de Windows, con WhatsApp y los demás.
  async #shareLink() {
    try {
      await navigator.share({ title: 'Pádel 3D', text: `Te espero en la sala ${this.code} de Pádel 3D`, url: this.link });
    } catch (e) {
      // Cerrarlo sin elegir no es un fallo.
      if (e.name !== 'AbortError') this.#copyLink();
    }
  }

  async #copyLink() {
    try {
      await navigator.clipboard.writeText(this.link);
      this.#status('waiting-status', 'Enlace copiado');
      setTimeout(() => this.room && this.#status('waiting-status', this.room.wait), 1500);
    } catch {
      this.#status('waiting-status', `Enlace: ${this.link}`);
    }
  }

  // Abre el modo online. Con joinCode (enlace ?sala=ABCD) entra directo en esa sala.
  async open(joinCode = null) {
    this.close();
    this.retry = () => this.open(joinCode);
    if (!navigator.onLine) {
      return this.#message('Sin conexión', 'Para jugar online hace falta internet. Mientras tanto puedes jugar contra la IA, seguir tu torneo o practicar.', true);
    }
    const net = new NetClient(resolveServerUrls());
    this.net = net;
    this.#step('connecting');
    const start = performance.now();
    const tick = setInterval(() => this.#wakeProgress((performance.now() - start) / 1000), 200);
    this.#wakeProgress(0);
    $('wake-step-1').className = 'active';
    $('wake-step-2').className = '';
    try {
      await net.wake();
      $('wake-step-1').className = 'done';
      $('wake-step-2').className = 'active';
      this.#bind(net);
      await net.connect();
    } catch (e) {
      clearInterval(tick);
      if (this.net !== net) return;
      // Algo del navegador (un bloqueador) corta la conexión: se abre el juego desde el propio servidor.
      if (e.message === 'blocked') return this.#redirect(joinCode);
      return this.#message(
        'No se pudo conectar',
        'No se ha podido conectar con el servidor. Comprueba tu conexión a internet y vuelve a intentarlo.',
        true,
      );
    }
    clearInterval(tick);
    if (this.net !== net) return;
    $('wake-step-2').className = 'done';
    $('wake-fill').style.width = '100%';
    this.#lobby();
    if (joinCode) {
      $('join-code').value = joinCode;
      this.#join(joinCode);
    }
  }

  // Al abrir el juego: si hace poco estabas en una sala (recarga, el móvil cerró el juego...), se vuelve a ella.
  resume() {
    const seat = savedSeat();
    if (!seat || !navigator.onLine) return false;
    const net = new NetClient([seat.url]);
    this.net = net;
    this.code = seat.code;
    this.key = seat.key;
    this.inMatch = seat.playing;
    this.#bind(net);
    this.#comeBack(net, 'load');
    return true;
  }

  // Se ha cortado la conexión: el servidor guarda el sitio y se intenta recuperar con la clave.
  async #comeBack(net, how = 'page') {
    const again = !!this.returning;
    this.returning = how;
    this.retry = () => this.#comeBack(net);
    $('back-title').textContent = this.inMatch ? 'Volviendo a la partida…' : 'Volviendo a la sala…';
    $('back-text').textContent = how === 'page' ? 'Se ha cortado la conexión. Tu sitio está guardado.' : '';
    this.#step('back');
    for (let i = 0; i < BACK_TRIES[how] && this.net === net; i++) {
      if (i || again) await sleep(BACK_EVERY);
      try {
        await net.connect();
        return net.send({ t: 'join', code: this.code, key: this.key, ...this.#me(), back: true, same: how === 'page' });
      } catch {
        // Sin conexión todavía.
      }
    }
    if (this.net !== net) return;
    if (how === 'load') return this.exit();
    this.#message('Conexión perdida', 'No se ha podido volver. Comprueba tu conexión a internet y vuelve a intentarlo.', true);
  }

  // La sala ya no existe o el sitio se ha perdido. Si solo se acababa de abrir el juego, al menú.
  #cannotReturn() {
    if (this.returning === 'load') return this.exit();
    const what = this.inMatch ? 'partida' : 'sala';
    this.#leftRoom();
    this.#message('No se puede volver', `La ${what} ya no está abierta.`, true, 'Otra sala');
  }

  #leftRoom() {
    saveSeat(null);
    this.code = null;
    this.key = null;
    this.room = null;
    this.inMatch = false;
    this.returning = null;
    this.retry = () => this.#lobby();
  }

  #save() {
    if (this.code && !this.returning) saveSeat({ code: this.code, key: this.key, url: this.net.baseUrl, playing: this.inMatch, at: Date.now() });
  }

  #redirect(joinCode) {
    const url = new URL(blockedFallbackUrl());
    url.searchParams.set('online', '1');
    if (joinCode) url.searchParams.set('sala', joinCode);
    $('wake-title').textContent = 'Abriendo el modo online…';
    location.href = url.toString();
  }

  #wakeProgress(t) {
    const fill = FILL_MAX * (1 - Math.exp(-t / FILL_TAU));
    $('wake-fill').style.width = `${(fill * 100).toFixed(1)}%`;
    $('wake-time').textContent = `${Math.floor(t)} s`;
    $('wake-title').textContent = t < SLOW_AFTER ? 'Cargando servidor…' : 'Cargando servidor… Puede tardar un poco.';
    $('wake-tip').textContent = TIPS[Math.floor(t / TIP_EVERY) % TIPS.length];
  }

  #bind(net) {
    net.on('lobby', (m) => this.#renderRoom(m));
    net.on('pong', () => this.#save());
    net.on('info', (m) => this.#status('waiting-status', m.msg));
    net.on('error', (m) => {
      if (this.returning) return this.#cannotReturn();
      this.#status('lobby-status', m.msg);
      if (this.room) this.#status('waiting-status', m.msg);
    });
    net.on('start', (m) => {
      this.search.stop();
      this.inMatch = true;
      this.seat = m.you;
      this.#save();
      this.onStart(m.you, net, m);
    });
    net.on('left', (m) => {
      const quick = this.room?.quick;
      this.#leftRoom();
      if (quick) this.retry = () => this.find();
      this.#message(m.title ?? 'Partida terminada', m.msg, true, quick ? 'Buscar otro rival' : 'Otra sala');
    });
    net.on('close', () => {
      if (this.net !== net) return;
      if (this.code) return this.#comeBack(net, this.returning ?? 'page');
      if (this.search.active) return this.search.reconnect();
      this.retry = () => this.open();
      this.#message('Conexión perdida', 'Se ha cortado la conexión con el servidor.', true);
    });
  }

  // Sala: código, modo, quién está en cada equipo, bots y botón de empezar (solo el anfitrión).
  #renderRoom(m) {
    this.room = m;
    this.code = m.code;
    this.key = m.key;
    this.seat = m.you;
    this.returning = null;
    if (m.playing || m.quick) return;
    this.#save();
    $('room-code').textContent = m.code;
    $('room-title').textContent = m.host ? 'Sala creada' : 'Estás en la sala';
    for (const b of this.screen.querySelectorAll('[data-online^="mode-"]')) {
      b.classList.toggle('selected', b.dataset.online === `mode-${m.mode}`);
      b.disabled = !m.host;
    }
    const botsBtn = this.screen.querySelector('[data-online="bots"]');
    botsBtn.hidden = m.mode === '1v1';
    botsBtn.disabled = !m.host;
    botsBtn.classList.toggle('selected', m.bots);
    botsBtn.textContent = m.bots ? 'Completar con bots: Sí' : 'Completar con bots: No';
    // Duración y regla del 40-40 o, en un americano, los puntos de cada ronda. Un servidor de antes no las manda.
    this.screen.querySelector('.room-rules').hidden = !m.format;
    const cup = m.mode === 'americano';
    $('room-about').hidden = !cup;
    const points = this.screen.querySelector('[data-online="points"]');
    points.hidden = !cup;
    points.disabled = !m.host;
    points.textContent = `Puntos por ronda: ${m.points}`;
    for (const [what, table, title] of [['format', FORMATS, 'Duración'], ['deuce', DEUCE_RULES, '40-40']]) {
      const b = this.screen.querySelector(`[data-online="${what}"]`);
      b.hidden = cup;
      b.textContent = `${title}: ${table[m[what]]?.label ?? ''}`;
      b.disabled = !m.host;
    }
    for (const team of ['p', 'a']) {
      const list = $(`team-${team}`);
      list.textContent = '';
      for (const seat of [`${team}0`, `${team}1`]) {
        if (!(seat in m.seats)) continue;
        const li = document.createElement('li');
        const name = m.seats[seat];
        const off = m.off?.includes(seat);
        li.textContent = name ? `${name}${seat === m.you ? ' (tú)' : off ? ' (sin conexión)' : ''}` : m.bots ? 'Bot' : 'Libre';
        li.className = !name || off ? 'empty' : seat === m.you ? 'you' : '';
        list.appendChild(li);
      }
    }
    this.screen.querySelector('[data-online="switch"]').hidden = m.mode === '1v1';
    const start = this.screen.querySelector('[data-online="start"]');
    start.hidden = !m.host;
    start.disabled = !m.canStart;
    $('room-host-wait').hidden = m.host;
    if (m.you && m.seats[m.you]) for (const n of this.screen.querySelectorAll('.player-name')) n.placeholder = m.seats[m.you];
    this.#status('waiting-status', m.wait);
    this.#step('waiting');
  }

  #message(title, text, canRetry, retryLabel = 'Reintentar') {
    $('online-msg-title').textContent = title;
    $('online-msg-text').textContent = text;
    $('online-retry').hidden = !canRetry;
    $('online-retry').textContent = retryLabel;
    this.#step('message');
  }

  close() {
    if (this.code) saveSeat(null);
    this.search.stop();
    this.net?.close();
    this.net = null;
    this.seat = null;
    this.code = null;
    this.key = null;
    this.room = null;
    this.inMatch = false;
    this.returning = null;
  }

  exit() {
    this.close();
    this.onExit();
  }
}
