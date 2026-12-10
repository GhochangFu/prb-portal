// The account store (R1-06): the reads and the writes of candidate_account. Each write runs in
// withAudit; the audit trigger writes a marker in place of password_hash (TC-R1-06-09).
import { withAudit } from '@prb/audit';
import { migrateCentral } from '@prb/db';
import { rejection, testFolder, withAdmin } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AccountConflictError,
  AccountStoreError,
  accountHasEmail,
  accountHasMobile,
  findAccountById,
  findAccountByLogin,
  findAccountIdentities,
  findAccountsBornOn,
  hashPassword,
  insertAccount,
  updateContact,
  updatePasswordHash,
} from '../src/index.js';
import {
  A1,
  A2,
  CENTRAL,
  PARAMS,
  REGISTER_CONTEXT,
  T0,
  resetAccountsWorld,
  seedAccount,
  startAccountsWorld,
  type AccountsWorld,
} from './support/world.js';

const T_REDACT = `create table t_redact (id int primary key, password_hash text, note text);
grant select, insert, update on t_redact to prb_app;`;
const UPDATE_CONTEXT = { ...REGISTER_CONTEXT, action: 'account.contact_change' };
const UPDATE_CONTEXT_OF_A1 = { ...UPDATE_CONTEXT, actorRole: 'candidate' as const, actorId: 'a1' };
const REDACTED_CHANGED = { redacted: true, changed: true };
const REDACTED_SAME = { redacted: true, changed: false };

let world: AccountsWorld;

beforeAll(async () => {
  world = await startAccountsWorld();
});

beforeEach(async () => {
  await resetAccountsWorld(world);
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

// The audit_change rows of the table with an id above `after`, in order.
async function changesOf(table: string, after: number): Promise<ChangeRow[]> {
  return withAdmin(world.pg, CENTRAL, async (admin) => {
    const result = await admin.query<ChangeRow>(
      'select table_name, operation, old_row, new_row from audit_change where table_name = $1 and id > $2 order by id',
      [table, after],
    );
    return result.rows;
  });
}

async function maxChangeId(): Promise<number> {
  return withAdmin(world.pg, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      'select coalesce(max(id), 0)::int as n from audit_change',
    );
    return result.rows[0]?.n ?? 0;
  });
}

// The full text of each row of audit_change and audit_event.
async function auditTexts(): Promise<string[]> {
  return withAdmin(world.pg, CENTRAL, async (admin) => {
    const change = await admin.query<{ t: string }>(
      'select pg_catalog.row_to_json(c)::text as t from audit_change c',
    );
    const event = await admin.query<{ t: string }>(
      'select pg_catalog.row_to_json(e)::text as t from audit_event e',
    );
    return [...change.rows, ...event.rows].map((row) => row.t);
  });
}

async function storedRow(id: string): Promise<Record<string, unknown> | undefined> {
  return withAdmin(world.pg, CENTRAL, async (admin) => {
    const result = await admin.query<Record<string, unknown>>(
      'select mobile, email, password_hash, password_changed_at, updated_at from candidate_account where id = $1',
      [id],
    );
    return result.rows[0];
  });
}

