// The paging of the duplicate queue (R1-26): 50 items for each page, the order detected_at then
// id, total on each page, the cursor that binds the filter and the cutoff of the first page, and
// the walk while other requests change the rows.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { encodeAuditCursor } from '../src/audit-view/cursor.js';
import { R1, dd, dl, loggedIn, type StaffApiApp } from './duplicate-world.js';
import {
  at26,
  expectPlainError,
  iso26,
  fq,
  pg,
  seedEntryAt,
  seedPair,
  signIn,
  useQueueWorld,
} from './queue-world.js';

const world = useQueueWorld();
const PG_TIMEOUT = { timeout: 120_000 };

interface QueueBody {
  items: { id: string; detectedAt: string }[];
  nextCursor: string | null;
  total: number;
}

const bodyOf = (res: request.Response): QueueBody => res.body as QueueBody;
const ids = (res: request.Response): string[] => bodyOf(res).items.map((item) => item.id);

// The pages of the query, from the first page with each nextCursor until it is null.
async function walk(m: StaffApiApp, cookie: string, query: string): Promise<request.Response[]> {
  const pages: request.Response[] = [];
  let cursor: string | null = null;
  do {
    const parts = [query, cursor === null ? '' : `cursor=${cursor}`].filter((part) => part !== '');
    const res: request.Response = await dl(
      m,
      { cookie },
      parts.length === 0 ? '' : `?${parts.join('&')}`,
    );
    expect(res.status).toBe(200);
    pages.push(res);
    cursor = bodyOf(res).nextCursor;
    if (pages.length > 200) throw new Error('the walk does not end');
  } while (cursor !== null);
  return pages;
}

