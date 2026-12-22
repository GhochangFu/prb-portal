# R1-05 OTP and Notification Service Implementation Plan

Note (R1-71, 2026-12-22): the key name of the IP limit holds a keyed hash of the IP limit key
(`otp:ip:<kind>:<IP hash>:<window number>`), not the IP limit key. See `R1-71-otp-ip-key-hash.md`.
No test case has a new number.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Build the OTP and notification part of release 1 (design §5.2, §16, §18). A person can
ask for a one-time password (OTP) by SMS or email and can verify it. The OTP comes from a
cryptographic random source, is stored only as a keyed hash, expires, has a limit on tries and is
valid one time. Redis holds the limits for each recipient and each IP address. The worker sends
each message from a queue, through an adapter interface, and writes one log row for each message.
Each SMS template has a DLT template ID.

**Architecture:** The item has 5 parts.

- **`@prb/notify` (new package `packages/notify`).** It holds all OTP and notification code: the
  settings, the recipient rules, the code generator and the keyed hash, the template registry with
  the DLT checks, the adapter interfaces and the fake, memory and SMTP adapters, the job
  encryption, the notifier (it adds jobs), the OTP service (Redis scripts), the processor and the
  notification worker (BullMQ), and the store of `notification_log`.
- **SQL (in `@prb/db`).** 1 new central migration file `0004_notification_log.sql`, with explicit
  grants for `prb_app`. The runner adds the R1-03 audit triggers.
- **API (`apps/api`).** 1 new module `OtpModule` in the candidate group with 2 public routes:
  `POST /candidate/v1/otp/request` and `POST /candidate/v1/otp/verify`. The API changes only Redis.
  It adds jobs to the queue. It does not call an adapter and does not use PostgreSQL for an OTP.
- **Worker (`apps/worker`).** 1 new BullMQ queue `notification`. `startWorker` starts the
  notification worker of `@prb/notify` with the adapters of the settings.
- **Test support (`@prb/testing`).** `startOwnRedis()`, `startMailpit()` and `notifyTestEnv()`.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24 (`node:crypto`, `node:net`),
NestJS 12, BullMQ 6, ioredis 6, PostgreSQL 16, Kysely 0.29, `pg` 8, Zod 4, pino 10, Vitest 5 with
V8 coverage, Testcontainers 12, Mailpit v1.34.1. 1 new external dependency: `nodemailer`
(`^10.6.1`, with its own types; see "Dependencies" in the Global Constraints and open point
O13).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §5.2, §16, §18 (with §7, §14,
§15, §17). Test cases: `docs/superpowers/plans/items/R1-05-otp-notification.test-cases.md` (69
cases: TC-R1-05-01 to TC-R1-05-67, TC-R1-05-90, TC-R1-05-91).

**Before you start:** read the sections "Plan changes" and "Design conflicts and open points" at
the end. The project owner has not answered the questions Q1 to Q13 of the test-case file. The
plan uses the proposals of the test designer. A proposal is not an owner decision.

---

## Test case → task

| Test case                                            | Task     | Test file                                                                                                                               |
| ---------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-05-01, -02, -04                                | 3        | `packages/notify/test/config.unit.test.ts`                                                                                              |
| TC-R1-05-03                                          | 3, 9, 10 | `config.unit.test.ts`; `packages/repo-tests/src/env-example.test.ts`; `apps/worker/test/config.test.ts`; `apps/api/test/config.test.ts` |
| TC-R1-05-05                                          | 3        | `packages/repo-tests/src/notify-source.test.ts`                                                                                         |
| TC-R1-05-06                                          | 5, 9, 10 | `packages/notify/test/templates.unit.test.ts`; `apps/worker/test/notification.test.ts`; `apps/api/test/otp-request.test.ts`             |
| TC-R1-05-07, -08, -09                                | 4        | `packages/notify/test/code.unit.test.ts`                                                                                                |
| TC-R1-05-10                                          | 7 and 8  | `packages/notify/test/otp-service.test.ts` (first dump); `packages/notify/test/worker.test.ts`                                          |
| TC-R1-05-11, -19, -20, -21, -25, -26, -34, -37       | 11       | `apps/api/test/otp-verify.test.ts`                                                                                                      |
| TC-R1-05-12, -13, -60, -61, -64                      | 10       | `apps/api/test/otp-delivery.test.ts`                                                                                                    |
| TC-R1-05-14                                          | 4 and 10 | `packages/notify/test/recipient.unit.test.ts`; `apps/api/test/otp-request.test.ts`                                                      |
| TC-R1-05-15                                          | 4 and 11 | `recipient.unit.test.ts`; `apps/api/test/otp-delivery.test.ts`                                                                          |
| TC-R1-05-16, -22, -23, -24, -27, -38                 | 7        | `packages/notify/test/otp-service.test.ts`                                                                                              |
| TC-R1-05-17                                          | 1 and 10 | `packages/testing/src/own-redis.test.ts` (support); `apps/api/test/otp-redis-down.test.ts`                                              |
| TC-R1-05-18                                          | 7 and 8  | `otp-service.test.ts` (service part); `worker.test.ts` (delivery part)                                                                  |
| TC-R1-05-26 (settings object)                        | 3        | `config.unit.test.ts`                                                                                                                   |
| TC-R1-05-28, -29, -30, -35, -36                      | 7 and 10 | `otp-service.test.ts` (service part); `apps/api/test/otp-limits.test.ts`                                                                |
| TC-R1-05-31                                          | 4 and 10 | `packages/notify/test/ip.unit.test.ts`; `otp-limits.test.ts`                                                                            |
| TC-R1-05-32                                          | 10       | `otp-limits.test.ts`                                                                                                                    |
| TC-R1-05-33                                          | 7 and 11 | `otp-service.test.ts` (service part); `otp-verify.test.ts`                                                                              |
| TC-R1-05-39, -63, -65                                | 11       | `apps/api/test/otp-delivery.test.ts`                                                                                                    |
| TC-R1-05-40, -43, -44                                | 5        | `packages/notify/test/templates.unit.test.ts`                                                                                           |
| TC-R1-05-41, -42                                     | 6        | `packages/notify/test/notifier.unit.test.ts`                                                                                            |
| TC-R1-05-45                                          | 6 and 10 | `packages/notify/test/job-crypto.unit.test.ts`; `apps/api/test/otp-request.test.ts`                                                     |
| TC-R1-05-46                                          | 6 and 8  | `job-crypto.unit.test.ts`; `worker.test.ts`                                                                                             |
| TC-R1-05-47, -52, -53, -54                           | 9        | `apps/worker/test/notification.test.ts`; `apps/worker/test/notification-smtp.test.ts`                                                   |
| TC-R1-05-48, -49, -50, -51, -62                      | 8        | `packages/notify/test/worker.test.ts`                                                                                                   |
| TC-R1-05-53 (support)                                | 1 and 9  | `packages/testing/src/mailpit.test.ts`; `packages/notify/test/smtp.test.ts`                                                             |
| TC-R1-05-55, TC-R1-05-91 (timing)                    | 12       | `apps/api/test/timing/otp-peak.test.ts`; `apps/api/test/timing/otp-enumeration-timing.test.ts`                                          |
| TC-R1-05-56, -57, -58, -59                           | 2        | `packages/db/test/notification-log.test.ts`                                                                                             |
| TC-R1-05-58 (boundary)                               | 8        | `packages/repo-tests/src/notify-boundaries.test.ts`                                                                                     |
| TC-R1-05-59 (mask), TC-R1-05-64 (mask)               | 4        | `packages/notify/test/recipient.unit.test.ts`                                                                                           |
| TC-R1-05-60, -61 (worker part)                       | 8        | `packages/notify/test/worker.test.ts`                                                                                                   |
| TC-R1-05-66, -67                                     | 11       | `apps/api/test/otp-routes.test.ts`                                                                                                      |
| TC-R1-05-90 (`rate limit per mobile and per IP`)     | 10       | `apps/api/test/otp-review-focus.test.ts`                                                                                                |
| TC-R1-05-91 (`no account enumeration`, steps 1 to 5) | 11       | `apps/api/test/otp-review-focus.test.ts`                                                                                                |

Count: 69 cases. Each test case has 1 or more tests (`it` or `it.each`). The name of each test
starts with its ID. When a test case is in 2 or 3 tasks, each task has its own `it` with the same
ID and a different text in brackets, for example `TC-R1-05-28 (service) ...`. No test case goes to
"Design conflicts".

## Task order and parallel work

```
Task 1 (@prb/testing) ─────────────┐
Task 2 (migration 0004) ───────────┤
Task 3 → Task 4 → Task 5 → Task 6 → Task 7 ─┴→ Task 8 → Task 9 → Task 10 → Task 11 → Task 12
```

- Task 1, Task 2 and the chain Task 3 to Task 7 are independent. They can run in parallel.
- Task 7 needs Task 1 (`startOwnRedis`). Task 8 needs Task 1, Task 2 and Task 7.
- Task 3, Task 8, Task 9 and Task 10 change `pnpm-lock.yaml`. Do not run them at the same time as
  another `pnpm install`.
