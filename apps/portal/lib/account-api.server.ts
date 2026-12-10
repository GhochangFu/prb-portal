// The server calls of the account screens to the candidate group C (planner decision P2): the
// account of the session for the account pages, and the user of the shell header. This file and
// lib/candidate-api.server.ts are the only server files of the portal that call C. Each call
// sends only the session cookie of the browser, and nothing is kept in a cache (design §7).
import 'server-only';
import { cache } from 'react';
import type { PortalUser } from '@prb/ui';
import { CANDIDATE_API_TIMEOUT_MS, type Loaded, SESSION_COOKIE } from './candidate-api.server';
import { candidateApiUrl } from './portal-env';

export interface AccountView {
  registrationNumber: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

const FIELDS = ['registrationNumber', 'name', 'dateOfBirth', 'mobile', 'email'] as const;

// The 5 fields of the body, or undefined for a body of another form.
function viewOf(body: unknown): AccountView | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const fields = body as Record<string, unknown>;
  if (!FIELDS.every((field) => typeof fields[field] === 'string')) return undefined;
  const { registrationNumber, name, dateOfBirth, mobile, email } = fields as unknown as AccountView;
  return { registrationNumber, name, dateOfBirth, mobile, email };
}

// GET /candidate/v1/account. No token, or 401: unauthorized. Each other status that is not 200,
// a body of another form and a time-out throw: the portal shows its error page.
async function load(sessionToken: string | undefined): Promise<Loaded<AccountView>> {
  if (sessionToken === undefined || sessionToken === '') return { status: 'unauthorized' };
  const res = await fetch(`${candidateApiUrl()}/candidate/v1/account`, {
    headers: { cookie: `${SESSION_COOKIE}=${sessionToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(CANDIDATE_API_TIMEOUT_MS),
  });
  if (res.status === 401) return { status: 'unauthorized' };
  if (res.status !== 200) throw new Error(`candidate_api_${String(res.status)}`);
  const value = viewOf(await res.json());
  if (value === undefined) throw new Error('candidate_api_body');
  return { status: 'ok', value };
}

/** GET /candidate/v1/account with the session cookie. 1 call for each request (cache of React). */
export const loadAccountView: (sessionToken: string | undefined) => Promise<Loaded<AccountView>> =
  cache(load);

/** The user of the shell header, or undefined (no cookie, 401, an error or a time-out). Never throws. */
export async function loadSessionUser(
  sessionToken: string | undefined,
): Promise<PortalUser | undefined> {
  try {
    const loaded = await loadAccountView(sessionToken);
    if (loaded.status !== 'ok') return undefined;
    return { name: loaded.value.name, registrationNo: loaded.value.registrationNumber };
  } catch {
    return undefined;
  }
}
