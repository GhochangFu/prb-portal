-- R1-108 (2 of 2): the send of a draft, the record of a version by a process of its own, and the
-- alerts. Only the code of packages/drive-config/src reads and changes these tables.
-- drive_config_record_request holds 1 row for each send of a draft: the draft and its revision, the
-- hashes of the content, the test candidates and the open points, the person and the reason. The
-- admin group of the API (prb_admin) inserts it and can cancel it; the process that records a
-- version (prb_recorder) claims it and writes the result. prb_app, prb_read and prb_otp_dir have
-- no right on it. drive_config_alert holds 1 row for each recorded or published version and each
-- active super admin. Only triggers insert it; the worker reads it and writes processed_at.
-- The draft (0037) gets the states sent and recorded. The guards read session_user and stop only
-- the 2 service logins: the command `drive-config record` does not change.
-- drive_config_publish (0012) gets the column persons: each person who ever took part in the publish
-- of the version.
-- `cli bootstrap` must run before this file: it makes the login prb_recorder.
-- Lock order of each transaction: the draft row first, then the request row. The claim locks only
-- the request row.
-- The claim writes no audit_event: its audit_change row has db_user prb_recorder and no actor.
-- Limits: the admin group sets the audit context itself, and the owner can disable a trigger. A
-- login with the rights of the API can mark an alert as processed before the worker sends it; the
-- audit log keeps the change.
-- No column holds a secret: the redaction list does not change. The runner adds the triggers
-- audit_row (the primary key column), audit_truncate and audit_delete_guard to the 2 tables after
-- this file.

alter table drive_config_draft drop constraint drive_config_draft_state_check;
alter table drive_config_draft add constraint drive_config_draft_state_check
  check (state in ('open', 'sent', 'recorded', 'discarded'));
drop index drive_config_draft_one_open_key;
create unique index drive_config_draft_one_open_key on drive_config_draft (drive_code)
  where state in ('open', 'sent');

