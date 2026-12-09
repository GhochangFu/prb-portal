import { describe, expect, it, vi } from 'vitest';
import { ErrorList, childPath, echo } from '../src/errors.js';
import { FORMAT_NAMES, parseRuleConfig } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  S1_FIELD_IDS,
  S1_TEXT,
  bandOf,
  chainOfNot,
  fieldOf,
  listOf,
  localText,
  objectOf,
  optionOf,
  rowOf,
  s1,
  smallConfig,
  textFields,
} from './support/fixtures.js';
import { fewGettersInput, fewHolesInput, gettersInput, holesInput } from './support/hostile.js';
import { mulberry32, randomJson } from './support/random.js';

/** Calls `parseRuleConfig` and gives the errors. The test fails when the result is ok. */
function errorsOf(input: unknown): unknown[] {
  const result = parseRuleConfig(input);
  if (result.ok) {
    return [];
  }
  return result.errors;
}

function isOk(input: unknown): boolean {
  return parseRuleConfig(input).ok;
}

function error(path: string, code: string, params: Record<string, unknown> = {}): unknown {
  return { path, code, params };
}

/** The expected errors in the order of the engine: by path, then by code, with `<`. */
function sorted(list: unknown[]): unknown[] {
  return [...list].sort((a, b) => {
    const left = a as { path: string; code: string };
    const right = b as { path: string; code: string };
    if (left.path !== right.path) {
      return left.path < right.path ? -1 : 1;
    }
    return left.code < right.code ? -1 : left.code > right.code ? 1 : 0;
  });
}

function loose(value: JsonObject): Record<string, unknown> {
  return value;
}

describe('TC-R1-09-01 accepts S1', () => {
  const result = parseRuleConfig(JSON.parse(S1_TEXT));

  it('gives ok with the 24 fields in order', () => {
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.config.form.fields.map((f) => f.id)).toEqual(S1_FIELD_IDS);
    expect(result.config.form.fields).toHaveLength(24);
    expect(result.config.version).toBe('S1-v1');
  });

  it('gives a frozen copy with a private mark', () => {
    if (!result.ok) {
      expect.fail('S1 is not accepted');
    }
    expect(Object.isFrozen(result.config)).toBe(true);
    expect(Object.isFrozen(result.config.form.fields[0])).toBe(true);
    const marks = Object.getOwnPropertySymbols(result.config);
    expect(marks).toHaveLength(1);
    const descriptor = Object.getOwnPropertyDescriptor(result.config, marks[0] as symbol);
    expect(descriptor?.enumerable).toBe(false);
  });

  it('gives a copy, not the input', () => {
    const input = s1();
    const copy = parseRuleConfig(input);
    if (!copy.ok) {
      expect.fail('S1 is not accepted');
    }
    expect(copy.config).not.toBe(input);
    expect(Object.isFrozen(input)).toBe(false);
  });
});

