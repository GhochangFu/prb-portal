// The candidate search of the duplicate check (design §15, the peak): the accounts with the same
// date of birth, a father's name and a mother's name, read with the index on the date and the key of the profile.
import { randomUUID } from 'node:crypto';
import { accountsBornOnStatement } from '@prb/accounts';
import { parentNamesStatement } from '@prb/profile';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findCandidates } from '../src/index.js';
import {
  adminRows,
  CANDIDATES,
  resetDuplicatesWorld,
  seedCandidate,
  seedMany,
  startDuplicatesWorld,
  type DuplicatesWorld,
} from './support/world.js';

let world: DuplicatesWorld;

beforeAll(async () => {
  world = await startDuplicatesWorld();
});

afterAll(async () => {
  await world.pg.stop();
});

interface PlanNode {
  'Node Type'?: string;
  'Index Name'?: string;
  Plans?: PlanNode[];
}

// Each node of a plan of EXPLAIN (FORMAT JSON).
function nodesOf(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(nodesOf)];
}

async function planOf(statement: ReturnType<typeof sql>): Promise<PlanNode[]> {
  const result = await sql<{
    'QUERY PLAN': { Plan: PlanNode }[];
  }>`explain (format json) ${statement}`.execute(world.db);
  const plan = result.rows[0]?.['QUERY PLAN'][0]?.Plan;
  if (plan === undefined) throw new Error('no plan');
  return nodesOf(plan);
}

describe('the candidate search', () => {
  it('TC-R1-08-04 the candidate search uses the index and gives only the accounts of the same date with a father name', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const u5 = await seedCandidate(world, 'C5');
    const u6 = await seedCandidate(world, 'C6');
    const u7 = await seedCandidate(world, 'C7');
    const u10 = await seedCandidate(world, 'C10');
    await seedMany(world);
    await adminRows(world, (admin) => admin.query('analyze candidate_account, candidate_profile'));
    const count = await adminRows(world, (admin) =>
      admin.query<{ n: number }>('select count(*)::int as n from candidate_account'),
    );
    expect(count[0]?.n).toBe(5006);

    const accounts = await planOf(accountsBornOnStatement(CANDIDATES.C2.dateOfBirth, u2));
    expect(accounts.map((n) => n['Node Type'])).not.toContain('Seq Scan');
    expect(accounts.map((n) => n['Index Name'])).toContain('candidate_account_date_of_birth_idx');
    const fathers = await planOf(parentNamesStatement([u1, u5, u7, u10]));
    expect(fathers.map((n) => n['Node Type'])).not.toContain('Seq Scan');
    expect(fathers.map((n) => n['Index Name'])).toContain('candidate_profile_pkey');

    const found = await findCandidates(world.db, u2);
    expect(found.subject).toStrictEqual({
      id: u2,
      name: CANDIDATES.C2.name,
      dateOfBirth: '2003-08-14',
      fatherName: CANDIDATES.C2.father,
      motherName: CANDIDATES.C2.mother,
    });
    const ids = found.candidates.map((c) => c.id);
    expect(ids).toStrictEqual([u1, u5, u7, u10].sort());
    expect(ids).not.toContain(u2);
    expect(ids).not.toContain(u6);
    expect(found.candidates.find((c) => c.id === u7)).toStrictEqual({
      id: u7,
      name: CANDIDATES.C7.name,
      dateOfBirth: '2003-08-14',
      fatherName: CANDIDATES.C7.father,
      motherName: CANDIDATES.C7.mother,
    });

    expect(await findCandidates(world.db, randomUUID())).toStrictEqual({
      subject: undefined,
      candidates: [],
    });
  });

  it('TC-R1-08-77 (search) an account with no mother name is not a candidate', async () => {
    await resetDuplicatesWorld(world);
    const u1 = await seedCandidate(world, 'C1', { values: { mother: null } });
    const u2 = await seedCandidate(world, 'C2');
    const u10 = await seedCandidate(world, 'C10');

    const found = await findCandidates(world.db, u2);
    expect(found.candidates.map((c) => c.id)).toStrictEqual([u10]);
    const subject = await findCandidates(world.db, u1);
    expect(subject.subject).toMatchObject({ id: u1, motherName: null });
  });
});
