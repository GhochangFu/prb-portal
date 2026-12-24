-- R1-107: a super admin adds and changes master data in the admin console (lead decisions L1 to L5
-- of the item). Until now only the loader (the migration login) wrote the 5 master tables of 0008.
-- This file gives prb_admin, the login of the admin group of the API (0032), the rights for these
-- writes, and no more. It changes no table, no constraint, no trigger and no index.
-- prb_app (the candidate group and the worker) gets no right here: it still only reads 4 of the
-- tables (owner answer Q9 of 2026-12-23, review of #133).
-- L1: the API lets only a super admin write, with a reason. The trigger audit_row of 0008 writes
-- each change to the audit log, and it refuses a write with no actor context.
-- L4 (no state of the tables that the loader refuses) is a rule of the code of packages/profile:
-- the rights below do not check it.
-- L5: the rights are column rights, not table rights.
-- select on commissionerate: the console shows the commissionerates and names the one of a police
-- station. 0008 gave prb_app no right on this table; its comments stay as they are.
-- insert: each column except created_at and updated_at, so the database sets the 2 times.
-- update: the 2 names, active and updated_at (the shared statement of packages/profile sets
-- updated_at = now()), and for a police station also its commissionerate (L4). There is no update
-- of code (L3: a code never changes), of district_code and subdivision_code (L2: a parent never
-- changes) or of created_at.
-- There is no delete and no truncate: a master row is made inactive. The rights of prb_read (only
-- select) and prb_otp_dir (none) do not change.
grant select on commissionerate to prb_admin;

grant insert (code, name_en, name_bn, active) on state, commissionerate, district to prb_admin;
grant insert (code, district_code, name_en, name_bn, active) on subdivision to prb_admin;
grant insert (code, subdivision_code, commissionerate_code, name_en, name_bn, active)
  on police_station to prb_admin;

grant update (name_en, name_bn, active, updated_at)
  on state, commissionerate, district, subdivision to prb_admin;
grant update (commissionerate_code, name_en, name_bn, active, updated_at)
  on police_station to prb_admin;
