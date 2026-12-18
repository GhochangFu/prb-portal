// R1-22, owner answer Q13 (b) of 2026-12-18: the job application-pdf of an edited application
// prints the line "Edited on <date>" with the time of the edit (application_edit.edited_at of the
// edit number that the job read), on a real PostgreSQL and SeaweedFS with the fake renderer. The
// edit is made by SQL as the database owner, as in edit-jobs.test.ts. The values are synthetic.
import { describe, expect, it } from 'vitest';
import { DocumentJobError, isPermanentDocumentError } from '../src/jobs/errors.js';
import { runApplicationPdf } from '../src/jobs/pdf-job.js';
import { createFakeRenderer } from '../src/test-support/fake-renderer.js';
import {
  DATABASE,
  DRIVE,
  useDocumentsWorld,
  type DocumentsWorld,
  type SeedInput,
} from './support/world.js';

const world = useDocumentsWorld();

/** 9 April 2024 20:00 UTC: 10 April 2024 in Asia/Kolkata. */
const EDIT_1_AT = '2024-04-09T20:00:00.000Z';
/** 12 April 2024 05:00 UTC: 12 April 2024 in Asia/Kolkata. */
const EDIT_2_AT = '2024-04-12T05:00:00.000Z';

function editSeed(extra: SeedInput = {}): SeedInput {
  return {
    paymentState: 'not_required',
    ...extra,
    edit: (config) => {
      const window = config.editWindow as Record<string, unknown>;
      config.editWindow = {
        ...window,
        fields: ['category', 'class_x_year'],
        // R1-22 review fix 1: category in fields needs its pairs.
        categoryChanges: [{ from: 'G', to: ['O', 'A'] }],
      };
    },
  };
}

/** Sets edit_count = editNo by SQL as the owner; with `editedAt`, also the edit record. */
async function editByOwner(
  w: DocumentsWorld,
  applicationId: string,
  editNo: number,
  editedAt: string | null,
): Promise<void> {
  await w.sql(DATABASE, (client) =>
    client.query(
      "update application set extra_fields = jsonb_set(extra_fields, '{class_x_year}', to_jsonb($2::int)), edit_count = $3 where id = $1::bigint",
      [applicationId, 2011 + editNo, editNo],
    ),
  );
  if (editedAt === null) return;
  await w.sql(DATABASE, (client) =>
    client.query(
      "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, $2, $2, $2 + 1, config_version, '{}'::jsonb, '{}'::jsonb, candidate_id, $3::timestamptz from application where id = $1::bigint",
      [applicationId, editNo, editedAt],
    ),
  );
}

function deps(w: DocumentsWorld, renderer = createFakeRenderer()) {
  return { centralDatabaseUrl: w.audit.appUrl, store: w.store, renderer, logger: w.logger };
}

function run(jobId: string) {
  return { jobId, lastAttempt: false };
}

/** The HTML without the data URLs of the images. */
function textOf(html: string | undefined): string {
  return (html ?? '').replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g, '');
}

function logText(w: DocumentsWorld): string {
  return JSON.stringify(w.logs);
}

describe('R1-22 Q13 (b): the PDF job prints the date of the edit', () => {
  it('TC-R1-22-92 (f) the PDF of edit 1 has "Edited on 10 April 2024"; the PDF of the submit has no line; both rows have template version 2', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const renderer = createFakeRenderer();
    const jobDeps = deps(w, renderer);
    await expect(
      runApplicationPdf(jobDeps, { driveCode: DRIVE, applicationId }, run('pdf-e0')),
    ).resolves.toEqual({ status: 'made' });
    expect(textOf(renderer.calls[0])).not.toContain('Edited on');
    expect(textOf(renderer.calls[0])).not.toContain('class="edited"');

    await editByOwner(w, applicationId, 1, EDIT_1_AT);
    await expect(
      runApplicationPdf(jobDeps, { driveCode: DRIVE, applicationId, editNo: 1 }, run('pdf-e1')),
    ).resolves.toEqual({ status: 'made' });
    const after = textOf(renderer.calls[1]);
    expect(after).toContain('<p class="edited">Edited on 10 April 2024</p>');
    expect(after.split('Edited on').length - 1).toBe(1);

    const rows = await w.documents(applicationId);
    expect(rows.map((row) => [row.template_code, row.template_version])).toEqual([
      ['application_pdf_standard', 2],
      ['application_pdf_standard', 2],
    ]);
    const events = await w.events('application.pdf_made');
    expect(events.map((event) => event.new_value)).toEqual([
      expect.objectContaining({ templateCode: 'application_pdf_standard', templateVersion: 2 }),
      expect.objectContaining({ templateCode: 'application_pdf_standard', templateVersion: 2 }),
    ]);
    // No log line and no audit value holds the date of the edit.
    for (const text of [logText(w), JSON.stringify(events)]) {
      expect(text).not.toContain('2024-04-09');
      expect(text).not.toContain('April');
      expect(text).not.toContain('Edited');
    }
    await w.expectNoCandidateValue();
  });

  it('TC-R1-22-92 (g) a Bengali application gets the Bengali line with Bengali digits', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed({ candidate: { language: 'bn' } }));
    const renderer = createFakeRenderer();
    await editByOwner(w, applicationId, 1, EDIT_1_AT);
    await expect(
      runApplicationPdf(
        deps(w, renderer),
        { driveCode: DRIVE, applicationId, editNo: 1 },
        run('pdf-bn'),
      ),
    ).resolves.toEqual({ status: 'made' });
    const html = textOf(renderer.calls[0]);
    expect(html).toContain('<p class="edited">সংশোধনের তারিখ: ১০ এপ্রিল ২০২৪</p>');
    expect(html).not.toContain('Edited on');
  });

  it('TC-R1-22-92 (h) the PDF of edit 2 has the date of edit 2, not the date of edit 1', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const renderer = createFakeRenderer();
    await editByOwner(w, applicationId, 1, EDIT_1_AT);
    await editByOwner(w, applicationId, 2, EDIT_2_AT);
    await expect(
      runApplicationPdf(
        deps(w, renderer),
        { driveCode: DRIVE, applicationId, editNo: 2 },
        run('pdf-e2'),
      ),
    ).resolves.toEqual({ status: 'made' });
    const html = textOf(renderer.calls[0]);
    expect(html).toContain('Edited on 12 April 2024');
    expect(html).not.toContain('10 April 2024');
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
  });

  it('TC-R1-22-92 (i) an edit count with no edit record stops the job with the permanent error edit_record_missing', async () => {
    const w = world();
    const { applicationId } = await w.seed(editSeed());
    const renderer = createFakeRenderer();
    await editByOwner(w, applicationId, 1, null);
    const error = await runApplicationPdf(
      deps(w, renderer),
      { driveCode: DRIVE, applicationId, editNo: 1 },
      run('pdf-missing'),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DocumentJobError);
    expect((error as DocumentJobError).code).toBe('edit_record_missing');
    expect(isPermanentDocumentError(error)).toBe(true);
    expect(renderer.calls).toHaveLength(0);
    expect(await w.documents(applicationId)).toEqual([]);
    expect(w.logs.at(-1)?.fields).toMatchObject({
      event: 'application_pdf_failed',
      errorCode: 'edit_record_missing',
    });
  });
});
