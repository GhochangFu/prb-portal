// The runtime of the staff accounts (R1-07): 1 pool to prb_central with the login prb_admin, 1 Redis
// client, the password hasher, the HMAC key of the recovery codes, the session store, the pending
// logins, the login limit of the password (R1-46: a delay per account and IP address and an account
// lock, prefix staff:lim:) and its metric counters, the trusted devices (R1-70, prefix staff:trust:),
// the tries of the second factor, the IP limit of the login and the last accepted TOTP steps. It has the shape of the runtime of the candidate accounts
// (apps/api/src/account/account.runtime.ts). R1-45: 1 Redis client for the queue `notification`
// (REDIS_QUEUE_URL), the notifier, the OTP service of the staff password reset (the staff recipient
// directory) and the 2 limit sets of the reset (prefixes staff:reset:req: and staff:reset:ver:).
// The group never sends a message: the worker sends.
import type { OnModuleDestroy } from '@nestjs/common';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import {
  createNotifier,
  createOtpService,
  openNotificationQueue,
  type Notifier,
  type OtpConfig,
  type OtpService,
} from '@prb/notify';
import {
  STAFF_LOGIN_LIMIT_PREFIX,
  STAFF_LOGIN_TRUST_PREFIX,
  STAFF_RESET_REQUEST_PREFIX,
  STAFF_RESET_VERIFY_PREFIX,
  createStaffPasswordHasher,
  recoveryCodeKey,
  type StaffConfig,
  type StaffPasswordHasher,
} from '@prb/staff';
import { traceRedis, type Telemetry } from '@prb/telemetry';
import type { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import { createLoginLimit, type LoginLimit } from '../common/login-limit/login-limit.store.js';
import { createLoginMetrics, type LoginMetrics } from '../common/login-limit/login-metrics.js';
import { createLoginTrust, type LoginTrust } from '../common/login-trust/login-trust.store.js';
import { createStaffRecipientDirectory } from './password-reset/staff-directory.js';
import { createStaffAttempts, type StaffAttempts } from './session/attempts.store.js';
import { createStaffIpLimit, type StaffIpLimit } from './session/ip-limit.store.js';
import { createPendingStore, type PendingStore } from './session/pending.store.js';
import { createRecentFactorStore, type RecentFactorStore } from './session/recent-factor.store.js';
import { createStaffSessionStore, type StaffSessionStore } from './session/staff-session.store.js';
import { createTotpStepStore, type TotpStepStore } from './session/totp-step.store.js';

export const STAFF_POOL_MAX = 10;

export interface StaffAppOptions {
  now?: () => Date; // the clock of the staff services
  // Wraps the hash functions (a test counts the calls).
  hasher?: (inner: StaffPasswordHasher) => StaffPasswordHasher;
  // The telemetry handle of the group (R1-40): the spans of the queue `notification`.
  telemetry?: Telemetry;
  // Wraps the notifier (R1-45: a test or the e2e services record the jobs).
  notifier?: (inner: Notifier) => Notifier;
  // The statement limits of the audit log view (R1-28 gate); a test lowers them.
  auditTimeouts?: AuditTimeouts;
}

// readMs: each statement of the audit read pools; exportMs: each statement of an export.
export interface AuditTimeouts {
  readMs: number;
  exportMs: number;
}

export interface StaffRuntime {
  config: StaffConfig;
  now: () => Date;
  db: Kysely<unknown>; // prb_central as prb_admin
  redis: Redis;
  queueRedis: Redis; // the Redis of the queue (REDIS_QUEUE_URL, R1-45)
  hasher: StaffPasswordHasher;
  recoveryKey: Buffer; // recoveryCodeKey(config.totpKey)
  sessions: StaffSessionStore;
  pending: PendingStore;
  loginLimit: LoginLimit; // the wrong passwords of step 1 and of the change of password
  loginMetrics: LoginMetrics;
  loginTrust: LoginTrust; // the trusted devices of R1-70 (prefix staff:trust:)
  secondFactorTries: StaffAttempts;
  ipLimit: StaffIpLimit;
  totpSteps: TotpStepStore;
  recentFactor: RecentFactorStore; // R1-105: the time of the second factor of each session
  // R1-45: the OTP settings, the notifier of the queue `notification`, the OTP service of the staff
  // password reset (directory: the staff accounts that can reset) and the 2 limit sets of the reset
  // (the values of the login limit, STAFF_LOGIN_*).
  otpConfig: OtpConfig;
  notifier: Notifier;
  otp: OtpService;
  resetRequestLimit: LoginLimit; // prefix staff:reset:req:
  resetVerifyLimit: LoginLimit; // prefix staff:reset:ver:
  // R1-28 (planner decision D2): a new pool with the login of the central URL. null: the central
  // database; else the server and the database of a drive_database row. The caller closes it. The
  // URL and the password stay in the runtime. statementTimeoutMs: the statement timeout of each
  // connection of the pool (none when not given).
  openPool(
    target: PoolTarget | null,
    poolMax: number,
    statementTimeoutMs?: number,
  ): Kysely<unknown>;
  // The statement limits of the audit log view given to the app (undefined: the defaults of the
  // audit view module).
  auditTimeouts?: AuditTimeouts;
}

export interface PoolTarget {
  host: string;
  port: number;
  database: string;
}

// The connections of the group (the settings of all services).
export interface StaffConnections {
  centralDatabaseUrl: string;
  redisUrl: string;
  redisQueueUrl: string;
}

// A Redis command that does not get an answer fails after 2 seconds (as in apps/otp).
const COMMAND_TIMEOUT_MS = 2000;

// BullMQ waits without a time limit for a client that is not ready (for example with a wrong
// password of the queue Redis). The add fails after the command time limit (as in the runtime of
// the candidate accounts).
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

// Opens the runtime. The pool and the Redis clients connect at their first use: the start does not
// wait for PostgreSQL or Redis. onModuleDestroy closes the queue, the 2 Redis clients and the pool.
export async function openStaffRuntime(
  config: StaffConfig,
  otp: OtpConfig,
  connections: StaffConnections,
  options: StaffAppOptions = {},
): Promise<StaffRuntime & OnModuleDestroy> {
  const now = options.now ?? (() => new Date());
  const inner = await createStaffPasswordHasher(config.argon2);
  const hasher = options.hasher === undefined ? inner : options.hasher(inner);
  const central = parseConnectionUrl(connections.centralDatabaseUrl);
  const db = openDatabase<unknown>(central, STAFF_POOL_MAX);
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
  // The queue opens at the first job: a start of the group writes no key to the queue Redis
  // (TC-R1-39-21). Most requests of the group send no message.
  let queue: Queue | undefined;
  const queueOf = (): Queue => {
    if (queue === undefined) {
      queue = openNotificationQueue({
        connection: queueRedis,
        ...(bullmq === undefined ? {} : { telemetry: bullmq }),
      });
      queue.on('error', ignore);
    }
    return queue;
  };
  const innerNotifier = createNotifier({
    queue: {
      add: (name, data, jobOptions) =>
        withTimeout(queueOf().add(name, data, jobOptions), COMMAND_TIMEOUT_MS),
    },
    jobKey: otp.notifyJobKey,
    attempts: otp.attempts,
    backoffMs: otp.backoffMs,
    now,
  });
  const notifier = options.notifier?.(innerNotifier) ?? innerNotifier;
  const hmacKey = config.sessionHmacKey;
  // The login limit and the 2 limit sets of the reset have the same values (STAFF_LOGIN_*).
  const limit = (
    prefix:
      | typeof STAFF_LOGIN_LIMIT_PREFIX
      | typeof STAFF_RESET_REQUEST_PREFIX
      | typeof STAFF_RESET_VERIFY_PREFIX,
  ): LoginLimit =>
    createLoginLimit({
      redis,
      hmacKey,
      prefix,
      maxFailures: config.loginMaxFailures,
      delayBaseSeconds: config.loginDelayBaseSeconds,
      lockSeconds: config.loginLockSeconds,
      accountMaxFailures: config.loginAccountMaxFailures,
      accountLockSeconds: config.loginAccountLockSeconds,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    });
  const tries = (prefix: 'staff:try:2f:'): StaffAttempts =>
    createStaffAttempts({
      redis,
      hmacKey,
      prefix,
      maxFailures: config.loginMaxFailures,
      lockSeconds: config.loginLockSeconds,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    });
  return {
    config,
    now,
    db,
    redis,
    queueRedis,
    hasher,
    recoveryKey: recoveryCodeKey(config.totpKey),
    sessions: createStaffSessionStore({
      redis,
      hmacKey,
      idleSeconds: config.sessionIdleSeconds,
      absoluteSeconds: config.sessionAbsoluteSeconds,
      now,
    }),
    pending: createPendingStore({ redis, hmacKey, pendingSeconds: config.pendingSeconds, now }),
    loginLimit: limit(STAFF_LOGIN_LIMIT_PREFIX),
    loginMetrics: createLoginMetrics(options.telemetry, 'staff'),
    loginTrust: createLoginTrust({
      redis,
      hmacKey,
      prefix: STAFF_LOGIN_TRUST_PREFIX,
      lifeSeconds: config.loginTrustSeconds,
      maxDevices: config.loginTrustMaxDevices,
      maxFailures: config.loginMaxFailures,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    }),
    secondFactorTries: tries('staff:try:2f:'),
    ipLimit: createStaffIpLimit({
      redis,
      hmacKey,
      limit: config.loginIpLimit,
      windowSeconds: config.loginIpWindowSeconds,
      now,
    }),
    totpSteps: createTotpStepStore({ redis, hmacKey }),
    recentFactor: createRecentFactorStore({ redis, hmacKey, now }),
    otpConfig: otp,
    notifier,
    otp: createOtpService({
      redis,
      config: otp,
      notifier,
      now,
      directory: createStaffRecipientDirectory(db),
    }),
    resetRequestLimit: limit(STAFF_RESET_REQUEST_PREFIX),
    resetVerifyLimit: limit(STAFF_RESET_VERIFY_PREFIX),
    openPool(target, poolMax, statementTimeoutMs) {
      const { host, port, database } = target ?? central;
      return openDatabase<unknown>(
        { ...central, host, port, database },
        poolMax,
        statementTimeoutMs === undefined ? {} : { statementTimeoutMs },
      );
    },
    ...(options.auditTimeouts === undefined ? {} : { auditTimeouts: options.auditTimeouts }),
    async onModuleDestroy() {
      try {
        await queue?.close();
      } finally {
        try {
          queueRedis.disconnect();
          redis.disconnect();
        } finally {
          await db.destroy();
        }
      }
    },
  };
}
