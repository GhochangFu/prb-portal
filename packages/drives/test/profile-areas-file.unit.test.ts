import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/index.js';
import {
  EFR_PATH,
  areaOf,
  efrBytes,
  fieldsOf,
  masterCodes,
  rulesOf,
  withoutRule,
  yesNoField,
} from './support/efr.js';

type Edit = (config: Record<string, unknown>) => void;

function load(edit?: Edit): ReturnType<typeof loadDriveConfig> {
  return loadDriveConfig(efrBytes(edit), EFR_PATH);
}

function only(path: string, code: string, params: Record<string, unknown> = {}): unknown {
  return { ok: false, errors: [{ path, code, params }] };
}

/** Replaces the field `hill_area` of a fixture copy with another field of the same ID. */
function hillAs(field: Record<string, unknown>): Edit {
  return (config) => {
    withoutRule(config);
    const fields = fieldsOf(config);
    const index = fields.findIndex((entry) => entry.id === 'hill_area');
    fields[index] = { ...fields[index], ...field };
  };
}

describe('R1-87 the key profileAreas of a drive file', () => {
  it('TC-R1-87-22 the fixture with profileAreas loads, and the list is frozen', () => {
    const result = load();
    if (!result.ok) {
      expect.fail(JSON.stringify(result.errors));
    }
    // The parsed copy has objects with no prototype: compare the JSON data.
    expect(JSON.parse(JSON.stringify(result.rules.profileAreas))).toStrictEqual([
      { field: 'hill_area', districts: [], subdivisions: ['55', '56', '58', '68'] },
    ]);
    expect(Object.isFrozen(result.rules.profileAreas)).toBe(true);
    expect(Object.isFrozen(result.rules.profileAreas?.[0]?.subdivisions)).toBe(true);
  });

  it.each([
    [
      'pick_list',
      {
        type: 'pick_list',
        options: [
          { code: 'Y', label: { en: 'Yes', bn: 'হ্যাঁ' } },
          { code: 'N', label: { en: 'No', bn: 'না' } },
        ],
      },
    ],
    ['text', { type: 'text', maxLength: 10 }],
    ['date', { type: 'date' }],
    ['number', { type: 'number', min: 0, max: 1, decimals: 0 }],
  ])('TC-R1-87-27 an area field of type %s gives only not_yes_no', (_type, field) => {
    expect(load(hillAs(field))).toStrictEqual(only('rules.profileAreas[0].field', 'not_yes_no'));
  });

  it('TC-R1-87-28 a field that is not in the form gives only unknown_field', () => {
    expect(
      load((config) => {
        areaOf(config).field = 'hill_areas';
      }),
    ).toStrictEqual(only('rules.profileAreas[0].field', 'unknown_field', { field: 'hill_areas' }));
  });

  it('TC-R1-87-30 2 entries with the same field give only duplicate', () => {
    expect(
      load((config) => {
        rulesOf(config).profileAreas = [
          { field: 'hill_area', districts: [], subdivisions: ['55'] },
          { field: 'hill_area', districts: ['22'], subdivisions: [] },
        ];
      }),
    ).toStrictEqual(only('rules.profileAreas[1].field', 'duplicate'));
  });

  it('TC-R1-87-31 2 empty lists give only empty_area', () => {
    expect(
      load((config) => {
        areaOf(config).subdivisions = [];
      }),
    ).toStrictEqual(only('rules.profileAreas[0]', 'empty_area'));
  });

  it('TC-R1-87-32 1 empty list is valid', () => {
    const subdivisionsOnly = load((config) => {
      areaOf(config).subdivisions = ['55'];
    });
    const districtsOnly = load((config) => {
      areaOf(config).districts = ['8'];
      areaOf(config).subdivisions = [];
    });
    expect(subdivisionsOnly.ok).toBe(true);
    expect(districtsOnly.ok).toBe(true);
  });

  it('TC-R1-87-33 a repeated code gives only duplicate', () => {
    expect(
      load((config) => {
        areaOf(config).subdivisions = ['55', '56', '55'];
      }),
    ).toStrictEqual(only('rules.profileAreas[0].subdivisions[2]', 'duplicate'));
  });

  it('TC-R1-87-34 the 68 subdivisions are valid; 201 codes are too large', () => {
    const all = [...masterCodes().subdivisions];
    expect(all).toHaveLength(68);
    const allResult = load((config) => {
      areaOf(config).subdivisions = all;
    });
    expect(allResult.ok).toBe(true);
    const many = Array.from({ length: 201 }, (_, index) => `c${String(index)}`);
    expect(
      load((config) => {
        areaOf(config).subdivisions = many;
      }),
    ).toStrictEqual(only('rules.profileAreas[0].subdivisions', 'too_large', { max: 200 }));
  });

  it('TC-R1-87-35 201 entries are too large', () => {
    expect(
      load((config) => {
        withoutRule(config);
        const fields = fieldsOf(config);
        const areas: unknown[] = [];
        for (let index = 0; index < 201; index += 1) {
          fields.push(yesNoField(`area_${String(index)}`));
          areas.push({ field: `area_${String(index)}`, districts: [], subdivisions: ['55'] });
        }
        rulesOf(config).profileAreas = areas;
      }),
    ).toStrictEqual(only('rules.profileAreas', 'too_large', { max: 200 }));
  });

  it('TC-R1-87-36 an unknown key gives only unknown_key', () => {
    expect(
      load((config) => {
        areaOf(config).note = 'hill';
      }),
    ).toStrictEqual(only('rules.profileAreas[0].note', 'unknown_key'));
    expect(
      load((config) => {
        rulesOf(config).profileArea = [];
      }),
    ).toStrictEqual(only('rules.profileArea', 'unknown_key'));
  });

  it.each<[string, Edit, string]>([
    [
      'profileAreas: {}',
      (config) => {
        rulesOf(config).profileAreas = {};
      },
      'rules.profileAreas',
    ],
    [
      "profileAreas: ['hill_area']",
      (config) => {
        rulesOf(config).profileAreas = ['hill_area'];
      },
      'rules.profileAreas[0]',
    ],
    [
      'an entry without subdivisions',
      (config) => {
        delete areaOf(config).subdivisions;
      },
      'rules.profileAreas[0].subdivisions',
    ],
    [
      'subdivisions: [55]',
      (config) => {
        areaOf(config).subdivisions = [55];
      },
      'rules.profileAreas[0].subdivisions[0]',
    ],
    [
      'field: 7',
      (config) => {
        areaOf(config).field = 7;
      },
      'rules.profileAreas[0].field',
    ],
  ])('TC-R1-87-37 %s gives only invalid_value', (_name, edit, path) => {
    expect(load(edit)).toStrictEqual(only(path, 'invalid_value'));
  });

  it('TC-R1-87-38 an empty list and no key are both valid', () => {
    const empty = load((config) => {
      withoutRule(config);
      rulesOf(config).profileAreas = [];
    });
    const none = load((config) => {
      withoutRule(config);
      delete rulesOf(config).profileAreas;
    });
    expect(empty.ok).toBe(true);
    expect(none.ok).toBe(true);
  });
});