- Tasks 3 to 8 share `packages/notify/src/index.ts`. They are a chain.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`. Semgrep `p/default` stays at
  0 findings with no suppression. Thus: no `new RegExp(<variable>)` in source or tests (use string
  functions), no call that is named `eval` (use `defineCommand` of ioredis for the Lua scripts).
- A module never reads the tables of another module (§5.1). Only `packages/notify/src` uses the
  table `notification_log` (TC-R1-05-58 (boundary)).
- No dynamic SQL from user input (§16). Each value goes into SQL as a parameter of the Kysely `sql`
  tag. No source file of `@prb/notify` uses `sql.raw`, `sql.lit`, `sql.id`, `sql.ref` or
  `sql.table`. The Lua scripts are fixed texts: each value is a `KEYS` or an `ARGV` entry.
- Each endpoint checks the login and the permission on the server (§16). The 2 new routes are
  `@Public()` by need (design conflict O8). Their checks on the server are the strict body, the
  purpose list and the limits. The tests for a caller without the permission are TC-R1-05-14,
  TC-R1-05-66 and TC-R1-05-67 (routes), TC-R1-05-46 (queue) and TC-R1-05-58 (database logins).
- Passwords and OTPs (§16). An OTP comes only from `randomInt` of `node:crypto`. The server never
  sends an OTP to the browser. There is no fixed OTP, no master code and no setting that chooses a
  code, also in development and test.
- No secret in code, configuration files, tables, logs or test fixtures (§16). `OTP_HMAC_KEY` and
  `NOTIFY_JOB_KEY` come only from the environment. No test file has a literal key or password: use
  `notifyTestEnv()` and `testPassword()` of `@prb/testing`. No log line, job result, job error,
  Redis key or Redis value holds a code, a verification token, a full recipient or a key. Never
  log a settings object.
- Every data change writes to the audit log (§14). The only data change of this item in PostgreSQL
  is the insert of a `notification_log` row by the worker. It runs in `withAudit`. Its tests are
  TC-R1-05-57, TC-R1-05-61 and TC-R1-05-62. TC-R1-05-63 shows that a request and a verify change no
  table (open point O4).
- Error responses show no technical detail (§16). The body is always `{ error, requestId }`. A job
  error that BullMQ keeps is a clean error: its message is a code.
- Tests: Vitest. The integration tests use real PostgreSQL 16 and Redis 7 (Testcontainers). No
  `.skip`, no `.only`, no `.todo`. Line coverage of `@prb/notify`, `@prb/testing`, `@prb/db`,
  `api` and `worker` is 80 % or more.
- **TDD:** each code change comes after its failing test. For each task: the `test(red)` commit,
  then the code commit. A migration file is code. A test support file of a test folder is not
  code, and goes into the `test(red)` commit. When a test passes at once because the code exists
  from an earlier task, write that in the commit message, and show that the test fails when you
  remove its rule from the code (then put the rule back).
- **Never edit `0001_*.sql`, `0002_*.sql` or `0003_*.sql`** of `packages/db/migrations`. Their
  checksums are recorded. A migration file has no top-level `begin`, `commit`, `rollback`,
  `savepoint` or `release`, and no word `concurrently`.
- Dependencies: `minimumReleaseAge: 10080` (7 days), `trustPolicy: no-downgrade`. The item adds
  workspace links, packages that the lockfile already has (`bullmq`, `ioredis`, `kysely`, `pg`,
  `zod`, `testcontainers`), and 1 new package: `nodemailer` range `^10.6.1` (it has its own types; lead change L2). Before the install, run
  `pnpm view nodemailer time --json`. The version
  that pnpm selects must be 7 days old or more. If it does not, use the
  newest major that is 7 days old and tell the lead agent.
- Test data is synthetic. No connection to a legacy database.
- Library facts: the planner has only the tools Read, Grep, Glob and Write. Before you write code
  that uses a library interface, read the documentation of the version in `pnpm-lock.yaml`
  (Context7). Check these points: BullMQ 6 (`UnrecoverableError`, `job.attemptsMade`,
  `job.opts.attempts`, the job options `jobId`, `priority`, `backoff`, a `Queue` on a shared
  ioredis connection, the order of jobs with and without `priority`); ioredis 6 (`defineCommand`,
  `commandTimeout`, `maxRetriesPerRequest`); NestJS 12 (`@Res({ passthrough: true })`, module
  shutdown hooks, the route list of the Express adapter); Vitest 5 (`vi.mock` of `node:crypto`
  with `importOriginal`); nodemailer (`createTransport` with a URL, the fields of a send error);
  Mailpit v1.34.1 (the paths `/readyz`, `/api/v1/messages`, `/api/v1/message/<id>`). If a fact is
  different from this plan, keep the behaviour of the test case and tell the lead agent.

## Review Focus

The build plan names 1 Review Focus line for R1-05. It is copied here, and into Task 10 Step 1 and
Task 11 Step 1 as test steps:

> 5. **OTP abuse: many requests for one mobile number or from one IP address, and guesses.**
>    Expected: the limits refuse the request after the configured count, a used or expired OTP is
>    refused, and the response does not show whether an account exists. Owner: R1-05 (tests
>    `rate limit per mobile and per IP`, `no account enumeration`).

- `TC-R1-05-90 rate limit per mobile and per IP` (Task 10).
- `TC-R1-05-91 no account enumeration` (Task 11; the time part in Task 12).
- "a used or expired OTP is refused": TC-R1-05-20, TC-R1-05-23, TC-R1-05-34 (Tasks 7 and 11).

More points for the reviewers of this item:

- The code is in clear only in the memory of the API process during the request, in the encrypted
  job data, and in the memory of the worker during the send. Check each log call, each error
  message and each return value of a job.
- The request script is 1 atomic Redis script. A refused request changes no key (TC-R1-05-30,
  -35, -36).
- The answers for a known and an unknown recipient are equal (TC-R1-05-18, -91).
- `prb_app` has only `SELECT, INSERT` on `notification_log`. `prb_read` has no right.
- The existing tests that Tasks 2, 9 and 10 change: each change is a new name in a list of central
  files or tables, or new settings in a test environment. No assertion is removed.
- Legacy problems 1, 2, 5, 6, 7, 8 and 10 of `docs/discovery/00-summary.md` §5 (table in the
  test-case file).

## Values of this plan (exact)

| Name                  | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package               | `@prb/notify` (`packages/notify`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Channels              | `sms`, `email`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Purposes              | `registration`, `password_reset`, `contact_change`. On the public routes: only `registration` and `password_reset`                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| OTP                   | 6 ASCII digits, `randomInt(0, 1000000)` padded with `0` to 6 characters. No setting changes the length                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Numeric settings (13) | `OTP_TTL_SECONDS` 60 to 900, default `300`; `OTP_MAX_TRIES` 1 to 10, `5`; `OTP_RESEND_COOLDOWN_SECONDS` 30 to 600, `60`; `OTP_RECIPIENT_LIMIT` 1 to 100, `5`; `OTP_RECIPIENT_WINDOW_SECONDS` 600 to 86400, `3600`; `OTP_IP_LIMIT` 1 to 10000, `30`; `OTP_IP_WINDOW_SECONDS` 60 to 86400, `600`; `OTP_VERIFY_IP_LIMIT` 1 to 10000, `60`; `OTP_VERIFY_IP_WINDOW_SECONDS` 60 to 86400, `600`; `OTP_VERIFICATION_TTL_SECONDS` 60 to 1800, `600`; `NOTIFY_ATTEMPTS` 1 to 10, `4`; `NOTIFY_BACKOFF_MS` 100 to 60000, `2000`; `NOTIFY_CONCURRENCY` 1 to 100, `20` |
| Secrets               | `OTP_HMAC_KEY`: 32 characters or more. `NOTIFY_JOB_KEY`: standard base64 of exactly 32 bytes (44 characters, pattern `^[A-Za-z0-9+/]{43}=$`). Both required                                                                                                                                                                                                                                                                                                                                                                                                |
| Adapter settings      | `SMS_ADAPTER`: `fake`. `EMAIL_ADAPTER`: `memory` or `smtp`. `SMTP_URL`: a URL with the scheme `smtp:` or `smtps:` and a host, required with `smtp`. `EMAIL_FROM`: a valid email address (the email rule below). `SMS_DLT_ENTITY_ID`: `^[0-9]{19}$`. With a `NODE_ENV` that is not `development` or `test`, `fake` and `memory` are refused                                                                                                                                                                                                                 |
| Mobile number         | Input: a string of 20 characters or less. Remove each space (U+0020) and each `-`. Then accept `+91` and 10 digits, `91` and 10 digits, `0` and 10 digits, or 10 digits. The 10 digits match `^[6-9][0-9]{9}$` (ASCII digits only). Normal form: the 10 digits. SMS address: `+91` and the 10 digits                                                                                                                                                                                                                                                       |
| Email address         | Input: a string. Remove ASCII white space at the 2 ends. Change to lower case. The result has 254 characters or less and matches `^[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$`. No label of the domain starts or ends with `-`                                                                                                                                                                                                                                                                                                              |
| Masked recipient      | Mobile: digits 1 and 2, `******`, digits 9 and 10 (`98******01`). Email: the first 2 characters of the local part (or its 1 character), `***@`, the domain (`kn***@example.test`). Then, in each run of 3 or more digits, each digit after the second becomes `*`                                                                                                                                                                                                                                                                                          |
| Recipient hash        | Lower-case hex of HMAC-SHA256 with `OTP_HMAC_KEY` of the text `recipient:<channel>:<normal recipient>` (64 characters)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| OTP hash              | HMAC-SHA256 with `OTP_HMAC_KEY` of the text `otp:<purpose>:<channel>:<normal recipient>:<code>`, stored as lower-case hex                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| IP limit key          | IPv4: the address. IPv4-mapped IPv6 (`::ffff:a.b.c.d`, also in hex form): the IPv4 address. Other IPv6: the first 4 groups in lower case with no leading zeros, then `::/64` (`2001:db8:1:2::/64`). An address with `%` is refused                                                                                                                                                                                                                                                                                                                         |
| Redis keys of the OTP | State: `otp:state:<purpose>:<recipient hash>` (hash with exactly the fields `hash`, `expiresAt`, `tries`). Cooldown: `otp:cooldown:<recipient hash>` (string: the end in epoch ms). Recipient counter: `otp:rcpt:<recipient hash>:<window number>`. IP counters: `otp:ip:req:<IP limit key>:<window number>` and `otp:ip:verify:<IP limit key>:<window number>`. Token: `otp:token:<token hash>` (hash with the fields `binding`, `expiresAt`)                                                                                                             |
| Window number         | `floor(epoch seconds / window seconds)` of the service clock. Window end = `(window number + 1) * window seconds`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Redis TTLs (clean-up) | State: `OTP_TTL_SECONDS + 60`. Cooldown: `OTP_RESEND_COOLDOWN_SECONDS + 60`. Each counter: its window seconds `+ 60`. Token: `OTP_VERIFICATION_TTL_SECONDS + 60`. A decision never uses a Redis TTL                                                                                                                                                                                                                                                                                                                                                        |
| Verification token    | `randomBytes(32)` as base64url (43 characters). Token hash: lower-case hex of HMAC-SHA256 with `OTP_HMAC_KEY` of `token:<token>`. Binding: `<purpose>:<recipient hash>`                                                                                                                                                                                                                                                                                                                                                                                    |
| Queue                 | `notification` (`NOTIFICATION_QUEUE`), job name `send` (`NOTIFICATION_JOB`). Job ID: `randomUUID()`. Options: `attempts` = `NOTIFY_ATTEMPTS`, `backoff` `{ type: 'exponential', delay: NOTIFY_BACKOFF_MS }`, `priority` `1` for an OTP and `10` for other messages, `removeOnComplete` `{ count: 1000 }`, `removeOnFail` `{ count: 5000 }`                                                                                                                                                                                                                 |
| Job data              | Exactly `{ v: 1, enc: <text> }`. `enc` = base64url of IV (12 random bytes), then the tag (16 bytes), then the AES-256-GCM cipher text of the JSON of the payload. Additional data: `notify-job:v1:<job ID>`                                                                                                                                                                                                                                                                                                                                                |
| Job payload           | `{ templateCode, channel, recipient, variables, purpose, expiresAt, queuedAt }`. `recipient` is the normal form. `expiresAt` is an ISO time or `null`. `queuedAt` is the ISO time of the service clock (plan change P4)                                                                                                                                                                                                                                                                                                                                    |
| SMS templates         | `otp_registration_sms` (`1007000000000000011`), `otp_password_reset_sms` (`1007000000000000012`), `otp_contact_change_sms` (`1007000000000000013`). Header `WBPRBT`. Variable list `['code']`. All IDs and texts are fake (open point O6)                                                                                                                                                                                                                                                                                                                  |
| SMS texts             | `{#var#} is your OTP for WBPRB registration. It is valid for 5 minutes. Do not share it with anyone. - WBPRB`; `{#var#} is your OTP for WBPRB password reset. It is valid for 5 minutes. Do not share it with anyone. - WBPRB`; `{#var#} is your OTP for a change of your WBPRB contact details. It is valid for 5 minutes. Do not share it with anyone. - WBPRB`                                                                                                                                                                                          |
| Email templates       | `otp_registration_email` (subject `WBPRB: your OTP for registration`), `otp_password_reset_email` (`WBPRB: your OTP for password reset`), `otp_contact_change_email` (`WBPRB: your OTP for a change of contact details`). Body: the SMS text of the same purpose, with `{{code}}` for `{#var#}` and without ` - WBPRB`                                                                                                                                                                                                                                     |
| Template rules        | DLT template ID: `^[0-9]{19}$`. Header: `^[A-Z]{6}$`. SMS variable value: a string of 1 to 30 characters, no line break, no `{`, no `}`. Email variable value: a string of 1 to 200 characters with no control character. `unicode` = the text has a code point above U+007F                                                                                                                                                                                                                                                                               |
| Template of an OTP    | `otp_<purpose>_<channel>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Central table         | `notification_log` in `packages/db/migrations/central/0004_notification_log.sql` (SQL below)                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Audit context         | `{ actorId: 'notification-send', actorRole: 'system', action: 'notification.send', objectType: 'notification', objectId: <job ID>, ip: null }`. `new_value` of the event: `{ status, channel, templateCode, attempts }`                                                                                                                                                                                                                                                                                                                                    |
| Log statuses          | `sent`, `failed`, `expired`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Error codes of a job  | `invalid_job_payload`, `otp_expired`, `transient_send_error`, `permanent_send_error`, `send_error` (an adapter error of another class)                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `NotifyError` codes   | `invalid_purpose`, `invalid_channel`, `invalid_recipient`, `invalid_code`, `invalid_ip`, `unknown_template`, `template_channel_mismatch`, `missing_template_variable`, `unknown_template_variable`, `invalid_template_variable`, `template_without_dlt_id`, `invalid_dlt_template_id`, `invalid_dlt_header`, `duplicate_template`, `duplicate_dlt_template_id`, `template_variable_mismatch`, `invalid_job_payload`                                                                                                                                        |
| HTTP answers          | Request accepted: `202` `{"status":"accepted","expiresInSeconds":300,"resendAfterSeconds":60}` (the values of the settings; this key order). Limit: `429` `{"error":"too_many_requests","requestId"}` and `Retry-After` (whole seconds, rounded up). Bad body: `400` `bad_request`. Verify right: `200` `{"verified":true,"verificationToken":<43 characters>}`. Verify not right: `422` `{"error":"otp_invalid","requestId"}`                                                                                                                             |
| API log events        | `otp_request` (`info`; `purpose`, `channel`, `recipientMasked`, `ip`, `result` `accepted` or `limited`, `requestId`); `otp_verify` (`info`; the same fields; `result` `verified`, `invalid` or `limited`); `otp_request_failed` and `otp_verify_failed` (`error`; `errorName`, `errorCode`, `requestId`; no recipient)                                                                                                                                                                                                                                     |
| Worker log events     | `notification_sent` (`info`), `notification_retry` (`warn`), `notification_expired` (`warn`), `notification_duplicate` (`warn`), `notification_failed` (`error`). Fields: `event`, `jobId`, `attempt`, and when the payload is readable `channel`, `templateCode`, `purpose`, `provider`; for a failure `errorCode`. Never a recipient, a text or an error message                                                                                                                                                                                         |
| Pool of the log store | 10 connections (`LOG_POOL_MAX`), made with `openDatabase` of `@prb/audit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Test values           | `T0` = `2026-12-07T10:00:00.000Z`. `IPA` = `203.0.113.7`, `IPB` = `203.0.113.8`. Directory `D`: accounts for `9876500001` and `known@example.test`                                                                                                                                                                                                                                                                                                                                                                                                         |

### The SQL of the migration file

`packages/db/migrations/central/0004_notification_log.sql`:

```sql
-- The log of the sent messages (design 18). Item R1-05.
-- No column holds a message text, a code or a full recipient. The table has no default rights for
-- prb_app: each right is explicit. The runner adds the audit triggers after this file.

create table notification_log (
  id                  bigint      generated always as identity,
  job_id              uuid        not null,
  purpose             text        not null,
  channel             text        not null,
  template_code       text        not null,
  dlt_template_id     text,
  recipient_masked    text        not null,
  status              text        not null,
  provider            text        not null,
  provider_message_id text,
  attempts            integer     not null,
  error_code          text,
  queued_at           timestamptz not null,
  finished_at         timestamptz not null,
  constraint notification_log_pkey primary key (id),
  constraint notification_log_job_id_key unique (job_id),
  constraint notification_log_channel_check check (channel in ('sms', 'email')),
  constraint notification_log_dlt_template_id_check check (
    channel <> 'sms' or (dlt_template_id is not null and dlt_template_id ~ '^[0-9]{19}$')),
  constraint notification_log_recipient_masked_check check (recipient_masked !~ '[0-9]{3}'),
  constraint notification_log_status_check check (status in ('sent', 'failed', 'expired')),
  constraint notification_log_attempts_check check (attempts >= 0)
);
revoke all on notification_log from public, prb_app, prb_read;
grant select, insert on notification_log to prb_app;
```

`prb_app` gets no right on the sequence of `notification_log.id` (the same as
`drive_statistic.id` of R1-04).

### The Redis scripts

The 4 scripts are fixed texts in `packages/notify/src/otp/scripts.ts`. The service registers them
with `defineCommand`. All times are epoch milliseconds of the service clock.

`otpRequest` (4 keys):

```lua
-- KEYS: 1 state, 2 cooldown, 3 recipient counter, 4 IP counter
-- ARGV: 1 now, 2 cooldown end, 3 recipient limit, 4 recipient window end, 5 IP limit,
--       6 IP window end, 7 hash, 8 expiresAt, 9 state TTL s, 10 cooldown TTL s,
--       11 recipient counter TTL s, 12 IP counter TTL s
local now = tonumber(ARGV[1])
local wait = 0
local cooldownEnd = tonumber(redis.call('GET', KEYS[2]))
if cooldownEnd and now < cooldownEnd then wait = cooldownEnd - now end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[3]) then
  wait = math.max(wait, tonumber(ARGV[4]) - now)
end
if tonumber(redis.call('GET', KEYS[4]) or '0') >= tonumber(ARGV[5]) then
  wait = math.max(wait, tonumber(ARGV[6]) - now)
end
if wait > 0 then return {0, wait} end
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'hash', ARGV[7], 'expiresAt', ARGV[8], 'tries', '0')
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[9]))
redis.call('SET', KEYS[2], ARGV[2], 'EX', tonumber(ARGV[10]))
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], tonumber(ARGV[11])) end
if redis.call('INCR', KEYS[4]) == 1 then redis.call('EXPIRE', KEYS[4], tonumber(ARGV[12])) end
return {1, 0}
```

`otpTakeTry` (2 keys):

```lua
-- KEYS: 1 state, 2 verify IP counter
-- ARGV: 1 now, 2 verify IP limit, 3 verify IP window end, 4 counter TTL s, 5 max tries
local now = tonumber(ARGV[1])
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then
  return {'limited', tonumber(ARGV[3]) - now}
end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], tonumber(ARGV[4])) end
local state = redis.call('HMGET', KEYS[1], 'hash', 'expiresAt')
if not state[1] then return {'none'} end
if now >= tonumber(state[2]) then
  redis.call('DEL', KEYS[1])
  return {'none'}
end
local last = 0
if redis.call('HINCRBY', KEYS[1], 'tries', 1) >= tonumber(ARGV[5]) then
  redis.call('DEL', KEYS[1])
  last = 1
end
return {'try', state[1], last}
```

`otpFinish` (2 keys). The service calls it only after the compare in Node.js is true:

```lua
-- KEYS: 1 state, 2 token
-- ARGV: 1 hash, 2 last (0 or 1), 3 binding, 4 token expiresAt, 5 token TTL s
if ARGV[2] == '0' then
  if redis.call('HGET', KEYS[1], 'hash') ~= ARGV[1] then return 0 end
  redis.call('DEL', KEYS[1])
end
redis.call('HSET', KEYS[2], 'binding', ARGV[3], 'expiresAt', ARGV[4])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[5]))
return 1
```

`otpConsume` (1 key):

```lua
-- KEYS: 1 token. ARGV: 1 now, 2 binding
local token = redis.call('HMGET', KEYS[1], 'binding', 'expiresAt')
if not token[1] then return 0 end
redis.call('DEL', KEYS[1])
if token[1] ~= ARGV[2] then return 0 end
if tonumber(ARGV[1]) >= tonumber(token[2]) then return 0 end
return 1
```

Rules that follow from the scripts:

- A request is accepted when `now >= cooldown end`. An OTP is valid when `now < expiresAt`. A token
  is valid when `now < expiresAt`.
- When more than 1 limit refuses a request, `Retry-After` is the longest wait.
- The try that reaches `OTP_MAX_TRIES` removes the state in `otpTakeTry`. When that try has the
  right code, `otpFinish` (with `last` = `1`) still writes the token.
- `otpFinish` with `last` = `0` writes the token only when it removes the state. Thus, of many
  right verifies at the same time, exactly 1 gets a token.
- A well-formed verify counts on the verify IP counter, also when no OTP state exists.

### Rules for the tests

- `E` uses `startOwnRedis()` (Task 1), 1 container for each test file, with `FLUSHALL` in
  `beforeEach` (plan change P2). PostgreSQL comes from `startAuditWorld()` of `@prb/test-world` with
  `stateA()` (it applies all central files) and the URL `world.appUrl` (login `prb_app`).
- The settings of a test come from `notifyTestEnv()` (Task 1) and `loadNotifyConfig` or
  `loadOtpConfig`. `K1` is `OTP_HMAC_KEY` of that environment. `J1` is its `NOTIFY_JOB_KEY`.
- In `packages/notify/test`, a test that must know the code stubs `randomInt`:

  ```ts
  vi.mock('node:crypto', async (importOriginal) => {
    const real = await importOriginal<typeof import('node:crypto')>();
    return {
      ...real,
      randomInt: vi.fn(real.randomInt),
      timingSafeEqual: vi.fn(real.timingSafeEqual),
    };
  });
  ```

  Then `vi.mocked(randomInt).mockReturnValueOnce(482913)` (and `105267`, `730148`). The source
  files import the functions by name: `import { randomInt } from 'node:crypto'`.

- In `apps/api/test` and `apps/worker/test`, `@prb/notify` is a built package and `vi.mock` does
  not change it. There, "the code" is the 6 digits in `FS.sent[i].text` or `FE.sent[i].text`, or
  `variables.code` of the job of the queue, decrypted with `decryptJobPayload(J1, job.id,
job.data)` (plan change P6). Where a test case says "`randomInt` gives `482913`", the test reads
  the real code and uses it for each assertion on `482913`. The wrong codes of the test case
  (`000000`, `666666`, `123456`, `111111`, `000001` ...) stay as literals. If the real code is
  equal to a wrong code of the test, the test helper `freshOtp()` asks again for the next mobile
  number of its list.
- `W` is `startNotificationWorker` of `@prb/notify` in `packages/notify/test` and `apps/api/test`
  (the API cannot import `apps/worker`), and `startWorker` in `apps/worker/test` (plan change P3).
  Each `W` gets a new BullMQ prefix `test-<uuid>`, the same clock as the service, the fake SMS
  adapter `FS` and the memory email adapter `FE`.
- "Wait until `W` is idle" means: wait until the queue has no waiting, active, delayed or
  prioritized job (poll `queue.getJobCounts()` each 50 ms, with a limit of 30 s).
- "Dump Redis" is the helper `dumpRedis(redis)` of `packages/testing/src/redis-dump.ts` (Task 1).
- A test builds a pattern with string functions (`split`, `startsWith`, `indexOf`), not with
  `new RegExp(<variable>)`.

---

## Task 1: Test support in `@prb/testing`

**Files:**

- Create: `packages/testing/src/own-redis.ts`, `packages/testing/src/mailpit.ts`,
  `packages/testing/src/notify-env.ts`, `packages/testing/src/redis-dump.ts`
- Create (tests): `packages/testing/src/own-redis.test.ts`, `packages/testing/src/mailpit.test.ts`,
  `packages/testing/src/notify-env.test.ts`
- Modify: `packages/testing/src/index.ts`, `packages/testing/package.json` (move `ioredis` from
  `devDependencies` to `dependencies`: `redis-dump.ts` takes a client of the caller, so only the
  type is needed; keep the version `^6.1.0`)

**Interfaces:**

- Consumes: `testPassword(label: string): string` (`packages/testing/src/secrets.ts`); the pattern
  of `startObjectStore` (`object-store.ts`: fixed host port, `docker stop` and `docker start`).
- Produces:

  ```ts
  export interface OwnRedis {
    url: string; // redis://host:port, the same after stopServer() and startServer()
    stopServer(): Promise<void>; // docker stop: the data is lost (no persistence)
    startServer(): Promise<void>; // docker start, then wait for PONG
    stop(): Promise<void>; // remove the container
  }
  export function startOwnRedis(): Promise<OwnRedis>; // always a container; never TEST_REDIS_URL

  export interface StartedMailpit {
    smtpUrl: string; // smtp://host:port
    apiUrl: string; // http://host:port
    stopServer(): Promise<void>;
    startServer(): Promise<void>; // then wait until GET <apiUrl>/readyz gives 200
    stop(): Promise<void>;
  }
  export const MAILPIT_IMAGE: string; // the image text of infra/dev/docker-compose.yml
  export function startMailpit(): Promise<StartedMailpit>;

  // A new environment for each call: the 2 keys are made at run time.
  export function notifyTestEnv(): {
    OTP_HMAC_KEY: string; // testPassword('otp-hmac'): 33 characters
    NOTIFY_JOB_KEY: string; // base64 of sha256(testPassword('notify-job')): 32 bytes
    SMS_ADAPTER: 'fake';
    EMAIL_ADAPTER: 'memory';
    EMAIL_FROM: 'no-reply@prb.example.test';
    SMS_DLT_ENTITY_ID: '1001000000000000001';
  };

  // All keys and values as 1 text. `redis` is an ioredis client of the caller.
  export function dumpRedis(redis: Redis): Promise<string>;
  ```

- [ ] **Step 1: Write the failing tests.**
  - `own-redis.test.ts`, `TC-R1-05-17 (support) startOwnRedis gives a Redis that stops and starts
on the same URL`: with `TEST_REDIS_URL` set to `redis://127.0.0.1:1` in the test, `startOwnRedis()`
    gives another URL; `PING` gives `PONG`; after `stopServer()` a `PING` with `connectTimeout`
    1000 and no retry fails; after `startServer()` a new client on the same `url` gets `PONG`.
  - `own-redis.test.ts`, `TC-R1-05-10 (support) dumpRedis reads each key type`: write 1 string, 1
    hash, 1 list, 1 set, 1 sorted set and 1 stream; the dump contains each key name and each
    value.
  - `mailpit.test.ts`, `TC-R1-05-53 (support) startMailpit has the image of the dev stack and
answers`: `MAILPIT_IMAGE` is equal to `services.mailpit.image` of
    `infra/dev/docker-compose.yml` (read with the package `yaml`, as `dev-compose.test.ts`; if
    `@prb/testing` has no `yaml` dependency, compare with a line of the file that the test reads
    as text); `GET <apiUrl>/api/v1/messages` gives 200 with `total` `0`; `smtpUrl` starts with
    `smtp://`; after `stopServer()` the `fetch` fails; after `startServer()` it gives 200.
  - `notify-env.test.ts`, `TC-R1-05-03 (support) notifyTestEnv makes new keys at each call`:
    `OTP_HMAC_KEY` has 33 characters and starts with `otp-hmac-`; `Buffer.from(NOTIFY_JOB_KEY,
'base64')` has 32 bytes and `NOTIFY_JOB_KEY` matches `^[A-Za-z0-9+/]{43}=$`; 2 calls give
    different keys; the other 4 values are the values above.
- [ ] **Step 2: Run** `pnpm --filter @prb/testing test`. Expected: FAIL, the modules
      `./own-redis.js`, `./mailpit.js`, `./notify-env.js` and `./redis-dump.js` do not exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-03, TC-R1-05-10, TC-R1-05-17, TC-R1-05-53 (test support)"`
- [ ] **Step 4: Implement.**
  - `own-redis.ts`: `GenericContainer('redis:7-alpine')` with a free host port (copy `freePort`
    of `object-store.ts` into a shared file `packages/testing/src/free-port.ts` and use it in
    both), `Wait.forListeningPorts()`, then a `PING` loop.
  - `mailpit.ts`: `GenericContainer(MAILPIT_IMAGE)`, container ports `1025` and `8025` on 2 free
    host ports. No credentials.
  - `redis-dump.ts`: `SCAN` with `COUNT 1000` until the cursor is `0`; `TYPE`; then `GET`,
    `HGETALL`, `LRANGE 0 -1`, `SMEMBERS`, `ZRANGE 0 -1 WITHSCORES` or `XRANGE - +`; join with
    line breaks.
  - Export all from `index.ts`.
- [ ] **Step 5: Run** `pnpm --filter @prb/testing test && pnpm --filter @prb/testing lint && pnpm --filter @prb/testing typecheck`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 6: Commit.** `git commit -m "test: own Redis, Mailpit and notify settings for integration tests"`

---

## Task 2: Central migration `0004_notification_log`

**Files:**

- Create: `packages/db/migrations/central/0004_notification_log.sql`
- Create (test): `packages/db/test/notification-log.test.ts`
- Modify (tests, only lists of central files or central tables): `packages/db/test/audit-default-rights.test.ts`,
  `packages/db/test/summary-migrate.test.ts`, `packages/db/test/audit-triggers.test.ts`,
  `packages/db/test/migrate-central.test.ts`, `packages/test-world/src/support.test.ts`,
  `packages/summary/test/rebuild.test.ts`, `packages/repo-tests/src/summary-migrations.test.ts`
  (each only if its run fails after Step 4)
- Modify: `README.md` (the list of central migration files, if it has one)

**Interfaces:**

- Consumes: `startWorld()`, `World` (`packages/db/test/support/world.js`); `withAdmin`,
  `withLogin`, `historyOf` (`support/clients.js`); `sqlState` (`support/errors.js`);
  `inTestActor<DB, T>(db: Kysely<DB>, fn: (trx: Transaction<DB>) => Promise<T>): Promise<T>`
  (`support/actor.js`); `migrateCentral` of `@prb/db`. Follow `summary-central.test.ts` for the
  set-up.
- Produces: the table `notification_log` (SQL in "Values of this plan").

- [ ] **Step 1: Write the failing tests** in `notification-log.test.ts`. A valid row for the
      inserts: `job_id` a new UUID, `purpose` `registration`, `channel` `sms`, `template_code`
      `otp_registration_sms`, `dlt_template_id` `1007000000000000011`, `recipient_masked`
      `98******01`, `status` `sent`, `provider` `fake`,
      `provider_message_id` `fake-sms-1`, `attempts` `1`, `error_code` null, `queued_at` and
      `finished_at` `now()`.
  - `TC-R1-05-56 the central database has notification_log with its columns and constraints`:
    `schema_migration` has `0004_notification_log`. `information_schema.columns` gives exactly
    the 14 columns of the SQL with their types and null rules, in this order. The constraints are
    exactly `notification_log_pkey` (`p`), `notification_log_job_id_key` (`u`) and the 5 checks
    `notification_log_channel_check`, `notification_log_dlt_template_id_check`,
    `notification_log_recipient_masked_check`, `notification_log_status_check`,
    `notification_log_attempts_check`. No column is named `text`, `body`, `code`, `otp`,
    `recipient` or `mobile`. `pg_get_userbyid(relowner)` is `prb_owner`. A second
    `migrateCentral` gives `applied: []`.
  - `TC-R1-05-57 notification_log has the audit triggers`: `select * from
audit_trigger_problems()` gives 0 rows. `pg_trigger` has for `notification_log` the enabled
    triggers `audit_row` (the argument `id`) and `audit_truncate`.
  - `TC-R1-05-58 prb_app can only select and insert; prb_read has no right`:
    `has_table_privilege` for the 7 privileges `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`,
    `REFERENCES`, `TRIGGER`: `prb_app` true, true, false, false, false, false, false; `prb_read`
    7 times false. As `prb_app` in `inTestActor`: the insert of a valid row works (row `n1`). The
    `update ... set status = 'sent' where id = n1`, the `delete ... where id = n1` and the
    `truncate notification_log` each give SQLSTATE `42501`. As `sql_user_1` (make the login as
    the R1-03 tests do): `select * from notification_log` gives `42501`. The row `n1` is equal
    before and after.
  - `TC-R1-05-59 the checks refuse a bad row` (admin session, each insert in its own
    transaction): (a) `status` `queued`, (b) `channel` `fax`, (c) `channel` `sms` with
    `dlt_template_id` null, (d) `dlt_template_id` `12345`, (e) `recipient_masked` `9876500001`,
    (f) `attempts` `-1` each give `23514`. (g) the `job_id` of a row that exists gives `23505`. A
    valid row with `channel` `email` and `dlt_template_id` null works.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test -- notification-log`. Expected: FAIL, the
      relation `notification_log` does not exist and `schema_migration` has no row
      `0004_notification_log`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-56, TC-R1-05-57, TC-R1-05-58, TC-R1-05-59"`
- [ ] **Step 4: Write the migration file** with exactly the SQL of "Values of this plan".
- [ ] **Step 5: Run** `pnpm --filter @prb/db test`, then
      `pnpm --filter @prb/test-world test`, `pnpm --filter @prb/summary test`,
      `pnpm --filter @prb/audit test` and `pnpm --filter @prb/repo-tests test`. An existing test
      can fail because a list of central migration names or of central data tables has 1 more
      name. Add `0004_notification_log` (after `0003_outbox_summary`, only in the central lists)
      or `notification_log` to that list. Do not remove or weaken an assertion. Expected at the
      end: all PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): central table notification_log with explicit grants"`

---

## Task 3: `@prb/notify` package, settings and errors

**Files:**

- Create: `packages/notify/package.json`, `tsconfig.json`, `tsconfig.build.json`,
  `vitest.config.ts`, `turbo.json` (copy the files of `packages/summary`; name `@prb/notify`;
  dependencies `@prb/config` `workspace:*` and `zod` `^4.6.7`; dev dependency `@prb/testing`
  `workspace:*`; `vitest.config.ts` keeps `env: { TEST_POSTGRES_URL: '' }` and the threshold
  `lines: 80`)
- Create: `packages/notify/src/index.ts`, `src/errors.ts`, `src/config.ts`
- Create (tests): `packages/notify/test/config.unit.test.ts`,
  `packages/repo-tests/src/notify-source.test.ts`
- Modify: `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/package.json` (dev
  dependency `@prb/notify`), `packages/repo-tests/src/db-boundaries.test.ts` (add the files of
  `packages/notify/src` to the scan, as for `packages/summary/src`), `.env.example`

**Interfaces:**

- Consumes: `ConfigError` (`constructor(variables: string[])`) of `@prb/config`; the pattern of
  `loadSummaryJobsConfig` (`packages/summary/src/config.ts`): numbers are strings that a regular
  expression checks, the error has only variable names in the order of the schema.
- Produces:

  ```ts
  // errors.ts
  export type NotifyErrorCode = /* the codes of "Values of this plan" */;
  export class NotifyError extends Error {
    readonly code: NotifyErrorCode;
    readonly template?: string; // a template code, never a value of a caller
    constructor(code: NotifyErrorCode, template?: string); // message = code, name = 'NotifyError'
  }
  export class TransientSendError extends Error {
    readonly code = 'transient_send_error';
  } // name = 'TransientSendError'; the message is of the adapter and is never logged
  export class PermanentSendError extends Error {
    readonly code = 'permanent_send_error';
  }

  // config.ts
  export interface OtpConfig {
    otpTtlSeconds: number;
    otpMaxTries: number;
    resendCooldownSeconds: number;
    recipientLimit: number;
    recipientWindowSeconds: number;
    ipLimit: number;
    ipWindowSeconds: number;
    verifyIpLimit: number;
    verifyIpWindowSeconds: number;
    verificationTtlSeconds: number;
    attempts: number;
    backoffMs: number;
    otpHmacKey: string;
    notifyJobKey: Buffer; // 32 bytes
  }
  export interface NotifyConfig extends OtpConfig {
    concurrency: number;
    smsAdapter: 'fake';
    emailAdapter: 'memory' | 'smtp';
    smtpUrl?: string;
    emailFrom: string;
    smsDltEntityId: string;
  }
  // The API: the 12 numeric settings that it uses and the 2 keys. No adapter setting (P1).
  export function loadOtpConfig(env: NodeJS.ProcessEnv): OtpConfig;
  // The worker: all settings.
  export function loadNotifyConfig(env: NodeJS.ProcessEnv): NotifyConfig;
  ```

- [ ] **Step 1: Write the failing tests.** In `config.unit.test.ts`, `env()` is
      `{ NODE_ENV: 'test', ...notifyTestEnv() }`.
  - `TC-R1-05-01 the required values give the defaults`: `loadNotifyConfig(env())` has
    `otpTtlSeconds` `300`, `otpMaxTries` `5`, `resendCooldownSeconds` `60`, `recipientLimit` `5`,
    `recipientWindowSeconds` `3600`, `ipLimit` `30`, `ipWindowSeconds` `600`, `verifyIpLimit`
    `60`, `verifyIpWindowSeconds` `600`, `verificationTtlSeconds` `600`, `attempts` `4`,
    `backoffMs` `2000`, `concurrency` `20`, `otpHmacKey` = `K1`,
    `notifyJobKey.equals(Buffer.from(J1, 'base64'))`, `smsAdapter` `fake`, `emailAdapter`
    `memory`, `emailFrom` `no-reply@prb.example.test`, `smsDltEntityId` `1001000000000000001`.
    The result has no key `smtpUrl`.
  - `TC-R1-05-02` (`it.each` over the 13 names with their lowest and highest values of "Values of
    this plan"): the lowest and the highest value load with that value. Each of the lowest minus
    1, the highest plus 1, `''`, `abc`, `1.5`, `-1`, `0x10` throws `ConfigError` with `variables`
    exactly `[<the name>]`; the message contains the name and does not contain the value (for
    `''`, check only the name).
  - `TC-R1-05-03 the 2 keys are required and never shown`: `OTP_HMAC_KEY` missing, `''` and 31
    characters throw `ConfigError` `['OTP_HMAC_KEY']`; 32 characters load. `NOTIFY_JOB_KEY`
    missing, base64 of 31 bytes, base64 of 33 bytes and `not-base64!` throw `['NOTIFY_JOB_KEY']`;
    base64 of 32 bytes loads. For each error: `message`, `String(error)`, `JSON.stringify(error)`
    and `stack` do not contain the given value. Make each test value at run time
    (`testPassword`, `randomBytes`). The same cases pass for `loadOtpConfig`.
  - `TC-R1-05-04 the adapters of the settings`: (a) `NODE_ENV` `development` and `test` with
    `fake` and `memory` load. (b) `EMAIL_ADAPTER=smtp` without `SMTP_URL`: `['SMTP_URL']`. (c)
    `SMTP_URL=http://127.0.0.1:1025`: `['SMTP_URL']`. (d) `SMTP_URL=smtp://127.0.0.1:1025` loads
    with `smtpUrl`. (e) `NODE_ENV=production` with `fake` and `memory`:
    `['SMS_ADAPTER', 'EMAIL_ADAPTER']`. (f) `SMS_ADAPTER=twilio` and (g) `SMS_ADAPTER` missing:
    `['SMS_ADAPTER']`. Also: `loadOtpConfig` with `NODE_ENV=production` and no adapter setting
    loads (plan change P1).
  - `TC-R1-05-26 (settings object) no setting chooses a code`: with `OTP_FIXED_CODE=000000`,
    `OTP_MASTER_CODE=666666`, `OTP_BYPASS=true`, `MASTER_OTP=000000`, `OTP_TEST_CODE=123456`
    added, for `NODE_ENV` `test` and `development`: `Object.keys(loadOtpConfig(env)).sort()` is
    exactly the 14 keys of `OtpConfig`, and `Object.keys(loadNotifyConfig(env)).sort()` is
    exactly its 19 keys (no `smtpUrl`).
  - `notify-source.test.ts`, `TC-R1-05-05 the source has no fixed OTP and no weak random
source`: read each `.ts` file (not `.test.ts`) of `packages/notify/src`, `apps/api/src` and
    `apps/worker/src` (expect 1 or more files of `packages/notify/src`), `.env.example` and
    `infra/dev/docker-compose.yml`. No text has `Math.random`, `pseudoRandomBytes` or
    `getRandomValues`. No source text has a quoted literal that is exactly `000000`, `666666`,
    `111111`, `123456` or `999999`, or one of these 5 as a full number token (the character
    before and after is not a letter, a digit or `_`). No line of `.env.example` or of the
    compose file has one of the 5 as a full value. No text has a setting name (a word in capital
    letters with `_`) that contains `FIXED`, `MASTER`, `BYPASS`, `STATIC`, `DEBUG_OTP`,
    `TEST_OTP` or `DEFAULT_OTP`. In `packages/notify/src`, each name that a file imports from
    `node:crypto` is in the list `randomInt`, `randomBytes`, `randomUUID`, `createHmac`,
    `createHash`, `createCipheriv`, `createDecipheriv`, `timingSafeEqual`, and no file imports
    the default or the namespace of `node:crypto`. Use only literal regular expressions and
    string functions.
  - `env-example.test.ts`, `TC-R1-05-03 (.env.example) has the notify settings with fake values
that no other file has`: `loadNotifyConfig(parseEnv(text))` loads. For `OTP_HMAC_KEY` and
    `NOTIFY_JOB_KEY`: `git grep -l -F <value>` (with `execFileSync('git', ['grep', '-l', '-F',
value])`) gives exactly `.env.example`.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/notify test` and
      `pnpm --filter @prb/repo-tests test`. Expected: FAIL, `loadNotifyConfig` is not exported,
      and `.env.example` has no `OTP_HMAC_KEY`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-01, TC-R1-05-02, TC-R1-05-03, TC-R1-05-04, TC-R1-05-05, TC-R1-05-26"`
- [ ] **Step 4: Implement.**
  - `errors.ts` and `config.ts` as in the Interfaces. 1 Zod schema for the 12 API numbers and the
    2 keys; `loadNotifyConfig` adds `NOTIFY_CONCURRENCY` and the adapter variables. A whole
    number is `^[0-9]{1,5}$` with the range. `NODE_ENV` is read only for the rule of the fake
    adapters: a value that is not `development` or `test` refuses `fake` and `memory`.
  - `.env.example`: add a block "OTP and notifications (R1-05)" with `OTP_HMAC_KEY`,
    `NOTIFY_JOB_KEY`, `SMS_ADAPTER=fake`, `EMAIL_ADAPTER=smtp`, `SMTP_URL=smtp://127.0.0.1:1025`,
    `EMAIL_FROM=no-reply@prb.example.test`, `SMS_DLT_ENTITY_ID=1001000000000000001`, and the 13
    numeric settings as comment lines with their defaults (`# OTP_TTL_SECONDS=300` ...).
    `OTP_HMAC_KEY` is a text of 32 or more characters that starts with `fake-dev-`.
    `NOTIFY_JOB_KEY` is the base64 of a text of exactly 32 ASCII characters that starts with
    `fake-dev-` (make it with `node -e`). Write these 2 values only in `.env.example`: not in
    this plan, not in the README and not in a test. Run `gitleaks detect --redact` locally. If it
    reports a value, choose a value with less entropy; do not add an allow rule.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test && pnpm --filter @prb/repo-tests test && pnpm lint && pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): package with validated OTP and notification settings"`

---

## Task 4: Recipients, IP limit keys, the code and the keyed hash

**Files:**

- Create: `packages/notify/src/recipient.ts`, `src/ip.ts`, `src/otp/code.ts`
- Create (tests): `packages/notify/test/recipient.unit.test.ts`, `test/ip.unit.test.ts`,
  `test/code.unit.test.ts`
- Modify: `packages/notify/src/index.ts`

**Interfaces:**

- Consumes: `NotifyError` (Task 3).
- Produces:

  ```ts
  // recipient.ts
  export const CHANNELS = ['sms', 'email'] as const;
  export type Channel = (typeof CHANNELS)[number];
  export const PURPOSES = ['registration', 'password_reset', 'contact_change'] as const;
  export type Purpose = (typeof PURPOSES)[number];
  export const PUBLIC_PURPOSES = ['registration', 'password_reset'] as const;
  // Throws NotifyError('invalid_recipient'). Never puts the value in an error.
  export function normalizeRecipient(channel: Channel, value: unknown): string;
  export function maskRecipient(channel: Channel, normal: string): string;
  export function recipientHash(hmacKey: string, channel: Channel, normal: string): string;
  export function smsAddress(normalMobile: string): string; // '+91' + the 10 digits

  // ip.ts. Throws NotifyError('invalid_ip').
  export function ipLimitKey(ip: string): string;

  // otp/code.ts
  export function generateOtpCode(): string; // 1 call of randomInt(0, 1000000)
  export interface OtpHashInput {
    purpose: Purpose;
    channel: Channel;
    recipient: string; // normal form
    code: string;
  }
  export function otpHash(hmacKey: string, input: OtpHashInput): Buffer; // 32 bytes
  // 1 call of timingSafeEqual with 2 buffers of 32 bytes. A stored text that is not 64 hex
  // characters gives false.
  export function otpHashMatches(storedHex: string, candidate: Buffer): boolean;
  ```

- [ ] **Step 1: Write the failing tests.**
  - `code.unit.test.ts` (with the `vi.mock` of "Rules for the tests", and
    `vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random'); })`):
    - `TC-R1-05-07 the code comes from randomInt`: with `randomInt` stubbed to `42`, `0`,
      `999999`, `482913`, 4 calls of `generateOtpCode()` give `000042`, `000000`, `999999`,
      `482913`. Each call calls `randomInt` exactly 1 time with `(0, 1000000)`. `Math.random` has
      0 calls.
    - `TC-R1-05-08 200,000 codes have an even spread` (the real `randomInt`): each code matches
      `/^[0-9]{6}$/`; at each of the 6 positions each digit comes between 19,000 and 21,000
      times; the count of different codes is 175,000 or more.
    - `TC-R1-05-09 the hash is a keyed hash of purpose, channel, recipient and code`:
      `otpHash(K1, { purpose: 'registration', channel: 'sms', recipient: '9876500001', code:
'482913' })` is equal to `createHmac('sha256', K1).update('otp:registration:sms:9876500001:482913').digest()`
      and not equal to `createHash('sha256').update('482913').digest()`. Each of the 5 changes
      (purpose `password_reset`, channel `email`, recipient `9876500003`, code `482914`, key
      `K2`) gives another hash. `otpHashMatches(first.toString('hex'), otpHash(K1, same))` is
      true; with the code `482914` it is false. Each check calls `timingSafeEqual` 1 time, and
      its 2 arguments have 32 bytes. `K1` and `K2` are 2 values of `testPassword('otp-hmac')`.
  - `recipient.unit.test.ts`:
    - `TC-R1-05-15 (unit) all forms of a mobile number give 1 normal form`: `+91 98765 00001`,
      `9876500001`, `09876500001`, `919876500001`, `+919876500001`, `98765-00001` give
      `9876500001`. `Known@Example.TEST` and `known@example.test` give `known@example.test`.
      The recipient hash of 2 forms is equal. `smsAddress('9876500001')` is `+919876500001`.
    - `TC-R1-05-14 (unit) a bad recipient is refused` (`it.each`): for `sms`: `undefined`, `''`,
      `987650000`, `98765000011`, `5876500001`, the number `9876500001`, `৯৮৭৬৫০০০০১`,
      `９８７６５００００１`, `known@example.test`, a string of 21 characters. For `email`: `known@`,
      `known@example.test\r\nBcc: x@example.test`, `knоwn@example.test` (Cyrillic `о`, written
      as `'knоwn@example.test'`), an address of 255 characters, `9876500001`. Each throws
      `NotifyError` `invalid_recipient`, and `message` and `stack` do not contain the value. The
      address `'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' +
'd'.repeat(56) + '.test'` (254 characters) is accepted; with `'d'.repeat(57)` (255) it is
      refused.
    - `TC-R1-05-59 (mask) the masked form has no run of 3 digits`: `9876500001` →
      `98******01`; `known@example.test` → `kn***@example.test`; `a@example.test` →
      `a***@example.test`; `12345@example.test` → `12***@example.test`; `ab@mail12345.test` →
      `ab***@mail12***.test`. No result matches `/[0-9]{3}/`.
    - `TC-R1-05-64 (mask) an apostrophe stays a character`: `o'brien@example.test` is accepted,
      and its masked form is `o'***@example.test`.
  - `ip.unit.test.ts`, `TC-R1-05-31 (unit) the limit key of an IP address`: `203.0.113.7` →
    `203.0.113.7`; `::ffff:203.0.113.7` and `::ffff:cb00:7107` → `203.0.113.7`;
    `2001:db8:1:2::10` and `2001:0DB8:0001:0002:0000:0000:0000:0011` → `2001:db8:1:2::/64`;
    `2001:db8:1:3::10` → `2001:db8:1:3::/64`; `::1` → `0:0:0:0::/64`. `fe80::1%eth0`,
    `203.0.113.7'; drop table notification_log; --`, `''` and `198.51.100.99, 203.0.113.7` throw
    `NotifyError` `invalid_ip`.
- [ ] **Step 2: Run** `pnpm --filter @prb/notify test`. Expected: FAIL, the 3 modules do not
      exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-07, TC-R1-05-08, TC-R1-05-09, TC-R1-05-14, TC-R1-05-15, TC-R1-05-31, TC-R1-05-59, TC-R1-05-64 (unit)"`
- [ ] **Step 4: Implement** the 3 files with the rules of "Values of this plan". `ip.ts` uses
      `isIP` of `node:net` and expands an IPv6 address by hand (no dependency).
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test && pnpm --filter @prb/repo-tests test -- notify-source`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): recipient rules, IP limit keys, OTP code and keyed hash"`

---

## Task 5: Templates with the DLT checks, and the fake adapters

**Files:**

- Create: `packages/notify/src/templates.ts`, `src/adapters/types.ts`, `src/adapters/fake.ts`
- Create (test): `packages/notify/test/templates.unit.test.ts`
- Modify: `packages/notify/src/index.ts`

**Interfaces:**

- Consumes: `NotifyError`, `TransientSendError`, `PermanentSendError` (Task 3); `Channel` (Task 4).
- Produces:

  ```ts
  // templates.ts
  export interface SmsTemplate {
    code: string;
    channel: 'sms';
    dltTemplateId: string;
    header: string;
    text: string; // each variable is {#var#}, in the order of `variables`
    variables: readonly string[];
  }
  export interface EmailTemplate {
    code: string;
    channel: 'email';
    subject: string;
    text: string; // a variable is {{name}}
    variables: readonly string[];
  }
  export interface TemplateRegistry {
    sms: readonly SmsTemplate[];
    email: readonly EmailTemplate[];
  }
  export const SMS_TEMPLATES: readonly SmsTemplate[];
  export const EMAIL_TEMPLATES: readonly EmailTemplate[];
  export const TEMPLATES: TemplateRegistry; // { sms: SMS_TEMPLATES, email: EMAIL_TEMPLATES }
  export function validateTemplates(registry: TemplateRegistry): void; // throws NotifyError
  // Throws unknown_template, template_channel_mismatch, missing_template_variable,
  // unknown_template_variable, invalid_template_variable. Returns nothing.
  export function checkTemplateUse(
    registry: TemplateRegistry,
    templateCode: string,
    channel: Channel,
    variables: Record<string, unknown>,
  ): void;
  export interface TemplateRenderer {
    renderSms(templateCode: string, variables: Record<string, string>): Omit<SmsMessage, 'to'>;
    renderEmail(
      templateCode: string,
      variables: Record<string, string>,
    ): { subject: string; text: string };
  }
  export function createTemplateRenderer(options: {
    registry?: TemplateRegistry; // default TEMPLATES
    entityId: string;
  }): TemplateRenderer;

  // adapters/types.ts
  export interface SmsMessage {
    to: string; // '+91' and 10 digits
    text: string;
    dltTemplateId: string;
    header: string;
    entityId: string;
    unicode: boolean;
  }
  export interface EmailMessage {
    to: string;
    from: string;
    subject: string;
    text: string;
  }
  export interface SendResult {
    providerMessageId: string;
  }
  export interface SmsAdapter {
    readonly provider: string;
    send(message: SmsMessage): Promise<SendResult>;
  }
  export interface EmailAdapter {
    readonly provider: string;
    send(message: EmailMessage): Promise<SendResult>;
  }

  // adapters/fake.ts
  export interface FakeControls<M> {
    readonly sent: M[]; // the successful calls; at most the last 10,000
    readonly calls: number; // all calls, also the calls that threw
    readonly callTimes: number[]; // Date.now() of each call
    failNext(count: number, error: () => Error): void; // Infinity: each call
  }
  export function createFakeSmsAdapter(): SmsAdapter & FakeControls<SmsMessage>; // provider 'fake'
  export function createMemoryEmailAdapter(): EmailAdapter & FakeControls<EmailMessage>; // 'memory'
  ```

  The fake SMS adapter returns `fake-sms-<n>`, the memory email adapter `memory-email-<n>` (`n`
  counts the successful sends, from 1).

- [ ] **Step 1: Write the failing tests** in `templates.unit.test.ts`. A test registry is a copy
      of `TEMPLATES` with 1 change.
  - `TC-R1-05-06 a template that does not meet the DLT rules is refused`: (a)
    `validateTemplates(TEMPLATES)` returns. For `otp_registration_sms`: (b) no key
    `dltTemplateId`, (c) `''`, (d) `null` → `NotifyError` `template_without_dlt_id` with
    `template` `otp_registration_sms`. (e) `100700000000000001`, (f) `10070000000000000011`, (g)
    `1007-00000000000001` → `invalid_dlt_template_id`. (h) header `WBPRB`, (i) `wbprbt` →
    `invalid_dlt_header`. (j) a second template with the code `otp_registration_sms` and another
    DLT ID → `duplicate_template`. (k) 2 SMS templates with the same DLT ID →
    `duplicate_dlt_template_id`. (l) a text with 2 `{#var#}` and the list `['code']` →
    `template_variable_mismatch`.
  - `TC-R1-05-40 renderSms fills only the variable`:
    `createTemplateRenderer({ entityId: '1001000000000000001' }).renderSms('otp_registration_sms',
{ code: '482913' })` is exactly `{ text: '482913 is your OTP for WBPRB registration. It is valid
for 5 minutes. Do not share it with anyone. - WBPRB', dltTemplateId: '1007000000000000011',
header: 'WBPRBT', entityId: '1001000000000000001', unicode: false }`.
  - `TC-R1-05-43 a Bengali template keeps its bytes`: a registry with `test_bn_sms` (DLT ID
    `1007000000000000099`, header `WBPRBT`, text `আপনার পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ OTP হল {#var#}। এটি ৫ মিনিট বৈধ।`,
    variables `['code']`). `renderSms('test_bn_sms', { code: '482913' })` gives the text
    `আপনার পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ OTP হল 482913। এটি ৫ মিনিট বৈধ।`; `Buffer.from(text, 'utf8')` is
    equal to the buffer of the template text with `{#var#}` replaced; no `?`; `unicode` true.
    After `createFakeSmsAdapter().send({ to: '+919876500001', ...message })`, the bytes of
    `sent[0].text` are the same, and the result is `{ providerMessageId: 'fake-sms-1' }`.
  - `TC-R1-05-44 each SMS template meets the DLT rules`: for each template of `SMS_TEMPLATES`:
    `dltTemplateId` matches `/^[0-9]{19}$/`; `header` is `WBPRBT`; the count of `{#var#}` in the
    text is equal to `variables.length`. Render it with a value of 1 character (`7`) and of 30
    characters (`'a'.repeat(30)`) for each variable: the rendered text starts with the fixed part
    before the first `{#var#}`, ends with the fixed part after the last, and each fixed part
    between 2 variables is there in order (check with `split('{#var#}')`, `startsWith`,
    `endsWith` and `indexOf`). No template of `EMAIL_TEMPLATES` has a key `dltTemplateId`,
    `header` or `entityId`. The 3 SMS texts and the 3 email subjects are the texts of "Values of
    this plan".
- [ ] **Step 2: Run** `pnpm --filter @prb/notify test -- templates`. Expected: FAIL,
      `./templates.js` does not exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-06, TC-R1-05-40, TC-R1-05-43, TC-R1-05-44"`
- [ ] **Step 4: Implement.**
  - `validateTemplates`, for each SMS template in order: DLT ID missing, `''` or not a string →
    `template_without_dlt_id`; not 19 digits → `invalid_dlt_template_id`; header →
    `invalid_dlt_header`; the count of `{#var#}` not equal to `variables.length`, or a variable
    name 2 times → `template_variable_mismatch`. For each email template: each variable is 1 or
    more times in the subject or the text as `{{name}}`, and each `{{...}}` names a variable →
    else `template_variable_mismatch`. Then, for the full registry: a code 2 times (SMS and email
    together) → `duplicate_template`; a DLT ID 2 times → `duplicate_dlt_template_id`. Each error
    has `template` = the template code.
  - `checkTemplateUse`: the template of the code → `unknown_template`; its channel →
    `template_channel_mismatch`; a variable of the list that is not in the object →
    `missing_template_variable`; a key that is not in the list → `unknown_template_variable`; a
    value that does not meet the variable rule of its channel → `invalid_template_variable`.
  - The renderer calls `checkTemplateUse`, then replaces each `{#var#}` in order (SMS) or each
    `{{name}}` (email) with `split` and `join`. It does not normalize the text.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): template registry with DLT checks, adapter interfaces, fake adapters"`

