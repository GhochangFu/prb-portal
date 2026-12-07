-- R1-04, drive part 1: the summary columns of application and the table summary_outbox.
alter table application
  add column candidate_id    text,
  add column state           text,
  add column stage           text,
  add column district        text,
  add column summary_version bigint      not null default 0,
  add column changed_at      timestamptz not null default now(),
  add constraint application_candidate_id_key unique (candidate_id),
  add constraint application_candidate_id_check check (candidate_id <> '');
create table summary_outbox (
  id             bigint      generated always as identity,
  application_id bigint      not null,
  version        bigint      not null,
  payload        jsonb       not null,
  created_at     timestamptz not null default now(),
  processed_at   timestamptz,
  constraint summary_outbox_pkey primary key (id),
  constraint summary_outbox_version_check check (version >= 1),
  constraint summary_outbox_payload_check check (
    case when jsonb_typeof(payload) = 'object' then
      payload ?& array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version', 'deleted']
      and payload - array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version', 'deleted'] = '{}'::jsonb
      and jsonb_typeof(payload -> 'deleted') = 'boolean'
      and payload -> 'version' = to_jsonb(version)
      and payload -> 'application_id' = to_jsonb(application_id)
    else false end)
);
create index summary_outbox_unprocessed_idx on summary_outbox (id) where processed_at is null;
revoke all on summary_outbox from public, prb_app, prb_read;
grant select on summary_outbox to prb_app;
grant update (processed_at) on summary_outbox to prb_app;

-- R1-04, drive part 2: the version trigger and the outbox trigger of application.
-- The version and the time of the last change of the summary values. The values of the caller
-- for summary_version and changed_at have no effect.
create function summary_version_set() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' then
    new.summary_version := 1;
    new.changed_at := pg_catalog.now();
  elsif (new.application_no, new.candidate_id, new.state, new.payment_state, new.stage)
      is distinct from (old.application_no, old.candidate_id, old.state, old.payment_state,
        old.stage) then
    new.summary_version := old.summary_version + 1;
    new.changed_at := pg_catalog.now();
  else
    new.summary_version := old.summary_version;
    new.changed_at := old.changed_at;
  end if;
  return new;
end $$;

-- 1 outbox row for each insert, for each update that changed the version, and for each delete.
-- Security definer: no login has INSERT on summary_outbox.
-- A delete (item plan L6): the version is the old version + 1, the payload has the old values,
-- candidate_id null, changed_at the time of the delete and deleted true. The copy then marks the
-- summary row as deleted. It keeps the version, so an older payload cannot be written after it.
create function summary_outbox_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  if TG_OP = 'DELETE' then
    insert into summary_outbox (application_id, version, payload)
      values (old.id, old.summary_version + 1, pg_catalog.jsonb_build_object(
        'application_id', old.id, 'application_no', old.application_no,
        'candidate_id', null::text, 'application_state', old.state,
        'payment_state', old.payment_state, 'current_stage', old.stage,
        'changed_at', pg_catalog.now(), 'version', old.summary_version + 1, 'deleted', true));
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
      'changed_at', new.changed_at, 'version', new.summary_version, 'deleted', false));
  return null;
end $$;

create trigger summary_version before insert or update on application
  for each row execute function summary_version_set();
create trigger summary_outbox after insert or update on application
  for each row execute function summary_outbox_write();
create trigger summary_outbox_delete after delete on application
  for each row execute function summary_outbox_write();
revoke all on function summary_version_set() from public;
revoke all on function summary_outbox_write() from public;
