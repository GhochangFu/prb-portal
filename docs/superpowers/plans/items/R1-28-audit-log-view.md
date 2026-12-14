# R1-28 Audit log view and export: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development`
> (recommended) or `superpowers:executing-plans` to do this plan task by task. The steps use the
> checkbox syntax (`- [ ]`). Do the steps in their order. Do not start a code step before the
> `test(red)` commit of the task.

**Goal:** A staff member with `audit.read` can read the audit log of the central database and of
each ready drive database (the events and the database changes), filter it, page through it and read
1 record with its old value and its new value. A super admin can export the filtered list as a CSV
file. Each read and each export writes its own audit event. The console shows the list, the detail,
the chain status and the export control.

**Architecture:** Read functions with fixed SQL text in `@prb/audit` (`packages/audit/src/read/`).
A new module `apps/api/src/audit-view/` in the admin group gives 4 `GET` routes below
`/admin/v1/audit`. It reads from its own read pools (central: 4 connections; each ready drive: 2
connections), then writes the read event to the central database with `withAudit`. The export
streams keyset batches of 1 `repeatable read` snapshot. The console (`apps/console`) has no database:
its server pages and 1 route handler call the admin group through `lib/admin-api.server.ts`. 2 index
migrations add `(recorded_at, id)` indexes to the audit tables. The write path of the audit log does
not change.

**Tech Stack:** TypeScript, Node.js 24, NestJS 12, Kysely 0.29 (`sql` tag, parameters only), pg 8,
PostgreSQL, Next.js 16.4 App Router, React 19, `@prb/ui`, Vitest, Testcontainers, supertest,
Playwright (Chromium), axe.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (audit log), §11.2 item 8,
§10 (roles and permissions), §16 and §16.1 (security). Test cases:
`docs/superpowers/plans/items/R1-28-audit-log-view.test-cases.md` (89 cases). The decisions of the
lead agent of 2026-12-14 on Q1 to Q9 are in "Lead decisions" below.

**Branch:** `item/R1-28-audit-log-view`.

**Roadmap row:** `| R1-28 | Audit log view and export | §14 | R1-03, R1-24 | todo |`. R1-36 waits for
this item.

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`). They apply to each
task.

- No dynamic SQL from user input. Each query uses the `sql` tag of Kysely with parameters. No
  `sql.raw`, `sql.lit`, `sql.ref`, `sql.id` or `sql.table` with a request value.
- Each endpoint checks the login and the permission on the server.
- A module does not read the tables of another module, except through the package of that module.
- No secret in the repository, a log, a test file or a message.
- Each data change writes to the audit log. In this item, each read also writes 1 audit event.
- An error answer and an error page show no technical detail.
- Test data is synthetic. Never connect to a legacy production database.

Constraints of the lead agent for this item:

- Do not change `.github/workflows/ci.yml`.
- Do not change the audit write path: `withAudit`, the audit triggers, the link job, the chain check
  job, the anchor job. The audit tables stay INSERT-only.
- Do not change `apps/portal`, the tokens of `packages/ui`, `packages/drive-config` or the drive
  files in `drives/`. Do not change a file of `packages/ui` (item R1-58 changes it at this time).
- The console is English only. It has no language switch.
- End each commit message with these 2 lines:

  ```
  Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FvWvKDmFFKHaytTCDhB7Ug
  ```

## Review Focus

No line of the build plan Review Focus names R1-28. The reviewer must look at these points of this
plan:

- SQL: each statement of `packages/audit/src/read/` is a fixed text. Each request value is a
  parameter (TC-R1-28-03, TC-R1-28-22).
- The pool of a drive database comes only from a `drive_database` row with `state = 'ready'`
  (TC-R1-28-24).
- No answer and no file has a value that the write path redacted (TC-R1-28-38, TC-R1-28-87).
- The export event commits before the first byte, and the stream holds no full file in memory
  (TC-R1-28-42, TC-R1-28-52).
- The CSV formula rule comes before the CSV quotes (TC-R1-28-47, TC-R1-28-50).
- A read with no audit event gives no data (TC-R1-28-44).
- The index migrations use a plain `create index`. It blocks inserts into the audit tables during
  the build (see "Open questions for the owner", point 4).

## Lead decisions (2026-12-14)

| Q          | Decision                                                                                                                                                                                                                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1         | Option B. The parameter `source` is `event` (default) or `change`. TC-R1-28-87 and TC-R1-28-88 are required.                                                                                                                                  |
| Q2         | The admin group does not read the write-once store. Each chain entry has `lastAnchorAt` null and `anchorTime` `'not_recorded'`. `anchorSource` is always `'none'`. TC-R1-28-60 and TC-R1-28-61 change (see "Changes to the test cases").      |
| Q3         | Page size 1 to 200, default 50. Default range 24 h. Maximum range 31 days (2,678,400,000 ms). Export limit 100,000 rows, `422` above.                                                                                                         |
| Q4         | The read events show as all other events.                                                                                                                                                                                                     |
| Q5         | The formula rule covers a first character of `=`, `+`, `-`, `@`, `＠` (U+FF20), `＝` (U+FF1D), `＋` (U+FF0B), `－` (U+FF0D), tab (U+0009) and carriage return (U+000D).                                                                       |
| Q6         | Exact compare only.                                                                                                                                                                                                                           |
| Q7         | Index migrations: central `0013_audit_read_index.sql`, drive `0009_audit_read_index.sql`.                                                                                                                                                     |
| Q8         | The export event commits before the first byte.                                                                                                                                                                                               |
| Q9         | No drive scope and no IP mask now.                                                                                                                                                                                                            |
| Permission | `audit.read` stays `{ scopes: ['all'], roles: ['super_admin', 'prb_admin'] }`. New `audit.export`: `{ scopes: ['all'], roles: ['super_admin'] }`. No grant can give it.                                                                       |

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                              | Reason                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | The read functions are new files in `packages/audit/src/read/`, exported from `packages/audit/src/index.ts`. No file of the write path changes.                                                                                                                                                                                                                                        | The audit tables belong to `@prb/audit`. A module does not read the tables of another module.                                                                                 |
| D2  | `StaffRuntime` gets 1 new method: `openPool(target: { host: string; port: number; database: string } \| null, poolMax: number): Kysely<unknown>`. `null` is the central database. The method uses the login of `CENTRAL_DATABASE_URL`. The caller closes the pool.                                                                                                                      | No module of the admin group can get the central URL now, and the staff test world does not set `process.env`. The URL and the password stay in the runtime.                  |
| D3  | The audit view has its own read pools: central `AUDIT_READ_POOL_MAX = 4`, each drive `AUDIT_DRIVE_POOL_MAX = 2`. The key of a drive pool is `<database>\|<host>\|<port>`. A pool of a row that is no longer ready is closed at the next request.                                                                                                                                       | A slow export must not use the 10 connections of the staff pool (the session check of each request uses it).                                                                  |
| D4  | The filter parser reads the raw query (`req.query`). It is a pure function, not a class-validator DTO.                                                                                                                                                                                                                                                                                 | The rules use 2 fields together (both or none, `objectId` only with `objectType`). The answer must not show the name of a validation rule.                                    |
| D5  | The cursor is a new file `apps/api/src/audit-view/cursor.ts`. `apps/api/src/duplicate/cursor.ts` does not change. The payload is `<recorded_at with 6 decimals and Z>\|<id>\|<filter digest>`. The digest is the first 16 hex digits of SHA-256 of the canonical JSON of `F`.                                                                                                          | The R1-08 cursor holds a status. A cursor of another filter must give `400`.                                                                                                  |
| D6  | The API sends the detail and the change list as JSON text that it builds. The `jsonb::text` of PostgreSQL goes into the body with no parse.                                                                                                                                                                                                                                             | A JavaScript `number` changes `9007199254740993` (TC-R1-28-35).                                                                                                               |
| D7  | Source `change`: the parameters are `tableName` (`^[a-z_][a-z0-9_]{0,62}$`), `operation` (`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`) and `rowId` (1 to 200 code points, no control character, only with `tableName`, NFC). `rowId` matches a row when `row_key` is a JSON object with exactly 1 key and the text value of that key is equal to `rowId`. `action`, `objectType` or `objectId` with `source=change` give `400`. `tableName`, `operation` or `rowId` with `source=event` give `400`. | Lead decision Q1. Parameters only.                                                                                                                                            |
| D8  | Source `change`: an item has `id, database, recordedAt, actorId, actorRole, tableName, operation, rowKey, ip, device, reason, orderNo, requestId, dbUser, linked`. The detail adds `seq, prevHash, hash, linkedAt, txid, oldRow, newRow`. The read events have `object_type` `audit_change`. `F` has `"source": "change"`. `F` of source `event` has no key `source`.                    | TC-R1-28-40 gives the exact `new_value` of an event read, with no key `source`. TC-R1-28-87 asks for `filter.source` `change`.                                                 |
| D9  | Source `change`: the CSV header is `id,recorded_at,database,db_user,actor_id,actor_role,ip,device,table_name,operation,row_key,reason,order_no,request_id,old_row,new_row`. The file name is `audit-changes-<db>-<from>-<to>.csv`.                                                                                                                                                      | The columns of `audit_change`.                                                                                                                                                |
| D10 | The export has no new dependency. It reads keyset batches of `AUDIT_EXPORT_BATCH = 1000` rows in 1 transaction (`repeatable read`, first statement `set transaction read only`). It waits for `drain` when `res.write` gives `false`. It stops when the response emits `close`.                                                                                                         | `pg-cursor` is not in the repository.                                                                                                                                         |
| D11 | The console URL uses the parameter names of the API (`db`, `from`, `to`, `actorId`, `actorRole`, `action`, `objectType`, `objectId`, `limit`, `cursor`, `source`). The form sends `fromIst` and `toIst` (`datetime-local`). When the query has `fromIst` or `toIst`, the page checks the form and then goes to the URL with `from` and `to` (`redirect()`), with the fragment `#results`. | TC-R1-28-73 gives the URL with `from=…%2B05:30`. The form works with no script.                                                                                               |
| D12 | The console has 1 form for the 2 sources. A select "Source" ("Events", "Database changes") is the last field. For "Database changes", the console sends Action as `operation`, Object type as `tableName` and Object ID as `rowId`.                                                                                                                                                    | Lead decision Q1. The order of the fields of the notes stays (TC-R1-28-83).                                                                                                   |
| D13 | "Back to the list" uses the `Referer` header when its origin is the console origin and its path is `/audit-log`. The page builds the link again from the known parameters only. If not, the link is `/audit-log`.                                                                                                                                                                       | TC-R1-28-76 gives the URL of the detail with only `db` and `id`. The console sends `Referrer-Policy: same-origin` (`apps/console/next.config.ts`).                            |
| D14 | "Export CSV" is a link to `/audit-log/export?<filter>` with no `download` attribute. A client component ignores a second activation for 3 s. For `422`, the route answers `303` to `/audit-log?<filter>&notice=export-too-large`. For `500`, `503` or no answer, `303` with `notice=export-failed`.                                                                                     | With a `download` attribute, the browser saves the page of a redirect as a file.                                                                                              |
| D15 | A bad filter in the console gives the page with the `ErrorSummary` and the status `200`.                                                                                                                                                                                                                                                                                              | A page of the Next.js 16.4 App Router cannot set the status `400`. The compare page of R1-29 does the same. See "Changes to the test cases".                                   |
| D16 | The tests seed audit rows with fixed ids below 1,000,000. Before the seed, the test world sets the 2 id sequences of each database to 1,000,000 or more (never back), and empties the audit tables as the superuser with `session_replication_role = replica`. These helpers are in test folders only.                                                                                   | A fixed id must not be equal to an id of the sequence. `packages/repo-tests/src/audit-files.test.ts` permits no `truncate` of an audit table in `src` folders.                 |
| D17 | The value table of the console reads the JSON text with a small scanner (`lib/json-text.ts`). It does not use `JSON.parse` for a number.                                                                                                                                                                                                                                              | Each digit stays (D6).                                                                                                                                                        |

## Changes to the test cases (for the lead)

The test-designer agent must change the test-case file to these values. The plan uses these values.

| Case                 | Change                                                                                                                                                                                                                                                                                                  | Reason              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| TC-R1-28-29, -45, -56 (a) | The range is `from` = the database time − 2 h, `to` = the database time + 1 h. The seed rows of these cases are 1 h before the database time. A range from `2026-12-08` to the real time is longer than 31 days after `2027-01-08`.                                                                 | Planner (a time bomb) |
| TC-R1-28-38, -87     | The upload flow runs in the synthetic upload drive of `apps/api/test/files-world.ts` (not `kpsi26`).                                                                                                                                                                                                    | Existing test world |
| TC-R1-28-47          | `－1` gives `'－1`. New cells: `＝1` gives `'＝1`; `＋1` gives `'＋1`; tab + `x` gives `'` + tab + `x`; `\rx` gives `"'\rx"`.                                                                                                                                                                             | Q5                  |
| TC-R1-28-57, -58, -59 | Each entry also has `"anchorTime": "not_recorded"`. `anchorSource` is always `"none"`.                                                                                                                                                                                                                  | Q2                  |
| TC-R1-28-60          | Unit. `buildChainStatus` gives `lastAnchorAt` null and `anchorTime` `'not_recorded'` for each chain, and `anchorSource` `'none'`. The function has no store parameter.                                                                                                                                  | Q2                  |
| TC-R1-28-61          | Integration. With `AUDIT_S3_*` settings that point to a closed port, `GET /admin/v1/audit/chains` gives `200` in less than 10 s with the values of TC-R1-28-58. The audit view reads no store setting.                                                                                                  | Q2                  |
| TC-R1-28-62          | No store test double. The rows of `audit_chain_check` do not change, no job goes to a queue, exactly 3 events.                                                                                                                                                                                          | Q2                  |
| TC-R1-28-74          | The first 2 pages have the status `200` (not `400`). All other results stay.                                                                                                                                                                                                                            | D15                 |
| TC-R1-28-79          | The double activation starts exactly 1 download and writes exactly 1 `audit.export` event.                                                                                                                                                                                                              | D14                 |
| TC-R1-28-80          | "Last anchor" shows "Not recorded" in each row.                                                                                                                                                                                                                                                         | Q2                  |
| TC-R1-28-83          | The field "Source" comes after "Object ID" in the `Tab` order.                                                                                                                                                                                                                                          | D12                 |
| TC-R1-28-87, -88     | Required. The new parameter `rowId` (D7).                                                                                                                                                                                                                                                               | Q1                  |

Tests of earlier items that this item changes (the same commit as the code that changes the value):

- `packages/staff/test/catalogue.unit.test.ts`: 17 codes become 18; each full list gets
  `audit.export`.
- `apps/console/test/navigation.test.ts` (TC-R1-24-33): `BUILT_FUNCTIONS` is
  `['dashboard', 'drives', 'audit']`. Each e2e spec that counts the navigation links (search for
  `navLinks(` in `apps/console/e2e/admin/`).
- Each test with the full list of migration names (search for `'0012_drive_config_publish'` and
  `'0008_application_file'` in `packages/` and `apps/`).

## Not checked (no library documentation tool and no shell in the planning session)

The implementer must check each point before use. The Next.js documents are in
`node_modules/next/dist/docs/`.

- Kysely 0.29: `db.transaction().setIsolationLevel('repeatable read')`. The repository uses only
  `'read committed'`.
- NestJS 12 with `@Res()`: the header that `@Header()` sets is sent when the handler sends the
  answer itself. If it is not, set the header in the handler.
- Next.js 16.4: a route handler that returns `new Response(readableStream, …)` streams (no buffer),
  and `request.signal` aborts when the browser closes the connection.
- Chromium: the focus after a navigation to a fragment. The plan does not use it (a client component
  sets the focus).
- No test and no command of this plan ran in the planning session.

## File structure

```
packages/staff/src/catalogue.ts                         change: audit.export
packages/http/src/error.filter.ts                       change: 3 error codes
packages/db/migrations/central/0013_audit_read_index.sql   new
packages/db/migrations/drive/0009_audit_read_index.sql     new
packages/db/test/audit-read-index.test.ts               new
packages/audit/src/read/types.ts                        new
packages/audit/src/read/events.ts                       new
packages/audit/src/read/changes.ts                      new
packages/audit/src/read/databases.ts                    new
packages/audit/src/read/chain-status.ts                 new
packages/audit/src/index.ts                             change: exports
packages/audit/test/read-events.test.ts                 new
packages/audit/test/read-changes.test.ts                new
packages/audit/test/read-chain-status.unit.test.ts      new
packages/repo-tests/src/audit-view-sql.test.ts          new
packages/repo-tests/src/audit-view-docs.test.ts         new
apps/api/src/staff/staff.runtime.ts                     change: openPool
apps/api/src/audit/request-audit.ts                     change: 4 names in AuditAction
apps/api/src/groups.ts                                  change: AuditViewModule in the admin list
apps/api/src/audit-view/audit-view.module.ts            new
apps/api/src/audit-view/audit-view.controller.ts        new
apps/api/src/audit-view/audit-view.service.ts           new
apps/api/src/audit-view/audit-export.service.ts         new
apps/api/src/audit-view/audit-databases.ts              new
apps/api/src/audit-view/filter.ts                       new
apps/api/src/audit-view/cursor.ts                       new
apps/api/src/audit-view/csv.ts                          new
apps/api/src/audit-view/json-body.ts                    new
apps/api/test/audit-view-world.ts                       new (test support)
apps/api/test/audit-flows-world.ts                      new (test support)
apps/api/test/audit-view-*.test.ts                      new (see each task)
apps/console/lib/navigation.ts                          change: BUILT_FUNCTIONS
apps/console/lib/messages.ts                            change: AUDIT_TEXT
apps/console/lib/audit-view.ts                          new
apps/console/lib/json-text.ts                           new
apps/console/lib/admin-api.server.ts                    change: 4 functions
apps/console/app/audit-log/page.tsx                     new
apps/console/app/audit-log/not-found.tsx                new
apps/console/app/audit-log/event/page.tsx               new
apps/console/app/audit-log/event/not-found.tsx          new
apps/console/app/audit-log/chains/page.tsx              new
apps/console/app/audit-log/export/route.ts              new
apps/console/components/audit/AuditFilterForm.tsx       new
apps/console/components/audit/AuditEventTable.tsx       new
apps/console/components/audit/AuditValueTable.tsx       new
apps/console/components/audit/AuditChainTable.tsx       new
apps/console/components/audit/ExportLink.tsx            new (client)
apps/console/components/audit/FocusHeading.tsx          new (client)
apps/console/test/audit-*.test.ts(x)                    new (see each task)
apps/console/e2e/admin/audit-world.ts                   new (test support)
apps/console/e2e/admin/audit-*.spec.ts                  new (see each task)
README.md                                               change
```

