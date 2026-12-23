# R1-110 Real senders: test cases of package 3 (SMS relay adapter)

**This file covers package 3 only.** The cases of package 1 are in
[R1-110-real-senders.test-cases.md](R1-110-real-senders.test-cases.md). Package 2 (the texts) is not
in scope. The IDs continue after package 1.

Roadmap item: R1-110. Design: §14 (audit log), §16 (security), §17 (a change of provider is a
configuration change) and §18 (notifications). No line of the Review Focus of the build plan names
R1-110. This file is written in ASD-STE100 Simplified Technical English.

## Sources

- **Brief R:** `R1-110-sms-relay.brief.md`. It wins over the first brief.
- **Brief All, Brief Sec:** `R1-110-real-senders.brief.md`, "All packages" and "Security review".
- **S1 to S12:** the lead decisions for package 3.
- **Legacy 5.5:** `docs/discovery/00-summary.md` §5 point 5, a code goes to a wrong place, fixed codes.
- **Legacy 5.7:** `docs/discovery/00-summary.md` §5 point 7, secrets in source and settings.

## Values for all cases

- **Stub:** a `node:http` server on `127.0.0.1` with a free port. It records each request and gives
  the answer of the case. No case calls the relay, also not its test address.
- **ADAPTER:** the relay adapter with the stub address as `baseUrl` and `timeoutMs` = 2000 (300 for TC-R1-110-55 (c) to (e)), if the case
  gives no other value.
- **OTP_TEXT:** `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is 482913 valid upto 23/12/2026 10:15:00. Please do not share it with anyone. WBPRBR`.
- **MESSAGE:** `to` `+919876500001`, `text` OTP_TEXT, `dltTemplateId` `1207166005457296983`, `header`
  `WBPRBR`, `entityId` `''`, `unicode` `false`.
- **GOOD:** HTTP 200 with
  `{"status":"OK","msgid":"msg-1.A_b","message":"Success","retText":"SUCCESS","data":[{"id":"100001","mobile":"+919876500001","status":"success"}]}`.
- **ENV:** `NODE_ENV=test`, `notifyTestEnv()`, `SMS_ADAPTER=relay`,
  `SMS_RELAY_URL=https://sms-relay.example.test`.
- **REAL_ENV:** ENV with `NODE_ENV=production`, `EMAIL_ADAPTER=zeptomail`, a ZeptoMail key made at run
  time, `ZEPTOMAIL_API_URL=https://zeptomail.example.test`, and no `NOTIFY_ALLOW_FAKE_SENDERS`.
- **No leak:** the text does not have `9876500001` (thus also not the `91` and `+91` forms), `482913`,
  the message text, the host and port of the stub, or a part of the relay answer. For an error, the
  text is the message, `String(error)`, the JSON text and the stack, and `cause` is `undefined`.
- **Transient:** `TransientSendError`, message `sms_relay_transient`, code `transient_send_error`.
- **Permanent:** `PermanentSendError`, message `sms_relay_permanent`, code `permanent_send_error`.
- **Not accepted:** `PermanentSendError`, code `sms_relay_not_accepted`.
- **WORKER:** the worker of `apps/worker` with ENV, ADAPTER as the option `smsAdapter`, and the option
  `templates` = a test registry with the header `WBPRBR` for the registration OTP.
- **COMMAND:** `send-test-sms --to 9876500001 --reason "R1-110 staging check"`, run through the
  function of `run-cli.ts`, with ENV, `CENTRAL_DATABASE_URL` of `prb_app` and ADAPTER as the injected
  SMS adapter (the settings permit only `https:`, and the stub uses `http:`).
- **TEST_TEXT:** `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is TEST valid upto TEST. Please do not share it with anyone. WBPRBR`.

