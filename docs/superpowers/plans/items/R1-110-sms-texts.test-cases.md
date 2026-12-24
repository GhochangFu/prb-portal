# R1-110 Real senders: test cases of package 2 (approved SMS texts)

**This file covers package 2 only.** The cases of package 1 are in
[R1-110-real-senders.test-cases.md](R1-110-real-senders.test-cases.md) and the cases of package 3 are
in [R1-110-sms-relay.test-cases.md](R1-110-sms-relay.test-cases.md). The IDs continue after package 3.
The build plan names no test case for R1-110, so this file also uses the IDs from `90`.

Roadmap item: R1-110. Design: §14 (audit log), §16 (security), §17 (a change of provider is a
configuration change) and §18 (notifications). This file is written in ASD-STE100 Simplified Technical
English.

## Sources

- **Brief:** `R1-110-sms-texts.brief.md`. It wins. **T1 to T11** are its lead decisions.
- **Legacy 5.5:** `docs/discovery/00-summary.md` §5 point 5, a code goes to a wrong place, fixed codes.
- **O5:** owner decision, a message has no audit row.

## Values for all cases

- **TEXTS:** the 5 texts of the Brief, copied into the test as fixed texts. The test does not take them from the product code.
- **OTP_ID** `1207166005457296983`, **ACC_ID** `1207166005430640863`, **SUB_ID** `1207166005441553170`,
  **PWD_ID** `1207166005406234130`. **ALERT_ID:** the 1 placeholder ID, `1007` and 15 digits.
- **ALERT codes:** `account_security_notice_sms`, `contact_request_warning_sms_en`, `contact_request_done_sms_en`.
- **OTP_TEXT(code, end):** `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is <code> valid upto <end>. Please do not share it with anyone. WBPRBR`.
- **SUB_TEXT(no):** `Your Application form Sl.No - <no> is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`.
- **PWD_TEXT:** `Your new password for the UID : WBPRB26R0000001 is now active for West Bengal Police Recruitment Board. Thank you.`
- **ALERT_DONE:** `A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB`. **ALERT_REQ:** the same with `requested` for `completed`.
- **STUB, GOOD, ADAPTER, No leak:** as in the test cases of package 3. **WORKER:** the worker of `apps/worker` with
  ADAPTER, the memory e-mail adapter, `NOTIFY_ATTEMPTS=4`, and the present registry (no option `templates`).
- **A1:** the account of the test, mobile `9876500001`, e-mail `a1@example.test`, registration number `WBPRB26R0000001`.
- No case calls a real provider.

