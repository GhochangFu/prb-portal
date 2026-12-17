// The helpers of the staff tests of the trusted devices (R1-70): a cookie jar for each device on
// the admin group, step 1 and step 2 on a jar, a normal sign-in that gives the staff trust value,
// the lock of an account (or of an e-mail with no account) from 20 addresses, and the spy on the
// Redis commands of the staff runtime (the name and the key count, never a value).
import type request from 'supertest';
import { expect } from 'vitest';
import { STAFF_TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import { ipn } from './login-lock-staff-world.js';
import {
  STAFF_TRUST_SET_COOKIE,
  jar,
  redisCommandsOf,
  type Jar,
  type RedisCommands,
} from './login-trust-world.js';
import {
  ENROL,
  ENROL_VERIFY,
  Q2,
  SECOND_FACTOR,
  SESSION,
  code,
  setCookiesOf,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

export { STAFF_TRUST_SET_COOKIE, jar, type Jar };

// The record keys of the staff trusts.
export const STAFF_TRUST_RECORD_KEY = /^staff:trust:[0-9a-f]{64}$/;

// A request on the admin group with the cookies of the jar. The jar keeps the cookies of the
// answer.
export async function staffSendOn(
  m: ApiApp,
  device: Jar,
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  options: { body?: unknown; ip?: string; origin?: string | null } = {},
): Promise<request.Response> {
  const cookie = device.header();
  const res = await m.send(method, path, {
    ...options,
    ...(cookie === undefined ? {} : { cookie }),
  });
  device.keep(res);
  return res;
}

// Step 1 on the device.
export function step1On(
  m: ApiApp,
  device: Jar,
  email: string,
  password: string,
  ip: string,
): Promise<request.Response> {
  return staffSendOn(m, device, 'post', SESSION, { body: { email, password }, ip });
}

// Step 2 with a TOTP code (or a recovery code) on the device.
export function step2On(
  m: ApiApp,
  device: Jar,
  factor: { code: string } | { recoveryCode: string },
  ip: string,
): Promise<request.Response> {
  return staffSendOn(m, device, 'post', SECOND_FACTOR, { body: factor, ip });
}

// The TOTP code of the account at the step of the clock.
export function codeOf(w: StaffWorld, seeded: Seeded): string {
  const secret = seeded.totpSecret;
  if (secret === null) throw new Error('the account has no 2FA');
  return code(secret, w.step());
}

// The value of the staff trust cookie of an answer, or undefined. At most 1 match.
export function staffTrustOf(res: request.Response): string | undefined {
  const matches = setCookiesOf(res).filter((text) => text.startsWith(`${STAFF_TRUST_COOKIE}=`));
  expect(matches.length).toBeLessThanOrEqual(1);
  const text = matches[0];
  if (text === undefined) return undefined;
  const match = STAFF_TRUST_SET_COOKIE.exec(text);
  expect(match).not.toBeNull();
  return match?.[1];
}

// Log in the account on the device (step 1, then a TOTP code) at w.at(at) (default T0-600: the
// session is still in its idle time at T0). Gives the staff trust value (TS1 for SA1 on D1).
export async function staffSignIn(
  m: ApiApp,
  w: StaffWorld,
  device: Jar,
  seeded: Seeded,
  ip: string,
  at = -600,
): Promise<string> {
  w.at(at);
  const first = await step1On(m, device, seeded.account.email, seeded.password, ip);
  expect(first.status).toBe(200);
  const second = await step2On(m, device, { code: codeOf(w, seeded) }, ip);
  expect(second.status).toBe(204);
  const value = staffTrustOf(second);
  if (value === undefined) throw new Error('no staff trust cookie');
  return value;
}

// The enrolment of an account with no 2FA on the device: step 1, the start and the verify.
export async function enrolOn(
  m: ApiApp,
  w: StaffWorld,
  device: Jar,
  seeded: Seeded,
  ip: string,
): Promise<{ secret: string; verify: request.Response }> {
  const first = await step1On(m, device, seeded.account.email, seeded.password, ip);
  expect(first.status).toBe(200);
  expect(first.body).toStrictEqual({ next: 'enrol' });
  const start = await staffSendOn(m, device, 'post', ENROL, { ip });
  expect(start.status).toBe(200);
  const { secret } = start.body as { secret: string };
  const verify = await staffSendOn(m, device, 'post', ENROL_VERIFY, {
    body: { code: code(secret, w.step()) },
    ip,
  });
  return { secret, verify };
}

// Lock the e-mail: w.at(at) (default 0), then 1 wrong step 1 (Q2) from each of ipn(first) to
// ipn(first + 19), with no cookie.
export async function lockStaff(
  m: ApiApp,
  w: StaffWorld,
  email: string,
  options: { first?: number; at?: number; password?: string } = {},
): Promise<void> {
  const first = options.first ?? 1;
  w.at(options.at ?? 0);
  for (let n = first; n < first + 20; n += 1) {
    const res = await m.send('post', SESSION, {
      body: { email, password: options.password ?? Q2 },
      ip: ipn(n),
    });
    expect(res.status).toBe(401);
  }
}

// REDISCMD on the Redis client of the staff runtime.
export function staffRedisCommands(m: ApiApp): RedisCommands {
  return redisCommandsOf(m.runtime().redis);
}
