// Buscar rival: un partido corto contra quien esté esperando (server/Queue.js). Se puede esperar en su pantalla o
// jugando contra la IA: el aviso de arriba dice que se sigue buscando y, cuando aparece alguien, se pregunta.
const RETRIES = 20;
const RETRY_EVERY = 1500;
const TITLE = document.title;

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class RivalSearch {
  // watching(): si se está viendo la pantalla de búsqueda. onFound(): ha aparecido alguien mientras se hacía otra cosa.
  // onStop(msg): la búsqueda ha terminado sin que lo pida quien juega.
  constructor({ watching, onFound, onNotice, onStop }) {
    Object.assign(this, { watching, onFound, onNotice, onStop });
    this.net = null;
    this.offer = null;
    this.startedAt = 0;
    this.timer = null;
    $('found-yes').addEventListener('click', () => this.#answer(true));
    $('found-no').addEventListener('click', () => this.#answer(false));
    $('searching').addEventListener('click', () => this.stop());
  }

  get active() {
    return !!this.net;
  }

  // me: { name, look }, lo que verá el rival.
  start(net, me) {
    this.net = net;
    this.me = me;
    this.startedAt = performance.now();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.#tick(), 500);
    net.on('finding', (m) => this.#finding(m));
    net.on('found', (m) => this.#found(m));
    net.on('unfound', (m) => this.#ended(m.msg));
    net.send({ t: 'find', ...me });
    this.#say('Ahora mismo no hay nadie más esperando. En cuanto entre alguien, te avisamos.');
    this.#tick();
  }

  // Deja de buscar porque quien juega quiere, o porque ya empieza el partido.
  stop() {
    this.net?.send({ t: 'unfind' });
    this.#reset();
  }

  #reset() {
    clearInterval(this.timer);
    this.net = null;
    this.offer = null;
    $('found').hidden = true;
    document.title = TITLE;
    this.refresh();
  }

  #ended(msg) {
    this.#reset();
    this.onStop(msg);
  }

  #say(text) {
    $('find-text').textContent = text;
    $('find-ai').disabled = !!this.offer;
  }

  #finding(m) {
    if (!m.again) return;
    this.offer = null;
    $('found').hidden = true;
    document.title = TITLE;
    const text = 'Tu rival no ha contestado. Seguimos buscando.';
    this.#say(text);
    if (!this.watching()) this.onNotice(text);
    this.#tick();
  }

  #found(m) {
    this.offer = { name: m.name || 'Alguien', until: performance.now() + m.left * 1000, yes: false };
    // Quien está mirando la pantalla de búsqueda ya ha dicho que quiere jugar.
    if (this.watching() && !document.hidden) return this.#answer(true);
    $('found-text').textContent = `${this.offer.name} quiere jugar contra ti.`;
    $('found-buttons').hidden = false;
    $('found').hidden = false;
    document.title = '¡Rival encontrado! · Pádel 3D';
    navigator.vibrate?.([120, 80, 120]);
    this.onFound();
    this.#tick();
  }

  #answer(yes) {
    if (!this.offer) return;
    this.net.send({ t: 'answer', yes });
    if (!yes) return this.#reset();
    this.offer.yes = true;
    this.#say(`¡Rival encontrado! Preparando el partido contra ${this.offer.name}…`);
    $('found-text').textContent = `Esperando a ${this.offer.name}…`;
    $('found-buttons').hidden = true;
    $('found-left').textContent = '';
  }

  // Se ha cortado la conexión: se intenta volver a la cola sin molestar.
  async reconnect() {
    const { net } = this;
    this.offer = null;
    $('found').hidden = true;
    for (let i = 0; i < RETRIES && this.net === net; i++) {
      if (i) await sleep(RETRY_EVERY);
      try {
        await net.connect();
        return net.send({ t: 'find', ...this.me });
      } catch {
        // Sin conexión todavía.
      }
    }
    if (this.net === net) this.#ended('Se ha cortado la conexión y hemos dejado de buscar.');
  }

  #tick() {
    const s = Math.floor((performance.now() - this.startedAt) / 1000);
    this.clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('find-time').textContent = this.clock;
    if (this.offer && !this.offer.yes) $('found-left').textContent = `Tienes ${Math.max(0, Math.ceil((this.offer.until - performance.now()) / 1000))} s para contestar`;
    this.refresh();
  }

  // El aviso de que se sigue buscando sale en cualquier pantalla menos en la de búsqueda.
  refresh() {
    const pill = $('searching');
    pill.hidden = !this.active || this.watching();
    pill.textContent = `Buscando rival… ${this.clock}  ✕`;
  }
}
