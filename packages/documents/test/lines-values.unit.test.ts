// The value text of a line of the drive file (R1-88, plan Task 4, decision P9). The views are made
// with the test drive DRV_EFR of the test world; the expected values are the values of the
// test-case file.
import { describe, expect, it } from 'vitest';
import { pdfLinesOf } from '../src/legacy/lines.js';
import {
  E1,
  E2,
  E3,
  PDF_EFR,
  efrDrive,
  efrView,
  withValues,
} from '../src/test-support/efr-seed.js';
import type { LegacyCandidate } from '../src/test-support/legacy-seed.js';

type DriveEdit = (config: Record<string, unknown>) => void;

/** L_E1: the 11 lines of E1, in the order of PDF_EFR. */
const L_E1 = [
  { label: 'EFR Community', value: 'Rabha' },
  { label: 'Ex-Agniveer', value: 'Yes' },
  { label: 'Agniveer Service (Years)', value: '4' },
  { label: 'NCC Certificate', value: 'B Certificate' },
  { label: 'Computer Knowledge', value: 'Yes' },
  { label: 'Driving Licence', value: 'Yes' },
  { label: 'Driving Licence No.', value: 'WB-TEST-0099' },
  { label: 'Driving Licence Valid To', value: '14/04/2031' },
  { label: 'Height (cm)', value: '168.5' },
  { label: 'Criminal Case', value: 'No' },
  { label: 'Village (Bengali)', value: 'কালচিনি' },
];

/** L_E2: the 10 lines of E2 (the line `Driving Licence No.` has the rule omit). */
const L_E2 = [
  { label: 'EFR Community', value: 'Rabha' },
  { label: 'Ex-Agniveer', value: 'No' },
  { label: 'Agniveer Service (Years)', value: 'Not Applicable' },
  { label: 'NCC Certificate', value: '' },
  { label: 'Computer Knowledge', value: 'No' },
  { label: 'Driving Licence', value: 'No' },
  { label: 'Driving Licence Valid To', value: 'Not Applicable' },
  { label: 'Height (cm)', value: '170.0' },
  { label: 'Criminal Case', value: 'No' },
  { label: 'Village (Bengali)', value: '' },
];

function linesOf(candidate: LegacyCandidate, edit?: DriveEdit) {
  const pdf = efrDrive(edit).facts.pdf;
  if (pdf === undefined) throw new Error('no pdf block');
  return pdfLinesOf(efrView(candidate, edit), pdf);
}

/** The value of the pair with the label (undefined: no such pair). */
function valueOf(candidate: LegacyCandidate, label: string, edit?: DriveEdit): string | undefined {
  return linesOf(candidate, edit).find((pair) => pair.label === label)?.value;
}

/** A change of 1 form field of DRV_EFR. */
function fieldEdit(id: string, change: (field: Record<string, unknown>) => void): DriveEdit {
  return (config) => {
    const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
    const field = rules.form.fields.find((item) => item.id === id);
    if (field === undefined) throw new Error('no field');
    change(field);
  };
}

