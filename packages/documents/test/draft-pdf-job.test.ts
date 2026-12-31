// R1-153 part 3: the job draft-pdf and its clean-up on a real PostgreSQL and SeaweedFS, with the
// fake renderer.
import { newUploadId, type FileStore, FileStorageError } from '@prb/files';
import { draftPdfDigestOf, type DraftPdfSource } from '@prb/application';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  draftPdfJobOptions,
  draftPdfKeyOf,
  draftSourceKeyOf,
  parseDraftPdfJobData,
  type DraftPdfJobData,
} from '../src/draft.js';
import { runDraftPdf, runDraftPdfSweep } from '../src/jobs/draft-job.js';
import { runApplicationPdf } from '../src/jobs/pdf-job.js';
import { D1, documentsDriveEdit } from '../src/test-support/documents-seed.js';
import { efrSeedOptions } from '../src/test-support/efr-seed.js';
import { createFakeRenderer } from '../src/test-support/fake-renderer.js';
import { K1 } from '../src/test-support/legacy-seed.js';
import { DATABASE, DRIVE, useDocumentsWorld, type DocumentsWorld } from './support/world.js';

const world = useDocumentsWorld();
const NOW = new Date('2026-12-30T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

beforeEach(async () => {
  await world().sql(DATABASE, (client) => client.query('delete from application_draft_pdf'));
});

interface State {
  state: string;
  error_code: string | null;
  made: boolean;
  removed: boolean;
}

async function stateOf(w: DocumentsWorld, id: string): Promise<State | undefined> {
  const [row] = await w.sql<State>(DATABASE, (client) =>
    client.query(
      'select state, error_code, made_at is not null as made, removed_at is not null as removed from application_draft_pdf where public_id = $1',
      [id],
    ),
  );
  return row;
}

interface ApplicationRow {
  dob: string | null;
  gender: string | null;
  caste: string | null;
  domicile_state: string | null;
  post: string | null;
  post_preferences: string[] | null;
  extra_fields: DraftPdfSource['columns']['extraFields'];
  profile_snapshot: Record<string, unknown>;
  place: string;
  declarations: DraftPdfSource['declarations'];
  payment_state: string;
}

/** The record that the request of the candidate of a seeded application stores. */
async function sourceOf(w: DocumentsWorld, applicationId: string): Promise<DraftPdfSource> {
  const [row] = await w.sql<ApplicationRow>(DATABASE, (client) =>
    client.query(
      'select dob::text as dob, gender, caste, domicile_state, post, post_preferences, extra_fields, profile_snapshot, place, declarations, payment_state from application where id = $1::bigint',
      [applicationId],
    ),
  );
  if (row === undefined) throw new Error('no application');
  const files = await w.sql<{ slot: string; sha256: string }>(DATABASE, (client) =>
    client.query(
      "select f.slot, f.sha256 from application_file f join application a on a.candidate_id = f.candidate_id where a.id = $1::bigint and f.state = 'checked'",
      [applicationId],
    ),
  );
  const profile = { ...row.profile_snapshot };
  delete profile.profileVersion;
  return {
    format: 1,
    configVersion: 1,
    columns: {
      dob: row.dob,
      gender: row.gender,
      caste: row.caste,
      domicileState: row.domicile_state,
      post: row.post,
      postPreferences: row.post_preferences,
      isExServiceman: false,
      isCivicVolunteer: false,
      isHomeGuard: false,
      isMsp: false,
      isSports: false,
      fee: null,
      extraFields: row.extra_fields,
    },
    profile: profile as unknown as DraftPdfSource['profile'],
    place: row.place,
    language: 'en',
    declarations: row.declarations,
    paymentState: row.payment_state,
    files,
  };
}

interface Options {
  requestedAt?: Date;
  state?: 'requested' | 'made' | 'failed';
  withPdf?: boolean;
  withSource?: boolean;
}

async function request(
  w: DocumentsWorld,
  candidateId: string,
  source: DraftPdfSource,
  options: Options = {},
): Promise<string> {
  const id = newUploadId();
  if (options.withSource !== false) {
    await w.root.put(
      draftSourceKeyOf(DRIVE, id),
      new TextEncoder().encode(JSON.stringify(source)),
      'application/json',
    );
  }
  if (options.withPdf === true) {
    await w.root.put(draftPdfKeyOf(DRIVE, id), new Uint8Array([1]), 'application/pdf');
  }
  const state = options.state ?? 'requested';
  await w.sql(DATABASE, (client) =>
    client.query(
      "insert into application_draft_pdf (public_id, candidate_id, source_digest, config_version, state, error_code, requested_at, made_at) values ($1, $2, $3, $6, $4, case when $4 = 'failed' then 'render_failed' end, $5, case when $4 = 'made' then $5::timestamptz end)",
      [
        id,
        candidateId,
        draftPdfDigestOf(source),
        state,
        options.requestedAt ?? NOW,
        source.configVersion,
      ],
    ),
  );
  return id;
}

function deps(w: DocumentsWorld, store: FileStore = w.store) {
  const renderer = createFakeRenderer();
  return {
    renderer,
    deps: { centralDatabaseUrl: w.audit.appUrl, store, renderer, logger: w.logger },
  };
}

const run = (lastAttempt = false) => ({ jobId: 'draft-drive_a-test', lastAttempt });
const failedEvent = (id: string, errorCode: string) => ({
  action: 'application.draft_pdf_failed',
  object_type: 'application_draft_pdf',
  object_id: id,
  actor_role: 'system',
  new_value: { errorCode },
});
const job = (id: string): DraftPdfJobData => ({ driveCode: DRIVE, draftPdfId: id });

describe('R1-153 the job draft-pdf', () => {
  it('TC-R1-153-65 it makes 1 PDF with the values of the final PDF, and runs again with no change', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed({ paymentState: 'not_required' });
    const id = await request(w, candidateId, await sourceOf(w, applicationId));
    const { deps: d, renderer } = deps(w);
    await expect(runDraftPdf(d, job(id), run())).resolves.toEqual({ status: 'made' });
    expect(await stateOf(w, id)).toEqual({
      state: 'made',
      error_code: null,
      made: true,
      removed: false,
    });
    expect(await w.objectAt(draftPdfKeyOf(DRIVE, id))).toBeDefined();
    await expect(runDraftPdf(d, job(id), run())).resolves.toEqual({ status: 'exists' });
    expect(renderer.calls).toHaveLength(1);
    const draft = renderer.calls[0] ?? '';
    expect(draft).toContain('class="draft-mark"');
    expect(draft).not.toContain('WC24000001');

    await runApplicationPdf(d, { driveCode: DRIVE, applicationId }, run());
    const final = renderer.calls[1] ?? '';
    const bodyOf = (html: string) => html.slice(html.indexOf('<body>'));
    const plain = bodyOf(draft).replace(/<div class="draft-mark"[\s\S]*?<\/div>(?=<\/body>)/, '');
    expect(plain).toBe(
      bodyOf(final)
        .replaceAll('WC24000001', 'DRAFT')
        .replaceAll(/10 March 2024[^<]*/g, 'DRAFT'),
    );
    const events = await w.events('application.draft_pdf');
    expect(events.map((event) => event.action)).toEqual(['application.draft_pdf_made']);
  });

  it('TC-R1-153-106 the draft prints the documents of its record, as the final PDF', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed({
      ...efrSeedOptions(D1, { configVersion: 154, edit: documentsDriveEdit() }),
      documentSlots: ['document.madhyamik', 'document.st'],
    });
    const source = { ...(await sourceOf(w, applicationId)), configVersion: 154 };
    const id = await request(w, candidateId, source);
    const { deps: d, renderer } = deps(w);
    await expect(runDraftPdf(d, job(id), run())).resolves.toEqual({ status: 'made' });
    await runApplicationPdf({ ...d, checksumKey: K1 }, { driveCode: DRIVE, applicationId }, run());
    const [draft, final] = renderer.calls.map(
      (html) => /<table class="docs">[\s\S]*?<\/table>/.exec(html)?.[0],
    );
    expect(draft).toContain('TEST/ST/0042');
    expect(draft).not.toContain('Madhyamik mark sheet');
    expect(final).toBe(draft);
    expect(JSON.stringify(w.logs)).not.toContain('TEST/ST');
  });

  it('TC-R1-153-65 a store error is tried again, and the last attempt marks the row as failed', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const id = await request(w, candidateId, await sourceOf(w, applicationId));
    const broken: FileStore = {
      ...w.store,
      put: () => Promise.reject(new FileStorageError(new Error('down'))),
    };
    const { deps: d } = deps(w, broken);
    await expect(runDraftPdf(d, job(id), run())).rejects.toMatchObject({
      code: 'storage_unavailable',
    });
    expect((await stateOf(w, id))?.state).toBe('requested');
    expect(await w.events('application.draft_pdf')).toEqual([]);
    await expect(runDraftPdf(d, job(id), run(true))).rejects.toMatchObject({
      code: 'storage_unavailable',
    });
    expect(await stateOf(w, id)).toMatchObject({
      state: 'failed',
      error_code: 'storage_unavailable',
    });
    expect(await w.events('application.draft_pdf')).toMatchObject([
      failedEvent(id, 'storage_unavailable'),
    ]);
  });

  it('TC-R1-153-65 a lost record fails at the first attempt', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const id = await request(w, candidateId, await sourceOf(w, applicationId), {
      withSource: false,
    });
    await expect(runDraftPdf(deps(w).deps, job(id), run())).rejects.toMatchObject({
      code: 'draft_source_missing',
    });
    expect(await stateOf(w, id)).toMatchObject({
      state: 'failed',
      error_code: 'draft_source_missing',
    });
    expect(await w.events('application.draft_pdf')).toMatchObject([
      failedEvent(id, 'draft_source_missing'),
    ]);
  });

  it('TC-R1-153-65 another photo than the photo of the record gives no PDF', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const source = await sourceOf(w, applicationId);
    source.files = source.files.map((file) => ({ ...file, sha256: 'A'.repeat(43) + '=' }));
    const id = await request(w, candidateId, source);
    await expect(runDraftPdf(deps(w).deps, job(id), run())).rejects.toMatchObject({
      code: 'checksum_mismatch',
    });
  });

  it('TC-R1-153-65 the data and the options of the job', () => {
    const id = newUploadId();
    expect(parseDraftPdfJobData(job(id))).toEqual(job(id));
    for (const data of [
      null,
      {},
      job('x'),
      { ...job(id), more: 1 },
      { ...job(id), driveCode: 'A' },
    ]) {
      expect(() => parseDraftPdfJobData(data)).toThrow('bad_job_data');
    }
    expect(draftPdfJobOptions(job(id))).toMatchObject({
      jobId: `draft-${DRIVE}-${id}`,
      attempts: 5,
      backoff: { type: 'fixed', delay: 5000 },
    });
  });
});