## Test cases: texts and values

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-77 | Brief "exactly the approved text"; T1, T4, T5 | unit | The present registry. `code` `482913`, end time `2026-12-07T10:10:00.000Z`, `registrationNumber` `WBPRB26R0000001`, `applicationNo` `WC24000001` | Render each of the 14 SMS codes with exactly the variables of its caller. | The 5 codes `otp_<purpose>_sms`: OTP_TEXT(`482913`, `07/12/2026 15:40:00`), OTP_ID. `account_registered_sms`: `Your account creation is successful. UID: WBPRB26R0000001, PWD: as chosen by you for West Bengal Police Recruitment Board. Thank you.`, ACC_ID. The 4 codes `application_complete_sms_en`, `_bn`, `application_edited_sms_en`, `_bn`: SUB_TEXT(`WC24000001`), SUB_ID. `account_password_changed_sms`: PWD_TEXT, PWD_ID. `account_security_notice_sms` and `contact_request_done_sms_en`: ALERT_DONE, ALERT_ID. `contact_request_warning_sms_en`: ALERT_REQ, ALERT_ID. The header is `WBPRBR` and `unicode` is `false` for each one. `registered` is `false` for the 3 ALERT codes and `true` for the other 11. The registry has no other SMS code. |
| TC-R1-110-78 | T2 "Indian time, `dd/MM/yyyy HH:mm:ss`" | unit | `expiresAt` (a) `2026-12-07T18:29:59.000Z`; (b) `2026-12-07T18:30:00.000Z`; (c) `2026-12-31T18:30:05.000Z`; (d) `2026-12-07T10:10:09.999Z`; (e) `2028-02-28T18:30:00.000Z`. Process time zone `UTC` and `America/New_York` | Render `otp_registration_sms`. | (a) `07/12/2026 23:59:59`. (b) `08/12/2026 00:00:00`, not `24:00:00`. (c) `01/01/2027 00:00:05`. (d) `07/12/2026 15:40:09`. (e) `29/02/2028 00:00:00`. The same result in the 2 time zones. |
| TC-R1-110-79 | T2 "no `expiresAt` is a permanent error, with no send" | unit | The processor with the fake SMS adapter. A job `otp_registration_sms` with `expiresAt` `null` and 4 attempts. Then the same job as `otp_registration_email` | Process each job. | SMS: a permanent error (no retry), 0 sends, 1 row `failed` with `attempts` 1. No text of the error or the log has `482913` or `9876500001`. E-mail: sent, as today. |
| TC-R1-110-80 | T3 "1 to 30 characters applies to each value"; Brief "at most 30" | unit | `applicationNo` with (a) 1 character; (b) 30 characters; (c) 31 characters; (d) `''`; (e) `WC24` and a line break; (f) not given. (g) `registrationNumber` of 30 and of 31 characters for `account_registered_sms` and `account_password_changed_sms` | Render the code. | (a), (b) and 30 characters in (g): the exact text with the full value. (c), (d), (e) and 31 characters: `invalid_template_variable`. (f) `missing_template_variable`. No cut text comes out. |
| TC-R1-110-81 | T3 "a fixed value of the template"; "`variables` stays the list of the caller" | unit | (a) The registry list. (b) `account_security_notice_sms` with `{}`. (c) The same with 1 variable more. (d) `otp_registration_sms` with `code` and 1 variable more for the end time. (e) A test registry with a fixed value of 30, 31 and 0 characters | (a) Read `variables`. (b) to (d) Call `checkTemplateUse`. (e) Create the registry. | (a) OTP codes `['code']`; `account_registered_sms` and `account_password_changed_sms` `['registrationNumber']`; the 4 application codes `['applicationNo']`; the 3 ALERT codes `[]`. (b) No error. (c), (d) `unknown_template_variable`. (e) 30 is accepted; 31 and 0 are refused before a message can go out. |
| TC-R1-110-82 | T8 "`_bn` codes give the English text"; Brief "English only", "No message has a password"; T4 "The e-mail texts do not change" | unit | The present registry | Render each SMS and each e-mail code. | No SMS text has a Bengali character or a link. No template has a variable for a password. The e-mail subjects and bodies are the same as before the package, with `It is valid for 10 minutes.` in the OTP e-mails, and the 2 `_bn` e-mail codes, still in the registry, have the subject and the text of their `_en` code. |
| TC-R1-110-83 | T2 "comes from `expiresAt` of the job" | unit | `templatesFor(300)` and `templatesFor(600)`. 1 end time | Render the 5 OTP SMS codes and the OTP e-mail codes with each registry. | The SMS texts are the same for the 2 registries. The e-mail texts have `5 minutes` and `10 minutes`. |

## Test cases: the registry check

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-84 | T6 "refuses" | unit | A test registry with 1 SMS template: (a) `registered: true`, ID `1007000000000000099`; (b) `registered: false`, ID OTP_ID; (c) `registered: true`, OTP_ID; (d) `registered: false`, `1007000000000000099`; (e) `registered: true`, ID of 18 digits | Validate it. | (a), (b) A `ConfigError` or template error at the start, which names the template code. (c), (d) No error. (e) `invalid_dlt_template_id`, as today. |
| TC-R1-110-85 | T6 "The same DLT ID is permitted ... only when the header, the text and `registered` are the same" | unit | 2 codes with the ID OTP_ID and (a) the same header, text and `registered`; (b) 1 other character in the text; (c) the header `WBPRBX` for one; (d) the same text with other fixed values. Then (e) 2 codes with ALERT_ID and 1 with `registered: true` | Validate it. | (a), (d) No error. (b), (c) `duplicate_dlt_template_id`. (e) Refused. The present registry has no error, with 5 codes on OTP_ID, 4 on SUB_ID and 3 on ALERT_ID. |

