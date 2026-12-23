-- R1-105: the requests of staff to change a lost mobile number or e-mail address of a candidate
-- (design §7, §14, §16). One row for each request. The state changes only through the 4 functions
-- below (SECURITY DEFINER) and the trigger on candidate_account: prb_app has only SELECT on the
-- table. So the database is the last guard of the 24-hour wait. The 24 hours and the 72 hours are
-- constants here: no function takes them, or a time that comes from them, as a parameter. p_now is
-- the service clock. The end by time (expires_at) is computed at read time: a waiting row after
-- expires_at is expired, and a function writes the state expired when it needs the place. The
-- audit trigger writes a marker in place of the contact values and the proof reference (the new
-- redaction list below). The runner adds the triggers audit_row (argument id), audit_truncate and
-- audit_delete_guard after this file.

-- A check passes when its result is null. So each check here gives false, not null, for a null
-- that must not be there (the text of a cancel has its own "is not null").
create table contact_request (
  id               uuid        not null,
  account_id       uuid        not null,
  lost             text        not null,
  old_mobile       text        not null,
  old_email        text        not null,
  new_mobile       text,
  new_email        text,
  proof_kind       text        not null,
  proof_reference  text        not null,
  reason           text        not null,
  state            text        not null,
  end_reason       text,
  requested_by     uuid        not null,
  requested_at     timestamptz not null,
  warned_at        timestamptz,
  completable_from timestamptz,
  expires_at       timestamptz not null,
  ended_at         timestamptz,
  ended_by         uuid,
  end_text         text,
  constraint contact_request_pkey primary key (id),
  constraint contact_request_account_id_fkey foreign key (account_id)
    references candidate_account (id),
  constraint contact_request_requested_by_fkey foreign key (requested_by)
    references staff_account (id),
  constraint contact_request_ended_by_fkey foreign key (ended_by) references staff_account (id),
  constraint contact_request_lost_check check (lost in ('mobile', 'email', 'both')),
  constraint contact_request_new_mobile_check
    check ((lost in ('mobile', 'both')) = (new_mobile is not null)
      and new_mobile ~ '^[6-9][0-9]{9}$'),
  constraint contact_request_new_email_check
    check ((lost in ('email', 'both')) = (new_email is not null)
      and char_length(new_email) between 3 and 254),
  constraint contact_request_proof_check check (proof_kind ~ '^[a-z_]{1,40}$'
    and char_length(proof_reference) between 1 and 100 and char_length(reason) between 1 and 1000),
  constraint contact_request_state_check
    check (state in ('waiting', 'completed', 'cancelled', 'refused', 'expired', 'invalid')),
  constraint contact_request_end_check check ((state = 'waiting') = (ended_at is null)),
  constraint contact_request_end_reason_check check ((state = 'invalid') = (end_reason is not null)
    and end_reason in
      ('replaced', 'value_changed', 'value_taken', 'on_hold', 'linked', 'notice_failed')),
  constraint contact_request_cancel_check check (state <> 'cancelled'
    or (ended_by is not null and end_text is not null
      and char_length(end_text) between 1 and 1000)),
  constraint contact_request_wait_check check ((warned_at is null) = (completable_from is null)
    and completable_from = warned_at
      + case lost when 'both' then interval '24 hours' else interval '0' end),
  constraint contact_request_expiry_check check (expires_at = requested_at + interval '72 hours')
);
-- 1 waiting request for each account.
create unique index contact_request_waiting_key on contact_request (account_id)
  where state = 'waiting';
create index contact_request_staff_day_idx on contact_request (requested_by, requested_at);
-- The requests of 1 account: the pages of a candidate read them.
create index contact_request_account_idx on contact_request (account_id, requested_at desc, id);
create index contact_request_list_idx on contact_request (requested_at desc, id);

-- prb_app can only read; prb_read cannot read a contact value, the proof reference or a free text.
-- Each right is explicit (0002: no default rights).
revoke all on contact_request from public, prb_app, prb_read, prb_otp_dir;
grant select on contact_request to prb_app;
grant select (id, account_id, lost, proof_kind, state, end_reason, requested_by, requested_at,
  warned_at, completable_from, expires_at, ended_at, ended_by) on contact_request to prb_read;

