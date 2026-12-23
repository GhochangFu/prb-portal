// The access to the contact change requests of the admin group (R1-105): the create, the list, the
// read of 1 request and the cancel need a full staff session and the permission of the route, and
// no route of the group shows or takes a code of a candidate.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  CANDIDATE_PAGE,
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  codeOf,
  create,
  createBody,
  stateOf,
  useContactAdminWorld,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';
import { PERSON_1, sendCodes } from './contact-request-world.js';
import { routesOf } from './helpers.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SESSION,
  STAFF_COOKIE,
  expectError,
  expectNoSecret,
  tokenIn,
  type Row,
  type SendOptions,
} from './staff-world.js';

const world = useContactAdminWorld();
const HEX_64 = /[0-9a-f]{64}/i;
const CANCEL_REASON = 'Proof is not real';

const pathOf = (id: string): string => `${CONTACT_REQUESTS}/${id}`;
const tokenOf = (cookie: string): string => cookie.slice(cookie.indexOf('=') + 1);

// RM of PA1, made with the create route at the time of the clock.
async function openRM(
  w: ContactAdminWorld,
  m: StaffApiApp,
): Promise<{ id: string; accountId: string; pa1: string; res: request.Response }> {
  const a1 = await w.candidate('A1');
  const { cookie } = await w.signedIn(m, 'PA1');
  const res = await create(m, cookie, createBody(a1.id, 'mobile'));
  expect(res.status, res.text).toBe(201);
  return { id: (res.body as { id: string }).id, accountId: a1.id, pa1: cookie, res };
}

describe('the access to the contact change requests', () => {
  it('TC-R1-105-10 each route needs a full staff session in the cookie', async () => {
    const w = world();
    const m = await w.admin();
    const { id } = await openRM(w, m);
    const a2 = await w.candidate('A2');
    const pa2 = await w.staff('PA2');
    const step1 = await m.send('post', SESSION, {
      body: { email: pa2.account.email, password: pa2.password },
    });
    expect(step1.status).toBe(200);
    const pending = tokenIn(step1, PENDING_SET_COOKIE) ?? '';
    const sa1 = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const candidate = await w.login(c, '9876500001', CANDIDATE_PASSWORD);

    const callers: [string, SendOptions][] = [
      ['no cookie', {}],
      ['the pending cookie', { cookie: `${PENDING_COOKIE}=${pending}` }],
      ['the pending token as a session', { cookie: `${STAFF_COOKIE}=${pending}` }],
      ['the cookie of A1', { cookie: candidate }],
      ['the token of A1 as a staff session', { cookie: `${STAFF_COOKIE}=${tokenOf(candidate)}` }],
      [
        'the token in Authorization',
        { headers: { Authorization: `Bearer ${tokenOf(sa1.cookie)}` } },
      ],
    ];
    const before = await stateOf(w);
    for (const [name, options] of callers) {
      const answers = [
        await m.send('post', CONTACT_REQUESTS, {
          ...options,
          body: createBody(a2.id, 'mobile', { newMobile: '9876522222' }),
        }),
        await m.send('get', CONTACT_REQUESTS, options),
        await m.send('get', pathOf(id), options),
        await m.send('post', `${pathOf(id)}/cancel`, {
          ...options,
          body: { reason: CANCEL_REASON },
        }),
      ];
      expect(answers.map(codeOf), name).toEqual(answers.map(() => [401, 'unauthorized']));
    }
    expect(await stateOf(w)).toEqual(before);
    // The session of A1 stays valid.
    const own = await c.send('get', '/candidate/v1/account', { cookie: candidate });
    expect(own.status).toBe(200);
  });

  it('TC-R1-105-12 only a super admin reads the list and 1 request, and cancels', async () => {
    const w = world();
    const m = await w.admin();
    const { id, pa1 } = await openRM(w, m);
    const pa2 = await w.signedIn(m, 'PA2');
    const pu1 = await w.signedIn(m, 'PU1');
    const sa1 = await w.signedIn(m, 'SA1');
    const calls = async (cookie: string): Promise<request.Response[]> => [
      await m.send('get', CONTACT_REQUESTS, { cookie }),
      await m.send('get', pathOf(id), { cookie }),
      await m.send('post', `${pathOf(id)}/cancel`, { cookie, body: { reason: CANCEL_REASON } }),
    ];
    const before = await stateOf(w);
    for (const cookie of [pa1, pa2.cookie, pu1.cookie]) {
      for (const res of await calls(cookie)) expectError(res, 403, 'forbidden');
      // The answer is the same for an ID that is not there.
      expectError(await m.send('get', pathOf(randomUUID()), { cookie }), 403, 'forbidden');
    }
    expect(await stateOf(w)).toEqual(before);
    expect((await w.requests())[0]?.state).toBe('waiting');
    expect((await calls(sa1.cookie)).map((res) => res.status)).toEqual([200, 200, 204]);
    expect((await w.requests())[0]?.state).toBe('cancelled');
  });

  it('TC-R1-105-32 no answer, row or audit event of the staff has a code, and no route takes one', async () => {
    const w = world();
    const m = await w.admin();
    const { id, accountId, pa1, res: created } = await openRM(w, m);
    const sa1 = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const { mobileCode, emailCode } = await sendCodes(w, c, PERSON_1);

    const list = await m.send('get', CONTACT_REQUESTS, { cookie: sa1.cookie });
    const read = await m.send('get', pathOf(id), { cookie: sa1.cookie });
    const page = await m.send('get', `${CANDIDATE_PAGE}/${accountId}`, { cookie: pa1 });
    expect([list.status, read.status, page.status]).toEqual([200, 200, 200]);
    // The values that an audit row records (its own hash chain is not a value).
    const valuesOf = (row: Row): unknown => [row.old_value, row.new_value, row.reason];
    const texts = [
      ...[created, list, read, page].map((res) => res.text),
      JSON.stringify(await w.requests()),
      JSON.stringify((await w.auditEvents()).map(valuesOf)),
      JSON.stringify(
        (await w.auditChanges('contact_request')).map((row) => [row.old_row, row.new_row]),
      ),
      m.logs.text,
    ];
    for (const text of texts) {
      expectNoSecret(text, [mobileCode, emailCode]);
      expect(text).not.toMatch(HEX_64);
    }

    // The 2 codes in an extra key of each write route: 400, and nothing changes.
    const before = await stateOf(w);
    for (const extra of [{ mobileCode }, { emailCode }]) {
      expectError(
        await create(m, pa1, createBody(accountId, 'mobile', { replaces: id, ...extra })),
        400,
        'bad_request',
      );
      const cancel = await m.send('post', `${pathOf(id)}/cancel`, {
        cookie: sa1.cookie,
        body: { reason: CANCEL_REASON, ...extra },
      });
      expectError(cancel, 400, 'bad_request');
    }
    expect(await stateOf(w)).toEqual(before);
    // No path of the group has a code of a candidate (the name of a path parameter is not a part of
    // the path). The 2 paths below are for the own password and the authenticator app of the staff.
    const paths = routesOf(m.app).map((route) => route.replace(/:[A-Za-z]+/g, ':'));
    expect(paths).toContain('POST /admin/v1/contact-requests/:/cancel');
    expect(paths.filter((path) => /code|otp/i.test(path))).toEqual([
      'POST /admin/v1/password-reset/otp',
      'POST /admin/v1/staff/:/totp-reset',
    ]);
  });
});
