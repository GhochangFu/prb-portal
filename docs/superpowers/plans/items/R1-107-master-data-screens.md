# R1-107 Master Data in the Admin Console, Pull Request 1 (the Areas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-107-master-data-screens.test-cases.md](R1-107-master-data-screens.test-cases.md). Brief:
[R1-107-master-data-screens.brief.md](R1-107-master-data-screens.brief.md).

**Goal:** A super admin keeps the 5 area lists (states, commissionerates, districts, subdivisions,
police stations) in the admin console: search, filter, pages, add a row, correct a name, make a row
inactive or active again, and change the commissionerate of a police station. Each change has a
reason and an audit record with the old and the new value. A PRB admin can read the lists and
download an export. The export has the exact format of the loader, so the file load and the console
work together.

**Scope:** Only pull request 1 (the areas). The railway stations (pull request 2) are not in this
plan. Do not start them without the word of the owner.

**Architecture:** The item has 6 parts.

1. `@prb/profile`: the row rules and the SQL of the loader move to 1 shared file
   (`masters/rows.ts`). The loader and the new console functions use it. The loader gets an explicit
   login check, so it stays closed to `prb_app`.
2. `@prb/db`: the migration `0031_master_manage.sql` (the number is a placeholder, see "Notes for the
   lead agent") gives `prb_app` column rights: `insert` of the
   row columns, `update` of the names, `active`, `updated_at` (and `commissionerate_code` of a police
   station), `select` on `commissionerate`. No `delete`, no `truncate`, no `update` of a code or of a
   parent.
3. `@prb/staff` and `@prb/http`: the permissions `master.read` and `master.manage`, and the new
   error codes.
4. `@prb/profile`: the console functions (list, detail with the use of a row, add, rename, set
   active, set commissionerate, export). Each change takes `MASTERS_LOCK` in the exclusive form as
   its first lock, with a time limit of 5 seconds. `@prb/drive-config/read` gets 1 read: the drive versions that name an area
   code.
5. `apps/api`: the module `master-data` in the admin group, with 7 routes below
   `admin/v1/master-data`.
6. `apps/console`: the menu entry "Master data" (`/master-data`), the pages, the forms, the act
   routes and the export route.

**Tech Stack:** TypeScript, Node.js 24, NestJS, class-validator, Kysely (`sql` templates only),
PostgreSQL 16, Next.js (App Router), `@prb/ui`, Vitest, Testcontainers, Playwright with axe.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §11.2, §14, §16.
Roadmap row: `ROADMAP.md` R1-107 (depends on R1-12 and R1-24). Process: `docs/process/delivery.md`.

## Global Constraints

These lines of the build plan apply to this item:

- A module never reads the tables of another module (spec §5.1). SQL on the master tables and on
  `candidate_profile` stays in `packages/profile/src`. SQL on `drive_config_version` and
  `drive_config_publish` stays in `packages/drive-config`.
- No dynamic SQL from user input. All queries use parameters (spec §16). A table name is never a
  parameter: use 1 fixed `sql` template for each table, in a `switch`, as the loader does.
- Each endpoint checks the login and the permission on the server (spec §16).
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic.
- Zod or class-validator for validation, Vitest, Testcontainers, Playwright, pino.
- Repository text follows the repository style. Reports for the owner are in ASD-STE100.

Lead decisions of this item (the owner can change them in the pull request):

| ID  | Decision                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | A super admin alone changes master data, with a reason and the audit log.                                                                                                                                                                                           |
| L2  | A parent never changes. A wrong parent is repaired with "inactive" and a new row.                                                                                                                                                                                   |
| L3  | A code never changes.                                                                                                                                                                                                                                               |
| L4  | The console never makes a state of the tables that the loader refuses on export and load. `IN-WB` (`WEST_BENGAL_STATE_CODE`) stays active. No police station (active or not) names an inactive commissionerate. The commissionerate of a police station can change. |
| L5  | Least database rights, and the row rules and the SQL of the loader come from 1 place.                                                                                                                                                                               |
| L6  | `updated_at` gives an optimistic check: a stale page does not overwrite a newer change.                                                                                                                                                                             |

## Review Focus

The build plan has no Review Focus line that names R1-107. Line 3 ("Someone changes data with direct
SQL") belongs to R1-03; TC-R1-107-41 shows that it still holds for the 5 tables. The reviewers of
this item must look at these points:

1. `prb_app` gets write rights on tables that were read-only. Check the exact columns
   (TC-R1-107-57) and that the loader stays closed to `prb_app` (TC-R1-107-58).
2. L4 is a rule of the code, not of the database. Each change function must check it below the
   exclusive lock (TC-R1-107-33, -34, -37, -48, -53).
3. The word `commissionerate` must not go to a candidate (TC-R1-107-38, TC-R1-12-102).
4. The export must be 1 state of the tables and must load with no change (TC-R1-107-52, -53, -56).

## Planner decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Column grants, not database functions** (L5). Column grants are the pattern of the repository for application writes (0008, 0009, 0012, 0030). On `main` at `f29167c7`, no business-write function exists for `prb_app` (R1-105 adds `security definer` functions for its state changes; the master tables have no state steps, so column grants stay the simpler form here). The `insert` right also has a column list, so `prb_app` cannot set `created_at` or `updated_at` at the insert, and `has_table_privilege(..., 'INSERT')` stays false.                                                                                        |
| P2  | **The loader checks its login.** `loadMasters` reads `pg_has_role(session_user, 'prb_owner', 'MEMBER')` before its transaction, as `recordDriveConfig` does (`packages/drive-config/src/record.ts`, step 3). A login that is not a member gives `master_load_failed`. TC-R1-12-19 (a) stays as it is.                                                                                                                                                                                                                                                                                                                                       |
| P3  | **1 shared file `packages/profile/src/masters/rows.ts`** for the name rule, the code patterns, the table order, the commissionerate rule, the West Bengal rule, and the read, insert and update statements of the 5 tables. `loader.ts` imports them. The file check (`parseMastersFile`) stays in `loader.ts`.                                                                                                                                                                                                                                                                                                                             |
| P4  | **The self-check.** After its write and before the end of the transaction, each change function builds the export text from the tables and gives it to `parseMastersFile`. A refusal rolls the change back: 409 `master_wb_required` when the code of the loader is `master_wb_required` (no active `IN-WB` row, for example before the first `masters load`), else 500 `internal_error` and 1 log line. Thus L4 is checked by the code of the loader itself, not only by a copy of its rules. Cost: 5 reads of about 700 rows below the lock.                                                                                              |
| P5  | **The true old value.** `withAudit` has no `oldValue(result)`. The change routes use `withAuditContext` and `addAuditEvent` (R1-68): the function reads the row below the lock, writes, and the service writes 1 `audit_event` row with the old value that was read below the lock.                                                                                                                                                                                                                                                                                                                                                         |
| P6  | **The version** is `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`, a text of 27 characters. It never goes through a JavaScript `Date` (a `Date` has only milliseconds). The check is for equality, after the lock, in `read committed`. Order of the checks of a change after the lock: not found, stale version, no change, then the L4 rules.                                                                                                                                                                                                                                                                  |
| P7  | **An own error type.** `MasterChangeError` with `MasterChangeErrorCode`. `MasterLoadError` and the 12 codes of the README loader table do not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| P8  | **The API folder is `apps/api/src/master-data/`.** It has no SQL. TC-R1-12-102 is narrowed on purpose: the word `commissionerate` stays forbidden in each file of `apps/api/src` that is not in this folder. The folder is added to `DIRS` of `profile-boundaries.test.ts`, so the SQL rules of TC-R1-12-12 apply to it.                                                                                                                                                                                                                                                                                                                    |
| P9  | **The search has no `like`.** It uses `strpos(lower(column), lower($q)) > 0` on the code, `name_en` and `name_bn`. `q` is put in NFC first. A `%`, `_` or `\` is normal text with no escape rule.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| P10 | **The cursor** is `<base64url payload>.<16 hex of sha256>`, as `apps/api/src/duplicate/cursor.ts`. The payload is `v1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | <list> | <16 hex of sha256 of the filters> | <last code>`. The search text is not in the payload (it can have ` | ` and it can be too long for the console pattern of 400 characters). |
| P11 | **Profile counts.** The count of profiles is 1 statement with `or` over the columns, outside the lock, in the detail read. A commissionerate has no profile column: the answer is `null` ("does not apply"). There is no new index in this pull request (see "Notes for the lead agent").                                                                                                                                                                                                                                                                                                                                                   |
| P12 | **Drive versions.** Only districts and subdivisions can be in `rules.profileAreas`. For the 3 other lists the answer is `null` ("does not apply"). The read is in `@prb/drive-config/read`; the API joins the 2 results, because `@prb/drive-config` imports `@prb/profile`.                                                                                                                                                                                                                                                                                                                                                                |
| P13 | **The export is 1 text in memory** (about 105 KB), read in 1 `repeatable read` transaction. It is not a stream. The audit event is committed before the first byte. The function gives the text to `parseMastersFile` before it returns; a refusal gives 409 `master_wb_required` (no active `IN-WB` row) or, for each other code, 500 and 1 log line. A refused export has no audit event.                                                                                                                                                                                                                                                 |
| P14 | **"Make inactive" is a page of its own** (`/master-data/<list>/<code>/active`), not a modal: it works with no JavaScript and shows the use of the row before the confirm button. Precedent: the publish page of a drive version.                                                                                                                                                                                                                                                                                                                                                                                                            |
| P15 | **The parent and the commissionerate in a form** are a `SelectField` with "name (code)" when the list has 100 rows or fewer. `getMasterOptions` makes 1 call with `limit=100` and gives `null` when `nextCursor` is not null; then they are a `TextField` for the code. The real file has 68 subdivisions, 23 districts and 20 commissionerates, so each one is a select now. The commissionerate options are only the active rows (an inactive one always gives 422). The parent options are all rows; an inactive one has the text "(inactive)". The parent filter of a list uses the same options. A select never depends on JavaScript. |
| P16 | **The add form keeps the typed values after a server error.** The 303 carries `code`, `parent`, `unit`, `nameEn` and `nameBn` in the query (names of places, no personal data). The reason is not carried. The page parses them with the strict rules again.                                                                                                                                                                                                                                                                                                                                                                                |
| P17 | **Active children below an inactive parent stay active**, as in the loader (TC-R1-107-21, -28). The detail of a row tells the reader that a parent is inactive.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P18 | **A time limit for the lock.** Before the lock, a change function runs `select pg_catalog.set_config('lock_timeout', '5s', true)`. The limit is for this transaction only. SQLSTATE `55P03` gives 503 `masters_busy` and no write. Reason: a waiter on (7266, 1) in the exclusive form also stops each later address save, and the pools have no statement time limit. 5 seconds is less than the 10 seconds of the console call (`ADMIN_API_TIMEOUT_MS`), so the console gets the true answer. The loader has no such limit: `lockMastersExclusive` itself does not set it.                                                                |
| P19 | **No U+0000 in a text.** PostgreSQL text and `jsonb` cannot hold it. The DTOs refuse it with 400 in `q`, `nameEn`, `nameBn` and `reason` (`@NotContains('\u0000')` of class-validator; a regular expression with `\u0000` breaks the lint rule `no-control-regex`). The shared name rule does not change, so the loader code for such a file stays `master_load_failed`.                                                                                                                                                                                                                                                                    |
| P20 | **The parents have names.** `parent`, `district` and `commissionerate` of a `MasterRow` are `{ code, nameEn }` or `null`. The real codes are numbers, so a code alone does not show that a row is in a wrong place. The console shows "name (code)". The request bodies and the audit values have only the code.                                                                                                                                                                                                                                                                                                                            |

## Changes after the owner answers of 2026-12-23 (review of #133)

These points replace the older text of this plan.

- **Q9 (b).** The admin group has its own login `prb_admin` (R1-117, `0032_admin_login`). The rights
  of the migration go to `prb_admin` only. `prb_app` gets no right (TC-R1-107-67). So C2 is solved.
  Read `prb_admin` where Task 1, 2, 4 and 5 name `prb_app` as the login of the master data code.
- **Q8 (a).** Design §10 and §11.2 name the master data now. So C1 is solved.
- **Migration number.** The file is `0034_master_manage`: `0031` (R1-105) and `0032` (R1-117) are on
  `main`, and #138 (R1-113) has `0033`. **#138 must merge and deploy first.** A database that has `0034`
  refuses `0033` later (`migration_order`). If this item merges first, #138 takes the next number.
- **Q5.** The check for an old loader file is R1-119, a later item.
- **Q3.** A railway station that is not in the list is part of pull request 2.

## Notes for the lead agent

- **Migration number.** `0031` is a placeholder. **R1-105 also uses it** (`0031_contact_request`, in
  its plan and already in the migration lists of its tests). Take the next free number only when the
  pull request is ready: Task 9, Step 7 has the steps. The docs test finds the file by its name
  ending `_master_manage.sql`, not by a number.
- **File name trap.** `packages/repo-tests/src/profile-areas-migrations.test.ts` refuses a migration
  name that matches `/area|r1_87/i`. The name is `<number>_master_manage.sql`.
- **Shared files with the parallel items** (R1-97, R1-105, R1-106, R1-108):
  `packages/ui/src/console/text.ts`, `apps/console/lib/navigation.ts`,
  `packages/staff/src/catalogue.ts`, `apps/console/lib/admin-api.server.ts`,
  `apps/console/lib/messages.ts`, `apps/console/lib/form-token.server.ts`, `apps/api/src/groups.ts`,
  `README.md`, `ROADMAP.md`. Change them in small, separate commits, and only in the lines of this
  item. These also have a known second user (remote branches of 2026-12-23):
  - R1-97: `packages/drive-config/src/read.ts`, `packages/repo-tests/src/drives-boundaries.test.ts`
    and `apps/api/src/groups.ts`. It adds `listPublicDrives` to `/read`. `main` has 3 exports; this
    item adds `listVersionsOfArea` (4); with R1-97 merged there are 5. The 2 lists and the title of
    the test must have the true number after each merge.
  - R1-105: `packages/staff/src/catalogue.ts` and `packages/staff/test/catalogue.unit.test.ts`. It
    adds 2 permissions and also changes the count 20 to 22. **A merge can keep 22 with no text
    conflict; the true count with the 2 items is 24.** It also adds `candidate.contact_change` to
    the 3 exact copies of the list of the PRB admin.
  - R1-105: `packages/audit/test/with-audit.test.ts` (the line next to `commissionerate`) and the
    migration lists of Task 2.
- **The candidate group has the same database login.** As far as the code map shows, the candidate
  group of the API also connects as `prb_app`. So the new rights are also there. The guards are:
  column rights only, no `delete`, the audit trigger refuses a write with no actor context, and no
  candidate code has a write statement for these tables (TC-R1-12-12). See "Design conflicts", C2.
- **L4 and direct SQL.** The grants do not stop a direct SQL statement of `prb_app` that breaks L4
  (for example `update state set active = false where code = 'IN-WB'`). A database rule is not
  possible without a new trigger or check, and TC-R1-12-07 pins the triggers and the constraints of
  the tables. The self-check of the export (P13) finds such a state.
- **The profile count is a sequential scan** of `candidate_profile` (no index on an area column).
  With 1 to 2 million profiles the detail page of a row can take about 1 second. It is outside the
  lock, so no candidate waits. Measure it in the load test (R1 load item). An index is a later
  decision.
- **Reads that the person did not make.** Each list call writes `master.list_read`. An add page, a
  filter with a parent, a police station page and `/master-data` also read options or the state
  list, so 1 open of a page can write 1 or 2 more events. This is accepted: a route with no audit is
  not. The README and the PR body tell it (Task 9).
- **An old file overwrites the work of the console.** After a rename in the console, a load of the
  old `masters/v1.json` puts the old name back with no error (TC-R1-107-54 (b)). The README must say
  "export first" (TC-R1-107-65). See owner question Q5.
- **Local tests.** `profile`, `db`, `audit` and `drive-config` start their own containers: Docker
  is necessary. Tests import other packages from `dist`: build again after each change in `staff`,
  `ui`, `profile`, `db`, `http` or `drive-config`. The `admin` project of Playwright uses fixed
  ports: 2 agents cannot run it at the same time.

## File structure

```
packages/profile/src/masters/rows.ts            new: shared rules and SQL of the 5 tables (Task 1)
packages/profile/src/masters/loader.ts          uses rows.ts; login check (Task 1)
packages/profile/src/masters/store.ts           + lockMastersExclusive (Task 1)
packages/profile/src/masters/lists.ts           new: list names, row view, version (Task 4)
packages/profile/src/masters/browse.ts          new: list, detail, use (Task 4)
packages/profile/src/masters/manage.ts          new: add, rename, set active, set unit (Task 4)
packages/profile/src/masters/export.ts          new: export text (Task 4)
packages/profile/src/index.ts                   new exports (Tasks 1, 4)
packages/db/migrations/central/0031_master_manage.sql   new (Task 2)
packages/staff/src/catalogue.ts                 2 codes (Task 3)
packages/http/src/error.filter.ts               new codes (Task 3)
packages/drive-config/src/area-use.ts           new: versions that name a code (Task 5)
packages/drive-config/src/read.ts               1 more export (Task 5)
apps/api/src/master-data/                       new module (Tasks 5, 6)
  master-data.module.ts  master-data.controller.ts  master-data.dto.ts
  master-data.service.ts (reads, export)  master-data-change.service.ts (changes)
  cursor.ts  errors.ts
apps/api/src/groups.ts                          GROUP_MODULES.admin (Task 5)
packages/ui/src/console/text.ts                 menu entry (Task 7)
packages/ui/src/form/TextField.tsx              prop inputLang (Task 8)
apps/console/lib/navigation.ts                  rule of the key (Task 7)
apps/console/lib/master-view.ts                 new, pure (Task 7)
apps/console/lib/admin-api.server.ts            new calls (Task 7)
apps/console/lib/form-token.server.ts           masterTokenOf, masterTokenOk (Task 7)
apps/console/lib/messages.ts                    MASTER_TEXT (Task 7)
apps/console/app/master-data/                   (Task 7: route.ts files; Task 8: pages)
  page.tsx  export/route.ts
  [list]/page.tsx  [list]/new/page.tsx  [list]/act/route.ts
  [list]/[code]/page.tsx  [list]/[code]/not-found.tsx
  [list]/[code]/active/page.tsx  [list]/[code]/act/route.ts
apps/console/components/master-data/            new components (Task 8)
apps/console/e2e/admin/master-world.ts  master-*.spec.ts   (Tasks 8, 9)
packages/repo-tests/src/master-docs.test.ts     new (Task 9)
```

## Commands

```
export TEST_POSTGRES_URL=postgres://postgres:test@localhost:5432/postgres TEST_REDIS_URL=redis://localhost:6379
pnpm turbo run build --filter=api...
pnpm --filter @prb/profile exec vitest run test/<file>
pnpm --filter @prb/db exec vitest run test/<file>
pnpm --filter @prb/staff exec vitest run
pnpm --filter @prb/http exec vitest run
pnpm --filter @prb/drive-config exec vitest run test/<file>
pnpm --filter api exec vitest run test/<file>
pnpm --filter console exec vitest run test/<file>
pnpm --filter @prb/repo-tests exec vitest run src/<file>
pnpm turbo run build --filter=console
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter console test:e2e --project=admin <file>
pnpm lint && pnpm typecheck && pnpm format:check
```

## Names that the tasks share

Routes (all in the admin group; `<list>` is `states`, `commissionerates`, `districts`,
`subdivisions` or `police-stations`):

| Route                                                  | Permission      | Status | Audit action        |
| ------------------------------------------------------ | --------------- | ------ | ------------------- |
| `GET admin/v1/master-data/export`                      | `master.read`   | 200    | `master.export`     |
| `GET admin/v1/master-data/:list`                       | `master.read`   | 200    | `master.list_read`  |
| `GET admin/v1/master-data/:list/:code`                 | `master.read`   | 200    | `master.read`       |
| `POST admin/v1/master-data/:list`                      | `master.manage` | 201    | `master.add`        |
| `POST admin/v1/master-data/:list/:code/names`          | `master.manage` | 200    | `master.rename`     |
| `POST admin/v1/master-data/:list/:code/active`         | `master.manage` | 200    | `master.set_active` |
| `POST admin/v1/master-data/police-stations/:code/unit` | `master.manage` | 200    | `master.set_unit`   |

Each route has the scope `{ kind: 'all' }`. The object type is `master`; the object ID is
`<list>/<code>`.

Error codes: 404 `master_not_found`; 409 `master_duplicate`, `master_changed`, `no_change`,
`master_in_use`, `master_wb_required` (also the answer of the export and of each change when the tables
have no active `IN-WB` row); 503 `masters_busy` (P18); 422 `master_code_invalid`, `master_name_invalid`,
`master_parent_unknown`, `master_commissionerate_unknown`, `master_commissionerate_inactive`,
`reason_required`, `reason_too_long`; 400 for a body or a query with a wrong form.

Answers:

```ts
interface MasterRef {
  code: string;
  nameEn: string;
} // P20
// 1 row of a list. parent: the district of a subdivision, the subdivision of a police station,
// else null. district: the district of the subdivision of a police station, else null.
interface MasterRow {
  list: MasterList;
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  version: string; // P6
  parent: MasterRef | null;
  district: MasterRef | null;
  commissionerate: MasterRef | null;
}
interface MasterCount {
  total: number;
  active: number;
}
// GET :list
interface MasterPageAnswer {
  items: MasterRow[];
  nextCursor: string | null;
  total: number;
}
// GET :list/:code
interface MasterDetailAnswer {
  row: MasterRow;
  parentInactive: boolean; // true when the parent, or the parent of the parent, is not active
  use: {
    profiles: number | null; // null: does not apply (commissionerate)
    residents: number | null; // a state only: the profiles whose locked state of residence it is
    subdivisions: MasterCount | null; // a district only
    policeStations: MasterCount | null; // a district, a subdivision, a commissionerate
    driveVersions: { driveCode: string; version: number; state: string }[] | null; // P12
  };
  // Why the row cannot become inactive now. A hint for the page: the POST does the true check.
  inactiveBlock: 'master_wb_required' | 'master_in_use' | null;
}
// Each POST
interface MasterChangeAnswer {
  row: MasterRow;
}
```

## Task order

| Task | Subject                                           | Depends on | Can run in parallel with |
| ---- | ------------------------------------------------- | ---------- | ------------------------ |
| 1    | Shared rules of the loader, and the login check   | none       | 3                        |
| 2    | Migration `0031_master_manage` and the rights     | 1          | 3, 7                     |
| 3    | Permissions and error codes                       | none       | 1, 2                     |
| 4    | Console functions of `@prb/profile`               | 1, 2       | 7                        |
| 5    | API: the 3 read routes; drive versions of a code  | 3, 4       | 7                        |
| 6    | API: the 4 change routes                          | 5          | 7                        |
| 7    | Console: menu, view functions, API client, routes | 3          | 2, 4, 5, 6               |
| 8    | Console: pages, forms, end-to-end tests           | 6, 7       | none                     |
| 9    | Accessibility, screenshots, documents             | 8          | none                     |

Tasks 5 and 6 change the same files, so they run one after the other. Task 7 has no shared file
with Tasks 2, 4, 5 and 6: it uses the answers of "Names that the tasks share" and mocks the admin
API. A writer that works in parallel has its own worktree.

---

## Task 1: Shared rules of the loader, and the login check

**Depends on:** none. **Parallel:** Task 3.

**Files:**

- Create: `packages/profile/src/masters/rows.ts`
- Modify: `packages/profile/src/masters/loader.ts`, `packages/profile/src/masters/store.ts`,
  `packages/profile/src/index.ts`
- Test: `packages/profile/test/masters-rows.unit.test.ts` (new),
  `packages/profile/test/masters-loader-login.test.ts` (new)

**Interfaces:**

```ts
// packages/profile/src/masters/rows.ts (it imports nothing from loader.ts)
export type MasterTable =
  'state' | 'commissionerate' | 'district' | 'subdivision' | 'police_station';
export const MASTER_TABLES: readonly MasterTable[]; // the order of loader TABLES
export const MASTER_NAME_MAX = 100;
// The name rule of the loader: no lone surrogate, 1 to 100 code points in NFC, not only white
// space. Returns the NFC text (not trimmed), or undefined for a bad name.
export function masterNameOf(value: string): string | undefined;
// STATE_CODE_PATTERN for 'state', MASTER_CODE_PATTERN for each other table.
export function masterCodePatternOf(table: MasterTable): RegExp;
export type CommissionerateFault =
  'master_commissionerate_unknown' | 'master_commissionerate_inactive';
// active: the active value of the named commissionerate, undefined when there is no such row.
export function commissionerateFaultOf(
  active: boolean | undefined,
): CommissionerateFault | undefined;
// True when the row is IN-WB and it is not active (the loader rule master_wb_required).
export function breaksWestBengalRule(code: string, active: boolean): boolean;
export interface MasterFileRow {
  /* moved from loader.ts, same fields */
}
export interface MasterDbRow {
  code: string;
  parent: string | null;
  commissionerate: string | null;
  name_en: string;
  name_bn: string;
  active: boolean;
}
export function readMasterTables(
  trx: Transaction<unknown>,
): Promise<Record<MasterTable, MasterDbRow[]>>;
export function insertMasterRow(
  trx: Transaction<unknown>,
  table: MasterTable,
  row: MasterFileRow,
): Promise<void>;
export function updateMasterRow(
  trx: Transaction<unknown>,
  table: MasterTable,
  row: MasterFileRow,
): Promise<void>;

// packages/profile/src/masters/store.ts
export function lockMastersExclusive(trx: Transaction<unknown>): Promise<void>;
// select pg_catalog.pg_advisory_xact_lock(${MASTERS_LOCK[0]}, ${MASTERS_LOCK[1]})
```

Rules and traps:

- Move the code. Do not copy it. After the task, `loader.ts` has no `insert`, `update` or `select`
  statement of its own, and its `name()` is a small wrapper that throws
  `MasterLoadError('master_name_invalid', code)` when `masterNameOf` returns undefined.
- `loader.ts` keeps its exports (`MasterFileRow`, `MasterLists`, `parseMastersFile`, `loadMasters`,
  `MasterLoadError`): export the moved type again from `loader.ts`, so `index.ts` does not break.
- `checkList` uses `commissionerateFaultOf`; `parseMastersFile` uses `breaksWestBengalRule` (the
  rule "West Bengal is in the file and active" stays: a file with no `IN-WB` row is also refused).
- `masterNameOf` accepts U+0000, as the loader does now (P19). Do not add the rule here.
- `lockMastersExclusive` sets no time limit: the loader also uses it (P18).
- Do not put the new SQL or the word `commissionerate` in `masters/store.ts` (TC-R1-12-102).
  `lockMastersExclusive` is safe there.
- The login check of P2: in `loadMasters`, after the reason check and the file check, and in the
  `try` block before `withAudit`:
  `select pg_has_role(session_user, 'prb_owner', 'MEMBER') as ok` on `db`. If `ok` is not `true`,
  throw `MasterLoadError('master_load_failed', null)`. No transaction and no lock for such a login.
- The statements stay fixed `sql` templates (TC-R1-12-12).

- [ ] **Step 1: Write the failing tests.**
  - `masters-rows.unit.test.ts`: `it('TC-R1-107-17 the shared name rule ...')`. Assert
    `masterNameOf` for: 1 character (good); 100 times `ক` (good); 101 times `ক` (undefined); empty
    (undefined); 3 spaces (undefined); `'\ud800'` (undefined); 50 times U+09DF (good: the result has
    100 code points and is NFC); 51 times U+09DF (undefined). Assert also that the loader calls the
    same function: `parseMastersFile` of a file with each bad value gives `master_name_invalid`, and
    a source check that `loader.ts` imports `masterNameOf` from `./rows.js` and has no
    `.normalize('NFC')` text of its own.
  - `masters-loader-login.test.ts`: `it('TC-R1-107-58 the loader is closed to prb_app ...')`. Given
    M0 and a file with 1 change. Another connection holds the lock (7266, 1) in the exclusive form.
    `loadMasters(w.appDb, ...)` rejects with `{ code: 'master_load_failed', row: null }` while the
    lock is held, and `pg_locks` shows no waiter on (7266, 1). No write (rows, `updated_at`,
    `audit_change`, `audit_event`). Then release the lock: `loadMasters(w.migratorDb, ...)` gives
    `updated: 1`.
- [ ] **Step 2: Run them.** `pnpm --filter @prb/profile exec vitest run test/masters-rows.unit.test.ts test/masters-loader-login.test.ts`.
      Expected: TC-R1-107-17 fails (no file `rows.ts`). TC-R1-107-58 fails by a time limit: the
      load of `prb_app` waits for the lock (give the test a short time limit for this wait).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-17, TC-R1-107-58`.
- [ ] **Step 4: Write the code** with the interfaces above.
- [ ] **Step 5: Run all tests of the package.** `pnpm --filter @prb/profile exec vitest run`.
      Expected: all pass, also `masters-loader.test.ts` (TC-R1-12-19 (a) with no change) and
      `masters-check.test.ts`. Run
      `pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts src/readme-masters.test.ts`.
- [ ] **Step 6: Commit.** `refactor(profile): shared rules of the master rows; the loader checks its login`.

---

## Task 2: Migration `0031_master_manage` and the rights

**Depends on:** Task 1 (the login check must be there before the grants). **Parallel:** Tasks 3, 7.

**Files:**

- Create: `packages/db/migrations/central/0031_master_manage.sql`
- Test (new): `packages/db/test/master-manage-rights.test.ts`
- Test (change on purpose): `packages/db/test/candidate-profile.test.ts` (TC-R1-12-08),
  `packages/audit/test/with-audit.test.ts` (rights list, about lines 186 to 211)
- Test (add the name `0031_master_manage` after `0030_profile_residence_state`):
  `packages/db/test/audit-default-rights.test.ts`, `audit-redaction.test.ts`,
  `candidate-account.test.ts`, `delete-guard-runner.test.ts`, `notification-log.test.ts`,
  `staff-account.test.ts`, `summary-migrate.test.ts` (the list and the filter);
  `packages/audit/test/anchor-migration.test.ts` (2 places);
  `packages/summary/test/rebuild.test.ts`; `packages/test-world/src/support.test.ts`

**Interfaces:** No TypeScript interface. The SQL of the file (after a header in the style of
`0030` and `0012`: the item, lead decisions L1 to L5, and the reason for each right):

```sql
grant select on commissionerate to prb_app;

grant insert (code, name_en, name_bn, active) on state, commissionerate, district to prb_app;
grant insert (code, district_code, name_en, name_bn, active) on subdivision to prb_app;
grant insert (code, subdivision_code, commissionerate_code, name_en, name_bn, active)
  on police_station to prb_app;

grant update (name_en, name_bn, active, updated_at)
  on state, commissionerate, district, subdivision to prb_app;
grant update (commissionerate_code, name_en, name_bn, active, updated_at)
  on police_station to prb_app;
```

Rules and traps:

- No `delete`, no `truncate`, no `update` of `code`, `created_at`, `district_code` or
  `subdivision_code`. No new table, column, check, trigger or index (TC-R1-12-07 pins them).
- No top-level `begin`, `commit` or `savepoint` (the runner uses 1 transaction).
- Never change a merged migration (0008 has comments that are wrong after this file; they stay).
- `prb_read` and `prb_otp_dir` do not change.
- A permitted write of `prb_app` with no actor context still gives `42501`, from the trigger
  (`audit_context_missing`). Assert the message, not only the SQLSTATE.
- `updated_at` is in the `update` right because the shared statement sets `updated_at = now()`.

- [ ] **Step 1: Write the failing tests.**
  - `master-manage-rights.test.ts`: `it('TC-R1-107-57 prb_app has only the rights of the migration ...')`.
    - With `withTestActor` (a good audit context), as `prb_app`, for each of the 5 tables: `delete`,
      `truncate`, `update ... set code`, `set created_at`, and `set district_code` /
      `set subdivision_code` where the table has it. Each gives `42501` with the message
      "permission denied", and no row changes.
    - With no audit context: `update district set name_en = 'x' where code = 'TD2'` and an insert of
      district `TD3` give `42501` with `audit_context_missing`. No row changes.
    - With a good context: an insert of district `TD3` and an update of `name_en` of `TD2` are good,
      and `select * from commissionerate` is good (positive control).
    - The rights catalogue: a loop with `has_column_privilege` (pattern:
      `profile-legacy-fields.test.ts:261`) gives exactly the column lists of the SQL above for
      `INSERT` and `UPDATE`; `has_table_privilege` is false for `INSERT`, `UPDATE`, `DELETE`,
      `TRUNCATE` on each table. `prb_read`: `SELECT` only on the 5 tables. `prb_otp_dir`: no right.
  - `candidate-profile.test.ts`, TC-R1-12-08: keep the `delete` refusals. Change the insert, the
    `update ... set name_en` and the `select * from commissionerate` cases to the new rights (the
    writes with no actor context still give `42501`, now with `audit_context_missing`). Write the
    change in the PR body.
  - `with-audit.test.ts`: `commissionerate: ['SELECT']`. The other 4 stay `['SELECT']`. R1-105
    changes the next line: keep the 2 changes at a merge.
  - The 10 files with the exact list of names.
- [ ] **Step 2: Run them.** `pnpm --filter @prb/db exec vitest run test/master-manage-rights.test.ts test/candidate-profile.test.ts`.
      Expected: fail (no right for `prb_app`; the name `0031_master_manage` is not applied).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-57`.
- [ ] **Step 4: Write the migration.**
- [ ] **Step 5: Run.** `pnpm turbo run build --filter=@prb/db`, then
      `pnpm --filter @prb/db exec vitest run`, `pnpm --filter @prb/audit exec vitest run`,
      `pnpm --filter @prb/summary exec vitest run test/rebuild.test.ts`,
      `pnpm --filter @prb/test-world exec vitest run`,
      `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts test/masters-loader-login.test.ts`
      (TC-R1-12-19 (a) and TC-R1-107-58 must stay green: this proves P2), and
      `pnpm --filter @prb/repo-tests exec vitest run src/profile-areas-migrations.test.ts src/edit-source.test.ts src/profile-migration.test.ts`.
- [ ] **Step 6: Commit.** `feat(db): column rights of prb_app on the master tables (0031)`.

---

## Task 3: Permissions and error codes

**Depends on:** none. **Parallel:** Tasks 1, 2.

**Files:**

- Modify: `packages/staff/src/catalogue.ts`, `packages/http/src/error.filter.ts`
- Test: `packages/staff/test/catalogue.unit.test.ts`, `packages/http/test/http.test.ts`

**Interfaces:**

```ts
// packages/staff/src/catalogue.ts, in PERMISSIONS
// R1-107: the read of the master data (the 5 area lists) and the export. Built-in for prb_admin.
'master.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
// R1-107 (lead decision L1): each change of the master data. No grant can give it.
'master.manage': { scopes: ['all'], roles: ['super_admin'] },
// PRB_ADMIN_PERMISSIONS: add 'master.read' at the end. Do not add 'master.manage'.
```

`HttpErrorCode` (closed union in `error.filter.ts`) gets: `master_not_found`, `master_duplicate`,
`master_changed`, `master_in_use`, `master_wb_required`, `master_code_invalid`,
`master_name_invalid`, `master_parent_unknown`, `master_commissionerate_unknown`,
`master_commissionerate_inactive`, `masters_busy`. Add `masters_busy` also to `KEPT_503`: if not, the
filter changes a 503 to 500 `internal_error`. Do not add a code that is already there (`no_change`,
`reason_required`, `reason_too_long`). The filter still drops extra body keys: a 409 has no counts.

- [ ] **Step 1: Write the failing tests.**
  - `catalogue.unit.test.ts`: `it('TC-R1-107-05 master.read and master.manage ...')`. Assert:
    `PERMISSIONS['master.read']` equals `{ scopes: ['all'], roles: ['super_admin', 'prb_admin'] }`;
    `PERMISSIONS['master.manage']` equals `{ scopes: ['all'], roles: ['super_admin'] }`;
    `PRB_ADMIN_PERMISSIONS` has `master.read` and not `master.manage`; `allows` is true for
    `super_admin` (both) and `prb_admin` (`master.read` only) with the target `{ kind: 'all' }`, and
    false for `prb_user` and `vle_operator`; `checkGrant` refuses a grant of each code to a
    `prb_user` (copy TC-R1-28-01 and TC-R1-68-10). Change the count `toHaveLength(20)` to 22 (24 when
    R1-105 is merged) and the 3 exact copies of `PRB_ADMIN_PERMISSIONS`.
  - `http.test.ts`: add the list of the R1-107 codes in the pattern of the other item lists of the
    file (name the test `TC-R1-107-05 (codes) ...`): each code keeps its status and its code text in
    the answer, and an extra body key is dropped. `masters_busy` with 503 keeps its status and its
    code and writes no error log line.
- [ ] **Step 2: Run them.** `pnpm --filter @prb/staff exec vitest run` and
      `pnpm --filter @prb/http exec vitest run`. Expected: fail (the codes do not exist; typecheck
      errors count as the failure).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-05`.
- [ ] **Step 4: Write the code.** 2 commits, because `catalogue.ts` is a shared file:
      `feat(staff): permissions master.read and master.manage`, `feat(http): error codes of the master data`.
- [ ] **Step 5: Run** the 2 packages again. Expected: pass.

---

## Task 4: Console functions of `@prb/profile`

**Depends on:** Tasks 1, 2. **Parallel:** Task 7.

**Files:**

- Create: `packages/profile/src/masters/lists.ts`, `browse.ts`, `manage.ts`, `export.ts`
- Modify: `packages/profile/src/index.ts`
- Test (new): `packages/profile/test/masters-browse.test.ts`, `masters-manage.test.ts`,
  `masters-export.test.ts`, `masters-console-loader.test.ts`; extend
  `packages/profile/test/masters-world.ts` only with helpers (for example `asApp(fn)`: a
  `withAuditContext` transaction of `appDb` with a test actor)

**Interfaces:**

```ts
// lists.ts
export const MASTER_LISTS = [
  'states',
  'commissionerates',
  'districts',
  'subdivisions',
  'police-stations',
] as const;
export type MasterList = (typeof MASTER_LISTS)[number];
export function isMasterList(value: string): value is MasterList;
export function tableOfList(list: MasterList): MasterTable;
export function parentListOf(list: MasterList): MasterList | null; // subdivisions -> districts, police-stations -> subdivisions
export const MASTER_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
export interface MasterRef {
  code: string;
  nameEn: string;
}
export interface MasterRow {
  /* see "Names that the tasks share" */
}

// browse.ts (db: prb_central as prb_app; no lock)
export interface MasterListQuery {
  q: string | null; // NFC, 1 to 100 code points, or null
  parent: string | null; // only for subdivisions and police-stations
  active: boolean | null;
  after: string | null; // the last code of the page before
  limit: number; // 1 to 100
}
export interface MasterPage {
  items: MasterRow[];
  total: number;
  more: boolean;
}
export function listMasterRows(
  db: Kysely<unknown> | Transaction<unknown>,
  list: MasterList,
  query: MasterListQuery,
): Promise<MasterPage>;
export interface MasterCount {
  total: number;
  active: number;
}
export interface MasterDetail {
  row: MasterRow;
  parentInactive: boolean;
  profiles: number | null;
  residents: number | null;
  subdivisions: MasterCount | null;
  policeStations: MasterCount | null;
  inactiveBlock: 'master_wb_required' | 'master_in_use' | null;
}
// undefined: no row with the code. trx: 1 repeatable read transaction of the caller.
export function readMasterDetail(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
): Promise<MasterDetail | undefined>;

// manage.ts (trx: a transaction of prb_app with the actor context, read committed)
export type MasterChangeErrorCode =
  | 'master_not_found'
  | 'master_duplicate'
  | 'master_changed'
  | 'no_change'
  | 'master_in_use'
  | 'master_wb_required'
  | 'master_code_invalid'
  | 'master_name_invalid'
  | 'master_parent_unknown'
  | 'master_commissionerate_unknown'
  | 'master_commissionerate_inactive'
  | 'masters_busy';
export class MasterChangeError extends Error {
  readonly code: MasterChangeErrorCode;
} // message = code, no cause
export class MasterStateRefused extends Error {} // the self-check of P4 failed; message = the loader code, never master_wb_required
export interface MasterChange {
  before: MasterRow | null;
  after: MasterRow;
}
export function addMasterRow(
  trx: Transaction<unknown>,
  list: MasterList,
  input: {
    code: string;
    parent: string | null;
    commissionerate: string | null;
    nameEn: string;
    nameBn: string;
  },
): Promise<MasterChange>;
export function renameMasterRow(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
  input: { nameEn: string; nameBn: string; version: string },
): Promise<MasterChange>;
export function setMasterActive(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
  input: { active: boolean; version: string },
): Promise<MasterChange>;
export function setPoliceStationUnit(
  trx: Transaction<unknown>,
  code: string,
  input: { commissionerate: string | null; version: string },
): Promise<MasterChange>;

// export.ts
// The file of the loader, made from readMasterTables(trx). When parseMastersFile refuses
// the text: MasterChangeError('master_wb_required') for that loader code, else MasterStateRefused.
export function exportMastersText(trx: Transaction<unknown>): Promise<string>;
```

Rules of the list (`listMasterRows`):

- 2 fixed statements for each table (the page and the count), in a `switch`. Each optional filter
  is a parameter: `(${q}::text is null or strpos(lower(code), lower(${q})) > 0 or strpos(lower(name_en), lower(${q})) > 0 or strpos(lower(name_bn), lower(${q})) > 0)`,
  `(${active}::boolean is null or active = ${active})`, `(${parent}::text is null or <parent column> = ${parent})`,
  `(${after}::text is null or code > ${after} collate "C")`. Order: `code collate "C"`. Fetch
  `limit + 1` rows; `more` is true when the extra row is there.
- `total` uses the same filters with no `after`.
- The version column: `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.
- A subdivision row joins its district. A police station row joins its subdivision, the district of
  that subdivision and (left join) its commissionerate, for the names of P20.

Rules of the detail (`readMasterDetail`):

- `parentInactive`: for a subdivision, its district is not active; for a police station, its
  subdivision or the district of that subdivision is not active; else false.
- `profiles`: 1 `count(*)` on `candidate_profile` with `or` over the columns (never a sum: 1 profile
  can name a code 2 times). State: `perm_state_code`, `comm_state_code`, `residence_state_code`.
  District, subdivision, police station: the `perm_*` and `comm_*` column of that level (for example
  `perm_subdivision_code` and `comm_subdivision_code`, 0008). Commissionerate: `null`.
- `residents`, for a state only: 1 `count(*)` with
  `coalesce(residence_state_code, perm_state_code) = ${code}`. A profile from before 0030 has a null
  residence state, and the API reads the state of its permanent address as the locked state. A
  profile with only a communication address in the state is in `profiles` and not in `residents`.
- `subdivisions` and `policeStations`: district: its subdivisions and the police stations below
  them; subdivision: its police stations; commissionerate: the police stations that name it; else
  `null`.
- `inactiveBlock`: `master_wb_required` for the active row `IN-WB`; `master_in_use` for an active
  commissionerate that 1 or more police stations (active or not) name; else `null`.
- The function reads only counts from `candidate_profile`. It never returns or logs a row of it.

Rules of each change function, in this order:

1. Pure checks before a statement: the code pattern (`masterCodePatternOf`, add only;
   `master_code_invalid`); the names (`masterNameOf`; `master_name_invalid`). Store the NFC text. Add only: a `parent` that does not match the code
   pattern gives `master_parent_unknown`, and a `commissionerate` that does not match it gives
   `master_commissionerate_unknown` (add and set unit). Such a value never goes to the database (it
   can have U+0000).
2. `select pg_catalog.set_config('lock_timeout', '5s', true)`, then `lockMastersExclusive(trx)`: it is
   the first lock of the transaction (P18). The caller made no statement before the function, apart
   from the actor settings. SQLSTATE `55P03` of the lock statement: `masters_busy`.
3. Read the row with its version.
   - add: a row with the code is there (active or not): `master_duplicate`. A list with a parent:
     the parent is not given, is empty or has no row: `master_parent_unknown` (an inactive parent is
     accepted, P17). A list with no parent and `parent !== null`: throw a `TypeError` (the API gives
     400 before the call). A police station with a commissionerate: `commissionerateFaultOf`.
     `active` is `true`.
   - other changes: no row: `master_not_found`. `input.version !== row.version`: `master_changed`.
     The new values equal the present values (names after NFC): `no_change`.
   - `setMasterActive` to `false`: `breaksWestBengalRule(code, false)` for the list `states`:
     `master_wb_required`; a commissionerate that a police station names (active or not):
     `master_in_use`.
   - `setPoliceStationUnit`: `commissionerateFaultOf` for a value that is not null (also for an
     inactive police station).
4. Write with `insertMasterRow` or `updateMasterRow` of Task 1. An update gives the full row (the
   present values and the changed ones), so no other column changes.
5. The self-check of P4: `exportMastersText(trx)`. Its error goes out with no change. Thus on empty
   tables only the add of `IN-WB` is good; an add of a district gives `master_wb_required`.
6. Read the row again and return `{ before, after }`.

Traps:

- `now()` is the start of the transaction, before the wait for the lock. So the new `updated_at`
  can be earlier than the old one. The check is for equality only.
- The limit of 5 seconds stays for the rest of the transaction (for example the insert of an audit
  row). The API maps each `55P03` of the transaction to the same 503 (Task 6).
- Do not use `for update`. The exclusive advisory lock is the only lock that the function waits for.
- The functions never start a transaction and never write `audit_event`: the caller does (P5).

Rules of the export (`exportMastersText`):

- The keys: `states`, `commissionerates`, `districts`, `subdivisions`, `policeStations`. The key
  order of a row: `code`, the parent key (`districtCode` or `subdivisionCode`),
  `commissionerateCode` (the key is absent when the value is null), `nameEn`, `nameBn`, `active`.
- Rows in the order of `readMasterTables` (`code collate "C"`). `JSON.stringify(value, null, 2)`
  plus 1 final newline. Non-ASCII characters stay as they are. No other key (`strictObject`).

- [ ] **Step 1: Write the failing tests.** The owned test cases:
  - `masters-console-loader.test.ts`:
    - `TC-R1-107-52`: with M0: `exportMastersText`, then `w.load(text)` (the command
      `masters load`): `inserted` 0, `updated` 0, `unchanged` 21; `w.updatedAt()` is the same; no
      `audit_event` with `master.load`. Then, in an empty database, load `masters/v1.json`, export
      and load: `unchanged` 684.
    - `TC-R1-107-53`: M0, then with the change functions: 1 add in each list, a rename in Bengali,
      `TD2` inactive, `TP112` inactive, the commissionerate of `TP121` set to `17`. Export and load:
      nothing changes. Load the export into a second, empty database: all rows are inserted, and an
      export of that database has the same bytes.
    - `TC-R1-107-54`: (a) after an add of `TD3`, a load of M0 gives `master_row_missing` with the
      row `TD3` and no write. (b) On a new start state, after a rename of `TD2`, a load of M0 gives
      `updated` 1, the old name is back, and `audit_change` has the row.
    - `TC-R1-107-46`: (a) the loader holds the lock with a file that renames `TD2` (hold it with an
      open exclusive lock of a test connection, as `masters-loader.test.ts:437` does); a
      `renameMasterRow` with the old version waits (1 waiter on (7266, 1)), then throws
      `master_changed`; the name of the file stays. (b) An `addMasterRow` of `TD3` in an open
      transaction holds the lock; `w.load(m0)` waits, then gives `master_row_missing` with `TD3` and
      writes nothing.
  - `masters-export.test.ts`:
    - `TC-R1-107-56`: open a `repeatable read` transaction and read 1 row of `district` (this fixes
      the snapshot); add `TD3`, `TS31` and `TP311` with the change functions on another connection;
      then call `exportMastersText` in the first transaction: none of the 3 rows is there, and
      `parseMastersFile` accepts the text. A new export has all 3.
  - Tests for the other functions of this task. They are a narrower part of a test case that Task 5
    or Task 6 owns, so their names have the suffix `(store)`:
    `TC-R1-107-07 (store)` the 5 lists, the row fields and the byte order; `TC-R1-107-08 (store)`
    and `-09 (store)` the search values of the test case; `TC-R1-107-10 (store)`, `-11 (store)`,
    `-12 (store)` (P127: `after` and `more`); `TC-R1-107-29 (store)` (also `residents`) and `-30 (store)` the
    counts; `TC-R1-107-66 (store)` empty tables: the add of `TD3` and the export throw
    `master_wb_required`;
    `TC-R1-107-16 (store)`, `-19 (store)`, `-20 (store)`, `-22 (store)` the add errors;
    `TC-R1-107-25 (store)`, `-26 (store)`, `-27 (store)` no change and the version (set
    `updated_at` to `2026-12-23 10:00:00.123456+00` as the migration login);
    `TC-R1-107-33 (store)`, `-34 (store)`, `-37 (store)` the L4 rules;
    `TC-R1-107-41 (store)` 1 `audit_change` row for each write with the actor of the transaction.
    Assert the `MasterChangeError` code and "no write" in each error case.
- [ ] **Step 2: Run them.** `pnpm --filter @prb/profile exec vitest run test/masters-browse.test.ts test/masters-manage.test.ts test/masters-export.test.ts test/masters-console-loader.test.ts`.
      Expected: fail (the functions are not exported).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-46, TC-R1-107-52, TC-R1-107-53, TC-R1-107-54, TC-R1-107-56`.
- [ ] **Step 4: Write the code.** Export the new names from `src/index.ts`. Do not add them to the
      entry `./rules` (it is safe for the browser and has no database code).
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run --coverage` (80 % lines or more),
      and `pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts`.
- [ ] **Step 6: Commit.** `feat(profile): the console functions of the master data`.

---

## Task 5: API: the 3 read routes, and the drive versions of a code

**Depends on:** Tasks 3, 4. **Parallel:** Task 7. Task 6 comes after it (same files).

**Files:**

- Create: `packages/drive-config/src/area-use.ts`; `apps/api/src/master-data/master-data.module.ts`,
  `master-data.controller.ts`, `master-data.dto.ts`, `master-data.service.ts`, `cursor.ts`,
  `errors.ts`
- Modify: `packages/drive-config/src/read.ts` (1 more export), `apps/api/src/groups.ts`
  (`GROUP_MODULES.admin`)
- Test (change on purpose): `packages/repo-tests/src/profile-boundaries.test.ts` (P8),
  `packages/repo-tests/src/drives-boundaries.test.ts` (the export list of
  `/read`: `main` has 3; plus `listVersionsOfArea`; plus `listPublicDrives` if R1-97 is merged; change
  the 2 lists and the title "the 3 read functions"), `apps/api/test/staff-routes.test.ts`
  (`ADMIN_ROUTES`, `protectedCalls()`, `spies`) for the 3 GET routes
- Test (new): `packages/drive-config/test/area-use.test.ts`; `apps/api/test/master-data-world.ts`,
  `master-data-access.test.ts`, `master-data-lists.test.ts`, `master-data-use.test.ts`,
  `master-data-export.test.ts`, `master-data-cursor.unit.test.ts`

**Interfaces:**

```ts
// packages/drive-config/src/area-use.ts, exported from ./read
export interface AreaVersionUse {
  driveCode: string;
  version: number;
  state: string;
}
// The recorded versions whose rules.profileAreas name the code, ordered by drive code and
// version. state: the state of drive_config_publish, or 'recorded' when there is no row.
// db: prb_central as prb_app.
export function listVersionsOfArea(
  db: QueryExecutorProvider,
  kind: 'district' | 'subdivision',
  code: string,
): Promise<AreaVersionUse[]>;
```

SQL rule: 2 fixed statements (1 for each kind). The path is
`v.content::jsonb -> 'rules' -> 'profileAreas'`; use it only when `jsonb_typeof(...) = 'array'`;
test the code with `jsonb_array_elements(...) -> 'districts' ? ${code}` (or `'subdivisions'`). Join
`drive_config_publish` as `listVersions` does (`packages/drive-config/src/publish/store.ts`). Other
text of the content never counts (v3 of TC-R1-107-31).

```ts
// apps/api/src/master-data/master-data.controller.ts
@Controller('admin/v1/master-data')
export class MasterDataController {
  @RequirePermission('master.read', { kind: 'all' }) @Get('export')
  export(@Req() req: Request, @Res() res: Response): Promise<void>;
  @RequirePermission('master.read', { kind: 'all' }) @Get(':list')
  list(@Param('list', MasterListPipe) list: MasterList, @Query() query: MasterListQueryDto, @Req() req: Request): Promise<MasterPageAnswer>;
  @RequirePermission('master.read', { kind: 'all' }) @Get(':list/:code')
  get(@Param('list', MasterListPipe) list: MasterList, @Param('code') code: string, @Req() req: Request): Promise<MasterDetailAnswer>;
}
// master-data.dto.ts
export class MasterListQueryDto { q?: string; parent?: string; active?: string; limit?: string; cursor?: string }
// cursor.ts
export function cursorOf(list: MasterList, filter: MasterFilter, lastCode: string): string;
export function readCursor(list: MasterList, filter: MasterFilter, cursor: string): string | undefined; // the last code
// errors.ts
export function masterNotFound(): CodedHttpException; // 404 master_not_found
export function httpErrorOf(error: MasterChangeError): CodedHttpException; // the status table of this plan
```

Rules:

- Declare `export` before `:list` in the controller, so the path `export` is not a list.
- `MasterListPipe`: a value that is not in `MASTER_LISTS` gives 404 `master_not_found`
  (`candidate_profile`, `police_station`, `States`). A `:code` that does not match the pattern of
  the list gives 404, with no database call (`districts/td1`).
- The query: `q` 0 to 100 code points after NFC (an empty `q` is no filter; 101 gives 400); `parent`
  matches `MASTER_CODE_PATTERN`, and a list with no parent gives 400; `active` is `true` or `false`;
  `limit` matches `/^([1-9][0-9]?|100)$/`, default 50; `cursor` matches the cursor pattern. A value
  that comes 2 times and an unknown key give 400 (the global `ValidationPipe`).
- `q` with U+0000 (`%00`) gives 400 (P19).
- A cursor with a bad hash, or of another list or filter, gives 400. The hash is not a secret, so
  `readCursor` also checks the last code with the code pattern of the list.
- The list: 1 `withAudit` read event `master.list_read`; `newValue` is the list, the filters
  (`q`, `parent`, `active`), the limit, `returned` and `total`. Empty tables give 200 with 0 items. A 400 or a 404 makes no audit row.
- The detail: 1 `withAudit` with `isolationLevel: 'repeatable read'`, action `master.read`, object
  `master` `<list>/<code>`. In it: `readMasterDetail`, and for a district or a subdivision
  `listVersionsOfArea` from `@prb/drive-config/read`. No row: 404.
- The export: `withAudit` with `repeatable read`, action `master.export`; the refusal
  `master_wb_required` gives 409 with no audit event and no error log line; `newValue` is the number
  of rows of each list and the SHA-256 of the text. After the commit, send the bytes with:
  `Content-Type: application/json; charset=utf-8`,
  `Content-Disposition: attachment; filename="masters-<YYYYMMDD>T<HHMMSS>Z.json"` (the clock is
  `runtime.now()`), `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`. Do not use
  `apps/api/src/common/csv.ts`.
- Errors: copy `guarded` of `duplicate.service.ts`: an `HttpException` passes; each other error
  gives 1 log line `master_data_admin_error` with `errorFields(error)` and 500. A log line never has
  a row of a candidate.
- **Source trap (Tasks 5 and 6).** `apps/api/src` must not have the lower-case text `bengali`, the
  text `hill_area` or the codes of `FORBIDDEN` in
  `packages/repo-tests/src/profile-areas-source.test.ts`, also not in a comment. Write "Bengali" or
  `nameBn`.
- No file of `apps/api/src/master-data/` has SQL, the text `drive_config_version`, or an import of
  `@prb/drive-config` other than `/read`.
- `profile-boundaries.test.ts`: TC-R1-12-102 skips only the folder `apps/api/src/master-data/`; add
  a check in the same test that no file out of this folder imports from it, apart from `groups.ts`.
  Add the folder to `DIRS` (TC-R1-12-12).

- [ ] **Step 1: Write the failing tests.**
  - `master-data-world.ts` (the world of Tasks 5 and 6) uses `useHoldWorld()` of `hold-world.ts` as the
    base. It has the masters M0, the staff accounts with their login, the candidate app, the file
    store and the open drives. Do not use `useDuplicateWorld()`: its only drive is `kpsi26`, and
    `seedVersion` and `testDrive` throw in it ("the drive list world did not start").
    `HoldStaffName` has no SA2: seed it with `seedStaffAccount` and `SEEDS.SA2` of `staff-world.ts`.
    The world adds the profiles C1 to C4 (the candidate routes; `ADDR1` is `TD1`, `TP111`), P127 and
    the drive of the area rules.
  - The drive of the area rules is `t_efr_2024` (`EFR`) in the API tests, the name that the helpers
    of `area-world.ts` use, in place of `efr_test`. v1: `efrDrive(w, edit)`, where `edit` sets
    `rules.profileAreas` to
    `[{ field: 'hill_area', districts: ['TD2'], subdivisions: ['TS11', 'TS12'] }]`. v2: `seedVersion`
    of `drive-list-world.ts` with `version: 2`, `publish: false`, `efrEdit` and
    `[{ field: 'hill_area', districts: [], subdivisions: ['TS11'] }]` (the 3 keys of an entry are
    necessary, `packages/rules/src/schema.ts`). v3: `publish: false`, no `profileAreas`, and a label
    with the text `TS11`. `efrEdit` sets the rules version to `.v1`: the edit of v2 and v3 must set it
    to `.v2` and `.v3`.
  - Helpers for each test: TC-R1-107-31 and -32 use the drive above; TC-R1-107-50 and -51 use the
    accounts and the submit of `hold-world.ts` (`account`, `s`), or `draftD4` and `submit` of
    `submit-world.ts`.
  - `master-data-access.test.ts`: `TC-R1-107-01`: SA1 and PA1 get 200 on the 3 GET routes; PU1 and
    VO1 get 403; the 403 body has no row and no permission name; there is no `master.*` audit
    event. Add the marker check through `StaffRouteCheck` as `hold-access.test.ts`.
  - `master-data-lists.test.ts`: `TC-R1-107-07` (4, 2, 3, 5 and 7 items, the same `total`, the
    fields, the code and the English name of each parent, the inactive rows, byte order, `nextCursor`
    null); `TC-R1-107-08` (`asansol`,
    `ASANSOL (n`, `tp12`, `কোতোয়ালি`, the same word in NFD, `zzz`); `TC-R1-107-09` (`%`, `_`, `\`,
    `' or 1=1 --`, `zz;drop`: 200 and 0 items; the 5 tables are the same); `TC-R1-107-10`;
    `TC-R1-107-11`; `TC-R1-107-12` (50, 50, 27; `total` 127 on each page); `TC-R1-107-13` (each
    boundary of the test case, also `q=%00` and `q=a%00b`: 400).
  - `master-data-cursor.unit.test.ts`: `TC-R1-107-13 (cursor)` a changed cursor and a cursor of
    another filter give undefined.
  - `master-data-use.test.ts`: `TC-R1-107-29` (profiles 3, 1, 1, 2, 2, 2, 1, 1, 0; residents
    2, 1, 1 for the 3 states and `null` for each other row; C2 has a null `residence_state_code`, set
    as the superuser; the answers, the
    recorded log lines and the audit events have no account ID, name, mobile number, e-mail or
    address of C1 to C4); `TC-R1-107-30` (`TD1`: 3 and 2, 5 and 4; `TS11`: 3 and 2; `TP111`: null;
    `17`: 2; `19`: 0); `TC-R1-107-31` (`TS11`: v1 `published` and v2 `recorded`; `TS12`: v1; `TD2`:
    v1; `TD1`: `[]`; `TP111`: `null`; v3 is never there); `TC-R1-107-43` (1 event each for a list
    with `q=nadia`, a detail and the export; no event for a 400).
  - `packages/drive-config/test/area-use.test.ts`: `TC-R1-107-31 (store)` the same versions with
    `listVersionsOfArea`.
  - `master-data-export.test.ts`: `TC-R1-107-55` (200, the 4 headers, a `.json` file name, the
    Bengali names are readable text and not `\u` escapes, 2 calls give the same bytes).
  - `staff-routes.test.ts`, the 2 boundary tests: the changes above.

- [ ] **Step 2: Run them.** `pnpm turbo run build --filter=api...`, then
      `pnpm --filter api exec vitest run test/master-data-access.test.ts test/master-data-lists.test.ts test/master-data-use.test.ts test/master-data-export.test.ts`
      and `pnpm --filter @prb/drive-config exec vitest run test/area-use.test.ts`. Expected: fail
      (404 for each route; no export `listVersionsOfArea`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-01, TC-R1-107-07 to TC-R1-107-13, TC-R1-107-29 to TC-R1-107-31, TC-R1-107-43, TC-R1-107-55`.
- [ ] **Step 4: Write the code.** First `area-use.ts`, its export in `read.ts` and the change of
      `drives-boundaries.test.ts` in 1 small commit of their own
      (`feat(drive-config): the versions that name an area code`), because R1-97 changes the same 2
      files. Then the API module
      (`feat(api): the read routes of the master data`).
- [ ] **Step 5: Run.** The API tests above, `pnpm --filter api exec vitest run test/staff-routes.test.ts test/profile-commissionerate.test.ts test/masters-routes.test.ts`,
      and `pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts src/drives-boundaries.test.ts src/profile-areas-source.test.ts`.
      Expected: pass.

---

## Task 6: API: the 4 change routes

**Depends on:** Task 5. **Parallel:** Task 7.

**Files:**

- Create: `apps/api/src/master-data/master-data-change.service.ts`
- Modify: `apps/api/src/master-data/master-data.controller.ts`, `master-data.dto.ts`,
  `master-data.module.ts`
- Test (change): `apps/api/test/staff-routes.test.ts` (the 4 POST routes), and
  `apps/api/test/master-data-world.ts`
- Test (new): `apps/api/test/master-data-guard.test.ts`, `master-data-add.test.ts`,
  `master-data-rename.test.ts`, `master-data-active.test.ts`, `master-data-unit.test.ts`,
  `master-data-audit.test.ts`, `master-data-locks.test.ts`, `master-data-address.test.ts`,
  `master-data-empty.test.ts`

**Interfaces:**

```ts
// master-data.controller.ts (each with @RequirePermission('master.manage', { kind: 'all' }))
@Post(':list')                                   // 201
add(@Param('list', MasterListPipe) list: MasterList, @Body() body: AddMasterDto, @Req() req: Request): Promise<MasterChangeAnswer>;
@Post(':list/:code/names') @HttpCode(200)
rename(list, code, @Body() body: RenameMasterDto, req): Promise<MasterChangeAnswer>;
@Post(':list/:code/active') @HttpCode(200)
setActive(list, code, @Body() body: ActiveMasterDto, req): Promise<MasterChangeAnswer>;
@Post('police-stations/:code/unit') @HttpCode(200)
setUnit(code, @Body() body: UnitMasterDto, req): Promise<MasterChangeAnswer>;

// master-data.dto.ts (class-validator; an unknown key gives 400)
class AddMasterDto { code: string; parent?: string | null; commissionerate?: string | null;
  nameEn: string; nameBn: string; reason?: string | null }
class RenameMasterDto { nameEn: string; nameBn: string; version: string; reason?: string | null }
class ActiveMasterDto { active: boolean; version: string; reason?: string | null }
class UnitMasterDto { commissionerate: string | null; version: string; reason?: string | null }
```

DTO rules: `code` is any string (an empty or a bad code is 422 `master_code_invalid`, not 400). The
names are strings of 0 to 400 UTF-16 units (the name rule gives 422). `version` matches
`MASTER_VERSION_PATTERN` (the version `x` gives 400). `active` is `@IsBoolean()` (the text `"false"`
gives 400). `commissionerate` of the unit body is a necessary key: a string or `null`. The reason is
optional in the DTO with `@Matches(/^[\s\S]{0,4000}$/u)`, as `duplicate.dto.ts`. `nameEn`, `nameBn` and
`reason` also have `@NotContains('\u0000')` (400, P19). A `code`, a `parent` or a `commissionerate` with
U+0000 does not match the code pattern, so it gives its 422.

The flow of each change in `MasterDataChangeService`:

1. `checkReason(body.reason)` (`apps/api/src/duplicate/reason.ts`): 422 `reason_required` or
   `reason_too_long` (1000 code points).
2. Add only: a list with no parent and a `parent` key that is not null gives 400; a list that is not
   `police-stations` and a `commissionerate` key that is not null gives 400. The code of the path of
   the other routes that does not match the pattern of the list gives 404.
3. `withAuditContext(runtime.db, context, fn, { isolationLevel: 'read committed' })`, where
   `context = call.auditOf({ action, objectType: 'master', objectId: '<list>/<code>', reason, reasonRequired: true })`.
   The reason is in the actor settings, so each `audit_change` row has it. Copy the use of
   `withAuditContext` and `addAuditEvent` in the hold code of R1-68.
4. In `fn`: call the change function of Task 4 (it takes the lock before each read and write), then
   `addAuditEvent(trx, { ...context, oldValue, newValue })`.
   - `master.add`: `oldValue` null; `newValue` `{ list, code, parent, commissionerate, nameEn, nameBn, active }`.
   - `master.rename`: old and new `{ nameEn, nameBn }`.
   - `master.set_active`: old and new `{ active }`.
   - `master.set_unit`: old and new `{ commissionerate }`.
     The values come from `MasterChange.before` and `.after`: plain JSON, no `Date`. `parent` and
     `commissionerate` are the codes, not the `MasterRef` objects.
5. `MasterChangeError` gives the status of the table in "Names that the tasks share"
   (`httpErrorOf`). SQLSTATE `55P03` of the transaction gives 503 `masters_busy` and 1 `logger.warn` line
   `master_data_busy` with the action and the request ID. `MasterStateRefused` and each other error give 500 `internal_error` and 1 log
   line `master_data_admin_error`.
6. After the commit: 1 `logger.info` with the action, the list, the code and the request ID. Never
   the reason text and never a name.

Traps:

- `POST subdivisions/TS11/unit` has no route: the answer is the 404 of the framework.
- The candidate routes do not change. `apps/api/src/masters` and `apps/api/src/profile` must not
  import from `apps/api/src/master-data`.
- A repeated request has no Idempotency-Key: the second call gives 409 from the state check
  (`master_duplicate` or `master_changed`).
- The module is only in `GROUP_MODULES.admin`. The candidate group gives 404 for each path.

- [ ] **Step 1: Write the failing tests** (each test name starts with its ID).
  - `master-data-guard.test.ts`: `TC-R1-107-02` (SA1: 201 for the add, 200 for the others; PA1, PU1,
    VO1: 403 and no write); `TC-R1-107-03` (the 7 routes with no cookie, an unknown token, an ended
    session and a candidate session: 401; the candidate group: 404); `TC-R1-107-04` (no `Origin`:
    403; `Origin: https://evil.example`: 403; `application/x-www-form-urlencoded`: 415; no row
    `TD3`); `TC-R1-107-06` (SA2 after the role change: 403, no write); `TC-R1-107-14` (GET and POST
    with the lists `candidate_profile`, `police_station`, `States`; GET `districts/ZZ9` and
    `districts/td1`: 404 with the
    body code `master_not_found`, no table name and no SQL in the answer, no write).
  - `master-data-add.test.ts`: `TC-R1-107-15`, `-16`, `-18` (`name_bn` is U+0995 U+09CB; `name_en`
    keeps its 2 spaces), `-19`, `-20`, `-21` (the candidate list of police stations does not show
    `TP912`; the detail has `parentInactive: true`), `-22`.
  - `master-data-rename.test.ts`: `TC-R1-107-23` (only the 2 names and `updated_at` change; the
    candidate route of the districts gives the new names), `-24` (also U+0000 in each name: 400), `-25`, `-26`, `-27`.
  - `master-data-active.test.ts`: `TC-R1-107-28`, `-32` (the content and the hash of v1 and v2 are
    the same, both load with `readConfigVersion`, and `hill_area` of C1 with v1 is still `true`),
    `-33`, `-34`, `-35`.
  - `master-data-unit.test.ts`: `TC-R1-107-36`, `-37`, `-38` (the candidate lists and the profile
    view have no key and no name of the commissionerate).
  - `master-data-audit.test.ts`: `TC-R1-107-39` (each of the 4 routes: no reason, empty, only
    spaces: 422 `reason_required`; 1001 code points: 422 `reason_too_long`; a reason with U+0000: 400; 1000 code points in
    Bengali: 201 or 200); `TC-R1-107-40` (1 `audit_event` for each route: action, role
    `super_admin`, the ID of SA1, object `master` `<list>/<code>`, old value, new value, reason,
    time, IP address, device, request ID; this is the test of the gate "Audit"); `TC-R1-107-41`
    (1 `audit_change` row for each change with the full old and new row, the actor and the reason;
    a rename with SQL as the migration login is there too, with the database user);
    `TC-R1-107-42` (the log has the action, the code and the request ID and not `REASON-MARK-7`;
    with `withBlockedAudit`: 500 `internal_error`, no table name and no SQL, no write).
  - `master-data-locks.test.ts`: `TC-R1-107-44` (another connection holds (7266, 1) shared; each
    POST waits: count the waiters with `apps/api/test/profile-locks.ts`; no row lock of the 5 tables
    in `pg_locks`; a GET of a list and of a detail does not wait; after the end each call is
    complete; end the other transaction before the 5 seconds are over. Then the lock stays for more
    than 5 seconds: 1 POST gives 503 `masters_busy`, no write, no event, and no waiter stays); `TC-R1-107-45` (a) and (b) (hold the change open with a change function of Task 4 in
    a test transaction); `TC-R1-107-47` (2 renames: 200 and 409 `master_changed`; 2 adds: 201 and
    409 `master_duplicate`; no 500; 1 event for each pair); `TC-R1-107-48` (exactly 1 call is 200;
    the other is 409 `master_in_use` or 422 `master_commissionerate_inactive`; no police station
    names an inactive commissionerate).
  - `master-data-address.test.ts`: `TC-R1-107-49` (the rows of `candidate_profile` are the same and
    have no new `audit_change` row; the view of C1 has the new name; `address` is not in the
    complete sections); `TC-R1-107-50` (draft save good; submit 409 `profile_incomplete`; address
    save with `TP111` 422 `master_inactive`; with `TP121` 200; the last submit does not give
    `profile_incomplete`); `TC-R1-107-51` (after the submit, rename `TP111`; then `TS11` inactive and
    active: the row of the application with the stored `profile_snapshot`, and the view of the
    submitted application, keep the old names and the same state; after the last change `address` is
    complete again for C2. The PDF job reads its names from the same stored snapshot,
    `packages/documents/src/jobs/pdf-job.ts`).
  - `master-data-empty.test.ts`: `TC-R1-107-66` (the 5 tables are empty: remove the profiles, then
    the rows as the superuser; list 200 with 0 items; export 409; add `TD3` 409; add `IN-WB` 201; then
    the export is 200).
- [ ] **Step 2: Run them.** `pnpm --filter api exec vitest run test/master-data-guard.test.ts test/master-data-add.test.ts test/master-data-rename.test.ts test/master-data-active.test.ts test/master-data-unit.test.ts test/master-data-audit.test.ts test/master-data-locks.test.ts test/master-data-address.test.ts test/master-data-empty.test.ts`.
      Expected: fail (404 for each POST route). See "TDD notes" for the parts that are green at once.
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-02 to TC-R1-107-04, TC-R1-107-06, TC-R1-107-14 to TC-R1-107-16, TC-R1-107-18 to TC-R1-107-28, TC-R1-107-32 to TC-R1-107-42, TC-R1-107-44, TC-R1-107-45, TC-R1-107-47 to TC-R1-107-51, TC-R1-107-66`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** The tests above, then
      `pnpm --filter api exec vitest run test/staff-routes.test.ts test/profile-commissionerate.test.ts test/profile-address.test.ts`,
      then `pnpm --filter api exec vitest run --coverage` (80 % lines or more) and the 3 repo tests
      of Task 5.
- [ ] **Step 6: Commit.** `feat(api): the change routes of the master data`.

---

## Task 7: Console: menu, view functions, API client, routes

**Depends on:** Task 3. **Parallel:** Tasks 2, 4, 5, 6.

**Files:**

- Modify: `packages/ui/src/console/text.ts`, `apps/console/lib/navigation.ts`,
  `apps/console/lib/admin-api.server.ts`, `apps/console/lib/form-token.server.ts`,
  `apps/console/lib/messages.ts`
- Create: `apps/console/lib/master-view.ts`; `apps/console/app/master-data/page.tsx` (the first,
  small form of the page: the header and the 5 links; `navigation.test.ts` needs the file),
  `apps/console/app/master-data/export/route.ts`, `app/master-data/[list]/act/route.ts`,
  `app/master-data/[list]/[code]/act/route.ts`
- Test (change): `packages/ui/test/console.test.tsx`, `apps/ui-gallery/e2e/components.spec.ts`
  (`toHaveCount(10)` to 11), `apps/console/test/navigation.test.ts`,
  `apps/console/test/audit-view.test.ts`, `apps/console/test/form-token.test.ts`;
  `apps/console/e2e/admin/sign-in.spec.ts`, `drives-read.spec.ts`, `duplicates-pair.spec.ts` (the
  exact menu lists)
- Test (new): `apps/console/test/master-view.test.ts`, `master-api.test.ts`,
  `master-act-route.test.ts`, `master-export-route.test.ts`

**Interfaces:**

```ts
// packages/ui/src/console/text.ts: after 'templates', before 'staff'
{ key: 'masters', label: 'Master data', href: '/master-data' },
// apps/console/lib/navigation.ts: add 'masters' to BUILT_FUNCTIONS; FUNCTION_RULE.masters = 'master.read'

// apps/console/lib/master-view.ts (pure: no .server import, no fetch)
export const MASTER_LIST_KEYS = ['states', 'commissionerates', 'districts', 'subdivisions', 'police-stations'] as const;
export type MasterListKey = (typeof MASTER_LIST_KEYS)[number];
export interface MasterListMeta { key: MasterListKey; label: string; rowLabel: string;
  parent: MasterListKey | null; hasUnit: boolean; codePattern: RegExp }
export const MASTER_LIST_META: Record<MasterListKey, MasterListMeta>;
export function masterListOf(value: string): MasterListKey | undefined;
export interface MasterQuery { q: string; parent: string; active: '' | 'true' | 'false'; cursor: string }
// Strict: an unknown key, a repeated key or a bad value gives { ok: false }.
export function masterQuery(list: MasterListKey, params: Record<string, string | string[] | undefined>):
  { ok: true; query: MasterQuery } | { ok: false };
export function canChangeMasters(me: Me): boolean; // allows(me.role, grantsOf(me), 'master.manage', { kind: 'all' })
export type MasterAction = 'add' | 'names' | 'active' | 'unit';
export type MasterOutcome =
  | { kind: 'notice'; notice: 'added' | 'renamed' | 'inactive' | 'active' | 'unit' | 'changed' | 'no-change' | 'load-first' }
  | { kind: 'form-error'; field: string; error: string }
  | { kind: 'session-ended' } | { kind: 'no-access' } | { kind: 'not-found' } | { kind: 'failed'; status: 500 | 503 };
export function masterOutcome(action: MasterAction, answer: ActAnswer): MasterOutcome;
export function readMasterNotice(value: unknown): MasterOutcome & { kind: 'notice' } | undefined; // closed list
export function readMasterFormError(action: MasterAction, value: unknown): { field: string; error: string } | undefined;
// The values of the add form that the 303 carries (P16), parsed strictly.
export function addValuesOf(params: Record<string, string | string[] | undefined>): AddValues;

// apps/console/lib/admin-api.server.ts
export function getMasterRows(list: MasterListKey, query: MasterQuery, call: PageCall): Promise<Loaded<MasterPageAnswer> | { status: 'bad_request' }>;
// P15: 1 call with limit=100 (and active=true when it is given). null: there are more than 100 rows.
export function getMasterOptions(list: MasterListKey, filter: { active?: true }, call: PageCall):
  Promise<Loaded<MasterRow[] | null>>;
export function getMasterRow(list: MasterListKey, code: string, call: PageCall): Promise<Loaded<MasterDetailAnswer>>;
export function actMaster(target: { list: MasterListKey; code: string | null; action: MasterAction },
  body: Record<string, string | boolean | null>, call: ActCall): Promise<ActAnswer>;
export function openMasterExport(call: PageCall): Promise<...>; // as openAuditExport, for JSON

// apps/console/lib/form-token.server.ts
export function masterTokenOf(sessionToken: string, list: string, code: string | null, action: MasterAction): string;
export function masterTokenOk(sessionToken: string, list: string, code: string | null, action: MasterAction, token: string): boolean;
// createHmac('sha256', sessionToken).update(`master-act:${list}:${code ?? ''}:${action}`)
```

Rules:

- `masterOutcome`: 201 and 200 give the notice of the action; 409 `master_changed` gives the notice
  `changed` (a warning); 409 `no_change` gives `no-change`; 409 `master_duplicate` and each 422 give
  a form error at their field (`code`, `nameEn`/`nameBn`, `parent`, `unit`, `reason`); 409
  `master_in_use`, and `master_wb_required` of the action `active`, give a form error of the page "make
  inactive"; `master_wb_required` of each other action gives the notice `load-first`; 401 gives
  `session-ended`; 403 `no-access`; 404 `not-found`; a network error and 502, 503
  (also `masters_busy`), 504 give `failed` 503; each other status gives `failed` 500.
- The act routes, in this order: path (list and code patterns; bad gives plain 404) → cookie
  (`STAFF_COOKIE`, `TOKEN_PATTERN`) → `formData` → form token (`masterTokenOk`; bad gives plain 403)
  → pure validation (`reasonError` of `lib/drive-view.ts`, `REASON_MAX` 1000; the code pattern; the
  version pattern; names not empty) → 1 call of `actMaster` → `switch (outcome.kind)`. Each answer
  has `Cache-Control: no-store`. A notice and a form error are a 303. Copy
  `apps/console/app/holds/[drive]/[id]/act/route.ts` and, for more than 1 action in 1 route,
  `apps/console/app/duplicates/[id]/act/route.ts`.
- The proxy passes each request that is not GET or HEAD with no session check: the act route checks
  the cookie and the token itself.
- The private `post` of `admin-api.server.ts` has a body of strings only. Widen its type to
  `Record<string, string | boolean | null>` (the body goes through `JSON.stringify`). The API needs
  `active` as a boolean and a `commissionerate` that can be `null`.
- `openMasterExport` accepts only `application/json; charset=utf-8` and a file name that matches
  `/^masters-\d{8}T\d{6}Z\.json$/`. The export route is a GET with no query key; it sends the body
  with no change, with `nosniff` and `no-store`. Errors go back to `/master-data` with a notice
  (pattern: `apps/console/app/audit-log/export/route.ts`).
- The export route: 409 `master_wb_required` goes back to `/master-data` with the notice `load-first`.
- `masterQuery` refuses a `q` with U+0000, and the act routes refuse a name or a reason with it (plain
  400): no API call.
- Path parts are checked with a pattern before each call; a bad value makes no call.
- The text `fetch(` stays only in the 2 admin-api files. No `process.env`. Console texts are
  constants in `MASTER_TEXT` of `lib/messages.ts` (English only; no key in `en.json` or `bn.json`).
- The code patterns of `master-view.ts` are copies (the console does not import `@prb/profile` in
  app code). A unit test compares them with `STATE_CODE_PATTERN` and `MASTER_CODE_PATTERN` of
  `@prb/profile` (a devDependency).
- Leave `CONSOLE9` of `packages/ui/src/fixtures/sample.ts` as it is; splice the new label into
  `LABELS` of the test, as R1-68 did.
- The audit page needs no change: its filter `action` is free text (`apps/console/lib/audit-view.ts`).

- [ ] **Step 1: Write the failing tests.**
  - `master-act-route.test.ts` (mock `admin-api.server`, a real token): `TC-R1-107-63`: a POST with
    no form token, with the token of another row, of another action and of another session gives
    403; a bad code in the path gives 404; `actMaster` gets no call in each case. Add the good
    paths of each action with the suffix `(route)`: the 303 targets, the body that `actMaster` gets
    (`active` is a boolean, `commissionerate` can be `null`), and each outcome kind.
  - `master-view.test.ts`: `TC-R1-107-63 (view)` `masterQuery`, `masterOutcome`, `addValuesOf`,
    `canChangeMasters` (SA1 true; PA1, PU1 false), the pattern compare.
  - `master-api.test.ts`, `master-export-route.test.ts`, `form-token.test.ts`: the same suffix
    pattern (`TC-R1-107-63 (api)`, `(export)`, `(token)`). `master-api.test.ts` has `getMasterOptions`
    with 68 rows and `nextCursor` null (68 options, the query has `limit=100`), with `active: true` (the
    query has `active=true`), and with a `nextCursor` (`null`).
  - `navigation.test.ts`, `console.test.tsx`, `audit-view.test.ts`, `components.spec.ts` and the 3
    e2e files: the new key in each exact list (PA1 and SA1 see "Master data"; PU1 does not). The
    title "all 10 keys" becomes "all 11 keys".
- [ ] **Step 2: Run them.** `pnpm turbo run build --filter=@prb/ui --filter=@prb/staff`, then
      `pnpm --filter console exec vitest run test/master-act-route.test.ts test/master-view.test.ts test/master-api.test.ts test/master-export-route.test.ts test/navigation.test.ts test/form-token.test.ts`
      and `pnpm --filter @prb/ui exec vitest run test/console.test.tsx`. Expected: fail (no module
      `master-view`, no key `masters`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-63`.
- [ ] **Step 4: Write the code.** Separate commits for the shared files:
      `feat(ui): console function "Master data"`, `feat(console): navigation rule of the master data`,
      then `feat(console): view functions, API client and routes of the master data`.
- [ ] **Step 5: Run.** `pnpm --filter console exec vitest run --coverage` (80 % lines on
      `app/**/*.ts` and `lib/**/*.ts`), `pnpm --filter @prb/ui exec vitest run`, and
      `pnpm --filter console exec vitest run test/boundaries.test.ts test/ui-boundary.test.ts`.
      Expected: pass. The 3 e2e files and `components.spec.ts` run in Task 8, Step 5.

---

## Task 8: Console: pages, forms, end-to-end tests

**Depends on:** Tasks 6, 7. **Parallel:** none.

**Files:**

- Modify: `apps/console/app/master-data/page.tsx`; `packages/ui/src/form/TextField.tsx`
  and its test
- Create: `apps/console/app/master-data/[list]/page.tsx`, `[list]/new/page.tsx`,
  `[list]/[code]/page.tsx`, `[list]/[code]/not-found.tsx`, `[list]/[code]/active/page.tsx`;
  `apps/console/components/master-data/MasterFilterForm.tsx`, `MasterAddForm.tsx`,
  `MasterNamesForm.tsx`, `MasterUnitForm.tsx`, `MasterActiveForm.tsx`, `MasterUse.tsx`,
  `MasterNotice.tsx`, `MasterExportLink.tsx`
- Test (new): `apps/console/test/master-components.test.tsx`;
  `apps/console/e2e/admin/master-world.ts`, `master-access.spec.ts`, `master-flow.spec.ts`,
  `master-inactive.spec.ts`, `master-forms.spec.ts`

**Interfaces:** The pattern is the code of R1-26 and R1-68: `apps/console/app/duplicates/page.tsx`
(filters), `apps/console/app/holds/page.tsx`, `apps/console/app/holds/[drive]/[id]/page.tsx`,
`apps/console/components/holds/HoldDecisionForm.tsx`, `components/duplicates/QueueFilterForm.tsx`.

| Page                                | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/master-data`                      | `PageHeader` "Master data"; the 5 lists as links; `MasterExportLink` "Download the file of the loader (JSON)"; 1 sentence: "Export first, then change the file, then load." The page reads the state list 1 time (`q=IN-WB`, active). When it has no `IN-WB` row: a warning `Notice` "Load the masters file first." and no export link.                                                                                                                     |
| `/master-data/<list>`               | Filter form (GET, `action="/master-data/<list>#results"`): search text, parent (lists with a parent), status (All, Active, Inactive), Apply, Clear. Results section with `FocusHeading id="results"`, the count in `<p role="status">`, `DataTable` (caption; Code, English name, Bengali name, parent columns, Commissionerate, Status, Open link), "First page" and "Next page" links that keep the filters. Super admin: the primary action "Add a ...". |
| `/master-data/<list>/new`           | Super admin only (`forbidden()` if not). `MasterAddForm`: code, parent, commissionerate (police stations), English name, Bengali name, reason. POST to `/master-data/<list>/act`.                                                                                                                                                                                                                                                                           |
| `/master-data/<list>/<code>`        | The row as `ReadOnlyField`s; the parents as "name (code)"; a warning `Notice` when `parentInactive`; `MasterUse`; for a super admin: `MasterNamesForm`, `MasterUnitForm` (police stations), and a link "Make inactive" or "Make active again".                                                                                                                                                                                                              |
| `/master-data/<list>/<code>/active` | Super admin only. `MasterUse` (profiles, child rows, drive versions) before the form. When `inactiveBlock` is set: a `Notice` that tells why it is not possible, and no form. Else `MasterActiveForm`: reason and the confirm button.                                                                                                                                                                                                                       |

Rules:

- Page order: `keyOf(query)` → `cache(readState)` → parse → `pageCall` → API. `generateMetadata`
  and the page share 1 API call. A bad list or a bad code in the path gives `notFound()`.
- Status handling: `unauthorized` → `redirect(endedPath(href))`; `forbidden` → `forbidden()`;
  `bad_request` or a bad query → status 200 with `ErrorSummary` and the form, and no API call for a
  bad query; other → a danger `Notice announce` with the request ID.
- A user with no `master.manage` sees no form, no "Add" action and no "Make inactive" link
  (`canChangeMasters(me)`). The API checks the permission again.
- Each form: `'use client'`, a plain POST, `noValidate`, `useFormErrors`, `useSubmitOnce` with
  `SubmitOnceButton`, the prop `serverErrors` for a page with no JavaScript,
  `ErrorSummary key={errors.attempt}`. Hidden fields: the form token, `action`, and `version` (the
  version that the page read; precedent: `contentHash` in `components/drives/ActionForm.tsx`).
- The reason is a hand-written `<textarea className="rb-input rb-textarea">` with a visible label
  (there is no TextArea part), max 1000 code points.
- Bengali text in a table or a field has `lang="bn"` (`langOf(text)` of `lib/navigation.ts`). The
  `TextField` gets an optional prop `inputLang?: string` that sets `lang` on the `<input>`; the
  Bengali name field uses `inputLang="bn"`.
- `MasterNotice` takes the focus (copy `HoldNotice.tsx`). The notice `changed` is a warning: "This
  row changed after you opened the page. The page shows the new values."
- Status words are plain text "Active" and "Inactive". Do not use `StatusBadge`.
- `MasterUse` shows: "Profiles that name this row: n" (or "Does not apply"), the child counts
  ("3 police stations, 2 active"), and the drive versions as a list (`efr_test` version 1,
  published). For a state it adds "Candidates whose state of residence is
  this state: n" (`residents`) and "A candidate whose state of residence is this state cannot save an address while the state is inactive."
- The page "make inactive" of a district or a subdivision with 1 or more drive versions adds, before
  the form: "A new row with a new code is not in these versions. Record a new version of the drive."
  (Q2: a repair with a new code changes the area value of a candidate.)
- Each parent, district and commissionerate shows as "name (code)" (P20).
- The parent and the commissionerate fields follow P15. The add form follows P16.
- No inline `style` (CSP). No `Modal`. `PageHeader` has at most 1 primary action. App CSS has no
  `.rb-` rule.
- `layout.tsx` sets `aria-current` only for an exact path. Do not change it in this item.

`master-world.ts` (pattern: `hold-world.ts`): the console e2e world does not load masters and does
not clear the master tables. Insert M0 (and P127, the profiles C1 to C4, the versions of
`efr_test`) as the superuser with `set session_replication_role = replica`. Clear in `beforeEach`
and `afterEach`: profiles first, then `police_station`, `subdivision`, `district`,
`commissionerate`, `state`.

- [ ] **Step 1: Write the failing tests.**
  - `master-access.spec.ts`: `TC-R1-107-59`: SA1 has the menu entry, `/master-data` and
    `/master-data/districts/TD1` with the change controls; PA1 has the entry and the pages, no
    change control, and the export link gives a `.json` file with the bytes of the API; PU1 has no
    entry and gets the 403 page "You do not have access to this page"; with no login the sign-in page
    comes. `TC-R1-107-66 (console)`: with empty tables, `/master-data` shows "Load the masters file
    first."
  - `master-flow.spec.ts`: `TC-R1-107-60`: with P127 and SA1: search `zp`, go to the next page (the
    filter stays), clear; add `TP113` in `TS11`; correct its Bengali name; set its commissionerate
    to `17`. After each change a notice has the focus and the page shows the new value. The Bengali
    text has `lang="bn"`.
  - `master-inactive.spec.ts`: `TC-R1-107-61`: the page for `TS11` shows 2 profiles, 3 police
    stations, the 2 drive versions and the text "A new row with a new code is not in these versions.
    Record a new version of the drive." before the confirm button; after the confirm with a reason
    the row is `Inactive`; then `Active` again. For `IN-WB` and `17` the page tells why it is not
    possible and has no confirm button.
  - `master-forms.spec.ts`: `TC-R1-107-62`: with JavaScript off, SA1 has the form of `TD2` open and
    SA2 renames `TD2`; SA1 sends the old form: a message says that the row changed, and the page
    shows the new value. A form with no reason: the reason field has its error text and there is an
    error summary. With JavaScript on, a double click on the button of a good add makes 1 row and
    shows no error.
  - `master-components.test.tsx`: `TC-R1-107-59 (components)` the forms and `MasterUse` render the
    labels, the hidden fields and the server errors; the `TextField` test for `inputLang`.
- [ ] **Step 2: Run them.** `pnpm turbo run build --filter=console`, then
      `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter console test:e2e --project=admin e2e/admin/master-access.spec.ts e2e/admin/master-flow.spec.ts e2e/admin/master-inactive.spec.ts e2e/admin/master-forms.spec.ts`.
      Expected: fail (the pages give 404; the index page has no export link).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-59, TC-R1-107-60, TC-R1-107-61, TC-R1-107-62`.
- [ ] **Step 4: Write the code.** A separate commit for `packages/ui`:
      `feat(ui): TextField prop inputLang`.
- [ ] **Step 5: Run.** Build the console again. Run the 4 spec files, then the menu specs
      (`sign-in.spec.ts`, `drives-read.spec.ts`, `duplicates-pair.spec.ts`, `shell.spec.ts`), then
      `pnpm --filter console exec vitest run` and the `components.spec.ts` of `apps/ui-gallery`.
      Expected: pass.
- [ ] **Step 6: Commit.** `feat(console): the pages of the master data`.

---

## Task 9: Accessibility, screenshots, documents

**Depends on:** Task 8. **Parallel:** none.

**Files:**

- Create: `apps/console/e2e/admin/master-a11y.spec.ts`, `master-shots.spec.ts`;
  `packages/repo-tests/src/master-docs.test.ts`; `docs/ux/screens/R1-107/` (the pictures)
- Modify: `README.md`, `ROADMAP.md` (the row R1-107, only when the lead agent says so)

**Interfaces:** none.

README changes (grep for the places; the file is very large):

- `### Roles and permissions`: the code table gets `master.read` and `master.manage`; the row of
  `prb_admin` gets `master.read` (keep exactly 1 row whose first cell is `` `prb_admin` ``).
- The audit events table: the 7 actions `master.list_read`, `master.read`, `master.export`,
  `master.add`, `master.rename`, `master.set_active`, `master.set_unit`.
- `## The admin console`: the path `/master-data`.
- A new section "Master data in the console" (not in the section "The masters loader"): the 7
  routes, the 2 permissions, the migration `0031_master_manage`, the rules L1 to L4, the error
  codes as a list, also `masters_busy` (not as table rows of the form ``| `code` |``, which the loader test counts),
  and this text for the operator: "Export first, then change the file, then load. A load of an old
  file puts old names back, and it fails with `master_row_missing` when a row is not in the file."
  Also: "After a district or a subdivision is added in the console, update `masters/v1.json` from
  the export. The drive command `check` reads this file." Also: "On a new
  system, run `masters load` first." And: "Some pages also read the options of a form. So 1 open of a
  page can write more than 1 event `master.list_read`."
- The section "The masters loader" keeps its 1 `#### The masters file`, its 1 json block and its 12
  codes. Add 1 sentence there: the loader refuses a login that is not the migration login.

- [ ] **Step 1: Write the failing tests.**
  - `master-a11y.spec.ts`: `TC-R1-107-64`: with P127 and SA1, for the list, the detail, the add
    form with errors and the page "make inactive": `expectNoAxeViolations` in Light and Dark at 1366
    px and 375 px; no horizontal scroll of the page at 375 px; each table has a caption and
    `scope="col"` headers, and each field has a visible label (`structureProblems`, copy
    `duplicates-a11y.spec.ts`). Then with only the keyboard: filter, open `TD2`, send a rename with
    an empty name (the focus is on the error summary, and its link goes to the field), correct it
    and send it (the rename is complete). The focus is visible at each step.
  - `master-docs.test.ts`: `TC-R1-107-65` (copy `hold-docs.test.ts`): the README section names
    `/master-data`, the 7 routes, `master.read`, `master.manage`, the 7 audit actions and the name of the
    migration. The test finds the file in `packages/db/migrations/central` with
    `/_master_manage\.sql$/` (exactly 1 file) and never has the number; it has the sentence "Export first, then change the file, then load" and
    the sentence about `masters/v1.json` and the drive check; the loader section still has its 12
    codes.
  - `master-shots.spec.ts` (copy `orange-navy-shots.spec.ts`): it runs only with the environment
    variable `R1_107_SCREENS`; it signs in 1 time and uses the cookies again; it writes Light and
    Dark at 1366x768 and 375x812 of the list, the detail, the add form and the page "make inactive"
    to `docs/ux/screens/R1-107/`. It is not a pixel baseline.
- [ ] **Step 2: Run them.** `pnpm --filter @prb/repo-tests exec vitest run src/master-docs.test.ts`
      (expected: fail, no section) and the `master-a11y.spec.ts` with the `admin` project (expected:
      it shows each real fault; if it passes at once, write this in the PR body as a TDD note).
- [ ] **Step 3: Commit.** `test(red): TC-R1-107-64, TC-R1-107-65`.
- [ ] **Step 4: Write the README text and repair each accessibility fault.** Make the screenshots:
      `R1_107_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter console test:e2e --project=admin e2e/admin/master-shots.spec.ts`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/repo-tests exec vitest run` (all, also
      `readme-masters.test.ts` and `build-order.test.ts`), the 2 spec files, then
      `pnpm lint && pnpm typecheck && pnpm format:check`.
- [ ] **Step 6: Commit.** `docs: master data in the console (README, screenshots)`.
- [ ] **Step 7: Take `main` in and fix the number.** `git fetch origin`, then `git merge origin/main` (a
      merge commit, no rebase). Take the next free number of `packages/db/migrations/central`. If it
      is not `0031`: rename the file, and change the name in the 10 lists of Task 2 (and in each list
      that `grep -rn _master_manage packages apps README.md` finds) and in the README. Check the
      counts of "Notes for the lead agent": the permissions (22, or 24 with R1-105) and the exports
      of `/read` (4, or 5 with R1-97). Build, and run the tests of `db`, `audit`, `summary`,
      `test-world`, `staff` and `repo-tests`. Commit. Do this step again when another item merges
      before this pull request.
- [ ] **Step 8: The pull request body** (the lead agent writes it): the screenshots, the owner
      questions below, the section "Fixed lists" below, the test-case edits, the extra read events of the
      form options, the unchanged loader code for U+0000 (P19), and the changes of
      TC-R1-12-08, TC-R1-12-102, TC-R1-10-46 and TC-R1-29-59 (a) with their reason.

---

## Test case map

Each ID has exactly 1 owner. A test with the suffix `(store)`, `(route)` or a similar suffix in
another task is a narrower part and does not change the owner.

| Test cases                                 | Task | Test file                                              |
| ------------------------------------------ | ---- | ------------------------------------------------------ |
| TC-R1-107-17                               | 1    | `packages/profile/test/masters-rows.unit.test.ts`      |
| TC-R1-107-58                               | 1    | `packages/profile/test/masters-loader-login.test.ts`   |
| TC-R1-107-57                               | 2    | `packages/db/test/master-manage-rights.test.ts`        |
| TC-R1-107-05                               | 3    | `packages/staff/test/catalogue.unit.test.ts`           |
| TC-R1-107-46, -52, -53, -54                | 4    | `packages/profile/test/masters-console-loader.test.ts` |
| TC-R1-107-56                               | 4    | `packages/profile/test/masters-export.test.ts`         |
| TC-R1-107-01                               | 5    | `apps/api/test/master-data-access.test.ts`             |
| TC-R1-107-07, -08, -09, -10, -11, -12, -13 | 5    | `apps/api/test/master-data-lists.test.ts`              |
| TC-R1-107-29, -30, -31, -43                | 5    | `apps/api/test/master-data-use.test.ts`                |
| TC-R1-107-55                               | 5    | `apps/api/test/master-data-export.test.ts`             |
| TC-R1-107-02, -03, -04, -06, -14           | 6    | `apps/api/test/master-data-guard.test.ts`              |
| TC-R1-107-15, -16, -18, -19, -20, -21, -22 | 6    | `apps/api/test/master-data-add.test.ts`                |
| TC-R1-107-23, -24, -25, -26, -27           | 6    | `apps/api/test/master-data-rename.test.ts`             |
| TC-R1-107-28, -32, -33, -34, -35           | 6    | `apps/api/test/master-data-active.test.ts`             |
| TC-R1-107-36, -37, -38                     | 6    | `apps/api/test/master-data-unit.test.ts`               |
| TC-R1-107-39, -40, -41, -42                | 6    | `apps/api/test/master-data-audit.test.ts`              |
| TC-R1-107-44, -45, -47, -48                | 6    | `apps/api/test/master-data-locks.test.ts`              |
| TC-R1-107-49, -50, -51                     | 6    | `apps/api/test/master-data-address.test.ts`            |
| TC-R1-107-66                               | 6    | `apps/api/test/master-data-empty.test.ts`              |
| TC-R1-107-63                               | 7    | `apps/console/test/master-act-route.test.ts`           |
| TC-R1-107-59                               | 8    | `apps/console/e2e/admin/master-access.spec.ts`         |
| TC-R1-107-60                               | 8    | `apps/console/e2e/admin/master-flow.spec.ts`           |
| TC-R1-107-61                               | 8    | `apps/console/e2e/admin/master-inactive.spec.ts`       |
| TC-R1-107-62                               | 8    | `apps/console/e2e/admin/master-forms.spec.ts`          |
| TC-R1-107-64                               | 9    | `apps/console/e2e/admin/master-a11y.spec.ts`           |
| TC-R1-107-65                               | 9    | `packages/repo-tests/src/master-docs.test.ts`          |

Count: 2 + 1 + 1 + 5 + 13 + 37 + 1 + 4 + 2 = 66. No test case is without an owner.

Gate "Audit": TC-R1-107-40 and TC-R1-107-41 (changes), TC-R1-107-43 (reads). Gate "permission on
the server": TC-R1-107-01, -02, -03, -06.

## Test-case edits (old -> new) and TDD notes

The routes, the codes and the audit actions of the test-case file stay as they are. The critic step
added values to TC-R1-107-07, -13, -14, -24, -29, -39, -44, -51 and -61 and the new TC-R1-107-66 in the
test-case file itself. These are the only other edits:

| Test case         | Old                                         | New                                                                                    |
| ----------------- | ------------------------------------------- | -------------------------------------------------------------------------------------- |
| TC-R1-107-31      | `TD1` and `TP111`: none                     | `TD1`: an empty list. `TP111`: `null` (drive rules cannot name a police station, P12). |
| TC-R1-107-30      | `TP111`: none                               | `subdivisions` and `policeStations` are `null` for a police station and for a state.   |
| TC-R1-107-01, -02 | VO1: 403                                    | VO1: 401. `StaffGuard` ends a VLE session before the permission check.                 |
| TC-R1-107-37      | The route for `TS11` in `subdivisions`: 404 | The same status. It is the 404 of a path with no route, not `master_not_found`.        |
| TC-R1-107-29      | (no value for a commissionerate)            | `profiles` is `null` for a commissionerate (P11).                                      |
| TC-R1-107-31, -32 | the drive `efr_test`                        | `t_efr_2024` in the API tests, with the same rules (the helpers of `area-world.ts`).   |

Existing tests that change on purpose (write each one in the PR body):

- TC-R1-12-08 (`packages/db/test/candidate-profile.test.ts`): the insert, the update of `name_en`
  and the read of `commissionerate` by `prb_app` are now permitted with an actor context. The
  `delete` refusals stay. TC-R1-107-57 keeps the protection.
- TC-R1-12-102 (`profile-boundaries.test.ts`): the word `commissionerate` is permitted only in
  `apps/api/src/master-data/` (admin group). TC-R1-107-38 and `profile-commissionerate.test.ts`
  keep the protection of the candidate.
- TC-R1-10-46 (read) and TC-R1-29-59 (a) (`drives-boundaries.test.ts`): `@prb/drive-config/read`
  has 4 exports (`main` has 3; plus `listVersionsOfArea`; plus `listPublicDrives` if R1-97 is merged:
  then 5).
- The rights list of `packages/audit/test/with-audit.test.ts`: `commissionerate: ['SELECT']`.
- The 10 files with the exact list of migrations, and the menu lists and counts of Task 7.
- `packages/db/test/duplicate-check.test.ts`: the 3 counts of applied migrations are 1 higher.

TDD notes:

- Task 1: TC-R1-107-58 is red by a time limit (the load of `prb_app` waits for the lock before the
  login check exists). TC-R1-12-19 (a) is green before and after.
- Tasks 5 and 6: these parts are green before the code, because an unknown path gives the 404 of the
  framework: the candidate-group part of TC-R1-107-03 and the call for `TS11` in `subdivisions` of
  TC-R1-107-37. The other parts of the 2 tests are red. TC-R1-107-14 checks the body code
  `master_not_found`, so it is red (the framework gives `not_found`).
- Task 9: the accessibility test can pass at once if Task 8 made no fault. Then the PR body says so.

## Fixed lists of `packages/profile/src/rules/codes.ts`

This item moves no fixed list. The text below goes into the pull request. For each list: can its
**names** move to the console later? In each case the **codes**, the order and the rules stay in the
program.

| List                                                    | Where the code is used                                                                                                                                                    | Where the names are now                                                                                                         | Can the names move later?                                                                                                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Religion (`RELIGIONS`, 8 codes)                         | A check constraint of `0024_profile_legacy_fields.sql`; the code `other` opens the free text (`religionOther`, 30).                                                       | `profile.religion.*` in `packages/ui/i18n/en.json` and `bn.json`; the PDF model uses the same keys.                             | **Yes, with conditions.** No drive rule and no seat rule reads the name. It is the best candidate. The code `other` keeps its meaning.                         |
| Community (`COMMUNITIES`: rajbansi, garwali, gorkha)    | A check constraint (rajbansi needs the category `SC`, `RAJBANSI_CATEGORY`); `rules/state-category.ts`; the eligibility rules of the drives.                               | `profile.community.*` in the i18n files; the PDF model.                                                                         | **Yes, with conditions**, but the gain is small (3 rows). A new row can never come from the console: each code has a rule.                                     |
| Category (`CATEGORIES`: UR, SC, ST, OBC, EWS)           | The seat matrix, the fee, the age relaxation, the rules of each drive, the state-category rule, the PDF.                                                                  | The name is the code (an abbreviation of the law).                                                                              | **No.** The names are legal terms of the government orders. A changed label on a PDF or on a seat matrix is a legal risk, and there is no spelling to correct. |
| Gender (`GENDERS`: male, female, transgender)           | The rule engine and the seat matrix; `packages/eligibility/src/mapping.ts` maps the code to the legacy letter.                                                            | `profile.gender.*` in the i18n files; the PDF model.                                                                            | **Possible, not recommended.** 3 fixed values with words from the notification. There is no gain, and a wrong label changes the meaning of a legal field.      |
| Marital status (`MARITAL_STATUSES`: unmarried, married) | A check constraint; the rule of the husband name (`husbandName`, 45).                                                                                                     | `profile.maritalStatus.*`; the legacy PDF has its own fixed words (`Un-Married`, `Married`) in `documents/src/legacy/model.ts`. | **No.** 2 values. The PDF words are a part of the legacy PDF format, not of the portal texts.                                                                  |
| Education level (`EDUCATION_LEVELS`, 5 codes)           | The education rules (`rules/education.ts`), the minimum qualification of a drive, `packages/drives` (`PdfExamination`, limits).                                           | `profile.education.level.*`; the legacy PDF has its own fixed examination names (`Post Graduation`).                            | **Yes, with conditions**, for the portal names only. The order of the levels is a rule and stays in the program. The PDF names stay with the PDF format.       |
| Language (`LANGUAGES`: bengali, nepali) and `ABILITIES` | The language rule of a drive (R1-87: the areas where Bengali is not necessary); the source test `profile-areas-source.test.ts` guards the text `bengali` in some folders. | `profile.language.*`; the PDF model.                                                                                            | **Possible, not recommended.** 2 values, named in the notification. A new language is a new rule, so it is a code change in each case.                         |

The conditions for "yes":

1. Only the names move. The code, the order, the check constraints and the meaning of special codes
   (`other`) stay in the program and in the migrations.
2. The portal gets its texts from `en.json` and `bn.json` at build time now. Names from the database
   need a read route, a cache, and a fallback to the built-in text when the read fails.
3. A submitted application and its PDF must keep the name that the candidate saw. The snapshot
   stores codes. So the name must go into the snapshot, or each name needs a version.
4. Each name has an English and a Bengali value, the name rule of this item, a reason and an audit
   record.
5. The option lists of a drive form (for example `domicile_state` with the option code `36`) are
   part of the drive configuration. They are a different subject.

Recommendation: do not move these lists in release 1. If the Board asks for it, start with the
religion names.

## Owner questions (recommendation first)

**Q1. Who changes the master data?**

- (a) A super admin alone, with a reason and the audit log. **Recommended** (L1; this plan).
- (b) 2 persons (prepare and approve), as for a drive. Safer, but each spelling correction needs 2
  persons, and it needs a new table for waiting changes.

**Q2. A wrong parent (for example a police station in the wrong subdivision).**

- (a) Make the row inactive and add a new row with a new code. **Recommended** (L2; the loader has
  the same rule `master_parent_changed`). A saved address with the old row stays as it is, and the
  candidate chooses again at the next change. **One result to know:** a published drive version holds
  the old code of a district or a subdivision (for example the hill areas) and never changes. A
  candidate who then chooses the new code does not get the area value of that version. So record a new
  version of the drive too. The page "make inactive" says this when a drive version names the row.
- (b) Permit the change of the parent. Then each saved address with the row gets a different
  district with no action of the candidate, and the loader rule must change too.

**Q3. Railway station that is not in the list** (pull request 2; no work before the word of the
owner): (a) the candidate can write it (recommended in the brief); (b) only the list.

**Q4. A state becomes inactive, and candidates have it as their locked state of residence (R1-93).**
These candidates cannot save an address and cannot choose another state until the state is active
again.

- (a) Permit the change. The page "make inactive" shows the number of these candidates (`residents`; a
  separate number from the profiles that only name the state in an address) and a warning.
  **Recommended:** the loader permits the same change now, and the repair is 1 click.
- (b) Refuse the change while 1 or more profiles name the state as the state of residence. Then the
  console is stricter than the loader, and the loader needs the same rule.
- (c) Permit the change, and let a candidate keep an inactive state of residence. This changes the
  present rule `master_inactive` of R1-12 and R1-93.

**Q5. The file `masters/v1.json` and the console.** After the first change in the console, the file
in the repository is old. A load of it puts old names back, and the drive command `check` reads it.

- (a) Keep the file load. The operator exports after console changes and updates the file in the
  repository. The README tells this. **Recommended for this pull request.**
- (b) Add a later item: the drive `check` reads an export or the database, and the load refuses a
  file that is older than the last console change.
- (c) Stop the file load after the first production load. Then a large change (a new district with
  40 police stations) is much typing in the console.

**Q6. An inactive parent with active children.** The children keep `active = true`, but the
candidate does not see them (present behaviour of the loader and of R1-12).

- (a) Keep this. The detail page shows the child counts and tells that a parent is inactive.
  **Recommended:** to make the parent active again brings each child back with 1 change.
- (b) Make each child inactive together with the parent. Then "active again" must know which
  children were inactive before.

**Q7. The PRB admin and the export.** The PRB admin can read the lists. Can the PRB admin also
download the export?

- (a) Yes (`master.read`). **Recommended:** the file has no personal data and the same content as
  the lists. (b) Only a super admin (`master.manage`).

## Design conflicts

**C1. Design §10 and §11.2 do not name the master data.**

- Decision of the design: §11.2 lists 9 functions of the admin side, and §10 lists the functions of
  each role. "Master data" is in neither. The PRB admin row of §10 has no read of master data.
- Problem: the item adds a console function, 2 permissions and a read right of the PRB admin. The
  source is the owner decision of 2026-12-23 (roadmap row and brief), not the design text.
- Proposal: no change of a design decision is necessary. The owner approves 1 added line in §11.2
  ("Master data: the area lists, with a reason and the audit log") and the words "keep the master
  data" (super admin) and "read the master data" (PRB admin) in §10. This plan does not change the
  design file.

**C2. Design §16: "The application database login has only the permissions it needs."**

- Decision: the least rights for the application login.
- Problem: the candidate group and the admin group of the API use the same login `prb_app` (as far
  as the code map shows; Task 2 checks it). After the migration, the candidate group also has the
  column rights on the master tables, and it does not need them.
- Proposal: accept it for this pull request with the guards of "Notes for the lead agent" (column
  rights, no `delete`, the audit trigger, the source boundary test). Add a roadmap item for a
  separate database login of the admin group, which then gets these rights alone. The other choice
  (database functions with `security definer`) has the same limit, because the candidate login could
  also execute them.

No test case is without an owner.

## Summary of the tasks and the dependencies

| Task | Subject                                                                        | Owned test cases | Depends on | Parallel with |
| ---- | ------------------------------------------------------------------------------ | ---------------- | ---------- | ------------- |
| 1    | `@prb/profile`: shared rules in `masters/rows.ts`; the loader checks its login | 2                | none       | 3             |
| 2    | `@prb/db`: migration `0031_master_manage`, the rights tests                    | 1                | 1          | 3, 7          |
| 3    | `@prb/staff`, `@prb/http`: 2 permissions, the error codes                      | 1                | none       | 1, 2          |
| 4    | `@prb/profile`: list, detail, changes, export                                  | 5                | 1, 2       | 7             |
| 5    | `apps/api` read routes; `@prb/drive-config/read` `listVersionsOfArea`          | 13               | 3, 4       | 7             |
| 6    | `apps/api` change routes                                                       | 37               | 5          | 7             |
| 7    | Console: menu, `master-view`, API client, token, act and export routes         | 1                | 3          | 2, 4, 5, 6    |
| 8    | Console: pages, forms, e2e                                                     | 4                | 6, 7       | none          |
| 9    | Accessibility, screenshots, README, migration number, PR body                  | 2                | 8          | none          |

Order of the runs: (1 and 3) → 2 → 4 → 5 → 6, with 7 in parallel from the end of 3; then 8; then 9;
then the item gate.

## Critic

The critic gave 15 points. Each one was checked against the code of the branch and the remote branches.
All 15 are used. These parts of the proposed repairs are refused or changed:

| Point | Refused or changed part                                | Reason                                                                                                                                                 |
| ----- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 3     | The pattern `/^[^\u0000]{0,n}$/u` in the DTOs          | The lint rule `no-control-regex` refuses it. `@NotContains('\u0000')` does the same (P19).                                                             |
| 3     | A stricter shared name rule (`masterNameOf`)           | The critic gave it as a choice. The loader code would change with no gain for the console.                                                             |
| 10    | Keep `useDuplicateWorld()` as the base and add helpers | `seedVersion` and `testDrive` throw in that world: only the drive list world opens their connection. The base is `useHoldWorld()`.                     |
| 11    | A check of the names in the PDF input                  | The PDF job reads its names from the stored `profile_snapshot`. The test checks that stored value; a second test of the PDF would check the same data. |
| 12    | The outcome `failed` 503 for each `55P03`              | Used, with 1 addition: `masters_busy` must also be in `KEPT_503` of the error filter, or the answer is 500.                                            |
| 13    | Put the options in the answer of the detail            | The add page has no detail, so it needs the list call in each case. The extra events are accepted and written in the README.                           |

Found in the same check, not in the critic list: a `parent` or a `commissionerate` with U+0000 in a body
also gave 500 (Task 4, rule 1); the hash of a cursor is not a secret, so its last code is checked
(Task 5); `Loaded` has the key `status`, not `kind` (Task 7).
