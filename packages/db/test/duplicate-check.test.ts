// R1-08 central migration 0010_duplicate_check: the tables duplicate_entry, candidate_link and
// duplicate_check_work, their rights, the index on the date of birth, the trigger
// duplicate_check_enqueue on candidate_profile, and the grant with no drive in
// staff_permission_grant. R1-50 central migration 0011_candidate_unlink: the 4 unlink columns of
// candidate_link, their checks and the right of prb_app to set only these columns. @prb/db cannot
// use withAudit (plan change P2 of R1-06), and it cannot import @prb/audit (that package has
// @prb/db as a dependency): the chain check of R1-03 is the same SQL compare here (seq, prev_hash
// and hash of each linked row).
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditTriggerProblems } from '../src/audit-triggers.js';
import { migrateCentral, runCli } from '../src/index.js';
import { a1, insertWith, type Account } from './support/accounts.js';
import { inTestActor, withTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { recordIo } from './support/cli-io.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATION = '0010_duplicate_check';
const UNLINK_MIGRATION = '0011_candidate_unlink';
const PUBLISH_MIGRATION = '0012_drive_config_publish';
const LINK_REASON_MIGRATION = '0019_candidate_link_reason';
const WITHDRAW_MIGRATION = '0023_drive_config_withdraw';
const UNLINK_COLUMNS = ['unlinked_at', 'unlinked_by', 'unlink_reason_code', 'unlink_reason'];
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const TABLES = ['duplicate_entry', 'candidate_link', 'duplicate_check_work'];
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The columns of an entry that prb_app can change: the decision, and (R1-152, 0042) the new detection
// of a pair that opens again.
const ENTRY_UPDATABLE = [
  'score',
  'match_fields',
  'status',
  'detected_at',
  'decided_at',
  'decided_by',
  'decision_reason',
  'reopened',
];

// column, type, null allowed (in the order of the table)
const COLUMNS: Record<string, [string, string, boolean][]> = {
  duplicate_entry: [
    ['id', 'uuid', false],
    ['account_a', 'uuid', false],
    ['account_b', 'uuid', false],
    ['score', 'smallint', false],
    ['match_fields', 'jsonb', false],
    ['status', 'text', false],
    ['detected_at', 'timestamp with time zone', false],
    ['decided_at', 'timestamp with time zone', true],
    ['decided_by', 'uuid', true],
    ['decision_reason', 'text', true],
    // R1-152 (0042): the check opened the pair again.
    ['reopened', 'boolean', false],
  ],
  candidate_link: [
    ['id', 'uuid', false],
    ['account_a', 'uuid', false],
    ['account_b', 'uuid', false],
    ['entry_id', 'uuid', false],
    ['linked_at', 'timestamp with time zone', false],
    ['linked_by', 'uuid', false],
    ['unlinked_at', 'timestamp with time zone', true],
    ['unlinked_by', 'uuid', true],
    ['unlink_reason_code', 'text', true],
    ['unlink_reason', 'text', true],
    // R1-26 (0019): the reason of the confirm that made the link.
    ['link_reason', 'text', true],
  ],
  duplicate_check_work: [
    ['id', 'bigint', false],
    ['account_id', 'uuid', false],
    ['created_at', 'timestamp with time zone', false],
    ['processed_at', 'timestamp with time zone', true],
    // R1-152 (0042): the work item is a change of the name or the date of birth.
    ['identity_changed', 'boolean', false],
  ],
};

function open(url: string): Kysely<unknown> {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  pool.on('error', () => undefined);
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}

function adminUrl(database: string): string {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

// The SQLSTATE and the constraint name of a rejected statement.
async function refusal(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = await rejection(promise);
  if (typeof error !== 'object' || error === null) {
    return { code: undefined, constraint: undefined };
  }
  return {
    code: 'code' in error ? error.code : undefined,
    constraint: 'constraint' in error ? error.constraint : undefined,
  };
}

// The real central files before the given file (names without .sql). The default is the duplicate
// file.
async function filesBefore(migration: string = MIGRATION): Promise<string[]> {
  return (await readdir(CENTRAL_DIR))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < migration)
    .sort();
}

// 2 synthetic accounts (C1 and C2 of the test-case file), inserted as prb_migrator with the test
// actor. ua is the smaller and ub the larger ID (the order of the uuid type).
async function seedPair(): Promise<{ ua: string; ub: string }> {
  const c1 = a1();
  const c2 = a1({
    registration_no: 'WBPRB26R0000011',
    name: 'ANANYA MANDAL',
    mobile: '9876500011',
    email: 'ananya.mandal@example.test',
  });
  await seedAccounts([c1, c2]);
  const [ua, ub] = [c1.id, c2.id].sort();
  return { ua: ua ?? '', ub: ub ?? '' };
}

async function seedAccounts(accounts: readonly Account[]): Promise<void> {
  await withLogin(world, MIGRATOR, CENTRAL, (client) =>
    withTestActor(client, async () => {
      for (const account of accounts) await insertWith(client, account);
    }),
  );
}

// 1 active staff account (SA1), inserted as prb_migrator with the test actor.
async function seedStaff(): Promise<string> {
  const id = randomUUID();
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  await withLogin(world, MIGRATOR, CENTRAL, (client) =>
    withTestActor(client, () =>
      client.query(
        "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, 'sa1@prb.example.test', 'Staff One', 'super_admin', 'active', $2, false, now(), now())",
        [id, `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`],
      ),
    ),
  );
  return id;
}

// 1 statement as prb_migrator in its own transaction with the test actor.
function asMigrator(run: (client: pg.Client) => Promise<unknown>): Promise<unknown> {
  return withLogin(world, MIGRATOR, CENTRAL, (client) => withTestActor(client, () => run(client)));
}

interface ChangeRow {
  table_name: string;
  operation: string;
  db_user: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

async function changesOf(table: string): Promise<ChangeRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<ChangeRow>(
      'select table_name, operation, db_user, old_row, new_row from audit_change where table_name = $1 order by id',
      [table],
    );
    return result.rows;
  });
}

