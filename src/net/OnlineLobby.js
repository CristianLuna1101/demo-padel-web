import { NetClient, resolveServerUrl } from './NetClient.js';

// Pantallas del modo online: carga mientras despierta el servidor, crear o unirse a una sala y avisos.
const TIPS = [
  'El servidor gratuito se duerme tras 15 minutos sin partidas: la primera conexión tarda más.',
  'Mantén el clic para cargar potencia y suéltalo justo cuando llegue la bola.',
  'Clic derecho: globo · Shift + clic: dejada · Q + clic: contrapared.',
  'Con la bola alta: carga corta para bandeja, larga para remate.',
  'Cuando la bola sale por la puerta puedes salir a por ella.',
  'Pásale a tu rival el enlace de la sala y entrará directo.',
];
const TIP_EVERY = 5;
const SLOW_AFTER = 3;
// Estimación de la barra: un arranque en frío de Render suele tardar entre 30 s y 1 min.
const FILL_TAU = 22;
const FILL_MAX = 0.95;
const CODE_RE = /^[A-Z]{4}$/;

const $ = (id) => document.getElementById(id);

export class OnlineLobby {
  constructor({ onShow, onStart, onExit, getGolden }) {
    this.onShow = onShow;
    this.onStart = onStart;
    this.onExit = onExit;
    this.getGolden = getGolden;
    this.net = null;
    this.side = null;
    this.code = null;
    this.retry = null;
    this.inMatch = false;
    this.screen = $('online');
    for (const b of this.screen.querySelectorAll('[data-online]')) b.addEventListener('click', () => this.#action(b.dataset.online));
    const input = $('join-code');
    input.addEventListener('input', () => (input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4)));
    input.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.#join(input.value);
    });
  }

  #step(name) {
    for (const s of this.screen.querySelectorAll('[data-step]')) s.hidden = s.dataset.step !== name;
    this.onShow();
    if (name === 'lobby') setTimeout(() => $('join-code').focus(), 0);
  }

  #action(a) {
    if (a === 'create') return this.net?.send({ t: 'create', golden: this.getGolden() });
    if (a === 'join') return this.#join($('join-code').value);
    if (a === 'copy') return this.#copyLink();
    if (a === 'retry') return this.retry?.();
    if (a === 'cancel') return this.exit();
  }

  #join(code) {
    code = code.toUpperCase().trim();
    if (!CODE_RE.test(code)) return this.#status('lobby-status', 'El código tiene 4 letras');
    this.#status('lobby-status', 'Entrando en la sala…');
    this.net?.send({ t: 'join', code });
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
      this.#status('waiting-status', 'Enlace copiado. Esperando a tu rival…');
    } catch {
      this.#status('waiting-status', `Enlace: ${this.link}`);
    }
  }

  // Abre el modo online. Con joinCode (enlace ?sala=ABCD) entra directo en esa sala.
  async open(joinCode = null) {
    this.close();
    this.retry = () => this.open(joinCode);
    const net = new NetClient(resolveServerUrl());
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
      return this.#message(
        'No se pudo conectar',
        e.message === 'timeout'
          ? 'El servidor no ha respondido en 2 minutos. Puede que esté caído o que tu red bloquee la conexión.'
          : 'No se ha podido abrir la conexión con el servidor. Revisa tu conexión a internet.',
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

  #wakeProgress(t) {
    const fill = FILL_MAX * (1 - Math.exp(-t / FILL_TAU));
    $('wake-fill').style.width = `${(fill * 100).toFixed(1)}%`;
    $('wake-time').textContent = `${Math.floor(t)} s`;
    $('wake-title').textContent =
      t < SLOW_AFTER ? 'Conectando con el servidor…' : 'El servidor estaba dormido y se está despertando. Suele tardar menos de un minuto.';
    $('wake-tip').textContent = TIPS[Math.floor(t / TIP_EVERY) % TIPS.length];
  }

  #bind(net) {
    net.on('room', (m) => {
      this.code = m.code;
      this.side = m.side;
      $('room-code').textContent = m.code;
      this.#status('waiting-status', 'Esperando a tu rival…');
      this.#step('waiting');
    });
    net.on('joined', (m) => {
      this.code = m.code;
      this.side = m.side;
    });
    net.on('error', (m) => this.#status('lobby-status', m.msg));
    net.on('start', (m) => {
      this.inMatch = true;
      this.onStart(this.side, net, m);
    });
    net.on('left', () => {
      this.inMatch = false;
      this.retry = () => this.#step('lobby');
      this.#message('Tu rival se ha ido', 'Tu rival ha abandonado la partida.', true, 'Otra sala');
    });
    net.on('close', () => {
      if (this.net !== net) return;
      this.inMatch = false;
      this.retry = () => this.open();
      this.#message('Conexión perdida', 'Se ha cortado la conexión con el servidor.', true);
    });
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
    this.side = null;
    this.code = null;
    this.inMatch = false;
  }

  exit() {
    this.close();
    this.onExit();
  }
}
