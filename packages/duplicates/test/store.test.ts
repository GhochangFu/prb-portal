// The store of the duplicate check (R1-08): the entries, the decisions, the links and the work
// items, as prb_app. Each write runs in withAudit with a system context. The unlink of a link
// (R1-50) and the active links.
import { randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { rejection } from '@prb/test-world';
import { sql, type RawBuilder } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  claimWork,
  countEntries,
  decideEntry,
  findEntry,
  findLinkOfEntry,
  insertEntries,
  insertLink,
  linkedAccountsOf,
  listEntries,
  markWorkProcessed,
  pairOf,
  pendingWork,
  UNLINK_LOCK,
  UNLINK_REASON_CODES,
  unlinkEntry,
  type DuplicateEntry,
  type MatchFields,
  type UnlinkReasonCode,
  type UnlinkResult,
} from '../src/index.js';
import {
  adminRows,
  asAdmin,
  changesAfter,
  maxChangeId,
  resetDuplicatesWorld,
  seedCandidate,
  seedStaff,
  startDuplicatesWorld,
  SYSTEM_CONTEXT,
  T0,
  type DuplicatesWorld,
} from './support/world.js';

const FIELDS: MatchFields = { name: true, dateOfBirth: true, fatherName: true, motherName: true };
const R1 = 'Same person: same photo and same address';
const U1 = 'Different persons: the photos and the signatures differ';
const at = (seconds: number): Date => new Date(T0.getTime() + seconds * 1000);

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

// 1 open entry of the pair (in withAudit). Returns its ID.
async function seedEntry(x: string, y: string, now: Date = T0): Promise<string> {
  const id = randomUUID();
  const count = await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
    insertEntries(trx, { rows: [{ id, ...pairOf(x, y), score: 95, fields: FIELDS }], now }),
  );
  expect(count).toBe(1);
  return id;
}

// The decision duplicate of the entry and its link (in 1 withAudit).
async function confirm(
  entryId: string,
  staff: string,
  now: Date,
  reason: string = R1,
): Promise<DuplicateEntry> {
  return withAudit(world.db, SYSTEM_CONTEXT, async (trx) => {
    const entry = await decideEntry(trx, {
      id: entryId,
      decision: 'duplicate',
      decidedBy: staff,
      reason: R1,
      now,
    });
    if (typeof entry === 'string') throw new Error(entry);
    await insertLink(trx, {
      id: randomUUID(),
      accountA: entry.accountA,
      accountB: entry.accountB,
      entryId: entry.id,
      linkedBy: staff,
      reason,
      now,
    });
    return entry;
  });
}

// The unlink of the entry (1 withAudit, read committed).
async function unlink(
  entryId: string,
  staff: string,
  now: Date,
  reasonCode: UnlinkReasonCode = 'different_person',
  reason: string = U1,
): Promise<UnlinkResult | 'not_found' | 'not_linked'> {
  return withAudit(
    world.db,
    SYSTEM_CONTEXT,
    (trx) => unlinkEntry(trx, { id: entryId, unlinkedBy: staff, reasonCode, reason, now }),
    { isolationLevel: 'read committed' },
  );
}

// The unlink result. Throws when the unlink gives no result.
function unlinked(result: UnlinkResult | 'not_found' | 'not_linked'): UnlinkResult {
  if (typeof result === 'string') throw new Error(result);
  return result;
}

// The unlink of the link of the entry with direct SQL (as the superuser with the test actor): the
// code other and the reason sql.
async function sqlUnlink(entryId: string, staff: string): Promise<void> {
  await asAdmin(world, (admin) =>
    admin.query(
      "update candidate_link set unlinked_at = now(), unlinked_by = $2, unlink_reason_code = 'other', unlink_reason = 'sql' where entry_id = $1",
      [entryId, staff],
    ),
  );
}

interface LinkRow {
  id: string;
  linked_at: Date;
  linked_by: string;
  unlinked_at: Date | null;
  unlinked_by: string | null;
  unlink_reason_code: string | null;
  unlink_reason: string | null;
}

// The link row of the entry.
async function linkOf(entryId: string): Promise<LinkRow | undefined> {
  const rows = await adminRows(world, (admin) =>
    admin.query<LinkRow>(
      'select id::text as id, linked_at, linked_by::text as linked_by, unlinked_at, unlinked_by::text as unlinked_by, unlink_reason_code, unlink_reason from candidate_link where entry_id = $1',
      [entryId],
    ),
  );
  return rows[0];
}

