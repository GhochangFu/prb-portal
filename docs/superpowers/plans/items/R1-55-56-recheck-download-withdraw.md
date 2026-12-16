# R1-55 and R1-56 Download of the Full Re-check List, Withdraw of an Approved Version: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:**

- **R1-55.** A user with `config.read` for a drive can download 1 full list (`not_eligible` or
  `fee_changes`) of the newest re-check list of a version as a CSV file. The file has all entries
  (the page shows at most 1000). Each download writes 1 audit event before the first byte.
- **R1-56.** A super admin with `config.publish` for a drive can withdraw a version in the state
  `approved`, with a reason. The new state `withdrawn` is not in progress, so the next version can
  be prepared. A withdrawn version can be prepared again. The withdraw and its audit event are in 1
  transaction.

The 2 items go in 1 branch and 1 pull request.

**Architecture:**

- `packages/db`: 1 central migration `0023_drive_config_withdraw.sql` (state `withdrawn`, 3 columns,
  2 checks, 1 foreign key, column rights). No drive migration.
- `@prb/drive-config` (`packages/drive-config/src/publish/`): `withdrawVersion` in `store.ts`; the
  new file `recheck-export.ts` with `findRecheckExport` and `readRecheckExportItems`; 3 new fields of
  `VersionEntry`; the state `withdrawn` in `PublishState`. Only this package has SQL for the
  `drive_config_*` tables.
- `apps/api/src/common/` (new folder): `csv.ts` (the R1-28 cell rule, moved, lead decision L5) and
  `response-stream.ts` (`closedCheck`, `writable`, moved). `apps/api/src/audit-view/csv.ts` and
  `audit-export.service.ts` import them. The formula rule stays in 1 place.
- `apps/api/src/drive-publish/`: `recheck-csv.ts` (headers, line functions, file name),
  `recheck-export.service.ts` (the stream), route 12 (export) and route 13 (withdraw) in the
  existing controller, the withdraw method in the existing service, 3 new fields of `VersionItem`.
- `apps/console`: the route handler `app/drives/[code]/versions/[version]/recheck/export/route.ts`,
  `openRecheckExport` in `lib/admin-api.server.ts`, the download links in `RecheckTables`, the action
  `withdraw` of the `act` route, the withdraw form and the 3 rows of the version page. New message
  keys only. English only.

**Tech Stack:** TypeScript (ES modules, NodeNext), NestJS (`apps/api`, admin group), Next.js 16.4
(`apps/console`), Kysely `sql` templates, PostgreSQL 16, Vitest with Testcontainers, Playwright with
axe, pino. No new library. No change of `pnpm-lock.yaml`.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.4 (main), §10, §14, §16. Test
cases: `docs/superpowers/plans/items/R1-55-56-recheck-download-withdraw.test-cases.md` (TC-R1-55-01
to -19, TC-R1-56-01 to -19; this plan proposes TC-R1-55-20). Lead decisions D1 to D17 of that file
and L1 to L7 of the lead (2026-12-16).

**Base:** branch `claude/practical-hypatia-lvwxm4` = `main` at c6fd37d and the test-case commit.

**Before you start:** read "Planner decisions" (P1 to P16), "Test-case edits (old -> new)" (E1 to
E8), "Changes to the test-case file (for the lead)" (C1) and "Questions for the owner (PR)" at the
end. The edits E1 and E2 are steps of Tasks 4 and 5 (lead decision L1). The lead agent makes the
edits E3 to E8 and decides C1 before the build of the task that owns the case.

---

## Test case → task

| Test case                                                      | Task | Test file                                                                 |
| -------------------------------------------------------------- | ---- | ------------------------------------------------------------------------- |
| TC-R1-56-11                                                    | 1    | `packages/db/test/drive-config-withdraw.test.ts`                          |
| TC-R1-56-01 (store), -04 (store), -06 (store), -07 (store)     | 2    | `packages/drive-config/test/publish.test.ts`                              |
| TC-R1-55-03 (store), -04 (store), -05 (store), -06 (store)     | 3    | `packages/drive-config/test/publish.test.ts`                              |
| TC-R1-55-01                                                    | 4    | `apps/api/test/recheck-csv.unit.test.ts`                                  |
| TC-R1-55-02, -03, -04, -05, -06, -07, -08, -09, -10            | 5    | `apps/api/test/recheck-export.test.ts`                                    |
| TC-R1-55-11, -12, -13, -14, proposed -20                       | 6    | `apps/api/test/recheck-export-stream.test.ts`                             |
| TC-R1-56-01, -02, -03, -04, -05, -06, -07, -08, -09, -10       | 7    | `apps/api/test/drive-withdraw.test.ts`                                    |
| TC-R1-56-12, -13, -14                                          | 8    | `apps/api/test/drive-withdraw-race.test.ts`                               |
| TC-R1-55-15 (texts), -16 (api), TC-R1-56-15 (api), -16 (texts) | 9    | `apps/console/test/drive-view.test.ts`, `drive-api.test.ts`               |
| TC-R1-55-15, -16                                               | 10   | `apps/console/test/drive-tables.test.tsx`, `recheck-export-route.test.ts` |
| TC-R1-56-15, -16                                               | 11   | `apps/console/test/drive-act-route.test.ts`, `drive-pages.test.tsx`       |
| TC-R1-55-17, -18, -19                                          | 12   | `apps/console/e2e/admin/drives-recheck-export.spec.ts`                    |
| TC-R1-56-17, -18, -19                                          | 12   | `apps/console/e2e/admin/drives-withdraw.spec.ts`                          |
| (no test case: documents and the full gate)                    | 13   | -                                                                         |

Count: 38 cases of the file (19 of R1-55, 19 of R1-56) and the proposed TC-R1-55-20. The name of
each test starts with its ID. When a test case is in 2 tasks, each task has its own `it` with the
same ID and a text in brackets, for example `TC-R1-56-01 (store) …`. The task with no bracket text
owns the full case. No test case goes to "Design conflicts".

## Task order

```
Group A (no dependency, parallel):   Task 1      Task 4      Task 9
Task 1 → Task 2 → Task 3
Task 3, 4 → Task 5 → Task 6
Task 2    → Task 7 → Task 8
Task 9 → Task 10
Task 9 → Task 11
Task 6, 8, 10, 11 → Task 12 → Task 13
```

Independent tasks (the lead agent can run them in parallel):

- **Group A: Tasks 1, 4 and 9.** They change different packages (`packages/db`, `apps/api/src/common`
  and `apps/api/src/audit-view`, `apps/console/lib`). Task 9 uses only the section "API contract".
- **Group B: Tasks 5 and 6 (export) and Tasks 7 and 8 (withdraw)** are 2 lines that can run at the
  same time after Tasks 3 and 2. The export line adds a new service file. The withdraw line changes
  `drive-publish.service.ts` and `drive-publish.dto.ts`. The 2 lines share only
  `drive-publish.controller.ts` (1 new method each) and the route list of
  `apps/api/test/drive-publish-security.test.ts`; merge these 2 files by hand.
- **Group C: Tasks 10 and 11** can run at the same time after Task 9. They change different files,
  but both add tests to `apps/console/test/drive-tables.test.tsx`; merge this file by hand. Task 9
  adds each new key of `lib/messages.ts`, so that Tasks 10 and 11 do not change that file.
- Tasks 2 and 3 change the same files (`publish-entry.ts`, `publish.test.ts`,
  `drives-boundaries.test.ts`). Do them in sequence.
- Task 12 needs the built API and the built console. Do it after all code tasks.

---

## Global Constraints

