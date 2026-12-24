import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { keepAwake, visits as count } from '../server/awake.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('el servidor se visita a sí mismo, y sigue aunque alguna visita falle', async () => {
  const visits = [];
  const server = http.createServer((req, res) => {
    visits.push(req.url);
    res.end('{}');
  });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const timer = keepAwake(url, 15);
  await sleep(120);
  assert.ok(visits.length >= 2 && visits.every((u) => u === '/health'), visits.join());
  assert.ok(count.ok >= 2 && count.failed === 0, JSON.stringify(count));
  // Si la visita falla (reinicio, red), no pasa nada y sigue intentándolo.
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await sleep(60);
  clearInterval(timer);
  assert.ok(count.failed >= 2, JSON.stringify(count));
});

test('fuera de Render no se visita', () => {
  assert.equal(keepAwake(undefined), null);
});
