# R1-110 Real Senders, Package 3 (SMS Relay Adapter) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. It covers package 3 only. Package 2 (the texts) is not in scope.

- Briefs: [R1-110-sms-relay.brief.md](R1-110-sms-relay.brief.md) (it wins) and
  [R1-110-real-senders.brief.md](R1-110-real-senders.brief.md) ("All packages", "Security review")
- Test cases: [R1-110-sms-relay.test-cases.md](R1-110-sms-relay.test-cases.md) (TC-R1-110-42 to
  TC-R1-110-73)
- Package 1: [R1-110-real-senders.md](R1-110-real-senders.md). This plan uses its patterns, its stub
  and its command code.

**Goal:** The worker can send SMS through the relay (`SMS_ADAPTER=relay`). An operator can send 1
test SMS with a command that writes an audit row first. Until package 2, the adapter sends no
portal message: the present templates have the fake header `WBPRBT`.

**Architecture:** The transport part of `zeptomail.ts` moves to 1 internal module
`adapters/http-post.ts`. A new adapter file `adapters/sms-relay.ts` implements `SmsAdapter` with
it. `loadNotifyConfig` reads `SMS_RELAY_URL`, and `createAdapters` builds the SMS adapter
independently of the e-mail adapter. `run-cli.ts` gets the second command `send-test-sms`.
`apps/worker/src` gets no code change.

**Tech Stack:** TypeScript, Node.js 24 (`fetch`, `AbortSignal`, `node:http` for the test stub),
Zod, Kysely, `@prb/audit` (`withAudit`), BullMQ, Vitest, Testcontainers. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (audit log), §16 (security),
§17 (a change of provider is a configuration change), §18 (notifications). Lead decisions S1 to S12
of 2026-12-23.

## Global Constraints

- No secret in code, configuration files, tables, logs or test fixtures (§16). The relay has no
  key. A key of a test (ZeptoMail, database) is made at run time with `testPassword` of
  `@prb/testing`.
- No test, CI job or session calls the relay, also not its test address. Each test uses a stub
  server on `127.0.0.1`. No file of `packages/` and `apps/` has a hostname of the relay
  (TC-R1-110-71). Do not write a relay hostname in the README or in `.env.example`.
- Every data change writes to the audit log (§14). This package has 2 data changes:
  - a `notification_log` row of the worker: owner decision O5 says that it gets no audit row.
    TC-R1-110-61 shows it;
  - the `audit_event` row of the test command. TC-R1-110-66 shows it.
- Each endpoint checks the login and the permission on the server (§16). This package adds no
  endpoint. TC-R1-110-72 shows that the command is not a route. TC-R1-110-68 (b) is the test for a
  caller without the permission: a database login that cannot insert an audit row sends nothing.
- Error texts and log lines show no technical detail (§16): no number, text, code, address or
  answer of the relay. No adapter error has a `cause`. The adapter never logs.
- No dynamic SQL. The new code adds no SQL text: it uses `withAudit`.
- **NEVER change** `packages/notify/src/templates.ts`. `packages/notify/src/index.ts` gets exactly
  1 new line.
- The package 1 tests pass with no change. The only exception is 1 assertion of TC-R1-110-39
  (Task 4). Do not change `packages/notify/test/config.unit.test.ts`,
  `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/src/notify-boundaries.test.ts`,
  `packages/notify/test/support/zeptomail-stub.ts` or `apps/worker/test/zeptomail-stub.ts`.
- Each file passes `pnpm format:check`, `pnpm lint` and `pnpm typecheck`.
- Commit messages: `test(red): <test case IDs>`, `refactor: <text>` and `feat: <text>`. The 4 tasks
  run one after the other on the branch `item/R1-110-sms-relay`. Push only to that branch. Do not
  merge.

## Review Focus

No line of the Review Focus of the build plan names R1-110. The security points of the brief are in
these test steps:

<!-- prettier-ignore -->
| Point of the brief ("Security review") | Test cases |
| --- | --- |
| No number, text, code or answer in a log, error or row (the relay has no key) | TC-R1-110-51 to -57, -60 to -63, -66 to -68 |
| A retry after a timeout can send a message 2 times (the relay has no request ID) | TC-R1-110-64, and the README text of TC-R1-110-73 |
| The provider answer is untrusted text | TC-R1-110-56, -57, -58 |
| `NOTIFY_ALLOW_FAKE_SENDERS` stays off in production | TC-R1-110-46 |

## Planner decisions

<!-- prettier-ignore -->
| ID | Decision |
| --- | --- |
| R1 | **The URL rule is 1 general function.** `zeptomailOrigin` and `ZEPTOMAIL_URL` of `config.ts` get the names `httpsOrigin` and `HTTPS_ORIGIN`, with no change of the rule. `ZEPTOMAIL_API_URL` and `SMS_RELAY_URL` use it. |
| R2 | **`SMS_RELAY_URL` is read only with `SMS_ADAPTER=relay`** (as P1 of package 1). With `fake`, a bad or good value is ignored and the result has no key `smsRelayUrl`. Its place in the schema is after `SMS_ADAPTER`: this is its place in a `ConfigError`. |
| R3 | **`SMS_DLT_ENTITY_ID=` (empty) is a bad value**, also with `relay`: the pattern of today refuses it. Only a variable that is not set gives `''`. The README says so. |
| R4 | **The shared transport never throws.** `postJson` gives 1 of 4 results (Task 1). Each adapter makes its own errors from the result. It does not read the body of an answer that is not 2xx (P5 of package 1). |
| R5 | **The messages of the 3 new errors are their codes** (as P4 of package 1). |
| R6 | **`relayNumber` is strict.** A `to` that is not `+91` and 10 digits throws `PermanentSendError('sms_relay_permanent')` before a request. The processor and the command always give the correct form. |
| R7 | **The command keeps a reference** (`randomUUID`). It is the `request_id` of the audit row and a field of the 2 JSON lines, so that the operator can join the line and the row. It does not go to the relay: the relay has no field for it. |
| R8 | **The reason check ignores spaces and hyphens.** `--to` accepts `98765-00001`, so the command also refuses a reason whose text without white space and hyphens has the 10 digits. The 10 digits are a part of the `91` and `+91` forms. |
| R9 | **The usage line.** After a good parse, the command name selects the line. When the parse fails (unknown option, bad arguments), the first argument selects it: `send-test-sms` gives the SMS line, each other value gives the e-mail line. Thus the lines of TC-R1-110-35 stay. |
| R10 | **The line for `SMS_ADAPTER=fake`:** `the fake adapter sends nothing: set SMS_ADAPTER to relay`. |
| R11 | **The relay stub uses the package 1 stub.** `sms-relay-stub.ts` imports the server of `zeptomail-stub.ts` and adds the relay answers. The worker has its copy (P7 of package 1). |
| R12 | **The test message** has `entityId` = `config.smsDltEntityId` (can be `''`) and `unicode` `false`. The vendor ID 10128 is in a comment only: the relay does not use it. |
| R13 | **Lead decision of 2026-12-23 (adds to S5):** a `msgid` that has the 10 digits of the mobile number gives `unknown`, because `providerMessageId` goes into `notification_log` and the line of the command. TC-R1-110-74, in Task 1. |
| R14 | **Lead decision of 2026-12-23 (changes S11):** the ROADMAP row keeps the state `review`, so that the table keeps its width. Its item text says "SMS through the relay of the owner's company" in place of "a direct connection to the SMS provider", with the same cell width. The links stay in the cell; add the links of this package only if the cell keeps its width. |
| R15 | **Owner answer of 2026-12-23 (changes S5):** after `status` `OK`, the adapter reads `data[0].status`. `success` (upper or lower case) is accepted. Another value gives `PermanentSendError` with the code `sms_relay_number_failed`, with no retry and no value of the answer. When `data`, `data[0]` or its `status` is missing or `null`, the message is accepted. TC-R1-110-59 and TC-R1-110-76. |

## File structure

