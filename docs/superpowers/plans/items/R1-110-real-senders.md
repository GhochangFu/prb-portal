# R1-110 Real Senders, Package 1 (ZeptoMail E-mail Adapter) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. It covers package 1 only. Packages 2 and 3 (SMS) get their own tasks later.

- Brief: [R1-110-real-senders.brief.md](R1-110-real-senders.brief.md)
- Test cases: [R1-110-real-senders.test-cases.md](R1-110-real-senders.test-cases.md) (TC-R1-110-01
  to TC-R1-110-40)

**Goal:** The worker can send e-mail through the ZeptoMail API (`EMAIL_ADAPTER=zeptomail`). An
operator can send 1 test message with a command that writes an audit row first.

**Architecture:** A new adapter file in `packages/notify` implements the interface `EmailAdapter`
with the built-in `fetch`. `loadNotifyConfig` reads 2 new settings, and `createAdapters` builds the
adapter. The processor gives the job ID to the e-mail adapter as `reference`. A new `cli` script of
`packages/notify` sends 1 test message. `apps/worker` gets no code change.

**Tech Stack:** TypeScript, Node.js 24 (`fetch`, `AbortSignal`, `node:http` for the test stub),
Zod, Kysely, `@prb/audit` (`withAudit`), BullMQ, Vitest, Testcontainers. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (audit log), §16 (security),
§17 (a change of provider is a configuration change), §18 (notifications). Lead decisions L1 to L10
of 2026-12-23.

## Global Constraints

- No secret in code, configuration files, tables, logs or test fixtures (§16). Each key of a test
  is made at run time with `testPassword('zeptomail')` of `@prb/testing`. No file has a key as a
  literal.
- No test, CI job or session calls a real provider. Each test uses a stub server on `127.0.0.1`.
- Every data change writes to the audit log (§14). This package has 2 data changes:
  - a `notification_log` row of the worker: owner decision O5 says that it gets no audit row.
    TC-R1-110-27 shows it;
  - the `audit_event` row of the test command. TC-R1-110-32 shows it.
- Each endpoint checks the login and the permission on the server (§16). This package adds no
  endpoint. TC-R1-110-40 shows that the command is not a route. TC-R1-110-34 (c) is the test for a
  caller without the permission: a database login that cannot insert an audit row sends nothing.
- Error texts and log lines show no technical detail (§16): no key, address, text, code or answer.
- No dynamic SQL. The new code adds no SQL text: it uses `withAudit`.
- **Do not change** `packages/notify/src/templates.ts` (R1-105 changes it).
  `packages/notify/src/index.ts` gets exactly 1 new line.
- Do not change these test files of other items: `packages/notify/test/config.unit.test.ts`,
  `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/src/notify-boundaries.test.ts`.
  They must pass as they are.
- Each file passes `pnpm format:check`, `pnpm lint` and `pnpm typecheck`.
- Commit messages: `test(red): <test case IDs>` and `feat: <text>`. The tasks run one after the
  other on the branch `item/R1-110-real-senders`. Push only to that branch.

## Review Focus

No line of the Review Focus of the build plan names R1-110. The security points of the brief are in
these test steps:

<!-- prettier-ignore -->
| Point of the brief ("Security review") | Test cases |
| --- | --- |
| The key is in no log, error, image or repository file | TC-R1-110-03, -13 to -17, -24, -27 to -30, -38 |
| A retry after a timeout can send a message 2 times | TC-R1-110-28, and the README text of TC-R1-110-39 |
| The provider answer is untrusted text | TC-R1-110-20, -22, -23 |
| `NOTIFY_ALLOW_FAKE_SENDERS` stays off in production | TC-R1-110-06 |

## Planner decisions

<!-- prettier-ignore -->
| ID | Decision |
| --- | --- |
| P1 | **A ZeptoMail setting is read only with `EMAIL_ADAPTER=zeptomail`.** With `memory` or `smtp`, a bad or good value of the 2 settings is ignored and is not in the result (L1 "ignored"). Thus an old key in the environment does not stop a worker that uses SMTP, and the list of result keys of TC-R1-05-26 does not change. |
| P2 | **The URL rule is 1 pattern:** `^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?\/?$`, and `URL.canParse`. The result holds `new URL(value).origin` (no `/` at the end). The pattern refuses user info, a path, a query, a fragment, a space and a line break. An IPv6 host is refused. |
| P3 | **The key rule is 1 pattern:** `^[\x21-\x7e]{16,1024}$`. |
| P4 | **The messages of the 2 new errors are their codes** (`zeptomail_key_refused`, `zeptomail_unexpected_answer`), as `smtp_tls_required`. |
| P5 | **The adapter does not read the body of an answer that is not 2xx.** It cancels the body. The status is sufficient for the error class. |
| P6 | **1 time limit for the full call:** `AbortSignal.timeout(timeoutMs)`, joined with an own `AbortController` (`AbortSignal.any`). The adapter aborts the own controller when the body is larger than 64 KiB, so that the connection closes. |
| P7 | **The stub for the worker tests is a copy** in `apps/worker/test/zeptomail-stub.ts`, as `apps/worker/test/notify-world.ts` is the worker copy of the notify world. L6 puts the first copy in `packages/notify/test/support`. |
| P8 | **The command is not an export of `@prb/notify`.** Tests import `../src/run-cli.js`. Thus no app can import it (TC-R1-110-40). |
| P9 | **The command writes JSON lines**, as `reset-super-admin-2fa` does. A usage error is a text line with the usage, as in `packages/staff/src/run-cli.ts`. The exact lines are in Task 4. |
| P10 | **The audit row of the command:** `actorId` null, `actorRole` `system`, `ip` null, `action` `notification.test_email`, `reason` = the trimmed `--reason`, `requestId` = the reference, `newValue` `{ provider, recipientMasked }`. No `objectType` and no `objectId`. The staff command has no operator option, so this command has none. |
| P11 | **`--reason`:** trimmed, 1 to 1,000 code points, no control character (`/\p{Cc}/u`). This is the rule of `recordOptions` of `packages/drive-config`. |
| P12 | **The command permits `smtp`** (it is "the email adapter of the settings") and refuses only `memory`. |
| P13 | **Key text in the repository:** the repository test looks for `Zoho-enczapikey`, 1 space, then 16 or more characters of `[A-Za-z0-9+/=_-]`. Documents write `Zoho-enczapikey <key>`. Code writes the header with a template text and `${apiKey}`. The test builds its pattern from 2 parts, so that the test file does not match itself. |

## File structure

