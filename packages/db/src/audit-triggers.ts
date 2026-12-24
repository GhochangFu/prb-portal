// The data triggers of the audit log (design 14.2). The runner calls ensureAuditTriggers after
// each migration file: each new data table gets its triggers, and a file that leaves an audit
// trigger missing, changed or disabled fails. The SQL functions are in migration 0002. Central
// migration 0004 replaces audit_ensure_triggers() and audit_trigger_problems() (lead change L9).
// Migration 0006 (R1-06) replaces audit_record_change() and audit_trigger_problems(): the
// redaction list. Central migration 0008 (R1-12) replaces them again: the redaction list with 2
// pairs. The staff file (R1-07, central migration 0009) replaces them again: the list with 5 pairs.
// The contact request file (R1-105, central migration 0031) replaces them again: the list with 10
// pairs. R1-117 replaces them in each database: the login prb_admin.
import { createHash } from 'node:crypto';
import { sql, type QueryExecutorProvider, type Transaction } from 'kysely';
import { MigrationError } from './errors.js';
import { ADMIN_LOGIN_DRIVE_MIGRATION } from './names.js';

// The file that makes the audit log. From this file on, each file is checked.
export const AUDIT_MIGRATION = '0002_audit_log';
// The file that makes the trigger audit_delete_guard (R1-42). From this file on, the check
// requires the guard on each data table. A file before it does not need the guard.
export const DELETE_GUARD_MIGRATION = '0005_audit_delete_guard';
// The file that makes the redaction. From this file on, the check requires the fixed function body
// and header of audit_record_change().
export const REDACTION_MIGRATION = '0006_audit_redaction';
// The central file of R1-12 (candidate profile). It sets the redaction list with the Aadhaar
// column. Each other source file uses this constant, not the name.
export const CANDIDATE_PROFILE_MIGRATION = '0008_candidate_profile';
// The central file of R1-07 (staff accounts). It makes the staff tables and sets the redaction list
// with the staff secrets. Each other source file and each test uses this constant, not the name.
export const STAFF_ACCOUNT_MIGRATION = '0009_staff_account';
// The central file of R1-105 (the staff change of a lost mobile number or e-mail address). It makes
// the table contact_request and sets the redaction list with its contact values and its proof
// reference. Each other source file uses this constant, not the name.
export const CONTACT_REQUEST_MIGRATION = '0031_contact_request';

// The files of R1-117 (the login prb_admin of the admin group of the API). They set the function
// texts that name the 2 application logins. The central file and the drive file have different
// names, because the columns of the 2 lists differ and the file name selects the list.
export const ADMIN_LOGIN_MIGRATION = '0032_admin_login';
export { ADMIN_LOGIN_DRIVE_MIGRATION };

// The logins of the applications. A write of these logins needs the actor context. A list before
// R1-117 knows prb_app only.
const BEFORE_ADMIN_LOGIN = ['prb_app'] as const;
const APPLICATION_LOGINS = ['prb_app', 'prb_admin'] as const;

// A redaction list: fixed pairs of table and column. The trigger writes a marker
// {"redacted": true, "changed": <boolean>} in old_row and new_row in place of the value.
export interface RedactionList {
  migration: string; // the migration file that sets this function body
  columns: readonly (readonly [table: string, column: string])[];
  logins: readonly string[]; // the logins that need the actor context (session_user)
  digest: string; // auditFunctionDigest(auditRecordChangeSource(columns, logins))
}

