// runAuditChainCheck with the write-once copies (design 14.3 with 14.4): with a store, the check
// also compares each linked row with the copies in S3. It reads each manifest of the table (the
// oldest version, never audit_copy), takes the highest lastSeq of the manifests as an expected last
// seq, and compares each line of each data object with the linked row of its seq. Each test starts
// from state A, then empties the audit tables, audit_copy and audit_chain_check (guard off), and
// uses a new bucket: a locked object cannot be removed.
import { createHash } from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  GetObjectRetentionCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
  S3Client,
  type ObjectVersion,
} from '@aws-sdk/client-s3';
import {
  CTX1,
  MIGRATOR,
  rejection,
  seedLinkedRows,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { sql } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuditJobError,
  MAX_COPY_OBJECT_BYTES,
  auditLine,
  createS3AuditStore,
  parseAuditLine,
  runAuditAnchor,
  runAuditChainCheck,
  runAuditDailyCopy,
  withAudit,
  type AuditChainCheckEntry,
  type AuditLogger,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import {
  CENTRAL,
  DRIVE_A,
  DRIVE_B,
  emptyAuditTables,
  hashLine,
  seedValues,
} from './support/audit-reset.js';

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const D = '2026-12-06';
const D_BEFORE = '2026-12-05';
const CLOCK = '2026-12-07T01:00:00+05:30';
const ON_D = '2026-12-06T10:00:00+05:30';
const RETAIN_UNTIL = new Date('2036-12-03T18:30:00Z');
const RETENTION_DAYS = 3650;
const OTHER_HASH = 'f'.repeat(64);

type Row = Record<string, unknown>;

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

// --- runs and log lines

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
  entries: AuditChainCheckEntry[];
  lines: LogLine[];
}

// The chain check run with the store, at a fixed time (default CLOCK, after the copy of D): the
// results do not depend on the real date. Before the check, the hourly anchor job (R1-41) puts
// true anchors of the tables at the same time, as the worker does each hour: without an anchor of
// the last 2 hours, a table with linked rows is anchor_missing (owner answer Q-a of R1-41). The
// anchors are true for the rows as they are, so they change no result of the copies.
async function run(store: AuditStore, at = CLOCK): Promise<Run> {
  await runAuditAnchor({
    centralDatabaseUrl: world.appUrl,
    logger: recorder().logger,
    store,
    retentionDays: RETENTION_DAYS,
    now: () => new Date(at),
  });
  const log = recorder();
  const result = await runAuditChainCheck({
    centralDatabaseUrl: world.appUrl,
    logger: log.logger,
    unlinkedMaxAgeMinutes: 60,
    store,
    now: () => new Date(at),
  });
  return { entries: result.entries, lines: log.lines };
}

// The daily copy of the days up to D (as TC-R1-03-67).
async function copyDays(store: AuditStore): Promise<void> {
  await runAuditDailyCopy({
    centralDatabaseUrl: world.appUrl,
    logger: recorder().logger,
    now: () => new Date(CLOCK),
    store,
    retentionDays: RETENTION_DAYS,
  });
}

function errors(lines: readonly LogLine[]): object[] {
  return lines.filter((line) => line.level === 'error').map((line) => line.fields);
}

function ok(database: string, table: AuditTable, rows = 0): AuditChainCheckEntry {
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

// The entries of prb_central, drive_a and drive_b: ok with the given number of linked rows of
// drive_a (0 for the other tables), with the given entries in place of the default.
function expected(
  rows: { event?: number; change?: number },
  ...changed: readonly AuditChainCheckEntry[]
): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    TABLES.map((table) => {
      const found = changed.find((entry) => entry.database === database && entry.table === table);
      if (found !== undefined) return found;
      if (database !== DRIVE_A) return ok(database, table);
      return ok(database, table, (table === 'audit_event' ? rows.event : rows.change) ?? 0);
    }),
  );
}

interface CheckRow {
  database_name: string;
  table_name: string;
}

async function checkRows(): Promise<CheckRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<CheckRow>(
      'select database_name, table_name from audit_chain_check order by id',
    );
    return result.rows;
  });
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

async function newBucket(): Promise<string> {
  buckets += 1;
  const bucket = `prb-audit-check-${String(buckets)}`;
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

async function versionsOf(bucket: string, key: string): Promise<ObjectVersion[]> {
  const listed = await root.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key }));
  return (listed.Versions ?? []).filter((version) => version.Key === key);
}

async function versionBytes(bucket: string, key: string, versionId?: string): Promise<Buffer> {
  const got = await root.send(
    new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId }),
  );
  return Buffer.from((await got.Body?.transformToByteArray()) ?? []);
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// --- the databases

// State A, the audit tables, audit_copy and audit_chain_check empty, and a new bucket with Object
// Lock and its store with the worker keys.
async function fresh(): Promise<{ bucket: string; store: AuditStore }> {
  await world.stateA();
  await emptyAuditTables(world);
  const bucket = await newBucket();
  return { bucket, store: storeFor(bucket) };
}

