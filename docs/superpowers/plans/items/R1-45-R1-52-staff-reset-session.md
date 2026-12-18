# R1-45 Staff password reset with an OTP and R1-52 Staff session warning: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` or
> `superpowers:executing-plans` to do this plan task by task. The steps use the checkbox syntax
> (`- [ ]`). This plan is written in ASD-STE100 Simplified Technical English. Code, commands and
> names stay as they are.

**Goal:** A staff member who forgot the password sets a new password with a one-time code that
goes to the staff e-mail (R1-45). The reset gives no session, and the next sign-in still asks the
authenticator code. The admin console shows a warning before the idle end of the staff session,
and "Stay signed in" extends the session with a real request (R1-52).

**Architecture:** The admin group of the API gets 3 public routes
`/admin/v1/password-reset/{otp,verify,complete}`. They use the OTP service of `@prb/notify` with
the new purpose `staff_password_reset` (channel `email`), a staff recipient directory, 2 new limit
sets of the R1-46 store (`staff:reset:req:`, `staff:reset:ver:`) and `withAudit`. The staff runtime
gets the notification queue (the candidate pattern of `account.runtime.ts`); the worker sends the
new template with no code change. The session controller gets `GET /admin/v1/session` and
`POST /admin/v1/session/extend`. The console gets 2 pages (`/sign-in/forgot`,
`/sign-in/forgot/code`) and 1 client component `SessionWarning` in the shell, which uses the
`Modal` of `@prb/ui` in a new alert variant.

**Tech Stack:** NestJS, Kysely and PostgreSQL 16, Redis 7 (ioredis, Lua), BullMQ, `@prb/notify`,
`@prb/staff`, `@prb/audit`, Next.js 16 (`apps/console`), `@prb/ui`, Vitest, Testcontainers,
Playwright with `page.clock` and `axe`.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §10, §14, §16.
**Test cases:** `docs/superpowers/plans/items/R1-45-R1-52-staff-reset-session.test-cases.md`
(75 cases). **Roadmap rows:** R1-45 and R1-52. **Branch:** `item/R1-45-R1-52-staff-reset-session`.

---

## Global Constraints

These rules come from the build plan (Global Constraints), `docs/process/delivery.md` and the lead
brief. Each task obeys them.

- TDD for each task (`delivery.md` §2 step 4): the failing tests, the `test(red)` commit, the code,
  the passing tests, the code commit. The name of each test starts with its test case ID.
- Each commit ends with the `Co-Authored-By` line of the lead brief. No merge, no rebase, no
  force-push, no push to `main`.
- Do not change `.github/workflows/ci.yml`, an existing migration or an existing text key. Add new
  keys only.
- **This item has no migration.** The audit actions are free text (no CHECK constraint and no list
  in code). The directory reads `staff_account` with the login `prb_app`. If a task finds that it
  needs a migration, stop and tell the lead: the number is central `0028` (`0027` and `0029` are
  reserved).
- Never write an OTP code, a verification token, a password, a password hash, an e-mail address or
  a signed link to a log line, an audit row, a metric or a Redis key or value. A log line can have
  the account ID, the request ID, the IP address and a result word.
- Each secret value of dev and test starts with `fake-`. Do not print a real secret.
- Each data change writes an audit row with `withAudit` (design §14). Each route has exactly 1
  access marker, and the server checks the login and the permission (design §16).
- The console is English only (`apps/console/lib/messages.ts`). Add the new texts in English.
- In the console, only `lib/admin-api.client.ts` and `lib/admin-api.server.ts` call `fetch(`, and
  only `lib/console-env.ts` reads `process.env`. No console source has a name that matches
  `/\bSTAFF_(SESSION|TOTP|PENDING|LOGIN|FIRST)_[A-Z_]+/` (TC-R1-24-02) and no `NEXT_PUBLIC_` name.
- In `ROADMAP.md`, change only the rows R1-45 and R1-52.
- Coverage of new code: 80 % or more. Static checks (lint, types, format) pass.

## Review Focus

No line of the build plan Review Focus names R1-45 or R1-52. Review Focus 5 (owner R1-05) applies
to the reset, and the reviewer checks these points:

1. **No account enumeration (Review Focus 5).** The request, the verify and the `429` give the
   same status, body, header names and Redis work for a known e-mail, an unknown e-mail, a disabled
   account, a `vle_operator` account and an account with no 2FA (TC-R1-45-11, -12, -16, -17, -24,
   -61). Test step: Task 4 step 1 and Task 5 step 1.
2. **The reset gives no session and never skips the 2FA** (TC-R1-45-30, -39, -40, -64).
3. **No secret in a log, a row, a metric, Redis, a URL or the browser storage** (TC-R1-45-15, -45,
   -64, TC-R1-52-18).
4. **A background request never moves the idle end; the extend is a real action with an audit
   row; a failed audit write does not extend** (TC-R1-52-10, -13, -17, -32).
5. **The dialog is accessible** (TC-R1-52-30, -38) and the new pages pass `axe` (TC-R1-45-63).

## Planner decisions (read before the tasks)

| No. | Decision                                                                                                                                                                                                                                                                           | Reason                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | The console setting has the name `CONSOLE_SESSION_WARNING_SECONDS` (30 to 600, default 120), not `STAFF_SESSION_WARNING_SECONDS`.                                                                                                                                                  | The proposed name matches the forbidden pattern of TC-R1-24-02 in the console sources.                                                     |
| P2  | The route `POST /admin/v1/password-reset/otp` stays. The existing tests TC-R1-05-66 and TC-R1-05-75 change (Task 3 and Task 4).                                                                                                                                                    | The lead brief keeps the route names. The 2 tests said "the admin group has no OTP route and no OTP setting"; this item changes that fact. |
| P3  | The admin group reads `OTP_HMAC_KEY`, `NOTIFY_JOB_KEY`, the `OTP_*` settings and `REDIS_QUEUE_URL` (`loadOtpConfig`). The field is `ApiConfig.staffOtp`. `NOTIFY_JOB_KEY` must have the value of the worker.                                                                       | The OTP service and the notifier need them.                                                                                                |
| P4  | The staff recipient directory is `createStaffRecipientDirectory(db)` in the API, with the pool of the staff runtime (login `prb_app`). No SQL function, no new login, no migration.                                                                                                | The admin group already reads `staff_account` with `prb_app`. The service `apps/otp` never gets a staff directory. TC-R1-45-48 changes.    |
| P5  | The limit keys have the names of the R1-46 store: `staff:reset:req:a:<64 hex>`, `staff:reset:req:p:<64 hex>` (and `m:`, `u:`), the same for `staff:reset:ver:`.                                                                                                                    | `loginLimitKeys` adds the kind letter. TC-R1-45-02 (d) changes.                                                                            |
| P6  | The tests of this item make `PD1`, `PB1`, `PF1` with `w.seedAccount(...)`. `SEEDS` of `apps/api/test/staff-world.ts` does not change. The name of `PA1` in the API seed is `ARUP SEN`.                                                                                             | A new entry in `SEEDS` can change the counts of earlier tests. TC-R1-45-31 changes.                                                        |
| P7  | The session routes use `@StaffSession({ whenPasswordMustChange: true })`. The extend route also has the new marker `@NoSessionTouch()`: the guard does not touch, and the handler touches after the audit commit.                                                                  | TC-R1-52-17: a failed audit write must not move the end. The guard touches before the handler today.                                       |
| P8  | The warning dialog is the `Modal` of `@prb/ui` with new optional properties (alert variant).                                                                                                                                                                                       | The test cases need `role="alertdialog"`, `aria-describedby`, 2 focus stops and a button "Sign out". The console must not add `.rb-` CSS.  |
| P9  | The 2 reset pages share their state (the e-mail and the token) in the memory of 1 client provider in `app/sign-in/forgot/layout.tsx`. Nothing goes to a URL or to the browser storage. A direct load of `/sign-in/forgot/code` with no e-mail in memory goes to `/sign-in/forgot`. | TC-R1-45-64.                                                                                                                               |
| P10 | The e2e services get the code from a recorder notifier (`StaffAppOptions.notifier`) and a new control operation. They start no worker.                                                                                                                                             | `apps/console/e2e/admin/services.ts` has no worker and no e-mail adapter. The convention "memory e-mail adapter" changes.                  |
| P11 | `GET /health` of the admin group does not report the queue Redis (TC-R1-39-34 does not change).                                                                                                                                                                                    | Smallest change; open question 10.                                                                                                         |
| P12 | In the dialog of the absolute end (no "Stay signed in"), Escape does nothing.                                                                                                                                                                                                      | No action can extend that session.                                                                                                         |

## File structure

New files:

- `apps/api/src/staff/password-reset/reset-subject.ts`
- `apps/api/src/staff/password-reset/staff-directory.ts`
- `apps/api/src/staff/password-reset/staff-password-reset.dto.ts`
- `apps/api/src/staff/password-reset/staff-password-reset.service.ts`
- `apps/api/src/staff/password-reset/staff-password-reset.controller.ts`
- `apps/api/src/staff/session/session-life.ts`
- `apps/api/test/staff-reset-units.test.ts`, `staff-reset-world.ts`, `staff-reset-request.test.ts`,
  `staff-reset-verify.test.ts`, `staff-reset-complete.test.ts`, `staff-session-life.test.ts`
- `apps/console/lib/session-warning.ts`, `apps/console/lib/reset-forms.ts`
- `apps/console/components/session/SessionWarning.tsx`
- `apps/console/components/sign-in/ResetFlow.tsx`, `ForgotForm.tsx`, `ResetCodeForm.tsx`
- `apps/console/app/sign-in/forgot/layout.tsx`, `page.tsx`, `code/page.tsx`
- `apps/console/test/session-warning.test.ts`, `reset-forms.test.ts`, `session-shell.test.tsx`
- `apps/console/e2e/admin/password-reset.spec.ts`, `session-warning.spec.ts`
- `packages/repo-tests/src/staff-reset-docs.test.ts`

Changed files: `packages/notify/src/recipient.ts`, `otp/service.ts`, `templates.ts`;
`apps/api/src/config.ts`, `app.factory.ts`, `staff/staff.runtime.ts`, `staff/staff-core.module.ts`,
`staff/staff.guard.ts`, `staff/access.decorators.ts`,
`staff/session/staff-session.controller.ts`, `common/login-limit/login-limit.store.ts`,
`account/notices.ts`; `packages/staff/src/login-limit.ts`, `index.ts`;
`packages/testing/src/admin-env.ts`; `packages/ui/src/content/Modal.tsx`;
`apps/console/lib/console-env.ts`, `admin-api.client.ts`, `messages.ts`, `proxy.ts`,
`app/layout.tsx`, `app/sign-in/page.tsx`, `components/sign-in/SignInForm.tsx`,
`e2e/admin/services.ts`, `control.ts`; `README.md`, `.env.example`, `ROADMAP.md`; the test files
that the tasks name.

## Task order

| Task | Content                                                                 | Needs   | Can run in parallel with |
| ---- | ----------------------------------------------------------------------- | ------- | ------------------------ |
| 1    | `@prb/notify`: purpose, template, directory rule                        | none    | 2, 7, 8, 9               |
| 2    | API units: subject, limit prefixes, staff directory                     | none    | 1, 7, 8, 9               |
| 3    | Admin config and staff runtime: OTP service, queue, limits              | 1, 2    | 7, 8, 9                  |
| 4    | Route: reset request                                                    | 3       | 8, 9                     |
| 5    | Route: reset verify                                                     | 4       | 8, 9                     |
| 6    | Route: reset complete, steps after the reset, secrets                   | 5       | 8, 9                     |
| 7    | Session routes: read and extend                                         | none    | 1, 2, 3, 8, 9            |
| 8    | Console library: setting, plan, texts, client calls, forms              | none    | 1 to 7, 9                |
| 9    | `@prb/ui` `Modal`: alert variant                                        | none    | 1 to 8                   |
| 10   | Console: reset pages, link, proxy, e2e                                  | 6, 8    | 11                       |
| 11   | Console: `SessionWarning` in the shell, e2e                             | 7, 8, 9 | 10                       |
| 12   | Docs: README, runbook, `.env.example`, test-case files of earlier items | 1 to 11 | none                     |
| 13   | Gates and the ROADMAP rows                                              | 12      | none                     |

