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

-- Each audit function names schema pg_catalog in each call of a built-in function: a function of
-- schema public with the same name and a closer argument type would be called in its place, also
-- with pg_catalog first in the search_path (finding O1).

-- The database sets the id and the stamps of each new audit row, and clears the link columns.
-- The values of the caller for these columns have no effect. Security definer: prb_app has no
-- right on the sequences.
create function audit_stamp() returns trigger
  language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if TG_TABLE_NAME::text = 'audit_event' then
    new.id := pg_catalog.nextval('public.audit_event_id_seq');
  elsif TG_TABLE_NAME::text = 'audit_change' then
    new.id := pg_catalog.nextval('public.audit_change_id_seq');
  else
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  new.recorded_at := pg_catalog.now();
  new.db_user := session_user;
  new.txid := pg_catalog.txid_current();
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
  if TG_OP = 'UPDATE' and pg_catalog.current_setting('prb.audit_link', true) = 'on' then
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
  select pg_catalog.jsonb_object_agg(c.name, p_row -> c.name) into v_object
    from pg_catalog.unnest(v_columns) as c(name);
  return pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_object::text, 'UTF8')), 'hex');
end $$;

-- Each removal of an audit row is refused. Each change is refused, except the link of one
-- unlinked row (owner answer Q5): only the link columns change, seq is the next number,
-- prev_hash is the hash of the row before, and hash is the hash of the new row. linked_at is not
-- before the linked_at of the row before, and not more than 5 minutes after the clock: a
-- linked_at far in the future would stop the daily copy of each later row. The setting
-- prb.audit_link alone is not enough: each session can set it.
create function audit_guard_row() returns trigger
  language plpgsql set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_max bigint;
  v_prev text;
  v_prev_at timestamptz;
begin
  if TG_OP <> 'UPDATE'
      or pg_catalog.current_setting('prb.audit_link', true) is distinct from 'on' then
    raise exception 'audit_log_is_insert_only' using errcode = '42501';
  end if;
  if not coalesce(old.seq is null and new.seq is not null and new.linked_at is not null
      and (pg_catalog.to_jsonb(new) - array['seq', 'prev_hash', 'hash', 'linked_at'])::text
        = (pg_catalog.to_jsonb(old) - array['seq', 'prev_hash', 'hash', 'linked_at'])::text,
      false) then
    raise exception 'audit_log_is_insert_only' using errcode = '42501';
  end if;
  -- One fixed statement for each table: the table name is never put into SQL text.
  if TG_TABLE_NAME::text = 'audit_event' then
    select pg_catalog.max(e.seq) into v_max from audit_event e;
    select e.hash, e.linked_at into v_prev, v_prev_at from audit_event e where e.seq = new.seq - 1;
  elsif TG_TABLE_NAME::text = 'audit_change' then
    select pg_catalog.max(c.seq) into v_max from audit_change c;
    select c.hash, c.linked_at into v_prev, v_prev_at from audit_change c
      where c.seq = new.seq - 1;
  else
    raise exception 'not_an_audit_table' using errcode = '22023';
  end if;
  if new.seq = 1 then
    v_prev := pg_catalog.repeat('0', 64);
  end if;
  if not coalesce(new.seq = coalesce(v_max, 0) + 1 and new.prev_hash = v_prev
      and (v_prev_at is null or new.linked_at >= v_prev_at)
      and new.linked_at <= pg_catalog.clock_timestamp() + interval '5 minutes'
      and new.hash = audit_row_hash(TG_TABLE_NAME::text, pg_catalog.to_jsonb(new)), false) then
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
-- linked_at is the clock, or the linked_at of the last linked row when that is later: a clock
-- that moved back does not stop the link, and no linked_at goes back.
-- The caller gives the table name only. Read committed only: after the lock, each statement must
-- see the rows that the run before linked. One fixed statement for each table and one update for
-- each row: the next row must see the row before it.
create function audit_link(p_table text) returns bigint
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_now timestamptz;
  v_last timestamptz;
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
  if pg_catalog.current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'audit_link_needs_read_committed' using errcode = '25001';
  end if;

  if p_table = 'audit_event' then
    perform pg_catalog.pg_advisory_xact_lock(7263, 1);
    select e.seq, e.hash, e.linked_at into v_seq, v_prev, v_last from audit_event e
      where e.seq is not null order by e.seq desc limit 1;
    v_now := greatest(pg_catalog.clock_timestamp(), v_last);
    v_seq := coalesce(v_seq, 0);
    v_prev := coalesce(v_prev, pg_catalog.repeat('0', 64));
    perform pg_catalog.set_config('prb.audit_link', 'on', true);
    for v_event in select * from audit_event e where e.seq is null order by e.id loop
      v_event.seq := v_seq + 1;
      v_event.prev_hash := v_prev;
      v_event.linked_at := v_now;
      v_hash := audit_row_hash('audit_event', pg_catalog.to_jsonb(v_event));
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
    perform pg_catalog.pg_advisory_xact_lock(7263, 2);
    select c.seq, c.hash, c.linked_at into v_seq, v_prev, v_last from audit_change c
      where c.seq is not null order by c.seq desc limit 1;
    v_now := greatest(pg_catalog.clock_timestamp(), v_last);
    v_seq := coalesce(v_seq, 0);
    v_prev := coalesce(v_prev, pg_catalog.repeat('0', 64));
    perform pg_catalog.set_config('prb.audit_link', 'on', true);
    for v_change in select * from audit_change c where c.seq is null order by c.id loop
      v_change.seq := v_seq + 1;
      v_change.prev_hash := v_prev;
      v_change.linked_at := v_now;
      v_hash := audit_row_hash('audit_change', pg_catalog.to_jsonb(v_change));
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

  perform pg_catalog.set_config('prb.audit_link', 'off', true);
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

