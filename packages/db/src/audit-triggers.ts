// The data triggers of the audit log (design 14.2). The runner calls ensureAuditTriggers after
// each migration file: each new data table gets its triggers, and a file that leaves an audit
// trigger missing, changed or disabled fails. The SQL functions are in migration 0002. Central
// migration 0004 replaces audit_ensure_triggers() and audit_trigger_problems() (lead change L9).
// Migration 0006 (R1-06) replaces audit_record_change() and audit_trigger_problems(): the
// redaction list. The staff file (R1-07) replaces them again with a longer list: each file of
// REDACTION_STEPS has its own list and digest.
import { createHash } from 'node:crypto';
import { sql, type QueryExecutorProvider, type Transaction } from 'kysely';
import { MigrationError } from './errors.js';

// The file that makes the audit log. From this file on, each file is checked.
export const AUDIT_MIGRATION = '0002_audit_log';
// The file that makes the trigger audit_delete_guard (R1-42). From this file on, the check
// requires the guard on each data table. A file before it does not need the guard.
export const DELETE_GUARD_MIGRATION = '0005_audit_delete_guard';
// The file that makes the redaction. From this file on, the check requires the fixed function body
// and header of audit_record_change().
export const REDACTION_MIGRATION = '0006_audit_redaction';

// The file that makes the staff tables (R1-07). The only place of its name: each test reads it
// from this constant.
export const STAFF_ACCOUNT_MIGRATION = '0008_staff_account';

// A redaction list: fixed pairs of table and column. The trigger writes a marker
// {"redacted": true, "changed": <boolean>} in old_row and new_row in place of the value.
export interface RedactionStep {
  // The file that replaces audit_record_change() with this list.
  migration: string;
  columns: readonly (readonly [table: string, column: string])[];
}

// 1 step for each file that changes the list, in the order of the file names. A database has the
// list of its newest applied step. A drive database never has a central step. The list of a later
// step contains the pairs of each earlier step. A later item that adds a pair adds a step and a
// new file: it does not change an earlier step.
export const REDACTION_STEPS: readonly RedactionStep[] = [
  { migration: REDACTION_MIGRATION, columns: [['candidate_account', 'password_hash']] },
  {
    migration: STAFF_ACCOUNT_MIGRATION,
    columns: [
      ['candidate_account', 'password_hash'],
      ['staff_account', 'password_hash'],
      ['staff_account', 'totp_secret_enc'],
      ['staff_recovery_code', 'code_hash'],
    ],
  },
];

function stepAt(index: number): RedactionStep {
  const step = REDACTION_STEPS[index];
  if (step === undefined) throw new Error('audit redaction steps: no step');
  return step;
}

// The list of the newest step (the central database with all files).
export const AUDIT_REDACTED_COLUMNS: readonly (readonly [table: string, column: string])[] = stepAt(
  REDACTION_STEPS.length - 1,
).columns;

// A plain lower-case SQL name. The names go into the function text as literals.
const PLAIN_NAME = /^[a-z_][a-z0-9_]*$/;

// The body of public.audit_record_change() (the text between the 2 `$$`), made from the list. An
// empty list gives the body of 0005 without its comments: no redaction block. Keep it the same as
// the body in the files 0006 (the unit test compares them). The body has no comment: the digest
// makes each newline 1 space, so code behind a `--` could be moved onto the comment line with the
// same digest.
export function auditRecordChangeSource(
  columns: readonly (readonly [string, string])[] = AUDIT_REDACTED_COLUMNS,
): string {
  for (const [table, column] of columns) {
    if (!PLAIN_NAME.test(table) || !PLAIN_NAME.test(column)) {
      throw new Error('audit redaction list: a name is not a plain lower-case SQL name');
    }
  }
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
  if session_user = 'prb_app' or TG_OP in ('DELETE', 'TRUNCATE') then
    v_actor_role := nullif(pg_catalog.current_setting('prb.actor_role', true), '');
    if v_actor_role is null and session_user = 'prb_app' then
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

// The expected digest of audit_record_change() of a database: the digest of the list of the last
// step whose file is in `applied`. With no such file, the digest of the first step: a state
// before REDACTION_MIGRATION then gives the problem redaction_list_changed, as before R1-07.
export function redactionDigestOf(applied: Iterable<string>): string {
  const names = new Set(applied);
  let step = stepAt(0);
  for (const each of REDACTION_STEPS) {
    if (names.has(each.migration)) step = each;
  }
  return auditFunctionDigest(auditRecordChangeSource(step.columns));
}

// The names of the applied files of the database (the history of the runner). No history table:
// no name.
async function appliedNames(db: QueryExecutorProvider): Promise<string[]> {
  const found = await sql<{
    present: boolean;
  }>`select pg_catalog.to_regclass('public.schema_migration') is not null as present`.execute(db);
  if (found.rows[0]?.present !== true) return [];
  const rows = await sql<{ name: string }>`select name from public.schema_migration`.execute(db);
  return rows.rows.map((row) => row.name);
}

export interface TriggerProblem {
  table_name: string;
  problem: string;
}

// The trigger check (finding I2): one fixed text, the same as the body of audit_trigger_problems()
// of migration 0006 (central and drive; a drive has no table notification_log) and of the staff
// file, with the parameter `expected` in the place of the digest. R1-06: the problem
// redaction_list_changed of audit_record_change when the digest of its body is not the expected
// digest, when it is not security definer, or when its settings are not the settings of 0006.
// R1-07: `redactionDigest` is the expected digest (redactionDigestOf of the applied files). The
// runner always gives it. Not given: the function reads the names of public.schema_migration of
// the database (the login must be able to read that table). R1-42: the trigger
// audit_delete_guard (before delete or truncate, for each statement) is required on each data
// table; its problem name is audit_delete_guard. It reads only
// the catalog, so a migration file cannot switch it off by a change of a function. It runs with
// search_path pg_catalog, pg_temp: a file cannot put its own objects in front of the catalog.
// Call it in a transaction; the search_path is restored after it.
// Owner decision O5 (R1-05): the table notification_log has no trigger audit_row. Its
// audit_truncate stays required, and a trigger audit_row on it is the problem
// audit_row_not_allowed (lead change L9). The exception is a fixed name: a file cannot add one.
export async function auditTriggerProblems(
  db: QueryExecutorProvider,
  redactionDigest?: string,
): Promise<TriggerProblem[]> {
  const expected = redactionDigest ?? redactionDigestOf(await appliedNames(db));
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
              = ${expected})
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
// `redactionDigest`: the expected digest of audit_record_change() (redactionDigestOf of the files
// that are applied, with this file). null: before REDACTION_MIGRATION. Then the problem
// redaction_list_changed is not a failure: the body of audit_record_change() is the body of an
// earlier file.
export async function ensureAuditTriggers(
  trx: Transaction<unknown>,
  migration: string,
  required: boolean,
  guardRequired: boolean,
  redactionDigest: string | null,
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
  const problems = (
    await auditTriggerProblems(trx, redactionDigest ?? redactionDigestOf([]))
  ).filter(
    (p) =>
      (guardRequired || p.problem !== 'audit_delete_guard' || audit.has(p.table_name)) &&
      (redactionDigest !== null || p.problem !== 'redaction_list_changed'),
  );
  if (problems.length > 0) {
    // The names come from the catalog. The CLI redacts each line as for a PostgreSQL message.
    const detail = problems.map((p) => `${p.table_name}: ${p.problem}`).join(', ');
    throw new MigrationError('audit_trigger_disabled', { migration, detail });
  }
}
