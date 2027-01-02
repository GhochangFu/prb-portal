import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { R1_163_KEYS, R1_172_KEYS, R1_174_KEYS } from './support/i18n-later.js';

describe('the text of R1-163', () => {
  it('TC-R1-163-01 the line about the e-mail code is the last text before R1-172', () => {
    for (const messages of [en, bn]) {
      const keys = Object.keys(messages).filter(
        (key) => ![...R1_172_KEYS, ...R1_174_KEYS].includes(key),
      );
      expect(keys.slice(-R1_163_KEYS.length)).toEqual(R1_163_KEYS);
    }
    // The words of the owner (2027-01-01).
    expect(en['otp.emailWhere']).toBe(
      'Did the code not come? Look in the "Updates" tab and the spam folder of your e-mail.',
    );
    expect(bn['otp.emailWhere']).toMatch(/\S/);
    expect(bn['otp.emailWhere']).not.toMatch(/[A-Za-z]/);
  });
});