Tasks 4 and 7 each change the route lists of `apps/api/test/staff-routes.test.ts`. Merge Task 7
after Task 4, or tell the lead when the 2 changes conflict.

Commands: `pnpm --filter <package> exec vitest run <file>` for Vitest and
`pnpm --filter console exec playwright test <file>` for Playwright. If `package.json` of the
package has a script with other arguments for the same job, use the script.

---

## Task 1: `@prb/notify` purpose `staff_password_reset` and its e-mail template

**Files:** change `packages/notify/src/recipient.ts`, `packages/notify/src/otp/service.ts`,
`packages/notify/src/templates.ts`; tests `packages/notify/test/templates.unit.test.ts`, the unit
test file of the OTP service in `packages/notify/test/`, `apps/worker/test/notification-smtp.test.ts`.

**Interfaces:**

```ts
// recipient.ts
export const PURPOSES = ['registration', 'password_reset', 'contact_change', 'staff_password_reset'] as const;
export const PUBLIC_PURPOSES = ['registration', 'password_reset'] as const; // no change

// otp/service.ts, in requestOtp: the directory is asked for the 2 reset purposes
const send =
  target.purpose === 'password_reset' || target.purpose === 'staff_password_reset'
    ? await directory.hasAccount({ channel: target.channel, recipient: target.recipient })
    : true;

// templates.ts, in the e-mail list of templatesFor(otpTtlSeconds)
emailOtp('staff_password_reset', 'WBPRB Console: your code for password reset', <about text>, valid)
```

- [ ] **Step 1: write the failing tests.**
  - `TC-R1-45-01 PURPOSES has staff_password_reset and PUBLIC_PURPOSES does not`.
  - `TC-R1-45-01 the template otp_staff_password_reset_email`: for `templatesFor(600)`,
    `templatesFor(60)` and `templatesFor(659)` the template has the channel `email`, the variables
    `['code']` exactly, the subject `WBPRB Console: your code for password reset`, a text with
    `{{code}}`, and the text `It is valid for 10 minutes.` (600), `1 minute` (60), `10 minutes`
    (659). The text does not match `/https?:|www\./`. The templates `otp_password_reset_sms` and
    `otp_password_reset_email` are equal to a snapshot that the test takes from `main` (copy the 2
    objects into the test).
  - `TC-R1-45-01 the directory decides for staff_password_reset`: with a directory that gives
    `false`, `requestOtp({ purpose: 'staff_password_reset', channel: 'email', recipient, ip })`
    gives `status: 'accepted'` and the notifier gets no job; with `true`, the notifier gets 1 job
    with `templateCode` `otp_staff_password_reset_email` and `variables.code` that matches
    `/^[0-9]{6}$/`. `purpose: 'registration'` does not ask the directory.
  - Changed existing tests (TC-R1-05 template list cases): in `templates.unit.test.ts` each count
    of the e-mail templates gets 1 more (`EMAIL_TEMPLATES` `toHaveLength(7)` becomes `8`; change
    each other count that includes the e-mail OTP templates, near lines 297, 329 and 366).
  - `TC-R1-45-01 (worker) the worker sends otp_staff_password_reset_email` in
    `apps/worker/test/notification-smtp.test.ts`: add 1 job of the template to
    `pa1@prb.example.test` with `{ code: '123456' }`; Mailpit gets 1 message with the subject
    `WBPRB Console: your code for password reset` and the text `123456`.
- [ ] **Step 2: run.** `pnpm --filter @prb/notify exec vitest run test/templates.unit.test.ts`.
      Expected: the new tests fail (`staff_password_reset` is not in `PURPOSES`; the template is
      `undefined`); the changed counts fail.
- [ ] **Step 3: commit** `test(red): R1-45 notify purpose and template staff_password_reset`.
- [ ] **Step 4: write the code** of the Interfaces. Do not add the purpose to `PUBLIC_PURPOSES`
      (`apps/otp/src/otp/otp.dto.ts` accepts only those). Change the comment above `send`.
- [ ] **Step 5: run** the notify tests and `pnpm --filter worker exec vitest run
test/notification-smtp.test.ts`. Expected: pass.
- [ ] **Step 6: commit** `feat(notify): R1-45 purpose staff_password_reset and its e-mail template`.

## Task 2: API units: reset subject, limit prefixes, staff directory

**Files:** create `apps/api/src/staff/password-reset/reset-subject.ts`, `staff-directory.ts`;
change `packages/staff/src/login-limit.ts`, `packages/staff/src/index.ts`,
`apps/api/src/common/login-limit/login-limit.store.ts`; test
`apps/api/test/staff-reset-units.test.ts`.

**Interfaces:**

```ts
// packages/staff/src/login-limit.ts
export const STAFF_RESET_REQUEST_PREFIX = 'staff:reset:req:';
export const STAFF_RESET_VERIFY_PREFIX = 'staff:reset:ver:';

// login-limit.store.ts: only the type of LoginLimitDeps.prefix
prefix: 'login:lim:' | 'staff:lim:' | 'staff:reset:req:' | 'staff:reset:ver:';

// reset-subject.ts
// The normal form of the e-mail for the reset, or undefined when the text is not an e-mail that
// normalizeStaffEmail (@prb/staff) and normalizeRecipient('email', ...) (@prb/notify) both accept.
export function resetEmail(text: string): string | undefined;
// 'reset:' + HMAC-SHA256(hmacKey, email) in hex. email is a value of resetEmail.
export function resetSubject(hmacKey: string, email: string): string;

// staff-directory.ts
// true: active, a role that is not vle_operator (canLogIn of ../access-rule.js) and an active 2FA.
export function canResetStaffPassword(account: StaffAccount | undefined): account is StaffAccount;
// hasAccount gives true only for the channel 'email' and an account that canResetStaffPassword.
export function createStaffRecipientDirectory(db: Kysely<unknown>): RecipientDirectory;
```

- [ ] **Step 1: write the failing tests** in `staff-reset-units.test.ts`.
  - `TC-R1-45-03 resetSubject gives 1 subject for the spellings of 1 e-mail`: with the key
    `fake-reset-subject-key-000000000000`, `resetSubject(key, resetEmail(x)!)` is equal for
    `pa1@prb.example.test`, `PA1@PRB.Example.Test`, `'  pa1@prb.example.test  '` and
    `'pa1@prb.example.test\t'`. `pa2@prb.example.test` and `pa1@prb.example.tes` give 2 other
    values. Each subject matches `/^reset:[0-9a-f]{64}$/` and does not contain `pa1` or `@`.
    `resetEmail("pa1@prb.example.test'; drop table staff_account;--")`, `resetEmail('')`,
    `resetEmail('pa1')` and a text of 255 characters give `undefined`.
  - `TC-R1-45-02 (a)` to `(d)` with real Redis (Testcontainers), a fake clock and
    `createLoginLimit` with the 2 new prefixes and the defaults (5, 60, 900, 20, 60 and the default
    window): (a) request set, subject `S`: takes 1 to 5 from `IPA` at `T0` to `T0+4` are allowed
    and the 5th has a lock of 60 s in `locks`; `T0+5` from `IPA` gives
    `{ allowed: false, retryAfterSeconds: 59 }`; from `IPB` allowed. (b) 20 takes of `S2` from
    `ipn(1)` to `ipn(20)` at `T0`: the 20th has a lock of scope account and 60 s; `T0+1` from
    `ipn(21)` gives `retryAfterSeconds: 59`. (c) verify set: 5 takes, `succeed(S, IPA)`, then 4
    takes with no lock and the 5th with 60 s. (d) each key of the request set matches
    `/^staff:reset:req:[apmu]:[0-9a-f]{64}$/` and of the verify set
    `/^staff:reset:ver:[apmu]:[0-9a-f]{64}$/` (planner decision P5); a login set `staff:lim:` made
    before has the same dump after; no key or value contains `@`, `pa1`, `203.0.113`.
  - `TC-R1-45-48 the staff recipient directory` with real PostgreSQL and the accounts `PA1`, `PD1`
    (disabled), `VO1`, `PU3` (no 2FA): `hasAccount({ channel: 'email', recipient })` gives `true`
    for `pa1@prb.example.test` and for `resetEmail('PA1@PRB.EXAMPLE.TEST')`, and `false` for
    `pd1@…`, `vo1@…`, `pu3@…`, `nobody@…`; `hasAccount({ channel: 'sms', recipient: '9876500001' })`
    gives `false`. The directory of `apps/otp` (`createAccountRecipientDirectory`) gives `false`
    for `{ channel: 'email', recipient: 'pa1@prb.example.test' }` (planner decision P4).
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-reset-units.test.ts`.
      Expected: fail, the modules do not exist.
- [ ] **Step 3: commit** `test(red): R1-45 reset subject, reset limit sets and staff directory`.
- [ ] **Step 4: write the code.** The directory uses `findStaffByEmail(db, email)` of `@prb/staff`.
      `resetEmail` calls `normalizeStaffEmail`, then `normalizeRecipient('email', value)` in a `try`
      (a `NotifyError` gives `undefined`).
- [ ] **Step 5: run** the same command. Expected: pass.
- [ ] **Step 6: commit** `feat(api): R1-45 reset subject, reset limit prefixes and staff directory`.

## Task 3: admin config and staff runtime: OTP service, queue and limits

**Files:** change `apps/api/src/config.ts`, `apps/api/src/app.factory.ts`,
`apps/api/src/staff/staff.runtime.ts`, `apps/api/src/account/notices.ts`,
`packages/testing/src/admin-env.ts`, `apps/api/test/helpers.ts`; tests
`apps/api/test/no-otp.test.ts`, `packages/testing` test `admin-env.test.ts`,
`apps/api/test/staff-reset-units.test.ts`.

**Interfaces:**

```ts
// config.ts
export type ApiConfig = AppConfig & {
  candidate;
  staff?;
  helpdesk?;
  telemetry;
  staffOtp?: OtpConfig;
};
// the admin branch: staffOtp: loadOtpConfig(env)

// staff.runtime.ts
export interface StaffAppOptions {
  /* as today */ notifier?: (inner: Notifier) => Notifier;
}
export interface StaffConnections {
  centralDatabaseUrl: string;
  redisUrl: string;
  redisQueueUrl: string;
}
export interface StaffRuntime {
  /* as today */
  otpConfig: OtpConfig;
  notifier: Notifier;
  otp: OtpService; // createOtpService({ redis, config: otp, notifier, now, directory: createStaffRecipientDirectory(db) })
  resetRequestLimit: LoginLimit; // prefix STAFF_RESET_REQUEST_PREFIX, the STAFF_LOGIN_* values
  resetVerifyLimit: LoginLimit; // prefix STAFF_RESET_VERIFY_PREFIX, the STAFF_LOGIN_* values
}
export async function openStaffRuntime(
  config: StaffConfig,
  otp: OtpConfig,
  connections: StaffConnections,
  options?: StaffAppOptions,
): Promise<StaffRuntime & OnModuleDestroy>;

// notices.ts: only the type of the first parameter
export async function sendNotices(
  runtime: { notifier: Notifier },
  logger,
  notices,
  requestId,
): Promise<void>;
```

- [ ] **Step 1: write the failing tests.**
  - Changed existing test **TC-R1-05-75** (`no-otp.test.ts`): old "the admin group starts with no
    OTP setting and its config has no `otp`". New: `TC-R1-05-75 the admin group needs the OTP
