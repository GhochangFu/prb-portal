/**
 * The source of the vector files in `test-vectors/`. Each vector is built from the fixtures. Each
 * `expected` is written by hand from the test-case file: it starts from `R1` (the result of S1 and
 * C1, written by hand) and changes the keys that differ. This file calls no function of the
 * engine. `pnpm --filter @prb/rules vectors:write` writes the files.
 */
import {
  C1,
  R1,
  S1_FIELD_IDS,
  bandOf,
  c1,
  fieldConfig,
  fieldOf,
  listOf,
  localText,
  objectOf,
  optionOf,
  rowOf,
  s1,
  smallConfig,
} from './fixtures.js';
import type { Vector } from './vectors.js';

type JsonObject = ReturnType<typeof s1>;
type Change = (config: JsonObject) => void;

interface ErrorObject {
  path: string;
  code: string;
  params: Record<string, unknown>;
}

interface Rule {
  ruleId: string;
  bandId?: string | null;
  outcome: string;
  reason?: string;
  value: unknown;
  limits: Record<string, unknown> | null;
}

interface Result {
  configVersion: string | null;
  valuesUsed: Record<string, unknown>;
  visibleFields: string[];
  requiredFields: string[];
  fieldErrors: ErrorObject[];
  eligibility: { overall: string; rules: Rule[] };
  fee: Record<string, unknown>;
  requiredDocuments: string[];
}

// ---------------------------------------------------------------------------------------------
// Configurations
// ---------------------------------------------------------------------------------------------

function firstOf(list: JsonObject[]): JsonObject {
  const first = list[0];
  if (first === undefined) {
    throw new Error('empty list');
  }
  return first;
}

/** S1 with all the changes. */
function s1With(...changes: Change[]): JsonObject {
  return s1((config) => {
    for (const change of changes) {
      change(config);
    }
  });
}

/**
 * S1 without the normal band `ur`. Owner rule O4 "normal band wins" (2026-12-09, R1-10 PR #36): a
 * UR candidate inside `ur` meets the age check whatever the service claim, so the vectors of the
 * service rules (TC-R1-09-51, TC-R1-09-70) remove `ur` and the band `cv` decides.
 */
function withoutUr(config: JsonObject): void {
  const age = config.age as { bands: { id: string }[] };
  age.bands = age.bands.filter((band) => band.id !== 'ur');
}

function setBand(id: string, change: { minYears?: number; maxYears?: number }): Change {
  return (config) => {
    Object.assign(bandOf(config, id), change);
  };
}

function setRef(date: string): Change {
  return (config) => {
    objectOf(config, 'age').referenceDate = date;
  };
}

/** S2: S1 without the fields `religion`, `criminal_case` and `criminal_case_details`. */
export function s2Config(): JsonObject {
  return s1((config) => {
    const form = objectOf(config, 'form');
    form.fields = listOf(form, 'fields').filter(
      (f) => f.id !== 'religion' && f.id !== 'criminal_case' && f.id !== 'criminal_case_details',
    );
  });
}

/** S4: S1 with the category codes `CAT_P` and `CAT_Q` (TC-R1-09-25). */
export function s4Config(): JsonObject {
  return s1((config) => {
    fieldOf(config, 'category').options = [
      optionOf('CAT_P', 'Category P', 'শ্রেণি পি'),
      optionOf('CAT_Q', 'Category Q', 'শ্রেণি কিউ'),
    ];
    fieldOf(config, 'ews').showIf = {
      op: 'all',
      of: [
        { op: 'eq', field: 'category', value: 'CAT_P' },
        { op: 'eq', field: 'domicile_state', value: 'WB' },
      ],
    };
    const age = objectOf(config, 'age');
    age.bands = listOf(age, 'bands').filter(
      (b) => b.id !== 'ur_t' && b.id !== 'obc' && b.id !== 'scst_t' && b.id !== 'scst',
    );
    bandOf(config, 'ur').when = { op: 'eq', field: 'category', value: 'CAT_P' };
    firstOf(listOf(objectOf(config, 'eligibility'), 'rules')).check = {
      op: 'in',
      field: 'category',
      values: ['CAT_P'],
    };
    firstOf(listOf(config, 'documents')).requiredIf = {
      op: 'eq',
      field: 'category',
      value: 'CAT_Q',
    };
    objectOf(config, 'fee').rows = [
      {
        id: 'FP',
        when: { op: 'eq', field: 'category', value: 'CAT_P' },
        applicationFee: 4321,
        processingCharge: 0,
        channels: { online: 0 },
      },
    ];
  });
}

/** S7: S1 with the row `FX` first, or after `F2` (TC-R1-09-56). */
function s7Config(first: boolean): JsonObject {
  return s1((config) => {
    const rows = listOf(objectOf(config, 'fee'), 'rows');
    const fx = {
      id: 'FX',
      when: { op: 'in', field: 'sub_category', values: ['Y', 'E'] },
      applicationFee: 0,
      processingCharge: 0,
      channels: { online: 0 },
    };
    if (first) {
      rows.unshift(fx);
    } else {
      rows.push(fx);
    }
  });
}

/** The bands of configuration L (TC-R1-09-46): key, min, max, bornOnOrAfter, bornOnOrBefore. */
const L_BANDS: [string, number, number, string, string][] = [
  ['k1', 18, 30, '1994-01-01', '2006-01-01'],
  ['k2', 18, 33, '1991-01-01', '2006-01-01'],
  ['k3', 18, 33, '1991-01-01', '2006-01-01'],
  ['k4', 18, 35, '1989-01-01', '2006-01-01'],
  ['k5', 18, 38, '1986-01-01', '2006-01-01'],
  ['k6', 20, 30, '1994-01-01', '2004-01-01'],
  ['k7', 20, 33, '1991-01-01', '2004-01-01'],
  ['k8', 20, 35, '1989-01-01', '2004-01-01'],
];

function lConfig(): JsonObject {
  return smallConfig(
    [
      fieldConfig('band_key', 'main', 'pick_list', localText('Band', 'ব্যান্ড'), true, {
        options: L_BANDS.map(([key]) => optionOf(key, key, key)),
      }),
      fieldConfig('dob', 'main', 'date', localText('Birth', 'জন্ম'), true),
    ],
    {
      age: {
        birthDateField: 'dob',
        referenceDate: '2024-01-01',
        bands: L_BANDS.map(([key, minYears, maxYears]) => ({
          id: key,
          when: { op: 'eq', field: 'band_key', value: key },
          minYears,
          maxYears,
        })),
      },
    },
  );
}

function tc30Config(): JsonObject {
  const label = localText('Label', 'লেবেল');
  return smallConfig(
    [
      fieldConfig('a', 'main', 'yes_no', label, false),
      fieldConfig('b', 'main', 'pick_list', label, false, {
        options: [optionOf('x', 'X', 'এক্স'), optionOf('y', 'Y', 'ওয়াই')],
        showIf: { op: 'is_true', field: 'a' },
      }),
      fieldConfig('c', 'main', 'text', label, true, {
        maxLength: 10,
        showIf: { op: 'eq', field: 'b', value: 'x' },
      }),
    ],
    {
      documents: [
        {
          id: 'd1',
          label: localText('Doc', 'নথি'),
          requiredIf: { op: 'eq', field: 'b', value: 'x' },
        },
      ],
    },
  );
}

function tc69Config(): JsonObject {
  const label = localText('Label', 'লেবেল');
  return smallConfig([
    fieldConfig('a', 'main', 'text', label, false, { maxLength: 45 }),
    fieldConfig('b', 'main', 'text', label, false, { maxLength: 45, format: 'name_bn' }),
  ]);
}

