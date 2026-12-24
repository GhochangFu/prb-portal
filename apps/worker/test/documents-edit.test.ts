// R1-22 Task 5 (design §8.6, §12.3, §18; item plan P18, P19): the PDF and the notice of an edit
// through Redis, the worker, PostgreSQL and a real S3 store. The API of the edit (Task 6) is not in
// the worker: each test makes the edit by SQL as the database owner, as migration 0018 permits
// (`update application set ..., edit_count = n` and 1 row of application_edit). The triggers
// document_todo are enabled always, so the update adds the todo rows as the edit service does.
import { documentJobOptions } from '@prb/documents/jobs';
import type { SeedOptions } from '@prb/documents/test-support';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_JOBS } from '../src/queues.js';
import {
  DRIVE,
  useDocumentsWorld,
  type DocumentsWorld,
  type SeedInput,
} from './documents-world.js';

const world = useDocumentsWorld();

/** E1 of the R1-22 test cases (synthetic). */
const E1: SeedOptions['candidate'] = {
  name: 'RITWIK SAHA',
  fatherName: 'TAPAN SAHA',
  motherName: null,
  gender: 'male',
  mobile: '9876620001',
  email: 'e1@example.test',
  applicationNo: 'TE24000001',
  place: 'Kolkata',
  language: 'en',
};

/** The seed drive with the edit fields. Each seed of this file uses it (1 version 1 per file). */
function editSeed(extra: SeedInput = {}): SeedInput {
  return {
    paymentState: 'not_required',
    ...extra,
    edit: (config) => {
      const window = config.editWindow as Record<string, unknown>;
      config.editWindow = {
        ...window,
        fields: ['category', 'class_x_year'],
        categoryChanges: [{ from: 'G', to: ['O', 'A'] }],
      };
    },
  };
}

/** Edit `editNo` by SQL as the owner (class_x_year 2011 + editNo), with an optional snapshot. */
async function editByOwner(
  w: DocumentsWorld,
  applicationId: string,
  editNo: number,
  snapshot?: unknown,
): Promise<void> {
  await w.asOwner(async (client) => {
    await client.query(
      "update application set extra_fields = jsonb_set(extra_fields, '{class_x_year}', to_jsonb($2::int)), edit_count = $3, profile_snapshot = coalesce($4::jsonb, profile_snapshot) where id = $1::bigint",
      [
        applicationId,
        2011 + editNo,
        editNo,
        snapshot === undefined ? null : JSON.stringify(snapshot),
      ],
    );
    await client.query(
      "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, $2, $2, $2 + 1, config_version, '{}'::jsonb, '{}'::jsonb, candidate_id, now() from application where id = $1::bigint",
      [applicationId, editNo],
    );
  });
}

async function sweep(w: DocumentsWorld): Promise<unknown> {
  const id = await w.addSweepJob();
  const result = await w.waitForJob(w.sweepQueue, id);
  expect(result.state).toBe('completed');
  await w.untilIdle();
  return result.returnvalue;
}

interface EditRow {
  kind: string;
  edit_no: number;
  channel: string;
  state: string;
}

function editRows(w: DocumentsWorld, applicationId: string): Promise<EditRow[]> {
  return w.asOwner(async (client) => {
    const result = await client.query<EditRow>(
      "select kind, edit_no, channel, state from application_message where application_id = $1::bigint and kind = 'edit' order by edit_no, channel desc",
      [applicationId],
    );
    return result.rows;
  });
}

function documentEdits(w: DocumentsWorld, applicationId: string): Promise<number[]> {
  return w.asOwner(async (client) => {
    const result = await client.query<{ edit_no: number }>(
      'select edit_no from application_document where application_id = $1::bigint order by id',
      [applicationId],
    );
    return result.rows.map((row) => row.edit_no);
  });
}

