// Step 3 of the match rule (the item plan of R1-08, "The match rule"): the key of a name token. The
// key is the list of the consonant codes of the token, with the marker A when the token starts
// with a vowel. Latin and Bengali letters write the same codes, so that a romanised name and its
// Bengali form can have the same key. No phonetic library and no transliteration library.
import { tokensOf, type TextKind } from './clean.js';

export interface NameToken {
  key: string; // step 3, never empty
  initial: boolean; // a Latin token of 1 letter
}

const MARKER = 'A';
const SHORT_FORM_KEY = 'MHMD';

// The short forms of Mohammad. The compare is on the token text (MADHU also has the codes M, D).
export const SHORT_FORMS: ReadonlySet<string> = new Set(
  ['MD', 'MOHD', 'MHD', 'মোঃ', 'মো', 'মোহাঃ', 'মুঃ'].map((form) => form.normalize('NFC')),
);

// The Sanskrit and the Anglicised form of 4 Bengali surnames (Chattopadhyay and Chatterjee,
// Bandyopadhyay and Banerjee, Mukhopadhyay and Mukherjee, Gangopadhyay and Ganguly; owner answer
// Q3 B of 2026-12-10) get 1 key.
export const SURNAME_KEYS: Readonly<Record<string, string>> = {
  CTPDYY: 'CTRJ',
  CYTRJ: 'CTRJ',
  BNDYPDYY: 'BNRJ',
  BNDPDYY: 'BNRJ',
  BYNRJ: 'BNRJ',
  MKPDYY: 'MKRJ',
  GNGLY: 'GNGL', // GANGULY
  GNGPDYY: 'GNGL', // GANGOPADHYAY, গঙ্গোপাধ্যায়
};

// Latin: the groups of letters with 1 code, longest first, then the single letters.
const LATIN_GROUPS: readonly (readonly [string, string])[] = [
  ['CHH', 'C'],
  ['KSH', 'KS'],
  ['CH', 'C'],
  ['SH', 'S'],
  ['KH', 'K'],
  ['GH', 'G'],
  ['JH', 'J'],
  ['TH', 'T'],
  ['DH', 'D'],
  ['PH', 'F'],
  ['BH', 'B'],
  ['RH', 'R'],
];
const LATIN_LETTERS: Readonly<Record<string, string>> = {
  B: 'B',
  C: 'K',
  D: 'D',
  F: 'F',
  G: 'G',
  H: 'H',
  J: 'J',
  K: 'K',
  L: 'L',
  M: 'M',
  N: 'N',
  P: 'P',
  Q: 'K',
  R: 'R',
  S: 'S',
  T: 'T',
  V: 'B',
  W: 'B',
  X: 'KS',
  Y: 'Y',
  Z: 'J',
};
const LATIN_VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

// Bengali: the consonant letters and their codes.
const BENGALI_LETTERS: Readonly<Record<string, string>> = {
  ক: 'K', // ক
  খ: 'K', // খ
  গ: 'G', // গ
  ঘ: 'G', // ঘ
  ঙ: 'N', // ঙ
  ঞ: 'N', // ঞ
  ণ: 'N', // ণ
  ন: 'N', // ন
  'ং': 'N', // ং
  চ: 'C', // চ
  ছ: 'C', // ছ
  জ: 'J', // জ
  ঝ: 'J', // ঝ
  ট: 'T', // ট
  ঠ: 'T', // ঠ
  ত: 'T', // ত
  থ: 'T', // থ
  ৎ: 'T', // ৎ
  ড: 'D', // ড
  ঢ: 'D', // ঢ
  দ: 'D', // দ
  ধ: 'D', // ধ
  প: 'P', // প
  ফ: 'F', // ফ
  ব: 'B', // ব
  ভ: 'B', // ভ
  ম: 'M', // ম
  র: 'R', // র
  ল: 'L', // ল
  শ: 'S', // শ
  ষ: 'S', // ষ
  স: 'S', // স
  হ: 'H', // হ
  ঋ: 'R', // ঋ
  'ৃ': 'R', // ৃ
  য: 'J', // য (the other places below)
};
const NUKTA = '়';
const VIRAMA = '্';
const YA = 'য';
const DDA = 'ড';
const DDHA = 'ঢ';
const VOCALIC_R = 'ঋ';

