// The management of the staff accounts in the admin group M (R1-07, permission staff.manage): a
// super admin creates an account (the first password 1 time), disables and enables it, changes its
// role and resets its 2FA. Each change writes audit rows with the actor context of the super admin
// and a reason; a refused request writes no row and no audit row; no audit value has a secret; the
// staff list shows no hash, no secret and no recovery code.
import { randomUUID } from 'node:crypto';
import { FIRST_PASSWORD_ALPHABET } from '@prb/staff';
import { describe, expect, it, vi } from 'vitest';
import { PD, PW } from './staff-probes.js';
import {
  D1,
  ENROL,
  ENROL_VERIFY,
  FIRST_PASSWORD_TTL_MS,
  IPA,
  IPB,
  ME,
  Q1,
  Q6,
  SECOND_FACTOR,
  SESSION,
  SEEDS,
  STAFF,
  STAFF_COOKIE,
  T0,
  code,
  eventsOf,
  expectActor,
  expectError,
  expectNoSecret,
  grantRows,
  staffRow,
  staffRows,
  staffSessionKeys,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const FIRST_PASSWORD = new RegExp(`^[${FIRST_PASSWORD_ALPHABET}]{20}$`);
// The keys of an item of the staff list (StaffView).
const VIEW_KEYS = [
  'email',
  'firstPasswordExpiresAt',
  'id',
  'name',
  'passwordMustChange',
  'permissions',
  'role',
  'status',
  'totpEnabled',
];

// The clock of R1-106 (2026-12-08T07:00:00.000Z) in seconds from T0, and the end of a first
// password that is made at that time (72 h later).
const NOW_S = (Date.parse('2026-12-08T07:00:00.000Z') - T0) / 1000;
const FIRST_PASSWORD_END = '2026-12-11T07:00:00.000Z';

interface Created {
  id: string;
  initialPassword: string;
  firstPasswordExpiresAt: string;
}

function createBody(email: string, change: Record<string, unknown> = {}): Record<string, unknown> {
  return { email, name: 'NEW STAFF', role: 'prb_user', reason: 'Order 12/2026', ...change };
}

// Logs in each account, each from its own IP address (the IP limit of the login).
async function logins(w: StaffWorld, m: ApiApp, ...seeded: Seeded[]): Promise<string[]> {
  const cookies: string[] = [];
  let n = 10;
  for (const one of seeded) {
    n += 1;
    cookies.push(await w.login(m, one, { ip: `203.0.113.${String(n)}` }));
  }
  return cookies;
}

function at(list: readonly string[], index: number): string {
  const value = list[index];
  if (value === undefined) throw new Error('no value');
  return value;
}

async function accountCount(w: StaffWorld): Promise<number> {
  return (await staffRows(w)).length;
}

// The first end of the sessions of a change fails (an error of Redis): the change gives 500.
function failFirstEndAll(m: ApiApp): () => void {
  const { sessions } = m.runtime();
  const spy = vi.spyOn(sessions, 'endAll').mockRejectedValueOnce(new Error('redis down'));
  return () => {
    spy.mockRestore();
  };
}

// The token of a session cookie (the Cookie header text).
function tokenOf(cookie: string): string {
  return cookie.slice(STAFF_COOKIE.length + 1);
}

describe('create an account', () => {
  it('TC-R1-07-67 a super admin creates an account, and the answer shows the first password 1 time', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const before = await w.auditCounts();
    const name = 'অনন্যা মণ্ডল';
    const res = await m.send('post', STAFF, {
      cookie,
      body: { email: 'pu4@prb.example.test', name, role: 'prb_user', reason: 'Order 12/2026' },
    });
    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Created;
    expect(Object.keys(body).sort()).toEqual(['firstPasswordExpiresAt', 'id', 'initialPassword']);
    expect(body.initialPassword).toMatch(FIRST_PASSWORD);

    const row = await staffRow(w, body.id);
    expect(row).toMatchObject({
      email: 'pu4@prb.example.test',
      name: name.normalize('NFC'),
      role: 'prb_user',
      status: 'active',
      password_must_change: true,
      totp_enabled_at: null,
      totp_secret_enc: null,
    });
    // The first password is a one-time password: it expires after
    // STAFF_FIRST_PASSWORD_TTL_SECONDS (default 72 h).
    expect(row?.first_password_expires_at).toEqual(new Date(w.now().getTime() + 259_200_000));
    expect(String(row?.password_hash)).toMatch(/^\$argon2id\$/);

    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.create');
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, sa1.account, IPA, res);
    expect(event).toMatchObject({
      object_type: 'staff_account',
      object_id: body.id,
      reason: 'Order 12/2026',
    });
    expect(event.new_value).toStrictEqual({
      email: 'pu4@prb.example.test',
      name: name.normalize('NFC'),
      role: 'prb_user',
    });
    const changes = (await w.auditChanges('staff_account')).filter(
      (change) => (change.new_row as Row | null)?.id === body.id,
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      operation: 'INSERT',
      new_row: { password_hash: { redacted: true, changed: true } },
    });
    expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), [
      body.initialPassword,
      String(row?.password_hash),
    ]);

    const step1 = await m.send('post', SESSION, {
      body: { email: 'pu4@prb.example.test', password: body.initialPassword },
    });
    expect(step1.status).toBe(200);
    expect(step1.body).toStrictEqual({ next: 'enrol' });
  });

  it('TC-R1-106-01 the create answer has the end of the first password', async () => {
    const w = world();
    w.at(NOW_S);
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const reason = 'Order 12/2026: new duty';
    const res = await m.send('post', STAFF, {
      cookie,
      body: createBody('pu4@prb.example.test', { reason }),
    });
    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Created;
    expect(Object.keys(body).sort()).toEqual(['firstPasswordExpiresAt', 'id', 'initialPassword']);
    expect(body.firstPasswordExpiresAt).toBe(FIRST_PASSWORD_END);
    const row = await staffRow(w, body.id);
    expect(row?.first_password_expires_at).toEqual(new Date(body.firstPasswordExpiresAt));

    const events = await w.auditEvents('staff.create');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ object_id: body.id, reason });
    expect(events[0]?.new_value).toStrictEqual({
      email: 'pu4@prb.example.test',
      name: 'NEW STAFF',
      role: 'prb_user',
    });
    // The first password is only in the answer: not in the audit row and not in a log line.
    expectNoSecret(JSON.stringify(events), [body.initialPassword]);
    expect(m.logs.lines.length).toBeGreaterThan(0);
    expectNoSecret(m.logs.lines.join('\n'), [body.initialPassword]);
  });

  it('TC-R1-07-68 the errors and the bounds of create', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rowsBefore = await accountCount(w);
    const create = (body: Record<string, unknown>) => m.send('post', STAFF, { cookie, body });

    // (a) The e-mail of PU1 in another case.
    expectError(await create(createBody('PU1@PRB.example.test')), 409, 'staff_email_taken');
    // (b) Not a staff role.
    for (const role of ['candidate', 'anonymous', 'system']) {
      expectError(await create(createBody('b@prb.example.test', { role })), 422, 'invalid_role');
    }
    // (c) The name: empty, 200 and 201 code points.
    expectError(await create(createBody('c@prb.example.test', { name: '' })), 400, 'bad_request');
    expectError(
      await create(createBody('c@prb.example.test', { name: 'অ'.repeat(201) })),
      400,
      'bad_request',
    );
    expect(
      (await create(createBody('c200@prb.example.test', { name: 'অ'.repeat(200) }))).status,
    ).toBe(201);
    // (d) The e-mail: 254 and 255 characters.
    const email = (length: number): string =>
      `d4@${'x'.repeat(length - 'd4@'.length - '.example.test'.length)}.example.test`;
    expect(email(254)).toHaveLength(254);
    expect((await create(createBody(email(254)))).status).toBe(201);
    expectError(await create(createBody(email(255))), 400, 'bad_request');
    // (e) The reason.
    const noReason = createBody('e@prb.example.test');
    delete noReason.reason;
    expectError(await create(noReason), 422, 'reason_required');
    expectError(
      await create(createBody('e@prb.example.test', { reason: '   ' })),
      422,
      'reason_required',
    );
    expect(
      (await create(createBody('e1000@prb.example.test', { reason: 'অ'.repeat(1000) }))).status,
    ).toBe(201);
    expectError(
      await create(createBody('e@prb.example.test', { reason: 'অ'.repeat(1001) })),
      400,
      'bad_request',
    );
    // (f) The super admin cannot set a password.
    expectError(
      await create(createBody('f@prb.example.test', { password: Q1 })),
      400,
      'bad_request',
    );

    expect(await accountCount(w)).toBe(rowsBefore + 3);
    expect(await w.auditCounts()).toEqual({ event: before.event + 3, change: before.change + 3 });
    expect(await w.auditEvents('staff.create')).toHaveLength(3);
  });

  it('TC-R1-07-69 2 creates of the same e-mail at the same time: exactly 1 account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const m = await w.m();
    const [c1, c2] = await logins(w, m, sa1, sa2);
    const body = createBody('pu5@prb.example.test');
    const results = await Promise.all([
      m.send('post', STAFF, { cookie: c1 ?? '', body }),
      m.send('post', STAFF, { cookie: c2 ?? '', body }),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    const refused = results.find((res) => res.status === 409);
    if (refused === undefined) throw new Error('no 409');
    expectError(refused, 409, 'staff_email_taken');
    expectError(await m.send('post', STAFF, { cookie: c1 ?? '', body }), 409, 'staff_email_taken');
    const rows = (await staffRows(w)).filter((row) => row.email === 'pu5@prb.example.test');
    expect(rows).toHaveLength(1);
    expect(await w.auditEvents('staff.create')).toHaveLength(1);
  });

  it('TC-R1-07-85 the e-mail is the identity, and a Bengali name is stored in NFC', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const nfd = 'শোভন বসু';
    const nfc = nfd.normalize('NFC');
    expect(nfc).toContain('ো');
    expect(nfc).not.toBe(nfd);
    const people: [string, string][] = [
      ['sk1@prb.example.test', 'SK. RAHAMAN'],
      ['sk2@prb.example.test', 'SHAIKH RAHMAN'],
      ['bn1@prb.example.test', nfd],
      ['bn2@prb.example.test', nfc],
    ];
    const ids: string[] = [];
    for (const [email, name] of people) {
      const res = await m.send('post', STAFF, { cookie, body: createBody(email, { name }) });
      expect(res.status).toBe(201);
      ids.push((res.body as Created).id);
    }
    const bn1 = await staffRow(w, at(ids, 2));
    const bn2 = await staffRow(w, at(ids, 3));
    expect(bn1?.name).toBe(nfc);
    expect(bn2?.name).toBe(nfc);

    const list = await m.send('get', STAFF, { cookie });
    expect(list.status).toBe(200);
    const items = list.body as { email: string; name: string }[];
    const names = ['bn1@prb.example.test', 'bn2@prb.example.test'].map(
      (email) => items.find((item) => item.email === email)?.name,
    );
    expect(names).toEqual([nfc, nfc]);
    const events = await w.auditEvents('staff.create');
    expect(events).toHaveLength(4);
    expect(events.map((event) => (event.new_value as { name: string }).name)).toEqual([
      'SK. RAHAMAN',
      'SHAIKH RAHMAN',
      nfc,
      nfc,
    ]);
  });
});

