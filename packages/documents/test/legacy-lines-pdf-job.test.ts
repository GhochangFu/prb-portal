// The job application-pdf with the lines of the drive file (R1-88) on a real PostgreSQL and
// SeaweedFS, with the fake renderer (no browser in the group `apps` of CI). The helpers are copies
// of legacy-pdf-job.test.ts (R1-76).
import { createHash } from 'node:crypto';
import { checkAuditChain } from '@prb/audit';
import type { FileStore } from '@prb/files';
import { describe, expect, it } from 'vitest';
import { DocumentJobError, isPermanentDocumentError } from '../src/jobs/errors.js';
import { runApplicationPdf, type PdfJobDeps } from '../src/jobs/pdf-job.js';
import type { DocumentJobData } from '../src/jobs/queue.js';
import { runDocumentsSweep } from '../src/jobs/sweep-job.js';
import { LIBRARY } from '../src/library/index.js';
import { escapeHtml } from '../src/template/render.js';
import { D1, documentsDriveEdit } from '../src/test-support/documents-seed.js';
import {
  E1,
  E2,
  E3,
  ELONG,
  H4,
  efrSeedOptions,
  longDriveEdit,
} from '../src/test-support/efr-seed.js';
import { createFakeRenderer, type FakeRenderer } from '../src/test-support/fake-renderer.js';
import {
  F1,
  K1,
  legacySeedOptions,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import {
  CANDIDATE_VALUES,
  DATABASE,
  DRIVE,
  sha256,
  useDocumentsWorld,
  type DocumentsWorld,
} from './support/world.js';

const world = useDocumentsWorld();

// The golden values of main (plan Task 1, recorded before the first code change of R1-88).
/** LD_F1: the source digest of F1 on DRV_L with application_pdf_legacy version 2. */
const LD_F1 = '778400c891c079f6731d49fd72472bda5cf138b586b9b34e3f3ee8355f413191';
/** LS_F1_V2: the SHA-256 (hex) of the HTML of F1 with application_pdf_legacy version 2. */
const LS_F1_V2 = 'ea199d7b20ada5163a8d874060b669e8428c028d34ec5e81dff48c344ce10ba8';
/** R1-94: the source digest and the HTML hash of F1 with version 4 (version 2 without EWS line). */
const LD_F1_V4 = 'ffc3aea8fd8c9bf798ddd8a6d1af6237cc8f388b065ecf0812921867e41bf1f3';
const LS_F1_V4 = '428f4dc7281dd147d121658a7b28e9bcfad3e8fd8419e0135b516303aeb999aa';

/** L_E1: the 11 lines of E1, in the order of PDF_EFR. */
const L_E1 = [
  { label: 'EFR Community', value: 'Rabha' },
  { label: 'Ex-Agniveer', value: 'Yes' },
  { label: 'Agniveer Service (Years)', value: '4' },
  { label: 'NCC Certificate', value: 'B Certificate' },
  { label: 'Computer Knowledge', value: 'Yes' },
  { label: 'Driving Licence', value: 'Yes' },
  { label: 'Driving Licence No.', value: 'WB-TEST-0099' },
  { label: 'Driving Licence Valid To', value: '14/04/2031' },
  { label: 'Height (cm)', value: '168.5' },
  { label: 'Criminal Case', value: 'No' },
  { label: 'Village (Bengali)', value: 'কালচিনি' },
];

// A copy of the field lists of legacy-pdf-job.test.ts (R1-76).
const ALLOWED_LOG_FIELDS = new Set([
  'event',
  'driveCode',
  'applicationId',
  'jobId',
  'templateCode',
  'templateVersion',
  'language',
  'errorCode',
  'errorName',
  'reason',
]);

/** The fields of the line application_pdf_failed (TC-R1-76-36). */
const FAILED_FIELDS = new Set([
  'event',
  'driveCode',
  'applicationId',
  'jobId',
  'templateCode',
  'templateVersion',
  'language',
  'errorCode',
  'errorName',
]);

interface StoreSpy extends FileStore {
  puts: string[];
}

/** A store that wraps the real one and records the keys of the put calls. */
function spyStore(inner: FileStore): StoreSpy {
  const spy: StoreSpy = {
    puts: [],
    presignPut: (input) => inner.presignPut(input),
    presignGet: (key, options) => inner.presignGet(key, options),
    sizeOf: (key) => inner.sizeOf(key),
    read: (key, maxBytes) => inner.read(key, maxBytes),
    async put(key, body, contentType) {
      spy.puts.push(key);
      return inner.put(key, body, contentType);
    },
    scanOf: (key) => inner.scanOf(key),
    removeDraftDocument: (key) => inner.removeDraftDocument(key),
    close: () => undefined,
  };
  return spy;
}

interface Run {
  deps: PdfJobDeps;
  renderer: FakeRenderer;
  store: StoreSpy;
}

function setup(w: DocumentsWorld, extra: Partial<PdfJobDeps> = {}): Run {
  const renderer = createFakeRenderer();
  const store = spyStore(w.store);
  return {
    renderer,
    store,
    deps: {
      centralDatabaseUrl: w.audit.appUrl,
      store,
      renderer,
      logger: w.logger,
      ...extra,
    },
  };
}

function job(applicationId: string, driveCode = DRIVE) {
  return { driveCode, applicationId };
}

function run(jobId = 'pdf-drive_a-test', lastAttempt = false) {
  return { jobId, lastAttempt };
}

/**
 * Seeds the legacy candidate on the test drive file. `account` gives the account its own mobile
 * and e-mail (the account table has unique values); the snapshot keeps the values of the profile.
 */
function seedLegacy(
  w: DocumentsWorld,
  candidate: LegacyCandidate,
  account?: { mobile: string; email: string },
) {
  const options = legacySeedOptions(candidate);
  return w.seed({ ...options, candidate: { ...options.candidate, ...account } });
}

/** Seeds the candidate on DRV_EFR (the pattern of seedLegacy). */
function seedEfr(
  w: DocumentsWorld,
  candidate: LegacyCandidate,
  extra?: Parameters<typeof efrSeedOptions>[1],
  account?: { mobile: string; email: string },
) {
  const options = efrSeedOptions(candidate, extra);
  return w.seed({ ...options, candidate: { ...options.candidate, ...account } });
}

/** The HTML text of a line of the drive file. */
function lineHtml(pair: { label: string; value: string }): string {
  return `<p class="ln">${pair.label} : <b>${escapeHtml(pair.value)}</b></p>`;
}

/** Each part is in the text, each after the one before it. */
function expectInOrder(text: string, parts: readonly string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, part).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

async function errorOf(promise: Promise<unknown>): Promise<DocumentJobError> {
  const error: unknown = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DocumentJobError);
  return error as DocumentJobError;
}