// Linked rows from seq 1 to seq n, all on day D.
async function seed(database: string, table: AuditTable, n: number): Promise<void> {
  await seedLinkedRows(
    world,
    database,
    table,
    Array.from({ length: n }, (_, i) => ({
      seq: i + 1,
      linkedAt: ON_D,
      values: seedValues(table, i + 1),
    })),
    hashLine,
  );
}

// The linked rows of the table as lines of a copy (auditLine), in seq order.
async function copyLines(database: string, table: AuditTable): Promise<string[]> {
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
    return result.rows.map((row) => auditLine(parseAuditLine(row.line)));
  });
}

// The line with another hash.
function withOtherHash(line: string | undefined): string {
  return auditLine({ ...parseAuditLine(line ?? '{}'), hash: OTHER_HASH });
}

// The line with another seq (a text: the seq can be more than a bigint can hold).
function withSeq(line: string, seq: string): string {
  const changed = line.replace(/"seq": [0-9]+,/, `"seq": ${seq},`);
  expect(changed).not.toBe(line);
  return changed;
}

function dataOf(lines: readonly string[]): Buffer {
  return Buffer.from(lines.map((line) => `${line}\n`).join(''), 'utf8');
}

// The manifest of these lines, as the daily copy writes it (sha256 of the data object).
function manifestOf(lines: readonly string[], data = dataOf(lines)): Buffer {
  const first = lines[0] === undefined ? undefined : (JSON.parse(lines[0]) as Row);
  const lastLine = lines.at(-1);
  const last = lastLine === undefined ? undefined : (JSON.parse(lastLine) as Row);
  return Buffer.from(
    JSON.stringify({
      firstSeq: first?.seq ?? null,
      lastSeq: last?.seq ?? null,
      rowCount: lines.length,
      lastHash: last?.hash ?? null,
      sha256: sha256(data),
    }),
    'utf8',
  );
}

// The manifest with other values of some fields.
function withFields(manifest: Buffer, fields: Row): Buffer {
  return Buffer.from(
    JSON.stringify({ ...(JSON.parse(manifest.toString('utf8')) as Row), ...fields }),
    'utf8',
  );
}

// The manifest with a field `note` that makes it exactly `size` bytes long.
function ofSize(manifest: Buffer, size: number): Buffer {
  const base = withFields(manifest, { note: '' }).length;
  const sized = withFields(manifest, { note: 'x'.repeat(size - base) });
  expect(sized.length).toBe(size);
  return sized;
}

// A store that calls the real store, with some calls changed.
function wrap(real: AuditStore, changes: Partial<AuditStore> = {}): AuditStore {
  return {
    assertWriteOnce: () => real.assertWriteOnce(),
    put: (key, body, retainUntil) => real.put(key, body, retainUntil),
    getOldest: (key) => real.getOldest(key),
    getVersion: (key, versionId) => real.getVersion(key, versionId),
    list: (prefix) => real.list(prefix),
    listOldest: (prefix) => real.listOldest(prefix),
    ...changes,
  };
}

// A store that records the keys whose bytes it reads.
function reading(real: AuditStore, read: string[], changes: Partial<AuditStore> = {}): AuditStore {
  return wrap(real, {
    getOldest: (key) => {
      read.push(key);
      return real.getOldest(key);
    },
    getVersion: (key, versionId) => {
      read.push(key);
      return real.getVersion(key, versionId);
    },
    ...changes,
  });
}

// A DeleteObject without VersionId with the root keys: a delete marker. The versions stay.
async function deleteMarker(bucket: string, key: string): Promise<void> {
  const ids = async (): Promise<unknown[]> =>
    (await versionsOf(bucket, key)).map((version) => version.VersionId);
  const before = await ids();
  expect(before.length).toBeGreaterThan(0);
  const result = await root.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  expect(result.DeleteMarker).toBe(true);
  expect(await ids()).toEqual(before);
}

// The copy of TC-R1-03-61: seq 1 to 20 of drive_a on D, copied, then row 10 changed and the hashes
// of 10 to 20 written again.
async function setup61(store: AuditStore): Promise<void> {
  await seed(DRIVE_A, 'audit_change', 20);
  await copyDays(store);
  await world.guardOff(DRIVE_A, async (admin) => {
    await changeNewRow(admin, 10);
    await rehash(admin, 10, 20);
  });
}

const BROKEN_61 = {
  checkedRows: 20,
  lastSeq: 20,
  firstBrokenSeq: 10,
  reason: 'copy_mismatch',
} as const;

interface CopyParts {
  data?: Buffer | null; // null: no data object
  manifest?: Buffer | null; // null: no manifest
}

// Puts the copy of these lines as the copy of the day; parts replaces the data object or the
// manifest.
async function putCopy(
  store: AuditStore,
  table: AuditTable,
  day: string,
  lines: readonly string[],
  parts: CopyParts = {},
): Promise<void> {
  const keys = keysOf(DRIVE_A, table, day);
  const data = parts.data === undefined ? dataOf(lines) : parts.data;
  const manifest = parts.manifest === undefined ? manifestOf(lines) : parts.manifest;
  if (data !== null) await store.put(keys.data, data, RETAIN_UNTIL);
  if (manifest !== null) await store.put(keys.manifest, manifest, RETAIN_UNTIL);
}