<!-- prettier-ignore -->
| File | Change |
| --- | --- |
| `packages/notify/src/adapters/zeptomail.ts` | New. The adapter. |
| `packages/notify/src/adapters/types.ts` | `EmailMessage.reference?: string`. |
| `packages/notify/src/errors.ts` | 2 new values of `PermanentSendCode`. |
| `packages/notify/src/config.ts` | The 2 settings, `emailAdapter` `'zeptomail'`. |
| `packages/notify/src/adapters/factory.ts` | The `zeptomail` branch. |
| `packages/notify/src/index.ts` | 1 line: the export of `createZeptomailEmailAdapter`. |
| `packages/notify/src/processor.ts` | `reference: jobId` for the e-mail channel. |
| `packages/notify/src/run-cli.ts`, `packages/notify/src/cli.ts` | New. The command `send-test-email`. |
| `packages/notify/package.json` | Script `cli`. |
| `packages/notify/test/support/zeptomail-stub.ts` | New. The stub server. |
| `packages/notify/test/support/mailpit-api.ts` | New function `mailpitRaw`. |
| `packages/notify/test/zeptomail.unit.test.ts` | New. TC-R1-110-09 to -24. |
| `packages/notify/test/smtp.test.ts` | 1 new test: TC-R1-110-26. |
| `packages/notify/test/zeptomail-config.unit.test.ts` | New. TC-R1-110-01 to -06, -08. |
| `packages/notify/test/processor-reference.unit.test.ts` | New. TC-R1-110-25. |
| `packages/notify/test/cli.unit.test.ts` | New. TC-R1-110-35, -36. |
| `packages/notify/test/cli.test.ts` | New. TC-R1-110-32, -33, -34, -37. |
| `apps/worker/test/config.test.ts` | 1 new test: TC-R1-110-07. |
| `apps/worker/test/zeptomail-stub.ts` | New. The worker copy of the stub (P7). |
| `apps/worker/test/notify-world.ts` | `WorkerChanges.emailAdapter`, `auditCounts()`, `dump()`. |
| `apps/worker/test/notification-zeptomail.test.ts` | New. TC-R1-110-27 to -31. |
| `packages/repo-tests/src/zeptomail.test.ts` | New. TC-R1-110-38, -39, -40. |
| `.env.example`, `README.md`, `ROADMAP.md` | Task 5. |

## Values of the tests

The names are those of the test-case file ("Values for all cases").

<!-- prettier-ignore -->
```ts
const KEY = testPassword('zeptomail'); // 'zeptomail-' and 24 hex characters
const TO = 'known@example.test';
const REFERENCE = '11111111-1111-4111-8111-111111111111';
const MESSAGE = {
  to: TO,
  from: 'no-reply@prb.example.test',
  subject: 'WBPRB: your OTP for registration',
  text: '482913 is your OTP',
  reference: REFERENCE,
};
const ENV = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  EMAIL_ADAPTER: 'zeptomail',
  ZEPTOMAIL_API_KEY: KEY,
  ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
};
```

`expectNoLeak(error, more = [])`: for each text of `error.message`, `String(error)`,
`JSON.stringify(error)` and `error.stack`, the text does not contain `KEY`, `TO`, `482913`,
`482913 is your OTP`, `TM_3004`, `Invalid request`, the host and port of the stub, or a value of
`more`. `error.cause` is `undefined`.

---

## Task 1: The adapter, the stub and the error codes

**Files:**

- Create: `packages/notify/test/support/zeptomail-stub.ts`,
  `packages/notify/test/zeptomail.unit.test.ts`, `packages/notify/src/adapters/zeptomail.ts`
- Modify: `packages/notify/test/support/mailpit-api.ts`, `packages/notify/test/smtp.test.ts`,
  `packages/notify/src/adapters/types.ts`, `packages/notify/src/errors.ts`,
  `packages/notify/src/index.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/adapters/types.ts
export interface EmailMessage {
  to: string;
  from: string;
  subject: string;
  text: string;
  // An own reference of the message (the job ID). An adapter can send it to the provider, so that
  // the operator finds the message there. It is not a duplicate protection.
  reference?: string;
}

// packages/notify/src/errors.ts
export type PermanentSendCode =
  | 'permanent_send_error'
  | 'smtp_tls_required'
  | 'zeptomail_key_refused'
  | 'zeptomail_unexpected_answer';

// packages/notify/src/adapters/zeptomail.ts
export const ZEPTOMAIL_TIMEOUT_MS = 10_000;
export const ZEPTOMAIL_ANSWER_MAX_BYTES = 65_536;
export function createZeptomailEmailAdapter(options: {
  baseUrl: string; // an origin, with or without a `/` at the end. No check of the scheme.
  apiKey: string;
  timeoutMs?: number; // default ZEPTOMAIL_TIMEOUT_MS
}): EmailAdapter & { readonly timeoutMs: number };

// packages/notify/src/index.ts, after the line of createSmtpEmailAdapter
export { createZeptomailEmailAdapter } from './adapters/zeptomail.js';

// packages/notify/test/support/zeptomail-stub.ts (a test support file, not a test)
export interface StubRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string; // UTF-8
}
export type StubAnswer = (
  request: StubRequest,
  response: ServerResponse,
  index: number, // 0 for the first request
) => void | Promise<void>;
export interface ZeptomailStub {
  readonly url: string; // http://127.0.0.1:<port>
  readonly requests: StubRequest[];
  closedSockets(): number; // the count of the sockets that are closed
  answer(next: StubAnswer): void; // the answer of each later request
  close(): Promise<void>; // destroys each open socket, then closes the server
}
export const GOOD_REQUEST_ID = 'req-1.A_b';
// HTTP 201 with the body GOOD of the test cases. Default GOOD_REQUEST_ID. With `undefined` given
// as the value, the body has no `request_id`.
export function good(...requestId: [unknown?]): StubAnswer;
export function answerWith(
  status: number,
  body?: string,
  headers?: Record<string, string>,
): StubAnswer;
// {"data":{"error_code":"TM_3004","message":"Invalid request <authorization> <to> <textbody>"},"message":"error"}
export function apiError(request: StubRequest): string;
export function bodyOf(request: StubRequest): Record<string, unknown>; // JSON.parse of the body
export function startZeptomailStub(answer?: StubAnswer): Promise<ZeptomailStub>; // default good()

// packages/notify/test/support/mailpit-api.ts: GET <apiUrl>/api/v1/message/<id>/raw
export async function mailpitRaw(apiUrl: string, id: string): Promise<string>;
```

The stub uses `createServer` of `node:http` and `server.listen(0, '127.0.0.1')`. It reads the full
request body before it calls the answer function.

