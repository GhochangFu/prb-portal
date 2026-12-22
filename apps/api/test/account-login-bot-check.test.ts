// The bot check of the login (owner answer Q16): the action login, with the free limits of the
// other actions (10 for each IP address and 5 for each device in 600 s). Above a limit, a login
// needs a solution of a challenge for login, else 428 bot_check_required. A refused login takes no
// try of the lock, runs no hash and gives the same answer for each login text.
import { DEVICE_COOKIE, solveChallenge } from '@prb/bot-check';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  CHALLENGE,
  IPA,
  IPB,
  P1,
  P2,
  SESSION,
  countingHasher,
  eventsOf,
  expectError,
  sessionCookiesOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  DEVICE_SET_COOKIE,
} from './account-world.js';

const world = useAccountWorld();

// The defaults of the bot check (owner answer Q4).
const DEFAULTS = { BOT_CHECK_IP_FREE: '10', BOT_CHECK_DEVICE_FREE: '5' };

interface Issued {
  challenge: string;
}

function loginOf(
  app: ApiApp,
  body: Record<string, unknown>,
  options: { ip?: string; cookie?: string } = {},
): Promise<request.Response> {
  return app.send('post', SESSION, { body, ...options });
}

// A solved challenge of the action (from the challenge route of the candidate group).
async function solutionOf(app: ApiApp, action: string): Promise<Record<string, string>> {
  const res = await app.send('post', CHALLENGE, { body: { action } });
  expect(res.status).toBe(200);
  const { challenge } = res.body as Issued;
  return { challenge, nonce: solveChallenge(challenge) };
}

// The fields of each login counter (the lock state).
async function lockState(w: AccountWorld): Promise<Record<string, Record<string, string>>> {
  const state: Record<string, Record<string, string>> = {};
  for (const key of await w.keys('login:lim:*')) state[key] = await w.redis.hgetall(key);
  return state;
}

function deviceOf(res: request.Response): string {
  const match = setCookiesOf(res)
    .map((text) => DEVICE_SET_COOKIE.exec(text))
    .find((found) => found !== null);
  if (match?.[1] === undefined) throw new Error('no device cookie');
  return match[1];
}

