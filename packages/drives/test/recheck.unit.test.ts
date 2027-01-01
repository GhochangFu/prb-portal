import { describe, expect, it } from 'vitest';
import { loadDriveConfigText, recheckApplications } from '../src/index.js';
import type { DriveConfigResult, RecheckApplication, RecheckResult } from '../src/index.js';
import { a0007, apps } from './support/apps.js';
import { getAt, removeAt, setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { driveText } from './support/files.js';

const CODE = 'kp_cons_2024';

function loaded(text: string): DriveConfigResult & { ok: true } {
  const result = loadDriveConfigText(text);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result;
}

/** A copy of the committed `v1` of `kp_cons_2024` as another version, with the change. */
function copyOf(version: number, change: (config: JsonObject) => void): DriveConfigResult {
  const config = JSON.parse(driveText(CODE)) as JsonObject;
  setAt(config, 'version', version);
  setAt(config, 'rules.version', `${CODE}.v${String(version)}`);
  change(config);
  return loaded(`${JSON.stringify(config, null, 2)}\n`);
}

function indexOfId(config: JsonObject, listPath: string, id: string): number {
  const list = getAt(config, listPath) as { id: string }[];
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) {
    throw new Error(`no entry ${id}`);
  }
  return index;
}

/** Sets the application fee of the fee row `fee_full`. */
function setFullFee(config: JsonObject, paise: number): void {
  const row = indexOfId(config, 'rules.fee.rows', 'fee_full');
  setAt(config, `rules.fee.rows[${String(row)}].applicationFee`, paise);
}

/** `K1`: the committed `v1` of `kp_cons_2024`. */
const K1 = loaded(driveText(CODE));
/** `K2`: `corrigendum()` (`closesAt` 2024-03-31T23:59:59+05:30, `fee_full` application fee 16000). */
const K2 = copyOf(2, (config) => {
  config.closesAt = '2024-03-31T23:59:59+05:30';
  setFullFee(config, 16000);
});
/** `K3`: `thirdVersion()` (as `K2`, and the advertisement number `KPCONSLADYCONS24/C2`). */
const K3 = copyOf(3, (config) => {
  config.closesAt = '2024-03-31T23:59:59+05:30';
  config.advertisementNo = 'KPCONSLADYCONS24/C2';
  setFullFee(config, 16000);
});
/** `K2A`: version 2 with `maxYears` 29 in the age band `g_mf` (else as `K1`). */
const K2A = copyOf(2, (config) => {
  const band = indexOfId(config, 'rules.age.bands', 'g_mf');
  setAt(config, `rules.age.bands[${String(band)}].maxYears`, 29);
});
/** `K2L`: version 2 with the application fee 14000 of `fee_full` (else as `K1`). */
const K2L = copyOf(2, (config) => {
  setFullFee(config, 14000);
});
/** `K2N`: version 2 without the fee row `fee_sc_st` (else as `K1`). */
function withoutScSt(version: number): DriveConfigResult {
  return copyOf(version, (config) => {
    const row = indexOfId(config, 'rules.fee.rows', 'fee_sc_st');
    removeAt(config, `rules.fee.rows[${String(row)}]`);
  });
}
const K2N = withoutScSt(2);
/** `W1`: the committed `v1` of `wbp_cons_2024`. */
const W1 = loaded(driveText('wbp_cons_2024'));

function okResult(result: RecheckResult) {
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result;
}

function idsOf(list: readonly { applicationId: string }[]): string[] {
  return list.map((entry) => entry.applicationId);
}

/** The 4 fee changes of TC-R1-29-33. */
const HIGHER_FEES = [
  {
    applicationId: 'A-0001',
    status: 'submitted',
    channel: 'online',
    oldFee: 17000,
    newFee: 18000,
    differencePaise: 1000,
  },
  {
    applicationId: 'A-0003',
    status: 'submitted',
    channel: 'online',
    oldFee: 17000,
    newFee: 18000,
    differencePaise: 1000,
  },
  {
    applicationId: 'A-0004',
    status: 'draft',
    channel: 'online',
    oldFee: 17000,
    newFee: 18000,
    differencePaise: 1000,
  },
  {
    applicationId: 'A-0005',
    status: 'submitted',
    channel: 'esahaj',
    oldFee: 19300,
    newFee: 20300,
    differencePaise: 1000,
  },
];

