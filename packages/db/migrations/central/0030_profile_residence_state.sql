-- R1-93 (owner answer Q7 b, 2026-12-22): the state of permanent residence. The personal details ask
-- the state before the category, and after the first save the state is locked for ever: the API
-- refuses each change (state_locked), and the address form uses the state. The column is null for
-- each existing row (no data change): for a row with an address from before this file, the API
-- reads the state of that address as the locked state, and the next address save writes the
-- column. The check keeps the state of the permanent address equal to the state of residence when
-- the 2 are set. The data table trigger audit_row of 0008 covers the new column with no change (the
-- value is not redacted). The rights of 0008 are column rights for the update (prb_app) and the
-- select (prb_read): the new column gets the same rights.
alter table candidate_profile
  add column residence_state_code text,
  add constraint candidate_profile_residence_state_fkey
    foreign key (residence_state_code) references state (code),
  add constraint candidate_profile_residence_state_check
    check (residence_state_code is null or perm_state_code is null
           or perm_state_code = residence_state_code);

grant update (residence_state_code) on candidate_profile to prb_app;
grant select (residence_state_code) on candidate_profile to prb_read;