-- The functions run with the rights of the owner, with a fixed search_path and no dynamic SQL. An
-- error is a fixed name (SQLSTATE P0001) with no value of a row. Each input is checked before the
-- write: the detail of a failed table check has the full row. A null input is refused too, because
-- a compare with null does not stop a function. The lock order is always: the row of
-- candidate_account, then the row of contact_request.

-- Opens a request. The keys of the advisory locks 7262 to 7269 are in use: (7270, hash of the
-- staff ID) makes the count of the day safe when 1 staff member opens 2 requests at the same time.
create function contact_request_open(p_id uuid, p_account_id uuid, p_lost text, p_new_mobile text,
    p_new_email text, p_proof_kind text, p_proof_reference text, p_reason text,
    p_requested_by uuid, p_replaces uuid, p_daily_limit integer, p_now timestamptz)
  returns void
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_mobile text;
  v_email text;
  v_day timestamptz;
  v_count bigint;
  v_open_id uuid;
  v_open_expires timestamptz;
begin
  if p_daily_limit is null or p_daily_limit not between 1 and 100
     or p_id is null or p_now is null or not pg_catalog.isfinite(p_now)
     or p_lost is null or p_lost not in ('mobile', 'email', 'both')
     or (p_lost in ('mobile', 'both')) <> (p_new_mobile is not null)
     or p_new_mobile !~ '^[6-9][0-9]{9}$'
     or (p_lost in ('email', 'both')) <> (p_new_email is not null)
     or pg_catalog.char_length(p_new_email) not between 3 and 254
     or p_proof_kind is null or p_proof_kind !~ '^[a-z_]{1,40}$'
     or p_proof_reference is null
     or pg_catalog.char_length(p_proof_reference) not between 1 and 100
     or p_reason is null or pg_catalog.char_length(p_reason) not between 1 and 1000 then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff_account s
      where s.id = p_requested_by and s.status = 'active') then
    raise exception 'contact_request_staff_not_found' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(7270, pg_catalog.hashtext(p_requested_by::text));
  select a.mobile, a.email into v_mobile, v_email
    from public.candidate_account a where a.id = p_account_id for update;
  if not found then
    raise exception 'contact_request_candidate_not_found' using errcode = 'P0001';
  end if;
  v_day := pg_catalog.date_trunc('day', p_now at time zone 'Asia/Kolkata')
    at time zone 'Asia/Kolkata';
  select pg_catalog.count(*) into v_count
    from public.contact_request r
   where r.requested_by = p_requested_by
     and r.requested_at >= v_day and r.requested_at < v_day + interval '24 hours'
     and r.end_reason is distinct from 'notice_failed';
  if v_count >= p_daily_limit then
    raise exception 'contact_request_daily_limit' using errcode = 'P0001';
  end if;
  select r.id, r.expires_at into v_open_id, v_open_expires
    from public.contact_request r
   where r.account_id = p_account_id and r.state = 'waiting' for update;
  if not found then
    if p_replaces is not null then
      raise exception 'contact_request_not_open' using errcode = 'P0001';
    end if;
  elsif p_now >= v_open_expires then
    update public.contact_request set state = 'expired', ended_at = v_open_expires
     where id = v_open_id;
  elsif p_replaces = v_open_id then
    update public.contact_request
       set state = 'invalid', end_reason = 'replaced', ended_at = p_now, ended_by = p_requested_by
     where id = v_open_id;
  else
    raise exception 'contact_request_open' using errcode = 'P0001';
  end if;
  if p_lost = 'mobile' and v_email = '' then
    raise exception 'contact_request_email_required' using errcode = 'P0001';
  end if;
  if p_new_mobile = v_mobile or p_new_email = v_email then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  insert into public.contact_request (id, account_id, lost, old_mobile, old_email, new_mobile,
      new_email, proof_kind, proof_reference, reason, state, requested_by, requested_at, expires_at)
    values (p_id, p_account_id, p_lost, v_mobile, v_email, p_new_mobile, p_new_email, p_proof_kind,
      p_proof_reference, p_reason, 'waiting', p_requested_by, p_now, p_now + interval '72 hours');
end $$;