From the build plan, `docs/process/delivery.md` and the lead decisions. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`.
- A module never reads the tables of another module (§5.1). Only `packages/drive-config/src` has SQL
  that names `drive_config_publish`, `drive_config_recheck` or `drive_config_recheck_item`
  (`packages/repo-tests/src/drives-boundaries.test.ts`). The API gets staff names with
  `findStaffById` of `@prb/staff`.
- No dynamic SQL from user input (§16). Each query is a Kysely `sql` template with parameters.
  Never `sql.raw`. The drive code, the version, the list and the reason go into a query only as
  parameters. The drive code goes into a query only after the pattern check.
- Each endpoint checks the login and the permission on the server (§16). Each route has exactly 1
  `RequirePermission` marker of `StaffGuard`. The actor comes only from the staff session.
- Every data change writes to the audit log (§14). The withdraw runs in `withAudit` of `@prb/audit`
  with `{ isolationLevel: 'read committed' }` (1 transaction: the change and the `audit_event` row).
  A refused request throws in the callback, so it writes no audit row. The export writes its
  `audit_event` row and commits it before the first byte of the file.
- Error responses show no technical detail (§16). The body is `{ error, requestId }`, with `state`
  only for `invalid_state`.
- **Log rule of the owner (L4, D7).** Never log a candidate value (an application ID, an age result,
  a rule result, a fee of an application), a file key with a candidate value, a signed link or a
  file content. A log line of these items has only: the event name, `requestId`, `accountId`,
  `driveCode`, `version`, `list`, `rowsSent`, `errorCode`. The withdrawal reason is never in a log
  line.
- **Closed paths (L3).** Do not change `drives/**`, `.github/workflows/ci.yml`, an existing
  migration file, or the value of an existing key of `apps/console/lib/messages.ts` or of another
  i18n file. Add new keys only. The console texts are English only.
- **Migration (L2).** The file is `packages/db/migrations/central/0023_drive_config_withdraw.sql`.
  Before the merge, read the central folder of `main`. If `main` has a central number `0023` or
  higher, rename the file to the next free number and change each name list of Task 1.
- **CSV (L5).** The formula rule (`FORMULA_START`) is in 1 file only, `apps/api/src/common/csv.ts`.
- **Test time (L6).** Each CI test job has a limit of 45 minutes. Each new test file starts 1 world
  (`usePublishWorld()` 1 time for each file, or the existing world of the file). The heavy cases
  run in that world. Expected times are in the tasks.
- **e2e (L7).** Use web-first waits (`toHaveURL`, `toBeVisible`). Use `expectNoAxeViolations` of
  `apps/console/e2e/helpers.ts`, with `test.setTimeout` longer than 30 s. After a page load a click
  can come before the hydration: click again until the target opens
  (`await expect(async () => { … }).toPass()`, as `apps/console/e2e/admin/duplicate-pages.ts`).
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic. No
  connection to a legacy database. Never push to `main`.
- The names of the new exports of `@prb/drive-config/publish` must not match
  `/record|insert|create/i` (`drives-boundaries.test.ts`). An API route text must not match
  `/drive-config|config-version/i`.
- **Test commands.** The script `test` of a package chains commands (`&&`) or adds `--coverage`, so
  a file filter after `pnpm --filter <pkg> test` does not reach each part. Use
  `pnpm --filter <pkg> exec vitest run <file name part>` for 1 file. For `@prb/db` and
  `@prb/drive-config`, run `pnpm --filter <pkg> run build` first (their `test` script does it). Use
  the package name of each `package.json` in the filter.

## Review Focus

No line of the build plan names R1-55 or R1-56. Lines 3 and 4 touch these items. They are test steps
here:

- **Line 3. "Someone changes data with direct SQL, not through the API. Expected: the audit trigger
  records the change with the database user, and the hash chain check still passes."** Test step:
  Task 1, TC-R1-56-11 part (i) (the superuser `update` of `drive_config_publish` with the 3 new
  columns).
- **Line 4. "Names in Bengali, and names in English with different spellings or spaces. Expected:
  … forms and PDFs show Bengali text correctly."** Test steps: Task 7, TC-R1-56-05 (Bengali reason,
  byte-equal, no trim, no `\u09` escape) and TC-R1-56-03 (the staff name `সৌরভ পাল`); Task 11,
  TC-R1-56-16 (`lang="bn"`); Task 12, TC-R1-56-19. These items have no name match.

---

## API contract (Tasks 5 to 12 use it)

The route numbers continue the 11 routes of R1-29. Controller: `@Controller('admin/v1/drives')`.

### Route 12: `GET /admin/v1/drives/:driveCode/versions/:version/recheck/export?list=<list>`

- Marker: `RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })`.
- Check order (D1 and TC-R1-55-07; see P4). The first check that fails gives the answer:
  1. The query has no key other than `list`, and `list` is not repeated (`queryOf(req, ['list'])`):
     else `400 bad_request`.
  2. The drive code matches `DRIVE_CODE_PATTERN` (`checkDriveCode`): else `404 drive_not_found`,
     and the request makes no SQL statement.
  3. The drive has a row: else `404 drive_not_found`. The lookup is `listDriveStates` (it reads
     each drive with no parameter) and a compare in memory, so no statement holds the code text.
  4. The version matches `^[1-9][0-9]{0,5}$` (`versionNumber`): else `400 bad_request`.
  5. `list` is there and its value is `not_eligible` or `fee_changes`: else `400 bad_request`.
  6. The version is recorded: else `404 version_not_found`.
  7. The version has a re-check list: else `404 recheck_not_found`.
- `200`: headers `Content-Type: text/csv; charset=utf-8`,
  `Content-Disposition: attachment; filename="recheck-<driveCode>-v<version>-<not-eligible|fee-changes>.csv"`,
  `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`. No `Set-Cookie`. Body: `CSV_BOM`,
  the header line, 1 line for each entry of the list in the order of `application_id collate "C"`.
  Line end `\r\n`.
- Header lines:
  - `not_eligible`: `application_id,status,age_result,failed_rules`
  - `fee_changes`:
    `application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise`
- Cells: each text cell goes through `csvCell`. `failed_rules` is the rule IDs joined with `;`, then
  `csvCell`. The 3 integer cells (`old_fee_paise`, `new_fee_paise`, `difference_paise`) are plain
  integer text with no leading `'` (lead decision L1); a null is an empty cell.
- Audit: 1 `audit_event` `drive_config.recheck_exported`, `object_type` `drive_config`, `object_id`
  `<driveCode>/<version>`, `old_value` null, `new_value` `{ list, rows, fileName, recheckId }`
  (`rows` is a number, `recheckId` is the ID text of the list row). Committed before the first
  byte. A refused request writes no event.
- Errors: `400 bad_request`, `401 unauthorized`, `403 forbidden` / `password_change_required`,
  `404 drive_not_found` / `version_not_found` / `recheck_not_found`, `429 too_many_requests` with
  `Retry-After: 5` (P9, proposed TC-R1-55-20), `500 internal_error`. Each error is JSON
  (`application/json; charset=utf-8`, `Cache-Control: no-store`), with no `Content-Disposition`.
- An error after the first byte: 1 log line `recheck_export_failed`, then `res.destroy()`. No JSON
  is added to the body.

### Route 13: `POST /admin/v1/drives/:driveCode/versions/:version/withdraw`

- Marker: `RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })`.
- Body: exactly `{ reason }` (`ReasonBody`; an unknown key gives `400`). No query (`noQuery`).
- Check order: as the routes 5 to 8 of R1-29 (`noQuery` `400`, drive pattern `404`, version pattern
  `400`, then the reason, then the store). Reason (D10, `requiredReason`): not a string →
  `400 bad_request`; missing, empty or only white space → `422 reason_required`; more than 1000
  code points → `422 reason_too_long`. The reason is stored with no trim and no normalization.
- `200 { driveCode, version, state: 'withdrawn' }`, `Cache-Control: no-store`.
- `409 { error: 'invalid_state', state, requestId }` for each state that is not `approved`
  (`recorded`, `prepared`, `refused`, `awaiting_recheck`, `recheck_refused`, `published`,
  `superseded`, `withdrawn`). A drive that is not `ready` does not stop the withdraw (D11).
- Audit: 1 `audit_event` `drive_config.withdrawn`, `object_type` `drive_config`, `object_id`
  `<driveCode>/<version>`, `old_value` `{ state: 'approved' }`, `new_value`
  `{ state: 'withdrawn' }`, `reason` = the reason, in the transaction of the change.

### Routes 2 and 3 (version list, version view): 3 new fields for each version (D16)

`withdrawnBy: { id: string; name: string } | null`, `withdrawnAt: string | null` (ISO time, as
`decidedAt`), `withdrawalReason: string | null`. The state `withdrawn` is a new value of `state`.
The drive list (route 1) gives `inProgress: null` for a drive that has only `published`,
`superseded`, `refused`, `recheck_refused` and `withdrawn` rows.

---

### Task 1: Central migration `0023_drive_config_withdraw.sql`

Parallel: Group A.

**Files:**

- Create: `packages/db/migrations/central/0023_drive_config_withdraw.sql`
- Create: `packages/db/test/drive-config-withdraw.test.ts`
- Modify (name lists and column lists only): `packages/db/test/drive-config-publish.test.ts`
  (`COLUMNS.drive_config_publish`), `packages/audit/test/anchor-migration.test.ts`,
  `packages/db/test/audit-default-rights.test.ts`, `audit-redaction.test.ts`,
  `candidate-account.test.ts`, `delete-guard-runner.test.ts`, `notification-log.test.ts`,
  `staff-account.test.ts`, `summary-migrate.test.ts`, `packages/summary/test/rebuild.test.ts`,
  `packages/test-world/src/support.test.ts`, `apps/api/test/drive-publish-security.test.ts`
  (the grant-back list of TC-R1-29-61), `apps/console/e2e/admin/world.ts` (`grantPublishUpdate`)

**Interfaces:** The SQL of the migration (style of `0019_candidate_link_reason.sql`, table names
with no schema):

```sql
alter table drive_config_publish
  add column withdrawn_by      uuid,
  add column withdrawn_at      timestamptz,
  add column withdrawal_reason text,
  add constraint drive_config_publish_withdrawn_by_fkey foreign key (withdrawn_by)
    references staff_account (id),
  drop constraint drive_config_publish_state_check,
  add constraint drive_config_publish_state_check check (state in ('prepared', 'approved',
    'refused', 'awaiting_recheck', 'recheck_refused', 'published', 'superseded', 'withdrawn')),
  add constraint drive_config_publish_withdrawal_reason_check
    check (withdrawal_reason is null or char_length(withdrawal_reason) between 1 and 1000),
  add constraint drive_config_publish_withdrawn check (
    (state = 'withdrawn' and withdrawn_by is not null and withdrawn_at is not null
       and withdrawal_reason is not null)
    or (state <> 'withdrawn' and withdrawn_by is null and withdrawn_at is null
       and withdrawal_reason is null));
grant update (withdrawn_by, withdrawn_at, withdrawal_reason) on drive_config_publish to prb_app;
```

The file has a comment at the top (the items, the reason, D12). The 2 unique indexes of `0012` do
not change: `withdrawn` is not in `drive_config_publish_one_in_progress`. The checks
`drive_config_publish_two_persons` and `drive_config_publish_decided` do not change (a withdrawn row
keeps `decided_by` and `decided_at`). The owner of the table stays `prb_owner`. `prb_read` gets no
right.

- [ ] **Step 1: failing tests** in `drive-config-withdraw.test.ts`. Use the helpers of
      `drive-config-publish.test.ts` (`inTx`, `refusedIn`, `chainProblems`, `withAdmin`,
      `withLogin`); move them to a shared file `packages/db/test/support/publish-rows.ts` only if
      they are not exported now. The given state is `G2` in table form: `kp_cons_2024` version 1
      `published`, version 2 `approved` (`prepared_by` `SA1`, `decided_by` `SA2`), version 3 with no
      row; and `wbp_si_2024` version 1 brought to `withdrawn` in table form (edit E5). Each
      connection sets `prb.actor_id` `staff-test` and `prb.reason` `test`.
  - `TC-R1-56-11 the migration 0023: checks, rights, index, and direct SQL is audited (Review Focus line 3)`:
    as `prb_app` on `kp_cons_2024` version 2, each in its own transaction that rolls back:
    (a) `update … set state = 'withdrawn'` → SQLSTATE `23514` and the constraint name
    `drive_config_publish_withdrawn`;
    (b) the 3 columns set, `state` `approved` → `23514`;
    (c) `state = 'withdrawn'`, `withdrawal_reason = ''`, the other 2 set → `23514`;
    (d) the same with `repeat('x', 1001)` → `23514`; with `repeat('ক', 1000)` → 1 row (then roll
    back);
    (e) `withdrawn_by` = `'00000000-0000-4000-8000-000000000000'` → `23503`;
    (f) `information_schema.column_privileges` for `prb_app`, `UPDATE`, `drive_config_publish`:
    exactly the sorted list `content_hash, decided_at, decided_by, live_at, prepared_at,
prepared_by, published_at, published_by, refusal_reason, state, superseded_at,
withdrawal_reason, withdrawn_at, withdrawn_by`; not `drive_code`, not `version`;
    (g) `delete from drive_config_publish` and `truncate drive_config_publish` → `42501`;
    (h) as `prb_read`: `select 1 from drive_config_publish` → `42501`;
    (i) as the superuser: `update drive_config_publish set state = 'withdrawn', withdrawn_by =
<id of SA1>, withdrawn_at = now(), withdrawal_reason = 'sql' where drive_code = 'kp_cons_2024'
and version = 2` → 1 row; exactly 1 new `audit_change` row: `table_name`
    `drive_config_publish`, `operation` `UPDATE`, `db_user` = the superuser name, the old row has
    `state` `approved`, the new row has `state` `withdrawn`, `withdrawn_by`, `withdrawn_at`,
    `withdrawal_reason` `sql`; `chainProblems()` is empty for `audit_event` and `audit_change`;
    (j) as the superuser after (i): `insert` of a `prepared` row for `kp_cons_2024` version 3 → 1
    row (no `23505` of `drive_config_publish_one_in_progress`); the rows of `kp_cons_2024` 2 and
    `wbp_si_2024` 1 are both `withdrawn`;
    (k) as the superuser: `update … set state = 'cancelled'` → `23514`;
    the text of `pg_get_constraintdef` of `drive_config_publish_state_check` has exactly the 8
    states `prepared`, `approved`, `refused`, `awaiting_recheck`, `recheck_refused`, `published`,
    `superseded`, `withdrawn`; `pg_tables.tableowner` of `drive_config_publish` is `prb_owner`.
  - In `drive-config-publish.test.ts`: add `withdrawn_by`, `withdrawn_at`, `withdrawal_reason` to
    `COLUMNS.drive_config_publish` (the exact column list of R1-29).
  - Add `0023_drive_config_withdraw` to each migration name list (find each list with
    `rg -l 0019_candidate_link_reason packages apps`). The name goes after the highest central name
    of the list.
- [ ] **Step 2: run.** `pnpm --filter @prb/db run build && pnpm --filter @prb/db exec vitest run drive-config-withdraw drive-config-publish`.
      Expected: fail. The parts (a) to (e) fail with `42703` (the column `withdrawn_by` does not
      exist) or with the wrong constraint name; the column list of (f), the row of (i), the insert
      of (j) and the state list fail. The name lists fail in their files.
- [ ] **Step 3: commit.** `test(red): TC-R1-56-11 migration 0023 state withdrawn, columns, checks, rights`.
- [ ] **Step 4: code.** Write the migration file. In `apps/api/test/drive-publish-security.test.ts`
      (TC-R1-29-61) and `apps/console/e2e/admin/world.ts` (`grantPublishUpdate`), add the 3 new
      columns to the list of the 11 columns, so that the grant-back gives all 14 columns.
- [ ] **Step 5: run.** `pnpm --filter @prb/db test`, then `pnpm --filter @prb/audit test`,
      `pnpm --filter @prb/summary test`, `pnpm --filter @prb/test-world test`. Expected: pass. Then
      `git diff main --stat -- packages/db/migrations` shows only the new file (see "TDD gaps" G1).
- [ ] **Step 6: commit.** `feat(db): state withdrawn and the withdraw columns of drive_config_publish (R1-56)`.

### Task 2: Store `withdrawVersion`, the 3 fields, prepare again

After Task 1.

**Files:**

- Modify: `packages/drive-config/src/publish/store.ts`, `packages/drive-config/src/publish/types.ts`,
  `packages/drive-config/src/publish-entry.ts`, `packages/drive-config/src/tables.ts`
- Modify: `packages/drive-config/test/publish.test.ts` (1 new `describe`, the existing world)
- Modify: `packages/repo-tests/src/drives-boundaries.test.ts` (the exact export list of
  `@prb/drive-config/publish` gets `withdrawVersion`)

**Interfaces:**

```ts
// types.ts
export type PublishState =
  | 'recorded'
  | 'prepared'
  | 'approved'
  | 'refused'
  | 'awaiting_recheck'
  | 'recheck_refused'
  | 'published'
  | 'superseded'
  | 'withdrawn';
// VersionEntry gets:
//   withdrawnBy: string | null;   withdrawnAt: Date | null;   withdrawalReason: string | null;

// tables.ts, DriveConfigPublishTable gets:
//   withdrawn_by: string | null;  withdrawn_at: Date | null;  withdrawal_reason: string | null;

// store.ts
export async function withdrawVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'withdrawn' }>>;
```

`withdrawVersion`: the `badInput` checks of `refuseVersion` → `lockDrive(trx, driveCode)` →
`contextOf(trx, driveCode, version)` (its refusals `drive_not_found`, `version_not_found` stay) →
when `state` is not `approved`: `invalidState(state)` → `update drive_config_publish set state =
'withdrawn', withdrawn_by = ${actorId}, withdrawn_at = ${now}, withdrawal_reason = ${reason} where
drive_code = ${driveCode} and version = ${version}`. No check of the drive state (D11). No check
that the actor is not the preparer (D9). The function needs the `read committed` level as the other
state changes (`PublishNeedsReadCommitted`). `IN_PROGRESS` does not change.

`prepareVersion`: the state rule accepts `withdrawn` as a start state, as it accepts `refused` and
`recheck_refused` (read the rule in the code; add `withdrawn` where the rule names these states).
The update branch also sets `withdrawn_by = null, withdrawn_at = null, withdrawal_reason = null`
(D13). Its outcome `from` is then `'withdrawn'`.

`listVersions`: the SQL selects the 3 new columns; the map gives the 3 new fields (null for a
version with no publish row).

- [ ] **Step 1: failing tests** in `publish.test.ts`, new
      `describe('withdraw of an approved version (R1-56)')` with the helper
      `const withdraw = (code: string, version: number, actorId = staff.approver, reason = R1) =>
    step((trx) => withdrawVersion(trx, { driveCode: code, version, actorId, reason, now: NOW }))`
      and `const R1 = 'The advertisement is cancelled by order 7/2026'`.
  - `TC-R1-56-01 (store) withdraw moves approved to withdrawn and sets the 3 columns`:
    `publishAll(CODE, 1)`, `prepare(CODE, 2)`, `approve(CODE, 2)`; `withdraw(CODE, 2)` →
    `{ ok: true, state: 'withdrawn' }`; the row: `state` `withdrawn`, `withdrawn_by` =
    `staff.approver`, `withdrawn_at` = `NOW`, `withdrawal_reason` `R1`; `prepared_by`,
    `decided_by`, `content_hash` unchanged; `published_by` null; `listVersions(app, CODE)`: version
    2 has `state` `withdrawn`, `withdrawnBy` the actor, `withdrawnAt` `NOW`, `withdrawalReason`
    `R1`; each other version has the 3 fields null; `listDriveStates(app)`: `kp_cons_2024` has no
    version in progress; `versionOf(CODE)` is 1; `stepEvents()` grew by 1; `fake.calls` is `[]`.
    Also (after `clearPublish()` and the same given steps): `withdraw(CODE, 2, staff.preparer)` →
    `{ ok: true }` (the preparer can withdraw).
  - `TC-R1-56-04 (store) a withdrawn version is prepared again and the 3 columns are cleared`:
    after a withdraw: `approve(CODE, 2)` → `{ ok: false, code: 'invalid_state', state:
'withdrawn' }`; `publish(CODE, 2)` → the same; `prepare(CODE, 2)` → `{ ok: true, state:
'prepared', from: 'withdrawn' }`; the row: `decided_by`, `decided_at`, `withdrawn_by`,
    `withdrawn_at`, `withdrawal_reason` all null; `approve(CODE, 2, staff.preparer)` → the refusal
    `approver_is_preparer`; `approve(CODE, 2)` → `{ ok: true }`. In a second run: after the
    withdraw of version 2, `prepare(CODE, 3)` → `{ ok: true }` (not `version_in_progress`).
  - `TC-R1-56-06 (store) each state that is not approved refuses the withdraw`: a version with no
    row → `invalid_state` with `state: 'recorded'`; `prepared` → `'prepared'`; after
    `refuseVersion` → `'refused'`; version 1 `published` → `'published'`; after a first withdraw, a
    second withdraw → `'withdrawn'`; version `99` → `version_not_found`; drive `zz99` →
    `drive_not_found`; a reason `''` or of 1001 code points → the `badInput` refusal of the store.
    After each refusal: the rows are equal and `stepEvents()` did not grow.
  - `TC-R1-56-07 (store) a drive that is not ready does not stop the withdraw`: as the superuser,
    a publish row `approved` for `t_failed` version 1 (`prepared_by` `staff.preparer`, `decided_by`
    `staff.approver`, the hash of the version); `withdraw('t_failed', 1)` → `{ ok: true, state:
'withdrawn' }`.
  - In `drives-boundaries.test.ts`: add `withdrawVersion` to the exact export list.
- [ ] **Step 2: run.** `pnpm --filter @prb/drive-config run build && pnpm --filter @prb/drive-config exec vitest run publish.test`.
      Expected: fail (`withdrawVersion` is not exported). `pnpm --filter @prb/repo-tests exec
    vitest run drives-boundaries` → fail (the export list).
- [ ] **Step 3: commit.** `test(red): TC-R1-56-01, -04, -06, -07 (store) withdraw of an approved version`.
- [ ] **Step 4: code.** Write the interfaces above. Export `withdrawVersion` from `publish-entry.ts`.
- [ ] **Step 5: run.** `pnpm --filter @prb/drive-config test` and
      `pnpm --filter @prb/repo-tests exec vitest run drives-boundaries`. Expected: pass (the
      coverage gate of the package also passes).
- [ ] **Step 6: commit.** `feat(drive-config): withdraw an approved version, prepare it again (R1-56)`.

### Task 3: Store reads of the export

After Task 2 (same files).

**Files:**

- Create: `packages/drive-config/src/publish/recheck-export.ts`
- Modify: `packages/drive-config/src/publish-entry.ts`, `packages/drive-config/test/publish.test.ts`,
  `packages/repo-tests/src/drives-boundaries.test.ts` (the export list gets the new names)

**Interfaces:**

```ts
export type RecheckExportList = 'not_eligible' | 'fee_changes';
export const RECHECK_EXPORT_BATCH = 1000;

export interface RecheckExportItem {
  applicationId: string;
  status: string;
  channel: string | null;
  ageResult: string | null;
  failedRules: string[]; // [] when the column is null; only the string entries
  oldFeePaise: string | null; // bigint as text
  oldFeeCode: string | null;
  newFeePaise: string | null; // bigint as text
  newFeeCode: string | null;
  differencePaise: string | null; // bigint as text
}

/** The newest re-check list of the version and the count of its entries of 1 kind. */
export async function findRecheckExport(
  db: Db,
  driveCode: string,
  version: number,
  list: RecheckExportList,
): Promise<Outcome<{ recheckId: string; rows: number }>>;

