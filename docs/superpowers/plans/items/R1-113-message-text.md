# R1-113 Save the text of each SMS and e-mail: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` to do
> this plan task by task. Each step has a checkbox (`- [ ]`). This plan is written in ASD-STE100
> Simplified Technical English.

**Goal:** Each row of `notification_log` keeps the subject, the text, the full recipient and the end
time of its message (owner decision D1), and no other place gets them.

**Architecture:** 1 new central migration adds 4 columns that permit null, 1 check and 1 index. The
processor of `@prb/notify` makes the text 1 time in each run and gives the same value to the adapter
and to the row. The triggers and `templates.ts` do not change. The rights change (L6).

**Tech Stack:** TypeScript, PostgreSQL 16, Kysely, BullMQ, Vitest, Testcontainers.

**Spec:** design §14, §16, §17.1, §18. The brief `R1-113-message-text.brief.md` (D1, points 1 to 5, L1
to L9) wins over the present text of §16 and §18; Task 4 updates that text. Test cases:
`R1-113-message-text.test-cases.md` (33 cases, referred to by ID; do not copy their text here).
R1-114 is not in scope.

## Global Constraints

- All queries use parameters (§16). The text goes to the database as a bound parameter (L9).
- `prb_app` has INSERT, and SELECT of `job_id` only, on `notification_log`. `prb_admin` has SELECT.
  `prb_read` has no right (L6).
- Owner decision O5 stays: a message writes only its `notification_log` row. There is no
  `audit_event` row and no `audit_change` row. The audit test of this item shows that the counts do
  not change (TC-R1-113-06, -14, -22, -23).
- This item adds no endpoint. Thus there is no test for a caller without a permission. The database
  right tests are TC-R1-113-04 and TC-R1-113-33.
- No log line, job error, audit event, metric or API answer gets the text, the code or the full
  recipient (brief 4). A job error stays a clean error whose message is a code.
- Do not change `0004_notification_log.sql` (the runner compares the checksum of an applied file).
  Do not change `packages/notify/src/templates.ts` (L7; R1-110 changes it at the same time).
- A database migration works with the old and the new code (§17.1): the 4 columns have no default
  and permit null.
- Test data is synthetic. No secret in a test file.

## Review Focus

No line of the Review Focus of the build plan names R1-113. Focus of this item:

1. The row has exactly the value that the adapter got (TC-R1-113-05, -10, -11).
2. An insert that fails after a send gives a retry, thus a second message. Thus no new value can make
   the insert fail: null text for U+0000 (L4), no check on the text (L1), relaxed DLT check (L8).
3. The code of `staff_password_reset` is never in a row (L5, TC-R1-113-16).
4. No leak outside the row (TC-R1-113-21 to -26).

## Order of work and merge note

- **Order:** Task 1 fully. Then the red steps of Task 2 (1 to 5) and Task 3 (1 to 3). Then the
  code step of Task 2. Then the last steps of Task 3. Then Task 4. Thus each `test(red)` commit comes
  before the code commit that makes it pass, and no app test is red after the code commit.
- **Merge order:** the runner refuses a file that is older than the newest applied file
  (`migration_order`). Pull request 135 has `0032`. It must merge before this pull request. Pull
  request 133 has `0031_master_manage`; it needs a number higher than `0033` if it merges after this
  one. Put these 2 sentences in the pull request text.
- When main with `0032` is taken into the branch, add the `0032` name before `0033_notification_text`
  in each list of central migrations (Task 1, step 2). If `0033` is taken at the merge, rename the
  file and change each list and TC-R1-113-02.

---

### Task 1: migration `0033_notification_text.sql`

**Files:**

- Create: `packages/db/migrations/central/0033_notification_text.sql`
- Create: `packages/db/test/notification-text.test.ts`
- Modify: `packages/db/test/notification-log.test.ts` (TC-R1-05-56, TC-R1-05-68) and each test that
  lists the central migrations.