-- The warnings to the old values are in the queue: the wait starts. It runs 1 time for a request.
create function contact_request_warned(p_id uuid, p_now timestamptz) returns void
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_row public.contact_request;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  select r.* into v_row from public.contact_request r where r.id = p_id for update;
  if not found or v_row.state <> 'waiting' or v_row.warned_at is not null
     or p_now >= v_row.expires_at then
    raise exception 'contact_request_not_open' using errcode = 'P0001';
  end if;
  update public.contact_request
     set warned_at = p_now,
         completable_from = p_now
           + case v_row.lost when 'both' then interval '24 hours' else interval '0' end
   where id = p_id;
end $$;

-- Completes a request. The caller changes the values of the account after it, in the same
-- transaction: the trigger below then finds no waiting row.
create function contact_request_complete(p_id uuid, p_now timestamptz) returns void
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_account_id uuid;
  v_mobile text;
  v_email text;
  v_row public.contact_request;
begin
  if p_now is null or not pg_catalog.isfinite(p_now) then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  select r.account_id into v_account_id from public.contact_request r where r.id = p_id;
  if not found then
    raise exception 'contact_request_not_open' using errcode = 'P0001';
  end if;
  select a.mobile, a.email into v_mobile, v_email
    from public.candidate_account a where a.id = v_account_id for update;
  select r.* into v_row from public.contact_request r where r.id = p_id for update;
  if not found or v_row.state <> 'waiting' then
    raise exception 'contact_request_not_open' using errcode = 'P0001';
  end if;
  if v_row.warned_at is null then
    raise exception 'contact_request_not_warned' using errcode = 'P0001';
  end if;
  if p_now < v_row.completable_from then
    raise exception 'contact_request_too_early' using errcode = 'P0001';
  end if;
  if p_now >= v_row.expires_at then
    raise exception 'contact_request_expired' using errcode = 'P0001';
  end if;
  if v_row.old_mobile is distinct from v_mobile or v_row.old_email is distinct from v_email then
    raise exception 'contact_request_value_changed' using errcode = 'P0001';
  end if;
  update public.contact_request set state = 'completed', ended_at = p_now where id = p_id;
end $$;

-- Ends a request without a change of the account. The reason replaced comes only from
-- contact_request_open.
create function contact_request_end(p_id uuid, p_state text, p_end_reason text, p_ended_by uuid,
    p_end_text text, p_now timestamptz) returns void
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_state text;
  v_expires_at timestamptz;
begin
  if p_now is null or not pg_catalog.isfinite(p_now)
     or p_state is null or p_state not in ('cancelled', 'refused', 'invalid', 'expired') then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  select r.state, r.expires_at into v_state, v_expires_at
    from public.contact_request r where r.id = p_id for update;
  if not found or v_state <> 'waiting'
     or (p_now >= v_expires_at and p_state not in ('expired', 'invalid')) then
    raise exception 'contact_request_not_open' using errcode = 'P0001';
  end if;
  if p_state = 'expired' and p_now < v_expires_at then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  if (p_state = 'cancelled' or p_ended_by is not null)
     and not exists (select 1 from public.staff_account s
       where s.id = p_ended_by and s.status = 'active') then
    raise exception 'contact_request_staff_not_found' using errcode = 'P0001';
  end if;
  if (p_state = 'cancelled' and p_end_text is null)
     or pg_catalog.char_length(p_end_text) not between 1 and 1000
     or (p_state = 'invalid') <> (p_end_reason is not null)
     or p_end_reason not in
       ('value_changed', 'value_taken', 'on_hold', 'linked', 'notice_failed') then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  update public.contact_request
     set state = p_state, end_reason = p_end_reason, ended_at = p_now, ended_by = p_ended_by,
         end_text = p_end_text
   where id = p_id;
end $$;

revoke all on function contact_request_open(uuid, uuid, text, text, text, text, text, text, uuid,
  uuid, integer, timestamptz) from public;
revoke all on function contact_request_warned(uuid, timestamptz) from public;
revoke all on function contact_request_complete(uuid, timestamptz) from public;
revoke all on function contact_request_end(uuid, text, text, uuid, text, timestamptz) from public;
grant execute on function contact_request_open(uuid, uuid, text, text, text, text, text, text, uuid,
  uuid, integer, timestamptz) to prb_app;
