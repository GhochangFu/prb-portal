-- R1-84 and R1-86 (owner answers Q10 (b) and Q16 of R1-22, 2026-12-18): the candidate summary holds
-- the count of the saved edits of an application and the config version of the application. "My
-- applications" shows the edit link only while an edit is left in the window of that version.
-- Null: a draft, or a row that the copy job has not written since this migration. The drive
-- migration 0039 gives the values of the old applications to the copy job. The rights of the table
-- do not change. Central 0038 is a file of R1-108 (part 2): apply it before this file.
alter table candidate_summary
  add column edit_count     integer,
  add column config_version integer,
  add constraint candidate_summary_edit_count_check check (edit_count between 0 and 10),
  add constraint candidate_summary_config_version_check check (config_version >= 1);
