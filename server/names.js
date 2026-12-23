// Nombres de las personas.
const NAME_MAX = 16;

// Sin caracteres de control, espacios simples y como mucho NAME_MAX letras.
export function cleanName(v) {
  if (typeof v !== 'string') return '';
  return [...v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim()]
    .slice(0, NAME_MAX).join('').trim();
}

export const shorten = (name, tail) => `${[...name].slice(0, NAME_MAX - 1 - tail.length).join('')} ${tail}`;

// Insultos y palabras que no se enseñan a un desconocido. PARTS molesta esté donde esté; WORDS, solo como palabra
// suelta, porque también forma parte de nombres y palabras normales.
const PARTS = ['gilipoll', 'cabron', 'hijoput', 'maricon', 'subnormal', 'follar', 'follad', 'mierda', 'hitler', 'nazi', 'nigger', 'nigga', 'fuck', 'bitch', 'faggot', 'whore', 'asshole'];
const WORDS = ['puta', 'puto', 'putas', 'putos', 'polla', 'pollas', 'zorra', 'zorras', 'cono', 'marica', 'maricas', 'negrata', 'sudaca', 'retrasado', 'retrasada', 'violador', 'pene', 'porno', 'porn', 'shit', 'cunt', 'dick', 'cock', 'rape', 'rapist', 'slut', 'fag'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

export function isRude(name) {
  const plain = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[013457@$!]/g, (c) => LEET[c]);
  const once = (text) => text.replace(/(.)\1+/g, '$1');
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  const all = words.join('');
  return PARTS.some((p) => all.includes(p) || once(all).includes(once(p))) || words.some((w) => WORDS.includes(w) || WORDS.includes(once(w))) || WORDS.includes(all);
}
