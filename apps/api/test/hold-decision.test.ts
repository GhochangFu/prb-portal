// R1-68 (design §7 "for a decision by the PRB admin"; assumption A3 of the test-case file): the
// decision of a hold by a PRB admin or a super admin: release (the application is valid again) or
// cancel (the application is cancelled), each with a reason. The hold row, the application row and
// the audit event are 1 transaction in the drive database. A decided or lifted hold cannot be
// decided (409).
import { randomUUID } from 'node:crypto';
import { checkAuditChain } from '@prb/audit';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AFTER, driveChanges, driveEvents, setClock } from './submit-world.js';
import {
  RB,
  RD,
  Z0,
  ZM,
  hd,
  hg,
  plain,
  t1,
  useHoldWorld,
  type HoldAccount,
  type HoldWorld,
  type Row,
} from './hold-world.js';
import { useStaffLocks } from './staff-lock-world.js';

const world = useHoldWorld();
const locks = useStaffLocks();
const ROUNDS_63 = 20;
const ROUNDS_64 = 5; // plan edit E5

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

function refused(res: request.Response, status: number, error: string): void {
  expect(res.status, res.text).toBe(status);
  expect((res.body as { error: string }).error).toBe(error);
  plain(res);
}

async function idOf(w: HoldWorld, account: HoldAccount): Promise<string> {
  const row = await w.app(account);
  if (row === undefined) throw new Error('no application row');
  return String(row.id);
}

async function holdById(w: HoldWorld, id: string, drive = Z0): Promise<Row | undefined> {
  return (await w.holds(drive)).find((row) => row.id === id);
}

async function appById(w: HoldWorld, id: string, drive = Z0): Promise<Row | undefined> {
  return withAdmin(w.pg, driveDb(drive), async (c) => {
    const result = await c.query<Row>(
      'select id::text as id, state, payment_state from public.application where id = $1::bigint',
      [id],
    );
    return result.rows[0];
  });
}

// The [table_name, operation] pairs of a transaction of Z0 without summary_outbox, sorted.
async function changesOf(w: HoldWorld, txid: unknown): Promise<string[][]> {
  return (await driveChanges(w, Z0))
    .filter((change) => change.txid === txid && change.table_name !== 'summary_outbox')
    .map((change) => [String(change.table_name), String(change.operation)])
    .sort();
}

// The application_state of the outbox rows of an application, in order.
async function outboxStates(w: HoldWorld, applicationId: string): Promise<string[]> {
  return withAdmin(w.pg, driveDb(Z0), async (c) => {
    const result = await c.query<{ state: string }>(
      "select payload->>'application_state' as state from public.summary_outbox where application_id = $1::bigint order by id",
      [applicationId],
    );
    return result.rows.map((row) => row.state);
  });
}

