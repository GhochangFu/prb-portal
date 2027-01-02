import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { R1_174_KEYS } from './support/i18n-later.js';

describe('the texts of R1-174', () => {
  it('TC-R1-174-30 the texts of a PDF with a password are the last texts of en and bn', () => {
    for (const messages of [en, bn]) {
      expect(Object.keys(messages).slice(-R1_174_KEYS.length)).toEqual(R1_174_KEYS);
    }
    const english: Record<string, string> = en;
    const bengali: Record<string, string> = bn;
    expect(R1_174_KEYS.map((key) => english[key])).toEqual([
      'This PDF has a password. Upload a copy that opens without a password.',
      'The PDF must open without a password.',
    ]);
    for (const key of R1_174_KEYS) {
      expect(bengali[key], key).toMatch(/[\u0980-\u09ff]/);
      expect(bengali[key]?.replaceAll('PDF', ''), key).not.toMatch(/[A-Za-z]/);
    }
  });
});
