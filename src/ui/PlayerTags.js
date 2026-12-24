// Encima de cada jugador online: su nombre (menos el tuyo) y, durante un momento, lo que dice.
const SAY_TIME = 2800;

function part(root, className) {
  const e = document.createElement('div');
  e.className = className;
  e.hidden = true;
  return root.appendChild(e);
}

export class PlayerTags {
  constructor(seats) {
    this.tags = {};
    for (const seat of seats) {
      const root = document.createElement('div');
      root.className = 'player-tag';
      this.tags[seat] = { root, bubble: part(root, 'bubble'), name: part(root, 'name-tag'), timer: null };
      document.getElementById('hud').append(root);
    }
  }

  // Color de su camiseta, junto al nombre.
  setColor(seat, color) {
    this.tags[seat].root.style.setProperty('--shirt', color);
  }

  // Sin nombre no se ve la etiqueta.
  setName(seat, text = '') {
    const { name } = this.tags[seat];
    name.textContent = text;
    name.hidden = !text;
  }

  say(seat, text) {
    const tag = this.tags[seat];
    clearTimeout(tag.timer);
    // Se quita y se pone para que se note también al repetir la misma frase.
    tag.bubble.hidden = true;
    if (!text) return;
    void tag.bubble.offsetWidth;
    tag.bubble.textContent = text;
    tag.bubble.hidden = false;
    tag.timer = setTimeout(() => (tag.bubble.hidden = true), SAY_TIME);
  }

  clear() {
    for (const seat of Object.keys(this.tags)) {
      this.setName(seat);
      this.say(seat);
    }
  }

  // where(seat): en qué punto de la pantalla está su cabeza, o null si no se ve.
  place(where) {
    for (const [seat, { root, bubble, name }] of Object.entries(this.tags)) {
      if (bubble.hidden && name.hidden) continue;
      const at = where(seat);
      root.style.visibility = at ? '' : 'hidden';
      if (at) root.style.transform = `translate(-50%, -100%) translate(${at.x}px, ${at.y}px)`;
    }
  }
}
