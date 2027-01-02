// R1-04 migration 0003, drive part 1: the new columns of application and the table summary_outbox.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DriveDatabase } from '../src/schema.js';
import { inCandidateActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { describeSchema } from './support/schema-description.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
] as const;

const OUTBOX_COLUMNS: [string, string, boolean][] = [
  ['id', 'bigint', false],
  ['application_id', 'bigint', false],
  ['version', 'bigint', false],
  ['payload', 'jsonb', false],
  ['created_at', 'timestamp with time zone', false],
  ['processed_at', 'timestamp with time zone', true],
];

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function withDrive<T>(code: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, driveDb(code), fn);
}

// A valid payload of the version and the application.
function payload(applicationId: number, version: number): Record<string, unknown> {
  return {
    application_id: applicationId,
    application_no: 'A-0001',
    candidate_id: 'cand-0001',
    application_state: 'draft',
    payment_state: null,
    current_stage: 'application',
    changed_at: '2026-12-06T04:45:30+00:00',
    version,
    deleted: false,
  };
}

async function insertOutbox(
  client: pg.Client,
  applicationId: number,
  version: number,
  body: unknown = payload(applicationId, version),
): Promise<void> {
  await client.query(
    'insert into summary_outbox (application_id, version, payload) values ($1, $2, $3::jsonb)',
    [applicationId, version, JSON.stringify(body)],
  );
}

// A Kysely of prb_app on a drive database.
function appKysely<DB>(code: string): Kysely<DB> {
  const pool = new pg.Pool({
    connectionString: world.urlFor('prb_app', APP_PASSWORD, driveDb(code)),
    max: 1,
  });
  pool.on('error', () => undefined);
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}

