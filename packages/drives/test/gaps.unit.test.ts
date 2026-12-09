import { describe, expect, it } from 'vitest';
import { loadDriveConfig, runDrive } from '../src/index.js';
import type { RunnerReport } from '../src/index.js';
import { gapBirthDate, gapValues } from '../src/gaps.js';
import { edited, getAt, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { candidateBytes, files32, sample32, sampleExpected32 } from './support/candidates.js';
import { driveBytes, drivePath } from './support/files.js';

const CODE = 'kp_cons_2024';
const GAP_FIELDS = ['category', 'gender', 'domicile_state', 'service_group'];

function runGaps(config: FileCopy, gapFields: unknown[] = GAP_FIELDS): RunnerReport {
  const candidate = { id: 'c32-sample', values: sample32(), expected: sampleExpected32() };
  return runDrive(files32(candidateBytes(CODE, [candidate], { gapFields }), null, config));
}

function committedFile(): FileCopy {
  return { bytes: driveBytes(CODE), path: drivePath(CODE) };
}

function rulesOf(copy: FileCopy) {
  const loaded = loadDriveConfig(copy.bytes, copy.path);
  if (!loaded.ok) {
    throw new Error(JSON.stringify(loaded.errors));
  }
  return loaded.rules;
}

/** A copy of exam 32 without the entry of a list with this id. */
function without(list: string, id: string): FileCopy {
  return edited(CODE, (root) => {
    const entries = getAt(root, list) as JsonObject[];
    const index = entries.findIndex((entry) => entry.id === id);
    removeAt(root, `${list}[${String(index)}]`);
  });
}

/** Each combination of the 3 lists, as `category/gender/domicile` texts. */
function combinations(categories: string[], genders: string[], domiciles: string[]): string[] {
  return categories.flatMap((category) =>
    genders.flatMap((gender) => domiciles.map((domicile) => `${category}/${gender}/${domicile}`)),
  );
}

describe('the gap check', () => {
  it('TC-R1-10-34 (b) a missing band gives 1 gap for each combination without a band', () => {
    const report = runGaps(without('rules.age.bands', 'ct'));
    expect(report.status).toBe('failed');
    expect(report.mismatches).toEqual([]);
    expect(report.passed).toBe(1);
    expect(report.gaps).toHaveLength(12);
    for (const gap of report.gaps) {
      expect(Object.keys(gap)).toEqual(['values', 'ageResult']);
      expect(gap.ageResult).toBe('no_band');
      expect(Object.keys(gap.values)).toEqual(GAP_FIELDS);
      expect(gap.values.service_group).toBe('N');
    }
    const found = report.gaps.map(
      (gap) =>
        `${String(gap.values.category)}/${String(gap.values.gender)}/${String(gap.values.domicile_state)}`,
    );
    expect(found).toEqual(combinations(['C', 'T'], ['M', 'F', 'T'], ['36', '10']));
  });

  it('TC-R1-10-34 (c) a missing fee row gives 1 gap for each combination without a fee', () => {
    const report = runGaps(without('rules.fee.rows', 'fee_sc_st'));
    expect(report.status).toBe('failed');
    expect(report.gaps).toHaveLength(48);
    for (const gap of report.gaps) {
      expect(Object.keys(gap)).toEqual(['values', 'fee']);
      expect(gap.fee).toBe('no_fee_rule');
      expect(['C', 'T']).toContain(gap.values.category);
    }
    const groups = new Set(report.gaps.map((gap) => gap.values.service_group));
    expect([...groups]).toEqual(['E', 'H', 'C', 'N']);
  });

  it('TC-R1-10-34 (b, c) a missing band and fee row give 1 entry with both', () => {
    const config = edited(CODE, (root) => {
      const bands = getAt(root, 'rules.age.bands') as JsonObject[];
      removeAt(root, `rules.age.bands[${String(bands.findIndex((band) => band.id === 'ct'))}]`);
      removeAt(root, 'rules.fee.rows[0]');
    });
    const report = runGaps(config);
    expect(report.gaps).toHaveLength(48);
    expect(
      report.gaps.filter((gap) => gap.ageResult === 'no_band' && gap.fee === 'no_fee_rule'),
    ).toHaveLength(12);
    expect(Object.keys(report.gaps.find((gap) => gap.ageResult !== undefined) ?? {})).toEqual([
      'values',
      'ageResult',
      'fee',
    ]);
  });

  it('TC-R1-10-34 the committed exam 32 file has no gap', () => {
    const report = runGaps(committedFile());
    expect(report.status).toBe('passed');
    expect(report.gaps).toEqual([]);
    // TC-R1-10-90 (owner fix F1): the list holds each field of a band or fee `when`.
    const yesNo = runGaps(committedFile(), ['ews', 'nco', 'category', 'gender', 'service_group']);
    expect(yesNo.status).toBe('passed');
  });

  it('TC-R1-10-34 a gapFields entry that is not a field gives invalid_value', () => {
    const report = runGaps(committedFile(), ['no_such_field']);
    expect(report.status).toBe('invalid_file');
    expect(report.errors).toEqual([{ path: 'gapFields[0]', code: 'invalid_value', params: {} }]);
    expect(report.gaps).toEqual([]);
  });

  it('TC-R1-10-34 the values of a gap field', () => {
    const rules = rulesOf(committedFile());
    expect(gapValues(rules, 'category')).toEqual(['G', 'A', 'B', 'O', 'C', 'T']);
    expect(gapValues(rules, 'gender')).toEqual(['M', 'F', 'T']);
    // The code that a condition names, then the first other code.
    expect(gapValues(rules, 'domicile_state')).toEqual(['36', '10']);
    expect(gapValues(rules, 'service_group')).toEqual(['E', 'H', 'C', 'N']);
    expect(gapValues(rules, 'ews')).toEqual([true, false]);
    // A pick-list whose codes no condition names: the first code only.
    const unnamed = rulesOf(
      edited(CODE, (root) => {
        setAt(root, 'rules.eligibility.rules', []);
        const fields = getAt(root, 'rules.form.fields') as JsonObject[];
        for (const field of fields) {
          if (
            field.id === 'service_years' ||
            field.id === 'service_months' ||
            field.id === 'service_days'
          ) {
            delete field.showIf;
          }
        }
        const bands = getAt(root, 'rules.age.bands') as JsonObject[];
        setAt(
          root,
          'rules.age.bands',
          bands.filter((band) => band.id === 'g_mf'),
        );
        setAt(root, 'rules.age.bands[0].when', { op: 'eq', field: 'category', value: 'G' });
      }),
    );
    expect(gapValues(unnamed, 'service_group')).toEqual(['N']);
    expect(gapValues(unnamed, 'domicile_state')).toEqual(['36']);
    expect(gapValues(unnamed, 'birth_date')).toEqual([]);
  });

  it('TC-R1-10-34 the birth date of the gap check', () => {
    // The widest band of exam 32 is `ex` (18 to 40): 2024-01-01 minus 29 years.
    expect(gapBirthDate(rulesOf(committedFile()))).toBe('1995-01-01');
    // 2 bands of the same width: the first band is used.
    const first = edited(CODE, (root) => {
      setAt(root, 'rules.age.bands[0].minYears', 20);
      setAt(root, 'rules.age.bands[0].maxYears', 42);
      setAt(root, 'rules.age.bands[1].maxYears', 40);
    });
    expect(gapBirthDate(rulesOf(first))).toBe('1993-01-01');
    // 29 February goes back to 28 February.
    const leap = edited(CODE, (root) => {
      setAt(root, 'ageReferenceDate', '2024-02-29');
      setAt(root, 'rules.age.referenceDate', '2024-02-29');
    });
    expect(gapBirthDate(rulesOf(leap))).toBe('1995-02-28');
    const leapToLeap = edited(CODE, (root) => {
      setAt(root, 'ageReferenceDate', '2024-02-29');
      setAt(root, 'rules.age.referenceDate', '2024-02-29');
      setAt(root, 'rules.age.bands[0].maxYears', 38);
    });
    // floor((18 + 38) / 2) = 28 years: 1996 is a leap year.
    expect(gapBirthDate(rulesOf(leapToLeap))).toBe('1996-02-29');
  });
});
