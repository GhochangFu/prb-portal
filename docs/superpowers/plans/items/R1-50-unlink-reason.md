# R1-50 Unlink With A Reason Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A PRB admin or a super admin removes a wrong link of 2 candidate accounts, with a reason
code and a reason text. The link row stays in the table for the history. The duplicate entry gets
the status `not_duplicate`. `linkedAccountsOf` follows only the active links. The check of the
worker does not link the pair again and does not open the pair again. Each data change is in the
audit log.

**Architecture:** Back end only. No screen. The item has 5 parts.

- **`@prb/db` (change).** 1 new central migration file `0011_candidate_unlink.sql`: 4 nullable
  columns on `candidate_link`, 1 foreign key, 3 check constraints, and the right of `prb_app` to
  update only the 4 new columns.
- **`@prb/staff` (small change).** The code `duplicate.unlink` in the catalogue, built-in for
  `prb_admin`.
- **`@prb/duplicates` (change).** `linkedAccountsOf` reads only links with `unlinked_at is null`.
  The new store function `unlinkEntry`, the list `UNLINK_REASON_CODES` and the lock key
  `UNLINK_LOCK`. `check.ts`, `job.ts` and `search.ts` do not change.
- **`@prb/http` (2 lines).** The error codes `duplicate_not_linked` and `reason_code_invalid` in
  the type `HttpErrorCode`. See "Notes for the lead agent" 1.
- **`apps/api`, admin group (change).** 1 new route `POST /admin/v1/duplicates/:id/unlink` in the
  existing `DuplicateController`. The module `DuplicateModule` exists: no bootstrap file changes.
  `apps/worker` does not change.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, NestJS 12, class-validator,
Kysely 0.29, `pg` 8, PostgreSQL 16, Redis 7, Vitest 5 with V8 coverage, Testcontainers 12,
supertest. No new outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §14, §16. Test cases:
`docs/superpowers/plans/items/R1-50-unlink-reason.test-cases.md` (40 cases, TC-R1-50-01 to
TC-R1-50-40). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** The lead agent changes the row R1-50 of `ROADMAP.md`. No task of this plan changes
`ROADMAP.md`.

---

## Status of the rules

The design does not name an unlink. The source is the owner answer Q7 of R1-08 (2026-12-10). The
rules P1 to P10 of the lead agent brief and the values of the test-case file are **proposals**. The
owner did not approve them. This plan is made to these proposals. The questions Q1 to Q6 of the
test-case file go to the owner in the pull request. If the owner changes an answer, the test-case
file names the test cases that change.

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). Only `packages/duplicates/src` has
  SQL for `duplicate_entry`, `candidate_link` and `duplicate_check_work`
  (`packages/repo-tests/src/duplicate-boundaries.test.ts`). No code line of `apps/api/src` has one
  of these 3 table names.
- No dynamic SQL from user input. All queries use parameters (spec §16). No `sql.raw`, `sql.lit`,
  `sql.id`, `sql.ref`, `sql.table`, `.unsafe(` or `console.log` in `packages/duplicates/src` and
  `apps/api/src/duplicate`.
- Each endpoint checks the login and the permission on the server (spec §16).
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Test data is synthetic. No connection to a legacy database.
- Repository text follows the repository style.

Limits of this item (lead agent decision):

- Change only: `apps/api/src/duplicate`, `packages/duplicates`, `packages/staff/src/catalogue.ts`
  and its tests, `packages/db/migrations/central/0011_candidate_unlink.sql`, tests, `README.md`,
  and the 2 lines of `packages/http/src/error.filter.ts` (see "Notes for the lead agent" 1).
- Do not change: `apps/console`, `apps/portal`, `apps/worker`, `.github/workflows/ci.yml`,
  `packages/config`, `apps/*/src/main.ts`, `apps/api/src/app.factory.ts`,
  `apps/api/src/app.module.ts`, `.env.example`, and the merged file
  `packages/db/migrations/central/0010_duplicate_check.sql`.

## Review Focus

The build plan Review Focus has 5 lines. No line names R1-50. So this plan copies no Review Focus
line. The related line 3 ("Someone changes data with direct SQL") is owned by R1-03; TC-R1-50-03
shows it again for the new columns.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | **Lock.** `unlinkEntry` takes `pg_catalog.pg_advisory_xact_lock(7267, 1)` as its first statement. All unlinks run one after the other (an unlink is a rare admin action). The keys `7262` to `7266` are in use (`packages/profile/src/masters/store.ts` lists them). The constant is `UNLINK_LOCK = [7267, 1] as const` in `packages/duplicates/src/store.ts`.                                                                                                                                                                                   |
| D2  | **Order in the transaction** (1 `withAudit`, `read committed`): the lock; `update candidate_link ... where entry_id = $1 and unlinked_at is null returning`; `update duplicate_entry ... where id = $1 and status = 'duplicate' returning`; `linkedAccountsOf(trx, accountA)`. The link is first, so a refused link update changes no entry row (TC-R1-50-28).                                                                                                                                                                                   |
| D3  | **No deadlock with a decision of R1-08.** `decideEntry` changes only a row with `status = 'open'`, and the link of that entry is not visible before the commit. An unlink at that time finds no link row and gives `not_linked`.                                                                                                                                                                                                                                                                                                                 |
| D4  | **The check of the body** is the pure function `checkUnlinkInput` in the new file `apps/api/src/duplicate/reason.ts`. `MAX_REASON` moves to this file; `duplicate.service.ts` keeps the export with `export { MAX_REASON } from './reason.js'`. The list of the codes is `UNLINK_REASON_CODES` of `@prb/duplicates` (the store owns the values of the column).                                                                                                                                                                                   |
| D5  | **No new index.** `candidate_link_account_b_idx` and `candidate_link_pair_key` serve the recursive read. The number of unlinked rows is small.                                                                                                                                                                                                                                                                                                                                                                                                   |
| D6  | **Time of the tests.** The test-case file has `T0` = `2026-12-10T10:00:00.000Z`. The world `apps/api/test/duplicate-world.ts` has `T0` = `2026-12-09T10:00:00.000Z`. The new file `apps/api/test/unlink-world.ts` has `T50 = Date.parse('2026-12-10T10:00:00.000Z')` and `at50(w, seconds)`, which calls `w.at((T50 - T0) / 1000 + seconds)`. Each API test of this item calls `at50(w, 0)` before it makes a candidate or a staff session. The store tests of `packages/duplicates` assert no fixed time text and keep the `T0` of their world. |
| D7  | **`C11`** is not in `CANDIDATES` of the 2 test worlds (a new key can change R1-08 tests that read all candidates). `unlink-world.ts` has `c11(w)`: `w.register({ name: 'ANANYA MONDAL', dateOfBirth: '2003-08-14', mobile: '9876500012' })`, then `w.saveFather(made, 'SUBRATA MONDAL')` with the answer `200`. TC-R1-50-33 says "with the R1-06 flow"; the integration test uses this seed, and TC-R1-50-40 uses the full flow.                                                                                                                 |
| D8  | **`@prb/db` cannot import `@prb/duplicates`.** So the parts "`lk(n)` is ..." of TC-R1-50-01 and TC-R1-50-03 are tests in `packages/duplicates/test/store.test.ts` with the names `TC-R1-50-01 (store)` and `TC-R1-50-03 (store)`. The other parts are in `packages/db/test/duplicate-check.test.ts`.                                                                                                                                                                                                                                             |
| D9  | **R1-08 tests that change** (same task as the cause): `TC-R1-08-01` (the run applies 2 files; `candidate_link` has 10 columns), `TC-R1-08-02` (the columns that `prb_app` can update), `TC-R1-08-50` (the route list has 4 routes).                                                                                                                                                                                                                                                                                                              |
| D10 | A link row whose entry does not have the status `duplicate` is a broken state. `unlinkEntry` throws `Error('duplicate_link_state_invalid')`. The transaction rolls back and the answer is `500`. No test case asks for this state.                                                                                                                                                                                                                                                                                                               |

## Notes for the lead agent

1. **`packages/http` is not in your list of areas.** `CodedHttpException` accepts only a code of
   the type `HttpErrorCode` (`packages/http/src/error.filter.ts`). The 2 new codes need 2 new
   lines there. Task 4 has this change. There is no other way without a type cast.
2. The migration task changes the expected lists of 10 existing test files (Task 1 names them).
3. The text of `0010_duplicate_check.sql` says "A link is never changed or removed". The file is
   merged and does not change. `0011` and the README give the new rule.
4. Task 6 can run in parallel with Task 5. Task 2 can run in parallel with Task 1 and Task 3.
   Task 3 needs Task 1. Task 5 needs Tasks 1 to 4.

## File structure

```
packages/db/migrations/central/0011_candidate_unlink.sql      new
packages/db/test/duplicate-check.test.ts                      change (TC-R1-50-01..03, TC-R1-08-01, -02)
packages/{audit,db,summary,test-world}/...                    change: lists of applied migrations (Task 1)
packages/staff/src/catalogue.ts                               change
packages/staff/test/catalogue.unit.test.ts                    change (TC-R1-50-04, -05)
packages/duplicates/src/store.ts, src/index.ts                change
packages/duplicates/test/store.test.ts                        change
packages/http/src/error.filter.ts                             change (2 codes)
apps/api/src/duplicate/reason.ts                              new
apps/api/src/duplicate/duplicate.dto.ts                       change (UnlinkDto)
apps/api/src/duplicate/duplicate.controller.ts                change (1 route)
apps/api/src/duplicate/duplicate.service.ts                   change (unlink)
apps/api/test/unlink-world.ts                                 new (test helpers)
apps/api/test/unlink-input.unit.test.ts                       new
apps/api/test/unlink-grant.test.ts                            new
apps/api/test/unlink-access.test.ts                           new
apps/api/test/unlink.test.ts                                  new
apps/api/test/unlink-body.test.ts                             new
apps/api/test/unlink-state.test.ts                            new
apps/api/test/unlink-links.test.ts                            new
apps/api/test/unlink-errors.test.ts                           new
apps/api/test/duplicate-access.test.ts                        change (TC-R1-08-50)
apps/api/test/e2e/duplicate-flows.e2e.test.ts                 change (TC-R1-50-40)
packages/repo-tests/src/unlink-docs.test.ts                   new
README.md                                                     change
```

