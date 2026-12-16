// R1-56 central migration 0023_drive_config_withdraw: the state `withdrawn` of a publish row, the
// columns withdrawn_by, withdrawn_at and withdrawal_reason, their checks, the foreign key, and the
// column rights of prb_app. A withdrawn row is not in progress (the unique index of 0012 does not
// change). A direct SQL change by the superuser is audited (Review Focus line 3).
//
// 1 world for the file, in the state G2 of the test-case file in table form: kp_cons_2024 version 1
// `published`, version 2 `approved` (prepared by SA1, decided by SA2), version 3 recorded with no
// publish row; and wbp_si_2024 version 1 brought to `withdrawn` in table form as prb_app (edit E5).
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import {
  APP,
  CENTRAL,
  chainProblems,
  inTx,
  insertStaff,
  refusedIn,
  sha256,
  type Run,
} from './support/publish-rows.js';
import { startWorld, type World } from './support/world.js';

const DRIVE = 'kp_cons_2024';
const OTHER = 'wbp_si_2024';
const NO_STAFF = '00000000-0000-4000-8000-000000000000';

let world: World;
let sa1: string;
let sa2: string;

function contentOf(code: string, version: number): string {
  return `{"driveCode":"${code}","version":${String(version)}}`;
}

function withCentral<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, fn);
}

function asApp<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, APP, CENTRAL, fn);
}

function insertVersion(client: pg.Client, code: string, version: number): Promise<unknown> {
  const content = contentOf(code, version);
  return client.query(
    'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
    [code, version, sha256(content), content, `${code}.v${String(version)}`],
  );
}

function insertPrepared(client: pg.Client, code: string, version: number): Promise<unknown> {
  return client.query(
    "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ($1, $2, 'prepared', $3, $4, now())",
    [code, version, sha256(contentOf(code, version)), sa1],
  );
}

// The state of each publish row, in drive and version order.
async function publishStates(): Promise<[string, number, string][]> {
  return withCentral(async (client) => {
    const result = await client.query<{ drive_code: string; version: number; state: string }>(
      'select drive_code, version, state from drive_config_publish order by drive_code collate "C", version',
    );
    return result.rows.map((r) => [r.drive_code, r.version, r.state]);
  });
}

beforeAll(async () => {
  world = await startWorld();
  await world.drives(DRIVE, OTHER);
  sa1 = randomUUID();
  sa2 = randomUUID();
  // G2 in table form, written by the superuser with the audit context.
  await withCentral((client) =>
    inTx(
      client,
      async (c) => {
        await insertStaff(c, sa1, 'sa1@prb.example.test', 'RINA DAS');
        await insertStaff(c, sa2, 'sa2@prb.example.test', 'TAPAS GHOSH');
        for (const version of [1, 2, 3]) await insertVersion(c, DRIVE, version);
        await insertVersion(c, OTHER, 1);
        await c.query(
          "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at, live_at) values ($1, 1, 'published', $2, $3, now(), $4, now(), $3, now(), now())",
          [DRIVE, sha256(contentOf(DRIVE, 1)), sa1, sa2],
        );
        await c.query(
          "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at) values ($1, 2, 'approved', $2, $3, now(), $4, now())",
          [DRIVE, sha256(contentOf(DRIVE, 2)), sa1, sa2],
        );
      },
      { commit: true },
    ),
  );
  // wbp_si_2024 version 1: prepared, approved and withdrawn as prb_app (edit E5).
  await asApp((app) =>
    inTx(
      app,
      async (c) => {
        await insertPrepared(c, OTHER, 1);
        await c.query(
          "update drive_config_publish set state = 'approved', decided_by = $2, decided_at = now() where drive_code = $1 and version = 1",
          [OTHER, sa2],
        );
        await c.query(
          "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'The order is cancelled' where drive_code = $1 and version = 1",
          [OTHER, sa2],
        );
      },
      { commit: true },
    ),
  );
});

afterAll(async () => {
  await world.stop();
});

