// The pair answer of the duplicate queue (R1-26): only the fields of the match rule and the score;
// the decision of a decided pair; for an unlinked pair the confirm that made the link and the
// unlink next to it (lead decision Q6). The entry ID comes only from the path.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  R1,
  dd,
  dg,
  dl,
  loggedIn,
  withE12,
  type Candidate,
  type DuplicateWorld,
  type Seeded,
  type StaffApiApp,
} from './duplicate-world.js';
import { at26, c12, c13, expectPlainError, useQueueWorld } from './queue-world.js';
import { U1, UL1, linkOf, ub } from './unlink-world.js';

const world = useQueueWorld();

const PAIR_KEYS = [
  'accounts',
  'decision',
  'detectedAt',
  'fields',
  'id',
  'reopened',
  'score',
  'status',
  'unlink',
].sort();
const ACCOUNT_KEYS = [
  'dateOfBirth',
  'fatherName',
  'motherName',
  'name',
  'registeredAt',
  'registrationNo',
].sort();
const LIST_KEYS = ['drives', 'items', 'nextCursor', 'total'];
const ITEM_KEYS = ['accounts', 'detectedAt', 'id', 'score', 'status'];
const LIST_ACCOUNT_KEYS = ['fatherName', 'motherName', 'name', 'registrationNo'];

type Body = Record<string, unknown> & { accounts: Record<string, unknown>[] };

const bodyOf = (res: request.Response): Body => res.body as Body;

async function entryOf(w: DuplicateWorld, x: Candidate, y: Candidate): Promise<string> {
  const row = await w.entryOf(x, y);
  if (typeof row?.id !== 'string') throw new Error('no entry');
  return row.id;
}

async function linkReasonOf(w: DuplicateWorld, entry: string): Promise<unknown> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select link_reason from public.candidate_link where entry_id = $1::uuid',
          [entry],
        )
      ).rows[0]?.link_reason,
  );
}

