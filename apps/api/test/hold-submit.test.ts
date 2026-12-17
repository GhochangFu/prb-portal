// R1-68 trigger 1: the submit of a complete (fee-0) application holds it when a linked account
// already has a complete application in the same drive (design §7; A1, A2 of the test-case file).
// The hold and its audit event are in the transaction of the submit.
import { checkAuditChain } from '@prb/audit';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { draftRow, driveChanges, driveEvents, type Cand } from './submit-world.js';
import { ACCOUNTS, ZM, Z0, t1, useHoldWorld, type HoldWorld, type Row } from './hold-world.js';

const world = useHoldWorld();

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

async function idOf(w: HoldWorld, account: Cand, drive = Z0): Promise<string> {
  const row = await w.app(account, drive);
  if (row === undefined) throw new Error('no application row');
  return String(row.id);
}

// The [table_name, operation] pairs of the audit_change rows of a transaction, in order.
async function changesOf(w: HoldWorld, txid: unknown): Promise<string[][]> {
  return (await driveChanges(w, Z0))
    .filter((change) => change.txid === txid)
    .map((change) => [String(change.table_name), String(change.operation)]);
}

// A multiset difference of pairs: each pair of `more` that is not in `less`.
function minus(more: string[][], less: string[][]): string[][] {
  const left = [...less.map((pair) => pair.join(' '))];
  const result: string[][] = [];
  for (const pair of more) {
    const at = left.indexOf(pair.join(' '));
    if (at >= 0) left.splice(at, 1);
    else result.push(pair);
  }
  return result;
}

