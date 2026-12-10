-- R1-29: the publish of a configuration version (design 8.3, 8.4: 2-person approval, publish,
-- corrigendum with a re-check of the applications). Only the code of packages/drive-config/src
-- reads and changes these tables.
-- drive_config_test_set holds the test candidate file of each recorded version (and the open
-- points). It accepts INSERT only, as drive_config_version: only the command `drive-config record`
-- with the migration login writes it. Limit: the table owner (prb_owner) can still disable the
-- trigger with ALTER TABLE ... DISABLE TRIGGER and then change a row.
-- drive_config_publish holds the publish state of each version. drive_config_recheck holds each
-- re-check of the applications for a corrigendum, and drive_config_recheck_item its entries.
-- No column holds a secret: the redaction list does not change. The candidate file has only
-- made-up candidates (planner decision P12). The runner adds the triggers audit_row (the primary
-- key columns), audit_truncate and audit_delete_guard to the 4 tables after this file.

create table drive_config_test_set (
  drive_code  text        not null,
  version     integer     not null,
  candidates  text        not null,
  open_points text,
  recorded_at timestamptz not null default now(),
  constraint drive_config_test_set_pkey primary key (drive_code, version),
  constraint drive_config_test_set_drive_code_version_fkey foreign key (drive_code, version)
    references drive_config_version (drive_code, version),
  constraint drive_config_test_set_candidates_check
    check (octet_length(candidates) between 1 and 8388608),
  constraint drive_config_test_set_open_points_check
    check (open_points is null or octet_length(open_points) <= 1048576)
);

create function drive_config_test_set_insert_only() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  -- A TRUNCATE of an empty table removes no test set (for example the cascade of a TRUNCATE of
  -- drive_database in a test system). Each other UPDATE, DELETE and TRUNCATE fails.
  if tg_op = 'TRUNCATE' and not exists (select from public.drive_config_test_set) then
    return null;
  end if;
  raise exception 'drive_config_test_set_is_insert_only' using errcode = '42501';
end $$;
revoke all on function drive_config_test_set_insert_only() from public;

-- The triggers of 1 kind run in name order: audit_delete_guard runs before this trigger.
create trigger drive_config_test_set_insert_only
  before update or delete or truncate on drive_config_test_set
  for each statement execute function drive_config_test_set_insert_only();

-- 1 row for each version that a super admin prepared. The approval is by a second person
-- (decided_by is not prepared_by). A drive has at most 1 published version and at most 1 version
-- in progress (prepared, approved or awaiting_recheck).
create table drive_config_publish (
  drive_code     text        not null,
  version        integer     not null,
  state          text        not null,
  content_hash   text        not null,
  prepared_by    uuid        not null,
  prepared_at    timestamptz not null,
  decided_by     uuid,
  decided_at     timestamptz,
  refusal_reason text,
  published_by   uuid,
  published_at   timestamptz,
  live_at        timestamptz,
  superseded_at  timestamptz,
  constraint drive_config_publish_pkey primary key (drive_code, version),
  constraint drive_config_publish_drive_code_version_fkey foreign key (drive_code, version)
    references drive_config_version (drive_code, version),
  constraint drive_config_publish_prepared_by_fkey foreign key (prepared_by)
    references staff_account (id),
  constraint drive_config_publish_decided_by_fkey foreign key (decided_by)
    references staff_account (id),
  constraint drive_config_publish_published_by_fkey foreign key (published_by)
    references staff_account (id),
  constraint drive_config_publish_state_check check (state in ('prepared', 'approved', 'refused',
    'awaiting_recheck', 'recheck_refused', 'published', 'superseded')),
  constraint drive_config_publish_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_publish_refusal_reason_check
    check (refusal_reason is null or char_length(refusal_reason) between 1 and 1000),
  constraint drive_config_publish_two_persons check (decided_by is distinct from prepared_by),
  constraint drive_config_publish_decided check ((decided_by is null) = (decided_at is null))
);
create unique index drive_config_publish_one_published
  on drive_config_publish (drive_code) where state = 'published';
create unique index drive_config_publish_one_in_progress
  on drive_config_publish (drive_code)
  where state in ('prepared', 'approved', 'awaiting_recheck');

