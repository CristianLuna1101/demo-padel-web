import { unpackLook } from './look.js';

// Rivales del torneo. Cada uno juega a su manera: `times` multiplica y `plus` suma a los valores de su nivel
// (ver DIFFICULTY en AIController.js). look: su aspecto (ver look.js).
export const RIVALS = {
  globo: { name: 'Paco Globo', says: 'Globo tras globo. Ten preparado el remate.', look: '1051000021540534', plus: { lobChance: 0.35, lobDeepChance: 0.32 }, times: { dropChance: 0.5 } },
  remate: { name: 'Rita Remate', says: 'Vive en la red y remata todo lo que vuela.', look: '1530210111790a21', plus: { netChance: 0.35, smashChance: 0.4, killChance: 0.3, overhead: 0.3 } },
  muro: { name: 'Nacho Muro', says: 'Casi nunca falla: el punto te lo tienes que ganar.', look: '31010000000c0200', times: { errorChance: 0.7, whiffChance: 0.6, power: 0.78, smashChance: 0.3, fastChance: 0, netChance: 0.4 } },
  dejada: { name: 'Dora Dejada', says: 'En cuanto te ve en el fondo, dejada.', look: '0640371171780m13', plus: { dropChance: 0.3, softChance: 0.12 } },
  canon: { name: 'Iván Cañón', says: 'Pega fortísimo, aunque a veces se le va.', look: '2210403006612s12', plus: { fastChance: 0.3, errorChance: 0.025, servePower: 0.15 }, times: { power: 1.08, patience: 0.85 } },
  rayo: { name: 'Celia Rayo', says: 'Corre como nadie y llega a todas.', look: '4500353205560800', plus: { errorChance: 0.02 }, times: { speed: 1.08, reaction: 0.85, forced: 0.8, power: 0.84 } },
  esquinas: { name: 'Leo Esquinas', says: 'Busca siempre el rincón más lejano.', look: '3310002031330i01', plus: { spread: 1.3, errorChance: 0.015 }, times: { patience: 0.45 } },
  cristal: { name: 'Vera Cristal', says: 'Juega con las paredes mejor que nadie.', look: '1420001121320n30', plus: { contraChance: 0.45, lobDeepChance: 0.08 }, times: { wallRead: 0.35, serveGlass: 0.2 } },
  saque: { name: 'Bruno Saque', says: 'Cuidado con su saque: sale disparado.', look: '51013100101a0c02', plus: { servePower: 0.3 }, times: { reaction: 1.05 } },
  volea: { name: 'Sara Volea', says: 'Sube a la red a la mínima.', look: '2600230133450903', plus: { netChance: 0.5, overhead: 0.2 }, times: { lobChance: 0.6 } },
  chiquita: { name: 'Olga Chiquita', says: 'Bolas lentas a los pies para sacarte de quicio.', look: '04600022274b0604', plus: { softChance: 0.35 }, times: { fastChance: 0 } },
  engano: { name: 'Lola Engaño', says: 'Nunca sabes si pegará fuerte o flojo.', look: '3320361161610e43', plus: { softChance: 0.2, fastChance: 0.2, dropChance: 0.1 } },
  contra: { name: 'Hugo Contra', says: 'Su contrapared sorprende a cualquiera.', look: '2241140041420701', plus: { contraChance: 0.55 }, times: { wallRead: 0.6 } },
  paciencia: { name: 'Marta Paciencia', says: 'No tiene prisa: espera a que falles tú.', look: '1650110021240v04', plus: { patience: 0.3 }, times: { spread: 0.7, errorChance: 0.7, fastChance: 0, smashChance: 0.5 } },
  furia: { name: 'Gael Furia', says: 'Arriesga en cada bola: o punto o fallo.', look: '2331403060672621', plus: { fastChance: 0.25, smashChance: 0.3, spread: 1, errorChance: 0.035 }, times: { patience: 0.6, power: 1.05 } },
  bandeja: { name: 'Tomás Bandeja', says: 'Con la bola alta no perdona.', look: '42512010011a0b02', plus: { overhead: 0.4, smashChance: 0.2, netChance: 0.2 } },
};
export const RIVAL_IDS = Object.keys(RIVALS);

// Tu pareja en los torneos de dobles y quien te lanza bolas en la práctica.
export const MATE = { name: 'Alba', look: '2510310111300400' };
export const COACH = { name: '', look: '3151110021030010' };

export const firstName = (id) => RIVALS[id].name.split(' ')[0];
// Aspecto de un personaje, con su apellido para la espalda de la camiseta.
export const wear = ({ name, look }) => ({ ...unpackLook(look), name: name.split(' ').at(-1) });
// «Paco Globo», o «Paco y Rita» si son dos.
export const teamName = (ids) => (ids.length === 1 ? RIVALS[ids[0]].name : ids.map(firstName).join(' y '));
