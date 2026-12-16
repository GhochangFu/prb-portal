-- R1-23 (owner decision 2026-12-15, item plan L12): a draft has a summary row with the negative
-- draft id and no application number. Only such a row may have a null application_no. The audit
-- triggers of the table stay.
alter table candidate_summary
  alter column application_no drop not null,
  add constraint candidate_summary_application_no_check
    check (application_no is not null or application_id < 0);