// One fixed statement on drive_a with the guard off; it changes exactly 1 row.
async function changeNewRow(client: pg.Client, seq: number): Promise<void> {
  const result = await client.query(
    "update audit_change set new_row = jsonb_set(new_row, '{payment_state}', '\"failed\"') where seq = $1",
    [seq],
  );
  expect(result.rowCount).toBe(1);
}

// Writes again hash of `from` and prev_hash and hash of each later seq up to `to` with auditHash:
// a whole chain again.
async function rehash(client: pg.Client, from: number, to: number): Promise<void> {
  await client.query("set timezone = 'UTC'");
  for (let seq = from; seq <= to; seq += 1) {
    if (seq > from) {
      await client.query(
        'update audit_change set prev_hash = (select p.hash from audit_change p where p.seq = $1) where seq = $2',
        [seq - 1, seq],
      );
    }
    const found = await client.query<{ line: string }>(
      'select pg_catalog.to_jsonb(t)::text as line from audit_change t where t.seq = $1',
      [seq],
    );
    await client.query('update audit_change set hash = $1 where seq = $2', [
      hashLine(found.rows[0]?.line ?? ''),
      seq,
    ]);
  }
}

// The definitions of the guard triggers of audit_change.
async function guardDefinitions(client: pg.Client): Promise<string[]> {
  const result = await client.query<{ def: string }>(
    "select pg_catalog.pg_get_triggerdef(oid) as def from pg_trigger where tgrelid = 'public.audit_change'::regclass and tgname in ('audit_guard_row', 'audit_guard_stmt') order by tgname",
  );
  return result.rows.map((row) => row.def);
}

// The statements of TC-R1-03-111, as prb_migrator with `set role prb_owner` on drive_a.
type OwnerChange = (client: pg.Client) => Promise<void>;

async function disableGuards(client: pg.Client): Promise<void> {
  await client.query('alter table audit_change disable trigger audit_guard_row');
  await client.query('alter table audit_change disable trigger audit_guard_stmt');
}

async function enableGuards(client: pg.Client): Promise<void> {
  await client.query('alter table audit_change enable trigger audit_guard_row');
  await client.query('alter table audit_change enable trigger audit_guard_stmt');
}

const changeA: OwnerChange = async (client) => {
  await disableGuards(client);
  await client.query('grant update on audit_change to prb_owner');
  await changeNewRow(client, 10);
};

const OWNER_CASES: readonly (readonly [
  string,
  OwnerChange,
  Partial<AuditChainCheckEntry>,
  object,
])[] = [
  [
    '(a) a changed new_row with the guard enabled again is a hash mismatch',
    async (client) => {
      await changeA(client);
      await enableGuards(client);
    },
    { checkedRows: 9, lastSeq: 9, firstBrokenSeq: 10, reason: 'hash_mismatch' },
    { seq: 10, reason: 'hash_mismatch' },
  ],
  [
    '(b) a changed new_row with all later hashes written again is a copy mismatch',
    async (client) => {
      await changeA(client);
      await rehash(client, 10, 20);
      await enableGuards(client);
    },
    { checkedRows: 20, lastSeq: 20, firstBrokenSeq: 10, reason: 'copy_mismatch' },
    { seq: 10, reason: 'copy_mismatch' },
  ],
  [
    '(c) a guard that stays disabled is a missing trigger of audit_change',
    changeA,
    { reason: 'trigger_missing', triggerTable: 'audit_change' },
    { seq: null, reason: 'trigger_missing', triggerTable: 'audit_change' },
  ],
  [
    '(d) a row deleted with the guards dropped and made again is a missing row',
    async (client) => {
      const before = await guardDefinitions(client);
      expect(before).toHaveLength(2);
      await client.query('drop trigger audit_guard_row on audit_change');
      await client.query('drop trigger audit_guard_stmt on audit_change');
      await client.query('grant delete on audit_change to prb_owner');
      const deleted = await client.query('delete from audit_change where seq = 20');
      expect(deleted.rowCount).toBe(1);
      await client.query(
        'create trigger audit_guard_row before update or delete on audit_change for each row execute function audit_guard_row()',
      );
      await client.query(
        'create trigger audit_guard_stmt before update or delete or truncate on audit_change for each statement execute function audit_guard_stmt()',
      );
      expect(await guardDefinitions(client)).toEqual(before);
    },
    { checkedRows: 19, lastSeq: 19, firstBrokenSeq: 20, reason: 'missing_row' },
    { seq: 20, reason: 'missing_row' },
  ],
];

// A valid copy of seq 1 to 10 on D_BEFORE and the copy of seq 11 to 20 on D with the given parts
// (made from the lines of 11 to 20).
type BadCopy = (lines: string[]) => CopyParts;

