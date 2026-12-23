# R1-110 Real senders: test cases of package 1 (ZeptoMail e-mail adapter)

**This file covers package 1 only.** Packages 2 (registered SMS texts) and 3 (SMS adapter) are not
in scope. They add their cases to this file later, with new IDs after the last ID below.

Roadmap item: R1-110. Design: §14 (audit log), §16 (security), §17 (a change of provider is a
configuration change) and §18 (notifications). Depends on R1-05. No line of the Review Focus of the
build plan names R1-110. This file is written in ASD-STE100 Simplified Technical English.

## Sources

- **Brief P1:** `R1-110-real-senders.brief.md`, "Package 1: ZeptoMail adapter".
- **Brief All:** the same file, "All packages".
- **Brief Sec:** the same file, "Security review: check these points".
- **L1 to L10:** the lead decisions of 2026-12-23 for package 1.
- **API:** the ZeptoMail API document (e-mail sending and error codes), read on 2026-12-23.
- **Legacy 5.5:** `docs/discovery/00-summary.md` §5 point 5, a code goes to a wrong place.
- **Legacy 5.7:** `docs/discovery/00-summary.md` §5 point 7, secrets in source and settings, also the
  ZeptoMail key.

## Values for all cases

- **Stub:** a `node:http` server on `127.0.0.1` with a free port. It records each request and gives
  the answer of the case. No case calls a real provider.
- **KEY:** `testPassword('zeptomail')`, new for each run. No test file has a key as a literal.
- **ADAPTER:** the ZeptoMail adapter with the stub address as `baseUrl`, `apiKey` = KEY and
  `timeoutMs` = 2000, if the case gives no other value.
- **MESSAGE:** `to` `known@example.test`, `from` `no-reply@prb.example.test`, `subject`
  `WBPRB: your OTP for registration`, `text` `482913 is your OTP`, `reference`
  `11111111-1111-4111-8111-111111111111`.
- **GOOD:** HTTP 201 with
  `{"data":[{"code":"EM_104","additional_info":[],"message":"OK"}],"message":"OK","request_id":"req-1.A_b"}`.
- **ENV:** `NODE_ENV=test`, `notifyTestEnv()`, `EMAIL_ADAPTER=zeptomail`, `ZEPTOMAIL_API_KEY` = KEY,
  `ZEPTOMAIL_API_URL=https://zeptomail.example.test`.
- **No leak:** the text does not have KEY, `known@example.test`, `482913`, the message text or a part of
  the provider answer. For an error, the text is the message, `String(error)`, the JSON text and the
  stack, and `cause` is `undefined`.
- **Transient:** `TransientSendError`, message `zeptomail_transient`, code `transient_send_error`.
- **Permanent:** `PermanentSendError`, message `zeptomail_permanent`, code `permanent_send_error`.
- **Unexpected:** `PermanentSendError`, code `zeptomail_unexpected_answer`.
- **COMMAND:** `send-test-email --to known@example.test --reason "R1-110 staging check"`, run through
  the function of `run-cli.ts`, with the ENV settings, `CENTRAL_DATABASE_URL` of `prb_app` and ADAPTER
  as the injected e-mail adapter (the settings permit only `https:`, and the stub uses `http:`).

