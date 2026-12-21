// R1-93 (owner decision 2026-12-21, community by category): a pick-list can limit its options by
// the value of another pick-list. The field key `limitBy` names that pick-list (in a drive: the
// field `category`); the option key `allowedFor` lists its codes that allow the option. The form
// hides a not allowed option, and the engine refuses a saved value that is not allowed
// (`option_not_allowed`). An option with no `allowedFor` is open to each value.
import { describe, expect, it } from 'vitest';
import { evaluateApplication, isOptionAllowed, parseRuleConfig } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import { parsed, smallConfig } from './support/fixtures.js';

function label(en: string): JsonObject {
  return { en, bn: en };
}

function category(): JsonObject {
  return {
    id: 'category',
    section: 'main',
    type: 'pick_list',
    required: true,
    label: label('Category'),
    options: ['G', 'O', 'C', 'T'].map((code) => ({ code, label: label(code) })),
  };
}

/** The EFR meaning: Rabha ST only, Koch/Rajbansi SC only, Gorkha and Jalda open. */
function community(change: (options: JsonObject[]) => void = () => undefined): JsonObject {
  const options: JsonObject[] = [
    { code: 'gorkha', label: label('Gorkha') },
    { code: 'rabha', label: label('Rabha'), allowedFor: ['T'] },
    { code: 'koch_rajbansi', label: label('Koch/Rajbansi'), allowedFor: ['C'] },
    { code: 'jalda', label: label('Jalda') },
  ];
  change(options);
  return {
    id: 'community',
    section: 'main',
    type: 'pick_list',
    required: false,
    label: label('Community'),
    limitBy: 'category',
    options,
  };
}

function errorsOf(input: unknown): unknown[] {
  const result = parseRuleConfig(input);
  return result.ok ? [] : result.errors;
}

const PATH = 'form.fields[1].options[1].allowedFor';

describe('R1-93 the keys `limitBy` and `allowedFor` of a pick-list', () => {
  it('TC-R1-93-50 a file with `limitBy` and `allowedFor` parses and keeps the keys', () => {
    const config = parsed(smallConfig([category(), community()]));
    const field = config.form.fields[1];
    if (field?.type !== 'pick_list') throw new Error('no pick_list');
    expect(field.limitBy).toBe('category');
    expect(field.options[1]?.allowedFor).toStrictEqual(['T']);
    expect(field.options[0]?.allowedFor).toBeUndefined();
  });

  it('TC-R1-93-51 a wrong form of `allowedFor` gives invalid_value', () => {
    for (const value of [[], 'T', [1], [''], ['t t']]) {
      const errors = errorsOf(
        smallConfig([
          category(),
          community((options) => {
            (options[1] as JsonObject).allowedFor = value;
          }),
        ]),
      );
      const found = (errors as { path: string; code: string }[]).some(
        (error) => error.path.startsWith(PATH) && error.code === 'invalid_value',
      );
      expect(found, JSON.stringify(value)).toBe(true);
    }
  });

  it('TC-R1-93-52 an unknown code of the limitBy field gives unknown_option', () => {
    const errors = errorsOf(
      smallConfig([
        category(),
        community((options) => {
          (options[1] as JsonObject).allowedFor = ['T', 'ST'];
        }),
      ]),
    );
    expect(errors).toContainEqual({
      path: `${PATH}[1]`,
      code: 'unknown_option',
      params: { field: 'category', value: 'ST' },
    });
  });

  it('TC-R1-93-53 a duplicate code in `allowedFor` gives duplicate', () => {
    const errors = errorsOf(
      smallConfig([
        category(),
        community((options) => {
          (options[1] as JsonObject).allowedFor = ['T', 'T'];
        }),
      ]),
    );
    expect(errors).toContainEqual({ path: `${PATH}[1]`, code: 'duplicate', params: {} });
  });

  it('TC-R1-93-54 a `limitBy` that names no field gives unknown_field', () => {
    const errors = errorsOf(smallConfig([community()]));
    expect(errors).toContainEqual({
      path: 'form.fields[0].limitBy',
      code: 'unknown_field',
      params: { field: 'category' },
    });
  });

  it('TC-R1-93-55 a wrong `limitBy`, or `allowedFor` with no `limitBy`, gives invalid_value', () => {
    const own = community();
    own.limitBy = 'community';
    const self = errorsOf(smallConfig([category(), own]));
    expect(self).toContainEqual({
      path: 'form.fields[1].limitBy',
      code: 'invalid_value',
      params: {},
    });
    const text = community();
    text.limitBy = 'note';
    const notPick = errorsOf(
      smallConfig([
        category(),
        text,
        {
          id: 'note',
          section: 'main',
          type: 'text',
          required: false,
          label: label('Note'),
          maxLength: 5,
        },
      ]),
    );
    expect(notPick).toContainEqual({
      path: 'form.fields[1].limitBy',
      code: 'invalid_value',
      params: {},
    });
    const none = community();
    delete none.limitBy;
    expect(errorsOf(smallConfig([category(), none]))).toContainEqual({
      path: PATH,
      code: 'invalid_value',
      params: {},
    });
    const badForm = community();
    badForm.limitBy = 'Not An Id';
    expect(errorsOf(smallConfig([category(), badForm]))).toContainEqual({
      path: 'form.fields[1].limitBy',
      code: 'invalid_value',
      params: {},
    });
  });

  it('TC-R1-93-58 `limitBy` on a field that is not a pick-list gives unknown_key', () => {
    const errors = errorsOf(
      smallConfig([
        category(),
        {
          id: 'note',
          section: 'main',
          type: 'text',
          required: false,
          label: label('Note'),
          maxLength: 5,
          limitBy: 'category',
        },
      ]),
    );
    expect(errors).toContainEqual({
      path: 'form.fields[1].limitBy',
      code: 'unknown_key',
      params: {},
    });
  });

  it('TC-R1-93-56 isOptionAllowed: an option with no `allowedFor` is open; else a listed code only', () => {
    const config = parsed(smallConfig([category(), community()]));
    const field = config.form.fields[1];
    if (field?.type !== 'pick_list') throw new Error('no pick_list');
    const [gorkha, rabha] = field.options;
    if (gorkha === undefined || rabha === undefined) throw new Error('no option');
    expect(isOptionAllowed(gorkha, 'G')).toBe(true);
    expect(isOptionAllowed(rabha, 'G')).toBe(false);
    expect(isOptionAllowed(rabha, 'T')).toBe(true);
    // No value of the limitBy field: the engine cannot decide, so the option is allowed.
    expect(isOptionAllowed(rabha, undefined)).toBe(true);
  });

  it('TC-R1-93-57 the engine refuses a value that the limitBy value does not allow', () => {
    const config = parsed(smallConfig([category(), community()]));
    const ur = evaluateApplication(config, { category: 'G', community: 'rabha' });
    expect(ur.fieldErrors).toContainEqual({
      path: 'values.community',
      code: 'option_not_allowed',
      params: {},
    });
    const st = evaluateApplication(config, { category: 'T', community: 'rabha' });
    expect(st.fieldErrors).toStrictEqual([]);
    const open = evaluateApplication(config, { category: 'G', community: 'gorkha' });
    expect(open.fieldErrors).toStrictEqual([]);
    const sc = evaluateApplication(config, { category: 'C', community: 'rabha' });
    expect(sc.fieldErrors.map((error) => error.code)).toContain('option_not_allowed');
  });
});
