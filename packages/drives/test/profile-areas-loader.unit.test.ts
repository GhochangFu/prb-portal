import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canonicalText,
  checkAreaCodes,
  loadDriveConfig,
  loadDriveConfigText,
  runDrive,
} from '../src/index.js';
import type { Json } from '../src/index.js';
import {
  EFR_PATH,
  areaOf,
  efrBytes,
  efrConfig,
  fieldsOf,
  masterCodes,
  withoutRule,
  yesNoField,
} from './support/efr.js';
import { driveText } from './support/files.js';

type Edit = (config: Record<string, unknown>) => void;

const CODES = masterCodes();

function load(edit?: Edit): ReturnType<typeof loadDriveConfig> {
  return loadDriveConfig(efrBytes(edit), EFR_PATH, { areaCodes: CODES });
}

function only(path: string, code: string, params: Record<string, unknown> = {}): unknown {
  return { ok: false, errors: [{ path, code, params }] };
}

function subdivisions(...codes: string[]): Edit {
  return (config) => {
    areaOf(config).subdivisions = codes;
  };
}

describe('R1-87 the drive loader checks the area codes against the masters', () => {
  it('TC-R1-87-23 an unknown subdivision code gives only unknown_code', () => {
    expect(load(subdivisions('55', '999'))).toStrictEqual(
      only('rules.profileAreas[0].subdivisions[1]', 'unknown_code', { value: '999' }),
    );
  });

  it('TC-R1-87-24 an unknown district code gives only unknown_code', () => {
    expect(
      load((config) => {
        areaOf(config).districts = ['24'];
      }),
    ).toStrictEqual(only('rules.profileAreas[0].districts[0]', 'unknown_code', { value: '24' }));
  });

  it('TC-R1-87-25 a code of the other master list is unknown', () => {
    expect(
      load((config) => {
        areaOf(config).districts = ['55'];
        areaOf(config).subdivisions = [];
      }),
    ).toStrictEqual(only('rules.profileAreas[0].districts[0]', 'unknown_code', { value: '55' }));
    expect(load(subdivisions('427'))).toStrictEqual(
      only('rules.profileAreas[0].subdivisions[0]', 'unknown_code', { value: '427' }),
    );
  });

  it.each([['Darjeeling'], ['দার্জিলিং'], [' 55'], ['055'], ['55 ']])(
    'TC-R1-87-26 a name or a code of another form (%j) is unknown',
    (text) => {
      expect(load(subdivisions(text))).toStrictEqual(
        only('rules.profileAreas[0].subdivisions[0]', 'unknown_code', { value: text }),
      );
    },
  );

  it.each([['ews'], ['gender'], ['category'], ['domicile_state'], ['birth_date'], ['nco']])(
    'TC-R1-87-29 the field %s of another source gives reserved_id',
    (field) => {
      const result = load((config) => {
        withoutRule(config);
        const fields = fieldsOf(config);
        if (!fields.some((entry) => entry.id === field)) {
          fields.push(yesNoField(field));
        }
        areaOf(config).field = field;
      });
      expect(result.ok).toBe(false);
      const errors = result.ok ? [] : result.errors;
      expect(errors).toContainEqual({
        path: 'rules.profileAreas[0].field',
        code: 'reserved_id',
        params: { id: field },
      });
      if (['gender', 'category', 'domicile_state', 'birth_date'].includes(field)) {
        expect(errors).toContainEqual({
          path: 'rules.profileAreas[0].field',
          code: 'not_yes_no',
          params: {},
        });
      }
    },
  );

  it('TC-R1-87-39 an area field in the edit window gives only from_profile', () => {
    const editWindow = (
      JSON.parse(driveText('wbp_cons_2024', 'v1.json')) as Record<string, unknown>
    ).editWindow as Record<string, unknown>;
    expect(
      load((config) => {
        config.editWindow = { ...editWindow, fields: ['bengali', 'hill_area'] };
      }),
    ).toStrictEqual(only('editWindow.fields[1]', 'from_profile'));
  });

  it('TC-R1-87-40 the text of a recorded version gives the same errors', () => {
    const text = canonicalText(efrConfig(subdivisions('55', '999')) as Json);
    const fromText = loadDriveConfigText(text, { areaCodes: CODES });
    expect(fromText).toStrictEqual(
      only('rules.profileAreas[0].subdivisions[1]', 'unknown_code', { value: '999' }),
    );
    expect(fromText).toStrictEqual(load(subdivisions('55', '999')));
  });

  it('TC-R1-87-41 a code is compared as text and never runs', () => {
    expect(
      load((config) => {
        areaOf(config).districts = ['EXEC sp_x'];
        areaOf(config).subdivisions = ["55' or '1'='1"];
      }),
    ).toStrictEqual({
      ok: false,
      errors: [
        {
          path: 'rules.profileAreas[0].districts[0]',
          code: 'unknown_code',
          params: { value: 'EXEC sp_x' },
        },
        {
          path: 'rules.profileAreas[0].subdivisions[0]',
          code: 'unknown_code',
          params: { value: "55' or '1'='1" },
        },
      ],
    });
    expect(load(subdivisions('x'.repeat(65)))).toStrictEqual(
      only('rules.profileAreas[0].subdivisions[0]', 'unknown_code'),
    );
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as Record<string, Record<string, string> | undefined>;
    const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
    for (const name of ['kysely', 'pg', '@prb/db']) {
      expect(Object.hasOwn(dependencies, name)).toBe(false);
    }
  });

  it('R1-87 P3 with no areaCodes the loader checks no code', () => {
    expect(loadDriveConfig(efrBytes(subdivisions('999')), EFR_PATH).ok).toBe(true);
  });

  it('R1-87 P3 checkAreaCodes gives [] for a configuration with no profileAreas', () => {
    const result = loadDriveConfig(
      efrBytes((config) => {
        withoutRule(config);
        delete (config.rules as Record<string, unknown>).profileAreas;
      }),
      EFR_PATH,
    );
    if (!result.ok) {
      expect.fail(JSON.stringify(result.errors));
    }
    expect(checkAreaCodes(result.rules, CODES)).toStrictEqual([]);
  });

  it('R1-87 P3 runDrive passes areaCodes to the loader', () => {
    const report = runDrive({
      configPath: EFR_PATH,
      config: efrBytes(subdivisions('55', '999')),
      candidates: new TextEncoder().encode('[]'),
      openPoints: null,
      areaCodes: CODES,
    });
    expect(report.status).toBe('invalid_config');
    expect(report.errors).toStrictEqual([
      {
        path: 'rules.profileAreas[0].subdivisions[1]',
        code: 'unknown_code',
        params: { value: '999' },
      },
    ]);
  });
});