async function workRows(): Promise<{ account_id: string; processed_at: Date | null }[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ account_id: string; processed_at: Date | null }>(
      'select account_id::text as account_id, processed_at from duplicate_check_work order by id',
    );
    return result.rows;
  });
}

// The chain check of R1-03 in SQL: after audit_link, each row has a seq, the seq numbers are 1 to
// n with no gap, the prev_hash of each row is the hash of the row before (64 zeros for seq 1), and
// the hash of each row is audit_row_hash of the row. The result is the number of bad rows.
async function chainProblems(): Promise<Record<string, number>> {
  await withLogin(world, APP, CENTRAL, async (client) => {
    await client.query("select audit_link('audit_event'), audit_link('audit_change')");
  });
  return withAdmin(world, CENTRAL, async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ event: number; change: number }>(
      "select (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as event, (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as change",
    );
    const row = result.rows[0];
    return { audit_event: row?.event ?? -1, audit_change: row?.change ?? -1 };
  });
}

function insertEntry(
  ua: string,
  ub: string,
  status: string,
  decision: { at: string | null; by: string | null; reason: string | null } = {
    at: null,
    by: null,
    reason: null,
  },
  id: string = randomUUID(),
): Promise<unknown> {
  return asMigrator((client) =>
    client.query(
      'insert into duplicate_entry (id, account_a, account_b, score, match_fields, status, detected_at, decided_at, decided_by, decision_reason) values ($1, $2, $3, 95, \'{"name": true, "dateOfBirth": true, "fatherName": true}\', $4, now(), $5, $6, $7)',
      [id, ua, ub, status, decision.at, decision.by, decision.reason],
    ),
  );
}

// 1 link row, inserted as prb_migrator with the test actor.
function insertLink(
  ua: string,
  ub: string,
  entryId: string,
  staffId: string,
  id: string = randomUUID(),
): Promise<unknown> {
  return asMigrator((client) =>
    client.query(
      'insert into candidate_link (id, account_a, account_b, entry_id, linked_at, linked_by) values ($1, $2, $3, $4, now(), $5)',
      [id, ua, ub, entryId, staffId],
    ),
  );
}

// A confirmed pair: the entry with the status duplicate (decided by staffId) and its link. The 2
// accounts go in the canonical order. Gives the ID of the entry and the ID of the link.
async function linkPair(
  x: string,
  y: string,
  staffId: string,
): Promise<{ entry: string; link: string }> {
  const [ua, ub] = [x, y].sort();
  const entry = randomUUID();
  const link = randomUUID();
  await insertEntry(
    ua ?? '',
    ub ?? '',
    'duplicate',
    { at: new Date().toISOString(), by: staffId, reason: 'sql' },
    entry,
  );
  await insertLink(ua ?? '', ub ?? '', entry, staffId, link);
  return { entry, link };
}

// All columns of 1 link row (read as the admin).
async function linkRow(id: string): Promise<Record<string, unknown> | undefined> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select * from candidate_link where id = $1',
      [id],
    );
    return result.rows[0];
  });
}