// The redaction lists, oldest first. A database uses the newest list whose file is applied in
// that database. The migration history gives the applied files, not a table or a function that a
// migration file can change. A new list needs a new migration file that sets its function body,
// and a new item here: a migration file alone cannot add to or change a list. The drive databases
// keep the columns of 0006: no drive file has the name of a central list file after 0006 (a unit
// test checks it).
// The unit test keeps each digest the same as the digest of the body of its columns.
const PASSWORD_LIST: RedactionList = {
  migration: REDACTION_MIGRATION,
  columns: [['candidate_account', 'password_hash']],
  logins: BEFORE_ADMIN_LOGIN,
  digest: '8f5dd9d2b8c4a04524eca8a4522207738f70a89a9c1bd6aaf3be5fba322dd7b9',
};
const PROFILE_LIST: RedactionList = {
  migration: CANDIDATE_PROFILE_MIGRATION,
  columns: [
    ['candidate_account', 'password_hash'],
    ['candidate_profile', 'aadhaar_ciphertext'],
  ],
  logins: BEFORE_ADMIN_LOGIN,
  digest: '46b2d02674e98c5a52bc66d19b88dbad1356d8a3ce99115615a61e10133789ee',
};
const STAFF_LIST: RedactionList = {
  migration: STAFF_ACCOUNT_MIGRATION,
  columns: [
    ['candidate_account', 'password_hash'],
    ['candidate_profile', 'aadhaar_ciphertext'],
    ['staff_account', 'password_hash'],
    ['staff_account', 'totp_secret_enc'],
    ['staff_recovery_code', 'code_hash'],
  ],
  logins: BEFORE_ADMIN_LOGIN,
  digest: 'd30dd6acafe0a899f9fa7008d8daa10b333f3071c3766b06bc0d515ff2bcd6df',
};
const CONTACT_REQUEST_LIST: RedactionList = {
  migration: CONTACT_REQUEST_MIGRATION,
  columns: [
    ...STAFF_LIST.columns,
    ['contact_request', 'old_mobile'],
    ['contact_request', 'old_email'],
    ['contact_request', 'new_mobile'],
    ['contact_request', 'new_email'],
    ['contact_request', 'proof_reference'],
  ],
  logins: BEFORE_ADMIN_LOGIN,
  digest: '7ed3e7315233f2d7c3aedaab9d8ccb9fdb2e7c2d6590de477b9231da5ac71d52',
};
const ADMIN_LOGIN_DRIVE_LIST: RedactionList = {
  migration: ADMIN_LOGIN_DRIVE_MIGRATION,
  columns: PASSWORD_LIST.columns,
  logins: APPLICATION_LOGINS,
  digest: 'b8b52335d3d8fb37738dd0dcf5eac8c2d16b3da13ced89a3285efa1e8b015a25',
};
const ADMIN_LOGIN_LIST: RedactionList = {
  migration: ADMIN_LOGIN_MIGRATION,
  columns: CONTACT_REQUEST_LIST.columns,
  logins: APPLICATION_LOGINS,
  digest: '2aa694875a977c4d3ce33383dc6168156a75a3b23f805949439dfd49219bc39f',
};
export const REDACTION_LISTS: readonly RedactionList[] = [
  PASSWORD_LIST,
  PROFILE_LIST,
  STAFF_LIST,
  CONTACT_REQUEST_LIST,
  ADMIN_LOGIN_DRIVE_LIST,
  ADMIN_LOGIN_LIST,
];

// The columns of the newest central list.
export const AUDIT_REDACTED_COLUMNS: readonly (readonly [table: string, column: string])[] =
  ADMIN_LOGIN_LIST.columns;

// The newest list whose migration file is in the set of applied file names, or undefined when no
// list file is applied (a database before 0006).
export function redactionListFor(applied: ReadonlySet<string>): RedactionList | undefined {
  return REDACTION_LISTS.findLast((list) => applied.has(list.migration));
}

// A plain lower-case SQL name. The names go into the function text as literals.
const PLAIN_NAME = /^[a-z_][a-z0-9_]*$/;

