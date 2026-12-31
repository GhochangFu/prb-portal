// R1-68: the unlink of R1-50 writes 2 work rows (trigger hold_check_enqueue); the step H68 lifts
// a hold that has no reason now (A4) and moves an open hold to the new first application (A5).
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { driveEvents } from './submit-world.js';
import { RD, Z0, hd, t1, useHoldWorld, type HoldAccount, type HoldWorld } from './hold-world.js';

const world = useHoldWorld();
const CENTRAL = 'prb_central';

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

async function idOf(w: HoldWorld, account: HoldAccount): Promise<string> {
  const row = await w.app(account);
  if (row === undefined) throw new Error('no application row');
  return String(row.id);
}

async function changes(w: HoldWorld, database: string, txid: unknown): Promise<string[][]> {
  return withAdmin(w.pg, database, async (c) => {
    const result = await c.query<{ table_name: string; operation: string }>(
      'select table_name, operation from audit_change where txid = $1::bigint order by id',
      [String(txid)],
    );
    return result.rows.map((row) => [row.table_name, row.operation]);
  });
}

describe('the re-check after an unlink', () => {
  it('TC-R1-68-42 an unlink lifts the hold that has no reason', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    expect((await w.app(a2))?.state).toBe('held');
    w.t(900);
    await w.unlink(a1, a2);
    const unlinkEvent = (await w.auditEvents('duplicate.unlink')).at(-1);
    expect(
      (await changes(w, CENTRAL, unlinkEvent?.txid)).filter(
        ([table]) => table === 'hold_check_work',
      ),
    ).toEqual([
      ['hold_check_work', 'INSERT'],
      ['hold_check_work', 'INSERT'],
    ]);
    expect((await w.app(a2))?.state).toBe('submitted');
    expect(await w.holdOf(a2)).toMatchObject({
      status: 'lifted',
      decided_at: new Date(t1(900)),
      decided_by: null,
      decision_reason: null,
    });
    const lifted = await driveEvents(w, Z0, 'application.hold_lifted');
    expect(lifted).toHaveLength(1);
    expect(lifted[0]).toMatchObject({
      actor_role: 'system',
      actor_id: null,
      old_value: { status: 'open', state: 'held' },
      new_value: { status: 'lifted', state: 'submitted' },
    });
    const tx = await changes(w, driveDb(Z0), lifted[0]?.txid);
    expect(tx.filter(([table]) => table !== 'summary_outbox').sort()).toEqual([
      ['application', 'UPDATE'],
      ['application_hold', 'UPDATE'],
    ]);
    const outbox = await withAdmin(w.pg, driveDb(Z0), async (c) => {
      const result = await c.query<{ state: string }>(
        "select payload->>'application_state' as state from public.summary_outbox where application_id = $1::bigint order by id",
        [await idOf(w, a2)],
      );
      return result.rows.map((row) => row.state);
    });
    expect(outbox.slice(-2)).toEqual(['held', 'submitted']);
  });

  it('TC-R1-68-43 a pair that is still linked through other links keeps the hold', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    await w.link(a1, a2);
    await w.link(a2, a3);
    await w.link(a1, a3);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    const before = await w.counts(Z0);
    const res = await w.unlink(a1, a2);
    expect((res.body as { stillLinked: boolean }).stillLinked).toBe(true);
    expect((await w.app(a2))?.state).toBe('held');
    expect(await w.holdOf(a2)).toMatchObject({
      status: 'open',
      valid_application_id: await idOf(w, a1),
    });
    expect(await w.counts(Z0)).toEqual(before);
  });

  it('TC-R1-68-44 a chain of 3: the middle is lifted and the last hold moves', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    await w.link(a1, a2);
    await w.link(a2, a3);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    w.t(120);
    ok(await w.s(a3));
    const id1 = await idOf(w, a1);
    expect((await w.holdOf(a2))?.valid_application_id).toBe(id1);
    expect((await w.holdOf(a3))?.valid_application_id).toBe(id1);
    w.t(900);
    await w.unlink(a1, a2);
    expect((await w.app(a1))?.state).toBe('submitted');
    expect((await w.app(a2))?.state).toBe('submitted');
    expect((await w.holdOf(a2))?.status).toBe('lifted');
    expect((await w.app(a3))?.state).toBe('held');
    expect(await w.holdOf(a3)).toMatchObject({
      status: 'open',
      valid_application_id: await idOf(w, a2),
    });
    expect(await driveEvents(w, Z0, 'application.hold_lifted')).toHaveLength(1);
    const changed = await driveEvents(w, Z0, 'application.hold_changed');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({
      old_value: { validApplicationNo: 'TN240000001' },
      new_value: { validApplicationNo: 'TN240000002' },
    });
  });

  it('TC-R1-68-45 a decided hold does not change at the unlink', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    const a4 = await w.account('A4');
    await w.link(a1, a2);
    await w.link(a3, a4);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    w.t(120);
    ok(await w.s(a3));
    w.t(180);
    ok(await w.s(a4));
    const { m, cookie } = await w.staff('PA1');
    const h2 = String((await w.holdOf(a2))?.id);
    const h4 = String((await w.holdOf(a4))?.id);
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    ok(await hd(m, Z0, h4, { decision: 'cancel', reason: RD }, { cookie }));

    await w.unlink(a1, a2);
    await w.unlink(a3, a4);
    await w.settle68();

    expect((await w.holdOf(a2))?.status).toBe('released');
    expect((await w.app(a2))?.state).toBe('submitted');
    expect((await w.holdOf(a4))?.status).toBe('cancelled');
    expect((await w.app(a4))?.state).toBe('cancelled');
    expect(await driveEvents(w, Z0, 'application.hold_lifted')).toHaveLength(0);
  });

  it('TC-R1-68-46 a lifted application is held again by a new link', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    w.t(-60);
    ok(await w.s(a3));
    w.t(0);
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    w.t(900);
    await w.unlink(a1, a2);
    expect((await w.holdOf(a2))?.status).toBe('lifted');
    await w.entry(a2, a3);
    w.t(1000);
    await w.link(a2, a3);
    const id2 = await idOf(w, a2);
    const rows = (await w.holds()).filter((row) => row.application_id === id2);
    expect(rows.map((row) => row.status)).toEqual(['lifted', 'open']);
    expect(rows[1]).toMatchObject({ trigger: 'link', valid_application_id: await idOf(w, a3) });
    expect((await w.app(a2))?.state).toBe('held');
  });
});
