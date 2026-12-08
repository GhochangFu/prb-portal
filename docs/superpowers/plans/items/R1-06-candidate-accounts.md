# R1-06 Candidate Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A candidate can register one time (name, date of birth, mobile number with OTP, e-mail
with OTP, password), log in with the mobile number or the registration number, keep a session, log
out, reset the password with an OTP, change the password, and change the mobile number or the
e-mail address with 2 OTPs. Registration and each public OTP request have a bot check. Each data
change is in the audit log, and no secret is in the audit log, a log line, an error or Redis.

**Architecture:** Back end only. No portal screen. The item has 7 parts.

- **`@prb/notify` (change).** The default of `OTP_TTL_SECONDS` is `600`. The OTP texts say
  "10 minutes". 4 new templates for the notices.
- **`@prb/db` (change).** 3 new migration files: `central/0006_audit_redaction.sql` and
  `drive/0006_audit_redaction.sql` (the same audit text: the trigger function writes a marker for
  each column of a fixed list), and `central/0007_candidate_account.sql` (the table, the sequence,
  the function `candidate_has_mobile(text)`, the rights). `bootstrapRoles` makes the login
  `prb_otp_dir`. The trigger check reports a changed redaction list.
- **`@prb/bot-check` (new package).** The settings, the adapter interface, the proof-of-work
  adapter, the fake adapter, the counters in Redis, and the gate that the 2 apps call.
- **`@prb/accounts` (new package).** The rules (name, date of birth, password, login text,
  registration number), the Argon2id hash with `crypto.argon2` of Node.js, the SQL of the table
  `candidate_account`, and the recipient directory. Only this package reads `candidate_account`.
- **`apps/otp` (change).** The bot check on `POST /candidate/v1/otp/request`, the route
  `POST /candidate/v1/bot-check/challenge`, and the real recipient directory with the login
  `prb_otp_dir`. The public OTP routes stay here.
- **`apps/api`, candidate group (change).** The account routes under `/candidate/v1`. The group
  uses the OTP service part of `@prb/notify` (`createOtpService`, `createNotifier`,
  `openNotificationQueue`) on the same Redis and the same keys as `apps/otp`. It imports no send
  part. Sessions, registration drafts, login counters and bot-check marks are in Redis. The admin
  group gets no account route.
- **`apps/worker` (no code change).** It sends all messages, as before.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24 (`node:crypto` `argon2`,
`createHmac`, `timingSafeEqual`), NestJS 12, class-validator, Zod 4, Kysely 0.29, `pg` 8,
ioredis 6 (Lua scripts with `defineCommand`), BullMQ 6, PostgreSQL 16 (PL/pgSQL), Redis 7,
Vitest 5 with V8 coverage, Testcontainers 12, supertest. No new outside dependency. No password
library and no CAPTCHA product.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §14, §16, §16.1 (and §15,
§17.1 for Redis and the log rules). Test cases:
`docs/superpowers/plans/items/R1-06-candidate-accounts.test-cases.md` (112 active cases:
TC-R1-06-01 to TC-R1-06-89 and TC-R1-06-100 to TC-R1-06-127, without the 5 withdrawn cases
TC-R1-06-08 and TC-R1-06-83 to TC-R1-06-86; TC-R1-06-90 to TC-R1-06-99 are kept and not used). The row of a test case in that file is the source of each test:
its Given, When and Then. This plan gives the task, the file, the test name and the minimum
assertions.

**Roadmap:** In `ROADMAP.md`, the row R1-06 changes (the state, the plan link, the pull request
link). The lead agent changes it. The only other change is the item text of the row R1-12, which
gets "optional encrypted Aadhaar (last 4 digits shown)" (owner review 2 D2). No task of this plan
changes another row.

---

## Owner decisions (fixed, 2026-12-08)

Do not take these back to the owner.

1. Back end only. No file of `packages/ui`, `docs/ux`, `apps/portal` or `apps/console` changes.
2. Aadhaar is deferred to R1-12 (owner answer Q10). No Aadhaar column, setting, route or key.
3. E-mail is required and unique. The mobile number is unique. Each has an OTP. The order is:
   step 1 name, date of birth and mobile number (OTP); step 2 e-mail (OTP); step 3 password; then
   the registration number.
4. OTP values: 6 digits, 600 s, 5 tries, a new code after 60 s, at most 5 codes in 3600 s for
   each recipient.
5. Q1: the candidate group uses `consumeVerification`, and `requestOtp` and `verifyOtp` for
   `contact_change` and for the password reset routes, on the same Redis and keys as `apps/otp`.
6. Q2: `apps/otp` has the central database login `prb_otp_dir`, which can only execute
   `candidate_has_mobile(text) returns boolean` (`SECURITY DEFINER`).
7. Q3: session idle end `1800` s, absolute end `28800` s. Q9: a password reset ends all sessions
   and removes the lock; a password change and a change of mobile end the other sessions and give
   the current session a new token; a change of e-mail ends no session.
8. Bot check: an own proof-of-work challenge behind an adapter interface, with a fake adapter for
   tests. HMAC-signed. A one-time mark in Redis. 10 requests for each IP address and 5 for each
   device in 600 s for each action. 18 bits. A challenge is valid 300 s.
9. Password: Argon2id with `crypto.argon2` of Node.js (no library). `m=19456`, `t=2`, `p=1`.
   10 to 128 code points. Not the name, the mobile number or the date of birth. The login is locked
   900 s after 5 wrong tries. The login text is the mobile number or the registration number. One
   error for a wrong login text and for a wrong password.
10. Audit: each write is in `withAudit`. Each DELETE needs the audit context (R1-42). The audit
    trigger writes a marker, never the value, for each column of a fixed list
    (`candidate_account.password_hash` now).
11. Q6, Q7, Q8, Q11 to Q15 are as in the test-case file.
12. No secret, OTP, password, hash, token or session ID in a log line, an error or a test snapshot.
13. Nothing comes from the legacy system.
14. Q16: the login has the bot check (action `login`, 10 for each IP address and 5 for each device
    in 600 s).
15. Q17: the password reset routes hide the R1-05 limits (`202` `ACC` for a limited request,
    `422` `otp_invalid` for a limited verify).
16. Q18: the OTP of a new contact value goes out only after the OTP of the current value is
    verified; at most 3 different new values for each account in 1 IST day.
17. Q19: the ROADMAP row R1-06 has the state `review`, and its text says that Aadhaar moved to
    R1-12.
18. Q20: the TDD-order findings of item gate run 2 are accepted as an owner waiver, with the
    mutation evidence in the pull request.
19. D1 (owner review 2): §16 "other sensitive fields are encrypted": the name, date of birth, mobile number and e-mail stay plain text in candidate_account. The managed database encryption at rest, the column rights and the audit log protect them. Field encryption is for Aadhaar and similar fields (R1-12).
20. D2 (owner review 2): the ROADMAP row R1-12 gets "optional encrypted Aadhaar (last 4 digits
    shown)"; no other row changes.
21. Owner review 2 answers:
    - I1 (a): a new password equal to the current password (after NFC) gives `422`
      `password_same`, before the new hash.
    - I1 (b): at most 3 committed password changes for each account in 1 IST day, else `429` with
      `Retry-After` to the end of the IST day.
    - I2: `apps/otp` refuses each request that changes data with an `Origin` that is not
      `PORTAL_ORIGIN` (`403`) or a body that is not JSON (`415`).
    - M1: `SESSION_CREATE_LUA` removes each member of `sess:acct:<h>` whose key is not there.
    - M2: a verified right password also removes `lockedUntil`.
    - M3: a new contact value that an R1-05 limit refuses gives back its place of the IST day.
    - M4: a session generation for each account; a login during an end of all sessions or a
      rotation makes no session (`401`).
    - M5: the cookie names are `__Host-prb_session` and `__Host-prb_device`.
    - M6: the OTP text gives the whole minutes of `OTP_TTL_SECONDS`.
    - M7: registration step 3 ends the session of the request cookie.

## Planner decisions (names and values that the design leaves to the builder)

The design (§20) and the test-case notes leave these to the builder. The lead agent can change one.
Then the lead agent tells the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The migration files are `central/0006_audit_redaction.sql`, `drive/0006_audit_redaction.sql` and `central/0007_candidate_account.sql`. The test-case notes propose 1 central file `0006_candidate_account`. 2 files keep the audit text of the central file and of the drive file the same, as for `0005`.                                                    |
| P2  | The trigger check compares a SHA-256 digest of the full body of `public.audit_record_change()` (each run of white space made 1 space) with a fixed value. The problem row is `audit_record_change`, `redaction_list_changed`. Thus each change of the function body, not only of the list, gives this problem.                                                |
| P3  | `bootstrapRoles` makes the login `prb_otp_dir`. The new setting is `PRB_OTP_DIR_PASSWORD` (only `cli bootstrap`). A deployment runs `cli bootstrap` before `cli migrate`, because `0007` grants a right to `prb_otp_dir`.                                                                                                                                     |
| P4  | The tests of `apps/api` start the OTP service from the new entry `otp/app` of `apps/otp` (a `devDependency` `otp: workspace:*`; `apps/otp` builds its type files). In all tests, `W` is `startNotificationWorker` of `@prb/notify` with `FS` and `FE` in the test process. It is the code that `apps/worker` starts.                                          |
| P5  | A fourth template `account_security_notice_email` (TC-R1-06-80 sends a notice to the old e-mail address). The test-case notes name only the SMS template.                                                                                                                                                                                                     |
| P6  | `BOT_CHECK_ADAPTER` has no default. It is required in `apps/otp` and in the candidate group.                                                                                                                                                                                                                                                                  |
| P7  | `PORTAL_ORIGIN` is a URL origin with the scheme `https:`. The scheme `http:` is accepted only when `NODE_ENV` is `development` or `test`. No path, no query, no fragment.                                                                                                                                                                                     |
| P8  | Password reset with a registration number that has no account: the service uses a decoy mobile number, made with HMAC-SHA256 from the login text, and an OTP service with the empty directory. Thus the answer, the cooldown and the limits are the same as for an account, and no message is sent.                                                           |
| P9  | The name rule of the password ("not the name") applies only when the name has 3 letters or more after the removal of spaces and signs. A name `A` must not refuse each password with the letter `a`.                                                                                                                                                          |
| P10 | The bot check counts a request after its body is valid. A request with a bad body gives `400` and does not count.                                                                                                                                                                                                                                             |
| P11 | The pool of the candidate group to `prb_central` for the accounts has 10 connections (`ACCOUNT_POOL_MAX`, a constant, as `LOG_POOL_MAX`). No new setting.                                                                                                                                                                                                     |
| P12 | A notice job that cannot be added after the commit of the data change gives 1 log line `notice_enqueue_failed` (the name and the code of the error). The answer stays a success.                                                                                                                                                                              |
| P13 | Redis keys (all with a keyed hash, never a clear value): `sess:<h>`, `sess:acct:<h>`, `reg:draft:<h>`, `login:try:<h>`, `bot:ip:<action>:<h>:<window>`, `bot:dev:<action>:<h>:<window>`, `bot:used:<h>`. The clock of the service decides each end (a value in the key, compared with the clock). The Redis TTL is only for the clean-up (the end plus 60 s). |

---

## Test case → task

| Test cases                                                                | Task | Test files                                                                                                                                                                                     |
| ------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-06-01, -02                                                          | 1    | `packages/notify/test/config.unit.test.ts`, `packages/notify/test/templates.unit.test.ts`, `apps/otp/test/otp-verify.test.ts`                                                                  |
| TC-R1-06-10                                                               | 2    | `packages/db/test/audit-redaction.test.ts`, `packages/db/test/audit-redaction.unit.test.ts`, `packages/repo-tests/src/audit-files.test.ts`                                                     |
| TC-R1-06-05, -06                                                          | 3    | `packages/db/test/candidate-account.test.ts`                                                                                                                                                   |
| TC-R1-06-31, -32, -33, -34, -35, -41                                      | 4    | `packages/bot-check/test/pow.test.ts`, `packages/bot-check/test/challenge.unit.test.ts`, `packages/bot-check/test/fake.test.ts`, `packages/repo-tests/src/bot-check-source.test.ts`            |
| TC-R1-06-24, -27, -42, -44, -45                                           | 5    | `packages/accounts/test/name.unit.test.ts`, `date-of-birth.unit.test.ts`, `password-rules.unit.test.ts`, `password-hash.unit.test.ts`                                                          |
| TC-R1-06-03, -04                                                          | 6    | `apps/api/test/config.test.ts`, `apps/otp/test/config.test.ts`, `packages/bot-check/test/config.unit.test.ts`, `packages/repo-tests/src/env-example.test.ts`, the 2 `test/timing/main.test.ts` |
| TC-R1-06-09, -67                                                          | 7    | `packages/accounts/test/store.test.ts`, `packages/accounts/test/directory.test.ts`, `packages/repo-tests/src/accounts-boundaries.test.ts`                                                      |
| TC-R1-06-12, -30, -36, -37, -68                                           | 8    | `apps/otp/test/bot-check.test.ts`, `apps/otp/test/otp-directory.test.ts`, `packages/http/test/http.test.ts`                                                                                    |
| TC-R1-06-48, -49, -50, -57, -59, -60, -61, -62, -63, -64                  | 9    | `apps/api/test/account-login.test.ts`, `apps/api/test/account-session.test.ts`                                                                                                                 |
| TC-R1-06-43, -51, -52, -53, -54, -55, -56                                 | 10   | `apps/api/test/account-lock.test.ts`, `apps/api/test/timing/login-timing.test.ts`                                                                                                              |
| TC-R1-06-13, -14, -15, -16, -22, -28, -38, -39                            | 11   | `apps/api/test/registration-start.test.ts`, `apps/api/test/registration-bot-check.test.ts`                                                                                                     |
| TC-R1-06-17, -18, -19, -20, -21, -23, -25, -26, -29, -46, -47, -100, -101 | 12   | `apps/api/test/registration-complete.test.ts`, `apps/api/test/registration-names.test.ts`                                                                                                      |
| TC-R1-06-40, -69, -70, -71, -73, -74                                      | 13   | `apps/api/test/password-reset.test.ts`                                                                                                                                                         |
| TC-R1-06-07, -65, -75, -76                                                | 14   | `apps/api/test/password-change.test.ts`                                                                                                                                                        |
| TC-R1-06-77, -78, -79, -80, -81, -82                                      | 15   | `apps/api/test/contact-change.test.ts`                                                                                                                                                         |
| TC-R1-06-11, -58, -66, -72, -87, -88, -89                                 | 16   | `apps/api/test/account-routes.test.ts`, `apps/api/test/account-secrets.test.ts`, `apps/api/test/e2e/account-flows.e2e.test.ts`                                                                 |

Count: 2 + 1 + 2 + 6 + 5 + 2 + 2 + 5 + 10 + 7 + 8 + 13 + 6 + 4 + 6 + 7 = 86. Each test case is
in exactly 1 task. The name of each test starts with its ID. When a test case is in 2 files of its
task, each file has its own `it` with the same ID and a text in brackets. No test case goes to
"Design conflicts". The withdrawn IDs (TC-R1-06-08, -83 to -86) and the kept IDs (TC-R1-06-90 to
-99) are in no task.

## Task order and parallel work

```
Wave 1 (parallel):  Task 1    Task 2 → Task 3    Task 4    Task 5
Wave 2 (parallel):  Task 6 (after 1, 3, 4)       Task 7 (after 3, 5)
Wave 3:             Task 8 (after 4, 6, 7)
Wave 4:             Task 9 (after 6, 7, 8)
Wave 5:             Task 10 (after 9)
Wave 6 (parallel):  Task 11 → Task 12    Task 13    Task 14    Task 15   (each after 10)
Wave 7:             Task 16 (after all)
```

Rules for the parallel waves:

- Task 4 and Task 5 each add a workspace package. Each changes `pnpm-lock.yaml`. After the 2
  branches are together, run `pnpm install` to make the lock file again. Do not edit it by hand.
- Task 6 is the only task of waves 1 to 2 that changes `.env.example` and the "Settings" tables
  of `README.md`, except 1 line of Task 1 (`# OTP_TTL_SECONDS=600`). Task 6 runs after Task 1.
- Task 8 adds all new error codes to `@prb/http`. Task 9 makes the module files of the 4 feature
  modules and the test world of `apps/api`. Thus the tasks of wave 6 change only their own files:
  no task of wave 6 changes `groups.ts`, `account-core.module.ts`, `error.filter.ts` or
  `account-world.ts`. A task of wave 6 that needs a new helper puts it in its own test file.