settings`: `loadApiConfig` of the admin env with no `OTP_HMAC_KEY` (and then with no
    `NOTIFY_JOB_KEY`) gives a `ConfigError` whose `variables` has the name and whose message does
    not have a value; with `adminTestEnv()` the config has `staffOtp.otpTtlSeconds` 600,
    `otpMaxTries` 5, `verificationTtlSeconds` 600 and no key `otp`.
  - Changed existing test **TC-R1-25-66** (`admin-env.test.ts`): `adminTestEnv()` also has
    `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY`; each starts with `fake-` or is the fake value of
    `notifyTestEnv()`.
  - `TC-R1-45-02 (runtime) the staff runtime has the 2 reset limits and the OTP service`: start
    `M` with `w.m({ notifier })`; `runtime.resetRequestLimit.take('reset:x', IPA)` writes a key
    that starts with `staff:reset:req:`; `runtime.otp.requestOtp({ purpose:
'staff_password_reset', channel: 'email', recipient: 'pa1@prb.example.test', ip: IPA })` gives
    1 job to the recorder notifier; the close of the app closes the queue and the queue Redis (no
    open handle: the test ends).
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/no-otp.test.ts
test/staff-reset-units.test.ts` and the test of `packages/testing`. Expected: fail (no
      `staffOtp`; no `otp` in the runtime).
- [ ] **Step 3: commit** `test(red): R1-45 admin group with OTP settings and queue`.
- [ ] **Step 4: write the code.** Copy the pattern of `apps/api/src/account/account.runtime.ts`:
      `queueRedis = new Redis(connections.redisQueueUrl, { maxRetriesPerRequest: 1, commandTimeout:
2000 })`, `openNotificationQueue({ connection, telemetry })`, `createNotifier({ queue: { add:
withTimeout(...) }, jobKey: otp.notifyJobKey, attempts, backoffMs, now })`, then
      `options.notifier?.(inner) ?? inner`. `onModuleDestroy` closes the queue, the queue Redis, Redis
      and the pool, each in a `finally`. In `app.factory.ts`, `groupCoreModules` gives
      `redisQueueUrl` to `StaffCoreModule.forConfig` and `config.staffOtp`. `adminTestEnv()` adds the
      2 keys from `notifyTestEnv()`. `testConfig('admin')` in `helpers.ts` adds `staffOtp`. Change the
      comment at the top of `staff.runtime.ts` (it says "no queue"). `app.module.ts` does not change
      (planner decision P11).
- [ ] **Step 5: run** `pnpm --filter api exec vitest run` (the full API suite: the runtime
      signature changed). Expected: pass. TC-R1-39-21 and TC-R1-39-34 still pass with no change.
- [ ] **Step 6: commit** `feat(api): R1-45 staff runtime with OTP service, queue and reset limits`.

## Task 4: route `POST /admin/v1/password-reset/otp`

**Files:** create `apps/api/src/staff/password-reset/staff-password-reset.dto.ts`,
`staff-password-reset.service.ts`, `staff-password-reset.controller.ts`; change
`apps/api/src/staff/staff-core.module.ts`; tests `apps/api/test/staff-reset-world.ts` (helpers),
`staff-reset-request.test.ts`, `staff-routes.test.ts`, `no-otp.test.ts`.

**Interfaces:**

```ts
// dto
export class StaffResetOtpDto { @IsString() @Matches(/^[\s\S]{1,320}$/) email!: string; }

// controller
@Controller('admin/v1/password-reset')
export class StaffPasswordResetController {
  @Public() @Post('otp') @HttpCode(202)
  requestOtp(@Body() body: StaffResetOtpDto, @Req() req: Request): Promise<ResetOtpAccepted>;
}

// service
export type ResetRequestResult = 'sent' | 'limited' | 'not_allowed' | 'no_account';
@Injectable() export class StaffPasswordResetService {
  constructor(@Inject(STAFF_RUNTIME) runtime: StaffRuntime, @Inject(LOGGER) logger: Logger);
  requestOtp(emailText: string, req: Request): Promise<ResetOtpAccepted>;
  guarded<T>(requestId: string | null, work: () => Promise<T>): Promise<T>; // event staff_password_reset_failed
}
```

`requestOtp`, in this order:

1. `resetEmail(emailText)`; `undefined` gives `BadRequestException` (400), before any work.
2. `resetRequestLimit.take(resetSubject(config.sessionHmacKey, email), clientIpOf(req))`. Not
   allowed: `new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds })` (the call of
   `staff-login.service.ts`). No audit row and no OTP state.
3. `findStaffByEmail(db, email)`.
4. `otp.requestOtp({ purpose: 'staff_password_reset', channel: 'email', recipient: email, ip })`.
   The directory of the service decides the decoy.
5. The result word: no account `no_account`; an account that not `canResetStaffPassword`
   `not_allowed`; else `limited` when the OTP result has `status: 'limited'`; else `sent`.
6. `withAudit(db, anonymousAuditContextOf(req, { action: 'staff.password_reset_requested',
objectType: STAFF_OBJECT_TYPE, objectId: account?.id ?? null, newValue: { result } }), () =>
Promise.resolve())`.
7. 1 log line `{ event: 'staff_password_reset_requested', result, accountId: account?.id ?? null,
requestId }`.
8. The answer: `{ status: 'accepted', expiresInSeconds: otpConfig.otpTtlSeconds,
resendAfterSeconds: otpConfig.resendCooldownSeconds }`, for each result.

`staff-reset-world.ts` gives: `RQ(w, email, opts)`, `RV`, `RC`, `ACC`, the recorder notifier
`JOBS` (wraps the notifier with `w.m({ notifier })`, keeps each `EnqueueInput`), `codeOf(email)`,
`resetTo(w, name, password)`, and `seedReset(w)` that makes `PD1`, `PB1`, `PF1` with
`w.seedAccount` (planner decision P6). Use `ipn`, `IPC`, `staffKeys`, `headerNames` of
`login-lock-staff-world.ts` and `staffRedisCommands`, `jar` of `login-trust-staff-world.ts`.

- [ ] **Step 1: write the failing tests** in `staff-reset-request.test.ts`. Each `it` starts with
      its ID and asserts the Then column of the test-case file. The exact points:
  - `TC-R1-45-10`: `202`, body equal to
    `{ status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 }`, no `Set-Cookie`; 1 job
    `{ templateCode: 'otp_staff_password_reset_email', channel: 'email', recipient:
'pa1@prb.example.test' }` with `variables.code` `/^[0-9]{6}$/`; 1 `audit_event`
    `staff.password_reset_requested` with `actor_role` `anonymous`, `actor_id` null, `object_type`
    `staff_account`, `object_id` of `PA1`, `ip` `203.0.113.7`, `device` `prb-test/1.0`, `new_value`
    `{ result: 'sent' }`; 0 `audit_change`; the hash of `PA1` is the same; `GET /admin/v1/me` of a
    session of `PA1` gives `200`.
  - `TC-R1-45-11` (**Review Focus 5: no account enumeration**): 5 e-mails from `ipn(1)` to
    `ipn(5)`; the 5 bodies are equal byte for byte; `headerNames` equal; no `Set-Cookie`; 1 job; the
    5 lists of `staffRedisCommands` are equal (command names and key counts); 5 audit rows with
    `sent`, `no_account` (`object_id` null), `not_allowed` × 3 (with the account ID).
  - `TC-R1-45-12` (**Review Focus 5, timing**): 5 warm-up requests, then 30 of each of the 4 paths
    in turn, with a clear of the reset keys and the OTP cooldown after each; each median differs
    from the median of `pa1@…` by less than 50 ms; the test prints the 4 medians; a spy counts
    exactly 1 `audit_event` insert for each request.
  - `TC-R1-45-13`: the job of `" PA1@PRB.Example.Test "` has the recipient `pa1@prb.example.test`.
    The verify part of this case is in Task 5 step 1 (`TC-R1-45-13 (verify)`). The 6th request of
    the 2 spellings gives `429` with `Retry-After: 59`.
  - `TC-R1-45-14` (a) to (j): `400` `bad_request` for (a), (b), (c), (d), (f), (g); `ACC` for (e);
    `415` `unsupported_media_type` for (h); `403` `forbidden` for (i) and (j). The e-mail of (e)
    has 254 characters with a local part of 64 characters and the labels 63, 63 and 61 (so both
    e-mail rules accept it). Each answer except (e): no job, no audit row, the same `dumpRedis`.
  - `TC-R1-45-15`: the code of `codeOf` is in no header, body, log line, Redis key or value, and no
    audit row; no Redis key or value has `pa1@prb.example.test`; the log line
    `staff_password_reset_requested` has exactly the keys `event`, `result`, `accountId`,
    `requestId` (and the keys of the logger).
  - `TC-R1-45-16`: for `pa1@…` and `nobody@…`: `T0` to `T0+4` `ACC`; `T0+5` `429`
    `{ error: 'too_many_requests', requestId }` with `Retry-After: 59` and no `Set-Cookie`;
    `T0+64` `ACC`; `T0+65` `429` with `Retry-After: 119`; the 2 `429` answers are equal except
    `requestId`, `X-Request-Id` and `Date`; `IPB` at `T0+6` `ACC`; a `429` adds no audit row and
    no OTP key; the jobs of `pa1@…` are 2 (`T0` and `T0+64`).
  - `TC-R1-45-17`: 20 × `ACC`, `T0+1` `429` with `Retry-After: 59`, `T0+60` `ACC`; the same for
    `nobody@…`.
  - `TC-R1-45-18` with `OTP_IP_LIMIT=5`: (a) 2 × `ACC`, 1 job, the second row `{ result: 'limited'
}`; (b) 6 × `ACC`, 5 jobs; (c) each `ACC`, 1 job from `IPB`, no job from `IPA`; no answer has
    `Retry-After`.
  - `TC-R1-45-19`: with a login lock and a pair delay of `PA1`: `ACC` and 1 job. In a new world:
    20 `RQ`, then step 1 of `PA1` with `Q3` gives `200` `{ next: 'totp' }`.
  - `TC-R1-45-20` with `TRUST_PROXY_HOPS=1`: each of the 2 requests gives `400` `bad_request`; no
    take, no job, no row; `dumpRedis` and the row counts are the same; `staff_account` exists; no
    body has `drop table`.
  - `TC-R1-45-42`: 2 `RQ` with `Promise.all`: both `ACC`; exactly 1 job; 2 rows, 1 `sent` and 1
    `limited`.
  - A caller with a session cookie and no `Origin`: `403` (in `TC-R1-45-14 (j)`).
  - Changed existing test **TC-R1-07-56** (`staff-routes.test.ts`): `PUBLIC_ROUTES` also has
    `POST /admin/v1/password-reset/otp` (the 2 other routes come in Tasks 5 and 6).
  - Changed existing test **TC-R1-05-66** (`no-otp.test.ts`): old "the admin group has no route
    that matches `/\/otp(\/|$)/`". New: `TC-R1-05-66 the admin group has no route of the OTP
service`: no admin route starts with `/otp/v1/`, and the only admin route that matches
    `/\/otp(\/|$)/` is `POST /admin/v1/password-reset/otp`.
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-reset-request.test.ts
test/staff-routes.test.ts test/no-otp.test.ts`. Expected: fail with `404` for the new route.
- [ ] **Step 3: commit** `test(red): R1-45 staff password reset request`.
- [ ] **Step 4: write the code** of the Interfaces. Add the controller and the service to
      `StaffCoreModule.forConfig`. `guarded` is the copy of the candidate `guarded` with the event
      `staff_password_reset_failed` (an `HttpException` passes; each other error gives 1 log line with
      `errorFields(error)` and `requestId`, then `InternalServerErrorException`).
- [ ] **Step 5: run** the same command. Expected: pass.
- [ ] **Step 6: commit** `feat(api): R1-45 staff password reset request with an OTP`.

## Task 5: route `POST /admin/v1/password-reset/verify`

