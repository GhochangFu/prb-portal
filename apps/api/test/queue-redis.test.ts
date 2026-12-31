// R1-39: the full service set on 2 Redis servers (design §15). The OTP service O and the candidate
// group C add their jobs on the Redis of REDIS_QUEUE_URL (RQ), and the real worker W takes them
// there. The OTP state, the bot check, the sessions, the login limits and the drafts stay on the
// Redis of REDIS_URL (RA). A paused or stopped RQ does not slow or stop a login. The apps use the
// real clock.
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { createS3AuditStore, type AuditStore } from '@prb/audit';
import {
  TransientSendError,
  normalizeRecipient,
  otpCooldownKey,
  otpStateKey,
  recipientHash,
  type Channel,
} from '@prb/notify';
import { startObjectStore, startOwnRedis, type OwnRedis } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  A1,
  ACCOUNT,
  CODE_PATTERN,
  OTP_REQUEST,
  OTP_VERIFY,
  SESSION,
  sessionTokenOf,
  SESSION_COOKIE,
  expectError,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { KEYRE } from './otp-ip-keys-world.js';
import { startRealWorker, startStaffApp, type RealWorker } from './queue-redis-world.js';

const RESET_OTP = '/candidate/v1/password-reset/otp';
const REG_START = '/candidate/v1/registration/start';
const MOB = '9876543210';
const MOB2 = '9123456780';
const WAIT_MS = 10_000;

// The 6 job schedulers of the worker: [queue, job name] (TC-R1-39-16).
const SCHEDULED: [string, string][] = [
  ['audit', 'audit-daily-copy'],
  ['audit', 'audit-chain-check'],
  ['audit-link', 'audit-link'],
  ['audit-anchor', 'audit-anchor'],
  ['summary-copy', 'summary-copy'],
  ['drive-statistics', 'drive-statistics'],
];
// The key prefixes of the Redis of REDIS_URL (TC-R1-39-22).
const RA_PREFIXES = [
  'otp:',
  'bot:',
  'sess:',
  'login:',
  'reg:draft:',
  'contact:new:',
  'pwchange:',
  'staff:',
];

function hashOf(w: AccountWorld, channel: Channel, recipient: string): string {
  return recipientHash(w.env.OTP_HMAC_KEY ?? '', channel, normalizeRecipient(channel, recipient));
}

