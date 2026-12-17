// The test decoder of Code 39 (R1-76, TC-R1-76-07). It has its own table, typed from a public
// reference (the 9-bit encodings of ISO/IEC 16388 as the ZXing Code39Reader lists them: bit 1 is
// a wide element, from the first bar to the last bar). It does not use the table of the product.

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
// prettier-ignore
const ENCODINGS = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, // 0-9
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c, // A-J
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016, // K-T
  0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8, // U-$
  0x0a2, 0x08a, 0x02a, // / + %
];
const ASTERISK = 0x094;

/** The character of each 9-bit encoding: the 43 characters and the start and stop character. */
const TABLE = new Map<number, string>([
  ...ENCODINGS.map((encoding, index): [number, string] => [encoding, ALPHABET.charAt(index)]),
  [ASTERISK, '*'],
]);

/** The width of a quiet zone element 's q' in narrow elements. */
const QUIET = 10;

/**
 * Decodes a list of element classes ('b n', 'b w', 's n', 's w', 's q'). The list is: quiet zone
 * elements, then characters of 9 elements (bar, space, ..., bar) with 1 's n' between 2
 * characters, then quiet zone elements. Throws on each other list and on a pattern that is not
 * in the table. `quietStart` and `quietEnd` are counts of narrow elements.
 */
export function decodeCode39(classes: readonly string[]): {
  text: string;
  quietStart: number;
  quietEnd: number;
} {
  let start = 0;
  while (classes[start] === 's q') start += 1;
  let end = classes.length;
  while (end > start && classes[end - 1] === 's q') end -= 1;
  const body = classes.slice(start, end);
  if (body.length < 9 || (body.length + 1) % 10 !== 0) throw new Error('bad element count');

  let text = '';
  for (let at = 0; at < body.length; at += 10) {
    let encoding = 0;
    for (let index = 0; index < 9; index += 1) {
      const element = body[at + index];
      const kind = index % 2 === 0 ? 'b' : 's';
      if (element === `${kind} n`) encoding = encoding * 2;
      else if (element === `${kind} w`) encoding = encoding * 2 + 1;
      else throw new Error('bad element');
    }
    const character = TABLE.get(encoding);
    if (character === undefined) throw new Error('pattern not in the table');
    text += character;
    const gap = body[at + 9];
    if (gap !== undefined && gap !== 's n') throw new Error('bad gap');
  }
  return { text, quietStart: start * QUIET, quietEnd: (classes.length - end) * QUIET };
}