/** 1 keyset batch of the entries of 1 kind, in the order of application_id collate "C". */
export async function readRecheckExportItems(
  db: Db,
  input: { recheckId: string; list: RecheckExportList; afterId: string | null; limit: number },
): Promise<RecheckExportItem[]>;
```

`findRecheckExport`: the same drive lookup, version lookup and list lookup as `readRecheck` (copy
its refusal order: `drive_not_found`, `version_not_found`, `recheck_not_found`); the newest list is
`order by id desc limit 1` for (`drive_code`, `to_version`), in each state of the list (D3); then
`select count(*)::int … from drive_config_recheck_item where recheck_id = … and kind = …`. The kind
is a parameter: `not_eligible` → `'not_eligible'`, `fee_changes` → `'fee_change'`.

`readRecheckExportItems`: 1 `sql` template. `afterId` null: no keyset condition. Else:
`and application_id collate "C" > ${afterId} collate "C"`. Always `order by application_id collate
"C" limit ${limit}`. Never `offset`. The bigint columns are read as text (`::text`). `limit` must be
an integer from 1 to 1000, else the function throws a `RangeError` (a code error, not a user error).
Use the column names of `0012` (read the file; `readRecheck` selects the same columns).

Both functions take the executor of the caller. The API calls them in 1 read-only repeatable-read
transaction, so the count and the batches see 1 snapshot. The functions write nothing and take no
lock.

- [ ] **Step 1: failing tests** in `publish.test.ts`, new
      `describe('reads of the re-check export (R1-55)')`:
  - `TC-R1-55-03 (store) the count and the entries of each kind; a kind with 0 entries`: the `G3`
    steps (`publishAll(CODE, 1)`, `prepare`, `approve`, `publish(CODE, 2)`);
    `findRecheckExport(app, CODE, 2, 'fee_changes')` → `{ ok: true, recheckId: <id text of the list
row>, rows: 4 }`; `'not_eligible'` → `rows: 0`; `readRecheckExportItems(app, { recheckId, list:
'fee_changes', afterId: null, limit: 1000 })` → 4 items `A-0001`, `A-0003`, `A-0004`, `A-0005`
    with `oldFeePaise` `'17000'` (`'19300'` for `A-0005`), `newFeePaise` `'18000'` (`'20300'`),
    `differencePaise` `'1000'`, `oldFeeCode` null, `newFeeCode` null, `channel` `online` (`esahaj`
    for `A-0005`); `'not_eligible'` → `[]`.
  - `TC-R1-55-04 (store) keyset batches with no offset`: `fake.set(CODE, manyApplications())` (2501
    entries), the `G3` steps; `rows` 2501; read with `limit` 1000 and `afterId` null, `B-01000`,
    `B-02000` → 1000, 1000, 501 items; the IDs in order `B-00001` to `B-02501`, each 1 time; the
    first item of batch 2 is `B-01001`; `limit` 0 and 1001 → `RangeError`.
  - `TC-R1-55-05 (store) the order is collate "C"`: after the `G3` steps, as the superuser: the old
    list set to `stale` and 1 new list row for (`kp_cons_2024`, 2) in the state
    `awaiting_approval` with the 5 items of `GS` of the test-case file; `findRecheckExport` gives
    the ID of the new list; `fee_changes` IDs in order `A-5`, `B-4`, `a-3`; `a-3` has
    `differencePaise` `'-1000'`; `B-4` has `newFeeCode` `'＝1'` and `differencePaise` null;
    `not_eligible` in order `-A1`, `A-2`; `-A1` has `failedRules` `['@x', '+y']`.
  - `TC-R1-55-06 (store) the newest list in each state; no list`: `findRecheckExport` gives `rows`
    4 after `approveList` (list `approved`) and, in a second run, after `refuseList` (list
    `refused`); version 1 (first publish) and version 3 (no publish row) →
    `{ ok: false, code: 'recheck_not_found' }`; version `99` → `version_not_found`; drive `zz99` →
    `drive_not_found`.
  - In `drives-boundaries.test.ts`: add `RECHECK_EXPORT_BATCH`, `findRecheckExport`,
    `readRecheckExportItems` to the exact export list.
- [ ] **Step 2: run.** `pnpm --filter @prb/drive-config run build && pnpm --filter @prb/drive-config exec vitest run publish.test`.
      Expected: fail (the names are not exported). `pnpm --filter @prb/repo-tests exec vitest run
    drives-boundaries` → fail.
- [ ] **Step 3: commit.** `test(red): TC-R1-55-03 to -06 (store) reads of the re-check export`.
- [ ] **Step 4: code.** Write `recheck-export.ts`. Export the 3 names and the 2 types from
      `publish-entry.ts`.
- [ ] **Step 5: run.** `pnpm --filter @prb/drive-config test` and
      `pnpm --filter @prb/repo-tests exec vitest run drives-boundaries`. Expected: pass.
- [ ] **Step 6: commit.** `feat(drive-config): keyset reads of a re-check list for the export (R1-55)`.

### Task 4: Shared CSV cell rule, the re-check CSV lines

Parallel: Group A.

**Files:**

- Modify: `docs/superpowers/plans/items/R1-55-56-recheck-download-withdraw.test-cases.md` (edit E1)
- Create: `apps/api/src/common/csv.ts`, `apps/api/src/common/response-stream.ts`
- Modify: `apps/api/src/audit-view/csv.ts`, `apps/api/src/audit-view/audit-export.service.ts`
- Create: `apps/api/src/drive-publish/recheck-csv.ts`, `apps/api/test/recheck-csv.unit.test.ts`

**Interfaces:**

```ts
// apps/api/src/common/csv.ts  (moved from audit-view/csv.ts, no change of the code)
//   CSV_BOM, csvCell, csvLine, csvFileStart: the exact signatures of today.
//   FORMULA_START and NEEDS_QUOTES stay private constants of this file.

// apps/api/src/common/response-stream.ts  (moved from audit-export.service.ts, no change)
//   closedCheck(res), writable(res, isClosed): the exact signatures of today.

// apps/api/src/drive-publish/recheck-csv.ts
// (the 2 types are in Task 3; until Task 3 merges, declare the 2 types in this file with the same
//  shape and replace them with the import in Task 5)
import type { RecheckExportItem, RecheckExportList } from '@prb/drive-config/publish';
export const NOT_ELIGIBLE_HEADER = [
  'application_id',
  'status',
  'age_result',
  'failed_rules',
] as const;
export const FEE_CHANGES_HEADER = [
  'application_id',
  'status',
  'channel',
  'old_fee_paise',
  'old_fee_code',
  'new_fee_paise',
  'new_fee_code',
  'difference_paise',
] as const;
export function recheckCsvStart(list: RecheckExportList): string; // CSV_BOM + header line
export function recheckCsvLine(list: RecheckExportList, item: RecheckExportItem): string;
export function recheckExportFileName(
  driveCode: string,
  version: number,
  list: RecheckExportList,
): string;
```

`audit-view/csv.ts` keeps its header constants and its event and change line functions, imports the
generic functions from `../common/csv.js` and exports them again
(`export { CSV_BOM, csvCell, csvLine, csvFileStart } from '../common/csv.js'`), so that no other
import of R1-28 changes.

`recheckCsvLine`:

- `not_eligible`: `csvCell(applicationId)`, `csvCell(status)`, `csvCell(ageResult)`,
  `csvCell(failedRules.join(';'))`.
- `fee_changes`: `csvCell(applicationId)`, `csvCell(status)`, `csvCell(channel)`,
  `integerCell(oldFeePaise)`, `csvCell(oldFeeCode)`, `integerCell(newFeePaise)`,
  `csvCell(newFeeCode)`, `integerCell(differencePaise)`.
- `integerCell(value: string | null)` (private): null → `''`; a text that matches
  `^-?[0-9]{1,19}$` → the text as it is (L1); each other text → `csvCell(value)` (a value that is
  not an integer text gets the full rule; this path is for defence only).
- The cells are joined with `,` and end with `\r\n`. Use `csvLine` only if it takes cells that are
  already made; if `csvLine` calls `csvCell` on each cell, join the cells in this file with the same
  line end. Do not copy the formula rule.

`recheckExportFileName('kp_cons_2024', 2, 'fee_changes')` →
`recheck-kp_cons_2024-v2-fee-changes.csv`; `not_eligible` → `…-not-eligible.csv`.

- [ ] **Step 1: edit the test-case file (E1, lead decision L1).** In TC-R1-55-01, column "Then":
      old `` `A-0003,submitted,online,17000,,16000,,'-1000\r\n` (the R1-28 rule gives the `'`; see Q1) ``
      → new `` `A-0003,submitted,online,17000,,16000,,-1000\r\n` (lead decision L1: an integer column gets no `'`) ``.
      Commit: `docs(test-cases): TC-R1-55-01 integer cells have no leading quote (lead decision L1)`.
- [ ] **Step 2: failing tests** in `recheck-csv.unit.test.ts`:
  - `TC-R1-55-01 the file start, the lines and the file names of the re-check CSV`:
    `Buffer.from(recheckCsvStart('not_eligible'))` starts with the bytes `EF BB BF`, then the text
    `application_id,status,age_result,failed_rules\r\n`; `recheckCsvStart('fee_changes')` is the
    BOM and
    `application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise\r\n`;
    the 5 lines of the test case, each `toBe` the exact text:
    `A-0003,submitted,over_age,age;domicile_ur\r\n`; `A-0009,draft,unknown,\r\n`;
    `A-0001,submitted,online,17000,,18000,,1000\r\n`;
    `A-0002,submitted,online,2000,,,no_fee_rule,\r\n`;
    `A-0003,submitted,online,17000,,16000,,-1000\r\n`; the 2 file names.
    More assertions of the same `it` (the text columns keep the R1-28 rule): `applicationId`
    `-A1` → the cell `'-A1`; `ageResult` `=HYPERLINK("http://evil.example","x")` → the raw cell
    `"'=HYPERLINK(""http://evil.example"",""x"")"`; `failedRules` `['@x', '+y']` → `'@x;+y`;
    `newFeeCode` `＝1` → `'＝1`; `oldFeeCode` `a,"b"` → `"a,""b"""`; `differencePaise` `=1+1`
    (not an integer text) → `'=1+1`.
    Source check: read each `.ts` file under `apps/api/src`: the text `FORMULA_START` with `new
Set` is in exactly 1 file, `common/csv.ts`; `drive-publish/recheck-csv.ts` imports `csvCell`
    from `../common/csv.js`.
- [ ] **Step 3: run.** `pnpm --filter @prb/api exec vitest run recheck-csv.unit`. Expected: fail
      (the module `../src/drive-publish/recheck-csv.js` does not exist).
