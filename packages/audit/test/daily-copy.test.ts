// runAuditDailyCopy (design 14.4): the daily write-once copy of the audit log. For each audit table
// of prb_central and of each ready drive, each closed IST day that has no copy yet gets a data
// object (1 line for each linked row of the day) and a manifest in an S3 bucket with Object Lock
// (mode COMPLIANCE), then 1 audit_copy row, all in 1 withAudit transaction. Each test starts from
// state A, then empties the audit tables and audit_copy (guard off), and uses a new bucket: a
// locked object cannot be removed.
import { createHash } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import {
  CreateBucketCommand,
  GetObjectCommand,
  GetObjectRetentionCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type ObjectVersion,
} from '@aws-sdk/client-s3';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP_PASSWORD,
  CTX1,
  MIGRATOR,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  driveDb,
  rejection,
  seedLinkedRows,
  startAuditWorld,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SecondServer,
} from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIT_CHANGE_COLUMNS,
  AUDIT_EVENT_COLUMNS,
  AuditJobError,
  auditHash,
  auditLine,
  createS3AuditStore,
  parseAuditLine,
  runAuditDailyCopy,
  withAudit,
  type AuditCopyEntry,
  type AuditLogger,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import { isStorageError } from '../src/store.js';
import {
  CENTRAL,
  DRIVE_A,
  DRIVE_B,
  emptyAuditTables,
  hashLine,
  seedValues,
} from './support/audit-reset.js';

const DRIVE_BIG = driveDb('drive_big');
const DRIVE_AA = driveDb('drive_aa');
const INT8_MAX = '9223372036854775807';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const D = '2026-12-06';
const CLOCK = '2026-12-07T01:00:00+05:30';
const ON_D = '2026-12-06T10:00:00+05:30';
const RETAIN_UNTIL = new Date('2036-12-03T18:30:00Z');
const RETENTION_DAYS = 3650;
const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');

type Row = Record<string, unknown>;

let world: AuditWorld;
let s3: StartedObjectStore;
let s2: SecondServer;
let root: S3Client;
let buckets = 0;
let secrets: string[] = [];

beforeAll(async () => {
  [world, s3, s2] = await Promise.all([startAuditWorld(), startObjectStore(), startSecondServer()]);
  await bootstrapRoles(s2.adminUrl, {
    PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
    PRB_APP_PASSWORD: APP_PASSWORD,
    PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
    PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
    PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
  });
  root = new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: s3.rootKeys,
    forcePathStyle: true,
  });
  secrets = [
    APP_PASSWORD,
    MIGRATOR_PASSWORD,
    'postgres://',
    s3.workerKeys.secretAccessKey,
    s3.rootKeys.secretAccessKey,
  ];
});

afterAll(async () => {
  root.destroy();
  await Promise.all([s2.remove(), s3.stop(), world.stop()]);
});

// --- clock, runs and log lines

function clock(at: string): () => Date {
  return () => new Date(at);
}

interface LogLine {
  level: 'info' | 'error';
  fields: object;
}

function recorder(): { logger: AuditLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  return {
    lines,
    logger: {
      info(fields) {
        lines.push({ level: 'info', fields });
      },
      error(fields) {
        lines.push({ level: 'error', fields });
      },
    },
  };
}

interface Run {
  entries: AuditCopyEntry[];
  lines: LogLine[];
}

async function run(store: AuditStore, at = CLOCK, centralDatabaseUrl = world.appUrl): Promise<Run> {
  const log = recorder();
  const result = await runAuditDailyCopy({
    centralDatabaseUrl,
    logger: log.logger,
    now: clock(at),
    store,
    retentionDays: RETENTION_DAYS,
  });
  expectNoSecret(log.lines.map((line) => JSON.stringify(line)));
  return { entries: result.entries, lines: log.lines };
}

// A run that must fail: its error and its log lines.
async function failedRun(
  store: AuditStore,
  at = CLOCK,
  centralDatabaseUrl = world.appUrl,
): Promise<{ error: unknown; lines: LogLine[] }> {
  const log = recorder();
  const error = await rejection(
    runAuditDailyCopy({
      centralDatabaseUrl,
      logger: log.logger,
      now: clock(at),
      store,
      retentionDays: RETENTION_DAYS,
    }),
  );
  expectNoSecret([String(error), ...log.lines.map((line) => JSON.stringify(line))]);
  return { error, lines: log.lines };
}

function expectNoSecret(texts: readonly string[]): void {
  for (const text of texts) {
    for (const secret of secrets) expect(text).not.toContain(secret);
  }
}

function errors(lines: readonly LogLine[]): object[] {
  return lines.filter((line) => line.level === 'error').map((line) => line.fields);
}

function infos(lines: readonly LogLine[]): object[] {
  return lines.filter((line) => line.level === 'info').map((line) => line.fields);
}

function runLine(counts: {
  copied?: number;
  alreadyCopied?: number;
  skipped?: number;
  unavailable?: number;
  failed?: number;
}): object {
  return {
    event: 'audit_daily_copy_run',
    copied: counts.copied ?? 0,
    alreadyCopied: counts.alreadyCopied ?? 0,
    skipped: counts.skipped ?? 0,
    unavailable: counts.unavailable ?? 0,
    failed: counts.failed ?? 0,
  };
}

// The error line of a failed table (finding I1): the names and the code, never the message.
function tableFailed(database: string, table: AuditTable, errorName: string, errorCode: string) {
  return { event: 'audit_table_failed', database, table, errorName, errorCode };
}

// The run of a run with a failed table: it throws AuditJobError('tables_failed') after its info
// line.
async function runWithFailedTables(
  store: AuditStore,
  at = CLOCK,
): Promise<{ error: unknown; lines: LogLine[] }> {
  const failed = await failedRun(store, at);
  expect(failed.error).toBeInstanceOf(AuditJobError);
  expect(failed.error).toMatchObject({ code: 'tables_failed', message: 'tables_failed' });
  return failed;
}

// An audit_copy row inserted by prb_app (with an actor context, as each change of prb_app).
async function insertCopyRow(
  database: string,
  row: {
    table: AuditTable;
    day: string;
    firstSeq: string | null;
    lastSeq: string | null;
    rowCount: number;
    lastHash: string | null;
    objectKey: string;
    sha256: string;
  },
): Promise<void> {
  await withAudit(world.appDb(database), CTX1, async (trx) => {
    await sql`insert into audit_copy (table_name, day, first_seq, last_seq, row_count, last_hash,
        object_key, object_sha256)
      values (${row.table}, ${row.day}::date, ${row.firstSeq}::bigint, ${row.lastSeq}::bigint,
        ${row.rowCount}, ${row.lastHash}, ${row.objectKey}, ${row.sha256})`.execute(trx);
  });
}

function entry(
  database: string,
  table: AuditTable,
  status: AuditCopyEntry['status'],
  day?: string,
): AuditCopyEntry {
  return { database, table, ...(day === undefined ? {} : { day }), status };
}

// 1 entry with this status and day for each table of each database.
function each(
  status: AuditCopyEntry['status'],
  day?: string,
  databases: readonly string[] = DATABASES,
): AuditCopyEntry[] {
  return databases.flatMap((database) =>
    TABLES.map((table) => entry(database, table, status, day)),
  );
}

function entriesOf(entries: readonly AuditCopyEntry[], database: string, table: AuditTable) {
  return entries.filter((e) => e.database === database && e.table === table);
}

// --- the S3 store and its objects

