// R1-28: the read functions of the audit events (design 14): fixed SQL text, each filter value a
// parameter, keyset order (recorded_at, id) from new to old, and the JSON values as the text of
// PostgreSQL. And the list of the ready databases and the last chain checks.
import { driveDb, startAuditWorld, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  countAuditEvents,
  exportAuditEvents,
  findAuditEvent,
  listAuditEvents,
  listAuditEventsQuery,
  readLastChainChecks,
  readReadyAuditDatabases,
  type AuditEventFilter,
  type AuditReadPosition,
} from '../src/index.js';
import { resetAuditRows, seedAudit, type EventSeed } from './support/read-seed.js';

const CENTRAL = 'prb_central';
const PA1 = '0a1a1a1a-1a1a-41a1-81a1-1a1a1a1a1a1a';
const SA1 = '0b1b1b1b-1b1b-41b1-81b1-1b1b1b1b1b1b';
const PU1 = '0c1c1c1c-1c1c-41c1-81c1-1c1c1c1c1c1c';
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';

// The rows AE of the test-case file.
const AE: EventSeed[] = [
  {
    id: 101,
    recordedAt: '2026-12-08T07:00:00.000Z',
    actorId: PA1,
    actorRole: 'prb_admin',
    action: 'dashboard.statistics_read',
    objectType: 'drive',
    objectId: 'kpsi26',
    requestId: 'req-e1',
  },
  {
    id: 102,
    recordedAt: '2026-12-08T08:00:00.000Z',
    actorId: SA1,
    actorRole: 'super_admin',
    action: 'staff.role_change',
    objectType: 'staff',
    objectId: PU1,
    oldValue: '{"role":"prb_user"}',
    newValue: '{"role":"prb_admin"}',
    reason: 'Order 12/2026',
    orderNo: 'PRB/12/2026',
    ip: '203.0.113.8',
  },
  {
    id: 103,
    recordedAt: '2026-12-08T09:00:00.000Z',
    actorId: C1,
    actorRole: 'candidate',
    action: 'profile.aadhaar_set',
    objectType: 'candidate',
    objectId: C1,
    oldValue: '{"aadhaar":null}',
    newValue: '{"aadhaar":{"redacted":true,"changed":true}}',
    ip: '198.51.100.9',
  },
  {
    id: 104,
    recordedAt: '2026-12-08T09:30:00.000Z',
    actorId: 'audit-chain-check',
    actorRole: 'system',
    action: 'audit.chain_check',
    ip: null,
    device: null,
  },
  {
    id: 105,
    recordedAt: '2026-12-08T09:50:00.000Z',
    actorId: null,
    actorRole: 'anonymous',
    action: 'account.register',
    objectType: 'candidate',
    objectId: C2,
    newValue: '{"name":"শেখ রহমান"}',
    reason: 'ভুল তথ্য সংশোধন',
  },
];

// R4 of the test-case file.
const R4: AuditEventFilter = {
  from: '2026-12-08T06:00:00.000Z',
  to: '2026-12-08T10:00:00.000Z',
  actorId: null,
  actorRole: null,
  action: null,
  objectType: null,
  objectId: null,
};

let world: AuditWorld;
let db: Kysely<unknown>;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  db = world.appDb(CENTRAL);
});

afterAll(async () => {
  await world.stop();
});

async function ids(filter: Partial<AuditEventFilter>, limit = 200): Promise<string[]> {
  const rows = await listAuditEvents(db, { ...R4, ...filter }, null, limit);
  return rows.map((row) => row.id);
}

