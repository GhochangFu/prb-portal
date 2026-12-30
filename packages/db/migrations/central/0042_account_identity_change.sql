-- R1-152 (owner decision after the demonstration of 2026-12-29): a candidate can change the name and
-- the date of birth until the first submitted application (until now: no route changed them, R1-12
-- Q1). The API looks for a submitted application in the drive databases before the write; this
-- database does not know it. prb_app gets the update of these 2 columns only. prb_read has the
-- select of both already (0007).
grant update (name, date_of_birth) on candidate_account to prb_app;

-- The duplicate check compares the name and the date of birth, so a change of 1 or both makes 1 work
-- item, in the transaction of the save (as 0010 for the names of the parents). The function runs
-- with the rights of the caller (prb_app has INSERT on the work table). The same values make none.
create function duplicate_check_enqueue_identity() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if new.name is distinct from old.name or new.date_of_birth is distinct from old.date_of_birth then
    insert into public.duplicate_check_work (account_id) values (new.id);
  end if;
  return null;
end $$;
revoke all on function duplicate_check_enqueue_identity() from public;
create trigger duplicate_check_enqueue_identity after update of name, date_of_birth
  on candidate_account for each row execute function duplicate_check_enqueue_identity();
