// R1-43: the anchor job writes the daily summary (decision D10 of the item plan). A run at or
// after 01:00 IST of day D + 1 puts 1 write-once summary of day D (Object Lock COMPLIANCE, SSE-S3)
// when day D has anchor objects and no summary: for each database and audit table the point
// anchor with the highest seq of day D, and the number of anchor objects of day D. The summary
// writes no database row and no run row. Each test uses a new bucket.
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  JsonNumber,
  anchorBytes,
  anchorKey,
  anchorRetainUntil,
  createS3AuditStore,
  parseLossless,
  type AuditAnchor,
  type AuditStore,
  type AuditTable,
  type JsonValue,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  RETENTION_DAYS,
  anchorObjects,
  expectTrueAnchors,
  lastLinked,
  linesAt,
  listVersions,
  runAnchor,
  stateK,
  stateK1,
  summaryObjects,
  type AnchorObject,
  type AnchorRun,
  type AnchorView,
} from './support/anchor-world.js';

const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const AT_0105 = '2026-12-08T01:05:00+05:30';
const AT_0205 = '2026-12-08T02:05:00+05:30';
const AT_0005 = '2026-12-08T00:05:00+05:30';
const NEXT_0105 = '2026-12-09T01:05:00+05:30';
// The summary key of a day: audit-anchor-day/YYYY/MM/DD/<32 hex>.json (fixed regular expressions
// only, no RegExp built from a value).
const SUMMARY_KEY_SHAPE = /^audit-anchor-day\/[0-9]{4}\/[0-9]{2}\/[0-9]{2}\/[0-9a-f]{32}\.json$/;
function expectSummaryKey(key: string, day: string): void {
  expect(key).toMatch(SUMMARY_KEY_SHAPE);
  expect(key.startsWith(`audit-anchor-day/${day.replaceAll('-', '/')}/`)).toBe(true);
}
// The order of the points of a summary (D10): database, then table, in byte order.
const ORDER: [string, AuditTable][] = [
  [CENTRAL, 'audit_change'],
  [CENTRAL, 'audit_event'],
  [DRIVE_A, 'audit_change'],
  [DRIVE_A, 'audit_event'],
  [DRIVE_B, 'audit_change'],
  [DRIVE_B, 'audit_event'],
];

let world: AuditWorld;
let s3: StartedObjectStore;
let root: S3Client;
let buckets = 0;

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

async function fresh(): Promise<{ bucket: string; store: AuditStore }> {
  buckets += 1;
  const bucket = `prb-day-${String(buckets)}`;
  await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
  const store = createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey: s3.workerKeys.secretAccessKey,
  });
  return { bucket, store };
}

// A store that records the prefix of each listOldest call.
function counting(store: AuditStore): { store: AuditStore; listed: string[] } {
  const listed: string[] = [];
  return {
    listed,
    store: {
      ...store,
      assertWriteOnce: () => store.assertWriteOnce(),
      listOldest: (prefix) => {
        listed.push(prefix);
        return store.listOldest(prefix);
      },
    },
  };
}

// --- the summaries

interface SummaryView {
  key: string;
  day: string;
  objectCount: string; // the digits of the JSON number
  anchors: AnchorView[];
}

function fieldsOf(value: JsonValue | undefined): Record<string, JsonValue> {
  expect(typeof value === 'object' && value !== null && !Array.isArray(value)).toBe(true);
  expect(value).not.toBeInstanceOf(JsonNumber);
  return value as Record<string, JsonValue>;
}

