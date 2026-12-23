// The recent second factor of the contact change requests (R1-105, reading 4): the create and the
// cancel need a second factor of the session of less than 300 s before. The renew route takes a new
// TOTP code, with the limit of the second factor of R1-46. A session rotation does not renew it.
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { staffAccountSubject } from '../src/staff/session/attempts.store.js';
import {
  CANDIDATE_PAGE,
  CONTACT_REQUESTS,
  FIND,
  T0,
  atSeconds,
  create,
  createBody,
  stateOf,
  useContactAdminWorld,
  type Seeded,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import {
  SESSION_SET_COOKIE,
  STAFF_COOKIE,
  code,
  expectError,
  expectNoSecret,
  stepOf,
  tokenIn,
} from './staff-world.js';

const world = useContactAdminWorld();

const RENEW = '/admin/v1/session/second-factor/renew';
const PASSWORD = '/admin/v1/me/password';
const FACTOR_SECONDS = 300;

const stepAt = (seconds: number): number => stepOf(T0 + seconds * 1000);
const cookieFor = (token: string): string => `${STAFF_COOKIE}=${token}`;

function secretOf(seeded: Seeded): string {
  if (seeded.totpSecret === null) throw new Error('no 2FA');
  return seeded.totpSecret;
}

function renew(m: StaffApiApp, cookie: string, body: unknown): Promise<request.Response> {
  return m.send('post', RENEW, { cookie, body });
}

// A code of 6 digits that is not a code of the steps around the time.
function wrongCode(seeded: Seeded, seconds: number): string {
  const step = stepAt(seconds);
  const right = [-1, 0, 1].map((offset) => code(secretOf(seeded), step + offset));
  const wrong = ['000000', '000001', '000002', '000003'].find((text) => !right.includes(text));
  if (wrong === undefined) throw new Error('no wrong code');
  return wrong;
}

describe('the recent second factor of the contact change requests', () => {
  it('TC-R1-105-14 the create needs a second factor of less than 300 s before, and the renew gives a new one', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    const subject = staffAccountSubject(seeded.account.id);
    const failures = async () => (await m.runtime().secondFactorTries.state(subject)).failures;
    const second = createBody(a2.id, 'mobile', { newMobile: '9876522222' });

    // The code of the sign-in in its own step: a code is valid 1 time.
    const used = code(secretOf(seeded), stepAt(0));
    expectError(await renew(m, cookie, { code: used }), 401, 'second_factor_invalid');
    expect(await failures()).toBe(1);

    atSeconds(w, FACTOR_SECONDS - 0.001);
    const first = await create(m, cookie, createBody(a1.id, 'mobile'));
    expect(first.status, first.text).toBe(201);

    atSeconds(w, FACTOR_SECONDS);
    const before = await stateOf(w);
    expectError(await create(m, cookie, second), 403, 'second_factor_required');
    // The refusal comes before each read: also for a candidate that is not there.
    expectError(
      await create(m, cookie, { ...second, candidateId: seeded.account.id }),
      403,
      'second_factor_required',
    );
    expect(await stateOf(w)).toEqual(before);

    // The code of the sign-in must not be a code of now by chance.
    const now = stepAt(FACTOR_SECONDS);
    const codesOfNow = [-1, 0, 1].map((offset) => code(secretOf(seeded), now + offset));
    const old = codesOfNow.includes(used) ? wrongCode(seeded, FACTOR_SECONDS) : used;
    let count = await failures();
    for (const bad of [wrongCode(seeded, FACTOR_SECONDS), old]) {
      expectError(await renew(m, cookie, { code: bad }), 401, 'second_factor_invalid');
      count += 1;
      expect(await failures()).toBe(count);
      expectError(await create(m, cookie, second), 403, 'second_factor_required');
    }
    const refused = await w.auditEvents('staff.second_factor_failed');
    expect(refused).toHaveLength(3);
    expect(refused[2]).toMatchObject({
      actor_id: seeded.account.id,
      actor_role: 'prb_admin',
      object_type: 'staff_account',
      object_id: seeded.account.id,
    });
    expect((await stateOf(w)).requests).toEqual(before.requests);

    // The body: exactly the 6 digits.
    const right = code(secretOf(seeded), now);
    for (const body of [{}, { code: '12345' }, { code: 123456 }, { code: right, x: 1 }]) {
      expectError(await renew(m, cookie, body), 400, 'bad_request');
    }
    expect(await failures()).toBe(count);

    const done = await renew(m, cookie, { code: right });
    expect(done.status, done.text).toBe(204);
    expect(done.headers['set-cookie']).toBeUndefined();
    expect(await failures()).toBe(0);
    const events = await w.auditEvents('staff.second_factor_renewed');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: seeded.account.id,
      object_type: 'staff_account',
      object_id: seeded.account.id,
    });
    const made = await create(m, cookie, second);
    expect(made.status, made.text).toBe(201);

    const token = cookie.slice(cookie.indexOf('=') + 1);
    expectNoSecret(JSON.stringify([refused, events]), [token, used, right]);
    expect(m.logs.text).not.toContain(token);
  });

  it('TC-R1-105-14 (second run) a change of the own password does not renew the second factor', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'PA1');
    atSeconds(w, 290);
    const changed = await m.send('put', PASSWORD, {
      cookie,
      body: { currentPassword: seeded.password, newPassword: testPassword('staff') },
    });
    expect(changed.status, changed.text).toBe(204);
    const token = tokenIn(changed, SESSION_SET_COOKIE);
    if (token === undefined) throw new Error('no new session');
    atSeconds(w, 301);
    const before = await stateOf(w);
    const res = await create(m, cookieFor(token), createBody(a1.id, 'mobile'));
    expectError(res, 403, 'second_factor_required');
    expect(await stateOf(w)).toEqual(before);
  });

  it('TC-R1-105-14 (third run) the cancel needs it too, and the finder and the reads do not', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const [id = ''] = await w.seedRequests(seeded.account.id, [a1.id]);
    const path = `${CONTACT_REQUESTS}/${id}`;
    const cancel = () =>
      m.send('post', `${path}/cancel`, { cookie, body: { reason: 'Proof is not real' } });
    atSeconds(w, 301);
    const before = await stateOf(w);
    expectError(await cancel(), 403, 'second_factor_required');
    expect(await stateOf(w)).toEqual(before);
    expect((await w.requests())[0]?.state).toBe('waiting');

    const find = { kind: 'mobile', value: '9876500001' };
    const reads = [
      await m.send('get', CONTACT_REQUESTS, { cookie }),
      await m.send('get', path, { cookie }),
      await m.send('get', `${CANDIDATE_PAGE}/${a1.id}`, { cookie }),
    ];
    expect(reads.map((res) => res.status)).toEqual([200, 200, 200]);
    const found = await m.send('post', FIND, { cookie, body: find });
    expect(found.status, found.text).toBe(200);

    expect((await renew(m, cookie, { code: code(secretOf(seeded), stepAt(301)) })).status).toBe(
      204,
    );
    expect((await cancel()).status).toBe(204);
  });

  it('TC-R1-105-14 an error of the store refuses the create and the cancel, and changes nothing', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const a2 = await w.candidate('A2');
    const m = await w.admin();
    const { seeded, cookie } = await w.signedIn(m, 'SA1');
    const [id = ''] = await w.seedRequests(seeded.account.id, [a1.id]);
    const before = await stateOf(w);
    const spy = vi
      .spyOn(m.runtime().recentFactor, 'isRecent')
      .mockRejectedValue(new Error('redis down'));
    const answers = [
      await create(m, cookie, createBody(a2.id, 'mobile')),
      await m.send('post', `${CONTACT_REQUESTS}/${id}/cancel`, {
        cookie,
        body: { reason: 'Proof is not real' },
      }),
    ];
    spy.mockRestore();
    for (const res of answers) expect(res.status).toBe(500);
    expect(await stateOf(w)).toEqual(before);
  });
});
