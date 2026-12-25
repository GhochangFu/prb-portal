// R1-22 Task 5 (design §8.6, §12.3, §18; item plan P18, P19): the PDF and the notice of each edit
// of a submitted application, on a real PostgreSQL and SeaweedFS with the fake renderer. The API of
// the edit (Task 6) is not in this package: each test makes the edit by SQL as the database owner,
// as migration 0018 permits (`update application set ..., edit_count = n` and 1 row of
// application_edit). The triggers document_todo are enabled always, so the update adds the todo
// rows as the edit service does. The drive is the seed drive with `editWindow.fields`
// (category, class_x_year); the values are synthetic.
import { openAuditDatabases } from '@prb/audit';
import { createTemplateRenderer, type EnqueueInput, type Notifier } from '@prb/notify';
import { describe, expect, it } from 'vitest';
import { readCurrentDocument } from '../src/index.js';
import {
  documentJobOptions,
  editNoticeJobId,
  parseDocumentJobData,
  runApplicationPdf,
  runConfirmation,
  runDocumentsSweep,
  runEditNotice,
  type DocumentJobData,
} from '../src/jobs/index.js';
import { DocumentJobError } from '../src/jobs/errors.js';
import { documentModelOf, sourceDigestOf } from '../src/model.js';
import { createFakeRenderer, type FakeRenderer } from '../src/test-support/fake-renderer.js';
import { A10, A11, viewA1 } from '../src/test-support/seed.js';
import {
  DATABASE,
  DRIVE,
  sha256,
  useDocumentsWorld,
  useNotificationQueue,
  type DocumentsWorld,
  type SeedInput,
} from './support/world.js';

const world = useDocumentsWorld();
const queueWorld = useNotificationQueue();

/** The digest of viewA1 with the source of TC-R1-17-15, made by the code of `main` (no editNo). */
const MAIN_DIGEST = '5322a4230ac6a7078fc9a3802b0aad5c98f8c214d589e96d3b1d3a316454121c';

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

/**
 * Edit `editNo` of the application by SQL as the owner: class_x_year 2011 + editNo, category O for
 * edit 1 and A for edit 2, edit_count = editNo, and the edit record.
 */
async function editByOwner(
  w: DocumentsWorld,
  applicationId: string,
  editNo: number,
): Promise<void> {
  const year = 2011 + editNo;
  const category = editNo === 1 ? 'O' : 'A';
  await w.sql(DATABASE, (client) =>
    client.query(
      "update application set caste = $2, extra_fields = jsonb_set(extra_fields, '{class_x_year}', to_jsonb($3::int)), edit_count = $4 where id = $1::bigint",
      [applicationId, category, year, editNo],
    ),
  );
  await w.sql(DATABASE, (client) =>
    client.query(
      "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, $2, $2, $2 + 1, config_version, jsonb_build_object('class_x_year', $3::int - 1), jsonb_build_object('class_x_year', $3::int), candidate_id, now() from application where id = $1::bigint",
      [applicationId, editNo, year],
    ),
  );
}

interface PdfDocumentRow {
  id: string;
  edit_no: number;
  source_digest: string;
  object_key: string;
  sha256: string;
}

function pdfRows(w: DocumentsWorld, applicationId: string): Promise<PdfDocumentRow[]> {
  return w.sql<PdfDocumentRow>(DATABASE, (client) =>
    client.query(
      'select id::text as id, edit_no, source_digest, object_key, sha256 from application_document where application_id = $1::bigint order by id',
      [applicationId],
    ),
  );
}

interface EditMessageRow {
  kind: string;
  edit_no: number;
  channel: string;
  state: string;
  template_code: string;
  job_id: string | null;
}

function messageRows(w: DocumentsWorld, applicationId: string): Promise<EditMessageRow[]> {
  return w.sql<EditMessageRow>(DATABASE, (client) =>
    client.query(
      "select kind, edit_no, channel, state, template_code, job_id::text as job_id from application_message where application_id = $1::bigint order by kind, edit_no, case channel when 'sms' then 0 else 1 end",
      [applicationId],
    ),
  );
}