const lk = (accountId: string): Promise<string[]> => linkedAccountsOf(world.db, accountId);

describe('the duplicate store', () => {
  it('TC-R1-08-03 (store) pairOf gives the canonical order, and insertEntries writes a pair 1 time', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const [ua = '', ub = ''] = [u1, u2].sort();
    expect(pairOf(ub, ua)).toStrictEqual({ accountA: ua, accountB: ub });
    expect(pairOf(ua.toUpperCase(), ub)).toStrictEqual({ accountA: ua, accountB: ub });
    expect(() => pairOf(ua, ua)).toThrow('duplicate_pair_invalid');
    expect(() => pairOf(ua, ua.toUpperCase())).toThrow('duplicate_pair_invalid');
    expect(() => pairOf('abc', ub)).toThrow('duplicate_pair_invalid');

    const first = await seedEntry(ub, ua);
    const again = await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
      insertEntries(trx, {
        rows: [{ id: randomUUID(), ...pairOf(ua, ub), score: 80, fields: FIELDS }],
        now: at(1),
      }),
    );
    expect(again).toBe(0);
    const rows = await adminRows(world, (admin) =>
      admin.query<{ id: string }>('select id::text as id from duplicate_entry'),
    );
    expect(rows).toStrictEqual([{ id: first }]);

    const entry = await findEntry(world.db, first);
    expect(entry).toStrictEqual({
      id: first,
      accountA: ua,
      accountB: ub,
      score: 95,
      fields: FIELDS,
      status: 'open',
      detectedAt: T0,
      detectedAtText: '2026-12-09T10:00:00.000000Z',
      decidedAt: null,
      decidedBy: null,
      decisionReason: null,
      reopened: false,
    });
    expect(await findEntry(world.db, randomUUID())).toBeUndefined();
    expect(await findEntry(world.db, 'abc')).toBeUndefined();
    expect(
      await withAudit(world.db, SYSTEM_CONTEXT, (trx) => insertEntries(trx, { rows: [], now: T0 })),
    ).toBe(0);
  });

  it('TC-R1-08-58 (store) decideEntry and insertLink write the decision and the link', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const [ua = '', ub = ''] = [u1, u2].sort();
    const staff = await seedStaff(world);
    const entryId = await seedEntry(ua, ub);
    const before = await maxChangeId(world);

    const entry = await confirm(entryId, staff, at(600));
    expect(entry).toMatchObject({
      id: entryId,
      accountA: ua,
      accountB: ub,
      status: 'duplicate',
      decidedBy: staff,
      decidedAt: at(600),
      decisionReason: R1,
    });
    expect(await findEntry(world.db, entryId)).toStrictEqual(entry);
    expect(await linkedAccountsOf(world.db, ua)).toStrictEqual([ub]);
    expect(await linkedAccountsOf(world.db, ub)).toStrictEqual([ua]);
    expect(await linkedAccountsOf(world.db, ub.toUpperCase())).toStrictEqual([ua]);
    expect(await linkedAccountsOf(world.db, 'abc')).toStrictEqual([]);

    const changes = await changesAfter(world, before);
    expect(changes.map((c) => [c.table_name, c.operation])).toStrictEqual([
      ['duplicate_entry', 'UPDATE'],
      ['candidate_link', 'INSERT'],
    ]);
    expect(changes[0]?.new_row).toMatchObject({ status: 'duplicate', decision_reason: R1 });
    expect(changes[1]?.new_row).toMatchObject({
      account_a: ua,
      account_b: ub,
      entry_id: entryId,
      linked_by: staff,
      link_reason: R1, // R1-26 (0019)
    });
  });

  it('TC-R1-08-64 (store) decideEntry gives already_decided and not_found', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const staff = await seedStaff(world);
    const entryId = await seedEntry(u1, u2);
    const decide = (id: string, decision: 'duplicate' | 'not_duplicate', now: Date) =>
      withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
        decideEntry(trx, { id, decision, decidedBy: staff, reason: R1, now }),
      );
    const first = await decide(entryId, 'not_duplicate', at(300));
    expect(first).toMatchObject({ status: 'not_duplicate', decidedAt: at(300) });
    const before = await findEntry(world.db, entryId);

    expect(await decide(entryId, 'duplicate', at(600))).toBe('already_decided');
    expect(await findEntry(world.db, entryId)).toStrictEqual(before);
    expect(await decide(randomUUID(), 'duplicate', at(600))).toBe('not_found');
    expect(await decide('abc', 'duplicate', at(600))).toBe('not_found');
  });

  it('TC-R1-08-68 (store) linkedAccountsOf follows links through other accounts', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const c = await seedCandidate(world, 'C10');
    const lonely = await seedCandidate(world, 'C5');
    const staff = await seedStaff(world);
    await confirm(await seedEntry(a, b), staff, at(60));
    await confirm(await seedEntry(b, c), staff, at(120));

    expect(await linkedAccountsOf(world.db, a)).toStrictEqual([b, c].sort());
    expect(await linkedAccountsOf(world.db, c)).toStrictEqual([a, b].sort());
    expect(await linkedAccountsOf(world.db, b)).toStrictEqual([a, c].sort());
    expect(await linkedAccountsOf(world.db, lonely)).toStrictEqual([]);
  });

  it('TC-R1-08-52 (store) listEntries gives pages in the order of detected_at and id', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const u5 = await seedCandidate(world, 'C5');
    const u10 = await seedCandidate(world, 'C10');
    const staff = await seedStaff(world);
    const first = await seedEntry(u1, u2, T0);
    // 2 open entries with the same detected_at (1 call of insertEntries).
    const same = [randomUUID(), randomUUID()];
    await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
      insertEntries(trx, {
        rows: [
          { id: same[0] ?? '', ...pairOf(u1, u5), score: 90, fields: FIELDS },
          { id: same[1] ?? '', ...pairOf(u1, u10), score: 90, fields: FIELDS },
        ],
        now: at(1),
      }),
    );
    const decided = await seedEntry(u2, u5, at(2));
    await confirm(decided, staff, at(3));

    const expected = [first, ...same.sort()];
    const page1 = await listEntries(world.db, { status: 'open', limit: 2 });
    expect(page1.map((e) => e.id)).toStrictEqual(expected.slice(0, 2));
    const last = page1.at(-1);
    if (last === undefined) throw new Error('empty page');
    const page2 = await listEntries(world.db, {
      status: 'open',
      limit: 2,
      after: { detectedAtText: last.detectedAtText, id: last.id },
    });
    expect(page2.map((e) => e.id)).toStrictEqual(expected.slice(2));
    expect(page2[0]?.detectedAtText).toBe('2026-12-09T10:00:01.000000Z');

    const done = await listEntries(world.db, { status: 'duplicate', limit: 10 });
    expect(done.map((e) => e.id)).toStrictEqual([decided]);
    expect(await listEntries(world.db, { status: 'not_duplicate', limit: 10 })).toStrictEqual([]);
  });

  it('TC-R1-08-27 (store) claimWork gives a work row to 1 transaction', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const work = await pendingWork(world.db, 10);
    expect(work).toStrictEqual([{ id: expect.any(String) as unknown, accountId: u1 }]);
    const id = work[0]?.id ?? '';

    await withAudit(world.db, SYSTEM_CONTEXT, async (trx) => {
      expect(await claimWork(trx, id)).toBe(true);
      const other = await world.db.startTransaction().execute();
      try {
        expect(await claimWork(other, id)).toBe(false);
      } finally {
        await other.rollback().execute();
      }
      await markWorkProcessed(trx, id, at(5));
    });

    const again = await world.db.startTransaction().execute();
    try {
      expect(await claimWork(again, id)).toBe(false);
    } finally {
      await again.rollback().execute();
    }
    expect(await pendingWork(world.db, 10)).toStrictEqual([]);
    const rows = await adminRows(world, (admin) =>
      admin.query<{ processed_at: Date | null }>('select processed_at from duplicate_check_work'),
    );
    expect(rows).toStrictEqual([{ processed_at: at(5) }]);
  });

  it('TC-R1-08-03 (store, error) a write that the database refuses gives DuplicateStoreError with no value', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const error = await rejection(
      withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
        insertEntries(trx, {
          rows: [
            { id: randomUUID(), accountA: u1, accountB: randomUUID(), score: 95, fields: FIELDS },
          ],
          now: T0,
        }),
      ),
    );
    expect(error).toMatchObject({
      name: 'DuplicateStoreError',
      message: 'duplicate_write_refused',
      sqlState: expect.stringMatching(/^23/) as unknown,
    });
    expect(JSON.stringify(error)).not.toContain(u1);
  });
});

