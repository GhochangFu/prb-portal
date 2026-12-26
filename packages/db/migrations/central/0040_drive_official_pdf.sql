-- R1-131: the official PDF ("Information to applicants") of the advertisement of a drive. Only the
-- code of packages/drive-config/src reads and changes this table.
-- 1 row for each upload. The file is in the store of the files (design §12.1); the row has its key,
-- size and checksum. The states:
--   pending   a super admin got an upload link
--   refused   the stored file is not correct (refusal_code)
--   waiting   the file is correct, and another super admin must approve it (design §8.4)
--   public    the public advertisement page has a link to it
--   replaced  a newer PDF became public
--   removed   a super admin took it away, with a reason (from waiting or public)
-- The table refuses an approval by the uploader, and permits 1 waiting and 1 public PDF for a drive.
-- Rights: prb_admin (the admin group of the API) reads, inserts, and updates the columns of the
-- state. It cannot change the file, the checksum or the uploader of a row. prb_app reads only the 5
-- columns that the public route needs. There is no delete: a row and its file stay for the audit.
-- No column holds a secret: the redaction list does not change. The runner adds the audit triggers
-- after this file.

create table drive_official_pdf (
  id uuid not null default gen_random_uuid(),
  drive_code text not null,
  upload_id text not null,
  object_key text not null,
  size_bytes integer not null,
  sha256 text not null,
  state text not null default 'pending',
  refusal_code text,
  uploaded_by uuid not null,
  issued_at timestamptz not null,
  checked_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  ended_by uuid,
  ended_at timestamptz,
  end_reason text,
  constraint drive_official_pdf_pkey primary key (id),
  constraint drive_official_pdf_object_key_key unique (object_key),
  constraint drive_official_pdf_drive_code_fkey
    foreign key (drive_code) references drive_database (drive_code) on delete restrict,
  constraint drive_official_pdf_uploaded_by_fkey foreign key (uploaded_by) references staff_account (id),
  constraint drive_official_pdf_approved_by_fkey foreign key (approved_by) references staff_account (id),
  constraint drive_official_pdf_ended_by_fkey foreign key (ended_by) references staff_account (id),
  constraint drive_official_pdf_upload_id_check check (upload_id ~ '^[a-z2-7]{26}$'),
  constraint drive_official_pdf_size_bytes_check check (size_bytes >= 1),
  constraint drive_official_pdf_sha256_check check (sha256 ~ '^[A-Za-z0-9+/]{43}=$'),
  constraint drive_official_pdf_state_check
    check (state in ('pending', 'refused', 'waiting', 'public', 'replaced', 'removed')),
  constraint drive_official_pdf_refusal_code_check check (refusal_code ~ '^[a-z][a-z_]{0,62}$'),
  constraint drive_official_pdf_end_reason_check check (char_length(end_reason) between 1 and 1000),
  constraint drive_official_pdf_approver_check check (approved_by <> uploaded_by),
  -- The values of each state: no part is missing and none is too much.
  constraint drive_official_pdf_values_check check (
    (checked_at is null) = (state = 'pending')
    and (refusal_code is not null) = (state = 'refused')
    and (approved_by is null) = (approved_at is null)
    and case
      when state in ('public', 'replaced') then approved_at is not null
      when state = 'removed' then true
      else approved_at is null
    end
    and (ended_by is null) = (ended_at is null)
    and (ended_at is not null) = (state in ('replaced', 'removed'))
    and (end_reason is not null) = (state = 'removed'))
);
create unique index drive_official_pdf_one_waiting_key on drive_official_pdf (drive_code)
  where state = 'waiting';
create unique index drive_official_pdf_one_public_key on drive_official_pdf (drive_code)
  where state = 'public';
-- The read of 1 upload, and the uploads of a drive.
create unique index drive_official_pdf_upload_key on drive_official_pdf (drive_code, upload_id);
-- The count of the links of a person in the last hour.
create index drive_official_pdf_uploader_idx on drive_official_pdf (uploaded_by, issued_at);

revoke all on drive_official_pdf from public, prb_app, prb_read, prb_otp_dir;

grant select (drive_code, state, object_key, size_bytes, approved_at) on drive_official_pdf to prb_app;
grant select on drive_official_pdf to prb_admin;
grant insert (drive_code, upload_id, object_key, size_bytes, sha256, uploaded_by, issued_at)
  on drive_official_pdf to prb_admin;
grant update (state, refusal_code, checked_at, approved_by, approved_at, ended_by, ended_at, end_reason)
  on drive_official_pdf to prb_admin;
