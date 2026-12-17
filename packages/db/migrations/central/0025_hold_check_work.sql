-- R1-68: the work items of the hold re-check. A new link and an unlink of candidate_link write 1
-- row for each of the 2 accounts, in the transaction of the change (an outbox row in PostgreSQL,
-- design §15). The worker sets processed_at. Only packages/holds/src reads and changes this table.
-- Lead review N2: a check that fails adds 1 to attempts and sets next_attempt_at (a backoff; null:
-- now). After the last attempt the worker sets failed_at: the row is set aside, and it stays in the
-- table for an operator (prb_read can read it).
create table hold_check_work (
  id              bigint      generated always as identity,
  account_id      uuid        not null,
  created_at      timestamptz not null default now(),
  processed_at    timestamptz,
  attempts        integer     not null default 0,
  next_attempt_at timestamptz,
  failed_at       timestamptz,
  constraint hold_check_work_pkey primary key (id),
  constraint hold_check_work_account_id_fkey foreign key (account_id)
    references candidate_account (id)
);
create index hold_check_work_pending_idx on hold_check_work (id)
  where processed_at is null and failed_at is null;

revoke all on hold_check_work from public, prb_app, prb_read;
grant select, insert on hold_check_work to prb_app;
grant update (processed_at, attempts, next_attempt_at, failed_at) on hold_check_work to prb_app;
grant select on hold_check_work to prb_read;

-- The function runs with the rights of the caller (prb_app has INSERT on the work table).
create function hold_check_enqueue() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' or (old.unlinked_at is null and new.unlinked_at is not null) then
    insert into public.hold_check_work (account_id) values (new.account_a), (new.account_b);
  end if;
  return null;
end $$;
revoke all on function hold_check_enqueue() from public;
create trigger hold_check_enqueue after insert or update of unlinked_at on candidate_link
  for each row execute function hold_check_enqueue();
