// The staff store (R1-07): the reads and the writes of staff_account, staff_permission_grant and
// staff_recovery_code, as prb_app. Each write runs in withAudit with a system context; the audit
// trigger writes a marker in place of password_hash, totp_secret_enc and code_hash.
import { randomUUID } from 'node:crypto';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { rejection, withAdmin } from '@prb/test-world';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  STAFF_OBJECT_TYPE,
  StaffConflictError,
  StaffStoreError,
  UNKNOWN_DRIVE_CONSTRAINT,
  activeGrants,
  activeGrantsOf,
  activeSuperAdmins,
  clearTotp,
  countActiveSuperAdmins,
  enableTotp,
  findGrant,
  findStaffByEmail,
  findStaffById,
  findStaffNames,
  findStaffRoleAndStatus,
  insertGrant,
  insertRecoveryCodes,
  insertStaffAccount,
  listStaff,
  lockSuperAdmins,
  revokeGrant,
  setTotpSecret,
  updateStaffPassword,
  updateStaffRole,
  updateStaffStatus,
  useRecoveryCode,
} from '../src/index.js';
import {
  CENTRAL,
  DRIVE,
  SEED_CONTEXT,
  T0,
  fakeCodeHash,
  fakeHash,
  fakeSecretEnc,
  newEmail,
  seedStaff,
  startStaffWorld,
  type StaffWorld,
} from './support/world.js';

const REDACTED_CHANGED = { redacted: true, changed: true };
const REDACTED_SAME = { redacted: true, changed: false };
const T1 = new Date(T0.getTime() + 60_000);
const T2 = new Date(T0.getTime() + 120_000);
// The end of a first password: T0 plus the default of STAFF_FIRST_PASSWORD_TTL_SECONDS (72 h).
const FIRST_END = new Date(T0.getTime() + 259_200_000);
const FIRST_END_2 = new Date(T2.getTime() + 259_200_000);

let world: StaffWorld;

beforeAll(async () => {
  world = await startStaffWorld();
});

afterAll(async () => {
  await world.pg.stop();
});