## Test cases: settings and factory

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-01 | L1; Brief P1 "with the key and the base address in settings" | unit | ENV | Call `loadNotifyConfig`. | It loads. `emailAdapter` is `zeptomail`, and the result has KEY and the base address `https://zeptomail.example.test`. The result has no `smtpUrl`. |
| TC-R1-110-02 | L1; Brief P1 "A missing key stops the start of the worker" | unit | ENV, with each change: (a) no key; (b) key `''`; (c) no URL; (d) URL `''`; (e) no key and no URL | Call `loadNotifyConfig`. | `ConfigError`. `variables` is (a), (b) `['ZEPTOMAIL_API_KEY']`; (c), (d) `['ZEPTOMAIL_API_URL']`; (e) the 2 names, key first. |
| TC-R1-110-03 | L1, limits of the key; Legacy 5.7 | unit | ENV, with a key made at run time: (a) 16 characters; (b) 1024 characters; (c) 15; (d) 1025; (e) `Zoho-enczapikey ` in front of KEY; (f) a space in KEY; (g) `\r\n` in KEY; (h) `\n` at the end; (i) `é` in KEY; (j) U+007F in KEY | Call `loadNotifyConfig`. | (a), (b) load. Each other value gives `ConfigError` with `variables` `['ZEPTOMAIL_API_KEY']`, and no text of the error has the value. |
| TC-R1-110-04 | L1 "an https: origin only"; Brief P1 "must be `https:`" | unit | ENV, with the URL: (a) `https://zeptomail.example.test/`; (b) `https://zeptomail.example.test:8443`; (c) `http://zeptomail.example.test`; (d) `.../v1.1/email`; (e) `https://user:pw-x@zeptomail.example.test`; (f) `...?a=1`; (g) `...#a`; (h) `zeptomail.example.test`; (i) `https://` | Call `loadNotifyConfig` with `NODE_ENV` `test`, `development`, and `production` with `NOTIFY_ALLOW_FAKE_SENDERS=true`. | (a), (b) load in each `NODE_ENV`. Each other value gives `ConfigError` with `variables` `['ZEPTOMAIL_API_URL']` in each `NODE_ENV`, and no text of the error has the value. |
| TC-R1-110-05 | L1 "ignored with the other adapters" | unit | ENV with (a) `EMAIL_ADAPTER=memory`; (b) `EMAIL_ADAPTER=smtp` and `SMTP_URL=smtp://127.0.0.1:1025`. Each one with and without the 2 ZeptoMail settings | Call `loadNotifyConfig`. | Each one loads. The result has no ZeptoMail key and no ZeptoMail address. |
| TC-R1-110-06 | L9; Brief Sec "`NOTIFY_ALLOW_FAKE_SENDERS` stays off in production" | unit | ENV with `NODE_ENV=production` and `NOTIFY_ALLOW_FAKE_SENDERS` (a) not set; (b) `false`; (c) `true` | Call `loadNotifyConfig`. | (a), (b) `ConfigError` with `variables` `['SMS_ADAPTER']` only. (c) It loads, with `allowFakeSenders` `true`. |
| TC-R1-110-07 | L1 "Settings of the worker only" | unit | ENV | Call `loadOtpConfig`, then `loadWorkerConfig` with the other worker settings. | The result of `loadOtpConfig` has no ZeptoMail key and no ZeptoMail address. The `notify` part of `loadWorkerConfig` has both. |
| TC-R1-110-08 | L6; design §17 | unit | (a) The settings of TC-R1-110-01; (b) the same settings object without the key; (c) without the address | Call `createAdapters`. | (a) `email.provider` is `zeptomail`, `sms.provider` is `fake`, and `close()` does not throw. (b), (c) `ConfigError` that names the missing variable. |

## Test cases: the request

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-09 | API; L2; Brief P1 "Use the plain text body. Set click and open tracking off" | unit | The stub gives GOOD | Send MESSAGE. | The result is `{ providerMessageId: 'req-1.A_b' }`. The stub got exactly 1 request: `POST /v1.1/email`, `authorization` `Zoho-enczapikey <KEY>`, `content-type` `application/json`. The JSON body is exactly `from` `{address}`, `to` `[{email_address:{address}}]`, `subject`, `textbody`, `track_clicks` `false`, `track_opens` `false`, `client_reference` = the reference. There is no `htmlbody`. |
| TC-R1-110-10 | L5 "left out when undefined" | unit | The stub gives GOOD. MESSAGE without `reference` | Send it. | The send is accepted. The body has no key `client_reference`. |
| TC-R1-110-11 | API; Bengali text rule of the test cases | unit | The stub gives GOOD. The subject is `আপনার OTP "নিয়োগ"`. The text is `আপনার OTP হল 482913।`, a line break, then `<b>&"\` | Send it. | The parsed UTF-8 body has the same subject and the same text, character for character. The adapter changes no text. |
| TC-R1-110-12 | L1 (final `/` of the origin); L2 | unit | `baseUrl` (a) without and (b) with a `/` at the end | Send MESSAGE. | Each request has the path `/v1.1/email`, with no `//`. |

