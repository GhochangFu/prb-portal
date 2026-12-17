// The command create-super-admin (R1-07) on a real database: runStaffCli with the env of the
// migrator login. The command makes the first super admin in 1 withAudit transaction. The command
// reset-super-admin-2fa also clears the login limit in a Redis of its own (TC-R1-46-74).
import { createHmac, randomBytes } from 'node:crypto';
import {
  loginTrustAccountHash,
  loginTrustGenerationKey,
  loginTrustIndexKey,
  loginTrustRecordKey,
  verifyPassword,
} from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { startOwnRedis, type OwnRedis } from '@prb/testing';
import { withAdmin } from '@prb/test-world';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  enableTotp,
  insertRecoveryCodes,
  resetSuperAdminTotp,
  runStaffCli,
  setTotpSecret,
  updateStaffStatus,
  type StaffAccount,
  type StaffRole,
} from '../src/index.js';
import {
  CENTRAL,
  SEED_CONTEXT,
  T0,
  fakeCodeHash,
  fakeSecretEnc,
  seedStaff,
  startStaffWorld,
  type StaffWorld,
} from './support/world.js';

const FIRST_PASSWORD_LINE = /^first password: ([A-HJ-NP-Za-km-z2-9]{20})$/;

let world: StaffWorld;
let ownRedis: OwnRedis;
let redis: Redis;
// The HMAC key of the key names of the login limit (STAFF_SESSION_HMAC_KEY of the API), new for each run.
const HMAC_KEY = randomBytes(32).toString('hex');

beforeAll(async () => {
  world = await startStaffWorld();
  ownRedis = await startOwnRedis();
  redis = new Redis(ownRedis.url);
});

afterAll(async () => {
  redis.disconnect();
  await ownRedis.stop();
  await world.pg.stop();
});

// Each test starts with no staff row (a delete with no trigger).
beforeEach(async () => {
  await world.pg.guardOff(CENTRAL, async (admin) => {
    await admin.query(
      'delete from staff_recovery_code; delete from staff_permission_grant; delete from staff_account',
    );
  });
  await redis.flushall();
});

interface Run {
  code: number;
  out: string[];
  err: string[];
}

// now: the time of the command (default: the clock).
async function run(args: readonly string[], now?: Date, env: NodeJS.ProcessEnv = {}): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runStaffCli(
    args,
    {
      MIGRATION_DATABASE_URL: world.pg.migratorUrl,
      REDIS_URL: ownRedis.url,
      STAFF_SESSION_HMAC_KEY: HMAC_KEY,
      ...env,
    },
    {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
    },
    now === undefined ? {} : { now: () => now },
  );
  return { code, out, err };
}

async function adminRows<R>(run: (admin: pg.Client) => Promise<{ rows: R[] }>): Promise<R[]> {
  return withAdmin(world.pg, CENTRAL, async (admin) => (await run(admin)).rows);
}

interface AccountRow {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  password_must_change: boolean;
  first_password_expires_at: Date | null;
  totp_enabled_at: Date | null;
  password_hash: string;
}

async function accounts(): Promise<AccountRow[]> {
  return adminRows((admin) =>
    admin.query<AccountRow>(
      'select id::text as id, email, name, role, status, password_must_change, first_password_expires_at, totp_enabled_at, password_hash from staff_account order by email',
    ),
  );
}

async function counts(): Promise<{ change: number; event: number }> {
  const rows = await adminRows((admin) =>
    admin.query<{ change: number; event: number }>(
      'select (select count(*)::int from audit_change) as change, (select count(*)::int from audit_event) as event',
    ),
  );
  return rows[0] ?? { change: 0, event: 0 };
}

async function maxIds(): Promise<{ change: number; event: number }> {
  const rows = await adminRows((admin) =>
    admin.query<{ change: number; event: number }>(
      'select (select coalesce(max(id), 0)::int from audit_change) as change, (select coalesce(max(id), 0)::int from audit_event) as event',
    ),
  );
  return rows[0] ?? { change: 0, event: 0 };
}

function firstPasswordOf(result: Run): string {
  const match = FIRST_PASSWORD_LINE.exec(result.out[1] ?? '');
  if (match?.[1] === undefined) throw new Error('no first password line');
  return match[1];
}