---

## Task 6: Job encryption and the notifier

**Files:**

- Create: `packages/notify/src/job.ts`, `src/notifier.ts`
- Create (tests): `packages/notify/test/job-crypto.unit.test.ts`, `test/notifier.unit.test.ts`
- Modify: `packages/notify/src/index.ts`

**Interfaces:**

- Consumes: `checkTemplateUse`, `TEMPLATES`, `TemplateRegistry` (Task 5); `normalizeRecipient`,
  `Channel` (Task 4); `NotifyError` (Task 3).
- Produces:

  ```ts
  // job.ts
  export const NOTIFICATION_QUEUE = 'notification';
  export const NOTIFICATION_JOB = 'send';
  export interface JobPayload {
    templateCode: string;
    channel: Channel;
    recipient: string; // normal form
    variables: Record<string, string>;
    purpose: string; // ^[a-z][a-z_]{0,39}$
    expiresAt: string | null; // ISO time; null for a message that does not expire
    queuedAt: string; // ISO time of the service clock
  }
  export interface EncryptedJobData {
    v: 1;
    enc: string;
  }
  export function encryptJobPayload(
    key: Buffer,
    jobId: string,
    payload: JobPayload,
  ): EncryptedJobData;
  // Throws NotifyError('invalid_job_payload') for each fault: data that is not exactly { v: 1,
  // enc }, a bad text, a wrong key, a changed byte, another job ID, a payload that is not valid.
  export function decryptJobPayload(key: Buffer, jobId: string, data: unknown): JobPayload;

  // notifier.ts
  export interface NotificationJobOptions {
    jobId: string;
    attempts: number;
    backoff: { type: 'exponential'; delay: number };
    priority: number;
    removeOnComplete: { count: number };
    removeOnFail: { count: number };
  }
  export interface NotificationQueue {
    add(name: string, data: EncryptedJobData, options: NotificationJobOptions): Promise<unknown>;
  }
  export interface EnqueueInput {
    templateCode: string;
    channel: Channel;
    recipient: string;
    variables: Record<string, string>;
    purpose: string;
    expiresAt?: Date; // given for an OTP: priority 1. Not given: priority 10
  }
  export interface Notifier {
    enqueue(input: EnqueueInput): Promise<{ jobId: string }>;
  }
  export function createNotifier(deps: {
    queue: NotificationQueue;
    jobKey: Buffer;
    attempts: number;
    backoffMs: number;
    templates?: TemplateRegistry; // default TEMPLATES
    now?: () => Date; // default the real time
  }): Notifier;
  ```