const BAD_DATA: readonly (readonly [string, BadCopy])[] = [
  ['no data object', () => ({ data: null })],
  [
    'a line that does not parse',
    (lines) => {
      const data = dataOf(lines.map((line, i) => (i === 4 ? '{"seq": 15,' : line)));
      return { data, manifest: manifestOf(lines, data) };
    },
  ],
  [
    'a data object whose SHA-256 is not the sha256 of the manifest',
    (lines) => ({ manifest: manifestOf(lines, Buffer.from('other', 'utf8')) }),
  ],
  [
    'a byte that is not UTF-8 in a value of a line',
    (lines) => {
      const data = dataOf(lines);
      const at = data.indexOf('Rahim Sk', data.indexOf('"seq": 15,'));
      expect(at).toBeGreaterThan(0);
      data[at] = 0xff;
      return { data, manifest: manifestOf(lines, data) };
    },
  ],
  [
    'a line with a seq after the lastSeq of the manifest',
    (lines) => {
      const data = dataOf(lines.map((line, i) => (i === 4 ? withSeq(line, '99') : line)));
      return { data, manifest: manifestOf(lines, data) };
    },
  ],
  [
    'a rowCount that is not lastSeq - firstSeq + 1 (9 lines without seq 15, rowCount 9)',
    (lines) => {
      const data = dataOf(lines.filter((_, i) => i !== 4));
      return { data, manifest: withFields(manifestOf(lines, data), { rowCount: 9 }) };
    },
  ],
  [
    'a rowCount that is not lastSeq - firstSeq + 1 (11 lines with seq 15 2 times, rowCount 11)',
    (lines) => {
      const data = dataOf(lines.flatMap((line, i) => (i === 4 ? [line, line] : [line])));
      return { data, manifest: withFields(manifestOf(lines, data), { rowCount: 11 }) };
    },
  ],
  [
    'a data object of 9 lines for a rowCount of 10',
    (lines) => {
      const data = dataOf(lines.filter((_, i) => i !== 4));
      return { data, manifest: manifestOf(lines, data) };
    },
  ],
  [
    'a data object of 11 lines for a rowCount of 10',
    (lines) => {
      const data = dataOf(lines.flatMap((line, i) => (i === 4 ? [line, line] : [line])));
      return { data, manifest: manifestOf(lines, data) };
    },
  ],
];

const BAD_MANIFEST: readonly (readonly [string, (lines: string[]) => Buffer, number | null])[] = [
  ['not JSON', () => Buffer.from('{"firstSeq": 11,', 'utf8'), null],
  ['a JSON array', () => Buffer.from('[11, 20]', 'utf8'), null],
  [
    'an object without sha256',
    (lines) => {
      const manifest = JSON.parse(manifestOf(lines).toString('utf8')) as Row;
      delete manifest.sha256;
      return Buffer.from(JSON.stringify(manifest), 'utf8');
    },
    11,
  ],
  [
    'an object with a lastSeq after the highest bigint',
    (lines) => {
      const manifest = manifestOf(lines).toString('utf8');
      const changed = manifest.replace('"lastSeq":20,', '"lastSeq":9223372036854775808,');
      expect(changed).not.toBe(manifest);
      return Buffer.from(changed, 'utf8');
    },
    11,
  ],
];

