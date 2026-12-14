// R1-28: the filter parser of the audit view (planner decisions D4, D7): a pure function of the
// raw query. A bad query gives null (the route answers 400 bad_request).
import { describe, expect, it } from 'vitest';
import { encodeAuditCursor, filterDigest } from '../src/audit-view/cursor.js';
import {
  AUDIT_EXPORT_MAX_ROWS,
  AUDIT_PAGE_DEFAULT,
  AUDIT_PAGE_MAX,
  AUDIT_RANGE_DEFAULT_MS,
  AUDIT_RANGE_MAX_MS,
  exportFileName,
  filterRecord,
  parseDetailQuery,
  parseEventId,
  parseExportQuery,
  parseListQuery,
  type AuditViewFilter,
} from '../src/audit-view/filter.js';

const T0 = new Date('2026-12-08T10:00:00.000Z');
const FROM = '2026-12-08T06:00:00.000Z';
const TO = '2026-12-08T10:00:00.000Z';
const R4 = { from: FROM, to: TO };

function list(query: Record<string, unknown>): ReturnType<typeof parseListQuery> {
  return parseListQuery(query, T0);
}

function filterOf(query: Record<string, unknown>): AuditViewFilter {
  const parsed = list(query);
  if (parsed === null) throw new Error(`refused: ${JSON.stringify(query)}`);
  return parsed.filter;
}