describe('R1-22 the edit jobs in the worker', () => {
  it('TC-R1-22-45 (b) a failed PDF job of version 1 stays; the PDF job of the edit has another ID and completes', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const stored = await w.asOwner(async (client) => {
      const result = await client.query<{ snapshot: unknown }>(
        'select profile_snapshot as snapshot from application where id = $1::bigint',
        [applicationId],
      );
      return result.rows[0]?.snapshot;
    });
    // A snapshot that the job cannot read: the PDF job of version 1 fails with a permanent error.
    await w.asOwner((client) =>
      client.query("update application set profile_snapshot = '{}'::jsonb where id = $1::bigint", [
        applicationId,
      ]),
    );
    await w.start();
    await sweep(w);
    const v1 = documentJobOptions(DOCUMENT_JOBS.applicationPdf, {
      driveCode: DRIVE,
      applicationId,
    });
    expect(await w.waitForJob(w.documentsQueue, v1.jobId)).toMatchObject({
      state: 'failed',
      failedReason: 'snapshot_unreadable',
    });
    // The sweep leaves the failed job of version 1.
    expect(await sweep(w)).toMatchObject({ pdfQueued: 0 });

    await editByOwner(w, applicationId, 1, stored);
    expect(await sweep(w)).toMatchObject({ pdfQueued: 1 });
    const v2 = documentJobOptions(DOCUMENT_JOBS.applicationPdf, {
      driveCode: DRIVE,
      applicationId,
      editNo: 1,
    });
    expect(v2.jobId).toBe(`pdf-${DRIVE}-${applicationId}-e1`);
    expect(await w.waitForJob(w.documentsQueue, v2.jobId)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'made' },
    });
    expect(await w.waitForJob(w.documentsQueue, v1.jobId)).toMatchObject({ state: 'failed' });
    expect(await documentEdits(w, applicationId)).toEqual([1]);
  });

  it('TC-R1-22-49 (by hand) the sweep sends 1 notice of the edit; the PDF job of the edit added again makes no row', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    await w.start();
    await sweep(w);
    expect(await documentEdits(w, applicationId)).toEqual([0]);
    expect(w.sms.sent).toHaveLength(1);
    await editByOwner(w, applicationId, 1);
    await sweep(w);
    await w.untilIdle();
    expect(await documentEdits(w, applicationId)).toEqual([0, 1]);
    expect(await editRows(w, applicationId)).toEqual([
      { kind: 'edit', edit_no: 1, channel: 'sms', state: 'queued' },
      { kind: 'edit', edit_no: 1, channel: 'email', state: 'queued' },
    ]);
    const noticeId = documentJobOptions(DOCUMENT_JOBS.editNotice, {
      driveCode: DRIVE,
      applicationId,
      editNo: 1,
    }).jobId;
    expect(await w.waitForJob(w.documentsQueue, noticeId)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'queued' },
    });
    await w.until(() => w.sms.sent.length === 2 && w.email.sent.length === 2);
    expect(w.sms.sent[1]?.text).toBe(
      'Your Application form Sl.No - WC24000001 is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
    );
    // The SMS is the same as the confirmation SMS. Only the e-mail shows that this is an edit.
    expect(w.email.sent[0]?.text).not.toContain('was changed');
    expect(w.email.sent[1]?.text).toContain('was changed');

    const again = await w.addJob(DOCUMENT_JOBS.applicationPdf, {
      driveCode: DRIVE,
      applicationId,
      editNo: 1,
    });
    expect(await w.waitForJob(w.documentsQueue, again)).toMatchObject({
      state: 'completed',
      returnvalue: { status: 'exists' },
    });
    await sweep(w);
    await sweep(w);
    expect(await documentEdits(w, applicationId)).toEqual([0, 1]);
    expect(await editRows(w, applicationId)).toHaveLength(2);
    expect(w.sms.sent).toHaveLength(2);
    expect(w.email.sent).toHaveLength(2);
  });

  it('TC-R1-22-56 (worker) the worker log holds no value of the candidate, no key and no link', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed({ candidate: E1 }));
    await w.start({ env: { LOG_LEVEL: 'debug' } });
    await sweep(w);
    await editByOwner(w, applicationId, 1);
    await sweep(w);
    await w.untilIdle();
    expect(await editRows(w, applicationId)).toHaveLength(2);
    const events = w.lines().map((line) => String(line.event));
    expect(events).toContain('edit_notice_queued');
    const text = w.logText();
    for (const value of [
      'RITWIK',
      'TAPAN',
      '1995-06-15',
      '9876620001',
      'e1@example.test',
      'TE24000001',
      'documents/',
      'X-Amz-Signature',
      'sig=',
      'was changed',
      'successfully submitted',
      'পরিবর্তন করা হয়েছে',
    ]) {
      expect(text, value).not.toContain(value);
    }
  });
});
