import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { keepAwake, visits as count } from '../server/awake.js';

// Espera a que pase algo, vaya lo rápido que vaya el ordenador.
async function until(done, seconds = 10) {
  for (const end = Date.now() + seconds * 1000; !done() && Date.now() < end;) await new Promise((r) => setTimeout(r, 10));
}

test('el servidor se visita a sí mismo, y sigue aunque alguna visita falle', async (t) => {
  const visits = [];
  const server = http.createServer((req, res) => {
    visits.push(req.url);
    res.end('{}');
  });
  const shut = () => {
    server.close();
    server.closeAllConnections();
  };
  await new Promise((r) => server.listen(0, r));
  const timer = keepAwake(`http://localhost:${server.address().port}`, 15);
  t.after(() => {
    clearInterval(timer);
    shut();
  });
  await until(() => count.ok >= 2);
  assert.ok(count.ok >= 2 && count.failed === 0, JSON.stringify(count));
  assert.ok(visits.every((u) => u === '/health'), visits.join());
  // Si la visita falla (reinicio, red), no pasa nada y sigue intentándolo.
  shut();
  await until(() => count.failed >= 2);
  assert.ok(count.failed >= 2, JSON.stringify(count));
});

test('fuera de Render no se visita', () => {
  assert.equal(keepAwake(undefined), null);
});