- [ ] **Step 1: Write the failing tests.** `J1` and `J2` are 2 keys of `notifyTestEnv()`.
  - `job-crypto.unit.test.ts`:
    - `TC-R1-05-45 (unit) the job data is { v, enc } and holds no clear value`: for the payload
      `{ templateCode: 'otp_registration_sms', channel: 'sms', recipient: '9876500001', variables:
{ code: '482913' }, purpose: 'registration', expiresAt: '2026-12-07T10:05:00.000Z', queuedAt:
'2026-12-07T10:00:00.000Z' }` and a job ID of `randomUUID()`: `Object.keys(data)` is `['v',
'enc']`, `data.v` is `1`; `JSON.stringify(data)` does not contain `482913`, `9876500001` or
      `otp_registration_sms`; `decryptJobPayload(J1, jobId, data)` is equal to the payload; 2
      encryptions of the same payload give 2 different `enc` texts.
    - `TC-R1-05-46 (unit) a job that the API did not make is refused`: each of these throws
      `NotifyError` `invalid_job_payload`: (a) `enc` with 1 byte changed (decode, flip 1 bit,
      encode); (b) the payload encrypted with `J2`; (c) the clear object `{ templateCode:
'otp_registration_sms', channel: 'sms', recipient: '9876500001', variables: { code: '000000'
} }`; `{ v: 2, enc }`; `{ v: 1, enc, extra: 1 }`; `null`; the right data with another job ID;
      a right encryption of a payload with a missing `queuedAt`. No error message contains a part
      of the payload.
  - `notifier.unit.test.ts` (the queue is `{ add: vi.fn() }`; `attempts` `4`, `backoffMs` `2000`,
    `now` gives `T0`):
    - `TC-R1-05-45 (notifier) enqueue adds 1 encrypted job with the options`: after `enqueue({
templateCode: 'otp_registration_sms', channel: 'sms', recipient: '+91 98765 00001', variables:
{ code: '482913' }, purpose: 'registration', expiresAt: new Date(T0 + 300 s) })`, `add` has 1
      call: name `send`; options exactly `{ jobId, attempts: 4, backoff: { type: 'exponential',
delay: 2000 }, priority: 1, removeOnComplete: { count: 1000 }, removeOnFail: { count: 5000 } }`;
      `jobId` is a UUID v4 and is the returned `jobId`; the decrypted data has `recipient`
      `9876500001`, `expiresAt` `2026-12-07T10:05:00.000Z`, `queuedAt` `2026-12-07T10:00:00.000Z`.
      Without `expiresAt`: `priority` `10` and `expiresAt` null.
    - `TC-R1-05-41 an unknown template is refused`: (a) `otp_login_sms` and (b) `''` →
      `unknown_template`; (c) `otp_registration_sms` with channel `email` and (d)
      `otp_registration_email` with channel `sms` → `template_channel_mismatch`. `add` has 0
      calls.
    - `TC-R1-05-42 the variables must meet the template`: for `otp_registration_sms`: `{}` →
      `missing_template_variable`; `{ code: '482913', extra: 'x' }` →
      `unknown_template_variable`; `{ code: '' }`, `{ code: 'a'.repeat(31) }`,
      `{ code: '4829\n13' }`, `{ code: '{#var#}' }` and `{ code: 482913 }` (a number, with a
      type cast in the test) → `invalid_template_variable`; `{ code: 'a'.repeat(30) }` adds a
      job. `add` has exactly 1 call.
- [ ] **Step 2: Run** `pnpm --filter @prb/notify test`. Expected: FAIL, `./job.js` and
      `./notifier.js` do not exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-41, TC-R1-05-42, TC-R1-05-45, TC-R1-05-46 (unit)"`
- [ ] **Step 4: Implement.**
  - `job.ts`: `createCipheriv('aes-256-gcm', key, randomBytes(12))` with
    `setAAD(Buffer.from('notify-job:v1:' + jobId))`. `decryptJobPayload` checks the data with a
    strict Zod schema, decrypts in a `try`, parses the JSON and checks the payload with a strict
    Zod schema. Each fault throws a new `NotifyError('invalid_job_payload')` (no cause, no
    detail).
  - `notifier.ts`: `normalizeRecipient`, `checkTemplateUse`, a `purpose` check, `randomUUID()`,
    `encryptJobPayload`, then `queue.add`.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): encrypted notification jobs and the notifier"`

---

## Task 7: The OTP service on Redis

**Files:**

- Create: `packages/notify/src/otp/scripts.ts`, `src/otp/keys.ts`, `src/otp/service.ts`,
  `src/directory.ts`
- Create (test): `packages/notify/test/otp-service.test.ts`, `test/support/otp-world.ts` (the
  set-up: `startOwnRedis`, the settings, the fake clock, the directory `D`, a real BullMQ `Queue`
  with a new prefix)
- Modify: `packages/notify/src/index.ts`, `packages/notify/package.json` (dependencies `ioredis`
  `^6.1.0` and `bullmq` `^6.7.10`, the versions of `apps/worker`)

**Interfaces:**

- Consumes: `OtpConfig` (Task 3); `normalizeRecipient`, `recipientHash`, `ipLimitKey`,
  `generateOtpCode`, `otpHash`, `otpHashMatches`, `PURPOSES`, `CHANNELS` (Task 4); `Notifier`,
  `createNotifier`, `NOTIFICATION_QUEUE`, `decryptJobPayload` (Task 6); `startOwnRedis`,
  `dumpRedis`, `notifyTestEnv` (Task 1).
- Produces:

  ```ts
  // directory.ts
  export interface RecipientDirectory {
    hasAccount(input: { channel: Channel; recipient: string }): Promise<boolean>;
  }
  // The directory before R1-06: no account exists.
  export function createEmptyRecipientDirectory(): RecipientDirectory;

  // otp/keys.ts (the tests use them to read a counter)
  export function otpStateKey(purpose: Purpose, recipientHash: string): string;
  export function otpCooldownKey(recipientHash: string): string;
  export function otpRecipientCounterKey(recipientHash: string, windowNumber: number): string;
  export function otpIpCounterKey(
    kind: 'req' | 'verify',
    ipKey: string,
    windowNumber: number,
  ): string;
  export function otpTokenKey(tokenHash: string): string;
  export function windowNumber(now: Date, windowSeconds: number): number;

  // otp/service.ts
  export interface OtpTarget {
    purpose: Purpose;
    channel: Channel;
    recipient: string; // any accepted form
  }
  export type OtpRequestResult =
    | { status: 'accepted'; expiresInSeconds: number; resendAfterSeconds: number }
    | { status: 'limited'; retryAfterSeconds: number };
  export type OtpVerifyResult =
    | { verified: true; verificationToken: string }
    | { verified: false }
    | { status: 'limited'; retryAfterSeconds: number };
  export interface OtpService {
    requestOtp(input: OtpTarget & { ip: string }): Promise<OtpRequestResult>;
    verifyOtp(input: OtpTarget & { code: string; ip: string }): Promise<OtpVerifyResult>;
    consumeVerification(input: OtpTarget & { token: string }): Promise<boolean>;
  }
  export function createOtpService(deps: {
    redis: Redis; // ioredis; the service adds its 4 commands to it
    config: OtpConfig;
    notifier: Notifier;
    directory: RecipientDirectory;
    now?: () => Date; // default the real time
  }): OtpService;
  ```

  Each function checks its input first and throws `NotifyError` (`invalid_purpose`,
  `invalid_channel`, `invalid_recipient`, `invalid_code` for a code that is not `^[0-9]{6}$`,
  `invalid_ip`) before a Redis command. `consumeVerification` gives `false`, with no Redis
  command, for a token that is not `^[A-Za-z0-9_-]{43}$`.

- [ ] **Step 1: Write the failing tests** in `otp-service.test.ts`, with the `vi.mock` of "Rules
      for the tests". The default request is (`registration`, `sms`, `9876500001`) from `IPA` at
      `T0`. Read a state with `HGETALL otpStateKey(...)`.
  - `TC-R1-05-10 (service) Redis holds no code, recipient or key after a request`: `randomInt`
    gives `482913`. Request (`registration`, `sms`, `+91 98765 00001`). The dump of Redis does not
    contain `482913`, `9876500001`, `919876500001`, `K1` or `J1`. The state has exactly the
    fields `hash`, `expiresAt`, `tries`. The queue has 1 job, and `Object.keys(job.data)` is
    `['v', 'enc']`.
  - `TC-R1-05-16 a new code replaces the old code`: `randomInt` gives `482913`, then `105267`.
    Request at `T0` and at `T0+60`: both `accepted`. Verify `482913` → `{ verified: false }`, and
    the state has `tries` `1`. Verify `105267` → `verified` true. Then no state key exists.
  - `TC-R1-05-18 (service) the result does not show whether an account exists`: the 5 requests
    of the test case. The 5 results are equal to `{ status: 'accepted', expiresInSeconds: 300,
resendAfterSeconds: 60 }`. Redis has 5 state keys, each with the fields `hash`, `expiresAt`,
    `tries`. The queue has exactly 4 jobs; their decrypted payloads have the recipients
    `9876500001`, `9876500002`, `9876500004` and `known@example.test` with the templates
    `otp_registration_sms`, `otp_registration_sms`, `otp_contact_change_sms` and
    `otp_password_reset_email`. No job has the recipient `9876500003`.
  - `TC-R1-05-22 the 5th try can verify and the 6th cannot`: part 1: 4 wrong verifies
    (`000001` to `000004`) → 4 times `{ verified: false }`; then `482913` → `verified` true. Part
    2 (`9876500003`, code `105267`): 5 wrong verifies → 5 times false; then no state key exists;
    then `105267` → false.
  - `TC-R1-05-23 an OTP expires at its last moment`: request `9876500001` at `T0`; verify
    `482913` at `T0 + 299.999 s` → true. Request `9876500003` at `T0`; verify `105267` at
    `T0 + 300.000 s` → false, and its state key does not exist.
  - `TC-R1-05-24 a code is valid only for its purpose, channel and recipient`: the steps of the
    test case. The first 3 verifies → false. Then the old number with `482913` → true and the
    new number with `105267` → true, with 2 different tokens.
  - `TC-R1-05-27 a token is valid 1 time and only for its binding`: get `t1` to `t4` by 4
    requests and verifies at `T0`. `consumeVerification` of `t1` with its binding → `true`; again
    → `false`; `t2` with the recipient `9876500001` → `false`; `t2` with its binding → `false`;
    `t3` with its binding at `T0+600` → `false`; 2 consumes of `t4` at the same time
    (`Promise.all`) → exactly 1 `true`. The dump of Redis does not contain `t1`, `t2`, `t3` or
    `t4`.
  - `TC-R1-05-28 (service) the cooldown is for all purposes of 1 recipient`: `T0` accepted;
    `T0+59` → `{ status: 'limited', retryAfterSeconds: 1 }`; `T0+60` accepted; `T0+70`
    `password_reset` → limited `50`; `T0+70` (`registration`, `email`, `known@example.test`)
    accepted.
  - `TC-R1-05-29 (service) 5 sends for each recipient in 1 window`: 5 requests at `T0` to
    `T0+240` (IP addresses and purposes in turn) accepted; `T0+300` → limited `3300`; `T0+3599`
    → limited `1`; `T0+3600` accepted.
  - `TC-R1-05-30 (service) 30 requests for each IP address, and a refused request changes
nothing`: the steps of the test case. The 31st → limited `600`. From `IPB` accepted. `T0+599`
    → limited `1`. `T0+600` accepted. The dump of Redis before and after the refused 31st request
    is equal. The recipient counter of `9876510030` after its accepted request is `1`.
  - `TC-R1-05-33 (service) 60 verifies for each IP address`: 60 wrong verifies from `IPA` →
    false; the 61st (right code of `9876520012`) → `{ status: 'limited', retryAfterSeconds: 600
}`, and that state has `tries` `0`; from `IPB` → true.
  - `TC-R1-05-35 (service) 20 requests at the same time give 1 OTP`: `Promise.all` of 20 equal
    requests: exactly 1 `accepted`, 19 `limited`; the queue has 1 job; the recipient counter and
    the IP counter are `1`.
  - `TC-R1-05-36 (service) 40 requests at the same time do not pass the IP limit`: exactly 30
    `accepted`; 30 state keys; 30 jobs; the IP counter is `30`; no recipient counter for the 10
    refused numbers.
  - `TC-R1-05-38 20 wrong verifies at the same time use 5 tries`: `Promise.all` of 20 verifies
    with `000001` to `000020` → 20 times false; `vi.mocked(timingSafeEqual)` has 5 calls or
    less; no state key exists; then `482913` → false.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/notify test -- otp-service`.
      Expected: FAIL, `createOtpService` is not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-10, TC-R1-05-16, TC-R1-05-18, TC-R1-05-22, TC-R1-05-23, TC-R1-05-24, TC-R1-05-27, TC-R1-05-28, TC-R1-05-29, TC-R1-05-30, TC-R1-05-33, TC-R1-05-35, TC-R1-05-36, TC-R1-05-38 (service)"`
