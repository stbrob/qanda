import { randomInt } from 'node:crypto';

export const COLOURS: Record<string, string> = {
  Teal: '#0E7C86', Coral: '#E4572E', Plum: '#7B2D5B', Amber: '#B86E00', Navy: '#1F3A6E', Olive: '#6B7A1E',
  Ruby: '#B3122E', Violet: '#6A3FB5', Jade: '#0B7A4B', Bronze: '#8A5A2B', Indigo: '#3F3D9E', Rust: '#A63D14',
  Slate: '#4A5766', Magenta: '#B0177B', Forest: '#24613A', Cobalt: '#1450A3', Maroon: '#6E1F2B', Ochre: '#94690A',
};
const ANIMALS = ['Koala', 'Quokka', 'Wombat', 'Echidna', 'Platypus', 'Numbat', 'Bilby', 'Kangaroo', 'Wallaby', 'Emu',
  'Cassowary', 'Kookaburra', 'Galah', 'Cockatoo', 'Lorikeet', 'Magpie', 'Bandicoot', 'Potoroo', 'Bettong', 'Quoll',
  'Dingo', 'Dugong', 'Possum', 'Glider', 'Goanna', 'Thorny Devil', 'Frillneck', 'Taipan', 'Wobbegong', 'Barramundi',
  'Yabby', 'Brolga', 'Lyrebird', 'Bowerbird', 'Budgie', 'Pademelon', 'Dunnart', 'Kowari', 'Curlew', 'Jabiru'];
const pick = <T>(a: T[]): T => a[randomInt(a.length)];

export function randomIdentity() {
  const colour = pick(Object.keys(COLOURS));
  return { colour, name: `${colour} ${pick(ANIMALS)}` };
}

/** Plain single-line text: no control, zero-width or text-direction characters. */
export function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const s = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, max).join('').trim();
}

// STRONG is matched anywhere in a word, WHOLE only as a complete word (so "class" and "Scunthorpe" cases stay rare).
const STRONG = ['fuck', 'shit', 'wank', 'nigger', 'nigga', 'faggot', 'bitch', 'whore', 'arsehole', 'asshole', 'motherf', 'retard', 'rapist', 'dickhead', 'bastard'];
const WHOLE = ['cunt', 'cunts', 'cock', 'cocks', 'dick', 'dicks', 'prick', 'pricks', 'slut', 'sluts', 'twat', 'twats', 'fag', 'fags', 'abo', 'abos', 'boong',
  'coon', 'coons', 'chink', 'chinks', 'gook', 'gooks', 'kike', 'kikes', 'paki', 'pakis', 'spic', 'wog', 'wogs', 'tranny', 'arse', 'ass', 'tits', 'pussy',
  'penis', 'vagina', 'boobs', 'porn', 'rape', 'nazi', 'hitler', 'piss', 'cum', 'jizz', 'fuk', 'fck', 'sht'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't' };
const simplify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[01!34@5$7]/g, c => LEET[c]);

export function isRude(text: string, extra: string[] = []): boolean {
  const s = simplify(text);
  const words = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const whole = new Set([...WHOLE, ...extra.map(simplify)]);
  // "f u c k": runs of single letters are joined up and checked too
  const spaced = (s.match(/(?:\b\p{L}[\s._*-]+){2,}\p{L}\b/gu) ?? []).map(r => r.replace(/[^\p{L}]/gu, ''));
  return [...words, ...spaced].some(w => whole.has(w) || whole.has(w.replace(/(.)\1+/g, '$1')) ||
    STRONG.some(b => w.includes(b) || w.replace(/(.)\1+/g, '$1').includes(b))) ||
    extra.some(e => /\s/.test(e) && s.includes(simplify(e)));
}

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its just ' +
  'me more my no not of on or our she so some than that the their them then there these they this to too up us very was we were what when which who will with would you your').split(' '));

/** Turns one answer into cloud entries: short answers stay whole, longer ones become their key words. */
export function cloudTerms(answer: string): string[] {
  const s = answer.toLowerCase().replace(/[^\p{L}\p{N}\s'’&+#-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const words = s.split(' ');
  if (words.length <= 3 && s.length <= 28) return [s];
  return [...new Set(words.map(w => w.replace(/^['’-]+|['’-]+$/g, '')).filter(w => w.length > 1 && w.length <= 28 && !STOP.has(w)))];
}