function keysOf(
  database: string,
  table: AuditTable,
  day: string,
): { data: string; manifest: string } {
  const path = `audit/${database}/${table}/${day.replaceAll('-', '/')}`;
  return { data: `${path}.ndjson`, manifest: `${path}.manifest.json` };
}

async function newBucket(lock = true): Promise<string> {
  buckets += 1;
  const bucket = `prb-audit-test-${String(buckets)}`;
  await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: lock }));
  return bucket;
}

function storeFor(bucket: string, secretAccessKey = s3.workerKeys.secretAccessKey): AuditStore {
  return createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey,
  });
}

// The versions of exactly this key.
async function versionsOf(bucket: string, key: string): Promise<ObjectVersion[]> {
  const listed = await root.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key }));
  return (listed.Versions ?? []).filter((version) => version.Key === key);
}

async function allKeys(bucket: string, prefix = ''): Promise<string[]> {
  const listed = await root.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
  return (listed.Contents ?? []).map((object) => object.Key ?? '');
}

// The bytes of the only version of the key.
async function bytesOf(bucket: string, key: string): Promise<Buffer> {
  const versions = await versionsOf(bucket, key);
  expect(versions, key).toHaveLength(1);
  const got = await root.send(
    new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versions[0]?.VersionId }),
  );
  return Buffer.from((await got.Body?.transformToByteArray()) ?? []);
}

async function manifestOf(bucket: string, key: string): Promise<unknown> {
  return JSON.parse((await bytesOf(bucket, key)).toString('utf8'));
}

// The lines of a data object as objects.
async function linesOf(bucket: string, key: string): Promise<Row[]> {
  const text = (await bytesOf(bucket, key)).toString('utf8');
  if (text === '') return [];
  expect(text.endsWith('\n')).toBe(true);
  return text
    .slice(0, -1)
    .split('\n')
    .map((line) => JSON.parse(line) as Row);
}

// The server-side encryption of the only version of the key, as HeadObject reports it.
async function encryptionOf(bucket: string, key: string): Promise<string | undefined> {
  const versions = await versionsOf(bucket, key);
  expect(versions, key).toHaveLength(1);
  const head = await root.send(
    new HeadObjectCommand({ Bucket: bucket, Key: key, VersionId: versions[0]?.VersionId }),
  );
  return head.ServerSideEncryption;
}

async function retentionOf(bucket: string, key: string): Promise<unknown> {
  const versions = await versionsOf(bucket, key);
  const result = await root.send(
    new GetObjectRetentionCommand({ Bucket: bucket, Key: key, VersionId: versions[0]?.VersionId }),
  );
  return result.Retention;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// --- the databases

// State A (with the more drives), the audit tables and audit_copy empty, and a new bucket with
// Object Lock and its store with the worker keys.
async function fresh(...moreDrives: string[]): Promise<{ bucket: string; store: AuditStore }> {
  await world.stateA(...moreDrives);
  await emptyAuditTables(world);
  const bucket = await newBucket();
  return { bucket, store: storeFor(bucket) };
}

type SeedSpec = readonly [seq: number, linkedAt: string, recordedAt?: string];

async function seed(database: string, table: AuditTable, rows: readonly SeedSpec[]): Promise<void> {
  await seedLinkedRows(
    world,
    database,
    table,
    rows.map(([seq, linkedAt, recordedAt]) => ({
      seq,
      linkedAt,
      ...(recordedAt === undefined ? {} : { recordedAt }),
      values: seedValues(table, seq),
    })),
    hashLine,
  );
}

function seqs(from: number, to: number, linkedAt: string): SeedSpec[] {
  return Array.from({ length: to - from + 1 }, (_, i) => [from + i, linkedAt] as const);
}

// The linked rows of the table as to_jsonb(row)::text in time zone UTC, in seq order.
async function dbLines(database: string, table: AuditTable): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    await admin.query("set timezone = 'UTC'");
    const result =
      table === 'audit_event'
        ? await admin.query<{ line: string }>(
            'select pg_catalog.to_jsonb(t)::text as line from audit_event t where t.seq is not null order by t.seq',
          )
        : await admin.query<{ line: string }>(
            'select pg_catalog.to_jsonb(t)::text as line from audit_change t where t.seq is not null order by t.seq',
          );
    return result.rows.map((row) => row.line);
  });
}

// The data object of these lines: 1 auditLine and \n for each row.
function dataOf(lines: readonly string[]): string {
  return lines.map((line) => `${auditLine(parseAuditLine(line))}\n`).join('');
}

function hashOf(line: string | undefined): unknown {
  return (JSON.parse(line ?? '{}') as Row).hash;
}

interface CopyRow {
  table_name: string;
  day: string;
  first_seq: number | null;
  last_seq: number | null;
  row_count: number;
  last_hash: string | null;
  object_key: string;
  object_sha256: string;
}

// The rows of audit_copy, in the order of their insert.
async function copyRows(database: string): Promise<CopyRow[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<CopyRow>(
      "select c.table_name, pg_catalog.to_char(c.day, 'YYYY-MM-DD') as day, c.first_seq::int as first_seq, c.last_seq::int as last_seq, c.row_count::int as row_count, c.last_hash, c.object_key, c.object_sha256 from audit_copy c order by (select min(a.id) from audit_change a where a.table_name = 'audit_copy' and a.new_row->>'table_name' = c.table_name and (a.new_row->>'day')::date = c.day)",
    );
    return result.rows;
  });
}

// The audit_change rows of the inserts into audit_copy, in id order.
async function copyChanges(database: string): Promise<Row[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Row>(
      "select operation, actor_id, actor_role, new_row->>'table_name' as copied_table, new_row->>'day' as day from audit_change where table_name = 'audit_copy' order by id",
    );
    return result.rows;
  });
}

// The audit_event rows of the copy transactions.
async function copyEvents(database: string): Promise<Row[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Row>(
      "select actor_id, actor_role, action from audit_event where action = 'audit.copy' order by id",
    );
    return result.rows;
  });
}

function copyRow(
  table: AuditTable,
  day: string,
  data: Buffer,
  fields: { first: number | null; last: number | null; count: number; lastHash: unknown },
  database = DRIVE_A,
): CopyRow {
  return {
    table_name: table,
    day,
    first_seq: fields.first,
    last_seq: fields.last,
    row_count: fields.count,
    last_hash: fields.lastHash as string | null,
    object_key: keysOf(database, table, day).data,
    object_sha256: sha256(data),
  };
}

// --- the state of TC-R1-03-67

async function seed67(): Promise<void> {
  await seed(DRIVE_A, 'audit_event', seqs(1, 3, ON_D));
  await seed(DRIVE_A, 'audit_change', seqs(1, 5, ON_D));
}

