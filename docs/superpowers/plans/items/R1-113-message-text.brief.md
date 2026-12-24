# R1-113 and R1-114: save the text of each SMS and e-mail (lead brief)

Owner decisions of 2026-12-23. The legacy system keeps an SMS outbox and an e-mail outbox with the message texts. The new
portal keeps them too, for questions of candidates and for queries.

- **D1:** the text of each SMS and e-mail is saved in our database. An OTP message is saved with its code in clear, as in
  the legacy system. The lead recommended to hide the code; the owner decided this after the risk was given.
- **D2:** staff search the messages in the admin console. An OTP code shows there only after it ended. Each search goes
  into the audit log. The full text of a live OTP is readable only for the database operator.

These decisions change R1-05 (lead change L1, the header of `0004_notification_log.sql`, `packages/notify/src/log-store.ts`,
the README part "The table `notification_log`"): a row held no text, no code and no full recipient.

## R1-113: save the text (this branch, before the EFR go-live)

A message that was sent before this item has no text and cannot get one later, so this part comes first.

1. A new central migration adds to `notification_log`: the subject (e-mail only), the text, the full recipient in normal
   form, and the end time of an OTP (`expiresAt` of the job; null for the others). Old rows keep null. Add the index that
   a search by recipient and time needs. Take the next free number at the time of the merge: R1-105 and R1-107 also have a
   central migration.
2. The processor saves exactly the text that it gave to the adapter, for `sent` and `failed`. For `expired`, decide in the
   plan if a text is made. A text that cannot be rendered gives a row with a null text, not a lost row.
3. `prb_app` has INSERT, and SELECT of the column `job_id` only. `prb_admin` has SELECT. `prb_read` has no right. No login
   has UPDATE or DELETE. No audit row (owner decision O5). (Changed on 2026-12-24 after the lead review, see L6.)
4. Nothing else gets the text, the code or the full recipient: no log line, job error, audit event, metric or API answer.
   The job data in Redis stays encrypted. Keep the present leak tests and extend them.
5. Update the README, the comments and the design (§16, §18) with D1 and D2.

Tell the owner in the pull request, with a recommendation for each:

- The staff password reset sends its code by e-mail. Is that code saved in clear too? Recommended: no, hide it. A person
  who reads the database could use it against a super admin account.
- How long are the texts kept? The retention period is an open item of the Board (§19). Recommended: no delete job now.
- The backups of the database also have the codes. A code ends after 10 minutes, so an old backup has no live code.

The owner confirmed the 3 recommendations on 2026-12-24:

- **D3:** the code of a staff password reset is not saved. The row has `******` in its place.
- **D4:** no delete job for the texts now. The retention period stays an open item of the Board (§19).
- **D5:** the backups of the database can have the OTP codes.

Order: R1-110 changes the same files (`processor.ts`, the adapters, later `templates.ts`). Start after PR #129 and the SMS
relay pull request are merged, and cut or update this branch from main then.

## Lead decisions of R1-113 (2026-12-23, before the test cases)

- **L1 Migration.** `0033_notification_text.sql` (0032 is in pull request 135). 4 new columns, all null for old rows:
  `subject`, `message_text`, `recipient`, `expires_at`. 1 check: only an e-mail row has a subject. No other check on the
  new columns: an insert that the database refuses after a send gives a retry, thus a second message. Index
  `notification_log_recipient_idx` on `(recipient, queued_at)`. The rights change (L6). No change of a trigger or an audit
  function.
- **L2 One rule for the text.** The processor makes the text 1 time in each run, before the expiry check, and gives the same
  text to the adapter and to the row. Thus `sent`, `failed` and `expired` rows all have a text. An `expired` row has it too:
  an earlier attempt that timed out can have reached the candidate, and the code has ended.
- **L3 No text.** A text that cannot be rendered gives a row with a null subject and a null text. The result does not
  change: `failed` with the code of the template error, and `expired` stays `expired`. The recipient and the end time are
  in the row in each case.
- **L4 NUL.** PostgreSQL cannot store the character U+0000. A text with it is sent as today, and the row has a null text.
  Without this rule the insert fails after the send, and the retry sends the message again. The same rule applies to
  the subject.
- **L5 Staff password reset.** The row of the purpose `staff_password_reset` has `******` in place
  of the code (the safe side: a hidden code can be shown for later messages, a saved code cannot be taken back). The
  message itself does not change. The subject, the recipient and the end time are saved.
- **L6 Rights** (changed on 2026-12-24, lead review of the pull request). The first rule kept SELECT of the table for
  `prb_app`. That was before the separate admin login (R1-117), and the candidate login could then read live OTP codes.
  Now `prb_app` has INSERT, and SELECT of `job_id` only: the store reads no other column. `prb_admin` has its own grant of
  SELECT, for R1-114. `prb_read` has none. No audit row. `cli bootstrap` runs before 0033, because it makes `prb_admin`.
  R1-114 must still hide the code of a live OTP.
- **L7 `templates.ts`** does not change. The mask of L5 goes through the present renderer.

- **L8 An SMS with an unknown template keeps its row.** Its `dlt_template_id` is null, and the check of 0004 refuses the row
  (found by the test designer). 0033 changes `notification_log_dlt_template_id_check`: a `sent` SMS row needs the ID, a
  `failed` or `expired` SMS row can have null, and an ID that is given always has 19 digits.
- **L9 Server log of PostgreSQL.** The text goes to the database as a bound parameter. The README tells the operator to
  keep parameter values out of the server log.

## R1-114: the message page in the admin console (later item, not on this branch)

- Search by mobile number, e-mail address or application number. The page shows the time, the channel, the template, the
  text, the status, the provider ID and the error code.
- A new permission for it, given to helpdesk and PRB admin (who gets it by role is a question for the owner).
- The API hides the code of an OTP that has not ended. The page never gets it. The end time comes from the row, and a row
  without it counts as live.
- The search uses POST: no recipient goes into a URL or a log. 1 audit event for each search, without the text.

## For the 2 items

Follow `docs/process/delivery.md`: plan, test cases, test first, item gate, draft pull request, all CI checks green. Add
the 2 roadmap rows. Do not merge. Do not push to main. Do not force-push.