function todoKinds(w: DocumentsWorld, applicationId: string): Promise<string[]> {
  return w
    .sql<{ kind: string }>(DATABASE, (client) =>
      client.query(
        'select kind from document_todo where application_id = $1::bigint order by kind',
        [applicationId],
      ),
    )
    .then((rows) => rows.map((row) => row.kind));
}

async function current(w: DocumentsWorld, applicationId: string) {
  const databases = openAuditDatabases(w.audit.appUrl);
  try {
    const ref = (await databases.list()).find((item) => item.driveCode === DRIVE);
    if (ref === undefined) throw new Error('no drive');
    return await readCurrentDocument(databases.open(ref), applicationId);
  } finally {
    await databases.close();
  }
}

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

function recorder(): Recorder {
  const record: Recorder = {
    pdf: [],
    confirmation: [],
    editNotice: [],
    add: {
      pdf(data) {
        record.pdf.push(data);
        return Promise.resolve(true);
      },
      confirmation(data) {
        record.confirmation.push(data);
        return Promise.resolve(true);
      },
      editNotice(data) {
        record.editNotice.push(data);
        return Promise.resolve(true);
      },
    },
  };
  return record;
}

function sweep(w: DocumentsWorld, record: Recorder) {
  return runDocumentsSweep(
    { centralDatabaseUrl: w.audit.appUrl, logger: w.logger, confirmations: true },
    record.add,
  );
}

function pdfDeps(w: DocumentsWorld, renderer: FakeRenderer = createFakeRenderer()) {
  return { centralDatabaseUrl: w.audit.appUrl, store: w.store, renderer, logger: w.logger };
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

function noticeDeps(w: DocumentsWorld, notifier: Notifier) {
  return { centralDatabaseUrl: w.audit.appUrl, notifier, logger: w.logger };
}

function run(jobId: string) {
  return { jobId, lastAttempt: false };
}

const CATEGORY_GENERAL = /<th scope="row">Category<\/th>\s*<td>General<\/td>/;
const CATEGORY_OBC = /<th scope="row">Category<\/th>\s*<td>OBC<\/td>/;

/** The HTML without the data URLs of the images (their base64 text can hold any letters). */
function textOf(html: string | undefined): string {
  return (html ?? '').replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g, '');
}

function codeOf(call: () => unknown): string | undefined {
  try {
    call();
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentJobError);
    return (error as DocumentJobError).code;
  }
  return undefined;
}

