// The duplicate check queue of the worker (R1-08): the job duplicate-check on the queue
// duplicate-check runs runDuplicateCheckJob of @prb/duplicates, each 5 s by its job scheduler.
// The check step is tested in packages/duplicates/test; these tests run it through Redis and the
// worker. Each test has a new BullMQ prefix (a new, empty queue) and state A of PostgreSQL.
import { randomBytes, randomUUID } from 'node:crypto';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const CENTRAL = 'prb_central';
const JOB = 'duplicate-check';
const JOB_TIMEOUT = 45_000;

// The candidates C3 and C4 of the test-case file (synthetic data).
const SEEDS = {
  C3: {
    name: 'SK. RAHAMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500002',
    father: 'ABDUL KARIM',
  },
  C4: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500003',
    father: 'ABDUL KARIM',
  },
} as const;
const PERSONAL = [
  ...Object.values(SEEDS).flatMap((seed) => [seed.name, seed.dateOfBirth, seed.mobile]),
  SEEDS.C3.father,
];

let redis: StartedService;
let world: AuditWorld;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  [redis, world] = await Promise.all([startRedis(), startAuditWorld()]);
});

beforeEach(async () => {
  await world.stateA();
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
  await Promise.all([redis.stop(), world.stop()]);
});

function workerEnv(): NodeJS.ProcessEnv {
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
  };
}

// A random text of the Argon2id form, made at run time. No password verifies it.
function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

// The account and the profile with the father and the mother (the trigger writes 1 work item), as the superuser
// with the test actor.
async function seed(name: keyof typeof SEEDS, number: number): Promise<string> {
  const row = SEEDS[name];
  const id = randomUUID();
  await withAdmin(world, CENTRAL, async (admin) => {
    await admin.query('begin');
    await admin.query(
      "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
    );
    await admin.query(
      'insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, now(), now(), now())',
      [
        id,
        `WBPRB26R${String(number).padStart(7, '0')}`,
        row.name,
        row.dateOfBirth,
        row.mobile,
        `c${row.mobile}@example.test`,
        fakeHash(),
      ],
    );
    await admin.query(
      "insert into candidate_profile (account_id, version, father_name, mother_name) values ($1, 1, $2, 'MITA MONDAL')",
      [id, row.father],
    );
    await admin.query('commit');
  });
  return id;
}

async function counts(): Promise<{ entries: number; pending: number }> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<{ entries: number; pending: number }>(
      'select (select count(*) from duplicate_entry)::int as entries, (select count(*) from duplicate_check_work where processed_at is null)::int as pending',
    );
    return result.rows[0] ?? { entries: -1, pending: -1 };
  });
}

interface Setup {
  queue: Queue;
  events: QueueEvents;
  log: LogCapture;
}

async function setup(schedule: boolean | 'default' = false): Promise<Setup> {
  const config = loadWorkerConfig(workerEnv());
  const prefix = `test-${randomUUID()}`;
  const log = new LogCapture();
  const options: WorkerOptions = {
    prefix,
    ...(schedule === 'default' ? {} : { schedule }),
    logStream: log,
  };
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(JOB, { connection, prefix });
  const events = new QueueEvents(JOB, { connection: { url: redis.url }, prefix });
  closers.push(
    () => connection.quit(),
    () => queue.close(),
    () => events.close(),
  );
  await events.waitUntilReady();
  const worker = await startWorker(config, options);
  closers.push(() => worker.close());
  return { queue, events, log };
}

const eventsOf = (log: LogCapture, event: string) =>
  log.parsed().filter((line) => line.event === event);

describe('the duplicate check job', () => {
  it('TC-R1-08-74 (worker) the worker runs the duplicate check for a work item', async () => {
    await seed('C3', 3);
    await seed('C4', 4);
    expect(QUEUES.duplicateCheck).toBe(JOB);
    const s = await setup();

    const job = await s.queue.add(JOB, {});
    const result: unknown = await job.waitUntilFinished(s.events, JOB_TIMEOUT);

    expect(result).toMatchObject({ processed: 2, entries: 1 });
    expect(await counts()).toStrictEqual({ entries: 1, pending: 0 });
  });

  it('TC-R1-08-74 (schedule) the worker registers the scheduler duplicate-check each 5 s', async () => {
    const scheduled = await setup('default');
    const schedulers = await scheduled.queue.getJobSchedulers();
    expect(schedulers.map((one) => [one.key, one.every])).toStrictEqual([[JOB, 5000]]);

    const none = await setup(false);
    expect(await none.queue.getJobSchedulers()).toStrictEqual([]);
  });

  it('TC-R1-08-23 (job) a failed item gives a log line with no personal data, and the job does not fail', async () => {
    await seed('C3', 3);
    // Only the work item of C4 is pending.
    await withAdmin(world, CENTRAL, async (admin) => {
      await admin.query('begin');
      await admin.query(
        "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
      );
      await admin.query('update duplicate_check_work set processed_at = now()');
      await admin.query('commit');
    });
    await seed('C4', 4);
    const s = await setup();
    await withAdmin(world, CENTRAL, (admin) =>
      admin.query('revoke insert on public.duplicate_entry from prb_app'),
    );
    try {
      const job = await s.queue.add(JOB, {});
      const result: unknown = await job.waitUntilFinished(s.events, JOB_TIMEOUT);
      expect(result).toMatchObject({ failed: 1 });
    } finally {
      await withAdmin(world, CENTRAL, (admin) =>
        admin.query('grant insert on public.duplicate_entry to prb_app'),
      );
    }

    const failed = eventsOf(s.log, 'duplicate_check_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      accountId: expect.any(String) as unknown,
      workId: expect.any(String) as unknown,
      errorCode: '42501',
    });
    for (const value of PERSONAL) expect(s.log.text).not.toContain(value);
    expect(eventsOf(s.log, 'duplicate_job_failed')).toHaveLength(0);
  });

  it('TC-R1-08-74 (unknown job) another job name on the queue fails with unknown_job', async () => {
    const s = await setup();

    const job = await s.queue.add('not-a-job', {});
    await expect(job.waitUntilFinished(s.events, JOB_TIMEOUT)).rejects.toThrow('unknown_job');

    // The QueueEvents event can come before the failed event of the worker writes its line.
    const deadline = Date.now() + 5000;
    while (eventsOf(s.log, 'duplicate_job_failed').length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const lines = eventsOf(s.log, 'duplicate_job_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ job: 'not-a-job' });
  });
});
