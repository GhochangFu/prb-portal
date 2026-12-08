// The bot check of the registration start (R1-06, design 16.1, owner decision 2026-12-08, owner
// answer Q4): the action registration, 10 starts for each IP address and 5 for each device in 600 s
// with no challenge. Above a free limit, a start needs a solution of a challenge for registration,
// else 428 bot_check_required, and the token is not consumed. The counters are for each action, in
// fixed windows, and count the address of the last proxy.
import { createHmac } from 'node:crypto';
import { solveChallenge } from '@prb/bot-check';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  ACC,
  CHALLENGE,
  IPA,
  IPB,
  OTP_REQUEST,
  T0,
  eventsOf,
  expectError,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { ANANYA, REG_START, draftKeys } from './registration-helpers.js';

const world = useAccountWorld();

// The defaults of the bot check (owner answer Q4).
const DEFAULTS = {
  BOT_CHECK_IP_FREE: '10',
  BOT_CHECK_DEVICE_FREE: '5',
  BOT_CHECK_DIFFICULTY_BITS: '18',
};
const DEVICE_SET_COOKIE =
  /^prb_device=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000$/;

interface Issued {
  challenge: string;
  difficultyBits: number;
  expiresInSeconds: number;
}

function startOf(
  app: ApiApp,
  body: Record<string, unknown>,
  options: { ip?: string; cookie?: string } = {},
): Promise<request.Response> {
  return app.send('post', REG_START, { body, ...options });
}

// A start body for the mobile number and the token.
function startBody(mobile: string, verificationToken: string): Record<string, unknown> {
  return { ...ANANYA, mobile, verificationToken };
}

function otpBody(recipient: string): Record<string, unknown> {
  return { purpose: 'registration', channel: 'sms', recipient };
}

function deviceOf(res: request.Response): string {
  const match = setCookiesOf(res)
    .map((text) => DEVICE_SET_COOKIE.exec(text))
    .find((found) => found !== null);
  if (match?.[1] === undefined) throw new Error('no device cookie');
  return match[1];
}

// A challenge of the challenge route of C, with the checks of the form of TC-R1-06-30.
async function challengeOf(w: AccountWorld, app: ApiApp, action: string): Promise<string> {
  const res = await app.send('post', CHALLENGE, { body: { action } });
  expect(res.status).toBe(200);
  const body = res.body as Issued;
  expect(Object.keys(body).sort()).toEqual(['challenge', 'difficultyBits', 'expiresInSeconds']);
  expect(body.difficultyBits).toBe(18);
  expect(body.expiresInSeconds).toBe(300);
  const [payload = '', signature = '', ...rest] = body.challenge.split('.');
  expect(rest).toEqual([]);
  expect(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))).toStrictEqual({
    v: 1,
    id: expect.stringMatching(UUID_V4) as unknown,
    action,
    exp: w.now().getTime() / 1000 + 300,
    bits: 18,
  });
  expect(signature).toBe(
    createHmac('sha256', w.env.BOT_CHECK_HMAC_KEY ?? '')
      .update(`bot-check:v1:${payload}`)
      .digest('base64url'),
  );
  return body.challenge;
}

async function solutionOf(
  w: AccountWorld,
  app: ApiApp,
  action: string,
): Promise<Record<string, string>> {
  const challenge = await challengeOf(w, app, action);
  return { challenge, nonce: solveChallenge(challenge) };
}