**Files:** change the 3 files of `apps/api/src/staff/password-reset/`; tests
`apps/api/test/staff-reset-verify.test.ts`, `staff-routes.test.ts`.

**Interfaces:**

```ts
export class StaffResetVerifyDto {
  @IsString() @Matches(/^[\s\S]{1,320}$/) email!: string;
  @IsString() @Matches(/^[0-9]{6}$/) code!: string;
}
@Public() @Post('verify') @HttpCode(200)
verifyOtp(@Body() body: StaffResetVerifyDto, @Req() req: Request): Promise<ResetVerified>;
// service
verifyOtp(emailText: string, code: string, req: Request): Promise<{ verified: true; verificationToken: string }>;
```

`verifyOtp`, in this order: `resetEmail` (else 400); `resetVerifyLimit.take(subject, ip)` (not
allowed: `429` with `retryAfterSeconds`, no code check); `otp.verifyOtp({ purpose:
'staff_password_reset', channel: 'email', recipient: email, code, ip })`; a result that is not
`verified: true` (also `status: 'limited'`) gives `CodedHttpException(422, 'otp_invalid')`; a right
code calls `resetVerifyLimit.succeed(subject, ip)` and gives the token. The verify writes no audit
row and reads no account.

- [ ] **Step 1: write the failing tests.**
  - `TC-R1-45-21`: run 1: 4 × `422` `{ error: 'otp_invalid', requestId }`, then `200` with
    `verified: true` and a token that matches `/^[A-Za-z0-9_-]{43}$/`; run 2: 5 × `422`, then the
    right code gives `422`; `000000` and `666666` give `422` (if the real code is 1 of them, the
    test asks a new code).
  - `TC-R1-45-22`: (a) `T0+599.999` `200`; (b) `T0+600` `422` `otp_invalid`.
  - `TC-R1-45-23`: (a) `200` then `422`; (b) `C1` `422`, `C2` `200`; (c) `RV(pa2@…, C1)` `422`;
    `POST /candidate/v1/password-reset/verify` with `{ login: 'pa1@prb.example.test', code: C1 }`
    on a candidate app gives `400` `bad_request`.
  - `TC-R1-45-24` (**Review Focus 5**): for `pa1@…` and `nobody@…`: 5 × `422`, then `429` with
    `Retry-After: 59`; the 2 `429` answers are equal except the request ID and `Date`; from `IPB`
    at `T0+61` a new request and its code give `200`.
  - `TC-R1-45-25`: the 7 bad bodies give `400` `bad_request` and the same `dumpRedis`; then the
    right code gives `200`.
  - `TC-R1-45-26`: 20 runs of 2 verifies with `Promise.all`: exactly 1 `200` and 1 `422`.
  - `TC-R1-45-13 (verify)`: after `RQ(" PA1@PRB.Example.Test ")`, `RV('pa1@prb.example.test',
codeOf(...))` gives `200` with a token.
  - `TC-R1-45-34 (d)`: `RQ(pd1@…)` gives `ACC` and no job; `RV(pd1@…, c)` for `000000` to
    `000009`, each from another `ipn(n)`, gives 10 × `422` `otp_invalid`.
  - A request with no `Origin`: `403` `forbidden`.
  - **TC-R1-07-56**: `PUBLIC_ROUTES` also has `POST /admin/v1/password-reset/verify`.
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-reset-verify.test.ts`.
      Expected: fail with `404`.
- [ ] **Step 3: commit** `test(red): R1-45 staff password reset verify`.
- [ ] **Step 4: write the code.**
- [ ] **Step 5: run** the same command and `test/staff-routes.test.ts`. Expected: pass.
- [ ] **Step 6: commit** `feat(api): R1-45 staff password reset verify`.

## Task 6: route `POST /admin/v1/password-reset/complete` and the steps after the reset

**Files:** change the 3 files of `apps/api/src/staff/password-reset/`; tests
`apps/api/test/staff-reset-complete.test.ts`, `staff-routes.test.ts`.

**Interfaces:**

```ts
export class StaffResetCompleteDto {
  @IsString() @Matches(/^[\s\S]{1,320}$/) email!: string;
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) verificationToken!: string;
  @IsString() @Matches(/^[\s\S]{0,1024}$/) newPassword!: string; // the service applies the rules
}
@Public() @Post('complete') @HttpCode(204)
complete(@Body() body: StaffResetCompleteDto, @Req() req: Request): Promise<void>;
// service
complete(input: { email: string; verificationToken: string; newPassword: string }, req: Request): Promise<void>;
```

`complete`, in this order (the model is `apps/api/src/account/password-reset/password-reset.service.ts`;
the password steps are those of `apps/api/src/staff/me/password.service.ts`):

1. `resetEmail` (else 400). The password in NFC and its length rules (`password_too_short` under
   12 code points, `password_too_long` over 256) as `password.service.ts` does them.
2. `otp.checkVerification({ purpose: 'staff_password_reset', channel: 'email', recipient: email,
token })`. `false` gives `422` `verification_invalid`.
3. `findStaffByEmail`; an account that not `canResetStaffPassword` gives `422`
   `verification_invalid`.
4. `checkStaffPassword(password, account)` (`password_personal_data`), then
   `hasher.verify(account.passwordHash, password)` true gives `422` `password_same`. The token
   stays.
5. Make the 2 audit contexts before the use of the token:
   `anonymousAuditContextOf(req, { action: 'staff.password_reset', objectType: STAFF_OBJECT_TYPE,
objectId: account.id })` and the same with `action: 'staff.login_unlock'`, `newValue: { by:
'password_reset' }`.
6. `otp.consumeVerification(target)`; `false` gives `422` `verification_invalid`.
7. `hasher.hash(password)`, then `withAudit(db, context, (trx) => updateStaffPassword(trx, { id,
passwordHash, expectedHash: account.passwordHash, mustChange: false, now: now() }))`. No changed
   row: throw `ResetRefused` in the transaction, catch it and give `422` `verification_invalid`.
8. `afterReset(account, requestId, unlockContext)`; each step runs, also after a failed step:
   - `sessions.endAll(account.id)`;
   - `loginTrust.revokeAll(account.id)` and the log line `{ event: 'staff_login_trust_revoked',
accountId, by: 'password_reset', requestId }`;
   - `if (await loginLimit.lockActive(staffAccountSubject(account.id))) await withAudit(db,
unlockContext, () => Promise.resolve());` then `loginLimit.unlockAll(...)`; then
     `resetRequestLimit.unlockAll(subject)` and `resetVerifyLimit.unlockAll(subject)`. Do not call
     `secondFactorTries`: the second-factor lock stays;
   - `sendNotices(runtime, logger, [{ templateCode: 'account_security_notice_email', channel:
'email', recipient: account.email, variables: {}, purpose: 'account_security_notice' }],
requestId)`;
   - the log line `{ event: 'staff_password_reset_completed', accountId, requestId }`;
   - with 1 failure or more: the log line `{ event: 'staff_password_reset_failed',
...errorFields(failures[0]), changeCommitted: true, requestId }` and
     `InternalServerErrorException`.
9. The answer `204` sets no cookie.

- [ ] **Step 1: write the failing tests** in `staff-reset-complete.test.ts`. Each `it` starts with
      its ID and asserts the Then column of the test-case file. The exact points:
  - `TC-R1-45-30`: `204`, empty body, no `Set-Cookie`; the hash starts with `$argon2id$` and
    verifies `N1`; `password_must_change` false, `first_password_expires_at` null;
    `totp_secret_enc`, `totp_enabled_at` and the recovery code rows are the same; step 1 with `Q3`
    `401`; step 1 with `N1` `200` `{ next: 'totp' }` and only the pending cookie; the second factor
    `204` with `__Host-prb_staff`; the recovery code gives a session; 1 `staff.password_reset` row
    (`anonymous`, `actor_id` null, `staff_account`, the ID of `PA1`, `ip` `203.0.113.9`, `device`
    `prb-test/1.0`, the `request_id` of the answer) with no `$argon2id$` in `old_value` or
    `new_value`; 1 `audit_change` of `staff_account` with the redaction marker for `password_hash`;
    1 job `account_security_notice_email` to `pa1@prb.example.test` with `variables` `{}`.
  - `TC-R1-45-31` (changed by planner decision P6: the name is `ARUP SEN`): in this order
    `Abcdefghij1` `422` `password_too_short`; 257 code points `422` `password_too_long`;
    `Xpa1-long-password-2026` and `long-password-arup-77` `422` `password_personal_data`; `Q3` and
    `Q3` in NFD `422` `password_same` (the test seeds `PA1` with a `Q3` that has `é`); each `422`
    body has exactly the keys `error` and `requestId`, keeps the token, the hash and the audit
    counts; `Abcdefghij12` `204` with the same token; 256 code points `204` with a new token.
  - `TC-R1-45-32`: the 2 Bengali passwords with a word of `রিনা দাস` give `422`
    `password_personal_data`; `কখগঘঙচছজঝঞটঠ` gives `204`; step 1 with its NFD form gives `200`.
  - `TC-R1-45-33`: (a) `T0+599.999` `204`, then `422` `{ error: 'verification_invalid', requestId
}`, and the hash verifies `N1`; (b) `T0+600` `422`; (c) another e-mail `422`, 43 random
    characters `422`, `abc` `400` `bad_request`, a candidate reset token `422`; no row, hash,
    session or trust changes for a refusal.
  - `TC-R1-45-34` (a), (b), (c): after the disable, the role change to `vle_operator` and the 2FA
    reset by `SA1`, `RC` gives `422` `verification_invalid`; the hash is the same; 0
    `staff.password_reset` rows. Part (d) is in Task 5.
  - `TC-R1-45-35`: `SA1` resets from `IPB`: `ACC` and 1 job to `sa1@…`, `204`; step 1 `200`, the
    second factor `204`; the 2 rows have the object `SA1` and `anonymous`; the role and the status
    of `SA1` are the same.
  - `TC-R1-45-36`: `D1` and `D2` `401`; no session key of `PA1`; the generation is 1 more; `D3`
    `200`; 1 log line `staff_password_reset_completed` with `accountId` and `requestId` (and no
    other data field).
  - `TC-R1-45-37`: no `Set-Cookie` with `__Host-prb_staff_trust` in the 3 answers; 1 log line
    `staff_login_trust_revoked` with `by: 'password_reset'`; at `T0+1` `D1` and `D2` `429` with
    `Retry-After: 59`; at `T0+60` `200` `{ next: 'totp' }`; no audit row has trust data.
  - `TC-R1-45-38`: `204` and 1 `staff.login_unlock` row (`anonymous`, the ID of `PA1`, `new_value`
    `{ by: 'password_reset' }`, the `request_id` of the `staff.password_reset` row); `T0+11` `429`
    with `Retry-After: 889`; `T0+900` `200` then `204`; a run with no count writes 0
    `staff.login_unlock` rows.
  - `TC-R1-45-39`: the second factor of the old pending cookie gives `401` and no
    `__Host-prb_staff`; `GET /admin/v1/me` `401`; 0 `staff.login` rows.
  - `TC-R1-45-40`: 20 runs; the hook is `vi.spyOn(runtime.sessions, 'create')` with
    `mockImplementationOnce` that waits for a promise and then calls the real function (the
    pattern of `staff-enrolment.test.ts`); step 2 gives `401`, no session cookie, no trust cookie;
    no session key of `PA1`; 0 `staff.login` rows.
  - `TC-R1-45-41`: 20 runs of 2 `RC` with `Promise.all`: 1 `204` and 1 `422`
    `verification_invalid`; the hash verifies only the password of the `204`; 1
    `staff.password_reset` row and 1 `audit_change` row in each run.
  - `TC-R1-45-43`: with `withBlockedAudit(w, 'staff.password_reset', ...)`: `500` `{ error:
'internal_error', requestId }`; the hash is the same; 0 rows; `D1` `200`; step 1 with `Q3`
    `200`; the second `RC` `422` `verification_invalid`; 1 log line `staff_password_reset_failed`
    with the error name and code only.
  - `TC-R1-45-44`: `vi.spyOn(runtime.sessions, 'endAll').mockRejectedValueOnce(...)`: `500`; the
    hash verifies `N1`; 1 `staff.password_reset` row; 1 line `staff_password_reset_failed` with
    `errorName`, `errorCode`, `changeCommitted: true`; 1 line `staff_login_trust_revoked`; step 1
    with `N1` `200` `{ next: 'totp' }`.
  - `TC-R1-45-45`: run the steps of -10, -11, -16, -21, -30, -31, -38, -41 with the log recorder
    (with the request logger and the headers) and `METRICS`; `expectNoSecret` on all log lines,
    audit rows, metric data points, `dumpRedis` and answers, with the list: each code, each token,
    `N1`, `N2`, `Q1` to `Q9`, `$argon2id$`, each full e-mail of the run. The `Cookie` header is
    redacted.
  - `TC-R1-45-46`: stop Redis; `RQ`, `RV('123456')` and `RC(<43 characters>)` each give `500` with
    exactly the keys `error` (`internal_error`) and `requestId`; no job; no hash change; 1 line
    `staff_password_reset_failed` for each with the error name and code only.
  - `TC-R1-45-47`: (a) `PUBLIC_ROUTES` of `staff-routes.test.ts` has the 3 reset routes and no
    other new route (**TC-R1-07-56** changes: add `POST /admin/v1/password-reset/complete`); (b)
    `POST /admin/v1/staff/<PU1>/password-reset` with the session of `SA1` gives `404` `not_found`;
    (c) `RC` of `PU1` with the cookie of `SA1` gives `204` and the row has `actor_role`
    `anonymous` and `actor_id` null; (d) `GET /admin/v1/password-reset/otp` gives `404`. A request
    with `Origin: https://evil.example` gives `403` `forbidden` (the caller with no right).
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-reset-complete.test.ts`.
      Expected: fail with `404` for `complete`.
- [ ] **Step 3: commit** `test(red): R1-45 staff password reset complete`.
- [ ] **Step 4: write the code** of the Interfaces and the order above.
- [ ] **Step 5: run** the same command, `test/staff-routes.test.ts` and
      `test/staff-reset-request.test.ts test/staff-reset-verify.test.ts`. Expected: pass.
- [ ] **Step 6: commit** `feat(api): R1-45 staff password reset complete ends sessions and trusts`.

## Task 7: session routes `GET /admin/v1/session` and `POST /admin/v1/session/extend`

**Files:** create `apps/api/src/staff/session/session-life.ts`; change
`apps/api/src/staff/access.decorators.ts`, `apps/api/src/staff/staff.guard.ts`,
`apps/api/src/staff/session/staff-session.controller.ts`,
`apps/api/src/staff/session/staff-session.dto.ts`; tests
`apps/api/test/staff-session-life.test.ts`, `staff-routes.test.ts`.

**Interfaces:**

```ts
// session-life.ts
export interface SessionLife { expiresInSeconds: number; endsBy: 'idle' | 'absolute'; }
// The earlier of lastSeenAt + idle and createdAt + absolute, in whole seconds from now (rounded
// down, never below 0). The 2 ends equal: 'absolute'.
export function sessionLife(
  record: { createdAt: number; lastSeenAt: number }, // ms, as the record of StaffSessionStore
  config: { sessionIdleSeconds: number; sessionAbsoluteSeconds: number },
  now: Date,
): SessionLife;

