// R1-05 migration 0004, central part: the table notification_log, its grants and its audit
// triggers. The columns of R1-113 (the text and the full recipient) have their own tests in
// notification-text.test.ts. Owner decision O5: a message writes only its notification_log row, so the
// table has the trigger audit_truncate and no trigger audit_row (lead change L9).
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditTriggerProblems, STAFF_ACCOUNT_MIGRATION } from '../src/audit-triggers.js';
import { migrateCentral } from '../src/index.js';
import { inTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import { SQL_USER_1, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const TABLE = 'notification_log';
const PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
] as const;

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function withClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, fn);
}

interface Problem {
  table_name: string;
  problem: string;
}

// The triggers of notification_log that are not internal: [name, enabled, arguments].
async function triggersOf(client: pg.Client): Promise<[string, string, string[]][]> {
  const triggers = await client.query<{ name: string; enabled: string; args: string }>(
    "select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, 'hex') as args from pg_trigger t where t.tgrelid = 'public.notification_log'::regclass and not t.tgisinternal order by t.tgname collate \"C\"",
  );
  const args = (hex: string): string[] =>
    Buffer.from(hex, 'hex')
      .toString('utf8')
      .split('\0')
      .filter((a) => a !== '');
  return triggers.rows.map((r) => [r.name, r.enabled, args(r.args)]);
}

interface ColumnRow {
  column_name: string;
  type: string;
  nullable: boolean;
}

// column, type, null allowed (in the order of the table)
const COLUMNS: [string, string, boolean][] = [
  ['id', 'bigint', false],
  ['job_id', 'uuid', false],
  ['purpose', 'text', false],
  ['channel', 'text', false],
  ['template_code', 'text', false],
  ['dlt_template_id', 'text', true],
  ['recipient_masked', 'text', false],
  ['status', 'text', false],
  ['provider', 'text', false],
  ['provider_message_id', 'text', true],
  ['attempts', 'integer', false],
  ['error_code', 'text', true],
  ['queued_at', 'timestamp with time zone', false],
  ['finished_at', 'timestamp with time zone', false],
  // R1-113 (owner decision D1): the text of the message. Null in a row from before 0033.
  ['subject', 'text', true],
  ['message_text', 'text', true],
  ['recipient', 'text', true],
  ['expires_at', 'timestamp with time zone', true],
];

// The values of a valid row. A test changes 1 value.
interface Row {
  job_id: string;
  purpose: string;
  channel: string;
  template_code: string;
  dlt_template_id: string | null;
  recipient_masked: string;
  status: string;
  provider: string;
  provider_message_id: string | null;
  attempts: number;
  error_code: string | null;
}

function validRow(change: Partial<Row> = {}): Row {
  return {
    job_id: randomUUID(),
    purpose: 'registration',
    channel: 'sms',
    template_code: 'otp_registration_sms',
    dlt_template_id: '1007000000000000011',
    recipient_masked: '98******01',
    status: 'sent',
    provider: 'fake',
    provider_message_id: 'fake-sms-1',
    attempts: 1,
    error_code: null,
    ...change,
  };
}

function insertRow(client: pg.Client, row: Row): Promise<pg.QueryResult<{ job_id: string }>> {
  return client.query<{ job_id: string }>(
    'insert into notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), now()) returning job_id',
    [
      row.job_id,
      row.purpose,
      row.channel,
      row.template_code,
      row.dlt_template_id,
      row.recipient_masked,
      row.status,
      row.provider,
      row.provider_message_id,
      row.attempts,
      row.error_code,
    ],
  );
}

// sql_user_1 (member of prb_read) with CONNECT on prb_central, as in the R1-03 tests. The role is
// server-wide: the test makes it once.
async function ensureSqlUser(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
    if (found.rows.length === 0) {
      await createLogin(admin, SQL_USER_1, 'prb_read');
    }
    await admin.query('grant connect on database prb_central to sql_user_1');
  });
}

