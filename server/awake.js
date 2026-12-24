// Render duerme los servidores gratis tras 15 minutos sin visitas, y despertar tarda hasta un minuto. Para que nadie
// espere, el servidor se visita a sí mismo, con margen para que fallen dos visitas seguidas. De madrugada se deja
// dormir: el plan gratis da 750 horas al mes. Por la mañana lo despierta .github/workflows/despertar.yml.
const VISIT_EVERY = 5 * 60 * 1000;
const TIMEOUT = 30 * 1000;
const NIGHT = { FROM: 3, TO: 7 };
const clock = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Madrid' });

// Visitas desde que arrancó. Salen en /estado, para ver si funciona.
export const visits = { ok: 0, failed: 0 };

export function isNight(date = new Date()) {
  const hour = Number(clock.format(date));
  return hour >= NIGHT.FROM && hour < NIGHT.TO;
}

async function visit(url) {
  try {
    const res = await fetch(new URL('/health', url), { signal: AbortSignal.timeout(TIMEOUT) });
    await res.arrayBuffer();
    if (!res.ok) throw new Error(`responde ${res.status}`);
    visits.ok++;
  } catch (e) {
    visits.failed++;
    console.warn('El servidor no ha podido visitarse:', e.message);
  }
}

// url: la dirección pública, que Render pone en RENDER_EXTERNAL_URL. Fuera de Render no hace nada.
export function keepAwake(url, { every = VISIT_EVERY, sleeping = isNight } = {}) {
  if (!url) return null;
  return setInterval(() => {
    if (!sleeping()) visit(url);
  }, every);
}
