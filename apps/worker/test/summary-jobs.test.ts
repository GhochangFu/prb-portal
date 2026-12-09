// The summary queues of the worker (design 6.4): the job summary-copy on the queue summary-copy,
// drive-statistics on the queue drive-statistics and summary-rebuild (on demand only) on the
// queue summary-rebuild. Their schedule, 2 workers at the same time, a failed job, the login of
// the database sessions, and no secret or personal value in any output. The job functions are
// tested in packages/summary/test; these tests run them through Redis and the worker. Each test
// has a new BullMQ prefix (a new, empty queue).
//
// BullMQ runs the first job of an `every` scheduler at once. So the tests that count rows start
// the workers without the schedule (schedule: false) and add each job by hand.
import { randomUUID } from 'node:crypto';
import { runSummaryCopy, type SummaryHooks } from '@prb/summary';
import {
  APP,
  APP_PASSWORD,
  CTX_C,
  F1,
  F2,
  GROUPS,
  driveDb,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
  type SummaryApplication,
} from '@prb/test-world';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';
import { QUEUES, SUMMARY_JOBS } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture, type LogLine } from './log-capture.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
// The queue names; each is also the name of the job of the queue.
const COPY = 'summary-copy';
const STATISTICS = 'drive-statistics';
const REBUILD = 'summary-rebuild';
const NAMES = [COPY, STATISTICS, REBUILD] as const;
type QueueName = (typeof NAMES)[number];
const JOB_TIMEOUT = 45_000;
// The largest copy lag of the test (question Q10).
const LAG = 15_000;
const TEMPLATE_OPTIONS = {
  attempts: 1,
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
  // A scheduled job starts its own trace (R1-40, planner decision P10).
  telemetry: { omitContext: true },
};
const SILENT = { info: () => undefined, error: () => undefined };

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

// --- the worker settings, the workers and the queues

// The worker environment: the app login on prb_central, the Redis of the test and fake audit S3
// settings (the audit jobs of these tests use no store).
function workerEnv(changes: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    ...changes,
  };
}

interface Setup {
  config: WorkerConfig;
  queues: Record<QueueName, Queue>;
  events: Record<QueueName, QueueEvents>;
  log: LogCapture;
}

// The workers (each with the same settings, Redis and prefix), the 3 summary queues and their
// events. All workers write to the same log capture.
async function setup(
  options: {
    workers?: number;
    // 'default': the worker option is not given (the default of the worker).
    schedule?: boolean | 'default';
    env?: Record<string, string>;
    hooks?: SummaryHooks;
  } = {},
): Promise<Setup> {
  const config = loadWorkerConfig(workerEnv(options.env));
  const prefix = `test-${randomUUID()}`;
  const log = new LogCapture();
  const workerOptions: WorkerOptions = {
    prefix,
    ...(options.schedule === 'default' ? {} : { schedule: options.schedule ?? false }),
    logStream: log,
    ...(options.hooks === undefined ? {} : { summaryHooks: options.hooks }),
  };
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  closers.push(() => connection.quit());
  const queues = {} as Record<QueueName, Queue>;
  const events = {} as Record<QueueName, QueueEvents>;
  for (const name of NAMES) {
    queues[name] = new Queue(name, { connection, prefix });
    events[name] = new QueueEvents(name, { connection: { url: redis.url }, prefix });
    const queue = queues[name];
    const queueEvents = events[name];
    closers.push(
      () => queue.close(),
      () => queueEvents.close(),
    );
  }
  await Promise.all(NAMES.map((name) => events[name].waitUntilReady()));
  const workers = await Promise.all(
    Array.from({ length: options.workers ?? 1 }, () => startWorker(config, workerOptions)),
  );
  closers.push(...workers.map((worker) => () => worker.close()));
  return { config, queues, events, log };
}

// Adds the job to the queue and waits until it completes. The result is the return value of the
// job function.
async function runJob(
  setup_: Setup,
  queue: QueueName,
  name: string = queue,
  data: object = {},
): Promise<unknown> {
  const job = await setup_.queues[queue].add(name, data);
  return job.waitUntilFinished(setup_.events[queue], JOB_TIMEOUT);
}

