// The producer of the application PDF jobs (R1-155): after the commit of a submit, the API adds the
// job `application-pdf`, so the PDF does not wait for the next sweep of the worker. The form of
// PrintQueueHolder: the queue opens at the first add, and an add fails after 2 seconds. The job ID
// and the options are the ones of the sweep, so the queue has 1 job for each application. The sweep
// adds a lost job.
import { Injectable, Inject, type OnModuleDestroy } from '@nestjs/common';
import {
  APPLICATION_PDF_JOB,
  DOCUMENTS_QUEUE,
  documentJobOptions,
  type DocumentJobData,
} from '@prb/documents/queue';
import { Queue } from 'bullmq';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { ignore, withTimeout } from './print-queue.provider.js';

const ADD_TIMEOUT_MS = 2000;

@Injectable()
export class ApplicationPdfQueueHolder implements OnModuleDestroy {
  #queue: Queue | undefined;

  constructor(@Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime) {}

  async add(data: DocumentJobData): Promise<void> {
    const queue = (this.#queue ??= this.#open());
    await withTimeout(
      queue.add(APPLICATION_PDF_JOB, data, documentJobOptions(APPLICATION_PDF_JOB, data)),
      ADD_TIMEOUT_MS,
    );
  }

  async onModuleDestroy(): Promise<void> {
    const queue = this.#queue;
    this.#queue = undefined;
    await queue?.close();
  }

  #open(): Queue {
    const queue = new Queue(DOCUMENTS_QUEUE, {
      connection: this.runtime.queueRedis,
      ...this.runtime.queue,
    });
    queue.on('error', ignore);
    return queue;
  }
}
