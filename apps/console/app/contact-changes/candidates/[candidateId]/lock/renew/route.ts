// POST /contact-changes/candidates/:candidateId/lock/renew (R1-116): the code step of the 2 forms.
import type { NextRequest } from 'next/server';
import {
  notFoundAnswer,
  readContactPost,
  renewAnswer,
} from '../../../../../../lib/contact-route.server';
import { CANDIDATE_ID } from '../../../../../../lib/contact-view';
import { lockTokenOk } from '../../../../../../lib/form-token.server';
import { LOCK_ACTIONS } from '../../../../../../lib/lock-view';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> },
): Promise<Response> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    LOCK_ACTIONS.some((action) => lockTokenOk(session, candidateId, action, given)),
  );
  return post instanceof Response ? post : renewAnswer(post);
}