## Test cases: the answer and the errors

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-13 | L3; Brief P1 "429 and 5xx" | unit | The stub gives 429 (with `Retry-After: 1`), 500, 503, 599, each with an API error body that has KEY, the address and `482913` | Send MESSAGE 1 time for each status. | Transient for each status. The stub got 1 request for each send: the adapter does not try again. No leak. |
| TC-R1-110-14 | L3; Brief P1 "Another 4xx" | unit | The stub gives 400, 403, 404, 408, 428, 430, 499, with the body `{"data":{"error_code":"TM_3004","message":"482913 known@example.test"},"message":"error"}` | Send MESSAGE 1 time for each status. | Permanent for each status. No leak, and no text has `TM_3004`. |
| TC-R1-110-15 | L3 "401"; API "Missing or bad key: 401" | unit | The stub gives 401 with (a) `{"data":{...}}`; (b) `{"error":{...}}`; (c) an empty body | Send MESSAGE. | Each one: `PermanentSendError` with the code `zeptomail_key_refused`. No leak. |
| TC-R1-110-16 | L2 "`redirect: 'manual'`"; L3 "each 3xx" | unit | The stub gives 301, 302, 307, 308 with `Location` = a second stub, and 304 without `Location` | Send MESSAGE 1 time for each status. | Permanent for each status. The second stub got 0 requests, so KEY did not go to it. |
| TC-R1-110-17 | L3; Brief P1 "a connection error" | unit | (a) A free port with no server; (b) the stub closes the socket before the headers; (c) the stub sends 201 and a part of GOOD, then closes the socket | Send MESSAGE. | Transient for each one. No leak: no text has the address of the stub. |
| TC-R1-110-18 | L2 "covers the connection, the headers and the body"; Brief P1 "A timeout" | unit | `timeoutMs` 300. (a) The stub never answers; (b) it sends the headers of 201 and no body; (c) it sends GOOD at 1 byte each 50 ms | Send MESSAGE. | Transient for each one, after 300 ms or more and before 2 s. In (c) each byte does not start the time again. |
| TC-R1-110-19 | L2 "A time limit of 10 s" | unit | An adapter without `timeoutMs` | Read the time limit that it uses. | 10,000 ms. The test does not wait 10 s. |
| TC-R1-110-20 | L3 "A 2xx answer without `data[0].code === 'EM_104'`"; Brief P1 "is an error, not a success" | unit | The stub gives 201 with: (a) an empty body; (b) `{`; (c) `null`; (d) `[]`; (e) `{}`; (f) `data` `[]`; (g) `data` an object with the code `EM_104`; (h) code `EM_105`; (i) code `em_104`; (j) `EM_104` only in `data[1]`; (k) the API error body; (l) an HTML page. Also 204 with no body | Send MESSAGE 1 time for each answer. | Unexpected for each answer. No leak. |
| TC-R1-110-21 | L3 "a 2xx answer" | unit | The stub gives the body of GOOD with (a) 200; (b) 202 | Send MESSAGE. | Accepted, `providerMessageId` `req-1.A_b`. |
| TC-R1-110-22 | L2 "up to 64 KiB, then the read stops"; Brief Sec "untrusted text" | unit | The stub gives 201 with the JSON of GOOD, filled with spaces to (a) 65,536 bytes; (b) 65,537 bytes; (c) a body that does not end | Send MESSAGE with `timeoutMs` 5000. | (a) Accepted. (b), (c) Unexpected. In (c) the error comes before the time limit, and the stub sees that the connection closes. |
| TC-R1-110-23 | L4; Brief Sec "The provider answer is untrusted text" | unit | The stub gives GOOD with `request_id`: (a) 1 character; (b) 200 characters `a`; (c) 201 characters; (d) `''`; (e) missing; (f) the number 5; (g) `a b`; (h) `x\r\ny`; (i) `<script>`; (j) `known@example.test`; (k) `req-1` and a line break | Send MESSAGE. | (a), (b) the same text. Each other value gives `providerMessageId` `unknown`, and no error. |
| TC-R1-110-24 | L3 "The adapter never logs"; Legacy 5.5, 5.7 | unit | A spy on `process.stdout.write`, `process.stderr.write` and each `console` function | Send MESSAGE with the answers GOOD, 401, 500, and `{` with 201. | The adapter writes nothing. |

