// R1-03 migration 0002, part 3: the link function audit_link and the hash function audit_row_hash.
// The link changes only the link columns of unlinked rows (owner answer Q5). Each statement is a
// literal and each value is a parameter. Each attempt runs in its own transaction (rolled back).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateAllDrives } from '../src/index.js';
import { attempt, type Run } from './support/attempt.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const DRIVE = driveDb('drive_a');
const ZERO_HASH = '0'.repeat(64);
const LINK_KEYS = ['seq', 'prev_hash', 'hash', 'linked_at'];
const REFUSED = 'audit_log_is_insert_only';

type AuditTable = 'audit_event' | 'audit_change';
type Row = Record<string, unknown>;

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// Rows with values in most columns, so that the hash covers them.
const INSERT_EVENT: Run = (c) =>
  c.query(
    "insert into audit_event (request_id, actor_id, actor_role, ip, device, reason, order_no, action, object_type, object_id, old_value, new_value) values ('req-1', 'staff-1', 'prb_admin', '203.0.113.7', 'test agent', 'a reason', 'ORD/1', 'test.link', 'test', '1', '{\"a\": 1}', '{\"a\": 100.50, \"b\": \"x\\ny\"}')",
  );
const INSERT_CHANGE: Run = (c) =>
  c.query(
    "insert into audit_change (request_id, actor_id, actor_role, ip, device, reason, table_name, operation, row_key, old_row, new_row) values ('req-2', 'cand-1', 'candidate', '2001:db8::1', 'test agent', 'অ reason', 't', 'UPDATE', '{\"id\": 1}', '{\"n\": \"old\"}', '{\"n\": \"new\", \"big\": 9007199254740993}')",
  );

async function insertRows(run: Run, count: number): Promise<void> {
  await withLogin(world, APP, DRIVE, async (app) => {
    for (let i = 0; i < count; i += 1) expect((await run(app)).rowCount).toBe(1);
  });
}

// One call of audit_link as prb_app, in its own transaction (read committed by default).
async function link(table: AuditTable): Promise<number> {
  return withLogin(world, APP, DRIVE, async (app) => {
    const result = await app.query<{ n: number }>('select audit_link($1)::int as n', [table]);
    return result.rows[0]?.n ?? -1;
  });
}

interface Recorded {
  event: string[];
  change: string[];
}

// All columns of all rows of both audit tables, read as admin in UTC (to_jsonb(t)::text). The
// built-in to_jsonb: a test file can add a function to_jsonb to schema public.
async function record(): Promise<Recorded> {
  return withAdmin(world, DRIVE, async (admin) => {
    await admin.query("set timezone = 'UTC'");
    const event = await admin.query<{ row: string }>(
      'select pg_catalog.to_jsonb(t)::text as row from audit_event t order by id',
    );
    const change = await admin.query<{ row: string }>(
      'select pg_catalog.to_jsonb(t)::text as row from audit_change t order by id',
    );
    return { event: event.rows.map((r) => r.row), change: change.rows.map((r) => r.row) };
  });
}

interface Hashed {
  row: string;
  expected: string; // audit_row_hash of the row
}

// The rows of one audit table with the hash that audit_row_hash gives for each, as admin in UTC.
async function hashed(table: AuditTable): Promise<Hashed[]> {
  return withAdmin(world, DRIVE, async (admin) => {
    await admin.query("set timezone = 'UTC'");
    const result =
      table === 'audit_event'
        ? await admin.query<Hashed>(
            "select pg_catalog.to_jsonb(t)::text as row, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t order by id",
          )
        : await admin.query<Hashed>(
            "select pg_catalog.to_jsonb(t)::text as row, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t order by id",
          );
    return result.rows;
  });
}

function parse(text: string): Row {
  return JSON.parse(text) as Row;
}

function withoutLink(row: Row): Row {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !LINK_KEYS.includes(key)));
}

