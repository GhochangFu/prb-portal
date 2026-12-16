# R1-26 Duplicate-Check Queue Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The admin console gets the duplicate-check queue: a list page with filters (state, drive,
age of the pair), paging and a count, and a pair page that shows the 2 candidate accounts side by
side with the fields of the match rule. A staff member with the permission confirms or refuses an
open pair with a reason, or unlinks a confirmed pair (R1-50). The admin API gets the filters, the
count, the drive list, the read access of the PRB admin and the unlink detail. Each read and each
data change is in the audit log.

**Architecture:** 6 parts.

- **`@prb/db` (change).** 1 new central migration `0019_candidate_link_reason.sql`: the nullable
  column `candidate_link.link_reason` (lead decision Q6 (b)).
- **`@prb/staff` (change).** The new code `duplicate.read` in the catalogue. `allows()` gives it to a
  `prb_user` through an active grant of `duplicate.check`. `checkGrant()` refuses a grant of it.
- **`@prb/summary` (small change).** 1 exported SQL fragment builder `hasApplicationIn` for the drive
  filter. Only this package has SQL for `candidate_summary`.
- **`@prb/duplicates` (change).** `listEntries` gets the filter, the new functions `countEntries` and
  `findLinkOfEntry`, and `insertLink` writes the reason of the confirm.
- **`apps/api`, admin group (change).** `GET /admin/v1/duplicates` gets `drive`, `olderThanDays`,
  `total` and `drives`. `GET /admin/v1/duplicates/:id` gets `unlink`. The 2 read routes use the
  marker `duplicate.read`. The module `DuplicateModule` exists: no bootstrap file changes.
- **`apps/console` (new pages).** `/duplicates`, `/duplicates/<id>` and the `POST` route
  `/duplicates/<id>/act`. The console server calls only the admin group (`lib/admin-api.server.ts`).
  The console decides no permission: it shows the controls that `allows()` gives, and the admin
  group checks each call.

**Tech Stack:** TypeScript ~6.0, Node.js 24, NestJS 12, class-validator, Kysely 0.29, PostgreSQL 16,
Redis 7, Next.js 16.4 (App Router, `proxy.ts`), React 19, Vitest 5, Testcontainers 12, supertest,
Playwright with `@axe-core/playwright`. No new outside dependency. New workspace devDependencies of
`apps/console` (for the e2e seeds only): `@prb/accounts`, `@prb/profile`.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §11.2 item 6, §6.4, §14,
§16. Test cases: `docs/superpowers/plans/items/R1-26-duplicate-queue-screen.test-cases.md`
(TC-R1-26-01 to TC-R1-26-80; this plan adds TC-R1-26-81). The row of a test case in that file is the
source of each test: its Given, When and Then. This plan gives the task, the file, the test name and
the minimum assertions.

**Branch:** The work is on the existing branch `claude/gallant-newton-yrz9or`. No task makes a
branch. No rebase and no force-push. Merge `main` into the branch when `main` moves.

**Roadmap:** The lead agent changes the row R1-26 of `ROADMAP.md`. No task changes `ROADMAP.md`.

---

## Status of the rules

The owner decisions of 2026-12-10 are final: the match rule, and the unlink only for `super_admin`
and `prb_admin` with a reason code and a text. The lead decisions of 2026-12-15 (Q4 A, Q6 (b), the
drive filter A, the age filter, the order, the page size 50, the count, Q-lang A) are **proposals**
for the owner. This plan is made to these proposals. The questions go to the owner in the pull
request ("Open questions for the owner"). If the owner changes an answer, the test-case file names
the test cases that change.

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). Only `packages/duplicates/src` has
  SQL for `duplicate_entry`, `candidate_link` and `duplicate_check_work`
  (`packages/repo-tests/src/duplicate-boundaries.test.ts`). Only `packages/summary/src` has the text
  `candidate_summary` (`packages/repo-tests/src/summary-boundaries.test.ts`; its list
  `READ_ONLY_FILES` stays empty).
- No dynamic SQL from user input. All queries use parameters (spec §16). No `sql.raw`, `sql.lit`,
  `sql.id`, `sql.ref`, `sql.table`, `sql.join`, `.unsafe(` or `console.log` in
  `packages/duplicates/src` and `apps/api/src/duplicate`.
- Each endpoint checks the login and the permission on the server (spec §16). Each route has
  exactly 1 marker (R1-07 route check).
- Every data change writes to the audit log (spec §14). Each read of candidate data writes 1 audit
  event (owner). It is a hard requirement.
- Error responses and error pages show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Test data is synthetic. No connection to a legacy database.

Rules of this item (lead agent, 2026-12-15):

- Do not change `.github/workflows/ci.yml`, an existing migration file or an existing i18n key.
- Never log a candidate value (a name, a date of birth, a parent name, a registration number, a
  reason text). A log line can have an entry ID, a reason code, an actor ID, a request ID and a
  filter value.
- The console is English only. The new texts are constants in `apps/console/lib/messages.ts`
  (Q-lang A). Add no key to `packages/ui/i18n/*.json`. Bengali shows only in data, in an element
  with `lang="bn"`.
- Zero fee: no payment step.
- The console has no database and no Redis. `apps/console/package.json` gets no dependency on `pg`,
  `kysely`, `ioredis`, `@prb/db` or `@prb/duplicates` (not in `dependencies` and not in
  `devDependencies`).
- e2e: web-first waits (`expect(...).toHaveURL`, `toBeVisible`). Each test that runs `axe` has
  `test.setTimeout` longer than 30 s. After a page load, a click can come before the hydration:
  click again until the target opens (TC-R1-58-43), for example
  `await expect(async () => { if (!new URL(page.url()).pathname.startsWith('/duplicates/')) await link.click(); await expect(page).toHaveURL(target, { timeout: 1000 }); }).toPass();`.

## Review Focus