## Test cases: the processor and the worker

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-25 | L5 "The processor passes the job ID in it for the e-mail channel" | unit | The processor with a store in memory, the fake SMS adapter and the memory e-mail adapter | Run 1 e-mail job and 1 SMS job. | The e-mail message has `reference` = its job ID. The SMS message has no key `reference`. |
| TC-R1-110-26 | L5 "The other adapters ignore it" | integration | The SMTP adapter and Mailpit | Send MESSAGE. | Mailpit has 1 message with the subject and the text. Its raw source does not have the reference. |
| TC-R1-110-27 | L10; design §18 "The worker service sends them from the queue"; §14 (owner decision O5: no audit row for a message) | integration | The worker of `apps/worker` with ADAPTER as the option `emailAdapter`. The stub gives GOOD | Request 1 registration OTP for `known@example.test`. | The stub got 1 request, with `client_reference` = the job ID and the code in `textbody`. 1 row in `notification_log`: `sent`, `provider` `zeptomail`, `provider_message_id` `req-1.A_b`, `attempts` 1, `error_code` null, `recipient_masked` `kn***@example.test`. No new `audit_event` row and no new `audit_change` row. 1 log line `notification_sent`. No leak in the row, the log lines and the finished job; the code of the job counts as `482913`. |
| TC-R1-110-28 | Brief Sec "A retry after a timeout can send a message 2 times"; L5 | integration | As TC-R1-110-27, with `NOTIFY_BACKOFF_MS=100`. The stub reads request 1 and does not answer. It gives GOOD to request 2 | Request 1 OTP. | The stub got 2 requests, with the same `client_reference` = the job ID and the same text. 1 log line `notification_retry` with `errorCode` `transient_send_error`. Exactly 1 row: `sent`, `attempts` 2. |
| TC-R1-110-29 | L3 "so that the operator sees a key problem in notification_log"; L10 | integration | As TC-R1-110-27, `NOTIFY_ATTEMPTS=4`. The stub gives (a) 401; (b) 400; (c) 201 with `{}`. The bodies of (a) and (b) have KEY, the address and the code | Request 1 OTP for each answer. | 1 request for each job: no retry. 1 row `failed`, `attempts` 1, `provider_message_id` null, `error_code` (a) `zeptomail_key_refused`; (b) `permanent_send_error`; (c) `zeptomail_unexpected_answer`. The failed job has the same code in `failedReason`. No leak in the row, the log lines, `failedReason`, the stack trace and the Redis dump. |
| TC-R1-110-30 | L3; L10; Brief P1 "No log line, job error or audit row" | integration | As TC-R1-110-27, `NOTIFY_ATTEMPTS=4` and `NOTIFY_BACKOFF_MS=100`. The stub always gives 503, with KEY, the address and the code in the body | Request 1 OTP. | 4 requests, 3 log lines `notification_retry`, 1 log line `notification_failed`. 1 row `failed`, `attempts` 4, `error_code` `transient_send_error`. No leak in the row, the log lines, the failed job and the Redis dump. |
| TC-R1-110-31 | L5; 2 requests at the same time | integration | As TC-R1-110-27, with concurrency 2. The stub holds the answers until it has 2 requests. The `request_id` of each answer is `r-` and its `client_reference` | Add 2 e-mail jobs, for `a1@example.test` and `b1@example.test`. | 2 rows `sent`. For each row, `provider_message_id` is `r-` and its own `job_id`. Each request has the address of its own job. |

