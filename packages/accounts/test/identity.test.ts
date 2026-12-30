// The change of the name and the date of birth of an account (R1-152): the store function. The
// caller checks the submitted applications before it.
import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { withAdmin } from '@prb/test-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findAccountById, updateIdentity, type CandidateAccount } from '../src/index.js';
import {
  A1,
  CENTRAL,
  T0,
  resetAccountsWorld,
  seedAccount,
  startAccountsWorld,
  type AccountsWorld,
} from './support/world.js';

const NOW = new Date(T0.getTime() + 60_000);
const NEXT = { name: 'ANANYA MITRA', dateOfBirth: '1999-02-01' };

let world: AccountsWorld;
let account: CandidateAccount;

beforeAll(async () => {
  world = await startAccountsWorld();
});

beforeEach(async () => {
  await resetAccountsWorld(world);
  account = await seedAccount(world, A1);
});

afterAll(async () => {
  await world.pg.stop();
});

function change(input: Partial<Parameters<typeof updateIdentity>[1]> = {}): Promise<boolean> {
  return withAudit(
    world.db,
    {
      actorId: account.id,
      actorRole: 'candidate',
      action: 'account.identity_change',
      objectType: 'candidate_account',
      objectId: account.id,
      ip: '203.0.113.7',
    },
    (trx) =>
      updateIdentity(trx, {
        id: account.id,
        old: { name: account.name, dateOfBirth: account.dateOfBirth },
        next: NEXT,
        now: NOW,
        ...input,
      }),
  );
}

async function superuser<T>(run: (c: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world.pg, CENTRAL, async (c) => {
    await c.query('set session_replication_role = replica');
    return run(c);
  });
}

describe('updateIdentity', () => {
  it('TC-R1-152-03 changes the 2 values and the time of the change', async () => {
    expect(await change()).toBe(true);
    expect(await findAccountById(world.db, account.id)).toEqual({ ...account, ...NEXT });
    const stored = await superuser((c) => c.query('select updated_at from candidate_account'));
    expect(stored.rows).toEqual([{ updated_at: NOW }]);
  });

  it('TC-R1-152-03 (refused) other old values, a staff lock, no account: no change', async () => {
    const old = { name: account.name, dateOfBirth: account.dateOfBirth };
    expect(await change({ old: { ...old, name: 'ANOTHER NAME' } })).toBe(false);
    expect(await change({ old: { ...old, dateOfBirth: '1990-01-01' } })).toBe(false);
    expect(await change({ id: randomUUID() })).toBe(false);
    expect(await change({ id: 'x' })).toBe(false);
    await superuser((c) =>
      c.query(
        "update candidate_account set staff_locked_at = $1, staff_locked_by = $2, staff_lock_reason = 'False contact change', staff_access_ended_at = $1",
        [T0, randomUUID()],
      ),
    );
    expect(await change()).toBe(false);
    expect(await findAccountById(world.db, account.id)).toMatchObject(old);
  });
});
