// The CSV export of the audit log (R1-28, design §14, §11.2 item 8): the file of the filtered list,
// the formula rule, the row limit, the drive databases, and the export event that commits before
// the first byte.
import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import type request from 'supertest';
import { EVENT_CSV_HEADER, csvFileStart } from '../src/audit-view/csv.js';
import { BOM, csvIds, dataRows, openGet, rawGet, sleep } from './audit-csv.js';
import {
  EVENTS,
  EXPORT,
  R4,
  databaseOf,
  ids,
  useAuditViewWorld,
  type AuditViewWorld,
} from './audit-view-world.js';
import { IPA, expectActor, expectError, type Row } from './staff-world.js';

const world = useAuditViewWorld();

const FILE_R4 = 'audit-central-20261208T060000Z-20261208T100000Z.csv';

async function exportEvents(w: AuditViewWorld): Promise<Row[]> {
  return w.auditEvents('audit.export');
}

function expectNoCsv(res: request.Response): void {
  expect(String(res.headers['content-type'])).toMatch(/^application\/json/);
  expect(res.headers['content-disposition']).toBeUndefined();
  expect(res.text).not.toContain('id,recorded_at');
}

describe('the CSV export of the audit log', () => {
  it('TC-R1-28-49: the export gives the CSV of the filtered list', async () => {
    const w = world();
    await w.seedAE();
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', `${EXPORT}?db=central&${R4}`, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${FILE_R4}"`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['transfer-encoding']).toBe('chunked');
    const bytes = Buffer.from(res.text, 'utf8');
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(res.text.startsWith(`${BOM}${EVENT_CSV_HEADER.join(',')}\r\n`)).toBe(true);
    expect(csvIds(res.text)).toEqual(['105', '104', '103', '102', '101']);
    const sa1 = await w.id('SA1');
    const pu1 = await w.id('PU1');
    expect(res.text).toContain(
      `\r\n102,2026-12-08T08:00:00.000Z,central,${sa1},super_admin,203.0.113.8,prb-test/1.0,staff.role_change,staff,${pu1},Order 12/2026,PRB/12/2026,,"{""role"": ""prb_user""}","{""role"": ""prb_admin""}"\r\n`,
    );
  });

  it('TC-R1-28-50: the export guards against formulas and keeps the CSV quotes', async () => {
    const w = world();
    await w.seedINJ();
    const { m, cookie } = await w.signedIn('SA1');
    const res = await m.send('get', `${EXPORT}?${R4}`, { cookie });
    expect(res.status).toBe(200);
    const rows = dataRows(res.text);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toHaveLength(15);
    const header = [...EVENT_CSV_HEADER];
    const cell = (row: string[] | undefined, name: string): string | undefined =>
      row?.[header.indexOf(name)];
    const r108 = rows.find((row) => row[0] === '108');
    const r107 = rows.find((row) => row[0] === '107');
    expect(cell(r107, 'object_id')).toBe("'-2+3");
    expect(cell(r107, 'reason')).toBe(`'=HYPERLINK("http://evil.example","x")`);
    expect(cell(r107, 'device')).toBe("'+1 555");
    expect(cell(r107, 'order_no')).toBe("'@SUM(A1)");
    expect(cell(r107, 'request_id')).toBe("'＠cmd");
    expect(cell(r108, 'reason')).toBe('a,"b"\r\nc');
    const list = await m.send('get', `${EVENTS}?${R4}`, { cookie });
    expect(list.status).toBe(200);
    const items = (list.body as { items: Record<string, unknown>[] }).items;
    expect(items.find((item) => item.id === '107')).toMatchObject({
      objectId: '-2+3',
      reason: '=HYPERLINK("http://evil.example","x")',
    });
  });

  it('TC-R1-28-51: the export limit is 100,000 rows', async () => {
    const w = world();
    await w.seedBulk('central', {
      firstId: 200_000,
      count: 100_000,
      from: '2026-12-08T06:00:00.000Z',
      to: '2026-12-08T10:00:00.000Z',
    });
    const { m, cookie } = await w.signedIn('SA1');
    const ok = await m.send('get', `${EXPORT}?${R4}`, { cookie });
    expect(ok.status).toBe(200);
    const lines = ok.text.split('\r\n');
    expect(lines.at(-1)).toBe('');
    expect(lines.length - 2).toBe(100_000);
    const events = await exportEvents(w);
    expect(events).toHaveLength(1);
    expect((events[0]?.new_value as { rows: number }).rows).toBe(100_000);

    await w.seedBulk('central', {
      firstId: 199_999,
      count: 1,
      from: '2026-12-08T07:00:00.000Z',
      to: '2026-12-08T07:00:01.000Z',
    });
    const big = await m.send('get', `${EXPORT}?${R4}`, { cookie });
    expect(big.status).toBe(422);
    expect(big.body).toStrictEqual({
      error: 'export_too_large',
      limit: 100_000,
      requestId: big.headers['x-request-id'],
    });
    expectNoCsv(big);
    expect(await exportEvents(w)).toHaveLength(1);
  }, 180_000);

  it('TC-R1-28-53: the export uses the list filter and refuses bad input', async () => {
    const w = world();
    await w.seedAE();
    const sa1 = await w.id('SA1');
    await w.seedEvents(
      'central',
      [501, 502, 503, 504, 505, 506, 507].map((id, index) => ({
        id,
        // 502 and 503 in 1 millisecond.
        recordedAt: `2026-12-08T07:${String(10 + (index === 2 ? 1 : index)).padStart(2, '0')}:00.000Z`,
        actorId: sa1,
        actorRole: 'super_admin',
        action: 'staff.read',
      })),
    );
    const { m, cookie } = await w.signedIn('SA1');
    const filter = `${R4}&actorRole=super_admin`;
    const csv = await m.send('get', `${EXPORT}?${filter}`, { cookie });
    expect(csv.status).toBe(200);
    const listed: string[] = [];
    let cursor: string | null = null;
    do {
      const path: string =
        cursor === null
          ? `${EVENTS}?${filter}&limit=2`
          : `${EVENTS}?${filter}&limit=2&cursor=${encodeURIComponent(cursor)}`;
      const page = await m.send('get', path, { cookie });
      expect(page.status).toBe(200);
      listed.push(...ids(page));
      cursor = (page.body as { nextCursor: string | null }).nextCursor;
    } while (cursor !== null);
    expect(listed).toHaveLength(8);
    expect(csvIds(csv.text)).toEqual(listed);

    const first = await m.send('get', `${EVENTS}?${R4}&limit=1`, { cookie });
    const listCursor = (first.body as { nextCursor: string }).nextCursor;
    const before = await w.auditCounts();
    const bad = [
      'from=yesterday&to=2026-12-08T10:00:00.000Z',
      'from=2026-11-07T10:00:00.000Z&to=2026-12-08T10:00:00.001Z',
      `${R4}&limit=10`,
      `${R4}&cursor=${encodeURIComponent(listCursor)}`,
      `${R4}&actorRole=boss`,
      `${R4}&sort=id`,
    ];
    for (const query of bad) {
      const res = await m.send('get', `${EXPORT}?${query}`, { cookie });
      expectError(res, 400, 'bad_request');
      expectNoCsv(res);
    }
    expect(await w.auditCounts()).toEqual(before);
    expect(await exportEvents(w)).toHaveLength(1);
  });

  it('TC-R1-28-54: the export of a drive database and an empty export', async () => {
    const w = world();
    await w.seedAD();
    const { m, cookie } = await w.signedIn('SA1');
    const driveCounts = (): Promise<unknown> =>
      w.pg.guardOff(databaseOf('kpsi26'), async (c) => {
        const result = await c.query<Row>(
          'select (select count(*) from public.audit_event)::int as event, (select count(*) from public.audit_change)::int as change',
        );
        return result.rows[0];
      });
    const drive = await driveCounts();
    const res = await m.send('get', `${EXPORT}?db=kpsi26&${R4}`, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="audit-kpsi26-20261208T060000Z-20261208T100000Z.csv"',
    );
    expect(csvIds(res.text)).toEqual(['2', '1']);
    for (const row of dataRows(res.text)) {
      expect(row[EVENT_CSV_HEADER.indexOf('database')]).toBe('kpsi26');
    }
    expect(await driveCounts()).toStrictEqual(drive);
    const [event] = await exportEvents(w);
    expect((event?.new_value as { filter: { db: string } }).filter.db).toBe('kpsi26');

    const empty = await m.send('get', `${EXPORT}?db=wbpc26&${R4}`, { cookie });
    expect(empty.status).toBe(200);
    expect(empty.text).toBe(csvFileStart(EVENT_CSV_HEADER));
    const events = await exportEvents(w);
    expect(events).toHaveLength(2);
    expect((events[1]?.new_value as { rows: number }).rows).toBe(0);
  });

  it('TC-R1-28-42: the export event has the filter and the file name, and commits before the first byte', async () => {
    const w = world();
    await w.seedAE();
    const { cookie, seeded } = await w.signedIn('SA1');
    const server = await w.listen();
    try {
      const path = `${EXPORT}?db=central&${R4}&actorRole=super_admin`;
      const expected = {
        filter: {
          db: 'central',
          from: '2026-12-08T06:00:00.000Z',
          to: '2026-12-08T10:00:00.000Z',
          actorRole: 'super_admin',
        },
        fileName: FILE_R4,
        rows: 1,
      };
      const full = await rawGet(server.origin, path, cookie);
      expect(full.status).toBe(200);
      expect(full.headers['content-disposition']).toBe(`attachment; filename="${FILE_R4}"`);
      const events = await exportEvents(w);
      expect(events).toHaveLength(1);
      const [event] = events;
      if (event === undefined) throw new Error('no event');
      expect(event.new_value).toStrictEqual(expected);
      expect(event).toMatchObject({ object_type: 'audit_event', object_id: null });
      expectActor(event, seeded.account, IPA, {
        headers: full.headers,
      } as unknown as request.Response);

      // A lock on audit_event holds the insert of the second audit.export: while the insert
      // waits, no byte of the answer (not even the status line) arrives.
      const answer = { got: false };
      let opened: Promise<IncomingMessage> | undefined;
      await w.central(async (c) => {
        await c.query('begin');
        await c.query('lock table public.audit_event in share mode');
        opened = openGet(server.origin, path, cookie);
        opened.then(
          () => {
            answer.got = true;
          },
          () => undefined,
        );
        let waiting = 0;
        for (let i = 0; i < 100 && waiting === 0; i += 1) {
          await sleep(50);
          // PostgreSQL keeps 1 view of the activity for each transaction, so each poll clears it.
          await c.query('select pg_catalog.pg_stat_clear_snapshot()');
          const result = await c.query<{ n: number }>(
            "select count(*)::int as n from pg_stat_activity where usename = 'prb_admin' and wait_event_type = 'Lock'",
          );
          waiting = result.rows[0]?.n ?? 0;
        }
        expect(waiting).toBe(1);
        await sleep(300);
        expect(answer.got).toBe(false);
        expect(await exportEvents(w)).toHaveLength(1);
        await c.query('commit');
      });
      if (opened === undefined) throw new Error('no request');
      const res = await opened;
      expect(res.statusCode).toBe(200);
      const atFirstByte = await new Promise<Row[]>((resolve, reject) => {
        res.once('data', () => {
          res.pause();
          exportEvents(w).then(resolve, reject);
        });
        res.once('error', reject);
      });
      res.destroy();
      expect(atFirstByte).toHaveLength(2);
      expect(atFirstByte[1]?.new_value).toStrictEqual(expected);
    } finally {
      await server.close();
    }
  });

  it('TC-R1-28-35: a JSON number keeps each digit in the detail and in the CSV', async () => {
    const w = world();
    await w.seedEvents('central', [
      {
        id: 702,
        recordedAt: '2026-12-08T07:00:00.000Z',
        newValue:
          '{"amount": 9007199254740993, "ratio": 0.1000000000000000055511151231257827, "fee": 17000.00}',
      },
    ]);
    const stored = await w.central(async (c) => {
      const result = await c.query<{ text: string }>(
        'select new_value::text as text from public.audit_event where id = 702',
      );
      return result.rows[0]?.text;
    });
    if (stored === undefined) throw new Error('no row');
    const { m, cookie } = await w.signedIn('SA1');
    const detail = await m.send('get', `${EVENTS}/702`, { cookie });
    expect(detail.status).toBe(200);
    for (const digits of ['9007199254740993', '0.1000000000000000055511151231257827', '17000.00']) {
      expect(detail.text).toContain(digits);
    }
    const start = detail.text.indexOf('"newValue":') + '"newValue":'.length;
    expect(detail.text.slice(start, -1)).toBe(stored);
    const csv = await m.send('get', `${EXPORT}?${R4}`, { cookie });
    expect(csv.status).toBe(200);
    const row = dataRows(csv.text).find((cells) => cells[0] === '702');
    expect(row?.[EVENT_CSV_HEADER.indexOf('new_value')]).toBe(stored);
  });
});
