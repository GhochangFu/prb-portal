// R1-155: the submit adds the job of the application PDF, so the PDF does not wait for the sweep of the
// worker. No worker runs here: the test reads the queue.
import { APPLICATION_PDF_JOB, DOCUMENTS_QUEUE } from '@prb/documents/queue';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationPdfQueueHolder } from '../src/application/application-pdf-queue.provider.js';
import type { ApiApp } from './account-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  T1,
  applicationOf,
  draftD4,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();
const DBW = 'wbp_cons_2024';

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

async function jobsOf(w: ProfileWorld) {
  const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
  const queue = new Queue(DOCUMENTS_QUEUE, { connection, prefix: w.queuePrefix });
  try {
    return (await queue.getJobs()).map(({ id, name, data }) => ({
      id,
      name,
      data: data as object,
    }));
  } finally {
    await queue.close();
    connection.disconnect();
  }
}

describe('R1-155 the PDF job of the submit', () => {
  it('TC-R1-155-03 a submit adds 1 job with the ID of the sweep; a refused or repeated submit adds none', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const refused = await submit(c, made.cookie, DBW, { ...B0(made.version), declaration: false });
    expect(refused.status).toBe(422);
    expect(await jobsOf(w)).toEqual([]);

    expect((await submit(c, made.cookie, DBW, B0(made.version))).status).toBe(200);
    const id = String((await applicationOf(w, DBW, made.id))?.id);
    const job = {
      id: `pdf-${DBW}-${id}`,
      name: APPLICATION_PDF_JOB,
      data: { driveCode: DBW, applicationId: id },
    };
    expect(await jobsOf(w)).toEqual([job]);

    expect((await submit(c, made.cookie, DBW, B0(made.version))).status).toBe(200);
    expect(await jobsOf(w)).toEqual([job]);
  });

  it('TC-R1-155-04 a queue that does not answer does not stop the submit: the sweep adds the job', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const holder = c.app.get(ApplicationPdfQueueHolder, { strict: false });
    const add = vi.spyOn(holder, 'add').mockRejectedValue(new Error('queue down'));
    const res = await submit(c, made.cookie, DBW, B0(made.version));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'submitted', applicationNo: 'WC240000001' });
    expect(add).toHaveBeenCalledTimes(1);
    expect(c.logs.text).toContain('application_pdf_not_queued');
    expect(c.logs.text).not.toContain('queue down');
  });
});
