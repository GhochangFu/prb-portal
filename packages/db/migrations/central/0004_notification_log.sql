-- The log of the sent messages (design 18). Item R1-05.
-- No column holds a message text, a code or a full recipient. The table has no default rights for
-- prb_app: each right is explicit. The runner adds the audit triggers after this file.

create table notification_log (
  id                  bigint      generated always as identity,
  job_id              uuid        not null,
  purpose             text        not null,
  channel             text        not null,
  template_code       text        not null,
  dlt_template_id     text,
  recipient_masked    text        not null,
  status              text        not null,
  provider            text        not null,
  provider_message_id text,
  attempts            integer     not null,
  error_code          text,
  queued_at           timestamptz not null,
  finished_at         timestamptz not null,
  constraint notification_log_pkey primary key (id),
  constraint notification_log_job_id_key unique (job_id),
  constraint notification_log_channel_check check (channel in ('sms', 'email')),
  constraint notification_log_dlt_template_id_check check (
    channel <> 'sms' or (dlt_template_id is not null and dlt_template_id ~ '^[0-9]{19}$')),
  constraint notification_log_recipient_masked_check check (recipient_masked !~ '[0-9]{3}'),
  constraint notification_log_status_check check (status in ('sent', 'failed', 'expired')),
  constraint notification_log_attempts_check check (attempts >= 0)
);
revoke all on notification_log from public, prb_app, prb_read;
grant select, insert on notification_log to prb_app;