describe('TC-R1-09-09 needs each label in English and Bengali', () => {
  const cases: [string, (c: JsonObject) => void, string][] = [
    [
      'a: no bn',
      (c) => {
        fieldOf(c, 'religion').label = { en: 'Religion' };
      },
      'form.fields[14].label.bn',
    ],
    [
      'b: empty bn',
      (c) => {
        fieldOf(c, 'religion').label = { en: 'Religion', bn: '' };
      },
      'form.fields[14].label.bn',
    ],
    [
      'c: blank bn',
      (c) => {
        fieldOf(c, 'religion').label = { en: 'Religion', bn: '   ' };
      },
      'form.fields[14].label.bn',
    ],
    [
      'd: help with en only',
      (c) => {
        fieldOf(c, 'mobile').help = { en: 'Ten digits.' };
      },
      'form.fields[23].help.bn',
    ],
    [
      'e: option with no bn',
      (c) => {
        const first = listOf(fieldOf(c, 'religion'), 'options')[0] as JsonObject;
        first.label = { en: 'Hinduism' };
      },
      'form.fields[14].options[0].label.bn',
    ],
    [
      'f: section title with bn only',
      (c) => {
        const section = listOf(objectOf(c, 'form'), 'sections')[2] as JsonObject;
        section.title = { bn: 'অন্যান্য তথ্য' };
      },
      'form.sections[2].title.en',
    ],
  ];

  it.each(cases)('%s', (_name, change, path) => {
    expect(errorsOf(s1(change))).toEqual([error(path, 'missing_label')]);
  });

  it('g: accepts a label with both texts and keeps the Bengali text', () => {
    const result = parseRuleConfig(
      s1((c) => {
        fieldOf(c, 'religion').label = { en: 'Religion', bn: 'ধর্ম' };
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config.form.fields[14]?.label.bn).toBe('ধর্ম');
    }
  });

  it('gives missing_label for a label that is not a text', () => {
    const config = s1((c) => {
      fieldOf(c, 'religion').label = { en: 5, bn: 'ধর্ম' };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[14].label.en', 'missing_label')]);
  });

  it('gives unknown_key for a third language', () => {
    const config = s1((c) => {
      fieldOf(c, 'religion').label = { en: 'Religion', bn: 'ধর্ম', hi: 'x' };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[14].label.hi', 'unknown_key')]);
  });
});

describe('TC-R1-09-10 (list sizes) pick-lists', () => {
  function withOptions(count: number): JsonObject {
    return s1((c) => {
      fieldOf(c, 'religion').options = Array.from({ length: count }, (_, i) =>
        optionOf(`C${String(i)}`, 'Option', 'বিকল্প'),
      );
    });
  }

  it('b: refuses an empty option list', () => {
    expect(errorsOf(withOptions(0))).toEqual([error('form.fields[14].options', 'invalid_value')]);
  });

  it('c: accepts 1,000 options', () => {
    expect(isOk(withOptions(1000))).toBe(true);
  });

  it('d: refuses 1,001 options', () => {
    expect(errorsOf(withOptions(1001))).toEqual([
      error('form.fields[14].options', 'too_large', { max: 1000 }),
    ]);
  });

  it('refuses an option code that does not match the pattern', () => {
    const config = s1((c) => {
      const first = listOf(fieldOf(c, 'religion'), 'options')[0] as JsonObject;
      first.code = '-bad';
    });
    expect(errorsOf(config)).toEqual([error('form.fields[14].options[0].code', 'invalid_value')]);
  });
});

describe('TC-R1-09-12 accepts only ISO reference dates', () => {
  it.each([
    ['2023-02-29'],
    ['2024-02-30'],
    ['2024-13-01'],
    ['2024-1-1'],
    ['2024-01-01T00:00:00Z'],
    [''],
    [20240101],
    ['0000-01-01'],
    ['1899-12-31'],
    ['2201-01-01'],
  ])('refuses %j', (value) => {
    const config = s1((c) => {
      objectOf(c, 'age').referenceDate = value;
    });
    expect(errorsOf(config)).toEqual([error('age.referenceDate', 'invalid_date')]);
  });

  it.each([['2024-02-29'], ['1900-01-01'], ['2200-12-31']])('accepts %s', (value) => {
    const config = s1((c) => {
      objectOf(c, 'age').referenceDate = value;
    });
    expect(isOk(config)).toBe(true);
  });

  it('gives invalid_value for a missing reference date', () => {
    const config = s1((c) => {
      delete objectOf(c, 'age').referenceDate;
    });
    expect(errorsOf(config)).toEqual([error('age.referenceDate', 'invalid_value')]);
  });
});

describe('TC-R1-09-13 checks the years of an age band', () => {
  function withBand(change: JsonObject): JsonObject {
    return s1((c) => {
      Object.assign(bandOf(c, 'ur'), change);
    });
  }

  it.each([
    [20, 30],
    [25, 25],
    [0, 100],
  ])('accepts %i to %i', (minYears, maxYears) => {
    expect(isOk(withBand({ minYears, maxYears }))).toBe(true);
  });

  it.each([
    [31, 30],
    [-1, 30],
    [20.5, 30],
  ])('refuses %f to %i at minYears', (minYears, maxYears) => {
    expect(errorsOf(withBand({ minYears, maxYears }))).toEqual([
      error('age.bands[5].minYears', 'invalid_value'),
    ]);
  });

  it('refuses 20 to 101 at maxYears', () => {
    expect(errorsOf(withBand({ minYears: 20, maxYears: 101 }))).toEqual([
      error('age.bands[5].maxYears', 'invalid_value'),
    ]);
  });

  it('refuses 12 months of service', () => {
    const band = withBand({
      minService: { years: 3, months: 12, days: 0 },
      serviceFields: { years: 'service_years', months: 'service_months', days: 'service_days' },
    });
    expect(errorsOf(band)).toEqual([error('age.bands[5].minService.months', 'invalid_value')]);
  });

  // Owner decision O4 (2026-12-08, PR #36): the service limit is whole years; the engine does not
  // read the months and the days of the service, so a limit with months or days is refused.
  it.each([
    ['months', { years: 3, months: 6, days: 0 }],
    ['days', { years: 3, months: 0, days: 1 }],
  ])('refuses a service limit with %s (whole years only)', (key, minService) => {
    const band = withBand({
      minService,
      serviceFields: { years: 'service_years', months: 'service_months', days: 'service_days' },
    });
    expect(errorsOf(band)).toEqual([error(`age.bands[5].minService.${key}`, 'invalid_value')]);
  });

  it('needs serviceFields when the band has minService', () => {
    const band = withBand({ minService: { years: 3, months: 0, days: 0 } });
    expect(errorsOf(band)).toEqual([error('age.bands[5].serviceFields', 'invalid_value')]);
  });

  it('needs all 3 keys of minService', () => {
    const band = withBand({
      minService: { years: 3, months: 0 },
      serviceFields: { years: 'service_years', months: 'service_months', days: 'service_days' },
    });
    expect(errorsOf(band)).toEqual([error('age.bands[5].minService.days', 'invalid_value')]);
  });

  it('refuses an empty list of bands and too many bands', () => {
    const none = s1((c) => {
      objectOf(c, 'age').bands = [];
    });
    expect(errorsOf(none)).toEqual([error('age.bands', 'invalid_value')]);
    const many = s1((c) => {
      objectOf(c, 'age').bands = Array.from({ length: 201 }, (_, i) => ({
        id: `b${String(i)}`,
        minYears: 18,
        maxYears: 30,
      }));
    });
    expect(errorsOf(many)).toEqual([error('age.bands', 'too_large', { max: 200 })]);
  });

  it('accepts a configuration without age', () => {
    expect(
      isOk(
        s1((c) => {
          delete c.age;
        }),
      ),
    ).toBe(true);
  });
});

describe('TC-R1-09-14 accepts only integer paise', () => {
  function withFee(value: unknown): JsonObject {
    return s1((c) => {
      loose(rowOf(c, 'F2')).applicationFee = value;
    });
  }

  it.each([[0], [100000000]])('accepts %i', (value) => {
    expect(isOk(withFee(value))).toBe(true);
  });

  it.each([[100000001], [1500.5], [-1], ['12000'], [null]])('refuses %j', (value) => {
    expect(errorsOf(withFee(value))).toEqual([
      error('fee.rows[1].applicationFee', 'invalid_value'),
    ]);
  });

  it('refuses an empty list of rows', () => {
    const config = s1((c) => {
      objectOf(c, 'fee').rows = [];
    });
    expect(errorsOf(config)).toEqual([error('fee.rows', 'invalid_value')]);
  });

  it('refuses empty channels', () => {
    const config = s1((c) => {
      rowOf(c, 'F2').channels = {};
    });
    expect(errorsOf(config)).toEqual([error('fee.rows[1].channels', 'invalid_value')]);
  });

  it('refuses a charge that is not an integer, a bad channel key and a reserved key', () => {
    const config = s1((c) => {
      rowOf(c, 'F2').channels = { online: 0.5, Bad: 1, constructor: 2 };
    });
    expect(errorsOf(config)).toEqual([
      error('fee.rows[1].channels.Bad', 'invalid_value'),
      error('fee.rows[1].channels.constructor', 'reserved_id', { id: 'constructor' }),
      error('fee.rows[1].channels.online', 'invalid_value'),
    ]);
  });

  it('refuses more than 20 channels and too many rows', () => {
    const many = s1((c) => {
      rowOf(c, 'F2').channels = Object.fromEntries(
        Array.from({ length: 21 }, (_, i) => [`ch${String(i)}`, 0]),
      );
    });
    expect(errorsOf(many)).toEqual([error('fee.rows[1].channels', 'too_large', { max: 20 })]);
    const rows = s1((c) => {
      objectOf(c, 'fee').rows = Array.from({ length: 201 }, (_, i) => ({
        id: `F${String(i)}`,
        applicationFee: 0,
        processingCharge: 0,
        channels: { online: 0 },
      }));
    });
    expect(errorsOf(rows)).toEqual([error('fee.rows', 'too_large', { max: 200 })]);
  });
});

describe('TC-R1-09-15 has no pattern text from the configuration', () => {
  it('a: refuses a pattern key', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').pattern = '^(a+)+$';
    });
    expect(errorsOf(config)).toEqual([error('form.fields[0].pattern', 'unknown_key')]);
  });

  it('b: refuses regex text as a format', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').format = 'regex:^(a+)+$';
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[0].format', 'unknown_part', { value: 'regex:^(a+)+$' }),
    ]);
  });

  it('c: refuses an unknown format name', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').format = 'pan_card';
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[0].format', 'unknown_part', { value: 'pan_card' }),
    ]);
  });

  it('gives no value in params for a long format text', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').format = 'x'.repeat(65);
    });
    expect(errorsOf(config)).toEqual([error('form.fields[0].format', 'unknown_part')]);
  });

  it('gives invalid_value for a format that is not a text', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').format = 5;
    });
    expect(errorsOf(config)).toEqual([error('form.fields[0].format', 'invalid_value')]);
  });

  it.each(FORMAT_NAMES.map((name) => [name]))('d: accepts the format %s', (name) => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').format = name;
    });
    expect(isOk(config)).toBe(true);
  });
});