describe('the value text of a line of the drive file', () => {
  it('TC-R1-88-18 a yes/no value prints Yes or No; no value and a wrong type print empty', () => {
    const edit = fieldEdit('computer_knowledge', (field) => {
      field.required = false;
    });
    const cases: [unknown, string][] = [
      [true, 'Yes'],
      [false, 'No'],
      [undefined, ''],
      ['true', ''],
    ];
    for (const [value, text] of cases) {
      expect(
        valueOf(withValues(E1, { computer_knowledge: value }), 'Computer Knowledge', edit),
        String(value),
      ).toBe(text);
    }
  });

  it('TC-R1-88-19 a pick-list value prints the en label of the option of the drive file', () => {
    const cases: [string, string][] = [
      ['rabha', 'Rabha'],
      ['kachari', 'Kachari (Jharua)'],
      ['koch_rajbansi', 'Koch/Rajbanshi'],
      ['jalda', 'Jalda'],
      ['', ''],
      ['old_code', 'old_code'],
    ];
    for (const [value, text] of cases) {
      expect(valueOf(withValues(E1, { efr_community: value }), 'EFR Community'), value).toBe(text);
    }
  });

  it('TC-R1-88-20 a number prints with the decimals of the field', () => {
    for (const [value, text] of [
      [0, '0'],
      [1, '1'],
      [4, '4'],
    ] as const) {
      expect(
        valueOf(withValues(E1, { agniveer_years: value }), 'Agniveer Service (Years)'),
        text,
      ).toBe(text);
    }
    for (const [value, text] of [
      [100, '100.0'],
      [168.5, '168.5'],
      [170, '170.0'],
      [249.9, '249.9'],
      [250, '250.0'],
    ] as const) {
      expect(valueOf(withValues(E1, { height_cm: value }), 'Height (cm)'), text).toBe(text);
    }
    expect(valueOf(withValues(E1, { height_cm: '170' }), 'Height (cm)')).toBe('');
  });

  it('TC-R1-88-21 a date prints dd/mm/yyyy with no time zone change', () => {
    const cases: [string, string][] = [
      ['2031-04-14', '14/04/2031'],
      ['2000-02-29', '29/02/2000'],
      ['2026-12-31', '31/12/2026'],
      ['2027-01-01', '01/01/2027'],
      ['', ''],
    ];
    const check = (list: [string, string][]) => {
      for (const [value, text] of list) {
        expect(
          valueOf(withValues(E1, { driving_licence_valid_to: value }), 'Driving Licence Valid To'),
          value,
        ).toBe(text);
      }
    };
    check(cases);
    const zone = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      check(cases.slice(0, 4));
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('TC-R1-88-22 a text prints as stored, also Bengali text', () => {
    expect(valueOf(E1, 'Driving Licence No.')).toBe('WB-TEST-0099');
    const long = 'ক'.repeat(99) + 'X';
    expect(Array.from(long)).toHaveLength(100);
    for (const value of ['কালচিনি', 'জ\u09dfগাঁ', 'শ\u09cd\u200dরী রাম', 'Kalchini', long]) {
      expect(valueOf(withValues(E1, { village_bn: value }), 'Village (Bengali)'), value).toBe(
        value,
      );
    }
  });

  it('TC-R1-88-23 a field that showIf hides prints Not Applicable or no line; its stored value never prints', () => {
    const e2 = linesOf(E2);
    expect(e2).toEqual(L_E2);
    expect(e2.some((pair) => pair.label === 'Driving Licence No.')).toBe(false);
    const e3 = linesOf(E3);
    expect(e3).toEqual(e2);
    const text = JSON.stringify(e3);
    for (const stale of ['WB-OLD-0001', '01/01/2030', '2030-01-01']) {
      expect(text.includes(stale), stale).toBe(false);
    }
  });

  it('TC-R1-88-25 the lines are in the order of the block', () => {
    expect(linesOf(E1)).toEqual(L_E1);
    const reverse: DriveEdit = (config) => {
      const pdf = config.pdf as { lines: unknown[] };
      pdf.lines.reverse();
    };
    expect(linesOf(E1, reverse)).toEqual([...L_E1].reverse());
  });

  it('TC-R1-88-27 the label of a line is the en text of the block, not the label of the form field', () => {
    const lines = linesOf(E1);
    expect(lines[0]?.label).toBe('EFR Community');
    const text = JSON.stringify(lines);
    expect(text.includes('Community (EFR)')).toBe(false);
    for (const entry of PDF_EFR.lines) {
      const bn = (entry.label as { bn: string }).bn;
      expect(text.includes(bn), bn).toBe(false);
    }
    expect(efrDrive().facts.pdf?.lines[0]?.label.bn).toBe('ইএফআর সম্প্রদায়'.normalize('NFC'));
  });
});
