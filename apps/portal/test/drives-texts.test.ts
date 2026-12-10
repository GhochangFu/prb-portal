// The dates of the rule texts of @prb/eligibility and the dates of @prb/ui are the same text
// (planner decision P6: the API cannot import @prb/ui, so the 2 packages each have the tables).
import { dateText, toBengaliDigits as eligibilityDigits } from '@prb/eligibility';
import { formatDate, toBengaliDigits } from '@prb/ui';
import { describe, expect, it } from 'vitest';

describe('the dates of the rule texts', () => {
  it('R1-13 (support) dateText of @prb/eligibility is formatDate of @prb/ui in each month and language', () => {
    for (let month = 1; month <= 12; month += 1) {
      const iso = `2024-${String(month).padStart(2, '0')}-05`;
      const text = dateText(iso);
      expect(text.en, iso).toBe(formatDate(iso, 'en'));
      expect(text.bn, iso).toBe(formatDate(iso, 'bn'));
    }
  });

  it('R1-13 (support) the 2 packages give the same Bengali digits', () => {
    expect(eligibilityDigits('0123456789')).toBe(toBengaliDigits('0123456789'));
    expect(eligibilityDigits('0123456789')).toBe('০১২৩৪৫৬৭৮৯');
  });
});