// The rows after a link run of `count` rows, compared with the rows before it. `n` is the highest
// seq before the run. A row that was linked before is unchanged. Each row that was not linked has
// the next seq in id order, the hash of the row before as prev_hash, its own hash (audit_row_hash)
// and a linked_at; each other column is unchanged.
function expectLinked(before: string[], after: Hashed[], n: number, count: number): void {
  expect(after.map((r) => parse(r.row).id)).toEqual(before.map((r) => parse(r).id));
  const hashOf = (seq: number): unknown =>
    seq === 0 ? ZERO_HASH : after.map((r) => parse(r.row)).find((r) => r.seq === seq)?.hash;
  let seq = n;
  before.forEach((text, i) => {
    const old = parse(text);
    const current = after[i];
    if (current === undefined) throw new Error(`no row ${String(i)} after the link`);
    const row = parse(current.row);
    if (old.seq !== null) {
      expect(current.row, `linked row ${String(old.id)}`).toBe(text);
      return;
    }
    seq += 1;
    expect(row.seq, `row ${String(old.id)} seq`).toBe(seq);
    expect(row.prev_hash, `row ${String(old.id)} prev_hash`).toBe(hashOf(seq - 1));
    expect(row.hash, `row ${String(old.id)} hash`).toBe(current.expected);
    expect(row.hash, `row ${String(old.id)} hash`).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof row.linked_at, `row ${String(old.id)} linked_at`).toBe('string');
    expect(withoutLink(row), `row ${String(old.id)}`).toEqual(withoutLink(old));
  });
  expect(seq - n).toBe(count);
}

async function maxSeq(table: AuditTable): Promise<number> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ n: number }>(
            'select coalesce(max(seq), 0)::int as n from audit_event',
          )
        : await admin.query<{ n: number }>(
            'select coalesce(max(seq), 0)::int as n from audit_change',
          );
    return result.rows[0]?.n ?? -1;
  });
}

const LINK_CHANGE: Run = (c) => c.query("select audit_link('audit_change')");
const SHADOW_TO_JSONB =
  "create function public.to_jsonb(audit_event) returns jsonb language sql as $$ select '{}'::jsonb $$; create function public.to_jsonb(audit_change) returns jsonb language sql as $$ select '{}'::jsonb $$;";
const READ_COMMITTED = 'audit_link_needs_read_committed';