describe('the read functions of the audit events', () => {
  it('R1-28 support: the filter values are joined with AND and compared exactly', async () => {
    await seedAudit(world, CENTRAL, { events: AE });
    expect(await ids({})).toEqual(['105', '104', '103', '102', '101']);
    // TC-R1-28-11
    expect(await ids({ actorRole: 'prb_admin' })).toEqual(['101']);
    expect(await ids({ actorRole: 'system' })).toEqual(['104']);
    expect(await ids({ actorRole: 'anonymous' })).toEqual(['105']);
    expect(await ids({ actorId: PA1 })).toEqual(['101']);
    expect(await ids({ actorId: PA1.toUpperCase() })).toEqual([]);
    expect(await ids({ actorId: 'audit-chain-check' })).toEqual(['104']);
    // TC-R1-28-12
    expect(await ids({ action: 'staff.role_change' })).toEqual(['102']);
    expect(await ids({ action: 'staff' })).toEqual([]);
    expect(await ids({ objectType: 'staff', objectId: PU1 })).toEqual(['102']);
    expect(await ids({ objectType: 'drive' })).toEqual(['101']);
    expect(await ids({ objectType: 'candidate', objectId: C2 })).toEqual(['105']);
    expect(await ids({ actorRole: 'super_admin', action: 'dashboard.statistics_read' })).toEqual(
      [],
    );
    // % and _ are normal characters.
    expect(await ids({ objectType: 'candidate', objectId: '%' })).toEqual([]);
    expect(await ids({ action: 'staff_role_change' })).toEqual([]);
    // The object ID is compared only with an object type.
    expect(await ids({ objectId: C2 })).toEqual(['105', '104', '103', '102', '101']);

    const rows = await listAuditEvents(db, { ...R4, actorRole: 'super_admin' }, null, 10);
    expect(rows).toStrictEqual([
      {
        id: '102',
        recordedAt: '2026-12-08T08:00:00.000000Z',
        actorId: SA1,
        actorRole: 'super_admin',
        action: 'staff.role_change',
        objectType: 'staff',
        objectId: PU1,
        ip: '203.0.113.8',
        device: 'prb-test/1.0',
        reason: 'Order 12/2026',
        orderNo: 'PRB/12/2026',
        requestId: null,
        linked: true,
      },
    ]);
    const system = await listAuditEvents(db, { ...R4, actorRole: 'system' }, null, 10);
    expect(system[0]).toMatchObject({ ip: null, device: null, objectType: null, objectId: null });
  });

  it('R1-28 support: from is in the range and to is not', async () => {
    await seedAudit(world, CENTRAL, {
      events: [
        { id: 301, recordedAt: '2026-12-07T18:30:00.000Z' },
        { id: 302, recordedAt: '2026-12-07T18:29:59.999Z' },
        { id: 303, recordedAt: '2026-12-08T18:29:59.999Z' },
        { id: 304, recordedAt: '2026-12-08T18:30:00.000Z' },
      ],
    });
    expect(await ids({ from: '2026-12-07T18:30:00.000Z', to: '2026-12-08T18:30:00.000Z' })).toEqual(
      ['303', '301'],
    );
  });

  it('R1-28 support: 2 rows in 1 millisecond keep their order', async () => {
    await seedAudit(world, CENTRAL, {
      events: [
        { id: 601, recordedAt: '2026-12-08T07:00:00.000100Z' },
        { id: 602, recordedAt: '2026-12-08T07:00:00.000300Z' },
        { id: 603, recordedAt: '2026-12-08T07:00:00.000200Z' },
        { id: 604, recordedAt: '2026-12-08T07:00:00.000300Z' },
        { id: 605, recordedAt: '2026-12-08T07:00:00.000300Z' },
      ],
    });
    const seen: string[] = [];
    const times: string[] = [];
    let after: AuditReadPosition = null;
    for (let page = 0; page < 10; page += 1) {
      const rows = await listAuditEvents(db, R4, after, 1);
      const row = rows[0];
      if (row === undefined) break;
      seen.push(row.id);
      times.push(row.recordedAt);
      after = { recordedAt: row.recordedAt, id: row.id };
    }
    expect(seen).toEqual(['605', '604', '602', '603', '601']);
    expect(times).toEqual([
      '2026-12-08T07:00:00.000300Z',
      '2026-12-08T07:00:00.000300Z',
      '2026-12-08T07:00:00.000300Z',
      '2026-12-08T07:00:00.000200Z',
      '2026-12-08T07:00:00.000100Z',
    ]);
    // The export batches use the same order and position.
    const batch = await exportAuditEvents(
      db,
      R4,
      { recordedAt: '2026-12-08T07:00:00.000300Z', id: '604' },
      2,
    );
    expect(batch.map((row) => row.id)).toEqual(['602', '603']);
  });

  it('R1-28 support: the detail gives the JSON text with each digit', async () => {
    const value =
      '{"amount": 9007199254740993, "ratio": 0.1000000000000000055511151231257827, "fee": 17000.00}';
    await seedAudit(world, CENTRAL, {
      events: [
        {
          id: 702,
          recordedAt: '2026-12-08T07:00:00.000Z',
          action: 'staff.role_change',
          oldValue: '{"role":"prb_user"}',
          newValue: value,
        },
      ],
    });
    const stored = await sql<{
      text: string;
    }>`select new_value::text as text from public.audit_event where id = 702`.execute(db);
    const detail = await findAuditEvent(db, '702');
    expect(detail?.newValueText).toBe(stored.rows[0]?.text);
    expect(detail?.newValueText).toContain('9007199254740993');
    expect(detail?.newValueText).toContain('0.1000000000000000055511151231257827');
    expect(detail?.newValueText).toContain('17000.00');
    expect(detail).toMatchObject({
      id: '702',
      recordedAt: '2026-12-08T07:00:00.000000Z',
      action: 'staff.role_change',
      oldValueText: '{"role": "prb_user"}',
      dbUser: 'prb_app',
      txid: '1000',
      linked: true,
    });
    expect(detail?.seq).toMatch(/^[1-9]\d*$/);
    expect(detail?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(detail?.prevHash).toMatch(/^[0-9a-f]{64}$/);
    expect(detail?.linkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await findAuditEvent(db, '703')).toBeUndefined();
    const exported = await exportAuditEvents(db, R4, null, 10);
    expect(exported).toHaveLength(1);
    expect(exported[0]?.newValueText).toBe(stored.rows[0]?.text);
  });

  it('R1-28 support: an unlinked row has linked false and null link fields', async () => {
    await seedAudit(world, CENTRAL, {
      events: [{ id: 701, recordedAt: '2026-12-08T07:00:00.000Z', unlinked: true }],
    });
    const detail = await findAuditEvent(db, '701');
    expect(detail).toMatchObject({
      id: '701',
      seq: null,
      prevHash: null,
      hash: null,
      linkedAt: null,
      linked: false,
      oldValueText: null,
      newValueText: null,
    });
    const rows = await listAuditEvents(db, R4, null, 10);
    expect(rows.map((row) => [row.id, row.linked])).toEqual([['701', false]]);
  });

  it('R1-28 support: the count stops at max', async () => {
    const events: EventSeed[] = [];
    for (let n = 0; n < 12; n += 1) {
      events.push({ id: 801 + n, recordedAt: `2026-12-08T07:${String(n).padStart(2, '0')}:00Z` });
    }
    await seedAudit(world, CENTRAL, { events });
    expect(await countAuditEvents(db, R4, 10)).toBe(10);
    expect(await countAuditEvents(db, R4, 100)).toBe(12);
    expect(await countAuditEvents(db, { ...R4, actorRole: 'candidate' }, 100)).toBe(0);
  });

  it('R1-28 support: the list query uses the index', async () => {
    await resetAuditRows(world, CENTRAL);
    // 50,000 rows over 30 days before 2026-12-08T10:00Z.
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into public.audit_event (id, recorded_at, db_user, txid, actor_role, action) select n, timestamptz '2026-12-08 10:00:00+00' - n * interval '51840 milliseconds', 'prb_app', 1000, 'system', 'test.seed' from pg_catalog.generate_series(1, 50000) as n",
      );
      await admin.query('analyze public.audit_event');
    });
    const filter: AuditEventFilter = { ...R4, actorRole: 'system' };
    const plan = await sql<{
      'QUERY PLAN': string;
    }>`explain ${listAuditEventsQuery(filter, null, 201)}`.execute(db);
    const lines = plan.rows.map((row) => row['QUERY PLAN']);
    expect(lines.join('\n')).toContain('audit_event_recorded_at_id_idx');
    expect(lines.filter((line) => line.includes('Seq Scan on audit_event'))).toEqual([]);
    const page = await listAuditEvents(db, filter, null, 201);
    expect(page).toHaveLength(201);
    expect(page[0]?.id).toBe('1');
  });

  it('R1-28 support: readReadyAuditDatabases gives central first and only ready drives', async () => {
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query('delete from public.drive_database where drive_code in ($1, $2)', [
        'drive_c',
        'drive_d',
      ]);
      await admin.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('drive_c', 'db.test', 5432, 'prb_drive_drive_c', 'creating'), ('drive_d', 'db.test', 5432, 'prb_drive_drive_d', 'failed')",
      );
    });
    const drives = await world.guardOff(CENTRAL, async (admin) => {
      const result = await admin.query<{ drive_code: string; host: string; port: number }>(
        'select drive_code, host, port from public.drive_database where state = \'ready\' order by drive_code collate "C"',
      );
      return result.rows;
    });
    expect(drives.map((row) => row.drive_code)).toEqual(['drive_a', 'drive_b']);
    expect(await readReadyAuditDatabases(db)).toStrictEqual([
      { database: CENTRAL, driveCode: null, host: null, port: null },
      ...drives.map((row) => ({
        database: driveDb(row.drive_code),
        driveCode: row.drive_code,
        host: row.host,
        port: row.port,
      })),
    ]);
  });

  it('R1-28 support: readLastChainChecks gives the newest row of each chain', async () => {
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query('truncate public.audit_chain_check');
      await admin.query(
        "insert into public.audit_chain_check (database_name, table_name, checked_at, status, checked_rows, last_seq, first_broken_seq, reason) values ('prb_central', 'audit_event', '2026-12-08T08:10:00Z', 'ok', 500, 500, null, null), ('prb_central', 'audit_event', '2026-12-08T09:10:00Z', 'ok', 510, 510, null, null), ('prb_drive_kpsi26', 'audit_change', '2026-12-08T09:10:00Z', 'broken', null, null, 42, 'prev_hash_mismatch'), ('prb_drive_wbpc26', 'audit_event', '2026-12-08T09:10:00Z', 'unavailable', null, null, null, null), ('prb_drive_wbpc26', 'audit_event', '2026-12-08T09:10:00Z', 'ok', 3, 3, null, null)",
      );
    });
    expect(await readLastChainChecks(db)).toStrictEqual([
      {
        databaseName: 'prb_central',
        tableName: 'audit_event',
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'ok',
        reason: null,
        checkedRows: '510',
        lastSeq: '510',
        firstBrokenSeq: null,
        firstCheckedSeq: null,
      },
      {
        databaseName: 'prb_drive_kpsi26',
        tableName: 'audit_change',
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'broken',
        reason: 'prev_hash_mismatch',
        checkedRows: null,
        lastSeq: null,
        firstBrokenSeq: '42',
        firstCheckedSeq: null,
      },
      // 2 rows at the same time: the higher id.
      {
        databaseName: 'prb_drive_wbpc26',
        tableName: 'audit_event',
        checkedAt: '2026-12-08T09:10:00.000Z',
        status: 'ok',
        reason: null,
        checkedRows: '3',
        lastSeq: '3',
        firstBrokenSeq: null,
        firstCheckedSeq: null,
      },
    ]);
  });

  it('R1-28 review fix 12: readLastChainChecks keeps each digit of a bigint above 2^53', async () => {
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query('truncate public.audit_chain_check');
      await admin.query(
        "insert into public.audit_chain_check (database_name, table_name, checked_at, status, checked_rows, last_seq, first_broken_seq, reason) values ('prb_central', 'audit_event', '2026-12-08T09:10:00Z', 'broken', 9007199254740993, 9223372036854775807, 9007199254740995, 'prev_hash_mismatch')",
      );
    });
    const [check] = await readLastChainChecks(db);
    expect(check).toMatchObject({
      checkedRows: '9007199254740993',
      lastSeq: '9223372036854775807',
      firstBrokenSeq: '9007199254740995',
    });
  });
});
