-- R1-92 (design §8.4): the re-check of a corrigendum reads the submitted applications of the drive.
-- 1,000,000 applications need minutes, so the admin API makes the list in a background run. The
-- row of drive_config_recheck is the run: `running`, then `awaiting_approval` (the list is
-- complete), or `failed`. A list from before this file has total null and no mark.
-- The new rights go to prb_admin only (the admin group). prb_app keeps its rights of 0012; the
-- withdrawal of those is R1-118. Nobody can delete a row. The runner adds the audit triggers to the
-- new table. No column holds a value of an application.
-- Run this file before the release of R1-92. The release before it works with these tables until the
-- first run: it knows no state `running` or `failed`.

alter table drive_config_recheck
  -- The applications of the drive at the list; during a run, the count to read.
  add column total        integer,
  -- Not checked, because PRB cancelled the application.
  add column cancelled    integer not null default 0,
  -- The new version does not refuse the application, and it has no result.
  add column undecided    integer not null default 0,
  -- Submitted, edited or cancelled after the list, and checked at the approval.
  add column late         integer not null default 0,
  -- The sum of the marks of the applications (drive_config_recheck_mark).
  add column marker_sum   bigint  not null default 0,
  add column heartbeat_at timestamptz,
  add column failure      text,
  drop constraint drive_config_recheck_state_check,
  add constraint drive_config_recheck_state_check
    check (state in ('running', 'failed', 'awaiting_approval', 'approved', 'refused', 'stale')),
  add constraint drive_config_recheck_failure_check check (
    (failure is not null) = (state = 'failed')
    and failure in ('source_unavailable', 'application_unreadable', 'version_unreadable',
      'interrupted', 'version_changed', 'internal')),
  add constraint drive_config_recheck_running_check
    check (state <> 'running' or heartbeat_at is not null),
  add constraint drive_config_recheck_counts_check
    check (least(total, cancelled, undecided, late, marker_sum) >= 0);
-- At most 1 run of a drive at the same time.
create unique index drive_config_recheck_one_running
  on drive_config_recheck (drive_code) where state = 'running';

-- An entry that is no longer true after the check of a late application. Each list ignores it.
alter table drive_config_recheck_item add column dropped boolean not null default false;

-- 1 byte for each row ID of `application` in the drive database: the byte n (from 0) of a chunk is
-- the ID chunk * 1000 + n + 1. Bits 0 to 3: the mark = 1 + the count of the edits + 1 when it is
-- cancelled (0: no submitted application). Bit 4: no result with the new version. Bit 5: cancelled.
create table drive_config_recheck_mark (
  recheck_id bigint  not null,
  chunk      integer not null,
  marks      bytea   not null,
  constraint drive_config_recheck_mark_pkey primary key (recheck_id, chunk),
  constraint drive_config_recheck_mark_recheck_id_fkey foreign key (recheck_id)
    references drive_config_recheck (id),
  constraint drive_config_recheck_mark_chunk_check check (chunk >= 0),
  constraint drive_config_recheck_mark_marks_check check (octet_length(marks) = 1000)
);

revoke all on drive_config_recheck_mark from public, prb_app, prb_read, prb_otp_dir;
grant select, insert, update (marks) on drive_config_recheck_mark to prb_admin;
grant update (total, checked, not_eligible, fee_changed, cancelled, undecided, late, marker_count,
  marker_sum, heartbeat_at, failure) on drive_config_recheck to prb_admin;
grant update (status, channel, age_result, failed_rules, old_fee_paise, old_fee_code,
  new_fee_paise, new_fee_code, difference_paise, dropped) on drive_config_recheck_item to prb_admin;

-- A list with a decision does not change (0012 had no right to change a count or an entry): its
-- counts, entries and marks are the record of what the PRB admin approved. The rule is for the
-- service logins; the lock on the list makes it true also against a decision at the same time.
create function drive_config_recheck_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_id bigint;
begin
  if session_user not in ('prb_admin', 'prb_app') then
    return new;
  end if;
  if tg_table_name = 'drive_config_recheck' then
    if old.state not in ('running', 'awaiting_approval') then
      raise exception 'drive_config_recheck_ended' using errcode = '42501';
    end if;
    return new;
  end if;
  v_id := new.recheck_id;
  perform 1 from public.drive_config_recheck r
    where r.id = v_id and r.state in ('running', 'awaiting_approval') for share;
  if not found then
    raise exception 'drive_config_recheck_ended' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_recheck_guard() from public;
create trigger drive_config_recheck_guard before update on drive_config_recheck
  for each row execute function drive_config_recheck_guard();
create trigger drive_config_recheck_item_guard before update on drive_config_recheck_item
  for each row execute function drive_config_recheck_guard();
create trigger drive_config_recheck_mark_guard before insert or update on drive_config_recheck_mark
  for each row execute function drive_config_recheck_guard();
