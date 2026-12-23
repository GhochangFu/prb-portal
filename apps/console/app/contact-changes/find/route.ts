// POST /contact-changes/find (R1-105, ruling R1): the search form sends its JSON body here, so the
// search text is never in a URL. The form token, the search values, then 1 call to the admin group.
import type { NextRequest } from 'next/server';
import { findContact } from '../../../lib/contact-api.server';
import { answerOf, badRequest, readContactPost } from '../../../lib/contact-route.server';
import { findOutcome, validateFind } from '../../../lib/contact-view';
import { contactFindTokenOk } from '../../../lib/form-token.server';
import { textOf } from '../../../lib/json-body';

export async function POST(request: NextRequest): Promise<Response> {
  const post = await readContactPost(request, contactFindTokenOk);
  if (post instanceof Response) return post;
  const checked = validateFind({
    kind: textOf(post.body, 'kind'),
    value: textOf(post.body, 'value'),
    dateOfBirth: textOf(post.body, 'dateOfBirth'),
  });
  if (!checked.ok) return badRequest();
  const answer = await findContact(post.token, post.forward, checked.body);
  return answerOf(post, answer, findOutcome(answer));
}