**Interfaces:** the SQL of the file (exact):

```sql
alter table notification_log
  add column subject      text,
  add column message_text text,
  add column recipient    text,
  add column expires_at   timestamptz;
alter table notification_log
  add constraint notification_log_subject_check check (channel = 'email' or subject is null);
alter table notification_log drop constraint notification_log_dlt_template_id_check;
alter table notification_log add constraint notification_log_dlt_template_id_check check (
  channel <> 'sms' or ((dlt_template_id is not null or status <> 'sent')
    and (dlt_template_id is null or dlt_template_id ~ '^[0-9]{19}$')));
create index notification_log_recipient_idx on notification_log (recipient, queued_at);
```

Then the rights of L6: `revoke select` on the table from `prb_app`, `grant select (job_id)` to
`prb_app`, `grant select` on the table to `prb_admin`. No trigger and no function in the file. The header comment of the file
says: owner decision D1 of 2026-12-23; the sentence "No column holds a message text, a code or a full
recipient" of `0004` is not true after this file; old rows have null; an OTP code is in clear in
`message_text`, but the code of `staff_password_reset` is `******` (L5); the DLT check is relaxed for
`failed` and `expired` SMS rows (L8); O5 stays; the rights of L6.

- [ ] **Step 1: write the failing tests** in `packages/db/test/notification-text.test.ts`, with the
      DB world of `notification-log.test.ts` (`startWorld`, `withAdmin`, `withLogin`, `sqlState`,
      `testFolder` with `only`). Test names start with: `TC-R1-113-01`, `TC-R1-113-02`,
      `TC-R1-113-03`, `TC-R1-113-04`, `TC-R1-113-28 (1)`. Exact assertions:
  - TC-R1-113-01: columns 15 to 18 are `['subject','text',true]`, `['message_text','text',true]`,
    `['recipient','text',true]`, `['expires_at','timestamp with time zone',true]`, each with
    `column_default` null. The constraint list has the 7 present names plus only
    `notification_log_subject_check` (type `c`). The index list is `notification_log_job_id_key`,
    `notification_log_pkey`, `notification_log_recipient_idx`; `pg_get_indexdef` of the new index
    ends with `(recipient, queued_at)` and has no `UNIQUE`. `audit_trigger_problems()` gives `[]`,
    and no trigger has the name `audit_row`.
  - TC-R1-113-02: a folder with each central file before `0033_notification_text`
    (`testFolder('central', {}, undefined, { only })`); first run `applied` ends with, and adds only,
    `0033_notification_text`; the second run gives `{ applied: [] }`.
  - TC-R1-113-03: (a), (b) `23514`; (c) to (h) succeed.
  - TC-R1-113-04 and TC-R1-113-33: each refused statement gives `42501`;
    `has_any_column_privilege('prb_read', 'notification_log', 'SELECT')` is false.
  - TC-R1-113-28 (1): (a), (d) `23514`; (b), (c) succeed.
- [ ] **Step 2: change the present tests.** In TC-R1-05-56: add the 4 columns to `COLUMNS`, remove
      only `'recipient'` from the forbidden names, add `notification_log_subject_check` and
      `notification_log_recipient_idx`. Add `'0033_notification_text'` after `'0031_contact_request'`
      in each list of applied central migrations. Find them with
      `rg -l "'0031_contact_request'" --glob '*.test.ts'` (17 test files at the time of this plan, in
      `packages/db`, `packages/audit`, `packages/summary`, `packages/test-world`,
      `packages/contact-requests`, `apps/api`). Do not change a line that names only the contact
      request file (`CONTACT_REQUEST_MIGRATION`, the redaction lists, file headers).
- [ ] **Step 3: run** `pnpm --filter @prb/db exec vitest run test/notification-text.test.ts test/notification-log.test.ts`.
      Expected: FAIL. The 5 new tests and TC-R1-05-56, TC-R1-05-68 fail because the file
      `0033_notification_text` and the column `subject` do not exist.