<!-- prettier-ignore -->
| File | Change |
| --- | --- |
| `packages/notify/src/adapters/http-post.ts` | New, internal. The shared transport. |
| `packages/notify/src/adapters/zeptomail.ts` | Uses `postJson`. No change of behaviour. |
| `packages/notify/src/adapters/sms-relay.ts` | New. The adapter, `relayNumber`, `SMS_RELAY_HEADER`. |
| `packages/notify/src/errors.ts` | 3 new values of `PermanentSendCode`. |
| `packages/notify/src/index.ts` | 1 line: the export of `createSmsRelayAdapter`. |
| `packages/notify/src/config.ts` | `SMS_ADAPTER` `relay`, `SMS_RELAY_URL`, `SMS_DLT_ENTITY_ID` optional with `relay`. |
| `packages/notify/src/adapters/factory.ts` | The SMS adapter of the settings. |
| `packages/notify/src/run-cli.ts` | The command `send-test-sms`. |
| `packages/notify/test/support/sms-relay-stub.ts` | New. The relay answers of the stub. |
| `packages/notify/test/sms-relay.unit.test.ts` | New. TC-R1-110-48 to -60. |
| `packages/notify/test/sms-relay-config.unit.test.ts` | New. TC-R1-110-42 to -47. |
| `packages/notify/test/cli-sms.unit.test.ts` | New. TC-R1-110-69, -70. |
| `packages/notify/test/cli-sms.test.ts` | New. TC-R1-110-66, -67, -68. |
| `apps/worker/test/sms-relay-stub.ts` | New. The worker copy (R11). |
| `apps/worker/test/notify-world.ts` | `WorkerChanges.smsAdapter`. |
| `apps/worker/test/notification-sms-relay.test.ts` | New. TC-R1-110-61 to -65. |
| `packages/repo-tests/src/sms-relay.test.ts` | New. TC-R1-110-71, -72, -73. |
| `packages/repo-tests/src/zeptomail.test.ts` | 1 assertion of TC-R1-110-39 removed (Task 4). |
| `.env.example`, `README.md`, `ROADMAP.md` | Task 4. |

## Values of the tests

The names are those of the test-case file ("Values for all cases").

<!-- prettier-ignore -->
```ts
const NUMBER = '9876500001';
const OTP_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is 482913 valid upto 23/12/2026 10:15:00. Please do not share it with anyone. WBPRBR';
const DLT_ID = '1207166005457296983';
const MESSAGE: SmsMessage = {
  to: '+919876500001',
  text: OTP_TEXT,
  dltTemplateId: DLT_ID,
  header: 'WBPRBR',
  entityId: '',
  unicode: false,
};
const RELAY_PATH = '/api/Notification/send-smsserv-php';
const ENV = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  SMS_ADAPTER: 'relay',
  SMS_RELAY_URL: 'https://sms-relay.example.test',
};
const TEST_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is TEST valid upto TEST. Please do not share it with anyone. WBPRBR';
```

`ADAPTER` is `createSmsRelayAdapter({ baseUrl: stub.url, timeoutMs: 300 })`.

`expectNoLeak(error, more = [])`: for each text of `error.message`, `String(error)`,
`JSON.stringify(error)` and `error.stack`, the text does not contain `NUMBER`, `482913`, `OTP_TEXT`,
`relay-echo`, `stub.url.slice('http://'.length)`, or a value of `more`. `error.cause` is
`undefined`.

---

## Task 1: The shared transport, the relay adapter and the error codes

**Files:**

- Create: `packages/notify/test/support/sms-relay-stub.ts`,
  `packages/notify/test/sms-relay.unit.test.ts`, `packages/notify/src/adapters/http-post.ts`,
  `packages/notify/src/adapters/sms-relay.ts`
- Modify: `packages/notify/src/adapters/zeptomail.ts`, `packages/notify/src/errors.ts`,
  `packages/notify/src/index.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/adapters/http-post.ts (internal: index.ts does not export it)
export const HTTP_TIMEOUT_MS = 10_000;
export const HTTP_ANSWER_MAX_BYTES = 65_536;
export type HttpPostResult =
  | { kind: 'no_answer' } // fetch or the read of the body threw: connection error or timeout
  | { kind: 'status'; status: number } // not 200 to 299. The body is cancelled and not read.
  | { kind: 'too_large' } // 2xx, and more than HTTP_ANSWER_MAX_BYTES. The connection is closed.
  | { kind: 'answer'; text: string }; // 2xx. The UTF-8 text of the body ('' with no body).
// 1 POST, 1 try, redirect 'manual', 1 time limit for the full call. It never throws and never logs.
// It sets content-type and accept to application/json. `headers` adds to them.
export async function postJson(options: {
  url: string;
  body: string;
  timeoutMs: number;
  headers?: Record<string, string>;
}): Promise<HttpPostResult>;

// packages/notify/src/adapters/zeptomail.ts: the exports and the signatures stay.
export const ZEPTOMAIL_TIMEOUT_MS = HTTP_TIMEOUT_MS;
export const ZEPTOMAIL_ANSWER_MAX_BYTES = HTTP_ANSWER_MAX_BYTES;

// packages/notify/src/errors.ts
export type PermanentSendCode =
  | 'permanent_send_error'
  | 'smtp_tls_required'
  | 'zeptomail_key_refused'
  | 'zeptomail_unexpected_answer'
  | 'sms_relay_ip_refused'
  | 'sms_relay_not_accepted'
  | 'sms_template_not_registered';

// packages/notify/src/adapters/sms-relay.ts
export const SMS_RELAY_TIMEOUT_MS = HTTP_TIMEOUT_MS;
// The only header that the adapter sends (S7). Package 2 puts it in the templates.
export const SMS_RELAY_HEADER = 'WBPRBR';
// '+91' and 10 digits give the 10 digits. Else PermanentSendError('sms_relay_permanent') (R6).
export function relayNumber(to: string): string;
export function createSmsRelayAdapter(options: {
  baseUrl: string; // an origin, with or without a `/` at the end. No check of the scheme.
  timeoutMs?: number; // default SMS_RELAY_TIMEOUT_MS
}): SmsAdapter & { readonly timeoutMs: number };

// packages/notify/src/index.ts, after the line of createZeptomailEmailAdapter (the 1 new line)
export { createSmsRelayAdapter } from './adapters/sms-relay.js';

// packages/notify/test/support/sms-relay-stub.ts (a test support file, not a test)
export { answerWith, bodyOf, startZeptomailStub as startStub } from './zeptomail-stub.js';
export type { StubAnswer, StubRequest, ZeptomailStub as Stub } from './zeptomail-stub.js';
export const GOOD_MSGID = 'msg-1.A_b';
// The object GOOD of the test cases. With `undefined` given as the value, it has no `msgid`.
export function goodBody(...msgid: [unknown?]): Record<string, unknown>;
export function relayGood(...msgid: [unknown?]): StubAnswer; // HTTP 200 with goodBody
// The object `Data` of a request.
export function dataOf(request: StubRequest): Record<string, unknown>;
// {"status":"REFUSED","message":"relay-echo <mobileNumbers> <message>"}
export function relayEcho(request: StubRequest): string;
```

