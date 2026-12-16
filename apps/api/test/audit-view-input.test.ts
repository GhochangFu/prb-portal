// The input rules of the audit list (R1-28, design §16): a bad filter gives 400 bad_request with no
// technical detail, the browser names no table, column, sort, host or database, and each filter
// value is a parameter.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AuditReadDatabases } from '../src/audit-view/audit-databases.js';
import { encodeCursor } from '../src/duplicate/cursor.js';
import { EVENTS, R4, ids, useAuditViewWorld, type AuditViewWorld } from './audit-view-world.js';
import { expectNotInText } from './helpers.js';
import { expectError, records, type ApiApp } from './staff-world.js';

const world = useAuditViewWorld();
const TO = 'to=2026-12-08T10:00:00.000Z';

async function signedIn(w: AuditViewWorld): Promise<{ m: ApiApp; cookie: string }> {
  const { m, cookie } = await w.signedIn('SA1');
  return { m, cookie };
}

// No log line has the code or the text of a PostgreSQL error.
function expectNoSqlError(m: ApiApp): void {
  for (const line of records(m)) {
    const code = line.errorCode;
    expect(typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code), JSON.stringify(line)).toBe(
      false,
    );
  }
  expectNotInText(m.logs.text, '42601');
  expect(m.logs.text).not.toContain('syntax error');
}

