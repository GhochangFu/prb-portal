// The links after an unlink (R1-50 P6, P7): linkedAccountsOf follows only the active links, the
// unlink removes only the 1 link of the entry (option A), and the check of the worker does not
// open and does not link an unlinked pair again.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { loggedIn, useDuplicateWorld, type DuplicateWorld } from './duplicate-world.js';
import {
  UL1,
  at50,
  c11,
  entryId,
  link,
  linkOf,
  linkRows,
  linkedWorld,
  lk,
  one,
  session,
  ub,
  unlinkEvents,
} from './unlink-world.js';

const world = useDuplicateWorld();

const CENTRAL = 'prb_central';
const ROUNDS = 20;

const sorted = (...ids: string[]): string[] => [...ids].sort();

// The new duplicate.check events after the number of events `from`.
async function checkEvents(w: DuplicateWorld, from: number): Promise<Row[]> {
  return (await w.auditEvents('duplicate.check')).slice(from);
}

describe('the links after an unlink', () => {
  it('TC-R1-50-29 a chain: the unlink of 1 link splits the group', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10'],
      [
        ['C1', 'C2'],
        ['C2', 'C10'],
      ],
    );
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const c10 = one(made, 'C10');
    const u2 = c2.account.id;
    const u10 = c10.account.id;
    const cookie = session(sessions, 'PA1').cookie;
    const e12 = await e('C1', 'C2');
    const e210 = await e('C2', 'C10');
    expect(await lk(w, c1)).toStrictEqual(sorted(u2, u10));
    const link210 = await linkOf(w, e210);

    // (a)
    const a = await ub(m, e12, UL1, { cookie });
    expect(a.status).toBe(200);
    expect((a.body as { stillLinked: boolean }).stillLinked).toBe(false);
    expect(await lk(w, c1)).toStrictEqual([]);
    expect(await lk(w, c2)).toStrictEqual([u10]);
    expect(await lk(w, c10)).toStrictEqual([u2]);
    expect(await linkOf(w, e210)).toStrictEqual(link210);
    expect((await w.entryOf(c1, c10))?.status).toBe('open');
    // (b)
    const b = await ub(m, e210, UL1, { cookie });
    expect(b.status).toBe(200);
    expect((b.body as { stillLinked: boolean }).stillLinked).toBe(false);
    for (const c of [c1, c2, c10]) expect(await lk(w, c)).toStrictEqual([]);
    expect((await w.entryOf(c1, c10))?.status).toBe('open');
  });

  it('TC-R1-50-30 a triangle: the answer says that the 2 accounts are still linked', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10'],
      [
        ['C1', 'C2'],
        ['C2', 'C10'],
        ['C1', 'C10'],
      ],
    );
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const c10 = one(made, 'C10');
    const u1 = c1.account.id;
    const u2 = c2.account.id;
    const u10 = c10.account.id;
    const cookie = session(sessions, 'PA1').cookie;
    const e12 = await e('C1', 'C2');
    const e210 = await e('C2', 'C10');
    const e110 = await e('C1', 'C10');
    const link210 = await linkOf(w, e210);
    const link110 = await linkOf(w, e110);

    // (a)
    const a = await ub(m, e12, UL1, { cookie });
    expect(a.status).toBe(200);
    expect((a.body as { stillLinked: boolean }).stillLinked).toBe(true);
    expect(await lk(w, c1)).toStrictEqual(sorted(u2, u10));
    expect(await lk(w, c2)).toStrictEqual(sorted(u1, u10));
    expect(await linkOf(w, e210)).toStrictEqual(link210);
    expect(await linkOf(w, e110)).toStrictEqual(link110);
    // (b)
    const b = await ub(m, e210, UL1, { cookie });
    expect(b.status).toBe(200);
    expect((b.body as { stillLinked: boolean }).stillLinked).toBe(false);
    expect(await lk(w, c1)).toStrictEqual([u10]);
    expect(await lk(w, c10)).toStrictEqual([u1]);
    expect(await lk(w, c2)).toStrictEqual([]);
  });

  it('TC-R1-50-31 a chain of 4 splits in 2 groups, and linkedAccountsOf reads the unlink columns', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10', 'C11'],
      [
        ['C1', 'C2'],
        ['C2', 'C10'],
        ['C10', 'C11'],
      ],
    );
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const c10 = one(made, 'C10');
    const c11_ = one(made, 'C11');
    const pa1 = session(sessions, 'PA1');
    const e12 = await e('C1', 'C2');

    const res = await ub(m, await e('C2', 'C10'), UL1, { cookie: pa1.cookie });

    expect(res.status).toBe(200);
    expect((res.body as { stillLinked: boolean }).stillLinked).toBe(false);
    expect(await lk(w, c1)).toStrictEqual([c2.account.id]);
    expect(await lk(w, c2)).toStrictEqual([c1.account.id]);
    expect(await lk(w, c10)).toStrictEqual([c11_.account.id]);
    expect(await lk(w, c11_)).toStrictEqual([c10.account.id]);
    // No trigger runs: a change of the table with SQL, not a change of the portal.
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "update public.candidate_link set unlinked_at = now(), unlinked_by = $1, unlink_reason_code = 'other', unlink_reason = 'sql' where entry_id = $2",
        [pa1.seeded.account.id, e12],
      ),
    );
    expect(await lk(w, c1)).toStrictEqual([]);
    expect(await lk(w, c2)).toStrictEqual([]);
  });

  it('TC-R1-50-32 a new check does not open and does not link an unlinked pair again', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const pa1 = session(sessions, 'PA1');
    const e12 = await e('C1', 'C2');
    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
    expect((await w.workRows()).filter((row) => row.processed_at === null)).toHaveLength(0);

    const expectStill = async (from: number) => {
      const entries = await w.entries();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        id: e12,
        status: 'not_duplicate',
        decided_by: pa1.seeded.account.id,
        decision_reason: UL1.reason,
      });
      const links = await linkRows(w);
      expect(links).toHaveLength(1);
      expect(links[0]?.unlinked_at).not.toBeNull();
      expect(await lk(w, c1)).toStrictEqual([]);
      const events = await checkEvents(w, from);
      expect(events).toHaveLength(1);
      expect(events[0]?.new_value).toStrictEqual({ entries: 0 });
    };
    for (const [candidate, change] of [
      [c1, {}],
      [c2, { motherName: 'MITA MANDAL' }],
    ] as const) {
      const work = (await w.workRows()).length;
      const from = (await w.auditEvents('duplicate.check')).length;
      expect((await w.saveFather(candidate, 'SUBRATA MANDAL', change)).status).toBe(200);
      expect(await w.workRows()).toHaveLength(work + 1);
      await w.settle();
      await expectStill(from);
    }
  });

  it('TC-R1-50-33 a pair that was never checked is still found after an unlink', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const e12 = await e('C1', 'C2');
    expect((await ub(m, e12, UL1, { cookie: session(sessions, 'PA1').cookie })).status).toBe(200);

    const c11_ = await c11(w);
    await w.settle();

    const events = (await w.auditEvents('duplicate.check')).filter(
      (row) => row.object_id === c11_.account.id,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.new_value).toStrictEqual({ entries: 2 });
    expect((await w.entryOf(c1, c11_))?.status).toBe('open');
    expect((await w.entryOf(c2, c11_))?.status).toBe('open');
    expect((await w.entryOf(c1, c2))?.status).toBe('not_duplicate');
    expect(await linkRows(w)).toHaveLength(1);
  });

  it('TC-R1-50-34 an unlink and a check of the worker at the same time', async () => {
    const w = world();
    at50(w, 0);
    const pu4 = await loggedIn(w, 'PU4');
    const m = pu4.m;
    const pa1 = await loggedIn(w, 'PA1', m);
    const statuses: number[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const n = String(round).padStart(2, '0');
      const x = await w.register({
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        mobile: `98765460${n}`,
      });
      const y = await w.register({
        name: 'ANANYA MANDAL',
        dateOfBirth: '2003-08-14',
        mobile: `98765470${n}`,
      });
      for (const c of [x, y]) expect((await w.saveFather(c, 'SUBRATA MONDAL')).status).toBe(200);
      await w.settle();
      const id = await link(w, m, pu4.cookie, x, y);
      expect((await w.saveFather(x, 'SUBRATA MANDAL')).status).toBe(200);

      const [res] = await Promise.all([ub(m, id, UL1, { cookie: pa1.cookie }), w.settle()]);
      statuses.push(res.status);

      expect(res.status).toBe(200);
      const pair = await entryId(w, x, y);
      expect(pair).toBe(id);
      const entries = (await w.entries()).filter(
        (row) =>
          [row.account_a, row.account_b].sort().join() ===
          [x.account.id, y.account.id].sort().join(),
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]?.status).toBe('not_duplicate');
      const links = (await linkRows(w)).filter((row) => row.entry_id === id);
      expect(links).toHaveLength(1);
      expect(links[0]?.unlinked_at).not.toBeNull();
      expect((await w.workRows()).filter((row) => row.processed_at === null)).toHaveLength(0);
      expect(await unlinkEvents(w, id)).toHaveLength(1);
    }
    expect(statuses).not.toContain(500);
    expect(
      w.workerLog.lines.filter((line) => line.fields.event === 'duplicate_check_failed'),
    ).toHaveLength(0);
  });
});
