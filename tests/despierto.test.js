import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isNight, keepAwake, visits as count } from '../server/awake.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('de madrugada es de 3 a 7 en España, en invierno y en verano', () => {
  const night = (utc) => isNight(new Date(utc));
  assert.deepEqual(['2026-12-23T01:59Z', '2026-12-23T02:00Z', '2026-12-23T05:59Z', '2026-12-23T06:00Z'].map(night), [false, true, true, false]);
  assert.deepEqual(['2026-07-01T00:59Z', '2026-07-01T01:00Z', '2026-07-01T04:59Z', '2026-07-01T05:00Z'].map(night), [false, true, true, false]);
  assert.equal(night('2026-12-23T23:30Z'), false, 'a medianoche está despierto');
});

test('el servidor se visita a sí mismo, menos de madrugada', async () => {
  const visits = [];
  const server = http.createServer((req, res) => {
    visits.push(req.url);
    res.end('{}');
  });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  let night = false;
  const timer = keepAwake(url, { every: 15, sleeping: () => night });
  await sleep(120);
  assert.ok(visits.length >= 2 && visits.every((u) => u === '/health'), visits.join());
  assert.ok(count.ok >= 2 && count.failed === 0, JSON.stringify(count));
  night = true;
  await sleep(40);
  const before = visits.length;
  await sleep(80);
  assert.equal(visits.length, before);
  // Si la visita falla (reinicio, red), no pasa nada y sigue intentándolo.
  night = false;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await sleep(60);
  clearInterval(timer);
  assert.ok(count.failed >= 2, JSON.stringify(count));
});

test('fuera de Render no se visita', () => {
  assert.equal(keepAwake(undefined), null);
});