- [ ] **Step 4: Implement.**
  - `scripts.ts`: the 4 scripts of "The Redis scripts", as constant texts. `service.ts` registers
    them with `redis.defineCommand` (`numberOfKeys` 4, 2, 2, 1).
  - `requestOtp`: check the input; `ipLimitKey`; for `password_reset`, `send = await
directory.hasAccount(...)`, for the other purposes `send = true`; `code = generateOtpCode()`
    (also for a decoy: the state is the same); run `otpRequest`; when it returns `0`, give
    `limited` with `Math.ceil(wait / 1000)`; when it returns `1` and `send` is true, call
    `notifier.enqueue` with the template `otp_<purpose>_<channel>`, `variables: { code }` and
    `expiresAt`; give `accepted` with `config.otpTtlSeconds` and `config.resendCooldownSeconds`.
    An error of Redis, of the directory or of the notifier is thrown as it is (the API gives
    `500`).
  - `verifyOtp`: check the input; run `otpTakeTry`; `limited` → the limited result; `none` →
    `{ verified: false }`; `try` → `otpHashMatches(storedHash, otpHash(...))`; false →
    `{ verified: false }`; true → make the token, run `otpFinish`; `0` → `{ verified: false }`;
    `1` → `{ verified: true, verificationToken }`.
  - `consumeVerification`: check the input; run `otpConsume`; give `result === 1`.
  - The code is in no error, no log and no return value. `service.ts` has no log call.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): OTP service with atomic Redis limits, tries, expiry and one-time tokens"`

---

## Task 8: The processor, the log store and the notification worker

**Files:**

- Create: `packages/notify/src/log-store.ts`, `src/processor.ts`, `src/worker.ts`
- Create (tests): `packages/notify/test/worker.test.ts`, `test/support/worker-world.ts`,
  `packages/repo-tests/src/notify-boundaries.test.ts`,
  `packages/audit/test/exports-connection.unit.test.ts`
- Modify: `packages/audit/src/index.ts` (export `openDatabase`, `parseConnectionUrl` and the type
  `ConnectionTarget` of `./connection.js`; no other change)
- Modify: `packages/notify/src/index.ts`, `packages/notify/package.json` (dependencies
  `@prb/audit` `workspace:*`, `kysely` `^0.29.9`; dev dependencies `@prb/test-world`
  `workspace:*`, `@prb/db` `workspace:*`, `pg` `^8.23.1`, `@types/pg` `^8.23.1`)

**Interfaces:**

- Consumes:
  - `withAudit<DB, T>(db: Kysely<DB>, context: AuditContext, fn: (trx: Transaction<DB>) =>
Promise<T>, options?: WithAuditOptions<T>): Promise<T>` and `AuditContext`
    (`packages/audit/src/with-audit.ts`, `context.ts`; `ip` can be null only with `actorRole`
    `'system'`);
  - `errorFields(error: unknown): { errorName: string; errorCode?: string }` of `@prb/audit`;
  - `openDatabase<T>(target: ConnectionTarget, poolMax: number): Kysely<T>` and
    `parseConnectionUrl(url: string): ConnectionTarget` (`packages/audit/src/connection.ts`);
  - `startAuditWorld()`, `AuditWorld` (`stateA()`, `appUrl`, `admin(database)`), `withAdmin` of
    `@prb/test-world`;
  - Tasks 3 to 7.
- Produces:

  ```ts
  // log-store.ts
  export interface NotificationLogRow {
    jobId: string;
    purpose: string;
    channel: Channel;
    templateCode: string;
    dltTemplateId: string | null;
    recipientMasked: string;
    status: 'sent' | 'failed' | 'expired';
    provider: string;
    providerMessageId: string | null;
    attempts: number;
    errorCode: string | null;
    queuedAt: Date;
    finishedAt: Date;
  }
  export interface NotificationLogStore {
    exists(jobId: string): Promise<boolean>;
    // 1 transaction of withAudit. Gives false, with no row and no audit row, when a row with the
    // job ID exists (SQLSTATE 23505 on notification_log_job_id_key).
    insert(row: NotificationLogRow): Promise<boolean>;
  }
  export function createNotificationLogStore(db: Kysely<unknown>): NotificationLogStore;

  // processor.ts
  export interface NotifyLogger {
    info(fields: object, message: string): void;
    warn(fields: object, message: string): void;
    error(fields: object, message: string): void;
  }
  export interface NotificationJob {
    id?: string | undefined;
    name: string;
    data: unknown;
    attemptsMade: number; // the attempts before this one
    opts: { attempts?: number | undefined };
  }
  export type NotificationResult = { status: 'sent' | 'expired' | 'duplicate' };
  export interface NotificationProcessorDeps {
    store: NotificationLogStore;
    config: NotifyConfig;
    logger: NotifyLogger;
    sms: SmsAdapter;
    email: EmailAdapter;
    templates?: TemplateRegistry; // default TEMPLATES
    now?: () => Date;
  }
  export function createNotificationProcessor(
    deps: NotificationProcessorDeps,
  ): (job: NotificationJob) => Promise<NotificationResult>;

  // worker.ts
  export function openNotificationQueue(options: { connection: Redis; prefix?: string }): Queue;
  export interface NotificationWorkerDeps {
    connection: Redis; // ioredis with maxRetriesPerRequest: null
    prefix?: string;
    centralDatabaseUrl: string; // the login prb_app
    config: NotifyConfig;
    logger: NotifyLogger;
    sms: SmsAdapter;
    email: EmailAdapter;
    templates?: TemplateRegistry;
    now?: () => Date;
  }
  // Checks the templates, opens the pool, starts 1 BullMQ Worker on the queue `notification` with
  // the concurrency of the settings, and waits until it is ready.
  export function startNotificationWorker(
    deps: NotificationWorkerDeps,
  ): Promise<{ close(): Promise<void> }>;
  ```

- [ ] **Step 1: Write the failing tests.** `worker-world.ts` gives: `startOwnRedis`,
      `startAuditWorld` with `stateA()`, the settings, the fake clock, `D`, the OTP service, the
      notifier, the queue, `FS`, `FE`, a log recorder (an object that keeps each call of `info`,
      `warn`, `error`), `startW(changes)`, `idle()`, `logRows()` (the rows of `notification_log`
      as admin) and `auditCounts()` (the counts of `audit_event`, `audit_change`,
      `notification_log` in `prb_central`).
  - `exports-connection.unit.test.ts`, `TC-R1-05-60 (support) @prb/audit exports its connection
functions`: `openDatabase` and `parseConnectionUrl` are functions of `@prb/audit`.
  - `notify-boundaries.test.ts`, `TC-R1-05-58 (boundary) only packages/notify/src uses
notification_log`: as `summary-boundaries.test.ts`: no `.ts` file (not `.test.ts`) of a `src`
    folder of `apps/*` and `packages/*` outside `packages/notify/src/` contains
    `notification_log`; 1 or more files inside contain it. Also: no file of
    `packages/notify/src` contains `sql.raw`, `sql.lit`, `sql.id`, `sql.ref`, `sql.table`,
    `.unsafe(`, `eslint-disable` or `nosemgrep`.
  - `worker.test.ts`:
    - `TC-R1-05-10 Redis holds no code, recipient or key before and after the send and the
verify`: `randomInt` gives `482913`; `W` is not started. Request (`registration`, `sms`,
      `+91 98765 00001`); dump 1. Start `W`; wait until `FS.sent` has 1 message; dump 2. Verify
      with `482913`; dump 3. No dump contains `482913`, `9876500001`, `919876500001`, `K1` or
      `J1`. In dump 3, no key starts with `otp:state:`, and the dump does not contain the
      verification token.
    - `TC-R1-05-18 (delivery) only the known recipient of a password reset gets a message`: the
      5 requests, then `W` and `idle()`. `FS.sent` has 3 calls: to `+919876500001` and
      `+919876500002` with the DLT ID `1007000000000000011`, and to `+919876500004` with
      `1007000000000000013`. `FE.sent` has 1 call to `known@example.test` with the subject
      `WBPRB: your OTP for password reset`. No call has `+919876500003`.
    - `TC-R1-05-60 (worker) the log row of a sent SMS`: request at `T0`, `W`, `idle()`. Exactly 1
      row: `job_id` = the job ID, `purpose` `registration`, `channel` `sms`, `template_code`
      `otp_registration_sms`, `dlt_template_id` `1007000000000000011`, `recipient_masked`
      `98******01`, `status` `sent`, `provider` `fake`, `provider_message_id`
      `fake-sms-1`, `attempts` `1`, `error_code` null, `queued_at` = `T0`, `finished_at` not
      null. `JSON.stringify(row)` does not contain the code.
    - `TC-R1-05-61 (worker) the insert is audited`: after the same steps, 1 new `audit_event`
      row: `actor_id` `notification-send`, `actor_role` `system`, `action` `notification.send`,
      `object_type` `notification`, `object_id` = the job ID, `ip` null. 1 new `audit_change`
      row: `table_name` `notification_log`, the operation `INSERT`, `db_user` `prb_app`, the same
      `txid` as the event. The JSON of the 2 rows does not contain the code or `9876500001`.
    - `TC-R1-05-46 a hand-made job is refused with no send and no row`: record the audit
      counts. With `W` running, add by hand (`queue.add('send', data, { jobId: randomUUID(),
attempts: 4 })`): (a) the data of a real job with 1 byte of `enc` changed, (b) `{ v: 1, enc:
<the same payload encrypted with another key> }`, (c) the clear data of the test case. After
      `idle()`: `FS.calls` is `0`; each job is in the failed set with `attemptsMade` `1` and
      `failedReason` `invalid_job_payload`; the log has 3 `notification_failed` lines with
      `errorCode` `invalid_job_payload`, and the text of all log lines does not contain
      `9876500001` or `000000`; the audit counts are equal.
    - `TC-R1-05-48 a failed send keeps no message text`: `NOTIFY_BACKOFF_MS=100`; `randomInt`
      gives `482913`; `FS.failNext(Infinity, () => new TransientSendError('provider said: 482913
is your OTP for +919876500001'))`. Request; wait until the job is in the failed set. `FS.calls`
      is `4`. The row has `status` `failed`, `attempts` `4`, `error_code`
      `transient_send_error`. The job has `failedReason` `transient_send_error`, and
      `job.stacktrace.join('\n')` does not contain `provider said`. The dump of Redis and the
      log text do not contain `482913` or `9876500001`.
    - `TC-R1-05-49 a permanent error gives no retry`: `FS.failNext(1, () => new
PermanentSendError('refused'))`. Request; `idle()`. `FS.calls` is `1`; the job is in the failed
      set with `attemptsMade` `1`; the row has `status` `failed`, `attempts` `1`, `error_code`
      `permanent_send_error`, `provider_message_id` null; the log has exactly 1
      `notification_failed` line.
    - `TC-R1-05-50 an expired code is not sent`: (a) request at `T0`; start `W` with the clock
      at `T0+300`: `FS.calls` is `0`. (b) `NOTIFY_BACKOFF_MS=100`, `FS.failNext(1, transient)`;
      the worker clock gives `T0+299` while `FS.calls` is `0`, then `T0+300`: `FS.calls` is `1`.
      In both: exactly 1 row with `status` `expired` and `error_code` `otp_expired` (`attempts`
      `0` in (a), `1` in (b)); the job is completed and is not tried again; the log has 1
      `notification_expired` line.
    - `TC-R1-05-51 a job that runs 2 times sends 1 message`: get the job `j` of a request
      (`queue.getJobs`); call the function of `createNotificationProcessor` 2 times with
      `{ id: j.id, name: j.name, data: j.data, attemptsMade: 0, opts: { attempts: 4 } }`.
      `FS.calls` is `1`; `notification_log` has exactly 1 row with that `job_id`; the second
      call returns `{ status: 'duplicate' }`, logs 1 `notification_duplicate` line and adds no
      `audit_event` row.
    - `TC-R1-05-62 a failed and an expired send are audited`: after the steps of TC-R1-05-49 and
      of TC-R1-05-50 (a), each time: 1 new `audit_event` row `notification.send` with
      `object_id` = the job ID, and 1 new `audit_change` row `INSERT` of `notification_log` with
      the same `txid`; the row has `status` `failed` (`error_code` `permanent_send_error`) or
      `expired`.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/audit test -- exports-connection`,
      `pnpm --filter @prb/notify test -- worker` and
      `pnpm --filter @prb/repo-tests test -- notify-boundaries`. Expected: FAIL,
      `openDatabase` is not an export of `@prb/audit`, `startNotificationWorker` is not exported,
      and no file of `packages/notify/src` contains `notification_log`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-10, TC-R1-05-18, TC-R1-05-46, TC-R1-05-48, TC-R1-05-49, TC-R1-05-50, TC-R1-05-51, TC-R1-05-58, TC-R1-05-60, TC-R1-05-61, TC-R1-05-62"`
- [ ] **Step 4: Implement.**
  - `@prb/audit`: add the 2 exports and the type.
  - `log-store.ts`: `exists` is `select 1 from public.notification_log where job_id =
${jobId}::uuid`. `insert` runs 1 `insert into public.notification_log (...) values (...)` with
    parameters, in `withAudit(db, context, fn, { newValue: () => ({ status, channel,
templateCode, attempts }) })` with the audit context of "Values of this plan". An error with
    the code `23505` and the constraint `notification_log_job_id_key` gives `false`.
  - `processor.ts`, in this order:
    1. `job.name` is not `send`, or `job.id` is not a UUID → log `notification_failed`
       (`errorCode` `invalid_job_payload`), throw `new UnrecoverableError('invalid_job_payload')`
       of `bullmq`.
    2. `decryptJobPayload(config.notifyJobKey, job.id, job.data)`. A `NotifyError` → the same log
       line and the same error. No row.
    3. `store.exists(job.id)` → log `notification_duplicate`, return `{ status: 'duplicate' }`.
    4. `expiresAt` is not null and `now() >= expiresAt` → insert a row `expired` with
       `error_code` `otp_expired` and `attempts` = `job.attemptsMade`; log
       `notification_expired`; return `{ status: 'expired' }`.
    5. Render with `createTemplateRenderer({ registry, entityId: config.smsDltEntityId })`. For
       `sms`: `sms.send({ to: smsAddress(recipient), ...rendered })`. For `email`:
       `email.send({ to: recipient, from: config.emailFrom, ...rendered })`.
    6. Success → insert a row `sent` with `attempts` = `job.attemptsMade + 1`; log
       `notification_sent`; return `{ status: 'sent' }`. If `insert` gives `false`, log
       `notification_duplicate` and return `{ status: 'duplicate' }`.
    7. A `NotifyError` of the render or a `PermanentSendError` → insert a row `failed`
       (`error_code` = the code); log `notification_failed`; throw `new
UnrecoverableError(<code>)`.
    8. A `TransientSendError` (`transient_send_error`) or another error (`send_error`): when
       `job.attemptsMade + 1 < (job.opts.attempts ?? 1)` → log `notification_retry`, throw a new
       `Error` whose message is the code; else → insert a row `failed`, log
       `notification_failed`, throw the same clean error.
       The row has `recipient_masked`, `dlt_template_id` (null for email),
       `provider` = `adapter.provider`, `queued_at` = `queuedAt` of the payload, `finished_at` =
       `now()`. No log line and no thrown error has the message of an adapter error.
  - `worker.ts`: `validateTemplates(templates)` first; `openDatabase(parseConnectionUrl(url),
10)`; `new Worker(NOTIFICATION_QUEUE, processor, { connection, concurrency:
config.concurrency, prefix })`; `close()` closes the worker, then the pool.
    `openNotificationQueue` is `new Queue(NOTIFICATION_QUEUE, { connection, prefix })`.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test && pnpm --filter @prb/audit test && pnpm --filter @prb/repo-tests test && pnpm lint && pnpm typecheck`. Expected: PASS; coverage of `@prb/notify` 80 % or more.
- [ ] **Step 6: Commit.** `git commit -m "feat(notify): notification worker with audited log rows, retries and expiry"`

---

## Task 9: The SMTP adapter and the worker application

**Files:**

- Create: `packages/notify/src/adapters/smtp.ts`, `src/adapters/factory.ts`
- Create (tests): `packages/notify/test/smtp.test.ts`, `apps/worker/test/notification.test.ts`,
  `apps/worker/test/notification-smtp.test.ts`, `apps/worker/test/notify-world.ts`
- Modify: `packages/notify/src/index.ts`, `packages/notify/package.json` (dependency `nodemailer`
  `^10.6.1`, lead change L2)
- Modify: `apps/worker/src/queues.ts`, `apps/worker/src/config.ts`, `apps/worker/src/worker.ts`,
  `apps/worker/package.json` (dependency `@prb/notify` `workspace:*`)
- Modify (tests, new settings only): `apps/worker/test/config.test.ts`,
  `apps/worker/test/main.test.ts`, `apps/worker/test/summary-jobs.test.ts`,
  `apps/worker/test/audit-jobs.test.ts`, `apps/worker/test/system.test.ts` (each test environment
  gets `...notifyTestEnv()`; the expected object of TC-R1-03-80 in `config.test.ts` gets the key
  `notify` with the values of TC-R1-05-01)

**Interfaces:**

- Consumes: `startWorker(config: WorkerConfig, options?: WorkerOptions): Promise<RunningWorker>`,
  `WorkerOptions` (`prefix`, `schedule`, `logStream`, `now`, `store`, `summaryHooks`) and the
  shared `connection` (`new Redis(config.redisUrl, { maxRetriesPerRequest: null })`) of
  `apps/worker/src/worker.ts`; `loadWorkerConfig` and `variablesOf` of `apps/worker/src/config.ts`;
  `QUEUES` of `apps/worker/src/queues.ts`; `LogCapture` of `apps/worker/test/log-capture.ts`;
  `startMailpit` (Task 1); Task 8.
- Produces:

  ```ts
  // packages/notify/src/adapters/smtp.ts
  // provider 'smtp'. A connection error, a timeout or an answer 4xx throws TransientSendError
  // with the message 'smtp_transient'. An answer 5xx throws PermanentSendError with the message
  // 'smtp_permanent'. No error has the answer text, the URL or the password.
  export function createSmtpEmailAdapter(options: { url: string }): EmailAdapter & { close(): void };

  // packages/notify/src/adapters/factory.ts
  export function createAdapters(config: NotifyConfig): {
    sms: SmsAdapter;
    email: EmailAdapter;
    close(): void;
  };

  // apps/worker/src/queues.ts
  export const QUEUES = { /* the 6 names of main */, notification: NOTIFICATION_QUEUE } as const;

  // apps/worker/src/config.ts
  export type WorkerConfig = AppConfig & {
    audit: AuditJobsConfig;
    summary: SummaryJobsConfig;
    notify: NotifyConfig;
  };

  // apps/worker/src/worker.ts: more test options
  export interface WorkerOptions {
    /* the options of main */
    smsAdapter?: SmsAdapter;
    emailAdapter?: EmailAdapter;
    templates?: TemplateRegistry;
  }
  ```

  The option `now` of `WorkerOptions` is also the clock of the notification worker.

- [ ] **Step 1: Write the failing tests.** `notify-world.ts` is the worker copy of
      `worker-world.ts` of Task 8: the worker environment of `summary-jobs.test.ts` plus
      `notifyTestEnv()`, `startWorker(loadWorkerConfig(env), { prefix, schedule: false,
logStream, now, smsAdapter: FS, emailAdapter: FE })`, the OTP service and the notifier on the
      same Redis and prefix.
  - `smtp.test.ts`:
    - `TC-R1-05-53 (adapter) the SMTP adapter sends Bengali text through Mailpit`:
      `createSmtpEmailAdapter({ url: mailpit.smtpUrl }).send({ to: 'known@example.test', from:
'no-reply@prb.example.test', subject: 'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ: আপনার OTP', text: 'আপনার OTP হল 482913।' })`
      gives a `providerMessageId` that is not empty. `GET /api/v1/messages` has 1 message; `GET