The build plan Review Focus has 5 lines. No line names R1-26. So this plan copies no Review Focus
line. Line 4 ("Sk. Rahaman" and "Shaikh Rahman") is owned by R1-08; TC-R1-26-30 and TC-R1-26-78
show that the queue gives and shows these names as stored.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **`duplicate.read` (Q4 A).** `PERMISSIONS['duplicate.read'] = { scopes: ['all'], roles: ['super_admin', 'prb_admin', 'prb_user'] }`. It is in `PRB_ADMIN_PERMISSIONS` after `duplicate.unlink`. The new map `IMPLIED_BY = { 'duplicate.read': 'duplicate.check' }` in `catalogue.ts`: for a role of `GRANT_ROLES`, `allows()` looks for an active grant of the implying code, not of the code itself. `checkGrant()` gives `permission_not_allowed` for a code of `IMPLIED_BY`. So a stored grant row with the code `duplicate.read` gives nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D2  | **1 marker for each route.** `GET /admin/v1/duplicates` and `GET /admin/v1/duplicates/:id`: `@RequirePermission('duplicate.read', { kind: 'all' })`. The decision route keeps `duplicate.check`. The unlink route keeps `duplicate.unlink`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D3  | **Drive filter and the module boundary.** `@prb/summary` exports `hasApplicationIn(accountId: RawBuilder<unknown>, driveCode: string): RawBuilder<boolean>` (an `exists` on `candidate_summary`; the text of the table name stays in `packages/summary/src/read.ts`). `listEntries` and `countEntries` of `@prb/duplicates` take an optional callback `accountMatch` and put its fragment into their fixed statement for `account_a` and for `account_b`. `apps/api/src/duplicate/duplicate.service.ts` joins the 2: `accountMatch: (account) => hasApplicationIn(account, drive)`. No package gets a new dependency (`apps/api` has `@prb/summary` already), `@prb/duplicates` has no text `candidate_summary`, and the statement is 1 SQL statement with parameters only. Design §6.4 rule 1 ("No decision uses the summary") stays true: the filter only chooses the rows of a list for a staff member; the pair, the score and the decision do not use it. The summary copy can be some seconds late, so the filter can be some seconds late. |
| D4  | **Drive list.** `readDashboardDrives(trx)` of `@prb/summary` (ready drives, "C" order), in the audited transaction of the list. A `drive` that is not in this list gives `400` (thrown in the transaction: no audit row).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D5  | **Age filter.** `cutoff = runtime.now() − olderThanDays × 86 400 000 ms`; a pair matches when `detected_at <= cutoff`. The first page makes the cutoff; the cursor keeps it. A next page uses the cutoff of the cursor. A cursor whose cutoff is later than `now − olderThanDays × 86 400 000 ms` gives `400` (a made cursor can only make the list smaller).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D6  | **Cursor, version 2.** Payload text: `v2\|<status>\|<drive or empty>\|<olderThanDays or empty>\|<cutoff ISO with ms, or empty>\|<detected_at text>\|<entry id>`, then `.` and the 16 hex digits of the R1-08 check. `decodeCursor(text, filter)` gives `undefined` when a filter part is not equal to the filter of the request. `limit` is not in the cursor. An R1-08 cursor (3 parts) gives `400`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| D7  | **Count.** `countEntries(trx, filter)` with the same filter and the same cutoff, in the same `withAudit` transaction (read committed), before the page statement. The cursor position is not part of the count.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D8  | **Audit of the list.** `withAudit(..., { newValue: (page) => ... })` (the option exists in `@prb/audit`): `{ filter: { status, drive?, olderThanDays? }, limit, page: 'first' \| 'next', returned, total }`. `olderThanDays` is a number. No cursor text and no candidate value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D9  | **Q6 (b) storage.** `candidate_link.link_reason text` (nullable, `char_length` 1 to 1000). `insertLink` gets the required field `reason`. `prb_app` has the table right `INSERT` (0010) and gets no `UPDATE` right on the column, so the value is set 1 time. No backfill (lead decision: a link made before `0019` has `null`). `unlinkEntry` and the R1-50 behaviour do not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| D10 | **`decision` and `unlink` of `GET /:id`.** `findLinkOfEntry(trx, id)`. A link with `unlinked_at` set: `decision = { decision: 'duplicate', reason: link_reason (can be null), decidedAt: linked_at, decidedBy: name of linked_by }` and `unlink = { reasonCode, reason, unlinkedAt, unlinkedBy: { name } }`. Each other entry: `decision` from the entry columns as R1-08, `unlink: null`. The type of `decision.reason` becomes `string \| null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D11 | **Console query.** `/duplicates?status=&drive=&age=&cursor=`. `age` is `7` or `30`. An empty value is "any". A key given 2 times, a bad value or a cursor with a bad form: the page shows the `ErrorSummary` with status `200` and makes no call. A key that is not known is ignored and not sent. A drive with a good form goes to the admin group, which decides (`400` gives the same `ErrorSummary`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D12 | **Form token.** `duplicateTokenOf(sessionToken, entryId, action)`: base64url of HMAC-SHA256 with the session token as key over `duplicate-act:<entry id in lower case>:<action>`. Actions `confirm`, `refuse`, `unlink`. The path ID is read in lower case (TC-R1-26-54 (f) gives `true`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D13 | **Form errors with no JavaScript.** The `act` route answers `303` to `/duplicates/<id>?form=<action>&error=<code>` (`error` 1 or 2 times; codes `reason_code_invalid`, `reason_required`, `reason_too_long`). The page reads only these closed lists. With JavaScript the form checks first and shows the same errors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D14 | **Reason code check of the route.** The `act` route refuses only an empty reason code before the call. Each other code goes to the admin group, which owns the list (`422 reason_code_invalid` gives the error "Select a reason code"): TC-R1-26-43 (f) and (g). The form (a `select`) and `reasonCodeError` use the full list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D15 | **"Back to the queue".** The pair URL has no query (TC-R1-26-60). The page reads the `Referer` header (the console sends `Referrer-Policy: same-origin`): when its path is `/duplicates` and its query passes `queueQuery`, the link is `queueHref()` of the parsed values (never the raw text); else `/duplicates`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D16 | **Texts and time format.** All texts of the table "Screen texts" go into `DUPLICATE_TEXT` of `apps/console/lib/messages.ts`. Times use `formatIst` of `lib/audit-view.ts`. The count uses `formatNumber` of `@prb/ui` (Indian groups).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D17 | **Test clocks.** API tests: `apps/api/test/queue-world.ts` has `T26 = Date.parse('2026-12-15T10:00:00.000Z')` and `at26(w, seconds)` (the pattern of `at50`). Console e2e: `control.clock(T26)`. A staff session ends after 900 s idle, so a Given decision at `T0−3600` uses its own login, and the test logs in again at `T0`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D18 | **Staff names in API tests.** The API worlds have their own names for `SA1` and `PA1`. An API test asserts `seeded.account.name`, not the literal of the test-case file. The console e2e world has `RINA DAS`, `ANITA ROY` and `MOUMITA SEN`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D19 | **Summary rows of the tests.** `seedSummary` of the test worlds writes `candidate_summary` rows with a fixed `insert` (the pattern of `insertRows` of `apps/api/test/dashboard-world.ts`), not with the copy job. Test files are not in the boundary scan.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D20 | **TC-R1-26-79 in 2 parts.** The console e2e services have no candidate group and no worker. `TC-R1-26-79 (api)` in `apps/api/test/e2e/duplicate-flows.e2e.test.ts` does the R1-06 registration, the worker step, the routes and the log-in of the 2 candidates. `TC-R1-26-79 (console)` does the browser steps with a seeded pair and reads `/audit-log`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D21 | **TC-R1-26-72.** The sign-in form of the browser calls `POST /admin/v1/session` on the console origin (R1-24). The test starts its record after the sign-in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| D22 | **Migration number.** `0015` is reserved for R1-26. `0014` belongs to another open item: do not use it. Before the lead asks for the merge: if `main` has a central migration with a higher number than `0015`, rename the file to the next free number and change the name in the tests and the README. **Done 2026-12-16:** lead note (R1-23 merges first with central `0017`, `0018` is for R1-17): the file is now `0019_candidate_link_reason.sql`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Notes for the lead agent

1. **Test-case edits (old -> new), for the PR body.**
   - New: `TC-R1-26-81` (the migration `0019` and `insertLink`). Task 1 adds its row to the
     test-case file (section "Catalogue, routes and static checks") and changes the count line
     (80 -> 81 test cases; 44 -> 45 `integration`).
   - TC-R1-26-72: "Each request of the browser" -> "Each request of the browser after the sign-in"
     (D21).
   - TC-R1-26-79: 1 e2e test -> 2 tests, `(api)` and `(console)` (D20).
   - Shared values, `FQ`: "The `candidate_summary` rows come from the copy function of R1-04" ->
     "from the seed helper `seedSummary`" (D19).
   - TC-R1-26-27, -28, -61, -64, -67, -68 in the API tests: the staff names come from the world
     (D18). The console e2e tests keep the literals.
2. **Existing tests that change** (each in the task of its cause; list them in the PR body):
   - `packages/staff/test/catalogue.unit.test.ts`: TC-R1-29-01 (the built-in list, 19 codes),
     TC-R1-50-04 (the built-in list).
   - `apps/api/test/duplicate-access.test.ts`: TC-R1-08-47 (`PA1`), TC-R1-08-50 (markers).
     `apps/api/test/unlink-access.test.ts`: TC-R1-50-07 (markers).
   - `apps/api/test/duplicate-cursor.unit.test.ts`: TC-R1-08-52 (cursor) (new signature).
   - `apps/api/test/duplicate-queue.test.ts`: TC-R1-08-51, -53 (`total`, `drives`), TC-R1-08-54
     (`unlink: null`). `apps/api/test/unlink.test.ts`: TC-R1-50-35 (`decision` is the confirm, key
     `unlink`). Each test that asserts `new_value` null for `duplicate.list_read`.
   - `apps/api/test/duplicate-world.ts` (option `drives`, `seedEntry` gives `reason` to
     `insertLink`), `packages/duplicates/test/*` (each call of `insertLink`).
   - `packages/db/test/duplicate-check.test.ts`: TC-R1-08-01 (5 files, 11 columns), TC-R1-50-01
     (4 files). The 11 lists of applied migrations (Task 1).
   - `apps/console/test/navigation.test.ts`: TC-R1-24-32, TC-R1-24-33, TC-R1-29-69.
     `apps/console/test/audit-view.test.ts`: TC-R1-28-63. Each console e2e test with an exact list
     of the navigation links of `SA1` or `PA1`.
3. **TDD gaps to list in the PR body.** Some tests guard behaviour that exists and pass at the red
   step: TC-R1-26-07, -09, -10, -11, -12 (Task 2), TC-R1-26-29, -33 (Task 7), and the server and
   e2e tests of Tasks 13 to 16 (their code has failing unit and e2e tests in Tasks 8 to 12). If one
   of them fails, it is a bug: keep the failing test in a `test(red)` commit, then repair.
4. **Parallel work.**
   - Start together: Task 1, Task 2, Task 3, Task 5, Task 8.
   - Task 4 needs Task 1. Task 6 needs Tasks 2, 3, 4, 5. Task 7 needs Task 6.
   - Task 9 needs Task 8. Task 10 needs Task 7. Tasks 11 and 12 need Tasks 2, 9, 10 and can run
     together (no shared file).
   - Tasks 13, 14, 15, 16 need Tasks 11 and 12 and can be written together. Run their Playwright
     commands one after the other (1 set of services, port 3102).
   - Task 17 needs Task 7 and can run with Tasks 8 to 16.

## File structure

```
packages/db/migrations/central/0019_candidate_link_reason.sql   new
packages/db/test/duplicate-check.test.ts                        change (TC-R1-26-81, TC-R1-08-01, TC-R1-50-01)
packages/{audit,db,summary,test-world}/...                      change: lists of applied migrations (Task 1)
packages/staff/src/catalogue.ts, src/index.ts                   change (duplicate.read, IMPLIED_BY)
packages/staff/test/catalogue.unit.test.ts                      change
packages/summary/src/read.ts, src/index.ts                      change (hasApplicationIn)
packages/summary/test/read.test.ts                              change
packages/duplicates/src/store.ts, src/index.ts                  change
packages/duplicates/test/store.test.ts                          change
apps/api/src/duplicate/cursor.ts                                change
apps/api/src/duplicate/duplicate.dto.ts                         change (drive, olderThanDays)
apps/api/src/duplicate/duplicate.controller.ts                  change (2 markers)
apps/api/src/duplicate/duplicate.service.ts                     change (list, get, decide)
apps/api/test/queue-world.ts                                    new (test helpers: FQ, PG, at26, seedSummary)
apps/api/test/queue-access.test.ts                              new
apps/api/test/queue-cursor.unit.test.ts                         new
apps/api/test/queue-filters.test.ts                             new
apps/api/test/queue-paging.test.ts                              new
apps/api/test/queue-audit.test.ts                               new
apps/api/test/queue-pair.test.ts                                new
apps/api/test/e2e/duplicate-flows.e2e.test.ts                   change (TC-R1-26-79 (api))
packages/repo-tests/src/duplicate-boundaries.test.ts            change (TC-R1-26-06)
packages/repo-tests/src/duplicate-queue-docs.test.ts            new (TC-R1-26-80)
apps/console/lib/messages.ts                                    change (DUPLICATE_TEXT)
apps/console/lib/duplicate-view.ts                              new
apps/console/lib/form-token.server.ts                           change (duplicateTokenOf, duplicateTokenOk)
apps/console/lib/admin-api.server.ts                            change (getDuplicates, getDuplicate, actDuplicate)
apps/console/lib/navigation.ts                                  change (BUILT_FUNCTIONS, FUNCTION_RULE)
apps/console/app/duplicates/page.tsx                            new
apps/console/app/duplicates/[id]/page.tsx, not-found.tsx        new
apps/console/app/duplicates/[id]/act/route.ts                   new
apps/console/components/duplicates/QueueFilterForm.tsx          new
apps/console/components/duplicates/QueueTable.tsx               new
apps/console/components/duplicates/PairTable.tsx                new
apps/console/components/duplicates/PairActionForm.tsx           new ('use client')
apps/console/components/duplicates/DuplicateNotice.tsx          new ('use client')
apps/console/test/duplicate-view.test.ts                        new
apps/console/test/duplicate-api.test.ts                         new
apps/console/test/duplicate-components.test.tsx                 new
apps/console/test/duplicate-act-route.test.ts                   new
apps/console/test/{form-token,navigation,audit-view,boundaries}.test.ts   change
apps/console/e2e/admin/world.ts                                 change (seeds PU5, PU7)
apps/console/e2e/admin/duplicate-world.ts                       new (test helpers)
apps/console/e2e/admin/duplicate-pages.ts                       new (page helpers)
apps/console/e2e/admin/duplicates-list.spec.ts                  new
apps/console/e2e/admin/duplicates-pair.spec.ts                  new
apps/console/e2e/admin/duplicates-server.spec.ts                new
apps/console/e2e/admin/duplicates-access.spec.ts                new
apps/console/e2e/admin/duplicates-a11y.spec.ts                  new
apps/console/e2e/admin/duplicates-flow.spec.ts                  new
apps/console/package.json, pnpm-lock.yaml                       change (devDependencies @prb/accounts, @prb/profile)
docs/superpowers/plans/items/R1-26-duplicate-queue-screen.test-cases.md   change (TC-R1-26-81 and the edits of note 1)
README.md                                                       change
```

## Commands

Put `PATH=/opt/node24/bin:$PATH` before each command. Docker runs for Testcontainers.

- A test file of a package: `cd /home/user/prb-portal/<package folder> && PATH=/opt/node24/bin:$PATH pnpm exec vitest run <file>`.
- After a change of an export of a package: `cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm build`.
- A console e2e spec:
  `cd /home/user/prb-portal/apps/console && PATH=/opt/node24/bin:$PATH PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome pnpm exec playwright test --project=admin <spec> --trace off`.
- End each commit message with the 2 attribution lines of the session (the lead agent gives them).

---

## Task 1: The migration `0019_candidate_link_reason`

Parallel: yes (with Tasks 2, 3, 5, 8).

**Files:**

- Create: `packages/db/migrations/central/0019_candidate_link_reason.sql`
- Modify: `packages/db/test/duplicate-check.test.ts`
- Modify: `docs/superpowers/plans/items/R1-26-duplicate-queue-screen.test-cases.md` (the row
  TC-R1-26-81 and the count line).
- Modify (each list of applied central migrations: add the line `'0019_candidate_link_reason',`
  after `'0013_audit_read_index',`): `packages/audit/test/anchor-migration.test.ts` (2 lists),
  `packages/db/test/audit-default-rights.test.ts`, `packages/db/test/audit-redaction.test.ts`,
  `packages/db/test/candidate-account.test.ts`, `packages/db/test/delete-guard-runner.test.ts`,
  `packages/db/test/notification-log.test.ts`, `packages/db/test/staff-account.test.ts`,
  `packages/db/test/summary-migrate.test.ts` (1 list and 1 `r.name !==` line),
  `packages/summary/test/rebuild.test.ts`, `packages/test-world/src/support.test.ts`. Find them
  with `grep -rn "'0013_audit_read_index'" packages --include=*.ts`. Do not change
  `packages/repo-tests/src/audit-view-docs.test.ts` (a README word list).

**Interfaces:** No TypeScript interface. The SQL of the file:

```sql
-- R1-26 (lead decision Q6 (b); design §7, §14): the reason of the confirm that made the link. The
-- unlink of R1-50 writes its own values into the decision columns of the entry, so after an unlink
-- the reason of the confirm is only here. Null: a link made before this file. The value is set
-- only at the insert: prb_app gets no UPDATE right on the column. No column holds a secret: the
-- redaction list does not change. The audit triggers of 0010 stay on the table.
alter table candidate_link
  add column link_reason text,
  add constraint candidate_link_link_reason_check check (
    link_reason is null or char_length(link_reason) between 1 and 1000);
```

- [ ] **Step 1: Write the failing tests.** In `packages/db/test/duplicate-check.test.ts`:
  - Add `const LINK_REASON_MIGRATION = '0019_candidate_link_reason';`. Add
    `['link_reason', 'text', true]` at the end of `COLUMNS.candidate_link`.
  - Change `TC-R1-08-01`: `'central: applied 5'` and the line `` `  ${LINK_REASON_MIGRATION}` ``.
    Change `TC-R1-50-01`: `'central: applied 4'`.
  - Add `describe('R1-26 the reason of the confirm on candidate_link', ...)` with
    `it('TC-R1-26-81 the migration adds the nullable column link_reason, prb_app sets it only at the insert, and a second run applies nothing')`:
    migrate with `only: await filesBefore(LINK_REASON_MIGRATION)`; seed `C1`, `C2`, `SA1`, the entry
    with the status `duplicate` and its link (the helpers of TC-R1-50-01). `runCli(['migrate'])` is
    `0` with `'central: applied 1'` and the migration name. The columns of `candidate_link` are
    `COLUMNS.candidate_link`. The old link has `link_reason` null. The second run:
    `'central: applied 0'`. `audit_trigger_problems()` gives `[]`. As `prb_app`:
    `has_column_privilege('public.candidate_link', 'link_reason', 'INSERT')` is `true`, `'UPDATE'`
    is `false`, and `update candidate_link set link_reason = 'x'` has the code `'42501'`. As
    `prb_migrator`, an insert of a second link with `link_reason` `''` has the code `'23514'`; with
    1001 times `a`: `'23514'`; with 500 times `কি` (1000 code points): no error. A migrator
    `update ... set link_reason = 'sql'` of the old link makes exactly 1 `audit_change` row
    (`UPDATE`, `db_user` `prb_migrator`), and `chainProblems()` is
    `{ audit_event: 0, audit_change: 0 }`.
  - Add the line `'0019_candidate_link_reason',` to the lists of "Files".
  - Add the row TC-R1-26-81 to the test-case file (Source: lead decision Q6 (b); Level:
    integration; the Given, When and Then of the test above and of `TC-R1-26-81 (store)` of Task 4).
- [ ] **Step 2: Run and see the failure.**
      `cd /home/user/prb-portal/packages/db && PATH=/opt/node24/bin:$PATH pnpm exec vitest run test/duplicate-check.test.ts`.
      Expected: `TC-R1-26-81` fails (`'central: applied 1'` is not in the lines), `TC-R1-08-01` and
      `TC-R1-50-01` fail (the count and the columns).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-81`
- [ ] **Step 4: Write the migration file** with the SQL of "Interfaces". Change no other migration.
- [ ] **Step 5: Run.** `pnpm build` at the root, then `pnpm exec vitest run` in `packages/db`,
      `packages/audit`, `packages/summary` and `packages/test-world`. Expected: all pass. If a test
      fails because of a list or a count of migrations that "Files" does not name, add
      `0019_candidate_link_reason` there.
- [ ] **Step 6: Commit.** `feat(db): the reason of the confirm on candidate_link (0019)`

## Task 2: The permission `duplicate.read`, the route markers and the API test world

Parallel: yes (with Tasks 1, 3, 5, 8).

**Files:**

- Modify: `packages/staff/src/catalogue.ts`, `packages/staff/src/index.ts` (export `IMPLIED_BY`)
- Modify: `packages/staff/test/catalogue.unit.test.ts`
- Modify: `apps/api/src/duplicate/duplicate.controller.ts`
- Modify: `apps/api/test/duplicate-world.ts`, `apps/api/test/duplicate-access.test.ts`,
  `apps/api/test/unlink-access.test.ts`
- Create: `apps/api/test/queue-world.ts`, `apps/api/test/queue-access.test.ts`

**Interfaces:**

```ts
// packages/staff/src/catalogue.ts, in PERMISSIONS after 'duplicate.unlink':
// R1-26: the read of the duplicate queue (the list and 1 pair). Built-in for prb_admin. No grant
// can give it: a prb_user has it through an active grant of duplicate.check (IMPLIED_BY).
'duplicate.read': { scopes: ['all'], roles: ['super_admin', 'prb_admin', 'prb_user'] },

export const PRB_ADMIN_PERMISSIONS: readonly PermissionCode[] = [
  'dashboard.read', 'results.confirm', 'audit.read', 'duplicate.unlink', 'duplicate.read',
  'config.read', 'corrigendum.approve',
];

// A code of this map has no grant of its own. A role of GRANT_ROLES has it when an active grant of
// the implying code covers the target.
export const IMPLIED_BY: Readonly<Partial<Record<PermissionCode, PermissionCode>>> = {
  'duplicate.read': 'duplicate.check',
};

// allows(): only the last line changes.
const grantCode = Object.hasOwn(IMPLIED_BY, code) ? IMPLIED_BY[code] : code;
return grants.some((grant) => grant.code === grantCode && covers(grant, target));

// checkGrant(): 1 new line after the check of GRANT_ROLES.
if (Object.hasOwn(IMPLIED_BY, code)) return 'permission_not_allowed';
```

```ts
// apps/api/src/duplicate/duplicate.controller.ts: the markers of list() and get().
@RequirePermission('duplicate.read', { kind: 'all' })
```

```ts
// apps/api/test/duplicate-world.ts
export function useDuplicateWorld(
  options: { realClock?: boolean; drives?: string[] } = {}, // drives default [D1]
): () => DuplicateWorld;

// apps/api/test/queue-world.ts (test helpers; no test)
export const T26: number; // 2026-12-15T10:00:00.000Z
export function at26(w: DuplicateWorld, seconds: number): void;
export function useQueueWorld(): () => DuplicateWorld;
// useDuplicateWorld({ drives: ['kpsi26', 'wbpc26'] }) and a beforeEach with w.pg.guardOff:
// delete candidate_summary; the registry row wbps26 with state 'creating'; state 'failed' for
// drive_a and drive_b; state 'ready' for kpsi26 and wbpc26 (the pattern of dashboard-world.ts);
// then at26(w, 0).
export function seedEntryAt(
  w: DuplicateWorld,
  x: Candidate,
  y: Candidate,
  detectedAt: string,
  id?: string,
): Promise<string>; // insertEntries in withAudit, status open
export function seedSummary(
  w: DuplicateWorld,
  rows: readonly {
    drive: string;
    applicationId: number;
    account: Candidate;
    state: string | null;
  }[],
): Promise<void>;
export interface Fq {
  q: Record<'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9', string>;
  a: Candidate[];
  m: StaffApiApp;
}
export function fq(w: DuplicateWorld): Promise<Fq>;
// a1 to a12 with w.register and w.saveFather (12 names that do not match); the 9 entries with
// seedEntryAt; the summary rows of the table FQ; at26(w, -3600): PU4 logs in, links Q7, refuses
// Q8, links Q9; at26(w, -1800): PA1 logs in and unlinks Q9; at26(w, 0). The world does not call
// w.settle().
export function pg(w: DuplicateWorld): Promise<string[]>; // G001..G120 with w.seedAccount
export function c12(w: DuplicateWorld): Promise<Candidate>; // রহিম শেখ, 1998-05-02, 9876500013
export function c13(w: DuplicateWorld): Promise<Candidate>; // RAHIM SHEIKH, 1998-05-02, 9876500014
export function revokeGrants(
  w: DuplicateWorld,
  m: StaffApiApp,
  saCookie: string,
  staffId: string,
): Promise<void>; // the R1-07 route, with a reason
export function expectPlainError(res: request.Response, status: number, error: string): void;
// The body is exactly { error, requestId }. The text has no stack line, no 'SQLSTATE', and none of
// 'duplicate_entry', 'candidate_link', 'candidate_summary', 'class-validator', 'constraints'.
```

- [ ] **Step 1: Write the failing tests.**
  - `packages/staff/test/catalogue.unit.test.ts`, a new
    `describe('the permission duplicate.read (R1-26)', ...)` with `R = 'duplicate.read'`,
    `ALL = { kind: 'all' }` and `noDrive(code)` as in the R1-50 block:
    - `it('TC-R1-26-01 duplicate.read is built-in for prb_admin and comes to a prb_user only through a grant of duplicate.check')`:
      `PERMISSIONS[R]` is strictly `{ scopes: ['all'], roles: ['super_admin', 'prb_admin', 'prb_user'] }`.
      `allows(role, grants, R, ALL)`: (a) `super_admin`, `[]`: `true`; (b) `prb_admin`, `[]`:
      `true`; (c) `prb_user`, `[noDrive('duplicate.check')]`: `true`; (d) the grant of (c) with
      `revokedAt: new Date()`: `false`; (e) `prb_user`, `[grant('duplicate.review', 'kpsi26')]`:
      `false`; (f) `prb_user`, `[]`: `false`; (g) `vle_operator`, `[noDrive('duplicate.check')]`:
      `false`; (h) `boss`, `[noDrive('duplicate.check')]`: `false`. Also `prb_user`,
      `[noDrive(R)]`: `false`, and `prb_user`, `[grant('duplicate.check', 'kpsi26')]`: `false`.
      (i) `allows('prb_admin', [], 'duplicate.check', ALL)`: `false`. (j)
      `allows('prb_user', [noDrive('duplicate.check')], 'duplicate.unlink', ALL)`: `false`.
      `PRB_ADMIN_PERMISSIONS` contains `R` and `'duplicate.unlink'` and not `'duplicate.check'`.
      `checkGrant('prb_user', R, none)` is `'permission_not_allowed'`;
      `checkGrant('prb_user', 'duplicate.check', none)` is `null`;
      `checkGrant('prb_admin', R, none)` is `'role_takes_no_grants'`.
    - Change `TC-R1-29-01` and `TC-R1-50-04`: the built-in list is the list of "Interfaces".
      `TC-R1-29-01`: `Object.keys(PERMISSIONS)` has length 19.
  - `apps/api/test/duplicate-access.test.ts`: change `TC-R1-08-47`: `PA1` is not in the loop. A new
    block for `PA1`: `dl` and `dg` give `200`, `dd` gives `403` `forbidden`; the entry stays `open`
    with no link; the audit counts go up by exactly 2 events and 0 changes. Change `TC-R1-08-50`:
    the code is `'duplicate.read'` for the 2 `GET` routes and `'duplicate.check'` for the decision
    route. `apps/api/test/unlink-access.test.ts`, `TC-R1-50-07`: the same rule for the code.
  - `apps/api/test/queue-access.test.ts` with `useQueueWorld()`:
    - `it('TC-R1-26-02 each duplicate route has exactly 1 marker, and the route check finds no problem')`:
      the routes of `StaffRouteCheck` that start with `DUPLICATES`: `GET` list and `GET :id` have
      `access` strictly `[{ kind: 'permission', code: 'duplicate.read', scope: { kind: 'all' } }]`;
      the decision route `'duplicate.check'`; the unlink route `'duplicate.unlink'`; each
      `isPublic` is `false`; no access entry of a duplicate route has the kind of `@StaffSession()`;
      the result of the route problem function of the check (`routeProblems`; find its exact name
      in `apps/api/src/staff/route-check.ts`) is `[]`.
    - `it('TC-R1-26-07 a request with no staff session gets 401 on each duplicate route')`: `fq`;
      step 1 of the sign-in of `PA1` (the pending cookie; the pattern of TC-R1-08-44); `C1` logged
      in. Send `DL('?drive=kpsi26&olderThanDays=7')`, `DG(Q1)`, `DD(Q1, ...)`, `UB(Q7, UL1)` with
      the 5 cookie cases. Each: `expectPlainError(res, 401, 'unauthorized')`; the text has no
      `total`, no `drives`, no name and no registration number of `FQ`. `Q1` stays `open`; the link
      of `Q7` has `unlinked_at` null; the audit counts are equal.
    - `it('TC-R1-26-09 a PRB user with the grant and a super admin use the queue, and only the super admin unlinks')`:
      the statuses of the row; after the `403` of `PU4`, the link of `Q7` is active; 3 new events
      (`duplicate.decide` of `PU4`, `duplicate.decide` of `SA1`, `duplicate.unlink` of `SA1`),
      each with `expectActor` of its sender.
    - `it('TC-R1-26-10 a caller without the permission gets 403 on each route, a VLE operator 401')`:
      `PU1`, `PU5`, `PU7` (a `PU4` account whose grant `SA1` revoked with `revokeGrants`) and `VO1`
      (the store session of TC-R1-08-47). Each answer of the 3 PRB users:
      `expectPlainError(res, 403, 'forbidden')`, and the text has no `duplicate.`; `VO1`: `401`.
      No change of `Q1`, `Q7` and the audit counts.
    - `it('TC-R1-26-11 a revoked grant and a changed role stop the next request, also with a cursor')`:
      the row. 5 answers `403` `forbidden`; no new `duplicate.list_read` or `duplicate.read` event
      of the 2 accounts; `Q1` open; `Q7` linked.
    - `it('TC-R1-26-12 an account that must change its password gets 403 password_change_required')`:
      `w.staff('PA1', { mustChange: true })`; `DL`, `DG(Q1)`, `UB(Q7, UL1)`; no read event; `Q7`
      linked.
- [ ] **Step 2: Run and see the failure.** `pnpm exec vitest run test/catalogue.unit.test.ts` in
      `packages/staff`: `TC-R1-26-01` fails (`PERMISSIONS['duplicate.read']` is `undefined`).
      `pnpm exec vitest run test/queue-access.test.ts test/duplicate-access.test.ts test/unlink-access.test.ts`
      in `apps/api`: `TC-R1-26-02`, `TC-R1-08-47`, `TC-R1-08-50` and `TC-R1-50-07` fail (the code is
      `duplicate.check`; `PA1` gets `403`). TC-R1-26-07, -09, -10, -11, -12 are guard tests and can
      pass (note 3).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-01, TC-R1-26-02, TC-R1-26-07, TC-R1-26-09, TC-R1-26-10, TC-R1-26-11, TC-R1-26-12`
- [ ] **Step 4: Write the code** of "Interfaces": the catalogue, the export, the 2 markers. Update
      the header comment of the controller.
- [ ] **Step 5: Build and run.** `pnpm build`; `pnpm exec vitest run` in `packages/staff`; the 3
      test files of Step 2 and `test/staff-routes.test.ts` in `apps/api`. Expected: all pass.
- [ ] **Step 6: Commit.** `feat(staff): the permission duplicate.read for the read routes of the queue`

## Task 3: The SQL fragment `hasApplicationIn` of `@prb/summary`

Parallel: yes (with Tasks 1, 2, 5, 8).

**Files:**

- Modify: `packages/summary/src/read.ts`, `packages/summary/src/index.ts`
- Modify: `packages/summary/test/read.test.ts`

**Interfaces:**

```ts
// packages/summary/src/read.ts
// R1-26 (planner decision D3): a condition for a list filter of the admin group. true when the
// account has a summary row of the drive that is not marked deleted (an application in any state).
// accountId is a SQL expression of the type uuid of the statement of the caller. The drive code is
// a parameter. No decision uses this condition (design 6.4 rule 1).
export function hasApplicationIn(
  accountId: RawBuilder<unknown>,
  driveCode: string,
): RawBuilder<boolean> {
  return sql<boolean>`exists (select 1 from public.candidate_summary cs
    where cs.candidate_id = (${accountId})::text and cs.drive_code = ${driveCode}
      and not cs.deleted)`;
}
```

- [ ] **Step 1: Write the failing tests** in `packages/summary/test/read.test.ts` (the world of the
      file; summary rows with the upsert of the package):
  - `it('TC-R1-26-14 (fragment) hasApplicationIn is true only for an account with a row of the drive that is not deleted')`:
    accounts `u1` to `u4` (UUID texts): `u1` a row in `kpsi26` with state `submitted`; `u2` a row
    in `kpsi26` with `application_state` null; `u3` a row only in `wbpc26`; `u4` no row; and 1 row
    of `kpsi26` with `deleted` true and `candidate_id` null. Run
    ``sql`select v.id::text as id, ${hasApplicationIn(sql`v.id`, 'kpsi26')} as found from (values (${u1}::uuid), (${u2}::uuid), (${u3}::uuid), (${u4}::uuid)) as v(id) order by 1` ``.
    `found` is `true`, `true`, `false`, `false` (in the order `u1` to `u4`).
  - `it('TC-R1-26-18 (fragment) the drive code is a parameter')`: the same statement with the drive
    code `kpsi26' OR '1'='1`: each `found` is `false`, no error, and the rows of
    `candidate_summary` are equal to the rows of before.
- [ ] **Step 2: Run and see the failure.** `pnpm exec vitest run test/read.test.ts` in
      `packages/summary`. Expected: the 2 tests fail (`hasApplicationIn` is not exported).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-14, TC-R1-26-18 (fragment)`
- [ ] **Step 4: Write the function** and export it from `src/index.ts`.
- [ ] **Step 5: Run.** `pnpm build`; `pnpm exec vitest run` in `packages/summary`; then
      `pnpm exec vitest run src/summary-boundaries.test.ts` in `packages/repo-tests`. All pass.
- [ ] **Step 6: Commit.** `feat(summary): the condition hasApplicationIn for a list filter`

## Task 4: The store: the filter, the count, the link of an entry

Parallel: no (needs Task 1).

**Files:**

- Modify: `packages/duplicates/src/store.ts`, `packages/duplicates/src/index.ts`
- Modify: `packages/duplicates/test/store.test.ts`, each test file of the package and
  `apps/api/test/duplicate-world.ts` that calls `insertLink` (find them with
  `grep -rn "insertLink(" packages apps --include=*.ts`)

**Interfaces:**

```ts
export interface EntryFilter {
  status: DuplicateStatus;
  detectedUntil?: Date; // only the entries with detected_at <= this time
  // A condition on 1 account of the pair (a SQL fragment with parameters only). An entry matches
  // when the condition is true for account_a or for account_b.
  accountMatch?: (account: RawBuilder<unknown>) => RawBuilder<unknown>;
}

// The entries of the filter, in the order of detected_at, then id, after the position `after`.
export async function listEntries(
  db: Db,
  input: EntryFilter & { limit: number; after?: { detectedAtText: string; id: string } },
): Promise<DuplicateEntry[]>;

// The number of the entries of the filter.
export async function countEntries(db: Db, filter: EntryFilter): Promise<number>;

export interface EntryLink {
  linkedAt: Date;
  linkedBy: string;
  linkReason: string | null; // null: a link made before 0019
  unlinkedAt: Date | null;
  unlinkedBy: string | null;
  unlinkReasonCode: UnlinkReasonCode | null;
  unlinkReason: string | null;
}

// The link of the entry (1 link for each entry: candidate_link_entry_id_key), or undefined. Not a
// UUID: undefined.
export async function findLinkOfEntry(db: Db, entryId: string): Promise<EntryLink | undefined>;

// Call it inside withAudit. reason: the reason of the confirm (link_reason).
export async function insertLink(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountA: string;
    accountB: string;
    entryId: string;
    linkedBy: string;
    reason: string;
    now: Date;
  },
): Promise<void>;
```

The 2 read functions use 1 private function for the condition:

```ts
function filterOf(filter: EntryFilter): RawBuilder<unknown> {
  const until =
    filter.detectedUntil === undefined ? sql`true` : sql`detected_at <= ${filter.detectedUntil}`;
  const match =
    filter.accountMatch === undefined
      ? sql`true`
      : sql`(${filter.accountMatch(sql`duplicate_entry.account_a`)}
        or ${filter.accountMatch(sql`duplicate_entry.account_b`)})`;
  return sql`status = ${filter.status} and ${until} and ${match}`;
}
```

- [ ] **Step 1: Write the failing tests** in `packages/duplicates/test/store.test.ts` (the world of
      the file; a test condition is `(account) => sql`${account} = any(${ids}::uuid[])``):
  - `it('TC-R1-26-81 (store) insertLink writes the reason of the confirm, and findLinkOfEntry gives the link')`:
    an entry with `decideEntry` and `insertLink({ ..., reason: R })` with `R` = 500 times `কি`.
    `findLinkOfEntry` gives `linkReason` byte-equal to `R`, `linkedBy`, `linkedAt`, and the 4
    unlink values null. An entry with no link: `undefined`. `'abc'`: `undefined`.
  - `it('TC-R1-26-28 (store) after an unlink the link keeps the confirm and has the unlink')`:
    `unlinkEntry` with `different_person`; `findLinkOfEntry` gives `linkReason` of the confirm,
    `unlinkReasonCode`, `unlinkReason`, `unlinkedBy`, `unlinkedAt`.
  - `it('TC-R1-26-15 (store) detectedUntil takes an entry at the exact time and not 1 ms later')`:
    entries at `t`, `t` + 1 ms and `t` − 1 day; `listEntries` and `countEntries` with
    `detectedUntil: t` give 2 entries (the count is 2).
  - `it('TC-R1-26-14 (store) accountMatch takes an entry when 1 of its 2 accounts matches, 1 time')`:
    3 entries: both accounts in `ids`, only `account_b` in `ids`, no account in `ids`. The list has
    the first 2 entries, each 1 time; the count is 2. With the status `duplicate`: 0.
  - `it('TC-R1-26-22 (store) the order is detected_at, then id, and the position works with microseconds')`:
    the 4 entries `H1` to `H4` of the row (the time of `H4` is set with SQL as the superuser).
    `listEntries` with `limit: 1` and `after` of each last row gives `H1`, `H2`, `H3`, `H4`, then
    `[]`. `countEntries` is 4, with or without `after` (the count has no position).
  - Give the field `reason` to each existing call of `insertLink` (the files of "Files").
- [ ] **Step 2: Run and see the failure.** `pnpm exec vitest run test/store.test.ts` in
      `packages/duplicates`. Expected: the new tests fail (`findLinkOfEntry` and `countEntries` are
      not functions; `detectedUntil` and `accountMatch` are ignored).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-81, TC-R1-26-28, TC-R1-26-15, TC-R1-26-14, TC-R1-26-22 (store)`
- [ ] **Step 4: Write the code.** `insertLink` adds the column `link_reason` and the parameter
      `${input.reason}`. `findLinkOfEntry` is 1 fixed `select` on `public.candidate_link` with
      `where entry_id = ${entryId}::uuid`. Export the new names from `src/index.ts`. Update the
      header comment of the file (the link row gets `link_reason` at its insert).
- [ ] **Step 5: Run.** `pnpm build`; `pnpm exec vitest run` in `packages/duplicates`; then
      `pnpm exec vitest run src/duplicate-boundaries.test.ts src/summary-boundaries.test.ts` in
      `packages/repo-tests`. `apps/api` must compile: in `duplicate.service.ts`, give
      `reason` to the call of `insertLink` in this task (1 line; Task 7 has its test). All pass.
- [ ] **Step 6: Commit.** `feat(duplicates): the filter and the count of the queue, and the link of an entry`

## Task 5: The cursor with the filter and the cutoff

Parallel: yes (with Tasks 1, 2, 3, 8).

**Files:**

- Modify: `apps/api/src/duplicate/cursor.ts`, `apps/api/src/duplicate/duplicate.service.ts` (the 2
  calls, with `drive: null` and `olderThanDays: null`)
- Modify: `apps/api/test/duplicate-cursor.unit.test.ts`
- Create: `apps/api/test/queue-cursor.unit.test.ts`

**Interfaces:**

```ts
export interface CursorFilter {
  status: DuplicateStatus;
  drive: string | null;
  olderThanDays: number | null;
}
export interface CursorPosition {
  filter: CursorFilter;
  cutoffText: string | null; // ISO 8601 with ms and Z; null only when olderThanDays is null
  detectedAtText: string;
  id: string;
}
export function encodeCursor(position: CursorPosition): string;
// undefined: the check is wrong, the payload is not canonical, it does not have 7 parts with the
// first part 'v2', a part has a bad form, a filter part is not equal to `filter`, or the cutoff
// is given without olderThanDays (or olderThanDays without the cutoff).
export function decodeCursor(text: string, filter: CursorFilter): CursorPosition | undefined;
```

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/queue-cursor.unit.test.ts`:
    `it('TC-R1-26-23 (cursor) a cursor is valid only for its own filter')`: with
    `F = { status: 'open', drive: 'kpsi26', olderThanDays: 7 }` and a position `P` with
    `cutoffText: '2026-12-08T10:00:00.000Z'`: `decodeCursor(encodeCursor(P), F)` is strictly `P`.
    `undefined` for: another status; `drive: null`; `drive: 'wbpc26'`; `olderThanDays: null`;
    `olderThanDays: 30`; 1 changed character at each position of the text; a cursor with the
    cutoff and `olderThanDays: null` in the payload; an R1-08 payload of 3 parts with a correct
    check; the text `xyz`. A position with no drive and no age works with
    `{ status: 'open', drive: null, olderThanDays: null }`. The text matches
    `/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/` for a drive code of 53 characters and
    `olderThanDays: 365`.
  - Change `TC-R1-08-52 (cursor)` of `duplicate-cursor.unit.test.ts` to the new signature (the same
    assertions with `filter: { status, drive: null, olderThanDays: null }`).
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/queue-cursor.unit.test.ts test/duplicate-cursor.unit.test.ts` in
      `apps/api`. Expected: both fail (the old signature).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-23 (cursor)`
- [ ] **Step 4: Write the code** (planner decision D6). Keep `checkOf`, `TIME_PATTERN` and
      `ID_PATTERN`. Change the 2 calls in the service so that it compiles.
- [ ] **Step 5: Run.** The 2 files and `test/duplicate-queue.test.ts` in `apps/api`. All pass.
- [ ] **Step 6: Commit.** `feat(api): the queue cursor binds the filter and the cutoff`

## Task 6: The list route: the filters, the count, the drive list and the audit value

Parallel: no (needs Tasks 2, 3, 4, 5).

**Files:**

- Modify: `apps/api/src/duplicate/duplicate.dto.ts`, `apps/api/src/duplicate/duplicate.service.ts`
- Create: `apps/api/test/queue-filters.test.ts`, `apps/api/test/queue-paging.test.ts`,
  `apps/api/test/queue-audit.test.ts`
- Modify: `apps/api/test/duplicate-queue.test.ts`,
  `packages/repo-tests/src/duplicate-boundaries.test.ts`

**Interfaces:**

```ts
// duplicate.dto.ts, in ListQueryDto (the pattern of the drive is DRIVE_CODE_PATTERN of @prb/summary)
@IsOptional() @IsString() @Matches(/^[a-z][a-z0-9_]{0,52}$/)
drive?: string;

@IsOptional() @IsString() @Matches(/^([1-9][0-9]?|[12][0-9]{2}|3[0-5][0-9]|36[0-5])$/)
olderThanDays?: string;

// duplicate.service.ts
export const DAY_MS = 86_400_000;
export interface QueuePage {
  items: QueueItem[];
  nextCursor: string | null;
  total: number;     // the entries of the filter, all pages
  drives: string[];  // the codes of the ready drives, in "C" order
}
list(call: DuplicateCall, query: ListQueryDto): Promise<QueuePage>;
```

The steps of `list` (in `guarded`):

1. `filter: CursorFilter` from the query (`status` default `open`; `olderThanDays` as a number).
2. `now = this.runtime.now()`. The position from `decodeCursor(query.cursor, filter)`; `undefined`
   gives `BadRequestException`.
3. The cutoff: no `olderThanDays`: none. First page: `new Date(now.getTime() − n × DAY_MS)`. Next
   page: the cutoff of the cursor; if it is later than `now − n × DAY_MS`: `BadRequestException`.
4. `withAudit(db, context, fn, { newValue })` with the context of R1-08 (`duplicate.list_read`,
   `DUPLICATE_ENTRY_OBJECT_TYPE`). In `fn`: `drives` from `readDashboardDrives(trx)`; a `drive` that
   is not in `drives`: `BadRequestException`; `total = await countEntries(trx, where)`; the rows
   from `listEntries(trx, { ...where, limit: limit + 1, after })`; the items as R1-08; `nextCursor`
   from `encodeCursor({ filter, cutoffText, detectedAtText, id })`.
   `where.accountMatch = (account) => hasApplicationIn(account, drive)` only with a drive.
5. `newValue: (page) => ({ filter: { status, ...(drive ? { drive } : {}), ...(n ? { olderThanDays: n } : {}) }, limit, page: position === null ? 'first' : 'next', returned: page.items.length, total: page.total })`.

- [ ] **Step 1: Write the failing tests** (each file: `useQueueWorld()`; `fq(w)` or `pg(w)`; a
      helper `ids(res)` gives the `id` values of `items`; the staff member logs in at `T0`).
  - `queue-filters.test.ts`:
    - `it('TC-R1-26-13 the list gives the open pairs, oldest first, with the count and the drive list')`:
      `200`; `Cache-Control` is `no-store`; the keys of the body are exactly `drives`, `items`,
      `nextCursor`, `total`; `ids` is `[Q1..Q6]`; the item keys and the account keys of the row;
      `total` 6; `drives` strictly `['kpsi26', 'wbpc26']`; `nextCursor` null; the text has no
      account ID, no mobile number and no `@example.test`.
    - `it('TC-R1-26-14 the drive filter takes a pair when 1 of its 2 accounts has an application in the drive')`:
      (a) `[Q1, Q3, Q4, Q6]`, 4; (b) `[Q2, Q4, Q5]`, 3.
    - `it('TC-R1-26-15 the age filter takes a pair at the exact limit and not 1 ms later')`: (a) to
      (d) at `T0`; then `at26(w, 0.001)` and (e). The lists and the totals of the row.
    - `it('TC-R1-26-16 the filters are joined with AND, and total is the count of the filter')`:
      `PA1`; the 8 cases of the row; each item has the status of the filter.
    - `it('TC-R1-26-17 a bad query gives 400 with no detail and no audit row')`: `it.each` is not
      necessary: 1 loop over the 24 queries of the row (each `encodeURI` text); each
      `expectPlainError(res, 400, 'bad_request')`; the audit counts are equal.
    - `it('TC-R1-26-18 SQL text in a filter value gives 400 and changes nothing')`: the 6 queries;
      the rows of `duplicate_entry` and `candidate_summary` are equal; `records(m)` has no line
      with a PostgreSQL error (`code` of 5 characters, or `err` with `severity`).
    - `it('TC-R1-26-19 an empty queue has total 0 and the drive list')`: both answers strictly
      `{ items: [], nextCursor: null, total: 0, drives: ['kpsi26', 'wbpc26'] }`.
    - `it('TC-R1-26-08 a PRB admin reads each state of the queue and unlinks, and cannot decide')`:
      the 5 reads `200` with `total` 6, 1, 2; the 2 `DD` answers `expectPlainError(403, 'forbidden')`;
      `Q1` open with no link; `UB` `200` with `status` `not_duplicate`; new events: 3
      `duplicate.list_read`, 2 `duplicate.read` (each `actor_role` `prb_admin`, `expectActor` of
      `PA1`), 1 `duplicate.unlink`, 0 `duplicate.decide`.
  - `queue-paging.test.ts` (the `PG` tests have `{ timeout: 120_000 }`):
    - `it('TC-R1-26-20 3 pages of 50, 50 and 20 with total 120 on each page')`: also the 3
      `duplicate.list_read` events with `page` `first`, `next`, `next`, `returned` 50, 50, 20,
      `total` 120.
    - `it('TC-R1-26-21 limit 1 and 100 work, 0 and 101 give 400')`.
    - `it('TC-R1-26-22 pairs with the same detected_at come in the order of the id')`: `H1` to `H4`
      with `seedEntryAt` and the fixed IDs (the microsecond of `H4` with `w.pg.guardOff`); 4 pages
      with `limit=1`; each `detectedAt` is `'2026-12-01T00:00:00.000Z'`; `total` 4 on each page.
    - `it('TC-R1-26-23 a cursor of another filter or a changed cursor gives 400')`: the 11 cases.
      (k): a text of the form of an audit cursor (take 1 from `GET /admin/v1/audit/events` as
      `SA1`, or a base64url text with another check). `400` cases: the audit counts are equal.
      (d): `[Q2]`. (e): `[Q2, Q3]`. (i): `[Q3]`.
    - `it('TC-R1-26-24 the cutoff of the first page stays for the next pages')`: page 1 at `T0`
      `[Q1, Q2]`, `total` 4; `at26(w, 1)`; page 2 `[Q3, Q4]`, `total` 4, `nextCursor` null; a new
      first page `[Q1..Q5]`, `total` 5.
    - `it('TC-R1-26-25 a decision and a new pair between 2 pages give no pair 2 times')`: the row.
  - `queue-audit.test.ts`:
    - `it('TC-R1-26-31 a list read writes 1 audit event with the filter and the counts, and no candidate value')`:
      `SA1` from `IPA` with `UA`; exactly 1 new event and 0 new changes; `action`, `object_type`
      `duplicate_entry`, `object_id` null, `expectActor`, `request_id` equal to `x-request-id`,
      `old_value` null, `reason` null; `new_value` strictly
      `{ filter: { status: 'open', drive: 'kpsi26', olderThanDays: 7 }, limit: 50, page: 'first', returned: 3, total: 3 }`;
      `w.expectNoPersonalData(JSON.stringify(event))` and no account ID of `FQ`.
    - `it('TC-R1-26-32 each list read has its own event, and no event holds the cursor')`: the 3
      `new_value` objects of the row; no event text contains the cursor text; 3 different
      `request_id` values.
    - `it('TC-R1-26-35 (list) a list read with no audit row gives 500 with no data')`:
      `revoke insert on public.audit_event from prb_app` with `w.pg.guardOff` (give it back in
      `finally`); `DL('?drive=kpsi26')`: `expectPlainError(res, 500, 'internal_error')`; the text has
      no `items` and no `total`; exactly 1 log line `duplicate_admin_error` with the request ID;
      `w.expectNoPersonalData` of the log text.
  - `duplicate-queue.test.ts`: `TC-R1-08-51` also asserts `total` 2 and that `drives` is the list
    of the ready drives of the world; `TC-R1-08-53` expects
    `{ items: [], nextCursor: null, total: 0, drives: <the same list> }`. Change each assertion of a
    null `new_value` of `duplicate.list_read` (find them with
    `grep -rn "list_read" apps/api/test`).
  - `packages/repo-tests/src/duplicate-boundaries.test.ts`:
    `it('TC-R1-26-06 the read functions of the queue use only parameters')`: the files
    `packages/duplicates/src/store.ts`, `packages/summary/src/read.ts` and each `.ts` file of
    `apps/api/src/duplicate/`. No file text contains `sql.raw(`, `sql.lit(`, `sql.ref(`, `sql.id(`,
    `sql.table(`, `sql.join(` or `.unsafe(`. No code line of `apps/api/src/duplicate/` and
    `packages/duplicates/src/` contains `candidate_summary`. In the 3 groups, each code line
    (`codeLinesOf`) that matches `/[`'"]\s*(select|insert|update|delete|with)\b/i`also matches`/sql(<[^>]*>)?`\s*(select|insert|update|delete|with)\b/i` (SQL text is only in the `sql` tag).
    `duplicate.service.ts` contains `hasApplicationIn(` and `countEntries(`.
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/queue-filters.test.ts test/queue-paging.test.ts test/queue-audit.test.ts test/duplicate-queue.test.ts`
      in `apps/api`. Expected: the tests with `total`, `drives`, `drive` or `olderThanDays` fail
      (`400` for the new keys, `total` is `undefined`, `new_value` is null).
      `pnpm exec vitest run src/duplicate-boundaries.test.ts` in `packages/repo-tests`: `TC-R1-26-06`
      fails (no `hasApplicationIn(` in the service).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-06, TC-R1-26-08, TC-R1-26-13 to TC-R1-26-25, TC-R1-26-31, TC-R1-26-32, TC-R1-26-35`
- [ ] **Step 4: Write the code** of "Interfaces" and of the steps of `list`. Update the header
      comment of the service and of the DTO.
- [ ] **Step 5: Run.** The files of Step 2, then `pnpm exec vitest run test/duplicate-*.test.ts test/unlink*.test.ts test/queue-*.test.ts`
      in `apps/api`, and the 2 boundary tests in `packages/repo-tests`. All pass.
- [ ] **Step 6: Commit.** `feat(api): the filters, the count and the drive list of the duplicate queue`

## Task 7: The pair route: the confirm and the unlink detail; the audit of the reads

Parallel: no (needs Task 6; the same service file).

**Files:**

- Modify: `apps/api/src/duplicate/duplicate.service.ts`
- Create: `apps/api/test/queue-pair.test.ts`
- Modify: `apps/api/test/queue-audit.test.ts`, `apps/api/test/duplicate-queue.test.ts`
  (`TC-R1-08-54`), `apps/api/test/unlink.test.ts` (`TC-R1-50-35`)

**Interfaces:**

```ts
export interface EntryView {
  id: string;
  status: DuplicateStatus;
  detectedAt: string;
  score: number;
  fields: MatchFields;
  accounts: [EntryAccount, EntryAccount];
  // The decision of the entry. For an unlinked pair: the confirm that made the link (reason null
  // for a link made before migration 0019).
  decision: {
    decision: DuplicateDecision;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string };
  } | null;
  unlink: {
    reasonCode: UnlinkReasonCode;
    reason: string;
    unlinkedAt: string;
    unlinkedBy: { name: string };
  } | null;
}
```

`decisionOf` becomes `private async historyOf(trx, entry): Promise<Pick<EntryView, 'decision' | 'unlink'>>`
(planner decision D10). The names come from `findStaffById`. `decide` gives `reason` to
`insertLink` (the line of Task 4).

- [ ] **Step 1: Write the failing tests.**
  - `queue-pair.test.ts` with `useQueueWorld()`:
    - `it('TC-R1-26-26 an open pair has only the fields of the match rule, and decision and unlink null')`:
      `withE12(w)`; the keys of the body are exactly `accounts`, `decision`, `detectedAt`, `fields`,
      `id`, `score`, `status`, `unlink`; `fields` strictly 4 times `true`; the 6 account keys; the
      values of the row; no account ID, mobile number, `@example.test` or `aadhaar` in the text.
    - `it('TC-R1-26-27 a decided pair has its decision and unlink null')`: `PU4` links `e(1,2)` and
      refuses `e(3,4)` at `at26(w, -3600)`; `PA1` reads at `T0`. `decision` strictly
      `{ decision, reason: R1, decidedAt: '2026-12-15T09:00:00.000Z', decidedBy: { name: <PU4 name> } }`;
      `unlink` null.
    - `it('TC-R1-26-28 an unlinked pair shows the confirm as the decision and the unlink next to it')`:
      the link at `at26(w, -3600)`, the unlink by `PA1` at `at26(w, -1800)`. `PU4` and `PA1` get
      the same body: `status` `not_duplicate`; `decision` with `decision: 'duplicate'`,
      `reason: R1`, `decidedAt: '2026-12-15T09:00:00.000Z'`, the name of `PU4`; `unlink` strictly
      `{ reasonCode: 'different_person', reason: U1, unlinkedAt: '2026-12-15T09:30:00.000Z', unlinkedBy: { name: <PA1 name> } }`.
      The text has no staff ID and no account ID. The stored `link_reason` is `R1`.
    - `it('TC-R1-26-28 (old link) a link with no stored reason gives decision.reason null')`: set
      `link_reason` to null with `w.pg.guardOff` before the unlink; `decision.reason` is null.
    - `it('TC-R1-26-29 the entry ID of the path: 404, 400, and capital letters')`: the 7 cases;
      (a) to (c) `expectPlainError(404, 'duplicate_not_found')`; (d) to (f)
      `expectPlainError(400, 'bad_request')`; the audit counts are equal for (a) to (f); (g) `200`
      with the `id` in lower case and 1 `duplicate.read` event with `object_id` in lower case.
    - `it('TC-R1-26-30 Bengali names and spelling variants come as stored')`: `C3`, `C4`, `C8`,
      `C9`, `c12`, `c13`; `w.settle()`; `DL` and 3 times `DG`. Each of the 8 names is in the answer
      text, compared with `Buffer.from(name.normalize('NFC'), 'utf8')` and
      `Buffer.from(res.text, 'utf8').includes(...)`. `fields.name` of `e(12,13)` is `true`. The
      keys are the lists of TC-R1-26-13 and TC-R1-26-26. `content-type` is
      `application/json; charset=utf-8`.
  - `queue-audit.test.ts`:
    - `it('TC-R1-26-33 each pair read of a PRB admin writes 1 audit event')`: 2 events with
      `object_type` `duplicate_entry`, `object_id` in lower case, `old_value` and `new_value` null,
      `actor_role` `prb_admin`; 0 changes; the row of `Q1` is equal.
    - `it('TC-R1-26-35 (pair) a pair read with no audit row gives 500 with no data')`: as the list
      test, with `DG(Q1)`; the text has no `accounts`.
    - `it('TC-R1-26-34 a refused read writes no audit event')`: after `fq`, note the counts; send 1
      read of each kind: no cookie (`401`), `PU1` (`403`), `PU4` with `?drive=zz99` (`400`), `PU4`
      with a cursor of another filter (`400`), `PU4` with a random UUID (`404`), `PU4` with `abc`
      (`400`). The counts are equal, and no event of these requests has the action
      `duplicate.list_read` or `duplicate.read`.
    - `it('TC-R1-26-37 no error answer of the duplicate routes has a technical detail')`: collect 1
      answer of each status: `401`, `403`, `400`, `404`, `409` (`DD` of a decided pair), `422`
      (`DD` with no reason) and `500` (the revoke of TC-R1-26-35). Each: `expectPlainError`; no
      header value contains `duplicate_entry`, `candidate_link`, `candidate_summary`, a path with
      `/apps/` or `/packages/`, or a name of `FQ`.
  - Change `TC-R1-08-54`: the body also matches `{ unlink: null }` for the 2 entries. Change
    `TC-R1-50-35`: `decision` is strictly
    `{ decision: 'duplicate', reason: R1, decidedAt: '2026-12-10T10:10:00.000Z', decidedBy: { name: pu4.seeded.account.name } }`;
    `unlink` is strictly
    `{ reasonCode: 'different_person', reason: U1, unlinkedAt: '2026-12-10T10:15:00.000Z', unlinkedBy: { name: pa1.seeded.account.name } }`;
    the key list has `unlink`. The other assertions stay.
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/queue-pair.test.ts test/queue-audit.test.ts test/duplicate-queue.test.ts test/unlink.test.ts`
      in `apps/api`. Expected: TC-R1-26-26, -27, -28, TC-R1-08-54 and TC-R1-50-35 fail (no key
      `unlink`; the decision of an unlinked pair is the unlink). TC-R1-26-29, -33, -34, -37 are
      guard tests (note 3).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-26 to TC-R1-26-30, TC-R1-26-33, TC-R1-26-34, TC-R1-26-35, TC-R1-26-37`
- [ ] **Step 4: Write the code** of "Interfaces".
- [ ] **Step 5: Run all tests of `apps/api`** that have `duplicate`, `unlink` or `queue` in the
      name, and `test/e2e/duplicate-flows.e2e.test.ts`. All pass. Repair a test of R1-08 or R1-50
      only when its cause is a change of this plan, and list it.
- [ ] **Step 6: Commit.** `feat(api): the pair answer has the confirm and the unlink detail`

## Task 8: The console functions, texts and form token

Parallel: yes (with Tasks 1 to 7).

**Files:**

- Create: `apps/console/lib/duplicate-view.ts`, `apps/console/test/duplicate-view.test.ts`
- Modify: `apps/console/lib/messages.ts` (new export `DUPLICATE_TEXT`; change no existing text),
  `apps/console/lib/form-token.server.ts`, `apps/console/test/form-token.test.ts`,
  `apps/console/lib/audit-view.ts` (export the existing constant `MONTHS`)

**Interfaces:**

```ts
// apps/console/lib/duplicate-view.ts (no 'server-only': the client form uses it; it imports no
// .server module as a value)
export const DUPLICATE_ACTIONS = ['confirm', 'refuse', 'unlink'] as const;
export type DuplicateAction = (typeof DUPLICATE_ACTIONS)[number];
export const UNLINK_CODES = [
  'different_person',
  'wrong_decision',
  'data_entry_error',
  'other',
] as const;
export const ENTRY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type FormErrorCode = 'reason_code_invalid' | 'reason_required' | 'reason_too_long';
export const DUPLICATE_NOTICES = [
  'confirmed',
  'refused',
  'unlinked',
  'unlinked-still-linked',
  'already-decided',
  'not-linked',
] as const;
export type DuplicateNoticeKey = (typeof DUPLICATE_NOTICES)[number];

export interface QueueAccountView {
  registrationNo: string;
  name: string;
  fatherName: string | null;
  motherName: string | null;
}
export interface DuplicateQueueAnswer {
  items: {
    id: string;
    status: string;
    detectedAt: string;
    score: number;
    accounts: [QueueAccountView, QueueAccountView];
  }[];
  nextCursor: string | null;
  total: number;
  drives: string[];
}
export interface DuplicatePairAnswer {
  id: string;
  status: string;
  detectedAt: string;
  score: number;
  fields: { name: boolean; dateOfBirth: boolean; fatherName: boolean; motherName: boolean };
  accounts: [
    QueueAccountView & { dateOfBirth: string },
    QueueAccountView & { dateOfBirth: string },
  ];
  decision: {
    decision: string;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string };
  } | null;
  unlink: {
    reasonCode: string;
    reason: string;
    unlinkedAt: string;
    unlinkedBy: { name: string };
  } | null;
}

export interface QueuePageQuery {
  status: 'open' | 'duplicate' | 'not_duplicate';
  drive: string | null;
  age: '7' | '30' | null;
  cursor: string | null;
}
export function queueQuery(
  params: Record<string, string | string[] | undefined>,
): { page: QueuePageQuery; api: Record<string, string> } | { error: string };
export function queueHref(
  page: Pick<QueuePageQuery, 'status' | 'drive' | 'age'>,
  cursor?: string | null,
): string; // '/duplicates' for the default filter and no cursor
export function backHref(referer: string | null): string; // D15
export function pairActions(me: MeLike | undefined, status: string): DuplicateAction[];
export interface PairCell {
  text: string;
  lang?: 'bn';
}
export interface PairRow {
  key: 'registrationNo' | 'name' | 'dateOfBirth' | 'fatherName' | 'motherName';
  label: string;
  cells: [PairCell, PairCell];
  match: string;
}
export function pairRows(pair: DuplicatePairAnswer): PairRow[];
export type DuplicateOutcome =
  | { kind: 'notice'; notice: DuplicateNoticeKey }
  | { kind: 'form-error'; error: FormErrorCode }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };
export function duplicateNotice(
  action: DuplicateAction,
  answer: { status: number; body: unknown } | { network: true },
): DuplicateOutcome;
export function formErrorText(error: FormErrorCode): string;
export function readPairNotice(
  params: Record<string, string | string[] | undefined>,
): DuplicateNoticeKey | undefined;
export function readFormError(
  params: Record<string, string | string[] | undefined>,
): { form: DuplicateAction; errors: FormErrorCode[] } | undefined;
export function stateWord(status: string, unlinked?: boolean): string;
export function decisionWord(decision: string): string;
export function reasonCodeWord(code: string): string;
export function formatBirthDate(value: string): string; // '2003-08-14' -> '14 Aug 2003'
export function scoreText(score: number): string; // '92 of 100'
export function countText(total: number): string;
export function reasonCodeError(code: string): 'reason_code_invalid' | null;
export { REASON_MAX, reasonError } from './drive-view';

// apps/console/lib/form-token.server.ts
/** base64url(HMAC-SHA256(key = session token, 'duplicate-act:<entry id in lower case>:<action>')). */
export function duplicateTokenOf(
  sessionToken: string,
  entryId: string,
  action: DuplicateAction,
): string;
export function duplicateTokenOk(
  sessionToken: string,
  entryId: string,
  action: DuplicateAction,
  given: unknown,
): boolean;
```

Rules: `pairActions` uses `allows(me.role, grantsOf(me), code, { kind: 'all' })` of
`@prb/staff/catalogue`: status `open` and `duplicate.check` gives `['confirm', 'refuse']`; status
`duplicate` and `duplicate.unlink` gives `['unlink']`; else `[]`. `duplicateNotice`: `200` gives
`confirmed`, `refused`, `unlinked` or (body `stillLinked === true`) `unlinked-still-linked`; `409`
with `duplicate_already_decided` gives `already-decided`, with `duplicate_not_linked` gives
`not-linked`; `422` with 1 of the 3 codes gives `form-error`; `401` `session-ended`; `403`
`no-access`; `404` `not-found`; each other answer and a network error `failed`. `reasonCodeError`
uses `UNLINK_CODES.includes` on a string (never a property read of an object). `DUPLICATE_TEXT` has
each text of the table "Screen texts" of the test-case file, with these exact words.

- [ ] **Step 1: Write the failing tests** in `apps/console/test/duplicate-view.test.ts` (the spy
      of `allows` as in `navigation.test.ts`) and `test/form-token.test.ts`:
  - `it('TC-R1-26-04 the actions of the pair page follow allows() and the status')`: the 9 cases
    with `SA1`, `PA1`, `PU4` (an active grant `duplicate.check` with no drive) and `PU7` (no
    permission in the `/me` answer). `allows` was called with `'duplicate.check'` and
    `'duplicate.unlink'` and `{ kind: 'all' }`. `me` `undefined`: `[]`.
  - `it('TC-R1-26-50 the query of /duplicates gives the API query or the filter error')`: (a) to
    (h) of the row: `api` strictly `{ status: 'open' }`,
    `{ status: 'duplicate', drive: 'kpsi26', olderThanDays: '30' }`,
    `{ status: 'open', olderThanDays: '7', cursor: 'K' }` (use a cursor text of the valid form in
    place of `K`); (d) to (g) strictly
    `{ error: 'The filter is not valid. Check the values and try again.' }`; (h)
    `{ status: 'open' }`. A cursor with a bad form: the error. `queueHref` of the default filter is
    `/duplicates`; with `drive: 'kpsi26'`, `age: '7'`: `/duplicates?status=open&drive=kpsi26&age=7`.
    `backHref('http://127.0.0.1:3102/duplicates?age=7')` is `/duplicates?status=open&age=7`;
    `backHref(null)`, a referer with the path `/audit-log` and a referer with `age=14` give
    `/duplicates`.
  - `it('TC-R1-26-51 the state words, the reason code words, the times and the count text')`: each
    value of the row (`stateWord('not_duplicate', true)` is "Not the same person (unlinked)";
    `formatIst` gives "15 Dec 2026, 15:30:00 IST" and "15 Dec 2026, 23:59:59 IST").
  - `it('TC-R1-26-52 the rows of the pair table have only the fields of the match rule')`: (a) 5
    rows in the order of the row, no row for `registeredAt`; (b) the cell "Not given" and the
    match "No"; (c) the cell of `রহিম শেখ` has `lang: 'bn'`, the cell of `RAHIM SHEIKH` has no
    `lang`. Each cell is a plain text.
  - `it('TC-R1-26-53 each answer of the admin group gives a notice, a form error or a plain page')`:
    the 15 answers of the row. No text of `DUPLICATE_TEXT` matches
    `/duplicate_|reason_|_invalid|internal_error|bad_request/`.
  - `it('TC-R1-26-55 the reason check counts code points, and the reason code check uses the closed list')`:
    the 9 reasons and the 6 codes. `UNLINK_CODES` is equal to the list of the source text of
    `packages/duplicates/src/store.ts` (read the file; take the array after
    `UNLINK_REASON_CODES = `).
  - `test/form-token.test.ts`:
    `it('TC-R1-26-54 the form token of a duplicate action is bound to the session, the entry and the action')`:
    (a) `true`; (b) to (e), (g), (h) `false`; (f) `true`; a number or `null` as the token: `false`,
    no error. The token of `duplicateTokenOf` is not equal to `formTokenOf` of the same texts.
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/duplicate-view.test.ts test/form-token.test.ts` in `apps/console`.
      Expected: the import of `../lib/duplicate-view.js` fails; `duplicateTokenOf` is not exported.
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-04, TC-R1-26-50 to TC-R1-26-55`
- [ ] **Step 4: Write the code** of "Interfaces".
- [ ] **Step 5: Run** the 2 files, `test/messages.test.ts` and `test/boundaries.test.ts`. All pass.
- [ ] **Step 6: Commit.** `feat(console): the functions, the texts and the form token of the duplicate pages`

## Task 9: The calls of the console server to the admin group

Parallel: no (needs Task 8).

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts`, `apps/console/test/boundaries.test.ts`
- Create: `apps/console/test/duplicate-api.test.ts`

