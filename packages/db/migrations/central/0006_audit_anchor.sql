-- R1-41: the chain check compares each audit chain with its hourly anchors in the write-once
-- store (design 14.4). The result table gets the reasons anchor_mismatch, anchor_missing (no anchor
-- of the table for more than 2 hours) and anchor_orphan (anchors of a database that is not a ready
-- drive). The list has the 6 reasons of 0002 and the 3 new ones. The rows that exist stay as they
-- are. The rights of the table do not change: prb_app has SELECT and INSERT only. A drive database
-- has no such table, so the drive folder has no file with this number.
alter table audit_chain_check
  drop constraint audit_chain_check_reason_check,
  add constraint audit_chain_check_reason_check check (reason in ('hash_mismatch',
    'prev_hash_mismatch', 'missing_row', 'copy_mismatch', 'trigger_missing',
    'unlinked_row_too_old', 'anchor_mismatch', 'anchor_missing', 'anchor_orphan'));