// access.decorators.ts
export const NO_SESSION_TOUCH = 'prb:staffNoTouch';
export const NoSessionTouch = (): MethodDecorator => SetMetadata(NO_SESSION_TOUCH, true);

// staff.guard.ts, in session(): noTouch from the reflector (getAllAndOverride)
sessions.use(token, { touch: sameSite && !background && !noTouch })

// staff-session.controller.ts
@StaffSession({ whenPasswordMustChange: true }) @Get()
read(@Req() req: Request): SessionLife; // sessionLife(staffOf(req).session.record, config, now())

export class ExtendSessionDto {} // no field: an unknown field gives 400
@StaffSession({ whenPasswordMustChange: true }) @NoSessionTouch() @Post('extend') @HttpCode(200)
extend(@Body() _body: ExtendSessionDto, @Req() req: Request): Promise<SessionLife>;
```

`extend`, in this order: the header `x-prb-background` equal to `1` gives `BadRequestException`;
`at = now()`; `life = sessionLife({ createdAt: record.createdAt, lastSeenAt: at.getTime() },
config, at)`; the audit row with the staff actor context (the call that
`apps/api/src/staff/me/password.service.ts` uses for a staff actor) with `action:
'staff.session_extended'`, `objectType: STAFF_OBJECT_TYPE`, `objectId: account.id`, `newValue: {
expiresInSeconds: life.expiresInSeconds }` in `withAudit(db, context, () => Promise.resolve())`;
then `sessions.use(token, { touch: true })` (`undefined` gives `UnauthorizedException`); the answer
is `life`. Each other error gives 1 log line `{ event: 'staff_session_extend_failed',
...errorFields(error), requestId }` and `InternalServerErrorException`. Check that the type of the
session record has `createdAt` and `lastSeenAt` in milliseconds before you write `sessionLife`.

- [ ] **Step 1: write the failing tests** in `staff-session-life.test.ts`. `END(x)` is `GET
/admin/v1/session` with the cookie and `X-Prb-Background: 1`.
  - `TC-R1-52-10` (**R1-24 Q4: a background request does not move the idle end**): `T0` `{
expiresInSeconds: 900, endsBy: 'idle' }`; after 4 background statistics reads (each `200`),
    `END` at `T0+300` is 600; `GET /admin/v1/session` with no header at `T0+400` gives 900; `END`
    at `T0+400.5` 899 and at `T0+1299` 1; `GET /admin/v1/me` at `T0+1300` `401` and no session key.
  - `TC-R1-52-11`: the extend at `T0+800` gives `200` `{ expiresInSeconds: 900, endsBy: 'idle' }`
    and no `Set-Cookie`; `END` at `T0+801` 899; `T0+1699` `200`; `T0+1700` `401`; 1 `audit_event`
    `staff.session_extended` with `expectActor` of `PA1` from `IPA`, `object_type`
    `staff_account`, `object_id` of `PA1`, `new_value` `{ expiresInSeconds: 900 }`; 0
    `audit_change`.
  - `TC-R1-52-12`: `T0+28000` `{ expiresInSeconds: 800, endsBy: 'absolute' }`; `T0+28700` `{ 100,
'absolute' }`; `T0+28799.999` `GET /admin/v1/me` `200`; `T0+28800` extend `401` and no row;
    each earlier extend has 1 row with its `expiresInSeconds`.
  - `TC-R1-52-13`: the extend with `X-Prb-Background: 1` gives `400` `{ error: 'bad_request',
requestId }` and no row; `END` 300; `T0+900` `401`.
  - `TC-R1-52-14` (**each endpoint checks the login, design §16**): (a) no cookie, (b) the pending
    cookie only, (d) the session of `VO1`, (e) `T0+900`, (i) `GET /admin/v1/session` with no
    cookie: `401` `unauthorized`; (c) `Origin: https://evil.example`: `403` `forbidden` and `END`
    is the same as before; (f) `{ accountId }`: `400` `bad_request`; (g) `text/plain`: `415`
    `unsupported_media_type`; (h) `GET /admin/v1/session/extend`: `404`; no audit row; `dumpRedis`
    is the same except the session keys of (d) and (e).
  - `TC-R1-52-15`: `PF1` (made with `w.seedAccount`, `password_must_change` true): both routes
    `200` with 900; 1 row; `PH(kpsi26)` gives `403` `password_change_required`.
  - `TC-R1-52-16`: 20 runs: 2 extends with `Promise.all` both `200` `{ 900, 'idle' }`; 2 rows; 1
    session key of `PA1`; `END` 900. Then `DELETE /admin/v1/session` and 1 extend: `401`, no row.
  - `TC-R1-52-17`: with `withBlockedAudit(w, 'staff.session_extended', ...)`: `500` `{ error:
'internal_error', requestId }`; 1 log line `staff_session_extend_failed` with the error name
    and code only; `END` 100; the second extend `200` with 900 and 1 row.
  - `TC-R1-52-18`: run the steps of -10, -11, -13, -16 with the log recorder; no body, header
    (except the `Set-Cookie` of the login), log line or row has the session token, its keyed hash
    or a pending token; the `Cookie` header is redacted; `Object.keys(body)` of the 2 routes is
    exactly `['expiresInSeconds', 'endsBy']`.
  - `TC-R1-52-10 (unit) sessionLife`: the table of the 2 ends, the tie and the floor (899.5 s
    gives 899; a past end gives 0).
  - Changed existing test **TC-R1-07-56** (`staff-routes.test.ts`): `ADMIN_ROUTES` has `GET
/admin/v1/session` and `POST /admin/v1/session/extend` as session routes (not public).
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-session-life.test.ts
test/staff-routes.test.ts`. Expected: fail (`404` for the 2 routes; no `sessionLife`).
- [ ] **Step 3: commit** `test(red): R1-52 staff session read and extend`.
- [ ] **Step 4: write the code.** `test/staff-guard-background.test.ts` must pass with no change.
- [ ] **Step 5: run** the same command and `test/staff-guard-background.test.ts`. Expected: pass.
- [ ] **Step 6: commit** `feat(api): R1-52 staff session end and extend with an audit row`.

## Task 8: console library: setting, plan, texts, client calls, form rules

**Files:** create `apps/console/lib/session-warning.ts`, `apps/console/lib/reset-forms.ts`; change
`apps/console/lib/console-env.ts`, `lib/admin-api.client.ts`, `lib/messages.ts`; tests
`apps/console/test/console-env.test.ts`, `session-warning.test.ts`, `reset-forms.test.ts`,
`admin-api-client.test.ts`, the existing test of `lib/messages.ts`.

**Interfaces:**

```ts
// console-env.ts (loadConsoleEnv does not change: TC-R1-24-01 compares its full result)
export function loadSessionWarningSeconds(env: NodeJS.ProcessEnv): number; // /^[0-9]+$/, 30..600, default 120
export function sessionWarningSeconds(): number; // from process.env, kept after the first call

// session-warning.ts
export interface SessionEnd { expiresInSeconds: number; endsBy: 'idle' | 'absolute'; }
export interface WarningPlan { showAfterSeconds: number; endAfterSeconds: number; canStay: boolean; show: boolean; }
export function warningPlan(end: SessionEnd, warningSeconds: number): WarningPlan;
export function warningTimeText(seconds: number): string;
export function warningText(end: SessionEnd): string; // TEXT.warningText or TEXT.warningAbsolute with the time

// admin-api.client.ts (use call() of the file)
export function readSession(options: { background: boolean }): Promise<Call<SessionEnd>>;
export function extendSession(): Promise<Call<SessionEnd>>;
export function requestPasswordReset(email: string): Promise<Call<void>>;
export function verifyPasswordReset(email: string, code: string): Promise<Call<{ verificationToken: string }>>;
export function completePasswordReset(email: string, verificationToken: string, newPassword: string): Promise<Call<void>>;

// reset-forms.ts (the FieldError type and normalizeCode of lib/forms.ts)
export function validateForgot(email: string): { email: string } | { errors: FieldError[] };
export function validateResetCode(input: { code: string; password: string; confirm: string }):
  { code: string; password: string } | { errors: FieldError[] };