- [ ] **Step 1: Write the stub and the failing tests.**

  In `packages/notify/test/zeptomail.unit.test.ts`. `ADAPTER` is
  `createZeptomailEmailAdapter({ baseUrl: stub.url, apiKey: KEY, timeoutMs: 300 })`. An `afterEach`
  closes each stub. Each test name starts with its ID.
  - `TC-R1-110-09`: stub `good()`. `await ADAPTER.send(MESSAGE)` equals
    `{ providerMessageId: 'req-1.A_b' }`. `ADAPTER.provider` is `'zeptomail'`. `stub.requests` has
    length 1: `method` `'POST'`, `path` `'/v1.1/email'`, `headers.authorization` is the text
    `Zoho-enczapikey`, 1 space and `KEY`, `headers['content-type']` is `'application/json'`.
    `bodyOf` `toStrictEqual`
    `{ from: { address: 'no-reply@prb.example.test' }, to: [{ email_address: { address: TO } }], subject: MESSAGE.subject, textbody: MESSAGE.text, track_clicks: false, track_opens: false, client_reference: REFERENCE }`.
    Thus there is no `htmlbody`.
  - `TC-R1-110-10`: send `MESSAGE` without `reference`. It resolves. `Object.keys(bodyOf(...))`
    does not contain `'client_reference'`.
  - `TC-R1-110-11`: subject `'আপনার OTP "নিয়োগ"'`, text `'আপনার OTP হল 482913।\n<b>&"\\'`.
    `bodyOf(...).subject` and `.textbody` are equal to the 2 values (`toBe`).
  - `TC-R1-110-12` (`it.each`): `baseUrl` is `stub.url`, and `stub.url` with `'/'` at the end. The
    request `path` is `'/v1.1/email'` for both.
  - `TC-R1-110-13` (`it.each([429, 500, 503, 599])`): the stub answers with the status and
    `apiError(request)`; 429 has the header `Retry-After: 1`. The error is a `TransientSendError`,
    `message` `'zeptomail_transient'`, `code` `'transient_send_error'`. `stub.requests` has length 1.
    `expectNoLeak`.
  - `TC-R1-110-14` (`it.each([400, 403, 404, 408, 428, 430, 499])`): body
    `{"data":{"error_code":"TM_3004","message":"482913 known@example.test"},"message":"error"}`. The
    error is a `PermanentSendError`, `message` `'zeptomail_permanent'`, `code`
    `'permanent_send_error'`. `expectNoLeak`.
  - `TC-R1-110-15` (`it.each`): 401 with (a) `apiError(request)`; (b) the same object under the key
    `error`; (c) no body. `PermanentSendError`, `code` and `message` `'zeptomail_key_refused'`.
    `expectNoLeak`.
  - `TC-R1-110-16` (`it.each([301, 302, 307, 308, 304])`): a second stub. The first stub answers
    with the status and, not for 304, the header `Location` = the URL of the second stub with
    `/v1.1/email`. The error is the permanent error of TC-R1-110-14. `second.requests` has length 0.
  - `TC-R1-110-17`: (a) `baseUrl` is `http://127.0.0.1:` and a port of `freePort()` of
    `@prb/testing`; (b) the answer function calls `response.socket?.destroy()`; (c) the answer
    function writes the head of 201 with the `content-length` of the full GOOD body, writes the
    first 10 bytes, then destroys the socket. Each one: the transient error of TC-R1-110-13.
    `expectNoLeak(error, ['127.0.0.1', port])`.
  - `TC-R1-110-18`: `timeoutMs` 300. (a) The answer function does nothing; (b) it calls
    `response.writeHead(201, { 'content-type': 'application/json' })` and `response.flushHeaders()`
    only; (c) it writes the GOOD body at 1 byte each 50 ms. Each one: the transient error. The time
    from the call to the rejection is `>= 290` and `< 2000` ms.
  - `TC-R1-110-19`: `vi.spyOn(AbortSignal, 'timeout')`. An adapter without `timeoutMs` has
    `timeoutMs` 10_000, and `ZEPTOMAIL_TIMEOUT_MS` is 10_000. After 1 send to a `good()` stub, the
    spy was called with `10_000`. The test does not wait.
  - `TC-R1-110-20` (`it.each`): 201 with the bodies (a) `''`; (b) `'{'`; (c) `'null'`; (d) `'[]'`;
    (e) `'{}'`; (f) `{"data":[]}`; (g) `{"data":{"code":"EM_104"}}`; (h) GOOD with `EM_105`;
    (i) GOOD with `em_104`; (j) `{"data":[{"code":"EM_105"},{"code":"EM_104"}]}`;
    (k) `apiError(request)`; (l) `'<html><body>482913</body></html>'`; and (m) 204 with no body. Each
    one: `PermanentSendError`, `code` and `message` `'zeptomail_unexpected_answer'`. 1 request.
    `expectNoLeak`.
  - `TC-R1-110-21` (`it.each([200, 202])`): the GOOD body. The result is
    `{ providerMessageId: 'req-1.A_b' }`.
  - `TC-R1-110-22`: `timeoutMs` 5000. The GOOD JSON with spaces at the end to (a) 65,536 bytes:
    accepted; (b) 65,537 bytes: the unexpected error; (c) the answer function writes the head of
    201 and then 1024 spaces each 5 ms with no end (it stops when the socket closes): the
    unexpected error in less than 3000 ms, and `stub.closedSockets()` becomes `>= 1` in 2 s.
  - `TC-R1-110-23` (`it.each`): `good(value)` with (a) `'r'`; (b) `'a'.repeat(200)`: the same text.
    (c) `'a'.repeat(201)`; (d) `''`; (e) `undefined`; (f) `5`; (g) `'a b'`; (h) `'x\r\ny'`;
    (i) `'<script>'`; (j) `'known@example.test'`; (k) `'req-1\n'`: `providerMessageId` is
    `'unknown'`, and the send does not throw.
  - `TC-R1-110-24`: `vi.spyOn` on `process.stdout.write`, `process.stderr.write` and
    `console.log`, `info`, `warn`, `error`, `debug`, `trace`. Send `MESSAGE` with the answers
    `good()`, 401, 500, and 201 with `'{'`. No spy was called.

  In `packages/notify/test/smtp.test.ts` add 1 test (do not change the others):
  - `TC-R1-110-26`: `adapter(mailpit.smtpUrl).send({ ...MESSAGE, reference: REFERENCE })` with the
    `MESSAGE` of that file. Mailpit has 1 more message, with `SUBJECT` and `TEXT`.
    `mailpitRaw(mailpit.apiUrl, message.ID)` does not contain `REFERENCE`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/zeptomail.unit.test.ts`
  Expected: FAIL. `createZeptomailEmailAdapter` is not an export of `../src/index.js`.

  Run: `pnpm --filter @prb/notify typecheck`
  Expected: FAIL. TS2353 in `test/smtp.test.ts`: `reference` is not in `EmailMessage`. TC-R1-110-26
  pins a behaviour that exists (the SMTP adapter copies only 4 fields), so the type error is its
  red state.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-09 to TC-R1-110-24, TC-R1-110-26`

- [ ] **Step 4: Write the code.**
  1. `types.ts`, `errors.ts` and `index.ts`: the changes of "Interfaces". Add to the comment of
     `PermanentSendCode`: `zeptomail_key_refused` (the provider answered 401) and
     `zeptomail_unexpected_answer` (a 2xx answer without the success code: a retry could send the
     message again).
  2. `zeptomail.ts`. The head comment gives the rules and the document date (ZeptoMail API document
     "Email sending" and "Error codes", read on 2026-12-23). The adapter never logs. Each error is
     a new error with no `cause`. Rules of `send(message)`:
     - URL: `options.baseUrl` without the `/` characters at its end, then `/v1.1/email`.
     - `fetch(url, { method: 'POST', redirect: 'manual', signal, headers, body })` with the headers
       `authorization: Zoho-enczapikey <apiKey>`, `content-type: application/json`,
       `accept: application/json`. The body is `JSON.stringify` of `from: { address }`,
       `to: [{ email_address: { address } }]`, `subject`, `textbody`, `track_clicks: false`,
       `track_opens: false`, and `client_reference` only when `message.reference !== undefined`.
     - `signal` is `AbortSignal.any([AbortSignal.timeout(timeoutMs), controller.signal])` (P6).
     - `fetch` throws: `new TransientSendError('zeptomail_transient')`.
     - Status not 200 to 299: `await response.body?.cancel()` (ignore its error). Then 401:
       `new PermanentSendError('zeptomail_key_refused', 'zeptomail_key_refused')`. 429 or
       `>= 500`: the transient error. Each other status (also 3xx):
       `new PermanentSendError('zeptomail_permanent')`.
     - Status 200 to 299: read `response.body` with `getReader()`. Add the lengths of the chunks.
       When the sum is more than `ZEPTOMAIL_ANSWER_MAX_BYTES`: `controller.abort()`, then
       `new PermanentSendError('zeptomail_unexpected_answer', 'zeptomail_unexpected_answer')`. A
       `read()` that throws: the transient error. No body: the empty text.
     - Decode as UTF-8 and `JSON.parse` in a `try`. The answer is accepted only when the value is
       an object, `data` is an array, and `data[0]` is an object with `code === 'EM_104'`. Else the
       unexpected error.
     - `providerMessageId`: `request_id` when `typeof request_id === 'string'` and it matches
       `/^[A-Za-z0-9._-]{1,200}$/`. Else `'unknown'`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test` (needs Docker) and `pnpm --filter @prb/notify typecheck`
  Expected: PASS, line coverage 80 % or more.

- [ ] **Step 6: Commit.** `feat: ZeptoMail e-mail adapter of @prb/notify (R1-110)`

---

## Task 2: The settings and the factory

**Files:**

- Create: `packages/notify/test/zeptomail-config.unit.test.ts`
- Modify: `apps/worker/test/config.test.ts`, `packages/notify/src/config.ts`,
  `packages/notify/src/adapters/factory.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/config.ts
