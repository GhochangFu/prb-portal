# R1-07 Staff Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A staff member has a personal account in the admin group of `apps/api`. The login has 2
steps: an Argon2id password, then an authenticator code (RFC 6238) or a recovery code. One guard
protects the whole admin group: it denies by default, and it checks the role, the permission and
the scope on the server for each request. A super admin manages the staff accounts. A command makes
the first super admin. Each data change is in the audit log, and no secret is in the audit log, a
log line, an error or Redis.

**Architecture:** Back end only. No console screen (R1-24). The item has 5 parts.

- **`@prb/db` (change).** 1 new central migration file `NNNN_staff_account.sql` (the 3 tables, the
  rights, and the audit functions with the new redaction list). The trigger check accepts 1 digest
  for each database: the digest of the newest applied file of a list of steps.
- **`@prb/staff` (new package `packages/staff`).** The permission catalogue and the decision
  function, RFC 6238, the encryption of the TOTP secret, the recovery codes, the rules (e-mail,
  name, password), the settings loader, the SQL of the 3 staff tables, and the command
  `create-super-admin`. Only this package reads the staff tables.
- **`@prb/http`, `@prb/testing` (small changes).** The new error codes. `staffTestEnv()`.
- **`apps/api`, admin group (change).** The folder `apps/api/src/staff/`: the runtime, the Redis
  stores (sessions, pending login, tries, IP limit, last TOTP step), `StaffGuard` with the route
  markers and the route check at the start, and the routes under `/admin/v1`.
- **`apps/api`, candidate group (no change).** No file under `apps/api/src/account/` changes.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24 (`node:crypto`: `createHmac`,
`createCipheriv` `aes-256-gcm`, `hkdfSync`, `randomBytes`, `timingSafeEqual`; `node:util`
`parseArgs`), NestJS 12 (`DiscoveryService`, `Reflector`), class-validator, Zod 4, Kysely 0.29,
`pg` 8, ioredis 6 (Lua scripts with `defineCommand`), PostgreSQL 16, Redis 7, Vitest 5 with V8
coverage, Testcontainers 12, supertest. No new outside dependency. No TOTP library.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §10, §16, §16.1, §14, §5.1. Test
cases: `docs/superpowers/plans/items/R1-07-staff-accounts.test-cases.md` (88 cases, TC-R1-07-01 to
TC-R1-07-88). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** In `ROADMAP.md`, only the row R1-07 changes (the state, the plan link, the pull
request link). The lead agent changes it.

---

## Planner decisions (names and values that the design leaves to the builder)

Design §20 and the notes of the test-case file leave these to the builder. A decision with the mark
**(differs)** is not the text of the test-case file. The lead agent tells the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The command is `pnpm --filter @prb/staff cli create-super-admin --email <email> --name <name>`. Its function is `runStaffCli` of `@prb/staff` (the test-case file says `runCli`). `pnpm --filter @prb/db cli bootstrap` stays as it is.                                                                                                                                                                                                                                                                     |
| P2  | **(differs)** `GET /admin/v1/meta` stays `@Public()` (R1-01; the image test TC-R1-01-37 and TC-R1-01-18 use it with no login). The public routes of `M` are `GET /health`, `GET /admin/v1/meta`, `POST /admin/v1/session` and `DELETE /admin/v1/session` (a log out with no session gives `204`, TC-R1-07-49 (d)). TC-R1-07-56 names only 2.                                                                                                                                                                |
| P3  | **(differs)** The enrolment start writes `staff_account.totp_secret_enc` (TC-R1-07-38), so it writes 1 `audit_event` with the new action `staff.totp_enrol_started`. TC-R1-07-86 gets this action before each `staff.totp_enrolled`. The audit counts of TC-R1-07-40 are recorded after the enrolment start, so they do not change.                                                                                                                                                                         |
| P4  | The last accepted TOTP step of an account is in Redis (`staff:totp:step:<h>`, 1 Lua script, TTL 600 s). A login then writes no `audit_change` row (TC-R1-07-27). The steps `s-1` to `s+1` are 90 s, so a key that is 600 s old is not necessary.                                                                                                                                                                                                                                                            |
| P5  | A recovery code is stored as the lower-case hex HMAC-SHA-256 of `<accountId>:<code without dashes, upper case>`. The HMAC key is `hkdfSync('sha256', STAFF_TOTP_KEY, '', 'prb-staff/recovery-code/v1', 32)`. Thus a code of another account never matches (TC-R1-07-46). A used code and a code of a reset 2FA keep their rows with `used_at` set: `prb_app` has no `DELETE` right.                                                                                                                         |
| P6  | A first password has 20 characters of the alphabet `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789` (56 characters, no `0 O 1 l I`), each from `crypto.randomBytes` with rejection of the bytes from 224 up. The notes give no alphabet.                                                                                                                                                                                                                                                         |
| P7  | `staff_permission_grant.drive_code` is `not null` and has a foreign key to `drive_database (drive_code)`. Thus no staff code reads the table of another module (§5.1), and an unknown drive is SQLSTATE `23503` (`unknown_drive`). A grant always names 1 drive (§10). The scope `all` is only for the built-in sets of `super_admin` and `prb_admin`.                                                                                                                                                      |
| P8  | The unique key of the e-mail is the index `staff_account_email_key` on `lower(email)`. The table has no check "lower case", because TC-R1-07-06 (d) needs `23505`, not `23514`. The store writes only the normal form.                                                                                                                                                                                                                                                                                      |
| P9  | Each change of the status or of the role of an account, and the command `create-super-admin`, takes `pg_advisory_xact_lock(7265, 1)` first in its transaction. Thus "the last active super admin" and "no super admin yet" have 1 writer at a time (TC-R1-07-13, TC-R1-07-73). The keys `7262` to `7264` are in use.                                                                                                                                                                                        |
| P10 | A role change is refused with `grants_exist` when the account has an active grant, for each new role (the simple rule; TC-R1-07-75).                                                                                                                                                                                                                                                                                                                                                                        |
| P11 | The login IP limit counts `POST /admin/v1/session`, `POST /admin/v1/session/second-factor` and `POST /admin/v1/session/enrol/verify`, after the body is valid (as R1-06 P10). A test that sends more than 20 such requests uses a new IP address for each account.                                                                                                                                                                                                                                          |
| P12 | Redis keys, all with a keyed hash (HMAC-SHA-256 with `STAFF_SESSION_HMAC_KEY`), never a clear value: `staff:sess:<h>`, `staff:sess:acct:<h>`, `staff:sess:gen:<h>`, `staff:pend:<h>`, `staff:try:pw:<h>`, `staff:try:2f:<h>`, `staff:ip:<h>`, `staff:totp:step:<h>`. The clock of the service decides each end. The Redis TTL is only for the clean-up (the end plus 60 s).                                                                                                                                 |
| P13 | A request of `M` with a method that changes data and a `Content-Type` that is not `application/json` gives `415` (the rule of `apps/otp/src/portal-request.guard.ts`). A request with no `Content-Type` (for example `DELETE /admin/v1/session`) passes this rule.                                                                                                                                                                                                                                          |
| P14 | The route scope of `@RequirePermission` is `{ kind: 'all' }`, `{ kind: 'drive', drive }`, `{ kind: 'board', drive, board }` or `{ kind: 'venue', drive, venue }`. `drive`, `board` and `venue` are names of path parameters.                                                                                                                                                                                                                                                                                |
| P15 | Log events of `M`: `staff_login_failed`, `staff_login_locked`, `staff_login_succeeded`, `staff_second_factor_failed`, `staff_second_factor_locked`, `staff_logout`, `staff_session_check_failed`, `staff_access_check_failed`, `staff_login_error`, `staff_admin_error`, `staff_password_change_error` (the password change of the own account), `staff_password_rehash_failed`. The fields are `accountId` or `emailMasked` (`sa***@prb.example.test`: 2 characters of the local part), `ip`, `requestId`. |
| P16 | The management logic is `StaffAdminService` in `apps/api`. `@prb/staff` has the SQL functions, and the test seed calls them in `withAudit`.                                                                                                                                                                                                                                                                                                                                                                 |

## Test case → task

The owner task has the `it` of the whole test case. A part in another task has the same ID and a
text in brackets, for example `TC-R1-07-08 (marker) ...`.

| Test cases                                                         | Owner task | Test files                                                                                                                                               |
| ------------------------------------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-07-06, -07                                                   | 1          | `packages/db/test/staff-account.test.ts`, `packages/db/test/staff-redaction.unit.test.ts` (parts of -08), `packages/repo-tests/src/audit-files.test.ts`  |
| TC-R1-07-09, -10, -26, -65                                         | 2          | `packages/staff/test/secret-box.unit.test.ts`, `password-hasher.unit.test.ts`, `totp.unit.test.ts`, `catalogue.unit.test.ts`, `rules.unit.test.ts`       |
| TC-R1-07-01, -02, -03, -04                                         | 3          | `packages/staff/test/config.unit.test.ts`, `apps/api/test/staff-config.test.ts`, `apps/api/test/timing/main.test.ts`                                     |
| (parts of -45, -69, -73, -78, -79)                                 | 4          | `packages/staff/test/store.test.ts`, `packages/repo-tests/src/staff-boundaries.test.ts`                                                                  |
| TC-R1-07-11, -12, -13, -14, -15                                    | 5          | `packages/staff/test/cli.test.ts`, `packages/staff/test/cli.unit.test.ts`                                                                                |
| (parts of -21, -22, -29, -33, -47)                                 | 6          | `apps/api/test/staff-stores.test.ts`                                                                                                                     |
| TC-R1-07-47, -48, -53, -54, -55, -57, -58, -59, -60, -61, -63, -66 | 7          | `apps/api/test/staff-guard.test.ts`, `apps/api/test/staff-route-check.test.ts`                                                                           |
| TC-R1-07-17 to -25, -27 to -35, -49, -50, -51                      | 8          | `apps/api/test/staff-login.test.ts`, `apps/api/test/staff-second-factor.test.ts`, `apps/api/test/staff-session.test.ts`                                  |
| TC-R1-07-16, -38 to -46                                            | 9          | `apps/api/test/staff-enrolment.test.ts`                                                                                                                  |
| TC-R1-07-08, -37, -52, -62, -67 to -82, -85                        | 10         | `apps/api/test/staff-admin.test.ts`, `apps/api/test/staff-admin-grants.test.ts`                                                                          |
| TC-R1-07-64, -83, -84                                              | 11         | `apps/api/test/staff-password.test.ts`                                                                                                                   |
| TC-R1-07-05, -36, -56, -86, -87, -88                               | 12         | `packages/repo-tests/src/staff-source.test.ts`, `env-example.test.ts`, `apps/api/test/staff-routes.test.ts`, `apps/api/test/e2e/staff-flows.e2e.test.ts` |

Count: Task 8 has 9
(-17 to -25) + 9 (-27 to -35) + 3 = 21. Task 10 has 1 + 1 + 1 + 1 + 16 (-67 to -82) + 1 = 21. The
sum is 2 + 4 + 4 + 5 + 12 + 21 + 10 + 21 + 3 + 6 = 88. Each test case has exactly 1 owner task. No
test case goes to "Design conflicts".

## Task order and parallel work

```
Wave 1 (parallel):  Task 1    Task 2
Wave 2 (parallel):  Task 3 (after 2)    Task 4 (after 1, 2)
Wave 3 (parallel):  Task 5 (after 4)    Task 6 (after 3)
Wave 4:             Task 7 (after 4, 6)
Wave 5 to 9:        Task 8 → Task 9 → Task 10 → Task 11 → Task 12
```

- Task 2 makes the package `packages/staff` and `src/index.ts`. Tasks 3, 4 and 5 each add their
  export lines to `src/index.ts`. After Task 2, run `pnpm install` to make the lock file again.
- Task 7 makes the test world `apps/api/test/staff-world.ts` and the probe module. Tasks 8 to 12
  change the world only to add a helper. A helper of 1 test file stays in that file.
- Task 8 adds all new error codes to `@prb/http`.

---

## Global Constraints

