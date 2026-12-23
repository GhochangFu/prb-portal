// The world of the OTP service tests: an own Redis for each test file (FLUSHALL before each test),
// the settings S0 with new keys, a fake clock at T0, the directory D and a real BullMQ queue with a
// new prefix for each test.
import { createHmac, randomUUID } from 'node:crypto';
import { dumpRedis, notifyTestEnv, startOwnRedis } from '@prb/testing';
import type { NotifyTestEnv, OwnRedis } from '@prb/testing';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import {
  NOTIFICATION_QUEUE,
  createNotifier,
  createOtpService,
  decryptJobPayload,
  ipLimitKey,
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
// The IPv4-mapped form of IPA, and 3 IPv6 addresses: IP6A and IP6B are in 1 /64, IP6C is not.
export const IPM = '::ffff:203.0.113.7';
export const IP6A = '2001:db8:1:2::1';
export const IP6B = '2001:db8:1:2:ffff:ffff:ffff:ffff';
export const IP6C = '2001:db8:1:3::1';

// The form of a key name of the IP limit (R1-71): the kind, the keyed hash and the window.
export const KEYRE = /^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/;
// The texts of an IP address in clear that no key name and no value can have (R1-71).
export const CLEAR = ['203.0.113.7', '203.0.113.8', '198.51.100.', '2001:db8', '::/64', '::ffff:'];

export function expectNoClear(text: string): void {
  for (const value of CLEAR) expect(text).not.toContain(value);
}

// The expected key name of the IP limit: the hash H(k, x) of the IP limit key x, computed here
// with createHmac (not with the code under test).
export function ipCounterKey(
  hmacKey: string,
  kind: 'req' | 'verify',
  ip: string,
  window: number,
): string {
  const hash = createHmac('sha256', hmacKey)
    .update(`ip:${ipLimitKey(ip)}`)
    .digest('hex');
  return `otp:ip:${kind}:${hash}:${String(window)}`;
}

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
  // The clock of the service, for another service on the same clock.
  now(): Date;
  // A new service on the same Redis, queue and clock, with another directory.
  serviceWith(directory: RecipientDirectory): OtpService;
  // New settings (S0 with the changes), with a new notifier and a new service on the same Redis,
  // queue and clock, with the directory D.
  configure(changes: Record<string, string>): void;
  // A new service with the settings S0 and the changes, and a new notifier, on the same Redis,
  // queue and clock, with the directory D. It does not replace service.
  serviceWithEnv(changes: Record<string, string>): OtpService;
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
    const serviceOf = (settings: OtpConfig, directory: RecipientDirectory) => {
      const notifier = createNotifier({
        queue,
        jobKey: settings.notifyJobKey,
        attempts: settings.attempts,
        backoffMs: settings.backoffMs,
        now,
      });
      return createOtpService({ redis, config: settings, notifier, directory, now });
    };
    const serviceWith = (directory: RecipientDirectory) => serviceOf(config, directory);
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
      now,
      serviceWith,
      configure(changes) {
        config = loadOtpConfig({ NODE_ENV: 'test', ...env, ...changes });
        w.config = config;
        w.service = serviceWith(directoryD());
      },
      serviceWithEnv(changes) {
        const settings = loadOtpConfig({ NODE_ENV: 'test', ...env, ...changes });
        return serviceOf(settings, directoryD());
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