export interface NotifyConfig extends OtpConfig {
  // ... the fields of today, with these changes:
  emailAdapter: 'memory' | 'smtp' | 'zeptomail';
  // Only with emailAdapter 'zeptomail'. The key is a secret: never log it.
  zeptomailApiKey?: string;
  zeptomailApiUrl?: string; // an https: origin, with no `/` at the end
}
const ZEPTOMAIL_KEY = /^[\x21-\x7e]{16,1024}$/;
const ZEPTOMAIL_URL = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?\/?$/;
// The origin of a value that matches ZEPTOMAIL_URL and that URL.canParse accepts. Else null.
function zeptomailOrigin(value: string | undefined): string | null;
```

`loadNotifyConfig`, `loadOtpConfig` and `createAdapters` keep their signatures.

- [ ] **Step 1: Write the failing tests.**

  In `packages/notify/test/zeptomail-config.unit.test.ts`. Copy the helpers `configError` and
  `errorTexts` of `config.unit.test.ts`. A key of n characters is made at run time:
  `randomBytes(1024).toString('base64url').slice(0, n)`.
  - `TC-R1-110-01`: `loadNotifyConfig(ENV)` has `emailAdapter` `'zeptomail'`, `zeptomailApiKey`
    `KEY`, `zeptomailApiUrl` `'https://zeptomail.example.test'`. `Object.keys` does not contain
    `'smtpUrl'`.
  - `TC-R1-110-02` (`it.each`): `ENV` with (a) no key; (b) key `''`: `variables` equals
    `['ZEPTOMAIL_API_KEY']`. (c) no URL; (d) URL `''`: `['ZEPTOMAIL_API_URL']`. (e) no key and no
    URL: `['ZEPTOMAIL_API_KEY', 'ZEPTOMAIL_API_URL']`.
  - `TC-R1-110-03` (`it.each`): (a) 16 characters and (b) 1024 characters load, and
    `zeptomailApiKey` is the value. (c) 15; (d) 1025; (e) `'Zoho-enczapikey '` in front of `KEY`;
    (f) `KEY` with a space in the middle; (g) with `'\r\n'` in the middle; (h) with `'\n'` at the
    end; (i) with `é`; (j) with `'\u007f'`: `variables` equals `['ZEPTOMAIL_API_KEY']`, and no text
    of `errorTexts` has the value.
  - `TC-R1-110-04` (`describe.each` on `NODE_ENV` `test`, `development`, and `production` with
    `NOTIFY_ALLOW_FAKE_SENDERS: 'true'`): (a) `https://zeptomail.example.test/` loads with
    `zeptomailApiUrl` `'https://zeptomail.example.test'`; (b) `https://zeptomail.example.test:8443`
    loads with that value. (c) `http://zeptomail.example.test`; (d)
    `https://zeptomail.example.test/v1.1/email`; (e) `https://user:pw-x@zeptomail.example.test`;
    (f) `https://zeptomail.example.test?a=1`; (g) `https://zeptomail.example.test#a`;
    (h) `zeptomail.example.test`; (i) `https://`: `variables` equals `['ZEPTOMAIL_API_URL']`, and no
    text of `errorTexts` has the value.
  - `TC-R1-110-05`: (a) `EMAIL_ADAPTER: 'memory'`; (b) `EMAIL_ADAPTER: 'smtp'` with
    `SMTP_URL: 'smtp://127.0.0.1:1025'`. Each one with and without the 2 ZeptoMail settings: it
    loads, `Object.keys` contains no `'zeptomailApiKey'` and no `'zeptomailApiUrl'`, and no value of
    the result is `KEY`.
  - `TC-R1-110-06`: `ENV` with `NODE_ENV: 'production'` and `NOTIFY_ALLOW_FAKE_SENDERS` (a) not
    set; (b) `'false'`: `variables` equals `['SMS_ADAPTER']`. (c) `'true'`: it loads,
    `allowFakeSenders` is `true`, `emailAdapter` is `'zeptomail'`.
  - `TC-R1-110-08`: (a) `createAdapters(loadNotifyConfig(ENV))`: `email.provider` `'zeptomail'`,
    `sms.provider` `'fake'`, `close()` does not throw. (b) the same settings object without
    `zeptomailApiKey`: `ConfigError` with `variables` `['ZEPTOMAIL_API_KEY']`. (c) without
    `zeptomailApiUrl`: `['ZEPTOMAIL_API_URL']`.

  In `apps/worker/test/config.test.ts` add 1 test, with the worker settings that the file uses:
  - `TC-R1-110-07`: `Object.keys(loadOtpConfig(ENV))` contains no `'zeptomailApiKey'` and no
    `'zeptomailApiUrl'`, and no value of it is `KEY`. The `notify` part of `loadWorkerConfig` (the
    worker settings and `ENV`) has `zeptomailApiKey` `KEY` and `zeptomailApiUrl`
    `'https://zeptomail.example.test'`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/zeptomail-config.unit.test.ts`
  Expected: FAIL. `loadNotifyConfig` throws a `ConfigError` with `EMAIL_ADAPTER` (the value
  `zeptomail` is not in the list). TC-R1-110-05 can pass at once.

  Run: `pnpm --filter @prb/notify build`, then
  `pnpm --filter ./apps/worker exec vitest run test/config.test.ts`
  Expected: FAIL in TC-R1-110-07 for the same cause.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-01 to TC-R1-110-08`

- [ ] **Step 4: Write the code.**
  1. `config.ts`, `notifySchema`: `EMAIL_ADAPTER: z.enum(['memory', 'smtp', 'zeptomail'])`. After
     `SMTP_URL`, in this order: `ZEPTOMAIL_API_KEY: z.string().optional()` and
     `ZEPTOMAIL_API_URL: z.string().optional()`. The schema does not check the 2 values (P1). The
     order of the schema is the order of the names in a `ConfigError`.
  2. `config.ts`: the 2 patterns and `zeptomailOrigin` of "Interfaces" (P2, P3).
  3. `loadNotifyConfig`, after the `SMTP_URL` line, only when `env.EMAIL_ADAPTER === 'zeptomail'`:
     add `'ZEPTOMAIL_API_KEY'` to `bad` when the key is `undefined` or does not match the pattern;
     add `'ZEPTOMAIL_API_URL'` when `zeptomailOrigin` gives `null`. The result gets
     `zeptomailApiKey` and `zeptomailApiUrl` (the origin) only with `zeptomail`. The `https:` rule
     is the same in each `NODE_ENV`. Do not change the `fakeAllowed` lines (L9).
  4. `factory.ts`: with `config.emailAdapter === 'zeptomail'`, throw
     `new ConfigError(['ZEPTOMAIL_API_KEY'])` when the key is `undefined`, then
     `new ConfigError(['ZEPTOMAIL_API_URL'])` when the address is `undefined`. Return
     `{ sms, email: createZeptomailEmailAdapter({ baseUrl, apiKey }), close: () => undefined }`.
  5. Update the comments of `apps/worker/src/config.ts` only if a sentence is now false. No other
     change in `apps/worker/src`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test`, then
  `pnpm --filter ./apps/worker exec vitest run test/config.test.ts`, then
  `pnpm --filter @prb/repo-tests test`
  Expected: PASS. TC-R1-05-26, TC-R1-05-03 (.env.example) and TC-R1-05-78 pass with no change.

- [ ] **Step 6: Commit.**
      `feat: settings EMAIL_ADAPTER=zeptomail, ZEPTOMAIL_API_KEY and ZEPTOMAIL_API_URL (R1-110)`

---

## Task 3: The reference of the processor, and the worker

**Files:**

- Create: `packages/notify/test/processor-reference.unit.test.ts`,
  `apps/worker/test/zeptomail-stub.ts`, `apps/worker/test/notification-zeptomail.test.ts`
- Modify: `apps/worker/test/notify-world.ts`, `packages/notify/src/processor.ts`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/processor.ts (inner function; createNotificationProcessor keeps its signature)
async function send(payload: JobPayload, jobId: string): Promise<SendResult>;
// e-mail: deps.email.send({ to: payload.recipient, from: config.emailFrom, ...rendered, reference: jobId })
// SMS: no change.

// apps/worker/test/notify-world.ts
export interface WorkerChanges {
  templates?: TemplateRegistry;
  memoryEmail?: boolean;
  emailAdapter?: EmailAdapter; // new: the option emailAdapter of W. It wins over memoryEmail.
}
export interface NotifyWorld {
  // ... new:
  // count(*) of audit_event and of audit_change of prb_central, read as admin.
  auditCounts(): Promise<{ event: number; change: number }>;
  dump(): Promise<string>; // dumpRedis of @prb/testing on the admin client
}
```