describe('disable and enable', () => {
  it('TC-R1-07-70 a disable ends each session and writes 1 audit event', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const s1 = await w.login(m, pu1, { ip: IPA });
    w.at(30);
    const s2 = await w.login(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    expect(await staffSessionKeys(w)).toHaveLength(3);
    const before = await w.auditCounts();

    const path = `${STAFF}/${pu1.account.id}/disable`;
    const res = await m.send('post', path, { cookie, body: { reason: 'Left the board' } });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ status: 'disabled' });
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.disable');
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, sa1.account, IPA, res);
    expect(event).toMatchObject({
      object_type: 'staff_account',
      object_id: pu1.account.id,
      old_value: { status: 'active' },
      new_value: { status: 'disabled' },
      reason: 'Left the board',
    });
    const changes = await w.auditChanges('staff_account');
    expect(changes.at(-1)).toMatchObject({
      operation: 'UPDATE',
      new_row: { id: pu1.account.id, status: 'disabled' },
    });

    const again = await m.send('post', path, { cookie, body: { reason: 'Left the board' } });
    expectError(again, 409, 'no_change');
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });

    // Only the session of SA1 stays in Redis.
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expectError(await m.send('get', ME, { cookie: s1 }), 401, 'unauthorized');
    expectError(await m.send('get', ME, { cookie: s2 }), 401, 'unauthorized');
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
  });

  it('TC-R1-117-22 a staff change has the database login prb_admin in the 2 audit tables', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const res = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie,
      body: { reason: 'Left the board' },
    });
    expect(res.status).toBe(200);
    expect((await w.auditEvents('staff.disable')).map((row) => row.db_user)).toEqual(['prb_admin']);
    expect((await w.auditChanges('staff_account')).at(-1)).toMatchObject({
      db_user: 'prb_admin',
      actor_id: sa1.account.id,
      new_row: { id: pu1.account.id, status: 'disabled' },
    });
  });

  it('TC-R1-07-70 (retry) when the end of the sessions fails, a retry of the disable ends them', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    await w.login(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    expect(await staffSessionKeys(w)).toHaveLength(2);
    const path = `${STAFF}/${pu1.account.id}/disable`;

    const restore = failFirstEndAll(m);
    const first = await m.send('post', path, { cookie, body: { reason: 'Left the board' } });
    restore();
    expectError(first, 500, 'internal_error');
    expect(await staffSessionKeys(w)).toHaveLength(2);

    const again = await m.send('post', path, { cookie, body: { reason: 'Left the board' } });
    expectError(again, 409, 'no_change');
    // Only the session of SA1 stays in Redis.
    expect(await staffSessionKeys(w)).toHaveLength(1);
  });

  it('TC-R1-07-70 [error log] the log line staff_admin_error has the request ID of the answer', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const restore = failFirstEndAll(m);
    const res = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie,
      body: { reason: 'Left the board' },
    });
    restore();
    expectError(res, 500, 'internal_error');
    const lines = eventsOf(m, 'staff_admin_error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: sa1.account.id,
      requestId: res.headers['x-request-id'],
    });
    expect(typeof lines[0]?.requestId).toBe('string');
  });

  it('TC-R1-07-71 an enable does not give back the ended sessions', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const old = await w.login(m, pu1, { ip: IPA });
    const cookie = await w.login(m, sa1, { ip: IPB });
    const disable = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie,
      body: { reason: 'Left the board' },
    });
    expect(disable.status).toBe(200);
    const before = await w.auditCounts();

    const res = await m.send('post', `${STAFF}/${pu1.account.id}/enable`, {
      cookie,
      body: { reason: 'Back on duty' },
    });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ status: 'active' });
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.enable');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_id: pu1.account.id,
      old_value: { status: 'disabled' },
      new_value: { status: 'active' },
      reason: 'Back on duty',
    });

    w.at(30);
    const fresh = await w.login(m, pu1, { ip: IPA });
    expectError(await m.send('get', ME, { cookie: old }), 401, 'unauthorized');
    const me = await m.send('get', ME, { cookie: fresh });
    expect(me.status).toBe(200);
    expect((me.body as { permissions: unknown[] }).permissions).toEqual([
      { code: 'helpdesk.search', driveCode: D1, boardCode: null, venueCode: null },
    ]);
    expect((await staffRow(w, pu1.account.id))?.totp_enabled_at).not.toBeNull();
  });

  it('TC-R1-07-71 [same e-mail] after a disable, a new account can have the same e-mail', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const email = pu1.account.email;
    const disable = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie,
      body: { reason: 'First password expired' },
    });
    expect(disable.status).toBe(200);

    // (a) The create with the e-mail of the disabled account (in another case) gives 201.
    const res = await m.send('post', STAFF, { cookie, body: createBody(email.toUpperCase()) });
    expect(res.status).toBe(201);
    const body = res.body as Created;
    const rows = (await staffRows(w)).filter((row) => row.email === email);
    expect(rows.map((row) => row.status).sort()).toEqual(['active', 'disabled']);

    // (b) Step 1 with the e-mail finds the active account.
    const step1 = await m.send('post', SESSION, {
      body: { email, password: body.initialPassword },
      ip: IPB,
    });
    expect(step1.status).toBe(200);
    expect(step1.body).toStrictEqual({ next: 'enrol' });

    // (c) The enable of the old account gives 409 and changes nothing: 2 active accounts cannot
    // have the same e-mail.
    const before = await w.auditCounts();
    const enable = await m.send('post', `${STAFF}/${pu1.account.id}/enable`, {
      cookie,
      body: { reason: 'Back on duty' },
    });
    expectError(enable, 409, 'staff_email_taken');
    expect(await w.auditCounts()).toEqual(before);
    expect((await staffRow(w, pu1.account.id))?.status).toBe('disabled');
  });

  it('TC-R1-07-72 a super admin cannot disable, change or reset the own account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rows = await staffRows(w);
    const own = `${STAFF}/${sa1.account.id}`;

    expectError(
      await m.send('post', `${own}/disable`, { cookie, body: { reason: 'x' } }),
      409,
      'self_change_refused',
    );
    expectError(
      await m.send('put', `${own}/role`, { cookie, body: { role: 'prb_admin', reason: 'x' } }),
      409,
      'self_change_refused',
    );
    expectError(
      await m.send('post', `${own}/totp-reset`, { cookie, body: { reason: 'x' } }),
      409,
      'self_change_refused',
    );
    // The target comes only from the path: a key id in the body is refused.
    expectError(
      await m.send('post', `${STAFF}/${sa2.account.id}/disable`, {
        cookie,
        body: { reason: 'x', id: sa1.account.id },
      }),
      400,
      'bad_request',
    );
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffRows(w)).toEqual(rows);
  });

  it('TC-R1-07-73 2 super admins disable each other at the same time: exactly 1 stays active', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const m = await w.m();
    const [c1, c2] = await logins(w, m, sa1, sa2);
    const results = await Promise.all([
      m.send('post', `${STAFF}/${sa2.account.id}/disable`, {
        cookie: c1 ?? '',
        body: { reason: 'x' },
      }),
      m.send('post', `${STAFF}/${sa1.account.id}/disable`, {
        cookie: c2 ?? '',
        body: { reason: 'x' },
      }),
    ]);
    const statuses = results.map((res) => res.status).sort();
    expect([
      [200, 401],
      [200, 409],
    ]).toContainEqual(statuses);
    const refused = results.find((res) => res.status !== 200);
    if (refused?.status === 409) expectError(refused, 409, 'last_super_admin');
    const active = (await staffRows(w)).filter(
      (row) => row.role === 'super_admin' && row.status === 'active',
    );
    expect(active).toHaveLength(1);
    expect(await w.auditEvents('staff.disable')).toHaveLength(1);
  });

  // SA3 is an active super admin whose first password ended: it cannot log in. SA1 and SA2 change
  // each other at the same time. Exactly 1 change is done: the last super admin that can log in
  // stays (the count of usable super admins, not of active super admins).
  async function withExpiredSuperAdmin(w: StaffWorld): Promise<[Seeded, Seeded]> {
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    await w.seedAccount({
      email: 'sa3@prb.example.test',
      name: 'SUPER ADMIN THREE',
      role: 'super_admin',
      enrolled: true,
      mustChange: true,
    });
    w.at(FIRST_PASSWORD_TTL_MS / 1000 + 60);
    return [sa1, sa2];
  }

  function usableSuperAdmins(rows: Row[], now: Date): Row[] {
    return rows.filter(
      (row) =>
        row.role === 'super_admin' &&
        row.status === 'active' &&
        (row.first_password_expires_at === null ||
          new Date(row.first_password_expires_at as string | Date) > now),
    );
  }

  for (const kind of ['disable', 'demote'] as const) {
    it(`TC-R1-07-73 [not usable target, ${kind}] the last usable super admin can change a super admin whose first password ended`, async () => {
      const w = world();
      const sa1 = await w.seed('SA1');
      const sa3 = await w.seedAccount({
        email: 'sa3@prb.example.test',
        name: 'SUPER ADMIN THREE',
        role: 'super_admin',
        enrolled: true,
        mustChange: true,
      });
      w.at(FIRST_PASSWORD_TTL_MS / 1000 + 60);
      const m = await w.m();
      const cookie = await w.login(m, sa1);
      const res =
        kind === 'disable'
          ? await m.send('post', `${STAFF}/${sa3.account.id}/disable`, {
              cookie,
              body: { reason: 'x' },
            })
          : await m.send('put', `${STAFF}/${sa3.account.id}/role`, {
              cookie,
              body: { role: 'prb_admin', reason: 'x' },
            });
      expect(res.status).toBeLessThan(300);
      expect(usableSuperAdmins(await staffRows(w), w.now())).toHaveLength(1);
    });
  }

  for (const kind of ['disable', 'demote'] as const) {
    it(`TC-R1-07-73 [usable, ${kind}] an active super admin with an ended first password does not count`, async () => {
      const w = world();
      const [sa1, sa2] = await withExpiredSuperAdmin(w);
      const m = await w.m();
      const [c1, c2] = await logins(w, m, sa1, sa2);
      const send = (cookie: string | undefined, target: Seeded) =>
        kind === 'disable'
          ? m.send('post', `${STAFF}/${target.account.id}/disable`, {
              cookie: cookie ?? '',
              body: { reason: 'x' },
            })
          : m.send('put', `${STAFF}/${target.account.id}/role`, {
              cookie: cookie ?? '',
              body: { role: 'prb_admin', reason: 'x' },
            });
      const results = await Promise.all([send(c1, sa2), send(c2, sa1)]);
      expect(results.filter((res) => res.status < 300)).toHaveLength(1);
      const refused = results.find((res) => res.status >= 300);
      if (refused?.status === 409) expectError(refused, 409, 'last_super_admin');
      else expect([401, 403]).toContain(refused?.status);
      expect(usableSuperAdmins(await staffRows(w), w.now())).toHaveLength(1);
    });
  }

  it('TC-R1-07-37 a disable between step 1 and step 2 gives no session', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const { res, pending } = await w.step1(m, pu1, { ip: IPB });
    expect(res.status).toBe(200);
    w.at(5);
    const cookie = await w.login(m, sa1);
    const disable = await m.send('post', `${STAFF}/${pu1.account.id}/disable`, {
      cookie,
      body: { reason: 'Left the board' },
    });
    expect(disable.status).toBe(200);
    w.at(6);
    const second = await m.send('post', SECOND_FACTOR, {
      body: { code: code(pu1.totpSecret ?? '', w.step()) },
      cookie: pending ?? '',
      ip: IPB,
    });
    expectError(second, 401, 'unauthorized');
    // Only the session of SA1.
    expect(await staffSessionKeys(w)).toHaveLength(1);
    const logins = (await w.auditEvents('staff.login')).filter(
      (event) => event.actor_id === pu1.account.id,
    );
    expect(logins).toEqual([]);
  });

  it('TC-R1-07-37 (vle_operator) a role change to vle_operator between step 1 and step 2 gives no session', async () => {
    const w = world();
    const pu1 = await w.seed('PU1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const one = await w.step1(m, pu1, { ip: IPB });
    expect(one.res.status).toBe(200);
    // PU3 has no 2FA: 2 pending logins, and the enrolment start on the first.
    const first = await w.step1(m, pu3, { ip: IPB });
    const second = await w.step1(m, pu3, { ip: IPB });
    expect(first.res.status).toBe(200);
    expect(second.res.status).toBe(200);
    const start = await m.send('post', ENROL, { ip: IPB, cookie: first.pending ?? '' });
    expect(start.status).toBe(200);
    const { secret } = start.body as { secret: string };
    // The role changes with no end of the sessions (a direct SQL change): only the checks of the
    // login refuse the role.
    await w.asMigrator(async (c) => {
      await c.query(
        "update public.staff_account set role = 'vle_operator' where id = any($1::uuid[])",
        [[pu1.account.id, pu3.account.id]],
      );
    });
    const before = await w.auditCounts();
    w.at(6);

    // Step 2: 401, and the pending state ends.
    const body = { code: code(pu1.totpSecret ?? '', w.step()) };
    const pending = one.pending ?? '';
    for (let n = 0; n < 2; n += 1) {
      expectError(
        await m.send('post', SECOND_FACTOR, { body, cookie: pending, ip: IPB }),
        401,
        'unauthorized',
      );
    }
    // The enrolment verify and a new enrolment start: 401.
    const verify = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, w.step()) },
      ip: IPB,
      cookie: first.pending ?? '',
    });
    expectError(verify, 401, 'unauthorized');
    expectError(
      await m.send('post', ENROL, { ip: IPB, cookie: second.pending ?? '' }),
      401,
      'unauthorized',
    );
    expect(await staffSessionKeys(w)).toEqual([]);
    expect((await staffRow(w, pu3.account.id))?.totp_enabled_at).toBeNull();
    expect(await w.auditCounts()).toEqual(before);
  });
});

