// The full API flows of the staff accounts over HTTP (R1-07, owner scope: e2e is an API flow with
// no browser). The admin group M listens on a real port of 127.0.0.1, and each step is a fetch.
// The app uses the fake clock of the staff world, so that the TOTP codes come from the test.
import type { AddressInfo, Server } from 'node:net';
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { runStaffCli } from '@prb/staff';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { PH } from '../staff-probes.js';
import {
  CONSOLE_ORIGIN,
  D1,
  D2,
  ENROL,
  ENROL_VERIFY,
  IPA,
  ME,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SECOND_FACTOR,
  SEEDS,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  UA,
  code,
  expectNoSecret,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from '../staff-world.js';

const world = useStaffWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const PASSWORD_ROUTE = '/admin/v1/me/password';
const REASON = 'Order 12/2026';

interface Answer {
  status: number;
  body: unknown;
  text: string;
  cookies: string[]; // the Set-Cookie texts
}

type Send = (
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  options?: { body?: unknown; cookie?: string; ip?: string },
) => Promise<Answer>;

// The app listens on a free port of 127.0.0.1. Gives a send with fetch to it. Each request has
// X-Forwarded-For (IPA by default), the User-Agent and the Origin of the console. The world closes
// the app after the test.
async function listening(app: ApiApp): Promise<Send> {
  await app.app.listen(0, '127.0.0.1');
  const address = (app.app.getHttpServer() as Server).address() as AddressInfo;
  const base = `http://127.0.0.1:${String(address.port)}`;
  return async (method, path, options = {}) => {
    const headers: Record<string, string> = {
      'X-Forwarded-For': options.ip ?? IPA,
      'User-Agent': UA,
      Origin: CONSOLE_ORIGIN,
    };
    if (options.cookie !== undefined) headers.Cookie = options.cookie;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method: method.toUpperCase(),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await res.text();
    const json = (res.headers.get('content-type') ?? '').includes('application/json');
    return {
      status: res.status,
      body: json ? (JSON.parse(text) as unknown) : {},
      text,
      cookies: res.headers.getSetCookie(),
    };
  };
}

// The Cookie header text of the cookie of the answer that matches the pattern.
function cookieOf(res: Answer, pattern: RegExp, name: string): string {
  const tokens = res.cookies.map((text) => pattern.exec(text)?.[1]).filter((t) => t !== undefined);
  expect(tokens, name).toHaveLength(1);
  return `${name}=${tokens[0] ?? ''}`;
}

const sessionOf = (res: Answer): string => cookieOf(res, SESSION_SET_COOKIE, STAFF_COOKIE);
const pendingOf = (res: Answer): string => cookieOf(res, PENDING_SET_COOKIE, PENDING_COOKIE);

// Step 1. Expects 200 with the next step. Gives the pending cookie.
async function step1(
  send: Send,
  email: string,
  password: string,
  next: 'totp' | 'enrol',
  ip = IPA,
): Promise<string> {
  const res = await send('post', SESSION, { body: { email, password }, ip });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ next });
  return pendingOf(res);
}

// Step 1 and the second factor with the TOTP code of the clock. Gives the session cookie.
async function login(
  w: StaffWorld,
  send: Send,
  email: string,
  password: string,
  secret: string,
  ip = IPA,
): Promise<string> {
  const pending = await step1(send, email, password, 'totp', ip);
  const res = await send('post', SECOND_FACTOR, {
    body: { code: code(secret, w.step()) },
    cookie: pending,
    ip,
  });
  expect(res.status).toBe(204);
  return sessionOf(res);
}

interface Enrolled {
  secret: string;
  recoveryCodes: string[];
  cookie: string;
}

// Step 1 (next enrol), the enrolment start and the verify with the code of the clock.
async function enrol(
  w: StaffWorld,
  send: Send,
  email: string,
  password: string,
  ip = IPA,
): Promise<Enrolled> {
  const pending = await step1(send, email, password, 'enrol', ip);
  const start = await send('post', ENROL, { cookie: pending, ip });
  expect(start.status).toBe(200);
  const { secret } = start.body as { secret: string };
  const verify = await send('post', ENROL_VERIFY, {
    body: { code: code(secret, w.step()) },
    cookie: pending,
    ip,
  });
  expect(verify.status).toBe(200);
  const { recoveryCodes } = verify.body as { recoveryCodes: string[] };
  expect(recoveryCodes).toHaveLength(10);
  return { secret, recoveryCodes, cookie: sessionOf(verify) };
}

