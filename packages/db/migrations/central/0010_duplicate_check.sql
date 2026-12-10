-- R1-08: the duplicate check of the candidate accounts (design §7, §6.1, §10, §14.2, §15, §16).
-- duplicate_entry holds 1 row for each pair of accounts that the check found (the queue of the
-- PRB user), with its decision. candidate_link holds 1 row for each confirmed pair: the accounts
-- are linked, not merged. duplicate_check_work holds the work items of the worker: the trigger
-- duplicate_check_enqueue writes 1 row in the transaction of a save of a new father's name or
-- mother's name (an outbox row in PostgreSQL, design §15). Only the code of packages/duplicates/src reads and
-- changes these tables. No column holds a secret: the redaction list does not change. The runner
-- adds the triggers audit_row (argument id), audit_truncate and audit_delete_guard to the 3 tables
-- after this file.

-- A pair is in the canonical order (account_a < account_b, the order of the uuid type): a pair of
-- 1 account and a second row of the same pair are not possible. An open row has no decision; a
-- decided row has the time, the staff member and the reason of the decision.
create table duplicate_entry (
  id              uuid        not null,
  account_a       uuid        not null,
  account_b       uuid        not null,
  score           smallint    not null,
  match_fields    jsonb       not null,
  status          text        not null,
  detected_at     timestamptz not null,
  decided_at      timestamptz,
  decided_by      uuid,
  decision_reason text,
  constraint duplicate_entry_pkey primary key (id),
  constraint duplicate_entry_pair_key unique (account_a, account_b),
  constraint duplicate_entry_account_a_fkey foreign key (account_a)
    references candidate_account (id),
  constraint duplicate_entry_account_b_fkey foreign key (account_b)
    references candidate_account (id),
  constraint duplicate_entry_decided_by_fkey foreign key (decided_by)
    references staff_account (id),
  constraint duplicate_entry_order_check check (account_a < account_b),
  constraint duplicate_entry_score_check check (score between 0 and 100),
  constraint duplicate_entry_status_check
    check (status in ('open', 'duplicate', 'not_duplicate')),
  constraint duplicate_entry_decision_check check (
    (status = 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 0)
    or (status <> 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 3)),
  constraint duplicate_entry_reason_check
    check (decision_reason is null or char_length(decision_reason) between 1 and 1000)
);
create index duplicate_entry_queue_idx on duplicate_entry (status, detected_at, id);
create index duplicate_entry_account_b_idx on duplicate_entry (account_b);

-- 1 link for each confirmed pair (and for each entry). A link is never changed or removed.
create table candidate_link (
  id        uuid        not null,
  account_a uuid        not null,
  account_b uuid        not null,
  entry_id  uuid        not null,
  linked_at timestamptz not null,
  linked_by uuid        not null,
  constraint candidate_link_pkey primary key (id),
  constraint candidate_link_pair_key unique (account_a, account_b),
  constraint candidate_link_entry_id_key unique (entry_id),
  constraint candidate_link_account_a_fkey foreign key (account_a)
    references candidate_account (id),
  constraint candidate_link_account_b_fkey foreign key (account_b)
    references candidate_account (id),
  constraint candidate_link_entry_id_fkey foreign key (entry_id) references duplicate_entry (id),
  constraint candidate_link_linked_by_fkey foreign key (linked_by) references staff_account (id),
  constraint candidate_link_order_check check (account_a < account_b)
);
create index candidate_link_account_b_idx on candidate_link (account_b);

-- A work item: the account whose father's name or mother's name changed. The worker sets
-- processed_at.
create table duplicate_check_work (
  id           bigint      generated always as identity,
  account_id   uuid        not null,
  created_at   timestamptz not null default now(),
  processed_at timestamptz,
  constraint duplicate_check_work_pkey primary key (id),
  constraint duplicate_check_work_account_id_fkey foreign key (account_id)
    references candidate_account (id)
);
create index duplicate_check_work_pending_idx on duplicate_check_work (id)
  where processed_at is null;

-- The search of the check: the accounts with the same date of birth (design §15, the peak).
create index candidate_account_date_of_birth_idx on candidate_account (date_of_birth);

-- prb_app can read and add rows, and change only the columns of a decision and of a processed
-- work item. It cannot change a link, and it cannot remove a row. Each right is explicit (0002: no
-- default rights).
revoke all on duplicate_entry, candidate_link, duplicate_check_work from public, prb_app, prb_read;
grant select, insert on duplicate_entry, candidate_link, duplicate_check_work to prb_app;
grant update (status, decided_at, decided_by, decision_reason) on duplicate_entry to prb_app;
grant update (processed_at) on duplicate_check_work to prb_app;
grant select on duplicate_entry, candidate_link, duplicate_check_work to prb_read;

-- A new or different father's name or mother's name that is not null makes 1 work item, in the
-- transaction of the save (also when both names change). The function runs with the rights of
-- the caller (prb_app has INSERT on the work table). The name and the date of birth start no
-- check: no route changes them (R1-12 Q1).
create function duplicate_check_enqueue() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if (new.father_name is not null
      and (TG_OP = 'INSERT' or new.father_name is distinct from old.father_name))
     or (new.mother_name is not null
      and (TG_OP = 'INSERT' or new.mother_name is distinct from old.mother_name)) then
    insert into public.duplicate_check_work (account_id) values (new.account_id);
  end if;
  return null;
end $$;
revoke all on function duplicate_check_enqueue() from public;
create trigger duplicate_check_enqueue after insert or update of father_name, mother_name
  on candidate_profile for each row execute function duplicate_check_enqueue();

-- A grant with no drive (only for a code whose only scope is `all`; the catalogue of
-- packages/staff decides). It has no board and no venue, and it is active 1 time for each account
-- and code.
alter table staff_permission_grant alter column drive_code drop not null;
alter table staff_permission_grant add constraint staff_permission_grant_no_drive_check
  check (drive_code is not null or (board_code is null and venue_code is null));
create unique index staff_permission_grant_all_key on staff_permission_grant (account_id, code)
  where revoked_at is null and drive_code is null;
