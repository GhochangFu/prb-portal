// The runtime of the staff accounts (R1-07): 1 pool to prb_central with the login prb_app, 1 Redis
// client, the password hasher, the HMAC key of the recovery codes, the session store, the pending
// logins, the login limit of the password (R1-46: a delay per account and IP address and an account
// lock, prefix staff:lim:) and its metric counters, the trusted devices (R1-70, prefix staff:trust:),
// the tries of the second factor, the IP limit of the login and the last accepted TOTP steps. It has the shape of the runtime of the candidate accounts
// (apps/api/src/account/account.runtime.ts), with no queue: the admin group sends no message.
import type { OnModuleDestroy } from '@nestjs/common';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import {
  STAFF_LOGIN_LIMIT_PREFIX,
  STAFF_LOGIN_TRUST_PREFIX,
  createStaffPasswordHasher,
  recoveryCodeKey,
  type StaffConfig,
  type StaffPasswordHasher,
} from '@prb/staff';
import { traceRedis, type Telemetry } from '@prb/telemetry';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import { createLoginLimit, type LoginLimit } from '../common/login-limit/login-limit.store.js';
import { createLoginMetrics, type LoginMetrics } from '../common/login-limit/login-metrics.js';
import { createLoginTrust, type LoginTrust } from '../common/login-trust/login-trust.store.js';
import { createStaffAttempts, type StaffAttempts } from './session/attempts.store.js';
import { createStaffIpLimit, type StaffIpLimit } from './session/ip-limit.store.js';
import { createPendingStore, type PendingStore } from './session/pending.store.js';
import { createStaffSessionStore, type StaffSessionStore } from './session/staff-session.store.js';
import { createTotpStepStore, type TotpStepStore } from './session/totp-step.store.js';

export const STAFF_POOL_MAX = 10;

export interface StaffAppOptions {
  now?: () => Date; // the clock of the staff services
  // Wraps the hash functions (a test counts the calls).
  hasher?: (inner: StaffPasswordHasher) => StaffPasswordHasher;
  // The telemetry handle of the group (R1-40). The runtime has no queue: the spans of Redis and
  // PostgreSQL need only the context of the request.
  telemetry?: Telemetry;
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
  db: Kysely<unknown>; // prb_central as prb_app
  redis: Redis;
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
}

// A Redis command that does not get an answer fails after 2 seconds (as in apps/otp).
const COMMAND_TIMEOUT_MS = 2000;

function ignore(): void {
  // The health check reports a lost Redis. A command that fails gives its error to the route.
}

// Opens the runtime. The pool and the Redis client connect at their first use: the start does not
// wait for PostgreSQL or Redis. onModuleDestroy closes Redis and the pool.
export async function openStaffRuntime(
  config: StaffConfig,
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
  const hmacKey = config.sessionHmacKey;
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
    loginLimit: createLoginLimit({
      redis,
      hmacKey,
      prefix: STAFF_LOGIN_LIMIT_PREFIX,
      maxFailures: config.loginMaxFailures,
      delayBaseSeconds: config.loginDelayBaseSeconds,
      lockSeconds: config.loginLockSeconds,
      accountMaxFailures: config.loginAccountMaxFailures,
      accountLockSeconds: config.loginAccountLockSeconds,
      windowSeconds: config.loginFailureWindowSeconds,
      now,
    }),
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
        redis.disconnect();
      } finally {
        await db.destroy();
      }
    },
  };
}
