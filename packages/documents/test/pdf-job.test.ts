// The job application-pdf (R1-17 Task 7) on a real PostgreSQL and SeaweedFS, with the fake
// renderer (no browser in the group `apps` of CI).
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { checkAuditChain, openAuditDatabases } from '@prb/audit';
import { FileStorageError, type FileStore } from '@prb/files';
import { describe, expect, it, vi } from 'vitest';
import * as application from '@prb/application';
import { readCurrentDocument } from '../src/index.js';
import { findTemplate, LIBRARY } from '../src/library/index.js';
import { DocumentJobError, isPermanentDocumentError } from '../src/jobs/errors.js';
import { runApplicationPdf, type PdfJobDeps } from '../src/jobs/pdf-job.js';
import { PdfRenderError } from '../src/renderer.js';
import { createFakeRenderer, type FakeRenderer } from '../src/test-support/fake-renderer.js';
import { A10, seedImages, viewA1 } from '../src/test-support/seed.js';
import { sourceDigestOf, documentModelOf } from '../src/model.js';
import {
  DATABASE,
  DRIVE,
  sha256,
  useDocumentsWorld,
  type DocumentsWorld,
} from './support/world.js';

// A call-through spy on buildDraftView: the profile that the job passes to the view.
const viewInputs = vi.hoisted(() => [] as { draftProfile: unknown }[]);
vi.mock('@prb/application', async (importOriginal) => {
  const original = await importOriginal<typeof application>();
  return {
    ...original,
    buildDraftView: (input: Parameters<typeof original.buildDraftView>[0]) => {
      viewInputs.push({ draftProfile: input.draftProfile });
      return original.buildDraftView(input);
    },
  };
});

const world = useDocumentsWorld();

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

interface StoreSpy extends FileStore {
  puts: string[];
  failPut: number;
  failRead: number;
}

