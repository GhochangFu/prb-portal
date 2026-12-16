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