## Test cases: not registered

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-86 | T5 "refuses such a message before a request ... also when the header is `WBPRBR`" | unit | ADAPTER, STUB with GOOD. A message ALERT_DONE with (a) `registered: false`, header `WBPRBR`; (b) `registered: true`, header `WBPRBT`; (c) `registered: true`, header `WBPRBR` | Send it. | (a), (b) `PermanentSendError` with the code `sms_template_not_registered`, 0 requests, no leak. (c) 1 request. |
| TC-R1-110-87 | T5 "`fake` sends it" | unit | The fake SMS adapter. The message (a) of TC-R1-110-86 | Send it. | Accepted. `sent` has 1 message with the same text and `registered` `false`. |
| TC-R1-110-88 | T5 "The action does not fail, the e-mail goes out, 1 row `failed`"; design §14, O5 | integration | WORKER, STUB with GOOD | Add the jobs of an e-mail address change of A1: `account_security_notice_sms` to `9876500001` and `account_security_notice_email` to `a1@example.test`. Then 1 job `otp_registration_sms`. | The 2 notice jobs are accepted by the notifier. The stub got only the request of the OTP. The SMS notice has exactly 1 row: `failed`, `provider` `relay`, `attempts` 1, `error_code` `sms_template_not_registered`, `dlt_template_id` ALERT_ID, `provider_message_id` null. No line `notification_retry`. The e-mail has 1 row `sent`, the OTP has 1 row `sent`. No new `audit_event` row. No leak in the rows and the log. |

## Test cases: jobs of the queue at the deploy

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-89 | T2 "an OTP job of the queue at the deploy works" | integration | WORKER, STUB with GOOD. A job in the form of today: `otp_registration_sms`, variables only `{ code: '482913' }`, `purpose` `registration`, `expiresAt` = the clock + 600 s, added before the worker starts | Start the worker. | 1 request: `senderId` `WBPRBR#1207166005457296983#implicit`, `message` = OTP_TEXT(`482913`, the Indian time of `expiresAt`). 1 row `sent` with OTP_ID. A second job with `expiresAt` 1 s before the clock gives 0 requests and 1 row `expired`, as today. |
| TC-R1-110-90 | T8 "only for jobs of the queue, and give the English text" | integration | WORKER, STUB with GOOD. Jobs `application_complete_sms_bn` and `application_edited_sms_bn` with `applicationNo` `WC24000001`, added before the worker starts | Start the worker. | 2 requests, each with `message` = SUB_TEXT(`WC24000001`) and SUB_ID. 2 rows `sent`; `template_code` stays the `_bn` code. The same for the 2 `_bn` e-mail codes: the English subject and text. |

## Test cases: command and worker warning

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-91 | T7 (a) | unit | An empty environment (no setting). The present registry | Run `check-sms-templates`. | Exit code 1. Exactly 14 JSON lines, 1 for each SMS code, each with the code, the name of the approved text, the DLT ID and `registered`. The 5 OTP codes have `WBPRB_OTP_VALIDATE` and OTP_ID. The 3 ALERT codes have `WBPRB_ACC_ALERT`, the ID `null` (not the placeholder) and `registered` `false`. No e-mail code. No database or network connection. |
| TC-R1-110-92 | T7 (a) "else 0" | unit | A test registry with each template `registered: true` | Run `check-sms-templates`. | Exit code 0, each line has `registered` `true` and a DLT ID. A second run gives the same lines. |
| TC-R1-110-93 | T7 (a); design §16 | unit | The command (a) with the option `--to 9876500001`; (b) with an environment that has a password in `CENTRAL_DATABASE_URL` | Run it. | (a) Exit code 1 and 1 usage line without the value, no template line. (b) The result of TC-R1-110-91. The output does not have the password. The usage lines of the present commands do not change. |
| TC-R1-110-94 | T9 | unit | `send-test-sms` with a fake audit function and an injected adapter | Run it with `--to 9876500001 --reason "R1-110 staging check"`. | The message has the text OTP_TEXT(`TEST`, `TEST`), OTP_ID, the header `WBPRBR` and `registered` `true`. The text and the ID are the same values as in the registry. |
| TC-R1-110-95 | T7 (b) | integration | The worker of `apps/worker` with (a) `SMS_ADAPTER=relay`; (b) `SMS_ADAPTER=fake`; (c) `relay` and a registry with each template `registered: true` | Start it, then add 1 job `otp_registration_sms`. | (a) Exactly 1 line of level `warn` with the 3 ALERT codes and no other code, no address and no number. The worker starts and sends the job. (b), (c) No such line, and the job is sent. |

