# R1-29 Configuration Publish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A recorded version of a drive configuration becomes the version that the candidates see
only after 2 persons agree: 1 super admin prepares it and a second super admin approves it. Before
the approval, the system runs the stored test candidates of the version and shows each result. The
team can compare 2 versions of 1 drive in a readable view. A corrigendum (a publish when the drive
has a published version) makes a re-check list of all drafts and submitted applications; the new
version becomes the published version only after a PRB admin approves the list. Nothing changes on
the applications in this item. Each state change and each read writes to the audit log.

**Architecture:**

- `@prb/staff` (`packages/staff/src/catalogue.ts`): 3 new permission codes.
- `@prb/http` (`packages/http/src/error.filter.ts`): new error codes, 2 detail keys (`state`,
  `version`) and a coded `503`.
- `@prb/drives` (pure, browser-safe, 95 % gate): `describeConfigChanges` (the readable grouping of
  `compareDriveConfigs`) and `recheckApplications` (the pure re-check). Reason for the place: the
  test cases put them there, the 2 functions use only `compareDriveConfigs`, `evaluateCandidate`
  and the loader results, and the 95 % gate for rule code applies to them.
- `packages/db`: 1 central migration `0011_drive_config_publish.sql` with 4 tables:
  `drive_config_test_set` (insert-only), `drive_config_publish`, `drive_config_recheck`,
  `drive_config_recheck_item`.
- `@prb/drive-config`:
  - `record` also stores the test candidate file text (lead decision L1);
  - new subpath `@prb/drive-config/publish` (the `prb_app` functions: lists, prepare, approve,
    refuse, publish, re-check, the collect function with the port type);
  - `@prb/drive-config/read` keeps its 3 names; `listReadyDrives` gives the published version;
  - new subpath `@prb/drive-config/test-support` (seed helpers for tests only; see "Planner
    decisions" P3).
- `apps/api/src/drive-publish/` (admin group): 11 routes under `/admin/v1/drives`, the port token
  `APPLICATION_SOURCE` and the empty production adapter.
- `apps/console`: the pages under `/drives`, 1 `POST` route handler for the actions, the navigation
  rule of the key `drives`.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), NestJS (the version of `apps/api`), Next.js
16.4 (`apps/console`), Kysely `sql` templates, PostgreSQL 16, Redis, Vitest with Testcontainers,
Playwright with axe, pino. No new library is added to the lockfile. `@prb/drive-config` gets the
workspace dependency `@prb/staff` (only for `src/test-support`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.4 (main), §8.3, §10, §11.2
point 1, §14, §16. Test cases: `docs/superpowers/plans/items/R1-29-config-publish.test-cases.md`
(TC-R1-29-01 to TC-R1-29-86; this plan proposes TC-R1-29-87).

**Base:** `main` at 70a1904c (R1-10, R1-13, R1-24, R1-07, R1-03 merged).

**Before you start:** read "Planner decisions" (P1 to P12), "Changes to the test-case file (for
the lead)" (C1 to C10) and "Questions for the owner (PR)" at the end. The lead agent updates the
test-case file for C1 to C10 before the build starts.

---

## Test case → task

| Test case                                                 | Task | Test file                                                                    |
| --------------------------------------------------------- | ---- | ---------------------------------------------------------------------------- |
| TC-R1-29-01, -02                                          | 1    | `packages/staff/test/catalogue.unit.test.ts`                                 |
| TC-R1-29-10 (filter), -24 (filter)                        | 2    | `packages/http/test/error.filter.test.ts` (the existing filter test file)    |
| TC-R1-29-27, -28, -31                                     | 3    | `packages/drives/test/compare-view.unit.test.ts`                             |
| TC-R1-29-33 to -41                                        | 4    | `packages/drives/test/recheck.unit.test.ts`                                  |
| TC-R1-29-60, -59 (c)                                      | 5    | `packages/db/test/drive-config-publish.test.ts`                              |
| TC-R1-29-20 (record)                                      | 6    | `packages/drive-config/test/record-test-set.test.ts`                         |
| TC-R1-29-50, -53, -54 (store), and the `(store)` tests    | 7    | `packages/drive-config/test/publish.test.ts`, `list-ready.test.ts`           |
| TC-R1-29-59 (a)                                           | 8    | `packages/repo-tests/src/drives-boundaries.test.ts`                          |
| TC-R1-29-04 to -07, -19, -26, -29, -30, -32, -87          | 9    | `apps/api/test/drive-publish-read.test.ts`                                   |
| TC-R1-29-08, -09, -10 (a to c), -12 to -18, -20, -21, -25 | 10   | `apps/api/test/drive-publish-flow.test.ts`                                   |
| TC-R1-29-10 (d), -11, -22, -23, -24, -42 to -49, -51, -86 | 11   | `apps/api/test/drive-publish-recheck.test.ts`                                |
| TC-R1-29-03, -55 to -58, -59 (b), -61, -62, -63 to -68    | 12   | `apps/api/test/drive-publish-security.test.ts`, `drive-publish-race.test.ts` |
| TC-R1-29-52, -54 (api), -54 (portal seed)                 | 13   | `apps/api/test/drive-list-corrigendum.test.ts`, the R1-13 test files         |
| TC-R1-29-69, -70, -71                                     | 14   | `apps/console/test/navigation.test.ts`, `drive-view.test.ts`                 |
| TC-R1-29-72, -73, -78, -80                                | 15   | `apps/console/e2e/admin/drives-read.spec.ts`                                 |
| TC-R1-29-74, -75, -76, -77, -79, -83, -84, -85            | 16   | `apps/console/e2e/admin/drives-actions.spec.ts`                              |
| TC-R1-29-81, -82                                          | 17   | `apps/console/e2e/admin/drives-a11y.spec.ts`                                 |

Count: 86 cases of the file and the proposed TC-R1-29-87. The name of each test starts with its ID.
When a test case is in 2 tasks, each task has its own `it` with the same ID and a text in
brackets, for example `TC-R1-29-20 (record) …`. No test case goes to "Design conflicts".

## Task order

```
Group A (no dependency, parallel):  Task 1   Task 2   Task 3   Task 4   Task 5
Task 5 → Task 6 ─┐
Task 4 ──────────┼→ Task 7 → Task 8
                 │        └→ Task 13
Task 1, 2, 3, 7 → Task 9 → Task 10 → Task 11 → Task 12
Task 1 → Task 14
Task 9, 14 → Task 15;  Task 11, 15 → Task 16 → Task 17
All → Task 18
```

Independent tasks (the lead agent can run them in parallel):

- **Group A: Tasks 1, 2, 3, 4, 5.** They change different packages. Tasks 3 and 4 share only the
  export lines of `packages/drives/src/index.ts`; merge the file by hand.
- **Group B: Task 14** (console library) can run from the end of Task 1, at the same time as Tasks
  5 to 13. It uses only the answer shapes of this plan (section "API contract").
- **Group C: Tasks 8 and 13** can run at the same time as Tasks 9 to 12 after Task 7 (other files).
  Task 8 must merge before Task 9 (the import check refuses `@prb/drive-config/publish` until then).
- **Group D: Tasks 15 to 17** (console pages) run in this order, at the same time as Task 12.
- Tasks 9, 10, 11 and 12 change the same service file. Do them in sequence.
- Only Task 7 changes `pnpm-lock.yaml` (the workspace dependency `@prb/staff`). Do not run it at
  the same time as another `pnpm install`.

---

## Global Constraints

From the build plan and the lead decisions. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`.
- A module never reads the tables of another module (§5.1). Only `packages/staff/src` has SQL for
  the staff tables (TC-R1-07-07). Only `packages/drive-config/src` has SQL for the 5
  `drive_config_*` tables. The API gets staff names with `findStaffById` of `@prb/staff`.
- Rules are data, not code (§8.2). No code path runs a text of a configuration.
- No dynamic SQL from user input (§16). Each query is a Kysely `sql` template with parameters.
  Never `sql.raw`. The drive code and the version go into a query only as parameters, and only
  after the pattern check.
- Each endpoint checks the login and the permission on the server (§16). Each route has exactly 1
  StaffGuard marker. The actor comes only from the staff session (`staffOf(req).account`).
- Every data change writes to the audit log (§14). Each state change runs in `withAudit` of
  `@prb/audit` (1 transaction: the change and the `audit_event` row). A refused request throws in
  the callback, so it writes no audit row.
- No secret in code, configuration files, tables, logs or test fixtures (§16). A test makes each
  password at run time (the helpers of `apps/api/test/staff-world.ts` and
  `apps/console/e2e/admin/world.ts`).
- Error responses show no technical detail (§16). The body is `{ error, requestId }`, with `state`
  or `version` only for the 2 codes of Task 2.
- Test data is synthetic. No connection to a legacy database. No push to a legacy repository.
- Fees are whole paise. The console uses `formatPaise` of `@prb/ui`.
- **Closed paths:** do not change `.github/workflows/ci.yml`, `packages/config`, an app bootstrap
  (except the module registration in `apps/api/src/groups.ts`), or `apps/portal` (except the 1 file
  `apps/portal/e2e/profile/drives/drives-world.ts`, lead decision L11).
- The words `recordDriveConfig`, `runDriveConfigCli`, `drive_config_version`, `drive-config record`,
  `createDriveDatabase`, `MIGRATION_DATABASE_URL` must not be in `apps/api/src`, `apps/otp/src` or
  `apps/worker/src`, also not in a comment. No route text matches `/drive-config|config-version/i`.
- The API never inserts into `drive_config_version` or `drive_config_test_set`. Only the command
  `drive-config record` with the migration login writes them.
- Each CI test job has a limit of 30 minutes. The new API tests use 1 world for each file (5 files).
  The new console e2e tests use the R1-24 world (no new container).
- The migration file is `0011_drive_config_publish.sql`. If another pull request merges a central
  `0011` first, rename this file to `0012_…` and change each list of Task 5.

## Review Focus

No line of the build plan names R1-29. Lines 3 and 4 touch this item. They are test steps here:

- **Line 3. "Someone changes data with direct SQL, not through the API. Expected: the audit trigger
  records the change with the database user, and the hash chain check still passes."** Test step:
  Task 5, TC-R1-29-60 (the superuser `update` of `drive_config_publish`).
- **Line 4. "Names in Bengali, and names in English with different spellings or spaces. Expected:
  … forms and PDFs show Bengali text correctly."** Test steps: Task 3, TC-R1-29-28 (Bengali label,
  2 spaces in a name); Task 10, TC-R1-29-17 (Bengali reason and staff name, byte-equal); Task 15,
  TC-R1-29-73 and TC-R1-29-78; Task 16, TC-R1-29-76 (`lang="bn"`). This item has no name match.

---

## API contract (Tasks 9 to 16 use it)

Controller `@Controller('admin/v1/drives')`. Each answer has `Cache-Control: no-store`.

| No. | Route                                                | Marker                                                                            | Audit action                    |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------- |
| 1   | `GET /admin/v1/drives`                               | `StaffSession()`, then the role check of P6                                       | `drive_config.drives_read`      |
| 2   | `GET /:driveCode/versions`                           | `RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })`         | `drive_config.versions_read`    |
| 3   | `GET /:driveCode/versions/:version`                  | `config.read`                                                                     | `drive_config.version_read`     |
| 4   | `GET /:driveCode/compare?from=<a>&to=<b>`            | `config.read`                                                                     | `drive_config.compared`         |
| 5   | `POST /:driveCode/versions/:version/prepare`         | `config.publish`                                                                  | `drive_config.prepared`         |
| 6   | `POST /:driveCode/versions/:version/approve`         | `config.publish`                                                                  | `drive_config.approved`         |
| 7   | `POST /:driveCode/versions/:version/refuse`          | `config.publish`                                                                  | `drive_config.refused`          |
| 8   | `POST /:driveCode/versions/:version/publish`         | `config.publish`                                                                  | `drive_config.published`        |
| 9   | `GET /:driveCode/versions/:version/recheck`          | `config.read`                                                                     | `drive_config.recheck_read`     |
| 10  | `POST /:driveCode/versions/:version/recheck/approve` | `RequirePermission('corrigendum.approve', { kind: 'drive', drive: 'driveCode' })` | `drive_config.recheck_approved` |
| 11  | `POST /:driveCode/versions/:version/recheck/refuse`  | `corrigendum.approve`                                                             | `drive_config.recheck_refused`  |

Input rules (in this order, after the guard):

1. A query key that the route does not know, or a repeated key: `400` `bad_request`
   (`noQuery(req)` of `apps/api/src/dashboard` for the routes with no query).
2. `:driveCode` does not match `DRIVE_CODE_PATTERN` of `@prb/drives`: `404` `drive_not_found`, with
   no query and no audit context.
3. `:version`, `from`, `to` do not match `^[1-9][0-9]{0,5}$`: `400` `bad_request`.
4. Body: DTO classes with class-validator. An unknown key: `400` (global `ValidationPipe`).
   `contentHash` must match `^[0-9a-f]{64}$`, else `400`. `reason` must be a string, else `400`.
   `reason` missing, empty or only white space where the route needs it: `422` `reason_required`.
   More than 1000 code points (`[...reason].length`): `422` `reason_too_long`. The reason is
   stored with no trim and no normalization.

Answers:

- Route 1: `{ drives: [{ driveCode, driveState, names: { en, bn } | null, publishedVersion:
number | null, inProgress: { version, state } | null, latestVersion: number | null }] }` in the
  order of the drive code. Only the drives where `allows(role, grants, 'config.read', { kind:
'drive', driveCode })` is true.
- Route 2: `{ driveCode, names: { en, bn } | null, publishedVersion, versions: [{ version, state,
contentHash, recordedAt, preparedBy, preparedAt, decidedBy, decidedAt, refusalReason,
publishedBy, publishedAt, liveAt }] }`, highest version first. A person is `{ id, name }` or
  `null`. `publishedBy` and `publishedAt`: who asked to publish the version, and when. `liveAt`:
  when the version went live (the first publish, or the approval of its re-check list), else
  `null` (lead review nit a); it stays set when the version is superseded.
  `names` come from the published version, else from the highest readable version, else `null`.
- Route 3: the entry of route 2 for the version, and `driveCode`, `names`, `publishedVersion`,
  `testCandidates: { status: 'passed' | 'failed' | 'missing', total, passed, failed, results }`
  (`results` = the key `results` of the `RunnerReport` of `runDrive`; `[]` when `missing`) and
  `recheck: { state, madeAt, checked, notEligible, feeChanged, otherVersion } | null` (the newest
  re-check row of the version), and `labels: { fields: { <id>: { en, bn } }, documents: { <id>:
{ en, bn } } }` (the labels of each field and each document of the configuration of the
  version, owner answer Q8; empty maps when the stored content cannot be loaded).
- Route 4: `{ driveCode, from, to, identical, sections: { dates, eligibility, form, fees, other } }`.
- Routes 5 to 8, 10, 11: `{ driveCode, version, state }`. Route 8 for a corrigendum also has
  `recheck: { checked, notEligible, feeChanged }`.
- Route 9: `{ driveCode, fromVersion, toVersion, state, madeAt, checked, notEligibleCount,
feeChangedCount, otherVersionCount, notEligible: [...], feeChanges: [...] }`. Each list has at
  most 1000 entries, in the order of `applicationId` (P9). The entries are those of
  `recheckApplications`. The answer is for the newest re-check row of the version; none: `404`
  `recheck_not_found`.

Error codes: `400` `bad_request`; `401` `unauthorized`; `403` `forbidden`,
`password_change_required`, `approver_is_preparer`; `404` `drive_not_found`, `version_not_found`,
`recheck_not_found`; `409` `invalid_state` (+ `state`), `version_in_progress` (+ `version`),
`version_not_newer`, `drive_not_ready`, `version_unreadable`, `content_changed`, `recheck_stale`;
`415` `unsupported_media_type`; `422` `reason_required`, `reason_too_long`, `same_version`,
`test_candidates_missing`, `test_candidates_failed`; `503` `recheck_unavailable`; `500`
`internal_error`.

Publish states: `recorded` (no publish row), `prepared`, `approved`, `refused`, `awaiting_recheck`,
`recheck_refused`, `published`, `superseded`. In progress: `prepared`, `approved`,
`awaiting_recheck`.

---

### Task 1: Permission codes (`@prb/staff`)

**Files:**

- Modify: `packages/staff/src/catalogue.ts`
- Modify: `packages/staff/test/catalogue.unit.test.ts`

**Interfaces:** in `PERMISSIONS`:

```ts
'config.publish': { scopes: ['drive'], roles: ['super_admin'] },
'config.read': { scopes: ['drive'], roles: ['super_admin', 'prb_admin'] },
'corrigendum.approve': { scopes: ['drive'], roles: ['prb_admin'] },
```

`PRB_ADMIN_PERMISSIONS = ['dashboard.read', 'results.confirm', 'audit.read', 'config.read', 'corrigendum.approve']`.

- [ ] **Step 1: failing tests.** In `catalogue.unit.test.ts`:
  - `TC-R1-29-01 the 3 new codes and the built-in list`: `expect(PERMISSIONS['config.publish']).toStrictEqual({ scopes: ['drive'], roles: ['super_admin'] })`; the same form for `config.read` and `corrigendum.approve` with the values above; `expect(PRB_ADMIN_PERMISSIONS).toStrictEqual([...the 5 codes in the order above])`; `Object.keys(PERMISSIONS)` has 16 codes and each of the 13 earlier entries is deep-equal to a literal copy in the test.
  - `TC-R1-29-02 allows() for each role and each new code` (`it.each`): target `{ kind: 'drive', driveCode: 'kp_cons_2024' }` and then `'wbp_si_2024'`. `super_admin`: `true`, `true`, `false` (order `config.publish`, `config.read`, `corrigendum.approve`). `prb_admin` with `[]` grants: `false`, `true`, `true`. `prb_user` and `vle_operator` with a forged active grant of each code in `kp_cons_2024`: `false` for each. Role `'boss'` (cast in the test): `false` for each.
  - Change the existing expectations of this file that list the codes or `PRB_ADMIN_PERMISSIONS` (grep `audit.read` in `packages/staff/test`).
- [ ] **Step 2: run.** `pnpm --filter @prb/staff test catalogue`. Expected: the 2 new tests fail (`config.publish` is `undefined`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-01, -02 permission codes of the configuration publish`.
- [ ] **Step 4: code.** Add the 3 entries and the 2 built-in codes. Do not change `allows()` (it reads the roles of the code before the role `super_admin`).
- [ ] **Step 5: run.** `pnpm --filter @prb/staff test` and `pnpm --filter @prb/api test staff` (grep the API and console tests for a list of all codes; change each list). Expected: pass.
- [ ] **Step 6: commit.** `feat(staff): permissions config.publish, config.read, corrigendum.approve (R1-29)`.

