// runAuditAnchor (design 14.4, hourly anchor, R1-41): each run reads the last linked seq and its
// hash of both audit tables of prb_central and of each ready drive, and puts 1 object with these
// anchors in the write-once store (Object Lock COMPLIANCE, SSE-S3). R1-65: the job writes only the
// rows of audit_anchor_run (and their audit rows) in prb_central. Each test uses a new bucket with
// Object Lock: a locked object cannot be removed.
import { createServer, type Socket } from 'node:net';
import { readFileSync } from 'node:fs';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { bootstrapRoles, createDriveDatabase } from '@prb/db';
import {
  APP,
  APP_PASSWORD,
  CTX1,
  MIGRATOR,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  driveDb,
  startAuditWorld,
  startSecondServer,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SecondServer,
} from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuditJobError,
  createS3AuditStore,
  isAnchorKey,
  runAuditLink,
  withAudit,
  type AuditAnchorEntry,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import { EMPTY_ANCHOR_SKEW_MS } from '../src/chain-check.js';
import { CENTRAL, DRIVE_A, DRIVE_B, emptyAuditTables, hashLine } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  RETAIN_UNTIL,
  T10,
  T11,
  anchorObjects,
  anchorsOf,
  expectTrueAnchors,
  lastLinked,
  linesAt,
  listVersions,
  plusMinutes,
  runAnchor,
  runCheck,
  seedRange,
  setDriveState,
  stateK1,
  type AnchorObject,
  type AnchorRun,
  type AnchorView,
  type Linked,
  type LogLine,
} from './support/anchor-world.js';

const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const DRIVE_C = driveDb('drive_c');
const DRIVE_N = driveDb('drive_n');
const DRIVE_BIG = driveDb('drive_big');
const DRIVE_C1 = driveDb('drive_c1');
const DRIVE_F1 = driveDb('drive_f1');
const CHECK_AT = '2026-12-07T10:30:00+05:30';
const NINE = '2026-12-07T09:00:00+05:30';
const NINE_FIFTY = '2026-12-07T09:50:00+05:30';
const EVENT_STATEMENT =
  'select t.seq::text as seq, t.hash from public.audit_event t where t.seq is not null order by t.seq desc limit 1';
const CHANGE_STATEMENT =
  'select t.seq::text as seq, t.hash from public.audit_change t where t.seq is not null order by t.seq desc limit 1';

let world: AuditWorld;
let s3: StartedObjectStore;
let root: S3Client;
let worker: S3Client;
let buckets = 0;

function s3Client(keys: { accessKeyId: string; secretAccessKey: string }): S3Client {
  return new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: keys,
    forcePathStyle: true,
  });
}

beforeAll(async () => {
  [world, s3] = await Promise.all([startAuditWorld(), startObjectStore()]);
  root = s3Client(s3.rootKeys);
  worker = s3Client(s3.workerKeys);
});

afterAll(async () => {
  root.destroy();
  worker.destroy();
  await Promise.all([s3.stop(), world.stop()]);
});

// --- records of the runs (TC-R1-41-15)

interface Records {
  texts: string[]; // each log line, each result or error, each object
  lines: string[]; // each log line
  objects: string[]; // the text of each anchor object
}

function keep(records: Records, run: AnchorRun): AnchorRun {
  for (const line of run.lines) {
    records.lines.push(JSON.stringify(line));
    records.texts.push(JSON.stringify(line));
  }
  if (run.entries === undefined) records.texts.push(String(run.error));
  else records.texts.push(JSON.stringify(run.entries));
  return run;
}

// --- the store

async function newBucket(lock = true): Promise<string> {
  buckets += 1;
  const bucket = `prb-anchor-${String(buckets)}`;
  await root.send(
    new CreateBucketCommand({
      Bucket: bucket,
      ...(lock ? { ObjectLockEnabledForBucket: true } : {}),
    }),
  );
  return bucket;
}

function storeFor(bucket: string): AuditStore {
  return createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey: s3.workerKeys.secretAccessKey,
  });
}

async function fresh(lock = true): Promise<{ bucket: string; store: AuditStore }> {
  const bucket = await newBucket(lock);
  return { bucket, store: storeFor(bucket) };
}

// The keys of the bucket (all prefixes) with the number of versions of each.
async function versionCounts(bucket: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const version of (await listVersions(root, bucket)).versions) {
    const key = version.Key ?? '';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// A server that accepts each connection and never answers.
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- the advisory locks of the link (audit_link: (7263, 1) audit_event, (7263, 2) audit_change)

// A test session of the database that holds the link locks (7263, n) in an open transaction. The
// returned function ends the transaction and the session.
async function holdLinkLocks(
  database: string,
  tables: readonly (1 | 2)[],
): Promise<() => Promise<void>> {
  const client = await world.admin(database);
  await client.query('begin');
  for (const n of tables) {
    await client.query('select pg_catalog.pg_advisory_xact_lock(7263, $1::int)', [n]);
  }
  return async () => {
    await client.query('rollback');
    await client.end();
  };
}

// The number of requests of a link lock (7263, n) that wait (not granted), in the database or in
// all databases of the server.
async function waitingLinkLocks(database?: string): Promise<number> {
  return withAdmin(world, 'postgres', async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_catalog.pg_locks l left join pg_catalog.pg_database d on d.oid = l.database where l.locktype = 'advisory' and not l.granted and l.classid = 7263 and ($1::text is null or d.datname = $1::text)",
      [database ?? null],
    );
    return result.rows[0]?.n ?? 0;
  });
}

// The store with a clock that is ms later: the LastModified of each listed version is ms later.
function later(store: AuditStore, ms: number): AuditStore {
  return {
    ...store,
    listOldest: async (prefix) =>
      (await store.listOldest(prefix)).map((item) => ({
        ...item,
        oldest:
          item.oldest === undefined
            ? undefined
            : {
                ...item.oldest,
                lastModified:
                  item.oldest.lastModified === undefined
                    ? undefined
                    : new Date(item.oldest.lastModified.getTime() + ms),
              },
      })),
  };
}

// --- the entries

function entry(
  database: string,
  table: AuditTable,
  status: AuditAnchorEntry['status'],
  seq: number | null,
): AuditAnchorEntry {
  return { database, table, status, seq };
}

function both(
  database: string,
  status: AuditAnchorEntry['status'],
  seq: number | null,
): AuditAnchorEntry[] {
  return ANCHOR_TABLES.map((table) => entry(database, table, status, seq));
}

// The entries of state K step 1: seq 5 in each table, seq 20 in audit_change of drive_a.
function k1Entries(): AuditAnchorEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) =>
      entry(database, table, 'anchored', database === DRIVE_A && table === 'audit_change' ? 20 : 5),
    ),
  );
}

function anchorOf(
  anchors: readonly AnchorView[],
  database: string,
  table: AuditTable,
): AnchorView | undefined {
  return anchors.find((anchor) => anchor.database === database && anchor.table === table);
}

