// R1-87 P4: the reader of the master names reads the masters only for a drive with an area field,
// and at most 1 time for 1 request.
import * as Profile from '@prb/profile';
import { loadDriveConfigText } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { areaNameReader } from '../src/drives/area-names.js';

vi.mock('@prb/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof Profile>();
  return { ...actual, listAreaMasters: vi.fn() };
});

const EFR_FILE = new URL(
  '../../../packages/drives/test/fixtures/efr_test/v1.json',
  import.meta.url,
);
const CONS_FILE = new URL('../../../drives/wbp_cons_2024/v1.json', import.meta.url);

function rulesOf(file: URL): RuleConfig {
  const result = loadDriveConfigText(readFileSync(file, 'utf8'));
  if (!result.ok) throw new Error('the file does not load');
  return result.rules;
}

/** A database that throws on each use. */
const NO_DB = new Proxy(
  {},
  {
    get() {
      throw new Error('the database was used');
    },
  },
) as AccountRuntime['db'];

const MASTERS: Profile.AreaMasters = {
  districts: [{ code: '8', nameEn: 'Darjeeling', nameBn: 'Darjeeling' }],
  subdivisions: [
    { code: '55', nameEn: 'Darjeeling', nameBn: 'দার্জিলিং' },
    { code: '57', nameEn: 'Siliguri Sub-Division', nameBn: 'Siliguri Sub-Division' },
  ],
};

describe('R1-87 the reader of the master names', () => {
  const read = vi.mocked(Profile.listAreaMasters);

  beforeEach(() => {
    read.mockReset();
    read.mockResolvedValue(MASTERS);
  });

  it('R1-87 P4 a list with no area drive does not read the masters', async () => {
    const reader = areaNameReader(NO_DB);
    await expect(reader.namesFor(rulesOf(CONS_FILE))).resolves.toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('R1-87 P4 1 read of the masters for 1 reader, with the names by code', async () => {
    const db = {} as AccountRuntime['db'];
    const reader = areaNameReader(db);
    const rules = rulesOf(EFR_FILE);
    const first = await reader.namesFor(rules);
    const second = await reader.namesFor(rules);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(db);
    expect(second).toBe(first);
    expect(first?.subdivisions.get('55')).toStrictEqual({ en: 'Darjeeling', bn: 'দার্জিলিং' });
    expect(first?.districts.get('8')).toStrictEqual({ en: 'Darjeeling', bn: 'Darjeeling' });
    expect(first?.subdivisions.get('constructor')).toBeUndefined();
  });

  it('R1-87 P4 a failed read is not kept: the next drive reads again', async () => {
    read.mockRejectedValueOnce(new Error('down'));
    const reader = areaNameReader({} as AccountRuntime['db']);
    const rules = rulesOf(EFR_FILE);
    await expect(reader.namesFor(rules)).rejects.toThrow('down');
    await expect(reader.namesFor(rules)).resolves.toBeDefined();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