## Test cases: settings and factory

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-42 | S1 "`SMS_ADAPTER=relay` and `SMS_RELAY_URL`" | unit | ENV with the URL (a) `https://sms-relay.example.test`; (b) the same with `/` at the end; (c) `https://sms-relay.example.test:8443` | Call `loadNotifyConfig`. | It loads. `smsAdapter` is `relay`. `smsRelayUrl` is the origin with no `/` at the end; (c) keeps the port. |
| TC-R1-110-43 | S1 "required with relay", "an https: origin only", "in each NODE_ENV"; Brief R "with no default" | unit | ENV with the URL: (a) not set; (b) `''`; (c) `http://sms-relay.example.test`; (d) `.../api/Notification/send-smsserv-php`; (e) `https://user:pw-x@sms-relay.example.test`; (f) `...?a=1`; (g) `...#a`; (h) `sms-relay.example.test`; (i) `https://` | Call `loadNotifyConfig` with `NODE_ENV` `test`, `development`, and `production` with `NOTIFY_ALLOW_FAKE_SENDERS=true`. | `ConfigError` with `variables` `['SMS_RELAY_URL']` for each value in each `NODE_ENV`. No text of the error has the value. TC-R1-110-04 (the same rule for ZeptoMail) passes with no change. |
| TC-R1-110-44 | S1 "ignored with fake", "worker only" | unit | (a) ENV with `SMS_ADAPTER=fake`, and `SMS_RELAY_URL` not set, good, or `http://x`; (b) ENV | (a) Call `loadNotifyConfig`. (b) Call `loadOtpConfig`. | (a) Each one loads, and the result has no key `smsRelayUrl`. (b) The result has no `smsAdapter` and no `smsRelayUrl`. |
| TC-R1-110-45 | S1 "`SMS_DLT_ENTITY_ID`" | unit | ENV with `SMS_DLT_ENTITY_ID` (a) not set; (b) `1001000000000000001`; (c) 18 digits; (d) 20 digits; (e) 18 digits and `a`. (f) As (a), with `SMS_ADAPTER=fake` | Call `loadNotifyConfig`. | (a) It loads, `smsDltEntityId` is `''`. (b) It loads with the value. (c) to (f) `ConfigError` with `variables` `['SMS_DLT_ENTITY_ID']`. |
| TC-R1-110-46 | S8 "a production worker starts with no `NOTIFY_ALLOW_FAKE_SENDERS`"; Brief Sec "stays off in production" | unit | REAL_ENV with (a) no change; (b) `EMAIL_ADAPTER=smtp` and `SMTP_URL=smtps://mail.example.test`; (c) `EMAIL_ADAPTER=memory`; (d) `SMS_ADAPTER=fake` | Call `loadNotifyConfig`. | (a), (b) It loads, `allowFakeSenders` is `false`. (c) `ConfigError` with `['EMAIL_ADAPTER']`. (d) `ConfigError` with `['SMS_ADAPTER']`. |
| TC-R1-110-47 | S8 "independently of the e-mail adapter"; design §17 | unit | The settings with `SMS_ADAPTER` `relay` and `fake`, each with `EMAIL_ADAPTER` `memory`, `smtp` and `zeptomail` (6 pairs). Then the relay settings object without `smsRelayUrl` | Call `createAdapters`. | `sms.provider` is `relay` or `fake`, and `email.provider` is the provider of `EMAIL_ADAPTER`, for each pair. `close()` does not throw. Without the address: `ConfigError` with `['SMS_RELAY_URL']`. |