function lines(w: DocumentsWorld, event: string) {
  return w.logs.filter((entry) => entry.fields.event === event);
}

function sweepRecorder() {
  const calls: { kind: 'pdf' | 'confirmation' | 'editNotice'; data: DocumentJobData }[] = [];
  const record = (kind: 'pdf' | 'confirmation' | 'editNotice') => (data: DocumentJobData) => {
    calls.push({ kind, data });
    return Promise.resolve(true);
  };
  return {
    calls,
    add: {
      pdf: record('pdf'),
      confirmation: record('confirmation'),
      editNotice: record('editNotice'),
    },
  };
}

/** The edit window of TC-R1-88-40: the 4 fields of the computer and the driving licence. */
function editWindowEdit(config: Record<string, unknown>): void {
  const window = config.editWindow as Record<string, unknown>;
  config.editWindow = {
    ...window,
    fields: [
      'computer_knowledge',
      'driving_licence',
      'driving_licence_no',
      'driving_licence_valid_to',
    ],
  };
}

describe('runApplicationPdf with the lines of the drive file', () => {
  it('TC-R1-88-34 a drive with no pdf block gets the legacy model (the output of version 4 does not change); the PDF is not made again', async () => {
    const w = world();
    const { applicationId } = await seedLegacy(w, F1);
    const objects = await w.documentObjectCount();
    // R1-151: the library of main. Version 8 has its own test (fee-block-job.test.ts).
    const library = LIBRARY.filter((template) => template.version < 8);
    const { deps, renderer, store } = setup(w, { checksumKey: K1, library });
    await expect(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-34')),
    ).resolves.toEqual({ status: 'made' });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template_code: 'application_pdf_legacy',
      template_version: 4,
      source_digest: LD_F1_V4,
    });
    expect(renderer.calls).toHaveLength(1);
    expect(
      createHash('sha256')
        .update(renderer.calls[0] ?? '', 'utf8')
        .digest('hex'),
    ).toBe(LS_F1_V4);
    // The version 4 HTML is the version 2 HTML without the EWS block (R1-94).
    expect(LD_F1_V4).not.toBe(LD_F1);
    expect(LS_F1_V4).not.toBe(LS_F1_V2);
    for (let index = 0; index < 2; index += 1) {
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await w.documentObjectCount()).toBe(objects + 1);
    expect(await w.events('application.pdf_made')).toHaveLength(1);
    expect(store.puts).toHaveLength(1);
  });
  it('TC-R1-88-33 a drive with a pdf block gets the legacy PDF with its lines, with the audit rows', async () => {
    const w = world();
    const { applicationId } = await seedEfr(w, E1);
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-33')),
    ).resolves.toEqual({ status: 'made' });

    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    expect(row).toMatchObject({
      template_code: 'application_pdf_legacy',
      template_version: 9,
      language: 'en',
    });
    expect(row.object_key).toMatch(/^documents\/drive_a\/[a-z2-7]{26}$/);
    const object = await w.objectAt(row.object_key);
    if (object === undefined) throw new Error('no object');
    expect(row.size_bytes).toBe(object.length);
    expect(row.sha256).toBe(sha256(object));

    expect(renderer.calls).toHaveLength(1);
    const html = renderer.calls[0] ?? '';
    expectInOrder(html, L_E1.map(lineHtml));
    expect(count(html, 'Madhyamik (Class X)')).toBe(1);
    expect(count(html, 'Higher Secondary (10+2)')).toBe(0);
    expect(html).toContain('BT030415NA');
    expect(html).toContain(H4);
    expect(html).not.toContain(K1);

    const events = await w.events('application.pdf_made');
    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.new_value).toEqual({
      applicationId,
      templateCode: 'application_pdf_legacy',
      templateVersion: 9,
      language: 'en',
      sizeBytes: row.size_bytes,
    });
    expect(await w.changes('application_document')).toEqual([
      { table_name: 'application_document', operation: 'INSERT', txid: event?.txid },
    ]);
    await w.audit.link(DATABASE);
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.audit.appUrl, database: DATABASE, table });
      expect(result, table).toMatchObject({ status: 'ok', reason: null });
    }
  });

  it('TC-R1-88-35 the lines come from the drive version of the application, never from the job data', async () => {
    const w = world();
    const reverseNoHeight = (config: Record<string, unknown>) => {
      const pdf = config.pdf as { lines: { field: string }[] };
      pdf.lines = pdf.lines.filter((line) => line.field !== 'height_cm').reverse();
    };
    const e1 = await seedEfr(w, E1);
    const e2 = await seedEfr(
      w,
      E2,
      { configVersion: 12, edit: reverseNoHeight },
      { mobile: '9876500035', email: 'e2-35@example.test' },
    );
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    const data = [job(e1.applicationId), job(e2.applicationId)];
    await expect(runApplicationPdf(deps, data[0] ?? job(''), run())).resolves.toEqual({
      status: 'made',
    });
    const first = renderer.calls[0] ?? '';
    expectInOrder(first, L_E1.map(lineHtml));
    expect(first).toContain('Height (cm) : <b>168.5</b>');

    await expect(runApplicationPdf(deps, data[1] ?? job(''), run())).resolves.toEqual({
      status: 'made',
    });
    const second = renderer.calls[1] ?? '';
    expect(count(second, 'Height (cm)')).toBe(0);
    const village = second.indexOf('Village (Bengali) : ');
    expect(village).toBeGreaterThanOrEqual(0);
    expect(village).toBeLessThan(second.indexOf('EFR Community : '));

    await expect(runApplicationPdf(deps, data[0] ?? job(''), run())).resolves.toEqual({
      status: 'exists',
    });
    const rows = [
      ...(await w.documents(e1.applicationId)),
      ...(await w.documents(e2.applicationId)),
    ];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.source_digest).not.toBe(rows[1]?.source_digest);
    for (const item of data)
      expect(Object.keys(item).sort()).toEqual(['applicationId', 'driveCode']);
  });

  it('TC-R1-88-36 2 runs at the same time make 1 PDF with the lines', async () => {
    const w = world();
    const { deps } = setup(w, { checksumKey: K1 });
    const objects = await w.documentObjectCount();
    const ids: string[] = [];
    for (let index = 1; index <= 20; index += 1) {
      const number = String(100 + index);
      const { applicationId } = await seedEfr(
        w,
        { ...E1, applicationNo: `EF27000${number}` },
        undefined,
        { mobile: `9876502${number}`, email: `e${number}@example.test` },
      );
      ids.push(applicationId);
      const results = await Promise.all([
        runApplicationPdf(deps, job(applicationId), run(`pdf-drive_a-36-${number}-a`)),
        runApplicationPdf(deps, job(applicationId), run(`pdf-drive_a-36-${number}-b`)),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['exists', 'made']);
      expect(await w.documents(applicationId)).toHaveLength(1);
    }
    expect(await w.documentObjectCount()).toBe(objects + 20);
    expect(await w.events('application.pdf_made')).toHaveLength(20);
    expect(lines(w, 'application_pdf_failed')).toEqual([]);
    expect(lines(w, 'application_pdf_retry')).toEqual([]);

    const first = ids[0] ?? '';
    for (let index = 0; index < 2; index += 1) {
      await expect(runApplicationPdf(deps, job(first), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(await w.documents(first)).toHaveLength(1);
  });

  it('TC-R1-88-37 a page 2 that cannot hold the lines fails at once with a permanent code and no value', async () => {
    const w = world();
    const objects = await w.documentObjectCount();
    const { applicationId } = await seedEfr(w, ELONG, { configVersion: 13, edit: longDriveEdit });
    const { deps } = setup(w, { checksumKey: K1 });
    const error = await errorOf(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-37', false)),
    );
    expect(error.code).toBe('legacy_layout_overflow');
    expect(isPermanentDocumentError(error)).toBe(true);
    expect(await w.documents(applicationId)).toEqual([]);
    expect(await w.documentObjectCount()).toBe(objects);
    expect(await w.events('application.pdf_made')).toEqual([]);
    const failed = lines(w, 'application_pdf_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.fields).toMatchObject({
      applicationId,
      templateCode: 'application_pdf_legacy',
      templateVersion: 9,
      errorCode: 'legacy_layout_overflow',
    });
    for (const key of Object.keys(failed[0]?.fields ?? {})) {
      expect(FAILED_FIELDS.has(key), key).toBe(true);
    }
    const text = JSON.stringify(w.logs) + w.logs.map((entry) => entry.message ?? '').join(' ');
    for (const value of ['WB-SECRET-VALUE', 'BIKASH', 'Remarks']) {
      expect(text.includes(value), value).toBe(false);
      expect(error.message.includes(value), value).toBe(false);
    }
  });

  it('TC-R1-88-38 no log line, audit row or job data holds a line value, a label or a security mark', async () => {
    const w = world();
    const seeded = [
      await seedEfr(w, E1),
      await seedEfr(w, E2, undefined, { mobile: '9876500038', email: 'e2-38@example.test' }),
      await seedEfr(w, E3, undefined, { mobile: '9876500039', email: 'e3-38@example.test' }),
    ];
    const { deps } = setup(w, { checksumKey: K1 });
    for (const { applicationId } of seeded) {
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'made',
      });
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    const sweep = sweepRecorder();
    await runDocumentsSweep(
      { centralDatabaseUrl: w.audit.appUrl, logger: w.logger, confirmations: true },
      sweep.add,
    );
    const ids = seeded.map((item) => item.applicationId);
    for (const call of sweep.calls) {
      expect(Object.keys(call.data).sort()).toEqual(['applicationId', 'driveCode']);
      expect(call.data.driveCode).toBe(DRIVE);
      expect(ids).toContain(call.data.applicationId);
    }

    await w.expectNoCandidateValue();
    const changes = await w.sql<{ value: unknown }>(DATABASE, (client) =>
      client.query(
        "select jsonb_build_array(row_key, old_row, new_row) as value from audit_change where table_name = 'application_document'",
      ),
    );
    expect(changes.length).toBeGreaterThanOrEqual(3);
    // The row holds its object key by design (R1-17): a random key with no value (TC-R1-17-27).
    const values = CANDIDATE_VALUES.filter((value) => value !== 'documents/');
    for (const row of changes) {
      const text = JSON.stringify(row.value);
      for (const value of values) expect(text.includes(value), value).toBe(false);
    }
    const jobLines = w.logs.filter((entry) =>
      String(entry.fields.event).startsWith('application_pdf_'),
    );
    expect(jobLines.length).toBeGreaterThanOrEqual(6);
    for (const entry of jobLines) {
      for (const key of Object.keys(entry.fields)) {
        expect(ALLOWED_LOG_FIELDS.has(key), key).toBe(true);
      }
    }
    for (const entry of w.logs) {
      for (const key of ['pdfLines', 'label', 'value']) {
        expect(Object.hasOwn(entry.fields, key), key).toBe(false);
      }
    }
  });

  it('TC-R1-88-40 the PDF of an edit has the lines of the new values and the line Edited on', async () => {
    const w = world();
    const { applicationId } = await seedEfr(w, E1, { configVersion: 14, edit: editWindowEdit });
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    // The edit, by SQL as the owner (the pattern of editByOwner of edited-on-pdf.test.ts).
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set extra_fields = jsonb_set(extra_fields, '{driving_licence}', 'false'::jsonb), edit_count = 1 where id = $1::bigint",
        [applicationId],
      ),
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, 1, 1, 2, config_version, '{}'::jsonb, '{}'::jsonb, candidate_id, $2::timestamptz from application where id = $1::bigint",
        [applicationId, '2026-04-02T05:00:00.000Z'],
      ),
    );
    await expect(
      runApplicationPdf(deps, { driveCode: DRIVE, applicationId, editNo: 1 }, run()),
    ).resolves.toEqual({ status: 'made' });
    const rows = await w.documents(applicationId);
    expect(rows.map((row) => row.template_version)).toEqual([9, 9]);
    expect(await w.objectAt(rows[0]?.object_key ?? '')).toBeDefined();
    const html = renderer.calls[1] ?? '';
    expect(html).toContain('Driving Licence : <b>No</b>');
    expect(html).toContain('Driving Licence Valid To : <b>Not Applicable</b>');
    expect(count(html, 'Driving Licence No.')).toBe(0);
    expect(count(html, 'WB-TEST-0099')).toBe(0);
    expect(html).toContain('Edited on 02 Apr 2026 10:30:00');
    expect(await w.events('application.pdf_made')).toHaveLength(2);
  });
});

