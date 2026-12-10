// R1-39, audit gate (design §14): a job that the worker takes from the queue Redis still writes
// its audit rows. RA is the Redis of REDIS_URL, RQ the Redis of REDIS_QUEUE_URL.
import { randomBytes } from 'node:crypto';
import {
  APP,
  CTX_C,
  F1,
  driveDb,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES } from '../src/queues.js';
import { startWorker } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');

let ra: OwnRedis;
let rq: OwnRedis;
let world: AuditWorld;

beforeAll(async () => {
  [ra, rq, world] = await Promise.all([startOwnRedis(), startOwnRedis(), startAuditWorld()]);
  await world.stateA();
});

afterAll(async () => {
  await Promise.all([ra.stop(), rq.stop(), world.stop()]);
});

interface AuditRow {
  action: string;
  actor_id: string;
  actor_role: string;
}

async function auditRows(database: string, action: string): Promise<AuditRow[]> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<AuditRow>(
      'select action, actor_id, actor_role from audit_event where action = $1 order by id',
      [action],
    );
    return found.rows;
  });
}

// 1 audited insert of the application A-0001 (the first row of F1) as prb_app, with the context
// CTX_C (as summary-jobs.test.ts makes it): 1 unprocessed summary_outbox row.
async function insertA0001(): Promise<void> {
  const r = F1[0];
  if (r?.applicationNo !== 'A-0001') throw new Error('F1 does not start with A-0001');
  await withLogin(world, APP, DRIVE_A, async (client) => {
    await client.query('begin');
    await client.query(
      "select pg_catalog.set_config('prb.actor_id', $1, true), pg_catalog.set_config('prb.actor_role', $2, true), pg_catalog.set_config('prb.ip', $3, true), pg_catalog.set_config('prb.device', '', true), pg_catalog.set_config('prb.request_id', $4, true), pg_catalog.set_config('prb.reason', '', true), pg_catalog.set_config('prb.order_no', '', true)",
      [CTX_C.actorId, CTX_C.actorRole, CTX_C.ip, CTX_C.requestId],
    );
    await client.query(
      'insert into application (application_no, name, candidate_id, state, stage, payment_state, caste, gender, district, post) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
      [
        r.applicationNo,
        `Test ${r.applicationNo}`,
        r.candidateId,
        r.state,
        r.stage,
        r.paymentState,
        r.caste,
        r.gender,
        r.district,
        r.post,
      ],
    );
    await client.query(
      'insert into public.audit_event (actor_id, actor_role, action, object_type, object_id, ip, request_id) values ($1, $2, $3, $4, $5, $6::inet, $7)',
      [
        CTX_C.actorId,
        CTX_C.actorRole,
        CTX_C.action,
        CTX_C.objectType,
        r.applicationNo,
        CTX_C.ip,
        CTX_C.requestId,
      ],
    );
    await client.query('commit');
  });
}

describe('the audit rows of a job on the queue Redis (R1-39)', () => {
  it('TC-R1-39-39 a job from the queue Redis writes its audit rows', async () => {
    await insertA0001();
    const prefix = `t39-${randomBytes(4).toString('hex')}`;
    const config = loadWorkerConfig({
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: world.appUrl,
      REDIS_URL: ra.url,
      REDIS_QUEUE_URL: rq.url,
      LOG_LEVEL: 'info',
      AUDIT_S3_BUCKET: 'prb-audit-test',
      AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
      AUDIT_RETENTION_DAYS: '3650',
      ...notifyTestEnv(),
    });
    const centralBefore = (await auditRows(CENTRAL, 'summary.copy')).length;
    const driveBefore = (await auditRows(DRIVE_A, 'summary.outbox_processed')).length;
    const queue = new Queue(QUEUES.summaryCopy, { connection: { url: rq.url }, prefix });
    const events = new QueueEvents(QUEUES.summaryCopy, { connection: { url: rq.url }, prefix });
    const admin = new Redis(ra.url);
    const worker = startWorker(config, { prefix, schedule: false, logStream: new LogCapture() });
    try {
      await events.waitUntilReady();
      const job = await queue.add(QUEUES.summaryCopy, {});
      const result = (await job.waitUntilFinished(events, 10_000)) as {
        entries: { drive: string; status: string; processed: number; written: number }[];
      };

      const entry = result.entries.find((e) => e.drive === 'drive_a');
      expect(entry).toMatchObject({ status: 'copied', processed: 1, written: 1 });
      const summary = await withAdmin(world, CENTRAL, async (client) => {
        const found = await client.query<{ application_no: string }>(
          "select application_no from candidate_summary where drive_code = 'drive_a'",
        );
        return found.rows.map((row) => row.application_no);
      });
      expect(summary).toEqual(['A-0001']);
      const central = await auditRows(CENTRAL, 'summary.copy');
      const drive = await auditRows(DRIVE_A, 'summary.outbox_processed');
      expect(central.slice(centralBefore)).toEqual([
        { action: 'summary.copy', actor_id: 'summary-copy', actor_role: 'system' },
      ]);
      expect(drive.slice(driveBefore)).toEqual([
        { action: 'summary.outbox_processed', actor_id: 'summary-copy', actor_role: 'system' },
      ]);
      expect(await admin.dbsize()).toBe(0);
    } finally {
      // The worker can hang on a Redis that does not answer: do not wait for it more than 10 s.
      await Promise.race([
        worker.then((running) => running.close()),
        new Promise((resolve) => setTimeout(resolve, 10_000)),
      ]);
      admin.disconnect();
      await events.close();
      await queue.close();
    }
  });
});