- [ ] **Step 4: commit.** `test(red): TC-R1-55-01 lines and file names of the re-check CSV`.
- [ ] **Step 5: code.** Move the generic CSV code and the 2 stream helpers (a pure move; see "TDD
      gaps" G3). Write `recheck-csv.ts`.
- [ ] **Step 6: run.** `pnpm --filter @prb/api exec vitest run recheck-csv.unit audit-view-csv.unit audit-view-export`
      and `pnpm --filter @prb/repo-tests test`. Expected: pass (the R1-28 tests are the safety net
      of the move; the import-boundary tests accept `apps/api/src/common`).
- [ ] **Step 7: commit.** `feat(api): shared CSV cell rule and the lines of the re-check CSV (R1-55)`.

### Task 5: API route 12, the export

After Tasks 3 and 4. Parallel with Task 7 (Group B).

**Files:**

- Modify: `docs/superpowers/plans/items/R1-55-56-recheck-download-withdraw.test-cases.md` (edit E2)
- Create: `apps/api/src/drive-publish/recheck-export.service.ts`
- Modify: `apps/api/src/drive-publish/drive-publish.controller.ts`, `drive-publish.module.ts`,
  `drive-publish.service.ts` (only to export the function that maps a `Refusal` to a
  `CodedHttpException` and `checkDriveCode`)
- Create: `apps/api/test/recheck-export.test.ts`, `apps/api/test/recheck-export-world.ts`
- Modify: `apps/api/test/drive-publish-security.test.ts` (the list `ROUTES` of TC-R1-29-55 gets
  route 12)

**Interfaces:**

```ts
// recheck-export.service.ts
@Injectable()
export class RecheckExportService {
  /** Checks the input, writes the audit event, then streams the file. */
  async stream(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    query: Partial<Record<'list', string>>,   // the result of queryOf(req, ['list'])
    res: Response,
  ): Promise<void>;
}

// drive-publish.controller.ts
@Get(':driveCode/versions/:version/recheck/export')
@RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
async recheckExport(@Req() req, @Param('driveCode') driveCode: string,
  @Param('version') version: string, @Res() res: Response): Promise<void>;
//   body: this.exports.stream(callOf(req), driveCode, version, queryOf(req, ['list']), res)

// apps/api/test/recheck-export-world.ts (test helpers on PublishWorld)
export const exportPath: (list: string, code?: string, version?: string) => string;
export function gx(w: PublishWorld): Promise<{ recheckId: string }>; // G2, fake = B-00001..B-02500, SA1 publishes 2
export function gs(w: PublishWorld): Promise<{ recheckId: string }>;
export function gl(w: PublishWorld): Promise<{ recheckId: string }>;
export function addFeeItems(w: PublishWorld, input: { recheckId: string; prefix: string;
  count: number; digits: number; codeLength: number }): Promise<void>;  // generate_series, superuser
export function exportEvents(w: PublishWorld): Promise<AuditEventRow[]>;
```

Use the decorators, `callOf(req)` and `queryOf(req, keys)` as the other routes of the controller use
them (copy their exact forms). Register `RecheckExportService` in `drive-publish.module.ts`.

The service, in this sequence (model: `apps/api/src/audit-view/audit-export.service.ts`):

1. Input checks 2 to 5 of the section "API contract" (check 1 is `queryOf` in the controller):
   `checkDriveCode(driveCode)` → `listDriveStates(this.central)` and a compare in memory (`404
drive_not_found`) → `versionNumber(versionText)` → the value of `query.list` (`400`).
2. `const isClosed = closedCheck(res)`.
3. Open 1 transaction on `this.central` (the staff pool):
   `.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(async (trx) => { … })`.
   In it: `findRecheckExport(trx, driveCode, version, list)`. A refusal throws the
   `CodedHttpException` that `drive-publish.service.ts` makes for the refusal (use its function; do
   not copy the `STATUS` map).
4. Still in the callback, on a **second** connection: `withAudit(this.runtime.db,
call.auditOf({ action: 'drive_config.recheck_exported', objectType: 'drive_config', objectId:
`${driveCode}/${String(version)}`, newValue: { list, rows, fileName, recheckId } }), noWork)`. It
   commits before step 5. An error here gives `500` with no CSV byte and no header of the file.
5. Set the 4 headers, the status `200`, write `recheckCsvStart(list)`; set `started = true`.
6. Loop: `readRecheckExportItems(trx, { recheckId, list, afterId, limit: RECHECK_EXPORT_BATCH })`;
   write each line with `recheckCsvLine`; after each batch `await writable(res, isClosed)`; stop when
   the client is closed or the batch has fewer than 1000 items; `afterId` = the last
   `applicationId`. Count `rowsSent`.
7. `res.end()`.

Errors: before `started`: 1 log line `recheck_export_failed` with `requestId`, `accountId`,
`driveCode`, `version`, `list`, `rowsSent: 0`, `errorCode` (through the existing `errorFields`),
then the error goes to the filter (`500 internal_error`). A `CodedHttpException` writes no log
line. After `started`: the same log line with the real `rowsSent`, then `res.destroy()`; nothing
more is written. A closed client is not an error: no log line, the transaction ends, the function
returns. The log line never has an item value, a CSV line or a header value (L4).

The transaction ends in each path (the `execute` callback returns or throws), so no session stays
`idle in transaction`.

- [ ] **Step 1: edit the test-case file (E2, lead decision L1).** In TC-R1-55-05, column "Then":
      old `` `a-3` `difference_paise` `'-1000` (Q1) `` → new
      `` `a-3` `difference_paise` `-1000` (lead decision L1: no `'` in an integer column) ``.
      Commit: `docs(test-cases): TC-R1-55-05 integer cells have no leading quote (lead decision L1)`.
- [ ] **Step 2: failing tests** in `recheck-export.test.ts` (`usePublishWorld()` 1 time for the
      file; `w.reset()` before each test; `parseCsv`, `dataRows`, `openGet`, `rawGet` of
      `apps/api/test/audit-csv.ts`; `statementsOf` and `logRecords` as
      `drive-publish-security.test.ts`). Expected time of the file: less than 3 minutes.
  - `TC-R1-55-02 the fee list of G3 as a CSV file`: `g3()`, `PA1`, `GET exportPath('fee_changes')`
    → `200`; the 4 headers with the exact values (`content-disposition`
    `attachment; filename="recheck-kp_cons_2024-v2-fee-changes.csv"`); no `set-cookie`; the body
    bytes are exactly the BOM, the fee header line and the 4 lines
    `A-0001,submitted,online,17000,,18000,,1000\r\n`, `A-0003,submitted,online,17000,,18000,,1000\r\n`,
    `A-0004,draft,online,17000,,18000,,1000\r\n`, `A-0005,submitted,esahaj,19300,,20300,,1000\r\n`;
    the body has no `Sk. Rahaman`, `শেখ রহমান`, `1993-06-15`, `mobile`, `values`.
  - `TC-R1-55-03 the not-eligible list of GA, and a list with 0 entries`: `GA` as TC-R1-29-47
    (`replaceVersion` with the `K2A` files, then the `g3()` steps; restore after the test); `SA1`;
    `not_eligible` → `200`, the file name `recheck-kp_cons_2024-v2-not-eligible.csv`, the body: the
    BOM, `application_id,status,age_result,failed_rules\r\n`, `A-0003,submitted,over_age,age\r\n`,
    `A-0005,submitted,over_age,age\r\n`; `fee_changes` → `200`, the body is only the BOM and the fee
    header line; 2 new events with `new_value.rows` 2, then 0.
  - `TC-R1-55-04 all 2500 entries in batches of 1000 with a keyset`: `gx(w)`, `PA1`; route 9 →
    `feeChangedCount` 2500 and `feeChanges.length` 1000; the export → 2500 data lines, the IDs
    `B-00001` to `B-02500` in order, each 1 time, data line 1001 starts with `B-01001,`; the
    statement log of the request: the item reads (statements that select from
    `drive_config_recheck_item` with `order by application_id`) are 3 or 4; each has `limit` with
    the parameter 1000; each from the second has a condition `application_id collate "C" >`; none
    has `offset`; no select of item rows of the request has no `limit` (the `count(*)` statement is
    not an item read).
  - `TC-R1-55-05 the order is collate "C", formula cells and RFC 4180 quotes`: `gs(w)`, `SA1`;
    parse each body with `parseCsv` after the BOM. `not_eligible`: rows `-A1`, `A-2`; row 1 cells
    `'-A1`, `submitted`, `'=HYPERLINK("http://evil.example","x")`, `'@x;+y`; the raw body holds
    `"'=HYPERLINK(""http://evil.example"",""x"")"`; row 2 `A-2`, `submitted`, `over_age`,
    `age;domicile_ur`. `fee_changes`: rows `A-5`, `B-4`, `a-3`; `A-5` `old_fee_code` cell
    `a,"b"` (raw `"a,""b"""`); `B-4` `new_fee_code` `'＝1`, `difference_paise` `''`; `a-3`
    `difference_paise` `-1000` (no `'`), `old_fee_paise` `17000`, `new_fee_paise` `16000`. Each row
    has 4 or 8 cells. Route 9 of the same list gives `=HYPERLINK("http://evil.example","x")` and
    `-A1` with no `'`.
  - `TC-R1-55-06 the newest list in each state; no list`: (a) `g3()` → `200`, the 4 data lines of
    TC-R1-55-02; (b) after `PA1` approves the re-check → the same; (c) a new `g3()`, `PA1` refuses
    with a reason → the same; (d) a new `g3()`, the steps (a) and (b) of TC-R1-29-86 (`fake.set`
    with `A-0008`, `SA1` publishes again) → 5 data lines `A-0001`, `A-0003`, `A-0004`, `A-0005`,
    `A-0008`, and the `recheckId` of the event is the ID of the new list row. Version 1 and
    version 3: `404` exactly `{ error: 'recheck_not_found', requestId }`, `content-type`
    `application/json; charset=utf-8`, no `content-disposition`, no new event.
  - `TC-R1-55-07 the exact query and the input order` (`it.each` over the 14 parts of the test
    case): (a) no query, (b) `?list=`, (c) `?list=fee_change`, (d) `?list=NOT_ELIGIBLE`, (e)
    `?list=fee_changes&list=fee_changes`, (f) `?list=fee_changes&format=csv`, (g)
    `?List=fee_changes`, (h) `?list=fee_changes%27--` → each `400` exactly `{ error: 'bad_request',
requestId }`; (i) `zz99`, (j) `kp_cons_2024'--` (URL-encoded), (k) `zz99` with `?list=bad`, (n)
    `zz99` with the version `abc` → each `404` exactly `{ error: 'drive_not_found', requestId }`;
    no line of the statement log of these 4 requests (statement text and parameter text) holds
    `zz99` or `'--`; the request of (j) makes no statement of the export (only the statements of
    the guard); (l) the versions `02`, `0`, `1000000`, `abc` with `kp_cons_2024` → `400`; (m)
    version `7` → `404` exactly `{ error: 'version_not_found', requestId }`. Each answer:
    `content-type` `application/json; charset=utf-8`, `cache-control` `no-store`, no
    `content-disposition`; the body has no `select`, no stack line, no BOM. The audit counts are
    unchanged.
  - `TC-R1-55-08 the permission is checked on the server`: `g3()`; `SA1`, `PA1` → `200` with the
    body of TC-R1-55-02; no cookie, `SN` (step 1 only), `VO1` → `401` exactly
    `{ error: 'unauthorized', requestId }`; `SM` → `403` `password_change_required`; `PU1` (grant
    `helpdesk.search` and a forged grant row `config.read`, as the forged row of the R1-29 security
    test) → `403` exactly `{ error: 'forbidden', requestId }`. No refused body holds `A-000`,
    `application_id`, `config.read` or `rows`. Exactly 2 new `audit_event` rows.
  - `TC-R1-55-09 the audit event is committed before the first byte`: `g3()`, `PA1` from `IPA`;
    open the request with `openGet`, read the headers and the first chunk, stop reading; on a
    second connection: exactly 1 new `audit_event`: `action` `drive_config.recheck_exported`,
    `object_type` `drive_config`, `object_id` `kp_cons_2024/2`, `old_value` null, `new_value`
    exactly `{ list: 'fee_changes', rows: 4, fileName: 'recheck-kp_cons_2024-v2-fee-changes.csv',
recheckId: '<id of the list row>' }`, `expectActor` of `PA1` from `IPA`; the JSON text of the
    event row has no `A-000`, `17000`, `18000`; 0 new `audit_change`; then read the rest: the count
    of data lines equals `rows`; the chain check gives `ok`.
  - `TC-R1-55-10 no file when the audit event cannot be written`: `g3()`; as the superuser a
    trigger `before insert on audit_event for each row when (new.action =
'drive_config.recheck_exported')` that runs `raise exception using errcode = '42501'` (drop it
    in `finally`); `SA1` → `500` exactly `{ error: 'internal_error', requestId }`, JSON content
    type, no `content-disposition`; the body has no BOM, no `42501`, no `audit_event`, no `select`;
    exactly 1 log line `recheck_export_failed` with the `requestId` of the answer and `errorCode`
    `42501`; no log line of the request has `A-000`; no new `audit_event`; 2 s later
    `select count(*) from pg_stat_activity where usename = 'prb_app' and state = 'idle in
transaction'` is 0.
  - In `drive-publish-security.test.ts`: add route 12 to `ROUTES` (TC-R1-29-55; the expected
    answers of that test do not change).
- [ ] **Step 3: run.** `pnpm --filter @prb/api exec vitest run recheck-export.test`. Expected: fail
      (`404` of the router for each request).
- [ ] **Step 4: commit.** `test(red): TC-R1-55-02 to -10 download of a re-check list`.
- [ ] **Step 5: code.** Write the service, the controller method and the module registration.
- [ ] **Step 6: run.** `pnpm --filter @prb/api exec vitest run recheck-export.test drive-publish`.
      Expected: pass.
- [ ] **Step 7: commit.** `feat(api): CSV download of a full re-check list (R1-55)`.

### Task 6: Export stream, snapshot, log, limit of running exports

After Task 5.

**Files:**

- Modify: `apps/api/src/drive-publish/recheck-export.service.ts`
- Create: `apps/api/test/recheck-export-stream.test.ts`

**Interfaces:**

```ts
/** At most this number of export streams run in 1 API process at the same time (P9). */
export const RECHECK_EXPORT_MAX_RUNNING = 2;
/** The value of Retry-After of the 429 answer, in seconds. */
export const RECHECK_EXPORT_RETRY_SECONDS = 5;
```

The service has a private counter. After the input checks and before the transaction: when the
counter is `RECHECK_EXPORT_MAX_RUNNING`, set the header `Retry-After: 5` and throw
`CodedHttpException(429, 'too_many_requests')` (the code exists in `@prb/http`; copy the way
`audit-export.service.ts` sets `Retry-After`). Else add 1; subtract 1 in a `finally` that runs in
each path (end, error, closed client). A `429` writes no audit event.

- [ ] **Step 1: failing tests** in `recheck-export-stream.test.ts` (`usePublishWorld()` 1 time; the
      `listen()` pattern, the slow read and the RSS helper of `audit-view-export-stream.test.ts`;
      test timeout `300_000` for each `it`). Expected time of the file: 3 to 4 minutes (the 100,000
      row case is about 60 s: the insert about 15 s and the slow read about 20 s).
  - `TC-R1-55-11 a list of 100,004 entries is streamed from 1 read-only snapshot`: `g3()`;
    `addFeeItems(w, { recheckId, prefix: 'C-', count: 100_000, digits: 6, codeLength: 1000 })` (edit
    E6: each new item has a `new_fee_code` of 1000 characters `x`, so the file is about 100 MB and
    the socket buffers cannot hold it); `SA1`; note the RSS of the process after `global.gc`; start
    the export; the first body byte comes in less than 3 s; read 64 KiB each 10 ms and read the RSS
    each 250 ms: never more than 64 MiB above the noted value; count the lines while reading (do
    not keep the body in the test): 100,004 data lines, each ID 1 time, in "C" order (`A-…` before
    `C-…`); the statement log: exactly 1 transaction start of the request with `isolation level
repeatable read` and `read only`, and each item read of the request is between this start and
    its `commit`; after the end `pg_stat_activity` has no `prb_app` session `idle in transaction`.
  - `TC-R1-55-12 an error after the first byte: 1 log line, the response is destroyed`: `gl(w)`;
    `addFeeItems(w, { recheckId, prefix: 'LOGR-', count: 3000, digits: 5, codeLength: 8000 })`
    (edit E6: about 24 MB); `SA1`; read the first chunk; as the superuser `select
pg_terminate_backend(pid) from pg_stat_activity where usename = 'prb_app' and state <> 'idle'
and query like '%drive_config_recheck_item%'`; read on: the body ends with a socket error or a
    short chunked body; fewer than 3002 data lines; the bytes that came have no `{"error"`; exactly
    1 log line `recheck_export_failed` with `requestId`, `driveCode` `kp_cons_2024`, `version` 2,
    `list` `fee_changes` and a number `rowsSent`; no log line of `M` from the start of the request
    holds `LOGQ-`, `LOGR-`, `7654321`, `7654999`, `ruleq_zz`, `ageq_zz`; exactly 1 event
    `drive_config.recheck_exported`; 5 s later no `prb_app` session is `idle in transaction`.
  - `TC-R1-55-13 no candidate value in the log on the success path and on a stopped download`:
    `gl(w)`, `SA1`; (a) both lists read to the end: `200`, the bodies hold `LOGQ-7731`,
    `LOGQ-7732`, `LOGQ-7733`; (b) `addFeeItems` with `count` 3000 and `codeLength` 8000 (edit E6),
    read 1 chunk, `socket.destroy()`, wait 1 s; no log line with a `stack`; no line with the status
    500; no `recheck_export_failed` line for (b); for (a) and (b): no log line holds `LOGQ-`,
    `LOGR-`, `ageq_zz`, `ruleq_zz`, `7654321`, `7654999`, `application_id,` or `X-Amz-Signature`;
    each request log line of these requests has exactly the keys that the request log test of R1-07
    expects (path, status, time, request ID).
  - `TC-R1-55-14 a download is 1 snapshot; a publish is not blocked; a repeated download`:
    `gx(w)`; as the superuser with the guard off (`w.base.pg.guardOff(CENTRAL, …)`): `update
drive_config_recheck_item set old_fee_code = repeat('x', 8000) where recheck_id = <id>` (edit
    E6: about 20 MB, so the stream is open when the publish runs); `fake.set` with 1 more
    application `B-02501`; (a) `PA1` starts the export and reads 1 KiB each 20 ms for 2 s; then
    `SA1` publishes version 2 again → `200` in less than 10 s, while the download is not at its
    end; then read the download fast to the end: 2500 data lines, no `B-02501`; its event has
    `rows` 2500 and the `recheckId` of the old list; (b) `PA1` sends the export 2 times in sequence:
    both `200`, the 2 bodies byte-equal (compare SHA-256), 2501 data lines each; 2 more events with
    `rows` 2501 and the `recheckId` of the new list; the rows of `drive_config_recheck` and
    `drive_config_recheck_item` are equal before and after the 2 downloads of (b).
  - `TC-R1-55-20 (proposed, C1) at most 2 exports run at the same time`: the world of
    TC-R1-55-14 (padded items); 2 requests that do not read their bodies; a third request →
    `429` exactly `{ error: 'too_many_requests', requestId }`, the header `retry-after` `5`, JSON
    content type, no `content-disposition`, no new `audit_event` for it; `GET /admin/v1/drives` at
    this time → `200` (the staff pool is not full); close the 2 open requests; 1 s later a new
    export → `200`.
- [ ] **Step 2: run.** `pnpm --filter @prb/api exec vitest run recheck-export-stream`. Expected:
      TC-R1-55-20 fails (the third request gives `200`). TC-R1-55-11 to -14 show the behaviour of
      Task 5; a case that passes at once is in "TDD gaps" G4. A case that fails shows a defect of
      Task 5: correct it in step 4.
- [ ] **Step 3: commit.** `test(red): TC-R1-55-11 to -14, -20 stream, snapshot, log and limit of the re-check download`.
- [ ] **Step 4: code.** Add the counter and the `429`. Correct each defect that the stream cases
      found.
- [ ] **Step 5: run.** `pnpm --filter @prb/api exec vitest run recheck-export`. Expected: pass.
- [ ] **Step 6: commit.** `feat(api): limit of running re-check downloads (R1-55)`.

### Task 7: API route 13, the withdraw, and the read fields

After Task 2. Parallel with Task 5 (Group B).

**Files:**

- Modify: `apps/api/src/drive-publish/drive-publish.controller.ts`, `drive-publish.service.ts`,
  `drive-publish.dto.ts`
- Create: `apps/api/test/drive-withdraw.test.ts`
- Modify: `apps/api/test/publish-world.ts` (helper `withdrawAs`),
  `apps/api/test/drive-publish-read.test.ts` (`ENTRY_KEYS`),
  `apps/api/test/drive-publish-security.test.ts` (`ROUTES` gets route 13)

**Interfaces:**

```ts
// drive-publish.dto.ts: VersionItem gets
//   withdrawnBy: Person | null;  withdrawnAt: string | null;  withdrawalReason: string | null;
// (Person = the type of decidedBy today.)

// drive-publish.controller.ts
@Post(':driveCode/versions/:version/withdraw')
@RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
withdraw(@Req() req, @Param('driveCode') driveCode: string, @Param('version') version: string,
  @Body() body: ReasonBody): Promise<{ driveCode: string; version: number; state: 'withdrawn' }>;
// (the status 200 and the decorators as the refuse route has them)

// drive-publish.service.ts
withdraw(call: PublishCall, driveCode: string, versionText: string, body: ReasonBody):
  Promise<{ driveCode: string; version: number; state: 'withdrawn' }>;

// publish-world.ts
withdrawAs(name: StaffName, version: number, reason: string, code?: string): Promise<TestResponse>;
// (the name type and the response type of prepareAs)
```

The service method: `checkDriveCode` → `versionNumber` → `requiredReason` → `this.change(call,
driveCode, version, <audit action: action 'drive_config.withdrawn', objectType 'drive_config',
objectId `<code>/<version>`, oldValue { state: 'approved' }, newValue { state: 'withdrawn' }, reason,
reasonRequired: true>, (trx) => withdrawVersion(trx, { driveCode, version, actorId, reason, now }))`.
Copy the exact form of `change()` and of the refuse method (the names of the fields of `PublishCall`
are in the code). The controller calls `noQuery(req)` first. `guarded()` gives the log line
`config_publish_failed` with no reason text. `versionList` and the version view fill the 3 new
fields; the name comes from `findStaffById`, as for `decidedBy`.

- [ ] **Step 1: failing tests** in `drive-withdraw.test.ts` (`usePublishWorld()` 1 time;
      `w.reset()` and `g2()` before each test; `R1 = 'The advertisement is cancelled by order
    7/2026'`). Expected time of the file: less than 4 minutes.
  - `TC-R1-56-01 withdraw of an approved version writes the row and the audit rows`: `g2()`, `SA3`
    from `IPA` → `200` exactly `{ driveCode: 'kp_cons_2024', version: 2, state: 'withdrawn' }`,
    `cache-control` `no-store`; the row of version 2: `state` `withdrawn`, `withdrawn_by` = `SA3`,
    `withdrawn_at` = the time of `M`, `withdrawal_reason` = `R1`, and `prepared_by` (`SA1`),
    `decided_by` (`SA2`), `content_hash`, `published_by` null, `refusal_reason` null equal to
    before; exactly 1 new `audit_event`: `action` `drive_config.withdrawn`, `object_type`
    `drive_config`, `object_id` `kp_cons_2024/2`, `old_value` `{ state: 'approved' }`, `new_value`
    `{ state: 'withdrawn' }`, `reason` `R1`, `expectActor` of `SA3` from `IPA`; 1 or more new
    `audit_change` rows with `table_name` `drive_config_publish`, `db_user` `prb_app` and the
    `event_id` of the event; the chain check gives `ok`; version 1 is `published`;
    `listReadyDrives(w.appDb())` gives `kp_cons_2024` version 1 before and after; `fake.calls` is
    `[]`; no `drive_config_recheck` row.
  - `TC-R1-56-02 the preparer or the approver can withdraw; 1 person is enough`: (a) `g2()`, `SA1`
    → `200`, `withdrawn_by` = `SA1`; (b) a new `g2()`, `SA2` → `200`, `withdrawn_by` = `SA2`;
    neither body has `approver_is_preparer`; exactly 1 `audit_event` for each.
  - `TC-R1-56-03 a withdrawn version is not in progress; the read routes give the 3 fields`:
    (a) `SA1` prepares 3 → `409` exactly `{ error: 'version_in_progress', version: 2, requestId }`;
    (b) `SA3` withdraws; (c) `GET /admin/v1/drives`: the `kp_cons_2024` entry has `inProgress` null
    and `publishedVersion` 1; the version list: version 2 `state` `withdrawn`, `withdrawnBy`
    exactly `{ id: <id of SA3>, name: 'সৌরভ পাল' }`, `withdrawnAt` = the time of (b),
    `withdrawalReason` `R1`; versions 3 and 1: the 3 fields null; the view of version 2: the same 3
    values; the view of version 1: null; (d) `SA1` prepares 3 → `200` `{ …, state: 'prepared' }`;
    the drive list then has `inProgress` `{ version: 3, state: 'prepared' }`.
  - `TC-R1-56-04 a withdrawn version needs a new 2-person approval`: after the withdraw by `SA3`:
    (a) `SA2` approves 2 (right hash), `SA1` publishes 2, `SA2` refuses 2 with a reason → each
    `409` exactly `{ error: 'invalid_state', state: 'withdrawn', requestId }`, `nothingChanged`;
    (b) `SA1` prepares 2 → `200`, `state` `prepared`; the row: `prepared_by` `SA1`, a new
    `prepared_at`, and `decided_by`, `decided_at`, `withdrawn_by`, `withdrawn_at`,
    `withdrawal_reason` null; 1 `audit_event` `drive_config.prepared` with `old_value`
    `{ state: 'withdrawn' }`; the version list has the 3 fields null; (c) `SA1` approves → `403`
    `approver_is_preparer`; (d) `SA3` approves → `200` `approved`; (e) `SA1` publishes → `200`
    `awaiting_recheck`.
  - `TC-R1-56-05 the reason: limits, no trim, Bengali (Review Focus line 4)`: (a) `{}`, (b)
    `{ reason: '' }`, (c) `{ reason: ' \n\t ' }` → `422` exactly `{ error: 'reason_required',
requestId }`; (f) 1001 times `ক` → `422` `reason_too_long`; (g) `5`, (h) `null`, (i) `['x']`,
    (j) `{ reason: 'x', state: 'withdrawn' }`, (l) the raw body `not json` with `Content-Type:
application/json` → `400` `bad_request`; each refused request: `nothingChanged`, no
    `audit_event`. (d) `'x'` → `200`, `[...withdrawal_reason].length` 1 and the same for
    `audit_event.reason`; a new `g2()`; (e) 1000 times `ক` → `200`, 1000 code points; a new `g2()`;
    (k) `'  বিজ্ঞাপন বাতিল, Order 7/2026  '` → `200`; `withdrawal_reason` and `audit_event.reason`
    equal the sent text as `Buffer` (2 leading and 2 trailing spaces); the raw text of the version
    list answer holds the same text and no `\u09`; `content-type` `application/json; charset=utf-8`.
  - `TC-R1-56-06 only an approved version; the input order`: make the 8 states through the API (a
    new world state when 2 states cannot be there together): `recorded` = `kp_cons_2024` 3 in
    `g1()`; `prepared` = `wbp_si_2024` 1 prepared by `SA1`; `refused` = that version after `SA2`
    refuses it; `awaiting_recheck` = `kp_cons_2024` 2 in `g3()`; `recheck_refused` = after `PA1`
    refuses the re-check; `published` = `kp_cons_2024` 1; `superseded` = `kp_cons_2024` 1 after a
    new `g3()` and the approval of `PA1`; `withdrawn` = `kp_cons_2024` 2 after `g2()` and a
    withdraw. The withdraw with `R1` on each → `409` exactly `{ error: 'invalid_state', state:
'<state>', requestId }`. Version `7` → `404` `version_not_found`; `02`, `0`, `1000000`, `abc` →
    `400`; drive `zz99` → `404` `drive_not_found`; drive `kp_cons_2024'--` → `404`, and no
    statement text of the log holds `'--`; an approved version with `?force=1` → `400`. For each:
    `nothingChanged`, no `audit_event`, `listReadyDrives` equal.
  - `TC-R1-56-07 a drive that is not ready does not stop the withdraw`: `g2()`; as the superuser
    with the audit context `update drive_database set state = 'failed' where drive_code =
'kp_cons_2024'`; `SA3` → `200` `withdrawn`, 1 `audit_event` `drive_config.withdrawn`; `SA1`
    prepares 3 → `409` exactly `{ error: 'drive_not_ready', requestId }`. Set the drive back to
    `ready` in `finally`.
  - `TC-R1-56-08 the permission config.publish is checked on the server`: `g2()`; no cookie, `SN`,
    `VO1` → `401` `unauthorized`; `SM` → `403` `password_change_required`; `PA1` and `PU1` (grant
    `helpdesk.search` and a forged grant row `config.publish`) → `403` exactly
    `{ error: 'forbidden', requestId }`; no body holds `config.publish`, `approved`, a 64-character
    hash or a staff name; `nothingChanged`; the audit counts are unchanged.
  - `TC-R1-56-09 no ID from the browser; Origin and Content-Type; SQL text in the reason`:
    (a) `Origin: https://evil.example.test` → `403`; (b) no `Origin` → `403`; (c) `Content-Type:
text/plain` → `415` `unsupported_media_type`; (d) each of the keys `actorId`, `withdrawnBy`,
    `withdrawnAt`, `state` with `reason: R1` → `400`; `nothingChanged` after (a) to (d); (e) the
    headers `X-Actor-Id: <id of SA1>`, `X-Staff-Role: prb_admin` → `200`, `withdrawn_by` and
    `audit_event.actor_id` = `SA3`, `actor_role` `super_admin`; (f) a new `g2()`, the reason
    `x'); drop table drive_config_publish; --` → `200`; `select to_regclass('drive_config_publish')`
    is not null; `withdrawal_reason` and `audit_event.reason` equal the text; no statement text of
    the log holds `drop table`.
  - `TC-R1-56-10 the change and the audit event are 1 transaction; no technical detail`: (a)
    `g2()`, a trigger `before insert on audit_event … when (new.action = 'drive_config.withdrawn')`
    that raises `42501` (drop it in `finally`); (b) a new `g2()`, `revoke update (withdrawn_by,
withdrawn_at, withdrawal_reason) on drive_config_publish from prb_app` (grant it again in
    `finally`). Each: `500` exactly `{ error: 'internal_error', requestId }`; the raw body has no
    `42501`, `drive_config_publish`, `audit_event`, `update`, stack line; exactly 1 log line
    `config_publish_failed` with `errorCode` `42501`, the `requestId`, `driveCode`, `version`; no
    log line holds `R1`; the row stays `approved` with the 3 columns null; (a) no new
    `audit_change` row of `drive_config_publish`; (b) no new `audit_event`
    `drive_config.withdrawn`; then `SA1` prepares 3 → `409` `version_in_progress`.
  - In `drive-publish-read.test.ts`: `ENTRY_KEYS` gets `withdrawalReason`, `withdrawnAt`,
    `withdrawnBy`. If TC-R1-29-19 checks the exact key set of the version view, add the same 3
    keys.
  - In `drive-publish-security.test.ts`: add route 13 to `ROUTES`.
- [ ] **Step 2: run.** `pnpm --filter @prb/api exec vitest run drive-withdraw.test drive-publish-read`.
      Expected: fail (`404` of the router for the `POST`; the 3 keys are not in the answers).
- [ ] **Step 3: commit.** `test(red): TC-R1-56-01 to -10 withdraw of an approved version`.
- [ ] **Step 4: code.** Write route 13, the service method and the 3 fields.
- [ ] **Step 5: run.** `pnpm --filter @prb/api exec vitest run drive-withdraw.test drive-publish`.
      Expected: pass.
- [ ] **Step 6: commit.** `feat(api): withdraw an approved version of a drive configuration (R1-56)`.

### Task 8: Withdraw with 2 requests at the same time, repeated requests

After Task 7.

**Files:**

- Create: `apps/api/test/drive-withdraw-race.test.ts`
- Modify (only if a case fails): `packages/drive-config/src/publish/store.ts`

**Interfaces:** No new interface. The drive lock (`lockDrive`, key `7268`) of `withdrawVersion`,
`storeRecheck`, `publishFirst` and `prepareVersion` gives the order. Each of them reads the state
again under the lock.

- [ ] **Step 1: tests** in `drive-withdraw-race.test.ts` (`usePublishWorld()` 1 time; the helpers
      `both`, `split`, `expectCoded` of `drive-publish-race.test.ts`: export them from a new file
      `apps/api/test/race-helpers.ts` and import them in both test files; `ROUNDS = 20`; a new
      `g2()` in each round; test timeout `300_000`). Expected time of the file: 2 to 3 minutes (60
      rounds of about 2 s).
  - `TC-R1-56-12 exactly 1 of withdraw and publish wins` (20 rounds): `both(withdrawAs('SA3', 2,
R1), publishAs('SA1', 2))` → exactly 1 `200`. When the withdraw won: the publish is `409`
    exactly `{ error: 'invalid_state', state: 'withdrawn', requestId }`, 0 `drive_config_recheck`
    rows, `listReadyDrives` version 1. When the publish won: the withdraw is `409` with `state:
'awaiting_recheck'`, 1 re-check row, the 3 withdraw columns null. Exactly 1 new `audit_event`
    of the actions `drive_config.withdrawn` and `drive_config.published`. In each round: no row is
    `withdrawn` when a `drive_config_recheck` row of (`kp_cons_2024`, 2) exists.
  - `TC-R1-56-13 withdraw and prepare of the next version` (20 rounds): `both(withdrawAs('SA3', 2,
R1), prepareAs('SA1', 3))` → the withdraw is always `200`; the prepare is `200` or `409`
    exactly `{ error: 'version_in_progress', version: 2, requestId }`; at the end version 2 is
    `withdrawn`; version 3 is `prepared` when its answer was `200`, and has no row when it was
    `409`; `select count(*) from drive_config_publish where drive_code = 'kp_cons_2024' and state
in ('prepared', 'approved', 'awaiting_recheck')` is 0 or 1; the count of new `audit_event` rows
    of `drive_config.withdrawn` and `drive_config.prepared` equals the count of `200` answers.
  - `TC-R1-56-14 a double withdraw`: (a) 20 rounds: `both(withdrawAs('SA2', 2, R1),
withdrawAs('SA3', 2, R1))` → exactly 1 `200`; the other `409` with `state: 'withdrawn'`;
    `withdrawn_by` = the account of the `200` answer; exactly 1 `audit_event`
    `drive_config.withdrawn`. (b) 1 run: `SA3` sends the withdraw 2 times in sequence, the second
    with the reason `second` → `200`, then `409` `invalid_state` `withdrawn`; `withdrawn_at` and
    `withdrawal_reason` (`R1`) keep the values of the first; exactly 1 `audit_event`.
- [ ] **Step 2: run.** `pnpm --filter @prb/api exec vitest run drive-withdraw-race`. The cases can
      pass at once if the lock of Task 2 is correct (see "TDD gaps" G5). Do the mutation check of
      G5 to see a red run.
- [ ] **Step 3: commit.** `test: TC-R1-56-12 to -14 withdraw with 2 requests at the same time`
      (the prefix is `test(red)` only if a case failed with the real code). Write the result of the
      mutation run in the commit message.
- [ ] **Step 4: code.** Only if a case failed: correct the state check under the lock.
- [ ] **Step 5: run.** `pnpm --filter @prb/api exec vitest run drive-withdraw drive-publish-race`.
      Expected: pass, 3 runs in sequence with no failure.
- [ ] **Step 6: commit.** `fix(drive-config): …` only if step 4 changed code.

### Task 9: Console library: types, texts, notices, the export call

Parallel: Group A.

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts`, `apps/console/lib/messages.ts`,
  `apps/console/lib/drive-view.ts`
- Modify: `apps/console/test/drive-view.test.ts`, `apps/console/test/drive-api.test.ts`,
  `apps/console/test/form-token.test.ts` (the list `ACTIONS` of TC-R1-29-91 gets `withdraw`)

**Interfaces:**

```ts
// admin-api.server.ts
//   DriveAction gets 'withdraw';  ACTION_ROUTE.withdraw = 'withdraw'
//   VersionEntry gets: withdrawnBy: { id: string; name: string } | null;
//                      withdrawnAt: string | null;  withdrawalReason: string | null;
export type RecheckExportList = 'not_eligible' | 'fee_changes';
export function openRecheckExport(
  token: string, forward: <the forward type of openAuditExport>, code: string, version: string,
  list: RecheckExportList, signal: AbortSignal,
): Promise<the result type of openAuditExport>;

// drive-view.ts
//   DRIVE_NOTICES gets 'withdrawn' and 'withdrawal_reason_required'.
//   doneNotice('withdraw') is 'withdrawn'.
//   formErrorOf: 'withdrawal_reason_required' → the form 'withdraw' with the message
//     DRIVE_TEXT.withdrawalReasonRequired.
export function recheckExportHref(code: string, version: number, list: RecheckExportList): string;
//   → `/drives/${code}/versions/${version}/recheck/export?list=${list}`
```

`openRecheckExport`: `GET /admin/v1/drives/<code>/versions/<version>/recheck/export?list=<list>`
with the cookie of the token and the forwarded IP, user agent and request ID, as `openAuditExport`.
The result is `ok` only when the status is `200`, the content type is `CSV_TYPE` and
`Content-Disposition` matches
`^attachment; filename="recheck-[a-z][a-z0-9_]{0,52}-v[1-9][0-9]{0,5}-(not-eligible|fee-changes)\.csv"$`
(else `unavailable`). Statuses: `400` → `bad_request`, `401` → `unauthorized`, `403` →
`forbidden`, `404` → `not_found`, each other status and each network error → `unavailable`. If the
result type of `openAuditExport` has no `bad_request` or `not_found` kind, add the kind to a new
result type of this function; do not change the type of the audit export. A log line has only the
path with no query and the status (L4). The form token formula (`formTokenOf(session, code,
version, action)`) does not change.

New keys of `messages.ts` (in `DRIVE_TEXT`; `DRIVE_WORDS.versionState` gets `withdrawn`). No
existing key changes:

| Key                          | Text                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `versionState.withdrawn`     | `Withdrawn`                                                              |
| `recheckDownloadNotEligible` | `Download the full list of applications that are not eligible now (CSV)` |
| `recheckDownloadFeeChanges`  | `Download the full list of fee differences (CSV)`                        |
| `withdrawVersion`            | `Withdraw this version` (the form heading and the button)                |
| `withdrawalReason`           | `Reason for the withdrawal` (the label and the row of the version page)  |
| `withdrawHint`               | `The version will not be published. You can prepare it again later.`     |
| `withdrawnDone`              | `The version is withdrawn.`                                              |
| `withdrawalReasonRequired`   | `Enter the reason for the withdrawal`                                    |
| `withdrawnBy`                | `Withdrawn by`                                                           |
| `withdrawnAt`                | `Withdrawn at`                                                           |

- [ ] **Step 1: failing tests.**
  - `drive-view.test.ts`: `TC-R1-56-16 (texts) the state word and the notices of the withdraw`:
    `stateWord('withdrawn')` is `Withdrawn`; `stateWord('weird')` is `Unknown`;
    `doneNotice('withdraw')` is `withdrawn`; `formErrorOf('withdrawal_reason_required')` gives the
    form `withdraw` and the message `Enter the reason for the withdrawal`; the 10 new texts of the
    table have the exact values; `reasonError('')` and `reasonError('ক'.repeat(1001))` give the
    existing 2 results.
    `TC-R1-55-15 (texts) the 2 link texts and the link path`: the 2 link texts;
    `recheckExportHref('kp_cons_2024', 2, 'fee_changes')` is
    `/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes`.
  - `drive-api.test.ts`: `TC-R1-55-16 (api) openRecheckExport`: with a fake `fetch`: the URL path
    and query, the cookie, the 3 forwarded headers; `200` with the right headers → `ok` with the
    body stream; `200` with `Content-Disposition: attachment; filename="x.csv"` → `unavailable`;
    `400`, `401`, `403`, `404`, `429`, `500`, a rejected `fetch` (`ECONNREFUSED`) → `bad_request`,
    `unauthorized`, `forbidden`, `not_found`, `unavailable`, `unavailable`, `unavailable`; the
    logger spy got no body text, no query and no header value.
    `TC-R1-56-15 (api) act with the action withdraw`: `act` with the action `withdraw` and the body
    `{ reason: 'x' }` sends `POST /admin/v1/drives/kp_cons_2024/versions/2/withdraw` with the body
    text `{"reason":"x"}`.
  - `form-token.test.ts`: add `withdraw` to `ACTIONS`.
- [ ] **Step 2: run.** `pnpm --filter <console package> exec vitest run drive-view drive-api form-token`.
      Expected: fail (`withdraw` is not a `DriveAction`; `openRecheckExport` and
      `recheckExportHref` are not exported; the keys are not there).
- [ ] **Step 3: commit.** `test(red): TC-R1-55-15, -16, TC-R1-56-15, -16 (library) console types, texts and notices`.
- [ ] **Step 4: code.** Write the interfaces and the keys above.
- [ ] **Step 5: run.** The command of step 2 and the type check of the console package. Expected:
      pass. `git diff main -- apps/console/lib/messages.ts | grep '^-[^-]'` gives no line (see "TDD
      gaps" G2).
- [ ] **Step 6: commit.** `feat(console): texts, notices and API calls of the re-check download and the withdraw (R1-55, R1-56)`.

### Task 10: Console download route and the links

After Task 9. Parallel with Task 11 (Group C).

**Files:**

- Create: `apps/console/app/drives/[code]/versions/[version]/recheck/export/route.ts`
- Modify: `apps/console/components/drives/RecheckTables.tsx`
- Create: `apps/console/test/recheck-export-route.test.ts`
- Modify: `apps/console/test/drive-tables.test.tsx`

**Interfaces:**

```ts
// route.ts
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string; version: string }> },
): Promise<Response>;
```

Model: `apps/console/app/audit-log/export/route.ts` (copy its cookie check, its forward values, its
plain pages and its header copy). Check order:

1. The path: `code` matches the drive code pattern of the console and `version` matches
   `^[1-9][0-9]{0,5}$`; else the `404` plain page, no API call.
2. The query: exactly the key `list`, 1 time, with the value `not_eligible` or `fee_changes`; else
   the `400` plain page, no API call.
3. The cookie: no cookie or a cookie that does not match `TOKEN_PATTERN` → `303` to
   `/sign-in?returnTo=` with the path `/drives/<code>/versions/<version>/recheck`, no API call.
4. `openRecheckExport(token, forward, code, version, list, request.signal)`.
5. `ok` → `200` with the body stream of the API (no buffer), the `Content-Type` and
   `Content-Disposition` of the API, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
   `forbidden` → the `403` plain page "You do not have access to this page". `not_found` → the
   `404` plain page. `unauthorized` → `303` to the sign-in path. `bad_request` → the `400` plain
   page. `unavailable` → the plain page that the audit export route gives for `unavailable` (the
   same status and the same generic text), with no technical text.

The route logs nothing of the body and no header value.

`RecheckTables`: after the table (or the text "None") of each list, when the count of the list is
more than 0: a paragraph with 1 plain link `<a href={recheckExportHref(view.driveCode,
view.toVersion, list)}>` and the text of `DRIVE_TEXT`. No `next/link` (the target is a file, so no
prefetch). The link is there in each state of the list and also when the count is 1000 or less.
The link has the link style of the design system (visible focus).

- [ ] **Step 1: failing tests.**
  - `drive-tables.test.tsx`: `TC-R1-55-15 a download link under each list with a count above 0`:
    render `RecheckTables` to static HTML with a `RecheckView` of `kp_cons_2024`, `toVersion` 2:
    (a) `notEligibleCount` 0, `feeChangedCount` 4: exactly 1 `a` with the text `Download the full
