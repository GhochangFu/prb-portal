-- R1-16 (lead decision L5): the final submit. 1 sequence for the application numbers of this
-- drive (gaps are permitted), the submit columns of application, and the lock of a draft. The
-- column declarations of application is the copy of application_draft.declarations of R1-60
-- (drive file 0010; owner decision 2026-12-15: R1-60 owns the upload declarations).
create sequence application_no_seq as bigint start with 1 increment by 1 no cycle;
revoke all on sequence application_no_seq from public, prb_app;
grant usage on sequence application_no_seq to prb_app;

alter table application
  add column config_version      integer,
  add column rules_version       text,
  add column profile_snapshot    jsonb,
  add column place               text,
  add column declaration         jsonb,
  add column checklist           jsonb,
  add column declarations        jsonb,
  add column submitted_at        timestamptz,
  add constraint application_config_version_check check (config_version >= 1),
  add constraint application_profile_snapshot_check check (jsonb_typeof(profile_snapshot) = 'object'),
  add constraint application_place_check check (place <> '' and char_length(place) <= 50),
  add constraint application_declaration_check check (jsonb_typeof(declaration) = 'object'),
  add constraint application_checklist_check check (jsonb_typeof(checklist) = 'array'),
  add constraint application_declarations_check check (jsonb_typeof(declarations) = 'object'),
  -- The submit sets submitted_at and each submit column together. The check reads submitted_at,
  -- not the state: R1-04 permits a row with the state 'submitted' to lose its candidate (the
  -- release of TC-R1-04-26, -36, -37, -53, -55), and a submitted application has a candidate.
  add constraint application_submitted_check check (
    submitted_at is null
    or (candidate_id is not null and config_version is not null and rules_version is not null
      and profile_snapshot is not null and place is not null and declaration is not null
      and checklist is not null and declarations is not null));

alter table application_draft
  add column submitted_at        timestamptz,
  add column application_id      bigint,
  -- The submit sets application_id in the transaction of the insert of the application row.
  add constraint application_draft_application_id_fkey
    foreign key (application_id) references application (id),
  add constraint application_draft_application_id_key unique (application_id),
  add constraint application_draft_submitted_check
    check ((submitted_at is null) = (application_id is null));

-- The second guard of the lock (planner decision P9): no update of a submitted draft.
create function application_draft_lock() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.submitted_at is not null then
    raise exception 'application_submitted' using errcode = '23514',
      constraint = 'application_draft_lock';
  end if;
  return new;
end $$;
create trigger application_draft_lock before update on application_draft
  for each row execute function application_draft_lock();
revoke all on function application_draft_lock() from public;
