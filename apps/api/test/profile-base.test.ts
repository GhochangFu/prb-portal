// The shared HTTP base of the candidate profile (R1-12, support tests of Tasks 10 to 13): the
// Origin rule comes before the session check (planner decision P8), and the JSON body limit of the
// candidate group.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  expectError,
  IPA,
  ORIGIN,
  P1,
  SESSION,
  UA,
  useAccountWorld,
  type ApiApp,
} from './account-world.js';

const CONTACT_OTP = '/candidate/v1/account/contact-change/otp';
const EVIL = 'https://evil.example.test';
const LIMIT = 16384;

const world = useAccountWorld();

// A JSON body of exactly `bytes` bytes: a login body, filled with white space.
function jsonOf(bytes: number): string {
  const text = JSON.stringify({ login: '9876500009', password: P1 });
  expect(Buffer.byteLength(text)).toBeLessThan(bytes);
  const body = `${text}${' '.repeat(bytes - Buffer.byteLength(text))}`;
  expect(Buffer.byteLength(body)).toBe(bytes);
  return body;
}

// POST /candidate/v1/session with the raw JSON text, from the portal.
function postSession(c: ApiApp, body: string): Promise<request.Response> {
  return request(c.server)
    .post(SESSION)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA)
    .set('Origin', ORIGIN)
    .set('Content-Type', 'application/json')
    .send(body);
}

describe('the HTTP base of the profile', () => {
  it('R1-12 base: a change from another site with no session gives 403', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const body = { channel: 'sms', target: 'old', newValue: '9876500003' };

    // No cookie and another Origin: 403 before the session check.
    const evil = await c.send('post', CONTACT_OTP, { body, origin: EVIL });
    expectError(evil, 403, 'forbidden');
    // No cookie and the Origin of the portal: 401.
    const noSession = await c.send('post', CONTACT_OTP, { body });
    expectError(noSession, 401, 'unauthorized');

    // K1 and another Origin: 403, and the idle end of the session in Redis does not move.
    const k1 = await w.login(c, '9876500001', P1);
    w.at(60);
    const before = await w.dump();
    const withSession = await c.send('post', CONTACT_OTP, { body, cookie: k1, origin: EVIL });
    expectError(withSession, 403, 'forbidden');
    expect(await w.dump()).toBe(before);
  });

  it('R1-12 base: a JSON body of 16385 bytes gives 413', async () => {
    const w = world();
    const c = await w.c();
    const big = await postSession(c, jsonOf(LIMIT + 1));
    expectError(big, 413, 'payload_too_large');
    // A body of 16384 bytes passes the body parser: the login is wrong (no account), not too large.
    const fit = await postSession(c, jsonOf(LIMIT));
    expect(fit.status).not.toBe(413);
    expectError(fit, 401, 'unauthorized');
  });
});