## Task order

| Task | Name                                                   | Needs      | Can run at the same time as |
| ---- | ------------------------------------------------------ | ---------- | --------------------------- |
| 1    | Foundations: permission, error codes, pool, indexes    | —          | 3                           |
| 2    | Read functions of `@prb/audit`                         | 1          | 3, 9                        |
| 3    | Pure parts of the API: filter, cursor, CSV, JSON body  | —          | 1, 2                        |
| 4    | Module, 4 routes with markers, test world              | 1, 2, 3    | 9                           |
| 5    | List and detail of the events                          | 4          | 9                           |
| 6    | Chain status                                           | 4          | 5, 9                        |
| 7    | Export, and the error cases of all routes              | 5, 6       | 9                           |
| 8    | Source `change`, and the redaction with the real flows | 7          | 9                           |
| 9    | Console functions                                      | 1          | 2 to 8                      |
| 10   | Console list page and the e2e support                  | 8, 9       | —                           |
| 11   | Console detail page and chain page                     | 10         | 12                          |
| 12   | Console export route and server routes                 | 10         | 11                          |
| 13   | Accessibility, keyboard, language, documents           | 11, 12     | —                           |

Names of tests: the name of each test of a test case starts with its ID (`TC-R1-28-nn`). A support
test that is not a test case starts with `R1-28 support:`.

---

### Task 1: Foundations: permission, error codes, pool, indexes

**Files:**

- Change: `packages/staff/src/catalogue.ts`, `packages/staff/test/catalogue.unit.test.ts`
- Change: `packages/http/src/error.filter.ts`, `packages/http/test/http.test.ts`
- Change: `apps/api/src/staff/staff.runtime.ts`, `apps/api/src/audit/request-audit.ts`
- New: `packages/db/migrations/central/0013_audit_read_index.sql`,
  `packages/db/migrations/drive/0009_audit_read_index.sql`, `packages/db/test/audit-read-index.test.ts`
- New: `apps/api/test/staff-runtime-pool.test.ts`
- Change: each test with the full list of migration names

**Interfaces:**

```ts
// packages/staff/src/catalogue.ts, in PERMISSIONS (after 'audit.read')
'audit.export': { scopes: ['all'], roles: ['super_admin'] },

// packages/http/src/error.filter.ts
// HttpErrorCode gets: 'audit_event_not_found' | 'export_too_large' | 'audit_database_unavailable'
// HttpErrorDetails gets: limit?: number   (an integer from 1 to 1,000,000; other values are not sent)
// KEPT_503 gets: 'audit_database_unavailable'

// apps/api/src/staff/staff.runtime.ts, in StaffRuntime
// A new pool with the login of the central URL. null: the central database. The caller closes it.
openPool(target: { host: string; port: number; database: string } | null, poolMax: number): Kysely<unknown>;

// apps/api/src/audit/request-audit.ts, AuditAction gets:
// 'audit.list_read' | 'audit.event_read' | 'audit.export' | 'audit.chain_status_read'
```

Migration text (the same text in the 2 files; no `concurrently`, because
`packages/db/src/migration-scan.ts` refuses it):

```sql
-- Indexes for the audit log view (design 14). Item R1-28. The audit tables stay INSERT-only.
create index audit_event_recorded_at_id_idx on audit_event (recorded_at, id);
create index audit_change_recorded_at_id_idx on audit_change (recorded_at, id);
```

If `main` has a central `0013_*` or a drive `0009_*` file when you start, use the next free number
and tell the lead agent.

- [ ] **Step 1: Write the failing tests**

  `packages/staff/test/catalogue.unit.test.ts`:

  - `TC-R1-28-01: audit.export is for super_admin only and audit.read stays`:
    `PERMISSIONS['audit.export']` equals `{ scopes: ['all'], roles: ['super_admin'] }`.
    `PERMISSIONS['audit.read']` equals `{ scopes: ['all'], roles: ['super_admin', 'prb_admin'] }`.
    `PRB_ADMIN_PERMISSIONS` contains `audit.read` and does not contain `audit.export`. For each role
    of (`super_admin`, `prb_admin`, `prb_user`, `vle_operator`, `boss`) and each code, with 1 active
    grant of the code with no drive: `allows(role, grants, code, { kind: 'all' })` is `true` for
    (`super_admin`, both codes) and (`prb_admin`, `audit.read`), and `false` for all others.
    `checkGrant` gives `permission_not_allowed` for (`prb_user`, `audit.read`),
    `permission_not_allowed` for (`prb_user`, `audit.export`) and `role_takes_no_grants` for
    (`prb_admin`, `audit.export`). Use the exact call form of the tests that are in the file.
  - Change `toHaveLength(17)` to `18` and add `audit.export` to each full list.

  `packages/http/test/http.test.ts`:

  - `R1-28 support: the new error codes`: `new CodedHttpException(422, 'export_too_large', { limit: 100000 })`
    gives the body `{ error: 'export_too_large', limit: 100000, requestId }`. `limit` of `0`, `1.5`
    and `1000001` gives a body with no key `limit`. `new CodedHttpException(503,
    'audit_database_unavailable')` keeps its code (the body is `{ error:
    'audit_database_unavailable', requestId }`). `new CodedHttpException(404,
    'audit_event_not_found')` gives `{ error: 'audit_event_not_found', requestId }`.

  `packages/db/test/audit-read-index.test.ts` (use the support of
  `packages/db/test/audit-triggers.test.ts`):

  - `R1-28 support: the read indexes exist in the central and the drive database`: after all
    migrations, `pg_indexes` has `audit_event_recorded_at_id_idx` and
    `audit_change_recorded_at_id_idx` with the definition `(recorded_at, id)` in each database.
  - `R1-28 support: the audit tables stay INSERT-only`: `audit_trigger_problems()` gives 0 rows. The
    rights of `prb_app` on `audit_event` and `audit_change` are exactly `SELECT` and `INSERT`. An
    `update` and a `delete` of an audit row as `prb_app` fail as before the migration.

  `apps/api/test/staff-runtime-pool.test.ts` (with `useStaffWorld`):

  - `R1-28 support: openPool(null) reads the central database as prb_app`: `select current_database(),
    session_user` gives `prb_central` and `prb_app`.
  - `R1-28 support: openPool of a drive target reads that database`: the target comes from a
    `drive_database` row; `select current_database()` gives its database name.
  - `R1-28 support: the runtime shows no URL and no password`: `JSON.stringify(Object.keys(runtime))`
    has no key with `url` or `password`.

  Add `'0013_audit_read_index'` and `'0009_audit_read_index'` to each full list of migration names.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter @prb/staff exec vitest run test/catalogue.unit.test.ts && pnpm --filter @prb/http test && pnpm --filter @prb/db exec vitest run test/audit-read-index.test.ts && pnpm --filter api exec vitest run test/staff-runtime-pool.test.ts`

  Expected: FAIL. `PERMISSIONS['audit.export']` is `undefined`; a type error for the new error
  codes; no index in `pg_indexes`; `runtime.openPool is not a function`.

- [ ] **Step 3: Commit** `test(red): R1-28 foundations (permission, error codes, pool, indexes)`

- [ ] **Step 4: Write the code**

  - Add the catalogue entry. Search the repository for `'audit.read'`; add `audit.export` to each
    list of all codes. If a check constraint of the database lists the codes, do not change it: no
    grant row can have `audit.export`.
  - Add the 3 error codes, the detail `limit` and the `KEPT_503` entry.
  - In `openStaffRuntime`, keep `const central = parseConnectionUrl(connections.centralDatabaseUrl)`
    and add `openPool(target, poolMax) { return openDatabase<unknown>(target === null ? central :
    { ...central, ...target }, poolMax); }`.
  - Add the 4 names to `AuditAction`.
  - Add the 2 migration files.

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then
  `pnpm --filter @prb/db test && pnpm --filter @prb/audit test && pnpm --filter @prb/summary test && pnpm --filter @prb/test-world test && pnpm --filter @prb/repo-tests test`

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 audit.export permission, error codes, read pool and read indexes`

---

### Task 2: Read functions of `@prb/audit`

**Files:**

- New: `packages/audit/src/read/types.ts`, `events.ts`, `changes.ts`, `databases.ts`,
  `chain-status.ts`
- Change: `packages/audit/src/index.ts` (exports only)
- New: `packages/audit/test/read-events.test.ts`, `read-changes.test.ts`,
  `read-chain-status.unit.test.ts`

**Interfaces:**

```ts
// types.ts
export interface AuditReadRange { from: string; to: string } // ISO 8601 with Z; from is in, to is out
export interface AuditEventFilter extends AuditReadRange {
  actorId: string | null; actorRole: ActorRole | null; action: string | null;
  objectType: string | null; objectId: string | null;
}
export const AUDIT_CHANGE_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;
export interface AuditChangeFilter extends AuditReadRange {
  actorId: string | null; actorRole: ActorRole | null; tableName: string | null;
  operation: (typeof AUDIT_CHANGE_OPERATIONS)[number] | null; rowId: string | null;
}
// The row after which the page starts. recordedAt: 'YYYY-MM-DDTHH:MM:SS.ffffffZ'. id: bigint text.
export type AuditReadPosition = { recordedAt: string; id: string } | null;

interface AuditReadCommon {
  id: string; recordedAt: string /* 6 decimals, Z */; actorId: string | null;
  actorRole: string | null; ip: string | null /* host(ip) */; device: string | null;
  reason: string | null; orderNo: string | null; requestId: string | null; linked: boolean;
}
interface AuditLinkFields {
  seq: string | null; prevHash: string | null; hash: string | null;
  linkedAt: string | null /* ms, Z */; dbUser: string; txid: string;
}
export interface AuditEventRow extends AuditReadCommon {
  action: string; objectType: string | null; objectId: string | null;
}
export interface AuditEventDetail extends AuditEventRow, AuditLinkFields {
  oldValueText: string | null; newValueText: string | null; // jsonb::text
}
export interface AuditChangeRow extends AuditReadCommon {
  tableName: string; operation: string; rowKeyText: string | null; dbUser: string;
}
export interface AuditChangeDetail extends AuditChangeRow, Omit<AuditLinkFields, 'dbUser'> {
  oldRowText: string | null; newRowText: string | null;
}

// events.ts (changes.ts has the same 5 functions for AuditChangeFilter, AuditChangeRow and
// AuditChangeDetail: listAuditChangesQuery, listAuditChanges, findAuditChange, countAuditChanges,
// exportAuditChanges)
export function listAuditEventsQuery(filter: AuditEventFilter, after: AuditReadPosition, limit: number): RawBuilder<AuditEventRow>;
export function listAuditEvents(db: Kysely<unknown>, filter: AuditEventFilter, after: AuditReadPosition, limit: number): Promise<AuditEventRow[]>;
export function findAuditEvent(db: Kysely<unknown>, id: string): Promise<AuditEventDetail | undefined>;
// The count of the rows of the filter, but not more than `max`.
export function countAuditEvents(db: Kysely<unknown>, filter: AuditEventFilter, max: number): Promise<number>;
// 1 batch of the export: the rows of the list order with the JSON texts.
export function exportAuditEvents(db: Kysely<unknown>, filter: AuditEventFilter, after: AuditReadPosition, limit: number): Promise<AuditEventDetail[]>;

// databases.ts
export interface AuditReadDatabase { database: string; driveCode: string | null; host: string | null; port: number | null }
// The central database (current_database(), driveCode null, host null, port null) first, then each
// drive_database row with state 'ready' in "C" order of drive_code.
export function readReadyAuditDatabases(central: Kysely<unknown>): Promise<AuditReadDatabase[]>;

// chain-status.ts
export interface AuditChainCheck {
  databaseName: string; tableName: string; checkedAt: string /* ms, Z */;
  status: 'ok' | 'broken' | 'unavailable'; reason: string | null;
  checkedRows: number | null; lastSeq: number | null; firstBrokenSeq: number | null;
}
// For each (database_name, table_name): the row with the newest checked_at, then the highest id.
export function readLastChainChecks(central: Kysely<unknown>): Promise<AuditChainCheck[]>;
export interface AuditChainEntry {
  database: string; driveCode: string | null; table: 'audit_event' | 'audit_change' | string;
  lastAnchorAt: null; anchorTime: 'not_recorded';
  lastCheck: Omit<AuditChainCheck, 'databaseName' | 'tableName'> | null;
}
export interface AuditChainStatus { anchorSource: 'none'; chains: AuditChainEntry[] }
export function buildChainStatus(databases: AuditReadDatabase[], checks: AuditChainCheck[]): AuditChainStatus;
```

SQL rules (each statement is 1 fixed text in the `sql` tag; follow the pattern of
`packages/audit/src/rows.ts`):

- Filter: `recorded_at >= ${from}::timestamptz and recorded_at < ${to}::timestamptz and
  (${actorId}::text is null or actor_id = ${actorId}) and …` for each filter value. `object_id` is
  compared only when `objectType` is not null.
- `rowId`: `(${rowId}::text is null or (jsonb_typeof(row_key) = 'object' and (select count(*) from
  jsonb_object_keys(row_key)) = 1 and (select value from jsonb_each_text(row_key) limit 1) =
  ${rowId}))`.
- Position: `(${afterTime}::timestamptz is null or (recorded_at, id) < (${afterTime}::timestamptz,
  ${afterId}::bigint))`.
- Order: `order by recorded_at desc, id desc limit ${limit}`.
- `recordedAt`: `to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.
  `linkedAt`: the same with `.MS`. `ip`: `host(ip)`. `id`, `seq`, `txid`: `::text`. `linked`:
  `seq is not null`. JSON columns: `::text`.
- Count: `select count(*)::int from (select 1 from audit_event where … limit ${max}) t`.
- Ready drives: copy the column names of `drive_database` from `list()` of
  `packages/audit/src/databases.ts`. Order `drive_code collate "C"`.
- Last checks: `select distinct on (database_name, table_name) … from audit_chain_check order by
  database_name collate "C", table_name collate "C", checked_at desc, id desc`. Copy the column
  names from central `0002_audit_log.sql` and `0006_audit_anchor.sql`.
- The files have no `insert`, `update`, `delete` or `truncate`.

`buildChainStatus`: for each database of `databases` in its order, 1 entry for `audit_event` and
then 1 for `audit_change`. Then 1 entry for each check with a (`databaseName`, `tableName`) that has
no entry, in "C" order, with `driveCode` null.

- [ ] **Step 1: Write the failing tests**

  `packages/audit/test/read-chain-status.unit.test.ts`:

  - `TC-R1-28-60: the chain status gives the anchor time as not recorded for each chain`: call
    `buildChainStatus` with the databases central (`prb_central`), `kpsi26` and `wbpc26`, and the
    checks of TC-R1-28-58. `anchorSource` is `'none'`. `chains` has 6 entries. Each entry has
    `lastAnchorAt` `null` and `anchorTime` `'not_recorded'`. `buildChainStatus.length` is `2` (no
    store parameter). The source text of `packages/audit/src/read/chain-status.ts` has no
    `readAnchors`, no `AuditStore` and no `S3`.
  - `R1-28 support: the order of the entries and an orphan check`: with 1 more check for
    (`prb_drive_old25`, `audit_event`, `broken`, `anchor_orphan`), the 7th entry is
    `{ database: 'prb_drive_old25', driveCode: null, table: 'audit_event', … }`.

  `packages/audit/test/read-events.test.ts` (with `startAuditWorld` of `@prb/test-world`; seed as
  D16 in a helper of this test folder):

  - `R1-28 support: the filter values are joined with AND and compared exactly` (the rows `AE`; the
    results of TC-R1-28-11 and TC-R1-28-12).
  - `R1-28 support: from is in the range and to is not` (the rows and the results of TC-R1-28-13).
  - `R1-28 support: 2 rows in 1 millisecond keep their order` (the rows of TC-R1-28-28: `605`, `604`,
    `602`, `603`, `601` with `limit` 1 and the position of each last row).
  - `R1-28 support: the detail gives the JSON text with each digit` (row 702 of TC-R1-28-35:
    `newValueText` contains `9007199254740993`, `0.1000000000000000055511151231257827` and
    `17000.00`).
  - `R1-28 support: an unlinked row has linked false and null link fields` (row 701).
  - `R1-28 support: the count stops at max` (12 rows, `max` 10 gives `10`; `max` 100 gives `12`).
  - `R1-28 support: the list query uses the index`: 50,000 rows from `generate_series`, `analyze
    audit_event`, then `` sql`explain ${listAuditEventsQuery(filter, null, 201)}` `` in the test. No
    line has `Seq Scan on audit_event`.
  - `R1-28 support: readReadyAuditDatabases gives central first and only ready drives`.
  - `R1-28 support: readLastChainChecks gives the newest row of each chain` (the rows of
    TC-R1-28-58).

  `packages/audit/test/read-changes.test.ts`:

  - `R1-28 support: tableName, operation and rowId filter the changes`: seed 4 `audit_change` rows:
    `row_key` `{"id":"A-1"}`, `{"id":7}`, `{"a":"A-1","b":"x"}` and null. `rowId` `A-1` gives only
    the first row. `rowId` `7` gives only the second row. `rowId` `%` gives no row.
  - `R1-28 support: the change detail gives old_row and new_row as text`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter @prb/audit exec vitest run test/read-chain-status.unit.test.ts test/read-events.test.ts test/read-changes.test.ts`

  Expected: FAIL: `buildChainStatus`, `listAuditEvents` and the other names are not exports of
  `@prb/audit`.

- [ ] **Step 3: Commit** `test(red): R1-28 read functions of the audit log`

- [ ] **Step 4: Write the code**

  Write the 5 files with the interfaces and the SQL rules above. Export each name from
  `packages/audit/src/index.ts`. Do not change another file of `packages/audit/src/`.

- [ ] **Step 5: Run the tests**

  Run: `pnpm --filter @prb/audit test && pnpm --filter @prb/repo-tests test`

  Expected: PASS (also `audit-files.test.ts` and `audit-event-boundaries.test.ts`).

- [ ] **Step 6: Commit** `feat: R1-28 read functions of the audit log in @prb/audit`

---

### Task 3: Pure parts of the API: filter, cursor, CSV, JSON body

**Files:**

