// R1-28: the read functions of the database changes (audit_change, lead decision Q1, planner
// decision D7): tableName, operation and rowId filter the rows; the JSON columns are the text of
// PostgreSQL.
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  countAuditChanges,
  exportAuditChanges,
  findAuditChange,
  listAuditChanges,
  type AuditChangeFilter,
} from '../src/index.js';
import { seedAudit, type ChangeSeed } from './support/read-seed.js';

const CENTRAL = 'prb_central';

const RANGE: AuditChangeFilter = {
  from: '2026-12-08T06:00:00.000Z',
  to: '2026-12-08T10:00:00.000Z',
  actorId: null,
  actorRole: null,
  tableName: null,
  operation: null,
  rowId: null,
};

const ROWS: ChangeSeed[] = [
  {
    id: 11,
    recordedAt: '2026-12-08T07:00:00.000Z',
    tableName: 'application',
    operation: 'INSERT',
    rowKey: '{"id":"A-1"}',
    newRow: '{"id": "A-1", "fee": 17000.00}',
    actorId: 'cand-0001',
    actorRole: 'candidate',
  },
  {
    id: 12,
    recordedAt: '2026-12-08T07:10:00.000Z',
    tableName: 'staff_account',
    operation: 'UPDATE',
    rowKey: '{"id":7}',
    oldRow: '{"id": 7, "password_hash": {"redacted": true, "changed": false}}',
    newRow: '{"id": 7, "password_hash": {"redacted": true, "changed": true}}',
  },
  {
    id: 13,
    recordedAt: '2026-12-08T07:20:00.000Z',
    tableName: 'application',
    operation: 'DELETE',
    rowKey: '{"a":"A-1","b":"x"}',
  },
  {
    id: 14,
    recordedAt: '2026-12-08T07:30:00.000Z',
    tableName: 'application',
    operation: 'TRUNCATE',
    rowKey: null,
  },
];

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

async function ids(filter: Partial<AuditChangeFilter>): Promise<string[]> {
  const rows = await listAuditChanges(db, { ...RANGE, ...filter }, null, 200);
  return rows.map((row) => row.id);
}

describe('the read functions of the database changes', () => {
  it('R1-28 support: tableName, operation and rowId filter the changes', async () => {
    await seedAudit(world, CENTRAL, { changes: ROWS });
    expect(await ids({})).toEqual(['14', '13', '12', '11']);
    expect(await ids({ tableName: 'application' })).toEqual(['14', '13', '11']);
    expect(await ids({ tableName: 'staff_account' })).toEqual(['12']);
    expect(await ids({ operation: 'UPDATE' })).toEqual(['12']);
    expect(await ids({ tableName: 'application', operation: 'DELETE' })).toEqual(['13']);
    expect(await ids({ tableName: 'application', rowId: 'A-1' })).toEqual(['11']);
    expect(await ids({ tableName: 'staff_account', rowId: '7' })).toEqual(['12']);
    expect(await ids({ tableName: 'application', rowId: '%' })).toEqual([]);
    expect(await ids({ rowId: '7' })).toEqual(['12']);
    expect(await ids({ actorRole: 'candidate' })).toEqual(['11']);
    expect(await ids({ actorId: 'cand-0001' })).toEqual(['11']);
    expect(await ids({ actorId: 'CAND-0001' })).toEqual([]);
    expect(await countAuditChanges(db, RANGE, 3)).toBe(3);
    expect(await countAuditChanges(db, { ...RANGE, tableName: 'application' }, 100)).toBe(3);

    const rows = await listAuditChanges(db, { ...RANGE, operation: 'INSERT' }, null, 10);
    expect(rows).toStrictEqual([
      {
        id: '11',
        recordedAt: '2026-12-08T07:00:00.000000Z',
        actorId: 'cand-0001',
        actorRole: 'candidate',
        tableName: 'application',
        operation: 'INSERT',
        rowKeyText: '{"id": "A-1"}',
        ip: '203.0.113.7',
        device: 'prb-test/1.0',
        reason: null,
        orderNo: null,
        requestId: null,
        dbUser: 'prb_app',
        linked: true,
      },
    ]);
    // The position: the rows after (07:20, 13).
    const after = await listAuditChanges(
      db,
      RANGE,
      { recordedAt: '2026-12-08T07:20:00.000000Z', id: '13' },
      10,
    );
    expect(after.map((row) => row.id)).toEqual(['12', '11']);
  });

  it('R1-28 support: the change detail gives old_row and new_row as text', async () => {
    await seedAudit(world, CENTRAL, { changes: ROWS });
    const stored = await sql<{
      old_row: string | null;
      new_row: string | null;
    }>`select old_row::text as old_row, new_row::text as new_row from public.audit_change where id = 12`.execute(
      db,
    );
    const detail = await findAuditChange(db, '12');
    expect(detail).toMatchObject({
      id: '12',
      tableName: 'staff_account',
      operation: 'UPDATE',
      rowKeyText: '{"id": 7}',
      oldRowText: stored.rows[0]?.old_row,
      newRowText: stored.rows[0]?.new_row,
      dbUser: 'prb_app',
      txid: '1000',
      linked: true,
    });
    expect(detail?.newRowText).toContain('"redacted": true');
    expect(detail?.seq).toMatch(/^[1-9]\d*$/);
    expect(detail?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await findAuditChange(db, '99')).toBeUndefined();
    const fee = await findAuditChange(db, '11');
    expect(fee?.newRowText).toContain('17000.00');
    expect(fee?.oldRowText).toBeNull();
    const exported = await exportAuditChanges(
      db,
      { ...RANGE, tableName: 'staff_account' },
      null,
      5,
    );
    expect(exported).toHaveLength(1);
    expect(exported[0]?.oldRowText).toBe(stored.rows[0]?.old_row);
  });
});
