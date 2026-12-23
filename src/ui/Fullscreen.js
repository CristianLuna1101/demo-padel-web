// Pantalla completa. Safari de iPhone no la tiene para páginas: ahí el botón explica cómo añadir el juego
// a la pantalla de inicio, que lo abre sin barras (ver assets/app.webmanifest).
const IOS_TIP_KEY = 'padel.avisoIphone';
const docEl = document.documentElement;
const button = document.getElementById('fullscreen-btn');
const iosTip = document.getElementById('ios-tip');
const current = () => document.fullscreenElement || document.webkitFullscreenElement;

// Solo funciona desde un toque o un clic. En móvil, además, gira a horizontal si el navegador deja.
export function enterFullscreen() {
  if (current() || !docEl.requestFullscreen) return;
  docEl.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('landscape'))
    .catch(() => {});
}

export function toggleFullscreen() {
  if (current()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  else if (docEl.requestFullscreen) enterFullscreen();
  else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
  else iosTip.hidden = false;
}

export function closeIosTip() {
  iosTip.hidden = true;
  try { localStorage.setItem(IOS_TIP_KEY, '1'); } catch {}
}

const standalone = navigator.standalone || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
if (standalone) button.hidden = true;
// En iPhone el aviso sale solo la primera vez; luego, al tocar el icono de pantalla completa.
let iosTipSeen = false;
try { iosTipSeen = !!localStorage.getItem(IOS_TIP_KEY); } catch {}
if (!standalone && !docEl.requestFullscreen && !docEl.webkitRequestFullscreen && !iosTipSeen) iosTip.hidden = false;
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => {
    const on = !!current();
    const label = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    button.classList.toggle('on', on);
    button.title = label;
    button.setAttribute('aria-label', label);
  });
}
