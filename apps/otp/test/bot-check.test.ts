// The bot check of the OTP service (R1-06, design 16.1, owner decision 2026-12-08): the challenge
// route, and the gate on POST /candidate/v1/otp/request for each IP address and for each device.
import { createHash, createHmac } from 'node:crypto';
import { DEVICE_COOKIE, solveChallenge } from '@prb/bot-check';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  ACC,
  CHALLENGE,
  IPA,
  KEYRE,
  REQUEST,
  T0_R106,
  expectAccepted,
  expectError,
  expectNoClear,
  useOtpApiWorld,
} from './otp-world.js';
import type { CandidateApp, OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ t0: T0_R106 });

const sms = (recipient: string) => ({ purpose: 'registration', channel: 'sms', recipient });
// The defaults of the bot check (owner decision): 10 for each IP address, 5 for each device.
const DEFAULTS = { BOT_CHECK_IP_FREE: '10', BOT_CHECK_DEVICE_FREE: '5' };
const DEVICE_SET_COOKIE = new RegExp(
  `^${DEVICE_COOKIE}=([A-Za-z0-9_-]{43}); Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000$`,
);

interface Issued {
  challenge: string;
  difficultyBits: number;
  expiresInSeconds: number;
}

async function challengeOf(app: CandidateApp): Promise<string> {
  const res = await app.post(CHALLENGE, { action: 'otp_request' });
  expect(res.status).toBe(200);
  return (res.body as Issued).challenge;
}

// The device ID of the Set-Cookie of an answer.
function deviceOf(res: request.Response): string {
  const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
  expect(cookies).toHaveLength(1);
  const match = DEVICE_SET_COOKIE.exec(cookies?.[0] ?? '');
  if (match?.[1] === undefined) throw new Error('no device cookie');
  return match[1];
}

// The values of the R1-05 counters: the IP request counters and the recipient counters.
async function r105Counters(w: OtpApiWorld): Promise<Record<string, string | null>> {
  const keys = [...(await w.keys('otp:ip:req:*')), ...(await w.keys('otp:rcpt:*'))];
  expect(keys.length).toBeGreaterThan(0);
  const values = await Promise.all(keys.map((k) => w.redis.get(k)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i] ?? null]));
}

// A nonce for which SHA-256 of `<challenge>:<nonce>` does not start with 8 zero bits.
function wrongNonce(challenge: string): string {
  for (let n = 0; ; n += 1) {
    const nonce = n.toString(36);
    if (createHash('sha256').update(`${challenge}:${nonce}`).digest()[0] !== 0) return nonce;
  }
}