- [ ] **Step 1: Write the stub file and the failing tests.**

  In `packages/notify/test/sms-relay.unit.test.ts`. Import `createSmsRelayAdapter` from
  `../src/index.js`, and `relayNumber` and `SMS_RELAY_TIMEOUT_MS` from
  `../src/adapters/sms-relay.js`. An `afterEach` closes each stub. Each test name starts with its
  ID. "Transient" is `TransientSendError`, `message` `'sms_relay_transient'`, `code`
  `'transient_send_error'`. "Permanent" is `PermanentSendError`, `message`
  `'sms_relay_permanent'`, `code` `'permanent_send_error'`. "Not accepted" is `PermanentSendError`,
  `code` and `message` `'sms_relay_not_accepted'`.
  - `TC-R1-110-48` (`it.each`: `stub.url`, and `stub.url` with `'/'` at the end): stub
    `relayGood()`. `await adapter.send(MESSAGE)` equals `{ providerMessageId: 'msg-1.A_b' }`.
    `adapter.provider` is `'relay'`. `stub.requests` has length 1: `method` `'POST'`, `path`
    `RELAY_PATH`, `headers['content-type']` `'application/json'`, `headers.authorization` and
    `headers.cookie` `undefined`. `bodyOf` `toStrictEqual`
    `{ Data: { senderId: 'WBPRBR#1207166005457296983#implicit', template_id: null, message: OTP_TEXT, mobileNumbers: '9876500001' } }`.
  - `TC-R1-110-49`: `relayNumber` of `'+919876500001'`, `'+916000000000'`, `'+919999999999'` gives
    `'9876500001'`, `'6000000000'`, `'9999999999'`. R6: `relayNumber('9876500001')` and
    `relayNumber('+9198765')` throw a `PermanentSendError`.
  - `TC-R1-110-50`: text `'আপনার OTP "482913"\n<b>&#\\'`, `unicode` `true`. `dataOf(...).message`
    is the same text (`toBe`).
  - `TC-R1-110-51` (`it.each(['WBPRBT', 'wbprbr', 'WBPRB', 'WBPRBR ', ''])`): the error is a
    `PermanentSendError`, `code` and `message` `'sms_template_not_registered'`. `stub.requests` has
    length 0. `expectNoLeak`.
  - `TC-R1-110-52` (`it.each([429, 500, 503, 599])`): the stub answers with the status and
    `relayEcho(request)`; 429 has the header `Retry-After: 1`. Transient. 1 request.
    `expectNoLeak`.
  - `TC-R1-110-53` (`it.each`): 403 with (a) `'<html><body>403 482913</body></html>'`; (b) no body;
    (c) `JSON.stringify(goodBody())`. `PermanentSendError`, `code` and `message`
    `'sms_relay_ip_refused'`. `expectNoLeak`.
  - `TC-R1-110-54` (`it.each([400, 401, 404, 408, 499])`): body `relayEcho(request)`. Permanent.
    `expectNoLeak`. Then (`it.each([301, 302, 307, 308])`): a second stub; the first stub answers
    with the status and the header `Location` = the URL of the second stub with `RELAY_PATH`.
    Permanent. `second.requests` has length 0.
  - `TC-R1-110-55` (`it.each`): (a) `baseUrl` is `http://127.0.0.1:` and a port of `freePort()` of
    `@prb/testing`; (b) the answer function writes the head of 200 with the `content-length` of
    the full GOOD body, writes the first 10 bytes, then destroys the socket; (c) it does nothing;
    (d) it calls `response.writeHead(200, { 'content-type': 'application/json' })` and
    `response.flushHeaders()` only; (e) it writes the GOOD body at 1 byte each 50 ms. Each one:
    Transient. (c) to (e): the time from the call to the rejection is `>= 290` and `< 2000` ms.
    `expectNoLeak(error, ['127.0.0.1', port])`. Then, with `vi.spyOn(AbortSignal, 'timeout')`: an
    adapter without `timeoutMs` has `timeoutMs` 10_000, `SMS_RELAY_TIMEOUT_MS` is 10_000, and after
    1 send to a `relayGood()` stub the spy was called with `10_000`. The test does not wait.
  - `TC-R1-110-56` (`it.each`): 200 with the bodies (a) `''`; (b) `'{'`; (c) `'null'`; (d) `'[]'`;
    (e) `'{}'`; (f) `'"OK"'`; (g) `JSON.stringify([goodBody()])`; GOOD with `status` (h) `'ok'`;
    (i) `'OK '`; (j) `'FAILED'`; (k) `true`; (l) `['OK']`; (m) GOOD with no top `status` and
    `data[0].status` `'OK'`; (n) `'<html><body>OK 482913</body></html>'`; and (o) 204 with no body.
    Each one: Not accepted. 1 request. `expectNoLeak`.
  - `TC-R1-110-57`: `timeoutMs` 5000. `JSON.stringify(goodBody())` with spaces at the end to
    (a) 65,536 bytes: `{ providerMessageId: 'msg-1.A_b' }`; (b) 65,537 bytes: Not accepted; (c) the
    answer function writes the head of 200 and then 1024 spaces each 5 ms with no end (it stops
    when the socket closes): Not accepted in less than 3000 ms, and `stub.closedSockets()` becomes
    `>= 1` in 2 s.
  - `TC-R1-110-58` (`it.each`): `relayGood(value)` with (a) `'r'`; (b) `'a'.repeat(200)`: the same
    text. (c) the number `0`: `'0'`. (d) the number `9007199254740991`: `'9007199254740991'`.
    (e) `'a'.repeat(201)`; (f) `''`; (g) `undefined`; (h) `null`; (i) `-1`; (j) `1.5`;
    (k) `9007199254740992`; (l) `'a b'`; (m) `'m-1\n'`; (n) `'<script>'`; (o) `'+919876500001'`:
    `providerMessageId` is `'unknown'`, and the send does not throw.
  - Changed by R15: `TC-R1-110-59` (b) and `TC-R1-110-76`. The next text is the first rule.
  - `TC-R1-110-59` (`it.each`): (a) 201 with `JSON.stringify(goodBody())`; (b) 200 and GOOD with
    `data[0].status` `'FAILED'`; (c) 200 and `{"status":"OK","msgid":"msg-1.A_b"}`. Each one:
    `{ providerMessageId: 'msg-1.A_b' }`. The comment of (b) says: this pins the present rule, the
    meaning of `data[].status` is not confirmed ("Open points").
  - `TC-R1-110-60`: `vi.spyOn` on `process.stdout.write`, `process.stderr.write` and
    `console.log`, `info`, `warn`, `error`, `debug`, `trace`. Send `MESSAGE` with the answers
    `relayGood()`, 403, 500, and 200 with `'{'`, and 1 message with the header `'WBPRBT'`. No spy
    was called.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/sms-relay.unit.test.ts`
  Expected: FAIL. The module `../src/adapters/sms-relay.js` is not found.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-48 to TC-R1-110-60`

- [ ] **Step 4: Move the transport (no change of behaviour).**
  1. `http-post.ts`: move `fetch`, the signal and `readAnswer` of `zeptomail.ts` into `postJson`.
     - `signal` is `AbortSignal.any([AbortSignal.timeout(timeoutMs), controller.signal])`.
     - `fetch(url, { method: 'POST', redirect: 'manual', signal, headers, body })` with the headers
       `content-type: application/json`, `accept: application/json` and `options.headers`.
     - `fetch` throws: `{ kind: 'no_answer' }`.
     - Status not 200 to 299: `await response.body?.cancel().catch(() => undefined)`, then
       `{ kind: 'status', status }`.
     - Status 2xx: read the body with `getReader()`. A `read()` that throws:
       `{ kind: 'no_answer' }`. More than `HTTP_ANSWER_MAX_BYTES`: `controller.abort()`, then
       `{ kind: 'too_large' }`. Else `{ kind: 'answer', text }`.
  2. `zeptomail.ts`: `send` calls `postJson` with the header `authorization` and maps the result:
     `no_answer` gives `transientError()`, `status` gives `statusError(status)`, `too_large` gives
     `unexpectedAnswer()`, `answer` gives `acceptedId(text)`. Keep the 2 exported constants.

  Run: `pnpm --filter @prb/notify exec vitest run test/zeptomail.unit.test.ts`
  Expected: PASS, with no change of the test file.

  Commit: `refactor: shared HTTP transport of the notify adapters (R1-110)`