describe('the unlink of a link (R1-50)', () => {
  it('TC-R1-50-01 (store) a link with the 4 unlink columns null is active', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const staff = await seedStaff(world);
    const entryId = await seedEntry(a, b);
    await confirm(entryId, staff, at(60));

    expect(await linkOf(entryId)).toMatchObject({
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });
    expect(await lk(a)).toStrictEqual([b]);
  });

  it('TC-R1-50-03 (store) linkedAccountsOf does not follow a link that SQL unlinked', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const c = await seedCandidate(world, 'C10');
    const staff = await seedStaff(world);
    const ab = await seedEntry(a, b);
    await confirm(ab, staff, at(60));
    await confirm(await seedEntry(b, c), staff, at(120));

    await sqlUnlink(ab, staff);
    expect(await lk(a)).toStrictEqual([]);
    expect(await lk(b)).toStrictEqual([c]);
  });

  it('TC-R1-50-11 (store) unlinkEntry sets the 4 columns of the link and the decision of the entry', async () => {
    expect(UNLINK_REASON_CODES).toStrictEqual([
      'different_person',
      'wrong_decision',
      'data_entry_error',
      'other',
    ]);
    expect(UNLINK_LOCK).toStrictEqual([7267, 1]);

    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const staff = await seedStaff(world);
    const entryId = await seedEntry(a, b);
    await confirm(entryId, staff, at(600));
    const linkBefore = await linkOf(entryId);
    const before = await maxChangeId(world);

    const result = await unlink(entryId, staff, at(900));
    expect(result).toMatchObject({
      stillLinked: false,
      entry: {
        id: entryId,
        status: 'not_duplicate',
        decidedAt: at(900),
        decidedBy: staff,
        decisionReason: U1,
      },
    });
    expect(await findEntry(world.db, entryId)).toStrictEqual(unlinked(result).entry);
    expect(await linkOf(entryId)).toStrictEqual({
      id: linkBefore?.id,
      linked_at: at(600),
      linked_by: staff,
      unlinked_at: at(900),
      unlinked_by: staff,
      unlink_reason_code: 'different_person',
      unlink_reason: U1,
    });
    const changes = await changesAfter(world, before);
    expect(changes.map((c) => [c.table_name, c.operation])).toStrictEqual([
      ['candidate_link', 'UPDATE'],
      ['duplicate_entry', 'UPDATE'],
    ]);
    expect(await lk(a)).toStrictEqual([]);
    expect(await lk(b)).toStrictEqual([]);
  });

  it('TC-R1-50-25 (store) unlinkEntry gives not_found and not_linked, and changes nothing then', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const u5 = await seedCandidate(world, 'C5');
    const u10 = await seedCandidate(world, 'C10');
    const staff = await seedStaff(world);

    expect(await unlink(randomUUID(), staff, at(900))).toBe('not_found');
    expect(await unlink('abc', staff, at(900))).toBe('not_found');

    const open = await seedEntry(u1, u5);
    expect(await unlink(open, staff, at(900))).toBe('not_linked');
    expect(await findEntry(world.db, open)).toMatchObject({ status: 'open', decidedAt: null });

    const refused = await seedEntry(u1, u10);
    await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
      decideEntry(trx, {
        id: refused,
        decision: 'not_duplicate',
        decidedBy: staff,
        reason: R1,
        now: at(300),
      }),
    );
    const refusedBefore = await findEntry(world.db, refused);
    expect(await unlink(refused, staff, at(900))).toBe('not_linked');
    expect(await findEntry(world.db, refused)).toStrictEqual(refusedBefore);

    const entryId = await seedEntry(u1, u2);
    await confirm(entryId, staff, at(600));
    unlinked(await unlink(entryId, staff, at(900)));
    const entryBefore = await findEntry(world.db, entryId);
    const linkBefore = await linkOf(entryId);
    const before = await maxChangeId(world);
    expect(await unlink(entryId, staff, at(960), 'other', 'Second try')).toBe('not_linked');
    expect(await findEntry(world.db, entryId)).toStrictEqual(entryBefore);
    expect(await linkOf(entryId)).toStrictEqual(linkBefore);
    expect(await changesAfter(world, before)).toStrictEqual([]);
  });

  it('TC-R1-50-29 (store) a chain: the unlink of 1 link splits the group', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const c = await seedCandidate(world, 'C10');
    const staff = await seedStaff(world);
    const ab = await seedEntry(a, b);
    await confirm(ab, staff, at(60));
    await confirm(await seedEntry(b, c), staff, at(120));

    expect(unlinked(await unlink(ab, staff, at(900))).stillLinked).toBe(false);
    expect(await lk(a)).toStrictEqual([]);
    expect(await lk(b)).toStrictEqual([c]);
    expect(await lk(c)).toStrictEqual([b]);
  });

  it('TC-R1-50-30 (store) a triangle: stillLinked is true, then false', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const c = await seedCandidate(world, 'C10');
    const staff = await seedStaff(world);
    const ab = await seedEntry(a, b);
    const bc = await seedEntry(b, c);
    await confirm(ab, staff, at(60));
    await confirm(bc, staff, at(120));
    await confirm(await seedEntry(a, c), staff, at(180));

    expect(unlinked(await unlink(ab, staff, at(900))).stillLinked).toBe(true);
    expect(await lk(a)).toStrictEqual([b, c].sort());
    expect(unlinked(await unlink(bc, staff, at(960))).stillLinked).toBe(false);
    expect(await lk(a)).toStrictEqual([c]);
    expect(await lk(c)).toStrictEqual([a]);
    expect(await lk(b)).toStrictEqual([]);
  });

  it('TC-R1-50-27 (store) 2 unlinks of 1 triangle at the same time run one after the other', async () => {
    for (let round = 0; round < 10; round += 1) {
      await resetDuplicatesWorld(world);
      const a = await seedCandidate(world, 'C1');
      const b = await seedCandidate(world, 'C2');
      const c = await seedCandidate(world, 'C10');
      const staff = await seedStaff(world);
      const ab = await seedEntry(a, b);
      const bc = await seedEntry(b, c);
      await confirm(ab, staff, at(60));
      await confirm(bc, staff, at(120));
      await confirm(await seedEntry(a, c), staff, at(180));

      const results = await Promise.all([unlink(ab, staff, at(900)), unlink(bc, staff, at(900))]);
      const still = results.map((result) => unlinked(result).stillLinked);
      expect(still.filter((value) => value)).toHaveLength(1);
      expect(await lk(a)).toStrictEqual([c]);
      expect(await lk(c)).toStrictEqual([a]);
      expect(await lk(b)).toStrictEqual([]);
    }
  }, 120_000);

  it('TC-R1-50-03 (store, error) a refused unlink write gives DuplicateStoreError with no value', async () => {
    const a = await seedCandidate(world, 'C1');
    const b = await seedCandidate(world, 'C2');
    const staff = await seedStaff(world);
    const entryId = await seedEntry(a, b);
    await confirm(entryId, staff, at(600));

    const error = await rejection(unlink(entryId, staff, at(900), 'different_person', ''));
    expect(error).toMatchObject({
      name: 'DuplicateStoreError',
      message: 'duplicate_write_refused',
      constraint: 'candidate_link_unlink_reason_check',
    });
    expect(await linkOf(entryId)).toMatchObject({
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });
    expect(await findEntry(world.db, entryId)).toMatchObject({ status: 'duplicate' });
  });
});

