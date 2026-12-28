import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { R1_142_KEYS } from './support/i18n-later.js';

describe('the texts of R1-142', () => {
  it('TC-R1-142-30 each new key is in en and bn, at the end of the files', () => {
    for (const messages of [en, bn] as Record<string, string>[]) {
      expect(Object.keys(messages).slice(-R1_142_KEYS.length)).toEqual(R1_142_KEYS);
      for (const key of R1_142_KEYS) expect(messages[key], key).toMatch(/\S/);
    }
  });
});