// The copy of TC-R1-03-67 in the bucket and in audit_copy of drive_a.
async function expectCopyOf67(bucket: string): Promise<void> {
  const expected: CopyRow[] = [];
  for (const [table, n] of [
    ['audit_event', 3],
    ['audit_change', 5],
  ] as const) {
    const keys = keysOf(DRIVE_A, table, D);
    const lines = await dbLines(DRIVE_A, table);
    expect(lines).toHaveLength(n);
    const data = await bytesOf(bucket, keys.data);
    expect(data.toString('utf8')).toBe(dataOf(lines));
    const rows = await linesOf(bucket, keys.data);
    expect(rows.map((row) => row.seq)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    const columns = table === 'audit_event' ? AUDIT_EVENT_COLUMNS : AUDIT_CHANGE_COLUMNS;
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([...columns, 'hash'].sort());
      expect(row.linked_at).toBe('2026-12-06T04:30:00+00:00');
    }
    const lastHash = hashOf(lines[n - 1]);
    expect(await manifestOf(bucket, keys.manifest)).toEqual({
      firstSeq: 1,
      lastSeq: n,
      rowCount: n,
      lastHash,
      sha256: sha256(data),
    });
    for (const key of [keys.data, keys.manifest]) {
      expect(await retentionOf(bucket, key)).toEqual({
        Mode: 'COMPLIANCE',
        RetainUntilDate: RETAIN_UNTIL,
      });
    }
    expected.push(copyRow(table, D, data, { first: 1, last: n, count: n, lastHash }));
  }
  expect(await copyRows(DRIVE_A)).toEqual(expected);
  // The inserts into audit_copy are audited changes, with the context of the job.
  expect(await copyChanges(DRIVE_A)).toEqual(
    TABLES.map((table) => ({
      operation: 'INSERT',
      actor_id: 'audit-daily-copy',
      actor_role: 'system',
      copied_table: table,
      day: D,
    })),
  );
}

// Each key of the bucket has exactly 1 version.
async function expectOneVersionEach(bucket: string, keys: number): Promise<void> {
  const all = await allKeys(bucket);
  expect(all).toHaveLength(keys);
  for (const key of all) expect(await versionsOf(bucket, key), key).toHaveLength(1);
}

// --- the drive on the second server

async function withS2Admin<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(s2.adminUrl);
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// guardOff of the second server: an admin session with no trigger.
const s2World: Pick<AuditWorld, 'guardOff'> = {
  guardOff: (database, fn) =>
    withS2Admin(database, async (client) => {
      await client.query('set session_replication_role = replica');
      return fn(client);
    }),
};

async function registryRows(rows: readonly (readonly [code: string, state: string])[]) {
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    for (const [code, state] of rows) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, driveDb(code), state],
      );
    }
  });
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

// A local TCP server that accepts each connection and never answers.
async function silentServer(): Promise<{ endpoint: string; close: () => Promise<void> }> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    endpoint: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => {
          resolve();
        });
      }),
  };
}

// A store of the silent server, with a request timeout of 500 ms.
function silentStore(endpoint: string): AuditStore {
  return createS3AuditStore(
    {
      bucket: 'prb-silent',
      endpoint,
      region: s3.region,
      accessKeyId: s3.workerKeys.accessKeyId,
      secretAccessKey: s3.workerKeys.secretAccessKey,
    },
    { requestTimeoutMs: 500 },
  );
}

const NO_ANSWER = 'no answer after 15 s';

// The outcome of a call that must settle within 15 s, and its time in ms.
async function within15s(
  operation: Promise<unknown>,
): Promise<{ error: unknown; elapsed: number }> {
  const start = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(NO_ANSWER));
    }, 15_000);
  });
  try {
    await Promise.race([operation, limit]);
    return { error: undefined, elapsed: Date.now() - start };
  } catch (error) {
    return { error, elapsed: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

// The IST days of the linked_at of the linked rows of a table, from the database: the link uses the
// database clock.
async function linkDays(database: string, table: AuditTable): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ day: string }>(
            "select distinct to_char(linked_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day from audit_event where seq is not null order by 1",
          )
        : await admin.query<{ day: string }>(
            "select distinct to_char(linked_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day from audit_change where seq is not null order by 1",
          );
    return result.rows.map((row) => row.day);
  });
}

