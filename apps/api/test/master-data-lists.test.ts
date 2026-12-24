// R1-107: the 5 lists of the master data: the rows, the search, the filters and the pages.
import { describe, expect, it } from 'vitest';
import {
  VERSION,
  codesOf,
  loadP127,
  masterTables,
  reader,
  refused,
  useMasterWorld,
  type Page,
} from './master-data-world.js';

const world = useMasterWorld();

const LISTS: Record<string, string[]> = {
  states: ['IN-AS', 'IN-DL', 'IN-LD', 'IN-WB'],
  commissionerates: ['17', '19'],
  districts: ['TD1', 'TD2', 'TD9'],
  subdivisions: ['TS11', 'TS12', 'TS19', 'TS21', 'TS91'],
  'police-stations': ['TP111', 'TP112', 'TP119', 'TP121', 'TP191', 'TP211', 'TP911'],
};
const INACTIVE = ['IN-LD', '19', 'TD9', 'TS19', 'TP119'];

const TD1 = { code: 'TD1', nameEn: 'Paschim Bardhaman' };
const TS11 = { code: 'TS11', nameEn: 'Asansol Sadar' };
const C17 = { code: '17', nameEn: 'Test Commissionerate Seventeen' };

describe('the lists of the master data', () => {
  it('TC-R1-107-07 each list has each row, active or not, with its parents', async () => {
    const pa1 = await reader(world());
    const pages: Record<string, Page> = {};
    for (const [list, codes] of Object.entries(LISTS)) {
      const page = await pa1.page(list);
      expect(Object.keys(page).sort()).toEqual(['items', 'nextCursor', 'total']);
      expect(codesOf(page), list).toEqual(codes);
      expect(page.total).toBe(codes.length);
      expect(page.nextCursor).toBeNull();
      for (const item of page.items) {
        expect(item.version).toMatch(VERSION);
        expect(item.active, item.code).toBe(!INACTIVE.includes(item.code));
      }
      pages[list] = page;
    }
    const version = expect.any(String) as unknown;
    expect(pages.districts?.items[1]).toStrictEqual({
      list: 'districts',
      code: 'TD2',
      nameEn: 'Nadia',
      nameBn: 'নদিয়া'.normalize('NFC'),
      active: true,
      version,
      parent: null,
      district: null,
      commissionerate: null,
    });
    expect(pages.subdivisions?.items[0]).toMatchObject({
      parent: TD1,
      district: null,
      commissionerate: null,
    });
    expect(pages['police-stations']?.items[0]).toStrictEqual({
      list: 'police-stations',
      code: 'TP111',
      nameEn: 'Asansol (North)',
      nameBn: 'আসানসোল (উত্তর)'.normalize('NFC'),
      active: true,
      version,
      parent: TS11,
      district: TD1,
      commissionerate: C17,
    });
    expect(pages['police-stations']?.items[5]).toMatchObject({
      parent: { code: 'TS21', nameEn: 'Krishnanagar Sadar' },
      district: { code: 'TD2', nameEn: 'Nadia' },
      commissionerate: null,
    });
  });

  it('TC-R1-107-08 the search finds a part of the code, the English name or the Bengali name', async () => {
    const pa1 = await reader(world());
    const kotwali = 'কোতোয়ালি';
    expect(kotwali.normalize('NFD')).not.toBe(kotwali.normalize('NFC'));
    for (const [q, codes] of [
      ['asansol', ['TP111', 'TP112']],
      ['ASANSOL (n', ['TP111']],
      ['tp12', ['TP121']],
      [kotwali, ['TP211']],
      [kotwali.normalize('NFD'), ['TP211']],
      ['zzz', []],
    ] as const) {
      const page = await pa1.page('police-stations', { q });
      expect(codesOf(page), q).toEqual(codes);
      expect(page.total, q).toBe(codes.length);
    }
  });

  it('TC-R1-107-09 a wildcard and an SQL text are normal text', async () => {
    const w = world();
    const pa1 = await reader(w);
    const before = await masterTables(w);
    expect(before).toHaveLength(21);
    for (const q of ['%', '_', '\\', "' or 1=1 --", 'zz;drop']) {
      expect(await pa1.page('police-stations', { q }), q).toStrictEqual({
        items: [],
        nextCursor: null,
        total: 0,
      });
    }
    expect(await masterTables(w)).toEqual(before);
  });

  it('TC-R1-107-10 the filter by parent', async () => {
    const pa1 = await reader(world());
    expect(codesOf(await pa1.page('subdivisions', { parent: 'TD1' }))).toEqual([
      'TS11',
      'TS12',
      'TS19',
    ]);
    expect(codesOf(await pa1.page('police-stations', { parent: 'TS11' }))).toEqual([
      'TP111',
      'TP112',
      'TP119',
    ]);
    expect(codesOf(await pa1.page('police-stations', { parent: 'ZZ9' }))).toEqual([]);
    for (const list of ['states', 'commissionerates', 'districts']) {
      refused(await pa1.get(list, { parent: 'TD1' }), 400, 'bad_request');
    }
    refused(await pa1.get('subdivisions', { parent: 'td1' }), 400, 'bad_request');
  });

  it('TC-R1-107-11 the filter by active or inactive, and all filters together', async () => {
    const pa1 = await reader(world());
    expect(codesOf(await pa1.page('districts', { active: 'true' }))).toEqual(['TD1', 'TD2']);
    expect(codesOf(await pa1.page('districts', { active: 'false' }))).toEqual(['TD9']);
    refused(await pa1.get('districts', { active: 'maybe' }), 400, 'bad_request');
    const page = await pa1.page('police-stations', { parent: 'TS11', active: 'true', q: 'south' });
    expect(codesOf(page)).toEqual(['TP112']);
    expect(page.total).toBe(1);
  });

  it('TC-R1-107-12 the pages have each row 1 time, in order', async () => {
    const w = world();
    await loadP127(w);
    const pa1 = await reader(w);
    const pages: Page[] = [];
    let cursor: string | null = null;
    do {
      pages.push(
        await pa1.page('police-stations', {
          limit: '50',
          ...(cursor === null ? {} : { cursor }),
        }),
      );
      cursor = pages.at(-1)?.nextCursor ?? null;
    } while (cursor !== null && pages.length < 10);
    expect(pages.map((page) => page.items.length)).toEqual([50, 50, 27]);
    expect(pages.map((page) => page.total)).toEqual([127, 127, 127]);
    const codes = pages.flatMap(codesOf);
    expect(new Set(codes).size).toBe(127);
    expect(codes).toEqual([...codes].sort());
    // The default limit is 50.
    expect((await pa1.page('police-stations')).items).toHaveLength(50);
  });

  it('TC-R1-107-13 the boundaries of the search, the page and the cursor', async () => {
    const w = world();
    await loadP127(w);
    const pa1 = await reader(w);
    const list = 'police-stations';
    expect(await pa1.page(list, 'q=')).toStrictEqual(await pa1.page(list));
    expect(await pa1.page(list, { q: 'z'.repeat(100) })).toStrictEqual({
      items: [],
      nextCursor: null,
      total: 0,
    });
    // Code points, not UTF-16 units; and the count is after NFC.
    expect((await pa1.page(list, { q: '😀'.repeat(100) })).total).toBe(0);
    expect((await pa1.page(list, { q: 'e\u0301'.repeat(100) })).total).toBe(0);
    expect((await pa1.page(list, { limit: '1' })).items).toHaveLength(1);
    expect((await pa1.page(list, { limit: '100' })).items).toHaveLength(100);

    const zp = (await pa1.page(list, { q: 'zp', limit: '1' })).nextCursor ?? '';
    expect(zp).toMatch(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/);
    expect(codesOf(await pa1.page(list, { q: 'zp', limit: '1', cursor: zp }))).toEqual(['ZP002']);
    const bad: (Record<string, string> | string)[] = [
      { q: 'z'.repeat(101) },
      'q=%00',
      'q=a%00b',
      'q=a&q=b',
      { limit: '0' },
      { limit: '101' },
      { limit: 'x' },
      { q: 'zp', cursor: `A${zp.slice(1)}` === zp ? `B${zp.slice(1)}` : `A${zp.slice(1)}` },
      { q: 'zp', cursor: 'xyz' },
      { q: 'as', cursor: zp },
      { q: 'zp', active: 'true', cursor: zp },
      { table: 'state' },
    ];
    for (const query of bad) {
      refused(await pa1.get(list, query), 400, 'bad_request');
    }
    refused(await pa1.get('subdivisions', { q: 'zp', cursor: zp }), 400, 'bad_request');
  });
});
