-- Audit log (design 14). Item R1-03.

-- audit:common:begin
-- A new table or sequence of schema public gives prb_app no right. Each later file grants
-- what prb_app needs.
alter default privileges for role prb_owner in schema public revoke all on tables from prb_app;
alter default privileges for role prb_owner in schema public revoke all on sequences from prb_app;
-- No function of this schema is for PUBLIC. This default is for the role, not for one schema.
alter default privileges for role prb_owner revoke execute on functions from public;

-- The audit log of this database (design 14.3). audit_event: an action of a person or a job.
-- audit_change: a row change of a data table. The tables accept INSERT only. The link columns
-- (seq, prev_hash, hash, linked_at) are null at insert time; the link job sets them.
create sequence audit_event_id_seq as bigint;
create sequence audit_change_id_seq as bigint;

create table audit_event (
  id          bigint      not null,
  seq         bigint,
  prev_hash   text,
  hash        text,
  linked_at   timestamptz,
  recorded_at timestamptz not null,
  db_user     text        not null,
  txid        bigint      not null,
  request_id  text,
  actor_id    text,
  actor_role  text        not null,
  ip          inet,
  device      text,
  reason      text,
  order_no    text,
  action      text        not null,
  object_type text,
  object_id   text,
  old_value   jsonb,
  new_value   jsonb,
  constraint audit_event_pkey primary key (id),
  constraint audit_event_seq_key unique (seq),
  constraint audit_event_prev_hash_check check (prev_hash ~ '^[0-9a-f]{64}$'),
  constraint audit_event_hash_check check (hash ~ '^[0-9a-f]{64}$'),
  constraint audit_event_link_check check (num_nulls(seq, prev_hash, hash, linked_at) in (0, 4)),
  constraint audit_event_actor_role_check check (actor_role in ('candidate', 'prb_user',
    'prb_admin', 'super_admin', 'vle_operator', 'anonymous', 'system')),
  constraint audit_event_device_check check (char_length(device) <= 512),
  constraint audit_event_reason_check check (char_length(reason) between 1 and 1000),
  constraint audit_event_order_no_check check (char_length(order_no) between 1 and 100),
  constraint audit_event_action_check check (char_length(action) between 1 and 100)
);
alter sequence audit_event_id_seq owned by audit_event.id;

create table audit_change (
  id          bigint      not null,
  seq         bigint,
  prev_hash   text,
  hash        text,
  linked_at   timestamptz,
  recorded_at timestamptz not null,
  db_user     text        not null,
  txid        bigint      not null,
  request_id  text,
  actor_id    text,
  actor_role  text,
  ip          inet,
  device      text,
  reason      text,
  order_no    text,
  table_name  text        not null,
  operation   text        not null,
  row_key     jsonb,
  old_row     jsonb,
  new_row     jsonb,
  constraint audit_change_pkey primary key (id),
  constraint audit_change_seq_key unique (seq),
  constraint audit_change_prev_hash_check check (prev_hash ~ '^[0-9a-f]{64}$'),
  constraint audit_change_hash_check check (hash ~ '^[0-9a-f]{64}$'),
  constraint audit_change_link_check check (num_nulls(seq, prev_hash, hash, linked_at) in (0, 4)),
  constraint audit_change_actor_role_check check (actor_role in ('candidate', 'prb_user',
    'prb_admin', 'super_admin', 'vle_operator', 'anonymous', 'system')),
  constraint audit_change_device_check check (char_length(device) <= 512),
  constraint audit_change_reason_check check (char_length(reason) between 1 and 1000),
  constraint audit_change_order_no_check check (char_length(order_no) between 1 and 100),
  constraint audit_change_operation_check
    check (operation in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))
);
alter sequence audit_change_id_seq owned by audit_change.id;

-- The database sets the id and the stamps of each new audit row, and clears the link columns.
-- The values of the caller for these columns have no effect. Security definer: prb_app has no
-- right on the sequences.
create function audit_stamp() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if TG_TABLE_NAME = 'audit_event' then
    new.id := nextval('public.audit_event_id_seq');
  elsif TG_TABLE_NAME = 'audit_change' then
    new.id := nextval('public.audit_change_id_seq');
  else
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  new.recorded_at := now();
  new.db_user := session_user;
  new.txid := txid_current();
  new.seq := null;
  new.prev_hash := null;
  new.hash := null;
  new.linked_at := null;
  return new;
end $$;

-- Each statement that changes or removes audit rows is refused, for every login and also for
-- the owner. Only the link function (setting prb.audit_link) can change rows, and the row guard
-- then checks each row.
create function audit_guard_stmt() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'UPDATE' and current_setting('prb.audit_link', true) = 'on' then
    return null;
  end if;
  raise exception 'audit_log_is_insert_only' using errcode = '42501';
end $$;

-- Each change or removal of one audit row is refused.
create function audit_guard_row() returns trigger
  language plpgsql set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  raise exception 'audit_log_is_insert_only' using errcode = '42501';
end $$;

create trigger audit_stamp before insert on audit_event
  for each row execute function audit_stamp();
create trigger audit_guard_row before update or delete on audit_event
  for each row execute function audit_guard_row();
create trigger audit_guard_stmt before update or delete or truncate on audit_event
  for each statement execute function audit_guard_stmt();

create trigger audit_stamp before insert on audit_change
  for each row execute function audit_stamp();
create trigger audit_guard_row before update or delete on audit_change
  for each row execute function audit_guard_row();
create trigger audit_guard_stmt before update or delete or truncate on audit_change
  for each statement execute function audit_guard_stmt();

-- prb_app can insert and read the audit log, and nothing else (owner answer Q1). prb_read and
-- PUBLIC get no right (owner answer Q2).
revoke all on audit_event, audit_change from public, prb_app, prb_read;
grant select, insert on audit_event, audit_change to prb_app;
revoke all on function audit_stamp() from public;
revoke all on function audit_guard_stmt() from public;
revoke all on function audit_guard_row() from public;
-- audit:common:end
