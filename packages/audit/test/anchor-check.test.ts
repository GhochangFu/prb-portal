// The chain check against the hourly anchors (design 14.4, R1-41): with a store, the check reads
// all anchor objects (the oldest version of each key under audit-anchor/) before the chain walk,
// and after the walk compares each anchored seq with the linked row of that seq. A row that is
// missing, or that has another hash, makes the entry broken with the reason anchor_mismatch. Thus
// the check finds a full recalculation of a chain by a superuser. Each test uses a new bucket with
// Object Lock: a locked object cannot be removed.
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createDriveDatabase } from '@prb/db';
import { createServer } from 'node:net';
import {
  CTX1,
  MIGRATOR,
  driveDb,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { type Kysely, sql, type Transaction } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ANCHOR_PREFIX,
  anchorKey,
  checkAuditChain,
  createS3AuditStore,
  isAnchorKey,
  isSummaryKey,
  runAuditChainCheck,
  runAuditDailyCopy,
  runAuditLink,
  withAudit,
  type AuditChainCheckEntry,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B, emptyAuditTables } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  T10,
  T11,
  lastLinked,
  linesAt,
  listVersions,
  plusMinutes,
  recalculate,
  recalculateFrom,
  recorder,
  runAnchor,
  runCheck,
  seedRange,
  setDriveState,
  stateK,
  stateK1,
  type AnchorRun,
  type CheckRun,
} from './support/anchor-world.js';

const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const DRIVE_N = driveDb('drive_n');
const T1130 = '2026-12-07T11:30:00+05:30';
const T1200 = '2026-12-07T12:00:00+05:30';
const T1230 = '2026-12-07T12:30:00+05:30';
const KEY12 = anchorKey(new Date('2026-12-07T12:05:00+05:30'), 'cd'.repeat(16));
const ANCHORED_AT_12 = new Date('2026-12-07T12:05:00+05:30').toISOString();
const LOCKED_UNTIL = new Date('2036-12-04T18:30:00Z');
const MAX_BYTES = 1_048_576;
const RETENTION_DAYS = 3650;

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- the store

async function newBucket(): Promise<string> {
  buckets += 1;
  const bucket = `prb-anchor-check-${String(buckets)}`;
  await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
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

// A new bucket and its store (worker keys), then state K with the runs R10 and R11.
async function fresh(): Promise<{
  bucket: string;
  store: AuditStore;
  r10: AnchorRun;
  r11: AnchorRun;
}> {
  const bucket = await newBucket();
  const store = storeFor(bucket);
  const { r10, r11 } = await stateK(world, store);
  expect(r10.error).toBeUndefined();
  expect(r11.error).toBeUndefined();
  return { bucket, store, r10, r11 };
}

// Puts an object with the root keys, with Object Lock COMPLIANCE.
async function putLocked(bucket: string, key: string, bytes: Uint8Array): Promise<void> {
  await root.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ObjectLockMode: 'COMPLIANCE',
      ObjectLockRetainUntilDate: LOCKED_UNTIL,
      ChecksumAlgorithm: 'SHA256',
    }),
  );
}

// The JSON text of the anchor of a table: the seq is put in as text, so a bad value is possible.
function anchorText(database: string, table: AuditTable, seq: string, hash: string): string {
  return `{"database":"${database}","table":"${table}","seq":${seq},"hash":${hash}}`;
}

// The text of an anchor object with the true anchors of the 6 tables (the last linked rows). The
// anchors of CHANGE (drive_a / audit_change) are the texts of `change` when it is given.
async function objectWith(
  change?: readonly string[],
  anchoredAt = ANCHORED_AT_12,
): Promise<string> {
  const anchors: string[] = [];
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      if (database === DRIVE_A && table === 'audit_change' && change !== undefined) {
        anchors.push(...change);
        continue;
      }
      const linked = await lastLinked(world, database, table);
      anchors.push(
        anchorText(
          database,
          table,
          linked.seq ?? 'null',
          linked.hash === null ? 'null' : `"${linked.hash}"`,
        ),
      );
    }
  }
  return `{"anchoredAt":"${anchoredAt}","anchors":[${anchors.join(',')}]}`;
}

// --- the entries

function ok(database: string, table: AuditTable, rows: number): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'ok',
    checkedRows: rows,
    lastSeq: rows === 0 ? null : rows,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
  };
}

function broken(
  database: string,
  table: AuditTable,
  fields: Partial<AuditChainCheckEntry>,
): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'broken',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...fields,
  };
}

function isChange(database: string, table: AuditTable): boolean {
  return database === DRIVE_A && table === 'audit_change';
}

// The entries of the 6 tables: ok with 5 linked rows (CHANGE: `change` rows), with the given
// entries in place of the default.
function expected(
  change: number,
  ...changed: readonly AuditChainCheckEntry[]
): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) => {
      const found = changed.find((entry) => entry.database === database && entry.table === table);
      if (found !== undefined) return found;
      return ok(database, table, isChange(database, table) ? change : 5);
    }),
  );
}

// An anchor_mismatch entry of a table whose chain walk is ok with `rows` rows.
function mismatch(
  database: string,
  table: AuditTable,
  seq: number | null,
  rows: number,
): AuditChainCheckEntry {
  return broken(database, table, {
    checkedRows: rows,
    lastSeq: rows === 0 ? null : rows,
    firstBrokenSeq: seq,
    reason: 'anchor_mismatch',
  });
}

// An anchor_missing entry of a table whose chain walk is ok with `rows` rows (owner answer Q-a).
function missing(database: string, table: AuditTable, rows: number): AuditChainCheckEntry {
  return broken(database, table, {
    checkedRows: rows,
    lastSeq: rows === 0 ? null : rows,
    reason: 'anchor_missing',
  });
}

// The anchor_orphan entry of a database (owner answer Q4).
function orphan(database: string, table: AuditTable): AuditChainCheckEntry {
  return broken(database, table, { reason: 'anchor_orphan' });
}

// The entries of the 6 tables, each anchor_missing (CHANGE with `change` rows), with the given
// entries in place of the default.
function allMissing(
  change: number,
  ...changed: readonly AuditChainCheckEntry[]
): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) => {
      const found = changed.find((entry) => entry.database === database && entry.table === table);
      if (found !== undefined) return found;
      return missing(database, table, isChange(database, table) ? change : 5);
    }),
  );
}

