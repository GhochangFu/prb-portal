import { describe, expect, it } from 'vitest';
import { parseOpenPoints, reportText, runDrive } from '../src/index.js';
import type { RunnerReport } from '../src/index.js';
import { edited, getAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import {
  candidateBytes,
  candidateText,
  files32,
  openPointBytes,
  sample32,
  sampleExpected32,
  testPoint,
} from './support/candidates.js';
import type { TestCandidate } from './support/candidates.js';

const CODE = 'kp_cons_2024';

function sample(id = 'c32-sample'): TestCandidate {
  return { id, values: sample32(), expected: sampleExpected32() };
}

function run(candidates: readonly unknown[], more: Record<string, unknown> = {}): RunnerReport {
  return runDrive(files32(candidateBytes(CODE, candidates, more)));
}

function errorsOf(report: RunnerReport): [string, string][] {
  return report.errors.map((error) => [error.path, error.code]);
}

/** The report of a file that is not valid: no candidate ran. */
function expectInvalidFile(report: RunnerReport): void {
  expect(report.status).toBe('invalid_file');
  expect(report.total).toBe(0);
  expect(report.passed).toBe(0);
  expect(report.failed).toBe(0);
  expect(report.results).toEqual([]);
  expect(report.mismatches).toEqual([]);
  expect(report.gaps).toEqual([]);
}

/** A copy of a candidate with a change of its JSON object. */
function changed(change: (candidate: JsonObject) => void): JsonObject {
  const candidate = JSON.parse(JSON.stringify(sample())) as JsonObject;
  change(candidate);
  return candidate;
}

describe('TC-R1-10-26 the candidate file', () => {
  const faults: [string, () => RunnerReport, string, string][] = [
    [
      '(a) bad JSON',
      () => runDrive(files32(new TextEncoder().encode('{"formatVersion": 1,'))),
      '',
      'invalid_json',
    ],
    [
      '(b) expected.colour',
      () =>
        run([
          changed((c) => {
            (c.expected as JsonObject).colour = 'red';
          }),
        ]),
      'candidates[0].expected.colour',
      'unknown_key',
    ],
    [
      '(c) a repeated id',
      () => run([sample('c32-dup'), sample('c32-dup')]),
      'candidates[1].id',
      'duplicate_id',
    ],
    [
      '(d) another drive',
      () => run([sample()], { driveCode: 'wbp_cons_2024' }),
      'driveCode',
      'candidate_set_mismatch',
    ],
    [
      '(e) another version',
      () => run([sample()], { version: 2 }),
      'version',
      'candidate_set_mismatch',
    ],
    ['(f) no candidate', () => run([]), 'candidates', 'invalid_value'],
    [
      '(h) no expected',
      () =>
        run([
          changed((c) => {
            delete c.expected;
          }),
        ]),
      'candidates[0].expected',
      'missing',
    ],
    [
      '(i) expected without fee',
      () =>
        run([
          changed((c) => {
            delete (c.expected as JsonObject).fee;
          }),
        ]),
      'candidates[0].expected.fee',
      'missing',
    ],
    ['(j) an id with a space', () => run([sample('c32 g')]), 'candidates[0].id', 'invalid_value'],
    ['(m) no gapFields', () => run([sample()], { gapFields: undefined }), 'gapFields', 'missing'],
    [
      '(n) a gap field that is not a field',
      () => run([sample()], { gapFields: ['no_such_field'] }),
      'gapFields[0]',
      'invalid_value',
    ],
  ];

  it.each(faults)('TC-R1-10-26 %s runs no candidate', (_name, make, path, code) => {
    const report = make();
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([[path, code]]);
  });

  it('TC-R1-10-26 (a) bad JSON gives the line and the column', () => {
    const report = runDrive(files32(new TextEncoder().encode('{\n  "formatVersion": 1,\n}')));
    expect(report.errors).toEqual([
      { path: '', code: 'invalid_json', params: { line: 3, column: 1 } },
    ]);
  });

  it('TC-R1-10-26 (g) 5,001 candidates are too many', () => {
    const many = Array.from({ length: 5001 }, (_, index) => sample(`c32-g-${String(index)}`));
    const report = run(many);
    expectInvalidFile(report);
    expect(report.errors).toEqual([
      { path: 'candidates', code: 'too_large', params: { max: 5000 } },
    ]);
  });

  it('TC-R1-10-26 (k) exactly 5,000 valid candidates run', () => {
    const many = Array.from({ length: 5000 }, (_, index) => sample(`c32-k-${String(index)}`));
    const bytes = candidateBytes(CODE, many);
    expect(bytes.length).toBeLessThan(8_388_608);
    const report = runDrive(files32(bytes));
    expect(report.status).toBe('passed');
    expect(report.total).toBe(5000);
    expect(report.passed).toBe(5000);
    expect(report.results).toHaveLength(5000);
  });

  it('TC-R1-10-26 (l) a file of 8,388,609 bytes is too large', () => {
    const text = candidateText(CODE, [sample()]);
    const padded = `${text}${' '.repeat(8_388_609 - new TextEncoder().encode(text).length)}`;
    const bytes = new TextEncoder().encode(padded);
    expect(bytes.length).toBe(8_388_609);
    const report = runDrive(files32(bytes));
    expectInvalidFile(report);
    expect(report.errors).toEqual([{ path: '', code: 'file_too_large', params: { max: 8388608 } }]);
    // 8,388,608 bytes are allowed.
    const fits = runDrive(files32(bytes.subarray(0, 8_388_608)));
    expect(fits.status).toBe('passed');
  });

  it('TC-R1-10-26 (more) the other rules of the candidate file', () => {
    const encoder = new TextEncoder();
    const cases: [string, Uint8Array, [string, string][]][] = [
      [
        'byte order mark',
        encoder.encode(`${String.fromCharCode(0xfeff)}${candidateText(CODE, [sample()])}`),
        [['', 'invalid_encoding']],
      ],
      ['root is a list', encoder.encode('[]'), [['', 'invalid_value']]],
      [
        'duplicate key',
        encoder.encode('{"version":1,"version":1}'),
        [['version', 'duplicate_key']],
      ],
      ['too deep', encoder.encode(`${'['.repeat(65)}${']'.repeat(65)}`), [['', 'too_deep']]],
      [
        'format version 2',
        candidateBytes(CODE, [sample()], { formatVersion: 2 }),
        [['formatVersion', 'unsupported_format_version']],
      ],
      [
        'format version text',
        candidateBytes(CODE, [sample()], { formatVersion: '1' }),
        [['formatVersion', 'invalid_value']],
      ],
      [
        'unknown root key',
        candidateBytes(CODE, [sample()], { colour: 'red' }),
        [['colour', 'unknown_key']],
      ],
      [
        'drive code not a text',
        candidateBytes(CODE, [sample()], { driveCode: 32 }),
        [['driveCode', 'invalid_value']],
      ],
      [
        'version not a number',
        candidateBytes(CODE, [sample()], { version: '1' }),
        [['version', 'invalid_value']],
      ],
      [
        'candidates not a list',
        candidateBytes(CODE, [], { candidates: {} }),
        [['candidates', 'invalid_value']],
      ],
      [
        'a candidate not an object',
        candidateBytes(CODE, [1]),
        [['candidates[0]', 'invalid_value']],
      ],
      [
        'not NFC',
        candidateBytes(CODE, [{ ...sample(), note: 'é' }]),
        [['candidates[0].note', 'not_nfc']],
      ],
      [
        'note too long',
        candidateBytes(CODE, [{ ...sample(), note: 'x'.repeat(1001) }]),
        [['candidates[0].note', 'too_long']],
      ],
      [
        'values not an object',
        candidateBytes(CODE, [{ ...sample(), values: [] }]),
        [['candidates[0].values', 'invalid_value']],
      ],
      [
        'unknown candidate key',
        candidateBytes(CODE, [{ ...sample(), colour: 'red' }]),
        [['candidates[0].colour', 'unknown_key']],
      ],
      [
        'gapFields not a list',
        candidateBytes(CODE, [sample()], { gapFields: 'category' }),
        [['gapFields', 'invalid_value']],
      ],
      [
        'a gap field of type date',
        candidateBytes(CODE, [sample()], { gapFields: ['birth_date'] }),
        [['gapFields[0]', 'invalid_value']],
      ],
      [
        'a repeated gap field',
        candidateBytes(CODE, [sample()], { gapFields: ['category', 'category'] }),
        [['gapFields[1]', 'invalid_value']],
      ],
      [
        '9 gap fields',
        candidateBytes(CODE, [sample()], {
          gapFields: [
            'gender',
            'category',
            'domicile_state',
            'ews',
            'service_group',
            'nco',
            'msp',
            'hs_passed',
            'gender',
          ],
        }),
        [['gapFields', 'too_large']],
      ],
    ];
    for (const [name, bytes, errors] of cases) {
      const report = runDrive(files32(bytes));
      expectInvalidFile(report);
      expect(errorsOf(report), name).toEqual(errors);
    }
  });

  it('TC-R1-10-26 (more) the keys of expected are checked', () => {
    const cases: [string, (expected: JsonObject) => void, [string, string][]][] = [
      [
        'overall',
        (e) => (e.overall = 'maybe'),
        [['candidates[0].expected.overall', 'invalid_value']],
      ],
      [
        'ageResult',
        (e) => (e.ageResult = 'old'),
        [['candidates[0].expected.ageResult', 'invalid_value']],
      ],
      ['bandId', (e) => (e.bandId = 1), [['candidates[0].expected.bandId', 'invalid_value']]],
      [
        'fee not an object',
        (e) => (e.fee = 17000),
        [['candidates[0].expected.fee', 'invalid_value']],
      ],
      [
        'fee without online',
        (e) => (e.fee = { esahaj: 19300 }),
        [['candidates[0].expected.fee.online', 'missing']],
      ],
      [
        'fee online not an amount',
        (e) => (e.fee = { online: -1, esahaj: 1.5, rowId: 7 }),
        [
          ['candidates[0].expected.fee.esahaj', 'invalid_value'],
          ['candidates[0].expected.fee.online', 'invalid_value'],
          ['candidates[0].expected.fee.rowId', 'invalid_value'],
        ],
      ],
      [
        'fee with another channel',
        (e) => (e.fee = { online: 17000, challan: 1 }),
        [['candidates[0].expected.fee.challan', 'unknown_key']],
      ],
      [
        'fee code',
        (e) => (e.fee = { code: 'free', params: [], extra: 1 }),
        [
          ['candidates[0].expected.fee.code', 'invalid_value'],
          ['candidates[0].expected.fee.extra', 'unknown_key'],
          ['candidates[0].expected.fee.params', 'invalid_value'],
        ],
      ],
      ['limits', (e) => (e.limits = 'none'), [['candidates[0].expected.limits', 'invalid_value']]],
      [
        'rules not a list',
        (e) => (e.rules = {}),
        [['candidates[0].expected.rules', 'invalid_value']],
      ],
      [
        'rules entries',
        (e) =>
          (e.rules = [
            'age',
            { outcome: 'ok', limits: 1, colour: 1 },
            { ruleId: 'age', outcome: 'meets', limits: null },
          ]),
        [
          ['candidates[0].expected.rules[0]', 'invalid_value'],
          ['candidates[0].expected.rules[1].colour', 'unknown_key'],
          ['candidates[0].expected.rules[1].limits', 'invalid_value'],
          ['candidates[0].expected.rules[1].outcome', 'invalid_value'],
          ['candidates[0].expected.rules[1].ruleId', 'missing'],
        ],
      ],
      [
        'text lists',
        (e) => {
          e.failedRules = [1];
          e.unknownRules = 'x';
          e.visibleFields = [];
          e.requiredFields = ['gender'];
          e.requiredDocuments = [null];
        },
        [
          ['candidates[0].expected.failedRules[0]', 'invalid_value'],
          ['candidates[0].expected.requiredDocuments[0]', 'invalid_value'],
          ['candidates[0].expected.unknownRules', 'invalid_value'],
        ],
      ],
      [
        'fieldErrors',
        (e) => (e.fieldErrors = [{ path: 1, params: 'x' }, 2]),
        [
          ['candidates[0].expected.fieldErrors[0].code', 'missing'],
          ['candidates[0].expected.fieldErrors[0].params', 'invalid_value'],
          ['candidates[0].expected.fieldErrors[0].path', 'invalid_value'],
          ['candidates[0].expected.fieldErrors[1]', 'invalid_value'],
        ],
      ],
    ];
    for (const [name, change, errors] of cases) {
      const report = run([
        changed((c) => {
          change(c.expected as JsonObject);
        }),
      ]);
      expectInvalidFile(report);
      expect(errorsOf(report), name).toEqual(errors);
    }
  });

  it('TC-R1-10-26 (more) notConfigured is checked', () => {
    const entry = {
      id: 'class_x_year_min',
      source: 'doc 07 §6',
      openPoint: 'O19',
      note: 'A note.',
    };
    const points = openPointBytes([testPoint('O19')]);
    const good = runDrive(
      files32(candidateBytes(CODE, [sample()], { notConfigured: [entry] }), points),
    );
    expect(good.status).toBe('passed');
    expect(good.notConfigured).toEqual([entry]);
    const cases: [string, unknown, [string, string][]][] = [
      ['not a list', {}, [['notConfigured', 'invalid_value']]],
      ['51 entries', Array.from({ length: 51 }, () => entry), [['notConfigured', 'too_large']]],
      ['not an object', [1], [['notConfigured[0]', 'invalid_value']]],
      [
        'bad values',
        [{ id: 'Bad id', source: '', openPoint: 'O99', note: 'x'.repeat(1001), colour: 1 }],
        [
          ['notConfigured[0].colour', 'unknown_key'],
          ['notConfigured[0].id', 'invalid_value'],
          ['notConfigured[0].note', 'too_long'],
          ['notConfigured[0].openPoint', 'unknown_open_point'],
          ['notConfigured[0].source', 'invalid_value'],
        ],
      ],
      [
        'missing keys',
        [{ id: 'x', source: 's'.repeat(201), openPoint: 19 }],
        [
          ['notConfigured[0].note', 'missing'],
          ['notConfigured[0].openPoint', 'invalid_value'],
          ['notConfigured[0].source', 'too_long'],
        ],
      ],
    ];
    for (const [name, notConfigured, errors] of cases) {
      const report = runDrive(files32(candidateBytes(CODE, [sample()], { notConfigured }), points));
      expectInvalidFile(report);
      expect(errorsOf(report), name).toEqual(errors);
    }
  });

  it('TC-R1-10-26 (more) more than 10,000 gap combinations are too many', () => {
    // A copy of exam 32 with a pick-list of 10 codes, 9 of them named by a condition.
    const zones = Array.from({ length: 10 }, (_, index) => `z${String(index)}`);
    const config = edited(CODE, (root) => {
      const fields = getAt(root, 'rules.form.fields') as unknown[];
      fields.push(
        {
          id: 'zone',
          section: 'personal',
          type: 'pick_list',
          label: { en: 'Zone', bn: 'অঞ্চল' },
          required: false,
          options: zones.map((code) => ({ code, label: { en: code, bn: code } })),
        },
        {
          id: 'zone_note',
          section: 'personal',
          type: 'yes_no',
          label: { en: 'Zone note', bn: 'অঞ্চল নোট' },
          required: false,
          showIf: { op: 'in', field: 'zone', values: zones.slice(0, 9) },
        },
      );
    });
    const gapFields = [
      'gender',
      'category',
      'domicile_state',
      'service_group',
      'ews',
      'nco',
      'msp',
    ];
    // 3 × 6 × 2 × 4 × 2 × 2 × 2 = 2,304 combinations: allowed.
    const allowed = runDrive(
      files32(candidateBytes(CODE, [sample()], { gapFields }), null, config),
    );
    expect(allowed.status).toBe('passed');
    // × 10 zones = 23,040 combinations: too many.
    const report = runDrive(
      files32(
        candidateBytes(CODE, [sample()], { gapFields: [...gapFields, 'zone'] }),
        null,
        config,
      ),
    );
    expectInvalidFile(report);
    expect(report.errors).toEqual([
      { path: 'gapFields', code: 'too_large', params: { max: 10000 } },
    ]);
  });
});

/** A copy of exam 32 with 4 text fields of a personal-data format. */
function personalConfig(): FileCopy {
  return edited(CODE, (root) => {
    const fields = getAt(root, 'rules.form.fields') as unknown[];
    const text = (id: string, format: string, required: boolean, maxLength: number) => ({
      id,
      section: 'personal',
      type: 'text',
      label: { en: id, bn: 'নাম' },
      required,
      maxLength,
      format,
    });
    fields.unshift(
      text('full_name', 'name_en', true, 100),
      text('name_bn', 'name_bn', false, 100),
      text('mobile', 'mobile_in', true, 10),
      text('email', 'email', false, 254),
    );
  });
}

describe('TC-R1-10-27 personal data', () => {
  const values: [string, string, string][] = [
    ['(a)', 'full_name', 'Test Candidate'],
    ['(b)', 'name_bn', 'পরীক্ষা'],
    ['(c)', 'mobile', '9000000001'],
    ['(d)', 'email', 'a@example.org'],
    ['(e)', 'aadhaar', '123412341234'],
  ];

  it.each(values)('TC-R1-10-27 %s a value of %s is refused and not shown', (_case, key, value) => {
    const candidate = { ...sample(), values: { ...sample32(), [key]: value } };
    const report = runDrive(files32(candidateBytes(CODE, [candidate]), null, personalConfig()));
    expectInvalidFile(report);
    expect(report.errors).toEqual([
      { path: `candidates[0].values.${key}`, code: 'personal_data_not_allowed', params: {} },
    ]);
    expect(reportText(report)).not.toContain(value);
  });

  it('TC-R1-10-27 (f) the runner fills the required personal fields', () => {
    const report = runDrive(files32(candidateBytes(CODE, [sample()]), null, personalConfig()));
    expect(report.status).toBe('passed');
    const result = report.results[0];
    expect(result?.requiredFields).toEqual(expect.arrayContaining(['full_name', 'mobile']));
    expect(result?.fieldErrors).toEqual([]);
    const required = result?.fieldErrors.filter((error) => error.code === 'required') ?? [];
    expect(required.map((error) => error.path)).not.toContain('values.full_name');
    expect(required.map((error) => error.path)).not.toContain('values.mobile');
  });

  it('TC-R1-10-27 (f) the fixed values pass the formats of a required field of each format', () => {
    const all = edited(CODE, (root) => {
      const fields = getAt(root, 'rules.form.fields') as unknown[];
      for (const [id, format] of [
        ['full_name', 'name_en'],
        ['name_bn', 'name_bn'],
        ['mobile', 'mobile_in'],
        ['email', 'email'],
      ] as const) {
        fields.push({
          id,
          section: 'personal',
          type: 'text',
          label: { en: id, bn: 'নাম' },
          required: true,
          maxLength: 100,
          format,
        });
      }
    });
    const report = runDrive(files32(candidateBytes(CODE, [sample()]), null, all));
    expect(report.status).toBe('passed');
    expect(report.results[0]?.fieldErrors).toEqual([]);
  });
});

describe('TC-R1-10-32 open points', () => {
  const POINTS = openPointBytes([
    testPoint('O3'),
    testPoint('O4', ['kp_cons_2024', 'wbp_cons_2024']),
  ]);

  // A candidate that fails min_age_after_service (age 30 − 13 = 17). Owner decision O4 (2026-12-08):
  // whole years. Born outside the normal band g_mf (owner rule O4, 2026-12-09). The legacy values of these tests
  // are made up for the mechanics of the report.
  function o4(): TestCandidate {
    return {
      id: 'c32-o4',
      values: {
        ...sample32(),
        service_group: 'C',
        service_years: 13,
        service_months: 6,
        service_days: 0,
        birth_date: '1993-06-15',
      },
      expected: {
        overall: 'not_eligible',
        ageResult: 'meets',
        bandId: 'cv',
        fee: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
        failedRules: ['min_age_after_service'],
      },
    };
  }

  function runWith(candidate: TestCandidate): RunnerReport {
    return runDrive(files32(candidateBytes(CODE, [candidate]), POINTS));
  }

  it('TC-R1-10-32 (a) a legacy result that differs is shown', () => {
    const report = runWith({ ...o4(), legacy: { overall: 'eligible' }, openPoint: 'O4' });
    expect(report.status).toBe('passed');
    expect(report.mismatches).toEqual([]);
    expect(report.openPointResults).toStrictEqual([
      {
        candidateId: 'c32-o4',
        openPoint: 'O4',
        legacy: { overall: 'eligible' },
        actual: { overall: 'not_eligible' },
        differsFromLegacy: true,
      },
    ]);
  });

  it('TC-R1-10-32 (b) legacy without openPoint', () => {
    const report = runWith({ ...o4(), legacy: { overall: 'eligible' } });
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([['candidates[0].openPoint', 'open_point_missing']]);
  });

  it('TC-R1-10-32 (c) an open point that is not in the list', () => {
    const report = runWith({ ...o4(), legacy: { overall: 'eligible' }, openPoint: 'O99' });
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([['candidates[0].openPoint', 'unknown_open_point']]);
  });

  it('TC-R1-10-32 (d) a legacy result that is equal', () => {
    const candidate = { ...sample('c32-o3'), openPoint: 'O3', legacy: sampleExpected32() };
    const report = runWith(candidate);
    expect(report.status).toBe('passed');
    expect(report.openPointResults).toStrictEqual([
      {
        candidateId: 'c32-o3',
        openPoint: 'O3',
        legacy: sampleExpected32(),
        actual: sampleExpected32(),
        differsFromLegacy: false,
      },
    ]);
  });

  it('TC-R1-10-32 (e) openPoint without legacy', () => {
    const report = runWith({ ...o4(), openPoint: 'O4' });
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([['candidates[0].legacy', 'missing']]);
  });

  it('TC-R1-10-32 (f) legacy null', () => {
    const report = runWith({ ...o4(), openPoint: 'O4', legacy: null });
    expect(report.status).toBe('passed');
    expect(report.openPointResults).toStrictEqual([
      {
        candidateId: 'c32-o4',
        openPoint: 'O4',
        legacy: null,
        actual: null,
        differsFromLegacy: true,
      },
    ]);
  });

  it('TC-R1-10-32 (legacy) legacy has the keys of expected only, and an openPoint is a text', () => {
    const unknown = runWith({ ...o4(), openPoint: 'O4', legacy: { challan: 30600 } });
    expect(errorsOf(unknown)).toEqual([['candidates[0].legacy.challan', 'unknown_key']]);
    const notObject = runWith({ ...o4(), openPoint: 'O4', legacy: [] as unknown as null });
    expect(errorsOf(notObject)).toEqual([['candidates[0].legacy', 'invalid_value']]);
    const notText = runWith({ ...o4(), openPoint: 4 as unknown as string, legacy: null });
    expect(errorsOf(notText)).toEqual([['candidates[0].openPoint', 'invalid_value']]);
    const fee = runWith({ ...o4(), openPoint: 'O4', legacy: { fee: { challan: 30600 } } });
    expect(fee.openPointResults[0]).toStrictEqual({
      candidateId: 'c32-o4',
      openPoint: 'O4',
      legacy: { fee: { challan: 30600 } },
      actual: { fee: { rowId: 'fee_full', online: 17000, esahaj: 19300 } },
      differsFromLegacy: true,
    });
  });

  it('TC-R1-10-32 (list) the open point list is checked', () => {
    expect(parseOpenPoints(null)).toEqual({ ok: true, points: [] });
    const good = parseOpenPoints(POINTS);
    expect(good.ok && good.points.map((point) => point.id)).toEqual(['O3', 'O4']);
    const encoder = new TextEncoder();
    const point = testPoint('O1');
    const cases: [string, Uint8Array, [string, string][]][] = [
      ['bad JSON', encoder.encode('{'), [['', 'invalid_json']]],
      ['too large', new Uint8Array(1_048_577).fill(0x20), [['', 'file_too_large']]],
      ['bad encoding', new Uint8Array([0xff]), [['', 'invalid_encoding']]],
      ['duplicate key', encoder.encode('{"points":[],"points":[]}'), [['points', 'duplicate_key']]],
      ['root list', encoder.encode('[]'), [['', 'invalid_value']]],
      ['no points', encoder.encode('{"formatVersion":1}'), [['points', 'missing']]],
      ['points not a list', openPointBytes([], { points: {} }), [['points', 'invalid_value']]],
      [
        'format version',
        openPointBytes([], { formatVersion: 2 }),
        [['formatVersion', 'unsupported_format_version']],
      ],
      ['unknown key', openPointBytes([], { colour: 1 }), [['colour', 'unknown_key']]],
      ['entry not an object', openPointBytes([1]), [['points[0]', 'invalid_value']]],
      ['repeated id', openPointBytes([point, point]), [['points[1].id', 'duplicate_id']]],
      [
        'bad values',
        openPointBytes([
          {
            ...point,
            id: 'O0',
            source: '',
            drives: [],
            current: 'x'.repeat(1001),
            question: 1,
            options: ['only 1'],
            colour: 1,
          },
        ]),
        [
          ['points[0].colour', 'unknown_key'],
          ['points[0].current', 'too_long'],
          ['points[0].drives', 'invalid_value'],
          ['points[0].id', 'invalid_value'],
          ['points[0].options', 'invalid_value'],
          ['points[0].question', 'invalid_value'],
          ['points[0].source', 'invalid_value'],
        ],
      ],
      [
        'bad entries',
        openPointBytes([
          { ...point, drives: ['KP'], options: ['A', ''], recommendation: undefined },
        ]),
        [
          ['points[0].drives[0]', 'invalid_value'],
          ['points[0].options[1]', 'invalid_value'],
          ['points[0].recommendation', 'missing'],
        ],
      ],
    ];
    for (const [name, bytes, errors] of cases) {
      const result = parseOpenPoints(bytes);
      expect(result.ok, name).toBe(false);
      expect(result.ok ? [] : result.errors.map((error) => [error.path, error.code]), name).toEqual(
        errors,
      );
    }
  });

  it('TC-R1-10-32 (list) a list that is not valid makes the run invalid_file', () => {
    const report = runDrive(files32(candidateBytes(CODE, [sample()]), openPointBytes([1])));
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([['openPoints.points[0]', 'invalid_value']]);
  });
});

describe('TC-R1-10-95 an open point can hold the owner decision', () => {
  const decided = { ...testPoint('O1'), decision: { date: '2026-12-08', text: 'A.' } };

  it('TC-R1-10-95 (list) a point with a decision keeps it; a point without one has none', () => {
    const result = parseOpenPoints(openPointBytes([decided, testPoint('O2')]));
    expect(result.ok).toBe(true);
    const points = result.ok ? result.points : [];
    expect(points[0]?.decision).toStrictEqual({ date: '2026-12-08', text: 'A.' });
    expect(points[1] !== undefined && 'decision' in points[1]).toBe(false);
  });

  it('TC-R1-10-95 (list) a decision that is not valid is refused', () => {
    const cases: [string, unknown, [string, string][]][] = [
      ['not an object', 'A.', [['points[0].decision', 'invalid_value']]],
      ['no date', { text: 'A.' }, [['points[0].decision.date', 'missing']]],
      ['no text', { date: '2026-12-08' }, [['points[0].decision.text', 'missing']]],
      [
        'not a date',
        { date: '2026-02-30', text: 'A.' },
        [['points[0].decision.date', 'invalid_date']],
      ],
      [
        'date not text',
        { date: 20261208, text: 'A.' },
        [['points[0].decision.date', 'invalid_date']],
      ],
      [
        'empty text',
        { date: '2026-12-08', text: '' },
        [['points[0].decision.text', 'invalid_value']],
      ],
      [
        'long text',
        { date: '2026-12-08', text: 'x'.repeat(1001) },
        [['points[0].decision.text', 'too_long']],
      ],
      [
        'unknown key',
        { date: '2026-12-08', text: 'A.', colour: 1 },
        [['points[0].decision.colour', 'unknown_key']],
      ],
    ];
    for (const [name, decision, errors] of cases) {
      const result = parseOpenPoints(openPointBytes([{ ...testPoint('O1'), decision }]));
      expect(result.ok, name).toBe(false);
      expect(result.ok ? [] : result.errors.map((error) => [error.path, error.code]), name).toEqual(
        errors,
      );
    }
  });
});

describe('TC-R1-10-90 gapFields holds each field of a band or fee when', () => {
  const missing = (field: string) => ({
    path: 'gapFields',
    code: 'gap_field_missing',
    params: { field },
  });

  it('TC-R1-10-90 (a) a list without service_group is not valid', () => {
    const report = run([sample()], { gapFields: ['category', 'gender', 'domicile_state'] });
    expectInvalidFile(report);
    expect(report.errors).toEqual([missing('service_group')]);
  });

  it.each([
    ['(b) only domicile_state', ['domicile_state']],
    ['(c) an empty list', []],
  ])('TC-R1-10-90 %s names each missing field in form order', (_name, gapFields) => {
    const report = run([sample()], { gapFields });
    expectInvalidFile(report);
    expect(report.errors).toEqual([
      missing('gender'),
      missing('category'),
      missing('service_group'),
    ]);
  });

  it.each([
    ['(d) the 4 committed fields', ['category', 'gender', 'domicile_state', 'service_group']],
    [
      '(e) the 4 committed fields and ews',
      ['category', 'gender', 'domicile_state', 'service_group', 'ews'],
    ],
  ])('TC-R1-10-90 %s pass', (_name, gapFields) => {
    const report = run([sample()], { gapFields });
    expect(report.errors).toEqual([]);
    expect(report.status).toBe('passed');
  });

  it('TC-R1-10-90 (f) an unknown entry gives only invalid_value', () => {
    const report = run([sample()], { gapFields: ['no_such_field'] });
    expectInvalidFile(report);
    expect(errorsOf(report)).toEqual([['gapFields[0]', 'invalid_value']]);
  });
});