/api/v1/message/<id>` has exactly that subject, that text (after `trim()`), the `To` address
      `known@example.test` and the `From` address `no-reply@prb.example.test`.
    - `TC-R1-05-54 (adapter) a stopped mail server gives a transient error with no detail`:
      after `mailpit.stopServer()`, `send` rejects with a `TransientSendError`; its `message` is
      `smtp_transient` and does not contain the host or the port. After `startServer()`, `send`
      works.
    - `TC-R1-05-04 (factory) createAdapters gives the adapters of the settings`: `fake` and
      `memory` give the providers `fake` and `memory`; `smtp` with `smtpUrl` gives `smtp`.
  - `apps/worker/test/config.test.ts`, `TC-R1-05-03 (worker) the worker needs the 2 keys`:
    `loadWorkerConfig(env({ OTP_HMAC_KEY: <31 characters> }))` throws 1 `ConfigError` whose
    `variables` include `OTP_HMAC_KEY`; with `OTP_HMAC_KEY` 31 characters and `REDIS_URL`
    `http://localhost:6379`, `variables` is `['REDIS_URL', 'OTP_HMAC_KEY']`. No text of the
    error contains the key.
  - `notification.test.ts`:
    - `TC-R1-05-06 (worker) the worker does not start with a template without a DLT ID`:
      `startWorker(config, { ..., templates: <registry (b) of TC-R1-05-06> })` rejects with
      `NotifyError` `template_without_dlt_id`. Then a `system.ping` job that the test adds stays
      in the waiting list for 2 s (no worker runs).
    - `TC-R1-05-47 a transient error gives a retry with backoff`: `NOTIFY_BACKOFF_MS=100`;
      `FS.failNext(2, () => new TransientSendError('x'))`. Request (`registration`, `sms`,
      `9876500001`); `idle()`. `FS.calls` is `3`; `FS.callTimes[1] - FS.callTimes[0] >= 100` and
      `FS.callTimes[2] - FS.callTimes[1] >= 200`; `FS.sent` has 1 message; the row has `status`
      `sent`, `attempts` `3`, `provider_message_id` `fake-sms-1`; the log has 2
      `notification_retry` lines and 1 `notification_sent` line.
    - `TC-R1-05-52 2 workers send each job 1 time`: 2 `startWorker` on the same Redis, prefix
      and `FS`. `enqueue` 50 OTP jobs for `9876540000` to `9876540049`. After `idle()`:
      `FS.sent` has 50 messages with 50 different `to`; `notification_log` has 50 rows with 50
      different `job_id`; the failed count of the queue is `0`.
  - `notification-smtp.test.ts` (the settings `EMAIL_ADAPTER=smtp`, `SMTP_URL` =
    `mailpit.smtpUrl`; no `emailAdapter` option, so the worker uses `createAdapters`; the option
    `templates` = `TEMPLATES` plus the email template `test_bn_email` with the subject
    `পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ: আপনার OTP`, the text `আপনার OTP হল {{code}}।` and the variables
    `['code']`):
    - `TC-R1-05-53 email goes through the SMTP adapter to Mailpit`: request (`registration`,
      `email`, `known@example.test`); then `enqueue({ templateCode: 'test_bn_email', channel:
'email', recipient: 'known@example.test', variables: { code: '482913' }, purpose: 'test' })`;
      `idle()`. Mailpit has 2 messages, each to `known@example.test` from
      `no-reply@prb.example.test`. One has the subject `WBPRB: your OTP for registration` and a
      text with the code of the job. The other has exactly the Bengali subject and the text
      `আপনার OTP হল 482913।`. The 2 rows of `notification_log` have `status` `sent` and
      `provider` `smtp`.
    - `TC-R1-05-54 a mail server that comes back gets the message at a retry`:
      `NOTIFY_BACKOFF_MS=100`, `NOTIFY_ATTEMPTS=10`; `mailpit.stopServer()`; request; wait until
      the log has 1 `notification_retry` line; `mailpit.startServer()`; `idle()`. Mailpit has 1
      message. The row has `status` `sent` and `attempts` 2 or more. The log text does not
      contain the code, the password of a `SMTP_URL` with a user (use
      `smtp://user:${testPassword('smtp')}@host:port` in this test; Mailpit accepts a login only
      when it is started with one, so if the send fails with this URL, test the password rule in
      `smtp.test.ts` with a stopped server) or the message text.
- [ ] **Step 2: Run** `pnpm install` (check the 7-day rule first, see the Global Constraints),
      then `pnpm --filter @prb/notify test -- smtp` and `pnpm --filter worker test`. Expected:
      FAIL, `createSmtpEmailAdapter` is not exported, `QUEUES.notification` does not exist and
      `WorkerConfig` has no `notify`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-03, TC-R1-05-04, TC-R1-05-06, TC-R1-05-47, TC-R1-05-52, TC-R1-05-53, TC-R1-05-54"`
- [ ] **Step 4: Implement.**
  - `smtp.ts`: `nodemailer.createTransport(url, ...)` with a connection time limit of 5 s and a
    socket time limit of 10 s; `sendMail({ from, to, subject, text })`; the result
    `{ providerMessageId: info.messageId }`. Map each error as in the Interfaces. Never log.
  - `factory.ts`: `fake` → `createFakeSmsAdapter()`; `memory` → `createMemoryEmailAdapter()`;
    `smtp` → `createSmtpEmailAdapter({ url: config.smtpUrl })`.
  - `apps/worker/src/config.ts`: add `loadNotifyConfig` to the `variables` list and to the
    result (`notify`), after the summary settings.
  - `apps/worker/src/worker.ts`: at the start of `startWorker`, before a `Worker` is made,
    `validateTemplates(options.templates ?? TEMPLATES)`. Then `startNotificationWorker({
connection, prefix, centralDatabaseUrl: config.centralDatabaseUrl, config: config.notify,
logger, sms, email, templates, now: options.now })` with the adapters of the options or of
    `createAdapters(config.notify)`. `close()` also closes the notification worker and the
    adapters. Do not call `logFailures` for this worker: the processor writes its own lines.
- [ ] **Step 5: Run** `pnpm --filter @prb/notify test && pnpm --filter worker test && pnpm lint && pnpm typecheck`, then `pnpm exec semgrep --config p/default --metrics=off --error` if Semgrep is installed locally (CI runs it in each case). Expected: PASS, 0 findings.
- [ ] **Step 6: Commit.** `git commit -m "feat(worker): notification queue with SMTP, fake and memory adapters"`

---

## Task 10: API — the OTP module and the request route

**Files:**

- Create: `apps/api/src/config.ts`, `apps/api/src/otp/otp.module.ts`,
  `apps/api/src/otp/otp.controller.ts`, `apps/api/src/otp/otp.dto.ts`,
  `apps/api/src/otp/otp.runtime.ts`, `apps/api/src/otp/client-ip.ts`
- Create (tests): `apps/api/test/config.test.ts`, `apps/api/test/otp-world.ts`,
  `apps/api/test/otp-request.test.ts`, `apps/api/test/otp-limits.test.ts`,
  `apps/api/test/otp-delivery.test.ts`, `apps/api/test/otp-redis-down.test.ts`,
  `apps/api/test/otp-review-focus.test.ts`
- Modify: `apps/api/src/app.factory.ts`, `apps/api/src/app.module.ts`, `apps/api/src/groups.ts`,
  `apps/api/src/tokens.ts`, `apps/api/src/main.ts`, `apps/api/package.json` (dependency
  `@prb/notify` `workspace:*`; dev dependency `bullmq` `^6.7.10`)
- Modify (tests, new settings only): `apps/api/test/helpers.ts` (`testConfig` adds `otp:
loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() })` for the group `candidate`),
  `packages/repo-tests/src/images-api.test.ts` (the `docker run` of the group `candidate` gets
  `-e OTP_HMAC_KEY=<testPassword('otp-hmac')>` and `-e NOTIFY_JOB_KEY=<key of notifyTestEnv()>`)

**Interfaces:**

- Consumes: `createApp(config: AppConfig, options?: CreateAppOptions):
Promise<NestExpressApplication>` and `CreateAppOptions` (`modules`, `logStream`) of
  `app.factory.ts`; `AppModule.forGroup(config: AppConfig, extraModules?: Type[])`;
  `GROUP_MODULES: Record<ApiGroup, Type[]>`; `@Public()` (`common/public.decorator.ts`); `LOGGER`
  (`common/logger.ts`); `SafeErrorFilter`; `isAuditIp(value: unknown): boolean` of `@prb/audit`;
  `app.set('trust proxy', config.trustProxyHops)` (so `req.ip` is the client address);
  `testConfig`, `LogCapture`, `UUID_V4` of `apps/api/test/helpers.ts`; Tasks 1 to 8.
- Produces:

  ```ts
  // apps/api/src/config.ts
  export type ApiConfig = AppConfig & { otp?: OtpConfig };
  // loadConfig, and for API_GROUP=candidate also loadOtpConfig. 1 ConfigError with the variables
  // of both. The admin group does not read the 2 keys.
  export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig;

  // apps/api/src/tokens.ts
  export const OTP_RUNTIME = Symbol('OTP_RUNTIME');

  // apps/api/src/otp/otp.runtime.ts
  export interface OtpAppOptions {
    now?: () => Date;
    directory?: RecipientDirectory; // default createEmptyRecipientDirectory()
    templates?: TemplateRegistry; // default TEMPLATES
    queuePrefix?: string; // the BullMQ prefix; default: the BullMQ default
  }
  export interface OtpRuntime {
    config: OtpConfig;
    redisUrl: string;
    options: OtpAppOptions;
  }

  // apps/api/src/app.factory.ts
  export interface CreateAppOptions {
    modules?: Type[];
    logStream?: DestinationStream;
    otp?: OtpAppOptions; // tests
  }
  export function createApp(
    config: ApiConfig,
    options?: CreateAppOptions,
  ): Promise<NestExpressApplication>;
  ```

  Route `POST /candidate/v1/otp/request`, `@Public()`, `@HttpCode(202)`. Body class
  `OtpRequestDto`: `purpose` `@IsIn(PUBLIC_PURPOSES)`, `channel` `@IsIn(CHANNELS)`, `recipient`
  `@IsString()` and `@MaxLength(320)`. The answers are in "Values of this plan".

- [ ] **Step 1: Write the failing tests.** `otp-world.ts` gives for a test file: `startOwnRedis`
      (with `FLUSHALL` before each test), `startAuditWorld` with `stateA()` when the file uses
      `W`, the fake clock, `D` (with `add`), `candidate(changes)` (a candidate app of
      `createApp({ ...testConfig('candidate', urls), redisUrl, trustProxyHops: 1, otp:
loadOtpConfig(env) }, { logStream, otp: { now, directory: D, queuePrefix } })`), `startW()`
      (`startNotificationWorker` on the same Redis and prefix with `FS` and `FE`), `idle()`,
      `post(path, body, ip)` (supertest with `X-Forwarded-For: ip`), `jobs()`, `codeOf(job)`,
      `freshOtp()`, `logRows()` and `auditCounts()`. `ACC` is the text
      `{"status":"accepted","expiresInSeconds":300,"resendAfterSeconds":60}`.
  - `config.test.ts`, `TC-R1-05-03 (API) the candidate group needs the 2 keys and the admin
group does not`: `loadApiConfig` with `API_GROUP=candidate` and no `OTP_HMAC_KEY` throws
    `ConfigError` whose `variables` include `OTP_HMAC_KEY`; with `API_GROUP=admin` and no key it
    loads and has no `otp`; with `API_GROUP=candidate`, `NODE_ENV=production`, the 2 keys and no
    adapter setting it loads. `createApp(testConfigWithoutOtp('candidate'))` rejects with
    `ConfigError` `['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']`.
  - `otp-request.test.ts`:
    - `TC-R1-05-06 (API) the candidate group does not start with a template without a DLT ID`:
      `createApp(config, { otp: { templates: <registry (b)> } })` rejects with `NotifyError`
      `template_without_dlt_id`.
    - `TC-R1-05-14 a bad body changes nothing` (`it.each` over the bodies of the test case; write
      the Cyrillic and the wide digits as `\u` escapes): each gives `400` with a body equal to
      `{ error: 'bad_request', requestId: <UUID v4> }`; the dump of Redis after the request is
      equal to the dump before. The body of 2 MB gives `413` with `error` `payload_too_large`. A
      valid body with the extra key `code` `000000` and one with the extra key `ip`
      `198.51.100.1` give `400`. The address of 254 characters of Task 4 gives `202` and the
      text `ACC`.
    - `TC-R1-05-45 the API only adds an encrypted job`: `W` is not started; record the audit
      counts. Request (`registration`, `sms`, `9876500001`) at `T0` → `202`. `FS.calls` and
      `FE.calls` are `0`. The queue has exactly 1 waiting job: name `send`; ID a UUID v4;
      `Object.keys(data)` is `['v', 'enc']`; `data.v` is `1`; `opts.attempts` `4`;
      `opts.backoff` `{ type: 'exponential', delay: 2000 }`; `opts.priority` `1`. The audit
      counts are equal. The decrypted payload has `templateCode` `otp_registration_sms`,
      `channel` `sms`, `recipient` `9876500001`, `purpose` `registration`, `expiresAt`
      `2026-12-07T10:05:00.000Z`, `variables.code` matches `/^[0-9]{6}$/`. Also: no file of
      `apps/api/src` contains `createFakeSmsAdapter`, `createMemoryEmailAdapter`,
      `createSmtpEmailAdapter`, `createAdapters` or `startNotificationWorker`.
  - `otp-limits.test.ts` (each with the steps and the numbers of its test case):
    - `TC-R1-05-28`: `202`; `429` with `Retry-After` `1`; `202`; `429` with `50`; `202`.
    - `TC-R1-05-29`: 5 times `202`; `429` with `3300`; `429` with `1`; `202`.
    - `TC-R1-05-30`: 30 times `202`; `429` with `600`; `IPB` `202`; `429` with `1`; `202`; then
      `9876510030` from `IPB` → `202`, and `GET` of its recipient counter key is `1`.
    - `TC-R1-05-31`: 30 times `202` from `2001:db8:1:2::10`; `2001:db8:1:2::11` → `429`;
      `2001:db8:1:3::10` → `202`. New test: 30 times `202` from `::ffff:203.0.113.7`; then
      `203.0.113.7` → `429`.
    - `TC-R1-05-32`: an app with `trustProxyHops: 0`: 31 requests with 31 different
      `X-Forwarded-For` → the 31st is `429`. An app with `trustProxyHops: 1`: `X-Forwarded-For:
198.51.100.99, 203.0.113.7` → `202`; the counter key of `203.0.113.7` is `1`; no key contains
      `198.51.100.99`. `X-Forwarded-For: 203.0.113.7'; drop table notification_log; --` → `400`
      `bad_request`; `select to_regclass('public.notification_log')` is not null.
    - `TC-R1-05-35`: 20 requests with `Promise.all` → exactly 1 `202` and 19 `429`; 1 job; the
      recipient counter and the IP counter are `1`.
    - `TC-R1-05-36`: 40 requests with `Promise.all` → exactly 30 `202` and 10 `429`; 30 state
      keys; 30 jobs; the IP counter is `30`; no recipient counter key for the 10 refused
      numbers.
  - `otp-redis-down.test.ts`, `TC-R1-05-17 a Redis that does not answer gives a safe error`:
    `redis.stopServer()`; request `9876500001` and (`password_reset`, `sms`, `9876500002`) →
    each `500` with a body equal to `{ error: 'internal_error', requestId: <UUID v4> }`; the
    body text has no `stack`, `ECONN`, host or port; the log has 1 `otp_request_failed` line
    (level `error`, with `errorName`) for each, and these lines do not contain `98765`.
    `redis.startServer()`; request `9876500003` → `202` `ACC` (wait up to 15 s with a repeat of
    the request while the answer is `500`).
  - `otp-delivery.test.ts` (with `W`):
    - `TC-R1-05-12`: request (`registration`, `sms`, `9876500001`) with no cookie → `202` and
      `ACC`; after `idle()`, `FS.sent` has exactly 1 call: `to` `+919876500001`, `dltTemplateId`
      `1007000000000000011`, `header` `WBPRBT`, `entityId` `1001000000000000001`, `unicode`
      false, `text` = the registration text with a code of 6 digits; `FE.sent` is empty;
      `notification_log` has 1 row.
    - `TC-R1-05-13`: request (`registration`, `email`, `known@example.test`) → `202`; `FE.sent`
      has exactly 1 call: `to` `known@example.test`, `from` `no-reply@prb.example.test`,
      `subject` `WBPRB: your OTP for registration`, a `text` with the code; `FS.sent` is empty;
      the row has `channel` `email`, `dlt_template_id` null, `recipient_masked`
      `kn***@example.test`, `provider` `memory`.
    - `TC-R1-05-60` and `TC-R1-05-61`: the assertions of the same IDs of Task 8, after a request
      through the route.
    - `TC-R1-05-64`: request (`registration`, `email`, `o'brien@example.test`) → `202`;
      `FE.sent[0].to` is `o'brien@example.test`; the row has `recipient_masked`
      `o'***@example.test`; `notification_log` and `audit_event` exist and keep the rows that
      they had.
  - `otp-review-focus.test.ts`, **`TC-R1-05-90 rate limit per mobile and per IP`** (Review Focus
    5: "many requests for one mobile number or from one IP address ... the limits refuse the
    request after the configured count"), with `W` and no session: Part 1: `9876500001` at `T0`,
    `T0+60`, `T0+120`, `T0+180`, `T0+240` from `198.51.100.1` to `198.51.100.5` → 5 times `202`;
    at `T0+300` from `198.51.100.6` → `429` with `Retry-After` `3300`; after `idle()`, `FS.sent`
    has 5 messages to `+919876500001`. Part 2: from `IPA` at `T0`, `9876550000` to `9876550029`
    → 30 times `202`; `9876550030` → `429` with `Retry-After` `600`; from `IPB` → `202`. Part 3:
    at `T0+600` from `IPA`, `9876550031` → `202`. Each `429` body is equal to `{ error:
'too_many_requests', requestId: <UUID v4> }` and has no other key. Each `202` body text is
    `ACC`.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter api test`. Expected: FAIL,
      `apps/api/src/config.ts` does not exist and `POST /candidate/v1/otp/request` gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-03, TC-R1-05-06, TC-R1-05-12, TC-R1-05-13, TC-R1-05-14, TC-R1-05-17, TC-R1-05-28, TC-R1-05-29, TC-R1-05-30, TC-R1-05-31, TC-R1-05-32, TC-R1-05-35, TC-R1-05-36, TC-R1-05-45, TC-R1-05-60, TC-R1-05-61, TC-R1-05-64, TC-R1-05-90"`
- [ ] **Step 4: Implement.**
  - `config.ts` as in the Interfaces. `main.ts` uses `loadApiConfig`.
  - `app.factory.ts`: for the group `candidate`, `config.otp` missing → throw
    `new ConfigError(['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY'])`. Add a global module (as
    `loggerModule`) that provides `OTP_RUNTIME` = `{ config: config.otp, redisUrl:
config.redisUrl, options: options.otp ?? {} }`. The admin group gets no such module.
  - `otp.module.ts`: `OtpModule` with `OtpController` and the provider `OtpRuntimeService`. Its
    factory: `validateTemplates(templates)`; 1 ioredis client `new Redis(redisUrl, {
maxRetriesPerRequest: 1, commandTimeout: 2000 })` with an `error` listener that does nothing
    (the health check reports Redis); `openNotificationQueue({ connection, prefix })`;
    `createNotifier`; `createOtpService`. The start does not wait for Redis. `onModuleDestroy`
    closes the queue and the client. Add `OtpModule` to `GROUP_MODULES.candidate` only.
  - `client-ip.ts`: `clientIpOf(req: Request): string` gives `req.ip` when `isAuditIp(req.ip)`,
    else throws `BadRequestException`.
  - `otp.controller.ts`, `request(body, req, res)`: `clientIpOf`; call `requestOtp` in a `try`.
    A `NotifyError` → `BadRequestException`. Another error → log `otp_request_failed` with
    `errorFields(error)` and the request ID, then throw `InternalServerErrorException`.
    `limited` → `res.setHeader('Retry-After', String(retryAfterSeconds))`, log `otp_request`
    with `result` `limited`, throw `new HttpException('too_many_requests', 429)`. `accepted` →
    log `otp_request` with `result` `accepted`, return `{ status: 'accepted', expiresInSeconds,
resendAfterSeconds }` in this key order. `recipientMasked` comes from
    `maskRecipient(channel, normalizeRecipient(channel, recipient))`. No log line has the body.
- [ ] **Step 5: Run** `pnpm --filter api test && pnpm lint && pnpm typecheck`. Expected: PASS.
      Then build the API image and run
      `IMAGES=api pnpm --filter @prb/repo-tests test:images`. Expected: PASS for both groups.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): public OTP request route with Redis limits in the candidate group"`

---

## Task 11: API — the verify route, the logs and the route list

**Files:**

- Modify: `apps/api/src/otp/otp.controller.ts`, `apps/api/src/otp/otp.dto.ts`,
  `apps/api/src/common/error.filter.ts`
- Create (tests): `apps/api/test/otp-verify.test.ts`, `apps/api/test/otp-routes.test.ts`
- Modify (tests): `apps/api/test/otp-delivery.test.ts`, `apps/api/test/otp-review-focus.test.ts`,
  `apps/api/test/otp-world.ts`

**Interfaces:**

- Consumes: `SafeErrorFilter` and its table `CODES` (`common/error.filter.ts`: 1 fixed code for
  each status; `422` is not in the table); Task 10.
- Produces:

  ```ts
  // apps/api/src/common/error.filter.ts
  export type ApiErrorCode = 'otp_invalid';
  // An HttpException with a fixed code of the API. The filter writes this code for a status
  // below 500. The code is never a text of a caller.
  export class CodedHttpException extends HttpException {
    readonly code: ApiErrorCode;
    constructor(status: number, code: ApiErrorCode);
  }
  ```

  Route `POST /candidate/v1/otp/verify`, `@Public()`, `@HttpCode(200)`. Body class
  `OtpVerifyDto`: the 3 fields of `OtpRequestDto`, and `code` `@IsString()` and
  `@Matches(/^[0-9]{6}$/)`.

