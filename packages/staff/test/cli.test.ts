// The command create-super-admin (R1-07) on a real database: runStaffCli with the env of the
// migrator login. The command makes the first super admin in 1 withAudit transaction.
import { verifyPassword } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { withAdmin } from '@prb/test-world';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  enableTotp,
  insertRecoveryCodes,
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

beforeAll(async () => {
  world = await startStaffWorld();
});

afterAll(async () => {
  await world.pg.stop();
});

// Each test starts with no staff row (a delete with no trigger).
beforeEach(async () => {
  await world.pg.guardOff(CENTRAL, async (admin) => {
    await admin.query(
      'delete from staff_recovery_code; delete from staff_permission_grant; delete from staff_account',
    );
  });
});

interface Run {
  code: number;
  out: string[];
  err: string[];
}

// now: the time of the command (default: the clock).
async function run(args: readonly string[], now?: Date): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runStaffCli(
    args,
    { MIGRATION_DATABASE_URL: world.pg.migratorUrl },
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
        `select totp_secret_enc is not null as secret, totp_enabled_at is not null as enabled,
          (select count(*)::int from staff_recovery_code where account_id = $1 and used_at is null) as unused
          from staff_account where id = $1`,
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
    expect(result.out).toHaveLength(1);
    expect(JSON.parse(result.out[0] ?? '')).toEqual({
      event: 'staff_totp_reset_cli',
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
    await seedStaff(world, 'super_admin', 'sa3@prb.example.test');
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
      expect(result.out).toEqual([]);
      expect(result.err.map((line) => JSON.parse(line) as unknown)).toEqual([{ error: code }]);
      expect(result.err.join('\n')).not.toContain(email);
      expect(await counts()).toEqual(before);
      expect(await accounts()).toEqual(rows);
    }
    expect(await totpOf(pa.id)).toEqual({ secret: true, enabled: true, unused: 2 });
    expect(await totpOf(off.id)).toEqual({ secret: true, enabled: true, unused: 2 });
  });
});
