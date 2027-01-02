// The checks across the routes of the candidate group (R1-06, design 16 "Each endpoint checks the
// login and the permission on the server"): deny by default with a fixed public list, no ID from
// the browser, and no reset token of a mobile number that the account no longer has (R1-05 O12).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT,
  CHALLENGE,
  IPA,
  ORIGIN,
  P1,
  P3,
  SESSION,
  UA,
  expectError,
  randomToken,
  sessionTokenOf,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
} from './account-world.js';
import {
  CONTACT_CHANGE,
  CONTACT_OTP,
  CONTACT_VERIFY,
  PASSWORD,
  REG_COMPLETE,
  REG_EMAIL,
  REG_START,
  RESET_COMPLETE,
  RESET_OTP,
  RESET_VERIFY,
  contactToken,
  sendOf,
} from './account-flows.js';
import { routesOf } from './helpers.js';
import { PUBLIC_ROUTES } from './public-routes.js';

const world = useAccountWorld();

// All routes of the candidate group: the public routes and the routes with a session. Pre-flight
// ruling S5: the list has 18 routes (10 + 8); a new route makes the test fail on purpose. R1-12
// adds the routes of the masters and of the profile.
const ALL_ROUTES = [
  ...PUBLIC_ROUTES,
  'GET /candidate/v1/session',
  'POST /candidate/v1/session/extend',
  'DELETE /candidate/v1/session',
  'GET /candidate/v1/account',
  'PUT /candidate/v1/account/password',
  'POST /candidate/v1/account/contact-change/otp',
  'POST /candidate/v1/account/contact-change/verify',
  'POST /candidate/v1/account/contact-change',
  // R1-105: the open contact change request of the account, and "This was not me".
  'GET /candidate/v1/account/contact-request',
  'POST /candidate/v1/account/contact-request/refuse',
  'GET /candidate/v1/masters/states',
  'GET /candidate/v1/masters/districts',
  'GET /candidate/v1/masters/districts/:code/police-stations',
  'GET /candidate/v1/profile',
  'PUT /candidate/v1/profile/personal',
  'PUT /candidate/v1/profile/address',
  'PUT /candidate/v1/profile/education',
  'PUT /candidate/v1/profile/languages',
  'PUT /candidate/v1/profile/aadhaar',
  // R1-13: the drive list; each method that changes data gives 404 after the guard (P9).
  'GET /candidate/v1/drives',
  'POST /candidate/v1/drives',
  'PUT /candidate/v1/drives',
  'PATCH /candidate/v1/drives',
  'DELETE /candidate/v1/drives',
  // R1-14: the application draft; PUT, PATCH and DELETE of the draft give 404 after the guard.
  'POST /candidate/v1/drives/:driveCode/application',
  'GET /candidate/v1/drives/:driveCode/application',
  'PUT /candidate/v1/drives/:driveCode/application',
  'PATCH /candidate/v1/drives/:driveCode/application',
  'DELETE /candidate/v1/drives/:driveCode/application',
  // R1-14: the save of a section; the other methods of a section give 404 after the guard.
  'GET /candidate/v1/drives/:driveCode/application/sections/:sectionId',
  'POST /candidate/v1/drives/:driveCode/application/sections/:sectionId',
  'PUT /candidate/v1/drives/:driveCode/application/sections/:sectionId',
  'PATCH /candidate/v1/drives/:driveCode/application/sections/:sectionId',
  'DELETE /candidate/v1/drives/:driveCode/application/sections/:sectionId',
  // R1-15: the upload link of a file of the draft, the confirm of an upload, and the read link.
  'POST /candidate/v1/drives/:driveCode/application/files',
  'POST /candidate/v1/drives/:driveCode/application/files/:uploadId/confirm',
  'GET /candidate/v1/drives/:driveCode/application/files/:slot/link',
  // R1-172: the documents of an earlier application: the list, the read link and the copy.
  'GET /candidate/v1/drives/:driveCode/application/earlier-documents',
  'GET /candidate/v1/drives/:driveCode/application/earlier-documents/:slot/link',
  'POST /candidate/v1/drives/:driveCode/application/earlier-documents/:slot/use',
  // R1-16: the final submit; the other methods of the submit path give 404 after the guard.
  'POST /candidate/v1/drives/:driveCode/application/submit',
  'GET /candidate/v1/drives/:driveCode/application/submit',
  'PUT /candidate/v1/drives/:driveCode/application/submit',
  'PATCH /candidate/v1/drives/:driveCode/application/submit',
  'DELETE /candidate/v1/drives/:driveCode/application/submit',
  // R1-60: the save of an upload declaration; the other methods give 404 after the guard.
  'GET /candidate/v1/drives/:driveCode/application/declarations/:declarationId',
  'POST /candidate/v1/drives/:driveCode/application/declarations/:declarationId',
  'PUT /candidate/v1/drives/:driveCode/application/declarations/:declarationId',
  'PATCH /candidate/v1/drives/:driveCode/application/declarations/:declarationId',
  'DELETE /candidate/v1/drives/:driveCode/application/declarations/:declarationId',
  // R1-153: the draft PDF: ask, state, open and confirm; the other methods give 404 after the guard.
  'POST /candidate/v1/drives/:driveCode/application/draft-pdf',
  'GET /candidate/v1/drives/:driveCode/application/draft-pdf',
  'PUT /candidate/v1/drives/:driveCode/application/draft-pdf',
  'PATCH /candidate/v1/drives/:driveCode/application/draft-pdf',
  'DELETE /candidate/v1/drives/:driveCode/application/draft-pdf',
  'GET /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId',
  'POST /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId',
  'PUT /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId',
  'PATCH /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId',
  'DELETE /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId',
  'POST /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/open',
  'GET /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/open',
  'PUT /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/open',
  'PATCH /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/open',
  'DELETE /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/open',
  'POST /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/confirm',
  'GET /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/confirm',
  'PUT /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/confirm',
  'PATCH /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/confirm',
  'DELETE /candidate/v1/drives/:driveCode/application/draft-pdf/:draftPdfId/confirm',
  // R1-17: the download of the application PDF; the other methods give 404 after the guard.
  'GET /candidate/v1/drives/:driveCode/application/pdf',
  'POST /candidate/v1/drives/:driveCode/application/pdf',
  'PUT /candidate/v1/drives/:driveCode/application/pdf',
  'PATCH /candidate/v1/drives/:driveCode/application/pdf',
  'DELETE /candidate/v1/drives/:driveCode/application/pdf',
  // R1-23: My applications; each method that changes data gives 404 after the guard.
  'GET /candidate/v1/applications',
  'POST /candidate/v1/applications',
  'PUT /candidate/v1/applications',
  'PATCH /candidate/v1/applications',
  'DELETE /candidate/v1/applications',
  // R1-22: the edit of a submitted application, its OTP and the check of the code; the other
  // methods give 404 after the guard.
  'GET /candidate/v1/drives/:driveCode/application/edit',
  'POST /candidate/v1/drives/:driveCode/application/edit',
  'PUT /candidate/v1/drives/:driveCode/application/edit',
  'PATCH /candidate/v1/drives/:driveCode/application/edit',
  'DELETE /candidate/v1/drives/:driveCode/application/edit',
  'POST /candidate/v1/drives/:driveCode/application/edit/otp',
  'GET /candidate/v1/drives/:driveCode/application/edit/otp',
  'PUT /candidate/v1/drives/:driveCode/application/edit/otp',
  'PATCH /candidate/v1/drives/:driveCode/application/edit/otp',
  'DELETE /candidate/v1/drives/:driveCode/application/edit/otp',
  'POST /candidate/v1/drives/:driveCode/application/edit/otp/verify',
  'GET /candidate/v1/drives/:driveCode/application/edit/otp/verify',
  'PUT /candidate/v1/drives/:driveCode/application/edit/otp/verify',
  'PATCH /candidate/v1/drives/:driveCode/application/edit/otp/verify',
  'DELETE /candidate/v1/drives/:driveCode/application/edit/otp/verify',
  // R1-85: the link and the confirm of a document in the edit window; the other methods give 404
  // after the guard.
  'POST /candidate/v1/drives/:driveCode/application/edit/files',
  'GET /candidate/v1/drives/:driveCode/application/edit/files',
  'PUT /candidate/v1/drives/:driveCode/application/edit/files',
  'PATCH /candidate/v1/drives/:driveCode/application/edit/files',
  'DELETE /candidate/v1/drives/:driveCode/application/edit/files',
  'POST /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
  'GET /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
  'PUT /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
  'PATCH /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
  'DELETE /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
  // R1-97: the other methods of the public list give 404 after the guard.
  'POST /candidate/v1/public/drives',
  'PUT /candidate/v1/public/drives',
  'PATCH /candidate/v1/public/drives',
  'DELETE /candidate/v1/public/drives',
  // R1-103: the same for the public advertisements.
  'POST /candidate/v1/public/advertisements',
  'PUT /candidate/v1/public/advertisements',
  'PATCH /candidate/v1/public/advertisements',
  'DELETE /candidate/v1/public/advertisements',
].sort();

