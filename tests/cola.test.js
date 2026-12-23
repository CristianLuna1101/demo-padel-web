import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, checkQueue, find, searching, stopFinding } from '../server/Queue.js';
import { rooms } from '../server/Room.js';
import { isRude } from '../server/names.js';
import { FakeSocket, wait } from './ayuda.js';

// La cola para jugar con desconocidos, con conexiones simuladas y el reloj adelantado.
function search(...names) {
  return names.map((name) => {
    const ws = new FakeSocket();
    find(ws, name);
    return ws;
  });
}
const closeRooms = () => [...rooms.values()].forEach((r) => r.close());

test('dos que buscan juegan un partido corto en cuanto los dos dicen que sí', () => {
  const [ana] = search('Ana');
  assert.equal(ana.finding.waiting, 1);
  assert.equal(ana.found, undefined);
  const [beto] = search('Beto');
  assert.deepEqual([ana.found.name, beto.found.name, searching()], ['Beto', 'Ana', 0]);
  answer(ana, true);
  assert.equal(ana.start, undefined, 'falta Beto');
  answer(beto, true);
  assert.deepEqual([ana.start.you, beto.start.you].sort(), ['a0', 'p0']);
  assert.deepEqual([ana.lobby.format, ana.lobby.deuce, ana.lobby.quick], ['short', 'golden', true]);
  assert.equal(ana.member.room, beto.member.room);
  answer(ana, true);
  closeRooms();
});

test('si uno no quiere, no contesta o se va, el otro sigue el primero de la cola', () => {
  const [ana, beto] = search('Ana', 'Beto');
  answer(ana, true);
  answer(beto, false);
  assert.equal(ana.finding.again, true);
  assert.equal(searching(), 1);

  const [carla] = search('Carla');
  assert.equal(ana.found.name, 'Carla');
  answer(ana, true);
  wait(16);
  checkQueue();
  assert.match(carla.unfound.msg, /No has contestado/);
  assert.equal(searching(), 1);

  const [dani, eva] = search('Dani', 'Eva');
  assert.deepEqual([ana.found.name, searching()], ['Dani', 1]);
  stopFinding(dani);
  assert.equal(ana.found.name, 'Eva', 'pasa a la siguiente persona');
  wait(16);
  checkQueue();
  assert.ok(ana.unfound && eva.unfound);
  assert.equal(searching(), 0);
  assert.equal(rooms.size, 0);
});

test('buscar dos veces no te junta contigo, y se puede dejar de buscar', () => {
  const [ana] = search('Ana');
  find(ana, 'Ana');
  assert.deepEqual([searching(), ana.found], [1, undefined]);
  stopFinding(ana);
  stopFinding(ana);
  answer(ana, true);
  assert.equal(searching(), 0);
});

test('un nombre con insultos no se enseña a un desconocido', () => {
  const [ana, rude] = search('Ana', 'g1l1p0llas');
  assert.equal(ana.found.name, '');
  answer(ana, true);
  answer(rude, true);
  assert.match(Object.values(ana.start.seats).map((s) => s.name).join(), /Jugador 1/);
  closeRooms();
  for (const name of ['Computadora', 'Diputada', 'Conchi', 'Iñaki', 'Nazareno', 'Marcos 1', '']) assert.equal(isRude(name), false, name);
  for (const name of ['P u t a', 'PUTO', 'fuuuck', 'c4br0n', 'Coño']) assert.equal(isRude(name), true, name);
});
