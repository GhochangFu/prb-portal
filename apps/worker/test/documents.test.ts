// The document jobs through Redis, the worker, PostgreSQL and a real S3 store (R1-17 Task 9): the
// sweep, the PDF job with the fake renderer, the confirmation job and the notification worker with
// the fake SMS adapter and the memory e-mail adapter.
import { documentJobOptions, runConfirmation } from '@prb/documents/jobs';
import { A10, A11 } from '@prb/documents/test-support';
import { createNotifier, PermanentSendError, TransientSendError } from '@prb/notify';
import { dumpRedis } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_JOBS } from '../src/queues.js';
import { DRIVE, useDocumentsWorld, type DocumentsWorld } from './documents-world.js';

const world = useDocumentsWorld();

// The names of drives/wbp_cons_2024/v1.json (the drive file of the seed).
const DRIVE_NAME_EN = 'WBP Constable / Lady Constable 2024';
const SUB_ID = '1207166005441553170';
const subText = (no: string) =>
  `Your Application form Sl.No - ${no} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`;

async function sweep(w: DocumentsWorld): Promise<unknown> {
  const id = await w.addSweepJob();
  const result = await w.waitForJob(w.sweepQueue, id);
  expect(result.state).toBe('completed');
  await w.untilIdle();
  return result.returnvalue;
}

async function confirmationAgain(w: DocumentsWorld, applicationId: string): Promise<unknown> {
  const id = await w.addJob(DOCUMENT_JOBS.confirmation, { driveCode: DRIVE, applicationId });
  const result = await w.waitForJob(w.documentsQueue, id);
  expect(result.state).toBe('completed');
  await w.untilIdle();
  return result.returnvalue;
}