describe('the paging of the duplicate queue', () => {
  it('TC-R1-26-20 3 pages of 50, 50 and 20 with total 120 on each page', PG_TIMEOUT, async () => {
    const w = world();
    const g = await pg(w);
    const { m, cookie } = await loggedIn(w, 'PU4');

    const pages = await walk(m, cookie, '');

    expect(pages).toHaveLength(3);
    expect(pages.map(ids)).toStrictEqual([g.slice(0, 50), g.slice(50, 100), g.slice(100, 120)]);
    expect(new Set(pages.flatMap(ids)).size).toBe(120);
    expect(pages.map((res) => bodyOf(res).total)).toStrictEqual([120, 120, 120]);
    expect(pages.map((res) => bodyOf(res).nextCursor === null)).toStrictEqual([false, false, true]);
    const events = await w.auditEvents('duplicate.list_read');
    expect(
      events.map((row) => {
        const value = row.new_value as Record<string, unknown>;
        return [value.page, value.returned, value.total];
      }),
    ).toStrictEqual([
      ['first', 50, 120],
      ['next', 50, 120],
      ['next', 20, 120],
    ]);
  });

  it('TC-R1-26-21 limit 1 and 100 work, 0 and 101 give 400', PG_TIMEOUT, async () => {
    const w = world();
    const g = await pg(w);
    const { m, cookie } = await loggedIn(w, 'PU4');

    const a = await dl(m, { cookie }, '?limit=1');
    expect(ids(a)).toStrictEqual([g[0]]);
    expect(bodyOf(a).total).toBe(120);
    expect(bodyOf(a).nextCursor).not.toBeNull();
    const b = await dl(m, { cookie }, '?limit=100');
    expect(ids(b)).toStrictEqual(g.slice(0, 100));
    expect(bodyOf(b).total).toBe(120);
    const cursor = bodyOf(b).nextCursor;
    expect(cursor).not.toBeNull();
    const c = await dl(m, { cookie }, `?limit=100&cursor=${cursor ?? ''}`);
    expect(ids(c)).toStrictEqual(g.slice(100, 120));
    expect(bodyOf(c).nextCursor).toBeNull();
    expectPlainError(await dl(m, { cookie }, '?limit=0'), 400, 'bad_request');
    expectPlainError(await dl(m, { cookie }, '?limit=101'), 400, 'bad_request');
  });

  it('TC-R1-26-22 pairs with the same detected_at come in the order of the id', async () => {
    const w = world();
    const h = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${String(n)}`);
    // The seeds in another order than the ID order.
    for (const index of [2, 0, 3, 1]) {
      const [x, y] = await seedPair(w, index + 1);
      await seedEntryAt(w, x, y, '2026-12-01T00:00:00.000Z', h[index]);
    }
    await w.pg.guardOff('prb_central', (c) =>
      c.query(
        "update public.duplicate_entry set detected_at = '2026-12-01T00:00:00.000001Z' where id = $1::uuid",
        [h[3]],
      ),
    );
    const { m, cookie } = await loggedIn(w, 'PU4');

    const pages = await walk(m, cookie, 'limit=1');

    expect(pages.map(ids)).toStrictEqual(h.map((id) => [id]));
    for (const res of pages) {
      expect(bodyOf(res).items[0]?.detectedAt).toBe('2026-12-01T00:00:00.000Z');
      expect(bodyOf(res).total).toBe(4);
    }
  });

  it('TC-R1-26-23 a cursor of another filter or a changed cursor gives 400', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const m = f.m;
    const k = bodyOf(await dl(m, { cookie }, '?limit=1')).nextCursor ?? '';
    const k2 =
      bodyOf(await dl(m, { cookie }, '?drive=kpsi26&olderThanDays=7&limit=1')).nextCursor ?? '';
    expect(k).not.toBe('');
    expect(k2).not.toBe('');
    const before = await w.auditCounts();
    const [payload = '', check = ''] = k.split('.');
    const changedChar = payload.charAt(5) === 'A' ? 'B' : 'A';
    const changed = `${payload.slice(0, 5)}${changedChar}${payload.slice(6)}.${check}`;
    const audit = encodeAuditCursor(
      { recordedAt: '2026-12-15T09:00:00.000000Z', id: '12' },
      '0123456789abcdef',
    );

    const refused = [
      `cursor=${k}&drive=kpsi26`,
      `cursor=${k}&olderThanDays=7`,
      `cursor=${k}&status=duplicate`,
      `cursor=${k2}&drive=kpsi26&olderThanDays=30`,
      `cursor=${k2}&drive=wbpc26&olderThanDays=7`,
      `cursor=${k2}`,
      `cursor=${changed}`,
      `cursor=${audit}`,
    ];
    for (const query of refused) {
      expectPlainError(await dl(m, { cookie }, `?limit=1&${query}`), 400, 'bad_request');
    }
    expect(await w.auditCounts()).toStrictEqual(before);
    const d = await dl(m, { cookie }, `?limit=1&cursor=${k}&status=open`);
    expect(ids(d)).toStrictEqual([f.q.Q2]);
    const e = await dl(m, { cookie }, `?limit=2&cursor=${k}`);
    expect(ids(e)).toStrictEqual([f.q.Q2, f.q.Q3]);
    const i = await dl(m, { cookie }, `?limit=1&cursor=${k2}&drive=kpsi26&olderThanDays=7`);
    expect(ids(i)).toStrictEqual([f.q.Q3]);
  });

  it('TC-R1-26-24 the cutoff of the first page stays for the next pages', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const m = f.m;

    const first = await dl(m, { cookie }, '?olderThanDays=7&limit=2');
    at26(w, 1);
    const next = await dl(
      m,
      { cookie },
      `?olderThanDays=7&limit=2&cursor=${bodyOf(first).nextCursor ?? ''}`,
    );
    const again = await dl(m, { cookie }, '?olderThanDays=7');

    expect(ids(first)).toStrictEqual([f.q.Q1, f.q.Q2]);
    expect(bodyOf(first).total).toBe(4);
    expect(ids(next)).toStrictEqual([f.q.Q3, f.q.Q4]);
    expect(bodyOf(next).total).toBe(4);
    expect(bodyOf(next).nextCursor).toBeNull();
    expect(ids(again)).toStrictEqual([f.q.Q1, f.q.Q2, f.q.Q3, f.q.Q4, f.q.Q5]);
    expect(bodyOf(again).total).toBe(5);
  });

  it(
    'TC-R1-26-25 a decision and a new pair between 2 pages give no pair 2 times',
    PG_TIMEOUT,
    async () => {
      const w = world();
      const g = await pg(w);
      const pu4 = await loggedIn(w, 'PU4');
      const m = pu4.m;
      const sa1 = await loggedIn(w, 'SA1', m);

      const page1 = await dl(m, { cookie: pu4.cookie });
      const refused = await dd(
        m,
        g[59] ?? '',
        { decision: 'not_duplicate', reason: R1 },
        { cookie: sa1.cookie },
      );
      expect(refused.status).toBe(200);
      const [x, y] = await seedPair(w, 121);
      const g121 = await seedEntryAt(w, x, y, iso26(0));
      const page2 = await dl(
        m,
        { cookie: pu4.cookie },
        `?cursor=${bodyOf(page1).nextCursor ?? ''}`,
      );
      const page3 = await dl(
        m,
        { cookie: pu4.cookie },
        `?cursor=${bodyOf(page2).nextCursor ?? ''}`,
      );

      for (const res of [page1, page2, page3]) expect(res.status).toBe(200);
      expect(ids(page2)).toStrictEqual([...g.slice(50, 59), ...g.slice(60, 101)]);
      expect(bodyOf(page2).total).toBe(120);
      expect(ids(page3)).toStrictEqual([...g.slice(101, 120), g121]);
      expect(bodyOf(page3).total).toBe(120);
      expect(bodyOf(page3).nextCursor).toBeNull();
      const all = [page1, page2, page3].flatMap(ids);
      expect(new Set(all).size).toBe(all.length);
      expect(ids(page2)).not.toContain(g[59]);
    },
  );
});