- [ ] **Step 4: commit** `test(red): TC-R1-113-01, TC-R1-113-02, TC-R1-113-03, TC-R1-113-04, TC-R1-113-28 (1)`.
- [ ] **Step 5: write the migration file** with the SQL above.
- [ ] **Step 6: run** `pnpm --filter @prb/db test`, `pnpm --filter @prb/repo-tests test`,
      `pnpm --filter @prb/test-world test`, `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/summary test`. Expected: PASS. TC-R1-05-57, -58 and -59 pass with no change
      (the case (c) of TC-R1-05-59 is a `sent` SMS row with a null ID, thus still `23514`).
- [ ] **Step 7: commit** `feat(db): R1-113 migration 0033 adds the message text to notification_log`.

### Task 2: `log-store.ts` and `processor.ts`

**Files:**

- Modify: `packages/notify/src/log-store.ts`, `packages/notify/src/processor.ts`
- Create: `packages/notify/test/message-text.unit.test.ts` (unit, PROCESSOR),
  `packages/notify/test/message-text.test.ts` (integration, WORKER with `useWorkerWorld()`)
- Modify: `packages/notify/test/worker.test.ts` (TC-R1-05-60, TC-R1-05-51) and each unit test that
  compares a full row or builds a `NotificationLogRow`.

**Interfaces:**

```ts
// log-store.ts: 4 new fields at the end of NotificationLogRow. No other change of the interface.
export interface NotificationLogRow {
  // ... the 13 present fields
  subject: string | null; // e-mail only; null for SMS and when there is no text
  messageText: string | null; // exactly the text of the adapter; null: see L3, L4
  recipient: string; // normal form: 10 digits (no +91) or the lower-case address
  expiresAt: Date | null; // the end time of an OTP; null for the others
}
// insert(): the same 1 statement, with the columns subject, message_text, recipient, expires_at
// and the values ${row.subject}, ${row.messageText}, ${row.recipient}, ${row.expiresAt}::timestamptz.
```

`processor.ts`, in the job function, after `store.exists` and before the expiry check (L2):

```ts
type Rendered =
  | { channel: 'sms'; message: Omit<SmsMessage, 'to'> }
  | { channel: 'email'; message: { subject: string; text: string } };
// 1 render in each run. A NotifyError of the renderer is kept, not thrown.
const rendered: Outcome<Rendered> = render(payload); // renderer.renderSms / renderer.renderEmail
// The values for the row. null when there is no text (L3) or when the value has U+0000 (L4).
const saved: { subject: string | null; text: string | null } = savedText(payload, rendered);
```

Rules of the code:

- `send` uses `rendered.value.message`; it does not render again. `row()` adds
  `subject: saved.subject`, `messageText: saved.text`, `recipient: payload.recipient` and
  `expiresAt: payload.expiresAt === null ? null : new Date(payload.expiresAt)`.
- The expiry check comes first: an expired job gives the `expired` row, with or without a text.
  Then, if the render failed, the present permanent path runs with the error of the renderer: no
  send, 1 row `failed` with `attempts` = attempt and the code of the `NotifyError`, the log line
  `notification_failed`, `UnrecoverableError(code)`. An error that is not a `NotifyError` uses the
  present `send_error` path.
- L4: `value.includes('\u0000') ? null : value`, for the subject and for the text, each on its own.
  The adapter gets the value with no change.
- L5: when `payload.purpose === 'staff_password_reset'` and the render succeeded, the saved subject and text come from a second
  call of the present renderer with `{ ...payload.variables, code: '******' }`. If that call throws,
  the saved subject and text are null. If the first render failed, there is no second call.
- SMS: the saved subject is always null.
- Update the header comment of `processor.ts`: the row holds the text; a log line and a job error
  do not.