// The body of public.audit_record_change() (the text between the 2 `$$`), made from the list. An
// empty list gives the body of 0005 without its comments: no redaction block. Keep it the same as
// the body in the file of each list (the unit test compares them). The body has no comment: the
// digest makes each newline 1 space, so code behind a `--` could be moved onto the comment line
// with the same digest. `logins`: the logins of the list. The 2 defaults are those of the newest
// central list: a list before R1-117 gives its own logins.
export function auditRecordChangeSource(
  columns: readonly (readonly [string, string])[] = AUDIT_REDACTED_COLUMNS,
  logins: readonly string[] = APPLICATION_LOGINS,
): string {
  for (const [table, column] of columns) {
    if (!PLAIN_NAME.test(table) || !PLAIN_NAME.test(column)) {
      throw new Error('audit redaction list: a name is not a plain lower-case SQL name');
    }
  }
  if (logins.length === 0 || !logins.every((login) => PLAIN_NAME.test(login))) {
    throw new Error('audit redaction list: a login is not a plain lower-case SQL name');
  }
  const names = logins.map((login) => `'${login}'`).join(', ');
  const applicationLogin =
    logins.length === 1 ? `session_user = ${names}` : `session_user in (${names})`;
  const values = columns.map(([table, column]) => `('${table}', '${column}')`).join(', ');
  const variables = columns.length === 0 ? '' : '  v_column text;\n  v_changed boolean;\n';
  const redaction =
    columns.length === 0
      ? ''
      : `  for v_column in
    select r.column_name
      from (values ${values}) as r(table_name, column_name)
     where r.table_name = TG_TABLE_NAME::text
  loop
    v_changed := TG_OP <> 'UPDATE' or (v_old -> v_column) is distinct from (v_new -> v_column);
    if pg_catalog.jsonb_typeof(v_old -> v_column) <> 'null' then
      v_old := pg_catalog.jsonb_set(v_old, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
    if pg_catalog.jsonb_typeof(v_new -> v_column) <> 'null' then
      v_new := pg_catalog.jsonb_set(v_new, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
  end loop;
`;
  return `
declare
  v_actor_id text;
  v_actor_role text;
  v_ip inet;
  v_device text;
  v_request_id text;
  v_reason text;
  v_order_no text;
  v_old jsonb;
  v_new jsonb;
  v_key jsonb;
${variables}begin
  if ${applicationLogin} or TG_OP in ('DELETE', 'TRUNCATE') then
    v_actor_role := nullif(pg_catalog.current_setting('prb.actor_role', true), '');
    if v_actor_role is null and ${applicationLogin} then
      raise exception 'audit_context_missing' using errcode = '42501';
    end if;
    v_actor_id := nullif(pg_catalog.current_setting('prb.actor_id', true), '');
    v_ip := nullif(pg_catalog.current_setting('prb.ip', true), '')::inet;
    v_device := nullif(pg_catalog.current_setting('prb.device', true), '');
    v_request_id := nullif(pg_catalog.current_setting('prb.request_id', true), '');
    v_reason := nullif(pg_catalog.current_setting('prb.reason', true), '');
    v_order_no := nullif(pg_catalog.current_setting('prb.order_no', true), '');
  end if;
  if TG_OP in ('UPDATE', 'DELETE') then
    v_old := pg_catalog.to_jsonb(old);
  end if;
  if TG_OP in ('INSERT', 'UPDATE') then
    v_new := pg_catalog.to_jsonb(new);
  end if;
${redaction}  select pg_catalog.jsonb_object_agg(k.name, coalesce(v_new, v_old) -> k.name) into v_key
    from pg_catalog.unnest(TG_ARGV) as k(name)
   where TG_OP <> 'TRUNCATE';
  insert into audit_change (request_id, actor_id, actor_role, ip, device, reason, order_no,
      table_name, operation, row_key, old_row, new_row)
    values (v_request_id, v_actor_id, v_actor_role, v_ip, v_device, v_reason, v_order_no,
      TG_TABLE_NAME, TG_OP, v_key, v_old, v_new);
  return null;
end `;
}

// Lower-case hex SHA-256 of the text, with each run of white space made 1 space and the 2 ends
// trimmed. The same rule as the check query (regexp_replace with [[:space:]]+, then btrim): ASCII
// white space only.
export function auditFunctionDigest(source: string): string {
  const normal = source
    .replace(/[ \t\n\r\f\v]+/g, ' ')
    .replace(/^ /, '')
    .replace(/ $/, '');
  return createHash('sha256').update(normal, 'utf8').digest('hex');
}

export interface TriggerProblem {
  table_name: string;
  problem: string;
}

