import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import {
  R1_152_KEYS,
  R1_153_KEYS,
  R1_157_KEYS,
  R1_160_KEYS,
  R1_163_KEYS,
  R1_172_KEYS,
  R1_174_KEYS,
} from './support/i18n-later.js';

describe('the texts of R1-152', () => {
  it('TC-R1-152-62 the new keys are in en and bn, at the end of the files, in the right letters', () => {
    for (const messages of [en, bn] as Record<string, string>[]) {
      const keys = Object.keys(messages).filter(
        (key) =>
          ![
            ...R1_153_KEYS,
            ...R1_157_KEYS,
            ...R1_160_KEYS,
            ...R1_163_KEYS,
            ...R1_172_KEYS,
            ...R1_174_KEYS,
          ].includes(key),
      );
      expect(keys.slice(-R1_152_KEYS.length)).toEqual(R1_152_KEYS);
      for (const key of R1_152_KEYS) {
        expect(messages[key], key).toMatch(/\S/);
        expect(messages[key], key).not.toMatch(/General|সাধারণ/);
      }
    }
    for (const key of R1_152_KEYS) {
      const [one, two] = [en, bn].map((m) => (m as Record<string, string>)[key] ?? '');
      // The placeholders are the same in the 2 languages; the rest of the Bengali text has no
      // Latin letter.
      const names = (text = '') => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
      expect(names(two), key).toEqual(names(one));
      expect((two ?? '').replace(/\{\w+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
    }
  });
});
