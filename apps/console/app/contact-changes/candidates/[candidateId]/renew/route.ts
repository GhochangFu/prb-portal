// POST /contact-changes/candidates/:candidateId/renew (R1-105): the code step of the form. The code
// of the authenticator app goes to the admin group; the entries of the form stay in the page.
import type { NextRequest } from 'next/server';
import {
  notFoundAnswer,
  readContactPost,
  renewAnswer,
} from '../../../../../lib/contact-route.server';
import { CANDIDATE_ID } from '../../../../../lib/contact-view';
import { contactTokenOk } from '../../../../../lib/form-token.server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> },
): Promise<Response> {
  const { candidateId } = await params;
  if (!CANDIDATE_ID.test(candidateId)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    contactTokenOk(session, candidateId, given),
  );
  return post instanceof Response ? post : renewAnswer(post);
}