- [ ] **Step 1: write the failing unit tests** in `message-text.unit.test.ts`. PROCESSOR: a store
      that records each row (`exists` gives false, `insert` gives true), `createFakeSmsAdapter()`,
      `createMemoryEmailAdapter()`, `encryptJobPayload` for the job data, clock T0, `opts.attempts` 4.
      Test names start with: `TC-R1-113-05`, `-07`, `-08`, `-09`, `-13`, `-16`, `-17`, `-21`.
      Use the exact values of the test-case file (SMS_TEXT, EMAIL_SUBJECT, EMAIL_TEXT, T0 + 600 s).
  - TC-R1-113-05: `row.messageText` is `toBe` the `text` that the adapter got; `row.recipient` is
    `9876500001` and the adapter `to` is `+919876500001`; `recipientMasked` is `98******01` and
    `kn***@example.test`.
  - TC-R1-113-13: use `it.each` for (a) to (h); each row has `subject: null`, `messageText: null`,
    the recipient and `expiresAt` T0 + 600 s; the adapter got 0 messages.
  - TC-R1-113-16: `JSON.stringify(row)` does not have `482913`; (d) `messageText` is null and not a
    text with `******`.
  - TC-R1-113-21: the store rejects with an object of the form of a `pg` error (`code: '23514'`,
    `detail`, `parameters`, a message with the recipient). Assert the error message, `cause`
    undefined, `causeCode: '23514'`, and no leak in the log lines, `JSON.stringify(error)` and
    `error.stack`.
- [ ] **Step 2: write the failing integration tests** in `message-text.test.ts`. Test names start
      with: `TC-R1-113-06`, `-10`, `-11`, `-12`, `-14`, `-15`, `-18`, `-19`, `-20`, `-22`,
      `-28 (2)`. A case counts only the rows of its own job IDs. Assert `auditCounts()` (`event`,
      `change`) before and after for -06, -14 and -22. For -14, -15 and -28: `attemptsMade` shows no
      retry, and `w.log.text()` does not have `log_store_error`. For -22: no leak in
      `failedReason`, `stacktrace`, `job.data` and `w.dump()` before and after the run.
- [ ] **Step 3: change the present tests** of `worker.test.ts`. TC-R1-05-60: add the 4 values to the
      strict row, and change only the 2 lines that say the rows have no code and no recipient.
      TC-R1-05-51 (store): add the 4 fields to the row. Keep each other leak assertion.
- [ ] **Step 4: run** `pnpm --filter @prb/notify exec vitest run test/message-text.unit.test.ts test/message-text.test.ts test/worker.test.ts`.
      Expected: FAIL. The row has no `messageText`, `subject`, `recipient` and `expiresAt`; the
      columns are null; TC-R1-113-13 (h) gets an `expired` row
      with no new field; TC-R1-113-28 (2) gets a null `recipient`. TC-R1-113-21 can
      pass now (it guards the present clean errors); say so in the commit text.
- [ ] **Step 5: commit** `test(red): TC-R1-113-05 to TC-R1-113-22, TC-R1-113-28 (2)` (list each ID
      in the commit body).
- [ ] **Step 6: do steps 1 to 3 of Task 3** (the red tests of the apps).
- [ ] **Step 7: write the code** of `log-store.ts` and `processor.ts` as the interfaces and rules
      above say. Do not change the file header of `log-store.ts` here (Task 4).
- [ ] **Step 8: run** `pnpm --filter @prb/notify test`, `pnpm lint`, `pnpm typecheck`. Expected:
      PASS, line coverage 80 % or more. TC-R1-05-61, -62, -65 and -10 pass with no change. Repair a
      unit test that compares a full row only by the 4 new fields.
- [ ] **Step 9: commit** `feat(notify): R1-113 the processor saves the text of each message`.

### Task 3: leak tests in `apps/otp`, `apps/worker` and `apps/api`

**Files (tests only, no product code):**