create table drive_config_record_request (
  id uuid not null default gen_random_uuid(),
  draft_id uuid not null,
  drive_code text not null,
  version integer not null,
  draft_revision integer not null,
  content_hash text not null,
  candidates_hash text not null,
  open_points_hash text,
  requested_by uuid not null,
  -- clock_timestamp: the requests of 1 draft are in the order of their inserts, also when a
  -- transaction waited for the lock of the draft.
  requested_at timestamptz not null default clock_timestamp(),
  reason text not null,
  state text not null default 'queued',
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  result_code text,
  expected_version integer,
  constraint drive_config_record_request_pkey primary key (id),
  constraint drive_config_record_request_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_record_request_requested_by_fkey
    foreign key (requested_by) references staff_account (id),
  constraint drive_config_record_request_drive_code_check
    check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_record_request_version_check check (version between 1 and 999999),
  constraint drive_config_record_request_draft_revision_check check (draft_revision >= 1),
  constraint drive_config_record_request_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_candidates_hash_check
    check (candidates_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_open_points_hash_check
    check (open_points_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_reason_check
    check (char_length(reason) between 1 and 1000 and reason !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint drive_config_record_request_state_check
    check (state in ('queued', 'running', 'recorded', 'refused', 'failed', 'cancelled')),
  constraint drive_config_record_request_attempts_check check (attempts between 0 and 1000),
  constraint drive_config_record_request_claimed_check
    check (state <> 'running' or claimed_at is not null),
  constraint drive_config_record_request_finished_check
    check ((finished_at is not null) = (state in ('recorded', 'refused', 'failed', 'cancelled'))),
  constraint drive_config_record_request_result_check
    check ((result_code is not null) = (state in ('refused', 'failed'))),
  constraint drive_config_record_request_result_code_check check (result_code in (
    'draft_not_sent', 'content_too_large', 'content_changed', 'requester_not_allowed',
    'drive_code_reserved', 'not_editable_changed', 'invalid_config', 'test_candidates_missing',
    'test_candidates_failed', 'check_timeout', 'drive_not_found', 'drive_not_ready',
    'version_conflict', 'version_gap', 'too_many_attempts')),
  constraint drive_config_record_request_expected_version_check
    check ((expected_version is not null) = (result_code is not distinct from 'version_gap')
      and (expected_version is null or expected_version between 1 and 1000000))
);
create unique index drive_config_record_request_one_live_key
  on drive_config_record_request (draft_id) where state in ('queued', 'running');
create index drive_config_record_request_claim_idx
  on drive_config_record_request (next_attempt_at, id) where state in ('queued', 'running');
create index drive_config_record_request_version_idx
  on drive_config_record_request (drive_code, version, content_hash);

-- Each insert, for each login: the person of the request is the super admin of the audit context,
-- and the request is for the present state of an open draft.
create function drive_config_record_request_check() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.requested_by::text is distinct from lower(nullif(btrim(
        current_setting('prb.actor_id', true)), ''))
      or btrim(current_setting('prb.actor_role', true)) is distinct from 'super_admin' then
    raise exception 'drive_config_record_request_actor_mismatch' using errcode = '42501';
  end if;
  perform 1 from public.drive_config_draft d
    where d.id = new.draft_id and d.state = 'open' and d.drive_code = new.drive_code
      and d.version = new.version and d.revision = new.draft_revision
    for share;
  if not found then
    raise exception 'drive_config_record_request_draft_mismatch' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_record_request_check() from public;
create trigger drive_config_record_request_check before insert on drive_config_record_request
  for each row execute function drive_config_record_request_check();

-- The states of a request. The login of the admin group: only queued to cancelled. The recorder:
-- the claim counts the try; an end keeps the count (the fence). An end state never changes.
create function drive_config_record_request_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user = 'prb_admin' then
    if old.state <> 'queued' or new.state <> 'cancelled' then
      raise exception 'drive_config_record_request_state' using errcode = '42501';
    end if;
    -- This login has no right on the column finished_at.
    new.finished_at := clock_timestamp();
  elsif session_user = 'prb_recorder' then
    if not (
      (old.state in ('queued', 'running') and new.state = 'running'
        and new.attempts = old.attempts + 1)
      or (old.state = 'running' and new.state in ('queued', 'recorded', 'refused', 'failed')
        and new.attempts = old.attempts)
    ) then
      raise exception 'drive_config_record_request_state' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function drive_config_record_request_guard() from public;
create trigger drive_config_record_request_guard before update on drive_config_record_request
  for each row execute function drive_config_record_request_guard();

-- The states of a draft for the 2 service logins. The request row changes first, then the draft.
create function drive_config_draft_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_request text;
begin
  if session_user not in ('prb_admin', 'prb_recorder') then
    return new;
  end if;
  if old.state <> 'open' and (new.config <> old.config or new.version <> old.version
      or new.revision <> old.revision or new.updated_by <> old.updated_by
      or new.updated_at <> old.updated_at) then
    raise exception 'drive_config_draft_not_open' using errcode = '42501';
  end if;
  if new.version <> old.version
      and (new.revision <> old.revision + 1 or new.config = old.config) then
    raise exception 'drive_config_draft_version' using errcode = '42501';
  end if;
  if new.state = old.state then
    if session_user = 'prb_recorder' then
      raise exception 'drive_config_draft_state' using errcode = '42501';
    end if;
    return new;
  end if;
  select r.state into v_request from public.drive_config_record_request r
    where r.draft_id = old.id and r.version = old.version and r.draft_revision = old.revision
    order by r.requested_at desc, r.id desc limit 1;
  if session_user = 'prb_admin' and (
      (old.state = 'open' and new.state = 'discarded')
      or (old.state = 'open' and new.state = 'sent' and new.revision = old.revision
        and new.config = old.config and v_request is not distinct from 'queued')
      or (old.state = 'sent' and new.state = 'open'
        and v_request is not distinct from 'cancelled')) then
    return new;
  end if;
  if session_user = 'prb_recorder' and old.state = 'sent' and (
      (new.state = 'recorded' and v_request is not distinct from 'recorded')
      or (new.state = 'open' and v_request in ('refused', 'failed'))) then
    return new;
  end if;
  raise exception 'drive_config_draft_state' using errcode = '42501';
end $$;
revoke all on function drive_config_draft_guard() from public;
create trigger drive_config_draft_guard before update on drive_config_draft
  for each row execute function drive_config_draft_guard();

-- An update of the test set: the draft is open (for the 2 service logins), and the person of the
-- audit context gets a writer row (for each login), as in 0037.
create function drive_config_draft_test_set_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor text := lower(nullif(btrim(current_setting('prb.actor_id', true)), ''));
begin
  if new.draft_id <> old.draft_id or v_actor is null then
    raise exception 'drive_config_draft_actor_mismatch' using errcode = '42501';
  end if;
  if session_user in ('prb_admin', 'prb_recorder') then
    perform 1 from public.drive_config_draft d
      where d.id = old.draft_id and d.state = 'open' for share;
    if not found then
      raise exception 'drive_config_draft_not_open' using errcode = '42501';
    end if;
  end if;
  insert into public.drive_config_draft_writer (draft_id, staff_id)
    values (old.draft_id, v_actor::uuid)
    on conflict (draft_id, staff_id) do nothing;
  return new;
end $$;
revoke all on function drive_config_draft_test_set_guard() from public;
create trigger drive_config_draft_test_set_guard before update on drive_config_draft_test_set
  for each row execute function drive_config_draft_test_set_guard();

-- Each version of the login prb_recorder belongs to a request that runs now. Only the request row is
-- locked. The table check of 0008 already binds content_hash to the content.
create function drive_config_version_request() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user <> 'prb_recorder' then
    return new;
  end if;
  perform 1 from public.drive_config_record_request r
    where r.state = 'running' and r.drive_code = new.drive_code and r.version = new.version
      and r.content_hash = new.content_hash
    for share;
  if not found then
    raise exception 'drive_config_version_no_request' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_version_request() from public;
create trigger drive_config_version_request before insert on drive_config_version
  for each row execute function drive_config_version_request();

-- The same for the test set. xmin: the version row is from this transaction, so an old version never
-- gets a test set from this login. (The insert of the version must not be in a savepoint.)
create function drive_config_test_set_request() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user <> 'prb_recorder' then
    return new;
  end if;
  perform 1 from public.drive_config_version v
    join public.drive_config_record_request r on r.drive_code = v.drive_code
      and r.version = v.version and r.content_hash = v.content_hash
    where v.drive_code = new.drive_code and v.version = new.version
      and v.xmin = pg_current_xact_id()::xid and r.state = 'running'
      and r.candidates_hash = encode(sha256(convert_to(new.candidates, 'UTF8')), 'hex')
      and r.open_points_hash is not distinct from
        encode(sha256(convert_to(new.open_points, 'UTF8')), 'hex')
    for share of r;
  if not found then
    raise exception 'drive_config_test_set_no_request' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_test_set_request() from public;
create trigger drive_config_test_set_request before insert on drive_config_test_set
  for each row execute function drive_config_test_set_request();

-- The alerts (owner answer Q8). 1 row for each person who is an active super admin at this moment.
-- No unique key on the version: a version that becomes live again gives new rows.
-- The ID is the job ID of the message. There is no foreign key to the version: a row must not stop
-- the clean-up of a test system.
create table drive_config_alert (
  id uuid not null default gen_random_uuid(),
  kind text not null,
  drive_code text not null,
  version integer not null,
  staff_id uuid not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint drive_config_alert_pkey primary key (id),
  constraint drive_config_alert_kind_check check (kind in ('recorded', 'published')),
  constraint drive_config_alert_staff_id_fkey foreign key (staff_id) references staff_account (id)
);
create index drive_config_alert_pending_idx on drive_config_alert (created_at, id)
  where processed_at is null;

-- An alert is processed 1 time: the mark goes only from null to a time, for each login.
create function drive_config_alert_guard() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.processed_at is not null or new.processed_at is null then
    raise exception 'drive_config_alert_processed' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_alert_guard() from public;
create trigger drive_config_alert_guard before update on drive_config_alert
  for each row execute function drive_config_alert_guard();

create function drive_config_alert_recorded() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  insert into public.drive_config_alert (kind, drive_code, version, staff_id)
    select 'recorded', new.drive_code, new.version, s.id from public.staff_account s
      where s.role = 'super_admin' and s.status = 'active';
  return null;
end $$;
revoke all on function drive_config_alert_recorded() from public;
create trigger drive_config_alert_recorded after insert on drive_config_version
  for each row execute function drive_config_alert_recorded();

create function drive_config_alert_published() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.state <> 'published' or (TG_OP = 'UPDATE' and old.state = 'published') then
    return null;
  end if;
  insert into public.drive_config_alert (kind, drive_code, version, staff_id)
    select 'published', new.drive_code, new.version, s.id from public.staff_account s
      where s.role = 'super_admin' and s.status = 'active';
  return null;
end $$;
revoke all on function drive_config_alert_published() from public;
create trigger drive_config_alert_published after insert or update on drive_config_publish
  for each row execute function drive_config_alert_published();

-- The persons of a publish row (owner answer Q9): the IDs of all persons who ever
-- prepared, approved or published the version. decided_by of a refused version is a person who
-- refused it, not one who approved it, so this person is not added. A new prepare or a new publish writes other persons into
-- these columns; a person who took part can still never approve the re-check of the version. Only
-- this trigger writes the column: a value of the statement has no effect, for each login, and a
-- person never goes away.
alter table drive_config_publish add column persons uuid[] not null default '{}';

create function drive_config_publish_persons() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare
  v_persons uuid[] := array[new.prepared_by, new.published_by,
    case when new.state <> 'refused' then new.decided_by end];
begin
  if TG_OP = 'UPDATE' then
    v_persons := v_persons || old.persons;
  end if;
  new.persons := array(select distinct p.id from unnest(v_persons) p (id)
    where p.id is not null order by p.id);
  return new;
end $$;
revoke all on function drive_config_publish_persons() from public;
create trigger drive_config_publish_persons before insert or update on drive_config_publish
  for each row execute function drive_config_publish_persons();
-- The present rows: the trigger adds the persons.
update drive_config_publish set state = state;

revoke all on drive_config_record_request, drive_config_alert
  from public, prb_app, prb_admin, prb_read, prb_otp_dir, prb_recorder;

grant select on drive_config_record_request to prb_admin;
grant insert (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash,
  open_points_hash, requested_by, reason) on drive_config_record_request to prb_admin;
grant update (state) on drive_config_record_request to prb_admin;
grant update (version) on drive_config_draft to prb_admin;
grant update (candidates) on drive_config_draft_test_set to prb_admin;

grant select on drive_config_alert to prb_app;
grant update (processed_at) on drive_config_alert to prb_app;

grant select on drive_config_record_request, drive_config_draft, drive_config_draft_test_set,
  drive_config_draft_writer, drive_database, district, subdivision, drive_config_version,
  drive_config_test_set to prb_recorder;
grant select (id, role, status) on staff_account to prb_recorder;
grant insert (drive_code, version, content_hash, content, rules_version)
  on drive_config_version to prb_recorder;
grant insert (drive_code, version, candidates, open_points) on drive_config_test_set to prb_recorder;
-- INSERT only: insertEvent of @prb/audit has no RETURNING.
grant insert on audit_event to prb_recorder;
grant update (state, attempts, next_attempt_at, claimed_at, finished_at, result_code,
  expected_version) on drive_config_record_request to prb_recorder;
grant update (state) on drive_config_draft to prb_recorder;
