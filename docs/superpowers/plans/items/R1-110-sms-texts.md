# R1-110 Real Senders, Package 2 (Approved SMS Texts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. It covers package 2 only.

- Brief: [R1-110-sms-texts.brief.md](R1-110-sms-texts.brief.md) (it wins; T1 to T11 are closed)
- Test cases: [R1-110-sms-texts.test-cases.md](R1-110-sms-texts.test-cases.md) (TC-R1-110-77 to
  TC-R1-110-102, and the list "Existing tests that change")
- Packages 1 and 3: [R1-110-real-senders.md](R1-110-real-senders.md),
  [R1-110-sms-relay.md](R1-110-sms-relay.md). This plan uses their stubs and their command code.

**Goal:** Each portal SMS is exactly 1 of the 5 approved texts, with its DLT template ID and the
header `WBPRBR`. A text that waits for approval (WBPRB_ACC_ALERT) is visible before a deploy and
does not go to the relay.

**Architecture:** `templates.ts` gets 5 approved-text constants. Each SMS template points to 1 of
them and gives a list of places: a variable of the caller, a fixed value, or the end time of the
job. The renderer gets `expiresAt` from the processor. `SmsTemplate` and `SmsMessage` get
`registered`. The relay adapter refuses a message with `registered: false`. The notify CLI gets the
command `check-sms-templates`, and the worker writes 1 warning line. 2 callers of `apps/api` and 2
jobs of `packages/documents` change their template codes.

**Tech Stack:** TypeScript, Node.js 24, BullMQ, Kysely, Vitest, Testcontainers, Playwright. No new
dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (audit log), §16 (security),
§17, §18 (notifications). Lead decisions T1 to T11 of 2026-12-23.

## Global Constraints

- The text that we send is exactly the approved text. Copy each text from the brief, letter by
  letter. Do not change a word, a space or a point. Each test has its own copy of the texts: a test
  does not take an expected text from the product code.
- No secret in code, configuration files, tables, logs or test fixtures (§16). No mobile number,
  login or key of a real system in the repository (T10). No message has a password.
- No test, CI job or session calls a real provider. Tests use the fakes and the local stubs only.
- Every data change writes to the audit log (§14). This package adds no data change. The present
  changes keep their audit rows: TC-R1-110-96, -97, -99 and -100 show them. A message has no audit
  row (owner decision O5): TC-R1-110-88 shows it.
- Each endpoint checks the login and the permission on the server (§16). This package adds no
  endpoint. TC-R1-110-97 (c) is the test for a caller without a session: 401, 0 notice jobs.
  `check-sms-templates` is a command, not a route (TC-R1-110-72 of package 3 stays).
- Error texts and log lines show no technical detail (§16): no number, code, text or address.
- No dynamic SQL. The new code adds no SQL text.
- No resend after an unclear answer and no speed limit (T10). Do not change the retry rules.
- Existing tests of other items change only as the lists of this plan say. Never weaken one. A
  test that is not in a list passes with no change; if it fails, stop and find the cause.
- Each file passes `pnpm format:check`, `pnpm lint` and `pnpm typecheck`.
- Commit messages: `test(red): <test case IDs>`, then `feat: <text>` or `docs: <text>`. The 4 tasks
  run one after the other on the branch `item/R1-110-real-senders`. Push only to that branch. Do
  not merge. At the end of each task, each package and app of the task is green.

## Review Focus

No line of the Review Focus of the build plan names R1-110. The points of the brief are in these
test steps:

<!-- prettier-ignore -->
| Point | Test cases |
| --- | --- |
| A code, a number or a password in a log, error, row or job | TC-R1-110-79, -86, -88, -93, -96 |
| A text that is not approved goes to the relay | TC-R1-110-84, -85, -86, -88, -91, -95 |
| A job of the queue at the deploy | TC-R1-110-89, -90 |
| A caller without a session gets no notice | TC-R1-110-97 (b), (c) |

## Planner decisions

<!-- prettier-ignore -->
| ID | Decision |
| --- | --- |
| X1 | **ALERT_ID is `1007000000000000015`** (the present ID of `account_security_notice_sms`). It is the only ID with the prefix `1007` in `packages/*/src` and `apps/*/src`. |
| X2 | **3 new values of `NotifyErrorCode`:** `dlt_registration_mismatch` (T6), `invalid_template_fixed_value` (a fixed value that is not 1 to 30 valid characters), `missing_expiry_time` (T2). The processor makes a permanent error from each `NotifyError`, as today: no processor rule changes. |
| X3 | **The order of the checks of 1 SMS template:** no ID, bad ID, bad header, `dlt_registration_mismatch`, `template_variable_mismatch`, `invalid_template_fixed_value`. Thus the present tests for a missing or bad ID keep their codes. |
| X4 | **The end time has whole seconds, cut down** (`10:10:09.999Z` gives `15:40:09`). The format is made from the UTC fields of `expiresAt` + 330 minutes: it does not use the time zone of the process. |
| X5 | **The keys of a JSON line of `check-sms-templates`:** `code`, `approvedText`, `dltTemplateId` (`null` when `registered` is `false`), `registered`, in this order. The lines are in the order of the registry and go to the standard output. |
| X6 | **The usage line:** `usage: check-sms-templates`. Each argument after the command gives `the arguments are not valid. usage: check-sms-templates` and exit code 1. |
| X7 | **The warning line of the worker:** level `warn`, `event` and message `sms_templates_not_registered`, field `templateCodes` (the codes, in the order of the registry). The worker decides with `SMS_ADAPTER` of the settings, not with the adapter object. |
| X8 | **The purpose of the password notice stays `account_security_notice`.** Only the template code and the variables change (T4). |
| X9 | **`language` in the audit value and the log line of the confirmation stays the language of the candidate.** Only the template codes and the drive name are English (T8). `confirmationMessagesOf` loses its input `language`. |
| X10 | **Lead decision: the `_bn` e-mail codes also give the English text.** `application_complete_email_bn` and `application_edited_email_bn` get the subject and the text of their `_en` code (T8 is for SMS and e-mail; T4 is only about the notices of password and contact). A job of the queue can still hold a Bengali drive name in its variable: this is accepted. TC-R1-110-82 and TC-R1-110-90 check it. Where a list of this plan says that a `_bn` e-mail text or its Bengali check stays, this decision wins. |
| X11 | **`send-test-sms` (T9) changes in Task 1**, because `SmsMessage.registered` is necessary there. |
| X12 | **The portal specs change 2 times:** `reset.spec.ts` gets the ALERT words in Task 1 and the password words in Task 3, so that each commit is true. |

## File structure

<!-- prettier-ignore -->
| File | Change |
| --- | --- |
| `packages/notify/src/errors.ts` | 3 new values of `NotifyErrorCode` (X2). The comment of `sms_template_not_registered`. |
| `packages/notify/src/adapters/types.ts` | `SmsMessage.registered`. |
| `packages/notify/src/templates.ts` | The approved texts, the places, the checks, the end time, `unregisteredSmsCodes`. |
| `packages/notify/src/processor.ts` | Gives `expiresAt` to `renderSms`. |
| `packages/notify/src/adapters/sms-relay.ts` | Refuses `registered: false`. |
| `packages/notify/src/run-cli.ts` | T9 (Task 1). `check-sms-templates` (Task 2). |
| `packages/notify/src/index.ts` | Exports `unregisteredSmsCodes`, `ApprovedSmsText`, `SmsPlace`. |
| `packages/notify/test/sms-texts.unit.test.ts` | New. TC-R1-110-77 to -85. |
| `packages/notify/test/cli-check.unit.test.ts` | New. TC-R1-110-91 to -93. |
| `apps/worker/src/worker.ts` | The warning line (X7). |
| `apps/worker/test/notification-sms-texts.test.ts` | New. TC-R1-110-88, -89, -90, -95. |
| `apps/api/src/account/password-reset/password-reset.service.ts`, `apps/api/src/account/password/password.service.ts` | `account_password_changed_sms` (T4). |
| `packages/documents/src/jobs/confirmation-job.ts`, `packages/documents/src/jobs/edit-notice-job.ts` | The `_en` codes and the English drive name (T8). |
| `packages/repo-tests/src/sms-texts.test.ts` | New. TC-R1-110-102. |
| `README.md` | Task 4. `ROADMAP.md` does not change (T11). |
| Existing tests | The lists of Task 1 and Task 3. |

## Values of the tests

The names are those of the test-case file ("Values for all cases"). Each new test file has its own
copy.

