// R1-65: each run of the hourly anchor job (R1-41) writes its result to the central table
// audit_anchor_run: 1 row for each database and audit table, also for a failed run (owner answer
// Q3 of 2026-12-14). The run table is not a source of truth: the write-once anchors are. The audit
// world of packages/audit/test stands for W: drive_a for kpsi26, drive_b for wbpc26, drive_c (a
// ready row whose port is closed) for kpc26, drive_n for wbn26, drive_s (creating) for wbps26 and
// drive_x (failed) for wbx26. Each test uses a new bucket.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import {
  APP_PASSWORD,
  MIGRATOR,
  MIGRATOR_PASSWORD,
  driveDb,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuditJobError,
  createS3AuditStore,
  runAuditDailyCopy,
  runAuditLink,
  type AuditAnchorEntry,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B, ROW_IP, ROW_NAME } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  RETENTION_DAYS,
  anchorObjects,
  anchorsOf,
  linesAt,
  listVersions,
  recorder,
  runAnchor,
  runCheck,
  type AnchorRun,
  type LogLine,
} from './support/anchor-world.js';
import {
  L0_ROWS,
  R1,
  R1_UTC,
  R2,
  R3,
  runRows,
  seedRun,
  stateL0,
  type RunRow,
} from './support/run-world.js';

const DRIVE_C = driveDb('drive_c');
const DRIVE_N = driveDb('drive_n');
const DRIVE_S = driveDb('drive_s');
const DRIVE_X = driveDb('drive_x');
const CODES = [
  'lock_timeout',
  'table_failed',
  'bucket_not_write_once',
  'storage_error',
  'central_failed',
  'anchor_invalid',
];
const CHECK_AT = '2026-12-17T10:30:00+05:30';
const SRC = new URL('../src/', import.meta.url);
const WORKER_SRC = new URL('../../../apps/worker/src/', import.meta.url);

let world: AuditWorld;
let s3: StartedObjectStore;
let root: S3Client;
let buckets = 0;
// The log lines of the runs of TC-R1-65-01, 03, 06, 08, 09 and 10, as JSON text (TC-R1-65-13).
const logged: string[] = [];

beforeAll(async () => {
  [world, s3] = await Promise.all([startAuditWorld(), startObjectStore()]);
  root = new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: s3.rootKeys,
    forcePathStyle: true,
  });
});

afterAll(async () => {
  root.destroy();
  await Promise.all([s3.stop(), world.stop()]);
});

function keep(run: AnchorRun): AnchorRun {
  for (const line of run.lines) logged.push(JSON.stringify(line));
  return run;
}

// --- the store

async function fresh(lock = true): Promise<{ bucket: string; store: AuditStore }> {
  buckets += 1;
  const bucket = `prb-run-${String(buckets)}`;
  await root.send(
    new CreateBucketCommand({
      Bucket: bucket,
      ...(lock ? { ObjectLockEnabledForBucket: true } : {}),
    }),
  );
  const store = createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey: s3.workerKeys.secretAccessKey,
  });
  return { bucket, store };
}

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

// --- the drives

// drive_c: a ready drive whose port is closed (kpc26).
async function addClosedDrive(): Promise<void> {
  const port = await closedPort();
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    await client.query(
      "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_c', '127.0.0.1', $1, 'prb_drive_drive_c', 'ready')",
      [port],
    );
  });
}

// drive_s (creating) and drive_x (failed): rows of drive_database only.
async function addUnreadyDrives(): Promise<void> {
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    await client.query(
      "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_s', $1, $2, 'prb_drive_drive_s', 'creating'), ('drive_x', $1, $2, 'prb_drive_drive_x', 'failed')",
      [world.host, world.port],
    );
  });
}

// A session of the database that holds the link lock (7263, n) in an open transaction.
async function holdLinkLock(database: string, n: 1 | 2): Promise<() => Promise<void>> {
  const client = await world.admin(database);
  await client.query('begin');
  await client.query('select pg_catalog.pg_advisory_xact_lock(7263, $1::int)', [n]);
  return async () => {
    await client.query('rollback');
    await client.end();
  };
}

// --- the rows

type Tuple = [string | null, string | null, string, string | null, string | null];

// (database_name, table_name, status, last_seq, error_code) of each row.
function tuples(rows: readonly RunRow[]): Tuple[] {
  return rows.map((row) => [
    row.database_name,
    row.table_name,
    row.status,
    row.last_seq,
    row.error_code,
  ]);
}

