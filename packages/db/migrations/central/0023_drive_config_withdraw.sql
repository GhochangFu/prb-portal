-- R1-56 (lead decision D12; design §8.4, §14, §16): a super admin can withdraw a version in the
-- state approved, with a reason. Before this file only a publish moved a version out of approved,
-- so an approved version blocked the next version of the drive. The new state withdrawn is not in
-- progress: the unique index drive_config_publish_one_in_progress of 0012 does not change, so a
-- withdrawn row does not block a prepare. A withdrawn version can be prepared again (D13); the
-- prepare clears the 3 new columns. The 3 columns are all set in the state withdrawn and all null in
-- each other state. A withdrawn row keeps decided_by and decided_at, so the checks
-- drive_config_publish_two_persons and drive_config_publish_decided do not change. prb_app gets the
-- UPDATE right only on the 3 new columns; prb_read gets no right. No column holds a secret: the
-- redaction list does not change. The audit triggers of 0012 stay on the table.
alter table drive_config_publish
  add column withdrawn_by      uuid,
  add column withdrawn_at      timestamptz,
  add column withdrawal_reason text,
  add constraint drive_config_publish_withdrawn_by_fkey foreign key (withdrawn_by)
    references staff_account (id),
  drop constraint drive_config_publish_state_check,
  add constraint drive_config_publish_state_check check (state in ('prepared', 'approved',
    'refused', 'awaiting_recheck', 'recheck_refused', 'published', 'superseded', 'withdrawn')),
  add constraint drive_config_publish_withdrawal_reason_check
    check (withdrawal_reason is null or char_length(withdrawal_reason) between 1 and 1000),
  add constraint drive_config_publish_withdrawn check (
    (state = 'withdrawn' and withdrawn_by is not null and withdrawn_at is not null
       and withdrawal_reason is not null)
    or (state <> 'withdrawn' and withdrawn_by is null and withdrawn_at is null
       and withdrawal_reason is null));
grant update (withdrawn_by, withdrawn_at, withdrawal_reason) on drive_config_publish to prb_app;