describe('R1-08 the central duplicate check tables', () => {
  it('TC-R1-08-01 the migration makes the 3 tables with their audit triggers, and a second run applies nothing', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, { only: await filesBefore() });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // R1-50, R1-29, R1-28, R1-23, R1-26, R1-56, R1-61, R1-68 and R1-25: the unlink file (0011), the
    // publish file (0012), the read index file (0013), the summary draft file (0017), the link
    // reason file (0019), the withdraw file of R1-56 (0023), the profile legacy fields file (0024),
    // and the application number index file of R1-25 (0026) sort after the duplicate file.
    // R1-68: the hold work file (0025) sorts after them too.
    // R1-65: the anchor run file (0029) too. R1-93: the residence state file (0030) too.
    // R1-105: the contact request file (0031) too. R1-117: the admin login file (0032) too.
    // R1-113: the notification text file (0033) too.
    // R1-107: the file of the master data rights (0034) too.
    // R1-115: the file of the disabled staff accounts (0035) too.
    // R1-116: the staff lock file (0036) too.
    // R1-108: the file of the configuration drafts (0037) too.
    // R1-108: the file of the record request (0038) too.
    // R1-84: the file of the edit count (0039) too.
    // R1-131: the file of the official PDF (0040) too.
    // R1-170: the grant of the summary (0045) too.
    expect(first.lines).toContain('central: applied 26');
    expect(first.lines).toContain(`  ${MIGRATION}`);
    expect(first.lines).toContain(`  ${UNLINK_MIGRATION}`);
    expect(first.lines).toContain(`  ${PUBLISH_MIGRATION}`);
    expect(first.lines).toContain(`  ${LINK_REASON_MIGRATION}`);
    expect(first.lines).toContain(`  ${WITHDRAW_MIGRATION}`);

    await withAdmin(world, CENTRAL, async (client) => {
      expect((await historyOf(client)).map((r) => r.name)).toContain(MIGRATION);
      for (const table of TABLES) {
        const columns = await client.query<{
          column_name: string;
          type: string;
          nullable: boolean;
        }>(
          "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(
          columns.rows.map((r) => [r.column_name, r.type, r.nullable]),
          table,
        ).toEqual(COLUMNS[table]);
        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          'select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'escape\') as args from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        expect(triggers.rows, table).toEqual([
          { name: 'audit_delete_guard', enabled: 'O', args: '' },
          { name: 'audit_row', enabled: 'O', args: 'id\\000' },
          { name: 'audit_truncate', enabled: 'O', args: '' },
          // R1-50 (0011): an unlink is set 1 time.
          // R1-68 (0024): a link and an unlink make the work rows of the hold re-check.
          ...(table === 'candidate_link'
            ? [
                { name: 'candidate_link_unlink_once', enabled: 'O', args: '' },
                { name: 'hold_check_enqueue', enabled: 'O', args: '' },
              ]
            : []),
        ]);
      }
      const index = await client.query(
        "select 1 from pg_indexes where schemaname = 'public' and tablename = 'candidate_account' and indexname = 'candidate_account_date_of_birth_idx'",
      );
      expect(index.rows).toHaveLength(1);
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });

    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('central: applied 0');

    const admin = open(adminUrl(CENTRAL));
    try {
      expect(await auditTriggerProblems(admin)).toEqual([]);
    } finally {
      await admin.destroy();
    }
  });

  it('TC-R1-08-02 prb_app has only the rights that it needs', async () => {
    await world.stateC();
    await withLogin(world, APP, CENTRAL, async (client) => {
      const table = async (name: string, right: string): Promise<boolean> => {
        const r = await client.query<{ ok: boolean }>('select has_table_privilege($1, $2) as ok', [
          `public.${name}`,
          right,
        ]);
        return r.rows[0]?.ok ?? false;
      };
      for (const name of ['duplicate_entry', 'candidate_link']) {
        expect(await table(name, 'SELECT'), `${name} SELECT`).toBe(true);
        expect(await table(name, 'INSERT'), `${name} INSERT`).toBe(true);
      }
      for (const name of TABLES) {
        expect(await table(name, 'DELETE'), `${name} DELETE`).toBe(false);
        expect(await table(name, 'TRUNCATE'), `${name} TRUNCATE`).toBe(false);
      }
      // R1-50: prb_app can update only the 4 unlink columns of candidate_link.
      const linkUpdatable: string[] = [];
      for (const [column] of COLUMNS.candidate_link ?? []) {
        const r = await client.query<{ ok: boolean }>(
          "select has_column_privilege('public.candidate_link', $1, 'UPDATE') as ok",
          [column],
        );
        if (r.rows[0]?.ok === true) linkUpdatable.push(column);
      }
      expect(linkUpdatable).toEqual(UNLINK_COLUMNS);

      const updatable: string[] = [];
      for (const [column] of COLUMNS.duplicate_entry ?? []) {
        const r = await client.query<{ ok: boolean }>(
          "select has_column_privilege('public.duplicate_entry', $1, 'UPDATE') as ok",
          [column],
        );
        if (r.rows[0]?.ok === true) updatable.push(column);
      }
      expect(updatable).toEqual(ENTRY_UPDATABLE);
    });

    const app = open(world.appUrl);
    try {
      const statements: [string, ReturnType<typeof sql>][] = [
        ['delete', sql`delete from duplicate_entry`],
        ['truncate', sql`truncate candidate_link`],
        ['update link', sql`update candidate_link set linked_by = null`],
        ['update pair', sql`update duplicate_entry set account_a = account_b`],
      ];
      for (const [label, statement] of statements) {
        const result = await refusal(inTestActor(app, (trx) => statement.execute(trx)));
        expect(result.code, label).toBe('42501');
      }
    } finally {
      await app.destroy();
    }

    await withAdmin(world, CENTRAL, async (client) => {
      const owners = await client.query<{ tablename: string; tableowner: string }>(
        "select tablename, tableowner from pg_tables where schemaname = 'public' and tablename = any($1::text[]) order by tablename",
        [TABLES],
      );
      expect(owners.rows).toHaveLength(3);
      for (const row of owners.rows) expect(row.tableowner, row.tablename).not.toBe('prb_app');
    });
  });

  it('TC-R1-08-03 the database refuses a pair of 1 account, a pair in the wrong order, a second row of a pair and a bad status', async () => {
    await world.stateC();
    const { ua, ub } = await seedPair();
    const decided = { at: new Date().toISOString(), by: null, reason: 'sql' };

    expect((await refusal(insertEntry(ua, ua, 'open'))).code, '(a)').toBe('23514');
    expect((await refusal(insertEntry(ub, ua, 'open'))).code, '(b)').toBe('23514');
    const entry = randomUUID();
    await insertEntry(ua, ub, 'open', undefined, entry);
    expect(await refusal(insertEntry(ua, ub, 'open')), '(d)').toEqual({
      code: '23505',
      constraint: 'duplicate_entry_pair_key',
    });
    expect((await refusal(insertEntry(ua, ub, 'merged'))).code, '(e)').toBe('23514');
    expect((await refusal(insertEntry(ua, ub, 'duplicate', decided))).code, '(f)').toBe('23514');
    const link = await refusal(
      asMigrator((client) =>
        client.query(
          'insert into candidate_link (id, account_a, account_b, entry_id, linked_at, linked_by) values ($1, $2, $2, $3, now(), $4)',
          [randomUUID(), ua, entry, randomUUID()],
        ),
      ),
    );
    expect(link.code, 'candidate_link (ua, ua)').toBe('23514');

    const changes = await changesOf('duplicate_entry');
    expect(changes.map((c) => [c.operation, c.db_user, c.new_row?.id])).toEqual([
      ['INSERT', 'prb_migrator', entry],
    ]);
    expect(await changesOf('candidate_link')).toEqual([]);
  });

  it('TC-R1-08-05 a change with SQL is in the audit log with the database user, and the chain check passes', async () => {
    await world.stateC();
    const { ua, ub } = await seedPair();
    const sa1 = await seedStaff();
    const e12 = randomUUID();
    await insertEntry(ua, ub, 'open', undefined, e12);

    await asMigrator((client) =>
      client.query(
        "update duplicate_entry set status = 'not_duplicate', decided_at = now(), decided_by = $1, decision_reason = 'sql'",
        [sa1],
      ),
    );
    const updates = (await changesOf('duplicate_entry')).filter((c) => c.operation === 'UPDATE');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.db_user).toBe('prb_migrator');
    expect(updates[0]?.old_row?.status).toBe('open');
    expect(updates[0]?.new_row).toMatchObject({
      id: e12,
      status: 'not_duplicate',
      decided_by: sa1,
      decision_reason: 'sql',
    });
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });

  it('TC-R1-08-34 (trigger) only a new or different father name that is not null makes a work row', async () => {
    await world.stateC();
    const c1 = a1();
    const c2 = a1({
      registration_no: 'WBPRB26R0000011',
      name: 'ANANYA MANDAL',
      mobile: '9876500011',
      email: 'ananya.mandal@example.test',
    });
    await seedAccounts([c1, c2]);

    await asMigrator((client) =>
      client.query(
        'insert into candidate_profile (account_id, version, father_name) values ($1, 1, null)',
        [c1.id],
      ),
    );
    expect(await workRows(), 'insert with null').toEqual([]);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set father_name = 'SUBRATA MONDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'new father').toEqual([{ account_id: c1.id, processed_at: null }]);
    await asMigrator((client) =>
      client.query("update candidate_profile set gender = 'female' where account_id = $1", [c1.id]),
    );
    expect(await workRows(), 'other column').toHaveLength(1);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set father_name = 'SUBRATA MONDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'the same value').toHaveLength(1);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set father_name = 'SUBRATA MANDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'other value').toHaveLength(2);
    await asMigrator((client) =>
      client.query('update candidate_profile set father_name = null where account_id = $1', [
        c1.id,
      ]),
    );
    expect(await workRows(), 'null').toHaveLength(2);
    await asMigrator((client) =>
      client.query(
        "insert into candidate_profile (account_id, version, father_name) values ($1, 1, 'TAPAS GHOSH')",
        [c2.id],
      ),
    );
    const rows = await workRows();
    expect(rows.map((r) => r.account_id)).toEqual([c1.id, c1.id, c2.id]);
    expect(rows.every((r) => r.processed_at === null)).toBe(true);
  });

  it('TC-R1-08-78 (trigger) a new or different mother name that is not null makes 1 work row', async () => {
    await world.stateC();
    const c1 = a1();
    const c2 = a1({
      registration_no: 'WBPRB26R0000011',
      name: 'ANANYA MANDAL',
      mobile: '9876500011',
      email: 'ananya.mandal@example.test',
    });
    await seedAccounts([c1, c2]);
    const workInserts = async (): Promise<number> =>
      withAdmin(world, CENTRAL, async (client) => {
        const result = await client.query<{ n: number }>(
          "select count(*)::int as n from audit_change where table_name = 'duplicate_check_work' and operation = 'INSERT' and db_user = 'prb_migrator'",
        );
        return result.rows[0]?.n ?? -1;
      });

    await asMigrator((client) =>
      client.query(
        "insert into candidate_profile (account_id, version, father_name) values ($1, 1, 'SUBRATA MONDAL')",
        [c1.id],
      ),
    );
    expect(await workRows(), 'new father, no mother').toHaveLength(1);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set mother_name = 'MITA MONDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'new mother').toHaveLength(2);
    expect(await workInserts(), 'the audit rows of the work rows').toBe(2);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set mother_name = 'MITA MONDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'the same mother').toHaveLength(2);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set father_name = 'SUBRATA MANDAL', mother_name = 'MITA MANDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'both new in 1 statement').toHaveLength(3);
    await asMigrator((client) =>
      client.query('update candidate_profile set mother_name = null where account_id = $1', [
        c1.id,
      ]),
    );
    expect(await workRows(), 'mother null').toHaveLength(3);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set mother_name = 'MITA MONDAL' where account_id = $1",
        [c1.id],
      ),
    );
    expect(await workRows(), 'a mother again').toHaveLength(4);
    await asMigrator((client) =>
      client.query(
        "insert into candidate_profile (account_id, version, mother_name) values ($1, 1, 'RINA GHOSH')",
        [c2.id],
      ),
    );
    const rows = await workRows();
    expect(rows.map((r) => r.account_id)).toEqual([c1.id, c1.id, c1.id, c1.id, c2.id]);
    expect(await workInserts()).toBe(5);
  });

  it('TC-R1-08-41 (schema) a grant can have no drive, 1 time for each account and code', async () => {
    await world.drives('drive_a');
    const pu = await seedStaff();
    const app = open(world.appUrl);
    const grant = (drive: string | null, board: string | null): Promise<unknown> =>
      inTestActor(app, (trx) =>
        sql`insert into staff_permission_grant (id, account_id, code, drive_code, board_code, granted_at) values (${randomUUID()}, ${pu}, 'duplicate.check', ${drive}, ${board}, now())`.execute(
          trx,
        ),
      );
    try {
      await grant(null, null);
      expect(await refusal(grant(null, null)), 'second active').toEqual({
        code: '23505',
        constraint: 'staff_permission_grant_all_key',
      });
      expect((await refusal(grant(null, 'B1'))).code, 'no drive and a board').toBe('23514');
      await grant('drive_a', null);
    } finally {
      await app.destroy();
    }
    const rows = await withAdmin(world, CENTRAL, async (client) => {
      const r = await client.query<{ drive_code: string | null }>(
        'select drive_code from staff_permission_grant order by drive_code nulls first',
      );
      return r.rows.map((row) => row.drive_code);
    });
    expect(rows).toEqual([null, 'drive_a']);
  });
});

