// The shared rules of the master rows (R1-107, planner decision P3): the loader and the console
// functions use the same functions of src/masters/rows.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MasterLoadError, isMasterVersion, parseMastersFile } from '../src/index.js';
import {
  MASTER_NAME_MAX,
  MASTER_TABLES,
  breaksWestBengalRule,
  commissionerateFaultOf,
  masterCodePatternOf,
  masterNameOf,
} from '../src/masters/rows.js';

const KA = '\u0995'; // ক
const YYA = '\u09df'; // 1 code point; NFC writes it as 2 (U+09AF U+09BC)
const GOOD = [
  { title: '1 character', value: 'A', nfc: 'A' },
  { title: '100 Bengali letters', value: KA.repeat(100), nfc: KA.repeat(100) },
  { title: '50 times U+09DF', value: YYA.repeat(50), nfc: '\u09af\u09bc'.repeat(50) },
  { title: 'spaces at the ends stay', value: ' A ', nfc: ' A ' },
];
const BAD = [
  { title: '101 Bengali letters', value: KA.repeat(101) },
  { title: 'empty', value: '' },
  { title: '3 spaces', value: '   ' },
  { title: 'a lone surrogate', value: '\ud800' },
  { title: '51 times U+09DF', value: YYA.repeat(51) },
];

// A small good file; the district TD1 has the given names.
function fileWith(names: { nameEn: string; nameBn: string }): string {
  return JSON.stringify({
    states: [{ code: 'IN-WB', nameEn: 'West Bengal', nameBn: KA, active: true }],
    commissionerates: [],
    districts: [{ code: 'TD1', ...names, active: true }],
    subdivisions: [],
    policeStations: [],
  });
}

function thrown(fn: () => unknown): unknown {
  try {
    return fn();
  } catch (error) {
    return error;
  }
}

describe('the shared rules of the master rows', () => {
  it('TC-R1-107-17 the shared name rule accepts and refuses the same names as the loader', () => {
    expect(MASTER_NAME_MAX).toBe(100);
    for (const { title, value, nfc } of GOOD) {
      expect(masterNameOf(value), title).toBe(nfc);
      const lists = parseMastersFile(fileWith({ nameEn: value, nameBn: value }));
      expect(lists.district[0], title).toMatchObject({ nameEn: nfc, nameBn: nfc });
    }
    expect(Array.from(masterNameOf(YYA.repeat(50)) ?? '')).toHaveLength(100);
    for (const { title, value } of BAD) {
      expect(masterNameOf(value), title).toBeUndefined();
      for (const names of [
        { nameEn: value, nameBn: KA },
        { nameEn: 'A', nameBn: value },
      ]) {
        const error = thrown(() => parseMastersFile(fileWith(names)));
        expect(error, title).toBeInstanceOf(MasterLoadError);
        expect(error, title).toMatchObject({ code: 'master_name_invalid', row: 'TD1' });
      }
    }
  });

  it('TC-R1-107-17 (source) the loader has no name rule and no row statement of its own', () => {
    const loader = readFileSync(join(import.meta.dirname, '../src/masters/loader.ts'), 'utf8');
    const imported = /import \{([^}]*)\} from '\.\/rows\.js';/.exec(loader)?.[1] ?? '';
    for (const name of [
      'masterNameOf',
      'commissionerateFaultOf',
      'breaksWestBengalRule',
      'readMasterTables',
      'insertMasterRow',
      'updateMasterRow',
    ]) {
      expect(imported).toMatch(new RegExp(`\\b${name}\\b`));
    }
    expect(loader).not.toContain('.normalize(');
    expect(loader).not.toMatch(/\binsert into\b|\bupdate \w+\s+set\b|\bselect code\b/);
  });

  it('TC-R1-107-17 (rules) the tables, the codes, the commissionerate and West Bengal', () => {
    expect(MASTER_TABLES).toEqual([
      'state',
      'commissionerate',
      'district',
      'subdivision',
      'police_station',
    ]);
    for (const table of MASTER_TABLES) {
      const pattern = masterCodePatternOf(table);
      expect(pattern.test('IN-WB'), table).toBe(table === 'state');
      expect(pattern.test('TD1'), table).toBe(table !== 'state');
    }
    expect(commissionerateFaultOf(undefined)).toBe('master_commissionerate_unknown');
    expect(commissionerateFaultOf(false)).toBe('master_commissionerate_inactive');
    expect(commissionerateFaultOf(true)).toBeUndefined();
    expect(breaksWestBengalRule('IN-WB', false)).toBe(true);
    expect(breaksWestBengalRule('IN-WB', true)).toBe(false);
    expect(breaksWestBengalRule('IN-AS', false)).toBe(false);
  });

  it('TC-R1-107-27 (form) the version of a row has microseconds in UTC', () => {
    expect(isMasterVersion('2026-12-23T10:00:00.123456Z')).toBe(true);
    for (const bad of [
      '',
      'x',
      '2026-12-23T10:00:00.123Z',
      '2026-12-23T10:00:00.123456',
      '2026-12-23 10:00:00.123456+00',
      '2026-12-23T10:00:00.123456Z\n',
    ]) {
      expect(isMasterVersion(bad), bad).toBe(false);
    }
  });
});
