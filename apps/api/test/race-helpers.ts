// Test support of the tests of 2 requests at the same time (R1-29 drive-publish-race, R1-56
// drive-withdraw-race): 2 requests that start together, the winner and the loser of 2 answers,
// and an error answer with exactly its code. This file is test support (no test).
import type request from 'supertest';
import { expect } from 'vitest';

// 2 requests at the same time: both start before the first answer comes.
export function both(
  a: () => Promise<request.Response>,
  b: () => Promise<request.Response>,
): Promise<[request.Response, request.Response]> {
  return Promise.all([a(), b()]);
}

// An error answer with exactly the code, the detail key and the request ID.
export function expectCoded(
  res: request.Response,
  status: number,
  error: string,
  detail: { state?: string; version?: number },
  label = '',
): void {
  expect(res.status, `${label} ${res.text}`).toBe(status);
  expect(res.body, label).toStrictEqual({
    error,
    ...detail,
    requestId: res.headers['x-request-id'],
  });
}

// The winner and the loser of 2 answers: exactly 1 answer is 200.
export function split(
  answers: [request.Response, request.Response],
  label: string,
): { winner: 0 | 1; won: request.Response; lost: request.Response } {
  const [a, b] = answers;
  const statuses = [a.status, b.status];
  expect(
    statuses.filter((status) => status === 200),
    `${label} ${a.text} ${b.text}`,
  ).toHaveLength(1);
  return a.status === 200 ? { winner: 0, won: a, lost: b } : { winner: 1, won: b, lost: a };
}