// The fields of a summary object. Only day, anchors and objectCount; each point only database,
// table, seq and hash.
function viewOf(object: AnchorObject): SummaryView {
  const fields = fieldsOf(parseLossless(object.text));
  expect(Object.keys(fields).sort()).toEqual(['anchors', 'day', 'objectCount']);
  const { anchors, day, objectCount } = fields;
  expect(typeof day).toBe('string');
  expect(objectCount).toBeInstanceOf(JsonNumber);
  expect(Array.isArray(anchors)).toBe(true);
  return {
    key: object.key,
    day: typeof day === 'string' ? day : '',
    objectCount: objectCount instanceof JsonNumber ? objectCount.source : '',
    anchors: (anchors as JsonValue[]).map((element) => {
      const point = fieldsOf(element);
      expect(Object.keys(point).sort()).toEqual(['database', 'hash', 'seq', 'table']);
      const { database, table, seq, hash } = point;
      expect(seq).toBeInstanceOf(JsonNumber);
      expect(typeof hash).toBe('string');
      return {
        key: object.key,
        database: typeof database === 'string' ? database : '',
        table: typeof table === 'string' ? table : '',
        seq: seq instanceof JsonNumber ? seq.source : null,
        hash: typeof hash === 'string' ? hash : null,
      };
    }),
  };
}

// (database, table, seq) of each point of the summary.
function pointsOf(view: SummaryView): [string, string, string | null][] {
  return view.anchors.map((point) => [point.database, point.table, point.seq]);
}

// The points of state K: DA (drive_a / audit_change) seq 40, each other table seq 5.
function stateKPoints(): [string, string, string | null][] {
  return ORDER.map(([database, table]) => [
    database,
    table,
    database === DRIVE_A && table === 'audit_change' ? '40' : '5',
  ]);
}

async function versionsOf(bucket: string, prefix: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const version of (await listVersions(root, bucket, prefix)).versions) {
    const key = version.Key ?? '';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function expectAnchored(run: AnchorRun): void {
  expect(run.error).toBeUndefined();
  expect(run.entries).toHaveLength(6);
  expect(run.entries?.every((entry) => entry.status === 'anchored')).toBe(true);
}

// --- the rows of the databases

// The number of rows and an md5 of all rows of each table of schema public of the database.
async function tableCounts(database: string): Promise<{ name: string; n: string }[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ name: string; n: string }>(
      "select c.relname as name, (pg_catalog.xpath('/row/n/text()', pg_catalog.query_to_xml(pg_catalog.format('select count(*)::text || '':'' || pg_catalog.md5(coalesce(pg_catalog.string_agg(t::text, pg_catalog.chr(10) order by t::text), '''')) as n from public.%I t', c.relname), false, true, '')))[1]::text as n from pg_catalog.pg_class c join pg_catalog.pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname",
    );
    return result.rows;
  });
}

const RUN_TABLES = ['audit_anchor_run', 'audit_change', 'audit_event'];

// The number of rows of the 3 tables of prb_central that a run writes.
async function runTableRows(): Promise<number[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<{ a: number; e: number; c: number }>(
      'select (select count(*)::int from audit_anchor_run) as a, (select count(*)::int from audit_event) as e, (select count(*)::int from audit_change) as c',
    );
    const row = result.rows[0];
    return [row?.a ?? -1, row?.e ?? -1, row?.c ?? -1];
  });
}

// The state of TC-R1-43-04: state K, then the run at 01:05 of 2026-12-08.
async function state04(): Promise<{
  bucket: string;
  store: AuditStore;
  run: AnchorRun;
  summary: AnchorObject;
}> {
  const { bucket, store } = await fresh();
  await stateK(world, store);
  const run = await runAnchor(world, store, AT_0105);
  const summaries = await summaryObjects(root, bucket);
  expect(summaries).toHaveLength(1);
  return { bucket, store, run, summary: summaries[0] as AnchorObject };
}