// The statements of the guard cases, one fixed text for each audit table. `link` sets seq,
// prev_hash and linked_at of row `id`, and `hash` (null: the hash of the new row by
// audit_row_hash).
type Link = (seq: number, prev: string, hash: string | null, id: string) => Run;
interface GuardRuns {
  link: Link;
  linkAndReason: (seq: number, prev: string, id: string) => Run; // a link and a new reason
  reason: (id: string) => Run; // a new reason only
  linkedSame: Run; // a linked row (seq 1): set seq = seq
  linkedReason: Run; // a linked row: a new reason
  linkedRelink: Run; // a linked row: a new linked_at with its new hash
  noTime: (seq: number, prev: string, id: string) => Run; // a link with linked_at null
  noStatementGuard: Run; // the statement guard off (in the rolled-back transaction)
  remove: (id: string) => Run; // delete of one row
  // A link with linked_at = now() + offset, or = the linked_at of the row before + offset.
  linkAt: (seq: number, prev: string, id: string, base: 'now' | 'prev', offset: string) => Run;
}
const GUARD: Record<AuditTable, GuardRuns> = {
  audit_event: {
    link: (seq, prev, hash, id) => (c) =>
      c.query(
        "update audit_event t set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), hash = coalesce($3::text, audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now()))) where id = $4::bigint",
        [seq, prev, hash, id],
      ),
    linkAndReason: (seq, prev, id) => (c) =>
      c.query(
        "update audit_event t set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), reason = 'x', hash = audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now(), 'reason', 'x')) where id = $3::bigint",
        [seq, prev, id],
      ),
    reason: (id) => (c) =>
      c.query("update audit_event set reason = 'x' where id = $1::bigint", [id]),
    linkedSame: (c) => c.query('update audit_event set seq = seq where seq = 1'),
    linkedReason: (c) => c.query("update audit_event set reason = 'x' where seq = 1"),
    linkedRelink: (c) =>
      c.query(
        "update audit_event t set linked_at = now(), hash = audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('linked_at', now())) where seq = 1",
      ),
    noTime: (seq, prev, id) => (c) =>
      c.query(
        "update audit_event t set seq = $1::bigint, prev_hash = $2::text, linked_at = null, hash = audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', null)) where id = $3::bigint",
        [seq, prev, id],
      ),
    noStatementGuard: (c) => c.query('alter table audit_event disable trigger audit_guard_stmt'),
    remove: (id) => (c) => c.query('delete from audit_event where id = $1::bigint', [id]),
    linkAt: (seq, prev, id, base, offset) => (c) =>
      base === 'now'
        ? c.query(
            "update audit_event t set seq = $1::bigint, prev_hash = $2::text, linked_at = now() + $3::interval, hash = audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now() + $3::interval)) where id = $4::bigint",
            [seq, prev, offset, id],
          )
        : c.query(
            "update audit_event t set seq = $1::bigint, prev_hash = $2::text, linked_at = (select p.linked_at from audit_event p where p.seq = $1::bigint - 1) + $3::interval, hash = audit_row_hash('audit_event', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', (select p.linked_at from audit_event p where p.seq = $1::bigint - 1) + $3::interval)) where id = $4::bigint",
            [seq, prev, offset, id],
          ),
  },
  audit_change: {
    link: (seq, prev, hash, id) => (c) =>
      c.query(
        "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), hash = coalesce($3::text, audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now()))) where id = $4::bigint",
        [seq, prev, hash, id],
      ),
    linkAndReason: (seq, prev, id) => (c) =>
      c.query(
        "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), reason = 'x', hash = audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now(), 'reason', 'x')) where id = $3::bigint",
        [seq, prev, id],
      ),
    reason: (id) => (c) =>
      c.query("update audit_change set reason = 'x' where id = $1::bigint", [id]),
    linkedSame: (c) => c.query('update audit_change set seq = seq where seq = 1'),
    linkedReason: (c) => c.query("update audit_change set reason = 'x' where seq = 1"),
    linkedRelink: (c) =>
      c.query(
        "update audit_change t set linked_at = now(), hash = audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('linked_at', now())) where seq = 1",
      ),
    noTime: (seq, prev, id) => (c) =>
      c.query(
        "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = null, hash = audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', null)) where id = $3::bigint",
        [seq, prev, id],
      ),
    noStatementGuard: (c) => c.query('alter table audit_change disable trigger audit_guard_stmt'),
    remove: (id) => (c) => c.query('delete from audit_change where id = $1::bigint', [id]),
    linkAt: (seq, prev, id, base, offset) => (c) =>
      base === 'now'
        ? c.query(
            "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = now() + $3::interval, hash = audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now() + $3::interval)) where id = $4::bigint",
            [seq, prev, offset, id],
          )
        : c.query(
            "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = (select p.linked_at from audit_change p where p.seq = $1::bigint - 1) + $3::interval, hash = audit_row_hash('audit_change', to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', (select p.linked_at from audit_change p where p.seq = $1::bigint - 1) + $3::interval)) where id = $4::bigint",
            [seq, prev, offset, id],
          ),
  },
};

interface NextLink {
  seq: number; // the next seq
  prev: string; // the hash of the last linked row
  id: string; // the first unlinked row
  lastId: string; // the last linked row
  lastPrev: string; // the prev_hash of the last linked row
}

// The values of a correct link of the first unlinked row, and of the last linked row. Read as
// admin.
async function nextLink(table: AuditTable): Promise<NextLink> {
  const n = await maxSeq(table);
  const rows = (await record())[table === 'audit_event' ? 'event' : 'change'].map(parse);
  const last = rows.find((r) => r.seq === n);
  const first = rows.find((r) => r.seq === null);
  if (first === undefined || last === undefined) throw new Error('bad guard state');
  if (typeof last.hash !== 'string' || typeof last.prev_hash !== 'string') {
    throw new Error('bad guard state');
  }
  return {
    seq: n + 1,
    prev: last.hash,
    id: String(first.id),
    lastId: String(last.id),
    lastPrev: last.prev_hash,
  };
}

// State A of the test cases: drive_a with all files, then a link run, so that no audit row is
// unlinked. The creation of a drive writes audit_change rows (the data triggers).
async function stateA(): Promise<void> {
  await world.drives('drive_a');
  await link('audit_event');
  await link('audit_change');
}