- Modify: `apps/otp/test/otp-delivery.test.ts` (TC-R1-113-23; present TC-R1-05-60 of the OTP service)
- Modify: `apps/worker/test/notification-sms-relay.test.ts` (TC-R1-113-26),
  `apps/worker/test/notification-zeptomail.test.ts` (leak helper)
- Modify: `apps/api/test/account-secrets.test.ts` (TC-R1-113-24; present TC-R1-06-87),
  `apps/api/test/contact-request-logs.test.ts` (TC-R1-113-25; present TC-R1-105-64),
  `apps/api/test/contact-request-create-notices.test.ts` (the last assertion on `log`)

**Interfaces:** none. Each test reads the rows as the admin (`select * from notification_log`).

- [ ] **Step 1: write the tests.** Add 1 test for each ID in the file above; the name starts with the
      ID. In each present leak helper, take the `notification_log` rows out of the text that must not
      have the code or the recipient, and add the positive assertion: the row has the full recipient
      and a `message_text` with the code. Keep each other leak assertion, and keep the checks of the
      host and of the provider answer on the rows.
  - TC-R1-113-23: the accepted answer has exactly the keys `status`, `expiresInSeconds`,
    `resendAfterSeconds`. No leak in the bodies and the headers of each answer (also of the wrong
    verify), the log lines of the service and of the worker (level `debug`), `audit_event` and
    `audit_change`.
  - TC-R1-113-24: each sent code is in the `message_text` of 1 row. No password, `$argon2id$`,
    verification token, session token or registration ID is in `notification_log`.
  - TC-R1-113-25: 1 row `failed` for each failed job with its recipient and its text; no leak in the
    spans, the metric labels, the job data, `failedReason`, the stack traces, the Redis dump and the
    worker log; no row has a date of birth or a proof reference.
  - TC-R1-113-26: the row is `failed` with the text and `9876500001`; `relay-echo` and the host of
    the stub are not in the row.
- [ ] **Step 2: run** `pnpm --filter @prb/notify build`, then
      `pnpm --filter otp exec vitest run test/otp-delivery.test.ts`,
      `pnpm --filter worker exec vitest run test/notification-sms-relay.test.ts test/notification-zeptomail.test.ts`
      and `pnpm --filter api exec vitest run test/account-secrets.test.ts test/contact-request-logs.test.ts test/contact-request-create-notices.test.ts`.
      Expected: FAIL. `message_text` and `recipient` of each row are null, because the processor
      does not write them.
- [ ] **Step 3: commit** `test(red): TC-R1-113-23, TC-R1-113-24, TC-R1-113-25, TC-R1-113-26`.
- [ ] **Step 4: after step 9 of Task 2, run** `pnpm --filter @prb/notify build`, then
      `pnpm --filter otp test`, `pnpm --filter worker test` and `pnpm --filter api test`. Expected:
      PASS. TC-R1-105-63 and TC-R1-05-58 (boundary: only `packages/notify/src` uses the table) pass
      with no change. If a different present test fails because a row now has a text, change only
      that assertion and commit `test: R1-113 the notification_log rows have the text`.

### Task 4: the documents

**Files:**

