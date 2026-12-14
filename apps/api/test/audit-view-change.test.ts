// The change source of the audit view (R1-28, lead decision Q1, planner decisions D7 to D9): the
// rows of audit_change, also a change that a person made with SQL.
import { MIGRATOR, withLogin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { CHANGE_CSV_HEADER } from '../src/audit-view/csv.js';
import { dataRows, parseCsv } from './audit-csv.js';
import { CENTRAL_DB, EVENTS, EXPORT, R4, ids, useAuditViewWorld } from './audit-view-world.js';
import { expectError } from './staff-world.js';

const world = useAuditViewWorld();

type Item = Record<string, unknown>;

function itemsOf(res: { body: unknown }): Item[] {
  return (res.body as { items: Item[] }).items;
}

describe('the change source of the audit view', () => {
  it('TC-R1-28-88: a change that a person made with SQL shows in the change source', async () => {
    const w = world();
    const pu1 = await w.id('PU1');
    const { m, cookie } = await w.signedIn('SA1');
    // Only the change of the test is in the audit tables (the sessions are in Redis).
    await w.resetAudit();
    await withLogin(w.pg, MIGRATOR, CENTRAL_DB, (c) =>
      c.query("update public.staff_account set name = 'X' where id = $1", [pu1]),
    );
    const now = (await w.dbNow()).getTime();
    const from = new Date(now - 3_600_000).toISOString();
    const to = new Date(now + 3_600_000).toISOString();
    const range = `from=${from}&to=${to}`;
    const path = `${EVENTS}?source=change&db=central&${range}&tableName=staff_account`;

    const res = await m.send('get', path, { cookie });
    expect(res.status, res.text).toBe(200);
    const items = itemsOf(res);
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item).toMatchObject({
      operation: 'UPDATE',
      dbUser: MIGRATOR.user,
      actorId: null,
      actorRole: null,
      tableName: 'staff_account',
    });
    expect(typeof item?.rowKey).toBe('object');
    expect(item?.rowKey).not.toBeNull();

    const byRow = await m.send('get', `${path}&rowId=${pu1}`, { cookie });
    expect(byRow.status).toBe(200);
    expect(itemsOf(byRow)).toStrictEqual(items);
    const none = await m.send('get', `${path}&rowId=x`, { cookie });
    expect(none.status).toBe(200);
    expect(itemsOf(none)).toEqual([]);

    for (const bad of [
      `${EVENTS}?source=change&db=central&${range}&tableName=Staff%3B--`,
      `${EVENTS}?source=change&db=central&${range}&operation=MERGE`,
      `${EVENTS}?source=change&db=central&${range}&action=staff.login`,
      `${EVENTS}?source=change&db=central&${range}&rowId=${pu1}`,
    ]) {
      expectError(await m.send('get', bad, { cookie }), 400, 'bad_request');
    }

    const events = await m.send('get', `${EVENTS}?db=central&${range}`, { cookie });
    expect(events.status).toBe(200);
    for (const one of itemsOf(events)) {
      expect(one).not.toHaveProperty('tableName');
      expect(one).toHaveProperty('action');
    }

    const [read] = await w.auditEvents('audit.list_read');
    expect(read).toMatchObject({ object_type: 'audit_change' });
    expect((read?.new_value as { filter: unknown }).filter).toStrictEqual({
      db: 'central',
      from,
      to,
      source: 'change',
      tableName: 'staff_account',
    });

    const detail = await m.send('get', `${EVENTS}/${String(item?.id)}?source=change&db=central`, {
      cookie,
    });
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ id: item?.id, tableName: 'staff_account' });
    expect(detail.body).toHaveProperty('oldRow');
    expect(detail.body).toHaveProperty('newRow');
    const [eventRead] = await w.auditEvents('audit.event_read');
    expect(eventRead).toMatchObject({
      object_type: 'audit_change',
      object_id: `central:${String(item?.id)}`,
    });
  });

  it('R1-28 support: the change export has the 16 columns of D9 and the file name audit-changes-…', async () => {
    const w = world();
    await w.seedChanges('central', [
      {
        id: 801,
        recordedAt: '2026-12-08T07:00:00.000Z',
        tableName: 'staff_account',
        operation: 'UPDATE',
        rowKey: '{"id": "a1"}',
        oldRow: '{"name": "A"}',
        newRow: '{"name": "=B"}',
      },
      { id: 802, recordedAt: '2026-12-08T08:00:00.000Z' },
    ]);
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', `${EXPORT}?source=change&db=central&${R4}`, { cookie });
    expect(res.status, res.text).toBe(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="audit-changes-central-20261208T060000Z-20261208T100000Z.csv"',
    );
    const [header] = parseCsv(res.text);
    expect(header).toEqual([...CHANGE_CSV_HEADER]);
    expect(header).toHaveLength(16);
    const rows = dataRows(res.text);
    expect(rows.map((row) => row[0])).toEqual(['802', '801']);
    for (const row of rows) expect(row).toHaveLength(16);
    expect(rows[1]).toEqual([
      '801',
      '2026-12-08T07:00:00.000Z',
      'central',
      'prb_app',
      '',
      'system',
      '203.0.113.7',
      'prb-test/1.0',
      'staff_account',
      'UPDATE',
      '{"id": "a1"}',
      '',
      '',
      '',
      '{"name": "A"}',
      '{"name": "=B"}',
    ]);
    const list = await m.send('get', `${EVENTS}?source=change&db=central&${R4}`, { cookie });
    expect(ids(list)).toEqual(['802', '801']);
  });
});
