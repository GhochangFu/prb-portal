// The producer of the print jobs (R1-15 lead decision L5): after the confirm of a photo or a
// signature, the API adds the job `print-copy` to the queue `file-print`. The worker makes the
// print copy. The queue uses the Redis of the queue of the runtime and the options of the queue
// `notification` (prefix, telemetry; planner decision P9). The holder opens the queue at the first
// add, so an app that adds no job opens nothing. The job ID has the drive code and the row ID: the
// queue adds 1 job for each row, also when the sweep of the worker adds it too.
import type { OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { AccountRuntime } from '../account/account.runtime.js';

export const FILE_PRINT_QUEUE = 'file-print';
export const PRINT_COPY_JOB = 'print-copy';

// The options of a print job: the same as the options of the sweep of the worker.
const JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
} as const;

// BullMQ waits with no time limit for a Redis that is not ready: the add fails after 2 seconds.
const ADD_TIMEOUT_MS = 2000;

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
  // A failed add gives its error to the caller. The health check reports a lost Redis.
}

export class PrintQueueHolder implements OnModuleDestroy {
  readonly #runtime: AccountRuntime;
  #queue: Queue | undefined;

  constructor(runtime: AccountRuntime) {
    this.#runtime = runtime;
  }

  /** Adds the job (job ID print-<driveCode>-<fileId>, 5 attempts, exponential backoff 5000 ms). Fails after 2000 ms. */
  async add(data: { driveCode: string; fileId: string }): Promise<void> {
    const queue = (this.#queue ??= this.#open());
    const { driveCode, fileId } = data;
    await withTimeout(
      queue.add(
        PRINT_COPY_JOB,
        { driveCode, fileId },
        { ...JOB_OPTIONS, jobId: `print-${driveCode}-${fileId}` },
      ),
      ADD_TIMEOUT_MS,
    );
  }

  async onModuleDestroy(): Promise<void> {
    const queue = this.#queue;
    this.#queue = undefined;
    await queue?.close();
  }

  #open(): Queue {
    const queue = new Queue(FILE_PRINT_QUEUE, {
      connection: this.#runtime.queueRedis,
      ...this.#runtime.queue,
    });
    queue.on('error', ignore);
    return queue;
  }
}
