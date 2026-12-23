import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchScore, FORMATS, DEUCE_RULES, validDeuce, validFormat } from '../src/game/Scoring.js';
import { repeatableRandom } from './ayuda.js';

// r: punto para Rojo ('player'); a: punto para Azul ('ai').
const points = (score, list) => [...list].map((p) => score.pointWon(p === 'r' ? 'player' : 'ai')).at(-1);
const games = (score, list) => [...list].map((g) => points(score, g.repeat(4))).at(-1);
const label = (score) => `${score.pointLabel('player')}-${score.pointLabel('ai')}`;

test('un juego: 15, 30, 40 y juego, y cambia el saque', () => {
  const s = new MatchScore();
  const seen = ['r', 'r', 'a', 'r'].map((p) => (points(s, p), label(s)));
  assert.deepEqual(seen, ['15-0', '30-0', '30-15', '40-15']);
  assert.equal(points(s, 'r').type, 'game');
  assert.deepEqual(s.games, { player: 1, ai: 0 });
  assert.equal(s.server, 'ai');
});

test('punto de oro: con 40-40, el siguiente punto gana el juego', () => {
  const s = new MatchScore({ deuce: 'golden' });
  points(s, 'rrraaa');
  assert.ok(s.isDecisive);
  const last = points(s, 'a');
  assert.deepEqual([last.type, last.decisive, s.games.ai], ['game', true, 1]);
});

test('con ventaja hay que ganar dos puntos seguidos', () => {
  const s = new MatchScore({ deuce: 'advantage' });
  points(s, 'rrraaa' + 'ra'.repeat(10) + 'r');
  assert.equal(label(s), 'AD-40');
  assert.equal(s.isDecisive, false);
  assert.equal(points(s, 'r').type, 'game');
});

test('Star Point: dos ventajas y, si vuelven a igualar, un punto decide', () => {
  const s = new MatchScore({ deuce: 'star' });
  points(s, 'rrraaa' + 'ra');
  assert.equal(s.isDecisive, false);
  points(s, 'ar');
  assert.ok(s.isDecisive);
  assert.equal(points(s, 'a').decisive, true);
  assert.deepEqual(s.games, { player: 0, ai: 1 });
});

test('duración: corto a 4 juegos, un set a 6 y al mejor de 3', () => {
  const short = new MatchScore({ format: 'short' });
  assert.equal(games(short, 'rrrr').type, 'match');
  const set = new MatchScore({ format: 'set' });
  assert.equal(games(set, 'rrrrr').type, 'game');
  assert.equal(games(set, 'r').type, 'match');
  const best3 = new MatchScore({ format: 'best3' });
  assert.equal(games(best3, 'rrrrrr').type, 'set');
  assert.equal(games(best3, 'aaaaaa').type, 'set');
  assert.equal(games(best3, 'rrrrrr').type, 'match');
  assert.equal(best3.setsText(), '6-0  0-6  6-0');
});

test('tie-break: en 4-4 el corto y en 6-6 los demás, a 7 con dos de diferencia', () => {
  for (const [format, each] of [['short', 4], ['set', 6]]) {
    const s = new MatchScore({ format });
    games(s, 'ra'.repeat(each));
    assert.ok(s.tiebreak, format);
    points(s, 'ra'.repeat(6) + 'r');
    assert.equal(s.winner, null);
    assert.equal(points(s, 'r').type, 'match');
    assert.equal(s.setsText(), `${each + 1}-${each}(6)`);
  }
});

test('en el tie-break se saca un punto y luego dos cada uno, y se cambia de lado cada 6', () => {
  const s = new MatchScore({ format: 'set' });
  games(s, 'ra'.repeat(6));
  const servers = [];
  const changes = [];
  for (let i = 0; i < 12; i++) {
    servers.push(s.server);
    if (points(s, i % 2 ? 'a' : 'r').changeEnds) changes.push(i + 1);
  }
  const [first, second] = servers;
  assert.notEqual(first, second);
  assert.deepEqual(servers, [first, second, second, first, first, second, second, first, first, second, second, first]);
  assert.deepEqual(changes, [6, 12]);
});

test('miles de puntos al azar dan lo mismo que un marcador escrito aparte', () => {
  repeatableRandom(7);
  for (const deuce of Object.keys(DEUCE_RULES)) {
    for (const format of Object.keys(FORMATS)) {
      for (let k = 0; k < 40; k++) {
        const s = new MatchScore({ deuce, format, firstServer: k % 2 ? 'player' : 'ai' });
        const need = FORMATS[format].setGames;
        const cap = { golden: 3, star: 5, advantage: Infinity }[deuce];
        const mine = { p: [0, 0], g: [0, 0], s: [0, 0], tie: false };
        while (!s.winner) {
          const w = Math.random() < 0.5 ? 0 : 1;
          s.pointWon(w ? 'ai' : 'player');
          mine.p[w]++;
          const high = Math.max(...mine.p);
          const low = Math.min(...mine.p);
          const over = mine.tie ? high >= 7 && high - low >= 2 : high >= 4 && (high - low >= 2 || (low === cap && high > low));
          if (over) {
            mine.g[w]++;
            mine.p = [0, 0];
            if (mine.tie || (mine.g[w] >= need && mine.g[w] - mine.g[1 - w] >= 2)) {
              mine.s[w]++;
              mine.g = [0, 0];
              mine.tie = false;
            } else mine.tie = mine.g[0] === need && mine.g[1] === need;
          }
          assert.deepEqual([s.points.player, s.points.ai, s.games.player, s.games.ai, s.setsWon.player, s.setsWon.ai, s.tiebreak], [...mine.p, ...mine.g, ...mine.s, mine.tie], `${deuce} ${format}`);
        }
        assert.equal(Math.max(...mine.s), FORMATS[format].setsToWin);
      }
    }
  }
});

test('reglas y duraciones desconocidas usan la de siempre', () => {
  for (const bad of [undefined, null, '', 'otra', 'constructor', {}, 3]) {
    assert.equal(validDeuce(bad), 'golden');
    assert.equal(validFormat(bad), 'best3');
  }
  assert.equal(validFormat('x', 'short'), 'short');
});
