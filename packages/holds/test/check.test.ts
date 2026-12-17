// R1-68: the re-check step runHoldCheck (planner decision D7) and the job runHoldCheckJob. The
// trigger hold_check_enqueue of a link writes the work rows; 1 work row is 1 central withAudit
// transaction with 1 drive transaction for each drive. The package tests of the test cases have
// the marks "(step)" and "(job)".
import { randomUUID } from 'node:crypto';
import { openDatabase, parseConnectionUrl, withAudit, type AuditLogger } from '@prb/audit';
import { decideEntry, insertEntries, insertLink, pairOf } from '@prb/duplicates';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runHoldCheck, type HoldDrive } from '../src/check.js';
import { runHoldCheckJob } from '../src/job.js';
import { pendingHoldWork } from '../src/work.js';
import {
  CENTRAL,
  DRIVE,
  SEED_CONTEXT,
  adminRows,
  asAdmin,
  at,
  resetHoldsWorld,
  seedAccount,
  seedApp,
  seedStaff,
  startHoldsWorld,
  type HoldsWorld,
} from './support/world.js';

type Row = Record<string, unknown>;
interface Line {
  level: 'info' | 'error';
  fields: Record<string, unknown>;
}

// TC-R1-68-39 (step): 20 rounds (E5: the API test has 5).
const ROUNDS = 20;

let world: HoldsWorld;
let lines: Line[] = [];
const logger: AuditLogger = {
  info: (fields) => lines.push({ level: 'info', fields: { ...(fields as Row) } }),
  error: (fields) => lines.push({ level: 'error', fields: { ...(fields as Row) } }),
};

beforeAll(async () => {
  world = await startHoldsWorld();
});

beforeEach(async () => {
  await resetHoldsWorld(world);
  lines = [];
});

afterAll(async () => {
  await world.pg.stop();
});

const drives = (db?: Kysely<unknown>) => (): Promise<HoldDrive[]> =>
  Promise.resolve([{ driveCode: 'drive_a', db: db ?? world.drive }]);

function step(db?: Kysely<unknown>, passed?: Set<string>, seconds = 600) {
  return runHoldCheck(
    { central: world.central, drives: drives(db), logger, now: () => at(seconds) },
    passed,
  );
}

// A confirmed duplicate entry and its link of the 2 accounts (central, the store of R1-08). The
// trigger hold_check_enqueue writes 2 work rows.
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

async function workRows(): Promise<Row[]> {
  return adminRows(world, CENTRAL, (admin) =>
    admin.query<Row>(
      'select id::text as id, account_id::text as account_id, processed_at from hold_check_work order by id',
    ),
  );
}

async function holdRows(): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select id::text as id, application_id::text as application_id, valid_application_id::text as valid_application_id, trigger, held_at, status from application_hold order by held_at, id',
    ),
  );
}

async function driveState(): Promise<Row[]> {
  return adminRows(world, DRIVE, (admin) =>
    admin.query<Row>(
      'select (select json_agg(a order by a.id) from application a) as apps, (select json_agg(h order by h.id) from application_hold h) as holds, (select count(*) from audit_event)::int as events, (select count(*) from audit_change)::int as changes, (select count(*) from summary_outbox)::int as outbox',
    ),
  );
}

// 2 accounts with 2 complete applications in drive_a (T1, T1+60), linked.
async function linkedPair(): Promise<{ x: string; y: string; first: string; second: string }> {
  const staff = await seedStaff(world);
  const x = await seedAccount(world);
  const y = await seedAccount(world);
  const first = await seedApp(world, x, 'submitted', 'not_required', at(0));
  const second = await seedApp(world, y, 'submitted', 'not_required', at(60));
  await link(x, y, staff);
  return { x, y, first: first.id, second: second.id };
}

