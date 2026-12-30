-- R1-152 (owner decision after the demonstration of 2026-12-29): a candidate can change the name and
-- the date of birth until the first submitted application (until now: no route changed them, R1-12
-- Q1). The API looks for a submitted application in the drive databases before the write; this
-- database does not know it. prb_app gets the update of these 2 columns only. prb_read has the
-- select of both already (0007).
grant update (name, date_of_birth) on candidate_account to prb_app;

-- 1 work item: the name or the date of birth of the account changed (not only a name of a parent).
alter table duplicate_check_work add column identity_changed boolean not null default false;
create index duplicate_check_work_identity_idx on duplicate_check_work (account_id)
  where identity_changed;

-- The duplicate check compares the name and the date of birth, so a change of 1 or both makes 1 work
-- item, in the transaction of the save (as 0010 for the names of the parents). The function runs
-- with the rights of the caller (prb_app has INSERT on the work table). The same values make none.
create function duplicate_check_enqueue_identity() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if new.name is distinct from old.name or new.date_of_birth is distinct from old.date_of_birth then
    insert into public.duplicate_check_work (account_id, identity_changed) values (new.id, true);
  end if;
  return null;
end $$;
revoke all on function duplicate_check_enqueue_identity() from public;
create trigger duplicate_check_enqueue_identity after update of name, date_of_birth
  on candidate_account for each row execute function duplicate_check_enqueue_identity();

-- Owner answer Q4 of R1-152: a pair with the decision not_duplicate opens again when it matches
-- after such a change. The entry row stays; the check writes the new detection (the old decision is
-- in the audit log, and `reopened` tells the staff that there was one). A pair that was unlinked can then get a new link, so only the active link of a
-- pair and of an entry is unique. The rows of the old links stay for the history.
alter table duplicate_entry add column reopened boolean not null default false;
grant update (score, match_fields, detected_at, reopened) on duplicate_entry to prb_app;
alter table candidate_link
  drop constraint candidate_link_pair_key,
  drop constraint candidate_link_entry_id_key;
create unique index candidate_link_active_pair_key on candidate_link (account_a, account_b)
  where unlinked_at is null;
create unique index candidate_link_active_entry_key on candidate_link (entry_id)
  where unlinked_at is null;
create index candidate_link_entry_id_idx on candidate_link (entry_id);
