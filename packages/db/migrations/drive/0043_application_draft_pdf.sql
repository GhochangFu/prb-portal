-- R1-153 (Board points C, part 3): the draft PDF of an application before the final submit. 1 row
-- is 1 request of a candidate for 1 content. source_digest is the SHA-256 of that content; the
-- content itself is not in the table and not in the audit log. The submit needs the latest row of
-- the candidate with the digest of the present content and with confirmed_at. The 2 objects of a
-- row (the record and the PDF) are in the file store below draft-documents/; removed_at is the time
-- of their removal. No row is deleted. No foreign key: the draft is in application_draft, and the
-- truncate lists of the drive stay as they are. The runner adds the triggers audit_row,
-- audit_truncate and audit_delete_guard after this file.
create table application_draft_pdf (
  id             bigint      generated always as identity,
  public_id      text        not null,
  candidate_id   text        not null,
  source_digest  text        not null,
  config_version integer     not null,
  state          text        not null,
  error_code     text,
  requested_at   timestamptz not null,
  made_at        timestamptz,
  opened_at      timestamptz,
  confirmed_at   timestamptz,
  confirmed_kind text,
  removed_at     timestamptz,
  constraint application_draft_pdf_pkey primary key (id),
  constraint application_draft_pdf_public_id_key unique (public_id),
  constraint application_draft_pdf_public_id_check check (public_id ~ '^[a-z2-7]{26}$'),
  constraint application_draft_pdf_source_digest_check check (source_digest ~ '^[0-9a-f]{64}$'),
  constraint application_draft_pdf_config_version_check check (config_version >= 1),
  constraint application_draft_pdf_state_check check (state in ('requested', 'made', 'failed')),
  constraint application_draft_pdf_error_check check ((state = 'failed') = (error_code is not null)),
  constraint application_draft_pdf_error_code_check check (error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint application_draft_pdf_made_check check ((state = 'made') = (made_at is not null)),
  constraint application_draft_pdf_opened_check check (opened_at is null or state = 'made'),
  constraint application_draft_pdf_confirmed_check
    check ((confirmed_at is null) = (confirmed_kind is null)),
  constraint application_draft_pdf_confirmed_kind_check
    check (confirmed_kind in ('pdf', 'preview')),
  constraint application_draft_pdf_confirmed_open_check
    check (confirmed_kind is distinct from 'pdf' or opened_at is not null)
);
create index application_draft_pdf_candidate_idx on application_draft_pdf (candidate_id, id desc);
-- The clean-up and the retry read only the rows whose files are still there.
create index application_draft_pdf_kept_idx on application_draft_pdf (requested_at)
  where removed_at is null;
revoke all on application_draft_pdf from public, prb_app, prb_read;
grant select, insert,
  update (state, error_code, made_at, opened_at, confirmed_at, confirmed_kind, removed_at)
  on application_draft_pdf to prb_app;