describe('the re-check step', () => {
  it('TC-R1-68-33 (step) a new link holds the later application and marks the 2 work rows', async () => {
    const { first, second } = await linkedPair();
    expect(await workRows()).toHaveLength(2);
    const run = await step();
    expect(run).toEqual({ processed: 2, skipped: 0, failed: 0, held: 1, lifted: 0, moved: 0 });
    const holds = await holdRows();
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({
      application_id: second,
      valid_application_id: first,
      trigger: 'link',
      held_at: at(600),
      status: 'open',
    });
    for (const row of await workRows()) expect(row.processed_at).toEqual(at(600));
    const held = lines.filter((line) => line.fields.event === 'application_held');
    expect(held).toHaveLength(1);
    expect(held[0]?.fields).toStrictEqual({
      event: 'application_held',
      driveCode: 'drive_a',
      holdId: holds[0]?.id,
      trigger: 'link',
    });
    const events = await adminRows(world, CENTRAL, (admin) =>
      admin.query<Row>(
        "select actor_id, actor_role, object_type, new_value from audit_event where action = 'hold.check' order by id",
      ),
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      actor_id: 'hold-check',
      actor_role: 'system',
      object_type: 'candidate_account',
      new_value: { drives: 1, held: 1, lifted: 0, moved: 0 },
    });
  });

  it('TC-R1-68-38 (step) repeated work rows change nothing', async () => {
    const { x, y } = await linkedPair();
    await step();
    const before = await driveState();
    await withAudit(world.central, SEED_CONTEXT, async (trx) => {
      await sql`insert into public.hold_check_work (account_id)
        values (${x}::uuid), (${x}::uuid), (${y}::uuid)`.execute(trx);
    });
    await step();
    await step();
    const rows = await workRows();
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row.processed_at).not.toBeNull();
    expect(await driveState()).toEqual(before);
  });

  it('TC-R1-68-39 (step) 2 runs at the same time: 1 hold, no failed row', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { second } = await linkedPair();
      const runs = await Promise.all([step(), step()]);
      expect(runs[0].failed + runs[1].failed, `round ${String(round)}`).toBe(0);
      const open = (await holdRows()).filter((row) => row.application_id === second);
      expect(open, `round ${String(round)}`).toHaveLength(1);
      expect(await pendingHoldWork(world.central, 10)).toEqual([]);
    }
    expect(JSON.stringify(lines)).not.toContain('23505');
  });

  it('TC-R1-68-40 (step) a drive that does not answer leaves the work rows, with 1 log line', async () => {
    const { x, y, second } = await linkedPair();
    // A pool of a port where no server listens.
    const bad = openDatabase<unknown>(
      { ...parseConnectionUrl(world.pg.appUrl), host: '127.0.0.1', port: 1, database: DRIVE },
      1,
    );
    try {
      const run = await step(bad);
      expect(run.failed).toBe(2);
      expect(run.processed).toBe(0);
    } finally {
      await bad.destroy();
    }
    for (const row of await workRows()) expect(row.processed_at).toBeNull();
    const failed = lines.filter((line) => line.fields.event === 'hold_check_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.level).toBe('error');
    expect(failed[0]?.fields.driveCode).toBe('drive_a');
    const keys = ['driveCode', 'errorName', 'event', 'workId'];
    if (failed[0]?.fields.errorCode !== undefined) keys.push('errorCode');
    expect(Object.keys(failed[0]?.fields ?? {}).sort()).toEqual(keys.sort());
    const text = JSON.stringify(lines);
    expect(text).not.toContain(x);
    expect(text).not.toContain(y);
    expect(await holdRows()).toEqual([]);
    // Lead review N2: the row is taken again after its next attempt time (T + 5 s).
    await step(undefined, undefined, 605);
    for (const row of await workRows()) expect(row.processed_at).not.toBeNull();
    expect((await holdRows())[0]?.application_id).toBe(second);
  });

  // A pool of a port where no server listens: each check of a work row fails.
  async function withBadDrive<T>(fn: (bad: Kysely<unknown>) => Promise<T>): Promise<T> {
    const bad = openDatabase<unknown>(
      { ...parseConnectionUrl(world.pg.appUrl), host: '127.0.0.1', port: 1, database: DRIVE },
      1,
    );
    try {
      return await fn(bad);
    } finally {
      await bad.destroy();
    }
  }

  async function attemptRows(): Promise<Row[]> {
    return adminRows(world, CENTRAL, (admin) =>
      admin.query<Row>(
        `select id::text as id, attempts, next_attempt_at, failed_at, processed_at
          from hold_check_work order by id`,
      ),
    );
  }

  it('TC-R1-68-85 (step) lead review N2: a work row whose check fails gets a later next attempt', async () => {
    await linkedPair();
    await withBadDrive(async (bad) => {
      const run = await step(bad);
      expect(run.failed).toBe(2);
      for (const row of await attemptRows()) {
        expect(row).toMatchObject({
          attempts: 1,
          next_attempt_at: at(605),
          failed_at: null,
          processed_at: null,
        });
      }
      // Before the next attempt time the rows are not taken.
      expect(await pendingHoldWork(world.central, 10, [], at(604))).toEqual([]);
      const early = await step(bad, undefined, 604);
      expect(early.failed + early.processed + early.skipped).toBe(0);
      // At the next attempt time they are taken again; the second wait is 10 s.
      const again = await step(bad, undefined, 605);
      expect(again.failed).toBe(2);
      for (const row of await attemptRows()) {
        expect(row).toMatchObject({ attempts: 2, next_attempt_at: at(615), failed_at: null });
      }
    });
  });

  it('TC-R1-68-86 (step) lead review N2: after 10 failed attempts the row is set aside with 1 log line', async () => {
    const { x, y } = await linkedPair();
    await withBadDrive(async (bad) => {
      let seconds = 600;
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        const run = await step(bad, undefined, seconds);
        expect(run.failed, `attempt ${String(attempt)}`).toBe(2);
        const rows = await attemptRows();
        expect(rows[0]?.attempts).toBe(attempt);
        if (attempt < 10) {
          seconds = ((rows[0]?.next_attempt_at as Date).getTime() - at(0).getTime()) / 1000;
        }
      }
      for (const row of await attemptRows()) {
        expect(row).toMatchObject({ attempts: 10, failed_at: at(seconds), processed_at: null });
      }
      const aside = lines.filter((line) => line.fields.event === 'hold_check_set_aside');
      expect(aside).toHaveLength(2);
      for (const line of aside) {
        expect(line.level).toBe('error');
        const keys = ['attempts', 'errorName', 'event', 'workId'];
        if (line.fields.errorCode !== undefined) keys.push('errorCode');
        expect(Object.keys(line.fields).sort()).toEqual(keys.sort());
      }
      // The failed lines of the 9 attempts before; the 10th attempt writes the set-aside line.
      expect(lines.filter((line) => line.fields.event === 'hold_check_failed')).toHaveLength(9);
      const text = JSON.stringify(lines);
      expect(text).not.toContain(x);
      expect(text).not.toContain(y);
      // A later run does not take the rows; they stay for an operator.
      const later = await step(undefined, undefined, seconds + 7200);
      expect(later.failed + later.processed + later.skipped).toBe(0);
      expect(await attemptRows()).toHaveLength(2);
    });
  });
});

describe('the re-check job', () => {
  it('TC-R1-68-37 (job) runHoldCheckJob reads only the ready drives', async () => {
    const { second } = await linkedPair();
    await asAdmin(world, CENTRAL, (admin) =>
      admin.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('wbps26', '127.0.0.1', 1, 'prb_drive_wbps26', 'creating')",
      ),
    );
    const run = await runHoldCheckJob({
      centralDatabaseUrl: world.pg.appUrl,
      logger,
      now: () => at(600),
    });
    expect(run).toMatchObject({ processed: 2, failed: 0, held: 1 });
    expect(lines.filter((line) => line.fields.event === 'hold_check_failed')).toEqual([]);
    expect((await holdRows())[0]?.application_id).toBe(second);
  });
});
