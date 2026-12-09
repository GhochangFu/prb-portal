// The candidate accounts of the tests (central migration 0007, R1-06). The values are the
// synthetic accounts A1 and A2 of the test-case files; each ID is a new UUID (the column is uuid).
import { randomBytes, randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type pg from 'pg';

// A random text of the Argon2id form (PHC text). No password verifies it.
export function fakeHash(): string {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`;
}

export interface Account {
  id: string;
  registration_no: string;
  name: string;
  date_of_birth: string;
  mobile: string;
  email: string;
  password_hash: string;
}

// A1 of the test-case file.
export function a1(change: Partial<Account> = {}): Account {
  return {
    id: randomUUID(),
    registration_no: 'WBPRB26R0000001',
    name: 'ANANYA MONDAL',
    date_of_birth: '2003-08-14',
    mobile: '9876500001',
    email: 'ananya@example.test',
    password_hash: fakeHash(),
    ...change,
  };
}

// A2 of the test-case file.
export function a2(change: Partial<Account> = {}): Account {
  return a1({
    registration_no: 'WBPRB26R0000002',
    name: 'SK. RAHAMAN',
    date_of_birth: '1999-01-31',
    mobile: '9876500002',
    email: 'rahaman@example.test',
    ...change,
  });
}

// Inserts the row with a plain client (the caller gives the actor).
export function insertWith(client: pg.Client, a: Account): Promise<unknown> {
  return client.query(
    'insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, now(), now(), now())',
    [a.id, a.registration_no, a.name, a.date_of_birth, a.mobile, a.email, a.password_hash],
  );
}

export function insertIn(trx: Transaction<unknown>, a: Account): Promise<unknown> {
  return sql`insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values (${a.id}, ${a.registration_no}, ${a.name}, ${a.date_of_birth}, ${a.mobile}, ${a.email}, ${a.password_hash}, now(), now(), now())`.execute(
    trx,
  );
}