**Interfaces:**

```ts
// ---- The duplicate queue (R1-26). ----
export type DuplicateListLoaded = Loaded<DuplicateQueueAnswer> | { status: 'bad_request' };

/** GET /admin/v1/duplicates with the query of queueQuery(). The log line has only the path. */
export function getDuplicates(
  token: string,
  forward: Forward,
  query: Record<string, string>,
): Promise<DuplicateListLoaded>;

/** GET /admin/v1/duplicates/:id. An id that is not a UUID makes no call and gives not_found. */
export function getDuplicate(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DuplicatePairAnswer>>;

/**
 * 1 POST of an action: confirm and refuse go to /decision, unlink goes to /unlink (a closed map).
 * The body is the JSON of the given keys. An id that is not a UUID or an action that is not known
 * makes no call and gives { status: 404, body: null }.
 */
export function actDuplicate(
  token: string,
  forward: Forward & { origin: string | null },
  id: string,
  action: DuplicateAction,
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }>;
```

`getDuplicates` maps `400` to `bad_request`, and each other status as `load()`. The path uses the
ID in lower case. Refactor step: `act` and `actDuplicate` use 1 private function for the `POST`.

- [ ] **Step 1: Write the failing tests** (the fetch mock of `test/drive-api.test.ts`):
  - `it('TC-R1-26-40 (client) the calls send only the cookie, the forwarded values and the given body')`:
    `getDuplicates(..., { status: 'open', drive: 'kpsi26', olderThanDays: '7' })` calls
    `/admin/v1/duplicates?status=open&drive=kpsi26&olderThanDays=7` with the headers `cookie`,
    `user-agent`, `x-forwarded-for` and `cache: 'no-store'`. `actDuplicate(..., id, 'confirm',
{ decision: 'duplicate', reason: 'x' })` sends `POST /admin/v1/duplicates/<id>/decision` with
    the body text exactly `{"decision":"duplicate","reason":"x"}` and the header `origin` of the
    request; `'unlink'` goes to `/unlink`. An ID in capital letters goes in lower case.
  - `it('TC-R1-26-70 (client) an id that is not a UUID makes no call')`: `getDuplicate(..., 'abc')`
    is `{ status: 'not_found' }` and `actDuplicate(..., 'abc', ...)` is
    `{ status: 404, body: null }`; `fetch` was not called. `actDuplicate` with the action `merge`:
    the same.
  - `it('TC-R1-26-59 (client) a 400 of the list gives bad_request, a 500 gives unavailable with a log line that has no query')`:
    the log line (`log` spy) has the path `/admin/v1/duplicates` and no `drive=`.
  - `test/boundaries.test.ts`:
    `it('TC-R1-26-05 the duplicate pages call only the admin group, through the server module')`:
    `package.json` has no `@prb/duplicates` in `dependencies` and `devDependencies`; no source file
    contains `from '@prb/duplicates'`; the source files that contain `/admin/v1/duplicates` are
    exactly `['lib/admin-api.server.ts']`; the browser files (`browserFiles`) of the roots contain
    `lib/duplicate-view.ts` after Task 12 (in this task: when
    `components/duplicates/PairActionForm.tsx` exists) and no `.server` module.
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/duplicate-api.test.ts test/boundaries.test.ts`. Expected: the
      functions are not exported; `TC-R1-26-05` fails (no file has `/admin/v1/duplicates`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-05, TC-R1-26-40 (client), TC-R1-26-59 (client), TC-R1-26-70 (client)`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** the 2 files, `test/drive-api.test.ts`, `test/audit-api.test.ts` and
      `test/admin-api-server.test.ts`. All pass.
