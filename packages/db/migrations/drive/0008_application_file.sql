-- R1-15 (lead decision L3): 1 row for each upload link of a candidate. The runner adds the
-- triggers audit_row (argument id), audit_truncate and audit_delete_guard after this file.
-- The drive code part of a key has the character set of DRIVE_CODE_PATTERN of @prb/drives.
create table application_file (
  id               bigint      generated always as identity,
  candidate_id     text        not null,
  upload_id        text        not null,
  slot             text        not null,
  object_key       text        not null,
  content_type     text        not null,
  size_bytes       integer     not null,
  sha256           text        not null,
  config_version   integer     not null,
  state            text        not null default 'pending',
  refusal_code     text,
  issued_at        timestamptz not null,
  checked_at       timestamptz,
  print_key        text,
  print_size_bytes integer,
  print_sha256     text,
  print_state      text        not null default 'none',
  constraint application_file_pkey primary key (id),
  constraint application_file_upload_id_key unique (upload_id),
  constraint application_file_object_key_key unique (object_key),
  constraint application_file_print_key_key unique (print_key),
  constraint application_file_candidate_id_check check (candidate_id <> ''),
  constraint application_file_upload_id_check check (upload_id ~ '^[a-z2-7]{26}$'),
  constraint application_file_slot_check
    check (slot ~ '^(photo|signature|document\.[A-Za-z][A-Za-z0-9_]{0,63})$'),
  constraint application_file_object_key_check
    check (object_key ~ '^files/[a-z][a-z0-9_]{0,52}/[a-z2-7]{26}$'),
  constraint application_file_content_type_check check (content_type in ('image/jpeg', 'application/pdf')),
  constraint application_file_size_bytes_check check (size_bytes between 1 and 2097152),
  constraint application_file_sha256_check check (sha256 ~ '^[A-Za-z0-9+/]{43}=$'),
  constraint application_file_config_version_check check (config_version >= 1),
  constraint application_file_state_check check (state in ('pending', 'checked', 'refused', 'replaced')),
  constraint application_file_refusal_check
    check ((state = 'refused') = (refusal_code is not null)
      and (refusal_code is null or refusal_code ~ '^[a-z_]{1,32}$')),
  constraint application_file_checked_at_check
    check ((state in ('checked', 'replaced')) = (checked_at is not null)),
  constraint application_file_print_state_check check (print_state in ('none', 'made', 'skipped', 'failed')),
  constraint application_file_print_check
    check ((print_state = 'made') = (print_key is not null)
      and (print_key is null) = (print_size_bytes is null)
      and (print_key is null) = (print_sha256 is null)
      and (print_key is null or print_key ~ '^print/[a-z][a-z0-9_]{0,52}/[a-z2-7]{26}$'))
);
create unique index application_file_checked_slot_key
  on application_file (candidate_id, slot) where state = 'checked';
create index application_file_candidate_issued_idx on application_file (candidate_id, issued_at);
create index application_file_print_todo_idx
  on application_file (id) where state = 'checked' and print_state = 'none';
revoke all on application_file from public, prb_app;
grant select, insert, update on application_file to prb_app;