## Test cases: the callers

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-96 | T4 "A password reset ... of a candidate"; Legacy 5.5 | integration | A1, the candidate API and the worker with the fake adapters | Do a password reset with the OTP and a new password. Then send the same complete request again. | First answer 204. Exactly 1 notice job: `account_password_changed_sms`, variables `{ registrationNumber: 'WBPRB26R0000001' }`, to the mobile of the account. The SMS is PWD_TEXT with PWD_ID. No job `account_security_notice_sms`. The second request is refused and adds no job. 1 `audit_event` row `account.password_reset`. No job, message or log line has the new password. |
| TC-R1-110-97 | T4 "a password change of a candidate"; design §16 | integration | As TC-R1-110-96, with a session of A1 | Change the password: (a) correct; (b) with a wrong current password; (c) with no session. | (a) 204, exactly 1 notice job as in TC-R1-110-96 and the SMS PWD_TEXT, 1 `audit_event` row `account.password_change`. (b) and (c) (401 `unauthorized`): 0 notice jobs, 0 new audit rows of the change. |
| TC-R1-110-98 | T4 "A contact change keeps `account_security_notice_sms`" | integration | A1 with a session. New mobile `9876500003`; then a new e-mail address | Change the mobile number. Then change the e-mail address. | 204 for each. The mobile change gives 2 jobs `account_security_notice_sms`, to `9876500001` and `9876500003`; the e-mail change gives 1, to the mobile, and 1 `account_security_notice_email` to the old address. Each SMS job has the variables `{}` and the text ALERT_DONE. No SMS has the old or the new value. No job `account_password_changed_sms`. |
| TC-R1-110-99 | T8 "`_en` codes for each language, SMS and e-mail, and the English drive name"; "Rows that exist do not change" | integration | A complete application of a candidate with the language Bengali, name `অনন্যা মণ্ডল`, a drive with a Bengali name and an English name. A second such application, which has the 2 rows with the `_bn` codes from before | Run the confirmation job for each. | First: `queued`, 2 rows `application_complete_sms_en` and `application_complete_email_en`. The SMS is SUB_TEXT with the number. The e-mail is the English text with the English drive name and no Bengali drive name. 1 audit event `application.confirmation_queued` with the `_en` codes. A second run gives `exists` and no job. Second application: `exists`, the 2 `_bn` rows do not change, 0 jobs. |
| TC-R1-110-100 | T8; as TC-R1-110-99 for the edit notice; 2 requests at the same time | integration | The same candidate with 1 edit of the application | Run the edit-notice job 2 times at the same time. | 2 rows of kind `edit` with `application_edited_sms_en` and `application_edited_email_en`, 2 jobs in the queue, not 4. The SMS is SUB_TEXT, the e-mail is the English text. 1 audit event `application.edit_notice_queued`. |

## Test cases: browser and documents

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-101 | T2, T4 | e2e | The portal with the fake adapters and A1 (`account/reset.spec.ts`, `account/contact-change.spec.ts`) | Reset the password in the browser with the code of the SMS. Then change the mobile number. | The code of the OTP SMS works in the form. The reset gives 1 SMS PWD_TEXT with the number of the account. The change gives 1 SMS ALERT_DONE to the old and 1 to the new number. |
| TC-R1-110-102 | T7 (c), T10, T11 | unit | `README.md`, and the source files of `packages/*/src` and `apps/*/src` | Read them. | The README has a table with each of the 14 SMS codes, its approved text name and its ID or "waits for approval", the deploy step `check-sms-templates` with the meaning of exit code 1, and the warning line of the worker. It does not have `WBPRBT`, `Do not use the relay for candidates before package 2`, or an ID with the prefix `1007` as the ID of a registered text. The source files have no `WBPRBT` and only 1 different ID with the prefix `1007`. |

## Existing tests that change

Change only the text, ID, header or code. Keep each other assertion. A test that is not in this list
passes with no change; if it fails, stop and look for the cause.

**Rule for notices with a shared ID:** OTP_ID has 5 codes, SUB_ID 4 and ALERT_ID 3. Where a test must know
which code sent a message, use `templateCode` of `jobPayloads()` or `template_code` of `notification_log`
together with the number. A filter by ID is good only to separate the texts.

### packages

