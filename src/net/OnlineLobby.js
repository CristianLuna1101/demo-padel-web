import { NetClient, resolveServerUrls, blockedFallbackUrl } from './NetClient.js';

// Pantallas del modo online: carga del servidor, crear o unirse a una sala y avisos.
const TIPS = [
  'Mantén el clic para cargar potencia y suéltalo justo cuando llegue la bola.',
  'Clic derecho: globo · Shift + clic: dejada · Q + clic: contrapared.',
  'Con la bola alta: carga corta para bandeja, larga para remate.',
  'Cuando la bola sale por la puerta puedes salir a por ella.',
  'Pasa el enlace de la sala y tus amigos entrarán directos.',
  'En 2 contra 2 puedes completar los huecos con bots.',
];
const TIP_EVERY = 5;
const SLOW_AFTER = 10;
// Estimación de la barra: un arranque en frío de Render suele tardar entre 30 s y 1 min.
const FILL_TAU = 22;
const FILL_MAX = 0.95;
const CODE_RE = /^[A-Z]{4}$/;
const NAME_KEY = 'padel.nombre';
const NAME_MAX = 16;

function storedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

const $ = (id) => document.getElementById(id);

export class OnlineLobby {
  constructor({ onShow, onStart, onExit, getGolden, getLevel }) {
    this.getLevel = getLevel;
    this.onShow = onShow;
    this.onStart = onStart;
    this.onExit = onExit;
    this.getGolden = getGolden;
    this.net = null;
    this.seat = null;
    this.code = null;
    this.room = null;
    this.retry = null;
    this.inMatch = false;
    this.screen = $('online');
    for (const b of this.screen.querySelectorAll('[data-online]')) b.addEventListener('click', () => this.#action(b.dataset.online));
    const input = $('join-code');
    input.addEventListener('input', () => (input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)));
    input.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.#join(input.value);
    });
    // Tu nombre: se guarda en el navegador y, si ya estás en una sala, se manda al servidor.
    this.name = storedName();
    this.nameInputs = [...this.screen.querySelectorAll('.player-name')];
    for (const n of this.nameInputs) {
      n.value = this.name;
      n.addEventListener('input', () => this.#setName(n.value, n));
      n.addEventListener('change', () => this.#sendName());
      n.addEventListener('keydown', (e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') n.blur();
      });
    }
  }

  #setName(value, from) {
    this.name = [...value].slice(0, NAME_MAX).join('');
    for (const n of this.nameInputs) if (n !== from) n.value = this.name;
    try {
      localStorage.setItem(NAME_KEY, this.name.trim());
    } catch {}
  }

  #sendName() {
    if (this.room && !this.room.playing) this.net?.send({ t: 'name', name: this.name.trim() });
  }

  #step(name) {
    for (const s of this.screen.querySelectorAll('[data-step]')) s.hidden = s.dataset.step !== name;
    this.onShow();
    if (name === 'lobby') setTimeout(() => $('join-code').focus(), 0);
  }

  #action(a) {
    if (a === 'create') {
      this.#status('lobby-status', 'Creando sala…');
      return this.net?.send({ t: 'create', golden: this.getGolden(), level: this.getLevel(), name: this.name.trim() });
    }
    if (a === 'mode-1v1' || a === 'mode-2v2') return this.net?.send({ t: 'config', mode: a.slice(5) });
    if (a === 'bots') return this.net?.send({ t: 'config', bots: !this.room?.bots });
    if (a === 'switch') return this.net?.send({ t: 'switch' });
    if (a === 'start') return this.net?.send({ t: 'start' });
    if (a === 'join') return this.#join($('join-code').value);
    if (a === 'copy') return this.#copyLink();
    if (a === 'retry') return this.retry?.();
    if (a === 'cancel') return this.exit();
  }

  #join(code) {
    code = code.toUpperCase().trim();
    if (!CODE_RE.test(code)) return this.#status('lobby-status', 'El código tiene 4 letras');
    this.#status('lobby-status', 'Entrando en la sala…');
    this.net?.send({ t: 'join', code, name: this.name.trim() });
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
    if (joinCode) {
      this.#step('lobby');
      $('join-code').value = joinCode;
      this.#join(joinCode);
    } else {
      this.#step('lobby');
      this.#status('lobby-status', '');
    }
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
    net.on('error', (m) => {
      this.#status('lobby-status', m.msg);
      if (this.room) this.#status('waiting-status', m.msg);
    });
    net.on('start', (m) => {
      this.inMatch = true;
      this.seat = m.you;
      this.onStart(m.you, net, m);
    });
    net.on('left', (m) => {
      this.inMatch = false;
      this.room = null;
      this.retry = () => this.#step('lobby');
      this.#message('Partida terminada', m.msg ?? 'Tu rival ha abandonado la partida.', true, 'Otra sala');
    });
    net.on('close', () => {
      if (this.net !== net) return;
      this.inMatch = false;
      this.room = null;
      this.retry = () => this.open();
      this.#message('Conexión perdida', 'Se ha cortado la conexión con el servidor.', true);
    });
  }

  // Sala: código, modo, quién está en cada equipo, bots y botón de empezar (solo el anfitrión).
  #renderRoom(m) {
    this.room = m;
    this.code = m.code;
    this.seat = m.you;
    if (m.playing) return;
    $('room-code').textContent = m.code;
    $('room-title').textContent = m.host ? 'Sala creada' : 'Estás en la sala';
    for (const b of this.screen.querySelectorAll('[data-online^="mode-"]')) {
      b.classList.toggle('selected', b.dataset.online === `mode-${m.mode}`);
      b.disabled = !m.host;
    }
    const botsBtn = this.screen.querySelector('[data-online="bots"]');
    botsBtn.hidden = m.mode !== '2v2';
    botsBtn.disabled = !m.host;
    botsBtn.classList.toggle('selected', m.bots);
    botsBtn.textContent = m.bots ? 'Completar con bots: Sí' : 'Completar con bots: No';
    for (const team of ['p', 'a']) {
      const list = $(`team-${team}`);
      list.textContent = '';
      for (const seat of [`${team}0`, `${team}1`]) {
        if (!(seat in m.seats)) continue;
        const li = document.createElement('li');
        const name = m.seats[seat];
        li.textContent = name ? `${name}${seat === m.you ? ' (tú)' : ''}` : m.bots ? 'Bot' : 'Libre';
        li.className = name ? (seat === m.you ? 'you' : '') : 'empty';
        list.appendChild(li);
      }
    }
    this.screen.querySelector('[data-online="switch"]').hidden = m.mode !== '2v2';
    const start = this.screen.querySelector('[data-online="start"]');
    start.hidden = !m.host;
    start.disabled = !m.canStart;
    $('room-host-wait').hidden = m.host;
    if (m.you && m.seats[m.you]) for (const n of this.nameInputs) n.placeholder = m.seats[m.you];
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
    this.net?.close();
    this.net = null;
    this.seat = null;
    this.code = null;
    this.room = null;
    this.inMatch = false;
  }

  exit() {
    this.close();
    this.onExit();
  }
}
