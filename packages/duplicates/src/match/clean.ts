// Steps 1 and 2 of the match rule (the item plan of R1-08, "The match rule"): the clean text and
// the tokens of a name or of a father's name. Pure functions: no clock, no random value, and no
// change of the argument. Each loop reads the text 1 time from left to right.

const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const APOSTROPHE = 0x27;
const RIGHT_QUOTE = 0x2019;
const BENGALI_FIRST = 0x0980;
const BENGALI_LAST = 0x09ff;
// The Bengali digits (U+09E6 to U+09EF) and the currency and fraction signs (U+09F2 to U+09FB) are
// in the Bengali block, but they are not letters of a name: they are separators. The dandas
// (U+0964, U+0965) are not in the block, so they are separators too.
const BENGALI_DIGITS: readonly [number, number] = [0x09e6, 0x09ef];
const BENGALI_NUMBER_SIGNS: readonly [number, number] = [0x09f2, 0x09fb];

// The kind of a text: a name, or the name of a parent (the father or the mother).
export type TextKind = 'name' | 'father' | 'mother';

// The words before the name of a parent that are not a part of the name (owner answer Q1 of
// 2026-12-10: also the female forms for the mother). The Bengali words are NFC.
export const HONORIFICS: ReadonlySet<string> = new Set(
  [
    'LATE',
    'LT',
    'SRI',
    'SHRI',
    'SREE',
    'SHREE',
    'MR',
    'SMT',
    'SRIMATI',
    'SHRIMATI',
    'SREEMATI',
    'MRS',
    'শ্রী',
    'শ্রীমতী',
    'শ্রীমতি',
    'স্বর্গীয়',
    'স্বর্গীয়া',
    'মৃত',
  ].map((word) => word.normalize('NFC')),
);

function isLatinCapital(code: number): boolean {
  return code >= 0x41 && code <= 0x5a;
}

function isLatinSmall(code: number): boolean {
  return code >= 0x61 && code <= 0x7a;
}

function inRange(code: number, [first, last]: readonly [number, number]): boolean {
  return code >= first && code <= last;
}

// A Bengali code point of a name: in the block, and not a digit or a sign of a number or of money.
function isBengali(code: number): boolean {
  return (
    inRange(code, [BENGALI_FIRST, BENGALI_LAST]) &&
    !inRange(code, BENGALI_DIGITS) &&
    !inRange(code, BENGALI_NUMBER_SIGNS)
  );
}

// Step 1. NFC; no zero width (non-)joiner and no apostrophe; Latin letters in upper case; each
// other code point that is not A to Z and not a Bengali letter or sign is a space; 1 space between
// the words.
export function cleanText(text: string): string {
  let result = '';
  let space = false;
  for (const char of text.normalize('NFC')) {
    const code = char.codePointAt(0) ?? 0;
    if (code === ZWNJ || code === ZWJ || code === APOSTROPHE || code === RIGHT_QUOTE) continue;
    const upper = isLatinSmall(code) ? String.fromCodePoint(code - 0x20) : char;
    if (isLatinCapital(upper.codePointAt(0) ?? 0) || isBengali(code)) {
      if (space && result !== '') result += ' ';
      result += upper;
      space = false;
    } else {
      space = true;
    }
  }
  return result;
}

// Steps 1 and 2. The name of a parent loses its first words while they are honorifics and another
// word stays.
export function tokensOf(text: string, kind: TextKind): string[] {
  const clean = cleanText(text);
  const tokens = clean === '' ? [] : clean.split(' ');
  if (kind !== 'name') {
    while (tokens.length > 1 && HONORIFICS.has(tokens[0] ?? '')) tokens.shift();
  }
  return tokens;
}
