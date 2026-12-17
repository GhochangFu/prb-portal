// R1-68: the hold re-check queue of the worker: the job hold-check on the queue hold-check runs
// runHoldCheckJob of @prb/holds, each 5 s by its job scheduler. The step is tested in
// packages/holds/test; these tests run it through Redis and the worker. Each test has a new
// BullMQ prefix (a new, empty queue) and state A of PostgreSQL (prb_central, drive_a, drive_b).
import { randomBytes, randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { decideEntry, insertEntries, insertLink, pairOf } from '@prb/duplicates';
import { driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const JOB = 'hold-check';
const JOB_TIMEOUT = 45_000;
const T1 = new Date('2024-03-10T06:30:00.000Z');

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

// begin, the test actor, fn, commit (as the superuser).
async function asAdmin(database: string, fn: (admin: pg.Client) => Promise<unknown>) {
  await withAdmin(world, database, async (admin) => {
    await admin.query('begin');
    await admin.query(
      "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
    );
    await fn(admin);
    await admin.query('commit');
  });
}

// 1 candidate account (synthetic data) with 1 complete fee-0 application in drive_a.
async function seedAccount(n: number, submittedAt: Date): Promise<string> {
  const id = randomUUID();
  const no = String(n).padStart(7, '0');
  await asAdmin(CENTRAL, (admin) =>
    admin.query(
      "insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, 'ANANYA MONDAL', '2003-08-14', $3, $4, $5, now(), now(), now())",
      [id, `WBPRB26R${no}`, `98766${no.slice(2)}`, `h${no}@example.test`, fakeHash()],
    ),
  );
  await asAdmin(DRIVE, (admin) =>
    admin.query(
      'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, \'submitted\', 0, \'not_required\', 1, \'drive_a.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, $3::timestamptz)',
      [`TN24${String(n).padStart(6, '0')}`, id, submittedAt],
    ),
  );
  return id;
}

// 1 staff account and the confirmed link of the 2 accounts (the store of R1-08, as prb_app): the
// trigger hold_check_enqueue writes 2 work rows.
async function link(x: string, y: string): Promise<void> {
  const staff = randomUUID();
  await asAdmin(CENTRAL, (admin) =>
    admin.query(
      "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'super_admin', 'active', $3, false, now(), now())",
      [staff, `sa-${staff.slice(0, 8)}@prb.example.test`, fakeHash()],
    ),
  );
  const db = world.appDb(CENTRAL, 1);
  const entryId = randomUUID();
  const pair = pairOf(x, y);
  try {
    await withAudit(
      db,
      {
        actorId: 'test-seed',
        actorRole: 'system',
        action: 'test.seed',
        objectType: 'duplicate_entry',
        objectId: entryId,
        ip: null,
      },
      async (trx) => {
        await insertEntries(trx, {
          rows: [
            {
              id: entryId,
              ...pair,
              score: 95,
              fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
            },
          ],
          now: T1,
        });
        await decideEntry(trx, {
          id: entryId,
          decision: 'duplicate',
          decidedBy: staff,
          reason: 'Same person',
          now: T1,
        });
        await insertLink(trx, {
          id: randomUUID(),
          ...pair,
          entryId,
          linkedBy: staff,
          reason: 'Same person',
          now: T1,
        });
      },
    );
  } finally {
    await db.destroy();
  }
}

async function states(): Promise<string[]> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ state: string }>(
      'select state from application order by submitted_at, id',
    );
    return result.rows.map((row) => row.state);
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

describe('the hold check job', () => {
  it('TC-R1-68-33 (worker) the job hold-check runs runHoldCheckJob and gives its sums', async () => {
    const x = await seedAccount(1, T1);
    const y = await seedAccount(2, new Date(T1.getTime() + 60_000));
    await link(x, y);
    expect((QUEUES as Record<string, string>).holdCheck).toBe(JOB);
    const s = await setup();

    const job = await s.queue.add(JOB, {});
    const result: unknown = await job.waitUntilFinished(s.events, JOB_TIMEOUT);

    expect(result).toMatchObject({ processed: 2, failed: 0, held: 1 });
    expect(await states()).toEqual(['submitted', 'held']);
    expect(eventsOf(s.log, 'application_held')).toHaveLength(1);
    expect(s.log.text).not.toContain(x);
    expect(s.log.text).not.toContain(y);
  });

  it('TC-R1-68-33 (worker, schedule) the worker registers the scheduler hold-check each 5 s', async () => {
    const scheduled = await setup('default');
    const schedulers = await scheduled.queue.getJobSchedulers();
    expect(schedulers.map((one) => [one.key, one.every])).toStrictEqual([[JOB, 5000]]);

    const none = await setup(false);
    expect(await none.queue.getJobSchedulers()).toStrictEqual([]);
  });

  it('TC-R1-68-40 (worker) a job with another name fails with unknown_job, and a failed job writes hold_job_failed with no URL', async () => {
    const s = await setup();

    const job = await s.queue.add('not-a-job', {});
    await expect(job.waitUntilFinished(s.events, JOB_TIMEOUT)).rejects.toThrow('unknown_job');

    // The QueueEvents event can come before the failed event of the worker writes its line.
    const deadline = Date.now() + 5000;
    while (eventsOf(s.log, 'hold_job_failed').length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const lines = eventsOf(s.log, 'hold_job_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ job: 'not-a-job', errorName: 'Error' });
    expect(s.log.text).not.toContain(world.appUrl);
    expect(s.log.text).not.toContain('postgres://');
  });
});