describe('R1-22 the PDF of each edit', () => {
  it('TC-R1-22-45 an edit gives a second PDF row with edit_no 1, a new digest, a new object and the new values', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const renderer = createFakeRenderer();
    const deps = pdfDeps(w, renderer);
    const first = documentJobOptions('application-pdf', { driveCode: DRIVE, applicationId });
    await expect(
      runApplicationPdf(deps, { driveCode: DRIVE, applicationId }, run(first.jobId)),
    ).resolves.toEqual({ status: 'made' });
    const [s1] = await pdfRows(w, applicationId);
    if (s1 === undefined) throw new Error('no row');
    expect(s1.edit_no).toBe(0);
    const before = textOf(renderer.calls[0]);
    expect(before).toContain('2011');
    expect(before).not.toContain('2012');
    expect(before).toMatch(CATEGORY_GENERAL);

    await editByOwner(w, applicationId, 1);
    const record = recorder();
    await sweep(w, record);
    expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId, editNo: 1 }]);
    const data = record.pdf[0];
    if (data === undefined) throw new Error('no job');
    const second = documentJobOptions('application-pdf', data);
    expect(second.jobId).toBe(`pdf-${DRIVE}-${applicationId}-e1`);
    expect(second.jobId).not.toBe(first.jobId);
    await expect(runApplicationPdf(deps, data, run(second.jobId))).resolves.toEqual({
      status: 'made',
    });

    const rows = await pdfRows(w, applicationId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(s1);
    expect(rows[1]?.edit_no).toBe(1);
    expect(rows[1]?.source_digest).not.toBe(s1.source_digest);
    expect(rows[1]?.object_key).not.toBe(s1.object_key);
    // The new values: class_x_year 2012 and the edited category (editedProfileValues: the row, not
    // the snapshot).
    const after = textOf(renderer.calls[1]);
    expect(after).toContain('2012');
    expect(after).not.toContain('2011');
    expect(after).toMatch(CATEGORY_OBC);
    expect(await todoKinds(w, applicationId)).not.toContain('application_pdf');
  });

  it('TC-R1-22-46 the first PDF row and its object stay; the current document is the PDF of the edit', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const deps = pdfDeps(w);
    await runApplicationPdf(deps, { driveCode: DRIVE, applicationId }, run('pdf-1'));
    const [first] = await pdfRows(w, applicationId);
    if (first === undefined) throw new Error('no row');
    await editByOwner(w, applicationId, 1);
    await runApplicationPdf(deps, { driveCode: DRIVE, applicationId, editNo: 1 }, run('pdf-2'));
    const rows = await pdfRows(w, applicationId);
    expect(rows[0]).toEqual(first);
    const object = await w.objectAt(first.object_key);
    if (object === undefined) throw new Error('the first object is gone');
    expect(sha256(object)).toBe(first.sha256);
    expect(await current(w, applicationId)).toEqual({
      id: rows[1]?.id,
      objectKey: rows[1]?.object_key,
    });
  });

  it('TC-R1-22-47 a PDF job of version 1 that ends after the edit keeps the todo row; the next run makes the PDF of version 2', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const inner = createFakeRenderer();
    let open: () => void = () => undefined;
    const barrier = new Promise<void>((resolve) => {
      open = resolve;
    });
    let started: () => void = () => undefined;
    const rendering = new Promise<void>((resolve) => {
      started = resolve;
    });
    const renderer: FakeRenderer = {
      calls: inner.calls,
      failNext: (times, error) => {
        inner.failNext(times, error);
      },
      async render(html) {
        if (inner.calls.length === 0) {
          started();
          await barrier;
        }
        return inner.render(html);
      },
      close: () => inner.close(),
    };
    const deps = pdfDeps(w, renderer);
    const version1 = runApplicationPdf(deps, { driveCode: DRIVE, applicationId }, run('pdf-v1'));
    await rendering;
    // The job of version 1 has read the row (edit_count 0) and holds before its insert.
    await editByOwner(w, applicationId, 1);
    open();
    await expect(version1).resolves.toEqual({ status: 'made' });
    const afterFirst = await pdfRows(w, applicationId);
    expect(afterFirst.map((row) => row.edit_no)).toEqual([0]);
    expect(await todoKinds(w, applicationId)).toContain('application_pdf');

    const record = recorder();
    await sweep(w, record);
    expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId, editNo: 1 }]);
    await expect(
      runApplicationPdf(deps, { driveCode: DRIVE, applicationId, editNo: 1 }, run('pdf-v2')),
    ).resolves.toEqual({ status: 'made' });
    const rows = await pdfRows(w, applicationId);
    expect(rows.map((row) => row.edit_no)).toEqual([0, 1]);
    expect(await todoKinds(w, applicationId)).not.toContain('application_pdf');
    expect(await current(w, applicationId)).toEqual({
      id: rows[1]?.id,
      objectKey: rows[1]?.object_key,
    });
  });

  it('R1-22 P18 b readCurrentDocument gives the row of the highest edit number, also when it has the lower id', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    await editByOwner(w, applicationId, 1);
    const insert = (editNo: number, digit: string) =>
      w.sql(DATABASE, (client) =>
        client.query(
          "insert into application_document (application_id, kind, source_digest, template_code, template_version, language, object_key, size_bytes, sha256, made_at, edit_no) values ($1::bigint, 'application_pdf', $2, 'application_pdf_standard', 1, 'en', $3, 1000, $4, now(), $5)",
          [
            applicationId,
            digit.repeat(64),
            `documents/${DRIVE}/${digit.repeat(26)}`,
            'B'.repeat(43) + '=',
            editNo,
          ],
        ),
      );
    await insert(1, 'a');
    await insert(0, 'b');
    const rows = await pdfRows(w, applicationId);
    expect(rows.map((row) => row.edit_no)).toEqual([1, 0]);
    expect(await current(w, applicationId)).toEqual({
      id: rows[0]?.id,
      objectKey: rows[0]?.object_key,
    });
  });
});

