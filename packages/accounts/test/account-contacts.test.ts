// R1-25: the read of accounts for the helpdesk search (store part). The row has the contact data
// and never the password hash. Each statement is fixed; each value is a parameter.
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCOUNT_CONTACT_DATE_LIMIT,
  accountContactsStatement,
  findAccountContacts,
  type AccountContact,
} from '../src/index.js';
import {
  A1,
  A2,
  CENTRAL,
  resetAccountsWorld,
  seedAccount,
  startAccountsWorld,
  type AccountsWorld,
} from './support/world.js';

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

const A3 = {
  ...A2,
  name: 'ANANYA MONDAL',
  dateOfBirth: A1.dateOfBirth, // the same date as A1
  mobile: '9876500003',
  email: 'ananya.mondal@example.com',
};

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  Plans?: PlanNode[];
}

function nodesOf(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(nodesOf)];
}

describe('findAccountContacts', () => {
  it('TC-R1-25-25 (store) by registrationNo gives 1 account or []', async () => {
    const a1 = await seedAccount(world, A1);
    await seedAccount(world, A2);
    const found = await findAccountContacts(world.db, {
      by: 'registrationNo',
      registrationNo: a1.registrationNo,
    });
    expect(found[0]?.registeredAt).toBeInstanceOf(Date);
    expect(found).toStrictEqual([
      {
        id: a1.id,
        registrationNo: a1.registrationNo,
        name: A1.name,
        dateOfBirth: A1.dateOfBirth,
        registeredAt: found[0]?.registeredAt,
        mobile: A1.mobile,
        email: A1.email,
      },
    ]);
    expect(
      await findAccountContacts(world.db, {
        by: 'registrationNo',
        registrationNo: 'WBPRB26R0999999',
      }),
    ).toStrictEqual([]);
  });

  it('TC-R1-25-26 (store) by mobile is an exact compare', async () => {
    const a1 = await seedAccount(world, A1);
    await seedAccount(world, A2);
    const found = await findAccountContacts(world.db, { by: 'mobile', mobile: A1.mobile });
    expect(found.map((row) => row.id)).toStrictEqual([a1.id]);
    for (const mobile of ['987650000', '98765000011', '%', '9876500001%']) {
      expect(await findAccountContacts(world.db, { by: 'mobile', mobile }), mobile).toStrictEqual(
        [],
      );
    }
  });

  it('TC-R1-25-27 (store) by email is an equal compare with no pattern characters, and the row has no password hash', async () => {
    const a3 = await seedAccount(world, A3);
    await seedAccount(world, A2);
    const found = await findAccountContacts(world.db, { by: 'email', email: A3.email });
    expect(found.map((row) => row.id)).toStrictEqual([a3.id]);
    const row = found[0] as AccountContact;
    expect(row.mobile).toBe(A3.mobile);
    expect(row.email).toBe(A3.email);
    expect(row.registeredAt).toBeInstanceOf(Date);
    expect(Object.keys(row)).not.toContain('passwordHash');
    expect(Object.keys(row)).not.toContain('password_hash');
    for (const email of ['%@example.com', '_nanya.mondal@example.com', '*@example.com']) {
      expect(await findAccountContacts(world.db, { by: 'email', email }), email).toStrictEqual([]);
    }
  });

  it('TC-R1-25-28 (store) by dateOfBirth gives the accounts of the date in the order of registrationNo', async () => {
    const a1 = await seedAccount(world, A1);
    const a3 = await seedAccount(world, A3);
    await seedAccount(world, A2);
    const found = await findAccountContacts(world.db, {
      by: 'dateOfBirth',
      dateOfBirth: A1.dateOfBirth,
    });
    expect(found.map((row) => row.id)).toStrictEqual([a1.id, a3.id]);
    expect(found.map((row) => row.registrationNo)).toStrictEqual(
      [a1.registrationNo, a3.registrationNo].sort(),
    );
    for (const dateOfBirth of ["2003-08-14' or '1'='1", 'abc', '2003-13-45']) {
      expect(
        await findAccountContacts(world.db, { by: 'dateOfBirth', dateOfBirth }),
        dateOfBirth,
      ).toStrictEqual([]);
    }
  });

  it('TC-R1-25-28 (store) the read by dateOfBirth names the date index and has a limit', async () => {
    await seedAccount(world, A1);
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) select gen_random_uuid(), 'WBPRB26R' || lpad((100000 + g)::text, 7, '0'), 'PERSON NUMBER', case when g <= $1 then date '2003-08-14' else date '1990-01-01' + (g % 4000) end, (7000000000 + g)::text, 'p' || g || '@example.test', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', now(), now(), now() from pg_catalog.generate_series(1, $1 + 3000) g",
        [ACCOUNT_CONTACT_DATE_LIMIT + 5],
      );
      await admin.query('analyze candidate_account');
    });
    const key = { by: 'dateOfBirth', dateOfBirth: '2003-08-14' } as const;
    const statement = accountContactsStatement(key);
    if (statement === undefined) throw new Error('no statement');
    const names = await world.db.transaction().execute(async (trx) => {
      await sql`set local enable_seqscan = off`.execute(trx);
      const result = await sql<{
        'QUERY PLAN': { Plan: PlanNode }[];
      }>`explain (format json) ${statement}`.execute(trx);
      const plan = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
      if (plan === undefined) throw new Error('no plan');
      return nodesOf(plan).map((node) => node['Index Name']);
    });
    expect(names).toContain('candidate_account_date_of_birth_idx');
    expect(await findAccountContacts(world.db, key)).toHaveLength(ACCOUNT_CONTACT_DATE_LIMIT);
  });

  it('TC-R1-25-31 (store) by dateOfBirth with after gives only the accounts after that registration number', async () => {
    const a1 = await seedAccount(world, A1);
    const a3 = await seedAccount(world, A3);
    await seedAccount(world, A2);
    const [first, second] = [a1, a3].sort((x, y) =>
      x.registrationNo < y.registrationNo ? -1 : 1,
    ) as [typeof a1, typeof a1];
    const after = (value: string) =>
      findAccountContacts(world.db, {
        by: 'dateOfBirth',
        dateOfBirth: A1.dateOfBirth,
        after: value,
      });
    expect((await after(first.registrationNo)).map((row) => row.id)).toStrictEqual([second.id]);
    expect(await after(second.registrationNo)).toStrictEqual([]);
    expect((await after('')).map((row) => row.id)).toStrictEqual([first.id, second.id]);
    // The cursor is a parameter, compared as a text in "C" order: a quote sorts before each
    // number (all accounts), z sorts after each number (none).
    expect((await after("' or '1'='1")).map((row) => row.id)).toStrictEqual([first.id, second.id]);
    expect(await after("z' or '1'='1")).toStrictEqual([]);
  });

  it('TC-R1-25-31 (store) the pages of a date with more accounts than the page size give each account 1 time', async () => {
    await world.pg.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) select gen_random_uuid(), 'WBPRB26R' || lpad((100000 + g)::text, 7, '0'), 'PERSON NUMBER', date '2003-08-14', (7000000000 + g)::text, 'p' || g || '@example.test', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', now(), now(), now() from pg_catalog.generate_series(1, $1) g",
        [ACCOUNT_CONTACT_DATE_LIMIT + 5],
      );
    });
    const seen: string[] = [];
    let after: string | undefined;
    // At most 3 pages (a cursor that is not used would read the first page again and again).
    for (let pages = 0; pages < 3; pages += 1) {
      const page = await findAccountContacts(world.db, {
        by: 'dateOfBirth',
        dateOfBirth: '2003-08-14',
        ...(after === undefined ? {} : { after }),
      });
      seen.push(...page.map((row) => row.registrationNo));
      if (page.length < ACCOUNT_CONTACT_DATE_LIMIT) break;
      after = page.at(-1)?.registrationNo;
    }
    expect(seen).toHaveLength(ACCOUNT_CONTACT_DATE_LIMIT + 5);
    expect(new Set(seen).size).toBe(ACCOUNT_CONTACT_DATE_LIMIT + 5);
    expect(seen).toStrictEqual([...seen].sort());
  });

  it('TC-R1-25-22 (store) by id finds the account with capital letters; abc gives []', async () => {
    const a1 = await seedAccount(world, A1);
    const found = await findAccountContacts(world.db, { by: 'id', id: a1.id.toUpperCase() });
    expect(found.map((row) => row.id)).toStrictEqual([a1.id]);
    expect(await findAccountContacts(world.db, { by: 'id', id: 'abc' })).toStrictEqual([]);
  });

  it('TC-R1-25-22 (store) by ids reads many accounts with 1 statement, in the order of registrationNo, and ignores a bad id', async () => {
    const a1 = await seedAccount(world, A1);
    const a2 = await seedAccount(world, A2);
    await seedAccount(world, A3);
    const found = await findAccountContacts(world.db, {
      by: 'ids',
      ids: [a2.id, 'abc', a1.id.toUpperCase()],
    });
    expect(found.map((row) => row.id)).toStrictEqual(
      [a1, a2].sort((x, y) => (x.registrationNo < y.registrationNo ? -1 : 1)).map((a) => a.id),
    );
    expect(found[0]?.mobile).toBeDefined();
    expect(await findAccountContacts(world.db, { by: 'ids', ids: [] })).toStrictEqual([]);
    expect(await findAccountContacts(world.db, { by: 'ids', ids: ['abc'] })).toStrictEqual([]);
  });
});