- [ ] **Step 1: Write the failing tests.**

  `packages/notify/test/processor-reference.unit.test.ts`:
  - `TC-R1-110-25`: `createNotificationProcessor` with the store
    `{ exists: () => Promise.resolve(false), insert: () => Promise.resolve(true) }`,
    `loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() })`, a logger that does nothing,
    `createFakeSmsAdapter()` and `createMemoryEmailAdapter()`. Make 2 jobs with `randomUUID()` and
    `encryptJobPayload(config.notifyJobKey, jobId, payload)`: the registration OTP e-mail to `TO`
    and the registration OTP SMS to `'9876500001'`, each with `variables: { code: '482913' }`,
    `purpose` `'registration'`, `expiresAt` `null`, `queuedAt` an ISO time. Read the 2 template
    codes in `TEMPLATES`. Each job is
    `{ id, name: NOTIFICATION_JOB, data, attemptsMade: 0, opts: { attempts: 1 } }`. Both give
    `{ status: 'sent' }`. `fe.sent[0]?.reference` is the ID of the e-mail job.
    `Object.keys(fs.sent[0] ?? {})` does not contain `'reference'`.

  `apps/worker/test/zeptomail-stub.ts`: the copy of the stub (P7). Its head comment names the first
  copy.

  `apps/worker/test/notification-zeptomail.test.ts`, with `useNotifyWorld()`. For each test: a new
  stub, `KEY`, and `ADAPTER` =
  `createZeptomailEmailAdapter({ baseUrl: stub.url, apiKey: KEY, timeoutMs: 300 })` of
  `@prb/notify`. Call `w.configure` with `EMAIL_ADAPTER: 'zeptomail'`, `ZEPTOMAIL_API_KEY: KEY`,
  `ZEPTOMAIL_API_URL: 'https://zeptomail.example.test'` and the changes of the test, then
  `w.startW({ emailAdapter: ADAPTER })`. Thus the settings pass through `loadWorkerConfig` and
  `createAdapters`, and each request goes to the stub. `requestEmail` and `otpCode` are those of
  `notification-smtp.test.ts`. `leak(text)`: the text does not contain `KEY`, `TO`, the code of the
  job, `'is your OTP'`, `'TM_3004'` or `'Invalid request'`.
  - `TC-R1-110-27`: stub `good()`. Read `auditCounts()` before. Request 1 registration OTP for
    `TO`, `await w.idle()`. `stub.requests` has length 1; its `client_reference` is the job ID (the
    1 key of `w.payloads()`), and its `textbody` contains the code. `w.logRows()` has 1 row:
    `status` `'sent'`, `provider` `'zeptomail'`, `provider_message_id` `'req-1.A_b'`, `attempts` 1,
    `error_code` null, `recipient_masked` `'kn***@example.test'`. `auditCounts()` is equal to the
    value before. `w.events('notification_sent')` has length 1. `leak` on `JSON.stringify(row)`,
    `w.log.text`, and the job of `w.queue.getJob(jobId)`: `JSON.stringify` of its `returnvalue`,
    `failedReason` and `stacktrace`.
  - `TC-R1-110-28`: `NOTIFY_BACKOFF_MS: '100'`. The answer function does nothing for `index` 0 and
    is `good()` for `index` 1. Request 1 OTP, `await w.idle()`. `stub.requests` has length 2; both
    have the same `client_reference` (the job ID) and the same `textbody`.
    `w.events('notification_retry')` has length 1, with `errorCode` `'transient_send_error'`.
    `w.logRows()` has exactly 1 row: `status` `'sent'`, `attempts` 2.
  - `TC-R1-110-29` (`it.each`): `NOTIFY_ATTEMPTS: '4'`. (a) 401 with `apiError(request)`: code
    `'zeptomail_key_refused'`; (b) 400 with `apiError(request)`: `'permanent_send_error'`; (c) 201
    with `'{}'`: `'zeptomail_unexpected_answer'`. Wait until `w.logRows()` has 1 row.
    `stub.requests` has length 1. The row: `status` `'failed'`, `attempts` 1,
    `provider_message_id` null, `error_code` the code. The job of `w.queue.getJob(jobId)` has
    `failedReason` equal to the code. `leak` on the row, `w.log.text`, `failedReason`,
    `stacktrace.join('\n')` and `await w.dump()`.
  - `TC-R1-110-30`: `NOTIFY_ATTEMPTS: '4'`, `NOTIFY_BACKOFF_MS: '100'`. The stub always answers 503
    with `apiError(request)`. Wait until `w.logRows()` has 1 row. `stub.requests` has length 4.
    `w.events('notification_retry')` has length 3, `w.events('notification_failed')` length 1. The
    row: `status` `'failed'`, `attempts` 4, `error_code` `'transient_send_error'`. `leak` on the
    row, `w.log.text`, `failedReason`, `stacktrace.join('\n')` and `await w.dump()`.
  - `TC-R1-110-31`: `NOTIFY_CONCURRENCY: '2'`. The answer function waits until
    `stub.requests.length >= 2`, then answers as `good('r-' + client_reference)`. Add 2 jobs with
    `w.notifier.enqueue({ templateCode: 'otp_staff_password_reset_email', channel: 'email', recipient, variables: { code: '123456' }, purpose: 'staff_password_reset' })`
    for `a1@example.test` and `b1@example.test`, then start W and `await w.idle()`. 2 rows `sent`;
    for each row, `provider_message_id` is `'r-'` and its `job_id`. For each request, the `to`
    address is the recipient of the payload whose job ID is its `client_reference`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/processor-reference.unit.test.ts`
  Expected: FAIL. `fe.sent[0]?.reference` is `undefined`.

  Run: `pnpm --filter @prb/notify build`, then
  `pnpm --filter ./apps/worker exec vitest run test/notification-zeptomail.test.ts`
  Expected: FAIL in TC-R1-110-27, -28 and -31: `client_reference` is not in the request body.
  TC-R1-110-29 and -30 pin behaviour that Tasks 1 and 2 gave: they can pass at once.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-25, TC-R1-110-27 to TC-R1-110-31`