## Commands

Each command runs with Node.js 24: put `PATH=/opt/node24/bin:$PATH` before it. Docker runs for
Testcontainers. Run a test file from the folder of its package:

```
cd /home/user/prb-portal/<package folder> && PATH=/opt/node24/bin:$PATH pnpm exec vitest run <file>
```

When an export of a package changes, build the workspace first:
`cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm build`.

---

## Task 1: The migration `0011_candidate_unlink`

**Files:**

- Create: `packages/db/migrations/central/0011_candidate_unlink.sql`
- Modify: `packages/db/test/duplicate-check.test.ts`
- Modify (the line `'0010_duplicate_check',` in a list of applied migrations: add the line
  `'0011_candidate_unlink',` after it): `packages/audit/test/anchor-migration.test.ts` (lines 119
  and 135), `packages/db/test/audit-default-rights.test.ts` (144),
  `packages/db/test/audit-redaction.test.ts` (318), `packages/db/test/candidate-account.test.ts`
  (134), `packages/db/test/delete-guard-runner.test.ts` (333),
  `packages/db/test/notification-log.test.ts` (244), `packages/db/test/staff-account.test.ts`
  (199), `packages/db/test/summary-migrate.test.ts` (104, and 1 more `r.name !==` line after 167),
  `packages/summary/test/rebuild.test.ts` (1396), `packages/test-world/src/support.test.ts` (96).
  Find them again with `grep -rn "'0010_duplicate_check'" packages --include=*.ts`.

**Interfaces:** No TypeScript interface. The SQL of the file:

```sql
-- R1-50: the unlink of a wrong link (R1-08 owner answer Q7; design §7, §14, §16). A link row is
-- kept for the history. The 4 columns are null while the link is active.
alter table candidate_link
  add column unlinked_at        timestamptz,
  add column unlinked_by        uuid,
  add column unlink_reason_code text,
  add column unlink_reason      text,
  add constraint candidate_link_unlinked_by_fkey foreign key (unlinked_by)
    references staff_account (id),
  add constraint candidate_link_unlink_check check (
    num_nonnulls(unlinked_at, unlinked_by, unlink_reason_code, unlink_reason) in (0, 4)),
  add constraint candidate_link_unlink_code_check check (
    unlink_reason_code is null or unlink_reason_code in
      ('different_person', 'wrong_decision', 'data_entry_error', 'other')),
  add constraint candidate_link_unlink_reason_check check (
    unlink_reason is null or char_length(unlink_reason) between 1 and 1000);

-- prb_app can set only the 4 unlink columns. Still no DELETE, and no change of the pair, the
-- entry, linked_at or linked_by.
grant update (unlinked_at, unlinked_by, unlink_reason_code, unlink_reason)
  on candidate_link to prb_app;
```

- [ ] **Step 1: Write the failing tests.** In `packages/db/test/duplicate-check.test.ts`:
  - Give `filesBefore` a parameter: `filesBefore(migration: string = MIGRATION)`.
  - Add `const UNLINK_MIGRATION = '0011_candidate_unlink';` and
    `const UNLINK_COLUMNS = ['unlinked_at', 'unlinked_by', 'unlink_reason_code', 'unlink_reason'];`.
  - Add to `COLUMNS.candidate_link`, after `linked_by`: `['unlinked_at', 'timestamp with time zone', true]`,
    `['unlinked_by', 'uuid', true]`, `['unlink_reason_code', 'text', true]`, `['unlink_reason', 'text', true]`.
  - Change `TC-R1-08-01`: `first.lines` contains `'central: applied 2'`, `` `  ${MIGRATION}` `` and
    `` `  ${UNLINK_MIGRATION}` ``.
  - Change `TC-R1-08-02`: replace the line `expect(await table('candidate_link', 'UPDATE'), ...)`
    with a loop over `COLUMNS.candidate_link` with
    `has_column_privilege('public.candidate_link', $1, 'UPDATE')`; the columns with `true` are
    exactly `UNLINK_COLUMNS`.
  - Add a helper `insertLink(ua, ub, entryId, staffId, id = randomUUID())` (as `prb_migrator`, with
    `asMigrator`) and a new `describe('R1-50 the unlink columns of candidate_link', ...)` with:
  - `it('TC-R1-50-01 the migration adds 4 nullable columns, keeps a link of before active, and a second run applies nothing')`:
    `world.stateR()`; `migrateCentral` with `testFolder('central', {}, undefined, { only: await filesBefore(UNLINK_MIGRATION) })`;
    seed `C1`, `C2`, `SA1`, the entry `e12` with the status `duplicate` and its link. Then
    `runCli(['migrate'], env, first)` is `0`, and `first.lines` contains `'central: applied 1'` and
    `` `  ${UNLINK_MIGRATION}` ``. The columns of `candidate_link` are `COLUMNS.candidate_link`.
    The link row has the 4 columns `null`. The second `runCli` is `0` with `'central: applied 0'`.
    `select table_name, problem from audit_trigger_problems()` gives `[]`.
  - `it('TC-R1-50-02 prb_app can update only the 4 unlink columns of a link')`: `world.stateC()`,
    seed the linked pair. As `prb_app`: `has_column_privilege(..., 'UPDATE')` is `true` only for
    `UNLINK_COLUMNS` and `false` for `id`, `account_a`, `account_b`, `entry_id`, `linked_at`,
    `linked_by`; `has_table_privilege('public.candidate_link', 'DELETE')` and `'TRUNCATE'` are
    `false`; the columns of `duplicate_entry` that it can update are
    `['status', 'decided_at', 'decided_by', 'decision_reason']`. Each statement with
    `refusal(inTestActor(app, ...))` has the code `'42501'`: (a) `delete from candidate_link`;
    (b) `truncate candidate_link`; (c) `update candidate_link set account_a = account_b`;
    (d) `update candidate_link set entry_id = <new uuid>`; (e) `update candidate_link set linked_by = null`;
    (f) `update candidate_link set linked_at = now()`. As the admin:
    `has_table_privilege('prb_read', 'public.candidate_link', 'SELECT')` is `true`; `'INSERT'`,
    `'UPDATE'`, `'DELETE'`, `'TRUNCATE'` are `false`;
    `has_any_column_privilege('prb_read', 'public.candidate_link', 'UPDATE')` is `false`; the owner
    of `candidate_link` is not `prb_app`. The link row (all 10 columns) is equal to the row of
    before.
  - `it('TC-R1-50-03 the database refuses a part of an unlink, a bad code and a bad reason, and a change with SQL is in the audit log')`:
    `world.stateC()`, seed 3 accounts, `SA1`, the links of `e(1,2)` and `e(2,10)`; `lid` is the ID
    of the link of `e(1,2)`. As `prb_migrator` update the row `lid`: (a) only
    `unlinked_at = now()`; (b) 3 columns, no `unlink_reason`; (c) all 4 with the code `'merge'`;
    (d) all 4 with the reason `''`; (e) all 4 with a reason of 1001 times `a`: each code is
    `'23514'`. (f) all 4 with `unlinked_by` a random UUID: `'23503'`. (g) all 4 with `SA1`,
    `'other'`, `'sql'`: no error. `changesOf('candidate_link')` has exactly 1 row with the
    operation `UPDATE`: `db_user` is `'prb_migrator'`, `old_row` has the 4 columns `null`,
    `new_row` matches `{ unlinked_by: sa1, unlink_reason_code: 'other', unlink_reason: 'sql' }`.
    `chainProblems()` is `{ audit_event: 0, audit_change: 0 }`.
  - Add the line `'0011_candidate_unlink',` to the 10 other test files of "Files".
- [ ] **Step 2: Run and see the failure.**
      `cd /home/user/prb-portal/packages/db && PATH=/opt/node24/bin:$PATH pnpm exec vitest run test/duplicate-check.test.ts`.
      Expected: `TC-R1-50-01` fails (`'central: applied 1'` is not in the lines: the run applies 0),
      `TC-R1-50-02` and `TC-R1-50-03` fail (the column `unlinked_at` does not exist, SQLSTATE `42703`),
      `TC-R1-08-01` and `TC-R1-08-02` fail.
- [ ] **Step 3: Commit.** `test(red): TC-R1-50-01, TC-R1-50-02, TC-R1-50-03`
- [ ] **Step 4: Write the migration file** with the SQL of "Interfaces". Do not change `0010`.
- [ ] **Step 5: Run all tests of the 4 packages.**
      `cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm build`, then in each of
      `packages/db`, `packages/audit`, `packages/summary`, `packages/test-world`:
      `PATH=/opt/node24/bin:$PATH pnpm exec vitest run`. Expected: all pass. If a test fails because
      of a list or a count of migrations that "Files" does not name, add `0011_candidate_unlink` there.
- [ ] **Step 6: Commit.** `feat(db): the unlink columns of candidate_link (0011)`

**Item gate addition (lead agent, 2026-12-10).** A nit of the security reviewer: the column right
of `prb_app` let it clear or change a set unlink. The new test case TC-R1-50-41 (in
`packages/db/test/duplicate-check.test.ts`) and the trigger `candidate_link_unlink_once` of
`0011_candidate_unlink.sql` (before update of the 4 unlink columns: refuse each change of a set
unlink with `23514`) close it. TC-R1-08-01 and TC-R1-03-21 list the new trigger.

