// Conexión con el servidor online: despertar el servidor (Render gratis se duerme), WebSocket y ping.
// Dirección del servidor en Render. Si al crear el servicio te da otra, cámbiala aquí o abre el juego con ?server=https://...
export const ONLINE_SERVER = 'https://demo-padel-online.onrender.com';
const LOCAL_PORT = '3000';
const HEALTH_TIMEOUT = 8000;
const RETRY_DELAY = 1500;
export const WAKE_LIMIT = 150;
const PING_EVERY = 1000;
const CONNECT_TIMEOUT = 8000;
// Sin noticias del servidor en este tiempo (contesta a un ping por segundo) la conexión se da por perdida.
const SILENCE_LIMIT = 6000;
// Un bloqueador corta las peticiones al momento (y el WebSocket tampoco abre): entonces se abre el juego
// desde el propio servidor. Si en realidad era Render arrancando, allí también acaba cargando.
const BLOCKED_FAST_MS = 300;
const BLOCKED_STREAK = 2;

// El juego servido por el propio servidor de Render (misma web: los bloqueadores no lo cortan).
export function blockedFallbackUrl() {
  if (new URLSearchParams(location.search).get('server') || location.origin === ONLINE_SERVER) return null;
  return ONLINE_SERVER;
}

// Servidores a probar en orden. Si el juego se abre en localhost:3000 o en onrender.com puede que lo sirva
// el propio servidor; si ahí no responde (otro servidor web en ese puerto) se usa ONLINE_SERVER.
export function resolveServerUrls() {
  const param = new URLSearchParams(location.search).get('server');
  if (param) return [param.replace(/\/$/, '')];
  const sameOrigin = location.protocol.startsWith('http') && (location.port === LOCAL_PORT || location.hostname.endsWith('.onrender.com'));
  return sameOrigin && location.origin !== ONLINE_SERVER ? [location.origin, ONLINE_SERVER] : [ONLINE_SERVER];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wsUrl = (base) => `${base.replace(/^http/, 'ws')}/ws`;

function probeSocket(base) {
  return new Promise((resolve) => {
    let ws;
    let timer = null;
    const done = (ok) => {
      clearTimeout(timer);
      if (ws) ws.onopen = ws.onerror = ws.onclose = null;
      try { ws?.close(); } catch {}
      resolve(ok);
    };
    timer = setTimeout(() => done(false), HEALTH_TIMEOUT);
    try {
      ws = new WebSocket(wsUrl(base));
    } catch {
      return done(false);
    }
    ws.onopen = () => done(true);
    ws.onerror = ws.onclose = () => done(false);
  });
}

export class NetClient {
  constructor(urls) {
    this.urls = urls;
    this.baseUrl = urls[0];
    this.ws = null;
    this.handlers = {};
    this.rtt = 0.1;
    this.rttSamples = 0;
    this.pingTimer = null;
    this.pingAt = 0;
    this.heardAt = 0;
    this.cancelled = false;
    this.connected = false;
  }

  on(type, fn) {
    this.handlers[type] = fn;
  }

  // Pregunta a cada servidor posible, por turnos, hasta que uno responde. Si algo del navegador
  // (p. ej. una extensión) bloquea la petición web, se prueba directamente con el WebSocket.
  async wake(onProgress) {
    const start = performance.now();
    let tries = 0;
    let blocked = 0;
    while (!this.cancelled) {
      const elapsed = (performance.now() - start) / 1000;
      if (elapsed > WAKE_LIMIT) throw new Error('timeout');
      onProgress?.(elapsed, tries);
      const url = this.urls[tries % this.urls.length];
      tries++;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT);
      try {
        const t0 = performance.now();
        const res = await fetch(`${url}/estado`, { cache: 'no-store', signal: ctrl.signal }).catch((e) => {
          if (url === ONLINE_SERVER && performance.now() - t0 < BLOCKED_FAST_MS && navigator.onLine !== false) e.fast = true;
          throw e;
        });
        if (res.ok && (await res.json()).ok) {
          this.baseUrl = url;
          return (performance.now() - start) / 1000;
        }
        throw new Error('estado');
      } catch (e) {
        // Servidor arrancando, sin respuesta o petición bloqueada: se prueba el WebSocket y se reintenta.
        clearTimeout(t);
        const t1 = performance.now();
        if (!this.cancelled && (await probeSocket(url))) {
          this.baseUrl = url;
          return (performance.now() - start) / 1000;
        }
        blocked = e.fast ? blocked + 1 : 0;
        if (blocked >= BLOCKED_STREAK && blockedFallbackUrl()) throw new Error('blocked');
      } finally {
        clearTimeout(t);
      }
      if (!this.cancelled && tries % this.urls.length === 0) await sleep(RETRY_DELAY);
    }
    throw new Error('cancelled');
  }

  // Se puede llamar otra vez después de perder la conexión: los manejadores de on() siguen valiendo.
  connect() {
    return new Promise((resolve, reject) => {
      if (this.cancelled) return reject(new Error('cancelled'));
      const ws = new WebSocket(wsUrl(this.baseUrl));
      this.ws = ws;
      const fail = () => {
        clearTimeout(timeout);
        reject(new Error('ws'));
        this.#lost(ws);
      };
      const timeout = setTimeout(fail, CONNECT_TIMEOUT);
      ws.onopen = () => {
        clearTimeout(timeout);
        this.connected = true;
        this.rttSamples = 0;
        this.pingAt = this.heardAt = performance.now();
        this.pingTimer = setInterval(() => this.#ping(ws), PING_EVERY);
        this.send({ t: 'ping', c: performance.now() });
        resolve();
      };
      ws.onerror = ws.onclose = fail;
      ws.onmessage = (e) => {
        if (this.ws !== ws) return;
        this.heardAt = performance.now();
        const msg = JSON.parse(e.data);
        if (msg.t === 'pong') this.#pong(msg);
        this.handlers[msg.t]?.(msg);
      };
    });
  }

  // Si la página ha estado dormida (móvil bloqueado) el servidor vuelve a tener el margen entero para contestar.
  #ping(ws) {
    const now = performance.now();
    if (now - this.pingAt > SILENCE_LIMIT / 2) this.heardAt = now;
    this.pingAt = now;
    if (now - this.heardAt > SILENCE_LIMIT) return this.#lost(ws);
    this.send({ t: 'ping', c: now });
  }

  // No se espera a que el navegador cierre la conexión: sin cobertura puede tardar minutos.
  #lost(ws) {
    if (this.ws !== ws) return;
    clearInterval(this.pingTimer);
    this.ws = null;
    ws.close();
    const wasConnected = this.connected;
    this.connected = false;
    if (wasConnected) this.handlers.close?.();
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
