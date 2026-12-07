-- Candidate summary and drive statistics (design 6.4). Item R1-04.
-- The tables have no default rights for prb_app: each right is explicit. The runner adds the
-- audit triggers after this file.

create table candidate_summary (
  drive_code        text        not null,
  application_id    bigint      not null,
  -- Null: the application no longer has a candidate. The unique key below allows many nulls.
  candidate_id      text,
  application_no    text        not null,
  application_state text,
  payment_state     text,
  current_stage     text,
  changed_at        timestamptz not null,
  version           bigint      not null,
  -- True: the application was deleted in the drive database (item plan L6). The row stays as a
  -- mark that keeps the version; candidate_id is null. A reader must not show a row with deleted
  -- true as an application of the candidate.
  deleted           boolean     not null default false,
  copied_at         timestamptz not null default now(),
  constraint candidate_summary_pkey primary key (drive_code, application_id),
  constraint candidate_summary_candidate_drive_key unique (candidate_id, drive_code)
    deferrable initially deferred,
  constraint candidate_summary_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint candidate_summary_version_check check (version >= 1),
  constraint candidate_summary_deleted_check check (not deleted or candidate_id is null)
);
create table drive_statistic (
  id                bigint  generated always as identity,
  drive_code        text    not null,
  stage             text,
  state             text,
  category          text,
  gender            text,
  district          text,
  post              text,
  application_count integer not null,
  constraint drive_statistic_pkey primary key (id),
  constraint drive_statistic_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint drive_statistic_application_count_check check (application_count > 0)
);
create unique index drive_statistic_group_key on drive_statistic
  (drive_code, stage, state, category, gender, district, post) nulls not distinct;
create table drive_statistic_run (
  drive_code        text        not null,
  calculated_at     timestamptz not null,
  application_count integer     not null,
  group_count       integer     not null,
  constraint drive_statistic_run_pkey primary key (drive_code),
  constraint drive_statistic_run_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint drive_statistic_run_application_count_check check (application_count >= 0),
  constraint drive_statistic_run_group_count_check check (group_count >= 0)
);
revoke all on candidate_summary, drive_statistic, drive_statistic_run
  from public, prb_app, prb_read;
grant select, insert, update on candidate_summary to prb_app;
grant select, insert, update, delete on drive_statistic to prb_app;
grant select, insert, update on drive_statistic_run to prb_app;
