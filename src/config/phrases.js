// Mensajes rápidos online. Solo frases hechas: así nadie recibe insultos de un desconocido.
// Se mandan por su número en esta lista: las nuevas, siempre al final.
export const PHRASES = ['¡Buen punto!', '¡Vamos!', '¡Qué golpe!', '¡Uy, casi!', 'Perdón', 'Gracias', '¡Buena partida!', 'Un momento', '¿Otra?', '¡Mía!', '¡Tuya!'];

// Las nueve que se ofrecen en cada modo, en el orden de sus teclas (1 a 9).
export const PHRASES_FOR = { '1v1': [0, 1, 2, 3, 4, 5, 7, 6, 8], '2v2': [9, 10, 1, 0, 2, 3, 4, 5, 6] };

// Para no molestar: una cada EVERY segundos y, como mucho, COUNT en WINDOW segundos.
export const SAY_LIMIT = { EVERY: 1, COUNT: 5, WINDOW: 12 };