function records(app: CandidateApp): Record<string, unknown>[] {
  return app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('the bot check of the OTP service', () => {
  it('TC-R1-06-30 the challenge route gives a signed challenge and writes nothing to Redis', async () => {
    const w = world();
    const app = await w.candidate({ env: { BOT_CHECK_DIFFICULTY_BITS: '18' } });
    const before = await w.dump();
    const answers = [
      await app.post(CHALLENGE, { action: 'otp_request' }),
      await app.post(CHALLENGE, { action: 'otp_request' }),
    ];
    const ids: string[] = [];
    const signatures: string[] = [];
    for (const res of answers) {
      expect(res.status).toBe(200);
      const body = res.body as Issued;
      expect(Object.keys(body).sort()).toEqual(['challenge', 'difficultyBits', 'expiresInSeconds']);
      expect(body.difficultyBits).toBe(18);
      expect(body.expiresInSeconds).toBe(300);
      const parts = body.challenge.split('.');
      expect(parts).toHaveLength(2);
      const [payload = '', signature = ''] = parts;
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
      expect(Object.keys(decoded)).toEqual(['v', 'id', 'action', 'exp', 'bits']);
      expect(decoded).toStrictEqual({
        v: 1,
        id: expect.stringMatching(UUID_V4) as unknown,
        action: 'otp_request',
        exp: T0_R106 / 1000 + 300,
        bits: 18,
      });
      expect(signature).toBe(
        createHmac('sha256', w.env.BOT_CHECK_HMAC_KEY)
          .update(`bot-check:v1:${payload}`)
          .digest('base64url'),
      );
      ids.push(String(decoded.id));
      signatures.push(signature);
    }
    expect(ids[0]).not.toBe(ids[1]);
    expect(await w.dump()).toBe(before);

    expectError(await app.post(CHALLENGE, { action: 'payment' }), 400, 'bad_request');
    expectError(await app.post(CHALLENGE, {}), 400, 'bad_request');
    expect(await w.dump()).toBe(before);
    // No log line has a challenge or the key.
    for (const secret of [...signatures, w.env.BOT_CHECK_HMAC_KEY]) {
      expect(app.logs.text).not.toContain(secret);
    }
  });

  it('TC-R1-06-36 the 11th OTP request of an IP address needs a solution', async () => {
    const w = world();
    const app = await w.candidate({ env: DEFAULTS });
    const answers: request.Response[] = [];
    for (let n = 0; n < 10; n += 1) {
      const res = await app.post(REQUEST, sms(String(9876520000 + n)), IPA);
      expectAccepted(res);
      answers.push(res);
    }
    const counters = await r105Counters(w);
    expect(await w.jobs()).toHaveLength(10);

    // The 11th without botCheck: 428, and no OTP state, no job and no R1-05 counter changes.
    const refused = await app.post(REQUEST, sms('9876520010'), IPA);
    answers.push(refused);
    expectError(refused, 428, 'bot_check_required');
    expect(await w.redis.exists(w.stateKey('registration', 'sms', '9876520010'))).toBe(0);
    expect(await w.jobs()).toHaveLength(10);
    expect(await r105Counters(w)).toEqual(counters);

    // The 11th with a solved challenge: 202. The 12th with the same solution: 428 (replay).
    const challenge = await challengeOf(app);
    const solution = { challenge, nonce: solveChallenge(challenge) };
    const solved = await app.post(REQUEST, { ...sms('9876520010'), botCheck: solution }, IPA);
    expectAccepted(solved);
    const replay = await app.post(REQUEST, { ...sms('9876520011'), botCheck: solution }, IPA);
    expectError(replay, 428, 'bot_check_required');
    answers.push(solved, replay);

    // The bad nonces of TC-R1-06-32: (a) a wrong nonce, (b) empty, (c) 33 characters, (d) Bengali
    // digits, (e) no nonce key.
    const x = await challengeOf(app);
    const bad: unknown[] = [
      { challenge: x, nonce: wrongNonce(x) },
      { challenge: x, nonce: '' },
      { challenge: x, nonce: 'a'.repeat(33) },
      { challenge: x, nonce: '৫৫' },
      { challenge: x },
    ];
    for (const [i, botCheck] of bad.entries()) {
      const res = await app.post(REQUEST, { ...sms(String(9876520012 + i)), botCheck }, IPA);
      expectError(res, 428, 'bot_check_required');
      answers.push(res);
    }
    // Only the solved challenge has a one-time mark.
    expect(await w.keys('bot:used:*')).toHaveLength(1);
    expect(await w.jobs()).toHaveLength(11);

    const lines = records(app);
    const required = lines.filter((line) => line.event === 'bot_check_required');
    expect(required).toHaveLength(1);
    expect(required[0]).toMatchObject({
      event: 'bot_check_required',
      ip: '203.0.113.7',
      action: 'otp_request',
      requestId: refused.headers['x-request-id'],
    });
    expect(lines.filter((line) => line.event === 'bot_check_failed')).toHaveLength(6);
    // No log line has a challenge, a device ID or the key. (A nonce is a short text: a log line
    // can hold the same characters by chance, so the test does not look for it.)
    const devices = answers.map(deviceOf);
    for (const secret of [challenge, x, w.env.BOT_CHECK_HMAC_KEY, ...devices]) {
      expect(app.logs.text).not.toContain(secret);
    }
    // No Redis key holds a device ID or the IP address in clear.
    for (const key of await w.keys('bot:*')) {
      for (const clear of [...devices, IPA]) expect(key).not.toContain(clear);
    }
  });

  it('TC-R1-71-22 the R1-05 counters under the bot check have the IP hash', async () => {
    const w = world();
    const app = await w.candidate({ env: DEFAULTS });
    for (let n = 0; n < 10; n += 1) {
      expectAccepted(await app.post(REQUEST, sms(String(9876522000 + n)), IPA));
    }
    const counters = await r105Counters(w);
    const refused = await app.post(REQUEST, sms('9876522010'), IPA);
    expectError(refused, 428, 'bot_check_required');
    expect(await r105Counters(w)).toEqual(counters);
    const challenge = await challengeOf(app);
    const solution = { challenge, nonce: solveChallenge(challenge) };
    expectAccepted(await app.post(REQUEST, { ...sms('9876522010'), botCheck: solution }, IPA));

    const ipKeys = await w.keys('otp:ip:req:*');
    expect(ipKeys).toHaveLength(1);
    for (const key of ipKeys) expect(key).toMatch(KEYRE);
    expect(await w.redis.get(ipKeys[0] ?? '')).toBe('11');
    // The key forms of R1-06 (packages/bot-check/src/counters.ts and challenge.ts).
    const botForms = [/^bot:(ip|dev):otp_request:[0-9a-f]{64}:\d+$/, /^bot:used:[0-9a-f]{64}$/];
    const botKeys = await w.keys('bot:*');
    expect(botKeys.length).toBeGreaterThan(0);
    for (const key of botKeys) expect(botForms.some((form) => form.test(key))).toBe(true);
    expectNoClear(await w.dump());
  });

  it('TC-R1-06-36 (fake adapter) the gate with the adapter fake on the OTP route', async () => {
    const w = world();
    const app = await w.candidate({ env: { BOT_CHECK_ADAPTER: 'fake', BOT_CHECK_IP_FREE: '1' } });
    expectAccepted(await app.post(REQUEST, sms('9876521000'), IPA));
    expectError(await app.post(REQUEST, sms('9876521001'), IPA), 428, 'bot_check_required');

    // The challenge of the fake adapter: the form of pow, and the signature of 43 characters A.
    const challenge = await challengeOf(app);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+\.A{43}$/);
    const fail = { challenge, nonce: 'fail' };
    expectError(
      await app.post(REQUEST, { ...sms('9876521001'), botCheck: fail }, IPA),
      428,
      'bot_check_required',
    );
    const pass = { challenge, nonce: 'pass' };
    expectAccepted(await app.post(REQUEST, { ...sms('9876521001'), botCheck: pass }, IPA));
    expectError(
      await app.post(REQUEST, { ...sms('9876521002'), botCheck: pass }, IPA),
      428,
      'bot_check_required',
    );
    expect(await w.jobs()).toHaveLength(2);
  });

  it('TC-R1-06-37 the 6th OTP request of a device needs a solution', async () => {
    const w = world();
    const app = await w.candidate({ env: DEFAULTS });
    // D1 comes from an answer of the window before (pre-flight ruling S3), so that the request
    // that gives D1 does not count in the window of the test.
    w.at(-600);
    const first = await app.post(REQUEST, sms('9876530099'), '203.0.113.19');
    expectAccepted(first);
    const d1 = deviceOf(first);

    w.at(0);
    const cookie = `${DEVICE_COOKIE}=${d1}`;
    for (let i = 0; i < 6; i += 1) {
      const res = await app.post(
        REQUEST,
        sms(String(9876530000 + i)),
        `203.0.113.${String(20 + i)}`,
        cookie,
      );
      if (i < 5) {
        expectAccepted(res);
        // A known device gets no new cookie.
        expect(res.headers['set-cookie']).toBeUndefined();
      } else {
        expectError(res, 428, 'bot_check_required');
      }
    }
    // The 6th with a solution: 202. Each IP counter is 1: the device counter asks for it.
    const challenge = await challengeOf(app);
    const botCheck = { challenge, nonce: solveChallenge(challenge) };
    expectAccepted(
      await app.post(REQUEST, { ...sms('9876530005'), botCheck }, '203.0.113.25', cookie),
    );

    // No cookie, and a bad cookie: 202 and a new device cookie.
    const none = await app.post(REQUEST, sms('9876530006'), '203.0.113.26');
    const badCookie = await app.post(
      REQUEST,
      sms('9876530007'),
      '203.0.113.27',
      `${DEVICE_COOKIE}=bad`,
    );
    for (const res of [none, badCookie]) {
      expect({ status: res.status, text: res.text }).toEqual({ status: 202, text: ACC });
      expect(res.headers['set-cookie']).toEqual([expect.stringMatching(DEVICE_SET_COOKIE)]);
    }
    const devices = [d1, deviceOf(none), deviceOf(badCookie)];
    expect(new Set(devices).size).toBe(3);
    for (const device of devices) expect(app.logs.text).not.toContain(device);
  });

  it('TC-R1-06-122 (OTP service) the device cookie is __Host-prb_device, with Path=/ and Secure and no Domain', async () => {
    const w = world();
    const app = await w.candidate();

    // (a) No device cookie: the answer sets the device cookie with the prefix __Host-.
    const first = await app.post(REQUEST, sms('9876530010'), '203.0.113.30');
    expectAccepted(first);
    expect(DEVICE_COOKIE).toBe('__Host-prb_device');
    const cookies = first.headers['set-cookie'] as unknown as string[] | undefined;
    expect(cookies).toHaveLength(1);
    const text = cookies?.[0] ?? '';
    const [pair = '', ...attributes] = text.split('; ');
    const name = pair.slice(0, pair.indexOf('='));
    const device = pair.slice(pair.indexOf('=') + 1);
    expect(name).toBe('__Host-prb_device');
    expect(device).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(attributes).toEqual(expect.arrayContaining(['Path=/', 'Secure']));
    expect(attributes.filter((a) => a.toLowerCase().startsWith('domain'))).toEqual([]);
    expect(text).toBe(
      `__Host-prb_device=${device}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`,
    );

    // (c) The old name is not read: a new device cookie, with another value.
    const old = await app.post(REQUEST, sms('9876530011'), '203.0.113.31', `prb_device=${device}`);
    expectAccepted(old);
    const again = old.headers['set-cookie'] as unknown as string[] | undefined;
    expect(again).toHaveLength(1);
    expect(again?.[0]).toMatch(/^__Host-prb_device=[A-Za-z0-9_-]{43}; /);
    expect(again?.[0]).not.toContain(device);
  });
});
