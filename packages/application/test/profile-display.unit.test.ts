// R1-93 (owner decision 2026-12-21, point 2): a candidate whose profile category is EWS sees 1 line
// "Category: EWS" in the application form and the preview; the separate EWS line does not show.
// The drive values stay the same (category G, ews true).
import { PROFILE_FIELDS, driveValuesOf } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import { PROFILE_DISPLAY_FIELDS, profileDisplayOf } from '../src/profile-display.js';
import { repoDrive } from './support/drives.js';

function view(category: string | null, fromProfile: readonly string[]) {
  return { fromProfile, profile: { personal: { category } } };
}

describe('R1-93 the profile lines of the category', () => {
  it('TC-R1-93-01 profile EWS: the category line says EWS and the ews line is hidden', () => {
    expect(profileDisplayOf(view('EWS', ['dob', 'gender', 'category', 'ews']))).toStrictEqual({
      categoryEws: true,
      hidden: ['ews'],
    });
  });

  it('TC-R1-93-02 another profile category changes nothing', () => {
    for (const category of ['UR', 'SC', 'ST', 'OBC', null]) {
      expect(profileDisplayOf(view(category, ['category', 'ews']))).toStrictEqual({
        categoryEws: false,
        hidden: [],
      });
    }
  });

  it('TC-R1-93-03 profile EWS with no category line from the profile keeps the ews line', () => {
    expect(profileDisplayOf(view('EWS', ['ews']))).toStrictEqual({
      categoryEws: false,
      hidden: [],
    });
    expect(profileDisplayOf(view('EWS', ['category']))).toStrictEqual({
      categoryEws: true,
      hidden: [],
    });
  });

  it('TC-R1-93-04 the field IDs are the profile field IDs of @prb/eligibility', () => {
    expect(PROFILE_DISPLAY_FIELDS).toStrictEqual({
      category: PROFILE_FIELDS.category,
      ewsAnswer: PROFILE_FIELDS.ews,
    });
  });

  it('TC-R1-93-05 the drive values of an EWS profile stay category G and ews true', () => {
    const rules = repoDrive('wbp_cons_2024').rules;
    const sets = driveValuesOf(
      {
        dateOfBirth: '1995-06-15',
        gender: 'male',
        category: 'EWS',
        permanentStateCode: 'IN-WB',
        permanentDistrictCode: null,
        permanentSubdivisionCode: null,
      },
      rules,
    );
    expect(sets).toHaveLength(1);
    expect(sets[0]?.[PROFILE_FIELDS.category]).toBe('G');
    expect(sets[0]?.[PROFILE_FIELDS.ews]).toBe(true);
  });
});
