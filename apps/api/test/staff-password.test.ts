// The password change of the own account and the first password in the admin group M (R1-07). An
// account with a first password can only read the own account, change the password and log out.
// A change checks the current password (its failures count in the login lock) and the password
// rules, writes the new Argon2id hash in 1 withAudit, ends the other sessions and gives the
// session a new token.
import { findStaffById, runStaffCli, type StaffPasswordHasher } from '@prb/staff';
import { describe, expect, it } from 'vitest';
import { PW, probeCalls } from './staff-probes.js';
import {
  IPA,
  ME,
  Q1,
  Q9,
  SESSION_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  staffRow,
  staffRows,
  tokenIn,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const PASSWORD_ROUTE = '/admin/v1/me/password';
const PU4_EMAIL = 'pu4@prb.example.test';

// The account of the ID as a Seeded with the password (no 2FA yet).
async function seededOf(w: StaffWorld, id: string, password: string): Promise<Seeded> {
  const db = w.pg.appDb('prb_central', 1);
  try {
    const account = await findStaffById(db, id);
    if (account === undefined) throw new Error('no account');
    return { account, password, totpSecret: null };
  } finally {
    await db.destroy();
  }
}

// PU4, made by SA1 with the route of the management (the first password FP), enrolled and logged
// in. cookie is the session of the enrolment (ST1).
async function pu4(
  w: StaffWorld,
  m: ApiApp,
): Promise<{ seeded: Seeded; fp: string; cookie: string; secret: string }> {
  const sa1 = await w.seed('SA1');
  const admin = await w.login(m, sa1, { ip: '203.0.113.21' });
  const created = await m.send('post', STAFF, {
    cookie: admin,
    ip: '203.0.113.21',
    body: { email: PU4_EMAIL, name: 'PRIYA KAR', role: 'prb_user', reason: 'Order 12/2026' },
  });
  expect(created.status).toBe(201);
  const { id, initialPassword } = created.body as { id: string; initialPassword: string };
  const seeded = await seededOf(w, id, initialPassword);
  const enrolled = await w.enrol(m, seeded, { ip: IPA });
  return {
    seeded: { ...seeded, totpSecret: enrolled.secret },
    fp: initialPassword,
    cookie: enrolled.cookie,
    secret: enrolled.secret,
  };
}

function change(
  m: ApiApp,
  cookie: string,
  currentPassword: string,
  newPassword: string,
): ReturnType<ApiApp['send']> {
  return m.send('put', PASSWORD_ROUTE, { cookie, body: { currentPassword, newPassword } });
}

// The Cookie header text of the new session cookie of the answer.
function newCookieOf(res: Awaited<ReturnType<ApiApp['send']>>): string {
  const token = tokenIn(res, SESSION_SET_COOKIE);
  if (token === undefined) throw new Error('no session cookie');
  return `${STAFF_COOKIE}=${token}`;
}

describe('the password change and the first password', () => {
  it('TC-R1-07-64 an account with a first password can only read me, change the password and log out', async () => {
    const w = world();
    const out: string[] = [];
    const exit = await runStaffCli(
      ['create-super-admin', '--email', 'sa1@prb.example.test', '--name', 'RINA DAS'],
      { MIGRATION_DATABASE_URL: w.pg.migratorUrl },
      { out: (line) => out.push(line), err: () => undefined },
    );
    expect(exit).toBe(0);
    const fp = /^first password: (.{20})$/.exec(out[1] ?? '')?.[1];
    if (fp === undefined) throw new Error('no first password');
    const row = (await staffRows(w))[0];
    const sa1 = await seededOf(w, String(row?.id), fp);
    expect(sa1.account.passwordMustChange).toBe(true);
    const m = await w.m();
    const { cookie } = await w.enrol(m, sa1);

    const me = await m.send('get', ME, { cookie });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: sa1.account.id, passwordMustChange: true });

    const accounts = (await staffRows(w)).length;
    const before = await w.auditCounts();
    const body = {
      email: 'pu4@prb.example.test',
      name: 'PRIYA KAR',
      role: 'prb_user',
      reason: 'Order 12/2026',
    };
    expectError(await m.send('post', STAFF, { cookie, body }), 403, 'password_change_required');
    expectError(await m.send('post', PW, { cookie }), 403, 'password_change_required');
    expect(probeCalls.PW).toBe(0);
    expect((await staffRows(w)).length).toBe(accounts);
    expect(await w.auditCounts()).toEqual(before);

    const changed = await change(m, cookie, fp, Q1);
    expect(changed.status).toBe(204);
    const next = newCookieOf(changed);
    expect((await staffRow(w, sa1.account.id))?.password_must_change).toBe(false);

    const created = await m.send('post', STAFF, { cookie: next, body });
    expect(created.status).toBe(201);
    expect((await staffRows(w)).length).toBe(accounts + 1);
  });

  it('TC-R1-07-83 a password change gives a new session, ends the others and writes 1 audit event', async () => {
    const w = world();
    const m = await w.m();
    const { seeded, fp, cookie: st1 } = await pu4(w, m);
    // The second session ST2: a login in the next TOTP step (a code is valid 1 time).
    w.at(30);
    const st2 = await w.login(m, seeded, { ip: '203.0.113.22' });
    const hashBefore = String((await staffRow(w, seeded.account.id))?.password_hash);
    const before = await w.auditCounts();

    const res = await change(m, st1, fp, Q9);
    expect(res.status).toBe(204);
    const next = newCookieOf(res);
    expect(next).not.toBe(st1);
    expect(next).not.toBe(st2);

    expectError(await m.send('get', ME, { cookie: st1 }), 401, 'unauthorized');
    expectError(await m.send('get', ME, { cookie: st2 }), 401, 'unauthorized');
    const me = await m.send('get', ME, { cookie: next });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ id: seeded.account.id, passwordMustChange: false });

    const row = await staffRow(w, seeded.account.id);
    expect(row?.password_must_change).toBe(false);
    // The own password has no end.
    expect(row?.first_password_expires_at).toBeNull();
    const hash = String(row?.password_hash);
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toBe(hashBefore);

    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.password_change');
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, seeded.account, IPA, res);
    expect(event).toMatchObject({ object_type: 'staff_account', object_id: seeded.account.id });
    const changes = (await w.auditChanges('staff_account')).filter(
      (one) => (one.new_row as Row | null)?.id === seeded.account.id && one.operation === 'UPDATE',
    );
    expect(changes.length).toBeGreaterThanOrEqual(1);
    const last = changes[changes.length - 1] ?? {};
    expect(last).toMatchObject({
      old_row: { password_hash: { redacted: true, changed: true } },
      new_row: { password_hash: { redacted: true, changed: true }, password_must_change: false },
    });
    expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), [
      fp,
      Q9,
      hash,
      hashBefore,
    ]);
    expectNoSecret(m.logs.lines.join('\n'), [fp, Q9, hash, hashBefore]);

    const old = await w.step1(m, seeded, { password: fp, ip: '203.0.113.23' });
    expectError(old.res, 401, 'unauthorized');
    expect(old.pending).toBeUndefined();
  });

  it('TC-R1-07-84 the password rules, and 5 wrong current passwords lock the login', async () => {
    const w = world();
    const m = await w.m();
    const pu = await pu4(w, m);
    const { seeded, fp } = pu;
    let { cookie } = pu;
    let current = fp;
    const wrong = `${fp}x`;

    // The rules. Each answer 422 needs the right current password (a right one ends the count of
    // the failures), so the wrong current passwords come after the rules.
    expectError(await change(m, cookie, current, 'a'.repeat(11)), 422, 'password_too_short');
    const twelve = 'b'.repeat(12);
    const ok12 = await change(m, cookie, current, twelve);
    expect(ok12.status).toBe(204);
    cookie = newCookieOf(ok12);
    current = twelve;
    // 256 code points: 128 of 2 UTF-16 units each and 128 of 1 unit.
    const long256 = '𝔸'.repeat(128) + 'z'.repeat(128);
    expect(Array.from(long256)).toHaveLength(256);
    const ok256 = await change(m, cookie, current, long256);
    expect(ok256.status).toBe(204);
    cookie = newCookieOf(ok256);
    current = long256;
    expectError(await change(m, cookie, current, `${long256}y`), 422, 'password_too_long');
    expectError(await change(m, cookie, current, current), 422, 'password_same');
    expectError(
      await change(m, cookie, current, 'my-pu4-password-2026'),
      422,
      'password_personal_data',
    );

    // A wrong current password, then 4 more: 5 failures lock the login of the account.
    for (let n = 0; n < 5; n += 1) {
      expectError(await change(m, cookie, wrong, Q9), 422, 'current_password_wrong');
    }
    expect((await staffRow(w, seeded.account.id))?.password_must_change).toBe(false);
    // The delay is for the IP address of the changes (IPA) only.
    const locked = await w.step1(m, { ...seeded, password: current }, { ip: IPA });
    expectError(locked.res, 429, 'too_many_requests');
    const other = await w.step1(m, { ...seeded, password: current }, { ip: '203.0.113.24' });
    expect(other.res.status).toBe(200);
  });

  it('TC-R1-07-84 (audit) each wrong current password writes staff.password_change_failed, and the lock staff.login_locked', async () => {
    const w = world();
    const m = await w.m();
    const { seeded, fp, cookie } = await pu4(w, m);
    const wrong = `${fp}x`;
    const before = await w.auditCounts();
    let last;
    for (let n = 0; n < 5; n += 1) {
      last = await change(m, cookie, wrong, Q9);
      expectError(last, 422, 'current_password_wrong');
    }
    if (last === undefined) throw new Error('no answer');
    // 5 failures and 1 lock, with no data change.
    expect(await w.auditCounts()).toEqual({ event: before.event + 6, change: before.change });
    const failed = await w.auditEvents('staff.password_change_failed');
    expect(failed).toHaveLength(5);
    for (const event of failed) {
      expect(event).toMatchObject({
        actor_id: seeded.account.id,
        actor_role: 'prb_user',
        object_type: 'staff_account',
        object_id: seeded.account.id,
      });
    }
    expectActor(failed[4] ?? {}, seeded.account, IPA, last);
    const locked = await w.auditEvents('staff.login_locked');
    expect(locked).toHaveLength(1);
    expectActor(locked[0] ?? {}, seeded.account, IPA, last);
    expect(locked[0]).toMatchObject({ object_type: 'staff_account', object_id: seeded.account.id });
    expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 });
    // The log lines: 5 failures (info) and 1 lock (warn), with the account ID.
    const lines = eventsOf(m, 'staff_password_change_failed');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatchObject({ level: 30, accountId: seeded.account.id });
    const lockLines = eventsOf(m, 'staff_login_locked');
    expect(lockLines).toHaveLength(1);
    expect(lockLines[0]).toMatchObject({ level: 40, accountId: seeded.account.id });
    expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), [wrong, Q9]);
    expectNoSecret(m.logs.lines.join('\n'), [wrong, Q9]);
  });

  it('TC-R1-07-83 [expired first password] a change with an expired first password is refused as a wrong current password', async () => {
    const w = world();
    const m = await w.m();
    const { seeded, fp, cookie } = await pu4(w, m);
    // The first password ends now (a direct SQL change): the session stays.
    await w.asMigrator(async (c) => {
      await c.query(
        'update public.staff_account set first_password_expires_at = $2 where id = $1',
        [seeded.account.id, w.now()],
      );
    });
    const rowBefore = await staffRow(w, seeded.account.id);
    const before = await w.auditCounts();

    let last;
    for (let n = 0; n < 5; n += 1) {
      last = await change(m, cookie, fp, Q9);
      expectError(last, 422, 'current_password_wrong');
    }
    if (last === undefined) throw new Error('no answer');
    // 5 counted failures and 1 lock, with no data change.
    expect(await w.auditCounts()).toEqual({ event: before.event + 6, change: before.change });
    expect(await w.auditEvents('staff.password_change_failed')).toHaveLength(5);
    expect(await w.auditEvents('staff.login_locked')).toHaveLength(1);
    expect(eventsOf(m, 'staff_password_change_failed')).toHaveLength(5);
    const row = await staffRow(w, seeded.account.id);
    expect(row?.password_hash).toBe(rowBefore?.password_hash);
    expect(row?.password_must_change).toBe(true);
    expectError(await change(m, cookie, fp, Q9), 429, 'too_many_requests');
  });

  it('TC-R1-07-83 (error) an error of the password change gives 500 and 1 log line staff_password_change_error', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    // The login only verifies; the hash of the new password fails.
    const failing = (inner: StaffPasswordHasher): StaffPasswordHasher => ({
      ...inner,
      hash: () => Promise.reject(new Error('hash_failed')),
    });
    const m = await w.m({ hasher: failing });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const hashBefore = (await staffRow(w, sa1.account.id))?.password_hash;
    const before = await w.auditCounts();

    const res = await change(m, cookie, sa1.password, Q9);
    expectError(res, 500, 'internal_error');
    expect((await staffRow(w, sa1.account.id))?.password_hash).toBe(hashBefore);
    expect(await w.auditCounts()).toEqual(before);
    const lines = eventsOf(m, 'staff_password_change_error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: sa1.account.id,
      requestId: res.headers['x-request-id'],
      errorName: 'Error',
    });
    expect(eventsOf(m, 'staff_admin_error')).toEqual([]);
    expectNoSecret(m.logs.text, [sa1.password, Q9]);
  });
});
