// R1-85: the helpers of the upload of a document in the edit window: the 2 routes, a file of the
// certificate, and the state of the file rows.
import { PDF, sha } from '@prb/files/test-support';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { expect } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { EDIT, call } from './edit-world.js';
import { fileRows, linkOf, putFile, type UploadLink } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';

type JsonObject = Record<string, unknown>;

export const CASTE = 'document.caste_cert';
export const SERVICE_CERT = 'document.service_cert';

/** The change of the category from General to OBC: it makes caste_cert necessary. */
export const TO_O = { category: 'O' };

// 2 files in the limits of a document (100 to 300 KB).
export const CERT = PDF(153600);
export const CERT_2 = PDF(163840);

export function EDIT_FILES(code: string): string {
  return `${EDIT(code)}/files`;
}

export interface SendOptions {
  origin?: string | null;
}

/** The body of a link request: the version, the changes, the slot and the facts of the file. */
export function linkBody(
  file: Uint8Array = CERT,
  over: JsonObject = {},
): JsonObject & { sha256: string } {
  return {
    version: 1,
    changes: { ...TO_O },
    slot: CASTE,
    contentType: 'application/pdf',
    sizeBytes: file.length,
    sha256: sha(file),
    ...over,
  };
}

export function editLink(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  options: SendOptions = {},
): Promise<request.Response> {
  return call(c, 'post', EDIT_FILES(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...options,
  });
}

export function editConfirm(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  uploadId: string,
  body: unknown = { version: 1 },
  options: SendOptions = {},
): Promise<request.Response> {
  return call(c, 'post', `${EDIT_FILES(code)}/${uploadId}/confirm`, {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...options,
  });
}

/** The link and the PUT of the file. */
export async function editPut(
  c: ApiApp,
  cookie: string,
  code: string,
  file: Uint8Array = CERT,
  over: JsonObject = {},
): Promise<UploadLink> {
  const L = linkOf(await editLink(c, cookie, code, linkBody(file, over)));
  const put = await putFile(L, file);
  expect(put.status).toBe(200);
  return L;
}

/** The link, the PUT and the confirm. The answer of the confirm. */
export async function editUpload(
  c: ApiApp,
  cookie: string,
  code: string,
  file: Uint8Array = CERT,
  over: JsonObject = {},
): Promise<request.Response> {
  const L = await editPut(c, cookie, code, file, over);
  return editConfirm(c, cookie, code, L.uploadId, { version: over.version ?? 1 });
}

/** The state of each file row of a slot, ordered by id. */
export async function statesOf(
  code: string,
  accountId: string,
  slot: string = CASTE,
): Promise<unknown[]> {
  return (await rowsOfSlot(code, accountId, slot)).map((row) => row.state);
}

export async function rowsOfSlot(
  code: string,
  accountId: string,
  slot: string = CASTE,
): Promise<Row[]> {
  return (await fileRows(code, accountId)).filter((row) => row.slot === slot);
}

/** The issue time of a pending row, as the superuser with no trigger (a link of the draft that is
 *  confirmed only in the edit window). */
export async function setIssuedAt(
  w: ProfileWorld,
  code: string,
  uploadId: string,
  iso: string,
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (c) => {
    const result = await c.query(
      'update public.application_file set issued_at = $2 where upload_id = $1',
      [uploadId, iso],
    );
    if (result.rowCount !== 1) throw new Error('no file row');
  });
}
