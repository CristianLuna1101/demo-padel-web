import { CHALLENGES, prizeName } from '../config/challenges.js';

// Pantalla «Retos»: qué hay que hacer, cómo va cada uno y qué se gana. También la barra del menú y lo que se cuenta al
// acabar un partido.
const TOAST_TIME = 4500;
const $ = (id) => document.getElementById(id);

function element(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Cómo se cuenta que se han conseguido: los retos y sus premios.
function tell(got) {
  const many = got.length > 1;
  const prizes = got.map((c) => prizeName(c).toLowerCase()).join(', ');
  return [many ? `¡${got.length} retos conseguidos!` : `Reto conseguido: ${got[0].title}`, `Premio${many ? 's' : ''}: ${prizes}`];
}

export class ChallengeScreen {
  // onPick(reto): al tocar uno, para enseñar su premio puesto.
  constructor({ challenges, onPick }) {
    this.challenges = challenges;
    this.onPick = onPick;
    // Conseguidos en el partido que se está jugando.
    this.got = [];
    this.#showTotal();
  }

  open() {
    $('goal-list').replaceChildren(...CHALLENGES.map((c) => this.#tile(c)));
    this.challenges.look();
    this.#showTotal();
  }

  startMatch() {
    this.got = [];
    this.#toast(false);
    this.challenges.startMatch();
  }

  // Apunta los que se acaban de conseguir y lo anuncia. Devuelve si había alguno.
  add(got) {
    if (!got.length) return false;
    this.got.push(...got);
    this.#showTotal();
    const [title, prizes] = tell(got);
    $('goal-toast').querySelector('b').textContent = title;
    $('goal-toast').querySelector('span').textContent = prizes;
    this.#toast(true);
    return true;
  }

  // Lo que se cuenta en la pantalla final, en vez del aviso.
  showGot() {
    this.#toast(false);
    $('over-prize').hidden = !this.got.length;
    if (!this.got.length) return;
    const [title, prizes] = tell(this.got);
    $('over-prize').replaceChildren(title, element('span', '', ` · ${prizes}`));
  }

  #toast(on) {
    clearTimeout(this.timer);
    $('goal-toast').hidden = !on;
    if (on) this.timer = setTimeout(() => this.#toast(false), TOAST_TIME);
  }

  #tile(c) {
    const { times, goal, done } = this.challenges.progress(c);
    const b = element('button', done ? 'goal done' : 'goal');
    b.type = 'button';
    const state = done ? '✓' : goal > 1 ? `${times}/${goal}` : '';
    b.append(element('b', '', c.title), element('i', '', state), element('small', '', c.how), element('small', 'prize', prizeName(c)));
    b.addEventListener('click', () => this.onPick(c));
    return b;
  }

  #showTotal() {
    const n = this.challenges.done.length;
    $('goal-summary').textContent = `${n} de ${CHALLENGES.length}`;
    $('goal-bar').style.width = `${(100 * n) / CHALLENGES.length}%`;
    $('goal-btn').classList.toggle('news', this.challenges.news);
  }
}
