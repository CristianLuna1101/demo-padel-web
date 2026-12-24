// Americano: lo que se ve al acabar cada ronda. La clasificación, con quién juegas en la siguiente y cuánto falta.
const $ = (id) => document.getElementById(id);
const listed = (names) => [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' y ');

function row(cells, tag, className = '') {
  const tr = document.createElement('tr');
  tr.className = className;
  for (const text of cells) {
    const el = document.createElement(tag);
    el.textContent = text;
    tr.append(el);
  }
  return tr;
}

export class RoundTable {
  constructor() {
    this.box = $('over-ranking');
    this.hide();
  }

  show(on) {
    this.box.hidden = !on;
    this.box.parentElement.classList.toggle('ranked', on);
  }

  hide() {
    this.show(false);
    this.table = null;
    this.ready = '';
    this.shown = '';
  }

  // table: mensaje «table» del servidor (ver Room.js).
  set(table, now) {
    this.table = table;
    this.end = now + (table.next?.left ?? 0) * 1000;
    this.shown = null;
    const round = (_, i) => `R${i + 1}`;
    const rounds = Array.from({ length: table.rounds }, round);
    this.box.querySelector('table').replaceChildren(
      row(['', '', ...rounds, 'Total'], 'th'),
      ...table.rows.map((r) => row([`${r.place}.º`, r.name, ...rounds.map((_, i) => r.rounds[i] ?? '·'), r.total], 'td', r.me ? 'me' : '')),
    );
  }

  // won: si tu pareja ha ganado la ronda (null si hay empate). rivals: contra quién era.
  texts(won, rivals) {
    const { over, round, rows, next } = this.table;
    if (over) {
      const me = rows.find((r) => r.me);
      const first = rows.filter((r) => r.place === 1);
      const title = me.place > 1 ? `Gana${first.length > 1 ? 'n' : ''} ${listed(first.map((r) => r.name))}` : first.length > 1 ? '¡Empate en el primer puesto!' : '¡Has ganado el americano!';
      return { champion: me.place === 1, title, detail: `Quedas ${me.place}.º con ${me.total} puntos`, next: 'Otro americano' };
    }
    const title = won === null ? `Empate en la ronda ${round}` : won ? `¡Habéis ganado la ronda ${round}!` : `Ronda ${round} para ${listed(rivals)}`;
    return { champion: false, title, detail: `Ahora juegas con ${next.mate} contra ${listed(next.rivals)}`, next: 'Listo' };
  }

  // Cuánto falta para la ronda siguiente y cuántos están listos. Devuelve el texto solo cuando cambia.
  clock(now) {
    if (!this.table) return null;
    const left = Math.ceil((this.end - now) / 1000);
    const wait = this.table.over ? '' : left > 0 ? `La ronda ${this.table.round + 1} empieza en ${left} s` : `Empieza la ronda ${this.table.round + 1}…`;
    const text = [wait, this.ready].filter(Boolean).join(' · ');
    if (text === this.shown) return null;
    this.shown = text;
    return text;
  }
}