-- The record of each daily copy of an audit table to write-once storage (design 14.5).
create table audit_copy (
  table_name    text        not null,
  day           date        not null,
  first_seq     bigint,
  last_seq      bigint,
  row_count     bigint      not null,
  last_hash     text,
  object_key    text        not null,
  object_sha256 text        not null,
  copied_at     timestamptz not null default now(),
  constraint audit_copy_pkey primary key (table_name, day),
  constraint audit_copy_table_name_check check (table_name in ('audit_event', 'audit_change')),
  constraint audit_copy_row_count_check check (row_count >= 0),
  constraint audit_copy_object_sha256_check check (object_sha256 ~ '^[0-9a-f]{64}$')
);
grant select, insert on audit_copy to prb_app;

-- The trigger function of each data table (design 14.2): 1 audit_change row for each row change
-- and for each TRUNCATE. The arguments are the primary key columns (row_key). The actor columns
-- come from the settings of the transaction (prb.*) only for the application login: each other
-- login (a person with SQL, the migration login) is recorded by its database user only, so it
-- cannot write an actor that it is not. A change by prb_app without an actor role is refused.
-- Security definer: the trigger must also work for a login with no right on audit_change.
create function audit_record_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
  set extra_float_digits = 1
as $$
declare
  v_actor_id text;
  v_actor_role text;
  v_ip inet;
  v_device text;
  v_request_id text;
  v_reason text;
  v_order_no text;
  v_old jsonb;
  v_new jsonb;
  v_key jsonb;
begin
  if session_user = 'prb_app' then
    v_actor_role := nullif(pg_catalog.current_setting('prb.actor_role', true), '');
    if v_actor_role is null then
      raise exception 'audit_context_missing' using errcode = '42501';
    end if;
    v_actor_id := nullif(pg_catalog.current_setting('prb.actor_id', true), '');
    v_ip := nullif(pg_catalog.current_setting('prb.ip', true), '')::inet;
    v_device := nullif(pg_catalog.current_setting('prb.device', true), '');
    v_request_id := nullif(pg_catalog.current_setting('prb.request_id', true), '');
    v_reason := nullif(pg_catalog.current_setting('prb.reason', true), '');
    v_order_no := nullif(pg_catalog.current_setting('prb.order_no', true), '');
  end if;
  if TG_OP in ('UPDATE', 'DELETE') then
    v_old := pg_catalog.to_jsonb(old);
  end if;
  if TG_OP in ('INSERT', 'UPDATE') then
    v_new := pg_catalog.to_jsonb(new);
  end if;
  -- No key for a TRUNCATE, and none for a table without a primary key (no argument).
  select pg_catalog.jsonb_object_agg(k.name, coalesce(v_new, v_old) -> k.name) into v_key
    from pg_catalog.unnest(TG_ARGV) as k(name)
   where TG_OP <> 'TRUNCATE';
  insert into audit_change (request_id, actor_id, actor_role, ip, device, reason, order_no,
      table_name, operation, row_key, old_row, new_row)
    values (v_request_id, v_actor_id, v_actor_role, v_ip, v_device, v_reason, v_order_no,
      TG_TABLE_NAME, TG_OP, v_key, v_old, v_new);
  return null;