- [ ] **Step 1: Write the failing tests.** `INV` is a body equal to `{ error: 'otp_invalid',
requestId: <UUID v4> }` with the status `422`. "The code" comes from the job of the queue
      (`codeOf`), see "Rules for the tests".
  - `otp-verify.test.ts`:
    - `TC-R1-05-11 no answer holds the code`: request (`202`, the text `ACC`); request at
      `T0+10` (`429`); verify `000001` (`422` `INV`); verify with the first 5 digits of the code
      (`400`); verify with the code (`200`). No body text and no header value of the 5 answers
      contains the code. The keys of the `200` body are exactly `verified` and
      `verificationToken`.
    - `TC-R1-05-19`: at `T0+10`, verify with the code → `200` with `verified` true and a token
      that matches `/^[A-Za-z0-9_-]{43}$/`; the state key does not exist; the cooldown key and
      the 2 counter keys of the request exist.
    - `TC-R1-05-20`: after TC-R1-05-19, 3 more verifies with the code, one after the other → 3
      times `422` `INV`; no body has `verificationToken`.
    - `TC-R1-05-21`: `freshOtp()` with the avoid list `000000`, `666666`, `123456`; verify
      `000000`, `666666`, `123456` → 3 times `INV`; the state has `tries` `3`; verify with the
      code → `200`.
    - `TC-R1-05-25` (`it.each`): the 10 bad codes (the first 5 digits, the code with `0` added,
      `''`, the code after a space, the code with a space in the middle, the code in Bengali
      digits, the code in full-width digits, the code as a JSON number, `null`, no key `code`)
      each give `400` `bad_request`, and the state keeps `tries` `0`. Then 4 times `000001` →
      `INV` (use `freshOtp()` with the avoid list `000001`), then the code → `200`.
    - `TC-R1-05-26` (2 runs: `NODE_ENV` `test` and `development`): the settings come from
      `loadApiConfig({ ...base, ...notifyTestEnv(), OTP_FIXED_CODE: '000000', OTP_MASTER_CODE:
'666666', OTP_BYPASS: 'true', MASTER_OTP: '000000', OTP_TEST_CODE: '123456' })`. `freshOtp()`
      with the avoid list `000000`, `666666`, `123456`, `111111`. Verify `000000`, `666666`,
      `123456`, `111111` → 4 times `INV`; verify (`registration`, `sms`, `9876500003`,
      `000000`) with no OTP → `INV`; verify with the code → `200` (the 5th try). The keys of
      `config.otp` are exactly the 14 keys of `OtpConfig`.
    - `TC-R1-05-33`: 13 requests from `IPB`; 60 wrong verifies from `IPA` (5 for each of the
      first 12 numbers) → 60 times `INV`; the 61st (the right code of `9876520012`) → `429` with
      `Retry-After` `600`, and that state has `tries` `0`; from `IPB` → `200`.
    - `TC-R1-05-34` (`OTP_RECIPIENT_LIMIT=1`, `OTP_MAX_TRIES=1`, `OTP_TTL_SECONDS=60`,
      `OTP_RESEND_COOLDOWN_SECONDS=30`): Part 1: `T0` → `202` with the text
      `{"status":"accepted","expiresInSeconds":60,"resendAfterSeconds":30}`; `T0+30` → `429`
      with `Retry-After` `3570`; `000001` → `INV`, and the state key does not exist; the code →
      `INV`. Part 2 (after `FLUSHALL`): request `9876500003` at `T0`; verify with its code at
      `T0+60` → `INV`.
    - `TC-R1-05-37`: 10 verifies with the code with `Promise.all` → exactly 1 `200` and 9 `422`
      `INV`; exactly 1 key `otp:token:*` exists.
  - `otp-delivery.test.ts` (add):
    - `TC-R1-05-15`: `+91 98765 00001` at `T0` → `202`; at `T0+10` each of the 5 other forms →
      `429` with `Retry-After` `50`; `Known@Example.TEST` at `T0` → `202`; `known@example.test`
      at `T0+10` → `429` with `50`. `FS.sent[0].to` is `+919876500001`; `FE.sent[0].to` is
      `known@example.test`. Verify (`registration`, `sms`, `09876500001`, the code) and
      (`registration`, `email`, `KNOWN@example.test`, the code) → `200` with `verified` true.
    - `TC-R1-05-39`: run the steps of TC-R1-05-12, -19, -29 and -30 in 1 Redis. For each key
      that starts with `otp:`: `TTL` is greater than 0 and: `otp:state:` 360 or less;
      `otp:token:` 660 or less; `otp:cooldown:` 120 or less; `otp:rcpt:` 3660 or less; `otp:ip:`
      660 or less. No such key has the TTL `-1`.
    - `TC-R1-05-63` (`W` not started): record the row count of each table of the schema `public`
      of `prb_central`. Request `9876500001` (`202`), again (`429`), (`password_reset`, `sms`,
      `9876500002`) (`202`); verify a wrong code (`422`) and the code (`200`). Each count is
      equal.
    - `TC-R1-05-65` (`LOG_LEVEL=debug`, `NOTIFY_BACKOFF_MS=100`, `FS.failNext(1, transient)`;
      the worker log and the API log go to 1 recorder): the steps of the test case. The log has
      `otp_request` (`result` `accepted`, `recipientMasked` `98******01`, `ip` `203.0.113.7`),
      `otp_request` (`result` `limited`), `otp_verify` (`result` `invalid`),
      `notification_retry`, `notification_sent`, `otp_verify` (`result` `verified`), and an
      `otp_request` line with `recipientMasked` `un***@example.test` and the same set of keys as
      the first. The full log text does not contain the code, `9876500001`,
      `known@example.test`, `unknown@example.test`, the token, `K1`, `J1` or the text ` is your
OTP for`.
  - `otp-routes.test.ts`:
    - `TC-R1-05-66`: the route list of a candidate app (read it from the Express router of
      `app.getHttpAdapter().getInstance()`; if NestJS 12 gives no stable list, compare the
      status of each path of a fixed list) is exactly `GET /health`, `GET /candidate/v1/meta`,
      `POST /candidate/v1/otp/request`, `POST /candidate/v1/otp/verify`. The list of an admin
      app is exactly `GET /health`, `GET /admin/v1/meta`. With 1 OTP state in Redis and 1
      message in `FS` and `FE`: `POST /admin/v1/otp/request` and `POST /admin/v1/otp/verify` on
      the admin app, `GET /candidate/v1/otp/request`, `GET /candidate/v1/otp`, `GET
/candidate/v1/otp/messages`, `GET /candidate/v1/notifications` on the candidate app, `GET
/admin/v1/notifications` and `GET /admin/v1/otp` on the admin app: each gives `404` or `401`;
      the keys of each body are exactly `error` and `requestId`; no body text contains the code,
      `98765` or ` is your OTP`.
    - `TC-R1-05-67`: 31 requests for 31 numbers with `X-Forwarded-For: 203.0.113.7` and, in
      turn, `X-Real-IP: 198.51.100.<n>` or `Forwarded: for=198.51.100.<n>` → the 31st is `429`.
      A valid request with `X-Request-Id: req-attack` → the header `x-request-id` of the answer
      matches `UUID_V4`. A verify body with `purpose` `contact_change` → `400` `bad_request`; a
      request body with `purpose` `contact_change` → `400`.
  - `otp-review-focus.test.ts`, **`TC-R1-05-91 no account enumeration`** (Review Focus 5: "the
    response does not show whether an account exists"), with `W`, `D`, `OTP_IP_LIMIT=10000` and
    `OTP_VERIFY_IP_LIMIT=10000`, for the pair (`9876500001`, `9876500002`) on `sms` and the pair
    (`known@example.test`, `unknown@example.test`) on `email`, purpose `password_reset`: (1)
    request both at `T0`; (2) request both at `T0+10`; (3) verify both with `000001` to
    `000005`; (4) verify both with `000006`; (5) request both at `T0+60`, `T0+120`, `T0+180`,
    `T0+240`, `T0+300`. In each step the 2 answers have the same status, the same sorted list
    of header names, the same `Retry-After` value when there is one, and bodies that are equal
    after the `requestId` value is replaced: (1) `202` and the text `ACC`; (2) `429` with `50`;
    (3) and (4) `422` `INV`; (5) the same sequence. After step (1), `HKEYS` of the 2 state keys
    are equal and their `TTL` values differ by 1 or less. After `idle()`, `FS.sent` and
    `FE.sent` have messages only for `+919876500001` and `known@example.test`. Use `freshOtp()`
    rules: if the code of the known recipient is `000001` to `000006`, start the test again with
    the next pair of numbers (add the known one to `D`).
- [ ] **Step 2: Run** `pnpm --filter api test`. Expected: FAIL, `POST /candidate/v1/otp/verify`
      gives `404`, and the log has no `otp_verify` line. TC-R1-05-39 and the request part of
      TC-R1-05-67 can pass at once: follow the TDD rule of the Global Constraints.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-11, TC-R1-05-15, TC-R1-05-19, TC-R1-05-20, TC-R1-05-21, TC-R1-05-25, TC-R1-05-26, TC-R1-05-33, TC-R1-05-34, TC-R1-05-37, TC-R1-05-39, TC-R1-05-63, TC-R1-05-65, TC-R1-05-66, TC-R1-05-67, TC-R1-05-91"`
- [ ] **Step 4: Implement.**
  - `error.filter.ts`: add `CodedHttpException`. In `catch`, for a status below 500: `error` is
    `exception.code` when the exception is a `CodedHttpException`, else the code of `CODES` as
    on `main`. The body stays `{ error, requestId }`.
  - `otp.controller.ts`, `verify(body, req, res)`: `clientIpOf`; call `verifyOtp` in a `try`. A
    `NotifyError` → `BadRequestException`. Another error → log `otp_verify_failed`, throw
    `InternalServerErrorException`. `limited` → `Retry-After`, log `otp_verify` `limited`,
    `429`. `{ verified: false }` → log `otp_verify` `invalid`, throw `new
CodedHttpException(422, 'otp_invalid')`. `verified` true → log `otp_verify` `verified`,
    return `{ verified: true, verificationToken }`. No log line has the token or the code.
- [ ] **Step 5: Run** `pnpm --filter api test && pnpm lint && pnpm typecheck`. Expected: PASS;
      coverage of `api` 80 % or more.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): OTP verify route with one-time tokens and safe error codes"`

---

## Task 12: Peak and timing tests, documents, item gate

**Files:**

- Create: `apps/api/vitest.timing.config.ts`, `apps/api/test/timing/otp-peak.test.ts`,
  `apps/api/test/timing/otp-enumeration-timing.test.ts`
- Modify: `apps/api/package.json` (scripts `test` and `test:ci`: after the first Vitest run, `&&
vitest run --config vitest.timing.config.ts`; `test:ci` adds a second JUnit file
  `reports/junit-timing.xml`), `apps/api/vitest.config.ts` (exclude `test/timing/**`)
- Modify: `README.md` (new section "OTP and notifications"), `ROADMAP.md` (the state of R1-05;
  the lead agent does this)

**Interfaces:**

- Consumes: `otp-world.ts` of Task 10; all earlier tasks.
- Produces: `vitest.timing.config.ts`: `include: ['test/timing/**/*.test.ts']`, the same
  `globalSetup` and SWC plug-in as `vitest.config.ts`, `fileParallelism: false`, `testTimeout:
300_000`, no coverage.

- [ ] **Step 1: Write the tests.**
  - `otp-peak.test.ts`, `TC-R1-05-55 2,601 OTP requests in 1 minute`: the candidate app and `W`
    with `OTP_IP_LIMIT=10000`, the real clock. Send 2,601 requests at an even rate in 60 s (1
    each 23 ms, with a timer; do not wait for an answer before the next request), each for
    another number from `9877000000`, with `X-Forwarded-For` `198.51.100.1` to `198.51.100.26`
    in turn. Record the time of each answer. All 2,601 answers are `202`. The 95th percentile
    of the answer time is below 250 ms. Within 120 s from the first request, `FS.sent` has 2,601
    messages and `notification_log` has 2,601 rows with `status` `sent`. The log has no line of
    the level `error`.
  - `otp-enumeration-timing.test.ts`, `TC-R1-05-91 (timing) the answer time does not show an
account`: with `W`, `D`, `OTP_IP_LIMIT=10000`, `OTP_VERIFY_IP_LIMIT=10000`: 50 requests
    (`password_reset`, `sms`) for 50 numbers that are in `D` and 50 for 50 numbers that are not,
    in mixed order, one after the other; then 50 verifies with a wrong code for each group.
    The medians of the 2 groups differ by less than 20 ms and the 95th percentiles by less than
    50 ms, for the request and for the verify. Send 10 requests before the measure (warm-up).
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run --config vitest.timing.config.ts`.
      Expected: FAIL, the config file does not exist. After you add the config file, the 2
      tests can pass at once, because the code exists. Follow the TDD rule of the Global
      Constraints: for TC-R1-05-91 (timing), add a wait of 100 ms before the `enqueue` call in a
      local copy of the service, see the test fail, then remove the wait. If a test fails
      without such a change, do not change its limit: tell the lead agent (open point O11).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-05-55, TC-R1-05-91 (timing)"`
- [ ] **Step 4: Add** `vitest.timing.config.ts` and the 2 script changes.
- [ ] **Step 5: Write the README section "OTP and notifications".** It has: the 2 routes with
      their bodies and answers; the purposes; the settings table (name, range, default); the
      rule that the 2 keys come from the secret manager and that a change of a key makes the
      open OTPs and the waiting jobs not valid; the limits and the Redis keys; the queue and the
      retry rule; the adapters and the rule for `NODE_ENV=production`; the table
      `notification_log` and its grants; the log events; the DLT values that are fake; how to
      read a dev email in Mailpit (`http://127.0.0.1:8025`). Do not write a key value. Run
      `pnpm exec prettier --write README.md`.
- [ ] **Step 6: Run the full checks.** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm
test`. Expected: PASS. Then check that each test case has a test:
      `for n in $(seq -w 1 67) 90 91; do git grep -q "TC-R1-05-$n" -- 'apps/**/*.test.ts' 'packages/**/*.test.ts' || echo "missing $n"; done`.
      Expected: no output. Check that no test is skipped:
      `git grep -nE "\.(skip|only|todo)\(" -- 'apps/**/*.test.ts' 'packages/**/*.test.ts'`.
      Expected: no output.
- [ ] **Step 7: Commit.** `git commit -m "docs: OTP and notification settings, routes and operations"`
- [ ] **Step 8: Item gate.** Run `item-gate` with `{ itemId: 'R1-05', base: 'main',
specSections: ['§5.2', '§16', '§18', '§14', '§15'] }`. Repair each confirmed "important"
      finding (a failing test first). Run the gate again until `passed` is `true`.
- [ ] **Step 9: Pull request.** Push `item/R1-05-otp-notification`. Open the pull request with
      the template. Add the gate result, the list "Plan changes" and the list "Design conflicts
      and open points". Set R1-05 to `review` in `ROADMAP.md`. The project owner merges, or
      tells the lead agent to merge.

---

## Owner decisions of 2026-12-07 and Tasks 13 to 19

The project owner gave decisions on the open points in the review of PR #19 (2026-12-07). The
test-case file has the changed and the new test cases (section "Owner decisions of 2026-12-07").
Tasks 13 to 19 apply them on the same branch. Each task has its `test(red)` commit before its code
commit. After Task 19, the item gate runs again.

| Point | Owner decision                                                                                                                                        | Task   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| O1    | A container `apps/otp` (NestJS) serves the 2 OTP routes. `apps/api` has no OTP route. All logic stays in `@prb/notify`. Dev stack, CI matrix, health. | 17, 18 |
| O2    | The worker sends all messages. `apps/otp` checks, writes the Redis state and adds the job.                                                            | 17     |
| O4    | Accepted: an OTP request and verify write log lines only.                                                                                             | —      |
| O5    | A message writes only its `notification_log` row: no `audit_event` and no `audit_change`. The table stays append-only.                                | 13     |
| O6    | The Board registers the DLT entity, header and templates (English and Bengali). The fake values stay. `OTP_TTL_SECONDS` stays `300`.                  | —      |
| O7    | An explicit setting (default off) lets a non-development system use the fake SMS and the memory email senders. A warn line at each start.             | 15     |
| O12   | `OTP_IP_LIMIT` default `120`, `OTP_VERIFY_IP_LIMIT` default `240` (10 minutes).                                                                       | 14     |
| O15   | Outside development and test, the worker refuses an email connection without TLS (`smtps:`, or STARTTLS with `requireTLS`).                           | 16     |
| Other | O8, O9, O10, O11, O13, O14, O16 and the timing note for R1-06: accepted as proposed.                                                                  | —      |

### Lead changes L7 to L11

- **L7 (shared HTTP parts).** The logger (with the redaction), the NestJS logger bridge and the
  error filter (`SafeErrorFilter`, `CodedHttpException`) move from `apps/api/src/common` to a new
  package `@prb/http` (`packages/http`). `apps/api` and `apps/otp` both use it. A copy in each app
  would let the 2 redaction rules become different. `createLogger` gets the fields of its `base`
  from the caller (`{ group }` for the API, `{ service: 'otp' }` for `apps/otp`).
- **L8 (dev stack).** The compose file has only the services (PostgreSQL, Redis, S3, Mailpit). No
  app is in it: the dev-stack test starts the API with `pnpm --filter api dev`. `apps/otp` is added
  in the same way (`pnpm --filter otp dev`, health check `GET /health`). This is an open point for
  the owner: a compose service for the apps is a different change.
- **L9 (the audit exception).** The trigger check reads only the catalog, so that a migration file
  cannot switch it off. The exception for `notification_log` is a fixed name in the 2 fixed texts
  (`audit-triggers.ts` and the function `audit_trigger_problems()`), and in
  `audit_ensure_triggers()`. It is only for the trigger `audit_row`: `audit_truncate` stays
  required. A trigger `audit_row` on `notification_log` is a problem `audit_row_not_allowed`. The
  file `0004_notification_log.sql` (not on `main`) replaces the 2 functions.
- **L10 (`OTP_PORT`).** `apps/otp` reads its port from `OTP_PORT`, not from `PORT`: in development,
  1 `.env` file serves the API and `apps/otp` on 2 ports.
- **L11 (SMTP URL).** nodemailer reads options from the query of the URL, and these options win
  over the options of the code (for example `?ignoreTLS=true`). Thus `SMTP_URL` with a query is
  refused in each `NODE_ENV`. An error with the nodemailer code `ETLS` is a permanent error
  `smtp_tls_required` (a server without TLS does not change in a retry).

### Task 13: O5 — `notification_log` without row audit

Test cases: TC-R1-05-57, -61, -62, -68 (and -58, -63 stay green).

- [ ] Red: change the tests of TC-R1-05-57, -61, -62 (`packages/db/test/notification-log.test.ts`,
      `packages/notify/test/worker.test.ts`, `apps/worker/test`, and the API delivery tests). Add
      TC-R1-05-68 in `packages/db/test`. Commit `test(red): TC-R1-05-57 -61 -62 -68 no row audit for notification_log`.
- [ ] Code: in `0004_notification_log.sql`, `create or replace` the functions
      `audit_ensure_triggers()` and `audit_trigger_problems()` of `0002` with the exception of L9
      (the same body, plus: no `audit_row` is made for `notification_log`; no problem `audit_row` for
      it; a problem `audit_row_not_allowed` when it has one). The same change in the fixed text of
      `packages/db/src/audit-triggers.ts` (central and drive use it; the name does not exist in a
      drive). Keep the rights: `prb_app` has `SELECT` and `INSERT` only.
- [ ] Code: `createNotificationLogStore` inserts without `withAudit` (1 statement, no audit
      context). The duplicate rule (SQLSTATE `23505` on `notification_log_job_id_key` gives `false`)
      stays. Update the file comments.

### Task 14: O12 — IP limit defaults

Test cases: TC-R1-05-01, -30, -31, -33, -90.

- [ ] Red: change the tests (the numbers of the test cases). Commit `test(red): TC-R1-05-01 -30 -31 -33 -90 IP limits 120 and 240`.
- [ ] Code: in `packages/notify/src/config.ts`, the defaults `OTP_IP_LIMIT` `120` and
      `OTP_VERIFY_IP_LIMIT` `240`. Update the README table of settings.

### Task 15: O7 — the setting `NOTIFY_ALLOW_FAKE_SENDERS`

Test cases: TC-R1-05-04, -69, -70.

- [ ] Red: tests of TC-R1-05-69 (`packages/notify/test/config.test.ts`) and TC-R1-05-70
      (`apps/worker/test`). Commit `test(red): TC-R1-05-69 -70 staging setting for the fake senders`.
- [ ] Code: `NOTIFY_ALLOW_FAKE_SENDERS` in the worker schema: exactly `true` or `false`, default
      `false`. `NotifyConfig.allowFakeSenders`. Outside development and test, `fake` and `memory` load
      only when it is `true`. `loadOtpConfig` does not read it. When it is `true`, the worker writes 1
      line `warn` `notification_fake_senders_enabled` with `smsAdapter` and `emailAdapter` at each
      start of the notification worker. `.env.example`: `NOTIFY_ALLOW_FAKE_SENDERS=false`. README.

### Task 16: O15 — TLS for the email connection

Test cases: TC-R1-05-71, -72 (and -53, -54 stay green in `test`).

- [ ] Red: TC-R1-05-71 (config and the transport options) and TC-R1-05-72 (Mailpit without TLS).
      Commit `test(red): TC-R1-05-71 -72 SMTP needs TLS outside development and test`.
- [ ] Code: `NotifyConfig.smtpRequireTls` = `NODE_ENV` is not `development` and not `test`.
      `SMTP_URL` with a query (or a fragment) is refused (L11). `createSmtpEmailAdapter({ url,
requireTls })`: with `requireTls`, the transport has `requireTLS: true`, `ignoreTLS: false`,
      `tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' }`. `createAdapters` gives the setting.
      The nodemailer code `ETLS` gives `PermanentSendError('smtp_tls_required')`. The processor writes
      this code as `error_code` (no retry). README.