- [ ] **Step 4: Write the code.** In `processor.ts`: the change of "Interfaces", and the call
      `settle(() => send(payload, jobId))`. Add 1 sentence to the head comment: the e-mail adapter
      gets the job ID as `reference`; a retry sends the same reference. No change in
      `apps/worker/src`.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test`, then `pnpm --filter ./apps/worker test`, then
  `pnpm turbo run test --filter=./apps/api --filter=./apps/otp`
  Expected: PASS. If a test of another item compares a full e-mail message with `toStrictEqual`,
  add `reference` to its expected value and name it in the commit. No R1-05 case is removed.

- [ ] **Step 6: Commit.**
      `feat: the worker gives the job ID to the e-mail adapter as reference (R1-110)`

---

## Task 4: The command `send-test-email`

**Files:**

- Create: `packages/notify/test/cli.unit.test.ts`, `packages/notify/test/cli.test.ts`,
  `packages/repo-tests/src/zeptomail.test.ts`, `packages/notify/src/run-cli.ts`,
  `packages/notify/src/cli.ts`
- Modify: `packages/notify/package.json`

**Interfaces:**

<!-- prettier-ignore -->
```ts
// packages/notify/src/run-cli.ts
export interface NotifyCliIo {
  out(line: string): void;
  err(line: string): void;
}
export interface NotifyCliDeps {
  // Tests: the adapter with the stub address. Default: createAdapters(config).email
  emailAdapter?: EmailAdapter;
  // Tests: a fake. Default: withAudit of @prb/audit on prb_central
  audit?: (context: AuditContext) => Promise<void>;
  newReference?: () => string; // default randomUUID of node:crypto
}
// Gives the exit code 0 or 1. It never throws.
export async function runNotifyCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: NotifyCliIo,
  deps: NotifyCliDeps = {},
): Promise<number>;

// Fixed values of run-cli.ts (constants of this file, not of templates.ts)
const COMMAND = 'send-test-email';
const USAGE = 'usage: send-test-email --to <address> --reason <text>';
const ACTION = 'notification.test_email';
const TEST_SUBJECT = 'WBPRB portal: test message';
const TEST_TEXT =
  'This is a test message from the WBPRB recruitment portal. It shows that the e-mail sender works. No action is necessary.';
const REASON_MAX = 1000;
```

The script of `packages/notify/package.json` is `cli` with the value
`node --env-file-if-exists=../../.env dist/cli.js` (the same as `packages/staff`).

Lines of the command (P9). `<masked>` is `maskRecipient('email', to)`. `<code>` is `error.code` of
a `TransientSendError` or a `PermanentSendError`, else `send_error`. `<cause>` is the `errorCode`
or, without it, the `errorName` of `errorFields` of `@prb/audit`.

<!-- prettier-ignore -->
| Result | Stream | Line | Exit |
| --- | --- | --- | --- |
| Accepted | out | `{"event":"test_email_accepted","provider":"<provider>","recipient":"<masked>","providerMessageId":"<id>","reference":"<reference>"}` | 0 |
| Send error | err | `{"event":"test_email_failed","error":"<code>","reference":"<reference>"}` | 1 |
| Audit row not written | err | `{"event":"test_email_failed","error":"audit_log_error","cause":"<cause>"}` | 1 |
| Usage error | err | `<message>. usage: send-test-email --to <address> --reason <text>` | 1 |
| Bad setting (`ConfigError`) | err | `error.message` (the names only) | 1 |
| `EMAIL_ADAPTER=memory` | err | `the memory adapter sends nothing: set EMAIL_ADAPTER to zeptomail or smtp` | 1 |
| Other error | err | `unexpected error: <errorName of errorFields>` | 1 |

Usage messages: `unknown command`, `unknown option --<name>` (the name only, as `unknownOption` of
the staff command), `the arguments are not valid`, `option --to is missing`,
`option --to is not valid`, `option --reason is missing`, `option --reason is not valid`.

- [ ] **Step 1: Write the failing tests.**

  `run(args, env, deps)` calls `runNotifyCli` and gives `{ code, out, err }` (arrays of lines).
  `CLI_ENV` is `ENV` plus `CENTRAL_DATABASE_URL`. `ARGS` is
  `['send-test-email', '--to', TO, '--reason', 'R1-110 staging check']`.

  `packages/notify/test/cli.unit.test.ts` (no database: `CENTRAL_DATABASE_URL` is
  `postgres://prb_app:pw-unit@127.0.0.1:1/prb_central`; the fake audit function and the fake
  adapter count their calls):
  - `TC-R1-110-35` (`it.each`): (a) no `--to`: the line contains `option --to is missing`;
    (b) `--to not-an-email` and (c) `--to a@example.test,b@example.test`:
    `option --to is not valid`; (d) no `--reason`: `option --reason is missing`; (e) `--reason '  '`,
    (f) a reason of 1001 characters, (g) `--reason 'a\nb'`: `option --reason is not valid`;
    (h) `--key abc-secret`: `unknown option --key`; (i) the command `send-sms` and (j) `[]`:
    `unknown command`. Each one: `code` 1, `out` empty, `err` has 1 line that ends with `USAGE`, the
    line does not contain the value of the bad option (`not-an-email`, `b@example.test`,
    `abc-secret`, the reason), 0 audit calls, 0 sends. Then: a reason of 1 character, a reason of
    1000 characters, and `['--', ...ARGS]` give `code` 0, 1 audit call and 1 send.
  - `TC-R1-110-36`: with the fake audit function and no `emailAdapter`. (a) `EMAIL_ADAPTER: 'memory'`:
    the 1 `err` line is the memory line of the table. (b) no `ZEPTOMAIL_API_KEY`: the line contains
    `ZEPTOMAIL_API_KEY`. (c) no `CENTRAL_DATABASE_URL`: the line contains `CENTRAL_DATABASE_URL`.
    Each one: `code` 1, 0 audit calls, `out` empty. In (b) and (c), the line does not contain `KEY`,
    `pw-unit` or `zeptomail.example.test`.

  `packages/notify/test/cli.test.ts` (integration: `startAuditWorld()` and `stateA()` in
  `beforeAll`; `CENTRAL_DATABASE_URL` is `audit.appUrl`; `deps.emailAdapter` is `ADAPTER` on a new
  stub; no `deps.audit`). `events()` reads, as admin,
  `select * from audit_event where action = 'notification.test_email' order by id`.
  `expectNoLeakText(text)`: no `KEY`, `TO`, `TEST_TEXT`, `APP_PASSWORD`, `audit.appUrl`, `TM_3004`.
  - `TC-R1-110-32`: the answer function first counts, with `withAdmin`, the `audit_event` rows
    whose `request_id::text` is the `client_reference` of the request, keeps the count, then answers
    as `good()`. Run with `--to ' Known@Example.Test '`. `code` 0. The kept count is 1. `events()`
    has exactly 1 new row: `action` `'notification.test_email'`, `actor_role` `'system'`,
    `actor_id` null, `ip` null, `reason` `'R1-110 staging check'`, `request_id` = the
    `client_reference`, `new_value` `toStrictEqual`
    `{ provider: 'zeptomail', recipientMasked: 'kn***@example.test' }`. The request: `to` address
    `TO`, `subject` `TEST_SUBJECT`, `textbody` `TEST_TEXT`. The count of `notification_log` rows
    does not change. `out` has 1 line; its JSON equals
    `{ event: 'test_email_accepted', provider: 'zeptomail', recipient: 'kn***@example.test', providerMessageId: 'req-1.A_b', reference }`
    with `reference` = the `client_reference`. `err` is empty. `expectNoLeakText` on
    `out.join('\n')` and on `JSON.stringify(row)`.
  - `TC-R1-110-33` (`it.each`): (a) 401: `'zeptomail_key_refused'`; (b) 400:
    `'permanent_send_error'`; (c) 503 and (d) no answer (`timeoutMs` 300):
    `'transient_send_error'`; (e) 201 with `'{}'`: `'zeptomail_unexpected_answer'`. The bodies of
    (a) to (c) are `apiError(request)`. `code` 1. `stub.requests` has length 1. `out` is empty. The
    JSON of the 1 `err` line has `event` `'test_email_failed'` and `error` = the code. No line
    contains `accepted`. `events()` has 1 new row. `expectNoLeakText` on all lines.
  - `TC-R1-110-34` (`it.each`): `CENTRAL_DATABASE_URL` (a)
    `audit.urlFor('prb_app', APP_PASSWORD, 'prb_central')` with the port changed to
    `await freePort()`; (b) `audit.urlFor('prb_app', testPassword('wrong'), 'prb_central')`;
    (c) after `await audit.sqlUser1()`:
    `audit.urlFor(SQL_USER_1.user, SQL_USER_1.password, 'prb_central')` (a member of `prb_read`).
    `code` 1. `stub.requests` has length 0. `events()` has no new row. The JSON of the 1 `err` line
    has `error` `'audit_log_error'`. No line contains the URL, the password of the URL, `KEY` or
    `TO`.
  - `TC-R1-110-37`: `Promise.all` of 2 runs. Both `code` 0. `stub.requests` has length 2.
    `events()` has 2 new rows. The 2 `client_reference` values are different, and the set of the 2
    `request_id` values equals the set of the 2 `client_reference` values.

  `packages/repo-tests/src/zeptomail.test.ts` (use `repoRoot` of `./paths.js`):
  - `TC-R1-110-40`: no `.ts`, `.tsx`, `.js`, `.mjs` or `.json` file of `git ls-files -- apps`
    contains `send-test-email`, `runNotifyCli`, `notify/src/run-cli`, `notify/dist/run-cli` or
    `notify/dist/cli`. `packages/notify/package.json` has `scripts.cli` equal to
    `'node --env-file-if-exists=../../.env dist/cli.js'`, and `exports` has only the key `'.'`.
    `packages/notify/src/index.ts` does not contain `run-cli`. No file of `apps/api/src` and
    `apps/otp/src` contains `createZeptomailEmailAdapter`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/notify exec vitest run test/cli.unit.test.ts test/cli.test.ts`
  Expected: FAIL. The module `../src/run-cli.js` is not found.

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/zeptomail.test.ts`
  Expected: FAIL in TC-R1-110-40: `scripts.cli` is `undefined`.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-32 to TC-R1-110-37, TC-R1-110-40`

- [ ] **Step 4: Write the code.**
  1. `cli.ts`: the entry file, as `packages/staff/src/cli.ts`, with `runNotifyCli`.
  2. `package.json`: the script `cli`.
  3. `run-cli.ts`. The head comment says: not a public route; 1 try; the audit row comes first; no
     `notification_log` row; no line has the key, the full address or the answer. The order of the
     work:
     1. Each line goes through a `redact()` (a notify copy of `urlPassword` and `redact` of
        `packages/staff/src/run-cli.ts`). The secrets are `env.ZEPTOMAIL_API_KEY`, the URL
        passwords of `env.CENTRAL_DATABASE_URL` and `env.SMTP_URL`, and, after the parse, the
        normal `--to` address. An empty secret is not used.
     2. Parse the arguments as `parse()` of the staff command: a first `--` is removed;
        `unknownOption` with the options `to` and `reason`; `parseArgs` with `strict: true` in a
        `try`; exactly 1 positional that is `send-test-email`. `--to`: `normalEmail(value)` of
        `./recipient.js`; `null` is "not valid". `--reason`: P11.
     3. `const config = loadNotifyConfig(env)`. Then, if `config.emailAdapter === 'memory'`: the
        memory line, exit 1.
     4. `env.CENTRAL_DATABASE_URL` must parse as a URL with the protocol `postgres:` or
        `postgresql:`. Else `throw new ConfigError(['CENTRAL_DATABASE_URL'])`.
     5. The adapter: `deps.emailAdapter`, or `createAdapters(config)` (call its `close()` in a
        `finally`).
     6. `const reference = (deps.newReference ?? randomUUID)()`. The audit context is P10, with
        `provider: adapter.provider` and `recipientMasked: maskRecipient('email', to)`.
     7. The audit: `deps.audit(context)`, or
        `openDatabase<unknown>(parseConnectionUrl(url), 1)`, then
        `withAudit(db, context, () => Promise.resolve())`, then `db.destroy()` in a `finally`.
        `withAudit` commits before it returns. If it throws: the audit line, exit 1, no send.
     8. Exactly 1 call:
        `adapter.send({ to, from: config.emailFrom, subject: TEST_SUBJECT, text: TEST_TEXT, reference })`.
        Print the accepted line or the send error line.

- [ ] **Step 5: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/notify test`, then `pnpm --filter @prb/repo-tests test`
  Expected: PASS, line coverage of `@prb/notify` 80 % or more.

