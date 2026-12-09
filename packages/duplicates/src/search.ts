// The candidate search of the duplicate check (R1-08): the account, and each other account with
// the same date of birth and a father's name. It has no SQL text: it calls the read functions of
// @prb/accounts and @prb/profile (a module never reads the tables of another module, design §5.1).
import { findAccountIdentities, findAccountsBornOn } from '@prb/accounts';
import { readFatherNames } from '@prb/profile';
import type { Kysely, Transaction } from 'kysely';
import type { IdentityInput } from './match/match.js';

export interface CandidateIdentity extends IdentityInput {
  id: string;
}

// subject: the account with its father's name (null when it has none); undefined when no account
// has the ID. candidates: each other account with the same date of birth and a father's name, in
// the order of id.
export async function findCandidates(
  db: Kysely<unknown> | Transaction<unknown>,
  accountId: string,
): Promise<{ subject: CandidateIdentity | undefined; candidates: CandidateIdentity[] }> {
  const [account] = await findAccountIdentities(db, [accountId]);
  if (account === undefined) return { subject: undefined, candidates: [] };
  const others = await findAccountsBornOn(db, account.dateOfBirth, account.id);
  const fathers = await readFatherNames(db, [account.id, ...others.map((other) => other.id)]);
  const subject: CandidateIdentity = {
    id: account.id,
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    fatherName: fathers.get(account.id) ?? null,
  };
  const candidates: CandidateIdentity[] = [];
  for (const other of others) {
    const fatherName = fathers.get(other.id);
    if (fatherName === undefined) continue;
    candidates.push({ id: other.id, name: other.name, dateOfBirth: other.dateOfBirth, fatherName });
  }
  return { subject, candidates };
}