describe('TC-R1-09-16 refuses a deep condition without a stack overflow', () => {
  function withDepth(depth: number): JsonObject {
    return s1((c) => {
      fieldOf(c, 'husband_name').showIf = chainOfNot(depth, {
        op: 'eq',
        field: 'gender',
        value: 'F',
      });
    });
  }

  it('accepts depth 16', () => {
    expect(isOk(withDepth(16))).toBe(true);
  });

  it.each([[17], [100_000]])('refuses depth %i', (depth) => {
    const config = withDepth(depth);
    const errors = errorsOf(config);
    expect(errors).toEqual([error('form.fields[5].showIf', 'too_deep', { max: 16 })]);
  });

  it('drops the other errors of a deep condition', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = chainOfNot(17, { op: 'zzz', extra: 1 });
    });
    expect(errorsOf(config)).toEqual([error('form.fields[5].showIf', 'too_deep', { max: 16 })]);
  });
});

describe('TC-R1-09-17 refuses a very large configuration', () => {
  it('a: accepts 500 fields', () => {
    expect(isOk(smallConfig(textFields(500)))).toBe(true);
  });

  it('b: refuses 501 fields', () => {
    expect(errorsOf(smallConfig(textFields(501)))).toEqual([
      error('form.fields', 'too_large', { max: 500 }),
    ]);
  });

  it('c: refuses a condition of more than 20,000 nodes', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = {
        op: 'any',
        of: Array.from({ length: 20_001 }, () => ({ op: 'eq', field: 'gender', value: 'F' })),
      };
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[5].showIf', 'too_large', { max: 20_000 }),
    ]);
  });

  it('c: refuses a condition list that is too long to copy', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = {
        op: 'any',
        of: Array.from({ length: 30_000 }, () => ({ op: 'eq', field: 'gender', value: 'F' })),
      };
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[5].showIf', 'too_large', { max: 20_000 }),
    ]);
  });

  it('c: counts the nodes of all conditions together', () => {
    const half = (): JsonObject => ({
      op: 'any',
      of: Array.from({ length: 6_000 }, () => ({ op: 'eq', field: 'gender', value: 'F' })),
    });
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = half();
      fieldOf(c, 'ews').showIf = half();
      fieldOf(c, 'service_years').showIf = half();
      fieldOf(c, 'service_months').showIf = half();
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[12].showIf', 'too_large', { max: 20_000 }),
    ]);
  });

  it('c: gives ok false when 20,001 fields share one array of 20,001 numbers', () => {
    const inner = Array<number>(20_001).fill(0);
    const config = { form: { fields: Array<number[]>(20_001).fill(inner) } };
    expect(parseRuleConfig(config).ok).toBe(false);
  });

  it('d: accepts a Bengali label of 200 code points', () => {
    const config = s1((c) => {
      fieldOf(c, 'religion').label = { en: 'Religion', bn: 'অ'.repeat(200) };
    });
    expect(isOk(config)).toBe(true);
  });

  it('d: counts a code point outside the BMP as 1', () => {
    const config = s1((c) => {
      fieldOf(c, 'religion').label = { en: 'Religion', bn: '𑄃'.repeat(200) };
    });
    expect(isOk(config)).toBe(true);
  });

  it('e: refuses a label of 201 code points', () => {
    const config = s1((c) => {
      fieldOf(c, 'religion').label = { en: 'Religion', bn: 'অ'.repeat(201) };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[14].label.bn', 'too_long', { max: 200 })]);
  });

  it('refuses a help text of 2,001 code points', () => {
    const config = s1((c) => {
      fieldOf(c, 'mobile').help = { en: 'x'.repeat(2001), bn: 'অ' };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[23].help.en', 'too_long', { max: 2000 })]);
  });

  it('f: refuses a maxLength of 2,001', () => {
    const config = s1((c) => {
      fieldOf(c, 'full_name').maxLength = 2001;
    });
    expect(errorsOf(config)).toEqual([error('form.fields[0].maxLength', 'invalid_value')]);
  });

  it('refuses more than 50 sections, 200 rules and 200 documents', () => {
    const config = s1((c) => {
      objectOf(c, 'form').sections = Array.from({ length: 51 }, (_, i) => ({
        id: `s${String(i)}`,
        title: localText('Section', 'বিভাগ'),
      }));
      objectOf(c, 'form').crossFieldRules = Array.from({ length: 201 }, (_, i) => ({
        id: `r${String(i)}`,
        left: 'hs_year',
        op: 'gt',
        right: 'class_x_year',
      }));
      objectOf(c, 'eligibility').rules = Array.from({ length: 201 }, (_, i) => ({
        id: `e${String(i)}`,
        kind: 'condition',
        check: { op: 'gte', field: 'class_x_percent', value: 1 },
      }));
      c.documents = Array.from({ length: 201 }, (_, i) => ({
        id: `d${String(i)}`,
        label: localText('Document', 'নথি'),
      }));
    });
    expect(errorsOf(config)).toEqual([
      error('documents', 'too_large', { max: 200 }),
      error('eligibility.rules', 'too_large', { max: 200 }),
      error('form.crossFieldRules', 'too_large', { max: 200 }),
      error('form.sections', 'too_large', { max: 50 }),
    ]);
  });

  it('refuses a list that is too long to copy', () => {
    const config = s1((c) => {
      c.documents = Array.from({ length: 20_002 }, () => null);
    });
    expect(errorsOf(config)).toEqual([error('documents', 'too_large', { max: 200 })]);
  });

  it('refuses an object with more than 2,000 keys', () => {
    const config = s1((c) => {
      rowOf(c, 'F2').channels = Object.fromEntries(
        Array.from({ length: 2001 }, (_, i) => [`ch${String(i)}`, 0]),
      );
    });
    expect(errorsOf(config)).toEqual([error('fee.rows[1].channels', 'invalid_value')]);
  });
});

describe('TC-R1-09-18 has no prototype pollution', () => {
  const before = Object.getOwnPropertyNames(Object.prototype);

  function expectPrototypeClean(): void {
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
  }

  function withProtoKey(target: JsonObject): void {
    Object.defineProperty(target, '__proto__', {
      value: { polluted: 'yes' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  it('a: gives unknown_key for __proto__ at the root, in a field and in a label', () => {
    const config = s1((c) => {
      withProtoKey(c);
      const first = fieldOf(c, 'full_name');
      withProtoKey(first);
      withProtoKey(objectOf(first, 'label'));
    });
    const paths = errorsOf(config).map((e) => (e as { path: string }).path);
    expect(paths).toEqual([
      '__proto__',
      'form.fields[0].__proto__',
      'form.fields[0].label.__proto__',
    ]);
    for (const e of errorsOf(config)) {
      expect(e).toMatchObject({ code: 'unknown_key', params: {} });
    }
    expectPrototypeClean();
  });

  it('a: reads the same from a JSON text', () => {
    const plain = S1_TEXT;
    expect(plain.startsWith('{')).toBe(true);
    const text = `{"__proto__":{"polluted":"yes"},${plain.slice(1)}`;
    expect(errorsOf(JSON.parse(text))).toEqual([error('__proto__', 'unknown_key')]);
    expectPrototypeClean();
  });

  it('b: gives unknown_key for constructor at the root', () => {
    const config = s1((c) => {
      Object.defineProperty(c, 'constructor', {
        value: { prototype: { polluted: 'yes' } },
        enumerable: true,
        writable: true,
        configurable: true,
      });
    });
    expect(errorsOf(config)).toEqual([error('constructor', 'unknown_key')]);
    expectPrototypeClean();
  });

  function withNewField(id: string): JsonObject {
    return s1((c) => {
      listOf(objectOf(c, 'form'), 'fields').push({
        id,
        section: 'contact',
        type: 'yes_no',
        label: localText('Extra', 'অতিরিক্ত'),
        required: false,
      });
    });
  }

  it('c: gives reserved_id for the field id constructor', () => {
    expect(errorsOf(withNewField('constructor'))).toEqual([
      error('form.fields[24].id', 'reserved_id', { id: 'constructor' }),
    ]);
  });

  it('c: gives invalid_value for the field id __proto__', () => {
    expect(errorsOf(withNewField('__proto__'))).toEqual([
      error('form.fields[24].id', 'invalid_value'),
    ]);
  });

  it('c: gives reserved_id for the rule ids of the engine', () => {
    const config = s1((c) => {
      listOf(objectOf(c, 'eligibility'), 'rules').push({
        id: 'min_service',
        kind: 'condition',
        check: { op: 'gte', field: 'class_x_percent', value: 1 },
      });
    });
    expect(errorsOf(config)).toEqual([
      error('eligibility.rules[2].id', 'reserved_id', { id: 'min_service' }),
    ]);
  });
});

describe('TC-R1-09-19 and TC-R1-09-17 bound the errors of holes and getters', () => {
  it.each([
    ['holes', holesInput],
    ['getters', gettersInput],
    ['holes (under the copy budget)', fewHolesInput],
    ['getters (under the copy budget)', fewGettersInput],
  ])('TC-R1-09-19 gives 1 error for many %s', (_name, make) => {
    expect(errorsOf(make())).toEqual([error('', 'invalid_value')]);
  });
});

describe('TC-R1-09-19 accepts only data', () => {
  const showIf = vi.fn();
  const getter = vi.fn(() => {
    throw new Error('getter called');
  });

  class Field {
    id = 'full_name';
  }

  const cases: [string, () => unknown, string][] = [
    [
      'a function as showIf',
      () => s1((c) => void (loose(fieldOf(c, 'husband_name')).showIf = showIf)),
      'form.fields[5].showIf',
    ],
    [
      'undefined as a label',
      () => s1((c) => void (loose(fieldOf(c, 'religion')).label = undefined)),
      'form.fields[14].label',
    ],
    [
      'NaN as a fee',
      () => s1((c) => void (loose(rowOf(c, 'F2')).applicationFee = Number.NaN)),
      'fee.rows[1].applicationFee',
    ],
    [
      'Infinity as a fee',
      () => s1((c) => void (loose(rowOf(c, 'F2')).applicationFee = Infinity)),
      'fee.rows[1].applicationFee',
    ],
    [
      'a Date as the reference date',
      () => s1((c) => void (loose(objectOf(c, 'age')).referenceDate = new Date(0))),
      'age.referenceDate',
    ],
    [
      'a BigInt as a charge',
      () => s1((c) => void (loose(rowOf(c, 'F2')).processingCharge = 10n)),
      'fee.rows[1].processingCharge',
    ],
    [
      'a class instance as a field',
      () => s1((c) => void (listOf(objectOf(c, 'form'), 'fields')[0] = new Field() as never)),
      'form.fields[0]',
    ],
    ['a text as form', () => s1((c) => void (c.form = 'x')), 'form'],
    ['null as the input', () => null, ''],
    [
      'a symbol as a value',
      () => s1((c) => void (loose(fieldOf(c, 'religion')).required = Symbol('x'))),
      'form.fields[14].required',
    ],
    [
      'a hole in a list',
      () =>
        s1((c) => {
          const rows: unknown[] = [];
          rows[1] = rowOf(c, 'F1');
          objectOf(c, 'fee').rows = rows as never;
        }),
      'fee.rows[0]',
    ],
    ['an array as the input', () => [], ''],
    [
      'an object with a getter that throws',
      () =>
        s1((c) => {
          Object.defineProperty(c, 'fee', { get: getter, enumerable: true, configurable: true });
        }),
      'fee',
    ],
  ];

  it.each(cases)('%s', (_name, build, path) => {
    const result = parseRuleConfig(build());
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ path, params: {} });
    expect(['invalid_value', 'invalid_date']).toContain(result.errors[0]?.code);
    expect(showIf).toHaveBeenCalledTimes(0);
    expect(getter).toHaveBeenCalledTimes(0);
  });

  it('(catch) returns an error when the input throws', () => {
    const trap = (): never => {
      throw new Error('trap');
    };
    const proxy = new Proxy({}, { getPrototypeOf: trap, ownKeys: trap, get: trap });
    expect(parseRuleConfig(proxy)).toEqual({
      ok: false,
      errors: [{ path: '', code: 'invalid_value', params: {} }],
    });
  });
});

describe('TC-R1-09-21 accepts only schemaVersion 1', () => {
  it.each([[2], [undefined], ['1']])('refuses %j', (value) => {
    const config = s1();
    if (value === undefined) {
      delete config.schemaVersion;
    } else {
      config.schemaVersion = value;
    }
    expect(errorsOf(config)).toEqual([error('schemaVersion', 'invalid_value')]);
  });
});

describe('TC-R1-09-22 never throws on random input', () => {
  const keys = [...S1_FIELD_IDS, 'op', 'of', 'when', '__proto__', 'ধর্ম', 'বাংলা'];

  function run(): unknown[] {
    const next = mulberry32(20261208);
    const results: unknown[] = [];
    for (let count = 0; count < 1000; count += 1) {
      results.push(parseRuleConfig(randomJson(next, 50, keys)));
    }
    return results;
  }

  it('gives a config or a list of errors with the exact keys', () => {
    for (const result of run() as ReturnType<typeof parseRuleConfig>[]) {
      if (result.ok) {
        expect(result.config).toBeDefined();
      } else {
        expect(result.errors.length).toBeGreaterThanOrEqual(1);
        for (const e of result.errors) {
          expect(Object.keys(e)).toEqual(['path', 'code', 'params']);
        }
      }
    }
  });

  it('gives the same results for the same seed', () => {
    expect(run()).toEqual(run());
  });
});

describe('TC-R1-09-01 (structure) other nodes of the configuration', () => {
  it('refuses an unknown key of a node and an unknown part', () => {
    const config = s1((c) => {
      c.extra = 1;
      objectOf(c, 'form').extra = 1;
      fieldOf(c, 'gender').type = 'radio';
      fieldOf(c, 'gender').extra = 2;
    });
    expect(errorsOf(config)).toEqual([
      error('extra', 'unknown_key'),
      error('form.extra', 'unknown_key'),
      error('form.fields[3].type', 'unknown_part', { value: 'radio' }),
    ]);
  });

  it('gives 1 error at the node for a key longer than 64 units', () => {
    const config = s1((c) => {
      objectOf(c, 'form')['k'.repeat(65)] = 1;
      objectOf(c, 'form')['j'.repeat(65)] = 1;
    });
    expect(errorsOf(config)).toEqual([error('form', 'unknown_key')]);
  });

  it('checks the keys of each field type', () => {
    const config = s1((c) => {
      fieldOf(c, 'birth_date').maxLength = 5;
      fieldOf(c, 'full_name').min = 1;
      fieldOf(c, 'class_x_year').format = 'email';
      fieldOf(c, 'gender').decimals = 0;
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[0].min', 'unknown_key'),
      error('form.fields[17].format', 'unknown_key'),
      error('form.fields[2].maxLength', 'unknown_key'),
      error('form.fields[3].decimals', 'unknown_key'),
    ]);
  });

  it('checks a number field', () => {
    const config = s1((c) => {
      Object.assign(fieldOf(c, 'class_x_year'), { min: 5, max: 1 });
      Object.assign(fieldOf(c, 'hs_year'), { min: -2e12, decimals: 5 });
      delete fieldOf(c, 'class_x_percent').max;
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[17].min', 'invalid_value'),
      error('form.fields[18].decimals', 'invalid_value'),
      error('form.fields[18].min', 'invalid_value'),
      error('form.fields[19].max', 'invalid_value'),
    ]);
  });

  it('checks the cross-field rules', () => {
    const config = s1((c) => {
      const rules = listOf(objectOf(c, 'form'), 'crossFieldRules');
      Object.assign(rules[0] as JsonObject, { op: 'like', offset: 1.5 });
      Object.assign(rules[1] as JsonObject, { left: 'Bad', right: 3 });
      rules.push({ id: 'x', left: 'a', op: 5, right: 'b' }, 7 as never);
    });
    expect(errorsOf(config)).toEqual([
      error('form.crossFieldRules[0].op', 'unknown_part', { value: 'like' }),
      error('form.crossFieldRules[1].left', 'invalid_value'),
      error('form.crossFieldRules[1].right', 'invalid_value'),
      error('form.crossFieldRules[2].op', 'invalid_value'),
      error('form.crossFieldRules[3]', 'invalid_value'),
    ]);
  });

  it('checks the offset of a cross-field rule', () => {
    const config = s1((c) => {
      const rules = listOf(objectOf(c, 'form'), 'crossFieldRules');
      Object.assign(rules[0] as JsonObject, { offset: 1001 });
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[0].offset', 'invalid_value')]);
  });

  it('checks the eligibility rules', () => {
    const config = s1((c) => {
      const rules = listOf(objectOf(c, 'eligibility'), 'rules');
      Object.assign(rules[0] as JsonObject, { kind: 'script' });
      Object.assign(rules[1] as JsonObject, { check: { op: 'is_set', field: 'hs_year' } });
      rules.push(
        { id: 'a', kind: 'condition', check: { op: 'not', of: { op: 'is_true', field: 'ews' } } },
        { id: 'b', kind: 'condition' },
        { id: 'c', kind: 7, check: { op: 'in', field: 'category', values: [] } },
      );
    });
    expect(errorsOf(config)).toEqual([
      error('eligibility.rules[0].kind', 'unknown_part', { value: 'script' }),
      error('eligibility.rules[1].check', 'invalid_value'),
      error('eligibility.rules[2].check', 'invalid_value'),
      error('eligibility.rules[3].check', 'invalid_value'),
      error('eligibility.rules[4].check.values', 'invalid_value'),
      error('eligibility.rules[4].kind', 'invalid_value'),
    ]);
  });

  it('checks the documents and the sections', () => {
    const config = s1((c) => {
      const documents = c.documents as JsonObject[];
      delete (documents[0] as JsonObject).label;
      (documents[1] as JsonObject).requiredIf = 5;
      documents.push(null as never);
      const sections = listOf(objectOf(c, 'form'), 'sections');
      (sections[0] as JsonObject).id = '9x';
      delete (sections[1] as JsonObject).title;
    });
    expect(errorsOf(config)).toEqual([
      error('documents[0].label', 'invalid_value'),
      error('documents[1].requiredIf', 'invalid_value'),
      error('documents[4]', 'invalid_value'),
      error('form.sections[0].id', 'invalid_value'),
      error('form.sections[1].title', 'invalid_value'),
    ]);
  });

  it('checks the version, the form lists and the service fields', () => {
    const config = s1((c) => {
      c.version = 'a b';
      const form = objectOf(c, 'form');
      form.sections = [];
      form.fields = 'x';
      delete form.crossFieldRules;
      Object.assign(objectOf(bandOf(c, 'ex_hv'), 'serviceFields'), { days: 'Bad', extra: 'x' });
      delete objectOf(bandOf(c, 'cv'), 'serviceFields').years;
    });
    expect(errorsOf(config)).toEqual([
      error('age.bands[1].serviceFields.days', 'invalid_value'),
      error('age.bands[1].serviceFields.extra', 'unknown_key'),
      error('age.bands[2].serviceFields.years', 'invalid_value'),
      error('form.crossFieldRules', 'invalid_value'),
      error('form.fields', 'invalid_value'),
      error('form.sections', 'invalid_value'),
      error('version', 'invalid_value'),
    ]);
  });

  it('checks the keys and the parts of a condition', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: 'eq', field: 'gender', value: 'F', extra: 1 };
      fieldOf(c, 'ews').showIf = { op: 'between', field: 5 };
      fieldOf(c, 'service_years').showIf = { op: 'in', field: 'Bad', values: [1, 'a'] };
      fieldOf(c, 'service_months').showIf = { op: 'eq', field: 'gender', value: null };
      fieldOf(c, 'service_days').showIf = { op: 'all', of: [] };
      fieldOf(c, 'msp_from').showIf = { op: 'not', of: [] };
      fieldOf(c, 'msp_to').showIf = { op: 5 };
      fieldOf(c, 'hs_year').showIf = {};
      fieldOf(c, 'name_bn').showIf = 'x';
      fieldOf(c, 'criminal_case_details').showIf = { op: 'any', of: 'x' };
      fieldOf(c, 'mobile').showIf = { op: 'is_true', field: 'ews', value: true };
      fieldOf(c, 'class_x_year').showIf = {
        op: 'in',
        field: 'gender',
        values: Array.from({ length: 1001 }, () => 'F'),
      };
    });
    expect(errorsOf(config)).toEqual(
      sorted([
        error('form.fields[5].showIf.extra', 'unknown_key'),
        error('form.fields[8].showIf.op', 'unknown_part', { value: 'between' }),
        error('form.fields[11].showIf.field', 'invalid_value'),
        error('form.fields[11].showIf.values[0]', 'invalid_value'),
        error('form.fields[12].showIf.value', 'invalid_value'),
        error('form.fields[13].showIf.of', 'invalid_value'),
        error('form.fields[21].showIf.of', 'invalid_value'),
        error('form.fields[22].showIf.op', 'invalid_value'),
        error('form.fields[18].showIf.op', 'invalid_value'),
        error('form.fields[1].showIf', 'invalid_value'),
        error('form.fields[16].showIf.of', 'invalid_value'),
        error('form.fields[23].showIf.value', 'unknown_key'),
        error('form.fields[17].showIf.values', 'too_large', { max: 1000 }),
      ]),
    );
  });

  it('checks the children of all, any and not', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = {
        op: 'all',
        of: [{ op: 'is_set', field: 'gender' }, { op: 'is_true' }, 4],
      };
      fieldOf(c, 'ews').showIf = { op: 'not', of: { op: 'gt', field: 'birth_date', value: [] } };
    });
    expect(errorsOf(config)).toEqual(
      sorted([
        error('form.fields[5].showIf.of[1].field', 'invalid_value'),
        error('form.fields[5].showIf.of[2]', 'invalid_value'),
        error('form.fields[8].showIf.of.value', 'invalid_value'),
      ]),
    );
  });
});