describe('R1-153 the clean-up of the draft PDFs', () => {
  const sweep = (w: DocumentsWorld, added: DraftPdfJobData[] = [], store = w.store) =>
    runDraftPdfSweep(
      {
        centralDatabaseUrl: w.audit.appUrl,
        store,
        logger: w.logger,
        now: () => NOW,
      },
      (data) => {
        added.push(data);
        return Promise.resolve(true);
      },
    );

  it('TC-R1-153-65 the sweep adds a request that the queue lost, and fails a very old one', async () => {
    const w = world();
    const { applicationId } = await w.seed();
    const source = await sourceOf(w, applicationId);
    const fresh = await request(w, 'cand-1', source, { requestedAt: ago(10_000) });
    const lost = await request(w, 'cand-2', source, { requestedAt: ago(MINUTE) });
    const old = await request(w, 'cand-3', source, { requestedAt: ago(31 * MINUTE) });
    const added: DraftPdfJobData[] = [];
    await sweep(w, added);
    expect(added).toEqual([job(lost)]);
    expect((await stateOf(w, fresh))?.state).toBe('requested');
    expect(await stateOf(w, old)).toMatchObject({ state: 'failed', error_code: 'timeout' });
    expect(await w.events('application.draft_pdf')).toMatchObject([failedEvent(old, 'timeout')]);
  });

  it('TC-R1-153-72 it removes the files of a replaced, a submitted and an old draft', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const source = await sourceOf(w, applicationId);
    const made = { state: 'made', withPdf: true } as const;
    const replaced = await request(w, 'cand-1', source, { ...made, requestedAt: ago(HOUR) });
    const current = await request(w, 'cand-1', source, { ...made, requestedAt: ago(MINUTE) });
    const submitted = await request(w, candidateId, source, { ...made, requestedAt: ago(MINUTE) });
    const old = await request(w, 'cand-2', source, { ...made, requestedAt: ago(25 * HOUR) });
    const failed = await request(w, 'cand-3', source, {
      state: 'failed',
      requestedAt: ago(25 * HOUR),
    });
    await sweep(w);
    const events = await w.events('application.draft_pdf_removed');
    expect(events.map((event) => event.object_id).sort()).toEqual(
      [replaced, submitted, old, failed].sort(),
    );
    for (const id of [replaced, submitted, old, failed]) {
      expect((await stateOf(w, id))?.removed, id).toBe(true);
      expect(await w.objectAt(draftPdfKeyOf(DRIVE, id))).toBeUndefined();
      expect(await w.objectAt(draftSourceKeyOf(DRIVE, id))).toBeUndefined();
    }
    expect((await stateOf(w, current))?.removed).toBe(false);
    expect(await w.objectAt(draftPdfKeyOf(DRIVE, current))).toBeDefined();
    expect(await w.objectAt(draftSourceKeyOf(DRIVE, current))).toBeDefined();
  });

  it('TC-R1-153-111 a draft that the sweep removes while its PDF is made leaves no file', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const id = await request(w, candidateId, await sourceOf(w, applicationId), {
      requestedAt: ago(25 * HOUR),
    });
    const { deps: d } = deps(w);
    const render = d.renderer.render.bind(d.renderer);
    d.renderer.render = async (...input) => {
      const bytes = await render(...input);
      await w.sql(DATABASE, (client) =>
        client.query('update application_draft_pdf set removed_at = $2 where public_id = $1', [
          id,
          NOW,
        ]),
      );
      return bytes;
    };
    expect(await runDraftPdf(d, job(id), run())).toEqual({ status: 'exists' });
    expect(await w.objectAt(draftPdfKeyOf(DRIVE, id))).toBeUndefined();
  });

  it('TC-R1-153-118 the next attempt of the job deletes the PDF of a removed draft', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const id = await request(w, candidateId, await sourceOf(w, applicationId), { withPdf: true });
    await w.sql(DATABASE, (client) =>
      client.query('update application_draft_pdf set removed_at = $2 where public_id = $1', [
        id,
        NOW,
      ]),
    );
    expect(await runDraftPdf(deps(w).deps, job(id), run())).toEqual({ status: 'not_found' });
    expect(await w.objectAt(draftPdfKeyOf(DRIVE, id))).toBeUndefined();
  });

  it('TC-R1-153-118 a PDF that the job stores between the delete and the mark of the sweep goes too', async () => {
    const w = world();
    const { applicationId, candidateId } = await w.seed();
    const id = await request(w, candidateId, await sourceOf(w, applicationId), {
      requestedAt: ago(25 * HOUR),
      state: 'made',
      withPdf: true,
    });
    const key = draftPdfKeyOf(DRIVE, id);
    let deletes = 0;
    const store: FileStore = {
      ...w.store,
      removeDraftDocument: async (target) => {
        await w.store.removeDraftDocument(target);
        // The job stores its PDF directly after the first delete of the sweep.
        if (target === key && (deletes += 1) === 1) {
          await w.root.put(key, new Uint8Array([1]), 'application/pdf');
        }
      },
    };
    await sweep(w, [], store);
    expect((await stateOf(w, id))?.removed).toBe(true);
    expect(await w.objectAt(key)).toBeUndefined();
  });

  it('TC-R1-153-72 the store removes only a draft document', async () => {
    const w = world();
    const key = `documents/${DRIVE}/${newUploadId()}`;
    await w.root.put(key, new Uint8Array([1]), 'application/pdf');
    for (const other of [
      key,
      'draft-documents/',
      `draft-documents/${DRIVE}/../${newUploadId()}.json`,
      `x/draft-documents/${DRIVE}/${newUploadId()}.json`,
    ]) {
      await expect(w.store.removeDraftDocument(other), other).rejects.toThrow('file_storage_error');
    }
    expect(await w.objectAt(key)).toBeDefined();
  });
});