function entryOf(run: CheckRun, database: string, table: AuditTable): AuditChainCheckEntry {
  const found = run.entries?.find((entry) => entry.database === database && entry.table === table);
  expect(found).toBeDefined();
  return found as AuditChainCheckEntry;
}

function expectEntries(run: CheckRun, entries: readonly AuditChainCheckEntry[]): void {
  expect(run.error).toBeUndefined();
  expect(run.entries).toEqual(entries);
}

// --- the databases

interface CheckRow {
  database_name: string;
  table_name: string;
  status: string;
  reason: string | null;
  first_broken_seq: string | null;
  checked_rows: string;
  last_seq: string | null;
}

async function checkRows(): Promise<CheckRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<CheckRow>(
      'select database_name, table_name, status, reason, first_broken_seq::text as first_broken_seq, checked_rows::text as checked_rows, last_seq::text as last_seq from audit_chain_check order by id',
    );
    return result.rows;
  });
}

async function emptyCheckRows(): Promise<void> {
  await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_chain_check'));
}

// As prb_migrator with `set role prb_owner` on drive_a (the steps of TC-R1-03-111 (b)).
async function asOwner(fn: (client: pg.Client) => Promise<void>): Promise<void> {
  await withLogin(world, MIGRATOR, DRIVE_A, async (client) => {
    await client.query('set role prb_owner');
    await fn(client);
  });
}

