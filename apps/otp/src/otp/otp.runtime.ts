// The parts of the OTP routes: 1 Redis client, the queue `notification`, the notifier and the OTP
// service of @prb/notify (design 5.2, 18), the gate of the bot check and the recipient directory
// (R1-06). The OTP service changes only Redis and adds encrypted jobs. It never calls a send
// adapter: the worker sends (owner decision O2). It reads the directory only with the login
// prb_otp_dir (owner answer Q2).
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createAccountRecipientDirectory } from '@prb/accounts';
import { createBotCheckGate, type BotCheckConfig, type BotCheckGate } from '@prb/bot-check';
import {
  TEMPLATES,
  createNotifier,
  createOtpService,
  openNotificationQueue,
  validateTemplates,
  type OtpConfig,
  type OtpService,
  type RecipientDirectory,
  type TemplateRegistry,
} from '@prb/notify';
import { Redis } from 'ioredis';
import { OTP_RUNTIME } from '../tokens.js';

export interface OtpAppOptions {
  now?: () => Date;
  // default createAccountRecipientDirectory({ url: runtime.directoryDatabaseUrl })
  directory?: RecipientDirectory;
  templates?: TemplateRegistry; // default TEMPLATES
  queuePrefix?: string; // the BullMQ prefix; default: the BullMQ default
}

export interface OtpRuntime {
  config: OtpConfig;
  botCheck: BotCheckConfig;
  redisUrl: string;
  directoryDatabaseUrl: string;
  options: OtpAppOptions;
}

// A Redis command that does not get an answer fails after 2 seconds.
const COMMAND_TIMEOUT_MS = 2000;

function ignore(): void {
  // The health check reports a lost Redis. A command that fails gives its error to the route.
}

@Injectable()
export class OtpRuntimeService implements OnModuleDestroy {
  readonly service: OtpService;
  readonly botCheck: BotCheckGate;
  private readonly redis: Redis;
  private readonly queue: ReturnType<typeof openNotificationQueue>;
  // The real directory, when the options give no directory. The service closes it.
  private readonly ownDirectory: { close(): Promise<void> } | undefined;

  constructor(@Inject(OTP_RUNTIME) runtime: OtpRuntime) {
    const { config, options } = runtime;
    // The start stops when a template is not valid (DLT rules).
    const templates = options.templates ?? TEMPLATES;
    validateTemplates(templates);
    // The start does not wait for Redis.
    this.redis = new Redis(runtime.redisUrl, {
      maxRetriesPerRequest: 1,
      commandTimeout: COMMAND_TIMEOUT_MS,
    });
    this.redis.on('error', ignore);
    this.queue = openNotificationQueue({
      connection: this.redis,
      ...(options.queuePrefix === undefined ? {} : { prefix: options.queuePrefix }),
    });
    this.queue.on('error', ignore);
    const now = options.now;
    const notifier = createNotifier({
      queue: this.queue,
      jobKey: config.notifyJobKey,
      attempts: config.attempts,
      backoffMs: config.backoffMs,
      templates,
      ...(now === undefined ? {} : { now }),
    });
    // The pool of the directory connects at the first password reset (pre-flight ruling M12): the
    // service starts when the database is not there.
    let directory = options.directory;
    if (directory === undefined) {
      const own = createAccountRecipientDirectory({ url: runtime.directoryDatabaseUrl });
      this.ownDirectory = own;
      directory = own;
    }
    this.service = createOtpService({
      redis: this.redis,
      config,
      notifier,
      directory,
      ...(now === undefined ? {} : { now }),
    });
    this.botCheck = createBotCheckGate({
      redis: this.redis,
      config: runtime.botCheck,
      ...(now === undefined ? {} : { now }),
    });
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.queue.close();
    } finally {
      this.redis.disconnect();
      await this.ownDirectory?.close();
    }
  }
}
