// R1-107 (lead decision L4): a new system, before the first `masters load`.
import { describe, expect, it } from 'vitest';
import { NAMES, noWrite, reader, refused, useMasterWorld } from './master-data-world.js';

const world = useMasterWorld();

describe('the master data with empty tables', () => {
  it('TC-R1-107-66 the first row is West Bengal', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await w.pg.guardOff('prb_central', async (c) => {
      await c.query('delete from public.candidate_profile');
      await c.query('delete from public.police_station');
      await c.query('delete from public.subdivision');
      await c.query('delete from public.district');
      await c.query('delete from public.commissionerate');
      await c.query('delete from public.state');
    });
    expect(await sa1.page('states')).toEqual({ items: [], nextCursor: null, total: 0 });
    await noWrite(w, async () => {
      refused(await sa1.get('export'), 409, 'master_wb_required');
      const res = await sa1.post('districts', { code: 'TD3', ...NAMES });
      refused(res, 409, 'master_wb_required');
    });
    const row = await sa1.add('states', {
      code: 'IN-WB',
      nameEn: 'West Bengal',
      nameBn: 'পশ্চিমবঙ্গ',
    });
    expect(row.active).toBe(true);
    const file = await sa1.get('export');
    expect(file.status, file.text).toBe(200);
    expect(file.text).toContain('IN-WB');
  });
});