function isBengaliVowelLetter(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x0985 && code <= 0x0994 && char !== VOCALIC_R;
}

function startsWithVowel(token: string): boolean {
  const first = token.charAt(0);
  return LATIN_VOWELS.has(first) || isBengaliVowelLetter(first);
}

// The code of the unit at position i, its length, and whether it is a consonant. A unit that
// writes no code (a vowel, a vowel sign, ঁ, ঃ) has the code ''.
interface Unit {
  code: string;
  length: number;
  consonant: boolean;
  virama: boolean;
}

function latinUnit(chars: readonly string[], i: number): Unit {
  for (const [group, code] of LATIN_GROUPS) {
    if (chars.slice(i, i + group.length).join('') === group) {
      return { code, length: group.length, consonant: true, virama: false };
    }
  }
  const code = LATIN_LETTERS[chars[i] ?? ''];
  return code === undefined
    ? { code: '', length: 1, consonant: false, virama: false }
    : { code, length: 1, consonant: true, virama: false };
}

function bengaliUnit(chars: readonly string[], i: number): Unit {
  const char = chars[i] ?? '';
  const next = chars[i + 1];
  if (char === VIRAMA) return { code: '', length: 1, consonant: false, virama: true };
  if ((char === DDA || char === DDHA) && next === NUKTA) {
    return { code: 'R', length: 2, consonant: true, virama: false };
  }
  if (char === YA) {
    if (next === NUKTA) return { code: 'Y', length: 2, consonant: true, virama: false };
    if (chars[i - 1] === VIRAMA) return { code: 'Y', length: 1, consonant: true, virama: false };
  }
  // The precomposed forms (NFC makes them 2 code points; a direct call can have them).
  if (char === 'ড়' || char === 'ঢ়') {
    return { code: 'R', length: 1, consonant: true, virama: false };
  }
  if (char === 'য়') return { code: 'Y', length: 1, consonant: true, virama: false };
  const code = BENGALI_LETTERS[char];
  return code === undefined
    ? { code: '', length: 1, consonant: false, virama: false }
    : { code, length: 1, consonant: true, virama: false };
}

function isLatin(char: string): boolean {
  return char >= 'A' && char <= 'Z';
}

// The consonant codes of a token, from left to right. A code that is equal to the code before it
// is not written again when no vowel is between them: in Latin text the 2 letters are adjacent, in
// Bengali text U+09CD is between them.
function consonantCodes(token: string): string {
  const chars = Array.from(token);
  let codes = '';
  let last = '';
  let joined = false; // the next consonant has no vowel before it
  let i = 0;
  while (i < chars.length) {
    const char = chars[i] ?? '';
    const latin = isLatin(char);
    const unit = latin ? latinUnit(chars, i) : bengaliUnit(chars, i);
    if (unit.consonant) {
      if (!(joined && unit.code === last)) codes += unit.code;
      last = unit.code;
      // Latin: an adjacent consonant has no vowel between. Bengali: a consonant has its inherent
      // vowel unless U+09CD follows it.
      joined = latin;
    } else {
      joined = unit.virama && last !== '';
    }
    i += unit.length;
  }
  return codes;
}

// The key of a token (step 3), or '' when the token writes no code and no marker.
export function tokenKey(token: string): string {
  if (SHORT_FORMS.has(token)) return SHORT_FORM_KEY;
  const key = (startsWithVowel(token) ? MARKER : '') + consonantCodes(token);
  return SURNAME_KEYS[key] ?? key;
}

// The tokens of a name or of the name of a parent with their keys. A token with an empty key is
// removed.
export function nameTokens(text: string, kind: TextKind): NameToken[] {
  const result: NameToken[] = [];
  for (const token of tokensOf(text, kind)) {
    const key = tokenKey(token);
    if (key === '') continue;
    result.push({ key, initial: token.length === 1 && isLatin(token) });
  }
  return result;
}

// The key of the first token, then the keys of the other tokens without their marker A. A code
// that is equal to the last code of the token before it is not written again.
export function joinedKey(tokens: readonly NameToken[]): string {
  let joined = '';
  tokens.forEach((token, index) => {
    let part = index > 0 && token.key.startsWith(MARKER) ? token.key.slice(1) : token.key;
    if (joined !== '' && part.charAt(0) === joined.charAt(joined.length - 1)) {
      part = part.slice(1);
    }
    joined += part;
  });
  return joined;
}
