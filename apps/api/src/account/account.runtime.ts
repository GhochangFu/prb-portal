// The runtime of the candidate accounts (R1-06): 1 pool to prb_central with the login prb_app, 1
// Redis client for the state (REDIS_URL), 1 Redis client for the queue `notification` (the Redis of
// REDIS_QUEUE_URL, R1-39), the notifier and the OTP services of @prb/notify on the same Redis and
// keys as apps/otp (owner answer Q1), the gate of the bot check, the password hasher,
// the session store, the login limit and its metrics (R1-46), the trusted devices (R1-70), the
// registration drafts, the limit of new contact values, the day limit of the password change and the
// limit of the public list of the drives (R1-97).
// The group never sends a message: the worker sends (owner decision O2).
import { randomBytes } from 'node:crypto';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  createStoreRecipientDirectory,
  hashPassword,
  needsRehash,
  verifyPassword,
  type Argon2Params,
} from '@prb/accounts';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { createBotCheckGate, type BotCheckGate } from '@prb/bot-check';
import {
  createEmptyRecipientDirectory,
  createNotifier,
  createOtpService,
  openNotificationQueue,
  type Notifier,
  type OtpService,
} from '@prb/notify';
import { traceRedis, type BullmqTelemetry, type Telemetry } from '@prb/telemetry';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import { createIpWindowLimit, type IpWindowLimit } from '../common/ip-window-limit.js';
import { createLoginLimit, type LoginLimit } from '../common/login-limit/login-limit.store.js';
import { createLoginMetrics, type LoginMetrics } from '../common/login-limit/login-metrics.js';
import { createLoginTrust, type LoginTrust } from '../common/login-trust/login-trust.store.js';
import type { CandidateConfig } from '../config.js';
import {
  createContactValueLimit,
  type ContactValueLimit,
} from './contact-change/contact-limit.store.js';
import {
  createPasswordChangeLimit,
  type PasswordChangeLimit,
} from './password/password-limit.store.js';
import { createDraftStore, type DraftStore } from './registration/draft.store.js';
import { createSessionStore, type SessionStore } from './session/session.store.js';

export const ACCOUNT_POOL_MAX = 10;

export interface AccountAppOptions {
  now?: () => Date; // the clock of the account services
  queuePrefix?: string; // the BullMQ prefix
  // Wraps the hash functions (a test counts the calls).
  hasher?: (inner: PasswordHasher) => PasswordHasher;
  // The telemetry handle of the group (R1-40): the spans of the queue `notification`.
  telemetry?: Telemetry;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>; // hashPassword with the settings
  verify(stored: string, password: string): Promise<boolean>;
  needsRehash(stored: string): boolean;
  dummyHash: string; // made 1 time at the start with the settings; for an unknown login
}

export interface AccountRuntime {
  config: CandidateConfig;
  now: () => Date;
  db: Kysely<unknown>; // prb_central as prb_app
  redis: Redis; // the Redis of REDIS_URL
  queueRedis: Redis; // the Redis of the queue (REDIS_QUEUE_URL)
  // The BullMQ options of the queue `notification` (the prefix and the telemetry adapter), for
  // the other queues of the group (R1-15 planner decision P9).
  readonly queue: { prefix?: string; telemetry?: BullmqTelemetry };
  otp: OtpService; // directory: the accounts of the store
  otpDecoy: OtpService; // directory: the empty directory (planner decision P8)
  notifier: Notifier;
  botCheck: BotCheckGate;
  hasher: PasswordHasher;
  sessions: SessionStore;
  loginLimit: LoginLimit; // the login limit of R1-46 (prefix login:lim:)
  loginMetrics: LoginMetrics; // the counters prb.login.* with the group candidate
  loginTrust: LoginTrust; // the trusted devices of R1-70 (prefix login:trust:)
  drafts: DraftStore; // the registration drafts
  contactValues: ContactValueLimit; // the new values of a contact change (owner answer Q18)
  passwordChanges: PasswordChangeLimit; // the password changes of a day (owner review 2 I1)
  publicDrivesLimit: IpWindowLimit; // the public list of the drives (R1-97, prefix public:drives:ip:)
}

// The connections of the group (the settings of all services).
export interface AccountConnections {
  centralDatabaseUrl: string;
  redisUrl: string;
  redisQueueUrl: string;
}

// A Redis command that does not get an answer fails after 2 seconds (as in apps/otp).
const COMMAND_TIMEOUT_MS = 2000;
const DUMMY_PASSWORD_BYTES = 32;
// The fixed window of PUBLIC_DRIVES_IP_LIMIT (R1-97).
const PUBLIC_DRIVES_WINDOW_SECONDS = 60;

// BullMQ waits without a time limit for a client that is not ready (for example with a wrong
// password of the queue Redis). The add fails after the command time limit (as in apps/otp).
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('the queue Redis does not answer'));
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

function ignore(): void {
  // The health check reports a lost Redis. A command that fails gives its error to the route.
}

