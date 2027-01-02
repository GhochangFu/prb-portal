import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import {
  R1_142_KEYS,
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

describe('the texts of R1-142', () => {
  it('TC-R1-142-30 each new key is in en and bn, at the end of the files (before R1-147, R1-150 and R1-151)', () => {
    for (const messages of [en, bn] as Record<string, string>[]) {
      const keys = Object.keys(messages).filter(
        (key) =>
          ![
            ...R1_147_KEYS,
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
      expect(keys.slice(-R1_142_KEYS.length)).toEqual(R1_142_KEYS);
      for (const key of R1_142_KEYS) expect(messages[key], key).toMatch(/\S/);
    }
  });
});