- [ ] **Step 5: Write the adapter.**
  1. `errors.ts` and `index.ts`: the changes of "Interfaces". Add to the comment of
     `PermanentSendCode`: `sms_relay_ip_refused` (the relay answered 403: the IP address of the
     worker is not on its list), `sms_relay_not_accepted` (a 2xx answer that is not `OK`: a retry
     could send the message again), `sms_template_not_registered` (the header of the template is
     not the registered header).
  2. `sms-relay.ts`. The head comment says: the request format is that of the brief; the
     success answer is that of the sample of the company team, and the error answer is not confirmed; 1 try; no redirect; no error has a cause,
     the number, the text, the address or the answer; the adapter never logs. Rules of
     `send(message)`, in this order:
     - `message.header !== SMS_RELAY_HEADER`:
       `new PermanentSendError('sms_template_not_registered', 'sms_template_not_registered')`.
       No request.
     - `relayNumber(message.to)`: the match of `/^\+91([0-9]{10})$/`. Its comment says: the
       company team confirmed 10 digits; the legacy code sent `91` and 10 digits; this function is the only place to change.
     - URL: `options.baseUrl` without the `/` characters at its end, then
       `/api/Notification/send-smsserv-php`.
     - Body: `JSON.stringify({ Data: { senderId, template_id: null, message: message.text, mobileNumbers } })`
       with `senderId` = `` `${message.header}#${message.dltTemplateId}#implicit` ``. No other key:
       `entityId` and `unicode` are not sent.
     - `postJson({ url, body, timeoutMs })` with no `headers`.
     - `no_answer`: `new TransientSendError('sms_relay_transient')`.
     - `status` 403: `new PermanentSendError('sms_relay_ip_refused', 'sms_relay_ip_refused')`.
       429 or `>= 500`: the transient error. Each other status:
       `new PermanentSendError('sms_relay_permanent')`.
     - `too_large`: `new PermanentSendError('sms_relay_not_accepted', 'sms_relay_not_accepted')`.
     - `answer`: 1 function `acceptedId(text: string): string | null` is the only place that reads
       the answer shape. `JSON.parse` in a `try`. `null` (not accepted) when the value is not an
       object, is an array, or `status !== 'OK'`. Else the ID: `msgid` when it is a string that
       matches `/^[A-Za-z0-9._-]{1,200}$/`; `String(msgid)` when
       `typeof msgid === 'number' && Number.isSafeInteger(msgid) && msgid >= 0`; else `'unknown'`.
       It does not read `data` (changed by R15). `null` gives the not-accepted error.

- [ ] **Step 6: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test` (needs Docker) and `pnpm --filter @prb/notify typecheck`
  Expected: PASS, line coverage 80 % or more. Each package 1 test passes with no change.

- [ ] **Step 7: Commit.** `feat: SMS relay adapter of @prb/notify (R1-110)`

---

## Task 2: The settings, the factory and the worker

**Files:**

- Create: `packages/notify/test/sms-relay-config.unit.test.ts`,
  `apps/worker/test/sms-relay-stub.ts`, `apps/worker/test/notification-sms-relay.test.ts`
- Modify: `apps/worker/test/notify-world.ts`, `packages/notify/src/config.ts`,
  `packages/notify/src/adapters/factory.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/config.ts
export interface NotifyConfig extends OtpConfig {
  // ... the fields of today, with these changes:
  smsAdapter: 'fake' | 'relay';
  smsRelayUrl?: string; // only with smsAdapter 'relay': an https: origin, with no `/` at the end
  smsDltEntityId: string; // 19 digits, or '' with smsAdapter 'relay' and no SMS_DLT_ENTITY_ID
}
// An https: origin: a host name and an optional port. No user, path, query or fragment.
const HTTPS_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?\/?$/; // the pattern of ZEPTOMAIL_URL
// The origin of a value that matches HTTPS_ORIGIN and that URL.canParse accepts. Else null.
function httpsOrigin(value: string | undefined): string | null;
// With another SMS adapter the result is empty. A bad value adds 'SMS_RELAY_URL' to `bad`.
function relayValues(env: NodeJS.ProcessEnv, bad: Set<string>): Pick<NotifyConfig, 'smsRelayUrl'>;

