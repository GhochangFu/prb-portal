// The audit acceptance test of the jobs of the worker (R1-36). Each job function of the worker
// runs once on the data of real flows, and the recorder compares its audit rows with the catalog.
// The 3 jobs with no function of a package run in the real worker.
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import {
  createS3AuditStore,
  istDay,
  runAuditAnchor,
  runAuditChainCheck,
  runAuditDailyCopy,
  runAuditLink,
  type AuditLogger,
} from '@prb/audit';
import {
  runApplicationPdf,
  runConfirmation,
  runDocumentsSweep,
  runEditNotice,
} from '@prb/documents/jobs';
import { K1, createFakeRenderer } from '@prb/documents/test-support';
import { runDuplicateCheckJob } from '@prb/duplicates';
import { createFileStore } from '@prb/files';
import { runPrintCopy, runPrintSweep } from '@prb/files/jobs';
import { runHoldCheckJob } from '@prb/holds';
import { createNotifier, loadOtpConfig, openNotificationQueue } from '@prb/notify';
import { runDriveStatistics, runSummaryCopy, runSummaryRebuild } from '@prb/summary';
import { withAdmin } from '@prb/test-world';
import { startObjectStore } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { dd, R1 } from './duplicate-world.js';
import {
  DDOC,
  E1,
  E_MID,
  body,
  editDrive,
  editToken,
  moveTo,
  save,
  submittedOn,
} from './edit-world.js';
import { TO_O, editUpload } from './edit-files-world.js';
import { fileRows, filesConfig } from './files-world.js';
import { Z0, useHoldWorld, type HoldWorld } from './hold-world.js';
import { withMigrator } from './profile-locks.js';
import { startRealWorker } from './queue-redis-world.js';
import { setClock } from './submit-world.js';

const world = useHoldWorld();
const log = useAcceptance('jobs', () => world().pg);

const DAY_MS = 86_400_000;
const LAST = { lastAttempt: true };
const SILENT: AuditLogger & { warn: () => undefined } = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

// Runs fn with a notifier on the queue of the world: the real worker takes its jobs.
async function withNotifier<T>(
  w: HoldWorld,
  fn: (notifier: ReturnType<typeof createNotifier>) => Promise<T>,
): Promise<T> {
  const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
  const queue = openNotificationQueue({ connection, prefix: w.queuePrefix });
  const otp = loadOtpConfig({ ...w.env, NODE_ENV: 'test' });
  try {
    return await fn(
      createNotifier({
        queue,
        jobKey: otp.notifyJobKey,
        attempts: otp.attempts,
        backoffMs: otp.backoffMs,
        now: () => w.now(),
      }),
    );
  } finally {
    await queue.close();
    await connection.quit();
  }
}

// Adds a job to a queue of the real worker and waits for its end.
async function runInWorker(w: HoldWorld, queueName: string, name: string): Promise<void> {
  const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
  const queue = new Queue(queueName, { connection, prefix: w.queuePrefix });
  const events = new QueueEvents(queueName, {
    connection: { url: w.rq.url },
    prefix: w.queuePrefix,
  });
  try {
    await events.waitUntilReady();
    const added = await queue.add(name, {});
    await added.waitUntilFinished(events, 30_000);
  } finally {
    await events.close();
    await queue.close();
    await connection.quit();
  }
}