## Task 2: The permission `duplicate.unlink`

**Files:**

- Modify: `packages/staff/src/catalogue.ts`
- Modify: `packages/staff/test/catalogue.unit.test.ts`
- Create: `apps/api/test/unlink-grant.test.ts`

**Interfaces:**

```ts
// in PERMISSIONS, after 'duplicate.check':
// R1-50: the unlink of a wrong link. Built-in for prb_admin; a prb_user cannot get it.
'duplicate.unlink': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },

export const PRB_ADMIN_PERMISSIONS: readonly PermissionCode[] = [
  'dashboard.read',
  'results.confirm',
  'audit.read',
  'duplicate.unlink',
];
```

`allows` and `checkGrant` do not change.

- [ ] **Step 1: Write the failing tests.**
  - `packages/staff/test/catalogue.unit.test.ts`, with `ALL = { kind: 'all' }` and the helper
    `grant` of the file:
    - `it('TC-R1-50-04 duplicate.unlink is for super_admin and built-in for prb_admin')`:
      `PERMISSIONS['duplicate.unlink']` is strictly `{ scopes: ['all'], roles: ['super_admin', 'prb_admin'] }`;
      `PRB_ADMIN_PERMISSIONS` is strictly `['dashboard.read', 'results.confirm', 'audit.read', 'duplicate.unlink']`;
      `allows(role, grants, 'duplicate.unlink', ALL)`: (a) `super_admin`, `[]`: `true`;
      (b) `prb_admin`, `[]`: `true`; (c) `prb_user`, an active grant `duplicate.unlink` with no
      drive: `false`; (d) `prb_user`, an active grant `duplicate.check` with no drive: `false`;
      (e) `vle_operator`, `[]`: `false`; (f) `allows('prb_admin', [], 'duplicate.check', ALL)`:
      `false`. Change no existing test of the file.
    - `it('TC-R1-50-05 no role can get a grant of duplicate.unlink')`: `checkGrant` with the code
      `duplicate.unlink`: (a) `prb_user`, no drive: `'permission_not_allowed'`; (b) `prb_user`,
      drive `kpsi26`: `'permission_not_allowed'`; (c) `vle_operator`, no drive:
      `'permission_not_allowed'`; (d) `prb_admin`, no drive: `'role_takes_no_grants'`;
      (e) `super_admin`, no drive: `'role_takes_no_grants'`.
  - `apps/api/test/unlink-grant.test.ts` (the pattern of `apps/api/test/duplicate-grant.test.ts`,
    world `useStaffWorld`):
    `it('TC-R1-50-06 a super admin cannot give duplicate.unlink to a staff account')`: `SA1` logged
    in, a `prb_user` account and `PA1`. (a) `POST ${STAFF}/<prb_user id>/permissions` with
    `{ code: 'duplicate.unlink', reason: 'Unlink work' }`: `expectError(res, 422, 'permission_not_allowed')`;
    (b) the same with `driveCode: D1`: `422` `permission_not_allowed`; (c) the route of `PA1`:
    `422` `role_takes_no_grants`. `grantRows` of the 2 accounts has length 0.
    `w.auditEvents('staff.permission_grant')` has length 0.
- [ ] **Step 2: Run and see the failure.** In `packages/staff`:
      `pnpm exec vitest run test/catalogue.unit.test.ts`. Expected: `TC-R1-50-04` fails
      (`PERMISSIONS['duplicate.unlink']` is `undefined`), `TC-R1-50-05` fails (`'unknown_permission'`).
      In `apps/api`: `pnpm exec vitest run test/unlink-grant.test.ts`. Expected: (a) gives
      `unknown_permission`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-50-04, TC-R1-50-05, TC-R1-50-06`
- [ ] **Step 4: Change the catalogue** as in "Interfaces".
- [ ] **Step 5: Build and run.** `pnpm build` at the root. Then `pnpm exec vitest run` in
      `packages/staff`, and `pnpm exec vitest run test/unlink-grant.test.ts test/duplicate-grant.test.ts`
      in `apps/api`. Expected: all pass, with no change of an R1-07 or R1-08 test.
- [ ] **Step 6: Commit.** `feat(staff): the permission duplicate.unlink`

## Task 3: The store: active links and `unlinkEntry`

**Files:**

- Modify: `packages/duplicates/src/store.ts`, `packages/duplicates/src/index.ts`
- Modify: `packages/duplicates/test/store.test.ts`

**Interfaces** (all in `store.ts`, exported from `index.ts`):

```ts
// The advisory lock of an unlink: all unlinks run one after the other. The keys 7262 to 7266 are
// in use.
export const UNLINK_LOCK = [7267, 1] as const;

export const UNLINK_REASON_CODES = [
  'different_person',
  'wrong_decision',
  'data_entry_error',
  'other',
] as const;
export type UnlinkReasonCode = (typeof UNLINK_REASON_CODES)[number];

export interface UnlinkResult {
  entry: DuplicateEntry; // the entry after the change (status not_duplicate)
  stillLinked: boolean; // the 2 accounts are linked through other active links
}

// Call it inside withAudit (read committed). 'not_found': no entry with the ID. 'not_linked': the
// entry has no active link (status open or not_duplicate, or its link is unlinked already).
export async function unlinkEntry(
  trx: Transaction<unknown>,
  input: {
    id: string;
    unlinkedBy: string;
    reasonCode: UnlinkReasonCode;
    reason: string;
    now: Date;
  },
): Promise<UnlinkResult | 'not_found' | 'not_linked'>;
```

The statements of `unlinkEntry`, in this order (each with the `sql` tag and parameters; each write
inside `write(...)`):

1. `if (!UUID_PATTERN.test(input.id)) return 'not_found';`
2. `select pg_catalog.pg_advisory_xact_lock(${UNLINK_LOCK[0]}::int4, ${UNLINK_LOCK[1]}::int4)`
3. `update public.candidate_link set unlinked_at = ${now}, unlinked_by = ${unlinkedBy}::uuid, unlink_reason_code = ${reasonCode}, unlink_reason = ${reason} where entry_id = ${id}::uuid and unlinked_at is null returning account_a::text as account_a, account_b::text as account_b`
4. No row: `select 1 as found from public.duplicate_entry where id = ${id}::uuid`; no row gives
   `'not_found'`, else `'not_linked'`.
5. `update public.duplicate_entry set status = 'not_duplicate', decided_at = ${now}, decided_by = ${unlinkedBy}::uuid, decision_reason = ${reason} where id = ${id}::uuid and status = 'duplicate' returning ${ENTRY_COLUMNS}`.
   No row: `throw new Error('duplicate_link_state_invalid')` (D10).
6. `stillLinked = (await linkedAccountsOf(trx, account_a)).includes(account_b)`.

`linkedAccountsOf` keeps its signature. Its join becomes
`join public.candidate_link l on (l.account_a = k.id or l.account_b = k.id) and l.unlinked_at is null`.
Change the comment of the function: "... through other active links (`unlinked_at` is null)".

- [ ] **Step 1: Write the failing tests** in `packages/duplicates/test/store.test.ts`. Use
      `seedEntry`, `confirm`, `seedCandidate`, `seedStaff`, `adminRows`, `maxChangeId` and
      `changesAfter` of the file. Use the candidates `C1`, `C2`, `C10`, `C5` (a store test needs no
      match). Add 2 helpers: `unlink(entryId, staff, now, reasonCode = 'different_person', reason = U1)`
      (1 `withAudit` with `SYSTEM_CONTEXT` and `{ isolationLevel: 'read committed' }`), and
      `sqlUnlink(entryId, staff)` (as the superuser with the test actor: sets the 4 columns with the
      code `other` and the reason `sql`). `U1` is
      `'Different persons: the photos and the signatures differ'`.
  - `it('TC-R1-50-01 (store) a link with the 4 unlink columns null is active')`: `a`-`b`
    confirmed; `linkedAccountsOf(world.db, a)` is strictly `[b]`.
  - `it('TC-R1-50-03 (store) linkedAccountsOf does not follow a link that SQL unlinked')`: `a`-`b`
    and `b`-`c` confirmed; `sqlUnlink` of the entry `{a, b}`; `linkedAccountsOf(a)` is `[]`,
    `linkedAccountsOf(b)` is `[c]`.
  - `it('TC-R1-50-11 (store) unlinkEntry sets the 4 columns of the link and the decision of the entry')`:
    `a`-`b` confirmed by `staff` at `at(600)`; a second staff ID is not necessary. `unlink` at
    `at(900)` gives `{ entry, stillLinked: false }` with `entry` matching
    `{ id, status: 'not_duplicate', decidedAt: at(900), decidedBy: staff, decisionReason: U1 }`.
    The link row (read with `adminRows`) has `unlinked_at` `at(900)`, `unlinked_by` `staff`,
    `unlink_reason_code` `'different_person'`, `unlink_reason` `U1`, and `linked_at` `at(600)`.
    `changesAfter` gives exactly `[['candidate_link', 'UPDATE'], ['duplicate_entry', 'UPDATE']]`.
    `linkedAccountsOf(a)` and `linkedAccountsOf(b)` are `[]`.
  - `it('TC-R1-50-25 (store) unlinkEntry gives not_found and not_linked, and changes nothing then')`:
    a random UUID and `'abc'` give `'not_found'`; an open entry gives `'not_linked'`; an entry
    with the decision `not_duplicate` gives `'not_linked'`; a second `unlink` of an unlinked entry
    gives `'not_linked'`, and `findEntry` and the link row are equal to the values of before.
  - `it('TC-R1-50-29 (store) a chain: the unlink of 1 link splits the group')`: `a`-`b`, `b`-`c`;
    `unlink` of `{a, b}`: `stillLinked` `false`, `lk(a)` `[]`, `lk(b)` `[c]`, `lk(c)` `[b]`.
  - `it('TC-R1-50-30 (store) a triangle: stillLinked is true, then false')`: `a`-`b`, `b`-`c`,
    `a`-`c`; `unlink` of `{a, b}`: `stillLinked` `true`, `lk(a)` is `[b, c].sort()`; `unlink` of
    `{b, c}`: `stillLinked` `false`, `lk(a)` `[c]`, `lk(c)` `[a]`, `lk(b)` `[]`.
  - `it('TC-R1-50-27 (store) 2 unlinks of 1 triangle at the same time run one after the other')`:
    10 rounds; call `resetDuplicatesWorld(world)` at the start of each round, seed `C1`, `C2`,
    `C10` and the 3 confirmed links, then `Promise.all` of the 2 `unlink` calls: exactly 1 result
    has `stillLinked` `true`.
  - `it('TC-R1-50-03 (store, error) a refused unlink write gives DuplicateStoreError with no value')`:
    `unlinkEntry` with `reason: ''` on a confirmed entry rejects with
    `{ name: 'DuplicateStoreError', message: 'duplicate_write_refused', constraint: 'candidate_link_unlink_reason_check' }`,
    and the link row has the 4 columns `null` after it.
  - Check that `UNLINK_REASON_CODES` is strictly
    `['different_person', 'wrong_decision', 'data_entry_error', 'other']` and `UNLINK_LOCK` is
    strictly `[7267, 1]` (in the test `TC-R1-50-11 (store)`).
- [ ] **Step 2: Run and see the failure.** In `packages/duplicates`:
      `pnpm exec vitest run test/store.test.ts`. Expected: the file fails, because `unlinkEntry`,
      `UNLINK_REASON_CODES` and `UNLINK_LOCK` are not exports of `../src/index.js`. To see the failure
      of `TC-R1-50-03 (store)` alone, run it with only the `sqlUnlink` helper: `linkedAccountsOf(a)` is
      `[b]`, not `[]`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-50-01, TC-R1-50-03, TC-R1-50-11, TC-R1-50-25, TC-R1-50-27, TC-R1-50-29, TC-R1-50-30 (store)`
