// The notification worker (design 18): 1 BullMQ worker on the queue `notification`. It sends each
// message through the adapter of its channel and writes 1 row of notification_log in prb_central
// with the login prb_app.
import { errorFields, openDatabase, parseConnectionUrl } from '@prb/audit';
import type { BullmqTelemetry } from '@prb/telemetry';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import type { EmailAdapter, SmsAdapter } from './adapters/types.js';
import type { NotifyConfig } from './config.js';
import { NOTIFICATION_QUEUE } from './job.js';
import { createNotificationLogStore } from './log-store.js';
import { createNotificationProcessor } from './processor.js';
import type { NotifyLogger } from './processor.js';
import { templatesFor, validateTemplates } from './templates.js';
import type { TemplateRegistry } from './templates.js';

// The pool of the log store: 10 connections.
export const LOG_POOL_MAX = 10;

// telemetry: the BullMQ adapter of @prb/telemetry (R1-40), only when the telemetry is on.
export function openNotificationQueue(options: {
  connection: Redis;
  prefix?: string;
  telemetry?: BullmqTelemetry;
}): Queue {
  return new Queue(NOTIFICATION_QUEUE, {
    connection: options.connection,
    ...(options.prefix === undefined ? {} : { prefix: options.prefix }),
    ...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
  });
}

export interface NotificationWorkerDeps {
  connection: Redis; // ioredis with maxRetriesPerRequest: null
  prefix?: string;
  centralDatabaseUrl: string; // the login prb_app
  config: NotifyConfig;
  logger: NotifyLogger;
  sms: SmsAdapter;
  email: EmailAdapter;
  templates?: TemplateRegistry; // default: templatesFor(config.otpTtlSeconds)
  now?: () => Date;
  telemetry?: BullmqTelemetry; // the BullMQ adapter of @prb/telemetry (R1-40)
}

// Checks the templates, opens the pool, starts 1 BullMQ Worker on the queue `notification` with
// the concurrency of the settings, and waits until it is ready.
export async function startNotificationWorker(
  deps: NotificationWorkerDeps,
): Promise<{ close(): Promise<void> }> {
  // The OTP e-mails say the minutes of OTP_TTL_SECONDS of the settings (owner review 2 M6).
  const templates = deps.templates ?? templatesFor(deps.config.otpTtlSeconds);
  validateTemplates(templates);
  const db = openDatabase<unknown>(parseConnectionUrl(deps.centralDatabaseUrl), LOG_POOL_MAX);
  const processor = createNotificationProcessor({
    store: createNotificationLogStore(db),
    config: deps.config,
    logger: deps.logger,
    sms: deps.sms,
    email: deps.email,
    templates,
    ...(deps.now === undefined ? {} : { now: deps.now }),
  });
  const worker = new Worker(NOTIFICATION_QUEUE, (job) => processor(job), {
    connection: deps.connection,
    concurrency: deps.config.concurrency,
    ...(deps.prefix === undefined ? {} : { prefix: deps.prefix }),
    ...(deps.telemetry === undefined ? {} : { telemetry: deps.telemetry }),
  });
  // An error of the worker itself (for example a lost Redis connection). Without a listener, the
  // event stops the process. Never the message: it can hold a URL.
  worker.on('error', (error) => {
    deps.logger.error(
      { event: 'notification_worker_error', ...errorFields(error) },
      'notification worker error',
    );
  });
  const close = async (): Promise<void> => {
    try {
      await worker.close();
    } finally {
      await db.destroy();
    }
  };
  try {
    await worker.waitUntilReady();
  } catch (error) {
    await close();
    throw error;
  }
  return { close };
}