// Adds the job, waits until it fails, and returns the failed job as Redis keeps it.
async function failJob(
  setup_: Setup,
  queue: QueueName,
  name: string = queue,
  data: object = {},
): Promise<Job> {
  const job = await setup_.queues[queue].add(name, data);
  await expect(job.waitUntilFinished(setup_.events[queue], JOB_TIMEOUT), name).rejects.toThrow();
  const failed = await setup_.queues[queue].getJob(job.id ?? '');
  if (failed === undefined) throw new Error(`no job ${name}`);
  return failed;
}

function failedLines(log: LogCapture): LogLine[] {
  return log.parsed().filter((line) => line.event === 'summary_job_failed');
}

async function waitFor<T>(
  read: () => Promise<T | undefined> | T | undefined,
  what: string,
  timeout = JOB_TIMEOUT,
  interval = 20,
): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

// --- the databases

type Client = Awaited<ReturnType<AuditWorld['as']>>;

// 1 audited change as prb_app, as withAudit of @prb/audit makes it with the context CTX_C and
// objectId = the application_no. `change` runs the statement of the change.
async function audited(
  client: Client,
  applicationNo: string,
  change: () => Promise<unknown>,
): Promise<void> {
  await client.query('begin');
  try {
    await client.query(
      "select pg_catalog.set_config('prb.actor_id', $1, true), pg_catalog.set_config('prb.actor_role', $2, true), pg_catalog.set_config('prb.ip', $3, true), pg_catalog.set_config('prb.device', '', true), pg_catalog.set_config('prb.request_id', $4, true), pg_catalog.set_config('prb.reason', '', true), pg_catalog.set_config('prb.order_no', '', true)",
      [CTX_C.actorId, CTX_C.actorRole, CTX_C.ip, CTX_C.requestId],
    );
    await change();
    await client.query(
      'insert into public.audit_event (actor_id, actor_role, action, object_type, object_id, ip, request_id) values ($1, $2, $3, $4, $5, $6::inet, $7)',
      [
        CTX_C.actorId,
        CTX_C.actorRole,
        CTX_C.action,
        CTX_C.objectType,
        applicationNo,
        CTX_C.ip,
        CTX_C.requestId,
      ],
    );
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

// 1 audited insert for each row, in order.
async function insertApplications(
  database: string,
  rows: readonly SummaryApplication[],
): Promise<void> {
  await withLogin(world, APP, database, async (client) => {
    for (const r of rows) {
      await audited(client, r.applicationNo, () =>
        client.query(
          'insert into application (application_no, name, candidate_id, state, stage, payment_state, caste, gender, district, post) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
          [
            r.applicationNo,
            `Test ${r.applicationNo}`,
            r.candidateId,
            r.state,
            r.stage,
            r.paymentState,
            r.caste,
            r.gender,
            r.district,
            r.post,
          ],
        ),
      );
    }
  });
}

// An audited update of payment_state of the application.
function updatePayment(client: Client, applicationNo: string, value: string): Promise<void> {
  return audited(client, applicationNo, () =>
    client.query('update application set payment_state = $1 where application_no = $2', [
      value,
      applicationNo,
    ]),
  );
}

async function setPayment(database: string, applicationNo: string, value: string): Promise<void> {
  await withLogin(world, APP, database, (client) => updatePayment(client, applicationNo, value));
}

// Audited inserts `<prefix>-<n>` / `cand-<n>` for n from `from`, `count` times, in 10 lanes, each
// lane with its own session of prb_app. After the insert, `updates` audited updates of
// payment_state (p1, p2, ...) of the same row.
async function manyApplications(
  database: string,
  prefix: string,
  from: number,
  count: number,
  updates = 0,
): Promise<void> {
  await Promise.all(
    Array.from({ length: 10 }, (_, lane) =>
      withLogin(world, APP, database, async (client) => {
        for (let i = lane; i < count; i += 10) {
          const n = String(from + i);
          const applicationNo = `${prefix}-${n}`;
          await audited(client, applicationNo, () =>
            client.query(
              "insert into application (application_no, name, candidate_id, state, stage) values ($1, $2, $3, 'submitted', 'application')",
              [applicationNo, `Test ${applicationNo}`, `cand-${n}`],
            ),
          );
          for (let u = 1; u <= updates; u += 1) {
            await updatePayment(client, applicationNo, `p${String(u)}`);
          }
        }
      }),
    ),
  );
}

// State B: all files, then the link.
async function stateB(): Promise<void> {
  await world.stateA();
}

// State B plus F1 and F2. The copy job has not run.
async function stateBF(): Promise<void> {
  await stateB();
  await insertApplications(DRIVE_A, F1);
  await insertApplications(DRIVE_B, F2);
}

// State B1: state B, F1 in drive_a, F2 in drive_b, 1 copy run, then the link.
async function stateB1(): Promise<void> {
  await stateBF();
  await runSummaryCopy({ centralDatabaseUrl: world.appUrl, logger: SILENT });
  await world.link();
}

// The test trigger of TC-R1-04-33: each update of summary_outbox of drive_a fails.
async function addFailTrigger(): Promise<void> {
  await withAdmin(world, DRIVE_A, async (admin) => {
    await admin.query(
      "create function test_fail() returns trigger language plpgsql as $$ begin raise exception 'test_fail' using errcode = 'P0001'; end $$",
    );
    await admin.query(
      'create trigger test_fail before update on summary_outbox for each row execute function test_fail()',
    );
  });
}

async function dropFailTrigger(): Promise<void> {
  await withAdmin(world, DRIVE_A, async (admin) => {
    await admin.query('drop trigger test_fail on summary_outbox');
  });
}

// The count of the outbox rows of the database, and of those with no processed_at.
async function outboxCounts(database: string): Promise<{ all: number; open: number }> {
  return withAdmin(world, database, async (admin) => {
    const found = await admin.query<{ all: number; open: number }>(
      'select count(*)::int as all, (count(*) filter (where processed_at is null))::int as open from summary_outbox',
    );
    return found.rows[0] ?? { all: -1, open: -1 };
  });
}

interface SummaryRow {
  drive_code: string;
  application_no: string;
  payment_state: string | null;
  version: number;
}

async function summaryRows(): Promise<SummaryRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const found = await admin.query<SummaryRow>(
      'select drive_code, application_no, payment_state, version::int as version from candidate_summary order by drive_code collate "C", application_id',
    );
    return found.rows;
  });
}

