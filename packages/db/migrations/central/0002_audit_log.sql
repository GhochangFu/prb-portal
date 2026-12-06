-- Audit log (design 14). Item R1-03.

-- audit:common:begin
-- A new table or sequence of schema public gives prb_app no right. Each later file grants
-- what prb_app needs.
alter default privileges for role prb_owner in schema public revoke all on tables from prb_app;
alter default privileges for role prb_owner in schema public revoke all on sequences from prb_app;
-- No function of this schema is for PUBLIC. This default is for the role, not for one schema.
alter default privileges for role prb_owner revoke execute on functions from public;
-- audit:common:end