describe('the role', () => {
  it('TC-R1-07-74 a role change applies to the open session at the next request', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    const cPa1 = await w.login(m, pa1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const before = await w.auditCounts();
    const path = `${STAFF}/${pa1.account.id}/role`;

    const res = await m.send('put', path, {
      cookie,
      body: { role: 'prb_user', reason: 'Order 13/2026' },
    });
    expect(res.status).toBe(200);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('staff.role_change');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_id: pa1.account.id,
      old_value: { role: 'prb_admin' },
      new_value: { role: 'prb_user' },
      reason: 'Order 13/2026',
    });
    expectError(await m.send('get', PD(D1), { cookie: cPa1 }), 403, 'forbidden');

    const second = await m.send('put', path, {
      cookie,
      body: { role: 'super_admin', reason: 'Order 14/2026' },
    });
    expect(second.status).toBe(200);
    const write = await m.send('post', PW, { cookie: cPa1, ip: IPB });
    expect(write.status).toBe(200);
    const probe = await w.auditEvents('probe.write');
    expect(probe).toHaveLength(1);
    expect(probe[0]).toMatchObject({ actor_id: pa1.account.id, actor_role: 'super_admin' });
  });

  it('TC-R1-07-74 (vle_operator) a role change to vle_operator ends each session of the account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    const cPa1 = await w.login(m, pa1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    expect(await staffSessionKeys(w)).toHaveLength(2);
    const before = await w.auditCounts();

    const res = await m.send('put', `${STAFF}/${pa1.account.id}/role`, {
      cookie,
      body: { role: 'vle_operator', reason: 'Order 15/2026' },
    });
    expect(res.status).toBe(200);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    expect(await w.auditEvents('staff.role_change')).toHaveLength(1);
    // Only the session of SA1 stays, before any request of PA1.
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    expectError(await m.send('get', ME, { cookie: cPa1, ip: IPB }), 401, 'unauthorized');
  });

  it('TC-R1-07-74 (vle_operator retry) when the end of the sessions fails, a retry of the role change ends them', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const m = await w.m();
    await w.login(m, pa1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    expect(await staffSessionKeys(w)).toHaveLength(2);
    const send = () =>
      m.send('put', `${STAFF}/${pa1.account.id}/role`, {
        cookie,
        body: { role: 'vle_operator', reason: 'Order 15/2026' },
      });

    const restore = failFirstEndAll(m);
    const first = await send();
    restore();
    expectError(first, 500, 'internal_error');
    expect(await staffSessionKeys(w)).toHaveLength(2);

    expectError(await send(), 409, 'no_change');
    // Only the session of SA1 stays in Redis.
    expect(await staffSessionKeys(w)).toHaveLength(1);
  });

  it('TC-R1-07-75 the errors of the role change', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rows = await staffRows(w);
    const role = (id: string, body: Record<string, unknown>) =>
      m.send('put', `${STAFF}/${id}/role`, { cookie, body });

    expectError(
      await role(pu1.account.id, { role: 'prb_admin', reason: 'x' }),
      409,
      'grants_exist',
    );
    expectError(await role(pa1.account.id, { role: 'prb_admin', reason: 'x' }), 409, 'no_change');
    expectError(
      await role(pa1.account.id, { role: 'candidate', reason: 'x' }),
      422,
      'invalid_role',
    );
    expectError(await role(pa1.account.id, { role: 'prb_user' }), 422, 'reason_required');
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffRows(w)).toEqual(rows);
  });
});

