import { describe, expect, it } from 'vitest';
import { compareDriveConfigs } from '../src/index.js';
import type { CompareResult, ConfigChange, DriveConfigResult } from '../src/index.js';
import { loadDriveConfig } from '../src/loader.js';
import { committed, edited, getAt, removeAt, setAt, withRaw } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { driveBytes, drivePath } from './support/files.js';

const CODE = 'kp_cons_2024';
const PATH = drivePath(CODE);
const BN_V1 = 'কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪';
const BN_OTHER = 'কলকাতা পুলিশ কনস্টেবল ২০২৪';

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function loaded(copy: FileCopy): DriveConfigResult & { ok: true } {
  const result = load(copy);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result;
}

function v1(): DriveConfigResult & { ok: true } {
  return loaded({ bytes: driveBytes(CODE), path: PATH });
}

/** The same data with the keys of each object in reverse order. */
function reversedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(reversedKeys);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, child]) => [key, reversedKeys(child)]),
    );
  }
  return value;
}

/**
 * The fixture `v2` of TC-R1-10-21: a corrigendum of the closing date and the fee. The test case
 * names the closing date 2024-04-05, but that date is after the opening of the edit window
 * (2024-04-01) and the loader refuses it (`edit_before_close`). 2024-03-31 keeps the 4 changes.
 */
function v2(): DriveConfigResult & { ok: true } {
  return loaded(
    edited(
      CODE,
      (config) => {
        setAt(config, 'version', 2);
        setAt(config, 'rules.version', 'kp_cons_2024.v2');
        setAt(config, 'closesAt', '2024-03-31T23:59:59+05:30');
        setAt(config, 'rules.fee.rows[1].applicationFee', 16000);
      },
      drivePath(CODE, 'v2.json'),
    ),
  );
}

const EXTRA_BAND = {
  id: 'extra',
  when: { op: 'eq', field: 'category', value: 'G' },
  minYears: 18,
  maxYears: 45,
};

/** The fixture `v3` of TC-R1-10-22: a new band at the end and no edit window. */
function v3(): DriveConfigResult & { ok: true } {
  return loaded(
    edited(
      CODE,
      (config) => {
        setAt(config, 'version', 3);
        setAt(config, 'rules.version', 'kp_cons_2024.v3');
        (getAt(config, 'rules.age.bands') as unknown[]).push(structuredClone(EXTRA_BAND));
        removeAt(config, 'editWindow');
      },
      drivePath(CODE, 'v3.json'),
    ),
  );
}

function changesOf(result: CompareResult): ConfigChange[] {
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result.changes;
}

function copyOf(change: (config: JsonObject) => void): DriveConfigResult & { ok: true } {
  return loaded(edited(CODE, change));
}

