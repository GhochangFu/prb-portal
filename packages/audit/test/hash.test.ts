// auditHash against the database (design 14.3): the hash of each linked row is auditHash of its
// line. readLinkedLines reads the lines in time zone UTC. prb_app gets the time zone Asia/Kolkata
// in these tests, so a line read in another zone would be refused by auditHash.
import {
  APP,
  CTX1,
  MIGRATOR,
  SQL_USER_1,
  driveDb,
  rejection,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
  type Login,
} from '@prb/test-world';
import { sql, type Kysely, type Transaction } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  JsonNumber,
  auditHash,
  parseAuditLine,
  parseLossless,
  withAudit,
  type AuditRow,
  type AuditTable,
} from '../src/index.js';
import { readLinkedLines } from '../src/rows.js';
import { CHANGE_DB_JSON, CHANGE_ROW, EVENT_DB_JSON, EVENT_ROW } from './fixed-rows.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const ZERO_HASH = '0'.repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;
const ZONE = 'Asia/Kolkata';
const LINK_COLUMNS = ['seq', 'prev_hash', 'hash', 'linked_at'];

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

// State A. Then prb_app gets the time zone Asia/Kolkata for its new sessions.
async function fresh(): Promise<void> {
  await world.stateA();
  await withAdmin(world, 'postgres', async (admin) => {
    await admin.query("alter role prb_app set timezone to 'Asia/Kolkata'");
  });
}

// The text of an id, seq or txid of a parsed line.
function text(value: unknown): string {
  if (value instanceof JsonNumber) return value.source;
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  throw new Error('not a number');
}

// A timestamp text of a line as microseconds since 1970.
function micros(value: unknown): bigint {
  const parts = /^(.{19})(?:\.([0-9]{1,6}))?\+00:00$/.exec(String(value));
  if (parts?.[1] === undefined) throw new Error(`not a UTC timestamp: ${String(value)}`);
  return BigInt(Date.parse(`${parts[1]}Z`)) * 1000n + BigInt((parts[2] ?? '').padEnd(6, '0'));
}

function without(row: AuditRow, keys: readonly string[]): AuditRow {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
}

interface Head {
  maxId: number;
  maxSeq: number;
  lastHash: string;
}

// max(id), max(seq) and the hash of the row with the highest seq (64 times 0 if none).
async function head(database: string, table: AuditTable): Promise<Head> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<Head>(
            'select coalesce(max(id), 0)::int as "maxId", coalesce(max(seq), 0)::int as "maxSeq", coalesce((select e.hash from audit_event e where e.seq is not null order by e.seq desc limit 1), $1) as "lastHash" from audit_event',
            [ZERO_HASH],
          )
        : await admin.query<Head>(
            'select coalesce(max(id), 0)::int as "maxId", coalesce(max(seq), 0)::int as "maxSeq", coalesce((select c.hash from audit_change c where c.seq is not null order by c.seq desc limit 1), $1) as "lastHash" from audit_change',
            [ZERO_HASH],
          );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

// Each row of the table as to_jsonb(t)::text in time zone UTC, in id order (as the superuser).
async function allLines(database: string, table: AuditTable): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    await admin.query("set timezone to 'UTC'");
    const result =
      table === 'audit_event'
        ? await admin.query<{ line: string }>(
            'select to_jsonb(t)::text as line from audit_event t order by t.id',
          )
        : await admin.query<{ line: string }>(
            'select to_jsonb(t)::text as line from audit_change t order by t.id',
          );
    return result.rows.map((row) => row.line);
  });
}

// The time zone of a session of the Kysely (or of the transaction).
async function zone(db: Kysely<unknown> | Transaction<unknown>): Promise<string> {
  const result = await sql<{
    zone: string;
  }>`select pg_catalog.current_setting('TimeZone') as zone`.execute(db);
  return result.rows[0]?.zone ?? '';
}

