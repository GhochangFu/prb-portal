// runSummaryCopy (design 6.4 rule 2 and 3): the copy job. For each ready drive it reads the
// unprocessed outbox rows in batches, writes the summary rows with versions in the central
// database, and marks the outbox rows. Each batch is audited in both databases. A run is safe to
// repeat, and 2 runs at the same time give the same summary.
import { connect, createServer, type Socket } from 'node:net';
import {
  checkAuditChain,
  isUnavailable,
  runAuditLink,
  withAudit,
  type AuditTable,
} from '@prb/audit';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP,
  APP_PASSWORD,
  CTX_C,
  CTX_S,
  F1,
  F2,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  SQL_WRITER_1,
  addUnreadyDrives,
  auditCounts,
  driveDb,
  insertApplications,
  rejection,
  sqlState,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SummaryApplication,
} from '@prb/test-world';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SummaryError,
  SummaryJobError,
  runSummaryCopy,
  runSummaryRebuild,
  type SummaryCopyEntry,
  type SummaryJobDeps,
} from '../src/index.js';
import {
  recordingLogger,
  signal,
  startSummaryWorld,
  type LogLine,
  type SummaryRow,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const SUMMARY_COLUMNS = [
  'drive_code',
  'application_id',
  'candidate_id',
  'application_no',
  'application_state',
  'payment_state',
  'current_stage',
  'changed_at',
  'version',
  'deleted',
  'copied_at',
];
const PAYLOAD_KEYS = [
  'application_id',
  'application_no',
  'candidate_id',
  'application_state',
  'payment_state',
  'current_stage',
  'changed_at',
  'version',
  'deleted',
];

let sw: SummaryWorld;
let world: AuditWorld;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
});

afterAll(async () => {
  await world.stop();
});

interface Started {
  done: Promise<{ entries: SummaryCopyEntry[] }>;
  lines: LogLine[];
}

// A copy run as prb_app with a recording logger. The test waits for `done`.
function start(options: Partial<SummaryJobDeps> = {}): Started {
  const log = recordingLogger();
  const done = runSummaryCopy({ centralDatabaseUrl: world.appUrl, logger: log.logger, ...options });
  return { done, lines: log.lines };
}

async function run(
  options: Partial<SummaryJobDeps> = {},
): Promise<{ result: { entries: SummaryCopyEntry[] }; lines: LogLine[] }> {
  const started = start(options);
  const result = await started.done;
  return { result, lines: started.lines };
}

function copied(drive: string, processed: number, written: number): SummaryCopyEntry {
  return { drive, status: 'copied', processed, written, ignored: processed - written };
}

function entryOf(result: { entries: SummaryCopyEntry[] }, drive: string): SummaryCopyEntry {
  const entry = result.entries.find((e) => e.drive === drive);
  if (entry === undefined) throw new Error(`no entry for ${drive}`);
  return entry;
}

function levelOf(lines: LogLine[], level: LogLine['level']): LogLine[] {
  return lines.filter((line) => line.level === level);
}

function expectNoText(values: readonly unknown[], texts: readonly string[]): void {
  const all = JSON.stringify(values);
  for (const text of texts) expect(all).not.toContain(text);
}

// State B plus F1 and F2. The copy job has not run: 8 unprocessed outbox rows.
async function stateBF(): Promise<void> {
  await sw.stateB();
  await insertApplications(sw.change, DRIVE_A, F1);
  await insertApplications(sw.change, DRIVE_B, F2);
}

function application(applicationNo: string, candidateId: string | null): SummaryApplication {
  return {
    applicationNo,
    candidateId,
    state: 'submitted',
    stage: 'application',
    paymentState: null,
    caste: null,
    gender: null,
    district: null,
    post: null,
  };
}

// Audited updates of 1 column of an application.
function setPayment(database: string, applicationNo: string, value: string): Promise<void> {
  return sw.change(database, applicationNo, async (trx) => {
    await sql`update application set payment_state = ${value}
      where application_no = ${applicationNo}`.execute(trx);
  });
}

// An audited delete of an application (item plan L6), as a privileged login: prb_app has no
// DELETE on application (R1-04 Q6 answer (2026-12-07), drive migration 0004).
function deleteApplication(database: string, applicationNo: string): Promise<void> {
  return sw.privilegedChange(database, applicationNo, async (trx) => {
    await sql`delete from application where application_no = ${applicationNo}`.execute(trx);
  });
}

function setCandidate(database: string, applicationNo: string, value: string): Promise<void> {
  return sw.change(database, applicationNo, async (trx) => {
    await sql`update application set candidate_id = ${value}
      where application_no = ${applicationNo}`.execute(trx);
  });
}

interface SummaryChange {
  operation: string;
  drive_code: string;
  application_id: number;
  old_version: number | null;
  new_version: number | null;
  old_candidate: string | null;
  new_candidate: string | null;
  old_deleted: boolean | null;
  new_deleted: boolean | null;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
}

// The audit_change rows of candidate_summary, in the order of id.
function summaryChanges(): Promise<SummaryChange[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<SummaryChange>(
      "select operation, coalesce(new_row, old_row)->>'drive_code' as drive_code, (coalesce(new_row, old_row)->>'application_id')::int as application_id, (old_row->>'version')::int as old_version, (new_row->>'version')::int as new_version, old_row->>'candidate_id' as old_candidate, new_row->>'candidate_id' as new_candidate, (old_row->>'deleted')::boolean as old_deleted, (new_row->>'deleted')::boolean as new_deleted, db_user, actor_id, actor_role from audit_change where table_name = 'candidate_summary' order by id",
    );
    return found.rows;
  });
}

interface EventRow {
  actor_id: string | null;
  actor_role: string;
  ip: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
}

// The audit_event rows of an action, in the order of id.
function events(database: string, action: string): Promise<EventRow[]> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<EventRow>(
      'select actor_id, actor_role, ip::text as ip, object_type, object_id, new_value from audit_event where action = $1 order by id',
      [action],
    );
    return found.rows;
  });
}

function countOf(database: string, text: 'unprocessed' | 'summary_drive_big'): Promise<number> {
  return withAdmin(world, database, async (client) => {
    const found =
      text === 'unprocessed'
        ? await client.query<{ n: number }>(
            'select count(*)::int as n from summary_outbox where processed_at is null',
          )
        : await client.query<{ n: number }>(
            "select count(*)::int as n from candidate_summary where drive_code = 'drive_big'",
          );
    return found.rows[0]?.n ?? -1;
  });
}

// The count of summary rows of a drive.
function summaryCount(code: string): Promise<number> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ n: number }>(
      'select count(*)::int as n from candidate_summary where drive_code = $1',
      [code],
    );
    return found.rows[0]?.n ?? -1;
  });
}

// The count of UPDATE rows of candidate_summary whose version does not go up.
function versionDowns(): Promise<number> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ n: number }>(
      "select count(*)::int as n from audit_change where table_name = 'candidate_summary' and operation = 'UPDATE' and (new_row->>'version')::bigint <= (old_row->>'version')::bigint",
    );
    return found.rows[0]?.n ?? -1;
  });
}

