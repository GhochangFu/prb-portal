-- Index for the helpdesk search by application number (design 11.2 item 4). Item R1-25.
-- The search by an exact application number would read each row of candidate_summary (about 2
-- million rows in the 2024 season). The index is partial: it has only the rows the search can
-- find. No table change and no new right.
create index candidate_summary_application_no_idx
  on candidate_summary (application_no)
  where application_no is not null and not deleted;