function insertApp(applicationNo: string) {
  return async (trx: Transaction<unknown>): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${'Rahim Sk'})`.execute(
      trx,
    );
  };
}

describe('the hash of the database is auditHash', () => {
  it.each([
    ['TC-R1-03-06', CENTRAL],
    ['TC-R1-03-07', DRIVE],
  ])(
    '%s prb_app inserts unlinked rows; the link gives seq, prev_hash and the hash of auditHash (%s)',
    async (_id, database) => {
      await fresh();
      const heads: Record<AuditTable, Head> = {
        audit_event: await head(database, 'audit_event'),
        audit_change: await head(database, 'audit_change'),
      };
      const ids = await withLogin(world, APP, database, async (client) => {
        const event = await client.query<{ id: string }>(
          "insert into audit_event (actor_id, actor_role, action, object_type, object_id) values ('staff-1', 'prb_admin', 'test.insert', 'test', '1') returning id::text as id",
        );
        const change = await client.query<{ id: string }>(
          "insert into audit_change (table_name, operation, row_key) values ('t', 'INSERT', '{\"id\": 1}') returning id::text as id",
        );
        expect(event.rowCount).toBe(1);
        expect(change.rowCount).toBe(1);
        return { audit_event: event.rows[0]?.id ?? '', audit_change: change.rows[0]?.id ?? '' };
      });

      for (const table of ['audit_event', 'audit_change'] as const) {
        expect(Number(ids[table]), table).toBeGreaterThan(heads[table].maxId);
        const row = (await allLines(database, table))
          .map(parseAuditLine)
          .find((r) => text(r.id) === ids[table]);
        expect(row, table).toMatchObject({
          db_user: 'prb_app',
          seq: null,
          prev_hash: null,
          hash: null,
          linked_at: null,
        });
      }

      await world.link(database);
      const db = world.appDb(database);
      for (const table of ['audit_event', 'audit_change'] as const) {
        const lines = await readLinkedLines(db, table, heads[table].maxSeq, 100);
        expect(lines, table).toHaveLength(1);
        const row = parseAuditLine(lines[0] ?? '');
        expect(text(row.id), table).toBe(ids[table]);
        expect(text(row.seq), table).toBe(String(heads[table].maxSeq + 1));
        expect(row.prev_hash, table).toBe(heads[table].lastHash);
        expect(row.hash, table).toMatch(HEX64);
        expect(row.hash, table).toBe(auditHash(row));
        expect(row.linked_at, table).not.toBeNull();
      }
    },
  );

  it('TC-R1-03-51 10 audited changes: the audit_change chain is whole and each hash is auditHash(row)', async () => {
    await fresh();
    const drive = world.appDb(DRIVE, 1);
    for (let i = 1; i <= 10; i += 1) {
      await withAudit(drive, CTX1, insertApp(`A-${String(i).padStart(4, '0')}`));
    }
    await world.link(DRIVE);

    expect(await zone(drive)).toBe(ZONE);
    const lines = await readLinkedLines(drive, 'audit_change', 0, 1000);
    // The one connection of the pool keeps its time zone: the UTC setting was local.
    expect(await zone(drive)).toBe(ZONE);
    expect(lines).toEqual(
      (await allLines(DRIVE, 'audit_change'))
        .map((line) => ({ line, seq: parseAuditLine(line).seq }))
        .filter((entry) => entry.seq !== null)
        .sort((a, b) => Number(text(a.seq)) - Number(text(b.seq)))
        .map((entry) => entry.line),
    );

    const rows = lines.map(parseAuditLine);
    expect(rows).toHaveLength((await allLines(DRIVE, 'audit_change')).length);
    const inserted = rows.filter((r) => r.operation === 'INSERT' && r.table_name === 'application');
    expect(inserted.map((r) => (r.new_row as Record<string, unknown>).application_no)).toEqual(
      Array.from({ length: 10 }, (_, i) => `A-${String(i + 1).padStart(4, '0')}`),
    );
    rows.forEach((row, i) => {
      expect(text(row.seq), `row ${String(i)}`).toBe(String(i + 1));
      expect(row.prev_hash, `row ${String(i)}`).toBe(i === 0 ? ZERO_HASH : rows[i - 1]?.hash);
      expect(row.hash, `row ${String(i)}`).toMatch(HEX64);
      expect(auditHash(row), `row ${String(i)}`).toBe(row.hash);
      const before = rows[i - 1];
      if (before === undefined) return;
      expect(micros(row.linked_at)).toBeGreaterThanOrEqual(micros(before.linked_at));
      if (row.linked_at === before.linked_at) {
        expect(BigInt(text(row.id))).toBeGreaterThan(BigInt(text(before.id)));
      }
    });

    // The audit_event chain too.
    const events = (await readLinkedLines(drive, 'audit_event', 0, 1000)).map(parseAuditLine);
    expect(events.length).toBeGreaterThanOrEqual(10);
    for (const row of events) expect(auditHash(row)).toBe(row.hash);
  });

  it('TC-R1-03-51 readLinkedLines reads after a seq, up to a limit, also in a transaction of the caller', async () => {
    await fresh();
    const drive = world.appDb(DRIVE, 1);
    for (let i = 1; i <= 8; i += 1) {
      await withAudit(drive, CTX1, insertApp(`A-${String(i).padStart(4, '0')}`));
    }
    await world.link(DRIVE);
    const lines = await readLinkedLines(drive, 'audit_change', 0, 1000);
    expect(lines.length).toBeGreaterThan(7);
    expect(await readLinkedLines(drive, 'audit_change', 3, 4)).toEqual(lines.slice(3, 7));
    expect(await readLinkedLines(drive, 'audit_change', lines.length, 10)).toEqual([]);
    const events = await readLinkedLines(drive, 'audit_event', 0, 1000);
    expect(events.map((line) => parseAuditLine(line).action)).toContain('application.update');
    expect(events).not.toEqual(lines);
    expect(events.length).toBeGreaterThan(7);
    expect(await readLinkedLines(drive, 'audit_event', 3, 4)).toEqual(events.slice(3, 7));
    expect(await readLinkedLines(drive, 'audit_event', events.length, 10)).toEqual([]);

    const inTrx = await drive.transaction().execute(async (trx) => {
      expect(await zone(trx)).toBe(ZONE);
      const read = await readLinkedLines(trx, 'audit_change', 0, 1000);
      // The setting is local to the transaction of the caller.
      return { read, zone: await zone(trx) };
    });
    expect(inTrx.read).toEqual(lines);
    expect(inTrx.zone).toBe('UTC');
    expect(await zone(drive)).toBe(ZONE);
    for (const line of inTrx.read) {
      const row = parseAuditLine(line);
      expect(auditHash(row)).toBe(row.hash);
    }
  });

  it('TC-R1-03-51 readLinkedLines gives seq order when a late commit makes it differ from id order', async () => {
    await fresh();
    const drive = world.appDb(DRIVE, 3);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    // The late transaction takes an id in each audit table first, and commits last.
    const late = withAudit(drive, CTX1, async (trx) => {
      await insertApp('A-0001')(trx);
      await sql`insert into audit_event (actor_role, action) values (${'system'}, ${'test.late'})`.execute(
        trx,
      );
      inserted();
      await gate;
    });
    await started;
    await withAudit(drive, CTX1, insertApp('A-0002'));
    await world.link(DRIVE);
    release();
    await late;
    await world.link(DRIVE);

    for (const table of ['audit_event', 'audit_change'] as const) {
      const rows = (await readLinkedLines(drive, table, 0, 1000)).map(parseAuditLine);
      expect(
        rows.map((r) => text(r.seq)),
        table,
      ).toEqual(rows.map((_, i) => String(i + 1)));
      const ids = rows.map((r) => BigInt(text(r.id)));
      expect(
        ids.some((id, i) => i > 0 && id < (ids[i - 1] ?? 0n)),
        `${table}: the seq order differs from the id order`,
      ).toBe(true);
      for (const row of rows) expect(auditHash(row), table).toBe(row.hash);
    }
  });

  it('TC-R1-03-105 no login changes or removes an unlinked row; then the link links it', async () => {
    await fresh();
    await world.sqlUser1();
    await withAudit(world.appDb(DRIVE), CTX1, insertApp('A-0001'));
    const { maxSeq: n, lastHash: h } = await head(DRIVE, 'audit_change');
    const recorded = {
      audit_event: await allLines(DRIVE, 'audit_event'),
      audit_change: await allLines(DRIVE, 'audit_change'),
    };
    const unlinked = recorded.audit_change.map(parseAuditLine).filter((r) => r.seq === null);
    // R1-04: the insert of an application gives 2 audit_change rows: application, then
    // summary_outbox. Both are in the chain. Row u is the row of application.
    expect(unlinked.map((r) => r.table_name)).toEqual(['application', 'summary_outbox']);
    const u = unlinked[0] ?? {};
    const id = text(u.id);
    const o = unlinked[1] ?? {};
    const outboxId = text(o.id);

    // The 5 statements of the test case. Each SQL text is a literal (no dynamic SQL).
    const statements = (client: pg.Client): [string, () => Promise<unknown>][] => [
      [
        '(1) update of the link columns',
        () =>
          client.query(
            'update audit_change set seq = $1, prev_hash = $2, hash = $3, linked_at = now() where id = $4',
            [n + 1, h, 'a'.repeat(64), id],
          ),
      ],
      [
        '(2) update of new_row',
        () => client.query("update audit_change set new_row = '{}' where id = $1", [id]),
      ],
      [
        '(3) update of seq',
        () => client.query('update audit_change set seq = $1 where id = $2', [n + 1, id]),
      ],
      ['(4) delete', () => client.query('delete from audit_change where id = $1', [id])],
      ['(5) truncate', () => client.query('truncate audit_change')],
    ];
    const logins: [string, Login, boolean][] = [
      ['prb_app', APP, false],
      ['sql_user_1', SQL_USER_1, false],
      ['prb_migrator', MIGRATOR, false],
      ['prb_migrator as prb_owner', MIGRATOR, true],
    ];
    for (const [name, login, owner] of logins) {
      await withLogin(world, login, DRIVE, async (client) => {
        if (owner) await client.query('set role prb_owner');
        // Each statement alone: its own transaction.
        for (const [statement, run] of statements(client)) {
          const error = (await rejection(run())) as {
            code?: string;
            message?: string;
          };
          expect(error.code, `${name}: ${statement}`).toBe('42501');
          if (owner)
            expect(error.message, `${name}: ${statement}`).toBe('audit_log_is_insert_only');
        }
      });
    }

    expect(await allLines(DRIVE, 'audit_event')).toEqual(recorded.audit_event);
    expect(await allLines(DRIVE, 'audit_change')).toEqual(recorded.audit_change);

    await world.link(DRIVE);
    const after = (await allLines(DRIVE, 'audit_change')).map(parseAuditLine);
    const row = after.find((r) => text(r.id) === id);
    if (row === undefined) throw new Error('row u is missing');
    expect(text(row.seq)).toBe(String(n + 1));
    expect(row.prev_hash).toBe(h);
    expect(row.hash).toMatch(HEX64);
    expect(row.hash).toBe(auditHash(row));
    expect(without(row, LINK_COLUMNS)).toEqual(without(u, LINK_COLUMNS));
    // R1-04: the link also links the row of summary_outbox, after row u.
    const outbox = after.find((r) => text(r.id) === outboxId);
    if (outbox === undefined) throw new Error('the outbox row is missing');
    expect(text(outbox.seq)).toBe(String(n + 2));
    expect(outbox.prev_hash).toBe(row.hash);
    expect(outbox.hash).toBe(auditHash(outbox));
    expect(without(outbox, LINK_COLUMNS)).toEqual(without(o, LINK_COLUMNS));
    expect(after.filter((r) => text(r.id) !== id && text(r.id) !== outboxId)).toEqual(
      recorded.audit_change
        .map(parseAuditLine)
        .filter((r) => text(r.id) !== id && text(r.id) !== outboxId),
    );
  });
});

// Rows as JSON texts. The database hashes each with audit_row_hash; auditHash of the parsed text
// must give the same value. A row with the key operation is an audit_change row.
const SAMPLES = [
  String.raw`{"id": 1, "seq": 2, "txid": 3, "old_value": {"n": [100.50, 1e21, -0, -0.0, 0.1, 9007199254740993, 1.50E+1, 1e-7, 12.340e1, -1.0e-2, 0.0e-3, 123456789e-20, 5e+0, 0E-0, 0e131072, -1e-16383]}, "new_value": 9007199254740993}`,
  String.raw`{"id": 1, "old_value": {"s": "\u0001\u001f\u007f/\u2028\u2029\b\f\n\r\t\"\\ রহিম 😀 é \u00e9 \/"}, "new_value": ["\u0001", "", {}, [], [[]], {"a": {}}, null, true, false], "reason": "ভুল সংশোধন\n\t\"", "device": "Mozilla/5.0 \u007f"}`,
  String.raw`{"old_value": {"😀": 1, "ক": 2, "é": 3, "ab": 4, "z": 5, "zz": 6, "abc": 7, "\ue000a": 14, "\ue000": 15, "\uffff": 8, "\u0001": 9, "": 10, "__proto__": {"x": 1}, "ab\uffff": 11, "aé": 12, "😀a": 13}, "new_value": "text"}`,
  String.raw`{"id": 9223372036854775807, "seq": 1, "operation": "UPDATE", "table_name": "application", "row_key": {"id": 1}, "old_row": {"fee": 100.50, "extra_fields": {"n": 1e21, "m": [1.0, -0.5E-3]}}, "new_row": null, "linked_at": "2026-12-06T04:46:00.5+00:00", "recorded_at": "2026-12-06T04:45:30+00:00", "ip": "2001:db8::1/64"}`,
  String.raw`{}`,
  String.raw`{"operation": null}`,
  String.raw`{"old_value": 1.0, "new_value": -0, "hash": "x", "later_column": [1e21]}`,
];

describe('TC-R1-03-52 (database) auditHash is audit_row_hash', () => {
  it('TC-R1-03-52 (database) the 2 fixed rows give the value of audit_row_hash', async () => {
    await fresh();
    await withAdmin(world, CENTRAL, async (admin) => {
      for (const [table, json, row] of [
        ['audit_event', EVENT_DB_JSON, EVENT_ROW],
        ['audit_change', CHANGE_DB_JSON, CHANGE_ROW],
      ] as const) {
        const result = await admin.query<{ hash: string }>(
          'select audit_row_hash($1, $2::jsonb) as hash',
          [table, json],
        );
        expect(result.rows[0]?.hash, table).toBe(auditHash(row));
      }
    });
  });

  it('TC-R1-03-52 (database) numbers, strings and keys in any JSON form give the value of audit_row_hash', async () => {
    await fresh();
    await withAdmin(world, CENTRAL, async (admin) => {
      for (const sample of SAMPLES) {
        const result = await admin.query<{ hash: string }>(
          "select audit_row_hash(case when $1::jsonb ? 'operation' then 'audit_change' else 'audit_event' end, $1::jsonb) as hash",
          [sample],
        );
        expect(auditHash(parseLossless(sample) as AuditRow), sample).toBe(result.rows[0]?.hash);
      }
    });
  });

  it('TC-R1-03-52 (database) a withAudit event with hard JSON: each linked row has the hash of auditHash', async () => {
    await fresh();
    const drive = world.appDb(DRIVE);
    const heads = {
      audit_event: await head(DRIVE, 'audit_event'),
      audit_change: await head(DRIVE, 'audit_change'),
    };
    const numbers =
      '{"fee": 100.50, "big": 1e21, "zero": -0, "tenth": 0.1, "safe": 9007199254740993, "রহিম": [1.50E+1, 1e-7]}';
    const oldValue = {
      রহিম: 'ভুল সংশোধন',
      '\u0001': '\u0001\u007f/\u2028',
      nested: { a: {}, b: [], c: [[], {}] },
      é: 0.1,
      ab: -0,
      '😀': [1.5, -7, 'x', null, true],
    };
    const newValue = ['ক', { '': null, z: false, aé: 'রহিম' }];
    await withAudit(drive, { ...CTX1, oldValue, newValue }, async (trx) => {
      await sql`insert into application (application_no, name, fee, extra_fields) values (${'A-0001'}, ${'রহিম শেখ'}, ${'100.50'}, ${numbers}::jsonb)`.execute(
        trx,
      );
      // An audit row of prb_app with the numbers as JSON text (withAudit takes JavaScript values).
      await sql`insert into audit_event (actor_role, action, old_value, new_value) values (${'system'}, ${'test.numbers'}, ${numbers}::jsonb, ${'[1e21, -0, 100.50]'}::jsonb)`.execute(
        trx,
      );
    });
    await world.link(DRIVE);

    const events = await readLinkedLines(drive, 'audit_event', heads.audit_event.maxSeq, 100);
    const changes = await readLinkedLines(drive, 'audit_change', heads.audit_change.maxSeq, 100);
    expect(events).toHaveLength(2);
    // R1-04: the insert of an application gives 2 audit_change rows (application and
    // summary_outbox), and both are in the chain.
    expect(changes).toHaveLength(2);
    for (const line of [...events, ...changes]) {
      const row = parseAuditLine(line);
      expect(row.hash, line).toMatch(HEX64);
      expect(auditHash(row), line).toBe(row.hash);
    }
    const all = [...events, ...changes].join('\n');
    for (const part of ['100.50', '9007199254740993', '1000000000000000000000', '\\u0001']) {
      expect(all).toContain(part);
    }
  });
});
