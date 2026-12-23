// R1-107 (lead decisions L2, L3, L4): add a row of the master data in the console.
import { describe, expect, it } from 'vitest';
import {
  NAMES,
  VERSION,
  changeEvents,
  codesOf,
  noWrite,
  reader,
  refused,
  useMasterWorld,
} from './master-data-world.js';
import { MASTERS } from './profile-world.js';

const world = useMasterWorld();

describe('add a row of the master data', () => {
  it('TC-R1-107-15 a new row of each list is active and is in its list', async () => {
    const sa1 = await reader(world(), 'SA1');
    const none = { parent: null, district: null, commissionerate: null };
    const td3 = { code: 'TD3', nameEn: 'New TD3' };
    for (const [list, body, links] of [
      ['states', { code: 'IN-BR' }, none],
      ['commissionerates', { code: '21' }, none],
      ['districts', { code: 'TD3', parent: null, commissionerate: null }, none],
      ['subdivisions', { code: 'TS31', parent: 'TD3' }, { ...none, parent: td3 }],
      [
        'police-stations',
        { code: 'TP311', parent: 'TS31', commissionerate: '21' },
        {
          parent: { code: 'TS31', nameEn: 'New TS31' },
          district: td3,
          commissionerate: { code: '21', nameEn: 'New 21' },
        },
      ],
    ] as const) {
      const names = { nameEn: `New ${body.code}`, nameBn: 'নতুন এলাকা' };
      const row = await sa1.add(list, { ...body, ...names });
      expect(row).toStrictEqual({
        list,
        code: body.code,
        ...names,
        active: true,
        version: expect.stringMatching(VERSION) as unknown,
        ...links,
      });
      const page = await sa1.page(list);
      expect(page.items.find((item) => item.code === body.code)).toStrictEqual(row);
    }
  });

  it('TC-R1-107-16 the pattern of the code', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    for (const code of ['A', 'A234567890123456']) {
      expect((await sa1.add('districts', { code })).code).toBe(code);
    }
    await noWrite(w, async () => {
      for (const code of ['', 'A2345678901234567', 'td3', 'T D', 'TD-3', '৩', 'TD3\u0000']) {
        refused(await sa1.post('districts', { code, ...NAMES }), 422, 'master_code_invalid');
      }
      for (const code of ['BR', 'IN-B', 'IN-br']) {
        refused(await sa1.post('states', { code, ...NAMES }), 422, 'master_code_invalid');
      }
      // A code that is not a text, and a body with a key that is not known.
      for (const body of [{ ...NAMES }, { code: 3, ...NAMES }, { code: 'TD3', ...NAMES, x: 1 }]) {
        refused(await sa1.post('districts', body), 400, 'bad_request');
      }
    });
  });

  it('TC-R1-107-18 the names are stored in NFC and are not trimmed', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await sa1.add('districts', {
      code: 'TD3',
      nameEn: ' Test ',
      nameBn: '\u0995\u09c7\u09be',
    });
    const names = await w.central(
      async (c) =>
        (
          await c.query<{ name_en: string; name_bn: string }>(
            "select name_en, name_bn from district where code = 'TD3'",
          )
        ).rows,
    );
    expect(names).toEqual([{ name_en: ' Test ', name_bn: '\u0995\u09cb' }]);
  });

  it('TC-R1-107-19 a code that is there, and a repeated request', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const add = (code: string) => sa1.post('districts', { code, ...NAMES });
    await noWrite(w, async () => {
      for (const code of ['TD1', 'TD9']) refused(await add(code), 409, 'master_duplicate');
    });
    expect((await add('TD3')).status).toBe(201);
    await noWrite(w, async () => {
      refused(await add('TD3'), 409, 'master_duplicate');
    });
    expect(codesOf(await sa1.page('districts'))).toEqual(['TD1', 'TD2', 'TD3', 'TD9']);
    expect((await changeEvents(w)).map((row) => row.action)).toEqual(['master.add']);
  });

  it('TC-R1-107-20 the parent', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await noWrite(w, async () => {
      for (const parent of ['TD8', 'TS11', '', 'TD1\u0000', null, undefined]) {
        refused(
          await sa1.post('subdivisions', { code: 'TS31', parent, ...NAMES }),
          422,
          'master_parent_unknown',
        );
      }
      // A district has no parent, and only a police station has a commissionerate.
      for (const [list, body] of [
        ['districts', { code: 'TD3', parent: 'TD1' }],
        ['districts', { code: 'TD3', commissionerate: '17' }],
        ['subdivisions', { code: 'TS31', parent: 'TD1', commissionerate: '17' }],
      ] as const) {
        refused(await sa1.post(list, { ...body, ...NAMES }), 400, 'bad_request');
      }
    });
  });

  it('TC-R1-107-21 an active row below an inactive parent', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const row = await sa1.add('police-stations', { code: 'TP912', parent: 'TS91' });
    expect(row).toMatchObject({ code: 'TP912', active: true, district: { code: 'TD9' } });
    expect((await sa1.detail('police-stations/TP912')).parentInactive).toBe(true);

    const { cookie } = await w.account('A1', { draft: false });
    const c = await w.capp();
    for (const code of ['TD1', 'TD2', 'TD9']) {
      const res = await c.send('get', `${MASTERS}/districts/${code}/police-stations`, { cookie });
      expect(res.text, code).not.toContain('TP912');
      if (code !== 'TD9') expect(res.status, code).toBe(200);
    }
  });

  it('TC-R1-107-22 the commissionerate of a new police station', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const add = (commissionerate: string | null) =>
      sa1.post('police-stations', { code: 'TP113', parent: 'TS11', commissionerate, ...NAMES });
    await noWrite(w, async () => {
      for (const code of ['99', '', '17\u0000']) {
        refused(await add(code), 422, 'master_commissionerate_unknown');
      }
      refused(await add('19'), 422, 'master_commissionerate_inactive');
    });
    const res = await add(null);
    expect(res.status, res.text).toBe(201);
    const stored = await w.central(
      async (c) =>
        (await c.query("select commissionerate_code from police_station where code = 'TP113'"))
          .rows as unknown[],
    );
    expect(stored).toEqual([{ commissionerate_code: null }]);
  });
});
