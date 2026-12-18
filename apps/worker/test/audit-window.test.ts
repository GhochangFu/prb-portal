// The windowed chain check through the worker (R1-43, Task 8 of the item plan): the job
// audit-chain-check gets the window days of the settings (AUDIT_CHECK_WINDOW_DAYS, default 7), and
// a job with the data { full: true } runs the full check without a window (decision D16). The
// windowed check itself is tested in packages/audit/test/window-check.test.ts; this test runs it
// through Redis and the worker with the memory store M and the state W of the test cases (a copy
// of the helpers of packages/audit/test/support/window-world.ts and memory-store.ts: the worker
// tsconfig cannot import the test files of another package).
import { randomUUID } from 'node:crypto';
import {
  anchorBytes,
  anchorKey,
  auditHash,
  parseAuditLine,
  runAuditDailyCopy,
  summaryBytes,
  summaryKey,
  type AuditStore,
  type AuditStoreKey,
  type AuditTable,
  type SummaryPoint,
} from '@prb/audit';
import {
  CTX1,
  driveDb,
  seedLinkedRows,
  startAuditWorld,
  withAdmin,
  type AuditWorld,
  type SeedRow,
} from '@prb/test-world';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { AUDIT_JOBS, QUEUES } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
// The read time R of the test cases: with W = 7 the window days are 2026-12-10 to 2026-12-17.
const R = '2026-12-17T10:30:00+05:30';
const JOB_TIMEOUT = 45_000;
const NOOP_LOGGER = { info: () => undefined, error: () => undefined };

let redis: StartedService;
let world: AuditWorld;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  [redis, world] = await Promise.all([startRedis(), startAuditWorld()]);
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
  await Promise.all([redis.stop(), world.stop()]);
});

// --- the memory store M (write-once: put keeps each version; no call removes a version)

interface Version {
  versionId: string;
  bytes: Buffer;
  lastModified: Date;
}

interface MemoryStore extends AuditStore {
  putAt(key: string, bytes: Uint8Array, lastModified: Date): void;
}

function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

function memoryStore(): MemoryStore {
  const versions = new Map<string, Version[]>();
  let next = 0;
  const add = (key: string, bytes: Uint8Array, lastModified: Date): void => {
    next += 1;
    const list = versions.get(key) ?? [];
    list.push({
      versionId: `v${String(next).padStart(8, '0')}`,
      bytes: Buffer.from(bytes),
      lastModified,
    });
    versions.set(key, list);
  };
  const oldestOf = (key: string): Version | undefined => {
    let found: Version | undefined;
    for (const version of versions.get(key) ?? []) {
      if (found === undefined || version.lastModified.getTime() < found.lastModified.getTime()) {
        found = version;
      }
    }
    return found;
  };
  const listOldest = (prefix: string): AuditStoreKey[] =>
    [...versions.keys()]
      .filter((key) => key.startsWith(prefix))
      .sort(byteOrder)
      .map((key) => {
        const oldest = oldestOf(key);
        return {
          key,
          oldest:
            oldest === undefined
              ? undefined
              : {
                  versionId: oldest.versionId,
                  size: oldest.bytes.length,
                  lastModified: oldest.lastModified,
                },
        };
      });
  return {
    putAt: add,
    assertWriteOnce: () => Promise.resolve(),
    put(key, body) {
      add(key, body, new Date());
      return Promise.resolve();
    },
    getOldest(key) {
      const oldest = oldestOf(key);
      return Promise.resolve(oldest === undefined ? undefined : Buffer.from(oldest.bytes));
    },
    getVersion(key, versionId) {
      const found = versions.get(key)?.find((version) => version.versionId === versionId);
      if (found === undefined) return Promise.reject(new Error('NoSuchVersion'));
      return Promise.resolve(Buffer.from(found.bytes));
    },
    list: (prefix) => Promise.resolve(listOldest(prefix).map((entry) => entry.key)),
    listOldest: (prefix) => Promise.resolve(listOldest(prefix)),
  };
}

// --- state W of the test cases

const isDA = (database: string, table: AuditTable): boolean =>
  database === DRIVE_A && table === 'audit_change';

// The IST time of the day 2026-12-<k> at hh:mm.
const decAt = (k: number, hhmm: string): string =>
  `2026-12-${String(k).padStart(2, '0')}T${hhmm}:00+05:30`;

