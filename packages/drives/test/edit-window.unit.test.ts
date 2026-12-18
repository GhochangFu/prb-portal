// R1-22 (design §8.6): the edit keys of the drive file (`editWindow.fields`,
// `editWindow.categoryChanges`) and the 2 pure functions of the edit window.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { editWindowStateOf, editsLeftOf } from '../src/index.js';
import { loadDriveConfig } from '../src/loader.js';
import type { DriveConfigResult, DriveFacts } from '../src/types.js';
import { committed, removeAt, setAt, withRaw } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { DRIVES_ROOT, drivePath, driveBytes } from './support/files.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);
const SOURCE = 'wbp_cons_2024';

/** The dates, the count and the fields of the edit window of `D_E` (test-case file). */
const D_E_FIELDS = {
  opensAt: '2024-04-08T00:00:00+05:30',
  closesAt: '2024-04-14T23:59:59+05:30',
  maxEdits: 1,
  fields: ['category', 'service_years', 'class_x_year', 'govt_organisation'],
};

/** `CC` of the test-case file. */
const CC = [
  { from: 'G', to: ['O', 'C', 'T'] },
  { from: 'O', to: ['G', 'C', 'T'] },
];

/** The edit window of `D_E` (test-case file): the fields and `CC`. */
const D_E_WINDOW = { ...D_E_FIELDS, categoryChanges: CC };

