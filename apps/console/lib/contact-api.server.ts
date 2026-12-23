// The calls of the console server to the admin group for the contact changes (R1-105), with the
// call functions of admin-api.server.ts. The contact values, the proof, the reason and the codes
// go only in a JSON body: never in a URL or a log line. An ID that fails its check makes no call.
import 'server-only';
import { get, load, loadedOf, post, type Loaded, type PostAnswer } from './admin-api.server';
import {
  CANDIDATE_ID,
  CONTACT_REQUEST_ID,
  type ContactCandidateView,
  type RequestDetailView,
  type RequestListAnswer,
} from './contact-view';
import type { Forward } from './request-info';

const REQUESTS = '/admin/v1/contact-requests';
const NOT_FOUND: PostAnswer = { status: 404, body: null };

export type PostForward = Forward & { origin: string | null };

/** POST /admin/v1/contact-requests/find with the body of validateFind(). */
export function findContact(
  token: string,
  forward: PostForward,
  body: Record<string, string>,
): Promise<PostAnswer> {
  return post(`${REQUESTS}/find`, token, forward, body);
}

/** GET /admin/v1/contact-requests/candidates/:id. */
export function getContactCandidate(
  token: string,
  forward: Forward,
  candidateId: string,
): Promise<Loaded<ContactCandidateView>> {
  if (!CANDIDATE_ID.test(candidateId)) return Promise.resolve({ status: 'not_found' });
  return load(`${REQUESTS}/candidates/${candidateId.toLowerCase()}`, token, forward);
}

/** POST /admin/v1/contact-requests with the body of validateContact() and the candidate ID. */
export function createContactRequest(
  token: string,
  forward: PostForward,
  candidateId: string,
  body: Record<string, string>,
): Promise<PostAnswer> {
  if (!CANDIDATE_ID.test(candidateId)) return Promise.resolve(NOT_FOUND);
  return post(REQUESTS, token, forward, { ...body, candidateId: candidateId.toLowerCase() });
}

/** POST /admin/v1/session/second-factor/renew with the 6-digit code. */
export function renewSecondFactor(
  token: string,
  forward: PostForward,
  code: string,
): Promise<PostAnswer> {
  return post('/admin/v1/session/second-factor/renew', token, forward, { code });
}

export type RequestListLoaded = Loaded<RequestListAnswer> | { status: 'bad_request' };

/** GET /admin/v1/contact-requests: the open requests, or all. The log line has only the path. */
export async function getContactRequests(
  token: string,
  forward: Forward,
  all: boolean,
  cursor: string | null,
): Promise<RequestListLoaded> {
  const query = new URLSearchParams(all ? {} : { state: 'open' });
  if (cursor !== null) query.set('cursor', cursor);
  const res = await get(REQUESTS, query.toString(), token, forward);
  if (res?.status === 400) {
    await res.body?.cancel().catch(() => undefined);
    return { status: 'bad_request' };
  }
  return loadedOf<RequestListAnswer>(res, REQUESTS, forward);
}

/** GET /admin/v1/contact-requests/:id. */
export function getContactRequest(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<RequestDetailView>> {
  if (!CONTACT_REQUEST_ID.test(id)) return Promise.resolve({ status: 'not_found' });
  return load(`${REQUESTS}/${id.toLowerCase()}`, token, forward);
}

/** POST /admin/v1/contact-requests/:id/cancel with the body of validateCancel(). */
export function cancelContactRequest(
  token: string,
  forward: PostForward,
  id: string,
  body: Record<string, string>,
): Promise<PostAnswer> {
  if (!CONTACT_REQUEST_ID.test(id)) return Promise.resolve(NOT_FOUND);
  return post(`${REQUESTS}/${id.toLowerCase()}/cancel`, token, forward, body);
}