const nonceOf = (n: number): string => n.toString(16).padStart(32, '0');

const plusMinutes = (base: string, n: number): string =>
  new Date(Date.parse(base) + n * 60_000).toISOString();

function seedValues(table: AuditTable, seq: number): Record<string, unknown> {
  const actor = { actor_id: CTX1.actorId, actor_role: CTX1.actorRole, reason: 'seed' };
  if (table === 'audit_event') {
    return {
      ...actor,
      action: CTX1.action,
      object_type: 'application',
      object_id: `A-${String(seq)}`,
    };
  }
  return {
    ...actor,
    table_name: 'application',
    operation: 'UPDATE',
    row_key: { id: seq },
    new_row: { id: seq, payment_state: 'paid' },
  };
}

async function seedRange(
  database: string,
  table: AuditTable,
  to: number,
  linkedAt: (seq: number) => string,
): Promise<void> {
  const rows: SeedRow[] = [];
  for (let seq = 1; seq <= to; seq += 1) {
    rows.push({ seq, linkedAt: linkedAt(seq), values: seedValues(table, seq) });
  }
  await seedLinkedRows(world, database, table, rows, (line) => auditHash(parseAuditLine(line)));
}

async function hashesOf(database: string, table: AuditTable): Promise<Map<number, string>> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ seq: string; hash: string }>(
            'select seq::text as seq, hash from audit_event where seq is not null',
          )
        : await admin.query<{ seq: string; hash: string }>(
            'select seq::text as seq, hash from audit_change where seq is not null',
          );
    return new Map(result.rows.map((row) => [Number(row.seq), row.hash]));
  });
}

// State W: DA (audit_change of drive_a) has seq 1 to 170 (the day k has seq 10k - 9 to 10k), each
// other audit table seq 1 to 5; the daily copies of each closed day; 1 anchor object on each day
// 1 to 17 (10:05 IST: DA seq 10k, the others seq 5); 1 summary of each day 1 to 16.
async function stateW(): Promise<MemoryStore> {
  await world.stateA();
  for (const database of DATABASES) {
    await world.guardOff(database, (admin) =>
      admin.query('truncate audit_event, audit_change, audit_copy'),
    );
  }
  await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_chain_check'));
  for (const database of DATABASES) {
    for (const table of TABLES) {
      if (isDA(database, table)) {
        await seedRange(database, table, 170, (seq) => {
          const k = Math.ceil(seq / 10);
          return plusMinutes(decAt(k, '09:00'), seq - 10 * k + 10);
        });
      } else {
        await seedRange(database, table, 5, () => decAt(1, '09:00'));
      }
    }
  }
  const store = memoryStore();
  await runAuditDailyCopy({
    centralDatabaseUrl: world.appUrl,
    logger: NOOP_LOGGER,
    now: () => new Date(decAt(17, '01:00')),
    store,
    retentionDays: 3650,
  });
  const hashes = new Map<string, Map<number, string>>();
  for (const database of DATABASES) {
    for (const table of TABLES) {
      hashes.set(`${database}/${table}`, await hashesOf(database, table));
    }
  }
  const pointsOf = (k: number): SummaryPoint[] =>
    DATABASES.flatMap((database) =>
      TABLES.map((table) => {
        const seq = isDA(database, table) ? 10 * k : 5;
        const hash = hashes.get(`${database}/${table}`)?.get(seq);
        if (hash === undefined) throw new Error('no seeded row');
        return { database, table, seq: BigInt(seq), hash };
      }),
    );
  for (let k = 1; k <= 17; k += 1) {
    const time = new Date(decAt(k, '10:05'));
    store.putAt(
      anchorKey(time, nonceOf(k)),
      anchorBytes(time, pointsOf(k)),
      new Date(time.getTime() + 1000),
    );
  }
  for (let k = 1; k <= 16; k += 1) {
    const day = `2026-12-${String(k).padStart(2, '0')}`;
    store.putAt(
      summaryKey(day, nonceOf(1000 + k)),
      summaryBytes(day, pointsOf(k), 1),
      new Date(decAt(k + 1, '00:10')),
    );
  }
  return store;
}

// --- the worker