list of fee differences (CSV)` and `href`
    `/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes` (with `&` not in the URL, the
    HTML text is the same), and in the HTML it comes after `</table>` of the fee table; the
    not-eligible section has `None` and no `a` with `export`; (b) `notEligibleCount` 2,
    `feeChangedCount` 0: exactly 1 `a` `Download the full list of applications that are not
eligible now (CSV)` with `…?list=not_eligible`; no link in the fee section; (c)
    `feeChangedCount` 1001 with 1000 entries: `The first 1000 are shown.` and the fee link; (d)
    `state` `refused`, `feeChangedCount` 4: the fee link is there. No `href` holds `token`, a
    64-character hex text or a UUID.
  - `recheck-export-route.test.ts` (model: `audit-export-route.test.ts`; mock
    `lib/admin-api.server` and the logger): `TC-R1-55-16 the console route proxies the file and
logs no content`: (a) a valid cookie, `?list=fee_changes`, the fake gives `ok` with a
    `ReadableStream` of 3 chunks, `Content-Type: text/csv; charset=utf-8` and
    `Content-Disposition: attachment; filename="recheck-kp_cons_2024-v2-fee-changes.csv"` → `200`;
    the body bytes equal the 3 chunks; the first chunk can be read from the response before the
    fake releases the third chunk (no buffer); the 4 headers; exactly 1 call of the fake with
    `kp_cons_2024`, `2`, `fee_changes` and the forwarded IP, user agent and request ID; (b)
    `?list=other`, `?list=fee_changes&x=1`, `?list=fee_changes&list=fee_changes`, no query → the
    `400` plain page, 0 calls; (c) no cookie, and the cookie `bad token!` → `303` with a `location`
    of the sign-in path whose `returnTo` is `/drives/kp_cons_2024/versions/2/recheck` (the encoding
    that the audit export route uses), 0 calls; (d) `forbidden` → `403` with `You do not have