// The outbox rows of the database all have processed_at.
async function expectAllProcessed(database: string, count: number): Promise<void> {
  const rows = await sw.outboxRows(database);
  expect(rows).toHaveLength(count);
  expect(rows.filter((r) => r.processed_at === null)).toEqual([]);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

// The app URL of prb_central with a port where no server listens.
async function deadCentralUrl(): Promise<string> {
  const url = new URL(world.appUrl);
  url.port = String(await freePort());
  return url.toString();
}

// Audited inserts `A-<n>` / `cand-<n>` (or with the prefix) for n from `from`, `count` times, in
// 10 lanes, each lane with its own pool of 1 connection. After the insert, `updates` audited
// updates of payment_state (p1, p2, ...) of the same row.
async function manyApplications(
  database: string,
  prefix: string,
  from: number,
  count: number,
  updates = 0,
): Promise<void> {
  const lanes = Array.from({ length: 10 }, () => world.appDb(database, 1));
  await Promise.all(
    lanes.map(async (db, lane) => {
      for (let i = lane; i < count; i += lanes.length) {
        const n = String(from + i);
        const applicationNo = `${prefix}-${n}`;
        const ctx = { ...CTX_C, objectId: applicationNo };
        await withAudit(db, ctx, async (trx) => {
          await sql`insert into application (application_no, name, candidate_id, state, stage)
            values (${applicationNo}, ${`Test ${applicationNo}`}, ${`cand-${n}`}, 'submitted',
              'application')`.execute(trx);
        });
        for (let u = 1; u <= updates; u += 1) {
          await withAudit(db, ctx, async (trx) => {
            await sql`update application set payment_state = ${`p${String(u)}`}
              where application_no = ${applicationNo}`.execute(trx);
          });
        }
      }
    }),
  );
}

// A TCP proxy to the test server, for the central URL. close() stops it: the open connections
// break and a new connection is refused, as when the central server stops.
async function centralProxy(): Promise<{ url: string; close(): Promise<void> }> {
  const sockets = new Set<Socket>();
  const track = (socket: Socket): void => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  };
  const server = createServer((client) => {
    const upstream = connect(world.port, world.host);
    track(client);
    track(upstream);
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = new URL(world.appUrl);
  url.hostname = '127.0.0.1';
  url.port = String(typeof address === 'object' && address !== null ? address.port : 0);
  return {
    url: url.toString(),
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        for (const socket of sockets) socket.destroy();
      }),
  };
}

// An audited change of the candidate of 1 or 2 applications of drive_a, in 1 transaction.
function moveCandidates(moves: readonly (readonly [string, string | null])[]): Promise<void> {
  return sw.change(DRIVE_A, moves[0]?.[0] ?? '', async (trx) => {
    for (const [applicationNo, candidateId] of moves) {
      await sql`update application set candidate_id = ${candidateId}
        where application_no = ${applicationNo}`.execute(trx);
    }
  });
}

function entryOf2<E extends { drive: string }>(entries: readonly E[], drive: string): E {
  const entry = entries.find((e) => e.drive === drive);
  if (entry === undefined) throw new Error(`no entry for ${drive}`);
  return entry;
}

function rowOf(rows: SummaryRow[], code: string, applicationId: number): SummaryRow | undefined {
  return rows.find((r) => r.drive_code === code && r.application_id === applicationId);
}

// Waits until `count` sessions of prb_app on drive_a wait for a lock.
async function waitForLockWaiters(count: number): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    const n = await withAdmin(world, 'postgres', async (client) => {
      const found = await client.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where usename = 'prb_app' and datname = $1 and datname <> $2 and wait_event_type = 'Lock'",
        [DRIVE_A, world.containerDatabase],
      );
      return found.rows[0]?.n ?? 0;
    });
    if (n >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`fewer than ${String(count)} sessions wait for a lock`);
}

