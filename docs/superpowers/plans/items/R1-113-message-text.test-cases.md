# R1-113 Save the text of each SMS and e-mail: test cases

Roadmap item: R1-113. Design: §14 (audit log), §16 (security), §17.1 (migrations, logs) and §18
(notifications). No line of the Review Focus of the build plan names R1-113. R1-114 (the message page
and its API) is not in scope. This file is written in ASD-STE100 Simplified Technical English.

## Sources

- **Brief 1 to 5:** `R1-113-message-text.brief.md`, the points of "R1-113: save the text". The brief
  wins over the present text of the design §16 and §18, which this item updates.
- **D1, D2, L1 to L7:** the owner decisions and the lead decisions in the same brief.
- **O5:** the owner decision of R1-05: a message writes only its `notification_log` row.
- **Legacy 5.5, Legacy 5.6:** `docs/discovery/00-summary.md` §5 points 5 (the OTP goes back to the
  caller) and 6 (passwords in plain text).

## Values for all cases

- **T0:** `2026-12-07T10:00:00.000Z`. The end time of an OTP is `2026-12-07T10:10:00.000Z`.
- **New columns:** `subject`, `message_text`, `recipient`, `expires_at`.
- **SMS_JOB:** `otp_registration_sms`, channel `sms`, recipient `9876500001`, `code` `482913`, purpose
  `registration`, `queuedAt` T0, `expiresAt` T0 + 600 s.
- **SMS_TEXT** (the approved text of R1-110, with the end time in Indian time):
  `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is 482913 valid upto 07/12/2026 15:40:00. Please do not share it with anyone. WBPRBR`
- **EMAIL_JOB:** as SMS_JOB, with `otp_registration_email`, channel `email`, recipient
  `known@example.test`.
- **EMAIL_SUBJECT:** `WBPRB: your OTP for registration`
- **EMAIL_TEXT:** `482913 is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone.`
- **STAFF_JOB:** as EMAIL_JOB, with `otp_staff_password_reset_email`, recipient
  `pa1@prb.example.test`, purpose `staff_password_reset`.
- **PROCESSOR:** `createNotificationProcessor` with a store that records each row, the fake SMS adapter
  and the memory e-mail adapter. The clock is T0 and the job has 4 attempts, if the case gives no
  other value.
- **WORKER:** the worker world of `packages/notify/test/support/worker-world.ts`. Its tests share 1
  table, so a case counts only the rows of its own job IDs.
- **DB:** the world of `packages/db/test/notification-log.test.ts`.
- **No audit row:** the counts of `audit_event` and `audit_change` do not change (O5).
- **No leak:** the text does not have the code, the recipient in full (thus also not the `91` and `+91`
  forms) or `is your OTP for`. A test compares a code as a separate value, as the present tests do.

## Test cases: the migration

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-01 | Brief 1; L1 "4 new columns", "index", "No change of a trigger or an audit function" | integration | DB with all central migrations | Read the catalog for `notification_log`. | After the 14 present columns: `subject` text, `message_text` text, `recipient` text, `expires_at` timestamp with time zone. Each one permits null and has no default. Exactly 1 new check, and no new unique rule. Exactly 1 new index: `notification_log_recipient_idx` on `(recipient, queued_at)`, not unique. `audit_trigger_problems()` gives no row, and the table has no trigger `audit_row`. |
| TC-R1-113-02 | Brief 1 "Old rows keep null"; design §17.1 "A database migration must work with the old and the new version of the code" | integration | DB with the central files before `0033_notification_text`, and 1 SMS row and 1 e-mail row | Run `migrateCentral`, then insert 1 row as `prb_app` with only the 13 columns of the old code. Run `migrateCentral` again. | The first run applies `0033_notification_text`. The 2 old rows keep each old value, and the 4 new columns are null. The insert of the old code succeeds, with null in the 4 columns. The second run gives `{ applied: [] }`. |
| TC-R1-113-03 | L1 "only an e-mail row has a subject", "No other check on the new columns" | integration | DB, and a valid row with: (a) `sms` and a subject; (b) `sms` and the subject `''`; (c) `sms`, subject null; (d) `email` and a subject; (e) `email`, subject null; (f) `email` with subject `''`, text `''` and recipient `''`; (g) a text of 100,000 characters; (h) an `sms` row `sent` with the 4 new columns null | Insert the row. | (a), (b) SQLSTATE `23514`. (c) to (h) the insert succeeds. |
| TC-R1-113-04 | Brief 3; L6; design §16 "only the permissions it needs" | integration | DB with 1 row that has the 4 new values | As `prb_app`: insert; select `job_id`; select `subject`, `message_text`, `recipient`, `expires_at`, `id` and `*`; select `job_id` with a condition on `message_text`; update; delete; truncate. As `sql_user_1` (member of `prb_read`): select the 4 new columns and `job_id`. | The insert and the select of `job_id` succeed. Each other statement gives `42501`. The row does not change. `job_id` is the only column that `prb_app` can select, and `prb_read` can select none. |
| TC-R1-113-33 | L6; R1-117; R1-114 | integration | DB with 1 row that `prb_app` inserted | As `prb_admin`: select the row; update; delete; truncate. | The select gives the 4 new values. Each other statement gives `42501`. The grant of `SELECT` is on `prb_admin` itself; `prb_app` has only `INSERT` on the table. |