- [ ] **Step 6: Commit.** `feat: command send-test-email of @prb/notify with an audit row (R1-110)`

---

## Task 5: The operator document, `.env.example` and the roadmap

**Files:**

- Modify: `packages/repo-tests/src/zeptomail.test.ts`, `.env.example`, `README.md`, `ROADMAP.md`

- [ ] **Step 1: Write the failing tests** in `packages/repo-tests/src/zeptomail.test.ts`.
  - `TC-R1-110-38`: the lines of `.env.example` contain exactly 1 line `# ZEPTOMAIL_API_KEY=` and
    exactly 1 line `# ZEPTOMAIL_API_URL=` (both with no value). No line starts with `ZEPTOMAIL_`.
    `parseEnv` of the file has no name that starts with `ZEPTOMAIL`, so the list of TC-R1-05-78
    does not change. For each file of `git ls-files` that exists and is smaller than 2 MB, the text
    does not match `new RegExp(['Zoho-enczapikey', '[A-Za-z0-9+/=_-]{16,}'].join(' '))` (P13); the
    failure message names the file only.
  - `TC-R1-110-39`: `section` is the README text from `\n## OTP and notifications\n` to the next
    `\n## `, and `flat` is `section.replace(/\s+/g, ' ')`. The section has 1 line that starts with
    `` | `ZEPTOMAIL_API_KEY` `` and 1 line that starts with `` | `ZEPTOMAIL_API_URL` ``. The line
    that starts with `` | `EMAIL_ADAPTER` `` contains `` `zeptomail` ``. 1 line starts with
    `` | `email` | `zeptomail` ``. The section contains `#### ZeptoMail`. `flat` contains each of:
    `zeptomail_key_refused`, `zeptomail_unexpected_answer`,
    `pnpm --filter @prb/notify cli send-test-email`, `To change the ZeptoMail key`,
    `When ZeptoMail does not answer`, `can get the same message 2 times`,
    `Accepted is not delivered`, `There is no real SMS adapter yet`, `client_reference`,
    `notification.test_email`.

- [ ] **Step 2: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/repo-tests exec vitest run src/zeptomail.test.ts`
  Expected: FAIL. `.env.example` has no line `# ZEPTOMAIL_API_KEY=`, and the README has no row
  `ZEPTOMAIL_API_KEY`.

