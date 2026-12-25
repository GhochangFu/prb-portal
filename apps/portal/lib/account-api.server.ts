// The server calls of the account screens to the candidate group C (planner decision P2): the
// account of the session for the account pages, and the user of the shell header. This file and
// lib/candidate-api.server.ts are the only server files of the portal that call C. The GET is the
// one of lib/candidate-api.server.ts (1 call for each request, shared with the page); it sends
// only the session cookie of the browser, and nothing is kept in a cache (design §7).
import 'server-only';
import type { PortalUser } from '@prb/ui';
import { cache } from 'react';
import { type Loaded, loadAccountBody } from './candidate-api.server';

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

/**
 * GET /candidate/v1/account with the session cookie. No token, or 401: unauthorized. Each other
 * status that is not 200, a body of another form and a time-out throw: the portal shows its error
 * page. 1 call for each request (cache of React, shared with loadAccount of the profile page).
 */
export async function loadAccountView(
  sessionToken: string | undefined,
): Promise<Loaded<AccountView>> {
  const loaded = await loadAccountBody(sessionToken);
  if (loaded.status !== 'ok') return loaded;
  const value = viewOf(loaded.value);
  if (value === undefined) throw new Error('candidate_api_body');
  return { status: 'ok', value };
}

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

/** The home page waits this time for the user of its header (R1-97 D-9). */
const HOME_USER_TIMEOUT_MS = 2000;

/**
 * The user of the home page and of an advertisement page (R1-103): loadSessionUser, or undefined after 2 s (the page then has the view of
 * a visitor). 1 call for each request (cache of React): the header and the page share it.
 */
export const homeSessionUser: (
  sessionToken: string | undefined,
) => Promise<PortalUser | undefined> = cache(async (sessionToken: string | undefined) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
    }, HOME_USER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([loadSessionUser(sessionToken), late]);
  } finally {
    clearTimeout(timer);
  }
});