- [ ] **Step 4: Write the code** of "Interfaces". Add `UNLINK_LOCK`, `UNLINK_REASON_CODES`,
      `unlinkEntry` and the types `UnlinkReasonCode`, `UnlinkResult` to `index.ts`. Change the first
      comment of `store.ts`: a link row gets only the 4 unlink columns after its insert.
- [ ] **Step 5: Run all tests of the package and the boundary test.** In `packages/duplicates`:
      `pnpm exec vitest run`. In `packages/repo-tests`:
      `pnpm exec vitest run src/duplicate-boundaries.test.ts`. Expected: all pass (the R1-08 tests of
      `linkedAccountsOf` do not change).
- [ ] **Step 6: Commit.** `feat(duplicates): unlinkEntry, and linkedAccountsOf follows only active links`

## Task 4: The check of the unlink body, the DTO and the error codes

**Files:**

- Create: `apps/api/src/duplicate/reason.ts`
- Modify: `apps/api/src/duplicate/duplicate.dto.ts`, `apps/api/src/duplicate/duplicate.service.ts`
  (only the move of `MAX_REASON`), `packages/http/src/error.filter.ts`
- Create: `apps/api/test/unlink-input.unit.test.ts`

**Interfaces:**

```ts
// apps/api/src/duplicate/reason.ts
import { UNLINK_REASON_CODES } from '@prb/duplicates';

// The longest reason of a decision or of an unlink, in code points.
export const MAX_REASON = 1000;

export type UnlinkInputError = 'reason_code_invalid' | 'reason_required' | 'reason_too_long';

// The first error in this order, or null: the code is not 1 of UNLINK_REASON_CODES (exact
// compare; missing, null and '' too); the reason is missing, null, '' or only white space; the
// reason has more than MAX_REASON code points.
export function checkUnlinkInput(input: {
  reasonCode?: string | null | undefined;
  reason?: string | null | undefined;
}): UnlinkInputError | null;
```

The code check is `typeof code === 'string' && (UNLINK_REASON_CODES as readonly string[]).includes(code)`
(no object key lookup: `toString` and `__proto__` are not codes). The white space check is
`reason.trim() === ''`. The length is `Array.from(reason).length`.

```ts
// apps/api/src/duplicate/duplicate.dto.ts
// The body of an unlink. The service checks the values (422); here only the type and an upper
// limit of the size of each text.
export class UnlinkDto {
  @IsOptional()
  @IsString()
  @Matches(/^[\s\S]{0,4000}$/u)
  reasonCode?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}
```

```ts
// packages/http/src/error.filter.ts, in HttpErrorCode after 'reason_too_long':
  // The codes of the unlink (R1-50).
  | 'duplicate_not_linked' // 409: the entry has no active link
  | 'reason_code_invalid' // 422: the reason code is not in the list
```

`duplicate.service.ts`: remove the constant `MAX_REASON`, add
`import { MAX_REASON } from './reason.js';` and `export { MAX_REASON } from './reason.js';`.

- [ ] **Step 1: Write the failing test** `apps/api/test/unlink-input.unit.test.ts`:
      `it('TC-R1-50-20 checkUnlinkInput gives the first error of the body')`, with `U1` and
      `KI = 'কি'`: (a) `{ reasonCode: 'different_person', reason: U1 }`: `null`;
      (b) `{ reasonCode: 'x', reason: '' }`: `'reason_code_invalid'`;
      (c) `{ reasonCode: 'other', reason: '  ' }`: `'reason_required'`;
      (d) `{ reasonCode: 'other', reason: KI.repeat(499) + 'ক' }` (999 code points): `null`;
      (e) `{ reasonCode: 'other', reason: KI.repeat(500) }`: `null`;
      (f) `{ reasonCode: 'other', reason: 'a'.repeat(1001) }`: `'reason_too_long'`;
      (g) `{ reasonCode: 'toString', reason: U1 }`: `'reason_code_invalid'`;
      (h) `{ reasonCode: '__proto__', reason: U1 }`: `'reason_code_invalid'`. Also: `{}` gives
      `'reason_code_invalid'`; `{ reasonCode: 'other' }`, `{ reasonCode: 'other', reason: null }` and
      `{ reasonCode: 'other', reason: ' ' }` give `'reason_required'`;
      `{ reasonCode: 'other', reason: '😀'.repeat(1000) }` gives `null`. `UNLINK_REASON_CODES` (from
      `@prb/duplicates`) is strictly `['different_person', 'wrong_decision', 'data_entry_error', 'other']`,
      and `MAX_REASON` is `1000`.
- [ ] **Step 2: Run and see the failure.** In `apps/api`:
      `pnpm exec vitest run test/unlink-input.unit.test.ts`. Expected: the import of
      `../src/duplicate/reason.js` fails (no such file).
- [ ] **Step 3: Commit.** `test(red): TC-R1-50-20`
- [ ] **Step 4: Write the code** of "Interfaces".
- [ ] **Step 5: Build and run.** `pnpm build` at the root. In `apps/api`:
      `pnpm exec vitest run test/unlink-input.unit.test.ts test/duplicate-decision.test.ts`. Expected:
      all pass.
- [ ] **Step 6: Commit.** `feat(api): the check of the unlink body and its error codes`

## Task 5: The route `POST /admin/v1/duplicates/:id/unlink`

**Files:**

- Modify: `apps/api/src/duplicate/duplicate.controller.ts`,
  `apps/api/src/duplicate/duplicate.service.ts`
- Create: `apps/api/test/unlink-world.ts` and the 6 test files of the steps
- Modify: `apps/api/test/duplicate-access.test.ts` (TC-R1-08-50),
  `apps/api/test/e2e/duplicate-flows.e2e.test.ts` (TC-R1-50-40)

**Interfaces:**

```ts
// duplicate.service.ts
export interface UnlinkAnswer {
  id: string;
  status: 'not_duplicate';
  unlinkedAt: string; // ISO 8601
  stillLinked: boolean;
}

// 422 reason_code_invalid, 422 reason_required, 422 reason_too_long, 404 duplicate_not_found,
// 409 duplicate_not_linked. The link, the entry and the audit event are 1 transaction.
unlink(
  call: DuplicateCall,
  pathId: string,
  input: { reasonCode?: string | null | undefined; reason?: string | null | undefined },
): Promise<UnlinkAnswer>;
```

The body of `unlink`, inside `this.guarded(call, ...)`, with `const id = storedIdOf(pathId)`:

1. `const refusal = checkUnlinkInput(input); if (refusal !== null) throw new CodedHttpException(422, refusal);`
2. `const at = this.runtime.now();`
3. `call.auditOf({ action: 'duplicate.unlink', objectType: DUPLICATE_ENTRY_OBJECT_TYPE, objectId: id, oldValue: { status: 'duplicate', linked: true }, newValue: { status: 'not_duplicate', linked: false, reasonCode }, reason, reasonRequired: true })`
4. `withAudit(this.runtime.db, context, async (trx) => { ... }, { isolationLevel: 'read committed' })`
   with `unlinkEntry(trx, { id, unlinkedBy: call.actor.id, reasonCode, reason, now: at })`.
   `'not_found'`: `throw duplicateNotFound()`. `'not_linked'`:
   `throw new CodedHttpException(409, 'duplicate_not_linked')`. Else return `result.stillLinked`.
5. `this.logger.info({ event: 'duplicate_unlinked', entryId: id, reasonCode, actorId: call.actor.id, requestId: call.requestId }, 'duplicate unlinked');`
6. `return { id, status: 'not_duplicate', unlinkedAt: at.toISOString(), stillLinked };`

