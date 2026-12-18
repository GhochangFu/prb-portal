-- R1-65: the result of each run of the hourly anchor job, 1 row for each database and audit table.
-- It is not evidence: the anchor objects in the write-once store are. R1-43: the first seq of a
-- windowed chain check. The runner adds audit_row (argument id), audit_truncate and
-- audit_delete_guard to audit_anchor_run after this file.
create table audit_anchor_run (
  id            bigint      generated always as identity,
  run_id        uuid        not null,
  run_at        timestamptz not null,
  database_name text,
  table_name    text,
  status        text        not null,
  last_seq      bigint,
  error_code    text,
  recorded_at   timestamptz not null default now(),
  constraint audit_anchor_run_pkey primary key (id),
  constraint audit_anchor_run_run_chain_key unique (run_id, database_name, table_name),
  constraint audit_anchor_run_database_name_check check (database_name ~ '^[a-z0-9_]{1,63}$'),
  constraint audit_anchor_run_table_name_check
    check (table_name in ('audit_event', 'audit_change')),
  constraint audit_anchor_run_status_check check (status in ('anchored', 'skipped',
    'unavailable', 'failed', 'not_put', 'run_failed')),
  constraint audit_anchor_run_error_code_check check (error_code in ('lock_timeout',
    'table_failed', 'bucket_not_write_once', 'storage_error', 'central_failed',
    'anchor_invalid')),
  constraint audit_anchor_run_chain_check check (
    (status = 'run_failed') = (database_name is null)
    and (status = 'run_failed') = (table_name is null)),
  constraint audit_anchor_run_last_seq_check
    check (last_seq is null or (status = 'anchored' and last_seq >= 1)),
  constraint audit_anchor_run_error_check
    check ((error_code is not null) = (status in ('failed', 'not_put', 'run_failed')))
);
create index audit_anchor_run_chain_idx
  on audit_anchor_run (database_name, table_name, run_at desc, id desc);
create index audit_anchor_run_anchored_idx
  on audit_anchor_run (database_name, table_name, run_at desc, id desc)
  where status = 'anchored';
revoke all on audit_anchor_run from public, prb_app, prb_read;
grant select, insert on audit_anchor_run to prb_app;

alter table audit_chain_check add column first_checked_seq bigint;