describe('the drive summary_outbox and the new application columns', () => {
  it('TC-R1-04-02 the new columns of application and the table summary_outbox', async () => {
    await world.drives('drive_a', 'drive_b');
    for (const code of ['drive_a', 'drive_b']) {
      await withDrive(code, async (client) => {
        const history = await historyOf(client);
        expect(
          history.map((r) => r.name),
          code,
        ).toContain('0003_outbox_summary');

        const added = await client.query<{
          name: string;
          type: string;
          nullable: boolean;
          default: string | null;
        }>(
          "select column_name as name, data_type as type, is_nullable = 'YES' as nullable, column_default as default from information_schema.columns where table_name = 'application' and column_name = any($1) order by column_name",
          [['candidate_id', 'state', 'stage', 'district', 'summary_version', 'changed_at']],
        );
        expect(
          added.rows.map((r) => [r.name, r.type, r.nullable, r.default]),
          code,
        ).toEqual([
          ['candidate_id', 'text', true, null],
          ['changed_at', 'timestamp with time zone', false, 'now()'],
          ['district', 'text', true, null],
          ['stage', 'text', true, null],
          ['state', 'text', true, null],
          ['summary_version', 'bigint', false, '0'],
        ]);

        const outbox = await client.query<{ name: string; type: string; nullable: boolean }>(
          "select column_name as name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_name = 'summary_outbox' order by ordinal_position",
        );
        expect(
          outbox.rows.map((r) => [r.name, r.type, r.nullable]),
          code,
        ).toEqual(OUTBOX_COLUMNS);
        const identity = await client.query(
          "select is_identity, identity_generation from information_schema.columns where table_name = 'summary_outbox' and column_name = 'id'",
        );
        expect(identity.rows, code).toEqual([
          { is_identity: 'YES', identity_generation: 'ALWAYS' },
        ]);

        const constraints = await client.query<{ name: string; definition: string }>(
          'select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conname = any($1) order by conname collate "C"',
          [
            [
              'application_candidate_id_key',
              'application_candidate_id_check',
              'summary_outbox_pkey',
              'summary_outbox_version_check',
              'summary_outbox_payload_check',
            ],
          ],
        );
        expect(
          Object.fromEntries(
            constraints.rows.map((r) => [
              r.name,
              r.name === 'summary_outbox_payload_check'
                ? r.definition.startsWith('CHECK (')
                : r.definition,
            ]),
          ),
          code,
        ).toEqual({
          application_candidate_id_check: "CHECK ((candidate_id <> ''::text))",
          application_candidate_id_key: 'UNIQUE (candidate_id)',
          summary_outbox_payload_check: true,
          summary_outbox_pkey: 'PRIMARY KEY (id)',
          summary_outbox_version_check: 'CHECK ((version >= 1))',
        });
        const foreignKeys = await client.query(
          "select 1 from pg_constraint where conrelid = 'summary_outbox'::regclass and contype = 'f'",
        );
        expect(foreignKeys.rows, code).toEqual([]);

        const index = await client.query<{ definition: string }>(
          "select pg_get_indexdef('public.summary_outbox_unprocessed_idx'::regclass) as definition",
        );
        expect(index.rows[0]?.definition, code).toMatch(
          /ON public\.summary_outbox USING btree \(id\) WHERE \(processed_at IS NULL\)$/,
        );

        const owners = await client.query<{ relname: string; owner: string }>(
          'select c.relname, pg_get_userbyid(c.relowner) as owner from pg_class c where c.relnamespace = \'public\'::regnamespace and c.relname = any($1) order by c.relname collate "C"',
          [
            [
              'summary_outbox',
              'summary_outbox_id_seq',
              'summary_outbox_pkey',
              'summary_outbox_unprocessed_idx',
              'application_candidate_id_key',
            ],
          ],
        );
        expect(
          owners.rows.map((r) => [r.relname, r.owner]),
          code,
        ).toEqual([
          ['application_candidate_id_key', 'prb_owner'],
          ['summary_outbox', 'prb_owner'],
          ['summary_outbox_id_seq', 'prb_owner'],
          ['summary_outbox_pkey', 'prb_owner'],
          ['summary_outbox_unprocessed_idx', 'prb_owner'],
        ]);
      });
    }
    const schemaA = await withDrive('drive_a', describeSchema);
    const schemaB = await withDrive('drive_b', describeSchema);
    expect(schemaA).toEqual(schemaB);
    expect((JSON.parse(schemaA) as { columnPrivileges: unknown }).columnPrivileges).toEqual([
      // R1-153 (drive 0043): prb_app updates only the state, the marks and the times of a draft PDF.
      ...[
        'confirmed_at',
        'confirmed_kind',
        'error_code',
        'made_at',
        'opened_at',
        'removed_at',
        'state',
      ].map((attname) => ({
        relname: 'application_draft_pdf',
        attname,
        attacl: [expect.any(String)],
      })),
      // R1-171 (drive 0046): prb_read reads only these 9 columns of a file record, and no path.
      ...[
        'candidate_id',
        'checked_at',
        'content_type',
        'id',
        'issued_at',
        'refusal_code',
        'size_bytes',
        'slot',
        'state',
      ].map((attname) => ({
        relname: 'application_file',
        attname,
        attacl: ['prb_read=r/prb_owner'],
      })),
      // R1-68 (drive 0016): prb_app updates only the 5 decision columns of a hold.
      ...['decided_at', 'decided_by', 'decision_reason', 'status', 'valid_application_id'].map(
        (attname) => ({ relname: 'application_hold', attname, attacl: [expect.any(String)] }),
      ),
      { relname: 'summary_outbox', attname: 'processed_at', attacl: [expect.any(String)] },
    ]);
  });

  it('TC-R1-04-02 summary_version and changed_at have the types string and Date', async () => {
    await world.drives('drive_a', 'drive_b');
    await withDrive('drive_a', async (client) => {
      await client.query("insert into application (application_no, name) values ('A-0001', 'N')");
    });
    const db = appKysely<DriveDatabase>('drive_a');
    try {
      const row = await db
        .selectFrom('application')
        .select(['summary_version', 'changed_at', 'candidate_id', 'state', 'stage', 'district'])
        .where('application_no', '=', 'A-0001')
        .executeTakeFirstOrThrow();
      const version: string = row.summary_version;
      const changedAt: Date = row.changed_at;
      // The version trigger (part 2) sets 1 on an insert.
      expect(version).toBe('1');
      expect(changedAt).toBeInstanceOf(Date);
      expect([row.candidate_id, row.state, row.stage, row.district]).toEqual([
        null,
        null,
        null,
        null,
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-04-03 summary_outbox has the audit triggers', async () => {
    await world.drives('drive_a', 'drive_b');
    for (const code of ['drive_a', 'drive_b']) {
      await withDrive(code, async (client) => {
        const problems = await client.query(
          'select table_name, problem from audit_trigger_problems()',
        );
        expect(problems.rows, code).toEqual([]);
        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          "select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, 'hex') as args from pg_trigger t where t.tgrelid = 'summary_outbox'::regclass and not t.tgisinternal order by t.tgname collate \"C\"",
        );
        const args = (hex: string): string[] =>
          Buffer.from(hex, 'hex')
            .toString('utf8')
            .split('\0')
            .filter((a) => a !== '');
        expect(
          triggers.rows.map((r) => [r.name, r.enabled, args(r.args)]),
          code,
        ).toEqual([
          ['audit_delete_guard', 'O', []],
          ['audit_row', 'O', ['id']],
          ['audit_truncate', 'O', []],
        ]);
      });
    }
  });

  it('TC-R1-04-05 the rights of prb_app on summary_outbox', async () => {
    await world.drives('drive_a', 'drive_b');
    await withDrive('drive_a', async (client) => {
      for (const privilege of PRIVILEGES) {
        const result = await client.query<{ ok: boolean }>(
          "select has_table_privilege('prb_app', 'summary_outbox', $1) as ok",
          [privilege],
        );
        expect(result.rows, privilege).toEqual([{ ok: privilege === 'SELECT' }]);
        const read = await client.query<{ ok: boolean }>(
          "select has_table_privilege('prb_read', 'summary_outbox', $1) as ok",
          [privilege],
        );
        expect(read.rows, `prb_read ${privilege}`).toEqual([{ ok: false }]);
      }
      for (const [column] of OUTBOX_COLUMNS) {
        const result = await client.query<{ ok: boolean }>(
          "select has_column_privilege('prb_app', 'summary_outbox', $1, 'UPDATE') as ok",
          [column],
        );
        expect(result.rows, column).toEqual([{ ok: column === 'processed_at' }]);
      }
      for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
        const result = await client.query<{ ok: boolean }>(
          "select has_sequence_privilege('prb_app', 'summary_outbox_id_seq', $1) as ok",
          [privilege],
        );
        expect(result.rows, privilege).toEqual([{ ok: false }]);
      }
      await insertOutbox(client, 1, 1);
    });
    const db = appKysely<unknown>('drive_a');
    try {
      const row = await withDrive('drive_a', async (client) => {
        const result = await client.query<{ id: string }>('select id::text from summary_outbox');
        return result.rows[0]?.id ?? '';
      });
      const body = JSON.stringify(payload(9, 9));
      const statements: [string, () => Promise<unknown>][] = [
        [
          'insert',
          () =>
            inCandidateActor(db, (trx) =>
              sql`insert into summary_outbox (application_id, version, payload) values (9, 9, ${body}::jsonb)`.execute(
                trx,
              ),
            ),
        ],
        [
          'update payload',
          () =>
            inCandidateActor(db, (trx) =>
              sql`update summary_outbox set payload = '{}' where id = ${row}`.execute(trx),
            ),
        ],
        [
          'update version',
          () =>
            inCandidateActor(db, (trx) =>
              sql`update summary_outbox set version = 9 where id = ${row}`.execute(trx),
            ),
        ],
        [
          'delete',
          () =>
            inCandidateActor(db, (trx) =>
              sql`delete from summary_outbox where id = ${row}`.execute(trx),
            ),
        ],
        [
          'truncate',
          () => inCandidateActor(db, (trx) => sql`truncate summary_outbox`.execute(trx)),
        ],
      ];
      for (const [label, statement] of statements) {
        expect(await sqlState(statement()), label).toBe('42501');
      }

      const before = await withDrive('drive_a', async (client) =>
        client.query(
          'select id, application_id, version, payload, created_at, processed_at from summary_outbox',
        ),
      );
      expect(before.rows.map((r: { processed_at: unknown }) => r.processed_at)).toEqual([null]);
      const updated = await inCandidateActor(db, (trx) =>
        sql`update summary_outbox set processed_at = now() where id = ${row}`.execute(trx),
      );
      expect(updated.numAffectedRows).toBe(1n);
      const after = await withDrive('drive_a', async (client) =>
        client.query(
          'select id, application_id, version, payload, created_at, processed_at from summary_outbox',
        ),
      );
      const { processed_at: oldProcessed, ...oldRest } = before.rows[0] as Record<string, unknown>;
      const { processed_at: newProcessed, ...newRest } = after.rows[0] as Record<string, unknown>;
      expect(oldProcessed).toBeNull();
      expect(newProcessed).toBeInstanceOf(Date);
      expect(newRest).toEqual(oldRest);
      expect(after.rowCount).toBe(1);

      const locked = await db.transaction().execute(async (trx) => {
        const result = await sql<{
          id: string;
        }>`select id::text from summary_outbox where processed_at is null order by id limit 10 for update skip locked`.execute(
          trx,
        );
        return result.rows;
      });
      expect(locked).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-04-08 (a) to (d) the checks of summary_outbox', async () => {
    await world.drives('drive_a', 'drive_b');
    await withDrive('drive_a', async (client) => {
      const withoutVersion = payload(1, 1);
      delete withoutVersion.version;
      // Item plan L6: the key deleted is the 9th key, a JSON boolean.
      const withoutDeleted = payload(1, 1);
      delete withoutDeleted.deleted;
      const cases: [string, number, number, unknown][] = [
        ['(a) version 0', 1, 0, payload(1, 0)],
        ['(b) payload is an array', 1, 1, []],
        ['(c) payload without the key version', 1, 1, withoutVersion],
        ['(d) payload with the extra key name', 1, 1, { ...payload(1, 1), name: 'x' }],
        ['payload is a scalar', 1, 1, 1],
        ['(L6) payload without the key deleted', 1, 1, withoutDeleted],
        ['(L6) deleted is a text', 1, 1, { ...payload(1, 1), deleted: 'true' }],
        ['(L6) deleted is null', 1, 1, { ...payload(1, 1), deleted: null }],
        ['the version of the payload differs', 1, 2, payload(1, 1)],
        ['the application_id of the payload differs', 2, 1, payload(1, 1)],
      ];
      for (const [label, applicationId, version, body] of cases) {
        await client.query('begin');
        try {
          expect(await sqlState(insertOutbox(client, applicationId, version, body)), label).toBe(
            '23514',
          );
        } finally {
          await client.query('rollback');
        }
      }
      const count = await client.query('select count(*)::int as n from summary_outbox');
      expect(count.rows).toEqual([{ n: 0 }]);
    });
  });

  it('TC-R1-04-18 (constraint) a candidate has 1 application in a drive', async () => {
    await world.drives('drive_a', 'drive_b');
    await withDrive('drive_a', async (client) => {
      const insert = (no: string, candidate: string | null): Promise<unknown> =>
        client.query(
          'insert into application (application_no, name, candidate_id) values ($1, $2, $3)',
          [no, 'N', candidate],
        );
      await insert('A-0001', 'cand-0001');
      const error = await client
        .query('begin')
        .then(() => insert('A-0002', 'cand-0001'))
        .catch((e: unknown) => e);
      await client.query('rollback');
      expect(error).toMatchObject({ code: '23505', constraint: 'application_candidate_id_key' });

      await insert('A-0003', null);
      await insert('A-0004', null);
      const empty = await client
        .query('begin')
        .then(() => insert('A-0005', ''))
        .catch((e: unknown) => e);
      await client.query('rollback');
      expect(empty).toMatchObject({ code: '23514', constraint: 'application_candidate_id_check' });
      const count = await client.query('select count(*)::int as n from application');
      expect(count.rows).toEqual([{ n: 3 }]);
    });
  });
});
