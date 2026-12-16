-- R1-17 (lead decision L5): the documents and the messages of a submitted application. The runner
-- adds the triggers audit_row (argument id), audit_truncate and audit_delete_guard after this file.
create table application_document (
  id               bigint      generated always as identity,
  application_id   bigint      not null,
  kind             text        not null,
  source_digest    text        not null,
  template_code    text        not null,
  template_version integer     not null,
  language         text        not null,
  object_key       text        not null,
  size_bytes       integer     not null,
  sha256           text        not null,
  made_at          timestamptz not null,
  constraint application_document_pkey primary key (id),
  constraint application_document_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_document_source_key unique (application_id, kind, source_digest),
  constraint application_document_object_key_key unique (object_key),
  constraint application_document_kind_check check (kind in ('application_pdf')),
  constraint application_document_source_digest_check check (source_digest ~ '^[0-9a-f]{64}$'),
  constraint application_document_template_code_check
    check (template_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint application_document_template_version_check check (template_version >= 1),
  constraint application_document_language_check check (language in ('en', 'bn')),
  constraint application_document_object_key_check
    check (object_key ~ '^documents/[a-z][a-z0-9_]{0,52}/[a-z2-7]{26}$'),
  constraint application_document_size_bytes_check check (size_bytes between 1 and 20971520),
  constraint application_document_sha256_check check (sha256 ~ '^[A-Za-z0-9+/]{43}=$')
);
create index application_document_latest_idx
  on application_document (application_id, kind, id desc);
revoke all on application_document from public, prb_app;
grant select, insert on application_document to prb_app;

create table application_message (
  id             bigint      generated always as identity,
  application_id bigint      not null,
  kind           text        not null,
  channel        text        not null,
  state          text        not null,
  job_id         uuid,
  template_code  text        not null,
  queued_at      timestamptz not null,
  constraint application_message_pkey primary key (id),
  constraint application_message_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_message_channel_key unique (application_id, kind, channel),
  constraint application_message_kind_check check (kind in ('confirmation')),
  constraint application_message_channel_check check (channel in ('sms', 'email')),
  constraint application_message_state_check check (state in ('queued', 'skipped')),
  constraint application_message_job_id_check check ((state = 'queued') = (job_id is not null)),
  constraint application_message_template_code_check
    check (template_code ~ '^[a-z][a-z0-9_]{0,63}$')
);
revoke all on application_message from public, prb_app;
grant select, insert on application_message to prb_app;

-- R1-17 item gate R2: the todo list of the documents sweep. The sweep reads this table, not each
-- submitted application, so the cost of a sweep follows the backlog and not the size of the
-- drive. The trigger document_todo on application adds 1 row 'application_pdf' when submitted_at
-- becomes set and the application has no PDF row, and 1 row 'confirmation' when the application
-- becomes complete (state 'submitted' and payment_state 'not_required' or 'paid') and has fewer
-- than 2 confirmation rows. The triggers document_todo on application_document and
-- application_message delete the row in the transaction of the insert of the job (the PDF row;
-- the second confirmation row). Thus prb_app needs no right to change the list (R1-42: prb_app
-- deletes in no table of a drive). No foreign key: an application row is never deleted (0004),
-- and the sweep joins application.
create table document_todo (
  application_id bigint      not null,
  kind           text        not null,
  created_at     timestamptz not null default now(),
  constraint document_todo_pkey primary key (application_id, kind),
  constraint document_todo_kind_check check (kind in ('application_pdf', 'confirmation'))
);
revoke all on document_todo from public, prb_app;
grant select on document_todo to prb_app;

-- Security definer: no login has INSERT or DELETE on document_todo (as the 0003 summary
-- triggers).
create function document_todo_add() returns trigger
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
  return null;
end $$;

-- The delete runs only when the row exists: the guard audit_delete_guard (for each statement)
-- then needs the actor context, which the job sets (withAudit).
create function document_todo_done() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_kind text;
begin
  if TG_TABLE_NAME = 'application_document' then
    v_kind := 'application_pdf';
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
revoke all on function document_todo_add() from public;
revoke all on function document_todo_done() from public;

-- Enabled always: the list follows each change, also of a session with session_replication_role
-- replica (superuser only; the audit triggers do not run there).
create trigger document_todo after insert or update on application
  for each row execute function document_todo_add();
alter table application enable always trigger document_todo;
create trigger document_todo after insert on application_document
  for each row execute function document_todo_done();
alter table application_document enable always trigger document_todo;
create trigger document_todo after insert on application_message
  for each row execute function document_todo_done();
alter table application_message enable always trigger document_todo;

-- The applications that need a job at the time of this file (no document and no message row can
-- exist yet: the 2 tables are new in this file).
insert into document_todo (application_id, kind)
  select id, 'application_pdf' from application where submitted_at is not null;
insert into document_todo (application_id, kind)
  select id, 'confirmation' from application
   where submitted_at is not null and state = 'submitted'
     and payment_state in ('not_required', 'paid');