- [ ] **Step 3: Commit.** `test(red): TC-R1-110-38, TC-R1-110-39`

- [ ] **Step 4: Write the documents.**
  1. `.env.example`: change the comment of `SMS_ADAPTER` and `EMAIL_ADAPTER` to
     "EMAIL_ADAPTER: memory, smtp or zeptomail". After the line of `SMTP_URL` add comment lines:
     the 2 settings are required with `EMAIL_ADAPTER=zeptomail`; the key comes from the secret
     manager, never from a file; the URL is the `https:` origin of the ZeptoMail API with no path.
     Then the 2 lines `# ZEPTOMAIL_API_KEY=` and `# ZEPTOMAIL_API_URL=`. No value, and no example
     of a key.
  2. `README.md`, section "OTP and notifications":
     - "Settings", first paragraph: `ZEPTOMAIL_API_KEY` is a secret too.
     - Settings table: `EMAIL_ADAPTER` is `memory`, `smtp` or `zeptomail`. New rows after
       `SMTP_URL`: `ZEPTOMAIL_API_KEY` (required with `EMAIL_ADAPTER=zeptomail`; 16 to 1024 visible
       ASCII characters with no space; only the key, without `Zoho-enczapikey`; a secret; worker
       only) and `ZEPTOMAIL_API_URL` (required with `EMAIL_ADAPTER=zeptomail`; an `https://` origin
       with a host name and an optional port; no path, user, query or fragment; the code adds
       `/v1.1/email`; no default; worker only). With another adapter the 2 settings are ignored.
     - Retry table: the transient row gets "also a ZeptoMail connection error, time-out (10 s),
       answer 429 or 5xx". The permanent row gets `zeptomail_key_refused` (answer 401),
       `zeptomail_unexpected_answer` (a 2xx answer without the code `EM_104`) and "also each other
       ZeptoMail answer 3xx or 4xx".
     - Adapters table: a new row for the channel `email`, the adapter `zeptomail` and the provider
       `zeptomail`. Its use: the ZeptoMail API (`ZEPTOMAIL_API_URL`, `ZEPTOMAIL_API_KEY`), with a
       link to the new section.
     - Correct the sentences that are now false: "no real message goes out" (the paragraph of
       `NOTIFY_ALLOW_FAKE_SENDERS` and the row `notification_fake_senders_enabled`) becomes "no
       real SMS goes out; e-mail goes out when `EMAIL_ADAPTER` is `smtp` or `zeptomail`". The
       paragraph "There is no real SMS adapter yet" keeps its first 7 words and says: package 3 of
       R1-110 adds the SMS adapter; until then a production worker sets no adapter; outside
       development and test the worker starts with `EMAIL_ADAPTER=zeptomail` only with
       `NOTIFY_ALLOW_FAKE_SENDERS=true` (a staging system), and then real e-mails go out and no
       SMS goes out.
     - New section `#### ZeptoMail` at the end of "Adapters", short, with these points:
       - the request: `POST <ZEPTOMAIL_API_URL>/v1.1/email`, header
         `Authorization: Zoho-enczapikey <key>`, plain text body only, click and open tracking
         off, no redirect is followed, time limit 10 s, at most 64 KiB of the answer is read;
       - "Accepted is not delivered": `sent` in `notification_log` means that ZeptoMail accepted
         the message (code `EM_104`). `provider_message_id` is the `request_id` of ZeptoMail, or
         `unknown`. The delivery is visible only in the ZeptoMail console;
       - the second message: after a time-out the worker tries again, and ZeptoMail has no
         duplicate protection, so 1 person can get the same message 2 times. Both messages have
         the same `client_reference` (the `job_id` of `notification_log`);
       - "To change the ZeptoMail key": make a new key in the ZeptoMail console, put it in the
         secret manager, start the worker again, send 1 test message, then delete the old key in
         the console. Waiting jobs stay in the queue and go out with the new key;
       - "When ZeptoMail does not answer": the jobs try again (`notification_retry` with
         `transient_send_error`), then get 1 row `failed`. An OTP that failed is not sent later:
         the person asks again. Check the status page of the provider and the outgoing HTTPS of
         the worker;
       - `zeptomail_key_refused`: the key is wrong, deleted or of another agent. No retry. Change
         the key. `zeptomail_unexpected_answer`: ZeptoMail answered 2xx without `EM_104`. No
         retry, because the message could be accepted. Find the `client_reference` in the
         ZeptoMail console;
       - the test command: `pnpm --filter @prb/notify cli send-test-email --to <address> --reason <text>`.
         In the worker container the file is `node_modules/@prb/notify/dist/cli.js`: check this
         path in the image before you write it. The command uses the settings of the worker and
         `CENTRAL_DATABASE_URL`. It writes 1 `audit_event` row (`notification.test_email`, with the
         provider and the masked address) before the send; without the row, nothing is sent. It
         tries 1 time, writes no `notification_log` row, and prints 1 JSON line (the lines of the
         table of Task 4). It refuses `EMAIL_ADAPTER=memory`.
  3. `ROADMAP.md`: change only the R1-110 row. The link cell gets the brief, this plan and the
     test-case file. The lead agent sets the state.

- [ ] **Step 5: Run the tests and the static checks.**

  Run: `pnpm --filter @prb/repo-tests test`, then `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`
  Expected: PASS. TC-R1-05-78, TC-R1-06-04 and TC-R1-39-40 pass with no change of their files.

- [ ] **Step 6: Commit.**
      `feat: operator document and settings comments of the ZeptoMail adapter (R1-110)`

---

## Test case map

<!-- prettier-ignore -->
| Task | Test cases |
| --- | --- |
| 1 | TC-R1-110-09 to TC-R1-110-24, TC-R1-110-26 |
| 2 | TC-R1-110-01 to TC-R1-110-08 |
| 3 | TC-R1-110-25, TC-R1-110-27 to TC-R1-110-31 |
| 4 | TC-R1-110-32 to TC-R1-110-37, TC-R1-110-40 |
| 5 | TC-R1-110-38, TC-R1-110-39 |

All 40 test cases have a task.

## Owner answers (2026-12-23)

1. **Sender address.** The domain `applythrunet.co.in` for the EFR drive. It stays the setting
   `EMAIL_FROM`, with no default in the code.
2. **A 2xx answer without a clear acceptance.** Do not send again, as built
   (`zeptomail_unexpected_answer`).
3. **The OTP text "mobile verification" for all purposes.** It follows the text table of the brief
   (package 2).

The base address of ZeptoMail stays open with the company team (point 1 below).

## Open points for the lead (not design conflicts)

These points go into the pull request text as owner questions or staging checks. No task waits for
them.

1. **The base address.** The API document shows `https://cpaas.zoho.com`; other Zoho pages and the
   legacy system use `https://api.zeptomail.com`. The setting has no default. Recommended: the
   owner's company gives the address together with the new key.
2. **`textbody` without `htmlbody`.** The document marks both as optional and does not say that
   `textbody` alone is accepted. Staging check with the test command.
3. **Statuses that the document does not give** (no credit, blocked account, day limit). The
   adapter treats 429 and 5xx as transient and each other 4xx as permanent. Staging check.
4. **Subject limit.** The provider permits 500 characters. The adapter does not cut a subject (the
   subjects are fixed texts of the registry, all shorter). No test.
5. **P7.** The stub has 2 copies (L6 and the copy rule of `notify-world.ts`). A later item can move
   it to `@prb/testing`, next to `startOtlpReceiver`.
6. **Format check.** The planner had no shell. Run `pnpm exec prettier --check` on this file before
   the first commit, and accept its changes of white space.

## Design conflicts

None.