describe('create-super-admin', () => {
  it('TC-R1-07-11 the command makes the first super admin and 1 audit event', async () => {
    const before = await maxIds();
    const start = Date.now();
    const result = await run([
      'create-super-admin',
      '--email',
      'sa1@prb.example.test',
      '--name',
      'RINA DAS',
    ]);
    const end = Date.now();

    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(result.out).toHaveLength(3);
    expect(result.out[0]).toBe('super admin sa1@prb.example.test: created');
    expect(result.out[1]).toMatch(FIRST_PASSWORD_LINE);
    const firstPassword = firstPasswordOf(result);
    // The first password is a one-time password: it expires after
    // STAFF_FIRST_PASSWORD_TTL_SECONDS (default 72 h).
    const expires = /^the first password expires at (\S+Z)$/.exec(result.out[2] ?? '')?.[1];
    expect(expires).toBeDefined();
    const expiresAt = Date.parse(expires ?? '');
    expect(expiresAt).toBeGreaterThanOrEqual(start + 259_200_000 - 1000);
    expect(expiresAt).toBeLessThanOrEqual(end + 259_200_000);

    const rows = await accounts();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    expect(row).toMatchObject({
      email: 'sa1@prb.example.test',
      name: 'RINA DAS',
      role: 'super_admin',
      status: 'active',
      password_must_change: true,
      totp_enabled_at: null,
    });
    expect(row.first_password_expires_at?.getTime()).toBe(expiresAt);
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(row.password_hash, firstPassword)).toBe(true);

    const events = await adminRows((admin) =>
      admin.query<{
        action: string;
        actor_role: string;
        actor_id: string | null;
        ip: string | null;
        object_type: string;
        object_id: string;
        new_value: unknown;
      }>(
        'select action, actor_role, actor_id::text as actor_id, ip::text as ip, object_type, object_id, new_value from audit_event where id > $1 order by id',
        [before.event],
      ),
    );
    expect(events).toEqual([
      {
        action: 'staff.bootstrap_super_admin',
        actor_role: 'system',
        actor_id: null,
        ip: null,
        object_type: 'staff_account',
        object_id: row.id,
        new_value: { email: 'sa1@prb.example.test', name: 'RINA DAS', role: 'super_admin' },
      },
    ]);

    const changes = await adminRows((admin) =>
      admin.query<{ table_name: string; operation: string; new_row: Record<string, unknown> }>(
        'select table_name, operation, new_row from audit_change where id > $1 order by id',
        [before.change],
      ),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.table_name).toBe('staff_account');
    expect(changes[0]?.operation).toBe('INSERT');
    expect(changes[0]?.new_row.password_hash).toEqual({ redacted: true, changed: true });

    const texts = await adminRows((admin) =>
      admin.query<{ t: string }>(
        'select pg_catalog.row_to_json(c)::text as t from audit_change c where id > $1 union all select pg_catalog.row_to_json(e)::text from audit_event e where id > $2',
        [before.change, before.event],
      ),
    );
    expect(texts).toHaveLength(2);
    for (const { t } of texts) {
      expect(t).not.toContain(firstPassword);
      expect(t).not.toContain(row.password_hash);
    }
  });

  it('TC-R1-07-12 the command refuses when an active super admin exists', async () => {
    const args = ['create-super-admin', '--email', 'new@prb.example.test', '--name', 'NEW ADMIN'];

    // (a) An active super admin exists.
    const sa1 = await seedStaff(world, 'super_admin');
    const before = await counts();
    const refused = await run(args, T0);
    expect(refused.code).toBe(1);
    expect(refused.out).toEqual([]);
    expect(refused.err.join('\n')).toContain('a super admin exists');
    expect((await accounts()).map((row) => row.id)).toEqual([sa1.id]);
    expect(await counts()).toEqual(before);

    // (b) Only a prb_admin.
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query('delete from staff_account');
    });
    await seedStaff(world, 'prb_admin');
    const created = await run(args);
    expect(created.code).toBe(0);
    expect(created.err).toEqual([]);
    expect((await accounts()).filter((row) => row.role === 'super_admin')).toHaveLength(1);

    // (c) Only a disabled super admin: only an active super admin stops the command.
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query('delete from staff_account');
    });
    const old = await seedStaff(world, 'super_admin');
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query('update staff_account set status = $1 where id = $2', ['disabled', old.id]);
    });
    const again = await run(args);
    expect(again.code).toBe(0);
    expect(again.err).toEqual([]);
    const supers = (await accounts()).filter((row) => row.role === 'super_admin');
    expect(supers.map((row) => row.status).sort()).toEqual(['active', 'disabled']);
  });

  it('TC-R1-07-12 [expired first password] a super admin whose first password expired does not stop the command', async () => {
    // seedStaff makes a first password that ends at T0 + 72 h.
    const end = T0.getTime() + 259_200_000;
    const old = await seedStaff(world, 'super_admin', 'sa@prb.example.test');
    const args = ['create-super-admin', '--email', 'sa@prb.example.test', '--name', 'NEW ADMIN'];

    // (a) At the end of the first password, the account can still log in: the command refuses.
    const refused = await run(args, new Date(end - 1000));
    expect(refused.code).toBe(1);
    expect(refused.err.join('\n')).toContain('a super admin exists');

    // (b) After the end, the command disables the old account and makes a new one with the same
    // e-mail, in 1 audit event.
    const before = await maxIds();
    const created = await run(args, new Date(end + 1000));
    expect(created.code).toBe(0);
    expect(created.err).toEqual([]);
    const rows = await accounts();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === old.id)?.status).toBe('disabled');
    const fresh = rows.find((row) => row.id !== old.id);
    expect(fresh).toMatchObject({ email: 'sa@prb.example.test', status: 'active' });
    const events = await adminRows((admin) =>
      admin.query<{ action: string; object_id: string }>(
        'select action, object_id from audit_event where id > $1',
        [before.event],
      ),
    );
    expect(events).toEqual([{ action: 'staff.bootstrap_super_admin', object_id: fresh?.id }]);
    const changes = await adminRows((admin) =>
      admin.query<{ operation: string; status: string }>(
        "select operation, new_row->>'status' as status from audit_change where id > $1 order by id",
        [before.change],
      ),
    );
    expect(changes).toEqual([
      { operation: 'UPDATE', status: 'disabled' },
      { operation: 'INSERT', status: 'active' },
    ]);

    // (c) A super admin who changed the password (no first password) stops the command at any time.
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        'update staff_account set password_must_change = false, first_password_expires_at = null where id = $1',
        [fresh?.id],
      );
    });
    const late = await run(
      ['create-super-admin', '--email', 'sa2@prb.example.test', '--name', 'NEW ADMIN'],
      new Date(end + 365 * 86_400_000),
    );
    expect(late.code).toBe(1);
    expect(late.err.join('\n')).toContain('a super admin exists');
  });

  it('TC-R1-07-13 2 runs at the same time make exactly 1 super admin', async () => {
    const before = await maxIds();
    const results = await Promise.all([
      run(['create-super-admin', '--email', 'a@prb.example.test', '--name', 'ADMIN A']),
      run(['create-super-admin', '--email', 'b@prb.example.test', '--name', 'ADMIN B']),
    ]);

    expect(results.map((result) => result.code).sort()).toEqual([0, 1]);
    const loser = results.find((result) => result.code === 1);
    expect(loser?.err.join('\n')).toContain('a super admin exists');
    expect(loser?.out).toEqual([]);
    expect(await accounts()).toHaveLength(1);

    const events = await adminRows((admin) =>
      admin.query<{ action: string }>(
        'select action from audit_event where id > $1 and action = $2',
        [before.event, 'staff.bootstrap_super_admin'],
      ),
    );
    expect(events).toHaveLength(1);
  });
});