// messages.ts
export type NoticeKey = 'session-ended' | 'signed-out' | 'pending-ended' | 'password-reset';
export function resetMessage(result: /* the failure of Call */): string;
```

New keys of `TEXT`, with the exact texts of the table "New texts" of the test-case file:
`forgotLink`, `resetTitle`, `resetSendCode`, `resetCodeSent`, `resetCodeTitle`, `resetChange`,
`resetCodeInvalid`, `resetVerificationEnded`, `resetConfirmMismatch`, `noticePasswordReset`,
`warningTitle`, `warningText`, `warningAbsolute`, `warningStay`, `warningSignOut`; and
`resetEmailRequired` `Enter your e-mail address`, `resetEmailForm` `Enter an e-mail address in the
correct form, like name@example.com`, `resetCodeRequired` `Enter the 6-digit code from the e-mail`,
`resetPasswordRequired` `Enter a new password`. If `TEXT` already has one of these texts for the
sign-in form, use the existing key.

- [ ] **Step 1: write the failing tests.**
  - `TC-R1-52-01` (changed by planner decision P1) in `console-env.test.ts`:
    `loadSessionWarningSeconds({})` is 120; `'30'` gives 30; `'600'` gives 600; each of `'29'`,
    `'601'`, `''`, `'1e2'`, `'120.5'`, `'two'` gives a `ConfigError` with `variables` equal to
    `['CONSOLE_SESSION_WARNING_SECONDS']` and a message that does not contain the value.
  - `TC-R1-52-02` `warningPlan` with warning 120: `{900, idle}` gives `showAfterSeconds` 780,
    `endAfterSeconds` 900, `canStay` true; `{121, idle}` 1; `{120, idle}` 0 (show now); `{1,
idle}` show now and `endAfterSeconds` 1; `{0, idle}` `show` false and `endAfterSeconds` 0;
    `{900, absolute}` 780 and `canStay` false; `{60, absolute}` 0 and `canStay` false. Warning 600
    and `{900, idle}`: 300.
  - `TC-R1-52-03` `warningTimeText`: 120, 119, 61 give `2 minutes`; 60 gives `1 minute`; 59, 1, 0
    give `less than 1 minute`; `warningText({ expiresInSeconds: 120, endsBy: 'idle' })` is `You
did nothing in the console for some time. For your security, your session ends in 2 minutes.`
  - `TC-R1-52-04` in `admin-api-client.test.ts` with `stubFetch`: `extendSession()` sends `POST
/admin/v1/session/extend`, `Content-Type: application/json`, body `{}`, `credentials:
'same-origin'`, and no `X-Prb-Background`; `readSession({ background: true })` sends `GET
/admin/v1/session` with `X-Prb-Background: 1`; `200` gives `{ expiresInSeconds, endsBy }`;
    `401` gives the `unauthorized` result of `Call`.
  - `TC-R1-52-05 (notice)`: `noticeText('password-reset')` is `Your password is changed. Sign in
with your new password and your authenticator app.`; `noticeText('password_reset')` gives no
    notice. Changed existing test (the R1-24 notice list): a test that lists the notice keys has 4
    keys.
  - `TC-R1-45-04` `validateForgot`: `''` and `'   '` give 1 error `Enter your e-mail address`; `'
pa1@prb.example.test '` gives `{ email: 'pa1@prb.example.test' }`; a text of 254 characters
    with `@` gives no error; `pa1` gives `Enter an e-mail address in the correct form, like
name@example.com`.
  - `TC-R1-45-05` `validateResetCode`: `''`, `'12345'`, `'1234567'`, `'12a456'`, `'১২৩৪৫৬'`,
    `'١٢٣٤٥٦'` give `Enter the 6-digit code from the e-mail`; `' 123 456 '` gives the code
    `123456`; an empty password gives `Enter a new password`; `N1` with `N1 ` gives `The 2
passwords are not the same.`; `N1` with `N1` gives the password as typed; 256 code points give
    no error and the same text.
  - `TC-R1-45-06` `resetMessage`: `otp_invalid` gives `TEXT.resetCodeInvalid`;
    `verification_invalid` gives `TEXT.resetVerificationEnded`; the 4 password codes give
    `passwordMessage(code)` (the same texts as `/account/password`); `429` with 59 gives `Too many
tries. Try again after 1 minute.` and with none `Too many tries. Try again later.`
    (`tooManyTriesMessage`); `400`, `500` and a network error give `The service is not available
now. Try again later.`; no text matches `/account|@|\d+\.\d+\.\d+\.\d+/i`.
  - `TC-R1-45-04 (client)`: `requestPasswordReset('pa1@prb.example.test')` sends `POST
/admin/v1/password-reset/otp` with the body `{"email":"pa1@prb.example.test"}`; the 2 other
    calls send `verify` and `complete` with their bodies.
- [ ] **Step 2: run.** `pnpm --filter console exec vitest run test/console-env.test.ts
test/session-warning.test.ts test/reset-forms.test.ts test/admin-api-client.test.ts`. Expected:
      fail (the functions do not exist).
- [ ] **Step 3: commit** `test(red): R1-45 R1-52 console library for the reset and the warning`.
- [ ] **Step 4: write the code.** `test/boundaries.test.ts` (TC-R1-24-02) must pass with no change.
- [ ] **Step 5: run** `pnpm --filter console exec vitest run`. Expected: pass.
- [ ] **Step 6: commit** `feat(console): R1-45 R1-52 setting, warning plan, texts and client calls`.

## Task 9: `@prb/ui` `Modal`: alert variant

**Files:** change `packages/ui/src/content/Modal.tsx`; test: the existing test file of `Modal` in
`packages/ui`. Do not change the portal component
`apps/portal/components/account/SessionWarning.tsx`.

**Interfaces (new optional properties only; the defaults keep the output of today):**

```ts
alert?: boolean;                                   // role="alertdialog", aria-modal="true",
                                                   // aria-describedby = the id of the body, no Close button
safeAction?: { label: string; onClick: () => void };              // optional when alert is true
otherAction?: { label: string; href: string } | { label: string; onClick: () => void }; // a button for onClick
```

- [ ] **Step 1: write the failing tests.**
  - `TC-R1-52-30 (unit) Modal alert`: with `alert`, the `<dialog>` has `role="alertdialog"`,
    `aria-modal="true"`, `aria-labelledby` = the id of the heading, `aria-describedby` = the id of
    the body; it has no Close button; `otherAction` with `onClick` is a `<button type="button">`
    and its click calls the function; the dialog has exactly 2 buttons.
  - `TC-R1-52-37 (unit) Modal alert with no safeAction`: exactly 1 button.
  - `TC-R1-52-30 (unit) Modal default does not change`: with no `alert`, the markup is equal to
    the snapshot of today (the role, the Close button, the link).
- [ ] **Step 2: run** `pnpm --filter @prb/ui exec vitest run <the Modal test file>`. Expected:
      the 2 alert tests fail.
- [ ] **Step 3: commit** `test(red): R1-52 Modal alert variant`.
- [ ] **Step 4: write the code.** Add no new CSS class if the classes of today are sufficient.
- [ ] **Step 5: run** `pnpm --filter @prb/ui exec vitest run` and the unit tests of the portal
      that render `SessionWarning`. Expected: pass.
- [ ] **Step 6: commit** `feat(ui): R1-52 Modal alert variant for the session warning`.

## Task 10: console: reset pages, the link on the sign-in page, the proxy, e2e

**Files:** create `apps/console/components/sign-in/ResetFlow.tsx`, `ForgotForm.tsx`,
`ResetCodeForm.tsx`, `apps/console/app/sign-in/forgot/layout.tsx`, `page.tsx`, `code/page.tsx`,
`apps/console/e2e/admin/password-reset.spec.ts`; change `apps/console/proxy.ts`,
`app/sign-in/page.tsx`, `components/sign-in/SignInForm.tsx`, `e2e/admin/services.ts`,
`e2e/admin/control.ts`; tests: the existing unit tests of the proxy and of the sign-in page.

**Interfaces:**

```ts
// ResetFlow.tsx ('use client'): the state of the 2 pages, in memory only (planner decision P9)
export function ResetFlowProvider(props: { children: ReactNode }): JSX.Element;
export function useResetFlow(): {
  email: string | undefined; setEmail(email: string): void;
  token: string | undefined; setToken(token: string | undefined): void;
};

// e2e/admin/services.ts: createApp(..., { staff: { now, notifier: recordJobs } }) keeps each job
// e2e/admin/control.ts
resetCode(email: string): Promise<string>; // the code of the last job otp_staff_password_reset_email to the e-mail
```

Behaviour:

- `proxy.ts`: `/sign-in/forgot` and `/sign-in/forgot/code` are open pages as `/sign-in` (no session
  cookie and no pending cookie necessary).
- `/sign-in`: the link `Forgot your password?` to `/sign-in/forgot`, after the form. `?notice=
password-reset` shows the notice with `<Notice tone="success" announce>` (`role="status"`).
- `/sign-in/forgot`: `h1` `Reset your password`; the field "E-mail address" (`type="email"`,
  `autocomplete="username"`); the button `Send code`. The submit: `validateForgot`,
  `requestPasswordReset`, then `setEmail` and `router.push('/sign-in/forgot/code')`. A failure
  shows `resetMessage` in the `ErrorSummary` (`useFormErrors`) and stays on the page. A `busy` ref
  stops a second submit.
- `/sign-in/forgot/code`: no e-mail in memory: `router.replace('/sign-in/forgot')`. Else: `h1`
  `Enter the code and a new password`, the text `resetCodeSent`, the field "Code"
  (`inputmode="numeric"`, `autocomplete="one-time-code"`), the 2 password fields
  (`type="password"`, `autocomplete="new-password"`), the button `Change password`. The submit:
  `validateResetCode`; with no token in memory `verifyPasswordReset` and `setToken`; then
  `completePasswordReset`; success: `window.location.assign('/sign-in?notice=password-reset')`.
  `otp_invalid`: the code and the 2 password fields become empty and the code field has
  `aria-invalid="true"`. A password code: the token stays in memory and the next submit sends only
  the complete. `verification_invalid`: `setToken(undefined)` and `resetVerificationEnded`. A
  `busy` ref stops a second submit. The page title starts with `Error: ` when the summary shows.
- The e2e control operation gives the code only to the test process. It is not a route of `M`.

- [ ] **Step 1: write the failing tests** in `password-reset.spec.ts`. Each of (a) to (d) of
      TC-R1-45-62 is its own test with a new world (the code is used at the first right verify).
  - `TC-R1-45-60`: the link goes to `/sign-in/forgot` with the `h1` `Reset your password`; after
    `Send code` the URL is `/sign-in/forgot/code` with the text `resetCodeSent`; after `Change
password` the URL is `/sign-in?notice=password-reset` with the notice text; the sign-in with
    `N1` goes to `/sign-in/code`, then `/dashboard`.
  - `TC-R1-45-61` (**Review Focus 5 in the browser**): the 2 contexts have the same URL, `h1`,
    body text and response status after `Send code`; context 2 with `123456` shows
    `TEXT.resetCodeInvalid` in the `ErrorSummary` "There is a problem", the focus is on the
    summary, the title starts with `Error: `; no text has `no account` or `not found`.
  - `TC-R1-45-62 (a)` to `(d)`: (a) the code error, the code field empty with
    `aria-invalid="true"`, the password fields empty; (b) the text of `password_too_short` linked
    to the new password field (`aria-describedby`); (c) `The 2 passwords are not the same.` and 0
    requests to `M`; (d) after `control.clock(T0 + 601 s)` the code error. Each: the URL stays
    `/sign-in/forgot/code` and the hash of `PA1` is the same.
  - `TC-R1-45-63`: the flow with Tab, Shift+Tab and Enter only ends on `/dashboard`;
    `expectNoAxeViolations` on `/sign-in`, `/sign-in/forgot`, `/sign-in/forgot` with the empty
    e-mail error, `/sign-in/forgot/code`, the same with an error, and
    `/sign-in?notice=password-reset`; each field has a visible `<label>`; the attributes
    `autocomplete` and `inputmode` of the Behaviour list; the notice is in a `role="status"`
    region.
  - `TC-R1-45-64`: no request URL and no page URL has the e-mail, the code, the token, `N1`; no
    page HTML, `document.cookie`, `localStorage` or `sessionStorage` has the code, the token or
    `N1`; the console log has none of them and no e-mail; no `__Host-prb_staff` cookie before the
    sign-in with `N1`.
  - `TC-R1-45-65` with `x-forwarded-for: 203.0.113.7`: tries 1 to 5 show `resetCodeSent`; the 6th
    shows `Too many tries. Try again after 1 minute.` on `/sign-in/forgot`.
  - `TC-R1-45-66`: a double click on `Send code` and on `Change password`: exactly 1 `otp`, 1
    `verify` and 1 `complete` request; the URL is `/sign-in?notice=password-reset`.
  - `TC-R1-45-67`: after the reset in `Y`, the link "Dashboard" in `X` goes to
    `/sign-in?returnTo=%2Fdashboard&notice=session-ended` with `Your session has ended. Sign in
again.`; `X` has no `__Host-prb_staff` cookie.
  - Unit (Vitest): `TC-R1-45-60 (proxy)` `/sign-in/forgot` and `/sign-in/forgot/code` with no
    cookie give the page (no redirect). Changed existing tests (R1-24): a test that lists the
    controls or the tab order of `/sign-in` has 1 more link `Forgot your password?`.