describe('the 2FA reset', () => {
  it('TC-R1-07-80 a 2FA reset removes the secret, ends the sessions and keeps the password', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const seed = SEEDS.PU1;
    const pu1 = await w.seedAccount({
      email: seed.email,
      name: seed.name,
      role: seed.role,
      password: seed.password,
      enrolled: false,
      grants: seed.grants,
    });
    const m = await w.m();
    const { secret, recoveryCodes, cookie: session } = await w.enrol(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const rowBefore = await staffRow(w, pu1.account.id);
    const before = await w.auditCounts();

    const res = await m.send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
      cookie,
      body: { reason: 'Phone lost, ticket 4411' },
    });
    expect(res.status).toBe(204);
    const row = await staffRow(w, pu1.account.id);
    expect(row).toMatchObject({ totp_secret_enc: null, totp_enabled_at: null });
    expect(row?.password_hash).toBe(rowBefore?.password_hash);
    const codes = await w.central(
      async (c) =>
        (
          await c.query<{ used_at: Date | null }>(
            'select used_at from staff_recovery_code where account_id = $1',
            [pu1.account.id],
          )
        ).rows,
    );
    expect(codes).toHaveLength(10);
    expect(codes.every((one) => one.used_at !== null)).toBe(true);
    expectError(await m.send('get', ME, { cookie: session, ip: IPB }), 401, 'unauthorized');
    const events = await w.auditEvents('staff.totp_reset');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({
      object_id: pu1.account.id,
      reason: 'Phone lost, ticket 4411',
    });
    expect((await w.auditCounts()).event).toBe(before.event + 1);

    w.at(30);
    const step1 = await w.step1(m, pu1, { ip: IPB });
    expect(step1.res.body).toStrictEqual({ next: 'enrol' });
    const pending = step1.pending ?? '';
    expectError(
      await m.send('post', SECOND_FACTOR, {
        body: { code: code(secret, w.step()) },
        cookie: pending,
        ip: IPB,
      }),
      409,
      'enrolment_required',
    );
    expectError(
      await m.send('post', SECOND_FACTOR, {
        body: { recoveryCode: at(recoveryCodes, 0) },
        cookie: pending,
        ip: IPB,
      }),
      409,
      'enrolment_required',
    );
  });
  it('TC-R1-07-80 [break-glass session] a session of an account with no 2FA gives 401 and each session of the account ends', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const sa2 = await w.seed('SA2');
    const m = await w.m();
    // 2 sessions of SA1 (2 TOTP steps), and 1 of SA2.
    const c1 = await w.login(m, sa1, { ip: IPA });
    w.at(30);
    const c2 = await w.login(m, sa1, { ip: IPB });
    await w.login(m, sa2, { ip: IPA });
    expect((await m.send('get', ME, { cookie: c1 })).status).toBe(200);
    expect(await staffSessionKeys(w)).toHaveLength(3);
    // The command reset-super-admin-2fa removes the 2FA in the database; it ends no session.
    await w.pg.guardOff('prb_central', async (admin) => {
      await admin.query(
        'update public.staff_account set totp_secret_enc = null, totp_enabled_at = null where id = $1::uuid',
        [sa1.account.id],
      );
    });
    expectError(await m.send('get', ME, { cookie: c1 }), 401, 'unauthorized');
    expectError(await m.send('get', ME, { cookie: c2, ip: IPB }), 401, 'unauthorized');
    // Only the session of SA2 stays.
    expect(await staffSessionKeys(w)).toHaveLength(1);
  });

  it('TC-R1-07-80 [step after 2FA reset] after a 2FA reset, the first code of the new secret in the same step is accepted', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    // A login of PU1 at step s stores s as the last accepted step of PU1.
    await w.login(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const reset = await m.send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
      cookie,
      body: { reason: 'Phone lost, ticket 4414' },
    });
    expect(reset.status).toBe(204);

    // The same step s: step 1, the enrolment start and the verify with the new secret.
    const step1 = await w.step1(m, pu1, { ip: IPB });
    expect(step1.res.body).toStrictEqual({ next: 'enrol' });
    const pending = step1.pending ?? '';
    const start = await m.send('post', ENROL, { cookie: pending, ip: IPB });
    expect(start.status).toBe(200);
    const { secret } = start.body as { secret: string };
    const verify = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, w.step()) },
      cookie: pending,
      ip: IPB,
    });
    expect(verify.status).toBe(200);
  });

  it('TC-R1-07-80 (2FA reset retry) when the end of the sessions fails, a retry of the 2FA reset ends them', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const session = await w.login(m, pu1, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    expect(await staffSessionKeys(w)).toHaveLength(2);
    const send = () =>
      m.send('post', `${STAFF}/${pu1.account.id}/totp-reset`, {
        cookie,
        body: { reason: 'Phone lost, ticket 4411' },
      });

    const restore = failFirstEndAll(m);
    const first = await send();
    restore();
    expectError(first, 500, 'internal_error');
    // The 2FA reset is in the database, but the sessions did not end.
    expect(await staffRow(w, pu1.account.id)).toMatchObject({ totp_secret_enc: null });
    expect(await staffSessionKeys(w)).toHaveLength(2);

    expectError(await send(), 409, 'no_change');
    // Only the session of SA1 stays in Redis.
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expectError(await m.send('get', ME, { cookie: session, ip: IPB }), 401, 'unauthorized');
    expect(await w.auditEvents('staff.totp_reset')).toHaveLength(1);
  });
});