describe('R1-50 the unlink columns of candidate_link', () => {
  it('TC-R1-50-01 the migration adds 4 nullable columns, keeps a link of before active, and a second run applies nothing', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, {
      only: await filesBefore(UNLINK_MIGRATION),
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    const { ua, ub } = await seedPair();
    const sa1 = await seedStaff();
    const e12 = await linkPair(ua, ub, sa1);

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // R1-29, R1-28, R1-23, R1-26, R1-56, R1-61, R1-68 and R1-25: the publish file (0012), the read index
    // file (0013), the summary draft file (0017), the link reason file (0019), the withdraw file of
    // R1-56 (0023), the profile legacy fields file (0024) and the application number index file of
    // R1-25 (0026) sort after the unlink file.
    // R1-68: the hold work file (0025) sorts after them too.
    // R1-65: the anchor run file (0029) too. R1-93: the residence state file (0030) too.
    // R1-105: the contact request file (0031) too. R1-117: the admin login file (0032) too.
    // R1-113: the notification text file (0033) too.
    // R1-107: the file of the master data rights (0034) too.
    // R1-115: the file of the disabled staff accounts (0035) too.
    // R1-116: the staff lock file (0036) too.
    // R1-108: the file of the configuration drafts (0037) too.
    // R1-108: the file of the record request (0038) too.
    // R1-84: the file of the edit count (0039) too.
    // R1-131: the file of the official PDF (0040) too.
    // R1-170: the grant of the summary (0045) too.
    expect(first.lines).toContain('central: applied 25');
    expect(first.lines).toContain(`  ${UNLINK_MIGRATION}`);

    await withAdmin(world, CENTRAL, async (client) => {
      expect((await historyOf(client)).map((r) => r.name)).toContain(UNLINK_MIGRATION);
      const columns = await client.query<{ column_name: string; type: string; nullable: boolean }>(
        "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'candidate_link' order by ordinal_position",
      );
      expect(columns.rows.map((r) => [r.column_name, r.type, r.nullable])).toEqual(
        COLUMNS.candidate_link,
      );
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    const row = await linkRow(e12.link);
    expect(row).toMatchObject({
      account_a: ua,
      account_b: ub,
      entry_id: e12.entry,
      linked_by: sa1,
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });

    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('central: applied 0');
  });

  it('TC-R1-50-02 prb_app can update only the 4 unlink columns of a link', async () => {
    await world.stateC();
    const { ua, ub } = await seedPair();
    const sa1 = await seedStaff();
    const e12 = await linkPair(ua, ub, sa1);
    const rowBefore = await linkRow(e12.link);
    expect(Object.keys(rowBefore ?? {})).toHaveLength(11); // R1-26 (0019): link_reason

    await withLogin(world, APP, CENTRAL, async (client) => {
      const updatable = async (table: string): Promise<string[]> => {
        const columns: string[] = [];
        for (const [column] of COLUMNS[table] ?? []) {
          const r = await client.query<{ ok: boolean }>(
            "select has_column_privilege($1, $2, 'UPDATE') as ok",
            [`public.${table}`, column],
          );
          if (r.rows[0]?.ok === true) columns.push(column);
        }
        return columns;
      };
      expect(await updatable('candidate_link')).toEqual(UNLINK_COLUMNS);
      expect(await updatable('duplicate_entry')).toEqual(ENTRY_UPDATABLE);
      for (const right of ['DELETE', 'TRUNCATE']) {
        const r = await client.query<{ ok: boolean }>(
          "select has_table_privilege('public.candidate_link', $1) as ok",
          [right],
        );
        expect(r.rows[0]?.ok, right).toBe(false);
      }
    });

    const app = open(world.appUrl);
    try {
      const statements: [string, ReturnType<typeof sql>][] = [
        ['(a) delete', sql`delete from candidate_link`],
        ['(b) truncate', sql`truncate candidate_link`],
        ['(c) update pair', sql`update candidate_link set account_a = account_b`],
        ['(d) update entry', sql`update candidate_link set entry_id = ${randomUUID()}::uuid`],
        ['(e) update linked_by', sql`update candidate_link set linked_by = null`],
        ['(f) update linked_at', sql`update candidate_link set linked_at = now()`],
      ];
      for (const [label, statement] of statements) {
        const result = await refusal(inTestActor(app, (trx) => statement.execute(trx)));
        expect(result.code, label).toBe('42501');
      }
    } finally {
      await app.destroy();
    }

    await withAdmin(world, CENTRAL, async (client) => {
      const read = async (right: string): Promise<boolean | undefined> => {
        const r = await client.query<{ ok: boolean }>(
          "select has_table_privilege('prb_read', 'public.candidate_link', $1) as ok",
          [right],
        );
        return r.rows[0]?.ok;
      };
      expect(await read('SELECT'), 'prb_read SELECT').toBe(true);
      for (const right of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        expect(await read(right), `prb_read ${right}`).toBe(false);
      }
      const anyColumn = await client.query<{ ok: boolean }>(
        "select has_any_column_privilege('prb_read', 'public.candidate_link', 'UPDATE') as ok",
      );
      expect(anyColumn.rows[0]?.ok).toBe(false);
      const owner = await client.query<{ tableowner: string }>(
        "select tableowner from pg_tables where schemaname = 'public' and tablename = 'candidate_link'",
      );
      expect(owner.rows).toHaveLength(1);
      expect(owner.rows[0]?.tableowner).not.toBe('prb_app');
    });
    expect(await linkRow(e12.link)).toEqual(rowBefore);
  });

  it('TC-R1-50-03 the database refuses a part of an unlink, a bad code and a bad reason, and a change with SQL is in the audit log', async () => {
    await world.stateC();
    const c1 = a1();
    const c2 = a1({
      registration_no: 'WBPRB26R0000011',
      name: 'ANANYA MANDAL',
      mobile: '9876500011',
      email: 'ananya.mandal@example.test',
    });
    const c10 = a1({
      registration_no: 'WBPRB26R0000010',
      name: 'TAPAS GHOSH',
      date_of_birth: '2001-02-03',
      mobile: '9876500010',
      email: 'tapas.ghosh@example.test',
    });
    await seedAccounts([c1, c2, c10]);
    const sa1 = await seedStaff();
    const lid = (await linkPair(c1.id, c2.id, sa1)).link;
    await linkPair(c2.id, c10.id, sa1);
    // All 4 columns: $2 unlinked_by, $3 unlink_reason_code, $4 unlink_reason.
    const all = (by: string, code: string, reason: string): Promise<unknown> =>
      asMigrator((client) =>
        client.query(
          'update candidate_link set unlinked_at = now(), unlinked_by = $2, unlink_reason_code = $3, unlink_reason = $4 where id = $1',
          [lid, by, code, reason],
        ),
      );

    const a = asMigrator((client) =>
      client.query('update candidate_link set unlinked_at = now() where id = $1', [lid]),
    );
    expect((await refusal(a)).code, '(a)').toBe('23514');
    const b = asMigrator((client) =>
      client.query(
        'update candidate_link set unlinked_at = now(), unlinked_by = $2, unlink_reason_code = $3 where id = $1',
        [lid, sa1, 'other'],
      ),
    );
    expect((await refusal(b)).code, '(b)').toBe('23514');
    expect((await refusal(all(sa1, 'merge', 'sql'))).code, '(c)').toBe('23514');
    expect((await refusal(all(sa1, 'other', ''))).code, '(d)').toBe('23514');
    expect((await refusal(all(sa1, 'other', 'a'.repeat(1001)))).code, '(e)').toBe('23514');
    expect((await refusal(all(randomUUID(), 'other', 'sql'))).code, '(f)').toBe('23503');
    await all(sa1, 'other', 'sql');

    const updates = (await changesOf('candidate_link')).filter((c) => c.operation === 'UPDATE');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.db_user).toBe('prb_migrator');
    expect(updates[0]?.old_row).toMatchObject({
      id: lid,
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });
    expect(updates[0]?.new_row).toMatchObject({
      id: lid,
      unlinked_by: sa1,
      unlink_reason_code: 'other',
      unlink_reason: 'sql',
    });
    expect(updates[0]?.new_row?.unlinked_at).not.toBeNull();
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });
  it('TC-R1-50-41 an unlink is set 1 time: no login can clear or change it', async () => {
    await world.stateC();
    const { ua, ub } = await seedPair();
    const sa1 = await seedStaff();
    const lid = (await linkPair(ua, ub, sa1)).link;

    const app = open(world.appUrl);
    try {
      const run = (statement: ReturnType<typeof sql>): Promise<unknown> =>
        inTestActor(app, (trx) => statement.execute(trx));
      await run(sql`update candidate_link set unlinked_at = now(), unlinked_by = ${sa1}::uuid,
        unlink_reason_code = 'other', unlink_reason = 'first' where id = ${lid}::uuid`);
      const first = await linkRow(lid);
      expect(first).toMatchObject({ unlink_reason_code: 'other', unlink_reason: 'first' });

      const statements: [string, ReturnType<typeof sql>][] = [
        [
          '(a) clear',
          sql`update candidate_link set unlinked_at = null, unlinked_by = null,
            unlink_reason_code = null, unlink_reason = null where id = ${lid}::uuid`,
        ],
        [
          '(b) reason',
          sql`update candidate_link set unlink_reason = 'second' where id = ${lid}::uuid`,
        ],
        [
          '(c) code',
          sql`update candidate_link set unlink_reason_code = 'wrong_decision' where id = ${lid}::uuid`,
        ],
        [
          '(d) by',
          sql`update candidate_link set unlinked_by = ${randomUUID()}::uuid where id = ${lid}::uuid`,
        ],
        ['(e) at', sql`update candidate_link set unlinked_at = now() where id = ${lid}::uuid`],
      ];
      for (const [label, statement] of statements) {
        expect((await refusal(run(statement))).code, label).toBe('23514');
      }
      const f = asMigrator((client) =>
        client.query(
          'update candidate_link set unlinked_at = null, unlinked_by = null, unlink_reason_code = null, unlink_reason = null where id = $1',
          [lid],
        ),
      );
      expect((await refusal(f)).code, '(f) migrator').toBe('23514');
      expect(await linkRow(lid)).toEqual(first);
    } finally {
      await app.destroy();
    }
  });
});

describe('R1-26 the reason of the confirm on candidate_link', () => {
  it('TC-R1-26-81 the migration adds the nullable column link_reason, prb_app sets it only at the insert, and a second run applies nothing', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, {
      only: await filesBefore(LINK_REASON_MIGRATION),
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    const { ua, ub } = await seedPair();
    const sa1 = await seedStaff();
    const e12 = await linkPair(ua, ub, sa1);

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // R1-56, R1-61, R1-68 and R1-25: the withdraw file (0023), the profile legacy fields file (0024) and
    // the application number index file (0026) sort after the link reason file.
    // R1-68: the hold work file (0025) sorts after them too.
    // R1-65: the anchor run file (0029) too. R1-93: the residence state file (0030) too.
    // R1-105: the contact request file (0031) too. R1-117: the admin login file (0032) too.
    // R1-113: the notification text file (0033) too.
    // R1-107: the file of the master data rights (0034) too.
    // R1-115: the file of the disabled staff accounts (0035) too.
    // R1-116: the staff lock file (0036) too.
    // R1-108: the file of the configuration drafts (0037) too.
    // R1-108: the file of the record request (0038) too.
    // R1-84: the file of the edit count (0039) too.
    // R1-131: the file of the official PDF (0040) too.
    // R1-170: the grant of the summary (0045) too.
    expect(first.lines).toContain('central: applied 21');
    expect(first.lines).toContain(`  ${LINK_REASON_MIGRATION}`);
    expect(first.lines).toContain(`  ${WITHDRAW_MIGRATION}`);

    await withAdmin(world, CENTRAL, async (client) => {
      expect((await historyOf(client)).map((r) => r.name)).toContain(LINK_REASON_MIGRATION);
      const columns = await client.query<{ column_name: string; type: string; nullable: boolean }>(
        "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'candidate_link' order by ordinal_position",
      );
      expect(columns.rows.map((r) => [r.column_name, r.type, r.nullable])).toEqual(
        COLUMNS.candidate_link,
      );
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    expect(await linkRow(e12.link)).toMatchObject({ entry_id: e12.entry, link_reason: null });

    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('central: applied 0');

    // prb_app: INSERT of the column (the table right of 0010), no UPDATE.
    await withLogin(world, APP, CENTRAL, async (client) => {
      const right = async (privilege: string): Promise<unknown> => {
        const result = await client.query<{ ok: boolean }>(
          "select has_column_privilege('public.candidate_link', 'link_reason', $1) as ok",
          [privilege],
        );
        return result.rows[0]?.ok;
      };
      expect(await right('INSERT')).toBe(true);
      expect(await right('UPDATE')).toBe(false);
    });
    const app = open(world.appUrl);
    try {
      const update = inTestActor(app, (trx) =>
        sql`update candidate_link set link_reason = 'x' where id = ${e12.link}::uuid`.execute(trx),
      );
      expect((await refusal(update)).code, 'prb_app update').toBe('42501');
    } finally {
      await app.destroy();
    }

    // The check of the column: 1 to 1000 code points.
    const c10 = a1({
      registration_no: 'WBPRB26R0000010',
      name: 'TAPAS GHOSH',
      date_of_birth: '2001-02-03',
      mobile: '9876500010',
      email: 'tapas.ghosh@example.test',
    });
    await seedAccounts([c10]);
    const [xa, xb] = [ua, c10.id].sort();
    const entry = randomUUID();
    await insertEntry(
      xa ?? '',
      xb ?? '',
      'duplicate',
      { at: new Date().toISOString(), by: sa1, reason: 'sql' },
      entry,
    );
    const withReason = (reason: string): Promise<unknown> =>
      asMigrator((client) =>
        client.query(
          'insert into candidate_link (id, account_a, account_b, entry_id, linked_at, linked_by, link_reason) values ($1, $2, $3, $4, now(), $5, $6)',
          [randomUUID(), xa, xb, entry, sa1, reason],
        ),
      );
    expect((await refusal(withReason(''))).code, 'empty').toBe('23514');
    expect((await refusal(withReason('a'.repeat(1001)))).code, '1001').toBe('23514');
    await withReason('কি'.repeat(500));

    // A change with SQL is in the audit log.
    const updatesBefore = (await changesOf('candidate_link')).filter(
      (c) => c.operation === 'UPDATE',
    );
    await asMigrator((client) =>
      client.query("update candidate_link set link_reason = 'sql' where id = $1", [e12.link]),
    );
    const updates = (await changesOf('candidate_link')).filter((c) => c.operation === 'UPDATE');
    expect(updates).toHaveLength(updatesBefore.length + 1);
    const last = updates.at(-1);
    expect(last?.db_user).toBe('prb_migrator');
    expect(last?.old_row).toMatchObject({ id: e12.link, link_reason: null });
    expect(last?.new_row).toMatchObject({ id: e12.link, link_reason: 'sql' });
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });
});
