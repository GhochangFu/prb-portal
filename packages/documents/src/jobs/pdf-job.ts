// The job `application-pdf` (R1-17 lead decisions L1, L5, L6): 1 application PDF of a submitted
// application, from its row and its profile snapshot, with the 2 images of the application. The
// job is safe to run again: a row of the same source digest gives `exists`. 1 run at a time for
// each application (planner decision P6): the run takes a transaction advisory lock (item gate,
// finding R1: a session lock breaks behind PgBouncer in transaction mode), and the check, the
// render, the put and the audited insert run in that 1 transaction. The render timeout
// (PDF_RENDER_TIMEOUT_MS) and the request timeout of the store bound it. A log line has only the fields of L9: never a candidate
// value, a key, a link or a part of the HTML or the PDF.
import { createHash } from 'node:crypto';
import {
  buildDraftView,
  editedProfileValues,
  formValuesOf,
  isPaymentState,
  profileFormValues,
  type DraftProfile,
  type DraftView,
} from '@prb/application';
import { errorFields, openAuditDatabases, withAudit, type AuditLogger } from '@prb/audit';
import { readConfigVersion } from '@prb/drive-config/read';
import { DEFAULT_APPLICATION_PDF_TEMPLATE, printsDocuments, type DriveFacts } from '@prb/drives';
import { FileStorageError, type FileStore } from '@prb/files';
import {
  readApplicationImages,
  readDocumentSlots,
  type ApplicationImageRow,
} from '@prb/files/jobs';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';
import { applicationHtmlOf } from '../html.js';
import { documentKeyOf } from '../keys.js';
import { findTemplate, LIBRARY } from '../library/index.js';
import {
  legacyDocumentModelOf,
  legacyLinesDocumentModelOf,
  type LegacyApplicationDocumentModel,
  type LegacyLinesApplicationDocumentModel,
} from '../legacy/model.js';
import { documentModelOf, sourceDigestOf, type ApplicationDocumentModel } from '../model.js';
import { PdfRenderError, type PdfRenderer } from '../renderer.js';
import type { DocumentTemplate } from '../template/types.js';
import { DocumentJobError, documentJobErrorOf, isPermanentDocumentError } from './errors.js';
import { parseDocumentJobData, type DocumentJobData } from './queue.js';
import {
  findDocument,
  insertDocument,
  languageOf,
  readDocumentApplication,
  type DocumentApplicationRow,
} from './rows.js';

/** The logger of the document jobs: the AuditLogger with `warn` (a pino logger has it). */
export interface DocumentsLogger extends AuditLogger {
  warn(fields: object, message?: string): void;
}

export interface PdfJobDeps {
  centralDatabaseUrl: string;
  store: FileStore;
  renderer: PdfRenderer;
  logger: DocumentsLogger;
  /**
   * APPLICATION_PDF_CHECKSUM_KEY (R1-76). Only a template with the model 'legacy' or
   * 'legacy_lines' (R1-88) needs it.
   * undefined: not set. The job never logs it.
   */
  checksumKey?: string | undefined;
  /** Tests only. Default LIBRARY. */
  library?: readonly DocumentTemplate[];
  now?: () => Date;
}

export interface PdfJobResult {
  status: 'made' | 'exists' | 'not_found' | 'not_submitted';
}

const ACTOR = 'documents';
/** The largest image object that the job reads (the limit of a file row). */
const MAX_IMAGE_BYTES = 2_097_152;

const MASTER = z.object({
  code: z.string(),
  nameEn: z.string(),
  nameBn: z.string(),
  active: z.boolean(),
});

const ADDRESS = z.object({
  state: MASTER,
  line: z.string(),
  district: MASTER.nullable(),
  districtName: z.string().nullable(),
  subdivision: MASTER.nullable(),
  policeStation: MASTER.nullable(),
  policeStationName: z.string().nullable(),
  postOffice: z.string(),
  pinCode: z.string(),
  railwayStation: z.string(),
});

