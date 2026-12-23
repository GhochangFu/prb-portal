// POST /contact-changes/requests/:id/renew (R1-105): the code step of the cancel form.
import type { NextRequest } from 'next/server';
import {
  notFoundAnswer,
  readContactPost,
  renewAnswer,
} from '../../../../../lib/contact-route.server';
import { CONTACT_REQUEST_ID } from '../../../../../lib/contact-view';
import { contactReviewTokenOk } from '../../../../../lib/form-token.server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!CONTACT_REQUEST_ID.test(id)) return notFoundAnswer();
  const post = await readContactPost(request, (session, given) =>
    contactReviewTokenOk(session, id, given),
  );
  return post instanceof Response ? post : renewAnswer(post);
}
