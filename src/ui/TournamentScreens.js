import { CUPS, ROUNDS, Tournament, addTrophy, loadTournament, saveTournament, trophies } from '../game/Tournament.js';
import { MATE, RIVALS, firstName, teamName, wear } from '../config/rivals.js';
import { options } from './Menu.js';
import { profile } from './Profile.js';

// Pantallas del torneo: elegir copa y el cuadro, con el próximo rival. El torneo a medias se guarda en el navegador.
const PLAY = ['Jugar los cuartos', 'Jugar la semifinal', 'Jugar la final'];
const REACHED = ['', '¡A la semifinal!', '¡A la final!'];
const QUIT_TIME = 3000;
const LOST = ['Te quedas en cuartos de final', 'Te quedas en la semifinal', 'Se te escapa la final'];
const TROPHY = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="cup-fill" d="M8 4h8v6a4 4 0 0 1-8 0z"/><path d="M8 6H4.5v1A3.5 3.5 0 0 0 8 10.5M16 6h3.5v1a3.5 3.5 0 0 1-3.5 3.5M12 14v4M8.5 20h7M10 18h4"/></svg>';

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const times = (n) => (n === 1 ? 'Ganada 1 vez' : `Ganada ${n} veces`);

function element(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class TournamentScreens {
  // show(screen, rivals): abre 'cups' o 'bracket' y, en el cuadro, enseña a los rivales.
  constructor({ show }) {
    this.show = show;
    this.current = loadTournament();
    this.#showProgress();
  }

  // Botón «Torneo» del menú: sigue el que esté a medias o deja elegir copa.
  open() {
    if (this.current && !this.current.over) return this.openBracket();
    this.openCups();
  }

  openCups() {
    this.renderCups();
    this.show('cups');
  }

  // Las copas de la modalidad elegida, y cuántas veces se ha ganado cada una.
  renderCups() {
    $('cup-list').replaceChildren(...Object.entries(CUPS).map(([id, cup]) => {
      const won = trophies(id, options.doubles);
      const b = element('button', won ? 'cup won' : 'cup');
      b.type = 'button';
      b.style.setProperty('--metal', hex(cup.color));
      b.innerHTML = TROPHY;
      const text = element('span');
      text.append(element('b', '', cup.name), element('small', '', `${cup.level} · ${won ? times(won) : 'Por ganar'}`));
      b.append(text);
      b.addEventListener('click', () => this.start(id));
      return b;
    }));
  }

  start(cup, doubles = options.doubles) {
    this.#save(Tournament.start(cup, doubles));
    this.openBracket();
  }

  again() {
    this.start(this.current.cup, this.current.doubles);
  }

  // Abandonar pide un segundo toque: así no se pierde un torneo sin querer.
  quit() {
    if (!this.quitting) return this.#askQuit(true);
    this.#askQuit(false);
    this.#save(null);
    this.openCups();
  }

  #askQuit(on) {
    clearTimeout(this.quitting);
    this.quitting = on ? setTimeout(() => this.#askQuit(false), QUIT_TIME) : null;
    $('cup-quit').textContent = on ? '¿Seguro?' : 'Abandonar';
  }

  openBracket() {
    const t = this.current;
    this.#askQuit(false);
    $('bracket-title').textContent = CUPS[t.cup].name;
    $('draw').replaceChildren(...ROUNDS.map((name, r) => {
      const col = element('div', 'round');
      const count = 4 / 2 ** r;
      for (let m = 0; m < count; m++) col.append(this.#match(t, r, m));
      return col;
    }));
    const { rivals } = t;
    $('rival-name').textContent = teamName(rivals);
    $('rival-says').replaceChildren(...rivals.map((id) => element('span', '', rivals.length > 1 ? `${firstName(id)}: ${RIVALS[id].says}` : RIVALS[id].says)));
    $('cup-play').textContent = PLAY[t.round];
    this.show('bracket', rivals.map((id) => wear(RIVALS[id])), t.doubles ? wear(MATE) : null);
  }

  #match(t, round, match) {
    const box = element('div', 'tie');
    if (match === 0 && round === t.round) box.classList.add('now');
    const result = t.results[round]?.[match];
    t.players(round, match).forEach((who, side) => {
      const row = element('div', who === 0 ? 'you' : '');
      if (result) row.classList.add(result.winner === who ? 'win' : 'lose');
      row.append(element('span', '', who === null ? '' : who === 0 ? this.myTeam : teamName(t.teams[who])), element('b', '', result ? String(result.games[side]) : ''));
      box.append(row);
    });
    return box;
  }

  get myTeam() {
    const me = profile.name || 'Tú';
    return this.current?.doubles ? `${me} y ${MATE.name}` : me;
  }

  // Lo que hace falta para jugar el partido que toca (lo monta main.js).
  nextMatch() {
    const t = this.current;
    const cup = CUPS[t.cup];
    return {
      doubles: t.doubles, force: t.force, mateForce: cup.mate, mate: { ...MATE, wear: wear(MATE) },
      rivals: t.rivals.map((id) => ({ ...RIVALS[id], wear: wear(RIVALS[id]), name: t.doubles ? firstName(id) : RIVALS[id].name })),
      names: { player: this.myTeam, ai: teamName(t.rivals) },
      title: `${cup.name} · ${ROUNDS[t.round]}`,
    };
  }

  // Ha acabado el partido. Devuelve qué decir y qué ofrecer después.
  finish(won, games) {
    const t = this.current;
    const { round } = t;
    const cup = CUPS[t.cup];
    const detail = `${cup.name} · ${ROUNDS[round]} · contra ${teamName(t.rivals)}`;
    t.finish(won, games);
    if (t.won) addTrophy(t.cup, t.doubles);
    this.#save(t);
    if (t.won) return { title: `¡Has ganado ${cup.the}!`, detail, champion: true, color: cup.color, next: 'Otro torneo' };
    if (won) return { title: REACHED[round + 1], detail, next: 'Seguir' };
    return { title: LOST[round], detail, status: `${t.doubles ? 'Ganan' : 'Gana'} el torneo ${teamName(t.teams[t.winner])}`, next: 'Volver a intentarlo' };
  }

  // Botón principal tras un partido: siguiente ronda, otra copa o repetir la misma desde el principio.
  next() {
    const t = this.current;
    if (!t.over) return this.openBracket();
    return t.won ? this.openCups() : this.again();
  }

  #save(t) {
    this.current = t;
    saveTournament(t);
    this.#showProgress();
  }

  // En el menú: el torneo a medias o las copas ganadas.
  #showProgress() {
    const t = this.current;
    const won = Object.keys(CUPS).filter((id) => trophies(id, false) || trophies(id, true)).length;
    const total = Object.keys(CUPS).length;
    $('cup-summary').textContent = t && !t.over ? `${CUPS[t.cup].name}: ${ROUNDS[t.round].toLowerCase()}`
      : won === 0 ? 'Cuatro copas por ganar' : won === total ? '¡Tienes las cuatro copas!' : `${won} de ${total} copas ganadas`;
  }
}