async function until(check: () => Promise<boolean> | boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`${what}: not true after ${String(ms)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// All keys of a Redis (SCAN).
async function scanAll(client: Redis): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, found] = await client.scan(cursor, 'COUNT', 1000);
    cursor = next;
    keys.push(...found);
  } while (cursor !== '0');
  return keys.sort();
}

// The job hashes of the queue `notification` of the test: <P>:notification:<uuid>.
// A job ID (UUID) after the prefix <P>:notification:.
const JOB_ID = /^[0-9a-f-]{36}$/;

async function jobKeys(w: AccountWorld, client: Redis): Promise<string[]> {
  const prefix = `${w.queuePrefix}:notification:`;
  return (await client.keys(`${prefix}*`)).filter((key) => JOB_ID.test(key.slice(prefix.length)));
}

// The steps of TC-R1-39-19 on O, with W running: the request, the SMS, the verify. `jobs` is the
// Redis that must hold the job (RQ, or RA with 1 Redis).
async function otpSteps(w: AccountWorld, jobs: Redis): Promise<void> {
  const o = await w.o();
  const target = { purpose: 'registration', channel: 'sms', recipient: MOB } as const;
  const before = w.fs.sent.length;
  const requested = await o.send('post', OTP_REQUEST, { body: target });
  expect(requested.status).toBe(202);
  const keys = await jobKeys(w, jobs);
  expect(keys).toHaveLength(1);
  const jobKey = keys[0] ?? '';
  const data = JSON.parse((await jobs.hget(jobKey, 'data')) ?? 'null') as Record<string, unknown>;
  expect(Object.keys(data).sort()).toEqual(['enc', 'v']);
  expect(data.v).toBe(1);
  const h = hashOf(w, 'sms', MOB);
  const ra = w.redis;
  expect(await ra.exists(otpStateKey('registration', h), otpCooldownKey('registration', h))).toBe(
    2,
  );
  expect(await ra.keys(`otp:rcpt:${h}:*`)).not.toEqual([]);
  expect(await ra.keys('otp:ip:req:*')).not.toEqual([]);
  for (const key of await ra.keys('otp:ip:*')) expect(key).toMatch(KEYRE);
  expect(await ra.keys('bot:*')).not.toEqual([]);

  await until(() => w.fs.sent.length > before, WAIT_MS, 'the SMS');
  const sent = w.fs.sent.slice(before).filter((m) => m.to === `+91${MOB}`);
  expect(sent).toHaveLength(1);
  const code = CODE_PATTERN.exec(sent[0]?.text ?? '')?.[1];
  if (code === undefined) throw new Error('no code in the SMS');

  const verified = await o.send('post', OTP_VERIFY, { body: { ...target, code } });
  expect(verified.status).toBe(200);
  expect(typeof (verified.body as { verificationToken?: unknown }).verificationToken).toBe(
    'string',
  );
  const jobId = jobKey.slice(`${w.queuePrefix}:notification:`.length);
  await until(
    async () => (await jobs.zscore(`${w.queuePrefix}:notification:completed`, jobId)) !== null,
    WAIT_MS,
    'the completed job',
  );
}

// The 4 steps of TC-R1-39-20 on C with the account A1.
async function candidateSteps(w: AccountWorld): Promise<void> {
  await w.seedA1();
  const c = await w.c();
  const rq = w.queueRedis;
  const ra = w.redis;

  const jobsBefore = (await jobKeys(w, rq)).length;
  const reset = await c.send('post', RESET_OTP, { body: { login: A1.mobile } });
  expect(reset.status).toBe(202);
  expect((await jobKeys(w, rq)).length).toBe(jobsBefore + 1);
  expect(await ra.exists(otpStateKey('password_reset', hashOf(w, 'sms', A1.mobile)))).toBe(1);

  const wrong = await c.send('post', SESSION, {
    body: { login: A1.mobile, password: `${A1.password}-wrong` },
  });
  expectError(wrong, 401, 'unauthorized');
  expect(await ra.keys('login:lim:*')).not.toEqual([]);

  const login = await c.send('post', SESSION, {
    body: { login: A1.mobile, password: A1.password },
  });
  expect(login.status).toBe(200);
  sessionTokenOf(login);
  // A login writes no sess:gen:<h>: only a change of all sessions (a password reset or change)
  // writes the generation (R1-06, owner review 2 M4). The test-case row names it; see the report.
  for (const pattern of ['sess:*', 'sess:acct:*']) {
    expect(await ra.keys(pattern), pattern).not.toEqual([]);
  }

  const verificationToken = await w.tok('registration', 'sms', MOB2, { direct: true });
  const start = await c.send('post', REG_START, {
    body: { name: 'Ananya Mondal', dateOfBirth: '2003-08-14', mobile: MOB2, verificationToken },
  });
  expect(start.status).toBe(201);
  expect(await ra.keys('reg:draft:*')).not.toEqual([]);

  for (const pattern of ['otp:*', 'sess:*', 'login:*', 'reg:*']) {
    expect(await rq.keys(pattern), pattern).toEqual([]);
  }
}

// TC-R1-39-21: the staff login on the admin group M. The keys of RQ do not change.
async function staffSteps(w: AccountWorld): Promise<void> {
  // The test queue of the world writes its meta hash on RQ after its start: wait for it first.
  await until(
    async () => (await w.queueRedis.exists(`${w.queuePrefix}:notification:meta`)) === 1,
    WAIT_MS,
    'the queue meta',
  );
  const before = await scanAll(w.queueRedis);
  const staff = await startStaffApp(w);
  try {
    const cookie = await staff.login();
    expect(cookie.startsWith('__Host-prb_staff=')).toBe(true);
    expect(await w.redis.keys('staff:sess:*')).not.toEqual([]);
    expect(await scanAll(w.queueRedis)).toEqual(before);
  } finally {
    await staff.close();
  }
}

describe('the full service set on 2 Redis servers (R1-39)', () => {
  const world = useAccountWorld({ queueRedis: 'own', realClock: true });
  const workers: RealWorker[] = [];

  async function startW(
    w: AccountWorld,
    changes: Record<string, string> = {},
    store?: AuditStore,
  ): Promise<RealWorker> {
    const started = await startRealWorker(w, changes, store);
    workers.push(started);
    return started;
  }

  afterAll(async () => {
    for (const started of workers.splice(0)) await started.worker.close();
  });

  async function closeWorkers(): Promise<void> {
    for (const started of workers.splice(0)) await started.worker.close();
  }

  it('TC-R1-39-19 an OTP job goes to the queue Redis and the OTP keys stay on REDIS_URL', async () => {
    const w = world();
    await startW(w);
    try {
      await otpSteps(w, w.queueRedis);
      expect(await w.redis.keys(`${w.queuePrefix}:*`)).toEqual([]);
      expect(await w.queueRedis.keys('otp:*')).toEqual([]);
      expect(await w.queueRedis.keys('bot:*')).toEqual([]);
    } finally {
      await closeWorkers();
    }
  });

  it('TC-R1-39-20 the candidate group adds jobs on the queue Redis and keeps its state on REDIS_URL', async () => {
    const w = world();
    await startW(w);
    try {
      await candidateSteps(w);
    } finally {
      await closeWorkers();
    }
  });

  it('TC-R1-39-21 the admin group keeps its sessions on REDIS_URL and adds no job', async () => {
    const w = world();
    await staffSteps(w);
  });

  it('TC-R1-39-22 the 2 Redis servers hold different keys', async () => {
    const w = world();
    const s3 = await startObjectStore();
    try {
      const bucket = 'prb-audit-t39';
      const root = new S3Client({
        endpoint: s3.endpoint,
        region: s3.region,
        credentials: s3.rootKeys,
        forcePathStyle: true,
      });
      await root.send(
        new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }),
      );
      root.destroy();
      const store = createS3AuditStore({
        bucket,
        endpoint: s3.endpoint,
        region: s3.region,
        accessKeyId: s3.workerKeys.accessKeyId,
        secretAccessKey: s3.workerKeys.secretAccessKey,
      });
      await startW(w, {}, store);
      await otpSteps(w, w.queueRedis);
      await candidateSteps(w);
      await staffSteps(w);

      // 1 run of each job of the 6 schedulers, on RQ. A job can complete or fail.
      for (const [name, job] of SCHEDULED) {
        const queue = new Queue(name, { connection: { url: w.rq.url }, prefix: w.queuePrefix });
        const events = new QueueEvents(name, {
          connection: { url: w.rq.url },
          prefix: w.queuePrefix,
        });
        try {
          await events.waitUntilReady();
          const added = await queue.add(job, {});
          await added.waitUntilFinished(events, 60_000).catch(() => undefined);
          expect(['completed', 'failed'], job).toContain(await added.getState());
        } finally {
          await events.close();
          await queue.close();
        }
      }

      const rqKeys = await scanAll(w.queueRedis);
      const raKeys = await scanAll(w.redis);
      expect(rqKeys.filter((key) => !key.startsWith(`${w.queuePrefix}:`))).toEqual([]);
      expect(raKeys.filter((key) => key.startsWith(`${w.queuePrefix}:`))).toEqual([]);
      expect(raKeys.filter((key) => !RA_PREFIXES.some((p) => key.startsWith(p)))).toEqual([]);
    } finally {
      await closeWorkers();
      await s3.stop();
    }
  }, 180_000);

  it('TC-R1-39-37 a retried job stays on the queue Redis', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '1000' });
    w.fs.failNext(1, () => new TransientSendError('x'));
    await startW(w);
    try {
      const o = await w.o();
      const res = await o.send('post', OTP_REQUEST, {
        body: { purpose: 'registration', channel: 'sms', recipient: MOB },
      });
      expect(res.status).toBe(202);
      const keys = await jobKeys(w, w.queueRedis);
      expect(keys).toHaveLength(1);
      const jobId = (keys[0] ?? '').slice(`${w.queuePrefix}:notification:`.length);
      const queue = new Queue('notification', {
        connection: { url: w.rq.url },
        prefix: w.queuePrefix,
      });
      try {
        await until(
          async () => (await (await queue.getJob(jobId))?.getState()) === 'completed',
          15_000,
          'the completed job',
        );
        expect((await queue.getJob(jobId))?.attemptsMade).toBe(2);
      } finally {
        await queue.close();
      }
      expect(w.fs.sent.filter((m) => m.to === `+91${MOB}`)).toHaveLength(1);
      expect(await w.redis.keys(`${w.queuePrefix}:*`)).toEqual([]);
    } finally {
      await closeWorkers();
    }
  });

  it('TC-R1-39-24 a paused queue Redis does not slow a login', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    await w.login(c, A1.mobile, A1.password);
    const sessionsBefore = await w.redis.keys('sess:*');

    // Another client sends the pause: the client of the world stays free for the next test.
    const pauser = new Redis(w.rq.url);
    try {
      await pauser.call('CLIENT', 'PAUSE', '3000', 'ALL');
      const started = Date.now();
      const res = await c.send('post', SESSION, {
        body: { login: A1.mobile, password: A1.password },
      });
      expect(Date.now() - started).toBeLessThan(1000);
      expect(res.status).toBe(200);
      sessionTokenOf(res);
      const sessionsAfter = await w.redis.keys('sess:*');
      expect(sessionsAfter.filter((key) => !sessionsBefore.includes(key))).not.toEqual([]);
    } finally {
      pauser.disconnect();
      // Wait for the end of the pause: the next test flushes RQ.
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  });

  it('TC-R1-39-27 a stopped queue Redis does not stop a login', async () => {
    const w = world();
    // The number has the year of the real clock.
    const { registrationNo } = await w.seedA1();
    const c: ApiApp = await w.c();
    await w.rq.stopServer();
    try {
      const started = Date.now();
      const res = await c.send('post', SESSION, {
        body: { login: A1.mobile, password: A1.password },
      });
      expect(Date.now() - started).toBeLessThan(1000);
      expect(res.status).toBe(200);
      const cookie = `${SESSION_COOKIE}=${sessionTokenOf(res)}`;
      const session = await c.send('get', SESSION, { cookie });
      expect(session.status).toBe(200);
      const account = await c.send('get', ACCOUNT, { cookie });
      expect(account.status).toBe(200);
      expect(account.text).toContain(registrationNo);
    } finally {
      await w.rq.startServer();
    }
  });
});

describe('the full service set with 1 Redis (R1-39)', () => {
  const world = useAccountWorld({ queueRedis: 'same', realClock: true });
  // A running Redis that no service uses.
  let unused: OwnRedis | undefined;
  let unusedClient: Redis | undefined;

  beforeAll(async () => {
    unused = await startOwnRedis();
    unusedClient = new Redis(unused.url);
  });

  afterAll(async () => {
    unusedClient?.disconnect();
    await unused?.stop();
  });

  it('TC-R1-39-23 with no REDIS_QUEUE_URL all keys are on REDIS_URL', async () => {
    const w = world();
    const started = await startRealWorker(w);
    try {
      await otpSteps(w, w.redis);
      expect(await w.redis.keys('otp:*')).not.toEqual([]);
      expect(await unusedClient?.dbsize()).toBe(0);
    } finally {
      await started.worker.close();
    }
  });
});