- [ ] **Step 2: run.** `pnpm --filter console exec playwright test e2e/admin/password-reset.spec.ts`
      and the unit tests. Expected: fail (no link, the pages give `404` or a redirect).
- [ ] **Step 3: commit** `test(red): R1-45 console pages of the password reset`.
- [ ] **Step 4: write the code.** Use the components of `@prb/ui` that `SignInForm.tsx` and
      `PasswordForm.tsx` use. No new CSS.
- [ ] **Step 5: run** the same commands and the full unit suite of the console. Expected: pass.
- [ ] **Step 6: commit** `feat(console): R1-45 password reset pages with the code from the e-mail`.

## Task 11: console: `SessionWarning` in the shell, e2e

**Files:** create `apps/console/components/session/SessionWarning.tsx`,
`apps/console/test/session-shell.test.tsx`, `apps/console/e2e/admin/session-warning.spec.ts`;
change `apps/console/app/layout.tsx`.

**Interfaces:**

```tsx
// 'use client'. The layout renders it only when me !== undefined, with sessionWarningSeconds().
export function SessionWarning(props: { warningSeconds: number }): JSX.Element;
```

Behaviour (the timers use `setTimeout` and `Date.now()`; the model is
`apps/portal/components/account/SessionWarning.tsx`, with its `keepFocusIn` rule):

1. At the mount: `readSession({ background: true })`, then `warningPlan`. `401` goes to
   `endedPath(<path and query of the page>)` of `lib/session-ended.ts` with
   `window.location.assign`. Another failure: try again after 60 s; show nothing.
2. At the show time: read again in the background. When the new plan has `showAfterSeconds` more
   than 0, plan again and show nothing. Else open the `Modal` with `alert`, the title
   `TEXT.warningTitle`, the text `warningText(end)`, `safeAction` `Stay signed in` (only when
   `canStay`) and `otherAction` `Sign out` (`onClick`: `signOut()` of the client file, then the
   same page change as `SignOutButton.tsx`).
3. While the dialog is open: 1 timer each second computes the remaining seconds from the local end
   time and sets the text only when `warningTimeText` gives a new value. The text is not in a live
   region.
4. `Stay signed in`, Enter on it, and Escape (the `onClose` of the `Modal`, only when `canStay`):
   `extendSession()` 1 time (a `busy` ref); `200`: close and plan again with the answer; `401`: go
   to the ended path; another failure: keep the dialog open.
5. At the end time: read again in the background. `401`: go to the ended path. Else: close the
   dialog and plan again with the answer (another tab moved the end).
6. No listener for mouse or key events extends the session. The component sends no normal request
   but the extend.

- [ ] **Step 1: write the failing tests.**
  - `TC-R1-52-05` in `session-shell.test.tsx`: the layout with a staff session renders
    `SessionWarning` and no open dialog; the layout with no session (the pages `/sign-in`,
    `/sign-in/code`, `/sign-in/forgot`, `/sign-in/forgot/code`, `/sign-in/set-up`) renders no
    `SessionWarning`, and the `fetch` spy has no call of `/admin/v1/session`.
  - e2e in `session-warning.spec.ts`; `TICK(n)` is `control.clock(T0 + n s)` and
    `page.clock.runFor` to the same time, with `page.clock.install` before the first page:
  - `TC-R1-52-30`: at `T0+779` no dialog; at `T0+780` `getByRole('alertdialog', { name: 'Your
session will end soon' })` is visible with `aria-modal="true"`, `aria-labelledby`,
    `aria-describedby` to a text that ends with `your session ends in 2 minutes.`, the buttons
    `Stay signed in` and `Sign out`; the focus is on `Stay signed in`; a control of the page behind
    cannot take the focus.
  - `TC-R1-52-31`: exactly 1 `POST /admin/v1/session/extend` with no `x-prb-background` header;
    the dialog closes and the focus is on "Refresh"; `T0+1579` no dialog; `T0+1580` the dialog;
    `T0+1699` still `/dashboard`; 1 `staff.session_extended` row.
  - `TC-R1-52-32` (**R1-24 Q4: the auto refresh does not move the end and does not hide the
    warning**): from `T0` to `T0+899` 1 statistics request each 60 s, each with `X-Prb-Background:
1`; each request to `M` after the page load has the header; at `T0+840` the text has `1
minute` and at `T0+899` `less than 1 minute`; the text never has `2 minutes` again; at `T0+900`
    the page leaves.
  - `TC-R1-52-33`: the URL is `/sign-in?returnTo=%2Fdashboard&notice=session-ended`; the text `Your
session has ended. Sign in again.`; no `__Host-prb_staff` cookie; the new sign-in goes to
    `/dashboard`.
  - `TC-R1-52-34`: `Sign out` goes to `/sign-in?notice=signed-out` with `You have signed out.`; 1
    `staff.logout` row and 0 `staff.session_extended` rows.
  - `TC-R1-52-35`: (a) `A` has no dialog at `T0+780`, stays on `/dashboard` at `T0+900`, and shows
    the dialog at `T0+1380`; (b) at `T0+900` `B` closes its dialog and stays on `/helpdesk`. If the
    e2e seed `PA1` cannot open `/helpdesk`, use the seed that can open the 2 pages and tell the
    lead.
  - `TC-R1-52-36`: with the browser clock stopped and the clock of `M` at `T0+905`, `Stay signed
in` gets `401` and the URL is `/sign-in?returnTo=%2Fdashboard&notice=session-ended`; 0
    `staff.session_extended` rows.
  - `TC-R1-52-37` with `control.mStart({ STAFF_SESSION_ABSOLUTE_SECONDS: '3600' })`: at `T0+3480`
    the text `Your session reaches its time limit in 2 minutes. Save your work. Then sign in
again.`, the button `Sign out`, no button `Stay signed in`, the focus on `Sign out`; at
    `T0+3600` the URL starts with `/sign-in?returnTo=` and ends with `notice=session-ended`.
  - `TC-R1-52-38`: `expectNoAxeViolations` with the dialog open on `/dashboard` and on
    `/helpdesk`; 3 × Tab and 3 × Shift+Tab keep the focus on `Stay signed in` or `Sign out`; Escape
    closes, sends 1 extend, and the focus goes back; Enter on `Stay signed in` does the same; the
    dialog text has no `aria-live` ancestor and no `role="status"` or `role="timer"` ancestor.
  - `TC-R1-52-39`: `PU1` on `/helpdesk`: the dialog shows; after `Stay signed in` there is no new
    document request and the search field has `9876500001`.
- [ ] **Step 2: run.** `pnpm --filter console exec vitest run test/session-shell.test.tsx` and
      `pnpm --filter console exec playwright test e2e/admin/session-warning.spec.ts`. Expected: fail
      (no component, no dialog).
- [ ] **Step 3: commit** `test(red): R1-52 session warning dialog in the console`.
- [ ] **Step 4: write the code.** `test/ui-boundary.test.ts` and `test/boundaries.test.ts` must
      pass with no change.
- [ ] **Step 5: run** the same commands, `e2e/admin/dashboard-refresh.spec.ts` and the full unit
      suite of the console. Expected: pass.
- [ ] **Step 6: commit** `feat(console): R1-52 session warning with Stay signed in`.

## Task 12: docs: README, runbook, `.env.example`, earlier test-case files

**Files:** create `packages/repo-tests/src/staff-reset-docs.test.ts`; change `README.md`,
`.env.example`, the test-case files of R1-05, R1-07, R1-24 and R1-25 (only the rows of the section
"Changed existing tests" below), and the test-case file of this item (the rows of the section
"Proposed changes of the test cases" below, after the lead agrees).

- [ ] **Step 1: write the failing test** `TC-R1-45-07` (changed by planner decision P1): `README.md`
      contains `/admin/v1/password-reset/otp`, `/admin/v1/password-reset/verify`,
      `/admin/v1/password-reset/complete`, `staff_password_reset`, `staff:reset:req:`,
      `staff:reset:ver:`, `staff.password_reset_requested`, `staff.password_reset`,
      `staff.session_extended`, `GET /admin/v1/session`, `POST /admin/v1/session/extend`,
      `CONSOLE_SESSION_WARNING_SECONDS` with `30`, `600` and `120` in its table row, and a sentence
      that matches `/ends all sessions and all trusted devices/` and `/still asks/`. `.env.example`
      matches `/^# CONSOLE_SESSION_WARNING_SECONDS=120$/m`. `README.md` still does not contain
      `/admin/v1/staff/:id/password-reset` (TC-R1-07-05). The key list of TC-R1-05-78 does not change.
- [ ] **Step 2: run** `pnpm --filter @prb/repo-tests exec vitest run
src/staff-reset-docs.test.ts`. Expected: fail.
- [ ] **Step 3: commit** `test(red): R1-45 R1-52 docs of the reset and the session warning`.
- [ ] **Step 4: write the docs.**
  - `## Staff accounts`: a new part "Password reset of a staff member" (the 3 routes, the order of
    the complete, who can reset, the answers that do not show an account, the steps after the
    reset, the second-factor lock that stays).
  - `### Audit actions of the staff login`: the 3 new actions and `staff.login_unlock` with `{
"by": "password_reset" }`.
  - `### Redis keys of the staff login`: the 2 prefixes with the kinds `a:`, `p:`, `m:`, `u:`, and
    the `otp:` keys of the purpose.
  - `### Log events of the staff login`: `staff_password_reset_requested`,
    `staff_password_reset_completed`, `staff_password_reset_failed`,
    `staff_session_extend_failed`, `staff_login_trust_revoked` with `by` `password_reset`.
  - `### Error codes of the staff accounts`: `otp_invalid`, `verification_invalid`.
  - `## Settings` and `## OTP and notifications`: the admin group now needs `OTP_HMAC_KEY`,
    `NOTIFY_JOB_KEY` (the value of the worker), the `OTP_*` settings and `REDIS_QUEUE_URL`; in dev
    the code e-mail is in Mailpit (`http://127.0.0.1:8025`).
  - `### Settings of the console`: `CONSOLE_SESSION_WARNING_SECONDS`. `### The pages of the
console`: `/sign-in/forgot`, `/sign-in/forgot/code`, the notice `password-reset`, and the
    session warning.
  - `## Database operations (runbook)`: "A staff member forgot the password" (self-service; an
    account with no 2FA asks a super admin for a new first password; the break-glass command for
    the super admin stays) and the deploy note: set the 2 keys for the admin group before the
    deploy, or the admin group does not start.
  - `.env.example`: the comment line `# CONSOLE_SESSION_WARNING_SECONDS=120` in the console part,
    and a comment that the admin group reads `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY`.