describe('recheckApplications', () => {
  it('TC-R1-29-33 fee differences of a higher fee', () => {
    expect(recheckApplications(K1, K2, apps())).toStrictEqual({
      ok: true,
      checked: 6,
      notEligible: [],
      feeChanges: HIGHER_FEES,
      undecided: ['A-0006'],
      otherVersion: [],
    });
  });

  it('TC-R1-29-34 not eligible now, and the last allowed birth date', () => {
    const result = okResult(recheckApplications(K1, K2A, apps()));
    expect(result.notEligible).toStrictEqual([
      { applicationId: 'A-0003', status: 'submitted', ageResult: 'over_age', failedRules: ['age'] },
      { applicationId: 'A-0005', status: 'submitted', ageResult: 'over_age', failedRules: ['age'] },
    ]);
    expect(idsOf(result.notEligible)).not.toContain('A-0004');
    expect(result.feeChanges).toStrictEqual([]);
    expect(result.checked).toBe(6);
    expect(result.otherVersion).toStrictEqual([]);
  });

  it('TC-R1-29-35 a lower fee', () => {
    const result = okResult(recheckApplications(K1, K2L, apps()));
    expect(result.feeChanges).toStrictEqual(
      HIGHER_FEES.map((entry) => ({
        ...entry,
        newFee: entry.oldFee - 1000,
        differencePaise: -1000,
      })),
    );
    expect(result.notEligible).toStrictEqual([]);
  });

  it('TC-R1-29-36 only a change is listed', () => {
    const [a0006] = apps().filter((entry) => entry.applicationId === 'A-0006');
    if (a0006 === undefined) {
      throw new Error('no A-0006');
    }
    expect(recheckApplications(K1, K2A, [a0006, a0007()])).toStrictEqual({
      ok: true,
      checked: 2,
      notEligible: [],
      feeChanges: [],
      undecided: ['A-0006'],
      otherVersion: [],
    });
  });

  it('TC-R1-29-37 other drive and not newer', () => {
    expect(recheckApplications(K1, W1, apps())).toStrictEqual({
      ok: false,
      code: 'different_drive',
    });
    expect(recheckApplications(K2, K1, apps())).toStrictEqual({
      ok: false,
      code: 'version_not_newer',
    });
    expect(recheckApplications(K1, K1, apps())).toStrictEqual({
      ok: false,
      code: 'version_not_newer',
    });
  });

  it('TC-R1-29-37 (invalid) a result that is not ok gives invalid_config', () => {
    const invalid: DriveConfigResult = { ok: false, errors: [] };
    expect(recheckApplications(invalid, K2, apps())).toStrictEqual({
      ok: false,
      code: 'invalid_config',
    });
    expect(recheckApplications(K1, invalid, apps())).toStrictEqual({
      ok: false,
      code: 'invalid_config',
    });
  });

  it('TC-R1-29-38 no application', () => {
    expect(recheckApplications(K1, K2, [])).toStrictEqual({
      ok: true,
      checked: 0,
      notEligible: [],
      feeChanges: [],
      undecided: [],
      otherVersion: [],
    });
  });

  it('TC-R1-29-39 applications of another version', () => {
    const list = apps().map((entry) => ({
      ...entry,
      configVersion: entry.applicationId === 'A-0002' ? 1 : 2,
    }));
    const result = okResult(recheckApplications(K2, K3, list));
    expect(result.otherVersion).toStrictEqual(['A-0002']);
    expect(result.checked).toBe(5);
    expect(result.feeChanges).toStrictEqual([]);
    expect(result.notEligible).toStrictEqual([]);
  });

  it('TC-R1-29-40 pure, ordered, no personal value', () => {
    const reversed = apps().reverse();
    const copies = {
      old: structuredClone(K1),
      new: structuredClone(K2),
      apps: structuredClone(reversed),
    };
    const first = recheckApplications(K1, K2, reversed);
    const second = recheckApplications(K1, K2, reversed);
    expect(first).toStrictEqual(second);
    expect(first).toStrictEqual(recheckApplications(K1, K2, apps()));
    expect(okResult(first).feeChanges).toStrictEqual(HIGHER_FEES);
    // The copies are plain objects; a new copy of each input compares only the data.
    expect(structuredClone(K1)).toStrictEqual(copies.old);
    expect(structuredClone(K2)).toStrictEqual(copies.new);
    expect(reversed).toStrictEqual(copies.apps);

    const text = JSON.stringify(first);
    const values = ['Sk. Rahaman', 'শেখ রহমান', '1999-06-15', 'name_en', 'birth_date'];
    // The birth dates of A-0003, A-0004 and A-0005.
    values.push('1994-06-15', '1995-01-01', '1994-01-01');
    for (const value of values) {
      expect(text).not.toContain(value);
    }
  });

  it('TC-R1-29-41 a fee code', () => {
    const result = okResult(recheckApplications(K1, K2N, apps()));
    expect(result.feeChanges).toStrictEqual([
      {
        applicationId: 'A-0002',
        status: 'submitted',
        channel: 'online',
        oldFee: 2000,
        newFee: { code: 'no_fee_rule' },
        differencePaise: null,
      },
    ]);
    for (const id of ['A-0001', 'A-0003', 'A-0004', 'A-0005']) {
      expect(idsOf(result.feeChanges)).not.toContain(id);
    }
  });

  it('TC-R1-29-41 (code to amount) a fee code before and an amount after', () => {
    const k1AsV3 = copyOf(3, () => undefined);
    const list = apps().map((entry) => ({ ...entry, configVersion: 2 }));
    const result = okResult(recheckApplications(withoutScSt(2), k1AsV3, list));
    expect(result.feeChanges).toStrictEqual([
      {
        applicationId: 'A-0002',
        status: 'submitted',
        channel: 'online',
        oldFee: { code: 'no_fee_rule' },
        newFee: 2000,
        differencePaise: null,
      },
    ]);
  });

  it('TC-R1-29-41 (e-Sahaj) a row with no e-Sahaj total gives no_esahaj_fee', () => {
    const noEsahaj = copyOf(2, (config) => {
      setAt(config, 'esahaj.enabled', false);
      for (const row of getAt(config, 'rules.fee.rows') as JsonObject[]) {
        removeAt(row, 'channels.esahaj');
      }
    });
    const result = okResult(recheckApplications(K1, noEsahaj, apps()));
    expect(result.feeChanges).toStrictEqual([
      {
        applicationId: 'A-0005',
        status: 'submitted',
        channel: 'esahaj',
        oldFee: 19300,
        newFee: { code: 'no_esahaj_fee' },
        differencePaise: null,
      },
    ]);
  });

  it('TC-R1-29-40 (order) the order is by code units, not by the locale', () => {
    const base: RecheckApplication = apps()[0] ?? a0007();
    const ids = ['b-1', 'B-2', 'a-1', 'A-2', 'Z-1'];
    const list = ids.map((applicationId) => ({ ...base, applicationId, configVersion: 9 }));
    expect(okResult(recheckApplications(K1, K2, list)).otherVersion).toStrictEqual([
      'A-2',
      'B-2',
      'Z-1',
      'a-1',
      'b-1',
    ]);
  });

  it('TC-R1-92-01 the values and the day of each version', () => {
    const [a1] = apps();
    if (a1 === undefined) throw new Error('no application');
    // Before: the sample (eligible). After: a birth date that is too old for the new version.
    const list = [{ ...a1, newValues: { ...a1.values, birth_date: '1950-01-01' } }];
    const result = okResult(recheckApplications(K1, K2L, list));
    expect(result.notEligible.map((entry) => entry.applicationId)).toStrictEqual([
      a1.applicationId,
    ]);
    // No new values: the result of the same values.
    expect(okResult(recheckApplications(K1, K2L, [a1])).notEligible).toStrictEqual([]);
  });

  it('TC-R1-92-02 an application that the new version cannot decide', () => {
    const [a1] = apps();
    if (a1 === undefined) throw new Error('no application');
    const without = (key: string): Record<string, unknown> =>
      Object.fromEntries(Object.entries(a1.values).filter(([id]) => id !== key));
    // A rule reads the category: the result is unknown.
    const byRule = okResult(
      recheckApplications(K1, K2, [{ ...a1, newValues: without('category') }]),
    );
    expect(byRule.undecided).toStrictEqual([a1.applicationId]);
    expect(byRule.notEligible).toStrictEqual([]);
    // A new required field that no rule reads: the form has an error.
    const K2F = copyOf(2, (config) => {
      const fields = getAt(config, 'rules.form.fields') as JsonObject[];
      const first = fields[0];
      if (first === undefined) throw new Error('no field');
      fields.push({
        id: 'new_question',
        section: first.section,
        type: 'yes_no',
        label: { en: 'New question', bn: 'নতুন প্রশ্ন' },
        required: true,
      });
    });
    const byForm = okResult(recheckApplications(K1, K2F, [a1]));
    expect(byForm.undecided).toStrictEqual([a1.applicationId]);
    expect(byForm.notEligible).toStrictEqual([]);
    // A new necessary document: the application has no such file.
    const K2D = copyOf(2, (config) => {
      (getAt(config, 'rules.documents') as JsonObject[]).push({
        id: 'new_document',
        label: { en: 'New document', bn: 'নতুন নথি' },
      });
    });
    const byDocument = okResult(recheckApplications(K1, K2D, [a1]));
    expect(byDocument.undecided).toStrictEqual([a1.applicationId]);
    expect(byDocument.notEligible).toStrictEqual([]);
    expect(okResult(recheckApplications(K1, K2, [a1])).undecided).toStrictEqual([]);
  });
});
