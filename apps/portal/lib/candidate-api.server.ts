// The calls of the server pages to the candidate group C (planner decision P16). This file and
// lib/candidate-api.client.ts are the only files of the portal that call C. Each call sends only
// the session cookie of the browser, and nothing is kept in a cache (design §7: shared computers).
// The public reads of R1-97 and R1-103 (fetchPublicDrives, fetchPublicAdvertisements) are different:
// they send no cookie, and lib/public-drives.server.ts keeps a copy of each answer, which has only
// public facts.
import 'server-only';
import { parseDraftView, type DraftView } from '@prb/application/form';
import {
  parseDriveListResponse,
  parsePublicAdvertisementsResponse,
  parsePublicDrivesResponse,
  type DriveListResponse,
  type ProfileSection,
  type PublicAdvertisementsResponse,
  type PublicDrivesResponse,
} from '@prb/eligibility';
import type { ProfileView } from '@prb/profile';
import {
  parseApplicationsResponse,
  type ApplicationsResponse,
} from '@prb/summary/applications-response';
import { cache } from 'react';
import { parseContactRequest, type ContactRequestState } from './contact-request-view';
import { parseEditView, type EditView } from './edit-view';
import { candidateApiUrl, storageOrigin } from './portal-env';
import { missingSectionsOf } from './profile-sections';

export type Loaded<T> = { status: 'ok'; value: T } | { status: 'unauthorized' };

/** The session cookie of R1-06. The page reads it, and each call to C sends it. */
export const SESSION_COOKIE = '__Host-prb_session';

/**
 * Each call to C stops after this time; the portal then shows its error page. A page with parts (the
 * dashboard, R1-97) gives its own shorter time to the reads that it uses.
 */
export const CANDIDATE_API_TIMEOUT_MS = 10_000;

// GET of a path of C with the session cookie.
function get(
  path: string,
  sessionToken: string,
  timeoutMs = CANDIDATE_API_TIMEOUT_MS,
): Promise<Response> {
  return fetch(`${candidateApiUrl()}${path}`, {
    headers: { cookie: `${SESSION_COOKIE}=${sessionToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
}

// GET of a path of C with the session. No token, or 401: unauthorized. Each other status that is
// not 200, and a timeout, throws: the portal shows its error page.
async function load(
  path: string,
  sessionToken: string | undefined,
  timeoutMs?: number,
): Promise<Loaded<unknown>> {
  if (sessionToken === undefined || sessionToken === '') return { status: 'unauthorized' };
  const res = await get(path, sessionToken, timeoutMs);
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
  return { status: 'ok', value: (await res.json()) as unknown };
}

/** GET /candidate/v1/profile. */
export async function loadProfile(
  sessionToken: string | undefined,
  timeoutMs?: number,
): Promise<Loaded<ProfileView>> {
  const loaded = await load('/candidate/v1/profile', sessionToken, timeoutMs);
  return loaded.status === 'ok' ? { status: 'ok', value: loaded.value as ProfileView } : loaded;
}

/**
 * GET /candidate/v1/account (R1-06), the body as sent. 1 call for each request (cache of React):
 * the shell header (lib/account-api.server.ts) and the page share it.
 */
export const loadAccountBody: (sessionToken: string | undefined) => Promise<Loaded<unknown>> =
  cache((sessionToken: string | undefined) => load('/candidate/v1/account', sessionToken));

/** GET /candidate/v1/account (R1-06): only the registration number. */
export async function loadAccount(
  sessionToken: string | undefined,
): Promise<Loaded<{ registrationNumber: string }>> {
  const loaded = await loadAccountBody(sessionToken);
  if (loaded.status !== 'ok') return loaded;
  const { registrationNumber } = loaded.value as { registrationNumber: string };
  return { status: 'ok', value: { registrationNumber } };
}

/** GET /candidate/v1/account/contact-request (R1-105): the open contact change request, if any. */
export async function loadContactRequest(
  sessionToken: string | undefined,
  timeoutMs?: number,
): Promise<Loaded<ContactRequestState>> {
  const loaded = await load('/candidate/v1/account/contact-request', sessionToken, timeoutMs);
  if (loaded.status !== 'ok') return loaded;
  // An answer of another shape is not cast: the page shows a notice in place of the banner.
  const value = parseContactRequest(loaded.value);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}

/** GET /candidate/v1/drives (R1-13): the drives with the eligibility of the profile. */
export async function loadDrives(
  sessionToken: string | undefined,
  timeoutMs?: number,
): Promise<Loaded<DriveListResponse>> {
  const loaded = await load('/candidate/v1/drives', sessionToken, timeoutMs);
  if (loaded.status !== 'ok') return loaded;
  // An answer of another shape is not cast: the portal shows its error page.
  const value = parseDriveListResponse(loaded.value);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}

/** The public read stops after this time: the home page must not wait for a slow API (R1-97). */
export const PUBLIC_DRIVES_TIMEOUT_MS = 2000;

/**
 * GET of a public path of C with no cookie and no value of a visitor. A status that is not 200, a
 * time-out (the body included) and an answer of another shape throw.
 */
async function fetchPublic<T>(path: string, parse: (value: unknown) => T | null): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('candidate_api_timeout'));
  }, PUBLIC_DRIVES_TIMEOUT_MS);
  try {
    const res = await fetch(`${candidateApiUrl()}${path}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
    const value = parse(await jsonOf(res));
    if (value === null) throw new Error('candidate_api_bad_answer');
    return value;
  } finally {
    clearTimeout(timer);
  }
}

/** GET /candidate/v1/public/drives (R1-97). */
export function fetchPublicDrives(): Promise<PublicDrivesResponse> {
  return fetchPublic('/candidate/v1/public/drives', parsePublicDrivesResponse);
}

/** GET /candidate/v1/public/advertisements (R1-103). */
export function fetchPublicAdvertisements(): Promise<PublicAdvertisementsResponse> {
  return fetchPublic('/candidate/v1/public/advertisements', parsePublicAdvertisementsResponse);
}

export interface OfficialPdfLink {
  url: string;
  /** The end of the link, in milliseconds of the wall clock. */
  expiresAt: number;
}

// The signed link: an address of the file store with no name and no password. A visitor goes to no
// other place.
function pdfLinkOf(value: unknown): OfficialPdfLink | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('url' in value) || !('expiresAt' in value)) return null;
  const { url } = value;
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const expiresAt = typeof value.expiresAt === 'string' ? Date.parse(value.expiresAt) : Number.NaN;
  if (Number.isNaN(expiresAt)) return null;
  const { origin, username, password, href } = new URL(url);
  if (origin !== storageOrigin()) return null;
  return username === '' && password === '' ? { url: href, expiresAt } : null;
}

