-- R1-42: each DELETE and each TRUNCATE of an audited data table needs the audit context (design
-- 14.2). This is option B of the owner decision "A, plus B later" (PR #15). The rule covers each
-- data table of schema public (each table except audit_event and audit_change), in prb_central and
-- in each drive database, and each DELETE and each TRUNCATE. The central file and the drive file
-- have the same text.
-- audit:common:begin

-- The context rule (item plan R1-42; owner answer to PR #26). The function reads current_setting,
-- as withAudit sets the values (set_config with is_local true). A value of only spaces is no value.
--   1. prb.actor_role is set, for each login.
--   2. For a login other than prb_app (prb_migrator, a superuser, a person with SQL), also
--      prb.reason and prb.actor_id are set. Only prb_migrator (the migration runner and
--      releaseClaim) can use the role 'system' without prb.actor_id.
-- Else the statement is refused: SQLSTATE 42501, message audit_delete_context_missing. The message
-- names the rule only, never a value. The trigger is for each statement, so a DELETE of 0 rows is
-- refused too. PostgreSQL checks the rights of the table first: a login with no right gets the
-- error of the right. No dynamic SQL.
create function audit_require_context() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor_role text := nullif(pg_catalog.btrim(
    pg_catalog.current_setting('prb.actor_role', true)), '');
  v_actor_id text := nullif(pg_catalog.btrim(pg_catalog.current_setting('prb.actor_id', true)), '');
  v_reason text := nullif(pg_catalog.btrim(pg_catalog.current_setting('prb.reason', true)), '');
begin
  if v_actor_role is null or (session_user <> 'prb_app' and (v_reason is null
      or (v_actor_id is null
        and (v_actor_role <> 'system' or session_user <> 'prb_migrator')))) then
    raise exception 'audit_delete_context_missing' using errcode = '42501';
  end if;
  return null;
end $$;
revoke all on function audit_require_context() from public;

-- The trigger function of each data table, as in 0002, with 1 change: for a DELETE and a TRUNCATE
-- the actor columns come from the prb.* settings for each login, as the trigger
-- audit_delete_guard requires them. For an INSERT and an UPDATE nothing changes: the actor
-- columns come from the settings only for prb_app, and each other login is recorded by its
-- database user only. db_user is always the real login. The rights stay as 0002 set them.
create or replace function audit_record_change() returns trigger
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
  if session_user = 'prb_app' or TG_OP in ('DELETE', 'TRUNCATE') then
    v_actor_role := nullif(pg_catalog.current_setting('prb.actor_role', true), '');
    if v_actor_role is null and session_user = 'prb_app' then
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

-- The 2 functions of central 0004, with the trigger audit_delete_guard added. A drive gets the
-- same 2 functions (the exception for notification_log has no effect in a drive). The migration
-- runner runs the same check as a fixed text (audit-triggers.ts): keep the 2 texts the same. The
-- rights of the 2 functions stay as 0002 set them.
-- audit_delete_guard: before delete or truncate, for each statement (type 42), function
-- audit_require_context(), no arguments, enabled. It is enabled for the origin only, as
-- audit_row and audit_truncate: a session with session_replication_role replica (superuser only)
-- runs no trigger of the 3.

create or replace function audit_ensure_triggers() returns void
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
    if v_table.relname = 'notification_log' then
      -- Owner decision O5: no audit_row. A trigger audit_row is not removed: the check reports it.
      null;
    elsif not found then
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
    if not exists (select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = v_table.oid and t.tgname = 'audit_delete_guard') then
      execute pg_catalog.format('create trigger audit_delete_guard before delete or truncate '
        'on public.%I for each statement execute function public.audit_require_context()',
        v_table.relname);
    end if;
  end loop;
end $$;

create or replace function audit_trigger_problems() returns table (table_name text, problem text)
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
          ('data', 'audit_delete_guard', 'public.audit_require_context()', 42),
          ('audit', 'audit_stamp', 'public.audit_stamp()', 7),
          ('audit', 'audit_guard_row', 'public.audit_guard_row()', 27),
          ('audit', 'audit_guard_stmt', 'public.audit_guard_stmt()', 58))
        as e(kind, name, fn, type) on e.kind = t.kind
     where not (t.relname = 'notification_log' and e.name = 'audit_row')
       and not exists (select 1 from pg_trigger g
        where g.tgrelid = t.oid and g.tgname = e.name
          and g.tgfoid = pg_catalog.to_regprocedure(e.fn) and g.tgtype = e.type
          and g.tgqual is null and pg_catalog.cardinality(g.tgattr::int2[]) = 0
          and g.tgenabled in ('O', 'A')
          and g.tgargs = case when e.name = 'audit_row' then t.key_args else ''::bytea end)
    union all
    select c.relname::text, 'audit_row_not_allowed'
      from pg_trigger g join pg_class c on c.oid = g.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'notification_log' and c.relkind = 'r'
       and g.tgname = 'audit_row'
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
-- audit:common:end
