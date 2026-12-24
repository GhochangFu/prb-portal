-- R1-108: the draft of a drive configuration (the editor of the admin console). Only the code of
-- packages/drive-config/src reads and changes these tables.
-- drive_config_draft holds 1 row for each draft: the drive code and the version that it is for, the
-- configuration as text (a valid JSON tree; the loader can refuse it), the version that it started
-- from, and the revision that each save makes higher. drive_config_draft_test_set holds the test
-- candidate file and the open points of each draft. It is a table of its own, because the audit
-- trigger copies the full row at each save. drive_config_draft_writer holds each person who made or
-- saved the draft: the second part of R1-108 uses it, so that no writer approves the version.
-- Rights: only prb_admin, the login of the admin group of the API (0032), has rights here. It can
-- read the 3 tables, insert a draft and its test set, and update config, revision, state,
-- updated_by and updated_at of a draft. There is no delete and no truncate: a wrong draft gets the
-- state discarded. prb_app, prb_read and prb_otp_dir have no right.
-- The trigger drive_config_draft_writer_set writes the writer rows, and it refuses a draft whose
-- last writer (at an insert also the creator) is not the person of the audit context. Limit: the
-- same login sets prb.actor_id. This stops a fault, not a full takeover of the login.
-- There is no foreign key to drive_database or to drive_config_version: the drive of a new draft
-- does not exist before its version 1 is recorded.
-- No column holds a secret: the redaction list does not change. The runner adds the triggers
-- audit_row (the primary key columns), audit_truncate and audit_delete_guard to the 3 tables after
-- this file.
-- The second part of R1-108 (0038) adds the states sent and recorded, and makes the index
-- drive_config_draft_one_open_key again for open and sent.

create table drive_config_draft (
  id uuid not null default gen_random_uuid(),
  drive_code text not null,
  version integer not null,
  state text not null default 'open',
  revision integer not null default 1,
  config text not null,
  source_drive_code text not null,
  source_version integer not null,
  source_content_hash text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  constraint drive_config_draft_pkey primary key (id),
  constraint drive_config_draft_drive_code_check check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_draft_version_check check (version between 1 and 999999),
  constraint drive_config_draft_state_check check (state in ('open', 'discarded')),
  constraint drive_config_draft_revision_check check (revision >= 1),
  constraint drive_config_draft_config_check check (octet_length(config) between 2 and 1048576),
  constraint drive_config_draft_source_drive_code_check
    check (source_drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_draft_source_version_check check (source_version between 1 and 999999),
  constraint drive_config_draft_source_content_hash_check
    check (source_content_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_draft_created_by_fkey foreign key (created_by) references staff_account (id),
  constraint drive_config_draft_updated_by_fkey foreign key (updated_by) references staff_account (id)
);
create unique index drive_config_draft_one_open_key on drive_config_draft (drive_code)
  where state = 'open';

create table drive_config_draft_test_set (
  draft_id uuid not null,
  candidates text not null,
  open_points text,
  constraint drive_config_draft_test_set_pkey primary key (draft_id),
  constraint drive_config_draft_test_set_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_draft_test_set_candidates_check
    check (octet_length(candidates) between 1 and 8388608),
  constraint drive_config_draft_test_set_open_points_check
    check (open_points is null or octet_length(open_points) <= 1048576)
);

create table drive_config_draft_writer (
  draft_id uuid not null,
  staff_id uuid not null,
  added_at timestamptz not null default now(),
  constraint drive_config_draft_writer_pkey primary key (draft_id, staff_id),
  constraint drive_config_draft_writer_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_draft_writer_staff_id_fkey foreign key (staff_id) references staff_account (id)
);

-- The writer rows (P19). Each insert, and each update that changes config, revision or updated_by:
-- the last writer (and the creator at an insert) must be the person of the audit context, and the
-- person gets a writer row. For each login. Security definer: no application login has an INSERT
-- right on drive_config_draft_writer.
create function drive_config_draft_writer_set() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor text := pg_catalog.lower(nullif(pg_catalog.btrim(
    pg_catalog.current_setting('prb.actor_id', true)), ''));
begin
  if TG_OP = 'UPDATE' and new.config = old.config and new.revision = old.revision
      and new.updated_by = old.updated_by then
    return null;
  end if;
  if v_actor is null or new.updated_by::text <> v_actor
      or (TG_OP = 'INSERT' and new.created_by::text <> v_actor) then
    raise exception 'drive_config_draft_actor_mismatch' using errcode = '42501';
  end if;
  insert into public.drive_config_draft_writer (draft_id, staff_id)
    values (new.id, new.updated_by)
    on conflict (draft_id, staff_id) do nothing;
  return null;
end $$;
revoke all on function drive_config_draft_writer_set() from public;

create trigger drive_config_draft_writer_set after insert or update on drive_config_draft
  for each row execute function drive_config_draft_writer_set();

revoke all on drive_config_draft, drive_config_draft_test_set, drive_config_draft_writer
  from public, prb_app, prb_read, prb_otp_dir;

grant select on drive_config_draft, drive_config_draft_test_set, drive_config_draft_writer to prb_admin;
grant insert (drive_code, version, config, source_drive_code, source_version, source_content_hash,
  created_by, updated_by) on drive_config_draft to prb_admin;
grant update (config, revision, state, updated_by, updated_at) on drive_config_draft to prb_admin;
grant insert (draft_id, candidates, open_points) on drive_config_draft_test_set to prb_admin;
-- No INSERT right on drive_config_draft_writer: the trigger above writes its rows.
