import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../src/index.js';
import type { Json, JsonObject } from '../src/types.js';
import { fieldConfig, localText, smallConfig } from './support/fixtures.js';

/** R1-87 planner decision P1: the optional list `profileAreas` and its structure check. */

const HILL = fieldConfig('hill_area', 'main', 'yes_no', localText('Hill area', 'পার্বত্য'), false);
const NAME = fieldConfig('full_name', 'main', 'text', localText('Name', 'নাম'), false, {
  maxLength: 10,
});

function area(extra: JsonObject = {}): JsonObject {
  return { field: 'hill_area', districts: [], subdivisions: ['55'], ...extra };
}

/** The smallest valid configuration with the yes_no field `hill_area` and the given areas. */
function config(areas: Json, fields: JsonObject[] = [HILL]): JsonObject {
  return smallConfig(fields, { profileAreas: areas });
}

function only(path: string, code: string, params: Record<string, unknown> = {}): unknown {
  return { ok: false, errors: [{ path, code, params }] };
}

function texts(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `c${String(index)}`);
}

describe('R1-87 P1 the structure of profileAreas', () => {
  it('R1-87 P1 profileAreas is not a list', () => {
    expect(parseRuleConfig(config({}))).toStrictEqual(only('profileAreas', 'invalid_value'));
  });

  it('R1-87 P1 more than 200 entries', () => {
    const areas = Array.from({ length: 201 }, () => area());
    expect(parseRuleConfig(config(areas))).toStrictEqual(
      only('profileAreas', 'too_large', { max: 200 }),
    );
  });

  it('R1-87 P1 an entry is not an object', () => {
    expect(parseRuleConfig(config(['hill_area']))).toStrictEqual(
      only('profileAreas[0]', 'invalid_value'),
    );
  });

  it('R1-87 P1 a key that is not in the list of keys', () => {
    expect(parseRuleConfig(config([area({ note: 'hill' })]))).toStrictEqual(
      only('profileAreas[0].note', 'unknown_key'),
    );
  });

  it('R1-87 P1 field is absent', () => {
    const entry = area();
    delete entry.field;
    expect(parseRuleConfig(config([entry]))).toStrictEqual(
      only('profileAreas[0].field', 'invalid_value'),
    );
  });

  it.each([['Hill'], [7], ['']])('R1-87 P1 field has not the form of a field ID (%j)', (field) => {
    expect(parseRuleConfig(config([area({ field })]))).toStrictEqual(
      only('profileAreas[0].field', 'invalid_value'),
    );
  });

  it.each([['districts'], ['subdivisions']])('R1-87 P1 %s is absent', (key) => {
    const entry = Object.fromEntries(
      Object.entries(area({ districts: ['8'] })).filter(([name]) => name !== key),
    );
    expect(parseRuleConfig(config([entry]))).toStrictEqual(
      only(`profileAreas[0].${key}`, 'invalid_value'),
    );
  });

  it.each([['districts'], ['subdivisions']])('R1-87 P1 %s is not a list', (key) => {
    expect(parseRuleConfig(config([area({ districts: ['8'], [key]: '55' })]))).toStrictEqual(
      only(`profileAreas[0].${key}`, 'invalid_value'),
    );
  });

  it.each([['districts'], ['subdivisions']])(
    'R1-87 P1 %s with more than 200 entries (no error for an entry)',
    (key) => {
      const list: Json[] = [...texts(200), 7];
      expect(parseRuleConfig(config([area({ districts: [], [key]: list })]))).toStrictEqual(
        only(`profileAreas[0].${key}`, 'too_large', { max: 200 }),
      );
    },
  );

  it.each([['districts'], ['subdivisions']])('R1-87 P1 an entry of %s is not a text', (key) => {
    expect(parseRuleConfig(config([area({ districts: ['8'], [key]: ['1', 55] })]))).toStrictEqual(
      only(`profileAreas[0].${key}[1]`, 'invalid_value'),
    );
  });

  it.each([['districts'], ['subdivisions']])(
    'R1-87 P1 a code that is in the same list before (%s)',
    (key) => {
      expect(
        parseRuleConfig(config([area({ districts: ['8'], [key]: ['55', '56', '55'] })])),
      ).toStrictEqual(only(`profileAreas[0].${key}[2]`, 'duplicate'));
    },
  );

  it('R1-87 P1 the 2 lists are valid lists and both are empty', () => {
    expect(parseRuleConfig(config([area({ subdivisions: [] })]))).toStrictEqual(
      only('profileAreas[0]', 'empty_area'),
    );
  });

  it('R1-87 P1 a list with a fault gives no empty_area', () => {
    expect(parseRuleConfig(config([area({ subdivisions: {} })]))).toStrictEqual(
      only('profileAreas[0].subdivisions', 'invalid_value'),
    );
  });

  it('R1-87 P1 the field is not in form.fields', () => {
    expect(parseRuleConfig(config([area({ field: 'hill_areas' })]))).toStrictEqual(
      only('profileAreas[0].field', 'unknown_field', { field: 'hill_areas' }),
    );
  });

  it('R1-87 P1 the field has a valid type that is not yes_no', () => {
    expect(parseRuleConfig(config([area({ field: 'full_name' })], [HILL, NAME]))).toStrictEqual(
      only('profileAreas[0].field', 'not_yes_no'),
    );
  });

  it('R1-87 P1 the field is the field of an entry before', () => {
    expect(parseRuleConfig(config([area(), area({ subdivisions: ['56'] })]))).toStrictEqual(
      only('profileAreas[1].field', 'duplicate'),
    );
  });

  it('R1-87 P1 a duplicate field gets no second check of that field', () => {
    expect(
      parseRuleConfig(config([area({ field: 'nope' }), area({ field: 'nope' })])),
    ).toStrictEqual({
      ok: false,
      errors: [
        { path: 'profileAreas[0].field', code: 'unknown_field', params: { field: 'nope' } },
        { path: 'profileAreas[1].field', code: 'duplicate', params: {} },
      ],
    });
  });

  it('R1-87 P1 a code is any JSON text', () => {
    const result = parseRuleConfig(config([area({ subdivisions: [' 55', 'দার্জিলিং', ''] })]));
    expect(result.ok).toBe(true);
  });

  it('R1-87 P1 a configuration with profileAreas is frozen', () => {
    const areas = [area({ districts: ['8'], subdivisions: ['55', '56'] })];
    const result = parseRuleConfig(config(areas));
    if (!result.ok) {
      expect.fail(JSON.stringify(result.errors));
    }
    // The parsed copy has objects with no prototype: compare the JSON data.
    expect(JSON.parse(JSON.stringify(result.config.profileAreas))).toStrictEqual(areas);
    expect(Object.isFrozen(result.config.profileAreas?.[0]?.subdivisions)).toBe(true);
    expect(Object.isFrozen(result.config.profileAreas?.[0])).toBe(true);
  });

  it('R1-87 P1 a configuration with no profileAreas has no key', () => {
    const result = parseRuleConfig(smallConfig([HILL]));
    if (!result.ok) {
      expect.fail(JSON.stringify(result.errors));
    }
    expect(Object.hasOwn(result.config, 'profileAreas')).toBe(false);
  });
});