/** A window with these fields and no `categoryChanges` key (the fields do not hold `category`). */
function fieldsOnly(fields: unknown): Record<string, unknown> {
  return { fields, categoryChanges: undefined };
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function err(path: string, code: string, params: Record<string, unknown> = {}) {
  return { path, code, params };
}

/** A copy of `wbp_cons_2024` v2 with a change. */
function v2With(change: (config: JsonObject) => void): FileCopy {
  const config = committed(SOURCE, 'v2.json');
  change(config);
  return withRaw(`${JSON.stringify(config, null, 2)}\n`, drivePath(SOURCE, 'v2.json'));
}

/** A v2 copy with the edit window of `D_E` and a change of the window. */
function withWindow(window: Record<string, unknown>): DriveConfigResult {
  return load(
    v2With((config) => {
      setAt(config, 'editWindow', { ...D_E_WINDOW, ...window });
    }),
  );
}

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function factsOf(result: DriveConfigResult): DriveFacts {
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result.facts;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The file hashes that `packages/repo-tests/src/drives-unchanged.test.ts` pins. */
function pinnedHashes(): Map<string, string> {
  const text = readFileSync(
    new URL('../../repo-tests/src/drives-unchanged.test.ts', import.meta.url),
    'utf8',
  );
  const out = new Map<string, string>();
  for (const match of text.matchAll(/'([a-z0-9_/.-]+\.json)':\s*'([0-9a-f]{64})'/g)) {
    out.set(match[1] ?? '', match[2] ?? '');
  }
  return out;
}

describe('TC-R1-22-01 the edit keys are optional; an old file keeps its hash', () => {
  it('TC-R1-22-01 (a) minimal.json: editWindow null and the hash of minimal.sha256', () => {
    const bytes = new Uint8Array(readFileSync(new URL('minimal.json', FIXTURES)));
    const result = loadDriveConfig(bytes, 'drives/test_min/v1.json');
    expect(factsOf(result).editWindow).toBeNull();
    expect(result.ok && result.contentHash).toBe(
      readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').slice(0, 64),
    );
  });

  it('TC-R1-22-01 (b) an editWindow with no fields: fields [] and categoryChanges []', () => {
    const facts = factsOf(load(v2With(() => undefined)));
    expect(facts.editWindow).toEqual({
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      opensAtInstant: '2024-04-07T18:30:00.000Z',
      closesAtInstant: '2024-04-14T18:29:59.000Z',
      maxEdits: 1,
      fields: [],
      categoryChanges: [],
    });
  });

  it('TC-R1-22-01 (c) fields in the order of the file', () => {
    const facts = factsOf(withWindow(fieldsOnly(['service_years', 'class_x_year'])));
    expect(facts.editWindow?.fields).toEqual(['service_years', 'class_x_year']);
    expect(facts.editWindow?.categoryChanges).toEqual([]);
  });

  it('TC-R1-22-01 (d) the category pairs as written', () => {
    const facts = factsOf(
      withWindow({ fields: ['category', 'service_years'], categoryChanges: CC }),
    );
    expect(facts.editWindow?.categoryChanges).toEqual(CC);
  });

  it('TC-R1-22-01 each file of drives/ loads and keeps the hash that repo-tests pins', () => {
    const pinned = pinnedHashes();
    expect(pinned.size).toBeGreaterThanOrEqual(22);
    for (const [name, hash] of pinned) {
      const [code, file] = name.includes('/') ? name.split('/') : ['', name];
      const bytes = new Uint8Array(readFileSync(new URL(name, DRIVES_ROOT)));
      expect(sha256(bytes), name).toBe(hash);
      if (code !== '' && file !== undefined && /^v\d+\.json$/.test(file)) {
        const result = loadDriveConfig(driveBytes(code ?? '', file), drivePath(code ?? '', file));
        expect(errorsOf(result), name).toEqual([]);
      }
    }
  });
});

describe('TC-R1-22-02 a wrong edit key gives exactly 1 error with its path', () => {
  it.each([
    ['(a) an empty list', fieldsOnly([]), err('editWindow.fields', 'empty_list')],
    ['(b) an unknown field', fieldsOnly(['xyz']), err('editWindow.fields[0]', 'unknown_field')],
    [
      '(c) a duplicate',
      { fields: ['category', 'category'], categoryChanges: CC },
      err('editWindow.fields[1]', 'duplicate'),
    ],
    ['(d) photo', fieldsOnly(['photo']), err('editWindow.fields[0]', 'upload_slot')],
    ['(d) signature', fieldsOnly(['signature']), err('editWindow.fields[0]', 'upload_slot')],
    [
      '(d) document.caste',
      fieldsOnly(['document.caste']),
      err('editWindow.fields[0]', 'upload_slot'),
    ],
    ['(e) a text', fieldsOnly('category'), err('editWindow.fields', 'invalid_value')],
    [
      '(f) an unknown option',
      { categoryChanges: [{ from: 'G', to: ['X'] }] },
      err('editWindow.categoryChanges[0].to[0]', 'unknown_option'),
    ],
    [
      '(g) the same category',
      { categoryChanges: [{ from: 'G', to: ['G'] }] },
      err('editWindow.categoryChanges[0].to[0]', 'same_category'),
    ],
    [
      '(h) no category in fields',
      { fields: ['service_years'], categoryChanges: CC },
      err('editWindow.categoryChanges', 'needs_category'),
    ],
    [
      '(i) category in fields and no list of pairs',
      { categoryChanges: undefined },
      err('editWindow.categoryChanges', 'needs_pairs'),
    ],
  ])('TC-R1-22-02 %s', (_case, window, error) => {
    expect(errorsOf(withWindow(window))).toStrictEqual([error]);
  });
});

describe('TC-R1-22-03 the identity fields cannot change in an edit', () => {
  it.each([
    ['(a) name', 'name', 'unknown_field'],
    ['(b) birth_date', 'birth_date', 'identity_field'],
    ['(c) father_name', 'father_name', 'unknown_field'],
    ['(d) gender', 'gender', 'identity_field'],
  ])('TC-R1-22-03 %s', (_case, field, code) => {
    expect(errorsOf(withWindow(fieldsOnly([field])))).toStrictEqual([
      err('editWindow.fields[0]', code),
    ]);
  });
});

describe('TC-R1-22-04 a listed field that shows another field', () => {
  it('TC-R1-22-04 govt_employed alone names govt_organisation', () => {
    expect(errorsOf(withWindow(fieldsOnly(['govt_employed'])))).toStrictEqual([
      err('editWindow.fields', 'shows_unlisted_field', { field: 'govt_organisation' }),
    ]);
  });

  it('TC-R1-22-04 govt_employed with govt_organisation loads', () => {
    expect(errorsOf(withWindow(fieldsOnly(['govt_employed', 'govt_organisation'])))).toEqual([]);
  });
});

describe('TC-R1-22-05 editWindowStateOf', () => {
  const D_E = () => factsOf(withWindow({}));
  const D_N = () =>
    factsOf(
      load(
        v2With((config) => {
          removeAt(config, 'editWindow');
        }),
      ),
    );
  const D_F = () => factsOf(load(v2With(() => undefined)));
  const times: [string, string][] = [
    ['2024-04-07T23:59:59.999+05:30', 'not_open'],
    ['2024-04-08T00:00:00.000+05:30', 'open'],
    ['2024-04-10T06:30:00.000Z', 'open'],
    ['2024-04-14T23:59:59.999+05:30', 'open'],
    ['2024-04-15T00:00:00.000+05:30', 'closed'],
    ['2024-04-07T18:30:00.000Z', 'open'],
  ];

  it.each(times)('TC-R1-22-05 D_E at %s gives %s', (time, state) => {
    expect(editWindowStateOf(D_E(), new Date(time))).toBe(state);
  });

  it.each(times)('TC-R1-22-05 D_N and D_F at %s give none', (time) => {
    expect(editWindowStateOf(D_N(), new Date(time))).toBe('none');
    expect(editWindowStateOf(D_F(), new Date(time))).toBe('none');
  });

  it('TC-R1-22-05 the source reads no clock', () => {
    const source = readFileSync(new URL('../src/edit-window.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Date\.now/);
    expect(source).not.toMatch(/new Date\(/);
  });
});

describe('TC-R1-22-06 editsLeftOf', () => {
  it.each([
    [1, 0, 1],
    [1, 1, 0],
    [2, 1, 1],
    [10, 9, 1],
    [10, 10, 0],
    [1, 2, 0],
  ])('TC-R1-22-06 editsLeftOf(%i, %i) is %i', (maxEdits, used, left) => {
    expect(editsLeftOf(maxEdits, used)).toBe(left);
  });
});

describe('R1-22 P6 the section ID edit is reserved', () => {
  it('R1-22 P6 a form section edit is refused with reserved_id', () => {
    const result = load(
      v2With((config) => {
        const form = (config.rules as JsonObject).form as JsonObject;
        (form.sections as unknown[]).push({ id: 'edit', title: { en: 'Edit', bn: 'সম্পাদনা' } });
      }),
    );
    expect(errorsOf(result)).toStrictEqual([
      err('rules.form.sections[3].id', 'reserved_id', { id: 'edit' }),
    ]);
  });
});