From the build plan and from the lead agent. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`, no `nosemgrep`.
- **Lead 1: the candidate files do not change.** No change of `apps/api/src/account/**`,
  `apps/portal`, `packages/drives`, `packages/drive-config` (parallel items R1-10 and R1-12). Use
  the R1-06 patterns as a copy of the shape, or import code that is outside
  `apps/api/src/account`: `@prb/http`, `hashPassword`, `verifyPassword` and `needsRehash` of
  `@prb/accounts`, `withAudit` and `errorFields` of `@prb/audit`. A generic part of
  `apps/api/src/account` gets a staff copy, not a move. The edits of shared files are small, and
  each one is in the section "Changes outside the item's own files". The test files of the
  candidate group get only the 3 edits that this section lists.
- **Lead 2: 1 migration file.** The plan text says `NNNN_staff_account.sql`. The build uses the
  working name `0008_staff_account.sql`. The name is in exactly 1 constant:
  `STAFF_ACCOUNT_MIGRATION` in `packages/db/src/audit-triggers.ts` (exported by `@prb/db`). Each
  test reads the name from this constant. No test, no source file and no document has the text
  `0008_staff_account`. The lead agent renames the file and the constant at the final merge.
- **Lead 3: audit redaction.** The columns `staff_account.password_hash`,
  `staff_account.totp_secret_enc` and `staff_recovery_code.code_hash` are never a value in
  `audit_change`.
- **Lead 4: the first super admin.** The command has no default password. Each secret comes from
  the environment. `.env.example` has only fake development values.
- **Lead 5: audit.** Each change of a staff account, a grant or a recovery code is inside
  `withAudit` of `@prb/audit`, with the actor context of R1-03, and a test shows the rows.
- **Lead 6: TDD.** Each task: the red tests (each name starts with a TC ID), the commit
  `test(red): TC-...`, then the code commit. A code commit never adds a test.
- **Lead 7: product questions.** The plan decides no product question. Each proposed value of the
  test-case file is option A in "Questions for the owner".
- **Lead 8.** No console UI. No legacy code and no legacy value.
- NestJS, 1 code base, the groups `candidate` and `admin` (`API_GROUP`, §5.1). The staff routes are
  only in the admin group.
- A module never reads the tables of another module (§5.1). Only `packages/staff/src` has SQL for
  `staff_account`, `staff_permission_grant` and `staff_recovery_code`.
- No dynamic SQL from user input (§16). Each value is a parameter of the Kysely `sql` tag. No
  `sql.raw`, `sql.lit`, `sql.id`, `sql.ref` in `packages/staff/src`.
- Each endpoint checks the login and the permission on the server (§16). `StaffGuard` denies by
  default. The role, the grants and the scope come from PostgreSQL for each request. The body, the
  query and the headers of the browser never set the actor, the role, the permission or the scope.
- Passwords use Argon2id. No fixed OTP and no master password: the TOTP check compares only with
  codes made from the secret of the account. A TOTP secret, a recovery code and a first password
  are in exactly 1 answer each, and never in a log line.
- No secret in code, configuration files, tables, logs or test fixtures (§16). Each test key, test
  password and test TOTP secret is made at run time. Exception: the RFC 6238 test secret
  `12345678901234567890` is only in `packages/staff/test/totp.unit.test.ts`.
- Error responses show no technical detail (§16): exactly `{ "error": <code>, "requestId": <uuid> }`
  (`SafeErrorFilter`). A database error never goes to the filter as it is: each staff service
  catches it, writes 1 log line with `errorFields(error)`, and throws
  `InternalServerErrorException`.
- Test data is synthetic. The tests use real PostgreSQL and Redis in test containers. No test is
  skipped. Line coverage of `@prb/staff`, `api`, `@prb/db`, `@prb/http` and `@prb/testing` is 80 %
  or more. `packages/staff/vitest.config.ts` has the coverage settings of
  `packages/accounts/vitest.config.ts`.
- Run `pnpm exec prettier --write` on each changed file before the commit.

## Review Focus

No Review Focus line of the build plan has "R1-07" as its owner. 2 lines apply through the test
cases. They are copied here, with the test steps that pin them.

- **Line 3 (R1-03, used again).** "Someone changes data with direct SQL, not through the API.
  Expected: the audit trigger records the change with the database user, and the hash chain check
  still passes." Test steps: Task 7 (TC-R1-07-63: a direct SQL change of the status and of the
  role is used at the next request), Task 12 (TC-R1-07-86: the chain check passes).
- **Line 5 (R1-05, used again).** "OTP abuse: many requests ... from one IP address, and guesses.
  Expected: the limits refuse the request after the configured count, a used or expired OTP is
  refused, and the response does not show whether an account exists." Test steps: Task 8
  (TC-R1-07-19, -21, -22, -29, -30, -31, -32), Task 9 (TC-R1-07-44, -45, -46).

## Conventions of the tests

These come from the test-case file ("In all sections"). Use the same names in the test code.

- `S7`: `staffTestEnv()` of `@prb/testing` (Task 3) with `NODE_ENV=test`, `API_GROUP=admin`,
  `TRUST_PROXY_HOPS=1`. The numeric settings have their defaults.
- `E`: `useStaffWorld()` of `apps/api/test/staff-world.ts` (Task 7): `startAuditWorld()` with
  `stateA('kpsi26', 'wbpc26')`, `startOwnRedis()` with `FLUSHALL` before each test, no staff row
  before each test (a delete with `guardOff`), and an audit watermark as in `account-world.ts`.
- `T0` is `2026-12-08T10:00:00.000Z`. The world has `at(seconds)`. `s0` is
  `Math.floor(T0 / 30000)`. `code(K, s)` is `totpAt(K, s)` of `apps/api/test/staff-totp.ts`: an own
  copy of RFC 6238 in the test code (it does not import `@prb/staff`).
- `IPA` `203.0.113.7`, `IPB` `203.0.113.8`. `UA` `prb-test/1.0`. The origin is
  `https://console.prb.example.test`.
- `Q1` to `Q9` come from `testPassword('staff')`. `K_<name>` comes from `randomBytes(20)` in the
  seed. The accounts `SA1`, `SA2`, `PA1`, `PU1`, `PU2`, `PU3`, `VO1` are `w.seed('SA1')` and so on.
- "No secret" is `expectNoSecret(text, secrets)`. Task 7 puts a staff copy in `staff-world.ts`.
- "The actor context of `X` from `ip`" is `expectActor(row, account, ip, res)` of `staff-world.ts`.

---

## Task 1: The staff tables and the redaction steps (`@prb/db`)

**Depends on:** nothing. **Parallel with:** Task 2.

**Files:**

- Create: `packages/db/migrations/central/0008_staff_account.sql` (working name of
  `NNNN_staff_account.sql`)
- Modify: `packages/db/src/audit-triggers.ts`, `packages/db/src/migration-runner.ts`,
  `packages/db/src/index.ts` (1 export line)
- Create (tests): `packages/db/test/staff-account.test.ts`,
  `packages/db/test/staff-redaction.unit.test.ts`
- Modify (tests): see "Changes outside the item's own files", rows D1 to D4
- Do not edit an applied file (`0001` to `0007`).

**Interfaces (exact).** The current signatures on `main` are
`auditTriggerProblems(db: QueryExecutorProvider): Promise<TriggerProblem[]>` and
`ensureAuditTriggers(trx, migration: string, required: boolean, guardRequired: boolean, redactionRequired: boolean): Promise<void>`.

```ts
// packages/db/src/audit-triggers.ts
export const STAFF_ACCOUNT_MIGRATION = '0008_staff_account'; // the only place of the name

export interface RedactionStep {
  migration: string; // the file that replaces audit_record_change() with this list
  columns: readonly (readonly [table: string, column: string])[];
}

// 1 line for each file that changes the list, in the order of the file names. A database has the
// list of its newest applied step. A drive database never has a central step.
export const REDACTION_STEPS: readonly RedactionStep[] = [
  { migration: REDACTION_MIGRATION, columns: [['candidate_account', 'password_hash']] },
  {
    migration: STAFF_ACCOUNT_MIGRATION,
    columns: [
      ['candidate_account', 'password_hash'],
      ['staff_account', 'password_hash'],
      ['staff_account', 'totp_secret_enc'],
      ['staff_recovery_code', 'code_hash'],
    ],
  },
];

// The list of the newest step (the central database with all files). Unchanged name.
export const AUDIT_REDACTED_COLUMNS: readonly (readonly [table: string, column: string])[];

// auditFunctionDigest(auditRecordChangeSource(columns)) of the last step whose file is in
// `applied`. With no such file: the digest of the first step (a state before 0006 then gives the
// problem redaction_list_changed, as before).
export function redactionDigestOf(applied: Iterable<string>): string;

// redactionDigest not given: the function reads the names of public.schema_migration of the
// database and uses redactionDigestOf(names). The runner always gives the value.
export async function auditTriggerProblems(
  db: QueryExecutorProvider,
  redactionDigest?: string,
): Promise<TriggerProblem[]>;

export async function ensureAuditTriggers(
  trx: Transaction<unknown>,
  migration: string,
  required: boolean,
  guardRequired: boolean,
  redactionDigest: string | null, // null: before REDACTION_MIGRATION (was redactionRequired false)
): Promise<void>;
```

- In the fixed query of `auditTriggerProblems`, the text
  `= '8f5dd9d2b8c4a04524eca8a4522207738f70a89a9c1bd6aaf3be5fba322dd7b9')` becomes `= ${expected})`
  (a parameter). No hex digest stays in `audit-triggers.ts`: each digest is computed from its list.
- `runMigrations`: keep a set `done` of the applied names. Before the check of a file, add its
  name to `done`. `redactionDigest` is `null` when `done` has no step file, else
  `redactionDigestOf(done)`. The history that the runner read at the start decides, not a table
  that a file can change.
- `auditRecordChangeSource(columns)` keeps its signature. Its default is `AUDIT_REDACTED_COLUMNS`.

**The file `NNNN_staff_account.sql`** (1 file, in this order):

```sql
create table staff_account (
  id                   uuid        not null,
  email                text        not null,
  name                 text        not null,
  role                 text        not null,
  status               text        not null,
  password_hash        text        not null,
  password_must_change boolean     not null,
  totp_secret_enc      text,
  totp_enabled_at      timestamptz,
  created_at           timestamptz not null,
  updated_at           timestamptz not null,
  constraint staff_account_pkey primary key (id),
  constraint staff_account_email_check check (char_length(email) between 3 and 254),
  constraint staff_account_name_check check (char_length(name) between 1 and 200),
  constraint staff_account_role_check
    check (role in ('super_admin', 'prb_admin', 'prb_user', 'vle_operator')),
  constraint staff_account_status_check check (status in ('active', 'disabled')),
  constraint staff_account_password_hash_check check (password_hash like '$argon2id$%'),
  constraint staff_account_totp_check check (totp_enabled_at is null or totp_secret_enc is not null)
);
create unique index staff_account_email_key on staff_account (lower(email));

create table staff_permission_grant (
  id         uuid        not null,
  account_id uuid        not null,
  code       text        not null,
  drive_code text        not null,
  board_code text,
  venue_code text,
  granted_at timestamptz not null,
  revoked_at timestamptz,
  constraint staff_permission_grant_pkey primary key (id),
  constraint staff_permission_grant_account_id_fkey foreign key (account_id)
    references staff_account (id),
  constraint staff_permission_grant_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint staff_permission_grant_code_check check (code ~ '^[a-z_]+\.[a-z_]+$'),
  constraint staff_permission_grant_scope_check check (board_code is null or venue_code is null),
  constraint staff_permission_grant_board_check
    check (board_code is null or board_code ~ '^[A-Za-z0-9_-]{1,32}$'),
  constraint staff_permission_grant_venue_check
    check (venue_code is null or venue_code ~ '^[A-Za-z0-9_-]{1,32}$')
);
create unique index staff_permission_grant_active_key on staff_permission_grant
  (account_id, code, drive_code, coalesce(board_code, ''), coalesce(venue_code, ''))
  where revoked_at is null;

create table staff_recovery_code (
  id         uuid        not null,
  account_id uuid        not null,
  code_hash  text        not null,
  created_at timestamptz not null,
  used_at    timestamptz,
  constraint staff_recovery_code_pkey primary key (id),
  constraint staff_recovery_code_account_id_fkey foreign key (account_id)
    references staff_account (id),
  constraint staff_recovery_code_hash_check check (code_hash ~ '^[0-9a-f]{64}$')
);
create index staff_recovery_code_account_idx on staff_recovery_code (account_id);
```

Rights (each right is explicit, as in `0007`):

- `revoke all on staff_account, staff_permission_grant, staff_recovery_code from public, prb_app, prb_read;`
- `prb_app`: `select, insert` on the 3 tables;
  `update (name, role, status, password_hash, password_must_change, totp_secret_enc, totp_enabled_at, updated_at)`
  on `staff_account`; `update (revoked_at)` on `staff_permission_grant`; `update (used_at)` on
  `staff_recovery_code`. No `DELETE`, no `TRUNCATE`.
- `prb_read`:
  `select (id, email, name, role, status, password_must_change, totp_enabled_at, created_at, updated_at)`
  on `staff_account`; `select` on `staff_permission_grant`;
  `select (id, account_id, created_at, used_at)` on `staff_recovery_code`.

Then the 2 audit functions, as in the central file `0006_audit_redaction.sql`:

- `create or replace function audit_record_change()` with the same header. The body is
  `auditRecordChangeSource(REDACTION_STEPS[1].columns)`: the `values` list has the 4 pairs.
- `create or replace function audit_trigger_problems()` with the body of `0006` and the digest
  `auditFunctionDigest(auditRecordChangeSource(REDACTION_STEPS[1].columns))`. The implementer
  computes the 64 hex digits 1 time and writes them in this file only.

The runner adds the triggers `audit_row` (argument `id`), `audit_truncate` and `audit_delete_guard`
to the 3 tables after the file.

- [ ] **Step 1: Write the failing tests.**
  - `packages/db/test/staff-redaction.unit.test.ts` (no database). `FILE` is
    `` `../migrations/central/${STAFF_ACCOUNT_MIGRATION}.sql` ``.
    - `it('TC-R1-07-08 (source) the steps, the function text of the staff file and its digest are the same', ...)`:
      `REDACTION_STEPS` has 2 steps; step 0 is
      `{ migration: '0006_audit_redaction', columns: [['candidate_account', 'password_hash']] }`;
      the columns of step 1 are the 4 pairs above. `AUDIT_REDACTED_COLUMNS` is the list of step 1.
      The body of `audit_record_change` in `FILE` (each run of white space made 1 space) is equal
      to `auditRecordChangeSource(REDACTION_STEPS[1].columns)`. The only 64-hex text in `FILE` is
      the digest of that source. `audit-triggers.ts` has no 64-hex text. The body has no `execute`,
      no `format(`, no `--` and no `/*`.
    - `it('TC-R1-07-08 (digest of a database) redactionDigestOf gives the digest of the newest applied step', ...)`:
      `redactionDigestOf([])` and `redactionDigestOf(['0001_platform', '0006_audit_redaction', '0007_candidate_account'])`
      give the digest of step 0. With `STAFF_ACCOUNT_MIGRATION` in the list, the digest of step 1.
      The 2 digests are different.
  - `packages/db/test/staff-account.test.ts` (the world of `candidate-account.test.ts`):
    - `it('TC-R1-07-06 the migration makes the 3 tables, the checks, the keys and the triggers', ...)`:
      `migrateCentral` on a database with the files up to `0007` gives
      `{ applied: [STAFF_ACCOUNT_MIGRATION] }`. The columns of the 3 tables are the lists above
      (name, type, null allowed). Each table has the enabled triggers `audit_delete_guard`,
      `audit_row` (argument `id`) and `audit_truncate`. `select * from audit_trigger_problems()`
      gives 0 rows, and `auditTriggerProblems(admin)` gives `[]`. As `prb_app` with
      `inCandidateActor`: (a) `role` `candidate` → `23514`; (b) `status` `locked` → `23514`;
      (c) `password_hash` `plain-text` → `23514`; (d) `SA1@prb.example.test` after
      `sa1@prb.example.test` → `23505`.
    - `it('TC-R1-07-06 (drive) a drive database keeps the list of 0006 and has 0 problems', ...)`:
      after all files, `auditTriggerProblems` gives `[]` on `prb_central` and on a drive database.
      The `prosrc` of `audit_record_change()` of the drive has 1 pair, of the central database 4.
    - `it('TC-R1-07-06 (runner) a file that puts the 0006 function back in the central database fails', ...)`:
      `migrateCentral` with a test folder that has all files and `9401_test_old_redaction`
      (`create or replace function audit_record_change()` with
      `auditRecordChangeSource(REDACTION_STEPS[0].columns)`) rejects with `MigrationError`
      `audit_trigger_disabled`; the detail contains `audit_record_change: redaction_list_changed`.
    - `it('TC-R1-07-07 prb_app cannot delete or truncate, and prb_read cannot read the secret columns', ...)`:
      seed 2 accounts and 1 grant by SQL. (a) as `prb_app` with the actor:
      `delete from staff_account where id = $1` and `delete from staff_permission_grant` → `42501`.
      (b) `truncate staff_account` → `42501`. (c) as a member of `prb_read`:
      `select password_hash from staff_account`, `select totp_secret_enc from staff_account`,
      `select code_hash from staff_recovery_code` → `42501`;
      `select email, role, status from staff_account` → 2 rows. The rows are still there. No error
      text has a column value.
    - `it('TC-R1-07-08 (marker) the trigger writes the marker for the 3 staff columns', ...)`: as
      `prb_app` with the actor, insert 1 `staff_account` with a secret and 1 `staff_recovery_code`;
      update `totp_secret_enc`; update `status`. In each `audit_change` row, `password_hash`,
      `totp_secret_enc` and `code_hash` are `{"redacted":true,"changed":<boolean>}` (`changed`
      `false` for the status update). A null `totp_secret_enc` stays JSON `null`. `email`, `role`
      and `status` have their real values.
  - `packages/repo-tests/src/audit-files.test.ts`: change `TC-R1-42-68` (row D3) and add
    `it('TC-R1-07-08 (files) the staff file has the check text of 0006 with its own digest, and no dynamic SQL', ...)`.
    The test reads the file name from the text of `audit-triggers.ts` with
    `/STAFF_ACCOUNT_MIGRATION = '([0-9a-z_]+)'/`.

- [ ] **Step 2: Run the tests and see them fail.**

  ```sh
  pnpm --filter @prb/db exec vitest run test/staff-redaction.unit.test.ts test/staff-account.test.ts
  pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts
  ```

  Expected: no export `STAFF_ACCOUNT_MIGRATION`, `REDACTION_STEPS`, `redactionDigestOf`.

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-06, TC-R1-07-07, TC-R1-07-08 (database parts)"`

- [ ] **Step 4: Write the code.** The file, the constants, `redactionDigestOf`, the parameter of
      the query, the runner. Then the edits of rows D1 to D4. A test that builds a function body
      for a drive database with `auditRecordChangeSource()` now gives
      `REDACTION_STEPS[0].columns`. A test that calls `auditTriggerProblems` with a login that
      cannot read `schema_migration` gives the digest as the second argument.

- [ ] **Step 5: Run all tests.**

  ```sh
  pnpm --filter @prb/db test && pnpm --filter @prb/repo-tests test
  pnpm --filter @prb/audit test && pnpm --filter @prb/summary test && pnpm --filter @prb/test-world test
  pnpm --filter @prb/accounts test
  ```

  Expected: all pass. The chain check of `@prb/audit` calls `audit_trigger_problems()` of the
  database, so it proves the new function.

- [ ] **Step 6: Commit.** `git commit -m "feat(db): staff account tables and a redaction list for each applied step"`

---

## Task 2: The pure parts of `@prb/staff`

**Depends on:** nothing. **Parallel with:** Task 1.

**Files:**

- Create: `packages/staff/package.json` (name `@prb/staff`; the scripts of
  `packages/accounts/package.json` plus
  `"cli": "node --env-file-if-exists=../../.env dist/cli.js"`; dependencies `@prb/accounts`,
  `@prb/audit`, `@prb/config`, `@prb/db`, `kysely`, `zod`; devDependencies `@prb/test-world`,
  `@prb/testing`, `@types/pg`, `pg`), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`,
  `turbo.json` (copies of `packages/accounts`)
- Create: `packages/staff/src/index.ts`, `catalogue.ts`, `totp.ts`, `secret-box.ts`,
  `recovery-codes.ts`, `rules.ts`, `first-password.ts`, `password-hasher.ts`, `errors.ts`
- Create (tests): `packages/staff/test/catalogue.unit.test.ts`, `totp.unit.test.ts`,
  `secret-box.unit.test.ts`, `password-hasher.unit.test.ts`, `rules.unit.test.ts`

**Interfaces (exact).**

```ts
// errors.ts
export type StaffRuleCode =
  | 'invalid_email'
  | 'invalid_name'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data';
export class StaffRuleError extends Error {
  readonly code: StaffRuleCode;
} // the message is the code

// catalogue.ts
export const STAFF_ROLES = ['super_admin', 'prb_admin', 'prb_user', 'vle_operator'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type ScopeKind = 'all' | 'drive' | 'board' | 'venue';
export interface PermissionRule {
  scopes: readonly ScopeKind[];
  roles: readonly StaffRole[];
}
export const PERMISSIONS = {
  'staff.manage': { scopes: ['all'], roles: ['super_admin'] },
  'audit.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
  'dashboard.read': { scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] },
  'results.confirm': { scopes: ['drive'], roles: ['super_admin', 'prb_admin'] },
  'helpdesk.search': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'verification.work': { scopes: ['drive', 'board', 'venue'], roles: ['super_admin', 'prb_user'] },
  'document.check': { scopes: ['drive', 'board', 'venue'], roles: ['super_admin', 'prb_user'] },
  'interview.marks': { scopes: ['drive', 'venue'], roles: ['super_admin', 'prb_user'] },
  'payment.reconcile': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'caste_change.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'duplicate.review': { scopes: ['drive'], roles: ['super_admin', 'prb_user'] },
  'esahaj.kiosk': { scopes: ['drive'], roles: ['super_admin', 'vle_operator'] },
} as const satisfies Record<string, PermissionRule>;
export type PermissionCode = keyof typeof PERMISSIONS;
export const PRB_ADMIN_PERMISSIONS: readonly PermissionCode[] = [
  'dashboard.read',
  'results.confirm',
  'audit.read',
];
export const GRANT_ROLES: readonly StaffRole[] = ['prb_user', 'vle_operator'];
export function isStaffRole(value: unknown): value is StaffRole;
export function isPermissionCode(value: unknown): value is PermissionCode;

export interface GrantScope {
  driveCode: string;
  boardCode: string | null;
  venueCode: string | null;
}
export interface GrantView extends GrantScope {
  code: string;
  revokedAt: Date | null;
}
export type Target =
  | { kind: 'all' }
  | { kind: 'drive'; driveCode: string }
  | { kind: 'board'; driveCode: string; boardCode: string }
  | { kind: 'venue'; driveCode: string; venueCode: string };

// Deny by default. false for an unknown role, an unknown code, and a role that is not in the
// roles of the code. super_admin: true. prb_admin: true only for PRB_ADMIN_PERMISSIONS (each
// target). prb_user and vle_operator: false for the target `all`; else true only when a grant
// with revokedAt null has the same code and the same driveCode, and (a) no board and no venue
// (the whole drive), or (b) its boardCode and a `board` target with the same code, or (c) its
// venueCode and a `venue` target with the same code. Each compare is exact (case-sensitive).
export function allows(
  role: string,
  grants: readonly GrantView[],
  code: string,
  target: Target,
): boolean;

export type GrantRefusal =
  'unknown_permission' | 'role_takes_no_grants' | 'permission_not_allowed' | 'scope_not_allowed';
// The first refusal in this order, or null: the code is not in the catalogue; the role is not in
// GRANT_ROLES; the role is not in the roles of the code; boardCode and venueCode are both given,
// or the kind of the scope (drive, board, venue) is not in the scopes of the code.
export function checkGrant(role: StaffRole, code: string, scope: GrantScope): GrantRefusal | null;

// totp.ts (RFC 6238, HMAC-SHA-1, 6 digits, a step of 30 s)
export const TOTP_ISSUER = 'WBPRB Console';
export function base32Encode(bytes: Buffer): string; // RFC 4648, A-Z2-7, no '='
export function base32Decode(text: string): Buffer; // throws Error('totp_secret_invalid')
export function newTotpSecret(): string; // base32Encode(randomBytes(20)): 32 characters
export function totpStepOf(nowMs: number): number; // Math.floor(nowMs / 30000)
export function totpCode(secret: string, step: number): string; // 6 digits with leading zeros
// The step of s-1, s, s+1 (s = totpStepOf(nowMs)) whose code is the given code, or undefined. It
// makes the 3 codes and compares each with timingSafeEqual; no early return. It has no constant
// code.
export function matchTotpStep(secret: string, code: string, nowMs: number): number | undefined;
// otpauth://totp/WBPRB%20Console:<encodeURIComponent(email)>?secret=<secret>&issuer=WBPRB%20Console&algorithm=SHA1&digits=6&period=30
export function otpauthUri(email: string, secret: string): string;

// secret-box.ts (AES-256-GCM, a random nonce of 12 bytes for each call)
// 'v1.' + base64url(nonce) + '.' + base64url(ciphertext) + '.' + base64url(tag)
export function encryptTotpSecret(key: Buffer, secret: string): string;
// throws Error('totp_secret_unreadable') for a wrong key, a changed text or a bad form. The
// message is the code only.
export function decryptTotpSecret(key: Buffer, stored: string): string;

// recovery-codes.ts
export const RECOVERY_CODE_COUNT = 10;
export function newRecoveryCodes(): string[]; // 10 different texts XXXX-XXXX-XXXX, Crockford base32
// Upper case, without '-' and white space; I and L become 1, O becomes 0. undefined when the
// result is not 12 characters of the Crockford alphabet.
export function normalizeRecoveryCode(input: string): string | undefined;
export function recoveryCodeKey(totpKey: Buffer): Buffer; // the hkdfSync of planner decision P5
export function recoveryCodeHash(key: Buffer, accountId: string, normalCode: string): string;

// rules.ts
export const STAFF_EMAIL_MAX = 254;
export const STAFF_NAME_MAX = 200; // code points
export const STAFF_PASSWORD_MIN = 12; // code points
export const STAFF_PASSWORD_MAX = 256; // code points
// trim, lower case; ^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$ and at most 254 characters.
// throws StaffRuleError('invalid_email')
export function normalizeStaffEmail(input: string): string;
// NFC, trim; 1 to 200 code points; no control character. throws StaffRuleError('invalid_name')
export function normalizeStaffName(input: string): string;
export function maskStaffEmail(email: string): string; // 'sa***@prb.example.test'
// password is in NFC. Throws password_too_short (< 12), password_too_long (> 256),
// password_personal_data (it contains, with no case, the local part of the e-mail or a word of
// the name, when that text has 3 characters or more).
export function checkStaffPassword(
  password: string,
  account: { email: string; name: string },
): void;

// first-password.ts
export const FIRST_PASSWORD_ALPHABET: string; // planner decision P6
export function newFirstPassword(): string; // 20 characters

// password-hasher.ts (the shape of PasswordHasher of the candidate runtime, a staff copy)
export interface StaffPasswordHasher {
  hash(password: string): Promise<string>;
  verify(stored: string, password: string): Promise<boolean>;
  needsRehash(stored: string): boolean;
  dummyHash: string; // the hash of 32 random bytes, made 1 time
}
export function createStaffPasswordHasher(params: Argon2Params): Promise<StaffPasswordHasher>;
```

- [ ] **Step 1: Write the failing tests.**
  - `catalogue.unit.test.ts`:
    `it('TC-R1-07-65 the decision function denies by default', ...)` with the table of the test
    case: (a) `super_admin`, `[]`, each code of `PERMISSIONS`, each kind of target → `true`;
    (b) `prb_admin`, `dashboard.read`, `{ kind: 'drive', driveCode: 'kpsi26' }` → `true`;
    `prb_admin`, `staff.manage`, `{ kind: 'all' }` → `false`; (c) `prb_user`, `[]`,
    `helpdesk.search` in `kpsi26` → `false`; (d) a grant in `kpsi26` with `revokedAt` set →
    `false`; (e) `vle_operator` with `esahaj.kiosk` in `kpsi26`, target `wbpc26` → `false`;
    (f) the role `admin` → `false`; (g) the code `no.such.code` → `false`. With `[]`, `prb_user`
    and `vle_operator` give `false` for each code and each target.
    `it('TC-R1-07-65 (board and venue) a grant for 1 board does not give the drive', ...)`: a grant
    `verification.work`, `kpsi26`, board `B1` gives `true` for the board target `B1`, and `false`
    for board `B2`, for the drive target, for a venue target, and for `KPSI26`.
    `it('TC-R1-07-65 (grant rules) checkGrant gives the first refusal', ...)`: the 8 rows of
    TC-R1-07-77 without (c), with the roles `prb_user`, `prb_admin`, `vle_operator`.
  - `totp.unit.test.ts`:
    `it('TC-R1-07-26 the codes of RFC 6238 Appendix B and new secrets from randomBytes', ...)`: the
    secret is `base32Encode(Buffer.from('12345678901234567890', 'ascii'))`. `totpCode(secret, totpStepOf(t * 1000))`
    for `59`, `1111111109`, `1111111111`, `1234567890`, `2000000000`, `20000000000` gives
    `287082`, `081804`, `050471`, `005924`, `279037`, `353130`. 1000 calls of `newTotpSecret()`
    give 1000 different texts that match `/^[A-Z2-7]{32}$/`. `vi.spyOn(crypto, 'randomBytes')`
    shows a call with `20`; a spy on `Math.random` shows no call.
    `it('TC-R1-07-26 (window) matchTotpStep accepts only s-1, s and s+1', ...)`,
    `it('TC-R1-07-26 (uri) otpauthUri has the form of the notes', ...)`.
  - `secret-box.unit.test.ts`: `it('TC-R1-07-09 the TOTP secret is encrypted with a new nonce each time', ...)`.
    The secret is `'JBSWY3DPEHPK3PXP'.repeat(2)` (so no fixed text of 32 base32 characters is in
    the file). 2 ciphertexts with `KA` are different and do not contain the secret; each decrypt
    gives the secret; a decrypt with `KB` and a decrypt of a text with 1 changed byte throw
    `totp_secret_unreadable`; the message is exactly that text.
  - `password-hasher.unit.test.ts`: `it('TC-R1-07-10 the staff hasher makes Argon2id hashes and does not trim', ...)`
    with `{ memoryKib: 19456, timeCost: 2, parallelism: 1 }`: the hash starts with
    `$argon2id$v=19$m=19456,t=2,p=1$`; verify `Q8` `true`, `Q8 + ' '` `false`, `Q9` `false`;
    `needsRehash` is `true` for a hash with `m=8192` and `false` for the `S7` hash.
  - `rules.unit.test.ts`:
    `it('TC-R1-07-14 (rules) the e-mail and the name rules: 254 and 255 characters, 200 and 201 code points, NFC', ...)`,
    `it('TC-R1-07-24 (rules) an e-mail with a quote or a space is refused', ...)`
    (`' OR 1=1--@x.test`, `sa1@prb.example.test' --`),
    `it('TC-R1-07-19 (rules) the normal form of an e-mail and its mask', ...)`,
    `it('TC-R1-07-84 (rules) the password rules: 11, 12, 256 and 257 code points, personal data', ...)`,
    `it('TC-R1-07-44 (codes) 10 recovery codes, the normal form, and a hash for each account', ...)`
    (lower case with no dashes gives the same hash; another `accountId` gives another hash),
    `it('TC-R1-07-15 (first password) 20 characters of the alphabet, 2 calls differ', ...)`.

- [ ] **Step 2: Run** `pnpm install && pnpm --filter @prb/staff exec vitest run`. Expected: FAIL,
      the modules do not exist.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-09, TC-R1-07-10, TC-R1-07-26, TC-R1-07-65"`
- [ ] **Step 4: Write the code** with the signatures above. `index.ts` exports each name.
- [ ] **Step 5: Run** `pnpm --filter @prb/staff test`. Expected: PASS, line coverage 80 % or more.
- [ ] **Step 6: Commit.** `git commit -m "feat(staff): permission catalogue, RFC 6238, secret encryption, recovery codes and rules"`

---

## Task 3: The settings of the admin group

**Depends on:** Task 2. **Parallel with:** Task 4.

**Files:**

- Create: `packages/staff/src/config.ts`; `packages/testing/src/staff-env.ts`
- Modify: `packages/staff/src/index.ts`, `packages/testing/src/index.ts`,
  `apps/api/src/config.ts`, `apps/api/package.json` (dependency `@prb/staff`),
  `packages/repo-tests/package.json` (devDependency `@prb/staff`, TC-R1-06-127), `.env.example`,
  `README.md` (the new section "Staff accounts", part "Settings")
- Create (tests): `packages/staff/test/config.unit.test.ts`, `apps/api/test/staff-config.test.ts`,
  `packages/testing/src/staff-env.test.ts`
- Modify (tests): rows A1 to A5 of "Changes outside the item's own files"

**Interfaces (exact).**

```ts
// packages/staff/src/config.ts
export interface StaffConfig {
  consoleOrigin: string; // CONSOLE_ORIGIN: portalOriginSchema(env) of @prb/config
  sessionHmacKey: string; // STAFF_SESSION_HMAC_KEY, 32 characters or more
  totpKey: Buffer; // STAFF_TOTP_KEY: /^[A-Za-z0-9+/]{43}=$/ and exactly 32 bytes
  sessionIdleSeconds: number; // STAFF_SESSION_IDLE_SECONDS 300 to 3600, default 900
  sessionAbsoluteSeconds: number; // STAFF_SESSION_ABSOLUTE_SECONDS 3600 to 43200, default 28800
  pendingSeconds: number; // STAFF_PENDING_SECONDS 60 to 600, default 300
  loginMaxFailures: number; // STAFF_LOGIN_MAX_FAILURES 3 to 10, default 5
  loginFailureWindowSeconds: number; // STAFF_LOGIN_FAILURE_WINDOW_SECONDS 60 to 86400, default 900
  loginLockSeconds: number; // STAFF_LOGIN_LOCK_SECONDS 60 to 3600, default 900
  loginIpLimit: number; // STAFF_LOGIN_IP_LIMIT 5 to 1000, default 20
  loginIpWindowSeconds: number; // STAFF_LOGIN_IP_WINDOW_SECONDS 60 to 3600, default 600
  firstPasswordTtlSeconds: number; // STAFF_FIRST_PASSWORD_TTL_SECONDS 3600 to 604800, default 259200
  argon2: Argon2Params; // ARGON2_MEMORY_KIB 19456 to 1048576, _TIME_COST 2 to 10, _PARALLELISM 1 to 8
}
// Throws ConfigError with the names of the bad settings, in the order above. Never a value.
export function loadStaffConfig(env: NodeJS.ProcessEnv): StaffConfig;
export function loadArgon2Params(env: NodeJS.ProcessEnv): Argon2Params; // for the command
export function loadFirstPasswordTtlSeconds(env: NodeJS.ProcessEnv): number; // for the command

// apps/api/src/config.ts
// staff is there only in the admin group. The candidate group has no staff field.
export type ApiConfig = AppConfig & { candidate: CandidateConfig | null; staff?: StaffConfig };

// packages/testing/src/staff-env.ts
export interface StaffTestEnv {
  CONSOLE_ORIGIN: 'https://console.prb.example.test';
  STAFF_SESSION_HMAC_KEY: string; // randomBytes(30).toString('base64url'): 40 characters
  STAFF_TOTP_KEY: string; // randomBytes(32).toString('base64')
}
export function staffTestEnv(): StaffTestEnv; // new keys at each call
```

`loadApiConfig`: in the branch of a group that is not `candidate`, when `env.API_GROUP` is `admin`,
add `namesOf(() => loadStaffConfig(env))` to the names, and return
`{ ...loadConfig(env), candidate: null, staff: loadStaffConfig(env) }`. The candidate branch does
not change.

`.env.example` (after the block of R1-06). The base64 text is the result of
`node -e "console.log(Buffer.from('fake-dev-staff-totp-key-aaaaaaaa').toString('base64'))"`.

```
# Staff accounts (R1-07). Only the admin group of the API (API_GROUP=admin) uses these settings.
# The 2 keys are fake. A real key comes from the secret manager.
# STAFF_SESSION_HMAC_KEY: 32 characters or more. STAFF_TOTP_KEY: standard base64 of exactly 32
# bytes; it encrypts the authenticator secrets, so a new key makes each stored secret unreadable.
CONSOLE_ORIGIN=http://localhost:<the dev port of apps/console>
STAFF_SESSION_HMAC_KEY=fake-dev-staff-session-hmac-key-not-a-secret
STAFF_TOTP_KEY=<the base64 text>
# The numeric settings, with their defaults.
# STAFF_SESSION_IDLE_SECONDS=900
# STAFF_SESSION_ABSOLUTE_SECONDS=28800
# STAFF_PENDING_SECONDS=300
# STAFF_LOGIN_MAX_FAILURES=5
# STAFF_LOGIN_FAILURE_WINDOW_SECONDS=900
# STAFF_LOGIN_LOCK_SECONDS=900
# STAFF_LOGIN_IP_LIMIT=20
# STAFF_LOGIN_IP_WINDOW_SECONDS=600
# STAFF_FIRST_PASSWORD_TTL_SECONDS=259200
```

Change the comment of line 12 to "Only the tools of `@prb/db` and `@prb/staff` use
`MIGRATION_DATABASE_URL`".

- [ ] **Step 1: Write the failing tests.**
  - `packages/staff/test/config.unit.test.ts`:
    - `it.each(NUMERIC)('TC-R1-07-01 the range of %s', ...)` for the 8 `STAFF_*` numeric settings:
      the lowest and the highest value load; `min - 1`, `max + 1`, `''` and `'9e2'` each give
      `ConfigError` with `variables` exactly `[name]`; no message contains the value.
      `it('TC-R1-07-01 (a) S7 loads with the defaults of the notes', ...)`: `900`, `28800`, `300`,
      `5`, `900`, `900`, `20`, `600`.
    - `it('TC-R1-07-02 STAFF_SESSION_HMAC_KEY needs 32 characters', ...)`: not set, `''` and 31
      characters give `['STAFF_SESSION_HMAC_KEY']`; 32 characters load.
    - `it('TC-R1-07-03 STAFF_TOTP_KEY is base64 of exactly 32 bytes', ...)`: not set, `''`, base64
      of 31 bytes, of 33 bytes, and 44 characters with `!` at position 10 give
      `['STAFF_TOTP_KEY']`; base64 of 32 bytes loads and `totpKey.length` is 32; no message has
      the value.
  - `apps/api/test/staff-config.test.ts`:
    - `it('TC-R1-07-04 (a) CONSOLE_ORIGIN is required, has no path, and is https in production', ...)`:
      3 times `ConfigError` `['CONSOLE_ORIGIN']`.
    - `it('TC-R1-07-04 (b) the admin group loads with no R1-06 setting', ...)`: the R1-01 settings
      plus `staffTestEnv()` load; `candidate` is `null`; `staff.consoleOrigin` is the origin.
    - `it('TC-R1-07-04 (c) the candidate group loads as before and has no staff field', ...)`: `S1`
      with no `STAFF_*` and no `CONSOLE_ORIGIN` loads; `'staff' in config` is `false`; `S1` plus
      bad `STAFF_*` values loads too.
  - `apps/api/test/timing/main.test.ts`: add
    `it('TC-R1-07-02 (main) main.js stops with exit code 1 and writes only the name', ...)`:
    `API_GROUP=admin`, `staffTestEnv()` with a key of 31 characters; exit code 1; `stdout` is `''`;
    `stderr` is `Invalid or missing settings: STAFF_SESSION_HMAC_KEY\n`.
  - `packages/testing/src/staff-env.test.ts`:
    `it('TC-R1-07-01 (test env) staffTestEnv gives new keys at each call', ...)`.
  - `packages/repo-tests/src/env-example.test.ts`: add `STAFF_OTHER = ['CONSOLE_ORIGIN',
'STAFF_SESSION_HMAC_KEY', 'STAFF_TOTP_KEY']` to the name list of `TC-R1-05-78`, and add
    `it('TC-R1-07-05 (.env.example) each staff setting is there with a fake value or its default', ...)`:
    `loadApiConfig({ ...parsed, API_GROUP: 'admin' }).staff` loads; `STAFF_SESSION_HMAC_KEY` starts
    with `fake-dev-`; the bytes of `STAFF_TOTP_KEY` start with `fake-dev-`; `git grep -l -F` finds
    each of the 2 values only in `.env.example`; the 8 comment lines `# NAME=default` are there.
    The README part of TC-R1-07-05 is in Task 12.

- [ ] **Step 2: Run** the 5 test files. Expected: FAIL (`loadStaffConfig` and `staffTestEnv` do
      not exist; `.env.example` has no staff line).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-01, TC-R1-07-02, TC-R1-07-03, TC-R1-07-04"`
- [ ] **Step 4: Write the code**, `.env.example`, the README settings table (each of the 11 new
      settings with its range and `Default <n>`), and the edits of rows A1 to A5.
- [ ] **Step 5: Run** `pnpm --filter @prb/staff test && pnpm --filter @prb/testing test && pnpm --filter api test && pnpm --filter @prb/repo-tests test`.
      Expected: PASS. The R1-06 tests of `C` pass with no change of their assertions.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): settings of the admin group for the staff accounts"`

---

## Task 4: The staff store (`@prb/staff`)

**Depends on:** Tasks 1 and 2. **Parallel with:** Task 3.

**Files:**

- Create: `packages/staff/src/store.ts`
- Modify: `packages/staff/src/index.ts`
- Create (tests): `packages/staff/test/store.test.ts`, `packages/staff/test/support/world.ts`
  (the shape of `packages/accounts/test/support/world.ts`: `startAuditWorld()`, `stateA('kpsi26')`),
  `packages/repo-tests/src/staff-boundaries.test.ts`

**Interfaces (exact).** Each statement uses parameters. Each write runs in the transaction of
`withAudit` of the caller. An error of class 22 or 23 never goes to the caller as it is (it can
hold a row value).

```ts
export const STAFF_OBJECT_TYPE = 'staff_account';
export type StaffStatus = 'active' | 'disabled';
export interface StaffAccount {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  passwordHash: string;
  passwordMustChange: boolean;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
}
export interface StaffGrant extends GrantScope {
  id: string;
  accountId: string;
  code: string;
  grantedAt: Date;
  revokedAt: Date | null;
}
// SQLSTATE 23505 of staff_account_email_key ('email') or staff_permission_grant_active_key
// ('grant'). The message is 'staff_conflict'.
export class StaffConflictError extends Error {
  readonly kind: 'email' | 'grant';
}
// Each other error of class 22 or 23. The message is 'staff_write_refused'. Only the SQLSTATE and
// the constraint name.
export class StaffStoreError extends Error {
  readonly sqlState: string;
  readonly constraint: string | undefined;
}
export const UNKNOWN_DRIVE_CONSTRAINT = 'staff_permission_grant_drive_code_fkey';

type Db = Kysely<unknown> | Transaction<unknown>;
export function findStaffById(db: Db, id: string): Promise<StaffAccount | undefined>; // not a UUID: undefined
export function findStaffByEmail(db: Db, email: string): Promise<StaffAccount | undefined>; // lower(email) = $1
export function listStaff(db: Db): Promise<StaffAccount[]>; // order by lower(email)
export function activeGrantsOf(db: Db, accountId: string): Promise<StaffGrant[]>; // revoked_at is null
export function activeGrants(db: Db): Promise<StaffGrant[]>; // of all accounts
export function findGrant(db: Db, grantId: string): Promise<StaffGrant | undefined>;
// select pg_catalog.pg_advisory_xact_lock(7265, 1)
export function lockSuperAdmins(trx: Transaction<unknown>): Promise<void>;
export function countActiveSuperAdmins(trx: Transaction<unknown>): Promise<number>;
export function insertStaffAccount(
  trx: Transaction<unknown>,
  input: {
    id: string;
    email: string;
    name: string;
    role: StaffRole;
    passwordHash: string;
    firstPasswordExpiresAt: Date; // the end of the first password (design §16)
    now: Date;
  },
): Promise<StaffAccount>; // status 'active', password_must_change true; throws StaffConflictError
export function updateStaffStatus(
  trx: Transaction<unknown>,
  input: {
    id: string;
    from: StaffStatus;
    to: StaffStatus;
    now: Date;
  },
): Promise<boolean>; // true when 1 row changed (where status = from)
export function updateStaffRole(
  trx: Transaction<unknown>,
  input: {
    id: string;
    from: StaffRole;
    to: StaffRole;
    now: Date;
  },
): Promise<boolean>;
export function updateStaffPassword(
  trx: Transaction<unknown>,
  input: {
    id: string;
    passwordHash: string;
    expectedHash: string;
    now: Date;
  } & PasswordKind,
): Promise<boolean>; // 'keep' is for the rehash
// true: a new first password with its end; false: an own password (the end becomes null); 'keep':
// the flag and the end stay.
export type PasswordKind =
  | { mustChange: true; firstPasswordExpiresAt: Date }
  | { mustChange: false }
  | { mustChange: 'keep' };
export function setTotpSecret(
  trx: Transaction<unknown>,
  input: {
    id: string;
    totpSecretEnc: string;
    now: Date;
  },
): Promise<boolean>; // only where totp_enabled_at is null
export function enableTotp(
  trx: Transaction<unknown>,
  input: {
    id: string;
    expectedSecretEnc: string;
    now: Date;
  },
): Promise<boolean>; // totp_enabled_at = now where it is null and the secret is the expected text
// totp_secret_enc and totp_enabled_at null, and used_at = now for each code with used_at null.
export function clearTotp(
  trx: Transaction<unknown>,
  input: { id: string; now: Date },
): Promise<boolean>;
export function insertRecoveryCodes(
  trx: Transaction<unknown>,
  input: {
    accountId: string;
    hashes: readonly string[];
    now: Date;
  },
): Promise<void>;
// update ... set used_at = now where account_id = $1 and code_hash = $2 and used_at is null
export function useRecoveryCode(
  trx: Transaction<unknown>,
  input: {
    accountId: string;
    codeHash: string;
    now: Date;
  },
): Promise<boolean>;
export function insertGrant(
  trx: Transaction<unknown>,
  input: GrantScope & {
    id: string;
    accountId: string;
    code: string;
    now: Date;
  },
): Promise<StaffGrant>; // throws StaffConflictError('grant'), StaffStoreError (23503: unknown drive)
export function revokeGrant(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountId: string;
    now: Date;
  },
): Promise<boolean>; // where id, account_id and revoked_at is null
```

- [ ] **Step 1: Write the failing tests** in `store.test.ts` (as `prb_app`, each write in
      `withAudit` with a `system` context `test.seed`):
  - `it('TC-R1-07-69 (store) a second account with the same e-mail in another case gives StaffConflictError', ...)`:
    `kind` is `email`; the message is `staff_conflict` and has no e-mail; 1 row; the failed
    `withAudit` wrote no `audit_event`.
  - `it('TC-R1-07-78 (store) a second active grant with the same scope gives StaffConflictError', ...)`:
    `kind` `grant`; after `revokeGrant`, the same insert passes.
  - `it('TC-R1-07-77 (store) a grant for a drive that is not in drive_database gives StaffStoreError 23503', ...)`:
    `constraint` is `UNKNOWN_DRIVE_CONSTRAINT`.
  - `it('TC-R1-07-79 (store) revokeGrant sets revoked_at, keeps the row, and refuses the grant of another account', ...)`.
  - `it('TC-R1-07-45 (store) 2 calls of useRecoveryCode at the same time: exactly 1 gives true', ...)`.
  - `it('TC-R1-07-73 (store) lockSuperAdmins makes a second transaction wait, and the count sees its result', ...)`.
  - `it('TC-R1-07-80 (store) clearTotp removes the secret and marks each unused code', ...)`.
  - `it('TC-R1-07-08 (store) each write gives audit_change rows with the marker, and the reads give the real values', ...)`:
    `insertStaffAccount`, `setTotpSecret`, `enableTotp`, `insertRecoveryCodes`,
    `updateStaffPassword`, `updateStaffStatus`, `updateStaffRole`; then `findStaffById` gives the
    stored hash and the encrypted secret.
  - `packages/repo-tests/src/staff-boundaries.test.ts`:
    `it('TC-R1-07-07 (boundary) only packages/staff/src has SQL for the staff tables', ...)`: the
    words `staff_account`, `staff_permission_grant` and `staff_recovery_code` are in the code
    lines only of files under `packages/staff/src/` and of `packages/db/src/audit-triggers.ts`
    (use `codeLinesOf`). No file of `packages/staff/src` has `sql.raw`, `sql.lit`, `sql.id`,
    `sql.ref`, `sql.table` or `.unsafe(`.

- [ ] **Step 2: Run** `pnpm --filter @prb/staff exec vitest run test/store.test.ts` and the repo
      test. Expected: FAIL, no module `store.js`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-69, TC-R1-07-78, TC-R1-07-79 (store parts)"`
- [ ] **Step 4: Write the code** (the shape of `packages/accounts/src/store.ts`: `write()`,
      `writeError()`, a fixed column list).
- [ ] **Step 5: Run** `pnpm --filter @prb/staff test && pnpm --filter @prb/repo-tests test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(staff): the store of the staff accounts, grants and recovery codes"`

---

## Task 5: The command `create-super-admin`

**Depends on:** Task 4. **Parallel with:** Task 6.

**Files:**

- Create: `packages/staff/src/bootstrap.ts`, `packages/staff/src/run-cli.ts`,
  `packages/staff/src/cli.ts` (the entry file, as `packages/db/src/cli.ts`)
- Modify: `packages/staff/src/index.ts`, `README.md` (the "Commands" table, "Run locally" step 3,
  and runbook point 11: "the first super admin")
- Create (tests): `packages/staff/test/cli.test.ts`, `packages/staff/test/cli.unit.test.ts`

**Interfaces (exact).**

```ts
// bootstrap.ts
export class StaffBootstrapError extends Error {
  readonly code: 'super_admin_exists';
}
// 1 withAudit transaction as the given login: lockSuperAdmins; countActiveSuperAdmins > 0 throws
// StaffBootstrapError; insertStaffAccount with role super_admin and the hash of a new first
// password. The context: actorId null, actorRole 'system', ip null, action
// 'staff.bootstrap_super_admin', objectType 'staff_account', objectId the new ID, newValue
// { email, name, role: 'super_admin' }. The first password is only in the result.
export function bootstrapSuperAdmin(
  db: Kysely<unknown>,
  input: {
    email: string;
    name: string;
    hasher: StaffPasswordHasher;
    now: Date;
  },
): Promise<{ id: string; firstPassword: string }>;

// run-cli.ts
export interface StaffCliIo {
  out(line: string): void;
  err(line: string): void;
}
export interface StaffCliDeps {
  bootstrap?: typeof bootstrapSuperAdmin; // tests give a fake store
  now?: () => Date;
}
export function runStaffCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps?: StaffCliDeps,
): Promise<number>;
```

Rules of `runStaffCli`:

- The only command is `create-super-admin`. The only options are `--email` and `--name`
  (`parseArgs`, `strict: true`). The usage line is
  `usage: create-super-admin --email <email> --name <name>`.
- Each error line is a fixed text plus the usage line. It never has `error.message` of `parseArgs`
  and never an argument value: `option --email is missing`, `option --email is not valid`,
  `option --name is missing`, `option --name is not valid`, `unknown option --<name>` (the name is
  the first argument that starts with `--` and is not `--email` or `--name`), `unknown command`.
  A password never comes from the command line.
- The settings: `loadMigrationConfig(env)` of `@prb/db` (`MIGRATION_DATABASE_URL`, the login
  `prb_migrator`) and `loadArgon2Params(env)`. A `ConfigError` gives its message (the names only).
- The database: `openDatabase(parseConnectionUrl(url), 1)` of `@prb/audit`; destroy it at the end.
- Success: 3 lines on `out`, `super admin <email>: created`, `first password: <20 characters>`
  and `the first password expires at <ISO time>` (the time of the run plus
  `loadFirstPasswordTtlSeconds(env)`, given to the bootstrap as `firstPasswordExpiresAt`), and exit
  code 0. `StaffBootstrapError` gives `a super admin exists` on `err`.
  `StaffConflictError` gives `the e-mail address is in use`. Each other error gives
  `unexpected error: <message>`. Exit code 1.
- Each line goes through a staff copy of `redact()` of `packages/db/src/run-cli.ts` (the password
  of `MIGRATION_DATABASE_URL`, and each `postgres://` URL).

- [ ] **Step 1: Write the failing tests.**
  - `cli.test.ts` (the world of Task 4; the env is `MIGRATION_DATABASE_URL = world.migratorUrl`):
    - `it('TC-R1-07-11 the command makes the first super admin and 1 audit event', ...)`: exit code
      0; `out` is exactly the 3 lines (the second matches `/^first password: [A-HJ-NP-Za-km-z2-9]{20}$/`);
      `err` is empty; 1 row: `role` `super_admin`, `status` `active`, `password_must_change`
      `true`, `totp_enabled_at` null, `password_hash` starts with `$argon2id$`, and
      `verifyPassword(hash, firstPassword)` is `true`. 1 `audit_event`: `action`
      `staff.bootstrap_super_admin`, `actor_role` `system`, `actor_id` null, `ip` null,
      `object_type` `staff_account`, `object_id` the ID. 1 `audit_change` `INSERT` with
      `new_row.password_hash` `{"redacted":true,"changed":true}`. No text of the 2 audit rows has
      the first password.
    - `it('TC-R1-07-12 the command refuses when an active super admin exists', ...)`: (a) exit
      code 1, `err` has `a super admin exists`, no new row, the same audit counts; (b) with only a
      `prb_admin`: exit code 0; (c) with only a `disabled` super admin: exit code 0.
    - `it('TC-R1-07-13 2 runs at the same time make exactly 1 super admin', ...)`: `Promise.all` of
      2 runs; the exit codes sorted are `[0, 1]`; the loser has `a super admin exists`; 1 row; 1
      `audit_event` `staff.bootstrap_super_admin`.
  - `cli.unit.test.ts` (`deps.bootstrap` is a fake that records its input):
    - `it('TC-R1-07-14 bad arguments give exit code 1 and a usage line with the option name only', ...)`:
      (a) to (g) of the test case. For (e), `err` has `unknown option --password` and not
      `Secret123`, and the fake was not called. 200 code points and 254 characters call the fake.
      (f): the fake gets the name in NFC.
    - `it('TC-R1-07-15 the settings and each line: names only, no URL password, a new first password each run', ...)`:
      (a) no `MIGRATION_DATABASE_URL` → exit code 1, `err` is
      `Invalid or missing settings: MIGRATION_DATABASE_URL`; (b) a fake that throws
      `new Error('connect to postgres://u:pw-XYZ@db/x failed')` → `err` has `***` and not
      `pw-XYZ`; (c) 2 runs with the real `newFirstPassword` (a fake `bootstrap` that returns it):
      the 2 passwords are different, each is only in `out`, never in `err`.

- [ ] **Step 2: Run** `pnpm --filter @prb/staff exec vitest run test/cli.test.ts test/cli.unit.test.ts`.
      Expected: FAIL, no module `run-cli.js`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-11, TC-R1-07-12, TC-R1-07-13, TC-R1-07-14, TC-R1-07-15"`
- [ ] **Step 4: Write the code** and the README lines. The README says: run the command 1 time
      after `migrate`; the output shows the first password 1 time; the person logs in, enrols the
      authenticator and changes the password; do not keep the output in a ticket or a chat.
- [ ] **Step 5: Run** `pnpm --filter @prb/staff test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(staff): command create-super-admin"`

---

## Task 6: The Redis stores and the runtime of the admin group

**Depends on:** Task 3. **Parallel with:** Task 5.

**Files:**

- Create in `apps/api/src/staff/`: `tokens.ts`, `staff.runtime.ts`,
  `session/staff-session.scripts.ts`, `session/staff-session.store.ts`,
  `session/pending.store.ts`, `session/attempts.scripts.ts`, `session/attempts.store.ts`,
  `session/ip-limit.store.ts`, `session/totp-step.store.ts`
- Create (tests): `apps/api/test/staff-stores.test.ts`

**Interfaces (exact).**

```ts
// tokens.ts
export const STAFF_RUNTIME = Symbol('STAFF_RUNTIME');

// session/staff-session.store.ts: a copy of apps/api/src/account/session/session.store.ts and of
// its scripts, with these changes only: the names below, the key prefixes staff:sess:,
// staff:sess:acct: and staff:sess:gen:, and the pattern '^staff:sess:[0-9a-f]+$' in the script
// that ends all sessions.
export const STAFF_SESSION_COOKIE = '__Host-prb_staff';
export const STAFF_PENDING_COOKIE = '__Host-prb_staff_pending';
export const STAFF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export interface StaffSessionRecord {
  accountId: string;
  createdAt: number;
  lastSeenAt: number;
}
export type StaffRotateResult = { token: string } | 'refused';
export interface StaffSessionStore {
  generation(accountId: string): Promise<string>;
  create(accountId: string, generation: string): Promise<{ token: string } | undefined>;
  use(token: string, options: { touch: boolean }): Promise<StaffSessionRecord | undefined>;
  end(token: string): Promise<boolean>;
  endAll(accountId: string): Promise<void>;
  rotate(current: StaffSessionRecord, currentToken: string): Promise<StaffRotateResult>;
}
export function createStaffSessionStore(deps: {
  redis: Redis;
  hmacKey: string;
  idleSeconds: number;
  absoluteSeconds: number;
  now: () => Date;
}): StaffSessionStore;

// session/pending.store.ts: the state between step 1 and step 2. staff:pend:<h> is a hash with
// accountId, createdAt, generation and enrolStarted.
export interface PendingRecord {
  accountId: string;
  createdAt: number;
  generation: string;
  enrolStarted: boolean;
}
export interface PendingStore {
  create(accountId: string, generation: string): Promise<{ token: string }>;
  // undefined when the key is not there or now - createdAt >= pendingSeconds * 1000 (then the key
  // is deleted). 1 Lua script. A token of a bad form makes no Redis call.
  read(token: string): Promise<PendingRecord | undefined>;
  markEnrolStarted(token: string): Promise<boolean>; // false when it was set before (HSETNX in Lua)
  end(token: string): Promise<void>;
}
export function createPendingStore(deps: {
  redis: Redis;
  hmacKey: string;
  pendingSeconds: number;
  now: () => Date;
}): PendingStore;

// session/attempts.store.ts: a copy of login-attempts.store.ts and of its 2 scripts, with a key
// prefix and 1 new read.
export type AttemptTake = { allowed: true } | { allowed: false; retryAfterSeconds: number };
export interface StaffAttempts {
  take(subject: string): Promise<AttemptTake>;
  fail(subject: string): Promise<{ locked: boolean }>;
  succeed(subject: string): Promise<void>;
  lockedSeconds(subject: string): Promise<number>; // 0, or the whole seconds to the end of the lock
}
export function staffAccountSubject(accountId: string): string; // `account:${accountId}`
export function staffEmailSubject(email: string): string; // `email:${email}`
export function createStaffAttempts(deps: {
  redis: Redis;
  hmacKey: string;
  prefix: 'staff:try:pw:' | 'staff:try:2f:';
  maxFailures: number;
  lockSeconds: number;
  windowSeconds: number;
  now: () => Date;
}): StaffAttempts;

// session/ip-limit.store.ts: staff:ip:<h> is a hash with count and windowStart. 1 Lua script. A
// window starts at its first request and ends windowSeconds later.
export interface StaffIpLimit {
  take(ip: string): Promise<AttemptTake>;
}
export function createStaffIpLimit(deps: {
  redis: Redis;
  hmacKey: string;
  limit: number;
  windowSeconds: number;
  now: () => Date;
}): StaffIpLimit;

// session/totp-step.store.ts: staff:totp:step:<h>. 1 Lua script: when the stored step is there
// and step <= it, return 0; else SET the step with EX 600 and return 1.
export interface TotpStepStore {
  accept(accountId: string, step: number): Promise<boolean>;
}
export function createTotpStepStore(deps: { redis: Redis; hmacKey: string }): TotpStepStore;

// staff.runtime.ts
export const STAFF_POOL_MAX = 10;
export interface StaffAppOptions {
  now?: () => Date;
  hasher?: (inner: StaffPasswordHasher) => StaffPasswordHasher; // a test counts the calls
}
export interface StaffRuntime {
  config: StaffConfig;
  now: () => Date;
  db: Kysely<unknown>; // prb_central as prb_app
  redis: Redis;
  hasher: StaffPasswordHasher;
  recoveryKey: Buffer; // recoveryCodeKey(config.totpKey)
  sessions: StaffSessionStore;
  pending: PendingStore;
  passwordTries: StaffAttempts;
  secondFactorTries: StaffAttempts;
  ipLimit: StaffIpLimit;
  totpSteps: TotpStepStore;
}
export function openStaffRuntime(
  config: StaffConfig,
  connections: { centralDatabaseUrl: string; redisUrl: string },
  options?: StaffAppOptions,
): Promise<StaffRuntime & OnModuleDestroy>; // the shape of openAccountRuntime; no queue
```

- [ ] **Step 1: Write the failing tests** in `staff-stores.test.ts` (`startOwnRedis()`, a clock
      that the test sets, a random HMAC key):
  - `it('TC-R1-07-47 (store) the idle end: 899 s inside, 900 s outside, and a use moves it', ...)`.
  - `it('TC-R1-07-48 (store) the absolute end: 28799 s inside, 28800 s outside', ...)`.
  - `it('TC-R1-07-25 (store) the keys start with staff:sess: and hold no token and no account ID', ...)`.
  - `it('TC-R1-07-70 (store) endAll ends each session of the account, and a create with the old generation gives undefined', ...)`.
  - `it('TC-R1-07-83 (store) rotate gives 1 new session and ends the others', ...)`.
  - `it('TC-R1-07-33 (store) a pending is there at 299 s and gone at 300 s', ...)`: `read` at
    `+299` gives the record; `read` at `+300` gives `undefined` and the key is not in Redis.
  - `it('TC-R1-07-39 (store) markEnrolStarted is true 1 time', ...)`.
  - `it('TC-R1-07-34 (store) a token of a bad form or with 1 changed character gives undefined', ...)`:
    a spy shows no Redis command for a bad form.
  - `it('TC-R1-07-21 (store) 5 failures lock for 900 s from the fifth: Retry-After 899, 1, then allowed', ...)`:
    tries at `0, 1, 2, 3, 4`; `take` at `5` gives `retryAfterSeconds` `899`; at `903` gives `1`;
    at `904` is allowed; `lockedSeconds` gives `899`, `1`, `0`; `succeed` sets the count to 0.
  - `it('TC-R1-07-32 (store) the 2 prefixes have their own counts', ...)`.
  - `it('TC-R1-07-22 (store) 20 requests of 1 IP address pass, the 21st does not, another address passes, +600 s passes', ...)`.
  - `it('TC-R1-07-29 (store) a step is accepted 1 time, and no earlier step after it', ...)`:
    `accept(a, 100)` `true`; `accept(a, 100)` `false`; `accept(a, 99)` `false`; `accept(a, 101)`
    `true`; `accept(b, 100)` `true`.
  - `it('TC-R1-07-30 (store) 2 accepts of the same step at the same time: exactly 1 is true', ...)`.

- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/staff-stores.test.ts`. Expected:
      FAIL, the modules do not exist.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-21, TC-R1-07-22, TC-R1-07-29, TC-R1-07-33, TC-R1-07-47 (store parts)"`
- [ ] **Step 4: Write the code.** No script converts a time to a text (the rule of
      `session.scripts.ts`). No file of `apps/api/src/account` changes.
- [ ] **Step 5: Run** `pnpm --filter api test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): Redis stores and runtime of the staff login"`

---

## Task 7: The guard of the admin group, the route markers, the route check and `GET /admin/v1/me`

**Depends on:** Tasks 4 and 6.

**Files:**

- Create in `apps/api/src/staff/`: `access.decorators.ts`, `staff.guard.ts`, `route-check.ts`,
  `request.ts`, `staff-core.module.ts`, `me/me.controller.ts`
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/app.factory.ts` (rows S1 and S2)
- Create (tests): `apps/api/test/staff-world.ts`, `apps/api/test/staff-totp.ts`,
  `apps/api/test/staff-probes.ts`, `apps/api/test/staff-guard.test.ts`,
  `apps/api/test/staff-route-check.test.ts`
- Modify (tests): rows A6 to A9

**Interfaces (exact).**

```ts
// access.decorators.ts
export const STAFF_ACCESS = 'prb:staffAccess';
export type RouteScope =
  | { kind: 'all' }
  | { kind: 'drive'; drive: string }
  | { kind: 'board'; drive: string; board: string }
  | { kind: 'venue'; drive: string; venue: string };
export type StaffAccess =
  | { kind: 'pending' }
  | { kind: 'session'; whenPasswordMustChange: boolean }
  | { kind: 'permission'; code: string; scope: RouteScope };
export const StaffPending: () => MethodDecorator & ClassDecorator;
// whenPasswordMustChange true: the route also serves an account that must change its password.
export const StaffSession: (options?: {
  whenPasswordMustChange?: boolean;
}) => MethodDecorator & ClassDecorator;
export const RequirePermission: (
  code: PermissionCode,
  scope: RouteScope,
) => MethodDecorator & ClassDecorator;

// request.ts
export interface StaffRequestState {
  account: StaffAccount; // read from PostgreSQL for this request
  grants: StaffGrant[]; // the active grants, read for this request
  session: { token: string; record: StaffSessionRecord };
}
export function staffOf(req: Request): StaffRequestState; // throws UnauthorizedException
export function pendingOf(req: Request): { token: string; record: PendingRecord }; // throws 401
// The context of a write for the own login before a session exists. account comes from the store
// row of the pending state, never from the body or a header. 400 for a bad req.ip.
export function staffLoginAuditContextOf(
  req: Request,
  account: Pick<StaffAccount, 'id' | 'role'>,
  action: AuditAction,
): AuditContext;

// route-check.ts
export interface RouteInfo {
  method: string;
  path: string;
  isPublic: boolean;
  access: StaffAccess[]; // each marker found
}
// The problems, each as '<METHOD> <path>: <text>'. The texts: 'no access marker',
// 'more than 1 access marker', 'unknown permission <code>', 'scope <kind> is not allowed for <code>',
// 'no path parameter :<name>'.
export function routeProblems(routes: readonly RouteInfo[]): string[];
// Reads each route of each controller of the app (DiscoveryService, Reflector, PATH_METADATA,
// METHOD_METADATA). onApplicationBootstrap throws Error('staff_route_check_failed: ' + problems)
// when routeProblems gives 1 problem or more. routes() gives the list (TC-R1-07-56).
@Injectable()
export class StaffRouteCheck implements OnApplicationBootstrap {
  routes(): RouteInfo[];
}

// staff-core.module.ts: global; providers STAFF_RUNTIME (openStaffRuntime), StaffRouteCheck;
// imports DiscoveryModule; controllers MeController (later tasks add theirs).
export class StaffCoreModule {
  static forConfig(
    config: StaffConfig,
    options: StaffAppOptions,
    connections: { centralDatabaseUrl: string; redisUrl: string },
  ): DynamicModule;
}
```

**`StaffGuard.canActivate`** (`apps/api/src/staff/staff.guard.ts`; it injects `Reflector`,
`LOGGER` and `STAFF_RUNTIME`). The steps, in this order:

1. `req.ip` is not `isAuditIp` (`@prb/audit`) → `BadRequestException` (400), before any work.
2. Read `IS_PUBLIC` and `STAFF_ACCESS` with `getAllAndOverride` (handler, then class). No marker →
   `UnauthorizedException` (deny by default).
3. `sameSite = originAllowed(req.method, req.headers.origin, config.consoleOrigin)`.
4. A public route: `!sameSite` → `ForbiddenException`. Then step 9.
5. A `pending` route: the cookie `__Host-prb_staff_pending`. Not there, a bad form, or
   `pending.read(token)` gives `undefined` → 401. `!sameSite` → 403. Attach the pending state.
   Then step 9.
6. A `session` or `permission` route: the cookie `__Host-prb_staff` only (never the header
   `Authorization`). Not there or a bad form → 401, with no Redis call.
   `sessions.use(token, { touch: sameSite })` gives `undefined` → 401.
7. `findStaffById(db, record.accountId)` and `activeGrantsOf(db, id)`. No account, or `status` is
   not `active` → `sessions.endAll(accountId)`, then 401. `!sameSite` → 403. Set
   `req.sessionUser = { id, role }` (the role of the row, so `auditContextOf` of
   `apps/api/src/audit/request-audit.ts` works with no change) and the `StaffRequestState`.
8. `account.passwordMustChange` and the route is not `session` with `whenPasswordMustChange` →
   `CodedHttpException(403, 'password_change_required')`. A `permission` route: the target comes
   from `req.params` with the names of the scope; `allows(account.role, grants, code, target)` is
   `false` → `ForbiddenException` (the body does not name the permission).
9. A method that changes data with a `Content-Type` whose media type is not `application/json` →
   `CodedHttpException(415, 'unsupported_media_type')`.

An error of Redis in step 5 or 6 gives 1 log line `staff_session_check_failed`, and an error of
PostgreSQL in step 7 gives `staff_access_check_failed` (`errorFields(error)`, `requestId`; never
the token), then `InternalServerErrorException`. The guard has no cache of the account or of the
grants.

**`GET /admin/v1/me`** (`@StaffSession({ whenPasswordMustChange: true })`): the answer is exactly
`{ id, email, name, role, passwordMustChange, permissions: [{ code, driveCode, boardCode, venueCode }] }`
from `staffOf(req)`, the grants in the order of `granted_at`.

**The test world** `apps/api/test/staff-world.ts` (the shape of `account-world.ts`; it imports
nothing from it except through `./helpers.js`):

```ts
export const T0: number;
export const IPA: string;
export const IPB: string;
export const UA: string;
export const CONSOLE_ORIGIN = 'https://console.prb.example.test';
export type SeedName = 'SA1' | 'SA2' | 'PA1' | 'PU1' | 'PU2' | 'PU3' | 'VO1';
export interface Seeded {
  account: StaffAccount;
  password: string;
  totpSecret: string | null;
}
export interface StaffWorld {
  env: Record<string, string>; // S7
  pg: AuditWorld;
  redis: Redis;
  at(seconds: number): void;
  now(): Date;
  step(): number; // the TOTP step of the clock
  configure(changes: Record<string, string>): void;
  m(options?: { modules?: Type[]; hasher?: StaffAppOptions['hasher'] }): Promise<ApiApp>; // with StaffProbeModule
  // The accounts of the test-case file, with insertStaffAccount, updateStaffPassword (mustChange
  // false), setTotpSecret, enableTotp and insertGrant in withAudit (a system context 'test.seed').
  seed(name: SeedName, change?: { status?: StaffStatus; mustChange?: boolean }): Promise<Seeded>;
  seedAccount(input: {
    email: string;
    name: string;
    role: StaffRole;
    enrolled: boolean;
  }): Promise<Seeded>;
  // A session made with the session store of the app (for the tests before Task 8).
  sessionFor(app: ApiApp, seeded: Seeded): Promise<string>; // the Cookie header text
  auditCounts(): Promise<{ event: number; change: number }>;
  auditEvents(action?: string): Promise<Row[]>;
  auditChanges(table?: string): Promise<Row[]>;
  central<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
  keys(pattern: string): Promise<string[]>;
  dump(): Promise<string>;
}
export function useStaffWorld(): () => StaffWorld;
export function expectError(res: request.Response, status: number, error: string): void;
export function expectNoSecret(text: string, secrets: readonly string[]): void;
export function expectActor(
  row: Row,
  account: StaffAccount,
  ip: string,
  res: request.Response,
): void;
```

`apps/api/test/staff-probes.ts`: `StaffProbeModule` with `PH`, `PV`, `PVD`, `PD` and `PW` of the
test-case file. For example
`@RequirePermission('helpdesk.search', { kind: 'drive', drive: 'd' }) @Get('drives/:d/helpdesk')`.
`PW` writes 1 `audit_event` `probe.write` with `withAudit(runtime.db, auditContextOf(req, { action: 'probe.write' }), ...)`.
Each probe counts its calls.

- [ ] **Step 1: Write the failing tests.**
  - `staff-route-check.test.ts`:
    `it('TC-R1-07-55 each route has exactly 1 access marker, or the app does not start', ...)`:
    (a) `w.m()` starts and each entry of `routes()` has `isPublic` or exactly 1 access; (b) a
    controller with `GET /admin/v1/probe/unmarked` → `app.init()` rejects, and the message has
    `GET /admin/v1/probe/unmarked: no access marker`; (c) `@Public()` with `@RequirePermission` →
    `more than 1 access marker`; (d) `'no.such.code'` (a cast in the test) → `unknown permission`;
    (e) the scope `{ kind: 'drive', drive: 'x' }` on a route with no `:x` → `no path parameter :x`.
    `it('TC-R1-07-55 (unit) routeProblems gives a line for each problem', ...)`.
  - `staff-guard.test.ts` (each session from `w.sessionFor`):
    - `it('TC-R1-07-47 the idle end of a session is 900 s after the last request', ...)`: `me` at
      `+899` `200`, at `+1798` `200`, at `+2698` `401`; then no `staff:sess:<h>` key.
    - `it('TC-R1-07-48 the absolute end is 28800 s after the login', ...)`: `me` at each `600·n` to
      `28200`, at `28799` `200`, at `28800` `401`.
    - `it('TC-R1-07-53 only the cookie __Host-prb_staff is a session', ...)`: `Authorization:
Bearer <token>` with no cookie → 401; the cookie values `abc` and 44 characters → 401, and a
      spy on the Redis client of the runtime shows no command.
    - `it('TC-R1-07-54 a Redis error gives 500 with no detail and 1 log line', ...)`: stop the own
      Redis; `me` → `500` `{ error: 'internal_error', requestId }`; 1 line
      `staff_session_check_failed` with the error name and code, and no token.
    - `it('TC-R1-07-57 the role decides: only the super admin passes a staff.manage route', ...)`:
      `SA1` calls `PW` → `200` and 1 `audit_event` `probe.write`; `PA1`, `PU1`, `VO1` call `PW` →
      `403` `{ error: 'forbidden', requestId }`, no audit row; `PA1` gets `200` for `PD(kpsi26)`
      and `PD(wbpc26)`. (The part with `GET /admin/v1/staff` is in Task 10.)
    - `it('TC-R1-07-58 a grant for 1 drive gives 403 for each other drive', ...)`: `PU1`:
      `PH(kpsi26)` `200`; `PH(wbpc26)`, `PH(zz99)`, `PH(KPSI26)`,
      `PH(encodeURIComponent("kpsi26' OR '1'='1"))` and `PD(kpsi26)` each `403` with the same body.
    - `it('TC-R1-07-59 a grant for 1 board does not give the drive', ...)`.
    - `it('TC-R1-07-60 the built-in sets of prb_admin and super_admin apply to a new drive', ...)`:
      `createDriveDatabase({ code: 'wbsi26' }, { url: w.pg.migratorUrl })` after the sessions.
    - `it('TC-R1-07-61 a header, a query or a body never sets the actor, the role or the scope', ...)`:
      the 2 calls of `PU1` → `403` and the same audit counts; the `audit_event` of `SA1` has
      `actor_id` of `SA1` and `actor_role` `super_admin`.
    - `it('TC-R1-07-63 a direct SQL change of the status or of the role is used at the next request', ...)`:
      as `prb_migrator` with `withTestActor`-like settings; `PU1` `me` → `401`; `PA1`
      `PD(kpsi26)` → `403`, `me` → `200` with `role` `prb_user`. (Review Focus line 3.)
    - `it('TC-R1-07-66 GET /admin/v1/me gives the own account and the own grants only', ...)`:
      `toStrictEqual` with the object of the test case.
    - `it('TC-R1-07-24 (guard) a req.ip that is not an inet value gives 400 before any work', ...)`:
      `X-Forwarded-For: 1.2.3.4'; drop table staff_account;--` on `me` → `400`; no Redis command.
    - `it('TC-R1-07-64 (guard) an account that must change its password gets 403 password_change_required on a probe', ...)`.

- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/staff-guard.test.ts test/staff-route-check.test.ts`.
      Expected: FAIL, the modules do not exist.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-47, -48, -53, -54, -55, -57, -58, -59, -60, -61, -63, -66"`
- [ ] **Step 4: Write the code**, the edits S1 and S2, and the test edits A6 to A9.
- [ ] **Step 5: Run** `pnpm --filter api test`. Expected: PASS, also each R1-01, R1-03, R1-05 and
      R1-06 test of the package.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff guard with route markers, scope check and route check at the start"`

---

## Task 8: The login (password, then TOTP), the session cookie and the log out

**Depends on:** Task 7.

**Files:**

- Create in `apps/api/src/staff/session/`: `staff-login.service.ts`,
  `staff-session.controller.ts`, `staff-session.dto.ts`
- Modify: `apps/api/src/staff/staff-core.module.ts`, `packages/http/src/error.filter.ts` (row H1),
  `README.md` ("Staff accounts": routes, sessions, Redis keys, log events)
- Create (tests): `apps/api/test/staff-login.test.ts`, `apps/api/test/staff-second-factor.test.ts`,
  `apps/api/test/staff-session.test.ts`
- Modify (tests): `apps/api/test/staff-world.ts` (the helpers `step1`, `login`),
  `packages/http/test/http.test.ts`

**Interfaces (exact).**

```ts
// packages/http/src/error.filter.ts: new members of HttpErrorCode (a type change only)
| 'second_factor_invalid' // 401
| 'enrolment_required' | 'enrolment_started' | 'already_enrolled' // 409
| 'password_change_required' // 403
| 'staff_email_taken' | 'no_change' | 'self_change_refused' | 'last_super_admin' | 'grants_exist'
| 'grant_exists' // 409
| 'invalid_role' | 'reason_required' | 'unknown_permission' | 'scope_not_allowed'
| 'permission_not_allowed' | 'role_takes_no_grants' | 'unknown_drive' // 422
| 'grant_not_found' | 'staff_not_found' // 404

// staff-session.dto.ts (class-validator; the pipe refuses each extra key)
export class StaffLoginDto { email: string /* 1 to 320 */; password: string /* 1 to 1024 */ }
export class SecondFactorDto { code?: string /* ^[0-9]{6}$ */; recoveryCode?: string /* 1 to 32 */ }

