-- R1-50: the unlink of a wrong link (R1-08 owner answer Q7; design §7, §14, §16). A link row is
-- kept for the history. The 4 columns are null while the link is active. An unlink sets all 4
-- columns in 1 statement: the time, the staff member, the reason code and the reason text. After
-- its insert, a link row gets only these 4 columns. No column holds a secret: the redaction list
-- does not change. The audit triggers of 0010 stay on the table and also record an unlink.
alter table candidate_link
  add column unlinked_at        timestamptz,
  add column unlinked_by        uuid,
  add column unlink_reason_code text,
  add column unlink_reason      text,
  add constraint candidate_link_unlinked_by_fkey foreign key (unlinked_by)
    references staff_account (id),
  add constraint candidate_link_unlink_check check (
    num_nonnulls(unlinked_at, unlinked_by, unlink_reason_code, unlink_reason) in (0, 4)),
  add constraint candidate_link_unlink_code_check check (
    unlink_reason_code is null or unlink_reason_code in
      ('different_person', 'wrong_decision', 'data_entry_error', 'other')),
  add constraint candidate_link_unlink_reason_check check (
    unlink_reason is null or char_length(unlink_reason) between 1 and 1000);

-- prb_app can set only the 4 unlink columns. Still no DELETE, and no change of the pair, the
-- entry, linked_at or linked_by.
grant update (unlinked_at, unlinked_by, unlink_reason_code, unlink_reason)
  on candidate_link to prb_app;