<!-- prettier-ignore -->
```ts
const OTP_ID = '1207166005457296983';
const ACC_ID = '1207166005430640863';
const SUB_ID = '1207166005441553170';
const PWD_ID = '1207166005406234130';
const ALERT_ID = '1007000000000000015';
const VAR = '{#var#}';
const TEXTS = {
  WBPRB_OTP_VALIDATE: 'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR',
  WBPRB_ACC_: 'Your account creation is successful. UID: {#var#}, PWD: {#var#} for West Bengal Police Recruitment Board. Thank you.',
  WBPRB_APPLSUB: 'Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
  WBPRB_newpwd: 'Your new password for the UID : {#var#} is {#var#} for West Bengal Police Recruitment Board. Thank you.',
  WBPRB_ACC_ALERT: 'A change of your {#var#} for West Bengal Police Recruitment Board was {#var#}. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
};
const otpText = (code: string, end: string) => `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto ${end}. Please do not share it with anyone. WBPRBR`;
const subText = (no: string) => `Your Application form Sl.No - ${no} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`;
const ACC_TEXT = 'Your account creation is successful. UID: WBPRB26R0000001, PWD: as chosen by you for West Bengal Police Recruitment Board. Thank you.';
const PWD_TEXT = 'Your new password for the UID : WBPRB26R0000001 is now active for West Bengal Police Recruitment Board. Thank you.';
const ALERT_DONE = 'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB';
const ALERT_REQ = 'A change of your contact details for West Bengal Police Recruitment Board was requested. If it was not you, contact the WBPRB helpdesk at once. WBPRB';
const OTP_CODES = ['registration', 'password_reset', 'contact_change', 'application_edit', 'contact_request'].map((p) => `otp_${p}_sms`);
const SUB_CODES = ['application_complete_sms_en', 'application_complete_sms_bn', 'application_edited_sms_en', 'application_edited_sms_bn'];
const ALERT_CODES = ['account_security_notice_sms', 'contact_request_warning_sms_en', 'contact_request_done_sms_en'];
const END = new Date('2026-12-07T10:10:00.000Z'); // 07/12/2026 15:40:00
const CODE_IN_TEXT = /\b([0-9]{6})\b/;
```

---

## Task 1: The approved texts, the end time and `registered`

**Files:**

- Create: `packages/notify/test/sms-texts.unit.test.ts`,
  `apps/worker/test/notification-sms-texts.test.ts`
- Modify: `packages/notify/src/errors.ts`, `packages/notify/src/adapters/types.ts`,
  `packages/notify/src/templates.ts`, `packages/notify/src/processor.ts`,
  `packages/notify/src/adapters/sms-relay.ts`, `packages/notify/src/run-cli.ts`,
  `packages/notify/src/index.ts`, and the existing tests of the list below

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/errors.ts: NotifyErrorCode gets
  | 'dlt_registration_mismatch' | 'invalid_template_fixed_value' | 'missing_expiry_time'

// packages/notify/src/adapters/types.ts: SmsMessage gets
  // False: the DLT text waits for approval. The relay adapter refuses the message.
  registered: boolean;

// packages/notify/src/templates.ts
export interface ApprovedSmsText {
  name: string; // the name of the approved text, for example 'WBPRB_OTP_VALIDATE'
  dltTemplateId: string; // 19 digits. Prefix '1007': a placeholder, only with registered false
  registered: boolean;
  header: string; // 'WBPRBR'
  text: string; // the approved text, each place is {#var#}
}
// Not exported from index.ts. run-cli.ts and templates.ts use it.
export const APPROVED_SMS_TEXTS: {
  otpValidate: ApprovedSmsText;          // WBPRB_OTP_VALIDATE, OTP_ID, registered true
  accountCreated: ApprovedSmsText;       // WBPRB_ACC_, ACC_ID, true
  applicationSubmitted: ApprovedSmsText; // WBPRB_APPLSUB, SUB_ID, true
  newPassword: ApprovedSmsText;          // WBPRB_newpwd, PWD_ID, true
  accountAlert: ApprovedSmsText;         // WBPRB_ACC_ALERT, ALERT_ID, false
};
// 1 place of an SMS text, in the order of the {#var#} places (T3).
export type SmsPlace =
  | { from: 'variable'; name: string } // a variable of the caller
  | { from: 'fixed'; value: string }   // a fixed value of the template: 1 to 30 characters
  | { from: 'expiry' };                // the end time of the job (T2)