end $$;

-- Gives each base table of schema public, except the audit tables, the triggers audit_row and
-- audit_truncate if it does not have them. The arguments of audit_row are the primary key columns
-- in key order. The table and column names come from the catalog only. An enabled audit_row whose
-- only fault is its arguments (the key of the table changed after the trigger was made) is made
-- again with the key. Each other fault is not repaired, and a disabled trigger is not enabled:
-- the check reports them. The migration runner calls this function after each file (owner only).
create function audit_ensure_triggers() returns void
  language plpgsql set search_path = public, pg_temp
as $$
declare
  v_table record;
  v_row record;
  v_args text;
  v_key bytea;
begin
  for v_table in
    select c.oid, c.relname from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and c.relname not in ('audit_event', 'audit_change')
     order by c.relname
  loop
    select coalesce(pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', '
          order by k.n), ''),
        coalesce(pg_catalog.string_agg(pg_catalog.convert_to(a.attname::text, 'UTF8')
          || pg_catalog.decode('00', 'hex'), ''::bytea order by k.n), ''::bytea)
      into v_args, v_key
      from pg_catalog.pg_constraint p
      cross join lateral pg_catalog.unnest(p.conkey) with ordinality as k(attnum, n)
      join pg_catalog.pg_attribute a on a.attrelid = p.conrelid and a.attnum = k.attnum
     where p.conrelid = v_table.oid and p.contype = 'p';
    select g.tgargs, g.tgenabled, g.tgfoid, g.tgtype, g.tgqual is null as no_qual,
        pg_catalog.cardinality(g.tgattr::int2[]) as columns
      into v_row
      from pg_catalog.pg_trigger g
     where g.tgrelid = v_table.oid and g.tgname = 'audit_row';
    if not found then
      execute pg_catalog.format('create trigger audit_row after insert or update or delete '
        'on public.%I for each row execute function public.audit_record_change(%s)',
        v_table.relname, v_args);
    elsif v_row.tgargs <> v_key and v_row.tgenabled in ('O', 'A')
        and v_row.tgfoid = pg_catalog.to_regprocedure('public.audit_record_change()')::oid
        and v_row.tgtype = 29 and v_row.no_qual and v_row.columns = 0 then
      execute pg_catalog.format('drop trigger audit_row on public.%I', v_table.relname);
      execute pg_catalog.format('create trigger audit_row after insert or update or delete '
        'on public.%I for each row execute function public.audit_record_change(%s)',
        v_table.relname, v_args);
    end if;
    if not exists (select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = v_table.oid and t.tgname = 'audit_truncate') then
      execute pg_catalog.format('create trigger audit_truncate after truncate on public.%I '
        'for each statement execute function public.audit_record_change()', v_table.relname);
    end if;
  end loop;
end $$;

-- One row for each fault of the audit triggers (finding I1): a data table of schema public without
-- a correct audit_row or audit_truncate, an audit table without a correct audit_stamp,
-- audit_guard_row or audit_guard_stmt (problem: the trigger name), and each table of another
-- schema (problem: not_in_public). The audit tables are the permanent base tables audit_event and
-- audit_change of schema public: a missing one (also a view or a table of another kind with the
-- name) is problem missing, an unlogged one is problem unlogged. An audit table has no other
-- trigger (problem: its name) and no rule (problem: rule:<name>). A base table of schema public
-- with another name is a data table. A correct trigger is enabled, calls the expected function, has
-- the tgtype of its create statement, no WHEN condition, no UPDATE OF columns, and as arguments
-- the primary key columns (audit_row) or none. Each function call names schema pg_catalog. The
-- migration runner runs the same query as a fixed text (audit-triggers.ts), so that a file cannot
-- replace it. Keep the 2 texts the same.
create function audit_trigger_problems() returns table (table_name text, problem text)
  language sql stable set search_path = pg_catalog, pg_temp
