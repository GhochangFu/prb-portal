-- R1-14 (lead decision L1): the draft of an application. 1 row for each candidate.
-- R1-16 moves a draft into application at the final submit. prb_app can read, add and change a
-- draft; it cannot remove one. The runner adds the triggers audit_row (argument id),
-- audit_truncate and audit_delete_guard after this file.
create table application_draft (
  id             bigint      generated always as identity,
  candidate_id   text        not null,
  config_version integer     not null,
  rules_version  text        not null,
  field_values   jsonb       not null default '{}'::jsonb,
  saved_sections text[]      not null default '{}',
  version        integer     not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint application_draft_pkey primary key (id),
  constraint application_draft_candidate_id_key unique (candidate_id),
  constraint application_draft_candidate_id_check check (candidate_id <> ''),
  constraint application_draft_config_version_check check (config_version >= 1),
  constraint application_draft_field_values_check check (jsonb_typeof(field_values) = 'object'),
  -- A size limit: 64 KiB of JSON text. A form has some tens of short answers (review nit 2).
  constraint application_draft_field_values_size check (octet_length(field_values::text) <= 65536),
  constraint application_draft_version_check check (version >= 1)
);
revoke all on application_draft from public, prb_app;
grant select, insert, update on application_draft to prb_app;