## Test cases: the text in the row

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-05 | D1; Brief 2 "exactly the text that it gave to the adapter"; L2 | unit | PROCESSOR with (a) SMS_JOB; (b) EMAIL_JOB | Run the job. | `sent`. (a) The row has subject null, text SMS_TEXT, recipient `9876500001` (no `+91`). (b) The row has EMAIL_SUBJECT, EMAIL_TEXT and `known@example.test`. The end time of each row is T0 + 600 s. The text (and the subject) of the row is equal to the value that the adapter got. `recipientMasked` stays `98******01` and `kn***@example.test`. |
| TC-R1-113-06 | D1; Brief 1, 2; design §14 with O5 | integration | WORKER with SMS_JOB and EMAIL_JOB in the queue | Start the worker and wait for the end of the jobs. | 2 rows `sent`. `message_text`, `subject`, `recipient` and `expires_at` have the values of TC-R1-113-05. No audit row. |
| TC-R1-113-07 | Brief 2 "for `sent` and `failed`" | unit | PROCESSOR with SMS_JOB. The adapter gives (a) `PermanentSendError` at attempt 1; (b) `TransientSendError` at attempt 4; (c) `TransientSendError` at attempt 1 | Run the job 1 time. | (a) 1 row `failed`, `attempts` 1, `permanent_send_error`. (b) 1 row `failed`, `attempts` 4, `transient_send_error`. The 2 rows have SMS_TEXT, `9876500001` and the end time. (c) No row. |
| TC-R1-113-08 | L2 "An `expired` row has it too"; Brief 2 | unit | PROCESSOR with SMS_JOB and the clock at (a) T0 + 599.999 s; (b) T0 + 600 s; (c) T0 + 600 s, `attemptsMade` 1 (attempt 1 timed out) | Run the job. | (a) 1 send and a row `sent`. (b), (c) No send, the result `expired`, and a row `expired` with `otp_expired` and `attempts` 0 and 1. Each row has SMS_TEXT, `9876500001` and the end time. |
| TC-R1-113-09 | Brief 1 "null for the others" | unit | PROCESSOR with a job with `expiresAt` null: (a) `account_registered_sms` with `registrationNumber` `WBPRB26R0000001`; (b) `account_security_notice_email` with no variable | Run the job. | `sent`. The end time of the row is null. (a) Text `Your account creation is successful. UID: WBPRB26R0000001, PWD: as chosen by you for West Bengal Police Recruitment Board. Thank you.`, subject null. (b) The subject and the text of the template, with no change. |
| TC-R1-113-10 | L2; repeated request (retry) | integration | WORKER, `NOTIFY_BACKOFF_MS=100`. The adapter records each message. It gives `TransientSendError` 1 time, then it accepts | Add SMS_JOB. | The adapter got 2 messages with the same text. Exactly 1 row: `sent`, `attempts` 2, `message_text` SMS_TEXT. |
| TC-R1-113-11 | Test rule for Bengali text; Brief 2 "exactly" | integration | WORKER with a job `application_complete_email_bn`, `applicationNo` `2600000001`, and `driveName` of 200 characters that has `ড়` as 2 code points (U+09A1 U+09BC), `ড়` as 1 code point (U+09DC), a zero-width joiner, `'`, `"`, `\`, `$1`, `{{applicationNo}}` and a character above U+FFFF | Run the job. | `sent`. `subject` and `message_text` are equal to the values that the adapter got, code point for code point. There is no normalization, and the value `{{applicationNo}}` in `driveName` stays as it is. |
| TC-R1-113-12 | Brief 1 "the full recipient in normal form"; spelling variants | integration | WORKER. Through `requestOtp`: at T0 the mobile `+91 98765 00012` and the e-mail `Known.Row12@Example.TEST`; at T0 + 61 s (after the cooldown) the mobile `09876500012` | Run the 3 jobs, then select the rows by `recipient`. | `recipient` = `9876500012` gives 2 rows. `recipient` = `known.row12@example.test` gives 1 row. |

## Test cases: no text, NUL and the staff password reset

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-13 | L3; Brief 2 "a row with a null text, not a lost row" | unit | PROCESSOR with EMAIL_JOB and (a) the template `otp_gone_email`; (b) the template `otp_registration_sms`; (c) no variable; (d) `code` `''`; (e) `code` of 201 characters; (f) 1 more variable `other`. With SMS_JOB and (g) `code` of 31 characters. (h) As (d), clock at T0 + 600 s | Run the job. | No send. (a) to (g) `UnrecoverableError` and 1 row `failed`, `attempts` 1, with the code of the template error: (a) `unknown_template`; (b) `template_channel_mismatch`; (c) `missing_template_variable`; (d), (e), (g) `invalid_template_variable`; (f) `unknown_template_variable`. (h) The result `expired`, 1 row `expired`, `otp_expired`. Each row has a null subject, a null text, the recipient and the end time. |
| TC-R1-113-14 | L3; Brief 2 "not a lost row" | integration | WORKER with (a) the job (d) and (b) the job (g) of TC-R1-113-13 in the queue | Run the jobs. | 1 row for each job in the table: `failed`, `invalid_template_variable`, `message_text` null, `subject` null, `recipient` and `expires_at` set. There is no retry and no log line with `log_store_error`. No audit row. |
| TC-R1-113-15 | L4 | integration | WORKER with SMS_JOB and the `code` `48` + U+0000 + `2913` (the SMS rule permits it). The adapter (a) accepts; (b) gives `PermanentSendError`. (c) The clock is T0 + 600 s | Run the job. | (a) Exactly 1 send, with U+0000 in its text, and the row is `sent`, `attempts` 1. (b) 1 send, row `failed`. (c) No send, row `expired`. Each row has `message_text` null, `recipient` `9876500001` and the end time. No retry and no `log_store_error`. |
| TC-R1-113-16 | L5; Legacy 5.6 | unit | PROCESSOR with STAFF_JOB: (a) the adapter accepts; (b) it gives `PermanentSendError`; (c) the clock is T0 + 600 s; (d) `code` `''` | Run the job. | (a), (b) The adapter got `482913 is your OTP for your WBPRB Console password reset. It is valid for 10 minutes. Do not share it with anyone.` (a) to (c) The row (`sent`, `failed`, `expired`) has the same text with `******` in place of `482913`, the subject `WBPRB Console: your code for password reset`, the recipient `pa1@prb.example.test` and the end time. `482913` is not in a value of the row. (d) `failed`, `invalid_template_variable`, and the text is null, not a masked text. |
| TC-R1-113-17 | D1 "with its code in clear"; L5 (only 1 purpose) | unit | PROCESSOR with 1 OTP job for each other purpose and channel: `registration`, `password_reset`, `contact_change`, `application_edit`, `contact_request`, by `sms` and `email` | Run each job. | 10 rows `sent`. Each text starts with `482913 is your OTP for ` and is equal to the text that the adapter got. No row has `******` in the text. |
| TC-R1-113-28 | L8; Brief 2 "not a lost row" | integration | (1) DB, and an SMS row with `dlt_template_id`: (a) null, `sent`; (b) null, `failed`; (c) null, `expired`; (d) `12345`, `failed`. (2) WORKER with an SMS job with the template `otp_gone_sms`: (e) clock T0; (f) clock T0 + 600 s | (1) Insert the row. (2) Run the job. | (a), (d) SQLSTATE `23514`. (b), (c) the insert succeeds. (e) 1 row `failed`, `unknown_template`. (f) 1 row `expired`. (e), (f) No send, a null text, the recipient and the end time in the row, no `log_store_error`. |

## Test cases: repeated and parallel jobs

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-18 | L2; repeated request | integration | WORKER. SMS_JOB ran, and its row is `sent` | Run the same job again, at T0 + 1 s and at T0 + 600 s. | `duplicate` each time. The adapter got 1 message. Exactly 1 row, and each value of it is the same as before. |
| TC-R1-113-19 | 2 requests at the same time on 1 row | integration | WORKER. The adapter holds its answers until it has 2 messages | Run SMS_JOB 2 times at the same time with the function of the processor. | 1 result is `sent` and 1 is `duplicate`. Exactly 1 row, with SMS_TEXT. No job error. |
| TC-R1-113-20 | 2 requests at the same time; Legacy 5.5 | integration | WORKER, `NOTIFY_CONCURRENCY=2`. The adapter holds its answers until it has 2 messages. SMS_JOB, and a second job for `9876500002` with `code` `735164` | Run the 2 jobs at the same time. | The row with `9876500001` has the code `482913` and not `735164`. The row with `9876500002` has `735164` and not `482913`. |

## Test cases: no other place gets the text

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-21 | Brief 4 "no log line, job error" | unit | PROCESSOR with SMS_JOB. The insert rejects with an error of the form of `pg`: the message has the recipient, `detail` is `Failing row contains (..., SMS_TEXT, 9876500001, ...)`, `parameters` has SMS_TEXT, and `code` is `23514`. The adapter (a) accepts, attempt 1; (b) accepts, attempt 4; (c) gives `PermanentSendError` | Run the job. | (a), (b) An `Error` with the message `log_store_error`. (c) `UnrecoverableError` with `permanent_send_error`. Each error has no `cause`. The log line is (a) `notification_retry`; (b), (c) `notification_failed`, with `causeCode` `23514`. No leak in the log lines, and in the message, the JSON text and the stack of the error. |
| TC-R1-113-22 | Brief 4; "The job data in Redis stays encrypted" | integration | WORKER, `NOTIFY_ATTEMPTS=4`, `NOTIFY_BACKOFF_MS=100`. An OTP request for `9876500001` with the code 482913. The adapter always gives a `TransientSendError` whose message has the full text and the number | Run the job until it fails. | The row is `failed`, `attempts` 4, and has SMS_TEXT and `9876500001`. No leak in the log lines, `failedReason`, the stack trace, the job data, and the Redis dumps before and after the run. No audit row. |
| TC-R1-113-23 | Brief 4 "API answer"; Legacy 5.5; design §16 "The server never sends an OTP back" | integration | The OTP service with its worker (`apps/otp/test/otp-delivery.test.ts`), log level `debug` | Request 1 registration OTP by SMS and 1 by e-mail. Then verify each one, first with a wrong code. | The 2 rows have the full recipient and the text with the code. The accepted answer has only `status`, `expiresInSeconds` and `resendAfterSeconds`. No leak in the bodies and the headers of the answers, the log lines of the service and of the worker, `audit_event` and `audit_change`. |
| TC-R1-113-24 | Brief 4 "Keep the present leak tests and extend them"; Legacy 5.5, 5.6 | integration | The account flows of `apps/api/test/account-secrets.test.ts` (TC-R1-06-87) | Run the registration, the password reset and the contact change, and 1 wrong step for each route. | Each sent code is in the `message_text` of a row. No code is in an answer, a log line, `audit_event`, `audit_change` or the Redis dump. No password, `$argon2id$`, verification token, session token or registration ID is in one of these places, and also not in `notification_log`. |
| TC-R1-113-25 | Brief 4 "metric"; design §17.1 | integration | The world of `apps/api/test/contact-request-logs.test.ts`, with the recorder for traces and metrics. The senders always fail, with the recipient and the text in the error | Make 1 contact change request and send its 2 codes. Wait for the end of the jobs. | Each failed job has 1 row `failed` with its full recipient and its text. The rows of the 2 codes have the codes. No leak in the spans, the metric labels, the job data, `failedReason`, the stack traces, the Redis dump and the worker log. No row has a date of birth or a proof reference. |
| TC-R1-113-26 | Brief 4; R1-110 "The provider answer is untrusted text" | integration | The worker of `apps/worker` with the relay stub. The stub gives 400, and its body has the number, the text and `relay-echo` | Request 1 registration OTP by SMS. | The row is `failed`, with the text of the message and `9876500001`. `relay-echo` and the host of the stub are not in the row. No leak in the log line, `failedReason`, the stack trace and the Redis dump. |

## Test case: the documents

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-27 | Brief 5; delivery §3 "Docs" | unit | `README.md` (section "The table `notification_log`"), `packages/notify/src/log-store.ts`, and the design §16 and §18 | Read them. | The README section names the 4 new columns, the code in clear, `staff_password_reset` with `******`, the null text, and that old rows have no text. It does not say that no column holds a text. The header of `log-store.ts` does not have `never a text`. The design §16 and §18 name the saved text (D1), and that a code shows in the console only after it ended (D2). |

## The approved SMS texts of R1-110 (added when main with #137 was taken in)

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-113-29 | D1; Brief 2; R1-110 | unit | PROCESSOR with 1 job for each SMS template of the registry, `account_password_changed_sms` too | Run each job with an adapter that (a) accepts; (b) gives `sms_template_not_registered`. | The text of the row is equal to the text that the adapter got, with no `{#var#}` and no `******`. (a) `sent`. (b) `failed`, `sms_template_not_registered`, with the same text. |
| TC-R1-113-30 | L3; R1-110 | unit | PROCESSOR with SMS_JOB and `expiresAt` null | Run the job. | No send. 1 row `failed`, `missing_expiry_time`, with a null text, the recipient and a null end time. |
| TC-R1-113-31 | Brief 2; R1-110 | integration | The worker with the relay adapter and a stub relay. A job `account_security_notice_sms`: its text waits for approval | Run the job. | The relay gets no request. 1 row `failed`, `sms_template_not_registered`, with the full text and the recipient. |
| TC-R1-113-32 | D1; Brief 2; R1-110 | integration | The worker with the relay adapter and a stub relay. A job `account_password_changed_sms` | Run the job. | 1 row `sent`. Its text is the exact text of the request to the relay. It has the words `now active` and no password. |

## Points for the planner

- **Decided by the lead:** an SMS with an unknown template keeps its row (L8, TC-R1-113-28), and L4 also
  applies to a subject.
- **PostgreSQL server log.** A refused insert can write `Failing row contains (...)` with the text and
  the code into the log of the database server. TC-R1-113-21 checks only our own log. Name it in the
  README for the operator.
- **Applied migration.** Do not change `0004_notification_log.sql`, also not its header, if the runner
  checks the content of an applied file. Put the new comment in `0033_notification_text.sql`.
- **Migration number.** If `0033` is taken at the merge, change the name in TC-R1-113-02 also.
- **Present tests that must change.** Change only the assertion that says the row has no text, and the
  lists of columns, constraints, indexes and migrations. Keep each other leak assertion.
  - `packages/db/test/notification-log.test.ts`: TC-R1-05-56 (columns, the forbidden name `recipient`,
    the check, the index) and TC-R1-05-68 (the applied list). Search for other tests that list the
    central migrations.
  - `packages/notify/test/worker.test.ts`: TC-R1-05-60 (strict row, and 2 leak lines) and TC-R1-05-51
    (the row type of the store).
  - `apps/otp/test/otp-delivery.test.ts`: TC-R1-05-60 (OTP service).
  - `apps/worker/test/notification-sms-relay.test.ts` and `notification-zeptomail.test.ts`: the leak
    helpers get the rows as text. Keep the check of the host and the provider answer on the rows.
  - `apps/api/test/account-secrets.test.ts` (TC-R1-06-87), `contact-request-logs.test.ts`
    (TC-R1-105-64) and `contact-request-create-notices.test.ts` (the last assertion on `log`).
- **Present tests of the rights (L6 of 2026-12-24):** TC-R1-05-58, TC-R1-05-68, TC-R1-117-03 and
  TC-R1-117-05 change. TC-R1-05-51 (worker) shows that the login `prb_app` sends, writes its row and
  finds a duplicate.
- **Present tests that should pass with no change:** TC-R1-05-57 (boundary: only `packages/notify/src`
  uses the table), TC-R1-05-61, TC-R1-05-62, TC-R1-05-65, TC-R1-05-10 and
  TC-R1-105-63.