export interface SmsTemplate {
  code: string;
  channel: 'sms';
  approvedName: string;
  dltTemplateId: string;
  registered: boolean;
  header: string;
  text: string;
  places: readonly SmsPlace[];
  variables: readonly string[]; // the list of the caller: the names of the 'variable' places
}
// The codes of the SMS templates with registered false, in the order of the registry.
export function unregisteredSmsCodes(registry: TemplateRegistry): string[];
// TemplateRenderer.renderSms gets a third parameter. The result has `registered`.
renderSms(
  templateCode: string,
  variables: Record<string, string>,
  expiresAt?: Date | null,
): Omit<SmsMessage, 'to'>;
// Internal: 'dd/MM/yyyy HH:mm:ss' in Indian time (UTC + 05:30), whole seconds cut down (X4).
function formatIndianTime(date: Date): string;
```

The registry (T1). `templatesFor(otpTtlSeconds)` keeps its signature; the TTL changes only the
e-mail texts.

<!-- prettier-ignore -->
| Code | Approved text | `places` | `variables` |
| --- | --- | --- | --- |
| `otp_<purpose>_sms` (5) | `otpValidate` | variable `code`; expiry | `['code']` |
| `account_registered_sms` | `accountCreated` | variable `registrationNumber`; fixed `as chosen by you` | `['registrationNumber']` |
| `application_complete_sms_en`, `_bn`, `application_edited_sms_en`, `_bn` | `applicationSubmitted` | variable `applicationNo` | `['applicationNo']` |
| `account_password_changed_sms` (new) | `newPassword` | variable `registrationNumber`; fixed `now active` | `['registrationNumber']` |
| `account_security_notice_sms`, `contact_request_done_sms_en` | `accountAlert` | fixed `contact details`; fixed `completed` | `[]` |
| `contact_request_warning_sms_en` | `accountAlert` | fixed `contact details`; fixed `requested` | `[]` |

- [ ] **Step 1: Write the failing unit tests** in `packages/notify/test/sms-texts.unit.test.ts`.
      `renderer` is `createTemplateRenderer({ entityId: '1001000000000000001' })`. `one(change)` is
      a registry with 1 SMS template (the copy of `otp_registration_sms` with the change) and no
      e-mail template.
  - `TC-R1-110-77 each SMS code gives its approved text, ID and header`: render the 14 codes with
    the variables of the caller (`{ code: '482913' }` and `END`; `{ registrationNumber:
'WBPRB26R0000001' }`; `{ applicationNo: 'WC24000001' }`; `{}`). Each result
    `toStrictEqual({ text, dltTemplateId, header: 'WBPRBR', entityId: '1001000000000000001',
unicode: false, registered })` with: `OTP_CODES` `otpText('482913', '07/12/2026 15:40:00')`,
    `OTP_ID`, `true`; `account_registered_sms` `ACC_TEXT`, `ACC_ID`, `true`; `SUB_CODES`
    `subText('WC24000001')`, `SUB_ID`, `true`; `account_password_changed_sms` `PWD_TEXT`, `PWD_ID`,
    `true`; `account_security_notice_sms` and `contact_request_done_sms_en` `ALERT_DONE`,
    `ALERT_ID`, `false`; `contact_request_warning_sms_en` `ALERT_REQ`, `ALERT_ID`, `false`.
    `SMS_TEMPLATES.map((t) => t.code).sort()` equals the sorted 14 codes. For each template,
    `template.text` equals `TEXTS[template.approvedName]`.
  - `TC-R1-110-78 the end time is Indian time in each process time zone`: for `TZ` `UTC` and
    `America/New_York` (set `process.env.TZ` in the test and put the old value back), the text of
    `otp_registration_sms` contains `valid upto <end>.` with: `2026-12-07T18:29:59.000Z` →
    `07/12/2026 23:59:59`; `2026-12-07T18:30:00.000Z` → `08/12/2026 00:00:00`;
    `2026-12-31T18:30:05.000Z` → `01/01/2027 00:00:05`; `2026-12-07T10:10:09.999Z` →
    `07/12/2026 15:40:09`; `2028-02-28T18:30:00.000Z` → `29/02/2028 00:00:00`. No text contains
    `24:00:00`.
  - `TC-R1-110-79 an OTP SMS with no end time is a permanent error with no send`: the processor
    as in `processor-reference.unit.test.ts`, with a store that keeps the inserted rows, a logger
    that keeps the lines, `now: () => new Date('2026-12-07T10:00:00.000Z')`, and a job
    `otp_registration_sms` to `9876500001` with `expiresAt: null` and `opts: { attempts: 4 }`. The
    call rejects with an `UnrecoverableError` whose message is `missing_expiry_time`.
    `fs.calls` is `0`. The rows are 1 row with `status` `failed`, `attempts` `1`, `errorCode`
    `missing_expiry_time`, `dltTemplateId` `OTP_ID`. No line has the event `notification_retry`.
    `JSON.stringify` of the error, the rows and the lines does not contain `482913` or
    `9876500001`. The same job as `otp_registration_email` to `known@example.test` gives
    `{ status: 'sent' }`. `renderer.renderSms('otp_registration_sms', { code: '482913' })` and the
    same with `null` throw `NotifyError` with the code `missing_expiry_time` and the template
    `otp_registration_sms`.
  - `TC-R1-110-80 each value has 1 to 30 characters`: for each code of `SUB_CODES`, `applicationNo`
    `'W'` and `'W'.repeat(30)` give `subText(value)`; `'W'.repeat(31)`, `''` and `'WC24\n'` throw
    `invalid_template_variable`; `{}` throws `missing_template_variable`. For
    `account_registered_sms` and `account_password_changed_sms`, a `registrationNumber` of 30
    characters gives the exact text with the full value, and 31 characters throw
    `invalid_template_variable`. No call returns a text in a refused case.
  - `TC-R1-110-81 variables is the list of the caller, and a fixed value has 1 to 30 characters`:
    (a) `variables` of each code as in the table above. (b)
    `checkTemplateUse(TEMPLATES, 'account_security_notice_sms', 'sms', {})` does not throw. (c)
    the same with `{ field: 'x' }`, and (d) `otp_registration_sms` with
    `{ code: '482913', expiresAt: '07/12/2026 15:40:00' }`, throw `unknown_template_variable`.
    (e) `one()` with `accountAlert` and the places `fixed 'a'.repeat(30)`, `fixed 'completed'`:
    `createTemplateRenderer` does not throw. With `'a'.repeat(31)` and with `''`:
    `createTemplateRenderer` and `validateTemplates` throw `invalid_template_fixed_value` with the
    template code.
  - `TC-R1-110-82 English only, no password variable, and the e-mail texts do not change`: no
    rendered SMS text of the 14 codes matches `/[\u0980-\u09FF]/` or `/https?:|www\./`. No
    template of `TEMPLATES` has a variable or a place name that matches `/pass|pwd/i`. A fixed
    table of the test has the subject and the text of each of the 16 e-mail templates, copied from
    `templates.ts` of `main` at `84a953d9` (the 6 OTP e-mails with
    `It is valid for 10 minutes.`): `EMAIL_TEMPLATES` equals it, and the 2 `_bn` rows of the table have the
    subject and the text of their `_en` code (X10).
  - `TC-R1-110-83 the TTL changes the e-mail texts only`: `templatesFor(300).sms` `toStrictEqual`
    `templatesFor(600).sms`. With a renderer of each registry and `END`, the 5 OTP SMS texts are
    equal. Each OTP e-mail text of `templatesFor(300)` contains `It is valid for 5 minutes.`, and
    of `templatesFor(600)` `It is valid for 10 minutes.`.
  - `TC-R1-110-84 registered and the ID prefix must agree`: `one({ registered: true,
dltTemplateId: '1007000000000000099' })` and `one({ registered: false })` (ID `OTP_ID`):
    `validateTemplates` and `createTemplateRenderer` throw `dlt_registration_mismatch` with the
    template `otp_registration_sms`. `one({})` and `one({ registered: false, dltTemplateId:
'1007000000000000099' })`: no error. `one({ dltTemplateId: '120716600545729698' })`:
    `invalid_dlt_template_id`.
  - `TC-R1-110-85 2 codes share an ID only with the same header, text and registered`: 2 copies
    of `otp_registration_sms` with the codes `a_sms` and `b_sms`. (a) No change: no error. (b) `b`
    with 1 other character in the text (`valid upto` → `valid up to`): `duplicate_dlt_template_id`
    with the template `b_sms`. (c) `b` with the header `WBPRBX`: `duplicate_dlt_template_id`. (d) 2
    copies of `account_security_notice_sms` with other fixed values: no error. (e) 2 copies of
    `account_security_notice_sms`, 1 with `registered: true`: a `NotifyError`
    (`dlt_registration_mismatch`). `validateTemplates(TEMPLATES)` does not throw, and the counts
    of the codes for `OTP_ID`, `SUB_ID` and `ALERT_ID` are 5, 4 and 3.

- [ ] **Step 2: Add the failing tests of the adapters and the command.**
  - `packages/notify/test/sms-relay.unit.test.ts`:
    `TC-R1-110-86 a message that is not registered is refused before a request`, with the stub and
    the good answer of the file, and the message `{ ...MESSAGE, text: ALERT_DONE, dltTemplateId:
ALERT_ID }`. (a) `registered: false`, header `WBPRBR`, and (b) `registered: true`, header
    `WBPRBT`: `expectPermanent(error, 'sms_template_not_registered',
'sms_template_not_registered')`, `stub.requests` has length `0`, `expectNoLeak(error)`. (c)
    `registered: true`, header `WBPRBR`: `stub.requests` has length `1`.
  - `packages/notify/test/fake-adapters.unit.test.ts`:
    `TC-R1-110-87 the fake adapter sends a message that is not registered`: the message (a) of
    TC-R1-110-86 gives `{ providerMessageId: 'fake-sms-1' }`; `fake.sent` `toStrictEqual` `[the
message]` (`text` `ALERT_DONE`, `registered` `false`).
  - `packages/notify/test/cli-sms.unit.test.ts`:
    `TC-R1-110-94 send-test-sms uses the registry values of WBPRB_OTP_VALIDATE`: `run(ARGS)` gives
    code `0`; `result.sent[0]` `toStrictEqual({ to: '+919876500001', text: TEST_TEXT,
dltTemplateId: '1207166005457296983', header: 'WBPRBR', entityId: '1001000000000000001',
unicode: false, registered: true })`. With `t` = the template `otp_registration_sms` of
    `TEMPLATES`: `t.text.split('{#var#}').join('TEST')` is `result.sent[0].text`, and
    `t.dltTemplateId` and `t.header` are those of the message.

- [ ] **Step 3: Add the failing worker tests** in
      `apps/worker/test/notification-sms-texts.test.ts`. Copy the start of
      `notification-sms-relay.test.ts` (the stub, `adapter()`, `RELAY`, `jobEnd`). No test gives the
      option `templates`. `w.configure({ ...RELAY, NOTIFY_ATTEMPTS: '4' })`.
  - `TC-R1-110-88 a notice that is not registered fails with 1 row, the e-mail and the OTP go
out`: `before = await w.auditCounts()`. `w.notifier.enqueue` of `account_security_notice_sms`
    to `9876500001` and `account_security_notice_email` to `a1@example.test` (variables `{}`,
    purpose `account_security_notice`): the 2 calls resolve. Then `requestSms(w)`. Start the worker
    with `smsAdapter: adapter()`; `jobEnd(w, 3)`. `stub.requests` has length `1`, and its
    `senderId` is `` `WBPRBR#${OTP_ID}#implicit` ``. The rows with `template_code`
    `account_security_notice_sms` are exactly 1: `toMatchObject({ status: 'failed', provider:
'relay', attempts: 1, error_code: 'sms_template_not_registered', dlt_template_id: ALERT_ID,
provider_message_id: null })`. `w.events('notification_retry')` has length `0`. The e-mail row
    and the OTP row have `status` `sent`. `await w.auditCounts()` equals `before`. `JSON.stringify`
    of the rows and `w.log.text` do not contain `9876500001`, `a1@example.test`, the code,
    `A change of your`, `Your OTP for mobile verification` or the host of the stub.
  - `TC-R1-110-89 an OTP job of the form of today is sent with the end time of the job`:
    `w.notifier.enqueue({ templateCode: 'otp_registration_sms', channel: 'sms', recipient:
'9876500001', variables: { code: '482913' }, purpose: 'registration', expiresAt: new
Date(w.now().getTime() + 600_000) })` before the worker starts (use the clock of the world; if
    the world has no `now`, use its `T0`). After the start and `w.idle()`: 1 request with
    `senderId` `WBPRBR#1207166005457296983#implicit` and `message` `otpText('482913', <the Indian
time of expiresAt, as a fixed text of the test>)`. 1 row `sent` with `dlt_template_id` `OTP_ID`.
    A second job with `expiresAt` 1 s before the clock: still 1 request, and its row has `status`
    `expired`.
  - `TC-R1-110-90 a _bn job of the queue gives the English text`: enqueue
    `application_complete_sms_bn` and `application_edited_sms_bn` with
    `{ applicationNo: 'WC24000001' }` before the start. 2 requests, each with `message`
    `subText('WC24000001')` and `senderId` `` `WBPRBR#${SUB_ID}#implicit` ``. 2 rows `sent`; their
    `template_code` values are the 2 `_bn` codes. The same for the 2 `_bn` e-mail codes with the
    memory e-mail adapter: the English subject and text (X10).

