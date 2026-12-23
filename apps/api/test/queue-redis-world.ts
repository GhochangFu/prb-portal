// A test support file (not a test) of R1-39: the full service set on 2 Redis servers. The world is
// useAccountWorld({ queueRedis: 'own' }) of account-world.ts (C and O with REDIS_URL = RA and
// REDIS_QUEUE_URL = RQ). This file adds the real worker W (startWorker of worker/app) with the
// worker environment of apps/worker/test/notify-world.ts and the 2 URLs, and an admin group app M
// with 1 enrolled super admin (the R1-07 seed of staff-world.ts) for the staff login.
import { randomUUID } from 'node:crypto';
import type { AuditStore } from '@prb/audit';
import { withAudit } from '@prb/audit';
import {
  createStaffPasswordHasher,
  enableTotp,
  encryptTotpSecret,
  insertStaffAccount,
  loadArgon2Params,
  setTotpSecret,
  updateStaffPassword,
} from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import request from 'supertest';
import { expect } from 'vitest';
import { loadWorkerConfig, startWorker, type RunningWorker } from 'worker/app';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { AccountWorld, ApiApp, Server } from './account-world.js';
import { LogCapture } from './helpers.js';
import { newSecret, stepOf, totpAt } from './staff-totp.js';

const CENTRAL = 'prb_central';
const CONSOLE_ORIGIN = 'https://console.prb.example.test';
const STAFF_SESSION = '/admin/v1/session';
const STAFF_SECOND_FACTOR = '/admin/v1/session/second-factor';
const PENDING_COOKIE = '__Host-prb_staff_pending';
const STAFF_COOKIE = '__Host-prb_staff';

export interface RealWorker {
  worker: RunningWorker;
  log: LogCapture;
}

// The worker environment of notify-world.ts (settings) with the keys of the world (the jobs of C
// and O are encrypted with NOTIFY_JOB_KEY of w.env), REDIS_URL = RA and REDIS_QUEUE_URL = RQ (no
// REDIS_QUEUE_URL when the world has 1 Redis).
export function workerEnv(
  w: AccountWorld,
  changes: Record<string, string> = {},
): Record<string, string> {
  return {
    ...w.env,
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: w.pg.appUrl,
    REDIS_URL: w.ra.url,
    ...(w.rq === w.ra ? {} : { REDIS_QUEUE_URL: w.rq.url }),
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...changes,
  };
}

// Starts the real worker W: the prefix of the world, no schedule, the clock and the fake adapters
// of the world. The caller closes it.
export async function startRealWorker(
  w: AccountWorld,
  changes: Record<string, string> = {},
  store?: AuditStore,
): Promise<RealWorker> {
  const log = new LogCapture();
  const worker = await startWorker(loadWorkerConfig(workerEnv(w, changes)), {
    prefix: w.queuePrefix,
    schedule: false,
    logStream: log,
    now: () => w.now(),
    smsAdapter: w.fs,
    emailAdapter: w.fe,
    ...(store === undefined ? {} : { store }),
  });
  return { worker, log };
}

export interface StaffApp {
  app: ApiApp;
  // The Cookie header text of the session cookie of a staff login of the super admin.
  login(): Promise<string>;
  close(): Promise<void>;
}

// The send function of the admin app (Origin of the console).
function staffSender(server: Server): ApiApp['send'] {
  return (method, path, options = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? '203.0.113.7')
      .set('User-Agent', 'prb-test/1.0');
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const origin = options.origin === undefined ? CONSOLE_ORIGIN : options.origin;
    if (origin !== null) call = call.set('Origin', origin);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

function tokenOf(res: request.Response, name: string): string | undefined {
  const value = res.headers['set-cookie'] as unknown;
  const list =
    typeof value === 'string' ? [value] : Array.isArray(value) ? (value as string[]) : [];
  for (const text of list) {
    // A fixed pattern on the text after `<name>=` (no pattern made from a variable).
    if (!text.startsWith(`${name}=`)) continue;
    const match = /^([A-Za-z0-9_-]+);/.exec(text.slice(name.length + 1));
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

// An admin group app M with REDIS_URL = RA and REDIS_QUEUE_URL = RQ, and 1 enrolled super admin
// (as SA1 of staff-world.ts, with the real clock). The account is removed by the next start of the
// world (no staff row stays: the caller deletes it in close()).
export async function startStaffApp(w: AccountWorld): Promise<StaffApp> {
  const staffEnv = adminTestEnv();
  const config = loadApiConfig({
    ...w.env,
    ...staffEnv,
    NODE_ENV: 'test',
    API_GROUP: 'admin',
    PORT: '3000',
    CENTRAL_DATABASE_URL: w.pg.adminGroupUrl,
    REDIS_URL: w.ra.url,
    ...(w.rq === w.ra ? {} : { REDIS_QUEUE_URL: w.rq.url }),
    LOG_LEVEL: 'info',
    TRUST_PROXY_HOPS: '1',
  });
  const logs = new LogCapture();
  const nest = await createApp(config, { logStream: logs });
  await nest.init();
  const server = nest.getHttpServer() as Server;
  const app: ApiApp = { app: nest, server, logs, send: staffSender(server) };

  // The seed of SA1 (staff-world.ts seedWith): a password, a 2FA secret, no grant.
  const password = testPassword('staff');
  const email = `sa-${randomUUID()}@prb.example.test`;
  const hasher = await createStaffPasswordHasher(loadArgon2Params({}));
  const passwordHash = await hasher.hash(password);
  const secret = newSecret();
  const totpKey = Buffer.from(staffEnv.STAFF_TOTP_KEY, 'base64');
  const id = randomUUID();
  const at = new Date();
  const db = w.pg.appDb(CENTRAL);
  await withAudit(
    db,
    {
      actorId: null,
      actorRole: 'system',
      action: 'test.seed',
      objectType: 'staff_account',
      ip: null,
      objectId: id,
    },
    async (trx) => {
      const made = await insertStaffAccount(trx, {
        id,
        email,
        name: 'RINA DAS',
        role: 'super_admin',
        passwordHash,
        firstPasswordExpiresAt: new Date(at.getTime() + 259_200_000),
        now: at,
      });
      await updateStaffPassword(trx, {
        id,
        passwordHash,
        expectedHash: made.passwordHash,
        mustChange: false,
        now: at,
      });
      const totpSecretEnc = encryptTotpSecret(totpKey, secret, id);
      await setTotpSecret(trx, { id, totpSecretEnc, now: at });
      await enableTotp(trx, { id, expectedSecretEnc: totpSecretEnc, now: at });
    },
  );

  return {
    app,
    async login() {
      const first = await app.send('post', STAFF_SESSION, { body: { email, password } });
      expect(first.status).toBe(200);
      const pending = tokenOf(first, PENDING_COOKIE);
      if (pending === undefined) throw new Error('no pending cookie');
      const second = await app.send('post', STAFF_SECOND_FACTOR, {
        body: { code: totpAt(secret, stepOf(Date.now())) },
        cookie: `${PENDING_COOKIE}=${pending}`,
      });
      expect(second.status).toBe(204);
      const token = tokenOf(second, STAFF_COOKIE);
      if (token === undefined) throw new Error('no staff session cookie');
      return `${STAFF_COOKIE}=${token}`;
    },
    async close() {
      await nest.close();
      await w.pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.staff_recovery_code');
        await c.query('delete from public.staff_permission_grant');
        await c.query('delete from public.staff_account');
      });
    },
  };
}
