import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import {
  R1_147_KEYS,
  R1_150_KEYS,
  R1_151_KEYS,
  R1_152_KEYS,
  R1_153_KEYS,
  R1_157_KEYS,
  R1_160_KEYS,
  R1_163_KEYS,
  R1_172_KEYS,
  R1_174_KEYS,
} from './support/i18n-later.js';

describe('the texts of R1-147', () => {
  it('TC-R1-147-30 each new key is in en and bn, at the end of the files (before R1-150 and R1-151)', () => {
    for (const messages of [en, bn] as Record<string, string>[]) {
      const keys = Object.keys(messages).filter(
        (key) =>
          ![
            ...R1_150_KEYS,
            ...R1_151_KEYS,
            ...R1_152_KEYS,
            ...R1_153_KEYS,
            ...R1_157_KEYS,
            ...R1_160_KEYS,
            ...R1_163_KEYS,
            ...R1_172_KEYS,
            ...R1_174_KEYS,
          ].includes(key),
      );
      expect(keys.slice(-R1_147_KEYS.length)).toEqual(R1_147_KEYS);
      for (const key of R1_147_KEYS) expect(messages[key], key).toMatch(/\S/);
    }
  });

  it('TC-R1-147-30 a Bengali text has no Latin letter, and the same parameters as the English text', () => {
    const parameters = (text: string | undefined): string[] => text?.match(/\{\w+\}/g) ?? [];
    for (const key of R1_147_KEYS) {
      const text = (bn as Record<string, string>)[key];
      expect(text?.replace(/\{\w+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
      expect(parameters(text), key).toEqual(parameters((en as Record<string, string>)[key]));
    }
  });
});
