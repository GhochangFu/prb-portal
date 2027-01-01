// R1-162: the names of the values of the dashboard. The published configuration of the drive gives
// the names of the category, the gender and the post; the master table gives the district.
import { loadDriveConfigText } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withNames } from '../src/dashboard/value-names.js';

const CONS_FILE = new URL('../../../drives/wbp_cons_2024/v1.json', import.meta.url);

function rulesOf(file: URL): RuleConfig {
  const result = loadDriveConfigText(readFileSync(file, 'utf8'));
  if (!result.ok) throw new Error('the file does not load');
  return result.rules;
}

const DISTRICTS = [
  { code: '8', nameEn: 'Darjeeling', nameBn: 'দার্জিলিং' },
  { code: '20', nameEn: 'Kolkata', nameBn: 'কলকাতা' },
];

const LISTS = {
  byCategory: [
    { value: 'C', count: 4 },
    { value: 'ZZ', count: 2 },
    { value: null, count: 1 },
  ],
  byGender: [{ value: 'M', count: 7 }],
  byDistrict: [
    { value: '8', count: 4 },
    { value: '999', count: 2 },
    { value: null, count: 1 },
  ],
  byPost: [{ value: 'no_such_post', count: 7 }],
};

describe('R1-162 the names of the dashboard values', () => {
  it('TC-R1-162-01 a known code gets its name; an unknown code and null stay as they are', () => {
    const rules = rulesOf(CONS_FILE);
    expect(withNames(LISTS, rules, DISTRICTS)).toStrictEqual({
      byCategory: [
        { value: 'C', name: 'SC', count: 4 },
        { value: 'ZZ', count: 2 },
        { value: null, count: 1 },
      ],
      byGender: [{ value: 'M', name: 'Male', count: 7 }],
      byDistrict: [
        { value: '8', name: 'Darjeeling', count: 4 },
        { value: '999', count: 2 },
        { value: null, count: 1 },
      ],
      byPost: [{ value: 'no_such_post', count: 7 }],
    });
  });

  it('TC-R1-162-02 a drive with no readable configuration keeps the codes, with the district names', () => {
    const named = withNames(LISTS, undefined, DISTRICTS);
    expect(named.byCategory).toStrictEqual(LISTS.byCategory);
    expect(named.byGender).toStrictEqual(LISTS.byGender);
    expect(named.byPost).toStrictEqual(LISTS.byPost);
    expect(named.byDistrict[0]).toStrictEqual({ value: '8', name: 'Darjeeling', count: 4 });
  });
});