- [ ] **Step 4: Run the tests and see them fail**

  Run: `pnpm --filter @prb/notify exec vitest run test/sms-texts.unit.test.ts
test/sms-relay.unit.test.ts test/fake-adapters.unit.test.ts test/cli-sms.unit.test.ts`

  Expected: FAIL. The type check refuses `registered`, `places` and the third parameter of
  `renderSms`; TC-R1-110-77 gets the old text `482913 is your OTP for WBPRB registration. ...`.

- [ ] **Step 5: Commit** `test(red): TC-R1-110-77 to TC-R1-110-90, TC-R1-110-94`

- [ ] **Step 6: Write the code.**
  - `errors.ts`, `adapters/types.ts`: the interfaces above. The comment of
    `sms_template_not_registered`: "the template is not registered, or its header is not the
    registered header".
  - `templates.ts`: remove `smsOtp(purpose, id, about, valid)`, `contactRequestSms` and the old
    SMS texts and IDs. `SMS_VALUE_MAX` stays `30`. `validateSmsTemplate` checks in the order of
    X3: `registered` must be a boolean, and `registered === true` with the ID prefix `1007`, or
    `registered === false` with another prefix, throws `dlt_registration_mismatch`; the count of
    `{#var#}` must be `places.length`, and the names of the `variable` places must be exactly
    `variables` with no duplicate, else `template_variable_mismatch`; a `fixed` value that the
    present SMS value rule refuses throws `invalid_template_fixed_value`. `validateTemplates`: for
    a second template with an ID that the registry has, throw `duplicate_dlt_template_id` when its
    `header`, `text` or `registered` is different from the first one. `checkTemplateUse` does not
    change. `renderSms` calls `checkTemplateUse`, then fills the places in order: for `expiry`
    with no `expiresAt` (`undefined` or `null`) it throws
    `new NotifyError('missing_expiry_time', template.code)`. The result has
    `registered: template.registered`. The comment at the top of the file: the texts are the
    approved texts, never change a character.
  - `processor.ts`, in `send`:
    `renderer.renderSms(payload.templateCode, payload.variables, payload.expiresAt === null ? null
: new Date(payload.expiresAt))`. No other change.
  - `adapters/sms-relay.ts`, in `send`:
    `if (!message.registered || message.header !== SMS_RELAY_HEADER) throw new
PermanentSendError('sms_template_not_registered', 'sms_template_not_registered');`
  - `run-cli.ts` (T9): remove `TEST_SMS_TEXT`, `TEST_SMS_DLT_ID` and `TEST_SMS_HEADER`. With
    `const approved = APPROVED_SMS_TEXTS.otpValidate`, the message is `text:
approved.text.split('{#var#}').join('TEST')`, `dltTemplateId: approved.dltTemplateId`, `header:
approved.header`, `registered: approved.registered`. The other fields stay.
  - `index.ts`: export `unregisteredSmsCodes`, and the types `ApprovedSmsText` and `SmsPlace`.

- [ ] **Step 7: Change the existing tests** of this list. Change only what the list says.

