-- R1-12: the candidate profile (design §6.2, §9.5, §11.1, §16; owner decisions 1 and 2 of R1-12).
-- The 5 master tables (state, commissionerate, district, subdivision, police station) and 1 profile
-- row for each candidate account. The name, the date of birth, the mobile number and the e-mail
-- address stay in candidate_account (owner decision 1): no column of this file holds them. Aadhaar
-- is optional. The server stores it only encrypted (AES-256-GCM, packages/profile):
-- aadhaar_ciphertext holds the IV, the ciphertext and the tag (40 bytes, AADHAAR_CIPHERTEXT_BYTES),
-- and aadhaar_key_id holds the ID of the key (the text of AADHAAR_KEY_ID_PATTERN); the 2 columns
-- are null together or not null together, and the database checks the 3 rules. A key ID is not a
-- key: no key is in a table. The audit trigger writes a marker in place of the value of
-- aadhaar_ciphertext (the redaction list with 2 pairs, below). The runner adds the triggers
-- audit_row (argument the primary key), audit_truncate and audit_delete_guard to the 6 tables after
-- this file. No row of the 6 tables is deleted: a master row is made inactive. The file name is a
-- placeholder (item plan "Migration number"): the lead agent gives it the next free central number
-- at the merge. Only the central database gets this file. The drive databases keep the redaction
-- list of 0006 (packages/db/src/audit-triggers.ts, REDACTION_LISTS).

-- The masters. The code is the key that the profile and the loader use. The names are in English
-- and in Bengali, 1 to 100 code points each. The code of a state is its ISO 3166-2:IN code: the
-- pattern is the text of STATE_CODE_PATTERN of packages/profile/src/rules/codes.ts.
create table state (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint state_pkey primary key (code),
  constraint state_code_check check (code ~ '^IN-[A-Z0-9]{2}$'),
  constraint state_name_en_check check (char_length(name_en) between 1 and 100),
  constraint state_name_bn_check check (char_length(name_bn) between 1 and 100)
);

-- A police station can name 1 commissionerate. A commissionerate is not a parent of a police
-- station, and no code of the API reads it: prb_app gets no right on the table.
create table commissionerate (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commissionerate_pkey primary key (code),
  constraint commissionerate_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint commissionerate_name_en_check check (char_length(name_en) between 1 and 100),
  constraint commissionerate_name_bn_check check (char_length(name_bn) between 1 and 100)
);

create table district (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint district_pkey primary key (code),
  constraint district_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint district_name_en_check check (char_length(name_en) between 1 and 100),
  constraint district_name_bn_check check (char_length(name_bn) between 1 and 100)
);

-- The unique key (code, district_code) is the target of the foreign key of an address: so the
-- database refuses a subdivision of another district.
create table subdivision (
  code          text        not null,
  district_code text        not null,
  name_en       text        not null,
  name_bn       text        not null,
  active        boolean     not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint subdivision_pkey primary key (code),
  constraint subdivision_code_district_code_key unique (code, district_code),
  constraint subdivision_district_code_fkey foreign key (district_code) references district (code),
  constraint subdivision_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint subdivision_name_en_check check (char_length(name_en) between 1 and 100),
  constraint subdivision_name_bn_check check (char_length(name_bn) between 1 and 100)
);

-- The same for a police station and its subdivision.
create table police_station (
  code                 text        not null,
  subdivision_code     text        not null,
  commissionerate_code text,
  name_en              text        not null,
  name_bn              text        not null,
  active               boolean     not null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint police_station_pkey primary key (code),
  constraint police_station_code_subdivision_code_key unique (code, subdivision_code),
  constraint police_station_subdivision_code_fkey foreign key (subdivision_code)
    references subdivision (code),
  constraint police_station_commissionerate_code_fkey foreign key (commissionerate_code)
    references commissionerate (code),
  constraint police_station_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint police_station_name_en_check check (char_length(name_en) between 1 and 100),
  constraint police_station_name_bn_check check (char_length(name_bn) between 1 and 100)
);

