-- R1-22 (design §8.6, item plan P7, P18, P19, P20): the edit of a submitted application in the
-- edit window of its drive version. The number 0017 is reserved for R1-76. The runner adds the
-- triggers audit_row (argument id), audit_truncate and audit_delete_guard to application_edit
-- after this file. The row of an application is updated, never deleted and inserted again.
-- Deploy note: the documents worker of the release before R1-22 writes its message rows with
-- `on conflict (application_id, kind, channel)`; that key goes in this file. Stop the documents
-- worker, migrate, then start the worker of this release.

-- The count of the saved edits. The version of an application is edit_count + 1.
alter table application
  add column edit_count integer not null default 0,
  add constraint application_edit_count_check check (edit_count between 0 and 10);

-- 1 row for each saved edit: the version before and after, the config version of the rules, and
-- only the changed fields with their old and their new values. prb_app can read and add a row;
-- a row never changes.
create table application_edit (
  id             bigint      generated always as identity,
  application_id bigint      not null,
  edit_no        integer     not null,
  from_version   integer     not null,
  to_version     integer     not null,
  config_version integer     not null,
  old_values     jsonb       not null,
  new_values     jsonb       not null,
  edited_by      text        not null,
  edited_at      timestamptz not null,
  constraint application_edit_pkey primary key (id),
  constraint application_edit_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_edit_no_key unique (application_id, edit_no),
  constraint application_edit_no_check check (edit_no between 1 and 10),
  constraint application_edit_version_check
    check (to_version = from_version + 1 and from_version = edit_no),
  constraint application_edit_values_check
    check (jsonb_typeof(old_values) = 'object' and jsonb_typeof(new_values) = 'object'),
  constraint application_edit_edited_by_check check (edited_by <> '')
);
revoke all on application_edit from public, prb_app, prb_read;
grant select, insert on application_edit to prb_app;

-- The edit number of a PDF: the edit_count that the job read. 0 is the PDF of the submit. The
-- download gives the row of the highest edit number; the older rows stay.
alter table application_document
  add column edit_no integer not null default 0,
  add constraint application_document_edit_no_check check (edit_no between 0 and 10);
create index application_document_current_idx
  on application_document (application_id, kind, edit_no desc, id desc);

-- The messages of an edit: kind 'edit', 1 SMS row and 1 e-mail row for each edit number.
alter table application_message
  add column edit_no integer not null default 0,
  drop constraint application_message_kind_check,
  add constraint application_message_kind_check check (kind in ('confirmation', 'edit')),
  add constraint application_message_edit_no_check
    check (edit_no between 0 and 10 and (kind = 'edit') = (edit_no > 0)),
  drop constraint application_message_channel_key,
  add constraint application_message_edit_channel_key
    unique (application_id, kind, edit_no, channel);

alter table document_todo
  drop constraint document_todo_kind_check,
  add constraint document_todo_kind_check
    check (kind in ('application_pdf', 'confirmation', 'edit_notice'));

-- As 0003, with edit_count in the compared values: an edit gives a new summary version and 1
-- outbox row (the payload keeps its 9 keys).
create or replace function summary_version_set() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' then
    new.summary_version := 1;
    new.changed_at := pg_catalog.now();
  elsif (new.application_no, new.candidate_id, new.state, new.payment_state, new.stage,
        new.edit_count)
      is distinct from (old.application_no, old.candidate_id, old.state, old.payment_state,
        old.stage, old.edit_count) then
    new.summary_version := old.summary_version + 1;
    new.changed_at := pg_catalog.now();
  else
    new.summary_version := old.summary_version;
    new.changed_at := old.changed_at;
  end if;
  return new;
end $$;

-- As 0015, plus: an update that raises edit_count adds the rows 'application_pdf' (the PDF of the
-- new version) and 'edit_notice' (the SMS and the e-mail of the edit). An edit adds no
-- 'confirmation' row.
create or replace function document_todo_add() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.submitted_at is not null and (TG_OP = 'INSERT' or old.submitted_at is null)
      and not exists (select 1 from public.application_document d
                       where d.application_id = new.id and d.kind = 'application_pdf') then
    insert into public.document_todo (application_id, kind) values (new.id, 'application_pdf')
      on conflict do nothing;
  end if;
  if coalesce(new.submitted_at is not null and new.state = 'submitted'
        and new.payment_state in ('not_required', 'paid'), false)
      and (TG_OP = 'INSERT' or not coalesce(old.submitted_at is not null
        and old.state = 'submitted' and old.payment_state in ('not_required', 'paid'), false))
      and (select pg_catalog.count(*) from public.application_message m
            where m.application_id = new.id and m.kind = 'confirmation') < 2 then
    insert into public.document_todo (application_id, kind) values (new.id, 'confirmation')
      on conflict do nothing;
  end if;
  if TG_OP = 'UPDATE' and new.edit_count > old.edit_count then
    insert into public.document_todo (application_id, kind) values (new.id, 'application_pdf')
      on conflict do nothing;
    insert into public.document_todo (application_id, kind) values (new.id, 'edit_notice')
      on conflict do nothing;
  end if;
  return null;
end $$;

-- As 0015, with the edit number. The row 'application_pdf' goes only with a PDF of the current
-- edit; the row 'edit_notice' goes with the second message of the current edit. The current edit
-- is read with `for share`: an edit that is not committed makes the job wait, and the job then
-- reads the new edit_count, so the row of the new edit stays.
create or replace function document_todo_done() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_kind text;
  v_edit_count integer;
begin
  if TG_TABLE_NAME = 'application_document' or new.kind = 'edit' then
    select a.edit_count into v_edit_count from public.application a
     where a.id = new.application_id for share;
  end if;
  if TG_TABLE_NAME = 'application_document' then
    if new.edit_no < v_edit_count then
      return null;
    end if;
    v_kind := 'application_pdf';
  elsif new.kind = 'edit' then
    if (select pg_catalog.count(*) from public.application_message m
         where m.application_id = new.application_id and m.kind = 'edit'
           and m.edit_no = v_edit_count) < 2 then
      return null;
    end if;
    v_kind := 'edit_notice';
  elsif (select pg_catalog.count(*) from public.application_message m
          where m.application_id = new.application_id and m.kind = 'confirmation') >= 2 then
    v_kind := 'confirmation';
  else
    return null;
  end if;
  if exists (select 1 from public.document_todo t
              where t.application_id = new.application_id and t.kind = v_kind) then
    delete from public.document_todo t
     where t.application_id = new.application_id and t.kind = v_kind;
  end if;
  return null;
end $$;
