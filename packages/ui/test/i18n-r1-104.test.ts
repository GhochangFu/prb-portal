// R1-104: the new texts of the help and policy pages, in the 2 languages.
import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { beforeR1103, beforeR1104, R1_104_KEYS } from './support/i18n-later.js';

describe('the texts of R1-104', () => {
  it('TC-R1-104-14 each new key is in en and bn, and only the refund text is removed', () => {
    for (const messages of [en, bn] as Record<string, string>[]) {
      expect(R1_104_KEYS.filter((key) => messages[key] === undefined)).toEqual([]);
      const before = Object.keys(beforeR1104(messages));
      const after = beforeR1103(messages);
      expect(before.filter((key) => !(key in after))).toEqual(['footer.policyRefund']);
    }
  });
});