// The change of the first password. Gives the session cookie with the new token.
async function changePassword(
  send: Send,
  cookie: string,
  currentPassword: string,
  newPassword: string,
  ip = IPA,
): Promise<string> {
  const res = await send('put', PASSWORD_ROUTE, {
    body: { currentPassword, newPassword },
    cookie,
    ip,
  });
  expect(res.status).toBe(204);
  return sessionOf(res);
}

async function logout(send: Send, cookie: string, ip = IPA): Promise<void> {
  expect((await send('delete', SESSION, { cookie, ip })).status).toBe(204);
}

// checkAuditChain gives no break for each audit table of prb_central (Review Focus line 3).
async function expectChainOk(w: StaffWorld): Promise<void> {
  await w.pg.link();
  for (const table of TABLES) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

// PU1 with no 2FA (it enrols over HTTP to get its recovery codes), and its grant in kpsi26.
function seedPu1(w: StaffWorld): Promise<Seeded> {
  return w.seedAccount({ ...SEEDS.PU1, enrolled: false });
}

describe('the staff flows over HTTP', () => {
  it('TC-R1-07-86 from the first super admin to a scoped user, with the audit log and the chain check', async () => {
    const w = world();
    // The command makes the first super admin and shows the first password 1 time.
    const out: string[] = [];
    const exit = await runStaffCli(
      ['create-super-admin', '--email', 'sa1@prb.example.test', '--name', 'RINA DAS'],
      { MIGRATION_DATABASE_URL: w.pg.migratorUrl },
      { out: (line) => out.push(line), err: () => undefined },
    );
    expect(exit).toBe(0);
    const fpSa1 = /^first password: (.{20})$/.exec(out[1] ?? '')?.[1];
    if (fpSa1 === undefined) throw new Error('no first password');
    const m = await w.m();
    const send = await listening(m);
    const newSa1 = testPassword('staff');
    const newPu6 = testPassword('staff');

    // SA1: the first login with the enrolment, then the password change.
    const sa1 = await enrol(w, send, 'sa1@prb.example.test', fpSa1);
    const sa1Cookie = await changePassword(send, sa1.cookie, fpSa1, newSa1);
    const me = await send('get', ME, { cookie: sa1Cookie });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ role: 'super_admin', passwordMustChange: false });

    // SA1 creates PU6 and grants helpdesk.search in kpsi26.
    const created = await send('post', STAFF, {
      cookie: sa1Cookie,
      body: {
        email: 'pu6@prb.example.test',
        name: 'GOPAL MONDAL',
        role: 'prb_user',
        reason: REASON,
      },
    });
    expect(created.status).toBe(201);
    const { id: pu6Id, initialPassword: fpPu6 } = created.body as {
      id: string;
      initialPassword: string;
    };
    const granted = await send('post', `${STAFF}/${pu6Id}/permissions`, {
      cookie: sa1Cookie,
      body: { code: 'helpdesk.search', driveCode: D1, reason: REASON },
    });
    expect(granted.status).toBe(201);

    // PU6: the first login with the enrolment, the password change, then the scope.
    const pu6 = await enrol(w, send, 'pu6@prb.example.test', fpPu6, '203.0.113.21');
    const pu6Cookie = await changePassword(send, pu6.cookie, fpPu6, newPu6, '203.0.113.21');
    expect((await send('get', PH(D1), { cookie: pu6Cookie })).status).toBe(200);
    expect((await send('get', PH(D2), { cookie: pu6Cookie })).status).toBe(403);
    await logout(send, pu6Cookie);
    await logout(send, sa1Cookie);

    const events = await w.auditEvents();
    expect(events.map((row) => row.action)).toEqual([
      'staff.bootstrap_super_admin',
      'staff.totp_enrol_started',
      'staff.login',
      'staff.totp_enrolled',
      'staff.password_change',
      'staff.create',
      'staff.permission_grant',
      'staff.totp_enrol_started',
      'staff.login',
      'staff.totp_enrolled',
      'staff.password_change',
      'staff.logout',
      'staff.logout',
    ]);
    await expectChainOk(w);

    // No secret in an audit value or a log line.
    const secrets = [
      fpSa1,
      fpPu6,
      newSa1,
      newPu6,
      sa1.secret,
      pu6.secret,
      ...sa1.recoveryCodes,
      ...pu6.recoveryCodes,
      ...[sa1.cookie, sa1Cookie, pu6.cookie, pu6Cookie].map((cookie) => cookie.split('=')[1] ?? ''),
    ];
    const changes = await w.auditChanges();
    expect(changes.length).toBeGreaterThan(0);
    expectNoSecret(JSON.stringify([...events, ...changes]), secrets);
    expectNoSecret(m.logs.text, secrets);
  });

  it('TC-R1-07-87 a lost phone: a recovery code, a 2FA reset and a new enrolment', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await seedPu1(w);
    const email = pu1.account.email;
    const m = await w.m();
    const send = await listening(m);
    const first = await enrol(w, send, email, pu1.password);
    await logout(send, first.cookie);

    // PU1 "loses the phone": the login with a recovery code.
    w.at(30);
    let pending = await step1(send, email, pu1.password, 'totp');
    const recovered = await send('post', SECOND_FACTOR, {
      body: { recoveryCode: first.recoveryCodes[0] },
      cookie: pending,
    });
    expect(recovered.status).toBe(204);
    await logout(send, sessionOf(recovered));

    // SA1 resets the 2FA of PU1.
    const admin = await login(
      w,
      send,
      sa1.account.email,
      sa1.password,
      sa1.totpSecret ?? '',
      '203.0.113.22',
    );
    const reset = await send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
      cookie: admin,
      body: { reason: REASON },
      ip: '203.0.113.22',
    });
    expect(reset.status).toBe(204);

    // Step 1 gives enrol; the second recovery code of the first set is not valid.
    pending = await step1(send, email, pu1.password, 'enrol');
    const old = await send('post', SECOND_FACTOR, {
      body: { recoveryCode: first.recoveryCodes[1] },
      cookie: pending,
    });
    expect(old.status).toBe(409);
    expect((old.body as { error: string }).error).toBe('enrolment_required');

    // A new enrolment: a new secret and 10 new codes.
    w.at(60);
    const second = await enrol(w, send, email, pu1.password);
    expect(second.secret).not.toBe(first.secret);
    expect(new Set(second.recoveryCodes).size).toBe(10);
    for (const one of second.recoveryCodes) expect(first.recoveryCodes).not.toContain(one);
    expect((await send('get', PH(D1), { cookie: second.cookie })).status).toBe(200);
    await logout(send, second.cookie);

    // A code of the new secret gives a session.
    w.at(90);
    const cookie = await login(w, send, email, pu1.password, second.secret);
    expect((await send('get', ME, { cookie })).status).toBe(200);
  });

  it('TC-R1-07-88 a disable applies to the next request of an open session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const send = await listening(m);
    const email = pu1.account.email;
    const secret = pu1.totpSecret ?? '';
    const old = await login(w, send, email, pu1.password, secret);
    const admin = await login(
      w,
      send,
      sa1.account.email,
      sa1.password,
      sa1.totpSecret ?? '',
      '203.0.113.23',
    );
    // PU1 calls PH(kpsi26) each second.
    let second = 0;
    const call = async (cookie: string): Promise<number> => {
      second += 1;
      w.at(second);
      return (await send('get', PH(D1), { cookie })).status;
    };
    expect(await call(old)).toBe(200);
    expect(await call(old)).toBe(200);

    const disabled = await send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie: admin,
      body: { reason: REASON },
      ip: '203.0.113.23',
    });
    expect(disabled.status).toBe(200);
    expect(disabled.body).toEqual({ status: 'disabled' });
    for (let i = 0; i < 3; i += 1) expect(await call(old)).toBe(401);

    const enabled = await send('post', `${STAFF}/${pu1.account.id}/enable`, {
      cookie: admin,
      body: { reason: REASON },
      ip: '203.0.113.23',
    });
    expect(enabled.status).toBe(200);
    expect(enabled.body).toEqual({ status: 'active' });
    // The old session does not come back.
    expect(await call(old)).toBe(401);

    // A new login at a later TOTP step.
    second = 40;
    w.at(second);
    const cookie = await login(w, send, email, pu1.password, secret);
    expect(await call(cookie)).toBe(200);
    expect(await call(old)).toBe(401);
  });
});
