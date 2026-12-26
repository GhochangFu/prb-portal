// The calls of the console server for the official PDF of an advertisement (R1-131), and the token of
// its forms. A reason goes only in a JSON body. A code or an ID that fails its check makes no call.
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cache } from 'react';
import {
  DRIVE_CODE,
  get,
  linkUrlOf,
  load,
  post,
  type Loaded,
  type PostAnswer,
} from './admin-api.server';
import { consoleFilesOrigin } from './console-env';
import { pageCall, type PageRead } from './drive-page.server';
import { log } from './log';
import {
  UPLOAD_ID,
  officialPdfPath,
  type OfficialPdfView,
  type PdfAction,
} from './official-pdf-view';
import type { Forward } from './request-info';

function apiPath(code: string): string {
  return `/admin/v1/drives/${code}/official-pdf`;
}

/** The PDFs of the drive, 1 time for each page request. The page checks the code first. */
export const readOfficialPdf = cache(async (code: string): Promise<PageRead<OfficialPdfView>> => {
  const call = await pageCall(officialPdfPath(code));
  return { call, loaded: await load(apiPath(code), call.token, call.forward) };
});

/** POST .../:uploadId/approve or /remove. */
export function changeOfficialPdf(
  token: string,
  forward: Forward & { origin: string | null },
  target: { code: string; uploadId: string },
  action: PdfAction,
  body: Record<string, string>,
): Promise<PostAnswer> {
  const { code, uploadId } = target;
  if (!DRIVE_CODE.test(code) || !UPLOAD_ID.test(uploadId)) {
    return Promise.resolve({ status: 404, body: null });
  }
  return post(`${apiPath(code)}/${uploadId}/${action}`, token, forward, body);
}

/** GET .../:uploadId/link: the signed link, only when it is on the origin of the store. */
export async function getOfficialPdfLink(
  token: string,
  forward: Forward,
  target: { code: string; uploadId: string },
): Promise<Loaded<string>> {
  const { code, uploadId } = target;
  if (!DRIVE_CODE.test(code) || !UPLOAD_ID.test(uploadId)) return { status: 'not_found' };
  const res = await get(`${apiPath(code)}/${uploadId}/link`, '', token, forward);
  if (res?.status === 401) return { status: 'unauthorized' };
  if (res?.status === 403) return { status: 'forbidden' };
  if (res?.status === 404) return { status: 'not_found' };
  if (res?.status !== 200) return { status: 'unavailable' };
  try {
    const url = linkUrlOf(await res.json(), consoleFilesOrigin());
    if (url !== null) return { status: 'ok', value: url };
  } catch (error) {
    // A bad FILES_S3_PUBLIC_ENDPOINT, or a body that is not JSON. No line has the link.
    log({
      event: 'official_pdf_link_failed',
      requestId: forward.requestId,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
  }
  return { status: 'unavailable' };
}

/**
 * The form token: base64url(HMAC-SHA256(key = session token,
 * 'official-pdf-act:<code>:<upload id>:<action>')), as the tokens of form-token.server.ts.
 */
export function pdfTokenOf(
  sessionToken: string,
  code: string,
  uploadId: string,
  action: PdfAction,
): string {
  return createHmac('sha256', sessionToken)
    .update(`official-pdf-act:${code}:${uploadId}:${action}`)
    .digest('base64url');
}

/** true only for the token of the session, the drive, the upload and the action. */
export function pdfTokenOk(
  sessionToken: string,
  code: string,
  uploadId: string,
  action: PdfAction,
  given: unknown,
): boolean {
  if (typeof given !== 'string') return false;
  const want = Buffer.from(pdfTokenOf(sessionToken, code, uploadId, action), 'utf8');
  const actual = Buffer.from(given, 'utf8');
  return actual.length === want.length && timingSafeEqual(actual, want);
}