<!-- prettier-ignore -->
| File | Test or place | New assertion |
| --- | --- | --- |
| `packages/notify/test/templates.unit.test.ts` | `SMS_TEXTS`, `SMS_IDS` | The 14 codes with the texts of `TEXTS` and the IDs of T1. |
| same | `CANDIDATE_RESET_SMS` | `{ code: 'otp_password_reset_sms', channel: 'sms', approvedName: 'WBPRB_OTP_VALIDATE', dltTemplateId: OTP_ID, registered: true, header: 'WBPRBR', text: TEXTS.WBPRB_OTP_VALIDATE, places: [{ from: 'variable', name: 'code' }, { from: 'expiry' }], variables: ['code'] }`. `CANDIDATE_RESET_EMAIL` stays. |
| same | TC-R1-05-06 (e) to (g) | The bad IDs stay. The codes stay. |
| same | TC-R1-05-06 (j) | The second template has the ID `1207000000000000098`: `duplicate_template`. |
| same | TC-R1-05-06 (k) | `registryWith('account_registered_sms', (t) => { t.dltTemplateId = OTP_ID; })`: `duplicate_dlt_template_id`. |
| same | TC-R1-05-06 (l) | The text `` `${VAR} and ${VAR} and ${VAR} is your OTP.` `` (3 places, 2 in `places`): `template_variable_mismatch`. |
| same | TC-R1-05-40 | `renderSms('otp_registration_sms', { code: '482913' }, END)` `toStrictEqual({ text: otpText('482913', '07/12/2026 15:40:00'), dltTemplateId: OTP_ID, header: 'WBPRBR', entityId: '1001000000000000001', unicode: false, registered: true })`. |
| same | TC-R1-05-43 | The test template gets `approvedName: 'TEST_BN'`, `registered: false`, `places: [{ from: 'variable', name: 'code' }]`; its ID `1007000000000000099` stays, the header is `WBPRBR`. The byte checks and `unicode` `true` stay. |
| same | TC-R1-05-44 | `template.header` and `message.header` are `WBPRBR`. The count of `{#var#}` is `template.places.length`. The render gets `END`. `variableValues` gives, for each place in order, the value of the variable, the fixed value, or `07/12/2026 15:40:00`. `message.unicode` is `false` for each code. The e-mail body is compared with a fixed table `EMAIL_TEXTS` of the test (7 e-mail codes: the 5 OTP e-mails of a public or login purpose, `account_registered_email`, `account_security_notice_email`), not with the SMS text. |
| same | TC-R1-06-01 | The check `It is valid for 10 minutes.` is for the 6 OTP e-mail templates only. The 5 OTP SMS templates have the text `TEXTS.WBPRB_OTP_VALIDATE`. `SMS_TEMPLATES` has length `14`. `ids.account_registered_sms` is `ACC_ID`, `ids.account_security_notice_sms` is `ALERT_ID`. |
| same | TC-R1-06-123 | No change of the code of the test: the SMS texts are equal for each TTL. Add `expect(templatesFor(300).sms).toStrictEqual(TEMPLATES.sms)`. |
| `packages/notify/test/application-edit.unit.test.ts` | P16 a | The count of templates with the ID of `otp_application_edit_sms` is `5`, and the ID is `OTP_ID`. `template.text` is `TEXTS.WBPRB_OTP_VALIDATE`. Each `renderSms` gets `END`; the rendered text is `otpText('482913', '07/12/2026 15:40:00')`. The 30 and 31 character checks stay. |
| same | P19 b (templates) | Header `WBPRBR`. `template.text` matches `/ WBPRB$/`. `new Set(ids).size` is `1`, and the ID is `SUB_ID`. |
| same | P19 b (rendered) | `unicode` is `false` for `application_edited_sms_bn`. The other checks stay. |
| same | P19 b (Bengali) | The list has only the `_bn` e-mail subject and text. The SMS text leaves the list. |
| `packages/notify/test/confirmation-templates.unit.test.ts` | TC-R1-17-49 (registry) | `SMS_CODES`: the 2 codes with `id: SUB_ID`, `text: TEXTS.WBPRB_APPLSUB`, `unicode: false`. The template `toEqual({ code, channel: 'sms', approvedName: 'WBPRB_APPLSUB', dltTemplateId: SUB_ID, registered: true, header: 'WBPRBR', text, places: [{ from: 'variable', name: 'applicationNo' }], variables: ['applicationNo'] })`. `others` has length `4`. The 2 IDs are equal. The e-mail checks stay. |
| same | TC-R1-17-49 (limits) | Header `WBPRBR`. The other checks stay (also the 30 Bengali characters as a value). |
| `packages/notify/test/contact-request-templates.unit.test.ts` | TC-R1-105-05 (registry) | Header `WBPRBR`. `otp_contact_request_sms` has `OTP_ID`; the 2 message codes have `ALERT_ID` and `registered` `false`. The count of templates with the same ID is `5` for the OTP code and `3` for each message code. |
| same | TC-R1-105-05 (code templates) | SMS: `renderSms('otp_contact_request_sms', { code: '482913' }, END).text` is `otpText('482913', '07/12/2026 15:40:00')`. E-mail: the present check with `about` stays. |
| same | TC-R1-105-05 (the warning) | E-mail: the 2 present checks stay. SMS: the text is `ALERT_REQ` and contains `contact the WBPRB helpdesk`. |
| same | TC-R1-105-05 (English only) | No change of the code: the SMS texts `ALERT_REQ` and `ALERT_DONE` pass. If it fails, stop. |
| `packages/notify/test/worker.test.ts` | TC-R1-05-18, lines 155 to 157 | The 3 messages have `OTP_ID`. Add: the rows of `notification_log`, as `[recipient_masked, template_code]` sorted, are `['98******01', 'otp_registration_sms']`, `['98******02', 'otp_registration_sms']`, `['98******04', 'otp_contact_change_sms']`. |
| same | TC-R1-05-60, line 184 | `dlt_template_id: OTP_ID`. Line 518 is data of a row: no change. |
| `packages/notify/test/processor-reference.unit.test.ts` | TC-R1-110-25 | The processor gets `now: () => new Date('2026-12-07T10:00:00.000Z')`. The SMS job gets `expiresAt: '2026-12-07T10:10:00.000Z'`. The assertions stay. |
| `packages/notify/test/fake-adapters.unit.test.ts` | `sms()` | The object gets `registered: true`. |
| `packages/notify/test/sms-relay.unit.test.ts` | `MESSAGE` | The object gets `registered: true`. The header checks with `WBPRBT` stay. |
| `packages/notify/test/cli-sms.unit.test.ts` | line 134 | The exact message gets `registered: true`. |
| `apps/otp/test/otp-delivery.test.ts` | `SMS_TEXT` | Remove it. |
| same | TC-R1-05-12 | `code` = `CODE_IN_TEXT.exec(sent.text)?.[1]`. `sent` `toStrictEqual({ to: '+919876500001', text: otpText(code, '07/12/2026 15:40:00'), dltTemplateId: OTP_ID, header: 'WBPRBR', entityId: '1001000000000000001', unicode: false, registered: true })`. |
| same | TC-R1-05-60 | `code` from `CODE_IN_TEXT`. `dlt_template_id: OTP_ID`. |
| same | TC-R1-05-65 (leak list, line 405) | Add `Your OTP for mobile verification` and `valid upto`. Keep ` is your OTP for`. |
| same | TC-R1-06-123 | SMS: `[otpText(code, end)]` with `code` from `CODE_IN_TEXT` and `end` `07/12/2026 15:35:00` for `300`, `07/12/2026 15:40:00` for `600`. E-mail: the present check with the minutes stays. |
| `apps/otp/test/otp-routes.test.ts` | leak list, line 91 | Add `Your OTP for mobile verification`. |
| `apps/worker/test/notification.test.ts` | TC-R1-06-123, line 238 | `w.fs.sent.map((m) => m.text)` equals `[otpText(code, <the Indian time of T0 + 300 s, as a fixed text>)]`, `code` from `CODE_IN_TEXT`. |
| `apps/worker/test/notification-sms-relay.test.ts` | `REGISTRY` | Remove it. `configure` and `startW` give no registry. |
| same | TC-R1-110-62 | The SMS job is `w.notifier.enqueue({ templateCode: 'account_security_notice_sms', channel: 'sms', recipient: NUMBER, variables: {}, purpose: 'account_security_notice' })` in place of `requestSms(w)`. `codes` has length `1` (the e-mail). The other assertions stay. |
| same | TC-R1-110-65 | Each `enqueue` gets `expiresAt: new Date(Date.now() + 600_000)`, or the clock of the world + 600 s when the worker has a test clock. |
| same | `expectNoLeak` | Add `Your OTP for mobile verification` and `valid upto`. Keep `is your OTP`. |
| `apps/worker/test/sms-log-adapter.test.ts` | `message()` | The object gets `registered: false`. |
| `apps/worker/test/documents.test.ts` | TC-R1-17-39 | `dltTemplateId: SUB_ID`, `header: 'WBPRBR'`, `unicode: false`, `text: subText('WC24000001')`. The e-mail checks stay. |
| same | TC-R1-17-48 (SMS) | `dltTemplateId` `SUB_ID`, `unicode` `false`, `text` `subText('WC24000002')`. The e-mail subject stays Bengali in this task (Task 3 changes it). |
| `apps/worker/test/documents-edit.test.ts` | TC-R1-22-49, lines 178 and 179 | `w.sms.sent[1]?.text` is `subText('WC24000001')`. |
| same | TC-R1-22-56 (leak list) | Add `successfully submitted`. Keep the 2 old values. |
| `apps/worker/test/documents-world.ts` | leak list, lines 69 to 71 | Add `successfully submitted`. |
| `apps/api/test/account-flows.ts`, `apps/api/test/registration-helpers.ts` | `REGISTERED_DLT_ID` | `1207166005430640863`. `SECURITY_DLT_ID` keeps its value (X1). Add `export const OTP_DLT_ID = '1207166005457296983'` and `export const PASSWORD_DLT_ID = '1207166005406234130'` to `account-flows.ts`. |
| `apps/api/test/contact-change.test.ts` | lines 45, 157, 183 | `CONTACT_OTP_DLT_ID` is `OTP_ID`. After each of the 2 checks, add: the job to that number in `await w.jobPayloads()` has `templateCode` `otp_contact_change_sms`. |
| same | line 1263 | `(await w.jobPayloads()).filter((p) => p.templateCode === 'otp_contact_change_sms' && p.recipient === '9876500003')` equals `[]`. |
| `apps/api/test/contact-request-complete.test.ts` | lines 60 and 98 | `CODE_DLT_ID` is `OTP_ID`. Add: `(await w.jobPayloads()).filter((p) => p.channel === 'sms').map((p) => p.templateCode)` equals `['otp_contact_request_sms']`. |
| `apps/api/test/e2e/account-flows.e2e.test.ts` | TC-R1-06-88, lines 48 and 135 | `REGISTRATION_OTP_DLT_ID` is `OTP_ID`. The sorted pairs are `['+919876500003', '1207166005430640863']`, then `['+919876500003', '1207166005457296983']` (the ACC_ID sorts first). |
| `apps/portal/e2e/account/contact-change.spec.ts` | `NOTICE`, lines 205 and 246 | `SMS_NOTICE = 'A change of your contact details'` for a message of the channel `sms`, `NOTICE` (the old words) for a message of the channel `email`. The lists of recipients stay. |
| `apps/portal/e2e/account/reset.spec.ts` | `NOTICE`, line 22 | `'A change of your contact details'` (Task 3 changes it again, X12). |

- [ ] **Step 8: Run the tests and see them pass**

  Run: `pnpm --filter @prb/notify test` (needs Docker), then `pnpm --filter ./apps/otp test`,
  `pnpm --filter ./apps/worker test`, `pnpm --filter @prb/documents test`,
  `pnpm --filter ./apps/api test`, `pnpm --filter @prb/repo-tests test`, then `pnpm typecheck`,
  `pnpm lint`, `pnpm format:check`

  Expected: PASS. TC-R1-110-73 of `packages/repo-tests` still passes (Task 4 changes it).

- [ ] **Step 9: Commit** `feat: the approved SMS texts, the end time of an OTP SMS and registered`

---

## Task 2: `check-sms-templates` and the warning line of the worker

**Files:**

- Create: `packages/notify/test/cli-check.unit.test.ts`
- Modify: `packages/notify/src/run-cli.ts`, `apps/worker/src/worker.ts`,
  `apps/worker/test/notification-sms-texts.test.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/run-cli.ts
export interface NotifyCliDeps {
  // ... the present fields
  templates?: TemplateRegistry; // tests: the registry of check-sms-templates. Default TEMPLATES
}
const CHECK_COMMAND = 'check-sms-templates';
const CHECK_USAGE = 'usage: check-sms-templates';
// 1 line: {"code":"otp_registration_sms","approvedText":"WBPRB_OTP_VALIDATE","dltTemplateId":"1207166005457296983","registered":true}
// apps/worker/src/worker.ts, in startNotification: 1 line
// logger.warn({ event: 'sms_templates_not_registered', templateCodes }, 'sms_templates_not_registered')
```