- [ ] **Step 5: run** `pnpm --filter @prb/repo-tests exec vitest run`. Expected: pass.
- [ ] **Step 6: commit** `docs: R1-45 R1-52 staff password reset and session warning`.

## Task 13: gates and the ROADMAP rows

- [ ] **Step 1:** run the full checks of `docs/process/delivery.md` §3 from the root (lint, types,
      format, unit and integration tests, coverage, the e2e suites of the console). Expected: pass,
      coverage of the new files 80 % or more.
- [ ] **Step 2:** `Grep` the new sources for `console.log`, `NEXT_PUBLIC_`, and a log call that
      has `email`, `code`, `token` or `password` as a field. Expected: no match.
- [ ] **Step 3:** in `ROADMAP.md` change only the rows R1-45 and R1-52: the state `review` and the
      item plan link `[plan](docs/superpowers/plans/items/R1-45-R1-52-staff-reset-session.md)`.
- [ ] **Step 4: commit** `docs(roadmap): R1-45 and R1-52 to review`.

---

## Test case map

| Task | Test cases                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-45-01                                                                                          |
| 2    | TC-R1-45-02, -03, -48                                                                                |
| 3    | TC-R1-45-02 (runtime); changed TC-R1-05-75, TC-R1-25-66                                              |
| 4    | TC-R1-45-10, -11, -12, -13, -14, -15, -16, -17, -18, -19, -20, -42; changed TC-R1-07-56, TC-R1-05-66 |
| 5    | TC-R1-45-21, -22, -23, -24, -25, -26, -13 (verify), -34 (d)                                          |
| 6    | TC-R1-45-30, -31, -32, -33, -34, -35, -36, -37, -38, -39, -40, -41, -43, -44, -45, -46, -47          |
| 7    | TC-R1-52-10, -11, -12, -13, -14, -15, -16, -17, -18; changed TC-R1-07-56                             |
| 8    | TC-R1-52-01, -02, -03, -04, -05 (notice); TC-R1-45-04, -05, -06                                      |
| 9    | TC-R1-52-30 (unit), -37 (unit)                                                                       |
| 10   | TC-R1-45-60, -61, -62, -63, -64, -65, -66, -67                                                       |
| 11   | TC-R1-52-05, -30, -31, -32, -33, -34, -35, -36, -37, -38, -39                                        |
| 12   | TC-R1-45-07                                                                                          |

All 75 test cases have a task: R1-45 has 51 (01 to 07, 10 to 26, 30 to 48, 60 to 67) and R1-52
has 24 (01 to 05, 10 to 18, 30 to 39).

## Proposed changes of the test cases (old -> new)

The lead must agree before the test-case file changes.

| Test case                                                             | Old                                                                                                          | New                                                                                                                                                                                                                                                                              | Cause                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| TC-R1-52-01, TC-R1-45-07, rule 9, the Settings table, open question 1 | `STAFF_SESSION_WARNING_SECONDS`                                                                              | `CONSOLE_SESSION_WARNING_SECONDS` (the same bounds and default)                                                                                                                                                                                                                  | TC-R1-24-02 forbids `STAFF_SESSION_*` names in the console sources.                    |
| TC-R1-45-02 (d)                                                       | The prefix, then 64 hex characters.                                                                          | The prefix, then the kind (`a:`, `p:`, `m:` or `u:`), then 64 hex characters.                                                                                                                                                                                                    | The key names of the R1-46 store.                                                      |
| TC-R1-45-31 and the Conventions                                       | `PA1` has the name `ANITA ROY`; the password `long-password-ANITA-77`.                                       | In the API tests the name is `ARUP SEN`; the password `long-password-arup-77`. (The e2e seed keeps `ANITA ROY`.)                                                                                                                                                                 | `SEEDS` of `apps/api/test/staff-world.ts`.                                             |
| TC-R1-45-48                                                           | A SQL function with the login of the OTP directory; `SELECT` from `staff_account` gives `permission denied`. | The directory `createStaffRecipientDirectory(db)` with the pool of the staff runtime; the 6 answers are the same; in place of the `permission denied` part: the directory of `apps/otp` gives `false` for a staff e-mail, and `hasAccount` with the channel `sms` gives `false`. | No migration and no new login (planner decision P4; open question 11).                 |
| TC-R1-45-14 (e)                                                       | An e-mail of 254 characters.                                                                                 | An e-mail of 254 characters with a local part of 64 characters and labels of 63 characters or fewer.                                                                                                                                                                             | The e-mail rules of `@prb/staff` and `@prb/notify` must both accept it.                |
| TC-R1-45-62                                                           | 1 test with (a) to (d) on 1 code page.                                                                       | 4 tests, each with a new code page.                                                                                                                                                                                                                                              | The right code of (b) is used; (d) would then show the text of `verification_invalid`. |
| Conventions (`e2e`)                                                   | The code comes from the memory e-mail adapter.                                                               | The code comes from the recorder notifier of the e2e services (`control.resetCode`).                                                                                                                                                                                             | The e2e services have no worker.                                                       |
| Conventions (new seeds)                                               | `PD1`, `PB1`, `PF1` are accounts of the seed.                                                                | The tests make them with `w.seedAccount`.                                                                                                                                                                                                                                        | `SEEDS` must not change.                                                               |

## Changed existing tests

| Test                                                | Old                                                  | New                                                                                   | Task                                                                                          |
| --------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| TC-R1-07-56 (`staff-routes.test.ts`)                | The route lists of `main`.                           | 3 more public routes; 2 more session routes.                                          | 4, 5, 6, 7                                                                                    |
| TC-R1-05-66 (`no-otp.test.ts`)                      | The admin group has no route that matches `/\/otp(\/ | $)/`.                                                                                 | No admin route starts with `/otp/v1/`; the only match is `POST /admin/v1/password-reset/otp`. | 4   |
| TC-R1-05-75 (`no-otp.test.ts`)                      | The admin group starts with no OTP setting.          | The admin group needs `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY`; the config has `staffOtp`. | 3                                                                                             |
| TC-R1-25-66 (`admin-env.test.ts`)                   | The keys of `adminTestEnv()` of `main`.              | 2 more keys with fake values.                                                         | 3                                                                                             |
| TC-R1-05 template counts (`templates.unit.test.ts`) | 7 e-mail templates.                                  | 8.                                                                                    | 1                                                                                             |
| R1-24 controls of `/sign-in`                        | No link.                                             | The link `Forgot your password?`.                                                     | 10                                                                                            |
| R1-24 notice list                                   | 3 keys.                                              | 4 keys.                                                                               | 8                                                                                             |

No change: TC-R1-07-80, TC-R1-07-05, TC-R1-24-01, TC-R1-24-02, TC-R1-24-65, TC-R1-39-21,
TC-R1-39-34, TC-R1-05-78, the R1-06 cases.

## Design conflicts

None. The item obeys design §10, §14 and §16. The points that change a fact of an earlier item
(the admin group now has OTP settings and a queue) are in "Changed existing tests" and in the open
questions 10 and 12.

## Open questions for the owner

1. **The warning time before the idle end.** A: 120 s, setting `CONSOLE_SESSION_WARNING_SECONDS`
   30 to 600. B: 60 s. C: 300 s. **Recommended: A (2 minutes).**
2. **The OTP of the staff reset.** A: the R1-05 values (6 digits, life 10 minutes, 5 tries, token
   life 10 minutes), no new setting. B: own settings with a shorter life (5 minutes).
   **Recommended: A.**
3. **A reset ends all sessions and all trusted devices of the account.** A: yes. B: only the
   sessions. C: nothing. **Recommended: A.**
4. **Who can reset a super admin.** A: self-service as the other roles; the 2FA still applies; the
   break-glass command stays for a lost 2FA. B: only the break-glass command (TC-R1-45-35 then
   changes to `ACC`, no job, `not_allowed`). **Recommended: A.**
5. **An account with no active 2FA cannot reset.** A: yes (the e-mail alone would give a full
   account); the person asks a super admin for a new first password. B: allow it.
   **Recommended: A.**
6. **The complete clears the password delays and locks of the login but keeps the second-factor
   lock.** A: as written. B: clear nothing. **Recommended: A.**
7. **Escape in the warning dialog.** A: the same as "Stay signed in" (1 extend). B: close with no
   extend. **Recommended: A.** In the dialog of the absolute end, Escape does nothing (P12).
8. **The audit row `staff.password_reset_requested`.** A: 1 row for each allowed request, also for
   an unknown e-mail (`object_id` null). B: only for a known account (then the database work shows
   the path). **Recommended: A.**
9. **Bengali texts of the console.** The console and the OTP e-mails are English only. A: English
   in this item; Bengali with a later language item. B: Bengali drafts now. **Recommended: A.**
10. **The health of the admin group.** The admin group now uses the queue Redis. A: `/health` does
    not report it (TC-R1-39-34 stays); a lost queue Redis shows in the log line
    `staff_password_reset_failed`. B: report it as the candidate group does. **Recommended: A in
    this item, B as a follow-up item.**
11. **The login of the staff directory.** A: the pool of the staff runtime (`prb_app`), no
    migration. B: a SQL function and a login with only `EXECUTE` (central migration `0028`).
    **Recommended: A:** the admin group already reads `staff_account`.
12. **The queue Redis is down.** A request of a known e-mail then gives `500` and a request of an
    unknown e-mail gives `ACC` (the candidate reset of R1-06 does the same). A: keep it and make a
    follow-up item for the 2 resets. B: a quiet notifier in this item (the request gives `ACC` and
    1 log line). **Recommended: A.**
13. **The notice e-mail after the reset.** A: the existing template
    `account_security_notice_email`. B: a new staff template with a console text.
    **Recommended: A** when its text has no candidate word; else B (the implementer reads the text
    and tells the lead).
14. **The secrets of the admin group.** The admin group now holds `OTP_HMAC_KEY` and
    `NOTIFY_JOB_KEY`. A: the same names and values as the OTP service and the worker. B: an own
    HMAC key for the staff codes (`NOTIFY_JOB_KEY` must stay equal to the worker).
    **Recommended: A.**

## Owner answers (2026-12-18, lead review of #110)

| Question                                                      | Answer                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Q1 warning time                                               | **300 s** (not 120): the default of `CONSOLE_SESSION_WARNING_SECONDS` is 300; the range stays 30 to 600.           |
| Q2 OTP life and length                                        | The R1-05 values (6 digits, 600 s, 5 tries, token 600 s).                                                          |
| Q3 reset ends sessions and trusted devices                    | Yes, both.                                                                                                         |
| Q4 who can reset a super admin                                | Self-service (the 2FA still applies; the break-glass command stays).                                               |
| Q5 reset with no active 2FA                                   | No reset (the decoy).                                                                                              |
| Q6 the second-factor tries lock                               | **Clear** it on a successful reset (not keep), with 1 audit row `staff.login_unlock` `{ "by": "password_reset" }`. |
| Q7 Escape in the warning                                      | The same as "Stay signed in".                                                                                      |
| Q8 audit row for an unknown e-mail                            | Yes.                                                                                                               |
| Q9 Bengali console texts                                      | English now.                                                                                                       |
| Q10 e-mail in `audit_change`                                  | Keep.                                                                                                              |
| Q11 IP-only limit of the reset request                        | Follow-up: R1-81.                                                                                                  |
| Q12 the answer time when the queue Redis is down              | Keep now; follow-up for the staff and the candidate reset: R1-82.                                                  |
| Q13 the notice template                                       | Reuse `account_security_notice_email`.                                                                             |
| Q14 the queue Redis in the admin `/health`                    | Follow-up: R1-83.                                                                                                  |
| Q15 the admin group holds `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY` | Accept.                                                                                                            |

Fixes of the lead review: the complete ends the sessions and the trusted devices before the write,
uses the token in the transaction of the write (a failed write keeps it), and ends them again after
the commit with up to 3 tries; `updateStaffPassword` needs the status `active`; `GET
/admin/v1/session` never moves the idle end (`@NoSessionTouch`).