describe('the bot check of the login', () => {
  it('TC-R1-06-102 (a) the 11th login of an IP address needs a solution for login', async () => {
    const w = world();
    await w.seedA1();
    w.configure(DEFAULTS);
    const calls = { hash: 0, verify: 0 };
    const c = await w.c({ hasher: countingHasher(calls) });

    // 10 logins with no challenge: wrong and right passwords (no lock).
    const passwords = [P2, P2, P1, P2, P2, P1, P2, P2, P1, P2];
    for (const password of passwords) {
      const res = await loginOf(c, { login: '9876500001', password });
      expect(res.status).toBe(password === P1 ? 200 : 401);
    }
    expect(calls.verify).toBe(10);
    const state = await lockState(w);
    // R1-46: 1 account key and 1 pair key, each with the count 1, for each of the 2 layers of
    // R1-72 (the login text and the account).
    expect(Object.values(state).map((fields) => fields.count)).toEqual(['1', '1', '1', '1']);

    // The 11th without botCheck: 428, no try, no hash.
    const refused = await loginOf(c, { login: '9876500001', password: P1 });
    expectError(refused, 428, 'bot_check_required');
    expect(sessionCookiesOf(refused)).toEqual([]);
    expect(calls.verify).toBe(10);
    expect(await lockState(w)).toEqual(state);
    const required = eventsOf(c, 'bot_check_required');
    expect(required).toHaveLength(1);
    expect(required[0]).toMatchObject({ action: 'login', ip: IPA });

    // A solution of a challenge for another action: 428.
    const other = await loginOf(c, {
      login: '9876500001',
      password: P1,
      botCheck: await solutionOf(c, 'otp_request'),
    });
    expectError(other, 428, 'bot_check_required');
    expect(calls.verify).toBe(10);
    expect(await lockState(w)).toEqual(state);
    expect(eventsOf(c, 'bot_check_failed')).toHaveLength(1);

    // A solution of a challenge for login: the normal answer.
    const solved = await loginOf(c, {
      login: '9876500001',
      password: P1,
      botCheck: await solutionOf(c, 'login'),
    });
    expect(solved.status).toBe(200);
    expect(sessionCookiesOf(solved)).toHaveLength(1);
    expect(calls.verify).toBe(11);
  });

  it('TC-R1-06-102 (b) the 6th login of a device needs a solution', async () => {
    const w = world();
    await w.seedA1();
    w.configure(DEFAULTS);
    const c = await w.c();
    // The device cookie comes from an answer of the window before, so that the login that gives it
    // does not count in the window of the test.
    w.at(-600);
    const first = await loginOf(c, { login: '9876500009', password: P2 }, { ip: IPB });
    expectError(first, 401, 'unauthorized');
    const cookie = `${DEVICE_COOKIE}=${deviceOf(first)}`;

    w.at(0);
    for (let i = 0; i < 6; i += 1) {
      const res = await loginOf(
        c,
        { login: '9876500001', password: P1 },
        { ip: `203.0.113.${String(20 + i)}`, cookie },
      );
      if (i < 5) {
        expect(res.status).toBe(200);
        // A known device gets no new device cookie.
        expect(setCookiesOf(res).filter((text) => text.startsWith(`${DEVICE_COOKIE}=`))).toEqual(
          [],
        );
      } else {
        expectError(res, 428, 'bot_check_required');
      }
    }
  });

  it('TC-R1-06-102 (c) the 428 is the same for a known and an unknown login text', async () => {
    const w = world();
    await w.seedA1();
    w.configure(DEFAULTS);
    const c = await w.c();
    // 10 logins with 10 login texts (no lock).
    for (let i = 0; i < 10; i += 1) {
      const login = String(9876500010 + i);
      expect((await loginOf(c, { login, password: P2 })).status).toBe(401);
    }
    const known = await loginOf(c, { login: '9876500001', password: P1 });
    const unknown = await loginOf(c, { login: '9876500003', password: P1 });
    for (const res of [known, unknown]) {
      expectError(res, 428, 'bot_check_required');
      expect(setCookiesOf(res)).toEqual([expect.stringMatching(DEVICE_SET_COOKIE)]);
    }
    expect(Object.keys(known.headers).sort()).toEqual(Object.keys(unknown.headers).sort());
    expect(known.text.replace(/"requestId":"[^"]*"/, '')).toBe(
      unknown.text.replace(/"requestId":"[^"]*"/, ''),
    );
  });

  it('TC-R1-06-122 (API) the device cookie is __Host-prb_device, with Path=/ and Secure and no Domain', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const login = { login: '9876500001', password: P1 };
    // The cookies of the answer that are not the session cookie or the trust cookie (R1-70).
    const deviceCookies = (res: request.Response): string[] =>
      setCookiesOf(res).filter(
        (text) => !text.startsWith('__Host-prb_session=') && !text.startsWith('__Host-prb_trust='),
      );

    // (b) No device cookie: the answer sets the device cookie with the prefix __Host-.
    const first = await loginOf(c, login);
    expect(first.status).toBe(200);
    expect(DEVICE_COOKIE).toBe('__Host-prb_device');
    const devices = deviceCookies(first);
    expect(devices).toHaveLength(1);
    const text = devices[0] ?? '';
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
    const old = await loginOf(c, login, { cookie: `prb_device=${device}` });
    expect(old.status).toBe(200);
    const again = deviceCookies(old);
    expect(again).toHaveLength(1);
    expect(again[0]).toMatch(/^__Host-prb_device=[A-Za-z0-9_-]{43}; /);
    expect(again[0]).not.toContain(device);
  });
});
