// Americano: cuatro personas y tres rondas. En cada una se juega con otra pareja, y cada persona suma los puntos que gana
// la suya. Lo lleva el servidor (Room.js).

// Quién ocupa cada puesto en cada ronda, por su número en la lista de personas: juntos una vez con cada uno.
const ROUNDS = [
  { p0: 0, p1: 1, a0: 2, a1: 3 },
  { p0: 2, p1: 0, a0: 1, a1: 3 },
  { p0: 3, p1: 0, a0: 2, a1: 1 },
];
const teamOf = (seat) => (seat[0] === 'p' ? 'player' : 'ai');

export class Americano {
  // people: cuatro personas o bots ({ name, ... }), en el orden de los puestos p0, p1, a0 y a1 de la primera ronda.
  constructor(people) {
    this.people = people;
    this.results = [];
  }

  get rounds() {
    return ROUNDS.length;
  }

  // La ronda que toca, desde 1.
  get round() {
    return Math.min(this.results.length + 1, ROUNDS.length);
  }

  get isOver() {
    return this.results.length === ROUNDS.length;
  }

  // Quién juega en cada puesto en la ronda que toca.
  get seats() {
    return Object.fromEntries(Object.entries(ROUNDS[this.round - 1]).map(([seat, i]) => [seat, this.people[i]]));
  }

  // Acaba la ronda con esos puntos ({ player, ai }).
  finish(points) {
    if (!this.isOver) this.results.push({ ...points });
  }

  // Pareja y rivales de alguien en la ronda que toca.
  pairing(person) {
    const seats = Object.entries(this.seats);
    const mine = teamOf(seats.find(([, p]) => p === person)[0]);
    return {
      mate: seats.find(([seat, p]) => p !== person && teamOf(seat) === mine)[1],
      rivals: seats.filter(([seat]) => teamOf(seat) !== mine).map(([, p]) => p),
    };
  }

  // Clasificación: por puntos y, si empatan, por rondas ganadas. Si siguen igual comparten el puesto.
  get table() {
    const rows = this.people.map((person, i) => {
      const rounds = this.results.map((points, r) => points[teamOf(Object.keys(ROUNDS[r]).find((seat) => ROUNDS[r][seat] === i))]);
      const wins = rounds.filter((n, r) => n > (this.results[r].player + this.results[r].ai) / 2).length;
      return { person, rounds, wins, total: rounds.reduce((a, b) => a + b, 0) };
    });
    const ahead = (a, b) => b.total - a.total || b.wins - a.wins;
    rows.sort(ahead);
    for (const row of rows) row.place = 1 + rows.filter((other) => ahead(other, row) < 0).length;
    return rows;
  }
}