describe('no password reset', () => {
  it('TC-R1-07-80 (no password reset) R1-07 has no staff password reset route: 404 and no change', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const rows = await staffRows(w);
    const before = await w.auditCounts();

    // Design §16: a password reset uses an OTP. R1-07 has no such reset, so the route is absent.
    const res = await m.send('post', `${STAFF}/${pu1.account.id}/password-reset`, {
      cookie,
      body: { reason: 'Password lost, ticket 4412' },
    });
    expectError(res, 404, 'not_found');
    expect(await staffRows(w)).toEqual(rows);
    expect(await w.auditCounts()).toEqual(before);
    expect(await w.auditEvents('staff.password_reset')).toHaveLength(0);
  });
});

describe('the access to the management routes', () => {
  it('TC-R1-07-81 only a super admin manages staff accounts, and an unknown target gives 404', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const vo1 = await w.seed('VO1');
    const m = await w.m();
    const [cSa1, cPa1, cPu1] = await logins(w, m, sa1, pa1, pu1);
    // A vle_operator cannot log in to the admin group (TC-R1-07-19): its session comes from the
    // session store, and the guard ends it (401).
    const cVo1 = await w.sessionFor(m, vo1);
    const grantId = String((await grantRows(w, pu1.account.id))[0]?.id);
    const before = await w.auditCounts();
    const rows = await staffRows(w);
    const grants = await grantRows(w, pu1.account.id);
    const target = `${STAFF}/${pu1.account.id}`;
    const reason = { reason: 'x' };
    const calls: [method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object][] = [
      ['get', STAFF],
      ['get', target],
      ['post', STAFF, createBody('new@prb.example.test')],
      ['post', `${target}/disable`, reason],
      ['post', `${target}/enable`, reason],
      ['put', `${target}/role`, { role: 'prb_admin', reason: 'x' }],
      [
        'post',
        `${target}/permissions`,
        { code: 'helpdesk.search', driveCode: 'wbpc26', reason: 'x' },
      ],
      ['delete', `${target}/permissions/${grantId}`, reason],
      ['post', `${target}/totp-reset`, reason],
    ];
    for (const cookie of [cPa1, cPu1, cVo1]) {
      for (const [method, path, body] of calls) {
        const res = await m.send(method, path, {
          cookie: cookie ?? '',
          ...(body === undefined ? {} : { body }),
        });
        if (cookie === cVo1) expectError(res, 401, 'unauthorized');
        else expectError(res, 403, 'forbidden');
      }
    }
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffRows(w)).toEqual(rows);
    expect(await grantRows(w, pu1.account.id)).toEqual(grants);

    expectError(
      await m.send('post', `${STAFF}/${randomUUID()}/disable`, {
        cookie: cSa1 ?? '',
        body: reason,
      }),
      404,
      'staff_not_found',
    );
    expectError(
      await m.send('post', `${STAFF}/abc/disable`, { cookie: cSa1 ?? '', body: reason }),
      400,
      'bad_request',
    );
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-07-82 the staff list has no hash, no secret and no recovery code', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    await w.seed('SA2');
    await w.seed('PA1');
    await w.seed('PU1');
    const pu2 = await w.seed('PU2');
    await w.seed('PU3');
    await w.seed('VO1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);

    const list = await m.send('get', STAFF, { cookie });
    expect(list.status).toBe(200);
    const items = list.body as Record<string, unknown>[];
    expect(items).toHaveLength(7);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(VIEW_KEYS);
      expect(typeof item.totpEnabled).toBe('boolean');
    }
    const pu3Item = items.find((item) => item.email === 'pu3@prb.example.test');
    expect(pu3Item?.totpEnabled).toBe(false);
    const grantId = String((await grantRows(w, pu2.account.id))[0]?.id);
    const expected = {
      id: pu2.account.id,
      email: 'pu2@prb.example.test',
      name: 'SOMA PAUL',
      role: 'prb_user',
      status: 'active',
      totpEnabled: true,
      passwordMustChange: false,
      firstPasswordExpiresAt: null,
      permissions: [
        { grantId, code: 'verification.work', driveCode: D1, boardCode: 'B1', venueCode: null },
      ],
    };
    expect(items.find((item) => item.id === pu2.account.id)).toStrictEqual(expected);

    const one = await m.send('get', `${STAFF}/${pu2.account.id}`, { cookie });
    expect(one.status).toBe(200);
    expect(one.body).toStrictEqual({
      ...expected,
      loginLock: { lockedSeconds: 0, failures: 0 },
      openContactRequests: 0,
    });

    const secrets = (await staffRows(w)).flatMap((row) =>
      [row.password_hash, row.totp_secret_enc].filter(
        (value): value is string => typeof value === 'string',
      ),
    );
    expectNoSecret(JSON.stringify([list.body, one.body]), [...secrets, '$argon2id$']);
  });

  it('TC-R1-106-02 the list and the detail have firstPasswordExpiresAt', async () => {
    const w = world();
    w.at(NOW_S);
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const created = await m.send('post', STAFF, {
      cookie,
      body: createBody('pa2@prb.example.test', { role: 'prb_admin' }),
    });
    expect(created.status).toBe(201);
    const pa2 = created.body as Created;

    const list = await m.send('get', STAFF, { cookie });
    expect(list.status).toBe(200);
    const items = list.body as Record<string, unknown>[];
    expect(items).toHaveLength(2);
    const secrets = (await staffRows(w)).flatMap((row) =>
      [row.password_hash, row.totp_secret_enc].filter(
        (value): value is string => typeof value === 'string',
      ),
    );
    const expected: [string, string | null][] = [
      [sa1.account.id, null],
      [pa2.id, FIRST_PASSWORD_END],
    ];
    for (const [id, end] of expected) {
      const item = items.find((one) => one.id === id) ?? {};
      expect(Object.keys(item).sort()).toEqual(VIEW_KEYS);
      expect(item.firstPasswordExpiresAt).toBe(end);
      const detail = await m.send('get', `${STAFF}/${id}`, { cookie });
      expect(detail.status).toBe(200);
      const view = detail.body as Record<string, unknown>;
      expect(Object.keys(view).sort()).toEqual(
        [...VIEW_KEYS, 'loginLock', 'openContactRequests'].sort(),
      );
      expect(view.firstPasswordExpiresAt).toBe(end);
      for (const text of [list.text, detail.text]) {
        expect(/password_hash|passwordHash|totp_secret|recovery/i.test(text)).toBe(false);
        expectNoSecret(text, [...secrets, pa2.initialPassword]);
      }
    }
  });

  it('TC-R1-07-52 a request that changes data with another Origin gives 403 and does not move the idle end', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();
    const rows = await accountCount(w);
    const [key] = await staffSessionKeys(w);
    if (key === undefined) throw new Error('no session');
    const seen = await w.redis.hget(key, 'lastSeenAt');
    w.at(60);
    const body = createBody('pu6@prb.example.test');
    expectError(
      await m.send('post', STAFF, { cookie, body, origin: 'https://portal.prb.example.test' }),
      403,
      'forbidden',
    );
    expectError(await m.send('post', STAFF, { cookie, body, origin: null }), 403, 'forbidden');
    expect(await w.redis.hget(key, 'lastSeenAt')).toBe(seen);
    expect(await accountCount(w)).toBe(rows);
    expect(await w.auditCounts()).toEqual(before);
    const me = await m.send('get', ME, { cookie, origin: 'https://evil.example.test' });
    expect(me.status).toBe(200);
  });

  it('TC-R1-07-17 (staff list) the pending cookie gives 401 on GET /admin/v1/staff', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const { pending } = await w.step1(m, sa1);
    expect(pending).toBeDefined();
    expectError(await m.send('get', STAFF, { cookie: pending ?? '' }), 401, 'unauthorized');
  });

  it('TC-R1-07-51 (staff list) the answer of GET /admin/v1/staff has no-store', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const res = await m.send('get', STAFF, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('TC-R1-07-57 (staff list) only the super admin gets the staff list', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu1 = await w.seed('PU1');
    const vo1 = await w.seed('VO1');
    const m = await w.m();
    const [cSa1, ...others] = await logins(w, m, sa1, pa1, pu1);
    // A vle_operator cannot log in (TC-R1-07-19): a session from the session store, which the
    // guard ends (401).
    const cVo1 = await w.sessionFor(m, vo1);
    const before = await w.auditCounts();
    for (const cookie of others) {
      const res = await m.send('get', STAFF, { cookie });
      expectError(res, 403, 'forbidden');
      expect(res.text).not.toContain('staff.manage');
    }
    expectError(await m.send('get', STAFF, { cookie: cVo1 }), 401, 'unauthorized');
    expect((await m.send('get', STAFF, { cookie: cSa1 ?? '' })).status).toBe(200);
    // Only the read of the super admin writes 1 audit event (staff.list_read).
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    expect(await w.auditEvents('staff.list_read')).toHaveLength(1);
  });

  it('TC-R1-07-57 (read audit) each read of the staff list or of 1 account writes 1 audit event', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const before = await w.auditCounts();
    const list = await m.send('get', STAFF, { cookie });
    expect(list.status).toBe(200);
    const one = await m.send('get', `${STAFF}/${pu3.account.id}`, { cookie });
    expect(one.status).toBe(200);
    const missing = await m.send('get', `${STAFF}/${randomUUID()}`, { cookie });
    expectError(missing, 404, 'staff_not_found');
    expect(await w.auditCounts()).toEqual({ event: before.event + 2, change: before.change });
    const listRead = await w.auditEvents('staff.list_read');
    expect(listRead).toHaveLength(1);
    expectActor(listRead[0] ?? {}, sa1.account, IPA, list);
    expect(listRead[0]).toMatchObject({ object_type: 'staff_account', object_id: null });
    const read = await w.auditEvents('staff.read');
    expect(read).toHaveLength(1);
    expectActor(read[0] ?? {}, sa1.account, IPA, one);
    expect(read[0]).toMatchObject({ object_type: 'staff_account', object_id: pu3.account.id });
  });

  it('TC-R1-07-43 (staff view) GET /admin/v1/staff/:id has no recovery code and no hash', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const { secret, recoveryCodes } = await w.enrol(m, pu3, { ip: IPB });
    const cookie = await w.login(m, sa1, { ip: IPA });
    const res = await m.send('get', `${STAFF}/${pu3.account.id}`, { cookie });
    expect(res.status).toBe(200);
    expect((res.body as { totpEnabled: boolean }).totpEnabled).toBe(true);
    const row = await staffRow(w, pu3.account.id);
    const hashes = await w.asMigrator(
      async (c) =>
        (
          await c.query<{ code_hash: string }>(
            'select code_hash from staff_recovery_code where account_id = $1',
            [pu3.account.id],
          )
        ).rows,
    );
    const plain = recoveryCodes.map((text) => text.replace(/-/g, ''));
    expectNoSecret(JSON.stringify([res.body, res.headers]), [
      secret,
      String(row?.totp_secret_enc),
      String(row?.password_hash),
      '$argon2id$',
      ...recoveryCodes,
      ...plain,
      ...plain.map((text) => text.toLowerCase()),
      ...hashes.map((one) => one.code_hash),
    ]);
  });
});