- [ ] **Step 6: Commit.** `feat(console): the calls of the duplicate queue to the admin group`

## Task 10: The e2e world of the duplicate pages (test support)

Parallel: no (needs Task 7 for the routes; it has no product code).

**Files:**

- Create: `apps/console/e2e/admin/duplicate-world.ts`, `apps/console/e2e/admin/duplicate-pages.ts`
- Modify: `apps/console/e2e/admin/world.ts` (`SeedName` and `SEEDS` get `PU5`: `PRITAM BOSE`,
  `prb_user`, grant `duplicate.review` in `kpsi26`; and `PU7`: `TAPAN KAR`, `prb_user`, grant
  `duplicate.check` with no drive), `apps/console/package.json` (devDependencies `@prb/accounts`
  and `@prb/profile`, `workspace:*`), `pnpm-lock.yaml` (run `pnpm install`)

**Interfaces:**

```ts
// apps/console/e2e/admin/duplicate-world.ts (test support; no test)
export const T26 = Date.parse('2026-12-15T10:00:00.000Z');
export const R1 = 'Same person: same photo and same address';
export const U1 = 'Different persons: the photos and the signatures differ';
export const RB = 'ভিন্ন ব্যক্তি: ভিন্ন ছবি ও ভিন্ন ঠিকানা'.normalize('NFC');
export interface SeedCandidate {
  id: string;
  registrationNo: string;
  name: string;
}
export type Named = 'C1' | 'C2' | 'C3' | 'C4' | 'C8' | 'C9' | 'C10' | 'C12' | 'C13';
export interface DuplicateE2e {
  // The superuser with session_replication_role = replica (no trigger): delete candidate_link,
  // duplicate_entry, duplicate_check_work, candidate_summary, candidate_profile and
  // candidate_account; state 'failed' for kpc26 (ready: kpsi26, wbpc26); the rights of prb_app
  // that a test takes away; then control.clock(T26).
  reset(): Promise<void>;
  // insertAccount of @prb/accounts and writeSection of @prb/profile in withAudit ('test.seed'), 1
  // password hash for all accounts. mother default 'MITA MONDAL'.
  candidate(input: {
    name: string;
    dateOfBirth: string;
    mobile: string;
    father?: string | null;
    mother?: string | null;
  }): Promise<SeedCandidate>;
  named(name: Named): Promise<SeedCandidate>; // the values of the test-case file
  // 1 open row of duplicate_entry (the superuser, no trigger): the pair in the order of the uuid
  // type, score default 95, the 4 fields true, detected_at default the clock of M.
  entry(
    x: SeedCandidate,
    y: SeedCandidate,
    options?: {
      id?: string;
      detectedAt?: string;
      score?: number;
      fields?: Partial<Record<'name' | 'dateOfBirth' | 'fatherName' | 'motherName', boolean>>;
    },
  ): Promise<string>;
  summary(
    rows: readonly {
      drive: string;
      applicationId: number;
      candidate: SeedCandidate;
      state: string | null;
    }[],
  ): Promise<void>;
  // The route of M through the console origin, with an own request context and login of `by` at
  // the time atMs (default T26 − 3 600 000 for decide, T26 − 1 800 000 for unlink); then
  // control.clock(T26). Expects 200.
  decide(
    by: SeedName,
    entryId: string,
    decision: 'duplicate' | 'not_duplicate',
    reason?: string,
    atMs?: number,
  ): Promise<void>;
  unlink(
    by: SeedName,
    entryId: string,
    body?: { reasonCode: string; reason: string },
    atMs?: number,
  ): Promise<void>;
  revokeDuplicateCheck(name: SeedName): Promise<void>; // SA1 uses the R1-07 route, with a reason
  fq(): Promise<{
    q: Record<'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9', string>;
    a: SeedCandidate[];
  }>;
  pg(): Promise<string[]>; // G001..G120
  entryRow(id: string): Promise<Row | undefined>;
  linkRow(entryId: string): Promise<Row | undefined>;
  take(right: 'audit-insert' | 'entry-update'): Promise<void>;
  give(right: 'audit-insert' | 'entry-update'): Promise<void>;
}
export function duplicateWorld(world: World, playwright: { request: APIRequest }): DuplicateE2e;

// apps/console/e2e/admin/duplicate-pages.ts
export function pairLink(page: Page, reg1: string, reg2: string): Locator; // "View the pair of ..."
export function openPair(page: Page, link: Locator, id: string): Promise<void>; // click again until the URL is /duplicates/<id>
export function queueRows(page: Page): Promise<string[][]>; // the cell texts of "Duplicate pairs"
export function field(page: Page, label: string): Locator;
export const TECHNICAL: readonly string[]; // 'bad_request', 'internal_error', 'duplicate_not_found', '    at ', 'select ', 'ECONNREFUSED'
```

