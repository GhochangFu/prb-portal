// R1-68: the store of application_hold and the rule in a drive database (planner decisions D3 to
// D6). Each rule call runs in withAuditContext (actor system) after the account keys and the rule
// key. The package tests of the test cases have the mark "(rule)".
import { randomUUID } from 'node:crypto';
import { withAudit, withAuditContext } from '@prb/audit';
import { decideEntry, insertEntries, insertLink, pairOf } from '@prb/duplicates';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HOLD_ACCOUNT_LOCK, HOLD_RULE_LOCK, lockAccounts, lockRule } from '../src/store.js';
import {
  NO_HOLD_CHANGE,
  applyHoldRule,
  decideHold,
  holdCheckOfAccount,
  type HoldRuleResult,
} from '../src/rule.js';
import {
  DRIVE,
  SEED_CONTEXT,
  SYSTEM,
  adminRows,
  at,
  insertAppIn,
  resetHoldsWorld,
  seedAccount,
  seedApp,
  seedHold,
  seedStaff,
  startHoldsWorld,
  type HoldsWorld,
  type SeededApp,
} from './support/world.js';

type Row = Record<string, unknown>;

let world: HoldsWorld;

beforeAll(async () => {
  world = await startHoldsWorld();
});

beforeEach(async () => {
  await resetHoldsWorld(world);
});

afterAll(async () => {
  await world.pg.stop();
});

// The rule in 1 transaction of the drive: the account keys, the rule key, then applyHoldRule.
function rule(
  accountIds: readonly string[],
  trigger: 'submit' | 'link',
  now: Date,
  requestId: string | null = 'req-1',
): Promise<HoldRuleResult> {
  return withAuditContext(world.drive, SYSTEM, async (trx) => {
    await lockAccounts(trx, accountIds);
    await lockRule(trx);
    return applyHoldRule(trx, { accountIds, trigger, now, requestId });
  });
}

async function appRow(id: string): Promise<Row | undefined> {
  const rows = await adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select id::text as id, state, payment_state, fee::text as fee from application where id = $1',
      [id],
    ),
  );
  return rows[0];
}

async function holdRows(): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select id::text as id, application_id::text as application_id, valid_application_id::text as valid_application_id, trigger, held_at, status, decided_at, decided_by::text as decided_by, decision_reason from application_hold order by held_at, id',
    ),
  );
}

interface Counts {
  event: number;
  change: number;
  outbox: number;
}

async function counts(): Promise<Counts> {
  const rows = await adminRows(world, DRIVE, (admin) =>
    admin.query<Counts>(
      'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change, (select count(*) from summary_outbox)::int as outbox',
    ),
  );
  return rows[0] ?? { event: -1, change: -1, outbox: -1 };
}

async function maxIds(): Promise<Counts> {
  const rows = await adminRows(world, DRIVE, (admin) =>
    admin.query<Counts>(
      'select (select coalesce(max(id), 0) from audit_event)::int as event, (select coalesce(max(id), 0) from audit_change)::int as change, (select coalesce(max(id), 0) from summary_outbox)::int as outbox',
    ),
  );
  return rows[0] ?? { event: -1, change: -1, outbox: -1 };
}

async function eventsAfter(from: Counts): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select txid::text as txid, actor_id, actor_role, ip, action, object_type, object_id, old_value, new_value, request_id from audit_event where id > $1 order by id',
      [from.event],
    ),
  );
}

async function changesAfter(from: Counts): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select txid::text as txid, table_name, operation from audit_change where id > $1 order by id',
      [from.change],
    ),
  );
}

async function outboxAfter(from: Counts): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      "select application_id::text as application_id, payload ->> 'application_state' as application_state from summary_outbox where id > $1 order by id",
      [from.outbox],
    ),
  );
}

