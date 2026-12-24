import { resolveServerUrls } from './NetClient.js';

// En el menú, el botón de jugar online dice si hay alguien buscando rival. De paso despierta el servidor.
const ASK_EVERY = 25000;
const LOOK_EVERY = 2000;
const TIMEOUT = 30000;
// Con dos fallos seguidos (por ejemplo, por un bloqueador) se deja de preguntar.
const MAX_FAILS = 2;

// button: texto pequeño del botón. visible(): si se ve el menú. searching(): si ya se está buscando rival.
export function watchOnline(button, { visible, searching }) {
  const usual = button.textContent;
  const [url] = resolveServerUrls();
  let people = 0;
  let fails = 0;
  let askedAt = -Infinity;

  function show() {
    const live = !searching() && people > 0;
    const idle = navigator.onLine ? usual : 'Ahora no hay conexión';
    button.textContent = searching() ? 'Buscando rival…' : !live ? idle : people === 1 ? '1 persona busca rival' : `${people} personas buscan rival`;
    button.classList.toggle('live', live || searching());
  }

  async function ask() {
    askedAt = performance.now();
    try {
      const res = await fetch(`${url}/estado`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
      people = Math.max(0, Math.floor((await res.json()).searching) || 0);
      fails = 0;
    } catch {
      people = 0;
      fails++;
    }
    show();
  }

  const timer = setInterval(() => {
    if (!visible() || document.hidden) return;
    show();
    if (!navigator.onLine) return;
    if (fails >= MAX_FAILS) clearInterval(timer);
    else if (performance.now() - askedAt > ASK_EVERY) ask();
  }, LOOK_EVERY);
}