as $$
  select r.table_name, r.problem from (
    select t.relname::text as table_name, e.name::text as problem
      from (select c.oid, c.relname,
              case when c.relname in ('audit_event', 'audit_change') then 'audit' else 'data' end
                as kind,
              (select coalesce(pg_catalog.string_agg(pg_catalog.convert_to(a.attname::text, 'UTF8')
                  || pg_catalog.decode('00', 'hex'), ''::bytea order by k.n), ''::bytea)
                 from pg_constraint p
                 cross join lateral pg_catalog.unnest(p.conkey) with ordinality as k(attnum, n)
                 join pg_attribute a on a.attrelid = p.conrelid and a.attnum = k.attnum
                where p.conrelid = c.oid and p.contype = 'p') as key_args
              from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r') as t
      join (values ('data', 'audit_row', 'public.audit_record_change()', 29),
          ('data', 'audit_truncate', 'public.audit_record_change()', 32),
          ('audit', 'audit_stamp', 'public.audit_stamp()', 7),
          ('audit', 'audit_guard_row', 'public.audit_guard_row()', 27),
          ('audit', 'audit_guard_stmt', 'public.audit_guard_stmt()', 58))
        as e(kind, name, fn, type) on e.kind = t.kind
     where not exists (select 1 from pg_trigger g
        where g.tgrelid = t.oid and g.tgname = e.name
          and g.tgfoid = pg_catalog.to_regprocedure(e.fn) and g.tgtype = e.type
          and g.tgqual is null and pg_catalog.cardinality(g.tgattr::int2[]) = 0
          and g.tgenabled in ('O', 'A')
          and g.tgargs = case when e.name = 'audit_row' then t.key_args else ''::bytea end)
    union all
    select v.name, 'missing'
      from (values ('audit_event'), ('audit_change')) as v(name)
     where not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname::text = v.name and c.relkind = 'r')
    union all
    select c.relname::text, 'unlogged'
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r' and c.relpersistence <> 'p'
    union all
    select n.nspname || '.' || c.relname, 'not_in_public'
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname <> 'public'
       and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'
    union all
    select c.relname::text, g.tgname::text
      from pg_trigger g join pg_class c on c.oid = g.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r' and not g.tgisinternal
       and g.tgname not in ('audit_stamp', 'audit_guard_row', 'audit_guard_stmt')
    union all
    select c.relname::text, 'rule:' || w.rulename
      from pg_rewrite w join pg_class c on c.oid = w.ev_class
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('audit_event', 'audit_change')
       and c.relkind = 'r'
  ) as r
  order by r.table_name collate "C", r.problem collate "C"
$$;

revoke all on function audit_record_change() from public;
revoke all on function audit_ensure_triggers() from public;
revoke all on function audit_trigger_problems() from public;
grant execute on function audit_trigger_problems() to prb_app;
-- audit:common:end

-- The result of each run of the chain check (design 14.4), for each database and audit table.
create table audit_chain_check (
  id               bigint      generated always as identity,
  database_name    text        not null,
  table_name       text        not null,
  checked_at       timestamptz not null default now(),
  status           text        not null,
  checked_rows     bigint,
  last_seq         bigint,
  first_broken_seq bigint,
  reason           text,
  constraint audit_chain_check_pkey primary key (id),
  constraint audit_chain_check_status_check check (status in ('ok', 'broken', 'unavailable')),
  constraint audit_chain_check_reason_check check (reason in ('hash_mismatch',
    'prev_hash_mismatch', 'missing_row', 'copy_mismatch', 'trigger_missing',
    'unlinked_row_too_old'))
);
grant select, insert on audit_chain_check to prb_app;

-- Each data table of this database gets its audit triggers. This statement stays last.
select audit_ensure_triggers();