describe('the bot check of the registration start', () => {
  it('TC-R1-06-38 the 11th registration start of an IP address and the 6th of a device need a solution', async () => {
    const w = world();
    w.configure(DEFAULTS);
    const c = await w.c();
    const o = await w.o();
    // D2 comes from an answer of O in the window before (pre-flight ruling S3), so that the
    // request that gives D2 does not count in the window of the test.
    w.at(-600);
    const first = await o.send('post', OTP_REQUEST, {
      body: otpBody('9876540099'),
      ip: '203.0.113.19',
    });
    expect(first.text).toBe(ACC);
    const d2 = deviceOf(first);

    w.at(0);
    const mobiles = Array.from({ length: 17 }, (_, i) => String(9876540000 + i));
    const tokens: string[] = [];
    for (const mobile of mobiles) {
      tokens.push(await w.tok('registration', 'sms', mobile, { direct: true }));
    }
    const body = (i: number) => startBody(mobiles[i] ?? '', tokens[i] ?? '');

    // (a) From IPA: starts 1 to 10 need no solution.
    for (let i = 0; i < 10; i += 1) {
      const res = await startOf(c, body(i), { ip: IPA });
      expect(res.status, `start ${String(i + 1)}`).toBe(201);
    }
    expect(await draftKeys(w)).toHaveLength(10);

    // T_11 without botCheck: 428, and T_11 is not consumed (it starts a draft below).
    const refused = await startOf(c, body(10), { ip: IPA });
    expectError(refused, 428, 'bot_check_required');
    const required = eventsOf(c, 'bot_check_required');
    expect(required).toHaveLength(1);
    expect(required[0]).toMatchObject({
      action: 'registration',
      ip: IPA,
      requestId: refused.headers['x-request-id'],
    });

    // A solution of a challenge for otp_request: 428.
    const other = await startOf(
      c,
      { ...body(10), botCheck: await solutionOf(w, c, 'otp_request') },
      { ip: IPA },
    );
    expectError(other, 428, 'bot_check_required');
    expect(eventsOf(c, 'bot_check_failed')).toHaveLength(1);
    expect(await draftKeys(w)).toHaveLength(10);

    // A solution of a challenge for registration: 201.
    const solved = await startOf(
      c,
      { ...body(10), botCheck: await solutionOf(w, c, 'registration') },
      { ip: IPA },
    );
    expect(solved.status).toBe(201);
    expect(await draftKeys(w)).toHaveLength(11);

    // (b) With the device cookie D2, from 6 other addresses: starts 1 to 5 give 201, the 6th 428.
    const cookie = `prb_device=${d2}`;
    for (let i = 0; i < 6; i += 1) {
      const res = await startOf(c, body(11 + i), {
        ip: `203.0.113.${String(20 + i)}`,
        cookie,
      });
      if (i < 5) {
        expect(res.status, `device start ${String(i + 1)}`).toBe(201);
        // A known device gets no new device cookie.
        expect(setCookiesOf(res)).toEqual([]);
      } else {
        expectError(res, 428, 'bot_check_required');
      }
    }
    expect(await draftKeys(w)).toHaveLength(16);
    // No log line has a device ID or a token.
    for (const secret of [d2, ...tokens]) expect(c.logs.text).not.toContain(secret);
  });

  it('TC-R1-06-39 fixed windows, a counter for each action, and the address of the last proxy', async () => {
    const w = world();
    w.configure(DEFAULTS);
    const c = await w.c();
    const o = await w.o();
    const answers: request.Response[] = [];
    let next = 9876550000;
    const otpRequest = async (ip: string): Promise<request.Response> => {
      const res = await o.send('post', OTP_REQUEST, { body: otpBody(String(next)), ip });
      next += 1;
      answers.push(res);
      return res;
    };

    // (a) On O from IPA: 10 requests at T0+589 to T0+598, 1 at T0+599 (the same window) and 1 at
    // T0+600 (a new window).
    expect(T0 % 600_000).toBe(0);
    for (let s = 589; s <= 598; s += 1) {
      w.at(s);
      expect((await otpRequest(IPA)).text).toBe(ACC);
    }
    w.at(599);
    expectError(await otpRequest(IPA), 428, 'bot_check_required');
    w.at(600);
    const fresh = await otpRequest(IPA);
    expect(fresh.status).toBe(202);
    expect(fresh.text).toBe(ACC);

    // (b) From IPB: 10 OTP requests on O, then 1 registration start on C with no solution.
    for (let i = 0; i < 10; i += 1) expect((await otpRequest(IPB)).text).toBe(ACC);
    const token = await w.tok('registration', 'sms', '9876550099', { direct: true });
    const start = await startOf(c, startBody('9876550099', token), { ip: IPB });
    expect(start.status).toBe(201);

    // (c) 11 requests with X-Forwarded-For: <v>, 203.0.113.9 and a new <v> each time: the counted
    // address is the address of the last proxy.
    const values = [
      ...Array.from({ length: 10 }, (_, i) => `1.1.1.${String(i + 1)}`),
      "'; DROP TABLE x;--",
    ];
    for (const [i, value] of values.entries()) {
      const res = await otpRequest(`${value}, 203.0.113.9`);
      if (i < 10) expect(res.text).toBe(ACC);
      else expectError(res, 428, 'bot_check_required');
    }
    expect(answers.map((res) => res.status)).not.toContain(500);
  });
});