<!-- prettier-ignore -->
| File | Test or place | New assertion |
| --- | --- | --- |
| `packages/notify/test/templates.unit.test.ts` | `SMS_TEXTS`, `SMS_IDS`, `CANDIDATE_RESET_SMS` | The new texts and IDs, and the row `account_password_changed_sms`. |
| same | TC-R1-05-06 | The same refusals. The case of the same ID uses 2 codes with different texts (`duplicate_dlt_template_id`). The case of the same code uses an ID with the prefix `1207`, so that only 1 rule fails. The mismatch case uses a text with a wrong number of places. |
| same | TC-R1-05-40 | OTP_TEXT with the end time, OTP_ID, `WBPRBR`, `registered` `true`. |
| same | TC-R1-05-43 | The test template gets `registered` and an ID that agrees with it. The bytes and `unicode` `true` for a Bengali text stay. |
| same | TC-R1-05-44 | Header `WBPRBR`; the number of places = the values (variable, fixed, end time); `unicode` `false` for each present SMS. The e-mail text has its own fixed expected text. |
| same | TC-R1-06-01, TC-R1-06-123 | 14 SMS codes, ACC_ID and ALERT_ID. The minutes only in the e-mails; the SMS is the same for each TTL. |
| `packages/notify/test/application-edit.unit.test.ts` | P16 a | OTP_ID, shared by the 5 OTP codes; OTP_TEXT with the end time. The e-mail keeps the minutes. |
| same | P19 b | `WBPRBR`; the SMS ends with ` WBPRB`; 1 ID for the `_en` and `_bn` code; `unicode` `false` for `_bn`. The Bengali check stays for the `_bn` e-mail. |
| `packages/notify/test/confirmation-templates.unit.test.ts` | TC-R1-17-49 | SUB_ID, SUB_TEXT, `WBPRBR`, `unicode` `false` for the 2 codes. The e-mail texts do not change. |
| `packages/notify/test/contact-request-templates.unit.test.ts` | TC-R1-105-05 | `WBPRBR`; the SMS code text is OTP_TEXT; the warning is ALERT_REQ; the IDs are shared only as in T1. The words of the old texts stay for the e-mails. |
| `packages/notify/test/worker.test.ts` | lines 155 to 157, 184 | OTP_ID for the 3 messages, and `template_code` of the row to know the purpose. |
| `packages/notify/test/processor-reference.unit.test.ts` | TC-R1-110-25 | The SMS job gets an `expiresAt` in the future of its clock (T2). The assertions stay. |
| `packages/notify/test/fake-adapters.unit.test.ts`, `packages/notify/test/sms-relay.unit.test.ts` | the message object | `registered: true`. The assertions stay, also the header check with `WBPRBT`. |
| `packages/notify/test/cli-sms.unit.test.ts` | the exact message (near line 137) | The same message with `registered: true`. |
| `packages/documents/test/confirmation-messages.unit.test.ts` | TC-R1-17-51 | The `_en` codes and the English drive name for the Bengali candidate. |
| `packages/documents/test/confirmation-job.test.ts` | TC-R1-17-48 | The same, in the rows and the audit value. |
| `packages/repo-tests/src/sms-relay.test.ts` | TC-R1-110-73 | In place of the rule "before package 2": the README has the deploy step `check-sms-templates`. |

### apps