// The stored profile snapshot (the rule of SNAPSHOT of apps/api/src/application/snapshot.ts): the
// names of the applicant and the profile of the view (R1-61 P12) come from this 1 parse. The other
// keys (profileVersion) pass.
const SNAPSHOT = z.object({
  personal: z.object({
    name: z.string(),
    dateOfBirth: z.string(),
    fatherName: z.string().nullable(),
    motherName: z.string().nullable(),
    gender: z.string().nullable(),
    category: z.string().nullable(),
    // R1-61 P9: a snapshot stored before R1-61 has no such key; it reads as null.
    maritalStatus: z.string().nullable().default(null),
    husbandName: z.string().nullable().default(null),
    religion: z.string().nullable().default(null),
    religionOther: z.string().nullable().default(null),
    community: z.string().nullable().default(null),
    // R1-142: a snapshot stored before R1-142 has no such key; it reads as null.
    obcCommunity: z.string().nullable().default(null),
  }),
  contact: z.object({ mobile: z.string(), email: z.string() }),
  address: z
    .object({
      permanent: ADDRESS,
      communicationSameAsPermanent: z.boolean().nullable(),
      communication: ADDRESS.nullable(),
    })
    .nullable(),
  education: z.array(
    z.object({
      level: z.string(),
      board: z.string(),
      year: z.number(),
      rollNumber: z.string().nullable(),
      marks: z.number().nullable().default(null),
      grade: z.string().nullable().default(null),
    }),
  ),
  languages: z.array(z.object({ language: z.string(), ability: z.string() })),
});

// R1-61 P12: the parsed snapshot and DraftProfile have the same keys at each level (the drift
// guard of draftProfileOf of the API). A key that one side adds or drops fails this type check.
type KeysOf<T> = T extends readonly (infer U)[]
  ? KeysOf<NonNullable<U>>[]
  : T extends object
    ? { [K in keyof T]-?: KeysOf<NonNullable<T[K]>> }
    : unknown;
type SameKeys<A, B> = [KeysOf<A>] extends [KeysOf<B>]
  ? [KeysOf<B>] extends [KeysOf<A>]
    ? true
    : false
  : false;
type MustBeTrue<T extends true> = T;
/** The type check of the keys (no value at run time). */
export type PdfSnapshotKeysCheck = MustBeTrue<SameKeys<z.output<typeof SNAPSHOT>, DraftProfile>>;

/** The fields of the log lines of 1 run (L9). */
interface LogFields {
  event?: string;
  driveCode?: string;
  applicationId?: string;
  jobId: string;
  templateCode?: string;
  templateVersion?: number;
  language?: 'en' | 'bn';
}

// The view of the submitted application, from its row, the drive at its version and its snapshot.
// It never reads the draft and never reads the current profile. R1-22 P10: the profile values of
// the fields of `editWindow.fields` of the version come from the row (an edited category shows);
// the other profile values come from the snapshot.
export function viewOf(
  row: DocumentApplicationRow,
  version: { facts: DriveFacts; rules: Parameters<typeof buildDraftView>[0]['rules'] },
): DraftView {
  const snapshot = SNAPSHOT.safeParse(row.profileSnapshot);
  if (!snapshot.success) throw new DocumentJobError('snapshot_unreadable');
  const { personal } = snapshot.data;
  const permanent = snapshot.data.address?.permanent ?? null;
  const stateCode = permanent?.state.code ?? null;
  if (personal.gender === null || personal.category === null || stateCode === null) {
    throw new DocumentJobError('snapshot_unreadable');
  }
  const { facts, rules } = version;
  const submittedAt = row.submittedAt ?? new Date(0);
  const fieldValues = formValuesOf(rules, row.columns);
  const applicant = {
    name: personal.name,
    fatherName: personal.fatherName,
    motherName: personal.motherName,
  };
  // The typed copy (no cast): the same snapshot as `applicant`.
  const draftProfile: DraftProfile = {
    personal,
    contact: snapshot.data.contact,
    address: snapshot.data.address,
    education: snapshot.data.education,
    languages: snapshot.data.languages,
  };
  return buildDraftView({
    facts,
    rules,
    window: 'closed',
    draft: {
      version: 1,
      fieldValues,
      savedSections: rules.form.sections.map((section) => section.id),
      updatedAt: submittedAt,
      declarations: row.declarations,
    },
    profile: editedProfileValues(
      profileFormValues(
        {
          dateOfBirth: personal.dateOfBirth,
          gender: personal.gender,
          category: personal.category,
          permanentStateCode: stateCode,
          // R1-87: the codes of the snapshot, as snapshotFactsOf of the API.
          permanentDistrictCode: permanent?.district?.code ?? null,
          permanentSubdivisionCode: permanent?.subdivision?.code ?? null,
        },
        rules,
      ),
      fieldValues,
      facts.editWindow?.fields ?? [],
    ),
    birthDate: personal.dateOfBirth,
    files: [],
    applicant,
    draftProfile,
    applicantName: personal.name,
    submitted: {
      applicationNo: row.applicationNo,
      submittedAt,
      place: row.place ?? '',
      // The template shows no payment state (R1-69 added it to the view); `not_required` prints no
      // fee line (R1-151).
      paymentState: isPaymentState(row.paymentState) ? row.paymentState : 'pending',
    },
  });
}

