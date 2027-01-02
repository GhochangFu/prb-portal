import { expect } from 'vitest';
import { Writable } from 'node:stream';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiGroup } from '@prb/config';
import { loadOtpConfig } from '@prb/notify';
import { loadAadhaarKeyRing } from '@prb/profile';
import { loadStaffConfig } from '@prb/staff';
import { accountTestEnv, adminTestEnv, notifyTestEnv, staffTestEnv } from '@prb/testing';
import { loadApiConfig, type ApiConfig } from '../src/config.js';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The text of a response with each UUID replaced by "<uuid>". A random UUID (the request ID, a row
// ID) can contain any short run of digits, so a check "the response has no digits X" must look at
// the text without its UUIDs. Else the check fails by chance.
export function withoutUuids(text: string): string {
  return text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}

// Checks that a text does not have a word. A word of digits only (a database error code such as
// "40001", a count, an OTP, a year) counts only as a whole number: not inside a random ID (a UUID,
// a trace or span ID of 16 or more hexadecimal characters) and not inside a longer number (a time
// stamp of 13 digits). Else such a check fails by chance (TC-R1-50-26 on main, 2026-12-12). Any
// other word is a plain substring check.
export function expectNotInText(text: string, word: string, label?: string): void {
  if (!/^[0-9]+$/.test(word)) {
    expect(text, label ?? word).not.toContain(word);
    return;
  }
  const clean = withoutUuids(text).replace(/[0-9a-f]{16,}/gi, '<hex>');
  expect(hasWholeWord(clean, word), label ?? word).toBe(false);
}

const LETTER_OR_DIGIT = /[0-9A-Za-z]/;

// True when `word` is in `text` with no letter or digit just before or just after it. A plain
// scan with indexOf, not a RegExp built from the word.
function hasWholeWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + word.length);
    if (!LETTER_OR_DIGIT.test(before) && !LETTER_OR_DIGIT.test(after)) return true;
  }
  return false;
}

const CODE = /^[0-9]{6}$/;
// The random numbers of a log line or of a dump: a UUID, a hexadecimal hash of 16 or more
// characters with a letter, and a time in ms (13 digits, the years 2017 to 2033).
const RANDOM_TEXT = [
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  /(?=[0-9]*[a-f])[0-9a-f]{16,}/gi,
  /(?<![0-9])1[5-9][0-9]{11}(?![0-9])/g,
];

// True when the text has the secret, also in the escaped form of JSON. A code of 6 digits can be a
// part of a random number by chance (about 30 different runs of 6 digits are in the times and the
// IDs of the log of 1 test), so these numbers do not count for a code. Each other place counts,
// also when a letter or a digit is next to the code.
export function hasSecret(text: string, secret: string): boolean {
  if (CODE.test(secret)) {
    return RANDOM_TEXT.reduce((rest, pattern) => rest.replace(pattern, '<n>'), text).includes(
      secret,
    );
  }
  return text.includes(secret) || text.includes(JSON.stringify(secret).slice(1, -1));
}

// The path of the first key of the value that has the secret, or undefined. A key name that has 1
// of the secrets is shown as <key>.
function keyWith(
  value: unknown,
  secret: string,
  secrets: readonly string[],
  path: string,
): string | undefined {
  if (typeof value !== 'object' || value === null) {
    return hasSecret(String(value), secret) ? path : undefined;
  }
  for (const [key, item] of Object.entries(value)) {
    const name = secrets.some((one) => hasSecret(key, one)) ? '<key>' : key;
    const next = path === '' ? name : `${path}.${name}`;
    const found = hasSecret(key, secret) ? next : keyWith(item, secret, secrets, next);
    if (found !== undefined) return found;
  }
  return undefined;
}

// Where a secret is: the event name and the key of the log line, or the number of a line that is
// no JSON object. Never a value.
function placeOf(text: string, secret: string, secrets: readonly string[]): string {
  const lines = text.split('\n');
  const index = lines.findIndex((line) => hasSecret(line, secret));
  const line = `line ${String(index + 1)}`;
  let record: unknown;
  try {
    record = JSON.parse(lines[index] ?? '');
  } catch {
    return line;
  }
  const key = keyWith(record, secret, secrets, '');
  if (key === undefined || key === '') return line;
  const event = (record as { event?: unknown }).event;
  const shown = typeof event === 'string' && !secrets.some((one) => hasSecret(event, one));
  const name = shown ? event : 'none';
  return `event ${name}, key ${key}`;
}

// The text does not contain a secret (hasSecret). The message of a failure gives the index of the
// secret, the event name and the key of the log line, never the secret and never a value.
export function expectNoSecret(text: string, secrets: readonly string[]): void {
  secrets.forEach((secret, index) => {
    expect(secret.length, `secret ${String(index)} is empty`).toBeGreaterThan(0);
    const found = hasSecret(text, secret);
    const place = found ? ` (${placeOf(text, secret, secrets)})` : '';
    expect(found, `secret ${String(index)} is in the text${place}`).toBe(false);
  });
}

// The settings of an app of the group. The candidate group gets the settings of the candidate
// accounts (S1: accountTestEnv and notifyTestEnv, with new keys at each call). The admin group gets
// the settings of the staff accounts (staffTestEnv, with new keys at each call) and the Aadhaar key
// ring of the helpdesk (R1-25, adminTestEnv, a new key at each call).
export function testConfig(
  group: ApiGroup,
  urls: { postgresUrl: string; redisUrl: string },
): ApiConfig {
  const candidate =
    group === 'candidate'
      ? loadApiConfig({
          NODE_ENV: 'test',
          API_GROUP: 'candidate',
          PORT: '3000',
          CENTRAL_DATABASE_URL: urls.postgresUrl,
          REDIS_URL: urls.redisUrl,
          LOG_LEVEL: 'info',
          ...accountTestEnv(),
          ...notifyTestEnv(),
        }).candidate
      : null;
  return {
    nodeEnv: 'test',
    apiGroup: group,
    port: 0,
    centralDatabaseUrl: urls.postgresUrl,
    redisUrl: urls.redisUrl,
    redisQueueUrl: urls.redisUrl,
    logLevel: 'info',
    trustProxyHops: 0,
    telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
    candidate,
    ...(group === 'admin'
      ? {
          staff: loadStaffConfig({ NODE_ENV: 'test', ...staffTestEnv() }),
          helpdesk: { aadhaarKeys: loadAadhaarKeyRing({ ...adminTestEnv() }), filesScan: 'off' },
          staffOtp: loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }),
        }
      : {}),
  };
}

// Records each log line that the app writes.
export class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }

  get text(): string {
    return this.lines.join('\n');
  }
}

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

// The routes of the Express router of the app, as "METHOD /path", sorted.
export function routesOf(app: INestApplication): string[] {
  // The types of Express 5 do not name the field methods of a route.
  const express = (app as NestExpressApplication).getHttpAdapter().getInstance() as unknown as {
    router: { stack: RouteLayer[] };
  };
  const routes: string[] = [];
  for (const layer of express.router.stack) {
    if (layer.route === undefined) continue;
    for (const [method, on] of Object.entries(layer.route.methods)) {
      if (on) routes.push(`${method.toUpperCase()} ${layer.route.path}`);
    }
  }
  return routes.sort();
}