// The last linked row of each of the 6 tables of state K.
async function lastLinkedAll(): Promise<Map<string, Linked>> {
  const found = new Map<string, Linked>();
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      found.set(`${database}/${table}`, await lastLinked(world, database, table));
    }
  }
  return found;
}

// The assertions of TC-R1-41-01 for a run at T10 after state K step 1.
async function expectRun01(
  bucket: string,
  run: AnchorRun,
  linked: Map<string, Linked>,
): Promise<void> {
  expect(run.error).toBeUndefined();
  expect(run.entries).toEqual(k1Entries());
  const objects = await anchorObjects(root, bucket);
  expect(objects).toHaveLength(1);
  const [object] = objects;
  expect(isAnchorKey(object?.key ?? '')).toBe(true);
  expect(object?.key.startsWith('audit-anchor/2026/12/07/10/0500000-')).toBe(true);
  expect(object?.mode).toBe('COMPLIANCE');
  expect(object?.retainUntil?.toISOString()).toBe(RETAIN_UNTIL);
  expect(object?.sse).toBe('AES256');
  expect((await versionCounts(bucket)).get(object?.key ?? '')).toBe(1);
  const anchors = anchorsOf(objects);
  expect(anchors).toHaveLength(6);
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      const anchor = anchorOf(anchors, database, table);
      expect(anchor).toBeDefined();
      expect({ seq: anchor?.seq, hash: anchor?.hash }).toEqual(linked.get(`${database}/${table}`));
    }
  }
  expect((object?.parsed as Record<string, unknown> | undefined)?.anchoredAt).toBe(
    '2026-12-07T04:35:00.000Z',
  );
  expect(
    [...(await versionCounts(bucket)).keys()].filter((key) => key.startsWith('audit/')),
  ).toEqual([]);
  expect(linesAt(run.lines, 'info')).toEqual([
    {
      event: 'audit_anchor_run',
      anchored: 6,
      skipped: 0,
      unavailable: 0,
      failed: 0,
      failedTables: [],
    },
  ]);
  expect(linesAt(run.lines, 'error')).toEqual([]);
}

// --- the databases

// Both audit tables of the database, each row as to_jsonb(row)::text, in id order.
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

async function allAuditRows(databases = DATABASES): Promise<string[][]> {
  const rows: string[][] = [];
  for (const database of databases) rows.push(await auditRows(database));
  return rows;
}

// The number of rows and an md5 of all rows (as text, in text order) of each table of schema
// public (1 fixed statement: the server runs the query of each table). A new row and a change to a
// row both change the value.
async function tableCounts(database: string): Promise<{ name: string; n: string }[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ name: string; n: string }>(
      "select c.relname as name, (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(pg_catalog.format('select count(*)::text || '':'' || pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, pg_catalog.chr(10) order by t::text), '''')) as n from public.%I t', c.relname), false, true, '')))[1]::text as n from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname",
    );
    return result.rows;
  });
}

// The tableCounts of each database (TC-R1-41-08, 09 (a), 17).
async function allTableCounts(): Promise<{ name: string; n: string }[][]> {
  const counts: { name: string; n: string }[][] = [];
  for (const database of DATABASES) counts.push(await tableCounts(database));
  return counts;
}

// R1-65: the tables of prb_central that a run changes (the run rows and their audit rows).
const RUN_TABLES = ['audit_anchor_run', 'audit_change', 'audit_event'];

// R1-65 (TC-R1-41-08, 09, 17): no row of a drive changes; in prb_central only RUN_TABLES change.
function expectOnlyRunRows(
  before: { name: string; n: string }[][],
  after: { name: string; n: string }[][],
): void {
  const other = (counts: { name: string; n: string }[]): { name: string; n: string }[] =>
    counts.filter((count) => !RUN_TABLES.includes(count.name));
  expect(after.slice(1)).toEqual(before.slice(1));
  expect(other(after[0] ?? [])).toEqual(other(before[0] ?? []));
  expect(other(before[0] ?? []).length).toBeGreaterThan(3);
}

// R1-65: the rows of audit_anchor_run as (status, error_code), and the number of audit_event rows
// of the run (action audit.anchor_run).
async function runRowsOf(): Promise<{ rows: [string, string | null][]; events: number }> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const rows = await admin.query<{ status: string; error_code: string | null }>(
      'select status, error_code from audit_anchor_run order by id',
    );
    const events = await admin.query<{ n: number }>(
      "select count(*)::int as n from audit_event where action = 'audit.anchor_run'",
    );
    return {
      rows: rows.rows.map((row) => [row.status, row.error_code]),
      events: events.rows[0]?.n ?? 0,
    };
  });
}