describe('the input rules of the audit list', () => {
  it('TC-R1-28-15: a bad time gives 400 with no technical detail', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await signedIn(w);
    const before = await w.auditCounts();
    const values = [
      '2026-12-08',
      '2026-12-08T06:00:00',
      '2026-02-30T06:00:00Z',
      '2026-12-08T25:00:00Z',
      '2026-12-08T06:00:00.0000Z',
      'yesterday',
      '1733637600000',
      '',
    ].map((value) => encodeURIComponent(value));
    // A raw + (the query parser reads it as a space).
    values.push('2026-12-08T06:00:00+05:30');
    for (const from of values) {
      const res = await m.send('get', `${EVENTS}?from=${from}&${TO}`, { cookie });
      expect(res.status, from).toBe(400);
      expect(Object.keys(res.body as object).sort(), from).toEqual(['error', 'requestId']);
      expectError(res, 400, 'bad_request');
      for (const word of [
        'from',
        'class-validator',
        'constraints',
        'isISO8601',
        'SQL',
        'audit_event',
        '    at ',
      ]) {
        expect(res.text, `${from} ${word}`).not.toContain(word);
      }
    }
    expect(await w.auditCounts()).toEqual(before);
    expectNoSqlError(m);
  });

  it('TC-R1-28-16: the range rules', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    for (const query of [
      'from=2026-12-08T06:00:00.000Z&to=2026-12-08T06:00:00.000Z',
      'from=2026-12-08T07:00:00.000Z&to=2026-12-08T06:00:00.000Z',
      'from=2026-12-08T06:00:00.000Z',
      'to=2026-12-08T06:00:00.000Z',
    ]) {
      expectError(await m.send('get', `${EVENTS}?${query}`, { cookie }), 400, 'bad_request');
    }
    const res = await m.send(
      'get',
      `${EVENTS}?from=2026-12-08T06:00:00.000Z&to=2026-12-08T06:00:00.001Z`,
      { cookie },
    );
    expect(res.status).toBe(200);
  });

  it('TC-R1-28-17: an unknown role gives 400', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    for (const query of [
      'actorRole=boss',
      'actorRole=SUPER_ADMIN',
      'actorRole=super_admin%20',
      'actorRole=',
      'actorRole=super_admin,prb_admin',
      'actorRole=prb_admin&actorRole=super_admin',
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
  });

  it('TC-R1-28-18: the page size is 1 to 200 and 50 by default', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await signedIn(w);
    const one = await m.send('get', `${EVENTS}?${R4}&limit=1`, { cookie });
    expect(one.status).toBe(200);
    expect(ids(one)).toEqual(['105']);
    expect((one.body as { nextCursor: unknown }).nextCursor).not.toBeNull();
    const max = await m.send('get', `${EVENTS}?${R4}&limit=200`, { cookie });
    expect(max.status).toBe(200);
    expect(ids(max)).toHaveLength(5);
    for (const limit of ['0', '201', '-1', '1.5', '01', '1e2', 'abc', '']) {
      const res = await m.send('get', `${EVENTS}?${R4}&limit=${limit}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    await w.seedEvents(
      'central',
      Array.from({ length: 60 }, (_, index) => ({
        id: 801 + index,
        recordedAt: new Date(Date.parse('2026-12-08T07:00:00.000Z') + index * 1000).toISOString(),
      })),
    );
    const page = await m.send('get', `${EVENTS}?${R4}`, { cookie });
    expect(page.status).toBe(200);
    expect(ids(page)).toHaveLength(50);
    expect((page.body as { nextCursor: unknown }).nextCursor).not.toBeNull();
  });

  it('TC-R1-28-19: a bad cursor gives 400', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await signedIn(w);
    const base = `${EVENTS}?db=central&${R4}&limit=2`;
    const first = await m.send('get', base, { cookie });
    expect(first.status).toBe(200);
    const k = (first.body as { nextCursor: string }).nextCursor;
    const [payload = '', check = ''] = k.split('.');
    const swap = (ch: string): string => (ch === 'A' ? 'B' : 'A');
    const changedPayload = `${swap(payload.charAt(0))}${payload.slice(1)}.${check}`;
    const changedCheck = `${payload}.${check.slice(0, -1)}${check.endsWith('0') ? '1' : '0'}`;
    const duplicate = encodeCursor({
      filter: { status: 'open', drive: null, olderThanDays: null },
      cutoffText: null,
      detectedAtText: '2026-12-08T07:00:00.000000Z',
      id: randomUUID(),
    });
    const long = `${'A'.repeat(401)}.0123456789abcdef`;
    for (const cursor of [
      changedPayload,
      changedCheck,
      'abc.0123456789abcdef',
      duplicate,
      long,
      '',
    ]) {
      const res = await m.send('get', `${base}&cursor=${cursor}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    for (const query of [
      `db=kpsi26&${R4}&limit=2`,
      `db=central&${R4}&limit=2&actorRole=prb_admin`,
      'db=central&from=2026-12-08T05:00:00.000Z&to=2026-12-08T10:00:00.000Z&limit=2',
    ]) {
      const res = await m.send('get', `${EVENTS}?${query}&cursor=${k}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    const next = await m.send('get', `${base}&cursor=${k}`, { cookie });
    expect(next.status).toBe(200);
    expect(ids(next)).toEqual(['103', '102']);
  });

  it('TC-R1-28-20: the maximum lengths, an empty value and a control character', async () => {
    const w = world();
    const { m, cookie } = await signedIn(w);
    const bengali = (n: number): string => encodeURIComponent('আ'.repeat(n));
    for (const query of [
      `action=${'a'.repeat(100)}`,
      `actorId=${'x'.repeat(100)}`,
      `objectType=${'a'.repeat(64)}`,
      `objectType=staff&objectId=${bengali(200)}`,
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expect(res.status, query).toBe(200);
      expect(ids(res), query).toEqual([]);
    }
    for (const query of [
      `action=${'a'.repeat(101)}`,
      `actorId=${'x'.repeat(101)}`,
      `objectType=${'a'.repeat(65)}`,
      'objectType=Staff',
      `objectType=staff&objectId=${bengali(201)}`,
      'objectType=staff&objectId=a%00b',
      'objectType=staff&objectId=a%0Ab',
      'action=',
      'actorId=',
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
  });

  it('TC-R1-28-21: the browser cannot name a sort, a table, a column, a host or a database', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await signedIn(w);
    expect((await m.send('get', `${EVENTS}?db=kpsi26&${R4}`, { cookie })).status).toBe(200);
    for (const query of [
      'sort=actor_id',
      'orderBy=id',
      'table=audit_change',
      'column=old_value',
      'host=10.0.0.5',
      'database=postgres',
      'fields=new_value',
      'limit=2&offset=2',
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    expectError(
      await m.send('get', `${EVENTS}/101?db=central&include=hash`, { cookie }),
      400,
      'bad_request',
    );
    const remote = await w.central(async (c) => {
      const result = await c.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where client_addr = '10.0.0.5'::inet",
      );
      return result.rows[0]?.n;
    });
    expect(remote).toBe(0);
    const allowed = ['kpsi26', 'wbpc26'].map(
      (code) => `prb_drive_${code}|${w.pg.host}|${String(w.pg.port)}`,
    );
    const keys = m.app.get(AuditReadDatabases).poolKeys();
    expect(keys.length).toBeGreaterThanOrEqual(1);
    for (const key of keys) expect(allowed).toContain(key);
  });

  it('TC-R1-28-22: a filter value is a parameter, not SQL text', async () => {
    const w = world();
    await w.seedAE();
    await w.seedEvents('central', [
      {
        id: 401,
        recordedAt: '2026-12-08T07:30:00.000Z',
        objectType: 'drive',
        objectId: 'kpsi26_x',
      },
    ]);
    const { m, cookie } = await signedIn(w);
    for (const query of [
      `actorId=${encodeURIComponent("' or 1=1--")}`,
      `action=${encodeURIComponent("x'); drop table audit_event;--")}`,
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expectError(res, 400, 'bad_request');
    }
    for (const query of [
      `objectType=drive&objectId=%25${encodeURIComponent("' OR '1'='1")}`,
      'objectType=drive&objectId=kpsi%25',
      'objectType=drive&objectId=kpsi26_',
    ]) {
      const res = await m.send('get', `${EVENTS}?${R4}&${query}`, { cookie });
      expect(res.status, query).toBe(200);
      expect(ids(res), query).toEqual([]);
    }
    const count = await w.central(async (c) => {
      const result = await c.query<{ n: number }>(
        'select count(*)::int as n from public.audit_event where id < 1000000',
      );
      return result.rows[0]?.n;
    });
    expect(count).toBe(6);
    expectNoSqlError(m);
  });
});