// staff-login.service.ts
export interface StaffLoginContext {
  ip: string; requestId: string | null;
  auditOf: (account: Pick<StaffAccount, 'id' | 'role'>, action: AuditAction) => AuditContext;
}
@Injectable() export class StaffLoginService {
  // Step 1. Gives the pending token and the next step. Throws 401, 429 (with Retry-After), 500.
  passwordStep(input: { email: string; password: string } & StaffLoginContext):
    Promise<{ pendingToken: string; next: 'totp' | 'enrol' }>;
  // Step 2. Gives the session token. Throws 401 unauthorized, 401 second_factor_invalid, 409
  // enrolment_required, 429, 500.
  secondFactor(input: {
    pending: { token: string; record: PendingRecord };
    factor: { code: string } | { recoveryCode: string };
    previousToken?: string;
  } & StaffLoginContext): Promise<{ token: string }>;
  // The end of step 2 and of the enrolment verify: the session, the end of the pending state and
  // of the previous session, and the audit event staff.login.
  completeLogin(account: StaffAccount, input: {
    pending: { token: string; record: PendingRecord }; previousToken?: string;
  } & StaffLoginContext): Promise<{ token: string }>;
}
```

Routes of `StaffSessionController` (`@Controller('admin/v1/session')`):

- `POST /` `@Public()`, `200`. The controller: `normalizeStaffEmail(body.email)` (an error → 400);
  the password in NFC has more than 256 code points → 400; then `passwordStep`. It appends
  `cookieText(STAFF_PENDING_COOKIE, token, { maxAgeSeconds: config.pendingSeconds })`. The body is
  `{ next }`. No session cookie.
- `POST /second-factor` `@StaffPending()`, `204`. Exactly 1 of `code` and `recoveryCode`, else 400.
  A `recoveryCode` that `normalizeRecoveryCode` refuses → 400. It appends the session cookie
  `cookieText(STAFF_SESSION_COOKIE, token)` (no `Max-Age`) and
  `cookieText(STAFF_PENDING_COOKIE, '', { maxAgeSeconds: 0 })`.
- `DELETE /` `@StaffSession({ whenPasswordMustChange: true })`, `204`. `sessions.end(token)`, 1
  `withAudit` with the action `staff.logout` (`auditContextOf`, `objectType` `staff_account`,
  `objectId` the own ID), the cookie with `Max-Age=0`, the log line `staff_logout`.

  TC-R1-07-49 (d) needs `204` for a log out with no session. So this route is `@Public()` in the
  code, and the handler reads the cookie itself: no valid session → `204`, the cleared cookie and
  no audit row. The Origin rule of step 4 of the guard still applies. The route check counts it as
  public: the public list of planner decision P2 gets `DELETE /admin/v1/session` (the lead agent
  tells the test designer; see "Notes for the lead agent").

`passwordStep`, in this order (the shape of `LoginService.check` of R1-06):

1. `ipLimit.take(ip)` → not allowed: `429` `too_many_requests` with `Retry-After`.
2. `known = findStaffByEmail`; `generation = sessions.generation(known?.id ?? staffEmailSubject(email))`;
   `fresh = findStaffByEmail`; the account is `fresh` only when its ID is the ID of `known`.
3. With an account: `secondFactorTries.lockedSeconds(subject) > 0` → `429` with `Retry-After`
   (TC-R1-07-32). Then `passwordTries.take(subject)` → not allowed: `429`. No hash runs.
4. Exactly 1 verify: `hasher.verify(account.passwordHash, password)`, or the dummy hash when there
   is no account. A wrong password, no account, or a `status` that is not `active` →
   `passwordTries.fail`, the log line `staff_login_failed`, with a new lock also
   `staff_login_locked` (warn), then `UnauthorizedException`. The body is the same for each cause.
5. `passwordTries.succeed`. A rehash when `needsRehash` (the action `staff.password_rehash`,
   `updateStaffPassword` with `mustChange: 'keep'`; a failure gives 1 log line and does not stop
   the login). `pending.create(account.id, generation)`. `next` is `enrol` when `totpEnabledAt` is
   null, else `totp`. No audit event.

`secondFactor`, in this order:

1. `ipLimit.take(ip)`.
2. `findStaffById(pending.accountId)`. No account or not `active` → `pending.end`, 401.
3. `totpEnabledAt` is null → `409` `enrolment_required` (no try is counted).
4. `secondFactorTries.take(subject)` → not allowed: `429`.
5. A code: `matchTotpStep(decryptTotpSecret(config.totpKey, account.totpSecretEnc), code, now)`,
   then `totpSteps.accept(account.id, step)`. A recovery code: 1 `withAudit` with the action
   `staff.recovery_code_used` and `useRecoveryCode`; when it gives `false`, an error rolls back
   the audit row too. The audit row has no code.
6. Not valid → `secondFactorTries.fail`, the log line `staff_second_factor_failed`; with a new
   lock also `staff_second_factor_locked` and `pending.end(token)`; then
   `CodedHttpException(401, 'second_factor_invalid')`.
7. Valid → `secondFactorTries.succeed`, then `completeLogin`: `sessions.create(account.id, pending.generation)`
   (`undefined` → 401), `pending.end`, the end of the session of the cookie `__Host-prb_staff` of
   the request, 1 `withAudit` with the action `staff.login` (`objectType` `staff_account`,
   `objectId` the account ID, no data change). When the audit write fails, the new session ends
   and the answer is 500. The log line `staff_login_succeeded`.

- [ ] **Step 1: Write the failing tests.** Each test follows its row of the test-case file.
  - `staff-login.test.ts`:
    - `it('TC-R1-07-17 step 1 gives only the pending cookie, and the pending cookie is not a session', ...)`:
      `200` `{ next: 'totp' }`; exactly 1 `Set-Cookie`, which matches
      `/^__Host-prb_staff_pending=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=300$/`;
      with only this cookie, `me` and `PW` give `401`; no `audit_event` `staff.login`.
    - `it('TC-R1-07-18 an account with no 2FA gets next enrol', ...)`.
    - `it('TC-R1-07-19 the answer does not tell which part is wrong, and each try runs exactly 1 verify', ...)`
      with a counting hasher (`w.m({ hasher })`).
    - `it('TC-R1-07-20 the bounds of the body of step 1', ...)`: (a) to (g); (g) is `415`.
    - `it('TC-R1-07-21 5 wrong passwords lock the account for 900 s', ...)`: the statuses, the
      header `Retry-After` `899` and `1`, no verify at `+5`, 1 line `staff_login_locked` with
      `emailMasked` `sa***@prb.example.test` and no password.
    - `it('TC-R1-07-22 the 21st login request of 1 IP address in 600 s gives 429', ...)`.
    - `it('TC-R1-07-23 a step 1 with another Origin gives 403 before any work', ...)`: the 4 values;
      no cookie, no verify, no key `staff:try:*` in Redis.
    - `it('TC-R1-07-24 SQL text in the e-mail or in X-Forwarded-For gives 400 and changes no row', ...)`.
    - `it('TC-R1-07-25 the staff login and the candidate login are separate', ...)`: `C` is
      `createApp(loadApiConfig({ ...notifyTestEnv(), ...accountTestEnv(), API_GROUP: 'candidate', ... }))`
      and `A1` is `seedCandidateAccount` of `@prb/test-world` plus a login on `C`; (a) to (d); the
      keys of the staff sessions match `/^staff:sess:/` and of the candidate sessions `/^sess:/`.
  - `staff-second-factor.test.ts`:
    - `it('TC-R1-07-27 a right TOTP code gives the session and 1 audit event staff.login', ...)`:
      `204`; `__Host-prb_staff=<43 characters>`; the pending cookie with `Max-Age=0`; no
      `staff:pend:*` key; `me` `200`; 1 `audit_event` `staff.login` with `expectActor(SA1, IPA)`
      and `object_id` of `SA1`; no new `audit_change`.
    - `it('TC-R1-07-28 the steps s-1 and s+1 pass, s-2 and s+2 do not', ...)` (4 accounts; the test
      picks another secret when a refused code is equal to an accepted code).
    - `it('TC-R1-07-29 a TOTP code is valid 1 time', ...)`, `it('TC-R1-07-30 2 requests with the same code: exactly 1 session', ...)`.
    - `it('TC-R1-07-31 000000, 666666 and 123456 give no session for any role', ...)`: 1 IP address
      for each account (planner decision P11).
    - `it('TC-R1-07-32 5 wrong codes lock the second factor of the account for 900 s', ...)`.
    - `it('TC-R1-07-33 the pending state ends 300 s after step 1', ...)`.
    - `it('TC-R1-07-34 the pending state is bound to 1 account', ...)`.
    - `it('TC-R1-07-35 the bounds of the body of step 2', ...)`: 8 bodies → `400`; then the right
      code → `204`.
  - `staff-session.test.ts`:
    - `it('TC-R1-07-49 the log out ends the session and writes 1 audit event', ...)`: (a) to (d).
    - `it('TC-R1-07-50 a new login ends the session of the request cookie', ...)`.
    - `it('TC-R1-07-51 the session cookie has the __Host- form, and each answer has no-store', ...)`:
      the cookie matches `/^__Host-prb_staff=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict$/`;
      `me`, a `401` and a `403` have `Cache-Control: no-store`. (The part with
      `GET /admin/v1/staff` is in Task 10.)
  - `packages/http/test/http.test.ts`: `it('TC-R1-07-27 (filter) a coded 401 gives its code', ...)`.

- [ ] **Step 2: Run** the 3 test files. Expected: FAIL, `POST /admin/v1/session` gives `404`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-17 to -25, -27 to -35, -49, -50, -51"`
- [ ] **Step 4: Write the code** and the README parts.
- [ ] **Step 5: Run** `pnpm --filter @prb/http test && pnpm --filter api test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff login in 2 steps with TOTP, sessions and log out"`