describe('R1-22 the notice of each edit', () => {
  it('TC-R1-22-48 an edit gives 1 SMS row and 1 e-mail row of kind edit; the SMS holds the number only', async () => {
    const w = world();
    const q = queueWorld();
    const a1 = await w.seed(editSeed());
    const a11 = await w.seed(editSeed({ candidate: A11 }));
    for (const { applicationId } of [a1, a11]) await editByOwner(w, applicationId, 1);
    const record = recorder();
    await sweep(w, record);
    expect(record.editNotice).toEqual(
      [a1, a11].map(({ applicationId }) => ({ driveCode: DRIVE, applicationId, editNo: 1 })),
    );
    for (const data of record.editNotice) {
      const { jobId } = documentJobOptions('edit-notice', data);
      expect(jobId).toBe(`edit-notice-${DRIVE}-${data.applicationId}-e1`);
      await expect(runEditNotice(noticeDeps(w, q.notifier), data, run(jobId))).resolves.toEqual({
        status: 'queued',
      });
    }
    expect(await messageRows(w, a1.applicationId)).toEqual([
      {
        kind: 'edit',
        edit_no: 1,
        channel: 'sms',
        state: 'queued',
        template_code: 'application_edited_sms_en',
        job_id: editNoticeJobId(DRIVE, a1.applicationId, 1, 'sms'),
      },
      {
        kind: 'edit',
        edit_no: 1,
        channel: 'email',
        state: 'queued',
        template_code: 'application_edited_email_en',
        job_id: editNoticeJobId(DRIVE, a1.applicationId, 1, 'email'),
      },
    ]);
    // E7: no e-mail address.
    expect(
      (await messageRows(w, a11.applicationId)).map((row) => [row.channel, row.state]),
    ).toEqual([
      ['sms', 'queued'],
      ['email', 'skipped'],
    ]);
    expect(await todoKinds(w, a1.applicationId)).not.toContain('edit_notice');
    const sent = await q.sendAll(w.audit.appUrl, 1);
    expect(sent.failed).toBe(0);
    const sms = sent.sms.find((message) => message.to === '+919876610001');
    expect(sms?.text).toContain('WC24000001');
    for (const value of ['2012', 'ANANYA', 'Kolkata', 'OBC'])
      expect(sms?.text).not.toContain(value);
    expect(sent.email.map((message) => message.to)).toEqual(['ananya@example.test']);
  });

  it('TC-R1-22-49 more runs add nothing; a second edit gives 2 more rows with edit_no 2', async () => {
    const w = world();
    const q = queueWorld();
    const { applicationId } = await w.seed(editSeed());
    const deps = pdfDeps(w);
    await runApplicationPdf(deps, { driveCode: DRIVE, applicationId }, run('pdf-0'));
    await editByOwner(w, applicationId, 1);
    const edit1 = { driveCode: DRIVE, applicationId, editNo: 1 };
    await runApplicationPdf(deps, edit1, run('pdf-1'));
    const notice = noticeDeps(w, q.notifier);
    await expect(runEditNotice(notice, edit1, run('n-1'))).resolves.toEqual({ status: 'queued' });
    for (let again = 0; again < 2; again += 1) {
      const record = recorder();
      await sweep(w, record);
      expect(record.pdf).toEqual([]);
      expect(record.editNotice).toEqual([]);
      await expect(runEditNotice(notice, edit1, run(`n-again-${String(again)}`))).resolves.toEqual({
        status: 'exists',
      });
      await expect(
        runApplicationPdf(deps, edit1, run(`pdf-again-${String(again)}`)),
      ).resolves.toEqual({ status: 'exists' });
    }
    expect(await pdfRows(w, applicationId)).toHaveLength(2);
    expect((await messageRows(w, applicationId)).filter((row) => row.kind === 'edit')).toHaveLength(
      2,
    );
    expect(await q.jobIds()).toEqual(
      [
        editNoticeJobId(DRIVE, applicationId, 1, 'sms'),
        editNoticeJobId(DRIVE, applicationId, 1, 'email'),
      ].sort(),
    );

    // D_E2: a second edit.
    await editByOwner(w, applicationId, 2);
    const record = recorder();
    await sweep(w, record);
    expect(record.editNotice).toEqual([{ driveCode: DRIVE, applicationId, editNo: 2 }]);
    expect(record.pdf).toEqual([{ driveCode: DRIVE, applicationId, editNo: 2 }]);
    await expect(
      runEditNotice(notice, { driveCode: DRIVE, applicationId, editNo: 2 }, run('n-2')),
    ).resolves.toEqual({ status: 'queued' });
    const edits = (await messageRows(w, applicationId)).filter((row) => row.kind === 'edit');
    expect(edits.map((row) => [row.edit_no, row.channel])).toEqual([
      [1, 'sms'],
      [1, 'email'],
      [2, 'sms'],
      [2, 'email'],
    ]);
    const sent = await q.sendAll(w.audit.appUrl, 1);
    expect(sent.failed).toBe(0);
    expect(sent.sms).toHaveLength(2);
    expect(sent.email).toHaveLength(2);
  });

  it('TC-R1-110-100 2 runs of the edit notice at the same time give 2 rows and 1 audit event', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed({ candidate: A10 }));
    await editByOwner(w, applicationId, 1);
    const notifier = fakeNotifier();
    const data = { driveCode: DRIVE, applicationId, editNo: 1 };
    const results = await Promise.all([
      runEditNotice(noticeDeps(w, notifier), data, run('n-a')),
      runEditNotice(noticeDeps(w, notifier), data, run('n-b')),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['exists', 'queued']);
    const rows = (await messageRows(w, applicationId)).filter((row) => row.kind === 'edit');
    expect(rows.map((row) => row.template_code)).toEqual([
      'application_edited_sms_en',
      'application_edited_email_en',
    ]);
    // The queue keeps 1 job for each ID.
    expect(new Set(notifier.inputs.map((input) => input.jobId)).size).toBe(2);
    const renderer = createTemplateRenderer({ entityId: '1001000000000000001' });
    for (const input of notifier.inputs) {
      if (input.channel === 'sms') {
        expect(input.templateCode).toBe('application_edited_sms_en');
        expect(renderer.renderSms(input.templateCode, input.variables).text).toBe(
          'Your Application form Sl.No - WC24000002 is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
        );
      } else {
        expect(input.templateCode).toBe('application_edited_email_en');
        expect(renderer.renderEmail(input.templateCode, input.variables).text).toBe(
          'Your application WC24000002 was changed. Log in to the WBPRB portal to download the new application form.',
        );
      }
    }
    expect(await w.events('application.edit_notice_queued')).toHaveLength(1);
  });

  it('TC-R1-22-49 an edit notice job of an application with no edit does nothing', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const notifier = fakeNotifier();
    await expect(
      runEditNotice(
        noticeDeps(w, notifier),
        { driveCode: DRIVE, applicationId, editNo: 1 },
        run('n'),
      ),
    ).resolves.toEqual({ status: 'not_complete' });
    expect(notifier.inputs).toEqual([]);
    expect(await messageRows(w, applicationId)).toEqual([]);
  });

  it('TC-R1-22-51 (worker) an edit adds no confirmation: the confirmation rows stay 2', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const notifier = fakeNotifier();
    await expect(
      runConfirmation(noticeDeps(w, notifier), { driveCode: DRIVE, applicationId }, run('c')),
    ).resolves.toEqual({ status: 'queued' });
    await editByOwner(w, applicationId, 1);
    expect(await todoKinds(w, applicationId)).not.toContain('confirmation');
    const record = recorder();
    await sweep(w, record);
    expect(record.confirmation).toEqual([]);
    await runEditNotice(
      noticeDeps(w, notifier),
      { driveCode: DRIVE, applicationId, editNo: 1 },
      run('n'),
    );
    const rows = await messageRows(w, applicationId);
    expect(rows.filter((row) => row.kind === 'confirmation')).toHaveLength(2);
    expect(rows.filter((row) => row.kind === 'edit')).toHaveLength(2);
    expect(notifier.inputs.map((input) => input.templateCode)).toEqual([
      'application_complete_sms_en',
      'application_complete_email_en',
      'application_edited_sms_en',
      'application_edited_email_en',
    ]);
    expect(notifier.inputs.slice(2).map((input) => input.variables)).toEqual([
      { applicationNo: 'WC24000001' },
      { applicationNo: 'WC24000001' },
    ]);
  });

  it('TC-R1-22-55 the new PDF row and the edit messages have audit events of the actor documents with no value', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    await editByOwner(w, applicationId, 1);
    const edit1 = { driveCode: DRIVE, applicationId, editNo: 1 };
    await runApplicationPdf(pdfDeps(w), edit1, run('pdf-1'));
    await runEditNotice(noticeDeps(w, fakeNotifier()), edit1, run('n-1'));
    const pdf = await w.events('application.pdf_made');
    const notice = await w.events('application.edit_notice_queued');
    expect(pdf).toHaveLength(1);
    expect(notice).toHaveLength(1);
    for (const event of [...pdf, ...notice]) {
      expect(event).toMatchObject({ actor_id: 'documents', actor_role: 'system' });
    }
    expect(notice[0]).toMatchObject({
      object_type: 'application_message',
      object_id: applicationId,
      new_value: {
        editNo: 1,
        channels: [
          { channel: 'sms', state: 'queued' },
          { channel: 'email', state: 'queued' },
        ],
      },
    });
    // Without the random IDs and the checksums: they can have the digits of a value by chance.
    const text = JSON.stringify([...pdf, ...notice]).replace(
      /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32,}/gi,
      '<id>',
    );
    for (const value of ['2012', 'OBC', '9876610001', 'ananya@example.test', 'WC24000001']) {
      expect(text).not.toContain(value);
    }
    // The afterEach of the world checks the log lines and the audit values for each value of A1.
  });
});