/**
 * The key, the size and the checksum of the print copy that the PDF uses (design §12.1, §12.3;
 * lead decision on DC5): 'waiting' while the print job has not run, 'missing' when the print job
 * failed or skipped the file. Only print copies: Chromium so decodes only images that the print
 * job re-encoded, never the bytes that the candidate uploaded (gate finding F3).
 */
export function imageSource(
  row: ApplicationImageRow,
): { key: string; sizeBytes: number; sha256: string } | 'waiting' | 'missing' {
  if (row.printState === 'made') {
    if (row.printKey === null || row.printSizeBytes === null || row.printSha256 === null) {
      return 'waiting';
    }
    return { key: row.printKey, sizeBytes: row.printSizeBytes, sha256: row.printSha256 };
  }
  if (row.printState === 'none') return 'waiting';
  // `failed` and `skipped`: no print copy is ever made.
  return 'missing';
}

function sha256Base64(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

// A store error is `storage_unavailable`.
export async function storeCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof FileStorageError) throw new DocumentJobError('storage_unavailable');
    throw error;
  }
}

// The row of the digest exists (before or after the lock): the transaction and its audit event
// roll back.
class RowExists extends Error {
  constructor() {
    super('row_exists');
    this.name = 'RowExists';
  }
}

/** lastAttempt: the processor gives job.attemptsMade + 1 >= (job.opts.attempts ?? 1). */
export async function runApplicationPdf(
  deps: PdfJobDeps,
  data: DocumentJobData,
  run: { jobId: string; lastAttempt: boolean },
): Promise<PdfJobResult> {
  const fields: LogFields = { jobId: run.jobId };
  try {
    const target = parseDocumentJobData(data);
    fields.driveCode = target.driveCode;
    fields.applicationId = target.applicationId;
    const databases = openAuditDatabases(deps.centralDatabaseUrl);
    try {
      const ref = (await databases.list()).find((item) => item.driveCode === target.driveCode);
      if (ref?.state !== 'ready') throw new DocumentJobError('drive_not_ready');
      return await runOnDrive(deps, databases.central, databases.open(ref), target, run, fields);
    } finally {
      // An error of the close does not hide the error of the job.
      await databases.close().catch(() => undefined);
    }
  } catch (raw) {
    const error = documentJobErrorOf(raw);
    // The name of the error, never its message (errorFields of @prb/audit).
    const code = error.code;
    const line = { ...fields, errorCode: code, errorName: errorFields(raw).errorName };
    if (run.lastAttempt || isPermanentDocumentError(error)) {
      deps.logger.error({ ...line, event: 'application_pdf_failed' }, 'application pdf failed');
    } else if (code !== 'print_copy_not_ready') {
      // The waiting line of print_copy_not_ready is written at the check.
      deps.logger.warn({ ...line, event: 'application_pdf_retry' }, 'application pdf retry');
    }
    throw error;
  }
}