describe('the decision of a hold', () => {
  it('TC-R1-68-56 a release makes the application valid again and is in the audit log', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    w.t(900);
    const { m, seeded, cookie } = await w.staff('PA1');
    const id2 = await idOf(w, a2);
    const outboxBefore = await outboxStates(w, id2);

    const res = await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie });
    ok(res);
    expect(res.body).toStrictEqual({
      id: h2,
      decision: 'release',
      state: 'submitted',
      decidedAt: '2024-03-10T06:45:00.000Z',
    });
    expect(await w.holdOf(a2)).toMatchObject({
      status: 'released',
      decided_at: new Date(t1(900)),
      decided_by: seeded.account.id,
      decision_reason: RD,
    });
    expect(await w.app(a2)).toMatchObject({ state: 'submitted', payment_state: 'not_required' });
    const events = await driveEvents(w, Z0, 'application.hold_decided');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: seeded.account.id,
      actor_role: 'prb_admin',
      object_type: 'application_hold',
      object_id: h2,
      old_value: { status: 'open', state: 'held' },
      new_value: { status: 'released', state: 'submitted' },
      reason: RD,
    });
    expect(await changesOf(w, events[0]?.txid)).toEqual([
      ['application', 'UPDATE'],
      ['application_hold', 'UPDATE'],
    ]);
    const outbox = await outboxStates(w, id2);
    expect(outbox.slice(outboxBefore.length)).toEqual(['submitted']);
    await w.pg.link(driveDb(Z0));
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(Z0), table });
      expect(result, table).toMatchObject({ status: 'ok' });
    }
  });

  it('TC-R1-116-41 (hold) a staff lock of the account does not stop the decision', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    await locks.lock(w, a2.id);
    const { m, cookie } = await w.staff('PA1');
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    expect(await w.holdOf(a2)).toMatchObject({ status: 'released' });
    expect(await w.app(a2)).toMatchObject({ state: 'submitted' });
  });

  it('TC-R1-117-22 (drive) a decision has the database login prb_admin in the audit tables of the drive', async () => {
    const w = world();
    const { h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    const events = await driveEvents(w, Z0, 'application.hold_decided');
    expect(events.map((event) => event.db_user)).toEqual(['prb_admin']);
    const changes = (await driveChanges(w, Z0)).filter((c) => c.txid === events[0]?.txid);
    expect(changes.length).toBeGreaterThanOrEqual(2);
    for (const change of changes) expect(change.db_user).toBe('prb_admin');
  });

  it('TC-R1-68-57 a cancel sets the application cancelled', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    const a1Before = await w.app(a1);
    const id2 = await idOf(w, a2);
    const outboxBefore = await outboxStates(w, id2);
    const { m, seeded, cookie } = await w.staff('SA1');

    const res = await hd(m, Z0, h2, { decision: 'cancel', reason: RD }, { cookie });
    ok(res);
    expect(res.body).toStrictEqual({
      id: h2,
      decision: 'cancel',
      state: 'cancelled',
      decidedAt: new Date(t1(60)).toISOString(),
    });
    expect(await w.holdOf(a2)).toMatchObject({
      status: 'cancelled',
      decided_by: seeded.account.id,
      decision_reason: RD,
    });
    expect(await w.app(a2)).toMatchObject({ state: 'cancelled', payment_state: 'not_required' });
    const events = await driveEvents(w, Z0, 'application.hold_decided');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: seeded.account.id,
      actor_role: 'super_admin',
      old_value: { status: 'open', state: 'held' },
      new_value: { status: 'cancelled', state: 'cancelled' },
      reason: RD,
    });
    expect(await changesOf(w, events[0]?.txid)).toEqual([
      ['application', 'UPDATE'],
      ['application_hold', 'UPDATE'],
    ]);
    expect((await outboxStates(w, id2)).slice(outboxBefore.length)).toEqual(['cancelled']);
    expect(await w.app(a1)).toEqual(a1Before);
  });

  it('TC-R1-68-58 the body is a closed list', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    const holdBefore = await w.holdOf(a2);
    const appBefore = await w.app(a2);

    const bodies: unknown[] = [
      { reason: RD },
      { decision: null, reason: RD },
      { decision: '', reason: RD },
      { decision: 'RELEASE', reason: RD },
      { decision: 'release ', reason: RD },
      { decision: 'submitted', reason: RD },
      { decision: 'lift', reason: RD },
      { decision: 1, reason: RD },
      { decision: ['release'], reason: RD },
    ];
    for (const body of bodies) {
      refused(await hd(m, Z0, h2, body, { cookie }), 400, 'bad_request');
    }
    // (j) a body that is not JSON.
    refused(
      await hd(m, Z0, h2, '{"decision":', {
        cookie,
        headers: { 'Content-Type': 'application/json' },
      }),
      400,
      'bad_request',
    );
    for (const body of [
      { decision: 'release' },
      { decision: 'release', reason: null },
      { decision: 'release', reason: '' },
      { decision: 'release', reason: '   ' },
      { decision: 'release', reason: '\t\n ' },
    ]) {
      refused(await hd(m, Z0, h2, body, { cookie }), 422, 'reason_required');
    }
    expect(await w.holdOf(a2)).toEqual(holdBefore);
    expect(await w.app(a2)).toEqual(appBefore);
    expect(await driveEvents(w, Z0, 'application.hold_decided')).toHaveLength(0);
  });

  it('TC-R1-68-59 the reason: 1 to 1000 code points, Bengali text, and SQL text as data', async () => {
    const w = world();
    const g = [];
    for (let n = 1; n <= 6; n += 1) g.push(await w.seedHold({ heldAt: t1(n * 10) }));
    const { m, cookie } = await w.staff('PA1');
    const reasons = [
      'x',
      'a'.repeat(1000),
      'কি'.repeat(500),
      RB,
      "x'); DROP TABLE application_hold;--",
    ];
    for (const [n, reason] of reasons.entries()) {
      const hold = g[n];
      if (hold === undefined) throw new Error('no hold');
      ok(await hd(m, Z0, hold.id, { decision: 'release', reason }, { cookie }));
      const row = await holdById(w, hold.id);
      expect(Buffer.from(String(row?.decision_reason), 'utf8')).toStrictEqual(
        Buffer.from(reason, 'utf8'),
      );
      const event = (await driveEvents(w, Z0, 'application.hold_decided')).find(
        (one) => one.object_id === hold.id,
      );
      expect(Buffer.from(String(event?.reason), 'utf8')).toStrictEqual(Buffer.from(reason, 'utf8'));
    }
    const exists = await withAdmin(w.pg, driveDb(Z0), async (c) => {
      const result = await c.query<{ name: string | null }>(
        "select to_regclass('public.application_hold')::text as name",
      );
      return result.rows[0]?.name;
    });
    expect(exists).toBe('application_hold');
    const g6 = g[5]?.id ?? '';
    for (const reason of ['a'.repeat(1001), 'কি'.repeat(501)]) {
      refused(
        await hd(m, Z0, g6, { decision: 'release', reason }, { cookie }),
        422,
        'reason_too_long',
      );
    }
    refused(
      await hd(m, Z0, g6, { decision: 'release', reason: 'a'.repeat(4001) }, { cookie }),
      400,
      'bad_request',
    );
    expect((await holdById(w, g6))?.status).toBe('open');
  });

  it('TC-R1-68-60 a hold ID that is not a hold of this drive', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const h4 = (await w.seedHold({ heldAt: t1(30), drive: ZM })).id;
    const { m, cookie } = await w.staff('PA1');
    const before = { z0: await w.counts(Z0), zm: await w.counts(ZM) };

    for (const id of [randomUUID(), h4, a2.id]) {
      refused(
        await hd(m, Z0, id, { decision: 'release', reason: RD }, { cookie }),
        404,
        'hold_not_found',
      );
      refused(await hg(m, Z0, id, { cookie }), 404, 'hold_not_found');
    }
    for (const id of ['abc', encodeURIComponent("1' OR '1'='1"), await idOf(w, a2)]) {
      const decided = await hd(m, Z0, id, { decision: 'release', reason: RD }, { cookie });
      refused(decided, 400, 'bad_request');
      expect(decided.text).not.toMatch(/ OR |'|\bselect\b/i);
      const read = await hg(m, Z0, id, { cookie });
      refused(read, 400, 'bad_request');
      expect(read.text).not.toMatch(/ OR |'|\bselect\b/i);
    }
    expect((await holdById(w, h4, ZM))?.status).toBe('open');
    expect((await holdById(w, h2))?.status).toBe('open');
    expect(await w.counts(Z0)).toEqual(before.z0);
    expect(await w.counts(ZM)).toEqual(before.zm);
  });

  it('TC-R1-68-61 a decided hold and a lifted hold cannot be decided', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const pa1 = await w.staff('PA1');
    ok(await hd(pa1.m, Z0, h2, { decision: 'release', reason: RD }, { cookie: pa1.cookie }));
    const a3 = await w.account('A3');
    const a4 = await w.account('A4');
    await w.link(a3, a4);
    w.t(120);
    ok(await w.s(a3));
    w.t(180);
    ok(await w.s(a4));
    expect((await w.app(a4))?.state).toBe('held');
    await w.unlink(a3, a4);
    const h4 = String((await w.holdOf(a4))?.id);
    expect((await w.holdOf(a4))?.status).toBe('lifted');
    const before = [await w.holdOf(a2), await w.holdOf(a4), await w.app(a2), await w.app(a4)];

    const sa1 = await w.staff('SA1');
    refused(
      await hd(sa1.m, Z0, h2, { decision: 'cancel', reason: RD }, { cookie: sa1.cookie }),
      409,
      'hold_already_decided',
    );
    const again = await w.staff('PA1');
    refused(
      await hd(again.m, Z0, h4, { decision: 'release', reason: RD }, { cookie: again.cookie }),
      409,
      'hold_already_decided',
    );
    expect([await w.holdOf(a2), await w.holdOf(a4), await w.app(a2), await w.app(a4)]).toEqual(
      before,
    );
    expect(await w.holdOf(a2)).toMatchObject({
      status: 'released',
      decided_by: pa1.seeded.account.id,
    });
    expect((await w.app(a2))?.state).toBe('submitted');
    expect((await w.app(a4))?.state).toBe('submitted');
  });

  it('TC-R1-68-62 a repeated decision', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    w.t(900);
    const { m, cookie } = await w.staff('PA1');
    const outboxBefore = await outboxStates(w, await idOf(w, a2));
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    refused(
      await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }),
      409,
      'hold_already_decided',
    );
    expect((await w.holdOf(a2))?.decided_at).toEqual(new Date(t1(900)));
    expect(await driveEvents(w, Z0, 'application.hold_decided')).toHaveLength(1);
    expect((await outboxStates(w, await idOf(w, a2))).slice(outboxBefore.length)).toEqual([
      'submitted',
    ]);
  });

  it('TC-R1-68-63 2 decisions at the same time on 1 hold', async () => {
    const w = world();
    const pa1 = await w.staff('PA1');
    const pa3 = await w.staff('PA3');
    for (let round = 0; round < ROUNDS_63; round += 1) {
      const hold = await w.seedHold({ heldAt: t1(round + 1) });
      const answers = await Promise.all([
        hd(pa1.m, Z0, hold.id, { decision: 'release', reason: RD }, { cookie: pa1.cookie }),
        hd(
          pa3.m,
          Z0,
          hold.id,
          { decision: 'cancel', reason: 'Wrong application' },
          { cookie: pa3.cookie },
        ),
      ]);
      const label = `round ${String(round)}`;
      expect(answers.map((res) => res.status).sort(), label).toEqual([200, 409]);
      const loser = answers.find((res) => res.status === 409);
      expect((loser?.body as { error: string }).error).toBe('hold_already_decided');
      const winner = answers[0].status === 200 ? 0 : 1;
      const row = await holdById(w, hold.id);
      const application = await appById(w, hold.held.id);
      const events = (await driveEvents(w, Z0, 'application.hold_decided')).filter(
        (event) => event.object_id === hold.id,
      );
      expect(events, label).toHaveLength(1);
      if (winner === 0) {
        expect(row?.status).toBe('released');
        expect(application?.state).toBe('submitted');
        expect(events[0]?.actor_id).toBe(pa1.seeded.account.id);
      } else {
        expect(row?.status).toBe('cancelled');
        expect(application?.state).toBe('cancelled');
        expect(events[0]?.actor_id).toBe(pa3.seeded.account.id);
      }
    }
  });

  it('TC-R1-68-64 a decision and the lift at the same time', async () => {
    const w = world();
    for (let round = 0; round < ROUNDS_64; round += 1) {
      const [x, y] = await w.pair();
      await w.link(x, y);
      ok(await w.s(x));
      ok(await w.s(y));
      const hold = await w.holdOf(y);
      expect(hold?.status).toBe('open');
      const holdId = String(hold?.id);
      const { m, cookie } = await w.staff('PA1');
      const [decided] = await Promise.all([
        hd(m, Z0, holdId, { decision: 'cancel', reason: RD }, { cookie }),
        w.unlink(x, y),
      ]);
      await w.settle68();
      const label = `round ${String(round)}`;
      const row = await holdById(w, holdId);
      const decidedEvents = (await driveEvents(w, Z0, 'application.hold_decided')).filter(
        (event) => event.object_id === holdId,
      );
      const liftedEvents = (await driveEvents(w, Z0, 'application.hold_lifted')).filter(
        (event) => event.object_id === holdId,
      );
      if (decided.status === 200) {
        expect(row?.status, label).toBe('cancelled');
        expect((await w.app(y))?.state, label).toBe('cancelled');
        expect(liftedEvents, label).toHaveLength(0);
        expect(decidedEvents, label).toHaveLength(1);
      } else {
        refused(decided, 409, 'hold_already_decided');
        expect(row?.status, label).toBe('lifted');
        expect((await w.app(y))?.state, label).toBe('submitted');
        expect(decidedEvents, label).toHaveLength(0);
        expect(liftedEvents, label).toHaveLength(1);
      }
      for (const work of await w.holdWork()) expect(work.processed_at, label).not.toBeNull();
    }
    expect(w.workerLog.text()).not.toContain('hold_check_failed');
  });

  it('TC-R1-68-65 the browser cannot name a state, an application or the staff member', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    const { m, seeded, cookie } = await w.staff('PA1');
    const sa1 = await w.seedStaff('SA1');
    const holdBefore = await w.holdOf(a2);
    const a1Before = await w.app(a1);
    for (const extra of [
      { state: 'submitted' },
      { applicationId: await idOf(w, a1) },
      { decidedBy: sa1.seeded.account.id },
      { validApplicationId: await idOf(w, a2) },
    ]) {
      refused(
        await hd(m, Z0, h2, { decision: 'release', reason: RD, ...extra }, { cookie }),
        400,
        'bad_request',
      );
      expect(await w.holdOf(a2)).toEqual(holdBefore);
      expect(await w.app(a1)).toEqual(a1Before);
    }
    ok(
      await hd(
        m,
        Z0,
        h2,
        { decision: 'release', reason: RD },
        { cookie, headers: { 'X-Staff-Id': sa1.seeded.account.id } },
      ),
    );
    expect((await w.holdOf(a2))?.decided_by).toBe(seeded.account.id);
    const events = await driveEvents(w, Z0, 'application.hold_decided');
    expect(events[0]?.actor_id).toBe(seeded.account.id);
  });

  it('TC-R1-68-66 a decision after the close of the window', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    setClock(w, new Date(Date.parse(AFTER) + 30 * 86_400_000).toISOString());
    const { m, cookie } = await w.staff('PA1');
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    expect((await w.app(a2))?.state).toBe('submitted');
  });

  it('TC-R1-68-26 a released application stays valid and still counts for the others', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    await w.link(a1, a2);
    await w.link(a2, a3);
    w.t(0);
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    const h2 = String((await w.holdOf(a2))?.id);
    const { m, cookie } = await w.staff('PA1');
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    w.t(120);
    ok(await w.s(a3));
    await w.settle68();

    expect((await w.app(a3))?.state).toBe('held');
    expect((await w.holdOf(a3))?.valid_application_id).toBe(await idOf(w, a1));
    expect((await w.app(a2))?.state).toBe('submitted');
    expect((await w.holdOf(a2))?.status).toBe('released');
    const id2 = await idOf(w, a2);
    expect((await w.holds()).filter((row) => row.application_id === id2)).toHaveLength(1);
  });

  it('TC-R1-68-71 after a release, a re-check never holds the application again', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    ok(await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie }));
    const a3 = await w.account('A3');
    w.t(30);
    ok(await w.s(a3));
    await w.entry(a2, a3);
    await w.link(a2, a3);
    await w.settle68();
    await w.settle68();

    expect((await w.app(a2))?.state).toBe('submitted');
    const id2 = await idOf(w, a2);
    expect((await w.holds()).filter((row) => row.application_id === id2)).toHaveLength(1);
    expect((await w.app(a3))?.state).toBe('held');
    expect((await w.holdOf(a3))?.valid_application_id).toBe(await idOf(w, a1));
  });
});
