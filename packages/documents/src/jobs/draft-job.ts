// The job `draft-pdf` and the job `draft-pdf-sweep` (R1-153). `draft-pdf` makes the PDF of the
// record that the API stored at the request of the candidate, with the template, the model and the
// images of the final PDF, and with the mark DRAFT on each page. It reads the answers only from
// that record, so the PDF shows exactly the content of the digest of its row. The sweep adds a lost
// request again, ends a request that waits too long, and removes the files that are not necessary
// any more. A log line has the drive, the job and a code, never a value, a key or a link.
import { draftPdfDigestOf, type DraftPdfSource } from '@prb/application';
import { errorFields, openAuditDatabases, withAudit } from '@prb/audit';
import { readConfigVersion } from '@prb/drive-config/read';
import { DEFAULT_APPLICATION_PDF_TEMPLATE } from '@prb/drives';
import { readApplicationImages } from '@prb/files/jobs';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import {
  draftPdfKeyOf,
  draftSourceKeyOf,
  findDraftPdf,
  markDraftPdfFailed,
  markDraftPdfMade,
  markDraftPdfRemoved,
  oldDraftPdfs,
  parseDraftPdfJobData,
  waitingDraftPdfs,
  type DraftPdfJobData,
  type DraftPdfRow,
} from '../draft.js';
import { applicationHtmlOf } from '../html.js';
import { findTemplate, LIBRARY } from '../library/index.js';
import { DocumentJobError, documentJobErrorOf, isPermanentDocumentError } from './errors.js';
import {
  imageSource,
  modelOf,
  readImage,
  render,
  storeCall,
  templateOptionsOf,
  viewOf,
  type PdfJobDeps,
} from './pdf-job.js';

export type DraftPdfJobDeps = Omit<PdfJobDeps, 'checksumKey'>;

/** The largest record that the job reads. */
const MAX_SOURCE_BYTES = 1_048_576;
/** A request that waits longer than this gets its job again (the queue lost it). */
const LOST_AFTER_MS = 30_000;
/** A request that waits longer than this fails. */
const TIMEOUT_MS = 30 * 60_000;
/** The files of a draft PDF stay at most this long. */
const KEEP_MS = 24 * 60 * 60_000;
const SWEEP_LIMIT = 500;

// The record is JSON of the API. The digest check after the parse ties it to its row.
const SOURCE = z.object({
  format: z.literal(1),
  configVersion: z.int(),
  columns: z.looseObject({
    dob: z.string().nullable(),
    gender: z.string().nullable(),
    caste: z.string().nullable(),
    domicileState: z.string().nullable(),
    post: z.string().nullable(),
    postPreferences: z.array(z.string()).nullable(),
    extraFields: z.record(z.string(), z.unknown()),
  }),
  profile: z.looseObject({}),
  place: z.string(),
  language: z.enum(['en', 'bn']),
  declarations: z.looseObject({}),
  paymentState: z.string(),
  files: z.array(z.object({ slot: z.string(), sha256: z.string() })),
});

function auditOf(action: string, jobId: string) {
  return {
    actorId: 'documents',
    actorRole: 'system' as const,
    ip: null,
    device: null,
    requestId: jobId,
    action,
    objectType: 'application_draft_pdf',
  };
}

// The row changed before this job: the transaction and its audit event roll back.
class NoChange extends Error {}

/** 1 audited change of a row: false when the row was changed before. */
async function change(
  db: Kysely<unknown>,
  action: string,
  jobId: string,
  publicId: string,
  run: (trx: Kysely<unknown>) => Promise<boolean>,
  newValue?: Record<string, string>,
): Promise<boolean> {
  try {
    await withAudit(
      db,
      auditOf(action, jobId),
      async (trx) => {
        if (!(await run(trx))) throw new NoChange();
      },
      {
        isolationLevel: 'read committed',
        objectId: () => publicId,
        ...(newValue === undefined ? {} : { newValue: () => newValue }),
      },
    );
    return true;
  } catch (error) {
    if (error instanceof NoChange) return false;
    throw error;
  }
}