// 2 accounts with 1 complete application each, at T1 and T1+60.
async function pair(): Promise<{ a1: string; a2: string; r1: SeededApp; r2: SeededApp }> {
  const a1 = await seedAccount(world);
  const a2 = await seedAccount(world);
  const r1 = await seedApp(world, a1, 'submitted', 'not_required', at(0));
  const r2 = await seedApp(world, a2, 'submitted', 'not_required', at(60));
  return { a1, a2, r1, r2 };
}

// A confirmed duplicate entry and its link of the 2 accounts (central, the store of R1-08).
async function link(x: string, y: string, staff: string): Promise<void> {
  const entryId = randomUUID();
  const { accountA, accountB } = pairOf(x, y);
  await withAudit(world.central, SEED_CONTEXT, async (trx) => {
    await insertEntries(trx, {
      rows: [
        {
          id: entryId,
          accountA,
          accountB,
          score: 95,
          fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
        },
      ],
      now: at(0),
    });
    await decideEntry(trx, {
      id: entryId,
      decision: 'duplicate',
      decidedBy: staff,
      reason: 'Same person',
      now: at(1),
    });
    await insertLink(trx, {
      id: randomUUID(),
      accountA,
      accountB,
      entryId,
      linkedBy: staff,
      reason: 'Same person',
      now: at(1),
    });
  });
}

