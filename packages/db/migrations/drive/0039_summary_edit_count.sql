-- R1-84 and R1-86 (owner answers Q10 (b) and Q16 of R1-22, 2026-12-18): the summary payload of an
-- application has 2 more keys: edit_count and config_version. The number is that of the central
-- file. The payload of a draft (0014) keeps its 9 keys.
-- Deploy note: the summary worker of the release before this item refuses a payload with the new
-- keys. Stop the summary worker, migrate (central, then the drives), then start the worker of this
-- release.

-- A change of an application waits until this migration ends. Without this lock, a change that comes
-- after the lock of summary_outbox runs the old trigger function: its payload has a higher version
-- and not the 2 new keys, and the summary loses the 2 values.
lock table application in share row exclusive mode;

-- The 9 keys of 0003, and both new keys or none: an old row that is not copied yet stays valid.
alter table summary_outbox
  drop constraint summary_outbox_payload_check,
  add constraint summary_outbox_payload_check check (
    case when jsonb_typeof(payload) = 'object' then
      payload ?& array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version', 'deleted']
      and payload - array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version', 'deleted', 'edit_count',
        'config_version'] = '{}'::jsonb
      and (payload ? 'edit_count') = (payload ? 'config_version')
      and coalesce(jsonb_typeof(payload -> 'edit_count') = 'number', true)
      and coalesce(jsonb_typeof(payload -> 'config_version') in ('number', 'null'), true)
      and jsonb_typeof(payload -> 'deleted') = 'boolean'
      and payload -> 'version' = to_jsonb(version)
      and payload -> 'application_id' = to_jsonb(application_id)
    else false end);

-- As 0018, with config_version in the compared values: a move of an application to a new version of
-- its drive gives a new summary version and 1 outbox row.
create or replace function summary_version_set() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' then
    new.summary_version := 1;
    new.changed_at := pg_catalog.now();
  elsif (new.application_no, new.candidate_id, new.state, new.payment_state, new.stage,
        new.edit_count, new.config_version)
      is distinct from (old.application_no, old.candidate_id, old.state, old.payment_state,
        old.stage, old.edit_count, old.config_version) then
    new.summary_version := old.summary_version + 1;
    new.changed_at := pg_catalog.now();
  else
    new.summary_version := old.summary_version;
    new.changed_at := old.changed_at;
  end if;
  return new;
end $$;

-- As 0003, with the 2 new keys.
create or replace function summary_outbox_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  if TG_OP = 'DELETE' then
    insert into summary_outbox (application_id, version, payload)
      values (old.id, old.summary_version + 1, pg_catalog.jsonb_build_object(
        'application_id', old.id, 'application_no', old.application_no,
        'candidate_id', null::text, 'application_state', old.state,
        'payment_state', old.payment_state, 'current_stage', old.stage,
        'changed_at', pg_catalog.now(), 'version', old.summary_version + 1, 'deleted', true,
        'edit_count', old.edit_count, 'config_version', old.config_version));
    return null;
  end if;
  if TG_OP = 'UPDATE' and new.summary_version = old.summary_version then
    return null;
  end if;
  insert into summary_outbox (application_id, version, payload)
    values (new.id, new.summary_version, pg_catalog.jsonb_build_object(
      'application_id', new.id, 'application_no', new.application_no,
      'candidate_id', new.candidate_id, 'application_state', new.state,
      'payment_state', new.payment_state, 'current_stage', new.stage,
      'changed_at', new.changed_at, 'version', new.summary_version, 'deleted', false,
      'edit_count', new.edit_count, 'config_version', new.config_version));
  return null;
end $$;

-- 1 payload for each application that has a summary version: the same version and the same values,
-- with the 2 new keys. The copy job repairs a summary row of an equal version (R1-04), so the old
-- rows get the 2 values with no manual rebuild. A row with version 0 has no outbox row (0003).
set local timezone = 'UTC';
insert into summary_outbox (application_id, version, payload)
  select a.id, a.summary_version, jsonb_build_object(
      'application_id', a.id, 'application_no', a.application_no,
      'candidate_id', a.candidate_id, 'application_state', a.state,
      'payment_state', a.payment_state, 'current_stage', a.stage,
      'changed_at', a.changed_at, 'version', a.summary_version, 'deleted', false,
      'edit_count', a.edit_count, 'config_version', a.config_version)
    from application a
    where a.summary_version >= 1
    order by a.id;