describe('the account store', () => {
  it('TC-R1-06-09 the audit rows have the marker for password_hash and the values of the other columns', async () => {
    const a1 = await seedAccount(world, A1);

    // (a) A new account 9876500003.
    let before = await maxChangeId();
    const passwordHash = await hashPassword(A2.password, PARAMS);
    const created = await withAudit(world.db, REGISTER_CONTEXT, (trx) =>
      insertAccount(trx, {
        name: 'PRIYA SEN',
        dateOfBirth: '2001-05-20',
        mobile: '9876500003',
        email: 'm9876500003@example.test',
        passwordHash,
        now: T0,
      }),
    );
    const inserted = await changesOf('candidate_account', before);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.operation).toBe('INSERT');
    expect(inserted[0]?.old_row).toBeNull();
    expect(inserted[0]?.new_row).toMatchObject({
      id: created.id,
      registration_no: 'WBPRB26R0000002',
      name: 'PRIYA SEN',
      mobile: '9876500003',
      email: 'm9876500003@example.test',
      password_hash: REDACTED_CHANGED,
    });

    // (b) A1 changes the e-mail address.
    before = await maxChangeId();
    const changed = await withAudit(world.db, UPDATE_CONTEXT, (trx) =>
      updateContact(trx, {
        id: a1.id,
        channel: 'email',
        oldValue: 'ananya@example.test',
        newValue: 'ananya.m@example.test',
        now: T0,
      }),
    );
    expect(changed).toBe(true);
    const updated = await changesOf('candidate_account', before);
    expect(updated).toHaveLength(1);
    expect(updated[0]?.operation).toBe('UPDATE');
    expect(updated[0]?.old_row).toMatchObject({
      email: 'ananya@example.test',
      password_hash: REDACTED_SAME,
    });
    expect(updated[0]?.new_row).toMatchObject({
      email: 'ananya.m@example.test',
      password_hash: REDACTED_SAME,
    });

    // (c) A column password_hash of another table keeps its value.
    const dir = await testFolder('central', { '9001_test_t_redact': T_REDACT });
    expect(await migrateCentral({ url: world.pg.migratorUrl, migrationsDir: dir })).toEqual({
      applied: ['9001_test_t_redact'],
    });
    before = await maxChangeId();
    await withAudit(world.db, REGISTER_CONTEXT, async (trx) => {
      await sql`insert into t_redact (id, password_hash, note) values (1, 'x', 'y')`.execute(trx);
    });
    const other = await changesOf('t_redact', before);
    expect(other).toHaveLength(1);
    expect(other[0]?.new_row).toEqual({ id: 1, password_hash: 'x', note: 'y' });

    const texts = await auditTexts();
    expect(texts.length).toBeGreaterThanOrEqual(6);
    for (const text of texts) expect(text).not.toContain('$argon2id$');
  });

  it('TC-R1-06-09 (store) the store functions', async () => {
    // 2 inserts give the sequence values 1 and 2.
    const a1 = await seedAccount(world, A1);
    const a2 = await seedAccount(world, A2);
    expect(a1.registrationNo).toBe('WBPRB26R0000001');
    expect(a2.registrationNo).toBe('WBPRB26R0000002');
    expect(a1).toMatchObject({
      name: A1.name,
      dateOfBirth: A1.dateOfBirth,
      mobile: A1.mobile,
      email: A1.email,
      passwordChangedAt: T0,
    });
    expect(a1.passwordHash.startsWith('$argon2id$')).toBe(true);

    // The reads.
    expect(await findAccountByLogin(world.db, { kind: 'mobile', mobile: A1.mobile })).toEqual(a1);
    expect(
      await findAccountByLogin(world.db, {
        kind: 'registration_no',
        registrationNo: a1.registrationNo,
      }),
    ).toEqual(a1);
    expect(await findAccountById(world.db, a1.id)).toEqual(a1);
    expect(
      await findAccountByLogin(world.db, { kind: 'mobile', mobile: '9876500003' }),
    ).toBeUndefined();
    expect(
      await findAccountByLogin(world.db, {
        kind: 'registration_no',
        registrationNo: 'WBPRB26R0000099',
      }),
    ).toBeUndefined();
    expect(await findAccountById(world.db, '00000000-0000-4000-8000-000000000000')).toBeUndefined();
    expect(await findAccountById(world.db, 'not-a-uuid')).toBeUndefined();

    // A unique key refuses a second account with the mobile number or the e-mail address of A1.
    const passwordHash = await hashPassword(A1.password, PARAMS);
    const insertWith = (mobile: string, email: string): Promise<unknown> =>
      withAudit(world.db, REGISTER_CONTEXT, (trx) =>
        insertAccount(trx, {
          name: 'PRIYA SEN',
          dateOfBirth: '2001-05-20',
          mobile,
          email,
          passwordHash,
          now: T0,
        }),
      );
    const byMobile = await rejection(insertWith(A1.mobile, 'm9876500003@example.test'));
    expect(byMobile).toBeInstanceOf(AccountConflictError);
    expect((byMobile as AccountConflictError).field).toBe('mobile');
    expect((byMobile as AccountConflictError).message).toBe('account_conflict');
    const byEmail = await rejection(insertWith('9876500003', A1.email));
    expect(byEmail).toBeInstanceOf(AccountConflictError);
    expect((byEmail as AccountConflictError).field).toBe('email');
    for (const error of [byMobile, byEmail]) {
      const text = JSON.stringify(error) + String(error) + ((error as Error).stack ?? '');
      for (const value of [A1.mobile, A1.email, '9876500003', 'm9876500003@example.test']) {
        expect(text).not.toContain(value);
      }
      expect(text).not.toContain('$argon2id$');
      expect('detail' in (error as object)).toBe(false);
      expect((error as Error).cause).toBeUndefined();
    }

    // A contact change to a taken value throws AccountConflictError too.
    const taken = await rejection(
      withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updateContact(trx, {
          id: a1.id,
          channel: 'sms',
          oldValue: A1.mobile,
          newValue: A2.mobile,
          now: T0,
        }),
      ),
    );
    expect(taken).toBeInstanceOf(AccountConflictError);
    expect((taken as AccountConflictError).field).toBe('mobile');

    // A contact change with a wrong old value changes nothing.
    expect(
      await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updateContact(trx, {
          id: a1.id,
          channel: 'email',
          oldValue: 'other@example.test',
          newValue: 'ananya.m@example.test',
          now: T0,
        }),
      ),
    ).toBe(false);

    // A wrong expected mobile number changes nothing.
    const stored = await storedRow(a1.id);
    const later = new Date(T0.getTime() + 60_000);
    const newHash = await hashPassword(A2.password, PARAMS);
    expect(
      await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updatePasswordHash(trx, {
          id: a1.id,
          passwordHash: newHash,
          now: later,
          expected: { mobile: '9876500004' },
          setChangedAt: true,
        }),
      ),
    ).toBe(false);
    expect(
      await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updatePasswordHash(trx, {
          id: a1.id,
          passwordHash: newHash,
          now: later,
          expected: { passwordHash: newHash },
          setChangedAt: true,
        }),
      ),
    ).toBe(false);
    expect(await storedRow(a1.id)).toEqual(stored);

    // An id that is not a UUID changes nothing and gives no database error (no cast of the text).
    for (const id of ['not-a-uuid', '', `${a1.id}x`]) {
      expect(
        await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
          updatePasswordHash(trx, {
            id,
            passwordHash: newHash,
            now: later,
            expected: {},
            setChangedAt: true,
          }),
        ),
        id,
      ).toBe(false);
      expect(
        await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
          updateContact(trx, {
            id,
            channel: 'sms',
            oldValue: A1.mobile,
            newValue: '9876500004',
            now: later,
          }),
        ),
        id,
      ).toBe(false);
    }
    expect(await storedRow(a1.id)).toEqual(stored);

    // A rehash keeps password_changed_at; a change of password sets it.
    const rehashAt = new Date(T0.getTime() + 120_000);
    expect(
      await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updatePasswordHash(trx, {
          id: a1.id,
          passwordHash: newHash,
          now: rehashAt,
          expected: { passwordHash: a1.passwordHash },
          setChangedAt: false,
        }),
      ),
    ).toBe(true);
    expect(await findAccountById(world.db, a1.id)).toMatchObject({
      passwordHash: newHash,
      passwordChangedAt: T0,
    });
    expect((await storedRow(a1.id))?.updated_at).toEqual(rehashAt);
    const resetAt = new Date(T0.getTime() + 180_000);
    expect(
      await withAudit(world.db, UPDATE_CONTEXT_OF_A1, (trx) =>
        updatePasswordHash(trx, {
          id: a1.id,
          passwordHash: a1.passwordHash,
          now: resetAt,
          expected: { mobile: A1.mobile },
          setChangedAt: true,
        }),
      ),
    ).toBe(true);
    expect(await findAccountById(world.db, a1.id)).toMatchObject({
      passwordHash: a1.passwordHash,
      passwordChangedAt: resetAt,
    });
  });

  it('TC-R1-06-09 (store) a refused value gives an error with no value; the checks of mobile and e-mail', async () => {
    await seedAccount(world, A1);
    expect(await accountHasMobile(world.db, A1.mobile)).toBe(true);
    expect(await accountHasMobile(world.db, '9876500003')).toBe(false);
    expect(await accountHasEmail(world.db, A1.email)).toBe(true);
    expect(await accountHasEmail(world.db, 'm9876500003@example.test')).toBe(false);

    // PostgreSQL gives the values of the row in the detail of a check error, and the value in the
    // message of a bad date. The store gives none of them.
    const secretHash = `plain-${A2.password}`;
    const cases = [
      { dateOfBirth: '2003-02-30', passwordHash: await hashPassword(A2.password, PARAMS) },
      { dateOfBirth: '2001-05-20', passwordHash: secretHash },
    ];
    const errors: unknown[] = [];
    for (const values of cases) {
      errors.push(
        await rejection(
          withAudit(world.db, REGISTER_CONTEXT, (trx) =>
            insertAccount(trx, {
              name: 'PRIYA SEN',
              mobile: '9876500003',
              email: 'm9876500003@example.test',
              now: T0,
              ...values,
            }),
          ),
        ),
      );
    }
    expect(errors.map((error) => error instanceof AccountStoreError)).toEqual([true, true]);
    const [badDate, badHash] = errors as AccountStoreError[];
    expect(badDate).toMatchObject({ message: 'account_write_refused', sqlState: '22008' });
    expect(badHash).toMatchObject({
      message: 'account_write_refused',
      sqlState: '23514',
      constraint: 'candidate_account_password_hash_check',
    });
    for (const error of errors) {
      const text = JSON.stringify(error) + String(error) + ((error as Error).stack ?? '');
      for (const value of ['2003-02-30', 'PRIYA SEN', '9876500003', 'm9876500003', A2.password]) {
        expect(text).not.toContain(value);
      }
      expect(text).not.toContain('$argon2id$');
      expect('detail' in (error as object)).toBe(false);
      expect((error as Error).cause).toBeUndefined();
    }
    expect(await accountHasMobile(world.db, '9876500003')).toBe(false);
  });

  it('TC-R1-08-04 (accounts) the search by date of birth gives the other accounts of that date', async () => {
    const born = (n: number, dateOfBirth: string) => ({
      ...A1,
      name: `ANANYA MONDAL ${'I'.repeat(n)}`,
      dateOfBirth,
      mobile: `987650010${String(n)}`,
      email: `a${String(n)}@example.test`,
    });
    const a = await seedAccount(world, born(1, '2003-08-14'));
    const b = await seedAccount(world, born(2, '2003-08-14'));
    const c = await seedAccount(world, born(3, '2003-08-14'));
    const d = await seedAccount(world, born(4, '2003-08-15'));

    const found = await findAccountsBornOn(world.db, '2003-08-14', a.id);
    expect(found.map((row) => row.id)).toEqual([b.id, c.id].sort());
    for (const row of found) {
      const account = row.id === b.id ? b : c;
      expect(row).toStrictEqual({
        id: account.id,
        registrationNo: account.registrationNo,
        name: account.name,
        dateOfBirth: '2003-08-14',
        registeredAt: expect.any(Date) as unknown,
      });
      expect(row.registeredAt).toBeInstanceOf(Date);
    }
    expect(await findAccountsBornOn(world.db, '2003-08-15', a.id)).toHaveLength(1);
    expect(await findAccountsBornOn(world.db, '14-08-2003', a.id)).toEqual([]);
    expect(await findAccountsBornOn(world.db, '2003-08-14', 'abc')).toEqual([]);

    const identities = await findAccountIdentities(world.db, [a.id, 'abc', d.id]);
    expect(identities.map((row) => row.id)).toEqual([a.id, d.id].sort());
    expect(identities.find((row) => row.id === d.id)?.dateOfBirth).toBe('2003-08-15');
    expect(await findAccountIdentities(world.db, [])).toEqual([]);
  });
});
