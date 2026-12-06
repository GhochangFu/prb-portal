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

-- The hash of an audit row (design 14.3): SHA-256 of the canonical text, the jsonb text of an
-- object with the hash columns of the table only. The column list is fixed: a column that a later
-- file adds is not a hash column, so the hashes of old rows stay correct. The caller makes p_row
-- with to_jsonb in time zone UTC.
create function audit_row_hash(p_table text, p_row jsonb) returns text
  language plpgsql immutable set search_path = pg_catalog, pg_temp
as $$
declare
  v_columns text[];
  v_object jsonb;
begin
  if p_table = 'audit_event' then
    v_columns := array['id', 'seq', 'prev_hash', 'linked_at', 'recorded_at', 'db_user', 'txid',
      'request_id', 'actor_id', 'actor_role', 'ip', 'device', 'reason', 'order_no',
      'action', 'object_type', 'object_id', 'old_value', 'new_value'];
  elsif p_table = 'audit_change' then
    v_columns := array['id', 'seq', 'prev_hash', 'linked_at', 'recorded_at', 'db_user', 'txid',
      'request_id', 'actor_id', 'actor_role', 'ip', 'device', 'reason', 'order_no',
      'table_name', 'operation', 'row_key', 'old_row', 'new_row'];
  else
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  select jsonb_object_agg(c.name, p_row -> c.name) into v_object from unnest(v_columns) as c(name);
  return encode(sha256(convert_to(v_object::text, 'UTF8')), 'hex');
end $$;

-- Each removal of an audit row is refused. Each change is refused, except the link of one
-- unlinked row (owner answer Q5): only the link columns change, seq is the next number,
-- prev_hash is the hash of the row before, and hash is the hash of the new row. The setting
-- prb.audit_link alone is not enough: each session can set it.
create function audit_guard_row() returns trigger
  language plpgsql set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_max bigint;
  v_prev text;
begin
  if TG_OP <> 'UPDATE' or current_setting('prb.audit_link', true) is distinct from 'on' then
    raise exception 'audit_log_is_insert_only' using errcode = '42501';
  end if;
  if not coalesce(old.seq is null and new.seq is not null and new.linked_at is not null
      and (to_jsonb(new) - array['seq', 'prev_hash', 'hash', 'linked_at'])::text
        = (to_jsonb(old) - array['seq', 'prev_hash', 'hash', 'linked_at'])::text, false) then
    raise exception 'audit_log_is_insert_only' using errcode = '42501';
  end if;
  -- One fixed statement for each table: the table name is never put into SQL text.
  if TG_TABLE_NAME = 'audit_event' then
    select max(e.seq) into v_max from audit_event e;
    select e.hash into v_prev from audit_event e where e.seq = new.seq - 1;
  elsif TG_TABLE_NAME = 'audit_change' then
    select max(c.seq) into v_max from audit_change c;
    select c.hash into v_prev from audit_change c where c.seq = new.seq - 1;
  else
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  if new.seq = 1 then
    v_prev := repeat('0', 64);
  end if;
  if not coalesce(new.seq = coalesce(v_max, 0) + 1 and new.prev_hash = v_prev
      and new.hash = audit_row_hash(TG_TABLE_NAME, to_jsonb(new)), false) then
    raise exception 'audit_log_is_insert_only' using errcode = '42501';
  end if;
  return new;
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

-- The link of the audit rows (design 14.3, owner answer Q5): each unlinked row of the table gets
-- the next seq, the hash of the row before (prev_hash), its own hash and linked_at, in id order.
-- The caller gives the table name only. Read committed only: after the lock, each statement must
-- see the rows that the run before linked. One fixed statement for each table and one update for
-- each row: the next row must see the row before it.
create function audit_link(p_table text) returns bigint
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_now timestamptz;
  v_seq bigint;
  v_prev text;
  v_hash text;
  v_count bigint := 0;
  v_event audit_event;
  v_change audit_change;
begin
  if p_table is null or p_table not in ('audit_event', 'audit_change') then
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'audit_link_needs_read_committed' using errcode = '25001';
  end if;

  if p_table = 'audit_event' then
    perform pg_advisory_xact_lock(7263, 1);
    v_now := clock_timestamp();
    select e.seq, e.hash into v_seq, v_prev from audit_event e
      where e.seq is not null order by e.seq desc limit 1;
    v_seq := coalesce(v_seq, 0);
    v_prev := coalesce(v_prev, repeat('0', 64));
    perform set_config('prb.audit_link', 'on', true);
    for v_event in select * from audit_event e where e.seq is null order by e.id loop
      v_event.seq := v_seq + 1;
      v_event.prev_hash := v_prev;
      v_event.linked_at := v_now;
      v_hash := audit_row_hash('audit_event', to_jsonb(v_event));
      update audit_event set seq = v_event.seq, prev_hash = v_prev, hash = v_hash,
        linked_at = v_now
        where id = v_event.id and seq is null;
      if found then
        v_seq := v_event.seq;
        v_prev := v_hash;
        v_count := v_count + 1;
      end if;
    end loop;
  else
    perform pg_advisory_xact_lock(7263, 2);
    v_now := clock_timestamp();
    select c.seq, c.hash into v_seq, v_prev from audit_change c
      where c.seq is not null order by c.seq desc limit 1;
    v_seq := coalesce(v_seq, 0);
    v_prev := coalesce(v_prev, repeat('0', 64));
    perform set_config('prb.audit_link', 'on', true);
    for v_change in select * from audit_change c where c.seq is null order by c.id loop
      v_change.seq := v_seq + 1;
      v_change.prev_hash := v_prev;
      v_change.linked_at := v_now;
      v_hash := audit_row_hash('audit_change', to_jsonb(v_change));
      update audit_change set seq = v_change.seq, prev_hash = v_prev, hash = v_hash,
        linked_at = v_now
        where id = v_change.id and seq is null;
      if found then
        v_seq := v_change.seq;
        v_prev := v_hash;
        v_count := v_count + 1;
      end if;
    end loop;
  end if;

  perform set_config('prb.audit_link', 'off', true);
  return v_count;
end $$;

-- prb_app can insert and read the audit log, and nothing else (owner answer Q1). prb_read and
-- PUBLIC get no right (owner answer Q2).
revoke all on audit_event, audit_change from public, prb_app, prb_read;
grant select, insert on audit_event, audit_change to prb_app;
revoke all on function audit_stamp() from public;
revoke all on function audit_guard_stmt() from public;
revoke all on function audit_guard_row() from public;
revoke all on function audit_row_hash(text, jsonb) from public;
revoke all on function audit_link(text) from public;
grant execute on function audit_link(text) to prb_app;
-- audit:common:end
