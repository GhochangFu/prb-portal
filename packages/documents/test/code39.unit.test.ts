// The Code 39 bar list of the legacy barcode (R1-76). The test decoder has its own table.
import { describe, expect, it } from 'vitest';
import { code39Bars } from '../src/legacy/code39.js';
import { decodeCode39 } from './support/code39-decoder.js';
import { expectLegacyError } from './support/legacy-error.js';

const CLASSES = ['b n', 'b w', 's n', 's w', 's q'];
const CHARACTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function classesOf(text: string): string[] {
  return code39Bars(text).map((bar) => bar.cls);
}

describe('code39Bars', () => {
  it('TC-R1-76-07 the bar list decodes to the text with the start and stop character', () => {
    const f1 = classesOf('TV26000001FC990731A');
    const l1 = classesOf('50000001MG020106A');
    expect(decodeCode39(f1).text).toBe('*TV26000001FC990731A*');
    expect(decodeCode39(l1).text).toBe('*50000001MG020106A*');
    for (const classes of [f1, l1]) {
      const decoded = decodeCode39(classes);
      expect(decoded.quietStart).toBeGreaterThanOrEqual(10);
      expect(decoded.quietEnd).toBeGreaterThanOrEqual(10);
      for (const cls of classes) expect(CLASSES).toContain(cls);
    }
    // 2 quiet zones, 21 characters of 9 elements, 20 gaps.
    expect(f1).toHaveLength(2 + 21 * 9 + 20);
    expect(f1).toHaveLength(211);

    // The decoder is not blind: 1 narrow bar changed to a wide bar gives a pattern of 4 wide
    // elements, which is not in its table.
    const changed = [...f1];
    changed[11] = changed[11] === 'b n' ? 'b w' : 'b n';
    expect(() => decodeCode39(changed)).toThrow();
  });

  it('TC-R1-76-07 each pattern has 3 wide elements and no 2 patterns are equal', () => {
    const patterns = new Set<string>();
    for (const character of CHARACTERS) {
      const classes = classesOf(character);
      // s q, then * (9), s n, the character (9), s n, * (9), s q.
      expect(classes).toHaveLength(2 + 3 * 9 + 2);
      const pattern = classes.slice(11, 20);
      expect(
        pattern.filter((cls) => cls.endsWith(' w')),
        character,
      ).toHaveLength(3);
      expect(decodeCode39(classes).text).toBe(`*${character}*`);
      patterns.add(pattern.join(','));
    }
    expect(patterns.size).toBe(CHARACTERS.length);
  });

  it('TC-R1-76-06 the bar list refuses a text outside 0-9 and A-Z', () => {
    for (const text of ['', 'a', 'A-B', 'A*B', '২']) {
      expectLegacyError(
        () => code39Bars(text),
        'barcode_text_invalid',
        'barcode',
        text.length > 1 || text === '২' ? [text] : [],
      );
    }
  });
});
