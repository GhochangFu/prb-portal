// The applications of the session for the pages of the advertisements (R1-143) and for the messages
// about a changed profile (R1-147).
import 'server-only';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import type { Lang } from '@prb/ui';
import {
  profileApplicationsOf,
  type ProfileApplications,
} from '../components/profile/applications';
import { loadApplications } from './candidate-api.server';
import { logFailure } from './failure-log.server';

/** The request stops after this time: an advertisement or the profile must not wait for a slow
 *  API. */
const TIMEOUT_MS = 4000;

/** The applications, or null and 1 log line when the request fails. */
async function read(
  token: string | undefined,
): Promise<readonly ApplicationListItem[] | 'unauthorized' | null> {
  try {
    const loaded = await loadApplications(token, TIMEOUT_MS);
    return loaded.status === 'ok' ? loaded.value.applications : 'unauthorized';
  } catch (error) {
    logFailure('own_applications_failed', error);
    return null;
  }
}

/**
 * The applications of the session. A failed request gives no application and 1 log line: the pages
 * then show "Start application", and the apply page opens the application that exists.
 */
export async function loadOwnApplications(
  token: string | undefined,
): Promise<readonly ApplicationListItem[] | 'unauthorized'> {
  return (await read(token)) ?? [];
}

/**
 * R1-147: the applications for the messages about a changed profile, as plain data. null: the list
 * did not load (or the session ended), so a page must not say that there is no application.
 */
export async function loadProfileApplications(
  token: string | undefined,
  lang: Lang,
): Promise<ProfileApplications | null> {
  const items = await read(token);
  return items === null || items === 'unauthorized' ? null : profileApplicationsOf(items, lang);
}