describe('R1-22 P18 c the job data, the job IDs and the digest of an edit', () => {
  it('R1-22 P18 c the digest of edit 0 is the digest of main; edits 1 and 2 give 2 other digests', () => {
    const input = {
      model: documentModelOf(viewA1(), 'en'),
      images: { photo: 'a'.repeat(64), signature: 'b'.repeat(64) },
      template: { code: 'application_pdf_standard', version: 1 },
      language: 'en' as const,
    };
    expect(sourceDigestOf(input)).toBe(MAIN_DIGEST);
    expect(sourceDigestOf({ ...input, editNo: 0 })).toBe(MAIN_DIGEST);
    const one = sourceDigestOf({ ...input, editNo: 1 });
    const two = sourceDigestOf({ ...input, editNo: 2 });
    expect(new Set([MAIN_DIGEST, one, two]).size).toBe(3);
  });

  it('R1-22 P18 c the job data takes an edit number from 1 to 10 only', () => {
    const base = { driveCode: DRIVE, applicationId: '7' };
    expect(parseDocumentJobData(base)).toEqual(base);
    expect(parseDocumentJobData({ ...base, editNo: 1 })).toEqual({ ...base, editNo: 1 });
    expect(parseDocumentJobData({ ...base, editNo: 10 })).toEqual({ ...base, editNo: 10 });
    for (const data of [
      { ...base, editNo: 0 },
      { ...base, editNo: 11 },
      { ...base, editNo: '1' },
      { ...base, editNo: 1.5 },
      { ...base, editNo: null },
      { ...base, editNo: 1, recipient: '9000000000' },
    ]) {
      expect(
        codeOf(() => parseDocumentJobData(data)),
        JSON.stringify(data),
      ).toBe('bad_job_data');
    }
  });

  it('R1-22 P18 c the job IDs of an edit carry the edit number; an edit notice needs it', () => {
    const base = { driveCode: DRIVE, applicationId: '7' };
    expect(documentJobOptions('application-pdf', base).jobId).toBe('pdf-drive_a-7');
    expect(documentJobOptions('application-pdf', { ...base, editNo: 2 }).jobId).toBe(
      'pdf-drive_a-7-e2',
    );
    expect(documentJobOptions('confirmation', base).jobId).toBe('confirmation-drive_a-7');
    expect(documentJobOptions('edit-notice', { ...base, editNo: 3 })).toMatchObject({
      jobId: 'edit-notice-drive_a-7-e3',
      attempts: 5,
      removeOnFail: false,
    });
    expect(codeOf(() => documentJobOptions('edit-notice', base))).toBe('bad_job_data');
    const ids = new Set(
      [1, 2].flatMap((editNo) =>
        (['sms', 'email'] as const).map((channel) => editNoticeJobId(DRIVE, '7', editNo, channel)),
      ),
    );
    expect(ids.size).toBe(4);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    }
  });
});
