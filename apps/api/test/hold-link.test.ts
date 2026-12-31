// R1-68 trigger 2: a link (the decision duplicate of R1-08) after 2 accounts already have complete
// applications in the same drive. The link writes 2 work rows (trigger hold_check_enqueue); the
// step H68 holds the later application in each drive (planner decisions D2, D7).
import { checkAuditChain, openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { sql } from 'kysely';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { dd } from './duplicate-world.js';
import { driveEvents } from './submit-world.js';
import {
  CONS,
  R1,
  ZM,
  Z0,
  t1,
  useHoldWorld,
  type HoldAccount,
  type HoldWorld,
  type Row,
} from './hold-world.js';

const world = useHoldWorld();
const CENTRAL = 'prb_central';
// TC-R1-68-39 (API): 5 rounds; the 20 rounds are in TC-R1-68-39 (step) of packages/holds (E5).
const ROUNDS = 5;

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

async function idOf(w: HoldWorld, account: HoldAccount, drive = Z0): Promise<string> {
  const row = await w.app(account, drive);
  if (row === undefined) throw new Error('no application row');
  return String(row.id);
}

// The DD of PU4 on e(x,y) with no settle68.
async function decideOnly(w: HoldWorld, x: HoldAccount, y: HoldAccount): Promise<request.Response> {
  const id = await w.entry(x, y);
  const { m, cookie } = await w.staff('PU4');
  return dd(m, id, { decision: 'duplicate', reason: R1 }, { cookie });
}

// The changes of a transaction of a database, as [table, operation].
async function changes(w: HoldWorld, database: string, txid: unknown): Promise<string[][]> {
  return withAdmin(w.pg, database, async (c) => {
    const result = await c.query<{ table_name: string; operation: string }>(
      'select table_name, operation from audit_change where txid = $1::bigint order by id',
      [String(txid)],
    );
    return result.rows.map((row) => [row.table_name, row.operation]);
  });
}

// A drive_database row of a drive in the state creating, with no database.
async function creatingDrive(w: HoldWorld): Promise<void> {
  await w.pg.guardOff(CENTRAL, async (c) => {
    await c.query(
      "insert into public.drive_database (drive_code, host, port, database_name, state) values ('wbps26', $1, $2, 'prb_drive_wbps26', 'creating')",
      [w.pg.host, w.pg.port],
    );
  });
}

describe('the hold at a link', () => {
  it('TC-R1-68-33 a link after 2 complete applications holds the later one', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    await w.entry(a1, a2);
    w.t(600);
    ok(await decideOnly(w, a1, a2));
    await w.settle68();
    expect((await w.app(a2))?.state).toBe('held');
    expect(await w.holdOf(a2)).toMatchObject({
      valid_application_id: await idOf(w, a1),
      trigger: 'link',
      held_at: new Date(t1(600)),
      status: 'open',
    });
    expect((await w.app(a1))?.state).toBe('submitted');
    const work = await w.holdWork();
    expect(work).toHaveLength(2);
    for (const row of work) expect(row.processed_at).not.toBeNull();
  });

  it('TC-R1-68-34 the link and the hold of the worker are in the audit logs', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    await w.entry(a1, a2);
    w.t(600);
    ok(await decideOnly(w, a1, a2));
    const decide = (await w.auditEvents('duplicate.decide')).at(-1);
    const central = await changes(w, CENTRAL, decide?.txid);
    expect(central.filter(([table]) => table === 'hold_check_work')).toEqual([
      ['hold_check_work', 'INSERT'],
      ['hold_check_work', 'INSERT'],
    ]);
    await w.settle68();
    const held = await driveEvents(w, Z0, 'application.held');
    expect(held).toHaveLength(1);
    const hold = await w.holdOf(a2);
    expect(held[0]).toMatchObject({
      actor_role: 'system',
      actor_id: null,
      request_id: null,
      object_id: await idOf(w, a2),
      new_value: {
        state: 'held',
        holdId: hold?.id,
        validApplicationNo: 'TN240000001',
        trigger: 'link',
      },
    });
    const drive = await changes(w, driveDb(Z0), held[0]?.txid);
    expect(drive.filter(([table]) => table !== 'summary_outbox').sort()).toEqual([
      ['application', 'UPDATE'],
      ['application_hold', 'INSERT'],
    ]);
    const events = (await driveEvents(w, Z0)).filter((event) => event.txid === held[0]?.txid);
    expect(events).toHaveLength(1);
    await w.pg.link(CENTRAL);
    await w.pg.link(driveDb(Z0));
    for (const database of [CENTRAL, driveDb(Z0)]) {
      for (const table of ['audit_event', 'audit_change'] as const) {
        const result = await checkAuditChain({ url: w.pg.appUrl, database, table });
        expect(result, `${database} ${table}`).toMatchObject({ status: 'ok' });
      }
    }
  });

  it('TC-R1-68-35 a tie at the link: the lower id stays valid', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2', { draft: false });
    const r2 = await w.seedApp(a2, Z0, 'submitted', 'not_required', t1(0));
    const r1 = await w.seedApp(a1, Z0, 'submitted', 'not_required', t1(0));
    expect(BigInt(r2.id)).toBeLessThan(BigInt(r1.id));
    await w.link(a1, a2);
    expect((await w.app(a1))?.state).toBe('held');
    expect((await w.holdOf(a1))?.valid_application_id).toBe(r2.id);
    expect((await w.app(a2))?.state).toBe('submitted');
  });

  it('TC-R1-68-36 each drive alone', async () => {
    const w = world();
    const a1 = await w.account('A1', { draft: false });
    const a2 = await w.account('A2', { draft: false });
    const r1 = await w.seedApp(a1, Z0, 'submitted', 'not_required', t1(0));
    const r2 = await w.seedApp(a2, Z0, 'submitted', 'not_required', t1(60));
    await w.seedApp(a2, ZM, 'submitted', 'not_required', t1(0));
    await w.seedApp(a1, CONS, 'submitted', 'pending', t1(0));
    await w.seedApp(a2, CONS, 'submitted', 'pending', t1(60));
    const zm = await w.counts(ZM);
    const cons = await w.counts(CONS);
    await w.link(a1, a2);
    const holds = await w.holds(Z0);
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ application_id: r2.id, valid_application_id: r1.id });
    expect((await w.app(a2))?.state).toBe('held');
    expect(await w.holds(ZM)).toEqual([]);
    expect((await w.app(a2, ZM))?.state).toBe('submitted');
    expect(await w.counts(ZM)).toEqual(zm);
    expect(await w.holds(CONS)).toEqual([]);
    expect(await w.counts(CONS)).toEqual(cons);
  });

  it('TC-R1-68-37 a draft only, and a drive that is not ready', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    ok(await w.s(a1));
    await creatingDrive(w);
    await w.link(a1, a2);
    expect(await w.holds()).toEqual([]);
    expect((await w.app(a1))?.state).toBe('submitted');
    for (const row of await w.holdWork()) expect(row.processed_at).not.toBeNull();
    expect(w.workerLog.text()).not.toContain('hold_check_failed');
  });

  it('TC-R1-68-38 a repeated re-check changes nothing', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    w.t(600);
    await w.link(a1, a2);
    expect((await w.app(a2))?.state).toBe('held');
    const state = async (): Promise<unknown> => ({
      apps: [await w.app(a1), await w.app(a2)],
      holds: await w.holds(),
      counts: await w.counts(Z0),
    });
    const before = await state();
    // As prb_app (a repeated event): 2 work rows of A1 and 1 of A2.
    await withAudit(
      w.centralDb(),
      {
        actorId: null,
        actorRole: 'system',
        action: 'test.seed',
        objectType: 'hold_check_work',
        objectId: a1.id,
        ip: null,
      },
      async (trx) => {
        await sql`insert into public.hold_check_work (account_id)
          values (${a1.id}::uuid), (${a1.id}::uuid), (${a2.id}::uuid)`.execute(trx);
      },
    );
    await w.settle68();
    await w.settle68();
    const work = await w.holdWork();
    expect(work).toHaveLength(5);
    for (const row of work) expect(row.processed_at).not.toBeNull();
    expect(await state()).toEqual(before);
  });

  it('TC-R1-68-39 a link and a submit at the same time, then 2 runs of H68 at the same time', async () => {
    const w = world();
    for (let round = 0; round < ROUNDS; round += 1) {
      const [x, y] = await w.pair();
      ok(await w.s(x));
      const entry = await w.entry(x, y);
      const { m, cookie } = await w.staff('PU4');
      const answers = await Promise.all([
        dd(m, entry, { decision: 'duplicate', reason: R1 }, { cookie }),
        w.s(y),
      ]);
      for (const res of answers) ok(res);
      await Promise.all([w.runH68(), w.runH68()]);
      await w.settle68();
      const yRow = await w.app(y);
      const holds = (await w.holds()).filter((row) => row.application_id === String(yRow?.id));
      expect(holds, `round ${String(round)}`).toHaveLength(1);
      expect(holds[0]).toMatchObject({
        status: 'open',
        valid_application_id: String((await w.app(x))?.id),
      });
      expect((await w.app(x))?.state).toBe('submitted');
      const events = (await driveEvents(w, Z0, 'application.held')).filter(
        (event) => event.object_id === String(yRow?.id),
      );
      expect(events).toHaveLength(1);
      expect(await holdsPending(w)).toBe(0);
    }
    const text = `${w.workerLog.text()} ${JSON.stringify((await w.capp()).logs.lines)}`;
    expect(text).not.toMatch(/\b(23505|40P01|40001)\b/);
    expect(w.workerLog.text()).not.toContain('hold_check_failed');
  });

  it('TC-R1-68-40 a drive database that is down keeps the work for the next run', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    ok(await w.s(a1));
    w.t(60);
    ok(await w.s(a2));
    ok(await decideOnly(w, a1, a2));
    const bad = openDatabase<unknown>(
      { ...parseConnectionUrl(w.pg.appUrl), host: '127.0.0.1', port: 1, database: driveDb(Z0) },
      1,
    );
    try {
      await w.runH68({
        drives: async () =>
          (await w.readyDrives()).map((drive) =>
            drive.driveCode === Z0 ? { driveCode: Z0, db: bad } : drive,
          ),
      });
    } finally {
      await bad.destroy();
    }
    for (const row of await w.holdWork()) expect(row.processed_at).toBeNull();
    expect(await w.holds()).toEqual([]);
    const failed = w.workerLog.lines.filter((line) => line.fields.event === 'hold_check_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.fields.driveCode).toBe('t_nofee_2024');
    const text = JSON.stringify(failed);
    for (const value of [a1.id, a2.id, 'ANANYA', 'select', 'SELECT']) {
      expect(text).not.toContain(value);
    }
    // Lead review N2: the rows are taken again after their next attempt time (T + 5 s).
    w.t(65);
    await w.settle68();
    expect((await w.app(a2))?.state).toBe('held');
    for (const row of await w.holdWork()) expect(row.processed_at).not.toBeNull();
  });

  it('TC-R1-68-41 a link of 2 groups holds the old first and moves the open hold', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    const a3 = await w.account('A3');
    ok(await w.s(a1));
    await w.link(a2, a3);
    w.t(60);
    ok(await w.s(a2));
    w.t(120);
    ok(await w.s(a3));
    const id2 = await idOf(w, a2);
    expect((await w.holdOf(a3))?.valid_application_id).toBe(id2);
    await w.entry(a1, a2);
    w.t(600);
    await w.link(a1, a2);
    const id1 = await idOf(w, a1);
    expect((await w.app(a2))?.state).toBe('held');
    expect(await w.holdOf(a2)).toMatchObject({ valid_application_id: id1, trigger: 'link' });
    const hold3 = await w.holdOf(a3);
    expect(hold3).toMatchObject({ status: 'open', valid_application_id: id1 });
    const held = (await driveEvents(w, Z0, 'application.held')).filter(
      (event) => event.object_id === id2,
    );
    expect(held).toHaveLength(1);
    const changed = await driveEvents(w, Z0, 'application.hold_changed');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({
      object_id: hold3?.id,
      old_value: { validApplicationNo: 'TN240000002' },
      new_value: { validApplicationNo: 'TN240000001' },
    });
    const txChanges = await changes(w, driveDb(Z0), changed[0]?.txid);
    expect(txChanges.filter(([table]) => table === 'application_hold')).toContainEqual([
      'application_hold',
      'UPDATE',
    ]);
  });
});

// The number of work rows that are not processed.
async function holdsPending(w: HoldWorld): Promise<number> {
  return (await w.holdWork()).filter((row: Row) => row.processed_at === null).length;
}
