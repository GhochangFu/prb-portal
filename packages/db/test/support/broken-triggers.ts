// Migration texts that break the audit triggers (TC-R1-03-31). Each text is one test migration
// file. `problems` are the rows of the trigger check right after the text; `detail` is the detail
// of the runner error (MigrationError 'audit_trigger_disabled').
export interface Problem {
  table_name: string;
  problem: string;
}

export interface BrokenState {
  file: string; // the migration file name without .sql
  sql: string;
  problems: Problem[];
  detail: string;
}

const APPLICATION_ROW: Problem[] = [{ table_name: 'application', problem: 'audit_row' }];
const APPLICATION_TRUNCATE: Problem[] = [{ table_name: 'application', problem: 'audit_truncate' }];
const DRIVE_DATABASE_ROW: Problem[] = [{ table_name: 'drive_database', problem: 'audit_row' }];
const NOT_IN_PUBLIC: Problem[] = [{ table_name: 's.t', problem: 'not_in_public' }];
const NO_ENSURE = 'public.audit_ensure_triggers() is missing';

// Drive database: table application, primary key id.
export const DRIVE_BROKEN: BrokenState[] = [
  {
    file: '9220_test_row_insert_only',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert on application for each row execute function audit_record_change('id');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9221_test_row_when_false',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row when (false) execute function audit_record_change('id');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9222_test_row_update_of',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert or update of name or delete on application for each row execute function audit_record_change('id');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9223_test_row_other_function',
    sql: "create function t_noop() returns trigger language plpgsql as $$ begin return null; end $$; drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row execute function t_noop('id');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9224_test_row_wrong_key_disabled',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row execute function audit_record_change('application_no'); alter table application disable trigger audit_row;",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9225_test_truncate_before',
    sql: 'drop trigger audit_truncate on application; create trigger audit_truncate before truncate on application for each statement execute function audit_record_change();',
    problems: APPLICATION_TRUNCATE,
    detail: 'application: audit_truncate',
  },
  {
    file: '9226_test_truncate_other_function',
    sql: 'create function t_noop() returns trigger language plpgsql as $$ begin return null; end $$; drop trigger audit_truncate on application; create trigger audit_truncate after truncate on application for each statement execute function t_noop();',
    problems: APPLICATION_TRUNCATE,
    detail: 'application: audit_truncate',
  },
  {
    file: '9227_test_drop_ensure',
    sql: 'drop function audit_ensure_triggers(); alter table application disable trigger audit_row;',
    problems: APPLICATION_ROW,
    detail: NO_ENSURE,
  },
  {
    file: '9228_test_fake_problems',
    sql: "create or replace function audit_trigger_problems() returns table (table_name text, problem text) language sql set search_path = pg_catalog, pg_temp as $$ select 'x'::text, 'y'::text where false $$; alter table application disable trigger audit_row;",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9229_test_other_schema',
    sql: 'create schema s; create table s.t (id int primary key);',
    problems: NOT_IN_PUBLIC,
    detail: 's.t: not_in_public',
  },
  // A wrong key and one other fault: the runner must not repair it (only a key fault is repaired).
  {
    file: '9234_test_row_wrong_key_insert_only',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert on application for each row execute function audit_record_change('application_no');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9235_test_row_wrong_key_when_false',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row when (false) execute function audit_record_change('application_no');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9236_test_row_wrong_key_update_of',
    sql: "drop trigger audit_row on application; create trigger audit_row after insert or update of name or delete on application for each row execute function audit_record_change('application_no');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9237_test_row_wrong_key_other_function',
    sql: "create function t_noop() returns trigger language plpgsql as $$ begin return null; end $$; drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row execute function t_noop('application_no');",
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  // Objects in front of the catalog: a temporary view (pg_temp is searched first when the
  // search_path does not name it), and a view of schema public with pg_catalog after public.
  {
    file: '9238_test_temp_catalog_view',
    sql: 'create temporary view pg_trigger as select tgrelid, tgname, tgfoid, tgtype, tgqual, tgattr, \'O\'::"char" as tgenabled, tgargs from pg_catalog.pg_trigger; alter table application disable trigger audit_row;',
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  {
    file: '9239_test_public_catalog_view',
    sql: 'set local search_path = public, pg_catalog; create view pg_trigger as select tgrelid, tgname, tgfoid, tgtype, tgqual, tgattr, \'O\'::"char" as tgenabled, tgargs from pg_catalog.pg_trigger; alter table application disable trigger audit_row;',
    problems: APPLICATION_ROW,
    detail: 'application: audit_row',
  },
  // An audit table has exactly its 3 triggers and no rule.
  {
    file: '9240_test_audit_extra_trigger',
    sql: 'create function t_drop_row() returns trigger language plpgsql as $$ begin return null; end $$; create trigger zz_drop before insert on audit_change for each row execute function t_drop_row();',
    problems: [{ table_name: 'audit_change', problem: 'zz_drop' }],
    detail: 'audit_change: zz_drop',
  },
  {
    file: '9241_test_audit_rule',
    sql: 'create rule r as on insert to audit_change do instead nothing;',
    problems: [{ table_name: 'audit_change', problem: 'rule:r' }],
    detail: 'audit_change: rule:r',
  },
  // The audit tables are the 2 permanent base tables audit_event and audit_change of schema
  // public. A renamed audit table is a data table (it gets the data triggers from the runner).
  {
    file: '9243_test_audit_view',
    sql: 'alter table audit_change rename to audit_change_x; create function t_sink() returns trigger language plpgsql as $$ begin return null; end $$; create view audit_change as select * from audit_change_x; create trigger audit_stamp instead of insert on audit_change for each row execute function t_sink();',
    problems: [
      { table_name: 'audit_change', problem: 'missing' },
      { table_name: 'audit_change_x', problem: 'audit_delete_guard' },
      { table_name: 'audit_change_x', problem: 'audit_row' },
      { table_name: 'audit_change_x', problem: 'audit_truncate' },
    ],
    detail: 'audit_change: missing',
  },
  // The same view with a trigger of another name: only the 2 base tables can have an extra trigger.
  {
    file: '9247_test_audit_view_other_trigger',
    sql: 'alter table audit_change rename to audit_change_x; create function t_sink() returns trigger language plpgsql as $$ begin return null; end $$; create view audit_change as select * from audit_change_x; create trigger zz_sink instead of insert on audit_change for each row execute function t_sink();',
    problems: [
      { table_name: 'audit_change', problem: 'missing' },
      { table_name: 'audit_change_x', problem: 'audit_delete_guard' },
      { table_name: 'audit_change_x', problem: 'audit_row' },
      { table_name: 'audit_change_x', problem: 'audit_truncate' },
    ],
    detail: 'audit_change: missing',
  },
  {
    file: '9244_test_audit_unlogged',
    sql: 'alter table audit_change set unlogged;',
    problems: [{ table_name: 'audit_change', problem: 'unlogged' }],
    detail: 'audit_change: unlogged',
  },
  {
    file: '9245_test_audit_renamed',
    sql: 'alter table audit_event rename to audit_event_x;',
    problems: [
      { table_name: 'audit_event', problem: 'missing' },
      { table_name: 'audit_event_x', problem: 'audit_delete_guard' },
      { table_name: 'audit_event_x', problem: 'audit_row' },
      { table_name: 'audit_event_x', problem: 'audit_truncate' },
    ],
    detail: 'audit_event: missing',
  },
];

// The file of DRIVE_BROKEN that replaces the check function of the database: the database
// function gives no row after it, only the runner query does.
export const REPLACES_CHECK = '9228_test_fake_problems';

// An enabled audit_row whose only fault is the key: the check reports it, and the runner repairs it
// with the key of the table (as after a key change). Not an error (ruling 1).
export const WRONG_KEY: BrokenState = {
  file: '9230_test_row_wrong_key',
  sql: "drop trigger audit_row on application; create trigger audit_row after insert or update or delete on application for each row execute function audit_record_change('application_no');",
  problems: APPLICATION_ROW,
  detail: '',
};

// Central database: table drive_database, primary key drive_code.
export const CENTRAL_BROKEN: BrokenState[] = [
  {
    file: '9020_test_row_insert_only',
    sql: "drop trigger audit_row on drive_database; create trigger audit_row after insert on drive_database for each row execute function audit_record_change('drive_code');",
    problems: DRIVE_DATABASE_ROW,
    detail: 'drive_database: audit_row',
  },
  {
    file: '9027_test_drop_ensure',
    sql: 'drop function audit_ensure_triggers(); alter table drive_database disable trigger audit_row;',
    problems: DRIVE_DATABASE_ROW,
    detail: NO_ENSURE,
  },
  {
    file: '9028_test_fake_problems',
    sql: "create or replace function audit_trigger_problems() returns table (table_name text, problem text) language sql set search_path = pg_catalog, pg_temp as $$ select 'x'::text, 'y'::text where false $$; alter table drive_database disable trigger audit_row;",
    problems: DRIVE_DATABASE_ROW,
    detail: 'drive_database: audit_row',
  },
  {
    file: '9029_test_other_schema',
    sql: 'create schema s; create table s.t (id int primary key);',
    problems: NOT_IN_PUBLIC,
    detail: 's.t: not_in_public',
  },
];