/** A store that wraps the real one: it counts the put calls and can throw FileStorageError. */
function spyStore(inner: FileStore): StoreSpy {
  const spy: StoreSpy = {
    puts: [],
    failPut: 0,
    failRead: 0,
    presignPut: (input) => inner.presignPut(input),
    presignGet: (key, options) => inner.presignGet(key, options),
    sizeOf: (key) => inner.sizeOf(key),
    async read(key, maxBytes) {
      if (spy.failRead > 0) {
        spy.failRead -= 1;
        throw new FileStorageError(new Error('connect ECONNREFUSED 127.0.0.1:8333'));
      }
      return inner.read(key, maxBytes);
    },
    async put(key, body, contentType) {
      if (spy.failPut > 0) {
        spy.failPut -= 1;
        throw new FileStorageError(new Error('connect ECONNREFUSED 127.0.0.1:8333'));
      }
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

describe('runApplicationPdf', () => {
  it('TC-R1-17-12 makes 1 PDF row and 1 object for a submitted application', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w);
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    expect(row).toMatchObject({
      kind: 'application_pdf',
      language: 'en',
      template_code: 'application_pdf_standard',
      template_version: 2,
    });
    expect(row.source_digest).toMatch(/^[0-9a-f]{64}$/);
    const object = await w.objectAt(row.object_key);
    if (object === undefined) throw new Error('no object');
    expect(row.size_bytes).toBe(object.length);
    expect(row.sha256).toBe(sha256(object));
    expect(renderer.calls).toHaveLength(1);
    const html = renderer.calls[0] ?? '';
    for (const value of ['WC24000001', 'ANANYA MONDAL', 'SUBHAS MONDAL', '15 June 1995']) {
      expect(html).toContain(value);
    }
    expect(html).toContain('Kolkata');
    expect(html).toContain('10 March 2024');
    expect(html).toContain('I possess all the Essential Qualifications for the post.');
    expect(lines(w, 'application_pdf_made')).toHaveLength(1);
  });

  it('TC-R1-17-13 the PDF comes from the application row and its snapshot', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    await w.sql('prb_central', (client) =>
      client.query('update public.candidate_account set name = $2 where id = $1', [
        candidateId,
        'ANANYA MANDAL',
      ]),
    );
    await w.sql(DATABASE, (client) =>
      client.query(
        "insert into application_draft (candidate_id, config_version, rules_version, field_values) values ($1, 1, 'drive_a.v1', $2::jsonb)",
        [candidateId, JSON.stringify({ hs_year: 2099, class_x_year: 2098 })],
      ),
    );
    const { deps, renderer } = setup(w);
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const html = renderer.calls[0] ?? '';
    expect(html).toContain('MONDAL');
    expect(html).not.toContain('MANDAL');
    expect(html).toContain('2013');
    expect(html).not.toContain('2099');
    const prints = await w.sql<{ slot: string; print_sha256: string }>(DATABASE, (client) =>
      client.query(
        "select slot, print_sha256 from application_file where candidate_id = $1 and state = 'checked' order by slot",
        [candidateId],
      ),
    );
    const [photo, signature] = dataUrls(html);
    expect(prints.map((row) => row.slot)).toEqual(['photo', 'signature']);
    expect(sha256(photo ?? new Uint8Array())).toBe(prints[0]?.print_sha256);
    expect(sha256(signature ?? new Uint8Array())).toBe(prints[1]?.print_sha256);
  });

  it('TC-R1-17-14 only a submitted application gets a PDF', async () => {
    const w = world();
    await w.seed();
    const before = await w.documentObjectCount();
    const { deps, renderer } = setup(w);
    await expect(runApplicationPdf(deps, job('987654321'), run())).resolves.toEqual({
      status: 'not_found',
    });
    const draftRows = await w.sql<{ id: string }>(DATABASE, (client) =>
      client.query(
        "insert into application (application_no, name, candidate_id, state) values ('WC24009999', 'DRAFT ROW', $1, 'draft') returning id::text as id",
        ['draft-candidate'],
      ),
    );
    const draftId = draftRows[0]?.id ?? '';
    await expect(runApplicationPdf(deps, job(draftId), run())).resolves.toEqual({
      status: 'not_submitted',
    });
    expect(await w.documents(draftId)).toEqual([]);
    expect(await w.documentObjectCount()).toBe(before);
    expect(await w.events('application.pdf')).toEqual([]);
    expect(renderer.calls).toEqual([]);
    expect(lines(w, 'application_pdf_skipped').map((entry) => entry.fields.reason)).toEqual([
      'not_found',
      'not_submitted',
    ]);
  });

  it('TC-R1-17-15 the row records the template version and the digest of its source', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const { deps } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    const [first] = await w.documents(applicationId);
    if (first === undefined) throw new Error('no row');
    const prints = await w.sql<{ print_sha256: string }>(DATABASE, (client) =>
      client.query(
        "select print_sha256 from application_file where candidate_id = $1 and state = 'checked' order by slot",
        [candidateId],
      ),
    );
    const view = viewA1();
    const digest = sourceDigestOf({
      model: documentModelOf(view, 'en'),
      images: { photo: prints[0]?.print_sha256 ?? '', signature: prints[1]?.print_sha256 ?? '' },
      template: { code: 'application_pdf_standard', version: 2 },
      language: 'en',
    });
    expect(first.source_digest).toBe(digest);
    const firstObject = await w.objectAt(first.object_key);

    // R1-22 Q13 (b): the library has version 2; the new version of this test is 3.
    const v1 = findTemplate('application_pdf', 'application_pdf_standard');
    if (v1 === undefined) throw new Error('no template');
    const v2 = {
      ...v1,
      version: 3,
      texts: {
        en: { html: v1.texts.en.html, css: `${v1.texts.en.css}\nh1 { letter-spacing: 0.01em; }` },
        bn: { html: v1.texts.bn.html, css: `${v1.texts.bn.css}\nh1 { letter-spacing: 0.01em; }` },
      },
    };
    const second = setup(w, { library: [v1, v2] });
    await expect(runApplicationPdf(second.deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(first);
    expect(rows[1]?.template_version).toBe(3);
    expect(rows[1]?.source_digest).not.toBe(first.source_digest);
    expect(await w.objectAt(first.object_key)).toEqual(firstObject);
  });

  it('TC-R1-17-16 a second run makes nothing', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const before = await w.documentObjectCount();
    const { deps, renderer, store } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    for (let again = 0; again < 2; again += 1) {
      await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
        status: 'exists',
      });
    }
    expect(store.puts).toHaveLength(1);
    expect(renderer.calls).toHaveLength(1);
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await w.documentObjectCount()).toBe(before + 1);
    expect(await w.events('application.pdf_made')).toHaveLength(1);
    expect(lines(w, 'application_pdf_exists')).toHaveLength(2);
  });

  it('TC-R1-17-17 2 runs at the same time make 1 row and 1 object', async () => {
    const w = world();
    for (let round = 0; round < 20; round += 1) {
      const number = String(round).padStart(2, '0');
      const { applicationId } = await w.seed({
        candidate: {
          applicationNo: `WC240100${number}`,
          mobile: `98766200${number}`,
          email: `c${number}@example.test`,
        },
      });
      const before = await w.documentObjectCount();
      const { deps } = setup(w);
      const results = await Promise.all([
        runApplicationPdf(deps, job(applicationId), run(`a-${number}`)),
        runApplicationPdf(deps, job(applicationId), run(`b-${number}`)),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['exists', 'made']);
      expect(await w.documents(applicationId)).toHaveLength(1);
      expect(await w.documentObjectCount()).toBe(before + 1);
    }
    expect(await w.events('application.pdf_made')).toHaveLength(20);
    expect(JSON.stringify(w.logs)).not.toMatch(/\b23505\b/);
    expect(w.logs.filter((entry) => entry.level !== 'info')).toEqual([]);
  });

  it('TC-R1-17-17 the lock of a run is a transaction lock: no session lock stays', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    // The advisory locks of the drive database, with the state of the transaction of the holder.
    const locks = () =>
      w.sql<{ granted: boolean; in_transaction: boolean }>(DATABASE, (client) =>
        client.query(
          "select l.granted, a.xact_start is not null as in_transaction from pg_locks l left join pg_stat_activity a on a.pid = l.pid where l.locktype = 'advisory' and l.database = (select oid from pg_database where datname = current_database())",
        ),
      );
    const inner = createFakeRenderer();
    const seen: { granted: boolean; in_transaction: boolean }[][] = [];
    const renderer: FakeRenderer = {
      calls: inner.calls,
      failNext: (times, error) => {
        inner.failNext(times, error);
      },
      async render(html) {
        seen.push(await locks());
        return inner.render(html);
      },
      close: () => inner.close(),
    };
    const { deps } = setup(w, { renderer });
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    // While the job renders, it holds 1 advisory lock, and its holder is in a transaction (a lock
    // of the transaction: PgBouncer in transaction mode keeps it on 1 server connection).
    expect(seen).toEqual([[{ granted: true, in_transaction: true }]]);
    // After the run, no advisory lock stays.
    expect(await locks()).toEqual([]);
  });

  it('TC-R1-17-18 a changed application gets a new PDF', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    const [first] = await w.documents(applicationId);
    if (first === undefined) throw new Error('no row');
    const firstObject = await w.objectAt(first.object_key);
    await w.setPlace(applicationId, 'Howrah');
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const rows = await w.documents(applicationId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(first);
    expect(rows[1]?.source_digest).not.toBe(first.source_digest);
    expect(renderer.calls[1]).toContain('Howrah');
    expect(await w.objectAt(first.object_key)).toEqual(firstObject);
    // The public read of the API (gate finding F15): the row with the highest id.
    const databases = openAuditDatabases(w.audit.appUrl);
    try {
      const ref = (await databases.list()).find((item) => item.driveCode === DRIVE);
      if (ref === undefined) throw new Error('no drive');
      const db = databases.open(ref);
      await expect(readCurrentDocument(db, applicationId)).resolves.toEqual({
        id: rows[1]?.id,
        objectKey: rows[1]?.object_key,
      });
      await expect(readCurrentDocument(db, '999999')).resolves.toBeUndefined();
    } finally {
      await databases.close();
    }
  });

  it('TC-R1-17-19 the job waits for the print copy and makes no PDF without one', async () => {
    const w = world();
    const images = seedImages();
    const { applicationId, candidateId } = await w.seed({ printState: 'none' });
    const { deps, renderer } = setup(w);
    const waiting = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    expect(waiting.code).toBe('print_copy_not_ready');
    expect(lines(w, 'application_pdf_waiting')).toHaveLength(1);
    expect(lines(w, 'application_pdf_waiting')[0]?.fields.errorCode).toBe('print_copy_not_ready');
    expect(await w.documents(applicationId)).toEqual([]);
    expect(renderer.calls).toEqual([]);

    await w.setPrintState(candidateId, 'photo', 'made');
    await w.setPrintState(candidateId, 'signature', 'made');
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const prints = await w.sql<{ print_sha256: string }>(DATABASE, (client) =>
      client.query(
        "select print_sha256 from application_file where candidate_id = $1 and slot = 'photo'",
        [candidateId],
      ),
    );
    const [printPhoto] = dataUrls(renderer.calls[0] ?? '');
    expect(sha256(printPhoto ?? new Uint8Array())).toBe(prints[0]?.print_sha256);
    expect(sha256(printPhoto ?? new Uint8Array())).not.toBe(sha256(images.photo.original));

    // Design §12.1 and §12.3 (lead decision on DC5): only print copies. Chromium so decodes only
    // images that the print job re-encoded, never the candidate's upload (F3).
    for (const state of ['failed', 'skipped', 'no_row'] as const) {
      const number = { failed: '21', skipped: '22', no_row: '23' }[state];
      const seeded = await w.seed({
        printState: state === 'no_row' ? 'made' : state,
        candidate: {
          applicationNo: `WC240000${number}`,
          mobile: `98766100${number}`,
          email: `p${number}@example.test`,
        },
      });
      if (state === 'no_row') {
        await w.sql(DATABASE, (client) =>
          client.query(
            "delete from application_file where candidate_id = $1 and slot = 'signature'",
            [seeded.candidateId],
          ),
        );
      }
      const own = setup(w);
      const before = lines(w, 'application_pdf_failed').length;
      const error = await errorOf(runApplicationPdf(own.deps, job(seeded.applicationId), run()));
      expect(error.code, state).toBe('print_copy_missing');
      expect(isPermanentDocumentError(error), state).toBe(true);
      expect(own.renderer.calls, state).toEqual([]);
      expect(await w.documents(seeded.applicationId), state).toEqual([]);
      const failed = lines(w, 'application_pdf_failed').slice(before);
      expect(
        failed.map((entry) => entry.fields.errorCode),
        state,
      ).toEqual(['print_copy_missing']);
    }
  });

  it('TC-R1-17-20 a store error gives a retry and then 1 PDF', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const before = await w.documentObjectCount();
    const { deps, store } = setup(w);
    store.failPut = 2;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
      expect(error.code).toBe('storage_unavailable');
    }
    // The photo and the signature are read at the same time: each attempt makes 2 reads.
    store.failRead = 4;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
      expect(error.code).toBe('storage_unavailable');
    }
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    expect(await w.documents(applicationId)).toHaveLength(1);
    expect(await w.documentObjectCount()).toBe(before + 1);
    const retries = lines(w, 'application_pdf_retry');
    expect(retries).toHaveLength(4);
    for (const entry of retries) {
      expect(entry.level).toBe('warn');
      expect(entry.fields.errorCode).toBe('storage_unavailable');
      const text = JSON.stringify(entry);
      expect(text).not.toContain('127.0.0.1');
      expect(text).not.toContain('http');
    }
    expect(lines(w, 'application_pdf_failed')).toEqual([]);
  });

  it('TC-R1-17-20 a retry after a failed insert writes the same object key', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const before = await w.documentObjectCount();
    let calls = 0;
    // The first time of the row is not a date: the insert after the put fails.
    const now = (): Date => (calls++ === 0 ? new Date(Number.NaN) : new Date());
    const { deps, store } = setup(w, { now });
    await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    expect(await w.documents(applicationId)).toEqual([]);
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    // The key comes from the drive, the application and the source digest: the retry overwrites
    // the object of the failed attempt, and no orphan object stays.
    expect(store.puts).toHaveLength(2);
    expect(store.puts[1]).toBe(store.puts[0]);
    const [row] = await w.documents(applicationId);
    expect(row?.object_key).toBe(store.puts[0]);
    expect(row?.object_key).toMatch(/^documents\/drive_a\/[a-z2-7]{26}$/);
    expect(await w.documentObjectCount()).toBe(before + 1);
  });

  it('TC-R1-17-21 an error of the renderer gives its code', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w);
    renderer.failNext(2, new PdfRenderError('render_timeout'));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
      expect(error.code).toBe('render_timeout');
    }
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });

    const second = await w.seed({
      candidate: { applicationNo: 'WC24000031', mobile: '9876610031', email: 'x31@example.test' },
    });
    renderer.failNext(1, new PdfRenderError('renderer_unavailable'));
    const error = await errorOf(
      runApplicationPdf(deps, job(second.applicationId), run('pdf-last', true)),
    );
    expect(error.code).toBe('renderer_unavailable');
    const failed = lines(w, 'application_pdf_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.level).toBe('error');
    expect(failed[0]?.fields.errorCode).toBe('renderer_unavailable');
    expect(await w.documents(second.applicationId)).toEqual([]);
  });

  it('TC-R1-17-21 a template that does not render fails at once with template_invalid', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const v1 = LIBRARY[0];
    if (v1 === undefined) throw new Error('no template');
    // A block that is not closed: the render throws TemplateError at each attempt.
    const broken = {
      ...v1,
      texts: {
        en: { html: '<p>{{#sections}}{{title}}</p>', css: v1.texts.en.css },
        bn: { html: '<p>{{#sections}}{{title}}</p>', css: v1.texts.bn.css },
      },
    };
    const { deps, renderer } = setup(w, { library: [broken] });
    const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    expect(error.code).toBe('template_invalid');
    expect(isPermanentDocumentError(error)).toBe(true);
    expect(renderer.calls).toEqual([]);
    expect(await w.documents(applicationId)).toEqual([]);
    expect(lines(w, 'application_pdf_retry')).toEqual([]);
    expect(lines(w, 'application_pdf_failed').map((entry) => entry.fields.errorCode)).toEqual([
      'template_invalid',
    ]);
  });

  it('TC-R1-17-56 an error text of the renderer goes nowhere', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w);
    renderer.failNext(1, new Error('<html>ANANYA MONDAL</html> documents/drive_a/abc'));
    const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    expect(error.code).toBe('render_failed');
    expect(error.message).toBe('render_failed');
    expect(error.cause).toBeUndefined();
    for (const text of [String(error), error.stack ?? '', JSON.stringify(w.logs)]) {
      expect(text).not.toContain('ANANYA');
      expect(text).not.toContain('<html');
      expect(text).not.toContain('documents/drive_a');
    }
  });

  it('TC-R1-17-27 the object is private and its key has no candidate value', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const { deps } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    const [row] = await w.documents(applicationId);
    if (row === undefined) throw new Error('no row');
    // The last part is base32 of a sha256: a short application ID can appear in it by chance (F4),
    // so the test checks the form, the application number and the candidate ID only.
    expect(row.object_key).toMatch(/^documents\/drive_a\/[a-z2-7]{26}$/);
    expect(row.object_key).not.toContain('WC24000001');
    expect(row.object_key).not.toContain(candidateId);
    const response = await fetch(
      `${w.objects.endpoint}/${w.objects.filesBucket}/${row.object_key}`,
    );
    expect(response.status).toBe(403);
    await response.arrayBuffer();
    const client = new S3Client({
      endpoint: w.objects.endpoint,
      region: w.objects.region,
      credentials: w.objects.rootKeys,
      forcePathStyle: true,
    });
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: w.objects.filesBucket, Key: row.object_key }),
      );
      expect(head.ContentType).toBe('application/pdf');
    } finally {
      client.destroy();
    }
  });

  it('TC-R1-17-28 the insert writes the audit event and the trigger row in 1 transaction', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-28'));
    const [row] = await w.documents(applicationId);
    if (row === undefined) throw new Error('no row');
    const events = await w.events('application.pdf_made');
    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event).toMatchObject({
      action: 'application.pdf_made',
      object_type: 'application_document',
      object_id: row.id,
      actor_id: 'documents',
      actor_role: 'system',
      ip: null,
      request_id: 'pdf-drive_a-28',
      old_value: null,
    });
    expect(event?.new_value).toEqual({
      applicationId,
      templateCode: 'application_pdf_standard',
      templateVersion: 2,
      language: 'en',
      sizeBytes: row.size_bytes,
    });
    const changes = await w.changes('application_document');
    expect(changes).toEqual([
      { table_name: 'application_document', operation: 'INSERT', txid: event?.txid },
    ]);
    await w.audit.link(DATABASE);
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.audit.appUrl, database: DATABASE, table });
      expect(result, table).toMatchObject({ status: 'ok', reason: null });
    }
  });

  it('TC-R1-17-28 the insert of the PDF row deletes its todo row in the same transaction', async () => {
    const w = world();
    const { applicationId } = await w.seed({ paymentState: 'not_required' });
    const todo = () =>
      w.sql<{ kind: string }>(DATABASE, (client) =>
        client.query(
          'select kind from document_todo where application_id = $1::bigint order by kind',
          [applicationId],
        ),
      );
    expect(await todo()).toEqual([{ kind: 'application_pdf' }, { kind: 'confirmation' }]);
    const { deps } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run('pdf-drive_a-todo'));
    expect(await todo()).toEqual([{ kind: 'confirmation' }]);
    const [event] = await w.events('application.pdf_made');
    expect(await w.changes('document_todo')).toEqual([
      { table_name: 'document_todo', operation: 'DELETE', txid: event?.txid },
    ]);
  });

  it('TC-R1-17-57 an ID of the job data is a parameter', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps } = setup(w);
    const unknownDrive = await errorOf(
      runApplicationPdf(deps, job(applicationId, 'wbp_si_2024'), run()),
    );
    expect(unknownDrive.code).toBe('drive_not_ready');
    const uuid = await errorOf(
      runApplicationPdf(deps, job('6f1c2b6e-0d3a-4d5e-9f00-123456789abc'), run()),
    );
    expect(uuid.code).toBe('bad_job_data');
    const injected = await errorOf(
      runApplicationPdf(deps, job('1; drop table application_document'), run()),
    );
    expect(injected.code).toBe('bad_job_data');
    const counts = await w.sql<{ applications: string; documents: string }>(DATABASE, (client) =>
      client.query(
        'select (select count(*) from application)::text as applications, (select count(*) from application_document)::text as documents',
      ),
    );
    expect(counts).toEqual([{ applications: '1', documents: '0' }]);
  });

  it('TC-R1-17-58 a job of another drive finds no application', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const { deps, renderer } = setup(w);
    await expect(runApplicationPdf(deps, job(applicationId, 'drive_b'), run())).resolves.toEqual({
      status: 'not_found',
    });
    expect(renderer.calls).toEqual([]);
  });

  it('TC-R1-17-25 a Bengali application gets a Bengali PDF', async () => {
    const w = world();
    const { applicationId } = await w.seed({ candidate: A10 });
    const { deps, renderer } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    const [row] = await w.documents(applicationId);
    expect(row?.language).toBe('bn');
    const html = renderer.calls[0] ?? '';
    expect(html).toContain('lang="bn"');
    expect(html).toContain('আবেদনপত্র');
    expect(html).toContain('WC24000002');
  });

  it('TC-R1-17-55 the log lines of the PDF job have only the permitted fields', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed({ printState: 'none' });
    const { deps, renderer, store } = setup(w);
    await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    await w.setPrintState(candidateId, 'photo', 'made');
    await w.setPrintState(candidateId, 'signature', 'made');
    store.failPut = 1;
    await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    renderer.failNext(1, new Error('boom'));
    await errorOf(runApplicationPdf(deps, job(applicationId), run('pdf-x', true)));
    await runApplicationPdf(deps, job(applicationId), run());
    await runApplicationPdf(deps, job(applicationId), run());
    await runApplicationPdf(deps, job('123456'), run());
    await errorOf(runApplicationPdf(deps, { driveCode: 'drive_a', applicationId: 'x' }, run()));
    const events = new Set<string>();
    for (const entry of w.logs) {
      const event = String(entry.fields.event);
      expect(event).toMatch(/^application_pdf_/);
      events.add(event);
      for (const key of Object.keys(entry.fields)) {
        expect(ALLOWED_LOG_FIELDS.has(key), `${event} ${key}`).toBe(true);
      }
    }
    expect([...events].sort()).toEqual([
      'application_pdf_exists',
      'application_pdf_failed',
      'application_pdf_made',
      'application_pdf_retry',
      'application_pdf_skipped',
      'application_pdf_waiting',
    ]);
  });

  // R1-61: the snapshot of the job is a strict copy of the snapshot of the API.
  interface Snapshot {
    [key: string]: unknown;
    personal: Record<string, unknown>;
  }

  async function patchSnapshot(
    w: DocumentsWorld,
    applicationId: string,
    change: (snapshot: Snapshot) => void,
  ): Promise<void> {
    const rows = await w.sql<{ profile_snapshot: Snapshot }>(DATABASE, (client) =>
      client.query('select profile_snapshot from application where id = $1::bigint', [
        applicationId,
      ]),
    );
    const snapshot = rows[0]?.profile_snapshot;
    if (snapshot === undefined) throw new Error('no row');
    change(snapshot);
    await w.sql(DATABASE, (client) =>
      client.query('update application set profile_snapshot = $2::jsonb where id = $1::bigint', [
        applicationId,
        JSON.stringify(snapshot),
      ]),
    );
  }

  it('TC-R1-152-48 (PDF) the standard PDF has the stored year, not the year of the snapshot', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    await patchSnapshot(w, applicationId, (snapshot) => {
      Object.assign(snapshot, {
        education: [{ level: 'madhyamik', board: 'WBBSE', year: 2009, rollNumber: null }],
      });
    });
    const { deps, renderer } = setup(w);
    await runApplicationPdf(deps, job(applicationId), run());
    expect(renderer.calls[0]).toContain('<td>2011</td>');
    expect(renderer.calls[0]).not.toContain('2009');
  });

  it('R1-61 merge PDF job renders a snapshot stored before R1-61 and reads the new keys as null', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    // Old education rows: no marks, no grade. The seed snapshot has none of the 5 R1-61 keys.
    await patchSnapshot(w, applicationId, (snapshot) => {
      Object.assign(snapshot, {
        education: [{ level: 'hs', board: 'WBCHSE', year: 2013, rollNumber: null }],
      });
    });
    viewInputs.length = 0;
    const { deps, renderer } = setup(w);
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    expect(renderer.calls[0]).toContain('WC24000001');
    const profile = viewInputs[0]?.draftProfile as application.DraftProfile;
    expect(profile.personal).toMatchObject({
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
    });
    expect(profile.education).toEqual([
      { level: 'hs', board: 'WBCHSE', year: 2013, rollNumber: null, marks: null, grade: null },
    ]);
  });

  it('R1-61 merge PDF job passes the new profile keys of the snapshot to the view', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    await patchSnapshot(w, applicationId, (snapshot) => {
      Object.assign(snapshot.personal, {
        maritalStatus: 'married',
        husbandName: 'RAJ MONDAL',
        religion: 'other',
        religionOther: 'Sarna',
        community: 'ST',
      });
    });
    viewInputs.length = 0;
    const { deps } = setup(w);
    await expect(runApplicationPdf(deps, job(applicationId), run())).resolves.toEqual({
      status: 'made',
    });
    const profile = viewInputs[0]?.draftProfile as application.DraftProfile;
    expect(profile.personal).toMatchObject({
      maritalStatus: 'married',
      husbandName: 'RAJ MONDAL',
      religion: 'other',
      religionOther: 'Sarna',
      community: 'ST',
    });
    expect(profile.contact).toEqual({ mobile: '9876610001', email: 'ananya@example.test' });
  });

  it('R1-61 merge PDF job fails a snapshot that misses a required key as snapshot_unreadable', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    await patchSnapshot(w, applicationId, (snapshot) => {
      delete snapshot.contact;
    });
    const { deps, renderer } = setup(w);
    const error = await errorOf(runApplicationPdf(deps, job(applicationId), run()));
    expect(error.code).toBe('snapshot_unreadable');
    expect(renderer.calls).toEqual([]);
    expect(await w.documents(applicationId)).toEqual([]);
  });
});
