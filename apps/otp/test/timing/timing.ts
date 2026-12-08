// Helpers of the timing tests (TC-R1-05-55, TC-R1-05-91): an app of the OTP service on a real
// port, a POST with its answer time, and the median and the percentiles of the times.
import { randomInt } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ORIGIN } from '../helpers.js';
import type { CandidateApp } from '../otp-world.js';

export interface Timed {
  status: number;
  text: string;
  ms: number; // from the start of the request to the end of the body
}

export interface Stats {
  median: number;
  p95: number;
  max: number;
}

// Starts the HTTP server of the app on a free port of 127.0.0.1. Returns the base URL.
export async function listen(app: CandidateApp): Promise<string> {
  await app.app.listen(0, '127.0.0.1');
  return app.app.getUrl();
}

// POST of the JSON body with the header X-Forwarded-For: ip and the Origin of the portal (owner
// review 2 I2). Measures the answer time.
export async function timedPost(
  url: string,
  path: string,
  body: unknown,
  ip: string,
): Promise<Timed> {
  const start = performance.now();
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, origin: ORIGIN },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, ms: performance.now() - start };
}

// Calls send(i) for i = 0 to count - 1, each step ms after the one before. A call does not wait
// for the answer of the call before. Returns all answers in the order of i.
export async function atEvenRate<T>(
  count: number,
  stepMs: number,
  send: (index: number) => Promise<T>,
): Promise<T[]> {
  const start = performance.now();
  const answers: Promise<T>[] = [];
  for (let index = 0; index < count; index += 1) {
    const wait = start + index * stepMs - performance.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    answers.push(send(index));
  }
  return Promise.all(answers);
}

// The value at the rank ceil(p / 100 * n) of the sorted values (nearest rank).
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
  if (value === undefined) throw new Error('no values');
  return value;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle];
  const low = sorted[sorted.length % 2 === 0 ? middle - 1 : middle];
  if (high === undefined || low === undefined) throw new Error('no values');
  return (low + high) / 2;
}

export function stats(values: number[]): Stats {
  const round = (ms: number) => Math.round(ms * 10) / 10;
  return {
    median: round(median(values)),
    p95: round(percentile(values, 95)),
    max: round(Math.max(...values)),
  };
}

// The items in a random order (Fisher-Yates).
export function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const item = result[i] as T;
    result[i] = result[j] as T;
    result[j] = item;
  }
  return result;
}
