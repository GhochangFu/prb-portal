// The candidate search of the duplicate check (R1-08): the account, and each other account with
// the same date of birth, a father's name and a mother's name. It has no SQL text: it calls the read functions of
// @prb/accounts and @prb/profile (a module never reads the tables of another module, design §5.1).
import { findAccountIdentities, findAccountsBornOn } from '@prb/accounts';
import { readParentNames } from '@prb/profile';
import type { Kysely, Transaction } from 'kysely';
import type { IdentityInput } from './match/match.js';

export interface CandidateIdentity extends IdentityInput {
  id: string;
}

// subject: the account with the names of its parents (null when it has none); undefined when no
// account has the ID. candidates: each other account with the same date of birth, a father's name
// and a mother's name (owner answer Q1 of 2026-12-10: both are required), in the order of id.
export async function findCandidates(
  db: Kysely<unknown> | Transaction<unknown>,
  accountId: string,
): Promise<{ subject: CandidateIdentity | undefined; candidates: CandidateIdentity[] }> {
  const [account] = await findAccountIdentities(db, [accountId]);
  if (account === undefined) return { subject: undefined, candidates: [] };
  const others = await findAccountsBornOn(db, account.dateOfBirth, account.id);
  const parents = await readParentNames(db, [account.id, ...others.map((other) => other.id)]);
  const own = parents.get(account.id);
  const subject: CandidateIdentity = {
    id: account.id,
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    fatherName: own?.fatherName ?? null,
    motherName: own?.motherName ?? null,
  };
  const candidates: CandidateIdentity[] = [];
  for (const other of others) {
    const names = parents.get(other.id);
    if (names?.fatherName == null || names.motherName === null) continue;
    candidates.push({
      id: other.id,
      name: other.name,
      dateOfBirth: other.dateOfBirth,
      fatherName: names.fatherName,
      motherName: names.motherName,
    });
  }
  return { subject, candidates };
}
