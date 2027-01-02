// The services of the profile tests (planner decisions P16, P17), in a process of their own: the
// setup project (services.setup.ts) starts this file with Node.js, and the teardown project
// (services.teardown.ts) stops it with SIGTERM. The process starts PostgreSQL of @prb/test-world
// with all central migrations (state A), a Redis of its own, the file store S (SeaweedFS, R1-15)
// on FILES_PORT, the candidate group C (api/app) with the settings S2 and FILES_S3_*, the OTP
// service O (otp/app), the notification worker W with the fake SMS adapter and the memory e-mail
// adapter, and the proxy of the 1 origin. Each message of W is 1 JSON line in a file of the
// temporary directory (argument 1). When all services are ready, the process writes the state file
// (state.ts) with the URLs, the 2 Aadhaar key texts, the path of the message file and the file
// store with its root keys (the values PRB_E2E_*). No value goes to a file of the repository.
import { appendFileSync, createWriteStream, readFileSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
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
import { startAuditWorld } from '@prb/test-world';
import { accountTestEnv, notifyTestEnv, startObjectStore, startOwnRedis } from '@prb/testing';
import { createApp, loadApiConfig } from 'api/app';
import { Redis } from 'ioredis';
import { createApp as createOtpApp } from 'otp/app';
import {
  API_PORT,
  E2E_ORIGIN,
  FILES_ORIGIN,
  FILES_PORT,
  OTP_PORT,
  PORTAL_PORT,
  PROXY_PORT,
  startProxy,
} from './proxy.ts';
import { STATE_FILE, type ServicesState } from './state.ts';

// The BullMQ prefix of C, O and W.
const QUEUE_PREFIX = 'prb-e2e';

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

// The test clock of the drive list tests (R1-13, planner decision P13): each call reads the file
// `<dir>/clock`. An ISO text gives that time; no file or an empty file gives the real time. Only
// the e2e tests have this clock.
function e2eClock(dir: string): () => Date {
  const file = join(dir, 'clock');
  return () => {
    let text = '';
    try {
      text = readFileSync(file, 'utf8').trim();
    } catch {
      // No file: the real time.
    }
    return text === '' ? new Date() : new Date(text);
  };
}

// The mode of the draft PDF (R1-153): the tests write it to the file `<dir>/draft-pdf`. No file:
// `off`, so a test that is not about the draft PDF submits as before.
function draftPdfMode(dir: string): 'fallback' | 'required' | 'off' {
  try {
    const text = readFileSync(join(dir, 'draft-pdf'), 'utf8').trim();
    return text === 'fallback' || text === 'required' ? text : 'off';
  } catch {
    return 'off';
  }
}

// Starts each service. Each stop function goes into stops, the last started first.
async function start(
  dir: string,
  stops: (() => Promise<unknown>)[],
): Promise<Record<string, string>> {
  const messages = join(dir, 'messages.jsonl');
  await writeFile(messages, '');

  // allSettled: a container that started is stopped also when the other did not start. The file
  // store S has the fixed port FILES_PORT: the portal reads its origin at its start (R1-15 P16).
  const [auditStart, redisStart, filesStart] = await Promise.allSettled([
    startAuditWorld(),
    startOwnRedis(),
    startObjectStore({ hostPort: FILES_PORT }),
  ]);
  // The containers stop last.
  if (filesStart.status === 'fulfilled') stops.unshift(() => filesStart.value.stop());
  if (redisStart.status === 'fulfilled') stops.unshift(() => redisStart.value.stop());
  if (auditStart.status === 'fulfilled') stops.unshift(() => auditStart.value.stop());
  if (auditStart.status === 'rejected') throw auditStart.reason;
  if (redisStart.status === 'rejected') throw redisStart.reason;
  if (filesStart.status === 'rejected') throw filesStart.reason;
  const audit = auditStart.value;
  const redis = redisStart.value;
  const files = filesStart.value;
  await audit.stateA();
  // The browser puts the files to S and reads the previews from it.
  await files.allowOrigin(E2E_ORIGIN);

  // S2: the settings S1 of R1-06 and the Aadhaar key ring, with new keys at each run.
  const env: NodeJS.ProcessEnv = {
    ...notifyTestEnv(),
    ...accountTestEnv(),
    NODE_ENV: 'test',
    // 2 trusted hops, as production has (the CDN or WAF, then the load balancer: design §16.1):
    // the proxy of the 1 origin is the second hop, and an X-Forwarded-For header that a browser
    // context sets (extraHTTPHeaders) is the entry of the first hop. A context with no header
    // keeps 127.0.0.1. The login limit of R1-46 counts per IP address (log-in-lock.spec.ts).
    TRUST_PROXY_HOPS: '2',
    // The adapter pow with 8 bits of accountTestEnv(); 5 requests of a device need no challenge
    // (the default of the bot check, R1-44 planner decision P12).
    BOT_CHECK_DEVICE_FREE: '5',
    // The public list of the drives (R1-97 D-8): no cache, so a test sets the clock or a drive and
    // sees the result at the next load. The portal server is 1 address, so its limit is higher.
    PUBLIC_DRIVES_CACHE_SECONDS: '0',
    PUBLIC_DRIVES_IP_LIMIT: '1000',
    PORTAL_ORIGIN: E2E_ORIGIN,
    // R1-172: only 1 drive offers the documents of an earlier application.
    REUSE_DOCUMENTS_DRIVES: 't_reuse_2022',
  };
  // The settings of the bot check of O. C reads the same env.
  const botCheck = loadBotCheckConfig(env);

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
    // The clock of C (R1-22): a job of C has the expiry time of the test clock, so W reads the same
    // clock (no clock file: the real time, as before).
    now: e2eClock(dir),
  });
  stops.unshift(
    () => worker.close(),
    () => workerConnection.quit(),
  );

  // C: the candidate group. Its drive connections read CENTRAL_DATABASE_URL (R1-14 P2); its file
  // store reads the settings FILES_S3_* at the first use (R1-15 P8). No print worker runs here.
  process.env.CENTRAL_DATABASE_URL = audit.appUrl;
  Object.assign(process.env, {
    // The store of the test has an http address: the loader needs NODE_ENV=test (R1-35).
    NODE_ENV: 'test',
    FILES_S3_BUCKET: files.filesBucket,
    FILES_S3_ENDPOINT: files.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: FILES_ORIGIN,
    FILES_S3_REGION: files.region,
    FILES_S3_ACCESS_KEY_ID: files.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: files.filesKeys.secretAccessKey,
  });
  const apiConfig = loadApiConfig({
    ...env,
    API_GROUP: 'candidate',
    PORT: String(API_PORT),
    CENTRAL_DATABASE_URL: audit.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
  });
  if (apiConfig.candidate !== null) {
    Object.defineProperty(apiConfig.candidate, 'draftPdf', { get: () => draftPdfMode(dir) });
  }
  const api = await createApp(apiConfig, {
    logStream: createWriteStream(join(dir, 'api.log')),
    account: { queuePrefix: QUEUE_PREFIX, now: e2eClock(dir) },
  });
  await api.listen(API_PORT, '127.0.0.1');
  stops.unshift(() => api.close());

  // O: the OTP service.
  const otp = await createOtpApp(
    {
      nodeEnv: 'test',
      port: OTP_PORT,
      redisUrl: redis.url,
      redisQueueUrl: redis.url,
      directoryDatabaseUrl: audit.otpDirUrl,
      logLevel: 'info',
      trustProxyHops: 2,
      portalOrigin: E2E_ORIGIN,
      otp: loadOtpConfig(env),
      botCheck,
      // No telemetry in the e2e run (R1-40).
      telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
    },
    { logStream: createWriteStream(join(dir, 'otp.log')), otp: { queuePrefix: QUEUE_PREFIX } },
  );
  await otp.listen(OTP_PORT, '127.0.0.1');
  stops.unshift(() => otp.close());

  const proxy = await startProxy(PROXY_PORT, {
    api: `http://127.0.0.1:${String(API_PORT)}`,
    otp: `http://127.0.0.1:${String(OTP_PORT)}`,
    portal: `http://127.0.0.1:${String(PORTAL_PORT)}`,
  });
  stops.unshift(() => proxy.close());

  const centralAdmin = new URL(audit.adminUrl);
  centralAdmin.pathname = '/prb_central';
  const keys = (env.AADHAAR_ENC_KEYS ?? '').split(',').map((item) => item.split(':')[1] ?? '');
  return {
    PRB_E2E_ADMIN_URL: centralAdmin.toString(),
    PRB_E2E_APP_URL: audit.appUrl,
    PRB_E2E_MIGRATOR_URL: audit.migratorUrl,
    PRB_E2E_REDIS_URL: redis.url,
    PRB_E2E_KEY1: keys[0] ?? '',
    PRB_E2E_KEY2: keys[1] ?? '',
    PRB_E2E_MESSAGES: messages,
    // The window of the bot check, for useUpBotCheck of e2e/account/support.ts.
    PRB_E2E_BOT_CHECK_WINDOW_SECONDS: String(botCheck.windowSeconds),
    PRB_E2E_OTP_URL: `http://127.0.0.1:${String(OTP_PORT)}`,
    // The file store for the helpers of upload-world.ts: the root keys read each stored object.
    PRB_E2E_FILES_ENDPOINT: files.endpoint,
    PRB_E2E_FILES_BUCKET: files.filesBucket,
    PRB_E2E_FILES_REGION: files.region,
    PRB_E2E_FILES_ROOT_ID: files.rootKeys.accessKeyId,
    PRB_E2E_FILES_ROOT_SECRET: files.rootKeys.secretAccessKey,
  };
}

