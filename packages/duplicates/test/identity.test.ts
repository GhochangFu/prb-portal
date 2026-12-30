// The duplicate check after a change of the name or the date of birth of an account (R1-152): the
// check runs again and adds a new pair. An open entry and a link stay. A pair with the decision
// "not a duplicate" opens again when it matches (owner answer Q4).
import { randomUUID } from 'node:crypto';
import { updateIdentity } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  decideEntry,
  findLinkOfEntry,
  insertLink,
  linkedAccountsOf,
  runDuplicateCheck,
  unlinkEntry,
  type DuplicateDecision,
} from '../src/index.js';
import {
  CANDIDATES,
  SYSTEM_CONTEXT,
  T0,
  adminRows,
  asAdmin,
  resetDuplicatesWorld,
  seedCandidate,
  seedStaff,
  startDuplicatesWorld,
  type DuplicatesWorld,
} from './support/world.js';

let world: DuplicatesWorld;
let staff: string;

beforeAll(async () => {
  world = await startDuplicatesWorld();
});

beforeEach(async () => {
  await resetDuplicatesWorld(world);
  staff = await seedStaff(world);
});

afterAll(async () => {
  await world.pg.stop();
});

const SAME = CANDIDATES.C1;

interface EntryRow {
  id: string;
  account_a: string;
  account_b: string;
  status: string;
  score: number;
  detected_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  decision_reason: string | null;
  reopened: boolean;
}

function entries(): Promise<EntryRow[]> {
  return adminRows(world, (admin) =>
    admin.query<EntryRow>('select * from duplicate_entry order by id'),
  );
}

const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);

async function check(minutes = 0): Promise<EntryRow[]> {
  const logger = { info: () => undefined, error: () => undefined };
  await runDuplicateCheck({ db: world.db, logger, now: () => at(minutes) });
  return entries();
}

function rename(id: string, oldName: string, name: string): Promise<boolean> {
  const { dateOfBirth } = SAME;
  return withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
    updateIdentity(trx, {
      id,
      old: { name: oldName, dateOfBirth },
      next: { name, dateOfBirth },
      now: T0,
    }),
  );
}

/** 2 accounts with the same parents and date of birth. The second name is `name`. */
async function seedPair(name: string): Promise<[string, string]> {
  const one = await seedCandidate(world, 'C1');
  const values = { name, father: SAME.father, dateOfBirth: SAME.dateOfBirth };
  return [one, await seedCandidate(world, 'C2', { values })];
}

async function onlyEntry(): Promise<EntryRow> {
  const [entry] = await check();
  if (entry === undefined) throw new Error('no entry');
  return entry;
}

function link(entry: EntryRow, minutes: number): Promise<void> {
  return withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
    insertLink(trx, {
      id: randomUUID(),
      accountA: entry.account_a,
      accountB: entry.account_b,
      entryId: entry.id,
      linkedBy: staff,
      reason: 'Checked the papers',
      now: at(minutes),
    }),
  );
}

async function decide(
  entry: EntryRow,
  decision: DuplicateDecision,
  minutes: number,
): Promise<void> {
  const result = await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
    decideEntry(trx, {
      id: entry.id,
      decision,
      decidedBy: staff,
      reason: 'Checked the papers',
      now: at(minutes),
    }),
  );
  expect(result).toMatchObject({ status: decision });
  if (decision === 'duplicate') await link(entry, minutes);
}

/** A save of the names of the parents (the trigger of 0010 adds the work). */
function parents(id: string, father: string, mother: string): Promise<unknown> {
  return asAdmin(world, (admin) =>
    admin.query(
      'update candidate_profile set father_name = $2, mother_name = $3 where account_id = $1',
      [id, father, mother],
    ),
  );
}