describe('the queues documents and documents-sweep', () => {
  it('TC-R1-17-30 1 sweep makes the PDF and the messages of each submitted application', async () => {
    const w = world();
    const a1 = await w.seed({ paymentState: 'not_required' });
    const a11 = await w.seed({ candidate: A11, paymentState: 'not_required' });
    await w.documentsQueue.obliterate({ force: true });
    await w.sweepQueue.obliterate({ force: true });
    await w.start();
    expect(await sweep(w)).toEqual({ pdfQueued: 2, confirmationQueued: 2 });
    for (const { applicationId } of [a1, a11]) {
      expect(await w.documents(applicationId)).toHaveLength(1);
      expect(await w.messages(applicationId)).toHaveLength(2);
    }
    const counts = await w.documentsQueue.getJobCounts();
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
    expect(await w.documentsQueue.getJobCounts()).toEqual(counts);
  });

  it('TC-R1-17-30 the sweep retries a failed job of an application with no row', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'pending' });
    await w.start();
    // A PDF job of the application that failed its last attempt.
    w.renderer.failNext(1, new Error('render'));
    const data = { driveCode: DRIVE, applicationId };
    const { jobId } = documentJobOptions(DOCUMENT_JOBS.applicationPdf, data);
    await w.addJob(DOCUMENT_JOBS.applicationPdf, data, { jobId, attempts: 1 });
    expect(await w.waitForJob(w.documentsQueue, jobId)).toMatchObject({ state: 'failed' });
    expect(await w.documents(applicationId)).toHaveLength(0);
    // The sweep retries the job with the same ID: it makes the PDF.
    expect(await sweep(w)).toEqual({ pdfQueued: 1, confirmationQueued: 0 });
    expect(await w.waitForJob(w.documentsQueue, jobId)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'made' },
    });
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
  });

  it('TC-R1-17-19 a wait for the print copy writes no error line documents_job_failed', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'pending', printState: 'none' });
    await w.start();
    const id = await w.addJob(
      DOCUMENT_JOBS.applicationPdf,
      { driveCode: DRIVE, applicationId },
      { attempts: 2, backoff: { type: 'fixed', delay: 20 } },
    );
    expect(await w.waitForJob(w.documentsQueue, id)).toMatchObject({
      state: 'failed',
      attemptsMade: 2,
      failedReason: 'print_copy_not_ready',
    });
    const events = w.lines().map((line) => String(line.event));
    expect(events.filter((event) => event === 'application_pdf_waiting')).toHaveLength(2);
    expect(events.filter((event) => event === 'documents_job_failed')).toEqual([]);
  });

  it('TC-R1-17-30 the sweep leaves a job that failed with a permanent error', async () => {
    const w = world();
    // No print copy is ever made: the PDF job fails at once with print_copy_missing.
    const { applicationId } = await w.seed({ paymentState: 'pending', printState: 'failed' });
    await w.start();
    expect(await sweep(w)).toEqual({ pdfQueued: 1, confirmationQueued: 0 });
    const { jobId } = documentJobOptions(DOCUMENT_JOBS.applicationPdf, {
      driveCode: DRIVE,
      applicationId,
    });
    const failed = await w.waitForJob(w.documentsQueue, jobId);
    expect(failed).toMatchObject({
      state: 'failed',
      attemptsMade: 1,
      failedReason: 'print_copy_missing',
    });
    const linesBefore = w.lines().length;
    // The next runs do not run the job again: it stays failed, with no new line of the job.
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
    expect(await w.waitForJob(w.documentsQueue, jobId)).toMatchObject({
      state: 'failed',
      attemptsMade: 1,
      failedReason: 'print_copy_missing',
    });
    const events = w
      .lines()
      .slice(linesBefore)
      .map((line) => String(line.event));
    expect(events.filter((event) => event.startsWith('application_pdf'))).toEqual([]);
    expect(events.filter((event) => event === 'documents_job_failed')).toEqual([]);
    expect(w.renderer.calls).toEqual([]);
    expect(await w.documents(applicationId)).toHaveLength(0);
  });

  it('TC-R1-17-30 the sweep replaces a completed job of an application that is complete later', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'pending' });
    await w.start();
    expect(await sweep(w)).toEqual({ pdfQueued: 1, confirmationQueued: 0 });
    // The confirmation job ran before the payment was complete.
    const data = { driveCode: DRIVE, applicationId };
    const options = documentJobOptions(DOCUMENT_JOBS.confirmation, data);
    await w.documentsQueue.add(DOCUMENT_JOBS.confirmation, data, options);
    expect(await w.waitForJob(w.documentsQueue, options.jobId)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'not_complete' },
    });
    await w.untilIdle();
    expect(await w.messages(applicationId)).toHaveLength(0);
    await w.setPaymentState(applicationId, 'paid');
    // The sweep removes the completed job and adds it again: the messages go out.
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 1 });
    expect(await w.waitForJob(w.documentsQueue, options.jobId)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'queued' },
    });
    expect((await w.messages(applicationId)).map((row) => row.state)).toEqual(['queued', 'queued']);
  });

  it('TC-R1-17-39 the candidate gets 1 SMS and 1 e-mail with the registered texts', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    await w.start();
    await sweep(w);
    expect(w.sms.sent).toHaveLength(1);
    expect(w.sms.sent[0]).toMatchObject({
      to: '+919876610001',
      dltTemplateId: SUB_ID,
      header: 'WBPRBR',
      unicode: false,
      text: subText('WC24000001'),
    });
    expect(w.email.sent).toHaveLength(1);
    const email = w.email.sent[0];
    expect(Object.keys(email ?? {}).sort()).toEqual(['from', 'reference', 'subject', 'text', 'to']);
    expect(email?.to).toBe('ananya@example.test');
    expect(email?.subject).toBe('WBPRB: application WC24000001 is complete');
    // The exact text of the plan: no candidate name, no link.
    expect(email?.text).toBe(
      `Your application WC24000001 for ${DRIVE_NAME_EN} is complete. Log in to the WBPRB portal to download the application form.`,
    );
    expect(email?.text).not.toContain('ANANYA');
    expect(email?.text).not.toContain('http');
    expect(email?.text).not.toContain('X-Amz-');
    const log = await w.notificationLog();
    expect(log.map((row) => row.status)).toEqual(['sent', 'sent']);
    const messages = await w.messages(applicationId);
    expect(log.map((row) => row.job_id).sort()).toEqual(messages.map((row) => row.job_id).sort());
  });

  it('TC-R1-17-48 a Bengali candidate gets the English texts', async () => {
    const w = world();
    await w.seed({ candidate: A10, paymentState: 'not_required' });
    await w.start();
    await sweep(w);
    expect(w.sms.sent).toHaveLength(1);
    const sms = w.sms.sent[0];
    expect(sms?.dltTemplateId).toBe(SUB_ID);
    expect(sms?.unicode).toBe(false);
    const expected = subText('WC24000002');
    expect(Buffer.from(sms?.text ?? '', 'utf8').equals(Buffer.from(expected, 'utf8'))).toBe(true);
    expect(w.email.sent[0]?.subject).toBe('WBPRB: application WC24000002 is complete');
    expect(w.email.sent[0]?.text).toContain(DRIVE_NAME_EN);
    expect(w.email.sent[0]?.text).not.toMatch(/[\u0980-\u09FF]/);
  });

  it('TC-R1-17-45 a transient send error retries and sends 1 time', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    await w.start();
    w.sms.failNext(2, () => new TransientSendError('gateway timeout'));
    await sweep(w);
    expect(w.sms.calls).toBe(3);
    expect(w.sms.sent).toHaveLength(1);
    const log = await w.notificationLog();
    expect(log.find((row) => row.channel === 'sms')).toMatchObject({ status: 'sent', attempts: 3 });
    expect(w.email.sent).toHaveLength(1);
    expect(await confirmationAgain(w, applicationId)).toEqual({ status: 'exists' });
    expect(w.sms.calls).toBe(3);
    expect(w.email.calls).toBe(1);
  });

  it('TC-R1-17-46 a permanent send error is not sent again', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    await w.start();
    w.email.failNext(1, () => new PermanentSendError('address refused'));
    await sweep(w);
    expect(w.email.calls).toBe(1);
    expect(w.email.sent).toEqual([]);
    const log = await w.notificationLog();
    expect(log.find((row) => row.channel === 'email')).toMatchObject({
      status: 'failed',
      error_code: 'permanent_send_error',
    });
    expect(w.sms.sent).toHaveLength(1);
    expect(await confirmationAgain(w, applicationId)).toEqual({ status: 'exists' });
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
    expect(await sweep(w)).toEqual({ pdfQueued: 0, confirmationQueued: 0 });
    expect(w.email.calls).toBe(1);
    expect(w.sms.calls).toBe(1);
  });

  it('TC-R1-17-54 Redis holds no candidate value', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    // No worker: the jobs stay in Redis.
    const data = { driveCode: DRIVE, applicationId };
    for (const name of ['application-pdf', 'confirmation'] as const) {
      await w.documentsQueue.add(name, data, documentJobOptions(name, data));
    }
    const notify = w.config.notify;
    if (notify === null) throw new Error('no notify settings');
    const notifier = createNotifier({
      queue: w.notificationQueue,
      jobKey: notify.notifyJobKey,
      attempts: notify.attempts,
      backoffMs: notify.backoffMs,
    });
    const quiet = { info: () => undefined, warn: () => undefined, error: () => undefined };
    await expect(
      runConfirmation(
        { centralDatabaseUrl: w.config.centralDatabaseUrl, notifier, logger: quiet },
        data,
        { jobId: 'confirmation-test', lastAttempt: false },
      ),
    ).resolves.toEqual({ status: 'queued' });
    const jobs = await w.documentsQueue.getJobs();
    expect(jobs).toHaveLength(2);
    for (const job of jobs) expect(job.data).toEqual({ driveCode: 'drive_a', applicationId });
    expect((await w.notificationQueue.getJobs()).map((job) => job.id).sort()).toHaveLength(2);
    const dump = await dumpRedis(w.redis);
    expect(dump).toContain(applicationId);
    for (const value of ['9876610001', 'ananya@example.test', 'ANANYA', 'WC24000001', 'Kolkata']) {
      expect(dump).not.toContain(value);
    }
  });

  it('TC-R1-17-57 a bad job fails 1 time with a code', async () => {
    const w = world();
    await w.start();
    const bad: unknown[] = [
      { driveCode: 'drive_a', applicationId: '1; drop table application_document' },
      { driveCode: 'drive_a', applicationId: "' or 1=1 --" },
      { driveCode: 'drive_a', applicationId: '' },
      { driveCode: 'drive_a', applicationId: 1 },
      { driveCode: 'drive_a', applicationId: '1'.repeat(20) },
      { driveCode: "wbp_cons_2024'; --", applicationId: '1' },
      { driveCode: '../central', applicationId: '1' },
      { driveCode: '', applicationId: '1' },
      { driveCode: 'drive_a' },
      [],
      { driveCode: 'drive_a', applicationId: '1', recipient: '9000000000' },
    ];
    const ids: string[] = [];
    for (const [index, data] of bad.entries()) {
      const name = index % 2 === 0 ? DOCUMENT_JOBS.applicationPdf : DOCUMENT_JOBS.confirmation;
      ids.push(await w.addJob(name, data, { attempts: 5 }));
    }
    for (const id of ids) {
      const result = await w.waitForJob(w.documentsQueue, id);
      expect(result).toMatchObject({
        state: 'failed',
        attemptsMade: 1,
        failedReason: 'bad_job_data',
      });
      const stack = result.stacktrace.join('\n');
      for (const part of ['drop table', 'or 1=1', '../central', "'; --", '9000000000']) {
        expect(stack).not.toContain(part);
      }
    }
    const unknown = await w.addJob('x', { driveCode: 'drive_a', applicationId: '1' });
    expect(await w.waitForJob(w.documentsQueue, unknown)).toMatchObject({
      state: 'failed',
      failedReason: 'unknown_job',
    });
  });

  it('TC-R1-17-56 the failed reason of a renderer error is a code', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'pending' });
    await w.start();
    w.renderer.failNext(Number.POSITIVE_INFINITY, new Error('<html>ANANYA</html>'));
    const id = await w.addJob(
      DOCUMENT_JOBS.applicationPdf,
      { driveCode: DRIVE, applicationId },
      { attempts: 2, backoff: { type: 'fixed', delay: 20 } },
    );
    const result = await w.waitForJob(w.documentsQueue, id);
    expect(result).toMatchObject({
      state: 'failed',
      attemptsMade: 2,
      failedReason: 'render_failed',
    });
    const stack = result.stacktrace.join('\n');
    expect(stack).not.toContain('ANANYA');
    expect(stack).not.toContain('<html');
    expect(w.renderer.calls).toHaveLength(2);
    expect(w.lines().filter((line) => line.event === 'documents_job_failed')).toHaveLength(2);
  });

  it('TC-R1-17-55 the worker log has no candidate value, key, link or content', async () => {
    const w = world();
    const a1 = await w.seed({ paymentState: 'not_required' });
    await w.seed({ candidate: A10, paymentState: 'not_required' });
    await w.start({ env: { LOG_LEVEL: 'debug' } });
    await sweep(w);
    for (const event of ['application_pdf_made', 'confirmation_queued']) {
      const lines = w.lines().filter((line) => line.event === event);
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.driveCode).toBe(DRIVE);
        expect(line.applicationId).toEqual(expect.stringMatching(/^[0-9]+$/));
        expect(line.jobId).toEqual(expect.stringMatching(/^(pdf|confirmation)-drive_a-[0-9]+$/));
      }
    }
    expect(
      w
        .lines()
        .some(
          (line) =>
            line.event === 'application_pdf_made' && line.applicationId === a1.applicationId,
        ),
    ).toBe(true);
    expect(w.lines().filter((line) => line.event === 'documents_sweep_run')).toHaveLength(1);
    // The afterEach of the world checks the log text and the spans.
  });

  it('TC-R1-17-55 without the file settings the documents worker is off', async () => {
    const w = world();
    await w.start({ files: false });
    const lines = w.lines().filter((line) => line.event === 'documents_worker_disabled');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe(40);
    expect(await w.documentsQueue.getWorkers()).toEqual([]);
    expect(await w.sweepQueue.getWorkers()).toEqual([]);
  });
});
