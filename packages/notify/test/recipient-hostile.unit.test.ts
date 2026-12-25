// The check of an e-mail address with long hostile text (R1-35): the time of the check does not
// grow with a pattern that tries many ways to match.
import { describe, expect, it } from 'vitest';
import { NotifyError, normalizeRecipient } from '../src/index.js';

const LIMIT_MS = 1000;
// A linear check needs some ms here. A check with quadratic growth needs much more than the limit.
const LONG = 250_000;
const EMAIL_MAX = 254;

// The text cut to the longest length that reaches the pattern, with a last character that no
// address has.
function atLimit(text: string): string {
  return `${text.slice(0, EMAIL_MAX - 1)}!`;
}

const HOSTILE: [string, string][] = [
  ['a long local part', `${'a'.repeat(LONG)}@example.test`],
  ['a long text with no @', 'a'.repeat(LONG)],
  ['many labels', `a@${'a.'.repeat(LONG)}`],
  ['many @', '@'.repeat(LONG)],
  ['white space around a bad text', `${' '.repeat(LONG)}a b${' '.repeat(LONG)}`],
  ['only white space', '\t '.repeat(LONG)],
  ['capital letters', `${'A'.repeat(LONG)}@EXAMPLE.TEST`],
  ['at the limit: a local part', atLimit('a'.repeat(EMAIL_MAX))],
  ['at the limit: labels of 1 letter', atLimit(`a@${'a.'.repeat(EMAIL_MAX)}`)],
  ['at the limit: dots', atLimit(`a@a${'.'.repeat(EMAIL_MAX)}`)],
  ['at the limit: hyphens', atLimit(`a@${'-'.repeat(60)}.${'-.'.repeat(EMAIL_MAX)}`)],
  ['at the limit: labels of 63', atLimit(`a@${`${'a'.repeat(63)}.`.repeat(4)}`)],
];

describe('the e-mail check with hostile text', () => {
  it.each(HOSTILE)('TC-R1-35-34 (e-mail) %s is refused in less than 1 s', (_name, text) => {
    let error: unknown;
    const start = performance.now();
    try {
      normalizeRecipient('email', text);
    } catch (e) {
      error = e;
    }
    const duration = performance.now() - start;
    expect(error).toBeInstanceOf(NotifyError);
    expect((error as NotifyError).code).toBe('invalid_recipient');
    expect(duration).toBeLessThan(LIMIT_MS);
  });

  it('TC-R1-35-34 (e-mail, control) a good address with much white space is accepted', () => {
    const text = `${' '.repeat(LONG)}known@example.test${' '.repeat(LONG)}`;
    const start = performance.now();
    expect(normalizeRecipient('email', text)).toBe('known@example.test');
    expect(performance.now() - start).toBeLessThan(LIMIT_MS);
  });
});