/** lastAttempt: as in runApplicationPdf. */
export async function runDraftPdf(
  deps: DraftPdfJobDeps,
  data: DraftPdfJobData,
  run: { jobId: string; lastAttempt: boolean },
): Promise<{ status: 'made' | 'exists' | 'not_found' }> {
  const now = deps.now ?? (() => new Date());
  const target = parseDraftPdfJobData(data);
  const fields = { driveCode: target.driveCode, jobId: run.jobId };
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let db: Kysely<unknown> | undefined;
  try {
    const ref = (await databases.list()).find((item) => item.driveCode === target.driveCode);
    if (ref?.state !== 'ready') throw new DocumentJobError('drive_not_ready');
    db = databases.open(ref);
    const row = await findDraftPdf(db, target.draftPdfId);
    if (row === undefined) return { status: 'not_found' };
    if (row.removedAt !== null) {
      // An earlier attempt can have stored the PDF and failed before its clean-up.
      await deps.store.removeDraftDocument(draftPdfKeyOf(target.driveCode, row.publicId));
      return { status: 'not_found' };
    }
    if (row.state !== 'requested') return { status: 'exists' };
    await makePdf(deps, databases.central, db, target, row);
    const drive = db;
    const made = await change(drive, 'application.draft_pdf_made', run.jobId, row.publicId, (trx) =>
      markDraftPdfMade(trx, row.publicId, now()),
    );
    if (!made) {
      // The sweep removed the row during the render: no later sweep reads it, so the job deletes the
      // PDF that it stored.
      if ((await findDraftPdf(db, row.publicId))?.removedAt != null) {
        await deps.store.removeDraftDocument(draftPdfKeyOf(target.driveCode, row.publicId));
      }
      return { status: 'exists' };
    }
    const waitMs = now().getTime() - row.requestedAt.getTime();
    deps.logger.info({ ...fields, event: 'draft_pdf_made', waitMs }, 'draft pdf made');
    return { status: 'made' };
  } catch (raw) {
    const error = documentJobErrorOf(raw);
    const { errorName } = errorFields(raw);
    const line = { ...fields, errorCode: error.code, errorName };
    if (run.lastAttempt || isPermanentDocumentError(error)) {
      deps.logger.error({ ...line, event: 'draft_pdf_failed' }, 'draft pdf failed');
      // The candidate sees the failure and gets the way out. When this write fails too, the sweep
      // ends the request.
      if (db !== undefined) {
        await fail(db, run.jobId, target.draftPdfId, error.code).catch((cause: unknown) => {
          deps.logger.error(
            { ...fields, event: 'draft_pdf_state_failed', ...errorFields(cause) },
            'draft pdf state failed',
          );
        });
      }
    } else {
      deps.logger.warn({ ...line, event: 'draft_pdf_retry' }, 'draft pdf retry');
    }
    throw error;
  } finally {
    // An error of the close does not hide the error of the job.
    await databases.close().catch(() => undefined);
  }
}

function fail(
  db: Kysely<unknown>,
  jobId: string,
  publicId: string,
  errorCode: string,
): Promise<boolean> {
  return change(
    db,
    'application.draft_pdf_failed',
    jobId,
    publicId,
    (trx) => markDraftPdfFailed(trx, publicId, errorCode),
    { errorCode },
  );
}

/** The record of the row, checked with the digest of the row. */
async function readSource(
  deps: DraftPdfJobDeps,
  driveCode: string,
  row: DraftPdfRow,
): Promise<DraftPdfSource> {
  const bytes = await storeCall(() =>
    deps.store.read(draftSourceKeyOf(driveCode, row.publicId), MAX_SOURCE_BYTES),
  );
  if (bytes === undefined) throw new DocumentJobError('draft_source_missing');
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (SOURCE.safeParse(json).success) {
      const source = json as DraftPdfSource;
      if (draftPdfDigestOf(source) === row.sourceDigest) return source;
    }
  } catch {
    // Not JSON: the error below.
  }
  throw new DocumentJobError('draft_source_missing');
}