describe('TC-R1-09-01 (errors) the error list', () => {
  it('sorts by path, then by code, with <', () => {
    const list = new ErrorList();
    list.add('b', 'x');
    list.add('a.b', 'z');
    list.add('a.b', 'y', { n: 1 });
    list.add('a', 'q');
    expect(list.sorted()).toEqual([
      error('a', 'q'),
      error('a.b', 'y', { n: 1 }),
      error('a.b', 'z'),
      error('b', 'x'),
    ]);
  });

  it('echoes only a text of 64 units or less', () => {
    expect(echo('x'.repeat(64))).toBe('x'.repeat(64));
    expect(echo('x'.repeat(65))).toBeUndefined();
    expect(echo(5)).toBeUndefined();
    expect(childPath('', 'a')).toBe('a');
    expect(childPath('a', 'b')).toBe('a.b');
  });
});

describe('TC-R1-09-20 gives all errors of a large condition', () => {
  it('gives the real unknown_key errors for 150,000 unknown keys', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = {
        op: 'any',
        of: Array.from({ length: 15_000 }, () => {
          const node: JsonObject = { op: 'eq', field: 'gender', value: 'F' };
          for (let key = 0; key < 10; key += 1) {
            node[`k${String(key)}`] = 1;
          }
          return node;
        }),
      };
    });
    const errors = errorsOf(config);
    expect(errors).toHaveLength(150_000);
    expect(errors).toContainEqual(error('form.fields[5].showIf.of[0].k0', 'unknown_key'));
    expect(errors).not.toContainEqual(error('', 'invalid_value'));
  });

  it('gives 1 error for a channel with a bad key and a bad value', () => {
    const config = s1((c) => {
      rowOf(c, 'F2').channels = { Bad: 'x' };
    });
    expect(errorsOf(config)).toEqual([error('fee.rows[1].channels.Bad', 'invalid_value')]);
  });
});

describe('TC-R1-09-19 (marker) a value that is not JSON data gives 1 error', () => {
  function withCheck(check: Record<string, unknown>): JsonObject {
    return s1((c) => {
      listOf(objectOf(c, 'eligibility'), 'rules').push({
        id: 'extra_rule',
        kind: 'condition',
        check: check as JsonObject,
      });
    });
  }

  it.each([
    ['value', { op: 'eq', field: 'class_x_percent', value: Number.NaN }, 'value'],
    ['field', { op: 'eq', field: () => 'a', value: 1 }, 'field'],
  ])('gives 1 invalid_value for a bad leaf %s', (_name, check, key) => {
    expect(errorsOf(withCheck(check))).toEqual([
      error(`eligibility.rules[2].check.${key}`, 'invalid_value'),
    ]);
  });

  it('(marker) gives too_deep for an input nested more than 64 levels', () => {
    const config = s1();
    let node: JsonObject = {};
    objectOf(config, 'form').fields = [node];
    for (let level = 0; level < 100; level += 1) {
      const child: JsonObject = {};
      node.label = child;
      node = child;
    }
    const errors = errorsOf(config);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: 'too_deep' });
  });
});
