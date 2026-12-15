-- R1-69 (lead decision L2): a submitted application has the fee 0 exactly when its payment state
-- is 'not_required' (design §6.2, change of 2026-12-15). The check reads submitted_at, not the
-- state (as application_submitted_check of 0011). It is null-safe (planner decision P2): no fee
-- (null) is never 'not_required'. The block stops the migration when a submitted row does not
-- agree; it changes no row. The message has the constraint name and the count only.
do $$
declare
  bad bigint;
begin
  select count(*) into bad from application
    where submitted_at is not null
      and (fee is not distinct from 0) <> (payment_state is not distinct from 'not_required');
  if bad > 0 then
    raise exception 'application_fee_payment_check: % submitted row(s) do not agree', bad
      using errcode = '23514', constraint = 'application_fee_payment_check';
  end if;
end $$;

alter table application
  add constraint application_fee_payment_check check (
    submitted_at is null
    or (fee is not distinct from 0) = (payment_state is not distinct from 'not_required'));
