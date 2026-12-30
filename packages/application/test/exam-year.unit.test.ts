// The exam year of the profile in the application form (R1-152): the year fields of a drive take
// the year of the education section of the profile. A missing year is never typed in the form.
import { driveValuesOf } from '@prb/eligibility';
import type { ExamYears, ProfileFacts } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { checkSection } from '../src/check.js';
import { effectiveValues, mergeSection, storedWithResult } from '../src/merge.js';
import { profileFormValues } from '../src/profile-values.js';
import { parseDraftView } from '../src/view-schema.js';
import { buildDraftView, sectionStates } from '../src/view.js';
import { draftProfileOf, editedDrive, repoDrive, rulesOf } from './support/drives.js';

const CONS = repoDrive('wbp_cons_2024');
const SI = repoDrive('wbp_si_2024');
const FACTS: ProfileFacts = {
  dateOfBirth: '1995-06-15',
  gender: 'male',
  category: 'UR',
  permanentStateCode: 'IN-WB',
  permanentDistrictCode: null,
  permanentSubdivisionCode: null,
};
const YEARS: ExamYears = { madhyamik: 2011, higher_secondary: 2013, graduation: 2016 };
const NONE: ExamYears = { madhyamik: null, higher_secondary: null, graduation: null };

const facts = (examYears: ExamYears): ProfileFacts => ({ ...FACTS, examYears });

/** The state of the education section for the stored values. */
function stateOf(rules: RuleConfig, stored: Record<string, unknown>, examYears: ExamYears): string {
  const profile = profileFormValues(facts(examYears), rules);
  const { result } = storedWithResult(rules, stored, profile);
  const states = sectionStates(rules, ['education'], stored, profile, result);
  return states.find((section) => section.id === 'education')?.state ?? 'none';
}

function viewOf(profileFacts: ProfileFacts, fieldValues: Record<string, unknown>) {
  return buildDraftView({
    facts: CONS.facts,
    rules: CONS.rules,
    window: 'open',
    draft: {
      version: 2,
      fieldValues,
      savedSections: ['education'],
      updatedAt: new Date('2024-03-10T06:30:00.000Z'),
      declarations: {},
    },
    profile: profileFormValues(profileFacts, CONS.rules),
    birthDate: '1995-06-15',
    files: [],
    applicant: { name: 'ANANYA MONDAL', fatherName: null, motherName: null },
    draftProfile: draftProfileOf(),
    applicantName: 'ANANYA MONDAL',
  });
}