- New: `apps/api/src/audit-view/filter.ts`, `cursor.ts`, `csv.ts`, `json-body.ts`
- New: `apps/api/test/audit-view-csv.unit.test.ts`, `audit-view-filter.unit.test.ts`,
  `audit-view-cursor.unit.test.ts`, `audit-view-json-body.unit.test.ts`

**Interfaces:**

```ts
// filter.ts
export const AUDIT_PAGE_DEFAULT = 50;
export const AUDIT_PAGE_MAX = 200;
export const AUDIT_RANGE_DEFAULT_MS = 86_400_000;      // 24 h
export const AUDIT_RANGE_MAX_MS = 2_678_400_000;       // 31 days
export const AUDIT_EXPORT_MAX_ROWS = 100_000;
export const AUDIT_DB_PATTERN = /^(central|[a-z][a-z0-9_]{0,52})$/;

export type AuditSource = 'event' | 'change';
export interface AuditViewFilter {
  source: AuditSource;
  db: string;                       // 'central' or a drive code (form only; not yet resolved)
  from: Date; to: Date;
  actorId: string | null; actorRole: ActorRole | null;
  action: string | null; objectType: string | null; objectId: string | null;        // source event
  tableName: string | null; operation: string | null; rowId: string | null;         // source change
}
export interface AuditListQuery { filter: AuditViewFilter; limit: number; cursor: string | null }

// Each function gives null for a bad query: an unknown key, a value that is not 1 text (an array or
// an object), or a value outside its rule. `now` is the clock of the admin group.
export function parseListQuery(query: unknown, now: Date): AuditListQuery | null;
export function parseExportQuery(query: unknown, now: Date): AuditViewFilter | null;   // no limit, no cursor
export function parseDetailQuery(query: unknown): { source: AuditSource; db: string } | null; // only source, db
export function parseEventId(value: string): string | null;  // 1..9223372036854775807, no leading zero
// F of the audit event: db, from, to (toISOString), then each given text filter; "source":"change"
// only for source change. No cursor.
export function filterRecord(filter: AuditViewFilter): Record<string, string>;
// 'audit-central-20261208T060000Z-20261208T100000Z.csv'; 'audit-changes-…' for source change.
export function exportFileName(filter: AuditViewFilter): string;

// cursor.ts
export function filterDigest(filter: AuditViewFilter): string;  // 16 hex: sha256(canonicalJson(filterRecord))
export function encodeAuditCursor(position: { recordedAt: string; id: string }, digest: string): string;
export function decodeAuditCursor(cursor: string, digest: string): { recordedAt: string; id: string } | null;

// csv.ts
export const CSV_BOM = '﻿';
export const EVENT_CSV_HEADER: readonly string[];   // the 15 names of the notes
export const CHANGE_CSV_HEADER: readonly string[];  // the 16 names of D9
export function csvCell(value: string | null): string;
export function csvLine(cells: readonly (string | null)[]): string;   // ends with '\r\n'
export function eventCsvLine(row: AuditEventDetail, database: string): string;
export function changeCsvLine(row: AuditChangeDetail, database: string): string;
export function csvFileStart(header: readonly string[]): string;      // CSV_BOM + the header line

// json-body.ts
// A JSON object text. `fields`: values for JSON.stringify. `raw`: JSON texts (or null) that go into
// the body with no parse. The keys of `fields` come first, then the keys of `raw`.
export function jsonObjectText(fields: Record<string, unknown>, raw: Record<string, string | null>): string;
```

Rules with exact values:

- `from`, `to`: `^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$`.
  A real calendar time: month 1 to 12, the day in the month, hour 0 to 23, minute and second 0 to
  59, offset hour 0 to 14, offset minute 0 to 59. Both or none. `from` < `to`. `to` − `from` ≤
  2,678,400,000 ms. None: `to` = `now`, `from` = `now` − 86,400,000 ms.
- `actorId`: `^[A-Za-z0-9._:-]{1,100}$`. `actorRole`: 1 of `ACTOR_ROLES`. `action`:
  `^[a-z0-9_.]{1,100}$`. `objectType`: `^[a-z_]{1,64}$`. `objectId` and `rowId`: NFC, then 1 to 200
  code points, no U+0000 to U+001F and no U+007F; `objectId` only with `objectType`; `rowId` only
  with `tableName`. `tableName`: `^[a-z_][a-z0-9_]{0,62}$`. `operation`: 1 of the 4 operations.
- `source`: `event` or `change`. The rule of D7 for the keys of the other source.
- `limit`: `^[1-9]\d{0,2}$` and 1 to 200. `cursor`: the form of `CURSOR_PATTERN` of
  `apps/api/src/duplicate/cursor.ts` (`^([A-Za-z0-9_-]{1,400})\.([0-9a-f]{16})$`), the check is the
  first 16 hex digits of SHA-256 of the payload, the base64url is canonical, the payload is
  `<time>|<id>|<digest>` with the time `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$`, the id as
  `parseEventId`, and the digest equal to the digest of the request filter.
- CSV formula rule: when the first character of the cell is 1 of `=`, `+`, `-`, `@`, U+FF20,
  U+FF1D, U+FF0B, U+FF0D, U+0009, U+000D, put `'` before the cell. Then the RFC 4180 rule: a cell
  with `,`, `"`, `\r` or `\n` goes into `"…"` and each `"` becomes `""`. Null and the empty text
  give an empty cell.
- `eventCsvLine` cells: `id`, `recordedAt` with 3 decimals (cut, not rounded) and `Z`, `database`,
  `actorId`, `actorRole`, `ip`, `device`, `action`, `objectType`, `objectId`, `reason`, `orderNo`,
  `requestId`, `oldValueText`, `newValueText`.

- [ ] **Step 1: Write the failing tests**

  `apps/api/test/audit-view-csv.unit.test.ts`:

  - `TC-R1-28-46: the CSV cells follow RFC 4180`: `csvCell` of `abc`, `a,b`, `say "hi"`,
    `line1\nline2`, `a\r\nb`, `a\rb`, `''`, `null`, `' x '`, `"` gives `abc`, `"a,b"`,
    `"say ""hi"""`, `"line1\nline2"`, `"a\r\nb"`, `"a\rb"`, `''`, `''`, `' x '`, `""""`.
    `csvLine(['abc', null, 'a,b'])` is `abc,,"a,b"\r\n`.
  - `TC-R1-28-47: a cell that starts with a formula sign gets a leading quote mark`: `=1+1` →
    `'=1+1`; `+91 98300 00000` → `'+91 98300 00000`; `-5` → `'-5`; `@SUM(A1)` → `'@SUM(A1)`; `＠cmd`
    → `'＠cmd`; `=HYPERLINK("http://evil.example","x")` →
    `"'=HYPERLINK(""http://evil.example"",""x"")"`; `=a,b` → `"'=a,b"`; `=` → `'=`; `-` → `'-`;
    `a=b` → `a=b`; `'=1` → `'=1`; ` =1` → ` =1`; `１` → `１`; `－1` → `'－1`; `＝1` → `'＝1`; `＋1` →
    `'＋1`; `\tx` → `'\tx`; `\rx` → `"'\rx"`.
  - `TC-R1-28-48: a row with JSON values and Bengali text`: `eventCsvLine` with `oldValueText`
    `{"a": "=1"}`, `newValueText` `"-x"`, `reason` `শেখ রহমান, Sk. Rahaman`, `ip` `2001:db8::1`: the
    cells are `"{""a"": ""=1""}"`, `"""-x"""`, `"শেখ রহমান, Sk. Rahaman"` (the same UTF-8 bytes) and
    `2001:db8::1`. `Buffer.from(csvFileStart(EVENT_CSV_HEADER))` starts with the bytes `EF BB BF`,
    then
    `id,recorded_at,database,actor_id,actor_role,ip,device,action,object_type,object_id,reason,order_no,request_id,old_value,new_value\r\n`.

  `apps/api/test/audit-view-filter.unit.test.ts` (support tests; each value of TC-R1-28-13 to
  TC-R1-28-18, TC-R1-28-20, TC-R1-28-21 and TC-R1-28-34 as a table test):

  - `R1-28 support: the time rules` (each bad value of TC-R1-28-15 gives `null`; `2026-12-08T00:00+05:30`
    gives `2026-12-07T18:30:00.000Z`; 31 days is valid, 31 days + 1 ms is `null`; 1 ms is valid;
    only `from` is `null`; the default range at `T0`).
  - `R1-28 support: the text rules and their limits` (the values of TC-R1-28-17 and TC-R1-28-20; the
    NFD text of `আবেদন-১` gives the NFC text).
  - `R1-28 support: an unknown key and a repeated key give null` (`sort`, `orderBy`, `table`,
    `column`, `host`, `database`, `fields`, `offset`, `include`; `actorRole` as an array).
  - `R1-28 support: the limit rule` (the values of TC-R1-28-18).
  - `R1-28 support: the keys of the other source give null` (D7).
  - `R1-28 support: the export query takes no limit and no cursor`.
  - `R1-28 support: parseEventId` (the values of TC-R1-28-34).
  - `R1-28 support: filterRecord and exportFileName` (the `filter` objects of TC-R1-28-40; the file
    name of TC-R1-28-42; `audit-changes-central-…` for source change).

  `apps/api/test/audit-view-cursor.unit.test.ts`:

  - `R1-28 support: a cursor goes there and back`; `a changed payload, a changed check, another
    digest, a cursor of R1-08 and a text of 401 characters give null` (the values of TC-R1-28-19).

  `apps/api/test/audit-view-json-body.unit.test.ts`:

  - `R1-28 support: a raw JSON text keeps each digit`: `jsonObjectText({ id: '702' }, { newValue:
    '{"amount": 9007199254740993}' })` is `{"id":"702","newValue":{"amount": 9007199254740993}}`.
    A raw `null` gives `"oldValue":null`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter api exec vitest run test/audit-view-csv.unit.test.ts test/audit-view-filter.unit.test.ts test/audit-view-cursor.unit.test.ts test/audit-view-json-body.unit.test.ts`

  Expected: FAIL: the module `../src/audit-view/csv.js` (and the 3 others) is not found.

- [ ] **Step 3: Commit** `test(red): R1-28 filter, cursor, CSV writer and JSON body`

- [ ] **Step 4: Write the code** (the 4 files, with the interfaces and the rules above; no file
  imports NestJS or a database).

- [ ] **Step 5: Run the tests** Run: the command of Step 2. Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 filter parser, cursor, CSV writer and JSON body`

---

### Task 4: Module, 4 routes with markers, test world

**Files:**

- New: `apps/api/src/audit-view/audit-view.module.ts`, `audit-view.controller.ts`,
  `audit-view.service.ts`, `audit-databases.ts`
- Change: `apps/api/src/groups.ts` (admin list: add `AuditViewModule`)
- New: `apps/api/test/audit-view-world.ts`, `apps/api/test/audit-view-routes.test.ts`
- New: `packages/repo-tests/src/audit-view-sql.test.ts`

**Interfaces:**

```ts
// audit-view.controller.ts
@Controller('admin/v1/audit')
export class AuditViewController {
  @Get('events')     @RequirePermission('audit.read', { kind: 'all' })   list(@Req() req, @Res() res): Promise<void>;
  @Get('events/:id') @RequirePermission('audit.read', { kind: 'all' })   detail(@Req() req, @Param('id') id: string, @Res() res): Promise<void>;
  @Get('export')     @RequirePermission('audit.export', { kind: 'all' }) export(@Req() req, @Res() res): Promise<void>;
  @Get('chains')     @RequirePermission('audit.read', { kind: 'all' })   chains(@Req() req, @Res() res): Promise<void>;
}

// audit-databases.ts
export const AUDIT_READ_POOL_MAX = 4;
export const AUDIT_DRIVE_POOL_MAX = 2;
export interface AuditSourceDb { name: string /* 'central' or the drive code */; driveCode: string | null; db: Kysely<unknown> }
@Injectable()
export class AuditReadDatabases implements OnModuleDestroy {
  // The codes for the answer: ['central', ...ready drive codes in "C" order].
  names(): Promise<string[]>;
  // 'central': the central read pool. A ready drive code: its pool. If not: undefined.
  resolve(db: string): Promise<AuditSourceDb | undefined>;
  ready(): Promise<AuditReadDatabase[]>;   // readReadyAuditDatabases(central read pool)
  onModuleDestroy(): Promise<void>;        // closes each pool
}

// apps/api/test/audit-view-world.ts (test support)
export function useAuditViewWorld(): AuditViewWorld;  // on useStaffWorld; M at T0; the accounts of dashboard-world.ts and SA2
export interface AuditViewWorld {
  /* the staff world */ w; m: ApiApp; accounts: { SA1, SA2, SB, PA1, PA2, PU1, PU4 };
  resetAudit(): Promise<void>;                               // D16: empty the audit tables, sequences >= 1,000,000
  seedEvents(db: 'central' | string, rows: SeedEvent[]): Promise<void>;   // then audit_link, except rows with unlinked: true
  seedChanges(db: 'central' | string, rows: SeedChange[]): Promise<void>;
  seedBulk(db: string, options: { firstId: number; count: number; from: string; to: string; newValueBytes?: number; roleEvery?: number }): Promise<void>; // generate_series, unlinked
  seedChecks(rows: SeedCheck[]): Promise<void>;              // audit_chain_check rows
  seedAE(): Promise<void>; seedAD(): Promise<void>; seedINJ(): Promise<void>;
  addClosedDrive(code: 'kpc26'): Promise<void>;              // a ready registry row with a closed port
  dbNow(): Promise<Date>;                                    // select now() of the central database
  listen(): Promise<{ origin: string; close(): Promise<void> }>;   // a real listener for the stream tests
}
```

The test world: the ready drives are `kpsi26` and `wbpc26`; `wbps26` is `creating`; `wbx26` is
`failed`; each other registry row of the staff world is `failed` (as `apps/api/test/dashboard-world.ts`
does for `drive_a` and `drive_b`). The seed helpers follow `emptyAuditTables` of
`packages/audit/test/support/audit-reset.ts` (the superuser, the guard off, `set
session_replication_role = replica`). They set `db_user` (`prb_app`), `txid` and `recorded_at` in
each row. They are in `apps/api/test/` only.

