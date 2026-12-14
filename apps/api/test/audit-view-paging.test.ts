// The keyset paging of the audit list (R1-28): recorded_at from new to old, then id from high to
// low; the cursor holds the full microsecond text, so no row is lost or read 2 times, and a large
// table is read through the index.
import { listAuditEventsQuery } from '@prb/audit';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { decodeAuditCursor, filterDigest } from '../src/audit-view/cursor.js';
import { parseListQuery } from '../src/audit-view/filter.js';
import { CENTRAL_DB, EVENTS, R4, ids, useAuditViewWorld } from './audit-view-world.js';
import { T0 } from './staff-world.js';

const world = useAuditViewWorld();

interface Page {
  items: { id: string; recordedAt: string }[];
  nextCursor: string | null;
}

function expectUnique(values: readonly string[]): void {
  expect(new Set(values).size).toBe(values.length);
}

describe('the keyset paging of the audit list', () => {
  it('TC-R1-28-27: keyset paging gives each row 1 time', async () => {
    const w = world();
    await w.seedEvents(
      'central',
      Array.from({ length: 7 }, (_, index) => ({
        id: 501 + index,
        recordedAt: new Date(Date.parse('2026-12-08T07:00:00.000Z') + index * 60_000).toISOString(),
      })),
    );
    const { m, cookie } = await w.signedIn('SA1');
    const pages: string[][] = [];
    const cursors: (string | null)[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor === null ? '' : `&cursor=${cursor}`;
      const res = await m.send('get', `${EVENTS}?${R4}&limit=3${query}`, { cookie });
      expect(res.status).toBe(200);
      pages.push(ids(res));
      cursor = (res.body as Page).nextCursor;
      cursors.push(cursor);
    } while (cursor !== null && pages.length < 10);
    expect(pages).toEqual([['507', '506', '505'], ['504', '503', '502'], ['501']]);
    expect(cursors.map((one) => one !== null)).toEqual([true, true, false]);
    const reads = await w.auditEvents('audit.list_read');
    expect(reads.map((row) => (row.new_value as { page: string }).page)).toEqual([
      'first',
      'next',
      'next',
    ]);
    expect(reads.map((row) => (row.new_value as { returned: number }).returned)).toEqual([3, 3, 1]);
  });

  it('TC-R1-28-28: 2 rows in 1 millisecond are not lost', async () => {
    const w = world();
    await w.seedEvents('central', [
      { id: 601, recordedAt: '2026-12-08T07:00:00.000100Z' },
      { id: 602, recordedAt: '2026-12-08T07:00:00.000300Z' },
      { id: 603, recordedAt: '2026-12-08T07:00:00.000200Z' },
      { id: 604, recordedAt: '2026-12-08T07:00:00.000300Z' },
      { id: 605, recordedAt: '2026-12-08T07:00:00.000300Z' },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const seen: Page['items'] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor === null ? '' : `&cursor=${cursor}`;
      const res = await m.send('get', `${EVENTS}?${R4}&limit=1${query}`, { cookie });
      expect(res.status).toBe(200);
      const page = res.body as Page;
      seen.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null && seen.length < 10);
    expect(seen.map((item) => item.id)).toEqual(['605', '604', '602', '603', '601']);
    for (const item of seen) expect(item.recordedAt).toBe('2026-12-08T07:00:00.000Z');
  });

  it('TC-R1-28-29: a new row between 2 pages does not move the next page', async () => {
    const w = world();
    const now = (await w.dbNow()).getTime();
    await w.seedEvents(
      'central',
      Array.from({ length: 7 }, (_, index) => ({
        id: 901 + index,
        recordedAt: new Date(now - 3_600_000 + index * 60_000).toISOString(),
      })),
    );
    const { m, cookie } = await w.signedIn('SA1');
    const from = new Date(now - 7_200_000).toISOString();
    const to = new Date(now + 3_600_000).toISOString();
    const range = `from=${from}&to=${to}`;
    // The ids of the range in the list order, read as the superuser.
    const listOrder = (): Promise<string[]> =>
      w.central(async (c) => {
        const result = await c.query<{ id: string }>(
          'select id::text as id from public.audit_event where recorded_at >= $1::timestamptz and recorded_at < $2::timestamptz order by recorded_at desc, id desc',
          [from, to],
        );
        return result.rows.map((row) => row.id);
      });
    const existing = new Set(await listOrder());
    const page1 = await m.send('get', `${EVENTS}?${range}&limit=3`, { cookie });
    expect(page1.status).toBe(200);
    const first = ids(page1);
    expectUnique(first);
    for (let i = 0; i < 3; i += 1) {
      expect((await m.send('get', `${EVENTS}/901`, { cookie })).status).toBe(200);
    }
    const cursor = (page1.body as Page).nextCursor;
    expect(cursor).not.toBeNull();
    const page2 = await m.send('get', `${EVENTS}?${range}&limit=3&cursor=${cursor ?? ''}`, {
      cookie,
    });
    expect(page2.status).toBe(200);
    const second = ids(page2);
    expectUnique(second);
    for (const id of second) {
      expect(first).not.toContain(id);
      expect(existing.has(id), `${id} was written after page 1`).toBe(true);
    }
    const expected = (await listOrder()).slice(0, 3);
    const again = await m.send('get', `${EVENTS}?${range}&limit=3`, { cookie });
    expect(again.status).toBe(200);
    expect(ids(again)).toEqual(expected);
    for (const id of expected) expect(existing.has(id)).toBe(false);
  });

  it('TC-R1-28-30: a large table is read through the index in less than 1 s', async () => {
    const w = world();
    await w.seedBulk('central', {
      firstId: 10001,
      count: 500000,
      from: '2026-11-08T10:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
      roleEvery: 50,
    });
    await w.central((c) => c.query('analyze public.audit_event'));
    const { m, cookie } = await w.signedIn('SA1');
    const filterQuery = {
      from: '2026-11-07T10:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
      actorRole: 'prb_admin',
      limit: '200',
    };
    const base = `${EVENTS}?from=${filterQuery.from}&to=${filterQuery.to}&actorRole=prb_admin&limit=200`;
    const all: string[] = [];
    const cursors: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor === null ? '' : `&cursor=${cursor}`;
      const started = performance.now();
      const res = await m.send('get', `${base}${query}`, { cookie });
      const took = performance.now() - started;
      expect(res.status).toBe(200);
      expect(took, `page ${String(pages + 1)}`).toBeLessThan(1000);
      const page = res.body as Page;
      for (let i = 1; i < page.items.length; i += 1) {
        const before = page.items[i - 1];
        const item = page.items[i];
        if (before === undefined || item === undefined) continue;
        expect(item.recordedAt <= before.recordedAt).toBe(true);
        if (item.recordedAt === before.recordedAt) {
          expect(BigInt(item.id) < BigInt(before.id)).toBe(true);
        }
      }
      all.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      if (cursor !== null) cursors.push(cursor);
      pages += 1;
    } while (cursor !== null && pages < 100);
    expect(pages).toBe(50);
    expect(all).toHaveLength(10000);
    expectUnique(all);

    const parsed = parseListQuery(filterQuery, new Date(T0));
    if (parsed === null) throw new Error('the filter is not valid');
    const { filter } = parsed;
    const position = decodeAuditCursor(cursors[23] ?? '', filterDigest(filter));
    if (position === null) throw new Error('no position');
    const central = w.pg.appDb(CENTRAL_DB, 1);
    const query = listAuditEventsQuery(
      {
        from: filter.from.toISOString(),
        to: filter.to.toISOString(),
        actorId: null,
        actorRole: 'prb_admin',
        action: null,
        objectType: null,
        objectId: null,
      },
      position,
      201,
    );
    const plan = await sql<{ 'QUERY PLAN': string }>`explain ${query}`.execute(central);
    const lines = plan.rows.map((row) => row['QUERY PLAN']);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toContain('Seq Scan on audit_event');
  }, 300_000);
});