describe('the duplicate check after a change of the identity', () => {
  it('TC-R1-152-18 a name that now matches makes a new open entry', async () => {
    const [, two] = await seedPair('PRIYA DAS');
    expect(await check()).toEqual([]);
    expect(await rename(two, 'PRIYA DAS', SAME.name)).toBe(true);
    expect(await check()).toMatchObject([{ status: 'open' }]);
  });

  it('TC-R1-152-18 (entry) an open entry stays as it is', async () => {
    const [, two] = await seedPair(SAME.name);
    const before = await check();
    expect(before).toHaveLength(1);
    await rename(two, SAME.name, 'ANANYA MANDAL');
    expect(await check()).toEqual(before);
  });

  it('TC-R1-152-18 (linked) a pair with a link stays', async () => {
    const [one, two] = await seedPair(SAME.name);
    await decide(await onlyEntry(), 'duplicate', 10);
    const before = await entries();
    const links = await linkedAccountsOf(world.db, one);
    expect(links).toEqual([two]);
    expect(await rename(two, SAME.name, 'ANANYA MANDAL')).toBe(true);
    expect(await check(20)).toEqual(before);
    expect(await linkedAccountsOf(world.db, one)).toEqual(links);
  });

  it('TC-R1-152-63 a name that is changed back opens the pair again, 1 time for each decision', async () => {
    const [, two] = await seedPair(SAME.name);
    const entry = await onlyEntry();
    await rename(two, SAME.name, 'PRIYA DAS');
    await check(5);
    await decide(entry, 'not_duplicate', 10);
    const decided = await entries();
    // The change of the identity before the decision does not open it, also not with a later check.
    await parents(two, SAME.father, 'MITA MANDAL');
    expect(await check(15)).toEqual(decided);

    await rename(two, 'PRIYA DAS', 'ANANYA MANDAL');
    expect(await check(20)).toEqual([
      {
        ...decided[0],
        status: 'open',
        score: expect.any(Number) as number,
        match_fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
        detected_at: at(20),
        decided_at: null,
        decided_by: null,
        decision_reason: null,
        reopened: true,
      },
    ]);
    expect(decided[0]?.reopened).toBe(false);
    // 1 event of the entry says that the check took the decision away (no name, no date).
    const events = await adminRows(world, (admin) =>
      admin.query<Record<string, unknown>>(
        "select actor_id, object_type, object_id, old_value, new_value from audit_event where action = 'duplicate.reopen'",
      ),
    );
    expect(events).toEqual([
      {
        actor_id: 'duplicate-check',
        object_type: 'duplicate_entry',
        object_id: entry.id,
        old_value: { status: 'not_duplicate' },
        new_value: { status: 'open' },
      },
    ]);
    // The score is the score of the values of now (before: 100).
    expect((await entries())[0]?.score).toBeLessThan(entry.score);

    // The staff member decides again. A change of the parents alone does not open the pair.
    await decide(entry, 'not_duplicate', 30);
    const again = await entries();
    await parents(two, SAME.father, SAME.mother);
    expect(await check(40)).toEqual(again);
  });

  it('TC-R1-152-63 (no match) a new name that does not match keeps the decision', async () => {
    const [, two] = await seedPair(SAME.name);
    const entry = await onlyEntry();
    await decide(entry, 'not_duplicate', 10);
    const decided = await entries();
    await rename(two, SAME.name, 'PRIYA DAS');
    expect(await check(20)).toEqual(decided);
  });

  it('TC-R1-152-64 the name and the father changed back in 2 saves open the pair again', async () => {
    const [, two] = await seedPair(SAME.name);
    const entry = await onlyEntry();
    await rename(two, SAME.name, 'PRIYA DAS');
    await parents(two, 'TAPAS GHOSH', SAME.mother);
    await check(5);
    await decide(entry, 'not_duplicate', 10);
    await rename(two, 'PRIYA DAS', SAME.name);
    expect(await check(20)).toMatchObject([{ status: 'not_duplicate' }]);
    await parents(two, SAME.father, SAME.mother);
    expect(await check(30)).toMatchObject([{ status: 'open', detected_at: at(30) }]);
  });

  it('TC-R1-152-65 an unlinked pair opens again and can get 1 new link', async () => {
    const [one, two] = await seedPair(SAME.name);
    const entry = await onlyEntry();
    await decide(entry, 'duplicate', 10);
    const unlink = (minutes: number): Promise<unknown> =>
      withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
        unlinkEntry(trx, {
          id: entry.id,
          unlinkedBy: staff,
          reasonCode: 'different_person',
          reason: 'Other photo',
          now: at(minutes),
        }),
      );
    await unlink(20);
    await rename(two, SAME.name, 'ANANYA MANDAL');
    expect(await check(30)).toMatchObject([{ id: entry.id, status: 'open' }]);
    expect(await linkedAccountsOf(world.db, one)).toEqual([]);

    await decide(entry, 'duplicate', 40);
    expect(await linkedAccountsOf(world.db, one)).toEqual([two]);
    expect(await findLinkOfEntry(world.db, entry.id)).toMatchObject({
      linkedAt: at(40),
      unlinkedAt: null,
    });
    // 2 active links of 1 pair are not possible.
    await expect(link(entry, 50)).rejects.toMatchObject({ sqlState: '23505' });
    // The second unlink changes only the active link. The last link is the link of the entry.
    await unlink(60);
    expect(await linkedAccountsOf(world.db, one)).toEqual([]);
    expect(await findLinkOfEntry(world.db, entry.id)).toMatchObject({
      linkedAt: at(40),
      unlinkedAt: at(60),
    });
  });
});
