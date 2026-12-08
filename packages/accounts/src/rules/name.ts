// The name rule (owner answer Q7): a Latin name or a Bengali name, never both, 1 to 100 code
// points. A Latin name is stored in capital letters, a Bengali name as given (in NFC).
import { AccountRuleError } from '../errors.js';

const NAME_MAX = 100;
const LATIN_LETTER = /^[A-Za-z]$/;
const LETTER = /^\p{L}$/u;
// The space and the marks that both scripts can use.
const SHARED_MARKS = new Set([' ', '.', "'", '-']);
// The zero width non-joiner and joiner. Only a Bengali name can use them.
const JOINERS = new Set(['\u200C', '\u200D']);

// U+0980 to U+09FF without the Bengali digits U+09E6 to U+09EF.
function isBengali(codePoint: number): boolean {
  return (
    codePoint >= 0x0980 && codePoint <= 0x09ff && !(codePoint >= 0x09e6 && codePoint <= 0x09ef)
  );
}

// Remove the U+0020 spaces at the 2 ends. A loop, not a regular expression: the time stays
// linear for each value.
function trimSpaces(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charAt(start) === ' ') start += 1;
  while (end > start && value.charAt(end - 1) === ' ') end -= 1;
  return value.slice(start, end);
}

// The stored form of a name. Throws AccountRuleError('invalid_name').
export function normalizeName(value: unknown): string {
  if (typeof value !== 'string') throw new AccountRuleError('invalid_name');
  const text = trimSpaces(value).replace(/ {2,}/g, ' ').normalize('NFC');
  const codePoints = Array.from(text);
  if (codePoints.length < 1 || codePoints.length > NAME_MAX) {
    throw new AccountRuleError('invalid_name');
  }
  let latin = false;
  let bengali = false;
  let joiner = false;
  let letters = 0;
  for (const char of codePoints) {
    if (LATIN_LETTER.test(char)) {
      latin = true;
      letters += 1;
    } else if (isBengali(char.codePointAt(0) ?? 0)) {
      bengali = true;
      if (LETTER.test(char)) letters += 1;
    } else if (JOINERS.has(char)) {
      joiner = true;
    } else if (!SHARED_MARKS.has(char)) {
      throw new AccountRuleError('invalid_name');
    }
  }
  if (letters === 0 || (latin && (bengali || joiner))) throw new AccountRuleError('invalid_name');
  return latin ? text.toUpperCase() : text;
}
