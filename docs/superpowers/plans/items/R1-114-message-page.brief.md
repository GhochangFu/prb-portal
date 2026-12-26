# R1-114: message page in the admin console (lead brief)

Owner decision D2 of 2026-12-23 and the part "R1-114" of the
[R1-113 brief](R1-113-message-text.brief.md). Staff search the saved messages by mobile number,
e-mail address or application number. An OTP code shows only after it ended. Each search writes 1
audit event. There is a new permission.

## Lead decisions (2026-12-25, before the test cases)

- **L1 No migration.** `0033_notification_text.sql` already gives `prb_admin` SELECT of
  `notification_log` and the index `(recipient, queued_at)`. No right changes.
- **L2 Permission.** `message.search`, scope `all` (a message has no drive). Built-in for `super_admin`
  and `prb_admin`. A `prb_user` (helpdesk) gets it with a grant with no drive. Not for
  `vle_operator`. The grant `helpdesk.search` does not give it. The owner confirmed the roles on 2026-12-26 (Q1).
- **L3 Route.** `POST /admin/v1/messages/search` with the JSON body `{ kind, value }`. `kind` is `mobile`,
  `email` or `application_no`. No other key, no query parameter. A bad body gives 400. No search text
  goes into a URL, a log line, an error or the audit log.
- **L4 Normal form.** The mobile number and the e-mail address use `normalizeRecipient` of
  `@prb/notify`, the rule of the saved column. The application number uses the rule of the helpdesk.
- **L5 Application number.** `notification_log` has no application number. The search finds the
  candidate of the number and reads the messages to the mobile number and the e-mail address that the
  account has now. The same number can be in more than 1 drive: then the messages of each candidate
  show. An unknown number gives 200 with no item and `applicationFound: false`. (Q2)
- **L6 Answer.** `{ kind, applicationFound, more, items }`. `applicationFound` is null for the 2 other
  kinds. At most 100 items, newest first (`queued_at`, then `id`); `more` is true when there are more
  (Q3). An item has `id`, `queuedAt`, `finishedAt`, `channel`, `templateCode`, `recipient` (masked), `status`,
  `provider`, `providerMessageId`, `errorCode`, `subject`, `text`, `textState` and `codeEndsAt`.
- **L7 Live code.** The database query hides it, so the API process never has it. A row is shown only
  when it is sure that it has no live code:
  - A row with an end time: shown when the end time plus 60 s is not after the clock of the API. The
    60 s cover a difference between the clocks of 2 servers.
  - A row with no end time: shown only when its template is in the registry and has no variable
    `code`. An OTP template or an unknown template with no end time counts as live.
  - A hidden row has `subject` null, `text` null and `textState` `code_live`. The whole text is hidden, not
    only the digits: no rule must find the code in a text. `codeEndsAt` is the time from which the text
    shows, or null when that time is not known.
  - The other values of `textState` are `shown` and `not_saved` (the row has no text).
- **L8 Audit.** 1 event `message.search`, object type `notification_log`, for each search with an answer,
  also for 0 results. The new value has `kind`, `resultCount`, `more`, `messageIds`, and `candidateIds` only
  for an application number. No search text, recipient, subject or text. A refused search (400, 401, 403)
  writes no event, as in the helpdesk.
- **L9 Console.** The function "Messages", path `/messages`, after "Contact change requests". The page has the
  form; the form sends JSON to `POST /messages/search` of the console with a form token, as the contact
  finder. The results are only in the state of the page. A value shows as text, never as HTML.
- **L10 Shared files.** R1-131 and R1-36 are built at the same time. New code goes into new files. The
  shared files get only the lines that are necessary.
- **L11 Boundary.** Only `packages/notify` reads `notification_log`. The read is a new file there.

## Lead decisions after the test cases (2026-12-25)

- **L12** `codeEndsAt` is null when `textState` is not `code_live`.
- **L13** A row with no text is always `not_saved`: it has no code to hide. Its `subject` is null when the row
  counts as live.
- **L14** The audit object type is a constant of `@prb/notify` (`MESSAGE_OBJECT_TYPE`), because no other
  package names the table (TC-R1-05-58).
- **L15** `more` is also true when the read of the application number was cut at 50 applications.
- **L16** A row from before R1-113 has no recipient, so no search finds it. The page and the README say so.
- **L17** A search by the e-mail address of a staff member shows the messages to that person. The code of a
  password reset is not saved, so it never shows. The owner confirmed this on 2026-12-26 (Q4).