describe('the central table notification_log', () => {
  it('TC-R1-05-56 the central database has notification_log with its columns and constraints', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const history = await historyOf(client);
      expect(history.map((r) => r.name)).toContain('0004_notification_log');

      const columns = await client.query<ColumnRow>(
        "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
        [TABLE],
      );
      expect(columns.rows.map((r) => [r.column_name, r.type, r.nullable])).toEqual(COLUMNS);
      const names = columns.rows.map((r) => r.column_name);
      for (const forbidden of ['text', 'body', 'code', 'otp', 'mobile']) {
        expect(names, forbidden).not.toContain(forbidden);
      }

      const identity = await client.query<{ is_identity: string; identity_generation: string }>(
        "select is_identity, identity_generation from information_schema.columns where table_name = 'notification_log' and column_name = 'id'",
      );
      expect(identity.rows).toEqual([{ is_identity: 'YES', identity_generation: 'ALWAYS' }]);

      const constraints = await client.query<{ name: string; type: string; definition: string }>(
        "select conname as name, contype::text as type, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'public.notification_log'::regclass and contype <> 'n' order by conname collate \"C\"",
      );
      expect(constraints.rows.map((r) => [r.name, r.type])).toEqual([
        ['notification_log_attempts_check', 'c'],
        ['notification_log_channel_check', 'c'],
        ['notification_log_dlt_template_id_check', 'c'],
        ['notification_log_job_id_key', 'u'],
        ['notification_log_pkey', 'p'],
        ['notification_log_recipient_masked_check', 'c'],
        ['notification_log_status_check', 'c'],
        ['notification_log_subject_check', 'c'],
      ]);
      const definitions = Object.fromEntries(constraints.rows.map((r) => [r.name, r.definition]));
      expect(definitions.notification_log_pkey).toBe('PRIMARY KEY (id)');
      expect(definitions.notification_log_job_id_key).toBe('UNIQUE (job_id)');

      const indexes = await client.query<{ name: string }>(
        'select indexname as name from pg_indexes where schemaname = \'public\' and tablename = $1 order by indexname collate "C"',
        [TABLE],
      );
      expect(indexes.rows.map((r) => r.name)).toEqual([
        'notification_log_job_id_key',
        'notification_log_pkey',
        'notification_log_recipient_idx',
      ]);

      const owners = await client.query<{ relname: string; owner: string }>(
        "select c.relname, pg_get_userbyid(c.relowner) as owner from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any($1) order by c.relname",
        [[TABLE, 'notification_log_id_seq']],
      );
      expect(owners.rows).toEqual([
        { relname: 'notification_log', owner: 'prb_owner' },
        { relname: 'notification_log_id_seq', owner: 'prb_owner' },
      ]);
    });
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
  });

  it('TC-R1-05-57 notification_log has the trigger audit_truncate and no trigger audit_row', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
      expect(await triggersOf(client)).toEqual([
        ['audit_delete_guard', 'O', []],
        ['audit_truncate', 'O', []],
      ]);
    });
  });

  it('TC-R1-05-68 the exception of the row audit is only for notification_log and only for audit_row', async () => {
    // A central database with the files up to 0003.
    await world.stateR();
    const upTo0003 = await testFolder('central', {}, undefined, {
      only: ['0001_platform', '0002_audit_log', '0003_outbox_summary'],
    });
    expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: upTo0003 })).toEqual({
      applied: ['0001_platform', '0002_audit_log', '0003_outbox_summary'],
    });

    // (a) All files. The insert of prb_app without an audit context works and writes no
    // audit_change row.
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
        '0004_notification_log',
        '0005_audit_delete_guard',
        '0006_audit_anchor',
        '0006_audit_redaction',
        '0007_candidate_account',
        '0008_candidate_profile',
        '0008_drive_config_version',
        STAFF_ACCOUNT_MIGRATION,
        '0010_duplicate_check',
        '0011_candidate_unlink',
        '0012_drive_config_publish',
        '0013_audit_read_index',
        '0017_summary_draft',
        '0019_candidate_link_reason',
        '0023_drive_config_withdraw',
        '0024_profile_legacy_fields',
        '0025_hold_check_work',
        '0026_summary_application_no_index',
        '0029_audit_anchor_run',
        '0030_profile_residence_state',
        '0031_contact_request',
        '0032_admin_login',
        '0033_notification_text',
        '0034_master_manage',
        '0035_staff_disabled_requests',
        '0036_candidate_staff_lock',
        '0037_drive_config_draft',
        '0038_drive_config_record',
        '0039_summary_edit_count',
        '0040_drive_official_pdf',
        '0041_profile_obc_community',
        '0042_account_identity_change',
        '0044_recheck_run',
        '0045_read_role_summary',
      ],
    });
    await withClient(async (client) => {
      expect(await triggersOf(client)).toEqual([
        ['audit_delete_guard', 'O', []],
        ['audit_truncate', 'O', []],
      ]);
    });
    const changes = (): Promise<number> =>
      withClient(async (client) => {
        const result = await client.query<{ n: number }>(
          'select count(*)::int as n from audit_change',
        );
        return result.rows[0]?.n ?? -1;
      });
    const before = await changes();
    const app = new pg.Client({ connectionString: world.appUrl });
    app.on('error', () => undefined);
    await app.connect();
    try {
      const inserted = await insertRow(app, validRow());
      expect(inserted.rows).toHaveLength(1);
    } finally {
      await app.end();
    }
    expect(await changes()).toBe(before);

    // (b) audit_ensure_triggers() again: still no audit_row.
    await withClient(async (client) => {
      await client.query('begin');
      await client.query('set local role prb_owner');
      await client.query('select audit_ensure_triggers()');
      await client.query('commit');
      expect(await triggersOf(client)).toEqual([
        ['audit_delete_guard', 'O', []],
        ['audit_truncate', 'O', []],
      ]);
    });

    // (c), (d) and (e): each state in a transaction that is rolled back. The runner query and the
    // SQL function give the same rows.
    const url = new URL(world.adminUrl);
    url.pathname = `/${CENTRAL}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    const bothChecks = async (
      state: (trx: Transaction<unknown>) => Promise<unknown>,
    ): Promise<{ runner: Problem[]; fn: Problem[] }> => {
      const trx = await db.startTransaction().execute();
      try {
        await sql`set local role prb_owner`.execute(trx);
        await state(trx);
        const runner = await auditTriggerProblems(trx);
        const fn = await sql<Problem>`select table_name, problem
          from audit_trigger_problems()`.execute(trx);
        return { runner, fn: fn.rows };
      } finally {
        await trx.rollback().execute();
      }
    };
    try {
      const states: [string, (trx: Transaction<unknown>) => Promise<unknown>, Problem[]][] = [
        [
          '(c)',
          async (trx) => {
            await sql`create table t_no_row_audit (id int primary key)`.execute(trx);
            await sql`select audit_ensure_triggers()`.execute(trx);
            await sql`drop trigger audit_row on t_no_row_audit`.execute(trx);
          },
          [{ table_name: 't_no_row_audit', problem: 'audit_row' }],
        ],
        [
          '(d)',
          (trx) => sql`drop trigger audit_truncate on notification_log`.execute(trx),
          [{ table_name: 'notification_log', problem: 'audit_truncate' }],
        ],
        [
          '(e)',
          (trx) =>
            sql`create trigger audit_row after insert or update or delete on notification_log
              for each row execute function audit_record_change(id)`.execute(trx),
          [{ table_name: 'notification_log', problem: 'audit_row_not_allowed' }],
        ],
      ];
      for (const [label, state, problems] of states) {
        const { runner, fn } = await bothChecks(state);
        expect(runner, label).toEqual(problems);
        expect(fn, label).toEqual(runner);
      }
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-05-58 prb_app can only insert and select the job ID (R1-113); prb_read has no right', async () => {
    await world.stateC();
    await ensureSqlUser();
    const expected: Record<string, boolean[]> = {
      prb_app: [false, true, false, false, false, false, false],
      prb_read: [false, false, false, false, false, false, false],
    };
    await withClient(async (client) => {
      for (const role of ['prb_app', 'prb_read']) {
        const granted: boolean[] = [];
        for (const privilege of PRIVILEGES) {
          const result = await client.query<{ ok: boolean }>(
            'select has_table_privilege($1, $2, $3) as ok',
            [role, TABLE, privilege],
          );
          granted.push(result.rows[0]?.ok === true);
        }
        expect(granted, role).toEqual(expected[role]);
      }
      // Lead change L4: prb_app has no right on the sequence of notification_log.id.
      for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
        const result = await client.query<{ ok: boolean }>(
          "select has_sequence_privilege('prb_app', 'notification_log_id_seq', $1) as ok",
          [privilege],
        );
        expect(result.rows, privilege).toEqual([{ ok: false }]);
      }
    });

    const row = validRow();
    const pool = new pg.Pool({ connectionString: world.appUrl, max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    let n1 = '';
    const snapshot = (): Promise<unknown[]> =>
      withClient(async (client) => {
        const result = await client.query<Record<string, unknown>>(
          'select * from notification_log where job_id = $1',
          [n1],
        );
        return result.rows;
      });
    try {
      const inserted = await inTestActor(db, (trx) =>
        sql<{
          job_id: string;
        }>`insert into notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at) values (${row.job_id}, ${row.purpose}, ${row.channel}, ${row.template_code}, ${row.dlt_template_id}, ${row.recipient_masked}, ${row.status}, ${row.provider}, ${row.provider_message_id}, ${row.attempts}, ${row.error_code}, now(), now()) returning job_id`.execute(
          trx,
        ),
      );
      n1 = inserted.rows[0]?.job_id ?? '';
      expect(n1).not.toBe('');
      const before = await snapshot();
      expect(before).toHaveLength(1);

      const statements: [string, (trx: Transaction<unknown>) => Promise<unknown>][] = [
        [
          'update',
          (trx) =>
            sql`update notification_log set status = 'sent' where job_id = ${n1}`.execute(trx),
        ],
        ['delete', (trx) => sql`delete from notification_log where job_id = ${n1}`.execute(trx)],
        ['truncate', (trx) => sql`truncate notification_log`.execute(trx)],
      ];
      for (const [label, statement] of statements) {
        expect(await sqlState(inTestActor(db, statement)), label).toBe('42501');
      }

      const select = await withLogin(world, SQL_USER_1, CENTRAL, (client) =>
        sqlState(client.query('select * from notification_log')),
      );
      expect(select).toBe('42501');

      expect(await snapshot()).toEqual(before);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-05-59 the checks refuse a bad row', async () => {
    await world.stateC();
    await withClient(async (client) => {
      const run = async (row: Row): Promise<unknown> => {
        await client.query('begin');
        try {
          return await sqlState(insertRow(client, row));
        } finally {
          await client.query('rollback');
        }
      };
      expect(await run(validRow({ status: 'queued' })), '(a)').toBe('23514');
      expect(await run(validRow({ channel: 'fax' })), '(b)').toBe('23514');
      expect(await run(validRow({ dlt_template_id: null })), '(c)').toBe('23514');
      expect(await run(validRow({ dlt_template_id: '12345' })), '(d)').toBe('23514');
      expect(await run(validRow({ recipient_masked: '9876500001' })), '(e)').toBe('23514');
      expect(await run(validRow({ attempts: -1 })), '(f)').toBe('23514');

      const existing = validRow();
      await insertRow(client, existing);
      expect(await run(validRow({ job_id: existing.job_id })), '(g)').toBe('23505');

      const email = await insertRow(
        client,
        validRow({
          channel: 'email',
          template_code: 'otp_registration_email',
          dlt_template_id: null,
          recipient_masked: 'kn***@example.test',
          provider: 'memory',
          provider_message_id: 'memory-email-1',
        }),
      );
      expect(email.rows).toHaveLength(1);

      const count = await client.query<{ n: number }>(
        'select count(*)::int as n from notification_log',
      );
      expect(count.rows).toEqual([{ n: 2 }]);
    });
  });
});