type Method = 'get' | 'post' | 'put' | 'delete';

// The public routes of the candidate group that change data (not GET, HEAD or OPTIONS).
const PUBLIC_WRITE_ROUTES = PUBLIC_ROUTES.filter((route) => route.startsWith('POST '));

const EVIL = 'https://evil.example';

// A valid body for each route. The login of POST /session is right (A1 and P1), so that the route
// does not give 401 for a wrong password.
function validBodies(): Record<string, unknown> {
  const token = randomToken();
  return {
    [`POST ${CHALLENGE}`]: { action: 'registration' },
    [`POST ${REG_START}`]: {
      name: 'Ananya Mondal',
      dateOfBirth: '2003-08-14',
      mobile: '9876500003',
      verificationToken: token,
    },
    [`POST ${REG_EMAIL}`]: {
      registrationId: randomToken(),
      email: 'm9876500003@example.test',
      verificationToken: token,
    },
    [`POST ${REG_COMPLETE}`]: { registrationId: randomToken(), password: P3 },
    [`POST ${SESSION}`]: { login: '9876500001', password: P1 },
    [`POST ${RESET_OTP}`]: { login: '9876500001' },
    [`POST ${RESET_VERIFY}`]: { login: '9876500001', dateOfBirth: '2003-08-14', code: '482913' },
    [`POST ${RESET_COMPLETE}`]: {
      login: '9876500001',
      dateOfBirth: '2003-08-14',
      verificationToken: token,
      newPassword: P3,
    },
    'POST /candidate/v1/contact-request/codes': {
      registrationNo: 'WBPRB26R0000001',
      dateOfBirth: '2003-08-14',
    },
    'POST /candidate/v1/contact-request/complete': {
      registrationNo: 'WBPRB26R0000001',
      dateOfBirth: '2003-08-14',
      mobileCode: '482913',
      emailCode: '482913',
    },
    [`PUT ${PASSWORD}`]: { currentPassword: P1, newPassword: P3 },
    [`POST ${CONTACT_OTP}`]: { channel: 'sms', target: 'old', newValue: '9876500003' },
    [`POST ${CONTACT_VERIFY}`]: {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
      code: '482913',
    },
    [`POST ${CONTACT_CHANGE}`]: {
      channel: 'sms',
      newValue: '9876500003',
      oldToken: token,
      newToken: token,
    },
  };
}