interface ChangeRow {
  table_name: string;
  operation: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

// The rows of 1 query of a superuser client on prb_central.
async function adminRows<R>(run: (admin: pg.Client) => Promise<{ rows: R[] }>): Promise<R[]> {
  return withAdmin(world.pg, CENTRAL, async (admin) => (await run(admin)).rows);
}

async function maxIds(): Promise<{ change: number; event: number }> {
  const rows = await adminRows((admin) =>
    admin.query<{ change: number; event: number }>(
      'select (select coalesce(max(id), 0)::int from audit_change) as change, (select coalesce(max(id), 0)::int from audit_event) as event',
    ),
  );
  return rows[0] ?? { change: 0, event: 0 };
}

// The audit_change rows of the table with an id above `after`, in order.
async function changesOf(table: string, after: number): Promise<ChangeRow[]> {
  return adminRows((admin) =>
    admin.query<ChangeRow>(
      'select table_name, operation, old_row, new_row from audit_change where table_name = $1 and id > $2 order by id',
      [table, after],
    ),
  );
}

// The full text of each row of audit_change and audit_event.
async function auditTexts(): Promise<string> {
  const rows = await adminRows((admin) =>
    admin.query<{ t: string }>(
      'select pg_catalog.row_to_json(c)::text as t from audit_change c union all select pg_catalog.row_to_json(e)::text from audit_event e',
    ),
  );
  return rows.map((row) => row.t).join('\n');
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe('the staff store', () => {
  it('TC-R1-105-90 (store) findStaffNames gives the name of each known ID, also of a disabled account', async () => {
    const [a, b] = [await seedStaff(world, 'prb_admin'), await seedStaff(world, 'prb_admin')];
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      updateStaffStatus(trx, { id: b.id, from: 'active', to: 'disabled', now: T1 }),
    );
    const names = await findStaffNames(world.db, [a.id, b.id, a.id, randomUUID(), 'abc', '']);
    expect([...names].sort()).toEqual(
      [
        [a.id, a.name],
        [b.id, b.name],
      ].sort(),
    );
    expect(await findStaffNames(world.db, [])).toEqual(new Map());
    expect(await findStaffNames(world.db, ["' or 1=1--"])).toEqual(new Map());
  });

  it('TC-R1-108-119 (staff) activeSuperAdmins gives the ID and the e-mail of the active super admins only', async () => {
    const [one, two, off] = [
      await seedStaff(world, 'super_admin'),
      await seedStaff(world, 'super_admin'),
      await seedStaff(world, 'super_admin'),
    ];
    const others = [
      await seedStaff(world, 'prb_admin'),
      await seedStaff(world, 'prb_user'),
      await seedStaff(world, 'vle_operator'),
    ];
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      updateStaffStatus(trx, { id: off.id, from: 'active', to: 'disabled', now: T1 }),
    );
    const found = await activeSuperAdmins(world.db);
    for (const { id, email } of [one, two]) {
      expect(found.filter((row) => row.id === id)).toStrictEqual([{ id, email }]);
    }
    const ids = found.map(({ id }) => id);
    for (const { id } of [off, ...others]) {
      expect(ids).not.toContain(id);
    }
  });

  it('TC-R1-108-95 (staff) findStaffRoleAndStatus reads with the few rights of prb_recorder', async () => {
    const sa = await seedStaff(world, 'super_admin');
    const off = await seedStaff(world, 'prb_admin');
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      updateStaffStatus(trx, { id: off.id, from: 'active', to: 'disabled', now: T1 }),
    );
    const recorder = openDatabase<unknown>(parseConnectionUrl(world.pg.recorderUrl), 1);
    expect(await findStaffRoleAndStatus(recorder, sa.id)).toStrictEqual({
      id: sa.id,
      role: 'super_admin',
      status: 'active',
    });
    expect(await findStaffRoleAndStatus(recorder, off.id)).toStrictEqual({
      id: off.id,
      role: 'prb_admin',
      status: 'disabled',
    });
    for (const id of [randomUUID(), 'abc', '', "' or 1=1--"]) {
      expect(await findStaffRoleAndStatus(recorder, id)).toBeUndefined();
    }
    // The read of a full account needs columns that this login does not have.
    expect(await rejection(findStaffById(recorder, sa.id))).toMatchObject({ code: '42501' });
    await recorder.destroy();
  });

  it('TC-R1-07-69 (store) a second account with the same e-mail in another case gives StaffConflictError', async () => {
    const email = newEmail('pa');
    const first = await seedStaff(world, 'prb_admin', email);
    const before = await maxIds();

    const error = await rejection(seedStaff(world, 'prb_user', email.toUpperCase()));
    expect(error).toBeInstanceOf(StaffConflictError);
    const conflict = error as StaffConflictError;
    expect(conflict.kind).toBe('email');
    expect(conflict.message).toBe('staff_conflict');
    expect(conflict.message).not.toContain('@');
    expect(JSON.stringify(conflict)).not.toContain(email.split('@')[0]);

    const rows = await adminRows((admin) =>
      admin.query<{ id: string }>(
        'select id::text as id from staff_account where lower(email) = $1',
        [email],
      ),
    );
    expect(rows).toEqual([{ id: first.id }]);
    expect(await maxIds()).toEqual(before);
    expect((await findStaffByEmail(world.db, email))?.id).toBe(first.id);
    expect(await findStaffByEmail(world.db, newEmail('none'))).toBeUndefined();
  });

