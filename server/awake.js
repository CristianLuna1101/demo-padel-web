// Render duerme los servidores gratis tras 15 minutos sin visitas, y despertar tarda cerca de un minuto. Para que
// nadie espere, el servidor se visita a sí mismo. De madrugada se deja dormir: el plan gratis da 750 horas al mes.
// Por la mañana lo despierta .github/workflows/despertar.yml.
const VISIT_EVERY = 10 * 60 * 1000;
const NIGHT = { FROM: 3, TO: 7 };
const clock = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Madrid' });

export function isNight(date = new Date()) {
  const hour = Number(clock.format(date));
  return hour >= NIGHT.FROM && hour < NIGHT.TO;
}

// url: la dirección pública, que Render pone en RENDER_EXTERNAL_URL. Fuera de Render no hace nada.
export function keepAwake(url, { every = VISIT_EVERY, sleeping = isNight } = {}) {
  if (!url) return null;
  return setInterval(() => {
    if (!sleeping()) fetch(new URL('/health', url)).catch(() => {});
  }, every);
}
