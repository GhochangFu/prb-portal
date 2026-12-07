// The world of the OTP service tests: an own Redis for each test file (FLUSHALL before each test),
// the settings S0 with new keys, a fake clock at T0, the directory D and a real BullMQ queue with a
// new prefix for each test.
import { randomUUID } from 'node:crypto';
import { dumpRedis, notifyTestEnv, startOwnRedis } from '@prb/testing';
import type { NotifyTestEnv, OwnRedis } from '@prb/testing';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import {
  NOTIFICATION_QUEUE,
  createNotifier,
  createOtpService,
  decryptJobPayload,
  loadOtpConfig,
} from '../../src/index.js';
import type {
  Channel,
  JobPayload,
  OtpConfig,
  OtpService,
  RecipientDirectory,
} from '../../src/index.js';

export const T0 = Date.parse('2026-12-07T10:00:00.000Z');
export const IPA = '203.0.113.7';
export const IPB = '203.0.113.8';

// The directory D: accounts for 9876500001 and known@example.test only.
export function directoryD(): RecipientDirectory {
  const accounts = new Set(['sms:9876500001', 'email:known@example.test']);
  return {
    hasAccount(input: { channel: Channel; recipient: string }) {
      return Promise.resolve(accounts.has(`${input.channel}:${input.recipient}`));
    },
  };
}

export interface OtpWorld {
  env: NotifyTestEnv; // K1 is env.OTP_HMAC_KEY, J1 is env.NOTIFY_JOB_KEY
  config: OtpConfig;
  redis: Redis; // the client of the service
  queue: Queue;
  service: OtpService;
  // Sets the clock of the service to T0 + seconds.
  at(seconds: number): void;
  // A new service on the same Redis, queue and clock, with another directory.
  serviceWith(directory: RecipientDirectory): OtpService;
  // New settings (S0 with the changes), with a new notifier and a new service on the same Redis,
  // queue and clock, with the directory D.
  configure(changes: Record<string, string>): void;
  // The decrypted payloads of all jobs of the queue.
  payloads(): Promise<JobPayload[]>;
  // All keys of Redis that match the pattern.
  keys(pattern: string): Promise<string[]>;
  dump(): Promise<string>;
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useOtpWorld(): () => OtpWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let world: OtpWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    own = await startOwnRedis();
    admin = new Redis(own.url);
  });

  afterAll(async () => {
    admin?.disconnect();
    await own?.stop();
  });

  beforeEach(async () => {
    if (own === undefined || admin === undefined) throw new Error('no Redis');
    await admin.flushall();
    const env = notifyTestEnv();
    const redis = new Redis(own.url);
    const queue = new Queue(NOTIFICATION_QUEUE, {
      connection: { url: own.url },
      prefix: `test-${randomUUID()}`,
    });
    closers.push(
      () => queue.close(),
      () => redis.quit(),
    );
    let current = T0;
    const now = () => new Date(current);
    let config = loadOtpConfig({ NODE_ENV: 'test', ...env });
    const serviceWith = (directory: RecipientDirectory) => {
      const notifier = createNotifier({
        queue,
        jobKey: config.notifyJobKey,
        attempts: config.attempts,
        backoffMs: config.backoffMs,
        now,
      });
      return createOtpService({ redis, config, notifier, directory, now });
    };
    const client = admin;
    const w: OtpWorld = {
      env,
      config,
      redis,
      queue,
      service: serviceWith(directoryD()),
      at(seconds) {
        current = T0 + seconds * 1000;
      },
      serviceWith,
      configure(changes) {
        config = loadOtpConfig({ NODE_ENV: 'test', ...env, ...changes });
        w.config = config;
        w.service = serviceWith(directoryD());
      },
      async payloads() {
        const jobs = await queue.getJobs();
        return jobs.map((job) => decryptJobPayload(config.notifyJobKey, String(job.id), job.data));
      },
      async keys(pattern) {
        return (await client.keys(pattern)).sort();
      },
      dump: () => dumpRedis(client),
    };
    world = w;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the OTP world runs only in a test');
    return world;
  };
}