/** S1 without the bands `ur_t` and `scst_t`; `ur` and `scst` only for `M` and `F`. */
function tc48Config(): JsonObject {
  return s1((config) => {
    const age = objectOf(config, 'age');
    age.bands = listOf(age, 'bands').filter((b) => b.id !== 'ur_t' && b.id !== 'scst_t');
    for (const id of ['ur', 'scst']) {
      const band = bandOf(config, id);
      band.when = {
        op: 'all',
        of: [band.when as JsonObject, { op: 'in', field: 'gender', values: ['M', 'F'] }],
      };
    }
  });
}

/** S1 with the band `ur` first. */
function urFirst(): JsonObject {
  return s1((config) => {
    const age = objectOf(config, 'age');
    const ur = bandOf(config, 'ur');
    age.bands = [ur, ...listOf(age, 'bands').filter((b) => b !== ur)];
  });
}

function withEnumerableKey(target: JsonObject, key: string, value: JsonObject): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function withNewField(id: string): JsonObject {
  return s1((config) => {
    listOf(objectOf(config, 'form'), 'fields').push({
      id,
      section: 'contact',
      type: 'yes_no',
      label: localText('Extra', 'অতিরিক্ত'),
      required: false,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Parts of the expected results (written by hand)
// ---------------------------------------------------------------------------------------------

function error(path: string, code: string, params: Record<string, unknown> = {}): ErrorObject {
  return { path, code, params };
}

/** A value error at `values.<id>`. */
function fe(id: string, code: string, params: Record<string, unknown> = {}): ErrorObject {
  return error(`values.${id}`, code, params);
}

const PARSE_OK = { ok: true };

function parseFails(...errors: ErrorObject[]): { ok: false; errors: ErrorObject[] } {
  return { ok: false, errors };
}

/** The limits of the bands of S1 with the reference date `2024-01-01`. */
const BAND_LIMITS: Record<string, [string, string]> = {
  ex_ye: ['1984-01-01', '2006-01-01'],
  ex_hv: ['1984-01-01', '2006-01-01'],
  cv: ['1989-01-01', '2006-01-01'],
  dept: ['1989-01-01', '2006-01-01'],
  ur_t: ['1991-01-01', '2006-01-01'],
  ur: ['1994-01-01', '2006-01-01'],
  obc: ['1991-01-01', '2006-01-01'],
  scst_t: ['1986-01-01', '2006-01-01'],
  scst: ['1989-01-01', '2006-01-01'],
};

/** The age rule with the given limits. */
function ageWith(
  bandId: string,
  outcome: string,
  value: string | null,
  bornOnOrAfter: string,
  bornOnOrBefore: string,
): Rule {
  return { ruleId: 'age', bandId, outcome, value, limits: { bornOnOrAfter, bornOnOrBefore } };
}

/** The age rule of a band of S1 (reference date `2024-01-01`). */
function age(bandId: string, outcome = 'meets', value: string | null = '2000-06-15'): Rule {
  const limits = BAND_LIMITS[bandId];
  if (limits === undefined) {
    throw new Error(`no band ${bandId}`);
  }
  return ageWith(bandId, outcome, value, limits[0], limits[1]);
}

/** The age rule when no band can be chosen (a band condition is unknown). */
function ageNoChoice(value: string | null): Rule {
  return { ruleId: 'age', bandId: null, outcome: 'unknown', value, limits: null };
}

function minPercent(value: number | null = 62.5, outcome = 'meets'): Rule {
  return { ruleId: 'min_percent', outcome, value, limits: { min: 35 } };
}

function domicileCategory(outcome: string, value: string | null): Rule {
  return { ruleId: 'domicile_category', outcome, value, limits: { values: ['UR'] } };
}

const SERVICE_LIMIT = { years: 3, months: 0, days: 0 };

// Owner decision O4 (2026-12-08, PR #36): whole years of service (the months and the days do not
// count); the age after service is the age in whole years minus those years.
function minService(years: number, outcome: string): Rule {
  return { ruleId: 'min_service', outcome, value: { years }, limits: SERVICE_LIMIT };
}

const MIN_SERVICE_UNKNOWN: Rule = {
  ruleId: 'min_service',
  outcome: 'unknown',
  value: null,
  limits: SERVICE_LIMIT,
};

function afterService(
  outcome: string,
  birthDate: string,
  serviceYears: number,
  bornOnOrBefore: string,
): Rule {
  return {
    ruleId: 'min_age_after_service',
    outcome,
    value: { birthDate, serviceYears },
    limits: { minYears: 18, bornOnOrBefore },
  };
}

const AFTER_SERVICE_UNKNOWN: Rule = {
  ruleId: 'min_age_after_service',
  outcome: 'unknown',
  value: null,
  limits: { minYears: 18, bornOnOrBefore: null },
};

function eligibility(overall: string, ...rules: Rule[]): Result['eligibility'] {
  return { overall, rules };
}

const FEE_F1 = {
  ok: true,
  rowId: 'F1',
  applicationFee: 0,
  processingCharge: 3000,
  channels: [
    { channel: 'online', charge: 0, total: 3000 },
    { channel: 'esahaj', charge: 3000, total: 6000 },
  ],
};

/** The fee of the 1 row `F0` of `smallConfig`. */
const FEE_F0 = {
  ok: true,
  rowId: 'F0',
  applicationFee: 0,
  processingCharge: 0,
  channels: [{ channel: 'online', charge: 0, total: 0 }],
};

function feeMissing(fields: string[]): Record<string, unknown> {
  return { ok: false, code: 'missing_value', params: { fields } };
}

const SERVICE_IDS = ['service_years', 'service_months', 'service_days'];

/** The fields of S1 that are not required. */
const OPTIONAL = ['name_bn', 'hs_year'];

/** The shown fields of S1: those of R1 with `add` and without `remove`, in S1 order. */
function shown(
  add: string[] = [],
  remove: string[] = [],
): { visibleFields: string[]; requiredFields: string[] } {
  const ids = new Set([...R1.visibleFields.filter((id) => !remove.includes(id)), ...add]);
  const visibleFields = S1_FIELD_IDS.filter((id) => ids.has(id));
  return {
    visibleFields,
    requiredFields: visibleFields.filter((id) => !OPTIONAL.includes(id)),
  };
}

/** R1 with the changes. */
function result(change: Partial<Result> = {}): Result {
  const base = JSON.parse(JSON.stringify(R1)) as Result;
  return { ...base, ...change };
}

/** A result of `smallConfig` (no age, no rule, the fee row `F0`, no document). */
function smallResult(change: Partial<Result>): Result {
  return {
    configVersion: 'small-v1',
    valuesUsed: {},
    visibleFields: [],
    requiredFields: [],
    fieldErrors: [],
    eligibility: { overall: 'eligible', rules: [] },
    fee: FEE_F0,
    requiredDocuments: [],
    ...change,
  };
}

/** S1 with a candidate of the category SC or ST (`ews` hidden, band `scst`, fee `F1`). */
function scResult(valuesUsed: JsonObject, change: Partial<Result> = {}): Result {
  return result({
    valuesUsed,
    ...shown([], ['ews']),
    eligibility: eligibility('eligible', age('scst'), minPercent()),
    fee: FEE_F1,
    requiredDocuments: ['caste_cert'],
    ...change,
  });
}

/** S1 when `category` has no usable value: `ews` hidden, no band, no fee. */
function noCategoryResult(error: ErrorObject, valuesUsed: JsonObject): Result {
  return result({
    valuesUsed,
    ...shown([], ['ews']),
    fieldErrors: [error],
    eligibility: eligibility('unknown', ageNoChoice('2000-06-15'), minPercent()),
    fee: feeMissing(['category']),
  });
}

/** S1 when `values` is not a usable object: no value for each field. */
const NO_VALUES_RESULT = result({
  valuesUsed: {},
  ...shown([], ['ews']),
  fieldErrors: [error('values', 'wrong_type')],
  eligibility: eligibility(
    'unknown',
    ageNoChoice(null),
    domicileCategory('unknown', null),
    minPercent(null, 'unknown'),
  ),
  fee: feeMissing(['category']),
});

// ---------------------------------------------------------------------------------------------
// Vectors
// ---------------------------------------------------------------------------------------------

function tcId(n: number): string {
  return `TC-R1-09-${String(n).padStart(2, '0')}`;
}

/** A vector that only parses the configuration. */
function parseVector(id: string, tc: number, config: unknown, parse: unknown): Vector {
  return { id, tc: tcId(tc), config, values: null, expected: { parse } };
}

/** A vector that parses the configuration (ok) and evaluates the values. */
function evalVector(id: string, tc: number, config: unknown, values: unknown, r: Result): Vector {
  return { id, tc: tcId(tc), config, values, expected: { parse: PARSE_OK, result: r } };
}

function schemaVectors(): Vector[] {
  const list: Vector[] = [parseVector('tc01-s1', 1, s1(), PARSE_OK)];
  list.push(
    parseVector(
      'tc02-matches',
      2,
      s1((c) => {
        fieldOf(c, 'husband_name').showIf = { op: 'matches', field: 'gender', value: 'F' };
      }),
      parseFails(error('form.fields[5].showIf.op', 'unknown_part', { value: 'matches' })),
    ),
    parseVector(
      'tc04-a-sql-kind',
      4,
      s1((c) => {
        listOf(objectOf(c, 'eligibility'), 'rules').push({
          id: 'doc_rule',
          kind: 'sql',
          where: "CasteID in ('B','A')",
        });
      }),
      parseFails(error('eligibility.rules[2].kind', 'unknown_part', { value: 'sql' })),
    ),
    parseVector(
      'tc04-b-procedure',
      4,
      s1((c) => {
        objectOf(c, 'age').validateProc = 'Get_ValidateDOB_WBPCons24';
      }),
      parseFails(error('age.validateProc', 'unknown_key')),
    ),
    parseVector(
      'tc04-c-sql-text',
      4,
      s1((c) => {
        firstOf(listOf(c, 'documents')).requiredIfSql = 'exists(select 1)';
      }),
      parseFails(error('documents[0].requiredIfSql', 'unknown_key')),
    ),
    parseVector(
      'tc06-self',
      6,
      s1((c) => {
        fieldOf(c, 'husband_name').showIf = { op: 'is_set', field: 'husband_name' };
      }),
      parseFails(
        error('form.fields[5].showIf', 'cycle', { cycle: ['husband_name', 'husband_name'] }),
      ),
    ),
  );
  list.push(parseVector('tc12-2024-02-29', 12, s1With(setRef('2024-02-29')), PARSE_OK));
  const badDates: [string, string | number][] = [
    ['2023-02-29', '2023-02-29'],
    ['2024-02-30', '2024-02-30'],
    ['2024-13-01', '2024-13-01'],
    ['2024-1-1', '2024-1-1'],
    ['with-time', '2024-01-01T00:00:00Z'],
    ['empty', ''],
    ['number', 20240101],
    ['year-0', '0000-01-01'],
  ];
  for (const [name, value] of badDates) {
    list.push(
      parseVector(
        `tc12-${name}`,
        12,
        s1((c) => {
          objectOf(c, 'age').referenceDate = value;
        }),
        parseFails(error('age.referenceDate', 'invalid_date')),
      ),
    );
  }
  const fees: [string, number | string | null, boolean][] = [
    ['0', 0, true],
    ['100000000', 100000000, true],
    ['100000001', 100000001, false],
    ['1500.5', 1500.5, false],
    ['minus-1', -1, false],
    ['text', '12000', false],
    ['null', null, false],
  ];
  for (const [name, value, ok] of fees) {
    list.push(
      parseVector(
        `tc14-fee-${name}`,
        14,
        s1((c) => {
          rowOf(c, 'F2').applicationFee = value;
        }),
        ok ? PARSE_OK : parseFails(error('fee.rows[1].applicationFee', 'invalid_value')),
      ),
    );
  }
  list.push(
    parseVector(
      'tc14-no-rows',
      14,
      s1((c) => {
        objectOf(c, 'fee').rows = [];
      }),
      parseFails(error('fee.rows', 'invalid_value')),
    ),
    parseVector(
      'tc14-no-channels',
      14,
      s1((c) => {
        rowOf(c, 'F2').channels = {};
      }),
      parseFails(error('fee.rows[1].channels', 'invalid_value')),
    ),
    parseVector(
      'tc18-a-proto',
      18,
      s1((c) => {
        withEnumerableKey(c, '__proto__', { polluted: 'yes' });
        const first = fieldOf(c, 'full_name');
        withEnumerableKey(first, '__proto__', { polluted: 'yes' });
        withEnumerableKey(objectOf(first, 'label'), '__proto__', { polluted: 'yes' });
      }),
      parseFails(
        error('__proto__', 'unknown_key'),
        error('form.fields[0].__proto__', 'unknown_key'),
        error('form.fields[0].label.__proto__', 'unknown_key'),
      ),
    ),
    parseVector(
      'tc18-b-constructor',
      18,
      s1((c) => {
        withEnumerableKey(c, 'constructor', { prototype: { polluted: 'yes' } });
      }),
      parseFails(error('constructor', 'unknown_key')),
    ),
    parseVector(
      'tc18-c-field-constructor',
      18,
      withNewField('constructor'),
      parseFails(error('form.fields[24].id', 'reserved_id', { id: 'constructor' })),
    ),
    parseVector(
      'tc18-c-field-proto',
      18,
      withNewField('__proto__'),
      parseFails(error('form.fields[24].id', 'invalid_value')),
    ),
  );
  return list;
}

function formVectors(): Vector[] {
  const list: Vector[] = [evalVector('tc23-c1', 23, s1(), C1, result())];

  // TC-R1-09-24: S2 asks no question about religion or a criminal case.
  const s2Used = c1({}, ['religion', 'criminal_case']);
  const s2Shown = shown([], ['religion', 'criminal_case']);
  list.push(
    evalVector(
      'tc24-s2-c1b',
      24,
      s2Config(),
      c1({}, ['religion', 'criminal_case']),
      result({ valuesUsed: s2Used, ...s2Shown }),
    ),
    evalVector(
      'tc24-s2-c1',
      24,
      s2Config(),
      C1,
      result({
        valuesUsed: s2Used,
        ...s2Shown,
        fieldErrors: [fe('criminal_case', 'unknown_field'), fe('religion', 'unknown_field')],
      }),
    ),
  );

  // TC-R1-09-25: the codes and the fee come from the configuration.
  list.push(
    evalVector(
      'tc25-cat-p',
      25,
      s4Config(),
      c1({ category: 'CAT_P' }),
      result({
        valuesUsed: c1({ category: 'CAT_P' }),
        fee: {
          ok: true,
          rowId: 'FP',
          applicationFee: 4321,
          processingCharge: 0,
          channels: [{ channel: 'online', charge: 0, total: 4321 }],
        },
      }),
    ),
    evalVector(
      'tc25-ur',
      25,
      s4Config(),
      c1({ category: 'UR' }),
      noCategoryResult(fe('category', 'not_in_list'), c1({}, ['category', 'ews'])),
    ),
  );

  // TC-R1-09-27: the husband's name only for a married female.
  const fm = c1({ gender: 'F', marital_status: 'M', husband_name: 'Karim Sheikh' });
  list.push(
    evalVector('tc27-f-m', 27, s1(), fm, result({ valuesUsed: fm, ...shown(['husband_name']) })),
  );
  const fu = c1({ gender: 'F', marital_status: 'U' });
  list.push(evalVector('tc27-f-u', 27, s1(), fu, result({ valuesUsed: fu })));
  const mm = c1({ gender: 'M', marital_status: 'M' });
  list.push(evalVector('tc27-m-m', 27, s1(), mm, result({ valuesUsed: mm })));
  const tm = c1({ gender: 'T', marital_status: 'M' });
  list.push(
    evalVector(
      'tc27-t-m',
      27,
      s1(),
      tm,
      result({ valuesUsed: tm, eligibility: eligibility('eligible', age('ur_t'), minPercent()) }),
    ),
  );

  // TC-R1-09-28: a hidden field is not required.
  list.push(evalVector('tc28-a-sc', 28, s1(), scNoEws(), scResult(scNoEws())));
  list.push(
    evalVector(
      'tc28-b-ur-wb',
      28,
      s1(),
      c1({}, ['ews']),
      result({ valuesUsed: c1({}, ['ews']), fieldErrors: [fe('ews', 'required')] }),
    ),
  );
  const ot = c1({ domicile_state: 'OT' }, ['ews']);
  list.push(
    evalVector(
      'tc28-c-ot',
      28,
      s1(),
      ot,
      result({
        valuesUsed: ot,
        ...shown([], ['ews']),
        eligibility: eligibility(
          'eligible',
          age('ur'),
          domicileCategory('meets', 'UR'),
          minPercent(),
        ),
      }),
    ),
  );

  // TC-R1-09-29: the values of hidden fields are not used.
  const old = c1({
    category: 'SC',
    ews: true,
    criminal_case: false,
    criminal_case_details: 'Case 12/2019',
    sub_category: 'N',
    service_years: 5,
  });
  list.push(
    evalVector('tc29-old-values', 29, s1(), old, scResult(scNoEws())),
    evalVector('tc29-clean', 29, s1(), scNoEws(), scResult(scNoEws())),
  );

  // TC-R1-09-30: a field whose condition uses a hidden field is hidden.
  list.push(
    evalVector(
      'tc30-hidden-chain',
      30,
      tc30Config(),
      { a: false, b: 'x' },
      smallResult({ valuesUsed: { a: false }, visibleFields: ['a'] }),
    ),
  );

  // TC-R1-09-32: values of the wrong type.
  const noBirth = c1({}, ['birth_date']);
  const birthUnknown = eligibility('unknown', age('ur', 'unknown', null), minPercent());
  const birthCases: [string, unknown, string][] = [
    ['birth-number', 20000615, 'wrong_type'],
    ['birth-slashes', '15/06/2000', 'wrong_type'],
    ['birth-feb-30', '2000-02-30', 'invalid_date'],
  ];
  for (const [name, value, code] of birthCases) {
    list.push(
      evalVector(
        `tc32-${name}`,
        32,
        s1(),
        c1({ birth_date: value }),
        result({
          valuesUsed: noBirth,
          fieldErrors: [fe('birth_date', code)],
          eligibility: birthUnknown,
        }),
      ),
    );
  }
  list.push(
    evalVector(
      'tc32-year-text',
      32,
      s1(),
      c1({ class_x_year: '2016' }),
      result({
        valuesUsed: c1({}, ['class_x_year']),
        fieldErrors: [fe('class_x_year', 'wrong_type')],
      }),
    ),
    evalVector(
      'tc32-criminal-text',
      32,
      s1(),
      c1({ criminal_case: 'Y' }),
      result({
        valuesUsed: c1({}, ['criminal_case']),
        fieldErrors: [fe('criminal_case', 'wrong_type')],
      }),
    ),
    evalVector(
      'tc32-category-number',
      32,
      s1(),
      c1({ category: 1 }),
      noCategoryResult(fe('category', 'wrong_type'), c1({}, ['category', 'ews'])),
    ),
    evalVector(
      'tc32-gender-list',
      32,
      s1(),
      c1({ gender: ['M'] }),
      result({
        valuesUsed: c1({}, ['gender']),
        fieldErrors: [fe('gender', 'wrong_type')],
        eligibility: eligibility('unknown', ageNoChoice('2000-06-15'), minPercent()),
      }),
    ),
    evalVector(
      'tc32-name-object',
      32,
      s1(),
      c1({ full_name: {} }),
      result({ valuesUsed: c1({}, ['full_name']), fieldErrors: [fe('full_name', 'wrong_type')] }),
    ),
    evalVector('tc32-values-null', 32, s1(), null, NO_VALUES_RESULT),
    evalVector('tc32-values-array', 32, s1(), [], NO_VALUES_RESULT),
    evalVector('tc32-values-text', 32, s1(), 'C1', NO_VALUES_RESULT),
  );

  // TC-R1-09-33: range and decimals of a number.
  const percentOk: [string, number, string, string][] = [
    ['0', 0, 'not_eligible', 'does_not_meet'],
    ['100', 100, 'eligible', 'meets'],
    ['62.55', 62.55, 'eligible', 'meets'],
  ];
  for (const [name, value, overall, outcome] of percentOk) {
    list.push(
      evalVector(
        `tc33-percent-${name}`,
        33,
        s1(),
        c1({ class_x_percent: value }),
        result({
          valuesUsed: c1({ class_x_percent: value }),
          eligibility: eligibility(overall, age('ur'), minPercent(value, outcome)),
        }),
      ),
    );
  }
  const percentBad: [string, number, ErrorObject][] = [
    ['100.01', 100.01, fe('class_x_percent', 'above_max', { max: 100 })],
    ['minus-0.01', -0.01, fe('class_x_percent', 'below_min', { min: 0 })],
    ['62.555', 62.555, fe('class_x_percent', 'too_many_decimals', { decimals: 2 })],
  ];
  for (const [name, value, err] of percentBad) {
    list.push(
      evalVector(
        `tc33-percent-${name}`,
        33,
        s1(),
        c1({ class_x_percent: value }),
        result({
          valuesUsed: c1({}, ['class_x_percent']),
          fieldErrors: [err],
          eligibility: eligibility('unknown', age('ur'), minPercent(null, 'unknown')),
        }),
      ),
    );
  }
  list.push(
    evalVector(
      'tc33-year-1950',
      33,
      s1(),
      c1({ class_x_year: 1950 }),
      result({ valuesUsed: c1({ class_x_year: 1950 }) }),
    ),
    // 2030 is a correct year, but hs_year 2018 is then less than 2030 + 2.
    evalVector(
      'tc33-year-2030',
      33,
      s1(),
      c1({ class_x_year: 2030 }),
      result({
        valuesUsed: c1({ class_x_year: 2030 }),
        fieldErrors: [fe('hs_year', 'cross_field', { ruleId: 'hs_after_x' })],
      }),
    ),
  );
  const yearBad: [string, number, ErrorObject][] = [
    ['1949', 1949, fe('class_x_year', 'below_min', { min: 1950 })],
    ['2031', 2031, fe('class_x_year', 'above_max', { max: 2030 })],
    ['2016.5', 2016.5, fe('class_x_year', 'too_many_decimals', { decimals: 0 })],
  ];
  for (const [name, value, err] of yearBad) {
    list.push(
      evalVector(
        `tc33-year-${name}`,
        33,
        s1(),
        c1({ class_x_year: value }),
        result({ valuesUsed: c1({}, ['class_x_year']), fieldErrors: [err] }),
      ),
    );
  }

  // TC-R1-09-34: length after NFC, no change of the text.
  const nameCases: [string, Record<string, string>, ErrorObject | null][] = [
    ['name-45', { full_name: 'a'.repeat(45) }, null],
    ['name-46', { full_name: 'a'.repeat(46) }, fe('full_name', 'too_long', { max: 45 })],
    ['bn-name', { name_bn: 'শেখ রহমান' }, null],
    ['bn-one-code-point', { name_bn: 'নিয়োগ' }, null],
    ['bn-two-code-points', { name_bn: 'নিয়োগ' }, null],
    ['bn-45', { name_bn: 'ক'.repeat(45) }, null],
    ['bn-46', { name_bn: 'ক'.repeat(46) }, fe('name_bn', 'too_long', { max: 45 })],
    ['bn-in-name-en', { full_name: 'শেখ রহমান' }, fe('full_name', 'format')],
  ];
  for (const [name, change, err] of nameCases) {
    const key = Object.keys(change)[0] ?? '';
    list.push(
      evalVector(
        `tc34-${name}`,
        34,
        s1(),
        c1(change),
        err === null
          ? result({ valuesUsed: c1(change) })
          : result({ valuesUsed: c1({}, [key]), fieldErrors: [err] }),
      ),
    );
  }

  // TC-R1-09-35: no guess of a spelling or a code.
  list.push(
    evalVector(
      'tc35-shaikh',
      35,
      s1(),
      c1({ full_name: 'Shaikh Rahman' }),
      result({ valuesUsed: c1({ full_name: 'Shaikh Rahman' }) }),
    ),
  );
  const badNames: [string, string][] = [
    ['dot', 'Sk. Rahaman'],
    ['leading-space', ' Shaikh Rahman'],
    ['double-space', 'Shaikh  Rahman'],
  ];
  for (const [name, value] of badNames) {
    list.push(
      evalVector(
        `tc35-${name}`,
        35,
        s1(),
        c1({ full_name: value }),
        result({ valuesUsed: c1({}, ['full_name']), fieldErrors: [fe('full_name', 'format')] }),
      ),
    );
  }
  const badCodes: [string, string][] = [
    ['lower', 'ur'],
    ['trailing-space', 'UR '],
    ['mixed-case', 'Ur'],
    ['inner-space', 'U R'],
  ];
  for (const [name, value] of badCodes) {
    list.push(
      evalVector(
        `tc35-category-${name}`,
        35,
        s1(),
        c1({ category: value }),
        noCategoryResult(fe('category', 'not_in_list'), c1({}, ['category', 'ews'])),
      ),
    );
  }

  // TC-R1-09-37: cross-field rules.
  list.push(
    evalVector('tc37-hs-2018', 37, s1(), c1({ hs_year: 2018 }), result()),
    evalVector(
      'tc37-hs-2017',
      37,
      s1(),
      c1({ hs_year: 2017 }),
      result({
        valuesUsed: c1({ hs_year: 2017 }),
        fieldErrors: [fe('hs_year', 'cross_field', { ruleId: 'hs_after_x' })],
      }),
    ),
    evalVector(
      'tc37-no-hs',
      37,
      s1(),
      c1({}, ['hs_year']),
      result({ valuesUsed: c1({}, ['hs_year']) }),
    ),
  );
  const mspCases: [string, string, string, ErrorObject[]][] = [
    ['in-order', '2020-01-01', '2020-01-02', []],
    ['equal', '2020-01-01', '2020-01-01', [fe('msp_to', 'cross_field', { ruleId: 'msp_order' })]],
    [
      'reversed',
      '2020-01-02',
      '2020-01-01',
      [fe('msp_to', 'cross_field', { ruleId: 'msp_order' })],
    ],
  ];
  for (const [name, from, to, errors] of mspCases) {
    const values = c1({ msp: true, msp_from: from, msp_to: to });
    list.push(
      evalVector(
        `tc37-msp-${name}`,
        37,
        s1(),
        values,
        result({ valuesUsed: values, ...shown(['msp_from', 'msp_to']), fieldErrors: errors }),
      ),
    );
  }
  list.push(
    evalVector(
      'tc37-msp-hidden',
      37,
      s1(),
      c1({ msp: false, msp_from: '2020-01-02', msp_to: '2020-01-01' }),
      result(),
    ),
  );

  // TC-R1-09-39: required documents in configuration order.
  const home = c1({ sub_category: 'H', service_years: 10, service_months: 0, service_days: 0 });
  const scE = { category: 'SC', sub_category: 'E', service_years: 15, service_months: 0 };
  list.push(
    evalVector('tc39-c1', 39, s1(), C1, result()),
    evalVector(
      'tc39-ews',
      39,
      s1(),
      c1({ ews: true }),
      result({ valuesUsed: c1({ ews: true }), requiredDocuments: ['ews_cert'] }),
    ),
    evalVector('tc39-sc', 39, s1(), c1({ category: 'SC' }), scResult(scNoEws())),
    evalVector(
      'tc39-home-guard',
      39,
      s1(),
      home,
      result({
        valuesUsed: home,
        ...shown(SERVICE_IDS),
        // Owner rule O4 "normal band wins" (2026-12-09): born 2000-06-15 is inside the normal band
        // ur, so the home guard meets the age check and the service rules do not apply (it was
        // not_eligible: 23 - 10 < 18 in the band ex_hv).
        eligibility: eligibility('eligible', age('ur'), minPercent()),
        requiredDocuments: ['service_cert'],
      }),
    ),
    evalVector(
      'tc39-sc-ex-serviceman',
      39,
      s1(),
      c1({ ...scE, service_days: 0 }),
      result({
        valuesUsed: c1({ ...scE, service_days: 0 }, ['ews']),
        ...shown(SERVICE_IDS, ['ews']),
        eligibility: eligibility('eligible', age('ex_ye'), minPercent()),
        fee: FEE_F1,
        requiredDocuments: ['caste_cert', 'discharge_cert'],
      }),
    ),
  );
  return list;
}

function eligibilityVectors(): Vector[] {
  const list: Vector[] = [evalVector('tc41-c1', 41, s1(), C1, result())];

  const otSc = c1({ domicile_state: 'OT', category: 'SC' });
  list.push(
    evalVector(
      'tc42-ot-sc',
      42,
      s1(),
      otSc,
      scResult(c1({ domicile_state: 'OT', category: 'SC' }, ['ews']), {
        eligibility: eligibility(
          'not_eligible',
          age('scst'),
          domicileCategory('does_not_meet', 'SC'),
          minPercent(),
        ),
      }),
    ),
    evalVector(
      'tc43-35',
      43,
      s1(),
      c1({ class_x_percent: 35 }),
      result({
        valuesUsed: c1({ class_x_percent: 35 }),
        eligibility: eligibility('eligible', age('ur'), minPercent(35)),
      }),
    ),
    evalVector(
      'tc43-34.99',
      43,
      s1(),
      c1({ class_x_percent: 34.99 }),
      result({
        valuesUsed: c1({ class_x_percent: 34.99 }),
        eligibility: eligibility('not_eligible', age('ur'), minPercent(34.99, 'does_not_meet')),
      }),
    ),
    evalVector(
      'tc44-a-no-birth',
      44,
      s1(),
      c1({}, ['birth_date']),
      result({
        valuesUsed: c1({}, ['birth_date']),
        fieldErrors: [fe('birth_date', 'required')],
        eligibility: eligibility('unknown', age('ur', 'unknown', null), minPercent()),
      }),
    ),
    evalVector(
      'tc44-b-no-category',
      44,
      s1(),
      c1({}, ['category']),
      noCategoryResult(fe('category', 'required'), c1({}, ['category', 'ews'])),
    ),
    evalVector(
      'tc44-c-no-birth-low-percent',
      44,
      s1(),
      c1({ class_x_percent: 20 }, ['birth_date']),
      result({
        valuesUsed: c1({ class_x_percent: 20 }, ['birth_date']),
        fieldErrors: [fe('birth_date', 'required')],
        eligibility: eligibility(
          'not_eligible',
          age('ur', 'unknown', null),
          minPercent(20, 'does_not_meet'),
        ),
      }),
    ),
  );
  return list;
}

/** A vector of S1 (changed) where only the birth date and the age rule change. */
function birthVector(
  id: string,
  tc: number,
  config: JsonObject,
  birthDate: string,
  overall: string,
  ageRule: Rule,
): Vector {
  const values = c1({ birth_date: birthDate });
  return evalVector(
    id,
    tc,
    config,
    values,
    result({ valuesUsed: values, eligibility: eligibility(overall, ageRule, minPercent()) }),
  );
}

function ageVectors(): Vector[] {
  const list: Vector[] = [];

  // TC-R1-09-45: the 2 ends of the band are included.
  const band2030 = (): JsonObject => s1With(setBand('ur', { minYears: 20, maxYears: 30 }));
  const tc45: [string, string, string][] = [
    ['1994-01-01', 'eligible', 'meets'],
    ['2004-01-01', 'eligible', 'meets'],
    ['1993-12-31', 'not_eligible', 'does_not_meet'],
    ['2004-01-02', 'not_eligible', 'does_not_meet'],
  ];
  for (const [birth, overall, outcome] of tc45) {
    list.push(
      birthVector(
        `tc45-${birth}`,
        45,
        band2030(),
        birth,
        overall,
        ageWith('ur', outcome, birth, '1994-01-01', '2004-01-01'),
      ),
    );
  }

  // TC-R1-09-46: the limits of the legacy age table.
  for (const [key, , , after, before] of L_BANDS) {
    list.push(
      evalVector(
        `tc46-${key}`,
        46,
        lConfig(),
        { band_key: key, dob: '2000-01-01' },
        smallResult({
          valuesUsed: { band_key: key, dob: '2000-01-01' },
          visibleFields: ['band_key', 'dob'],
          requiredFields: ['band_key', 'dob'],
          eligibility: eligibility('eligible', ageWith(key, 'meets', '2000-01-01', after, before)),
        }),
      ),
    );
  }

  // TC-R1-09-47: the first band that is true.
  const exYe = c1({ sub_category: 'Y', service_years: 15, service_months: 0, service_days: 0 });
  const obc = c1({ category: 'OBC-A', gender: 'F' });
  const stT = c1({ category: 'ST', gender: 'T' });
  const dept = c1({ departmental: true });
  list.push(
    evalVector('tc47-a-ur-m', 47, s1(), C1, result()),
    evalVector(
      'tc47-b-ur-t',
      47,
      s1(),
      c1({ gender: 'T' }),
      result({
        valuesUsed: c1({ gender: 'T' }),
        eligibility: eligibility('eligible', age('ur_t'), minPercent()),
      }),
    ),
    evalVector(
      'tc47-c-obc-f',
      47,
      s1(),
      obc,
      result({
        valuesUsed: c1({ category: 'OBC-A', gender: 'F' }, ['ews']),
        ...shown([], ['ews']),
        eligibility: eligibility('eligible', age('obc'), minPercent()),
        requiredDocuments: ['caste_cert'],
      }),
    ),
    evalVector('tc47-d-sc-m', 47, s1(), c1({ category: 'SC' }), scResult(scNoEws())),
    evalVector(
      'tc47-e-st-t',
      47,
      s1(),
      stT,
      scResult(c1({ category: 'ST', gender: 'T' }, ['ews']), {
        eligibility: eligibility('eligible', age('scst_t'), minPercent()),
      }),
    ),
    evalVector(
      'tc47-f-ex-serviceman',
      47,
      s1(),
      exYe,
      result({
        valuesUsed: exYe,
        ...shown(SERVICE_IDS),
        eligibility: eligibility('eligible', age('ex_ye'), minPercent()),
        requiredDocuments: ['discharge_cert'],
      }),
    ),
    evalVector(
      'tc47-g-departmental',
      47,
      s1(),
      dept,
      result({ valuesUsed: dept, eligibility: eligibility('eligible', age('dept'), minPercent()) }),
    ),
    evalVector(
      'tc47-f-ur-first',
      47,
      urFirst(),
      exYe,
      result({
        valuesUsed: exYe,
        ...shown(SERVICE_IDS),
        requiredDocuments: ['discharge_cert'],
      }),
    ),
  );

  // TC-R1-09-48: no band for the candidate.
  list.push(
    evalVector(
      'tc48-no-band',
      48,
      tc48Config(),
      c1({ gender: 'T' }),
      result({
        valuesUsed: c1({ gender: 'T' }),
        eligibility: eligibility(
          'not_eligible',
          {
            ruleId: 'age',
            bandId: null,
            outcome: 'does_not_meet',
            reason: 'no_band',
            value: '2000-06-15',
            limits: null,
          },
          minPercent(),
        ),
      }),
    ),
  );

  // TC-R1-09-49: a reference date on 29 February.
  const tc49: [string, string, string][] = [
    ['1994-03-01', 'eligible', 'meets'],
    ['2006-02-28', 'eligible', 'meets'],
    ['1994-02-28', 'not_eligible', 'does_not_meet'],
    ['2006-03-01', 'not_eligible', 'does_not_meet'],
  ];
  for (const [birth, overall, outcome] of tc49) {
    list.push(
      birthVector(
        `tc49-18-30-${birth}`,
        49,
        s1With(setRef('2024-02-29')),
        birth,
        overall,
        ageWith('ur', outcome, birth, '1994-03-01', '2006-02-28'),
      ),
    );
  }
  const tc49b: [string, string, string][] = [
    ['1992-02-29', 'eligible', 'meets'],
    ['1992-02-28', 'not_eligible', 'does_not_meet'],
  ];
  for (const [birth, overall, outcome] of tc49b) {
    list.push(
      birthVector(
        `tc49-18-32-${birth}`,
        49,
        s1With(setRef('2024-02-29'), setBand('ur', { maxYears: 32 })),
        birth,
        overall,
        ageWith('ur', outcome, birth, '1992-02-29', '2006-02-28'),
      ),
    );
  }

  // TC-R1-09-50: a birth date on 29 February.
  list.push(
    birthVector(
      'tc50-a-2018-02-28',
      50,
      s1With(setRef('2018-02-28')),
      '2000-02-29',
      'not_eligible',
      ageWith('ur', 'does_not_meet', '2000-02-29', '1988-02-28', '2000-02-28'),
    ),
    birthVector(
      'tc50-b-2018-03-01',
      50,
      s1With(setRef('2018-03-01')),
      '2000-02-29',
      'eligible',
      ageWith('ur', 'meets', '2000-02-29', '1988-03-01', '2000-03-01'),
    ),
    evalVector(
      'tc50-c-2001-02-29',
      50,
      s1(),
      c1({ birth_date: '2001-02-29' }),
      result({
        valuesUsed: c1({}, ['birth_date']),
        fieldErrors: [fe('birth_date', 'invalid_date')],
        eligibility: eligibility('unknown', age('ur', 'unknown', null), minPercent()),
      }),
    ),
  );

  list.push(...serviceVectors());
  return list;
}

/** C1 with a sub-category, a birth date and the 3 service values. */
function serviceValues(
  sub: string,
  birth: string,
  years: number,
  months: number,
  days: number,
): JsonObject {
  return c1({
    sub_category: sub,
    birth_date: birth,
    service_years: years,
    service_months: months,
    service_days: days,
  });
}

function serviceVectors(): Vector[] {
  const list: Vector[] = [];

  // TC-R1-09-51: band cv with the service length and the age after service.
  const tc51: [string, [number, number, number], string, string, Rule, Rule][] = [
    [
      'a',
      [5, 0, 0],
      '2000-06-01',
      'eligible',
      minService(5, 'meets'),
      afterService('meets', '2000-06-01', 5, '2001-01-01'),
    ],
    [
      'b',
      [5, 0, 0],
      '2001-01-01',
      'eligible',
      minService(5, 'meets'),
      afterService('meets', '2001-01-01', 5, '2001-01-01'),
    ],
    [
      'c',
      [5, 0, 0],
      '2001-01-02',
      'not_eligible',
      minService(5, 'meets'),
      afterService('does_not_meet', '2001-01-02', 5, '2001-01-01'),
    ],
    [
      'd',
      [3, 6, 15],
      '2002-06-16',
      'eligible',
      minService(3, 'meets'),
      afterService('meets', '2002-06-16', 3, '2003-01-01'),
    ],
    [
      'e',
      [3, 6, 15],
      '2002-06-17',
      // O4: was not_eligible with the exact service start 2020-06-16.
      'eligible',
      minService(3, 'meets'),
      afterService('meets', '2002-06-17', 3, '2003-01-01'),
    ],
    [
      'e2',
      [3, 6, 15],
      '2003-01-02',
      'not_eligible',
      minService(3, 'meets'),
      afterService('does_not_meet', '2003-01-02', 3, '2003-01-01'),
    ],
    [
      'f',
      [3, 0, 0],
      '2000-06-01',
      'eligible',
      minService(3, 'meets'),
      afterService('meets', '2000-06-01', 3, '2003-01-01'),
    ],
    [
      'g',
      [2, 11, 29],
      '2000-06-01',
      'not_eligible',
      minService(2, 'does_not_meet'),
      afterService('meets', '2000-06-01', 2, '2004-01-01'),
    ],
  ];
  for (const [name, [years, months, days], birth, overall, service, after] of tc51) {
    const values = serviceValues('C', birth, years, months, days);
    list.push(
      evalVector(
        `tc51-${name}`,
        51,
        s1With(withoutUr),
        values,
        result({
          valuesUsed: values,
          ...shown(SERVICE_IDS),
          eligibility: eligibility(
            overall,
            age('cv', 'meets', birth),
            service,
            after,
            minPercent(),
          ),
          requiredDocuments: ['service_cert'],
        }),
      ),
    );
  }

  // TC-R1-09-52: the service rules only for the bands that have them.
  const homeA = serviceValues('H', '1985-03-10', 10, 0, 0);
  const homeB = serviceValues('H', '1985-03-10', 0, 0, 0);
  const exC = serviceValues('Y', '1985-03-10', 15, 0, 0);
  const deptD = c1({ sub_category: 'N', departmental: true, birth_date: '1989-01-01' });
  list.push(
    evalVector(
      'tc52-a-home-guard',
      52,
      s1(),
      homeA,
      result({
        valuesUsed: homeA,
        ...shown(SERVICE_IDS),
        eligibility: eligibility(
          'eligible',
          age('ex_hv', 'meets', '1985-03-10'),
          minService(10, 'meets'),
          afterService('meets', '1985-03-10', 10, '1996-01-01'),
          minPercent(),
        ),
        requiredDocuments: ['service_cert'],
      }),
    ),
    evalVector(
      'tc52-b-no-service',
      52,
      s1(),
      homeB,
      result({
        valuesUsed: homeB,
        ...shown(SERVICE_IDS),
        eligibility: eligibility(
          'not_eligible',
          age('ex_hv', 'meets', '1985-03-10'),
          minService(0, 'does_not_meet'),
          afterService('meets', '1985-03-10', 0, '2006-01-01'),
          minPercent(),
        ),
        requiredDocuments: ['service_cert'],
      }),
    ),
    evalVector(
      'tc52-c-ex-serviceman',
      52,
      s1(),
      exC,
      result({
        valuesUsed: exC,
        ...shown(SERVICE_IDS),
        eligibility: eligibility('eligible', age('ex_ye', 'meets', '1985-03-10'), minPercent()),
        requiredDocuments: ['discharge_cert'],
      }),
    ),
    evalVector(
      'tc52-d-departmental',
      52,
      s1(),
      deptD,
      result({
        valuesUsed: deptD,
        eligibility: eligibility('eligible', age('dept', 'meets', '1989-01-01'), minPercent()),
      }),
    ),
    evalVector(
      'tc52-e-hidden-service',
      52,
      s1(),
      c1({ sub_category: 'N', service_years: 10 }),
      result(),
    ),
  );

  // TC-R1-09-53: the legacy limits of the service length.
  const full = serviceValues('H', '1985-03-10', 40, 11, 29);
  list.push(
    evalVector(
      'tc53-40-11-29',
      53,
      s1(),
      full,
      result({
        valuesUsed: full,
        ...shown(SERVICE_IDS),
        eligibility: eligibility(
          'not_eligible',
          age('ex_hv', 'meets', '1985-03-10'),
          minService(40, 'meets'),
          afterService('does_not_meet', '1985-03-10', 40, '1966-01-01'),
          minPercent(),
        ),
        requiredDocuments: ['service_cert'],
      }),
    ),
  );
  // O4 (owner decision 2026-12-08): only the years are read. A field error on the months or the
  // days stays, but the service rules use the 10 whole years.
  const tc53: [string, [number, number, number], string, ErrorObject][] = [
    ['41-0-0', [41, 0, 0], 'service_years', fe('service_years', 'above_max', { max: 40 })],
    ['10-12-0', [10, 12, 0], 'service_months', fe('service_months', 'above_max', { max: 11 })],
    ['10-0-30', [10, 0, 30], 'service_days', fe('service_days', 'above_max', { max: 29 })],
    ['10-minus-1-0', [10, -1, 0], 'service_months', fe('service_months', 'below_min', { min: 0 })],
  ];
  for (const [name, [years, months, days], bad, err] of tc53) {
    const values = serviceValues('H', '1985-03-10', years, months, days);
    const used = c1(
      {
        sub_category: 'H',
        birth_date: '1985-03-10',
        service_years: years,
        service_months: months,
        service_days: days,
      },
      [bad],
    );
    const yearsBad = bad === 'service_years';
    list.push(
      evalVector(
        `tc53-${name}`,
        53,
        s1(),
        values,
        result({
          valuesUsed: used,
          ...shown(SERVICE_IDS),
          fieldErrors: [err],
          eligibility: yearsBad
            ? eligibility(
                'unknown',
                age('ex_hv', 'meets', '1985-03-10'),
                MIN_SERVICE_UNKNOWN,
                AFTER_SERVICE_UNKNOWN,
                minPercent(),
              )
            : eligibility(
                'eligible',
                age('ex_hv', 'meets', '1985-03-10'),
                minService(10, 'meets'),
                afterService('meets', '1985-03-10', 10, '1996-01-01'),
                minPercent(),
              ),
          requiredDocuments: ['service_cert'],
        }),
      ),
    );
  }
  return list;
}

function feeVectors(): Vector[] {
  const exYe = c1({ sub_category: 'Y', service_years: 15, service_months: 0, service_days: 0 });
  const exYeResult = (fee: Record<string, unknown>): Result =>
    result({
      valuesUsed: exYe,
      ...shown(SERVICE_IDS),
      eligibility: eligibility('eligible', age('ex_ye'), minPercent()),
      fee,
      requiredDocuments: ['discharge_cert'],
    });
  return [
    evalVector('tc55-ur', 55, s1(), C1, result()),
    evalVector('tc55-sc', 55, s1(), c1({ category: 'SC' }), scResult(scNoEws())),
    evalVector(
      'tc55-obc-b',
      55,
      s1(),
      c1({ category: 'OBC-B' }),
      result({
        valuesUsed: c1({ category: 'OBC-B' }, ['ews']),
        ...shown([], ['ews']),
        eligibility: eligibility('eligible', age('obc'), minPercent()),
        requiredDocuments: ['caste_cert'],
      }),
    ),
    evalVector(
      'tc56-fx-first',
      56,
      s7Config(true),
      exYe,
      exYeResult({
        ok: true,
        rowId: 'FX',
        applicationFee: 0,
        processingCharge: 0,
        channels: [{ channel: 'online', charge: 0, total: 0 }],
      }),
    ),
    evalVector('tc56-fx-after-f2', 56, s7Config(false), exYe, exYeResult(R1.fee)),
    evalVector(
      'tc57-a-no-row',
      57,
      s1((c) => {
        const fee = objectOf(c, 'fee');
        fee.rows = listOf(fee, 'rows').filter((row) => row.id !== 'F1');
      }),
      c1({ category: 'SC' }),
      scResult(scNoEws(), { fee: { ok: false, code: 'no_fee_rule', params: {} } }),
    ),
    evalVector(
      'tc57-b-no-category',
      57,
      s1(),
      c1({}, ['category']),
      noCategoryResult(fe('category', 'required'), c1({}, ['category', 'ews'])),
    ),
  ];
}

function resultVectors(): Vector[] {
  return [
    evalVector('tc58-c1', 58, s1(), C1, result()),
    evalVector(
      'tc59-extra-keys',
      59,
      s1(),
      c1({ fee: 0, eligible: true, overall: 'eligible', bandId: 'ex_ye' }),
      result({
        fieldErrors: [
          fe('bandId', 'unknown_field'),
          fe('eligible', 'unknown_field'),
          fe('fee', 'unknown_field'),
          fe('overall', 'unknown_field'),
        ],
      }),
    ),
    evalVector(
      'tc59-birth-1990',
      59,
      s1(),
      c1({ birth_date: '1990-01-01' }),
      result({
        valuesUsed: c1({ birth_date: '1990-01-01' }),
        eligibility: eligibility(
          'not_eligible',
          age('ur', 'does_not_meet', '1990-01-01'),
          minPercent(),
        ),
      }),
    ),
    evalVector('tc60-s1-c1', 60, s1(), C1, result()),
    evalVector(
      'tc60-s4-c1',
      60,
      s4Config(),
      C1,
      noCategoryResult(fe('category', 'not_in_list'), c1({}, ['category', 'ews'])),
    ),
  ];
}

function textVectors(): Vector[] {
  const list: Vector[] = [];
  const both = { visibleFields: ['a', 'b'] };
  const controls: [string, string][] = [
    ['u0000', 'x\u0000y'],
    ['u001f', 'x\u001Fy'],
    ['u007f', 'x\u007Fy'],
  ];
  for (const [name, a] of controls) {
    list.push(
      evalVector(
        `tc69-a-${name}`,
        69,
        tc69Config(),
        { a },
        smallResult({ ...both, fieldErrors: [fe('a', 'format')] }),
      ),
    );
  }
  list.push(
    evalVector(
      'tc69-a-space',
      69,
      tc69Config(),
      { a: 'Line one' },
      smallResult({ ...both, valuesUsed: { a: 'Line one' } }),
    ),
    evalVector(
      'tc69-b-zwj-inside',
      69,
      tc69Config(),
      { b: 'র‍্যাব' },
      smallResult({ ...both, valuesUsed: { b: 'র‍্যাব' } }),
    ),
  );
  const edges: [string, string][] = [
    ['zwnj-start', '‌রহমান'],
    ['zwj-end', 'রহমান‍'],
  ];
  for (const [name, b] of edges) {
    list.push(
      evalVector(
        `tc69-b-${name}`,
        69,
        tc69Config(),
        { b },
        smallResult({ ...both, fieldErrors: [fe('b', 'format')] }),
      ),
    );
  }
  return list;
}

/**
 * TC-R1-09-70: `min_service` compares whole years. Owner decision O4 (2026-12-08, PR #36): the
 * months and the days of the service do not count, also when they are more than 1 year.
 */
function serviceLengthVectors(): Vector[] {
  const list: Vector[] = [];
  // Service values that are not normalised (months above 11, days above 29) and a negative
  // service value. The service fields permit them; band cv needs 1 year of service.
  const tc70Config = s1With(withoutUr, (config) => {
    Object.assign(fieldOf(config, 'service_years'), { min: -5 });
    Object.assign(fieldOf(config, 'service_months'), { min: -5, max: 20 });
    Object.assign(fieldOf(config, 'service_days'), { max: 500 });
    bandOf(config, 'cv').minService = { years: 1, months: 0, days: 0 };
  });
  const oneYear = { years: 1, months: 0, days: 0 };
  const tc70: [string, [number, number, number], string, string, string][] = [
    ['1-0-0', [1, 0, 0], 'meets', '2005-01-01', 'eligible'],
    ['1-11-29', [1, 11, 29], 'meets', '2005-01-01', 'eligible'],
    ['0-14-0', [0, 14, 0], 'does_not_meet', '2006-01-01', 'not_eligible'],
    ['0-0-400', [0, 0, 400], 'does_not_meet', '2006-01-01', 'not_eligible'],
    ['0-11-29', [0, 11, 29], 'does_not_meet', '2006-01-01', 'not_eligible'],
  ];
  for (const [name, [years, months, days], outcome, before, overall] of tc70) {
    const values = serviceValues('C', '2000-06-01', years, months, days);
    list.push(
      evalVector(
        `tc70-${name}`,
        70,
        tc70Config,
        values,
        result({
          valuesUsed: values,
          ...shown(SERVICE_IDS),
          eligibility: eligibility(
            overall,
            age('cv', 'meets', '2000-06-01'),
            { ruleId: 'min_service', outcome, value: { years }, limits: oneYear },
            afterService('meets', '2000-06-01', years, before),
            minPercent(),
          ),
          requiredDocuments: ['service_cert'],
        }),
      ),
    );
  }
  const negative = serviceValues('C', '2000-06-01', -1, 0, 0);
  list.push(
    evalVector(
      'tc70-minus-1-0-0',
      70,
      tc70Config,
      negative,
      result({
        valuesUsed: negative,
        ...shown(SERVICE_IDS),
        eligibility: eligibility(
          'unknown',
          age('cv', 'meets', '2000-06-01'),
          {
            ruleId: 'min_service',
            outcome: 'unknown',
            value: { years: -1 },
            limits: oneYear,
          },
          AFTER_SERVICE_UNKNOWN,
          minPercent(),
        ),
        requiredDocuments: ['service_cert'],
      }),
    ),
  );
  return list;
}

/** C1 with the category SC, without `ews` (hidden). */
function scNoEws(): JsonObject {
  return c1({ category: 'SC' }, ['ews']);
}

/** All vectors, in the order of the test cases. */
export const VECTORS: Vector[] = [
  ...schemaVectors(),
  ...formVectors(),
  ...eligibilityVectors(),
  ...ageVectors(),
  ...feeVectors(),
  ...resultVectors(),
  ...textVectors(),
  ...serviceLengthVectors(),
];
