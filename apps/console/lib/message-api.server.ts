// The call of the message search (R1-114) of the admin group. The log line of the call has only the
// path.
import 'server-only';
import { post, type PostAnswer } from './admin-api.server';
import type { PostForward } from './contact-api.server';

export function callMessageSearch(
  token: string,
  forward: PostForward,
  body: Record<string, string>,
): Promise<PostAnswer> {
  return post('/admin/v1/messages/search', token, forward, body);
}
