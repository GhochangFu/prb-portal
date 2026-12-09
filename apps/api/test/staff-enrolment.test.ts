// The enrolment of the authenticator app and the recovery codes of the admin group M (R1-07). The
// enrolment start shows the secret 1 time and stores it encrypted; the verify of the first code
// makes the 2FA active and shows the 10 recovery codes 1 time; the table has only their hashes; a
// recovery code is valid 1 time, only for its own account, and its failures count for the lock of
// the second factor. Also: no default password and no fixed code opens the first super admin.
import {
  normalizeRecoveryCode,
  recoveryCodeHash,
  recoveryCodeKey,
  runStaffCli,
  type StaffAccount,
} from '@prb/staff';
import { describe, expect, it, vi } from 'vitest';
import {
  ENROL,
  ENROL_VERIFY,
  IPA,
  ME,
  PENDING_COOKIE,
  Q1,
  Q6,
  SECOND_FACTOR,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF_COOKIE,
  T0,
  code,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  setCookiesOf,
  staffSessionKeys,
  stepOf,
  tokenIn,
  useStaffWorld,
  withBlockedAudit,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const RECOVERY_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
const s0 = stepOf(T0);

// Step 1 of the account. Expects 200. Gives the Cookie header text of the pending cookie.
async function pendingOf(
  w: StaffWorld,
  m: ApiApp,
  seeded: Seeded,
  options: { ip?: string } = {},
): Promise<string> {
  const { res, pending } = await w.step1(m, seeded, options);
  expect(res.status).toBe(200);
  if (pending === undefined) throw new Error('no pending cookie');
  return pending;
}

// Step 1 and the enrolment start. Expects 200 and 200. Gives the pending cookie and the secret.
async function started(
  w: StaffWorld,
  m: ApiApp,
  seeded: Seeded,
): Promise<{ pending: string; secret: string }> {
  const pending = await pendingOf(w, m, seeded);
  const res = await m.send('post', ENROL, { cookie: pending });
  expect(res.status).toBe(200);
  return { pending, secret: (res.body as { secret: string }).secret };
}

// A code of 6 digits that is not a code of the secret in the steps s-1 to s+1.
function wrongCode(secret: string, step: number): string {
  const accepted = [step - 1, step, step + 1].map((s) => code(secret, s));
  for (let n = 0; ; n += 1) {
    const candidate = String(n).padStart(6, '0');
    if (!accepted.includes(candidate)) return candidate;
  }
}

// The count of the second-factor tries in Redis (the field count of the 1 key staff:try:2f:<h>),
// 0 when there is no key.
async function secondFactorCount(w: StaffWorld): Promise<number> {
  const keys = await w.keys('staff:try:2f:*');
  expect(keys.length).toBeLessThanOrEqual(1);
  const [key] = keys;
  if (key === undefined) return 0;
  return Number((await w.redis.hget(key, 'count')) ?? '0');
}

// The stored hash of a recovery code of the account (planner decision P5).
function hashOf(w: StaffWorld, account: StaffAccount, recoveryCode: string): string {
  const normal = normalizeRecoveryCode(recoveryCode);
  if (normal === undefined) throw new Error('not a recovery code');
  const key = recoveryCodeKey(Buffer.from(w.env.STAFF_TOTP_KEY ?? '', 'base64'));
  return recoveryCodeHash(key, account.id, normal);
}

interface AccountState {
  totp_secret_enc: string | null;
  totp_enabled_at: Date | null;
}

async function accountState(w: StaffWorld, account: StaffAccount): Promise<AccountState> {
  return w.central(async (c) => {
    const result = await c.query<AccountState>(
      'select totp_secret_enc, totp_enabled_at from staff_account where id = $1',
      [account.id],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no account');
    return row;
  });
}

interface CodeRow {
  code_hash: string;
  used_at: Date | null;
}

async function codeRows(w: StaffWorld, account: StaffAccount): Promise<CodeRow[]> {
  return w.central(
    async (c) =>
      (
        await c.query<CodeRow>(
          'select code_hash, used_at from staff_recovery_code where account_id = $1 order by code_hash',
          [account.id],
        )
      ).rows,
  );
}

async function usedAtOf(
  w: StaffWorld,
  account: StaffAccount,
  recoveryCode: string,
): Promise<Date | null> {
  const hash = hashOf(w, account, recoveryCode);
  const row = (await codeRows(w, account)).find((r) => r.code_hash === hash);
  if (row === undefined) throw new Error('no row of the code');
  return row.used_at;
}

// The 2FA of the account is not active: no enabled time, no recovery code, no staff.totp_enrolled
// event and no session in Redis.
async function expectNotEnrolled(w: StaffWorld, account: StaffAccount): Promise<void> {
  expect((await accountState(w, account)).totp_enabled_at).toBeNull();
  expect(await codeRows(w, account)).toEqual([]);
  expect(await w.auditEvents('staff.totp_enrolled')).toEqual([]);
  expect(await staffSessionKeys(w)).toEqual([]);
}

// A new step 1, a new start and the verify with the code of the step of the clock: 200.
async function enrolAgain(w: StaffWorld, m: ApiApp, seeded: Seeded): Promise<void> {
  const { pending, secret } = await started(w, m, seeded);
  const res = await m.send('post', ENROL_VERIFY, {
    body: { code: code(secret, w.step()) },
    cookie: pending,
  });
  expect(res.status).toBe(200);
  expect((res.body as { recoveryCodes: string[] }).recoveryCodes).toHaveLength(10);
  expect((await accountState(w, seeded.account)).totp_enabled_at).not.toBeNull();
}

function at(list: readonly string[], index: number): string {
  const value = list[index];
  if (value === undefined) throw new Error('no value');
  return value;
}

describe('enrolment and recovery codes', () => {
  it('TC-R1-07-16 no default password and no fixed code opens the first super admin', async () => {
    const w = world();
    const out: string[] = [];
    const exit = await runStaffCli(
      ['create-super-admin', '--email', 'sa1@prb.example.test', '--name', 'RINA DAS'],
      { MIGRATION_DATABASE_URL: w.pg.migratorUrl },
      { out: (line) => out.push(line), err: () => undefined },
    );
    expect(exit).toBe(0);
    const match = /^first password: (.{20})$/.exec(out[1] ?? '');
    const firstPassword = match?.[1];
    if (firstPassword === undefined) throw new Error('no first password');
    const m = await w.m();
    const stepOne = (password: string): ReturnType<ApiApp['send']> =>
      m.send('post', SESSION, { body: { email: 'sa1@prb.example.test', password } });
    for (const password of ['admin', 'Admin@123', 'password']) {
      expectError(await stepOne(password), 401, 'unauthorized');
    }
    expectError(await stepOne(''), 400, 'bad_request');
    const res = await stepOne(firstPassword);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ next: 'enrol' });
    const token = tokenIn(res, /^__Host-prb_staff_pending=([A-Za-z0-9_-]{43});/);
    const second = await m.send('post', SECOND_FACTOR, {
      body: { code: '000000' },
      cookie: `${PENDING_COOKIE}=${token ?? ''}`,
    });
    expectError(second, 409, 'enrolment_required');
    expect(setCookiesOf(second).some((text) => text.startsWith(`${STAFF_COOKIE}=`))).toBe(false);
  });

  it('TC-R1-07-38 the enrolment start shows the secret 1 time and stores it encrypted', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const pending = await pendingOf(w, m, pu3);
    const before = await w.auditCounts();
    const res = await m.send('post', ENROL, { cookie: pending });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { secret } = res.body as { secret: string };
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(res.body).toStrictEqual({
      secret,
      otpauthUri: `otpauth://totp/WBPRB%20Console:pu3%40prb.example.test?secret=${secret}&issuer=WBPRB%20Console&algorithm=SHA1&digits=6&period=30`,
    });
    const state = await accountState(w, pu3.account);
    expect(state.totp_secret_enc).not.toBeNull();
    expect(state.totp_secret_enc ?? '').not.toContain(secret);
    expect(state.totp_enabled_at).toBeNull();
    // Planner decision P3: the write of the secret is in the audit log, with no secret.
    expect((await w.auditCounts()).event).toBe(before.event + 1);
    const events = await w.auditEvents('staff.totp_enrol_started');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, pu3.account, IPA, res);
    const audit = JSON.stringify([await w.auditEvents(), await w.auditChanges()]);
    expectNoSecret(audit, [secret, state.totp_secret_enc ?? '']);
    expect(m.logs.lines.join('\n')).not.toContain(secret);
  });

  it('TC-R1-07-39 a second start with the same pending gives 409, and a new pending gives a new secret', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const first = await started(w, m, pu3);
    const again = await m.send('post', ENROL, { cookie: first.pending });
    expectError(again, 409, 'enrolment_started');
    const pending = await pendingOf(w, m, pu3);
    const res = await m.send('post', ENROL, { cookie: pending });
    expect(res.status).toBe(200);
    const { secret } = res.body as { secret: string };
    expect(secret).not.toBe(first.secret);
    const old = await m.send('post', ENROL_VERIFY, {
      body: { code: code(first.secret, s0) },
      cookie: pending,
    });
    expectError(old, 401, 'second_factor_invalid');
    const verify = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, s0) },
      cookie: pending,
    });
    expect(verify.status).toBe(200);
  });

  it('TC-R1-07-39 (audit fails) a failed write of the start leaves the pending state open for a new start', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const pending = await pendingOf(w, m, pu3);
    const failed = await withBlockedAudit(w, 'staff.totp_enrol_started', () =>
      m.send('post', ENROL, { cookie: pending }),
    );
    expectError(failed, 500, 'internal_error');
    expect((await accountState(w, pu3.account)).totp_secret_enc).toBeNull();
    expect(eventsOf(m, 'staff_login_error')).toHaveLength(1);
    // The same pending state: a new start works.
    const res = await m.send('post', ENROL, { cookie: pending });
    expect(res.status).toBe(200);
    const { secret } = res.body as { secret: string };
    expect((await accountState(w, pu3.account)).totp_secret_enc).not.toBeNull();
    expect(await w.auditEvents('staff.totp_enrol_started')).toHaveLength(1);
    const verify = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, s0) },
      cookie: pending,
    });
    expect(verify.status).toBe(200);
  });

  it('TC-R1-07-40 the verify of the first code makes the 2FA active and shows 10 recovery codes 1 time', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { pending, secret } = await started(w, m, pu3);
    const before = await w.auditCounts();
    // (a) The second-factor route before the verify.
    const early = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secret, s0) },
      cookie: pending,
    });
    expectError(early, 409, 'enrolment_required');
    expect(tokenIn(early, SESSION_SET_COOKIE)).toBeUndefined();
    // (b) A wrong code.
    const wrong = await m.send('post', ENROL_VERIFY, {
      body: { code: wrongCode(secret, s0) },
      cookie: pending,
    });
    expectError(wrong, 401, 'second_factor_invalid');
    expect(tokenIn(wrong, SESSION_SET_COOKIE)).toBeUndefined();
    expect((await accountState(w, pu3.account)).totp_enabled_at).toBeNull();
    expect(await secondFactorCount(w)).toBe(1);
    // (c) The right code.
    const res = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, s0) },
      cookie: pending,
    });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { recoveryCodes } = res.body as { recoveryCodes: string[] };
    expect(res.body).toStrictEqual({ recoveryCodes });
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const text of recoveryCodes) expect(text).toMatch(RECOVERY_CODE);
    const token = tokenIn(res, SESSION_SET_COOKIE);
    expect(token).toBeDefined();
    expect(setCookiesOf(res)).toContain(
      `${PENDING_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    );
    const me = await m.send('get', ME, { cookie: `${STAFF_COOKIE}=${token ?? ''}` });
    expect(me.status).toBe(200);
    expect((await accountState(w, pu3.account)).totp_enabled_at).toEqual(new Date(T0));
    expect(await codeRows(w, pu3.account)).toHaveLength(10);
    // staff.second_factor_failed of (b) and staff.totp_enrolled. The login and the enrolment are 1
    // event: no separate staff.login.
    expect((await w.auditCounts()).event).toBe(before.event + 2);
    const failed = await w.auditEvents('staff.second_factor_failed');
    expect(failed).toHaveLength(1);
    expectActor(failed[0] ?? {}, pu3.account, IPA, wrong);
    expect(failed[0]).toMatchObject({ object_type: 'staff_account', object_id: pu3.account.id });
    const enrolled = await w.auditEvents('staff.totp_enrolled');
    expect(enrolled).toHaveLength(1);
    expectActor(enrolled[0] ?? {}, pu3.account, IPA, res);
    expect(enrolled[0]).toMatchObject({ actor_role: 'prb_user', object_id: pu3.account.id });
    expect(enrolled[0]?.new_value).toStrictEqual({
      login: true,
      secondFactor: 'totp',
      enrolled: true,
    });
    expect(await w.auditEvents('staff.login')).toEqual([]);
    const audit = JSON.stringify([await w.auditEvents(), await w.auditChanges()]);
    expectNoSecret(audit, [secret, ...recoveryCodes]);
  });

  it('TC-R1-07-40 (session refused) a refused session at the verify leaves the 2FA off', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { pending, secret } = await started(w, m, pu3);
    // All sessions of the account end after step 1: the generation of the pending state is old.
    await m.runtime().sessions.endAll(pu3.account.id);
    const before = await w.auditCounts();
    const res = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, s0) },
      cookie: pending,
    });
    expectError(res, 401, 'unauthorized');
    expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
    await expectNotEnrolled(w, pu3.account);
    expect(await w.auditCounts()).toEqual(before);
    // The user can start the enrolment again.
    w.at(31);
    await enrolAgain(w, m, pu3);
  });

  it('TC-R1-07-40 (audit fails) a failed audit write at the verify leaves the 2FA off and the pending login open', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { pending, secret } = await started(w, m, pu3);
    const res = await withBlockedAudit(w, 'staff.totp_enrolled', () =>
      m.send('post', ENROL_VERIFY, { body: { code: code(secret, w.step()) }, cookie: pending }),
    );
    expectError(res, 500, 'internal_error');
    expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
    await expectNotEnrolled(w, pu3.account);
    expect(eventsOf(m, 'staff_login_error')).toHaveLength(1);
    expect(await w.auditEvents('staff.login')).toEqual([]);
    // The same pending login: the code of the next step makes the 2FA active.
    w.at(31);
    const again = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, w.step()) },
      cookie: pending,
    });
    expect(again.status).toBe(200);
    expect((await accountState(w, pu3.account)).totp_enabled_at).not.toBeNull();
    expect(await w.auditEvents('staff.totp_enrolled')).toHaveLength(1);
  });

  it('TC-R1-07-41 the errors of the enrolment routes', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    // (a) The account has an active 2FA.
    const secretBefore = (await accountState(w, sa1.account)).totp_secret_enc;
    const pending = await pendingOf(w, m, sa1);
    expectError(await m.send('post', ENROL, { cookie: pending }), 409, 'already_enrolled');
    expect((await accountState(w, sa1.account)).totp_secret_enc).toBe(secretBefore);
    // (b) No pending cookie.
    expectError(await m.send('post', ENROL), 401, 'unauthorized');
    // (c) Only the session cookie.
    const { cookie } = await w.enrol(m, pu3);
    expectError(await m.send('post', ENROL, { cookie }), 401, 'unauthorized');
    // (d) The verify with no enrolment start.
    const pu4 = await w.seedAccount({
      email: 'pu4@prb.example.test',
      name: 'TEST USER',
      role: 'prb_user',
      enrolled: false,
    });
    const pending4 = await pendingOf(w, m, pu4);
    expectError(
      await m.send('post', ENROL_VERIFY, { body: { code: '123456' }, cookie: pending4 }),
      409,
      'enrolment_required',
    );
  });

  it('TC-R1-07-42 the code of the enrolment is not valid again', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { secret, cookie } = await w.enrol(m, pu3);
    w.at(5);
    expect((await m.send('delete', SESSION, { cookie })).status).toBe(204);
    w.at(10);
    const first = await pendingOf(w, m, pu3);
    const replay = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secret, s0) },
      cookie: first,
    });
    expectError(replay, 401, 'second_factor_invalid');
    w.at(31);
    const second = await pendingOf(w, m, pu3);
    const next = await m.send('post', SECOND_FACTOR, {
      body: { code: code(secret, s0 + 1) },
      cookie: second,
    });
    expect(next.status).toBe(204);
  });

  it('TC-R1-07-43 the table has only hashes of the recovery codes, and no answer shows them again', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { secret, recoveryCodes, cookie } = await w.enrol(m, pu3);
    const rows = await w.asMigrator(
      async (c) =>
        (
          await c.query<{ code_hash: string }>(
            'select code_hash from staff_recovery_code where account_id = $1',
            [pu3.account.id],
          )
        ).rows,
    );
    expect(rows).toHaveLength(10);
    const plain = recoveryCodes.map((text) => text.replace(/-/g, ''));
    const variants = [...recoveryCodes, ...plain, ...plain.map((text) => text.toLowerCase())];
    for (const row of rows) {
      expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
      expectNoSecret(row.code_hash, variants);
    }
    const me = await m.send('get', ME, { cookie });
    expect(me.status).toBe(200);
    const enc = (await accountState(w, pu3.account)).totp_secret_enc ?? '';
    expectNoSecret(JSON.stringify([me.body, me.headers]), [
      secret,
      enc,
      ...variants,
      ...rows.map((row) => row.code_hash),
    ]);
  });

  it('TC-R1-07-44 a recovery code is valid 1 time and writes 1 audit event', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { recoveryCodes, cookie } = await w.enrol(m, pu3);
    expect((await m.send('delete', SESSION, { cookie })).status).toBe(204);
    const r1 = at(recoveryCodes, 0);
    const r2 = at(recoveryCodes, 1);
    const before = await w.auditCounts();
    // (a) R1.
    const first = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: await pendingOf(w, m, pu3),
    });
    expect(first.status).toBe(204);
    const session = tokenIn(first, SESSION_SET_COOKIE);
    expect(session).toBeDefined();
    expect(await usedAtOf(w, pu3.account, r1)).toEqual(new Date(T0));
    // The login and the use of the code are 1 event: no separate staff.login.
    expect((await w.auditCounts()).event).toBe(before.event + 1);
    const used = await w.auditEvents('staff.recovery_code_used');
    expect(used).toHaveLength(1);
    expectActor(used[0] ?? {}, pu3.account, IPA, first);
    expect(used[0]?.new_value).toStrictEqual({ login: true, secondFactor: 'recovery_code' });
    expect(await w.auditEvents('staff.login')).toEqual([]);
    expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), [
      ...recoveryCodes,
      ...recoveryCodes.map((text) => text.replace(/-/g, '')),
    ]);
    // (b) R1 again.
    expect(
      (await m.send('delete', SESSION, { cookie: `${STAFF_COOKIE}=${session ?? ''}` })).status,
    ).toBe(204);
    const again = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: await pendingOf(w, m, pu3),
    });
    expectError(again, 401, 'second_factor_invalid');
    expect(await secondFactorCount(w)).toBe(1);
    // (c) R2 in lower case with no dashes.
    const lower = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r2.replace(/-/g, '').toLowerCase() },
      cookie: await pendingOf(w, m, pu3),
    });
    expect(lower.status).toBe(204);
  });

  it('TC-R1-07-44 (session refused) a refused session leaves the recovery code unused', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { recoveryCodes } = await w.enrol(m, pu3);
    const r1 = at(recoveryCodes, 0);
    const pending = await pendingOf(w, m, pu3);
    await m.runtime().sessions.endAll(pu3.account.id);
    const before = await w.auditCounts();
    const res = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: pending,
    });
    expectError(res, 401, 'unauthorized');
    expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
    expect(await usedAtOf(w, pu3.account, r1)).toBeNull();
    expect(await w.auditEvents('staff.recovery_code_used')).toEqual([]);
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffSessionKeys(w)).toEqual([]);
    // The code is still valid.
    const again = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: await pendingOf(w, m, pu3),
    });
    expect(again.status).toBe(204);
    expect(await usedAtOf(w, pu3.account, r1)).not.toBeNull();
  });

  it('TC-R1-07-44 (audit fails) a failed audit write leaves the recovery code unused, makes no session and keeps the pending login', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { recoveryCodes, cookie } = await w.enrol(m, pu3);
    expect((await m.send('delete', SESSION, { cookie })).status).toBe(204);
    const r1 = at(recoveryCodes, 0);
    const pending = await pendingOf(w, m, pu3);
    const res = await withBlockedAudit(w, 'staff.recovery_code_used', () =>
      m.send('post', SECOND_FACTOR, { body: { recoveryCode: r1 }, cookie: pending }),
    );
    expectError(res, 500, 'internal_error');
    expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
    expect(await usedAtOf(w, pu3.account, r1)).toBeNull();
    expect(await w.auditEvents('staff.recovery_code_used')).toEqual([]);
    expect(await w.auditEvents('staff.login')).toEqual([]);
    expect(await staffSessionKeys(w)).toEqual([]);
    expect(eventsOf(m, 'staff_login_error')).toHaveLength(1);
    // The code is still valid, and the same pending login can use it.
    const again = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: pending,
    });
    expect(again.status).toBe(204);
    expect(await usedAtOf(w, pu3.account, r1)).not.toBeNull();
  });

  it('TC-R1-07-45 2 requests with 1 recovery code: exactly 1 session', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { recoveryCodes } = await w.enrol(m, pu3);
    const r3 = at(recoveryCodes, 2);
    const pendings = [await pendingOf(w, m, pu3), await pendingOf(w, m, pu3)];
    const results = await Promise.all(
      pendings.map((pending) =>
        m.send('post', SECOND_FACTOR, { body: { recoveryCode: r3 }, cookie: pending }),
      ),
    );
    const statuses = results.map((res) => res.status).sort();
    expect(statuses).toEqual([204, 401]);
    const refused = results.find((res) => res.status === 401);
    if (refused === undefined) throw new Error('no refused answer');
    expectError(refused, 401, 'second_factor_invalid');
    expect(await usedAtOf(w, pu3.account, r3)).not.toBeNull();
    expect((await codeRows(w, pu3.account)).filter((row) => row.used_at !== null)).toHaveLength(1);
    expect(await w.auditEvents('staff.recovery_code_used')).toHaveLength(1);
  });

  it('TC-R1-07-45 (pending kept) a code that another request used after the check leaves the pending login open', async () => {
    const w = world();
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { recoveryCodes, cookie } = await w.enrol(m, pu3);
    expect((await m.send('delete', SESSION, { cookie })).status).toBe(204);
    const r1 = at(recoveryCodes, 0);
    const r2 = at(recoveryCodes, 1);
    const pending = await pendingOf(w, m, pu3);
    // Another request uses R1 after the check of this request: the test marks it used while this
    // request makes its session.
    const { sessions } = m.runtime();
    const create = sessions.create.bind(sessions);
    const spy = vi.spyOn(sessions, 'create').mockImplementationOnce(async (...args) => {
      await w.asMigrator(async (c) => {
        await c.query('update staff_recovery_code set used_at = now() where code_hash = $1', [
          hashOf(w, pu3.account, r1),
        ]);
      });
      return create(...args);
    });
    const seen = (await w.auditEvents()).length;
    const res = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r1 },
      cookie: pending,
    });
    spy.mockRestore();
    expectError(res, 401, 'second_factor_invalid');
    expect(tokenIn(res, SESSION_SET_COOKIE)).toBeUndefined();
    expect(await staffSessionKeys(w)).toEqual([]);
    // Of the account only staff.second_factor_failed: no event of a login that did not happen.
    const own = (await w.auditEvents())
      .slice(seen)
      .filter((event) => event.actor_id === pu3.account.id);
    expect(own.map((event) => event.action)).toEqual(['staff.second_factor_failed']);
    expect(await w.auditEvents('staff.login')).toEqual([]);
    expect(await w.auditEvents('staff.recovery_code_used')).toEqual([]);
    // The same pending login can try again with another code.
    const again = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: r2 },
      cookie: pending,
    });
    expect(again.status).toBe(204);
    expect(await usedAtOf(w, pu3.account, r2)).not.toBeNull();
  });

  it('TC-R1-07-46 a recovery code of another account is refused 5 times, then the account is locked', async () => {
    const w = world();
    const sa1 = await w.seedAccount({
      email: 'sa1@prb.example.test',
      name: 'RINA DAS',
      role: 'super_admin',
      enrolled: false,
      password: Q1,
    });
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const sa1Codes = (await w.enrol(m, sa1)).recoveryCodes;
    await w.enrol(m, pu3);
    const s1 = at(sa1Codes, 0);
    const pending = await pendingOf(w, m, pu3);
    for (let i = 0; i < 5; i += 1) {
      const res = await m.send('post', SECOND_FACTOR, {
        body: { recoveryCode: s1 },
        cookie: pending,
      });
      expectError(res, 401, 'second_factor_invalid');
    }
    expect(await usedAtOf(w, sa1.account, s1)).toBeNull();
    const locked = await w.step1(m, pu3, { password: Q6 });
    expectError(locked.res, 429, 'too_many_requests');
  });
});