// The hasher with the Argon2id settings. The dummy hash is the hash of a random password that
// nobody knows: a login with no account verifies it, so the work is the same as for an account.
async function createPasswordHasher(params: Argon2Params): Promise<PasswordHasher> {
  const dummyHash = await hashPassword(
    randomBytes(DUMMY_PASSWORD_BYTES).toString('base64url'),
    params,
  );
  return {
    hash: (password) => hashPassword(password, params),
    verify: (stored, password) => verifyPassword(stored, password),
    needsRehash: (stored) => needsRehash(stored, params),
    dummyHash,
  };
}

// Opens the runtime. The pool and the Redis client connect at their first use: the start does not
// wait for PostgreSQL or Redis. onModuleDestroy closes the queue, Redis and the pool.
export async function openAccountRuntime(
  config: CandidateConfig,
  connections: AccountConnections,
  options: AccountAppOptions = {},
): Promise<AccountRuntime & OnModuleDestroy> {
  const now = options.now ?? (() => new Date());
  const inner = await createPasswordHasher(config.argon2);
  const hasher = options.hasher === undefined ? inner : options.hasher(inner);
  const db = openDatabase<unknown>(
    parseConnectionUrl(connections.centralDatabaseUrl),
    ACCOUNT_POOL_MAX,
  );
  // The client spans of Redis (R1-40): the command name, never an argument.
  const redis = traceRedis(
    new Redis(connections.redisUrl, {
      maxRetriesPerRequest: 1,
      commandTimeout: COMMAND_TIMEOUT_MS,
    }),
  );
  redis.on('error', ignore);
  // The Redis of the queue (design §15): its own client with the same time limits.
  const queueRedis = new Redis(connections.redisQueueUrl, {
    maxRetriesPerRequest: 1,
    commandTimeout: COMMAND_TIMEOUT_MS,
  });
  queueRedis.on('error', ignore);
  // The PRODUCER spans of the queue (R1-40); undefined with telemetry off.
  const bullmq = options.telemetry?.bullmq();
  const queueOptions = {
    ...(options.queuePrefix === undefined ? {} : { prefix: options.queuePrefix }),
    ...(bullmq === undefined ? {} : { telemetry: bullmq }),
  };
  const queue = openNotificationQueue({ connection: queueRedis, ...queueOptions });
  queue.on('error', ignore);
  const notifier = createNotifier({
    queue: {
      add: (name, data, jobOptions) =>
        withTimeout(queue.add(name, data, jobOptions), COMMAND_TIMEOUT_MS),
    },
    jobKey: config.otp.notifyJobKey,
    attempts: config.otp.attempts,
    backoffMs: config.otp.backoffMs,
    now,
  });
  const otpDeps = { redis, config: config.otp, notifier, now };
  return {
    config,
    now,
    db,
    redis,
    queueRedis,
    queue: queueOptions,
    otp: createOtpService({ ...otpDeps, directory: createStoreRecipientDirectory(db) }),
    otpDecoy: createOtpService({ ...otpDeps, directory: createEmptyRecipientDirectory() }),
    notifier,
    botCheck: createBotCheckGate({ redis, config: config.botCheck, now }),
    hasher,
    sessions: createSessionStore({
      redis,
      hmacKey: config.sessionHmacKey,
      idleSeconds: config.sessionIdleSeconds,
      absoluteSeconds: config.sessionAbsoluteSeconds,
      now,
    }),
    loginLimit: createLoginLimit({
      redis,
      hmacKey: config.sessionHmacKey,
      prefix: 'login:lim:',
      maxFailures: config.loginMaxFailures,
      delayBaseSeconds: config.loginDelayBaseSeconds,
      lockSeconds: config.loginLockSeconds,
      accountMaxFailures: config.loginAccountMaxFailures,
      accountLockSeconds: config.loginAccountLockSeconds,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    }),
    loginMetrics: createLoginMetrics(options.telemetry, 'candidate'),
    loginTrust: createLoginTrust({
      redis,
      hmacKey: config.sessionHmacKey,
      prefix: 'login:trust:',
      lifeSeconds: config.loginTrustSeconds,
      maxDevices: config.loginTrustMaxDevices,
      maxFailures: config.loginMaxFailures,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    }),
    drafts: createDraftStore({
      redis,
      hmacKey: config.sessionHmacKey,
      ttlSeconds: config.registrationDraftTtlSeconds,
      now,
    }),
    contactValues: createContactValueLimit({ redis, hmacKey: config.sessionHmacKey, now }),
    passwordChanges: createPasswordChangeLimit({ redis, hmacKey: config.sessionHmacKey, now }),
    publicDrivesLimit: createIpWindowLimit({
      redis,
      hmacKey: config.sessionHmacKey,
      prefix: 'public:drives:ip:',
      command: 'publicDrivesIpTake',
      limit: config.publicDrivesIpLimit,
      windowSeconds: PUBLIC_DRIVES_WINDOW_SECONDS,
      now,
    }),
    async onModuleDestroy() {
      try {
        await queue.close();
      } finally {
        queueRedis.disconnect();
        redis.disconnect();
        await db.destroy();
      }
    },
  };
}
