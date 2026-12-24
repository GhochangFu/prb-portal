// The calls of the console server to the admin group for the staff lock of a candidate account
// (R1-116). The reason goes only in a JSON body: never in a URL or a log line. An ID that fails its
// check makes no call.
import 'server-only';
import { load, post, type Loaded, type PostAnswer } from './admin-api.server';
import type { PostForward } from './contact-api.server';
import { CANDIDATE_ID } from './contact-view';
import type { LockAction, LockStateView } from './lock-view';
import type { Forward } from './request-info';

const LOCKS = '/admin/v1/candidate-locks';

/** GET /admin/v1/candidate-locks/:id. */
export function getLockState(
  token: string,
  forward: Forward,
  candidateId: string,
): Promise<Loaded<LockStateView>> {
  if (!CANDIDATE_ID.test(candidateId)) return Promise.resolve({ status: 'not_found' });
  return load(`${LOCKS}/${candidateId.toLowerCase()}`, token, forward);
}

/** POST /admin/v1/candidate-locks/:id/lock or /unlock with the body of validateLock(). */
export function changeLock(
  token: string,
  forward: PostForward,
  candidateId: string,
  action: LockAction,
  body: Record<string, string>,
): Promise<PostAnswer> {
  if (!CANDIDATE_ID.test(candidateId)) return Promise.resolve({ status: 404, body: null });
  return post(`${LOCKS}/${candidateId.toLowerCase()}/${action}`, token, forward, body);
}
