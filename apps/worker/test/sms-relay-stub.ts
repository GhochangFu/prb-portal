// A test support file (not a test): the answers of a fake SMS relay. It is the worker copy of
// packages/notify/test/support/sms-relay-stub.ts. The server is that of zeptomail-stub.ts: it
// listens on 127.0.0.1 and keeps each request.
import { answerWith, bodyOf } from './zeptomail-stub.js';
import type { StubAnswer, StubRequest } from './zeptomail-stub.js';

export { answerWith, bodyOf, startZeptomailStub as startStub } from './zeptomail-stub.js';
export type { StubAnswer, StubRequest, ZeptomailStub as Stub } from './zeptomail-stub.js';

export const GOOD_MSGID = 'msg-1.A_b';

// The body of an accepted message, in the shape of the sample of the company team (2026-12-23),
// with an invented number. With `undefined` given as the value, it has no `msgid`.
export function goodBody(...msgid: [unknown?]): Record<string, unknown> {
  const value = msgid.length === 0 ? GOOD_MSGID : msgid[0];
  return {
    status: 'OK',
    ...(value === undefined ? {} : { msgid: value }),
    message: 'Success',
    retText: 'SUCCESS',
    data: [{ id: '100001', mobile: '+919876500001', status: 'success' }],
  };
}

// HTTP 200 with goodBody.
export function relayGood(...msgid: [unknown?]): StubAnswer {
  return answerWith(200, JSON.stringify(goodBody(...msgid)));
}

// The object `Data` of a request.
export function dataOf(request: StubRequest): Record<string, unknown> {
  return bodyOf(request).Data as Record<string, unknown>;
}

// The body of a refused message that repeats the number and the text of the request.
export function relayEcho(request: StubRequest): string {
  const { mobileNumbers, message } = dataOf(request);
  return JSON.stringify({
    status: 'REFUSED',
    message: `relay-echo ${String(mobileNumbers)} ${String(message)}`,
  });
}
