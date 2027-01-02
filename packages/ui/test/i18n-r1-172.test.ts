import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { R1_172_KEYS, R1_174_KEYS } from './support/i18n-later.js';

describe('the texts of R1-172', () => {
  it('TC-R1-172-47 the texts of the earlier document are the last texts of en and bn before R1-174', () => {
    for (const messages of [en, bn]) {
      const keys = Object.keys(messages).filter((key) => !R1_174_KEYS.includes(key));
      expect(keys.slice(-R1_172_KEYS.length)).toEqual(R1_172_KEYS);
    }
    const english: Record<string, string> = en;
    const bengali: Record<string, string> = bn;
    const names = (text = '') => text.match(/\{\w+\}/g) ?? [];
    for (const key of R1_172_KEYS) {
      expect(names(bengali[key]), key).toEqual(names(english[key]));
      expect(bengali[key]?.replaceAll(/\{\w+\}/g, '')).not.toMatch(/[A-Za-z]/);
    }
  });
});
