// The world of the download tests of the application PDF (R1-17): the submit world of R1-16 (1
// S3 store for each test file). A submitted candidate, a seeded document (the bytes at a new key
// documents/<code>/<26> and the application_document row, as the superuser), the download route
// DL and the holder of the PDF file store of the API.
import { createHash } from 'node:crypto';
import { createFileStore, newUploadId, type FileStore, type FilesConfig } from '@prb/files';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { expect } from 'vitest';
import { PDF_FILE_STORE } from '../src/application/application-pdf.tokens.js';
import type { ApiApp } from './account-world.js';
import { APP, call } from './draft-world.js';
import { filesConfig, rootPut } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { B0, P1, draftD4, submit, type Cand } from './submit-world.js';

export * from './submit-world.js';

// The route of the download of the application PDF of a drive.
export function PDF(code: string): string {
  return `${APP(code)}/pdf`;
}

/** A submitted candidate: the account, its application ID and its application number. */
export interface Submitted extends Cand {
  applicationId: string;
  applicationNo: string;
}

/** A new candidate (P1 values, the name of the account), D4 filled and submitted in code. */
export async function submittedCand(
  w: ProfileWorld,
  c: ApiApp,
  name?: string,
  code = 'wbp_cons_2024',
): Promise<Submitted> {
  const made = await draftD4(w, c, P1, name);
  const res = await submit(c, made.cookie, code, B0(made.version));
  expect(res.status, res.text).toBe(200);
  const applicationNo = (res.body as { applicationNo: string }).applicationNo;
  const id = await w.pg.guardOff(driveDb(code), async (client) => {
    const result = await client.query<{ id: string }>(
      'select id::text as id from public.application where candidate_id = $1',
      [made.id],
    );
    return result.rows[0]?.id;
  });
  if (id === undefined) throw new Error('no application');
  return { ...made, applicationId: id, applicationNo };
}

/** A seeded document: its row ID, its key and the base64 SHA-256 of its bytes. */
export interface SeededDocument {
  id: string;
  key: string;
  sha256: string;
}

/** The bytes of a small PDF with a mark. */
export function pdfBytes(mark: string): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.4\n% ${mark}\n1 0 obj << >> endobj\n%%EOF\n`);
}

/** Puts the bytes at a new key documents/<code>/<26> and inserts the application_document row
 *  (R1-22: with the edit number, default 0). */
export async function seedDocument(
  w: ProfileWorld,
  code: string,
  applicationId: string,
  bytes: Uint8Array,
  options: { editNo?: number; template?: { code: string; version: number } } = {},
): Promise<SeededDocument> {
  const key = `documents/${code}/${newUploadId()}`;
  await rootPut(key, bytes, 'application/pdf');
  const sha256 = createHash('sha256').update(bytes).digest('base64');
  const digest = createHash('sha256').update(key).digest('hex');
  const id = await w.pg.guardOff(driveDb(code), async (client) => {
    const result = await client.query<{ id: string }>(
      "insert into public.application_document (application_id, kind, source_digest, template_code, template_version, language, object_key, size_bytes, sha256, made_at, edit_no) values ($1, 'application_pdf', $2, $7, $8, 'en', $3, $4, $5, now(), $6) returning id::text as id",
      [
        applicationId,
        digest,
        key,
        bytes.length,
        sha256,
        options.editNo ?? 0,
        options.template?.code ?? 'application_pdf_standard',
        options.template?.version ?? 1,
      ],
    );
    return result.rows[0]?.id;
  });
  if (id === undefined) throw new Error('no document row');
  return { id, key, sha256 };
}

/** DL: GET PDF(code) with the cookie and no redirect. */
export function pdf(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  options: { query?: string; method?: 'get' | 'post' | 'put' | 'patch' | 'delete' } = {},
): Promise<request.Response> {
  return call(
    c,
    options.method ?? 'get',
    `${PDF(code)}${options.query ?? ''}`,
    cookie === undefined ? {} : { cookie },
  );
}

interface PdfStoreHolder {
  use(value: { store: FileStore; config: FilesConfig }): void;
  get(): { store: FileStore; config: FilesConfig };
}

/** The holder of PDF_FILE_STORE of the app. */
export function pdfHolder(c: ApiApp): PdfStoreHolder {
  return c.app.get<PdfStoreHolder>(PDF_FILE_STORE, { strict: false });
}

/** Gives the app a PDF file store of the settings of the world, with the changes of `changes`. */
export function usePdfStore(c: ApiApp, changes: Partial<FilesConfig> = {}): void {
  const config = { ...filesConfig(), ...changes };
  pdfHolder(c).use({ store: createFileStore(config), config });
}

/** The key of a signed link (the path after the bucket). */
export function keyOfLink(link: string): string {
  return decodeURIComponent(new URL(link).pathname.split('/').slice(2).join('/'));
}
