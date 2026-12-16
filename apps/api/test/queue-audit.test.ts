// The audit of the reads of the duplicate queue (R1-26, design §14 point 1): each list read and
// each pair read writes 1 audit event with no candidate value; a read with no audit row gives 500
// with no data.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { dl, loggedIn } from './duplicate-world.js';
import { expectPlainError, fq, pg, signIn, useQueueWorld } from './queue-world.js';
import { IPA, expectActor, records, withBlockedAudit } from './staff-world.js';

const world = useQueueWorld();

describe('the audit of the reads of the duplicate queue', () => {
  it('TC-R1-26-31 a list read writes 1 audit event with the filter and the counts, and no candidate value', async () => {
    const w = world();
    const f = await fq(w);
    const sa1 = await signIn(w, f, 'SA1');
    const before = await w.auditCounts();

    const res = await dl(f.m, { cookie: sa1.cookie }, '?drive=kpsi26&olderThanDays=7');

    expect(res.status).toBe(200);
    expect((res.body as { items: { id: string }[] }).items.map((item) => item.id)).toStrictEqual([
      f.q.Q1,
      f.q.Q3,
      f.q.Q4,
    ]);
    expect((res.body as { total: number }).total).toBe(3);
    expect(await w.auditCounts()).toStrictEqual({
      event: before.event + 1,
      change: before.change,
    });
    const events = await w.auditEvents('duplicate.list_read');
    const event = events.at(-1) as Row;
    expectActor(event, sa1.seeded.account, IPA, res);
    expect(event).toMatchObject({
      action: 'duplicate.list_read',
      object_type: 'duplicate_entry',
      object_id: null,
      request_id: res.headers['x-request-id'],
      old_value: null,
      reason: null,
    });
    expect(event.new_value).toStrictEqual({
      filter: { status: 'open', drive: 'kpsi26', olderThanDays: 7 },
      limit: 50,
      page: 'first',
      returned: 3,
      total: 3,
    });
    const text = JSON.stringify(event);
    w.expectNoPersonalData(text);
    for (const one of f.a) {
      expect(text).not.toContain(one.account.id);
      expect(text).not.toContain(one.account.registrationNo);
    }
  });

  it(
    'TC-R1-26-32 each list read has its own event, and no event holds the cursor',
    { timeout: 120_000 },
    async () => {
      const w = world();
      await pg(w);
      const { m, cookie } = await loggedIn(w, 'PU4');

      const first = await dl(m, { cookie });
      const cursor = (first.body as { nextCursor: string }).nextCursor;
      const next = await dl(m, { cookie }, `?cursor=${cursor}`);
      const again = await dl(m, { cookie });

      expect([first.status, next.status, again.status]).toStrictEqual([200, 200, 200]);
      const events = await w.auditEvents('duplicate.list_read');
      const firstValue = {
        filter: { status: 'open' },
        limit: 50,
        page: 'first',
        returned: 50,
        total: 120,
      };
      expect(events.map((row) => row.new_value)).toStrictEqual([
        firstValue,
        { ...firstValue, page: 'next' },
        firstValue,
      ]);
      for (const row of events) expect(JSON.stringify(row)).not.toContain(cursor);
      expect(new Set(events.map((row) => row.request_id)).size).toBe(3);
    },
  );

  it('TC-R1-26-35 (list) a list read with no audit row gives 500 with no data', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const before = await w.auditCounts();

    const res = await withBlockedAudit(w, 'duplicate.list_read', () =>
      dl(f.m, { cookie }, '?drive=kpsi26'),
    );

    expectPlainError(res, 500, 'internal_error');
    expect(res.text).not.toContain('items');
    expect(res.text).not.toContain('total');
    const errors = records(f.m).filter((line) => line.event === 'duplicate_admin_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.requestId).toBe(res.headers['x-request-id']);
    w.expectNoPersonalData(f.m.logs.text);
    expect(await w.auditCounts()).toStrictEqual(before);
  });
});