// apps/worker/test/notify-world.ts
export interface WorkerChanges {
  // ... new:
  smsAdapter?: SmsAdapter; // the option smsAdapter of W. Default: FS.
}
```

`loadNotifyConfig`, `loadOtpConfig` and `createAdapters` keep their signatures.

- [ ] **Step 1: Write the failing tests.**

  In `packages/notify/test/sms-relay-config.unit.test.ts`. Copy the helpers `configError` and
  `errorTexts` of `zeptomail-config.unit.test.ts`. `KEY` is `testPassword('zeptomail')`. `REAL_ENV`
  is `ENV` with `NODE_ENV: 'production'`, `EMAIL_ADAPTER: 'zeptomail'`, `ZEPTOMAIL_API_KEY: KEY`,
  `ZEPTOMAIL_API_URL: 'https://zeptomail.example.test'`, and no `NOTIFY_ALLOW_FAKE_SENDERS`.
  - `TC-R1-110-42` (`it.each`): `SMS_RELAY_URL` (a) `https://sms-relay.example.test`; (b) the same
    with `/` at the end: `smsAdapter` `'relay'`, `smsRelayUrl` `'https://sms-relay.example.test'`.
    (c) `https://sms-relay.example.test:8443`: `smsRelayUrl` is that value.
  - `TC-R1-110-43` (`describe.each` on `NODE_ENV` `test`, `development`, and `production` with
    `NOTIFY_ALLOW_FAKE_SENDERS: 'true'`; `it.each` on the value): (a) not set; (b) `''`;
    (c) `http://sms-relay.example.test`;
    (d) `https://sms-relay.example.test/api/Notification/send-smsserv-php`;
    (e) `https://user:pw-x@sms-relay.example.test`; (f) `https://sms-relay.example.test?a=1`;
    (g) `https://sms-relay.example.test#a`; (h) `sms-relay.example.test`; (i) `https://`.
    `variables` equals `['SMS_RELAY_URL']`, and no text of `errorTexts` has the value (not for (a)
    and (b)).
  - `TC-R1-110-44`: (a) `ENV` with `SMS_ADAPTER: 'fake'` and `SMS_RELAY_URL` not set, the good
    value, or `'http://x'`: each one loads, `smsAdapter` is `'fake'`, and `Object.keys` contains no
    `'smsRelayUrl'`. (b) `Object.keys(loadOtpConfig(ENV))` contains no `'smsAdapter'` and no
    `'smsRelayUrl'`.
  - `TC-R1-110-45` (`it.each`): `ENV` with `SMS_DLT_ENTITY_ID` (a) not set: it loads,
    `smsDltEntityId` is `''`; (b) `'1001000000000000001'`: it loads with the value;
    (c) `'100100000000000000'`; (d) `'10010000000000000011'`; (e) `'100100000000000000a'`; (f) as
    (a) with `SMS_ADAPTER: 'fake'`: `variables` equals `['SMS_DLT_ENTITY_ID']`.
  - `TC-R1-110-46`: (a) `REAL_ENV`; (b) `REAL_ENV` with `EMAIL_ADAPTER: 'smtp'` and
    `SMTP_URL: 'smtps://mail.example.test'`: it loads, `allowFakeSenders` is `false`, `smsAdapter`
    is `'relay'`. (c) `EMAIL_ADAPTER: 'memory'`: `variables` equals `['EMAIL_ADAPTER']`.
    (d) `SMS_ADAPTER: 'fake'`: `['SMS_ADAPTER']`.
  - `TC-R1-110-47` (`it.each` on 6 pairs): `SMS_ADAPTER` `relay` and `fake`, each with
    `EMAIL_ADAPTER` `memory`, `smtp` (`SMTP_URL: 'smtp://127.0.0.1:1025'`) and `zeptomail` (the 2
    ZeptoMail settings). `createAdapters(loadNotifyConfig(env))`: `sms.provider` is the value of
    `SMS_ADAPTER`, `email.provider` is the value of `EMAIL_ADAPTER`, `close()` does not throw. Then:
    the settings object of `ENV` without `smsRelayUrl` gives a `ConfigError` with `variables`
    `['SMS_RELAY_URL']`.

  `apps/worker/test/sms-relay-stub.ts`: the copy of the stub file of Task 1 (R11). It imports
  `./zeptomail-stub.js`. Its head comment names the first copy.

  `apps/worker/test/notify-world.ts`: add `smsAdapter` to `WorkerChanges`. In `workerOptions` the
  option is `smsAdapter: changes.smsAdapter ?? fs`. No other change.

  `apps/worker/test/notification-sms-relay.test.ts`, with `useNotifyWorld()`. For each test: a new
  stub, and `ADAPTER` = `createSmsRelayAdapter({ baseUrl: stub.url, timeoutMs: 300 })` of
  `@prb/notify`. `REGISTRY` is `TEMPLATES` where the template `otp_registration_sms` has `header`
  `'WBPRBR'` and `dltTemplateId` `DLT_ID` (a new object; `templates.ts` does not change).
  `configure(w, changes)` calls
  `w.configure({ SMS_ADAPTER: 'relay', SMS_RELAY_URL: 'https://sms-relay.example.test', ...changes }, REGISTRY)`.
  `startW(w)` calls `w.startW({ smsAdapter: ADAPTER, templates: REGISTRY })`. Thus the settings
  pass through `loadWorkerConfig` and `createAdapters`, and each request goes to the stub.
  `requestSms(w)` is `w.service.requestOtp({ purpose: 'registration', channel: 'sms', recipient: NUMBER, ip: IPA })`
  with the result `{ status: 'accepted' }`. `otpJob`, `finishedJob`, `jobEnd` and `failedTexts` are
  those of `notification-zeptomail.test.ts`. `leak(code, texts)`: no text contains `NUMBER`, the
  code of the job, `'is your OTP'`, `'relay-echo'` or `stub.url.slice('http://'.length)`.
  - `TC-R1-110-61`: stub `relayGood()`. Read `auditCounts()` before. Request 1 OTP, start W,
    `await w.idle()`. `stub.requests` has length 1: `dataOf(...).mobileNumbers` is `NUMBER`, and
    `dataOf(...).message` contains the code. `w.logRows()` has 1 row: `job_id` the job ID,
    `channel` `'sms'`, `status` `'sent'`, `provider` `'relay'`, `provider_message_id`
    `'msg-1.A_b'`, `dlt_template_id` `DLT_ID`, `attempts` 1, `error_code` null, `recipient_masked`
    `'98******01'`. `dataOf(...).senderId` is `` `WBPRBR#${DLT_ID}#implicit` ``. `auditCounts()` is
    equal to the value before (owner decision O5). `leak` on `JSON.stringify(rows)`, `w.log.text`,
    and `JSON.stringify` of `returnvalue`, `failedReason` and `stacktrace` of the job.
  - `TC-R1-110-62`: the present templates:
    `w.configure({ SMS_ADAPTER: 'relay', SMS_RELAY_URL: 'https://sms-relay.example.test', NOTIFY_ATTEMPTS: '4' })`
    and `w.startW({ smsAdapter: ADAPTER })` (the e-mail adapter is FE). Request 1 OTP by SMS for
    `NUMBER` and 1 by e-mail for `known@example.test`: both results are `{ status: 'accepted' }`.
    Wait until `w.logRows()` has 2 rows, then `await w.idle()`. `stub.requests` has length 0. The
    row with `channel` `'sms'`: `status` `'failed'`, `provider` `'relay'`, `attempts` 1,
    `error_code` `'sms_template_not_registered'`, `provider_message_id` null.
    `w.events('notification_retry')` has length 0. The row with `channel` `'email'`: `status`
    `'sent'`. `w.fe.sent` has length 1. `leak` (with the 2 codes) on the rows and `w.log.text`.
  - `TC-R1-110-63` (`it.each`): `NOTIFY_ATTEMPTS: '4'`, `NOTIFY_BACKOFF_MS: '100'`. (a) 403 with
    `relayEcho(request)`: `'sms_relay_ip_refused'`; (b) 400 with `relayEcho(request)`:
    `'permanent_send_error'`; (c) 200 with `'{"status":"FAILED"}'`: `'sms_relay_not_accepted'`.
    Each one: `stub.requests` has length 1; 1 row `status` `'failed'`, `attempts` 1,
    `provider_message_id` null, `error_code` the code; `failedReason` of the job is the code.
    (d) 503 with `relayEcho(request)`: `stub.requests` has length 4,
    `w.events('notification_retry')` length 3, `w.events('notification_failed')` length 1, 1 row
    `status` `'failed'`, `attempts` 4, `error_code` `'transient_send_error'`. Each one: `leak` on
    `failedTexts` (the row, the log lines, `failedReason`, the stack trace, `await w.dump()`).
  - `TC-R1-110-64`: `NOTIFY_BACKOFF_MS: '100'`. The answer function does nothing for `index` 0 and
    is `relayGood()` for `index` 1. Request 1 OTP, start W, `await w.idle()`. `stub.requests` has
    length 2, and the 2 `body` texts are equal. `w.events('notification_retry')` has length 1, with
    `errorCode` `'transient_send_error'`. `w.logRows()` has exactly 1 row: `status` `'sent'`,
    `attempts` 2.
  - `TC-R1-110-65`: `NOTIFY_CONCURRENCY: '2'`. The answer function waits until
    `stub.requests.length >= 2`, then answers as
    `relayGood('m-' + String(dataOf(request).mobileNumbers).slice(-2))`. Add 2 jobs with
    `w.notifier.enqueue({ templateCode: 'otp_registration_sms', channel: 'sms', recipient, variables: { code }, purpose: 'registration' })`
    for `'9876500001'` with `'111111'` and `'9876500002'` with `'222222'`, then start W and
    `await w.idle()`. 2 rows `sent`: the row with `recipient_masked` `'98******01'` has
    `provider_message_id` `'m-01'`, and the row with `'98******02'` has `'m-02'`. The request with
    `mobileNumbers` `'9876500001'` has a `message` with `'111111'` and without `'222222'`; the
    other request has the opposite.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/sms-relay-config.unit.test.ts`
  Expected: FAIL. `loadNotifyConfig` throws a `ConfigError` with `SMS_ADAPTER` (the value `relay`
  is not in the list). TC-R1-110-44 (a) and TC-R1-110-45 (f) can pass at once.

  Run: `pnpm --filter @prb/notify build`, then
  `pnpm --filter ./apps/worker exec vitest run test/notification-sms-relay.test.ts`
  Expected: FAIL in each test: `w.configure` throws a `ConfigError` with `SMS_ADAPTER`.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-42 to TC-R1-110-47, TC-R1-110-61 to TC-R1-110-65`