describe('the daily summary of the anchor job', () => {
  it('TC-R1-43-04 a run after 01:00 IST puts 1 summary of the day before', async () => {
    const { bucket, store } = await fresh();
    await stateK(world, store);
    const drives = [await tableCounts(DRIVE_A), await tableCounts(DRIVE_B)];
    const central = (await tableCounts(CENTRAL)).filter((t) => !RUN_TABLES.includes(t.name));
    const rows = await runTableRows();

    const run = await runAnchor(world, store, AT_0105);

    expectAnchored(run);
    expect(linesAt(run.lines, 'error')).toEqual([]);
    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(1);
    const summary = summaries[0] as AnchorObject;
    expectSummaryKey(summary.key, '2026-12-07');
    expect(summary.mode).toBe('COMPLIANCE');
    expect(summary.retainUntil?.toISOString()).toBe('2036-12-05T18:30:00.000Z');
    expect(summary.retainUntil?.toISOString()).toBe(
      anchorRetainUntil(new Date(AT_0105), RETENTION_DAYS).toISOString(),
    );
    expect(summary.sse).toBe('AES256');
    const view = viewOf(summary);
    expect(view.day).toBe('2026-12-07');
    expect(view.objectCount).toBe('2');
    expect(pointsOf(view)).toEqual(stateKPoints());
    await expectTrueAnchors(world, view.anchors);
    const own = (await anchorObjects(root, bucket)).filter((object) =>
      object.key.startsWith('audit-anchor/2026/12/08/'),
    );
    expect(own).toHaveLength(1);
    expect(own[0]?.key.startsWith('audit-anchor/2026/12/08/01/')).toBe(true);

    expect([await tableCounts(DRIVE_A), await tableCounts(DRIVE_B)]).toEqual(drives);
    expect((await tableCounts(CENTRAL)).filter((t) => !RUN_TABLES.includes(t.name))).toEqual(
      central,
    );
    const after = await runTableRows();
    expect(after.map((n, i) => n - (rows[i] ?? 0))).toEqual([6, 1, 6]);
  }, 120_000);

  it('TC-R1-43-04 (early) a run before 01:00 IST puts no summary', async () => {
    const { bucket, store: real } = await fresh();
    await stateK(world, real);
    const { store, listed } = counting(real);

    const run = await runAnchor(world, store, AT_0005);

    expectAnchored(run);
    expect(await summaryObjects(root, bucket)).toEqual([]);
    expect((await listVersions(root, bucket, 'audit-anchor-day/')).versions).toEqual([]);
    expect(listed).toEqual([]);
  }, 120_000);

  it('TC-R1-43-05 a retry and the next hours put no second summary', async () => {
    const { bucket, store, summary } = await state04();

    for (const at of [AT_0105, AT_0205]) {
      expectAnchored(await runAnchor(world, store, at));
      const summaries = await summaryObjects(root, bucket);
      expect(summaries, at).toHaveLength(1);
      expect(summaries[0]?.key, at).toBe(summary.key);
      expect(summaries[0]?.bytes.equals(summary.bytes), at).toBe(true);
    }
    expect(
      (await anchorObjects(root, bucket)).filter((o) =>
        o.key.startsWith('audit-anchor/2026/12/08/'),
      ),
    ).toHaveLength(3);

    expectAnchored(await runAnchor(world, store, NEXT_0105));

    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(2);
    const next = summaries.find((object) => object.key !== summary.key) as AnchorObject;
    expectSummaryKey(next.key, '2026-12-08');
    const view = viewOf(next);
    expect(view.day).toBe('2026-12-08');
    expect(view.objectCount).toBe('3');
    expect(pointsOf(view)).toEqual(stateKPoints());
    await expectTrueAnchors(world, view.anchors);
    expect([...(await versionsOf(bucket, '')).values()].every((n) => n === 1)).toBe(true);
  }, 120_000);

  it('TC-R1-43-06 empty and bad anchors are left out, and a day with no anchor gets no summary', async () => {
    const { bucket, store } = await fresh();
    await stateK1(world);
    expectAnchored(await runAnchor(world, store, '2026-12-07T10:05:00+05:30'));
    // The true anchors of state K1 (DA seq 20, each other table seq 5).
    const linked: AuditAnchor[] = [];
    for (const database of DATABASES) {
      for (const table of ANCHOR_TABLES) {
        const { seq, hash } = await lastLinked(world, database, table);
        linked.push({ database, table, seq: seq === null ? null : BigInt(seq), hash });
      }
    }
    const put = async (at: string, bytes: Uint8Array): Promise<void> => {
      const time = new Date(at);
      await store.put(
        anchorKey(time, 'c'.repeat(32)),
        bytes,
        anchorRetainUntil(time, RETENTION_DAYS),
      );
    };
    const t12 = '2026-12-07T12:05:00+05:30';
    await put(
      t12,
      anchorBytes(
        new Date(t12),
        linked.map((anchor) =>
          anchor.database === CENTRAL && anchor.table === 'audit_event'
            ? { ...anchor, seq: null, hash: null }
            : anchor,
        ),
      ),
    );
    await put('2026-12-07T13:05:00+05:30', Buffer.from('{', 'utf8'));
    const t14 = '2026-12-07T14:05:00+05:30';
    await put(
      t14,
      anchorBytes(new Date(t14), [
        { database: DRIVE_A, table: 'audit_change', seq: 99n, hash: 'a'.repeat(64) },
      ]),
    );

    // (a) a second new bucket: no anchor object of 2026-12-06.
    const second = await fresh();
    expectAnchored(await runAnchor(world, second.store, '2026-12-07T10:05:00+05:30'));
    expect(await summaryObjects(root, second.bucket)).toEqual([]);

    // (b) the first bucket.
    expectAnchored(await runAnchor(world, store, AT_0105));
    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(1);
    const view = viewOf(summaries[0] as AnchorObject);
    expect(view.day).toBe('2026-12-07');
    expect(view.objectCount).toBe('4');
    expect(pointsOf(view)).toEqual(
      ORDER.map(([database, table]) => [
        database,
        table,
        database === DRIVE_A && table === 'audit_change' ? '99' : '5',
      ]),
    );
    const da = view.anchors.find((p) => p.database === DRIVE_A && p.table === 'audit_change');
    expect(da?.hash).toBe('a'.repeat(64));
    await expectTrueAnchors(
      world,
      view.anchors.filter((p) => p !== da),
    );
    expect(summaries[0]?.text).not.toContain('null');
  }, 120_000);

  // Lead review of PR #108: exactly 1 writer for each day. The store holds the first look at the
  // summary prefix until a second run also looks (at most 3 s), so without a claim both runs see
  // no summary and both put one.
  it('TC-R1-43-07 2 runs at the same time write exactly 1 summary', async () => {
    const { bucket, store: real } = await fresh();
    await stateK(world, real);
    let looks = 0;
    let release: () => void = () => undefined;
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store: AuditStore = {
      ...real,
      assertWriteOnce: () => real.assertWriteOnce(),
      listOldest: async (prefix) => {
        if (prefix.startsWith('audit-anchor-day/')) {
          looks += 1;
          if (looks === 1) {
            await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 3000))]);
          } else {
            release();
          }
        }
        return real.listOldest(prefix);
      },
    };

    const runs = await Promise.all([
      runAnchor(world, store, AT_0105),
      runAnchor(world, store, AT_0105),
    ]);

    for (const run of runs) {
      expectAnchored(run);
      expect(linesAt(run.lines, 'error')).toEqual([]);
    }
    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(1);
    const versions = await versionsOf(bucket, 'audit-anchor-day/');
    expect(versions.size).toBe(1);
    expect([...versions.values()]).toEqual([1]);
    const [view] = summaries.map(viewOf) as [SummaryView];
    expectSummaryKey(view.key, '2026-12-07');
    expect(view.day).toBe('2026-12-07');
    expect(view.objectCount).toBe('2');
    expect(pointsOf(view)).toEqual(stateKPoints());
    const own = (await anchorObjects(root, bucket)).filter((object) =>
      object.key.startsWith('audit-anchor/2026/12/08/'),
    );
    expect(new Set(own.map((object) => object.key)).size).toBe(2);
    expect(own).toHaveLength(2);
  }, 120_000);

  it('TC-R1-43-07 (claim) a run that cannot take the day claim writes no summary', async () => {
    const { bucket, store } = await fresh();
    await stateK(world, store);

    const held = await withAdmin(world, CENTRAL, async (admin) => {
      await admin.query('begin');
      await admin.query('select pg_catalog.pg_advisory_xact_lock(7263, 21)');
      const run = await runAnchor(world, store, AT_0105);
      await admin.query('rollback');
      return run;
    });

    expectAnchored(held);
    expect(linesAt(held.lines, 'error')).toEqual([]);
    expect(await summaryObjects(root, bucket)).toHaveLength(0);
    const next = await runAnchor(world, store, AT_0205);
    expectAnchored(next);
    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(1);
    const [view] = summaries.map(viewOf) as [SummaryView];
    expectSummaryKey(view.key, '2026-12-07');
    expect(view.day).toBe('2026-12-07');
    expect(view.objectCount).toBe('2');
    expect(pointsOf(view)).toEqual(stateKPoints());
  }, 120_000);

  it('TC-R1-43-07 (lost claim) a run whose claim session ends before the put writes no summary', async () => {
    const { bucket, store: real } = await fresh();
    await stateK(world, real);
    let ended = 0;
    const store: AuditStore = {
      ...real,
      assertWriteOnce: () => real.assertWriteOnce(),
      listOldest: async (prefix) => {
        if (ended === 0 && prefix.startsWith('audit-anchor/2026/12/07/')) {
          // The session that holds the claim ends (as with idle_in_transaction_session_timeout).
          ended = await withAdmin(world, CENTRAL, async (admin) => {
            const holders = await admin.query(
              "select pid from pg_catalog.pg_locks where locktype = 'advisory' and classid = 7263 and objid = 21 and granted",
            );
            for (const { pid } of holders.rows as { pid: number }[]) {
              await admin.query('select pg_catalog.pg_terminate_backend($1)', [pid]);
            }
            return holders.rows.length;
          });
        }
        return real.listOldest(prefix);
      },
    };

    const lost = await runAnchor(world, store, AT_0105);

    expect(ended).toBe(1);
    expectAnchored(lost);
    expect(await summaryObjects(root, bucket)).toHaveLength(0);
    expect(linesAt(lost.lines, 'error').map((line) => (line as { event?: string }).event)).toEqual([
      'audit_anchor_day_failed',
    ]);
    const next = await runAnchor(world, real, AT_0205);
    expectAnchored(next);
    expect(await summaryObjects(root, bucket)).toHaveLength(1);
  }, 120_000);

  it('TC-R1-43-08 a failed summary put does not fail the run', async () => {
    const { bucket, store: real } = await fresh();
    await stateK(world, real);
    const slowDown = Object.assign(new Error('slow down'), { name: 'SlowDown', code: 'SlowDown' });
    let failed = false;
    const store: AuditStore = {
      ...real,
      assertWriteOnce: () => real.assertWriteOnce(),
      put: (key, body, retainUntil) => {
        if (!failed && key.startsWith('audit-anchor-day/')) {
          failed = true;
          return Promise.reject(slowDown);
        }
        return real.put(key, body, retainUntil);
      },
    };

    const first = await runAnchor(world, store, AT_0105);

    expectAnchored(first);
    expect(failed).toBe(true);
    const own = (await anchorObjects(root, bucket)).filter((object) =>
      object.key.startsWith('audit-anchor/2026/12/08/01/'),
    );
    expect(own).toHaveLength(1);
    expect(await summaryObjects(root, bucket)).toEqual([]);
    expect(linesAt(first.lines, 'error')).toEqual([
      { event: 'audit_anchor_day_failed', errorName: 'SlowDown', errorCode: 'SlowDown' },
    ]);
    const dayLine = first.lines.findIndex(
      (line) => (line.fields as { event?: string }).event === 'audit_anchor_day_failed',
    );
    const infoLine = first.lines.findIndex(
      (line) => (line.fields as { event?: string }).event === 'audit_anchor_run',
    );
    expect(dayLine).toBeGreaterThanOrEqual(0);
    expect(infoLine).toBeGreaterThan(dayLine);
    expect(first.lines[infoLine]?.level).toBe('info');

    const second = await runAnchor(world, store, AT_0205);

    expectAnchored(second);
    expect(linesAt(second.lines, 'error')).toEqual([]);
    const summaries = await summaryObjects(root, bucket);
    expect(summaries).toHaveLength(1);
    const view = viewOf(summaries[0] as AnchorObject);
    expect(view.day).toBe('2026-12-07');
    expect(view.objectCount).toBe('2');
    expect(pointsOf(view)).toEqual(stateKPoints());
  }, 120_000);
});