describe('the audit redaction of the staff tables', () => {
  it('TC-R1-07-08 no audit value has a staff secret', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const sa1Code = code(sa1.totpSecret ?? '', w.step());
    const encBefore = String((await staffRow(w, sa1.account.id))?.totp_secret_enc);

    // (a) SA1 creates pu4.
    const created = await m.send('post', STAFF, {
      cookie,
      body: createBody('pu4@prb.example.test'),
    });
    expect(created.status).toBe(201);
    const { initialPassword } = created.body as Created;
    // (b) PU3 enrols the 2FA.
    const enrol = await w.enrol(m, pu3, { ip: IPB });
    const enrolCode = code(enrol.secret, w.step());
    const encPu3 = String((await staffRow(w, pu3.account.id))?.totp_secret_enc);
    expect((await m.send('delete', SESSION, { cookie: enrol.cookie, ip: IPB })).status).toBe(204);
    // (c) PU3 logs in with a recovery code.
    const step1 = await w.step1(m, pu3, { ip: IPB });
    const second = await m.send('post', SECOND_FACTOR, {
      body: { recoveryCode: at(enrol.recoveryCodes, 0) },
      cookie: step1.pending ?? '',
      ip: IPB,
    });
    expect(second.status).toBe(204);
    // (d) SA1 resets the 2FA of PU3.
    const reset = await m.send('post', `${STAFF}/${pu3.account.id}/totp-reset`, {
      cookie,
      body: { reason: 'Phone lost' },
    });
    expect(reset.status).toBe(204);

    const changes = await w.auditChanges();
    const events = await w.auditEvents();
    // A null value stays null. jsonb gives the keys in its own order.
    const redacted = (value: unknown): boolean =>
      value === null ||
      [true, false].some(
        (changed) => JSON.stringify(value) === JSON.stringify({ changed, redacted: true }),
      );
    const columns: Record<string, string[]> = {
      staff_account: ['password_hash', 'totp_secret_enc'],
      staff_recovery_code: ['code_hash'],
    };
    for (const change of changes) {
      for (const column of columns[String(change.table_name)] ?? []) {
        for (const image of [change.old_row, change.new_row] as (Row | null)[]) {
          if (image !== null) expect(redacted(image[column])).toBe(true);
        }
      }
    }
    // The real values of the other columns.
    const accountChanges = changes.filter((change) => change.table_name === 'staff_account');
    const pu4Insert = accountChanges.find(
      (change) =>
        change.operation === 'INSERT' && (change.new_row as Row).email === 'pu4@prb.example.test',
    );
    expect(pu4Insert?.new_row).toMatchObject({ role: 'prb_user', status: 'active' });
    const pu3Rows = accountChanges.filter(
      (change) => change.operation === 'UPDATE' && (change.new_row as Row).id === pu3.account.id,
    );
    expect(pu3Rows.some((change) => (change.new_row as Row).totp_enabled_at !== null)).toBe(true);
    const last = pu3Rows.at(-1);
    expect((last?.old_row as Row).totp_enabled_at).not.toBeNull();
    expect((last?.new_row as Row).totp_enabled_at).toBeNull();
    const codeUpdates = changes.filter(
      (change) => change.table_name === 'staff_recovery_code' && change.operation === 'UPDATE',
    );
    expect(codeUpdates).toHaveLength(10);
    expect(codeUpdates.every((change) => (change.new_row as Row).used_at !== null)).toBe(true);

    const hashes = await w.asMigrator(
      async (c) =>
        (await c.query<{ code_hash: string }>('select code_hash from staff_recovery_code')).rows,
    );
    const plain = enrol.recoveryCodes.map((text) => text.replace(/-/g, ''));
    expectNoSecret(JSON.stringify([events, changes]), [
      Q1,
      Q6,
      '$argon2id$',
      sa1Code,
      enrolCode,
      sa1.totpSecret ?? '',
      enrol.secret,
      encBefore,
      encPu3,
      initialPassword,
      ...enrol.recoveryCodes,
      ...plain,
      ...hashes.map((one) => one.code_hash),
      tokenOf(cookie),
      tokenOf(enrol.cookie),
      w.env.STAFF_SESSION_HMAC_KEY ?? '',
      w.env.STAFF_TOTP_KEY ?? '',
    ]);
  });
});