// The break-glass command reset-super-admin-2fa (R1-07, owner change 1): for an active super admin,
// the TOTP secret and the recovery codes go, in 1 withAudit transaction with the actor system. The
// sessions end at their next request: StaffGuard refuses a session of an account with no 2FA.
describe('reset-super-admin-2fa', () => {
  async function enrolled(role: StaffRole, email: string): Promise<StaffAccount> {
    const account = await seedStaff(world, role, email);
    await withAudit(world.db, { ...SEED_CONTEXT, objectId: account.id }, async (trx) => {
      const totpSecretEnc = fakeSecretEnc();
      await setTotpSecret(trx, { id: account.id, totpSecretEnc, now: T0 });
      await enableTotp(trx, { id: account.id, expectedSecretEnc: totpSecretEnc, now: T0 });
      await insertRecoveryCodes(trx, {
        accountId: account.id,
        hashes: [fakeCodeHash(), fakeCodeHash()],
        now: T0,
      });
    });
    return account;
  }

  async function totpOf(
    id: string,
  ): Promise<{ secret: boolean; enabled: boolean; unused: number }> {
    const rows = await adminRows((admin) =>
      admin.query<{ secret: boolean; enabled: boolean; unused: number }>(
        'select totp_secret_enc is not null as secret, totp_enabled_at is not null as enabled, (select count(*)::int from staff_recovery_code where account_id = $1 and used_at is null) as unused from staff_account where id = $1',
        [id],
      ),
    );
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  }

  async function eventsAfter(id: number): Promise<Record<string, unknown>[]> {
    return adminRows((admin) =>
      admin.query<Record<string, unknown>>(
        'select action, actor_id, actor_role, object_type, object_id::text as object_id from audit_event where id > $1 order by id',
        [id],
      ),
    );
  }

  it('TC-R1-07-80 [break-glass CLI] the command removes the 2FA of an active super admin and writes 1 audit event', async () => {
    const sa = await enrolled('super_admin', 'sa1@prb.example.test');
    const before = await maxIds();
    const rowsBefore = await accounts();
    const result = await run(['reset-super-admin-2fa', '--email', 'SA1@prb.example.test'], T0);

    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    // The 2FA line, and the line of the end of the trusted devices (R1-70).
    expect(result.out).toHaveLength(2);
    expect(JSON.parse(result.out[0] ?? '')).toEqual({
      event: 'staff_totp_reset_cli',
      account: sa.id,
      email: 'sa***@prb.example.test',
    });
    expect(JSON.parse(result.out[1] ?? '')).toEqual({
      event: 'staff_login_trust_revoked_cli',
      account: sa.id,
      email: 'sa***@prb.example.test',
    });
    expect(result.out.join('\n')).not.toContain('sa1@');
    expect(await totpOf(sa.id)).toEqual({ secret: false, enabled: false, unused: 0 });
    // The password and the status do not change.
    const after = (await accounts()).find((row) => row.id === sa.id);
    const was = rowsBefore.find((row) => row.id === sa.id);
    expect(after?.password_hash).toBe(was?.password_hash);
    expect(after?.status).toBe('active');
    expect(await eventsAfter(before.event)).toEqual([
      {
        action: 'staff.totp_reset_cli',
        actor_id: null,
        actor_role: 'system',
        object_type: 'staff_account',
        object_id: sa.id,
      },
    ]);
  });

  it('TC-R1-07-80 [break-glass CLI refused] an unknown e-mail, another role, a disabled account or no 2FA: exit 1 and no change', async () => {
    const pa = await enrolled('prb_admin', 'pa1@prb.example.test');
    const off = await enrolled('super_admin', 'sa2@prb.example.test');
    await withAudit(world.db, { ...SEED_CONTEXT, objectId: off.id }, async (trx) => {
      await updateStaffStatus(trx, { id: off.id, from: 'active', to: 'disabled', now: T0 });
    });
    const bare = await seedStaff(world, 'super_admin', 'sa3@prb.example.test');
    const cases: [string, string][] = [
      ['nobody@prb.example.test', 'staff_not_found'],
      ['pa1@prb.example.test', 'not_super_admin'],
      ['sa2@prb.example.test', 'staff_not_active'],
      ['sa3@prb.example.test', 'no_change'],
    ];
    for (const [email, code] of cases) {
      const before = await counts();
      const rows = await accounts();
      const result = await run(['reset-super-admin-2fa', '--email', email], T0);
      expect(result.code).toBe(1);
      // At no_change (all checks passed, no 2FA) the trusts still end (R1-70): a retry repairs an
      // end that failed after the reset.
      expect(result.out.map((line) => JSON.parse(line) as unknown)).toEqual(
        code === 'no_change'
          ? [
              {
                event: 'staff_login_trust_revoked_cli',
                account: bare.id,
                email: 'sa***@prb.example.test',
              },
            ]
          : [],
      );
      expect(result.err.map((line) => JSON.parse(line) as unknown)).toEqual([{ error: code }]);
      expect(result.err.join('\n')).not.toContain(email);
      expect(await counts()).toEqual(before);
      expect(await accounts()).toEqual(rows);
    }
    expect(await totpOf(pa.id)).toEqual({ secret: true, enabled: true, unused: 2 });
    expect(await totpOf(off.id)).toEqual({ secret: true, enabled: true, unused: 2 });
  });

  // The key names of the login limit of an account, made here from the rules of the API (R1-46):
  // HMAC-SHA256 with STAFF_SESSION_HMAC_KEY of a fixed text with the subject account:<id>.
  function limitKeys(id: string): {
    account: string;
    marks: [string, string];
    secondFactor: string;
  } {
    const subject = `account:${id}`;
    const h = (text: string) => createHmac('sha256', HMAC_KEY).update(text).digest('hex');
    return {
      account: `staff:lim:a:${h(`login-limit:account:${subject}`)}`,
      marks: [
        `staff:lim:m:${h(`login-limit:mark:${JSON.stringify([subject, 'account_ip'])}`)}`,
        `staff:lim:m:${h(`login-limit:mark:${JSON.stringify([subject, 'account'])}`)}`,
      ],
      secondFactor: `staff:try:2f:${h(`staff-subject:${subject}`)}`,
    };
  }

  // The state of the API after 20 wrong step 1 at T0 (an account lock of 60 s, a pair delay of
  // 900 s), the 2 audit marks and 5 wrong codes of the second factor (a lock of 900 s).
  async function lockLogin(id: string): Promise<void> {
    const t0 = T0.getTime();
    const keys = limitKeys(id);
    await redis.hset(keys.account, {
      count: '20',
      lastAt: String(t0),
      lockedUntil: String(t0 + 60_000),
      pairUntil: String(t0 + 900_000),
      epoch: '3',
    });
    for (const mark of keys.marks) await redis.set(mark, String(t0 + 900_000));
    await redis.hset(keys.secondFactor, {
      count: '5',
      windowStart: String(t0),
      lockedUntil: String(t0 + 900_000),
    });
  }

  async function auditAfter(id: number): Promise<Record<string, unknown>[]> {
    return adminRows((admin) =>
      admin.query<Record<string, unknown>>(
        'select action, actor_id, actor_role, object_id::text as object_id, new_value from audit_event where id > $1 order by id',
        [id],
      ),
    );
  }

  it('TC-R1-46-74 [break-glass CLI] the command also clears the login limit of the super admin, with 1 staff.login_unlock', async () => {
    const at = new Date(T0.getTime() + 10_000);
    // (a) 2FA and a login limit: both go.
    const sa = await enrolled('super_admin', 'sa1@prb.example.test');
    await lockLogin(sa.id);
    let before = await maxIds();
    const both = await run(['reset-super-admin-2fa', '--email', 'sa1@prb.example.test'], at);
    expect(both.code).toBe(0);
    expect(both.err).toEqual([]);
    expect(both.out.map((line) => JSON.parse(line) as unknown)).toEqual([
      { event: 'staff_totp_reset_cli', account: sa.id, email: 'sa***@prb.example.test' },
      { event: 'staff_login_trust_revoked_cli', account: sa.id, email: 'sa***@prb.example.test' },
      { event: 'staff_login_unlock_cli', account: sa.id, email: 'sa***@prb.example.test' },
    ]);
    expect(await totpOf(sa.id)).toEqual({ secret: false, enabled: false, unused: 0 });
    const keys = limitKeys(sa.id);
    // The epoch + 1 empties each pair hash; the count, the lock and pairUntil go.
    expect(await redis.hgetall(keys.account)).toEqual({ epoch: '4' });
    expect(await redis.exists(...keys.marks, keys.secondFactor)).toBe(0);
    const system = { actor_id: null, actor_role: 'system', object_id: sa.id };
    expect(await auditAfter(before.event)).toEqual([
      { action: 'staff.totp_reset_cli', ...system, new_value: null },
      { action: 'staff.login_unlock', ...system, new_value: { by: 'totp_reset_cli' } },
    ]);

    // (b) No 2FA, but a login limit: only the clear and its audit event.
    const bare = await seedStaff(world, 'super_admin', 'sa2@prb.example.test');
    await lockLogin(bare.id);
    before = await maxIds();
    const unlockOnly = await run(['reset-super-admin-2fa', '--email', 'sa2@prb.example.test'], at);
    expect(unlockOnly.code).toBe(0);
    expect(unlockOnly.out.map((line) => JSON.parse(line) as unknown)).toEqual([
      { event: 'staff_login_trust_revoked_cli', account: bare.id, email: 'sa***@prb.example.test' },
      { event: 'staff_login_unlock_cli', account: bare.id, email: 'sa***@prb.example.test' },
    ]);
    expect(await redis.hgetall(limitKeys(bare.id).account)).toEqual({ epoch: '4' });
    expect(await auditAfter(before.event)).toEqual([
      {
        action: 'staff.login_unlock',
        actor_id: null,
        actor_role: 'system',
        object_id: bare.id,
        new_value: { by: 'totp_reset_cli' },
      },
    ]);
    // A 2nd run has nothing to change: no_change.
    const again = await run(['reset-super-admin-2fa', '--email', 'sa2@prb.example.test'], at);
    expect(again.code).toBe(1);
    expect(again.err).toEqual(['{"error":"no_change"}']);
    expect(again.out.map((line) => JSON.parse(line) as unknown)).toEqual([
      { event: 'staff_login_trust_revoked_cli', account: bare.id, email: 'sa***@prb.example.test' },
    ]);

    // (c) Another role with a login limit: refused, and Redis does not change.
    const pa = await enrolled('prb_admin', 'pa1@prb.example.test');
    await lockLogin(pa.id);
    const paKeys = limitKeys(pa.id);
    const paState = await redis.hgetall(paKeys.account);
    const counted = await counts();
    const refused = await run(['reset-super-admin-2fa', '--email', 'pa1@prb.example.test'], at);
    expect(refused.code).toBe(1);
    expect(refused.err).toEqual(['{"error":"not_super_admin"}']);
    expect(await redis.hgetall(paKeys.account)).toEqual(paState);
    expect(await redis.exists(...paKeys.marks, paKeys.secondFactor)).toBe(3);
    expect(await counts()).toEqual(counted);

    // (d) Redis has no key name with an account ID or an e-mail.
    for (const key of await redis.keys('*')) {
      for (const text of [sa.id, bare.id, pa.id, '@prb.example.test']) {
        expect(key).not.toContain(text);
      }
    }
  });

  it('TC-R1-46-74 [break-glass CLI settings] no REDIS_URL, no STAFF_SESSION_HMAC_KEY or a Redis that does not answer: exit 1 and no change', async () => {
    const sa = await enrolled('super_admin', 'sa1@prb.example.test');
    await lockLogin(sa.id);
    const keys = limitKeys(sa.id);
    const state = await redis.hgetall(keys.account);
    for (const [env, line] of [
      [{ REDIS_URL: undefined }, 'Invalid or missing settings: REDIS_URL'],
      [
        { STAFF_SESSION_HMAC_KEY: undefined },
        'Invalid or missing settings: STAFF_SESSION_HMAC_KEY',
      ],
      [{ REDIS_URL: 'redis://:redis-pw-cli@127.0.0.1:1' }, undefined],
    ] as const) {
      const before = await counts();
      const result = await run(
        ['reset-super-admin-2fa', '--email', 'sa1@prb.example.test'],
        T0,
        env,
      );
      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(result.err).toHaveLength(1);
      if (line !== undefined) expect(result.err).toEqual([line]);
      expect(result.err.join('\n')).not.toContain('redis-pw-cli');
      expect(result.err.join('\n')).not.toContain(HMAC_KEY);
      expect(await counts()).toEqual(before);
      expect(await totpOf(sa.id)).toEqual({ secret: true, enabled: true, unused: 2 });
      expect(await redis.hgetall(keys.account)).toEqual(state);
    }
  });
  // 2 trust records of the account and its index, written with the key functions of the API
  // (R1-70, prefix staff:trust:). Gives the record keys.
  async function trustRecords(id: string): Promise<string[]> {
    const deps = { hmacKey: HMAC_KEY, prefix: 'staff:trust:' };
    const at = T0.getTime() - 3_600_000;
    const records = [0, 1].map((n) => loginTrustRecordKey(deps, `token-${String(n)}-of-the-test`));
    for (const [n, record] of records.entries()) {
      await redis.hset(record, {
        acct: loginTrustAccountHash(deps, id),
        pw: 'a'.repeat(64),
        gen: '0',
        createdAt: String(at + n),
        endsAt: String(at + n + 2_592_000_000),
      });
      await redis.zadd(loginTrustIndexKey(deps, id), at + n, record);
    }
    return records;
  }

  it('TC-R1-70-47 [break-glass CLI] the command ends the trusts of the super admin', async () => {
    const deps = { hmacKey: HMAC_KEY, prefix: 'staff:trust:' };
    const sa = await enrolled('super_admin', 'sa1@prb.example.test');
    const records = await trustRecords(sa.id);
    const result = await run(
      ['reset-super-admin-2fa', '--email', 'sa1@prb.example.test'],
      new Date(T0.getTime() - 10_000),
    );
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(await redis.exists(...records, loginTrustIndexKey(deps, sa.id))).toBe(0);
    // The end runs once, after the TOTP transaction.
    const generation = loginTrustGenerationKey(deps, sa.id);
    expect(await redis.get(generation)).toBe('1');
    const ttl = await redis.ttl(generation);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(2_592_060);
    const lines = result.out
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'staff_login_trust_revoked_cli');
    expect(lines).toEqual([
      { event: 'staff_login_trust_revoked_cli', account: sa.id, email: 'sa***@prb.example.test' },
    ]);
    for (const line of result.out) expect(line).not.toContain('sa1@prb.example.test');

    // A new database with the same Given and no REDIS_URL: exit 1 and no change.
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        'delete from staff_recovery_code; delete from staff_permission_grant; delete from staff_account',
      );
    });
    await redis.flushall();
    const again = await enrolled('super_admin', 'sa1@prb.example.test');
    const kept = await trustRecords(again.id);
    const before = await counts();
    const refused = await run(['reset-super-admin-2fa', '--email', 'sa1@prb.example.test'], T0, {
      REDIS_URL: undefined,
    });
    expect(refused.code).toBe(1);
    expect(await counts()).toEqual(before);
    expect(await totpOf(again.id)).toEqual({ secret: true, enabled: true, unused: 2 });
    expect(await redis.exists(...kept, loginTrustIndexKey(deps, again.id))).toBe(3);
  });

  // The command with a trust revoke whose calls number `failing` (from 1) fail with a Redis error;
  // the other calls run the real script.
  async function runFailing(
    email: string,
    now: Date,
    failing: number[],
  ): Promise<Run & { calls: number }> {
    let calls = 0;
    const out: string[] = [];
    const err: string[] = [];
    const code = await runStaffCli(
      ['reset-super-admin-2fa', '--email', email],
      {
        MIGRATION_DATABASE_URL: world.pg.migratorUrl,
        REDIS_URL: ownRedis.url,
        STAFF_SESSION_HMAC_KEY: HMAC_KEY,
      },
      { out: (line) => out.push(line), err: (line) => err.push(line) },
      {
        now: () => now,
        resetTotp: (db, input) => {
          const trust = input.trust;
          if (trust === undefined) throw new Error('no trust revoke');
          return resetSuperAdminTotp(db, {
            ...input,
            trust: {
              revokeAll: async (id) => {
                calls += 1;
                if (failing.includes(calls)) throw new Error('redis down');
                await trust.revokeAll(id);
              },
            },
          });
        },
      },
    );
    return { code, out, err, calls };
  }

  // Each key of Redis with its value (DUMP) and whether it has a TTL.
  async function redisState(): Promise<[string, string, boolean][]> {
    const keys = (await redis.keys('*')).sort();
    const state: [string, string, boolean][] = [];
    for (const key of keys) {
      const value = await redis.dumpBuffer(key);
      state.push([key, value.toString('hex'), (await redis.ttl(key)) > 0]);
    }
    return state;
  }

  it('TC-R1-70-47 (d) [break-glass CLI] a revoke error after the reset gives exit 1, and a retry gives no_change and ends the trusts', async () => {
    const deps = { hmacKey: HMAC_KEY, prefix: 'staff:trust:' };
    const sa = await enrolled('super_admin', 'sa1@prb.example.test');
    const records = await trustRecords(sa.id);
    const before = await counts();
    const failed = await runFailing('sa1@prb.example.test', new Date(T0.getTime() - 10_000), [1]);
    expect(failed.code).toBe(1);
    expect(failed.out).toEqual([]);
    expect(failed.err).toEqual(['unexpected error: redis down']);
    expect(failed.calls).toBe(1);
    // The 2FA is removed (1 staff.totp_reset_cli); the trusts are still there.
    expect((await counts()).event).toBe(before.event + 1);
    expect(await totpOf(sa.id)).toEqual({ secret: false, enabled: false, unused: 0 });
    expect(await redis.exists(...records, loginTrustIndexKey(deps, sa.id))).toBe(3);

    const counted = await counts();
    const retry = await run(
      ['reset-super-admin-2fa', '--email', 'sa1@prb.example.test'],
      new Date(T0.getTime() - 5_000),
    );
    expect(retry.code).toBe(1);
    expect(retry.err).toEqual(['{"error":"no_change"}']);
    expect(retry.out.map((line) => JSON.parse(line) as unknown)).toEqual([
      { event: 'staff_login_trust_revoked_cli', account: sa.id, email: 'sa***@prb.example.test' },
    ]);
    expect(await counts()).toEqual(counted);
    expect(await redis.exists(...records, loginTrustIndexKey(deps, sa.id))).toBe(0);
    expect(await redis.get(loginTrustGenerationKey(deps, sa.id))).toBe('1');
  });

  it('TC-R1-70-47 (f) [break-glass CLI refused] an unknown e-mail, another role or a disabled account with a 2FA and a trust: exit 1 and no Redis write', async () => {
    const deps = { hmacKey: HMAC_KEY, prefix: 'staff:trust:' };
    const pa = await enrolled('prb_admin', 'pa1@prb.example.test');
    const off = await enrolled('super_admin', 'sa2@prb.example.test');
    await withAudit(world.db, { ...SEED_CONTEXT, objectId: off.id }, async (trx) => {
      await updateStaffStatus(trx, { id: off.id, from: 'active', to: 'disabled', now: T0 });
    });
    // The trust records of PA1 (a 2FA and a trust); a disabled super admin with a 2FA.
    const paRecords = await trustRecords(pa.id);
    await lockLogin(pa.id);
    for (const [email, code] of [
      ['nobody@prb.example.test', 'staff_not_found'],
      ['pa1@prb.example.test', 'not_super_admin'],
      ['sa2@prb.example.test', 'staff_not_active'],
    ] as const) {
      const before = await counts();
      const state = await redisState();
      const result = await runFailing(email, T0, []);
      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(result.err).toEqual([JSON.stringify({ error: code })]);
      expect(result.calls).toBe(0);
      expect(await counts()).toEqual(before);
      expect(await redisState()).toEqual(state);
    }
    expect(await redis.exists(...paRecords, loginTrustIndexKey(deps, pa.id))).toBe(3);
    expect(await redis.exists(loginTrustGenerationKey(deps, pa.id))).toBe(0);
    expect(await redis.exists(loginTrustGenerationKey(deps, off.id))).toBe(0);
    expect(await totpOf(pa.id)).toEqual({ secret: true, enabled: true, unused: 2 });
    expect(await totpOf(off.id)).toEqual({ secret: true, enabled: true, unused: 2 });
  });
});