### Task 2: Error codes and detail keys (`@prb/http`)

**Files:**

- Modify: `packages/http/src/error.filter.ts`
- Modify: the test file of the filter in `packages/http/test` (grep `CodedHttpException`)

**Interfaces:**

```ts
export type HttpErrorDetails = { state?: string; version?: number };
constructor(status: number, code: HttpErrorCode,
  options: { retryAfterSeconds?: number; fields?: readonly HttpFieldError[]; details?: HttpErrorDetails } = {})
```

New `HttpErrorCode` values (add only those that are not in the type): `approver_is_preparer`,
`drive_not_found`, `version_not_found`, `recheck_not_found`, `invalid_state`,
`version_in_progress`, `version_not_newer`, `drive_not_ready`, `version_unreadable`,
`content_changed`, `recheck_stale`, `same_version`, `test_candidates_missing`,
`test_candidates_failed`, `recheck_unavailable`.

- [ ] **Step 1: failing tests.**
  - `TC-R1-29-10 (filter) invalid_state and version_in_progress show 1 detail key`: `new CodedHttpException(409, 'invalid_state', { details: { state: 'published' } })` gives the body exactly `{ error: 'invalid_state', state: 'published', requestId }`. `new CodedHttpException(409, 'version_in_progress', { details: { version: 2 } })` gives exactly `{ error: 'version_in_progress', version: 2, requestId }`. `details` with another code (`version_not_newer` with `{ state: 'x' }`) gives exactly `{ error, requestId }`. A `state` that does not match `^[a-z_]{1,32}$` (`'a b'`, `"x'--"`) and a `version` that is not an integer from 1 to 999999 are not written.
  - `TC-R1-29-24 (filter) a coded 503 keeps its code`: `new CodedHttpException(503, 'recheck_unavailable')` gives status `503`, the body exactly `{ error: 'recheck_unavailable', requestId }` and no log line `unhandled error`. An `Error('port down')` still gives `500` `internal_error` and 1 line `unhandled error`. A `CodedHttpException(500, 'forbidden')` still gives `internal_error`.
- [ ] **Step 2: run.** `pnpm --filter @prb/http test`. Expected: fail (the option `details` does not exist; the `503` gives `internal_error`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-10, -24 filter details and the coded 503`.
- [ ] **Step 4: code.** Add the codes and the option. In the filter: write `state` only for `invalid_state` and `version` only for `version_in_progress`, after the checks above. Keep the rule "a coded error only for a status below 500", with the 1 exception: status `503` and code `recheck_unavailable`.
- [ ] **Step 5: run.** `pnpm --filter @prb/http test`. Expected: pass.
- [ ] **Step 6: commit.** `feat(http): error codes and detail keys of the configuration publish (R1-29)`.

### Task 3: Readable compare (`@prb/drives`)

**Files:**

- Create: `packages/drives/src/compare-view.ts`
- Modify: `packages/drives/src/index.ts` (export lines)
- Create: `packages/drives/test/compare-view.unit.test.ts`

**Interfaces:**

```ts
export type ChangeSection = 'dates' | 'eligibility' | 'form' | 'fees' | 'other';
export interface ReadableChange extends ConfigChange {
  item: string;
}
export type ConfigChangeView =
  | { ok: true; identical: boolean; sections: Record<ChangeSection, ReadableChange[]> }
  | { ok: false; code: 'different_drive' | 'invalid_config' };
export function describeConfigChanges(a: DriveConfigResult, b: DriveConfigResult): ConfigChangeView;
```

Rules:

- The function calls `compareDriveConfigs(a, b)` and keeps the order of its `changes` in each section.
- The paths `version` and `rules.version` are not shown.
- Section: `dates` = `opensAt`, `closesAt`, `editWindow.*`, `ageReferenceDate`,
  `rules.age.referenceDate`; `eligibility` = each other `rules.age.*` and `rules.eligibility.*`;
  `form` = `rules.form.*`, `rules.documents.*`; `fees` = `rules.fee.*`, `esahaj.*`; `other` = each
  other path.
- `item`: `rules.age.bands[i]…` → `age band <id>`; `rules.eligibility.rules[i]…` → `rule <id>`;
  `rules.form.fields[i]…` → `field <id>`; `rules.fee.rows[i]…` → `fee row <id>`;
  `rules.documents[i]…` → `document <id>`; each other path → the first key of the path
  (`closesAt`, `editWindow`, `esahaj`, `names`, `advertisementNo`). The `<id>` is the key `id` of
  the list entry in `b` for `added` and `changed`, in `a` for `removed`. An entry with no string
  `id` gives the first key and the index, for example `rules.form.sections 2`.
- `identical` is true when each section is empty.

- [ ] **Step 1: failing tests** (loader results as in the test-case file: `K1` = committed `drives/kp_cons_2024/v1.json`; the copies are made in the test with `JSON.parse`, the change, `version` 2, `rules.version` changed in the same way as `corrigendum()` does, then `loadDriveConfigText`):
  - `TC-R1-29-27 an age band and a rule check are in the section eligibility`: `K1`, `K2A` (`maxYears` 29 in the band `g_mf`): `sections.eligibility` is exactly `[{ path: 'rules.age.bands[<index of g_mf>].maxYears', item: 'age band g_mf', change: 'changed', old: 30, new: 29 }]` and each other section is `[]`. `K1` and the copy where the check of the rule `domicile_ur` is `{ op: 'eq', field: 'category', value: 'G' }`: `eligibility` = the 3 entries of TC-R1-10-24 (b) of `packages/drives/test/compare.unit.test.ts` (`…check.op`, `…check.value`, `…check.values`), in the same order, each with `item: 'rule domicile_ur'`.
  - `TC-R1-29-28 form, dates, fees, and a Bengali label`: `K1`, `K2F`: `form` = 2 entries with `item: 'field category'`, in path order: `rules.form.fields[<i>].label.bn` (`old: 'শ্রেণি'`, `new: 'সামাজিক শ্রেণি'`) and `….label.en` (`'Category'`, `'Social category'`); `dates` = `[{ path: 'editWindow.maxEdits', item: 'editWindow', change: 'changed', old: 1, new: 2 }]`; `fees` = `[{ path: 'esahaj.chargePaise', item: 'esahaj', change: 'changed', old: 2300, new: 2500 }]`. The Bengali texts are byte-equal (`Buffer.from(x).equals(...)`) to the texts of the test. `K1` and the copy with `names.en` `'KP  Constable / Lady Constable 2024'` (2 spaces): `other` has exactly 1 entry with `path: 'names.en'`.
  - `TC-R1-29-31 no change is lost` (`it.each` on the 4 committed `v1` files × 6 copies: a date, an age band limit, an eligibility rule check, a field label, a fee amount, `advertisementNo`): the count of entries of the 5 sections = `compareDriveConfigs(a, b).changes.length - 2`; each change that is not `version` or `rules.version` is in exactly 1 section, and it is the section of the rules above; the inputs are deep-equal to `structuredClone` copies after the call; 2 calls give deep-equal results. Also: a not-ok loader result gives `{ ok: false, code: 'invalid_config' }`; `K1` and `W1` give `different_drive`; `K1` and `K1` give `identical: true`.
- [ ] **Step 2: run.** `pnpm --filter @prb/drives test compare-view`. Expected: fail (`describeConfigChanges` is not exported).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-27, -28, -31 readable compare`.
- [ ] **Step 4: code.** Write `compare-view.ts`. It has no Node API and imports only `./compare.js` and the types. Export the function and the 3 types from `index.ts`.
- [ ] **Step 5: run.** `pnpm --filter @prb/drives test` (with coverage: the 95 % gate) and the browser run of `@prb/drives` if the package has it in its `test` script. Expected: pass.
- [ ] **Step 6: commit.** `feat(drives): readable grouping of a version compare (R1-29)`.

### Task 4: Pure re-check (`@prb/drives`)

**Files:**

- Create: `packages/drives/src/recheck.ts`
- Modify: `packages/drives/src/index.ts`
- Create: `packages/drives/test/recheck.unit.test.ts`, `packages/drives/test/support/apps.ts`

**Interfaces:**

```ts
export interface RecheckApplication {
  applicationId: string;
  status: 'draft' | 'submitted';
  configVersion: number;
  channel: 'online' | 'esahaj';
  values: Record<string, unknown>; // the type of the 3rd parameter of evaluateCandidate
}
export type RecheckFee = number | { code: string };
export interface RecheckNotEligible {
  applicationId: string;
  status: 'draft' | 'submitted';
  ageResult: string;
  failedRules: string[];
}
export interface RecheckFeeChange {
  applicationId: string;
  status: 'draft' | 'submitted';
  channel: 'online' | 'esahaj';
  oldFee: RecheckFee;
  newFee: RecheckFee;
  differencePaise: number | null;
}
export type RecheckResult =
  | {
      ok: true;
      checked: number;
      notEligible: RecheckNotEligible[];
      feeChanges: RecheckFeeChange[];
      otherVersion: string[];
    }
  | { ok: false; code: 'different_drive' | 'version_not_newer' | 'invalid_config' };
export function recheckApplications(
  oldConfig: DriveConfigResult,
  newConfig: DriveConfigResult,
  applications: readonly RecheckApplication[],
): RecheckResult;
```

Use the exact types of `ageResult` and of the values in `packages/drives/src/types.ts`
(`CandidateResult`). Rules:

- A not-ok input: `invalid_config`. `facts.driveCode` not equal: `different_drive`. New version not
  higher than the old version: `version_not_newer`.
- An application with `configVersion` not equal to the old version goes to `otherVersion` and is
  not checked (lead decision L2). `checked` = the count of the other applications.
- For each checked application: `evaluateCandidate(rules, applicationId, values)` with the old and
  the new rules. `notEligible`: the new `overall` is `not_eligible` and the old `overall` is not.
  `overall` `unknown` gives no entry.
- Fee of the channel: `fee.online` or `fee.esahaj` when the fee has a `rowId`; `{ code }` when the
  engine gives a fee code (only the key `code`, no `params`); `{ code: 'no_esahaj_fee' }` when the
  channel is `esahaj` and the row has no `esahaj` total. `feeChanges`: the 2 fees are not equal
  (2 numbers by value, 2 codes by the code). `differencePaise` = `newFee - oldFee`, or `null` when
  1 fee is a code.
- Each list is in the order of `applicationId` (compare of code units, not of the locale). The
  result holds no value of `values`.

- [ ] **Step 1: failing tests.** `test/support/apps.ts` builds `APPS` (`A-0001` to `A-0006`) and `A-0007` from the table "Shared values" of the test-case file; the base values are the values of the candidate `c32-sample` of `drives/kp_cons_2024/v1.candidates.json` (G, M, born 1999-06-15). The loader results `K1`, `K2`, `K3`, `K2A`, `K2L`, `K2N`, `W1` are made in the test as in Task 3. Tests:
  - `TC-R1-29-33 fee differences of a higher fee`: `recheckApplications(K1, K2, APPS)` → `ok: true`, `checked: 6`, `notEligible: []`, `otherVersion: []`, `feeChanges` `toStrictEqual` the 4 entries: (`A-0001`, `submitted`, `online`, 17000, 18000, 1000), (`A-0003`, `submitted`, `online`, 17000, 18000, 1000), (`A-0004`, `draft`, `online`, 17000, 18000, 1000), (`A-0005`, `submitted`, `esahaj`, 19300, 20300, 1000).
  - `TC-R1-29-34 not eligible now, and the last allowed birth date`: `(K1, K2A, APPS)` → `notEligible` exactly `[{ applicationId: 'A-0003', status: 'submitted', ageResult: 'over_age', failedRules: ['age'] }, { applicationId: 'A-0005', status: 'submitted', ageResult: 'over_age', failedRules: ['age'] }]`; `A-0004` is not in the list; `feeChanges: []`.
  - `TC-R1-29-35 a lower fee`: `(K1, K2L, APPS)` → `A-0001`, `A-0003`, `A-0004`: 17000, 16000, -1000; `A-0005`: 19300, 18300, -1000; `notEligible: []`.
  - `TC-R1-29-36 only a change is listed`: `(K1, K2A, [A-0006, A-0007])` → `checked: 2`, `notEligible: []`, `feeChanges: []`.
  - `TC-R1-29-37 other drive and not newer`: `(K1, W1, APPS)` → exactly `{ ok: false, code: 'different_drive' }`; `(K2, K1, APPS)` and `(K1, K1, APPS)` → exactly `{ ok: false, code: 'version_not_newer' }`.
  - `TC-R1-29-38 no application`: `(K1, K2, [])` → exactly `{ ok: true, checked: 0, notEligible: [], feeChanges: [], otherVersion: [] }`.
  - `TC-R1-29-39 applications of another version`: `(K2, K3, apps)` with `A-0002` `configVersion` 1 and the others 2 → `otherVersion: ['A-0002']`, `checked: 5`, `feeChanges: []`, `A-0002` in no other list.
  - `TC-R1-29-40 pure, ordered, no personal value`: `APPS` reversed, deep copies of the 3 inputs; 2 calls give deep-equal results, equal to the result of TC-R1-29-33; the inputs are deep-equal to the copies; `JSON.stringify(result)` does not contain `Sk. Rahaman`, `শেখ রহমান`, `1999-06-15`, `name_en` or `birth_date`.
  - `TC-R1-29-41 a fee code`: `(K1, K2N, APPS)` → `feeChanges` contains exactly 1 entry for `A-0002`: `{ applicationId: 'A-0002', status: 'submitted', channel: 'online', oldFee: 2000, newFee: { code: 'no_fee_rule' }, differencePaise: null }`; `A-0001`, `A-0003`, `A-0004`, `A-0005` are not in `feeChanges`.
- [ ] **Step 2: run.** `pnpm --filter @prb/drives test recheck`. Expected: fail (`recheckApplications` is not exported).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-33 to -41 pure re-check of applications`.
- [ ] **Step 4: code.** Write `recheck.ts` (no Node API). Export the function and the types.
- [ ] **Step 5: run.** `pnpm --filter @prb/drives test`. Expected: pass, coverage 95 % or more.
- [ ] **Step 6: commit.** `feat(drives): pure re-check of applications for a corrigendum (R1-29)`.

### Task 5: Central migration 0011

**Files:**

- Create: `packages/db/migrations/central/0011_drive_config_publish.sql`
- Create: `packages/db/test/drive-config-publish.test.ts` (model: `packages/db/test/drive-config-version.test.ts`)
- Modify: each test list that names the central migrations or tables. Run
  `rg -l "0010_duplicate_check|duplicate_check_work|duplicate_entry" packages apps --glob '!**/dist/**'`
  and add `0011_drive_config_publish` and the 4 tables to each list. Known files:
  `packages/audit/test/anchor-migration.test.ts`, `packages/audit/test/with-audit.test.ts` (rights
  maps of `prb_app` and `prb_read`), `packages/db/test/audit-default-rights.test.ts`,
  `audit-redaction.test.ts`, `audit-triggers.test.ts` (key arguments, extra triggers, table lists),
  `candidate-account.test.ts`, `delete-guard-refusal.test.ts`, `delete-guard-runner.test.ts`,
  `delete-guard-person.test.ts`, `notification-log.test.ts`, `staff-account.test.ts`,
  `summary-migrate.test.ts`, and the lists in `packages/test-world/src` and `packages/summary/test`.

**Interfaces (the SQL of the migration; follow the style of 0008 and 0010):**

```sql
create table public.drive_config_test_set (
  drive_code text not null,
  version integer not null,
  candidates text not null check (octet_length(candidates) between 1 and 8388608),
  open_points text check (open_points is null or octet_length(open_points) <= 1048576),
  recorded_at timestamptz not null default now(),
  primary key (drive_code, version),
  foreign key (drive_code, version) references public.drive_config_version (drive_code, version)
);
-- trigger drive_config_test_set_insert_only(): the same body as drive_config_version_insert_only()
-- (UPDATE, DELETE, and TRUNCATE of a table that is not empty: errcode 42501,
--  message drive_config_test_set_is_insert_only)

create table public.drive_config_publish (
  drive_code text not null,
  version integer not null,
  state text not null check (state in ('prepared','approved','refused','awaiting_recheck',
                                       'recheck_refused','published','superseded')),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  prepared_by uuid not null references public.staff_account (id),
  prepared_at timestamptz not null,
  decided_by uuid references public.staff_account (id),
  decided_at timestamptz,
  refusal_reason text check (refusal_reason is null or char_length(refusal_reason) between 1 and 1000),
  published_by uuid references public.staff_account (id),
  published_at timestamptz,
  live_at timestamptz,
  superseded_at timestamptz,
  primary key (drive_code, version),
  foreign key (drive_code, version) references public.drive_config_version (drive_code, version),
  constraint drive_config_publish_two_persons check (decided_by is distinct from prepared_by),
  constraint drive_config_publish_decided check ((decided_by is null) = (decided_at is null))
);
create unique index drive_config_publish_one_published
  on public.drive_config_publish (drive_code) where state = 'published';
create unique index drive_config_publish_one_in_progress
  on public.drive_config_publish (drive_code)
  where state in ('prepared','approved','awaiting_recheck');

create table public.drive_config_recheck (
  id bigint generated always as identity primary key,
  drive_code text not null,
  from_version integer not null,
  to_version integer not null check (to_version > from_version),
  state text not null check (state in ('awaiting_approval','approved','refused','stale')),
  made_at timestamptz not null,
  checked integer not null check (checked >= 0),
  not_eligible integer not null check (not_eligible >= 0),
  fee_changed integer not null check (fee_changed >= 0),
  other_version integer not null check (other_version >= 0),
  marker_count integer not null check (marker_count >= 0),
  marker_last_id text,
  decided_by uuid references public.staff_account (id),
  decided_at timestamptz,
  reason text check (reason is null or char_length(reason) between 1 and 1000),
  foreign key (drive_code, to_version) references public.drive_config_publish (drive_code, version)
);
create unique index drive_config_recheck_one_open
  on public.drive_config_recheck (drive_code, to_version) where state = 'awaiting_approval';

create table public.drive_config_recheck_item (
  recheck_id bigint not null references public.drive_config_recheck (id),
  application_id text not null check (application_id ~ '^[A-Za-z0-9-]{1,40}$'),
  kind text not null check (kind in ('not_eligible','fee_change')),
  status text not null check (status in ('draft','submitted')),
  channel text check (channel in ('online','esahaj')),
  age_result text,
  failed_rules jsonb,
  old_fee_paise bigint, old_fee_code text,
  new_fee_paise bigint, new_fee_code text,
  difference_paise bigint,
  primary key (recheck_id, application_id, kind)
);
```

Rights (explicit, as 0010): `revoke all on <each table> from public, prb_app, prb_read`. Then:
`drive_config_test_set`: `grant select to prb_app`. `drive_config_publish`: `grant select, insert`
and `grant update (state, content_hash, prepared_by, prepared_at, decided_by, decided_at,
refusal_reason, published_by, published_at, live_at, superseded_at) to prb_app`.
`drive_config_recheck`: `grant select, insert`, `grant update (state, decided_by, decided_at,
reason) to prb_app`, and `usage` on its identity sequence if the style of 0010 needs it.
`drive_config_recheck_item`: `grant select, insert to prb_app`. `prb_read`: nothing. No `delete`,
no `truncate`. The owner is `prb_owner` (the migration login makes the tables as 0010 does). The
migration runner adds `audit_row`, `audit_truncate` and `audit_delete_guard` to each table. No
column is a secret: no change to the redaction lists of `packages/db/src/audit-triggers.ts`.

- [ ] **Step 1: failing tests** in `drive-config-publish.test.ts` (1 world; a superuser seeds 2 staff rows, the drive `kp_cons_2024` with versions 1 and 2, a publish row for version 1 `published` and for version 2 `awaiting_recheck`, 1 re-check row and 1 item row: the state `G3` in table form):
  - `TC-R1-29-60 rights, check constraint, owner, and a direct SQL change is audited (Review Focus line 3)`: with the audit context set (`prb.actor_id` `staff-test`, `prb.reason` `test`): as `prb_app`, `delete from` and `truncate` on `drive_config_publish`, `drive_config_recheck`, `drive_config_recheck_item` each give SQLSTATE `42501`; `update public.drive_config_publish set decided_by = prepared_by` gives `23514`. As `prb_read`: `select` on each of the 4 new tables gives `42501`. As the superuser: `update public.drive_config_publish set state = 'published' where version = 2` (after version 1 is set to `superseded` in the same statement group) gives 1 `audit_change` row for that statement with `operation` `UPDATE`, `db_user` = the superuser name, the old `state` `awaiting_recheck` and the new `state` `published`; `checkAuditChain` gives `status: 'ok'` for `audit_change`. The owner of each of the 4 tables (`pg_tables.tableowner`) is `prb_owner`.
  - `TC-R1-29-59 (c) prb_app cannot write a version or a test set`: as `prb_app`, a valid `insert` into `drive_config_version` and into `drive_config_test_set` each give `42501`.
  - `TC-R1-29-60 (shape) columns, indexes and triggers`: the column list of each table (name, type, nullable) is the list above; a second `published` row for 1 drive gives `23505`; a second in-progress row for 1 drive gives `23505`; a second `awaiting_approval` row for 1 drive and version gives `23505`; `update` and `delete` on `drive_config_test_set` as the superuser give `42501` with the message `drive_config_test_set_is_insert_only`; each table has the 3 audit triggers; a `state` `'live'` gives `23514`; `application_id` `"x'--"` gives `23514`.
- [ ] **Step 2: run.** `pnpm --filter @prb/db test drive-config-publish`. Expected: fail (relation `drive_config_publish` does not exist).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-60, -59 (c) tables of the configuration publish`.
- [ ] **Step 4: code.** Write the migration. Change the test lists found by the `rg` command.
- [ ] **Step 5: run.** `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test`, `pnpm --filter @prb/summary test`, `pnpm --filter @prb/test-world test`, `pnpm --filter @prb/repo-tests test db-files`. Expected: pass.
- [ ] **Step 6: commit.** `feat(db): central tables of the configuration publish, migration 0011 (R1-29)`.

### Task 6: `drive-config record` stores the test candidate file

**Files:**

- Modify: `packages/drive-config/src/record.ts`, `packages/drive-config/src/tables.ts`
- Create: `packages/drive-config/test/record-test-set.test.ts`
- Modify: the record tests that count `audit_change` rows of 1 record (`packages/drive-config/test/record.test.ts`; grep `audit_change`)

**Interfaces:** `Version` gets 2 fields: `candidates: string` (the UTF-8 text of
`files.candidates`) and `openPoints: string | null`. `prepareRecord(files)` fills them.
`insertVersion(trx, record)` also inserts 1 row into `drive_config_test_set` in the same
transaction (parameters only). `recordDriveConfig` and `recordPrepared` keep their signatures and
results.

- [ ] **Step 1: failing tests** (`startConfigWorld`, `record()` of `test/support`):
  - `TC-R1-29-20 (record) the record stores the candidate file text with the version`: after `record(url, root, 'kp_cons_2024', 1)`: 1 row in `drive_config_test_set` with `candidates` byte-equal to the file `v1.candidates.json` of the tree and `open_points` byte-equal to the open point file (or `null` when the file set has none); the `audit_change` rows of the version row and of the set row have the same `event_id` as the 1 `audit_event` `drive_config.recorded`.
  - `TC-R1-29-20 (record again) a second record of the same version writes nothing`: the result has `recorded: false`; the row counts of both tables and the audit counts are unchanged.
  - `TC-R1-29-20 (backfill) a version with no stored set gets it at the next record`: as the superuser with the guard off, delete the set row; run the record again: `recorded: false`, 1 new set row, exactly 1 new `audit_event` with `action` `drive_config.test_set_recorded`, `object_id` `kp_cons_2024/1`; the version row is byte-equal. A record with another content for the same version still gives its R1-10 error and writes no set row.
  - `TC-R1-29-20 (failure) a failed insert of the set leaves no version row`: as the superuser, `revoke insert on drive_config_test_set` from the migration login is not possible for an owner, so make the failure with a candidate text of 8388609 bytes built in the test if the loader allows it; else skip this test and say so in the PR. (The limit of `DRIVE_LIMITS.candidateBytes` is 8388608.)
- [ ] **Step 2: run.** `pnpm --filter @prb/drive-config test record-test-set`. Expected: fail (0 rows in `drive_config_test_set`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-20 record stores the test candidate file`.
- [ ] **Step 4: code.** Change `record.ts` as in Interfaces. The backfill runs under the advisory lock 7265 of the record, in `withAudit` with `actorRole: 'system'`.
- [ ] **Step 5: run.** `pnpm --filter @prb/drive-config test`. Expected: pass.
- [ ] **Step 6: commit.** `feat(drive-config): record stores the test candidates of a version (R1-29)`.

### Task 7: Store `@prb/drive-config/publish`, `listReadyDrives`, test support

**Files:**

- Create: `packages/drive-config/src/publish/store.ts`, `publish/recheck-run.ts`, `publish/types.ts`, `src/publish-entry.ts`
- Create: `packages/drive-config/src/test-support/index.ts`, `test-support/versions.ts`, `test-support/applications.ts`, `test-support/publish.ts`
- Modify: `packages/drive-config/package.json` (exports `./publish` → `dist/publish-entry.js`, `./test-support` → `dist/test-support/index.js`; dependency `@prb/staff`: `workspace:*`), `src/read.ts` (`listReadyDrives`), `src/tables.ts`
- Modify: `packages/drive-config/test/support/record.ts` and `trees.ts` (they import the moved builders), `packages/drive-config/test/list-ready.test.ts`
- Create: `packages/drive-config/test/publish.test.ts`
- Modify: `packages/repo-tests/src/build-order.test.ts` only if it has a list of the dependencies of `@prb/drive-config`

**Interfaces (`@prb/drive-config/publish`; `Trx` = `Transaction<CentralTables>`, `Db` = `QueryExecutorProvider` as in `src/read.ts`):**

```ts
export type PublishState =
  | 'recorded'
  | 'prepared'
  | 'approved'
  | 'refused'
  | 'awaiting_recheck'
  | 'recheck_refused'
  | 'published'
  | 'superseded';
export interface VersionEntry {
  version: number;
  state: PublishState;
  contentHash: string;
  recordedAt: Date;
  preparedBy: string | null;
  preparedAt: Date | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  refusalReason: string | null;
  publishedBy: string | null;
  publishedAt: Date | null;
  liveAt: Date | null;
}
export type Refusal =
  | {
      code:
        | 'drive_not_found'
        | 'version_not_found'
        | 'recheck_not_found'
        | 'drive_not_ready'
        | 'version_not_newer'
        | 'version_unreadable'
        | 'content_changed'
        | 'approver_is_preparer'
        | 'test_candidates_missing'
        | 'test_candidates_failed'
        | 'recheck_stale'
        | 'same_version';
    }
  | { code: 'invalid_state'; state: PublishState }
  | { code: 'version_in_progress'; version: number }
  | { code: 'version_unreadable'; detail: 'content_hash_mismatch' | 'invalid_content' };
export type Outcome<T> = ({ ok: true } & T) | ({ ok: false } & Refusal);

export function listDriveStates(db: Db): Promise<DriveStateEntry[]>; // route 1
export function listVersions(
  db: Db,
  driveCode: string,
): Promise<Outcome<{ publishedVersion: number | null; versions: VersionEntry[] }>>;
export function readVersionConfig(
  db: Db,
  driveCode: string,
  version: number,
): Promise<Outcome<{ config: LoadedDriveConfig; contentHash: string }>>;
export function runTestCandidates(
  db: Db,
  driveCode: string,
  version: number,
): Promise<TestCandidateReport>;
export function compareVersions(
  db: Db,
  driveCode: string,
  from: number,
  to: number,
): Promise<Outcome<{ identical: boolean; sections: Record<ChangeSection, ReadableChange[]> }>>;
export function prepareVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; now: Date },
): Promise<Outcome<{ state: 'prepared'; contentHash: string; from: PublishState }>>;
export function approveVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; contentHash: string; now: Date },
): Promise<Outcome<{ state: 'approved'; contentHash: string }>>;
export function refuseVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'refused' }>>;
export function planPublish(
  db: Db,
  input: { driveCode: string; version: number },
): Promise<Outcome<PublishPlan>>;
export function publishFirst(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; now: Date },
): Promise<Outcome<{ state: 'published' }>>;
export function storeRecheck(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; now: Date; run: RecheckRun },
): Promise<
  Outcome<{
    state: 'awaiting_recheck';
    recheck: { checked: number; notEligible: number; feeChanged: number };
  }>