describe('the jobs in the audit log', () => {
  it('TC-R1-36-11 (a) the copy, the statistics and the rebuild of the summary, the duplicate and the hold checks', async () => {
    const w = world();
    const deps = { centralDatabaseUrl: w.pg.appUrl, logger: SILENT, now: () => w.now() };
    const [a1, a2] = await w.pair();
    expect((await w.s(a1)).status).toBe(200);
    expect((await w.s(a2)).status).toBe(200);
    await log.process('job duplicate-check', () => runDuplicateCheckJob(deps));
    const id = await w.entry(a1, a2);
    const pu4 = await w.staff('PU4');
    const linked = await dd(pu4.m, id, { decision: 'duplicate', reason: R1 }, pu4);
    expect(linked.status, linked.text).toBe(200);
    await log.process('job hold-check', () => runHoldCheckJob(deps));
    await log.process('job summary-copy', () => runSummaryCopy(deps));
    await log.process('job drive-statistics', () => runDriveStatistics(deps));
    await log.process('job summary-rebuild', () => runSummaryRebuild(deps, { driveCode: Z0 }));
  });

  it('TC-R1-36-11 (b) the print copy, the PDF and the messages of an application', async () => {
    const w = world();
    await editDrive(w, DDOC);
    const c = await w.capp();
    const who = await submittedOn(w, c, DDOC, E1);
    await moveTo(w, c, who, E_MID);
    const added = await editUpload(c, who.cookie, DDOC);
    expect(added.status, added.text).toBe(200);
    const token = await editToken(w, c, who, DDOC);
    const saved = await save(c, who.cookie, DDOC, body(token, TO_O));
    expect(saved.status, saved.text).toBe(200);
    setClock(w, E_MID);

    const store = createFileStore(filesConfig());
    const deps = { centralDatabaseUrl: w.pg.appUrl, logger: SILENT };
    const target = { driveCode: DDOC, applicationId: who.applicationId };
    try {
      const queued = (): Promise<boolean> => Promise.resolve(true);
      await log.process('job file-print-sweep', () => runPrintSweep(deps, queued));
      await log.process('job documents-sweep', () =>
        runDocumentsSweep(
          { ...deps, confirmations: true },
          { pdf: queued, confirmation: queued, editNotice: queued },
        ),
      );
      await log.process('job print-copy', async () => {
        for (const { id } of await fileRows(DDOC, who.id)) {
          await runPrintCopy(
            { ...deps, store },
            { driveCode: DDOC, fileId: String(id) },
            { jobId: `print-${String(id)}`, ...LAST },
          );
        }
      });
      await log.process('job application-pdf', async () => {
        const made = await runApplicationPdf(
          { ...deps, store, renderer: createFakeRenderer(), checksumKey: K1 },
          { ...target, editNo: 1 },
          { jobId: 'pdf-1', ...LAST },
        );
        expect(made).toEqual({ status: 'made' });
      });
      await withNotifier(w, async (notifier) => {
        const messages = { ...deps, notifier, now: () => w.now() };
        await log.process('job confirmation', () =>
          runConfirmation(messages, target, { jobId: 'confirmation-1', ...LAST }),
        );
        await log.process('job edit-notice', () =>
          runEditNotice(messages, { ...target, editNo: 1 }, { jobId: 'notice-1', ...LAST }),
        );
      });
    } finally {
      store.close();
    }
  });

  it('TC-R1-36-11 (c) the link, the check, the daily copy and the anchor of the audit log', async () => {
    const w = world();
    const s3 = await startObjectStore();
    const { endpoint, region } = s3;
    const root = new S3Client({
      endpoint,
      region,
      credentials: s3.rootKeys,
      forcePathStyle: true,
    });
    try {
      const bucket = 'prb-audit-acceptance';
      await root.send(
        new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }),
      );
      const store = createS3AuditStore({ bucket, endpoint, region, ...s3.workerKeys });
      const clock = new Date(`${istDay(new Date(Date.now() + DAY_MS))}T01:00:00+05:30`);
      const deps = {
        centralDatabaseUrl: w.pg.appUrl,
        logger: SILENT,
        now: () => clock,
        store,
        retentionDays: 3650,
      };
      await log.process('job audit-link', () => runAuditLink(deps));
      await log.process('job audit-daily-copy', () => runAuditDailyCopy(deps));
      await log.process('job audit-anchor', () => runAuditAnchor(deps));
      await log.process('job audit-chain-check', () =>
        runAuditChainCheck({ ...deps, unlinkedMaxAgeMinutes: 60 }),
      );
    } finally {
      root.destroy();
      await s3.stop();
    }
  });

  it('TC-R1-36-11 (d) the ping, the alert to the super admins and the send of a message', async () => {
    const w = world();
    await w.staff('SA1');
    // The trigger of a new version makes 1 alert row for each super admin.
    await withMigrator(w, async (client) => {
      await client.query('begin');
      await client.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'R1-36', true)",
      );
      await client.query(
        "insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 99, encode(sha256('{}'), 'hex'), '{}', $1 || '.v99')",
        [Z0],
      );
      await client.query('commit');
    });
    const { worker } = await startRealWorker(w);
    try {
      await log.process('job system-ping', () => runInWorker(w, 'system', 'system.ping'));
      await log.process('job drive-alert', () => runInWorker(w, 'drive-alert', 'drive-alert'));
      await log.process('job notification-send', () => w.idle());
      const sent = await withAdmin(w.pg, 'prb_central', (client) =>
        client.query("select from public.notification_log where purpose = 'drive_config_alert'"),
      );
      expect(sent.rowCount).toBeGreaterThan(0);
    } finally {
      await worker.close();
    }
  });

  it('TC-R1-36-11 (e) each job is proved', () => {
    log.expectAreaProved();
  });
});