describe('the hold at the submit', () => {
  it('TC-R1-68-16 the second complete application of a linked account is held', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    w.t(0);
    ok(await w.s(a1));
    expect(await w.app(a1)).toMatchObject({
      application_no: 'TN24000001',
      state: 'submitted',
      payment_state: 'not_required',
    });
    w.t(60);
    ok(await w.s(a2));
    const row = await w.app(a2);
    expect(row).toMatchObject({
      application_no: 'TN24000002',
      state: 'held',
      payment_state: 'not_required',
      submitted_at: new Date(t1(60)),
    });
    const holds = await w.holds();
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({
      application_id: await idOf(w, a2),
      valid_application_id: await idOf(w, a1),
      trigger: 'submit',
      held_at: new Date(t1(60)),
      status: 'open',
      decided_at: null,
      decided_by: null,
      decision_reason: null,
    });
    expect((await w.app(a1))?.state).toBe('submitted');
    expect((await draftRow(w, Z0, a2.id))?.submitted_at).toEqual(new Date(t1(60)));
  });

  it('TC-R1-68-17 the hold is in the audit log in the transaction of the submit', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a5 = await w.account('A5');
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(30);
    ok(await w.s(a5));
    const plain = (await driveEvents(w, Z0, 'application.submitted')).at(-1);
    const plainChanges = await changesOf(w, plain?.txid);
    w.t(60);
    const res = await w.s(a2);
    ok(res);
    const id2 = await idOf(w, a2);
    const submitted = (await driveEvents(w, Z0, 'application.submitted')).at(-1);
    expect(submitted?.object_id).toBe(id2);
    const held = await driveEvents(w, Z0, 'application.held');
    expect(held).toHaveLength(1);
    const hold = await w.holdOf(a2);
    expect(held[0]).toMatchObject({
      txid: submitted?.txid,
      actor_role: 'system',
      actor_id: null,
      request_id: res.headers['x-request-id'],
      object_type: 'application',
      object_id: id2,
      old_value: { state: 'submitted' },
      new_value: {
        state: 'held',
        holdId: hold?.id,
        validApplicationNo: 'TN24000001',
        trigger: 'submit',
      },
    });
    const events = (await driveEvents(w, Z0)).filter((event) => event.txid === submitted?.txid);
    expect(events.map((event) => event.action).sort()).toEqual([
      'application.held',
      'application.submitted',
    ]);
    const extra = minus(await changesOf(w, submitted?.txid), plainChanges);
    expect(extra.filter(([table]) => table !== 'summary_outbox').sort()).toEqual([
      ['application', 'UPDATE'],
      ['application_hold', 'INSERT'],
    ]);
    const update = (await driveChanges(w, Z0, 'application')).find(
      (change) => change.txid === submitted?.txid && change.operation === 'UPDATE',
    );
    expect((update?.old_row as Row).state).toBe('submitted');
    expect((update?.new_row as Row).state).toBe('held');
    const outbox = await w.pg.guardOff(driveDb(Z0), async (c) => {
      const result = await c.query<{ state: string }>(
        "select payload->>'application_state' as state from public.summary_outbox where application_id = $1::bigint order by id",
        [id2],
      );
      return result.rows.map((row) => row.state);
    });
    expect(outbox.at(-1)).toBe('held');
    await w.pg.link(driveDb(Z0));
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(Z0), table });
      expect(result, table).toMatchObject({ status: 'ok' });
    }
  });

  it('TC-R1-68-18 no link and an open entry hold nothing', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a5 = await w.account('A5');
    const before = await w.counts(Z0);
    ok(await w.s(a1));
    const first = await w.counts(Z0);
    await w.entry(a1, a2);
    w.t(60);
    ok(await w.s(a5));
    const second = await w.counts(Z0);
    ok(await w.s(a2));
    const third = await w.counts(Z0);
    expect((await w.app(a5))?.state).toBe('submitted');
    expect((await w.app(a2))?.state).toBe('submitted');
    expect(await w.holds()).toEqual([]);
    expect(await driveEvents(w, Z0, 'application.held')).toEqual([]);
    const step = (a: typeof before, b: typeof before) => ({
      events: b.events - a.events,
      changes: b.changes - a.changes,
    });
    expect(step(first, second)).toEqual(step(before, first));
    expect(step(second, third)).toEqual(step(before, first));
  });

  it('TC-R1-68-19 a draft of the linked account does not count: the first complete application is first', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    ok(await w.s(a2));
    expect((await w.app(a2))?.state).toBe('submitted');
    expect(await w.holds()).toEqual([]);
    w.t(60);
    ok(await w.s(a1));
    expect((await w.app(a1))?.state).toBe('held');
    expect((await w.holdOf(a1))?.valid_application_id).toBe(await idOf(w, a2));
  });

  it('TC-R1-68-20 an application with a fee that is not paid holds no other application', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    await w.seedApp(a1, Z0, 'submitted', 'pending', t1(0));
    const row1 = await w.app(a1);
    w.t(60);
    ok(await w.s(a2));
    expect(await w.app(a2)).toMatchObject({ state: 'submitted', payment_state: 'not_required' });
    expect(await w.holds()).toEqual([]);
    expect(await w.app(a1)).toEqual(row1);
  });

  it('TC-R1-68-21 an application in another drive is not counted', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    await w.seedApp(a1, ZM, 'submitted', 'not_required', t1(0));
    const before = await w.counts(ZM);
    w.t(60);
    ok(await w.s(a2));
    expect((await w.app(a2))?.state).toBe('submitted');
    expect(await w.holds(Z0)).toEqual([]);
    expect(await w.holds(ZM)).toEqual([]);
    expect(await w.counts(ZM)).toEqual(before);
  });

  it('TC-R1-68-22 only a confirmed active link holds: a refused pair, an open pair and an unlinked pair do not', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    const a4 = await w.account('A4');
    ok(await w.s(a1));
    await w.refuse(a1, a2);
    await w.entry(a1, a3);
    await w.link(a1, a4);
    await w.unlink(a1, a4);
    w.t(60);
    for (const account of [a2, a3, a4]) {
      ok(await w.s(account));
      expect((await w.app(account))?.state).toBe('submitted');
    }
    expect(await w.holds()).toEqual([]);
    for (const account of [a2, a3, a4]) {
      const name = (await w.app(account))?.name;
      const expected = ACCOUNTS[account.name ?? 'A1'].name;
      expect(Buffer.isBuffer(name) ? name.toString('utf8') : name).toBe(expected);
    }
  });

  it('TC-R1-68-23 a chain of 3 accounts: both later applications are held against the first', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    await w.entry(a1, a3);
    await w.link(a1, a2);
    await w.link(a2, a3);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a3));
    w.t(120);
    ok(await w.s(a2));
    const id1 = await idOf(w, a1);
    expect((await w.holdOf(a3))?.valid_application_id).toBe(id1);
    expect((await w.holdOf(a2))?.valid_application_id).toBe(id1);
    expect((await w.app(a1))?.state).toBe('submitted');
    const held = await driveEvents(w, Z0, 'application.held');
    expect(held).toHaveLength(2);
    for (const event of held) {
      expect((event.new_value as Row).validApplicationNo).toBe('TN24000001');
    }
  });

  it('TC-R1-68-24 a held application of a linked account stays as it is', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    await w.link(a1, a2);
    await w.link(a2, a3);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    const hold2 = await w.holdOf(a2);
    expect(hold2?.status).toBe('open');
    w.t(120);
    ok(await w.s(a3));
    expect((await w.holdOf(a3))?.valid_application_id).toBe(await idOf(w, a1));
    expect(await w.holdOf(a2)).toEqual(hold2);
  });

  it('TC-R1-68-25 a cancelled application is not complete', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    await w.seedApp(a1, Z0, 'cancelled', 'not_required', t1(0));
    w.t(60);
    ok(await w.s(a2));
    expect((await w.app(a2))?.state).toBe('submitted');
    expect(await w.holds()).toEqual([]);
  });

  it('TC-R1-68-27 a paid application is complete, and the hold does not change the payment state', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    const seeded = await w.seedApp(a1, Z0, 'submitted', 'paid', t1(0));
    w.t(60);
    ok(await w.s(a2));
    expect(await w.app(a2)).toMatchObject({
      state: 'held',
      payment_state: 'not_required',
      fee: '0.00',
    });
    expect((await w.holdOf(a2))?.valid_application_id).toBe(seeded.id);
  });

  it('TC-R1-68-28 a repeated submit and 2 submits at the same time write nothing', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    const before = await w.counts(Z0);
    ok(await w.s(a2));
    const both = await Promise.all([w.s(a2), w.s(a2)]);
    for (const res of both) ok(res);
    expect(await w.holds()).toHaveLength(1);
    const rows = await w.pg.guardOff(driveDb(Z0), async (c) => {
      const result = await c.query<Row>(
        'select id from public.application where candidate_id = $1',
        [a2.id],
      );
      return result.rows;
    });
    expect(rows).toHaveLength(1);
    expect(await w.counts(Z0)).toEqual(before);
  });

  it('TC-R1-68-84 lead review N1: the submit time is taken after the lock of the rule, so a linked application that committed first stays valid', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    // Another transaction holds the rule key (7269, 1) of the drive database.
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = (): void => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = w.pg.guardOff(driveDb(Z0), async (c) => {
      await c.query('select pg_catalog.pg_advisory_lock(7269, 1)');
      locked();
      await released;
      await c.query('select pg_catalog.pg_advisory_unlock(7269, 1)');
    });
    await isLocked;
    w.t(0);
    const first = w.s(a1);
    // S(A1) waits for the rule key.
    await expect
      .poll(
        () =>
          w.pg.guardOff(driveDb(Z0), async (c) => {
            const result = await c.query<Row>(
              `select count(*)::int as n from pg_catalog.pg_locks
                where locktype = 'advisory' and classid = 7269 and objid = 1 and not granted`,
            );
            return result.rows[0]?.n;
          }),
        { timeout: 20_000 },
      )
      .toBe(1);
    // A2 completes its application at T1+60 and commits first (the rule ran with no other
    // complete application: A2 is valid).
    w.t(60);
    const valid = await w.seedApp(a2, Z0, 'submitted', 'not_required', t1(60));
    release();
    await holder;
    ok(await first);
    expect(await w.app(a2)).toMatchObject({ state: 'submitted' });
    expect(await w.app(a1)).toMatchObject({ state: 'held', submitted_at: new Date(t1(60)) });
    expect(await w.holdOf(a1)).toMatchObject({
      valid_application_id: valid.id,
      trigger: 'submit',
      status: 'open',
    });
    expect(await w.holdOf(a2)).toBeUndefined();
  });
});