access to this page`; `not_found` → `404` plain page; `unauthorized` → `303` to the sign-in
    path; `unavailable` → the plain page; no body of (d) has `ECONNREFUSED`, `127.0.0.1`, a port
    number or `recheck_not_found`; (e) the path code `ZZ'--`, and the version `02` → the `404`
    plain page, 0 calls. The logger spy got no call with a chunk text, `B-0`, `A-0` or a
    `Content-Disposition` value.
- [ ] **Step 2: run.** `pnpm --filter <console package> exec vitest run drive-tables recheck-export-route`.
      Expected: fail (the route module does not exist; no link in the HTML).
- [ ] **Step 3: commit.** `test(red): TC-R1-55-15, -16 download link and console route of the re-check list`.
- [ ] **Step 4: code.** Write the route and the links.
- [ ] **Step 5: run.** The command of step 2 and
      `pnpm --filter <console package> exec vitest run drive-pages`. Expected: pass.
- [ ] **Step 6: commit.** `feat(console): download of the full re-check list (R1-55)`.

### Task 11: Console withdraw: the action, the form, the version page

After Task 9. Parallel with Task 10 (Group C).

**Files:**

- Modify: `apps/console/app/drives/[code]/versions/[version]/act/route.ts`,
  `apps/console/app/drives/[code]/versions/[version]/page.tsx`,
  `apps/console/components/drives/ReasonForm.tsx`, `StatusMessage.tsx`
- Modify: `apps/console/test/drive-act-route.test.ts`, `apps/console/test/drive-pages.test.tsx`,
  `apps/console/test/drive-tables.test.tsx` (`VersionTable` row)

**Interfaces:**

```ts
// ReasonForm.tsx: the prop `action` also accepts 'withdraw'. New optional props:
//   requiredMessage?: string   (default: TEXT.reasonRequired, the text of today)
//   hint?: string              (shown under the label, linked with aria-describedby)
//   danger?: boolean           (the danger style of the submit button; default: the style of today)
// The heading, the label, the button text and the field id come from the props that the form has
// today; add a prop only if the form has no prop for the value.
```