// The trigger check (finding I2): one fixed text, the same as the body of audit_trigger_problems()
// of the file of each redaction list (0006 central and drive, 0008 central; a drive has no table
// notification_log), with the digest of the list as a parameter in place of the literal. R1-06:
// the problem redaction_list_changed of audit_record_change when the digest of its body is not
// the digest of the redaction list of the database, when it is not security definer, or when its
// settings are not the settings of 0006. R1-12: the redaction list of the database is the newest
// list whose file is in the migration history (redactionListFor). With no list file (a database
// before 0006), the digest is null and the problem is always there, as before R1-12. R1-42: the
// trigger audit_delete_guard (before delete or truncate, for each statement) is required on each
// data table; its problem name is audit_delete_guard. It reads only the catalog, so a migration
// file cannot switch it off by a change of a function. It runs with search_path pg_catalog,
// pg_temp: a file cannot put its own objects in front of the catalog.
// Call it in a transaction; the search_path is restored after it.
// Owner decision O5 (R1-05): the table notification_log has no trigger audit_row. Its
// audit_truncate stays required, and a trigger audit_row on it is the problem
// audit_row_not_allowed (lead change L9). The exception is a fixed name: a file cannot add one.
//
// `redactionMigration`: the file of the redaction list to use. When it is not given, the function
// reads the migration history of the database (schema_migration.name, as the runner does).
export async function auditTriggerProblems(
  db: QueryExecutorProvider,
  redactionMigration?: string,
): Promise<TriggerProblem[]> {
  const migration = redactionMigration ?? redactionListFor(await appliedMigrations(db))?.migration;
  return checkTriggers(db, listOf(migration)?.digest ?? null);
}

// The redaction list of the file name. A name that is not the file of a list is an error.
function listOf(migration: string | undefined): RedactionList | undefined {
  if (migration === undefined) return undefined;
  const list = REDACTION_LISTS.find((l) => l.migration === migration);
  if (list === undefined) throw new Error('audit redaction list: unknown migration file');
  return list;
}

// The names in the migration history (the table and the column that the runner reads). No
// history table: an empty set.
async function appliedMigrations(db: QueryExecutorProvider): Promise<Set<string>> {
  const found = await sql<{
    present: boolean;
  }>`select pg_catalog.to_regclass('public.schema_migration') is not null as present`.execute(db);
  if (found.rows[0]?.present !== true) return new Set();
  const rows = await sql<{ name: string }>`select name from public.schema_migration`.execute(db);
  return new Set(rows.rows.map((row) => row.name));
}