No account ID, no reason text and no name is in the answer or in the log line.

```ts
// duplicate.controller.ts
@RequirePermission('duplicate.unlink', { kind: 'all' })
@Post(':id/unlink')
@HttpCode(200)
unlink(
  @Param('id', new ParseUUIDPipe()) id: string,
  @Body() body: UnlinkDto,
  @Req() req: Request,
): Promise<UnlinkAnswer> {
  return this.duplicates.unlink(callOf(req), id, { reasonCode: body.reasonCode, reason: body.reason });
}
```

Change the first comment of the controller: the unlink route needs `duplicate.unlink`.

**Test helpers** in `apps/api/test/unlink-world.ts` (they use `useDuplicateWorld`, `dd`, `dg`,
`dl`, `loggedIn`, `T0`, `R1`, `DUPLICATES` of `./duplicate-world.js`):

```ts
export const T50 = Date.parse('2026-12-10T10:00:00.000Z');
export const U1 = 'Different persons: the photos and the signatures differ';
export const UL1 = { reasonCode: 'different_person', reason: U1 };
export const iso50 = (seconds: number): string => new Date(T50 + seconds * 1000).toISOString();
export function at50(w: DuplicateWorld, seconds: number): void;
// UB(e, body): POST /admin/v1/duplicates/<id>/unlink
export function ub(
  m: StaffApiApp,
  id: string,
  body: unknown,
  options?: SendOptions,
): Promise<request.Response>;
export function c11(w: DuplicateWorld): Promise<Candidate>; // D7
// All 10 columns of each link, order by linked_at, id.
export function linkRows(w: DuplicateWorld): Promise<Row[]>;
export function lk(w: DuplicateWorld, c: Candidate): Promise<string[]>; // linkedAccountsOf(w.w8Db(), id)
// "Cx-Cy linked": PU4 sends DD(e, { decision: 'duplicate', reason: R1 }) and gets 200. Gives the entry ID.
export function link(
  w: DuplicateWorld,
  m: StaffApiApp,
  pu4Cookie: string,
  x: Candidate,
  y: Candidate,
): Promise<string>;
// "e is unchanged": w.entries(), linkRows(w) and w.auditCounts() are strictly equal before and after fn.
export function expectUnchanged(w: DuplicateWorld, fn: () => Promise<void>): Promise<void>;
export function unlinkEvents(w: DuplicateWorld, entryId?: string): Promise<Row[]>; // w.auditEvents('duplicate.unlink')
```

Rules for each test of this task: call `at50(w, 0)` first (D6). Make the candidates, call
`w.settle()`, and read the entry IDs with `w.entryOf`. Log a staff member in after the last change
of the clock of the Given when that is possible. A test with 20 rounds uses `w.register` with new
mobile numbers and `w.seedEntry(x, y, { status: 'duplicate', decidedBy: pu4.seeded })`, as
`TC-R1-08-65` of `apps/api/test/duplicate-decision.test.ts`.

- [ ] **Step 1: Write the failing tests of the access** in `apps/api/test/unlink-access.test.ts`
      (the patterns of `apps/api/test/duplicate-access.test.ts`; copy its helper `storeSession`).
  - `it('TC-R1-50-07 the unlink route declares the permission duplicate.unlink')`: the routes of
    `StaffRouteCheck` that start with `DUPLICATES` are the 3 routes of R1-08 and
    `POST /admin/v1/duplicates/:id/unlink`. The `access` of the unlink route is strictly
    `[{ kind: 'permission', code: 'duplicate.unlink', scope: { kind: 'all' } }]`. The `access` of
    each of the 3 other routes is strictly
    `[{ kind: 'permission', code: 'duplicate.check', scope: { kind: 'all' } }]`.
    Also change `TC-R1-08-50` of `duplicate-access.test.ts`: it reads only the routes whose path
    does not end with `/unlink`.
  - `it('TC-R1-50-08 an unlink with no staff session gives 401')`: `C1`-`C2` linked; step 1 of the
    login of `PA1` gives the pending token (as `TC-R1-08-44`). Inside `expectUnchanged`:
    `ub(m, e12, UL1)` (a) with no cookie; (b) `${STAFF_COOKIE}=abc`; (c) the pending cookie;
    (d) the pending token in `STAFF_COOKIE`; (e) the cookie `K1` of `C1`: each has the status `401`
    and the body strictly `{ error: 'unauthorized', requestId: <header x-request-id> }`.
    (f) `POST ${DUPLICATES}/${e12}/unlink` to the candidate group (`w.c()`) with `K1` and `UL1`:
    `404`. No answer text has the name or the registration number of `C1` or `C2`.
  - `it('TC-R1-50-09 a caller without the permission gets 403')`: `C1`-`C2` linked; `PU4`, `PU1`
    and `PU5` logged in; the session of `VO1` from `storeSession`. Inside `expectUnchanged`: each
    of the 3 PRB users gets the status `403` with the body strictly
    `{ error: 'forbidden', requestId }`, and the text does not contain `duplicate.unlink`; `VO1`
    gets `401`. After it `lk(w, c1)` is strictly `[u2]`.
  - `it('TC-R1-50-10 a PRB admin and a super admin can unlink')`: `C1`-`C2` and `C1`-`C10` linked.
    `PA1` has 0 rows in `staff_permission_grant`. `PA1` sends `ub(e12, UL1)`; `SA1` sends
    `ub(e110, { reasonCode: 'wrong_decision', reason: U1 })`. Both give `200` with `status`
    `'not_duplicate'`. The link of `e12` has `unlinked_by` the ID of `PA1`. The link of `e110` has
    `unlinked_by` the ID of `SA1` and `unlink_reason_code` `'wrong_decision'`.
    `unlinkEvents(w)` has 2 rows: `expectActor` with `PA1` (`actor_role` `'prb_admin'`) and with
    `SA1` (`actor_role` `'super_admin'`).
  - `it('TC-R1-50-12 the Origin rule, the media type and the first password of an unlink')`:
    `C1`-`C2` linked, `PA1` logged in. Inside `expectUnchanged`: (a)
    `origin: 'https://evil.example.test'`: `403`; (b) `origin: null`: `403`; (c) the JSON text
    with `Content-Type: text/plain`: `expectError(res, 415, 'unsupported_media_type')`; then set
    `password_must_change = true` for `PA1` with `w.pg.guardOff` (no trigger runs), and (d) the
    same session: `expectError(res, 403, 'password_change_required')`.
- [ ] **Step 2: Write the failing tests of the normal case** in `apps/api/test/unlink.test.ts`.
  - `it('TC-R1-50-11 an unlink keeps the link row and sets the entry to not_duplicate')`: `C1`-`C2`
    linked at `at50(w, 600)` with `link`. Keep the rows of `candidate_account` and
    `candidate_profile` (helper `personRows` of `duplicate-decision.test.ts`), the link row and
    the entry row. `PA1` logs in at `at50(w, 900)`. `ub(m, e12, UL1)`: status `200`, body strictly
    `{ id: e12, status: 'not_duplicate', unlinkedAt: '2026-12-10T10:15:00.000Z', stillLinked: false }`.
    The answer text has no `u1`, `u2`, mobile number, e-mail address or name
    (`w.expectNoPersonalData(res.text)`). The link row: `unlinked_at` is `iso50(900)`,
    `unlinked_by` the ID of `PA1`, `unlink_reason_code` `'different_person'`, `unlink_reason`
    `U1`; `id`, `account_a`, `account_b`, `entry_id`, `linked_at` (`iso50(600)`) and `linked_by`
    (`PU4`) are equal to the kept row. The entry: `status` `'not_duplicate'`, `decided_at`
    `iso50(900)`, `decided_by` the ID of `PA1`, `decision_reason` `U1`; `account_a`, `account_b`,
    `score`, `match_fields`, `detected_at` are equal to the kept row. `linkRows` has length 1 and
    `w.entries()` has length 1. `lk(c1)` and `lk(c2)` are `[]`. `personRows` is strictly equal to
    the kept rows. The login of `C1` and of `C2` (`POST SESSION` with the mobile and
    `CANDIDATE_PASSWORD`) gives `200`.
  - `it('TC-R1-50-13 an unlink writes 1 audit event and 2 audit changes')`: read
    `w.auditCounts()`; `ub(e12, UL1)` by `PA1`. The counts change by exactly 1 event and 2
    changes. The event: `expectActor(event, pa1.account, IPA, res)`, and it matches
    `{ action: 'duplicate.unlink', object_type: 'duplicate_entry', object_id: e12, old_value: { status: 'duplicate', linked: true }, new_value: { status: 'not_duplicate', linked: false, reasonCode: 'different_person' }, reason: U1 }`.
    The rows of `audit_change` with the `txid` of the event (`table_name`, `operation`, `old_row`,
    `new_row`, order by `id`) are 2: `['candidate_link', 'UPDATE']` (old: the 4 unlink columns
    `null`; new: `unlinked_by` `PA1`, `unlink_reason_code` `'different_person'`, `unlink_reason`
    `U1`), then `['duplicate_entry', 'UPDATE']` (old: `status` `'duplicate'`, `decided_by` `PU4`,
    `decision_reason` `R1`; new: `status` `'not_duplicate'`, `decided_by` `PA1`,
    `decision_reason` `U1`). No row has the operation `INSERT` or `DELETE`. The number of
    `w.auditChanges('candidate_account')` and of `w.auditChanges('candidate_profile')` does not
    change. `checkAuditChain` of `audit_event` and `audit_change` after `w.pg.link()` has the
    status `'ok'`.
  - `it('TC-R1-50-14 the audit log keeps the first decision and the unlink, in this order')`: the
    same Given and When as TC-R1-50-13 (the confirm is a real `dd` of `PU4` at `at50(w, 600)`).
    The `audit_event` rows with `object_id = e12` and an action in `duplicate.decide`,
    `duplicate.unlink`, order by `id`, are: `duplicate.decide` (actor `PU4`, `new_value`
    `{ status: 'duplicate' }`, `reason` `R1`), then `duplicate.unlink` (actor `PA1`, `reason`
    `U1`). The link row has `linked_by` `PU4` and `linked_at` `iso50(600)`. The `old_row` of the
    `UPDATE` on `duplicate_entry` of the unlink has `decided_by` `PU4` and `decision_reason` `R1`.
  - `it('TC-R1-50-15 each reason code of the list is accepted')`: `C1`, `C2`, `C10`, `C11`;
    `C1`-`C2`, `C1`-`C10`, `C1`-`C11`, `C2`-`C10` linked. `PA1` sends `ub` with `U1` and
    `different_person` to `e(1,2)`, `wrong_decision` to `e(1,10)`, `data_entry_error` to
    `e(1,11)`, `other` to `e(2,10)`. Each status is `200`. The `unlink_reason_code` of each link
    and the `new_value.reasonCode` of each `duplicate.unlink` event are the sent code.
  - `it('TC-R1-50-35 the R1-08 routes show an unlinked entry as not_duplicate')`: `C1`-`C2` linked
    at `600`, unlinked by `PA1` at `900`. `PU4`: `dl(m, { cookie }, '?status=not_duplicate')` has
    1 item with `id` `e12` and `status` `'not_duplicate'`; `'?status=duplicate'` has 0 items;
    `dg(m, e12)`: `status` `'not_duplicate'`, `decision` strictly
    `{ decision: 'not_duplicate', reason: U1, decidedAt: '2026-12-10T10:15:00.000Z', decidedBy: { name: <name of PA1> } }`,
    and `Object.keys(body).sort()` is strictly
    `['accounts', 'decision', 'detectedAt', 'fields', 'id', 'score', 'status']`.
    `dd(e12, { decision: 'duplicate', reason: R1 })` by `PU4` and by `SA1`: each
    `expectError(res, 409, 'duplicate_already_decided')`. `linkRows` has length 1 (still
    unlinked). `lk(c1)` is `[]`.
  - `it('TC-R1-50-36 each unlink writes 1 log line with no personal data')`: do the unlinks of
    TC-R1-50-11, TC-R1-50-18 (c) and the 2 unlinks of TC-R1-50-19 on 1 admin app. The lines of
    `m.logs.lines` with `event === 'duplicate_unlinked'` are 4. Each matches
    `{ entryId: <the entry ID, lower case>, reasonCode: <the sent code>, actorId: <PA1 id>, requestId: <header x-request-id> }`,
    and its own keys (without the base keys of the logger and `event`, as `TC-R1-08-72`) are
    strictly `['actorId', 'entryId', 'reasonCode', 'requestId']`. `m.logs.text` does not contain
    `U1`, the Bengali text, `DROP TABLE`, or the session token of `PA1`.
    `w.expectNoPersonalData(m.logs.text)`.
