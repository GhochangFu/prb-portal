// The audit of the dashboard reads (R1-24, design §14 point 1): each read writes 1 audit_event
// with the actor context and no audit_change row.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { describe, expect, it } from 'vitest';
import { DRIVES, seedST, stats, useDashboardWorld } from './dashboard-world.js';
import { IPA, expectActor } from './staff-world.js';

const world = useDashboardWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];

describe('the audit of the dashboard reads', () => {
  it('TC-R1-24-46 each read writes 1 audit event and no change row', async () => {
    const w = world();
    await seedST(w);
    const pa1 = await w.signedIn('PA1');
    const m = pa1.m;
    const before = await w.auditCounts();
    const watermark = (await w.auditEvents()).length;

    const list = await m.send('get', DRIVES, { cookie: pa1.cookie, ip: IPA });
    expect(list.status).toBe(200);
    const read = await m.send('get', stats('kpsi26'), { cookie: pa1.cookie, ip: IPA });
    expect(read.status).toBe(200);

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(2);
    expect(after.change - before.change).toBe(0);
    const [first, second] = (await w.auditEvents()).slice(watermark);
    if (first === undefined || second === undefined) throw new Error('no audit events');
    expect(first).toMatchObject({
      action: 'dashboard.drive_list_read',
      object_type: 'drive',
      object_id: null,
    });
    expect(second).toMatchObject({
      action: 'dashboard.statistics_read',
      object_type: 'drive',
      object_id: 'kpsi26',
    });
    expectActor(first, pa1.seeded.account, IPA, list);
    expectActor(second, pa1.seeded.account, IPA, read);

    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });
});