describe('the rule in a drive database', () => {
  it('TC-R1-68-16 (rule) the later application gets the state held and 1 open hold row', async () => {
    const { a1, a2, r1, r2 } = await pair();
    const result = await rule([a1, a2], 'submit', at(60));
    expect(await appRow(r2.id)).toMatchObject({
      state: 'held',
      payment_state: 'not_required',
      fee: '0.00',
    });
    expect(await appRow(r1.id)).toMatchObject({ state: 'submitted' });
    const holds = await holdRows();
    expect(holds).toStrictEqual([
      {
        id: holds[0]?.id,
        application_id: r2.id,
        valid_application_id: r1.id,
        trigger: 'submit',
        held_at: at(60),
        status: 'open',
        decided_at: null,
        decided_by: null,
        decision_reason: null,
      },
    ]);
    expect(result).toStrictEqual({
      held: [{ holdId: holds[0]?.id, applicationId: r2.id, trigger: 'submit' }],
      lifted: [],
      moved: [],
    });
  });

  it('TC-R1-68-17 (rule) the hold writes 1 event application.held, 2 change rows and 1 outbox row in 1 txid', async () => {
    const { a1, a2, r1, r2 } = await pair();
    const from = await maxIds();
    const result = await rule([a1, a2], 'submit', at(60));
    const holdId = result.held[0]?.holdId;
    const events = await eventsAfter(from);
    expect(events).toStrictEqual([
      {
        txid: events[0]?.txid,
        actor_id: null,
        actor_role: 'system',
        ip: null,
        action: 'application.held',
        object_type: 'application',
        object_id: r2.id,
        old_value: { state: 'submitted' },
        new_value: {
          state: 'held',
          holdId,
          validApplicationNo: r1.applicationNo,
          trigger: 'submit',
        },
        request_id: 'req-1',
      },
    ]);
    const changes = await changesAfter(from);
    expect(changes.every((c) => c.txid === events[0]?.txid)).toBe(true);
    expect(
      changes
        .filter((c) => c.table_name !== 'summary_outbox')
        .map((c) => `${String(c.table_name)} ${String(c.operation)}`)
        .sort(),
    ).toStrictEqual(['application UPDATE', 'application_hold INSERT']);
    expect(await outboxAfter(from)).toStrictEqual([
      { application_id: r2.id, application_state: 'held' },
    ]);
  });

  it('TC-R1-68-07 (rule) a second run changes no row and writes no audit row', async () => {
    const { a1, a2, r1, r2 } = await pair();
    await rule([a1, a2], 'submit', at(60));
    const apps = [await appRow(r1.id), await appRow(r2.id)];
    const holds = await holdRows();
    const before = await counts();
    expect(await rule([a1, a2], 'submit', at(120))).toStrictEqual(NO_HOLD_CHANGE);
    expect(await rule([a1, a2], 'link', at(180))).toStrictEqual(NO_HOLD_CHANGE);
    expect([await appRow(r1.id), await appRow(r2.id)]).toStrictEqual(apps);
    expect(await holdRows()).toStrictEqual(holds);
    expect(await counts()).toStrictEqual(before);
  });

  it('TC-R1-68-41 (rule) a new first holds the old first and moves the open hold', async () => {
    const { a1, a2, r1, r2 } = await pair();
    const a3 = await seedAccount(world);
    const r3 = await seedApp(world, a3, 'held', 'not_required', at(120));
    const h3 = await seedHold(world, r3.id, r2.id, at(120));
    const from = await maxIds();
    const result = await rule([a1, a2, a3], 'link', at(600));

    expect(await appRow(r2.id)).toMatchObject({ state: 'held' });
    expect(await appRow(r1.id)).toMatchObject({ state: 'submitted' });
    expect(await appRow(r3.id)).toMatchObject({ state: 'held' });
    const holds = await holdRows();
    expect(holds.find((h) => h.id === h3)).toMatchObject({
      application_id: r3.id,
      valid_application_id: r1.id,
      status: 'open',
    });
    const h2 = holds.find((h) => h.application_id === r2.id);
    expect(h2).toMatchObject({
      valid_application_id: r1.id,
      trigger: 'link',
      status: 'open',
      held_at: at(600),
    });
    expect(result).toStrictEqual({
      held: [{ holdId: h2?.id, applicationId: r2.id, trigger: 'link' }],
      lifted: [],
      moved: [{ holdId: h3, applicationId: r3.id, trigger: 'submit' }],
    });
    const events = await eventsAfter(from);
    expect(events.map((e) => e.action)).toStrictEqual([
      'application.hold_changed',
      'application.held',
    ]);
    expect(events[0]).toMatchObject({
      object_type: 'application_hold',
      object_id: h3,
      old_value: { validApplicationNo: r2.applicationNo },
      new_value: { validApplicationNo: r1.applicationNo },
    });
    expect(events[1]).toMatchObject({
      object_type: 'application',
      object_id: r2.id,
      new_value: { state: 'held', validApplicationNo: r1.applicationNo, trigger: 'link' },
    });
  });

  it('TC-R1-68-42 (rule) a held first is lifted', async () => {
    const a1 = await seedAccount(world);
    const a2 = await seedAccount(world);
    const r1 = await seedApp(world, a1, 'submitted', 'not_required', at(0));
    const r2 = await seedApp(world, a2, 'held', 'not_required', at(60));
    const holdId = await seedHold(world, r2.id, r1.id, at(60));
    const hold = (await holdRows())[0];
    expect(hold?.id).toBe(holdId);
    const from = await maxIds();
    const result = await rule([a2], 'link', at(900));

    expect(await appRow(r2.id)).toMatchObject({ state: 'submitted' });
    expect(await holdRows()).toStrictEqual([
      {
        ...hold,
        status: 'lifted',
        decided_at: at(900),
        decided_by: null,
        decision_reason: null,
      },
    ]);
    expect(result).toStrictEqual({
      held: [],
      lifted: [{ holdId, applicationId: r2.id, trigger: 'submit' }],
      moved: [],
    });
    const events = await eventsAfter(from);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'application.hold_lifted',
      object_type: 'application_hold',
      object_id: hold?.id,
      old_value: { status: 'open', state: 'held' },
      new_value: { status: 'lifted', state: 'submitted' },
      actor_role: 'system',
    });
    expect(await outboxAfter(from)).toStrictEqual([
      { application_id: r2.id, application_state: 'submitted' },
    ]);
  });

  it('TC-R1-68-27 (rule) pending, cancelled and paid rows', async () => {
    const ids = [
      await seedAccount(world),
      await seedAccount(world),
      await seedAccount(world),
      await seedAccount(world),
    ];
    const pending = await seedApp(world, ids[0] ?? '', 'submitted', 'pending', at(-120));
    const cancelled = await seedApp(world, ids[1] ?? '', 'cancelled', 'not_required', at(-60));
    const paid = await seedApp(world, ids[2] ?? '', 'submitted', 'paid', at(0));
    const free = await seedApp(world, ids[3] ?? '', 'submitted', 'not_required', at(60));
    const result = await rule(ids, 'submit', at(60));
    expect(result.held.map((h) => h.applicationId)).toStrictEqual([free.id]);
    expect(await appRow(pending.id)).toMatchObject({ state: 'submitted' });
    expect(await appRow(cancelled.id)).toMatchObject({ state: 'cancelled' });
    expect(await appRow(paid.id)).toMatchObject({ state: 'submitted', payment_state: 'paid' });
    expect(await appRow(free.id)).toStrictEqual({
      id: free.id,
      state: 'held',
      payment_state: 'not_required',
      fee: '0.00',
    });
    expect((await holdRows())[0]).toMatchObject({ valid_application_id: paid.id });
  });

  it('TC-R1-68-18 (rule) holdCheckOfAccount with no linked account runs no rule', async () => {
    const { a1, a2, r1, r2 } = await pair();
    const check = (): Promise<{ result: HoldRuleResult; locks: Row[] }> =>
      withAuditContext(world.drive, SYSTEM, async (trx) => {
        const result = await holdCheckOfAccount(trx, {
          central: world.central,
          accountId: a2,
          trigger: 'submit',
          now: at(60),
          requestId: 'req-1',
        });
        const locks = await sql<Row>`select classid::int as classid, objid::int as objid
          from pg_catalog.pg_locks
          where locktype = 'advisory' and pid = pg_catalog.pg_backend_pid()
          order by classid, objid`.execute(trx);
        return { result, locks: locks.rows };
      });

    const before = await counts();
    const none = await check();
    expect(none.result).toStrictEqual(NO_HOLD_CHANGE);
    expect(none.locks.map((l) => l.classid)).toStrictEqual([HOLD_ACCOUNT_LOCK]);
    expect(await counts()).toStrictEqual(before);
    expect(await appRow(r2.id)).toMatchObject({ state: 'submitted' });

    const staff = await seedStaff(world);
    await link(a1, a2, staff);
    const linked = await check();
    expect(linked.locks.map((l) => l.classid)).toStrictEqual([
      HOLD_ACCOUNT_LOCK,
      HOLD_RULE_LOCK[0],
    ]);
    const holds = await holdRows();
    expect(linked.result).toStrictEqual({
      held: [{ holdId: holds[0]?.id, applicationId: r2.id, trigger: 'submit' }],
      lifted: [],
      moved: [],
    });
    expect(holds[0]).toMatchObject({ application_id: r2.id, valid_application_id: r1.id });
  });

  it('TC-R1-68-31 (rule) 2 transactions at the same time give 1 valid and 1 held application', async () => {
    const staff = await seedStaff(world);
    const db: Kysely<unknown> = world.pg.appDb(DRIVE, 4);
    for (let round = 0; round < 20; round += 1) {
      const x = await seedAccount(world);
      const y = await seedAccount(world);
      await link(x, y, staff);
      const same = at(1000 + round);
      const submit = (account: string): Promise<SeededApp> =>
        withAuditContext(db, SYSTEM, async (trx) => {
          const row = await insertAppIn(trx, account, same);
          await holdCheckOfAccount(trx, {
            central: world.central,
            accountId: account,
            trigger: 'submit',
            now: same,
            requestId: null,
          });
          return row;
        });
      const settled = await Promise.allSettled([submit(x), submit(y)]);
      const errors = settled.filter((s) => s.status === 'rejected');
      expect(errors, `round ${String(round)}`).toStrictEqual([]);
      const rows = settled
        .map((s) => (s.status === 'fulfilled' ? s.value : undefined))
        .filter((r): r is SeededApp => r !== undefined)
        .sort((p, q) => (BigInt(p.id) < BigInt(q.id) ? -1 : 1));
      const [low, high] = rows;
      expect(await appRow(low?.id ?? ''), `round ${String(round)}`).toMatchObject({
        state: 'submitted',
      });
      expect(await appRow(high?.id ?? ''), `round ${String(round)}`).toMatchObject({
        state: 'held',
      });
      const holds = (await holdRows()).filter((h) => h.application_id === high?.id);
      expect(holds, `round ${String(round)}`).toHaveLength(1);
      expect(holds[0]?.valid_application_id).toBe(low?.id);
    }
  });

  it('TC-R1-68-56 (rule) decideHold release and cancel', async () => {
    const { a1, a2, r2 } = await pair();
    const a3 = await seedAccount(world);
    const r3 = await seedApp(world, a3, 'submitted', 'not_required', at(120));
    await rule([a1, a2, a3], 'submit', at(120));
    const holds = await holdRows();
    const h2 = String(holds.find((h) => h.application_id === r2.id)?.id);
    const h3 = String(holds.find((h) => h.application_id === r3.id)?.id);
    const staff = randomUUID();
    const decide = (holdId: string, decision: 'release' | 'cancel', reason = 'Checked papers') =>
      withAuditContext(world.drive, SYSTEM, (trx) =>
        decideHold(trx, { holdId, decision, decidedBy: staff, reason, now: at(900) }),
      );

    expect(await decide(h2, 'release')).toStrictEqual({
      applicationId: r2.id,
      state: 'submitted',
    });
    expect((await holdRows()).find((h) => h.id === h2)).toMatchObject({
      status: 'released',
      decided_at: at(900),
      decided_by: staff,
      decision_reason: 'Checked papers',
    });
    expect(await appRow(r2.id)).toMatchObject({ state: 'submitted' });

    expect(await decide(h3, 'cancel')).toStrictEqual({ applicationId: r3.id, state: 'cancelled' });
    expect((await holdRows()).find((h) => h.id === h3)).toMatchObject({ status: 'cancelled' });
    expect(await appRow(r3.id)).toMatchObject({ state: 'cancelled' });

    expect(await decide(randomUUID(), 'release')).toBe('not_found');
    expect(await decide('abc', 'release')).toBe('not_found');
    const before = await holdRows();
    expect(await decide(h3, 'release', 'Again')).toBe('already_decided');
    expect(await holdRows()).toStrictEqual(before);
    expect(await appRow(r3.id)).toMatchObject({ state: 'cancelled' });
  });

  it('TC-R1-68-63 (rule) 2 decisions at the same time: 1 wins', async () => {
    const db: Kysely<unknown> = world.pg.appDb(DRIVE, 4);
    const staff = randomUUID();
    for (let round = 0; round < 20; round += 1) {
      const x = await seedAccount(world);
      const y = await seedAccount(world);
      const first = await seedApp(world, x, 'submitted', 'not_required', at(round * 10));
      const later = await seedApp(world, y, 'held', 'not_required', at(round * 10 + 5));
      const holdId = await seedHold(world, later.id, first.id, at(round * 10 + 5));
      const decide = (decision: 'release' | 'cancel') =>
        withAuditContext(db, SYSTEM, (trx) =>
          decideHold(trx, { holdId, decision, decidedBy: staff, reason: decision, now: at(999) }),
        );
      const [r, c] = await Promise.all([decide('release'), decide('cancel')]);
      const answers = [r, c];
      expect(
        answers.filter((a) => a === 'already_decided'),
        `round ${String(round)}`,
      ).toHaveLength(1);
      const winner = r === 'already_decided' ? 'cancel' : 'release';
      const hold = (await holdRows()).find((h) => h.id === holdId);
      expect(hold).toMatchObject({
        status: winner === 'release' ? 'released' : 'cancelled',
        decision_reason: winner,
      });
      expect(await appRow(later.id)).toMatchObject({
        state: winner === 'release' ? 'submitted' : 'cancelled',
      });
    }
  });
});