describe('R1-56 the state withdrawn of drive_config_publish', () => {
  it('TC-R1-56-11 the migration 0023: checks, rights, index, and direct SQL is audited (Review Focus line 3)', async () => {
    expect(await publishStates()).toEqual([
      [DRIVE, 1, 'published'],
      [DRIVE, 2, 'approved'],
      [OTHER, 1, 'withdrawn'],
    ]);

    await asApp(async (app) => {
      const checks: [string, Run, string, string | null][] = [
        [
          '(a) withdrawn with the 3 columns null',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'withdrawn' where drive_code = $1 and version = 2",
              [DRIVE],
            ),
          '23514',
          'drive_config_publish_withdrawn',
        ],
        [
          '(b) the 3 columns set in the state approved',
          (c) =>
            c.query(
              "update drive_config_publish set withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'Order 7/2026' where drive_code = $1 and version = 2",
              [DRIVE, sa1],
            ),
          '23514',
          'drive_config_publish_withdrawn',
        ],
        [
          '(c) an empty reason',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = '' where drive_code = $1 and version = 2",
              [DRIVE, sa1],
            ),
          '23514',
          'drive_config_publish_withdrawal_reason_check',
        ],
        [
          '(d) a reason of 1001 characters',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = repeat('x', 1001) where drive_code = $1 and version = 2",
              [DRIVE, sa1],
            ),
          '23514',
          'drive_config_publish_withdrawal_reason_check',
        ],
        [
          '(e) withdrawn_by is not a staff account',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'x' where drive_code = $1 and version = 2",
              [DRIVE, NO_STAFF],
            ),
          '23503',
          'drive_config_publish_withdrawn_by_fkey',
        ],
        ['(g) delete', (c) => c.query('delete from drive_config_publish'), '42501', null],
        ['(g) truncate', (c) => c.query('truncate drive_config_publish'), '42501', null],
      ];
      for (const [label, statement, code, constraint] of checks) {
        const refused = await refusedIn(app, statement);
        expect(refused.code, label).toBe(code);
        if (constraint !== null) expect(refused.constraint, label).toBe(constraint);
      }

      // (d) 1000 Bengali characters are accepted (rolled back).
      const accepted = await inTx(app, (c) =>
        c.query(
          "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = repeat('ক', 1000) where drive_code = $1 and version = 2",
          [DRIVE, sa1],
        ),
      );
      expect(accepted.rowCount).toBe(1);
    });

    await withCentral(async (client) => {
      // (f) the UPDATE column rights of prb_app.
      const rights = await client.query<{ column_name: string }>(
        "select column_name from information_schema.column_privileges where grantee = 'prb_app' and privilege_type = 'UPDATE' and table_schema = 'public' and table_name = 'drive_config_publish' order by column_name collate \"C\"",
      );
      expect(rights.rows.map((r) => r.column_name)).toEqual([
        'content_hash',
        'decided_at',
        'decided_by',
        'live_at',
        'prepared_at',
        'prepared_by',
        'published_at',
        'published_by',
        'refusal_reason',
        'state',
        'superseded_at',
        'withdrawal_reason',
        'withdrawn_at',
        'withdrawn_by',
      ]);

      // (h) prb_read cannot read the table.
      const read = await refusedIn(client, (c) => c.query('select 1 from drive_config_publish'), {
        role: 'prb_read',
      });
      expect(read.code).toBe('42501');

      // (k) an unknown state, also for the superuser.
      const unknown = await refusedIn(client, (c) =>
        c.query(
          "update drive_config_publish set state = 'cancelled' where drive_code = $1 and version = 2",
          [DRIVE],
        ),
      );
      expect(unknown.code).toBe('23514');
      expect(unknown.constraint).toBe('drive_config_publish_state_check');

      const definition = await client.query<{ def: string }>(
        "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'drive_config_publish_state_check'",
      );
      const states = [...(definition.rows[0]?.def ?? '').matchAll(/'([a-z_]+)'::text/g)].map(
        (m) => m[1],
      );
      expect(states).toEqual([
        'prepared',
        'approved',
        'refused',
        'awaiting_recheck',
        'recheck_refused',
        'published',
        'superseded',
        'withdrawn',
      ]);

      const owner = await client.query<{ tableowner: string }>(
        "select tableowner from pg_tables where schemaname = 'public' and tablename = 'drive_config_publish'",
      );
      expect(owner.rows.map((r) => r.tableowner)).toEqual(['prb_owner']);
    });

    // (i) a direct SQL change by the superuser is audited.
    const superuser = decodeURIComponent(new URL(world.adminUrl).username);
    const before = await withCentral(async (client) => {
      const result = await client.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from audit_change',
      );
      return result.rows[0]?.id ?? '0';
    });
    const updated = await withCentral((client) =>
      inTx(
        client,
        (c) =>
          c.query(
            "update drive_config_publish set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawal_reason = 'sql' where drive_code = $1 and version = 2",
            [DRIVE, sa1],
          ),
        { commit: true },
      ),
    );
    expect(updated.rowCount).toBe(1);

    const changes = await withCentral(async (client) => {
      const result = await client.query<{
        table_name: string;
        operation: string;
        db_user: string;
        old_state: string | null;
        new_state: string | null;
        withdrawn_by: string | null;
        has_withdrawn_at: boolean;
        withdrawal_reason: string | null;
      }>(
        "select table_name, operation, db_user, old_row ->> 'state' as old_state, new_row ->> 'state' as new_state, new_row ->> 'withdrawn_by' as withdrawn_by, (new_row ->> 'withdrawn_at') is not null as has_withdrawn_at, new_row ->> 'withdrawal_reason' as withdrawal_reason from audit_change where id > $1::bigint order by id",
        [before],
      );
      return result.rows;
    });
    expect(changes).toEqual([
      {
        table_name: 'drive_config_publish',
        operation: 'UPDATE',
        db_user: superuser,
        old_state: 'approved',
        new_state: 'withdrawn',
        withdrawn_by: sa1,
        has_withdrawn_at: true,
        withdrawal_reason: 'sql',
      },
    ]);
    expect(await chainProblems(world)).toEqual({ audit_event: 0, audit_change: 0 });

    // (j) a withdrawn row is not in progress: a new prepared row of the drive is accepted.
    const inserted = await withCentral((client) =>
      inTx(client, (c) => insertPrepared(c, DRIVE, 3)),
    );
    expect((inserted as pg.QueryResult).rowCount).toBe(1);
    expect(await publishStates()).toEqual([
      [DRIVE, 1, 'published'],
      [DRIVE, 2, 'withdrawn'],
      [OTHER, 1, 'withdrawn'],
    ]);
  });
});