describe('compareDriveConfigs', () => {
  it('TC-R1-10-20 equal files give an empty list', () => {
    const a = v1();
    const b = loaded(withRaw(JSON.stringify(reversedKeys(committed(CODE))), PATH));
    expect(compareDriveConfigs(a, v1())).toEqual({ ok: true, changes: [] });
    expect(compareDriveConfigs(a, a)).toEqual({ ok: true, changes: [] });
    expect(compareDriveConfigs(a, b)).toEqual({ ok: true, changes: [] });
  });

  it('TC-R1-10-21 a corrigendum gives the changed paths with old and new values', () => {
    const result = compareDriveConfigs(v1(), v2());
    expect(result).toStrictEqual({
      ok: true,
      changes: [
        {
          path: 'closesAt',
          change: 'changed',
          old: '2024-03-29T23:59:59+05:30',
          new: '2024-03-31T23:59:59+05:30',
        },
        { path: 'rules.fee.rows[1].applicationFee', change: 'changed', old: 15000, new: 16000 },
        {
          path: 'rules.version',
          change: 'changed',
          old: 'kp_cons_2024.v1',
          new: 'kp_cons_2024.v2',
        },
        { path: 'version', change: 'changed', old: 1, new: 2 },
      ],
    });
  });

  it('TC-R1-10-22 added and removed paths', () => {
    const editWindow = {
      opensAt: '2024-04-01T00:00:00+05:30',
      closesAt: '2024-04-07T23:59:59+05:30',
      maxEdits: 1,
    };
    const forward = changesOf(compareDriveConfigs(v1(), v3()));
    expect(forward).toStrictEqual([
      { path: 'editWindow', change: 'removed', old: editWindow },
      { path: 'rules.age.bands[10]', change: 'added', new: EXTRA_BAND },
      { path: 'rules.version', change: 'changed', old: 'kp_cons_2024.v1', new: 'kp_cons_2024.v3' },
      { path: 'version', change: 'changed', old: 1, new: 3 },
    ]);
    const back = changesOf(compareDriveConfigs(v3(), v1()));
    expect(back).toStrictEqual([
      { path: 'editWindow', change: 'added', new: editWindow },
      { path: 'rules.age.bands[10]', change: 'removed', old: EXTRA_BAND },
      { path: 'rules.version', change: 'changed', old: 'kp_cons_2024.v3', new: 'kp_cons_2024.v1' },
      { path: 'version', change: 'changed', old: 3, new: 1 },
    ]);
    for (const change of [...forward, ...back]) {
      expect(change.path).not.toMatch(/^rules\.age\.bands\[[0-9]\]/);
    }
  });

  it('TC-R1-10-23 list order is a change, key order is not', () => {
    // (a) bands 0 (ex) and 1 (hg_g_mf) swapped
    const swapped = copyOf((config) => {
      const bands = getAt(config, 'rules.age.bands') as unknown[];
      const first = bands[0];
      bands[0] = bands[1];
      bands[1] = first;
    });
    const a = changesOf(compareDriveConfigs(v1(), swapped));
    expect(a.length).toBeGreaterThan(0);
    for (const change of a) {
      expect(change.path).toMatch(/^rules\.age\.bands\[[01]\]\./);
    }
    expect(a).toContainEqual({
      path: 'rules.age.bands[0].id',
      change: 'changed',
      old: 'ex',
      new: 'hg_g_mf',
    });
    expect(a).toContainEqual({
      path: 'rules.age.bands[1].id',
      change: 'changed',
      old: 'hg_g_mf',
      new: 'ex',
    });
    // (b) the values of the `when` of fee_full in another order
    const reordered = copyOf((config) => {
      setAt(config, 'rules.fee.rows[1].when.values', ['A', 'B', 'G', 'O']);
    });
    expect(changesOf(compareDriveConfigs(v1(), reordered))).toStrictEqual([
      { path: 'rules.fee.rows[1].when.values[0]', change: 'changed', old: 'G', new: 'A' },
      { path: 'rules.fee.rows[1].when.values[1]', change: 'changed', old: 'A', new: 'B' },
      { path: 'rules.fee.rows[1].when.values[2]', change: 'changed', old: 'B', new: 'G' },
    ]);
    expect(reordered.contentHash).not.toBe(v1().contentHash);
    // (c) the keys of each object in reverse order
    const reversed = loaded(
      withRaw(`${JSON.stringify(reversedKeys(committed(CODE)), null, 2)}\n`, PATH),
    );
    expect(compareDriveConfigs(v1(), reversed)).toEqual({ ok: true, changes: [] });
  });

  it('TC-R1-10-24 another drive is refused; Bengali and space variants are not merged', () => {
    // (a) another drive (a stand-in for exam 34 until its file exists: the drive code differs)
    const other = loaded(
      edited(
        'kp_cons_2024',
        (config) => {
          setAt(config, 'driveCode', 'wbp_cons_2024');
          setAt(config, 'rules.version', 'wbp_cons_2024.v1');
        },
        drivePath('wbp_cons_2024'),
      ),
    );
    expect(compareDriveConfigs(v1(), other)).toStrictEqual({ ok: false, code: 'different_drive' });
    expect(compareDriveConfigs(other, v1())).toStrictEqual({ ok: false, code: 'different_drive' });
    // (b) `in` with 1 value against `eq`
    const eq = copyOf((config) => {
      setAt(config, 'rules.eligibility.rules[0].check', {
        op: 'eq',
        field: 'category',
        value: 'G',
      });
    });
    expect(changesOf(compareDriveConfigs(v1(), eq))).toStrictEqual([
      { path: 'rules.eligibility.rules[0].check.op', change: 'changed', old: 'in', new: 'eq' },
      { path: 'rules.eligibility.rules[0].check.value', change: 'added', new: 'G' },
      { path: 'rules.eligibility.rules[0].check.values', change: 'removed', old: ['G'] },
    ]);
    // (c) another Bengali name
    const bengali = copyOf((config) => {
      setAt(config, 'names.bn', BN_OTHER);
    });
    const c = changesOf(compareDriveConfigs(v1(), bengali));
    expect(c).toStrictEqual([{ path: 'names.bn', change: 'changed', old: BN_V1, new: BN_OTHER }]);
    const encoder = new TextEncoder();
    const oldText = c[0]?.old;
    const newText = c[0]?.new;
    if (typeof oldText !== 'string' || typeof newText !== 'string') {
      throw new Error('the Bengali names are not texts');
    }
    expect(encoder.encode(oldText)).toEqual(encoder.encode(BN_V1));
    expect(encoder.encode(newText)).toEqual(encoder.encode(BN_OTHER));
    // (d) 2 spaces in the English name
    const spaces = copyOf((config) => {
      setAt(config, 'names.en', 'KP  Constable / Lady Constable 2024');
    });
    expect(changesOf(compareDriveConfigs(v1(), spaces))).toStrictEqual([
      {
        path: 'names.en',
        change: 'changed',
        old: 'KP Constable / Lady Constable 2024',
        new: 'KP  Constable / Lady Constable 2024',
      },
    ]);
    // (e) the index 2 comes before the index 10
    const indexes = copyOf((config) => {
      setAt(config, 'rules.age.bands[2].maxYears', 34);
      (getAt(config, 'rules.age.bands') as unknown[]).push(structuredClone(EXTRA_BAND));
    });
    expect(changesOf(compareDriveConfigs(v1(), indexes))).toStrictEqual([
      { path: 'rules.age.bands[2].maxYears', change: 'changed', old: 33, new: 34 },
      { path: 'rules.age.bands[10]', change: 'added', new: EXTRA_BAND },
    ]);
  });

  it('TC-R1-10-24 (types) a value of another JSON type gives 1 changed entry', () => {
    const notCopy = copyOf((config) => {
      setAt(config, 'rules.age.bands[1].when', {
        op: 'not',
        of: { op: 'ne', field: 'service_group', value: 'H' },
      });
    });
    const changes = changesOf(compareDriveConfigs(v1(), notCopy));
    const old = getAt(committed(CODE), 'rules.age.bands[1].when.of');
    expect(changes).toStrictEqual([
      {
        path: 'rules.age.bands[1].when.of',
        change: 'changed',
        old,
        new: { field: 'service_group', op: 'ne', value: 'H' },
      },
      { path: 'rules.age.bands[1].when.op', change: 'changed', old: 'all', new: 'not' },
    ]);
  });

  it('TC-R1-10-25 the compare is pure', () => {
    const a = v1();
    const b = v2();
    const copyA = structuredClone(a);
    const copyB = structuredClone(b);
    const first = compareDriveConfigs(a, b);
    const second = compareDriveConfigs(a, b);
    expect(first).toStrictEqual(second);
    expect(a).toEqual(copyA);
    expect(b).toEqual(copyB);
    const changes = changesOf(first);
    const entry = changes[0];
    if (entry === undefined) {
      throw new Error('no change');
    }
    entry.old = 'changed by the test';
    entry.path = 'x';
    changes.push({ path: 'y', change: 'added', new: 1 });
    expect(changesOf(second)).toHaveLength(4);
    expect(changesOf(second)[0]).toEqual({
      path: 'closesAt',
      change: 'changed',
      old: '2024-03-29T23:59:59+05:30',
      new: '2024-03-31T23:59:59+05:30',
    });
    expect(a).toEqual(copyA);
    expect(b).toEqual(copyB);
    expect(changesOf(compareDriveConfigs(a, b))).toStrictEqual(changesOf(second));
  });

  it('TC-R1-10-24 (invalid) a result that is not ok gives invalid_config', () => {
    const bad = load(
      edited(CODE, (config) => {
        setAt(config, 'version', 0);
      }),
    );
    expect(bad.ok).toBe(false);
    expect(compareDriveConfigs(bad, v1())).toStrictEqual({ ok: false, code: 'invalid_config' });
    expect(compareDriveConfigs(v1(), bad)).toStrictEqual({ ok: false, code: 'invalid_config' });
    expect(compareDriveConfigs(bad, bad)).toStrictEqual({ ok: false, code: 'invalid_config' });
  });
});