- [ ] **Step 1: Write the helpers.** `fq()` and `pg()` make the worlds of the test-case file. The
      staff accounts come from `world.seed`.
- [ ] **Step 2: Check the helpers** with `e2e/admin/harness.spec.ts`: add
      `test('TC-R1-26-13 (world) the e2e world makes FQ', ...)`: `dup.reset()`; `dup.fq()`; as
      `SA1` (`world.logIn(page, 'SA1')`), `page.request.get('/admin/v1/duplicates')` gives `200`
      with `total` 6, the IDs `Q1` to `Q6` and `drives` `['kpsi26', 'wbpc26']`;
      `?status=not_duplicate` gives `[Q8, Q9]`. Run the spec with the e2e command. Expected: pass
      (the API of Tasks 6 and 7 exists; this is a test of the test support).
- [ ] **Step 3: Commit.** `test: the e2e world of the duplicate pages`

## Task 11: The queue page and the navigation

Parallel: yes (with Task 12; needs Tasks 2, 9, 10).

**Files:**

- Create: `apps/console/app/duplicates/page.tsx`,
  `apps/console/components/duplicates/QueueFilterForm.tsx`,
  `apps/console/components/duplicates/QueueTable.tsx`,
  `apps/console/e2e/admin/duplicates-list.spec.ts`
