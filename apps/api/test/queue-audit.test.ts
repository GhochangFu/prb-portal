// The audit of the reads of the duplicate queue (R1-26, design §14 point 1): each list read and
// each pair read writes 1 audit event with no candidate value; a read with no audit row gives 500
// with no data.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { R1, dd, dg, dl, loggedIn } from './duplicate-world.js';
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

  it('TC-R1-26-33 each pair read of a PRB admin writes 1 audit event', async () => {
    const w = world();
    const f = await fq(w);
    const pa1 = await signIn(w, f, 'PA1');
    const row = (await w.entries()).find((entry) => entry.id === f.q.Q1);
    const before = await w.auditCounts();

    const upper = await dg(f.m, f.q.Q1.toUpperCase(), { cookie: pa1.cookie });
    const again = await dg(f.m, f.q.Q1, { cookie: pa1.cookie });

    expect([upper.status, again.status]).toStrictEqual([200, 200]);
    expect(await w.auditCounts()).toStrictEqual({
      event: before.event + 2,
      change: before.change,
    });
    const events = (await w.auditEvents('duplicate.read')).slice(-2);
    events.forEach((event, index) => {
      expect(event).toMatchObject({
        object_type: 'duplicate_entry',
        object_id: f.q.Q1,
        old_value: null,
        new_value: null,
        actor_role: 'prb_admin',
      });
      expectActor(event, pa1.seeded.account, IPA, [upper, again][index] as request.Response);
    });
    expect((await w.entries()).find((entry) => entry.id === f.q.Q1)).toStrictEqual(row);
  });

  it('TC-R1-26-35 (pair) a pair read with no audit row gives 500 with no data', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const before = await w.auditCounts();

    const res = await withBlockedAudit(w, 'duplicate.read', () => dg(f.m, f.q.Q1, { cookie }));

    expectPlainError(res, 500, 'internal_error');
    expect(res.text).not.toContain('accounts');
    const errors = records(f.m).filter((line) => line.event === 'duplicate_admin_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.requestId).toBe(res.headers['x-request-id']);
    w.expectNoPersonalData(f.m.logs.text);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-26-34 a refused read writes no audit event', async () => {
    const w = world();
    const f = await fq(w);
    const pu4 = await signIn(w, f, 'PU4');
    const pu1 = await signIn(w, f, 'PU1');
    const k = (await dl(f.m, { cookie: pu4.cookie }, '?limit=1')).body as { nextCursor: string };
    const before = await w.auditCounts();
    const reads = {
      list: (await w.auditEvents('duplicate.list_read')).length,
      read: (await w.auditEvents('duplicate.read')).length,
    };

    const answers = [
      await dl(f.m, {}),
      await dg(f.m, f.q.Q1, {}),
      await dl(f.m, { cookie: pu1.cookie }),
      await dg(f.m, f.q.Q1, { cookie: pu1.cookie }),
      await dl(f.m, { cookie: pu4.cookie }, '?drive=zz99'),
      await dl(f.m, { cookie: pu4.cookie }, `?drive=kpsi26&cursor=${k.nextCursor}`),
      await dg(f.m, randomUUID(), { cookie: pu4.cookie }),
      await dg(f.m, 'abc', { cookie: pu4.cookie }),
    ];

    expect(answers.map((res) => res.status)).toStrictEqual([
      401, 401, 403, 403, 400, 400, 404, 400,
    ]);
    expect(await w.auditCounts()).toStrictEqual(before);
    expect((await w.auditEvents('duplicate.list_read')).length).toBe(reads.list);
    expect((await w.auditEvents('duplicate.read')).length).toBe(reads.read);
  });

  it('TC-R1-26-37 no error answer of the duplicate routes has a technical detail', async () => {
    const w = world();
    const f = await fq(w);
    const pu4 = await signIn(w, f, 'PU4');
    const pu1 = await signIn(w, f, 'PU1');

    const answers: [request.Response, number, string][] = [
      [await dl(f.m, {}), 401, 'unauthorized'],
      [await dl(f.m, { cookie: pu1.cookie }), 403, 'forbidden'],
      [await dl(f.m, { cookie: pu4.cookie }, '?drive=zz99'), 400, 'bad_request'],
      [await dg(f.m, randomUUID(), { cookie: pu4.cookie }), 404, 'duplicate_not_found'],
      [
        await dd(f.m, f.q.Q7, { decision: 'duplicate', reason: R1 }, { cookie: pu4.cookie }),
        409,
        'duplicate_already_decided',
      ],
      [
        await dd(f.m, f.q.Q1, { decision: 'duplicate' }, { cookie: pu4.cookie }),
        422,
        'reason_required',
      ],
      [
        await withBlockedAudit(w, 'duplicate.read', () => dg(f.m, f.q.Q1, { cookie: pu4.cookie })),
        500,
        'internal_error',
      ],
    ];

    const words = [
      'duplicate_entry',
      'candidate_link',
      'candidate_summary',
      '/apps/',
      '/packages/',
      ...f.a.map((one) => one.account.name),
    ];
    for (const [res, status, error] of answers) {
      expectPlainError(res, status, error);
      const headers = JSON.stringify(res.headers);
      for (const word of words) {
        expect(headers, word).not.toContain(word);
        expect(res.text, word).not.toContain(word);
      }
    }
  });
});