-- 1 row for each re-check list of a corrigendum (from the published version to the new version):
-- the counts, the marker of the applications (count and highest ID) and the decision of the PRB
-- admin. A drive and version have at most 1 open list (awaiting_approval).
create table drive_config_recheck (
  id             bigint      generated always as identity,
  drive_code     text        not null,
  from_version   integer     not null,
  to_version     integer     not null,
  state          text        not null,
  made_at        timestamptz not null,
  checked        integer     not null,
  not_eligible   integer     not null,
  fee_changed    integer     not null,
  other_version  integer     not null,
  marker_count   integer     not null,
  marker_last_id text,
  decided_by     uuid,
  decided_at     timestamptz,
  reason         text,
  constraint drive_config_recheck_pkey primary key (id),
  constraint drive_config_recheck_drive_code_to_version_fkey foreign key (drive_code, to_version)
    references drive_config_publish (drive_code, version),
  constraint drive_config_recheck_decided_by_fkey foreign key (decided_by)
    references staff_account (id),
  constraint drive_config_recheck_to_version_check check (to_version > from_version),
  constraint drive_config_recheck_state_check
    check (state in ('awaiting_approval', 'approved', 'refused', 'stale')),
  constraint drive_config_recheck_checked_check check (checked >= 0),
  constraint drive_config_recheck_not_eligible_check check (not_eligible >= 0),
  constraint drive_config_recheck_fee_changed_check check (fee_changed >= 0),
  constraint drive_config_recheck_other_version_check check (other_version >= 0),
  constraint drive_config_recheck_marker_count_check check (marker_count >= 0),
  constraint drive_config_recheck_reason_check
    check (reason is null or char_length(reason) between 1 and 1000)
);
create unique index drive_config_recheck_one_open
  on drive_config_recheck (drive_code, to_version) where state = 'awaiting_approval';

-- 1 row for each application of a re-check list that is no longer eligible or whose fee changes.
create table drive_config_recheck_item (
  recheck_id       bigint not null,
  application_id   text   not null,
  kind             text   not null,
  status           text   not null,
  channel          text,
  age_result       text,
  failed_rules     jsonb,
  old_fee_paise    bigint,
  old_fee_code     text,
  new_fee_paise    bigint,
  new_fee_code     text,
  difference_paise bigint,
  constraint drive_config_recheck_item_pkey primary key (recheck_id, application_id, kind),
  constraint drive_config_recheck_item_recheck_id_fkey foreign key (recheck_id)
    references drive_config_recheck (id),
  constraint drive_config_recheck_item_application_id_check
    check (application_id ~ '^[A-Za-z0-9-]{1,40}$'),
  constraint drive_config_recheck_item_kind_check check (kind in ('not_eligible', 'fee_change')),
  constraint drive_config_recheck_item_status_check check (status in ('draft', 'submitted')),
  constraint drive_config_recheck_item_channel_check check (channel in ('online', 'esahaj'))
);

-- prb_app reads the 4 tables and adds rows to drive_config_publish, drive_config_recheck and
-- drive_config_recheck_item. The UPDATE rights are column rights: only the columns that a state
-- change of the publish store writes.
-- drive_config_publish: each column except the key (drive_code, version), so a row cannot move to
-- another version. A new prepare of a version in the state refused or recheck_refused writes
-- content_hash, prepared_by and prepared_at again, and clears decided_by, decided_at,
-- refusal_reason, published_by and published_at. Each other step writes state and its own
-- columns of the list.
-- drive_config_recheck: only state and the decision (decided_by, decided_at, reason). The drive,
-- the 2 versions, the time, the counts and the marker of a list do not change after the insert.
-- drive_config_recheck_item: no UPDATE right (an item does not change).
-- prb_app cannot write a version or a test set, and it cannot remove a row. prb_read has no right.
-- Each right is explicit (0002: no default rights). The identity column of drive_config_recheck
-- needs no right on its sequence.
revoke all on drive_config_test_set, drive_config_publish, drive_config_recheck,
  drive_config_recheck_item from public, prb_app, prb_read;
grant select on drive_config_test_set to prb_app;
grant select, insert on drive_config_publish, drive_config_recheck, drive_config_recheck_item
  to prb_app;
grant update (state, content_hash, prepared_by, prepared_at, decided_by, decided_at,
  refusal_reason, published_by, published_at, live_at, superseded_at)
  on drive_config_publish to prb_app;
grant update (state, decided_by, decided_at, reason) on drive_config_recheck to prb_app;