async function summaryRowOf(applicationNo: string): Promise<SummaryRow | undefined> {
  return (await summaryRows()).find((r) => r.application_no === applicationNo);
}

// The count of rows that differ between the summary of the drive and its drive rows (as
// summaryMismatches of the test support of @prb/summary).
async function summaryMismatches(code: string): Promise<number> {
  const driveRows = await withAdmin(world, driveDb(code), async (admin) => {
    const found = await admin.query<{ rows: unknown }>(
      "select coalesce(jsonb_agg(r), '[]'::jsonb) as rows from (select a.id, a.candidate_id, a.application_no, a.state, a.payment_state, a.stage, a.changed_at, a.summary_version from application a) r",
    );
    return found.rows[0]?.rows;
  });
  return withAdmin(world, CENTRAL, async (admin) => {
    const found = await admin.query<{ n: number }>(
      'select count(*)::int as n from (select * from candidate_summary where drive_code = $1) s full join jsonb_to_recordset($2::jsonb) as d(id bigint, candidate_id text, application_no text, state text, payment_state text, stage text, changed_at timestamptz, summary_version bigint) on s.application_id = d.id where (d.id is null and not (s.deleted and s.candidate_id is null)) or (s.application_id is null and d.summary_version > 0) or (s.application_id is not null and d.id is not null and (s.candidate_id, s.application_no, s.application_state, s.payment_state, s.current_stage, s.changed_at, s.version, s.deleted) is distinct from (d.candidate_id, d.application_no, d.state, d.payment_state, d.stage, d.changed_at, d.summary_version, false))',
      [code, JSON.stringify(driveRows)],
    );
    return found.rows[0]?.n ?? -1;
  });
}

type Group = readonly (string | null)[];

// The rows of the statistics of the drive as [group, count], in a fixed order.
async function statisticRows(drive: string): Promise<(readonly [Group, number])[]> {
  const rows = await withAdmin(world, CENTRAL, async (admin) => {
    const found = await admin.query<{
      stage: string | null;
      state: string | null;
      category: string | null;
      gender: string | null;
      district: string | null;
      post: string | null;
      application_count: number;
    }>(
      'select stage, state, category, gender, district, post, application_count from drive_statistic where drive_code = $1',
      [drive],
    );
    return found.rows;
  });
  return sortedGroups(
    rows.map((r) => [
      [r.stage, r.state, r.category, r.gender, r.district, r.post],
      r.application_count,
    ]),
  );
}