- [ ] **Step 1: Write the failing tests.** In `cli-check.unit.test.ts`, `run(args, env, deps)`
      calls `runNotifyCli` with an `audit` function and an `smsAdapter` that count their calls
      (as `cli-sms.unit.test.ts`).
  - `TC-R1-110-91 check-sms-templates prints each SMS template and gives 1`:
    `run(['check-sms-templates'], {})`. The code is `1`. `err` is `[]`. `out.map(JSON.parse)`
    `toStrictEqual` the 14 objects in the order of `TEMPLATES.sms`, each with exactly the keys
    `code`, `approvedText`, `dltTemplateId`, `registered`: `OTP_CODES` with `WBPRB_OTP_VALIDATE`,
    `OTP_ID`, `true`; `account_registered_sms` with `WBPRB_ACC_`, `ACC_ID`, `true`; `SUB_CODES`
    with `WBPRB_APPLSUB`, `SUB_ID`, `true`; `account_password_changed_sms` with `WBPRB_newpwd`,
    `PWD_ID`, `true`; `ALERT_CODES` with `WBPRB_ACC_ALERT`, `null`, `false`. No line contains
    `_email` or `1007`. The counts of the audit calls and the adapter calls are `0`.
  - `TC-R1-110-92 with each template registered the code is 0`: `deps.templates` = `TEMPLATES`
    with each ALERT template changed to `registered: true` and the ID `1207000000000000015`. The
    code is `0`; each line has `registered` `true` and a `dltTemplateId` of 19 digits. A second
    run gives the same lines.
  - `TC-R1-110-93 an argument is a usage error, and no line has a secret`: (a)
    `run(['check-sms-templates', '--to', '9876500001'], {})`: code `1`, `out` `[]`, `err`
    `['the arguments are not valid. usage: check-sms-templates']`. (b) `run(['check-sms-templates'],
{ CENTRAL_DATABASE_URL: 'postgres://prb_app:pw-unit@127.0.0.1:1/prb_central' })`: the result of
    TC-R1-110-91, and no line contains `pw-unit`. (c) `run(['send-test-sms'], {})` gives
    `option --to is missing. usage: send-test-sms --to <10 digit mobile number> --reason <text>`,
    and `run(['other'], {})` gives `unknown command. usage: send-test-email --to <address> --reason
<text>`.
  - In `apps/worker/test/notification-sms-texts.test.ts`:
    `TC-R1-110-95 the worker warns 1 time about the templates that are not registered`. (a)
    `w.configure(RELAY)`, start with `smsAdapter: adapter()`: `w.events('sms_templates_not_registered')`
    has length `1`; the line `toMatchObject({ level: 40, templateCodes: ALERT_CODES in the order of
the registry })`; `JSON.stringify` of the line contains no `otp_`, no `@` and no run of 10
    digits. Then `requestSms(w)` and `w.idle()`: 1 request, 1 row `sent`. (b) `w.configure({})`
    (`SMS_ADAPTER=fake`): 0 lines, and the OTP job gives 1 message in `w.fs.sent`. (c) `RELAY` and
    the registry of TC-R1-110-92 (`w.configure(RELAY, registry)`, and the option `templates`): 0
    lines, 1 request.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/notify exec vitest run test/cli-check.unit.test.ts`

  Expected: FAIL with `unknown command. usage: send-test-email --to <address> --reason <text>` in
  `err` and no line in `out`. TC-R1-110-95 (a) fails with 0 lines.

- [ ] **Step 3: Commit** `test(red): TC-R1-110-91, TC-R1-110-92, TC-R1-110-93, TC-R1-110-95`

- [ ] **Step 4: Write the code.**
  - `run-cli.ts`: in `runNotifyCli`, inside the `try` and before `parse(argv)`: with
    `const args = argv[0] === '--' ? argv.slice(1) : argv`, when `args[0] === CHECK_COMMAND`: if
    `args.length !== 1`, throw `new UsageError('the arguments are not valid', CHECK_USAGE)`. Else
    `const registry = deps.templates ?? TEMPLATES; validateTemplates(registry);` write 1
    `safe.out(JSON.stringify({ code, approvedText: template.approvedName, dltTemplateId:
template.registered ? template.dltTemplateId : null, registered: template.registered }))` for
    each SMS template, and return `unregisteredSmsCodes(registry).length === 0 ? 0 : 1`. This
    branch does not call `loadNotifyConfig`, `centralDatabaseUrl`, `createAdapters` or an audit
    function. Update the comment at the top of the file.
  - `apps/worker/src/worker.ts`, in `startNotification`, after the block of
    `notification_fake_senders_enabled`: when `config.notify.smsAdapter === 'relay'` and
    `unregisteredSmsCodes(context.templates)` is not empty, write the line of X7. The worker
    starts.

- [ ] **Step 5: Run the tests and see them pass**

  Run: `pnpm --filter @prb/notify test`, then `pnpm --filter ./apps/worker test`, then
  `pnpm --filter @prb/repo-tests test`, `pnpm typecheck`, `pnpm lint`

  Expected: PASS

- [ ] **Step 6: Commit** `feat: the command check-sms-templates and the worker warning`

---

## Task 3: The callers (T4, T8)

**Files:**

- Modify: `apps/api/src/account/password-reset/password-reset.service.ts`,
  `apps/api/src/account/password/password.service.ts`,
  `packages/documents/src/jobs/confirmation-job.ts`,
  `packages/documents/src/jobs/edit-notice-job.ts`, and the tests below
- `apps/api/src/account/contact-change/contact-change.service.ts` does not change.

**Interfaces:**

<!-- prettier-ignore -->
```ts
// password-reset.service.ts (afterReset) and password.service.ts (afterChange): the 1 notice
{ templateCode: 'account_password_changed_sms', channel: 'sms', recipient: account.mobile,
  variables: { registrationNumber: account.registrationNo }, purpose: 'account_security_notice' }

// packages/documents/src/jobs/confirmation-job.ts: the input loses `language`
export function confirmationMessagesOf(input: {
  driveCode: string; applicationId: string; applicationNo: string;
  driveName: string; // the English name of the drive
  mobile: string; email: string;
}): ConfirmationMessage[]; // codes application_complete_sms_en and application_complete_email_en
// runOnDrive: driveName: version.facts.names.en. insertAudited keeps `language` (X9).
// edit-notice-job.ts: editNoticeMessagesOf loses `language`; codes application_edited_sms_en and
// application_edited_email_en.
```

- [ ] **Step 1: Write the failing tests.** Use the helpers of each file for the steps.
  - `apps/api/test/password-reset.test.ts`:
    `TC-R1-110-96 a password reset sends the password text with the registration number`. A1 has
    the registration number `WBPRB26R0000001`. Do the reset with the OTP and a new password: `204`.
    The notice jobs (`(await w.jobPayloads()).filter((p) => !p.templateCode.startsWith('otp_'))`)
    are exactly 1: `toMatchObject({ templateCode: 'account_password_changed_sms', channel: 'sms',
recipient: '9876500001', variables: { registrationNumber: 'WBPRB26R0000001' } })`. After
    `w.idle()`, the messages with `dltTemplateId` `PWD_ID` are 1, with `text` `PWD_TEXT` and `to`
    `+919876500001`. No job has `account_security_notice_sms`. Send the same complete request
    again: it is refused (`422` `verification_invalid`), and the count of notice jobs stays `1`.
    The audit events with the action `account.password_reset` are 1. `JSON.stringify` of the jobs,
    the messages and the log text does not contain the new password.
  - `apps/api/test/password-change.test.ts`:
    `TC-R1-110-97 a password change sends the password text, and a refused change sends nothing`.
    (a) Correct: `204`, exactly 1 notice job as in TC-R1-110-96, 1 message `PWD_TEXT` with
    `PWD_ID`, 1 audit event `account.password_change`. (b) A wrong current password, and (c) no
    session (`401` `unauthorized`): 0 new notice jobs and 0 new audit events
    `account.password_change`.
  - `apps/api/test/contact-change.test.ts`:
    `TC-R1-110-98 a contact change keeps the security notice`. Change the mobile to `9876500003`:
    `204`; the jobs `account_security_notice_sms` are 2, to `9876500001` and `9876500003`, each
    with `variables` `{}`. Then change the e-mail address: `204`; 1 more job
    `account_security_notice_sms` to `9876500003` and 1 job `account_security_notice_email` to the
    old address. After `w.idle()`, each message with `ALERT_ID` has the text `ALERT_DONE`, which
    does not contain `9876500001`, `9876500003` or an `@`. No job has
    `account_password_changed_sms`.
  - `packages/documents/test/confirmation-job.test.ts`:
    `TC-R1-110-99 a Bengali candidate gets the English codes and the English drive name`. Seed
    A10 (language Bengali). `runConfirmation` gives `queued`.
    `notifier.inputs.map((i) => i.templateCode)` equals `['application_complete_sms_en',
'application_complete_email_en']`. `notifier.inputs[1].variables.driveName` is
    `driveNames().en` and does not match `/[\u0980-\u09FF]/`. With a renderer of `@prb/notify`:
    the SMS input renders to `subText(<the application number>)`, and the e-mail input renders to
    `Your application <number> for <English name> is complete. Log in to the WBPRB portal to