function insertApp(applicationNo: string) {
  return async (trx: Transaction<unknown>): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${'Rahim Sk'})`.execute(
      trx,
    );
  };
}

const NOOP_LOGGER = { info: () => undefined, error: () => undefined };

// An unlinked audit_change row of drive_a whose recorded_at is `age` before the database time.
async function insertUnlinked(age: string): Promise<void> {
  await world.guardOff(DRIVE_A, (admin) =>
    admin.query(
      "insert into audit_change (id, recorded_at, db_user, txid, table_name, operation, new_row) values (nextval('audit_change_id_seq'), now() - $1::interval, 'prb_app', 1, 'application', 'INSERT', '{}'::jsonb)",
      [age],
    ),
  );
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

// The anchor text of CHANGE with its true last linked row.
async function trueChange(): Promise<string> {
  const linked = await lastLinked(world, DRIVE_A, 'audit_change');
  return anchorText(DRIVE_A, 'audit_change', linked.seq ?? 'null', `"${linked.hash ?? ''}"`);
}

// A store of the worker keys whose listing of the anchors moves the clock `later` ms ahead, when
// the listing starts: the chain walks then happen after the clock moved (TC-R1-41-53).
function slowAnchorList(real: AuditStore, clock: { ms: number }, later: number): AuditStore {
  return {
    assertWriteOnce: () => real.assertWriteOnce(),
    put: (key, body, retainUntil) => real.put(key, body, retainUntil),
    getOldest: (key) => real.getOldest(key),
    getVersion: (key, versionId) => real.getVersion(key, versionId),
    list: (prefix) => real.list(prefix),
    listOldest: (prefix) => {
      if (prefix === ANCHOR_PREFIX) clock.ms += later;
      return real.listOldest(prefix);
    },
  };
}

// With the worker keys: 1 anchor object at the key of the IST time `at`, with anchoredAt `at` and
// an empty anchor (seq null, hash null) of each of the 6 tables (TC-R1-41-55).
async function putEmpty(bucket: string, at: string, n: number): Promise<void> {
  const anchors = DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) => anchorText(database, table, 'null', 'null')),
  );
  const anchoredAt = new Date(at);
  await worker.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: anchorKey(anchoredAt, n.toString(16).padStart(32, '0')),
      Body: `{"anchoredAt":"${anchoredAt.toISOString()}","anchors":[${anchors.join(',')}]}`,
    }),
  );
}

describe('the chain check with the anchors', () => {
  it('TC-R1-41-24 the check with true anchors is ok for each table', async () => {
    const { store } = await fresh();

    const run = await runCheck(world, store, T1130);

    expectEntries(run, expected(40));
    expect(entryOf(run, DRIVE_A, 'audit_change')).toMatchObject({ checkedRows: 40, lastSeq: 40 });
    for (const database of DATABASES) {
      for (const table of ANCHOR_TABLES) {
        const result = await checkAuditChain({
          url: world.appUrl,
          database,
          table,
          store,
          now: () => new Date(T1130),
        });
        expect(result.status, `${database}/${table}`).toBe('ok');
      }
    }
    const rows = await checkRows();
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.status)).toEqual(Array(6).fill('ok'));
  });

  const PARTS_25: readonly (readonly [
    string,
    (store: AuditStore) => Promise<void>,
    AuditChainCheckEntry,
  ])[] = [
    [
      '(a) from 12',
      () => recalculateFrom(world, DRIVE_A, 'audit_change', 12),
      mismatch(DRIVE_A, 'audit_change', 20, 40),
    ],
    [
      '(b) from 20',
      () => recalculateFrom(world, DRIVE_A, 'audit_change', 20),
      mismatch(DRIVE_A, 'audit_change', 20, 40),
    ],
    [
      '(c) from 21',
      () => recalculateFrom(world, DRIVE_A, 'audit_change', 21),
      mismatch(DRIVE_A, 'audit_change', 40, 40),
    ],
    [
      '(d) from 1',
      () => recalculateFrom(world, DRIVE_A, 'audit_change', 1),
      mismatch(DRIVE_A, 'audit_change', 20, 40),
    ],
    [
      '(e) from 12 as prb_owner',
      async () => {
        await asOwner(async (client) => {
          await client.query('alter table audit_change disable trigger audit_guard_row');
          await client.query('alter table audit_change disable trigger audit_guard_stmt');
          await client.query('grant update on audit_change to prb_owner');
          await recalculate(client, 'audit_change', 12);
          await client.query('alter table audit_change enable trigger audit_guard_row');
          await client.query('alter table audit_change enable trigger audit_guard_stmt');
        });
      },
      mismatch(DRIVE_A, 'audit_change', 20, 40),
    ],
    [
      '(f) audit_event of prb_central from 3',
      () => recalculateFrom(world, CENTRAL, 'audit_event', 3),
      mismatch(CENTRAL, 'audit_event', 5, 5),
    ],
  ];

  it.each(PARTS_25)(
    'TC-R1-41-25 %s a recalculated chain is broken with anchor_mismatch at the lowest anchored seq',
    async (part, change, entry) => {
      const { store } = await fresh();

      await change(store);
      const walk = await checkAuditChain({
        url: world.appUrl,
        database: entry.database,
        table: entry.table,
      });
      const run = await runCheck(world, store, T1130);

      expect(walk).toMatchObject({ status: 'ok', checkedRows: entry.checkedRows });
      expectEntries(run, expected(40, entry));
      if (part !== '(a) from 12' && part !== '(e) from 12 as prb_owner') return;
      // The error line has the names, the seq and the reason only: no hash and no row value.
      expect(linesAt(run.lines, 'error')).toEqual([
        {
          event: 'audit_chain_broken',
          database: DRIVE_A,
          table: 'audit_change',
          seq: 20,
          reason: 'anchor_mismatch',
        },
      ]);
      const rows = await checkRows();
      expect(rows).toContainEqual({
        database_name: DRIVE_A,
        table_name: 'audit_change',
        status: 'broken',
        reason: 'anchor_mismatch',
        first_broken_seq: '20',
        checked_rows: '40',
        last_seq: '40',
      });
      // The audit gate: the insert of the broken row is an audited change of prb_central.
      const audited = await withAdmin(world, CENTRAL, async (admin) => {
        const result = await admin.query<{ actor_id: string; actor_role: string }>(
          "select actor_id, actor_role from audit_change where table_name = 'audit_chain_check' and operation = 'INSERT' and new_row->>'reason' = 'anchor_mismatch' and new_row->>'database_name' = $1 and new_row->>'table_name' = 'audit_change'",
          [DRIVE_A],
        );
        return result.rows;
      });
      expect(audited).toEqual([{ actor_id: 'audit-chain-check', actor_role: 'system' }]);
    },
  );

  it.each([
    ['(a) from 41', 41, expected(45)],
    ['(b) from 40', 40, expected(45, mismatch(DRIVE_A, 'audit_change', 40, 45))],
  ] as const)(
    'TC-R1-41-26 %s only a change at or before the last anchor is found',
    async (_, from, entries) => {
      const { store } = await fresh();
      await seedRange(world, DRIVE_A, 'audit_change', 41, 45, (seq) =>
        plusMinutes('2026-12-07T11:10:00+05:30', seq - 41),
      );
      await recalculateFrom(world, DRIVE_A, 'audit_change', from);

      const run = await runCheck(world, store, T1130);

      expectEntries(run, entries);
    },
  );

  const PARTS_27: readonly (readonly [
    string,
    (store: AuditStore) => Promise<void>,
    AuditChainCheckEntry,
  ])[] = [
    [
      '(a) the rows 31 to 40 deleted',
      async () => {
        await emptyCheckRows();
        await world.guardOff(DRIVE_A, async (admin) => {
          const result = await admin.query('delete from audit_change where seq between 31 and 40');
          expect(result.rowCount).toBe(10);
        });
      },
      mismatch(DRIVE_A, 'audit_change', 40, 30),
    ],
    [
      '(b) the table truncated',
      async () => {
        await emptyCheckRows();
        await world.guardOff(DRIVE_A, (admin) => admin.query('truncate audit_change'));
      },
      mismatch(DRIVE_A, 'audit_change', 20, 0),
    ],
    [
      '(c) the table truncated and a new chain of 50 rows',
      async () => {
        await emptyCheckRows();
        await world.guardOff(DRIVE_A, (admin) => admin.query('truncate audit_change'));
        await seedRange(
          world,
          DRIVE_A,
          'audit_change',
          1,
          50,
          (seq) => plusMinutes('2026-12-07T09:00:00+05:30', seq),
          'other',
        );
      },
      mismatch(DRIVE_A, 'audit_change', 20, 50),
    ],
    [
      '(d) the row 40 deleted',
      async () => {
        await emptyCheckRows();
        await world.guardOff(DRIVE_A, async (admin) => {
          const result = await admin.query('delete from audit_change where seq = 40');
          expect(result.rowCount).toBe(1);
        });
      },
      mismatch(DRIVE_A, 'audit_change', 40, 39),
    ],
    [
      '(e) a check before the delete of the rows 31 to 40',
      async (store) => {
        const before = await runCheck(world, store, '2026-12-07T11:20:00+05:30');
        expectEntries(before, expected(40));
        await world.guardOff(DRIVE_A, async (admin) => {
          const result = await admin.query('delete from audit_change where seq between 31 and 40');
          expect(result.rowCount).toBe(10);
        });
      },
      broken(DRIVE_A, 'audit_change', {
        checkedRows: 30,
        lastSeq: 30,
        firstBrokenSeq: 31,
        reason: 'missing_row',
      }),
    ],
  ];

  it.each(PARTS_27)(
    'TC-R1-41-27 %s a missing row at an anchored seq is anchor_mismatch at that seq',
    async (part, change, entry) => {
      const { store } = await fresh();
      await change(store);

      const run = await runCheck(world, store, T1130);

      expectEntries(run, expected(entry.checkedRows, entry));
      if (part.startsWith('(e)')) return;
      const errors = linesAt(run.lines, 'error');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ event: 'audit_chain_broken', reason: 'anchor_mismatch' });
    },
  );

  it.each([
    [
      '(a) a changed row without new hashes is hash_mismatch',
      async () => {
        await world.guardOff(DRIVE_A, async (admin) => {
          const result = await admin.query(
            'update audit_change set new_row = \'{"payment_state":"failed"}\'::jsonb where seq = 20',
          );
          expect(result.rowCount).toBe(1);
        });
      },
      broken(DRIVE_A, 'audit_change', {
        checkedRows: 19,
        lastSeq: 19,
        firstBrokenSeq: 20,
        reason: 'hash_mismatch',
      }),
    ],
    [
      '(b) a recalculated chain with a disabled audit trigger is trigger_missing',
      async () => {
        await recalculateFrom(world, DRIVE_A, 'audit_change', 12);
        await asOwner(async (client) => {
          await client.query('alter table application disable trigger audit_row');
        });
      },
      broken(DRIVE_A, 'audit_change', {
        reason: 'trigger_missing',
        triggerTable: 'application',
      }),
    ],
  ] as const)(
    'TC-R1-41-28 %s a problem of the trigger check or of the chain walk comes first',
    async (_, change, entry) => {
      const { store } = await fresh();
      await change();

      const run = await runCheck(world, store, T1130);

      expect(run.error).toBeUndefined();
      expect(entryOf(run, DRIVE_A, 'audit_change')).toEqual(entry);
    },
  );

  // As state K, a day earlier: the anchor of 2026-12-06, the daily copy of that day, then the
  // rows 21 to 30 of 2026-12-07 and their anchor.
  async function state29(store: AuditStore): Promise<void> {
    await world.stateA();
    await emptyAuditTables(world);
    const day6 = '2026-12-06T09:00:00+05:30';
    for (const database of DATABASES) {
      for (const table of ANCHOR_TABLES) {
        if (isChange(database, table)) {
          await seedRange(world, database, table, 1, 20, (seq) => plusMinutes(day6, seq));
        } else {
          const reason = database === DRIVE_B ? 'seed-b' : 'seed';
          await seedRange(world, database, table, 1, 5, () => day6, reason);
        }
      }
    }
    expect((await runAnchor(world, store, '2026-12-06T10:05:00+05:30')).error).toBeUndefined();
    await runAuditDailyCopy({
      centralDatabaseUrl: world.appUrl,
      logger: NOOP_LOGGER,
      now: () => new Date('2026-12-07T01:00:00+05:30'),
      store,
      retentionDays: RETENTION_DAYS,
    });
    await seedRange(world, DRIVE_A, 'audit_change', 21, 30, (seq) =>
      plusMinutes('2026-12-07T09:00:00+05:30', seq),
    );
    expect((await runAnchor(world, store, T10)).error).toBeUndefined();
  }

  it.each([
    ['(a) from 5', 5, 'copy_mismatch', 5],
    ['(b) from 25', 25, 'anchor_mismatch', 30],
  ] as const)(
    'TC-R1-41-29 %s the problem with the lowest seq of the copies and the anchors is the result',
    async (_, from, reason, seq) => {
      const store = storeFor(await newBucket());
      await state29(store);
      await recalculateFrom(world, DRIVE_A, 'audit_change', from);

      const run = await runCheck(world, store, '2026-12-07T10:30:00+05:30');

      expectEntries(
        run,
        expected(
          30,
          broken(DRIVE_A, 'audit_change', {
            checkedRows: 30,
            lastSeq: 30,
            firstBrokenSeq: seq,
            reason,
          }),
        ),
      );
    },
  );

  it('TC-R1-41-30 a new version, a delete marker or a new anchor does not hide an old anchor', async () => {
    const { bucket, store } = await fresh();
    const keys = (await listVersions(root, bucket, ANCHOR_PREFIX)).versions.map(
      (version) => version.Key ?? '',
    );
    expect(keys).toHaveLength(2);
    await recalculateFrom(world, DRIVE_A, 'audit_change', 12);
    const changed = await objectWith();
    const expectFound = async (): Promise<void> => {
      const run = await runCheck(world, store, T1230);
      expect(run.error).toBeUndefined();
      expect(entryOf(run, DRIVE_A, 'audit_change')).toEqual(
        mismatch(DRIVE_A, 'audit_change', 20, 40),
      );
    };
    // The new versions get a later LastModified (S3 keeps whole seconds).
    await sleep(1100);

    // (1) A new version of each key, with anchors that are true for the changed chain.
    for (const key of keys) {
      await worker.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: changed }));
    }
    await expectFound();

    // (2) A delete marker on each key.
    for (const key of keys) {
      await worker.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    }
    await expectFound();

    // (3) A new anchor object of hour 12 with anchors that are true for the changed chain.
    await worker.send(new PutObjectCommand({ Bucket: bucket, Key: KEY12, Body: changed }));
    await expectFound();
  });

  // The parts of TC-R1-41-31: the object at KEY12, the seq of CHANGE, and whether the whole
  // object cannot be read (each entry broken).
  const PARTS_31: readonly (readonly [
    string,
    (h40: string) => Promise<Uint8Array>,
    number | null,
    boolean,
  ])[] = [
    ['(a) the bytes {', () => Promise.resolve(Buffer.from('{')), null, true],
    ['(b) not UTF-8', () => Promise.resolve(Buffer.from([0xff, 0xfe])), null, true],
    ['(c) []', () => Promise.resolve(Buffer.from('[]')), null, true],
    [
      '(d) seq "40"',
      async (h40) =>
        Buffer.from(await objectWith([anchorText(DRIVE_A, 'audit_change', '"40"', `"${h40}"`)])),
      null,
      false,
    ],
    [
      '(e) seq 40.0',
      async (h40) =>
        Buffer.from(await objectWith([anchorText(DRIVE_A, 'audit_change', '40.0', `"${h40}"`)])),
      null,
      false,
    ],
    [
      '(f) seq 0',
      async (h40) =>
        Buffer.from(await objectWith([anchorText(DRIVE_A, 'audit_change', '0', `"${h40}"`)])),
      null,
      false,
    ],
    [
      '(g) seq -1',
      async (h40) =>
        Buffer.from(await objectWith([anchorText(DRIVE_A, 'audit_change', '-1', `"${h40}"`)])),
      null,
      false,
    ],
    [
      '(h) seq 9223372036854775808',
      async (h40) =>
        Buffer.from(
          await objectWith([
            anchorText(DRIVE_A, 'audit_change', '9223372036854775808', `"${h40}"`),
          ]),
        ),
      null,
      false,
    ],
    [
      '(i) a hash of 63 characters',
      async (h40) =>
        Buffer.from(
          await objectWith([anchorText(DRIVE_A, 'audit_change', '40', `"${h40.slice(0, 63)}"`)]),
        ),
      40,
      false,
    ],
    [
      '(j) the hash in uppercase',
      async (h40) =>
        Buffer.from(
          await objectWith([anchorText(DRIVE_A, 'audit_change', '40', `"${h40.toUpperCase()}"`)]),
        ),
      40,
      false,
    ],
    [
      '(k) 1 more field',
      async (h40) =>
        Buffer.from(
          await objectWith([
            `{"database":"${DRIVE_A}","table":"audit_change","seq":40,"hash":"${h40}","note":"x"}`,
          ]),
        ),
      40,
      false,
    ],
    [
      '(l) no field hash',
      async () =>
        Buffer.from(
          await objectWith([`{"database":"${DRIVE_A}","table":"audit_change","seq":40}`]),
        ),
      40,
      false,
    ],
    [
      '(m) seq null and a hash',
      async () =>
        Buffer.from(
          await objectWith([anchorText(DRIVE_A, 'audit_change', 'null', `"${'0'.repeat(64)}"`)]),
        ),
      null,
      false,
    ],
    [
      '(o) 2 anchors of seq 40',
      async (h40) => {
        const anchor = anchorText(DRIVE_A, 'audit_change', '40', `"${h40}"`);
        return Buffer.from(await objectWith([anchor, anchor]));
      },
      40,
      false,
    ],
    [
      '(p) seq 41',
      async () =>
        Buffer.from(
          await objectWith([anchorText(DRIVE_A, 'audit_change', '41', `"${'a'.repeat(64)}"`)]),
        ),
      41,
      false,
    ],
    ['(q) 0 bytes', () => Promise.resolve(Buffer.alloc(0)), null, true],
  ];

  function expected31(seq: number | null, all: boolean): AuditChainCheckEntry[] {
    const change = mismatch(DRIVE_A, 'audit_change', seq, 40);
    if (!all) return expected(40, change);
    return expected(
      40,
      change,
      ...DATABASES.flatMap((database) =>
        ANCHOR_TABLES.filter((table) => !isChange(database, table)).map((table) =>
          mismatch(database, table, null, 5),
        ),
      ),
    );
  }

  it.each(PARTS_31)(
    'TC-R1-41-31 %s an anchor that cannot be read is anchor_mismatch',
    async (_, bytesOf, seq, all) => {
      const { bucket, store } = await fresh();
      const h40 = (await lastLinked(world, DRIVE_A, 'audit_change')).hash ?? '';
      expect(h40).toMatch(/^[0-9a-f]{64}$/);
      await putLocked(bucket, KEY12, await bytesOf(h40));

      const run = await runCheck(world, store, T1230);

      expectEntries(run, expected31(seq, all));
    },
  );

  it.each([
    [`${ANCHOR_PREFIX}2026/12/07/1x/0500000-${'ab'.repeat(16)}.json`],
    [`${ANCHOR_PREFIX}2026/12/07/12/0500000-${'ab'.repeat(16)}.json.bak`],
    [`${ANCHOR_PREFIX}2026/12/07/12.json`],
  ])(
    'TC-R1-41-31 (n) %s a true object at a key that is not an anchor key is anchor_mismatch',
    async (key) => {
      expect(isAnchorKey(key)).toBe(false);
      const { bucket, store } = await fresh();
      await putLocked(bucket, key, Buffer.from(await objectWith()));

      const run = await runCheck(world, store, T1230);

      expectEntries(run, expected31(null, true));
    },
  );

  it('TC-R1-41-32 an object of exactly MAX_ANCHOR_BYTES is read, and 1 byte more is not', async () => {
    const padded = async (size: number): Promise<Buffer> => {
      const text = await objectWith();
      return Buffer.from(text + ' '.repeat(size - Buffer.byteLength(text)), 'utf8');
    };
    const first = await fresh();
    const exact = await padded(MAX_BYTES);
    expect(exact.length).toBe(MAX_BYTES);
    await putLocked(first.bucket, KEY12, exact);

    expectEntries(await runCheck(world, first.store, T1230), expected(40));

    const second = await fresh();
    const over = await padded(MAX_BYTES + 1);
    expect(over.length).toBe(MAX_BYTES + 1);
    await putLocked(second.bucket, KEY12, over);

    const run = await runCheck(world, second.store, T1230);

    expectEntries(
      run,
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) =>
          mismatch(database, table, null, isChange(database, table) ? 40 : 5),
        ),
      ),
    );
  });

  // State K with the run of 09:05 in place of the run of 10:05: the rows 21 to 40 of CHANGE
  // (10:11 to 10:30 IST), no anchor run at 10:05, then the run of 11:05.
  async function state33(): Promise<AuditStore> {
    const store = storeFor(await newBucket());
    await stateK1(world);
    expect((await runAnchor(world, store, '2026-12-07T09:05:00+05:30')).error).toBeUndefined();
    await seedRange(world, DRIVE_A, 'audit_change', 21, 40, (seq) =>
      plusMinutes('2026-12-07T09:50:00+05:30', seq),
    );
    expect((await runAnchor(world, store, T11)).error).toBeUndefined();
    return store;
  }

  it('TC-R1-41-33 one hour without an anchor is not a gap, and the anchors before it are still compared (owner answer Q-a)', async () => {
    const first = await state33();

    expectEntries(await runCheck(world, first, T1130), expected(40));

    const second = await state33();
    await recalculateFrom(world, DRIVE_A, 'audit_change', 12);

    const after = await runCheck(world, second, T1130);

    expectEntries(after, expected(40, mismatch(DRIVE_A, 'audit_change', 20, 40)));
  });

  it('TC-R1-41-34 an anchor run during the check gives no false anchor_mismatch', async () => {
    const store = storeFor(await newBucket());
    await world.stateA();
    const start = Number((await lastLinked(world, DRIVE_A, 'audit_change')).seq ?? '0');
    await seedRange(world, DRIVE_A, 'audit_change', start + 1, 20_000, () =>
      plusMinutes('2026-12-07T09:00:00+05:30', 0),
    );
    const n = Number((await lastLinked(world, DRIVE_A, 'audit_change')).seq ?? '0');
    expect(n).toBe(20_000);
    expect((await runAnchor(world, store, T10)).error).toBeUndefined();
    const pools: Kysely<unknown>[] = Array.from({ length: 5 }, () => world.appDb(DRIVE_A, 2));

    // 12:00: the anchor of 10:05 is less than 2 hours old, also when the check reads the anchors
    // before the run of 11:05 puts its object (owner answer Q-a).
    const checking = runCheck(world, store, T1200);
    const inserts = pools.map(async (db, p) => {
      for (let i = 0; i < 40; i += 1) {
        await withAudit(db, CTX1, insertApp(`Q${String(p)}-${String(i).padStart(3, '0')}`));
      }
    });
    const links = (async () => {
      for (let i = 0; i < 2; i += 1) {
        await runAuditLink({ centralDatabaseUrl: world.appUrl, logger: NOOP_LOGGER });
      }
    })();
    const anchoring = (async () => {
      const runs = [
        await runAnchor(world, store, T11),
        await runAnchor(world, store, '2026-12-07T12:05:00+05:30'),
      ];
      return runs.map((run) => run.error);
    })();
    const [first, settled, anchorErrors] = await Promise.all([
      checking,
      Promise.allSettled([...inserts, links]),
      anchoring,
    ]);

    expect(settled.map((result) => result.status)).toEqual(Array(6).fill('fulfilled'));
    expect(anchorErrors).toEqual([undefined, undefined]);
    expect(first.error).toBeUndefined();
    expect(first.entries?.every((entry) => entry.status === 'ok')).toBe(true);

    await world.link();
    const second = await runCheck(world, store, T1200);

    expect(second.error).toBeUndefined();
    expect(second.entries?.every((entry) => entry.status === 'ok')).toBe(true);
    // R1-04: each of the 200 inserts of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(entryOf(second, DRIVE_A, 'audit_change').lastSeq).toBe(n + 400);
  }, 300_000);

  it.each([
    ['(list)', 'listOldest'],
    ['(read)', 'getVersion'],
  ] as const)(
    'TC-R1-41-35 %s a storage error of the anchors fails the run, and the next run is ok',
    async (_, operation) => {
      const { store: real } = await fresh();
      const failure = Object.assign(new Error('reset'), { code: 'ECONNRESET' });
      let failed = false;
      const store: AuditStore = {
        ...real,
        listOldest: async (prefix) => {
          if (operation === 'listOldest' && !failed && prefix.startsWith(ANCHOR_PREFIX)) {
            failed = true;
            throw failure;
          }
          return real.listOldest(prefix);
        },
        getVersion: async (key, versionId) => {
          if (operation === 'getVersion' && !failed && key.startsWith(ANCHOR_PREFIX)) {
            failed = true;
            throw failure;
          }
          return real.getVersion(key, versionId);
        },
      };
      const before = await checkRows();

      const run = await runCheck(world, store, T1130);

      expect(failed).toBe(true);
      expect(run.error).toBe(failure);
      expect(run.entries).toBeUndefined();
      expect(await checkRows()).toEqual(before);

      const next = await runCheck(world, store, T1130);

      expectEntries(next, expected(40));
    },
  );

  it('TC-R1-41-37 the daily copy and the anchors do not read the objects of each other', async () => {
    const bucket = await newBucket();
    const store = storeFor(bucket);
    await world.stateA();
    await emptyAuditTables(world);
    const onDay = (last: number) => (seq: number) =>
      seq <= last ? '2026-12-06T10:00:00+05:30' : '2026-12-07T10:00:00+05:30';
    await seedRange(world, DRIVE_A, 'audit_event', 1, 5, onDay(3));
    await seedRange(world, DRIVE_A, 'audit_change', 1, 8, onDay(5));
    const copy = (at: string) =>
      runAuditDailyCopy({
        centralDatabaseUrl: world.appUrl,
        logger: NOOP_LOGGER,
        now: () => new Date(at),
        store,
        retentionDays: RETENTION_DAYS,
      });
    await copy('2026-12-07T01:00:00+05:30');
    for (const at of ['2026-12-06T10:05:00+05:30', T10, '2026-12-07T23:05:00+05:30']) {
      expect((await runAnchor(world, store, at)).error).toBeUndefined();
    }

    const copied = await copy('2026-12-08T01:00:00+05:30');

    for (const table of ANCHOR_TABLES) {
      const entries = copied.entries
        .filter((entry) => entry.database === DRIVE_A && entry.table === table)
        .map((entry) => [entry.day, entry.status]);
      expect(entries).toEqual([
        ['2026-12-06', 'already_copied'],
        ['2026-12-07', 'copied'],
      ]);
    }

    // 01:00: the last anchor (23:05) is less than 2 hours old (owner answer Q-a).
    const run = await runCheck(world, store, '2026-12-08T01:00:00+05:30');

    expect(run.error).toBeUndefined();
    expect(run.entries?.filter((entry) => entry.status === 'broken')).toEqual([]);
    const keys = [
      ...new Set((await listVersions(root, bucket)).versions.map((version) => version.Key ?? '')),
    ];
    // R1-43: the run at T10 also put the daily summary of 2026-12-06 (audit-anchor-day/).
    for (const key of keys) {
      expect(
        key.startsWith('audit/') || key.startsWith(ANCHOR_PREFIX) || isSummaryKey(key),
        key,
      ).toBe(true);
    }
    const summaryKeys = keys.filter((key) => isSummaryKey(key));
    expect(summaryKeys).toHaveLength(1);
    expect(summaryKeys[0]?.startsWith('audit-anchor-day/2026/12/06/')).toBe(true);
    for (const key of summaryKeys) expect(isAnchorKey(key), key).toBe(false);
    const anchorKeys = keys.filter((key) => key.startsWith(ANCHOR_PREFIX));
    expect(anchorKeys).toHaveLength(3);
    for (const key of anchorKeys) expect(isAnchorKey(key), key).toBe(true);
    for (const key of keys.filter((k) => k.startsWith('audit/'))) {
      expect(isAnchorKey(key), key).toBe(false);
    }
  });
  // Owner review of #35, answer Q-a: a gap is reported. The limit is 2 hours.
  it('TC-R1-41-43 a newest anchor 2 h 1 min old is anchor_missing, and 1 h 59 min old is ok', async () => {
    const { store } = await fresh();

    expectEntries(await runCheck(world, store, '2026-12-07T13:04:00+05:30'), expected(40));

    const run = await runCheck(world, store, '2026-12-07T13:06:00+05:30');

    expectEntries(run, allMissing(40));
    expect(linesAt(run.lines, 'error')).toEqual(
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) => ({
          event: 'audit_chain_broken',
          database,
          table,
          seq: null,
          reason: 'anchor_missing',
        })),
      ),
    );
    const rows = (await checkRows()).slice(-6);
    expect(rows.map((row) => [row.status, row.reason, row.first_broken_seq])).toEqual(
      Array(6).fill(['broken', 'anchor_missing', null]),
    );
  });

  it('TC-R1-41-44 a table with linked rows and no anchor is anchor_missing after 2 h; a table with no linked row is ok', async () => {
    const store = storeFor(await newBucket());
    await stateK1(world);
    await world.guardOff(DRIVE_B, (admin) => admin.query('truncate audit_event'));
    const empty = ok(DRIVE_B, 'audit_event', 0);

    expectEntries(await runCheck(world, store, '2026-12-07T10:59:00+05:30'), expected(20, empty));

    const run = await runCheck(world, store, '2026-12-07T11:02:00+05:30');

    expectEntries(run, allMissing(20, empty));
  });

  it('TC-R1-41-45 the 2 hours of a drive that becomes ready later start at its first linked row or its first anchor (owner answer Q-c)', async () => {
    const { store } = await fresh();
    await createDriveDatabase({ code: 'drive_n' }, { url: world.migratorUrl });
    await world.guardOff(DRIVE_N, (admin) =>
      admin.query('truncate audit_event, audit_change, audit_copy'),
    );
    for (const table of ANCHOR_TABLES) {
      await seedRange(world, DRIVE_N, table, 1, 3, () => '2026-12-07T13:05:00+05:30');
    }

    // The first linked row of drive_n is 1 hour old; the newest anchor of the others is 3 hours old.
    const first = await runCheck(world, store, '2026-12-07T14:05:00+05:30');

    expectEntries(first, [
      ...allMissing(40),
      ok(DRIVE_N, 'audit_event', 3),
      ok(DRIVE_N, 'audit_change', 3),
    ]);

    const second = await runCheck(world, store, '2026-12-07T15:06:00+05:30');

    expect(second.entries?.filter((entry) => entry.database === DRIVE_N)).toEqual([
      missing(DRIVE_N, 'audit_event', 3),
      missing(DRIVE_N, 'audit_change', 3),
    ]);

    expect((await runAnchor(world, store, '2026-12-07T14:06:00+05:30')).error).toBeUndefined();
    const third = await runCheck(world, store, '2026-12-07T15:06:00+05:30');

    expectEntries(third, [
      ...expected(40),
      ok(DRIVE_N, 'audit_event', 3),
      ok(DRIVE_N, 'audit_change', 3),
    ]);
  });

  it('TC-R1-41-46 an anchoredAt in the future does not hide a gap: the time of an anchor is at most its LastModified', async () => {
    const bucket = await newBucket();
    const store = storeFor(bucket);
    await world.stateA();
    await emptyAuditTables(world);
    // All times of this test follow the real clock: the store sets LastModified.
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    for (const database of DATABASES) {
      for (const table of ANCHOR_TABLES) {
        const reason = database === DRIVE_B ? 'seed-b' : 'seed';
        await seedRange(world, database, table, 1, 5, () => hourAgo, reason);
      }
    }
    const forgedAt = new Date(Date.now() + 86_400_000);
    await worker.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: anchorKey(forgedAt, 'ef'.repeat(16)),
        Body: await objectWith(undefined, forgedAt.toISOString()),
      }),
    );
    const [version] = (await listVersions(root, bucket, ANCHOR_PREFIX)).versions;
    const putAt = version?.LastModified?.getTime() ?? Number.NaN;
    expect(Number.isFinite(putAt)).toBe(true);
    const after = (hours: number): string => new Date(putAt + hours * 3_600_000).toISOString();

    expectEntries(await runCheck(world, store, after(1)), expected(5));

    const run = await runCheck(world, store, after(3));

    expectEntries(run, allMissing(5));
  });

  it.each([
    [
      '(a) a recalculated chain is anchor_mismatch',
      () => recalculateFrom(world, DRIVE_A, 'audit_change', 12),
      mismatch(DRIVE_A, 'audit_change', 20, 40),
    ],
    [
      '(b) an unlinked row that is too old is anchor_missing',
      () => insertUnlinked('2 hours'),
      missing(DRIVE_A, 'audit_change', 40),
    ],
  ] as const)(
    'TC-R1-41-47 %s: a problem with a seq comes first, and anchor_missing comes before step 4',
    async (_, change, entry) => {
      const { store } = await fresh();
      await change();

      const run = await runCheck(world, store, '2026-12-07T13:06:00+05:30');

      expectEntries(run, allMissing(40, entry));
    },
  );

  // Owner review of #35, answer Q4: the anchors of a database that is not ready or not in the
  // drive list are reported 1 time for each database.
  it('TC-R1-41-48 the anchors of a drive that is not ready any more give 1 anchor_orphan entry', async () => {
    const { store } = await fresh();
    await setDriveState(world, 'drive_b', 'failed');
    const before = (await checkRows()).length;

    const run = await runCheck(world, store, T1130);

    expectEntries(run, [
      ok(CENTRAL, 'audit_event', 5),
      ok(CENTRAL, 'audit_change', 5),
      ok(DRIVE_A, 'audit_event', 5),
      ok(DRIVE_A, 'audit_change', 40),
      orphan(DRIVE_B, 'audit_event'),
    ]);
    expect(linesAt(run.lines, 'error')).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_B,
        table: 'audit_event',
        seq: null,
        reason: 'anchor_orphan',
      },
    ]);
    expect(JSON.stringify(run.lines)).not.toContain('postgres://');
    const rows = (await checkRows()).slice(before);
    expect(rows).toHaveLength(5);
    expect(rows.at(-1)).toEqual({
      database_name: DRIVE_B,
      table_name: 'audit_event',
      status: 'broken',
      reason: 'anchor_orphan',
      first_broken_seq: null,
      checked_rows: '0',
      last_seq: null,
    });
  });

  it('TC-R1-41-49 the anchors of a database that is not in the drive list give 1 anchor_orphan entry', async () => {
    const { bucket, store } = await fresh();
    const ghost = 'prb_drive_drive_ghost';
    await worker.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: anchorKey(new Date('2026-12-07T11:10:00+05:30'), 'ef'.repeat(16)),
        Body: await objectWith([
          await trueChange(),
          anchorText(ghost, 'audit_change', '7', `"${'a'.repeat(64)}"`),
        ]),
      }),
    );

    const run = await runCheck(world, store, T1130);

    expectEntries(run, [...expected(40), orphan(ghost, 'audit_change')]);
    expect(linesAt(run.lines, 'error')).toEqual([
      {
        event: 'audit_chain_broken',
        database: ghost,
        table: 'audit_change',
        seq: null,
        reason: 'anchor_orphan',
      },
    ]);
  });

  it('TC-R1-41-50 the anchors of a ready drive that does not answer are not anchor_orphan', async () => {
    const { bucket, store } = await fresh();
    const port = await closedPort();
    await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_x', '127.0.0.1', $1, 'prb_drive_drive_x', 'ready')",
        [port],
      );
    });
    const driveX = driveDb('drive_x');
    await worker.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: anchorKey(new Date('2026-12-07T11:10:00+05:30'), 'ef'.repeat(16)),
        Body: await objectWith([
          await trueChange(),
          anchorText(driveX, 'audit_event', '3', `"${'a'.repeat(64)}"`),
          anchorText(driveX, 'audit_change', '3', `"${'b'.repeat(64)}"`),
        ]),
      }),
    );

    const run = await runCheck(world, store, T1130);

    expectEntries(run, [
      ...expected(40),
      { ...broken(driveX, 'audit_event', {}), status: 'unavailable' },
      { ...broken(driveX, 'audit_change', {}), status: 'unavailable' },
    ]);
    expect(linesAt(run.lines, 'error')).toEqual([
      { event: 'audit_database_unavailable', database: driveX, drive: 'drive_x' },
    ]);
  });

  // Item gate of the owner review (round 2), important 1: the 2-hour rule measures against the
  // time when the anchors were read, not the time after the chain walk of each table.
  it.each([
    ['(a) the newest anchor is 1 h 30 min old at the read', '2026-12-07T12:35:00+05:30', false],
    ['(b) the newest anchor is 2 h 1 min old at the read', '2026-12-07T13:06:00+05:30', true],
  ] as const)(
    'TC-R1-41-53 %s: the time of anchor_missing is the time before the anchors are listed',
    async (_, at, gap) => {
      const { store: real } = await fresh();
      const later = 65 * 60_000;
      const clock = { ms: Date.parse(at) };
      const log = recorder();

      const result = await runAuditChainCheck({
        centralDatabaseUrl: world.appUrl,
        logger: log.logger,
        unlinkedMaxAgeMinutes: 60,
        store: slowAnchorList(real, clock, later),
        now: () => new Date(clock.ms),
      });

      expect(clock.ms).toBe(Date.parse(at) + later);
      expect(result.entries).toEqual(gap ? allMissing(40) : expected(40));
      if (gap) return;
      const one = { ms: Date.parse(at) };
      const checked = await checkAuditChain({
        url: world.appUrl,
        database: DRIVE_A,
        table: 'audit_change',
        store: slowAnchorList(real, one, later),
        now: () => new Date(one.ms),
      });
      expect(one.ms).toBe(Date.parse(at) + later);
      expect(checked).toMatchObject({ status: 'ok', reason: null, checkedRows: 40 });
    },
  );

  // Item gate of the owner review (round 2), important 2: an empty anchor (seq null) after the
  // first link is a mismatch, and empty anchors do not count for the 2-hour rule.
  it('TC-R1-41-54 an empty anchor of a table with linked rows is anchor_mismatch at its first linked seq', async () => {
    const { bucket, store } = await fresh();
    const at = new Date('2026-12-07T10:05:00+05:30');
    await worker.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: anchorKey(at, 'ef'.repeat(16)),
        Body: await objectWith(
          [anchorText(DRIVE_A, 'audit_change', 'null', 'null')],
          at.toISOString(),
        ),
      }),
    );

    const run = await runCheck(world, store, T1130);

    expectEntries(run, expected(40, mismatch(DRIVE_A, 'audit_change', 1, 40)));
    expect(linesAt(run.lines, 'error')).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 1,
        reason: 'anchor_mismatch',
      },
    ]);
  });

  it.each([
    [
      '(a) only empty anchors after the first link are anchor_mismatch',
      async (bucket: string) => {
        await putEmpty(bucket, '2026-12-07T10:05:00+05:30', 1);
        await putEmpty(bucket, '2026-12-07T11:05:00+05:30', 2);
        await putEmpty(bucket, '2026-12-07T12:05:00+05:30', 3);
      },
      '2026-12-07T12:30:00+05:30',
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) =>
          mismatch(database, table, 1, isChange(database, table) ? 20 : 5),
        ),
      ),
    ],
    [
      '(b) an empty anchor within 5 min of the first link does not stop anchor_missing',
      (bucket: string) => putEmpty(bucket, '2026-12-07T09:04:00+05:30', 1),
      '2026-12-07T11:03:00+05:30',
      allMissing(20),
    ],
    [
      '(c) an honest empty anchor before the first link is ok',
      async (bucket: string, store: AuditStore) => {
        await putEmpty(bucket, '2026-12-07T08:05:00+05:30', 1);
        expect((await runAnchor(world, store, T10)).error).toBeUndefined();
      },
      '2026-12-07T11:00:00+05:30',
      expected(20),
    ],
  ] as const)('TC-R1-41-55 %s', async (_, given, at, entries) => {
    const bucket = await newBucket();
    const store = storeFor(bucket);
    await stateK1(world);
    await given(bucket, store);

    const run = await runCheck(world, store, at);

    expectEntries(run, entries);
  });
});