// e(1,2) linked by PU4 at T0 - 3600 and unlinked by PA1 (UL1) at T0 - 1800. before: a step after
// the link and before the unlink.
async function unlinkedE12(
  w: DuplicateWorld,
  before: (e12: string) => Promise<void> = () => Promise.resolve(),
): Promise<{
  e12: string;
  c: Candidate[];
  m: StaffApiApp;
  pu4: Seeded;
  pa1: Seeded;
}> {
  at26(w, -7200);
  const { c1, c2, e12 } = await withE12(w);
  at26(w, -3600);
  const pu4 = await loggedIn(w, 'PU4');
  const linked = await dd(
    pu4.m,
    e12,
    { decision: 'duplicate', reason: R1 },
    { cookie: pu4.cookie },
  );
  expect(linked.status).toBe(200);
  await before(e12);
  at26(w, -1800);
  const pa1 = await loggedIn(w, 'PA1', pu4.m);
  expect((await ub(pu4.m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
  at26(w, 0);
  return { e12, c: [c1, c2], m: pu4.m, pu4: pu4.seeded, pa1: pa1.seeded };
}

describe('the pair answer of the duplicate queue', () => {
  it('TC-R1-26-26 an open pair has only the fields of the match rule, and decision and unlink null', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');

    const res = await dg(m, e12, { cookie });

    expect(res.status).toBe(200);
    const body = bodyOf(res);
    expect(Object.keys(body).sort()).toStrictEqual(PAIR_KEYS);
    expect(body.status).toBe('open');
    expect(body.fields).toStrictEqual({
      name: true,
      dateOfBirth: true,
      fatherName: true,
      motherName: true,
    });
    expect(body.decision).toBeNull();
    expect(body.unlink).toBeNull();
    for (const account of body.accounts) {
      expect(Object.keys(account).sort()).toStrictEqual(ACCOUNT_KEYS);
    }
    expect(
      body.accounts.map((account) => [
        account.registrationNo,
        account.name,
        account.dateOfBirth,
        account.fatherName,
        account.motherName,
      ]),
    ).toStrictEqual([
      [c1.account.registrationNo, 'ANANYA MONDAL', '2003-08-14', 'SUBRATA MONDAL', 'MITA MONDAL'],
      [c2.account.registrationNo, 'ANANYA MANDAL', '2003-08-14', 'SUBRATA MANDAL', 'MITA MONDAL'],
    ]);
    for (const one of [c1, c2]) {
      expect(res.text).not.toContain(one.account.id);
      expect(res.text).not.toContain(one.mobile);
    }
    expect(res.text).not.toContain('@example.test');
    expect(res.text).not.toContain('aadhaar');
  });

  it('TC-R1-26-27 a decided pair has its decision and unlink null', async () => {
    const w = world();
    at26(w, -7200);
    const { e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    await w.settle();
    const e34 = await entryOf(w, c3, c4);
    at26(w, -3600);
    const pu4 = await loggedIn(w, 'PU4');
    const m = pu4.m;
    expect(
      (await dd(m, e12, { decision: 'duplicate', reason: R1 }, { cookie: pu4.cookie })).status,
    ).toBe(200);
    expect(
      (await dd(m, e34, { decision: 'not_duplicate', reason: R1 }, { cookie: pu4.cookie })).status,
    ).toBe(200);
    at26(w, 0);
    const pa1 = await loggedIn(w, 'PA1', m);

    const first = await dg(m, e12, { cookie: pa1.cookie });
    const second = await dg(m, e34, { cookie: pa1.cookie });

    const decidedBy = { name: pu4.seeded.account.name };
    expect(first.status).toBe(200);
    expect(bodyOf(first).status).toBe('duplicate');
    expect(bodyOf(first).decision).toStrictEqual({
      decision: 'duplicate',
      reason: R1,
      decidedAt: '2026-12-15T09:00:00.000Z',
      decidedBy,
    });
    expect(bodyOf(first).unlink).toBeNull();
    expect(second.status).toBe(200);
    expect(bodyOf(second).status).toBe('not_duplicate');
    expect(bodyOf(second).decision).toStrictEqual({
      decision: 'not_duplicate',
      reason: R1,
      decidedAt: '2026-12-15T09:00:00.000Z',
      decidedBy,
    });
    expect(bodyOf(second).unlink).toBeNull();
  });

  it('TC-R1-26-28 an unlinked pair shows the confirm as the decision and the unlink next to it', async () => {
    const w = world();
    const made = await unlinkedE12(w);
    const { e12, c, m } = made;
    const pu4 = { seeded: made.pu4, cookie: await w.staffLogin(m, made.pu4) };
    const pa1 = { seeded: made.pa1, cookie: await w.staffLogin(m, made.pa1) };

    const byPu4 = await dg(m, e12, { cookie: pu4.cookie });
    const byPa1 = await dg(m, e12, { cookie: pa1.cookie });

    expect([byPu4.status, byPa1.status]).toStrictEqual([200, 200]);
    expect(byPa1.body).toStrictEqual(byPu4.body);
    const body = bodyOf(byPu4);
    expect(body.status).toBe('not_duplicate');
    expect(body.decision).toStrictEqual({
      decision: 'duplicate',
      reason: R1,
      decidedAt: '2026-12-15T09:00:00.000Z',
      decidedBy: { name: pu4.seeded.account.name },
    });
    expect(body.unlink).toStrictEqual({
      reasonCode: 'different_person',
      reason: U1,
      unlinkedAt: '2026-12-15T09:30:00.000Z',
      unlinkedBy: { name: pa1.seeded.account.name },
    });
    for (const id of [
      pu4.seeded.account.id,
      pa1.seeded.account.id,
      ...c.map((x) => x.account.id),
    ]) {
      expect(byPu4.text).not.toContain(id);
    }
    expect(await linkReasonOf(w, e12)).toBe(R1);
  });

  it('TC-R1-26-28 (old link) a link with no stored reason gives decision.reason null', async () => {
    const w = world();
    const made = await unlinkedE12(w, async (entry) => {
      await w.pg.guardOff('prb_central', (c) =>
        c.query('update public.candidate_link set link_reason = null where entry_id = $1::uuid', [
          entry,
        ]),
      );
    });
    const { e12, m } = made;
    const cookie = await w.staffLogin(m, made.pa1);

    const res = await dg(m, e12, { cookie });

    expect(res.status).toBe(200);
    expect((bodyOf(res).decision as { reason: unknown }).reason).toBeNull();
    expect(bodyOf(res).unlink).not.toBeNull();
  });

  it('TC-R1-26-29 the entry ID of the path: 404, 400, and capital letters', async () => {
    const w = world();
    at26(w, -7200);
    const { c1, e12 } = await withE12(w);
    at26(w, -3600);
    const pu4 = await loggedIn(w, 'PU4');
    const m = pu4.m;
    expect(
      (await dd(m, e12, { decision: 'duplicate', reason: R1 }, { cookie: pu4.cookie })).status,
    ).toBe(200);
    const lid = (await linkOf(w, e12))?.id as string;
    at26(w, 0);
    const pa1 = await loggedIn(w, 'PA1', m);
    const before = await w.auditCounts();

    for (const id of [randomUUID(), c1.account.id, lid]) {
      const res = await dg(m, id, { cookie: pa1.cookie });
      expectPlainError(res, 404, 'duplicate_not_found');
      expect(res.text).not.toContain('ANANYA');
    }
    for (const id of ['abc', encodeURIComponent("1' OR '1'='1"), 'a'.repeat(37)]) {
      const res = await dg(m, id, { cookie: pa1.cookie });
      expectPlainError(res, 400, 'bad_request');
      expect(res.text).not.toContain('ANANYA');
      expect(res.text).not.toContain('select');
    }
    expect(await w.auditCounts()).toStrictEqual(before);
    const upper = await dg(m, e12.toUpperCase(), { cookie: pa1.cookie });
    expect(upper.status).toBe(200);
    expect(bodyOf(upper).id).toBe(e12);
    const reads = await w.auditEvents('duplicate.read');
    expect(reads.map((row) => row.object_id)).toStrictEqual([e12]);
  });

  it('TC-R1-26-30 Bengali names and spelling variants come as stored', async () => {
    const w = world();
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    const c8 = await w.candidate('C8');
    const c9 = await w.candidate('C9');
    const x12 = await c12(w);
    const x13 = await c13(w);
    await w.settle();
    const entries = [
      await entryOf(w, c3, c4),
      await entryOf(w, c8, c9),
      await entryOf(w, x12, x13),
    ];
    const { m, cookie } = await loggedIn(w, 'PU4');

    const list = await dl(m, { cookie });
    const pairs = [];
    for (const id of entries) pairs.push(await dg(m, id, { cookie }));

    const all = [list, ...pairs];
    for (const res of all) {
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    }
    const text = Buffer.from(all.map((res) => res.text).join('\n'), 'utf8');
    const names = [
      'SK. RAHAMAN',
      'SHAIKH RAHMAN',
      'অনন্যা মণ্ডল',
      'অনন্যা মন্ডল',
      'সুব্রত মণ্ডল',
      'সূব্রত মন্ডল',
      'রহিম শেখ',
      'RAHIM SHEIKH',
    ];
    for (const name of names) {
      expect(text.includes(Buffer.from(name.normalize('NFC'), 'utf8')), name).toBe(true);
    }
    expect((bodyOf(pairs[2] as request.Response).fields as { name: boolean }).name).toBe(true);
    const listBody = list.body as { items: Body[] };
    expect(Object.keys(listBody).sort()).toStrictEqual(LIST_KEYS);
    for (const item of listBody.items) {
      expect(Object.keys(item).sort()).toStrictEqual(ITEM_KEYS);
      for (const account of item.accounts) {
        expect(Object.keys(account).sort()).toStrictEqual(LIST_ACCOUNT_KEYS);
      }
    }
    for (const res of pairs) {
      const body = bodyOf(res);
      expect(Object.keys(body).sort()).toStrictEqual(PAIR_KEYS);
      for (const account of body.accounts) {
        expect(Object.keys(account).sort()).toStrictEqual(ACCOUNT_KEYS);
      }
    }
  });
});