function workerEnv(changes: Record<string, string>): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
    // The store of the test is M; the S3 settings are only read by the settings check.
    AUDIT_S3_BUCKET: 'prb-audit-not-used',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_S3_REGION: 'us-east-1',
    AUDIT_S3_ACCESS_KEY_ID: 'not-used',
    AUDIT_S3_SECRET_ACCESS_KEY: 'not-used-not-used',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    ...changes,
  };
}

// Starts 1 worker (no schedule) with the store and the clock R, adds 1 audit-chain-check job with
// the data and waits until it completes.
async function runCheckJob(
  store: AuditStore,
  env: Record<string, string>,
  data: Record<string, unknown>,
): Promise<unknown> {
  const config = loadWorkerConfig(workerEnv(env));
  const prefix = `test-${randomUUID()}`;
  const options: WorkerOptions = {
    prefix,
    schedule: false,
    logStream: new LogCapture(),
    now: () => new Date(R),
    store,
  };
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUES.audit, { connection, prefix });
  const events = new QueueEvents(QUEUES.audit, { connection: { url: redis.url }, prefix });
  closers.push(
    () => connection.quit(),
    () => queue.close(),
    () => events.close(),
  );
  await events.waitUntilReady();
  const worker = await startWorker(config, options);
  closers.push(() => worker.close());
  const job = await queue.add(AUDIT_JOBS.chainCheck, data);
  return job.waitUntilFinished(events, JOB_TIMEOUT);
}

interface CheckRow {
  database_name: string;
  table_name: string;
  status: string;
  first_checked_seq: string | null;
  checked_rows: string;
  last_seq: string | null;
}

async function checkRows(): Promise<CheckRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<CheckRow>(
      'select database_name, table_name, status, first_checked_seq::text as first_checked_seq, checked_rows::text as checked_rows, last_seq::text as last_seq from audit_chain_check order by id',
    );
    return result.rows;
  });
}

interface CheckChange {
  actor_id: string;
  actor_role: string;
  has_key: boolean;
}

async function checkChanges(): Promise<CheckChange[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<CheckChange>(
      "select actor_id, actor_role, new_row ? 'first_checked_seq' as has_key from audit_change where table_name = 'audit_chain_check' and operation = 'INSERT' order by id",
    );
    return result.rows;
  });
}

function rowOfDA(rows: readonly CheckRow[]): CheckRow | undefined {
  return rows.find((row) => row.database_name === DRIVE_A && row.table_name === 'audit_change');
}

describe('the chain check job and the window of the settings (R1-43)', () => {
  it(
    'TC-R1-43-25 the check job uses the window of the settings and writes first_checked_seq',
    async () => {
      const cases: {
        name: string;
        env: Record<string, string>;
        data: Record<string, unknown>;
        da: { first_checked_seq: string | null; checked_rows: string; last_seq: string };
      }[] = [
        {
          name: '(a) no AUDIT_CHECK_WINDOW_DAYS',
          env: {},
          data: {},
          da: { first_checked_seq: '90', checked_rows: '81', last_seq: '170' },
        },
        {
          name: '(b) AUDIT_CHECK_WINDOW_DAYS 3',
          env: { AUDIT_CHECK_WINDOW_DAYS: '3' },
          data: {},
          da: { first_checked_seq: '130', checked_rows: '41', last_seq: '170' },
        },
        {
          name: '(c) the job data { full: true }',
          env: {},
          data: { full: true },
          da: { first_checked_seq: null, checked_rows: '170', last_seq: '170' },
        },
      ];
      for (const item of cases) {
        const store = await stateW();

        await runCheckJob(store, item.env, item.data);

        const rows = await checkRows();
        expect(rows, item.name).toHaveLength(6);
        for (const row of rows) expect(row.status, item.name).toBe('ok');
        expect(rowOfDA(rows), item.name).toMatchObject(item.da);
        const changes = await checkChanges();
        expect(changes, item.name).toHaveLength(6);
        for (const change of changes) {
          expect(change, item.name).toEqual({
            actor_id: 'audit-chain-check',
            actor_role: 'system',
            has_key: true,
          });
        }
        for (const close of closers.splice(0).reverse()) await close();
      }
    },
    5 * JOB_TIMEOUT,
  );
});
