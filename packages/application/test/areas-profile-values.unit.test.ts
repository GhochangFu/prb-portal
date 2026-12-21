import { describe, expect, it } from 'vitest';
import { effectiveValues } from '../src/merge.js';
import { profileFormValues } from '../src/profile-values.js';
import { repoDrive } from './support/drives.js';
import { P_HILL, P_PLAIN, efr, efrRules } from './support/efr.js';
import type { JsonObject } from './support/drives.js';

/** The fixture without the fields `bengali` and `hill_area`, the rule and `profileAreas`. */
function v1(config: JsonObject): void {
  const rules = efrRules(config);
  const form = rules.form as { fields: { id: string }[] };
  form.fields = form.fields.filter((field) => field.id !== 'bengali' && field.id !== 'hill_area');
  (rules.eligibility as { rules: unknown[] }).rules = [];
  delete rules.profileAreas;
}

/** The fixture with the hill list `['55']`. */
function v2(config: JsonObject): void {
  const [area] = efrRules(config).profileAreas as JsonObject[];
  if (area === undefined) throw new Error('no area');
  area.subdivisions = ['55'];
}

describe('R1-87 the profile form values of an area field', () => {
  it('TC-R1-87-45 an existing drive keeps the profile fields of R1-14', () => {
    const { rules } = repoDrive('wbp_cons_2024', 2);
    const profile = profileFormValues(P_HILL, rules);
    expect(profile.fromProfile).toStrictEqual([
      'birth_date',
      'gender',
      'category',
      'domicile_state',
      'ews',
    ]);
    expect(profile).toStrictEqual(
      profileFormValues(
        { ...P_HILL, permanentDistrictCode: null, permanentSubdivisionCode: null },
        rules,
      ),
    );
  });

  it('R1-87 P6 profileFormValues has the area field after the keys of R1-14', () => {
    const { rules } = efr();
    const profile = profileFormValues(P_HILL, rules);
    expect(profile.values.hill_area).toBe(true);
    expect(profile.fromProfile).toStrictEqual([
      'birth_date',
      'gender',
      'category',
      'domicile_state',
      'hill_area',
    ]);
  });

  it('TC-R1-87-65 (unit) the re-check of a v1 application takes the area value of its facts', () => {
    const { rules: rulesV1 } = efr(v1);
    const { rules: rulesV2 } = efr(v2);
    const stored = profileFormValues(P_HILL, rulesV1).values;
    expect(Object.keys(stored)).toStrictEqual([
      'birth_date',
      'gender',
      'category',
      'domicile_state',
    ]);
    const snapshot = effectiveValues(rulesV2, stored, profileFormValues(P_HILL, rulesV2));
    expect(snapshot.effective.hill_area).toBe(true);
    expect(snapshot.result.overall).not.toBe('not_eligible');
    // The current profile after a move to a plain subdivision gives another value: the caller
    // must use the facts of the snapshot.
    const current = effectiveValues(rulesV2, stored, profileFormValues(P_PLAIN, rulesV2));
    expect(current.effective.hill_area).toBe(false);
  });
});
