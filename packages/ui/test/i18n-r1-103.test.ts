// R1-103: the new texts of the public advertisement page, in the 2 languages.
import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { beforeR1103, R1_103_KEYS, R1_131_KEYS, R1_153_REMOVED } from './support/i18n-later.js';

const FILES = [en, bn] as Record<string, string>[];

describe('the texts of R1-103', () => {
  it('TC-R1-103-28 each new key is in en and bn, and only 1 text is removed', () => {
    for (const messages of FILES) {
      expect(R1_103_KEYS.filter((key) => (messages[key] ?? '') === '')).toEqual([]);
      const own = Object.keys(messages).filter((key) => key.startsWith('advert.'));
      expect(own).toEqual([...R1_103_KEYS, ...R1_131_KEYS]);
      const before = Object.keys(beforeR1103(messages));
      expect(before.filter((key) => !(key in messages))).toEqual([
        // R1-153 removes the first 2.
        ...Object.keys(R1_153_REMOVED),
        'home.open.seeLogIn',
      ]);
    }
    for (const key of R1_103_KEYS) {
      const [first, second] = FILES.map((messages) => messages[key]?.match(/\{\w+\}/g)?.sort());
      expect(second, key).toEqual(first);
      expect((bn as Record<string, string>)[key]?.replace(/\{\w+\}/g, ''), key).not.toMatch(
        /[A-Za-z0-9]/,
      );
    }
  });
});
