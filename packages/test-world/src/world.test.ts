// The test world: state A, and the linked rows that seedLinkedRows writes with the guard off.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APP,
  CTX1,
  seedLinkedRows,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from './index.js';

const CENTRAL = 'prb_central';
const DRIVE = 'prb_drive_drive_a';
const ZERO_HASH = '0'.repeat(64);

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

interface Linked {
  id: number;
  seq: number | null;
  prev_hash: string | null;
  hash: string | null;
  linked_at: string | null; // epoch milliseconds as text
  recorded_at: string; // epoch milliseconds as text
  db_user: string;
  txid: number;
  actor_id: string | null;
  expected: string; // audit_row_hash of the row
}

// The rows of one audit table in seq order, with the hash that audit_row_hash gives, as admin in
// UTC. One fixed statement for each table.
async function linkedRows(
  database: string,
  table: 'audit_event' | 'audit_change',
): Promise<Linked[]> {
  return withAdmin(world, database, async (admin) => {
    await admin.query("set timezone = 'UTC'");
    const result =
      table === 'audit_event'
        ? await admin.query<Linked>(
            "select id::int as id, seq::int as seq, prev_hash, hash, (extract(epoch from linked_at) * 1000)::bigint::text as linked_at, (extract(epoch from recorded_at) * 1000)::bigint::text as recorded_at, db_user, txid::int as txid, actor_id, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t order by seq, id",
          )
        : await admin.query<Linked>(
            "select id::int as id, seq::int as seq, prev_hash, hash, (extract(epoch from linked_at) * 1000)::bigint::text as linked_at, (extract(epoch from recorded_at) * 1000)::bigint::text as recorded_at, db_user, txid::int as txid, actor_id, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t order by seq, id",
          );
    return result.rows;
  });
}

// The hash of a line (to_jsonb(row)::text), made by the database as admin.
function databaseHash(database: string, table: 'audit_event' | 'audit_change') {
  return (line: string): Promise<string> =>
    withAdmin(world, database, async (admin) => {
      const result = await admin.query<{ hash: string }>(
        'select audit_row_hash($1, $2::jsonb) as hash',
        [table, line],
      );
      return result.rows[0]?.hash ?? '';
    });
}

function at(text: string): string {
  return String(new Date(text).getTime());
}

// Each row has the hash of audit_row_hash, and prev_hash is the hash of the row before (or 64
// times 0 for seq 1).
function expectChain(rows: Linked[]): void {
  rows.forEach((row, i) => {
    expect(row.seq, `row ${String(row.id)}`).toBe(i + 1);
    expect(row.hash, `row ${String(row.id)}`).toBe(row.expected);
    expect(row.prev_hash, `row ${String(row.id)}`).toBe(i === 0 ? ZERO_HASH : rows[i - 1]?.hash);
  });
}

