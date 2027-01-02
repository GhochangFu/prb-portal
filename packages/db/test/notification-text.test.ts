// R1-113, central migration 0033: the subject, the text, the full recipient and the end time of a
// message in notification_log (owner decision D1), and the rights of the logins on them. The
// triggers do not change.
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateCentral } from '../src/index.js';
import { withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import { ADMIN_PASSWORD, SQL_USER_1, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATION = '0033_notification_text';
const SMS_TEXT =
  '482913 is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone. - WBPRB';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

type Row = Record<string, string | number | null>;

// The 13 columns that the code before R1-113 writes.
function oldRow(change: Row = {}): Row {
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
    queued_at: '2026-12-07T10:00:00.000Z',
    finished_at: '2026-12-07T10:00:01.000Z',
    ...change,
  };
}

const EMAIL: Row = {
  channel: 'email',
  template_code: 'otp_registration_email',
  dlt_template_id: null,
  recipient_masked: 'kn***@example.test',
};

function newRow(change: Row = {}): Row {
  return oldRow({
    subject: null,
    message_text: SMS_TEXT,
    recipient: '9876500001',
    expires_at: '2026-12-07T10:10:00.000Z',
    ...change,
  });
}

// The insert of the code before R1-113: only the 13 columns.
function insertOld(client: pg.Client, row: Row): Promise<pg.QueryResult> {
  return client.query(
    'insert into notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at) select job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at from jsonb_populate_record(null::notification_log, $1)',
    [JSON.stringify(row)],
  );
}

function insert(client: pg.Client, row: Row): Promise<pg.QueryResult> {
  return client.query(
    'insert into notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at, subject, message_text, recipient, expires_at) select job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at, subject, message_text, recipient, expires_at from jsonb_populate_record(null::notification_log, $1)',
    [JSON.stringify(row)],
  );
}

async function asApp<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: world.appUrl });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function ensureSqlUser(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query("select 1 from pg_roles where rolname = 'sql_user_1'");
    if (found.rows.length === 0) await createLogin(admin, SQL_USER_1, 'prb_read');
    await admin.query('grant connect on database prb_central to sql_user_1');
  });
}

// The SQLSTATE of 6 reads: the 4 new columns, 1 old column and the whole row.
async function refusedReads(client: pg.Client): Promise<unknown[]> {
  return [
    await sqlState(client.query('select subject from notification_log')),
    await sqlState(client.query('select message_text from notification_log')),
    await sqlState(client.query('select recipient from notification_log')),
    await sqlState(client.query('select expires_at from notification_log')),
    await sqlState(client.query('select id from notification_log')),
    await sqlState(client.query('select * from notification_log')),
  ];
}

// The SQLSTATE of 2 updates, a delete and a truncate.
async function refusedChanges(client: pg.Client, row: Row): Promise<unknown[]> {
  const id = [row.job_id];
  return [
    await sqlState(
      client.query("update notification_log set message_text = 'x' where job_id = $1", id),
    ),
    await sqlState(client.query("update notification_log set recipient = 'x'")),
    await sqlState(client.query('delete from notification_log where job_id = $1', id)),
    await sqlState(client.query('truncate notification_log')),
  ];
}

function rowOf(client: pg.Client, jobId: unknown): Promise<Record<string, unknown> | undefined> {
  return client
    .query<Record<string, unknown>>('select * from notification_log where job_id = $1', [jobId])
    .then((result) => result.rows[0]);
}