- Create: `packages/repo-tests/src/message-text-docs.test.ts`
- Modify: `README.md` (section "The table `notification_log`"), `packages/notify/src/log-store.ts`
  (header only), `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (§16, §18), `ROADMAP.md`
  (the follow-up line about the search column)

- [ ] **Step 1: write the failing test** `TC-R1-113-27 the documents name the saved text`. It reads
      the 4 files (use the helpers of `packages/repo-tests/src/paths.ts`, as
      `staff-reset-docs.test.ts` does). Assertions: the README section has `subject`,
      `message_text`, `recipient`, `expires_at`, `0033_notification_text`, `staff_password_reset`
      and `******`, and does not have `No column holds a text`; the header of `log-store.ts` does not
      have `never a text`; §16 and §18 of the design each have `notification_log` and `D1`, and the
      2 sections together have `D2`.
- [ ] **Step 2: run** `pnpm --filter @prb/repo-tests exec vitest run src/message-text-docs.test.ts`.
      Expected: FAIL (the README has `No column holds a text`).
- [ ] **Step 3: commit** `test(red): TC-R1-113-27`.
- [ ] **Step 4: write the texts.**
  - **README section:** the 4 new columns of `0033_notification_text.sql`; an OTP message has its
    code in clear (D1); the row of `staff_password_reset` has `******` in place of the code (L5); the
    text is null when it cannot be rendered or when it has U+0000 (L3, L4); a row from before the
    migration has no text and cannot get one; a `failed` or `expired` SMS row can have a null
    `dlt_template_id` (L8); the index `notification_log_recipient_idx`. For the operator: run the
    migration before the new worker starts; keep parameter values out of the PostgreSQL server log
    (`log_statement`, `log_min_duration_statement`, `log_parameter_max_length*`), because a refused
    insert or a logged statement can show the text and the code (L9); a backup has the codes, and a
    code ends after 10 minutes; there is no delete job (the retention period is an open item of
    §19). Keep the bullet about O5, and give the rights of L6.
  - **`log-store.ts` header:** the row holds the masked recipient, the full recipient, the subject
    and the text (D1); no log line and no job error holds them; O5 stays; the rights of L6.
  - **Design §16:** add a bullet after "OTPs come from a cryptographic random source": the text of
    each SMS and e-mail is saved in `notification_log`, an OTP with its code in clear (owner decision
    D1 of 2026-12-23), but not the code of a staff password reset; the code goes to no log, no audit
    event, no metric and no API answer; a code shows in the admin console only after it ended, each
    search goes to the audit log, and only the database operator can read the text of a live OTP
    (D2). In the bullet "No secret in code, in configuration files or in tables" add: "(exception:
    D1)".
  - **Design §18:** add a paragraph: 1 row of `notification_log` for each message, with the subject,
    the text, the full recipient and the end time of an OTP (D1); staff search the messages in the
    admin console (D2, item R1-114).
  - **ROADMAP:** replace the 2 lines "A search column (keyed hash ...)" with: the column
    `recipient` and the index `notification_log_recipient_idx` of R1-113 are the search column of
    the message page (R1-114); a keyed hash is not necessary.
- [ ] **Step 5: run** `pnpm --filter @prb/repo-tests test`, `pnpm format:check`, `pnpm lint`,
      `pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: commit** `docs: R1-113 the README, the store header and the design name the saved text`.

---

## Test case map

| Task | Test cases                                                                           |
| ---- | ------------------------------------------------------------------------------------ |
| 1    | TC-R1-113-01, -02, -03, -04, -33, -28 (1)                                            |
| 2    | TC-R1-113-05 to -22 (unit: -05, -07, -08, -09, -13, -16, -17, -21), TC-R1-113-28 (2) |
| 3    | TC-R1-113-23, -24, -25, -26                                                          |
| 4    | TC-R1-113-27                                                                         |

## For the pull request (open owner questions, from the brief)

The owner confirmed the 3 recommendations on 2026-12-24 (D3, D4 and D5 of the brief).

1. Is the code of the staff password reset saved in clear too? Recommended: no (L5 hides it now).
2. How long are the texts kept? Recommended: no delete job now (open item of §19).
3. The backups have the codes. A code ends after 10 minutes, thus an old backup has no live code.

## Notes for the lead

- `create index` runs in the transaction of the runner (not `concurrently`), and the DLT check is
  made again with a scan of the table. The table is locked for that time. This is acceptable before
  the go-live.
- A value with a lone surrogate (possible in an SMS variable) is stored as U+FFFD by the database
  driver. No test case covers it; the row then differs from the sent text by that character.

## Design conflicts

None. The brief (D1, L1 to L9) changes the present text of §16 and §18, and Task 4 updates that text.
