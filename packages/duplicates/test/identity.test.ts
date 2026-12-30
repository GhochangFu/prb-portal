// The duplicate check after a change of the name or the date of birth of an account (R1-152): the
// check runs again and adds a new pair. An entry that is there, its decision and a link stay.
import { randomUUID } from 'node:crypto';
import { updateIdentity } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  decideEntry,
  insertLink,
  linkedAccountsOf,
  runDuplicateCheck,
  type DuplicateDecision,
} from '../src/index.js';
import {
  CANDIDATES,
  SYSTEM_CONTEXT,
  T0,
  adminRows,
  resetDuplicatesWorld,
  seedCandidate,
  seedStaff,
  startDuplicatesWorld,
  type DuplicatesWorld,
} from './support/world.js';

let world: DuplicatesWorld;

beforeAll(async () => {
  world = await startDuplicatesWorld();
});

beforeEach(async () => {
  await resetDuplicatesWorld(world);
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
}

function entries(): Promise<EntryRow[]> {
  return adminRows(world, (admin) =>
    admin.query<EntryRow>('select * from duplicate_entry order by id'),
  );
}

async function check(): Promise<EntryRow[]> {
  const logger = { info: () => undefined, error: () => undefined };
  await runDuplicateCheck({ db: world.db, logger, now: () => T0 });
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

  it.each<DuplicateDecision>(['not_duplicate', 'duplicate'])(
    'TC-R1-152-18 (decided) an entry with the decision %s and its link stay',
    async (decision) => {
      const [one, two] = await seedPair(SAME.name);
      const [entry] = await check();
      if (entry === undefined) throw new Error('no entry');
      const staff = await seedStaff(world);
      await withAudit(world.db, SYSTEM_CONTEXT, async (trx) => {
        await decideEntry(trx, {
          id: entry.id,
          decision,
          decidedBy: staff,
          reason: 'Checked the papers',
          now: T0,
        });
        if (decision === 'not_duplicate') return;
        await insertLink(trx, {
          id: randomUUID(),
          accountA: entry.account_a,
          accountB: entry.account_b,
          entryId: entry.id,
          linkedBy: staff,
          reason: 'Checked the papers',
          now: T0,
        });
      });
      const before = await entries();
      const links = await linkedAccountsOf(world.db, one);
      expect(await rename(two, SAME.name, 'ANANYA MANDAL')).toBe(true);
      const work = await adminRows(world, (admin) =>
        admin.query('select 1 from duplicate_check_work where processed_at is null'),
      );
      expect(work).toHaveLength(1);
      expect(await check()).toEqual(before);
      expect(await linkedAccountsOf(world.db, one)).toEqual(links);
    },
  );
});
