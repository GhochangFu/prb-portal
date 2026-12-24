// R1-67: the category text of the drive for the profile category of the candidate.
import type { FieldConfig, RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { buildDriveItem } from '../src/item.js';
import type { ProfileInput } from '../src/item.js';
import { categoryLabelOf } from '../src/mapping.js';
import { precheckDrive } from '../src/precheck.js';
import type { DriveListItem } from '../src/types.js';
import { canStartOf } from '../src/window.js';
import { editedDrive, repoDrive, withoutOption } from './support/drives.js';
import type { LoadedDrive } from './support/drives.js';

const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

/** A complete profile: born 1995-06-15, male, IN-WB, with the category. */
function full(category: string | null): ProfileInput {
  return {
    dateOfBirth: '1995-06-15',
    gender: 'male',
    category,
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
    completeSections: ALL_SECTIONS,
    pendingSections: [],
  };
}

/** The drive with its rules changed in memory (for a shape that the drive check refuses). */
function withFields(
  drive: LoadedDrive,
  change: (fields: readonly FieldConfig[]) => FieldConfig[],
): LoadedDrive {
  const rules: RuleConfig = {
    ...drive.rules,
    form: { ...drive.rules.form, fields: change(drive.rules.form.fields) },
  };
  return { facts: drive.facts, rules };
}

/**
 * The item only adds the key: the other keys are the facts of the drive and the result of
 * precheckDrive for the same drive and profile, and categoryLabel is the last key.
 */
function expectOnlyAdds(item: DriveListItem, drive: LoadedDrive, profile: ProfileInput): void {
  const { eligibility, ...withLabel } = item;
  const rest: Record<string, unknown> = { ...withLabel };
  delete rest.categoryLabel;
  const { facts } = drive;
  const head = {
    driveCode: facts.driveCode,
    version: facts.version,
    names: { en: facts.names.en, bn: facts.names.bn },
    advertisementNo: facts.advertisementNo,
    opensAt: facts.opensAt,
    closesAt: facts.closesAt,
    window: 'open',
  };
  expect(Object.keys(item).at(-1)).toBe('categoryLabel');
  if (profile.category === null || !profile.completeSections.includes('address')) {
    expect({ ...rest, overall: eligibility.overall }).toStrictEqual({
      ...head,
      fee: null,
      canStart: false,
      overall: 'profile_incomplete',
    });
    return;
  }
  const result = precheckDrive(drive.rules, {
    dateOfBirth: profile.dateOfBirth,
    gender: profile.gender ?? '',
    category: profile.category,
    permanentStateCode: profile.permanentStateCode ?? '',
    permanentDistrictCode: profile.permanentDistrictCode,
    permanentSubdivisionCode: profile.permanentSubdivisionCode,
  });
  expect({ ...rest, overall: eligibility.overall }).toStrictEqual({
    ...head,
    fee: result.onlinePaise === null ? null : { onlinePaise: result.onlinePaise },
    canStart: canStartOf('open', result.overall),
    overall: result.overall,
  });
}

function itemOf(drive: LoadedDrive, profile: ProfileInput): DriveListItem {
  const item = buildDriveItem(drive, profile, 'open');
  expectOnlyAdds(item, drive, profile);
  return item;
}

const GENERAL = { en: 'General', bn: 'সাধারণ' };
const SC = { en: 'SC', bn: 'তফসিলি জাতি' };
const ST = { en: 'ST', bn: 'তফসিলি উপজাতি' };
const OBC = { en: 'OBC', bn: 'ওবিসি' };
/** R1-95: the text of the application form (apply.categoryEws), not the label of the option E. */
const EWS = { en: 'EWS', bn: 'ইডব্লিউএস' };

describe('categoryLabel of the drive item (R1-67)', () => {
  it('TC-R1-67-01 (unit) the label of each category is the option label of the drive file', () => {
    const expected = { UR: GENERAL, SC, ST, OBC };
    for (const code of ['wbp_cons_2024', 'kp_cons_2024']) {
      const drive = repoDrive(code);
      for (const [category, label] of Object.entries(expected)) {
        const item = itemOf(drive, full(category));
        expect(item.categoryLabel, `${code} ${category}`).toStrictEqual(label);
        expect(item.categoryLabel?.bn).toBe(item.categoryLabel?.bn.normalize('NFC'));
      }
    }
    const si = itemOf(repoDrive('wbp_si_2024'), full('EWS'));
    expect(si.categoryLabel).toStrictEqual(EWS);
    expect(si.categoryLabel?.bn).toBe(EWS.bn.normalize('NFC'));
  });

  it('TC-R1-95-01 the profile category EWS shows as EWS, with and without the option E', () => {
    for (const code of ['wbp_cons_2024', 'kp_cons_2024', 'kp_si_2023', 'wbp_si_2024']) {
      expect(itemOf(repoDrive(code), full('EWS')).categoryLabel, code).toStrictEqual(EWS);
      // The other candidates of the same option keep its label.
      expect(itemOf(repoDrive(code), full('UR')).categoryLabel, code).toStrictEqual(GENERAL);
    }
    const [a, b] = ['EWS', 'EWS'].map((c) => itemOf(repoDrive('wbp_cons_2024'), full(c)));
    // Each answer has its own object.
    expect(a?.categoryLabel).not.toBe(b?.categoryLabel);
  });

  it('TC-R1-67-03 (unit) OBC on a past drive with A and B and no O: null', () => {
    const past = editedDrive('wbp_cons_2024', (c) => {
      withoutOption(c, 'category', 'O');
    });
    const item = itemOf(past, full('OBC'));
    expect(item.categoryLabel).toBeNull();
    expect(JSON.stringify(item)).not.toContain('OBC-A');
    expect(JSON.stringify(item)).not.toContain('OBC-B');
    expect(itemOf(repoDrive('wbp_cons_2024'), full('OBC')).categoryLabel).toStrictEqual(OBC);
  });

  it('TC-R1-67-04 no category field, no matching option, a wrong type: null', () => {
    const drive = repoDrive('wbp_cons_2024');
    // (a) No field `category` (the drive check refuses this copy: the rules name the field).
    const noField = withFields(drive, (fields) => fields.filter((f) => f.id !== 'category'));
    // (b) No option C.
    const noC = editedDrive('wbp_cons_2024', (c) => {
      withoutOption(c, 'category', 'C');
    });
    // (c) The field `category` of type text.
    const text = withFields(drive, (fields) =>
      fields.map((f) =>
        f.id === 'category' ? ({ id: f.id, label: f.label, type: 'text' } as FieldConfig) : f,
      ),
    );
    // (d) No option E and no option G (the drive check refuses this copy: the rules name G).
    const noEG = withFields(drive, (fields) =>
      fields.map((f) =>
        f.id === 'category' && f.type === 'pick_list'
          ? { ...f, options: f.options.filter((o) => o.code !== 'E' && o.code !== 'G') }
          : f,
      ),
    );
    const cases: [LoadedDrive, string][] = [
      [noField, 'UR'],
      [noC, 'SC'],
      [text, 'UR'],
      [noEG, 'EWS'],
    ];
    for (const [shape, category] of cases) {
      let item: DriveListItem | undefined;
      expect(() => {
        item = buildDriveItem(shape, full(category), 'open');
      }).not.toThrow();
      expect(item?.categoryLabel, category).toBeNull();
      expect(categoryLabelOf(shape.rules, category), category).toBeNull();
    }
  });

  it('TC-R1-67-05 (unit) no category in the profile, profile not complete: null', () => {
    const drive = repoDrive('wbp_cons_2024');
    for (const profile of [full(null), { ...full('UR'), completeSections: ['personal'] }]) {
      const item = itemOf(drive, profile);
      expect(item.eligibility.overall).toBe('profile_incomplete');
      expect(item.fee).toBeNull();
      expect(item.categoryLabel).toBeNull();
    }
    for (const category of ['XYZ', '__proto__']) {
      let item: DriveListItem | undefined;
      expect(() => {
        item = buildDriveItem(drive, full(category), 'open');
      }).not.toThrow();
      expect(item?.categoryLabel, category).toBeNull();
    }
    for (const category of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(categoryLabelOf(drive.rules, category), category).toBeNull();
    }
  });
});