describe('runAuditDailyCopy', () => {
  it('TC-R1-03-67 the copy of a day has the linked rows of the day, a manifest and Object Lock', async () => {
    const { bucket, store } = await fresh();
    await seed67();

    const { entries, lines } = await run(store);

    expect(entries).toEqual(each('copied', D));
    await expectCopyOf67(bucket);
    // prb_central and drive_b have no linked row: the copy of D is empty.
    for (const database of [CENTRAL, DRIVE_B]) {
      for (const table of TABLES) {
        const keys = keysOf(database, table, D);
        expect((await bytesOf(bucket, keys.data)).length).toBe(0);
      }
    }
    await expectOneVersionEach(bucket, 12);
    expect(await copyEvents(DRIVE_A)).toEqual(
      TABLES.map(() => ({
        actor_id: 'audit-daily-copy',
        actor_role: 'system',
        action: 'audit.copy',
      })),
    );
    expect(errors(lines)).toEqual([]);
    expect(infos(lines)).toEqual([runLine({ copied: 6 })]);
  });

  it('TC-R1-03-67 (SSE) each object of the daily copy is stored with SSE-S3 (AES256)', async () => {
    const { bucket, store } = await fresh();
    await seed67();

    const { entries } = await run(store);

    expect(entries).toEqual(each('copied', D));
    const keys = await allKeys(bucket);
    expect(keys).toHaveLength(12);
    for (const key of keys) expect(await encryptionOf(bucket, key), key).toBe('AES256');
  });

  it('TC-R1-03-69 a row is in the copy of the IST day of its linked_at', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_event', [
      [1, '2026-12-05T23:59:59.999999+05:30'],
      [2, '2026-12-06T00:00:00+05:30', '2026-12-05T23:59:30+05:30'],
      [3, '2026-12-06T23:59:00+05:30'],
      [4, '2026-12-06T23:59:59.999999+05:30'],
      [5, '2026-12-07T00:00:00+05:30'],
    ]);

    const { entries } = await run(store);

    expect(entriesOf(entries, DRIVE_A, 'audit_event')).toEqual([
      entry(DRIVE_A, 'audit_event', 'copied', '2026-12-05'),
      entry(DRIVE_A, 'audit_event', 'copied', D),
    ]);
    const day5 = keysOf(DRIVE_A, 'audit_event', '2026-12-05');
    const day6 = keysOf(DRIVE_A, 'audit_event', D);
    expect((await linesOf(bucket, day5.data)).map((row) => row.seq)).toEqual([1]);
    expect((await linesOf(bucket, day6.data)).map((row) => row.seq)).toEqual([2, 3, 4]);
    // The keys in byte order: '.manifest.json' before '.ndjson'.
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_event/`)).toEqual([
      day5.manifest,
      day5.data,
      day6.manifest,
      day6.data,
    ]);
    // seq 5 is in no object of the bucket.
    for (const key of await allKeys(bucket)) {
      if (!key.endsWith('.ndjson') || !key.includes('/audit_event/')) continue;
      expect((await linesOf(bucket, key)).map((row) => row.seq)).not.toContain(5);
    }
  });

  it('TC-R1-03-70 the copies of the days together have each row exactly 1 time', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_event', [
      ...seqs(1, 4, '2026-12-04T12:00:00+05:30'),
      ...seqs(5, 7, '2026-12-06T12:00:00+05:30'),
    ]);

    const first = await run(store, '2026-12-05T01:00:00+05:30');
    const second = await run(store, '2026-12-06T01:00:00+05:30');
    const third = await run(store, '2026-12-07T01:00:00+05:30');

    expect(entriesOf(first.entries, DRIVE_A, 'audit_event')).toEqual([
      entry(DRIVE_A, 'audit_event', 'copied', '2026-12-04'),
    ]);
    expect(entriesOf(second.entries, DRIVE_A, 'audit_event')).toEqual([
      entry(DRIVE_A, 'audit_event', 'already_copied', '2026-12-04'),
      entry(DRIVE_A, 'audit_event', 'copied', '2026-12-05'),
    ]);
    expect(entriesOf(third.entries, DRIVE_A, 'audit_event')).toEqual([
      entry(DRIVE_A, 'audit_event', 'already_copied', '2026-12-05'),
      entry(DRIVE_A, 'audit_event', 'copied', D),
    ]);
    const all: unknown[] = [];
    for (const key of await allKeys(bucket, `audit/${DRIVE_A}/audit_event/`)) {
      if (key.endsWith('.ndjson')) all.push(...(await linesOf(bucket, key)).map((row) => row.seq));
    }
    expect(all).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const day4 = keysOf(DRIVE_A, 'audit_event', '2026-12-04');
    const day5 = keysOf(DRIVE_A, 'audit_event', '2026-12-05');
    const day6 = keysOf(DRIVE_A, 'audit_event', D);
    const manifest4 = (await manifestOf(bucket, day4.manifest)) as Row;
    expect(manifest4).toMatchObject({ firstSeq: 1, lastSeq: 4, rowCount: 4 });
    expect((await bytesOf(bucket, day5.data)).length).toBe(0);
    expect(await manifestOf(bucket, day5.manifest)).toMatchObject({ rowCount: 0 });
    const manifest6 = (await manifestOf(bucket, day6.manifest)) as Row;
    expect(manifest6).toMatchObject({ firstSeq: 5, lastSeq: 7, rowCount: 3 });
    expect(manifest6.firstSeq).toBe((manifest4.lastSeq as number) + 1);
    expect((await linesOf(bucket, day6.data))[0]?.prev_hash).toBe(manifest4.lastHash);
  });

  it('TC-R1-03-71 a day with no row gets an empty data object and a manifest', async () => {
    const { bucket, store } = await fresh();

    const { entries } = await run(store, '2026-12-06T01:00:00+05:30');

    expect(entries).toEqual(each('copied', '2026-12-05'));
    for (const table of TABLES) {
      const keys = keysOf(DRIVE_A, table, '2026-12-05');
      const data = await bytesOf(bucket, keys.data);
      expect(data.length).toBe(0);
      expect(await manifestOf(bucket, keys.manifest)).toEqual({
        firstSeq: null,
        lastSeq: null,
        rowCount: 0,
        lastHash: null,
        sha256: EMPTY_SHA256,
      });
      for (const key of [keys.data, keys.manifest]) {
        expect(await retentionOf(bucket, key)).toEqual({
          Mode: 'COMPLIANCE',
          RetainUntilDate: new Date('2036-12-02T18:30:00Z'),
        });
      }
    }
    expect(await copyRows(DRIVE_A)).toEqual(
      TABLES.map((table) =>
        copyRow(table, '2026-12-05', Buffer.alloc(0), {
          first: null,
          last: null,
          count: 0,
          lastHash: null,
        }),
      ),
    );
  });

  it('TC-R1-03-72 a second run of the same day makes no new version', async () => {
    const { bucket, store } = await fresh();
    await seed67();
    await run(store);

    const { entries, lines } = await run(store);

    expect(entries).toEqual(each('already_copied', D));
    await expectOneVersionEach(bucket, 12);
    await expectCopyOf67(bucket);
    for (const database of DATABASES) expect(await copyRows(database)).toHaveLength(2);
    expect(infos(lines)).toEqual([runLine({ alreadyCopied: 6 })]);
  });

  it('TC-R1-03-72 (other bytes) an object of the key with other bytes fails that table; the other tables are copied', async () => {
    const { bucket, store } = await fresh();
    await seed67();
    const keys = keysOf(DRIVE_A, 'audit_event', D);
    const worker = new S3Client({
      endpoint: s3.endpoint,
      region: s3.region,
      credentials: s3.workerKeys,
      forcePathStyle: true,
    });
    try {
      await worker.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: keys.data,
          Body: 'other\n',
          ObjectLockMode: 'COMPLIANCE',
          ObjectLockRetainUntilDate: RETAIN_UNTIL,
          ChecksumAlgorithm: 'SHA256',
        }),
      );
    } finally {
      worker.destroy();
    }

    const { lines } = await runWithFailedTables(store);

    expect((await bytesOf(bucket, keys.data)).toString('utf8')).toBe('other\n');
    expect(await versionsOf(bucket, keys.manifest)).toEqual([]);
    // drive_a / audit_change and the tables of prb_central and drive_b are copied.
    expect((await copyRows(DRIVE_A)).map((row) => [row.table_name, row.day])).toEqual([
      ['audit_change', D],
    ]);
    for (const database of [CENTRAL, DRIVE_B]) expect(await copyRows(database)).toHaveLength(2);
    expect(errors(lines)).toEqual([
      tableFailed(DRIVE_A, 'audit_event', 'AuditJobError', 'copy_object_differs'),
    ]);
    expect(infos(lines)).toEqual([runLine({ copied: 5, failed: 1 })]);
  });

  // Finding C1 (c): a forged audit_copy row of prb_app must not stop the copy without a sign.
  it('TC-R1-03-74 (forged day) an audit_copy day after the last closed day fails that table', async () => {
    const { bucket, store } = await fresh();
    await seed67();
    await insertCopyRow(DRIVE_A, {
      table: 'audit_event',
      day: '2099-12-31',
      firstSeq: null,
      lastSeq: null,
      rowCount: 0,
      lastHash: null,
      objectKey: keysOf(DRIVE_A, 'audit_event', '2099-12-31').data,
      sha256: EMPTY_SHA256,
    });

    const { lines } = await runWithFailedTables(store);

    expect(errors(lines)).toEqual([
      tableFailed(DRIVE_A, 'audit_event', 'AuditJobError', 'copy_day_after_last'),
    ]);
    expect(infos(lines)).toEqual([runLine({ copied: 5, failed: 1 })]);
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_event/`)).toEqual([]);
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_change/`)).toHaveLength(2);
  });

  it('TC-R1-03-74 (forged row) an audit_copy row whose manifest is not in the store fails that table', async () => {
    const { bucket, store } = await fresh();
    await seed67();
    // A row of the day before D with the highest bigint as last_seq, and no copy in the store.
    await insertCopyRow(DRIVE_A, {
      table: 'audit_change',
      day: '2026-12-05',
      firstSeq: '1',
      lastSeq: INT8_MAX,
      rowCount: 5,
      lastHash: null,
      objectKey: keysOf(DRIVE_A, 'audit_change', '2026-12-05').data,
      sha256: EMPTY_SHA256,
    });

    const { lines } = await runWithFailedTables(store);

    expect(errors(lines)).toEqual([
      tableFailed(DRIVE_A, 'audit_change', 'AuditJobError', 'copy_manifest_mismatch'),
    ]);
    expect(infos(lines)).toEqual([runLine({ copied: 5, failed: 1 })]);
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_change/`)).toEqual([]);
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_event/`)).toHaveLength(2);
  });

  it('TC-R1-03-72 (forged copy row) a last_seq or sha256 that differs from the manifest of its day fails that table', async () => {
    const { bucket, store } = await fresh();
    const D7 = '2026-12-07T10:00:00+05:30';
    await seed(DRIVE_A, 'audit_event', [...seqs(1, 3, ON_D), ...seqs(4, 5, D7)]);
    await seed(DRIVE_A, 'audit_change', [...seqs(1, 5, ON_D), ...seqs(6, 6, D7)]);
    await run(store);
    const rows = await copyRows(DRIVE_A);
    expect(rows).toHaveLength(2);
    // The owner empties audit_copy (guard off). prb_app inserts the rows of D again: audit_event
    // with the highest bigint as last_seq, audit_change with another sha256.
    await world.guardOff(DRIVE_A, (admin) => admin.query('truncate audit_copy'));
    for (const row of rows) {
      const isEvent = row.table_name === 'audit_event';
      await insertCopyRow(DRIVE_A, {
        table: row.table_name as AuditTable,
        day: row.day,
        firstSeq: String(row.first_seq),
        lastSeq: isEvent ? INT8_MAX : String(row.last_seq),
        rowCount: row.row_count,
        lastHash: row.last_hash,
        objectKey: row.object_key,
        sha256: isEvent ? row.object_sha256 : 'a'.repeat(64),
      });
    }

    const { lines } = await runWithFailedTables(store, '2026-12-08T01:00:00+05:30');

    expect(errors(lines)).toEqual(
      TABLES.map((table) => tableFailed(DRIVE_A, table, 'AuditJobError', 'copy_manifest_mismatch')),
    );
    expect(infos(lines)).toEqual([runLine({ copied: 4, alreadyCopied: 4, failed: 2 })]);
    for (const table of TABLES) {
      expect(await versionsOf(bucket, keysOf(DRIVE_A, table, '2026-12-07').data)).toEqual([]);
    }
  });

  // Residual repair R1: the resume point is max(last_seq) of all audit_copy rows of the table, so
  // the row that holds it is checked too, also when it is not the row of the highest day.
  it('TC-R1-03-74 (forged older row) an audit_copy row of an older day with the highest last_seq fails that table', async () => {
    const { bucket, store } = await fresh();
    const D7 = '2026-12-07T10:00:00+05:30';
    await seed(DRIVE_A, 'audit_event', [...seqs(1, 3, ON_D), ...seqs(4, 5, D7)]);
    await seed(DRIVE_A, 'audit_change', [...seqs(1, 5, ON_D), ...seqs(6, 6, D7)]);
    await run(store);
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_change/`)).toHaveLength(2);
    // prb_app inserts a row of a day before the first copy, with the highest bigint as last_seq
    // and no copy in the store. The row of the highest day (D) still matches its manifest.
    await insertCopyRow(DRIVE_A, {
      table: 'audit_change',
      day: '2026-12-01',
      firstSeq: '1',
      lastSeq: INT8_MAX,
      rowCount: 5,
      lastHash: null,
      objectKey: keysOf(DRIVE_A, 'audit_change', '2026-12-01').data,
      sha256: EMPTY_SHA256,
    });

    const { lines } = await runWithFailedTables(store, '2026-12-08T01:00:00+05:30');

    expect(errors(lines)).toEqual([
      tableFailed(DRIVE_A, 'audit_change', 'AuditJobError', 'copy_manifest_mismatch'),
    ]);
    expect(infos(lines)).toEqual([runLine({ copied: 5, alreadyCopied: 5, failed: 1 })]);
    // No object of 2026-12-07 (with 0 rows) for the failed table; the other table is copied.
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_change/`)).toHaveLength(2);
    for (const key of Object.values(keysOf(DRIVE_A, 'audit_change', '2026-12-07'))) {
      expect(await versionsOf(bucket, key)).toEqual([]);
    }
    expect(await allKeys(bucket, `audit/${DRIVE_A}/audit_event/`)).toHaveLength(4);
    // copyRows casts last_seq to int: the forged row is read with its own query.
    const days = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ table_name: string; day: string; row_count: number }>(
        "select table_name, pg_catalog.to_char(day, 'YYYY-MM-DD') as day, row_count::int as row_count from audit_copy order by table_name, day",
      );
      return result.rows.map((row) => [row.table_name, row.day, row.row_count]);
    });
    expect(days).toEqual([
      ['audit_change', '2026-12-01', 5],
      ['audit_change', D, 5],
      ['audit_event', D, 3],
      ['audit_event', '2026-12-07', 2],
    ]);
  });

  // Finding C1 (b): a linked_at that a Date cannot hold (infinity, a year after 9999) must not
  // end the rows of a day: the copy would write days with 0 rows.
  it('TC-R1-03-69 (linked_at infinity) a linked_at that a Date cannot hold fails that table; no day of it is written', async () => {
    const { bucket, store } = await fresh();
    await seed(CENTRAL, 'audit_event', seqs(1, 2, ON_D));
    // With the guard off; the hash is not read by the copy.
    await seedLinkedRows(
      world,
      CENTRAL,
      'audit_event',
      [{ seq: 3, linkedAt: 'infinity', values: seedValues('audit_event', 3) }],
      () => 'e'.repeat(64),
    );
    await seed(DRIVE_A, 'audit_event', seqs(1, 2, ON_D));

    const { lines } = await runWithFailedTables(store, '2026-12-09T01:00:00+05:30');

    // A failed table of prb_central is a failed entry too: the run went on.
    expect(errors(lines)).toEqual([
      tableFailed(CENTRAL, 'audit_event', 'AuditJobError', 'linked_at_invalid'),
    ]);
    expect(await allKeys(bucket, `audit/${CENTRAL}/audit_event/`)).toEqual([]);
    expect((await copyRows(CENTRAL)).filter((row) => row.table_name === 'audit_event')).toEqual([]);
    expect(
      (await copyRows(DRIVE_A))
        .filter((row) => row.table_name === 'audit_event')
        .map((row) => [row.day, row.row_count]),
    ).toEqual([
      [D, 2],
      ['2026-12-07', 0],
      ['2026-12-08', 0],
    ]);
  });

  it('TC-R1-03-73 two runs at the same time make one copy', async () => {
    const { bucket } = await fresh();
    await seed67();

    const results = await Promise.all([run(storeFor(bucket)), run(storeFor(bucket))]);

    await expectOneVersionEach(bucket, 12);
    await expectCopyOf67(bucket);
    for (const database of DATABASES) expect(await copyRows(database)).toHaveLength(2);
    for (const database of DATABASES) {
      for (const table of TABLES) {
        const statuses = results.flatMap((r) => entriesOf(r.entries, database, table));
        expect(statuses.map((e) => e.status).sort()).toEqual(['already_copied', 'copied']);
        expect(statuses.map((e) => e.day)).toEqual([D, D]);
      }
    }
  });

  it('TC-R1-03-73 (repeatable read) two runs at the same time make one copy on a database whose default is repeatable read', async () => {
    const { bucket } = await fresh();
    await seed67();
    await withAdmin(world, 'postgres', async (client) => {
      await client.query(
        "alter database prb_drive_drive_a set default_transaction_isolation = 'repeatable read'",
      );
    });
    try {
      for (let i = 0; i < 3; i += 1) {
        const at = `2026-12-0${String(7 + i)}T01:00:00+05:30`;
        const results = await Promise.all([run(storeFor(bucket), at), run(storeFor(bucket), at)]);
        for (const table of TABLES) {
          const found = results.flatMap((r) => entriesOf(r.entries, DRIVE_A, table));
          expect(found.filter((e) => e.status === 'copied')).toHaveLength(1);
        }
      }
    } finally {
      await withAdmin(world, 'postgres', async (client) => {
        await client.query('alter database prb_drive_drive_a reset default_transaction_isolation');
      });
    }

    // 3 days for each table of each database, 1 version of each object.
    await expectOneVersionEach(bucket, 36);
    for (const table of TABLES) {
      const data = await bytesOf(bucket, keysOf(DRIVE_A, table, D).data);
      expect(data.toString('utf8')).toBe(dataOf(await dbLines(DRIVE_A, table)));
    }
    for (const database of DATABASES) {
      expect((await copyRows(database)).map((row) => [row.table_name, row.day])).toEqual([
        ['audit_event', D],
        ['audit_change', D],
        ['audit_event', '2026-12-07'],
        ['audit_change', '2026-12-07'],
        ['audit_event', '2026-12-08'],
        ['audit_change', '2026-12-08'],
      ]);
    }
  });

  it('TC-R1-03-74 a run after some days copies each day, in day order', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_event', [
      ...seqs(1, 2, '2026-12-04T09:00:00+05:30'),
      ...seqs(3, 4, '2026-12-05T09:00:00+05:30'),
      ...seqs(5, 6, '2026-12-06T09:00:00+05:30'),
    ]);

    const { entries } = await run(store);

    expect(entriesOf(entries, DRIVE_A, 'audit_event')).toEqual([
      entry(DRIVE_A, 'audit_event', 'copied', '2026-12-04'),
      entry(DRIVE_A, 'audit_event', 'copied', '2026-12-05'),
      entry(DRIVE_A, 'audit_event', 'copied', D),
    ]);
    const lines = await dbLines(DRIVE_A, 'audit_event');
    const expected: CopyRow[] = [];
    for (const [i, day] of ['2026-12-04', '2026-12-05', D].entries()) {
      const keys = keysOf(DRIVE_A, 'audit_event', day);
      const dayLines = lines.slice(2 * i, 2 * i + 2);
      const data = await bytesOf(bucket, keys.data);
      expect(data.toString('utf8')).toBe(dataOf(dayLines));
      expected.push(
        copyRow('audit_event', day, data, {
          first: 2 * i + 1,
          last: 2 * i + 2,
          count: 2,
          lastHash: hashOf(dayLines[1]),
        }),
      );
    }
    expect((await copyRows(DRIVE_A)).filter((row) => row.table_name === 'audit_event')).toEqual(
      expected,
    );
    expect(
      (await copyChanges(DRIVE_A))
        .filter((row) => row.copied_table === 'audit_event')
        .map((row) => row.day),
    ).toEqual(['2026-12-04', '2026-12-05', D]);
  });

  it('TC-R1-03-75 a put of the manifest that fails 1 time is repaired by the next run', async () => {
    const { bucket } = await fresh();
    await seed67();
    const real = storeFor(bucket);
    const failing = keysOf(DRIVE_A, 'audit_event', D).manifest;
    let failed = false;
    const store: AuditStore = {
      assertWriteOnce: () => real.assertWriteOnce(),
      getOldest: (key) => real.getOldest(key),
      getVersion: (key, versionId) => real.getVersion(key, versionId),
      list: (prefix) => real.list(prefix),
      listOldest: (prefix) => real.listOldest(prefix),
      put: async (key, body, retainUntil) => {
        if (key === failing && !failed) {
          failed = true;
          throw new Error('test put error');
        }
        await real.put(key, body, retainUntil);
      },
    };

    const first = await failedRun(store);

    expect(first.error).toMatchObject({ message: 'test put error' });
    expect(await copyRows(DRIVE_A)).toEqual([]);
    expect(await versionsOf(bucket, keysOf(DRIVE_A, 'audit_event', D).data)).toHaveLength(1);
    expect(await versionsOf(bucket, failing)).toEqual([]);
    expect(errors(first.lines)).toEqual([]);

    const second = await run(store);

    expect(second.entries).toEqual([
      ...each('already_copied', D, [CENTRAL]),
      ...each('copied', D, [DRIVE_A, DRIVE_B]),
    ]);
    await expectCopyOf67(bucket);
    await expectOneVersionEach(bucket, 12);
  });

  it('TC-R1-03-75 (stopped store) the store stops during the run: the run fails, and the next run makes the copy', async () => {
    const { bucket } = await fresh();
    await seed67();
    const real = storeFor(bucket);
    let stopped = false;
    const store: AuditStore = {
      assertWriteOnce: () => real.assertWriteOnce(),
      getVersion: (key, versionId) => real.getVersion(key, versionId),
      list: (prefix) => real.list(prefix),
      listOldest: (prefix) => real.listOldest(prefix),
      put: (key, body, retainUntil) => real.put(key, body, retainUntil),
      getOldest: async (key) => {
        if (key.includes(DRIVE_A) && !stopped) {
          stopped = true;
          await s3.stopServer();
        }
        return real.getOldest(key);
      },
    };
    let first: { error: unknown; lines: LogLine[] };
    try {
      first = await failedRun(store);
    } finally {
      await s3.startServer();
    }

    // A storage error is not a drive that does not answer: the run fails.
    expect(stopped).toBe(true);
    expect(first.error).not.toBeInstanceOf(AuditJobError);
    expect(first.lines).toEqual([]);
    expect(await copyRows(CENTRAL)).toHaveLength(2);
    expect(await copyRows(DRIVE_A)).toEqual([]);

    const second = await run(store);

    expect(second.entries).toEqual([
      ...each('already_copied', D, [CENTRAL]),
      ...each('copied', D, [DRIVE_A, DRIVE_B]),
    ]);
    await expectCopyOf67(bucket);
    await expectOneVersionEach(bucket, 12);
  });

  // Finding G1: a store that accepts the connection and never answers must not keep the run (and
  // its transaction and advisory lock) open: the call fails after the request timeout, as a
  // stopped store.
  it('TC-R1-03-75 (no answer) a store that never answers makes the run fail within seconds, as a stopped store', async () => {
    const { bucket } = await fresh();
    await seed67();
    const real = storeFor(bucket);
    const silent = await silentServer();
    try {
      const hanging = silentStore(silent.endpoint);
      const store: AuditStore = {
        assertWriteOnce: () => real.assertWriteOnce(),
        getVersion: (key, versionId) => hanging.getVersion(key, versionId),
        list: (prefix) => hanging.list(prefix),
        listOldest: (prefix) => hanging.listOldest(prefix),
        put: (key, body, retainUntil) => hanging.put(key, body, retainUntil),
        getOldest: (key) => hanging.getOldest(key),
      };
      const log = recorder();
      const { error, elapsed } = await within15s(
        runAuditDailyCopy({
          centralDatabaseUrl: world.appUrl,
          logger: log.logger,
          now: clock(CLOCK),
          store,
          retentionDays: RETENTION_DAYS,
        }),
      );

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toBe(NO_ANSWER);
      expect(isStorageError(error)).toBe(true);
      expect(error).not.toBeInstanceOf(AuditJobError);
      expect(elapsed).toBeLessThan(15_000);
      // A storage error is not a database that does not answer: no unavailable entry.
      expect(log.lines).toEqual([]);
      for (const database of DATABASES) expect(await copyRows(database)).toEqual([]);
    } finally {
      await silent.close();
    }
  });

  it('TC-R1-03-76 a bucket without Object Lock makes the run fail before any copy', async () => {
    await world.stateA();
    await emptyAuditTables(world);
    await seed67();
    await root.send(new CreateBucketCommand({ Bucket: 'prb-plain' }));

    const { error, lines } = await failedRun(storeFor('prb-plain'));

    expect(error).toBeInstanceOf(AuditJobError);
    expect(error).toMatchObject({
      name: 'AuditJobError',
      code: 'bucket_not_write_once',
      message: 'bucket_not_write_once',
    });
    expect(await allKeys('prb-plain')).toEqual([]);
    for (const database of DATABASES) expect(await copyRows(database)).toEqual([]);
    expect(lines).toEqual([
      {
        level: 'error',
        fields: { event: 'audit_store_check_failed', reason: 'bucket_not_write_once' },
      },
    ]);
  });

  it('TC-R1-03-76 (keys) a store that refuses the keys makes the run fail with 1 error line and no secret', async () => {
    const { bucket } = await fresh();
    await seed67();

    const { error, lines } = await failedRun(storeFor(bucket, 's3-Test-Wrong9'));

    expect(error).not.toBeInstanceOf(AuditJobError);
    expect(await allKeys(bucket)).toEqual([]);
    for (const database of DATABASES) expect(await copyRows(database)).toEqual([]);
    expect(lines).toEqual([
      { level: 'error', fields: { event: 'audit_store_check_failed', reason: 'store_error' } },
    ]);
    expect(JSON.stringify(lines)).not.toContain('s3-Test-Wrong9');
    expect(String(error)).not.toContain('s3-Test-Wrong9');
  });

  it('TC-R1-03-77 Bengali names and English names with spaces are copied as UTF-8', async () => {
    const { bucket, store } = await fresh();
    const names = ['রহিম শেখ', 'Sk.  Rahaman '];
    const drive = world.appDb(DRIVE_A);
    await withAudit(drive, CTX1, async (trx) => {
      for (const [i, name] of names.entries()) {
        await sql`insert into application (application_no, name) values (${`A-000${String(i + 1)}`}, ${name})`.execute(
          trx,
        );
      }
    });
    await world.link(DRIVE_A);
    // The day of the copy is the IST day of the link (database time), not of the test clock.
    const days = await linkDays(DRIVE_A, 'audit_change');
    expect(days).toHaveLength(1);
    const linkDay = days[0] ?? '';
    const at = new Date(Date.parse(`${linkDay}T01:00:00+05:30`) + 24 * 60 * 60 * 1000);

    const { entries } = await run(store, at.toISOString());

    expect(entriesOf(entries, DRIVE_A, 'audit_change')).toEqual([
      entry(DRIVE_A, 'audit_change', 'copied', linkDay),
    ]);
    const keys = keysOf(DRIVE_A, 'audit_change', linkDay);
    const bytes = await bytesOf(bucket, keys.data);
    for (const name of names) expect(bytes.includes(Buffer.from(name, 'utf8'))).toBe(true);
    const text = bytes.toString('utf8');
    expect(Buffer.from(text, 'utf8').equals(bytes)).toBe(true);
    const lines = text.slice(0, -1).split('\n');
    // R1-04: each insert of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain and in the copy.
    expect(lines).toHaveLength(4);
    const codePoints = (value: unknown): number[] =>
      Array.from(String(value)).map((c) => c.codePointAt(0) ?? -1);
    for (const line of lines) {
      const row = parseAuditLine(line);
      expect(auditHash(row)).toBe(row.hash);
    }
    const applicationLines = lines.filter(
      (line) => (JSON.parse(line) as Row).table_name === 'application',
    );
    expect(applicationLines).toHaveLength(2);
    applicationLines.forEach((line, i) => {
      const name = ((JSON.parse(line) as Row).new_row as Row).name;
      expect(codePoints(name)).toEqual(codePoints(names[i]));
    });
    expect(await manifestOf(bucket, keys.manifest)).toMatchObject({
      rowCount: 4,
      sha256: sha256(bytes),
    });
  });

  it('TC-R1-03-78 the central database and each ready drive are copied; a drive that is not ready is skipped', async () => {
    await world.stateA();
    await registryRows([
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ]);
    // The databases exist, as in TC-R1-02-31: a copy of a drive that is not ready would reach
    // them.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    await emptyAuditTables(world);
    const bucket = await newBucket();
    for (const database of DATABASES) {
      await seed(database, 'audit_event', seqs(1, 2, ON_D));
      await seed(database, 'audit_change', seqs(1, 3, ON_D));
    }

    const { entries, lines } = await run(storeFor(bucket));

    expect(entries).toEqual([
      ...each('copied', D),
      ...each('skipped', undefined, [driveDb('drive_c1'), driveDb('drive_f1')]),
    ]);
    for (const database of DATABASES) {
      for (const [table, n] of [
        ['audit_event', 2],
        ['audit_change', 3],
      ] as const) {
        const keys = keysOf(database, table, D);
        expect((await linesOf(bucket, keys.data)).map((row) => row.seq)).toEqual(
          Array.from({ length: n }, (_, i) => i + 1),
        );
        expect(await manifestOf(bucket, keys.manifest)).toMatchObject({ rowCount: n });
      }
    }
    expect(await allKeys(bucket, `audit/${driveDb('drive_c1')}/`)).toEqual([]);
    expect(await allKeys(bucket, `audit/${driveDb('drive_f1')}/`)).toEqual([]);
    expect(errors(lines)).toEqual([]);
    expect(infos(lines)).toEqual([runLine({ copied: 6, skipped: 4 })]);
  });

  it('TC-R1-03-78 (stopped drive) a drive on a stopped server gives unavailable entries, and is copied after its start', async () => {
    await withS2Admin('postgres', (client) =>
      client.query('drop database if exists prb_drive_drive_big with (force)'),
    );
    await world.stateA();
    await createDriveDatabase(
      { code: 'drive_big', host: s2.host, port: s2.port },
      { url: world.migratorUrl },
    );
    await emptyAuditTables(world);
    await s2World.guardOff(DRIVE_BIG, (admin) =>
      admin.query('truncate audit_event, audit_change, audit_copy'),
    );
    const bucket = await newBucket();
    for (const database of DATABASES) await seed(database, 'audit_event', seqs(1, 2, ON_D));
    await seedLinkedRows(
      s2World as AuditWorld,
      DRIVE_BIG,
      'audit_event',
      seqs(1, 4, ON_D).map(([seq, linkedAt]) => ({
        seq,
        linkedAt,
        values: seedValues('audit_event', seq),
      })),
      hashLine,
    );
    await s2.stop();
    let first: Run;
    try {
      first = await run(storeFor(bucket));
    } finally {
      await s2.start();
    }

    expect(first.entries).toEqual([
      ...each('copied', D),
      entry(DRIVE_BIG, 'audit_event', 'unavailable'),
      entry(DRIVE_BIG, 'audit_change', 'unavailable'),
    ]);
    expect(errors(first.lines)).toEqual([
      { event: 'audit_database_unavailable', database: DRIVE_BIG, drive: 'drive_big' },
    ]);
    expect(infos(first.lines)).toEqual([runLine({ copied: 6, unavailable: 2 })]);
    expect(await allKeys(bucket, `audit/${DRIVE_BIG}/`)).toEqual([]);
    for (const database of DATABASES) {
      const keys = keysOf(database, 'audit_event', D);
      expect((await linesOf(bucket, keys.data)).map((row) => row.seq)).toEqual([1, 2]);
    }

    const second = await run(storeFor(bucket));

    expect(second.entries).toEqual([
      ...each('already_copied', D),
      entry(DRIVE_BIG, 'audit_event', 'copied', D),
      entry(DRIVE_BIG, 'audit_change', 'copied', D),
    ]);
    expect(errors(second.lines)).toEqual([]);
    const big = keysOf(DRIVE_BIG, 'audit_event', D);
    expect((await linesOf(bucket, big.data)).map((row) => row.seq)).toEqual([1, 2, 3, 4]);
  });

  it('TC-R1-03-78 (central) the run fails when the central database does not answer', async () => {
    const bucket = await newBucket();
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());

    const { error, lines } = await failedRun(storeFor(bucket), CLOCK, url.toString());

    expect(error).toMatchObject({ code: 'ECONNREFUSED' });
    expect(lines).toEqual([]);
    expect(await allKeys(bucket)).toEqual([]);
  });

  it('TC-R1-03-78 (error) a drive error that is not unavailability fails its tables; the later drives are copied', async () => {
    const { bucket, store } = await fresh();
    // A ready drive whose database has no audit table: the copy fails with 42P01. In "C" order
    // drive_aa comes before drive_b.
    await registryRows([['drive_aa', 'ready']]);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_aa owner prb_owner');
      await client.query('grant connect on database prb_drive_drive_aa to prb_app');
    });
    await seed(DRIVE_B, 'audit_event', seqs(1, 2, ON_D));

    const { lines } = await runWithFailedTables(store);

    expect(await allKeys(bucket, `audit/${DRIVE_AA}/`)).toEqual([]);
    expect(errors(lines)).toEqual(
      TABLES.map((table) => tableFailed(DRIVE_AA, table, 'error', '42P01')),
    );
    expect(infos(lines)).toEqual([runLine({ copied: 6, failed: 2 })]);
    const keys = keysOf(DRIVE_B, 'audit_event', D);
    expect((await linesOf(bucket, keys.data)).map((row) => row.seq)).toEqual([1, 2]);
  });

  it('TC-R1-03-110 the copy has only linked rows; a row linked later is in the copy of its link day', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_change', seqs(1, 3, ON_D));
    const u = await world.guardOff(DRIVE_A, async (admin) => {
      const result = await admin.query<{ id: string }>(
        "insert into audit_change (id, recorded_at, db_user, txid, table_name, operation, new_row) values (pg_catalog.nextval('public.audit_change_id_seq'), '2026-12-06T23:30:00+05:30', 'prb_app', 2000, 'application', 'INSERT', '{\"name\": \"row u\"}') returning id::text as id",
      );
      return Number(result.rows[0]?.id);
    });
    const inObjects = async (): Promise<string[]> => {
      const found: string[] = [];
      for (const key of await allKeys(bucket, `audit/${DRIVE_A}/audit_change/`)) {
        if (!key.endsWith('.ndjson')) continue;
        if ((await linesOf(bucket, key)).some((row) => row.id === u)) found.push(key);
      }
      return found;
    };

    const first = await run(store);

    expect(entriesOf(first.entries, DRIVE_A, 'audit_change')).toEqual([
      entry(DRIVE_A, 'audit_change', 'copied', D),
    ]);
    const day6 = keysOf(DRIVE_A, 'audit_change', D);
    expect((await linesOf(bucket, day6.data)).map((row) => row.seq)).toEqual([1, 2, 3]);
    const manifest6 = (await manifestOf(bucket, day6.manifest)) as Row;
    expect(manifest6).toMatchObject({ rowCount: 3, lastSeq: 3 });
    expect(await inObjects()).toEqual([]);

    // u is linked as the link job does it: seq 4, prev_hash = the hash of seq 3.
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query('begin');
      await admin.query("set local timezone = 'UTC'");
      await admin.query(
        "update audit_change set seq = 4, linked_at = '2026-12-07T00:30:00+05:30', prev_hash = (select hash from audit_change where seq = 3), hash = repeat('0', 64) where id = $1",
        [u],
      );
      const line = await admin.query<{ line: string }>(
        'select pg_catalog.to_jsonb(t)::text as line from audit_change t where id = $1',
        [u],
      );
      await admin.query('update audit_change set hash = $2 where id = $1', [
        u,
        hashLine(line.rows[0]?.line ?? ''),
      ]);
      await admin.query('commit');
    });

    const second = await run(store, '2026-12-08T01:00:00+05:30');

    expect(entriesOf(second.entries, DRIVE_A, 'audit_change')).toEqual([
      entry(DRIVE_A, 'audit_change', 'already_copied', D),
      entry(DRIVE_A, 'audit_change', 'copied', '2026-12-07'),
    ]);
    expect(await versionsOf(bucket, day6.data)).toHaveLength(1);
    const day7 = keysOf(DRIVE_A, 'audit_change', '2026-12-07');
    const rows7 = await linesOf(bucket, day7.data);
    expect(rows7.map((row) => [row.id, row.seq])).toEqual([[u, 4]]);
    expect(rows7[0]?.prev_hash).toBe(manifest6.lastHash);
    expect(auditHash(parseAuditLine((await bytesOf(bucket, day7.data)).toString().trim()))).toBe(
      rows7[0]?.hash,
    );
    expect(await inObjects()).toEqual([day7.data]);
  });
});

describe('createS3AuditStore', () => {
  it('TC-R1-03-75 (no answer) getOldest and put of a store that never answers fail after the request timeout', async () => {
    const silent = await silentServer();
    try {
      const store = silentStore(silent.endpoint);
      for (const call of [
        () => store.getOldest('k/a'),
        () => store.put('k/a', Buffer.from('x', 'utf8'), RETAIN_UNTIL),
      ]) {
        const { error, elapsed } = await within15s(call());
        expect(error).toBeInstanceOf(Error);
        expect(error).toMatchObject({ name: 'TimeoutError' });
        expect(elapsed).toBeLessThan(15_000);
      }
    } finally {
      await silent.close();
    }
  });

  it('TC-R1-03-72 (store) getOldest gives the oldest version of exactly the key; list gives the keys in byte order', async () => {
    const bucket = await newBucket();
    const store = storeFor(bucket);
    const bytes = (text: string): Uint8Array => Buffer.from(text, 'utf8');
    const text = (value: Uint8Array | undefined): string | undefined =>
      value === undefined ? undefined : Buffer.from(value).toString('utf8');
    // LastModified has 1 second steps in the test store.
    const nextSecond = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1100));

    await store.assertWriteOnce();
    expect(await store.getOldest('k/a')).toBeUndefined();
    // An older object of a longer key: the prefix 'k/a' also lists it.
    await store.put('k/a.manifest.json', bytes('manifest'), RETAIN_UNTIL);
    await nextSecond();
    await store.put('k/a', bytes('first'), RETAIN_UNTIL);
    await nextSecond();
    await store.put('k/a', bytes('second'), RETAIN_UNTIL);
    // 2 versions, maybe with the same LastModified: the one listed last (the older) wins.
    await store.put('k/t', bytes('one'), RETAIN_UNTIL);
    await store.put('k/t', bytes('two'), RETAIN_UNTIL);
    await store.put('k/～', bytes(''), RETAIN_UNTIL);
    await store.put('k/😀', bytes(''), RETAIN_UNTIL);

    expect(text(await store.getOldest('k/a'))).toBe('first');
    expect(text(await store.getOldest('k/t'))).toBe('one');
    expect(text(await store.getOldest('k/a.manifest.json'))).toBe('manifest');
    expect(text(await store.getOldest('k/～'))).toBe('');
    expect(await store.getOldest('k/')).toBeUndefined();
    expect(await versionsOf(bucket, 'k/a')).toHaveLength(2);
    // UTF-8 byte order: U+FF5E (EF BD 9E) before U+1F600 (F0 9F 98 80); UTF-16 order is the
    // other way round.
    expect(await store.list('k/')).toEqual(['k/a', 'k/a.manifest.json', 'k/t', 'k/～', 'k/😀']);
    expect(await store.list('k/a')).toEqual(['k/a', 'k/a.manifest.json']);
    expect(await store.list('x/')).toEqual([]);
    for (const key of await store.list('k/')) {
      expect(await retentionOf(bucket, key)).toEqual({
        Mode: 'COMPLIANCE',
        RetainUntilDate: RETAIN_UNTIL,
      });
    }
  });
});
