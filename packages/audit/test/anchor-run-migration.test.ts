// R1-65 and R1-43: the central migration 0029 adds the table audit_anchor_run (the result of each
// run of the hourly anchor job) and the column audit_chain_check.first_checked_seq (the first seq
// of a windowed chain check). prb_app can only read and add run rows; prb_read has no right. The
// rows and the applied files that exist do not change.
import { readdirSync } from 'node:fs';
import { migrateCentral } from '@prb/db';
import {
  APP,
  sqlState,
  startAuditWorld,
  testFolder,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { sql } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAudit, type AuditContext } from '../src/index.js';
import { CENTRAL, emptyAuditTables } from './support/audit-reset.js';
import { R1, l0SeedRows, runRows, seedRun } from './support/run-world.js';

const NEW_FILE = '0029_audit_anchor_run';
const RUN_CTX: AuditContext = {
  actorId: 'audit-anchor',
  actorRole: 'system',
  action: 'audit.anchor_run',
  ip: null,
};
const CHECK_CTX: AuditContext = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
};

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

type Row = Record<string, unknown>;

async function rights(role: string, table: string): Promise<Record<string, boolean | undefined>> {
  return withAdmin(world, CENTRAL, async (c) => {
    const found: Record<string, boolean | undefined> = {};
    for (const right of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      const r = await c.query<{ ok: boolean }>('select has_table_privilege($1, $2, $3) as ok', [
        role,
        `public.${table}`,
        right,
      ]);
      found[right] = r.rows[0]?.ok;
    }
    return found;
  });
}

const NO_RIGHT = { SELECT: false, INSERT: false, UPDATE: false, DELETE: false, TRUNCATE: false };
const READ_ADD = { SELECT: true, INSERT: true, UPDATE: false, DELETE: false, TRUNCATE: false };

function insertRun(values: {
  database: string | null;
  table: string | null;
  status: string;
}): Promise<unknown> {
  return withAudit(world.appDb(CENTRAL), RUN_CTX, (trx) =>
    sql`insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status)
      values (gen_random_uuid(), ${R1}::timestamptz, ${values.database}, ${values.table},
        ${values.status})`.execute(trx),
  );
}

async function lastChangeId(): Promise<number> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<{ id: number }>(
      'select coalesce(max(id), 0)::int as id from audit_change',
    );
    return r.rows[0]?.id ?? 0;
  });
}

async function changesAfter(id: number): Promise<Row[]> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<Row>(
      'select table_name, operation from audit_change where id > $1 order by id',
      [id],
    );
    return r.rows;
  });
}

