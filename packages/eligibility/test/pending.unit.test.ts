// R1-61 rule D5: the new profile fields do not take part in the start rule. A profile with pending
// sections (the new values are missing) still starts a draft; the final submit refuses it (Task 8).
import { describe, expect, it } from 'vitest';
import { REQUIRED_SECTIONS, buildDriveItem } from '../src/item.js';
import type { ProfileInput } from '../src/item.js';
import { repoDrive } from './support/drives.js';

/** The complete sections of the row `OLD` (TC-R1-61-31). */
const OLD_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

/** The facts of `OLD`: female, OBC, IN-WB; both pending sections (no marital status, no marks). */
const OLD: ProfileInput = {
  dateOfBirth: '1995-06-15',
  gender: 'female',
  category: 'OBC',
  permanentStateCode: 'IN-WB',
  permanentDistrictCode: null,
  permanentSubdivisionCode: null,
  completeSections: OLD_SECTIONS,
  pendingSections: ['personal', 'education'],
};

describe('the start rule and the pending sections', () => {
  it('TC-R1-61-34 the start rule does not use the new fields', () => {
    const item = buildDriveItem(repoDrive('wbp_cons_2024'), OLD, 'open');
    expect(item.eligibility.overall).not.toBe('profile_incomplete');
    expect(item.eligibility.missingSections).toEqual([]);
    const done = buildDriveItem(
      repoDrive('wbp_cons_2024'),
      { ...OLD, pendingSections: [] },
      'open',
    );
    expect(item).toStrictEqual(done);
    expect(REQUIRED_SECTIONS).toEqual(['personal', 'address']);
  });
});