- [ ] **Step 3: Write the failing tests of the body** in `apps/api/test/unlink-body.test.ts`. In
      each test `C1`-`C2` is linked and `PA1` is logged in.
  - `it('TC-R1-50-16 a reason code that is not in the list is refused')`: inside
    `expectUnchanged`, `ub(e12, ...)` with `reason: U1` and `reasonCode`: (a) no key; (b) `null`;
    (c) `''`; (d) `'DIFFERENT_PERSON'`; (e) `'different_person '`; (f) `'merge'`; (g) `'open'`:
    each `expectError(res, 422, 'reason_code_invalid')`. (h) `1`; (i) `['other']`: each
    `expectError(res, 400, 'bad_request')`. (j) `{ reason: '' }`: `422` `reason_code_invalid`.
  - `it('TC-R1-50-17 an unlink needs a reason text')`: inside `expectUnchanged`, `reasonCode`
    `'different_person'` and `reason`: (a) no key; (b) `null`; (c) `''`; (d) `'   '`;
    (e) `'\t\n '`; (f) `' '`: each `expectError(res, 422, 'reason_required')`.
  - `it('TC-R1-50-18 the reason has 1 to 1000 code points')`: also `C10`, `C11`, and `C1`-`C10`,
    `C1`-`C11`, `C2`-`C10`, `C2`-`C11` linked. `reasonCode` `'other'` and `reason`: (a) `'x'` to
    `e(1,2)`; (b) `'a'.repeat(1000)` to `e(1,10)`; (c) `'কি'.repeat(500)` to `e(1,11)`;
    (d) `'😀'.repeat(1000)` to `e(2,10)`: each `200`, and the `unlink_reason` of the link, the
    `decision_reason` of the entry and the `reason` of the event are equal to the sent text as
    `Buffer` (the helper `same` of `TC-R1-08-70`). Inside `expectUnchanged`, to `e(2,11)`:
    (e) `'a'.repeat(1001)` and (f) `'কি'.repeat(501)`: `422` `reason_too_long`;
    (g) `'a'.repeat(4001)`: `400` `bad_request`.
  - `it('TC-R1-50-19 a reason with SQL text and a reason in Bengali are only data')`: also `C8`,
    `C9`, `C8`-`C9` linked. `PA1` sends `ub(e12, { reasonCode: 'other', reason: "x'); DROP TABLE candidate_link;--" })`
    and `ub(e89, { reasonCode: 'different_person', reason: 'ভিন্ন ব্যক্তি: ভিন্ন ছবি ও ভিন্ন ঠিকানা' })`.
    Both `200`. `to_regclass('public.candidate_link')` is `'candidate_link'`; `linkRows` has
    length 2. The stored reasons and the `reason` of the 2 events are equal to the sent texts as
    `Buffer`. `dg(m, e89)` by `PU4`: `decision.reason` is equal to the Bengali text as `Buffer`,
    and the names of the 2 accounts are `'অনন্যা মণ্ডল'` and `'অনন্যা মন্ডল'` (as before the unlink).
    No answer text of the 2 unlinks and no log line contains `DROP TABLE`.
  - `it('TC-R1-50-21 the body cannot name the accounts, the actor or the status')`: also `C5`.
    Inside `expectUnchanged`, `UL1` plus: (a) `accountA: u5`; (b) `accounts: [u1, u5]`;
    (c) `unlinkedBy: <SA1 id>`; (d) `status: 'open'`; (e) `stillLinked: true`;
    (f) `linkId: <link id>`: each `400` `bad_request`; (g) the text `{reasonCode:` with
    `Content-Type: application/json`: `400` `bad_request`. Then (h) `ub(e12, UL1)` with
    `headers: { 'X-Staff-Id': <SA1 id> }`: `200`; the link has `unlinked_by` `PA1`; the entry has
    `decided_by` `PA1`; the `actor_id` of the event is `PA1`.
    `JSON.stringify([await linkRows(w), await w.entries()])` does not contain `u5`.