  it('TC-R1-07-69 (store, disabled) a disabled account does not hold its e-mail, and findStaffByEmail gives the active account', async () => {
    const email = newEmail('pu');
    const old = await seedStaff(world, 'prb_user', email);
    const off = (trx: Parameters<Parameters<typeof withAudit>[2]>[0]) =>
      updateStaffStatus(trx, { id: old.id, from: 'active', to: 'disabled', now: T0 });
    expect(await withAudit(world.db, SEED_CONTEXT, off)).toBe(true);
    // Only a disabled account: findStaffByEmail gives it (step 1 refuses it as not active).
    expect((await findStaffByEmail(world.db, email))?.id).toBe(old.id);

    const fresh = await seedStaff(world, 'prb_user', email.toUpperCase());
    expect((await findStaffByEmail(world.db, email))?.id).toBe(fresh.id);

    // 2 active accounts cannot have the same e-mail: the enable gives StaffConflictError.
    const error = await rejection(
      withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id: old.id, from: 'disabled', to: 'active', now: T0 }),
      ),
    );
    expect(error).toBeInstanceOf(StaffConflictError);
    expect((error as StaffConflictError).kind).toBe('email');
    expect((await findStaffById(world.db, old.id))?.status).toBe('disabled');
  });

  it('TC-R1-07-78 (store) a second active grant with the same scope gives StaffConflictError', async () => {
    const pu = await seedStaff(world, 'prb_user');
    const scope = { driveCode: DRIVE, boardCode: 'WBBSE', venueCode: null };
    const grant = await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertGrant(trx, {
        ...scope,
        id: randomUUID(),
        accountId: pu.id,
        code: 'board.read',
        now: T0,
      }),
    );
    expect(grant).toEqual({
      ...scope,
      id: grant.id,
      accountId: pu.id,
      code: 'board.read',
      grantedAt: T0,
      revokedAt: null,
    });

    const error = await rejection(
      withAudit(world.db, SEED_CONTEXT, (trx) =>
        insertGrant(trx, {
          ...scope,
          id: randomUUID(),
          accountId: pu.id,
          code: 'board.read',
          now: T1,
        }),
      ),
    );
    expect(error).toBeInstanceOf(StaffConflictError);
    expect((error as StaffConflictError).kind).toBe('grant');
    expect((error as StaffConflictError).message).toBe('staff_conflict');

    // Another scope of the same code passes.
    const other = await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertGrant(trx, {
        driveCode: DRIVE,
        boardCode: null,
        venueCode: 'V01',
        id: randomUUID(),
        accountId: pu.id,
        code: 'board.read',
        now: T1,
      }),
    );
    expect(other.venueCode).toBe('V01');

    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        revokeGrant(trx, { id: grant.id, accountId: pu.id, now: T1 }),
      ),
    ).toBe(true);
    const again = await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertGrant(trx, {
        ...scope,
        id: randomUUID(),
        accountId: pu.id,
        code: 'board.read',
        now: T2,
      }),
    );
    expect(again.revokedAt).toBeNull();
    expect((await activeGrantsOf(world.db, pu.id)).map((g) => g.id).sort()).toEqual(
      [other.id, again.id].sort(),
    );
    const all = await activeGrants(world.db);
    expect(all.map((g) => g.id)).toEqual(expect.arrayContaining([other.id, again.id]));
    expect(all.map((g) => g.id)).not.toContain(grant.id);
  });

  it('TC-R1-08-41 (store) insertGrant writes a grant with no drive, and a second one is a conflict', async () => {
    const pu = await seedStaff(world, 'prb_user');
    const before = await maxIds();
    const scope = { driveCode: null, boardCode: null, venueCode: null };
    const grant = await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertGrant(trx, {
        ...scope,
        id: randomUUID(),
        accountId: pu.id,
        code: 'duplicate.check',
        now: T0,
      }),
    );
    expect(grant).toEqual({
      ...scope,
      id: grant.id,
      accountId: pu.id,
      code: 'duplicate.check',
      grantedAt: T0,
      revokedAt: null,
    });
    expect(await activeGrantsOf(world.db, pu.id)).toEqual([grant]);

    const error = await rejection(
      withAudit(world.db, SEED_CONTEXT, (trx) =>
        insertGrant(trx, {
          ...scope,
          id: randomUUID(),
          accountId: pu.id,
          code: 'duplicate.check',
          now: T1,
        }),
      ),
    );
    expect(error).toBeInstanceOf(StaffConflictError);
    expect((error as StaffConflictError).kind).toBe('grant');

    const changes = await changesOf('staff_permission_grant', before.change);
    expect(changes.map((c) => [c.operation, c.new_row?.id, c.new_row?.drive_code])).toEqual([
      ['INSERT', grant.id, null],
    ]);
  });

  it('TC-R1-07-77 (store) a grant for a drive that is not in drive_database gives StaffStoreError 23503', async () => {
    const pu = await seedStaff(world, 'prb_user');
    const before = await maxIds();
    const error = await rejection(
      withAudit(world.db, SEED_CONTEXT, (trx) =>
        insertGrant(trx, {
          driveCode: 'nodrive99',
          boardCode: null,
          venueCode: null,
          id: randomUUID(),
          accountId: pu.id,
          code: 'helpdesk.search',
          now: T0,
        }),
      ),
    );
    expect(error).toBeInstanceOf(StaffStoreError);
    const refused = error as StaffStoreError;
    expect(refused.message).toBe('staff_write_refused');
    expect(refused.sqlState).toBe('23503');
    expect(refused.constraint).toBe(UNKNOWN_DRIVE_CONSTRAINT);
    expect(JSON.stringify(refused)).not.toContain('nodrive99');
    expect(await maxIds()).toEqual(before);
    expect(await activeGrantsOf(world.db, pu.id)).toEqual([]);
  });

  it('TC-R1-07-79 (store) revokeGrant sets revoked_at, keeps the row, and refuses the grant of another account', async () => {
    const pu1 = await seedStaff(world, 'prb_user');
    const pu2 = await seedStaff(world, 'prb_user');
    const grant = await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertGrant(trx, {
        driveCode: DRIVE,
        boardCode: null,
        venueCode: null,
        id: randomUUID(),
        accountId: pu1.id,
        code: 'helpdesk.search',
        now: T0,
      }),
    );

    // The grant of another account: no change.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        revokeGrant(trx, { id: grant.id, accountId: pu2.id, now: T1 }),
      ),
    ).toBe(false);
    expect((await findGrant(world.db, grant.id))?.revokedAt).toBeNull();

    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        revokeGrant(trx, { id: grant.id, accountId: pu1.id, now: T1 }),
      ),
    ).toBe(true);
    expect(await findGrant(world.db, grant.id)).toEqual({ ...grant, revokedAt: T1 });

    // A second revoke changes nothing.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        revokeGrant(trx, { id: grant.id, accountId: pu1.id, now: T2 }),
      ),
    ).toBe(false);
    expect((await findGrant(world.db, grant.id))?.revokedAt).toEqual(T1);
    expect(await findGrant(world.db, 'not-a-uuid')).toBeUndefined();
    expect(await findGrant(world.db, randomUUID())).toBeUndefined();
    expect(await activeGrantsOf(world.db, pu1.id)).toEqual([]);
    expect(await activeGrantsOf(world.db, 'not-a-uuid')).toEqual([]);
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        revokeGrant(trx, { id: 'not-a-uuid', accountId: pu1.id, now: T2 }),
      ),
    ).toBe(false);
  });

  it('TC-R1-07-45 (store) 2 calls of useRecoveryCode at the same time: exactly 1 gives true', async () => {
    const sa = await seedStaff(world, 'super_admin');
    const hashes = [fakeCodeHash(), fakeCodeHash()];
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertRecoveryCodes(trx, { accountId: sa.id, hashes, now: T0 }),
    );
    const use = (): Promise<boolean> =>
      withAudit(world.db, SEED_CONTEXT, (trx) =>
        useRecoveryCode(trx, { accountId: sa.id, codeHash: hashes[0] ?? '', now: T1 }),
      );
    const results = await Promise.all([use(), use()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await use()).toBe(false);

    // A code of another account never matches.
    const other = await seedStaff(world, 'super_admin');
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        useRecoveryCode(trx, { accountId: other.id, codeHash: hashes[1] ?? '', now: T1 }),
      ),
    ).toBe(false);
    const rows = await adminRows((admin) =>
      admin.query<{ used: number }>(
        'select count(*)::int as used from staff_recovery_code where account_id = $1 and used_at is not null',
        [sa.id],
      ),
    );
    expect(rows).toEqual([{ used: 1 }]);
  });

  it('TC-R1-07-73 (store) lockSuperAdmins makes a second transaction wait, and the count sees its result', async () => {
    const start = await world.db.transaction().execute((trx) => countActiveSuperAdmins(trx));

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const first = withAudit(world.db, SEED_CONTEXT, async (trx) => {
      await lockSuperAdmins(trx);
      await insertStaffAccount(trx, {
        id: randomUUID(),
        email: newEmail('sa'),
        name: 'Staff Member',
        role: 'super_admin',
        passwordHash: fakeHash(),
        firstPasswordExpiresAt: FIRST_END,
        now: T0,
      });
      locked();
      await held;
    });
    await isLocked;

    let secondDone = false;
    const second = world.db.transaction().execute(async (trx) => {
      await lockSuperAdmins(trx);
      const count = await countActiveSuperAdmins(trx);
      secondDone = true;
      return count;
    });
    await sleep(500);
    expect(secondDone).toBe(false);

    release();
    await first;
    expect(await second).toBe(start + 1);
  });

  it('TC-R1-07-80 (store) clearTotp removes the secret and marks each unused code', async () => {
    const sa = await seedStaff(world, 'super_admin');
    const secret = fakeSecretEnc();
    await withAudit(world.db, SEED_CONTEXT, async (trx) => {
      await setTotpSecret(trx, { id: sa.id, totpSecretEnc: secret, now: T0 });
      await enableTotp(trx, { id: sa.id, expectedSecretEnc: secret, now: T0 });
      await insertRecoveryCodes(trx, {
        accountId: sa.id,
        hashes: [fakeCodeHash(), fakeCodeHash(), fakeCodeHash()],
        now: T0,
      });
    });
    const usedHash = fakeCodeHash();
    await withAudit(world.db, SEED_CONTEXT, async (trx) => {
      await insertRecoveryCodes(trx, { accountId: sa.id, hashes: [usedHash], now: T0 });
      await useRecoveryCode(trx, { accountId: sa.id, codeHash: usedHash, now: T1 });
    });

    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) => clearTotp(trx, { id: sa.id, now: T2 })),
    ).toBe(true);
    const account = await findStaffById(world.db, sa.id);
    expect(account?.totpSecretEnc).toBeNull();
    expect(account?.totpEnabledAt).toBeNull();
    const codes = await adminRows((admin) =>
      admin.query<{ code_hash: string; used_at: Date | null }>(
        'select code_hash, used_at from staff_recovery_code where account_id = $1',
        [sa.id],
      ),
    );
    expect(codes).toHaveLength(4);
    for (const code of codes) {
      expect(code.used_at).toEqual(code.code_hash === usedHash ? T1 : T2);
    }
    // A new secret can come after the reset.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        setTotpSecret(trx, { id: sa.id, totpSecretEnc: fakeSecretEnc(), now: T2 }),
      ),
    ).toBe(true);
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        clearTotp(trx, { id: randomUUID(), now: T2 }),
      ),
    ).toBe(false);
  });

  it('TC-R1-45-49 (store) the password write needs the status active (lead review)', async () => {
    const id = randomUUID();
    const hash1 = fakeHash();
    await withAudit(
      world.db,
      { ...SEED_CONTEXT, objectType: STAFF_OBJECT_TYPE, objectId: id },
      (trx) =>
        insertStaffAccount(trx, {
          id,
          email: newEmail('pd'),
          name: 'Staff Member',
          role: 'prb_user',
          passwordHash: hash1,
          firstPasswordExpiresAt: FIRST_END,
          now: T0,
        }),
    );
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id, from: 'active', to: 'disabled', now: T1 }),
      ),
    ).toBe(true);
    // A disable between the check and the write: the right expected hash changes nothing.
    const before = await maxIds();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: fakeHash(),
          expectedHash: hash1,
          mustChange: false,
          now: T2,
        }),
      ),
    ).toBe(false);
    expect(await changesOf('staff_account', before.change)).toEqual([]);
    expect((await findStaffById(world.db, id))?.passwordHash).toBe(hash1);
    // Active again: the same write changes the hash.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id, from: 'disabled', to: 'active', now: T2 }),
      ),
    ).toBe(true);
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: fakeHash(),
          expectedHash: hash1,
          mustChange: false,
          now: T2,
        }),
      ),
    ).toBe(true);
  });

  it('TC-R1-07-08 (store) each write gives audit_change rows with the marker, and the reads give the real values', async () => {
    const id = randomUUID();
    const email = newEmail('pu');
    const hash1 = fakeHash();
    let before = await maxIds();
    const created = await withAudit(
      world.db,
      { ...SEED_CONTEXT, objectType: STAFF_OBJECT_TYPE, objectId: id },
      (trx) =>
        insertStaffAccount(trx, {
          id,
          email,
          name: 'Staff Member',
          role: 'prb_user',
          passwordHash: hash1,
          firstPasswordExpiresAt: FIRST_END,
          now: T0,
        }),
    );
    expect(created).toEqual({
      id,
      email,
      name: 'Staff Member',
      role: 'prb_user',
      status: 'active',
      passwordHash: hash1,
      passwordMustChange: true,
      firstPasswordExpiresAt: FIRST_END,
      totpSecretEnc: null,
      totpEnabledAt: null,
    });
    const inserted = await changesOf('staff_account', before.change);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.operation).toBe('INSERT');
    expect(inserted[0]?.new_row).toMatchObject({
      id,
      email,
      role: 'prb_user',
      status: 'active',
      password_hash: REDACTED_CHANGED,
      totp_secret_enc: null,
    });

    // The TOTP secret, then the enrolment.
    const secret = fakeSecretEnc();
    before = await maxIds();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        setTotpSecret(trx, { id, totpSecretEnc: secret, now: T1 }),
      ),
    ).toBe(true);
    let changes = await changesOf('staff_account', before.change);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.new_row).toMatchObject({
      password_hash: REDACTED_SAME,
      totp_secret_enc: REDACTED_CHANGED,
    });
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        enableTotp(trx, { id, expectedSecretEnc: fakeSecretEnc(), now: T1 }),
      ),
    ).toBe(false);
    before = await maxIds();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        enableTotp(trx, { id, expectedSecretEnc: secret, now: T1 }),
      ),
    ).toBe(true);
    changes = await changesOf('staff_account', before.change);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.new_row).toMatchObject({ totp_secret_enc: REDACTED_SAME });
    expect(changes[0]?.new_row?.totp_enabled_at).not.toBeNull();
    // An enabled secret does not change.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        setTotpSecret(trx, { id, totpSecretEnc: fakeSecretEnc(), now: T1 }),
      ),
    ).toBe(false);

    // The recovery codes.
    const codeHashes = [fakeCodeHash(), fakeCodeHash()];
    before = await maxIds();
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertRecoveryCodes(trx, { accountId: id, hashes: codeHashes, now: T1 }),
    );
    await withAudit(world.db, SEED_CONTEXT, (trx) =>
      insertRecoveryCodes(trx, { accountId: id, hashes: [], now: T1 }),
    );
    const codes = await changesOf('staff_recovery_code', before.change);
    expect(codes).toHaveLength(2);
    for (const code of codes) {
      expect(code.new_row).toMatchObject({ account_id: id, code_hash: REDACTED_CHANGED });
    }

    // The password: a wrong expected hash changes nothing; 'keep' keeps the flag.
    const hash2 = fakeHash();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: hash2,
          expectedHash: fakeHash(),
          mustChange: false,
          now: T2,
        }),
      ),
    ).toBe(false);
    before = await maxIds();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: hash2,
          expectedHash: hash1,
          mustChange: 'keep',
          now: T2,
        }),
      ),
    ).toBe(true);
    // 'keep' (a rehash) keeps the flag and the end of the first password.
    expect(await findStaffById(world.db, id)).toMatchObject({
      passwordMustChange: true,
      firstPasswordExpiresAt: FIRST_END,
    });
    const hash3 = fakeHash();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: hash3,
          expectedHash: hash2,
          mustChange: false,
          now: T2,
        }),
      ),
    ).toBe(true);
    changes = await changesOf('staff_account', before.change);
    expect(changes).toHaveLength(2);
    expect(changes[1]?.old_row).toMatchObject({
      password_hash: REDACTED_CHANGED,
      password_must_change: true,
      first_password_expires_at: FIRST_END.toISOString().replace('.000Z', '+00:00'),
    });
    // false (the own password): no end of a first password.
    expect(changes[1]?.new_row).toMatchObject({
      password_hash: REDACTED_CHANGED,
      password_must_change: false,
      first_password_expires_at: null,
    });
    expect((await findStaffById(world.db, id))?.firstPasswordExpiresAt).toBeNull();
    // true (a new first password, the reset): the flag and the new end.
    const hash4 = fakeHash();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffPassword(trx, {
          id,
          passwordHash: hash4,
          expectedHash: hash3,
          mustChange: true,
          firstPasswordExpiresAt: FIRST_END_2,
          now: T2,
        }),
      ),
    ).toBe(true);
    expect(await findStaffById(world.db, id)).toMatchObject({
      passwordHash: hash4,
      passwordMustChange: true,
      firstPasswordExpiresAt: FIRST_END_2,
    });

    // The status and the role: only from the expected value.
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id, from: 'disabled', to: 'active', now: T2 }),
      ),
    ).toBe(false);
    before = await maxIds();
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id, from: 'active', to: 'disabled', now: T2 }),
      ),
    ).toBe(true);
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffRole(trx, { id, from: 'prb_admin', to: 'super_admin', now: T2 }),
      ),
    ).toBe(false);
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffRole(trx, { id, from: 'prb_user', to: 'prb_admin', now: T2 }),
      ),
    ).toBe(true);
    changes = await changesOf('staff_account', before.change);
    expect(changes).toHaveLength(2);
    expect(changes[0]?.old_row).toMatchObject({ status: 'active' });
    expect(changes[0]?.new_row).toMatchObject({ status: 'disabled', password_hash: REDACTED_SAME });
    expect(changes[1]?.old_row).toMatchObject({ role: 'prb_user' });
    expect(changes[1]?.new_row).toMatchObject({ role: 'prb_admin' });

    // The reads give the real values.
    const found = await findStaffById(world.db, id);
    expect(found).toEqual({
      id,
      email,
      name: 'Staff Member',
      role: 'prb_admin',
      status: 'disabled',
      passwordHash: hash4,
      passwordMustChange: true,
      firstPasswordExpiresAt: FIRST_END_2,
      totpSecretEnc: secret,
      totpEnabledAt: T1,
    });
    expect(await findStaffByEmail(world.db, email)).toEqual(found);
    expect(await findStaffById(world.db, 'not-a-uuid')).toBeUndefined();
    expect(await findStaffById(world.db, randomUUID())).toBeUndefined();
    const listed = await listStaff(world.db);
    expect(listed).toContainEqual(found);
    const emails = listed.map((account) => account.email.toLowerCase());
    expect(emails).toEqual([...emails].sort());
    expect(
      await withAudit(world.db, SEED_CONTEXT, (trx) =>
        updateStaffStatus(trx, { id: 'not-a-uuid', from: 'active', to: 'disabled', now: T2 }),
      ),
    ).toBe(false);

    // No secret in the audit log.
    const texts = await auditTexts();
    for (const value of [hash1, hash2, hash3, secret, ...codeHashes]) {
      expect(texts).not.toContain(value);
    }
  });
});
