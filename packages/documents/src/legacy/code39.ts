// The Code 39 bar list of the legacy barcode (R1-76, lead decision L4). The template draws each
// element as an HTML box with 1 class of a fixed set; the model has no style value. No check
// character is added.
import { LegacyFormError } from './errors.js';

/** The fixed class names of a bar list. */
export type Code39Class = 'b n' | 'b w' | 's n' | 's w' | 's q';

const TEXT = /^[0-9A-Z]+$/;

// The 9 elements of each character (ISO/IEC 16388): n narrow, w wide, in the order bar, space,
// bar, space, bar, space, bar, space, bar. Each entry has exactly 3 w. The entries were checked
// against the 9-bit encodings of a public reference (ZXing Code39Reader).
const PATTERNS: Readonly<Record<string, string>> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '*': 'nwnnwnwnn',
};

/** The 9 elements of 1 character of the table. */
function elementsOf(character: string): { cls: Code39Class }[] {
  const pattern = PATTERNS[character] ?? '';
  return Array.from(pattern, (width, index) => ({
    cls: `${index % 2 === 0 ? 'b' : 's'} ${width === 'w' ? 'w' : 'n'}` as Code39Class,
  }));
}

/**
 * The elements of `*text*`: 's q' (quiet zone), then for each character 5 bars and 4 spaces
 * ('b n', 'b w', 's n', 's w'), 1 's n' between 2 characters, then 's q'.
 * Throws LegacyFormError('barcode_text_invalid', 'barcode') when text does not match ^[0-9A-Z]+$.
 */
export function code39Bars(text: string): { cls: Code39Class }[] {
  if (!TEXT.test(text)) throw new LegacyFormError('barcode_text_invalid', 'barcode');
  const bars: { cls: Code39Class }[] = [{ cls: 's q' }];
  Array.from(`*${text}*`).forEach((character, index) => {
    if (index > 0) bars.push({ cls: 's n' });
    bars.push(...elementsOf(character));
  });
  bars.push({ cls: 's q' });
  return bars;
}