describe('the link function of the audit tables (migration 0002)', () => {
  it('TC-R1-03-106 audit_link changes only the link columns of unlinked rows', async () => {
    await stateA();
    const base = await maxSeq('audit_change');
    await insertRows(INSERT_EVENT, 2);
    await insertRows(INSERT_CHANGE, 2);
    expect(await link('audit_change')).toBe(2);
    const n = await maxSeq('audit_change');
    expect(n).toBe(base + 2);
    await insertRows(INSERT_CHANGE, 3);
    const before = await record();
    expect(before.change.map(parse).filter((r) => r.seq === null)).toHaveLength(3);

    expect(await link('audit_change')).toBe(3);
    const linked = await record();
    expect(linked.event).toEqual(before.event);
    expectLinked(before.change, await hashed('audit_change'), n, 3);

    // Each bad argument: 22023 not_an_audit_table, and no row changes.
    await withLogin(world, APP, DRIVE, async (app) => {
      for (const arg of [
        'application',
        'audit_change; truncate audit_event',
        'Audit_Change',
        '',
        null,
      ]) {
        const outcome = await attempt(app, (c) => c.query('select audit_link($1)', [arg]));
        expect({ code: outcome.code, message: outcome.message }, String(arg)).toEqual({
          code: '22023',
          message: 'not_an_audit_table',
        });
      }
    });
    expect(await record()).toEqual(linked);

    // prb_app can call it, prb_read cannot; the caller gives the table name only.
    await withAdmin(world, DRIVE, async (admin) => {
      const rights = await admin.query<{ app: boolean; read: boolean }>(
        "select has_function_privilege('prb_app', 'audit_link(text)', 'EXECUTE') as app, has_function_privilege('prb_read', 'audit_link(text)', 'EXECUTE') as read",
      );
      expect(rights.rows).toEqual([{ app: true, read: false }]);
      const args = await admin.query<{ pronargs: number }>(
        "select pronargs from pg_proc where proname = 'audit_link'",
      );
      expect(args.rows).toEqual([{ pronargs: 1 }]);
    });

    // A second call with no new row links nothing.
    expect(await link('audit_change')).toBe(0);
    expect(await record()).toEqual(linked);

    // In a repeatable read transaction: 25001, and no row is linked.
    await insertRows(INSERT_CHANGE, 1);
    const one = await record();
    await withLogin(world, APP, DRIVE, async (app) => {
      const outcome = await attempt(app, LINK_CHANGE, [
        (c) => c.query('set transaction isolation level repeatable read'),
      ]);
      expect({ code: outcome.code, message: outcome.message }).toEqual({
        code: '25001',
        message: READ_COMMITTED,
      });
    });
    expect(await record()).toEqual(one);
  });

  it('TC-R1-03-106 guard refuses each other update of an audit row, also with the link setting on', async () => {
    await stateA();
    for (const table of ['audit_event', 'audit_change'] as const) {
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 2);
      expect(await link(table)).toBe(2);
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 2);
    }
    const before = await record();

    const linkOn: Run = (c) => c.query("set local prb.audit_link = 'on'");
    const utc: Run = (c) => c.query("set local timezone = 'UTC'");
    const asOwner: Run = (c) => c.query('set local role prb_owner');

    for (const table of ['audit_event', 'audit_change'] as const) {
      const sql = GUARD[table];
      const good = await nextLink(table);
      // [label, statement]. Each differs from a correct link in one point.
      const bad: [string, Run][] = [
        ['(a) a new reason of an unlinked row', sql.reason(good.id)],
        ['(a) a correct link and a new reason', sql.linkAndReason(good.seq, good.prev, good.id)],
        ['(b) a wrong seq (one too high)', sql.link(good.seq + 1, good.prev, null, good.id)],
        ['(b) a wrong seq (an existing seq)', sql.link(good.seq - 1, good.prev, null, good.id)],
        [
          '(b) a wrong seq (an existing seq, with the prev_hash of that seq)',
          sql.link(good.seq - 1, good.lastPrev, null, good.id),
        ],
        ['(b) a wrong seq (1 again)', sql.link(1, ZERO_HASH, null, good.id)],
        ['(c) a wrong prev_hash', sql.link(good.seq, 'f'.repeat(64), null, good.id)],
        ['(d) a wrong hash', sql.link(good.seq, good.prev, 'a'.repeat(64), good.id)],
        ['(e) a linked row: set seq = seq', sql.linkedSame],
        ['(e) a linked row: a new reason', sql.linkedReason],
        ['(e) a linked row: a new linked_at and hash', sql.linkedRelink],
        [
          '(e) the last linked row: a correct link to the next seq',
          sql.link(good.seq, good.prev, null, good.lastId),
        ],
        ['(f) a link with linked_at null', sql.noTime(good.seq, good.prev, good.id)],
        ['delete of an unlinked row', sql.remove(good.id)],
      ];
      const correct = sql.link(good.seq, good.prev, null, good.id);

      await withLogin(world, APP, DRIVE, async (app) => {
        for (const [label, run] of [...bad, ['the correct link', correct] as [string, Run]]) {
          const outcome = await attempt(app, run, [linkOn, utc]);
          expect(outcome.code, `${table} prb_app: ${label}`).toBe('42501');
        }
      });
      await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
        for (const [label, run] of bad) {
          const outcome = await attempt(migrator, run, [asOwner, linkOn, utc]);
          expect(
            { code: outcome.code, message: outcome.message },
            `${table} prb_owner: ${label}`,
          ).toEqual({ code: '42501', message: REFUSED });
        }
        // Without the link setting, the correct link is refused too: by the statement guard,
        // and also by the row guard alone.
        const off = await attempt(migrator, correct, [asOwner, utc]);
        expect(off.code, `${table} prb_owner: correct link, setting off`).toBe('42501');
        const rowOnly = await attempt(migrator, correct, [asOwner, utc, sql.noStatementGuard]);
        expect(
          { code: rowOnly.code, message: rowOnly.message },
          `${table} prb_owner: correct link, setting off, no statement guard`,
        ).toEqual({ code: '42501', message: REFUSED });
        // Each refusal above comes from its one wrong value: the correct link is accepted.
        const ok = await attempt(migrator, correct, [asOwner, linkOn, utc]);
        expect(
          { code: ok.code, message: ok.message },
          `${table} prb_owner: the correct link`,
        ).toEqual({ code: 'none', message: undefined });
      });
    }
    expect(await record()).toEqual(before);
  });

  it('TC-R1-03-114 audit_link runs only in a read committed transaction', async () => {
    await stateA();
    const base = await maxSeq('audit_change');
    await insertRows(INSERT_EVENT, 1);
    await insertRows(INSERT_CHANGE, 1);
    expect(await link('audit_change')).toBe(1);
    await insertRows(INSERT_CHANGE, 2);
    const n = await maxSeq('audit_change');
    expect(n).toBe(base + 1);
    const before = await record();

    await withLogin(world, APP, DRIVE, async (app) => {
      const levels: [string, Run][] = [
        ['repeatable read', (c) => c.query('set transaction isolation level repeatable read')],
        ['serializable', (c) => c.query('set transaction isolation level serializable')],
      ];
      for (const [level, setLevel] of levels) {
        const outcome = await attempt(app, LINK_CHANGE, [setLevel]);
        expect({ code: outcome.code, message: outcome.message }, level).toEqual({
          code: '25001',
          message: READ_COMMITTED,
        });
      }
    });
    expect(await record()).toEqual(before);

    // A new transaction with the default isolation level.
    await withLogin(world, APP, DRIVE, async (app: pg.Client) => {
      await app.query('begin');
      try {
        const level = await app.query<{ transaction_isolation: string }>(
          'show transaction_isolation',
        );
        expect(level.rows).toEqual([{ transaction_isolation: 'read committed' }]);
        const result = await app.query<{ n: number }>(
          "select audit_link('audit_change')::int as n",
        );
        expect(result.rows).toEqual([{ n: 2 }]);
        await app.query('commit');
      } catch (error) {
        await app.query('rollback');
        throw error;
      }
    });
    expect((await record()).event).toEqual(before.event);
    expectLinked(before.change, await hashed('audit_change'), n, 2);
  });

  // Finding O1: a function of schema public with the name of a built-in function and the row type
  // as argument type is a closer match than pg_catalog.to_jsonb(anyelement).
  it('TC-R1-03-106 a function to_jsonb of schema public changes neither the link nor the row guard', async () => {
    await stateA();
    const dir = await testFolder('drive', { '9212_test_shadow_to_jsonb': SHADOW_TO_JSONB });
    expect(await migrateAllDrives({ url: world.migratorUrl, migrationsDir: dir })).toMatchObject({
      status: 'ok',
    });

    for (const table of ['audit_event', 'audit_change'] as const) {
      const n = await maxSeq(table);
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 2);
      const before = (await record())[table === 'audit_event' ? 'event' : 'change'];
      const count = before.map(parse).filter((r) => r.seq === null).length;
      expect(await link(table)).toBe(count);
      expectLinked(before, await hashed(table), n, count);
    }

    // A link that also changes table_name: with the hash of '{}' (the result of the function of
    // the test file), and with the hash of the changed row.
    await insertRows(INSERT_CHANGE, 1);
    const good = await nextLink('audit_change');
    const before = await record();
    const linkOn: Run = (c) => c.query("set local prb.audit_link = 'on'");
    const utc: Run = (c) => c.query("set local timezone = 'UTC'");
    const asOwner: Run = (c) => c.query('set local role prb_owner');
    const forged: [string, Run][] = [
      [
        'the hash of {}',
        (c) =>
          c.query(
            "update audit_change set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), table_name = 'forged', hash = audit_row_hash('audit_change', '{}'::jsonb) where id = $3::bigint",
            [good.seq, good.prev, good.id],
          ),
      ],
      [
        'the hash of the changed row',
        (c) =>
          c.query(
            "update audit_change t set seq = $1::bigint, prev_hash = $2::text, linked_at = now(), table_name = 'forged', hash = audit_row_hash('audit_change', pg_catalog.to_jsonb(t) || jsonb_build_object('seq', $1::bigint, 'prev_hash', $2::text, 'linked_at', now(), 'table_name', 'forged')) where id = $3::bigint",
            [good.seq, good.prev, good.id],
          ),
      ],
    ];
    await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
      for (const [label, run] of forged) {
        const outcome = await attempt(migrator, run, [asOwner, linkOn, utc]);
        expect({ code: outcome.code, message: outcome.message }, label).toEqual({
          code: '42501',
          message: REFUSED,
        });
      }
    });
    expect(await record()).toEqual(before);
  });

  // Regression test of commit a2ac73c: TG_TABLE_NAME has type name, so for
  // audit_row_hash(TG_TABLE_NAME, ...) a function audit_row_hash(name, jsonb) of schema public is
  // a closer match than the text function. This one gives the hash of the new row as it is, so
  // each hash would pass. The guard calls audit_row_hash(TG_TABLE_NAME::text, ...).
  it('TC-R1-03-106 (public overload) a function audit_row_hash(name, jsonb) of schema public does not change the row guard', async () => {
    await stateA();
    for (const table of ['audit_event', 'audit_change'] as const) {
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 1);
      expect(await link(table)).toBe(1);
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 1);
    }
    const before = await record();
    const linkOn: Run = (c) => c.query("set local prb.audit_link = 'on'");
    const utc: Run = (c) => c.query("set local timezone = 'UTC'");

    await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
      await migrator.query('set role prb_owner');
      await migrator.query(
        "create function public.audit_row_hash(p_table name, p_row jsonb) returns text language sql immutable as $$ select p_row ->> 'hash' $$",
      );
      try {
        for (const table of ['audit_event', 'audit_change'] as const) {
          const sql = GUARD[table];
          const good = await nextLink(table);
          const forged = await attempt(
            migrator,
            sql.link(good.seq, good.prev, 'a'.repeat(64), good.id),
            [linkOn, utc],
          );
          expect({ code: forged.code, message: forged.message }, `${table}: a wrong hash`).toEqual({
            code: '42501',
            message: REFUSED,
          });
          const ok = await attempt(migrator, sql.link(good.seq, good.prev, null, good.id), [
            linkOn,
            utc,
          ]);
          expect({ code: ok.code, message: ok.message }, `${table}: the correct link`).toEqual({
            code: 'none',
            message: undefined,
          });
        }
      } finally {
        await migrator.query('drop function public.audit_row_hash(name, jsonb)');
        await migrator.query('reset role');
      }
    });
    expect(await record()).toEqual(before);
  });

  // Finding C1 (a): a link with a linked_at far in the future would stop the daily copy of each
  // later row. The guard accepts a linked_at from the linked_at of the row before up to 5 minutes
  // after the clock of the database.
  it('TC-R1-03-106 (linked_at) the guard refuses a linked_at in the future or before the row before', async () => {
    await stateA();
    // Each table: 1 linked row (the row before) and 1 unlinked row.
    for (const table of ['audit_event', 'audit_change'] as const) {
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 1);
      expect(await link(table)).toBe(1);
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 1);
    }
    const before = await record();
    const linkOn: Run = (c) => c.query("set local prb.audit_link = 'on'");
    const utc: Run = (c) => c.query("set local timezone = 'UTC'");
    const asOwner: Run = (c) => c.query('set local role prb_owner');

    for (const table of ['audit_event', 'audit_change'] as const) {
      const sql = GUARD[table];
      const good = await nextLink(table);
      const at = (base: 'now' | 'prev', offset: string): Run =>
        sql.linkAt(good.seq, good.prev, good.id, base, offset);
      // [label, statement, refused]
      const cases: [string, Run, boolean][] = [
        ['a linked_at 1 hour in the future', at('now', '1 hour'), true],
        ['a linked_at 10 minutes in the future', at('now', '10 minutes'), true],
        ['a linked_at 1 second before the row before', at('prev', '-1 second'), true],
        ['a linked_at 1 day before the row before', at('prev', '-1 day'), true],
        ['a linked_at 4 minutes in the future', at('now', '4 minutes'), false],
        ['a linked_at equal to the row before', at('prev', '0 seconds'), false],
      ];
      await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
        for (const [label, run, refused] of cases) {
          const outcome = await attempt(migrator, run, [asOwner, linkOn, utc]);
          expect(
            { code: outcome.code, message: outcome.message },
            `${table} prb_owner: ${label}`,
          ).toEqual(
            refused ? { code: '42501', message: REFUSED } : { code: 'none', message: undefined },
          );
        }
      });
    }
    expect(await record()).toEqual(before);
  });

  // Finding C1 (a): when the linked_at of the last linked row is after the clock (a clock that
  // moved back, or a change with the guard off), audit_link still links, and no linked_at goes
  // back.
  it('TC-R1-03-106 (clock back) audit_link links after a last linked_at in the future and never goes back', async () => {
    await stateA();
    for (const table of ['audit_event', 'audit_change'] as const) {
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 1);
      expect(await link(table)).toBe(1);
      const n = await maxSeq(table);
      await withAdmin(world, DRIVE, async (admin) => {
        await admin.query('set session_replication_role = replica');
        const changed =
          table === 'audit_event'
            ? await admin.query(
                "update audit_event set linked_at = pg_catalog.clock_timestamp() + interval '2 minutes' where seq = $1",
                [n],
              )
            : await admin.query(
                "update audit_change set linked_at = pg_catalog.clock_timestamp() + interval '2 minutes' where seq = $1",
                [n],
              );
        expect(changed.rowCount).toBe(1);
      });
      await insertRows(table === 'audit_event' ? INSERT_EVENT : INSERT_CHANGE, 2);

      expect(await link(table)).toBe(2);

      const later = await withAdmin(world, DRIVE, async (admin) => {
        const result =
          table === 'audit_event'
            ? await admin.query<{ seq: number; later: boolean }>(
                'select t.seq::int as seq, t.linked_at >= (select p.linked_at from audit_event p where p.seq = $1) as later from audit_event t where t.seq > $1 order by t.seq',
                [n],
              )
            : await admin.query<{ seq: number; later: boolean }>(
                'select t.seq::int as seq, t.linked_at >= (select p.linked_at from audit_change p where p.seq = $1) as later from audit_change t where t.seq > $1 order by t.seq',
                [n],
              );
        return result.rows;
      });
      expect(later, table).toEqual([
        { seq: n + 1, later: true },
        { seq: n + 2, later: true },
      ]);
    }
  });
});
