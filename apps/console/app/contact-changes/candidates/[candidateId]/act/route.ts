// POST /contact-changes/candidates/:candidateId/act (R1-105): the form opens a contact change
// request. The path, the session cookie and the form token of the candidate, then the values, then
// 1 call to the admin group. After 409 request_open there is 1 more read of the candidate, so that
// the page can show the open request before the person confirms the replace (`replaces`).
import type { NextRequest } from 'next/server';
import { createContactRequest, getContactCandidate } from '../../../../../lib/contact-api.server';
import {
  answerOf,
  badRequest,
  notFoundAnswer,
  readContactPost,
} from '../../../../../lib/contact-route.server';
import {
  CANDIDATE_ID,
  CONTACT_REQUEST_ID,
  createOutcome,
  openRequestOf,
  validateContact,
} from '../../../../../lib/contact-view';
import { contactTokenOk } from '../../../../../lib/form-token.server';
import { textOf } from '../../../../../lib/json-body';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> },
): Promise<Response> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    contactTokenOk(session, candidateId, given),
  );
  if (post instanceof Response) return post;
  const { token, forward, body } = post;
  const checked = validateContact({
    lost: textOf(body, 'lost'),
    newMobile: textOf(body, 'newMobile'),
    newEmail: textOf(body, 'newEmail'),
    proofKind: textOf(body, 'proofKind'),
    proofReference: textOf(body, 'proofReference'),
    reason: textOf(body, 'reason'),
  });
  if (!checked.ok) return badRequest();
  const replaces = textOf(body, 'replaces');
  if (replaces !== '' && !CONTACT_REQUEST_ID.test(replaces)) return badRequest();

  const answer = await createContactRequest(token, forward, candidateId, {
    ...checked.body,
    ...(replaces === '' ? {} : { replaces }),
  });
  const outcome = createOutcome(answer);
  if (outcome.kind !== 'open') return answerOf(post, answer, outcome);
  const loaded = await getContactCandidate(token, forward, candidateId);
  const open = loaded.status === 'ok' ? openRequestOf(loaded.value.requests) : null;
  return answerOf(post, answer, { kind: 'open', open });
}
