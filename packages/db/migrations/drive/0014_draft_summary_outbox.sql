-- R1-23 (owner decision 2026-12-15, item plan L10, L11 and L17): a draft reaches the candidate
-- summary through the outbox of R1-04. The key of a draft is the negative draft id: a draft id and
-- an application id come from 2 identity sequences and can be equal. No table and no column
-- changes, and no right of prb_app: the function is security definer (as summary_outbox_write).
--
-- 1 outbox row for the start of a draft (insert, version 1), for its delete (version + 1, deleted
-- true) and for its submit (R1-16 sets submitted_at and application_id together; version + 1,
-- deleted true): after the submit the application row (positive id) is the only row of the
-- candidate and the drive. A save writes no row, and the delete of a submitted draft writes none.
create function draft_summary_outbox_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  if TG_OP = 'INSERT' then
    insert into summary_outbox (application_id, version, payload)
      values (-new.id, 1, pg_catalog.jsonb_build_object(
        'application_id', -new.id, 'application_no', null::text,
        'candidate_id', new.candidate_id, 'application_state', 'draft',
        'payment_state', null::text, 'current_stage', null::text,
        'changed_at', new.created_at, 'version', 1, 'deleted', false));
  elsif TG_OP = 'DELETE' then
    -- A submitted draft has its delete payload already (the submit).
    if old.submitted_at is not null then
      return null;
    end if;
    insert into summary_outbox (application_id, version, payload)
      values (-old.id, old.version + 1, pg_catalog.jsonb_build_object(
        'application_id', -old.id, 'application_no', null::text,
        'candidate_id', null::text, 'application_state', 'draft',
        'payment_state', null::text, 'current_stage', null::text,
        'changed_at', pg_catalog.now(), 'version', old.version + 1, 'deleted', true));
  else
    insert into summary_outbox (application_id, version, payload)
      values (-new.id, new.version + 1, pg_catalog.jsonb_build_object(
        'application_id', -new.id, 'application_no', null::text,
        'candidate_id', null::text, 'application_state', 'draft',
        'payment_state', null::text, 'current_stage', null::text,
        'changed_at', pg_catalog.now(), 'version', new.version + 1, 'deleted', true));
  end if;
  return null;
end $$;

create trigger draft_summary_outbox after insert on application_draft
  for each row execute function draft_summary_outbox_write();
create trigger draft_summary_outbox_delete after delete on application_draft
  for each row execute function draft_summary_outbox_write();
create trigger draft_summary_outbox_submit after update of submitted_at on application_draft
  for each row when (old.submitted_at is null and new.submitted_at is not null)
  execute function draft_summary_outbox_write();
revoke all on function draft_summary_outbox_write() from public;
