// The job application-pdf with the template application_pdf_legacy (R1-76 Task 8) on a real
// PostgreSQL and SeaweedFS, with the fake renderer (no browser in the group `apps` of CI).
import { createHash } from 'node:crypto';
import { checkAuditChain } from '@prb/audit';
import type { FileStore } from '@prb/files';
import { describe, expect, it } from 'vitest';
import { DocumentJobError, isPermanentDocumentError } from '../src/jobs/errors.js';
import { runApplicationPdf, type PdfJobDeps } from '../src/jobs/pdf-job.js';
import type { DocumentJobData } from '../src/jobs/queue.js';
import { runDocumentsSweep } from '../src/jobs/sweep-job.js';
import { createFakeRenderer, type FakeRenderer } from '../src/test-support/fake-renderer.js';
import {
  F1,
  F2,
  F3,
  H2,
  K1,
  K2,
  legacySeedOptions,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';
import { decodeCode39 } from './support/code39-decoder.js';
import {
  CANDIDATE_VALUES,
  DATABASE,
  DRIVE,
  sha256,
  useDocumentsWorld,
  type DocumentsWorld,
} from './support/world.js';

const world = useDocumentsWorld();

// The golden values of A1 with application_pdf_standard version 1 (old-template-golden, TC-18).
const D_A1 = 'a3aac52c1cdb5ef8aafbde32f8df145218b68fee43c7e0468f4de2b4d9af2dfc';
const S_A1 = '19cfc9f6ad4f433142b140ca71d3683e9dbcfe325bfaa4317a345844ca7ea983';
// R1-22 Q13 (b): the digest of the same source with application_pdf_standard version 2 (its HTML
// for an application with no edit is the HTML of version 1: S_A1).
const D2_A1 = '66f0a055379def0a9184e4f9ed454eb3a5de9c4cea08f53bdb07e7e182ac9ea5';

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

async function errorOf(promise: Promise<unknown>): Promise<DocumentJobError> {
  const error: unknown = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(DocumentJobError);
  return error as DocumentJobError;
}

/** The bytes of the data URLs of an HTML (the photo, then the signature). */
function dataUrls(html: string): Uint8Array[] {
  return [...html.matchAll(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/g)].map(
    (match) => new Uint8Array(Buffer.from(match[1] ?? '', 'base64')),
  );
}

function lines(w: DocumentsWorld, event: string) {
  return w.logs.filter((entry) => entry.fields.event === event);
}

/** The texts of the barcodes of an HTML, from the bar lists (the test decoder). */
function barcodesOf(html: string): string[] {
  return [...html.matchAll(/<div class="bc">(.*?)<\/div>/g)].map(
    (match) =>
      decodeCode39(
        [...(match[1] ?? '').matchAll(/<i class="([^"]*)"><\/i>/g)].map((bar) => bar[1] ?? ''),
      ).text,
  );
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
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

/** The application_document rows of each application of the drive. */
function allDocuments(w: DocumentsWorld) {
  return w.sql<{ template_code: string }>(DATABASE, (client) =>
    client.query('select template_code from application_document order by id'),
  );
}

function sweepRecorder() {
  const calls: { kind: 'pdf' | 'confirmation' | 'editNotice'; data: DocumentJobData }[] = [];
  return {
    calls,
    add: {
      pdf(data: DocumentJobData) {
        calls.push({ kind: 'pdf', data });
        return Promise.resolve(true);
      },
      confirmation(data: DocumentJobData) {
        calls.push({ kind: 'confirmation', data });
        return Promise.resolve(true);
      },
      // R1-22: the sweep also adds the edit notice jobs.
      editNotice(data: DocumentJobData) {
        calls.push({ kind: 'editNotice', data });
        return Promise.resolve(true);
      },
    },
  };
}

function sweepDeps(w: DocumentsWorld) {
  return { centralDatabaseUrl: w.audit.appUrl, logger: w.logger, confirmations: true };
}

describe('runApplicationPdf with the legacy template', () => {
  it('TC-R1-76-32 a drive that names application_pdf_legacy gets the legacy PDF, with the audit rows', async () => {
    const w = world();
    const { applicationId } = await seedLegacy(w, F1);
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-32')),
    ).resolves.toEqual({ status: 'made' });

    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    expect(row).toMatchObject({
      kind: 'application_pdf',
      template_code: 'application_pdf_legacy',
      template_version: 8,
      language: 'en',
    });
    expect(row.object_key).toMatch(/^documents\/drive_a\/[a-z2-7]{26}$/);
    const object = await w.objectAt(row.object_key);
    if (object === undefined) throw new Error('no object');
    expect(row.size_bytes).toBe(object.length);
    expect(row.sha256).toBe(sha256(object));

    expect(renderer.calls).toHaveLength(1);
    const html = renderer.calls[0] ?? '';
    expect(html).toContain('PC990731HN');
    expect(html).toContain(H2);
    expect(html).toContain('Testpur Halt');
    expect(html).not.toContain(K1);
    const images = seedImages();
    expect(dataUrls(html)).toEqual([images.photo.print, images.signature.print]);
    expect(barcodesOf(html)).toEqual(['*TV26000001FC990731A*', '*TV26000001FC990731B*']);

    const events = await w.events('application.pdf_made');
    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event).toMatchObject({
      action: 'application.pdf_made',
      object_type: 'application_document',
      object_id: row.id,
      request_id: 'pdf-drive_a-32',
      old_value: null,
    });
    expect(event?.new_value).toEqual({
      applicationId,
      templateCode: 'application_pdf_legacy',
      templateVersion: 8,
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

  it('TC-R1-94-10 the job makes version 8 (R1-151) for an EWS candidate: Category : EWS and no EWS line', async () => {
    const w = world();
    const ews: LegacyCandidate = {
      ...F1,
      profile: { ...F1.profile, personal: { ...F1.profile.personal, category: 'EWS' } },
    };
    const { applicationId } = await seedLegacy(w, ews);
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(
      runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-94')),
    ).resolves.toEqual({ status: 'made' });
    const [row] = await w.documents(applicationId);
    expect(row).toMatchObject({
      template_code: 'application_pdf_legacy',
      template_version: 8,
      language: 'en',
    });
    expect(renderer.calls).toHaveLength(1);
    const html = renderer.calls[0] ?? '';
    expect(html).toContain('Category : <b>EWS</b>');
    expect(html).not.toContain('EWS :');
  });

  it('TC-R1-76-33 a drive with no key templates keeps application_pdf_standard (version 2 since R1-22 Q13, with the HTML of version 1)', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const [row] = await w.documents(applicationId);
    expect(row).toMatchObject({
      template_code: 'application_pdf_standard',
      template_version: 2,
      source_digest: D2_A1,
    });
    // The digest of version 1 (a PDF made before R1-22 Q13 (b)) is not the digest of version 2.
    expect(row?.source_digest).not.toBe(D_A1);
    const html = renderer.calls[0] ?? '';
    expect(createHash('sha256').update(html, 'utf8').digest('hex')).toBe(S_A1);
    expect(html).not.toContain('class="wm"');
    expect(html).not.toContain('class="bc"');
    expect(html).not.toMatch(/[0-9A-F]{64}/);
  });

  it('TC-R1-76-34 a PDF of the old template is not made again', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const objects = await w.documentObjectCount();
    const { deps, store } = setup(w, { checksumKey: K1 });
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    for (let index = 0; index < 2; index += 1) {
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await w.documentObjectCount()).toBe(objects + 1);
    expect(await w.events('application.pdf_made')).toHaveLength(1);
    expect(store.puts).toHaveLength(1);

    const sweep = sweepRecorder();
    for (let index = 0; index < 3; index += 1) {
      await runDocumentsSweep(sweepDeps(w), sweep.add);
    }
    expect(sweep.calls.filter((call) => call.kind === 'pdf')).toEqual([]);
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect((await allDocuments(w)).map((row) => row.template_code)).toEqual([
      'application_pdf_standard',
    ]);
  });

  it('TC-R1-76-35 a snapshot stored before R1-61 gives a legacy PDF with empty values', async () => {
    const w = world();
    const { applicationId } = await seedLegacy(w, F1);
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set profile_snapshot = jsonb_set(profile_snapshot #- '{personal,maritalStatus}' #- '{personal,husbandName}' #- '{personal,religion}' #- '{personal,religionOther}' #- '{personal,community}', '{education}', (select jsonb_agg(e - 'marks' - 'grade') from jsonb_array_elements(profile_snapshot -> 'education') as e)) where id = $1::bigint",
        [applicationId],
      ),
    );
    const stored = await w.sql<{ personal: Record<string, unknown>; education: object[] }>(
      DATABASE,
      (client) =>
        client.query(
          "select profile_snapshot -> 'personal' as personal, profile_snapshot -> 'education' as education from application where id = $1::bigint",
          [applicationId],
        ),
    );
    expect(Object.keys(stored[0]?.personal ?? {})).not.toContain('maritalStatus');
    for (const row of stored[0]?.education ?? []) expect(Object.keys(row)).not.toContain('marks');

    const { deps, renderer } = setup(w, { checksumKey: K1 });
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const html = renderer.calls[0] ?? '';
    for (const part of [
      'Marital Status : <b></b>',
      'Husband Name : <b></b>',
      'Your Community : <b></b>',
      'Religion : <b></b>',
    ]) {
      expect(html).toContain(part);
    }
    expect(count(html, '<td><b>/</b></td>')).toBe(4);
    expect(lines(w, 'application_pdf_failed')).toEqual([]);
  });

  it('TC-R1-76-36 a value with no legacy code fails at once with a permanent code and no value', async () => {
    const w = world();
    const keyed = setup(w, { checksumKey: K1 });
    const objects = await w.documentObjectCount();
    const absent = ['Q"', 'TV26_000001', '98765', 'PRIYA'];

    // (a) The stored form value service_group is Q: no legacy code.
    const a = await seedLegacy(w, F1);
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set extra_fields = jsonb_set(extra_fields, '{service_group}', '\"Q\"') where id = $1::bigint",
        [a.applicationId],
      ),
    );
    // (b) An application number with a character that is not in Code 39 (0-9A-Z).
    const b = await seedLegacy(
      w,
      { ...F1, applicationNo: 'TV26_000001' },
      { mobile: '9876500011', email: 'b36@example.test' },
    );
    // (c) The snapshot mobile has 5 digits.
    const c = await seedLegacy(
      w,
      { ...F1, applicationNo: 'TV26000012' },
      { mobile: '9876500012', email: 'c36@example.test' },
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "update application set profile_snapshot = jsonb_set(profile_snapshot, '{contact,mobile}', '\"98765\"') where id = $1::bigint",
        [c.applicationId],
      ),
    );
    // (d) No checksum key and a legacy template.
    const d = await seedLegacy(
      w,
      { ...F1, applicationNo: 'TV26000013' },
      { mobile: '9876500013', email: 'd36@example.test' },
    );

    const cases = [
      { applicationId: a.applicationId, deps: keyed.deps, code: 'legacy_code_missing' },
      { applicationId: b.applicationId, deps: keyed.deps, code: 'barcode_text_invalid' },
      { applicationId: c.applicationId, deps: keyed.deps, code: 'checksum_input_invalid' },
      { applicationId: d.applicationId, deps: setup(w).deps, code: 'checksum_key_missing' },
    ];
    for (const [index, item] of cases.entries()) {
      const error = await errorOf(
        runApplicationPdf(item.deps, job(item.applicationId), run(`pdf-drive_a-36-${index}`)),
      );
      expect(error.code, item.code).toBe(item.code);
      expect(error.message).toBe(item.code);
      expect(isPermanentDocumentError(error)).toBe(true);
      expect(await w.documents(item.applicationId)).toEqual([]);
      const failed = lines(w, 'application_pdf_failed');
      expect(failed).toHaveLength(index + 1);
      const line = failed.at(-1);
      expect(line?.fields).toMatchObject({
        applicationId: item.applicationId,
        templateCode: 'application_pdf_legacy',
        errorCode: item.code,
      });
      for (const key of Object.keys(line?.fields ?? {})) {
        expect(FAILED_FIELDS.has(key), key).toBe(true);
      }
      for (const value of absent) {
        expect(error.message.includes(value), value).toBe(false);
        expect(String(error).includes(value), value).toBe(false);
      }
    }
    expect(await w.documentObjectCount()).toBe(objects);
    expect(await w.events('application.pdf_made')).toEqual([]);
    expect(await w.changes('application_document')).toEqual([]);
    const text = JSON.stringify(w.logs) + w.logs.map((entry) => entry.message ?? '').join(' ');
    for (const value of absent) expect(text.includes(value), value).toBe(false);
  });

  it('TC-R1-76-37 no log line, audit row or job data holds a candidate value, a security mark or the key', async () => {
    const w = world();
    const seeded = [
      await seedLegacy(w, F1),
      await seedLegacy(w, F2, { mobile: '9876500022', email: 'f2@example.test' }),
      await seedLegacy(w, F3, { mobile: '9876500033', email: 'f3@example.test' }),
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
    await runDocumentsSweep(sweepDeps(w), sweep.add);
    expect(sweep.calls.length).toBeGreaterThan(0);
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
    // The lines of the PDF job have only the fields of R1-17 (the sweep has its own count lines).
    const jobLines = w.logs.filter((entry) =>
      String(entry.fields.event).startsWith('application_pdf_'),
    );
    expect(jobLines.length).toBeGreaterThanOrEqual(6);
    for (const entry of jobLines) {
      for (const key of Object.keys(entry.fields)) {
        expect(ALLOWED_LOG_FIELDS.has(key), key).toBe(true);
      }
    }
  });

  it('TC-R1-76-38 2 runs at the same time make 1 legacy PDF', async () => {
    const w = world();
    const { deps } = setup(w, { checksumKey: K1 });
    const objects = await w.documentObjectCount();
    const ids: string[] = [];
    for (let index = 1; index <= 20; index += 1) {
      const number = String(100 + index);
      const { applicationId } = await seedLegacy(
        w,
        { ...F1, applicationNo: `TV26000${number}` },
        { mobile: `9876501${number}`, email: `c${number}@example.test` },
      );
      ids.push(applicationId);
      const results = await Promise.all([
        runApplicationPdf(deps, job(applicationId), run(`pdf-drive_a-38-${number}-a`)),
        runApplicationPdf(deps, job(applicationId), run(`pdf-drive_a-38-${number}-b`)),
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

  it('TC-R1-76-38 another key gives another digest', async () => {
    const w = world();
    const { applicationId } = await seedLegacy(w, F1);
    await expect(
      runApplicationPdf(setup(w, { checksumKey: K1 }).deps, job(applicationId), run()),
    ).resolves.toEqual({ status: 'made' });
    await expect(
      runApplicationPdf(setup(w, { checksumKey: K2 }).deps, job(applicationId), run()),
    ).resolves.toEqual({ status: 'made' });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.source_digest).not.toBe(rows[1]?.source_digest);
    expect(rows.map((row) => row.template_code)).toEqual([
      'application_pdf_legacy',
      'application_pdf_legacy',
    ]);
  });
});