## Test cases: the request

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-48 | S2; Brief R "Relay" | unit | The stub gives GOOD. `baseUrl` (a) without and (b) with a `/` at the end | Send MESSAGE. | The result is `{ providerMessageId: 'msg-1.A_b' }`, and `provider` is `relay`. Exactly 1 request for each send: `POST /api/Notification/send-smsserv-php`, `content-type` `application/json`, no `authorization` header and no `cookie` header. The JSON body is exactly `{"Data":{"senderId":"WBPRBR#1207166005457296983#implicit","template_id":null,"message":OTP_TEXT,"mobileNumbers":"9876500001"}}`, with no other key. |
| TC-R1-110-49 | S3 "gives the 10 digits" | unit | `+919876500001`, `+916000000000`, `+919999999999` | Call `relayNumber`. | `9876500001`, `6000000000`, `9999999999`. |
| TC-R1-110-50 | S2; Bengali text rule of the test cases | unit | The stub gives GOOD. The text is `আপনার OTP "482913"`, a line break, then `<b>&#\` | Send MESSAGE with this text. | The parsed UTF-8 body has the same text, character for character. |
| TC-R1-110-51 | S7 "BEFORE any request" | unit | MESSAGE with the header (a) `WBPRBT`; (b) `wbprbr`; (c) `WBPRB`; (d) `WBPRBR` and a space; (e) `''` | Send it. | `PermanentSendError` with the code `sms_template_not_registered` for each one. The stub got 0 requests. No leak. |

## Test cases: the answer and the errors

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-52 | S6 "429, 5xx"; S4 "1 try" | unit | The stub gives 429 (with `Retry-After: 1`), 500, 503, 599, each with a body that has the number and `482913` | Send MESSAGE 1 time for each status. | Transient, and 1 request for each status. No leak. |
| TC-R1-110-53 | S6 "403"; Brief R "a separate code for 403" | unit | The stub gives 403 with (a) an HTML page; (b) an empty body; (c) the body of GOOD | Send MESSAGE. | `PermanentSendError` with the code `sms_relay_ip_refused` for each one. No leak. |
| TC-R1-110-54 | S6 "Each other 3xx/4xx"; S4 "redirect 'manual'" | unit | The stub gives 400, 401, 404, 408, 499, with a body that has the number and `482913`; and 301, 302, 307, 308 with `Location` = a second stub | Send MESSAGE 1 time for each status. | Permanent for each status. The second stub got 0 requests, so the number and the code did not go to it. No leak. |
| TC-R1-110-55 | S6 "connection error, timeout"; S4 "10 s for the full call" | unit | (a) A free port with no server; (b) the stub sends 200 and a part of GOOD, then closes the socket; (c) it never answers; (d) it sends the headers of 200 and no body; (e) it sends GOOD at 1 byte each 50 ms | Send MESSAGE. | Transient for each one. (c) to (e): after 300 ms or more and before 2 s. No leak. An adapter without `timeoutMs` uses 10,000 ms (the test does not wait). |
| TC-R1-110-56 | S5 "`status === 'OK'` exactly"; Brief R "no retry after a 2xx answer that is not `OK`" | unit | The stub gives 200 with: (a) an empty body; (b) `{`; (c) `null`; (d) `[]`; (e) `{}`; (f) the text `"OK"`; (g) GOOD in an array; `status` (h) `ok`; (i) `OK` and a space; (j) `FAILED`; (k) `true`; (l) `['OK']`; (m) `OK` only in `data[0]`; (n) an HTML page. Also 204 with no body | Send MESSAGE 1 time for each answer. | Not accepted, and 1 request for each answer. No leak. |
| TC-R1-110-57 | S4 "64 KiB of answer"; S6 "too large" | unit | The stub gives 200 with the JSON of GOOD, filled with spaces to (a) 65,536 bytes; (b) 65,537 bytes; (c) a body that does not end | Send MESSAGE with `timeoutMs` 5000. | (a) Accepted. (b), (c) Not accepted. In (c) the error comes before the time limit, and the stub sees that the connection closes. |
| TC-R1-110-58 | S5 "`providerMessageId`"; Brief Sec "The provider answer is untrusted text" | unit | GOOD with `msgid`: (a) 1 character; (b) 200 characters `a`; (c) `0`; (d) `9007199254740991`; (e) 201 characters; (f) `''`; (g) missing; (h) `null`; (i) `-1`; (j) `1.5`; (k) `9007199254740992`; (l) `a b`; (m) `m-1` and a line break; (n) `<script>`; (o) `+919876500001`. (c), (d), (i), (j), (k) are JSON numbers | Send MESSAGE. | (a), (b) the same text. (c) `'0'`. (d) `'9007199254740991'`. Each other value gives `unknown`, and no error. |
| TC-R1-110-59 | S5 "2xx"; owner answer of 2026-12-23 (R15) | unit | The stub gives (a) 201 with the body of GOOD; (b) 200 and GOOD with `data[0].status` `Success`; (c) GOOD without `data` and without `message`; GOOD with (d) `data` `null`; (e) `data` `[]`; (f) `data` a text; (g) `data[0]` `null`; (h) no `data[0].status`; (i) `data[0].status` `null` | Send MESSAGE. | Accepted, `providerMessageId` `msg-1.A_b`, for each one. |
| TC-R1-110-60 | S6 "The adapter never logs"; Legacy 5.5 | unit | A spy on `process.stdout.write`, `process.stderr.write` and each `console` function | Send MESSAGE with the answers GOOD, 403, 500, `{` with 200, and GOOD with `data[0].status` `FAILED`, and 1 message with the header `WBPRBT`. | The adapter writes nothing. |
| TC-R1-110-74 | Brief Sec "The provider answer is untrusted text"; no number in a row or a line (lead decision R13) | unit | The stub gives GOOD with `msgid`: (a) `9876500001`; (b) `919876500001`; (c) the number 9876500001; (d) `id-9876500001-1` | Send MESSAGE. | Accepted. `providerMessageId` is `unknown` for each one. |
| TC-R1-110-75 | The sample of the company team (2026-12-23) | unit | The stub gives 200 and the shape of the sample, with an invented number and invented IDs: `data` with `id`, `mobile` (`+91` and 10 digits) and `status` `success`; `status` `OK`; `msgid`; `message`; `retText` | Send MESSAGE. | Accepted. `providerMessageId` is the `msgid`. |
| TC-R1-110-76 | Owner answer of 2026-12-23 (R15) | unit | The stub gives 200 and GOOD with `data[0].status` (a) `FAILED`; (b) an empty text; (c) `success` and a space; (d) `false`; (e) a text with the number and the text of the message | Send MESSAGE. | `PermanentSendError` with the message and the code `sms_relay_number_failed`, and 1 request. No leak: no error has the number, the text or a value of `data`. |

## Test cases: the worker

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-61 | S12; design §18; design §14 (owner decision O5: no audit row for a message) | integration | WORKER. The stub gives GOOD | Request 1 registration OTP for the mobile `9876500001`. | The stub got 1 request, with `mobileNumbers` `9876500001` and the code of the job in `message`. 1 row in `notification_log`: `channel` `sms`, `status` `sent`, `provider` `relay`, `provider_message_id` `msg-1.A_b`, `dlt_template_id` = the ID in `senderId`, `attempts` 1, `error_code` null, `recipient_masked` `98******01`. No new `audit_event` row and no new `audit_change` row. No leak in the row, the log lines and the finished job (the code of the job counts as `482913`). |
| TC-R1-110-62 | S7; Brief R "the action of the candidate does not fail, and `notification_log` has 1 clear state" | integration | WORKER with no option `templates` (the present templates, header `WBPRBT`), the memory e-mail adapter and `NOTIFY_ATTEMPTS=4` | Request 1 registration OTP by SMS and 1 by e-mail. | The 2 requests are accepted. The stub got 0 requests. The SMS job has exactly 1 row: `failed`, `provider` `relay`, `attempts` 1, `error_code` `sms_template_not_registered`, `provider_message_id` null. There is no retry. The e-mail job has 1 row `sent`. No leak in the rows and the log lines. |
| TC-R1-110-63 | S6; S4 | integration | WORKER, `NOTIFY_ATTEMPTS=4`, `NOTIFY_BACKOFF_MS=100`. The stub always gives (a) 403; (b) 400; (c) 200 with `{"status":"FAILED"}`; (d) 503; (e) 200 with `status` `OK` and `data[0].status` `FAILED`. The bodies of (a), (b) and (d) have the number and the code | Request 1 OTP for each answer. | (a) to (c) and (e): 1 request, 1 row `failed`, `attempts` 1, `error_code` `sms_relay_ip_refused`, `permanent_send_error`, `sms_relay_not_accepted`, `sms_relay_number_failed`. (d): 4 requests, 3 log lines `notification_retry`, 1 row `failed`, `attempts` 4, `error_code` `transient_send_error`. No leak in the row, the log lines, `failedReason`, the stack trace and the Redis dump. |
| TC-R1-110-64 | Brief Sec "A retry after a timeout can send a message 2 times"; S11 | integration | WORKER, `NOTIFY_BACKOFF_MS=100`. The stub reads request 1 and does not answer. It gives GOOD to request 2 | Request 1 OTP. | The stub got 2 requests with the same body. 1 log line `notification_retry` with `errorCode` `transient_send_error`. Exactly 1 row: `sent`, `attempts` 2. |
| TC-R1-110-65 | S10 "`NOTIFY_CONCURRENCY` is the only control"; 2 requests at the same time; Legacy 5.5 | integration | WORKER, `NOTIFY_CONCURRENCY=2`. The stub holds the answers until it has 2 requests. The `msgid` of each answer is `m-` and the last 2 digits of its number | Add 2 SMS jobs, for `9876500001` and `9876500002`, with 2 different codes. | 2 rows `sent`. The row with `98******01` has `m-01`, and the row with `98******02` has `m-02`. Each request has the number and the code of its own job. |

## Test cases: the command for 1 test SMS

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-66 | S9; design §14; Brief All "It writes an audit row"; Legacy 5.5 | integration | COMMAND. The stub gives GOOD. When the stub gets the request, it reads `audit_event` on another connection | Run it with `--to` (a) `9876500001`; (b) `+91 98765-00001`. | Exit code 0. At the time of the request, the audit row is already there. Exactly 1 new `audit_event` row for each run: `action` `notification.test_sms`, `actor_role` `system`, `actor_id` null, `ip` null, `reason` `R1-110 staging check`, `new_value` with only the provider `relay` and the masked number `98******01`. The request has `mobileNumbers` `9876500001`, `senderId` `WBPRBR#1207166005457296983#implicit` and `message` = TEST_TEXT. No new `notification_log` row. The output is 1 JSON line `test_sms_accepted` with `msg-1.A_b` and the masked number. The error output is empty. No leak in the output and the audit row. |
| TC-R1-110-67 | S9 "exactly 1 try" | integration | COMMAND. The stub gives (a) 403; (b) 400; (c) 503; (d) no answer; (e) 200 with `{}` | Run it 1 time for each answer. | Exit code 1 and 1 request for each run. The error output is 1 JSON line `test_sms_failed` with the code: (a) `sms_relay_ip_refused`; (b) `permanent_send_error`; (c), (d) `transient_send_error`; (e) `sms_relay_not_accepted`. No line says accepted. 1 audit row for each run stays. No leak. |
| TC-R1-110-68 | S9 "1 audit_event row first"; design §16 (a caller without the permission) | integration | COMMAND with `CENTRAL_DATABASE_URL` (a) of a port with no server; (b) of the login `prb_read`, which cannot insert an audit row | Run it. | Exit code 1, and `test_sms_failed` with `audit_log_error`. The stub got 0 requests. No new audit row. The output does not have the URL, the database password or the full number. |
| TC-R1-110-69 | S9 "the number must be valid", "`--reason` must not hold the number" | unit | COMMAND with a fake audit function and a fake adapter, and: `--to` (a) missing; (b) `5876500001`; (c) 9 digits; (d) 11 digits; (e) `known@example.test`; (f) `9876500001,9876500002`; (g) `৯৮৭৬৫০০০০১`; `--reason` (h) missing; (i) 2 spaces; (j) 1001 characters; (k) with a line break; (l) with `9876500001`; (m) with `919876500001`; (n) with `+919876500001`; (o) with the password of `CENTRAL_DATABASE_URL`; (p) the option `--text abc`; (r) a reason of 2 words with no quotes | Run it. | Exit code 1 and 1 usage line for each one, which names the option and never has the value. 0 audit rows and 0 sends. A reason of 1 and of 1000 characters is accepted. |
| TC-R1-110-70 | S9 "refuses `SMS_ADAPTER=fake`" | unit | COMMAND with a fake audit function and no injected adapter, and (a) `SMS_ADAPTER=fake`; (b) no `SMS_RELAY_URL`; (c) no `CENTRAL_DATABASE_URL` | Run it. | Exit code 1, 0 audit rows. (a) The line says that the fake adapter sends nothing. (b), (c) The line names the variable and has no value. |

A repeated run of the command is a new test message with its own audit row, as TC-R1-110-37 shows for
the e-mail command. The 2 commands use the same code, so there is no second case.

## Test cases: repository and documents

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-71 | S12 "no file of packages/ and apps/ has a hostname of the relay"; Brief Sec; Legacy 5.7 | unit | The files of `git ls-files -- packages apps` | Search for the first part of the relay hostname (the test makes the word from 2 parts, so that it does not find itself). | No file has it. |
| TC-R1-110-72 | S1 ".env.example: a comment line only"; S9 "Not a public route"; design §16 | unit | `.env.example`, `packages/notify/src/index.ts` and the source files of `apps/` | Read them. | `.env.example` has `SMS_RELAY_URL` only in comment lines with no value, and TC-R1-05-78 passes with no change of its list. No file of `apps/` has `send-test-sms`. No file of `apps/api/src` and `apps/otp/src` has `createSmsRelayAdapter`. `index.ts` does not have `run-cli`. |
| TC-R1-110-73 | S11; Brief All "A document for the operator"; Brief R "Risks" | unit | `README.md`, section "OTP and notifications" | Read it. | It has a settings row for `SMS_RELAY_URL`, `relay` in the row of `SMS_ADAPTER`, a row `sms`, `relay` in the adapter table, and the section `#### SMS relay`. It has the codes `sms_relay_ip_refused`, `sms_relay_not_accepted`, `sms_relay_number_failed` and `sms_template_not_registered`, the command `send-test-sms`, the action `notification.test_sms`, the fixed outgoing IP address, the action when the relay does not answer, the possible second message after a timeout, the sentence that accepted is not delivered, and the rule: do not use the relay for candidates before package 2. It does not have `There is no real SMS adapter yet`. |

## Points for the planner

- **TC-R1-110-39 (package 1)** asserts the sentence `There is no real SMS adapter yet`. This sentence
  becomes false. Change only that assertion (S11), and say so in the commit. TC-R1-110-73 checks the
  new state. Each other package 1 test passes with no change (S4, S9).
- **Usage line:** TC-R1-110-35 pins the exact e-mail usage line, also for an unknown command and for no
  command. `send-test-sms` needs its own usage line, and the line of these 2 cases must stay.
- **Reference:** the relay has no field for a request ID. The plan decides if the lines of the command
  and the `request_id` of its audit row keep a reference, as in package 1.
- **Reason with a formatted number:** S9 names the plain, the `91` and the `+91` forms. `--to` also
  accepts spaces and hyphens, so a reason with `98765 00001` can put the number in the audit row, which
  no one can delete. Recommended: remove spaces and hyphens before the check. No case asserts it.
- **`SMS_DLT_ENTITY_ID=`** (empty) with `relay`: S1 does not say if this is a missing or a bad value. The
  plan decides. No case asserts it.
- **Names of this file, not of the design:** the exact text of the line for `SMS_ADAPTER=fake`.

## Open points (the operator checks them on staging with `send-test-sms`)

The company team confirmed the number format (10 digits) and gave a sample of a success answer
(TC-R1-110-75) on 2026-12-23. The relay has no speed limit. No test can show these points, because
they are open:

- the shape of an error answer;
- the status of the relay for an IP address that is not on its list: 403 is an assumption (S6);
- the production base address.