grant execute on function contact_request_warned(uuid, timestamptz) to prb_app;
grant execute on function contact_request_complete(uuid, timestamptz) to prb_app;
grant execute on function contact_request_end(uuid, text, text, uuid, text, timestamptz) to prb_app;

-- Each other change of the mobile number or the e-mail address of the account ends its waiting
-- request: the warnings and the old values of the request are no longer right. A request that ended
-- by time before the change becomes expired, with its own end time. The trigger needs the rights
-- of the owner (prb_app cannot change contact_request). A trigger needs no EXECUTE right of the
-- login that changes the row, so no login gets one: with it, a login could put the function on a
-- table of its own.
create function contact_request_account_changed() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  update public.contact_request r
     set state = case when new.updated_at >= r.expires_at then 'expired' else 'invalid' end,
         end_reason = case when new.updated_at >= r.expires_at then null else 'value_changed' end,
         ended_at = least(greatest(new.updated_at, r.requested_at), r.expires_at)
   where r.account_id = new.id and r.state = 'waiting';
  return null;
end $$;
revoke all on function contact_request_account_changed() from public;
create trigger contact_request_account_changed after update of mobile, email on candidate_account
  for each row
  when (old.mobile is distinct from new.mobile or old.email is distinct from new.email)
  execute function contact_request_account_changed();

-- The trigger function of each data table, as in 0009_staff_account, with a longer redaction list:
-- the list of 0009, and the 4 contact values and the proof reference of contact_request
-- (packages/db/src/audit-triggers.ts, REDACTION_LISTS, makes the same text). Only the central
-- database gets this list: a drive database keeps the list of 0006. No dynamic SQL, and no comment
-- in the body (see 0006). The rights stay as 0002 set them.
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
  v_column text;
  v_changed boolean;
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
  for v_column in
    select r.column_name
      from (values ('candidate_account', 'password_hash'),
          ('candidate_profile', 'aadhaar_ciphertext'), ('staff_account', 'password_hash'),
          ('staff_account', 'totp_secret_enc'),
          ('staff_recovery_code', 'code_hash'),
          ('contact_request', 'old_mobile'), ('contact_request', 'old_email'),
          ('contact_request', 'new_mobile'), ('contact_request', 'new_email'),
          ('contact_request', 'proof_reference')) as r(table_name, column_name)
     where r.table_name = TG_TABLE_NAME::text
  loop
    v_changed := TG_OP <> 'UPDATE' or (v_old -> v_column) is distinct from (v_new -> v_column);
    if pg_catalog.jsonb_typeof(v_old -> v_column) <> 'null' then
      v_old := pg_catalog.jsonb_set(v_old, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
    if pg_catalog.jsonb_typeof(v_new -> v_column) <> 'null' then
      v_new := pg_catalog.jsonb_set(v_new, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
  end loop;
  select pg_catalog.jsonb_object_agg(k.name, coalesce(v_new, v_old) -> k.name) into v_key
    from pg_catalog.unnest(TG_ARGV) as k(name)
   where TG_OP <> 'TRUNCATE';
  insert into audit_change (request_id, actor_id, actor_role, ip, device, reason, order_no,
      table_name, operation, row_key, old_row, new_row)
    values (v_request_id, v_actor_id, v_actor_role, v_ip, v_device, v_reason, v_order_no,
      TG_TABLE_NAME, TG_OP, v_key, v_old, v_new);
  return null;
end $$;

-- The check of 0006 with the digest of the body above. The migration runner runs the same check
-- as a fixed text (audit-triggers.ts) with the digest of the newest applied redaction list of
-- the database. The rights stay as 0002 set them.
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
    union all
    select 'audit_record_change'::text, 'redaction_list_changed'::text
     where not exists (select 1 from pg_proc p
        where p.oid = pg_catalog.to_regprocedure('public.audit_record_change()')
          and p.prosecdef
          and p.proconfig = array['search_path=public, pg_temp', 'TimeZone=UTC',
            'extra_float_digits=1']::text[]
          and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(
                pg_catalog.regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')), 'UTF8')), 'hex')
              = '7ed3e7315233f2d7c3aedaab9d8ccb9fdb2e7c2d6590de477b9231da5ac71d52')
  ) as r
  order by r.table_name collate "C", r.problem collate "C"
$$;
