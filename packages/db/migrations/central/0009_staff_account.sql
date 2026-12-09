-- R1-07: the staff accounts of the admin group (design §10, §14.2, §16, §16.1). One row for each
-- staff member (no shared account), the permission grants of an account with their scope (1 drive,
-- and 1 board or 1 venue or none), and the recovery codes of the second factor. Only the code of
-- packages/staff/src reads and changes these tables. The column password_hash holds only an
-- Argon2id hash (PHC text). totp_secret_enc holds the encrypted authenticator secret, and
-- code_hash a keyed hash of a recovery code: never a clear value. The audit trigger writes a
-- marker in place of the value of these 3 columns (the new redaction list below). The runner adds
-- the triggers audit_row (argument id), audit_truncate and audit_delete_guard to the 3 tables
-- after this file.

-- The e-mail address of an active account is unique without regard to case (the index on
-- lower(email) where the status is active). A disabled account keeps its e-mail, but a new account
-- can have the same e-mail (the recovery path of a lost or expired first password: disable the
-- account, then make a new one). The table has no check "lower case": the store writes only the
-- normal form, and a second active address that is different only in case gives SQLSTATE 23505. totp_enabled_at needs a secret. A system-made first
-- password (password_must_change true) is a one-time password: first_password_expires_at is its
-- end (design §16). A password that the person chose has no end (null).
create table staff_account (
  id                        uuid        not null,
  email                     text        not null,
  name                      text        not null,
  role                      text        not null,
  status                    text        not null,
  password_hash             text        not null,
  password_must_change      boolean     not null,
  first_password_expires_at timestamptz,
  totp_secret_enc           text,
  totp_enabled_at           timestamptz,
  created_at                timestamptz not null,
  updated_at                timestamptz not null,
  constraint staff_account_pkey primary key (id),
  constraint staff_account_email_check check (char_length(email) between 3 and 254),
  constraint staff_account_name_check check (char_length(name) between 1 and 200),
  constraint staff_account_role_check
    check (role in ('super_admin', 'prb_admin', 'prb_user', 'vle_operator')),
  constraint staff_account_status_check check (status in ('active', 'disabled')),
  constraint staff_account_password_hash_check check (password_hash like '$argon2id$%'),
  constraint staff_account_totp_check check (totp_enabled_at is null or totp_secret_enc is not null),
  constraint staff_account_first_password_check
    check (password_must_change = (first_password_expires_at is not null))
);
create unique index staff_account_email_key on staff_account (lower(email))
  where status = 'active';

-- A grant always names 1 drive (a foreign key to the drive list). A board code or a venue code
-- makes the scope smaller; a grant has not both. A grant is never removed: revoked_at ends it. 1
-- active grant for each account, code and scope.
create table staff_permission_grant (
  id         uuid        not null,
  account_id uuid        not null,
  code       text        not null,
  drive_code text        not null,
  board_code text,
  venue_code text,
  granted_at timestamptz not null,
  revoked_at timestamptz,
  constraint staff_permission_grant_pkey primary key (id),
  constraint staff_permission_grant_account_id_fkey foreign key (account_id)
    references staff_account (id),
  constraint staff_permission_grant_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint staff_permission_grant_code_check check (code ~ '^[a-z_]+\.[a-z_]+$'),
  constraint staff_permission_grant_scope_check check (board_code is null or venue_code is null),
  constraint staff_permission_grant_board_check
    check (board_code is null or board_code ~ '^[A-Za-z0-9_-]{1,32}$'),
  constraint staff_permission_grant_venue_check
    check (venue_code is null or venue_code ~ '^[A-Za-z0-9_-]{1,32}$')
);
create unique index staff_permission_grant_active_key on staff_permission_grant
  (account_id, code, drive_code, coalesce(board_code, ''), coalesce(venue_code, ''))
  where revoked_at is null;

-- A recovery code is stored as a keyed hash (64 lower-case hex digits). A used code keeps its row
-- with used_at set.
create table staff_recovery_code (
  id         uuid        not null,
  account_id uuid        not null,
  code_hash  text        not null,
  created_at timestamptz not null,
  used_at    timestamptz,
  constraint staff_recovery_code_pkey primary key (id),
  constraint staff_recovery_code_account_id_fkey foreign key (account_id)
    references staff_account (id),
  constraint staff_recovery_code_hash_check check (code_hash ~ '^[0-9a-f]{64}$')
);
create index staff_recovery_code_account_idx on staff_recovery_code (account_id);

-- prb_app can read and add rows, and change only the columns that the store changes; it cannot
-- remove a row. prb_read cannot read the password hash, the TOTP secret or the code hash. Each
-- right is explicit (0002: no default rights).
revoke all on staff_account, staff_permission_grant, staff_recovery_code
  from public, prb_app, prb_read;
grant select, insert on staff_account, staff_permission_grant, staff_recovery_code to prb_app;
grant update (name, role, status, password_hash, password_must_change, first_password_expires_at,
  totp_secret_enc, totp_enabled_at, updated_at) on staff_account to prb_app;
grant update (revoked_at) on staff_permission_grant to prb_app;
grant update (used_at) on staff_recovery_code to prb_app;
grant select (id, email, name, role, status, password_must_change, first_password_expires_at,
  totp_enabled_at, created_at, updated_at) on staff_account to prb_read;
grant select on staff_permission_grant to prb_read;
grant select (id, account_id, created_at, used_at) on staff_recovery_code to prb_read;

-- The trigger function of each data table, as in 0008_candidate_profile, with a longer redaction
-- list: the list of 0008 and the 3 secret columns of the staff tables
-- (packages/db/src/audit-triggers.ts, REDACTION_LISTS, makes the same text). Only the central
-- database gets this list: a drive database keeps the list of 0006. No
-- dynamic SQL, and no comment in the body (see 0006). The rights stay as 0002 set them.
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
          ('staff_account', 'totp_secret_enc'), ('staff_recovery_code', 'code_hash'))
          as r(table_name, column_name)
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
              = 'd30dd6acafe0a899f9fa7008d8daa10b333f3071c3766b06bc0d515ff2bcd6df')
  ) as r
  order by r.table_name collate "C", r.problem collate "C"
$$;