- Create or modify: `apps/console/test/duplicate-components.test.tsx`
- Modify: `apps/console/lib/navigation.ts`, `apps/console/test/navigation.test.ts`,
  `apps/console/test/audit-view.test.ts`, and each console e2e spec that has an exact list of the
  navigation links of `SA1` or `PA1` (find them with
  `grep -rn "'Audit log'" apps/console/e2e`; add `'Duplicate check'` before `'Audit log'`)

**Interfaces:**

```ts
// apps/console/lib/navigation.ts
export const BUILT_FUNCTIONS: readonly ConsoleFunctionKey[] = ['dashboard', 'drives', 'duplicates', 'audit'];
// in FUNCTION_RULE:
duplicates: 'duplicate.read',

// components (server components; no 'use client')
export function QueueFilterForm(props: { page: Pick<QueuePageQuery, 'status' | 'drive' | 'age'>;
  drives: readonly string[] }): ReactElement;
export function QueueTable(props: { items: DuplicateQueueAnswer['items'] }): ReactElement;
```

The page (the pattern of `app/audit-log/page.tsx`): `readState = cache(async (key: string) => ...)`
reads `queueQuery`; an error makes no call. Else `pageCall(queueHref(page, page.cursor))` and
`getDuplicates(call.token, call.forward, api)`. `unauthorized`: `redirect(endedPath(...))`.
`forbidden`: `forbidden()`. `bad_request` and the query error: the `ErrorSummary` with
`DUPLICATE_TEXT.badFilter` (status `200`), the title with "Error: ", the form still shows.
`unavailable` and `not_found`: a `Notice` with tone `danger` with
"The duplicate queue cannot be shown now. Try again later." and the request ID. `ok`: `h1`
"Duplicate check"; the form (`method="get"`, `action="/duplicates#results"`, `h2` "Filters", the 3
`select` fields with a visible `label`, "Apply filters", and "Clear filters" as a link to
`/duplicates`); `FocusHeading` `id="results"` "Results"; `<p role="status">` with `countText(total)`;
the `EmptyState` or the table; a `nav` with "First page" (only with a cursor) and "Next page" (only
with `nextCursor`), both from `queueHref`. The drive options: "All drives" and each code of
`drives`. The table: caption "Duplicate pairs"; the columns of the test-case file; the time with
`formatIst`; each candidate cell has the name (with `lang` from `langOf`) and the registration
number; the state with `stateWord`; the link `/duplicates/<id>` with the text
"View the pair of `<reg 1>` and `<reg 2>`".

- [ ] **Step 1: Write the failing tests.**
  - `test/navigation.test.ts`:
    `it('TC-R1-26-03 the navigation shows Duplicate check only with duplicate.read')`:
    `consoleNavigation(x, BUILT_FUNCTIONS)`: `SA1` and `PA1`
    `['dashboard', 'drives', 'duplicates', 'audit']`; `PU4` `['duplicates']`; `PU1`, `PU5`
    (grant `duplicate.review` in `kpsi26`), `PU7` (no permission), `BOSS` `[]`.
    `firstPath({ ...PU4, passwordMustChange: false }, '/')` is `/duplicates`. `allows` was called
    with `'duplicate.read'`. Change `TC-R1-24-32` (`PA1` with all keys:
    `['dashboard', 'drives', 'duplicates', 'audit']`), `TC-R1-24-33` and `TC-R1-29-69` (the built
    list and the lists of `SA1`, `PA1`; `PU4` `['duplicates']`), and `TC-R1-28-63` of
    `test/audit-view.test.ts` in the same way.
  - `test/duplicate-components.test.tsx` (the pattern of `test/audit-components.test.tsx`):
    - `it('TC-R1-26-56 (table) the list table shows each pair with its link')`: the caption, the 6
      column heads with `scope="col"`, 1 row for each item, the link text and `href`, the time
      "1 Nov 2026, 15:30:00 IST" for `2026-11-01T10:00:00.000Z`, and `lang="bn"` only on a Bengali
      name.
    - `it('TC-R1-26-57 (form) the filter form keeps the values and has the drive options')`:
      the 3 labels, the selected options, the options of "Drive" `['All drives', 'kpsi26', 'wbpc26']`,
      `method="get"`, the 2 controls "Apply filters" and "Clear filters" (`href="/duplicates"`).
  - `e2e/admin/duplicates-list.spec.ts` (each test starts with `dup.reset()`; an `afterEach` calls
    `dup.reset()`):
    - `test('TC-R1-26-56 a PRB user with the grant lands on the queue and sees the open pairs')`:
      `fq`; `signInInBrowser(page, world, 'PU4')`; the URL, the navigation (`navLinks` has exactly
      "Duplicate check" with `aria-current="page"`), the `h1`, the 3 field values, the count text,
      6 rows in the order `Q1` to `Q6`, the cells of the first row.
    - `test('TC-R1-26-57 the filters change the list, the count and the URL')`: the options of
      "Drive"; the 3 steps of the row; the live region is `getByRole('status')` with the count
      text; after the first apply `new URL(page.url()).search` is
      `?status=open&drive=kpsi26&age=7`; after "Clear filters" the URL path and search are
      `/duplicates` and empty.
    - `test('TC-R1-26-58 Next page and First page walk the 120 pairs')`: `pg`;
      `test.setTimeout(120_000)`.
    - `test('TC-R1-26-59 the empty state, a bad filter and a list error')`: (a) the `EmptyState`
      texts and no table; (b), (c), (d): the response status of `page.goto` is `200`, the
      `ErrorSummary` heading "There is a problem" with the text, the summary has the focus, the
      title starts with "Error: ", the form shows; (e) `dup.take('audit-insert')`, the text and
      `Request ID: `; for each page, no text of `TECHNICAL` is in `main`.