describe('runSummaryCopy', () => {
  it('TC-R1-04-19 the copy job copies each outbox row to the summary', async () => {
    await stateBF();

    const { result, lines } = await run();

    expect(result).toEqual({ entries: [copied('drive_a', 6, 6), copied('drive_b', 2, 2)] });
    const rows = await sw.summaryRows();
    expect(rows).toHaveLength(8);
    for (const row of rows) expect(row.copied_at).toEqual(expect.any(String));
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await sw.summaryMismatches('drive_b')).toBe(0);
    await expectAllProcessed(DRIVE_A, 6);
    await expectAllProcessed(DRIVE_B, 2);
    const info = levelOf(lines, 'info');
    expect(info).toHaveLength(1);
    expect(info[0]?.fields).toMatchObject({ event: 'summary_copy_run', processed: 8, written: 8 });
    expect(levelOf(lines, 'error')).toEqual([]);
  });

  it('TC-R1-04-20 the copy is audited in the 3 databases', async () => {
    await stateBF();
    const before = await auditCounts(world);

    await run();

    const after = await auditCounts(world);
    expect(after[CENTRAL]).toEqual({
      event: (before[CENTRAL]?.event ?? 0) + 2,
      change: (before[CENTRAL]?.change ?? 0) + 8,
    });
    expect(after[DRIVE_A]).toEqual({
      event: (before[DRIVE_A]?.event ?? 0) + 1,
      change: (before[DRIVE_A]?.change ?? 0) + 6,
    });
    expect(after[DRIVE_B]).toEqual({
      event: (before[DRIVE_B]?.event ?? 0) + 1,
      change: (before[DRIVE_B]?.change ?? 0) + 2,
    });
    const system = { actor_id: 'summary-copy', actor_role: 'system', ip: null };
    expect(await events(CENTRAL, 'summary.copy')).toEqual([
      {
        ...system,
        object_type: 'drive',
        object_id: 'drive_a',
        new_value: { processed: 6, written: 6, ignored: 0 },
      },
      {
        ...system,
        object_type: 'drive',
        object_id: 'drive_b',
        new_value: { processed: 2, written: 2, ignored: 0 },
      },
    ]);
    const centralChanges = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ total: number; equal: number }>(
        "select count(*)::int as total, count(*) filter (where c.operation = 'INSERT' and c.db_user = 'prb_app' and c.actor_role = 'system' and c.new_row = to_jsonb(s))::int as equal from audit_change c left join candidate_summary s on s.drive_code = c.new_row->>'drive_code' and s.application_id = (c.new_row->>'application_id')::bigint where c.table_name = 'candidate_summary'",
      );
      return found.rows[0];
    });
    expect(centralChanges).toEqual({ total: 8, equal: 8 });
    for (const [database, code, processed] of [
      [DRIVE_A, 'drive_a', 6],
      [DRIVE_B, 'drive_b', 2],
    ] as const) {
      expect(await events(database, 'summary.outbox_processed')).toEqual([
        { ...system, object_type: 'drive', object_id: code, new_value: { processed } },
      ]);
      const outboxChanges = await withAdmin(world, database, async (client) => {
        const found = await client.query<{ total: number; marked: number }>(
          "select count(*) filter (where c.operation = 'UPDATE')::int as total, count(*) filter (where c.operation = 'UPDATE' and c.old_row - 'processed_at' = c.new_row - 'processed_at' and c.old_row->'processed_at' = 'null'::jsonb and c.new_row->>'processed_at' is not null)::int as marked from audit_change c where c.table_name = 'summary_outbox'",
        );
        return found.rows[0];
      });
      expect(outboxChanges).toEqual({ total: processed, marked: processed });
    }

    await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: recordingLogger().logger });
    const tables: AuditTable[] = ['audit_event', 'audit_change'];
    for (const database of [CENTRAL, DRIVE_A, DRIVE_B]) {
      for (const table of tables) {
        const check = await checkAuditChain({ url: world.appUrl, database, table });
        expect(check.status, `${database} ${table}`).toBe('ok');
      }
    }
  });

  it('TC-R1-04-21 a change is copied with its version and time', async () => {
    await sw.stateB1();
    const recorded = await sw.summaryRows();
    const changesBefore = await summaryChanges();

    await setPayment(DRIVE_A, 'A-0002', 'paid');
    const { result } = await run();

    expect(result.entries).toEqual([copied('drive_a', 1, 1), copied('drive_b', 0, 0)]);
    const rows = await sw.summaryRows();
    const isA2 = (r: { drive_code: string; application_id: number }): boolean =>
      r.drive_code === 'drive_a' && r.application_id === 2;
    const driveChangedAt = await withAdmin(world, DRIVE_A, async (client) => {
      const found = await client.query<{ changed_at: string }>(
        "select changed_at::text as changed_at from application where application_no = 'A-0002'",
      );
      return found.rows[0]?.changed_at;
    });
    const a2 = rows.find(isA2);
    expect(a2).toMatchObject({ payment_state: 'paid', version: 2, changed_at: driveChangedAt });
    const later = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ later: boolean }>(
        "select copied_at > $1::timestamptz as later from candidate_summary where drive_code = 'drive_a' and application_id = 2",
        [recorded.find(isA2)?.copied_at],
      );
      return found.rows[0]?.later;
    });
    expect(later).toBe(true);
    expect(rows.filter((r) => !isA2(r))).toEqual(recorded.filter((r) => !isA2(r)));
    const changes = await summaryChanges();
    expect(changes.slice(changesBefore.length)).toEqual([
      expect.objectContaining({
        operation: 'UPDATE',
        drive_code: 'drive_a',
        application_id: 2,
        old_version: 1,
        new_version: 2,
      }),
    ]);
  });

  it('TC-R1-04-22 a run with no unprocessed row changes nothing', async () => {
    await sw.stateB1();
    const counts = await auditCounts(world);
    const rows = await sw.summaryRows();

    const { result, lines } = await run();

    expect(result.entries).toEqual([copied('drive_a', 0, 0), copied('drive_b', 0, 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await auditCounts(world)).toEqual(counts);
    expect(levelOf(lines, 'info')).toHaveLength(1);
    expect(levelOf(lines, 'error')).toEqual([]);
  });

  it('TC-R1-04-23 2 runs, one after the other', async () => {
    await stateBF();

    const first = await run();
    const rows = await sw.summaryRows();
    const counts = await auditCounts(world);
    const second = await run();

    expect(first.result.entries).toEqual([copied('drive_a', 6, 6), copied('drive_b', 2, 2)]);
    expect(second.result.entries).toEqual([copied('drive_a', 0, 0), copied('drive_b', 0, 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await auditCounts(world)).toEqual(counts);
  });

  it('TC-R1-04-24 the highest version of 1 application in a batch wins', async () => {
    await sw.stateB();
    const first = F1[0];
    if (first === undefined) throw new Error('F1 is empty');
    await insertApplications(sw.change, DRIVE_A, [{ ...first, paymentState: null }]);
    await setPayment(DRIVE_A, 'A-0001', 'pending');
    await setPayment(DRIVE_A, 'A-0001', 'paid');

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 3, 1));
    expect(await sw.summaryRows()).toEqual([
      expect.objectContaining({ application_id: 1, version: 3, payment_state: 'paid' }),
    ]);
    expect(await summaryChanges()).toEqual([
      expect.objectContaining({
        operation: 'INSERT',
        drive_code: 'drive_a',
        application_id: 1,
        new_version: 3,
      }),
    ]);
    await expectAllProcessed(DRIVE_A, 3);
  });

  it('TC-R1-04-25 an older or an equal version is ignored', async () => {
    await sw.stateB1();
    await setPayment(DRIVE_A, 'A-0002', 'failed');
    await setPayment(DRIVE_A, 'A-0002', 'paid');
    await run();
    const rows = await sw.summaryRows();
    expect(rows.find((r) => r.drive_code === 'drive_a' && r.application_id === 2)).toMatchObject({
      version: 3,
      payment_state: 'paid',
    });
    const changes = await summaryChanges();
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = null where application_id = 2 and version in (2, 3)',
      );
    });

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 2, 0));
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(changes);
    const outbox = await sw.outboxRows(DRIVE_A);
    const a2 = outbox.filter((r) => r.application_id === 2 && r.version >= 2);
    expect(a2).toHaveLength(2);
    expect(a2.filter((r) => r.processed_at === null)).toEqual([]);
  });

  it('TC-R1-04-26 a version that arrives late does not replace a newer version', async () => {
    await sw.stateB1();
    await setPayment(DRIVE_A, 'A-0002', 'failed');
    const started = signal();
    const gate = signal();
    let waited = false;

    // R1 reads version 2, then waits in its drive transaction.
    const r1 = start({
      hooks: {
        async afterDriveRead({ drive }) {
          if (drive !== 'drive_a' || waited) return;
          waited = true;
          started.release();
          await gate.promise;
        },
      },
    });
    await started.promise;
    await setPayment(DRIVE_A, 'A-0002', 'paid');
    const r2 = await run();
    gate.release();
    const r1Result = await r1.done;

    // R2 skips the locked row of version 2 and copies version 3. R1 then writes nothing.
    expect(entryOf(r2.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(entryOf(r1Result, 'drive_a')).toEqual(copied('drive_a', 1, 0));
    const rows = await sw.summaryRows();
    expect(rows.find((r) => r.drive_code === 'drive_a' && r.application_id === 2)).toMatchObject({
      version: 3,
      payment_state: 'paid',
    });
    const a2 = (await summaryChanges()).filter(
      (c) => c.drive_code === 'drive_a' && c.application_id === 2,
    );
    expect(a2.at(-1)?.new_version).toBe(3);
    expect(await versionDowns()).toBe(0);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
    expect(await countOf(DRIVE_B, 'unprocessed')).toBe(0);
  });

  it('TC-R1-04-26 (release first) an old payload with a candidate does not undo a newer release', async () => {
    await sw.stateB1();
    await insertApplications(sw.change, DRIVE_A, [application('A-0007', 'cand-0007')]);
    const started = signal();
    const gate = signal();
    let waited = false;

    // R1 reads the insert of A-0007 (cand-0007, version 1) and waits in its drive transaction.
    const r1 = start({
      hooks: {
        async afterDriveRead({ drive }) {
          if (drive !== 'drive_a' || waited) return;
          waited = true;
          started.release();
          await gate.promise;
        },
      },
    });
    await started.promise;
    // 1 change: A-0007 loses cand-0007 (version 2), and A-0001 gets it (version 2).
    await moveCandidates([
      ['A-0007', null],
      ['A-0001', 'cand-0007'],
    ]);
    const changes = await summaryChanges();
    // R2 skips the locked row and copies the release of A-0007 and the move to A-0001 first. The
    // release has no summary row yet: it inserts a row with candidate_id null and version 2 (lead
    // ruling of the item gate R1-04, finding 1).
    const r2 = await run();
    gate.release();
    const r1Result = await r1.done;

    // R1 then has an older version of A-0007: it writes nothing and clears no candidate.
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 7)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({ candidate_id: 'cand-0007', version: 2 });
    expect(entryOf(r2.result, 'drive_a')).toEqual(copied('drive_a', 2, 2));
    expect(levelOf(r2.lines, 'error')).toEqual([]);
    expect(entryOf(r1Result, 'drive_a')).toEqual(copied('drive_a', 1, 0));
    expect(levelOf(r1.lines, 'error')).toEqual([]);
    expect(rows.filter((r) => r.drive_code === 'drive_a' && r.candidate_id === null)).toEqual([
      expect.objectContaining({ application_id: 7 }),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(
      (await summaryChanges())
        .slice(changes.length)
        .map((c) => [
          c.operation,
          c.application_id,
          c.old_candidate,
          c.new_candidate,
          c.old_version,
          c.new_version,
        ]),
    ).toEqual([
      ['INSERT', 7, null, null, null, 2],
      ['UPDATE', 1, 'cand-0001', 'cand-0007', 1, 2],
    ]);
    expect(await versionDowns()).toBe(0);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
  });

  it('TC-R1-04-27 2 copy runs at the same time', async () => {
    await sw.stateB();
    await Promise.all([
      manyApplications(DRIVE_A, 'A', 1001, 200, 4),
      manyApplications(DRIVE_B, 'B', 1001, 100),
    ]);

    const [one, two] = await Promise.all([run(), run()]);

    const processed = (code: string): number =>
      entryOf(one.result, code).processed + entryOf(two.result, code).processed;
    expect(processed('drive_a')).toBe(1000);
    expect(processed('drive_b')).toBe(100);
    for (const r of [one, two]) {
      expect(r.result.entries.map((e) => e.status)).toEqual(['copied', 'copied']);
    }
    await expectAllProcessed(DRIVE_A, 1000);
    await expectAllProcessed(DRIVE_B, 100);
    const rows = await sw.summaryRows();
    expect(rows).toHaveLength(300);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await sw.summaryMismatches('drive_b')).toBe(0);
    expect(rows.filter((r) => r.drive_code === 'drive_a' && r.version === 5)).toHaveLength(200);
    expect(rows.filter((r) => r.drive_code === 'drive_b' && r.version === 1)).toHaveLength(100);
    const changes = await summaryChanges();
    expect(changes.filter((c) => c.operation === 'INSERT')).toHaveLength(300);
    expect(await versionDowns()).toBe(0);
  }, 300_000);

  it('TC-R1-04-28 a transaction that commits late is copied in a later run', async () => {
    await sw.stateB1();
    const sessionA = await world.as(APP.user, APP.password, DRIVE_A);
    try {
      await sessionA.query('begin');
      await sessionA.query(
        "select set_config('prb.actor_id', $1, true), set_config('prb.actor_role', $2, true), set_config('prb.ip', $3, true), set_config('prb.device', '', true), set_config('prb.request_id', $4, true), set_config('prb.reason', '', true), set_config('prb.order_no', '', true)",
        [CTX_C.actorId, CTX_C.actorRole, CTX_C.ip, CTX_C.requestId],
      );
      await sessionA.query(
        "insert into application (application_no, name, candidate_id, state, stage) values ('A-0040', 'Test A-0040', 'cand-0040', 'submitted', 'application')",
      );
      await insertApplications(sw.change, DRIVE_A, [application('A-0041', 'cand-0041')]);

      const first = await run();

      expect(entryOf(first.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
      const rows = await sw.summaryRows();
      expect(rows.filter((r) => r.application_no === 'A-0041')).toHaveLength(1);
      expect(rows.filter((r) => r.application_no === 'A-0040')).toEqual([]);

      await sessionA.query('commit');
    } finally {
      await sessionA.end();
    }

    const second = await run();

    expect(entryOf(second.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    const rows = await sw.summaryRows();
    expect(rows.filter((r) => r.application_no === 'A-0040')).toEqual([
      expect.objectContaining({ candidate_id: 'cand-0040', version: 1 }),
    ]);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
    const outbox = await sw.outboxRows(DRIVE_A);
    const idOf = (no: string): number | undefined =>
      outbox.find((r) => r.payload.application_no === no)?.id;
    expect(idOf('A-0040')).toBeLessThan(idOf('A-0041') ?? 0);
    const inserts = (await summaryChanges()).filter(
      (c) => c.operation === 'INSERT' && c.drive_code === 'drive_a',
    );
    expect(inserts).toHaveLength(8);
  });

  describe('TC-R1-04-29 the batch boundary', () => {
    it('TC-R1-04-29 1001 rows are 2 batches', async () => {
      await sw.stateB();
      await manyApplications(DRIVE_A, 'A', 5001, 1001);
      const before = await auditCounts(world);

      const { result } = await run();

      expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 1001, 1001));
      expect(await summaryCount('drive_a')).toBe(1001);
      const copies = await events(CENTRAL, 'summary.copy');
      expect(copies.map((e) => [e.object_id, e.new_value])).toEqual([
        ['drive_a', { processed: 1000, written: 1000, ignored: 0 }],
        ['drive_a', { processed: 1, written: 1, ignored: 0 }],
      ]);
      expect(await events(DRIVE_A, 'summary.outbox_processed')).toHaveLength(2);
      const after = await auditCounts(world);
      expect(after[CENTRAL]?.event).toBe((before[CENTRAL]?.event ?? 0) + 2);
      expect(after[DRIVE_A]?.event).toBe((before[DRIVE_A]?.event ?? 0) + 2);
    }, 120_000);

    it('TC-R1-04-29 exactly 1000 rows are 1 batch', async () => {
      await sw.stateB();
      await manyApplications(DRIVE_A, 'A', 5001, 1000);
      const before1000 = await auditCounts(world);

      const exact = await run();

      expect(entryOf(exact.result, 'drive_a')).toEqual(copied('drive_a', 1000, 1000));
      const after1000 = await auditCounts(world);
      expect(after1000[CENTRAL]?.event).toBe((before1000[CENTRAL]?.event ?? 0) + 1);
      expect(after1000[DRIVE_A]?.event).toBe((before1000[DRIVE_A]?.event ?? 0) + 1);
      expect(after1000[DRIVE_B]?.event).toBe(before1000[DRIVE_B]?.event);
    }, 120_000);

    it('TC-R1-04-29 batchSize 1 gives 1 batch for each row', async () => {
      await sw.stateB();
      await manyApplications(DRIVE_A, 'A', 5001, 3);
      const before = await auditCounts(world);

      const { result } = await run({ batchSize: 1 });

      expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 3, 3));
      const after = await auditCounts(world);
      expect(after[CENTRAL]?.event).toBe((before[CENTRAL]?.event ?? 0) + 3);
      expect(after[DRIVE_A]?.event).toBe((before[DRIVE_A]?.event ?? 0) + 3);
      const marks = await events(DRIVE_A, 'summary.outbox_processed');
      expect(marks.map((e) => e.new_value)).toEqual([
        { processed: 1 },
        { processed: 1 },
        { processed: 1 },
      ]);
    });

    it('TC-R1-04-29 a bad batch size is refused before any connection', async () => {
      const url = await deadCentralUrl();
      for (const batchSize of [0, 10001, 1.5]) {
        const log = recordingLogger();
        const error = await rejection(
          runSummaryCopy({ centralDatabaseUrl: url, logger: log.logger, batchSize }),
        );
        expect(error).toBeInstanceOf(SummaryError);
        expect(error).toMatchObject({ code: 'invalid_batch_size' });
        expect(log.lines).toEqual([]);
      }
    });
  });

  it('TC-R1-04-30 a drive server that is stopped does not stop the run', async () => {
    const s2 = await startSecondServer();
    try {
      await bootstrapRoles(s2.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
      });
      await sw.stateB1('drive_c');
      await createDriveDatabase(
        { code: 'drive_big', host: s2.host, port: s2.port },
        { url: world.migratorUrl },
      );
      const url = new URL(s2.adminUrl);
      url.username = APP.user;
      url.password = APP.password;
      url.pathname = `/${driveDb('drive_big')}`;
      const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
      pool.on('error', () => undefined);
      const big = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
      try {
        const bigRows = ['C-0001', 'C-0002', 'C-0003'].map((no, i) =>
          application(no, `cand-200${String(i + 1)}`),
        );
        await insertApplications(
          (_database, objectId, fn) => withAudit(big, { ...CTX_C, objectId }, fn),
          driveDb('drive_big'),
          bigRows,
        );
      } finally {
        await big.destroy();
      }
      await insertApplications(sw.change, driveDb('drive_c'), [application('D-0001', 'cand-2004')]);
      await setPayment(DRIVE_A, 'A-0002', 'paid');
      await s2.stop();

      const first = await run();

      expect(first.result.entries).toEqual([
        copied('drive_a', 1, 1),
        copied('drive_b', 0, 0),
        { drive: 'drive_big', status: 'unavailable', processed: 0, written: 0, ignored: 0 },
        copied('drive_c', 1, 1),
      ]);
      const errors = levelOf(first.lines, 'error');
      expect(errors.map((line) => line.fields)).toEqual([
        { event: 'summary_drive_unavailable', job: 'summary-copy', drive: 'drive_big' },
      ]);
      expectNoText([first.lines, first.result], [APP_PASSWORD, 'postgres://']);
      expect(await countOf(CENTRAL, 'summary_drive_big')).toBe(0);

      await s2.start();
      const second = await run();

      expect(entryOf(second.result, 'drive_big')).toEqual(copied('drive_big', 3, 3));
      expect(await summaryCount('drive_big')).toBe(3);
    } finally {
      await s2.remove();
    }
  }, 180_000);

  it('TC-R1-04-31 a drive that is not ready is skipped', async () => {
    await sw.stateB1();
    await addUnreadyDrives(world);

    const { result, lines } = await run();

    const skipped = (drive: string): SummaryCopyEntry => ({
      drive,
      status: 'skipped',
      processed: 0,
      written: 0,
      ignored: 0,
    });
    expect(result.entries).toEqual([
      copied('drive_a', 0, 0),
      copied('drive_b', 0, 0),
      skipped('drive_c1'),
      skipped('drive_f1'),
    ]);
    expect(levelOf(lines, 'error')).toEqual([]);
  });

  it('TC-R1-04-32 the central database is not reachable', async () => {
    await sw.stateB();
    await insertApplications(sw.change, DRIVE_A, F1);
    const url = await deadCentralUrl();
    const log = recordingLogger();

    const error = await rejection(runSummaryCopy({ centralDatabaseUrl: url, logger: log.logger }));

    expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    const outbox = await sw.outboxRows(DRIVE_A);
    expect(outbox).toHaveLength(6);
    expect(outbox.filter((r) => r.processed_at !== null)).toEqual([]);
    expectNoText(log.lines, [APP_PASSWORD, 'postgres://']);
  });

  it('TC-R1-04-33 a failure after the central commit is safe to repeat', async () => {
    await stateBF();
    await withAdmin(world, DRIVE_A, async (admin) => {
      await admin.query(
        "create function test_fail() returns trigger language plpgsql as $$ begin raise exception 'test_fail' using errcode = 'P0001'; end $$",
      );
      await admin.query(
        'create trigger test_fail before update on summary_outbox for each row execute function test_fail()',
      );
    });

    const first = start();
    const error = await rejection(first.done);

    expect(error).toBeInstanceOf(SummaryJobError);
    expect(error).toMatchObject({ code: 'drives_failed' });
    const rows = await sw.summaryRows();
    expect(rows.filter((r) => r.drive_code === 'drive_a')).toHaveLength(6);
    expect(rows.filter((r) => r.drive_code === 'drive_b')).toHaveLength(2);
    const outboxA = await sw.outboxRows(DRIVE_A);
    expect(outboxA).toHaveLength(6);
    expect(outboxA.filter((r) => r.processed_at !== null)).toEqual([]);
    await expectAllProcessed(DRIVE_B, 2);
    const errors = levelOf(first.lines, 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toMatchObject({
      event: 'summary_drive_failed',
      job: 'summary-copy',
      drive: 'drive_a',
      errorCode: 'P0001',
    });
    expect(JSON.stringify(errors[0])).not.toContain('test_fail');
    expect(levelOf(first.lines, 'info')).toHaveLength(1);
    expect(await events(DRIVE_A, 'summary.outbox_processed')).toEqual([]);
    const changes = await summaryChanges();
    expect(changes).toHaveLength(8);

    await withAdmin(world, DRIVE_A, async (admin) => {
      await admin.query('drop trigger test_fail on summary_outbox');
    });
    const second = await run();

    expect(second.result.entries).toEqual([copied('drive_a', 6, 0), copied('drive_b', 0, 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(changes);
    await expectAllProcessed(DRIVE_A, 6);
  });

  it('TC-R1-04-34 the drive of a summary row comes from the database that the job reads', async () => {
    await sw.stateB1();
    const ofCandidate = async (): Promise<unknown[]> =>
      (await sw.summaryRows()).filter((r) => r.candidate_id === 'cand-0001');
    const before = await ofCandidate();
    expect(before).toEqual([
      expect.objectContaining({
        drive_code: 'drive_a',
        application_id: 1,
        application_no: 'A-0001',
      }),
      expect.objectContaining({
        drive_code: 'drive_b',
        application_id: 1,
        application_no: 'B-0001',
      }),
    ]);

    await setPayment(DRIVE_B, 'B-0001', 'refunded');
    await run();

    const after = await ofCandidate();
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toMatchObject({
      drive_code: 'drive_b',
      application_id: 1,
      payment_state: 'refunded',
      version: 2,
    });
    expect((await summaryChanges()).at(-1)).toMatchObject({
      operation: 'UPDATE',
      drive_code: 'drive_b',
      application_id: 1,
      new_version: 2,
    });
    for (const database of [DRIVE_A, DRIVE_B]) {
      const keys = await withAdmin(world, database, async (client) => {
        const found = await client.query<{ n: number }>(
          "select count(*)::int as n from summary_outbox o, jsonb_object_keys(o.payload) k where k like '%drive%'",
        );
        return found.rows[0]?.n;
      });
      expect(keys).toBe(0);
    }
  });

  it('TC-R1-04-35 (copy) Bengali text, 1000 characters and SQL text are copied as they are', async () => {
    await sw.stateB();
    const bengali = 'আ-০০০১';
    const long = `A-${'9'.repeat(998)}`;
    const sqlText = "x'); drop table candidate_summary; --";
    await insertApplications(sw.change, DRIVE_A, [
      { ...application(bengali, 'cand-3001'), state: 'জমা' },
      application(long, 'cand-3002'),
      application(sqlText, 'cand-3003'),
    ]);

    await run();

    const driveValues = await withAdmin(world, DRIVE_A, async (client) => {
      const found = await client.query<{ application_no: string; state: string }>(
        'select application_no::text as application_no, state::text as state from application order by id',
      );
      return found.rows;
    });
    const central = await withAdmin(world, CENTRAL, async (client) => {
      const table = await client.query<{ name: string | null }>(
        "select to_regclass('public.candidate_summary')::text as name",
      );
      const equal = await client.query<{ n: number }>(
        "select count(*)::int as n from candidate_summary s join jsonb_to_recordset($1::jsonb) as d(application_no text, state text) on s.application_no::text = d.application_no and s.application_state::text = d.state where s.drive_code = 'drive_a'",
        [JSON.stringify(driveValues)],
      );
      const rows = await client.query<{ application_no: string; application_state: string }>(
        'select application_no, application_state from candidate_summary order by application_id',
      );
      const bengaliCount = await client.query<{ n: number }>(
        'select count(*)::int as n from candidate_summary where application_no = $1',
        [bengali],
      );
      return {
        table: table.rows[0]?.name,
        equal: equal.rows[0]?.n,
        rows: rows.rows,
        bengaliCount: bengaliCount.rows[0]?.n,
      };
    });
    expect(central.table).toBe('candidate_summary');
    expect(central.rows).toHaveLength(3);
    expect(central.equal).toBe(3);
    const points = (text: string | undefined): number[] =>
      Array.from(text ?? '').map((c) => c.codePointAt(0) ?? -1);
    expect(central.rows.map((r) => points(r.application_no))).toEqual(
      [bengali, long, sqlText].map(points),
    );
    expect(central.rows.map((r) => points(r.application_state))).toEqual(
      ['জমা', 'submitted', 'submitted'].map(points),
    );
    expect(points(central.rows[1]?.application_no)).toHaveLength(1000);
    expect(central.bengaliCount).toBe(1);
  });

  // Lead ruling of the item gate R1-04 (finding 1): each payload, also one without a candidate,
  // goes through the upsert. An application without a candidate gets a summary row with
  // candidate_id null, so the version of a release is always kept.
  it('TC-R1-04-36 an application without a candidate has a summary row with candidate_id null', async () => {
    await sw.stateB1();
    await insertApplications(sw.change, DRIVE_A, [application('A-0009', null)]);
    const changes = await summaryChanges();

    const first = await run();

    expect(entryOf(first.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect((await sw.summaryRows()).filter((r) => r.application_no === 'A-0009')).toEqual([
      expect.objectContaining({ application_id: 7, candidate_id: null, version: 1 }),
    ]);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect((await summaryChanges()).slice(changes.length)).toEqual([
      expect.objectContaining({ operation: 'INSERT', new_candidate: null, new_version: 1 }),
    ]);
    const firstChanges = await summaryChanges();

    await setCandidate(DRIVE_A, 'A-0009', 'cand-0009');
    const second = await run();

    expect(entryOf(second.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect((await sw.summaryRows()).filter((r) => r.application_no === 'A-0009')).toEqual([
      expect.objectContaining({ candidate_id: 'cand-0009', version: 2 }),
    ]);
    expect((await summaryChanges()).slice(firstChanges.length)).toEqual([
      expect.objectContaining({
        operation: 'UPDATE',
        old_candidate: null,
        new_candidate: 'cand-0009',
        old_version: 1,
        new_version: 2,
      }),
    ]);
  });

  // Lead ruling of the item gate R1-04 (finding 1): a payload without a candidate is written only
  // when its version is higher (or equal with other values), as each other payload.
  it('TC-R1-04-36 (old payload without a candidate) a copy of it again writes nothing', async () => {
    await sw.stateB1();
    await insertApplications(sw.change, DRIVE_A, [application('A-0009', null)]);
    await run();
    await setCandidate(DRIVE_A, 'A-0009', 'cand-0009');
    await run();
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 7)).toMatchObject({ candidate_id: 'cand-0009', version: 2 });
    const changes = await summaryChanges();
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = null where application_id = 7 and version = 1',
      );
    });
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(1);

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 1, 0));
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(changes);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-04-37 the candidate of an application changes', async () => {
    await sw.stateB1();

    await setCandidate(DRIVE_A, 'A-0003', 'cand-0099');
    await run();

    const rows = await sw.summaryRows();
    expect(rows.find((r) => r.drive_code === 'drive_a' && r.application_id === 3)).toMatchObject({
      candidate_id: 'cand-0099',
      version: 2,
    });
    expect(
      rows.filter((r) => r.drive_code === 'drive_a' && r.candidate_id === 'cand-0003'),
    ).toEqual([]);
    expect((await summaryChanges()).at(-1)).toMatchObject({
      operation: 'UPDATE',
      application_id: 3,
      old_candidate: 'cand-0003',
      new_candidate: 'cand-0099',
    });
  });

  it('TC-R1-04-37 (move) a candidate moves to an other application in 1 change', async () => {
    await sw.stateB1();
    const changes = await summaryChanges();

    await moveCandidates([
      ['A-0003', null],
      ['A-0005', 'cand-0003'],
    ]);
    const first = await run();

    expect(first.result.entries).toEqual([copied('drive_a', 2, 2), copied('drive_b', 0, 0)]);
    expect(levelOf(first.lines, 'error')).toEqual([]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rowOf(rows, 'drive_a', 5)).toMatchObject({ candidate_id: 'cand-0003', version: 2 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const added = (await summaryChanges())
      .slice(changes.length)
      .sort((x, y) => x.application_id - y.application_id);
    expect(added).toEqual([
      expect.objectContaining({
        operation: 'UPDATE',
        application_id: 3,
        old_candidate: 'cand-0003',
        new_candidate: null,
        old_version: 1,
        new_version: 2,
      }),
      expect.objectContaining({
        operation: 'UPDATE',
        application_id: 5,
        old_candidate: 'cand-0005',
        new_candidate: 'cand-0003',
        old_version: 1,
        new_version: 2,
      }),
    ]);

    const second = await run();

    expect(second.result.entries).toEqual([copied('drive_a', 0, 0), copied('drive_b', 0, 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
  });

  it('TC-R1-04-37 (move) the release first, then the new candidate, in 2 runs', async () => {
    await sw.stateB1();

    await moveCandidates([['A-0003', null]]);
    const first = await run();
    await moveCandidates([['A-0005', 'cand-0003']]);
    const second = await run();

    expect(entryOf(first.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(entryOf(second.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(levelOf([...first.lines, ...second.lines], 'error')).toEqual([]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rowOf(rows, 'drive_a', 5)).toMatchObject({ candidate_id: 'cand-0003', version: 2 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await versionDowns()).toBe(0);
  });

  it('TC-R1-04-37 (candidate moved, lost release) the copy clears the candidate of the other row', async () => {
    await sw.stateB1();
    // 1 audited change: A-0002 loses cand-0002 (and gets payment_state paid), A-0001 gets it.
    await sw.change(DRIVE_A, 'A-0002', async (trx) => {
      await sql`update application set candidate_id = null, payment_state = 'paid'
        where application_no = 'A-0002'`.execute(trx);
      await sql`update application set candidate_id = 'cand-0002'
        where application_no = 'A-0001'`.execute(trx);
    });
    // The release is lost: the outbox row of A-0002 is marked as admin, with the triggers on.
    const marked = await withAdmin(world, DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = clock_timestamp() where application_id = 2 and processed_at is null',
      );
      const found = await admin.query<{ n: number }>(
        "select count(*)::int as n from audit_change where table_name = 'summary_outbox' and operation = 'UPDATE' and db_user <> 'prb_app' and (new_row->>'application_id')::int = 2",
      );
      return found.rows[0]?.n;
    });
    expect(marked).toBe(1);
    const changes = await summaryChanges();

    const { result } = await run();

    expect(result.entries).toEqual([copied('drive_a', 1, 1), copied('drive_b', 0, 0)]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({ candidate_id: 'cand-0002', version: 2 });
    // The clear keeps the version and the other values of A-0002.
    expect(rowOf(rows, 'drive_a', 2)).toMatchObject({
      candidate_id: null,
      payment_state: 'pending',
      version: 1,
    });
    const added = (await summaryChanges()).slice(changes.length);
    expect(
      added.map((c) => [
        c.operation,
        c.application_id,
        c.old_candidate,
        c.new_candidate,
        c.old_version,
        c.new_version,
        c.actor_id,
      ]),
    ).toEqual([
      ['UPDATE', 2, 'cand-0002', null, 1, 1, 'summary-copy'],
      ['UPDATE', 1, 'cand-0001', 'cand-0002', 1, 2, 'summary-copy'],
    ]);
    expect((await events(CENTRAL, 'summary.copy')).at(-1)?.new_value).toEqual({
      processed: 1,
      written: 1,
      ignored: 0,
    });

    // The rebuild repairs the other values of A-0002.
    const rebuilt = await runSummaryRebuild({
      centralDatabaseUrl: world.appUrl,
      logger: recordingLogger().logger,
    });

    expect(entryOf2(rebuilt.entries, 'drive_a')).toMatchObject({ written: 1, unchanged: 5 });
    expect(rowOf(await sw.summaryRows(), 'drive_a', 2)).toMatchObject({
      candidate_id: null,
      payment_state: 'paid',
      version: 2,
    });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-04-37 (candidate moved, old outbox row) the copy after a rebuild ends equal to the drive', async () => {
    await stateBF();
    // cand-0001 moves from A-0001 to the new A-0007 in 1 change. The rebuild then writes the
    // summary before the copy: the outbox rows are still unprocessed. A-0001 (no candidate) gets
    // a summary row with candidate_id null and version 2 (lead ruling of the item gate R1-04,
    // finding 1: a row without a candidate is upserted too).
    await sw.change(DRIVE_A, 'A-0001', async (trx) => {
      await sql`update application set candidate_id = null
        where application_no = 'A-0001'`.execute(trx);
      await sql`insert into application (application_no, name, candidate_id, state, stage)
        values ('A-0007', 'Test A-0007', 'cand-0001', 'submitted', 'application')`.execute(trx);
    });
    await runSummaryRebuild({ centralDatabaseUrl: world.appUrl, logger: recordingLogger().logger });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 1)).toMatchObject({
      candidate_id: null,
      version: 2,
    });
    const changes = await summaryChanges();

    // Batch size 1: each old payload is 1 batch. The old payload of A-0001 (cand-0001, version 1)
    // finds the summary row of A-0001 with version 2: it clears no candidate and writes nothing.
    // The other payloads are equal to the summary rows. No summary row changes.
    const { result } = await run({ batchSize: 1 });

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 8, 0));
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await summaryChanges()).toEqual(changes);
    // A second run changes nothing.
    const second = await run();
    expect(entryOf(second.result, 'drive_a')).toEqual(copied('drive_a', 0, 0));
    expect(await summaryChanges()).toEqual(changes);
  });

  it('TC-R1-04-37 (move) the new candidate first, then the release, in 2 runs at the same time', async () => {
    await sw.stateB1();
    await moveCandidates([['A-0003', null]]);
    await moveCandidates([['A-0005', 'cand-0003']]);
    const started = signal();
    const gate = signal();
    let waited = false;

    // R1 reads only the release (batch size 1) and waits. R2 skips that locked row and copies
    // the new candidate while the summary row of A-0003 still has it: R2 clears the candidate of
    // A-0003 (the version stays 1), writes A-0005 and marks its outbox row. Then R1 writes the
    // release of A-0003 (version 2), and its next batch is empty.
    const changes = await summaryChanges();
    const r1 = start({
      batchSize: 1,
      hooks: {
        async afterDriveRead({ drive }) {
          if (drive !== 'drive_a' || waited) return;
          waited = true;
          started.release();
          await gate.promise;
        },
      },
    });
    await started.promise;
    const r2 = start();
    const r2Result = await r2.done;
    gate.release();
    const r1Result = await r1.done;

    expect(entryOf(r2Result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(levelOf(r2.lines, 'error')).toEqual([]);
    expect(entryOf(r1Result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(
      (await summaryChanges())
        .slice(changes.length)
        .map((c) => [
          c.application_id,
          c.old_candidate,
          c.new_candidate,
          c.old_version,
          c.new_version,
        ]),
    ).toEqual([
      [3, 'cand-0003', null, 1, 1],
      [5, 'cand-0005', 'cand-0003', 1, 2],
      [3, null, null, 1, 2],
    ]);
    expect(levelOf(r1.lines, 'error')).toEqual([]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rowOf(rows, 'drive_a', 5)).toMatchObject({ candidate_id: 'cand-0003', version: 2 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);

    const third = await run();

    expect(third.result.entries).toEqual([copied('drive_a', 0, 0), copied('drive_b', 0, 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
  });

  it('TC-R1-04-32 (during a drive) the central database stops before the central write', async () => {
    await stateBF();
    const proxy = await centralProxy();
    const log = recordingLogger();
    let stopped = false;

    const error = await rejection(
      runSummaryCopy({
        centralDatabaseUrl: proxy.url,
        logger: log.logger,
        hooks: {
          async beforeCentralWrite() {
            if (stopped) return;
            stopped = true;
            await proxy.close();
          },
        },
      }),
    );

    expect(stopped).toBe(true);
    expect(isUnavailable(error)).toBe(true);
    expect(error).not.toBeInstanceOf(SummaryJobError);
    // The run stops at once: no line for the drive, no info line, no later drive.
    expect(log.lines).toEqual([]);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(6);
    expect(await countOf(DRIVE_B, 'unprocessed')).toBe(2);
    expect(await sw.summaryRows()).toEqual([]);
    expect(await events(DRIVE_A, 'summary.outbox_processed')).toEqual([]);
  });

  it('TC-R1-04-05 (withAudit) prb_app marks an outbox row in withAudit and cannot change it', async () => {
    await sw.stateB1();
    const driveA = world.appDb(DRIVE_A);
    const o1 = (await sw.outboxRows(DRIVE_A)).find((r) => r.application_id === 1)?.id;
    const before = await auditCounts(world);

    const payload = await sqlState(
      withAudit(driveA, { ...CTX_S }, async (trx) => {
        await sql`update summary_outbox set payload = '{}' where id = ${o1}`.execute(trx);
      }),
    );
    const marked = await withAudit(driveA, { ...CTX_S }, async (trx) => {
      const result = await sql`update summary_outbox set processed_at = now()
        where id = ${o1}`.execute(trx);
      return result.numAffectedRows;
    });

    expect(payload).toBe('42501');
    expect(marked).toBe(1n);
    const after = await auditCounts(world);
    expect(after[DRIVE_A]).toEqual({
      event: (before[DRIVE_A]?.event ?? 0) + 1,
      change: (before[DRIVE_A]?.change ?? 0) + 1,
    });
    const last = await withAdmin(world, DRIVE_A, async (client) => {
      const found = await client.query<{ table_name: string; operation: string; actor_id: string }>(
        'select table_name, operation, actor_id from audit_change order by id desc limit 1',
      );
      return found.rows[0];
    });
    expect(last).toEqual({
      table_name: 'summary_outbox',
      operation: 'UPDATE',
      actor_id: 'test-job',
    });
  });

  it('TC-R1-04-16 (job part) the copy job copies a change with SQL', async () => {
    await sw.stateB1();
    await world.sqlWriter1();
    await withLogin(world, SQL_WRITER_1, DRIVE_A, async (client) => {
      await client.query(
        "update application set payment_state = 'paid' where application_no = 'A-0002'",
      );
    });

    await run();

    const rows = await sw.summaryRows();
    expect(rows.find((r) => r.drive_code === 'drive_a' && r.application_id === 2)).toMatchObject({
      payment_state: 'paid',
      version: 2,
    });
    expect((await summaryChanges()).at(-1)).toEqual(
      expect.objectContaining({
        operation: 'UPDATE',
        application_id: 2,
        new_version: 2,
        db_user: 'prb_app',
        actor_id: 'summary-copy',
        actor_role: 'system',
      }),
    );
  });

  it('TC-R1-04-17 (job part) the summary has the last of 20 versions', async () => {
    await sw.stateB1();
    const db = world.appDb(DRIVE_A, 20);
    const states = Array.from({ length: 20 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`);
    // An admin session holds the lock of the row, so the 20 updates wait at the same time.
    const admin = await world.admin(DRIVE_A);
    try {
      await admin.query('begin');
      await admin.query("select 1 from application where application_no = 'A-0001' for update");
      const updates = states.map((state) =>
        withAudit(db, { ...CTX_C, objectId: 'A-0001' }, async (trx) => {
          await sql`update application set payment_state = ${state}
            where application_no = 'A-0001'`.execute(trx);
        }),
      );
      const settled = Promise.allSettled(updates);
      await waitForLockWaiters(20);
      await admin.query('commit');
      expect((await settled).filter((r) => r.status === 'rejected')).toEqual([]);
    } finally {
      await admin.end();
    }

    const { result } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 20, 1));
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const rows = await sw.summaryRows();
    expect(rows.find((r) => r.drive_code === 'drive_a' && r.application_id === 1)?.version).toBe(
      21,
    );
    expect((await summaryChanges()).at(-1)).toMatchObject({
      operation: 'UPDATE',
      application_id: 1,
      old_version: 1,
      new_version: 21,
    });
  });

  // Item plan L6: a delete payload is a normal payload. The summary row stays, marked deleted.
  it('TC-R1-04-73 the copy of a delete marks the summary row; an older payload after it is ignored', async () => {
    await sw.stateB1();
    const before = await sw.summaryRows();
    expect(rowOf(before, 'drive_a', 3)).toMatchObject({
      candidate_id: 'cand-0003',
      version: 1,
      deleted: false,
    });
    const changes = await summaryChanges();
    await deleteApplication(DRIVE_A, 'A-0003');

    const first = await run();

    expect(entryOf(first.result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(levelOf(first.lines, 'error')).toEqual([]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toEqual({
      ...rowOf(before, 'drive_a', 3),
      candidate_id: null,
      version: 2,
      deleted: true,
      changed_at: expect.any(String) as unknown,
      copied_at: expect.any(String) as unknown,
    });
    expect(rows.filter((r) => r.application_id !== 3 || r.drive_code !== 'drive_a')).toEqual(
      before.filter((r) => r.application_id !== 3 || r.drive_code !== 'drive_a'),
    );
    expect((await summaryChanges()).slice(changes.length)).toEqual([
      expect.objectContaining({
        operation: 'UPDATE',
        drive_code: 'drive_a',
        application_id: 3,
        old_candidate: 'cand-0003',
        new_candidate: null,
        old_version: 1,
        new_version: 2,
        old_deleted: false,
        new_deleted: true,
        db_user: 'prb_app',
        actor_id: 'summary-copy',
      }),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const afterDelete = await summaryChanges();

    // The older payload of A-0003 (version 1) comes again.
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = null where application_id = 3 and version = 1',
      );
    });
    const second = await run();

    expect(entryOf(second.result, 'drive_a')).toEqual(copied('drive_a', 1, 0));
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(afterDelete);
    expect(await countOf(DRIVE_A, 'unprocessed')).toBe(0);
  });

  it('TC-R1-04-74 the delete of an application with no summary row inserts a marked row', async () => {
    await sw.stateB1();
    const changes = await summaryChanges();
    await insertApplications(sw.change, DRIVE_A, [application('A-0009', 'cand-0009')]);
    await deleteApplication(DRIVE_A, 'A-0009');

    const { result, lines } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 2, 1));
    expect(levelOf(lines, 'error')).toEqual([]);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 7)).toMatchObject({
      application_no: 'A-0009',
      candidate_id: null,
      version: 2,
      deleted: true,
    });
    expect((await summaryChanges()).slice(changes.length)).toEqual([
      expect.objectContaining({
        operation: 'INSERT',
        drive_code: 'drive_a',
        application_id: 7,
        new_candidate: null,
        new_version: 2,
        new_deleted: true,
        actor_id: 'summary-copy',
      }),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-04-77 an application with an empty application number is copied', async () => {
    await sw.stateB1();
    const changes = await summaryChanges();
    await insertApplications(sw.change, DRIVE_A, [application('', 'cand-0009')]);

    const { result, lines } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 1, 1));
    expect(levelOf(lines, 'error')).toEqual([]);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 7)).toMatchObject({
      application_no: '',
      candidate_id: 'cand-0009',
      version: 1,
    });
    expect((await summaryChanges()).slice(changes.length)).toEqual([
      expect.objectContaining({
        operation: 'INSERT',
        drive_code: 'drive_a',
        application_id: 7,
        actor_id: 'summary-copy',
      }),
    ]);
  });

  it('TC-R1-04-75 the candidate of a deleted application gets a new application in the same drive', async () => {
    await sw.stateB1();
    await deleteApplication(DRIVE_A, 'A-0001');
    await insertApplications(sw.change, DRIVE_A, [application('A-0009', 'cand-0001')]);

    const { result, lines } = await run();

    expect(entryOf(result, 'drive_a')).toEqual(copied('drive_a', 2, 2));
    expect(levelOf(lines, 'error')).toEqual([]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({
      application_no: 'A-0001',
      candidate_id: null,
      version: 2,
      deleted: true,
    });
    expect(rowOf(rows, 'drive_a', 7)).toMatchObject({
      application_no: 'A-0009',
      candidate_id: 'cand-0001',
      version: 1,
      deleted: false,
    });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await versionDowns()).toBe(0);
  });

  it('TC-R1-04-69 (copy) no personal value in the logs, the results and the summary columns', async () => {
    await stateBF();

    const { result, lines } = await run();

    expectNoText([lines, result], [APP_PASSWORD, 'postgres://', 'A-000', 'cand-000']);
    for (const database of [DRIVE_A, DRIVE_B]) {
      const outbox = await sw.outboxRows(database);
      expect(outbox.length).toBeGreaterThan(0);
      for (const row of outbox) {
        expect(Object.keys(row.payload).sort()).toEqual([...PAYLOAD_KEYS].sort());
      }
    }
    const columns = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'candidate_summary' order by ordinal_position",
      );
      return found.rows.map((r) => r.column_name);
    });
    expect(columns).toEqual(SUMMARY_COLUMNS);
  });
});
