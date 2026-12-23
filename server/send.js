// Retardo artificial (ms, cada sentido) para probar cómo se juega con mala conexión.
export const LAG_MS = Number(process.env.LAG_MS) || 0;

export function send(ws, msg) {
  if (!ws || ws.readyState !== ws.OPEN) return;
  const data = JSON.stringify(msg);
  if (LAG_MS) setTimeout(() => ws.readyState === ws.OPEN && ws.send(data), LAG_MS);
  else ws.send(data);
}