const L0_TUPLES: Tuple[] = L0_ROWS.map(([database, table, status, seq]) => [
  database,
  table,
  status,
  seq,
  null,
]);

function both(database: string, status: string, code: string | null = null): Tuple[] {
  return ANCHOR_TABLES.map((table) => [database, table, status, null, code]);
}

function entryTuples(entries: readonly AuditAnchorEntry[] | undefined): Tuple[] {
  return (entries ?? []).map((entry) => [
    entry.database,
    entry.table,
    entry.status,
    entry.seq === null ? null : String(entry.seq),
    null,
  ]);
}

async function auditRows(database: string): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    const event = await admin.query<{ line: string }>(
      'select pg_catalog.to_jsonb(t)::text as line from audit_event t order by t.id',
    );
    const change = await admin.query<{ line: string }>(
      'select pg_catalog.to_jsonb(t)::text as line from audit_change t order by t.id',
    );
    return [...event.rows, ...change.rows].map((row) => row.line);
  });
}

interface RunEvent {
  actor_id: string | null;
  actor_role: string;
}

async function runEvents(): Promise<RunEvent[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<RunEvent>(
      "select actor_id, actor_role from audit_event where action = 'audit.anchor_run' order by id",
    );
    return result.rows;
  });
}

async function runChanges(): Promise<{ operation: string; actor_id: string | null }[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<{ operation: string; actor_id: string | null }>(
      "select operation, actor_id from audit_change where table_name = 'audit_anchor_run' order by id",
    );
    return result.rows;
  });
}

function recordFailedLines(lines: readonly LogLine[]): Record<string, unknown>[] {
  return linesAt(lines, 'error').filter(
    (fields) => (fields as Record<string, unknown>).event === 'audit_anchor_run_record_failed',
  ) as Record<string, unknown>[];
}

function expectRecordFailedLine(lines: readonly LogLine[]): void {
  const found = recordFailedLines(lines);
  expect(found).toHaveLength(1);
  expect(Object.keys(found[0] ?? {}).sort()).toEqual(['errorCode', 'errorName', 'event']);
  expect(found[0]?.errorCode).toBe('42501');
  expect(typeof found[0]?.errorName).toBe('string');
}

// The anchor of the table in the anchor objects of the bucket: its seq text.
async function anchorSeq(bucket: string, database: string, table: AuditTable): Promise<unknown> {
  const anchors = anchorsOf(await anchorObjects(root, bucket));
  return anchors.find((anchor) => anchor.database === database && anchor.table === table)?.seq;
}