describe('the queue of R1-26: the filter, the count and the link of an entry', () => {
  // A test condition on 1 account: the account is in the list.
  const inList =
    (ids: readonly string[]) =>
    (account: RawBuilder<unknown>): RawBuilder<unknown> =>
      sql`${account} = any(${ids}::uuid[])`;

  // 1 open entry with the ID (in withAudit).
  async function seedEntryWithId(x: string, y: string, id: string, now: Date): Promise<void> {
    const count = await withAudit(world.db, SYSTEM_CONTEXT, (trx) =>
      insertEntries(trx, { rows: [{ id, ...pairOf(x, y), score: 95, fields: FIELDS }], now }),
    );
    expect(count).toBe(1);
  }

  it('TC-R1-26-81 (store) insertLink writes the reason of the confirm, and findLinkOfEntry gives the link', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const u5 = await seedCandidate(world, 'C5');
    const staff = await seedStaff(world);
    const reason = 'কি'.repeat(500);
    const entryId = await seedEntry(u1, u2);
    await confirm(entryId, staff, at(600), reason);
    const open = await seedEntry(u1, u5);

    const link = await findLinkOfEntry(world.db, entryId);
    expect(link).toStrictEqual({
      linkedAt: at(600),
      linkedBy: staff,
      linkReason: reason,
      unlinkedAt: null,
      unlinkedBy: null,
      unlinkReasonCode: null,
      unlinkReason: null,
    });
    expect(Buffer.from(link?.linkReason ?? '', 'utf8').equals(Buffer.from(reason, 'utf8'))).toBe(
      true,
    );
    expect(await findLinkOfEntry(world.db, open)).toBeUndefined();
    expect(await findLinkOfEntry(world.db, 'abc')).toBeUndefined();
  });

  it('TC-R1-26-28 (store) after an unlink the link keeps the confirm and has the unlink', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const staff = await seedStaff(world);
    const entryId = await seedEntry(u1, u2);
    await confirm(entryId, staff, at(600));
    unlinked(await unlink(entryId, staff, at(1200)));

    expect(await findLinkOfEntry(world.db, entryId)).toStrictEqual({
      linkedAt: at(600),
      linkedBy: staff,
      linkReason: R1,
      unlinkedAt: at(1200),
      unlinkedBy: staff,
      unlinkReasonCode: 'different_person',
      unlinkReason: U1,
    });
  });

  it('TC-R1-26-15 (store) detectedUntil takes an entry at the exact time and not 1 ms later', async () => {
    const [u1, u2, u3, u4, u5, u6] = [
      await seedCandidate(world, 'C1'),
      await seedCandidate(world, 'C2'),
      await seedCandidate(world, 'C3'),
      await seedCandidate(world, 'C4'),
      await seedCandidate(world, 'C5'),
      await seedCandidate(world, 'C6'),
    ];
    const t = at(0);
    const exact = await seedEntry(u1, u2, t);
    await seedEntry(u3, u4, new Date(t.getTime() + 1));
    const older = await seedEntry(u5, u6, at(-86_400));

    const filter = { status: 'open', detectedUntil: t } as const;
    const list = await listEntries(world.db, { ...filter, limit: 10 });
    expect(list.map((e) => e.id)).toStrictEqual([older, exact]);
    expect(await countEntries(world.db, filter)).toBe(2);
  });

  it('TC-R1-26-14 (store) accountMatch takes an entry when 1 of its 2 accounts matches, 1 time', async () => {
    const [u1, u2, u3, u4, u5, u6] = [
      await seedCandidate(world, 'C1'),
      await seedCandidate(world, 'C2'),
      await seedCandidate(world, 'C3'),
      await seedCandidate(world, 'C4'),
      await seedCandidate(world, 'C5'),
      await seedCandidate(world, 'C6'),
    ];
    const both = await seedEntry(u1, u2, at(0));
    const [, bigger = ''] = [u3, u4].sort();
    const onlyB = await seedEntry(u3, u4, at(1));
    await seedEntry(u5, u6, at(2));
    const filter = { status: 'open', accountMatch: inList([u1, u2, bigger]) } as const;

    const list = await listEntries(world.db, { ...filter, limit: 10 });
    expect(list.map((e) => e.id)).toStrictEqual([both, onlyB]);
    expect(await countEntries(world.db, filter)).toBe(2);
    const none = { status: 'duplicate', accountMatch: inList([u1, u2, bigger]) } as const;
    expect(await listEntries(world.db, { ...none, limit: 10 })).toStrictEqual([]);
    expect(await countEntries(world.db, none)).toBe(0);
  });

  it('TC-R1-26-22 (store) the order is detected_at, then id, and the position works with microseconds', async () => {
    const names = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'] as const;
    const u: string[] = [];
    for (const name of names) u.push(await seedCandidate(world, name));
    const h = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${String(n)}`);
    const t = new Date('2026-12-01T00:00:00.000Z');
    // Inserted in the order H3, H1, H4, H2.
    for (const index of [2, 0, 3, 1]) {
      await seedEntryWithId(u[index * 2] ?? '', u[index * 2 + 1] ?? '', h[index] ?? '', t);
    }
    await asAdmin(world, (admin) =>
      admin.query(
        "update duplicate_entry set detected_at = '2026-12-01T00:00:00.000001Z' where id = $1",
        [h[3]],
      ),
    );

    const seen: string[] = [];
    let after: { detectedAtText: string; id: string } | undefined;
    for (let page = 0; page < 5; page += 1) {
      const rows = await listEntries(world.db, {
        status: 'open',
        limit: 1,
        ...(after === undefined ? {} : { after }),
      });
      if (rows.length === 0) break;
      const [row] = rows;
      if (row === undefined) break;
      seen.push(row.id);
      after = { detectedAtText: row.detectedAtText, id: row.id };
    }
    expect(seen).toStrictEqual(h);
    expect(after?.detectedAtText).toBe('2026-12-01T00:00:00.000001Z');
    if (after === undefined) throw new Error('no position');
    expect(await listEntries(world.db, { status: 'open', limit: 1, after })).toStrictEqual([]);
    expect(await countEntries(world.db, { status: 'open' })).toBe(4);
  });
});