---

## Task 9: The enrolment and the recovery codes

**Depends on:** Task 8.

**Files:**

- Create: `apps/api/src/staff/session/enrolment.service.ts`,
  `apps/api/src/staff/session/enrolment.controller.ts`
- Modify: `apps/api/src/staff/staff-core.module.ts`, `README.md` ("Staff accounts": the
  enrolment, the recovery codes, the audit actions)
- Create (tests): `apps/api/test/staff-enrolment.test.ts`
- Modify (tests): `apps/api/test/staff-world.ts` (the helper `enrol`)

**Interfaces (exact).**

```ts
@Injectable()
export class EnrolmentService {
  // Throws 401 (no account or not active), 409 already_enrolled, 409 enrolment_started, 500.
  start(
    input: { pending: { token: string; record: PendingRecord } } & StaffLoginContext,
  ): Promise<{ secret: string; otpauthUri: string }>;
  // Throws 401, 401 second_factor_invalid, 409 already_enrolled, 409 enrolment_required, 429, 500.
  verify(
    input: {
      pending: { token: string; record: PendingRecord };
      code: string;
      previousToken?: string;
    } & StaffLoginContext,
  ): Promise<{ token: string; recoveryCodes: string[] }>;
}
```

- `POST /admin/v1/session/enrol` `@StaffPending()`, `200`, no body. `start`: the account of the
  pending state (not `active` → 401); `totpEnabledAt` is not null → `409` `already_enrolled`;
  `pending.markEnrolStarted(token)` is `false` → `409` `enrolment_started`; `newTotpSecret()`; 1
  `withAudit` with the action `staff.totp_enrol_started` (`staffLoginAuditContextOf`) and
  `setTotpSecret(trx, { totpSecretEnc: encryptTotpSecret(config.totpKey, secret) })`. The answer is
  `{ secret, otpauthUri: otpauthUri(account.email, secret) }`. The secret is in no log line and in
  no audit value.
