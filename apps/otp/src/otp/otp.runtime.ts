// The parts of the OTP routes: 1 Redis client, the queue `notification`, the notifier and the OTP
// service of @prb/notify (design 5.2, 18). The OTP service changes only Redis and adds encrypted
// jobs. It never calls a send adapter: the worker sends (owner decision O2).
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import {
  TEMPLATES,
  createEmptyRecipientDirectory,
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
  directory?: RecipientDirectory; // default createEmptyRecipientDirectory()
  templates?: TemplateRegistry; // default TEMPLATES
  queuePrefix?: string; // the BullMQ prefix; default: the BullMQ default
}

export interface OtpRuntime {
  config: OtpConfig;
  redisUrl: string;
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
  private readonly redis: Redis;
  private readonly queue: ReturnType<typeof openNotificationQueue>;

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
    this.service = createOtpService({
      redis: this.redis,
      config,
      notifier,
      directory: options.directory ?? createEmptyRecipientDirectory(),
      ...(now === undefined ? {} : { now }),
    });
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.queue.close();
    } finally {
      this.redis.disconnect();
    }
  }
}