// R1-153 (owner decision of 2026-12-30): the documents and their details in the PDF of the job.
describe('TC-R1-153-106 the table of the documents', () => {
  const NUMBER = 'TEST/ST/0042';
  const seed = (documentSlots: readonly string[]) => ({
    ...efrSeedOptions(D1, { configVersion: 153, edit: documentsDriveEdit() }),
    documentSlots,
  });

  it('TC-R1-153-19 more than 1 year after the submit it prints the checked files, with version 10, and writes no detail to a log', async () => {
    const w = world();
    const { applicationId } = await w.seed(seed(['document.madhyamik', 'document.st']));
    // The day of the submit is the issue date of the certificate, 1 year before the job.
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set submitted_at = now() - interval '366 days', extra_fields = jsonb_set(extra_fields, '{st_date}', to_jsonb(to_char((now() - interval '366 days') at time zone 'Asia/Kolkata', 'YYYY-MM-DD'))) where id = $1::bigint",
        [applicationId],
      ),
    );
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    expect((await runApplicationPdf(deps, job(applicationId), run())).status).toBe('made');
    const html = renderer.calls.at(-1) ?? '';
    expect(html.split(NUMBER)).toHaveLength(2);
    expect(html).toContain('SDO, Testpur');
    // No checked file: no row.
    expect(html).not.toContain('Madhyamik mark sheet');
    const [document] = await w.documents(applicationId);
    expect(document).toMatchObject({ template_version: 10 });
    expect(JSON.stringify(w.logs)).not.toMatch(/TEST\/ST|SDO, Testpur/);
  });

  it('after an edit it prints the files and the details after the edit', async () => {
    const w = world();
    const slots = ['document.madhyamik', 'document.st'];
    const { applicationId, candidateId } = await w.seed(seed(slots));
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await runApplicationPdf(deps, job(applicationId), run());
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set extra_fields = jsonb_set(extra_fields, '{st_no}', to_jsonb($2::text)), edit_count = 1 where id = $1::bigint",
        [applicationId, 'TEST/ST/0043'],
      ),
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) select id, 1, 1, 2, config_version, '{}'::jsonb, '{}'::jsonb, candidate_id, now() from application where id = $1::bigint",
        [applicationId],
      ),
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application_file set slot = 'document.mark_sheet' where candidate_id = $1 and slot = 'document.madhyamik'",
        [candidateId],
      ),
    );
    expect((await runApplicationPdf(deps, job(applicationId), run())).status).toBe('made');
    const html = renderer.calls.at(-1) ?? '';
    expect(html).toContain('TEST/ST/0043');
    expect(html).not.toContain(NUMBER);
    expect(html).toContain('Madhyamik mark sheet');
    expect(html).not.toContain('Madhyamik admit card or certificate');
  });
});