describe('runAuditAnchor: the run rows (R1-65)', () => {
  it('TC-R1-65-01 a run writes 1 row for each of the 6 tables', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world);

    const run = keep(await runAnchor(world, store, R1));

    expect(run.error).toBeUndefined();
    expect(run.entries?.map((entry) => entry.status)).toEqual(Array(6).fill('anchored'));
    const rows = await runRows(world);
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((row) => row.run_id)).size).toBe(1);
    expect(rows.every((row) => row.run_at === R1_UTC)).toBe(true);
    expect(tuples(rows)).toEqual(L0_TUPLES);
    const anchors = anchorsOf(await anchorObjects(root, bucket));
    for (const row of rows) {
      const anchor = anchors.find(
        (a) => a.database === row.database_name && a.table === row.table_name,
      );
      expect(anchor?.seq).toBe(row.last_seq);
    }
  });

  it('TC-R1-65-02 skipped and unavailable tables get their own row', async () => {
    const { store } = await fresh();
    await stateL0(world);
    await addClosedDrive();
    await addUnreadyDrives();

    const run = await runAnchor(world, store, R1);

    expect(run.error).toBeUndefined();
    const rows = await runRows(world);
    expect(tuples(rows)).toEqual([
      ...L0_TUPLES,
      ...both(DRIVE_C, 'unavailable'),
      ...both(DRIVE_S, 'skipped'),
      ...both(DRIVE_X, 'skipped'),
    ]);
    expect(
      rows.map((row) => [row.database_name, row.table_name, row.status, row.last_seq]),
    ).toEqual(entryTuples(run.entries).map((tuple) => tuple.slice(0, 4)));
    const names = rows.map((row) => `${String(row.database_name)}/${String(row.table_name)}`);
    expect(new Set(names).size).toBe(rows.length);
  });

  it('TC-R1-65-03 a failed table has a fixed error code', async () => {
    const { store } = await fresh();
    await stateL0(world, 'drive_n');
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_change from prb_app'),
    );
    const release = await holdLinkLock(DRIVE_N, 1);
    let run: AnchorRun;
    try {
      run = keep(await runAnchor(world, store, R1, world.appUrl, { emptyReadLockTimeoutMs: 1000 }));
    } finally {
      await release();
    }

    expect(run.error).toBeUndefined();
    const rows = await runRows(world);
    const find = (database: string, table: string): Tuple | undefined =>
      tuples(rows).find((tuple) => tuple[0] === database && tuple[1] === table);
    expect(find(DRIVE_N, 'audit_event')).toEqual([
      DRIVE_N,
      'audit_event',
      'failed',
      null,
      'lock_timeout',
    ]);
    expect(find(DRIVE_A, 'audit_change')).toEqual([
      DRIVE_A,
      'audit_change',
      'failed',
      null,
      'table_failed',
    ]);
    for (const row of rows) {
      expect(row.error_code === null || CODES.includes(row.error_code), row.error_code ?? '').toBe(
        true,
      );
    }
  });

  it('TC-R1-65-04 an empty anchor has last_seq null', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world, 'drive_n');

    const run = await runAnchor(world, store, R1);

    expect(run.error).toBeUndefined();
    const rows = await runRows(world);
    expect(tuples(rows).filter((tuple) => tuple[0] === DRIVE_N)).toEqual(both(DRIVE_N, 'anchored'));
    const anchors = anchorsOf(await anchorObjects(root, bucket)).filter(
      (anchor) => anchor.database === DRIVE_N,
    );
    expect(anchors.map((anchor) => [anchor.table, anchor.seq, anchor.hash])).toEqual([
      ['audit_event', null, null],
      ['audit_change', null, null],
    ]);
  });

  it('TC-R1-65-05 last_seq keeps each digit of a bigint', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world);
    await world.guardOff(DRIVE_A, (admin) =>
      admin.query("update audit_change set seq = '9007199254740993'::bigint where seq = 20"),
    );
    await world.guardOff(DRIVE_B, (admin) =>
      admin.query("update audit_event set seq = '9223372036854775807'::bigint where seq = 2"),
    );

    const run = await runAnchor(world, store, R1);

    expect(run.error).toBeUndefined();
    const rows = await runRows(world);
    const seqOf = (database: string, table: string): string | null | undefined =>
      rows.find((row) => row.database_name === database && row.table_name === table)?.last_seq;
    expect(seqOf(DRIVE_A, 'audit_change')).toBe('9007199254740993');
    expect(seqOf(DRIVE_B, 'audit_event')).toBe('9223372036854775807');
    expect(await anchorSeq(bucket, DRIVE_A, 'audit_change')).toBe('9007199254740993');
    expect(await anchorSeq(bucket, DRIVE_B, 'audit_event')).toBe('9223372036854775807');
  });

  it('TC-R1-65-06 a bucket without Object Lock records run_failed', async () => {
    const { bucket, store } = await fresh(false);
    await stateL0(world);
    const drives = [await auditRows(DRIVE_A), await auditRows(DRIVE_B)];

    const run = keep(await runAnchor(world, store, R1));

    expect(run.error).toBeInstanceOf(AuditJobError);
    expect(run.error).toMatchObject({ code: 'bucket_not_write_once' });
    expect((await listVersions(root, bucket)).versions).toEqual([]);
    const rows = await runRows(world);
    expect(tuples(rows)).toEqual([[null, null, 'run_failed', null, 'bucket_not_write_once']]);
    expect(rows[0]?.run_at).toBe(R1_UTC);
    expect([await auditRows(DRIVE_A), await auditRows(DRIVE_B)]).toEqual(drives);
  });

  it('TC-R1-65-07 a failed central read records run_failed', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world);
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('revoke select on drive_database from prb_app'),
    );

    const run = await runAnchor(world, store, R1);

    expect(run.error).toMatchObject({ code: '42501' });
    expect((await listVersions(root, bucket)).versions).toEqual([]);
    expect(tuples(await runRows(world))).toEqual([
      [null, null, 'run_failed', null, 'central_failed'],
    ]);
  });

  it('TC-R1-65-08 a failed put records not_put, and the retry records anchored', async () => {
    const { bucket, store: real } = await fresh();
    await stateL0(world);
    await addClosedDrive();
    const slowDown = Object.assign(new Error('slow down'), { name: 'SlowDown' });
    let puts = 0;
    const store: AuditStore = {
      ...real,
      put: (key, body, retainUntil) => {
        puts += 1;
        return puts === 1 ? Promise.reject(slowDown) : real.put(key, body, retainUntil);
      },
    };

    const first = keep(await runAnchor(world, store, R1));

    expect(first.error).toBe(slowDown);
    const firstRows = await runRows(world);
    expect(tuples(firstRows)).toEqual([
      ...L0_TUPLES.map(([database, table]): Tuple => [
        database,
        table,
        'not_put',
        null,
        'storage_error',
      ]),
      ...both(DRIVE_C, 'unavailable'),
    ]);

    const second = keep(await runAnchor(world, store, R1));

    expect(second.error).toBeUndefined();
    const rows = await runRows(world);
    expect(rows).toHaveLength(16);
    const secondRows = rows.slice(8);
    expect(new Set(secondRows.map((row) => row.run_id)).size).toBe(1);
    expect(secondRows[0]?.run_id).not.toBe(firstRows[0]?.run_id);
    expect(tuples(secondRows)).toEqual([...L0_TUPLES, ...both(DRIVE_C, 'unavailable')]);
    expect(await anchorObjects(root, bucket)).toHaveLength(1);
  });

  it('TC-R1-65-09 the first error is thrown when the run row cannot be written', async () => {
    const { store } = await fresh(false);
    await stateL0(world);
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('revoke insert on audit_anchor_run from prb_app'),
    );

    const run = keep(await runAnchor(world, store, R1));

    expect(run.error).toBeInstanceOf(AuditJobError);
    expect(run.error).toMatchObject({ code: 'bucket_not_write_once' });
    expect(await runRows(world)).toEqual([]);
    expectRecordFailedLine(run.lines);
    expect(linesAt(run.lines, 'error')).toContainEqual({
      event: 'audit_store_check_failed',
      reason: 'bucket_not_write_once',
    });
  });

  it('TC-R1-65-10 a run row error after a good put does not fail the run', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world);
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('revoke insert on audit_anchor_run from prb_app'),
    );

    const run = keep(await runAnchor(world, store, R1));

    expect(run.error).toBeUndefined();
    expect(run.entries?.map((entry) => entry.status)).toEqual(Array(6).fill('anchored'));
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(1);
    expect(anchorsOf(objects)).toHaveLength(6);
    expect(await runRows(world)).toEqual([]);
    expect(await runEvents()).toEqual([]);
    expectRecordFailedLine(run.lines);
    expect(
      linesAt(run.lines, 'info').filter(
        (fields) => (fields as Record<string, unknown>).event === 'audit_anchor_run',
      ),
    ).toHaveLength(1);
  });

  it('TC-R1-65-11 the run rows are 1 audited transaction', async () => {
    // (a)
    const { store } = await fresh();
    await stateL0(world);
    const run = await runAnchor(world, store, R1);
    expect(run.error).toBeUndefined();
    expect(await runEvents()).toEqual([{ actor_id: 'audit-anchor', actor_role: 'system' }]);
    expect(await runChanges()).toEqual(
      Array(6).fill({ operation: 'INSERT', actor_id: 'audit-anchor' }),
    );

    // (b)
    const other = await fresh();
    await stateL0(world);
    await withAdmin(world, CENTRAL, async (admin) => {
      await admin.query(
        "create function test_refuse_run_row() returns trigger language plpgsql as $$ begin if new.database_name = 'prb_drive_drive_a' and new.table_name = 'audit_change' then raise exception 'test refusal'; end if; return new; end $$",
      );
      await admin.query(
        'create trigger test_refuse_run_row before insert on audit_anchor_run for each row execute function test_refuse_run_row()',
      );
    });

    const refused = await runAnchor(world, other.store, R1);

    expect(refused.error).toBeUndefined();
    expect(await runRows(world)).toEqual([]);
    expect(await runEvents()).toEqual([]);
    expect(recordFailedLines(refused.lines)).toHaveLength(1);
  });

  it('TC-R1-65-14 2 runs at the same time both write their rows', async () => {
    const { bucket, store } = await fresh();
    await stateL0(world);
    const started = Date.now();

    const runs = await Promise.all([runAnchor(world, store, R1), runAnchor(world, store, R1)]);

    expect(Date.now() - started).toBeLessThan(30_000);
    for (const run of runs) expect(run.error).toBeUndefined();
    const rows = await runRows(world);
    expect(rows).toHaveLength(12);
    const ids = [...new Set(rows.map((row) => row.run_id))];
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      const ofRun = rows.filter((row) => row.run_id === id);
      expect(tuples(ofRun)).toEqual(L0_TUPLES);
    }
    expect(await anchorObjects(root, bucket)).toHaveLength(2);
    expect(await runEvents()).toHaveLength(2);
  });

  it('TC-R1-65-15 the chain check never reads the run table', async () => {
    const { store } = await fresh();
    await stateL0(world);
    expect((await runAnchor(world, store, R1)).error).toBeUndefined();
    // The result of a check with an empty audit_anchor_run.
    const rowsOfRun = await runRows(world);
    await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_anchor_run'));
    const baseline = await runCheck(world, store, CHECK_AT);
    expect(baseline.error).toBeUndefined();
    expect(rowsOfRun).toHaveLength(6);

    await seedRun(world, [
      {
        database_name: DRIVE_A,
        table_name: 'audit_change',
        status: 'anchored',
        last_seq: '999',
        run_at: R2,
      },
    ]);
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('revoke select on audit_anchor_run from prb_app'),
    );

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.error).toBeUndefined();
    expect(check.entries).toHaveLength(6);
    expect(check.entries?.every((entry) => entry.status === 'ok')).toBe(true);
    expect(check.entries).toEqual(baseline.entries);
    expect(JSON.stringify(check.entries)).not.toContain('999');

    for (const file of [
      'chain-check.ts',
      'jobs/chain-check.ts',
      'anchors.ts',
      'anchor-window.ts',
      'anchor-summary.ts',
    ]) {
      const path = new URL(file, SRC);
      if (!existsSync(path)) continue;
      expect(readFileSync(path, 'utf8'), file).not.toContain('audit_anchor_run');
    }
  });

  it('TC-R1-65-16 no job deletes a run row', async () => {
    const { store } = await fresh();
    await stateL0(world);
    for (const at of [R1, R2, R3])
      expect((await runAnchor(world, store, at)).error).toBeUndefined();
    const rows = await runRows(world);
    expect(rows).toHaveLength(18);

    const log = recorder();
    await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: log.logger });
    expect((await runCheck(world, store, CHECK_AT)).error).toBeUndefined();
    await runAuditDailyCopy({
      centralDatabaseUrl: world.appUrl,
      logger: log.logger,
      store,
      retentionDays: RETENTION_DAYS,
      now: () => new Date('2026-12-18T01:00:00+05:30'),
    });

    expect(await runRows(world)).toEqual(rows);
    const deletes = /(delete\s+from|truncate)\s+(table\s+)?(public\.)?audit_anchor_run/i;
    for (const dir of [SRC, WORKER_SRC]) {
      const base = dir.pathname;
      for (const file of readdirSync(base, { recursive: true }) as string[]) {
        if (!file.endsWith('.ts')) continue;
        expect(readFileSync(join(base, file), 'utf8'), file).not.toMatch(deletes);
      }
    }
  });

  it('TC-R1-65-13 no log line of the runs has a hash, a row value or a key', () => {
    expect(logged.length).toBeGreaterThan(0);
    const keys = ['secretAccessKey', 'accessKeyId'] as const;
    for (const line of logged) {
      expect(line).not.toMatch(/[0-9a-f]{64}/);
      expect(line).not.toContain(ROW_NAME);
      expect(line).not.toContain(ROW_IP);
      expect(line).not.toContain('"last_seq"');
      expect(line).not.toContain('"lastSeq"');
      expect(line).not.toContain('postgres://');
      expect(line).not.toContain(APP_PASSWORD);
      expect(line).not.toContain(MIGRATOR_PASSWORD);
      expect(line).not.toContain(s3.endpoint);
      expect(line).not.toContain('audit-anchor/');
      for (const key of keys) expect(line).not.toContain(s3.workerKeys[key]);
    }
    for (const line of logged) {
      const parsed = JSON.parse(line) as LogLine;
      const fields = parsed.fields as Record<string, unknown>;
      if (fields.event === 'audit_anchor_run_record_failed') {
        expect(Object.keys(fields).sort()).toEqual(['errorCode', 'errorName', 'event']);
      }
    }
    expect(logged.some((line) => line.includes('audit_anchor_run_record_failed'))).toBe(true);
  });
});
