// The applications of the session for the pages of the advertisements (R1-143).
import 'server-only';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { loadApplications } from './candidate-api.server';
import { logFailure } from './failure-log.server';

/** The request stops after this time: an advertisement must not wait for a slow API. */
const TIMEOUT_MS = 4000;

/**
 * The applications of the session. A failed request gives no application and 1 log line: the pages
 * then show "Start application", and the apply page opens the application that exists.
 */
export async function loadOwnApplications(
  token: string | undefined,
): Promise<readonly ApplicationListItem[] | 'unauthorized'> {
  try {
    const loaded = await loadApplications(token, TIMEOUT_MS);
    return loaded.status === 'ok' ? loaded.value.applications : 'unauthorized';
  } catch (error) {
    logFailure('own_applications_failed', error);
    return [];
  }
}
