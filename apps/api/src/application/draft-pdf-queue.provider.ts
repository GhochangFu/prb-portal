// The producer of the draft PDF jobs (R1-153): after the commit of a request, the API adds the job
// `draft-pdf` to its own queue, so a backlog of drafts does not hold a final PDF. The form of
// PrintQueueHolder: the queue opens at the first add, and an add fails after 2 seconds. The sweep of
// the worker adds a lost request again.
import { Injectable, Inject, type OnModuleDestroy } from '@nestjs/common';
import {
  DRAFT_PDF_JOB,
  DRAFT_PDF_QUEUE,
  draftPdfJobOptions,
  type DraftPdfJobData,
} from '@prb/documents/draft';
import { Queue } from 'bullmq';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { ignore, withTimeout } from './print-queue.provider.js';

const ADD_TIMEOUT_MS = 2000;

@Injectable()
export class DraftPdfQueueHolder implements OnModuleDestroy {
  #queue: Queue | undefined;

  constructor(@Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime) {}

  async add(data: DraftPdfJobData): Promise<void> {
    const queue = (this.#queue ??= this.#open());
    await withTimeout(queue.add(DRAFT_PDF_JOB, data, draftPdfJobOptions(data)), ADD_TIMEOUT_MS);
  }

  async onModuleDestroy(): Promise<void> {
    const queue = this.#queue;
    this.#queue = undefined;
    await queue?.close();
  }

  #open(): Queue {
    const queue = new Queue(DRAFT_PDF_QUEUE, {
      connection: this.runtime.queueRedis,
      ...this.runtime.queue,
    });
    queue.on('error', ignore);
    return queue;
  }
}
