import { Room } from './Room.js';
import { cleanName, isRude } from './names.js';
import { send } from './send.js';

// Buscar rival: 1 contra 1 a un partido corto contra quien esté esperando. Cada persona espera con su conexión abierta
// y, mientras tanto, puede jugar contra la IA. Al juntar a dos se les pregunta a los dos, por si alguien ya no está.
const ANSWER_MS = Number(process.env.ANSWER_MS) || 15000;
const RULES = { format: 'short', deuce: 'golden', level: 'medium', quick: true };

const queue = [];
const offers = new Set();

export const searching = () => queue.length;

const status = (extra) => ({ t: 'finding', waiting: queue.length, ...extra });
// again: a quién se le ha escapado el rival que ya tenía.
const tellAll = (again) => queue.forEach((s) => send(s.ws, status(s === again ? { again: true } : null)));

export function find(ws, name, look) {
  if (ws.search) return send(ws, status());
  const clean = cleanName(name);
  ws.search = { ws, look, name: isRude(clean) ? '' : clean, offer: null, yes: false };
  queue.push(ws.search);
  pair();
  tellAll();
}

function pair() {
  while (queue.length > 1) {
    const offer = { pair: queue.splice(0, 2), until: Date.now() + ANSWER_MS };
    offers.add(offer);
    for (const s of offer.pair) {
      Object.assign(s, { offer, yes: false });
      send(s.ws, { t: 'found', name: offer.pair.find((o) => o !== s).name, left: ANSWER_MS / 1000 });
    }
  }
}

export function answer(ws, yes) {
  const { search } = ws;
  if (!search?.offer) return;
  if (!yes) return stopFinding(ws);
  search.yes = true;
  const { offer } = search;
  if (!offer.pair.every((s) => s.yes)) return;
  offers.delete(offer);
  for (const s of offer.pair) s.ws.search = null;
  const [first, second] = Math.random() < 0.5 ? offer.pair : [...offer.pair].reverse();
  const room = new Room(first.ws, { ...RULES, name: first.name, look: first.look });
  room.join(second.ws, second.name, second.look);
  room.start();
}

// Deja de buscar: lo cancela, no contesta o se le corta la conexión. Quien estaba con él vuelve al principio de la cola.
export function stopFinding(ws, msg) {
  const { search } = ws;
  if (!search) return;
  ws.search = null;
  if (msg) send(ws, { t: 'unfound', msg });
  const { offer } = search;
  if (!offer) {
    queue.splice(queue.indexOf(search), 1);
    return tellAll();
  }
  offers.delete(offer);
  const other = offer.pair.find((s) => s !== search);
  if (other.ws.search !== other) return;
  Object.assign(other, { offer: null, yes: false });
  queue.unshift(other);
  pair();
  tellAll(other);
}

// Cada segundo: a quién se le ha acabado el tiempo para contestar.
export function checkQueue() {
  const now = Date.now();
  for (const { pair: two, until } of offers) {
    if (now < until) continue;
    for (const s of two.filter((x) => !x.yes)) stopFinding(s.ws, 'No has contestado a tiempo, así que hemos dejado de buscar.');
  }
}
