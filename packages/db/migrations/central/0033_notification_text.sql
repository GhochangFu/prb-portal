-- R1-113: the text of each SMS and e-mail in notification_log (owner decision D1 of 2026-12-23).
-- This file changes the rule in the header of 0004_notification_log ("No column holds a message
-- text, a code or a full recipient"):
--   subject       the subject of an e-mail
--   message_text  the text of the message. An OTP is in clear, but the code of a staff password
--                 reset is ******
--   recipient     the full recipient in normal form (10 digits, or the address in small letters)
--   expires_at    the end time of an OTP
-- A row from before this file keeps null in the 4 columns: its text is not known. The new columns
-- have no other check: an insert that the database refuses after a send gives a second message.
-- Owner decision O5 (no audit row) stays. The rights change at the end of this file. Run cli bootstrap
-- before this file: it makes the login prb_admin (R1-117).
alter table notification_log
  add column subject      text,
  add column message_text text,
  add column recipient    text,
  add column expires_at   timestamptz,
  add constraint notification_log_subject_check check (channel = 'email' or subject is null);

-- An SMS whose template is not known has no DLT template ID. It is not sent, and it keeps its row.
alter table notification_log
  drop constraint notification_log_dlt_template_id_check,
  add constraint notification_log_dlt_template_id_check check (
    channel <> 'sms'
    or (dlt_template_id is null and status <> 'sent')
    or (dlt_template_id is not null and dlt_template_id ~ '^[0-9]{19}$'));

-- The search of the messages of 1 recipient by time (R1-114).
create index notification_log_recipient_idx on notification_log (recipient, queued_at);

-- The rights: the text of a live OTP is in clear, so the candidate login does not read the messages.
--   prb_app    INSERT, and SELECT of job_id only (the worker looks for the row of a job)
--   prb_admin  SELECT of the table (R1-114). It is a member of prb_app, so this grant is its own
--   prb_read   no right
-- No login has UPDATE or DELETE. A revoke of a column does not reduce a right on the table: the
-- right on the table goes first, then the column gets its grant.
revoke select on notification_log from prb_app;
grant select (job_id) on notification_log to prb_app;
grant select on notification_log to prb_admin;
