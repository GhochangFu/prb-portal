// The whole flow of a photo (R1-15): link, upload, confirm, the print copy of the real worker,
// and the audit of each step. The worker is the real one (startWorker) with the queue prefix of
// the world. TC-R1-15-51 runs with a second Redis for the queues, which is stopped.
import { checkAuditChain } from '@prb/audit';
import { F1 } from '@prb/files/test-support';
import { driveDb } from '@prb/test-world';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { eventsOf } from '../account-world.js';
import { startRealWorker, type RealWorker } from '../queue-redis-world.js';
import {
  P1,
  T1,
  confirm,
  driveChanges,
  driveEvents,
  fileRows,
  filesSettings,
  link,
  linkOf,
  printJobs,
  putFile,
  readDraft,
  setClock,
  up,
  useFilesWorld,
  withDraft,
} from '../files-world.js';

const world = useFilesWorld({ queueRedis: 'own' });

const DBW = 'wbp_cons_2024';
const TABLES = ['audit_event', 'audit_change'] as const;
const WAIT_MS = 30_000;
const TEST_TIMEOUT_MS = 120_000;

async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  const end = Date.now() + WAIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`${what}: not true after ${String(WAIT_MS)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('the whole flow of a photo: API, storage and worker', () => {
  it(
    'TC-R1-15-41 the audit log has each step of an upload and the chain check passes',
    async () => {
      const w = world();
      setClock(w, T1);
      const c = await w.c();
      const p1 = await withDraft(w, c, P1);

      // The worker is not started: the job waits in the queue.
      const L = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
      expect((await putFile(L, F1)).status).toBe(200);
      const draft = await readDraft(c, p1.cookie, DBW);
      const done = await confirm(
        c,
        p1.cookie,
        DBW,
        L.uploadId,
        (draft.body as { version: number }).version,
      );
      expect(done.status, done.text).toBe(200);
      expect((await printJobs()).length).toBe(1);

      let worker: RealWorker | undefined;
      try {
        worker = await startRealWorker(w, filesSettings());
        await until(
          async () => (await fileRows(DBW, p1.id)).at(0)?.print_state === 'made',
          'the print copy',
        );
      } finally {
        await worker?.worker.close();
      }

      // The draft start is before the upload steps.
      const [started, ...events] = await driveEvents(w, DBW);
      expect(started?.action).toBe('application.draft_started');
      expect(events.map((row) => row.action)).toEqual([
        'application.file_link_issued',
        'application.file_added',
        'application.file_print_copy_made',
      ]);
      const made = events[2];
      expect(made).toMatchObject({ actor_role: 'system', actor_id: 'file-print', ip: null });
      for (const event of events) expect(event.object_type).toBe('application_file');
      const changes = await driveChanges(w, DBW, 'application_file');
      expect(changes.map((row) => row.operation)).toEqual(['INSERT', 'UPDATE', 'UPDATE']);

      await w.pg.link(driveDb(DBW));
      for (const table of TABLES) {
        const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(DBW), table });
        expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'TC-R1-15-51 a confirm does not depend on the queue Redis',
    async () => {
      const w = world();
      setClock(w, T1);
      const c = await w.c();
      const p1 = await withDraft(w, c, P1);

      await w.rq.stopServer();
      let res;
      try {
        res = await up(c, p1.cookie, DBW, 'photo', F1);
      } finally {
        await w.rq.startServer();
      }
      expect(res.status, res.text).toBe(200);
      expect(eventsOf(c, 'print_job_not_queued')).toHaveLength(1);
      const rows = await fileRows(DBW, p1.id);
      expect(rows.map((row) => [row.state, row.print_state])).toEqual([['checked', 'none']]);

      // The sweep of the worker adds the job: 1 job added by hand.
      const worker = await startRealWorker(w, filesSettings());
      const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
      const sweep = new Queue('file-print-sweep', { connection, prefix: w.queuePrefix });
      try {
        await sweep.add('file-print-sweep', {});
        await until(
          async () => (await fileRows(DBW, p1.id)).at(0)?.print_state === 'made',
          'the print copy after the sweep',
        );
      } finally {
        await sweep.close();
        connection.disconnect();
        await worker.worker.close();
      }
      expect((await fileRows(DBW, p1.id)).at(0)?.print_state).toBe('made');
    },
    TEST_TIMEOUT_MS,
  );
});
