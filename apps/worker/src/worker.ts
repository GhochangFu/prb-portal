import type { AppConfig } from '@prb/config';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { processSystemJob } from './processors/system.processor.js';
import { QUEUES } from './queues.js';

export interface WorkerOptions {
  // The BullMQ key prefix. Default: `bull`.
  prefix?: string;
}

export interface RunningWorker {
  close(): Promise<void>;
}

export async function startWorker(
  config: AppConfig,
  options: WorkerOptions = {},
): Promise<RunningWorker> {
  // BullMQ needs maxRetriesPerRequest: null for its blocking commands.
  const connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
  const system = new Worker(QUEUES.system, processSystemJob, {
    connection,
    ...(options.prefix === undefined ? {} : { prefix: options.prefix }),
  });
  await system.waitUntilReady();
  return {
    close: async () => {
      await system.close();
      await connection.quit();
    },
  };
}