- [ ] **Step 2: Run and see the failure.**
      `pnpm exec vitest run test/navigation.test.ts test/audit-view.test.ts test/duplicate-components.test.tsx`:
      `TC-R1-26-03` fails (`BUILT_FUNCTIONS` has no `duplicates`); the component import fails. The
      e2e spec: each test fails (the page `/duplicates` gives `404`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-03, TC-R1-26-56 to TC-R1-26-59`
- [ ] **Step 4: Write the code.** The page, the 2 components, the navigation.
- [ ] **Step 5: Run** all unit tests of `apps/console` (`pnpm exec vitest run`), then the e2e spec
      and the changed e2e specs. All pass.
- [ ] **Step 6: Commit.** `feat(console): the queue page of the duplicate check`

## Task 12: The pair page and the action route

Parallel: yes (with Task 11; needs Tasks 9 and 10).

**Files:**

- Create: `apps/console/app/duplicates/[id]/page.tsx`,
  `apps/console/app/duplicates/[id]/not-found.tsx`,
  `apps/console/app/duplicates/[id]/act/route.ts`,
  `apps/console/components/duplicates/PairTable.tsx`,
  `apps/console/components/duplicates/PairActionForm.tsx`,
  `apps/console/components/duplicates/DuplicateNotice.tsx`,
  `apps/console/test/duplicate-act-route.test.ts`,
  `apps/console/e2e/admin/duplicates-pair.spec.ts`
- Modify: `apps/console/test/duplicate-components.test.tsx`, `apps/console/test/boundaries.test.ts`

**Interfaces:**

```ts
// act/route.ts
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response>;

// components
export function PairTable(props: { rows: readonly PairRow[] }): ReactElement; // server
export function PairActionForm(props: {
  // 'use client'
  url: string;
  action: DuplicateAction;
  token: string;
  id: string; // 'confirm-reason' | 'refuse-reason' | 'unlink-reason'
  fieldLabel: string;
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
  serverErrors?: readonly FormErrorCode[] | undefined;
}): ReactElement;
export function DuplicateNotice(props: { notice: DuplicateNoticeKey }): ReactElement; // 'use client'
```

The route (the pattern of `app/drives/[code]/versions/[version]/act/route.ts`), in this order:

1. The path ID does not match `ENTRY_ID`: the plain `404` page. Else `id` in lower case and
   `page = /duplicates/<id>`.
2. No session cookie of the form: `303` to `endedPath(page)`.
3. The field `action` is not in `DUPLICATE_ACTIONS`: the plain `404` page.
4. `duplicateTokenOk(token, id, action, form.get('token'))` is false: the plain `403` page with
   `TEXT.noAccess`.
5. The checks: `reasonError(reason)`; for `unlink` also an empty `reasonCode` (after `trim`) gives
   `reason_code_invalid` first. An error: `303` to `<page>?form=<action>&error=<code>` (1 `error`
   for each code, in the order code, reason). No call.
6. The body: `confirm` `{ decision: 'duplicate', reason }`; `refuse`
   `{ decision: 'not_duplicate', reason }`; `unlink` `{ reasonCode, reason }`. No other form field
   goes into the body.
7. `actDuplicate(...)` with the forwarded values (`clientIpOf`, `user-agent`, the request ID,
   `origin`). `duplicateNotice(action, answer)`: `notice` gives `303` to `<page>?notice=<key>`;
   `form-error` gives the redirect of step 5; `session-ended` gives `303` to `endedPath(page)`;
   `no-access` the `403` page; `not-found` the `404` page with "Duplicate pair not found";
   `failed` the plain page with `TEXT.actionFailedTitle`, `TEXT.actionFailed` and the request ID
   (status `503` for a network error, else `500`).

Each answer has `Cache-Control: no-store`. The route logs nothing of the form.

The page (the pattern of the version page): an ID that is not a UUID: `notFound()` with no call
(also in `generateMetadata`). `readPair = cache(...)` with `pageCall('/duplicates/<id>')` and
`getDuplicate`; `loadedValue`. The title is "Duplicate pair – WBPRB Admin Console", with "Error: "
when the query has a form error and the form of that action shows. Content in the DOM order:
`h1` "Duplicate pair"; the `DuplicateNotice` (only with a notice and no form error); the link
"Back to the queue" (`backHref` of the `referer` header); a `dl` with "State" (`stateWord(status,
unlink !== null)`), "Detected" (`formatIst`), "Score" (`scoreText`); `h2`
"The 2 candidate accounts" and `PairTable` (caption "The 2 candidate accounts"; the heads "Field",
"Candidate 1", "Candidate 2", "Match" with `scope="col"`; each row starts with
`<th scope="row">`; the wrapper is a `region` with `tabIndex={0}` and the caption as its label,
as `components/audit/AuditValueTable.tsx`); `h2` "Decision" with "No decision yet." or a `dl`
("Decision", "Decided by", "Decided at", "Reason"; a null reason shows "Not given"); `h2` "Unlink"
with its `dl` only when `unlink` is not null; then the forms of `pairActions(call.me, status)`:
`h2` "Decide this pair" with the confirm form ("Reason for the confirm",
"Confirm: same person") and the refuse form ("Reason for the refusal",
"Refuse: not the same person"), or `h2` "Unlink the 2 accounts" with the unlink form ("Reason
code" with the first option "Select a reason code" and the 4 codes, "Reason for the unlink",
"Unlink the 2 accounts"). Each text of data with Bengali letters is in an element with `lang="bn"`
(`langOf`). No value is used as HTML. The page does not show `registeredAt`.

`PairActionForm` (the pattern of `components/drives/ReasonForm.tsx`): a plain
`<form method="post" action={url}>` with the hidden fields `action` and `token`, the `textarea`
`name="reason"`, and for `unlink` the `select` `name="reasonCode"` with `id="unlink-code"`. With
JavaScript it checks before the submit and shows the `ErrorSummary` (the code error first), the
focus on the summary, `aria-invalid="true"` and `aria-describedby` on each bad field, the title
with "Error: ", and the typed text stays. `serverErrors` shows the same after a redirect of the
route. `DuplicateNotice` (the pattern of `components/drives/StatusMessage.tsx`): `role="status"`,
`tabIndex={-1}`, `autoFocus`, the focus in an effect; tone `success` for `confirmed`, `refused`,
`unlinked`, `unlinked-still-linked`, else `warning`; the text only from the closed list.

- [ ] **Step 1: Write the failing tests.**
  - `test/duplicate-act-route.test.ts` (the mocks of `test/drive-act-route.test.ts`; `actDuplicate`
    is a spy):
    - `it('TC-R1-26-38 (route) a POST with no session cookie goes to the session end and makes no call')`:
      `303` with `Location` `/sign-in/ended?returnTo=%2Fduplicates%2F<id>`.
    - `it('TC-R1-26-40 (route) the token is bound to the session, the entry and the action, and the body has only the fields of the action')`:
      (a), (b), (f): `403` with "You do not have access to this page"; (c): `404`; (d) the token of
      another entry: `403`; (e) path `abc`: `404`; (g) the token of another session: `403`; no call
      for (a) to (g). (h): `303` to `/duplicates/<id>?notice=confirmed`, and the spy got exactly
      `(token, forward, id, 'confirm', { decision: 'duplicate', reason: R1 })`: no `accountA`,
      `status`, `decidedBy` or the form value of `decision`.
    - `it('TC-R1-26-43 (route) the reason and the reason code are checked before the call')`: (a),
      (b), (c): `303` to `?form=confirm&error=reason_required`, no call; (d)
      `error=reason_too_long`, no call; (e) 500 times `কি`: a call with the reason byte-equal; (f)
      `?form=unlink&error=reason_code_invalid`, no call; (g) `reasonCode=merge`: 1 call, and the
      answer `422 reason_code_invalid` gives `?form=unlink&error=reason_code_invalid`; (h)
      `error=reason_required`, no call; an empty code and an empty reason:
      `?form=unlink&error=reason_code_invalid&error=reason_required`; (i) 1000 times `😀`: a call.
    - `it('TC-R1-26-53 (route) each answer of the admin group gives its redirect or its plain page')`:
      `200` of each action; `stillLinked: true`; the 2 `409` codes; `401` (`303` to
      `/sign-in/ended?...`); `403`; `404` (the page has "Duplicate pair not found"); `500` (status
      `500`, "The action cannot be done now", the request ID); a network error (status `503`). No
      body has `internal_error`, `duplicate_` or the reason text. Each answer has
      `Cache-Control: no-store`.
  - `test/duplicate-components.test.tsx`:
    - `it('TC-R1-26-60 (table) the pair table has a caption, column heads and a row head for each field')`.
    - `it('TC-R1-26-63 (form) an empty or too long reason shows the error at the field and makes no submit')`:
      the `ErrorSummary` link text, `aria-invalid`, `aria-describedby`, and `document.title` starts
      with "Error: ".
    - `it('TC-R1-26-66 (form) the unlink form shows the reason code error first, then the reason error')`:
      2 links in this order; then with the code `other`: only "Enter the reason".
    - `it('TC-R1-26-61 (notice) the notice has role status and its text from the closed list')`:
      each of the 6 keys and its text.
  - `test/boundaries.test.ts`: `TC-R1-26-05` also expects that the roots contain
    `components/duplicates/PairActionForm.tsx` and that the loaded files contain
    `lib/duplicate-view.ts`.
  - `e2e/admin/duplicates-pair.spec.ts` (`dup.reset()` before and after each test):
    - `test('TC-R1-26-60 the pair page shows the 2 candidates side by side with only the fields of the match rule')`:
      `e(1,2)` with `detectedAt` `2026-12-08T10:00:00.000Z`; `PU4` on `/duplicates?age=7`;
      `openPair`; the URL, the `h1`, the 3 summary values ("8 Dec 2026, 15:30:00 IST", "95 of 100"),
      the 5 rows of TC-R1-26-52 (a), "No decision yet.", the 2 forms, no unlink form; `main` has no
      mobile number, no `@example.test`, no registration time text and none of the words
      "Mobile", "E-mail", "Aadhaar", "Address", "Gender", "Category"; "Back to the queue" opens
      `/duplicates?status=open&age=7` (the test-case file says `/duplicates?age=7`: assert that the
      path is `/duplicates` and that the search parameters `age` is `7` and `status` is `open`).
    - `test('TC-R1-26-61 a confirm links the 2 accounts and shows the decision')`: the URL with
      `?notice=confirmed`; the notice text and `toBeFocused()`; the state and the decision values;
      no form; `dup.entryRow` has the status `duplicate`; `dup.linkRow` has `unlinked_at` null;
      `world.auditEvents('duplicate.decide')` has 1 event with the actor of `PU4`.
    - `test('TC-R1-26-62 a refusal with a Bengali reason')`: the notice; the reason element has
      `lang="bn"` and the text `RB`; the 2 names have `lang="bn"`; no link row; the stored
      `decision_reason` is byte-equal to `RB`.
    - `test('TC-R1-26-63 a confirm with no reason or a too long reason shows the error')`.
    - `test('TC-R1-26-64 a PRB admin sees no decision form and unlinks a confirmed pair')`: the 4
      navigation links; `e(3,4)` has no form; the unlink of `e(1,2)`; the notice; the state
      "Not the same person (unlinked)"; "Decision" has "Same person", `MOUMITA SEN`, `R1`; "Unlink"
      has `ANITA ROY`, "Different persons", `U1`; no form.
    - `test('TC-R1-26-65 an unlink of a pair that stays linked through other pairs says so')`.
    - `test('TC-R1-26-66 an unlink with no reason code and no reason shows 2 errors')`: the link is
      active after the test; 0 `duplicate.unlink` events.
    - `test('TC-R1-26-67 a confirm after another decision shows the current decision')`: `SA1`
      refuses through `dup.decide('SA1', id, 'not_duplicate', U1, T26)` while the page of `PU4` is
      open; the notice; `RINA DAS`; `U1`; no form; no link row; 1 `duplicate.decide` event.
    - `test('TC-R1-26-68 an unlink after another unlink shows the current state')`.
- [ ] **Step 2: Run and see the failure.** The unit files: the imports fail. The e2e spec: each
      test fails (`/duplicates/<id>` gives `404`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-60 to TC-R1-26-68, TC-R1-26-38, TC-R1-26-40, TC-R1-26-43, TC-R1-26-53 (route)`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** all unit tests of `apps/console`, then the e2e spec. All pass.
- [ ] **Step 6: Commit.** `feat(console): the pair page and the actions confirm, refuse and unlink`

## Task 13: The server routes of the console (integration through the console)

Parallel: yes for the writing (with Tasks 14, 15, 16; needs Tasks 11 and 12). These tests cover
code that has its tests in Tasks 8 to 12 (note 3).

**Files:**

- Create: `apps/console/e2e/admin/duplicates-server.spec.ts`

The tests use the Playwright `request` fixture and `playwright.request.newContext` (the pattern of
`e2e/admin/audit-server.spec.ts` and `session-pages.spec.ts`), with `maxRedirects: 0`. A helper
`tokens(html)` reads the hidden `token` of the form whose hidden `action` has the value. A helper
`post(ctx, id, fields, headers?)` sends the form to `/duplicates/<id>/act`.

- [ ] **Step 1: Write the tests.**
  - `test('TC-R1-26-38 a request with no session goes to the sign-in and reaches no duplicate route of M')`:
    the 3 `Location` values of (a); (b) with the cookie `abc`: `303` to
    `/sign-in?returnTo=%2Fduplicates&notice=session-ended` and a `Set-Cookie` that clears
    `__Host-prb_staff` (`Max-Age=0`); no body has a name or a registration number of `FQ`;
    `world.mRequests()` has no path that starts with `/admin/v1/duplicates`; `Q1` open; the audit
    counts are equal.
  - `test('TC-R1-26-39 each answer has no-store, and the pages have the CSP and X-Frame-Options')`.
  - `test('TC-R1-26-40 the route trusts no ID, action or field of the browser')`: (a) to (h) with
    the real tokens `Tc` and `Tr` of the page of `PU4`; for (a) to (g) `world.mRequests()` has no
    `POST` to a `/decision` path; (h): exactly 1 `POST /admin/v1/duplicates/<Q1>/decision`; the
    row of `Q1` has `decided_by` of `PU4` and the status `duplicate`; the link has the 2 accounts
    of `Q1`; no row of `duplicate_entry` or `candidate_link` changed for `a5`.
  - `test('TC-R1-26-41 a revoked grant and a changed role stop a prepared form')`: both answers
    have the status `403` and "You do not have access to this page"; `Q1` open; `Q7` linked; no new
    `duplicate.decide` or `duplicate.unlink` event.
  - `test('TC-R1-26-42 the audit event has the address and the device of the staff member')`: the
    `User-Agent` `prb-test/1.0`; (a) the event values and the `audit_change` rows (1 `UPDATE` on
    `duplicate_entry`, 1 `INSERT` on `candidate_link`); (b) `ip` `203.0.113.7`, no `INSERT`; (c)
    status `400`, `Q3` open, no line of `world.mLog()` and `world.consoleLog()` with a SQL error;
    the `duplicate.list_read` event of the page has `ip` `203.0.113.7`.
  - `test('TC-R1-26-43 the reason rules through the console')`: (a) to (i); after a redirect with
    an error, the `GET` of the `Location` shows the error text at its form; the stored texts of (e)
    and (i) are byte-equal.
  - `test('TC-R1-26-44 2 decisions at the same time: 1 wins, the other gets the notice')`:
    `test.setTimeout(180_000)`; 20 rounds with `Promise.all`; the assertions of the row.
  - `test('TC-R1-26-45 a form sent 2 times changes the pair 1 time')`.
  - `test('TC-R1-26-46 2 unlinks at the same time: 1 wins')`: `test.setTimeout(180_000)`.
  - `test('TC-R1-26-47 an idle session ends before the action')`: `control.clock(T26 + 901_000)`.
  - `test('TC-R1-26-48 an error of the admin group gives a plain page with no detail')`: (a)
    `dup.take('entry-update')`; status `500`; the heading, the text and `Request ID: `; no text of
    `TECHNICAL`, no `duplicate_entry`; (b) `dup.give(...)`; (c) `control.mStop()` (start it again
    in `finally` with `control.mStart`): the list page has the status `503`; the `POST` has the
    status `503` with the action error text; no `ECONNREFUSED` and no `127.0.0.1:` of M in a body.
  - `test('TC-R1-26-49 a reason with HTML and SQL text is stored and shown as text')`: the HTML of
    the pair page contains `&lt;img src=x onerror=alert(1)&gt;` and not `<img src=x`; the table
    `candidate_link` exists.
  - `test('TC-R1-26-36 no log line of M or of the console has a candidate value')`: the steps of
    the row; the texts of `world.mLog()` (as JSON text) and `world.consoleLog()` contain none of:
    each name, date of birth, parent name and registration number of the candidates of the test,
    their mobile numbers, `@example.test`, `R1`, `U1`, `RB`, the session cookie values and the
    form tokens. The lines with `event` `duplicate_decided` and `duplicate_unlinked` have, next to
    the standard fields of the logger, exactly the keys `event`, `entryId`, `decision` or
    `reasonCode`, `actorId`, `requestId`.
- [ ] **Step 2: Run** the spec with the e2e command. Expected: all pass. A failure is a bug of
      Tasks 6 to 12: keep the failing test, commit it as `test(red): <ID>`, then repair in a
      `fix:` commit.
- [ ] **Step 3: Commit.** `test: TC-R1-26-36, TC-R1-26-38 to TC-R1-26-49 (the console server routes)`

## Task 14: Access, session end and the network boundary in the browser

Parallel: yes for the writing (with Tasks 13, 15, 16).

**Files:**

- Create: `apps/console/e2e/admin/duplicates-access.spec.ts`

- [ ] **Step 1: Write the tests.**
  - `test('TC-R1-26-69 a staff member without the permission has no menu link and gets 403')`:
    `test.setTimeout(120_000)`; `PU1` and `PU7` (`dup.revokeDuplicateCheck('PU7')`), each in a new
    browser context; `navLinks` has no "Duplicate check"; `page.goto('/duplicates')` and
    `/duplicates/<Q1>` have the status `403` and the heading "You do not have access to this page";
    `main` has no name, no registration number of `FQ` and no "pairs match"; `expectNoAxeViolations`
    on the `403` page.
  - `test('TC-R1-26-70 a pair that does not exist gives the not-found page')`: both URLs: status
    `404`, the heading and the title; for `abc`, `world.mRequests()` has no path with
    `/admin/v1/duplicates/`; no page has `duplicate_not_found`.
  - `test('TC-R1-26-71 an ended session goes to the sign-in, and the back button shows no pair')`:
    (a) `SA1` disables `PU4` through the R1-07 route; the click on the pair link (click again until
    the URL changes) ends on `/sign-in` with "Your session has ended. Sign in again." and a
    `returnTo` of `/duplicates/<Q1>`; no name of `FQ` is visible; no `pageerror` event. (b) in a
    new context: "Sign out" on the pair page, then `page.goBack()`: the sign-in page shows and no
    name of `Q1`.
  - `test('TC-R1-26-72 the browser sends each request of the duplicate pages to the console origin')`:
    sign in `PU4`; then record `page.on('request')`; do the steps of TC-R1-26-56, TC-R1-26-57 and
    the confirm of `Q1`. Each request URL starts with `http://127.0.0.1:3102/`; no path starts
    with `/admin/v1/`; no response body of a document request contains an account ID of `FQ`
    (D21).
- [ ] **Step 2: Run** the spec. Expected: all pass (the bug rule of Task 13 Step 2).
- [ ] **Step 3: Commit.** `test: TC-R1-26-69 to TC-R1-26-72`

## Task 15: Accessibility and language

Parallel: yes for the writing (with Tasks 13, 14, 16).

**Files:**

- Create: `apps/console/e2e/admin/duplicates-a11y.spec.ts` (the helpers `focused`, `pressTo` and
  `structureProblems` as in `e2e/admin/audit-a11y.spec.ts`)

- [ ] **Step 1: Write the tests.**
  - `test('TC-R1-26-73 axe gives 0 violations on each duplicate page in each theme and width')`:
    `test.setTimeout(400_000)`. The world: `FQ`; `C1`, `C2` with an open entry `eo` and a linked
    entry is `Q7`; `C8`, `C9` with an entry that `PU4` linked and `PA1` unlinked. For each staff
    member a browser context of its own (`PU4`, `PA1`, `PU1`). The pages: `/duplicates` (rows);
    `/duplicates?status=duplicate&drive=wbpc26` (empty); `/duplicates?age=14` (error);
    `/duplicates/<eo>` as `PU4`; `/duplicates/<eo>?form=confirm&error=reason_required` as `PU4`;
    `/duplicates/<Q7>` as `PA1`;
    `/duplicates/<Q7>?form=unlink&error=reason_code_invalid&error=reason_required` as `PA1`; the
    unlinked pair as `PA1`; `/duplicates` as `PU1` (`403`); `/duplicates/<random UUID>` as `PU4`
    (`404`). For each theme of `THEMES` and each of `V1280` and `V320`: set the display cookies,
    open each page, wait for its text, then `expectNoAxeViolations(page)` in a `test.step`.
  - `test('TC-R1-26-74 the queue and a confirm work with the keyboard alone')`: the steps of the
    row with `page.keyboard` only. The `Tab` order on `/duplicates` (from `pressTo`): the skip
    link, the navigation links, "State", "Drive", "Age of the pair", "Apply filters",
    "Clear filters", the table region "Duplicate pairs", the "View the pair" links. On the pair
    page: "Back to the queue", the table region, "Reason for the confirm",
    "Confirm: same person", "Reason for the refusal", "Refuse: not the same person". Each focused
    control has an outline of 2 px or more (`pressTo` checks the ring). After "Apply filters" the
    heading "Results" has the focus. After the confirm the notice has the focus. `Q1` has the
    status `duplicate`.
  - `test('TC-R1-26-75 the unlink works with the keyboard alone')`: the row; the stored
    `unlink_reason_code` is `wrong_decision`.
  - `test('TC-R1-26-76 the structure of the 3 pages')`: `SA1`; for each page: 1 `h1`; the roles
    `banner`, `navigation`, `main`, `contentinfo` 1 time each; `structureProblems` is `[]`; the
    titles; in the pair table each body row has 1 `th[scope="row"]`; the 2 reason fields of
    `/duplicates/<Q1>` have different label texts.
  - `test('TC-R1-26-77 nothing is cut off at 320 px with 120 % text')`: `test.setTimeout(120_000)`;
    the 2 long names (`'A'.repeat(100)` and a Bengali name of 60 code points); the cookie
    `displayCookies({ size: '120' })`; `V320`; `findReflowProblems` gives `[]` on both pages; the
    document has no horizontal scroll; each table is in a region with `overflow-x` `auto` or
    `scroll`, `tabindex="0"` and a label.
  - `test('TC-R1-26-78 the pages are English, and only Bengali data has lang="bn"')`: the 3 pages;
    `html` has `lang="en"`; the check of `TC-R1-28-86` (each `lang="bn"` element is in a table or a
    `dl` and has Bengali text; no label, button, heading, caption, column head, term or status
    text has Bengali letters); `রহিম শেখ` is in an element with `lang="bn"`; the elements of
    `RAHIM SHEIKH`, `SK. RAHAMAN` and `SHAIKH RAHMAN` have no `lang="bn"` ancestor in `main`; the
    row "Name" of `e(12,13)` shows "Yes" (the entry is seeded with `fields.name` true).
- [ ] **Step 2: Run** the spec. Expected: all pass (the bug rule of Task 13 Step 2).
- [ ] **Step 3: Commit.** `test: TC-R1-26-73 to TC-R1-26-78`

## Task 16: The full flow

Parallel: yes for the writing (with Tasks 13, 14, 15).

**Files:**

- Modify: `apps/api/test/e2e/duplicate-flows.e2e.test.ts`
- Create: `apps/console/e2e/admin/duplicates-flow.spec.ts`

- [ ] **Step 1: Write the tests.**
  - `it('TC-R1-26-79 (api) registration, check, queue read, confirm, read of the PRB admin and unlink, with the audit events in order')`
    (the pattern of `TC-R1-50-40` in the same file): register `C1` and `C2` with the R1-06 flow
    and save their parents; run the worker job until no work item stays; `PU4`: `DL` (`total` 1),
    `DG`, `DD` with `R1`; `PA1`: `DL('?status=duplicate')`, `DG` (`decision` of `PU4`, `unlink`
    null), `UB(UL1)`; `PA1`: `DG` again (`unlink` with `different_person`). The events with
    `object_id` of the entry, in the order of `id`, contain this sequence: `duplicate.read` of
    `PU4`, `duplicate.decide` of `PU4`, `duplicate.read` of `PA1`, `duplicate.unlink` of `PA1`.
    The audit chain check of the file passes. Both candidates log in with `200`.
  - `test('TC-R1-26-79 (console) a PRB user confirms, a PRB admin unlinks, and a super admin reads the audit log')`:
    `test.setTimeout(120_000)`; `dup.named('C1')`, `dup.named('C2')`, `dup.entry(...)`; 3 browser
    contexts. `PU4`: "Duplicate check" shows "1 pair matches these filters."; the pair; the
    confirm with `R1`; the notice "The 2 accounts are linked.". `PA1`: the list with "State"
    "Same person (linked)"; the pair; the unlink with "Different persons" and `U1`; the notice
    "The 2 accounts are unlinked.". `SA1`: `/audit-log` with "Object type" `duplicate_entry` and
    "Object ID" the entry ID; the list (newest first) has, from old to new, the actions
    `duplicate.read`, `duplicate.decide`, `duplicate.read`, `duplicate.unlink` as a sub-sequence,
    and the rows of the decision and the unlink show the actors of `PU4` and `PA1`.
- [ ] **Step 2: Run.** `pnpm exec vitest run test/e2e/duplicate-flows.e2e.test.ts` in `apps/api`
      (use the e2e configuration of the package if the file has one), and the console spec.
      Expected: both pass (the bug rule of Task 13 Step 2).
- [ ] **Step 3: Commit.** `test: TC-R1-26-79`

## Task 17: The README

Parallel: yes (with Tasks 8 to 16; needs Task 7).

**Files:**

- Create: `packages/repo-tests/src/duplicate-queue-docs.test.ts`
- Modify: `README.md`

- [ ] **Step 1: Write the failing test.**
      `it('TC-R1-26-80 the README names the queue page, the new query keys, the new answer keys and the read rule, and .env.example has no new setting')`
      (the helpers of `unlink-docs.test.ts`): the catalogue table has exactly 1 row with the first
      cell `` `duplicate.read` ``, a second cell that starts with `all`, and a third cell with
      `` `super_admin` ``, `` `prb_admin` `` and `` `prb_user` ``; the row of `` `prb_admin` `` of
      the role table contains `` `duplicate.read` ``. The section `## Duplicate check` contains:
      `/duplicates`, `` `drive` ``, `` `olderThanDays` ``, `1 to 365`, `` `total` ``,
      `` `drives` ``, `` `unlink` ``, `duplicate.read`, `0019_candidate_link_reason`,
      `link_reason`, `oldest first`. The section `## The admin console` contains `/duplicates`.
      `.env.example` has no line that matches `/duplicate/i` (the check of `TC-R1-50-39` stays).
- [ ] **Step 2: Run and see the failure.** `pnpm exec vitest run src/duplicate-queue-docs.test.ts`
      in `packages/repo-tests`. Expected: fail (no row `duplicate.read`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-26-80`
- [ ] **Step 4: Change the README.**
  - "Staff accounts": the row `duplicate.read` (all, no grant; a `prb_user` has it through an
    active grant of `duplicate.check`), and `duplicate.read` in the row of `prb_admin`.
  - "Duplicate check", "Routes of the duplicate queue": the permission of each route (the 2 `GET`
    routes `duplicate.read`; the decision `duplicate.check`); the query keys `drive` (a ready
    drive; a pair matches when 1 of its 2 accounts has an application in the drive that is not
    deleted, from the candidate summary, which can be some seconds late) and `olderThanDays` (1 to
    365, from `detected_at` and the clock of the admin group; the cutoff of the first page stays in
    the cursor); the answer keys `total` and `drives`; the order (oldest first: `detected_at`, then
    `id`) and the page size (50, `limit` 1 to 100); the `new_value` of `duplicate.list_read`; the
    keys `decision` (for an unlinked pair: the confirm) and `unlink` of the pair answer; the
    migration `0019_candidate_link_reason` and the column `link_reason`.
  - "The admin console": the pages `/duplicates` and `/duplicates/<id>`, their query keys, the
    actions and the rule that the console shows an action only with the permission and the admin
    group checks again.
  - The runbook list of the migrations, if it names each central migration.
- [ ] **Step 5: Run** all tests of `packages/repo-tests`. Expected: all pass (also
      `duplicate-docs.test.ts` and `unlink-docs.test.ts`; if a sentence that they assert is now
      false, change the sentence and the assertion, and list it).
- [ ] **Step 6: Commit.** `docs: the duplicate queue screen, its filters and the read permission`

## After the tasks: static checks and coverage

- [ ] `cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm lint && pnpm typecheck && pnpm format:check`.
      Repair each problem (`pnpm format` for the format).
- [ ] The line coverage of the changed packages is 80 % or more: `pnpm exec vitest run --coverage`
      in `packages/staff`, `packages/summary`, `packages/duplicates`, `apps/api` and `apps/console`.
- [ ] Each ID `TC-R1-26-01` to `TC-R1-26-81` is in a test name:
      `for n in $(seq -w 1 81); do grep -rqs "TC-R1-26-$n" apps packages --include=*.ts --include=*.tsx || echo "missing $n"; done`
      prints nothing.
- [ ] Check `main` for a central migration with a number higher than `0015` (planner decision D22).
- [ ] The PR body lists: the open questions for the owner, the TDD gaps (note 3), the changed
      existing tests (note 2) and the test-case edits (note 1).

## Test case map

| Test cases                                                                                  | Task                                                     |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| TC-R1-26-01, -02, -07, -09, -10, -11, -12                                                   | 2                                                        |
| TC-R1-26-03                                                                                 | 11                                                       |
| TC-R1-26-04, -50, -51, -52, -53, -54, -55                                                   | 8 (also -53 in 12)                                       |
| TC-R1-26-05                                                                                 | 9 (1 more assertion in 12)                               |
| TC-R1-26-06, -08, -13, -14, -15, -16, -17, -18, -19, -20, -21, -22, -23, -24, -25, -31, -32 | 6 (parts of -14, -18 in 3; -14, -15, -22 in 4; -23 in 5) |
| TC-R1-26-26, -27, -28, -29, -30, -33, -34, -37                                              | 7 (a part of -28 in 4)                                   |
| TC-R1-26-35                                                                                 | 6 (list) and 7 (pair)                                    |
| TC-R1-26-36, -38, -39, -40, -41, -42, -43, -44, -45, -46, -47, -48, -49                     | 13 (parts of -38, -40, -43 in 12; -40 in 9)              |
| TC-R1-26-56, -57, -58, -59                                                                  | 11 (a part of -59 in 9)                                  |
| TC-R1-26-60, -61, -62, -63, -64, -65, -66, -67, -68                                         | 12                                                       |
| TC-R1-26-69, -70, -71, -72                                                                  | 14 (a part of -70 in 9)                                  |
| TC-R1-26-73, -74, -75, -76, -77, -78                                                        | 15                                                       |
| TC-R1-26-79                                                                                 | 16                                                       |
| TC-R1-26-80                                                                                 | 17                                                       |
| TC-R1-26-81 (new)                                                                           | 1 (the store part in 4)                                  |

## Open questions for the owner (in the pull request)

Each question has the options and the recommendation of the test-case file ("Questions for the
owner"), which also names the test cases that change for another answer.

| No.     | Question                                                       | Options                                                                                                                                                                    | Recommendation (built)                                     |
| ------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Q4      | May a PRB admin read the queue?                                | A: read only (list and pair, all states) and the unlink. B: no read. C: read and decide.                                                                                   | A, with the new code `duplicate.read`.                     |
| Q6      | Should the pair answer give the unlink detail?                 | A: the key `unlink`, and `decision` is the confirm. B: no change.                                                                                                          | A, with the column `link_reason` (migration `0019`).       |
| Q6-b    | A link made before `0019` has no stored reason of the confirm. | A: no backfill (the page shows "Not given" after an unlink of such a link). B: a backfill of the active links from `duplicate_entry.decision_reason` in a later migration. | A. No link is in production before this item.              |
| Q-order | The order of the queue.                                        | A: oldest first. B: highest score first.                                                                                                                                   | A.                                                         |
| Q-size  | The page size.                                                 | A: 50 (`limit` 1 to 100). B: another size.                                                                                                                                 | A.                                                         |
| Q-drive | The meaning of the drive filter.                               | A: 1 of the 2 accounts has an application in the drive (not deleted, any state), from the candidate summary. B: both accounts.                                             | A. The filter can be some seconds late (the summary copy). |
| Q-age   | The age filter.                                                | A: "older than N days" (console: any, 7, 30; API: 1 to 365). B: a date range.                                                                                              | A.                                                         |
| Q-count | The count.                                                     | A: all pairs of the filter, in the audited read. B: no count.                                                                                                              | A.                                                         |
| Q-lang  | The language of the new console texts.                         | A: English only, constants in `apps/console/lib/messages.ts`. B: English and Bengali keys and a switch.                                                                    | A (R1-24 owner answer 9).                                  |
| Q-back  | The link "Back to the queue".                                  | A: from the `Referer` header (the filter of the list stays; after an action the link goes to `/duplicates`). B: always `/duplicates`.                                      | A.                                                         |

## Design conflicts

1. **Design §10, the role table, row "PRB admin".** Decision: the functions of a PRB admin are the
   dashboards, the stage results, the audit log and the removal of a wrong link. The read of the
   duplicate queue is not in the row; the row "PRB user" has "duplicate check".
   Problem: lead decision Q4 A gives a PRB admin the read of the queue (the list and the pair, all
   states) through the new built-in code `duplicate.read`. Without it, a PRB admin cannot see the
   pair and the confirm before an unlink. This is more than the design row says.
   Proposal: the owner answers Q4 in the pull request. With answer A, the lead agent adds "read the
   duplicate-check queue (read only)" to the row "PRB admin" of §10. With answer B, remove
   `duplicate.read` from `PRB_ADMIN_PERMISSIONS` (1 line), and the test cases of the test-case file
   for answer B change.

No other conflict. Design §6.4 rule 1 ("No decision uses the summary") is met: the drive filter
only chooses the rows of a list (planner decision D3).