async function runOnDrive(
  deps: PdfJobDeps,
  central: Kysely<unknown>,
  db: Kysely<unknown>,
  target: DocumentJobData,
  run: { jobId: string },
  fields: LogFields,
): Promise<PdfJobResult> {
  const row = await readDocumentApplication(db, target.applicationId);
  if (row === undefined) {
    deps.logger.info(
      { ...fields, event: 'application_pdf_skipped', reason: 'not_found' },
      'application pdf skipped',
    );
    return { status: 'not_found' };
  }
  if (
    row.submittedAt === null ||
    row.candidateId === null ||
    row.configVersion === null ||
    row.place === null
  ) {
    deps.logger.info(
      { ...fields, event: 'application_pdf_skipped', reason: 'not_submitted' },
      'application pdf skipped',
    );
    return { status: 'not_submitted' };
  }
  const version = await readConfigVersion(central, target.driveCode, row.configVersion);
  if (!version.ok) throw new DocumentJobError('config_unreadable');
  const view = viewOf(row, version);

  const language = languageOf(row.declaration);
  fields.language = language;
  const template = findTemplate(
    'application_pdf',
    version.facts.templates?.applicationPdf ?? DEFAULT_APPLICATION_PDF_TEMPLATE,
    deps.library ?? LIBRARY,
    templateOptionsOf(version),
  );
  if (template === undefined) throw new DocumentJobError('template_not_found');
  fields.templateCode = template.code;
  fields.templateVersion = template.version;

  const rows = await readApplicationImages(db, row.candidateId);
  const photoRow = rows.find((item) => item.slot === 'photo');
  const signatureRow = rows.find((item) => item.slot === 'signature');
  if (photoRow === undefined || signatureRow === undefined) {
    throw new DocumentJobError('print_copy_missing');
  }
  const photo = imageSource(photoRow);
  const signature = imageSource(signatureRow);
  if (photo === 'missing' || signature === 'missing') {
    throw new DocumentJobError('print_copy_missing');
  }
  if (photo === 'waiting' || signature === 'waiting') {
    deps.logger.info(
      { ...fields, event: 'application_pdf_waiting', errorCode: 'print_copy_not_ready' },
      'application pdf waiting',
    );
    throw new DocumentJobError('print_copy_not_ready');
  }

  // R1-22 Q13 (b): the PDF of an edit prints the time of that edit (never logged).
  let editedAt: Date | undefined;
  if (row.editCount > 0) {
    if (row.editedAt === null) throw new DocumentJobError('edit_record_missing');
    editedAt = row.editedAt;
  }
  const uploaded = await readDocumentSlots(db, row.candidateId);
  const model = modelOf(deps, {
    template,
    view,
    language,
    facts: version.facts,
    uploaded,
    editedAt,
  });
  const digest = sourceDigestOf({
    model,
    images: { photo: photo.sha256, signature: signature.sha256 },
    template: { code: template.code, version: template.version },
    language,
    // R1-22 P18: the edit_count that the job read, never the editNo of the job data.
    editNo: row.editCount,
  });
  if ((await findDocument(db, target.applicationId, digest)) !== undefined) {
    deps.logger.info({ ...fields, event: 'application_pdf_exists' }, 'application pdf exists');
    return { status: 'exists' };
  }

  const made = await makeLocked(deps, db, target, run, {
    template,
    language,
    model,
    digest,
    photo,
    signature,
    editNo: row.editCount,
  });
  if (!made) {
    deps.logger.info({ ...fields, event: 'application_pdf_exists' }, 'application pdf exists');
    return { status: 'exists' };
  }
  deps.logger.info({ ...fields, event: 'application_pdf_made' }, 'application pdf made');
  return { status: 'made' };
}

/**
 * The template of a drive version: a version with a `pdf` block gets the template of the lines
 * (R1-88), and a version with details of its documents the one with their table (R1-153).
 */
export function templateOptionsOf(version: {
  facts: DriveFacts;
  rules: Parameters<typeof printsDocuments>[0];
}): { lines: boolean; documents: boolean } {
  return { lines: version.facts.pdf !== undefined, documents: printsDocuments(version.rules) };
}

/**
 * The document model of the template (R1-76 P1): the maker of `template.model`, no code of a drive
 * or of a template. `editedAt` (R1-22 Q13 (b)): the time of the edit for a PDF of an edit, else
 * undefined (the model of the PDF of the submit does not change). The legacy model has the checksum of the key: it goes only into the model and
 * the HTML, never into a log line, an error or an audit value.
 */
