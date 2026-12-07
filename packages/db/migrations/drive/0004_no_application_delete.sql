-- R1-04 Q6 answer (2026-12-07): the design has no delete feature for an application. prb_app
-- keeps SELECT, INSERT and UPDATE on application, and loses DELETE (least privilege, design §16).
-- The drive database refuses each delete by the application login (SQLSTATE 42501).
-- The delete path of the item plan R1-04 L6 (the trigger summary_outbox_delete, the outbox row
-- with deleted true, the mark of the summary row) stays for a delete by a privileged login.
-- The grant came from the default privileges of prb_owner (file 0001); prb_owner revokes it.
revoke delete on application from prb_app;
