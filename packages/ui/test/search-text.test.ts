// The plain text search of a page (R1-97 D-5).
import { describe, expect, it } from 'vitest';
import { hasText } from '../src/index.js';

describe('hasText', () => {
  it('TC-R1-97-35 (text) finds plain text with no effect of case, outer spaces and Bengali spelling', () => {
    const one = 'সম\u09df';
    const two = 'সম\u09af\u09bc';
    expect(one).not.toBe(two);
    expect(hasText(one, two)).toBe(true);
    expect(hasText(two, one)).toBe(true);
    expect(hasText('Open: WBP SI', '  wbp si ')).toBe(true);
    expect(hasText('Open', '   ')).toBe(true);
    expect(hasText('abc', '.*')).toBe(false);
    expect(hasText('a.*b (c)', '.*B (')).toBe(true);
  });
});