- [ ] **Step 4: Write the failing tests of the state** in `apps/api/test/unlink-state.test.ts`.
  - `it('TC-R1-50-22 the entry ID of the path of an unlink')`: `C1`-`C2` linked; `lid` is the link
    ID. Inside `expectUnchanged`: (a) `randomUUID()`; (b) `u1`; (c) `lid`: each
    `expectError(res, 404, 'duplicate_not_found')`. (d) `'abc'`;
    (e) `encodeURIComponent("1' OR '1'='1")`; (f) `'a'.repeat(37)`: each `400` `bad_request`.
    Then (g) `ub(m, e12.toUpperCase(), UL1)`: `200`; `res.body.id`, the `object_id` of the event
    and the `entryId` of the log line `duplicate_unlinked` are `e12` in lower case.
  - `it('TC-R1-50-23 an open entry cannot be unlinked, and a PRB user can still decide it')`:
    `e12` open. Inside `expectUnchanged`: `expectError(await ub(m, e12, UL1, pa1), 409, 'duplicate_not_linked')`.
    The entry has `status` `'open'` and `decided_at`, `decided_by`, `decision_reason` `null`;
    `linkRows` is `[]`. Then `dd(e12, { decision: 'duplicate', reason: R1 })` by `PU4`: `200`.
  - `it('TC-R1-50-24 a not_duplicate decision of R1-08 cannot be unlinked')`: `PU4` decided `e12`
    as `not_duplicate` with `R1`. Inside `expectUnchanged`: `409` `duplicate_not_linked`. The
    entry has `decided_by` `PU4` and `decision_reason` `R1`; `linkRows` is `[]`.
  - `it('TC-R1-50-25 a repeated unlink gets 409 and changes nothing')`: at `at50(w, 900)`, `PA1`
    sends `ub(e12, UL1)` 2 times: `200`, then `409` `duplicate_not_linked`. At `at50(w, 960)`,
    `SA1` sends `ub(e12, { reasonCode: 'other', reason: 'Second try' })`: `409`
    `duplicate_not_linked`. The link has `unlinked_at` `iso50(900)`, `unlinked_by` `PA1`,
    `'different_person'`, `U1`. The entry has `decided_at` `iso50(900)`, `decided_by` `PA1`,
    `decision_reason` `U1`. `unlinkEvents(w)` has length 1.
  - `it('TC-R1-50-26 2 unlinks of 1 entry at the same time: 1 wins')`: 20 rounds in 1 world. In
    each round: 2 new accounts and `w.seedEntry` with the status `duplicate`. `Promise.all` of
    `ub(id, UL1)` by `PA1` and `ub(id, { reasonCode: 'wrong_decision', reason: 'Wrong confirm' })`
    by `SA1`. The sorted statuses are strictly `[200, 409]`; the loser is
    `expectError(res, 409, 'duplicate_not_linked')`. The link has `unlinked_by`,
    `unlink_reason_code` and `unlink_reason` of the winner; the entry has `decided_by` and
    `decision_reason` of the winner. `unlinkEvents(w, id)` has length 1 with the `actor_id` of the
    winner. After the rounds: the text of all answers and `m.logs.text` do not contain `23505`,
    `23514`, `40001` or `deadlock`.
  - `it('TC-R1-50-27 2 unlinks of 1 triangle at the same time give the result of 2 unlinks one after the other')`:
    20 rounds. In each round: 3 new accounts `A`, `B`, `D` and 3 `w.seedEntry` calls with the
    status `duplicate` (`A`-`B`, `B`-`D`, `A`-`D`). `Promise.all` of `ub(<{A,B}>, UL1)` by `PA1`
    and `ub(<{B,D}>, UL1)` by `SA1`. Both statuses are `200`. The sorted `stillLinked` values are
    strictly `[false, true]`. `lk(A)` is `[D]`, `lk(D)` is `[A]`, `lk(B)` is `[]`. After the
    rounds: the answers and `m.logs.text` do not contain `40P01` or `deadlock`.
  - `it('TC-R1-50-28 the unlink of the link and of the entry is 1 change')`: `C1`-`C2` linked,
    `PA1` logged in. `w.central` runs
    `revoke update (unlink_reason) on public.candidate_link from prb_app`. Inside `expectUnchanged`
    (in `try`): `expectError(await ub(m, e12, UL1, pa1), 500, 'internal_error')`. In `finally`:
    `grant update (unlink_reason) on public.candidate_link to prb_app`. After it: the entry has
    `status` `'duplicate'`, the link has the 4 columns `null`, `lk(c1)` is `[u2]`. `m.logs.lines`
    has exactly 1 line with `event === 'duplicate_admin_error'`; `m.logs.text` does not contain
    `U1`, and `w.expectNoPersonalData(m.logs.text)`. The second `ub(e12, UL1)`: `200`;
    `unlinkEvents(w)` has length 1.
  - `it('TC-R1-50-38 a refused unlink writes no audit row and changes no row')`: `C1`, `C2`, `C10`;
    `C1`-`C2` linked; `e(1,10)` open. Inside `expectUnchanged`, one after the other:
    `ub(randomUUID(), UL1)` by `PA1`: `404`; `ub(e110, UL1)` by `PA1`: `409`;
    `ub(e12, { reasonCode: 'x', reason: U1 })`: `422`; `ub(e12, { reasonCode: 'other', reason: '' })`:
    `422`; `ub(e12, UL1)` by `PU4`: `403`; `ub(e12, UL1)` with no cookie: `401`;
    `ub(e12, { ...UL1, status: 'open' })` by `PA1`: `400`. After it `unlinkEvents(w)` has length 0.
- [ ] **Step 5: Write the failing tests of the links and of the check** in
      `apps/api/test/unlink-links.test.ts`. `PA1` sends each unlink.
  - `it('TC-R1-50-29 a chain: the unlink of 1 link splits the group')`: `C1`, `C2`, `C10`;
    `C1`-`C2` and `C2`-`C10` linked; `lk(c1)` is `[u2, u10].sort()`. (a) `ub(e12, UL1)`: `200`,
    `stillLinked` `false`; `lk(c1)` `[]`, `lk(c2)` `[u10]`, `lk(c10)` `[u2]`; the link row of
    `e(2,10)` is equal to the row of before. (b) `ub(e210, UL1)`: `200`, `stillLinked` `false`;
    the 3 `lk` are `[]`. `e(1,10)` has the status `'open'` after (a) and after (b).
  - `it('TC-R1-50-30 a triangle: the answer says that the 2 accounts are still linked')`: the 3
    links. (a) `ub(e12, UL1)`: `200`, `stillLinked` `true`; `lk(c1)` is `[u2, u10].sort()`,
    `lk(c2)` is `[u1, u10].sort()`; the link rows of `e(2,10)` and `e(1,10)` are equal to the
    rows of before. (b) `ub(e210, UL1)`: `200`, `stillLinked` `false`; `lk(c1)` `[u10]`,
    `lk(c10)` `[u1]`, `lk(c2)` `[]`.
  - `it('TC-R1-50-31 a chain of 4 splits in 2 groups, and linkedAccountsOf reads the unlink columns')`:
    `C1`, `C2`, `C10`, `C11`; `C1`-`C2`, `C2`-`C10`, `C10`-`C11` linked. `ub(e210, UL1)`: `200`,
    `stillLinked` `false`; `lk(c1)` `[u2]`, `lk(c2)` `[u1]`, `lk(c10)` `[u11]`, `lk(c11)`
    `[u10]`. Then set the 4 unlink columns of the link of `e(1,2)` with SQL (`w.pg.guardOff`, or
    the migrator login with a test actor): valid values. `lk(c1)` and `lk(c2)` are `[]`.
  - `it('TC-R1-50-32 a new check does not open and does not link an unlinked pair again')`:
    `C1`-`C2` linked and unlinked with `UL1`; no pending work. (a)
    `w.saveFather(c1, 'SUBRATA MANDAL')`: `200`, 1 new work row; `w.settle()`.
    (b) `w.saveFather(c2, 'SUBRATA MANDAL', { motherName: 'MITA MANDAL' })`: `200`, 1 new work
    row; `w.settle()`. After each `settle`: `w.entries()` has 1 row: `id` `e12`, `status`
    `'not_duplicate'`, `decided_by` `PA1`, `decision_reason` `U1`; `linkRows` has 1 row with
    `unlinked_at` not `null`; `lk(c1)` is `[]`; each new `duplicate.check` event has `new_value`
    strictly `{ entries: 0 }`.
  - `it('TC-R1-50-33 a pair that was never checked is still found after an unlink')`: `C1`-`C2`
    linked and unlinked. `c11(w)` (the save gives `200`), `w.settle()`. The `duplicate.check`
    event whose `object_id` is `u11` (or the newest event) has `new_value` `{ entries: 2 }`.
    `w.entryOf(c1, c11)` and `w.entryOf(c2, c11)` have the status `'open'`. `e12` has the status
    `'not_duplicate'`. `linkRows` has length 1.
  - `it('TC-R1-50-34 an unlink and a check of the worker at the same time')`: 20 rounds. In each
    round: 2 new accounts that match (`ANANYA MONDAL` and `ANANYA MANDAL`, `2003-08-14`, new
    mobile numbers), each with `w.saveFather(..., 'SUBRATA MONDAL')`; `w.settle()`; the entry
    linked by `PU4` with `link`; then `w.saveFather(x, 'SUBRATA MANDAL')` (1 pending work row).
    `Promise.all([ub(m, id, UL1, pa1), w.settle()])`. The unlink gives `200`. After it: the pair
    has exactly 1 entry with the status `'not_duplicate'` and 1 link with `unlinked_at` not
    `null`; `w.workRows()` has no row with `processed_at` `null`. After the rounds: no answer has
    the status `500`, and the worker log (`w.workerLog`) has no line `duplicate_check_failed`.
- [ ] **Step 6: Write the failing tests of the error answers and of the full flow.**
  - `apps/api/test/unlink-errors.test.ts`:
    `it('TC-R1-50-37 each error answer of the unlink route is { error, requestId } only')` (the
    pattern of `TC-R1-08-71`). Collect `[res, status, error]` for: no cookie (`401`
    `unauthorized`); `PU4` (`403` `forbidden`); `PA1` with `password_must_change` on a second
    account or at the end (`403` `password_change_required`); `'abc'` as ID (`400`
    `bad_request`); a key `status` in the body (`400` `bad_request`); `text/plain` (`415`
    `unsupported_media_type`); `reasonCode: 'x'` (`422` `reason_code_invalid`); `reason: ' '`
    (`422` `reason_required`); `'a'.repeat(1001)` (`422` `reason_too_long`); a random UUID (`404`
    `duplicate_not_found`); an open entry (`409` `duplicate_not_linked`); the revoked right of
    TC-R1-50-28 (`500` `internal_error`). For each: the status is the value, the body is strictly
    `{ error, requestId: res.headers['x-request-id'] }`, and the body text plus
    `JSON.stringify(res.headers)` does not contain: `duplicate_entry`, `candidate_link`,
    `unlink_reason`, `unlinked_`, `candidate_link_unlink`, `SQLSTATE`, `42501`, `23514`,
    `   at`, `/src/`, `.ts`, or a name of a candidate.
  - `apps/api/test/e2e/duplicate-flows.e2e.test.ts`, a new test in the `describe`, with the
    helpers of the file (`mSender`, `staffLogin`, `startJob`, `workerDone`, `saveFather`,
    `expectChainOk`, `registrationFlow`):
    `it('TC-R1-50-40 confirm a duplicate, unlink it with a reason, and a new check does not open it again', ..., FLOW_TIMEOUT_MS)`.
    Register `ANANYA MONDAL`, `2003-08-14`, `9876500001` and `ANANYA MANDAL`, `2003-08-14`,
    `9876500011` with `registrationFlow` (each with its own e-mail address and IP address, as
    `RAHAMAN`). Save the fathers `SUBRATA MONDAL` and `SUBRATA MANDAL`. `workerDone`. Log in `PU4`
    over HTTP; `GET DUPLICATES` has 1 item; `POST .../decision` with
    `{ decision: 'duplicate', reason: R1 }`: `200`, `status` `'duplicate'`. Log in `PA1` over HTTP
    (password and TOTP); `POST ${DUPLICATES}/${id}/unlink` with `UL1`: `200`, body matches
    `{ status: 'not_duplicate', stillLinked: false }`. The first candidate saves the father
    `SUBRATA MANDAL` with the current `version` (`w.profileRow`): `200`. `workerDone`. `PU4`:
    `GET ${DUPLICATES}?status=open` has `items` strictly `[]`; `GET ${DUPLICATES}/${id}` has
    `status` `'not_duplicate'` and `decision.reason` `U1`. Both candidates log in with the
    registration number and `P1`: `200`. `expectChainOk(w)`. The audit events (order by `id`)
    have this sub-sequence: `duplicate.decide`, `staff.login`, `duplicate.unlink`,
    `duplicate.check` with `new_value.entries === 0`.
