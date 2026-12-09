-- The record of each configuration version of a drive (design 8.3, 8.4). Item R1-10.
-- The table accepts INSERT only: a trigger refuses each UPDATE, DELETE and TRUNCATE, for each login
-- and also for a statement of the owner. Limit: the table owner (prb_owner) can still disable the
-- trigger with ALTER TABLE ... DISABLE TRIGGER and then change a row. Only the migration login is a
-- member of prb_owner. The audit triggers record such a change, unless the owner disables them too.
-- prb_app reads the table.
-- The migration runner adds the audit triggers audit_row (drive_code, version), audit_truncate and
-- audit_delete_guard after this file.
create table drive_config_version (
  drive_code    text        not null,
  version       integer     not null,
  content_hash  text        not null,
  content       text        not null,
  rules_version text        not null,
  recorded_at   timestamptz not null default now(),
  recorded_by   text        not null default session_user,
  constraint drive_config_version_pkey primary key (drive_code, version),
  constraint drive_config_version_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code) on delete restrict,
  constraint drive_config_version_version_check check (version between 1 and 999999),
  constraint drive_config_version_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'
    and content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')),
  constraint drive_config_version_content_size_check check (octet_length(content) <= 1048576),
  constraint drive_config_version_rules_version_check
    check (rules_version = drive_code || '.v' || version::text)
);
revoke all on drive_config_version from public, prb_app, prb_read;
grant select on drive_config_version to prb_app;

create function drive_config_version_insert_only() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  -- A TRUNCATE of an empty table removes no version record (for example the cascade of a
  -- TRUNCATE of drive_database in a test system). Each other UPDATE, DELETE and TRUNCATE fails.
  if tg_op = 'TRUNCATE' and not exists (select from public.drive_config_version) then
    return null;
  end if;
  raise exception 'drive_config_version_is_insert_only' using errcode = '42501';
end $$;
revoke all on function drive_config_version_insert_only() from public;

-- The triggers of 1 kind run in name order: audit_delete_guard runs before this trigger.
create trigger drive_config_version_insert_only
  before update or delete or truncate on drive_config_version
  for each statement execute function drive_config_version_insert_only();
