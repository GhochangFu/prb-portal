-- R1-61: the legacy profile fields (revamp §5 D5, §9.2, §9.4.1). 5 columns of candidate_profile:
-- the marital status, the husband's name, the religion, the text of the religion "other" and the
-- community. Each column accepts null: a row that was written before this file keeps null in all 5
-- (planner decision P8), and the rule D5 asks for the values only at the final submit. The checks
-- are the database side of the rules of packages/profile (rules/personal.ts, rules/codes.ts): the
-- husband's name needs the marital status married, the text of the religion is set only with
-- religion other, and the community rajbansi needs the category SC. The other rules of the values
-- (names, characters, lengths of the text after trimming) are in packages/profile. The data table
-- trigger audit_row of 0008 covers the new columns with no change: no value of the 5 columns is
-- redacted (the religion and the community are plain in audit_change). The rights of 0008 are
-- column rights for the update (prb_app) and the select (prb_read): the 5 columns get the same
-- rights. prb_app already has the table right to select and insert.
alter table candidate_profile
  add column marital_status text,
  add column husband_name text,
  add column religion text,
  add column religion_other text,
  add column community text,
  add constraint candidate_profile_marital_status_check
    check (marital_status is null or marital_status in ('unmarried', 'married')),
  add constraint candidate_profile_husband_name_check
    check (husband_name is null
           or (marital_status = 'married' and char_length(husband_name) between 1 and 45)),
  add constraint candidate_profile_religion_check
    check (religion is null or religion in
           ('hinduism','islam','christianity','sikhism','jainism','buddhism','jewish','other')),
  add constraint candidate_profile_religion_other_check
    check ((religion_other is null and religion is distinct from 'other')
           or (religion = 'other' and religion_other is not null
               and char_length(religion_other) between 1 and 30)),
  add constraint candidate_profile_community_check
    check (community is null
           or (community in ('garwali', 'gorkha'))
           or (community = 'rajbansi' and category = 'SC'));

grant update (marital_status, husband_name, religion, religion_other, community)
  on candidate_profile to prb_app;
grant select (marital_status, husband_name, religion, religion_other, community)
  on candidate_profile to prb_read;
