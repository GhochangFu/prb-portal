// The redaction with the real flows (R1-28, design §14, §16): no answer and no export of the audit
// view has a secret value of the flows that the write path redacted, and the change source shows
// the redaction markers of the triggers.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parseCsv } from './audit-csv.js';
import {
  UPLOAD_DRIVE,
  expectNoneOf,
  useAuditFlowsWorld,
  type AuditFlowsWorld,
} from './audit-flows-world.js';

const world = useAuditFlowsWorld();
const AUDIT = '/admin/v1/audit';
const TIMEOUT = 120_000;

type Item = Record<string, unknown>;

// The range of the reads: the database time - 1 h to the database time + 1 h.
async function rangeOf(w: AuditFlowsWorld): Promise<string> {
  const now = await w.base.central(async (c) => {
    const result = await c.query<{ now: Date }>('select now() as now');
    const row = result.rows[0];
    if (row === undefined) throw new Error('no time');
    return row.now.getTime();
  });
  return `from=${new Date(now - 3_600_000).toISOString()}&to=${new Date(now + 3_600_000).toISOString()}`;
}

interface Reads {
  bodies: string[]; // each raw body and the CSV
  items: Item[];
  details: Item[];
  requests: number;
  exported: request.Response | null; // the answer of the export
}

// Each list page (limit 200), the detail of each item and the export of 1 database and source.
async function readAll(
  w: AuditFlowsWorld,
  query: string,
  source: 'event' | 'change',
  db: string,
): Promise<Reads> {
  const m = await w.m();
  const { cookie } = await w.sa1();
  const sourcePart = source === 'change' ? 'source=change&' : '';
  const reads: Reads = { bodies: [], items: [], details: [], requests: 0, exported: null };
  const get = async (path: string): Promise<request.Response> => {
    const res = await m.send('get', path, { cookie });
    reads.requests += 1;
    expect(res.status, path).toBe(200);
    reads.bodies.push(res.text);
    return res;
  };
  let cursor: string | null = null;
  const pageItems: Item[] = [];
  do {
    const tail: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const page = await get(`${AUDIT}/events?${sourcePart}db=${db}&${query}&limit=200${tail}`);
    const body = page.body as { items: Item[]; nextCursor: string | null };
    pageItems.push(...body.items);
    cursor = body.nextCursor;
  } while (cursor !== null);
  reads.items = pageItems;
  for (const item of pageItems) {
    const detail = await get(`${AUDIT}/events/${String(item.id)}?${sourcePart}db=${db}`);
    reads.details.push(detail.body as Item);
  }
  reads.exported = await get(`${AUDIT}/export?${sourcePart}db=${db}&${query}`);
  return reads;
}

// A value of a redacted column: null, or the marker of the trigger.
function expectMarker(value: unknown, where: string): void {
  if (value === null || value === undefined) return;
  expect(value, where).toMatchObject({ redacted: true });
  const marker = value as { redacted: unknown; changed: unknown };
  expect(Object.keys(marker).sort(), where).toEqual(['changed', 'redacted']);
  expect(typeof marker.changed, where).toBe('boolean');
}

describe('the redaction with the real flows', () => {
  it('R1-28 support: the secret scan finds a planted value', () => {
    expect(() => {
      expectNoneOf(['a text with the value 9fQx2 in it'], ['9fQx2']);
    }).toThrow();
    expect(() => {
      expectNoneOf(['{"k":"a\\"b"}'], ['a"b']);
    }).toThrow();
    expectNoneOf(['a clean text'], ['9fQx2']);
  });

  it(
    'TC-R1-28-38: no answer and no export has a secret of the real flows',
    async () => {
      const w = world();
      await w.runFlows();
      const query = await rangeOf(w);
      const central = await readAll(w, query, 'event', 'central');
      const drive = await readAll(w, query, 'event', UPLOAD_DRIVE);
      expect(drive.items.length).toBeGreaterThan(0);
      const secrets = await w.secrets();
      expectNoneOf([...central.bodies, ...drive.bodies], secrets);
      const aadhaar = central.details.filter((detail) => detail.action === 'profile.aadhaar_set');
      expect(aadhaar.length).toBeGreaterThan(0);
      for (const detail of aadhaar) {
        expect(detail.newValue).toStrictEqual({ aadhaar: { redacted: true, changed: true } });
      }
    },
    TIMEOUT,
  );

  it(
    'TC-R1-28-87: the change source shows the redaction markers of the triggers',
    async () => {
      const w = world();
      await w.runFlows();
      const query = await rangeOf(w);
      const before = (await w.base.auditEvents()).length;
      const reads = await readAll(w, query, 'change', 'central');
      expect(reads.items.length).toBeGreaterThan(0);
      for (const item of reads.items) {
        for (const key of ['tableName', 'operation', 'rowKey']) expect(item).toHaveProperty(key);
      }
      const redacted: Record<string, string[]> = {
        staff_account: ['password_hash', 'totp_secret_enc'],
        staff_recovery_code: ['code_hash'],
        candidate_profile: ['aadhaar_ciphertext'],
      };
      const seen = new Set<string>();
      for (const detail of reads.details) {
        expect(detail).toHaveProperty('oldRow');
        expect(detail).toHaveProperty('newRow');
        const table = String(detail.tableName);
        const columns = redacted[table];
        if (columns === undefined) continue;
        for (const name of ['oldRow', 'newRow'] as const) {
          const row = detail[name] as Item | null;
          if (row === null) continue;
          seen.add(table);
          for (const column of columns) expectMarker(row[column], `${table}.${column}`);
        }
      }
      expect([...seen].sort()).toEqual(Object.keys(redacted).sort());
      expectNoneOf(reads.bodies, await w.secrets());

      const exported = reads.exported;
      if (exported === null) throw new Error('no export');
      const disposition = String(exported.headers['content-disposition']);
      expect(disposition).toMatch(/^attachment; filename="audit-changes-central-/);
      expect(parseCsv(exported.text)[0]).toStrictEqual([
        'id',
        'recorded_at',
        'database',
        'db_user',
        'actor_id',
        'actor_role',
        'ip',
        'device',
        'table_name',
        'operation',
        'row_key',
        'reason',
        'order_no',
        'request_id',
        'old_row',
        'new_row',
      ]);

      const events = (await w.base.auditEvents())
        .slice(before)
        .filter((event) => String(event.action).startsWith('audit.'));
      expect(events).toHaveLength(reads.requests);
      for (const event of events) {
        if (event.action === 'audit.event_read') {
          expect(event.object_type).toBe('audit_change');
        } else {
          expect((event.new_value as { filter: { source: string } }).filter.source).toBe('change');
        }
      }
    },
    TIMEOUT,
  );
});
