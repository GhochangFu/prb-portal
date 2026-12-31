// R1-144: the texts of the guide "How to apply", in the 2 languages.
import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { R1_144_KEYS, R1_160_KEYS } from './support/i18n-later.js';

const FILES = [en, bn] as Record<string, string>[];

describe('the texts of R1-144', () => {
  it('TC-R1-144-11 each new key is in en and bn, with the same values', () => {
    for (const messages of FILES) {
      expect(
        Object.keys(messages).filter(
          (key) => key.startsWith('guide.') && !R1_160_KEYS.includes(key),
        ),
      ).toEqual(R1_144_KEYS);
      expect(R1_144_KEYS.filter((key) => (messages[key] ?? '').trim() === '')).toEqual([]);
    }
    for (const key of R1_144_KEYS) {
      const [first, second] = FILES.map((messages) => messages[key]?.match(/\{\w+\}/g)?.sort());
      expect(second, key).toEqual(first);
      expect((bn as Record<string, string>)[key]?.replace(/\{\w+\}/g, ''), key).not.toMatch(
        /[A-Za-z0-9]/,
      );
    }
  });
});