- Task 11 and Task 12 are a chain (the same module and service).

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`, no `nosemgrep`.
- NestJS for the back end. One code base with the groups `candidate` and `admin` (`API_GROUP`,
  §5.1). The account modules are only in `GROUP_MODULES.candidate`.
- A module never reads the tables of another module (§5.1). Only `packages/accounts/src` has SQL
  for `candidate_account`. `apps/otp` uses only the function `candidate_has_mobile(text)`.
- No dynamic SQL from user input (§16). Each value is a parameter of the Kysely `sql` tag. The new
  trigger function has no `EXECUTE` and no `format(`.
- Each endpoint checks the login and the permission on the server (§16). `LoginGuard` denies by
  default. Each public route has `@Public()` and is in the list of TC-R1-06-58.
- Passwords use Argon2id. OTPs come from `@prb/notify`. An OTP, a token or a password is never in
  an answer body, except the `verificationToken` of a verify answer.
- No secret in code, configuration files, tables, logs or test fixtures (§16). Each test key and
  each test password comes from `testPassword()` of `@prb/testing` at run time. `.env.example` has
  only values that start with `fake-dev-` or that are not secret.
- Every data change writes to the audit log (§14). Each write of `candidate_account` is inside
  `withAudit` of `@prb/audit`. No code deletes a row of `candidate_account`.
- Error responses show no technical detail (§16). Each error body is exactly
  `{ "error": <code>, "requestId": <uuid> }` (`SafeErrorFilter`). A database error never goes to
  the filter as it is: a PostgreSQL message can hold a row value. Each account service catches the
  error of its `withAudit` call, writes 1 log line with `errorFields(error)` of `@prb/audit` (the
  name and the code only), and throws `InternalServerErrorException`.
- Log lines (§17.1): only the events of the test-case notes, with `accountId`, `loginMasked` or
  `recipientMasked` (`maskRecipient` of `@prb/notify`), `ip`, `requestId`. Never a name, a date of
  birth, a full mobile number, a full e-mail address, a password, a hash, a code or a token.
- Test data is synthetic. Nothing comes from the legacy system.
- The tests use real PostgreSQL and Redis in test containers. No test is skipped.
- Line coverage of each changed package is 80 % or more. Each new package has the coverage
  settings of `packages/notify/vitest.config.ts`.
- Run `pnpm exec prettier --write` on each changed file before the commit.

## Review Focus

No Review Focus line of the build plan has "R1-06" as its owner. Line 5 and a part of line 4 apply
through the test cases. They are copied here, with the test steps that pin them.

- **Line 5.** "OTP abuse: many requests for one mobile number or from one IP address, and guesses.
  Expected: the limits refuse the request after the configured count, a used or expired OTP is
  refused, and the response does not show whether an account exists." Test steps: Task 8
  (TC-R1-06-12, TC-R1-06-36, TC-R1-06-37, TC-R1-06-68), Task 9 (TC-R1-06-49), Task 10
  (TC-R1-06-51, TC-R1-06-53), Task 11 (TC-R1-06-14, TC-R1-06-15), Task 12 (TC-R1-06-100), Task 13
  (TC-R1-06-40, TC-R1-06-70), Task 15 (TC-R1-06-80).
- **Line 4 (the part for names).** "Names in Bengali, and names in English with different
  spellings or spaces. ... forms and PDFs show Bengali text correctly." R1-06 stores the name as
  given (NFC) and does not change the spelling, so that R1-08 can compare. Test steps: Task 5
  (TC-R1-06-24), Task 12 (TC-R1-06-25, TC-R1-06-26).
- **Line 3 (R1-03, used again).** "Someone changes data with direct SQL ... the audit trigger
  records the change with the database user, and the hash chain check still passes." Test step:
  Task 16 (TC-R1-06-11), with the marker of the redaction.

## Conventions of the tests

These come from the test-case file ("In all sections"). Use the same names in the test code.

- `S1`: `accountTestEnv()` of `@prb/testing` (Task 6) plus `notifyTestEnv()` with
  `OTP_TTL_SECONDS=600`, `NODE_ENV=test`, `TRUST_PROXY_HOPS=1`.
- `T0` is `2026-12-08T10:00:00.000Z`. The world has `at(seconds)`. `O`, `C` and `W` use the same
  clock function.
- `IPA` `203.0.113.7`, `IPB` `203.0.113.8`, `IPC` `198.51.100.9`. `UA` `prb-test/1.0`. The origin
  is `https://portal.prb.example.test`.
- `ACC` is the text `{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}`.
- `P1` to `P4` come from `testPassword('candidate')`.
- `A1`: `ANANYA MONDAL`, `2003-08-14`, `9876500001`, `ananya@example.test`, `P1`. `A2`:
  `SK. RAHAMAN`, `1999-01-31`, `9876500002`, `rahaman@example.test`, `P2`. The ID `u1` of the
  test-case file is the UUID of `A1`.
- "No secret" is the check of the test-case file. The helper `expectNoSecret(text, secrets)` is in
  `apps/api/test/account-world.ts` (Task 9).

---

## Task 1: OTP values and notice templates (`@prb/notify`)

**Depends on:** nothing. **Parallel with:** Tasks 2, 4, 5.

**Files:**

- Modify: `packages/notify/src/config.ts`, `packages/notify/src/templates.ts`
- Modify (tests): `packages/notify/test/config.unit.test.ts`, `packages/notify/test/templates.unit.test.ts`, `packages/notify/test/otp-service.test.ts`, `packages/notify/test/worker.test.ts`, `apps/otp/test/otp-world.ts`, `apps/otp/test/otp-verify.test.ts`, `apps/otp/test/otp-delivery.test.ts`, `apps/otp/test/config.test.ts`, `apps/worker/test/config.test.ts`, `packages/repo-tests/src/env-example.test.ts`
- Modify (docs): `.env.example` (1 line), `README.md` (the row `OTP_TTL_SECONDS` and the sentence of "DLT values" that says "5 minutes")

**Interfaces (exact):**

```ts
// packages/notify/src/config.ts — only the default changes
OTP_TTL_SECONDS: wholeNumber(60, 900, 600),

// packages/notify/src/templates.ts
const VALID = ' It is valid for 10 minutes. Do not share it with anyone.';
// New entries of SMS_TEMPLATES (header 'WBPRBT', fake IDs until the DLT registration):
//   code 'account_registered_sms', dltTemplateId '1007000000000000014',
//     text 'Your WBPRB registration number is {#var#}. Keep it for your login. - WBPRB',
//     variables ['registrationNumber']
//   code 'account_security_notice_sms', dltTemplateId '1007000000000000015',
//     text 'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk. - WBPRB',
//     variables []
// New entries of EMAIL_TEMPLATES:
//   code 'account_registered_email', subject 'WBPRB: your registration number',
//     text 'Your WBPRB registration number is {{registrationNumber}}. Keep it for your login.',
//     variables ['registrationNumber']
//   code 'account_security_notice_email', subject 'WBPRB: your account was changed',
//     text 'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.',
//     variables []
```

No signature of `@prb/notify` changes. `createOtpService`, `createNotifier`, `validateTemplates`,
`checkTemplateUse` stay as they are.

- [ ] **Step 1: Write the failing tests.**
  - `packages/notify/test/config.unit.test.ts`:
    `it('TC-R1-06-01 the default life of a code is 600 s', ...)`. With the environment of
    TC-R1-05-01 without `OTP_TTL_SECONDS`: `loadOtpConfig(env).otpTtlSeconds` is `600` and
    `loadNotifyConfig(env).otpTtlSeconds` is `600`.
  - `packages/notify/test/templates.unit.test.ts`:
    `it('TC-R1-06-01 (templates) each OTP text says the minutes of the default life', ...)`. The
    test computes `minutes = loadOtpConfig(env).otpTtlSeconds / 60`. For `otp_registration_sms`,
    `otp_password_reset_sms`, `otp_contact_change_sms` and the 3 e-mail templates: the text
    contains `It is valid for ${minutes} minutes.` and does not contain `5 minutes`.
    `validateTemplates(TEMPLATES)` does not throw. The 4 new templates are in the registry, with
    the IDs `1007000000000000014` and `1007000000000000015`.
  - `apps/otp/test/otp-verify.test.ts`:
    `it('TC-R1-06-02 a code is valid until second 599 and refused at second 600', ...)`. Requests
    `(registration, sms, 9876500003)` and `(registration, sms, 9876500004)` at `T0`: each `202`
    with the text `ACC` (600). Verify the right code of `9876500003` at `T0+599`: `200` with a
    token. Verify the right code of `9876500004` at `T0+600`: `422` `otp_invalid`.
  - Change the R1-05 tests in the same step (see "R1-05 tests that change", rows of Task 1).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/notify test
  pnpm --filter otp exec vitest run test/otp-verify.test.ts
  ```

  Expected: `TC-R1-06-01` fails with `expected 300 to be 600`. `TC-R1-06-01 (templates)` fails:
  the text has `5 minutes`. `TC-R1-06-02` fails: `expiresInSeconds` is `300`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-01, TC-R1-06-02"`

- [ ] **Step 4: Write the code.** Change the default and `VALID`. Add the 4 templates. Change
      `ACC` in `apps/otp/test/otp-world.ts` to the 600 text. In `.env.example` the line is
      `# OTP_TTL_SECONDS=600`. In `README.md` the row says "60 to 900. Default 600." and the
      sentence about "5 minutes" says that the texts say "10 minutes" and that the texts and
      `OTP_TTL_SECONDS` change together.

- [ ] **Step 5: Run all tests of the changed packages.**

  ```sh
  pnpm --filter @prb/notify test && pnpm --filter otp test && pnpm --filter worker test
  pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(notify): OTP life of 600 s and the account notice templates"`

---

## Task 2: Audit redaction of secret columns (`@prb/db`)

**Depends on:** nothing. **Parallel with:** Tasks 1, 4, 5. Task 3 comes after it.

**Files:**

- Create: `packages/db/migrations/central/0006_audit_redaction.sql`, `packages/db/migrations/drive/0006_audit_redaction.sql` (the same text between `-- audit:common:begin` and `-- audit:common:end`)
- Modify: `packages/db/src/audit-triggers.ts`, `packages/db/src/migration-runner.ts`
- Create (tests): `packages/db/test/audit-redaction.test.ts`, `packages/db/test/audit-redaction.unit.test.ts`
- Modify (tests): `packages/repo-tests/src/audit-files.test.ts`, `packages/db/test/support/broken-triggers.ts` (only if a state replaces `audit_record_change()`), `packages/db/test/audit-trigger-check.test.ts`
- Do not edit an applied file (`0001` to `0005`). `packages/repo-tests/src/summary-migrations.test.ts` checks their checksums.

**Interfaces (exact).** The current signatures on `main` are
`auditTriggerProblems(db: QueryExecutorProvider): Promise<TriggerProblem[]>` and
`ensureAuditTriggers(trx: Transaction<unknown>, migration: string, required: boolean, guardRequired: boolean): Promise<void>`.

```ts
// packages/db/src/audit-triggers.ts
// The file that makes the redaction. From this file on, the check requires the fixed function body.
export const REDACTION_MIGRATION = '0006_audit_redaction';

// The redaction list: fixed pairs of table and column. A later item (for example R1-12, aadhaar)
// adds a pair here and in a new migration file together.
export const AUDIT_REDACTED_COLUMNS: readonly (readonly [table: string, column: string])[] = [
  ['candidate_account', 'password_hash'],
];

// The body of public.audit_record_change() (the text between the 2 `$$`), made from the list.
export function auditRecordChangeSource(
  columns?: readonly (readonly [string, string])[], // default AUDIT_REDACTED_COLUMNS
): string;

// Lower-case hex SHA-256 of the text, with each run of white space made 1 space and the 2 ends
// trimmed. The same rule as the check query.
export function auditFunctionDigest(source: string): string;

export async function auditTriggerProblems(db: QueryExecutorProvider): Promise<TriggerProblem[]>; // unchanged signature

export async function ensureAuditTriggers(
  trx: Transaction<unknown>,
  migration: string,
  required: boolean,
  guardRequired: boolean,
  redactionRequired: boolean, // new: false before REDACTION_MIGRATION
): Promise<void>;
```

The SQL of the 2 new files (the common part):

- `create or replace function audit_record_change()` with the same header as in `0005`
  (`language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC' set extra_float_digits = 1`).
  The body is the body of `0005` plus 1 block after `v_old` and `v_new` are set and before the
  key is made. The block has no dynamic SQL:

  ```sql
  for v_column in
    select r.column_name
      from (values ('candidate_account', 'password_hash')) as r(table_name, column_name)
     where r.table_name = TG_TABLE_NAME::text
  loop
    v_changed := TG_OP <> 'UPDATE' or (v_old -> v_column) is distinct from (v_new -> v_column);
    if pg_catalog.jsonb_typeof(v_old -> v_column) <> 'null' then
      v_old := pg_catalog.jsonb_set(v_old, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
    if pg_catalog.jsonb_typeof(v_new -> v_column) <> 'null' then
      v_new := pg_catalog.jsonb_set(v_new, array[v_column],
        pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed));
    end if;
  end loop;
  ```

  New variables: `v_column text; v_changed boolean;`. A column that the row does not have, a
  null row and a JSON `null` value stay as they are (`jsonb_typeof` gives SQL null or `'null'`).
  The marker is `{"redacted":true,"changed":true}` or `{"redacted":true,"changed":false}`.

- `create or replace function audit_trigger_problems()` with the body of `0005` plus 1 part
  before `) as r`:

  ```sql
  union all
  select 'audit_record_change'::text, 'redaction_list_changed'::text
   where not exists (select 1 from pg_proc p
      where p.oid = pg_catalog.to_regprocedure('public.audit_record_change()')
        and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(
              pg_catalog.regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')), 'UTF8')), 'hex')
            = '<the 64 hex digits of auditFunctionDigest(auditRecordChangeSource())>')
  ```

  The fixed query of `auditTriggerProblems` gets the same text. The implementer computes the 64
  hex digits 1 time from `auditRecordChangeSource()` and writes them in the 3 places. The unit
  test of Step 1 keeps them equal.

- The rights of the 2 functions stay as `0002` set them (`create or replace` keeps them).

`runMigrations` (`migration-runner.ts`): `let redactionRequired = applied.has(REDACTION_MIGRATION);`
then `if (file.name === REDACTION_MIGRATION) redactionRequired = true;` and the fifth argument of
`ensureAuditTriggers`. In `ensureAuditTriggers`, the filter also drops the problem
`redaction_list_changed` when `redactionRequired` is false.

- [ ] **Step 1: Write the failing tests.**
  - `packages/db/test/audit-redaction.unit.test.ts`:
    `it('TC-R1-06-10 (source) the list, the function text of the 2 files and the digest of the check are the same', ...)`.
    The body of `audit_record_change` in each `0006` file (the text between the first 2 `$$` after
    `create or replace function audit_record_change(`), with each run of white space made 1 space,
    is equal to `auditRecordChangeSource()` with the same rule. The 64 hex digits in the query text
    of `audit-triggers.ts` and in the 2 files are equal to
    `auditFunctionDigest(auditRecordChangeSource())`. `auditRecordChangeSource([])` gives another
    digest. `AUDIT_REDACTED_COLUMNS` is exactly `[['candidate_account', 'password_hash']]`. The body
    has no `execute` and no `format(`.
  - `packages/db/test/audit-redaction.test.ts` (a new central database and a new drive database
    with all files, `startWorld()` and `world.drives('drive_a')`):
    - `it('TC-R1-06-10 (a) the check gives 0 problems on the central and on the drive database', ...)`:
      `auditTriggerProblems` gives `[]` on both, and `select * from audit_trigger_problems()` gives
      the same rows. `select prosrc from pg_proc where oid = 'public.audit_record_change()'::regprocedure`
      gives the same text in the 2 databases.
    - `it('TC-R1-06-10 (b) a function without the pair gives the problem redaction_list_changed', ...)`:
      in a transaction that is rolled back, run a test migration text that replaces
      `audit_record_change()` with `auditRecordChangeSource([])`. Both checks give exactly
      `[{ table_name: 'audit_record_change', problem: 'redaction_list_changed' }]`.
    - `it('TC-R1-06-10 (c) the runner stops with audit_trigger_disabled', ...)`: `migrateCentral`
      with a test folder that has all files and the extra file `9301_test_drop_redaction` (the text
      of (b)) rejects with `MigrationError` `audit_trigger_disabled`; the detail contains
      `audit_record_change: redaction_list_changed`. The history has no row of the extra file.
    - `it('TC-R1-06-10 (marker) the trigger writes the marker for the pair and the value for each other column', ...)`:
      a test migration in the drive database makes
      `candidate_account (id int primary key, password_hash text, note text)` and
      `t_redact (id int primary key, password_hash text, note text)`, each with
      `grant select, insert, update, delete ... to prb_app`. As `prb_app` with `inCandidateActor`:
      insert `(1, 'x', 'y')` into each; update `note` of `candidate_account`; update
      `password_hash` to `'z'`; update `password_hash` to null. The `audit_change` rows of
      `candidate_account` have, in order: `new_row.password_hash`
      `{"redacted":true,"changed":true}`; `old_row` and `new_row` `{"redacted":true,"changed":false}`
      with the real `note` values; both `{"redacted":true,"changed":true}`; `old_row` the marker
      with `changed` `true` and `new_row.password_hash` JSON `null`. The row of `t_redact` has
      `new_row.password_hash` `"x"`. No `audit_change` value contains the text `"x"` or `"z"` for
      `candidate_account`.
  - `packages/repo-tests/src/audit-files.test.ts`: change `TC-R1-42-68` so that it compares the
    runner query with the body of `audit_trigger_problems` of the `0006` files, and that the
    common parts of the 2 `0006` files are equal. Add
    `it('TC-R1-06-10 (files) the 0006 files have the same audit text and no dynamic SQL in audit_record_change', ...)`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/db exec vitest run test/audit-redaction.unit.test.ts test/audit-redaction.test.ts
  pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts
  ```

  Expected: the import of `auditRecordChangeSource` fails (no such export), and the files
  `0006_audit_redaction.sql` do not exist.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-10"`

- [ ] **Step 4: Write the code.** The 2 SQL files, the 2 constants, the 2 functions, the new
      query part, the new parameter, the runner flag. Change each test of `packages/db/test` that
      calls `ensureAuditTriggers` with 4 arguments. If a state of `broken-triggers.ts` replaces
      `audit_record_change()`, add the row `redaction_list_changed` to its `problems`.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/db test && pnpm --filter @prb/repo-tests test
  pnpm --filter @prb/audit test && pnpm --filter @prb/summary test
  ```

  Expected: all pass. The audit tests and the summary tests prove that the chain check and the
  jobs still work with the new function.

- [ ] **Step 6: Commit.** `git commit -m "feat(db): audit trigger writes a marker for the columns of the redaction list"`

---

## Task 3: The table `candidate_account`, the function and the login `prb_otp_dir` (`@prb/db`)

**Depends on:** Task 2. **Parallel with:** Tasks 1, 4, 5.

**Files:**

- Create: `packages/db/migrations/central/0007_candidate_account.sql`
- Modify: `packages/db/src/roles.ts`, `packages/db/src/run-cli.ts`
- Modify: `packages/test-world/src/world.ts`, `packages/test-world/src/index.ts`, `packages/test-world/src/seed.ts`
- Create (tests): `packages/db/test/candidate-account.test.ts`
- Modify (tests, the third password of `bootstrapRoles`): `packages/db/test/support/world.ts`, `packages/db/test/roles.test.ts`, `packages/db/test/cli.test.ts`, `packages/db/test/other-server.test.ts`, `packages/db/test/privileges.test.ts`, `packages/audit/test/chain-check-job.test.ts`, `packages/audit/test/daily-copy.test.ts`, `packages/audit/test/link-job.test.ts`, `packages/summary/test/copy.test.ts`, `packages/summary/test/rebuild.test.ts`, `packages/summary/test/statistics.test.ts`, `apps/api/test/no-migration.test.ts`

**Interfaces (exact).** The current signature on `main` is
`bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void>` with
`RolePasswords { PRB_MIGRATOR_PASSWORD: string; PRB_APP_PASSWORD: string }`.

```ts
// packages/db/src/roles.ts
export interface RolePasswords {
  PRB_MIGRATOR_PASSWORD: string;
  PRB_APP_PASSWORD: string;
  PRB_OTP_DIR_PASSWORD: string; // new: the login of the recipient directory of apps/otp
}
export async function bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void>;

// packages/test-world/src/world.ts
export const OTP_DIR_PASSWORD: string; // testPassword('otpdir')
export const OTP_DIR: Login; // { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD }
export interface AuditWorld {
  // ... the fields of main, and:
  otpDirUrl: string; // prb_otp_dir on prb_central
}

// packages/test-world/src/seed.ts
// Inserts 1 row of candidate_account as the superuser, with a test actor (role 'system', reason
// 'test seed'). The password_hash is a random text of the Argon2id form: no password verifies it.
export async function seedCandidateAccount(
  world: AuditWorld,
  input: { mobile: string; email: string; name?: string; dateOfBirth?: string },
): Promise<{ id: string; registrationNo: string }>;
```

`bootstrapRoles` also: `create role prb_otp_dir login` when it does not exist;
`alter role prb_otp_dir login nosuperuser nocreatedb nocreaterole noreplication nobypassrls`; the
password with `set_config('prb.otp_dir_password', $1, true)` and `format('alter role prb_otp_dir password %L', ...)`
in the same transaction as the other 2; `prb_otp_dir` in the list of the membership clean-up;
`grant connect on database prb_central to prb_otp_dir`. `run-cli.ts`: `bootstrapSchema` gets
`PRB_OTP_DIR_PASSWORD: z.string().min(1)`; `collectSecrets` gets `env.PRB_OTP_DIR_PASSWORD` and
`urlPassword(env.OTP_DIRECTORY_DATABASE_URL)`.

The SQL of `0007_candidate_account.sql` (exact names and values):

```sql
create sequence candidate_registration_no_seq as bigint minvalue 1 maxvalue 9999999 no cycle;

create table candidate_account (
  id                  uuid        not null,
  registration_no     text        not null,
  name                text        not null,
  date_of_birth       date        not null,
  mobile              text        not null,
  email               text        not null,
  password_hash       text        not null,
  password_changed_at timestamptz not null,
  created_at          timestamptz not null,
  updated_at          timestamptz not null,
  constraint candidate_account_pkey primary key (id),
  constraint candidate_account_registration_no_key unique (registration_no),
  constraint candidate_account_mobile_key unique (mobile),
  constraint candidate_account_email_key unique (email),
  constraint candidate_account_registration_no_check
    check (registration_no ~ '^WBPRB[0-9]{2}R[0-9]{7}$'),
  constraint candidate_account_mobile_check check (mobile ~ '^[6-9][0-9]{9}$'),
  constraint candidate_account_email_check check (email = lower(email)),
  constraint candidate_account_password_hash_check check (password_hash like '$argon2id$%')
);

revoke all on candidate_account from public, prb_app, prb_read;
grant select, insert, update on candidate_account to prb_app;
grant select (id, registration_no, name, date_of_birth, mobile, email, password_changed_at,
  created_at, updated_at) on candidate_account to prb_read;
revoke all on sequence candidate_registration_no_seq from public, prb_app, prb_read;
grant usage on sequence candidate_registration_no_seq to prb_app;

create function candidate_has_mobile(p_mobile text) returns boolean
  language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select exists (select 1 from public.candidate_account a where a.mobile = p_mobile)
$$;
revoke all on function candidate_has_mobile(text) from public;
grant execute on function candidate_has_mobile(text) to prb_otp_dir;
```

The runner adds the triggers `audit_row` (argument `id`), `audit_truncate` and
`audit_delete_guard`. The file has no `delete from`, no `truncate` and no `update` before an audit
table name (TC-R1-03-81).

- [ ] **Step 1: Write the failing tests** in `packages/db/test/candidate-account.test.ts`.
      `@prb/db` cannot use `withAudit` (plan change P2 of R1-03). "In `withAudit`" of the test
      case is `inCandidateActor` of `packages/db/test/support/actor.ts` here.
  - `it('TC-R1-06-05 the migration makes the table, the keys, the checks, the sequence and the triggers', ...)`:
    a new central database with the files up to `0005` (test folder), then `migrateCentral` with
    all files passes. The columns and their types, the 4 checks, the 3 unique keys and the
    sequence (maximum `9999999`, no cycle) are as above. No column name starts with `aadhaar`. The
    table has the enabled triggers `audit_row` (`tgargs` is `id`), `audit_truncate` and
    `audit_delete_guard`. `audit_trigger_problems()` and `auditTriggerProblems` give 0 rows. As
    `prb_app` with the actor: (a) `mobile` `98765`, (b) `password_hash` `plain-text`, (c) `email`
    `Ananya@example.test` each give SQLSTATE `23514`; (d) 2 valid rows with the same `email`
    `same@example.test`: the first is inserted, the second gives `23505`.
  - `it('TC-R1-06-06 the logins have only the rights that they need', ...)`: with `A1` seeded by
    the migration login. (a) as `prb_app` with the actor, `DELETE FROM candidate_account WHERE id = $1`
    gives `42501`; (b) as `prb_app`, `TRUNCATE candidate_account` gives `42501`; (c) as a member of
    `prb_read`, `SELECT password_hash FROM candidate_account` gives `42501`, and
    `SELECT registration_no, name, email FROM candidate_account` gives 1 row; (d) as
    `prb_migrator` with `prb.actor_role` `system` and no `prb.reason`, a `DELETE` of the row gives
    `42501` with the message `audit_delete_context_missing`. After each step the row is in the
    table. No error text contains `9876500001`, `ananya@example.test` or `ANANYA`.
  - `it('TC-R1-06-06 (directory login) prb_otp_dir can only execute candidate_has_mobile', ...)`:
    `bootstrapRoles` made the login. `has_table_privilege('prb_otp_dir', c.oid, p)` is false for
    each table of schema `public` and each of `SELECT, INSERT, UPDATE, DELETE, TRUNCATE`;
    `has_sequence_privilege` is false for each sequence; `has_function_privilege('prb_otp_dir', p.oid, 'EXECUTE')`
    is true for `candidate_has_mobile(text)` and false for each other function of schema `public`.
    The function has `prosecdef` true and `proconfig` `{search_path=pg_catalog, pg_temp}`. A second
    `bootstrapRoles` with a new `PRB_OTP_DIR_PASSWORD` changes the password (the old one is
    refused with `28P01`).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/db exec vitest run test/candidate-account.test.ts
  ```

  Expected: a type error (`PRB_OTP_DIR_PASSWORD` is not in `RolePasswords`), then
  `relation "candidate_account" does not exist`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-05, TC-R1-06-06"`

- [ ] **Step 4: Write the code.** The migration file, `roles.ts`, `run-cli.ts`, the test world
      (`stateR` gives the third password; `otpDirUrl`; `seedCandidateAccount`). Give the third
      password in each test file of the list above.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/db test && pnpm --filter @prb/test-world test
  pnpm --filter @prb/audit test && pnpm --filter @prb/summary test && pnpm --filter api test
  ```

  Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(db): table candidate_account, candidate_has_mobile and the login prb_otp_dir"`

---

## Task 4: The bot-check package (`@prb/bot-check`)

**Depends on:** nothing. **Parallel with:** Tasks 1, 2, 5.

**Files:**

- Create: `packages/bot-check/package.json` (name `@prb/bot-check`; the fields and scripts of `packages/notify/package.json`; dependencies `@prb/config`, `@prb/notify`, `ioredis`, `zod`; devDependency `@prb/testing`), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`
- Create: `packages/bot-check/src/index.ts`, `config.ts`, `challenge.ts`, `pow.ts`, `fake.ts`, `counters.ts`, `gate.ts`, `solve.ts`
- Create (tests): `packages/bot-check/test/challenge.unit.test.ts`, `packages/bot-check/test/pow.test.ts`, `packages/bot-check/test/fake.test.ts`, `packages/bot-check/test/support/world.ts`, `packages/repo-tests/src/bot-check-source.test.ts`
- Modify: `packages/repo-tests/src/db-boundaries.test.ts` (add `packages/bot-check/src` to the scanned folders)

**Interfaces (exact).** The package uses `ipLimitKey(ip: string): string` and
`windowNumber(now: Date, windowSeconds: number): number` of `@prb/notify`, and `ConfigError` of
`@prb/config`.

```ts
export const BOT_CHECK_ACTIONS = ['otp_request', 'registration'] as const;
export type BotCheckAction = (typeof BOT_CHECK_ACTIONS)[number];
export const DEVICE_COOKIE = '__Host-prb_device';
export const DEVICE_COOKIE_MAX_AGE_SECONDS = 31536000;

export interface BotCheckConfig {
  adapter: 'pow' | 'fake';
  hmacKey: string | null; // null only with the adapter 'fake'
  difficultyBits: number; // BOT_CHECK_DIFFICULTY_BITS, 8 to 28, default 18
  challengeTtlSeconds: number; // BOT_CHECK_CHALLENGE_TTL_SECONDS, 60 to 900, default 300
  ipFree: number; // BOT_CHECK_IP_FREE, 1 to 10000, default 10
  deviceFree: number; // BOT_CHECK_DEVICE_FREE, 1 to 10000, default 5
  windowSeconds: number; // BOT_CHECK_WINDOW_SECONDS, 60 to 86400, default 600
}
// Throws ConfigError with the names in the order above (BOT_CHECK_ADAPTER, BOT_CHECK_HMAC_KEY,
// then the 5 numbers). BOT_CHECK_ADAPTER is required: 'pow' or 'fake'. 'fake' with a NODE_ENV that
// is not 'development' or 'test' gives ['BOT_CHECK_ADAPTER']. With 'pow', BOT_CHECK_HMAC_KEY is
// required and has 32 characters or more.
export function loadBotCheckConfig(env: NodeJS.ProcessEnv): BotCheckConfig;

export interface IssuedChallenge {
  challenge: string; // <payload>.<signature>
  difficultyBits: number;
  expiresInSeconds: number;
}
export interface BotCheckAdapter {
  issue(action: BotCheckAction): IssuedChallenge; // writes nothing to Redis
  // false for each fault. It never throws for a bad form. Redis errors are thrown.
  verify(action: BotCheckAction, solution: unknown): Promise<boolean>;
}
export function createPowAdapter(deps: {
  redis: Redis;
  hmacKey: string;
  difficultyBits: number;
  challengeTtlSeconds: number;
  now?: () => Date;
}): BotCheckAdapter;
// The same challenge form. The signature is 43 characters 'A'. A solution is right when the nonce
// is 'pass'. The one-time mark, the action and the expiry are checked as for 'pow'.
export function createFakeAdapter(deps: {
  redis: Redis;
  difficultyBits: number;
  challengeTtlSeconds: number;
  now?: () => Date;
}): BotCheckAdapter;

export type BotCheckResult =
  | { allowed: true; deviceId: string; newDevice: boolean }
  | { allowed: false; reason: 'required' | 'failed'; deviceId: string; newDevice: boolean };
export interface BotCheckGate {
  issue(action: BotCheckAction): IssuedChallenge;
  // Counts the request for the IP address and for the device, in 1 Lua script. When a counter is
  // above its free limit, the solution must verify. deviceId is the cookie value: a value that is
  // not 43 characters of [A-Za-z0-9_-] (or undefined) gives a new random device ID and newDevice true.
  check(input: {
    action: BotCheckAction;
    ip: string;
    deviceId: string | undefined;
    solution: unknown;
  }): Promise<BotCheckResult>;
}
export function createBotCheckGate(deps: {
  redis: Redis;
  config: BotCheckConfig;
  adapter?: BotCheckAdapter; // default: the adapter of config.adapter
  now?: () => Date;
}): BotCheckGate;

// For tests and development: a nonce (1 to 32 characters of [A-Za-z0-9]) for which SHA-256 of
// `<challenge>:<nonce>` starts with the bits of the challenge payload.
export function solveChallenge(challenge: string): string;
```

Exact rules:

- `payload` is the base64url of the JSON text
  `{"v":1,"id":<uuid v4>,"action":<action>,"exp":<epoch seconds>,"bits":<difficulty>}` (the keys in
  this order). `signature` is the base64url of HMAC-SHA256 with `BOT_CHECK_HMAC_KEY` of the text
  `bot-check:v1:<payload>`. `exp` is the clock in whole seconds plus `challengeTtlSeconds`.
- The order of `verify`: the form (an object with exactly the string fields `challenge` and
  `nonce`; the nonce matches `^[A-Za-z0-9]{1,32}$`; the challenge has 2 parts), the signature
  (`crypto.timingSafeEqual` on buffers of equal length), `v` is `1` and the action is the action
  of the call, `exp` is later than the clock, the solution, then the one-time mark:
  `SET bot:used:<h> 1 NX EX <exp + 60 − clock seconds>`, where `<h>` is the hex HMAC-SHA256 with
  the key of `used:<id>`. A `SET` that gives null means a replay: `false`.
- The counters: `bot:ip:<action>:<h>:<window>` with `<h>` the HMAC of `ip:<ipLimitKey(ip)>`, and
  `bot:dev:<action>:<h>:<window>` with `<h>` the HMAC of `device:<deviceId>`. `<window>` is
  `windowNumber(now, windowSeconds)`. The life of a counter key is `windowSeconds + 60`. With the
  adapter `fake`, the key of the HMAC is the fixed text `bot-check-fake`.
- A solution is checked only when a counter is above its limit. Then no solution gives
  `reason: 'required'`, and a solution that does not verify gives `reason: 'failed'`.

- [ ] **Step 1: Write the failing tests.** The world of `packages/bot-check/test/support/world.ts`
      has an own Redis (`startOwnRedis()`, `FLUSHALL` before each test), a clock at `T0`, and a
      key from `testPassword('bot-hmac')`.
  - `pow.test.ts`:
    - `it('TC-R1-06-31 a right solution verifies and writes 1 mark', ...)`: challenge `X` for
      `otp_request` at `T0` (`bits` 8), `n = solveChallenge(X)`. `verify('otp_request', { challenge: X, nonce: n })`
      at `T0+10` is `true`. Redis has 1 new key `bot:used:*`. Its name does not contain the
      challenge ID. Its TTL is from 349 to 351.
    - `it('TC-R1-06-32 a wrong or bad nonce does not verify and writes no mark', ...)`: (a) a nonce
      `m` with a wrong hash, (b) `''`, (c) 33 characters, (d) `'৫৫'`, (e) no `nonce` key: each
      `false`; Redis has no `bot:used:*` key. With `ipFree` 1 and a second request of the same IP
      address, `gate.check` with each of (a) to (e) gives `{ allowed: false, reason: 'failed' }`,
      and with no solution `reason: 'required'`. (The `428` of the route is in Task 8, inside the
      test of TC-R1-06-36.)
    - `it('TC-R1-06-33 a challenge is refused from its last second on', ...)`: `X1` and `X2` at
      `T0`. `X1` at `T0+299` is `true`. `X2` at `T0+300` is `false`, and no mark for `X2`.
    - `it('TC-R1-06-34 a challenge verifies 1 time only', ...)`: (a) `(X, n)` 2 times: `true`,
      `false`; (b) `(X, n2)` with a second right nonce: `false`; (c) 5 verifies of `(Y, k)` with
      `Promise.all`: exactly 1 `true`.
  - `challenge.unit.test.ts` (a Redis mock is not used: the checks before the mark need no Redis;
    give a Redis client that throws on each call):
    - `it('TC-R1-06-35 a changed challenge does not verify', ...)`: (a) payload with `bits` 1 and
      the old signature; (b) `exp` + 3600; (c) the action `otp_request` in the payload; (d) 1
      character of the signature changed; (e) signed with another key; (f) no signature; (g) the
      unchanged challenge of `registration` for the action `otp_request`. Each is `false` and
      none throws. A spy on `crypto.timingSafeEqual` shows 1 call or more for (d) and (e).
  - `fake.test.ts`:
    `it('TC-R1-06-41 (a) the fake adapter has the same form, passes 1 time and can fail', ...)`:
    the challenge matches `^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$` and its payload has the keys `v`,
    `id`, `action`, `exp`, `bits`; nonce `pass`: `true` then `false`; a new challenge with `fail`:
    `false`.
  - `packages/repo-tests/src/bot-check-source.test.ts`:
    `it('TC-R1-06-41 (b) no outside CAPTCHA service, and only the bot-check package reads BOT_CHECK_HMAC_KEY', ...)`:
    no file of `apps/api/src`, `apps/otp/src` and `packages/bot-check/src` contains `recaptcha`,
    `hcaptcha`, `turnstile`, `captcha.` or `https://` (any case, comments too). No `package.json`
    of `apps/api`, `apps/otp` and `packages/bot-check` has a dependency whose name contains
    `captcha` or `altcha`. The text `BOT_CHECK_HMAC_KEY` is in `packages/bot-check/src/config.ts`
    and in no other file of `apps/*/src` and `packages/*/src`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm install
  pnpm --filter @prb/bot-check test
  pnpm --filter @prb/repo-tests exec vitest run src/bot-check-source.test.ts
  ```

  Expected: the tests of the package fail at the import of `../src/index.js` (no file). The repo
  test fails: the folder `packages/bot-check/src` does not exist.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-31, TC-R1-06-32, TC-R1-06-33, TC-R1-06-34, TC-R1-06-35, TC-R1-06-41"`
      (with `package.json`, the 2 tsconfig files and `vitest.config.ts` of the new package).

- [ ] **Step 4: Write the code.** The files of the list. `loadBotCheckConfig` is part of this
      task (Task 6 tests its ranges). 1 Lua script for the 2 counters (`INCR` both, `EXPIRE` when
      the value is 1, return the 2 values).

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/bot-check test && pnpm --filter @prb/repo-tests test
  pnpm --filter @prb/bot-check lint && pnpm --filter @prb/bot-check typecheck
  ```

  Expected: all pass, line coverage 80 % or more.

- [ ] **Step 6: Commit.** `git commit -m "feat(bot-check): proof-of-work challenge, fake adapter and the counters"`

---

## Task 5: Account rules and the Argon2id hash (`@prb/accounts`, part 1)

**Depends on:** nothing. **Parallel with:** Tasks 1, 2, 4.

**Files:**

- Create: `packages/accounts/package.json` (name `@prb/accounts`; the fields and scripts of `packages/notify/package.json`; dependencies `@prb/audit`, `@prb/notify`, `kysely`; devDependencies `@prb/db`, `@prb/test-world`, `@prb/testing`, `pg`, `@types/pg`), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`
- Create: `packages/accounts/src/index.ts`, `errors.ts`, `rules/name.ts`, `rules/date-of-birth.ts`, `rules/password.ts`, `rules/login.ts`, `registration-number.ts`, `password-hash.ts`
- Create (tests): `packages/accounts/test/name.unit.test.ts`, `date-of-birth.unit.test.ts`, `password-rules.unit.test.ts`, `password-hash.unit.test.ts`
- Modify: `package.json` of the repository root (`engines.node` `>=24.7.0`), `packages/repo-tests/src/db-boundaries.test.ts` (add `packages/accounts/src` to the scanned folders)

**Interfaces (exact).** The package uses `normalizeRecipient(channel: Channel, value: unknown): string`
of `@prb/notify` and `istDay(at: Date): string` of `@prb/audit`.

```ts
export type AccountRuleCode =
  | 'invalid_name'
  | 'invalid_date_of_birth'
  | 'invalid_login'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data';
// The message is the code. It never holds a value of the caller.
export class AccountRuleError extends Error {
  readonly code: AccountRuleCode;
  constructor(code: AccountRuleCode);
}

// The stored form of a name. Throws AccountRuleError('invalid_name').
export function normalizeName(value: unknown): string;
// The date as YYYY-MM-DD. now is the service clock. Throws AccountRuleError('invalid_date_of_birth').
export function checkDateOfBirth(value: unknown, now: Date): string;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
// The NFC form. Throws 'password_too_short' (fewer than 10 code points) or 'password_too_long'
// (more than 128).
export function normalizePassword(value: unknown): string;
// password is the NFC form. Throws AccountRuleError('password_personal_data').
export function checkPasswordRules(
  password: string,
  person: { name: string; mobile: string; dateOfBirth: string },
): void;

export type LoginId =
  | { kind: 'mobile'; mobile: string } // the 10 digits
  | { kind: 'registration_no'; registrationNo: string }; // capital letters
// Throws AccountRuleError('invalid_login').
export function parseLogin(value: unknown): LoginId;
// The text of a login for a key or a mask: the 10 digits or the registration number.
export function loginText(login: LoginId): string;

export const REGISTRATION_NO_PATTERN: RegExp; // /^WBPRB[0-9]{2}R[0-9]{7}$/
// 'WBPRB' + the last 2 digits of the IST year of now + 'R' + the sequence value with 7 digits.
// Throws RangeError when sequence is not a whole number from 1 to 9999999.
export function registrationNumber(now: Date, sequence: number): string;

export interface Argon2Params {
  memoryKib: number; // 19456
  timeCost: number; // 2
  parallelism: number; // 1
}
// '$argon2id$v=19$m=<m>,t=<t>,p=<p>$<salt>$<hash>': a new random salt of 16 bytes and a hash of 32
// bytes, each as standard base64 without '='.
export function hashPassword(password: string, params: Argon2Params): Promise<string>;
// false for a wrong password and for each stored text that is not a full Argon2id text of this
// form. It never throws for a bad stored text, and no error holds the text.
export function verifyPassword(stored: string, password: string): Promise<boolean>;
// true when the stored m or t is lower than params, or the stored p is not params.parallelism.
export function needsRehash(stored: string, params: Argon2Params): boolean;
```

Exact rules:

- **Name (owner answer Q7).** Refuse a value that is not a string. Trim the U+0020 spaces at the
  2 ends. Make each run of U+0020 1 space. Normalize to NFC. 1 to 100 code points. The name is a
  Latin name (letters `A-Z` and `a-z`; stored in capital letters) or a Bengali name (code points
  U+0980 to U+09FF without the digits U+09E6 to U+09EF; stored as given), never both. Also
  allowed: the space, `.`, `'`, `-`, and in a Bengali name U+200C and U+200D. 1 letter or more.
  Each other code point (a digit, a tab, a control or format character) refuses the name.
- **Date of birth (owner answer Q7).** The text matches `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` and is a
  real day. From `1900-01-01` to the IST day that is 14 years before `istDay(now)` (the same month
  and day 14 years before; for 29 February of a year whose target year has no such day, 28
  February).
- **Password rules (owner answer Q8).** `p` is the password in lower case with only the code
  points of the Unicode classes `\p{L}` and `\p{N}`. Refuse when `p` contains: the name in lower
  case with only `\p{L}` (only when this text has 3 code points or more, planner decision P9), the
  10 digits of the mobile number, or the date of birth as `DDMMYYYY`, `YYYYMMDD` or `DDMMYY`.
- **Login text.** A mobile number in a form that `normalizeRecipient('sms', value)` accepts, or a
  text that matches `REGISTRATION_NO_PATTERN` after the ASCII letters are made capital letters. A
  value of more than 30 characters is refused before any other work.
- **Hash.** `crypto.argon2('argon2id', { message, nonce, parallelism, tagLength: 32, memory, passes }, callback)`
  of `node:crypto`. `memory` is in KiB. Confirm the names of the parameters in the Node.js
  documentation of the installed version (`node -p process.version`); the function needs Node.js
  24.7.0 or later. The compare of the hash uses `crypto.timingSafeEqual`.

- [ ] **Step 1: Write the failing tests.**
  - `name.unit.test.ts`: `it('TC-R1-06-24 the name rules', ...)`: (a) `A` → `A`; (b) 100 Latin
    letters → the same in capital letters; (c) 101 letters, (d) `''`, (e) 3 spaces, (i) `Ananya2`,
    (j) `Ananya` + U+202E + `Mondal`, (k) `Ananya অনন্যা`, (l) `Robert'); DROP TABLE candidate_account;--`
    each throw `AccountRuleError` with the code `invalid_name`, and the message is exactly
    `invalid_name`; (f) ` ananya   mondal` → `ANANYA MONDAL`; (g) `Sk. Rahaman` → `SK. RAHAMAN`;
    (h) `D'Souza-Roy` → `D'SOUZA-ROY`. Also: `B1d` (NFD) gives the bytes of `B1` (NFC); a Bengali
    name with U+200D keeps U+200D; a Bengali name of 100 code points is accepted and of 101 is
    refused.
  - `date-of-birth.unit.test.ts`: `it('TC-R1-06-27 the date of birth rules', ...)`: at `T0`:
    (a) `2004-02-29`, (c) `1900-01-01`, (e) `2012-12-08` are accepted; (b) `2003-02-29`,
    (d) `1899-12-31`, (f) `2012-12-09`, (g) `2027-01-01`, (h) `14-08-2003`, (i) `২০০৩-০৮-১৪`,
    (j) `''` throw `invalid_date_of_birth`. `2012-12-09` is refused at `2026-12-08T18:29:59Z` and
    accepted at `2026-12-08T18:30:00Z`.
  - `password-rules.unit.test.ts`:
    - `it('TC-R1-06-44 the length of a password', ...)`: (a) `Kx7#mPq2z` → `password_too_short`;
      (b) `Kx7#mPq2zW` accepted; (c) 128 characters accepted; (d) 129 → `password_too_long`;
      (e) `''` → `password_too_short`; (f) `কখগঘঙচছজঝঞ` accepted; (g) a text of 10 code points in
      NFD that is 9 in NFC → `password_too_short`.
    - `it('TC-R1-06-45 a password must not hold the name, the mobile number or the date of birth', ...)`:
      with `ANANYA MONDAL`, `9876500001`, `2003-08-14`: (a) `ananyamondal`, (b) `Ananya Mondal!!`,
      (c) `xxANANYAMONDALxx`, (d) `pass9876500001`, (e) `Kantha14082003`, (f) `Kantha2003-08-14`,
      (g) `Kantha14/08/2003`, (h) `Kantha20030814`, (i) `Kantha140803` → `password_personal_data`;
      (j) `Ananya-Kantha-77` accepted; with `B1`: (k) `অনন্যামণ্ডল2026` and (l) `অনন্যা মণ্ডল ২০২৬`
      in NFD (after `normalizePassword`) → `password_personal_data`. Also (P9): with the name `A`,
      the password `Kantha-banana-77` is accepted.
  - `password-hash.unit.test.ts`:
    `it('TC-R1-06-42 the hash is Argon2id of node:crypto with a new salt', ...)`: 2 hashes of `P1`
    with `{ memoryKib: 19456, timeCost: 2, parallelism: 1 }` each match
    `^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$` and differ.
    `verifyPassword(first, P1)` is `true`; with `P2` it is `false`. `typeof crypto.argon2` is
    `'function'`. `packages/accounts/package.json` has no dependency `argon2`, `@node-rs/argon2`,
    `bcrypt` or `bcryptjs`, and `pnpm-lock.yaml` has none of these names as a key of the importer
    `packages/accounts`. Also: `needsRehash` of a hash with `t=1` is `true` for the defaults and
    `false` for a hash with the defaults; `verifyPassword` of the texts
    `$argon2id$v=19$m=19456,t=2,p=1$`, `$argon2i$v=19$m=19456,t=2,p=1$AAAA$AAAA` and `plain` is
    `false` and does not throw.
  - Also in `name.unit.test.ts`: `it('TC-R1-06-24 (login and number) the login text and the registration number', ...)`:
    `parseLogin('+91 98765 00001')` → `{ kind: 'mobile', mobile: '9876500001' }`;
    `parseLogin('wbprb26r0000001')` → the capital form; `''`, `ananya@example.test`,
    `' OR '1'='1`, `৯৮৭৬৫০০০০১` throw `invalid_login`. `registrationNumber(new Date('2026-12-31T18:29:59Z'), 1)`
    is `WBPRB26R0000001`; at `18:30:00Z` it is `WBPRB27R0000001`; sequence `9999999` gives
    `...R9999999`; `10000000` throws.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm install
  pnpm --filter @prb/accounts test
  ```

  Expected: each test file fails at the import of `../src/index.js` (no file).

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-24, TC-R1-06-27, TC-R1-06-42, TC-R1-06-44, TC-R1-06-45"`

- [ ] **Step 4: Write the code.** The files of the list. No log call in the package.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/accounts test && pnpm --filter @prb/accounts lint && pnpm --filter @prb/accounts typecheck
  pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass, line coverage 80 % or more.

- [ ] **Step 6: Commit.** `git commit -m "feat(accounts): name, date, password and login rules, Argon2id hash"`

---

## Task 6: Settings of the candidate group and of the OTP service; the documents of the settings

**Depends on:** Tasks 1, 3, 4. **Parallel with:** Task 7.

**Files:**

- Modify: `apps/api/src/config.ts`, `apps/api/package.json` (dependencies `@prb/notify`, `@prb/bot-check`, `@prb/accounts`, `zod`), `apps/otp/src/config.ts`, `apps/otp/package.json` (dependency `@prb/bot-check`)
- Create: `packages/testing/src/account-env.ts`; modify `packages/testing/src/index.ts`
- Create (tests): `apps/api/test/config.test.ts`, `packages/bot-check/test/config.unit.test.ts`, `packages/testing/src/account-env.test.ts`
- Modify (tests): `apps/otp/test/config.test.ts`, `apps/otp/test/helpers.ts`, `apps/api/test/helpers.ts`, `apps/api/test/timing/main.test.ts`, `apps/otp/test/timing/main.test.ts`, `apps/api/test/no-otp.test.ts` (TC-R1-05-75: the package and the settings), `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/src/images-api.test.ts`, `packages/repo-tests/src/images-otp.test.ts`, `packages/repo-tests/src/notify-boundaries.test.ts`
- Modify (docs): `.env.example`, `README.md` ("Settings", the settings table of "OTP and notifications", a new section "Candidate accounts" with its settings table)

**Interfaces (exact).** The current signatures on `main` are
`loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig` with `type ApiConfig = AppConfig`, and
`loadOtpAppConfig(env: NodeJS.ProcessEnv): OtpAppConfig`. `loadOtpConfig(env): OtpConfig` is of
`@prb/notify`, `loadBotCheckConfig(env): BotCheckConfig` of Task 4, `Argon2Params` of Task 5.

```ts
// apps/api/src/config.ts
export interface CandidateConfig {
  otp: OtpConfig;
  botCheck: BotCheckConfig;
  sessionHmacKey: string; // SESSION_HMAC_KEY, required, 32 characters or more
  sessionIdleSeconds: number; // SESSION_IDLE_SECONDS, 300 to 7200, default 1800
  sessionAbsoluteSeconds: number; // SESSION_ABSOLUTE_SECONDS, 3600 to 86400, default 28800
  loginMaxFailures: number; // LOGIN_MAX_FAILURES, 3 to 10, default 5
  loginLockSeconds: number; // LOGIN_LOCK_SECONDS, 60 to 3600, default 900
  loginFailureWindowSeconds: number; // LOGIN_FAILURE_WINDOW_SECONDS, 60 to 86400, default 900
  registrationDraftTtlSeconds: number; // REGISTRATION_DRAFT_TTL_SECONDS, 600 to 3600, default 1800
  argon2: Argon2Params; // ARGON2_MEMORY_KIB 19456 to 1048576 (default 19456), ARGON2_TIME_COST 2 to 10
  //                       (default 2), ARGON2_PARALLELISM 1 to 8 (default 1)
  portalOrigin: string; // PORTAL_ORIGIN, required (planner decision P7)
}
// candidate is null in the admin group. The admin group reads none of these settings.
export type ApiConfig = AppConfig & { candidate: CandidateConfig | null };
// 1 ConfigError with the names of all bad settings: the settings of loadConfig, then the settings
// above in this order, then the names of loadOtpConfig, then the names of loadBotCheckConfig.
export function loadApiConfig(env: NodeJS.ProcessEnv): ApiConfig;

// apps/otp/src/config.ts — 2 new fields
export interface OtpAppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  redisUrl: string;
  directoryDatabaseUrl: string; // OTP_DIRECTORY_DATABASE_URL, required, postgres: or postgresql:
  logLevel: LogLevel;
  trustProxyHops: number;
  otp: OtpConfig;
  botCheck: BotCheckConfig;
}
// The names of a ConfigError in this order: NODE_ENV, OTP_PORT, REDIS_URL,
// OTP_DIRECTORY_DATABASE_URL, LOG_LEVEL, TRUST_PROXY_HOPS, the names of loadOtpConfig, the names of
// loadBotCheckConfig.
export function loadOtpAppConfig(env: NodeJS.ProcessEnv): OtpAppConfig;

// packages/testing/src/account-env.ts
export interface AccountTestEnv {
  SESSION_HMAC_KEY: string; // testPassword('session-hmac'), 32 characters or more
  BOT_CHECK_ADAPTER: 'pow';
  BOT_CHECK_HMAC_KEY: string; // testPassword('bot-check-hmac'), 32 characters or more
  BOT_CHECK_DIFFICULTY_BITS: '8';
  BOT_CHECK_IP_FREE: '1000';
  BOT_CHECK_DEVICE_FREE: '1000';
  PORTAL_ORIGIN: 'https://portal.prb.example.test';
  OTP_TTL_SECONDS: '600';
}
export function accountTestEnv(): AccountTestEnv;
```

`testConfig` of `apps/api/test/helpers.ts` gets `candidate: null` in this task (Task 9 gives the
candidate group its settings). `testConfig` of `apps/otp/test/helpers.ts` gets
`directoryDatabaseUrl` (a parameter with a default URL that no test connects to) and
`botCheck: loadBotCheckConfig({ NODE_ENV: 'test', ...accountTestEnv() })`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/config.test.ts` and `apps/otp/test/config.test.ts`:
    - `it('TC-R1-06-03 (a) S1 loads with the defaults', ...)`: each default of the interfaces
      above. The admin group with only the R1-01 settings loads, and `candidate` is `null`.
    - `it.each(NUMERIC)('TC-R1-06-03 (b) the range of %s', ...)`: for each numeric setting (9 of
      the candidate group, 5 of the bot check): the lowest and the highest value load; 1 below and
      1 above give `ConfigError` with `variables` equal to `[name]`. In `O`, the same for the 5
      bot-check settings.
    - `it('TC-R1-06-03 (c) SESSION_HMAC_KEY needs 32 characters', ...)`: 31 gives
      `['SESSION_HMAC_KEY']`; 32 loads.
    - `it('TC-R1-06-03 (d) pow needs BOT_CHECK_HMAC_KEY', ...)`: `['BOT_CHECK_HMAC_KEY']`, in `C`
      and in `O`.
    - `it('TC-R1-06-03 (e) O needs OTP_DIRECTORY_DATABASE_URL', ...)`:
      `['OTP_DIRECTORY_DATABASE_URL']`.
    - In each of (b) to (e): the message, `String(error)` and `JSON.stringify(error)` do not
      contain a value of the environment.
    - `it('TC-R1-06-03 (names) no setting starts with AADHAAR', ...)`: the texts of
      `apps/api/src/config.ts`, `apps/otp/src/config.ts`, `packages/bot-check/src/config.ts` and
      `packages/notify/src/config.ts` do not contain `AADHAAR`.
    - `it('TC-R1-06-04 the fake adapter is refused when NODE_ENV is production', ...)`: `S1` with
      `BOT_CHECK_ADAPTER=fake`: `production` gives `['BOT_CHECK_ADAPTER']` in `C` and in `O`;
      `development` and `test` load.
  - `packages/bot-check/test/config.unit.test.ts`: `it('TC-R1-06-03 (bot check) the settings of the bot check', ...)`:
    the defaults `18`, `300`, `10`, `5`, `600`; no adapter gives `['BOT_CHECK_ADAPTER']`.
  - `apps/api/test/timing/main.test.ts` and `apps/otp/test/timing/main.test.ts`:
    `it('TC-R1-06-03 (main) main.js stops with exit code 1 and writes only the names', ...)`: the
    process with `S1` and `SESSION_HMAC_KEY` of 31 characters (API), and with no
    `OTP_DIRECTORY_DATABASE_URL` (OTP service), ends with code 1; `stderr` is exactly
    `Invalid or missing settings: <name>\n`; `stdout` is empty.
  - `packages/repo-tests/src/env-example.test.ts`:
    `it('TC-R1-06-04 (.env.example and README) each new setting is there with a fake value or its default', ...)`:
    `loadApiConfig(parseEnv(text))` and `loadOtpAppConfig(parseEnv(text))` load. The file has
    `SESSION_HMAC_KEY`, `BOT_CHECK_HMAC_KEY` (each starts with `fake-dev-`, 32 characters or more,
    and `git grep -l -F` finds the value only in `.env.example`), `BOT_CHECK_ADAPTER=pow`,
    `PORTAL_ORIGIN`, `OTP_DIRECTORY_DATABASE_URL`, `PRB_OTP_DIR_PASSWORD`, and a comment line with
    the default for each numeric setting (`# SESSION_IDLE_SECONDS=1800` and so on, 14 lines).
    `README.md` contains each of the 20 new setting names, the text of its range and default, and
    the text `Default 600` in the row of `OTP_TTL_SECONDS`.
  - Change the R1-05 tests in the same step (see "R1-05 tests that change", rows of Task 6).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm install
  pnpm --filter api exec vitest run test/config.test.ts
  pnpm --filter otp exec vitest run test/config.test.ts
  pnpm --filter @prb/repo-tests exec vitest run src/env-example.test.ts
  ```

  Expected: `config.candidate` is `undefined`; `loadOtpAppConfig` loads without
  `OTP_DIRECTORY_DATABASE_URL`; `.env.example` has no `SESSION_HMAC_KEY`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-03, TC-R1-06-04"`

- [ ] **Step 4: Write the code and the documents.**
  - The 2 loaders and `accountTestEnv`.
  - `.env.example`: a block "Candidate accounts (R1-06)" with `SESSION_HMAC_KEY`,
    `BOT_CHECK_ADAPTER=pow`, `BOT_CHECK_HMAC_KEY`, `PORTAL_ORIGIN` (the development origin of
    `apps/portal`; read its port in `apps/portal/package.json`),
    `OTP_DIRECTORY_DATABASE_URL=postgres://prb_otp_dir:prb_otp_dir_dev_only@127.0.0.1:5432/prb_central`,
    `PRB_OTP_DIR_PASSWORD=prb_otp_dir_dev_only`, and the 14 comment lines.
  - `README.md`: the new rows; the role `prb_otp_dir` in "Run locally" step 3; the sentence that
    the OTP service and the candidate group must have the same `REDIS_URL`, `OTP_HMAC_KEY`,
    `NOTIFY_JOB_KEY` and `BOT_CHECK_HMAC_KEY`; the sentence that this Redis must have the policy
    `noeviction` (it holds the OTP state, the sessions, the drafts, the locks and the bot-check
    marks); "Database operations (runbook)": run `cli bootstrap` with `PRB_OTP_DIR_PASSWORD`
    before `cli migrate` of this release.
  - `images-api.test.ts` and `images-otp.test.ts`: give the containers the new required settings
    (`accountTestEnv()`, `notifyTestEnv()`, a directory URL).

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter api test && pnpm --filter otp test && pnpm --filter @prb/bot-check test
  pnpm --filter @prb/testing test && pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(config): settings of the candidate accounts, the bot check and the directory login"`

---

## Task 7: The account store and the recipient directory (`@prb/accounts`, part 2)

**Depends on:** Tasks 3, 5. **Parallel with:** Task 6.

**Files:**

- Create: `packages/accounts/src/store.ts`, `packages/accounts/src/directory.ts`; modify `packages/accounts/src/index.ts`
- Create (tests): `packages/accounts/test/store.test.ts`, `packages/accounts/test/directory.test.ts`, `packages/accounts/test/support/world.ts`, `packages/repo-tests/src/accounts-boundaries.test.ts`

**Interfaces (exact).** The package uses, as they are on `main`:
`withAudit<DB, T>(db: Kysely<DB>, context: AuditContext, fn: (trx: Transaction<DB>) => Promise<T>, options?: WithAuditOptions<T>): Promise<T>`
(only in the tests of this package and in the callers of `apps/api`),
`openDatabase<T>(target: ConnectionTarget, poolMax: number): Kysely<T>` and
`parseConnectionUrl(url: string): ConnectionTarget` of `@prb/audit`, and
`RecipientDirectory { hasAccount(input: { channel: Channel; recipient: string }): Promise<boolean> }`
of `@prb/notify`.

```ts
// packages/accounts/src/store.ts
export interface CandidateAccount {
  id: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  mobile: string;
  email: string;
  passwordHash: string;
  passwordChangedAt: Date;
}
// A unique key refused the write (SQLSTATE 23505 of the key of mobile or of email). The message is
// 'account_conflict'. It holds no value.
export class AccountConflictError extends Error {
  readonly field: 'mobile' | 'email';
}
type Db = Kysely<unknown> | Transaction<unknown>;

export function findAccountById(db: Db, id: string): Promise<CandidateAccount | undefined>;
export function findAccountByLogin(db: Db, login: LoginId): Promise<CandidateAccount | undefined>;
export function accountHasMobile(db: Db, mobile: string): Promise<boolean>;
export function accountHasEmail(db: Db, email: string): Promise<boolean>;
// Call it inside withAudit. id is a new random UUID. The registration number comes from
// nextval('public.candidate_registration_no_seq') and registrationNumber(now, value).
// created_at, updated_at and password_changed_at are now. Throws AccountConflictError.
export function insertAccount(
  trx: Transaction<unknown>,
  input: {
    name: string;
    dateOfBirth: string;
    mobile: string;
    email: string;
    passwordHash: string;
    now: Date;
  },
): Promise<CandidateAccount>;
// Call it inside withAudit. Changes the row only when each given expected value is the stored
// value. Returns true when 1 row changed.
export function updatePasswordHash(
  trx: Transaction<unknown>,
  input: {
    id: string;
    passwordHash: string;
    now: Date;
    expected: { mobile?: string; passwordHash?: string };
    setChangedAt: boolean;
  },
): Promise<boolean>;
// Call it inside withAudit. Changes mobile or email from oldValue to newValue. Returns true when 1
// row changed. Throws AccountConflictError.
export function updateContact(
  trx: Transaction<unknown>,
  input: { id: string; channel: Channel; oldValue: string; newValue: string; now: Date },
): Promise<boolean>;

// packages/accounts/src/directory.ts
// For apps/otp: the login prb_otp_dir. sms: select public.candidate_has_mobile($1). email: false,
// with no database call (the password reset uses only the mobile number).
export function createAccountRecipientDirectory(options: {
  url: string;
  poolMax?: number; // default 5
}): RecipientDirectory & { close(): Promise<void> };
// For the candidate group: the login prb_app reads candidate_account. email: false.
export function createStoreRecipientDirectory(db: Kysely<unknown>): RecipientDirectory;
```

Each statement uses the Kysely `sql` tag with parameters. `setChangedAt` is false only for a
rehash. `updated_at` always changes.

- [ ] **Step 1: Write the failing tests.** The world of `packages/accounts/test/support/world.ts`
      is `startAuditWorld()` with `stateA()`, a Kysely of `prb_app` (`world.appDb('prb_central')`)
      and the context `{ actorId: null, actorRole: 'anonymous', action: 'account.register', objectType: 'candidate_account', ip: '203.0.113.7' }`.
  - `store.test.ts`:
    - `it('TC-R1-06-09 the audit rows have the marker for password_hash and the values of the other columns', ...)`:
      `A1` is in the table. (a) `insertAccount` for `9876500003` in `withAudit`: the `INSERT` row
      of `audit_change` has `new_row.password_hash` `{"redacted":true,"changed":true}` and the
      real `name`, `mobile`, `email` and `registration_no`. (b) `updateContact` of `A1` (`email`
      to `ananya.m@example.test`) in `withAudit`: the `UPDATE` row has the old and the new `email`
      as values, and `password_hash` `{"redacted":true,"changed":false}` in `old_row` and
      `new_row`. (c) a test migration makes `t_redact (id int primary key, password_hash text, note text)`
      with rights for `prb_app`; an insert of `(1, 'x', 'y')` in `withAudit` gives
      `new_row.password_hash` `"x"`. No value of `audit_change` and `audit_event` contains
      `$argon2id$`.
    - `it('TC-R1-06-09 (store) the store functions', ...)`: `findAccountByLogin` with the mobile
      number and with the registration number gives `A1`; an unknown login gives `undefined`; a
      second `insertAccount` with the mobile of `A1` throws `AccountConflictError` with `field`
      `mobile`, and with the e-mail of `A1` `field` `email`; the error message does not contain
      the value; `updatePasswordHash` with a wrong `expected.mobile` gives `false` and changes
      nothing; 2 inserts give the numbers `...0000001` and `...0000002`.
  - `directory.test.ts`:
    - `it('TC-R1-06-67 the directory of apps/otp answers only for a mobile number', ...)`: with
      `createAccountRecipientDirectory({ url: world.otpDirUrl })`: (a) `sms`, `9876500001` →
      `true`; (b) `sms`, `9876500003` → `false`; (c) `email`, `ananya@example.test` → `false`, and
      `pg_stat_activity` shows no new query of `prb_otp_dir` (or a spy on the pool counts 0
      calls); (d) after `updateContact` of `A1` to `9876500004`: `9876500001` → `false`;
      (e) `9876500004` → `true`. As `prb_otp_dir`: (f) `SELECT mobile FROM candidate_account` →
      `42501`; (g) `SELECT candidate_has_mobile('9876500001')` → `true` (before the change);
      (h) `SELECT candidate_has_mobile($1)` with `' OR '1'='1` → `false`; (i) an `INSERT` into
      `candidate_account` → `42501`.
  - `packages/repo-tests/src/accounts-boundaries.test.ts`:
    `it('TC-R1-06-67 (boundary) only packages/accounts/src has SQL for candidate_account', ...)`:
    of the `.ts` files of `apps/*/src` and `packages/*/src`, the text `candidate_account` is only
    in files of `packages/accounts/src` and in `packages/db/src/audit-triggers.ts` (the redaction
    list). The text `candidate_has_mobile` is only in `packages/accounts/src/directory.ts`. No
    file of `packages/accounts/src` has `sql.raw`, `sql.lit`, `sql.id`, `sql.ref`, `sql.table` or
    `.unsafe(`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/accounts exec vitest run test/store.test.ts test/directory.test.ts
  pnpm --filter @prb/repo-tests exec vitest run src/accounts-boundaries.test.ts
  ```

  Expected: `insertAccount` and `createAccountRecipientDirectory` are not exported. The repo test
  fails: `packages/accounts/src/directory.ts` does not exist.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-09, TC-R1-06-67"`

- [ ] **Step 4: Write the code.** `store.ts` and `directory.ts`. Read the constraint name of a
      `23505` error (`candidate_account_mobile_key`, `candidate_account_email_key`); throw each
      other error as it is.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/accounts test && pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(accounts): account store and recipient directory"`

---

## Task 8: Bot check and the real directory in the OTP service (`apps/otp`), and the HTTP parts

**Depends on:** Tasks 4, 6, 7.

**Files:**

- Modify: `packages/http/src/error.filter.ts`, `packages/http/src/index.ts`; create `packages/http/src/cookies.ts`
- Modify: `apps/otp/src/otp/otp.runtime.ts`, `apps/otp/src/otp/otp.controller.ts`, `apps/otp/src/otp/otp.dto.ts`, `apps/otp/src/otp/otp.module.ts`, `apps/otp/src/app.factory.ts`; create `apps/otp/src/otp/bot-check.controller.ts`
- Modify: `apps/otp/package.json` (dependency `@prb/accounts`; devDependencies `@prb/audit` is NOT added; the entry `exports` below), `apps/otp/tsconfig.build.json` (`"declaration": true`)
- Create (tests): `apps/otp/test/bot-check.test.ts`, `apps/otp/test/otp-directory.test.ts`
- Modify (tests): `apps/otp/test/otp-world.ts`, `packages/http/test/http.test.ts`, `apps/otp/test/otp-request.test.ts`, `apps/otp/test/otp-routes.test.ts`, `apps/otp/test/otp-review-focus.test.ts`, `apps/otp/test/timing/otp-enumeration-timing.test.ts`

**Interfaces (exact).** The current signatures on `main`:
`CodedHttpException(status: number, code: HttpErrorCode, options?: { retryAfterSeconds?: number })`,
`createApp(config: OtpAppConfig, options?: CreateAppOptions): Promise<NestExpressApplication>`,
`clientIpOf(req: Request): string`, `OtpAppOptions { now?; directory?; templates?; queuePrefix? }`.

```ts
// packages/http/src/error.filter.ts
export type HttpErrorCode =
  | 'too_many_requests'
  | 'otp_invalid'
  | 'bot_check_required' // 428
  | 'verification_invalid' // 422
  | 'registration_expired' // 422
  | 'registration_incomplete' // 422
  | 'account_exists' // 409
  | 'password_too_short' // 422
  | 'password_too_long' // 422
  | 'password_personal_data' // 422
  | 'current_password_wrong'; // 422

// packages/http/src/cookies.ts
// The value of the first cookie with the name in a Cookie header, or undefined.
export function cookieValue(header: string | undefined, name: string): string | undefined;
// '<name>=<value>; Path=/; HttpOnly; Secure; SameSite=Strict', and '; Max-Age=<n>' when given.
export function cookieText(
  name: string,
  value: string,
  options?: { maxAgeSeconds?: number },
): string;

// apps/otp/src/otp/otp.runtime.ts
export interface OtpAppOptions {
  now?: () => Date;
  directory?: RecipientDirectory; // default createAccountRecipientDirectory({ url: runtime.directoryDatabaseUrl })
  templates?: TemplateRegistry;
  queuePrefix?: string;
}
export interface OtpRuntime {
  config: OtpConfig;
  botCheck: BotCheckConfig;
  redisUrl: string;
  directoryDatabaseUrl: string;
  options: OtpAppOptions;
}
// OtpRuntimeService gets the field: readonly botCheck: BotCheckGate;

// apps/otp/src/otp/otp.dto.ts
export class BotCheckChallengeDto {
  @IsIn(BOT_CHECK_ACTIONS) action!: BotCheckAction;
}
export class OtpRequestDto {
  // ... purpose, channel, recipient as on main, and:
  @IsOptional() @IsObject() botCheck?: unknown; // the form is checked by the adapter (428, not 400)
}
```

`apps/otp/package.json` gets the entry for the tests of `apps/api` (planner decision P4):

```json
"exports": { "./app": { "types": "./dist/app.factory.d.ts", "default": "./dist/app.factory.js" } }
```

Exact rules of the routes:

- `POST /candidate/v1/bot-check/challenge` (public), body `{ "action": "otp_request" | "registration" }`,
  answer `200` `{ "challenge", "difficultyBits", "expiresInSeconds" }`. Another action or no
  action gives `400`. The route writes nothing to Redis.
- `POST /candidate/v1/otp/request`: after the body is valid and `clientIpOf(req)` gave the
  address, call `botCheck.check({ action: 'otp_request', ip, deviceId: cookieValue(req.headers.cookie, DEVICE_COOKIE), solution: body.botCheck })`.
  When `newDevice` is true, set the header `Set-Cookie` to
  `cookieText(DEVICE_COOKIE, deviceId, { maxAgeSeconds: DEVICE_COOKIE_MAX_AGE_SECONDS })`, also on
  a refused request. When `allowed` is false: 1 log line (`event` `bot_check_required` or
  `bot_check_failed`, `action`, `ip`, `requestId`) and `throw new CodedHttpException(428, 'bot_check_required')`.
  The check is before `requestOtp`, so a refused request changes no OTP state and no R1-05
  counter.
- `POST /candidate/v1/otp/verify` has no bot check.
- The directory: when `options.directory` is not given, the service makes
  `createAccountRecipientDirectory({ url })` and closes it in `onModuleDestroy`. A directory
  error goes the existing way: `500` `internal_error` and the log line `otp_request_failed`.

- [ ] **Step 1: Write the failing tests.** `apps/otp/test/otp-world.ts` gets: the option
      `postgres: true` gives `world.otpDirUrl` and `seedCandidateAccount` of `@prb/test-world`;
      `candidate(changes)` takes `directory: 'real' | 'D'` (default `'D'`, the fixed directory of
      R1-05) and the bot-check settings of `accountTestEnv()`; `post` takes an optional cookie.
  - `packages/http/test/http.test.ts`:
    `it('TC-R1-06-36 (unit) the filter writes each new code, and the cookie helpers', ...)`: for
    each new code, a `CodedHttpException` gives the status and the body `{ error: code, requestId }`.
    `cookieValue('a=1; __Host-prb_device=xyz', '__Host-prb_device')` is `xyz`; `undefined` header gives
    `undefined`. `cookieText('__Host-prb_session', 't')` is
    `__Host-prb_session=t; Path=/; HttpOnly; Secure; SameSite=Strict`; with `maxAgeSeconds: 0` it ends
    with `; Max-Age=0`.
  - `apps/otp/test/bot-check.test.ts`:
    - `it('TC-R1-06-30 the challenge route gives a signed challenge and writes nothing to Redis', ...)`:
      with `BOT_CHECK_DIFFICULTY_BITS=18`: 2 answers `200` with `difficultyBits` `18` and
      `expiresInSeconds` `300`; the payload decodes to
      `{ v: 1, id: <uuid v4>, action: 'otp_request', exp: T0/1000 + 300, bits: 18 }`; the signature
      is the base64url of HMAC-SHA256 with the key of the text `bot-check:v1:<payload>`; the 2 IDs
      differ; `dumpRedis` before and after are equal; `{"action":"login"}` and `{}` give `400`.
    - `it('TC-R1-06-36 the 11th OTP request of an IP address needs a solution', ...)`: defaults
      (`BOT_CHECK_IP_FREE=10`), from `IPA`, no cookie, at `T0`: requests 1 to 10
      (`9876520000` to `9876520009`) give `202` `ACC`; the 11th (`9876520010`) without `botCheck`
      gives `428` with the body `{ error: 'bot_check_required', requestId }`, no key
      `otp:state:*` for `9876520010`, no new job, and the keys `otp:ip:req:*` and `otp:rcpt:*`
      have the same values as before; the 11th with a solved challenge gives `202`; the 12th
      (`9876520011`) with the same solution gives `428`; 1 log line with `event`
      `bot_check_required`, `ip` `203.0.113.7` and `action` `otp_request`. In the same test: each
      bad nonce of TC-R1-06-32 ((a) to (e)) gives `428`.
    - `it('TC-R1-06-37 the 6th OTP request of a device needs a solution', ...)`: `D1` is the
      `__Host-prb_device` value of a first answer. 6 requests with `D1` from `203.0.113.20` to
      `203.0.113.25`: 1 to 5 give `202`, the 6th `428`. A request without a cookie and a request
      with `__Host-prb_device=bad` each give `202` and
      `Set-Cookie: __Host-prb_device=<43 characters>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`.
  - `apps/otp/test/otp-directory.test.ts` (`postgres: true`, the real directory, `W` started):
    - `it('TC-R1-06-12 the OTP request for a taken value gives the same answer', ...)`: `A1`
      seeded. Requests `(registration, sms, 9876500001)`, `(registration, sms, 9876500003)`, and
      after `at(60)`, `(registration, email, ananya@example.test)` and
      `(registration, email, free@example.test)`: 4 answers `202` with the text `ACC` and the same
      header names; `FS` has 1 message for each number, `FE` 1 for each address.
    - `it('TC-R1-06-68 the real directory decides the password reset, and a lost database gives 500', ...)`:
      `O` is made from `loadOtpAppConfig(env)` with `OTP_DIRECTORY_DATABASE_URL = world.otpDirUrl`
      and no `directory` option. `(password_reset, sms, 9876500001)` and
      `(password_reset, sms, 9876500003)` give `202` with the same text `ACC`; `FS` has 1 message,
      to `+919876500001`. Then stop the PostgreSQL container and request
      `(password_reset, sms, 9876500002)`: `500` `internal_error`, no `otp:state:*` key for it, no
      new job, and 1 log line `otp_request_failed` that has no recipient.
  - Change the R1-05 tests in the same step (see "R1-05 tests that change", rows of Task 8).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/http test
  pnpm --filter otp exec vitest run test/bot-check.test.ts test/otp-directory.test.ts
  ```

  Expected: `cookieValue` is not exported; the challenge route gives `404`; the 11th request gives
  `202`; TC-R1-06-68 sends no message for `9876500001` (the empty directory).

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-12, TC-R1-06-30, TC-R1-06-36, TC-R1-06-37, TC-R1-06-68"`

- [ ] **Step 4: Write the code.** The HTTP parts, the gate in the runtime service, the new
      controller, the optional key, the real directory, the `exports` entry.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/http test && pnpm --filter otp test && pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass (the timing run of `otp` too).

- [ ] **Step 6: Commit.** `git commit -m "feat(otp): bot check on the OTP request and the real recipient directory"`

---

## Task 9: Sessions, the login guard and the login (`apps/api`, candidate group)

**Depends on:** Tasks 6, 7, 8.

**Files:**

- Create: `apps/api/src/account/account-core.module.ts`, `apps/api/src/account/account.runtime.ts`, `apps/api/src/account/tokens.ts`, `apps/api/src/account/request.ts` (`requestIdOf`, `clientIpOf`, the session of a request), `apps/api/src/account/notices.ts`
- Create: `apps/api/src/account/session/session.store.ts`, `session.scripts.ts`, `session.controller.ts`, `session.dto.ts`, `login.service.ts`, `no-touch.decorator.ts`
- Create: `apps/api/src/account/account.controller.ts` (`GET /candidate/v1/account`), `apps/api/src/account/bot-check.controller.ts` (`POST /candidate/v1/bot-check/challenge`)
- Create (empty module classes, 1 file each): `apps/api/src/account/registration/registration.module.ts`, `password-reset/password-reset.module.ts`, `password/password.module.ts`, `contact-change/contact-change.module.ts`
- Modify: `apps/api/src/common/login.guard.ts`, `apps/api/src/groups.ts`, `apps/api/src/app.factory.ts`, `apps/api/src/app.module.ts`, `apps/api/src/audit/request-audit.ts`, `apps/api/package.json` (dependencies `kysely`, `bullmq`; devDependencies `otp: workspace:*`, `bullmq` is a dependency)
- Create (tests): `apps/api/test/account-world.ts`, `apps/api/test/account-login.test.ts`, `apps/api/test/account-session.test.ts`
- Modify (tests): `apps/api/test/helpers.ts` (`testConfig('candidate', ...)` gives `candidate` from `loadApiConfig` with `accountTestEnv()` and `notifyTestEnv()`), `apps/api/test/no-otp.test.ts`, `packages/repo-tests/src/notify-boundaries.test.ts`

**Interfaces (exact).** The current signatures on `main`:
`createApp(config: ApiConfig, options?: CreateAppOptions): Promise<NestExpressApplication>`,
`AppModule.forGroup(config: AppConfig, extraModules?: Type[]): DynamicModule`,
`sessionUserOf(req: Request): SessionUser | undefined`,
`auditContextOf(req: Request, action: AuditAction): AuditContext`. Of `@prb/notify`:
`createOtpService(deps: { redis: Redis; config: OtpConfig; notifier: Notifier; directory: RecipientDirectory; now?: () => Date }): OtpService`,
`createNotifier(deps: { queue: NotificationQueue; jobKey: Buffer; attempts: number; backoffMs: number; templates?: TemplateRegistry; now?: () => Date }): Notifier`,
`openNotificationQueue(options: { connection: Redis; prefix?: string }): Queue`,
`Notifier.enqueue(input: EnqueueInput): Promise<{ jobId: string }>`,
`maskRecipient(channel: Channel, normal: string): string`.

```ts
// apps/api/src/app.factory.ts
export interface AccountAppOptions {
  now?: () => Date; // the clock of the account services
  queuePrefix?: string; // the BullMQ prefix
  // Wraps the hash functions (a test counts the calls).
  hasher?: (inner: PasswordHasher) => PasswordHasher;
}
export interface CreateAppOptions {
  modules?: Type[];
  logStream?: DestinationStream;
  account?: AccountAppOptions; // new
}

// apps/api/src/account/account.runtime.ts
export const ACCOUNT_POOL_MAX = 10;
export interface PasswordHasher {
  hash(password: string): Promise<string>; // hashPassword with the settings
  verify(stored: string, password: string): Promise<boolean>;
  needsRehash(stored: string): boolean;
  dummyHash: string; // made 1 time at the start with the settings; for an unknown login
}
// 1 provider (token ACCOUNT_RUNTIME) with the parts that all account services use. It opens the
// pool and the Redis client without a wait, and closes them in onModuleDestroy.
export interface AccountRuntime {
  config: CandidateConfig;
  now: () => Date;
  db: Kysely<unknown>; // prb_central as prb_app: openDatabase(parseConnectionUrl(url), ACCOUNT_POOL_MAX)
  redis: Redis; // maxRetriesPerRequest 1, commandTimeout 2000, as in apps/otp
  otp: OtpService; // directory: createStoreRecipientDirectory(db)
  otpDecoy: OtpService; // directory: createEmptyRecipientDirectory() (planner decision P8)
  notifier: Notifier;
  botCheck: BotCheckGate;
  hasher: PasswordHasher;
  sessions: SessionStore;
}

// apps/api/src/account/session/session.store.ts
export const SESSION_COOKIE = '__Host-prb_session';
export interface SessionRecord {
  accountId: string;
  createdAt: number; // epoch ms of the service clock
  lastSeenAt: number;
}
export interface SessionStore {
  create(accountId: string, createdAt?: number): Promise<{ token: string }>; // 32 random bytes, base64url
  // The session of the token, or undefined when it does not exist or its idle or absolute end is
  // reached (then the key is deleted). touch true sets lastSeenAt to the clock. 1 Lua script.
  use(token: string, options: { touch: boolean }): Promise<SessionRecord | undefined>;
  end(token: string): Promise<boolean>; // true when a session was deleted
  endAll(accountId: string): Promise<void>;
  // Ends all sessions of the account and makes 1 new session with the same createdAt.
  rotate(current: SessionRecord): Promise<{ token: string }>;
}
export function createSessionStore(deps: {
  redis: Redis;
  hmacKey: string;
  idleSeconds: number;
  absoluteSeconds: number;
  now: () => Date;
}): SessionStore;

// apps/api/src/account/no-touch.decorator.ts
export const NO_SESSION_TOUCH = 'prb:noSessionTouch';
export const NoSessionTouch = () => SetMetadata(NO_SESSION_TOUCH, true);

// apps/api/src/account/tokens.ts
export const ACCOUNT_RUNTIME = Symbol('ACCOUNT_RUNTIME');
export const SESSION_CHECK = Symbol('SESSION_CHECK'); // { sessions: SessionStore; portalOrigin: string }

// apps/api/src/audit/request-audit.ts — new, beside auditContextOf
// The context of a route with no session: actorId null, actorRole 'anonymous'. The same checks of
// req.ip (400) and the same sources of ip, device and requestId as auditContextOf.
export function anonymousAuditContextOf(req: Request, action: AuditAction): AuditContext;

// apps/api/src/account/session/login.service.ts
export interface LoginResult {
  token: string;
  registrationNumber: string;
}
// Throws UnauthorizedException (401) for an unknown login and for a wrong password.
// Task 10 adds the lock (429) and the rehash.
login(input: { login: LoginId; password: string; ip: string; requestId: string | null }): Promise<LoginResult>;

// apps/api/src/account/notices.ts
// Adds the notice jobs. An error gives 1 log line notice_enqueue_failed and is not thrown (P12).
export function sendNotices(
  runtime: AccountRuntime,
  logger: Logger,
  notices: readonly { templateCode: string; channel: Channel; recipient: string; variables: Record<string, string>; purpose: string }[],
  requestId: string | null,
): Promise<void>;
```

Exact rules:

- **Redis.** `sess:<h>` is a hash with the fields `accountId`, `createdAt`, `lastSeenAt`; `<h>` is
  the hex HMAC-SHA256 with `SESSION_HMAC_KEY` of `session:<token>`. `sess:acct:<h>` is a set of
  the session keys of 1 account; `<h>` is the HMAC of `account:<accountId>`. The life of the 2
  keys is `SESSION_ABSOLUTE_SECONDS + 60`. A session ends when `now − lastSeenAt >= idle` or
  `now − createdAt >= absolute` (in ms of the service clock).
- **`LoginGuard`.** A route with `@Public()` passes. In the admin group (no `SESSION_CHECK`) each
  other route gives `401`, as on `main`. In the candidate group: read
  `cookieValue(req.headers.cookie, SESSION_COOKIE)`; the value must match `^[A-Za-z0-9_-]{43}$`;
  call `sessions.use(token, { touch })` where `touch` is false for a handler with
  `@NoSessionTouch()`; no session gives `401`. The header `Authorization` is never read. Then, for
  a method that is not `GET`, `HEAD` or `OPTIONS`: the header `Origin` must be equal to
  `portalOrigin`, else `ForbiddenException` (`403`). Then set
  `req.sessionUser = { id: accountId, role: 'candidate' }`, `req.sessionRecord` and
  `req.sessionToken`.
- **Routes of this task** (all under `/candidate/v1`):
  - `POST /session` (public), body `{ login, password }` (strict; `login` a string of 1 to 30
    characters; `password` a string of 1 to 512 UTF-16 units). `parseLogin` fails, or the NFC
    password has more than 128 code points: `400`, before any hash. Answer `200`
    `{ "registrationNumber" }` and `Set-Cookie: cookieText(SESSION_COOKIE, token)` (no `Max-Age`).
    A cookie of the request is never used as the new token.
  - `GET /session` (`@NoSessionTouch()`): `200`
    `{ "idleExpiresInSeconds", "absoluteExpiresInSeconds" }` (whole seconds, rounded up).
  - `POST /session/extend`: `204` (the guard did the touch).
  - `DELETE /session`: `204`, `sessions.end(token)`, and
    `Set-Cookie: cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 })`. 1 log line `logout`.
  - `GET /account`: `200` with exactly the keys `registrationNumber`, `name`, `dateOfBirth`,
    `mobile`, `email` of `findAccountById`.
  - `POST /bot-check/challenge` (public): as in `apps/otp` (Task 8).
- **Login.** `findAccountByLogin`. No account: `hasher.verify(hasher.dummyHash, password)` and
  `401`. An account: `hasher.verify(account.passwordHash, password)`; false gives `401`. Log
  lines: `login_succeeded` (`accountId`, `loginMasked`, `ip`, `requestId`) and `login_failed`
  (`loginMasked`, `ip`, `requestId`). `loginMasked` is `maskRecipient('sms', mobile)` for a
  mobile login and the first 7 characters of the registration number plus `*******` for a
  registration number.
- **Groups.** `GROUP_MODULES.candidate` is
  `[CandidateMetaModule, RegistrationModule, PasswordResetModule, PasswordModule, ContactChangeModule]`.
  `createApp` adds `AccountCoreModule.forConfig(config.candidate, options.account)` (global; it
  provides `ACCOUNT_RUNTIME` and `SESSION_CHECK`, and has the session, account and bot-check
  controllers) when the group is `candidate`. The 4 feature modules are empty in this task.
- **The test world** `apps/api/test/account-world.ts` (complete in this task; later tasks do not
  change it):

  ```ts
  export function useAccountWorld(options?: { realClock?: boolean }): () => AccountWorld;
  export interface AccountWorld {
    env: Record<string, string>; // S1
    pg: AuditWorld; // startAuditWorld() with stateA()
    redis: Redis;
    fs: FakeSms;
    fe: MemoryEmail;
    at(seconds: number): void;
    now(): Date;
    configure(changes: Record<string, string>): void; // for the next apps
    c(options?: {
      hasher?: AccountAppOptions['hasher'];
      modules?: Type[];
      nodeEnv?: 'development' | 'test';
    }): Promise<ApiApp>;
    m(modules?: Type[]): Promise<ApiApp>; // the admin group
    o(): Promise<OtpApp>; // createApp of 'otp/app' with the real directory (world.pg.otpDirUrl)
    startW(): Promise<void>;
    idle(): Promise<void>; // startNotificationWorker of @prb/notify
    // Default: request and verify on O from IPC, the code from FS or FE. direct: requestOtp and
    // verifyOtp of an OTP service on the same Redis (no bot-check counter changes).
    tok(
      purpose: Purpose,
      channel: Channel,
      recipient: string,
      options?: { direct?: boolean },
    ): Promise<string>;
    otpService(): OtpService; // the service of `direct`
    seedAccount(input: {
      name: string;
      dateOfBirth: string;
      mobile: string;
      email: string;
      password: string;
      argon2?: Argon2Params;
    }): Promise<CandidateAccount>;
    seedA1(): Promise<CandidateAccount>;
    seedA2(): Promise<CandidateAccount>;
    login(app: ApiApp, mobile: string, password: string, ip?: string): Promise<string>; // the Cookie header text
    auditCounts(): Promise<{ event: number; change: number }>;
    auditEvents(action?: string): Promise<Row[]>;
    auditChanges(table?: string): Promise<Row[]>;
    central<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
    dump(): Promise<string>;
    keys(pattern: string): Promise<string[]>;
  }
  export interface ApiApp {
    app: INestApplication;
    server: Server;
    logs: LogCapture;
    // Each request has X-Forwarded-For (default IPA), User-Agent prb-test/1.0, and with a cookie
    // the header Origin https://portal.prb.example.test (origin: null sends no Origin).
    send(
      method: 'get' | 'post' | 'put' | 'delete',
      path: string,
      options?: { body?: unknown; cookie?: string; ip?: string; origin?: string | null },
    ): Promise<request.Response>;
  }
  export function expectError(res: request.Response, status: number, error: string): void;
  export function expectNoSecret(text: string, secrets: readonly string[]): void;
  ```

  `seedAccount` calls `insertAccount` in `withAudit` with the context
  `{ actorId: null, actorRole: 'system', action: 'test.seed', objectType: 'candidate_account', ip: null }`
  and a hash from `hashPassword`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/account-login.test.ts`:
    - `it('TC-R1-06-48 a login with the mobile number or the registration number', ...)`: (a)
      `9876500001`, (b) `+91 98765 00001`, (c) `WBPRB26R0000001`, (d) `wbprb26r0000001`, each with
      `P1`: `200` `{ registrationNumber: 'WBPRB26R0000001' }` and `Set-Cookie` that matches
      `^__Host-prb_session=[A-Za-z0-9_-]{43}; Path=/; HttpOnly; Secure; SameSite=Strict$`. The 4 tokens
      differ and each gives `200` on `GET /account`. 4 log lines `login_succeeded` with the
      `accountId` and a `loginMasked`.
    - `it('TC-R1-06-49 one error for a wrong login text and for a wrong password', ...)`: (a)
      `9876500001`, `P2`; (b) `WBPRB26R0000001`, `P2`; (c) `9876500003`, `P1`; (d)
      `WBPRB26R0009999`, `P1`: each `401` with the body `{ error: 'unauthorized', requestId }`, the
      same sorted header names, no `Set-Cookie`. 4 log lines `login_failed` with `loginMasked`;
      the log has no password.
    - `it('TC-R1-06-50 a bad login body gives 400 before any hash', ...)`: (a) login `''`; (b)
      `ananya@example.test`; (c) `' OR '1'='1`; (d) `৯৮৭৬৫০০০০১`; (e) password `''`; (f) a
      password of 129 characters; (h) the extra key `accountId`: each `400` `bad_request`. (g) a
      body of 1 MB: `413` `payload_too_large`. No answer text has `syntax`, `relation`, `pg` or a
      stack. The spy of the option `hasher` counts 0 calls of `hash` and `verify`. The log has no
      password of the test.
  - `apps/api/test/account-session.test.ts`:
    - `it('TC-R1-06-57 each account route needs the session cookie', ...)`: with a test module
      that has 1 protected route that returns `sessionUserOf(req)`: (a) no cookie, (b) a random
      43-character token, (c) `__Host-prb_session=abc`, (e) `Authorization: Bearer <K1>` with no cookie:
      each `401` `unauthorized` with only `error` and `requestId`. (d) `K1`: the test route gives
      `{ id: <ID of A1>, role: 'candidate' }`; `GET /account` gives exactly the 5 keys with the
      data of `A1`. `GET /health` and `GET /candidate/v1/meta` give `200` with no cookie.
    - `it('TC-R1-06-59 a candidate session is not valid in the admin group', ...)`: a protected
      test route of `M` with `K1` gives `401`. `POST /candidate/v1/session` on `M` gives `404`.
    - `it('TC-R1-06-60 the session ends after 1800 s without a request', ...)`: login at `T0`;
      `GET /account` at `T0+1799` and at `T0+3598` give `200`; at `T0+5398` it gives `401`, and
      Redis has no `sess:` key of the session.
    - `it('TC-R1-06-61 the session ends 28800 s after the login', ...)`: `GET /account` each 1000
      s to `T0+28000` gives `200`; at `T0+28799` `POST /session/extend` gives `204` and
      `GET /account` `200`; at `T0+28800` `GET /account` gives `401`.
    - `it('TC-R1-06-62 GET /session gives the 2 times and does not extend', ...)`: at `T0+1700`:
      `{ idleExpiresInSeconds: 100, absoluteExpiresInSeconds: 27100 }`; `GET /account` at
      `T0+1800` gives `401`. A second login at `T1 = T0+7200`: `POST /session/extend` at `T1+1700`
      gives `204`; then `GET /session` gives `idleExpiresInSeconds` `1800`.
    - `it('TC-R1-06-63 a log out ends 1 session', ...)`: `DELETE /session` with `K1` gives `204`
      and `Set-Cookie` `__Host-prb_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`; again
      with `K1`: `401`; `GET /account` with `K1`: `401`; with `K2`: `200`. The audit counts do not
      change.
    - `it('TC-R1-06-64 a login makes a new token, and Redis and the log hold no token', ...)`:
      `POST /session` with the cookie `__Host-prb_session=<V>`: the new token is not `V`; `V` gives `401`.
      `dumpRedis` does not contain the token or `V`; the session hash has `accountId`,
      `createdAt` and `lastSeenAt`. No log line contains the token.
  - Change the R1-05 tests in the same step (see "R1-05 tests that change", rows of Task 9).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm turbo run build --filter=api^...
  pnpm --filter api exec vitest run test/account-login.test.ts test/account-session.test.ts
  ```

  Expected: `POST /candidate/v1/session` gives `404` (`expected 404 to be 200`), and
  `GET /candidate/v1/account` gives `401` with a cookie.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-48, TC-R1-06-49, TC-R1-06-50, TC-R1-06-57, TC-R1-06-59, TC-R1-06-60, TC-R1-06-61, TC-R1-06-62, TC-R1-06-63, TC-R1-06-64"`

- [ ] **Step 4: Write the code.** The files of the list. The session scripts take the clock as an
      argument (ms). No log line and no error has a token.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter api test && pnpm --filter @prb/repo-tests test
  ```

  Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(api): candidate sessions, login guard and login"`

---

## Task 10: The login lock, the rehash and the timing of the login

**Depends on:** Task 9.

**Files:**

- Create: `apps/api/src/account/session/login-attempts.store.ts`, `login-attempts.scripts.ts`
- Modify: `apps/api/src/account/session/login.service.ts`, `apps/api/src/account/account.runtime.ts` (the field `attempts: LoginAttempts`)
- Create (tests): `apps/api/test/account-lock.test.ts`, `apps/api/test/timing/login-timing.test.ts`

**Interfaces (exact):**

```ts
// apps/api/src/account/session/login-attempts.store.ts
export type AttemptTake = { allowed: true } | { allowed: false; retryAfterSeconds: number };
export interface LoginAttempts {
  // Takes 1 try before the hash. Not allowed: the lock is set, or the tries in flight are at the
  // limit. 1 Lua script.
  take(subject: string): Promise<AttemptTake>;
  // After a wrong password. locked is true when this call set the lock.
  fail(subject: string): Promise<{ locked: boolean }>;
  succeed(subject: string): Promise<void>; // deletes the counter
  clear(subject: string): Promise<void>; // deletes the counter and the lock
}
export function createLoginAttempts(deps: {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY
  maxFailures: number;
  lockSeconds: number;
  windowSeconds: number;
  now: () => Date;
}): LoginAttempts;
// The subject of an account and of a login text with no account.
export function accountSubject(accountId: string): string; // 'account:<id>'
export function loginSubject(login: LoginId): string; // 'login:<loginText(login)>'
```

Exact rules:

- **Redis.** `login:try:<h>` is a hash with the fields `count`, `windowStart` and `lockedUntil`
  (epoch ms of the service clock); `<h>` is the hex HMAC-SHA256 with `SESSION_HMAC_KEY` of
  `login-subject:<subject>`. Its life is the larger of the window and the lock, plus 60 s.
- **`take(now)`.** (1) `lockedUntil > now`: not allowed, `retryAfterSeconds` is
  `ceil((lockedUntil − now) / 1000)`. (2) `lockedUntil <= now`: delete the 3 fields. (3)
  `windowStart + window <= now`: delete `count` and `windowStart`. (4) `count >= maxFailures`:
  not allowed, `retryAfterSeconds` is `lockSeconds`. (5) `count += 1`; set `windowStart` to `now`
  when it is not set; allowed.
- **`fail(now)`.** When `count >= maxFailures` and no lock is set: `lockedUntil = now + lock`,
  `locked` true.
- **Login with the lock.** The subject is `accountSubject(id)` for an account and
  `loginSubject(login)` when no account exists. `take` not allowed:
  `throw new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds })`, and no hash
  runs. A wrong password: `fail`; when `locked`, 1 log line `login_locked` (`accountId` when
  known, `loginMasked`, `ip`, `requestId`); then `401`. A right password: `succeed`.
- **Rehash.** After a right password, when `hasher.needsRehash(account.passwordHash)`: make a new
  hash and call `updatePasswordHash(trx, { id, passwordHash, now, expected: { passwordHash: old }, setChangedAt: false })`
  inside `withAudit` with
  `auditContextOf`-like values: `actorId` the account ID, `actorRole` `candidate`, `action`
  `account.password_rehash`, `objectType` `candidate_account`, `objectId` the account ID, the `ip`,
  the `device` and the `requestId` of the request. A failure of the rehash gives 1 log line and
  does not fail the login.
- **Unknown login.** `hasher.verify(hasher.dummyHash, password)`, then `fail`, then `401`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/account-lock.test.ts`:
    - `it('TC-R1-06-43 a login makes the hash again when the settings are higher', ...)`: `A1`
      seeded with `argon2: { memoryKib: 19456, timeCost: 1, parallelism: 1 }`. The login with `P1`
      gives `200`. The stored hash starts with `$argon2id$v=19$m=19456,t=2,p=1$` and
      `verifyPassword(stored, P1)` is `true`. 1 new `audit_event` `account.password_rehash` with
      `actor_role` `candidate` and `actor_id` the account ID; 1 new `audit_change` `UPDATE` with
      `password_hash` `{"redacted":true,"changed":true}`; `new_row.password_changed_at` is equal
      to `old_row.password_changed_at`. `verifyPassword` of the 3 bad stored texts with `P1` is
      `false`.
    - `it('TC-R1-06-52 5 wrong tries lock the login for 900 s', ...)`: wrong logins at `T0`,
      `T0+10`, `T0+20` (`9876500001`) and `T0+30`, `T0+40` (`WBPRB26R0000001`): each `401`. `P1`
      at `T0+939`: `429` `too_many_requests` with `Retry-After: 1`, and the spy shows no `verify`
      call. `P1` at `T0+940`: `200`. Exactly 1 log line `login_locked`, with the `accountId`.
    - `it('TC-R1-06-53 the lock rules do not show an account', ...)`: (a) 6 logins with
      `9876500003` at `T0`: 5 times `401`, then `429` with `Retry-After: 900`; (b) 4 wrong, `P1`
      (`200`), 4 wrong, `P1` (`200`); (c) 4 wrong at `T0`, 1 wrong at `T0+901` (`401`), `P1` at
      `T0+902` (`200`).
    - `it('TC-R1-06-54 10 wrong logins at the same time take 5 tries', ...)`: `Promise.all` of 10
      logins with `P2`: exactly 5 `401` and 5 `429`; the spy shows 5 `verify` calls or fewer;
      then `P1` gives `429`.
    - `it('TC-R1-06-55 a login, a lock and a log out write no PostgreSQL row', ...)`: the audit
      counts and `select count(*)` of each table of schema `public` of `prb_central` are the same
      after: a right login, 5 wrong logins, a locked login, a login after `at(941)`, a log out.
      `keys('*')` has `sess:*` and `login:try:*` keys; no key name contains `9876500001`,
      `WBPRB26R0000001`, the account ID or a token. The log has the events `login_succeeded`,
      `login_failed`, `login_locked`, `logout`.
    - `it('TC-R1-06-56 no fixed password and no master password', ...)`: for `A1`, each of
      `000000`, `666666`, `admin12345`, `Wbprb@12345`, `P2` and the stored hash text of `A1` gives
      `401` (the test calls `attempts`-free Redis reset: `DEL` of the `login:try:*` keys after
      each 4 tries). `P1` gives `200`. The same with `C` started with `nodeEnv: 'development'`.
  - `apps/api/test/timing/login-timing.test.ts` (the timing run, an app on a real port, the
    helpers `median` and `percentile` copied from `apps/otp/test/timing/timing.ts`):
    `it('TC-R1-06-51 (timing) the answer time does not show an account', ...)`: 50 logins with
    `9876500001` and a wrong password and 50 with `9876500003`, in turn; the test deletes the
    `login:try:*` keys between the logins. The medians differ by less than 20 ms and the 95th
    percentiles by less than 50 ms. A spy shows that each login of the 2 groups called `verify` 1
    time.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/account-lock.test.ts
  pnpm --filter api exec vitest run --config vitest.timing.config.ts test/timing/login-timing.test.ts
  ```

  Expected: TC-R1-06-52 fails with `expected 200 to be 429`. TC-R1-06-43 fails: the stored hash
  has `t=1`. TC-R1-06-51 can pass in this step (Task 9 has the dummy hash): write this in the
  commit message.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-43, TC-R1-06-51, TC-R1-06-52, TC-R1-06-53, TC-R1-06-54, TC-R1-06-55, TC-R1-06-56"`

- [ ] **Step 4: Write the code.** The attempts store with its 2 Lua scripts, the lock and the
      rehash in `login.service.ts`.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test`. Expected: all pass (the timing run too).

- [ ] **Step 6: Commit.** `git commit -m "feat(api): login lock, rehash at the login"`

---

## Task 11: Registration, steps 1 and 2 (`/registration/start`, `/registration/email`)

**Depends on:** Task 10. **Parallel with:** Tasks 13, 14, 15. Task 12 comes after it.

**Files:**

- Modify: `apps/api/src/account/registration/registration.module.ts`
- Create: `apps/api/src/account/registration/registration.controller.ts`, `registration.service.ts`, `registration.dto.ts`, `draft.store.ts`, `draft.scripts.ts`, `apps/api/src/account/bot-check.gate.ts`
- Create (tests): `apps/api/test/registration-start.test.ts`, `apps/api/test/registration-bot-check.test.ts`, `apps/api/test/registration-helpers.ts` (`startDraft`, `emailStep`, `completeDraft`)

**Interfaces (exact).** Of `@prb/notify`:
`OtpService.consumeVerification(input: OtpTarget & { token: string }): Promise<boolean>` with
`OtpTarget { purpose: Purpose; channel: Channel; recipient: string }`.

```ts
// apps/api/src/account/registration/draft.store.ts
export interface RegistrationDraft {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email?: string;
  expiresAt: number; // epoch ms of the service clock
}
export interface DraftStore {
  create(draft: {
    name: string;
    dateOfBirth: string;
    mobile: string;
  }): Promise<{ registrationId: string; expiresInSeconds: number }>;
  read(registrationId: string): Promise<RegistrationDraft | undefined>; // undefined: no draft, or expiresAt <= now
  setEmail(registrationId: string, email: string): Promise<boolean>; // false: no draft (1 Lua script)
  claim(registrationId: string): Promise<RegistrationDraft | undefined>; // reads and deletes in 1 step
  restore(registrationId: string, draft: RegistrationDraft): Promise<void>; // SET NX, the old expiresAt
}
export function createDraftStore(deps: {
  redis: Redis;
  hmacKey: string;
  ttlSeconds: number;
  now: () => Date;
}): DraftStore;

// apps/api/src/account/bot-check.gate.ts — the same steps as in apps/otp
// Sets the device cookie when the device is new. Writes the log line and throws
// CodedHttpException(428, 'bot_check_required') when the request is not allowed.
export function enforceBotCheck(
  runtime: AccountRuntime,
  logger: Logger,
  req: Request,
  res: Response,
  action: BotCheckAction,
  solution: unknown,
): Promise<void>;
```

Exact rules:

- **Redis.** `reg:draft:<h>` is a string with the JSON of `RegistrationDraft`; `<h>` is the hex
  HMAC-SHA256 with `SESSION_HMAC_KEY` of `registration:<registrationId>`. `registrationId` is 32
  random bytes as base64url (43 characters). The life of the key is
  `REGISTRATION_DRAFT_TTL_SECONDS + 60`.
- **`POST /registration/start`** (public), body
  `{ name, dateOfBirth, mobile, verificationToken, botCheck? }` (strict; `name` a string of at
  most 400 UTF-16 units; `dateOfBirth` a string of at most 10; `mobile` a string of at most 20;
  `verificationToken` a string of 1 to 100; `botCheck` an optional object). The order:
  1. `normalizeName`, `checkDateOfBirth(value, now)`, `normalizeRecipient('sms', mobile)`: a
     failure gives `400` `bad_request`.
  2. `enforceBotCheck(..., 'registration', body.botCheck)`: `428`.
  3. `otp.consumeVerification({ purpose: 'registration', channel: 'sms', recipient: mobile, token })`:
     false gives `422` `verification_invalid`.
  4. `accountHasMobile(db, mobile)`: true gives `409` `account_exists`.
  5. `drafts.create(...)`; 1 log line `registration_started` with `recipientMasked`; answer `201`
     `{ registrationId, expiresInSeconds: 1800 }`.
- **`POST /registration/email`** (public), body `{ registrationId, email, verificationToken }`
  (strict; `registrationId` a string of 1 to 100; `email` a string of at most 320). The order:
  1. `normalizeRecipient('email', email)`: a failure gives `400`.
  2. `drafts.read(registrationId)`: undefined (or an ID that is not 43 characters of
     `[A-Za-z0-9_-]`) gives `422` `registration_expired`. The token is not consumed.
  3. `otp.consumeVerification({ purpose: 'registration', channel: 'email', recipient: email, token })`:
     false gives `422` `verification_invalid`.
  4. `accountHasEmail(db, email)`: true gives `409` `account_exists`. The draft does not change.
  5. `drafts.setEmail(registrationId, email)`: false gives `422` `registration_expired`. Answer
     `204`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/registration-start.test.ts`:
    - `it('TC-R1-06-13 the start of a registration makes a draft and no account', ...)`: with
      `T1 = tok(registration, sms, 9876500003)` at `T0`, the start at `T0+30` from `IPA` gives
      `201` with a `registrationId` of 43 characters and `expiresInSeconds` `1800`.
      `otpService().consumeVerification(...)` with `T1` is `false`. Redis has exactly 1 key
      `reg:draft:*`; its name does not contain the `registrationId`; its value has the name
      `ANANYA MONDAL`, `2003-08-14` and `9876500003`. `candidate_account` has 0 rows. The audit
      counts do not change. 1 log line `registration_started` with `recipientMasked`
      `98******03`.
    - `it('TC-R1-06-14 only a valid token of the same mobile number starts a registration', ...)`:
      (a) to (f) of the test case each give `422` with the body
      `{ error: 'verification_invalid', requestId }` and no draft; (g) gives `201`; (h) gives
      `422`. The bodies of (a) to (f) and (h) are equal after the request ID is removed.
    - `it('TC-R1-06-15 a taken mobile number gives 409 only after the token is consumed', ...)`:
      `9876500001` with `T1`, and `+91 98765 00001` with `T2` (after `at(60)`): each `409`
      `account_exists`; each token is consumed; no draft; 1 account; the audit counts do not
      change.
    - `it('TC-R1-06-16 the e-mail step needs the OTP token of the same address', ...)`: (a) and
      (b) `422` `verification_invalid`; (c) `422` `registration_expired`, and `T4` still consumes
      (`true`) after it; (d) `Ananya@Example.TEST ` with `T4`: `204`, the draft has `email`
      `ananya@example.test`, `T4` is consumed.
    - `it('TC-R1-06-22 2 starts with 1 token at the same time make 1 draft', ...)`: 1 answer
      `201`, 1 answer `422` `verification_invalid`; Redis has 1 key `reg:draft:*`.
    - `it('TC-R1-06-28 a body with an extra key or a long value is refused', ...)`: for each of
      the 3 registration routes (the complete route can give `404` until Task 12: write the 3
      routes in the test; Task 12 makes the third part pass), each of the extra keys `accountId`,
      `registrationNumber`, `role`, `isVerified` gives `400` `bad_request`; `mobile` of 21
      characters and an `email` with a local part of 65 characters give `400`. No draft, no
      account, and each token still consumes after it. In the same test: each refused name of
      TC-R1-06-24 and each refused date of TC-R1-06-27 gives `400`, and the answer text has no
      part of the name.
  - `apps/api/test/registration-bot-check.test.ts` (the defaults of the bot check;
    `tok(..., { direct: true })`):
    - `it('TC-R1-06-38 the 11th registration start of an IP address and the 6th of a device need a solution', ...)`:
      (a) starts 1 to 10 from `IPA` give `201`; `T_11` without `botCheck` gives `428`, and `T_11`
      is not consumed; with a solution of a challenge for `otp_request` it gives `428`; with a
      solution of a challenge for `registration` (from `POST /candidate/v1/bot-check/challenge`
      of `C`, whose answer has the form of TC-R1-06-30) it gives `201`. (b) with the device cookie
      `D2` from 6 other addresses: starts 1 to 5 give `201`, the 6th `428`.
    - `it('TC-R1-06-39 fixed windows, a counter for each action, and the address of the last proxy', ...)`:
      (a) on `O` from `IPA`: 10 OTP requests at `T0+589` to `T0+598`; the request at `T0+599`
      gives `428`; the request at `T0+600` gives `202`. (b) from `IPB`: 10 OTP requests on `O`,
      then 1 `POST /registration/start` on `C` gives `201` without a solution. (c) 11 OTP requests
      on `O` with `X-Forwarded-For: <v>, 203.0.113.9` and a new `<v>` each time (`1.1.1.1`,
      `1.1.1.2`, ..., and `'; DROP TABLE x;--`): the 11th gives `428`; no answer is `500`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/registration-start.test.ts test/registration-bot-check.test.ts
  ```

  Expected: `POST /candidate/v1/registration/start` gives `404` (`expected 404 to be 201`).

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-13, TC-R1-06-14, TC-R1-06-15, TC-R1-06-16, TC-R1-06-22, TC-R1-06-28, TC-R1-06-38, TC-R1-06-39"`

- [ ] **Step 4: Write the code.** The module (controller and service), the draft store, the gate
      helper. The service maps `AccountRuleError` and `NotifyError` to `BadRequestException`.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test`. Expected: all pass, except the third
      part of TC-R1-06-28 when Task 12 is not done: then run Task 12 before the commit of the
      wave, or keep the complete route part of TC-R1-06-28 for the red step of Task 12.

- [ ] **Step 6: Commit.** `git commit -m "feat(api): registration start and e-mail step with the bot check"`

---

## Task 12: Registration, step 3 (`/registration/complete`) and the notices

**Depends on:** Task 11.

**Files:**

- Modify: `apps/api/src/account/registration/registration.controller.ts`, `registration.service.ts`, `registration.dto.ts`
- Create (tests): `apps/api/test/registration-complete.test.ts`, `apps/api/test/registration-names.test.ts`

**Interfaces (exact):**

```ts
// registration.service.ts
// Throws CodedHttpException: 422 registration_expired, 422 registration_incomplete, 422
// password_too_short | password_too_long | password_personal_data, 409 account_exists.
complete(input: { registrationId: string; password: string }, req: Request): Promise<{ registrationNumber: string; token: string }>;
```

Exact rules of **`POST /registration/complete`** (public), body `{ registrationId, password }`
(strict; `password` a string of at most 512 UTF-16 units). The order:

1. `drafts.read(registrationId)`: undefined gives `422` `registration_expired`.
2. The draft has no `email`: `422` `registration_incomplete`. The draft stays.
3. `normalizePassword(password)` and `checkPasswordRules(...)` with the name, the mobile number
   and the date of the draft: a failure gives `422` with the code of the `AccountRuleError`. The
   draft stays.
4. `drafts.claim(registrationId)`: undefined gives `422` `registration_expired` (another request
   took the draft).
5. `hasher.hash(password)`.
6. `withAudit(db, anonymousAuditContextOf(req, { action: 'account.register', objectType: 'candidate_account' }), (trx) => insertAccount(trx, { ...draft, passwordHash, now }), { newValue })`.
   The audit context gets `objectId` the new account ID: make the UUID before `withAudit` and give
   it to `insertAccount` (add the optional field `id?: string` to its input in this task), so that
   `objectId` is set in the context. `new_value` is
   `{ registrationNumber, mobile, email }`.
7. `AccountConflictError` with `field` `email`: `drafts.restore(registrationId, { ...draft, email: undefined })`
   and `409` `account_exists`. With `field` `mobile`: `409` `account_exists`, and the draft is
   gone. Each other error: `drafts.restore(registrationId, draft)`, 1 log line
   `registration_failed` with `errorFields(error)` and the `requestId`, and
   `InternalServerErrorException`.
8. `sessions.create(account.id)`; `sendNotices` with `account_registered_sms` (to the mobile
   number) and `account_registered_email` (to the e-mail address), variable `registrationNumber`,
   purpose `account_registered`; 1 log line `registration_completed` with `accountId`; answer
   `201` `{ registrationNumber }` and the session cookie.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/registration-complete.test.ts`:
    - `it('TC-R1-06-17 the complete makes the account, the session and the audit rows', ...)`:
      at `T0+120` from `IPA` with `UA`: `201` `{ registrationNumber: 'WBPRB26R0000001' }` and the
      cookie of the session form. 1 row with the name, the date, the mobile number, the e-mail
      `ananya@example.test` and a hash that starts with `$argon2id$`. No `reg:draft:*` key. 1
      `audit_event`: `action` `account.register`, `actor_role` `anonymous`, `actor_id` null,
      `object_type` `candidate_account`, `object_id` the new ID, `ip` `203.0.113.7`, `device`
      `prb-test/1.0`, `request_id` the header `x-request-id`; its `new_value` has no secret. 1
      `audit_change` `INSERT` with `new_row.password_hash` `{"redacted":true,"changed":true}`.
      `GET /account` with the cookie gives `200`.
    - `it('TC-R1-06-18 a draft without the e-mail step cannot complete, and a draft ends at 1800 s', ...)`:
      `R` at `S+60`: `422` `registration_incomplete`, no account, the draft stays; after the
      e-mail step, `R` at `S+1799`: `201`; `R3` at `S+1800`: `422` `registration_expired`, 1
      account.
    - `it('TC-R1-06-19 a second complete of the same draft is refused', ...)`: `201`, then `422`
      `registration_expired`; 1 account; 1 `audit_event` `account.register`; after `idle()`, `FS`
      has 1 notice and `FE` has 1 notice.
    - `it('TC-R1-06-20 2 completes of 1 draft at the same time make 1 account', ...)`: 1 `201`
      and 1 `422` `registration_expired`; the stored hash verifies only the password of the `201`
      request; 1 `audit_event`.
    - `it('TC-R1-06-21 2 drafts of 1 mobile number at the same time make 1 account', ...)`: 1
      `201` and 1 `409` `account_exists`; 1 row with `9876500003`; 1 `audit_event`; no answer text
      has `23505`, `duplicate key` or `candidate_account`.
    - `it('TC-R1-06-23 the registration number: 20 at the same time, the IST year, the end of the sequence', ...)`:
      (a) 20 answers `201` with 20 different numbers that match `^WBPRB26R[0-9]{7}$`; (b) a
      complete at `2026-12-31T18:29:59Z` gives `WBPRB26R...` and at `18:30:00Z` `WBPRB27R...`;
      (c) after `select setval('candidate_registration_no_seq', 9999998)`: the first gives
      `WBPRB26R9999999`; the second gives `500` `internal_error`, no new account, no new
      `audit_event`, and 1 log line with `errorCode` that has no name, mobile number or e-mail.
    - `it('TC-R1-06-29 the registration number goes to the mobile number and the e-mail address', ...)`:
      after `idle()`: `FS` has 1 message to `+919876500003` with `dltTemplateId`
      `1007000000000000014` and a text that contains `WBPRB26R0000001`; `FE` has 1 message to
      `ananya@example.test` with the number; 2 new `notification_log` rows `sent`; no message and
      no decrypted job has `P1`.
    - `it('TC-R1-06-46 a password that breaks a rule keeps the draft', ...)`: `ananyamondal`
      gives `422` with the body `{ error: 'password_personal_data', requestId }`; no account;
      then `P1` gives `201`.
    - `it('TC-R1-06-47 a password in NFD and in NFC is the same password', ...)`: register with
      `কাঁথা-সেলাই-২০২৬-নকশা` in NFD; a login with the NFC form and with the NFD form each give
      `200`.
    - `it('TC-R1-06-100 a taken e-mail address gives 409 only after its OTP', ...)`: (a) `422`
      `verification_invalid`, the same body as TC-R1-06-16 (a) without the request ID; (b) and
      (c) `409` `{ error: 'account_exists', requestId }`, each token consumed, the draft has no
      e-mail; no answer has `SK. RAHAMAN` or `WBPRB26R0000002`; (d) `422`
      `registration_incomplete`; (e) `204`; (f) `201`, the new account has `email`
      `rahaman.sk@example.test`; the row of `A2` is the same as before; only (f) adds audit rows
      (1 `audit_event` `account.register`).
    - `it('TC-R1-06-101 2 registrations with 1 e-mail address at the same time make 1 account', ...)`:
      1 `201` and 1 `409` `account_exists`; 1 row with `same@example.test`; 1 `audit_event` and 1
      `audit_change` `INSERT` more; no answer text has `23505`, `duplicate key` or `_key`; the
      draft of the `409` answer has no e-mail, and a new e-mail step with `other@example.test`
      and a complete give `201`.
  - `apps/api/test/registration-names.test.ts`:
    - `it('TC-R1-06-25 a Bengali name is stored in NFC and comes back as it is', ...)`: `B1` and
      `B1d` give 2 accounts whose `name` values have the same bytes; `GET /account` gives
      `অনন্যা মণ্ডল`; a start with a name that has U+200D keeps U+200D in the draft; a Bengali name
      of 100 code points gives `201` and of 101 `400`.
    - `it('TC-R1-06-26 2 spellings of a name make 2 accounts with the names as given', ...)`:
      `Sk. Rahaman` and `Shaikh Rahman` with `1999-01-31`: each `201`; the stored names are
      `SK. RAHAMAN` and `SHAIKH RAHMAN`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/registration-complete.test.ts test/registration-names.test.ts
  ```

  Expected: `POST /candidate/v1/registration/complete` gives `404`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-17, TC-R1-06-18, TC-R1-06-19, TC-R1-06-20, TC-R1-06-21, TC-R1-06-23, TC-R1-06-25, TC-R1-06-26, TC-R1-06-29, TC-R1-06-46, TC-R1-06-47, TC-R1-06-100, TC-R1-06-101"`

- [ ] **Step 4: Write the code.** The route and the service method.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test && pnpm --filter @prb/accounts test`.
      Expected: all pass (TC-R1-06-28 too).

- [ ] **Step 6: Commit.** `git commit -m "feat(api): registration complete with the registration number and the notices"`

---

## Task 13: Password reset

**Depends on:** Task 10. **Parallel with:** Tasks 11, 14, 15.

**Files:**

- Modify: `apps/api/src/account/password-reset/password-reset.module.ts`
- Create: `apps/api/src/account/password-reset/password-reset.controller.ts`, `password-reset.service.ts`, `password-reset.dto.ts`, `decoy.ts`
- Create (tests): `apps/api/test/password-reset.test.ts`

**Interfaces (exact).** Of `@prb/notify`:
`OtpService.requestOtp(input: OtpTarget & { ip: string }): Promise<OtpRequestResult>`,
`OtpService.verifyOtp(input: OtpTarget & { code: string; ip: string }): Promise<OtpVerifyResult>`.

```ts
// apps/api/src/account/password-reset/decoy.ts
// A mobile number of the valid form for a registration number with no account: '6' and 9 digits
// from the HMAC-SHA256 with the key of 'reset-decoy:<registration number>' (the first 8 bytes as
// a number, modulo 10^9, with zeros in front).
export function decoyMobile(hmacKey: string, registrationNo: string): string;

// password-reset.service.ts
// The mobile number that the OTP calls use for a login text, and the service for it.
resolve(login: LoginId): Promise<{ mobile: string; account: CandidateAccount | undefined; service: OtpService }>;
```

`resolve`: an account gives its mobile number and `runtime.otp`. A mobile login with no account
gives that mobile number and `runtime.otp` (the service makes the decoy). A registration number
with no account gives `decoyMobile(...)` and `runtime.otpDecoy`.

Exact rules (all public, under `/candidate/v1`):

- **`POST /password-reset/otp`**, body `{ login, botCheck? }` (strict). `parseLogin` fails: `400`.
  Then `enforceBotCheck(..., 'otp_request', body.botCheck)`: `428`. Then
  `service.requestOtp({ purpose: 'password_reset', channel: 'sms', recipient: mobile, ip })`:
  `limited` gives `429` with `Retry-After`; else `202` with the body `ACC` (the values of the
  result). No answer has a mobile number.
- **`POST /password-reset/verify`**, body `{ login, code }` (`code` matches `^[0-9]{6}$`).
  `service.verifyOtp(...)`: `limited` gives `429`; not verified gives `422` `otp_invalid`; else
  `200` `{ "verified": true, "verificationToken" }`.
- **`POST /password-reset/complete`**, body `{ login, verificationToken, newPassword }`. The
  order:
  1. `parseLogin`: `400`. `normalizePassword(newPassword)`: `422` with the code.
  2. `findAccountByLogin`. With an account: `checkPasswordRules` with its name, mobile number and
     date: `422` `password_personal_data`. The token is not consumed.
  3. `service.consumeVerification({ purpose: 'password_reset', channel: 'sms', recipient: mobile, token })`
     (with the `resolve` values): false, or no account, gives `422` `verification_invalid`.
  4. `hasher.hash`, then `withAudit` with
     `anonymousAuditContextOf(req, { action: 'account.password_reset', objectType: 'candidate_account', objectId: account.id })`
     and `updatePasswordHash(trx, { id, passwordHash, now, expected: { mobile: account.mobile }, setChangedAt: true })`.
     A result `false` (the mobile number changed in the meantime) throws inside the transaction,
     so that no `audit_event` row stays, and gives `422` `verification_invalid`.
  5. `sessions.endAll(account.id)`, `attempts.clear(accountSubject(account.id))`, `sendNotices`
     with `account_security_notice_sms` to the mobile number (purpose `account_security_notice`),
     1 log line `password_reset_completed` with `accountId`. Answer `204`.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/password-reset.test.ts`.
  - `it('TC-R1-06-40 a solution does not remove an R1-05 limit, and the reset request has the bot check', ...)`:
    `BOT_CHECK_IP_FREE=1`. (a) on `O`: 6 requests `(registration, sms, 9876500003)` from `IPA` at
    `T0`, `T0+60`, ..., `T0+300`, each with a new solution: 1 to 5 give `202`, the 6th `429`
    `too_many_requests`. (b) `POST /password-reset/otp` `{"login":"9876500001"}` from `IPB` 2
    times, the second without `botCheck`: `202`, then `428`.
  - `it('TC-R1-06-69 a password reset with an OTP changes the password and writes the audit rows', ...)`:
    `202` `ACC`; `200` with a token; `204` (from `IPA` with `UA`). A login with `P1` gives `401`,
    with `P3` `200`. 1 `audit_event` `account.password_reset` (`actor_role` `anonymous`,
    `actor_id` null, `object_id` the ID of `A1`, `ip` `203.0.113.7`); 1 `audit_change` `UPDATE`
    with the marker `changed` `true`. After `idle()`, `FS` has the notice with `dltTemplateId`
    `1007000000000000015` to `+919876500001`. No answer, message or log line has `P3`.
  - `it('TC-R1-06-70 a reset request with a registration number, and no answer shows an account', ...)`:
    (a) `WBPRB26R0000001` and (b) `WBPRB26R0009999` give `202` with the same text `ACC`; `FS` has
    1 OTP message, to `+919876500001`; (c) `ananya@example.test` and `free@example.test` each
    give `400` `bad_request` with the same body without the request ID, no `otp:state:*` key more,
    no message. The verify for (b) with `123456` gives `422` `otp_invalid`; the verify for (a)
    with the right code gives `200`. Also: a second request for (a) and for (b) at the same
    clock each give `429` with the same `Retry-After` (the decoy has the same cooldown).
  - `it('TC-R1-06-71 only the reset token of the same account completes, 1 time, before its end', ...)`:
    (a), (b), (e), (f) `422` `verification_invalid`; (c) `422` `password_personal_data`, and
    `T1` completes after it in (d); (d) `204` at `T0+599`; (g) `400`. Only (d) changes the hash.
  - `it('TC-R1-06-73 a reset ends all sessions and removes the lock', ...)`: `K1`, `K2`, `K3`
    give `401` after the reset; Redis has no `sess:*` key of `A1`; a login with `P3` gives `200`
    at the same clock.
  - `it('TC-R1-06-74 2 completes with 1 token at the same time change the password 1 time', ...)`:
    1 `204` and 1 `422` `verification_invalid`; the repeated first request gives `422`; the hash
    verifies only the password of the `204` request; 1 `audit_event` `account.password_reset`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/password-reset.test.ts
  ```

  Expected: `POST /candidate/v1/password-reset/otp` gives `404`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-40, TC-R1-06-69, TC-R1-06-70, TC-R1-06-71, TC-R1-06-73, TC-R1-06-74"`

- [ ] **Step 4: Write the code.** The module, the 3 routes, the service, the decoy.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test`. Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(api): password reset with OTP"`

---

## Task 14: Password change

**Depends on:** Task 10. **Parallel with:** Tasks 11, 13, 15.

**Files:**

- Modify: `apps/api/src/account/password/password.module.ts`
- Create: `apps/api/src/account/password/password.controller.ts`, `password.service.ts`, `password.dto.ts`
- Create (tests): `apps/api/test/password-change.test.ts`

**Interfaces (exact):**

```ts
// password.service.ts
// Returns the new session token. Throws CodedHttpException: 429 too_many_requests, 422
// current_password_wrong, 422 password_too_short | password_too_long | password_personal_data.
change(input: { currentPassword: string; newPassword: string }, req: Request): Promise<{ token: string }>;
```

Exact rules of **`PUT /account/password`** (session; the guard checks the cookie and the
`Origin`), body `{ currentPassword, newPassword }` (strict; each a string of at most 512 UTF-16
units). The order:

1. `findAccountById(sessionUser.id)`.
2. `attempts.take(accountSubject(id))`: not allowed gives `429` with `Retry-After`.
3. `hasher.verify(account.passwordHash, NFC of currentPassword)`: false: `attempts.fail`, then
   `422` `current_password_wrong`. True: `attempts.succeed`.
4. `normalizePassword(newPassword)` and `checkPasswordRules(...)`: `422` with the code.
5. `hasher.hash`, then `withAudit` with
   `auditContextOf(req, { action: 'account.password_change', objectType: 'candidate_account', objectId: id })`
   and `updatePasswordHash(trx, { id, passwordHash, now, expected: { passwordHash: account.passwordHash }, setChangedAt: true })`.
6. `sessions.rotate(req.sessionRecord)`, the new session cookie, `sendNotices` with
   `account_security_notice_sms` to the mobile number, 1 log line `password_changed` with
   `accountId`. Answer `204`.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/password-change.test.ts`.
  - `it('TC-R1-06-07 a password change writes the marker and never the hash', ...)`: after
    `PUT /account/password` from `P1` to `P3`: 1 new `audit_change` with `table_name`
    `candidate_account`, `operation` `UPDATE`, `row_key` `{ id: <ID of A1> }`;
    `old_row.password_hash` and `new_row.password_hash` are both
    `{"redacted":true,"changed":true}`; `new_row.password_changed_at` is the clock of the change.
    The text of all rows of `audit_change` and `audit_event` (as JSON) does not contain
    `$argon2id$`, `P1` or `P3`. The stored `password_hash` starts with `$argon2id$`.
  - `it('TC-R1-06-65 a request that changes data needs the Origin of the portal', ...)`: (a)
    `Origin: https://evil.example` and (b) no `Origin`: `403` `forbidden`, and a login with `P1`
    still gives `200`; (c) the origin of the portal: `204`. `GET /account` with the header of (a)
    gives `200`.
  - `it('TC-R1-06-75 a password change ends the other sessions and gives a new token', ...)`:
    `204` with a `Set-Cookie` of a new token `K1'`; `K1'` gives `200`; `K1` and `K2` give `401`.
    1 `audit_event` `account.password_change` (`actor_role` `candidate`, `actor_id` the ID of
    `A1`); 1 `audit_change` with the marker. After `idle()`, `FS` has the notice to
    `+919876500001`.
  - `it('TC-R1-06-76 a wrong current password uses the counter of the login', ...)`: (a) 5 times
    `P2`: each `422` `current_password_wrong`; (b) `P1` and `P3`: `429` `too_many_requests`;
    after `at(901)` and a new login: (c) `P1` and `ananyamondal`: `422` `password_personal_data`;
    (d) no cookie: `401`. The stored hash is the same after (a) to (d).

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/password-change.test.ts
  ```

  Expected: `PUT /candidate/v1/account/password` gives `404`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-07, TC-R1-06-65, TC-R1-06-75, TC-R1-06-76"`

- [ ] **Step 4: Write the code.** The module, the route, the service.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test`. Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(api): password change"`

---

## Task 15: Change of mobile number or e-mail address with 2 OTPs

**Depends on:** Task 10. **Parallel with:** Tasks 11, 13, 14.

**Files:**

- Modify: `apps/api/src/account/contact-change/contact-change.module.ts`
- Create: `apps/api/src/account/contact-change/contact-change.controller.ts`, `contact-change.service.ts`, `contact-change.dto.ts`
- Create (tests): `apps/api/test/contact-change.test.ts`

**Interfaces (exact):**

```ts
// contact-change.dto.ts
export class ContactOtpDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsIn(['old', 'new']) target!: 'old' | 'new';
  @IsString() @MaxLength(320) newValue!: string;
}
export class ContactVerifyDto extends ContactOtpDto {
  @IsString() @Matches(/^[0-9]{6}$/) code!: string;
}
export class ContactChangeDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsString() @MaxLength(320) newValue!: string;
  @IsString() @Length(1, 100) oldToken!: string;
  @IsString() @Length(1, 100) newToken!: string;
}

// contact-change.service.ts
// Returns the new session token for a change of mobile, and null for a change of e-mail.
change(input: ContactChangeDto, req: Request): Promise<{ token: string | null }>;
```

Exact rules (all with a session, under `/candidate/v1/account`). In each route: `newValue` is
`normalizeRecipient(channel, newValue)` (a failure gives `400`), and a `newValue` equal to the
value of the account gives `400` `bad_request`, before any OTP call. The old value is always the
value of the account from `findAccountById(sessionUser.id)`: no body field gives it.

- **`POST /contact-change/otp`**: the recipient is the old value (`target` `old`) or `newValue`
  (`target` `new`). `runtime.otp.requestOtp({ purpose: 'contact_change', channel, recipient, ip })`:
  `limited` gives `429`; else `202` `ACC`. No bot check. A taken new value gives the same `ACC`.
- **`POST /contact-change/verify`**: `runtime.otp.verifyOtp(...)` for the same recipient: `429`,
  `422` `otp_invalid`, or `200` `{ "verified": true, "verificationToken" }`.
- **`POST /contact-change`**: the order:
  1. Consume `oldToken` for `(contact_change, channel, old value)` and `newToken` for
     `(contact_change, channel, newValue)`. Always consume the 2 tokens. One false gives `422`
     `verification_invalid`.
  2. `withAudit` with
     `auditContextOf(req, { action: 'account.contact_change', objectType: 'candidate_account', objectId: id, oldValue: { [field]: old }, newValue: { [field]: newValue } })`
     (`field` is `mobile` or `email`) and
     `updateContact(trx, { id, channel, oldValue: old, newValue, now })`. A result `false` throws
     inside the transaction and gives `422` `verification_invalid`. `AccountConflictError` gives
     `409` `account_exists`.
  3. A change of mobile: `sessions.rotate(req.sessionRecord)` and the new session cookie. A
     change of e-mail: no session changes.
  4. `sendNotices` (purpose `account_security_notice`): for a change of mobile,
     `account_security_notice_sms` to the old number and to the new number; for a change of
     e-mail, `account_security_notice_sms` to the mobile number of the account and
     `account_security_notice_email` to the old address. 1 log line `contact_changed` with
     `accountId` and `channel`. Answer `204`.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/contact-change.test.ts`.
  - `it('TC-R1-06-77 the OTP of a contact change needs a session, and the server gives the old value', ...)`:
    (a) target `old`: `202` `ACC`; after `idle()`, `FS` has 1 message to `+919876500001` with the
    `dltTemplateId` of `otp_contact_change_sms` (`1007000000000000013`); (b) target `new`: `202`
    (after `at(60)` when the cooldown of the recipient applies), 1 message to `+919876500003`;
    (c) no cookie: `401`; (d) the extra key `oldValue`: `400`; (e) on `O`,
    `POST /candidate/v1/otp/request` with the purpose `contact_change`: `400`. No answer text
    has a 6-digit code of a sent message.
  - `it('TC-R1-06-78 a change of mobile number with 2 OTPs', ...)`: `204`; `GET /account` gives
    `mobile` `9876500003`; a login with `9876500001` gives `401`, with `9876500003` `200`; the
    new cookie of the answer gives `200`, `K1` and `K2` give `401`; 1 `audit_event`
    `account.contact_change` with `actor_role` `candidate`, `old_value`
    `{ mobile: '9876500001' }` and `new_value` `{ mobile: '9876500003' }`; 1 `audit_change`
    `UPDATE`; after `idle()`, `FS` has the notice to `+919876500001` and to `+919876500003`.
    (The test-case row says "`K1` stays valid (with a new token)": the session of `K1` goes on
    with the new token.)
  - `it('TC-R1-06-79 1 right OTP of 2 is not enough', ...)`: (a) and (b) `400`; (c) to (g) `422`
    `verification_invalid`; after each, `A1` has `mobile` `9876500001` and no `audit_event`
    `account.contact_change` exists. New tokens for each step.
  - `it('TC-R1-06-80 a change of e-mail address, and a taken address gives 409 only after the 2 OTPs', ...)`:
    the 2 OTP requests give `202` with the same text `ACC`, and `FE` has 1 code for each
    address; (a) `409` `account_exists`, `TO1` and `TN1` are consumed, `A1` and `A2` are the
    same, no `audit_event`, the answer has no data of `A2`; (b) `400` `bad_request`, and `TO2`
    and `TN3` still consume after it (use new tokens for (c) then); (c) `204`, `email`
    `ananya.m@example.test`, `K1` and `K2` give `200`, 1 `audit_event` with `old_value`
    `{ email: 'ananya@example.test' }` and `new_value` `{ email: 'ananya.m@example.test' }`;
    after `idle()`, `FS` has the notice to `+919876500001` and `FE` has the notice to
    `ananya@example.test`.
  - `it('TC-R1-06-81 the mobile number and the e-mail address are unique, also at the same time', ...)`:
    (a) `409`; (b) `400`; (c) 1 `204` and 1 `409`, 1 row with `9876500003`, 1 `audit_event` for
    (c); (d) 1 `204` and 1 `409`, 1 row with `new@example.test`, 1 `audit_event` for (d). No
    answer text has `23505`, `duplicate key` or `_key`.
  - `it('TC-R1-06-82 the same change request 2 times changes 1 time', ...)`: `204`, then `422`
    `verification_invalid` (send the second request with the new cookie); 1 `audit_event`
    `account.contact_change`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter api exec vitest run test/contact-change.test.ts
  ```

  Expected: `POST /candidate/v1/account/contact-change/otp` gives `404`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-06-77, TC-R1-06-78, TC-R1-06-79, TC-R1-06-80, TC-R1-06-81, TC-R1-06-82"`

- [ ] **Step 4: Write the code.** The module, the 3 routes, the service.

- [ ] **Step 5: Run all tests.** `pnpm --filter api test`. Expected: all pass.

- [ ] **Step 6: Commit.** `git commit -m "feat(api): change of mobile number or e-mail address with 2 OTPs"`

---

## Task 16: Checks across the routes, the full API flows and the documents

**Depends on:** all other tasks.

**Files:**

- Create (tests): `apps/api/test/account-routes.test.ts`, `apps/api/test/account-secrets.test.ts`, `apps/api/test/e2e/account-flows.e2e.test.ts`
- Modify: `apps/api/package.json` (devDependencies for the object store of the daily copy, as `packages/audit/package.json` has them, if they are not there)
- Modify (docs): `README.md` (the section "Candidate accounts": the routes, the error codes, the session rules, the bot check, the Redis keys, the audit actions, the log events, the notices), `ROADMAP.md` (only the row R1-06; the lead agent)
- Modify (product code): only to repair a failure that a test of this task finds. Then the failing test is first.

**Interfaces:** no new interface. The tests use `checkAuditChain(options: ChainCheckOptions): Promise<ChainCheckResult>`
and `runAuditDailyCopy(deps: AuditDailyCopyDeps): Promise<{ entries: AuditCopyEntry[] }>` of
`@prb/audit`, and `startObjectStore` of `@prb/testing`, as `packages/audit/test/daily-copy.test.ts`
and `packages/audit/test/chain-check.test.ts` use them. Copy the options from these 2 files.

- [ ] **Step 1: Write the tests.**
  - `apps/api/test/account-routes.test.ts`:
    - `it('TC-R1-06-58 each route of the candidate group needs a session, except the fixed public list', ...)`:
      read the routes from the Express router (the function `routesOf` of
      `apps/api/test/no-otp.test.ts`). Send each route a valid body with no cookie. The routes
      that do not answer `401` are exactly: `GET /health`, `GET /candidate/v1/meta`,
      `POST /candidate/v1/bot-check/challenge`, `POST /candidate/v1/registration/start`,
      `POST /candidate/v1/registration/email`, `POST /candidate/v1/registration/complete`,
      `POST /candidate/v1/session`, `POST /candidate/v1/password-reset/otp`,
      `POST /candidate/v1/password-reset/verify`, `POST /candidate/v1/password-reset/complete`.
      The full sorted list of the routes is equal to a fixed list of 20 routes (the 10 above and
      `GET /candidate/v1/session`, `POST /candidate/v1/session/extend`,
      `DELETE /candidate/v1/session`, `GET /candidate/v1/account`,
      `PUT /candidate/v1/account/password`, `POST /candidate/v1/account/contact-change/otp`,
      `POST /candidate/v1/account/contact-change/verify`,
      `POST /candidate/v1/account/contact-change`, and no other). No path contains `aadhaar`.
      The admin group has only `GET /admin/v1/meta` and `GET /health`.
    - `it('TC-R1-06-66 an ID from the browser has no effect', ...)`: with `K1` of `A1`: (a)
      `GET /candidate/v1/account/<ID of A2>` gives `404`; (b)
      `POST /account/contact-change/otp` with the extra key `accountId` gives `400`; (c)
      `PUT /account/password` with the extra key `registrationNumber` gives `400`. The rows of
      `A1` and `A2` are the same; `FS` and `FE` have no new message; no answer text has
      `9876500002`, `rahaman@example.test` or `SK. RAHAMAN`.
    - `it('TC-R1-06-72 a reset token of an old mobile number is refused', ...)`: `T1` and `T1b`
      for `9876500001`; `A1` changes its mobile number to `9876500004` (the routes of Task 15);
      `POST /password-reset/complete` with `login` `9876500001`, `T1`, `P3`, and with
      `WBPRB26R0000001`, `T1b`, `P3`: each `422` `verification_invalid`; the hash of `A1` is the
      same; no `audit_event` `account.password_reset`.
  - `apps/api/test/account-secrets.test.ts`:
    `it('TC-R1-06-87 no secret and no full personal value in a log, an answer, an audit row or Redis', ...)`:
    with log recorders on `O`, `C` and `W`: run the steps of TC-R1-06-88 and TC-R1-06-89 through
    the world (fake clock), and 1 wrong step for each route (a wrong code, a wrong password, a
    used token, a bad bot-check solution). Collect: all log lines, all answer bodies and headers
    (without the `Set-Cookie` of the session), the JSON of all rows of `audit_event`,
    `audit_change` and `notification_log`, `dumpRedis`, and each file under a folder
    `__snapshots__` of `apps/api/test` and `apps/otp/test` (0 files is correct). The secrets are:
    `P1` to `P4`, `$argon2id$`, each OTP code of the test, each verification token, each
    `registrationId`, each session token, each challenge signature. `expectNoSecret` passes for
    each text. The log lines do not contain `9876500003`, `9876500004`, `ananya@example.test`,
    `অনন্যা`, `ANANYA` or `2003-08-14`. No answer body contains a 6-digit code that was sent.
    Each error body has exactly the keys `error` and `requestId`. (Redis holds the name, the
    date and the mobile number of a draft in clear, and the audit rows hold the mobile number
    and the e-mail address: they are not secrets of this check.)
  - `apps/api/test/e2e/account-flows.e2e.test.ts` (`useAccountWorld({ realClock: true })`; `O`
    and `C` listen on real ports of `127.0.0.1`; each step is a `fetch`; `W` is in the test
    process; the tests of the file run in order):
    - `it('TC-R1-06-88 registration, log out and log in over HTTP', ...)`: the steps of the test
      case with the name `B1`. Each step has the status of its test case. The registration
      number matches `^WBPRB26R[0-9]{7}$`. `GET /account` gives the name `অনন্যা মণ্ডল`, the mobile
      number `9876500003` and the e-mail address. `FS` and `FE` have the 2 OTP messages and the 2
      notices. 1 `audit_event` `account.register`. After `world.pg.link()`, `checkAuditChain` for
      `prb_central` gives no break.
    - `it('TC-R1-06-89 password reset and change of mobile number over HTTP', ...)`: new apps
      with `BOT_CHECK_DIFFICULTY_BITS=8` and `BOT_CHECK_IP_FREE=1` on the same PostgreSQL and
      Redis. The reset steps give `202`, `200`, `204`; the login with `P3` gives `200`; the
      change gives `204`; the login with `9876500004` gives `200`, with `9876500003` `401`. The
      new `audit_event` rows are `account.password_reset` then `account.contact_change`. `FS` has
      3 messages with the `dltTemplateId` `1007000000000000015`.
    - `it('TC-R1-06-11 a direct SQL change of the hash has the marker, and the chain and the copy are correct', ...)`:
      after the 2 flows: as `prb_migrator` in 1 transaction with `prb.actor_id` `dba-test` and
      `prb.reason` `test` (`set_config(..., true)`), an `UPDATE` of `password_hash` of the
      account (a new text of the Argon2id form). 1 new `audit_change` with `db_user`
      `prb_migrator` and the marker `{"redacted":true,"changed":true}` in `old_row` and
      `new_row`. After the link, `checkAuditChain` gives no break. `runAuditDailyCopy` with a
      clock of the next IST day copies the day to the test object store: each copied line of
      `audit_change` with `table_name` `candidate_account` has the marker for `password_hash`,
      and no copied line contains `$argon2id$`.

- [ ] **Step 2: Run the tests.**

  ```sh
  pnpm --filter api exec vitest run test/account-routes.test.ts test/account-secrets.test.ts test/e2e/account-flows.e2e.test.ts
  ```

  Expected: these tests check the work of Tasks 1 to 15 together. A test that passes at once is
  correct here: write "guard tests" in the commit message. A test that fails shows a fault:
  keep the failing test, commit it as red, then repair the product code.

- [ ] **Step 3: Commit the tests.** `git commit -m "test(red): TC-R1-06-11, TC-R1-06-58, TC-R1-06-66, TC-R1-06-72, TC-R1-06-87, TC-R1-06-88, TC-R1-06-89"`

- [ ] **Step 4: Repair each fault and write the documents.** `README.md`: the section "Candidate
      accounts" with the route table of the test-case notes, the error codes with their status,
      the session rules (Q3, Q9, the cookie text, the `Origin` rule), the bot check (the
      challenge form, the limits, the 3 routes with the check), the Redis keys of planner
      decision P13, the 5 audit actions, the 11 log events and `notice_enqueue_failed`, the 4
      notice templates with the fake DLT IDs, and the sentence that Aadhaar is not in this item
      (R1-12).

- [ ] **Step 5: Run the full gate commands.**

  ```sh
  pnpm install --frozen-lockfile
  pnpm lint && pnpm typecheck && pnpm format:check
  pnpm test:ci
  pnpm --filter otp test:timing:ci && pnpm --filter api test:timing:ci && pnpm --filter worker test:timing:ci
  ```

  Expected: all pass. Line coverage is 80 % or more in `@prb/accounts`, `@prb/bot-check`,
  `@prb/notify`, `@prb/db`, `@prb/http`, `api` and `otp`.

- [ ] **Step 6: Commit.** `git commit -m "docs: candidate accounts in the README"` (and a `fix:`
      commit for each repair of Step 4).

---

## R1-05 tests that change

The names of the tests keep their R1-05 IDs. Each change is in the task of the last column.

| R1-05 test                                 | File                                                                                                                  | Change                                                                                                                                                                                                                                                                                                                                     | Task |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| TC-R1-05-01                                | `packages/notify/test/config.unit.test.ts`, `apps/worker/test/config.test.ts`                                         | The default `otpTtlSeconds` is `600`.                                                                                                                                                                                                                                                                                                      | 1    |
| TC-R1-05-03 (OTP service)                  | `apps/otp/test/config.test.ts`                                                                                        | `production.otp.otpTtlSeconds` is `600`.                                                                                                                                                                                                                                                                                                   | 1    |
| TC-R1-05-03 (.env.example)                 | `packages/repo-tests/src/env-example.test.ts`                                                                         | The line is `# OTP_TTL_SECONDS=600`.                                                                                                                                                                                                                                                                                                       | 1    |
| TC-R1-05-12 and each test that reads `ACC` | `apps/otp/test/otp-world.ts`, `apps/otp/test/otp-delivery.test.ts`                                                    | `ACC` has `expiresInSeconds` `600`. The texts say "It is valid for 10 minutes."                                                                                                                                                                                                                                                            | 1    |
| TC-R1-05-23, TC-R1-05-34, TC-R1-05-50      | `packages/notify/test/otp-service.test.ts`, `apps/otp/test/otp-verify.test.ts`, `packages/notify/test/worker.test.ts` | The expiry times move from `T0+300` to `T0+600`. Do not set `OTP_TTL_SECONDS=300` in these tests: the default is the owner value. TC-R1-05-34 keeps `OTP_TTL_SECONDS=60` on purpose (its expired code; owner review 2 P2).                                                                                                                 | 1    |
| Template lists                             | `packages/notify/test/templates.unit.test.ts`                                                                         | The registry has 5 SMS and 5 e-mail templates.                                                                                                                                                                                                                                                                                             | 1    |
| TC-R1-05-73 (a), (b), (c), (d)             | `apps/otp/test/config.test.ts`, `apps/otp/test/timing/main.test.ts`                                                   | (a) the new fields (`portalOrigin` since owner review 2 I2); (b) and (d) the names are `NODE_ENV, OTP_PORT, REDIS_URL, OTP_DIRECTORY_DATABASE_URL, LOG_LEVEL, PORTAL_ORIGIN, OTP_HMAC_KEY, NOTIFY_JOB_KEY, BOT_CHECK_ADAPTER`; (c) `O` reads 1 database setting, `OTP_DIRECTORY_DATABASE_URL`, and no `CENTRAL_DATABASE_URL` and no group. | 6    |
| TC-R1-05-78 (.env.example)                 | `packages/repo-tests/src/env-example.test.ts`                                                                         | The sorted list of the names gets `SESSION_HMAC_KEY`, `BOT_CHECK_ADAPTER`, `BOT_CHECK_HMAC_KEY`, `PORTAL_ORIGIN`, `OTP_DIRECTORY_DATABASE_URL`, `PRB_OTP_DIR_PASSWORD`.                                                                                                                                                                    | 6    |
| TC-R1-05-75 (settings and package)         | `apps/api/test/no-otp.test.ts`                                                                                        | The candidate group reads the OTP settings (`config.candidate.otp`); `apps/api/package.json` has `@prb/notify`. The admin group starts with the R1-01 settings only.                                                                                                                                                                       | 6    |
| TC-R1-05-76 (package of `apps/otp`)        | `packages/repo-tests/src/notify-boundaries.test.ts`                                                                   | `apps/otp/package.json` still has no `nodemailer`, `pg`, `@prb/db` and `@prb/audit`. It can have `@prb/accounts` and `@prb/bot-check`.                                                                                                                                                                                                     | 6    |
| TC-R1-05-14, TC-R1-05-67                   | `apps/otp/test/otp-request.test.ts`, `apps/otp/test/otp-routes.test.ts`                                               | The body of `/otp/request` can have the key `botCheck`. A `botCheck` that is not an object gives `400`. Each other extra key still gives `400`. The service has the new route `POST /candidate/v1/bot-check/challenge`.                                                                                                                    | 8    |
| TC-R1-05-18, TC-R1-05-91                   | `apps/otp/test/otp-review-focus.test.ts`, `apps/otp/test/timing/otp-enumeration-timing.test.ts`                       | A second run with the real directory (`directory: 'real'`, accounts from `seedCandidateAccount`), with the text `(real directory)` in the name.                                                                                                                                                                                            | 8    |
| TC-R1-05-66 (API), TC-R1-05-75 (routes)    | `apps/api/test/no-otp.test.ts`                                                                                        | The candidate group has no route `/candidate/v1/otp/request` and `/candidate/v1/otp/verify` (`404`). It has the contact-change OTP routes behind the login and the public password reset routes. The admin group is as before.                                                                                                             | 9    |
| TC-R1-05-76 (API)                          | `packages/repo-tests/src/notify-boundaries.test.ts`                                                                   | The files of `apps/api/src` can import `@prb/notify`. No file of `apps/api/src` and `apps/otp/src` has a name of `SEND_PARTS`. Only `apps/worker/src` calls `startNotificationWorker(` and `createAdapters(`.                                                                                                                              | 9    |

The test-case file names TC-R1-05-01, -12, -23, -34, -50, -18, -91, -73 (c), -75, -76, -66, -14
and -67. The rows TC-R1-05-03, TC-R1-05-73 (a), (b), (d) and TC-R1-05-78 are more changes that
the code needs. The lead agent tells the test designer.

## CI and documents

- **CI (`.github/workflows/ci.yml`).** No change. The job `test` runs `pnpm test:ci` with Turbo
  for each workspace, so `packages/accounts` and `packages/bot-check` run without a new entry.
  The matrix of the job `build` has only the apps (`api`, `otp`, `worker`, `portal`, `console`);
  no new app comes. The job `dev-stack` builds `api...` and `otp...`, which now include the 2
  new packages. It runs `cli bootstrap` with the values of `.env.example`: thus
  `PRB_OTP_DIR_PASSWORD` must be in `.env.example` (Task 6). The step
  `pnpm --filter api test:timing:ci` runs the new timing test TC-R1-06-51.
  `packages/repo-tests/src/ci-workflow.test.ts` needs no change.
- **Images.** The image tests give the containers the new required settings (Task 6). If the
  image of `apps/api` has a Node.js version before 24.7.0, `crypto.argon2` is missing: then
  change the pinned image digest of the Dockerfiles (tag and digest together, as the comment of
  `ci.yml` says).
- **Documents (definition of done "Docs").** `.env.example` and the settings tables of
  `README.md` (Task 6), the line of `OTP_TTL_SECONDS` (Task 1), the section "Candidate accounts"
  and the runbook order `cli bootstrap` before `cli migrate` (Tasks 6 and 16).

## Notes for the lead agent

1. **Test-case file.** These texts of the test-case file do not agree with this plan. The test
   designer changes them (the planner writes only the plan):
   - Notes, "Data (proposal)": the migration is `0006_audit_redaction` (central and drive) and
     `0007_candidate_account` (planner decision P1). The problem row of the trigger check is
     `audit_record_change`, `redaction_list_changed` (as TC-R1-06-10 says).
   - Notes, "Settings": `PRB_OTP_DIR_PASSWORD` (only `cli bootstrap`) is new. `BOT_CHECK_ADAPTER`
     has no default (P6).
   - Notes, "Notices": the template `account_security_notice_email` (P5).
   - Conventions: `W` is `startNotificationWorker` in the test process, also in the `e2e` flows
     (P4). TC-R1-06-88 and TC-R1-06-89 say "`O`, `C` and `W` as separate apps": `O` and `C` are
     2 apps on 2 ports; `W` is not the process of `apps/worker`.
   - "R1-05 test cases that change": add TC-R1-05-03, TC-R1-05-73 (a), (b), (d) and TC-R1-05-78.
2. **Open points (no design decision changes; the owner can change a value).**
   - P8 (the decoy mobile number for a registration number with no account). The decoy can be the
     number of a real person with no account. The effect is 1 cooldown of 60 s for that number,
     the same effect as a public OTP request for that number.
   - P9 (the name rule of the password needs 3 letters or more).
   - P2 (the digest of the full function body). A later item that changes
     `audit_record_change()` (for example R1-12 with the aadhaar columns) adds a pair to
     `AUDIT_REDACTED_COLUMNS`, writes a new migration file for the 2 database kinds, changes the
     digest, and adds a "required from this file on" flag in the runner, as `guardRequired`.
   - The roadmap row R1-06 still has the words "optional encrypted Aadhaar". The owner deferred
     this part to R1-12 (Q10). This plan may change only the state of the row.
   - Node.js 24.7.0 or later is necessary for `crypto.argon2`. `.nvmrc` says `24`. Task 5 sets
     `engines.node` to `>=24.7.0`. The planner did not read the Node.js documentation in this
     session: the implementer of Task 5 confirms the parameter names of `crypto.argon2` first.
   - The values with the mark **(proposed value)** in the test-case file are used as they are:
     `LOGIN_FAILURE_WINDOW_SECONDS` `900`, `REGISTRATION_DRAFT_TTL_SECONDS` `1800`, the NFC step
     of the password, the timing limits of TC-R1-06-51, and the draft that stays without an
     e-mail after a `409` (TC-R1-06-101).
3. **Deployment order.** `cli bootstrap` (with `PRB_OTP_DIR_PASSWORD`) must run before
   `cli migrate`, because `0007` grants `EXECUTE` to `prb_otp_dir`. The new migrations work with
   the old code (§17.1): the old code does not use the new table, and the new trigger function
   changes only the audit rows of `candidate_account`. The Redis of `REDIS_URL` must run with
   `maxmemory-policy noeviction` (owner review 3): the keys `sess:gen:<h>` have no TTL, and an
   evicted generation would let a value come back (README, runbook 10).
4. **Format.** Run `pnpm exec prettier --write docs/superpowers/plans/items/R1-06-candidate-accounts.md`
   before the commit of this plan.

## Design conflicts

None. Each test case has a task. The plan changes no decision of the design.

These differences from the words of the design are owner decisions of 2026-12-08, not conflicts:

- §7 and §16 "Aadhaar ... encrypted": deferred to R1-12 (owner answer Q10).
- §16.1 "must pass a CAPTCHA": an own proof-of-work challenge, with no third party.
- §14.1 "The API logs each action of each user": a login, a failed login, a lock and a log out
  write log lines only, and no PostgreSQL row (sessions and counters are in Redis).
- §14.2 "write each change to a history table": for the columns of the redaction list, the
  history row holds a marker and not the value.
- §5.2 and R1-05 O1 "the OTP routes are in the OTP service": the candidate group also uses the
  OTP service part for the routes behind the login and for the password reset (owner answer Q1).
- D1 (owner review 2): §16 "other sensitive fields are encrypted": the name, date of birth, mobile number and e-mail stay plain text in candidate_account. The managed database encryption at rest, the column rights and the audit log protect them. Field encryption is for Aadhaar and similar fields (R1-12).