- [ ] **Step 7: Run and see the failure.** In `apps/api`:
      `pnpm exec vitest run test/unlink-access.test.ts test/unlink.test.ts test/unlink-body.test.ts test/unlink-state.test.ts test/unlink-links.test.ts test/unlink-errors.test.ts test/e2e/duplicate-flows.e2e.test.ts`.
      Expected: each test of R1-50 fails, because the route does not exist: `ub` gives `404`
      `not_found` (TC-R1-50-07: the route list has 3 routes). The R1-08 tests of the 2 changed files
      pass.
- [ ] **Step 8: Commit.** `test(red): TC-R1-50-07 to TC-R1-50-19, TC-R1-50-21 to TC-R1-50-38, TC-R1-50-40`
      (2 or more `test(red)` commits are permitted, 1 for each test file, all before the code commit).
- [ ] **Step 9: Write the code** of "Interfaces": the method `unlink` of `DuplicateService`, the
      route of `DuplicateController`, and the imports (`unlinkEntry`, `UnlinkReasonCode` of
      `@prb/duplicates`; `checkUnlinkInput` of `./reason.js`; `UnlinkDto`). Change the first comment of
      the service: the unlink is a 4th operation.
- [ ] **Step 10: Run.** `pnpm build` at the root. The command of Step 7: all tests pass. Then all
      tests of the API: in `apps/api`, `PATH=/opt/node24/bin:$PATH pnpm test`. Then in
      `packages/repo-tests`: `pnpm exec vitest run src/duplicate-boundaries.test.ts`. Expected: all
      pass; no test is skipped.
- [ ] **Step 11: Commit.** `feat(api): POST /admin/v1/duplicates/:id/unlink with a reason`

## Task 6: The README

**Files:**

- Create: `packages/repo-tests/src/unlink-docs.test.ts`
- Modify: `README.md`

**Interfaces:** None.

- [ ] **Step 1: Write the failing test** (the pattern of
      `packages/repo-tests/src/duplicate-docs.test.ts`, with `cellsOf`):
      `it('TC-R1-50-39 the README names the permission, the route, the reason codes and the audit action of the unlink, and .env.example has no new setting')`.
  - The table rows of the README with `cells[0] === '`duplicate.unlink`'` have length 1;
    `cells[1]` matches `/^all\b/`; `cells[2]` contains `` `super_admin` `` and `` `prb_admin` ``,
    and does not contain `` `prb_user` ``.
  - The row of the role table with `cells[0] === '`prb_admin`'` contains `` `duplicate.unlink` ``.
  - The section `## Duplicate check` contains each text: `POST /admin/v1/duplicates/:id/unlink`,
    `different_person`, `wrong_decision`, `data_entry_error`, `other`, `duplicate.unlink`,
    `duplicate_unlinked`, `duplicate_not_linked`, `reason_code_invalid`, `stillLinked`,
    `0011_candidate_unlink`, and the sentence `follows only the active links`.
  - No line of `.env.example` matches `/unlink/i` or `/duplicate/i`.
- [ ] **Step 2: Run and see the failure.** In `packages/repo-tests`:
      `pnpm exec vitest run src/unlink-docs.test.ts`. Expected: the number of rows with
      `duplicate.unlink` is 0.
- [ ] **Step 3: Commit.** `test(red): TC-R1-50-39`
- [ ] **Step 4: Change `README.md`.**
  - The role table: the row `prb_admin` becomes "`dashboard.read`, `results.confirm`,
    `audit.read` and `duplicate.unlink` in all drives. No grant."
  - The catalogue table: a new row after `duplicate.check`:
    ``| `duplicate.unlink` | all (no grant) | `super_admin`, `prb_admin` |``.
  - The section "Duplicate check", "The tables": the row `candidate_link` says that a row is kept,
    that `prb_app` can set only `unlinked_at`, `unlinked_by`, `unlink_reason_code` and
    `unlink_reason` (migration `0011_candidate_unlink`), and that it cannot remove a row. The text
    of `linkedAccountsOf`: "`linkedAccountsOf` follows only the active links (`unlinked_at` is
    null)."
  - A new subsection "### Unlink of a wrong link" after the error table of the queue routes: the
    route `POST /admin/v1/duplicates/:id/unlink`, the permission `duplicate.unlink`, the body
    `{ "reasonCode", "reason" }`, the 4 codes with their meaning, the answer
    `{ id, status, unlinkedAt, stillLinked }`, the meaning of `stillLinked` (the 2 accounts are in
    1 group through other links: unlink those links too if they are wrong), the rule that only 1
    link changes, the rule that the check does not link or open the pair again, and the error
    codes `duplicate_not_linked` (409) and `reason_code_invalid` (422).
  - Runbook lines in that subsection: how to find the entry ID (the audit log: the `object_id` of
    the `duplicate.decide` event; or a super admin reads the queue with `status=duplicate`); a
    wrong unlink cannot be undone in this release (the pair stays `not_duplicate`); all unlinks
    run one after the other (advisory lock `7267, 1`).
  - The table of the audit actions: `duplicate.unlink` ("An unlink, with the reason; `old_value`
    `{ "status": "duplicate", "linked": true }`, `new_value` with `reasonCode`"). The table of the
    log events: `duplicate_unlinked` (info, API: `entryId`, `reasonCode`, `actorId`,
    `requestId`).
- [ ] **Step 5: Run.** In `packages/repo-tests`: `pnpm exec vitest run`. Expected: all pass
      (TC-R1-08-73 too).
- [ ] **Step 6: Commit.** `docs: the unlink of a wrong link in the README`

## After the tasks: static checks and coverage

- [ ] `cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm lint`
- [ ] `PATH=/opt/node24/bin:$PATH pnpm typecheck`
- [ ] `PATH=/opt/node24/bin:$PATH pnpm format:check` (run `pnpm exec prettier --write` on the
      changed files if it fails; this plan file too)
- [ ] `PATH=/opt/node24/bin:$PATH pnpm test` in `packages/duplicates`, `packages/staff`,
      `packages/db` and `apps/api`: the line coverage of each is 80 % or more.
- [ ] Check with `git diff --stat main` that no file of "Do not change" is in the change.

## Test case map

| Test cases                                     | Task                             | File                                                                                 |
| ---------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| TC-R1-50-01, -02, -03                          | 1 (and 3 for the `lk` parts, D8) | `packages/db/test/duplicate-check.test.ts`, `packages/duplicates/test/store.test.ts` |
| TC-R1-50-04, -05                               | 2                                | `packages/staff/test/catalogue.unit.test.ts`                                         |
| TC-R1-50-06                                    | 2                                | `apps/api/test/unlink-grant.test.ts`                                                 |
| TC-R1-50-20                                    | 4                                | `apps/api/test/unlink-input.unit.test.ts`                                            |
| TC-R1-50-07, -08, -09, -10, -12                | 5                                | `apps/api/test/unlink-access.test.ts`                                                |
| TC-R1-50-11, -13, -14, -15, -35, -36           | 5                                | `apps/api/test/unlink.test.ts`                                                       |
| TC-R1-50-16, -17, -18, -19, -21                | 5                                | `apps/api/test/unlink-body.test.ts`                                                  |
| TC-R1-50-22, -23, -24, -25, -26, -27, -28, -38 | 5                                | `apps/api/test/unlink-state.test.ts`                                                 |
| TC-R1-50-29, -30, -31, -32, -33, -34           | 5                                | `apps/api/test/unlink-links.test.ts`                                                 |
| TC-R1-50-37                                    | 5                                | `apps/api/test/unlink-errors.test.ts`                                                |
| TC-R1-50-40                                    | 5                                | `apps/api/test/e2e/duplicate-flows.e2e.test.ts`                                      |
| TC-R1-50-39                                    | 6                                | `packages/repo-tests/src/unlink-docs.test.ts`                                        |

Audit gate (§14): TC-R1-50-13, TC-R1-50-14 and TC-R1-50-03 show the audit rows of each data change.
Permission gate (§16): TC-R1-50-08 (no login) and TC-R1-50-09 (no permission).

## Open questions for the owner (in the pull request)

The questions Q1 to Q6 of the test-case file, with their recommendations: Q1 the format of the
reason (code and text); Q2 the transitive rule (option A); Q3 the new permission for the PRB admin;
Q4 a PRB admin cannot read the queue; Q5 no link again after a wrong unlink; Q6 the entry row keeps
only the unlink as its decision. Also: all unlinks run one after the other (D1).

## Design conflicts

1. **Design §10, the functions of the PRB admin.** Decision: "PRB admin: See the dashboards of all
   drives, confirm stage results, read the audit log". Problem: this plan gives the PRB admin a
   4th built-in function, the permission `duplicate.unlink`. The source is the owner answer Q7 of
   R1-08 ("an unlink with a reason, by a PRB admin or a super admin"), which is not yet in the
   design text. Proposal: the owner approves option A of question Q3, and the lead agent adds the
   function to design §10 after the approval. If the owner selects option D (only `super_admin`),
   remove `prb_admin` from the roles and from `PRB_ADMIN_PERMISSIONS`; TC-R1-50-04 (b), -05 (d)
   and -10 change.

No test case is without an owner task.