- `POST /admin/v1/session/enrol/verify` `@StaffPending()`, `200`, body `{ code }`
  (`^[0-9]{6}$`). `verify`: `ipLimit.take`; the account (401); `totpEnabledAt` is not null → `409`
  `already_enrolled`; `!pending.enrolStarted` or `totpSecretEnc` is null → `409`
  `enrolment_required`; `secondFactorTries.take`; `matchTotpStep` and `totpSteps.accept`; not
  valid → `fail` and `401` `second_factor_invalid`. Valid: `newRecoveryCodes()`; 1 `withAudit`
  with the action `staff.totp_enrolled`: `enableTotp(trx, { expectedSecretEnc, now })` (`false` →
  an error, then `409` `already_enrolled`) and `insertRecoveryCodes` with the 10 hashes. Then
  `completeLogin`. The answer is `{ recoveryCodes }` with the 2 cookies of step 2.

- [ ] **Step 1: Write the failing tests** in `staff-enrolment.test.ts`:
  - `it('TC-R1-07-16 no default password and no fixed code opens the first super admin', ...)`:
    the account comes from `runStaffCli` (the env of the migrator login); `admin`, `Admin@123`,
    `password` → `401`; `''` → `400`; `FP` → `200` `{ next: 'enrol' }`; then the second-factor
    route with `000000` → `409` `enrolment_required` and no cookie `__Host-prb_staff`.
  - `it('TC-R1-07-38 the enrolment start shows the secret 1 time and stores it encrypted', ...)`:
    `200`, `Cache-Control: no-store`, `secret` matches `/^[A-Z2-7]{32}$/`, `otpauthUri` is exactly
    `otpauth://totp/WBPRB%20Console:pu3%40prb.example.test?secret=<secret>&issuer=WBPRB%20Console&algorithm=SHA1&digits=6&period=30`;
    `totp_secret_enc` is not null and does not contain the secret; `totp_enabled_at` is null.
  - `it('TC-R1-07-39 a second start with the same pending gives 409, and a new pending gives a new secret', ...)`.
  - `it('TC-R1-07-40 the verify of the first code makes the 2FA active and shows 10 recovery codes 1 time', ...)`:
    (a) `409` `enrolment_required`; (b) `401` `second_factor_invalid`, `totp_enabled_at` null, 1
    try in `staff:try:2f:*`; (c) `200`, 10 different texts that match
    `/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/`, `no-store`, the
    session cookie; `totp_enabled_at` is `T0`; 10 rows; 1 `audit_event` `staff.totp_enrolled` with
    `expectActor(PU3, IPA)` (`actor_role` `prb_user`) and `new_value`
    `{ "login": true, "secondFactor": "totp", "enrolled": true }`, no `staff.login` (the login and
    the enrolment are 1 transaction and 1 event), and no other new event.
  - `it('TC-R1-07-41 the errors of the enrolment routes', ...)`: (a) to (d).
  - `it('TC-R1-07-42 the code of the enrolment is not valid again', ...)`.
  - `it('TC-R1-07-43 the table has only hashes of the recovery codes, and no answer shows them again', ...)`:
    each `code_hash` matches `/^[0-9a-f]{64}$/` and contains no code, with or without dashes;
    `me` has no code, no secret and no hash. (The part with `GET /admin/v1/staff/<PU3>` is in
    Task 10, TC-R1-07-82.)
  - `it('TC-R1-07-44 a recovery code is valid 1 time and writes 1 audit event', ...)`: (a) `204`,
    `used_at` set, 1 `audit_event` `staff.recovery_code_used` with `expectActor(PU3)` and no code
    in the row and `new_value` `{ "login": true, "secondFactor": "recovery_code" }`, no
    `staff.login` (1 transaction and 1 event); (b) `401` `second_factor_invalid` and 1 try; (c) `204`.
  - `it('TC-R1-07-45 2 requests with 1 recovery code: exactly 1 session', ...)`.
  - `it('TC-R1-07-46 a recovery code of another account is refused 5 times, then the account is locked', ...)`:
    `used_at` of `S1` of `SA1` stays null; step 1 of `PU3` → `429`.

- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/staff-enrolment.test.ts`. Expected:
      FAIL, the 2 routes give `404`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-16, TC-R1-07-38 to TC-R1-07-46"`
- [ ] **Step 4: Write the code** and the README parts.
- [ ] **Step 5: Run** `pnpm --filter api test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): authenticator enrolment and recovery codes for staff"`

---

## Task 10: The staff account management (`staff.manage`)

**Depends on:** Task 9.

**Files:**

- Create in `apps/api/src/staff/admin/`: `staff-admin.service.ts`, `staff-admin.controller.ts`,
  `staff-admin.dto.ts`
- Modify: `apps/api/src/staff/staff-core.module.ts`, `README.md` ("Staff accounts": the roles, the
  permission catalogue, the management routes, the error codes, the audit actions)
- Create (tests): `apps/api/test/staff-admin.test.ts`, `apps/api/test/staff-admin-grants.test.ts`

**Interfaces (exact).** Each route has `@RequirePermission('staff.manage', { kind: 'all' })`. The
target ID comes only from the path (`ParseUUIDPipe`: not a UUID → 400). Each body has `reason`.

```ts
export interface StaffView {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  totpEnabled: boolean;
  passwordMustChange: boolean;
  permissions: {
    grantId: string;
    code: string;
    driveCode: string;
    boardCode: string | null;
    venueCode: string | null;
  }[];
}
export interface AdminCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
}
@Injectable()
export class StaffAdminService {
  list(): Promise<StaffView[]>;
  get(id: string): Promise<StaffView>; // 404 staff_not_found
  create(
    call: AdminCall,
    input: { email: string; name: string; role: string; reason: string },
  ): Promise<{ id: string; initialPassword: string }>;
  setStatus(
    call: AdminCall,
    id: string,
    to: StaffStatus,
    reason: string,
  ): Promise<{ status: StaffStatus }>;
  changeRole(call: AdminCall, id: string, role: string, reason: string): Promise<void>;
  grant(
    call: AdminCall,
    id: string,
    input: {
      code: string;
      driveCode?: string;
      boardCode?: string;
      venueCode?: string;
      reason: string;
    },
  ): Promise<{ grantId: string }>;
  revoke(call: AdminCall, id: string, grantId: string, reason: string): Promise<void>;
  resetTotp(call: AdminCall, id: string, reason: string): Promise<void>;
}
```

