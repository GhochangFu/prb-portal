-- R1-142 (owner decision of 2026-12-28): the OBC community of the candidate profile. A candidate of
-- the category OBC selects 1 of the 66 OBC communities. The column is null for each existing row
-- (no data change): an OBC profile from before this file is pending for the final submit until the
-- candidate selects the community. The check permits a value only with the category OBC. The list
-- of the codes is in packages/profile (rules/obc-communities.ts), so a correction of the list by
-- the Board needs no migration. The data table trigger audit_row of 0008 covers the new column with
-- no change (the value is not redacted). The rights of 0008 are column rights for the update
-- (prb_app) and the select (prb_read): the new column gets the same rights.
alter table candidate_profile
  add column obc_community text,
  add constraint candidate_profile_obc_community_check
    check (obc_community is null
           or (category is not distinct from 'OBC' and obc_community ~ '^[a-z_]{2,40}$'));

grant update (obc_community) on candidate_profile to prb_app;
grant select (obc_community) on candidate_profile to prb_read;