describe('runAuditChainCheck with the write-once copies', () => {
  // Finding C1 (d): a linked row linked before 00:00 IST of the day before the check day, with a
  // seq after the highest lastSeq of the manifests, has no copy in time.
  it('TC-R1-03-61 (coverage) linked rows 2 days old without a copy are a copy mismatch at the first of them', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);

    const { entries, lines } = await run(store, '2026-12-08T02:00:00+05:30');

    expect(entries).toEqual(
      expected(
        {},
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 5,
          lastSeq: 5,
          firstBrokenSeq: 1,
          reason: 'copy_mismatch',
        }),
      ),
    );
    expect(errors(lines)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 1,
        reason: 'copy_mismatch',
      },
    ]);
  });

  it('TC-R1-03-61 (coverage) linked rows of yesterday without a copy are ok', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);

    expect((await run(store, '2026-12-07T02:00:00+05:30')).entries).toEqual(
      expected({ change: 5 }),
    );
  });

  it('TC-R1-03-61 (coverage) only the rows after the highest lastSeq of the manifests count', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 3);
    await copyDays(store);
    await seedLinkedRows(
      world,
      DRIVE_A,
      'audit_change',
      [4, 5].map((seq) => ({
        seq,
        linkedAt: '2026-12-07T10:00:00+05:30',
        values: seedValues('audit_change', seq),
      })),
      hashLine,
    );

    // The rows of D are copied; the rows of 2026-12-07 are from yesterday.
    expect((await run(store, '2026-12-08T02:00:00+05:30')).entries).toEqual(
      expected({ change: 5 }),
    );
    // A day later, the rows of 2026-12-07 have no copy in time.
    expect((await run(store, '2026-12-09T02:00:00+05:30')).entries).toEqual(
      expected(
        {},
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 5,
          lastSeq: 5,
          firstBrokenSeq: 4,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-61 (coverage) a forged audit_copy row does not hide rows without a copy', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);
    // prb_app inserts a forged row of 2099-12-31: the daily copy of drive_a / audit_change fails.
    await withAudit(world.appDb(DRIVE_A), CTX1, async (trx) => {
      await sql`insert into audit_copy (table_name, day, row_count, object_key, object_sha256)
        values ('audit_change', '2099-12-31', 0, 'forged', ${'0'.repeat(64)})`.execute(trx);
    });
    expect(await rejection(copyDays(store))).toMatchObject({ code: 'tables_failed' });

    const { entries } = await run(store, '2026-12-08T02:00:00+05:30');

    expect(entries).toEqual(
      expected(
        {},
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 5,
          lastSeq: 5,
          firstBrokenSeq: 1,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-61 a changed row whose later hashes are written again differs from the copy', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    await copyDays(store);
    await world.guardOff(DRIVE_A, async (admin) => {
      await changeNewRow(admin, 10);
      await rehash(admin, 10, 20);
    });

    const { entries, lines } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 10,
          reason: 'copy_mismatch',
        }),
      ),
    );
    expect(errors(lines)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 10,
        reason: 'copy_mismatch',
      },
    ]);
  });

  it('TC-R1-03-68 no key can change a copy, and the check uses the oldest version', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_event', 3);
    await seed(DRIVE_A, 'audit_change', 5);
    await copyDays(store);
    const keys = keysOf(DRIVE_A, 'audit_change', D);
    // The other versions get a later LastModified (S3 keeps whole seconds).
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // Before the end of the lock, but not in the past: for a past date the store gives InvalidRequest.
    const shorter = new Date(Date.now() + 86_400_000);

    for (const key of [keys.data, keys.manifest]) {
      const [first] = await versionsOf(bucket, key);
      const firstId = first?.VersionId;
      expect(firstId).toBeTruthy();
      const bytes = await versionBytes(bucket, key, firstId);
      for (const [n, client] of [worker, root].entries()) {
        await expect(
          client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key, VersionId: firstId })),
        ).rejects.toMatchObject({ name: 'AccessDenied' });
        await expect(
          client.send(
            new PutObjectRetentionCommand({
              Bucket: bucket,
              Key: key,
              VersionId: firstId,
              Retention: { Mode: 'COMPLIANCE', RetainUntilDate: shorter },
            }),
          ),
        ).rejects.toMatchObject({ name: 'AccessDenied' });
        await client.send(
          new PutObjectCommand({ Bucket: bucket, Key: key, Body: `other ${String(n)}\n` }),
        );
        expect(await versionsOf(bucket, key)).toHaveLength(n + 2);
      }
      expect(await versionBytes(bucket, key, firstId)).toEqual(bytes);
      const retention = await root.send(
        new GetObjectRetentionCommand({ Bucket: bucket, Key: key, VersionId: firstId }),
      );
      expect(retention.Retention).toEqual({ Mode: 'COMPLIANCE', RetainUntilDate: RETAIN_UNTIL });
      // The newest version has the other bytes.
      expect((await versionBytes(bucket, key)).toString('utf8')).toBe('other 1\n');
    }

    const { entries, lines } = await run(store);

    expect(entries).toEqual(expected({ event: 3, change: 5 }));
    expect(errors(lines)).toEqual([]);
  });

  it.each(OWNER_CASES)('TC-R1-03-111 %s', async (_, change, fields, logFields) => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    await copyDays(store);
    expect((await run(store)).entries).toEqual(expected({ change: 20 }));
    await withLogin(world, MIGRATOR, DRIVE_A, async (client) => {
      await client.query('set role prb_owner');
      await change(client);
    });

    const { entries, lines } = await run(store);

    expect(entries).toEqual(expected({ change: 20 }, broken(DRIVE_A, 'audit_change', fields)));
    expect(errors(lines)).toEqual([
      { event: 'audit_chain_broken', database: DRIVE_A, table: 'audit_change', ...logFields },
    ]);
  });

  it('TC-R1-03-112 the manifest in S3 finds deleted last rows without audit_copy and audit_chain_check', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);
    await copyDays(store);
    expect((await run(store)).entries).toEqual(expected({ change: 5 }));
    await world.guardOff(DRIVE_A, async (admin) => {
      const rows = await admin.query('delete from audit_change where seq in (4, 5)');
      expect(rows.rowCount).toBe(2);
      const copies = await admin.query("delete from audit_copy where day = '2026-12-06'");
      expect(copies.rowCount).toBe(2);
    });
    await world.guardOff(CENTRAL, async (admin) => {
      const checks = await admin.query(
        "delete from audit_chain_check where database_name = 'prb_drive_drive_a'",
      );
      expect(checks.rowCount).toBe(2);
    });

    const { entries, lines } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 5 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 3,
          lastSeq: 3,
          firstBrokenSeq: 4,
          reason: 'missing_row',
        }),
      ),
    );
    expect(errors(lines)).toEqual([
      {
        event: 'audit_chain_broken',
        database: DRIVE_A,
        table: 'audit_change',
        seq: 4,
        reason: 'missing_row',
      },
    ]);
  });

  it.each(BAD_MANIFEST)(
    'TC-R1-03-61 (manifest) a manifest that is %s is a copy mismatch',
    async (_, manifest, firstBrokenSeq) => {
      const { store } = await fresh();
      await seed(DRIVE_A, 'audit_change', 20);
      const lines = await copyLines(DRIVE_A, 'audit_change');
      await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10));
      await putCopy(store, 'audit_change', D, lines.slice(10), {
        manifest: manifest(lines.slice(10)),
      });

      const { entries, lines: log } = await run(store);

      expect(entries).toEqual(
        expected(
          { change: 20 },
          broken(DRIVE_A, 'audit_change', {
            checkedRows: 20,
            lastSeq: 20,
            firstBrokenSeq,
            reason: 'copy_mismatch',
          }),
        ),
      );
      expect(errors(log)).toEqual([
        {
          event: 'audit_chain_broken',
          database: DRIVE_A,
          table: 'audit_change',
          seq: firstBrokenSeq,
          reason: 'copy_mismatch',
        },
      ]);
    },
  );

  it.each(BAD_DATA)(
    'TC-R1-03-61 (data) a manifest with rows and %s is a copy mismatch at its firstSeq',
    async (_, bad) => {
      const { store } = await fresh();
      await seed(DRIVE_A, 'audit_change', 20);
      const lines = await copyLines(DRIVE_A, 'audit_change');
      await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10));
      await putCopy(store, 'audit_change', D, lines.slice(10), bad(lines.slice(10)));

      const { entries } = await run(store);

      expect(entries).toEqual(
        expected(
          { change: 20 },
          broken(DRIVE_A, 'audit_change', {
            checkedRows: 20,
            lastSeq: 20,
            firstBrokenSeq: 11,
            reason: 'copy_mismatch',
          }),
        ),
      );
    },
  );

  it('TC-R1-03-61 (no manifest) a data object without a manifest is not compared', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    const lines = await copyLines(DRIVE_A, 'audit_change');
    // D_BEFORE: only a data object, whose lines have other hashes. D: a copy whose line 15 has
    // another hash.
    await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10).map(withOtherHash), {
      manifest: null,
    });
    await putCopy(
      store,
      'audit_change',
      D,
      lines.slice(10).map((line, i) => (i === 4 ? withOtherHash(line) : line)),
    );

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 15,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-61 (no manifest) a data object without a manifest is not read as a manifest', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    const lines = await copyLines(DRIVE_A, 'audit_change');
    await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10), { manifest: null });
    await putCopy(store, 'audit_change', D, lines.slice(10));

    const { entries, lines: log } = await run(store);

    expect(entries).toEqual(expected({ change: 20 }));
    expect(errors(log)).toEqual([]);
  });

  it('TC-R1-03-61 (lowest seq) of the copy problems, the lowest seq is the result', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    const lines = await copyLines(DRIVE_A, 'audit_change');
    // The first key (D_BEFORE) holds seq 11 to 20 with other bytes (a problem at 11); the second
    // key (D) holds seq 1 to 10 with another hash in line 7.
    await putCopy(store, 'audit_change', D_BEFORE, lines.slice(10), {
      manifest: manifestOf(lines.slice(10), Buffer.from('other', 'utf8')),
    });
    await putCopy(
      store,
      'audit_change',
      D,
      lines.slice(0, 10).map((line, i) => (i === 6 ? withOtherHash(line) : line)),
    );

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 7,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-61 (lowest seq) a manifest that cannot be read comes after a problem with a seq', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    const lines = await copyLines(DRIVE_A, 'audit_change');
    await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10), {
      manifest: Buffer.from('not JSON', 'utf8'),
    });
    await putCopy(
      store,
      'audit_change',
      D,
      lines.slice(10).map((line, i) => (i === 4 ? withOtherHash(line) : line)),
    );

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 15,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-112 (manifest lastSeq) a manifest whose lastSeq is after the last linked row is a missing row', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    const lines = await copyLines(DRIVE_A, 'audit_change');
    // D_BEFORE: a whole copy of seq 1 to 20. D: a manifest of seq 23 to 25 with no data object (a
    // copy_mismatch at 23); its lastSeq 25 is a missing row at 21, the lower seq.
    await putCopy(store, 'audit_change', D_BEFORE, lines);
    await putCopy(store, 'audit_change', D, lines.slice(10), {
      data: null,
      manifest: withFields(manifestOf(lines.slice(10)), { firstSeq: 23, lastSeq: 25, rowCount: 3 }),
    });

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 21,
          reason: 'missing_row',
        }),
      ),
    );
  });

  it('TC-R1-03-61 (order) a chain problem comes before a copy problem at a lower seq', async () => {
    const { store } = await fresh();
    await seed(DRIVE_A, 'audit_event', 5);
    await seed(DRIVE_A, 'audit_change', 20);
    // audit_event: a copy whose line 2 has another hash. audit_change: a copy whose line 3 has
    // another hash, and a changed row 15 (a chain problem).
    const events = await copyLines(DRIVE_A, 'audit_event');
    await putCopy(
      store,
      'audit_event',
      D,
      events.map((line, i) => (i === 1 ? withOtherHash(line) : line)),
    );
    const changes = await copyLines(DRIVE_A, 'audit_change');
    await putCopy(
      store,
      'audit_change',
      D,
      changes.map((line, i) => (i === 2 ? withOtherHash(line) : line)),
    );
    await world.guardOff(DRIVE_A, (admin) => changeNewRow(admin, 15));

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { event: 5, change: 20 },
        broken(DRIVE_A, 'audit_event', {
          checkedRows: 5,
          lastSeq: 5,
          firstBrokenSeq: 2,
          reason: 'copy_mismatch',
        }),
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 14,
          lastSeq: 14,
          firstBrokenSeq: 15,
          reason: 'hash_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-68 (store) a key with a delete marker is listed with its oldest version', async () => {
    const bucket = await newBucket();
    const store = storeFor(bucket);
    await store.put('k/a', Buffer.from('first', 'utf8'), RETAIN_UNTIL);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await store.put('k/a', Buffer.from('second!', 'utf8'), RETAIN_UNTIL);
    await store.put('k/b', Buffer.from('b', 'utf8'), RETAIN_UNTIL);
    await deleteMarker(bucket, 'k/a');
    // A delete marker of a key with no version.
    const marker = await root.send(new DeleteObjectCommand({ Bucket: bucket, Key: 'k/c' }));
    expect(marker.DeleteMarker).toBe(true);
    const firstId = (await versionsOf(bucket, 'k/a')).find((v) => v.Size === 5)?.VersionId;
    const bId = (await versionsOf(bucket, 'k/b'))[0]?.VersionId;
    expect(firstId).toBeTruthy();

    expect(await store.list('k/')).toEqual(['k/a', 'k/b', 'k/c']);
    const anyDate: unknown = expect.any(Date); // LastModified is the time of the store
    expect(await store.listOldest('k/')).toEqual([
      { key: 'k/a', oldest: { versionId: firstId, size: 5, lastModified: anyDate } },
      { key: 'k/b', oldest: { versionId: bId, size: 1, lastModified: anyDate } },
      { key: 'k/c', oldest: undefined },
    ]);
    expect(Buffer.from(await store.getVersion('k/a', firstId ?? '')).toString('utf8')).toBe(
      'first',
    );
    expect(Buffer.from((await store.getOldest('k/a')) ?? []).toString('utf8')).toBe('first');
    expect(await store.getOldest('k/c')).toBeUndefined();
  });

  it.each([
    ['the manifest', 'manifest'],
    ['the data object', 'data'],
  ] as const)(
    'TC-R1-03-61 (delete marker) a delete marker on %s of the day does not hide the copy',
    async (_, part) => {
      const { bucket, store } = await fresh();
      await setup61(store);
      await deleteMarker(bucket, keysOf(DRIVE_A, 'audit_change', D)[part]);

      const { entries, lines } = await run(store);

      expect(entries).toEqual(expected({ change: 20 }, broken(DRIVE_A, 'audit_change', BROKEN_61)));
      expect(errors(lines)).toEqual([
        {
          event: 'audit_chain_broken',
          database: DRIVE_A,
          table: 'audit_change',
          seq: 10,
          reason: 'copy_mismatch',
        },
      ]);
    },
  );

  it('TC-R1-03-61 (delete marker) a manifest key with only a delete marker is a copy mismatch', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 20);
    await copyDays(store);
    const key = keysOf(DRIVE_A, 'audit_change', '2026-12-04').manifest;
    const marker = await root.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    expect(marker.DeleteMarker).toBe(true);

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: null,
          reason: 'copy_mismatch',
        }),
      ),
    );
  });

  it('TC-R1-03-112 (delete marker) a delete marker on the last manifest does not hide its lastSeq', async () => {
    const { bucket, store } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);
    await copyDays(store);
    expect((await run(store)).entries).toEqual(expected({ change: 5 }));
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query('delete from audit_change where seq in (4, 5)');
      await admin.query("delete from audit_copy where day = '2026-12-06'");
    });
    await world.guardOff(CENTRAL, (admin) =>
      admin.query("delete from audit_chain_check where database_name = 'prb_drive_drive_a'"),
    );
    await deleteMarker(bucket, keysOf(DRIVE_A, 'audit_change', D).manifest);

    const { entries, lines } = await run(store);

    expect(entries).toEqual(
      expected(
        { change: 5 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 3,
          lastSeq: 3,
          firstBrokenSeq: 4,
          reason: 'missing_row',
        }),
      ),
    );
    expect(errors(lines)).toHaveLength(1);
  });

  it.each([
    ['a day without 2 digits', '2026/12/6.manifest.json'],
    ['a folder before the day', 'x/2026/12/06.manifest.json'],
    ['a name that is not a day', 'copy.manifest.json'],
  ])(
    'TC-R1-03-61 (key) a manifest key with %s is a copy mismatch without a seq',
    async (_, name) => {
      const { store } = await fresh();
      await seed(DRIVE_A, 'audit_change', 20);
      const lines = await copyLines(DRIVE_A, 'audit_change');
      await putCopy(store, 'audit_change', D_BEFORE, lines.slice(0, 10));
      // A whole copy of seq 11 to 20, at a key that is not the key of a day.
      const prefix = `audit/${DRIVE_A}/audit_change/`;
      const dataName = name.replace('.manifest.json', '.ndjson');
      await store.put(`${prefix}${dataName}`, dataOf(lines.slice(10)), RETAIN_UNTIL);
      await store.put(`${prefix}${name}`, manifestOf(lines.slice(10)), RETAIN_UNTIL);

      const { entries } = await run(store);

      expect(entries).toEqual(
        expected(
          { change: 20 },
          broken(DRIVE_A, 'audit_change', {
            checkedRows: 20,
            lastSeq: 20,
            firstBrokenSeq: null,
            reason: 'copy_mismatch',
          }),
        ),
      );
    },
  );

  it('TC-R1-03-61 (size) a manifest over 4096 bytes is a copy mismatch and is not read', async () => {
    const { bucket } = await fresh();
    const real = storeFor(bucket);
    await seed(DRIVE_A, 'audit_event', 10);
    await seed(DRIVE_A, 'audit_change', 10);
    const events = await copyLines(DRIVE_A, 'audit_event');
    const changes = await copyLines(DRIVE_A, 'audit_change');
    await putCopy(real, 'audit_event', D, events, { manifest: ofSize(manifestOf(events), 4096) });
    await putCopy(real, 'audit_change', D, changes, {
      manifest: ofSize(manifestOf(changes), 4097),
    });
    const read: string[] = [];

    const { entries } = await run(reading(real, read));

    expect(entries).toEqual(
      expected(
        { event: 10, change: 10 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 10,
          lastSeq: 10,
          firstBrokenSeq: null,
          reason: 'copy_mismatch',
        }),
      ),
    );
    expect(read).toContain(keysOf(DRIVE_A, 'audit_event', D).manifest);
    expect(read).not.toContain(keysOf(DRIVE_A, 'audit_change', D).manifest);
  });

  it('TC-R1-03-61 (size) a data object over MAX_COPY_OBJECT_BYTES is a copy mismatch at its firstSeq and is not read', async () => {
    const { bucket } = await fresh();
    const real = storeFor(bucket);
    await seed(DRIVE_A, 'audit_event', 10);
    await seed(DRIVE_A, 'audit_change', 20);
    const events = await copyLines(DRIVE_A, 'audit_event');
    const changes = await copyLines(DRIVE_A, 'audit_change');
    await putCopy(real, 'audit_event', D, events);
    await putCopy(real, 'audit_change', D_BEFORE, changes.slice(0, 10));
    await putCopy(real, 'audit_change', D, changes.slice(10));
    // The listing gives the size of the limit to the data object of audit_event, and 1 byte more
    // to the data object of D of audit_change. The real objects are small.
    const sizes = new Map([
      [keysOf(DRIVE_A, 'audit_event', D).data, MAX_COPY_OBJECT_BYTES],
      [keysOf(DRIVE_A, 'audit_change', D).data, MAX_COPY_OBJECT_BYTES + 1],
    ]);
    const read: string[] = [];
    const store = reading(real, read, {
      listOldest: async (prefix) =>
        (await real.listOldest(prefix)).map((entry) => {
          const size = sizes.get(entry.key);
          return size === undefined || entry.oldest === undefined
            ? entry
            : { key: entry.key, oldest: { ...entry.oldest, size } };
        }),
    });

    const { entries } = await run(store);

    expect(entries).toEqual(
      expected(
        { event: 10, change: 20 },
        broken(DRIVE_A, 'audit_change', {
          checkedRows: 20,
          lastSeq: 20,
          firstBrokenSeq: 11,
          reason: 'copy_mismatch',
        }),
      ),
    );
    expect(read).toContain(keysOf(DRIVE_A, 'audit_event', D).data);
    expect(read).not.toContain(keysOf(DRIVE_A, 'audit_change', D).data);
    expect(MAX_COPY_OBJECT_BYTES).toBe(512 * 1024 * 1024);
  });

  it('TC-R1-03-61 (stopped store) a store that stops during the check of a drive makes the run fail', async () => {
    const { bucket } = await fresh();
    await seed(DRIVE_A, 'audit_change', 5);
    const real = storeFor(bucket);
    await copyDays(real);
    let stopped = false;
    const stopAt = async (prefix: string): Promise<void> => {
      if (prefix.includes(DRIVE_A) && !stopped) {
        stopped = true;
        await s3.stopServer();
      }
    };
    const store = wrap(real, {
      list: async (prefix) => {
        await stopAt(prefix);
        return real.list(prefix);
      },
      listOldest: async (prefix) => {
        await stopAt(prefix);
        return real.listOldest(prefix);
      },
    });
    const log = recorder();
    let error: unknown;
    try {
      error = await rejection(
        runAuditChainCheck({
          centralDatabaseUrl: world.appUrl,
          logger: log.logger,
          unlinkedMaxAgeMinutes: 60,
          store,
        }),
      );
    } finally {
      await s3.startServer();
    }

    // A storage error is not a drive that does not answer: no unavailable entry, the run fails.
    expect(stopped).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AuditJobError);
    expect(log.lines).toEqual([]);
    expect(await checkRows()).toEqual([]);
  });
});