export function modelOf(
  deps: Pick<PdfJobDeps, 'checksumKey'>,
  source: {
    template: DocumentTemplate;
    view: DraftView;
    language: 'en' | 'bn';
    facts: DriveFacts;
    /** The slots of the checked files; only a template with the table of the documents uses them. */
    uploaded: readonly string[];
    editedAt?: Date | undefined;
    draft?: boolean;
  },
): ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel {
  const { template, view, language, facts, editedAt, draft = false } = source;
  const uploaded = template.documents === true ? source.uploaded : undefined;
  if (template.model === 'legacy' || template.model === 'legacy_lines') {
    // R1-153: a draft PDF has no checksum, so it needs no key.
    const checksumKey = draft ? '' : deps.checksumKey;
    if (checksumKey === undefined) throw new DocumentJobError('checksum_key_missing');
    const options = { formTitle: facts.formTitle?.en, checksumKey, editedAt, draft };
    if (template.model === 'legacy') return legacyDocumentModelOf(view, options);
    // R1-88: the lines of the drive version. A template of the lines needs a `pdf` block.
    if (facts.pdf === undefined) throw new DocumentJobError('template_invalid');
    return legacyLinesDocumentModelOf(view, { ...options, pdf: facts.pdf, uploaded });
  }
  return documentModelOf(view, language, { editedAt, draft, uploaded });
}

interface PdfSource {
  template: DocumentTemplate;
  language: 'en' | 'bn';
  model:
    ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel;
  digest: string;
  photo: { key: string; sizeBytes: number; sha256: string };
  signature: { key: string; sizeBytes: number; sha256: string };
  /** The edit_count that the job read (R1-22 P18). */
  editNo: number;
}

/**
 * 1 transaction (read committed): the advisory lock of the application, the check of the row of
 * the digest, the render, the put and the audited insert. False when the row of the digest exists.
 */
async function makeLocked(
  deps: PdfJobDeps,
  db: Kysely<unknown>,
  target: DocumentJobData,
  run: { jobId: string },
  source: PdfSource,
): Promise<boolean> {
  const { template, language, model, digest } = source;
  const lockKey = `application_pdf:${target.applicationId}`;
  try {
    await withAudit(
      db,
      {
        actorId: ACTOR,
        actorRole: 'system',
        ip: null,
        device: null,
        requestId: run.jobId,
        action: 'application.pdf_made',
        objectType: 'application_document',
      },
      async (trx) => {
        await sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${lockKey}, 0))`.execute(
          trx,
        );
        if ((await findDocument(trx, target.applicationId, digest)) !== undefined) {
          throw new RowExists();
        }
        // The 2 reads run at the same time (item gate run 3, G5).
        const [photo, signature] = await Promise.all([
          readImage(deps.store, source.photo),
          readImage(deps.store, source.signature),
        ]);
        const images = { photo, signature };
        const html = applicationHtmlOf({ template, language, model, images });
        const bytes = await render(deps.renderer, html);
        const key = documentKeyOf(target.driveCode, target.applicationId, digest);
        await storeCall(() => deps.store.put(key, bytes, 'application/pdf'));
        const id = await insertDocument(trx, {
          applicationId: target.applicationId,
          sourceDigest: digest,
          templateCode: template.code,
          templateVersion: template.version,
          language,
          objectKey: key,
          sizeBytes: bytes.length,
          sha256: sha256Base64(bytes),
          madeAt: (deps.now ?? (() => new Date()))(),
          editNo: source.editNo,
        });
        if (id === undefined) throw new RowExists();
        return { id, sizeBytes: bytes.length };
      },
      {
        isolationLevel: 'read committed',
        objectId: (result) => result.id,
        newValue: (result) => ({
          applicationId: target.applicationId,
          templateCode: template.code,
          templateVersion: template.version,
          language,
          sizeBytes: result.sizeBytes,
        }),
      },
    );
    return true;
  } catch (error) {
    if (error instanceof RowExists) return false;
    throw error;
  }
}

export async function readImage(
  store: FileStore,
  source: { key: string; sizeBytes: number; sha256: string },
): Promise<Uint8Array> {
  const bytes = await storeCall(() =>
    store.read(source.key, Math.min(source.sizeBytes, MAX_IMAGE_BYTES)),
  );
  if (bytes === undefined) throw new DocumentJobError('file_missing');
  if (sha256Base64(bytes) !== source.sha256) throw new DocumentJobError('checksum_mismatch');
  return bytes;
}

export async function render(renderer: PdfRenderer, html: string): Promise<Uint8Array> {
  try {
    return await renderer.render(html);
  } catch (error) {
    // Never the error of the renderer: its message can hold a part of the HTML.
    throw new DocumentJobError(error instanceof PdfRenderError ? error.code : 'render_failed');
  }
}