- [ ] **Step 4: Write the code.**
  1. `config.ts`: change the names `ZEPTOMAIL_URL` and `zeptomailOrigin` to `HTTPS_ORIGIN` and
     `httpsOrigin` (R1). `zeptomailValues` uses `httpsOrigin`.
  2. `notifySchema`: `SMS_ADAPTER: z.enum(['fake', 'relay'])`. After it:
     `SMS_RELAY_URL: z.string().optional()` (the schema does not check the value, R2).
     `SMS_DLT_ENTITY_ID: z.string().regex(/^[0-9]{19}$/).optional()`.
  3. `relayValues`: with `env.SMS_ADAPTER !== 'relay'` the result is `{}`. Else `httpsOrigin` of
     `env.SMS_RELAY_URL`: `null` adds `'SMS_RELAY_URL'` to `bad`, a value gives
     `{ smsRelayUrl: origin }`. The rule is the same in each `NODE_ENV`.
  4. `loadNotifyConfig`: call `relayValues(env, bad)` after the `SMTP_URL` line. Add
     `'SMS_DLT_ENTITY_ID'` to `bad` when `env.SMS_ADAPTER !== 'relay'` and
     `env.SMS_DLT_ENTITY_ID === undefined` (S1: required with `fake`). The result has
     `...relay` after `smsAdapter`, and `smsDltEntityId: s.SMS_DLT_ENTITY_ID ?? ''`. Do not change
     the `fakeAllowed` lines: `relay` is not a fake adapter, so a production worker with `relay`
     and `zeptomail` or `smtp` loads without `NOTIFY_ALLOW_FAKE_SENDERS` (S8). Update the head
     comment of the function.
  5. `factory.ts`: 1 inner function `smsAdapterOf(config: NotifyConfig): SmsAdapter`. With
     `config.smsAdapter === 'relay'`: throw `new ConfigError(['SMS_RELAY_URL'])` when
     `smsRelayUrl` is `undefined`, else `createSmsRelayAdapter({ baseUrl: config.smsRelayUrl })`.
     Else `createFakeSmsAdapter()`. `createAdapters` calls it first. The 3 e-mail branches do not
     change.
  6. Update the comments of `apps/worker/src/config.ts` only if a sentence is now false ("where no
     real adapter exists yet"). No other change in `apps/worker/src`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test`, then `pnpm --filter ./apps/worker test`, then
  `pnpm --filter @prb/repo-tests test`, then `pnpm typecheck`
  Expected: PASS. TC-R1-05-04, TC-R1-05-26, TC-R1-05-78 and TC-R1-110-01 to -08 pass with no
  change.

- [ ] **Step 6: Commit.**
      `feat: settings SMS_ADAPTER=relay and SMS_RELAY_URL, the SMS adapter of the settings (R1-110)`

---

## Task 3: The command `send-test-sms`

**Files:**

- Create: `packages/notify/test/cli-sms.unit.test.ts`, `packages/notify/test/cli-sms.test.ts`
- Modify: `packages/notify/src/run-cli.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/run-cli.ts
export interface NotifyCliDeps {
  emailAdapter?: EmailAdapter;
  // New. Tests: the adapter with the stub address. Default: createAdapters(config).sms
  smsAdapter?: SmsAdapter;
  audit?: (context: AuditContext) => Promise<void>;
  newReference?: () => string;
}
// runNotifyCli keeps its signature.

// New fixed values of run-cli.ts (constants of this file, not of templates.ts)
const SMS_COMMAND = 'send-test-sms';
const SMS_USAGE = 'usage: send-test-sms --to <10 digit mobile number> --reason <text>';
const SMS_ACTION = 'notification.test_sms';
// The approved text WBPRB_OTP_VALIDATE (vendor template ID 10128) with the value TEST for its 2
// variables. Never a real code.
const TEST_SMS_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is TEST valid upto TEST. Please do not share it with anyone. WBPRBR';
const TEST_SMS_DLT_ID = '1207166005457296983';
const TEST_SMS_HEADER = 'WBPRBR';
const FAKE_LINE = 'the fake adapter sends nothing: set SMS_ADAPTER to relay';

// A bad argument. The message is fixed text and never holds the value.
class UsageError extends Error {
  constructor(message: string, readonly usage: string);
}
// The parsed command. `to` is the normal form: an address, or the 10 digits.
type Parsed = { command: 'send-test-email' | 'send-test-sms'; to: string; reason: string };
// The audit row, then 1 try. `kind` gives the event names: test_email_* or test_sms_*.
interface TestSend {
  kind: 'test_email' | 'test_sms';
  action: string;
  provider: string;
  recipientMasked: string;
  reason: string;
  reference: string;
  send(): Promise<SendResult>;
}
async function auditAndSend(
  test: TestSend,
  audit: (context: AuditContext) => Promise<void>,
  io: NotifyCliIo,
): Promise<number>;
```

Lines of the SMS command. `<masked>` is `maskRecipient('sms', normal)`. The other parts are those
of package 1.

<!-- prettier-ignore -->
| Result | Stream | Line | Exit |
| --- | --- | --- | --- |
| Accepted | out | `{"event":"test_sms_accepted","provider":"<provider>","recipient":"<masked>","providerMessageId":"<id>","reference":"<reference>"}` | 0 |
| Send error | err | `{"event":"test_sms_failed","error":"<code>","reference":"<reference>"}` | 1 |
| Audit row not written | err | `{"event":"test_sms_failed","error":"audit_log_error","cause":"<cause>"}` | 1 |
| Usage error | err | `<message>. usage: send-test-sms --to <10 digit mobile number> --reason <text>` | 1 |
| Bad setting (`ConfigError`) | err | `error.message` (the names only) | 1 |
| `SMS_ADAPTER=fake` | err | `the fake adapter sends nothing: set SMS_ADAPTER to relay` | 1 |
| Other error | err | `unexpected error: <errorName of errorFields>` | 1 |

The usage messages are those of package 1.

- [ ] **Step 1: Write the failing tests.**

  `run(args, env, deps)` calls `runNotifyCli` and gives `{ code, out, err }`. `REASON` is
  `'R1-110 staging check'`. `ARGS` is `['send-test-sms', '--to', NUMBER, '--reason', REASON]`.

  `packages/notify/test/cli-sms.unit.test.ts` (no database: `CLI_ENV` is `ENV` plus
  `CENTRAL_DATABASE_URL: 'postgres://prb_app:pw-unit@127.0.0.1:1/prb_central'`; the fake audit
  function and the fake SMS adapter with the provider `'relay'` count their calls):
  - `TC-R1-110-69` (`it.each`): `--to` (a) missing: `option --to is missing`; (b) `5876500001`;
    (c) `987650000`; (d) `98765000011`; (e) `known@example.test`; (f) `9876500001,9876500002`;
    (g) `৯৮৭৬৫০০০০১`: `option --to is not valid`. `--reason` (h) missing:
    `option --reason is missing`; (i) `'  '`; (j) 1001 characters; (k) `'a\nb'`; (l)
    `'check of 9876500001'`; (m) `'check of 919876500001'`; (n) `'check of +919876500001'`;
    (o) `'password pw-unit'`; and, R8, (q) `'check of 98765 00001'` and `'check of 98765-00001'`:
    `option --reason is not valid`. (p) `[...ARGS, '--text', 'abc']`: `unknown option --text`. Each
    one: `code` 1, `out` empty, `err` equals ``[`${message}. ${SMS_USAGE}`]``, the line does not
    contain the value of the bad option, 0 audit calls, 0 sends. Then: a reason of 1 character and
    of 1000 characters give `code` 0, 1 audit call and 1 send; the sent message `toStrictEqual`
    `{ to: '+919876500001', text: TEST_TEXT, dltTemplateId: DLT_ID, header: 'WBPRBR', entityId: '1001000000000000001', unicode: false }`.
  - `TC-R1-110-70`: with the fake audit function and no `smsAdapter`. (a) `SMS_ADAPTER: 'fake'`:
    `err` equals `['the fake adapter sends nothing: set SMS_ADAPTER to relay']`. (b) no
    `SMS_RELAY_URL`: the 1 line contains `SMS_RELAY_URL`. (c) no `CENTRAL_DATABASE_URL`: the 1 line
    contains `CENTRAL_DATABASE_URL`. Each one: `code` 1, 0 audit calls, `out` empty. In (b) and (c)
    the line does not contain `pw-unit`, `sms-relay.example.test` or `NUMBER`.

  `packages/notify/test/cli-sms.test.ts` (integration: `startAuditWorld()` and `stateA()` in
  `beforeAll`; `CENTRAL_DATABASE_URL` is `audit.appUrl`; `deps.smsAdapter` is the relay adapter on
  a new stub, `timeoutMs` 300 if the test gives no other value; no `deps.audit`). `events()` reads,
  as admin, `select * from audit_event where action = 'notification.test_sms' order by id`.
  `expectNoLeakText(text)`: no `NUMBER`, `TEST_TEXT`, `APP_PASSWORD`, `audit.appUrl`, `relay-echo`,
  `stub.url.slice('http://'.length)`.
  - `TC-R1-110-66` (`it.each`: `--to` (a) `'9876500001'`; (b) `'+91 98765-00001'`): `timeoutMs` 5000. The answer function first counts the rows of `events()`, keeps the count, then answers as
    `relayGood()`. `code` 0. The kept count is the count before plus 1. `events()` has exactly 1
    new row: `action` `'notification.test_sms'`, `actor_role` `'system'`, `actor_id` null, `ip`
    null, `reason` `REASON`, `new_value` `toStrictEqual`
    `{ provider: 'relay', recipientMasked: '98******01' }`. `bodyOf` of the 1 request
    `toStrictEqual`
    `{ Data: { senderId: 'WBPRBR#1207166005457296983#implicit', template_id: null, message: TEST_TEXT, mobileNumbers: '9876500001' } }`.
    The count of `notification_log` rows does not change. `out` has 1 line; its JSON equals
    `{ event: 'test_sms_accepted', provider: 'relay', recipient: '98******01', providerMessageId: 'msg-1.A_b', reference }`
    with `reference` = the `request_id` of the row. `err` is empty. `expectNoLeakText` on
    `out.join('\n')` and on `JSON.stringify(row)`.
  - `TC-R1-110-67` (`it.each`): (a) 403: `'sms_relay_ip_refused'`; (b) 400:
    `'permanent_send_error'`; (c) 503 and (d) no answer: `'transient_send_error'`; (e) 200 with
    `'{}'`: `'sms_relay_not_accepted'`. The bodies of (a) to (c) are `relayEcho(request)`. `code`
    1. `stub.requests` has length 1. `out` is empty. The JSON of the 1 `err` line equals
       `{ event: 'test_sms_failed', error, reference }` with `reference` = the `request_id` of the new
       row. No line contains `accepted`. `events()` has 1 new row. `expectNoLeakText` on all lines.
  - `TC-R1-110-68` (`it.each`): `CENTRAL_DATABASE_URL` (a)
    `audit.urlFor('prb_app', APP_PASSWORD, 'prb_central')` with the port changed to
    `await freePort()`; (b) after `await audit.sqlUser1()`:
    `audit.urlFor(SQL_USER_1.user, SQL_USER_1.password, 'prb_central')` (a member of `prb_read`).
    `code` 1. `stub.requests` has length 0. `events()` has no new row. The JSON of the 1 `err` line
    has `event` `'test_sms_failed'` and `error` `'audit_log_error'`. No line contains the URL, the
    password of the URL or `NUMBER`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/cli-sms.unit.test.ts test/cli-sms.test.ts`
  Expected: FAIL. Each run gives the line
  `unknown command. usage: send-test-email --to <address> --reason <text>`.

  Run: `pnpm --filter @prb/notify typecheck`
  Expected: FAIL. TS2353: `smsAdapter` is not in `NotifyCliDeps`.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-66 to TC-R1-110-70`

- [ ] **Step 4: Write the code** in `run-cli.ts`. Update the head comment: 2 commands; the SMS
      command is the staging check of the points that the company team did not confirm.
  1. `OPTIONS`, `unknownOption`, `normalReason`, `urlPassword`, `redact`, `holdsSecret`,
     `centralDatabaseUrl`, `writeAudit` and `sendErrorCode` do not change.
  2. `parse(argv): Parsed`. `fallback` is `SMS_USAGE` when the first argument (after a first `--`)
     is `send-test-sms`, else `USAGE` (R9). `unknown option` and `the arguments are not valid` use
     `fallback`. The 1 positional must be `send-test-email` or `send-test-sms`: else
     `new UsageError('unknown command', USAGE)`. More than 1 positional is `the arguments are not
valid` with the usage line of the command. Each later error uses the usage line of the
     command. `--to`: `normalEmail(value)` for the e-mail command; for the SMS command
     `normalizeRecipient('sms', value)` in a `try` (the rule of today: the 10 digits); a
     `NotifyError` gives `option --to is not valid`. `--reason`: `normalReason`.
  3. `runNotifyCli`: the `catch` prints `` `${error.message}. ${error.usage}` `` for a
     `UsageError`. After the parse: `secrets.push(to)`, then the reason check of today with the
     usage line of the command. For the SMS command also refuse the reason when
     `reason.replace(/[\s-]/g, '').includes(to)` (R8).
  4. The e-mail command: the code of today, through the general `auditAndSend` with `kind`
     `'test_email'` and `action` `ACTION`. Its lines do not change.
  5. The SMS command, in this order: `loadNotifyConfig(env)`; `config.smsAdapter === 'fake'` gives
     `FAKE_LINE`, exit 1; `centralDatabaseUrl(env)`; the adapter is `deps.smsAdapter`, or
     `createAdapters(config).sms` (call `close()` in a `finally`); the reference; then
     `auditAndSend` with `kind` `'test_sms'`, `action` `SMS_ACTION`, `provider: adapter.provider`,
     `recipientMasked: maskRecipient('sms', to)`, and
     `send: () => adapter.send({ to: smsAddress(to), text: TEST_SMS_TEXT, dltTemplateId: TEST_SMS_DLT_ID, header: TEST_SMS_HEADER, entityId: config.smsDltEntityId, unicode: false })`.
     The audit context is P10 of package 1 with the new action. Exactly 1 call of `send`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test`, then `pnpm --filter @prb/repo-tests test`
  Expected: PASS, line coverage of `@prb/notify` 80 % or more. `test/cli.unit.test.ts` and
  `test/cli.test.ts` (TC-R1-110-32 to -37, -41) pass with no change.

- [ ] **Step 6: Commit.** `feat: command send-test-sms of @prb/notify with an audit row (R1-110)`

---

## Task 4: The repository tests, the operator document, `.env.example` and the roadmap

**Files:**

- Create: `packages/repo-tests/src/sms-relay.test.ts`
- Modify: `packages/repo-tests/src/zeptomail.test.ts`, `.env.example`, `README.md`, `ROADMAP.md`

- [ ] **Step 1: Write the failing tests** in `packages/repo-tests/src/sms-relay.test.ts`. Copy the
      helpers `gitFiles`, `text` and `flatRows` of `zeptomail.test.ts`.
  - `TC-R1-110-71`: `word` is `['eiipl', 'notification'].join('-')`. The files of
    `git ls-files -- packages apps` that exist and are smaller than 2 MB: there are more than 100,
    and no file has `word` (compare in lower case). The failure message names the files only.
  - `TC-R1-110-72`: the lines of `.env.example` that contain `SMS_RELAY_URL=` equal
    `['# SMS_RELAY_URL=']`. `parseEnv` of the file has no name `SMS_RELAY_URL`. No `.ts`, `.tsx`,
    `.js`, `.mjs` or `.json` file of `git ls-files -- apps` contains `send-test-sms`. No file of
    `apps/api/src` and `apps/otp/src` contains `createSmsRelayAdapter`.
    `packages/notify/src/index.ts` does not contain `run-cli` and does not contain `http-post`.
  - `TC-R1-110-73`: `section` is the README text from `\n## OTP and notifications\n` to the next
    `\n## `. `relay` is the text of `section` from `\n#### SMS relay\n` to the next `\n### ` or
    `\n#### `, and `flat` is `relay.replace(/\s+/g, ' ')`. In `section`: 1 line starts with
    `` | `SMS_RELAY_URL` ``; the line that starts with `` | `SMS_ADAPTER` `` contains
    `` `relay` ``; 1 line starts with `` | `sms` | `relay` ``; `section` does not contain
    `There is no real SMS adapter yet`. `flat` contains each of: `sms_relay_ip_refused`,
    `sms_relay_not_accepted`, `sms_template_not_registered`,
    `pnpm --filter @prb/notify cli send-test-sms`, `notification.test_sms`,
    `fixed outgoing IP address`, `When the relay does not answer`,
    `can get the same SMS 2 times`, `Accepted is not delivered`,
    `Do not use the relay for candidates before package 2`.

  In `packages/repo-tests/src/zeptomail.test.ts` (TC-R1-110-39): remove only the list entry
  `'There is no real SMS adapter yet'`. The sentence is false after this package (S11).
  TC-R1-110-73 checks the new state.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/sms-relay.test.ts`
  Expected: FAIL in TC-R1-110-72 (`.env.example` has no line `# SMS_RELAY_URL=`) and in
  TC-R1-110-73 (the README has no row `SMS_RELAY_URL`). TC-R1-110-71 pins a state that exists: it
  passes at once.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-71 to TC-R1-110-73`. The commit text also says:
      "TC-R1-110-39: the assertion of the sentence 'There is no real SMS adapter yet' is removed,
      because package 3 adds the adapter".

- [ ] **Step 4: Write the documents.**
  1. `.env.example`: the comment of `SMS_ADAPTER` becomes "SMS_ADAPTER: fake or relay". After the
     2 ZeptoMail lines add comment lines: the setting is required with SMS_ADAPTER=relay and
     ignored with fake; it is the `https:` origin of the SMS relay, with no path; with relay,
     SMS_DLT_ENTITY_ID is optional. Then the line `# SMS_RELAY_URL=`. No value, and no hostname.
     `SMS_ADAPTER=fake` and `SMS_DLT_ENTITY_ID=...` stay.
  2. `README.md`, section "OTP and notifications":
     - Settings table: `SMS_ADAPTER` is `fake` or `relay`. A new row after it: `SMS_RELAY_URL`
       (required with `SMS_ADAPTER=relay`, ignored with `fake`; no default; an `https://` origin:
       a host name and an optional port, with no path, user, query or fragment; the code adds
       `/api/Notification/send-smsserv-php`; worker only). `SMS_DLT_ENTITY_ID`: required with
       `fake`; optional with `relay` (the relay does not use it; not set gives an empty value; a
       set value must have 19 digits, and an empty value is refused).
     - Retry table: the transient row gets "also an SMS relay connection error, time-out (10 s),
       answer 429 or 5xx". The permanent row gets `sms_relay_ip_refused` (answer 403),
       `sms_relay_not_accepted` (a 2xx answer without the status `OK`),
       `sms_template_not_registered` (the template has no registered header) and "also each other
       SMS relay answer 3xx or 4xx".
     - Adapters table: a new row for the channel `sms`, the adapter `relay` and the provider
       `relay`. Its use: the SMS relay (`SMS_RELAY_URL`), with a link to the new section.
     - Correct the sentences that are now false:
       - the paragraph of `NOTIFY_ALLOW_FAKE_SENDERS` and the row
         `notification_fake_senders_enabled`: "no real SMS goes out" becomes "an adapter `fake` or
         `memory` sends no real message";
       - the paragraph "There is no real SMS adapter yet ...": a production worker sets
         `SMS_ADAPTER=relay` and `EMAIL_ADAPTER` to `zeptomail` or `smtp`, and starts without
         `NOTIFY_ALLOW_FAKE_SENDERS`. Until package 2 of R1-110, the relay adapter sends no portal
         SMS (see the new section). Keep the sentences about a worker with no adapter setting
         (`notification_worker_disabled`) and about only 1 adapter setting. Do not write
         "package 3 adds".
     - New section `#### SMS relay` after the section `#### ZeptoMail`, short, with these points:
       - the request: `POST <SMS_RELAY_URL>/api/Notification/send-smsserv-php`, JSON, no login.
         `senderId` is `<header>#<DLT template ID>#implicit`. The number has 10 digits. No redirect
         is followed, the time limit is 10 s, and at most 64 KiB of the answer is read;
       - the fixed outgoing IP address: the relay has no login and permits only the IP addresses
         on its list. The worker needs a fixed outgoing IP address (R1-32), and the company team
         puts it on the list. `sms_relay_ip_refused` (answer 403): the address is not on the list.
         There is no retry;
       - "Accepted is not delivered": `sent` in `notification_log` means that the relay answered
         2xx with the status `OK`. `provider_message_id` is the `msgid` of the relay, or
         `unknown`. The portal does not get a delivery report;
       - the second message: after a time-out the worker tries again, and the relay has no request
         ID. Thus 1 person can get the same SMS 2 times;
       - "When the relay does not answer": each job tries again (`notification_retry` with
         `transient_send_error`), then gets 1 row `failed`. A failed OTP is not sent later: the
         person asks again. Check the outgoing HTTPS of the worker, then tell the company team;
       - `sms_relay_not_accepted`: the relay answered 2xx without the status `OK`. There is no
         retry, because the relay could have accepted the message;
       - the guard: the adapter sends only a message with the header `WBPRBR`. The present
         templates have a test header, so each portal SMS gets 1 row `failed` with
         `sms_template_not_registered`, with no request and no retry. The e-mail goes out, and the
         action of the candidate does not fail. "Do not use the relay for candidates before
         package 2 of R1-110." Package 2 puts the approved texts in the templates;
       - the speed: `NOTIFY_CONCURRENCY` is the only control of the count of requests at the same
         time in 1 worker process. The relay has no speed limit;
       - the test command: `pnpm --filter @prb/notify cli send-test-sms --to <10 digit mobile number> --reason <text>`
         (in the worker container: `node node_modules/@prb/notify/dist/cli.js send-test-sms ...`).
         It uses the settings of the worker and `CENTRAL_DATABASE_URL`, and refuses
         `SMS_ADAPTER=fake`. It first writes 1 `audit_event` row (`notification.test_sms`, with the
         reason, the provider and the masked number); without the row, nothing is sent. The reason
         must not have the number or a key. It sends 1 fixed approved text with the word `TEST`,
         tries 1 time, writes no `notification_log` row, and prints 1 JSON line
         (`test_sms_accepted` or `test_sms_failed`, the table of Task 3). `reference` is the
         `request_id` of the audit row; the relay does not get it. `pnpm` prints the full command
         line with the number. Use this command on staging to check the number format and the
         answer of the relay.
  3. `ROADMAP.md`: change only the R1-110 row. State `building`. The plan cell also gets the links
     to `R1-110-sms-relay.brief.md`, this plan and `R1-110-sms-relay.test-cases.md`. See open
     point 9 for the width of the state column: do not change another row.

- [ ] **Step 5: Run the tests and the static checks.**

  Run: `pnpm --filter @prb/repo-tests test`, then `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`
  Expected: PASS. TC-R1-05-78, TC-R1-110-38 and TC-R1-110-40 pass with no change of their files.

- [ ] **Step 6: Commit.**
      `feat: operator document and settings comments of the SMS relay adapter (R1-110)`

---

## Test case map

<!-- prettier-ignore -->
| Task | Test cases |
| --- | --- |
| 1 | TC-R1-110-48 to TC-R1-110-60 |
| 2 | TC-R1-110-42 to TC-R1-110-47, TC-R1-110-61 to TC-R1-110-65 |
| 3 | TC-R1-110-66 to TC-R1-110-70 |
| 4 | TC-R1-110-71 to TC-R1-110-73 |

All 32 test cases have a task. TC-R1-110-75 and TC-R1-110-76 came later, with the
answers of the company team and of the owner.

## Open points

These points go into the text of the pull request. The company team answered some of them on
2026-12-23. The operator checks points 1 and 2 on staging with `send-test-sms`. No task waits for
them.

1. **The production address.** Open. The brief has only the address of the legacy code, not
   confirmed. `SMS_RELAY_URL` has no default, and no file of `packages/` and `apps/` has a hostname.
2. **Examples of the answers.** Answered for the success answer: the team gave a sample, and
   `acceptedId` accepts it (TC-R1-110-75). Open: a sample of an error answer; the
   status for an IP address that is not on the list (403 is an assumption). `acceptedId` is the only
   place to change.
3. **The number format.** Answered: 10 digits, as built.
4. **The speed limit.** Answered: the relay has no limit and passes each message to the SMS gateway
   at once. A limit must be in the portal. The worker has none for SMS: `NOTIFY_CONCURRENCY`
   (default 20, for SMS and e-mail together, for each worker process) limits only the jobs at the
   same time. The owner chose no limit, also not later. Accepted risk: if the gateway refuses
   many SMS at one time, some can be lost.
5. **Does the relay keep the texts?** Answered by the team: the relay does not store the text. The
   answer does not include the SMS gateway behind the relay.
6. **The IP list is the only protection of the relay.** There is no login and no key. Each system
   that has an address of the list can send an SMS with the header of the Board.
   The owner accepted this for the EFR drive. A key for each caller comes after the go-live.
7. **The relay sees each OTP**, and each mobile number, in clear text.
8. **`msgid` is untrusted.** S5 accepts a string of the permitted characters. If the relay gives
   the mobile number as `msgid`, the number goes into `notification_log.provider_message_id` and
   into the line of the command. Proposal for the lead: `unknown` when `msgid` has the 10 digits of
   the number. Not in this plan, because S5 is closed.
9. **The state column of `ROADMAP.md`.** The column of the table "M0 Platform" has the width of
   `` `review` `` (8 characters). `` `building` `` has 10 characters, so `pnpm format:check` wants
   a new width for each row of the table. S11 says: only the R1-110 row, and keep the width. The 2
   rules cannot both be true with `building`. Proposal: keep the state `review` (pull request 1 of
   the item is open, which is the meaning of `review`), or the lead accepts the new width.
   The item text of the row ("a direct connection to the SMS provider") is also false now: the
   lead decides on its text.
10. **Planner additions to the test cases:** R6 (2 assertions in TC-R1-110-49) and R8 (case (q) in
    TC-R1-110-69). R3 has no test.
11. **Format check.** The planner had no shell. Run `pnpm exec prettier --check` on this file
    before the first commit, and accept its changes of white space.

## Design conflicts

None.