describe('migration 0033: the text of a message in notification_log', () => {
  it('TC-R1-113-01 the table has 4 new columns that permit null, 1 new check and 1 new index', async () => {
    await world.stateC();
    await withAdmin(world, CENTRAL, async (client) => {
      const columns = await client.query(
        "select column_name as name, data_type as type, is_nullable as nullable, column_default as def from information_schema.columns where table_schema = 'public' and table_name = 'notification_log' and ordinal_position > 14 order by ordinal_position",
      );
      expect(columns.rows).toEqual([
        { name: 'subject', type: 'text', nullable: 'YES', def: null },
        { name: 'message_text', type: 'text', nullable: 'YES', def: null },
        { name: 'recipient', type: 'text', nullable: 'YES', def: null },
        { name: 'expires_at', type: 'timestamp with time zone', nullable: 'YES', def: null },
      ]);
      const constraints = await client.query<{ name: string }>(
        "select conname as name from pg_constraint where conrelid = 'public.notification_log'::regclass and contype <> 'n' order by conname collate \"C\"",
      );
      expect(constraints.rows.map((r) => r.name)).toEqual([
        'notification_log_attempts_check',
        'notification_log_channel_check',
        'notification_log_dlt_template_id_check',
        'notification_log_job_id_key',
        'notification_log_pkey',
        'notification_log_recipient_masked_check',
        'notification_log_status_check',
        'notification_log_subject_check',
      ]);
      const indexes = await client.query<{ name: string; def: string }>(
        "select indexname as name, indexdef as def from pg_indexes where schemaname = 'public' and tablename = 'notification_log' order by indexname collate \"C\"",
      );
      expect(indexes.rows.map((r) => r.name)).toEqual([
        'notification_log_job_id_key',
        'notification_log_pkey',
        'notification_log_recipient_idx',
      ]);
      expect(indexes.rows[2]?.def).toBe(
        'CREATE INDEX notification_log_recipient_idx ON public.notification_log USING btree (recipient, queued_at)',
      );
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
      const triggers = await client.query<{ name: string }>(
        "select tgname as name from pg_trigger where tgrelid = 'public.notification_log'::regclass and not tgisinternal order by 1",
      );
      expect(triggers.rows.map((r) => r.name)).toEqual(['audit_delete_guard', 'audit_truncate']);
    });
  });

  it('TC-R1-113-02 old rows keep null, and the old code can still insert', async () => {
    await world.stateR();
    const before = readdirSync(new URL('../migrations/central/', import.meta.url))
      .map((file) => file.replace(/\.sql$/, ''))
      .filter((name) => name < MIGRATION)
      .sort();
    const folder = await testFolder('central', {}, undefined, { only: before });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: folder });
    const rows = [oldRow(), oldRow(EMAIL)];
    const read = (): Promise<(Record<string, unknown> | undefined)[]> =>
      withAdmin(world, CENTRAL, async (client) => {
        const found: (Record<string, unknown> | undefined)[] = [];
        for (const row of rows) found.push(await rowOf(client, row.job_id));
        return found;
      });
    await asApp(async (client) => {
      for (const row of rows) await insertOld(client, row);
    });
    const old = await read();

    const { applied } = await migrateCentral({ url: world.migratorUrl });
    expect(applied[0]).toBe(MIGRATION);
    const empty = { subject: null, message_text: null, recipient: null, expires_at: null };
    expect(await read()).toEqual(old.map((row) => ({ ...row, ...empty })));

    const later = oldRow();
    await asApp((client) => insertOld(client, later));
    expect(await withAdmin(world, CENTRAL, (c) => rowOf(c, later.job_id))).toMatchObject(empty);
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
  });

  it('TC-R1-113-03 only an e-mail row has a subject, and no other new value is refused', async () => {
    await world.stateC();
    const none = { subject: null, message_text: null, recipient: null, expires_at: null };
    const cases: [string, Row, string | undefined][] = [
      ['(a)', { subject: 'WBPRB' }, '23514'],
      ['(b)', { subject: '' }, '23514'],
      ['(c)', { subject: null }, undefined],
      ['(d)', { ...EMAIL, subject: 'WBPRB: your OTP for registration' }, undefined],
      ['(e)', { ...EMAIL, subject: null }, undefined],
      ['(f)', { ...EMAIL, subject: '', message_text: '', recipient: '' }, undefined],
      ['(g)', { message_text: 'x'.repeat(100_000) }, undefined],
      ['(h)', none, undefined],
    ];
    await withAdmin(world, CENTRAL, async (client) => {
      for (const [label, change, state] of cases) {
        const row = newRow(change);
        if (state === undefined) {
          await insert(client, row);
          expect(await rowOf(client, row.job_id), label).toMatchObject({
            subject: row.subject,
            message_text: row.message_text,
            recipient: row.recipient,
          });
        } else {
          expect(await sqlState(insert(client, row)), label).toBe(state);
        }
      }
    });
  });

  // The candidate login adds the row and finds a job by its ID. It cannot read a message, because the
  // text of a live OTP is in clear.
  it('TC-R1-113-04 prb_app can insert and select only the job ID, prb_read cannot select', async () => {
    await world.stateC();
    await ensureSqlUser();
    const row = newRow();
    const id = [row.job_id];
    await asApp(async (client) => {
      const who = await client.query('select session_user as login');
      expect(who.rows).toEqual([{ login: 'prb_app' }]);
      await insert(client, row);
      const found = await client.query('select job_id from notification_log where job_id = $1', id);
      expect(found.rows).toEqual([{ job_id: row.job_id }]);
      expect(await refusedReads(client)).toEqual(Array(6).fill('42501'));
      // A column in the condition is a read too.
      const guess = client.query(
        "select job_id from notification_log where message_text like '4%'",
      );
      expect(await sqlState(guess)).toBe('42501');
      expect(await refusedChanges(client, row)).toEqual(['42501', '42501', '42501', '42501']);
    });
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      expect(await refusedReads(client)).toEqual(Array(6).fill('42501'));
      expect(await sqlState(client.query('select job_id from notification_log'))).toBe('42501');
    });
    await withAdmin(world, CENTRAL, async (client) => {
      expect(await rowOf(client, row.job_id)).toMatchObject({
        message_text: SMS_TEXT,
        recipient: '9876500001',
      });
      const columns = await client.query<{ login: string; name: string }>(
        "select l as login, a.attname as name from (values ('prb_app'), ('prb_read')) v(l) cross join pg_attribute a where a.attrelid = 'public.notification_log'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege(l, a.attrelid, a.attnum, 'SELECT') order by 1, 2",
      );
      expect(columns.rows).toEqual([{ login: 'prb_app', name: 'job_id' }]);
    });
  });

  // R1-117: prb_admin is a member of prb_app. Its right to read the messages is its own grant.
  it('TC-R1-113-33 prb_admin can select the messages with its own grant, and cannot change a row', async () => {
    await world.stateC();
    const row = newRow();
    await asApp((client) => insert(client, row));
    await withLogin(
      world,
      { user: 'prb_admin', password: ADMIN_PASSWORD },
      CENTRAL,
      async (client) => {
        expect(await rowOf(client, row.job_id)).toMatchObject({
          subject: null,
          message_text: SMS_TEXT,
          recipient: '9876500001',
          expires_at: new Date('2026-12-07T10:10:00.000Z'),
        });
        expect(await refusedChanges(client, row)).toEqual(['42501', '42501', '42501', '42501']);
      },
    );
    await withAdmin(world, CENTRAL, async (client) => {
      const grants = await client.query(
        "select grantee, privilege_type as right from information_schema.role_table_grants where table_schema = 'public' and table_name = 'notification_log' and grantee in ('prb_app', 'prb_admin', 'prb_read', 'PUBLIC') order by 1, 2",
      );
      expect(grants.rows).toEqual([
        { grantee: 'prb_admin', right: 'SELECT' },
        { grantee: 'prb_app', right: 'INSERT' },
      ]);
    });
  });

  it('TC-R1-113-28 (1) only a sent SMS row needs the DLT template ID', async () => {
    await world.stateC();
    await withAdmin(world, CENTRAL, async (client) => {
      const run = (status: string, id: string | null): Promise<unknown> =>
        insert(client, newRow({ status, dlt_template_id: id })).then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code,
        );
      expect(await run('sent', null), '(a)').toBe('23514');
      expect(await run('failed', null), '(b)').toBe('ok');
      expect(await run('expired', null), '(c)').toBe('ok');
      expect(await run('failed', '12345'), '(d)').toBe('23514');
    });
  });
});