async function stopAll(stops: (() => Promise<unknown>)[]): Promise<void> {
  for (const stop of stops.splice(0)) {
    try {
      await stop();
    } catch (error) {
      process.stderr.write(`stop failed: ${String(error)}\n`);
    }
  }
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: node services.ts <temporary directory>');
  const stops: (() => Promise<unknown>)[] = [];
  let stopping = false;
  const stop = (code: number): void => {
    if (stopping) return;
    stopping = true;
    void stopAll(stops)
      // The teardown (or the setup, after a failed start) removes the directory and its logs.
      .then(() => rm(STATE_FILE, { force: true }))
      .finally(() => process.exit(code));
  };
  // The listeners stay, so a signal that NestJS sends again after its own shutdown hook does not
  // end the process before the containers stop.
  process.on('SIGTERM', () => {
    stop(0);
  });
  process.on('SIGINT', () => {
    stop(0);
  });
  try {
    const env = await start(dir, stops);
    const state: ServicesState = { pid: process.pid, dir, env };
    // Write, then rename: a reader never sees a part of the file. Only this user can read it.
    const part = `${STATE_FILE}.${String(process.pid)}`;
    await writeFile(part, JSON.stringify(state), { mode: 0o600 });
    await rename(part, STATE_FILE);
    process.stdout.write('services ready\n');
  } catch (error) {
    process.stderr.write(
      `start failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    stop(1);
  }
}

void main();
