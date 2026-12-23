// The shared part of the POST route handlers of the contact change pages (R1-105). The forms send
// JSON with fetch, so an entry stays only in the page and in this body: it is never in a URL, a
// redirect or a cookie. The checks, in this order: the session cookie (401), a body of at most
// BODY_MAX_BYTES bytes (413), a JSON object with the form token (403). The answer is a
// ContactOutcome with Cache-Control: no-store. The console decides no permission: the admin group
// checks each call and the Origin of the browser. Nothing of the body goes into a log line.
import 'server-only';
import type { NextRequest } from 'next/server';
import { consoleTrustProxyHops } from './console-env';
import { renewSecondFactor, type PostForward } from './contact-api.server';
import { renewOutcome, type ContactAnswer, type ContactOutcome } from './contact-view';
import { normalizeCode } from './forms';
import { boundedText, isObject, parsedJson, textOf } from './json-body';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN } from './request-info';
import { requestIdOfRequest } from './staff-context';

// Space for a reason of 1000 and a reference of 100 characters in each JSON form (at most 12 bytes
// for a character), and the other values.
const BODY_MAX_BYTES = 16_384;

export interface ContactPost {
  token: string;
  forward: PostForward;
  body: Record<string, unknown>;
}

export function outcomeJson(status: number, outcome: ContactOutcome): Response {
  return Response.json(outcome, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function badRequest(): Response {
  return outcomeJson(400, { kind: 'error', code: 'bad_request' });
}

export function notFoundAnswer(): Response {
  return outcomeJson(404, { kind: 'not-found' });
}

/** The checked request, or the answer of the check that failed. */
export async function readContactPost(
  request: NextRequest,
  tokenOk: (sessionToken: string, given: unknown) => boolean,
): Promise<ContactPost | Response> {
  const token = request.cookies.get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) return outcomeJson(401, { kind: 'ended' });
  const raw = await boundedText(request, BODY_MAX_BYTES);
  if (raw === null) return outcomeJson(413, { kind: 'error', code: 'bad_request' });
  const body = parsedJson(raw);
  if (!isObject(body) || !tokenOk(token, body.token)) {
    return outcomeJson(403, { kind: 'no-access' });
  }
  const client = clientIpOf(request.headers.get('x-forwarded-for'), consoleTrustProxyHops());
  return {
    token,
    body,
    forward: {
      ip: client.ok ? client.ip : undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      requestId: requestIdOfRequest((name) => request.headers.get(name)) ?? crypto.randomUUID(),
      origin: request.headers.get('origin'),
    },
  };
}

/**
 * The JSON answer for an answer of the admin group: 200 for a success, the status of the admin
 * group for a refusal, 502 for each other answer (with the request ID).
 */
export function answerOf(
  post: ContactPost,
  answer: ContactAnswer,
  outcome: ContactOutcome,
): Response {
  if (outcome.kind === 'error' && outcome.code === 'unavailable') {
    return outcomeJson(502, { ...outcome, requestId: post.forward.requestId });
  }
  const status = 'status' in answer ? answer.status : 502;
  return outcomeJson(status < 300 ? 200 : status, outcome);
}

/** The code step: 1 call with only the 6-digit code. A wrong code is not an ended session. */
export async function renewAnswer(post: ContactPost): Promise<Response> {
  const code = normalizeCode(textOf(post.body, 'code'));
  if (!code.ok) return badRequest();
  const answer = await renewSecondFactor(post.token, post.forward, code.code);
  return answerOf(post, answer, renewOutcome(answer));
}
