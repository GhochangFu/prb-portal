// R1-107 (planner decision P13): the answer of the export of the master data.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { masterEvents, reader, refused, useMasterWorld } from './master-data-world.js';
import { eventsOf } from './staff-world.js';

const world = useMasterWorld();
const LOG = 'master_data_admin_error';

describe('the export of the master data', () => {
  it('TC-R1-107-55 the file has the headers, readable Bengali names and the same bytes each time', async () => {
    const w = world();
    const pa1 = await reader(w);
    const first = await pa1.get('export');
    const second = await pa1.get('export');
    for (const res of [first, second]) {
      expect(res.status, res.text).toBe(200);
      expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
      // The clock of the world is T1.
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="masters-20240310T063000Z.json"',
      );
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
    expect(second.text).toBe(first.text);
    expect(first.text).toContain('পশ্চিমবঙ্গ');
    expect(first.text).not.toMatch(/\\u[0-9a-f]{4}/i);
    const [event] = await masterEvents(w);
    expect(event?.new_value).toMatchObject({
      sha256: createHash('sha256').update(first.text, 'utf8').digest('hex'),
    });
    // The loader reads the file and finds no change.
    expect(await w.loadFile(first.text)).toStrictEqual({ inserted: 0, updated: 0, unchanged: 21 });
  });

  it('TC-R1-107-55 (refused) a state of the tables that the loader refuses does not go out', async () => {
    const w = world();
    const pa1 = await reader(w);
    const set = (table: 'state' | 'commissionerate', code: string, active: boolean) =>
      w.pg.guardOff('prb_central', async (c) => {
        if (table === 'state') {
          await c.query('update public.state set active = $2 where code = $1', [code, active]);
        } else {
          await c.query('update public.commissionerate set active = $2 where code = $1', [
            code,
            active,
          ]);
        }
      });
    await set('state', 'IN-WB', false);
    refused(await pa1.get('export'), 409, 'master_wb_required');
    expect(eventsOf(pa1.m, LOG)).toEqual([]);

    await set('state', 'IN-WB', true);
    await set('commissionerate', '17', false);
    const res = await pa1.get('export');
    refused(res, 500, 'internal_error');
    expect(res.headers['content-disposition']).toBeUndefined();
    const lines = eventsOf(pa1.m, LOG);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorName: 'MasterStateRefused',
      loaderCode: 'master_commissionerate_inactive',
      accountId: pa1.seeded.account.id,
      requestId: expect.any(String) as unknown,
    });
    expect(await masterEvents(w)).toEqual([]);
  });
});