## Test cases: the command for 1 test message

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-32 | L7; Brief All "It writes an audit row"; design §14 | integration | COMMAND. The stub gives GOOD. When the stub gets the request, it reads `audit_event` on another connection | Run it with `--to " Known@Example.Test "`. | Exit code 0. At the time of the request, the audit row is already there. Exactly 1 new `audit_event` row: `action` `notification.test_email`, `actor_role` `system`, `actor_id` null, `ip` null, `reason` `R1-110 staging check`, `request_id` = the `client_reference` of the request, `new_value` with only the provider `zeptomail` and the masked recipient `kn***@example.test`. The request goes to `known@example.test` with the fixed English text. No new `notification_log` row. The output says that the message was accepted and has `req-1.A_b`. The error output is empty. No leak in the output and the audit row. |
| TC-R1-110-33 | L7 "or the error code; exit code 0 or 1", "exactly 1 try" | integration | COMMAND. The stub gives (a) 401; (b) 400; (c) 503; (d) no answer; (e) 201 with `{}` | Run it 1 time for each answer. | Exit code 1 and 1 request for each run. The output has the code: (a) `zeptomail_key_refused`; (b) `permanent_send_error`; (c), (d) `transient_send_error`; (e) `zeptomail_unexpected_answer`. It does not say accepted. 1 audit row for each run stays. No leak. |
| TC-R1-110-34 | L7 "If the row cannot be written, nothing is sent"; design §16 (a caller without the permission) | integration | COMMAND with `CENTRAL_DATABASE_URL` (a) of a port with no server; (b) with a wrong password; (c) of the login `prb_read`, which cannot insert an audit row | Run it. | Exit code 1. The stub got 0 requests. No new audit row. The output does not have the URL, the database password, KEY or the full address. |
| TC-R1-110-35 | L7, argument conventions of `packages/staff` | unit | COMMAND with: (a) no `--to`; (b) `--to not-an-email`; (c) `--to` with 2 addresses and a comma; (d) no `--reason`; (e) `--reason "  "`; (f) a reason of 1001 characters; (g) a line break in the reason; (h) `--key abc-secret`; (i) an unknown command; (j) no command; (k) a reason with the address of `--to`; (l) a reason with KEY; (m) `--to` with no value | Run it with a fake audit function and a fake adapter. | Exit code 1 and a usage line for each one. For a bad option, the line names the option. It never has the value. 0 audit rows and 0 sends. A reason of 1 and of 1000 characters, and a first argument `--`, are accepted. |
| TC-R1-110-36 | L7 "It refuses the memory adapter" and "It uses loadNotifyConfig" | unit | COMMAND with (a) `EMAIL_ADAPTER=memory`; (b) no `ZEPTOMAIL_API_KEY`; (c) no `CENTRAL_DATABASE_URL` | Run it with a fake audit function and no injected adapter. | Exit code 1, 0 audit rows, 0 sends. (a) The line says that the memory adapter sends nothing. (b), (c) The line names the variable and has no value. |
| TC-R1-110-37 | L7; repeated request and 2 requests at the same time | integration | COMMAND. The stub gives GOOD | Start it 2 times at the same time. | Exit code 0 for both. 2 requests and 2 audit rows. The 2 references are different, and each audit row has the reference of 1 request. |
| TC-R1-110-41 | Item gate of 2026-12-23; L7 "the email adapter of the settings" | integration | COMMAND with `EMAIL_ADAPTER=smtp`, `SMTP_URL` of Mailpit and no injected adapter | Run it. | Exit code 0. Mailpit has 1 message for `known@example.test` with the fixed text. 1 audit row with the provider `smtp`. |

## Test cases: repository and documents

<!-- prettier-ignore -->
| ID | Source | Level | Given | When | Then |
| --- | --- | --- | --- | --- | --- |
| TC-R1-110-38 | L1; Brief Sec "The key is in no ... repository file"; Legacy 5.7 | unit | `.env.example` and the files of `git ls-files` | Read them. | In `.env.example`, `ZEPTOMAIL_API_KEY` and `ZEPTOMAIL_API_URL` are only in comment lines, with no key-like value. No file has `Zoho-enczapikey ` with 16 or more key characters directly after it. TC-R1-05-78 passes with no change of its list. |
| TC-R1-110-39 | L8; Brief All "A document for the operator" | unit | `README.md`, section "OTP and notifications" | Read it. | It has a settings row for each of the 2 new settings, and `zeptomail` in the row of `EMAIL_ADAPTER` and in the adapter table. It has the codes `zeptomail_key_refused` and `zeptomail_unexpected_answer`, the command `send-test-email`, the change of a key, the action when the provider does not answer, the possible second message after a timeout, and the sentence that accepted is not delivered. It says that there is no real SMS adapter yet. |
| TC-R1-110-40 | L7 "Not a public route"; design §16 | unit | The source files of `apps/` | Search for `send-test-email` and for an import of the command file. | No file has them. Only the script `cli` of `packages/notify` starts the command. |

## Points for the planner

- **Names of this file, not of the design:** the fields of `new_value` in TC-R1-110-32 (provider and
  masked recipient) and the exact lines of the command. The limits of `--reason` in TC-R1-110-35 are
  those of `drive-config record`, because the staff command has no `--reason`. The plan sets the
  final names and texts, and the tests then use them.
- **TC-R1-110-05:** L1 says "ignored with the other adapters as `SMTP_URL` is". Today `SMTP_URL` is not
  required with another adapter, but a bad value of it is still refused. The case uses only good
  values. The plan decides if a bad ZeptoMail value is refused with another adapter.
- **Existing tests:** the exact list of settings names in `config.unit.test.ts` and tests that compare
  a full `EmailMessage` can need a check for the new fields. No R1-05 case is removed.
- **Checks that no test can do** (the operator does them on staging, with the real key): the provider
  accepts `textbody` without `htmlbody`; the correct base address; the HTTP status for no credit, a
  blocked account and the day limit; the delivery of 1 real message.