describe('the test world', () => {
  it('TC-R1-03-51 state A has the audit tables and no unlinked row', async () => {
    await world.stateA();
    for (const database of [CENTRAL, DRIVE, 'prb_drive_drive_b']) {
      await withAdmin(world, database, async (admin) => {
        const tables = await admin.query<{ relname: string }>(
          "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname in ('audit_event', 'audit_change') order by relname",
        );
        expect(
          tables.rows.map((r) => r.relname),
          database,
        ).toEqual(['audit_change', 'audit_event']);
        const counts = await admin.query<{ rows: number; unlinked: number }>(
          'select (select count(*) from audit_change)::int as rows, ((select count(*) from audit_event where seq is null) + (select count(*) from audit_change where seq is null))::int as unlinked',
        );
        // The setup wrote audit rows (the history of the migration files); the link made them
        // linked.
        expect(counts.rows[0]?.rows, database).toBeGreaterThan(0);
        expect(counts.rows[0]?.unlinked, database).toBe(0);
      });
    }
  });

  it('TC-R1-03-51 seedLinkedRows writes linked rows that continue the chain', async () => {
    await world.stateA();
    const before = await linkedRows(DRIVE, 'audit_change');
    const n = before.length;
    const maxId = Math.max(...before.map((r) => r.id));

    await seedLinkedRows(
      world,
      DRIVE,
      'audit_change',
      [
        {
          seq: n + 1,
          linkedAt: '2026-12-06T10:00:00+05:30',
          values: {
            table_name: 'application',
            operation: 'INSERT',
            row_key: { id: 1 },
            new_row: { application_no: 'A-0001', fee: 100.5, note: 'x\ny' },
            actor_id: 'cand-0001',
            actor_role: 'candidate',
            ip: '203.0.113.7',
          },
        },
        {
          seq: n + 2,
          linkedAt: '2026-12-06T10:00:01.5+05:30',
          recordedAt: '2026-12-06T09:59:59+05:30',
        },
        { seq: n + 3, linkedAt: '2026-12-06T10:00:02+05:30' },
      ],
      databaseHash(DRIVE, 'audit_change'),
    );

    const rows = await linkedRows(DRIVE, 'audit_change');
    expect(rows).toHaveLength(n + 3);
    expectChain(rows);
    expect(rows.slice(0, n)).toEqual(before);
    const seeded = rows.slice(n);
    // The ids come from the sequence of the table.
    expect(seeded.map((r) => r.id)).toEqual([maxId + 1, maxId + 2, maxId + 3]);
    expect(seeded.map((r) => r.txid)).toEqual([1000 + n + 1, 1000 + n + 2, 1000 + n + 3]);
    expect(seeded.map((r) => r.db_user)).toEqual(['prb_app', 'prb_app', 'prb_app']);
    expect(seeded.map((r) => r.actor_id)).toEqual(['cand-0001', null, null]);
    expect(seeded.map((r) => r.linked_at)).toEqual([
      at('2026-12-06T10:00:00+05:30'),
      at('2026-12-06T10:00:01.5+05:30'),
      at('2026-12-06T10:00:02+05:30'),
    ]);
    expect(seeded.map((r) => r.recorded_at)).toEqual([
      at('2026-12-06T10:00:00+05:30'),
      at('2026-12-06T09:59:59+05:30'),
      at('2026-12-06T10:00:02+05:30'),
    ]);

    // A later real insert (with the actor context, as withAudit sets it) gets a new id, and the
    // link continues the chain after the seeded rows.
    await withLogin(world, APP, DRIVE, async (app: pg.Client) => {
      await app.query('begin');
      await app.query(
        "select set_config('prb.actor_id', $1, true), set_config('prb.actor_role', $2, true), set_config('prb.ip', $3, true), set_config('prb.device', $4, true), set_config('prb.request_id', $5, true), set_config('prb.reason', '', true), set_config('prb.order_no', '', true)",
        [CTX1.actorId, CTX1.actorRole, CTX1.ip, CTX1.device, CTX1.requestId],
      );
      await app.query(
        "insert into application (application_no, name) values ('A-0001', 'Rahim Sk')",
      );
      await app.query('commit');
    });
    // R1-04: an insert of an application gives 2 audit_change rows (application, then the row of
    // summary_outbox that the outbox trigger writes). Both are in the chain.
    expect(await world.link(DRIVE)).toEqual({ audit_event: 0, audit_change: 2 });
    const after = await linkedRows(DRIVE, 'audit_change');
    expect(after).toHaveLength(n + 5);
    expectChain(after);
    expect(after[n + 3]?.id).toBe(maxId + 4);
    expect(after[n + 4]?.id).toBe(maxId + 5);
  });

  it('TC-R1-03-51 seedLinkedRows starts a chain with 64 times 0', async () => {
    await world.stateA();
    expect(await linkedRows(CENTRAL, 'audit_event')).toEqual([]);

    await seedLinkedRows(
      world,
      CENTRAL,
      'audit_event',
      [
        { seq: 1, linkedAt: '2026-12-06T10:00:00Z', values: { action: 'test.seed' } },
        { seq: 2, linkedAt: '2026-12-06T10:00:00Z' },
      ],
      databaseHash(CENTRAL, 'audit_event'),
    );

    const rows = await linkedRows(CENTRAL, 'audit_event');
    expect(rows).toHaveLength(2);
    expectChain(rows);
    expect(rows.map((r) => r.txid)).toEqual([1001, 1002]);
  });

  it('TC-R1-03-51 seedLinkedRows hashes the UTC text and takes the rows in seq order', async () => {
    await world.stateA();
    // A database time zone other than UTC: the line must still have the UTC text (+00:00).
    await withAdmin(world, 'postgres', async (admin) => {
      await admin.query("alter database prb_central set timezone = 'Asia/Kolkata'");
    });
    const lines: string[] = [];
    const hash = databaseHash(CENTRAL, 'audit_event');
    await seedLinkedRows(
      world,
      CENTRAL,
      'audit_event',
      [
        { seq: 2, linkedAt: '2026-12-06T10:00:01+05:30' },
        { seq: 1, linkedAt: '2026-12-06T10:00:00+05:30' },
      ],
      (line) => {
        lines.push(line);
        return hash(line);
      },
    );

    const rows = await linkedRows(CENTRAL, 'audit_event');
    expect(rows).toHaveLength(2);
    expectChain(rows);
    expect(rows.map((r) => r.linked_at)).toEqual([
      at('2026-12-06T10:00:00+05:30'),
      at('2026-12-06T10:00:01+05:30'),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"linked_at": "2026-12-06T04:30:00+00:00"');
    expect(lines[1]).toContain('"linked_at": "2026-12-06T04:30:01+00:00"');
  });
});