<!-- prettier-ignore -->
| File | Test or place | New assertion |
| --- | --- | --- |
| `apps/otp/test/otp-delivery.test.ts` | TC-R1-05-12 | OTP_TEXT(code, `07/12/2026 15:40:00`), OTP_ID, `WBPRBR`, `registered` `true`. |
| same | TC-R1-05-60, TC-R1-05-65 | OTP_ID in the row. The code comes from the pattern of 6 digits, not from the first 6 characters. The leak list gets `Your OTP for mobile verification` and keeps the old words. |
| same | TC-R1-06-123 | SMS: end time `15:35:00` for 300 s and `15:40:00` for 600 s. E-mail: the minutes stay. |
| `apps/otp/test/otp-routes.test.ts` | leak list, line 94 | Add `Your OTP for mobile verification`. |
| `apps/worker/test/notification.test.ts` | TC-R1-06-123, near line 238 | The end time of the job in place of the minutes. |
| `apps/worker/test/notification-sms-relay.test.ts` | the test registry; TC-R1-110-62; TC-R1-110-65; leak list | The present registry is good for the sends. TC-62 uses `account_security_notice_sms`, because the present OTP is now registered; its result does not change. TC-65 gives an `expiresAt`. The leak list gets the approved words. |
| `apps/worker/test/sms-log-adapter.test.ts` | the message object | `registered` is added. |
| `apps/worker/test/documents.test.ts` | TC-R1-17-39, TC-R1-17-48 | SUB_ID, `WBPRBR`, SUB_TEXT. The Bengali candidate gets the English SMS (`unicode` `false`) and the English e-mail. |
| `apps/worker/test/documents-edit.test.ts` | TC-R1-22-49 (line 179), TC-R1-22-56 | SMS: SUB_TEXT. E-mail: `was changed` stays. The leak list gets `successfully submitted`. |
| `apps/worker/test/documents-world.ts` | leak list, lines 69 to 71 | Add `successfully submitted`. |
| `apps/api/test/account-flows.ts`, `apps/api/test/registration-helpers.ts` | the ID constants | `REGISTERED_DLT_ID` = ACC_ID, `SECURITY_DLT_ID` = ALERT_ID, new constants for PWD_ID and OTP_ID. |
| `apps/api/test/account-session.test.ts`, `apps/api/test/login-trust-world.ts` | lines 137 and 239 (find the code) | Keep messages **with** OTP_ID, not messages without `SECURITY_DLT_ID`. |
| `apps/api/test/account-session.test.ts` | TC-R1-06-125, line 748 | 2 notices with PWD_ID (the reset and the change). |
| `apps/api/test/password-reset.test.ts` | lines 55, 88, 254, 471 | Line 88: keep messages with OTP_ID. The notices have PWD_ID; the counts stay. |
| `apps/api/test/password-change.test.ts` | lines 44, 83, 241, 402, 434 | The code `account_password_changed_sms` and PWD_ID; the counts stay, also 0, 3 and 4 jobs. |
| `apps/api/test/contact-change.test.ts` | lines 45, 157, 183, 1263 | OTP_ID, and `templateCode` `otp_contact_change_sms` in the job. |
| same | lines 46, 432, 745, 1097 | ALERT_ID; the numbers and counts stay. |
| `apps/api/test/contact-request-complete.test.ts` | lines 60 and 98 | OTP_ID, and `templateCode` `otp_contact_request_sms` in the job. |
| `apps/api/test/e2e/account-flows.e2e.test.ts` | TC-R1-06-88, line 48 | OTP_ID and ACC_ID. |
| same | TC-R1-06-89, line 166 | 1 message with PWD_ID to `+919876500003`, and 2 with ALERT_ID, to `+919876500003` and `+919876500004`. The total stays 3. |
| `apps/portal/e2e/account/contact-change.spec.ts` | `NOTICE`, lines 16, 205, 246 | SMS: ALERT_DONE. E-mail: the old words. |
| `apps/portal/e2e/account/reset.spec.ts` | `NOTICE`, lines 22, 169 | `Your new password for the UID : <registration number> is now active`. |

Read and found good with no change: `packages/db/test/notification-log.test.ts` (the ID is only data of
the row), `packages/notify/test/cli-sms.test.ts`, `packages/documents/test/edit-jobs.test.ts`,
`apps/api/test/contact-request-create-notices.test.ts`, `apps/api/test/contact-request-after.test.ts`,
`apps/api/test/contact-request-complete-codes.test.ts`. The pattern of a code (6 digits between word
borders) finds the code in OTP_TEXT and finds nothing in the end time, a registration number or an application number.

## Points for the planner

- **ALERT_ID:** the Brief gives only the form. Recommended: keep `1007000000000000015`, so that fewer tests change.
- **Names that the Brief does not give:** the keys of the JSON lines of `check-sms-templates`, the event of
  the warning line, and the error codes of TC-R1-110-79, TC-R1-110-81 (e) and TC-R1-110-84 (a), (b). The plan
  sets them. The test then asserts the exact name.
- **Leak lists:** the old words `is your OTP` no longer find an SMS text. Each list needs the new words, else the test passes and checks nothing.
- **Permission and audit:** the package adds no route and no data change. The cases above keep the present
  checks: no session gives no notice, and a message has no audit row (O5).
- **Staff reset:** its e-mail code does not change. The present tests `staff-reset-*` check it with no change.
- The tests were read, not run. The line numbers are those of the branch on 2026-12-23.

## Open points (owner questions of the Brief)

No test can close these points.

- The ID of WBPRB_ACC_ALERT. When it comes, TC-R1-110-77, 85, 88, 91 and 95 change.
- "Successfully submitted" also after an edit, and the values `as chosen by you` and `now active`.
- WBPRB_ADMIT_DWNLOAD has no message and no case.
- The company team compares the 4 texts with the DLT portal, letter by letter, before the go-live.