download the application form.`. The rows have the 2 `_en` codes. The 1 audit event
    `application.confirmation_queued` has `new_value.channels` with the 2 `_en` codes. A second run
    gives `exists` and no new input. Then a second application of a Bengali candidate with 2
    `application_message` rows of kind `confirmation` and the codes `application_complete_sms_bn`
    and `application_complete_email_bn` (insert them with the SQL helper of the world, with the
    columns that `insertMessages` writes): the run gives `exists`, the 2 rows are equal to the
    rows before the run, and the notifier has no new input.
  - `packages/documents/test/edit-jobs.test.ts`:
    `TC-R1-110-100 2 runs of the edit notice at the same time give 2 rows and 1 audit event`. The
    same candidate with 1 edit. `Promise.all` of 2 `runEditNotice` calls: the sorted statuses are
    `['exists', 'queued']`, or `['queued', 'queued']` is not permitted. The rows of kind `edit`
    are 2, with `application_edited_sms_en` and `application_edited_email_en`. The set of
    `jobId` of the notifier inputs has size `2` (the queue keeps 1 job for each ID), and each
    input has an `_en` code. The SMS input renders to `subText(<number>)`; the e-mail input
    renders to `Your application <number> was changed. Log in to the WBPRB portal to download the
new application form.`. The audit events `application.edit_notice_queued` are 1.
  - `apps/portal/e2e/account/reset.spec.ts`:
    `TC-R1-110-101 the code of the approved OTP text works, and each change sends its approved
text`. Use the steps of the present reset test and of the mobile change test of
    `contact-change.spec.ts` (move a shared helper to `support.ts` when necessary). Reset the
    password of A1 with the code that `CODE_PATTERN` finds in the SMS: the form accepts it. Then
    `world.messages()` has exactly 1 SMS to `+919876500001` whose text is
    `` `Your new password for the UID : ${registrationNo} is now active for West Bengal Police Recruitment Board. Thank you.` ``.
    Log in, change the mobile to `9876500021`: the SMS messages with the text `ALERT_DONE` after
    the change go to `['+919876500001', '+919876500021']`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter ./apps/api exec vitest run test/password-reset.test.ts
test/password-change.test.ts`, then `pnpm --filter @prb/documents exec vitest run
test/confirmation-job.test.ts test/edit-jobs.test.ts`

  Expected: FAIL. TC-R1-110-96 gets `templateCode` `account_security_notice_sms`; TC-R1-110-99
  gets `application_complete_sms_bn`. TC-R1-110-98 passes at once: it holds a behaviour that must
  stay; say so in the commit text.

- [ ] **Step 3: Commit** `test(red): TC-R1-110-96 to TC-R1-110-101`

- [ ] **Step 4: Write the code** as in "Interfaces". Update the comments of the 4 files that name
      the security notice or the language of a message.

- [ ] **Step 5: Change the existing tests** of this list.

<!-- prettier-ignore -->
| File | Test or place | New assertion |
| --- | --- | --- |
| `apps/api/test/password-reset.test.ts` | line 55 | Import or set `OTP_DLT_ID` and `PASSWORD_DLT_ID`; remove `SECURITY_DLT_ID` when no line uses it. |
| same | `codeAfter`, line 88 | `.filter((m) => m.to === to && m.dltTemplateId === OTP_DLT_ID)`. |
| same | lines 254 and 471 | `m.dltTemplateId === PASSWORD_DLT_ID`. The counts (`1`) and `to` stay. |
| `apps/api/test/password-change.test.ts` | lines 44 and 83 | `securityJobs` filters `p.templateCode === 'account_password_changed_sms'`. Its counts stay, also `0`, `3` and `4`. |
| same | lines 241, 402, 434 | `m.dltTemplateId === PASSWORD_DLT_ID`. The counts stay. |
| `apps/api/test/account-session.test.ts` | `codeAfter`, line 137 | `m.dltTemplateId === OTP_DLT_ID` in place of `!== SECURITY_DLT_ID`. |
| same | TC-R1-06-125, line 748 | `m.dltTemplateId === PASSWORD_DLT_ID` has length `2`. |
| `apps/api/test/login-trust-world.ts` | line 239 | `m.dltTemplateId === OTP_DLT_ID` in place of `!== SECURITY_DLT_ID`. |
| `apps/api/test/contact-change.test.ts` | lines 46, 432, 745, 1097 | No change: `SECURITY_DLT_ID` is ALERT_ID (X1), and the numbers and counts stay. If a count fails because a password notice left the list, stop and find the cause. |
| `apps/api/test/e2e/account-flows.e2e.test.ts` | TC-R1-06-89, line 166 | The messages with `PASSWORD_DLT_ID` go to `['+919876500003']`. The messages with `SECURITY_DLT_ID` go to `['+919876500003', '+919876500004']`. The total stays 3. |
| `packages/documents/test/confirmation-messages.unit.test.ts` | `messagesOf`, line 23 | Remove the line `language: person.language`. |
| same | TC-R1-17-51 (A10) | The 2 lists are `['application_complete_sms_en', 'application_complete_email_en']`. The other checks stay, also the cut of a name of 250 characters. |
| `packages/documents/test/confirmation-job.test.ts` | TC-R1-17-48 | The inputs and the rows have the 2 `_en` codes. `driveName` is byte-equal to `driveNames().en`. |
| `apps/worker/test/documents.test.ts` | TC-R1-17-48 (e-mail) | `w.email.sent[0]?.subject` is `WBPRB: application WC24000002 is complete`, and the text has the English drive name of the file and does not match `/[\u0980-\u09FF]/`. |
| `apps/portal/e2e/account/reset.spec.ts` | `NOTICE`, lines 22 and 169 | `'Your new password for the UID : '` and `' is now active'`: the SMS to `A1_SMS` contains the 2 parts and the registration number of the account between them. |

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter ./apps/api test`, `pnpm --filter @prb/documents test`,
  `pnpm --filter ./apps/worker test`, then
  `pnpm --filter ./apps/portal exec playwright test e2e/account/reset.spec.ts
e2e/account/contact-change.spec.ts`, then `pnpm typecheck`, `pnpm lint`, `pnpm format:check`

  Expected: PASS

- [ ] **Step 7: Commit** `feat: the password notice and the English confirmation use the approved texts`

---

## Task 4: The README and the repository test

**Files:**

- Create: `packages/repo-tests/src/sms-texts.test.ts`
- Modify: `packages/repo-tests/src/sms-relay.test.ts`, `README.md`

- [ ] **Step 1: Write the failing tests.**
  - `sms-texts.test.ts`: `TC-R1-110-102 the README has the SMS table and the deploy step, and the
