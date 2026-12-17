// The documents sweep (R1-17 Task 8) on a real PostgreSQL, with recording `add` functions. The
// jobs run with the fake renderer and a fake notifier.
import type { EnqueueInput, Notifier } from '@prb/notify';
import { MIGRATOR, addUnreadyDrives, driveDb, withLogin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { runConfirmation } from '../src/jobs/confirmation-job.js';
import { runApplicationPdf } from '../src/jobs/pdf-job.js';
import type { DocumentJobData } from '../src/jobs/queue.js';
import { runDocumentsSweep } from '../src/jobs/sweep-job.js';
import { createFakeRenderer } from '../src/test-support/fake-renderer.js';
import { A11 } from '../src/test-support/seed.js';
import { DATABASE, DRIVE, useDocumentsWorld, type DocumentsWorld } from './support/world.js';

const world = useDocumentsWorld();

interface Recorder {
  pdf: DocumentJobData[];
  confirmation: DocumentJobData[];
  editNotice: DocumentJobData[];
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
    editNotice: (data: DocumentJobData) => Promise<boolean>;
  };
}

/** `add` functions that record each call and return true (or throw for the IDs of `fail`). */
function recorder(fail: readonly string[] = []): Recorder {
  const record: Recorder = {
    pdf: [],
    confirmation: [],
    editNotice: [],
    add: {
      pdf(data) {
        record.pdf.push(data);
        if (fail.includes(data.applicationId)) return Promise.reject(new Error('queue down'));
        return Promise.resolve(true);
      },
      confirmation(data) {
        record.confirmation.push(data);
        if (fail.includes(data.applicationId)) return Promise.reject(new Error('queue down'));
        return Promise.resolve(true);
      },
      // R1-22: the third adder (no test of R1-17 has an edit).
      editNotice(data) {
        record.editNotice.push(data);
        return Promise.resolve(true);
      },
    },
  };
  return record;
}

function sweepDeps(w: DocumentsWorld, confirmations = true) {
  return { centralDatabaseUrl: w.audit.appUrl, logger: w.logger, confirmations };
}

function lines(w: DocumentsWorld, event: string) {
  return w.logs.filter((entry) => entry.fields.event === event);
}

function fakeNotifier(): Notifier & { inputs: EnqueueInput[] } {
  const inputs: EnqueueInput[] = [];
  return {
    inputs,
    enqueue(input) {
      inputs.push(input);
      return Promise.resolve({ jobId: input.jobId ?? '' });
    },
  };
}