describe('migration 0029_audit_anchor_run', () => {
  it('TC-R1-65-12 prb_app can only read and add run rows', async () => {
    await world.stateA();
    await emptyAuditTables(world);
    await seedRun(world, l0SeedRows());
    const seeded = await runRows(world);
    expect(seeded).toHaveLength(6);

    await withLogin(world, APP, CENTRAL, async (app: pg.Client) => {
      // (a), (b), (c)
      expect(await sqlState(app.query('update audit_anchor_run set last_seq = 99'))).toBe('42501');
      expect(await sqlState(app.query('delete from audit_anchor_run'))).toBe('42501');
      expect(await sqlState(app.query('truncate audit_anchor_run'))).toBe('42501');
      // (g)
      const read = await app.query('select * from audit_anchor_run');
      expect(read.rows).toHaveLength(6);
    });
    // (d), (e), (f)
    expect(
      await sqlState(insertRun({ database: CENTRAL, table: 'audit_event', status: 'x' })),
    ).toBe('23514');
    expect(
      await sqlState(insertRun({ database: null, table: 'audit_event', status: 'anchored' })),
    ).toBe('23514');
    expect(
      await sqlState(insertRun({ database: null, table: 'other', status: 'run_failed' })),
    ).toBe('23514');
    expect(await runRows(world)).toEqual(seeded);

    // The delete guard of the other central data tables.
    await withAdmin(world, CENTRAL, async (admin) => {
      const error = (await admin.query('delete from audit_anchor_run').then(
        () => undefined,
        (e: unknown) => e,
      )) as pg.DatabaseError | undefined;
      expect(error?.code).toBe('42501');
      expect(error?.message).toBe('audit_delete_context_missing');
    });
    expect(await runRows(world)).toEqual(seeded);

    expect(await rights('prb_app', 'audit_anchor_run')).toEqual(READ_ADD);
    expect(await rights('prb_read', 'audit_anchor_run')).toEqual(NO_RIGHT);
    const problems = await withAdmin(world, CENTRAL, (c) =>
      c.query('select * from audit_trigger_problems()'),
    );
    expect(problems.rows).toEqual([]);
  });

  it('TC-R1-43-26 the migration 0029 adds first_checked_seq and keeps the rows', async () => {
    await world.stateP();
    const names = readdirSync(new URL('../../db/migrations/central/', import.meta.url))
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(0, -'.sql'.length))
      .sort();
    const before = names.filter((name) => name < NEW_FILE);
    // 0029 and the later migrations (R1-93: 0030).
    const fromNew = names.filter((name) => name >= NEW_FILE);
    const folder = await testFolder('central', {}, undefined, { only: before });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: folder });

    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        "insert into audit_chain_check (database_name, table_name, status, reason) values ('prb_central', 'audit_event', 'ok', null), ('prb_central', 'audit_event', 'broken', 'hash_mismatch'), ('prb_central', 'audit_event', 'broken', 'anchor_mismatch')",
      );
    });
    const checkRows = (): Promise<Row[]> =>
      withAdmin(world, CENTRAL, async (c) => {
        const r = await c.query<Row>(
          'select pg_catalog.to_jsonb(c)::text as row from audit_chain_check c order by id',
        );
        return r.rows;
      });
    const history = (): Promise<Row[]> =>
      withAdmin(world, CENTRAL, async (c) => {
        const r = await c.query<Row>(
          'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"',
        );
        return r.rows;
      });
    const checksBefore = await checkRows();
    const historyBefore = await history();
    expect(checksBefore).toHaveLength(3);

    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: fromNew });
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });

    const historyAfter = await history();
    expect(historyAfter.filter((row) => !fromNew.includes(String(row.name)))).toEqual(
      historyBefore,
    );
    const checksAfter = await withAdmin(world, CENTRAL, async (c) => {
      const r = await c.query<Row>(
        "select (pg_catalog.to_jsonb(c) - 'first_checked_seq')::text as row, first_checked_seq from audit_chain_check c order by id",
      );
      return r.rows;
    });
    expect(checksAfter).toEqual(checksBefore.map((row) => ({ ...row, first_checked_seq: null })));

    for (const first of ['9223372036854775807', null]) {
      const id = await lastChangeId();
      await withAudit(world.appDb(CENTRAL), CHECK_CTX, (trx) =>
        sql`insert into public.audit_chain_check (database_name, table_name, status,
            checked_rows, last_seq, first_broken_seq, reason, first_checked_seq)
          values ('prb_central', 'audit_event', 'ok', 0, null, null, null,
            ${first}::bigint)`.execute(trx),
      );
      expect(await changesAfter(id)).toEqual([
        { table_name: 'audit_chain_check', operation: 'INSERT' },
      ]);
    }
    const stored = await withAdmin(world, CENTRAL, (c) =>
      c.query<{ first: string | null }>(
        'select first_checked_seq::text as first from audit_chain_check order by id desc limit 2',
      ),
    );
    expect(stored.rows.map((row) => row.first)).toEqual([null, '9223372036854775807']);

    expect(await rights('prb_app', 'audit_chain_check')).toEqual(READ_ADD);
    expect(await rights('prb_read', 'audit_chain_check')).toEqual(NO_RIGHT);
  });
});