sources have no test header`. Use `gitFiles`, `text` and `flatRows` as in `sms-relay.test.ts`
    (copy them). In the section `## OTP and notifications` of the README: for each of the 14 SMS
    codes, exactly 1 table row starts with `` | `<code>` `` and contains the name of its approved
    text and its ID (`OTP_ID`, `ACC_ID`, `SUB_ID` or `PWD_ID`), or `waits for approval` for the 3
    `ALERT_CODES`. The flat text contains `pnpm --filter @prb/notify cli check-sms-templates`,
    `exit code 1` and `sms_templates_not_registered`. The full README does not contain `WBPRBT`,
    `Do not use the relay for candidates before package 2`, or a match of `/1007[0-9]{15}/`. The
    files of `gitFiles('packages', 'apps')` whose path matches `/^(packages|apps)\/[^/]+\/src\//`
    (without `packages/repo-tests/`): none contains `WBPRBT`, and the set of all matches of
    `/1007[0-9]{15}/g` in them is `['1007000000000000015']`.
  - `sms-relay.test.ts`, TC-R1-110-73: in the list `missing`, replace
    `Do not use the relay for candidates before package 2` with
    `pnpm --filter @prb/notify cli check-sms-templates`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/sms-texts.test.ts src/sms-relay.test.ts`

  Expected: FAIL. The README has `WBPRBT` and no row for `account_password_changed_sms`.

- [ ] **Step 3: Commit** `test(red): TC-R1-110-102, TC-R1-110-73`

- [ ] **Step 4: Change the README** (T7 (c), T11). Search the README for `WBPRBT`, `1007`,
      `package 2`, `minutes`, `_bn` and `fake` in the notification parts, and correct each sentence
      that is now false. At least:
  - `### DLT values` (near line 1427): the header is `WBPRBR`; the texts and IDs are the approved
    texts; the table of the 14 codes (code, approved text name, DLT template ID or
    `waits for approval`, the values in order); the OTP SMS gives the end time of the code in
    Indian time (`dd/MM/yyyy HH:mm:ss`), and only the OTP e-mails give the minutes of
    `OTP_TTL_SECONDS`; the SMS texts are in English only, and a `_bn` SMS code is only for a job of
    the queue. Remove the sentences about fake values and about new texts for a new
    `OTP_TTL_SECONDS`.
  - `#### SMS relay`, "The guard" (near line 1338): the adapter refuses a message with
    `registered: false` or another header than `WBPRBR`, with `sms_template_not_registered`, no
    request and no retry. Today these are the 3 WBPRB_ACC_ALERT codes: the candidate gets the
    e-mail, and the SMS has 1 row `failed`. Add the deploy step in this part: run
    `pnpm --filter @prb/notify cli check-sms-templates` before a deploy; it needs no setting; exit
    code 1 means that a template is not registered, and the lines show which one. Add the log line
    `sms_templates_not_registered` (warn, `templateCodes`) to the table of log lines.
  - Near line 1266: remove "Until package 2 of R1-110, the relay adapter sends no portal SMS".
  - Near line 1659: the OTP e-mails give the minutes; the OTP SMS gives the end time.
  - The table near line 1962: `account_registered_sms` with `ACC_ID`; a new row
    `account_password_changed_sms` with `PWD_ID` (after a password reset or a password change of a
    candidate, with `registrationNumber`); `account_security_notice_sms` with `waits for approval`
    (after a change of the mobile number or the e-mail address). Remove "The DLT template IDs are
    **fake**".
  - Near line 2643: the confirmation uses `application_complete_sms_en` and
    `application_complete_email_en` for each language.
  - The table near line 3988 (R1-105): `otp_contact_request_sms` with `OTP_ID`; the 2 `_sms_en`
    rows with `waits for approval`. Remove the sentence about placeholders and the DLT
    registration before production; say that the warning and the final SMS do not go out through
    the relay until WBPRB_ACC_ALERT has its ID.
  - `ROADMAP.md`: no change. The row keeps the state `review`.

- [ ] **Step 5: Run the tests and see them pass**

  Run: `pnpm --filter @prb/repo-tests test`, then `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`, then `pnpm test`

  Expected: PASS

- [ ] **Step 6: Commit** `docs: the approved SMS texts and the deploy check in the README`

---

## Existing tests that change (index)

The exact assertions are in Task 1 Step 7, Task 3 Step 5 and Task 4 Step 1.

<!-- prettier-ignore -->
| File | Task |
| --- | --- |
| `packages/notify/test/templates.unit.test.ts` | 1 |
| `packages/notify/test/application-edit.unit.test.ts` | 1 |
| `packages/notify/test/confirmation-templates.unit.test.ts` | 1 |
| `packages/notify/test/contact-request-templates.unit.test.ts` | 1 |
| `packages/notify/test/worker.test.ts` | 1 |
| `packages/notify/test/processor-reference.unit.test.ts` | 1 |
| `packages/notify/test/fake-adapters.unit.test.ts`, `sms-relay.unit.test.ts`, `cli-sms.unit.test.ts` | 1 |
| `apps/otp/test/otp-delivery.test.ts`, `apps/otp/test/otp-routes.test.ts` | 1 |
| `apps/worker/test/notification.test.ts`, `notification-sms-relay.test.ts`, `sms-log-adapter.test.ts` | 1 |
| `apps/worker/test/documents.test.ts` | 1 (SMS), 3 (e-mail) |
| `apps/worker/test/documents-edit.test.ts`, `documents-world.ts` | 1 |
| `apps/api/test/account-flows.ts`, `registration-helpers.ts` | 1 |
| `apps/api/test/contact-change.test.ts`, `contact-request-complete.test.ts` | 1 |
| `apps/api/test/e2e/account-flows.e2e.test.ts` | 1 (TC-R1-06-88), 3 (TC-R1-06-89) |
| `apps/api/test/password-reset.test.ts`, `password-change.test.ts`, `account-session.test.ts`, `login-trust-world.ts` | 3 |
| `packages/documents/test/confirmation-messages.unit.test.ts`, `confirmation-job.test.ts` | 3 |
| `apps/portal/e2e/account/contact-change.spec.ts` | 1 |
| `apps/portal/e2e/account/reset.spec.ts` | 1, 3 |
| `packages/repo-tests/src/sms-relay.test.ts` | 4 |

Read and found good with no change: `packages/db/test/notification-log.test.ts`,
`packages/notify/test/cli-sms.test.ts`, `notifier.unit.test.ts`, `job-crypto.unit.test.ts`,
`otp-service.test.ts`, `pair-service.test.ts`, `packages/documents/test/edit-jobs.test.ts` (present
tests), `apps/otp/test/otp-request.test.ts` and `apps/worker/test/notification.test.ts` lines 16 to
39 (a template with no ID still gives `template_without_dlt_id`, X3),
`apps/worker/test/notification-smtp.test.ts` and `notification-zeptomail.test.ts` (e-mail texts),
`apps/api/test/registration-complete.test.ts` (it uses `REGISTERED_DLT_ID` of the helper),
`apps/api/test/telemetry/job-trace.test.ts` (its OTP job has `expiresAt`),
`apps/api/test/contact-request-*.test.ts` except `contact-request-complete.test.ts`. Each test that
finds a code uses `/\b([0-9]{6})\b/`: it finds the code in the OTP text and nothing in the end
time, a registration number or an application number.

## Design conflicts

None.

## Open points

1. **The R1-105 warning SMS loses its instruction.** The present SMS says `log in and select "This
was not me"`. WBPRB_ACC_ALERT has no such words, so the SMS part of TC-R1-105-05 ("the warning
   says what to do") changes to `contact the WBPRB helpdesk` only. The e-mail keeps the
   instruction. The brief does not say this.
2. **The OTP SMS does not say what the code is for.** The present 5 OTP SMS texts name the purpose
   (Legacy 5.5); WBPRB_OTP_VALIDATE says only "mobile verification". The SMS part of TC-R1-105-05
   ("the 2 code templates say what the code is for") changes to the exact approved text.
3. **Closed by the lead (X10):** the `_bn` e-mail codes give the English text too.
4. **A password notice job of the queue at the deploy** has the code `account_security_notice_sms`.
   After the deploy it gets the text "A change of your contact details ... was completed", and
   with the relay it fails with `sms_template_not_registered`. The brief speaks only of OTP jobs.
5. **`language` of the confirmation** stays the language of the candidate in the audit value and in
   the log line (X9). The brief does not say.
6. **The purpose of the password notice** stays `account_security_notice` (X8).
7. **A fixed value is not compared** in the shared-ID rule (TC-R1-110-85 (d)): 2 codes can send
   different fixed values with 1 ID. This is the design of T1.
8. **The test-case file says "the IDs from `90` are free"**, but its cases are TC-R1-110-77 to
   -102. The plan uses the IDs of the tables.
9. **TC-R1-110-100** is in `packages/documents` with the test notifier: "2 jobs in the queue, not
   4" is shown as 2 different job IDs. The real queue with the same IDs is in TC-R1-22-49.
10. **TC-R1-110-98 passes before the code of Task 3.** It holds a behaviour that must stay.
11. **The portal spec `reset.spec.ts` changes 2 times** (X12), and
    `apps/worker/test/documents.test.ts` TC-R1-17-48 changes in Task 1 (SMS) and Task 3 (e-mail).
12. **The planner had no shell.** The tests were read, not run. The line numbers are those of the
    branch on 2026-12-23. Run `pnpm exec prettier --check` on this file.
13. The owner questions 1 to 5 of the brief stay open. No test can close them.
