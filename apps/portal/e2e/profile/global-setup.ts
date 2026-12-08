// The global setup of the profile tests (planner decisions P16, P17). It starts, in the Playwright
// process: PostgreSQL of @prb/test-world with all central migrations (state A), a Redis of its
// own, the candidate group C (api/app) with the settings S2, the OTP service O (otp/app), the
// notification worker W with the fake SMS adapter and the memory e-mail adapter, and the proxy of
// the 1 origin. Each message of W is 1 JSON line in a file of a new temporary directory. The test
// workers get the URLs, the 2 Aadhaar key texts and the path of the message file in the values
// PRB_E2E_* of process.env. No value goes to a file of the repository.
import { appendFileSync, createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadBotCheckConfig } from '@prb/bot-check';
import {
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  loadNotifyConfig,
  loadOtpConfig,
  startNotificationWorker,
  type EmailAdapter,
  type NotifyLogger,
  type SmsAdapter,
} from '@prb/notify';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { accountTestEnv, notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { createApp, loadApiConfig } from 'api/app';
import { Redis } from 'ioredis';
import { createApp as createOtpApp } from 'otp/app';
import { API_PORT, E2E_ORIGIN, OTP_PORT, PORTAL_PORT, PROXY_PORT, startProxy } from './proxy';

// The BullMQ prefix of C, O and W.
const QUEUE_PREFIX = 'prb-e2e';

// The things that the global teardown stops, in this order.
export interface E2eServices {
  stops: (() => Promise<unknown>)[];
}

const SERVICES = Symbol.for('prb.e2e.profile.services');

export function e2eServices(): E2eServices | undefined {
  return (globalThis as Record<symbol, E2eServices | undefined>)[SERVICES];
}

function setServices(services: E2eServices): void {
  (globalThis as Record<symbol, E2eServices | undefined>)[SERVICES] = services;
}

function ignore(): void {
  // The errors of a closed Redis connection.
}

// Writes the message to the file as 1 JSON line.
function record(file: string, channel: 'sms' | 'email', message: object): void {
  appendFileSync(file, `${JSON.stringify({ channel, ...message })}\n`);
}

// The adapters of W: each message goes to the file, then to the fake adapter.
function recordedSms(adapter: SmsAdapter, file: string): SmsAdapter {
  return {
    provider: adapter.provider,
    send(message) {
      record(file, 'sms', message);
      return adapter.send(message);
    },
  };
}

function recordedEmail(adapter: EmailAdapter, file: string): EmailAdapter {
  return {
    provider: adapter.provider,
    send(message) {
      record(file, 'email', message);
      return adapter.send(message);
    },
  };
}

// The logger of W: 1 JSON line for each call, in the file.
function fileLogger(file: string): NotifyLogger {
  const line =
    (level: string) =>
    (fields: object, message: string): void => {
      appendFileSync(file, `${JSON.stringify({ level, ...fields, message })}\n`);
    };
  return { info: line('info'), warn: line('warn'), error: line('error') };
}

export default async function globalSetup(): Promise<void> {
  const stops: (() => Promise<unknown>)[] = [];
  setServices({ stops });
  const dir = await mkdtemp(join(tmpdir(), 'prb-e2e-'));
  stops.push(() => rm(dir, { recursive: true, force: true }));
  const messages = join(dir, 'messages.jsonl');
  await writeFile(messages, '');

  let audit: AuditWorld | undefined;
  let redis: OwnRedis | undefined;
  try {
    [audit, redis] = await Promise.all([startAuditWorld(), startOwnRedis()]);
  } finally {
    // The containers stop last.
    stops.unshift(
      async () => redis?.stop(),
      async () => audit?.stop(),
    );
  }
  await audit.stateA();

  // S2: the settings S1 of R1-06 and the Aadhaar key ring, with new keys at each run.
  const env: NodeJS.ProcessEnv = {
    ...notifyTestEnv(),
    ...accountTestEnv(),
    NODE_ENV: 'test',
    TRUST_PROXY_HOPS: '1',
    BOT_CHECK_ADAPTER: 'fake',
    PORTAL_ORIGIN: E2E_ORIGIN,
  };

  // W: the worker of the notifications, with the 2 fake adapters.
  const workerConnection = new Redis(redis.url, { maxRetriesPerRequest: null });
  workerConnection.on('error', ignore);
  const worker = await startNotificationWorker({
    connection: workerConnection,
    prefix: QUEUE_PREFIX,
    centralDatabaseUrl: audit.appUrl,
    config: loadNotifyConfig(env),
    logger: fileLogger(join(dir, 'worker.log')),
    sms: recordedSms(createFakeSmsAdapter(), messages),
    email: recordedEmail(createMemoryEmailAdapter(), messages),
  });
  stops.unshift(
    () => worker.close(),
    () => workerConnection.quit(),
  );

  // C: the candidate group.
  const api = await createApp(
    loadApiConfig({
      ...env,
      API_GROUP: 'candidate',
      PORT: String(API_PORT),
      CENTRAL_DATABASE_URL: audit.appUrl,
      REDIS_URL: redis.url,
      LOG_LEVEL: 'info',
    }),
    { logStream: createWriteStream(join(dir, 'api.log')), account: { queuePrefix: QUEUE_PREFIX } },
  );
  await api.listen(API_PORT, '127.0.0.1');
  stops.unshift(() => api.close());

  // O: the OTP service.
  const otp = await createOtpApp(
    {
      nodeEnv: 'test',
      port: OTP_PORT,
      redisUrl: redis.url,
      directoryDatabaseUrl: audit.otpDirUrl,
      logLevel: 'info',
      trustProxyHops: 1,
      portalOrigin: E2E_ORIGIN,
      otp: loadOtpConfig(env),
      botCheck: loadBotCheckConfig(env),
    },
    { logStream: createWriteStream(join(dir, 'otp.log')), otp: { queuePrefix: QUEUE_PREFIX } },
  );
  await otp.listen(OTP_PORT, '127.0.0.1');
  stops.unshift(() => otp.close());

  const proxy = await startProxy(PROXY_PORT, {
    api: `http://127.0.0.1:${String(API_PORT)}`,
    portal: `http://127.0.0.1:${String(PORTAL_PORT)}`,
  });
  stops.unshift(() => proxy.close());

  const centralAdmin = new URL(audit.adminUrl);
  centralAdmin.pathname = '/prb_central';
  const keys = (env.AADHAAR_ENC_KEYS ?? '').split(',').map((item) => item.split(':')[1] ?? '');
  Object.assign(process.env, {
    PRB_E2E_ADMIN_URL: centralAdmin.toString(),
    PRB_E2E_APP_URL: audit.appUrl,
    PRB_E2E_MIGRATOR_URL: audit.migratorUrl,
    PRB_E2E_REDIS_URL: redis.url,
    PRB_E2E_KEY1: keys[0] ?? '',
    PRB_E2E_KEY2: keys[1] ?? '',
    PRB_E2E_MESSAGES: messages,
    PRB_E2E_OTP_URL: `http://127.0.0.1:${String(OTP_PORT)}`,
  });
}