describe('runDocumentsSweep', () => {
  it('TC-R1-17-30 the sweep adds each missing job 1 time', async () => {
    const w = world();
    const a1 = await w.seed({ paymentState: 'not_required' });
    const a11 = await w.seed({ candidate: A11, paymentState: 'not_required' });
    const ids = [a1.applicationId, a11.applicationId];
    const first = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), first.add)).resolves.toEqual({
      pdfQueued: 2,
      confirmationQueued: 2,
    });
    const expected = ids.map((applicationId) => ({ driveCode: DRIVE, applicationId }));
    expect(first.pdf).toEqual(expected);
    expect(first.confirmation).toEqual(expected);
    expect(lines(w, 'documents_sweep_run').map((entry) => entry.fields)).toEqual([
      { event: 'documents_sweep_run', pdfQueued: 2, confirmationQueued: 2 },
    ]);

    const pdfDeps = {
      centralDatabaseUrl: w.audit.appUrl,
      store: w.store,
      renderer: createFakeRenderer(),
      logger: w.logger,
    };
    const confirmationDeps = {
      centralDatabaseUrl: w.audit.appUrl,
      notifier: fakeNotifier(),
      logger: w.logger,
    };
    for (const data of expected) {
      const run = { jobId: `job-${data.applicationId}`, lastAttempt: false };
      await expect(runApplicationPdf(pdfDeps, data, run)).resolves.toEqual({ status: 'made' });
      await expect(runConfirmation(confirmationDeps, data, run)).resolves.toEqual({
        status: 'queued',
      });
    }

    const second = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), second.add)).resolves.toEqual({
      pdfQueued: 0,
      confirmationQueued: 0,
    });
    expect(second.pdf).toEqual([]);
    expect(second.confirmation).toEqual([]);
  });

  it('TC-R1-17-14 the sweep adds no job for a draft', async () => {
    const w = world();
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application (application_no, name, candidate_id, state, payment_state) values ('WC24009999', 'DRAFT ROW', 'draft-candidate', 'draft', 'not_required')",
      ),
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application_draft (candidate_id, config_version, rules_version) values ('draft-candidate', 1, 'drive_a.v1')",
      ),
    );
    const record = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), record.add)).resolves.toEqual({
      pdfQueued: 0,
      confirmationQueued: 0,
    });
    expect(record.pdf).toEqual([]);
    expect(record.confirmation).toEqual([]);
  });

  it('TC-R1-17-40 the sweep adds no confirmation for an application that is not complete', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'pending' });
    const record = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), record.add)).resolves.toEqual({
      pdfQueued: 1,
      confirmationQueued: 0,
    });
    expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId }]);
    expect(record.confirmation).toEqual([]);
  });

  it('TC-R1-17-30 without the notification settings the sweep adds no confirmation', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const record = recorder();
    await expect(runDocumentsSweep(sweepDeps(w, false), record.add)).resolves.toEqual({
      pdfQueued: 1,
      confirmationQueued: 0,
    });
    expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId }]);
    expect(record.confirmation).toEqual([]);
  });

  it('TC-R1-17-30 an add that throws does not stop the other IDs', async () => {
    const w = world();
    const a1 = await w.seed({ paymentState: 'not_required' });
    const a11 = await w.seed({ candidate: A11, paymentState: 'not_required' });
    const record = recorder([a1.applicationId]);
    await expect(runDocumentsSweep(sweepDeps(w), record.add)).resolves.toEqual({
      pdfQueued: 1,
      confirmationQueued: 1,
    });
    expect(record.pdf.map((data) => data.applicationId)).toEqual([
      a1.applicationId,
      a11.applicationId,
    ]);
    const failed = lines(w, 'documents_sweep_add_failed');
    expect(failed.map((entry) => entry.fields)).toEqual([
      {
        event: 'documents_sweep_add_failed',
        driveCode: DRIVE,
        applicationId: a1.applicationId,
        errorName: 'Error',
      },
      {
        event: 'documents_sweep_add_failed',
        driveCode: DRIVE,
        applicationId: a1.applicationId,
        errorName: 'Error',
      },
    ]);
    expect(JSON.stringify(w.logs)).not.toContain('queue down');
  });

  it('TC-R1-17-30 the sweep reads the todo list: a drive with many done applications reads none of them', async () => {
    const w = world();
    const pdfDeps = {
      centralDatabaseUrl: w.audit.appUrl,
      store: w.store,
      renderer: createFakeRenderer(),
      logger: w.logger,
    };
    const confirmationDeps = {
      centralDatabaseUrl: w.audit.appUrl,
      notifier: fakeNotifier(),
      logger: w.logger,
    };
    // 6 applications, each done: its PDF row and its 2 message rows.
    for (let index = 0; index < 6; index += 1) {
      const number = String(index).padStart(2, '0');
      const candidate = {
        ...A11,
        mobile: `98766700${number}`,
        email: `done${number}@example.test`,
        applicationNo: `WC2400070${String(index)}`,
      };
      const { applicationId } = await w.seed({ candidate, paymentState: 'not_required' });
      const data = { driveCode: DRIVE, applicationId };
      const run = { jobId: `job-${applicationId}`, lastAttempt: false };
      await expect(runApplicationPdf(pdfDeps, data, run)).resolves.toEqual({ status: 'made' });
      await expect(runConfirmation(confirmationDeps, data, run)).resolves.toEqual({
        status: 'queued',
      });
    }
    const todoCount = async (): Promise<number> => {
      const [row] = await w.sql<{ n: number }>(DATABASE, (client) =>
        client.query('select count(*)::int as n from document_todo'),
      );
      return row?.n ?? -1;
    };
    // The inserts of the jobs deleted each todo row: the sweep reads 0 rows and adds nothing.
    expect(await todoCount()).toBe(0);
    const record = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), record.add)).resolves.toEqual({
      pdfQueued: 0,
      confirmationQueued: 0,
    });
    expect(record.pdf).toEqual([]);
    expect(record.confirmation).toEqual([]);

    // The list comes from the todo table only: a submitted application with no todo row is not
    // read.
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    expect(await todoCount()).toBe(2);
    await w.sql(DATABASE, (client) =>
      client.query('delete from document_todo where application_id = $1::bigint', [applicationId]),
    );
    // A todo row of a done application (a race of the trigger and the insert) adds no job.
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into document_todo (application_id, kind) select application_id, kind from (select min(application_id) as application_id from application_document) d, (values ('application_pdf'), ('confirmation')) k(kind)",
      ),
    );
    expect(await todoCount()).toBe(2);
    const again = recorder();
    await expect(runDocumentsSweep(sweepDeps(w), again.add)).resolves.toEqual({
      pdfQueued: 0,
      confirmationQueued: 0,
    });
  });

  // This test changes the drive registry; it restores it at its end, so the order of the tests
  // does not matter.
  it('TC-R1-17-30 a drive that is not ready is not read, and a drive that fails does not stop the others', async () => {
    const w = world();
    await addUnreadyDrives(w.audit);
    try {
      await withLogin(w.audit, MIGRATOR, 'prb_central', async (client) => {
        // A ready drive whose database does not exist: its read fails.
        await client.query(
          "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_z9', $1, $2, $3, 'ready')",
          [w.audit.host, w.audit.port, driveDb('drive_z9')],
        );
      });
      const { applicationId } = await w.seed({ paymentState: 'not_required' });
      const record = recorder();
      await expect(runDocumentsSweep(sweepDeps(w), record.add)).resolves.toEqual({
        pdfQueued: 1,
        confirmationQueued: 1,
      });
      expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId }]);
      const failed = lines(w, 'documents_sweep_drive_failed');
      expect(failed.map((entry) => entry.fields.driveCode)).toEqual(['drive_z9']);
      for (const entry of failed) {
        expect(Object.keys(entry.fields).sort()).toEqual(
          ['driveCode', 'errorCode', 'errorName', 'event'].filter(
            (key) => key !== 'errorCode' || 'errorCode' in entry.fields,
          ),
        );
      }
    } finally {
      // The registry of the world again: drive_a and drive_b only (a test setup, no audit row).
      await w.sql('prb_central', (client) =>
        client.query(
          "delete from drive_database where drive_code in ('drive_c1', 'drive_f1', 'drive_z9')",
        ),
      );
    }
  });

  it('TC-R1-17-30 applications that keep failing do not stop a newer one (keyset cursor)', async () => {
    const w = world();
    // 3 older applications whose jobs keep failing (no row is ever written) and 1 newer one.
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const candidate = {
        ...A11,
        mobile: `98766200${String(index).padStart(2, '0')}`,
        email: `keyset${String(index)}@example.test`,
        applicationNo: `WC2400010${String(index)}`,
      };
      ids.push((await w.seed({ candidate, paymentState: 'not_required' })).applicationId);
    }
    const newer = ids[3];
    const deps = { ...sweepDeps(w), limit: 2, cursors: new Map<string, string>() };
    const seen = { pdf: [] as string[], confirmation: [] as string[] };
    for (let run = 0; run < 2; run += 1) {
      const record = recorder();
      await runDocumentsSweep(deps, record.add);
      seen.pdf.push(...record.pdf.map((data) => data.applicationId));
      seen.confirmation.push(...record.confirmation.map((data) => data.applicationId));
    }
    expect(seen.pdf).toEqual(ids);
    expect(seen.confirmation).toEqual(ids);
    expect(seen.pdf).toContain(newer);
    // A run that returns fewer than the limit: the next run starts again from the oldest.
    const third = recorder();
    await runDocumentsSweep(deps, third.add);
    expect(third.pdf).toEqual([]);
    const fourth = recorder();
    await runDocumentsSweep(deps, fourth.add);
    expect(fourth.pdf.map((data) => data.applicationId)).toEqual(ids.slice(0, 2));
  });

  it('TC-R1-17-30 a confirmation read that fails does not skip the PDF page (item gate run 3, G3)', async () => {
    const w = world();
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const candidate = {
        ...A11,
        mobile: `98766300${String(index).padStart(2, '0')}`,
        email: `page${String(index)}@example.test`,
        applicationNo: `WC2400020${String(index)}`,
      };
      ids.push((await w.seed({ candidate, paymentState: 'not_required' })).applicationId);
    }
    const deps = { ...sweepDeps(w), limit: 2, cursors: new Map<string, string>() };
    // The read of the confirmation todo fails in the first run (a test change as the superuser).
    await w.sql(DATABASE, (client) =>
      client.query('alter table application_message rename to application_message_off'),
    );
    const first = recorder();
    try {
      await runDocumentsSweep(deps, first.add);
    } finally {
      await w.sql(DATABASE, (client) =>
        client.query('alter table application_message_off rename to application_message'),
      );
    }
    // The PDF page of the first run is added; the confirmation page is not read.
    expect(first.pdf.map((data) => data.applicationId)).toEqual(ids.slice(0, 2));
    expect(first.confirmation).toEqual([]);
    expect(lines(w, 'documents_sweep_drive_failed').map((entry) => entry.fields.driveCode)).toEqual(
      [DRIVE],
    );
    // The next run reads the next PDF page and the first confirmation page.
    const second = recorder();
    await runDocumentsSweep(deps, second.add);
    expect(second.pdf.map((data) => data.applicationId)).toEqual(ids.slice(2));
    expect(second.confirmation.map((data) => data.applicationId)).toEqual(ids.slice(0, 2));
  });
});