| Route                                             | Status | Audit action               | Rules, in this order                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/staff`, `GET /admin/v1/staff/:id`  | `200`  | none (a read)              | `listStaff` and `activeGrants`. A view has no hash, no secret and no recovery code.                                                                                                                                                                                                                                                                                             |
| `POST /admin/v1/staff`                            | `201`  | `staff.create`             | `normalizeStaffEmail` and `normalizeStaffName` (an error → 400); `isStaffRole` → else `422` `invalid_role`; a new UUID, `newFirstPassword()`, the hash; `insertStaffAccount`; `StaffConflictError` → `409` `staff_email_taken`. `objectId` the new ID, `newValue` `{ email, name, role }`. The answer `{ id, initialPassword }` has `Cache-Control: no-store`.                  |
| `POST /admin/v1/staff/:id/disable` and `/enable`  | `200`  | `staff.disable`, `.enable` | The own ID → `409` `self_change_refused`. In the transaction: `lockSuperAdmins`; the target (`404` `staff_not_found`); the same status → `409` `no_change`; a disable of an `active` `super_admin` with `countActiveSuperAdmins` 1 → `409` `last_super_admin`; `updateStaffStatus`. `oldValue` and `newValue` `{ status }`. After a disable: `sessions.endAll`.                 |
| `PUT /admin/v1/staff/:id/role`                    | `200`  | `staff.role_change`        | The own ID → `409`; `isStaffRole` → else `422`; `lockSuperAdmins`; the target (`404`); the same role → `409` `no_change`; an active grant → `409` `grants_exist`; the target is the last active `super_admin` → `409` `last_super_admin`; `updateStaffRole`. `oldValue` and `newValue` `{ role }`. The sessions stay.                                                           |
| `POST /admin/v1/staff/:id/permissions`            | `201`  | `staff.permission_grant`   | The target (`404`); `checkGrant(target.role, code, scope)` → its code with `422`; no `driveCode` → `422` `scope_not_allowed`; `insertGrant` with a new UUID; `StaffStoreError` with `UNKNOWN_DRIVE_CONSTRAINT` → `422` `unknown_drive`; `StaffConflictError` → `409` `grant_exists`. `objectId` the target ID, `newValue` `{ grantId, code, driveCode, boardCode, venueCode }`. |
| `DELETE /admin/v1/staff/:id/permissions/:grantId` | `204`  | `staff.permission_revoke`  | `findGrant`: no grant, another `accountId`, or `revokedAt` set → `404` `grant_not_found`. `revokeGrant` gives `false` → an error that rolls back, then `404`. `oldValue` is the grant.                                                                                                                                                                                          |
| `POST /admin/v1/staff/:id/totp-reset`             | `204`  | `staff.totp_reset`         | The own ID → `409`; the target (`404`); no secret and `totpEnabledAt` null → `409` `no_change`; `clearTotp`; then `sessions.endAll`. The password does not change.                                                                                                                                                                                                              |

Rules for all management routes:

- The DTO checks the form: `email` a text of 1 to 320 characters, `name` a text, `role` a text,
  `code` a text of 1 to 64, `driveCode` `^[a-z][a-z0-9_]{0,52}$`, `boardCode` and `venueCode`
  `^[A-Za-z0-9_-]{1,32}$`, `reason` an optional text. A bad form or an extra key (`password`,
  `id`, `actorId`) → `400`.
- `reason`: not given or only white space → `CodedHttpException(422, 'reason_required')`; more
  than 1000 code points → `400`. Each context has `reason` and `reasonRequired: true`.
- The audit context is `auditContextOf(req, action)` of `apps/api/src/audit/request-audit.ts`: the
  actor is the session user that the guard set.
- A refused request writes no row and no audit row: each check that reads a row for a decision is
  inside the `withAudit` transaction, and a refusal is an error that rolls back.
- Each service method catches an error that is not an `HttpException`, writes 1 log line
  `staff_admin_error` with `errorFields(error)`, and throws `InternalServerErrorException`.

- [ ] **Step 1: Write the failing tests.** Each test follows its row of the test-case file.
  - `staff-admin.test.ts`:
    - `it('TC-R1-07-67 a super admin creates an account, and the answer shows the first password 1 time', ...)`:
      `201`, `initialPassword` matches the alphabet with 20 characters, `no-store`; the row (the
      name in NFC); 1 `audit_event` `staff.create` with `expectActor(SA1, IPA)`, `object_type`
      `staff_account`, `object_id` the new ID, `reason` `Order 12/2026`, `new_value`
      `{ email, name, role }` and no password; 1 `audit_change` `INSERT` with the marker; step 1 of
      `pu4` with the first password → `{ next: 'enrol' }`.
    - `it('TC-R1-07-68 the errors and the bounds of create', ...)`: (a) to (f); the audit counts
      and the row count change only for the 3 accepted requests.
    - `it('TC-R1-07-69 2 creates of the same e-mail at the same time: exactly 1 account', ...)`.
    - `it('TC-R1-07-70 a disable ends each session and writes 1 audit event', ...)`,
      `it('TC-R1-07-71 an enable does not give back the ended sessions', ...)`.
    - `it('TC-R1-07-72 a super admin cannot disable, change or reset the own account', ...)`.
    - `it('TC-R1-07-73 2 super admins disable each other at the same time: exactly 1 stays active', ...)`:
      the statuses sorted are `[200, 409]` or `[200, 401]`; 1 `active` super admin; 1
      `audit_event` `staff.disable`.
    - `it('TC-R1-07-74 a role change applies to the open session at the next request', ...)`,
      `it('TC-R1-07-75 the errors of the role change', ...)`.
    - `it('TC-R1-07-80 a 2FA reset removes the secret, ends the sessions and keeps the password', ...)`.
    - `it('TC-R1-07-81 only a super admin manages staff accounts, and an unknown target gives 404', ...)`:
      `PA1`, `PU1`, `VO1` × the 9 routes → `403`, the same audit counts; a random UUID → `404`
      `staff_not_found`; `abc` → `400`.
    - `it('TC-R1-07-82 the staff list has no hash, no secret and no recovery code', ...)`: the keys
      of each item are exactly the keys of `StaffView`.
    - `it('TC-R1-07-85 the e-mail is the identity, and a Bengali name is stored in NFC', ...)`.
    - `it('TC-R1-07-37 a disable between step 1 and step 2 gives no session', ...)`.
    - `it('TC-R1-07-52 a request that changes data with another Origin gives 403 and does not move the idle end', ...)`:
      read `lastSeenAt` of the session key before and after.
    - `it('TC-R1-07-08 no audit value has a staff secret', ...)`: the 4 steps; each `audit_change`
      row of the 3 tables has only the marker in `password_hash`, `totp_secret_enc` and
      `code_hash`; `expectNoSecret(JSON.stringify(all audit rows), secrets)`; `email`, `role`,
      `status`, `totp_enabled_at` and `used_at` have their real values.
    - `it('TC-R1-07-17 (staff list) the pending cookie gives 401 on GET /admin/v1/staff', ...)`,
      `it('TC-R1-07-51 (staff list) the answer of GET /admin/v1/staff has no-store', ...)`,
      `it('TC-R1-07-57 (staff list) only the super admin gets the staff list', ...)`,
      `it('TC-R1-07-43 (staff view) GET /admin/v1/staff/:id has no recovery code and no hash', ...)`.
  - `staff-admin-grants.test.ts`:
    - `it('TC-R1-07-76 a grant with a scope writes 1 audit event, and the user sees it in me', ...)`.
    - `it('TC-R1-07-77 the catalogue refuses a bad code, scope, role or drive', ...)`: (a) to (h);
      no row and no audit row.
    - `it('TC-R1-07-78 2 equal grants at the same time: exactly 1 active grant', ...)`.
    - `it('TC-R1-07-79 a revoke sets revoked_at, and a grant of another account gives 404', ...)`.
    - `it('TC-R1-07-62 a revoke and a new grant apply to the open session at the next request', ...)`:
      `200`, `403`, `200` with the same session cookie.

- [ ] **Step 2: Run** the 2 test files. Expected: FAIL, `GET /admin/v1/staff` gives `404`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-08, -37, -52, -62, -67 to -82, -85"`
- [ ] **Step 4: Write the code** and the README parts.
- [ ] **Step 5: Run** `pnpm --filter api test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff account management with roles, grants and 2FA reset"`

---

## Task 11: The password change and the first password

**Depends on:** Task 10.

**Files:**

- Create: `apps/api/src/staff/me/password.service.ts`, `apps/api/src/staff/me/password.dto.ts`
- Modify: `apps/api/src/staff/me/me.controller.ts`, `apps/api/src/staff/staff-core.module.ts`,
  `README.md` ("Staff accounts": the first password, the password rules)
- Create (tests): `apps/api/test/staff-password.test.ts`

**Interfaces (exact).**

```ts
export class StaffPasswordDto {
  currentPassword: string;
  newPassword: string;
} // each 1 to 1024
@Injectable()
export class StaffPasswordService {
  // Gives the new session token. Throws 422 (the 5 password codes), 429, 401, 500.
  change(input: {
    state: StaffRequestState;
    currentPassword: string;
    newPassword: string;
    auditOf: (action: AuditAction) => AuditContext;
    requestId: string | null;
  }): Promise<{ token: string }>;
}
```

`PUT /admin/v1/me/password` (`@StaffSession({ whenPasswordMustChange: true })`, `204`). `change`,
in this order (both passwords in NFC):

1. `passwordTries.take(staffAccountSubject(id))` → not allowed: `429` with `Retry-After`.
2. `hasher.verify(account.passwordHash, currentPassword)` is `false` → `passwordTries.fail`, then
   `422` `current_password_wrong`. Else `passwordTries.succeed`.
3. `checkStaffPassword(newPassword, account)` → `422` with its code.
4. `hasher.verify(account.passwordHash, newPassword)` is `true` → `422` `password_same`.
5. The new hash; 1 `withAudit` with the action `staff.password_change` (`objectId` the own ID) and
   `updateStaffPassword(trx, { expectedHash: account.passwordHash, mustChange: false })`; `false`
   → an error, then `401`.
6. `sessions.rotate(record, token)`: the new cookie `__Host-prb_staff`. A refused or failed
   rotation ends all sessions of the account, and the answer is `204` with the cleared cookie.

- [ ] **Step 1: Write the failing tests** in `staff-password.test.ts`:
  - `it('TC-R1-07-64 an account with a first password can only read me, change the password and log out', ...)`:
    `SA1` comes from `runStaffCli`, enrols and logs in; `me` `200` with `passwordMustChange`
    `true`; `POST /admin/v1/staff` and `PW` → `403` `password_change_required`, no row; the change
    → `204`; `POST /admin/v1/staff` → `201`.
  - `it('TC-R1-07-83 a password change gives a new session, ends the others and writes 1 audit event', ...)`:
    `204` and a new cookie; `ST1` and `ST2` → `401`; the new cookie → `200`;
    `password_must_change` `false`; the hash starts with `$argon2id$`; 1 `audit_event`
    `staff.password_change` with `expectActor(PU4)`; 1 `audit_change` with
    `{"redacted":true,"changed":true}` in `old_row` and `new_row`; step 1 with `FP` → `401`.
  - `it('TC-R1-07-84 the password rules, and 5 wrong current passwords lock the login', ...)`: the
    7 rows of the test case with their codes; then step 1 of `PU4` → `429`.

- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/staff-password.test.ts`. Expected:
      FAIL, `PUT /admin/v1/me/password` gives `404`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-64, TC-R1-07-83, TC-R1-07-84"`
- [ ] **Step 4: Write the code** and the README parts.
- [ ] **Step 5: Run** `pnpm --filter api test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff password change and the first password rule"`

---

## Task 12: Checks across the routes, the full API flows and the documents

**Depends on:** Task 11.

**Files:**

- Create (tests): `apps/api/test/staff-routes.test.ts`,
  `apps/api/test/e2e/staff-flows.e2e.test.ts`, `packages/repo-tests/src/staff-source.test.ts`
- Modify (tests): `packages/repo-tests/src/env-example.test.ts` (the README part)
- Modify: `README.md` (complete the section "Staff accounts" and the runbook)