`act/route.ts`: `withdraw` goes into `ACTIONS`. The token check does not change
(`formTokenOf(session, code, version, 'withdraw')`). `bodyOf` for `withdraw` is exactly
`{ reason }`. Before the API call, for `withdraw`: `reasonError(reason)` gives "required" → `303` to
`/drives/<code>/versions/<version>?notice=withdrawal_reason_required`; "too long" → `303` with
`notice=reason_too_long`. After `200`: `303` with `notice=withdrawn` (`doneNotice`). The API codes
map as for the other actions (`NOTICE_OF_CODE`: `invalid_state` → the notice `changed`; `403` → the
plain `403` page; `401` → the sign-in path; each other error → the plain page "The action cannot be
done now. Try again later.").

`page.tsx`:

- `detailRows`: when `state` is `withdrawn`, 3 rows after the state row: `Withdrawn by`
  (`withdrawnBy.name` in `LangText`), `Withdrawn at` (the time format of `decidedAt`: "16 December
  2026, 10:15:00 am IST"), `Reason for the withdrawal` (`withdrawalReason` in `LangText`, which
  gives `lang="bn"` for Bengali text, as the refusal reason).
- `Controls`: when the control kind of `versionControls` is `publish` (state `approved` and
  `config.publish`), after the publish control: the `ReasonForm` with the action `withdraw`, the
  field id `withdraw-reason`, the heading and the button `DRIVE_TEXT.withdrawVersion`, the label
  `DRIVE_TEXT.withdrawalReason`, the hint `DRIVE_TEXT.withdrawHint`, the required message
  `DRIVE_TEXT.withdrawalReasonRequired`, `danger`, the hidden `action` `withdraw` and the token of
  the action `withdraw`. The `textarea` has `required`. In each other state and for a user with no
  `config.publish`: no withdraw form.
- The notice `withdrawal_reason_required` shows the `ErrorSummary` with the link to
  `#withdraw-reason`; the field gets `aria-invalid="true"` and `aria-describedby` of its error;
  `generateMetadata` gives the title with "Error: " first. The notice `reason_too_long` on a page
  whose control kind is `publish` belongs to the withdraw form (on a `prepared` page it stays with
  the refuse form).
- `StatusMessage`: the notice `withdrawn` gives `The version is withdrawn.` (`role="status"`, the
  focus as the other done notices).

`VersionTable` needs no code change if it uses `stateWord`; the test shows it.

- [ ] **Step 1: failing tests.**
  - `drive-act-route.test.ts`: `TC-R1-56-15 the act route with the action withdraw`: a valid
    session cookie `S`; tokens from `formTokenOf(S, 'kp_cons_2024', '2', <action>)`; (a)
    `action=withdraw`, the `withdraw` token, `reason=The advertisement is cancelled by order
7/2026` → exactly 1 call of the fake `act` with the action `withdraw` and the body exactly
    `{ reason: 'The advertisement is cancelled by order 7/2026' }` (`toStrictEqual`); `303` with
    `location` `/drives/kp_cons_2024/versions/2?notice=withdrawn`; (b) the token of `approve`, the
    token of `publish`, no token → each the `403` plain page with `You do not have access to this
page`, 0 calls; (c) `reason=` and `reason=   ` → `303` to
    `/drives/kp_cons_2024/versions/2?notice=withdrawal_reason_required`, 0 calls; (d) 1001 times
    `ক` → `303` with `notice=reason_too_long`, 0 calls; (e) the fake gives `409 { error:
'invalid_state', state: 'published' }` → `303` with `notice=changed` (edit E3); `403` → the
    plain `403` page; `500 { error: 'x', detail: 'select * from t' }` and a network error → the
    plain page `The action cannot be done now. Try again later.` with no `select`, no
    `ECONNREFUSED`, no host; (f) `401` → `303` to the sign-in path; (g) `action=approve` with the
    `withdraw` token → the `403` plain page, 0 calls. No `location` value holds the token, a UUID
    or the reason text.
  - `drive-pages.test.tsx`: `TC-R1-56-16 the withdraw form only for config.publish and only in
approved; the rows of a withdrawn version (Review Focus line 4)`: render the version page with
    a fake `getVersion` and a fake `/me`. `SA1` and `approved`: exactly 1 `form` whose hidden
    `action` is `withdraw`: `method="post"`, `action="/drives/kp_cons_2024/versions/2/act"`, the
    hidden token = `formTokenOf(S, 'kp_cons_2024', '2', 'withdraw')`, a `textarea` with
    `id="withdraw-reason"` and `required`, a `label` `Reason for the withdrawal` with `for` of the
    field, the hint text, a submit button `Withdraw this version` with the danger class of the
    design system (the same class assertion as an existing danger button test of the console); in
    the HTML the form comes after the form whose hidden `action` is `publish`. `SA1` in `prepared`,
    `awaiting_recheck`, `withdrawn`: no form with the hidden `action` `withdraw`. `PA1`
    (`config.read` only) in each of the 4 states: no such form. `withdrawn` with `withdrawnBy`
    `{ id, name: 'সৌরভ পাল' }`, `withdrawnAt` `2026-12-16T10:15:00+05:30`, `withdrawalReason`
    `বিজ্ঞাপন বাতিল`: the state row shows `Withdrawn`; the rows `Withdrawn by` `সৌরভ পাল`,
    `Withdrawn at` `16 December 2026, 10:15:00 am IST`, `Reason for the withdrawal` with the text
    `বিজ্ঞাপন বাতিল` in an element with `lang="bn"`. A version in `approved`: none of the 3 rows.
    With `?notice=withdrawal_reason_required`: the `ErrorSummary` `There is a problem` with a link
    `Enter the reason for the withdrawal` to `#withdraw-reason`, the field has
    `aria-invalid="true"`, and the title starts with `Error: `.
    Change TC-R1-29-92: the form list of `SA1` in `approved` gets `own('withdraw')` after the
    publish control.
  - `drive-tables.test.tsx`: `TC-R1-56-16 (table) VersionTable shows Withdrawn`: a row with `state`
    `withdrawn` shows `Withdrawn`.
- [ ] **Step 2: run.** `pnpm --filter <console package> exec vitest run drive-act-route drive-pages drive-tables`.
      Expected: fail (`withdraw` is an unknown action; no form; no rows).
- [ ] **Step 3: commit.** `test(red): TC-R1-56-15, -16 console withdraw action, form and rows`.
- [ ] **Step 4: code.** Write the changes above.
- [ ] **Step 5: run.** `pnpm --filter <console package> test`. Expected: pass (with the coverage
      gate).
- [ ] **Step 6: commit.** `feat(console): withdraw an approved version with a reason (R1-56)`.

### Task 12: Console e2e and console integration

After Tasks 6, 8, 10 and 11.

**Files:**

- Modify: `apps/console/e2e/admin/services.ts` (new control operation, new edit name),
  `apps/console/e2e/admin/world.ts` (helpers), `apps/console/e2e/admin/control.ts` only if a new
  operation needs a type there
- Create: `apps/console/e2e/admin/drives-recheck-export.spec.ts`,
  `apps/console/e2e/admin/drives-withdraw.spec.ts`

**Interfaces:**

```ts
// services.ts
//   ControlOp gets: { op: 'app-copies'; driveCode: string; count: number }
//     The fake port gives `count` copies of A-0001 with the IDs B-00001 … (5 digits), in place of
//     the applications of the reset (GX: count 2500). The operation `reset` puts APPS back
//     (resetFake does it now).
//   EditName gets 'K2A': the edit `k2a` of apps/api/test/drive-publish-recheck.test.ts (the age
//     band `g_mf` gets maxYears 29), on the corrigendum content.
// world.ts
//   A count of the audit_event rows of 1 action (use auditCount if it takes an action; else add
//   auditCountOf(action: string): Promise<number>).
```

Each test starts with `await world.drivesWorld()` (the state `G1`), then makes its state with
`drivePrepare`, `driveApprove`, `drivePublish` of `world.ts` (the store steps with the staff member
as the actor). The withdraw is always done through the console. Both spec files are in the project
`admin` (1 worker, not parallel). Each test that runs axe has `test.setTimeout(AXE_TEST_TIMEOUT)` or
longer. Expected time of the 2 files: 3 to 5 minutes.

- [ ] **Step 1: failing tests.**
  - `drives-recheck-export.spec.ts`:
    - `TC-R1-55-17 the console decides no permission for the download`: `G3` (prepare `SA1`,
      approve `SA2`, publish `SA1`); `PU1` and `PA1` signed in through the console in 2 request
      contexts. (a) `PU1`: `GET /drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes`
      with `maxRedirects: 0` → status `403`, the body has `You do not have access to this page`,
      no `application_id`, no `A-000`; `world.mRequests()` has no export request for this call
      (`proxy.ts` answers before the route; edit E4); the count of `drive_config.recheck_exported`
      did not grow. (b) No cookie → `303` with a `location` that starts with `/sign-in?returnTo=`;
      `M` got no export request. (c) `PA1` → `200`, `content-type` `text/csv; charset=utf-8`, the
      body bytes equal the BOM, the fee header line and the 4 lines of TC-R1-55-02; the count of
      `drive_config.recheck_exported` grew by exactly 1, and the newest event has the actor ID of
      `PA1`.
    - `TC-R1-55-18 the download of 2500 entries in the browser`: `control({ op: 'app-copies',
driveCode: 'kp_cons_2024', count: 2500 })`, then the `G3` steps; sign in `PA1`; open
      `/drives/kp_cons_2024/versions/2/recheck`; the page shows `Fee differences (2500)`, `The
first 1000 are shown.` and the link `Download the full list of fee differences (CSV)`; the
      not-eligible section shows `None` and has no download link; `expectNoAxeViolations(page)`;
      `await expect(async () => { const wait = page.waitForEvent('download', { timeout: 5000 });
await link.click(); download = await wait; }).toPass()`; `download.suggestedFilename()` is
      `recheck-kp_cons_2024-v2-fee-changes.csv`; read the saved file: the first 3 bytes are
      `EF BB BF`, the first line is the fee header line, 2500 data lines; `await
expect(page).toHaveURL(/\/drives\/kp_cons_2024\/versions\/2\/recheck$/)`.
    - `TC-R1-55-19 a list of 2 entries; the link with the keyboard`: `control({ op: 'drive-record',
driveCode: 'kp_cons_2024', version: <the next free version n of the world>, edit: 'K2A' })`,
      prepare, approve and publish that version (edit E7: the version number comes from the world,
      not `2`); sign in `SA1`; open its re-check page; press `Tab` until the link `Download the
full list of applications that are not eligible now (CSV)` has the focus (`toBeFocused`, at
      most 60 presses); the focus indicator is visible (the same assertion as the focus test of
      `drives-a11y.spec.ts`); `The first 1000 are shown.` has count 0; press `Enter` (again in
      `toPass` until the download event comes); the file name
      `recheck-kp_cons_2024-v<n>-not-eligible.csv`; the 2 data lines
      `A-0003,submitted,over_age,age` and `A-0005,submitted,over_age,age`; the fee section has no
      download link; `expectNoAxeViolations(page)`.
  - `drives-withdraw.spec.ts`:
    - `TC-R1-56-17 withdraw with a reason in the browser`: version 2 `approved` (prepare `SA1`,
      approve `SA2`); sign in `SA3`; open `/drives/kp_cons_2024/versions/2`;
      `expectNoAxeViolations`. With JavaScript on, the attribute `required` stops an empty submit
      in the browser; to reach the server check, the test removes the attribute with
      `page.evaluate` before the click (write this in a comment; see P16), then clicks `Withdraw
this version` in `toPass` until the URL has `notice=withdrawal_reason_required`: the
      `ErrorSummary` `There is a problem` with the link `Enter the reason for the withdrawal`
      whose target is the field; the field has `aria-invalid="true"` and `aria-describedby` of an
      element with the same text; `await expect(page).toHaveTitle(/^Error: /)`; the state shows
      `Approved`; `expectNoAxeViolations`. Then fill `The advertisement is cancelled by order
7/2026`, click (in `toPass`) → `toHaveURL` of
      `/drives/kp_cons_2024/versions/2?notice=withdrawn`; the `role="status"` element `The version
is withdrawn.` is focused; `Withdrawn`, `Withdrawn by` `সৌরভ পাল`, a time that ends with
      `IST`, the reason; the withdraw form and the control `Publish` have count 0;
      `expectNoAxeViolations`. `/drives/kp_cons_2024`: the row of version 2 shows `Withdrawn`, the
      row of version 1 `Published`; axe. `/drives`: the row of `kp_cons_2024` has `None` in the
      column `Version in progress`; axe. The count of `drive_config.withdrawn` grew by exactly 1.
    - `TC-R1-56-18 the form and the action only for config.publish; CSRF`: version 2 `approved`;
      `PA1` and `SA3` signed in through the console in 2 request contexts. (a) `PA1` `GET` of the
      version page: the HTML has no `Withdraw this version` and no hidden `action` `withdraw`. (b)
      `PA1` posts `action=withdraw`, `reason=R1` and a valid `withdraw` token of its own session
      (get the token the way TC-R1-29-84 gets a valid token for an action that the page does not
      show) → the `403` page; `mRequests()` has the `POST …/withdraw` with the status `403`. (c)
      `SA3` posts with the token of `PA1` → the `403` page; `M` got no withdraw request. (d) The
      cookies of `SA3`, `Origin: https://evil.example.test`, no token → the `403` page; no request
      to `M`. After each: `publishRow('kp_cons_2024', 2).state` is `approved`; the count of
      `drive_config.withdrawn` did not grow.
    - `TC-R1-56-19 withdraw with no JavaScript; a repeated submit (Review Focus line 4)`: in the
      `describe('with no JavaScript')` form of `drives-actions.spec.ts` (`javaScriptEnabled:
false`); version 2 `approved`; sign in `SA1`; open the version page; fill `ভুল বিজ্ঞাপন
নম্বর`; click `Withdraw this version` → the URL has `notice=withdrawn`; the state
      `Withdrawn`; the `role="status"` message `The version is withdrawn.` is the focus target (as
      TC-R1-29-96 asserts it with no JavaScript); the reason shows in an element with `lang="bn"`
      and `toHaveText('ভুল বিজ্ঞাপন নম্বর')`; `page.goBack()` until the form shows again (the old
      page), fill the reason again if the field is empty, submit → the message `This version
changed while you looked at it. The page now shows its current state.` and the state
      `Withdrawn`; the count of `drive_config.withdrawn` grew by exactly 1;
      `expectNoAxeViolations` the way the no-JavaScript tests of R1-29 run it.
- [ ] **Step 2: run.** `pnpm --filter <console package> exec playwright test drives-recheck-export drives-withdraw --project=admin`.
      Expected: TC-R1-55-18 and TC-R1-55-19 fail (the control operation `app-copies` and the edit
      `K2A` are unknown). TC-R1-55-17 and TC-R1-56-17 to -19 can pass at once (see "TDD gaps" G6).
- [ ] **Step 3: commit.** `test(red): TC-R1-55-17 to -19, TC-R1-56-17 to -19 console e2e of the download and the withdraw`.
- [ ] **Step 4: code.** Add the control operation, the edit and the world helper. Correct each
      defect of Tasks 10 and 11 that the specs find (a fix goes with a unit test of the task that
      owns the code).
- [ ] **Step 5: run.** `pnpm --filter <console package> exec playwright test --project=admin`.
      Expected: pass, 2 runs in sequence with no failure and no retry.
- [ ] **Step 6: commit.** `feat(console): e2e world steps for the re-check download and the withdraw (R1-55, R1-56)`.

### Task 13: Documents and the full gate

After Task 12.

**Files:**

- Modify: `README.md` (the section "Routes of the configuration publish": routes 12 and 13 with
  permission, body, answers and errors; the audit action table: `drive_config.recheck_exported` and
  `drive_config.withdrawn`; the state list: `withdrawn`; the console path table: the route
  `/drives/<code>/versions/<v>/recheck/export`; the migration `0023`; the limit of 2 running
  downloads; the log line `recheck_export_failed`)
- Modify: `ROADMAP.md` only as `docs/process/delivery.md` §2 says (the status of R1-55 and R1-56)

- [ ] **Step 1: documents.** Write the README rows in Simplified Technical English. Do not write a
      candidate value or a secret in an example.
- [ ] **Step 2: migration number check (L2).** `git fetch origin main` and list
      `packages/db/migrations/central` of `origin/main`. If a file `0023_…` or higher is there,
      rename the file of Task 1 to the next free number and change each name list.
- [ ] **Step 3: closed paths (L3).** `git diff --stat origin/main -- drives .github/workflows/ci.yml`
      gives no line. `git diff origin/main --diff-filter=MD --stat -- packages/db/migrations` gives
      no line. `git diff origin/main -- apps/console/lib/messages.ts | grep '^-[^-]'` gives no
      line.
- [ ] **Step 4: full gate.** Run each check of `docs/process/delivery.md` §3 (lint, type check, the
      unit and integration tests of each changed package with its coverage gate, `pnpm --filter
    @prb/repo-tests test`, the console e2e project `admin`, the secret scan). Expected: pass.
- [ ] **Step 5: commit.** `docs: routes, audit actions and state of the re-check download and the withdraw (R1-55, R1-56)`.
- [ ] **Step 6: pull request body.** Add the sections "Test-case edits (old -> new)", "Planner
      decisions", "TDD gaps" and "Questions for the owner (PR)" of this plan.

---

## Test-case edits (old -> new)

For the pull request body. E1 and E2 are steps of Tasks 4 and 5 (lead decision L1). The lead agent
makes E3 to E8 in the test-case file before the build of the task that owns the case.

| No. | Case                                  | Old text                                                                                  | New text                                                                                                                                                                                                          | Reason                                                                                                                                                 |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | TC-R1-55-01, Then                     | `A-0003,submitted,online,17000,,16000,,'-1000\r\n` (the R1-28 rule gives the `'`; see Q1) | `A-0003,submitted,online,17000,,16000,,-1000\r\n` (lead decision L1: an integer column gets no `'`)                                                                                                               | L1, owner Q1 option B                                                                                                                                  |
| E2  | TC-R1-55-05, Then                     | `a-3` `difference_paise` `'-1000` (Q1)                                                    | `a-3` `difference_paise` `-1000` (lead decision L1)                                                                                                                                                               | L1                                                                                                                                                     |
| E3  | TC-R1-56-15, Then (e)                 | `303` with `notice=invalid_state`                                                         | `303` with `notice=changed`                                                                                                                                                                                       | The existing map `NOTICE_OF_CODE` gives the notice `changed` for the code `invalid_state`. L3 does not let an existing key change.                     |
| E4  | TC-R1-55-17, Then (a)                 | `M` answered `403`                                                                        | `M` got no export request (the console `proxy.ts` gives the `403` page to a user with no `config.read` navigation right before the route runs); the API answer for `PU1` is in TC-R1-55-08                        | `apps/console/proxy.ts` answers a `GET` page path of a user with no navigation right itself.                                                           |
| E5  | TC-R1-56-11, Given                    | `wbp_si_2024` version 1 prepared, approved and withdrawn through the API                  | `wbp_si_2024` version 1 brought to `withdrawn` in table form (rows as `prb_app`)                                                                                                                                  | `packages/db` tests have no API. The API path is in TC-R1-56-01.                                                                                       |
| E6  | TC-R1-55-11, -12, -13 (b), -14, Given | (no padding of the items)                                                                 | The added items have a `new_fee_code` of 1000 (TC-R1-55-11) or 8000 (TC-R1-55-12, -13 (b)) characters `x`; for TC-R1-55-14 the superuser sets `old_fee_code` of the 2500 items to 8000 characters `x` (guard off) | With rows of about 45 bytes the full file goes into the socket buffers at once. Then "read slowly", "while it streams" and the RSS limit test nothing. |
| E7  | TC-R1-55-19, Given and Then           | `GA` … version 2; `recheck-kp_cons_2024-v2-not-eligible.csv`                              | The `K2A` content is recorded as the next free version `n` of `WC`; `recheck-kp_cons_2024-v<n>-not-eligible.csv`                                                                                                  | `WC` cannot replace the content of version 2 (the API world does it as the superuser with `replaceVersion`).                                           |
| E8  | TC-R1-56-11, Then                     | Each existing migration file is byte-equal to `main`.                                     | The same text, with: (a check of the pull request: `git diff origin/main --diff-filter=MD -- packages/db/migrations` is empty; not a test)                                                                        | A test cannot read `main` at run time. See "TDD gaps" G1.                                                                                              |

## Changes to the test-case file (for the lead)

- **C1. New case TC-R1-55-20 (proposed).** Source: §16; the staff pool of `M` has 10 connections
  (`STAFF_POOL_MAX`), and each running download holds 1 for the time of the stream. Level:
  integration. Given: a list with padded items; `SA1` logged in. When: 2 downloads that do not read
  their bodies, then a third download, then `GET /admin/v1/drives`. Then: the third gives
  `429 { error: 'too_many_requests', requestId }` with `Retry-After: 5`, no file byte and no audit
  event; the drive list gives `200`; after the 2 downloads close, a new download gives `200`. If the
  lead or the owner refuses the limit (question QP1), remove the case, the 2 constants and the code
  step of Task 6.

## Planner decisions

- **P1. Place of the export SQL.** `packages/drive-config/src/publish/recheck-export.ts`. Reason:
  only this package can name the `drive_config_*` tables (`drives-boundaries.test.ts`).
- **P2. The count of the audit event.** `rows` is `count(*)` of the items of the kind, read in the
  snapshot of the export before the first byte. So `rows` equals the count of data lines of a full
  file. A stopped file has fewer lines; the log line `recheck_export_failed` gives `rowsSent`.
- **P3. The audit event uses a second connection.** The read transaction is read-only, so
  `withAudit` runs on `runtime.db` (the same staff pool) and commits before the first byte. 1
  download uses 2 connections for a short time, then 1.
- **P4. Input order of route 12.** TC-R1-55-07 fixes it: (k) (`zz99`, `?list=bad`) and (n) (`zz99`,
  version `abc`) give `404 drive_not_found`, and no statement holds `zz99`. `zz99` matches
  `DRIVE_CODE_PATTERN`, so the pattern check alone cannot give this answer. The route does the
  drive row check before the checks of the version and of the `list` value, and does it with
  `listDriveStates` (a read of each drive with no parameter) and a compare in memory. This is 1
  small difference from the routes of R1-29, where (`zz99`, version `abc`) gives `400` (the version
  check comes before the first query). The difference is on purpose: D1 puts "has no row" with the
  drive pattern. Route 13 keeps the R1-29 order (TC-R1-56-06 has no case that needs the other
  order).
- **P5. Integer cells (L1).** A cell of the 3 integer columns is written with no `'` only when the
  text matches `^-?[0-9]{1,19}$`. The value comes from a `bigint` column, so each real value
  matches. Each other text gets the full R1-28 rule.
- **P6. Shared CSV place (L5).** `apps/api/src/common/csv.ts`, not `@prb/http`: only `apps/api`
  writes CSV files, and a package change would touch the coverage gate and the import rules of
  `@prb/http`. `audit-view/csv.ts` exports the names again, so the R1-28 imports do not change.
  `packages/repo-tests/src/audit-view-sql.test.ts` scans only `apps/api/src/audit-view` and
  `packages/audit/src/read`; the move takes no SQL with it.
- **P7. Withdraw refusals come from the store.** The API does no state check of its own. The store
  reads the state under the drive lock.
- **P8. Prepare again (D13, owner Q2 option A).** `prepareVersion` accepts `withdrawn` as it accepts
  `refused`, and clears the 3 columns. The audit event of the prepare has `old_value`
  `{ state: 'withdrawn' }` with no new API code (the existing `from` value).
- **P9. Limit of running downloads.** `RECHECK_EXPORT_MAX_RUNNING = 2` in 1 API process, `429
too_many_requests`, `Retry-After: 5`. Reason: a download holds 1 of the 10 connections of the
  staff pool while a slow client reads; 10 slow downloads would stop each admin route. R1-28 has a
  limit of the same kind (`audit_export_in_progress`). The console shows the generic "cannot be
  done now" page for `429`. See QP1 and C1.
- **P10. No new index.** The keyset read filters on `recheck_id` with the primary key
  (`recheck_id`, `application_id`, `kind`). If the collation of the database is not `C`, the order
  `collate "C"` is not the order of that index, and PostgreSQL sorts the items of 1 list for each
  batch. The limit of the test: TC-R1-55-11 (100,004 items) must give the first byte in less than
  3 s. If it does not, do not add an index in this item without the lead (L2 gives the content of
  `0023`): tell the lead; the proposal is then an index `(recheck_id, kind, application_id collate
"C")` in the same migration. See QP2.
- **P11. Console missing-reason notice.** A new notice `withdrawal_reason_required` (owner Q4
  option A). The existing notice `reason_required` and its text do not change.
- **P12. 1 key for the heading and the button.** `withdrawVersion` = "Withdraw this version" for
  both, as the test cases write the same text.
- **P13. The console link is a plain `<a>`.** No `next/link` (no prefetch of a file, no client
  navigation). The file comes with `Content-Disposition: attachment`, so the page stays.
- **P14. Test commands.** `pnpm --filter <pkg> exec vitest run <file>` for 1 file, because the
  `test` scripts chain commands.
- **P15. e2e state.** Each e2e test starts from `world.drivesWorld()`. `GX` needs the new control
  operation `app-copies`; `GA` needs the new edit name `K2A` at a new version (edit E7).
- **P16. `required` and the server check.** The withdraw field has the HTML attribute `required`
  (TC-R1-56-16). The server check stays (TC-R1-56-15 (c)); the e2e test of the empty reason removes
  the attribute first, and TC-R1-56-19 shows the form with no JavaScript.

## TDD gaps

- **G1. TC-R1-56-11 "each existing migration file is byte-equal to `main`".** Not a test: a test
  cannot read `main`. Check: Task 1 step 5 and Task 13 step 3 (`git diff`). Edit E8.
- **G2. TC-R1-55-15 and TC-R1-56-16 "each existing key of `messages.ts` has the same value".** The
  tests assert the exact values of the new keys and of the R1-29 keys that the pages of these items
  use. The full "no existing key changed" check is the `git diff` command of Task 9 step 5 and Task
  13 step 3.
- **G3. The move of the CSV code and of the stream helpers (Task 4).** A pure move has no red test
  of its own. The safety net is the R1-28 tests (`audit-view-csv.unit`, `audit-view-export*`) and
  the source check of TC-R1-55-01 (1 `FORMULA_START` in `common/csv.ts`), which is red before the
  move.
- **G4. TC-R1-55-11 to -14 (Task 6).** The stream of Task 5 can already satisfy them. They are in
  their own task because they are heavy. To see them red, run each 1 time against a mutation and
  then remove the mutation: -11: collect all lines in an array and write them at the end (the RSS
  and the first-byte time fail); -12: remove `res.destroy()`; -13: add the last `applicationId` to
  the log line; -14: read the batches with no transaction.
- **G5. TC-R1-56-12 to -14 (Task 8).** They pass at once when the lock of Task 2 is correct.
  Mutation check before the commit: remove the `lockDrive` call of `withdrawVersion`, run
  `drive-withdraw-race` (TC-R1-56-12 or -14 (a) must fail in 20 rounds), then put the call back.
- **G6. TC-R1-55-17 and TC-R1-56-17 to -19 (Task 12).** The console code of Tasks 10 and 11 is
  there before the e2e specs. These cases are red only on a build before Tasks 10 and 11. The unit
  tests of Tasks 10 and 11 are the red-first tests of that code.

## Questions for the owner (PR)

The questions Q1 to Q6 of the test-case file go to the pull request with these build defaults:

- **Q1** (negative integer under the formula rule): built as **B** (lead decision L1). Edits E1, E2.
- **Q2** (prepare again of a withdrawn version): built as **A** (yes).
- **Q3** (withdraw from `prepared`): built as **A** (only `approved`).
- **Q4** (text of a missing reason): built as **A** (a new key).
- **Q5** (download of an older list): built as **A** (only the newest list).
- **Q6** (who can download): built as **A** (`config.read`).

New questions:

- **QP1. Limit of downloads that run at the same time.** Each running download holds 1 of the 10
  database connections of the admin API. Options: (A) at most 2 at the same time in 1 process, the
  third gets `429` with `Retry-After: 5` (this plan, TC-R1-55-20); (B) no limit; (C) 1 at a time for
  each account (as the audit export). **Recommendation: A.** It protects each other admin page, and
  2 users can download at the same time.
- **QP2. Order of the file and an index.** The file order is `application_id collate "C"` (D3), the
  same as the page. For a very large list (some lakh entries) each batch sorts the list. Options:
  (A) no index now; measure in R1-54 with real volumes; (B) add the index of P10 in migration
  `0023`. **Recommendation: A**, if TC-R1-55-11 passes its 3 s limit; else B.
- **QP3. Time limit of a download.** A client that reads very slowly keeps 1 connection and 1
  repeatable-read snapshot open with no end. Options: (A) no limit in this item (the limit of QP1
  bounds the effect); (B) stop a download after 10 minutes with the log line
  `recheck_export_failed` and `errorCode` `timeout`. **Recommendation: A** for this item; B as a
  follow-up if the operations team sees long snapshots.

## Design conflicts

None. The 2 items add a state and a download to the publish flow of §8.4. The 2-person rule, the
audit rules of §14 and the permission rules of §10 and §16 stay as the design gives them.

## Lead review (2026-12-16)

- C1 / QP1 accepted: at most 2 exports at the same time in 1 API process; TC-R1-55-20 is added to
  the test-case file in Task 6.
- P4 accepted (route 12 checks the drive row before the version and `list`).
- QP3: no time limit for a download in this item.
- Test-case edits E3 to E8 are made by the task that owns the case, as its first step (as E1 and
  E2), in the same `test(red)` commit. Each edit goes into the PR body (old -> new).
