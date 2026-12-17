-- R1-68 (design §7, §14, §16; owner answer OQ10 of 2026-12-15): 1 row for each hold of an
-- application. application_id is the held application; valid_application_id is the first complete
-- application of the link group at the time of the last check. decided_by is a staff ID of the
-- central database (no foreign key). The runner adds the audit triggers after this file.
create table application_hold (
  id                   uuid        not null,
  application_id       bigint      not null,
  valid_application_id bigint      not null,
  trigger              text        not null,
  held_at              timestamptz not null,
  status               text        not null default 'open',
  decided_at           timestamptz,
  decided_by           uuid,
  decision_reason      text,
  constraint application_hold_pkey primary key (id),
  constraint application_hold_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_hold_valid_application_id_fkey
    foreign key (valid_application_id) references application (id),
  constraint application_hold_trigger_check check (trigger in ('submit', 'link')),
  constraint application_hold_status_check
    check (status in ('open', 'released', 'cancelled', 'lifted')),
  constraint application_hold_self_check check (application_id <> valid_application_id),
  constraint application_hold_decision_check check (
    (status = 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 0)
    or (status in ('released', 'cancelled')
      and num_nonnulls(decided_at, decided_by, decision_reason) = 3)
    or (status = 'lifted' and decided_at is not null
      and num_nonnulls(decided_by, decision_reason) = 0)),
  constraint application_hold_reason_check
    check (decision_reason is null or char_length(decision_reason) between 1 and 1000)
);
create unique index application_hold_open_key on application_hold (application_id)
  where status = 'open';
create index application_hold_queue_idx on application_hold (held_at, id) where status = 'open';
create index application_hold_application_idx on application_hold (application_id);

-- A decided or lifted hold never changes (planner decision D9).
create function application_hold_decided_once() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.status <> 'open' then
    raise exception 'application_hold_decided' using errcode = '23514',
      constraint = 'application_hold_decided_once';
  end if;
  return new;
end $$;
create trigger application_hold_decided_once before update on application_hold
  for each row execute function application_hold_decided_once();
revoke all on function application_hold_decided_once() from public;

revoke all on application_hold from public, prb_app, prb_read;
grant select, insert on application_hold to prb_app;
grant update (valid_application_id, status, decided_at, decided_by, decision_reason)
  on application_hold to prb_app;
grant select on application_hold to prb_read;
