// POST /contact-changes/candidates/:candidateId/lock/act (R1-116): a super admin locks or unlocks the
// account. The path, the session cookie and the form token of the action, then the reason and the
// confirmation, then 1 call to the admin group.
import type { NextRequest } from 'next/server';
import {
  answerOf,
  badRequest,
  notFoundAnswer,
  outcomeJson,
  readContactPost,
} from '../../../../../../lib/contact-route.server';
import { CANDIDATE_ID } from '../../../../../../lib/contact-view';
import { lockTokenOk } from '../../../../../../lib/form-token.server';
import { textOf } from '../../../../../../lib/json-body';
import { changeLock } from '../../../../../../lib/lock-api.server';
import {
  LOCK_ACTIONS,
  lockOutcome,
  readLockAction,
  validateLock,
} from '../../../../../../lib/lock-view';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> },
): Promise<Response> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    LOCK_ACTIONS.some((action) => lockTokenOk(session, candidateId, action, given)),
  );
  if (post instanceof Response) return post;
  const action = readLockAction(textOf(post.body, 'action'));
  if (action === null) return badRequest();
  // The token of the lock form cannot send an unlock.
  if (!lockTokenOk(post.token, candidateId, action, post.body.token)) {
    return outcomeJson(403, { kind: 'no-access' });
  }
  const checked = validateLock(action, {
    reason: textOf(post.body, 'reason'),
    confirmed: textOf(post.body, 'confirm') === 'yes',
  });
  if (!checked.ok) return badRequest();
  const answer = await changeLock(post.token, post.forward, candidateId, action, checked.body);
  return answerOf(post, answer, lockOutcome(action, answer));
}