>;
export function readRecheck(
  db: Db,
  driveCode: string,
  version: number,
  limit: number,
): Promise<Outcome<RecheckView>>;
export function approveRecheck(
  trx: Trx,
  input: {
    driveCode: string;
    version: number;
    actorId: string;
    reason: string | null;
    now: Date;
    marker: RecheckMarker;
  },
): Promise<Outcome<{ state: 'published'; fromVersion: number }>>;
export function refuseRecheck(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'recheck_refused' }>>;

export interface ApplicationSource {
  page(
    driveCode: string,
    options: { afterId: string | null; limit: number },
  ): Promise<readonly RecheckApplication[]>;
}
export interface RecheckMarker {
  count: number;
  lastId: string | null;
}
export interface RecheckRun {
  fromVersion: number;
  toVersion: number;
  marker: RecheckMarker;
  checked: number;
  notEligible: RecheckNotEligible[];
  feeChanges: RecheckFeeChange[];
  otherVersion: number;
}
export const RECHECK_PAGE_SIZE = 1000;
export class RecheckPortInvalid extends Error {} // the port broke its contract
export class RecheckSourceUnavailable extends Error {} // the port threw
export function collectRecheck(
  source: ApplicationSource,
  input: { driveCode: string; oldConfig: DriveConfigResult; newConfig: DriveConfigResult },
): Promise<RecheckRun>;
export function readRecheckMarker(
  source: ApplicationSource,
  driveCode: string,
): Promise<RecheckMarker>;
```

`PublishPlan` = `{ kind: 'first' } | { kind: 'corrigendum'; fromVersion: number; oldConfig; newConfig } | { kind: 'renew'; fromVersion: number; stored: RecheckMarker; oldConfig; newConfig }`.
`LoadedDriveConfig` is the ok branch of `DriveConfigResult`. `TestCandidateReport` =
`{ status: 'passed' | 'failed' | 'missing'; total; passed; failed; results }`.

Store rules:

- Each function that takes a `Trx` first runs
  `select pg_advisory_xact_lock(${sql.lit(7266)}, hashtext(${driveCode}))` and then reads the rows
  again. The key 7266 is new (7262 to 7265 are in use).
- The state of a version with no publish row is `recorded`.
- **prepare**, checks in this order: no `drive_database` row → `drive_not_found`; no version row →
  `version_not_found`; the drive state is not `ready` → `drive_not_ready`; the own state is
  `prepared`, `approved`, `awaiting_recheck`, `published` → `invalid_state` with the state; the
  version is not higher than the highest version in `published` or `superseded` →
  `version_not_newer`; another version of the drive is in progress → `version_in_progress` with
  its number; the stored hash is not the hash of the content, or the loader refuses the content →
  `version_unreadable` with `detail`; no test set row → `test_candidates_missing`. Then: insert
  the row, or (from `refused`, `recheck_refused`) update it: `state` `prepared`, `content_hash`,
  `prepared_by`, `prepared_at`, and `null` in `decided_by`, `decided_at`, `refusal_reason`,
  `published_by`, `published_at`.
- **approve**: not found codes; state not `prepared` → `invalid_state`; `actorId` equals
  `prepared_by` → `approver_is_preparer`; `contentHash` not equal to `content_hash` of the version
  row or of the publish row → `content_changed`; content check → `version_unreadable`;
  `runTestCandidates` `missing` → `test_candidates_missing`, `failed` → `test_candidates_failed`.
  Then `state` `approved`, `decided_by`, `decided_at`.
- **refuse**: not found codes; state not `prepared` → `invalid_state`; `actorId` equals
  `prepared_by` → `approver_is_preparer`. Then `state` `refused`, `decided_by`, `decided_at`,
  `refusal_reason`.
- **planPublish** (no lock, no write): not found codes; state `awaiting_recheck` → kind `renew`
  with the marker of the open re-check row (P1); state not `approved` → `invalid_state`; drive not
  `ready` → `drive_not_ready`; version not higher than the published version →
  `version_not_newer`; content check of the version (and of the published version for a
  corrigendum) → `version_unreadable`; no published version → kind `first`; else `corrigendum`.
- **publishFirst**: under the lock, the checks of the plan again; then `state` `published`,
  `published_by`, `published_at`, `live_at`.
- **storeRecheck**: under the lock, the checks again (state `approved`, or `awaiting_recheck` for a
  `renew`; the published version is still `run.fromVersion`, else `invalid_state`). A `renew` sets
  the open re-check row to `stale`. Insert the re-check row (`awaiting_approval`, the counts, the
  marker) and the item rows in groups of 500 rows with parameters. Set `state` `awaiting_recheck`,
  `published_by`, `published_at`. The published version does not change.
- **approveRecheck**: under the lock: state not `awaiting_recheck` → `invalid_state`; no open
  re-check row → `recheck_not_found`; `input.marker` not equal to the stored marker →
  `recheck_stale` (nothing is written). Then: the old published row → `superseded`,
  `superseded_at` (first, because of the unique index); this version → `published`, `live_at`; the
  re-check row → `approved`, `decided_by`, `decided_at`, `reason`.
- **refuseRecheck**: the same checks without the marker; this version → `recheck_refused` and
  `refusal_reason` = the reason; the re-check row → `refused`, `decided_by`, `decided_at`, `reason`.
- **runTestCandidates**: read the version content and the set row; call `runDrive` of
  `@prb/drives` with the config bytes, the path `<driveCode>/v<version>.json`, the candidate text
  and the open point text (read `packages/drives/src/runner.ts` for the exact `DriveFiles` type).
- **collectRecheck**: call `source.page(driveCode, { afterId, limit: 1000 })` from `afterId: null`
  until a page is empty; `afterId` is the last ID of the page before. Check each page: at most
  1000 entries; each `applicationId` matches `^[A-Za-z0-9-]{1,40}$`; each ID is higher than the ID
  before it (also across pages); `status`, `channel`, `configVersion` have the types of the
  contract. A failed check throws `RecheckPortInvalid`. An error of `page` throws
  `RecheckSourceUnavailable` (the cause is not copied into the message). Call
  `recheckApplications` for each page and join the lists. The function keeps no `values` after a
  page. `readRecheckMarker` does the same paging and the same checks and gives only the count and
  the last ID. A worker job can call both functions later (lead decision L7).
- **listReadyDrives** (`src/read.ts`, the only change of `/read`): the drives with state `ready`
  that have a publish row `published`; `version` is the version of that row; the order of the
  drive code. The signature and the type `ReadyDrive` do not change.

Test support (`@prb/drive-config/test-support`, for tests only; no file of `apps/*/src` can import
it, see Task 8):

```ts
export function corrigendum(version?: number, code?: string): ...;   // moved from test/support/record.ts, same signature
export function thirdVersion(): ...;                                  // moved, same signature
export function editedVersionFiles(input: { root: string; driveCode: string; version: number; edit: (config: JsonObject) => void }): DriveFileSet;
export function recheckTestApplications(): RecheckApplication[];      // APPS A-0001 to A-0006
export function fakeApplicationSource(initial?: Record<string, RecheckApplication[]>): ApplicationSource & { calls: PageCall[]; set(driveCode: string, apps: RecheckApplication[]): void; failNext(times: number): void; override(page: ApplicationSource['page'] | null): void };
export function seedPublishStaff(db: Kysely<unknown>, now: Date): Promise<{ preparer: string; approver: string; prbAdmin: string }>;
export function publishForTest(db: Kysely<unknown>, input: { driveCode: string; version: number; now?: Date }): Promise<void>;
```

- `editedVersionFiles` reads the committed `v1` files of the drive, sets `version` and
  `rules.version`, applies `edit`, and makes a candidate file that passes `runDrive` for the
  changed rules (it writes the expected values again from `evaluateCandidate`; this is fixture
  data, not an acceptance test).
- `seedPublishStaff` makes 3 accounts if they do not exist (`seed-preparer@prb.example.test`,
  `seed-approver@prb.example.test` with the role `super_admin`, `seed-prb-admin@prb.example.test`
  with `prb_admin`) with `insertStaffAccount` of `@prb/staff` inside `withAudit` (`actorRole:
'system'`, action `test.seed_staff`). The password hash is a text in the Argon2id form made from
  `randomBytes` at run time (as `unusableHash()` of `packages/test-world/src/seed.ts`); no person
  can log in with it.
- `publishForTest` writes the rows directly in 1 `withAudit` transaction (action
  `test.seed_publish`): the current `published` row of the drive → `superseded`; the row of the
  version → `published` with `prepared_by` = preparer, `decided_by` = approver, `published_by` =
  preparer and the content hash of the version row. It does not run the test candidates (the
  R1-13 seeds have versions with no set). It needs a login with the rights of `prb_app` or more.

- [ ] **Step 1: failing tests.** `publish.test.ts` (1 `startConfigWorld`; the 4 committed drives recorded once; `kp_cons_2024` `v2`, `v3`; `t_creating`, `t_failed` rows as in `list-ready.test.ts`; 3 staff IDs from `seedPublishStaff`; a `prb_app` Kysely; before each test: delete the publish and re-check rows as the superuser with the guard off). Each store call runs in `withAudit` with a test context. Tests:
  - `TC-R1-29-50 the list has only drives with a published version`: `listReadyDrives(db)` → `[]`; after prepare, approve, publish of `kp_si_2023` 1, `kp_cons_2024` 1, `wbp_cons_2024` 1 with the store functions: exactly `[{ driveCode: 'kp_cons_2024', version: 1 }, { driveCode: 'kp_si_2023', version: 1 }, { driveCode: 'wbp_cons_2024', version: 1 }]`, also inside a `prb_app` transaction; `wbp_si_2024` is not listed.
  - `TC-R1-29-53 a drive that is not ready is not listed; a first publish lists at once`: `publishForTest` for `t_creating` and `t_failed` version 1 → `[]`; then the 3 store steps for `wbp_si_2024` 1 → `[{ driveCode: 'wbp_si_2024', version: 1 }]`; no re-check row.
  - `TC-R1-29-51 (store) the list changes only at the re-check approval`: after each of: prepare 2, approve 2, `storeRecheck` 2, `refuseRecheck`, prepare 2 again, approve (by the third staff ID), `storeRecheck`, the version of `kp_cons_2024` is 1; after `approveRecheck` it is 2.
  - `TC-R1-29-10 (store) prepare order of the checks`: published version → `{ code: 'invalid_state', state: 'published' }`; version 3 while version 2 is `prepared`, `approved`, `awaiting_recheck` → `{ code: 'version_in_progress', version: 2 }`; `t_creating` → `drive_not_ready`; unknown drive → `drive_not_found`; version 9 → `version_not_found`; a version with no set row (deleted as the superuser) → `test_candidates_missing`.
  - `TC-R1-29-14 (store) the approver is not the preparer`: approve and refuse with the preparer ID → `approver_is_preparer`; the row is byte-equal.
  - `TC-R1-29-15 (store) content hash`: 64 times `0` and the hash of version 1 → `content_changed`.
  - `TC-R1-29-20 (store) test candidates before the approval`: a version made with `editedVersionFiles` and then a set row whose `c32-sample` expects `fee.online` 17100 (seeded as the superuser) → `test_candidates_failed`; `runTestCandidates` of `wbp_si_2024` 1 → `status: 'passed'` and `results` deep-equal to the key `results` of `drives/wbp_si_2024/v1.report.json`.
  - `TC-R1-29-22 (store) a corrigendum stores the list and keeps the published version`: `collectRecheck(fake, …)` with `recheckTestApplications()` → `checked: 6`, 4 fee changes, marker `{ count: 6, lastId: 'A-0006' }`; `storeRecheck` → 1 re-check row `awaiting_approval`, 4 item rows of kind `fee_change`; `listVersions` gives `publishedVersion: 1`.
  - `TC-R1-29-42 (store) paging`: 2501 applications `B-00001` to `B-02501` → 4 `page` calls with `afterId` `null`, `B-01000`, `B-02000`, `B-02501` and `limit` 1000; 2501 item rows.
  - `TC-R1-29-49 (store) port contract`: a double ID, an ID `''`, 1001 entries, a wrong order → each rejects with `RecheckPortInvalid`; a `page` that throws → `RecheckSourceUnavailable` whose message does not hold the message of the cause.
  - `TC-R1-29-86 (store) a changed marker`: `approveRecheck` with the marker `{ count: 7, lastId: 'A-0008' }` → `recheck_stale`, each row byte-equal; `planPublish` gives kind `renew`; `storeRecheck` with the new run → the old re-check row `stale`, 1 new row `awaiting_approval`; `approveRecheck` with the new marker → `published`, version 1 `superseded`.
  - `TC-R1-29-45 (store) a refused re-check can be prepared again`: `refuseRecheck` → `recheck_refused`, `refusal_reason` = the reason; `prepareVersion` → `prepared` with `decided_by` `null`.
  - `TC-R1-29-23 (store) publish checks the published version again`: the publish row of version 2 set to `approved` as the superuser while version 3 is published → `planPublish` gives `version_not_newer`.
  - `TC-R1-29-54 (store)`: in `list-ready.test.ts`, TC-R1-13-06 (store) seeds a `published` row with `publishForTest` for each listed drive; TC-R1-13-07 (store) publishes version 2 with the store functions through `storeRecheck` and `approveRecheck`, and expects the published version (2), and expects 1 while version 3 is only recorded.
- [ ] **Step 2: run.** `pnpm --filter @prb/drive-config test publish list-ready`. Expected: fail (the module `src/publish/store.ts` does not exist).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-50, -53, -54 and the store tests of the configuration publish`.
- [ ] **Step 4: code.** Write the store, the collect function, the entry file, the test support and the change of `listReadyDrives`. Move the builders from `test/support` to `src/test-support` with no change of behaviour.
- [ ] **Step 5: run.** `pnpm install` (workspace link of `@prb/staff`), `pnpm --filter @prb/drive-config test` (coverage 80 % or more), `pnpm --filter @prb/repo-tests test build-order`. Expected: pass. The R1-13 API tests fail until Task 13; do Task 13 before the pull request.
- [ ] **Step 6: commit.** `feat(drive-config): publish store, re-check collect and the published version in the drive list (R1-29)`.

### Task 8: Boundary scan

**Files:**

- Modify: `packages/repo-tests/src/drives-boundaries.test.ts`

- [ ] **Step 1: failing tests.**
  - Change `FULL_IMPORT` of TC-R1-10-46 (b) to `/@prb\/drive-config(?!\/(?:read|publish)['"`])/`. The forbidden words and the route check do not change. Add to the self-check cases of the test (if it has them): `'@prb/drive-config/publish'`is allowed;`'@prb/drive-config'`, `'@prb/drive-config/test-support'`, `'@prb/drive-config/publisher'` are refused.
  - `TC-R1-29-59 (a) the entries of @prb/drive-config have exact export lists`: `/read` exports exactly `latestConfigVersion`, `listReadyDrives`, `readConfigVersion` (TC-R1-10-46 (read), no change). `/publish` exports exactly (sorted): `RECHECK_PAGE_SIZE`, `RecheckPortInvalid`, `RecheckSourceUnavailable`, `approveRecheck`, `approveVersion`, `collectRecheck`, `compareVersions`, `listDriveStates`, `listVersions`, `planPublish`, `prepareVersion`, `publishFirst`, `readRecheck`, `readRecheckMarker`, `readVersionConfig`, `refuseRecheck`, `refuseVersion`, `runTestCandidates`, `storeRecheck`. No export name of `/publish` matches `/record|insert|create/i`.
  - `TC-R1-29-59 (a, sources) only packages/drive-config/src names the publish tables in SQL`: no file of `apps/*/src` and of `packages/*/src` other than `packages/drive-config/src` and `packages/db` holds `drive_config_publish`, `drive_config_recheck` or `drive_config_test_set`.
- [ ] **Step 2: run.** `pnpm --filter @prb/repo-tests test drives-boundaries`. Expected: the export-list test fails until Task 7 is on the branch; with Task 7, the test of the changed `FULL_IMPORT` self-check fails before the regex change.
- [ ] **Step 3: commit.** `test(red): TC-R1-29-59 (a) entries of @prb/drive-config`.
- [ ] **Step 4: code.** The regex change (it is test code; the product change is Task 7).
- [ ] **Step 5: run.** `pnpm --filter @prb/repo-tests test`. Expected: pass.
- [ ] **Step 6: commit.** `test(repo): allow the subpath @prb/drive-config/publish in the app sources (R1-29)`.

### Task 9: API module, read routes and compare

**Files:**

- Create: `apps/api/src/drive-publish/drive-publish.module.ts`, `drive-publish.controller.ts`, `drive-publish.service.ts`, `drive-publish.dto.ts`, `application-source.ts`
- Modify: `apps/api/src/groups.ts` (`admin: [AdminMetaModule, DuplicateModule, DashboardModule, DrivePublishModule]`)
- Modify: `apps/api/package.json` (new `exports` entry `./application-source` → the built `drive-publish/application-source.js`, next to `./app`)
- Create: `apps/api/test/publish-world.ts`, `apps/api/test/drive-publish-read.test.ts`
- Modify (only if `AuditWorld` gives no access to the server log): `packages/test-world/src` — a read-only method `serverLog(): Promise<string>` with 1 test in that package

**Interfaces:**

```ts
// application-source.ts
export const APPLICATION_SOURCE = Symbol('APPLICATION_SOURCE');
export const NO_APPLICATIONS: ApplicationSource = { page: () => Promise.resolve([]) }; // until R1-14
export function applicationSourceModule(source: ApplicationSource): DynamicModule;       // global module, for tests
// service constructor
constructor(@Inject(STAFF_RUNTIME) runtime: StaffRuntime, @Inject(LOGGER) logger: Logger,
            @Optional() @Inject(APPLICATION_SOURCE) source?: ApplicationSource) // default NO_APPLICATIONS
```

The controller uses the pattern of `apps/api/src/duplicate` (`callOf(req)` = `{ actor:
staffOf(req).account, auditOf: (action) => auditContextOf(req, action), requestId:
requestIdOf(req) }`) and of `apps/api/src/dashboard` (`noQuery(req)`, the `DRIVE_CODE_PATTERN`
check before the audit context). The service runs each read in `withAudit(runtime.db, ctx, (trx)
=> …)` and throws `CodedHttpException` in the callback for a refusal. Staff names:
`findStaffById(runtime.db, id)` for each distinct ID of the answer (an ID with no account gives
`{ id, name: '' }`). The word `drive_config_version` is not in a file of this folder.

`publish-world.ts`: `usePublishWorld()` on `useStaffWorld({ drives: [] })`. Once for each file: it
records the 4 committed drives with `recordDriveConfig` (test code, migration login of the world),
and `kp_cons_2024` `v2` = `corrigendum()` and `v3` = `thirdVersion()` of
`@prb/drive-config/test-support`; it inserts the rows `t_empty` (`ready`, no version),
`t_creating`, `t_failed` (version 1) as the superuser; it seeds the accounts `SA1`, `SA2`, `SA3`
(`সৌরভ পাল`), `PA1` (`ANITA ROY`), `PA3`, `PU1`, `VO1`, `SN`, `SM` of the test-case file with
`seedAccount`; it starts `M` with `m({ modules: [applicationSourceModule(fake)] })` where `fake` =
`fakeApplicationSource({ kp_cons_2024: recheckTestApplications() })`. Helpers: `reset()` (before
each test: as the superuser with the guard off, delete the rows of the 3 publish and re-check
tables, the versions above 3 of `kp_cons_2024` and above 1 of the other drives with their set
rows; reset the fake port), `P(code, n)`, `g1()`, `g2()`, `g3()` (through the API, as the
test-case file), `recordEdited(code, version, edit)`, `replaceVersion(code, version, files)` (for
`GA`), `publishRows()`, `nothingChanged(before)` (the byte-equal check of the 4 tables, the audit
counts, and that the fake port has only `page` calls), `statementLog()` (it sets `log_statement =
'all'` with `alter system` and `pg_reload_conf()` once, and reads the server log).

- [ ] **Step 1: failing tests** in `drive-publish-read.test.ts`:
  - `TC-R1-29-04 the version list has the state and the persons of each version`: `g2()`, `SA1`: `GET /admin/v1/drives/kp_cons_2024/versions` → `200`, header `cache-control: no-store`, `driveCode: 'kp_cons_2024'`, `publishedVersion: 1`, versions in the order 3, 2, 1: 3 `state: 'recorded'` and each person `null`; 2 `state: 'approved'`, `preparedBy: { id: <SA1>, name: 'RINA DAS' }`, `decidedBy: { id: <SA2>, name: 'TAPAS GHOSH' }`, `publishedBy: null`; 1 `state: 'published'`, `publishedBy.id` = `SA1`. Each `contentHash` equals the stored hash (read as the superuser). No entry has the key `content`.
  - `TC-R1-29-05 a PRB admin reads each drive`: `PA1`: the same body as TC-R1-29-04; `t_empty` → `200` exactly `{ driveCode: 't_empty', names: null, publishedVersion: null, versions: [] }` (C1); `t_failed` → 1 entry, version 1, `state: 'recorded'`.
  - `TC-R1-29-06 a bad drive code gives 404 and makes no query`: `g1()`, `SA1`, `x` = `zz99`, `KP_CONS_2024`, `'a' + 'b'.repeat(52)`, `'a' + 'b'.repeat(53)`, `kp_cons_2024'--`, `kp_cons_2024%20or%201=1`, `kp_cons_2024%0A` → each `404` exactly `{ error: 'drive_not_found', requestId }`; `statementLog()` has no line with `'--`, `or 1=1`, `KP_CONS_2024` or the 54-character text; no new `audit_event`.
  - `TC-R1-29-07 a read writes 1 audit event`: `SA1` → exactly 1 new `audit_event` with `action` `drive_config.versions_read`, `object_type` `drive`, `object_id` `kp_cons_2024`, `expectActor` of `SA1` from `IPA`; 0 new `audit_change`. With no cookie: `401`, the audit counts unchanged.
  - `TC-R1-29-19 the version view shows the result of each test candidate`: `g1()`, `SA1` prepares `wbp_si_2024` 1; `SA2`: `GET …/wbp_si_2024/versions/1` → `200`; `testCandidates.status` `passed`, `failed` 0, `total` = `passed` = the count of the report, `results` deep-equal to the key `results` of `drives/wbp_si_2024/v1.report.json`; 1 `audit_event` `drive_config.version_read` with `object_id` `wbp_si_2024/1`. A caller with no cookie: `401`. `PU1`: `403` `forbidden`.
  - `TC-R1-29-26 the compare groups the changes`: `g1()`, `PA1`: `?from=1&to=2` → `200`, `{ driveCode: 'kp_cons_2024', from: 1, to: 2, identical: false }`, `sections.dates` exactly `[{ path: 'closesAt', item: 'closesAt', change: 'changed', old: '2024-03-29T23:59:59+05:30', new: '2024-03-31T23:59:59+05:30' }]`, `sections.fees` exactly `[{ path: 'rules.fee.rows[1].applicationFee', item: 'fee row fee_full', change: 'changed', old: 15000, new: 16000 }]`, `eligibility`, `form`, `other` `[]`. `?from=1&to=3`: the same and `sections.other` exactly `[{ path: 'advertisementNo', item: 'advertisementNo', change: 'changed', old: 'KPCONSLADYCONS24', new: 'KPCONSLADYCONS24/C2' }]`. No entry has the path `version` or `rules.version`.
  - `TC-R1-29-29 compare errors`: `SA1`: (a) `from=2&to=2` → `422` `same_version`; (b) `from=1&to=7` and (c) `kp_si_2023` `from=1&to=2` → `404` `version_not_found`; (d) `from=1`, (e) `from=0&to=2`, (f) `from=1&to=2&drive=wbp_si_2024`, (g) `from=1&to=2&to=3`, (h) `from=1%20or%201=1&to=2` → `400` `bad_request`; (i) `zz99` → `404` `drive_not_found`. Each body has exactly the keys `error`, `requestId`. No new `audit_event`.
  - `TC-R1-29-30 both directions, and no change`: `recordEdited('kp_cons_2024', 4, () => {})`; `?from=2&to=1` → the entries of TC-R1-29-26 with `old` and `new` swapped; `?from=1&to=4` → `identical: true` and each section `[]`.
  - `TC-R1-29-32 a compare writes 1 audit event`: `PA1` → exactly 1 new `audit_event` `drive_config.compared`, `object_type` `drive_config`, `object_id` `kp_cons_2024/1..2`, the actor of `PA1`; 0 new `audit_change`.
  - `TC-R1-29-87 the drive list for the console`: `g2()`. `SA1` and `PA1`: `GET /admin/v1/drives` → `200`, `no-store`, the drives in the order of the code; `kp_cons_2024`: `names.en` `'KP Constable / Lady Constable 2024'`, `publishedVersion: 1`, `inProgress: { version: 2, state: 'approved' }`, `latestVersion: 3`; `wbp_si_2024`: `publishedVersion: null`, `inProgress: null`; `t_empty`: `names: null`, `latestVersion: null`. 1 `audit_event` `drive_config.drives_read`, 0 `audit_change`. `PU1` (with its grant `helpdesk.search`): `403` `forbidden`. `VO1`, no cookie, `SN`: `401`. `SM`: `403` `password_change_required`. `GET /admin/v1/drives?x=1`: `400`. No body of an error holds a drive code.
- [ ] **Step 2: run.** `pnpm --filter @prb/api test drive-publish-read`. Expected: fail (each route gives `404` of the router).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-04 to -07, -19, -26, -29, -30, -32, -87 read routes of the configuration publish`.
- [ ] **Step 4: code.** Write the module with the routes 1, 2, 3, 4 (route 3 gives `recheck: null` until Task 11). Add the audit actions. Register the module in the admin group. The `StaffRouteCheck` must pass at the start of `M`.
- [ ] **Step 5: run.** `pnpm --filter @prb/api test drive-publish-read` and `pnpm --filter @prb/repo-tests test drives-boundaries`. Expected: pass.
- [ ] **Step 6: commit.** `feat(api): version list, version view and compare of a drive configuration (R1-29)`.

### Task 10: API prepare, approve, refuse, first publish

**Files:**

- Modify: `apps/api/src/drive-publish/drive-publish.controller.ts`, `drive-publish.service.ts`, `drive-publish.dto.ts`
- Create: `apps/api/test/drive-publish-flow.test.ts`

**Interfaces:** DTOs: `PrepareBody { reason?: string }`, `ApproveBody { contentHash: string;
reason?: string }`, `RefuseBody { reason?: unknown }` (the service checks the reason as in the
contract, so that a missing reason gives `422` and `reason: 5` gives `400`), `PublishBody {
reason?: string }`. Service methods: `prepare(call, driveCode, version, body)`, `approve(…)`,
`refuse(…)`, `publish(…)`, each `Promise<{ driveCode: string; version: number; state: PublishState;
recheck?: … }>`. Mapping of a `Refusal` to `CodedHttpException`: the status of the contract;
`invalid_state` with `details: { state }`; `version_in_progress` with `details: { version }`;
`version_unreadable` also writes 1 log line `drive_config_unreadable` with `driveCode`, `version`,
`code` (the `detail`) and the request ID. `guarded()`: each other error writes 1 log line
`config_publish_failed` with `errorCode` (the SQLSTATE if the error has one), `requestId`,
`driveCode`, `version`, and gives `500`.

Audit contexts (`auditOf`): object type `drive_config`, object ID `<driveCode>/<version>`, the
reason of the body.

| Action                   | `oldValue`                                      | `newValue`                                      |
| ------------------------ | ----------------------------------------------- | ----------------------------------------------- |
| `drive_config.prepared`  | `{ state: <state before> }`                     | `{ state: 'prepared', contentHash }`            |
| `drive_config.approved`  | `{ state: 'prepared' }`                         | `{ state: 'approved', contentHash }`            |
| `drive_config.refused`   | `{ state: 'prepared' }`                         | `{ state: 'refused' }`                          |
| `drive_config.published` | `{ state: 'approved', publishedVersion: null }` | `{ state: 'published', publishedVersion: <n> }` |

The old state of the prepare is known only in the transaction: use the option `newValue` of
`withAudit` and read `packages/audit/src/with-audit.ts` for a way to set `oldValue` from the
callback; if it has none, read the state before the transaction and check it again under the lock
(a difference gives `invalid_state`).

- [ ] **Step 1: failing tests** in `drive-publish-flow.test.ts` (`usePublishWorld()`):
  - `TC-R1-29-08 prepare writes the row and the audit rows`: `g1()`, `SA1`, body `{ reason: 'Corrigendum KPCONSLADYCONS24/C1' }` → `200` exactly `{ driveCode: 'kp_cons_2024', version: 2, state: 'prepared' }`; the row: `state` `prepared`, `prepared_by` = `SA1`, `prepared_at` = the time of `M`; exactly 1 new `audit_event`: `action` `drive_config.prepared`, `object_type` `drive_config`, `object_id` `kp_cons_2024/2`, `old_value` `{ state: 'recorded' }`, `new_value` `{ state: 'prepared', contentHash: <hash of v2> }`, `reason` the sent text, the actor of `SA1` from `IPA`; 1 or more `audit_change` rows with `table_name` `drive_config_publish`, `db_user` `prb_app` and the `event_id` of the event; `checkAuditChain` gives `ok` for `audit_event` and `audit_change`.
  - `TC-R1-29-09 the version in the path`: `v` = `0`, `1000000`, `-1`, `1.5`, `02`, `abc`, `2e0`, `2%20` → `400` `bad_request`; `999999`, `4` → `404` `version_not_found`; no publish row; no new `audit_event`.
  - `TC-R1-29-10 (a to c) only forward, and 1 version in progress`: (a) prepare version 1 → `409` exactly `{ error: 'invalid_state', state: 'published', requestId }`; (b) prepare 2 → `200`, prepare 3 → `409` exactly `{ error: 'version_in_progress', version: 2, requestId }`; (c) after `SA2` approves 2, prepare 3 → the same `409`. Version 3 has no publish row each time. No `audit_event` for a refused request.
  - `TC-R1-29-12 drive state and locked content`: prepare `t_creating` 1 and `t_failed` 1 → `409` `drive_not_ready`; after the superuser changes 1 character of `content` of `kp_si_2023` 1 (the way of TC-R1-13-06 in `drive-list-world.ts`), prepare → `409` `version_unreadable` and exactly 1 log line `drive_config_unreadable` with `driveCode`, `version`, `code: 'content_hash_mismatch'`, the request ID, and no part of the content; `nothingChanged`.
  - `TC-R1-29-13 a second person approves`: `SA2`, `{ contentHash }` → `200` `{ …, state: 'approved' }`; row: `decided_by` = `SA2`, `prepared_by` = `SA1`; exactly 1 new `audit_event` `drive_config.approved`, `object_id` `kp_cons_2024/2`, `old_value` `{ state: 'prepared' }`, `new_value` `{ state: 'approved', contentHash }`, the actor of `SA2`; chain `ok`.
  - `TC-R1-29-14 the preparer cannot approve or refuse, also with a second session or after a role change`: (a) session `C1`; (b) a second login of `SA1` from `IPB` with `User-Agent: prb-test/2.0`; (c) `SA2` changes the role of `SA1` to `prb_admin` and back with `PUT /admin/v1/staff/<id>/role` and reasons, `SA1` logs in again; (d) the same with refuse `{ reason: 'x' }` → each `403` exactly `{ error: 'approver_is_preparer', requestId }`; version 2 stays `prepared`; no `audit_event` `drive_config.approved` or `drive_config.refused`.
  - `TC-R1-29-15 the approver sends the hash that the approver saw`: (a) no `contentHash`, (b) `'ABC'`, (e) the hash in upper case → `400`; (c) 64 times `0`, (d) the hash of version 1 → `409` `content_changed`; version 2 stays `prepared`; no `audit_event`.
  - `TC-R1-29-16 states move only forward`: the 5 parts of the test-case row with the exact answers: (a) approve, refuse, publish of a `recorded` version → `409` `invalid_state`, `state: 'recorded'`; (b) publish of `prepared` → `state: 'prepared'`; (c) refuse `200`, approve `409` `state: 'refused'`, publish `409` `state: 'refused'`; (d) approve and refuse of `kp_si_2023` 1 → `state: 'published'`; (e) `SA3` prepares again `200`, `SA2` approves `200`, `SA2` refuses `409` `state: 'approved'`. Exactly 3 new state-change `audit_event` rows after the given state (refuse, prepare, approve).
  - `TC-R1-29-17 a refusal with a Bengali reason (Review Focus line 4)`: `SA3`, `{ reason: 'ফি-এর অঙ্ক বিজ্ঞাপনের সঙ্গে মেলে না' }` → `200`, `state: 'refused'`; `audit_event.reason` byte-equal; the version list: `refusalReason` byte-equal, `decidedBy.name` `'সৌরভ পাল'`; header `content-type` `application/json; charset=utf-8`; the raw answer text has no `\u09`.
  - `TC-R1-29-18 reason limits`: (a) no key, (b) `''`, (c) `'   \n'` → `422` `reason_required`; (f) 1001 times `ক` → `422` `reason_too_long`; (g) `reason: 5` → `400`; (d) `'x'` → `200` and `[...audit_event.reason].length` 1; `SA1` prepares again; (e) 1000 times `ক` → `200` and 1000 code points. Each refused request: the row byte-equal, no `audit_event`.
  - `TC-R1-29-20 the approval needs test candidates that pass`: as the superuser: `t_nocand` (a `ready` drive row, version 1 with the content of `kp_cons_2024` `v1` and the code changed, no set row, and a publish row `prepared` by `SA1`: lead decision L1 lets no version with no set through the prepare, see C2) and `t_badcand` (recorded with `recordEdited`, then its set row replaced with the guard off by a text whose `c32-sample` expects `fee.online` 17100; prepared by `SA1` through the API). `SA2` approves each with the right hash → `422` `test_candidates_missing` and `422` `test_candidates_failed`; both stay `prepared`; no `audit_event` `drive_config.approved`. Also: `SA1` prepares a version with no set row → `422` `test_candidates_missing`.
  - `TC-R1-29-21 the first publish of a drive`: `wbp_si_2024` 1 prepared by `SA1`, approved by `SA2`; `SA1` publishes with `{}` → `200` exactly `{ driveCode: 'wbp_si_2024', version: 1, state: 'published' }`; no re-check row; `fake.calls` is `[]`; `listReadyDrives(w.appDb())` includes `{ driveCode: 'wbp_si_2024', version: 1 }`; 1 `audit_event` `drive_config.published` with `old_value` `{ state: 'approved', publishedVersion: null }` and `new_value` `{ state: 'published', publishedVersion: 1 }`.
  - `TC-R1-29-25 a changed content is not published`: `g2()`, then 1 character of `content` of version 2 changed as the superuser → publish `409` `version_unreadable`; `nothingChanged`; `fake.calls` `[]`; `listReadyDrives` gives `kp_cons_2024` version 1.
- [ ] **Step 2: run.** `pnpm --filter @prb/api test drive-publish-flow`. Expected: fail (`404` of the router for each `POST`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-08 to -18, -20, -21, -25 prepare, approve, refuse, first publish`.
- [ ] **Step 4: code.** Add the routes 5, 6, 7 and route 8 for the plan kind `first`. For the kinds `corrigendum` and `renew`, route 8 gives `503` `recheck_unavailable` until Task 11 (a clear temporary answer; Task 11 replaces it).
- [ ] **Step 5: run.** `pnpm --filter @prb/api test drive-publish`. Expected: pass.
- [ ] **Step 6: commit.** `feat(api): prepare, approve, refuse and first publish of a drive configuration (R1-29)`.

### Task 11: API corrigendum publish, port, PRB admin approval

**Files:**

- Modify: `apps/api/src/drive-publish/drive-publish.controller.ts`, `drive-publish.service.ts`, `drive-publish.dto.ts`
- Create: `apps/api/test/drive-publish-recheck.test.ts`, `apps/api/test/application-source.test-d.ts` (or the type-test form that `apps/api` uses; else a `// @ts-expect-error` line in the test file)

**Interfaces:** `RecheckApproveBody { reason?: string }`, `RecheckRefuseBody { reason?: unknown }`.
Publish of a corrigendum, in 3 phases:

1. `planPublish(runtime.db, …)` (no audit context yet).
2. Outside a transaction: kind `corrigendum` → `collectRecheck(source, …)`. Kind `renew` →
   `readRecheckMarker(source, driveCode)`; when it equals the stored marker: `409` `invalid_state`
   with `state: 'awaiting_recheck'`; else `collectRecheck`. `RecheckSourceUnavailable` → 1 log line
   `recheck_unavailable` with the request ID and `driveCode`, then `CodedHttpException(503,
'recheck_unavailable')`. `RecheckPortInvalid` → 1 log line `recheck_port_invalid` with the
   request ID and `driveCode` (no application value), then `500`.
3. `withAudit` + `storeRecheck`. Audit `drive_config.published`: `oldValue` `{ state: 'approved',
publishedVersion: <from> }` (`'awaiting_recheck'` for a `renew`), `newValue` `{ state:
'awaiting_recheck', recheck: { checked, notEligible, feeChanged } }`.

Re-check approval: `readRecheckMarker` outside the transaction (errors as in phase 2), then
`withAudit` + `approveRecheck` with the marker. `recheck_stale` → `409`. Audit
`drive_config.recheck_approved`: `oldValue` `{ state: 'awaiting_recheck', publishedVersion: <from>
}`, `newValue` `{ state: 'published', publishedVersion: <version> }`. Refusal: `withAudit` +
`refuseRecheck`; audit `drive_config.recheck_refused`: `{ state: 'awaiting_recheck' }` → `{ state:
'recheck_refused' }`. Route 9: `readRecheck(trx, driveCode, version, 1000)` in `withAudit`.

- [ ] **Step 1: failing tests** in `drive-publish-recheck.test.ts`:
  - `TC-R1-29-22 a corrigendum publish makes the re-check list and keeps the published version`: `g2()`, `SA1` → `200` exactly `{ driveCode: 'kp_cons_2024', version: 2, state: 'awaiting_recheck', recheck: { checked: 6, notEligible: 0, feeChanged: 4 } }`; 1 `drive_config_recheck` row: `from_version` 1, `to_version` 2, `state` `awaiting_approval`; 4 item rows of kind `fee_change` with the values of TC-R1-29-33; version 1 `published`; the version list gives `publishedVersion: 1`; exactly 1 new `audit_event` `drive_config.published` with `new_value` `{ state: 'awaiting_recheck', recheck: { checked: 6, notEligible: 0, feeChanged: 4 } }`; the `audit_change` rows of the publish row, the re-check row and the 4 item rows have its `event_id`.
  - `TC-R1-29-10 (d) no prepare while a version waits for the re-check approval`: `g3()`, prepare 3 → `409` `{ error: 'version_in_progress', version: 2, requestId }`.
  - `TC-R1-29-11 only a higher version; a refused version is not in progress`: version 2 published and approved by `PA1`; `recordEdited('kp_cons_2024', 4, () => {})`; prepare 1 → `409` `version_not_newer`; prepare 3 → `200`; `SA2` refuses 3; prepare 4 → `200`.
  - `TC-R1-29-23 the publish checks the published version again`: the given state of the row (the superuser `update` with the audit context); publish 2 → `409` `version_not_newer`; `publishedVersion` 3; no re-check row for version 2; no `audit_event` for the request; the superuser change has 1 `audit_change` row with the `db_user` of the superuser.
  - `TC-R1-29-24 a port error changes nothing, and the retry works`: `fake.failNext(1)`; publish → `503` exactly `{ error: 'recheck_unavailable', requestId }`; 1 log line `recheck_unavailable` with the request ID; the body and the log have no text of the port error; `nothingChanged`. Publish again → `200` as TC-R1-29-22; exactly 1 re-check row.
  - `TC-R1-29-42 all pages of the port`: `fake.set('kp_cons_2024', <2501 copies of A-0001, B-00001 to B-02501>)` → `200`, `recheck` `{ checked: 2501, notEligible: 0, feeChanged: 2501 }`; `fake.calls` = 4 `page('kp_cons_2024', …)` calls with `afterId` `null`, `B-01000`, `B-02000`, `B-02501`, each `limit` 1000; 2501 item rows, each `application_id` 1 time.
  - `TC-R1-29-43 nothing changes on the applications`: `g3()`: each entry of `fake.calls` is a `page` call; the applications of the fake are deep-equal to `recheckTestApplications()`; `listReadyDrives` gives version 1; the type test: `Object.keys` of a typed `ApplicationSource` value are `['page']`, and `// @ts-expect-error` on `source.update(...)`. After the approval of TC-R1-29-44: still only `page` calls.
  - `TC-R1-29-44 the PRB admin approves the list`: `g3()`, `PA1`, `{ reason: 'Checked with the corrigendum order' }` → `200` exactly `{ driveCode: 'kp_cons_2024', version: 2, state: 'published' }`; version 2 `published`, version 1 `superseded`, `publishedVersion` 2; the re-check row `approved`, `decided_by` = `PA1`, the counts and the item rows byte-equal; exactly 1 new `audit_event` `drive_config.recheck_approved`, `object_id` `kp_cons_2024/2`, `old_value` `{ state: 'awaiting_recheck', publishedVersion: 1 }`, `new_value` `{ state: 'published', publishedVersion: 2 }`, the actor of `PA1`, the reason; its `audit_change` rows: 2 of `drive_config_publish`, 1 of `drive_config_recheck`.
  - `TC-R1-29-45 the PRB admin refuses with a reason`: (a) `{}`, (b) `{ reason: ' ' }` → `422` `reason_required`, `nothingChanged`; (c) `{ reason: 'The fee row does not match the order' }` → `200`, version 2 `recheck_refused`, version 1 `published`, the re-check row `refused` with the reason, 1 `audit_event` `drive_config.recheck_refused` with the reason; `listReadyDrives` version 1; `SA1` prepares version 2 again → `200`, `state: 'prepared'`.
  - `TC-R1-29-46 only a PRB admin decides the re-check`: `SA1`, `SA2`, `PU1`: approve and refuse → each `403` exactly `{ error: 'forbidden', requestId }`, `nothingChanged`; `SA1` `GET …/versions/2/recheck` → `200`.
  - `TC-R1-29-47 the re-check list has no personal data`: `GA` (`replaceVersion('kp_cons_2024', 2, <K2A files>)`, then the steps of `g3()`; restore the version after the test); `PA1` → `200` with `driveCode`, `fromVersion: 1`, `toVersion: 2`, `state: 'awaiting_approval'`, `madeAt`, `checked: 6`, `notEligibleCount: 2`, `feeChangedCount: 0`, `otherVersionCount: 0`, `notEligible` = the 2 entries of TC-R1-29-34, `feeChanges: []`; the raw body has no `Sk. Rahaman`, `শেখ রহমান`, `1993-06-15`, `1994-01-01`, `values`, `name_en`, `birth_date`, `mobile`; 1 `audit_event` `drive_config.recheck_read`. With no cookie: `401` exactly `{ error: 'unauthorized', requestId }`. `PU1`: `403`.
  - `TC-R1-29-48 a corrigendum with no application`: `recordEdited('kp_si_2023', 2, <closesAt only>)`, prepared and approved; publish → `200`, `state: 'awaiting_recheck'`, `recheck` `{ checked: 0, notEligible: 0, feeChanged: 0 }`; `listReadyDrives` version 1; `PA1` approves → `200` `published`; `listReadyDrives` version 2.
  - `TC-R1-29-49 a port that breaks its contract` (`it.each`, with `fake.override`): (a) `A-0001` 2 times; (b) an `applicationId` `''`; (c) 1001 entries for `limit` 1000; (d) a wrong order → each `500` exactly `{ error: 'internal_error', requestId }`; 1 log line `recheck_port_invalid` with the request ID and no application value (`Sk. Rahaman`, `1999-06-15` not in the log); `nothingChanged`.
  - `TC-R1-29-51 the drive list changes only at the PRB admin approval`: through the API, the 8 steps of the test-case row; `listReadyDrives(w.appDb())` after each step gives version 1 for `kp_cons_2024`, and 2 only after the last step.
  - `TC-R1-29-86 the application set changed after the list (lead decision L3)`: `g3()` (marker count 6, last ID `A-0006`; see C4); `fake.set` with 1 more application `A-0008` (a copy of `A-0001`). (a) `PA1` approves → `409` exactly `{ error: 'recheck_stale', requestId }`; version 2 `awaiting_recheck`, version 1 `published`, the re-check row `awaiting_approval`, no `audit_event` `drive_config.recheck_approved`, the 3 tables byte-equal. (b) `SA1` publishes version 2 again → `200`, `state: 'awaiting_recheck'`, `recheck.checked` 7; the old re-check row is `stale`; exactly 1 row `awaiting_approval`; 1 new `audit_event` `drive_config.published` with `old_value.state` `awaiting_recheck`. (c) `PA1` approves → `200`, version 2 `published`. Also: a publish in `awaiting_recheck` with an unchanged marker → `409` `invalid_state`, `state: 'awaiting_recheck'`.
- [ ] **Step 2: run.** `pnpm --filter @prb/api test drive-publish-recheck`. Expected: fail (the publish of a corrigendum gives `503`; the re-check routes give `404`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-10 (d), -11, -22 to -24, -42 to -49, -51, -86 corrigendum re-check`.
- [ ] **Step 4: code.** Write the 3 phases, the routes 9, 10, 11 and the key `recheck` of route 3.
- [ ] **Step 5: run.** `pnpm --filter @prb/api test drive-publish`. Expected: pass.
- [ ] **Step 6: commit.** `feat(api): corrigendum re-check with PRB admin approval (R1-29)`.

### Task 12: API security, 2 requests at the same time, repeated requests

**Files:**

- Create: `apps/api/test/drive-publish-security.test.ts`, `apps/api/test/drive-publish-race.test.ts`
- Modify: `apps/api/src/drive-publish/*` only where a test shows a defect

- [ ] **Step 1: tests.** These tests pin the behaviour of Tasks 9 to 11. Write them first; a test that fails shows a defect to correct in Step 4.
  - `TC-R1-29-03 the new codes cannot be granted`: `SA1`: `POST /admin/v1/staff/<PU1>/permissions` with `{ code, driveCode: 'kp_cons_2024', reason: 'test' }` for the 3 codes → each `422` `permission_not_allowed`; the same for `PA1` → each `422` `role_takes_no_grants`; the grant table and the audit counts are unchanged.
  - `TC-R1-29-55 each route checks the login and the permission` (`it.each` on the 11 routes; `g3()`, and `kp_si_2023` version 2 recorded and prepared by `SA3` for approve and refuse): no cookie and `SN` (pending cookie) → `401` exactly `{ error: 'unauthorized', requestId }`; `VO1` → `401`; `SM` → `403` `password_change_required`; `PU1` → `403` `forbidden`; `PA1` on the routes 5 to 8 → `403` `forbidden`; `SA1` on the routes 10 and 11 → `403` `forbidden`. Each body has exactly the keys `error`, `requestId`. `nothingChanged`, the audit counts unchanged.
  - `TC-R1-29-56 no ID, state or content from the browser`: (a) approve with `{ contentHash, <key>: … }` for `actorId`, `preparedBy`, `decidedBy`, `state: 'published'`, `content: '{}'`, `role: 'prb_admin'` → each `400`, `nothingChanged`; (b) `{ contentHash }` with the headers `X-Actor-Id: <SA3>`, `X-Staff-Role: prb_admin` → `200`, `decided_by` and `audit_event.actor_id` = `SA2`, `actor_role` `super_admin`; (c) prepare version 3 with `?actor=<SA1>` → `400`.
  - `TC-R1-29-57 each input is a parameter`: `statementLog()` on. (a) refuse with `{ reason: "x'); drop table drive_config_publish; --" }` → `200`; the table exists; `refusal_reason` and `audit_event.reason` byte-equal; no log line of a statement holds the reason text. (b) `GET …/versions` with `X-Forwarded-For: 203.0.113.7'--` → `400`. (c) `GET /admin/v1/drives/kp_cons_2024;select%201/versions` → `404` `drive_not_found`. (d) `GET …/versions/2%3Bselect%201` → `400`. No statement of the log holds `drop table` or `select 1` from a request.
  - `TC-R1-29-58 Origin and Content-Type`: (a) approve with `Origin: https://evil.example.test`, (b) no `Origin` → `403`, `nothingChanged`; (c) `Content-Type: text/plain` → `415` `unsupported_media_type`, `nothingChanged`; (d) `GET …/versions` with the evil `Origin` → `200`, `no-store`, no header `access-control-allow-origin`.
  - `TC-R1-29-59 (b) the API never writes a version row`: read the rows of the version table and of the test set table and their `audit_change` rows (as the superuser, by `table_name`) before and after the flow of TC-R1-29-51 → byte-equal, no new `audit_change` for the 2 tables.
  - `TC-R1-29-61 a database error shows no detail`: `g1()`, `SA1` prepares version 2; as the superuser `revoke update on public.drive_config_publish from prb_app` (restore the column grant of the migration in `finally`); `SA2` approves → `500` exactly `{ error: 'internal_error', requestId }`; the raw body has no `42501`, no `drive_config`, no `update`, no `at ` stack line; exactly 1 log line `config_publish_failed` with `errorCode: '42501'`, the request ID, `driveCode`, `version` and no content; `nothingChanged` (no `audit_event`).
  - `TC-R1-29-62 a role change counts at the next request`: `SA2` `GET …/versions` → `200`; `SA3` changes the role of `SA2` to `prb_admin` with a reason; `SA2` (same session if R1-07 keeps it, else after a new login) approves version 2 → `403` `forbidden`, version 2 `prepared`; `GET …/versions` → `200`.
  - In `drive-publish-race.test.ts`, each of the next 5 tests runs 20 times in a loop, each time after `reset()` and the given state; both requests start before the first answer (`Promise.all` on 2 requests that are not awaited one after the other):
    - `TC-R1-29-63 2 approvals give 1 success`: `SA2` and `SA3` → exactly 1 `200`; the other `409` `{ error: 'invalid_state', state: 'approved', requestId }`; `decided_by` = the account of the `200`; exactly 1 `audit_event` `drive_config.approved`.
    - `TC-R1-29-64 approve and refuse give 1 success`: exactly 1 `200`; the other `409` `invalid_state` with the state of the winner; the final state = the state of the `200`; exactly 1 `audit_event` of the 2 actions.
    - `TC-R1-29-65 2 publishes give 1 success`: `g2()`, `SA1` and `SA3` → exactly 1 `200` with `awaiting_recheck`; the other `409` `invalid_state`, `state: 'awaiting_recheck'`; exactly 1 re-check row and 4 item rows; exactly 1 `audit_event` `drive_config.published`.
    - `TC-R1-29-66 2 prepares of 2 versions give 1 success`: exactly 1 `200`; the other `409` `{ error: 'version_in_progress', version: <winner> }`; exactly 1 row `prepared`; exactly 1 `audit_event` `drive_config.prepared`.
    - `TC-R1-29-67 approve and refuse of the re-check give 1 success`: `g3()`, `PA1` and `PA3` → exactly 1 `200`; the other `409` `invalid_state`; approval won: `publishedVersion` 2; else version 2 `recheck_refused` and `publishedVersion` 1; exactly 1 `audit_event` of the 2 actions; `listReadyDrives` agrees.
  - `TC-R1-29-68 a repeated request is safe`: each request 2 times in sequence: prepare 2, approve, publish, re-check approve → each first `200`; each second `409` `invalid_state` with `prepared`, `approved`, `awaiting_recheck`, `published`; exactly 4 state-change `audit_event` rows, 1 re-check row; the fake port got the pages of 1 list (2 `page` calls of the first publish), and for the second publish and the approval only the marker read (C5).
- [ ] **Step 2: run.** `pnpm --filter @prb/api test drive-publish-security drive-publish-race`. Expected: the tests of a defect fail. If each test passes at once, change 1 expected value to see the test fail, then restore it (proof that the test can fail), and say so in the commit text.
- [ ] **Step 3: commit.** `test(red): TC-R1-29-03, -55 to -59, -61 to -68 security and races of the configuration publish`.
- [ ] **Step 4: code.** Correct each defect in `apps/api/src/drive-publish` or in `packages/drive-config/src/publish` (for example a unique-index error 23505 of 2 prepares at the same time must become `version_in_progress` or `invalid_state`, not `500`).
- [ ] **Step 5: run.** `pnpm --filter @prb/api test drive-publish`. Expected: pass; the race file runs in less than 3 minutes.
- [ ] **Step 6: commit.** `fix(api): refusals of the configuration publish under 2 requests at the same time (R1-29)` (or `test(api): …` when no product file changed).

### Task 13: R1-13 seeds, the drive list with a corrigendum, the portal e2e seed

**Files:**

- Modify: `apps/api/test/drive-list-world.ts` (`useDriveListWorld`, `seedVersion`, the reset before each test)
- Modify: the R1-13 test files only where a seed needs a publish (`apps/api/test/drive-list*.test.ts`)
- Create: `apps/api/test/drive-list-corrigendum.test.ts`
- Modify: `apps/portal/e2e/profile/drives/drives-world.ts` (the only file under `apps/portal`)
- Modify: `apps/api/package.json` only if `@prb/drive-config` is not a devDependency there (it is a dependency already; no change is expected)

**Interfaces:** `useDriveListWorld()` calls `seedPublishStaff` once and `publishForTest(db, {
driveCode, version: 1 })` for each of the 4 recorded drives. `seedVersion(w, { code, version,
state?, edit?, publish?: boolean })`: after the version row, when `publish` is not `false`, it
calls `publishForTest` (a `published` row; the earlier published version of the drive becomes
`superseded`). The reset before each test also deletes the publish rows of `t_*` drives and of
versions above 1, and sets the row of version 1 back to `published` (as the superuser with the
guard off). `drives-world.ts`: after each `recordDriveConfig` of `seedD4()`, it calls
`seedPublishStaff` (once) and `publishForTest` with a database opened by `openDatabase` of
`@prb/audit` on `setting('PRB_E2E_MIGRATOR_URL')`; imports from `@prb/drive-config/test-support`
(the portal has `@prb/drive-config` and `@prb/audit` as devDependencies; `package.json` does not
change).

- [ ] **Step 1: failing tests.**
  - Run `pnpm --filter @prb/api test drive-list` on the branch with Task 7: the R1-13 tests fail (the list is empty). This is the red state of `TC-R1-29-54 (api)`. Add to `apps/api/test/drive-list.test.ts`: `TC-R1-29-54 (api) a recorded version that is not published is not in the list`: `seedVersion(w, { code: 'kp_cons_2024', version: 2, publish: false })` → `GET /candidate/v1/drives` still gives `version: 1` for `kp_cons_2024`; then `publishForTest` for version 2 → `version: 2`.
  - `drive-list-corrigendum.test.ts` (on `useDriveListWorld()`; the publish states are made with the functions of `@prb/drive-config/publish` and `publishForTest` in the test, not through `M`): `TC-R1-29-52 the closing date of a corrigendum counts only after the PRB admin approval`: `kp_cons_2024` `v2` = `corrigendum()` recorded; state `awaiting_recheck` (prepare, approve, `storeRecheck` with an empty run); candidate `P1` with a complete profile (category `UR`, gender `male`, born 1995-06-15, state `IN-WB`), as the R1-13 tests make it. `GET /candidate/v1/drives` with the clock of `C` at: (a) `2024-03-29T23:59:59.500+05:30` → `kp_cons_2024` listed with `version: 1`, `closesAt: '2024-03-29T23:59:59+05:30'`, `window: 'open'`, `fee.onlinePaise: 17000`; (b) `2024-03-30T00:00:00.000+05:30` → not listed. Then `approveRecheck`. (c) `2024-03-30T00:00:00.000+05:30` → listed with `version: 2`, `closesAt: '2024-03-31T23:59:59+05:30'`, `window: 'open'`, `fee.onlinePaise: 18000`; (d) `2024-03-31T23:59:59.999+05:30` → listed; (e) `2024-04-01T00:00:00.000+05:30` → not listed.
  - `TC-R1-29-54 (portal seed)`: no new test file. The proof is the run of the R1-13 portal e2e project with the changed seed (Step 5).
- [ ] **Step 2: run.** `pnpm --filter @prb/api test drive-list`. Expected: fail (the R1-13 lists are empty; `publish` is not an option of `seedVersion`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-52, -54 drive list with published versions`.
- [ ] **Step 4: code.** Change the 2 seed files as in Interfaces. Change an R1-13 test only where its seed must publish; do not change an expected value of an R1-13 test, except TC-R1-13-07 (it expects the published version; its seed publishes version 2).
- [ ] **Step 5: run.** `pnpm --filter @prb/api test drive-list`, `pnpm --filter @prb/drive-config test list-ready`, and the portal e2e project of R1-13 (read `apps/portal/playwright.config.ts` for the project name; run `pnpm --filter @prb/portal exec playwright test e2e/profile/drives`). Expected: each test with an ID `TC-R1-13-*` passes; no test is skipped; `git diff --stat main -- apps/portal` shows only `e2e/profile/drives/drives-world.ts`.
- [ ] **Step 6: commit.** `test(drives): the R1-13 seeds publish their versions; corrigendum window (R1-29)`.

### Task 14: Console library (navigation, messages, formats, API functions)

**Files:**

- Modify: `apps/console/lib/navigation.ts` (`FUNCTION_RULE.drives = 'config.read'` in the form that the permission rules of this file use; `BUILT_FUNCTIONS = ['dashboard', 'drives']`)
- Create: `apps/console/lib/drive-view.ts`
- Modify: `apps/console/lib/admin-api.server.ts`, `apps/console/lib/messages.ts`
- Modify: `apps/console/test/navigation.test.ts`; create `apps/console/test/drive-view.test.ts`, `apps/console/test/drive-api.test.ts`

**Interfaces:**

```ts
// lib/drive-view.ts (no process.env, no fetch)
export type DriveNotice =
  | 'prepared'
  | 'approved'
  | 'refused'
  | 'awaiting_recheck'
  | 'recheck_approved'
  | 'recheck_refused'
  | 'changed'
  | 'in_progress'
  | 'not_newer'
  | 'own_version'
  | 'reason_required'
  | 'reason_too_long'
  | 'recheck_stale'
  | 'candidates_missing'
  | 'candidates_failed'
  | 'not_ready'
  | 'unreadable';
export function actionMessage(
  failure: { status: number; error?: unknown; version?: unknown } | { network: true },
): string;
export function noticeOf(
  status: number,
  body: unknown,
): { notice: DriveNotice; version?: number } | null;
export function stateWord(state: string): string;
export function formatFee(fee: number | { code: string }): string;
export function formatFeeDifference(paise: number | null): string;
export function formatIstDateTime(value: string | null): string;
export function formatChangeValue(value: unknown): { text: string; lang?: 'bn' };
export const REASON_MAX = 1000;
export function reasonError(text: string): 'reason_required' | 'reason_too_long' | null; // code points
// lib/admin-api.server.ts (the existing load<T> pattern)
export function getDrives(forward: Forward): Promise<Loaded<DriveList>>;
export function getVersions(forward: Forward, code: string): Promise<Loaded<VersionList>>;
export function getVersion(
  forward: Forward,
  code: string,
  version: string,
): Promise<Loaded<VersionView>>;
export function getCompare(
  forward: Forward,
  code: string,
  from: string,
  to: string,
): Promise<Loaded<CompareView>>;
export function getRecheck(
  forward: Forward,
  code: string,
  version: string,
): Promise<Loaded<RecheckView>>;
export function act(
  forward: Forward & { origin: string | null },
  code: string,
  version: string,
  action: DriveAction,
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }>;
export type DriveAction =
  'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck-approve' | 'recheck-refuse';
```

`act` sends `POST` with `Content-Type: application/json`, the session cookie, `user-agent`,
`x-forwarded-for` and the `Origin` header of the browser request (never a made value), with the
10 s limit of `load`. The path comes from a closed map of `DriveAction` to the route; `code` and
`version` are checked with `^[a-z][a-z0-9_]{0,52}$` and `^[1-9][0-9]{0,5}$` before the call.

Texts (add to `TEXT` of `lib/messages.ts`): the state words "Recorded", "Prepared", "Approved",
"Refused", "Waiting for re-check approval", "Re-check refused", "Published", "Replaced"; the
texts of the test-case notes; and the proposed texts of C8.

- [ ] **Step 1: failing tests.**
  - `TC-R1-29-69 the navigation entry of the drive configuration follows config.read`: `BUILT_FUNCTIONS` contains `dashboard` and `drives`; `consoleNavigation(me, BUILT_FUNCTIONS)` keys: `SA1` → `['dashboard', 'drives']`; `PA1` → `['dashboard', 'drives']`; `PU1` → `[]`; `VO1` → `[]`; a `prb_user` with a forged grant `config.read` in `kp_cons_2024` → `[]`.
  - Change the R1-24 tests of `navigation.test.ts`: TC-R1-24-32 expects `['dashboard', 'drives', 'audit']` for `PA1` with the full function set; TC-R1-24-33 expects the built set `['dashboard', 'drives']` and both keys for `SA1` and `PA1`; TC-R1-24-33 (page) still finds `app/drives/page.tsx` (Task 15 replaces the placeholder page, if 1 exists).
  - `TC-R1-29-70 the message of each failure has no technical detail` (`drive-view.test.ts`): `actionMessage` for, in order: `409 invalid_state` → "This version changed while you looked at it. The page now shows its current state."; `409 version_in_progress` with `version: 2` → "Version 2 of this drive is in progress. Finish or refuse it first."; `409 version_not_newer` → "Only a version higher than the published version can be published."; `409 content_changed` → the text of `invalid_state`; `403 approver_is_preparer` → "You prepared this version. Another super admin must approve it."; `422 reason_required` → "Enter the reason for the refusal"; `422 reason_too_long` → "The reason must be 1000 characters or fewer"; `503 recheck_unavailable` → "The applications cannot be checked now. Nothing has changed. Try again later."; `500 internal_error`, `418` with `{ error: 'x', detail: 'select * from t' }` and `{ network: true }` → "The action cannot be done now. Try again later.". No text matches `/select|ECONNREFUSED|\b[45]\d\d\b|_/`. `version: "2'--"` gives the `500` text.
  - `TC-R1-29-71 fees and dates are readable`: `formatFee(17000)` → `'₹170'`; `formatFeeDifference(1000)` → `'₹10 higher'`; `(-1000)` → `'₹10 lower'`; `(0)` → `'No change'`; `formatFee({ code: 'no_fee_rule' })` → `'No fee rule applies'`; `formatIstDateTime('2024-03-31T23:59:59+05:30')` → `'31 March 2024, 11:59:59 pm IST'`; `formatIstDateTime(null)` → `'Not set'`. A source test: `lib/drive-view.ts` imports `formatPaise` from `@prb/ui` and holds no `₹` text and no `/ 100`.
  - `TC-R1-29-70 (api) act sends only checked values` (`drive-api.test.ts`, with the fetch stub pattern of the R1-24 tests of `admin-api.server.ts`): the URL is `<ADMIN_API_URL>/admin/v1/drives/kp_cons_2024/versions/2/approve`; the body is the JSON of the given keys; the `Origin` header is the given origin; a bad code, a bad version or an unknown action makes no request and gives `{ status: 404, body: null }`; a rejected fetch gives `{ network: true }`.
  - `reasonError`: `''` and `' \n'` → `reason_required`; 1000 times `ক` → `null`; 1001 times → `reason_too_long`.
- [ ] **Step 2: run.** `pnpm --filter @prb/console test navigation drive-view drive-api`. Expected: fail (`lib/drive-view.ts` does not exist; `PA1` has no key `drives`).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-69 to -71 console navigation, messages and formats`.
- [ ] **Step 4: code.** Write the library files. `lib/drive-view.ts` and the read functions do not read `process.env` (only `lib/console-env.ts` does). No import of `pg`, `kysely`, `ioredis`, `@prb/db` or the root of `@prb/staff`.
- [ ] **Step 5: run.** `pnpm --filter @prb/console test`. Expected: pass (also `test/boundaries.test.ts`).
- [ ] **Step 6: commit.** `feat(console): navigation rule, messages and formats of the drive configuration (R1-29)`.

### Task 15: Console read pages

**Files:**

- Create or replace: `apps/console/app/drives/page.tsx`
- Create: `apps/console/app/drives/[code]/page.tsx`, `app/drives/[code]/not-found.tsx` ("Drive not found"), `app/drives/[code]/versions/[version]/page.tsx`, `…/versions/[version]/not-found.tsx` ("Version not found"), `…/versions/[version]/recheck/page.tsx`, `…/recheck/not-found.tsx` ("Re-check not found"), `app/drives/[code]/compare/page.tsx`
- Create: `apps/console/components/drives/VersionTable.tsx`, `ChangeTable.tsx`, `CompareForm.tsx`, `TestCandidateTable.tsx`, `RecheckTables.tsx`, `StatusMessage.tsx`
- Modify: `apps/console/e2e/admin/services.ts`, `world.ts`, `control.ts`, `fixtures.ts`, `pages.ts`
- Create: `apps/console/e2e/admin/drives-read.spec.ts`
- Modify: `apps/console/e2e/admin/sign-in.spec.ts` (TC-R1-24-03), and each other R1-24 e2e test that counts the side navigation links (run `rg -n "toHaveCount" apps/console/e2e`)
- Modify: `apps/console/package.json` (devDependency `@prb/drive-config`: `workspace:*`, for the e2e harness only; `test/boundaries.test.ts` must still pass: no import of it under `app`, `lib`, `components`)

**Page rules (the pattern of `app/dashboard/page.tsx`):** a server component reads `cookies()` and
`headers()`, calls the read function, and maps `Loaded<T>`: `unauthorized` →
`redirect(endedPath(…))`; `forbidden` → `forbidden()`; `not_found` → `notFound()`; `unavailable`
→ the `503` page of R1-24. A path part that does not match its pattern gives `notFound()` with no
call to `M`. Each page has 1 `h1`. Each table has a `caption`, `th` cells with `scope`, and is in
a region with `tabindex="0"` and an `aria-label` when it can be wider than 320 px. A state is a
word. A Bengali text is in an element with `lang="bn"` (`langOf(text)`). No page shows raw JSON:
`formatChangeValue` gives a text for a string, a number, a boolean, `null` ("Not set"), and for an
object or a list a short text ("Changed (see the configuration file)").

- `/drives`: `h1` "Drive configuration"; a table with the columns "Drive", "Name", "Published
  version", "Version in progress"; a drive with no published version shows "Not published".
- `/drives/<code>`: `h1` = `names.en`; `names.bn` with `lang="bn"`; the version table (columns
  "Version", "State", "Prepared by", "Approved or refused by", "Published"; a link "View version
  `n`" in each row); the compare form (`method="get"`, `action="/drives/<code>/compare"`, 2
  `select` controls "From version" and "To version", the button "Compare").
- `/drives/<code>/compare?from=<a>&to=<b>`: the 5 headings "Dates and edit window", "Eligibility
  rules", "Form fields", "Fees", "Other changes"; for each a table with the columns "Item",
  "Change", "Before", "After", or the text "No change". A fee path (`rules.fee.*`,
  `esahaj.chargePaise`) shows `formatFee`; a date path shows `formatIstDateTime`. `from` = `to`:
  the compare form with the error "Select 2 different versions" in an `ErrorSummary` (status 200).
  A missing or bad `from` or `to`: the form with no table.
- `/drives/<code>/versions/<n>`: the state, the persons, the content hash, the refusal reason, the
  test candidate table (1 row for each candidate: ID, result, fee, count of fields shown, count of
  documents required), a link to the re-check page when the version has a re-check. The action
  controls come in Task 16.
- `/drives/<code>/versions/<n>/recheck`: `h1` "Re-check of the applications for version `n`"; the
  text "Checked at `<formatIstDateTime(madeAt)>`"; the section "Applications that are not eligible
  now (`count`)" and the section "Fee differences (`count`)", each with a table or "None"; the
  count of applications of another version; when a list has more entries than the answer: "The
  first 1000 are shown."

**E2E world (no new container):** `services.ts` records the 4 committed drives and `kp_cons_2024`
`v2`, `v3` at the start with `recordDriveConfig` and the builders of
`@prb/drive-config/test-support`, and starts `M` with `modules:
[applicationSourceModule(fakeApplicationSource({ kp_cons_2024: recheckTestApplications() }))]`
(import from the entry `./application-source` of the API package; this file has no decorator).
`world.reset()` also deletes the rows of the 3 publish and re-check tables and the versions above
3, and sets the 4 R1-29 drive rows to `failed`, so that each R1-24 dashboard test keeps its drive
list. New control commands and fixture: `drivesWorld()` sets the 4 rows to `ready`, seeds `SA1`,
`SA2`, `SA3`, `PA1`, `PA3`, `PU1` of the test-case file (names `RINA DAS`, `TAPAS GHOSH`, `সৌরভ
পাল`, `ANITA ROY`), and makes `G1` with store calls (`prepareVersion`, `approveVersion`,
`publishFirst` with the IDs of `SA1` and `SA2`). Commands: `drivePrepare(code, n, by)`,
`driveApprove(code, n, by)`, `drivePublish(code, n, by)` (store calls and `collectRecheck` with
the same fake), `recordEdited(code, n, name)` for the `K2F` version 4, `publishRow(code, n)`,
`auditCount(action)`, `endSessions(email)`, `breakApprove(on)` (Task 16).

- [ ] **Step 1: failing tests** in `drives-read.spec.ts`:
  - `TC-R1-29-72 the drive list is shown by permission`: sign in `SA1`, then `PA1`, then `PU1` (a new context each). `SA1`, `PA1`: the side navigation has the links "Dashboard" and "Drive configuration" (`toHaveCount(2)`); `/drives` → `h1` "Drive configuration", table rows `kp_cons_2024`, `kp_si_2023`, `wbp_cons_2024` with the published version `1`, and `wbp_si_2024` with "Not published". `PU1`: no link "Drive configuration"; `/drives` by the address bar → status `403`, heading "You do not have access to this page", the body has no `kp_cons_2024`. `expectNoAxeViolations` on each page.
  - `TC-R1-29-73 the version list of a drive (Review Focus line 4)`: version 2 prepared by `SA1`; sign in `SA2`; `/drives/kp_cons_2024` → `h1` "KP Constable / Lady Constable 2024"; `কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪` in an element with `lang="bn"`; the table has a `caption` and the 5 columns; the rows 3, 2, 1 show "Recorded", "Prepared" with "RINA DAS", "Published"; each row has the link "View version `n`"; 0 axe violations.
  - `TC-R1-29-78 the compare view (Review Focus line 4)`: `recordEdited('kp_cons_2024', 4, 'K2F')`; sign in `PA1`; `/drives/kp_cons_2024`; select "From version" 1 and "To version" 4; "Compare" → the URL is `/drives/kp_cons_2024/compare?from=1&to=4`; the 5 headings; each has a table with the 4 columns or "No change"; "Form fields" shows `field category` with `শ্রেণি` and `সামাজিক শ্রেণি` in elements with `lang="bn"`; "Fees" shows "₹23" and "₹25"; the body text has no `{"` and no `":`; no cell of the column "Item" contains `[`; 0 axe violations.
  - `TC-R1-29-80 not-found pages`: `SA1`: `/drives/zz99` → status `404`, heading "Drive not found"; `/drives/kp_cons_2024/versions/7` and `/versions/abc` → `404`, "Version not found"; `/drives/kp_cons_2024/compare?from=2&to=2` → the compare form with the error "Select 2 different versions"; `/drives/kp_cons_2024/versions/1/recheck` → `404`, "Re-check not found"; 0 axe violations on each page.
  - Change `TC-R1-24-03` in `sign-in.spec.ts`: `PA1` sees 2 links: "Dashboard" and "Drive configuration".
- [ ] **Step 2: run.** `pnpm --filter @prb/console exec playwright test --project admin drives-read sign-in`. Expected: fail (`/drives/kp_cons_2024` gives `404`; the row texts are not found).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-72, -73, -78, -80 console read pages of the drive configuration`.
- [ ] **Step 4: code.** Write the pages and the components with the parts of `@prb/ui`.
- [ ] **Step 5: run.** `pnpm --filter @prb/console test` and `pnpm --filter @prb/console exec playwright test --project admin`. Expected: pass, also each R1-24 test.
- [ ] **Step 6: commit.** `feat(console): drive list, version list, compare view and re-check list (R1-29)`.

### Task 16: Console actions

**Files:**

- Create: `apps/console/app/drives/[code]/versions/[version]/act/route.ts` (`POST` only)
- Create: `apps/console/app/drives/[code]/versions/[version]/publish/page.tsx` (confirm page)
- Create: `apps/console/lib/form-token.server.ts`, `apps/console/test/form-token.test.ts`, `apps/console/test/drive-act-route.test.ts`
- Create: `apps/console/components/drives/ActionForm.tsx`, `ReasonForm.tsx`, `SubmitOnceButton.tsx`
- Modify: the version page and the re-check page of Task 15 (the controls), `lib/status-page.ts` (a plain page for the action `500` and `503` texts, if `unavailablePage` cannot take a text)
- Create: `apps/console/e2e/admin/drives-actions.spec.ts`

**Interfaces:**

```ts
// lib/form-token.server.ts
export function formTokenOf(sessionToken: string, code: string, version: string): string; // base64url(HMAC-SHA256(key = session token, 'drive-act:<code>:<version>'))
export function formTokenOk(
  sessionToken: string,
  code: string,
  version: string,
  given: unknown,
): boolean; // timingSafeEqual
```

The route handler (pattern `app/display/route.ts`: `formData`, answer `303`):

1. `code` and `version` from the path do not match their patterns → plain `404`.
2. No session cookie (`STAFF_COOKIE`, `TOKEN_PATTERN`) → `303` to
   `/sign-in/ended?returnTo=<version page>`.
3. The form field `token` is not `formTokenOf(…)` → plain `403` page (no call to `M`).
4. The form field `action` is not a `DriveAction` → plain `404`.
5. `refuse` and `recheck-refuse`: `reasonError(reason)` → `303` to the page with
   `?notice=reason_required` or `reason_too_long` (no call to `M`).
6. Call `act(…)`. The body: `approve` → `{ contentHash }` (the hidden field of the form, checked
   with `^[0-9a-f]{64}$`) ; `refuse`, `recheck-refuse` → `{ reason }`; `recheck-approve` → `{
reason }` only when the field is not empty; else `{}`.
7. Map the answer: `200` → `303` to the version page (re-check actions: also the version page)
   with `?notice=<state notice>`; `401` → `303` to `/sign-in/ended?returnTo=<version page>`;
   `noticeOf(status, body)` not `null` (`invalid_state`, `content_changed` → `changed`;
   `version_in_progress` → `in_progress&v=<n>`; `version_not_newer`; `approver_is_preparer` →
   `own_version`; `reason_*`; `recheck_stale`; `test_candidates_*`; `drive_not_ready`;
   `version_unreadable`) → `303` with the notice; each other `403` → the plain `403` page "You do
   not have access to this page"; `404` → plain `404`; `503` `recheck_unavailable` → plain page
   with status `503` and the `503` text; each other answer and a network error → plain page with
   status `500` (network: `503`) and "The action cannot be done now. Try again later.".

No redirect target has a hash, an actor or a token. `notice` and `v` are read from a closed list
and a pattern on the page; another value is ignored.

Controls of the version page (the console decides what to show; `M` decides what is allowed):

- `recorded`, `refused`, `recheck_refused` and `allows(config.publish)`: the button "Prepare for
  publish".
- `prepared` and `allows(config.publish)`: when `me.id` = `preparedBy.id`: the text "You prepared
  this version. Another super admin must approve it." and no control; else the form "Approve"
  (hidden `contentHash` of the page, shown as text too) and the form "Refuse" with the `textarea`
  "Reason for the refusal" (`ReasonForm`, with `useFormErrors`: `ErrorSummary` "There is a
  problem", focus on it, `aria-invalid`, `aria-describedby`, the title starts with "Error: ", the
  typed text stays).
- `approved` and `allows(config.publish)`: the link "Publish" to the confirm page. The confirm
  page: `h1` "Publish version `n` of `<names.en>`?" and the form with the button "Publish"
  (`SubmitOnceButton`: after the first submit `aria-disabled="true"` and no second submit).
- `awaiting_recheck`: a link "Re-check of the applications". On the re-check page, with
  `allows(corrigendum.approve)` and the re-check state `awaiting_approval`: the form "Approve the
  re-check" (optional reason) and the form "Refuse the re-check" (reason).
- `StatusMessage`: the notice text in an element with `role="status"` and `tabindex="-1"`; it
  takes the focus after the load when a notice is shown. `reason_required` and `reason_too_long`
  notices show the `ErrorSummary` (the path with no JavaScript).

- [ ] **Step 1: failing tests.**
  - `form-token.test.ts`: the token of 1 session is refused for another session, another drive or another version; `formTokenOk` is false for `undefined`, `''`, a `File` and a text of another length.
  - `drive-act-route.test.ts` (the handler with a stub of `act`): `TC-R1-29-74 (route) a forged or unknown action makes no call`: a bad token → status `403` and 0 calls; `action=delete` → `404` and 0 calls; an empty reason for `refuse` → `303` with `notice=reason_required` and 0 calls. `TC-R1-29-79 (route) each answer of M maps to a page with no detail`: `409 invalid_state` → `303` `…/versions/2?notice=changed`; `409 version_in_progress` with `version: 2` → `notice=in_progress&v=2`; `500` with `{ error: 'internal_error', detail: 'select 1' }` → status `500`, the body has "The action cannot be done now. Try again later." and no `select`; `503 recheck_unavailable` → status `503` with the `503` text; network error → status `503`, no `ECONNREFUSED`; `401` → `303` to `/sign-in/ended?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2`.
  - `drives-actions.spec.ts`:
    - `TC-R1-29-74 the console shows no publish control to a PRB admin, and M refuses a forged POST`: version 2 prepared by `SA1`; `PA1` signed in; `GET /drives/kp_cons_2024/versions/2` → no control "Approve", "Refuse", "Prepare for publish", "Publish". With the `request` context of `PA1` (the cookies; the token made with `formTokenOf` in the test from the cookie value; `Origin` of the console): `POST …/act` with `action=approve` and the right hash → status `403` and "You do not have access to this page"; `publishRow` state `prepared`; `auditCount('drive_config.approved')` 0.
    - `TC-R1-29-75 2 persons prepare and approve`: `SA1`: version page, "Prepare for publish" → state "Prepared", the own-version text, no "Approve" and no "Refuse"; the same after a new load. Sign out. `SA2`: "Approve", "Refuse" and the content hash of version 2 are visible; "Approve" → state "Approved" and the control "Publish". Each URL of the flow matches `^/drives/kp_cons_2024/versions/2(\?notice=[a-z_]+)?$`. 0 axe violations after each step.
    - `TC-R1-29-76 a refusal needs a reason (Review Focus line 4)`: `SA2`: "Refuse" with an empty field → `ErrorSummary` "There is a problem" with the link "Enter the reason for the refusal" to the field; focus on the summary; `aria-invalid="true"`; `aria-describedby` names the error; the title starts with "Error: ". 1001 times `ক` → "The reason must be 1000 characters or fewer" and the field keeps the text. `ফি-এর অঙ্ক বিজ্ঞাপনের সঙ্গে মেলে না` → state "Refused" and the reason byte-equal in an element with `lang="bn"`.
    - `TC-R1-29-77 publish and the re-check approval`: version 2 approved; `SA1`: "Publish" → the confirm page "Publish version 2 of KP Constable / Lady Constable 2024?"; "Publish" → state "Waiting for re-check approval" and a link to the re-check page; on it no "Approve the re-check" control for `SA1`. `PA1`: `h1` "Re-check of the applications for version 2"; "Applications that are not eligible now (0)" with "None"; "Fee differences (4)" with the rows `A-0001`, `A-0003`, `A-0004`, `A-0005`, old fee "₹170" ("₹193" for `A-0005`), new fee "₹180" ("₹203"), "₹10 higher"; "Approve the re-check" → version 2 "Published" and, on `/drives/kp_cons_2024`, version 1 "Replaced". 0 axe violations on each page.
    - `TC-R1-29-79 errors show no technical detail`: (a) `SA2` and `SA3` open the version page; `SA2` posts "Approve"; `SA3` posts "Approve" of the loaded page → `SA3` sees the state "Approved" and "This version changed while you looked at it. The page now shows its current state.". (b) `drivePrepare` on a reset world; `breakApprove(true)` (as the superuser: `revoke update on public.drive_config_publish from prb_app`; no switch in product code, see C7); `SA2` posts "Approve" → status `500` and "The action cannot be done now. Try again later."; `breakApprove(false)` restores the grant. (c) the forwarder `fault` of R1-24 stops `M`; `SA2` opens `/drives/kp_cons_2024` → status `503` and the R1-24 text. No body has `at `, `select`, `ECONNREFUSED`, the host or the port of `ADMIN_API_URL`, or `internal_error`.
    - `TC-R1-29-83 a double click publishes 1 time`: version 2 approved; `SA1` on the confirm page; `dblclick` on "Publish" → exactly 1 `POST` to `…/act` (count with `page.on('request')`); the button has `aria-disabled="true"` before the answer (delay the route by 300 ms with `page.route`); the page shows "Waiting for re-check approval"; `auditCount('drive_config.published')` 1.
    - `TC-R1-29-84 an ended session`: `SA2` on the version page; `endSessions('sa2@prb.example.test')`; "Approve" → the URL is `/sign-in?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2` and the text "Your session has ended. Sign in again."; `publishRow` state `prepared`; `auditCount('drive_config.approved')` 0.
    - `TC-R1-29-85 the PRB admin refuses the re-check`: state `awaiting_recheck`; `PA1`: "Refuse the re-check" with an empty reason → `ErrorSummary` with "Enter the reason for the refusal" and focus on it; `The fee row does not match the order` → version 2 "Re-check refused"; on `/drives/kp_cons_2024` version 1 is "Published"; the reason shows on the version page; 0 axe violations.
- [ ] **Step 2: run.** `pnpm --filter @prb/console test form-token drive-act-route` and `pnpm --filter @prb/console exec playwright test --project admin drives-actions`. Expected: fail (the modules do not exist; the controls are not found).
- [ ] **Step 3: commit.** `test(red): TC-R1-29-74 to -77, -79, -83 to -85 console actions of the drive configuration`.
- [ ] **Step 4: code.** Write the route handler, the token module, the confirm page, the forms and the controls. Each form is `<form method="post" action="…/act">` with the hidden fields `action` and `token` (and `contentHash` for approve). Each form works with JavaScript off.
- [ ] **Step 5: run.** `pnpm --filter @prb/console test` and `pnpm --filter @prb/console exec playwright test --project admin drives`. Expected: pass. Also run `drives-actions` 1 time with `javaScriptEnabled: false` for TC-R1-29-75 and TC-R1-29-77 (a second `test.describe` with `test.use`), expected: pass.
- [ ] **Step 6: commit.** `feat(console): prepare, approve, refuse, publish and re-check decision (R1-29)`.

### Task 17: Console accessibility

**Files:**

- Create: `apps/console/e2e/admin/drives-a11y.spec.ts`
- Modify: the pages and components of Tasks 15 and 16 only where a test shows a defect

- [ ] **Step 1: tests.**
  - `TC-R1-29-81 axe, headings, tables and labels in each viewport and setting`: version 2 prepared by `SA1`; sign in `SA2`. For each of `V320` and `V1280` of `e2e/helpers.ts`, with the default display and then with the display settings "dark" and text size "120" (the display control of R1-24/R1-38): `expectNoAxeViolations` on `/drives`, `/drives/kp_cons_2024`, the version page, the refuse form with an error, the compare page `?from=1&to=4` (`K2F` version 4) and the re-check page (`driveApprove` by `SA3`, `drivePublish` by `SA1`). On each page: `h1` `toHaveCount(1)`; each `table` has a `caption` or an `aria-label`; each `th` has `scope`; each `input`, `select`, `textarea` that is not hidden has a visible `label`. At 320 px: `document.documentElement.scrollWidth <= 320`; a wide table is in a region with `tabindex="0"` and a label.
  - `TC-R1-29-82 the refusal with the keyboard only`: sign in `SA2` with the keyboard; with `Tab`, `Shift+Tab`, `Enter` only: "Drive configuration", `kp_cons_2024`, "View version 2", the reason field, type a reason, "Refuse". The focus order follows the DOM order of the visible controls; each focused control has an outline of 2 px or more (the R1-24 helper for the focus indicator); after the submit, `document.activeElement` is the `h1` or the element with `role="status"`, and that element has the text of the state "Refused" notice.
- [ ] **Step 2: run.** `pnpm --filter @prb/console exec playwright test --project admin drives-a11y`. Expected: a failed test shows a defect. If each test passes at once, change 1 expected value to see the test fail, then restore it, and say so in the commit text.
- [ ] **Step 3: commit.** `test(red): TC-R1-29-81, -82 accessibility of the drive configuration pages`.
- [ ] **Step 4: code.** Correct each defect.
- [ ] **Step 5: run.** `pnpm --filter @prb/console exec playwright test --project admin`. Expected: pass; the 3 new spec files run in less than 6 minutes together.
- [ ] **Step 6: commit.** `fix(console): accessibility of the drive configuration pages (R1-29)` (or `test(console): …` when no product file changed).

### Task 18: Documents and the item gate

**Files:**

- Modify: `README.md` (the sections of `drive-config` near the lines 35, 64 to 74, 2417 to 2487, and the runbook 9 near line 2611)
- Modify: `ROADMAP.md` (the state of R1-29, as `docs/process/delivery.md` §2 says)

- [ ] **Step 1: README.** Add: `drive-config record` also stores the test candidate file, and a second run stores it for a version that has none; the publish flow (prepare, approve by a second super admin, publish; corrigendum re-check; PRB admin approval); the 3 permissions; the rule "a drive is in the candidate list only with a published version"; the runbook step "after a record, publish the version in the console"; the meaning of `recheck_stale` and `recheck_unavailable`; until R1-14 the re-check finds no application.
- [ ] **Step 2: gate** (`docs/process/delivery.md` §3). Run `pnpm lint`, `pnpm typecheck`, `pnpm test` (coverage: 80 % for each changed package, 95 % for `@prb/drives`), `pnpm --filter @prb/repo-tests test`, the console e2e project `admin` and the portal e2e project of R1-13. Expected: pass. Check: `git diff --stat main -- .github packages/config apps/portal` shows only `apps/portal/e2e/profile/drives/drives-world.ts`.
- [ ] **Step 3: audit check.** Make a table in the pull request: each data change of this item (prepare, approve, refuse, first publish, corrigendum publish, renewed list, re-check approval, re-check refusal, test set record) with its audit action and its test case ID. Each read route with its audit action and its test case ID.
- [ ] **Step 4: pull request text.** Add the questions of "Questions for the owner (PR)".
- [ ] **Step 5: commit.** `docs: configuration publish, corrigendum re-check and runbook (R1-29)`.

---

## Planner decisions

- **P1. A new list after `recheck_stale` (lead decision L3).** The approval of the PRB admin reads
  the marker again and changes nothing when it is different (`409` `recheck_stale`), as TC-R1-29-86
  says. A publish request for a version in `awaiting_recheck` reads the marker through the port:
  the same marker gives `409` `invalid_state` (TC-R1-29-65, -68 keep their answers); a different
  marker makes a new list, sets the old re-check row to `stale` and writes 1 `audit_event`
  `drive_config.published`. So the re-check table has a fourth state `stale`. The other possible
  design (the approval writes `stale` and a `409` answer commits a row) breaks the rule "a refused
  request writes nothing"; this plan does not use it.
- **P2. The marker** is the count and the highest `applicationId` of the applications that the
  port gives (lead decision L3). A change of a value in an application with no new application is
  not seen by this marker. This is a limit of L3; the later item that writes the result to the
  applications must check each application again (owner question 3).
- **P3. The seed helper is `@prb/drive-config/test-support`,** not `@prb/test-world`.
  `@prb/test-world` is a devDependency of `@prb/audit` and `@prb/staff`; a helper there needs
  `@prb/drive-config`, `@prb/audit` and `@prb/staff` as dependencies, and that makes a workspace
  cycle. The subpath needs only the new dependency `@prb/staff` (for `insertStaffAccount`,
  because only `packages/staff/src` can have SQL for the staff tables). The app sources cannot
  import it (Task 8). The portal has `@prb/drive-config` as a devDependency already, so its
  `package.json` does not change.
- **P4. `readConfigVersion` does not change.** The compare reads the version content with
  `readVersionConfig` of the new subpath. The export list of `/read` stays at 3 names.
- **P5. Staff names come from `findStaffById`** in the API service. The store gives only IDs.
- **P6. Route 1 (`GET /admin/v1/drives`)** is new (the console page `/drives` needs it). It has
  the marker `StaffSession()` because the permission has only the scope `drive` and the route has
  no drive. The service refuses with `403` `forbidden` when the role of the account is not in
  `PERMISSIONS['config.read'].roles`, and filters each drive with `allows()`.
- **P7. The port for tests** goes into `M` with `applicationSourceModule(source)` in
  `CreateAppOptions.modules`. The console e2e harness runs plain Node with no decorators, so the
  API package gets the `exports` entry `./application-source`. `app.factory.ts` does not change.
- **P8. `@prb/http` changes** (Task 2). The filter writes `state` and `version` only for 2 codes
  and after a pattern check. A coded `503` is allowed only for `recheck_unavailable`.
- **P9. The re-check answer has at most 1000 entries in each list,** with the 3 counts. The
  stored list is complete. A download of the full list is not in this item (owner question 2).
- **P10. A refused re-check also writes the reason to `drive_config_publish.refusal_reason`,** so
  the version list shows it (TC-R1-29-85).
- **P11. The form token of the console** is an HMAC of the path with the session token as the
  key. `packages/config` is closed, so the console gets no new secret setting. The main CSRF
  defence stays the `Origin` check of `M` (the console sends the `Origin` of the browser).
- **P12. The audit log holds the candidate file text** of each recorded version (the row trigger
  of `drive_config_test_set`), as it holds the configuration text since R1-10. The file has only
  made-up candidates. No redaction entry is added.

## Changes to the test-case file (for the lead)

- **C1. TC-R1-29-05.** The version list has the new key `names`. The body for `t_empty` is
  `{ driveCode: 't_empty', names: null, publishedVersion: null, versions: [] }`.
- **C2. TC-R1-29-20.** With lead decision L1, the prepare refuses a version with no stored set
  (`422` `test_candidates_missing`). The Given of `t_nocand` becomes: "a publish row `prepared` by
  `SA1`, written as the superuser". Add the Then: "`SA1` prepares a version with no stored set:
  `422` `test_candidates_missing`".
- **C3. TC-R1-29-59 (a) and the note "TC-R1-10-46 (b) stays as it is".** Lead decision L9 changes
  the import check: it allows the subpaths `/read` and `/publish`. The word list and the route
  check do not change. The export list of `/read` stays at 3 names; the list of `/publish` is in
  Task 8.
- **C4. TC-R1-29-86.** The marker of `G3` is "count 6, highest ID `A-0006`" (`APPS` has no
  `A-0007`). Add to (b): "the old re-check row has the state `stale`". Add: "a publish in
  `awaiting_recheck` with an unchanged marker: `409` `invalid_state`".
- **C5. TC-R1-29-68.** Change "the fake port was read for 1 publish only" to "the fake port gave
  the applications for 1 list only; the second publish and the approval read only the marker".
- **C6. TC-R1-29-47.** The body also has `notEligibleCount`, `feeChangedCount`,
  `otherVersionCount`; each list has at most 1000 entries.
- **C7. TC-R1-29-79 (b).** The database error comes from `revoke update on drive_config_publish
from prb_app` as the superuser in the test world. `M` gets no test switch in product code.
- **C8. New console texts (proposed values).** `recheck_stale`: "The applications changed after
  the list was made. A super admin must publish the version again to make a new list.";
  `test_candidates_failed`: "The test candidates do not pass with this version. It cannot be
  approved."; `test_candidates_missing`: "This version has no test candidates. Record it again
  with its test candidate file."; `drive_not_ready`: "This drive is not ready.";
  `version_unreadable`: "This version cannot be read. Tell the technical team."; object value in
  the compare view: "Changed (see the configuration file)"; a cut list: "The first 1000 are
  shown.".
- **C9. New test case TC-R1-29-87** (section B, integration): "`GET /admin/v1/drives`: `SA1` and
  `PA1` get the drives in the order of the code with `names`, `publishedVersion`, `inProgress`,
  `latestVersion`; 1 `audit_event` `drive_config.drives_read`; `PU1` `403`; no cookie, `SN`, `VO1`
  `401`; `SM` `403` `password_change_required`." TC-R1-29-55 then covers 11 routes.
- **C10. New audit actions and codes in the notes:** `drive_config.drives_read`,
  `drive_config.test_set_recorded`; the re-check state `stale`; the code `409` `recheck_stale`;
  the fee code `no_esahaj_fee` of `recheckApplications`; the error code `invalid_config` of
  `recheckApplications`.

## Questions for the owner (PR)

1. **Permissions (Q6, lead decision L6).** `config.publish` (super admin only), `config.read`
   (super admin, PRB admin; built-in for the PRB admin), `corrigendum.approve` (PRB admin only;
   built-in). Is this correct?
2. **Re-check in the request or in a job (Q7, lead decision L7).** The re-check runs in the publish
   request, 1000 applications for each page. `collectRecheck` is a function that a worker job can
   call. With R1-14, measure 1 drive of the 2024 size; when it is too slow, the publish answers
   `202` and a job makes the list. The re-check page shows at most 1000 entries of each list; is a
   download of the full list necessary?
3. **Applications that change after the list (lead decision L3).** The marker sees a new
   application, not a changed value in a draft. Must the later item (the write of the result into
   each application) check each application again at that time?
4. **A refused re-check (Q4).** The version can be prepared again with the same content. Is a new
   version number necessary instead?

## Design conflicts

None. The plan keeps each decision of design §8.3, §8.4, §10, §11.2, §14 and §16. Design §8.4
corrigendum points 4 and 5 (the write to the applications, the SMS and the e-mail, the fee
difference) are out of the scope that the lead gave for this item; no task of this plan does them.