async function makePdf(
  deps: DraftPdfJobDeps,
  central: Kysely<unknown>,
  db: Kysely<unknown>,
  target: DraftPdfJobData,
  row: DraftPdfRow,
): Promise<void> {
  const source = await readSource(deps, target.driveCode, row);
  const version = await readConfigVersion(central, target.driveCode, row.configVersion);
  if (!version.ok) throw new DocumentJobError('config_unreadable');
  // The view of the final PDF. The number and the time do not print: the model of a draft replaces
  // them.
  const view = viewOf(
    {
      id: '0',
      applicationNo: 'DRAFT',
      candidateId: row.candidateId,
      state: null,
      paymentState: source.paymentState,
      submittedAt: row.requestedAt,
      configVersion: row.configVersion,
      columns: source.columns,
      profileSnapshot: source.profile,
      place: source.place,
      declaration: null,
      declarations: source.declarations,
      editCount: 0,
      editedAt: null,
    },
    version,
  );
  const template = findTemplate(
    'application_pdf',
    version.facts.templates?.applicationPdf ?? DEFAULT_APPLICATION_PDF_TEMPLATE,
    deps.library ?? LIBRARY,
    templateOptionsOf(version),
  );
  if (template === undefined) throw new DocumentJobError('template_not_found');
  const model = modelOf(
    {},
    {
      template,
      view,
      language: source.language,
      facts: version.facts,
      uploaded: source.files.map((file) => file.slot),
      draft: true,
    },
  );

  const rows = await readApplicationImages(db, row.candidateId);
  const imageOf = async (slot: 'photo' | 'signature'): Promise<Uint8Array> => {
    const image = rows.find((item) => item.slot === slot);
    if (image === undefined) throw new DocumentJobError('print_copy_missing');
    // A newer file of the slot: the PDF would not show the content of its record.
    if (image.sha256 !== source.files.find((file) => file.slot === slot)?.sha256) {
      throw new DocumentJobError('checksum_mismatch');
    }
    const copy = imageSource(image);
    if (copy === 'missing') throw new DocumentJobError('print_copy_missing');
    if (copy === 'waiting') throw new DocumentJobError('print_copy_not_ready');
    return readImage(deps.store, copy);
  };
  const [photo, signature] = await Promise.all([imageOf('photo'), imageOf('signature')]);
  const html = applicationHtmlOf({
    template,
    language: source.language,
    model,
    images: { photo, signature },
    draft: true,
  });
  const bytes = await render(deps.renderer, html);
  const key = draftPdfKeyOf(target.driveCode, row.publicId);
  await storeCall(() => deps.store.put(key, bytes, 'application/pdf'));
}

/** `add`: adds the job of a request again (nothing when the queue has it). */
export async function runDraftPdfSweep(
  deps: Omit<DraftPdfJobDeps, 'renderer' | 'library'>,
  add: (data: DraftPdfJobData) => Promise<boolean>,
  jobId = 'draft-pdf-sweep',
): Promise<{ queued: number; failed: number; removed: number }> {
  const now = (deps.now ?? (() => new Date()))().getTime();
  const count = { queued: 0, failed: 0, removed: 0 };
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  try {
    for (const ref of await databases.list()) {
      const driveCode = ref.driveCode;
      if (driveCode === null || ref.state !== 'ready') continue;
      try {
        const db = databases.open(ref);
        for (const row of await waitingDraftPdfs(db, new Date(now - LOST_AFTER_MS), SWEEP_LIMIT)) {
          if (row.requestedAt.getTime() <= now - TIMEOUT_MS) {
            if (await fail(db, jobId, row.publicId, 'timeout')) count.failed += 1;
          } else if (await add({ driveCode, draftPdfId: row.publicId })) {
            count.queued += 1;
          }
        }
        for (const publicId of await oldDraftPdfs(db, new Date(now - KEEP_MS), SWEEP_LIMIT)) {
          await deps.store.removeDraftDocument(draftPdfKeyOf(driveCode, publicId));
          await deps.store.removeDraftDocument(draftSourceKeyOf(driveCode, publicId));
          await change(db, 'application.draft_pdf_removed', jobId, publicId, async (trx) => {
            await markDraftPdfRemoved(trx, publicId, new Date(now));
            return true;
          });
          // A job that stored its PDF after the first delete and before the mark. After the mark,
          // the job deletes it.
          await deps.store.removeDraftDocument(draftPdfKeyOf(driveCode, publicId));
          count.removed += 1;
        }
      } catch (error) {
        // The next run tries this drive again.
        deps.logger.error(
          { event: 'draft_pdf_sweep_failed', driveCode, ...errorFields(error) },
          'draft pdf sweep failed',
        );
      }
    }
    if (count.queued + count.failed + count.removed > 0) {
      deps.logger.info({ event: 'draft_pdf_sweep', ...count }, 'draft pdf sweep');
    }
    return count;
  } finally {
    await databases.close().catch(() => undefined);
  }
}