- [ ] **Step 1: Write the tests.**
  - `staff-routes.test.ts`:
    - `it('TC-R1-07-56 each route of the admin group needs a login, except the fixed public list', ...)`:
      `routesOf(m.app)` is equal to a fixed list `ADMIN_ROUTES` in the file (each route of Tasks 7
      to 11, the probes, `GET /health`, `GET /admin/v1/meta`). The public routes of
      `StaffRouteCheck.routes()` are exactly `GET /health`, `GET /admin/v1/meta`,
      `POST /admin/v1/session` and `DELETE /admin/v1/session`. Each other route, with a valid body,
      the console `Origin` and no cookie, gives `401` with a body of exactly `error` and
      `requestId`, and no handler runs (`vi.spyOn` on each method of `StaffAdminService`,
      `StaffPasswordService`, `EnrolmentService`, `StaffLoginService.secondFactor`, and the probe
      counters).
    - `it('TC-R1-07-36 a secret is in exactly 1 answer, and in no log line', ...)`: the full flow
      of the test case with a new IP address for each phase (planner decision P11). The secret is
      only in the body of the enrolment start, the recovery codes only in the body of the verify,
      the first password only in the body of the create. `expectNoSecret` on each other answer body
      and on the headers without `Set-Cookie` of the 2 login answers, and on `m.logs.text`. Each
      `staff_*` log line has `accountId` or `emailMasked`.
  - `e2e/staff-flows.e2e.test.ts` (the built admin group on its own port: `app.listen(0)` and
    `fetch`, as `account-flows.e2e.test.ts`):
    - `it('TC-R1-07-86 from the first super admin to a scoped user, with the audit log and the chain check', ...)`:
      the statuses of the flow; `PH(kpsi26)` `200`, `PH(wbpc26)` `403`; the actions of
      `audit_event` in the order of `id` are exactly `staff.bootstrap_super_admin`,
      `staff.totp_enrol_started`, `staff.totp_enrolled`, `staff.password_change`,
      `staff.create`, `staff.permission_grant`, `staff.totp_enrol_started`, `staff.totp_enrolled`,
      `staff.password_change`, `staff.logout`, `staff.logout`; after `w.pg.link()`,
      `checkAuditChain({ url: w.pg.appUrl, database: 'prb_central', table })` gives no break for
      the 2 tables (Review Focus line 3); `expectNoSecret` on each audit row and each log line.
    - `it('TC-R1-07-87 a lost phone: a recovery code, a 2FA reset and a new enrolment', ...)`.
    - `it('TC-R1-07-88 a disable applies to the next request of an open session', ...)`.
  - `staff-source.test.ts`:
    - `it('TC-R1-07-05 no fixed password, TOTP secret or recovery code is in the source or the tests', ...)`:
      scan `apps/api/src/staff`, `apps/api/test/staff-*`, `apps/api/test/e2e/staff-*` and
      `packages/staff` (code lines): no match of `/['"`][A-Z2-7]{32}['"`]/`, of
      `/['"`][0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}['"`]/`, and of
      `/password\s*[:=]\s*['"`][^'"`$]{8,}['"`]/i`. The text `12345678901234567890`is only in`packages/staff/test/totp.unit.test.ts`.
    - `it('TC-R1-07-31 (source) the staff code has no constant TOTP code', ...)`: no file of
      `apps/api/src/staff` and `packages/staff/src` has a text literal of exactly 6 digits.
  - `env-example.test.ts`: `it('TC-R1-07-05 (README) each staff setting has its range and default, and the command is there', ...)`:
    a row `` | `NAME` `` for each of the 11 settings with `<min> to <max>` and `Default <n>` for
    the 8 numeric ones; the text `pnpm --filter @prb/staff cli create-super-admin`.

- [ ] **Step 2: Run the tests.**

  ```sh
  pnpm --filter api exec vitest run test/staff-routes.test.ts test/e2e/staff-flows.e2e.test.ts
  pnpm --filter @prb/repo-tests exec vitest run src/staff-source.test.ts src/env-example.test.ts
  ```

  Expected: the README test fails (the section is not complete). A test that passes at once is a
  regression guard: write this in the commit message, and check that it fails when its rule is
  removed from the code (remove 1 marker; log 1 secret; add 1 fixed code).

- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-07-05, TC-R1-07-36, TC-R1-07-56, TC-R1-07-86, TC-R1-07-87, TC-R1-07-88"`
- [ ] **Step 4: Complete the documents.** `README.md` section "Staff accounts" with the parts
      Settings, Routes, Roles and permissions, Error codes, Sessions, Redis keys, Audit actions,
      Log events. Runbook points: (11) the first super admin (Task 5); (12) the Redis of the staff
      sessions needs `maxmemory-policy noeviction` (as point 10); (13) `STAFF_TOTP_KEY` must not
      change after the first enrolment (question Q7); (14) the deployment order: `migrate`, then
      the admin group with the 3 new settings, then `create-super-admin`. Repair each finding of
      the tests.
- [ ] **Step 5: Run all gates.**

  ```sh
  pnpm lint && pnpm typecheck && pnpm format:check && pnpm test
  ```

  Expected: PASS. Line coverage of `@prb/staff` and `api` is 80 % or more.

- [ ] **Step 6: Commit.** `git commit -m "docs: staff accounts, the first super admin and the runbook"`

---

## Changes outside the item's own files

The own files are `packages/staff/**`, `apps/api/src/staff/**`, `apps/api/test/staff-*`,
`apps/api/test/e2e/staff-*`, the new migration file and the new test files of Tasks 1 to 12. Each
other change is in this table.

| No. | File                                                                                                                                                                                                                                                                                                                                               | Change                                                                                                                                                                                                                                         | Task  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| D0  | `packages/db/src/audit-triggers.ts`, `migration-runner.ts`, `index.ts`                                                                                                                                                                                                                                                                             | The steps, the digest parameter, the constant `STAFF_ACCOUNT_MIGRATION` and its export (Task 1). **R1-12 can change the same list** (see "Notes for the lead agent").                                                                          | 1     |
| D1  | `packages/db/test/audit-redaction.unit.test.ts` (TC-R1-06-10)                                                                                                                                                                                                                                                                                      | `AUDIT_REDACTED_COLUMNS` → `REDACTION_STEPS[0].columns`; `auditRecordChangeSource()` → with the columns of step 0; `digestsIn(RUNNER)` is `[]`.                                                                                                | 1     |
| D2  | Each test with a list of the central files: `packages/db/test/candidate-account.test.ts`, `audit-default-rights.test.ts`, `delete-guard-runner.test.ts`, `notification-log.test.ts`, `summary-migrate.test.ts`; `packages/audit/test/anchor-migration.test.ts`; `packages/summary/test/rebuild.test.ts`; `packages/test-world/src/support.test.ts` | Add `STAFF_ACCOUNT_MIGRATION` (import from `../src/audit-triggers.js` or `@prb/db`) after `'0007_candidate_account'`. Find each place with `grep -rn "0007_candidate_account" packages apps`.                                                  | 1     |
| D3  | `packages/repo-tests/src/audit-files.test.ts` (TC-R1-42-68)                                                                                                                                                                                                                                                                                        | The runner query with `${expected}` replaced by the quoted digest of the file is the body of `audit_trigger_problems` of `0006`, and of the staff file.                                                                                        | 1     |
| D4  | Each test with a list of the central data tables: `packages/db/test/audit-triggers.test.ts` (TC-R1-03-21), `delete-guard-refusal.test.ts`; a test that builds a function body for a drive database                                                                                                                                                 | Add the 3 staff tables. Give `REDACTION_STEPS[0].columns` for a drive database.                                                                                                                                                                | 1     |
| A1  | `apps/api/src/config.ts`                                                                                                                                                                                                                                                                                                                           | The optional field `staff` and the 2 lines of the admin branch.                                                                                                                                                                                | 3     |
| A2  | `apps/api/test/config.test.ts` (TC-R1-06-03 (a)), `apps/api/test/no-otp.test.ts` (TC-R1-05-75)                                                                                                                                                                                                                                                     | The admin environment gets `...staffTestEnv()`. The assertions stay.                                                                                                                                                                           | 3     |
| A3  | `apps/api/test/account-world.ts` (**a test file of the candidate group**)                                                                                                                                                                                                                                                                          | 1 line in `apiEnv`: `...(group === 'admin' ? staffTestEnv() : {})`, and its import.                                                                                                                                                            | 3     |
| A4  | `packages/repo-tests/src/images-api.test.ts` (TC-R1-01-37)                                                                                                                                                                                                                                                                                         | `settings` gets `...staffTestEnv()`.                                                                                                                                                                                                           | 3     |
| A5  | `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/package.json`, `apps/api/test/timing/main.test.ts`, `packages/testing/src/index.ts`, `.env.example`, `README.md`                                                                                                                                                               | The new names, the dependency `@prb/staff`, 1 new `it`, the export of `staffTestEnv`, the new lines.                                                                                                                                           | 3, 12 |
| S1  | `apps/api/src/app.module.ts`                                                                                                                                                                                                                                                                                                                       | `{ provide: APP_GUARD, useClass: config.apiGroup === 'admin' ? StaffGuard : LoginGuard }`. `apps/api/src/common/login.guard.ts` and `apps/api/src/groups.ts` do not change.                                                                    | 7     |
| S2  | `apps/api/src/app.factory.ts`                                                                                                                                                                                                                                                                                                                      | `CreateAppOptions.staff?: StaffAppOptions`; `groupCoreModules` gives `StaffCoreModule.forConfig(...)` for the admin group (no `config.staff` → `Error('staff_settings_missing')`); `app.use(noStore)` for the 2 groups (TC-R1-07-51).          | 7     |
| A6  | `apps/api/test/helpers.ts`                                                                                                                                                                                                                                                                                                                         | `testConfig('admin', ...)` gets `staff: loadStaffConfig({ NODE_ENV: 'test', ...staffTestEnv() })`.                                                                                                                                             | 7     |
| A7  | `apps/api/test/account-session.test.ts` (**candidate**, TC-R1-06-59)                                                                                                                                                                                                                                                                               | `AdminEchoController` gets `@StaffSession()` (1 line and its import), so that the app starts. The assertion `401` stays.                                                                                                                       | 7     |
| A8  | `apps/api/test/account-routes.test.ts` (**candidate**, TC-R1-06-58), `apps/api/test/no-otp.test.ts` (TC-R1-05-66)                                                                                                                                                                                                                                  | The 2 assertions `routesOf(admin)).toEqual(['GET /admin/v1/meta', 'GET /health'])` become "the admin group has no route with `/candidate/`" and "no route that matches `/\/otp(\/\|$)/`". The full list of the admin routes is in TC-R1-07-56. | 7     |
| A9  | `apps/api/test/audit-fixtures.ts`, `apps/api/test/audit.test.ts` (R1-03)                                                                                                                                                                                                                                                                           | With no test guard, `AuditTestController` gets `StaffSession()`. Each `POST` of `audit.test.ts` that does not expect `401` gets `.set('Origin', 'https://console.prb.example.test')`.                                                          | 7     |
| H1  | `packages/http/src/error.filter.ts`, `packages/http/test/http.test.ts`                                                                                                                                                                                                                                                                             | The new members of the type `HttpErrorCode`. No change of behaviour.                                                                                                                                                                           | 8     |
| R1  | `ROADMAP.md`                                                                                                                                                                                                                                                                                                                                       | The row R1-07 only (the lead agent).                                                                                                                                                                                                           | lead  |

No change: `packages/config` (`CONSOLE_ORIGIN` uses the existing `portalOriginSchema`),
`packages/test-world/src` except its test `support.test.ts` (row D2), `apps/api/src/common/**`,
`apps/api/src/groups.ts`, `apps/api/src/audit/request-audit.ts`, `apps/api/src/meta/**`,
`apps/api/src/account/**`, `apps/otp`, `apps/worker`, `apps/portal`, `apps/console`.

## Questions for the owner

The plan decides none of these. Option A is what the plan builds (the proposed value of the
test-case file). An answer B changes the named tasks.

| ID  | Question                                                                                                         | Options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Recommendation                                           |
| --- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Q1  | 1 role or more roles for each account?                                                                           | **A:** exactly 1 role (the audit context has 1 `actorRole`). B: more roles, for example `prb_admin` plus `prb_user` grants (Tasks 1, 2, 10).                                                                                                                                                                                                                                                                                                                                                                                               | A                                                        |
| Q2  | How does a person get the first password?                                                                        | **A:** a random password of 20 characters, shown 1 time (the command output, the answer of "create"), with a forced change; a staff password has 12 to 256 code points. B: the command reads the password from the terminal. C: a one-time setup link by e-mail.                                                                                                                                                                                                                                                                           | A for release 1; C when the staff e-mail exists          |
| Q3  | A staff member forgets the password.                                                                             | **A:** super admin reset to a one-time first password that expires, 2FA kept (as built): `POST /admin/v1/staff/:id/password-reset` with a reason and 1 audit event `staff.password_reset`; the new first password expires after `STAFF_FIRST_PASSWORD_TTL_SECONDS` and must be changed at the first login, which also needs the TOTP code of the authenticator app. B: no staff password reset (the super admin makes a new account). C: a self-service reset with an OTP to a staff mobile or e-mail (a staff account has neither today). | The owner decides.                                       |
| Q4  | The command when each super admin is disabled.                                                                   | **A:** the command makes a new super admin when no super admin is `active`. B: it refuses when any super admin row exists.                                                                                                                                                                                                                                                                                                                                                                                                                 | A (it is the recovery path; it needs the migrator login) |
| Q5  | Where does the VLE operator log in?                                                                              | **A:** a `vle_operator` account cannot log in to the admin group (step 1 refuses it as a wrong password); R1-21 adds the kiosk login in the candidate group (design §5.1). The super admin can still store the role and its grant `esahaj.kiosk` (as built). B: the admin group accepts the role.                                                                                                                                                                                                                                          | A                                                        |
| Q6  | New recovery codes by the user.                                                                                  | **A:** no self-service route; when the codes are used, the super admin resets the 2FA. B: a route that makes 10 new codes after a TOTP code.                                                                                                                                                                                                                                                                                                                                                                                               | A                                                        |
| Q7  | Rotation of `STAFF_TOTP_KEY`.                                                                                    | **A:** no rotation in R1-07; the stored text has the version mark `v1.`, so a later item can add a key ID and a re-encrypt job. B: the key ID and the job now.                                                                                                                                                                                                                                                                                                                                                                             | A                                                        |
| Q8  | Boards and venues.                                                                                               | **A:** a board or venue code is a text (`^[A-Za-z0-9_-]{1,32}$`); only the drive is checked (a foreign key). A later item checks the code against its table.                                                                                                                                                                                                                                                                                                                                                                               | A                                                        |
| Q9  | Audit rows for reads and for failed staff logins?                                                                | **A:** `audit_event` rows for failed logins, locks, failed second factors and staff reads (as built): `staff.login_failed`, `staff.login_locked`, `staff.second_factor_failed`, `staff.list_read`, `staff.read`, each with no data change. B: log lines only for these actions.                                                                                                                                                                                                                                                            | A                                                        |
| Q10 | An IP allow list or a VPN for the console (design open item 15).                                                 | **A:** not in this item.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A                                                        |
| Q11 | The session values for staff.                                                                                    | **A:** idle `900` s, absolute `28800` s, pending `300` s; 5 tries, lock `900` s; 20 login requests for each IP address in `600` s. Each is a setting.                                                                                                                                                                                                                                                                                                                                                                                      | A                                                        |
| Q12 | A role change of an account with active grants.                                                                  | **A:** refused (`grants_exist`); revoke the grants first. B: the change revokes the grants in the same transaction.                                                                                                                                                                                                                                                                                                                                                                                                                        | A                                                        |
| Q13 | Self-protection of a super admin.                                                                                | **A:** a super admin cannot disable, change the role of, or reset the 2FA of the own account, and the last active super admin cannot be disabled or changed.                                                                                                                                                                                                                                                                                                                                                                               | A                                                        |
| Q14 | Does a system-made first password (the command, the create, the password reset) expire (ASVS 2.3.1, design §16)? | **A:** each first password expires after `STAFF_FIRST_PASSWORD_TTL_SECONDS`, default 72 h (3600 to 604800 s; `staff_account.first_password_expires_at`; step 1 with an expired first password is refused as a wrong password, `staff.login_failed` with `reason` `first_password_expired`) (as built). B: no expiry.                                                                                                                                                                                                                       | A                                                        |
| Q15 | The login lock is per account, so a person who knows a staff e-mail can keep that account locked (ASVS 2.2.1).   | **A:** a lock per account, as R1-06 (as built). B: a lock per account and IP address or device, or a growing delay.                                                                                                                                                                                                                                                                                                                                                                                                                        | B, as a follow-up item                                   |
| Q16 | A login whose new session is refused (the sessions of the account ended after step 1) writes only a log line.    | **A:** a log line only (as built). B: also an audit event.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | B                                                        |

## Notes for the lead agent

1. **Lead constraint 1 and the test cases do not fully agree.** TC-R1-07-04 makes the 3 staff
   settings necessary for the admin group, and TC-R1-07-55 stops the start for a route with no
   marker. Thus 3 test files of the candidate group need a small edit (rows A3, A7 and A8: 1 or 2
   lines each; no assertion of the candidate group changes). Also the R1-01, R1-03 and R1-05 tests
   that start the admin group change (rows A2, A4, A6, A8, A9). If these edits are not acceptable,
   the other way is a test-only option that switches off the route check, which the plan does not
   recommend.
2. **Differences from the test-case file** (tell the test designer): planner decisions P1
   (`runStaffCli`, the package of the command), P2 and Task 8 (the public routes are `GET /health`,
   `GET /admin/v1/meta`, `POST /admin/v1/session` and `DELETE /admin/v1/session`; TC-R1-07-56 names
   2), P3 (the action `staff.totp_enrol_started` in TC-R1-07-86), and TC-R1-07-09 (the test builds
   its example secret at run time, because TC-R1-07-05 forbids a fixed text of 32 base32
   characters).
3. **The rename of the migration file** at the final merge: `git mv` of the file, and the constant
   `STAFF_ACCOUNT_MIGRATION`. Then check the order of the names in the lists of row D2 (PR #36
   adds `0008_drive_config_version` to the same lists).
4. **The redaction list and R1-12.** `REDACTION_STEPS` is 1 array with 1 entry for each file. When
   R1-12 adds a step in parallel, the merge keeps both entries in the order of the file names. The
   list of the later step must contain the pairs of the earlier step. The item that merges second
   makes the function body and the digest of its (not yet applied) file again from
   `auditRecordChangeSource(columns)`; `staff-redaction.unit.test.ts` fails until the file and the
   list agree.
5. **Deployment order:** `cli migrate` (the staff file), the admin group with `CONSOLE_ORIGIN`,
   `STAFF_SESSION_HMAC_KEY` and `STAFF_TOTP_KEY` from the secret manager, then
   `create-super-admin` 1 time. After R1-07, an admin group without the 3 settings does not start.

## Design conflicts

The plan changes no decision of the design. 3 sentences of the design are not met in full by the
scope of the lead agent. The plan does not decide them.

1. **§14 point 1, "The API logs each action of each user".** Decision: each action is in the
   application log. The build now meets §14 point 1 for these actions: `audit_event` rows for each
   data change, for the login and the log out, and also (1 `withAudit` with no data change each)
   for a failed step 1 (`staff.login_failed`), a lock (`staff.login_locked`), a failed second
   factor (`staff.second_factor_failed`) and the reads `GET /admin/v1/staff` (`staff.list_read`)
   and `GET /admin/v1/staff/:id` (`staff.read`). A step 1 with no account writes the same event
   with the actor `anonymous` and only the masked e-mail, so its work stays equal to a known
   e-mail. See Q9.
2. **§16, "The password reset uses OTP".** Decision: a password reset has an OTP. Problem: a
   staff account has no mobile number and no e-mail service for an OTP. The build (Q3 A, Q14 A):
   a super admin resets the password (with a reason and 1 audit event `staff.password_reset`) to
   a one-time password: a new random first password, shown 1 time, valid only until the forced
   change at the first login, and expiring after `STAFF_FIRST_PASSWORD_TTL_SECONDS` (default
   72 h). The same rule applies to each system-made first password (the command
   `create-super-admin` and the create). The reset keeps the 2FA, so that login also needs the
   TOTP code of the authenticator app. The owner must confirm that this meets §16, or choose Q3 B
   or Q3 C.
3. **§5.1, "candidate group: the requests from the candidate portal and from the VLE operators".**
   Decision: the VLE requests are in the candidate group. The build now follows §5.1 (Q5 A): the
   admin-group login refuses a `vle_operator` account at step 1, exactly as a wrong password (`401`,
   the same hash work, `staff.login_failed`, a counted failure). Step 2 and the enrolment refuse it
   (`401`), the guard treats it as an account that is not active (its sessions end, `401`), and a
   role change to `vle_operator` ends each session of the account. The super admin can still store
   the role and its grant `esahaj.kiosk`. R1-21 adds the kiosk login in the candidate group. Until
   then no kiosk route exists in any group.