function sortedGroups(rows: (readonly [Group, number])[]): (readonly [Group, number])[] {
  return [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function runRows(): Promise<[string, number, number][]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const found = await admin.query<{
      drive_code: string;
      application_count: number;
      group_count: number;
    }>(
      'select drive_code, application_count, group_count from drive_statistic_run order by drive_code collate "C"',
    );
    return found.rows.map((r) => [r.drive_code, r.application_count, r.group_count]);
  });
}

// The statistics of TC-R1-04-39.
async function expectStatistics39(): Promise<void> {
  expect(await statisticRows('drive_a')).toEqual(
    sortedGroups([
      [GROUPS.G1, 3],
      [GROUPS.G2, 1],
      [GROUPS.G3, 1],
      [GROUPS.G4, 1],
    ]),
  );
  expect(await statisticRows('drive_b')).toEqual(sortedGroups([[GROUPS.GB, 2]]));
  expect(await runRows()).toEqual([
    ['drive_a', 6, 4],
    ['drive_b', 2, 1],
  ]);
}

interface Entry {
  drive: string;
  status: string;
  processed?: number;
}

function entriesOf(result: unknown): Entry[] {
  return (result as { entries: Entry[] }).entries;
}

// A promise that the test resolves with release().
function signal(): { promise: Promise<void>; release(): void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

// Waits for the promise, but at most `ms` milliseconds.
async function atMost(promise: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('the summary queues of the worker', () => {
  it('TC-R1-04-66 the schedulers and the concurrency of the 3 queues', async () => {
    await stateB1();
    // Each drive read of a job takes 100 ms more, so that 2 jobs of a queue that run at the same
    // time overlap.
    const { queues, events } = await setup({
      schedule: 'default',
      hooks: { afterDriveRead: () => pause(100) },
    });

    expect(QUEUES).toMatchObject({
      summaryCopy: COPY,
      driveStatistics: STATISTICS,
      summaryRebuild: REBUILD,
    });
    expect(SUMMARY_JOBS).toEqual({ copy: COPY, statistics: STATISTICS, rebuild: REBUILD });
    const copy = await queues[COPY].getJobSchedulers();
    expect(copy).toHaveLength(1);
    expect(copy[0]).toMatchObject({ key: COPY, name: COPY, every: 5000 });
    const statistics = await queues[STATISTICS].getJobSchedulers();
    expect(statistics).toHaveLength(1);
    expect(statistics[0]).toMatchObject({ key: STATISTICS, name: STATISTICS, every: 60_000 });
    for (const scheduler of [...copy, ...statistics]) {
      expect(scheduler.template?.opts, scheduler.key).toEqual(TEMPLATE_OPTIONS);
    }
    expect(await queues[REBUILD].getJobSchedulers()).toEqual([]);

    // Concurrency 1: 2 jobs of each queue, added at the same time. No 2 jobs of a queue overlap.
    for (const name of NAMES) {
      const jobs = await Promise.all([queues[name].add(name, {}), queues[name].add(name, {})]);
      await Promise.all(jobs.map((job) => job.waitUntilFinished(events[name], JOB_TIMEOUT)));
      const finished: Job[] = await queues[name].getJobs(['completed', 'failed']);
      expect(finished.length, name).toBeGreaterThanOrEqual(2);
      const times = finished
        .map((job) => [job.processedOn ?? Number.NaN, job.finishedOn ?? Number.NaN] as const)
        .sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < times.length; i += 1) {
        expect(times[i]?.[0], name).toBeGreaterThanOrEqual(
          times[i - 1]?.[1] ?? Number.POSITIVE_INFINITY,
        );
      }
    }
  });

  it('TC-R1-04-66 (interval) SUMMARY_COPY_INTERVAL_SECONDS=1 gives every 1000', async () => {
    await stateB();
    const { queues } = await setup({
      schedule: true,
      env: { SUMMARY_COPY_INTERVAL_SECONDS: '1' },
    });

    const copy = await queues[COPY].getJobSchedulers();
    expect(copy).toHaveLength(1);
    expect(copy[0]).toMatchObject({ key: COPY, every: 1000 });
  });

  it('TC-R1-04-66 (2 workers) 2 workers make each scheduler 1 time', async () => {
    await stateB();
    const { queues } = await setup({ workers: 2, schedule: true });

    expect((await queues[COPY].getJobSchedulers()).map((s) => s.key)).toEqual([COPY]);
    expect((await queues[STATISTICS].getJobSchedulers()).map((s) => s.key)).toEqual([STATISTICS]);
    expect(await queues[REBUILD].getJobSchedulers()).toEqual([]);
  });

  it('TC-R1-04-38 a change is in the summary within 15 s', async () => {
    await stateB1();
    // The default settings and the default schedule, the real clock.
    await setup({ schedule: 'default' });

    await setPayment(DRIVE_A, 'A-0002', 'paid');
    const committed = Date.now();

    const row = await waitFor(
      async () => {
        const found = await summaryRowOf('A-0002');
        return found?.version === 2 ? found : undefined;
      },
      'the summary row of A-0002 has version 2',
      LAG,
      500,
    );
    expect(Date.now() - committed).toBeLessThanOrEqual(LAG);
    expect(row).toMatchObject({ payment_state: 'paid', version: 2 });
  });

  it('TC-R1-04-27 (worker) 2 workers copy at the same time', async () => {
    await stateB();
    await Promise.all([
      manyApplications(DRIVE_A, 'A', 1001, 200, 4),
      manyApplications(DRIVE_B, 'B', 1001, 100),
    ]);
    const setup_ = await setup({ workers: 2 });

    const results = await Promise.all([runJob(setup_, COPY), runJob(setup_, COPY)]);

    const processed = (drive: string): number =>
      results
        .flatMap((result) => entriesOf(result))
        .filter((e) => e.drive === drive)
        .reduce((sum, e) => sum + (e.processed ?? 0), 0);
    expect(processed('drive_a')).toBe(1000);
    expect(processed('drive_b')).toBe(100);
    for (const result of results) {
      expect(entriesOf(result).map((e) => [e.drive, e.status])).toEqual([
        ['drive_a', 'copied'],
        ['drive_b', 'copied'],
      ]);
    }
    expect(await outboxCounts(DRIVE_A)).toEqual({ all: 1000, open: 0 });
    expect(await outboxCounts(DRIVE_B)).toEqual({ all: 100, open: 0 });
    const rows = await summaryRows();
    expect(rows).toHaveLength(300);
    expect(await summaryMismatches('drive_a')).toBe(0);
    expect(await summaryMismatches('drive_b')).toBe(0);
    // The audit_change rows of candidate_summary (read as admin): exactly 300 INSERT rows, and
    // each UPDATE row has a higher new version than its old version.
    const audit = await withAdmin(world, CENTRAL, async (admin) => {
      const found = await admin.query<{ inserts: number; updates: number; up: number }>(
        "select (count(*) filter (where operation = 'INSERT'))::int as inserts, (count(*) filter (where operation = 'UPDATE'))::int as updates, (count(*) filter (where operation = 'UPDATE' and (new_row->>'version')::bigint > (old_row->>'version')::bigint))::int as up from audit_change where table_name = 'candidate_summary'",
      );
      return found.rows[0];
    });
    expect(audit?.inserts).toBe(300);
    expect(audit?.up).toBe(audit?.updates);
    expect(failedLines(setup_.log)).toEqual([]);
  }, 300_000);

  it('TC-R1-04-33 (worker) a failed copy job has a clean reason, and a later job completes', async () => {
    await stateBF();
    await addFailTrigger();
    const setup_ = await setup();

    const failed = await failJob(setup_, COPY);

    expect(failed.failedReason).toBe('drives_failed');
    expect(await outboxCounts(DRIVE_A)).toEqual({ all: 6, open: 6 });
    await dropFailTrigger();

    const result = await runJob(setup_, COPY);

    expect(entriesOf(result).map((e) => [e.drive, e.status, e.processed])).toEqual([
      ['drive_a', 'copied', 6],
      ['drive_b', 'copied', 0],
    ]);
    expect(await outboxCounts(DRIVE_A)).toEqual({ all: 6, open: 0 });
    const lines = await waitFor(() => {
      const found = failedLines(setup_.log);
      return found.length > 0 ? found : undefined;
    }, 'summary_job_failed');
    // The time of a line changes.
    const fields = (line: LogLine): LogLine =>
      Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'time'));
    expect(lines.map(fields)).toEqual([
      {
        level: 50,
        service: 'worker',
        event: 'summary_job_failed',
        job: COPY,
        attempt: 1,
        errorName: 'SummaryJobError',
        errorCode: 'drives_failed',
        msg: 'summary job failed',
      },
    ]);
  });

  it('TC-R1-04-49 (worker) 2 workers calculate at the same time', async () => {
    await stateBF();
    const setup_ = await setup({ workers: 2 });

    const results = await Promise.all([runJob(setup_, STATISTICS), runJob(setup_, STATISTICS)]);

    for (const result of results) {
      expect(entriesOf(result).map((e) => [e.drive, e.status])).toEqual([
        ['drive_a', 'calculated'],
        ['drive_b', 'calculated'],
      ]);
    }
    await expectStatistics39();
    expect(failedLines(setup_.log)).toEqual([]);
  });

  it('TC-R1-04-62 the rebuild job on demand, and its job data', async () => {
    await stateB1();
    const setup_ = await setup({ schedule: 'default' });

    expect(await setup_.queues[REBUILD].getJobSchedulers()).toEqual([]);
    const all = await runJob(setup_, REBUILD, REBUILD, {});
    expect(entriesOf(all).map((e) => e.drive)).toEqual(['drive_a', 'drive_b']);
    const one = await runJob(setup_, REBUILD, REBUILD, { driveCode: 'drive_a' });
    expect(entriesOf(one).map((e) => e.drive)).toEqual(['drive_a']);
    const badCode = await failJob(setup_, REBUILD, REBUILD, { driveCode: 'x; drop' });
    expect(badCode.failedReason).toBe('invalid_drive_code');
    const extra = await failJob(setup_, REBUILD, REBUILD, { driveCode: 'drive_a', extra: 1 });
    expect(extra.failedReason).toBe('invalid_job_data');
    const exists = await withAdmin(world, CENTRAL, async (admin) => {
      const found = await admin.query<{ found: boolean }>(
        "select pg_catalog.to_regclass('public.candidate_summary') is not null as found",
      );
      return found.rows[0]?.found;
    });
    expect(exists).toBe(true);
  });

  it('TC-R1-04-62 a long rebuild does not stop the copy or the statistics', async () => {
    await stateB1();
    const gate = signal();
    let waiting = false;
    // The rebuild waits up to 20 s after each drive read; the other jobs do not wait.
    const hooks: SummaryHooks = {
      afterDriveRead: async ({ job }) => {
        if (job !== 'summary-rebuild') return;
        waiting = true;
        await atMost(gate.promise, 20_000);
      },
    };
    const setup_ = await setup({ schedule: 'default', hooks });
    const rebuild = await setup_.queues[REBUILD].add(REBUILD, {});
    try {
      await waitFor(() => (waiting ? true : undefined), 'the rebuild waits');

      await setPayment(DRIVE_A, 'A-0002', 'paid');
      const changed = Date.now();

      await waitFor(
        async () => {
          const row = await summaryRowOf('A-0002');
          const counts = await setup_.queues[STATISTICS].getJobCounts('completed');
          return row?.version === 2 && counts.completed === 1 ? true : undefined;
        },
        'the copy and 1 statistics job while the rebuild waits',
        LAG,
        100,
      );
      expect(Date.now() - changed).toBeLessThanOrEqual(LAG);
      expect(await rebuild.getState()).toBe('active');
    } finally {
      gate.release();
    }
    const result: unknown = await rebuild.waitUntilFinished(setup_.events[REBUILD], JOB_TIMEOUT);
    expect(entriesOf(result).map((e) => e.drive)).toEqual(['drive_a', 'drive_b']);
    // The rebuild does not take back the newer version of the copy.
    expect(await summaryRowOf('A-0002')).toMatchObject({ payment_state: 'paid', version: 2 });
  }, 90_000);

  it('TC-R1-04-67 the jobs connect only as prb_app', async () => {
    await stateB1();
    await setPayment(DRIVE_A, 'A-0002', 'paid');
    expect((await outboxCounts(DRIVE_A)).open).toBe(1);
    const setup_ = await setup();
    const adminUser = decodeURIComponent(new URL(world.adminUrl).username);
    const adminPassword = decodeURIComponent(new URL(world.adminUrl).password);

    const sessions: { usename: string | null; datname: string | null }[] = [];
    let seen = 0;
    const admin = await world.admin('postgres');
    // The other client sessions of the server, without this one. The health check of the
    // container connects to the container's own database: its sessions are left out.
    const others = async () => {
      const result = await admin.query<{ usename: string | null; datname: string | null }>(
        "select usename, datname from pg_stat_activity where backend_type = 'client backend' and datname is not null and datname <> $1 and pid <> pg_backend_pid()",
        [world.containerDatabase],
      );
      return result.rows;
    };
    try {
      // The sessions of the earlier steps of the test have ended.
      await waitFor(
        async () => ((await others()).length === 0 ? true : undefined),
        'no other session',
        5000,
        50,
      );
      let sampling = true;
      const sample = async (): Promise<void> => {
        while (sampling) {
          sessions.push(...(await others()));
          seen += 1;
          await pause(50);
        }
      };
      const sampler = sample();
      try {
        const results = await Promise.all(NAMES.map((name) => runJob(setup_, name)));
        expect(results).toHaveLength(3);
      } finally {
        sampling = false;
        await sampler;
      }

      expect(seen).toBeGreaterThan(1);
      // The jobs had database sessions, and each was a session of prb_app.
      expect(sessions.length).toBeGreaterThan(0);
      for (const session of sessions) expect(session).toMatchObject({ usename: 'prb_app' });

      // After the jobs, no session of prb_app stays open.
      await waitFor(
        async () => ((await others()).some((s) => s.usename === 'prb_app') ? undefined : true),
        'no prb_app session',
        5000,
        50,
      );
    } finally {
      await admin.end();
    }

    const { centralDatabaseUrl, ...otherSettings } = setup_.config;
    expect(centralDatabaseUrl).toContain(APP_PASSWORD);
    expect(JSON.stringify(otherSettings)).not.toContain(APP_PASSWORD);
    const all = JSON.stringify(setup_.config);
    for (const login of ['prb_migrator', 'prb_owner', 'prb_read']) {
      expect(all).not.toContain(login);
    }
    // The superuser of the test server (its name and password can be short words: only as the
    // login of a URL).
    expect(all).not.toContain(`//${adminUser}:`);
    expect(all).not.toContain(`:${adminPassword}@`);
  });

  it('TC-R1-04-68 a wrong job fails with unknown_job, and no failed job shows a secret', async () => {
    await stateBF();
    await addFailTrigger();
    const setup_ = await setup();

    const wrong = [
      await failJob(setup_, STATISTICS, COPY),
      await failJob(setup_, COPY, 'x'),
      await failJob(setup_, STATISTICS, 'x'),
      await failJob(setup_, REBUILD, 'x'),
    ];
    for (const job of wrong) expect(job.failedReason, job.name).toBe('unknown_job');
    // The failed jobs of TC-R1-04-33 (worker) and TC-R1-04-62, made again.
    const others = [
      await failJob(setup_, COPY),
      await failJob(setup_, REBUILD, REBUILD, { driveCode: 'x; drop' }),
      await failJob(setup_, REBUILD, REBUILD, { driveCode: 'drive_a', extra: 1 }),
    ];
    expect(others.map((job) => job.failedReason)).toEqual([
      'drives_failed',
      'invalid_drive_code',
      'invalid_job_data',
    ]);

    const stored = [...wrong, ...others].flatMap((job) => [
      job.failedReason,
      ...(job.stacktrace ?? []),
    ]);
    for (const text of stored) {
      for (const secret of ['postgres://', APP_PASSWORD, world.host]) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('TC-R1-04-69 (worker) the job results and the log lines have no personal value', async () => {
    await stateBF();
    const setup_ = await setup();

    const results = [
      await runJob(setup_, COPY),
      await runJob(setup_, STATISTICS),
      await runJob(setup_, REBUILD),
    ];

    expect(entriesOf(results[0]).map((e) => e.processed)).toEqual([6, 2]);
    expect(setup_.log.lines.length).toBeGreaterThan(0);
    const texts = [setup_.log.text, ...results.map((result) => JSON.stringify(result))];
    for (const text of texts) {
      for (const value of [APP_PASSWORD, 'postgres://', 'A-000', 'cand-000']) {
        expect(text).not.toContain(value);
      }
    }
  });
});
