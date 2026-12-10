// The calls of the server pages to the candidate group C (planner decision P16). This file and
// lib/candidate-api.client.ts are the only files of the portal that call C. Each call sends only
// the session cookie of the browser, and nothing is kept in a cache (design §7: shared computers).
import 'server-only';
import { parseDriveListResponse, type DriveListResponse } from '@prb/eligibility';
import type { ProfileView } from '@prb/profile';
import { cache } from 'react';
import { candidateApiUrl } from './portal-env';

export type Loaded<T> = { status: 'ok'; value: T } | { status: 'unauthorized' };

/** The session cookie of R1-06. The page reads it, and each call to C sends it. */
export const SESSION_COOKIE = '__Host-prb_session';

/** Each call to C stops after this time; the portal then shows its error page. */
export const CANDIDATE_API_TIMEOUT_MS = 10_000;

// GET of a path of C with the session. No token, or 401: unauthorized. Each other status that is
// not 200, and a timeout, throws: the portal shows its error page.
async function load(path: string, sessionToken: string | undefined): Promise<Loaded<unknown>> {
  if (sessionToken === undefined || sessionToken === '') return { status: 'unauthorized' };
  const res = await fetch(`${candidateApiUrl()}${path}`, {
    headers: { cookie: `${SESSION_COOKIE}=${sessionToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(CANDIDATE_API_TIMEOUT_MS),
  });
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
  return { status: 'ok', value: (await res.json()) as unknown };
}

/** GET /candidate/v1/profile. */
export async function loadProfile(sessionToken: string | undefined): Promise<Loaded<ProfileView>> {
  const loaded = await load('/candidate/v1/profile', sessionToken);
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

/** GET /candidate/v1/drives (R1-13): the drives with the eligibility of the profile. */
export async function loadDrives(
  sessionToken: string | undefined,
): Promise<Loaded<DriveListResponse>> {
  const loaded = await load('/candidate/v1/drives', sessionToken);
  if (loaded.status !== 'ok') return loaded;
  // An answer of another shape is not cast: the portal shows its error page.
  const value = parseDriveListResponse(loaded.value);
  if (value === null) throw new Error('candidate_api_bad_answer');
  return { status: 'ok', value };
}
