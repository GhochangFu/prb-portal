// The helpers of the candidate tests of the trusted devices (R1-70): the form of the trust cookie,
// a cookie jar for each device, the lock of an account from 20 addresses, the 3 requests of a
// password reset, and a spy that records the Redis commands of an app (the name and the key count,
// never a value).
import type { Redis } from 'ioredis';
import type request from 'supertest';
import { expect, vi } from 'vitest';
import { SESSION_COOKIE } from '../src/account/session/session.store.js';
import { STAFF_TRUST_COOKIE, TRUST_COOKIE } from '../src/common/login-trust/trust-cookie.js';
import {
  STAFF_PENDING_COOKIE,
  STAFF_SESSION_COOKIE,
} from '../src/staff/session/staff-session.store.js';
import {
  CODE_PATTERN,
  RESET_COMPLETE,
  RESET_OTP,
  RESET_VERIFY,
  OTP_DLT_ID,
} from './account-flows.js';
import { P2, SESSION, setCookiesOf, type AccountWorld, type ApiApp } from './account-world.js';
import { ipn, runtimeOf } from './login-lock-world.js';

// The Set-Cookie of a new candidate trust (the attribute order of cookieText of @prb/http).
export const TRUST_SET_COOKIE =
  /^__Host-prb_trust=([A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/;

// The Set-Cookie of a new staff trust.
export const STAFF_TRUST_SET_COOKIE =
  /^__Host-prb_staff_trust=([A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/;

// The record keys of the trusts of the candidates.
export const TRUST_RECORD_KEY = /^login:trust:[0-9a-f]{64}$/;

// The clear of the trust cookies at the log out (owner decision Q4 = b): cookieText with Max-Age=0.
export const TRUST_CLEAR =
  '__Host-prb_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
export const STAFF_TRUST_CLEAR =
  '__Host-prb_staff_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

// The keys and values of the trusts of 1 prefix (login:trust: or staff:trust:) as 1 text, in the
// order of the key names. 2 equal texts: no trust key was written between them (the TTL is not
// part of the text).
export async function trustDump(redis: Redis, prefix: string): Promise<string> {
  const lines: string[] = [];
  for (const key of (await redis.keys(`${prefix}*`)).sort()) {
    const type = await redis.type(key);
    let value: unknown;
    if (type === 'hash') value = await redis.hgetall(key);
    else if (type === 'zset') value = await redis.zrange(key, 0, -1, 'WITHSCORES');
    else value = await redis.get(key);
    lines.push(`${key} (${type}) ${JSON.stringify(value)}`);
  }
  return lines.join('\n');
}

// The cookies that a jar keeps: the sessions, the staff pending cookie and the trusts. Not the
// device cookie of the bot check.
const KEPT = [
  SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
  STAFF_PENDING_COOKIE,
  TRUST_COOKIE,
  STAFF_TRUST_COOKIE,
];

export interface Jar {
  header(): string | undefined; // the Cookie text, or undefined with no cookie
  keep(res: request.Response): void;
  trust(): string | undefined; // the value of the candidate trust cookie
  staffTrust(): string | undefined; // the value of the staff trust cookie
  set(name: string, value: string): void;
  get(name: string): string | undefined;
}

// A cookie jar of 1 device. keep() keeps the cookies of KEPT of an answer; Max-Age=0 deletes.
export function jar(initial: Record<string, string> = {}): Jar {
  const cookies = new Map<string, string>(Object.entries(initial));
  return {
    header() {
      if (cookies.size === 0) return undefined;
      return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    },
    keep(res) {
      for (const text of setCookiesOf(res)) {
        const [pair = ''] = text.split(';');
        const equals = pair.indexOf('=');
        const name = pair.slice(0, equals);
        if (!KEPT.includes(name)) continue;
        if (/;\s*Max-Age=0(;|$)/.test(text)) cookies.delete(name);
        else cookies.set(name, pair.slice(equals + 1));
      }
    },
    trust: () => cookies.get(TRUST_COOKIE),
    staffTrust: () => cookies.get(STAFF_TRUST_COOKIE),
    set(name, value) {
      cookies.set(name, value);
    },
    get: (name) => cookies.get(name),
  };
}

// A request with the cookies of the jar. The jar keeps the cookies of the answer.
export async function sendOn(
  app: ApiApp,
  device: Jar,
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  options: { body?: unknown; ip?: string; origin?: string | null } = {},
): Promise<request.Response> {
  const cookie = device.header();
  const res = await app.send(method, path, {
    ...options,
    ...(cookie === undefined ? {} : { cookie }),
  });
  device.keep(res);
  return res;
}

// A login on the device.
export function loginOn(
  app: ApiApp,
  device: Jar,
  login: string,
  password: string,
  ip: string,
): Promise<request.Response> {
  return sendOn(app, device, 'post', SESSION, { body: { login, password }, ip });
}

// The value of the candidate trust cookie of an answer, or undefined. At most 1 match.
export function trustOf(res: request.Response): string | undefined {
  const matches = setCookiesOf(res).filter((text) => text.startsWith(`${TRUST_COOKIE}=`));
  expect(matches.length).toBeLessThanOrEqual(1);
  const text = matches[0];
  if (text === undefined) return undefined;
  const match = TRUST_SET_COOKIE.exec(text);
  expect(match).not.toBeNull();
  return match?.[1];
}

// The token part of a trust value.
export function tokenOfValue(value: string): string {
  return value.split('.')[0] ?? '';
}

// Lock the login text: w.at(0), then 1 wrong login (P2) from each of ipn(first) to ipn(first + 19),
// with no cookie.
export async function lock(
  app: ApiApp,
  w: AccountWorld,
  login: string,
  options: { first?: number; at?: number; password?: string } = {},
): Promise<void> {
  const first = options.first ?? 1;
  w.at(options.at ?? 0);
  for (let n = first; n < first + 20; n += 1) {
    const res = await app.send('post', SESSION, {
      body: { login, password: options.password ?? P2 },
      ip: ipn(n),
    });
    expect(res.status).toBe(401);
  }
}

export interface RedisCommand {
  name: string;
  keys: number | null; // the key count of eval and evalsha, else null
  trust: boolean; // an argument starts with login:trust: or staff:trust:
}

export interface RedisCommands {
  list: RedisCommand[];
  // The commands with a trust key.
  trustCount(): number;
  // The scripts (eval and evalsha) with a trust key: the check, the create and the fail.
  trustScripts(): number;
  clear(): void;
  restore(): void;
}

function isTrustArg(arg: unknown): boolean {
  const text = typeof arg === 'string' ? arg : Buffer.isBuffer(arg) ? arg.toString('latin1') : '';
  return text.startsWith('login:trust:') || text.startsWith('staff:trust:');
}

// REDISCMD: a spy on the commands of the Redis client of the candidate runtime. It records the name
// and the key count of each command, and whether it has a trust key. It records no other value.
export function redisCommands(app: ApiApp): RedisCommands {
  return redisCommandsOf(runtimeOf(app).redis);
}

// REDISCMD on a Redis client (the candidate or the staff runtime).
export function redisCommandsOf(redis: Redis): RedisCommands {
  const list: RedisCommand[] = [];
  const original = redis.sendCommand.bind(redis);
  const spy = vi.spyOn(redis, 'sendCommand').mockImplementation((command, stream) => {
    const { name, args } = command as unknown as { name: string; args: unknown[] };
    const scripted = name === 'evalsha' || name === 'eval';
    list.push({
      name,
      keys: scripted ? Number(args[1]) : null,
      trust: args.some(isTrustArg),
    });
    return original(command, stream);
  });
  return {
    list,
    trustCount: () => list.filter((entry) => entry.trust).length,
    trustScripts: () =>
      list.filter((entry) => entry.trust && (entry.name === 'evalsha' || entry.name === 'eval'))
        .length,
    clear() {
      list.length = 0;
    },
    restore() {
      spy.mockRestore();
    },
  };
}

// The 3 requests of a password reset (OTP, verify, complete) on the device, from ip. The world
// needs a running W (w.startW()). Gives the 3 answers.
export async function resetOn(
  app: ApiApp,
  w: AccountWorld,
  device: Jar,
  login: string,
  mobile: string,
  newPassword: string,
  ip: string,
  dateOfBirth = '2003-08-14',
): Promise<request.Response[]> {
  const before = w.fs.sent.length;
  const otp = await sendOn(app, device, 'post', RESET_OTP, { body: { login }, ip });
  expect(otp.status).toBe(202);
  await w.idle();
  const message = w.fs.sent
    .slice(before)
    .filter((m) => m.to === `+91${mobile}` && m.dltTemplateId === OTP_DLT_ID)
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the recipient');
  const verify = await sendOn(app, device, 'post', RESET_VERIFY, {
    body: { login, dateOfBirth, code },
    ip,
  });
  expect(verify.status).toBe(200);
  const { verificationToken } = verify.body as { verificationToken: string };
  const done = await sendOn(app, device, 'post', RESET_COMPLETE, {
    body: { login, dateOfBirth, verificationToken, newPassword },
    ip,
  });
  return [otp, verify, done];
}