// The rows of the accounts, ordered by the registration number.
async function accountRows(w: AccountWorld): Promise<Record<string, unknown>[]> {
  return w.central(async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select * from public.candidate_account order by registration_no',
    );
    return result.rows;
  });
}

// The stored hash of the account.
async function hashOf(w: AccountWorld, id: string): Promise<string | undefined> {
  return w.central(async (client) => {
    const result = await client.query<{ password_hash: string }>(
      'select password_hash from public.candidate_account where id = $1',
      [id],
    );
    return result.rows[0]?.password_hash;
  });
}

// A password_reset token for 9876500001 from the OTP service of the world, with the OTP request
// at the clock `at` (seconds after T0).
async function resetToken(w: AccountWorld, at: number): Promise<string> {
  w.at(at);
  return w.tok('password_reset', 'sms', '9876500001', { direct: true });
}

describe('the routes of the candidate group', () => {
  it('TC-R1-06-58 each route of the candidate group needs a session, except the fixed public list (regression guard)', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const m = await w.m();

    const routes = routesOf(c.app);
    expect(routes).toEqual(ALL_ROUTES);
    expect(routes).toHaveLength(128); // R1-172: 3 of the earlier documents
    // Only the Aadhaar route of the profile has aadhaar in its path, and it is not public (below).
    expect(routes.filter((route) => /aadhaar/i.test(route))).toEqual([
      'PUT /candidate/v1/profile/aadhaar',
    ]);
    // The admin group has no route of the candidate group (its routes: TC-R1-07-56).
    expect(routesOf(m.app).filter((route) => route.includes('/candidate/'))).toEqual([]);

    // Each route with a valid body and no cookie. Only the public routes do not give 401.
    const bodies = validBodies();
    const notUnauthorized: string[] = [];
    for (const route of routes) {
      const [method = '', path = ''] = route.split(' ');
      const body = bodies[route];
      // c.send has no PATCH (R1-13): the same headers through supertest.
      const res =
        method === 'PATCH'
          ? await request(c.server)
              .patch(path)
              .set('X-Forwarded-For', IPA)
              .set('User-Agent', UA)
              .set('Origin', ORIGIN)
          : await c.send(method.toLowerCase() as Method, path, {
              ...(body === undefined ? {} : { body }),
            });
      if (res.status === 401) {
        expectError(res, 401, 'unauthorized');
        expect(res.headers['set-cookie'], route).toBeUndefined();
      } else {
        notUnauthorized.push(route);
      }
    }
    expect(notUnauthorized.sort()).toEqual(PUBLIC_ROUTES);
  });

  it('TC-R1-06-108 a public route that changes data needs the Origin of the portal (login CSRF)', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    expect(PUBLIC_WRITE_ROUTES).toHaveLength(10);
    const bodies = validBodies();
    const rows = await accountRows(w);

    for (const route of PUBLIC_WRITE_ROUTES) {
      const path = route.split(' ')[1] ?? '';
      // (a) Another Origin and (b) no Origin: 403 forbidden before any work of the route. No
      // draft, no OTP state, no bot-check counter, no session and no cookie.
      for (const origin of [EVIL, null]) {
        const before = await w.dump();
        const res = await c.send('post', path, { body: bodies[route], origin });
        expectError(res, 403, 'forbidden');
        expect(setCookiesOf(res), route).toEqual([]);
        await w.idle();
        expect(await w.dump(), route).toBe(before);
      }
    }
    expect(await accountRows(w)).toEqual(rows);
    expect(w.fs.sent).toEqual([]);
    expect(w.fe.sent).toEqual([]);

    // (c) A form of another site (application/x-www-form-urlencoded) with the right password: 403
    // and no session cookie.
    const before = await w.dump();
    const form = new URLSearchParams({ login: '9876500001', password: P1 }).toString();
    const csrf = await request(c.server)
      .post(SESSION)
      .set('X-Forwarded-For', IPA)
      .set('User-Agent', UA)
      .set('Origin', EVIL)
      .type('form')
      .send(form);
    expectError(csrf, 403, 'forbidden');
    expect(setCookiesOf(csrf)).toEqual([]);
    expect(await w.dump()).toBe(before);
    expect(await w.keys('sess:*')).toEqual([]);

    // (d) The same login with the Origin of the portal gives a session.
    const login = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expect(login.status).toBe(200);
    expect(sessionTokenOf(login)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('TC-R1-06-111 each answer of the candidate group has Cache-Control no-store', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const login = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expect(login.status).toBe(200);
    // The session cookie of the login, as a Cookie header text.
    const cookie =
      setCookiesOf(login)
        .map((text) => text.split(';')[0] ?? '')
        .find((pair) => pair.includes('session=')) ?? '';
    expect(cookie).toMatch(/session=[A-Za-z0-9_-]{43}$/);

    // A success, an error of the body, 401, 403, 404 and 422, also before the route runs (the
    // guard, the Origin rule, no route).
    const answers: [string, request.Response, number][] = [
      ['login', login, 200],
      ['account', await c.send('get', ACCOUNT, { cookie }), 200],
      ['no cookie', await c.send('get', ACCOUNT), 401],
      ['bad body', await c.send('post', SESSION, { body: {} }), 400],
      [
        'wrong password',
        await c.send('post', SESSION, { body: { login: '9876500001', password: P3 } }),
        401,
      ],
      [
        'other Origin',
        await c.send('post', SESSION, {
          body: { login: '9876500001', password: P1 },
          origin: EVIL,
        }),
        403,
      ],
      ['no route', await c.send('get', '/candidate/v1/no-such-route', { cookie }), 404],
      [
        'current password wrong',
        await c.send('put', PASSWORD, { body: { currentPassword: P3, newPassword: P3 }, cookie }),
        422,
      ],
      ['log out', await c.send('delete', SESSION, { cookie }), 204],
    ];
    for (const [name, res, status] of answers) {
      expect(res.status, name).toBe(status);
      expect(res.headers['cache-control'], name).toBe('no-store');
    }
  });

  it('TC-R1-06-66 an ID from the browser has no effect (regression guard)', async () => {
    const w = world();
    await w.seedA1();
    const a2 = await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.idle();
    const rows = await accountRows(w);
    const sent = { sms: w.fs.sent.length, email: w.fe.sent.length };

    // (a) No route takes an account ID in the path.
    const a = await c.send('get', `${ACCOUNT}/${a2.id}`, { cookie: k1 });
    expectError(a, 404, 'not_found');
    // (b) and (c) A body with an account ID or a registration number is refused.
    const b = await c.send('post', CONTACT_OTP, {
      cookie: k1,
      body: { channel: 'sms', target: 'old', newValue: '9876500003', accountId: a2.id },
    });
    expectError(b, 400, 'bad_request');
    const cc = await c.send('put', PASSWORD, {
      cookie: k1,
      body: { currentPassword: P1, newPassword: P3, registrationNumber: 'WBPRB26R0000002' },
    });
    expectError(cc, 400, 'bad_request');

    await w.idle();
    expect(await accountRows(w)).toEqual(rows);
    expect({ sms: w.fs.sent.length, email: w.fe.sent.length }).toEqual(sent);
    for (const res of [a, b, cc]) {
      const text = `${JSON.stringify(res.headers)}\n${res.text}`;
      for (const value of ['9876500002', 'rahaman@example.test', 'SK. RAHAMAN']) {
        expect(text).not.toContain(value);
      }
    }
    // The session of K1 still works and shows A1.
    const view = await c.send('get', ACCOUNT, { cookie: k1 });
    expect(view.status).toBe(200);
    expect((view.body as { mobile: string }).mobile).toBe('9876500001');
  });

  it('TC-R1-06-72 a reset token of an old mobile number is refused (regression guard)', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    // T1 and T1b: 2 password_reset tokens for 9876500001, 61 s apart (the resend cooldown).
    const t1 = await resetToken(w, 0);
    const t1b = await resetToken(w, 61);

    // A1 changes its mobile number to 9876500004 (the routes of the contact change).
    w.at(62);
    const k1 = await w.login(c, '9876500001', P1);
    const sms = { channel: 'sms', newValue: '9876500004' } as const;
    const oldToken = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        ...sms,
        target: 'old',
        to: '9876500001',
      },
      () => {
        w.at(122);
      },
    );
    const newToken = await contactToken(
      w,
      sendOf(c),
      k1,
      { ...sms, target: 'new', to: '9876500004', oldToken },
      () => {
        w.at(123);
      },
    );
    const changed = await c.send('post', CONTACT_CHANGE, {
      cookie: k1,
      body: { channel: 'sms', newValue: '9876500004', oldToken, newToken },
    });
    expect(changed.status).toBe(204);
    expect(sessionTokenOf(changed)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = await hashOf(w, a1.id);
    const before = await w.auditCounts();

    // The 2 tokens are still valid tokens of 9876500001, but no account has that number now.
    const otp = w.otpService();
    const target = { purpose: 'password_reset', channel: 'sms', recipient: '9876500001' } as const;
    expect(await otp.checkVerification({ ...target, token: t1 })).toBe(true);
    expect(await otp.checkVerification({ ...target, token: t1b })).toBe(true);
    const byOldMobile = await c.send('post', RESET_COMPLETE, {
      body: {
        login: '9876500001',
        dateOfBirth: '2003-08-14',
        verificationToken: t1,
        newPassword: P3,
      },
    });
    expectError(byOldMobile, 422, 'verification_invalid');
    const byNumber = await c.send('post', RESET_COMPLETE, {
      body: {
        login: 'WBPRB26R0000001',
        dateOfBirth: '2003-08-14',
        verificationToken: t1b,
        newPassword: P3,
      },
    });
    expectError(byNumber, 422, 'verification_invalid');

    expect(await hashOf(w, a1.id)).toBe(hash);
    expect(await w.auditEvents('account.password_reset')).toEqual([]);
    expect(await w.auditCounts()).toEqual(before);
    // P3 is not the password of A1.
    const session = await c.send('post', SESSION, {
      body: { login: '9876500004', password: P3 },
    });
    expectError(session, 401, 'unauthorized');
  });
});
