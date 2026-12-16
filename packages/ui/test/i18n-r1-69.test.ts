// R1-69 (lead decisions L4, L5): the 3 new texts of zero-fee drives. Only new keys are added; the
// keys and values of main do not change. The Bengali texts are drafts for the Bengali reader of
// the Board.
import { describe, expect, it } from 'vitest';
import { t, type MessageKey } from '../src/text/i18n.js';

const NEW: Record<string, { en: string; bn: string }> = {
  'frame.noFee': { en: 'No fee', bn: 'ফি নেই' },
  'drives.noFee': { en: 'No fee for your category', bn: 'আপনার শ্রেণির জন্য কোনো ফি নেই' },
  'submitted.complete': {
    en: 'Your application is complete. No fee is required for this application.',
    bn: 'আপনার আবেদন সম্পূর্ণ হয়েছে। এই আবেদনের জন্য কোনো ফি লাগবে না।',
  },
};

describe('R1-69 texts', () => {
  it('R1-69 L4 L5 the 3 new text keys', () => {
    for (const [key, value] of Object.entries(NEW)) {
      expect(t('en', key as MessageKey), key).toBe(value.en);
      expect(t('bn', key as MessageKey), key).toBe(value.bn);
      expect(value.en).not.toMatch(/\{/);
      expect(value.bn).not.toMatch(/\{/);
    }
  });
});