/** GET /candidate/v1/public/advertisements/<code>/official-pdf (R1-131): a link with a short life. */
export function fetchOfficialPdfLink(driveCode: string): Promise<OfficialPdfLink> {
  const code = encodeURIComponent(driveCode);
  return fetchPublic(`/candidate/v1/public/advertisements/${code}/official-pdf`, pdfLinkOf);
}

// The JSON body, or null for a text that is not JSON. A time-out still throws.
async function jsonOf(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** GET /candidate/v1/applications (R1-23): the applications of the candidate summary. */
export async function loadApplications(
  sessionToken: string | undefined,
  timeoutMs?: number,
): Promise<Loaded<ApplicationsResponse>> {
  const loaded = await load('/candidate/v1/applications', sessionToken, timeoutMs);
  if (loaded.status !== 'ok') return loaded;
  // An answer of another shape is not cast: the portal shows its error page.
  const value = parseApplicationsResponse(loaded.value);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}

export type LoadedDraft =
  | { status: 'ok'; value: DraftView }
  | { status: 'unauthorized' }
  | { status: 'drive_not_found' }
  | { status: 'draft_not_found' }
  // 409: a value of the profile that the draft needs is missing (item gate).
  | { status: 'profile_incomplete'; missingSections: ProfileSection[] }
  // 503 drive_unavailable: the database of the drive does not answer (R1-14 review nit 1).
  | { status: 'unavailable' };

// The JSON error body, or undefined.
async function errorBodyOf(res: Response): Promise<Record<string, unknown> | undefined> {
  try {
    const body = (await res.json()) as unknown;
    return typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * GET /candidate/v1/drives/<code>/application (R1-14). 404 gives the status of its `error` code;
 * 409 profile_incomplete gives its status with the missing sections; 503 drive_unavailable gives
 * `unavailable`. Each other status, a
 * timeout, and an answer that parseDraftView refuses, throws.
 */
export async function loadDraft(
  sessionToken: string | undefined,
  driveCode: string,
  timeoutMs?: number,
): Promise<LoadedDraft> {
  if (sessionToken === undefined || sessionToken === '') return { status: 'unauthorized' };
  const res = await get(
    `/candidate/v1/drives/${encodeURIComponent(driveCode)}/application`,
    sessionToken,
    timeoutMs,
  );
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status === 404 || res.status === 409 || res.status === 503) {
    const body = await errorBodyOf(res);
    const code = body?.error;
    if (res.status === 503 && code === 'drive_unavailable') return { status: 'unavailable' };
    if (res.status === 404 && (code === 'drive_not_found' || code === 'draft_not_found')) {
      return { status: code };
    }
    if (res.status === 409 && body !== undefined && code === 'profile_incomplete') {
      return { status: 'profile_incomplete', missingSections: missingSectionsOf(body) };
    }
  }
  if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
  // An answer of another shape is not cast: the portal shows its error page.
  const value = parseDraftView((await res.json()) as unknown);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}

export type LoadedEdit =
  | { status: 'ok'; value: EditView }
  | { status: 'unauthorized' }
  | { status: 'drive_not_found' }
  // 404 application_not_found, 409 application_not_submitted: the page shows the application.
  | { status: 'not_editable' }
  | { status: 'unavailable' };

/**
 * GET /candidate/v1/drives/<code>/application/edit (R1-22): the EditView. 404 drive_not_found
 * gives its status; 404 application_not_found and 409 application_not_submitted give
 * `not_editable`; 503 drive_unavailable gives `unavailable`. Each other status, a timeout, and an
 * answer that parseEditView refuses, throws.
 */
export async function loadApplicationEdit(
  sessionToken: string | undefined,
  driveCode: string,
  timeoutMs?: number,
): Promise<LoadedEdit> {
  if (sessionToken === undefined || sessionToken === '') return { status: 'unauthorized' };
  const res = await get(
    `/candidate/v1/drives/${encodeURIComponent(driveCode)}/application/edit`,
    sessionToken,
    timeoutMs,
  );
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status === 404 || res.status === 409 || res.status === 503) {
    const code = (await errorBodyOf(res))?.error;
    if (res.status === 503 && code === 'drive_unavailable') return { status: 'unavailable' };
    if (res.status === 404 && code === 'drive_not_found') return { status: 'drive_not_found' };
    if (
      (res.status === 404 && code === 'application_not_found') ||
      (res.status === 409 && code === 'application_not_submitted')
    ) {
      return { status: 'not_editable' };
    }
  }
  if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
  // An answer of another shape is not cast: the portal shows its error page.
  const value = parseEditView((await res.json()) as unknown);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}
