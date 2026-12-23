// The list of the audit events (R1-28, design §14): the filters, the default range, the drive
// databases, and the read event of each list read.
import { checkAuditChain } from '@prb/audit';
import { describe, expect, it } from 'vitest';
import {
  CENTRAL_DB,
  EVENTS,
  R4,
  SEQUENCE_FLOOR,
  C2,
  ids,
  useAuditViewWorld,
  type AuditViewWorld,
} from './audit-view-world.js';
import { IPA, STAFF, expectActor, expectError, type Row } from './staff-world.js';

const world = useAuditViewWorld();

async function readActions(w: AuditViewWorld): Promise<Row[]> {
  return (await w.auditEvents()).filter(
    (event) => Number(event.id) >= SEQUENCE_FLOOR && String(event.action).startsWith('audit.'),
  );
}

// The ids of the seed rows (below SEQUENCE_FLOOR) of a list answer.
function seedIds(res: { body: unknown }): string[] {
  return ids(res).filter((id) => Number(id) < SEQUENCE_FLOOR);
}

describe('the list of the audit events', () => {
  it('TC-R1-28-09: the list gives the fields of each event', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', `${EVENTS}?db=central&${R4}`, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as {
      range: unknown;
      databases: unknown;
      items: Record<string, unknown>[];
      nextCursor: unknown;
    };
    expect(body.range).toStrictEqual({
      from: '2026-12-08T06:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
    });
    expect(body.databases).toStrictEqual(['central', 'kpsi26', 'wbpc26']);
    expect(ids(res)).toEqual(['105', '104', '103', '102', '101']);
    expect(body.items.find((item) => item.id === '102')).toStrictEqual({
      id: '102',
      database: 'central',
      recordedAt: '2026-12-08T08:00:00.000Z',
      actorId: await w.id('SA1'),
      actorRole: 'super_admin',
      action: 'staff.role_change',
      objectType: 'staff',
      objectId: await w.id('PU1'),
      ip: '203.0.113.8',
      device: 'prb-test/1.0',
      reason: 'Order 12/2026',
      orderNo: 'PRB/12/2026',
      requestId: null,
      linked: true,
    });
    for (const item of body.items) {
      expect(item).not.toHaveProperty('oldValue');
      expect(item).not.toHaveProperty('newValue');
    }
    expect(body.nextCursor).toBeNull();
  });

  it('TC-R1-28-10: the default range is the last 24 h', async () => {
    const w = world();
    await w.seedEvents('central', [
      { id: 201, recordedAt: '2026-12-07T10:00:00.000Z' },
      { id: 202, recordedAt: '2026-12-07T09:59:59.999Z' },
      { id: 203, recordedAt: '2026-12-08T09:59:59.999Z' },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', EVENTS, { cookie });
    expect(res.status).toBe(200);
    expect((res.body as { range: unknown }).range).toStrictEqual({
      from: '2026-12-07T10:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
    });
    expect(seedIds(res)).toEqual(['203', '201']);
  });

  it('TC-R1-28-11: the actor filters compare exactly', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const pa1 = await w.id('PA1');
    const cases: [string, string[]][] = [
      ['actorRole=prb_admin', ['101']],
      ['actorRole=system', ['104']],
      ['actorRole=anonymous', ['105']],
      [`actorId=${pa1}`, ['101']],
      [`actorId=${pa1.toUpperCase()}`, []],
      ['actorId=audit-chain-check', ['104']],
    ];
    for (const [query, expected] of cases) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expect(res.status, query).toBe(200);
      expect(ids(res), query).toEqual(expected);
    }
  });

  it('TC-R1-28-12: the action and object filters compare exactly and are joined with AND', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const pu1 = await w.id('PU1');
    const cases: [string, string[]][] = [
      ['action=staff.role_change', ['102']],
      ['action=staff', []],
      [`objectType=staff&objectId=${pu1}`, ['102']],
      ['objectType=drive', ['101']],
      [`objectType=candidate&objectId=${C2}`, ['105']],
      ['actorRole=super_admin&action=dashboard.statistics_read', []],
    ];
    for (const [query, expected] of cases) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expect(res.status, query).toBe(200);
      expect(ids(res), query).toEqual(expected);
      expect((res.body as { nextCursor: unknown }).nextCursor, query).toBeNull();
    }
  });

  it('TC-R1-28-13: from is in the range and to is not, with an IST offset', async () => {
    const w = world();
    await w.seedEvents('central', [
      { id: 301, recordedAt: '2026-12-07T18:30:00.000Z' },
      { id: 302, recordedAt: '2026-12-07T18:29:59.999Z' },
      { id: 303, recordedAt: '2026-12-08T18:29:59.999Z' },
      { id: 304, recordedAt: '2026-12-08T18:30:00.000Z' },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    for (const query of [
      'from=2026-12-08T00:00%2B05:30&to=2026-12-09T00:00%2B05:30',
      'from=2026-12-07T18:30:00.000Z&to=2026-12-08T18:30:00.000Z',
    ]) {
      const res = await m.send('get', `${EVENTS}?${query}`, { cookie });
      expect(res.status, query).toBe(200);
      expect(seedIds(res), query).toEqual(['303', '301']);
      expect((res.body as { range: unknown }).range, query).toStrictEqual({
        from: '2026-12-07T18:30:00.000Z',
        to: '2026-12-08T18:30:00.000Z',
      });
    }
  });

  it('TC-R1-28-14: a range of 31 days is the maximum', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const all = ['105', '104', '103', '102', '101'];
    const a = await m.send(
      'get',
      `${EVENTS}?from=2026-11-07T10:00:00.000Z&to=2026-12-08T10:00:00.000Z`,
      { cookie },
    );
    expect(a.status).toBe(200);
    expect(ids(a)).toEqual(all);
    const b = await m.send(
      'get',
      `${EVENTS}?from=2026-11-07T09:59:59.999Z&to=2026-12-08T10:00:00.000Z`,
      { cookie },
    );
    expectError(b, 400, 'bad_request');
    const c = await m.send(
      'get',
      `${EVENTS}?from=2026-11-07T15:30%2B05:30&to=2026-12-08T15:30%2B05:30`,
      { cookie },
    );
    expect(c.status).toBe(200);
    expect(ids(c)).toEqual(all);
  });

  it('TC-R1-28-23: the list of a drive database', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie } = await w.signedIn('SA1');
    const kpsi = await m.send('get', `${EVENTS}?db=kpsi26&${R4}`, { cookie });
    expect(kpsi.status).toBe(200);
    expect(ids(kpsi)).toEqual(['2', '1']);
    const items = (kpsi.body as { items: Record<string, unknown>[] }).items;
    for (const item of items) expect(item.database).toBe('kpsi26');
    expect(items[0]?.action).toBe('application.file_link_issued');
    const wbpc = await m.send('get', `${EVENTS}?db=wbpc26&${R4}`, { cookie });
    expect(wbpc.status).toBe(200);
    expect(ids(wbpc)).toEqual([]);
    expect((wbpc.body as { nextCursor: unknown }).nextCursor).toBeNull();
  });

  it('TC-R1-28-24: the db value never opens a database that is not a ready drive', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    for (const db of ['wbps26', 'wbx26', 'zz99', 'prb_central', 'postgres', 'template1']) {
      const res = await m.send('get', `${EVENTS}?db=${db}&${R4}`, { cookie });
      expectError(res, 404, 'drive_not_found');
    }
    for (const db of ['KPSI26', 'kpsi26%3B', '..%2Fcentral', `a${'b'.repeat(53)}`, '']) {
      const res = await m.send('get', `${EVENTS}?db=${db}&${R4}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    const sessions = await w.central(async (c) => {
      const result = await c.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where usename = 'prb_admin' and datname = any($1::text[])",
        [['postgres', 'template1', 'prb_drive_wbps26', 'prb_drive_wbx26']],
      );
      return result.rows[0]?.n;
    });
    expect(sessions).toBe(0);
    expect(await readActions(w)).toEqual([]);
  });

  it('TC-R1-28-26: an empty table and the databases list', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    for (const db of ['wbpc26', 'central']) {
      const res = await m.send('get', `${EVENTS}?db=${db}&${R4}`, { cookie });
      expect(res.status, db).toBe(200);
      expect(res.body, db).toMatchObject({
        items: [],
        nextCursor: null,
        databases: ['central', 'kpsi26', 'wbpc26'],
      });
    }
  });

  it('TC-R1-28-40: each list read writes 1 central event with the filter', async () => {
    const w = world();
    await w.seedAE();
    await w.seedAD();
    const { m, cookie, seeded } = await w.signedIn('SA1');
    const driveCounts = (): Promise<unknown> =>
      w.pg.guardOff('prb_drive_kpsi26', async (c) => {
        const result = await c.query<Row>(
          'select (select count(*) from public.audit_event)::int as event, (select count(*) from public.audit_change)::int as change',
        );
        return result.rows[0];
      });
    const before = await w.auditCounts();
    const drive = await driveCounts();
    const a = await m.send('get', `${EVENTS}?db=central&${R4}&actorRole=prb_admin`, { cookie });
    expect(a.status).toBe(200);
    const b = await m.send(
      'get',
      `${EVENTS}?db=kpsi26&${R4}&objectType=application&objectId=A-0001&limit=10`,
      { cookie },
    );
    expect(b.status).toBe(200);
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(2);
    expect(after.change - before.change).toBe(0);
    expect(await driveCounts()).toStrictEqual(drive);
    const events = await w.auditEvents('audit.list_read');
    expect(events).toHaveLength(2);
    const [first, second] = events;
    if (first === undefined || second === undefined) throw new Error('no events');
    expect(first).toMatchObject({ object_type: 'audit_event', object_id: null });
    expectActor(first, seeded.account, IPA, a);
    expect(first.new_value).toStrictEqual({
      filter: {
        db: 'central',
        from: '2026-12-08T06:00:00.000Z',
        to: '2026-12-08T10:00:00.000Z',
        actorRole: 'prb_admin',
      },
      limit: 50,
      page: 'first',
      returned: 1,
    });
    expectActor(second, seeded.account, IPA, b);
    expect(second.new_value).toStrictEqual({
      filter: {
        db: 'kpsi26',
        from: '2026-12-08T06:00:00.000Z',
        to: '2026-12-08T10:00:00.000Z',
        objectType: 'application',
        objectId: 'A-0001',
      },
      limit: 10,
      page: 'first',
      returned: 1,
    });
  });

  it('TC-R1-28-45: the read events show in the list and the chain stays correct', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const seedRows = (): Promise<Row[]> =>
      w.central(
        async (c) =>
          (
            await c.query<Row>(
              'select * from public.audit_event where id between 101 and 105 order by id',
            )
          ).rows,
      );
    const rowsBefore = await seedRows();
    const now = (await w.dbNow()).getTime();
    const range = `from=${new Date(now - 7_200_000).toISOString()}&to=${new Date(now + 3_600_000).toISOString()}`;
    const first = await m.send('get', `${EVENTS}?${range}`, { cookie });
    expect(first.status).toBe(200);
    const second = await m.send('get', `${EVENTS}?${range}`, { cookie });
    expect(second.status).toBe(200);
    const top = (second.body as { items: Record<string, unknown>[] }).items[0];
    expect(top).toMatchObject({ action: 'audit.list_read', actorId: await w.id('SA1') });
    const reads = await w.auditEvents('audit.list_read');
    expect(reads).toHaveLength(2);
    expect(reads[0]?.request_id).not.toBe(reads[1]?.request_id);
    await w.pg.link(CENTRAL_DB);
    const check = await checkAuditChain({
      url: w.pg.appUrl,
      database: CENTRAL_DB,
      table: 'audit_event',
    });
    expect(check.status).toBe('ok');
    expect(await seedRows()).toStrictEqual(rowsBefore);
  });

  it('TC-R1-28-08: a cursor gives no right after a role change', async () => {
    const w = world();
    await w.seedAE();
    const pa1 = await w.signedIn('PA1');
    const sa1 = await w.signedIn('SA1');
    const m = pa1.m;
    const page = await m.send('get', `${EVENTS}?${R4}&limit=2`, { cookie: pa1.cookie });
    expect(page.status).toBe(200);
    const cursor = (page.body as { nextCursor: string | null }).nextCursor;
    expect(cursor).not.toBeNull();
    const change = await m.send('put', `${STAFF}/${pa1.seeded.account.id}/role`, {
      cookie: sa1.cookie,
      body: { role: 'prb_user', reason: 'Order 13/2026' },
    });
    expect(change.status).toBe(200);
    const readsBefore = (await w.auditEvents('audit.list_read')).length;
    const res = await m.send('get', `${EVENTS}?${R4}&limit=2&cursor=${cursor ?? ''}`, {
      cookie: pa1.cookie,
    });
    expectError(res, 403, 'forbidden');
    const reads = await w.auditEvents('audit.list_read');
    expect(reads).toHaveLength(readsBefore);
    expect(reads.filter((row) => row.actor_id === pa1.seeded.account.id)).toHaveLength(1);
  });
});
