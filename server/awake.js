// Render duerme los servidores gratis tras 15 minutos sin visitas, y despertar tarda hasta un minuto. Para que nadie
// espere, el servidor se visita a sí mismo, con margen para que fallen dos visitas seguidas.
// Las 750 horas gratis al mes son para todos los servicios de la cuenta, y despierto siempre gasta 744: con otro
// servicio gratis en la misma cuenta, este tendría que dormir de madrugada (así era en d88ef99).
const VISIT_EVERY = 5 * 60 * 1000;
const TIMEOUT = 30 * 1000;

// Visitas desde que arrancó. Salen en /estado, para ver si funciona.
export const visits = { ok: 0, failed: 0 };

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
export function keepAwake(url, every = VISIT_EVERY) {
  return url ? setInterval(visit, every, url) : null;
}