describe('the filter parser of the audit view', () => {
  it('R1-28 support: the constants', () => {
    expect([
      AUDIT_PAGE_DEFAULT,
      AUDIT_PAGE_MAX,
      AUDIT_RANGE_DEFAULT_MS,
      AUDIT_RANGE_MAX_MS,
      AUDIT_EXPORT_MAX_ROWS,
    ]).toEqual([50, 200, 86_400_000, 2_678_400_000, 100_000]);
  });

  it('R1-28 support: the time rules', () => {
    // TC-R1-28-15
    for (const from of [
      '2026-12-08',
      '2026-12-08T06:00:00',
      '2026-02-30T06:00:00Z',
      '2026-12-08T25:00:00Z',
      '2026-12-08T06:00:00.0000Z',
      'yesterday',
      '1733637600000',
      '',
      '2026-12-08T06:00:00 05:30',
      '2026-12-08T06:60:00Z',
      '2026-12-08T06:00:60Z',
      '2026-13-08T06:00:00Z',
      '2026-00-08T06:00:00Z',
      '2026-12-00T06:00:00Z',
      '2026-12-08T06:00:00+15:00',
      '2026-12-08T06:00:00+05:60',
      '2026-12-08t06:00:00Z',
      '2026-12-08T06:00:00z',
      ' 2026-12-08T06:00:00Z',
    ]) {
      expect(list({ to: TO, from }), from).toBeNull();
    }
    // R1-28 gate: a time before 0001-01-01T00:00Z (after the offset) gives null (PostgreSQL has
    // no year 0).
    for (const [from, to] of [
      ['0000-01-01T00:00Z', '0000-01-02T00:00Z'],
      ['0000-12-31T23:59:59.999Z', '0001-01-01T01:00Z'],
      ['0001-01-01T00:00+05:30', '0001-01-01T12:00+05:30'],
      ['0001-01-01T00:00:00.000+00:01', '0001-01-02T00:00Z'],
    ] as const) {
      expect(list({ from, to }), from).toBeNull();
    }
    // R1-28 gate run 3: a time after 9999-12-31T23:59:59.999Z (after the offset) gives null.
    for (const [from, to] of [
      ['9999-12-31T00:00Z', '9999-12-31T23:59:59.999-14:00'],
      ['9999-12-31T20:00-05:00', '9999-12-31T23:00-05:00'],
    ] as const) {
      expect(list({ from, to }), to).toBeNull();
    }
    expect(
      filterOf({ from: '9999-12-31T00:00Z', to: '9999-12-31T23:59:59.999Z' }).to.toISOString(),
    ).toBe('9999-12-31T23:59:59.999Z');
    expect(
      filterOf({ from: '0001-01-01T00:00Z', to: '0001-01-02T00:00Z' }).from.toISOString(),
    ).toBe('0001-01-01T00:00:00.000Z');
    expect(
      filterOf({ from: '0001-01-01T00:00-05:30', to: '0001-01-02T00:00Z' }).from.toISOString(),
    ).toBe('0001-01-01T05:30:00.000Z');
    // A leap day.
    expect(list({ from: '2028-02-29T00:00Z', to: '2028-02-29T01:00Z' })).not.toBeNull();
    expect(list({ from: '2027-02-29T00:00Z', to: '2027-02-29T01:00Z' })).toBeNull();
    // An offset.
    const ist = filterOf({ from: '2026-12-08T00:00+05:30', to: '2026-12-09T00:00+05:30' });
    expect(ist.from.toISOString()).toBe('2026-12-07T18:30:00.000Z');
    expect(ist.to.toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(
      filterOf({
        from: '2026-12-08T06:00:00.5-14:00',
        to: '2026-12-09T06:00:00-14:00',
      }).from.toISOString(),
    ).toBe('2026-12-08T20:00:00.500Z');
    // TC-R1-28-16 and the limit of 31 days.
    expect(list({ from: FROM, to: FROM })).toBeNull();
    expect(list({ from: TO, to: FROM })).toBeNull();
    expect(list({ from: FROM })).toBeNull();
    expect(list({ to: TO })).toBeNull();
    expect(list({ from: FROM, to: '2026-12-08T06:00:00.001Z' })).not.toBeNull();
    expect(list({ from: '2026-11-07T10:00:00.000Z', to: TO })).not.toBeNull();
    expect(list({ from: '2026-11-07T09:59:59.999Z', to: TO })).toBeNull();
    // The default range at T0.
    const parsed = list({});
    expect(parsed?.filter.to.toISOString()).toBe('2026-12-08T10:00:00.000Z');
    expect(parsed?.filter.from.toISOString()).toBe('2026-12-07T10:00:00.000Z');
    expect(parsed?.filter.db).toBe('central');
    expect(parsed?.filter.source).toBe('event');
    expect(parsed?.limit).toBe(50);
    expect(parsed?.position).toBeNull();
  });

  it('R1-28 support: the text rules and their limits', () => {
    // TC-R1-28-17
    for (const actorRole of ['boss', 'SUPER_ADMIN', 'super_admin ', '', 'super_admin,prb_admin']) {
      expect(list({ ...R4, actorRole }), actorRole).toBeNull();
    }
    expect(list({ ...R4, actorRole: ['prb_admin', 'super_admin'] })).toBeNull();
    for (const actorRole of [
      'candidate',
      'prb_user',
      'prb_admin',
      'super_admin',
      'vle_operator',
      'anonymous',
      'system',
    ]) {
      expect(filterOf({ ...R4, actorRole }).actorRole).toBe(actorRole);
    }
    // TC-R1-28-20
    const ok: Record<string, string>[] = [
      { action: 'a'.repeat(100) },
      { actorId: 'x'.repeat(100) },
      { objectType: 'a'.repeat(64) },
      { objectType: 'staff', objectId: 'আ'.repeat(200) },
      { actorId: 'audit-chain-check' },
      { actorId: 'A.b_c:d-9' },
      { action: 'staff.role_change' },
      { objectType: 'staff', objectId: '%_ x' },
    ];
    for (const extra of ok) expect(list({ ...R4, ...extra }), JSON.stringify(extra)).not.toBeNull();
    const bad: Record<string, string>[] = [
      { action: 'a'.repeat(101) },
      { actorId: 'x'.repeat(101) },
      { objectType: 'a'.repeat(65) },
      { objectType: 'Staff' },
      { objectType: 'staff', objectId: 'আ'.repeat(201) },
      { objectType: 'staff', objectId: 'a\u0000b' },
      { objectType: 'staff', objectId: 'a\nb' },
      { objectType: 'staff', objectId: 'a\u007fb' },
      { objectType: 'staff', objectId: '' },
      { action: '' },
      { actorId: '' },
      { action: 'Staff.x' },
      { action: 'staff-x' },
      { actorId: 'a b' },
      { objectId: 'x' },
    ];
    for (const extra of bad) expect(list({ ...R4, ...extra }), JSON.stringify(extra)).toBeNull();
    // NFC: an NFD text gives the NFC text.
    for (const text of ['আবেদন-১', 'বোর্ড-১']) {
      const parsed = filterOf({
        ...R4,
        objectType: 'application',
        objectId: text.normalize('NFD'),
      });
      expect(parsed.objectId).toBe(text.normalize('NFC'));
    }
    // db
    expect(filterOf({ ...R4, db: 'kpsi26' }).db).toBe('kpsi26');
    expect(filterOf({ ...R4, db: 'central' }).db).toBe('central');
    for (const db of ['KPSI26', 'kpsi26;drop', '', '1abc', 'a'.repeat(54)]) {
      expect(list({ ...R4, db }), db).toBeNull();
    }
    expect(list({ ...R4, db: 'a'.repeat(53) })).not.toBeNull();
  });

  it('R1-28 support: an unknown key and a repeated key give null', () => {
    for (const key of [
      'sort',
      'orderBy',
      'table',
      'column',
      'host',
      'database',
      'fields',
      'offset',
      'include',
      'constructor',
      '__proto__',
    ]) {
      expect(list({ ...R4, [key]: 'x' }), key).toBeNull();
    }
    expect(list(JSON.parse('{"__proto__": "x"}') as Record<string, unknown>)).toBeNull();
    expect(list({ ...R4, actorRole: ['prb_admin'] })).toBeNull();
    expect(list({ ...R4, action: { a: 'b' } })).toBeNull();
    expect(list({ from: [FROM, FROM], to: TO })).toBeNull();
    expect(list({ ...R4, limit: 5 })).toBeNull();
    expect(parseListQuery(null, T0)).toBeNull();
    expect(parseListQuery('from=x', T0)).toBeNull();
    expect(parseListQuery([], T0)).toBeNull();
  });

  it('R1-28 support: the limit rule', () => {
    expect(list({ ...R4, limit: '1' })?.limit).toBe(1);
    expect(list({ ...R4, limit: '200' })?.limit).toBe(200);
    expect(list({ ...R4, limit: '50' })?.limit).toBe(50);
    for (const limit of ['0', '201', '-1', '1.5', '01', '1e2', 'abc', '', ' 1', '1000']) {
      expect(list({ ...R4, limit }), limit).toBeNull();
    }
  });

  it('R1-28 support: the cursor rule', () => {
    const filter = filterOf({ ...R4, actorRole: 'super_admin' });
    const cursor = encodeAuditCursor(
      { recordedAt: '2026-12-08T08:00:00.000000Z', id: '102' },
      filterDigest(filter),
    );
    const position = { recordedAt: '2026-12-08T08:00:00.000000Z', id: '102' };
    expect(list({ ...R4, actorRole: 'super_admin', cursor })?.position).toEqual(position);
    // A cursor of another filter.
    expect(list({ ...R4, cursor })).toBeNull();
    expect(list({ ...R4, actorRole: 'super_admin', db: 'kpsi26', cursor })).toBeNull();
    expect(list({ ...R4, actorRole: 'super_admin', cursor: '' })).toBeNull();
    expect(list({ ...R4, actorRole: 'super_admin', cursor: 'abc.0123456789abcdef' })).toBeNull();
    // The limit is not in the digest: another page size keeps the cursor.
    expect(list({ ...R4, actorRole: 'super_admin', cursor, limit: '2' })?.position).toEqual(
      position,
    );
  });

  it('R1-28 support: the keys of the other source give null', () => {
    const change = filterOf({
      ...R4,
      source: 'change',
      tableName: 'staff_account',
      operation: 'UPDATE',
      rowId: 'আবেদন-১'.normalize('NFD'),
      actorRole: 'system',
      actorId: 'test-actor',
    });
    expect(change).toMatchObject({
      source: 'change',
      tableName: 'staff_account',
      operation: 'UPDATE',
      rowId: 'আবেদন-১'.normalize('NFC'),
      action: null,
      objectType: null,
      objectId: null,
    });
    expect(filterOf({ ...R4, source: 'event' }).source).toBe('event');
    for (const operation of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      expect(filterOf({ ...R4, source: 'change', operation }).operation).toBe(operation);
    }
    const bad: Record<string, string>[] = [
      { source: 'change', action: 'staff.login' },
      { source: 'change', objectType: 'staff' },
      { source: 'change', objectType: 'staff', objectId: 'x' },
      { source: 'event', tableName: 'staff_account' },
      { tableName: 'staff_account' },
      { operation: 'UPDATE' },
      { source: 'event', rowId: 'x' },
      { source: 'change', rowId: 'x' },
      { source: 'change', operation: 'MERGE' },
      { source: 'change', operation: 'update' },
      { source: 'change', tableName: 'Staff;--' },
      { source: 'change', tableName: '1abc' },
      { source: 'change', tableName: 'a'.repeat(64) },
      { source: 'change', tableName: 'staff_account', rowId: '' },
      { source: 'change', tableName: 'staff_account', rowId: 'x'.repeat(201) },
      { source: 'change', tableName: 'staff_account', rowId: 'a\tb' },
      { source: 'changes' },
      { source: '' },
      { source: 'EVENT' },
    ];
    for (const extra of bad) expect(list({ ...R4, ...extra }), JSON.stringify(extra)).toBeNull();
    expect(
      list({ ...R4, source: 'change', tableName: 'a'.repeat(63), rowId: 'x'.repeat(200) }),
    ).not.toBeNull();
  });

  it('R1-28 support: the export query takes no limit and no cursor', () => {
    const filter = parseExportQuery({ ...R4, db: 'kpsi26', actorRole: 'super_admin' }, T0);
    expect(filter).toMatchObject({ db: 'kpsi26', actorRole: 'super_admin', source: 'event' });
    expect(parseExportQuery({ ...R4, limit: '10' }, T0)).toBeNull();
    expect(parseExportQuery({ ...R4, cursor: 'abc.0123456789abcdef' }, T0)).toBeNull();
    expect(parseExportQuery({ ...R4, sort: 'x' }, T0)).toBeNull();
    expect(parseExportQuery({ from: FROM }, T0)).toBeNull();
    expect(parseExportQuery({}, T0)?.from.toISOString()).toBe('2026-12-07T10:00:00.000Z');
    expect(
      parseExportQuery({ ...R4, source: 'change', tableName: 'staff_account' }, T0),
    ).toMatchObject({
      source: 'change',
      tableName: 'staff_account',
    });
  });

  it('R1-28 support: the detail query', () => {
    expect(parseDetailQuery({})).toStrictEqual({ source: 'event', db: 'central' });
    expect(parseDetailQuery({ db: 'kpsi26', source: 'change' })).toStrictEqual({
      source: 'change',
      db: 'kpsi26',
    });
    for (const query of [
      { include: 'hash' },
      { db: 'BAD' },
      { db: '' },
      { db: ['central', 'central'] },
      { limit: '1' },
      { source: 'x' },
      { from: FROM },
    ]) {
      expect(parseDetailQuery(query), JSON.stringify(query)).toBeNull();
    }
    expect(parseDetailQuery(null)).toBeNull();
  });

  it('R1-28 support: parseEventId', () => {
    expect(parseEventId('9223372036854775807')).toBe('9223372036854775807');
    expect(parseEventId('999999')).toBe('999999');
    expect(parseEventId('1')).toBe('1');
    for (const value of [
      '9223372036854775808',
      '0',
      '-1',
      '01',
      '1.0',
      '1e3',
      'abc',
      '102 ',
      // 20 digits (built: the RFC 6238 test secret is only in its unit test, TC-R1-07-05).
      '1234567890'.repeat(2),
      '',
      '99999999999999999999',
    ]) {
      expect(parseEventId(value), value).toBeNull();
    }
  });

  it('R1-28 support: filterRecord and exportFileName', () => {
    const a = filterOf({ db: 'central', ...R4, actorRole: 'prb_admin' });
    expect(JSON.stringify(filterRecord(a))).toBe(
      '{"db":"central","from":"2026-12-08T06:00:00.000Z","to":"2026-12-08T10:00:00.000Z","actorRole":"prb_admin"}',
    );
    const b = filterOf({
      objectId: 'A-0001',
      limit: '10',
      objectType: 'application',
      db: 'kpsi26',
      ...R4,
    });
    expect(JSON.stringify(filterRecord(b))).toBe(
      '{"db":"kpsi26","from":"2026-12-08T06:00:00.000Z","to":"2026-12-08T10:00:00.000Z","objectType":"application","objectId":"A-0001"}',
    );
    const all = filterOf({
      ...R4,
      objectId: 'x',
      objectType: 'staff',
      action: 'staff.read',
      actorRole: 'super_admin',
      actorId: 'sa1',
    });
    expect(Object.keys(filterRecord(all))).toEqual([
      'db',
      'from',
      'to',
      'actorId',
      'actorRole',
      'action',
      'objectType',
      'objectId',
    ]);
    const change = filterOf({ ...R4, tableName: 'staff_account', source: 'change' });
    expect(JSON.stringify(filterRecord(change))).toBe(
      '{"db":"central","from":"2026-12-08T06:00:00.000Z","to":"2026-12-08T10:00:00.000Z","source":"change","tableName":"staff_account"}',
    );
    const ist = filterOf({ from: '2026-12-08T11:30+05:30', to: '2026-12-08T15:30:00.999+05:30' });
    expect(filterRecord(ist)).toStrictEqual({
      db: 'central',
      from: '2026-12-08T06:00:00.000Z',
      to: '2026-12-08T10:00:00.999Z',
    });
    expect(exportFileName(a)).toBe('audit-central-20261208T060000Z-20261208T100000Z.csv');
    expect(exportFileName(b)).toBe('audit-kpsi26-20261208T060000Z-20261208T100000Z.csv');
    expect(exportFileName(change)).toBe(
      'audit-changes-central-20261208T060000Z-20261208T100000Z.csv',
    );
    expect(exportFileName(ist)).toBe('audit-central-20261208T060000Z-20261208T100000Z.csv');
  });
});
