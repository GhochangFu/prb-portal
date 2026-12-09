// Steps 1 and 2 of the match rule (the item plan of R1-08, "The match rule"): the clean text and
// the tokens of a name or of a father's name. Pure functions: no clock, no random value, and no
// change of the argument. Each loop reads the text 1 time from left to right.

const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const APOSTROPHE = 0x27;
const RIGHT_QUOTE = 0x2019;
const BENGALI_FIRST = 0x0980;
const BENGALI_LAST = 0x09ff;

// The words before a father's name that are not a part of the name. The Bengali words are NFC.
export const HONORIFICS: ReadonlySet<string> = new Set(
  ['LATE', 'LT', 'SRI', 'SHRI', 'SREE', 'SHREE', 'MR', 'শ্রী', 'স্বর্গীয়', 'মৃত'].map((word) =>
    word.normalize('NFC'),
  ),
);

function isLatinCapital(code: number): boolean {
  return code >= 0x41 && code <= 0x5a;
}

function isLatinSmall(code: number): boolean {
  return code >= 0x61 && code <= 0x7a;
}

function isBengali(code: number): boolean {
  return code >= BENGALI_FIRST && code <= BENGALI_LAST;
}

// Step 1. NFC; no zero width (non-)joiner and no apostrophe; Latin letters in upper case; each
// other code point that is not A to Z and not Bengali is a space; 1 space between the words.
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

// Steps 1 and 2. A father's name loses its first words while they are honorifics and another word
// stays.
export function tokensOf(text: string, kind: 'name' | 'father'): string[] {
  const clean = cleanText(text);
  const tokens = clean === '' ? [] : clean.split(' ');
  if (kind === 'father') {
    while (tokens.length > 1 && HONORIFICS.has(tokens[0] ?? '')) tokens.shift();
  }
  return tokens;
}
