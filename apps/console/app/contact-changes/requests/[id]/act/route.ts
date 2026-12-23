// POST /contact-changes/requests/:id/act (R1-105): a super admin cancels a request. The path, the
// session cookie and the form token of the request, then the reason and the confirmation, then 1
// call to the admin group.
import type { NextRequest } from 'next/server';
import { cancelContactRequest } from '../../../../../lib/contact-api.server';
import {
  answerOf,
  badRequest,
  notFoundAnswer,
  readContactPost,
} from '../../../../../lib/contact-route.server';
import { cancelOutcome, CONTACT_REQUEST_ID, validateCancel } from '../../../../../lib/contact-view';
import { contactReviewTokenOk } from '../../../../../lib/form-token.server';
import { textOf } from '../../../../../lib/json-body';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!CONTACT_REQUEST_ID.test(id)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    contactReviewTokenOk(session, id, given),
  );
  if (post instanceof Response) return post;
  const checked = validateCancel({
    reason: textOf(post.body, 'reason'),
    confirmed: textOf(post.body, 'confirm') === 'yes',
  });
  if (!checked.ok) return badRequest();
  const answer = await cancelContactRequest(post.token, post.forward, id, checked.body);
  return answerOf(post, answer, cancelOutcome(answer));
}