-- 1 row for each candidate account. version starts at 1, and each change adds 1. An address has
-- 10 columns. The permanent address (perm_*) has the state, the line, the post office, the PIN
-- code and the railway station, or none of them. The address for communication (comm_*) has no
-- value when it is the same as the permanent address (true) or not given (null), and these 5
-- values when it is not the same (false). The state of an address decides its other columns: an
-- address in West Bengal (WEST_BENGAL_STATE_CODE of packages/profile) has the 3 typed
-- code columns of the masters (district, subdivision, police station) and no free-text name; an
-- address in another state has the 2 free-text names (district, police station) and no master
-- code. 3 foreign keys for each address make the database refuse an unknown state, a subdivision
-- of another district and a police station of another subdivision. The other rules of the values
-- (names, lists, lengths, active master rows) are in packages/profile.
create table candidate_profile (
  account_id               uuid        not null,
  version                  integer     not null,
  father_name              text,
  mother_name              text,
  gender                   text,
  category                 text,
  aadhaar_ciphertext       bytea,
  aadhaar_key_id           text,
  perm_state_code          text,
  perm_line                text,
  perm_district_code       text,
  perm_district_name       text,
  perm_subdivision_code    text,
  perm_police_station_code text,
  perm_police_station_name text,
  perm_post_office         text,
  perm_pin_code            text,
  perm_railway_station     text,
  comm_same_as_perm        boolean,
  comm_state_code          text,
  comm_line                text,
  comm_district_code       text,
  comm_district_name       text,
  comm_subdivision_code    text,
  comm_police_station_code text,
  comm_police_station_name text,
  comm_post_office         text,
  comm_pin_code            text,
  comm_railway_station     text,
  education                jsonb       not null default '[]',
  languages                jsonb       not null default '[]',
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint candidate_profile_pkey primary key (account_id),
  constraint candidate_profile_account_id_fkey foreign key (account_id)
    references candidate_account (id),
  constraint candidate_profile_version_check check (version >= 1),
  constraint candidate_profile_aadhaar_check
    check ((aadhaar_ciphertext is null) = (aadhaar_key_id is null)),
  constraint candidate_profile_aadhaar_length_check
    check (aadhaar_ciphertext is null or octet_length(aadhaar_ciphertext) = 40),
  constraint candidate_profile_aadhaar_key_id_check
    check (aadhaar_key_id is null or aadhaar_key_id ~ '^[a-z0-9]{1,16}$'),
  constraint candidate_profile_perm_check
    check (num_nonnulls(perm_state_code, perm_line, perm_post_office, perm_pin_code,
      perm_railway_station) in (0, 5)),
  constraint candidate_profile_perm_no_state_check
    check (perm_state_code is not null or num_nonnulls(perm_district_code, perm_district_name,
      perm_subdivision_code, perm_police_station_code, perm_police_station_name) = 0),
  constraint candidate_profile_perm_wb_check
    check (perm_state_code is distinct from 'IN-WB' or (num_nonnulls(perm_district_code,
      perm_subdivision_code, perm_police_station_code) = 3 and num_nonnulls(perm_district_name,
      perm_police_station_name) = 0)),
  constraint candidate_profile_perm_other_state_check
    check (perm_state_code is null or perm_state_code = 'IN-WB' or (num_nonnulls(perm_district_code,
      perm_subdivision_code, perm_police_station_code) = 0 and num_nonnulls(perm_district_name,
      perm_police_station_name) = 2)),
  constraint candidate_profile_perm_district_name_check
    check (char_length(perm_district_name) between 1 and 100),
  constraint candidate_profile_perm_police_station_name_check
    check (char_length(perm_police_station_name) between 1 and 100),
  constraint candidate_profile_perm_pin_code_check check (perm_pin_code ~ '^[1-9][0-9]{5}$'),
  constraint candidate_profile_perm_state_fkey
    foreign key (perm_state_code) references state (code),
  constraint candidate_profile_perm_subdivision_fkey
    foreign key (perm_subdivision_code, perm_district_code)
    references subdivision (code, district_code),
  constraint candidate_profile_perm_police_station_fkey
    foreign key (perm_police_station_code, perm_subdivision_code)
    references police_station (code, subdivision_code),
  constraint candidate_profile_comm_same_check
    check (comm_same_as_perm is not true or num_nonnulls(comm_state_code, comm_line,
      comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code,
      comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station) = 0),
  constraint candidate_profile_comm_none_check
    check (comm_same_as_perm is not null or num_nonnulls(comm_state_code, comm_line,
      comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code,
      comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station) = 0),
  constraint candidate_profile_comm_other_check
    check (comm_same_as_perm is not false or num_nonnulls(comm_state_code, comm_line,
      comm_post_office, comm_pin_code, comm_railway_station) = 5),
  constraint candidate_profile_comm_wb_check
    check (comm_state_code is distinct from 'IN-WB' or (num_nonnulls(comm_district_code,
      comm_subdivision_code, comm_police_station_code) = 3 and num_nonnulls(comm_district_name,
      comm_police_station_name) = 0)),
  constraint candidate_profile_comm_other_state_check
    check (comm_state_code is null or comm_state_code = 'IN-WB' or (num_nonnulls(comm_district_code,
      comm_subdivision_code, comm_police_station_code) = 0 and num_nonnulls(comm_district_name,
      comm_police_station_name) = 2)),
  constraint candidate_profile_comm_district_name_check
    check (char_length(comm_district_name) between 1 and 100),
  constraint candidate_profile_comm_police_station_name_check
    check (char_length(comm_police_station_name) between 1 and 100),
  constraint candidate_profile_comm_pin_code_check check (comm_pin_code ~ '^[1-9][0-9]{5}$'),
  constraint candidate_profile_comm_state_fkey
    foreign key (comm_state_code) references state (code),
  constraint candidate_profile_comm_subdivision_fkey
    foreign key (comm_subdivision_code, comm_district_code)
    references subdivision (code, district_code),
  constraint candidate_profile_comm_police_station_fkey
    foreign key (comm_police_station_code, comm_subdivision_code)
    references police_station (code, subdivision_code)
);