- [ ] **Step 1: Write the failing tests**

  `apps/api/test/audit-view-routes.test.ts`:

  - `TC-R1-28-02: each audit route has exactly 1 permission marker and the method GET`: from
    `StaffRouteCheck.routes()`: `GET /admin/v1/audit/events`, `GET /admin/v1/audit/events/:id` and
    `GET /admin/v1/audit/chains` have exactly the marker `audit.read` with `{ kind: 'all' }`. `GET
    /admin/v1/audit/export` has exactly `audit.export` with `{ kind: 'all' }`. No route below
    `/admin/v1/audit` has `@Public()` or `@StaffSession()`. No route below `/admin/v1/audit` has a
    method other than `GET`. `routeProblems` of all routes gives `[]`.
  - `TC-R1-28-04: a request with no valid session gets 401 and no data`: with `AE`, for each of the
    4 requests (`/events?db=central`, `/events/101`, `/export?<R4>`, `/chains`) and each of (a) no
    cookie, (b) only `__Host-prb_staff_pending` of `SA1` after step 1, (c) the pending token in
    `__Host-prb_staff`, (d) the session token of `SA1` in `Authorization: Bearer`: `expectError(res,
    401, 'unauthorized')`. No body has `"id"`, `203.0.113.`, `ANITA ROY`, `শেখ রহমান` or `central,`.
    No answer has `Content-Disposition`. The audit counts do not change.
  - `TC-R1-28-05: a staff member without the permission gets 403, and no grant can give it`: (a)
    `PU1` and `PU4` send the 4 requests: each `expectError(res, 403, 'forbidden')`; no body has
    `audit.read`, `audit.export` or an event value. (b) `SA1` sends `POST
    /admin/v1/staff/:id/permissions` for `PU1` with `audit.read` and then `audit.export`, no drive,
    a reason: each `expectError(res, 422, 'permission_not_allowed')`; `staff_permission_grant` has
    no new row. No event with an `action` that starts with `audit.` is written.
  - `TC-R1-28-07: a session before the password change gets 403 password_change_required`: `PA2`
    sends the 4 requests: each `expectError(res, 403, 'password_change_required')`. No read event.

  `packages/repo-tests/src/audit-view-sql.test.ts`:

  - `TC-R1-28-03: the audit view makes no SQL text from a request value`: the scan reads each `.ts`
    file of `apps/api/src/audit-view/` and `packages/audit/src/read/`. Each folder has 1 file or
    more (the test fails when a folder is empty or absent). No file has `sql.raw(`, `sql.lit(`,
    `sql.join(`, `sql.ref(`, `sql.id(` or `sql.table(`. No file has a template literal or a `+`
    expression that contains `select `, `from audit_`, `where ` or `order by ` (case-insensitive)
    outside a `` sql` `` tag. No file of `apps/api/src/audit-view/` except `audit-databases.ts` has
    `openPool(` or `openDatabase(`. In `audit-databases.ts`, each `openPool(` call has `null` or a
    value of `readReadyAuditDatabases` as its first argument (the test reads the source text: the
    file has no `req`, no `query` and no `filter` name). No file has `process.env`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter api exec vitest run test/audit-view-routes.test.ts && pnpm --filter @prb/repo-tests exec vitest run src/audit-view-sql.test.ts`

  Expected: FAIL. The 4 routes are not in `StaffRouteCheck.routes()`. Each request gives `404` in
  place of `401` or `403`. The folder `apps/api/src/audit-view/` has only the 4 pure files and
  `audit-databases.ts` is absent (the scan test names it).

- [ ] **Step 3: Commit** `test(red): R1-28 audit routes, access and SQL scan`

- [ ] **Step 4: Write the code**

  - `AuditReadDatabases`: `runtime.openPool(null, AUDIT_READ_POOL_MAX)` for central, made at the
    first use. `resolve(db)`: `central` gives the central pool; if not, read
    `readReadyAuditDatabases` and find the row with `driveCode === db`; no row gives `undefined`; a
    row gives the pool of the key `<database>|<host>|<port>` (`runtime.openPool({ host, port,
    database }, AUDIT_DRIVE_POOL_MAX)`), kept in a `Map`. Close each pool whose key is not in the
    ready list.
  - `AuditViewModule`: `controllers: [AuditViewController]`, `providers: [AuditViewService,
    AuditReadDatabases]`. It uses the global `STAFF_RUNTIME` and `LOGGER`, as
    `apps/api/src/dashboard/dashboard.module.ts`.
  - The controller with the 4 routes and the markers. In this task, each service method throws `new
    InternalServerErrorException()` after the guard. Tasks 5 to 7 replace each one.
  - Add `AuditViewModule` to the admin list of `apps/api/src/groups.ts`.

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then `pnpm --filter api exec vitest run test/staff-routes.test.ts`.

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 audit view module with 4 guarded routes`

---

### Task 5: List and detail of the events

**Files:**

- Change: `apps/api/src/audit-view/audit-view.service.ts`, `audit-view.controller.ts`
- New: `apps/api/test/audit-view-list.test.ts`, `audit-view-input.test.ts`,
  `audit-view-paging.test.ts`, `audit-view-detail.test.ts`

**Interfaces:**

```ts
// audit-view.service.ts
export interface AuditCall { actor: StaffActor; auditOf: (action: AuditAction) => AuditContext; requestId: string }
// (make AuditCall from the request as callOf() of apps/api/src/dashboard/dashboard.controller.ts)
export class AuditViewService {
  // The JSON text of { range, databases, items, nextCursor }.
  list(call: AuditCall, query: unknown): Promise<string>;
  // The JSON text of the detail.
  detail(call: AuditCall, idText: string, query: unknown): Promise<string>;
}
```

Flow of `list`:

1. `parseListQuery(query, runtime.now())`. `null`: `throw new BadRequestException()` (the filter of
   `@prb/http` gives `{ error: 'bad_request', requestId }`).
2. `cursor` given: `decodeAuditCursor(cursor, filterDigest(filter))`. `null`: `400`.
3. `databases.resolve(filter.db)`. `undefined`: `throw new CodedHttpException(404,
   'drive_not_found')`.
4. Read `limit + 1` rows from the source pool with `listAuditEvents` (source `event`). More than
   `limit` rows: `nextCursor` = the cursor of row number `limit`; if not, null.
5. `withAudit(runtime.db, { ...call.auditOf('audit.list_read'), objectType: 'audit_event', objectId:
   null, newValue: { filter: filterRecord(filter), limit, page: cursor === null ? 'first' : 'next',
   returned } }, async () => undefined)`.
6. Give the body. An item: `id`, `database` (= `filter.db`), `recordedAt` (3 decimals, cut), `actorId`,
   `actorRole`, `action`, `objectType`, `objectId`, `ip`, `device`, `reason`, `orderNo`,
   `requestId`, `linked`. `range`: `{ from, to }` as `toISOString()`. `databases`:
   `databases.names()`.

Flow of `detail`: `parseEventId` and `parseDetailQuery` (`null`: `400`), `resolve` (`404
drive_not_found`), `findAuditEvent` (`undefined`: `throw new CodedHttpException(404,
'audit_event_not_found')`), then `withAudit` with `audit.event_read`, `objectType` `'audit_event'`,
`objectId` `` `${db}:${id}` ``, no `newValue`. The body is `jsonObjectText(fields, { oldValue:
row.oldValueText, newValue: row.newValueText })`. `fields` has the item keys and `seq`, `prevHash`,
`hash`, `linkedAt`, `dbUser`, `txid`.

Errors: wrap each method as `guarded()` of `apps/api/src/dashboard/dashboard.service.ts`. An
`HttpException` passes. An error of a drive pool with `isUnavailable(error)` true: 1 log line
`{ event: 'audit_view_database_unavailable', driveCode, requestId, ...errorFields(error) }` and
`throw new CodedHttpException(503, 'audit_database_unavailable')`. Each other error: 1 log line
`{ event: 'audit_view_read_error', ...errorFields(error), accountId, requestId }` and `throw new
InternalServerErrorException()`. No log line has a filter value, a row value, a URL or a host.

The controller sends the text: `res.status(200).set('Cache-Control', 'no-store').type('application/json').send(text)`.

- [ ] **Step 1: Write the failing tests**

  Each test uses `useAuditViewWorld()`, `resetAudit()` and the seeds of the test-case file. `R4` is
  `from=2026-12-08T06:00:00.000Z&to=2026-12-08T10:00:00.000Z`. `ids(res)` is `res.body.items.map((i)
  => i.id)`.

  `apps/api/test/audit-view-list.test.ts`:

  - `TC-R1-28-09: the list gives the fields of each event`: `AE` and `AD`; `GET
    /admin/v1/audit/events?db=central&<R4>`: `200`; `cache-control` is `no-store`; `range` equals
    `{ from: '2026-12-08T06:00:00.000Z', to: '2026-12-08T10:00:00.000Z' }`; `databases` equals
    `['central', 'kpsi26', 'wbpc26']`; `ids` equals `['105', '104', '103', '102', '101']`; the item
    102 equals `{ id: '102', database: 'central', recordedAt: '2026-12-08T08:00:00.000Z', actorId:
    id(SA1), actorRole: 'super_admin', action: 'staff.role_change', objectType: 'staff', objectId:
    id(PU1), ip: '203.0.113.8', device: 'prb-test/1.0', reason: 'Order 12/2026', orderNo:
    'PRB/12/2026', requestId: null, linked: true }`; no item has `oldValue` or `newValue`;
    `nextCursor` is `null`.
  - `TC-R1-28-10: the default range is the last 24 h`: seeds 201 (`T0` − 24 h), 202 (`T0` − 24 h −
    1 ms), 203 (`T0` − 1 ms); no `from`, no `to`: `range` equals `{ from:
    '2026-12-07T10:00:00.000Z', to: '2026-12-08T10:00:00.000Z' }`; the ids of the seeds in the
    answer are `['203', '201']`.
  - `TC-R1-28-11: the actor filters compare exactly`: (a) `actorRole=prb_admin` → `['101']`; (b)
    `system` → `['104']`; (c) `anonymous` → `['105']`; (d) `actorId=<id(PA1)>` → `['101']`; (e) the
    id in capital letters → `200` and `[]`; (f) `actorId=audit-chain-check` → `['104']`.
  - `TC-R1-28-12: the action and object filters compare exactly and are joined with AND`: (a)
    `action=staff.role_change` → `['102']`; (b) `action=staff` → `[]`; (c)
    `objectType=staff&objectId=<id(PU1)>` → `['102']`; (d) `objectType=drive` → `['101']`; (e)
    `objectType=candidate&objectId=<C2>` → `['105']`; (f)
    `actorRole=super_admin&action=dashboard.statistics_read` → `200`, `[]`, `nextCursor` null.
  - `TC-R1-28-13: from is in the range and to is not, with an IST offset`: seeds 301 to 304;
    `from=2026-12-08T00:00%2B05:30&to=2026-12-09T00:00%2B05:30` and then
    `from=2026-12-07T18:30:00.000Z&to=2026-12-08T18:30:00.000Z`: both `['303', '301']` and `range`
    `{ from: '2026-12-07T18:30:00.000Z', to: '2026-12-08T18:30:00.000Z' }`.
  - `TC-R1-28-14: a range of 31 days is the maximum`: (a) `from=2026-11-07T10:00:00.000Z&to=2026-12-08T10:00:00.000Z`
    → `200` with the 5 ids; (b) `from=2026-11-07T09:59:59.999Z` → `expectError(res, 400,
    'bad_request')`; (c) `from=2026-11-07T15:30%2B05:30&to=2026-12-08T15:30%2B05:30` → `200`, the
    same ids as (a).
  - `TC-R1-28-23: the list of a drive database`: `db=kpsi26&<R4>` → `['2', '1']`, each item
    `database` `'kpsi26'`, the item 2 `action` `'application.file_link_issued'`; `db=wbpc26&<R4>` →
    `200`, `[]`, `nextCursor` null.
  - `TC-R1-28-24: the db value never opens a database that is not a ready drive`: `wbps26`,
    `wbx26`, `zz99`, `prb_central`, `postgres`, `template1` → `expectError(res, 404,
    'drive_not_found')`; `KPSI26`, `kpsi26;`, `..%2Fcentral`, `a` + 53 × `b`, the empty text →
    `expectError(res, 400, 'bad_request')`. After the requests, `pg_stat_activity` has no row with
    `usename = 'prb_app'` and `datname` of `postgres`, `template1` or the database of `wbps26` or
    `wbx26`. No read event.
  - `TC-R1-28-26: an empty table and the databases list`: no seed; `db=wbpc26&<R4>` and
    `db=central&<R4>`: both `200`, `items` `[]`, `nextCursor` null, `databases` `['central',
    'kpsi26', 'wbpc26']`.
  - `TC-R1-28-40: each list read writes 1 central event with the filter`: `SA1` from `IPA` with
    `UA`; (a) `db=central&<R4>&actorRole=prb_admin`; (b)
    `db=kpsi26&<R4>&objectType=application&objectId=A-0001&limit=10`. Exactly 2 new central
    `audit_event` rows, 0 new central `audit_change` rows, 0 new rows in the audit tables of
    `kpsi26`. (a): `action` `audit.list_read`, `object_type` `audit_event`, `object_id` null,
    `expectActor(row, SA1, IPA)`, `request_id` equal to the `x-request-id` header, `new_value` equals
    `{ filter: { db: 'central', from: '2026-12-08T06:00:00.000Z', to: '2026-12-08T10:00:00.000Z',
    actorRole: 'prb_admin' }, limit: 50, page: 'first', returned: 1 }`. (b): `new_value` equals
    `{ filter: { db: 'kpsi26', from: '2026-12-08T06:00:00.000Z', to: '2026-12-08T10:00:00.000Z',
    objectType: 'application', objectId: 'A-0001' }, limit: 10, page: 'first', returned: 1 }`.
  - `TC-R1-28-45: the read events show in the list and the chain stays correct`: `AE`; the range is
    `from` = `dbNow()` − 2 h, `to` = `dbNow()` + 1 h; send the list 2 times. The first item of the
    second answer has `action` `'audit.list_read'` and `actorId` `id(SA1)`. The 2 read events have 2
    different `request_id` values. After `audit_link` and `checkAuditChain` of central `audit_event`
    (the calls of `packages/audit/test/`), the status is `ok`. The rows 101 to 105 are equal to
    their state before.
  - `TC-R1-28-08: a cursor gives no right after a role change`: `PA1` reads `<R4>&limit=2` (`200`, a
    `nextCursor`). `SA1` sends `PUT /admin/v1/staff/:id/role` for `PA1` with `prb_user` and a
    reason. `PA1` sends `<R4>&limit=2&cursor=<nextCursor>` with the same cookie: `expectError(res,
    403, 'forbidden')`. No new `audit.list_read` event with `actor_id` `id(PA1)` after the role
    change.

  `apps/api/test/audit-view-input.test.ts`:

  - `TC-R1-28-15: a bad time gives 400 with no technical detail`: for each `from` value of
    (`2026-12-08`, `2026-12-08T06:00:00`, `2026-02-30T06:00:00Z`, `2026-12-08T25:00:00Z`,
    `2026-12-08T06:00:00.0000Z`, `yesterday`, `1733637600000`, the empty text,
    `2026-12-08T06:00:00+05:30` with a raw `+`) with `to=2026-12-08T10:00:00.000Z`: the status is
    `400`; `Object.keys(res.body).sort()` equals `['error', 'requestId']`; `error` is
    `'bad_request'`; the body text has none of `from`, `class-validator`, `constraints`,
    `isISO8601`, `SQL`, `audit_event`, `    at `. The audit counts do not change. The log of `M` has
    no line with a PostgreSQL error code.
  - `TC-R1-28-16: the range rules`: (a) `from` = `to`; (b) `from` after `to`; (c) only `from`; (d)
    only `to` → each `400 bad_request`; (e) a range of 1 ms → `200`.
  - `TC-R1-28-17: an unknown role gives 400`: `boss`, `SUPER_ADMIN`, `super_admin%20`, the empty
    text, `super_admin,prb_admin`, and `actorRole=prb_admin&actorRole=super_admin` → each `400
    bad_request`.
  - `TC-R1-28-18: the page size is 1 to 200 and 50 by default`: `limit=1` → `200`, `['105']`,
    `nextCursor` not null; `limit=200` → `200`, 5 items; `0`, `201`, `-1`, `1.5`, `01`, `1e2`,
    `abc`, the empty text → `400 bad_request`; with 60 seed rows in `R4` and no `limit` → 50 items
    and a `nextCursor`.
  - `TC-R1-28-19: a bad cursor gives 400`: `K` = the `nextCursor` of `db=central&<R4>&limit=2`. With
    `db=central&<R4>&limit=2&cursor=<v>`: `K` with 1 payload character changed; `K` with the check
    changed; `abc.0123456789abcdef`; a `nextCursor` of `GET /admin/v1/duplicates` (seed 2 duplicate
    rows as `apps/api/test/duplicate-world.ts`, or make the cursor text with the functions of
    `apps/api/src/duplicate/cursor.ts`); 401 × `A` + `.` + 16 hex digits; the empty text → each `400
    bad_request`. `K` with `db=kpsi26`; `K` with `actorRole=prb_admin` added; `K` with
    `from=2026-12-08T05:00:00.000Z` → each `400 bad_request`. `K` with the same filter → `200`,
    `['103', '102']`.
  - `TC-R1-28-20: the maximum lengths, an empty value and a control character`: `action` of 100 `a`,
    `actorId` of 100 `x`, `objectType` of 64 `a`, `objectType=staff&objectId=` + 200 × `আ` → `200`,
    `[]`. 101 `a`, 101 `x`, 65 `a`, `objectType=Staff`, 201 × `আ`, `objectId` with `%00`, with
    `%0A`, `action=`, `actorId=` → `400 bad_request`. No status is `500`.
  - `TC-R1-28-21: the browser cannot name a sort, a table, a column, a host or a database`: with
    `<R4>` and each of `sort=actor_id`, `orderBy=id`, `table=audit_change`, `column=old_value`,
    `host=10.0.0.5`, `database=postgres`, `fields=new_value`, `limit=2&offset=2` → `400
    bad_request`. `GET /admin/v1/audit/events/101?db=central&include=hash` → `400 bad_request`.
    `pg_stat_activity` has no row with `client_addr` or a database of `10.0.0.5`, and the pools of
    `AuditReadDatabases` have only keys of ready registry rows.
  - `TC-R1-28-22: a filter value is a parameter, not SQL text`: `AE` and row 401 (`object_type`
    `drive`, `object_id` `kpsi26_x`). (a) `actorId=' or 1=1--` and (b) `action=x'); drop table
    audit_event;--` → `400 bad_request`. (c) `objectType=drive&objectId=%25' OR '1'='1`, (d)
    `objectId=kpsi%25`, (e) `objectId=kpsi26_` → `200`, `[]`. No status is `500`. `select count(*)
    from audit_event where id < 1000000` is 6, as before. The log of `M` has no line with `42601`
    or `syntax error`.

  `apps/api/test/audit-view-paging.test.ts`:

  - `TC-R1-28-27: keyset paging gives each row 1 time`: rows 501 to 507; `<R4>&limit=3` and each
    `nextCursor`: the pages are `['507', '506', '505']`, `['504', '503', '502']`, `['501']`; the
    first 2 `nextCursor` values are not null and the third is null. The 3 `audit.list_read` events
    have `page` `first`, `next`, `next` and `returned` 3, 3, 1.
  - `TC-R1-28-28: 2 rows in 1 millisecond are not lost`: rows 601 to 605; `<R4>&limit=1` and each
    `nextCursor`: 5 pages with `605`, `604`, `602`, `603`, `601`; each `recordedAt` is
    `'2026-12-08T07:00:00.000Z'`.
  - `TC-R1-28-29: a new row between 2 pages does not move the next page`: 7 rows, 1 minute apart,
    from `dbNow()` − 1 h; the range `from` = `dbNow()` − 2 h, `to` = `dbNow()` + 1 h, with the
    filter `actorRole=candidate` not used (no role filter). Page 1 with `limit=3`. Then 3 requests
    that write 3 audit events (for example 3 `GET /admin/v1/audit/events/<a seed id>`). Then page 2
    with the `nextCursor` of page 1: it has no id of page 1 and no id at or above 1,000,000 that was
    written after page 1. Then page 1 again with no cursor: its first ids are the newest events (the
    read events and the 3 new events) in the order `recorded_at` from new to old, then `id` from
    high to low. No page has an id 2 times.
  - `TC-R1-28-30: a large table is read through the index in less than 1 s`: `seedBulk('central',
    { firstId: 10001, count: 500000, from: '2026-11-08T10:00:00.000Z', to:
    '2026-12-08T10:00:00.000Z', roleEvery: 50 })` (1 row in 50 has `actor_role` `prb_admin`, the
    others `candidate`), then `analyze audit_event`.
    `from=2026-11-07T10:00:00.000Z&to=2026-12-08T10:00:00.000Z&actorRole=prb_admin&limit=200`, then
    each `nextCursor` to the end. Each answer takes less than 1000 ms (`performance.now()` around
    the request). The 50 pages give 10,000 ids, each 1 time, and each page is in the list order.
    `` sql`explain ${listAuditEventsQuery(filter, position, 201)}` `` with the filter of the request
    and the position of page 25, on the central database: no line has `Seq Scan on audit_event`.
    Test timeout: 300 s.

  `apps/api/test/audit-view-detail.test.ts`:

  - `TC-R1-28-31: the detail gives the old value, the new value and the link fields`: `GET
    /admin/v1/audit/events/102?db=central` and `GET /admin/v1/audit/events/102`: both `200`,
    `no-store`, the same body text. The body has the keys of the item of TC-R1-28-09 with the same
    values, `oldValue` `{ role: 'prb_user' }`, `newValue` `{ role: 'prb_admin' }`, `seq` equal to
    `seq::text` of row 102, `hash` and `prevHash` equal to the row and matching `^[0-9a-f]{64}$`,
    `linkedAt` matching `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`, `dbUser` `'prb_app'` and
    `txid` equal to `txid::text` of the row.
  - `TC-R1-28-32: an id belongs to 1 database`: central row `id` 1 (`staff.login`,
    `2026-12-01T00:00:00.000Z`). `/events/1?db=kpsi26` → `200`, `database` `'kpsi26'`, `action`
    `'application.draft_saved'`, `newValue` `{ step: 2 }`. `/events/1?db=central` → `200`,
    `database` `'central'`, `action` `'staff.login'`. `/events/101?db=kpsi26` → `expectError(res,
    404, 'audit_event_not_found')`.
  - `TC-R1-28-33: an unlinked event shows null link fields and the read changes no row`: row 701
    unlinked. The detail has `seq`, `hash`, `prevHash`, `linkedAt` all `null` and `linked` `false`.
    The list item 701 has `linked` `false`. After the reads, `seq` of row 701 is still null.
  - `TC-R1-28-34: the id is a bigint text with no leading zero`: `9223372036854775807` and `999999`
    → `404 audit_event_not_found`. `9223372036854775808`, `0`, `-1`, `01`, `1.0`, `1e3`, `abc`,
    `102%20`, `12345678901234567890` → `400 bad_request`. No status is `500`. The audit counts do
    not change.
  - `TC-R1-28-36: each column of the maximum length comes complete`: row 703 (`device` 512 × `আ`,
    `reason` of 1000 code points, `order_no` of 100, `action` 100 × `a`, `new_value` `{"k": "<a
    text that makes the JSON text 256 KiB>"}`). The detail has `device`, `reason`, `orderNo`,
    `action` and `newValue.k` equal to the seed values (`Buffer.compare` is 0). `<R4>&action=<100
    a>` gives the item 703 with the full `device`, `reason` and `orderNo`.
  - `TC-R1-28-37: Bengali text is exact and the object filter is an exact compare`: `AE` and row 704
    (`object_type` `application`, `object_id` `আবেদন-১` in NFC). (a) `/events/105`: `newValue`
    equals `{ name: 'শেখ রহমান' }` and `reason` equals `'ভুল তথ্য সংশোধন'` (compare the UTF-8 bytes
    with the NFC seed text). (b) `<R4>&objectType=application&objectId=<NFC text>` → `['704']`. (c)
    the same with `'আবেদন-১'.normalize('NFD')` → `['704']`. (d)
    `objectType=candidate&objectId=Sk.%20Rahaman` → `[]`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter api exec vitest run test/audit-view-list.test.ts test/audit-view-input.test.ts test/audit-view-paging.test.ts test/audit-view-detail.test.ts`

  Expected: FAIL. Each request with a valid session gives `500` (`internal_error`) from the Task 4
  method.

- [ ] **Step 3: Commit** `test(red): R1-28 list and detail of the audit events`

- [ ] **Step 4: Write the code** (`list` and `detail` with the 2 flows and the error rule above; in
  this task `source=change` gives `400`; Task 8 adds it).

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then `pnpm --filter api exec vitest run test/audit-view-routes.test.ts`.

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 list and detail of the audit events with read events`

---

### Task 6: Chain status

**Files:**

- Change: `apps/api/src/audit-view/audit-view.service.ts`, `audit-view.controller.ts`
- New: `apps/api/test/audit-view-chains.test.ts`

**Interfaces:**

```ts
// audit-view.service.ts
// The answer { anchorSource: 'none', chains: [...] } of buildChainStatus.
chains(call: AuditCall, query: unknown): Promise<AuditChainStatus>;
```

Flow: a query with 1 key or more gives `400`. Read `databases.ready()` and
`readLastChainChecks(central read pool)`. `buildChainStatus(ready, checks)`. Then `withAudit` with
`audit.chain_status_read`, `objectType` `'audit_chain'`, `objectId` null, no `newValue`. The route
reads only the central database. It opens no drive pool, reads no setting, adds no job and writes no
row of `audit_chain_check`. The answer has `Cache-Control: no-store`.

- [ ] **Step 1: Write the failing tests** (`apps/api/test/audit-view-chains.test.ts`)

  - `TC-R1-28-57: the chain status with no check row`: no row in `audit_chain_check`; `wbps26` and
    `wbx26` exist. `GET /admin/v1/audit/chains` as `SA1`: `200`, `no-store`, `anchorSource`
    `'none'`. `chains.map((c) => [c.driveCode, c.table])` equals `[[null, 'audit_event'], [null,
    'audit_change'], ['kpsi26', 'audit_event'], ['kpsi26', 'audit_change'], ['wbpc26',
    'audit_event'], ['wbpc26', 'audit_change']]`. The `database` of the first 2 entries is
    `'prb_central'`. Each entry has `lastAnchorAt` `null`, `anchorTime` `'not_recorded'` and
    `lastCheck` `null`.
  - `TC-R1-28-58: the last check of each chain`: `seedChecks` with the 4 rows of the test case (the
    database names of the registry rows). As `PA1`: central `audit_event` `lastCheck` equals
    `{ checkedAt: '2026-12-08T09:10:00.000Z', status: 'ok', reason: null, checkedRows: 510, lastSeq:
    510, firstBrokenSeq: null }`. `kpsi26` `audit_change`: `status` `'broken'`, `reason`
    `'prev_hash_mismatch'`, `firstBrokenSeq` `42`. `wbpc26` `audit_event`: `status` `'unavailable'`.
    The 3 other entries have `lastCheck` `null`. Each entry has `anchorTime` `'not_recorded'`.
  - `TC-R1-28-59: a check of a database that is not in the registry is the last entry`: 1 row
    (`prb_drive_old25`, `audit_event`, `broken`, `anchor_orphan`, `T0` − 50 min). 7 entries; the 7th
    has `database` `'prb_drive_old25'`, `driveCode` `null`, `table` `'audit_event'`, `lastAnchorAt`
    `null`, `anchorTime` `'not_recorded'`, `lastCheck.status` `'broken'`, `lastCheck.reason`
    `'anchor_orphan'`.
  - `TC-R1-28-61: the chain status needs no write-once store`: set `process.env.AUDIT_S3_ENDPOINT`
    to `http://127.0.0.1:1` and each other `AUDIT_S3_*` name of `packages/audit/src/config.ts` to a
    synthetic value before `M` starts; restore them after the test. With the rows of TC-R1-28-58:
    `200` in less than 10,000 ms; `anchorSource` `'none'`; each `lastAnchorAt` `null`; each
    `lastCheck` as TC-R1-28-58. The log of `M` has no line of the level `error`. The source text of
    each file of `apps/api/src/audit-view/` has none of `createS3AuditStore`, `readAnchors`,
    `loadAuditJobsConfig`, `AUDIT_S3_`.
  - `TC-R1-28-62: the chain status is read only`: with the rows of TC-R1-28-58, note the rows of
    `audit_chain_check` and the Redis keys of the queues `audit-chain-check` and `audit-anchor`
    (`KEYS` with the queue prefix of `packages/audit/src/jobs/`; the staff world has its own Redis).
    `SA1` sends the request 3 times. The rows of `audit_chain_check` are equal. The key lists are
    equal. Exactly 3 new `audit.chain_status_read` events.
  - `TC-R1-28-41: the detail read and the chain status read each write 1 event`: `AE`, `AD`; `PA1`
    from `IPB` sends `/events/1?db=kpsi26` and then `/chains`. 2 new central events and 0 new
    `audit_change` rows. (1) `action` `audit.event_read`, `object_type` `audit_event`, `object_id`
    `kpsi26:1`, `new_value` null, `actor_id` `id(PA1)`, `actor_role` `prb_admin`, `ip` `IPB`. (2)
    `action` `audit.chain_status_read`, `object_type` `audit_chain`, `object_id` null.
  - `R1-28 support: a query parameter on the chain route gives 400`: `/chains?db=central` →
    `400 bad_request`.

- [ ] **Step 2: Run the tests**

  Run: `pnpm --filter api exec vitest run test/audit-view-chains.test.ts`

  Expected: FAIL: `/chains` gives `500` from the Task 4 method.

- [ ] **Step 3: Commit** `test(red): R1-28 chain status`

- [ ] **Step 4: Write the code** (the flow above, with `guarded()`).

- [ ] **Step 5: Run the tests** Run: the command of Step 2. Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 chain status of the audit chains`

---

### Task 7: Export, and the error cases of all routes

**Files:**

- New: `apps/api/src/audit-view/audit-export.service.ts`
- Change: `apps/api/src/audit-view/audit-view.controller.ts`, `audit-view.module.ts`
- New: `apps/api/test/audit-view-export.test.ts`, `audit-view-export-stream.test.ts`,
  `audit-view-errors.test.ts`

**Interfaces:**

```ts
// audit-export.service.ts
export const AUDIT_EXPORT_BATCH = 1000;
export class AuditExportService {
  // Sends the CSV file to `res`. Before the first header it throws an HttpException (400, 404, 422,
  // 503, 500), and the filter of @prb/http makes the JSON answer.
  export(call: AuditCall, query: unknown, res: Response): Promise<void>;
}
```

Flow:

1. `parseExportQuery(query, runtime.now())`. `null`: `400`. `resolve(filter.db)`. `undefined`: `404
   drive_not_found`.
2. `source.db.transaction().setIsolationLevel('repeatable read').execute(async (trx) => { … })`. The
   first statement is `` sql`set transaction read only` ``.
3. `rows = countAuditEvents(trx, filter, AUDIT_EXPORT_MAX_ROWS + 1)`. `rows > AUDIT_EXPORT_MAX_ROWS`:
   `throw new CodedHttpException(422, 'export_too_large', { limit: AUDIT_EXPORT_MAX_ROWS })`.
4. `withAudit(runtime.db, { ...call.auditOf('audit.export'), objectType: 'audit_event', objectId:
   null, newValue: { filter: filterRecord(filter), fileName, rows } }, async () => undefined)`. This
   uses the staff pool, so the event commits now. The snapshot of step 3 is older than the event:
   the file does not have its own event.
5. Set the status `200` and the headers `Content-Type: text/csv; charset=utf-8`,
   `Content-Disposition: attachment; filename="<fileName>"`, `Cache-Control: no-store`,
   `X-Content-Type-Options: nosniff`. Write `csvFileStart(EVENT_CSV_HEADER)`.
6. Loop: `exportAuditEvents(trx, filter, position, AUDIT_EXPORT_BATCH)`; write the lines of the
   batch as 1 text; when `res.write` gives `false`, wait for `drain` or `close`; set `position` to
   the last row; stop when the batch has less than 1000 rows or the response emitted `close`.
7. `res.end()`. The transaction ends (commit of a read-only transaction).

An error after step 5: 1 log line `{ event: 'audit_view_export_error', ...errorFields(error),
requestId }` and `res.destroy()`. A `close` of the client is not an error: no log line of the level
`error`. An error before step 5 follows the error rule of Task 5.

- [ ] **Step 1: Write the failing tests**

  `parseCsv(text)` is a strict RFC 4180 parser in the test file (after the BOM). `csvIds(body)` are
  the first cells of the data lines.

  `apps/api/test/audit-view-export.test.ts`:

  - `TC-R1-28-49: the export gives the CSV of the filtered list`: `AE`; `GET
    /admin/v1/audit/export?db=central&<R4>` as `SA1`: `200`; `content-type` `text/csv;
    charset=utf-8`; `content-disposition` `attachment;
    filename="audit-central-20261208T060000Z-20261208T100000Z.csv"`; `cache-control` `no-store`;
    `x-content-type-options` `nosniff`; `transfer-encoding` `chunked`. The body bytes start with `EF
    BB BF`, then the header line of the notes and `\r\n`, then 5 lines with the ids `105`, `104`,
    `103`, `102`, `101`. The line of 102 is exactly
    `102,2026-12-08T08:00:00.000Z,central,<id(SA1)>,super_admin,203.0.113.8,prb-test/1.0,staff.role_change,staff,<id(PU1)>,Order 12/2026,PRB/12/2026,,"{""role"": ""prb_user""}","{""role"": ""prb_admin""}"\r\n`.
  - `TC-R1-28-50: the export guards against formulas and keeps the CSV quotes`: `INJ`; the parsed
    body has 2 data rows, each with 15 cells. Row 107: `object_id` `'-2+3`, `reason`
    `'=HYPERLINK("http://evil.example","x")`, `device` `'+1 555`, `order_no` `'@SUM(A1)`,
    `request_id` `'＠cmd`. Row 108: `reason` is `a,"b"\r\nc`. The list of the same range gives the
    values with no `'` (`objectId` `-2+3`, `reason` `=HYPERLINK("http://evil.example","x")`).
  - `TC-R1-28-51: the export limit is 100,000 rows`: (a) `seedBulk` of 100,000 rows in `R4`: `200`,
    100,000 data lines, the `audit.export` event has `new_value.rows` `100000`. (b) 1 more row:
    `422`, the body equals `{ error: 'export_too_large', limit: 100000, requestId }`, `content-type`
    starts with `application/json`, no `content-disposition`, the body text has no `id,recorded_at`,
    no new `audit.export` event.
  - `TC-R1-28-53: the export uses the list filter and refuses bad input`: `AE` and rows 501 to 507.
    (a) `csvIds` of `<R4>&actorRole=super_admin` equals the ids of all list pages of the same filter
    with `limit=2`, in order. (b) `from=yesterday&to=2026-12-08T10:00:00.000Z`; 31 days + 1 ms;
    `<R4>&limit=10`; `<R4>&cursor=<a list cursor>`; `<R4>&actorRole=boss`; `<R4>&sort=id` → each
    `400 bad_request`, `content-type` `application/json`, no CSV byte, no event.
  - `TC-R1-28-54: the export of a drive database and an empty export`: (a) `db=kpsi26&<R4>`: `200`,
    file name `audit-kpsi26-20261208T060000Z-20261208T100000Z.csv`, `csvIds` `['2', '1']`, the
    `database` cell is `kpsi26`; the event is in central with `new_value.filter.db` `'kpsi26'`; 0
    new rows in the audit tables of `kpsi26`. (b) `db=wbpc26&<R4>`: `200`, the body is exactly
    `csvFileStart(EVENT_CSV_HEADER)`; the event has `rows` `0`.
  - `TC-R1-28-42: the export event has the filter and the file name, and commits before the first
    byte`: `AE`; with `listen()` and a `node:http` client. (a)
    `db=central&<R4>&actorRole=super_admin`, read to the end: 1 new `audit.export` event with
    `new_value` equal to `{ filter: { db: 'central', from: '2026-12-08T06:00:00.000Z', to:
    '2026-12-08T10:00:00.000Z', actorRole: 'super_admin' }, fileName:
    'audit-central-20261208T060000Z-20261208T100000Z.csv', rows: 1 }`; `fileName` is the name in
    `content-disposition`; `object_type` `audit_event`; `expectActor` for `SA1`. (b) A second client
    reads the first 100 bytes and destroys the socket: at the time of the first byte, the central
    database has 1 more `audit.export` event with the same `new_value`.
  - `TC-R1-28-35: a JSON number keeps each digit in the detail and in the CSV`: row 702 with
    `new_value` `{"amount": 9007199254740993, "ratio": 0.1000000000000000055511151231257827, "fee":
    17000.00}`. The raw body text of `/events/702` (`res.text`) contains `9007199254740993`,
    `0.1000000000000000055511151231257827` and `17000.00`, and the text after `"newValue":` up to
    the end of the object is equal to `new_value::text` of the row. The `new_value` cell of row 702
    in the parsed CSV of `<R4>` is equal to `new_value::text`.

  `apps/api/test/audit-view-export-stream.test.ts` (each test uses `listen()` and `node:http`; test
  timeout 300 s):

  - `TC-R1-28-52: the export streams and holds no full file in memory`: `seedBulk` of 100,000 rows
    in `R4` with `newValueBytes: 1024`. Note `process.memoryUsage().rss` after `global.gc?.()` (`M`
    runs in the test process). Read the body with `res.pause()` / `res.resume()`: 64 KiB each 10
    ms. The first body byte comes in less than 3000 ms. The highest `rss` in the read is not more
    than the noted value + 64 MiB. The file has 100,000 data lines and 100,000 different ids. After
    the end, `pg_stat_activity` has no row with `usename = 'prb_app'` and `state = 'idle in
    transaction'`.
  - `TC-R1-28-55: a stopped download leaves no open transaction, and a second export is complete`:
    `seedBulk` of 50,000 rows in `R4`. (a) Read 10 KiB and destroy the socket. The log of `M` has no
    line of the level `error` and no line with `    at `. After 5 s, `pg_stat_activity` has no
    `prb_app` row in `idle in transaction`, and no `active` row whose `query` has `audit_event`. (b)
    The same export, read to the end: 50,000 data lines. 2 `audit.export` events, both with `rows`
    `50000`.
  - `TC-R1-28-56: the export is 1 snapshot, and 2 exports at the same time are equal`: `seedBulk` of
    50,000 rows from `dbNow()` − 1 h to `dbNow()`, and 5 rows from `2026-12-08T05:00:00.000Z` to
    `2026-12-08T05:59:59.999Z`. (a) `SA1` starts the export of `from` = `dbNow()` − 2 h, `to` =
    `dbNow()` + 1 h and reads slowly; while it streams, the test sends 100 `GET
    /admin/v1/audit/chains` requests (100 new events). The file has exactly `rows` data lines (the
    value of its event), no id 2 times, no id of the 100 new events and not the id of its own
    `audit.export` event. (b) `SA1` and `SA2` send
    `from=2026-12-08T05:00:00.000Z&to=2026-12-08T06:00:00.000Z` at the same time (`Promise.all`):
    both `200`; the 2 bodies are byte-equal; 2 `audit.export` events with `actor_id` `id(SA1)` and
    `id(SA2)`, each with `rows` `5`.

  `apps/api/test/audit-view-errors.test.ts`:

  - `TC-R1-28-06: a PRB admin reads the audit log and cannot export it`: `PA1` sends `/events?<R4>`,
    `/events/102`, `/chains` → each `200`. `/export?<R4>` → `expectError(res, 403, 'forbidden')`,
    `content-type` starts with `application/json`, no `content-disposition`, no `id,recorded_at` in
    the body. Exactly 3 new read events (`audit.list_read`, `audit.event_read`,
    `audit.chain_status_read`) and no `audit.export`.
  - `TC-R1-28-25: a drive database that does not answer gives 503 and no detail`: `addClosedDrive('kpc26')`.
    `/events?db=kpc26&<R4>`, `/events/1?db=kpc26`, `/export?db=kpc26&<R4>` → each `expectError(res,
    503, 'audit_database_unavailable')` in less than 10,000 ms; no body has `127.0.0.1`, the port
    number or `ECONNREFUSED`. The log of `M` has, for each, 1 line with `event`
    `audit_view_database_unavailable`, `driveCode` `kpc26` and the request ID; no line has
    `postgres://`, `password` or the password of the test login. No read event.
    `/events?db=central&<R4>` → `200`.
  - `TC-R1-28-43: a refused or failed read writes no audit event`: note the audit counts of central.
    Send 1 request of each failing kind: TC-R1-28-04 (a) for the 4 routes; TC-R1-28-05 (a) as `PU1`
    for the 4 routes; the export as `PA1`; `/events?from=yesterday&to=2026-12-08T10:00:00.000Z`;
    a cursor with a changed check; `/events?<R4>&db=zz99`; `/events?db=kpc26&<R4>` (with
    `addClosedDrive`); `/events/abc`; `/events/999999`; the export of 100,001 rows. The statuses are
    `401`, `403`, `403`, `400`, `400`, `404`, `503`, `400`, `404`, `422`. The audit counts of central
    do not change (the sessions are made before the counts are noted).
  - `TC-R1-28-44: a read with no audit event gives 500 and no data`: `AE`; in `withBlockedAudit` (the
    helper of `apps/api/test/staff-world.ts` that revokes `INSERT` on central `audit_event` from
    `prb_app`): `/events?<R4>`, `/events/102`, `/events?db=kpsi26&<R4>`, `/export?<R4>`, `/chains` →
    each `expectError(res, 500, 'internal_error')`; no body has `items`, `chains`, `id,recorded_at`,
    `audit_event`, `permission denied` or `insert`; no answer has `content-disposition`. The log of
    `M` has, for each, 1 line with the request ID and the error name.
  - `TC-R1-28-39: no log line has an audit value, a CSV line or a session token`: `AE` and `INJ`;
    record the log of `M`; `SA1` reads `/events?<R4>`, `/events/102`, `/events/105`,
    `/export?<R4>`, `/chains`. No log line contains `prb_user`, `শেখ রহমান`, `HYPERLINK`,
    `staff.role_change,staff` or the session token of `SA1` (`expectNoSecret` for the token).

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter api exec vitest run test/audit-view-export.test.ts test/audit-view-export-stream.test.ts test/audit-view-errors.test.ts`

  Expected: FAIL: the export gives `500` from the Task 4 method (TC-R1-28-49 to -56, -35, -42, and
  the export steps of TC-R1-28-25 and -43). TC-R1-28-06, -39 and -44 fail at their export step.

- [ ] **Step 3: Commit** `test(red): R1-28 CSV export and error cases of the audit routes`

- [ ] **Step 4: Write the code** (`AuditExportService` with the flow above; add it to the providers;
  the controller calls it).

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then `pnpm --filter api test`.

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 streamed CSV export of the audit log`

---

### Task 8: Source `change`, and the redaction with the real flows

**Files:**

- Change: `apps/api/src/audit-view/audit-view.service.ts`, `audit-export.service.ts`
- New: `apps/api/test/audit-flows-world.ts`, `apps/api/test/audit-view-change.test.ts`,
  `apps/api/test/audit-view-flows.test.ts`

**Interfaces:** no new function. `list`, `detail` and `export` use `filter.source`:

- `change`: `listAuditChanges`, `findAuditChange`, `countAuditChanges`, `exportAuditChanges`,
  `changeCsvLine`, `CHANGE_CSV_HEADER`.
- List body for `change`: each item is `jsonObjectText({ id, database, recordedAt, actorId,
  actorRole, tableName, operation, ip, device, reason, orderNo, requestId, dbUser, linked },
  { rowKey: row.rowKeyText })`. The body is built as text: `{"range":…,"databases":…,"items":[…],
  "nextCursor":…}`.
- Detail body for `change`: the item keys and `seq`, `prevHash`, `hash`, `linkedAt`, `txid`, with
  the raw members `rowKey`, `oldRow`, `newRow`.
- Read events for `change`: `objectType` `'audit_change'`; the detail `objectId` is
  `` `${db}:${id}` ``; `filter` has `source: 'change'` (D8).
- `apps/api/test/audit-flows-world.ts`: the files world of `apps/api/test/files-world.ts` with the
  admin group `M` on the same PostgreSQL and Redis (as `apps/api/test/duplicate-world.ts` makes
  `M`), and `SA1`. It gives the functions of the flows: `registerC1()`, `setAadhaar('234567890124')`,
  `createStaff('PA9')` (returns the first password), `enrolTotp('PA9')` (returns the secret and the
  10 recovery codes), `uploadJpeg()` (returns the signed URL and the bytes `B`), and `secrets()`
  (each kept secret value as text forms).

- [ ] **Step 1: Write the failing tests**

  `apps/api/test/audit-view-change.test.ts` (with `useAuditViewWorld()`):

  - `TC-R1-28-88: a change that a person made with SQL shows in the change source`: with
    `w.asMigrator` (the migration login), run `update staff_account set name = 'X' where id =
    <id(PU1)>` in central. The range is `from` = `dbNow()` − 1 h, `to` = `dbNow()` + 1 h.
    `/events?source=change&db=central&<range>&tableName=staff_account`: `200`; exactly 1 item with
    `operation` `'UPDATE'`, `dbUser` equal to the migration login name, `actorId` `null`,
    `actorRole` `null`, `tableName` `'staff_account'`, and `rowKey` an object. The same with
    `&rowId=<id(PU1)>` gives the same item; with `&rowId=x` gives `[]`. `tableName=Staff;--` →
    `400 bad_request`. `operation=MERGE` → `400 bad_request`. `source=change&action=staff.login` →
    `400 bad_request`. `/events?db=central&<range>` (no `source`): no item has the key `tableName`,
    and each item has the key `action`. The read event of the first request has `object_type`
    `audit_change` and `new_value.filter` equal to `{ db: 'central', from, to, source: 'change',
    tableName: 'staff_account' }`.
  - `R1-28 support: the change export has the 16 columns of D9 and the file name audit-changes-…`.

  `apps/api/test/audit-view-flows.test.ts` (with the flows world; test timeout 120 s):

  - `R1-28 support: the secret scan finds a planted value` (the helper `expectNoneOf(texts,
    secrets)` fails for a text that has 1 of the values).
  - `TC-R1-28-38: no answer and no export has a secret of the real flows`: run the 5 flows. `SA1`
    reads, for `central` and the upload drive, with the range `dbNow()` − 1 h to `dbNow()` + 1 h:
    each list page (`limit=200`), the detail of each item, and the export. `expectNoneOf` over each
    raw body and each CSV body with: `234567890124`; `2345 6789 0124`; the Aadhaar ciphertext of
    `candidate_profile` as base64, hex and `\x` + hex; `$argon2id$`; the first password of `PA9`;
    the TOTP secret; each recovery code with and without `-`; the session token and the pending
    token of each sign-in of the flows; each OTP code that the fake SMS port got; `X-Amz-Signature`;
    `X-Amz-Credential`; the signed upload URL; the base64 and the hex of `B`. Each
    `profile.aadhaar_set` detail has `newValue` equal to `{ aadhaar: { redacted: true, changed:
    true } }`.
  - `TC-R1-28-87: the change source shows the redaction markers of the triggers`: after the same
    flows, `SA1` reads `/events?source=change&db=central&<range>` (each page), the detail of each
    item (`/events/:id?source=change&db=central`) and `/export?source=change&db=central&<range>`.
    Each item has the keys `tableName`, `operation` and `rowKey`. Each detail has the keys `oldRow`
    and `newRow`. In each detail of `staff_account` with a `newRow`: `newRow.password_hash` and
    `newRow.totp_secret_enc` are `null` or an object with `redacted` `true` and a boolean `changed`.
    The same for `newRow.code_hash` of `staff_recovery_code` and `newRow.aadhaar_ciphertext` of
    `candidate_profile`. `expectNoneOf` with the list of TC-R1-28-38 over each body and the CSV. The
    count of new `audit.*` events is equal to the count of requests, and each has
    `new_value.filter.source` `'change'` (list and export) or `object_type` `audit_change` (detail).

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter api exec vitest run test/audit-view-change.test.ts test/audit-view-flows.test.ts`

  Expected: FAIL: `source=change` gives `400` (TC-R1-28-87, TC-R1-28-88). TC-R1-28-38 can pass now,
  because the write path makes the redaction; this is correct. The support test of the secret scan
  shows that the scan can fail.

- [ ] **Step 3: Commit** `test(red): R1-28 change source and redaction with the real flows`

- [ ] **Step 4: Write the code** (the `change` branch in `list`, `detail` and `export`).

- [ ] **Step 5: Run the tests**

  Run: `pnpm --filter api test && pnpm --filter @prb/repo-tests test`

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 database changes as a second source of the audit view`

---

### Task 9: Console functions

**Files:**

- Change: `apps/console/lib/navigation.ts`, `apps/console/lib/messages.ts`,
  `apps/console/lib/admin-api.server.ts`
- New: `apps/console/lib/audit-view.ts`, `apps/console/lib/json-text.ts`
- New: `apps/console/test/audit-view.test.ts`, `audit-json-text.test.ts`, `audit-api.test.ts`
- Change: `apps/console/test/navigation.test.ts`, `apps/console/test/boundaries.test.ts` (only if
  it has a list of files)

**Interfaces:**

```ts
// lib/navigation.ts
export const BUILT_FUNCTIONS = ['dashboard', 'drives', 'audit'] as const;

// lib/audit-view.ts (pure; imports allows() from '@prb/staff/catalogue' as navigation.ts does)
export const AUDIT_ROLES: readonly string[];            // the 7 values of ACTOR_ROLES, as text (no import of @prb/audit)
export interface AuditFormValues {
  db: string; fromIst: string; toIst: string; actorId: string; actorRole: string;
  action: string; objectType: string; objectId: string; source: 'event' | 'change';
}
export function canExport(me: StaffMe): boolean;        // allows(role, grants, 'audit.export', { kind: 'all' })
export function istInputToQuery(value: string): string | null;   // '2026-12-08T15:30' -> '2026-12-08T15:30:00.000+05:30'
export function queryToIstInput(iso: string): string | null;     // an ISO time with an offset -> 'YYYY-MM-DDTHH:MM' in IST
export function formatIst(iso: string): string;                  // '8 Dec 2026, 12:30:00 IST'
export function defaultFormRange(now: Date): { fromIst: string; toIst: string };
export function validateAuditForm(values: AuditFormValues): { field: string; message: string }[];
// The query of the console URL: only the values that are not empty; from/to with +05:30.
export function auditPageQuery(values: AuditFormValues, extra?: { limit?: string; cursor?: string }): URLSearchParams;
// The known parameters of a console URL (1 value each; each other key is dropped). null: a bad value.
export function readAuditPageQuery(params: URLSearchParams): { values: AuditFormValues; limit: string | null; cursor: string | null } | null;
// The query for the admin group: source change sends action as operation, objectType as tableName, objectId as rowId.
export function auditApiQuery(page: { values: AuditFormValues; limit: string | null; cursor: string | null }): URLSearchParams;
export interface ValueRow { field: string; oldText: string; newText: string; changed: boolean; oldLang?: 'bn'; newLang?: 'bn' }
export function valueRows(oldJson: string | null, newJson: string | null): ValueRow[];
export function actorRoleLabel(role: string | null): string;
export function chainStatusLabel(status: string | null): string;       // null: 'No data'
export function databaseLabel(db: string): string;                     // 'central' -> 'Central'
export type AuditMessage = { kind: 'heading'; text: string } | { kind: 'text'; text: string };
export function auditMessage(status: number, code: string | null, db: string): AuditMessage;

// lib/json-text.ts (pure)
// The members of the top level of a JSON object text, in the order of the text. null: not an object.
export function objectMembers(text: string): { key: string; raw: string }[] | null;
export function compactJson(raw: string): string;   // removes white space outside strings
// 'null' | 'string' | 'number' | 'boolean' | 'object' | 'array'
export function jsonKind(raw: string): string;

// lib/admin-api.server.ts
export function getAuditEvents(query: URLSearchParams, forward: Forward): Promise<Loaded<AuditListAnswer>>;
// The detail as text members (each digit stays): fields is the parsed body with no oldValue/newValue.
export function getAuditEvent(query: { db: string; id: string; source: 'event' | 'change' }, forward: Forward): Promise<Loaded<{ fields: AuditDetailFields; oldJson: string | null; newJson: string | null }>>;
export function getAuditChains(forward: Forward): Promise<Loaded<AuditChainAnswer>>;
export type AuditExportOpened =
  | { status: 'ok'; contentType: string; contentDisposition: string; body: ReadableStream<Uint8Array> }
  | { status: 'too_large' } | { status: 'bad_request' } | { status: 'unauthorized' }
  | { status: 'forbidden' } | { status: 'not_found' } | { status: 'unavailable' };
export function openAuditExport(query: URLSearchParams, forward: Forward, signal: AbortSignal): Promise<AuditExportOpened>;
```

Rules with exact values:

- `Loaded<T>` of this file has no state for `400` and `503`. Add the statuses `bad_request` and
  `database_unavailable` to the union only for the 2 audit functions that need them (a new type
  `AuditLoaded<T> = Loaded<T> | { status: 'bad_request' } | { status: 'database_unavailable' }`).
  Do not change the answer of an existing function.
- `openAuditExport`: the time limit is for the answer headers only (`ADMIN_API_TIMEOUT_MS`), not for
  the body. `status: 'ok'` only when the status is `200`, `Content-Type` is exactly `text/csv;
  charset=utf-8` and `Content-Disposition` matches `^attachment;
  filename="audit-(changes-)?[a-z0-9_]{1,53}-\d{8}T\d{6}Z-\d{8}T\d{6}Z\.csv"$`. If not,
  `unavailable`. `signal` aborts the call to the admin group.
- `validateAuditForm` (the messages of the notes; the field names are the form field names):
  `fromIst` not before `toIst` → "The start time must be before the end time."; more than
  2,678,400,000 ms → "The time range can be 31 days or less."; only 1 of the 2 → "Enter both a start
  time and an end time, or neither."; Object ID with no Object type → "Enter an object type with the
  object ID."; Actor ID over 100, Action over 100, Object type over 64, Object ID over 200 code
  points → "Enter `<label>` of `<n>` characters or fewer."
- `valueRows`: both texts null → `[]`. When each text that is not null is a JSON object: 1 row for
  each key of the 2 objects, in the code point order of the keys; a key that is absent or has the
  JSON value `null` shows "None"; a member that is an object with exactly the keys `redacted`
  (`true`) and `changed` (a boolean) shows "Redacted" or "Redacted (changed)"; a string shows its
  text; a number, `true` and `false` show their raw text; an object or an array shows
  `compactJson(raw)`. `changed` is `true` when the 2 compact raw texts are different, or when the
  new member is a marker with `changed` `true`. If 1 of the texts is not an object: 1 row with the
  field "Value", `compactJson` of each text ("None" for null). `oldLang` / `newLang` is `'bn'` when
  the shown text has a code point from U+0980 to U+09FF (use `langOf` of `lib/navigation.ts` if it
  has this rule).
- `AUDIT_TEXT` in `lib/messages.ts`: each text of the "Screen texts" table of the test-case file,
  and "Not recorded" (last anchor), "The audit log cannot be exported now. Try again later.",
  "Events", "Database changes", "Source", and the hint of the source field: "For database changes:
  Action is the operation (INSERT, UPDATE, DELETE or TRUNCATE), Object type is the table name and
  Object ID is the value of the row key."

- [ ] **Step 1: Write the failing tests**

  `apps/console/test/audit-view.test.ts`:

  - `TC-R1-28-63: the navigation and the export control follow the catalogue`: `consoleNavigation`
    with the `/me` answers of `SA1` and `PA1` gives the keys `['dashboard', 'drives', 'audit']`;
    `PU1` and `PU4` give `[]`; a `prb_user` with a forged active grant `audit.read` with no drive
    has no `audit`. `canExport` is `true` only for `SA1`. `vi.mock('@prb/staff/catalogue', …)` with
    a spy on `allows`: `canExport` and `consoleNavigation` call it (for `canExport`: with
    `'audit.export'` and `{ kind: 'all' }`).
  - `TC-R1-28-64: the times of the audit page are IST`: `istInputToQuery` of `2026-12-08T15:30`,
    `2026-12-08T23:59`, `2026-12-31T23:59` gives `2026-12-08T15:30:00.000+05:30`,
    `2026-12-08T23:59:00.000+05:30`, `2026-12-31T23:59:00.000+05:30`. `formatIst` of
    `2026-12-08T07:00:00.000Z`, `2026-12-08T18:29:59.999Z`, `2026-12-08T18:30:00.000Z` gives `8 Dec
    2026, 12:30:00 IST`, `8 Dec 2026, 23:59:59 IST`, `9 Dec 2026, 00:00:00 IST`.
    `defaultFormRange(new Date('2026-12-08T10:00:00.000Z'))` gives `{ fromIst: '2026-12-07T15:30',
    toIst: '2026-12-08T15:30' }`.
  - `TC-R1-28-65: the form validation gives the messages of the notes`: (a) From and To
    `2026-12-08T15:30` → "The start time must be before the end time."; (b) From `2026-11-06T15:30`,
    To `2026-12-08T15:30` → "The time range can be 31 days or less."; (c) only From → "Enter both a
    start time and an end time, or neither."; (d) Object ID `A-0001` with no Object type → "Enter an
    object type with the object ID."; (e) Action of 101 characters → "Enter Action of 100 characters
    or fewer."; (f) Object ID of 201 code points → "Enter Object ID of 200 characters or fewer.";
    (g) all fields empty → `[]`. The file `lib/audit-view.ts` imports no `.server` module (the test
    reads the import lines), so (a) to (f) make no call to `M`.
  - `TC-R1-28-66: the value table shows the old and the new value of each field`: (a) old
    `{"role":"prb_user","status":"active"}`, new `{"role":"prb_admin","status":"active"}` → rows
    `role` (`prb_user`, `prb_admin`, `true`) and `status` (`active`, `active`, `false`). (b) old
    null, new `{"step":2}` → `step` ("None", `2`, `true`). (c) old `{"aadhaar":null}`, new
    `{"aadhaar":{"redacted":true,"changed":true}}` → `aadhaar` ("None", "Redacted (changed)",
    `true`). (d) old `[1,2]`, new `"x"` → 1 row "Value" (`[1,2]`, `"x"`). (e) old `{"b":1}`, new
    `{"a":{"c":"=1"}}` → rows `a` ("None", `{"c":"=1"}`) and `b` (`1`, "None"). The same results
    with the PostgreSQL form of the texts (`{"role": "prb_user", "status": "active"}`). Each value
    is a `string`; the component test of Task 11 shows that no value is used as HTML.
  - `TC-R1-28-67: the labels and the messages are words`: `actorRoleLabel` of `candidate`,
    `prb_user`, `prb_admin`, `super_admin`, `vle_operator`, `anonymous`, `system`, `x` gives
    "Candidate", "PRB user", "PRB admin", "Super admin", "VLE operator", "No login", "System", `x`.
    `chainStatusLabel` of `ok`, `broken`, `unavailable`, `null` gives "OK", "Broken", "Not
    reachable", "No data". `databaseLabel` of `central` and `kpsi26` gives "Central" and `kpsi26`.
    `auditMessage(400, 'bad_request', 'central')` → text "The filter is not valid. Check the values
    and try again."; `(404, 'drive_not_found', …)` → heading "Drive not found"; `(404,
    'audit_event_not_found', …)` → heading "Audit event not found"; `(422, 'export_too_large', …)` →
    text "The export has more than 1,00,000 rows. Make the time range shorter or add a filter.";
    `(503, 'audit_database_unavailable', 'kpc26')` → text "The database of drive kpc26 is not
    reachable now. Try again later."; `(500, 'internal_error', …)` and `(418, 'zz_zz', …)` → text
    "The audit log cannot be shown now. Try again later.". No message text contains its code
    (`bad_request`, `drive_not_found`, `audit_event_not_found`, `export_too_large`,
    `audit_database_unavailable`, `internal_error`, `zz_zz`).
  - `R1-28 support: the page query and the API query` (`auditPageQuery` gives the parameters of
    TC-R1-28-73; `readAuditPageQuery` drops an unknown key and gives `null` for `from=yesterday`,
    `actorRole=boss` and `db=kpsi26;drop`; `auditApiQuery` for source `change` gives `operation`,
    `tableName`, `rowId`).

  `apps/console/test/audit-json-text.test.ts`:

  - `R1-28 support: objectMembers keeps the raw text of each member` (a number of 17 digits; a
    string with `\"`, `}` and `,` in it; a nested object; `null` for an array and for a text that is
    not JSON); `compactJson removes white space outside strings only`.

  `apps/console/test/audit-api.test.ts` (the pattern of `apps/console/test/admin-api-server.test.ts`):

  - `R1-28 support: the audit functions call only the 4 audit routes of ADMIN_API_URL with the
    forwarded cookie, IP address, device and request ID`.
  - `R1-28 support: getAuditEvent keeps each digit of oldValue and newValue`.
  - `R1-28 support: openAuditExport maps 200, 400, 401, 403, 404, 422, 500, 503 and no answer`, and
    `gives unavailable for another Content-Type or a Content-Disposition with a path or a new line`.

  Change `apps/console/test/navigation.test.ts` (TC-R1-24-33): `BUILT_FUNCTIONS` equals
  `['dashboard', 'drives', 'audit']`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter console exec vitest run test/audit-view.test.ts test/audit-json-text.test.ts test/audit-api.test.ts test/navigation.test.ts`

  Expected: FAIL: `../lib/audit-view` and `../lib/json-text` are not found; `getAuditEvents` is not
  an export; `BUILT_FUNCTIONS` is `['dashboard', 'drives']`.

- [ ] **Step 3: Commit** `test(red): R1-28 console functions of the audit log`

- [ ] **Step 4: Write the code** (the files and the rules above; `lib/audit-view.ts` and
  `lib/json-text.ts` read no `process.env` and import no `pg`, `kysely`, `ioredis`, `@prb/db` or
  root `@prb/staff`).

- [ ] **Step 5: Run the tests**

  Run: `pnpm --filter console test && pnpm --filter console typecheck`

  Expected: PASS (also `test/boundaries.test.ts` and `test/ui-boundary.test.ts`). After this task
  the link "Audit log" shows and its page is not there yet; Task 10 adds the page. Do not merge
  Task 9 alone.

- [ ] **Step 6: Commit** `feat: R1-28 console functions of the audit log`

---

### Task 10: Console list page and the e2e support

**Files:**

- New: `apps/console/app/audit-log/page.tsx`, `apps/console/app/audit-log/not-found.tsx`
- New: `apps/console/components/audit/AuditFilterForm.tsx`, `AuditEventTable.tsx`,
  `FocusHeading.tsx`
- New: `apps/console/e2e/admin/audit-world.ts`, `apps/console/e2e/admin/audit-pages.ts`
- New: `apps/console/e2e/admin/audit-list.spec.ts`
- New: `apps/console/test/audit-components.test.tsx`
- Change: each e2e spec of `apps/console/e2e/admin/` that counts the navigation links

**Interfaces:**

```ts
// e2e/admin/audit-world.ts (test support; uses the superuser client and the control calls of world.ts)
export interface AuditE2e {
  reset(): Promise<void>;       // D16 for central and the ready drives; kpc26 'failed'; restores the port of kpc26
                                // and `grant insert on public.audit_event to prb_app`; clock of M at T0
  seedAE(): Promise<void>; seedAD(): Promise<void>;
  seedEvents(db: string, rows: SeedEvent[]): Promise<void>;
  seedBulk(db: string, options: { firstId: number; count: number; from: string; to: string }): Promise<void>;
  seedChecks(rows: SeedCheck[]): Promise<void>;
  closeDrive(code: 'kpc26'): Promise<void>;     // state 'ready', a closed port
  revokeEventInsert(): Promise<void>;
  exportEvents(): Promise<number>;              // the count of central events with action 'audit.export'
}
export function auditWorld(world: World): AuditE2e;

// components/audit/AuditFilterForm.tsx (server component)
export function AuditFilterForm(props: {
  values: AuditFormValues; databases: string[]; errors: { field: string; message: string }[];
}): JSX.Element;
// components/audit/AuditEventTable.tsx (server component)
export function AuditEventTable(props: { items: AuditItem[]; source: 'event' | 'change'; db: string }): JSX.Element;
// components/audit/FocusHeading.tsx ('use client')
// An h2 with tabIndex -1. It takes the focus after the load when location.hash is '#' + id.
export function FocusHeading(props: { id: string; children: React.ReactNode }): JSX.Element;
```

Page rules (`app/audit-log/page.tsx`, a server page; the pattern of `app/drives/page.tsx` and
`app/drives/[code]/compare/page.tsx`):

- Title: "Audit log – WBPRB Admin Console". With an error: "Error: Audit log – WBPRB Admin Console".
  `PageHeader` with the `h1` "Audit log".
- The query has `fromIst` or `toIst` (a form submit): make the form values; `validateAuditForm`. An
  error: show the form with the `ErrorSummary` (the messages), no call to `M`. No error:
  `redirect('/audit-log?' + auditPageQuery(values) + '#results')`. A form with all text fields
  empty and the default times goes to the URL with only `from` and `to`.
- If not: `readAuditPageQuery`. `null`: the form (with the values that are valid) and the
  `ErrorSummary` with "The filter is not valid. Check the values and try again."; no call to `M`;
  the select "Database" shows "Central" and the `db` value when its form is valid.
- `getAuditEvents(auditApiQuery(page), forward)`: `ok` → the form (the times of `range` as IST), a
  `FocusHeading id="results"` "Results", a `p role="status"` with "`<n>` events shown." ("1 event
  shown." for 1), and the table or the `EmptyState` (title "No audit events", body "No audit events
  match these filters."). `bad_request` → the `ErrorSummary` text of the line above. `not_found` →
  `notFound()` (`app/audit-log/not-found.tsx`: the heading "Drive not found", the pattern of the
  not-found page of `app/drives/[code]/`). `database_unavailable` → a `Notice` (tone error) "The
  database of drive `<code>` is not reachable now. Try again later." and the form. `unauthorized` and
  `forbidden` → as `app/drives/page.tsx`. Each other state → "The audit log cannot be shown now.
  Try again later." and the request ID.
- `notice=export-too-large`: a `Notice` (tone error) with the text of `422` that takes the focus
  (the pattern of `components/StatusMessage.tsx`). `notice=export-failed`: "The audit log cannot be
  exported now. Try again later.".
- The form: `method="get"`, `action="/audit-log"`. The fields in this order: "Database" (select,
  `name="db"`), "From (IST)" (`datetime-local`, `name="fromIst"`), "To (IST)" (`name="toIst"`),
  "Actor ID", "Actor role" (select: "Any role" and the 7 labels), "Action", "Object type", "Object
  ID", "Source" (select: "Events", "Database changes", with the hint). The button "Apply filters".
  The link "Clear filters" (`href="/audit-log"`, the look of a button). Then "Export CSV" (Task 12;
  in this task the page has no export control). A link "Chain status" (`/audit-log/chains`).
- The table (`DataTable` of `@prb/ui`): the caption "Audit events"; the columns "Time", "Actor",
  "Role", "Action", "Object", "IP address", "Reason", "Details". For source `change`: "Time",
  "Database user", "Actor", "Table", "Operation", "Row key", "Details". "Details" has the link "View
  event `<id>`" to `/audit-log/event?db=<db>&id=<id>` (and `&source=change` for a change). A null
  value shows "None". A value with Bengali text has `lang="bn"`.
- Paging: "Next page" when `nextCursor` is not null (the same query with `cursor`). "First page"
  when the query has `cursor` (the same query with no `cursor`). No total count.

- [ ] **Step 1: Write the failing tests**

  `apps/console/test/audit-components.test.tsx`:

  - `R1-28 support: the filter form has a label for each field, in the order of the notes, and keeps
    the values`.
  - `R1-28 support: the event table gives a text for a null value and uses no value as HTML` (an
    `action` of `<img src=x onerror=1>` shows as text; the HTML has no `<img`).

  `apps/console/e2e/admin/audit-list.spec.ts` (project `admin`; each test starts with
  `audit.reset()`):

  - `TC-R1-28-71: a PRB admin opens the audit log from the navigation`: `AE`; the clocks at `T0`;
    `PA1` signs in; select "Audit log" in the side navigation. The URL path is `/audit-log`. The
    `h1` is "Audit log". The link has `aria-current="page"`. "Database" shows "Central"; "From
    (IST)" has the value `2026-12-07T15:30`; "To (IST)" has `2026-12-08T15:30`. The table has 5
    rows; the first row has "8 Dec 2026, 15:20:00 IST", "No login" and `account.register`. The page
    has no control with the name "Export CSV". The page has a link "Chain status".
  - `TC-R1-28-72: a staff member without the permission sees no menu entry and gets 403`: `AE`;
    `PU1` signs in. `navLinks(page)` has no "Audit log". For each of `/audit-log`,
    `/audit-log/event?db=central&id=102`, `/audit-log/chains`, `/audit-log/export?db=central`: the
    response status is `403` and the heading is "You do not have access to this page"; the body has
    no `ANITA ROY`, no `203.0.113.`, no `198.51.100.` and no `staff.role_change`.
    `expectNoAxeViolations(page)` on the `403` page.
  - `TC-R1-28-73: the filters go into the URL and the fields keep the values`: `AE`, `AD`; `SA1` on
    `/audit-log`. Choose "Database" `kpsi26`, "Actor role" "Candidate", "From (IST)"
    `2026-12-08T11:30`, "To (IST)" `2026-12-08T15:30`; type "Object type" `application` and "Object
    ID" `A-0001`; select "Apply filters". `new URL(page.url()).searchParams`: `db` `kpsi26`,
    `actorRole` `candidate`, `from` `2026-12-08T11:30:00.000+05:30`, `to`
    `2026-12-08T15:30:00.000+05:30`, `objectType` `application`, `objectId` `A-0001`; the raw URL
    has `%2B05:30`. The table has 1 row with `application.draft_saved`. Each field shows its value.
    `page.getByRole('status')` has "1 event shown.". Select "Clear filters": the URL path and query
    are `/audit-log`; the fields show the default values.
  - `TC-R1-28-74: a bad filter shows an error summary with no technical detail`: `SA1` opens
    `/audit-log?from=yesterday&to=2026-12-08T15:30:00.000%2B05:30` and then
    `/audit-log?actorRole=boss`: the status is `200`; the `ErrorSummary` has the heading "There is a
    problem" and the text "The filter is not valid. Check the values and try again."; the focus is
    in the summary; the title starts with "Error: "; the form shows. `/audit-log?db=zz99`: the
    status is `404` and the heading is "Drive not found". No page body has `bad_request`,
    `class-validator`, `    at ` or `select `.
  - `TC-R1-28-75: the paging links keep the filter`: rows 501 to 507; `SA1` opens
    `/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30&limit=3`.
    The "Details" links are `View event 507`, `506`, `505`; no "First page" link. "Next page": `504`,
    `503`, `502`. "Next page": `501` and no "Next page" link. Each URL has the `from`, `to` and
    `limit` values. "First page": `507`, `506`, `505`. No page has the text "of 7" or "7 events".
  - `TC-R1-28-78: the empty state and the error states`: (a) no row in the range: the `EmptyState`
    with "No audit events" and "No audit events match these filters."; no `table`. (b)
    `audit.closeDrive('kpc26')`, open `/audit-log?db=kpc26`: an alert `Notice` with "The database of
    drive kpc26 is not reachable now. Try again later."; choose "Database" "Central" and "Apply
    filters": the list shows. (c) `audit.revokeEventInsert()`, open `/audit-log`: "The audit log
    cannot be shown now. Try again later." and a request ID; the body has no `    at `, no `insert`,
    no `permission denied` and no `internal_error`. `expectNoAxeViolations(page)` in (a), (b), (c).

  Change each e2e spec that counts the navigation links: `SA1` and `PA1` have 1 more link ("Audit
  log").

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter console exec vitest run test/audit-components.test.tsx && pnpm --filter console exec playwright test --project admin e2e/admin/audit-list.spec.ts`
  (if the package has another script for 1 spec, use the form of `apps/console/package.json`).

  Expected: FAIL: the components are not found; `/audit-log` gives `404`.

- [ ] **Step 3: Commit** `test(red): R1-28 console list page of the audit log`

- [ ] **Step 4: Write the code** (`audit-world.ts` and `audit-pages.ts` are test support: write them
  in Step 1 with the tests; the page, the not-found page and the 3 components in this step).

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then `pnpm --filter console test:e2e`.

  Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 console audit log page with filters and paging`

---

### Task 11: Console detail page and chain page

**Files:**

- New: `apps/console/app/audit-log/event/page.tsx`, `apps/console/app/audit-log/event/not-found.tsx`,
  `apps/console/app/audit-log/chains/page.tsx`
- New: `apps/console/components/audit/AuditValueTable.tsx`, `AuditChainTable.tsx`
- New: `apps/console/e2e/admin/audit-detail.spec.ts`
- Change: `apps/console/test/audit-components.test.tsx`

**Interfaces:**

```ts
export function AuditValueTable(props: { rows: ValueRow[]; source: 'event' | 'change' }): JSX.Element;
export function AuditChainTable(props: { chains: AuditChainAnswer['chains'] }): JSX.Element;
```

Page rules:

- `/audit-log/event?db=<db>&id=<id>[&source=change]`: `db` must match `^(central|[a-z][a-z0-9_]{0,52})$`,
  `id` must match `^[1-9]\d{0,18}$`, `source` is `event` or `change`; each other key or a bad value
  → `notFound()`. `getAuditEvent`: `not_found` → `notFound()` (`event/not-found.tsx`: the heading
  "Audit event not found"). The other states as the list page.
- Title "Audit event `<id>` – WBPRB Admin Console". `h1` "Audit event `<id>`".
- A `dl` with: "Time" (`formatIst`), "Database" (`databaseLabel`), "Actor", "Role"
  (`actorRoleLabel`), "Action", "Object" (the type and the ID), "IP address", "Device", "Reason",
  "Order number", "Request ID", "Sequence", "Hash", "Hash of the record before", "Linked at",
  "Database user", "Transaction". For source `change`: "Table", "Operation" and "Row key" in place
  of "Action" and "Object". A null value shows "None".
- An `h2` "Old and new values" and the table: the caption "Old and new values"; the columns "Field",
  "Old value", "New value", "Changed"; the field cell is `th scope="row"`; "Changed" shows "Yes" or
  "No". Each value is a React text child (never `dangerouslySetInnerHTML`). A long value wraps
  (`overflow-wrap: anywhere` with the tokens that exist). No row: the text "None".
- "Back to the list": the rule of D13.
- `/audit-log/chains`: title "Audit chain status – WBPRB Admin Console"; `h1` "Audit chain status";
  the table with the caption "Audit chains" and the columns "Database", "Table", "Last anchor",
  "Last check", "Result", "Reason". "Database": "Central" for the first database, the drive code
  for a drive, the database name for an entry with no drive code that is not central. "Last anchor":
  "Not recorded". "Last check": `formatIst(checkedAt)` or "No data". "Result": `chainStatusLabel`.
  "Reason": the reason text; with `firstBrokenSeq`, add " (first broken sequence `<n>`)"; no reason:
  "None"; no check: "No data". A link "Back to the audit log".

- [ ] **Step 1: Write the failing tests**

  `apps/console/test/audit-components.test.tsx` (add):

  - `R1-28 support: the value table has th scope="row" and shows a value as text` (a value
    `<b>x</b>` shows as text; a Bengali value has `lang="bn"`).
  - `R1-28 support: the chain table shows words for each status and "Not recorded" for the anchor`.

  `apps/console/e2e/admin/audit-detail.spec.ts`:

  - `TC-R1-28-76: the detail shows the fields and the old and new values side by side`: `AE`; `SA1`
    opens `/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30&actorRole=super_admin`;
    select "View event 102". The URL path and query are `/audit-log/event?db=central&id=102`. The
    `h1` is "Audit event 102". The `dl` shows "Time" "8 Dec 2026, 13:30:00 IST", "Database"
    "Central", "Actor" `id(SA1)`, "Role" "Super admin", "Action" `staff.role_change`, "Object"
    `staff` and `id(PU1)`, "IP address" `203.0.113.8`, "Device" `prb-test/1.0`, "Reason" `Order
    12/2026`, "Order number" `PRB/12/2026`, "Request ID" "None", and the terms "Sequence" and
    "Hash". The table "Old and new values" has the column headers "Field", "Old value", "New value",
    "Changed" and the row `role`, `prb_user`, `prb_admin`, "Yes". Select "Back to the list": the URL
    has `from`, `to` and `actorRole=super_admin`, and the table has the row of 102.
  - `TC-R1-28-77: a redacted value and Bengali text`: `AE`; `SB` signs in. `…event?db=central&id=103`:
    the row `aadhaar` shows "None" and "Redacted (changed)"; `main` has no match of
    `/\d{4}\s?\d{4}\s?\d{4}/`. `…id=105`: the element with `শেখ রহমান` and the element with `ভুল
    তথ্য সংশোধন` each have `lang="bn"` and the text equal to the NFC seed text. The header shows
    `সৌরভ পাল` in an element with `lang="bn"`.
  - `TC-R1-28-80: the chain status page`: the check rows of TC-R1-28-58; `PA1` opens
    `/audit-log/chains`. The `h1` is "Audit chain status". The table has the caption "Audit chains"
    and the columns "Database", "Table", "Last anchor", "Last check", "Result", "Reason". 6 rows in
    the order of TC-R1-28-57. "Last anchor" is "Not recorded" in each row. Central `audit_event`: "8
    Dec 2026, 14:40:00 IST" and "OK". `kpsi26` `audit_change`: "Broken" and `prev_hash_mismatch
    (first broken sequence 42)`. `wbpc26` `audit_event`: "Not reachable". The 3 other rows show "No
    data" in "Last check" and "Result".
  - `R1-28 support: an unknown event shows "Audit event not found" with the status 404`
    (`…event?db=central&id=999999`; `…event?db=central&id=abc`).

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter console exec vitest run test/audit-components.test.tsx && pnpm --filter console exec playwright test --project admin e2e/admin/audit-detail.spec.ts`

  Expected: FAIL: the 2 components are not found; the 2 pages give `404`.

- [ ] **Step 3: Commit** `test(red): R1-28 console detail page and chain status page`

- [ ] **Step 4: Write the code** (the 3 page files and the 2 components).

- [ ] **Step 5: Run the tests** Run: the command of Step 2. Expected: PASS.

- [ ] **Step 6: Commit** `feat: R1-28 console audit event detail and chain status pages`

---

### Task 12: Console export route and server routes

**Files:**

- New: `apps/console/app/audit-log/export/route.ts`
- New: `apps/console/components/audit/ExportLink.tsx`
- Change: `apps/console/app/audit-log/page.tsx` (the export control and the 2 notices)
- New: `apps/console/test/audit-export-route.test.ts`
- New: `apps/console/e2e/admin/audit-export.spec.ts`, `apps/console/e2e/admin/audit-server.spec.ts`

**Interfaces:**

```ts
// app/audit-log/export/route.ts
export async function GET(request: Request): Promise<Response>;

// components/audit/ExportLink.tsx ('use client')
// A link "Export CSV" with the look of a secondary button. A second activation in 3000 ms is ignored
// (preventDefault). It has no `download` attribute.
export function ExportLink(props: { href: string }): JSX.Element;
```

Route rules (the pattern of `app/drives/[code]/versions/[version]/act/route.ts` and
`app/display/route.ts`; `proxy.ts` did the session check and the `audit.read` check before):

1. `readAuditPageQuery(new URL(request.url).searchParams)`. `null`, or a `limit` or a `cursor` in
   the query: `plainPage` with the status `400` and the text "The filter is not valid. Check the
   values and try again." No call to `M`.
2. `openAuditExport(auditApiQuery(page), forward, request.signal)`.
3. `ok`: `new Response(body, { status: 200, headers })` with `Content-Type` and
   `Content-Disposition` of `M`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
   The body is the stream of `M` (no buffer, no change of a byte).
4. `too_large`: `303` to `/audit-log?<the page query>&notice=export-too-large`. `unavailable`: `303`
   with `notice=export-failed`. `bad_request`: the `400` page of point 1. `unauthorized`: `303` to
   the path that `endedPath` gives (as the act route). `forbidden`: `plainPage` with the status
   `403` and the heading of `TEXT.noAccess`. `not_found`: `plainPage` with the status `404` and
   "Drive not found".

The list page shows `ExportLink` (after "Clear filters") only when `canExport(me)` is `true`. Its
`href` is `/audit-log/export?` + the page query with no `limit`, no `cursor` and no `notice`.

- [ ] **Step 1: Write the failing tests**

  `apps/console/test/audit-export-route.test.ts` (the pattern of
  `apps/console/test/drive-act-route.test.ts`, with a mock of `lib/admin-api.server`):

  - `R1-28 support: a bad query gives a 400 page and no call to M` (`db=kpsi26;drop`, `limit=3`,
    `sort=id`).
  - `R1-28 support: each state of openAuditExport gives its answer` (the 7 states of point 3 and 4;
    the `303` location keeps the filter).
  - `R1-28 support: the body of M goes out with no change` (a stream of 3 chunks).

  `apps/console/e2e/admin/audit-server.spec.ts` (requests with `fetch` through the origin of the
  console, as `apps/console/e2e/admin/headers.spec.ts`):

  - `TC-R1-28-68: the export route streams the CSV of M and checks the permission`: `AE`; `SA1` and
    `PA1` sign in through the console. `GET
    /audit-log/export?db=central&from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30`
    as `SA1`: `200`; `content-type` `text/csv; charset=utf-8`; `content-disposition` `attachment;
    filename="audit-central-20261208T060000Z-20261208T100000Z.csv"`; `cache-control` has `no-store`;
    the body bytes are equal to the body of `GET /admin/v1/audit/export?db=central&<R4>` of `M` for
    the same session; `transfer-encoding` is `chunked` (read it on the Next.js port 3106 if the
    one-origin server changes the header). As `PA1`: `403`, the body has "You do not have access to
    this page" and no `id,recorded_at`. As `SA1` with `db=kpsi26;drop`: `400`; `world.mRequests()`
    has no new request to `/admin/v1/audit/export`.
  - `TC-R1-28-69: each audit page has the security headers`: `AE`; `SA1`. `/audit-log`,
    `/audit-log/event?db=central&id=102`, `/audit-log/chains`: `cache-control` has `no-store`;
    `x-frame-options` is `DENY`; `content-security-policy` has a `'nonce-` in `script-src` and no
    `'unsafe-inline'` in `script-src`; no `set-cookie` header.
  - `TC-R1-28-70: an audit page with no session goes to the sign-in page`: `AE`; no cookie;
    `redirect: 'manual'`. `/audit-log?db=kpsi26` → `303`, `location`
    `/sign-in?returnTo=%2Faudit-log%3Fdb%3Dkpsi26`. `/audit-log/event?db=central&id=102`,
    `/audit-log/export?db=central`, `/audit-log/chains` → `303` to `/sign-in` with their own
    `returnTo`. No body has `staff.role_change` or `203.0.113.`. `world.mRequests()` has no request
    below `/admin/v1/audit`. `world.auditCounts()` does not change.
  - `TC-R1-28-89: the read events have the IP address and the device of the browser`: `AE`; `SA1`
    signs in through the console; the requests go to the console with `User-Agent: prb-test/1.0`.
    `GET /audit-log?db=central` and `GET /audit-log/export?db=central` with (a) `X-Forwarded-For:
    203.0.113.7`; (b) `X-Forwarded-For: 198.51.100.9, 203.0.113.7`: the new `audit.list_read` and
    `audit.export` events have `ip` `203.0.113.7` and `device` `prb-test/1.0`. (c) `X-Forwarded-For:
    1.2.3.4'; drop table audit_event--`: both requests give `400`; no status is `500`; `select
    to_regclass('public.audit_event')` is not null; no new read event; `world.mLog()` and
    `world.consoleLog()` have no line with `42601` or `syntax error`. Send the header in the way of
    the R1-24 test of the trusted proxy hop (search for `X-Forwarded-For` in
    `apps/console/e2e/admin/`).

  `apps/console/e2e/admin/audit-export.spec.ts`:

  - `TC-R1-28-79: Export CSV downloads the file of the filter, and a double activation makes 1
    download`: `AE`; `SA1` on `/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30`.
    Select "Export CSV" (`page.waitForEvent('download')`): `suggestedFilename()` is
    `audit-central-20261208T060000Z-20261208T100000Z.csv`; the file bytes are equal to the export of
    `M` for the same filter. Then note `audit.exportEvents()`, count the `download` events, and
    activate "Export CSV" 2 times with no wait (`dblclick`, and in a second run 2 × `Enter`): after
    2 s, exactly 1 download started, it is complete and byte-equal, and `audit.exportEvents()` is
    the noted value + 1. The URL is the same as before.
  - `TC-R1-28-81: an export above the limit shows a notice and no file`: `audit.seedBulk('central',
    { firstId: 10001, count: 100001, from: '2026-12-08T06:00:00.000Z', to:
    '2026-12-08T10:00:00.000Z' })`; `SA1` on the page with the filter `R4`
    (`from=…11:30:00.000%2B05:30&to=…15:30:00.000%2B05:30`). Select "Export CSV". No `download`
    event in 5 s. The page shows an alert `Notice` with "The export has more than 1,00,000 rows.
    Make the time range shorter or add a filter."; `document.activeElement` is in the notice;
    "From (IST)" has `2026-12-08T11:30` and "To (IST)" has `2026-12-08T15:30`.
  - `R1-28 support: a PRB admin has no Export CSV control` (`PA1` on `/audit-log`).

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter console exec vitest run test/audit-export-route.test.ts && pnpm --filter console exec playwright test --project admin e2e/admin/audit-server.spec.ts e2e/admin/audit-export.spec.ts`

  Expected: FAIL: the route module is not found; `/audit-log/export` gives `404`; the page has no
  "Export CSV". TC-R1-28-69 and TC-R1-28-70 fail only at their export step or pass (the proxy and
  the pages of Tasks 10 and 11 exist); the list step of TC-R1-28-89 can pass.

- [ ] **Step 3: Commit** `test(red): R1-28 console export route and server route checks`

- [ ] **Step 4: Write the code** (the route, `ExportLink`, the control and the notices on the page).

- [ ] **Step 5: Run the tests**

  Run: the command of Step 2, then `pnpm --filter console test`.

  Expected: PASS (also `test/boundaries.test.ts`: the route reads no `process.env`).

- [ ] **Step 6: Commit** `feat: R1-28 console CSV export of the audit log`

---

### Task 13: Accessibility, keyboard, language, documents

**Files:**

- New: `apps/console/e2e/admin/audit-a11y.spec.ts`
- New: `packages/repo-tests/src/audit-view-docs.test.ts`
- Change: `README.md`
- Change (only when a test of Step 1 fails): the page and component files of Tasks 10 to 12

**Interfaces:** none.

README changes:

- `## Audit log`: a new subsection "Audit log view and export (R1-28)": the 4 routes with their
  permission; the parameters and their rules; the limits (page size 1 to 200, default 50; default
  range 24 h; maximum range 31 days; export 100,000 rows; `AUDIT_EXPORT_BATCH` 1000); the 2 sources;
  the 4 read events and their `new_value`; the error codes `audit_event_not_found`,
  `export_too_large`, `audit_database_unavailable`; the log events
  `audit_view_database_unavailable`, `audit_view_read_error`, `audit_view_export_error`; the CSV
  rules (BOM, `\r\n`, the formula rule with its 10 characters); the chain status and the text "The
  time of the last anchor is not recorded in a database. The view shows 'Not recorded'."
- `### Roles and permissions`: the row `audit.export` (`super_admin` only, no grant).
- `## The admin console`: the 4 paths in the pages table, and a subsection "Routes of the audit
  log".
- `## Database operations (runbook)`: a new numbered point: the migrations central
  `0013_audit_read_index` and drive `0009_audit_read_index` make 2 indexes with a plain `create
  index`. Inserts into `audit_event` and `audit_change` wait during the build. Run the migration in
  a maintenance window when the tables are large. The admin group opens 4 more connections to the
  central database and 2 to each ready drive database that a user reads.
- The item adds no setting.

- [ ] **Step 1: Write the failing tests**

  `apps/console/e2e/admin/audit-a11y.spec.ts` (the pattern of
  `apps/console/e2e/admin/drives-a11y.spec.ts`; `THEMES`, `V1280`, `V320`, `displayCookies`,
  `expectNoAxeViolations` of `apps/console/e2e/helpers.ts`):

  - `TC-R1-28-82: axe gives 0 violations on each audit page in each theme and width`: `AE`, `AD`,
    the check rows of TC-R1-28-58. For each theme of (`light`, `dark`, `contrast`) and each width of
    (1280, 320): `/audit-log` with rows; `/audit-log?actorRole=boss` (the `ErrorSummary`);
    `/audit-log?db=wbpc26` (the empty state); `/audit-log/event?db=central&id=102`; `…id=103`;
    `/audit-log/chains`; `/audit-log?notice=export-too-large` (the `422` notice). 0 violations on
    each (42 checks).
  - `TC-R1-28-83: each step works with the keyboard alone`: `AE`; `SA1`. With `Tab`, `Shift+Tab`,
    `Enter`, `Space`, the arrow keys and typed text only: open "Audit log"; set "Actor role" to
    "Super admin"; activate "Apply filters" (the focus is then on the heading "Results"); open "View
    event 102"; activate "Back to the list"; activate "Export CSV" (1 `download` event); open "Chain
    status". The `Tab` order on `/audit-log` (the accessible names, from the top): the skip link,
    the navigation links, "Database", "From (IST)", "To (IST)", "Actor ID", "Actor role", "Action",
    "Object type", "Object ID", "Source", "Apply filters", "Clear filters", "Export CSV", "Chain
    status", the "View event" links, "Next page" (with `limit=2` so that the link shows). Each
    focused control has an outline with a computed width of `3px` and a style that is not `none`.
  - `TC-R1-28-84: the structure of the list page and the detail page`: on `/audit-log` and
    `/audit-log/event?db=central&id=102`: exactly 1 `h1`; the heading levels have no gap; exactly 1
    `header`, 1 `nav`, 1 `main` and 1 `footer` landmark; each `input` and `select` has a visible
    `label`; each `table` has a `caption` and each `thead th` has `scope="col"`; the value table has
    `th[scope="row"]` in each body row. The titles are "Audit log – WBPRB Admin Console" and "Audit
    event 102 – WBPRB Admin Console".
  - `TC-R1-28-85: nothing is cut off at 320 px with 120 % text`: `AE` and row 703; the viewport 320
    px; the text size 120 % (as the R1-24 reflow test sets it). `/audit-log`,
    `/audit-log/event?db=central&id=703`, `/audit-log/chains`: `findReflowProblems` of
    `@prb/ui/testing` gives `[]`; `document.documentElement.scrollWidth <= clientWidth`; the table
    region has `overflow-x` `auto` or `scroll`.
  - `TC-R1-28-86: the pages are English and only data has lang="bn"`: `AE`; `SA1`. On `/audit-log`
    and `/audit-log/event?db=central&id=105`: `html` has `lang="en"`; each element with `lang="bn"`
    has a text with a code point from U+0980 to U+09FF and is a data value (inside the table, the
    `dl` or the value table); the labels, the buttons and the messages have no code point from
    U+0980 to U+09FF; the page has no link or button with the name "বাংলা", "Bengali" or "Language".

  `packages/repo-tests/src/audit-view-docs.test.ts`:

  - `R1-28 docs: the README names the routes, the limits, the permission and the runbook point`:
    `README.md` contains `/admin/v1/audit/events`, `/admin/v1/audit/events/:id`,
    `/admin/v1/audit/export`, `/admin/v1/audit/chains`, `audit.export`, `export_too_large`,
    `audit_database_unavailable`, `audit_event_not_found`, `/audit-log/chains`, `/audit-log/export`,
    `0013_audit_read_index`, `0009_audit_read_index`, `100,000` and `31 days`.

- [ ] **Step 2: Run the tests**

  Run:
  `pnpm --filter @prb/repo-tests exec vitest run src/audit-view-docs.test.ts && pnpm --filter console exec playwright test --project admin e2e/admin/audit-a11y.spec.ts`

  Expected: FAIL for the docs test (the README has none of the texts). The 5 e2e cases check the
  pages of Tasks 10 to 12: each can fail or pass. Write down which cases fail, with the axe rule or
  the assertion.

- [ ] **Step 3: Commit** `test(red): R1-28 accessibility, keyboard and documents of the audit log`

- [ ] **Step 4: Write the code** (the README; a correction of a page or a component for each e2e
  case that failed; use only the components and the tokens of `@prb/ui` that exist).

- [ ] **Step 5: Run the gates of `docs/process/delivery.md` §3**

  Run:
  `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test && pnpm --filter console test:e2e`
  (use the script names of the root `package.json`), and the coverage command of the repository.

  Expected: PASS. Coverage 80 % or more for the new files.

- [ ] **Step 6: Commit** `feat: R1-28 accessibility corrections and documents of the audit log view`

---

## Test case index

| Task | Test cases                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-28-01                                                                                                       |
| 2    | TC-R1-28-60                                                                                                       |
| 3    | TC-R1-28-46, -47, -48                                                                                             |
| 4    | TC-R1-28-02, -03, -04, -05, -07                                                                                   |
| 5    | TC-R1-28-08, -09 to -24, -26 to -34, -36, -37, -40, -45                                                           |
| 6    | TC-R1-28-41, -57, -58, -59, -61, -62                                                                              |
| 7    | TC-R1-28-06, -25, -35, -39, -42, -43, -44, -49 to -56                                                             |
| 8    | TC-R1-28-38, -87, -88                                                                                             |
| 9    | TC-R1-28-63 to -67                                                                                                |
| 10   | TC-R1-28-71 to -75, -78                                                                                           |
| 11   | TC-R1-28-76, -77, -80                                                                                             |
| 12   | TC-R1-28-68, -69, -70, -79, -81, -89                                                                              |
| 13   | TC-R1-28-82 to -86                                                                                                |

Each of the 89 test cases is in 1 task.

## Open questions for the owner

1. **Who reads the audit log.** Design §10 gives the PRB admin "read the audit log". The brief of
   the lead agent said "super admin only until the owner answers". The plan keeps the design:
   `audit.read` for `super_admin` and `prb_admin`; `audit.export` for `super_admin` only.
2. **Personal data (Q9).** Each `prb_admin` sees the IP addresses and the candidate IDs of all
   drives. Must a drive scope or a mask of the IP address apply?
3. **The time of the last anchor (Q2).** The anchor job (R1-41) writes no database row. The view
   shows "Not recorded". Proposal: a follow-up roadmap item in which the anchor job records each run
   in a central table (database, table, time, last sequence), and the view shows that time.
4. **The index build.** The plain `create index` blocks inserts into the audit tables during the
   build. The migration scan does not permit `create index concurrently`. Is a maintenance window
   acceptable for the first production run, when the audit tables can be large?
5. **A drive with the code `central`.** The word `central` in `db` is the central database. A drive
   with this code cannot be selected. Must the drive rules reserve the code?
6. **The volume of the read events (Q4).** Each list page writes 1 event. The read events show in
   the list as all other events.
7. **The database log (Q1).** The view shows the `audit_change` rows with the data of each row, with
   the redaction of the triggers. A table that has personal data in columns with no redaction rule
   shows these values to each reader of the audit log. Is this correct for `prb_admin`?

## Design conflicts

None. No decision of the design changes. The points that the design does not decide are in "Open
questions for the owner". The changes to the test-case file are in "Changes to the test cases".
