// Datos del partido en la pantalla final: los tuyos a la izquierda y los del rival a la derecha.
const ROWS = [
  ['Puntos ganados', (s, t) => s.points[t]],
  ['Golpes ganadores', (s, t) => s.winners[t]],
  ['Saques directos', (s, t) => s.aces[t]],
  ['Errores', (s, t) => s.errors[t]],
  ['Dobles faltas', (s, t) => s.doubles[t]],
  ['Golpe más rápido', (s, t) => `${Math.round(s.speed[t] * 3.6)} km/h`],
];

function row(cells, tag = 'td') {
  const tr = document.createElement('tr');
  for (const text of cells) {
    const el = document.createElement(tag);
    el.textContent = text;
    tr.appendChild(el);
  }
  return tr;
}

function duration(seconds) {
  const total = Math.round(seconds);
  const min = Math.floor(total / 60);
  return min ? `${min} min ${total % 60} s` : `${total} s`;
}

// box: elemento con una tabla y un pie. stats: ver MatchStats. names: { player, ai }.
export function renderSummary(box, stats, names) {
  box.hidden = !stats;
  if (!stats) return;
  const table = box.querySelector('table');
  table.replaceChildren(row([names.player, '', names.ai], 'th'), ...ROWS.map(([label, value]) => row([value(stats, 'player'), label, value(stats, 'ai')])));
  box.querySelector('p').textContent = `Punto más largo: ${stats.longest} ${stats.longest === 1 ? 'golpe' : 'golpes'} · Duración: ${duration(stats.time)}`;
}