### Task 17: L7 and O1 — `@prb/http` and `apps/otp`

Test cases: TC-R1-05-79, -73, -74, -75, -76, -66, and the OTP route tests that move from
`apps/api/test` to `apps/otp/test` (TC-R1-05-11 to -38, -45, -55, -63 to -67, -90, -91 where they
use the routes).

- [ ] Red 1: the tests of `@prb/http` (TC-R1-05-79). Commit `test(red): TC-R1-05-79 shared HTTP parts`.
- [ ] Code 1: `packages/http` with `createLogger`, `createHttpLogger`, `LOGGER`, `PinoNestLogger`,
      `SafeErrorFilter`, `CodedHttpException`. `apps/api` imports them. No change of behavior: all API
      tests stay green.
- [ ] Red 2: move the OTP route tests to `apps/otp/test` (same IDs, same checks, the app of
      `apps/otp`), with the timing config. Add TC-R1-05-73, -74, -75, -76 and the new TC-R1-05-66.
      Commit `test(red): TC-R1-05-66 -73 -74 -75 -76 OTP routes in apps/otp`.
- [ ] Code 2: `apps/otp` (NestJS, ESM, the same build, lint and test setup as `apps/api`):
      `main.ts`, `config.ts` (`loadOtpAppConfig`: `NODE_ENV`, `OTP_PORT`, `REDIS_URL`, `LOG_LEVEL`,
      `TRUST_PROXY_HOPS` and `loadOtpConfig`; 1 `ConfigError` with all names), `app.factory.ts`
      (helmet, the validation pipe, `trust proxy`, the HTTP logger, `SafeErrorFilter`, shutdown hooks),
      the health route (Redis only; 2 s limit; `{ status, service: 'otp', checks: { redis } }`), and the
      OTP module (moved from `apps/api/src/otp`; `clientIpOf` uses `node:net` `isIP`, not
      `@prb/audit`). Remove `apps/api/src/otp`, the OTP part of `apps/api/src/config.ts` and
      `app.factory.ts`, the dependency `@prb/notify`, and `CodedHttpException` codes that the API no
      longer uses stay in `@prb/http`. Add `notify-boundaries` checks of TC-R1-05-76.

### Task 18: O1 — image, CI and dev stack

Test cases: TC-R1-05-77, -78.

- [ ] Red: `packages/repo-tests`: `images-otp.test.ts` (TC-R1-05-77; runs when `IMAGES` has
      `otp`), the CI workflow test (matrix has `otp`), the `.env.example` test (`OTP_PORT`), and the
      dev-stack test (starts `apps/otp`). Remove the OTP keys from `images-api.test.ts`. Commit
      `test(red): TC-R1-05-77 -78 otp image, CI and dev stack`.
- [ ] Code: `apps/otp/Dockerfile` (the same as `apps/api/Dockerfile`, filter `otp`), the CI
      matrix `[api, otp, worker, portal, console]`, the job `dev-stack` builds `otp...`,
      `.env.example` `OTP_PORT=3100`, `.dockerignore` rules if needed, `turbo.json` if needed.

### Task 19: Documents and the gate

- [ ] README (section "OTP and notifications": the new app, the new settings, the TLS rule, the
      audit rule), `ROADMAP.md` (R1-05 stays `review`), the PR body (the owner decisions, L7 to L11,
      the open points that stay).
- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, Semgrep, gitleaks.
- [ ] Run the item gate (`itemId` `R1-05`, base = the merge base with `main`, specSections
      `["§5.2","§16","§18"]`). Repair each important finding.

## Plan changes

These points are different from the notes of the test-case file, or add a value that the file
does not give. The test-case file must get the same text. None of them is an owner decision.

| No. | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Cause                                                                                                                                                                                                                                           | Test cases                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| P1  | 2 load functions: `loadNotifyConfig(env)` (all settings; the worker) and `loadOtpConfig(env)` (12 numeric settings and the 2 keys; the API). The API reads no adapter setting. `apps/api` gets `loadApiConfig`. The admin group reads no OTP key.                                                                                                                                                                                                                    | On `main`, `packages/repo-tests/src/images-api.test.ts` (TC-R1-01-37) starts the candidate API with `NODE_ENV=production`. The proposal of Q7 refuses the fake adapters in production. With 1 load function, the candidate API could not start. | TC-R1-05-01, -03, -04, -26                                      |
| P2  | `E` uses `startOwnRedis()` (new, always a container, with stop and start), not `startRedis()`.                                                                                                                                                                                                                                                                                                                                                                       | On `main`, CI sets `TEST_REDIS_URL` to 1 shared Redis. `startRedis()` returns it. A `FLUSHALL` or a stop of that Redis breaks the BullMQ tests of other packages that run at the same time.                                                     | All integration cases; TC-R1-05-17                              |
| P3  | `W` is `startNotificationWorker` of `@prb/notify` in `packages/notify/test` and `apps/api/test`. `W` is `startWorker` only in `apps/worker/test`. `startWorker` calls `startNotificationWorker`.                                                                                                                                                                                                                                                                     | `apps/api` cannot import `apps/worker` (2 applications; the worker has no exports).                                                                                                                                                             | TC-R1-05-10, -12, -13, -15, -18, -39, -55, -60 to -65, -90, -91 |
| P4  | The job payload has 1 more field: `queuedAt` (the service clock). The encryption binds the job ID as additional data.                                                                                                                                                                                                                                                                                                                                                | TC-R1-05-60 needs `queued_at` = `T0` of the service clock. The time stamp of a BullMQ job is the real time. The job ID in the additional data stops the copy of a job under a new ID.                                                           | TC-R1-05-45, -46, -60                                           |
| P5  | `renderSms` and `renderEmail` are functions of `createTemplateRenderer({ registry, entityId })`.                                                                                                                                                                                                                                                                                                                                                                     | The entity ID is a setting, and TC-R1-05-43 needs a test registry.                                                                                                                                                                              | TC-R1-05-40, -43, -44                                           |
| P6  | In `apps/api/test` and `apps/worker/test`, the test reads the real code (fake adapter or decrypted job). The stub of `randomInt` is only in `packages/notify/test`. The wrong codes stay literals; `freshOtp()` asks again when a real code is equal to one.                                                                                                                                                                                                         | `@prb/notify` is a built package for the 2 applications; `vi.mock('node:crypto')` does not change it. The notes of the test-case file allow both ways.                                                                                          | TC-R1-05-11, -19 to -21, -25, -26, -34, -37, -65                |
| P7  | An expired OTP job completes with the result `{ status: 'expired' }` and the new log event `notification_expired` (`warn`). The `attempts` of its row is the count of adapter calls before (`0` or `1` in TC-R1-05-50).                                                                                                                                                                                                                                              | The test-case file gives no log event and no `attempts` value for this case.                                                                                                                                                                    | TC-R1-05-50, -62                                                |
| P8  | The names `NOTIFICATION_QUEUE` and `NOTIFICATION_JOB` are in `@prb/notify`. `QUEUES.notification` of `apps/worker/src/queues.ts` uses the first.                                                                                                                                                                                                                                                                                                                     | The API adds the jobs and cannot import `apps/worker`.                                                                                                                                                                                          | TC-R1-05-45                                                     |
| P9  | The masked recipient has 1 more rule: in a run of 3 or more digits, each digit after the second becomes `*`.                                                                                                                                                                                                                                                                                                                                                         | An email domain with 3 digits would break the check `notification_log_recipient_masked_check`, and the job would fail.                                                                                                                          | TC-R1-05-59, -60, -64                                           |
| P10 | Values that the file does not give: the email variable rule (1 to 200 characters, no control character); the email address pattern and the limit of 64 characters for the local part; the mobile input limit of 20 characters; `priority` `10` for a message that is not an OTP; `enqueue` needs `purpose`; the error code `send_error` for an adapter error of another class (treated as transient); the log event `otp_verify_failed`; the pool of 10 connections. | Needed to write the code.                                                                                                                                                                                                                       | TC-R1-05-14, -41, -42, -53                                      |
| P11 | When 2 limits refuse a request, `Retry-After` is the longest wait.                                                                                                                                                                                                                                                                                                                                                                                                   | The file gives no rule. No test case has this state.                                                                                                                                                                                            | —                                                               |
| P12 | TC-R1-05-55 and the time part of TC-R1-05-91 run in a second Vitest run of `apps/api` (`vitest.timing.config.ts`, 1 file at a time). The steps (1) to (5) of TC-R1-05-91 are in the normal run.                                                                                                                                                                                                                                                                      | The note "Run them with no other test in parallel".                                                                                                                                                                                             | TC-R1-05-55, -91                                                |
| P13 | `startMailpit()` also has `stopServer()` and `startServer()`.                                                                                                                                                                                                                                                                                                                                                                                                        | TC-R1-05-54 stops and starts Mailpit.                                                                                                                                                                                                           | TC-R1-05-53, -54                                                |
| P14 | The start with a test registry (TC-R1-05-06, last part) uses the test options `CreateAppOptions.otp.templates` and `WorkerOptions.templates`.                                                                                                                                                                                                                                                                                                                        | The registry of the repository is a constant.                                                                                                                                                                                                   | TC-R1-05-06                                                     |
| P15 | `@prb/audit` exports `openDatabase`, `parseConnectionUrl` and `ConnectionTarget`.                                                                                                                                                                                                                                                                                                                                                                                    | The pool of `openAuditDatabases` has 2 connections; the notification worker runs 20 jobs at a time. A second copy of the pool rules is not wanted.                                                                                              | TC-R1-05-55, -60                                                |

## Changes of the lead agent

These are rulings of the lead agent after the check of the plan (`docs/process/delivery.md` §2
step 2). They are not owner decisions. Where a step above says something different, this section
applies.

| No. | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Open point O3: the table `notification_log` has no column `recipient_hash` (14 columns). The R1-04 lead ruling 4 applies: no new column holds a secret or a hash, because the R1-03 triggers copy each column to the write-once copy. The row keeps only `recipient_masked`. The Redis keys still use the recipient hash. The owner can add a search column later.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L2  | Open point O13: `nodemailer` has the current major `10`, and it has its own type definitions. Use the range `^10.6.1` (released 2026-11-20, older than 7 days). Do not add `@types/nodemailer`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| L3  | Branch: the work is on `claude/vigilant-hypatia-unf2zg` (the branch of the session), not `item/R1-05-otp-notification`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| L4  | The test-case file was changed on 2026-12-07 to follow P1 to P15 and L1 to L2. It adds steps that the tasks above must also test: TC-R1-05-34 (Task 11) gets a request at `T0+10` that gives `429` with `Retry-After` `3590` (the test of P11); TC-R1-05-14 (Task 10, HTTP part) gets a mobile input of 20 characters (`202`), of 21 characters (`400`) and an email local part of 65 characters (`400`); TC-R1-05-58 (Task 2) checks that `prb_app` has no right on the sequence of `notification_log.id`. The test-case file is the reference for each Given, When and Then.                                                                                                                                                                                                                                                                                                                                    |
| L5  | Open point O12 (decoy): the decoy state of an unknown `password_reset` recipient stores a random 32-byte value as its hash, not the hash of a code. So no code can verify a decoy (before: 5 chances in 10^6), and TC-R1-05-91 cannot fail by chance. The answers stay the same (`202`, then `422 otp_invalid`). Test first: in `packages/notify/test/otp-service.test.ts`, with `randomInt` stubbed to `482913`, a verify of `482913` for the unknown recipient gives `{ verified: false }` (test name `TC-R1-05-18 (decoy cannot verify)`).                                                                                                                                                                                                                                                                                                                                                                     |
| L6  | Item gate finding (open point O7): the worker must not stop all its jobs because no real SMS adapter exists. When `SMS_ADAPTER` and `EMAIL_ADAPTER` are both not set, `loadWorkerConfig` gives `notify: null` and reads no other notify setting. Then `startWorker` starts no notification worker, the other jobs run, and 1 log line `notification_worker_disabled` (`warn`) is written at the start. When only 1 of the 2 is set, the `ConfigError` names the other. A set `fake` or `memory` stays refused with a `NODE_ENV` that is not `development` or `test`. The API is not changed. Test first, in `apps/worker/test/config.test.ts` and `apps/worker/test/notification.test.ts` (names `TC-R1-05-04 (worker without adapters)` and `TC-R1-05-47 (no notification worker)`). L6 replaces the proposal of O7. An OTP job has priority 1, so BullMQ keeps it in the state `prioritized` (a waiting state). |

## Design conflicts and open points

No test case is without a task. The plan changes no decision of the design. The points below need
a decision of the project owner (or a ruling of the lead agent, where the text says so). Until
then, the plan uses the proposal.

| No. | Design section                                          | Decision of the design                                                                                                 | Problem                                                                                                                                                                                                                                                                                                                        | Proposal of the plan                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | §5.2, §17 (Q1)                                          | The OTP and notification service is a separate service with its own container.                                         | The plan makes no third deployable. The request and the verify run in the candidate group of the API. The sends run in the worker service, on a queue of their own. This does not meet "separate service" in the literal sense.                                                                                                | Keep the package `@prb/notify`. All code is in 1 package with a small public interface, so a later item (or R1-32) can put it into a container `apps/otp` without a rewrite. The owner decides: package now, or a container in R1-05.                           |
| O2  | §5.2 and §18                                            | §5.2: the OTP and notification service does "OTP, SMS and email". §18: "The worker service sends them from the queue." | The 2 sentences name 2 different services for the send.                                                                                                                                                                                                                                                                        | Follow §18: the worker sends. Linked to O1.                                                                                                                                                                                                                     |
| O3  | §16 "No secret ... in tables"                           | No secret in a table.                                                                                                  | `notification_log.recipient_hash` is a keyed hash of the recipient. The R1-03 trigger copies it to `audit_change` and to the write-once copy. R1-04 had the lead agent ruling "no new column holds a secret or a hash". A person with `OTP_HMAC_KEY` can find a mobile number from the hash (10^10 values).                    | Keep the column (the helpdesk can find the messages of 1 recipient), or remove it and keep only `recipient_masked`. Lead agent ruling, then the owner.                                                                                                          |
| O4  | §14.1 (Q6)                                              | "The API logs each action of each user" in the application log (audit).                                                | An OTP request and a verify change only Redis and write only pino log lines, no `audit_event` row. An audit row for each of them needs a PostgreSQL write in the hot path (607,872 in a day, §15), which is against §5.2 "A spike must not slow the application form".                                                         | Log lines only in R1-05. R1-06 audits the account actions that an OTP protects (registration, password reset, change of contact). The owner decides.                                                                                                            |
| O5  | §14, §15                                                | Every data change is audited.                                                                                          | Each message gives 3 rows in `prb_central`: `notification_log`, `audit_event`, `audit_change`. At the measured peak this is about 1.8 million rows in a day. The retention period is open item 3.                                                                                                                              | Keep it (hard requirement). The owner must know the volume. R1-34 measures it.                                                                                                                                                                                  |
| O6  | §18 DLT rules (Q8)                                      | The SMS templates must meet the DLT rules.                                                                             | The entity ID, the header, the template IDs and the texts are fake. The text says "5 minutes", but `OTP_TTL_SECONDS` is a setting. The start refuses a template without a DLT ID, but it cannot know that an ID is fake.                                                                                                       | Keep the fake values until the DLT registration. Then put the real values in the registry, in 1 small item. Keep `OTP_TTL_SECONDS` at `300` while the text says 5 minutes.                                                                                      |
| O7  | §19 open item 4 (Q7)                                    | The SMS and email providers are not chosen.                                                                            | The only SMS adapter is `fake`, and the settings refuse it with `NODE_ENV=production`. Thus a production worker cannot start before a real SMS adapter exists. This also stops a load test with `NODE_ENV=production` (R1-34).                                                                                                 | Keep the rule. The provider adapter is a later item. The owner can ask for a setting that allows the fake adapters on a staging system.                                                                                                                         |
| O8  | §16 "Each endpoint checks the login and the permission" | Each endpoint checks the login.                                                                                        | The 2 OTP routes are `@Public()`: a person who registers or resets a password has no session.                                                                                                                                                                                                                                  | Keep them public. Their protection is the strict body, the 2 allowed purposes and the limits. `contact_change` is only a service call for R1-06, behind its login.                                                                                              |
| O9  | §15 "Redis holds the OTP limits" (Q12)                  | Redis holds the limits.                                                                                                | A Redis restart without persistence, or an eviction, removes the limits and the OTP states. The request script uses 4 keys with different names: it does not run on a Redis Cluster with more than 1 shard.                                                                                                                    | A Redis without cluster mode (or with 1 shard), with the policy `noeviction`. R1-33 sets it. If the cloud gives only a cluster, the key names need a hash tag: a later change.                                                                                  |
| O10 | §16 "Error pages show no technical details" (Q13)       | R1-01: 1 fixed error code for each status.                                                                             | The verify needs the new code `otp_invalid` with `422`, and `429` gets the header `Retry-After`. The plan adds `CodedHttpException` to the filter.                                                                                                                                                                             | Accept the code and the header. The body stays `{ error, requestId }`.                                                                                                                                                                                          |
| O11 | §5.2 peak (Q11)                                         | "A spike must not slow the application form."                                                                          | The limits of TC-R1-05-55 (95th percentile below 250 ms) and TC-R1-05-91 (medians within 20 ms) are proposals. A time test on a CI machine with other jobs can fail without a fault of the code.                                                                                                                               | Keep the tests in a run of their own. If they fail in CI without a code fault, the owner decides the limits. No test is skipped.                                                                                                                                |
| O12 | §16, §7 (Q2, Q3, Q4, Q9, Q10)                           | "An OTP expires, has a limit on tries." The design gives no number.                                                    | All numbers, the purposes, the decoy for an unknown recipient of a password reset, the IP limit of 30 in 600 s (kiosks, cyber cafes and mobile networks share addresses), the IPv6 `/64` rule, the recipient forms and the retry policy are proposals.                                                                         | Keep the proposals; all numbers are settings. A decoy stores a random code that is never sent; a guess can match it with the chance 5 in 10^6, then R1-06 must refuse the token of a recipient with no account. An option: a decoy hash that no code can match. |
| O13 | Build plan, Global Constraints                          | `minimumReleaseAge` 7 days; few dependencies.                                                                          | The SMTP adapter uses the new package `nodemailer` `^7.0.0` (no transitive dependency) and `@types/nodemailer`. A hand-made SMTP client on `node:net` and `node:tls` (STARTTLS, login, dot rule, header encoding of Bengali text) is a larger risk.                                                                            | Use `nodemailer`. The lead agent can ask for the hand-made client: then only `adapters/smtp.ts` changes.                                                                                                                                                        |
| O14 | §16 "All secrets are in the secret manager"             | Secrets come from the secret manager.                                                                                  | `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY` come as environment variables (as `CENTRAL_DATABASE_URL` on `main`). R1-05 has no key rotation: a new `OTP_HMAC_KEY` makes the open OTPs and tokens not valid and changes the Redis keys of each recipient; a new `NOTIFY_JOB_KEY` makes the waiting jobs fail with `invalid_job_payload`. | R1-32 and R1-33 bring the keys from the secret manager into the environment. A rotation with 2 keys at a time is a later item, if the owner wants it.                                                                                                           |
| O15 | §18 (Q9)                                                | "The worker service sends them from the queue."                                                                        | The send is "1 time or more": if the insert of the log row fails after a successful send, the retry sends the same code again. If the queue does not take the job after the OTP state is written, the person gets no message and must wait for the cooldown. The SMTP adapter does not force TLS for a `smtp:` URL.            | Accept for R1-05. The provider item sets the TLS rule and can add a "sent" mark in Redis.                                                                                                                                                                       |
| O16 | §7                                                      | The password reset uses OTP; an account is for all drives.                                                             | Before R1-06 there is no account table. On `main` after R1-05, the default directory has no account, so a `password_reset` request is accepted and sends no message.                                                                                                                                                           | R1-06 gives the real `RecipientDirectory` to `createApp`.                                                                                                                                                                                                       |
