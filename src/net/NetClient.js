// Conexión con el servidor online: despertar el servidor (Render gratis se duerme), WebSocket y ping.
// Dirección del servidor en Render. Si al crear el servicio te da otra, cámbiala aquí o abre el juego con ?server=https://...
export const ONLINE_SERVER = 'https://demo-padel-online.onrender.com';
const LOCAL_PORT = '3000';
const HEALTH_TIMEOUT = 8000;
const RETRY_DELAY = 1500;
export const WAKE_LIMIT = 150;
const PING_EVERY = 1000;

// Si el juego lo sirve el propio servidor (localhost:3000 o onrender.com) se usa ese; si no, ONLINE_SERVER.
export function resolveServerUrl() {
  const param = new URLSearchParams(location.search).get('server');
  if (param) return param.replace(/\/$/, '');
  const sameOrigin = location.protocol.startsWith('http') && (location.port === LOCAL_PORT || location.hostname.endsWith('.onrender.com'));
  return sameOrigin ? location.origin : ONLINE_SERVER;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class NetClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.ws = null;
    this.handlers = {};
    this.rtt = 0.1;
    this.rttSamples = 0;
    this.pingTimer = null;
    this.cancelled = false;
    this.connected = false;
  }

  on(type, fn) {
    this.handlers[type] = fn;
  }

  // Llama a /health hasta que responde. onProgress(segundos, intentos) para la pantalla de carga.
  async wake(onProgress) {
    const start = performance.now();
    let tries = 0;
    while (!this.cancelled) {
      const elapsed = (performance.now() - start) / 1000;
      if (elapsed > WAKE_LIMIT) throw new Error('timeout');
      onProgress?.(elapsed, tries);
      tries++;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT);
      try {
        const res = await fetch(`${this.baseUrl}/health`, { cache: 'no-store', signal: ctrl.signal });
        if (res.ok && (await res.json()).ok) return (performance.now() - start) / 1000;
      } catch {
        // Servidor dormido o arrancando: se reintenta.
      } finally {
        clearTimeout(t);
      }
      if (!this.cancelled) await sleep(RETRY_DELAY);
    }
    throw new Error('cancelled');
  }

  connect() {
    const url = `${this.baseUrl.replace(/^http/, 'ws')}/ws`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), PING_EVERY);
        this.send({ t: 'ping', c: performance.now() });
        resolve();
      };
      ws.onerror = () => reject(new Error('ws'));
      ws.onclose = () => {
        clearInterval(this.pingTimer);
        if (this.ws === ws && this.connected) this.handlers.close?.();
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.t === 'pong') this.#pong(msg);
        this.handlers[msg.t]?.(msg);
      };
    });
  }

  #pong(msg) {
    const sample = (performance.now() - msg.c) / 1000;
    this.rttSamples++;
    this.rtt = this.rttSamples === 1 ? sample : this.rtt + (sample - this.rtt) * 0.2;
  }

  get open() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg) {
    if (this.open) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.cancelled = true;
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' }));
      ws.close();
    }
  }
}