function insertApp(applicationNo: string, name = 'Rahim Sk') {
  return async (trx: Transaction<unknown>): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${name})`.execute(
      trx,
    );
  };
}

// The seeding of a database of the second server: guardOff with its superuser.
function s2Seeder(s2: SecondServer): AuditWorld {
  const guardOff = async <T>(
    database: string,
    fn: (admin: pg.Client) => Promise<T>,
  ): Promise<T> => {
    const url = new URL(s2.adminUrl);
    url.pathname = `/${database}`;
    const client = new pg.Client({ connectionString: url.toString() });
    client.on('error', () => undefined);
    await client.connect();
    try {
      await client.query('set session_replication_role = replica');
      return await fn(client);
    } finally {
      await client.end();
    }
  };
  return { guardOff } as unknown as AuditWorld;
}

const SECRETS = (): string[] => [
  s3.workerKeys.secretAccessKey,
  s3.workerKeys.accessKeyId,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  'postgres://',
];

function expectNoSecret(texts: readonly string[]): void {
  for (const text of texts) {
    for (const secret of SECRETS()) expect(text).not.toContain(secret);
  }
}

describe('runAuditAnchor', () => {
  it('TC-R1-41-01 a run puts 1 object with a true anchor of each of the 6 tables', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    const linked = await lastLinkedAll();

    const run = await runAnchor(world, store, T10);

    await expectRun01(bucket, run, linked);
  });

  it('TC-R1-41-02 only linked rows are anchored, and the job does not link', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    const before = await lastLinked(world, DRIVE_A, 'audit_change');
    const n = BigInt(before.seq ?? '0');
    for (const no of ['A-0071', 'A-0072', 'A-0073']) {
      await withAudit(world.appDb(DRIVE_A), CTX1, insertApp(no));
    }

    const first = await runAnchor(world, store, T10);

    expect(first.error).toBeUndefined();
    const firstAnchors = anchorsOf(await anchorObjects(root, bucket));
    expect(anchorOf(firstAnchors, DRIVE_A, 'audit_change')).toMatchObject({
      seq: n.toString(),
      hash: before.hash,
    });
    const unlinked = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ app: number; all: number }>(
        "select (count(*) filter (where table_name = 'application'))::int as app, count(*)::int as all from audit_change where seq is null",
      );
      return result.rows[0];
    });
    // The 3 inserts are not linked (each insert also adds a summary_outbox row, R1-04).
    expect(unlinked?.app).toBe(3);
    expect(unlinked?.all).toBeGreaterThanOrEqual(3);

    await world.link();
    const second = await runAnchor(world, store, T11);

    expect(second.error).toBeUndefined();
    const after = await lastLinked(world, DRIVE_A, 'audit_change');
    expect(after.seq).toBe((n + BigInt(unlinked?.all ?? 0)).toString());
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(2);
    expect(
      anchorOf(anchorsOf([objects[1] as AnchorObject]), DRIVE_A, 'audit_change'),
    ).toMatchObject({ seq: after.seq, hash: after.hash });
    await expectTrueAnchors(world, anchorsOf(objects));
  });

  it('TC-R1-41-03 a table with no linked row gets a null anchor, and the job does not fail', async () => {
    const { bucket, store } = await fresh();
    await world.stateA('drive_n');
    await world.guardOff(DRIVE_N, (admin) => admin.query('truncate audit_event'));

    const first = await runAnchor(world, store, T10);

    expect(first.error).toBeUndefined();
    expect(linesAt(first.lines, 'error')).toEqual([]);
    expect(first.entries?.find((e) => e.database === DRIVE_N && e.table === 'audit_event')).toEqual(
      entry(DRIVE_N, 'audit_event', 'anchored', null),
    );
    const firstObjects = await anchorObjects(root, bucket);
    const firstAnchors = anchorsOf(firstObjects);
    expect(anchorOf(firstAnchors, DRIVE_N, 'audit_event')).toMatchObject({ seq: null, hash: null });
    await expectTrueAnchors(world, firstAnchors);

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.error).toBeUndefined();
    expect(
      check.entries?.find((e) => e.database === DRIVE_N && e.table === 'audit_event'),
    ).toMatchObject({ status: 'ok', checkedRows: 0 });

    await withAudit(world.appDb(DRIVE_N), CTX1, () => Promise.resolve());
    await world.link();
    const second = await runAnchor(world, store, T11);

    expect(second.error).toBeUndefined();
    const row1 = await lastLinked(world, DRIVE_N, 'audit_event');
    expect(row1.seq).toBe('1');
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(2);
    expect(anchorOf(anchorsOf([objects[1] as AnchorObject]), DRIVE_N, 'audit_event')).toMatchObject(
      { seq: '1', hash: row1.hash },
    );
  });

  it('TC-R1-41-07 no key can remove or change an anchor object, and the check reads the oldest version', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    expect((await runAnchor(world, store, T10)).error).toBeUndefined();
    const [object] = await anchorObjects(root, bucket);
    expect(object).toBeDefined();
    const key = object?.key ?? '';
    const versionId = object?.versionId ?? '';
    // The other versions get a later LastModified (S3 keeps whole seconds).
    await sleep(1100);
    // Before the end of the lock, but not in the past: for a past date the store gives InvalidRequest.
    const shorter = new Date(Date.now() + 86_400_000);

    for (const client of [worker, root]) {
      await expect(
        client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId })),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expect(
        client.send(
          new PutObjectRetentionCommand({
            Bucket: bucket,
            Key: key,
            VersionId: versionId,
            Retention: { Mode: 'COMPLIANCE', RetainUntilDate: shorter },
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expect(
        client.send(
          new PutObjectRetentionCommand({
            Bucket: bucket,
            Key: key,
            VersionId: versionId,
            Retention: { Mode: 'GOVERNANCE', RetainUntilDate: new Date('2037-01-01T00:00:00Z') },
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
    }
    const kept = (await anchorObjects(root, bucket)).find((o) => o.versionId === versionId);
    expect(kept?.bytes).toEqual(object?.bytes);
    expect(kept?.mode).toBe('COMPLIANCE');
    expect(kept?.retainUntil?.toISOString()).toBe(RETAIN_UNTIL);

    // (4) and (5): a delete marker and a new version, with the worker keys, then the root keys.
    for (const [index, client] of [worker, root].entries()) {
      const marker = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      expect(marker.DeleteMarker).toBe(true);
      expect((await listVersions(root, bucket, 'audit-anchor/')).markers).toBe(index + 1);
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: '{}' }));
      expect((await versionCounts(bucket)).get(key)).toBe(index + 2);
      await sleep(1100);
    }
    const oldest = (await anchorObjects(root, bucket)).find((o) => o.versionId === versionId);
    expect(oldest?.bytes).toEqual(object?.bytes);

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.error).toBeUndefined();
    expect(check.entries).toHaveLength(6);
    expect(check.entries?.map((e) => e.status)).toEqual(Array(6).fill('ok'));
  });

  it('TC-R1-41-08 a bucket without Object Lock fails the run before any put', async () => {
    const { bucket, store } = await fresh(false);
    await stateK1(world);
    const counts = await allTableCounts();
    const rows = await allAuditRows();

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeInstanceOf(AuditJobError);
    expect(run.error).toMatchObject({ code: 'bucket_not_write_once' });
    const listed = await listVersions(root, bucket);
    expect(listed.versions).toEqual([]);
    expect(listed.markers).toBe(0);
    // R1-65: prb_central gets 1 run_failed row and its audit rows; the drives do not change.
    expectOnlyRunRows(counts, await allTableCounts());
    expect(await allAuditRows([DRIVE_A, DRIVE_B])).toEqual(rows.slice(1));
    expect(await runRowsOf()).toEqual({
      rows: [['run_failed', 'bucket_not_write_once']],
      events: 1,
    });
    expect(run.lines.map((line) => ({ level: line.level, fields: line.fields }))).toEqual([
      {
        level: 'error',
        fields: { event: 'audit_store_check_failed', reason: 'bucket_not_write_once' },
      },
    ]);
  });

  it('TC-R1-41-09 (stopped store) the run fails, and the next run puts the anchors', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    const counts = await allTableCounts();
    const rows = await allAuditRows();
    const linked = await lastLinkedAll();

    await s3.stopServer();
    let first: AnchorRun;
    try {
      first = await runAnchor(world, store, T10);
    } finally {
      await s3.startServer();
    }

    expect(first.error).toBeDefined();
    expect(first.error).not.toBeInstanceOf(AuditJobError);
    expect(first.entries).toBeUndefined();
    expect((await listVersions(root, bucket)).versions).toEqual([]);
    // R1-65: prb_central gets 1 run_failed row and its audit rows; the drives do not change.
    expectOnlyRunRows(counts, await allTableCounts());
    expect(await allAuditRows([DRIVE_A, DRIVE_B])).toEqual(rows.slice(1));
    expect(await runRowsOf()).toEqual({ rows: [['run_failed', 'storage_error']], events: 1 });

    const second = await runAnchor(world, store, T10);

    await expectRun01(bucket, second, linked);
  }, 120_000);

  it('TC-R1-41-09 (put fails 1 time) the next run puts 1 object', async () => {
    const { bucket, store: real } = await fresh();
    await stateK1(world);
    const slowDown = Object.assign(new Error('slow down'), { name: 'SlowDown' });
    let puts = 0;
    const store: AuditStore = {
      ...real,
      assertWriteOnce: () => real.assertWriteOnce(),
      put: (key, body, retainUntil) => {
        puts += 1;
        return puts === 1 ? Promise.reject(slowDown) : real.put(key, body, retainUntil);
      },
    };

    const first = await runAnchor(world, store, T10);

    expect(first.error).toBe(slowDown);
    expect((await listVersions(root, bucket)).versions).toEqual([]);

    const second = await runAnchor(world, store, T10);

    expect(second.error).toBeUndefined();
    expect(second.entries).toEqual(k1Entries());
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(1);
    const anchors = anchorsOf(objects);
    expect(anchors).toHaveLength(6);
    await expectTrueAnchors(world, anchors);
    expect([...(await versionCounts(bucket)).values()].every((n) => n === 1)).toBe(true);
  });

  it('TC-R1-41-09 (no answer) a store that never answers makes the run fail within 30 s', async () => {
    const { store: real } = await fresh();
    await stateK1(world);
    const silent = await silentServer();
    try {
      const hanging = createS3AuditStore(
        {
          bucket: 'prb-silent',
          endpoint: silent.endpoint,
          region: s3.region,
          accessKeyId: s3.workerKeys.accessKeyId,
          secretAccessKey: s3.workerKeys.secretAccessKey,
        },
        { connectionTimeoutMs: 1000, requestTimeoutMs: 2000 },
      );
      const store: AuditStore = {
        assertWriteOnce: () => real.assertWriteOnce(),
        put: (key, body, retainUntil) => hanging.put(key, body, retainUntil),
        getOldest: (key) => hanging.getOldest(key),
        getVersion: (key, versionId) => hanging.getVersion(key, versionId),
        list: (prefix) => hanging.list(prefix),
        listOldest: (prefix) => hanging.listOldest(prefix),
      };
      const started = Date.now();

      const run = await runAnchor(world, store, T10);

      expect(run.error).toBeInstanceOf(Error);
      expect(run.error).not.toBeInstanceOf(AuditJobError);
      expect(Date.now() - started).toBeLessThan(30_000);
    } finally {
      await silent.close();
    }
  }, 60_000);

  it('TC-R1-41-10 a drive that does not answer gets unavailable entries, and the run goes on', async () => {
    const { bucket, store } = await fresh();
    const s2 = await startSecondServer();
    try {
      await bootstrapRoles(s2.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
      await world.stateA('drive_c');
      await createDriveDatabase(
        { code: 'drive_big', host: s2.host, port: s2.port },
        { url: world.migratorUrl },
      );
      const s2World = s2Seeder(s2);
      await emptyAuditTables(world, [CENTRAL, DRIVE_A, DRIVE_B, DRIVE_C]);
      await s2World.guardOff(DRIVE_BIG, (admin) =>
        admin.query('truncate audit_event, audit_change, audit_copy'),
      );
      for (const database of [CENTRAL, DRIVE_A, DRIVE_B, DRIVE_C]) {
        for (const table of ANCHOR_TABLES)
          await seedRange(world, database, table, 1, 3, () => NINE);
      }
      for (const table of ANCHOR_TABLES)
        await seedRange(s2World, DRIVE_BIG, table, 1, 3, () => NINE);
      await s2.stop();

      const first = await runAnchor(world, store, T10);

      expect(first.error).toBeUndefined();
      expect(first.entries).toEqual([
        ...both(CENTRAL, 'anchored', 3),
        ...both(DRIVE_A, 'anchored', 3),
        ...both(DRIVE_B, 'anchored', 3),
        ...both(DRIVE_BIG, 'unavailable', null),
        ...both(DRIVE_C, 'anchored', 3),
      ]);
      const objects = await anchorObjects(root, bucket);
      expect(objects).toHaveLength(1);
      const anchors = anchorsOf(objects);
      expect(anchors.filter((a) => a.database === DRIVE_BIG)).toEqual([]);
      expect(anchors).toHaveLength(8);
      await expectTrueAnchors(world, anchors);
      expect(linesAt(first.lines, 'error')).toEqual([
        { event: 'audit_database_unavailable', database: DRIVE_BIG, drive: 'drive_big' },
      ]);
      expect(linesAt(first.lines, 'info')).toEqual([
        {
          event: 'audit_anchor_run',
          anchored: 8,
          skipped: 0,
          unavailable: 2,
          failed: 0,
          failedTables: [],
        },
      ]);
      expectNoSecret(first.lines.map((line) => JSON.stringify(line)));

      await s2.start();
      const second = await runAnchor(world, store, T11);

      expect(second.error).toBeUndefined();
      expect(second.entries?.filter((e) => e.database === DRIVE_BIG)).toEqual(
        both(DRIVE_BIG, 'anchored', 3),
      );
    } finally {
      await s2.remove();
    }
  }, 180_000);

  // Owner review of #35, repair F1: after a successful put, the run does not throw. A retry would
  // put a second object with the same anchors and would not repair the failed table.
  it('TC-R1-41-11 an error of one drive table gives a failed entry, the other anchors are put, and the run returns', async () => {
    const { bucket, store } = await fresh();
    await world.stateA('drive_c');
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_event from prb_app'),
    );

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeUndefined();
    expect(run.entries?.find((e) => e.database === DRIVE_A && e.table === 'audit_event')).toEqual(
      entry(DRIVE_A, 'audit_event', 'failed', null),
    );
    expect(run.entries?.filter((e) => e.status === 'anchored')).toHaveLength(7);
    const errors = linesAt(run.lines, 'error');
    expect(errors).toHaveLength(1);
    const [line] = errors as Record<string, unknown>[];
    expect(Object.keys(line ?? {}).sort()).toEqual([
      'database',
      'errorCode',
      'errorName',
      'event',
      'table',
    ]);
    expect(line).toMatchObject({
      event: 'audit_table_failed',
      database: DRIVE_A,
      table: 'audit_event',
      errorCode: '42501',
    });
    expect(typeof line?.errorName).toBe('string');
    expect(run.lines.at(-1)).toEqual({
      level: 'info',
      fields: {
        event: 'audit_anchor_run',
        anchored: 7,
        skipped: 0,
        unavailable: 0,
        failed: 1,
        failedTables: [`${DRIVE_A}/audit_event`],
      },
      message: 'audit anchor run',
    });
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(1);
    const anchors = anchorsOf(objects);
    expect(anchors).toHaveLength(7);
    expect(anchorOf(anchors, DRIVE_A, 'audit_event')).toBeUndefined();
    await expectTrueAnchors(world, anchors);
  });

  it('TC-R1-41-51 a run with failed tables returns, so 1 run puts exactly 1 object', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_event from prb_app'),
    );
    await withAdmin(world, DRIVE_B, (admin) =>
      admin.query('revoke select on audit_change from prb_app'),
    );

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeUndefined();
    expect(run.entries?.map((e) => [e.database, e.table, e.status])).toEqual([
      [CENTRAL, 'audit_event', 'anchored'],
      [CENTRAL, 'audit_change', 'anchored'],
      [DRIVE_A, 'audit_event', 'failed'],
      [DRIVE_A, 'audit_change', 'anchored'],
      [DRIVE_B, 'audit_event', 'anchored'],
      [DRIVE_B, 'audit_change', 'failed'],
    ]);
    expect(linesAt(run.lines, 'info')).toEqual([
      {
        event: 'audit_anchor_run',
        anchored: 4,
        skipped: 0,
        unavailable: 0,
        failed: 2,
        failedTables: [`${DRIVE_A}/audit_event`, `${DRIVE_B}/audit_change`],
      },
    ]);
    const counts = await versionCounts(bucket);
    expect([...counts.values()]).toEqual([1]);
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(1);
    const anchors = anchorsOf(objects);
    expect(anchors.map((a) => `${a.database}/${a.table}`)).toEqual([
      `${CENTRAL}/audit_event`,
      `${CENTRAL}/audit_change`,
      `${DRIVE_A}/audit_change`,
      `${DRIVE_B}/audit_event`,
    ]);
    await expectTrueAnchors(world, anchors);
  });

  it('TC-R1-41-12 the run fails when the central database does not answer', async () => {
    const { bucket, store } = await fresh();
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());

    const run = await runAnchor(world, store, T10, url.toString());

    expect(run.error).toMatchObject({ code: 'ECONNREFUSED' });
    expect((await listVersions(root, bucket)).versions).toEqual([]);
    expectNoSecret([String(run.error), ...run.lines.map((line) => JSON.stringify(line))]);
  });

  it('TC-R1-41-13 a drive that is not ready gets skipped entries and no session', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_c1', $1, $2, 'prb_drive_drive_c1', 'creating'), ('drive_f1', $1, $2, 'prb_drive_drive_f1', 'failed')",
        [world.host, world.port],
      );
    });
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    const seen = new Set<string>();
    let sampling = true;
    const sampler = withAdmin(world, 'postgres', async (client) => {
      while (sampling) {
        const result = await client.query<{ datname: string | null }>(
          'select datname from pg_stat_activity',
        );
        for (const row of result.rows) if (row.datname !== null) seen.add(row.datname);
        await sleep(50);
      }
    });

    let run: AnchorRun;
    try {
      run = await runAnchor(world, store, T10);
    } finally {
      sampling = false;
      await sampler;
    }

    expect(run.error).toBeUndefined();
    expect(run.entries).toHaveLength(10);
    expect(run.entries?.slice(6)).toEqual([
      ...both(DRIVE_C1, 'skipped', null),
      ...both(DRIVE_F1, 'skipped', null),
    ]);
    expect(run.entries?.slice(0, 6).map((e) => [e.database, e.table, e.status])).toEqual(
      DATABASES.flatMap((database) => ANCHOR_TABLES.map((table) => [database, table, 'anchored'])),
    );
    const anchors = anchorsOf(await anchorObjects(root, bucket));
    expect(anchors.map((a) => a.database).filter((d) => d === DRIVE_C1 || d === DRIVE_F1)).toEqual(
      [],
    );
    expect(anchors).toHaveLength(6);
    expect(seen.has('prb_drive_drive_c1')).toBe(false);
    expect(seen.has('prb_drive_drive_f1')).toBe(false);
    expect(linesAt(run.lines, 'error')).toEqual([]);
    expect(linesAt(run.lines, 'info')).toEqual([
      {
        event: 'audit_anchor_run',
        anchored: 6,
        skipped: 4,
        unavailable: 0,
        failed: 0,
        failedTables: [],
      },
    ]);
  });

  it('TC-R1-41-14 a drive that becomes ready during a run gets its first anchor in the next run (owner answer Q-c)', async () => {
    const { bucket, store: real } = await fresh();
    await world.stateA('drive_c1');
    await emptyAuditTables(world, [DRIVE_C1]);
    for (const table of ANCHOR_TABLES) await seedRange(world, DRIVE_C1, table, 1, 3, () => NINE);
    await setDriveState(world, 'drive_c1', 'creating');
    let puts = 0;
    const store: AuditStore = {
      ...real,
      assertWriteOnce: () => real.assertWriteOnce(),
      put: async (key, body, retainUntil) => {
        puts += 1;
        if (puts === 1) await setDriveState(world, 'drive_c1', 'ready');
        await real.put(key, body, retainUntil);
      },
    };

    const first = await runAnchor(world, store, T10);

    expect(first.error).toBeUndefined();
    expect(first.entries?.filter((e) => e.database === DRIVE_C1)).toEqual(
      both(DRIVE_C1, 'skipped', null),
    );
    const firstAnchors = anchorsOf(await anchorObjects(root, bucket));
    expect(firstAnchors.filter((a) => a.database === DRIVE_C1)).toEqual([]);

    const check = await runCheck(world, real, CHECK_AT);

    expect(check.error).toBeUndefined();
    expect(check.entries?.filter((e) => e.database === DRIVE_C1).map((e) => e.status)).toEqual([
      'ok',
      'ok',
    ]);

    const second = await runAnchor(world, real, T11);

    expect(second.error).toBeUndefined();
    expect(second.entries?.filter((e) => e.database === DRIVE_C1)).toEqual(
      both(DRIVE_C1, 'anchored', 3),
    );
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(2);
    await expectTrueAnchors(world, anchorsOf(objects));
  });

  it('TC-R1-41-16 the anchor holds the stored hash of a row with Bengali text, and no row value', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    await withAudit(world.appDb(DRIVE_A), CTX1, insertApp('A-0081', 'রহিম শেখ'));
    await withAudit(world.appDb(DRIVE_A), CTX1, insertApp('A-0082', 'Sk.  Rahaman '));
    await world.link();
    const m = await lastLinked(world, DRIVE_A, 'audit_change');
    const line = await withAdmin(world, DRIVE_A, async (admin) => {
      await admin.query("set timezone = 'UTC'");
      const result = await admin.query<{ line: string }>(
        'select pg_catalog.to_jsonb(t)::text as line from audit_change t where t.seq = $1::bigint',
        [m.seq],
      );
      return result.rows[0]?.line ?? '';
    });

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeUndefined();
    const objects = await anchorObjects(root, bucket);
    expect(anchorOf(anchorsOf(objects), DRIVE_A, 'audit_change')).toMatchObject({
      seq: m.seq,
      hash: m.hash,
    });
    expect(m.hash).toBe(hashLine(line));
    expect(objects[0]?.text).not.toContain('রহিম');
    expect(objects[0]?.text).not.toContain('Rahaman');

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.error).toBeUndefined();
    expect(check.entries?.every((e) => e.status === 'ok')).toBe(true);
  });

  // R1-65: the job changes only audit_anchor_run, audit_event and audit_change of prb_central.
  it('TC-R1-41-17 the anchor job changes only the run rows and their audit rows of prb_central', async () => {
    const { store } = await fresh();
    await stateK1(world);
    const counts = [];
    for (const database of DATABASES) counts.push(await tableCounts(database));
    const rows = await allAuditRows();

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeUndefined();
    const after = [];
    for (const database of DATABASES) after.push(await tableCounts(database));
    expectOnlyRunRows(counts, after);
    expect(await allAuditRows([DRIVE_A, DRIVE_B])).toEqual(rows.slice(1));
    const central = await auditRows(CENTRAL);
    expect(central).toEqual(expect.arrayContaining(rows[0] ?? []));
    expect(central).toHaveLength((rows[0]?.length ?? 0) + 7);
    expect((await runRowsOf()).rows).toEqual(Array(6).fill(['anchored', null]));
    const regclass = await withAdmin(world, CENTRAL, async (admin) => {
      const result = await admin.query<{ r: string | null }>(
        "select pg_catalog.to_regclass('public.audit_anchor')::text as r",
      );
      return result.rows[0]?.r;
    });
    expect(regclass).toBeNull();
  });

  // The size of the large table of TC-R1-41-20. The planner reads the index of seq from about 10
  // rows. The seed is 1 insert: audited inserts and the link job took more than 300 s on CI.
  const BIG_TABLE_ROWS = 20_000;

  it('TC-R1-41-20 the read of the last linked row uses the index of seq', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    // BIG_TABLE_ROWS linked rows in 1 statement, with the guard off (no trigger runs), after the
    // last linked row of state A. The rows continue the chain by prev_hash, but their hashes are
    // not the hashes of their lines (the seq in hexadecimal): this test reads only the plan and
    // the last seq.
    await world.guardOff(DRIVE_A, (admin) =>
      admin.query(
        "insert into public.audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, actor_role, reason, table_name, operation) select pg_catalog.nextval('public.audit_change_id_seq'), l.seq + g, case when g = 1 then l.hash else pg_catalog.lpad(pg_catalog.to_hex(l.seq + g - 1), 64, '0') end, pg_catalog.lpad(pg_catalog.to_hex(l.seq + g), 64, '0'), pg_catalog.now(), pg_catalog.now(), 'prb_app', 1000 + l.seq + g, 'system', 'seed', 'application', 'INSERT' from (select coalesce(max(t.seq), 0) as seq, coalesce((select u.hash from public.audit_change u where u.seq is not null order by u.seq desc limit 1), pg_catalog.repeat('0', 64)) as hash from public.audit_change t) l, pg_catalog.generate_series(1, $1::int) g",
        [BIG_TABLE_ROWS],
      ),
    );
    // The planner uses the statistics of the table, as autovacuum makes them in production.
    await withAdmin(world, DRIVE_A, async (admin) => {
      await admin.query('analyze public.audit_change');
    });
    const source = readFileSync(new URL('../src/jobs/anchor.ts', import.meta.url), 'utf8').replace(
      /\s+/g,
      ' ',
    );
    expect(source).toContain(EVENT_STATEMENT);
    expect(source).toContain(CHANGE_STATEMENT);

    const plan = await withLogin(world, APP, DRIVE_A, async (client) => {
      const result = await client.query<{ 'QUERY PLAN': string }>(
        'explain select t.seq::text as seq, t.hash from public.audit_change t where t.seq is not null order by t.seq desc limit 1',
      );
      return result.rows.map((row) => row['QUERY PLAN']).join('\n');
    });
    expect(plan).toMatch(/Index (Only )?Scan( Backward)? using audit_change_seq_key/);
    expect(plan).not.toContain('Seq Scan');

    const run = await runAnchor(world, store, T10);

    expect(run.error).toBeUndefined();
    const max = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ n: string }>(
        'select max(seq)::text as n from audit_change',
      );
      return result.rows[0]?.n;
    });
    expect(
      anchorOf(anchorsOf(await anchorObjects(root, bucket)), DRIVE_A, 'audit_change')?.seq,
    ).toBe(max);
  }, 30_000);

  it('TC-R1-41-21 a second and a third run of the same hour put new keys, and no key gets a second version', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    expect((await runAnchor(world, store, T10)).error).toBeUndefined();
    const [firstObject] = await anchorObjects(root, bucket);

    const second = await runAnchor(world, store, T10);
    await seedRange(world, DRIVE_A, 'audit_change', 21, 25, (seq) => plusMinutes(NINE_FIFTY, seq));
    const third = await runAnchor(world, store, T10);

    for (const run of [second, third]) {
      expect(run.error).toBeUndefined();
      expect(linesAt(run.lines, 'error')).toEqual([]);
      expect(run.entries?.every((e) => e.status === 'anchored')).toBe(true);
    }
    const counts = await versionCounts(bucket);
    expect(counts.size).toBe(3);
    expect([...counts.values()]).toEqual([1, 1, 1]);
    const objects = await anchorObjects(root, bucket);
    expect(objects.map((o) => o.versionId)).toContain(firstObject?.versionId);
    const anchors = anchorsOf(objects);
    await expectTrueAnchors(world, anchors);
    expect(
      anchors
        .filter((a) => a.database === DRIVE_A && a.table === 'audit_change')
        .map((a) => Number(a.seq))
        .sort((a, b) => a - b),
    ).toEqual([20, 20, 25]);

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.entries?.every((e) => e.status === 'ok')).toBe(true);
  });

  it('TC-R1-41-22 2 runs at the same time both complete with true anchors', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);

    const [a, b] = await Promise.all([
      runAnchor(world, store, T10),
      runAnchor(world, store, T10),
      seedRange(world, DRIVE_A, 'audit_change', 21, 25, (seq) => plusMinutes(NINE_FIFTY, seq)),
    ]);

    for (const run of [a, b]) {
      expect(run.error).toBeUndefined();
      const text = JSON.stringify(run.lines);
      expect(text).not.toContain('40P01');
      expect(text).not.toMatch(/\b40001\b/);
    }
    const counts = await versionCounts(bucket);
    expect([...counts.values()]).toEqual([1, 1]);
    const anchors = anchorsOf(await anchorObjects(root, bucket));
    await expectTrueAnchors(world, anchors);
    for (const anchor of anchors.filter(
      (x) => x.database === DRIVE_A && x.table === 'audit_change',
    )) {
      expect(['20', '25']).toContain(anchor.seq);
    }

    const check = await runCheck(world, store, CHECK_AT);

    expect(check.entries?.every((e) => e.status === 'ok')).toBe(true);
  });

  it('TC-R1-41-23 the anchor job does not block an insert, and its seq does not go down', async () => {
    const { bucket, store } = await fresh();
    await world.stateA();
    const start = BigInt((await lastLinked(world, DRIVE_A, 'audit_change')).seq ?? '0');
    await seedRange(world, DRIVE_A, 'audit_change', Number(start) + 1, 2000, () => NINE);
    const loop = { done: false };
    const linkErrors: unknown[] = [];

    const inserts = [0, 1, 2, 3, 4].map(async (p) => {
      const db = world.appDb(DRIVE_A, 1);
      await sql`set lock_timeout = '1s'`.execute(db);
      for (let i = 0; i < 200; i += 1) {
        await withAudit(db, CTX1, insertApp(`L${String(p)}-${String(i).padStart(3, '0')}`));
      }
    });
    const links = (async () => {
      while (!loop.done) {
        try {
          await runAuditLink({
            centralDatabaseUrl: world.appUrl,
            logger: { info: () => undefined, error: () => undefined },
          });
        } catch (error) {
          linkErrors.push(error);
        }
        await sleep(100);
      }
    })();
    const runs: AnchorRun[] = [];
    const anchoring = (async () => {
      for (let hour = 10; hour <= 19; hour += 1) {
        runs.push(await runAnchor(world, store, `2026-12-07T${String(hour)}:05:00+05:30`));
      }
    })();
    const results = await Promise.allSettled([...inserts, anchoring]);
    loop.done = true;
    await links;

    expect(results.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))).toEqual(
      Array(6).fill('ok'),
    );
    expect(linkErrors).toEqual([]);
    expect(runs).toHaveLength(10);
    for (const run of runs) expect(run.error).toBeUndefined();
    await world.link();
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(10);
    const anchors = anchorsOf(objects);
    await expectTrueAnchors(world, anchors);
    const byTable = new Map<string, bigint[]>();
    for (const anchor of anchors) {
      const name = `${anchor.database}/${anchor.table}`;
      byTable.set(name, [...(byTable.get(name) ?? []), BigInt(anchor.seq ?? '0')]);
    }
    expect(byTable.size).toBe(6);
    for (const seqs of byTable.values()) {
      expect(seqs).toHaveLength(10);
      for (let i = 1; i < seqs.length; i += 1) {
        expect((seqs[i] ?? 0n) >= (seqs[i - 1] ?? 0n)).toBe(true);
      }
    }

    const check = await runCheck(world, store, '2026-12-07T19:30:00+05:30');

    expect(check.error).toBeUndefined();
    expect(check.entries?.every((e) => e.status === 'ok')).toBe(true);
  }, 300_000);

  // TC-R1-41-15 does its own runs (item gate of the owner review, round 3, nit 2): it passes when
  // it runs alone.
  it('TC-R1-41-15 no log line, result, error or object of the runs has a secret, a key, a hash or a row value', async () => {
    const records: Records = { texts: [], lines: [], objects: [] };
    await world.stateA('drive_c');
    await withAudit(world.appDb(DRIVE_A), CTX1, insertApp('A-0081', 'রহিম শেখ'));
    await world.link();
    const { bucket, store } = await fresh();

    // (1) A normal run.
    expect(keep(records, await runAnchor(world, store, T10)).error).toBeUndefined();
    // (2) A failed table.
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_event from prb_app'),
    );
    expect(keep(records, await runAnchor(world, store, T10)).error).toBeUndefined();
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('grant select on audit_event to prb_app'),
    );
    // (3) A ready drive that does not answer.
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_x', '127.0.0.1', $1, 'prb_drive_drive_x', 'ready')",
        [await closedPort()],
      );
    });
    expect(keep(records, await runAnchor(world, store, T10)).error).toBeUndefined();
    await setDriveState(world, 'drive_x', 'failed');
    // (4) A table with no linked row whose link lock is held longer than the lock timeout.
    await world.guardOff(DRIVE_C, (admin) => admin.query('truncate audit_change'));
    const release = await holdLinkLocks(DRIVE_C, [2]);
    try {
      const run = keep(
        records,
        await runAnchor(world, store, T10, world.appUrl, { emptyReadLockTimeoutMs: 200 }),
      );
      expect(run.error).toBeUndefined();
    } finally {
      await release();
    }
    // (5) A store whose put fails.
    const slowDown = Object.assign(new Error('slow down'), { name: 'SlowDown' });
    const failing: AuditStore = { ...store, put: () => Promise.reject(slowDown) };
    expect(keep(records, await runAnchor(world, failing, T11)).error).toBe(slowDown);
    // (6) A bucket without Object Lock.
    const unlocked = await fresh(false);
    expect(keep(records, await runAnchor(world, unlocked.store, T11)).error).toMatchObject({
      code: 'bucket_not_write_once',
    });
    // (7) A central database that does not answer.
    const url = new URL(world.appUrl);
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    expect(keep(records, await runAnchor(world, store, T11, url.toString())).error).toMatchObject({
      code: 'ECONNREFUSED',
    });
    for (const object of await anchorObjects(root, bucket)) {
      records.objects.push(object.text);
      records.texts.push(object.text);
    }

    // The runs gave each kind of error line and 4 objects.
    const errors = records.lines
      .map((line) => JSON.parse(line) as LogLine)
      .filter((line) => line.level === 'error')
      .map((line) => line.fields as Record<string, unknown>);
    expect(
      errors.filter((line) => line.event === 'audit_table_failed').map((line) => line.errorCode),
    ).toEqual(['42501', '55P03']);
    expect(errors.filter((line) => line.event === 'audit_database_unavailable')).toHaveLength(1);
    expect(errors.filter((line) => line.event === 'audit_store_check_failed')).toHaveLength(1);
    expect(records.objects).toHaveLength(4);
    expectNoSecret(records.texts);
    for (const line of records.lines) {
      expect(line).not.toContain('audit-anchor/');
      expect(line).not.toMatch(/[0-9a-f]{64}/);
      expect(line).not.toContain(CTX1.ip);
      expect(line).not.toContain(CTX1.actorId);
      expect(line).not.toContain('রহিম');
    }
    for (const text of records.objects) {
      expect(text).not.toContain('রহিম');
      const parsed = JSON.parse(text) as { anchors: object[] };
      expect(Object.keys(parsed).sort()).toEqual(['anchoredAt', 'anchors']);
      for (const anchor of parsed.anchors) {
        expect(Object.keys(anchor).sort()).toEqual(['database', 'hash', 'seq', 'table']);
      }
    }
  }, 120_000);

  // Item gate of the owner review, round 3: audit_link takes the lock (7263, 2), then gives each
  // row of its transaction 1 linked_at (L). A run while the first link of a table is open must not
  // write an empty anchor: the check would give anchor_mismatch for ever when the run is after
  // L + 5 min.
  it('TC-R1-41-57 a table whose first link is open during the run gets a point anchor after the commit, and the check is ok', async () => {
    const { bucket, store } = await fresh();
    await world.stateA('drive_n');
    await world.guardOff(DRIVE_N, (admin) => admin.query('truncate audit_change'));
    await withAudit(world.appDb(DRIVE_N), CTX1, insertApp('N-0001'));
    const allowed = await withLogin(world, APP, DRIVE_N, async (client) => {
      const result = await client.query<{ has: boolean }>(
        "select pg_catalog.has_function_privilege('pg_catalog.pg_advisory_xact_lock(integer, integer)', 'execute') as has",
      );
      return result.rows[0]?.has;
    });
    expect(allowed).toBe(true);
    // The clock of the job and of the store: 10 minutes after L.
    const shift = 10 * 60_000;
    const at = new Date(Date.now() + shift).toISOString();
    const linker = await world.as(APP.user, APP.password, DRIVE_N);
    let open = false;
    let run: AnchorRun;
    let waited = false;
    try {
      await linker.query('begin');
      open = true;
      const linked = await linker.query<{ n: number }>(
        "select public.audit_link('audit_change')::int as n",
      );
      expect(linked.rows[0]?.n).toBeGreaterThan(0);

      const job = { done: false };
      const running = runAnchor(world, store, at).finally(() => {
        job.done = true;
      });
      const deadline = Date.now() + 20_000;
      while (!job.done && Date.now() < deadline) {
        if ((await waitingLinkLocks(DRIVE_N)) > 0) {
          waited = true;
          break;
        }
        await sleep(50);
      }
      await linker.query('commit');
      open = false;
      run = await running;
    } finally {
      if (open) await linker.query('rollback');
      await linker.end();
    }

    expect(run.error).toBeUndefined();
    const last = await lastLinked(world, DRIVE_N, 'audit_change');
    expect(last.seq).not.toBeNull();
    expect(run.entries?.find((e) => e.database === DRIVE_N && e.table === 'audit_change')).toEqual(
      entry(DRIVE_N, 'audit_change', 'anchored', Number(last.seq)),
    );
    const anchors = anchorsOf(await anchorObjects(root, bucket));
    expect(anchorOf(anchors, DRIVE_N, 'audit_change')).toMatchObject({
      seq: last.seq,
      hash: last.hash,
    });
    await expectTrueAnchors(world, anchors);
    expect(linesAt(run.lines, 'error')).toEqual([]);
    expect(waited).toBe(true);
    const firstAt = await withAdmin(world, DRIVE_N, async (admin) => {
      const result = await admin.query<{ ms: number }>(
        'select extract(epoch from min(linked_at))::float8 * 1000 as ms from audit_change',
      );
      return result.rows[0]?.ms ?? Number.NaN;
    });
    expect(Date.parse(at) - firstAt).toBeGreaterThan(EMPTY_ANCHOR_SKEW_MS);

    const check = await runCheck(world, later(store, shift), plusMinutes(at, 1));

    expect(check.error).toBeUndefined();
    expect(check.entries?.map((e) => [e.database, e.table, e.status, e.reason])).toEqual(
      [CENTRAL, DRIVE_A, DRIVE_B, DRIVE_N].flatMap((database) =>
        ANCHOR_TABLES.map((table) => [database, table, 'ok', null]),
      ),
    );
  }, 60_000);

  it('TC-R1-41-58 a lock wait longer than the lock timeout gives a failed table, and the other anchors are put', async () => {
    const { bucket, store } = await fresh();
    await world.stateA('drive_n');
    await world.guardOff(DRIVE_N, (admin) => admin.query('truncate audit_change'));
    const release = await holdLinkLocks(DRIVE_N, [2]);
    let run: AnchorRun;
    try {
      run = await runAnchor(world, store, T10, world.appUrl, { emptyReadLockTimeoutMs: 200 });
    } finally {
      await release();
    }

    expect(run.error).toBeUndefined();
    expect(run.entries?.map((e) => [e.database, e.table, e.status])).toEqual([
      ...[CENTRAL, DRIVE_A, DRIVE_B, DRIVE_N]
        .flatMap((database) => ANCHOR_TABLES.map((table) => [database, table, 'anchored']))
        .slice(0, 7),
      [DRIVE_N, 'audit_change', 'failed'],
    ]);
    expect(run.entries?.at(-1)).toEqual(entry(DRIVE_N, 'audit_change', 'failed', null));
    const errors = linesAt(run.lines, 'error') as Record<string, unknown>[];
    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0] ?? {}).sort()).toEqual([
      'database',
      'errorCode',
      'errorName',
      'event',
      'table',
    ]);
    expect(errors[0]).toMatchObject({
      event: 'audit_table_failed',
      database: DRIVE_N,
      table: 'audit_change',
      errorCode: '55P03',
    });
    expect(linesAt(run.lines, 'info')).toEqual([
      {
        event: 'audit_anchor_run',
        anchored: 7,
        skipped: 0,
        unavailable: 0,
        failed: 1,
        failedTables: [`${DRIVE_N}/audit_change`],
      },
    ]);
    const objects = await anchorObjects(root, bucket);
    expect(objects).toHaveLength(1);
    const anchors = anchorsOf(objects);
    expect(anchors).toHaveLength(7);
    expect(anchorOf(anchors, DRIVE_N, 'audit_change')).toBeUndefined();
    await expectTrueAnchors(world, anchors);

    // (b) A lock timeout outside the allowed values (an integer from 1 to 600000).
    for (const value of [0, 600_001, 1.5]) {
      const bad = await runAnchor(world, store, T11, world.appUrl, {
        emptyReadLockTimeoutMs: value,
      });
      expect(bad.error, String(value)).toBeInstanceOf(AuditJobError);
      expect(bad.error, String(value)).toMatchObject({ code: 'anchor_lock_timeout_invalid' });
      expect(bad.lines).toEqual([]);
    }
    expect(await anchorObjects(root, bucket)).toHaveLength(1);
  });

  it('TC-R1-41-59 a table with linked rows takes no advisory lock: a held link lock does not stop the run', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    const linked = await lastLinkedAll();
    const releases: (() => Promise<void>)[] = [];
    const loop = { sampling: true };
    let waiting = 0;
    let samples = 0;
    const sampler = (async () => {
      while (loop.sampling) {
        waiting = Math.max(waiting, await waitingLinkLocks());
        samples += 1;
        await sleep(20);
      }
    })();
    let run: AnchorRun;
    try {
      for (const database of DATABASES) releases.push(await holdLinkLocks(database, [1, 2]));
      run = await runAnchor(world, store, T10, world.appUrl, { emptyReadLockTimeoutMs: 1000 });
    } finally {
      loop.sampling = false;
      await sampler;
      for (const release of releases) await release();
    }

    expect(run.error).toBeUndefined();
    expect(run.entries).toEqual(
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) =>
          entry(database, table, 'anchored', Number(linked.get(`${database}/${table}`)?.seq)),
        ),
      ),
    );
    expect(linesAt(run.lines, 'error')).toEqual([]);
    const anchors = anchorsOf(await anchorObjects(root, bucket));
    expect(anchors).toHaveLength(6);
    await expectTrueAnchors(world, anchors);
    expect(samples).toBeGreaterThan(0);
    expect(waiting).toBe(0);
  });
});