// The check query with the digest of a redaction list (null: no list file is applied).
async function checkTriggers(
  db: QueryExecutorProvider,
  digest: string | null,
): Promise<TriggerProblem[]> {
  const saved = await sql<{
    path: string;
  }>`select pg_catalog.current_setting('search_path') as path`.execute(db);
  await sql`select pg_catalog.set_config('search_path', 'pg_catalog, pg_temp', true)`.execute(db);
  const result = await sql<TriggerProblem>`
  select r.table_name, r.problem from (
    select t.relname::text as table_name, e.name::text as problem
      from (select c.oid, c.relname,
              case when c.relname in ('audit_event', 'audit_change') then 'audit' else 'data' end
                as kind,
              (select coalesce(pg_catalog.string_agg(pg_catalog.convert_to(a.attname::text, 'UTF8')
                  || pg_catalog.decode('00', 'hex'), ''::bytea order by k.n), ''::bytea)
                 from pg_constraint p
                 cross join lateral pg_catalog.unnest(p.conkey) with ordinality as k(attnum, n)
                 join pg_attribute a on a.attrelid = p.conrelid and a.attnum = k.attnum
                where p.conrelid = c.oid and p.contype = 'p') as key_args
              from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r') as t
      join (values ('data', 'audit_row', 'public.audit_record_change()', 29),
          ('data', 'audit_truncate', 'public.audit_record_change()', 32),
          ('data', 'audit_delete_guard', 'public.audit_require_context()', 42),
          ('audit', 'audit_stamp', 'public.audit_stamp()', 7),
          ('audit', 'audit_guard_row', 'public.audit_guard_row()', 27),
          ('audit', 'audit_guard_stmt', 'public.audit_guard_stmt()', 58))
        as e(kind, name, fn, type) on e.kind = t.kind
     where not (t.relname = 'notification_log' and e.name = 'audit_row')
       and not exists (select 1 from pg_trigger g
        where g.tgrelid = t.oid and g.tgname = e.name
          and g.tgfoid = pg_catalog.to_regprocedure(e.fn) and g.tgtype = e.type
          and g.tgqual is null and pg_catalog.cardinality(g.tgattr::int2[]) = 0
          and g.tgenabled in ('O', 'A')
          and g.tgargs = case when e.name = 'audit_row' then t.key_args else ''::bytea end)
    union all
    select c.relname::text, 'audit_row_not_allowed'
      from pg_trigger g join pg_class c on c.oid = g.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'notification_log' and c.relkind = 'r'
       and g.tgname = 'audit_row'
    union all
    select v.name, 'missing'
      from (values ('audit_event'), ('audit_change')) as v(name)
     where not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname::text = v.name and c.relkind = 'r')
    union all
    select c.relname::text, 'unlogged'
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r' and c.relpersistence <> 'p'
    union all
    select n.nspname || '.' || c.relname, 'not_in_public'
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname <> 'public'
       and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'
    union all
    select c.relname::text, g.tgname::text
      from pg_trigger g join pg_class c on c.oid = g.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r' and not g.tgisinternal
       and g.tgname not in ('audit_stamp', 'audit_guard_row', 'audit_guard_stmt')
    union all
    select c.relname::text, 'rule:' || w.rulename
      from pg_rewrite w join pg_class c on c.oid = w.ev_class
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r'
    union all
    select 'audit_record_change'::text, 'redaction_list_changed'::text
     where not exists (select 1 from pg_proc p
        where p.oid = pg_catalog.to_regprocedure('public.audit_record_change()')
          and p.prosecdef
          and p.proconfig = array['search_path=public, pg_temp', 'TimeZone=UTC',
            'extra_float_digits=1']::text[]
          and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(
                pg_catalog.regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')), 'UTF8')), 'hex')
              = ${digest})
  ) as r
  order by r.table_name collate "C", r.problem collate "C"`.execute(db);
  await sql`select pg_catalog.set_config('search_path', ${saved.rows[0]?.path ?? ''}, true)`.execute(
    db,
  );
  return result.rows;
}

// `required`: the audit part is there, or comes with this file (AUDIT_MIGRATION is in the history
// at the start of the run, or is this file or a file before it in the run). Then a missing
// audit_ensure_triggers() is a failure too: a file must not drop the check with the function.
// `guardRequired`: the same for DELETE_GUARD_MIGRATION. Before it, the problem audit_delete_guard
// of a data table is not a failure (the query text stays the same as the function body). The
// problem of a trigger audit_delete_guard on an audit table is always a failure.
// `redactionMigration`: the file of the newest redaction list that is applied (in the history at
// the start of the run, or this file or a file before it in the run; redactionListFor). The check
// requires the digest of that list. With no list file, the problem redaction_list_changed is not
// a failure: the body of audit_record_change() is the body of an earlier file.
export async function ensureAuditTriggers(
  trx: Transaction<unknown>,
  migration: string,
  required: boolean,
  guardRequired: boolean,
  redactionMigration: string | undefined,
): Promise<void> {
  if (!required) return;
  const found = await sql<{
    present: boolean;
  }>`select pg_catalog.to_regprocedure('public.audit_ensure_triggers()') is not null as present`.execute(
    trx,
  );
  if (found.rows[0]?.present !== true) {
    throw new MigrationError('audit_trigger_disabled', {
      migration,
      detail: 'public.audit_ensure_triggers() is missing',
    });
  }
  await sql`select public.audit_ensure_triggers()`.execute(trx);
  const audit = new Set(['audit_event', 'audit_change']);
  const digest = listOf(redactionMigration)?.digest ?? null;
  const problems = (await checkTriggers(trx, digest)).filter(
    (p) =>
      (guardRequired || p.problem !== 'audit_delete_guard' || audit.has(p.table_name)) &&
      (redactionMigration !== undefined || p.problem !== 'redaction_list_changed'),
  );
  if (problems.length > 0) {
    // The names come from the catalog. The CLI redacts each line as for a PostgreSQL message.
    const detail = problems.map((p) => `${p.table_name}: ${p.problem}`).join(', ');
    throw new MigrationError('audit_trigger_disabled', { migration, detail });
  }
}