describe('the exam years of the profile', () => {
  it('TC-R1-152-40 a year goes only to a number field that the drive has', () => {
    const all = profileFormValues(facts(YEARS), SI.rules);
    expect(all.values).toMatchObject({ class_x_year: 2011, hs_year: 2013, graduation_year: 2016 });
    expect(all.fromProfile.slice(-3)).toEqual(['class_x_year', 'hs_year', 'graduation_year']);
    expect(all.examYears).toEqual({ class_x_year: 2011, hs_year: 2013, graduation_year: 2016 });

    const { rules } = editedDrive('wbp_cons_2024', (config) => {
      const form = rulesOf(config).form as { fields: Record<string, unknown>[] };
      const optional = form.fields.find((field) => field.id === 'graduation_year');
      if (optional === undefined) throw new Error('no field');
      form.fields = form.fields.filter((field) => field !== optional);
      const { id, section, label } = optional;
      form.fields.push({ id, section, label, type: 'text', maxLength: 4, required: false });
    });
    const some = profileFormValues(facts(YEARS), rules);
    expect(some.examYears).toEqual({ class_x_year: 2011, hs_year: 2013 });
    expect(some.fromProfile).not.toContain('graduation_year');

    const bare: RuleConfig = {
      ...CONS.rules,
      form: {
        ...CONS.rules.form,
        fields: CONS.rules.form.fields.filter((field) => !field.id.endsWith('_year')),
      },
    };
    expect(profileFormValues(facts(YEARS), bare)).toEqual(profileFormValues(FACTS, bare));
  });

  it('TC-R1-152-41 a missing level is null and gives no value', () => {
    const profile = profileFormValues(facts({ ...YEARS, madhyamik: null }), SI.rules);
    expect(profile.examYears).toEqual({ class_x_year: null, hs_year: 2013, graduation_year: 2016 });
    expect(profile.fromProfile).not.toContain('class_x_year');
    expect(profile.values).not.toHaveProperty('class_x_year');
    expect(driveValuesOf(facts(YEARS), SI.rules)).toEqual(driveValuesOf(FACTS, SI.rules));
  });

  it('TC-R1-152-42 a typed year of an old draft: the year of the profile applies', () => {
    const stored = { class_x_year: 2011, hs_passed: true, hs_year: 2013, graduation_year: 2016 };
    expect(stateOf(CONS.rules, stored, YEARS)).toBe('complete');
    expect(stateOf(CONS.rules, stored, { ...YEARS, madhyamik: 2010 })).toBe('incomplete');
    // The optional field: the typed year is not used, and the candidate sees the step again.
    const missing = { ...YEARS, graduation: null };
    expect(stateOf(CONS.rules, stored, missing)).toBe('incomplete');
    const profile = profileFormValues(facts(missing), CONS.rules);
    expect(effectiveValues(CONS.rules, stored, profile).effective).toEqual({
      ...profileFormValues(FACTS, CONS.rules).values,
      class_x_year: 2011,
      hs_passed: true,
      hs_year: 2013,
    });
    // After a save of the step, the empty optional field is complete.
    const saved = mergeSection(CONS.rules, 'education', { hs_passed: true }, stored, profile);
    expect(saved.stored).toEqual({ class_x_year: 2011, hs_passed: true, hs_year: 2013 });
    expect(stateOf(CONS.rules, saved.stored, missing)).toBe('complete');
    // A required field with no year.
    expect(stateOf(CONS.rules, stored, NONE)).toBe('incomplete');
  });

  it('TC-R1-152-43 a year in a body is refused, with a year in the profile and with none', () => {
    for (const examYears of [YEARS, NONE]) {
      const check = checkSection(
        CONS.rules,
        'education',
        { class_x_year: 2005, hs_passed: false },
        {},
        profileFormValues(facts(examYears), CONS.rules),
      );
      expect(check.issues).toEqual([
        { path: 'values.class_x_year', fieldId: 'class_x_year', code: 'from_profile', params: {} },
      ]);
    }
    const none = checkSection(
      CONS.rules,
      'education',
      { hs_passed: true },
      {},
      profileFormValues(facts(NONE), CONS.rules),
    );
    expect(none.issues.map(({ fieldId, code }) => [fieldId, code])).toEqual([
      ['class_x_year', 'required'],
      ['hs_year', 'required'],
    ]);
  });

  it('TC-R1-152-44 facts with no exam years (a snapshot) keep the year as an answer', () => {
    const profile = profileFormValues(FACTS, CONS.rules);
    expect(profile).not.toHaveProperty('examYears');
    expect(profile.fromProfile).not.toContain('class_x_year');
    const check = checkSection(
      CONS.rules,
      'education',
      { class_x_year: 2005, hs_passed: false },
      {},
      profile,
    );
    expect(check.issues).toEqual([]);
    expect(check.stored).toEqual({ class_x_year: 2005, hs_passed: false });
  });

  it('TC-R1-152-49 the view has the years also of the hidden fields, and an old view still parses', () => {
    const view = viewOf(facts({ ...YEARS, graduation: null }), {
      class_x_year: 2011,
      hs_passed: false,
    });
    expect(view.values).not.toHaveProperty('hs_year');
    expect(view.examYears).toEqual({ class_x_year: 2011, hs_year: 2013, graduation_year: null });
    const json = JSON.parse(JSON.stringify(view)) as Record<string, unknown>;
    expect(parseDraftView(json)?.examYears).toEqual(view.examYears);
    const old = Object.fromEntries(Object.entries(json).filter(([key]) => key !== 'examYears'));
    expect(parseDraftView(old)).not.toBeNull();
    expect(parseDraftView(old)).not.toHaveProperty('examYears');
    expect(viewOf(FACTS, {})).not.toHaveProperty('examYears');
  });
});