-- The rights. Each right is explicit (0002: no default rights). prb_app reads the masters (not the
-- commissionerates) and reads, adds and changes a profile; it cannot change the account ID or the
-- time of the first write, and it cannot remove a row (no DELETE, no TRUNCATE). The loader of the
-- masters uses the migration login. prb_read reads all, except the Aadhaar ciphertext. prb_otp_dir
-- gets nothing.
revoke all on state, commissionerate, district, subdivision, police_station, candidate_profile
  from public, prb_app, prb_read, prb_otp_dir;
grant select on state, district, subdivision, police_station to prb_app;
grant select on state, commissionerate, district, subdivision, police_station to prb_read;
grant select, insert on candidate_profile to prb_app;
grant update (version, father_name, mother_name, gender, category, aadhaar_ciphertext,
  aadhaar_key_id, perm_state_code, perm_line, perm_district_code, perm_district_name,
  perm_subdivision_code, perm_police_station_code, perm_police_station_name, perm_post_office,
  perm_pin_code, perm_railway_station, comm_same_as_perm, comm_state_code, comm_line,
  comm_district_code, comm_district_name, comm_subdivision_code, comm_police_station_code,
  comm_police_station_name, comm_post_office, comm_pin_code, comm_railway_station, education,
  languages, updated_at) on candidate_profile to prb_app;
grant select (account_id, version, father_name, mother_name, gender, category, aadhaar_key_id,
  perm_state_code, perm_line, perm_district_code, perm_district_name, perm_subdivision_code,
  perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code,
  perm_railway_station, comm_same_as_perm, comm_state_code, comm_line, comm_district_code,
  comm_district_name, comm_subdivision_code, comm_police_station_code, comm_police_station_name,
  comm_post_office, comm_pin_code, comm_railway_station, education, languages, created_at,
  updated_at) on candidate_profile to prb_read;

-- The redaction list with 2 pairs: the trigger function of 0006 with the pair
-- ('candidate_profile', 'aadhaar_ciphertext') added. aadhaar_key_id is not redacted. The text is
-- auditRecordChangeSource() of packages/db/src/audit-triggers.ts (the unit test compares them).
-- No dynamic SQL. The body has no comment (see 0006). The header, the owner and the rights stay
-- as 0006 and 0002 set them.
create or replace function public.audit_record_change() returns trigger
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
          ('candidate_profile', 'aadhaar_ciphertext')) as r(table_name, column_name)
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

-- The check of 0006 with 1 change: the digest of the body above. The migration runner runs the
-- same check as a fixed text with the digest of the newest applied redaction list as a parameter
-- (audit-triggers.ts): keep the texts the same. The rights stay as 0002 set them.
create or replace function public.audit_trigger_problems() returns table (table_name text, problem text)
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
              = '46b2d02674e98c5a52bc66d19b88dbad1356d8a3ce99115615a61e10133789ee')
  ) as r
  order by r.table_name collate "C", r.problem collate "C"
$$;
