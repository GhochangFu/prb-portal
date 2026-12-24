# R1-108 Drive Editor, Basic Part: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-108-drive-editor-basic.test-cases.md](R1-108-drive-editor-basic.test-cases.md). Brief:
[R1-108-drive-editor-basic.brief.md](R1-108-drive-editor-basic.brief.md).

**Goal:** A super admin makes a draft of a drive configuration in the admin console from a recorded
version, changes the basic data, and runs the check of the loader and the runner on it. A PRB admin
reads the draft. Pull request 2 adds the seat matrix, the acceptance of the test candidate results,
the record process and the download.

**Scope of this plan:**

- **Pull request 1** (Tasks 1 to 9) in full detail: the draft, the basic data, the check, the read
  only view, the discard. Migration `0037_drive_config_draft`.
- **Pull request 2** as an outline of tasks, and the complete section "Record process: design and
  rights". A security reviewer checked that section on 2026-12-24; its findings are in the section
  "Review of the plan" and in the text. Do not start pull request 2 without the word of the lead.

**What pull request 1 does not do.** No draft can be sent or recorded. The check shows only numbers
for the test candidates (P9). A draft with a new date or a new fee stays `failed` until pull request
2 is built. The page says this.

**Architecture:** Pull request 1 has 5 parts.

1. `@prb/db`: the migration `0037_drive_config_draft.sql` makes 3 central tables. Only `prb_admin`
   gets rights, as column rights. It writes 1 trigger function and 1 trigger: the database checks
   the last writer of a draft against the person of the audit context, and adds the writer row
   (P19). The runner adds the 3 audit triggers.
2. `@prb/drive-config`: a new folder `src/draft/` and a new subpath `@prb/drive-config/draft`. It
   has the pure functions that change the JSON tree and run the check, and the SQL of the 3 tables.
   The check calls `loadDriveConfigText` and `runDrive` of `@prb/drives`. There is no second copy of
   a rule.
3. `@prb/http`: the new error codes.
4. `apps/api`: the module `drive-draft` in the admin group, with 6 routes below
   `admin/v1/drive-drafts`.
5. `apps/console`: the pages below `/drives/config-drafts`, the forms and 2 act routes.

**Tech Stack:** TypeScript, Node.js 24, NestJS, class-validator, Kysely (`sql` templates only),
PostgreSQL 16, Next.js (App Router), `@prb/ui`, Vitest, Testcontainers, Playwright with axe.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.1, §8.3, §8.4, §8.5, §8.6,
§8.7, §10, §11.2, §14, §16, §16.1. Roadmap row: `ROADMAP.md` R1-108 (depends on R1-11 and R1-29).
Process: `docs/process/delivery.md`.

## Global Constraints

These lines of the build plan apply to this item:

- A module never reads the tables of another module (spec §5.1). SQL on the draft tables, on
  `drive_config_version` and on `drive_config_test_set` stays in `packages/drive-config/src`. No
  draft SQL joins a staff table: the API gets the names with `findStaffNames(db, ids)` of
  `@prb/staff` (1 query for all IDs, only the ID and the name; `packages/staff/src/store.ts`). Do
  not use `findStaffById` for a name: it runs 1 query for each ID and reads the full account row.
- Rules are data, not code (spec §8.2). The editor changes values of the JSON tree. It adds no rule
  kind.
- No dynamic SQL from user input. All queries use parameters (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16).
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic.
- class-validator for the DTOs (as the admin group does now), Vitest, Testcontainers, Playwright,
  pino.
- Repository text follows the repository style. Reports for the owner are in ASD-STE100.

Limits of the brief:

- Do not change the format of a drive file or the result of the loader. Do not change a file of
  `packages/drives/src` in pull request 1.
- Do not give the API the migration login. The words of `FORBIDDEN_WORDS` in
  `packages/repo-tests/src/drives-boundaries.test.ts` must not be in a file of `apps/api/src`, also
  not in a comment (for example the table name of the versions).
- Do not change the files of R1-115, R1-116 and R1-120: `packages/contact-requests`,
  `apps/api/src/staff/admin`, `apps/api/src/contact-request`, `packages/accounts`,
  `apps/api/src/account`, the contact change pages and the candidate pages of the console.
- No test adds a file to `drives/` (`drives-files.test.ts` pins its 22 files).

## Review Focus

The build plan has no Review Focus line that names R1-108. The reviewers of this item must look at
these points:

1. **Rights.** Only `prb_admin` has rights on the 3 tables, as column rights. `prb_app`, `prb_read`
   and `prb_otp_dir` have none. No login can delete a row (TC-R1-108-05). `prb_admin` still cannot
   insert a version.
2. **The read only parts stay as they are.** The API takes only named fields and writes them into
   the stored tree on the server. A client cannot change `rules.form`, `rules.eligibility`,
   `documents`, `declaration` or a `when` rule of a fee row (TC-R1-108-06, -27, -38).
3. **One hash.** The same content from the console and from a file has the same content hash
   (TC-R1-108-26). A save with the present values changes no byte (TC-R1-108-27).
4. **No lost update.** The revision is compared in the `update` statement, below the row lock
   (TC-R1-108-17, -18, -19).
5. **The permission is a role rule in the service** (P2), not a route marker with a code. Check that
   each service method calls the rule before its first query and before its audit event
   (TC-R1-108-01, -02).
6. **The audit log does not get the candidate file on each save** (TC-R1-108-23), and a loop of
   starts has a limit (TC-R1-108-90).
7. **The check is the check of `record`:** the loader with `layoutCheck: true` and the area codes of
   the database, then `runDrive` (TC-R1-108-40 to -43).
8. **The writer rows come from the database, not from the API** (P19). The API login has no insert
   right on the writer table. A draft row whose creator or last writer is not the person of the
   audit context is refused (TC-R1-108-05, -24). Limit to state in the review: the same login sets
   the audit context, so this stops a fault and a missing row; it does not stop a full takeover of
   the login.
9. **No refused save loses typed values, and no typed value goes into a URL** (P6, P17;
   TC-R1-108-49, -55, -91).

## Planner decisions

- **P1. Three tables.** `drive_config_draft` (1 row for each draft, with the configuration as text),
  `drive_config_draft_test_set` (the candidate file and the open points, 1 row for each draft) and
  `drive_config_draft_writer` (each person who made or saved the draft). Reasons: the audit trigger
  copies the full old and new row on each update, so the candidate file (81 to 242 KB now, 8 MiB at
  most) must not be in the row that each save changes. The writer table has only `select` for
  `prb_admin`; a trigger of the database writes its rows (P19, Q1).
- **P2. No new permission code.** The config codes have only the scope `drive`, and a new drive has
  no row in `drive_database`. The routes have the marker `@StaffSession()`, and the service checks
  the role with the rules of the catalogue, as route 1 of `drive-publish` does
  (`READ_ROLES = PERMISSIONS['config.read'].roles`): a read needs a role of `config.read`
  (`super_admin`, `prb_admin`), a write needs a role of `config.publish` (`super_admin`). So
  `packages/staff/src/catalogue.ts` and its 6 exact lists do not change. Other option for the lead:
  2 new codes with the scope `all` (`config.draft_read`, `config.draft`); this changes the catalogue,
  5 test lists, `apps/console/lib/staff-text.ts` and the README.
- **P3. The check is a GET.** `GET admin/v1/drive-drafts/:id/check` changes no data and writes 1
  audit event. Reason: the admin group refuses a POST with no `Origin`, and a page read of the
  browser has none. With a GET the page shows the present result at each read, so an old result is
  never shown as the present one (TC-R1-108-44). The result is not stored.
- **P4. A save needs no reason** (planner question 7). The event has the actor, the part and the
  revisions; `audit_change` has the old and the new row.
- **P5. The drive code is set at the start and never changes.** A draft has 1 drive code and 1
  target version. The same code as the source: the version is the highest recorded version + 1.
  Another code: it must have no recorded version (409 `drive_exists`), and the version is 1. A code
  with a row in `drive_database` and no recorded version is accepted: an operator can make the
  database first (owner question Q4 (a)), and `recordOn` accepts version 1 for such a drive. One
  open draft for each drive code (a partial unique index). A wrong draft is removed with
  **"Discard"** (state `discarded`, with a reason; no row is deleted). Discard is Task 9. It is an
  addition to the scope of the brief (owner question Q6). Its test cases are TC-R1-108-58 and -59.
- **P6. A conflict keeps the typed values** (planner question 4). After 409 `config_draft_changed`
  the act route answers **409 with a plain page**, not a 303: who changed the draft and when, and
  for each field of the form the present value and the typed value, as text. No typed value goes
  into a URL or a log line. The page is `valuesPage` in `apps/console/lib/status-page.ts`, which
  uses the 1 present `escapeHtml` of that file. This page has no style and no console frame, as
  each plain page of the console (CSP: no inline style; a route handler cannot render a React
  page). Its Light and Dark screenshots are equal. The lead gets this in the pull request body.
- **P7. The matrix entry follows the post** (planner question 5). Each post row of the form has the
  hidden value `from`: the index of the row in the stored list `posts`, or nothing for a new row.
  The revision check makes the index safe: a save with an old revision gets 409. A draft with 2
  equal or 2 empty codes is thus always correctable (TC-R1-108-34). The matrix rules:
  - A stored post whose code is there 1 time in the stored posts: a changed code also changes
    `seatMatrix.posts[].post`; a removed post also removes its matrix entry.
  - An entry moves to a new code only when 1 new row has that code; else it keeps its old code.
  - A stored post whose code is there 2 or more times: no matrix entry moves. The entries with that
    code are removed only when each stored post with that code is removed.
  - A matrix entry whose `post` is the code of no stored post stays as it is.
  - The removal of the last post removes the keys `posts` and `seatMatrix`. No seat number changes.
  - A new post has no matrix entry until pull request 2: the check then gives `seat_post_missing`,
    and the page says that the seat entry is not built yet.
- **P8. The warning for the same start of the application number is in scope** (planner question
  6). It is a warning of the check answer, not a loader error. The API calculates it with
  `applicationPrefixOf` and `driveYearOf` of `@prb/application`.
- **P9. What the check of pull request 1 shows about the test candidates:** the status and 4
  numbers (total, passed, failed, gaps). It shows no list of candidates and has no accept step. The
  page says: "A person must accept each changed result. This step is not built yet." The list with
  the old and the new result is pull request 2 (TC-R1-108-66).
- **P10. The read only view comes from the draft tree.** `draftOtherParts` reads the stored tree
  with type guards, so the view also works for a draft with errors. The seat matrix uses
  `seatMatrixView` only when the configuration loads; else the page says that the matrix is shown
  after the errors are corrected.
- **P11. The configuration is stored as text**, the canonical text of the tree
  (`canonicalText(tree)`), not `jsonb`. A draft is always a valid JSON tree, but it can fail the
  loader. The table checks only the size.
- **P12. A removed edit window loses nothing.** The remove deletes the key `editWindow`. A new window
  gets `fields` and `categoryChanges` from the source version, which never changes
  (TC-R1-108-32).
- **P13. No higher body limit.** The admin group keeps the default of 100 KB. Each save sends 1
  part. A larger body gives 413.
- **P14. Values are stored as typed.** Text of a name is trimmed and put in NFC. A date and a number
  are stored as sent, also when the loader refuses them. The check shows the error
  (TC-R1-108-25). U+0000 gives 400.
- **P15. The audit actions keep the names of the test cases** (`drive_config_draft.*`). So the
  boundary rule for the draft tables looks for SQL words before the table name, not for the name
  alone (Task 3).
- **P16. Size of the audit log.** Each save writes the old and the new configuration text (13 to
  28 KB each now) to `audit_change`. The start writes the candidate file 1 time. This is accepted
  for normal use. There is no autosave. P18 limits a loop of starts.
- **P17. A refused save keeps the typed values.** A form value that the console cannot send (an
  amount that `rupeesToPaise` refuses; a text that is not a number in `total` or in the number of
  edits) and a save that the API refuses with 400 or 422 get the answer **422 with the plain page
  `valuesPage`**, not a 303: each error with the label of its field and its row ("Post 2: total")
  and 1 sentence, and each typed value of the form as text. Reason: with JavaScript off, a 303
  opens the page with the stored values, so 1 bad amount loses up to 60 typed rows. Rule for a
  number: the trimmed text `''` is `null`; a text that matches
  `/^-?(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/` is sent as `Number(text)` and stored as typed (P14);
  each other text is the form error `not_a_number`. Only the start form answers a refusal with a
  303 and a code of a closed list: it has 1 short field (the drive code), which is not put into the
  URL.
- **P18. The start has 2 limits** (security review, finding 11). `startDraft` takes the advisory
  transaction lock `(7271, 1)` and then refuses: 409 `config_draft_open_limit` when 20 or more
  drafts are `open`; 429 `config_draft_day_limit` when the actor has 20 or more draft rows with
  `created_at` in the last 24 hours (a discarded draft counts). The numbers are the constant
  `DRAFT_LIMITS = { open: 20, perDay: 20 }` of the store. The keys 7262 to 7270 are in use. If
  `main` has the key 7271 after a merge, use the next free key.
- **P19. The database writes the writer rows** (security review, finding 4). An `after insert or
update` row trigger on `drive_config_draft` with a `security definer` function: when `config`,
  `revision` or `updated_by` changes (and at each insert), it refuses the row unless `updated_by`
  (and `created_by` at an insert) is equal to `current_setting('prb.actor_id')`, and it inserts the
  writer row with `on conflict do nothing`. The rule applies to each login. `prb_admin` has no
  insert right on the writer table, and the store has no insert statement for it. Limit: the same
  login sets `prb.actor_id`. This stops a fault and a missing row and keeps the 2 records equal. It
  does not stop a full takeover of the login (T1). A discard also adds the person as a writer; this
  has no effect, because a discarded draft cannot be sent.

## Edits to the test cases (old -> new)

The lead puts this list into the pull request body.

- Route of the check: `POST .../check` -> `GET admin/v1/drive-drafts/:id/check` (P3). TC-R1-108-03
  and -04: the POST cases apply to the start, the save and the discard.
- Body of the save: `revision`, `part` and 1 object with the name of the part (Task 5).
- TC-R1-108-13: an unknown source drive also gives 404 `version_not_found`.
- TC-R1-108-31: an empty number of edits is sent as `null`.
- TC-R1-108-38: a wrong fee row list gives 422 `config_draft_invalid`.
- TC-R1-108-50: the page shows the input value `2024-03-01T00:00:01` with the label text "IST", and
  the read only text of `formatIstDateTime` ("1 March 2024, 12:00:01 am IST").
- New codes: 409 `config_draft_closed` (the draft is not open), 422 `config_draft_invalid`, 422
  `config_draft_too_large`.
- Changes of 2026-12-24 in the test-case file itself (after the plan review and the security
  review): TC-R1-108-05 (the database writes the writer rows), -12 (a drive with a database and no
  version is accepted), -34 (2 equal and 2 empty codes can be corrected), -36 and -45 (a matrix in
  another order than the posts), -37 (the error names the field and the row), -73 and -78 (no drive
  database from the process). New cases: TC-R1-108-58, -59 (discard), -90 (start limits), -91 (a
  refused save keeps the typed values), -92 to -97 (pull request 2, from the security review).

## Notes for the lead agent

- **Migration order.** The runner accepts the gap 0034 -> 0037. But a database that has 0037
  refuses 0035 and 0036 later (`migration_order`). Merge this pull request after R1-115 and R1-116,
  or make each lasting database again. A test with a new database does not show this.
- **Discard is an addition to the scope.** The brief does not name it. Put it into the pull request
  body with owner question Q6 and its test cases TC-R1-108-58 and -59. Tasks 1 and 6 already build
  the state `discarded` and the action `discard`. If the lead refuses the discard: remove Task 9,
  the action `discard` of Task 6, the route, and the 2 test cases; keep only the state in the
  migration. Without the discard a wrong draft blocks its drive code.
- **The plain pages.** The conflict page and the page of a refused save (`valuesPage`) have no
  console look, as the present plain pages. The reason: no typed value can go into a URL, and a
  route handler cannot render a React page with CSP-safe styles. Put this into the pull request
  body, with their screenshots.
- **Shared files.** Change them in the last step of their task, each in 1 small commit with only the
  lines of this item: `apps/api/src/groups.ts`, `apps/api/test/staff-routes.test.ts`,
  `apps/console/lib/admin-api.server.ts`, `apps/console/lib/form-token.server.ts`,
  `apps/console/lib/status-page.ts`, `packages/http/src/error.filter.ts`,
  `packages/repo-tests/src/drives-boundaries.test.ts`, `README.md`, and the lists of applied
  migrations, of tables and of functions in the tests. Pull request 1 does not change
  `catalogue.ts`, `packages/ui/src/console/text.ts`, `navigation.ts`, `messages.ts` or an i18n file.
- **After a merge of `main`** with 0035 or 0036: these names go before `0037_drive_config_draft` in
  each list, and each count of `duplicate-check.test.ts` rises by 1 for each file.
- **Prettier.** Run `pnpm exec prettier --write` on this file and on the test-case file before the
  commit.
- **Local tests.** `db`, `drive-config`, `audit` and `api` start their own containers. Tests import
  other packages from `dist`: build again after a change in `db`, `drive-config` or `http`. The
  `admin` project of Playwright uses fixed ports: 2 agents cannot run it at the same time.

## Task order

- **In parallel (no shared file):** Task 1 (`packages/db`, `packages/audit/test`), Task 2
  (`packages/drive-config/src/draft` pure files), Task 4 (`packages/http`), Task 6 (`apps/console/lib`
  and `test`).
- **One after another:** Task 3 after Tasks 1 and 2 (same package as Task 2, needs the tables). Task
  5 after Tasks 3 and 4. Task 7a after Tasks 5 and 6. Task 7b after Task 7a. Task 8 after Task 7b.
  Task 9 after Task 8.
- Each writer that works in parallel has its own worktree. Commit and push after each task (7a and
  7b are 2 tasks).

## File structure

```
packages/db/migrations/central/0037_drive_config_draft.sql   new (Task 1)
packages/db/test/drive-config-draft.test.ts                  new (Task 1)
packages/drive-config/src/draft/types.ts                     new (Task 2)
packages/drive-config/src/draft/tree.ts                      new: pure changes and views of the tree (Task 2)
packages/drive-config/src/draft/check.ts                     new: pure check and warnings (Task 2)
packages/drive-config/src/draft/store.ts                     new: SQL of the 3 tables (Task 3)
packages/drive-config/src/draft-entry.ts                     new: the subpath /draft (Task 3)
packages/drive-config/src/tables.ts                          3 table types (Task 3)
packages/drive-config/package.json                           export "./draft" (Task 3)
packages/http/src/error.filter.ts                            new codes, detail draftId (Task 4)
apps/api/src/drive-draft/                                    new module (Task 5)
  drive-draft.module.ts  drive-draft.controller.ts  drive-draft.dto.ts
  drive-draft.service.ts  errors.ts
apps/api/src/groups.ts                                       GROUP_MODULES.admin (Task 5)
apps/console/lib/draft-view.ts                               new, pure (Task 6)
apps/console/lib/draft-messages.ts                           new: DRAFT_TEXT (Task 6)
apps/console/lib/draft-act.server.ts                         new (Task 6)
apps/console/lib/status-page.ts                              valuesPage (Task 6)
apps/console/lib/draft-page.server.ts                        new (Task 7a)
apps/console/lib/admin-api.server.ts                         4 calls, wider body type (Task 6)
apps/console/lib/form-token.server.ts                        draftTokenOf, draftTokenOk (Task 6)
apps/console/app/drives/config-drafts/                       (Task 6: route.ts files; Tasks 7a, 7b: pages)
  page.tsx  not-found.tsx  new/page.tsx  act/route.ts
  [id]/page.tsx  [id]/other-parts/page.tsx  [id]/act/route.ts  [id]/discard/page.tsx (Task 9)
apps/console/components/drive-drafts/                        new components (Tasks 7a, 7b)
apps/console/e2e/admin/draft-world.ts  draft-*.spec.ts       (Tasks 7a, 7b, 8)
packages/repo-tests/src/draft-docs.test.ts                   new (Task 8)
```

## Commands

```
export TEST_POSTGRES_URL= TEST_REDIS_URL=
pnpm turbo run build --filter=api...
pnpm --filter @prb/db exec vitest run test/<file>
pnpm --filter @prb/audit exec vitest run test/with-audit.test.ts
pnpm --filter @prb/drive-config exec vitest run test/<file>
pnpm --filter @prb/http exec vitest run
pnpm --filter api exec vitest run test/<file>
pnpm --filter console exec vitest run test/<file>
pnpm --filter @prb/repo-tests exec vitest run src/<file>
pnpm turbo run build --filter=console
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter console test:e2e --project=admin e2e/admin/<file>
pnpm lint && pnpm typecheck && pnpm format:check
```

## Names that the tasks share

Routes (all in the admin group, all with the marker `@StaffSession()`; the service checks the role,
P2):

- `GET admin/v1/drive-drafts`: read roles, 200, audit `drive_config_draft.list_read`.
- `GET admin/v1/drive-drafts/:id`: read roles, 200, audit `drive_config_draft.read`.
- `GET admin/v1/drive-drafts/:id/check`: read roles, 200, audit `drive_config_draft.checked`.
- `POST admin/v1/drive-drafts`: write roles, 201, audit `drive_config_draft.started`.
- `POST admin/v1/drive-drafts/:id/basic`: write roles, 200, audit `drive_config_draft.saved`.
- `POST admin/v1/drive-drafts/:id/discard`: write roles, 200, audit `drive_config_draft.discarded`
  (Task 9).

Read roles: `PERMISSIONS['config.read'].roles`. Write roles: `PERMISSIONS['config.publish'].roles`.
The audit object type is `drive_config_draft`; the object ID is the draft ID. An `:id` that is not
a UUID gives 404 `config_draft_not_found` with no query.

Error codes: 404 `config_draft_not_found`, `version_not_found`; 409 `config_draft_changed`,
`config_draft_exists` (the body also has `draftId`), `config_draft_closed`,
`config_draft_open_limit`, `drive_exists`, `version_unreadable`; 422 `config_draft_code_invalid`,
`config_draft_invalid`, `config_draft_too_large`, `test_candidates_missing`, `reason_required`,
`reason_too_long`; 429 `config_draft_day_limit`; 400 for a body with a wrong form; 413 above 100 KB.

Bodies:

```ts
// POST admin/v1/drive-drafts
{ sourceDrive: string; sourceVersion: number; driveCode: string }

// POST admin/v1/drive-drafts/:id/basic: `revision`, `part`, and exactly the 1 object of the part
{ revision: number; part: 'names'; names: { nameEn: string; nameBn: string; advertisementNo: string } }
{ revision: number; part: 'dates'; dates: { opensAt: string; closesAt: string; ageReferenceDate: string } }
{ revision: number; part: 'editWindow';
  editWindow: { opensAt: string; closesAt: string; maxEdits: number | null } | null } // null: no window
{ revision: number; part: 'posts';
  // from: the index of the row in the stored list `posts`; null: a new row
  posts: { from: number | null; code: string; nameEn: string; nameBn: string; total: number | null }[] }
{ revision: number; part: 'fees';
  fees: { esahaj: { enabled: boolean; chargePaise: number };
          rows: { id: string; applicationFee: number; processingCharge: number }[] } }
```

Answers:

```ts
interface Person {
  id: string;
  name: string;
} // name '' for an ID with no account
interface DraftSummary {
  id: string;
  driveCode: string;
  version: number;
  state: 'open' | 'discarded';
  revision: number;
  names: { en: string; bn: string };
  source: { driveCode: string; version: number };
  createdBy: Person;
  createdAt: string;
  updatedBy: Person;
  updatedAt: string;
}
interface DraftBody extends DraftSummary {
  writers: Person[];
  basic: DraftBasic; // Task 2
  otherParts: DraftOtherParts; // Task 2
  warnings: { code: 'closes_in_past' | 'edit_window_no_fields' | 'source_years' }[];
}
interface DraftListBody {
  drafts: DraftSummary[];
} // open drafts, newest change first, at most 200
// DraftCheckResult is a type of @prb/drive-config/draft (Task 2)
interface DraftCheckBody extends DraftCheckResult {
  id: string;
  revision: number;
  warnings: { code: 'same_application_prefix'; drive: string; prefix: string }[];
}
// The save and the discard answer with DraftBody. The start answers with DraftBody and status 201.
```

---

## Task 1: Migration 0037 and its rights

**Files:**

- Create: `packages/db/migrations/central/0037_drive_config_draft.sql`
- Create: `packages/db/test/drive-config-draft.test.ts`
- Modify (lists, separate commits): `packages/db/test/admin-login.test.ts`,
  `packages/audit/test/with-audit.test.ts`, `packages/db/test/audit-triggers.test.ts`,
  `packages/db/test/delete-guard-refusal.test.ts`, the lists of the functions of schema `public`,
  and the lists of applied migrations (Step 6).

**Interfaces:** Models: `0034_master_manage.sql` (column rights for `prb_admin`),
`0012_drive_config_publish.sql` (a table with an ID default, explicit constraint names, and a
trigger function with `revoke all ... from public`), `0031_contact_request.sql` (`security definer`
functions that name `public.` for each table), `packages/db/test/master-manage-rights.test.ts` and
`drive-config-publish.test.ts` (the tests). The runner adds `audit_row`, `audit_truncate` and
`audit_delete_guard` to each new table; the migration writes none of these 3. The settings of the
audit context are `prb.actor_id` and `prb.actor_role` (`packages/audit/src/with-audit.ts`).

- [ ] **Step 1: Write the failing tests** in `packages/db/test/drive-config-draft.test.ts`:
  - `TC-R1-108-05 (shape)`: the 3 tables have the columns, types, defaults and constraint names of
    Step 4; the owner is `prb_owner`; each table has the 3 audit triggers with its key columns as
    arguments; `audit_trigger_problems()` is `[]`. The function
    `drive_config_draft_writer_set()` has the owner `prb_owner`, is `security definer`, has the
    setting `search_path=pg_catalog, pg_temp`, and `public`, `prb_app`, `prb_admin`, `prb_read`
    and `prb_otp_dir` have no `EXECUTE` right on it. The trigger
    `drive_config_draft_writer_set` is an enabled `after insert or update` row trigger of
    `drive_config_draft`.
  - `TC-R1-108-05 (other logins)`: `prb_app`, `prb_read` and `prb_otp_dir` run `select`, `insert` and
    `update` on each of the 3 tables. Each statement gives SQLSTATE `42501`.
  - `TC-R1-108-05 (prb_admin)`: with no audit context an insert gives `42501`
    `audit_context_missing`. With a context whose `actorId` is SA1: `select` passes on the 3
    tables; the insert of a draft with only the columns of the insert grant and `created_by =
updated_by = SA1` passes; `update` of `config`, `revision`, `updated_by`, `updated_at` and
    `state` passes; the insert of a test set row passes. Refused with `42501`: `delete` and
    `truncate` on each table; `update` of `id`, `drive_code`, `version`, `source_*`, `created_by`,
    `created_at`; each `update` on the test set table and on the writer table; **an insert into
    the writer table**; an insert that names `id`, `revision`, `created_at` or `updated_at`. Each
    refused statement has a positive control. `prb_admin` still gets `42501` for an insert into the
    table of the versions.
  - `TC-R1-108-05 (writers)`: after the insert by SA1, the writer table has exactly the row
    (draft, SA1). With the context of SA2, an update with `updated_by = SA2` and `revision + 1`
    adds the row (draft, SA2); a second update by SA2 adds no row. Refused with `42501` and the
    message `drive_config_draft_actor_mismatch`, with no row written: an insert with `created_by =
SA2` in the context of SA1; an insert with `updated_by = SA2` in the context of SA1; an update
    of `config` with `updated_by = SA1` in the context of SA2; an update of `config` that does not
    name `updated_by` in the context of SA2 (the old value is SA1); an update with an empty
    `prb.actor_id`. An update that changes only `state` (as the migration login, with the old
    `updated_by`) passes and adds no writer row. The `audit_change` row of the new writer row has
    `db_user` `prb_admin` and the actor of the context.
  - `TC-R1-108-05 (checks)`: SQLSTATE `23514` for a drive code `KP_2027` and one of 54 characters,
    version 0 and 1000000, revision 0, a state `sent`, a `config` of 1 048 577 bytes, a
    `source_content_hash` of 63 characters, `candidates` of 0 bytes; `23505` for a second `open`
    draft with the same drive code; a second draft passes after the first has the state
    `discarded`; `23503` for a writer of an unknown draft (as the migration login).
- [ ] **Step 2: Run** `pnpm --filter @prb/db exec vitest run test/drive-config-draft.test.ts`.
      Expected: FAIL, `relation "drive_config_draft" does not exist`.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-05`.
- [ ] **Step 4: Write the migration.** The header comment says: R1-108; what each table holds; that
      only the admin group (`prb_admin`) writes; the exact rights; "No column holds a secret: the
      redaction list does not change"; that the runner adds the 3 audit triggers; what the writer
      trigger does and its limit (the same login sets `prb.actor_id`); that pull request 2 (0038)
      adds the states `sent` and `recorded` and makes the index `drive_config_draft_one_open_key`
      again for `open` and `sent`.

```sql
create table drive_config_draft (
  id uuid not null default gen_random_uuid(),
  drive_code text not null,
  version integer not null,
  state text not null default 'open',
  revision integer not null default 1,
  config text not null,
  source_drive_code text not null,
  source_version integer not null,
  source_content_hash text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  constraint drive_config_draft_pkey primary key (id),
  constraint drive_config_draft_drive_code_check check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_draft_version_check check (version between 1 and 999999),
  constraint drive_config_draft_state_check check (state in ('open', 'discarded')),
  constraint drive_config_draft_revision_check check (revision >= 1),
  constraint drive_config_draft_config_check check (octet_length(config) between 2 and 1048576),
  constraint drive_config_draft_source_drive_code_check
    check (source_drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_draft_source_version_check check (source_version between 1 and 999999),
  constraint drive_config_draft_source_content_hash_check
    check (source_content_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_draft_created_by_fkey foreign key (created_by) references staff_account (id),
  constraint drive_config_draft_updated_by_fkey foreign key (updated_by) references staff_account (id)
);
create unique index drive_config_draft_one_open_key on drive_config_draft (drive_code)
  where state = 'open';

create table drive_config_draft_test_set (
  draft_id uuid not null,
  candidates text not null,
  open_points text,
  constraint drive_config_draft_test_set_pkey primary key (draft_id),
  constraint drive_config_draft_test_set_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_draft_test_set_candidates_check
    check (octet_length(candidates) between 1 and 8388608),
  constraint drive_config_draft_test_set_open_points_check
    check (open_points is null or octet_length(open_points) <= 1048576)
);

create table drive_config_draft_writer (
  draft_id uuid not null,
  staff_id uuid not null,
  added_at timestamptz not null default now(),
  constraint drive_config_draft_writer_pkey primary key (draft_id, staff_id),
  constraint drive_config_draft_writer_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_draft_writer_staff_id_fkey foreign key (staff_id) references staff_account (id)
);

-- The writer rows (P19). Each insert, and each update that changes config, revision or updated_by:
-- the last writer (and the creator at an insert) must be the person of the audit context, and the
-- person gets a writer row. For each login. Security definer: no application login has an INSERT
-- right on drive_config_draft_writer.
create function drive_config_draft_writer_set() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor text := pg_catalog.lower(nullif(pg_catalog.btrim(
    pg_catalog.current_setting('prb.actor_id', true)), ''));
begin
  if TG_OP = 'UPDATE' and new.config = old.config and new.revision = old.revision
      and new.updated_by = old.updated_by then
    return null;
  end if;
  if v_actor is null or new.updated_by::text <> v_actor
      or (TG_OP = 'INSERT' and new.created_by::text <> v_actor) then
    raise exception 'drive_config_draft_actor_mismatch' using errcode = '42501';
  end if;
  insert into public.drive_config_draft_writer (draft_id, staff_id)
    values (new.id, new.updated_by)
    on conflict (draft_id, staff_id) do nothing;
  return null;
end $$;
revoke all on function drive_config_draft_writer_set() from public;

create trigger drive_config_draft_writer_set after insert or update on drive_config_draft
  for each row execute function drive_config_draft_writer_set();

revoke all on drive_config_draft, drive_config_draft_test_set, drive_config_draft_writer
  from public, prb_app, prb_read, prb_otp_dir;

grant select on drive_config_draft, drive_config_draft_test_set, drive_config_draft_writer to prb_admin;
grant insert (drive_code, version, config, source_drive_code, source_version, source_content_hash,
  created_by, updated_by) on drive_config_draft to prb_admin;
grant update (config, revision, state, updated_by, updated_at) on drive_config_draft to prb_admin;
grant insert (draft_id, candidates, open_points) on drive_config_draft_test_set to prb_admin;
-- No INSERT right on drive_config_draft_writer: the trigger above writes its rows.
```

There is no foreign key to `drive_database` or to the table of the versions: the drive of a new
draft does not exist, and such a key adds the table to the `truncate ... cascade` list of
`delete-guard-person.test.ts`. If `gen_random_uuid()` is not the ID default of 0012, use the
default that 0012 uses. The function body has no dynamic SQL. The trigger name sorts after
`audit_row`, so the audit row of the draft is written first.

- [ ] **Step 5: Run** the file of Step 2. Expected: PASS. Commit
      `feat(db): the draft tables of the drive configuration (0037)`.
- [ ] **Step 6: The lists.** Run `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test`,
      `pnpm --filter @prb/summary test` and `pnpm --filter @prb/test-world test`. Each list that
      fails gets only the lines of this item:
  - the name `0037_drive_config_draft` after `0034_master_manage` (search for
    `0034_master_manage` in `packages/*/test` and `packages/test-world/src`; the counts in
    `duplicate-check.test.ts` rise by 1);
  - the 3 table names with their key columns in `audit-triggers.test.ts` (`['id']`,
    `['draft_id']`, `['draft_id', 'staff_id']`) and in its `data` and `all` lists, and in
    `delete-guard-refusal.test.ts` (alphabetical);
  - the function `drive_config_draft_writer_set()` in each exact list of the functions of schema
    `public` (search for `drive_config_test_set_insert_only` in `packages/db/test`:
    `audit-tables.test.ts`, `audit-triggers.test.ts` and `support/schema-description.ts` use such
    lists);
  - `admin-login.test.ts`: the exact rights of `prb_admin` on the 3 tables in `expected` and in the
    title of the test (a table `select` shows as `table X SELECT` and as `column X.c SELECT` for
    each column; the writer table has only `SELECT`);
  - `with-audit.test.ts`: the 3 tables with `[]` for `prb_app` and for `prb_read`.

  Commit 1: `test(db): the migration lists know 0037`. Commit 2:
  `test(db): the exact rights lists know the draft tables`.

## Task 2: The pure functions of a draft

**Files:**

- Create: `packages/drive-config/src/draft/types.ts`, `tree.ts`, `check.ts`
- Create: `packages/drive-config/test/draft-tree.unit.test.ts`, `draft-check.unit.test.ts`

**Interfaces:**

```ts
// types.ts
export type BasicChange =
  | { part: 'names'; nameEn: string; nameBn: string; advertisementNo: string }
  | { part: 'dates'; opensAt: string; closesAt: string; ageReferenceDate: string }
  | {
      part: 'editWindow';
      editWindow: { opensAt: string; closesAt: string; maxEdits: number | null } | null;
    }
  | {
      part: 'posts';
      posts: {
        from: number | null;
        code: string;
        nameEn: string;
        nameBn: string;
        total: number | null;
      }[];
    }
  | {
      part: 'fees';
      esahaj: { enabled: boolean; chargePaise: number };
      rows: { id: string; applicationFee: number; processingCharge: number }[];
    };

export interface DraftBasic {
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  ageReferenceDate: string;
  editWindow: {
    opensAt: string;
    closesAt: string;
    maxEdits: number | null;
    fieldCount: number;
  } | null;
  posts: { code: string; nameEn: string; nameBn: string; total: number | null }[];
  /** The `post` text of each entry of `seatMatrix.posts`, in the file order ('' for a value that
   *  is not a text). null: the tree has no list `seatMatrix.posts`. */
  seatMatrixPosts: string[] | null;
  esahaj: { enabled: boolean; chargePaise: number | null };
  feeRows: {
    id: string;
    applicationFee: number | null;
    processingCharge: number | null;
    hasRule: boolean;
  }[];
}
export interface DraftOtherParts {
  ageBands: {
    id: string;
    minYears: number | null;
    maxYears: number | null;
    hasCondition: boolean;
  }[];
  eligibilityRules: { id: string; hasCondition: boolean }[];
  sections: { id: string; title: { en: string; bn: string } }[];
  fields: {
    id: string;
    section: string;
    type: string;
    required: boolean;
    label: { en: string; bn: string };
  }[];
  documents: { id: string; label: { en: string; bn: string } }[];
  declarations: { id: string; en: string; bn: string }[];
  /** null: no matrix, or the configuration does not load. */
  seatMatrix: SeatMatrixView | null;
  seatMatrixState: 'none' | 'shown' | 'hidden_by_errors';
}
export interface DraftCheckResult {
  status: 'passed' | 'failed' | 'invalid_config' | 'invalid_file';
  contentHash: string | null; // null when the loader refuses the configuration
  errors: {
    source: 'config' | 'candidates' | 'openPoints';
    path: string;
    code: string;
    params: Record<string, string | number>;
  }[];
  candidates: { total: number; passed: number; failed: number; gaps: number };
}
export type DraftWarningCode = 'closes_in_past' | 'edit_window_no_fields' | 'source_years';

// tree.ts
export function startTexts(
  source: { content: string; candidates: string },
  target: { driveCode: string; version: number },
): { config: string; candidates: string };
export function applyBasicChange(
  config: string,
  change: BasicChange,
  sourceContent: string,
): { ok: true; config: string } | { ok: false; code: 'config_draft_invalid' };
export function draftBasic(config: string): DraftBasic;
export function draftOtherParts(config: string): DraftOtherParts;

// check.ts
export function checkDraft(input: {
  driveCode: string;
  version: number;
  config: string;
  candidates: string;
  openPoints: string | null;
  areaCodes: AreaCodes;
}): DraftCheckResult;
export function draftWarnings(input: {
  config: string;
  sourceContent: string;
  now: Date;
}): DraftWarningCode[];
```

`DraftCheckResult` and `DraftWarningCode` are types of the package. The package never imports a
type of `apps/api`. `draft-entry.ts` (Task 3) exports them.

Rules of the functions:

- `startTexts`: `JSON.parse(content)`, set `driveCode`, `version` and `rules.version` to
  `<driveCode>.v<version>`, give `canonicalText(tree)`. For the candidates: `JSON.parse`, set
  `driveCode` and `version`, give `JSON.stringify(tree, null, 2) + '\n'` (the format of the file on
  disk). Never build a text from `facts` or from `parseCandidateFile` (they add defaults and drop
  the notes).
- `applyBasicChange` writes only these keys and gives `canonicalText(tree)`:
  - `names`: `names.en`, `names.bn` (trim, then `normalize('NFC')`), `advertisementNo` (trim).
  - `dates`: `opensAt`, `closesAt`, `ageReferenceDate` and `rules.age.referenceDate` (the same
    value; only when `rules.age` is an object).
  - `editWindow`: `null` deletes the key. Else it writes `opensAt`, `closesAt` and `maxEdits` into
    the present object. When there is no object, the new object also gets `fields` and
    `categoryChanges` of `sourceContent`, when the source has them.
  - `posts` (P7): `stored` is the present list `posts` of the tree (an empty list when the key is
    absent or is not a list). Each `from` that is not `null` must be an integer from 0 to
    `stored.length - 1` and must be there 1 time at most; else `config_draft_invalid`. An empty
    list deletes `posts` and `seatMatrix`. Else `posts` is the list in the given order with
    `{ code, names: { en, bn }, total }` (code trimmed, names trimmed and in NFC). When the tree
    has a list `seatMatrix.posts`, for each stored index `i` with the old code `c` (a text):
    - `c` is the code of exactly 1 stored post, and a row has `from === i`: each entry whose
      `post` is `c` gets the new code of that row.
    - `c` is the code of exactly 1 stored post, and no row has `from === i`: each entry whose
      `post` is `c` is removed.
    - `c` is the code of 2 or more stored posts: the entries whose `post` is `c` do not change,
      but they are removed when no row has a `from` whose old code is `c`.
    - The renames are applied in 1 step from the old codes (a swap of 2 codes moves both
      entries). An entry whose `post` is the code of no stored post stays. The order and each
      other value of the entries stay.
  - `fees`: `rows` must have the IDs of `rules.fee.rows` in the same order; else
    `config_draft_invalid`. It writes `applicationFee` and `processingCharge` of each row,
    `esahaj.enabled` and `esahaj.chargePaise`. Enabled: `channels.esahaj = chargePaise` in each
    row. Not enabled: the key `channels.esahaj` is deleted in each row.
- `draftBasic` and `draftOtherParts` use type guards: a value of a wrong type gives `''`, `null` or
  an empty list. They never throw for a stored draft. `seatMatrix` comes from `seatMatrixView` of
  `../publish/seat-matrix-view.js` only when `loadDriveConfigText(config)` is `ok`.
  `seatMatrixPosts` comes from the tree, so it is also there when the configuration has errors.
- `checkDraft`:
  1. `loadDriveConfigText(config, { layoutCheck: true, areaCodes })`. Not `ok`: status
     `invalid_config`, `contentHash` `null`, the errors with the source `config`, the 4 numbers 0.
  2. `runDrive({ configPath: '<driveCode>/v<version>.json', config: encodeUtf8(config), candidates:
encodeUtf8(candidates), openPoints: openPoints === null ? null : encodeUtf8(openPoints),
areaCodes })`. The status is the status of the report. The numbers are `total`, `passed`,
     `failed` and the length of `gaps` of the report (read `RunnerReport` in
     `packages/drives/src/types.ts` for the exact keys, also for the errors of `invalid_file`; an
     open point error has the prefix `openPoints.` and gets the source `openPoints`).
  3. `params`: keep only the values that are a number or a text of 64 characters or less.
- `draftWarnings`: `closes_in_past` when `closesAt` parses and is before `now`;
  `edit_window_no_fields` when there is an edit window with no `fields` entry; `source_years` when
  `opensAt` or `ageReferenceDate` is not equal to the value of the source. A `sourceContent` that
  is not a JSON object gives no `source_years` and no throw.

These files import only `@prb/drives`, `@prb/rules` and local files. No `kysely`, no `node:`.

- [ ] **Step 1: Write the failing tests.** The fixtures read the committed files with
      `readDriveFiles` (`DEFAULT_DRIVES_ROOT`, `kp_cons_2024/v1.json`) and make each other drive in
      memory (`seatMatrixEdit` of `src/test-support/seat-matrix.ts` for S1).
  - `TC-R1-108-08 (tree)`: `startTexts` with `kp_cons_2027` and 1: `driveCode`, `version`,
    `rules.version === 'kp_cons_2027.v1'`; the candidate text has the same code and version; with
    these 3 values put back, the tree is deep-equal to the source; each `note` of the candidates is
    there.
  - `TC-R1-108-27 (tree)`: each of the 5 changes with the values of `draftBasic` (the posts with
    `from` = the index of each row) gives a text that is `===` the input text. A changed English
    name and the change back: the same text.
  - `TC-R1-108-26 (tree)`: the changes of the test case on the draft text, and the same values
    written by hand into the parsed `v1.json` (with the code `kp_cons_2027`): `loadDriveConfigText`
    gives the same `contentHash` for the 2 texts.
  - `TC-R1-108-29 (tree)`: `' \u09DF '` and `'\u09C7\u09BE'` in a name and in a post name are
    stored as `'\u09AF\u09BC'` and `'\u09CB'` with no outer space.
  - `TC-R1-108-32 (tree)`: remove gives no key `editWindow`; a new window has the `fields` and
    `categoryChanges` of the source.
  - `TC-R1-108-33 (tree)`: after each date, `ageReferenceDate === rules.age.referenceDate`.
  - `TC-R1-108-34 (tree, same codes)`: (a) 2 rows `{ from: null, code: '' }` are stored; then the
    rows `{ from: 0, code: 'si' }` and `{ from: 1, code: 'lsi' }` are `ok`, and the posts have the
    codes `si`, `lsi`. (b) 2 rows with the code `si` are stored; then `{ from: 0, code: 'si' }`
    and `{ from: 1, code: 'lsi' }` are `ok`. (c) S1 with a second stored post `si` (made in the
    test): the change of index 1 from `si` to `xsi` leaves the matrix entry `si` as it is; the
    removal of both `si` rows removes the entry.
  - `TC-R1-108-35 (tree)`: 2 posts, remove the first (`[{ from: 1, ... }]`): the second stays.
    Remove the last: no key `posts`.
  - `TC-R1-108-36 (tree)`: S1 (stored `si` at 0, `lsi` at 1): `from: 1, code: 'wsi'` changes the
    matrix entry; a total of 101 changes no seat; a list with no row `from: 1` removes its entry;
    `from: 2`, `from: -1`, `from: 1.5` and a `from` given 2 times give `config_draft_invalid`; a
    swap (`from: 0, code: 'lsi'` and `from: 1, code: 'si'`) moves both entries; with the matrix
    entries of S1 put in the order `lsi`, `si`, the same change of `lsi` to `wsi` changes the
    entry at index 0.
  - `TC-R1-108-36 (view)`: `draftBasic` of S1 has `seatMatrixPosts` `['si', 'lsi']`; with the
    entries in the other order it is `['lsi', 'si']`; D1 has `null`; a tree whose configuration
    has a loader error still has the list.
  - `TC-R1-108-38 (tree)`: 16000 changes only `applicationFee` of `fee_full`; the IDs, each `when`,
    the order and `fee_sc_st` are equal. An unknown ID and a list with 1 row less give
    `config_draft_invalid`.
  - `TC-R1-108-39 (tree)`: 2500 is in `esahaj.chargePaise` and in each `channels.esahaj`; not
    enabled: no row has the key; enabled with 2300: the text is `===` the start.
  - `TC-R1-108-51 (view)`: `draftOtherParts` of S1 has each age band, rule, section, field,
    document and declaration of the tree with the English and the Bengali text, and the matrix of
    `SM1_VIEW`. A tree with a wrong type (`rules: 5`) gives empty lists and no throw.
  - `TC-R1-108-40 (check)`: the start texts of D1 with the area codes of `masters/v1.json`: status
    `passed`, a hash of 64 hex characters, `{ total: 195, passed: 195, failed: 0, gaps: 0 }`, no
    error.
  - `TC-R1-108-41 (check)`: only `ageReferenceDate: '2027-01-01'`: `failed`, no error, 146 failed.
    Only 16000 in `fee_full`: 150 failed. The numbers are equal to `runDrive` on the same bytes. If
    a number is different, compare with `drive-config check` first; do not only change the number.
  - `TC-R1-108-42 (check)`: a tree whose legacy PDF text is too long (see
    `test/layout-check.test.ts` for the edit): `legacy_layout_overflow` at `pdf`.
  - `TC-R1-108-43 (check)`: `profileAreas` with a district code that is not in `areaCodes`:
    `unknown_code` at its path; with the code in the set: no error.
  - `TC-R1-108-28`, `-30`, `-31`, `-34 (check)`: each value of the 4 test cases through
    `applyBasicChange` and `checkDraft`; assert the path and the code that the case names (for the
    values where the case names only the path, assert the path).
  - `TC-R1-108-52 (warnings)`: the 3 warnings of `draftWarnings` for the 2 drafts of the case; a
    `sourceContent` `'x'` gives no throw.
- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config exec vitest run test/draft-tree.unit.test.ts
  test/draft-check.unit.test.ts`. Expected: FAIL, the modules do not exist.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-08, -26 to -36, -38 to -43, -51, -52 (pure)`.
- [ ] **Step 4: Write** `types.ts`, `tree.ts` and `check.ts` with the signatures and the rules
      above.
- [ ] **Step 5: Run** the 2 files and `pnpm --filter @prb/drive-config exec vitest run
  test/check.unit.test.ts`. Expected: PASS. Commit
      `feat(drive-config): the tree changes and the check of a draft`.

## Task 3: The draft store and the subpath `/draft`

**Files:**

- Create: `packages/drive-config/src/draft/store.ts`, `packages/drive-config/src/draft-entry.ts`
- Create: `packages/drive-config/test/draft-store.test.ts`
- Modify: `packages/drive-config/src/tables.ts`, `packages/drive-config/package.json`
- Modify (separate commit): `packages/repo-tests/src/drives-boundaries.test.ts`

**Interfaces:**

```ts
// tables.ts: add to CentralTables
drive_config_draft: DriveConfigDraftTable;
drive_config_draft_test_set: DriveConfigDraftTestSetTable;
drive_config_draft_writer: DriveConfigDraftWriterTable;

// store.ts (`Db` and `Trx` of ../publish/types.js)
export interface DraftRow {
  id: string;
  driveCode: string;
  version: number;
  state: 'open' | 'discarded';
  revision: number;
  config: string;
  source: { driveCode: string; version: number; contentHash: string };
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
  writers: string[]; // ordered by added_at, then staff_id
}
/** A draft with the content of its source version (for draftWarnings). */
export interface DraftRead {
  draft: DraftRow;
  sourceContent: string;
}
export const DRAFT_LIMITS = { open: 20, perDay: 20 } as const;
export type DraftRefusal =
  | {
      code:
        | 'config_draft_not_found'
        | 'version_not_found'
        | 'version_unreadable'
        | 'test_candidates_missing'
        | 'drive_exists'
        | 'config_draft_code_invalid'
        | 'config_draft_changed'
        | 'config_draft_closed'
        | 'config_draft_invalid'
        | 'config_draft_too_large'
        | 'config_draft_open_limit'
        | 'config_draft_day_limit';
    }
  | { code: 'config_draft_exists'; draftId: string };
export type DraftOutcome<T> = ({ ok: true } & T) | ({ ok: false } & DraftRefusal);

export function startDraft(
  trx: Trx,
  input: {
    sourceDrive: string;
    sourceVersion: number;
    driveCode: string;
    actorId: string;
  },
  limits?: { open: number; perDay: number },
): Promise<DraftOutcome<DraftRead>>;
export function saveDraft(
  trx: Trx,
  input: {
    id: string;
    revision: number;
    actorId: string;
    change: BasicChange;
  },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>>;
export function readDraft(db: Db, id: string): Promise<DraftRead | undefined>;
export function listOpenDrafts(db: Db): Promise<DraftRow[]>; // updated_at desc, limit 200; no source content
export function readDraftFiles(
  db: Db,
  id: string,
): Promise<
  | { draft: DraftRow; candidates: string; openPoints: string | null; sourceContent: string }
  | undefined
>;
export function listDriveOpenings(db: Db): Promise<{ driveCode: string; opensAt: string }[]>;
```

`draft-entry.ts` exports exactly: `DRAFT_LIMITS`, `applyBasicChange`, `checkDraft`, `draftBasic`,
`draftOtherParts`, `draftWarnings`, `listDriveOpenings`, `listOpenDrafts`, `readDraft`,
`readDraftFiles`, `saveDraft`, `startDraft`, and the types. No name matches
`/record|insert|create/i`.

Rules of the store (each query is a fixed `sql` template with parameters):

- `readDraft` and `readDraftFiles` give `sourceContent` with a join on the source version
  (`source_drive_code`, `source_version`). A version row never changes and no login can delete it.
  `readDraft` does not read the candidate file. `listOpenDrafts` reads no content of a version.
- `startDraft`, in this order: (1) `DRIVE_CODE_PATTERN` on `driveCode`, else
  `config_draft_code_invalid`; on `sourceDrive` and the version range, else `version_not_found`.
  (2) `select pg_catalog.pg_advisory_xact_lock(7271, 1)` (P18): the starts run one after another.
  (3) Read `content`, `content_hash` of the source version and `candidates`, `open_points` of its
  test set (left join). No version row: `version_not_found`. `sha256Hex(encodeUtf8(content))` is not
  the hash: `version_unreadable`. No test set row: `test_candidates_missing`. (4) The same code as
  the source: `version = max(version) + 1` of the drive. Another code: 1 or more recorded versions
  of that code give `drive_exists`; else `version = 1`. A row in `drive_database` alone does not
  refuse the start (P5). (5) An `open` draft with the drive code: `config_draft_exists` with its
  ID. (6) The limits: `count(*)` of the `open` drafts is `limits.open` or more:
  `config_draft_open_limit`; `count(*)` of the drafts with `created_by = actorId` and `created_at >
now() - interval '24 hours'` is `limits.perDay` or more: `config_draft_day_limit`. The default
  of `limits` is `DRAFT_LIMITS`. (7) `startTexts`. (8) `insert into drive_config_draft (...) values
(...) on conflict (drive_code) where state = 'open' do nothing returning ...`. No row: read the
  ID of the open draft and give `config_draft_exists`. (9) Insert the test set row. The store
  inserts no writer row: the trigger of 0037 does it. The answer has `sourceContent` = the content
  that step 3 read.
- `saveDraft`: (1) `select ... where id = $1 for update`. No row: `config_draft_not_found`. A state
  that is not `open`: `config_draft_closed`. Another revision: `config_draft_changed`. (2) Read the
  content of the source version; `applyBasicChange`. (3) More than 1 048 576 bytes:
  `config_draft_too_large`. (4) `update drive_config_draft set config = $, revision = revision + 1,
updated_by = $, updated_at = now() where id = $ and revision = $ and state = 'open' returning
...`. The trigger adds the writer row. A save with no change of the text still raises the
  revision. The answer has `sourceContent` = the content that step 2 read, and `after.writers` is
  read after the update.
- The caller runs both in `read committed`, in a transaction of `withAudit` or `withAuditContext`
  whose `actorId` is `input.actorId` (else the trigger refuses the row with 42501). A refusal is a
  result; the caller throws in its callback, so nothing is written.
- `listDriveOpenings`: the `opensAt` text of the highest version of each drive (`select distinct on
(drive_code) ... order by drive_code, version desc`, then `JSON.parse`; a drive whose content has
  no text there is left out).

- [ ] **Step 1: Write the failing tests** in `test/draft-store.test.ts` (the world of
      `test/support/world.ts`; the staff rows with `seedPublishStaff`; a connection of the login
      `prb_admin` in `withAudit`):
  - `TC-R1-108-08 (store)`: a start gives revision 1, version 1, the writer is the actor, the 3
    rows exist, and `sourceContent` is the content of the source version.
  - `TC-R1-108-10 (store)`: with versions 1 to 3 recorded, a start with the same code gives version
    4 and `rules.version` `kp_cons_2024.v4`, with the content of version 1.
  - `TC-R1-108-11 (store)`: each code of the case; the first 2 pass, each other one gives
    `config_draft_code_invalid` and no row.
  - `TC-R1-108-12 (store)`: the code `kp_si_2023` (version 1 is recorded): `drive_exists`, no row.
    The code `kp_new_2027` with a `drive_database` row in the state `ready` and no version (the
    test inserts the row as the migration login): `ok` with version 1. The same with the state
    `failed`: `ok` with version 1.
  - `TC-R1-108-13 (store)`: version 9 and `no_drive` give `version_not_found`.
  - `TC-R1-108-14 (store)`: a version with no test set row gives `test_candidates_missing`.
  - `TC-R1-108-15 (store)`: 2 starts at the same time on 2 connections: exactly 1 `ok`; the other
    and a third give `config_draft_exists` with the ID of the open draft; 1 draft row.
  - `TC-R1-108-90 (open limit)`: with `limits = { open: 2, perDay: 99 }` and 2 open drafts of SA2,
    a start of SA1 gives `config_draft_open_limit`; no draft row, no test set row and no
    `audit_change` row are new. After 1 of the 2 drafts has the state `discarded` (set by the
    migration login), the start is `ok`. `DRAFT_LIMITS` is `{ open: 20, perDay: 20 }`.
  - `TC-R1-108-90 (day limit)`: with `limits = { open: 99, perDay: 2 }` and 2 drafts of SA1 of the
    last 24 hours (1 of them `discarded`), a start of SA1 gives `config_draft_day_limit` and a
    start of SA2 is `ok`. With `created_at` of both rows set to 25 hours before now (by the
    migration login with the guard off), the start of SA1 is `ok`.
  - `TC-R1-108-17`, `-19 (store)`: the second save with the old revision gives
    `config_draft_changed`; the row has the value of the first save.
  - `TC-R1-108-18 (store)`: 20 rounds of 2 saves at the same time with the same revision: in each
    round exactly 1 `ok`, and the revision rises by 1.
  - `TC-R1-108-23 (store)`: the `audit_change` rows of a save have the table
    `drive_config_draft` (and `drive_config_draft_writer` for a new writer), and their text has no
    candidate ID of the candidate file.
  - `TC-R1-108-24 (store)`: SA1 starts, SA2 saves, SA1 saves: `writers` is exactly SA1, SA2. A save
    whose `actorId` is not the `actorId` of the audit context rejects with SQLSTATE `42501`, and
    the row does not change.
  - `TC-R1-108-52 (store)`: `readDraft` gives the `sourceContent` of the source version, and
    `draftWarnings` with it gives `source_years` after a save of new dates.
  - `TC-R1-108-46 (store)`: `listDriveOpenings` gives each recorded drive with the `opensAt` of its
    highest version.
- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config exec vitest run test/draft-store.test.ts`.
      Expected: FAIL, `store.ts` does not exist.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-08, -10 to -15, -17 to -19, -23, -24, -46, -52, -90
  (store)`.
- [ ] **Step 4: Write** the table types, `store.ts`, `draft-entry.ts` and the export `"./draft"` in
      `package.json` (`./dist/draft-entry.d.ts`, `./dist/draft-entry.js`).
- [ ] **Step 5: Run** `pnpm --filter @prb/drive-config test`. Expected: PASS. Commit
      `feat(drive-config): the draft store and the subpath /draft`.
- [ ] **Step 6: The boundary test** (1 small commit). In `drives-boundaries.test.ts`:
      `FULL_IMPORT` becomes `/@prb\/drive-config(?!\/(?:read|publish|draft)['"`])/`; the self-check
  gets `@prb/drive-config/draft`in the allowed list and`@prb/drive-config/drafts`in the
  refused list; a new test`TC-R1-108-05 (exports)`pins the exact export list of`/draft`and
  that no name matches`/record|insert|create/i`; a new test `TC-R1-108-05 (sources)`: no source
  file outside `packages/drive-config/src`and`packages/db`matches
 `/\b(?:from|into|update|join|table)\s+(?:public\.)?drive_config_draft/i`. Run
  `pnpm --filter @prb/repo-tests exec vitest run src/drives-boundaries.test.ts`. Expected:
  PASS. Commit `test(repo): the boundary rules know the subpath /draft`.

## Task 4: The error codes

**Files:**

- Modify: `packages/http/src/error.filter.ts` and its test file in `packages/http/test`

**Interfaces:** Add to `HttpErrorCode`: `config_draft_not_found` (404), `config_draft_changed`
(409), `config_draft_exists` (409), `config_draft_closed` (409), `config_draft_open_limit` (409),
`drive_exists` (409), `config_draft_code_invalid` (422), `config_draft_invalid` (422),
`config_draft_too_large` (422), `config_draft_day_limit` (429). Read how `daily_limit_reached` (429)
sets `Retry-After` in this file, and give `config_draft_day_limit` the same header with 3600
seconds. Add `draftId?: string` to `HttpErrorDetails` and to `ErrorBody`. The filter writes
`draftId` only for `config_draft_exists` and only when it matches
`/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`.

- [ ] **Step 1: Write the failing tests:** `TC-R1-108-15 (filter)`: `new CodedHttpException(409,
  'config_draft_exists', { details: { draftId } })` gives the body `{ error, draftId, requestId
  }`; a `draftId` that is not a UUID is left out; another code with `draftId` has no such key.
      `TC-R1-108-90 (filter)`: `config_draft_day_limit` gives 429, the body `{ error, requestId }`
      and the header `Retry-After`.
- [ ] **Step 2: Run** `pnpm --filter @prb/http exec vitest run`. Expected: FAIL (a type error or no
      key `draftId`).
- [ ] **Step 3: Commit** `test(red): TC-R1-108-15, -90 (filter)`.
- [ ] **Step 4: Write** the codes and the detail key.
- [ ] **Step 5: Run** again. Expected: PASS. Commit `feat(http): the codes of a configuration
  draft`.

## Task 5: The API module `drive-draft`

**Files:**

- Create: `apps/api/src/drive-draft/drive-draft.module.ts`, `drive-draft.controller.ts`,
  `drive-draft.dto.ts`, `drive-draft.service.ts`, `errors.ts`
- Create: `apps/api/test/drive-draft-world.ts`, `drive-draft-access.test.ts`,
  `drive-draft-start.test.ts`, `drive-draft-save.test.ts`, `drive-draft-basic.test.ts`,
  `drive-draft-check.test.ts`
- Modify (separate commits): `apps/api/src/groups.ts`, `apps/api/test/staff-routes.test.ts`,
  `apps/api/test/publish-world.ts` (the snapshot and the reset know the 3 tables)

**Interfaces:**

```ts
// controller: @Controller('admin/v1/drive-drafts'); each route has @StaffSession()
// call: { actor: StaffAccount; auditOf: (action: AuditAction) => AuditContext; requestId: string | null }
//       made with staffOf(req), auditContextOf(req, action) and requestIdOf(req), as master-data does
list(call): Promise<DraftListBody>
get(call, id: string): Promise<DraftBody>
check(call, id: string): Promise<DraftCheckBody>
start(call, body: StartDraftDto): Promise<DraftBody>            // 201
save(call, id: string, body: SaveBasicDto): Promise<DraftBody>  // @HttpCode(200)

// @prb/staff, packages/staff/src/store.ts (exact signature on main)
findStaffNames(db: Db, ids: readonly string[]): Promise<Map<string, string>>  // key: the ID in lower case
```

- `errors.ts`: `STATUS: Record<DraftRefusal['code'], number>` with the statuses of "Names that the
  tasks share", and `httpErrorOf(refusal)`; `config_draft_exists` gets `{ details: { draftId } }`.
- The role rule is the first statement of each service method, before a query and before an audit
  event: a read role for `list`, `get`, `check`; a write role for `start`, `save`. Else
  `ForbiddenException`.
- The ID: a pipe gives 404 `config_draft_not_found` for a text that is not a UUID.
- DTOs (class-validator; each nested object has its class with `@ValidateNested()` and `@Type()`,
  so the global pipe refuses an unknown key at each level with 400):
  - `StartDraftDto`: `sourceDrive` string of 1 to 200 characters; `sourceVersion` `@IsInt()`,
    `@Min(1)`, `@Max(999999)`; `driveCode` string of 0 to 200 characters. Each text has
    `@NotContains('\u0000')`.
  - `SaveBasicDto`: `revision` `@IsInt()`, `@Min(1)`; `part` `@IsIn([...])`; the 5 optional
    objects. The service gives 400 when the object of `part` is absent or another object is
    present. Texts: names 0 to 400 characters, `advertisementNo` 0 to 200, dates 0 to 40, codes 0 to
    64, a fee row ID 1 to 128; each with `@NotContains('\u0000')`. Numbers: `@IsNumber()` (finite),
    absolute value 1e12 at most; `maxEdits` and `total` can be `null`. `posts`: 0 to 60 entries
    (the loader refuses more than 50 at `posts`); `from` is `null` or `@IsInt()`, `@Min(0)`,
    `@Max(59)`. `fees.rows`: 1 to 200 entries.
- Service:
  - `central = runtime.db.$extendTables<CentralTables>()`, as `DrivePublishService`.
  - **The names of the persons:** 1 call `findStaffNames(db, ids)` for all IDs of the answer (the
    creator, the last writer and the writers; for the list, the IDs of all drafts in 1 call). An ID
    with no entry in the map gives the name `''`. The service never calls `findStaffById`.
  - `list`, `get`: 1 `withAudit` (`list_read` with the object type only; `read` with the draft ID).
    `get` uses `readDraft`, and the answers of `get`, `start` and `save` use `draftBasic`,
    `draftOtherParts` and `draftWarnings({ config, sourceContent, now: runtime.now() })` with the
    `sourceContent` that the store gives (`DraftRead`, or the answer of `saveDraft`).
  - `check`: 1 `withAudit` (`checked`, `newValue` `{ revision, status, contentHash, failed }` set
    with the option `newValue`). Inside: `readDraftFiles`; the area codes from `listAreaMasters` of
    `@prb/profile`; `checkDraft`; the warning `same_application_prefix` for each drive of
    `listDriveOpenings` with another drive code, the same `applicationPrefixOf` and the same
    `driveYearOf` (a date that throws is left out). The check writes no draft row.
    `DraftCheckBody` is the `DraftCheckResult` of `checkDraft` with `id`, `revision` and
    `warnings`.
  - `start`: 1 `withAudit` in `read committed`, action `started`, the option `objectId` gives the
    new ID, `newValue` `{ driveCode, version, sourceDrive, sourceVersion, sourceContentHash }`. A
    refusal throws in the callback.
  - `save`: `withAuditContext` in `read committed`, then `addAuditEvent` with `oldValue`
    `{ revision }` and `newValue` `{ driveCode, part, revision }` (the pattern of
    `MasterDataChangeService.write`). No reason. After the commit: 1 log line
    `drive_draft_saved` with the account ID, the draft ID, the part and the request ID; never a
    value of the body.
  - The `actorId` that the service gives to the store is `call.actor.id`, the same value as the
    `actorId` of the audit context. The trigger of 0037 refuses another value.
  - A `guarded` function as `master-data/guarded.ts`: an `HttpException` goes on; each other error
    gives 1 log line `drive_draft_error` (no value of a row) and 500.
- No file of this folder has a word of `FORBIDDEN_WORDS` and no SQL.

- [ ] **Step 1: Write the test world and the failing tests of the reads and the start.**
      `drive-draft-world.ts` wraps `usePublishWorld()`: `R` is `kp_cons_2024` version 1 of the
      world; `d1(w)`, `d2(w)` and `ds1(w)` make D1, D2 and DS1 through the API as SA1 (S1 is
      `w.recordEdited('kp_si_2023', 2, seatMatrixEdit)`); `draftRows(w)` reads the 3 tables as the
      superuser; `nothingWritten(before)` is the "no write" of the test-case file (the 3 draft
      tables, the 4 tables of `snapshot()`, and no new `audit_change` row and no new `audit_event`
      row of a change action).
  - `TC-R1-108-01`: SA1 and PA1 get 200 for the list, the draft and the check; PU1 403; VO1 401; an
    answer that is not 200 is exactly `{ error, requestId }`. The names of `createdBy`,
    `updatedBy` and `writers` are the names of the staff rows; a spy shows that the service does
    not call `findStaffById`.
  - `TC-R1-108-03`: no cookie, an unknown token, an ended session and a candidate session give 401
    for each of the 5 routes, and no write. An app of the candidate group gives 404 for each path.
  - `TC-R1-108-08`: 201; `id` is a UUID; `revision` 1; `driveCode` `kp_cons_2027`; `version` 1; the
    stored tree has `rules.version` `kp_cons_2027.v1`; the stored candidate text has the same code
    and version; each other value, each note and the open points are equal to R.
  - `TC-R1-108-09`: after the start, 1 save of each part and the check: the rows of R in the tables
    of the versions, the test sets and the publish states are equal; no `drive_database` row
    `kp_cons_2027`; `GET /candidate/v1/...` drive list of a candidate app has no `kp_cons_2027`.
  - `TC-R1-108-10`: 201, `version` 4, `rules.version` `kp_cons_2024.v4`.
  - `TC-R1-108-11`: `a` and `a` + 52 times `1`: 201. `a` + 53 times `1`, empty, `KP_2027`, `1kp`,
    `kp-cons`, `kp cons`, `kp_২০২৭`: 422 `config_draft_code_invalid`, no write.
  - `TC-R1-108-12`: `kp_si_2023`: 409 `drive_exists`, no write. `kp_new_2027` with a
    `drive_database` row (`ready`) and no version: 201, `version` 1.
  - `TC-R1-108-13`: version 9 and `no_drive`: 404 `version_not_found`; version 0 and `1.5`: 400; no
    write.
  - `TC-R1-108-14`: 422 `test_candidates_missing`, no write.
  - `TC-R1-108-15`: SA1 and SA2 at the same time, then SA1 again: exactly one 201; the other 2 are
    409 with the body `{ error: 'config_draft_exists', draftId, requestId }`; 1 draft row; 1
    `drive_config_draft.started` event.
  - `TC-R1-108-90`: with 20 open draft rows of SA2 (the test inserts 20 small rows with new codes
    as the migration login, with the audit settings of SA2): a start of SA1 gives 409
    `config_draft_open_limit`, no write. With those rows `discarded` and 20 draft rows of SA1 of
    the last 24 hours: a start of SA1 gives 429 `config_draft_day_limit` with `Retry-After`, no
    write; a start of SA2 gives 201. With `created_at` of the 20 rows 25 hours before now: 201 for
    SA1.
  - `TC-R1-108-21`: 1 event for each action: `started` (its `new_value` has the source drive, the
    version and the hash), `list_read`, `read`, `checked` (its `new_value` has the revision and the
    status).
  - `TC-R1-108-22 (start)`: with `withBlockedAudit(w, 'drive_config_draft.started', ...)`: 500
    `internal_error`, no draft row.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/drive-draft-access.test.ts
  test/drive-draft-start.test.ts`. Expected: FAIL, 404 for each route.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-01, -03, -08 to -15, -21, -22, -90`.
- [ ] **Step 4: Write** the module with `list`, `get`, `check` and `start`. Add `DriveDraftModule`
      to `GROUP_MODULES.admin` in `groups.ts` (1 line, own commit `feat(api): the admin group has
  the drive draft module`). Add the routes, 1 valid call for each and the service spies to
      `staff-routes.test.ts` (own commit).
- [ ] **Step 5: Run** the 2 files, `test/staff-routes.test.ts` and
      `test/staff-route-check.test.ts`. Expected: PASS. Commit `feat(api): start, read and check a
  configuration draft`.
- [ ] **Step 6: Write the failing tests of the save** (`drive-draft-save.test.ts`,
      `drive-draft-basic.test.ts`, `drive-draft-check.test.ts`):
  - `TC-R1-108-02`: start `kp_cons_2028`, then the names of D1: SA1 201 and 200; PA1 and PU1 403;
    VO1 401; no write for the 3.
  - `TC-R1-108-04`: a valid save with no `Origin` 403, with `https://evil.example` 403, with
    `application/x-www-form-urlencoded` 415; no write. The same 3 for the start.
  - `TC-R1-108-06`: 400 and no write for 1 more key: `rules` and `version` and `updatedBy` at the
    top, `fields` in `editWindow`, a key `rules` in `names`, and a key `was` in a post row.
  - `TC-R1-108-07`: the name `x'); drop table drive_config_version;--` (make this text from 2 parts
    in the test file) is stored with the same characters and each table exists; a start with the
    source `kp_cons_2024'--` gives 404 `version_not_found` and no write.
  - `TC-R1-108-16`: SA2 saves with revision 1: 200, revision 2, `updatedBy.id` SA2; SA1 saves the
    advertisement number `KPC/2027-01` with revision 2: 200, revision 3, `updatedBy.id` SA1; both
    values are in the draft; `updatedAt` is the time of the database, not a value of the body.
  - `TC-R1-108-17`: SA1 200; SA2 with revision 1: 409 `config_draft_changed`; the closing time
    stays, the names do not change, no write for SA2.
  - `TC-R1-108-18`: 20 rounds: exactly one 200 and one 409, revision + 1, 1 `audit_change` row of
    the table `drive_config_draft`, 1 `saved` event with the actor of the winner.
  - `TC-R1-108-19`: 200, then 409 `config_draft_changed`; revision 2; 1 event.
  - `TC-R1-108-20`: 1 `audit_change` row of `drive_config_draft`: operation update, `old_row` and
    `new_row` with the old and the new `config`, `db_user` `prb_admin`, `actor_id` SA1, `actor_role`
    `super_admin`. 1 `audit_event` `drive_config_draft.saved`: `object_id` the draft ID,
    `old_value` `{ revision: 1 }`, `new_value` `{ driveCode: 'kp_cons_2027', part: 'dates',
revision: 2 }`, `expectActor(row, SA1, IPA, res)`.
  - `TC-R1-108-22 (save)`: with the `saved` event blocked: 500; D1 has revision 1 and the old
    names.
  - `TC-R1-108-23`: no new `audit_change` row of the save has the text of a candidate ID of the
    candidate file.
  - `TC-R1-108-24`: `writers` of `GET` is exactly SA1 and SA2 after: SA2 saves, SA3 reads, SA1
    saves. The writer rows have `db_user` `prb_admin` in `audit_change`.
  - `TC-R1-108-25`: the closing time `2024-02-01T00:00:00+05:30` gives 200 and is stored as sent,
    and the check gives `closes_before_opens` at `closesAt`; a name with U+0000 gives 400; a body
    of 110 000 bytes gives 413 `payload_too_large`; no write for the last 2.
  - `TC-R1-108-26`: the saves of the case, then the check: `contentHash` is equal to
    `loadDriveConfigText` of the file tree that the test makes from the committed `v1.json`.
  - `TC-R1-108-27`: each part with its present values, then a name change and back: the
    `contentHash` of the check is equal to the first one; the stored tree has no key `uploads`,
    `posts` or `editWindow.fields`.
  - `TC-R1-108-28` to `-36`, `-38`, `-39`: the values of each case through the API; assert the
    stored value and the path and code of the check as the case says (`too_long`, `missing_label`
    at `names.bn`, `closes_before_opens`, `edit_before_close`, `duplicate_code`,
    `seat_total_mismatch` with `expected` and `actual`, never `reference_date_mismatch`, never
    `esahaj_channel_mismatch`). TC-R1-108-34: after 2 posts `si` and after 2 posts with an empty
    code, a save with `from: 0` and `from: 1` and 2 different codes gives 200, and the check has
    no `duplicate_code`; a `from` of 5 for a draft with 2 posts gives 422 `config_draft_invalid`
    and no write. TC-R1-108-36: `basic.seatMatrixPosts` of DS1 is `['si', 'lsi']`. TC-R1-108-38:
    the 2 wrong lists give 422 `config_draft_invalid`.
  - `TC-R1-108-40`, `-41`: the status, the revision, the hash and the 4 numbers (195; 146 failed;
    150 failed).
  - `TC-R1-108-42`: a source put with `w.putVersion(...)` whose legacy text is too long:
    `legacy_layout_overflow` at `pdf`.
  - `TC-R1-108-43`: a source with `profileAreas` and a district that is not in the master tables:
    `unknown_code`; after the insert of the district as the migration login: no error.
  - `TC-R1-108-44`: check at revision 1 `passed`; SA2 saves an empty Bengali name; the check has
    `revision` 2 and `missing_label`; the draft rows before and after a check are equal.
  - `TC-R1-108-46`: with `wbp_cons_2027` recorded (`w.addTestDrive` or `putVersion` with an opening
    in 2027) and a draft `wbp_clerk_2027` with an opening in 2027: `warnings` has `{ code:
'same_application_prefix', drive: 'wbp_cons_2027', prefix: 'WC' }` and `errors` has no entry
    for it. (The test case names `WC27`; the page joins the prefix and the 2 digits of the year.)
  - `TC-R1-108-52 (API)`: after a save of the opening `2027-03-01T00:00:01+05:30`, the answer of
    the save and of `GET` have the warning `source_years`.
- [ ] **Step 7: Run** the 3 files. Expected: FAIL, 404 for the save route.
- [ ] **Step 8: Commit** `test(red): TC-R1-108-02, -04, -06, -07, -16 to -20, -22 to -36, -38 to
  -44, -46, -52`.
- [ ] **Step 9: Write** `save` and its DTOs; add the route to `staff-routes.test.ts`.
- [ ] **Step 10: Run** `pnpm --filter api test` and `pnpm --filter @prb/repo-tests test`. Expected:
      PASS, coverage of the folder 80 % or more. Commit `feat(api): save the basic data of a
  configuration draft`.

## Task 6: The console libraries and the act routes

**Files:**

- Create: `apps/console/lib/draft-view.ts`, `draft-messages.ts`, `draft-act.server.ts`
- Create: `apps/console/app/drives/config-drafts/act/route.ts`,
  `apps/console/app/drives/config-drafts/[id]/act/route.ts`
- Create: `apps/console/test/draft-view.test.ts`, `draft-act-route.test.ts`, `draft-api.test.ts`,
  `status-page.test.ts` (if there is no test file for `status-page.ts`; else add to it)
- Modify (separate commits): `apps/console/lib/admin-api.server.ts`,
  `apps/console/lib/form-token.server.ts`, `apps/console/lib/status-page.ts`,
  `apps/console/test/form-token.test.ts`

**Interfaces:**

```ts
// form-token.server.ts: 'drive-draft-act:<id in lower case, or nothing>:<action>'
export function draftTokenOf(
  sessionToken: string,
  draftId: string | null,
  action: DraftAction,
): string;
export function draftTokenOk(
  sessionToken: string,
  draftId: string | null,
  action: DraftAction,
  given: unknown,
): boolean;

// admin-api.server.ts: the body type of post() and send() becomes JsonBody
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonBody = Record<string, JsonValue>;
export function getDrafts(token: string, forward: Forward): Promise<Loaded<DraftList>>;
export function getDraft(token: string, forward: Forward, id: string): Promise<Loaded<DraftView>>;
export function getDraftCheck(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<DraftCheckView>>;
export function actDraft(
  target: { id: string | null; action: DraftAction },
  body: JsonBody,
  call: { token: string; forward: Forward & { origin: string | null } },
): Promise<PostAnswer>;
// An id that fails DRAFT_ID makes no call: not_found, or { status: 404, body: null }.

// status-page.ts: a plain page with values, built with the escapeHtml of this file (not exported)
export function valuesPage(input: {
  title: string; // a fixed text of DRAFT_TEXT
  lead: string; // a fixed text; for a conflict, with the name and the time
  errors: { label: string; text: string }[]; // empty for a conflict
  /** present: null for a page with no column of present values (a refused save). */
  rows: { label: string; present: string | null; typed: string }[];
  back: { href: string; text: string }; // href: a path of the console, made by the caller
  requestId: string;
}): string;

// draft-view.ts (pure; no 'server-only', no import of a .server file)
export const DRAFT_ID: RegExp; // the UUID pattern of HOLD_ID in lib/hold-view.ts
export const DRAFT_ACTIONS = [
  'start',
  'names',
  'dates',
  'edit-window',
  'posts',
  'fees',
  'discard',
] as const;
export type DraftAction = (typeof DRAFT_ACTIONS)[number];
/** names-nameEn, dates-opensAt, edit-window-maxEdits, post-3-total, fee-0-applicationFee, fees-chargePaise */
export const DRAFT_FIELD: RegExp;
export type DraftFormErrorCode = 'amount_invalid' | 'not_a_number';
export interface DraftFormError {
  field: string;
  error: DraftFormErrorCode;
}
export function canWriteDrafts(me: MeLike | undefined): boolean; // me.role === 'super_admin'
export function rupeesToPaise(text: string): { ok: true; paise: number } | { ok: false };
export function paiseToRupees(paise: number): string;
export function numberOfText(text: string): { ok: true; value: number | null } | { ok: false };
export function istInputOf(stored: string): string; // '2024-03-01T00:00:01+05:30' -> '2024-03-01T00:00:01'; else ''
export function istStoredOf(input: string): string; // adds ':00' when the seconds are absent, then '+05:30'; '' stays ''
export function dateOfParts(day: string, month: string, year: string): string; // 'YYYY-MM-DD', '' when all 3 are empty
export function postRowsOf(form: (name: string) => string): PostRowInput[] | undefined; // by index; undefined: malformed
export function fieldOfError(
  error: CheckError,
  basic: DraftBasic,
): { form: DraftAction; field: string } | null;
export function checkErrorText(error: CheckError): string;
export function draftFormErrors(
  action: DraftAction,
  fields: Record<string, string>,
): DraftFormError[];
export function fieldLabel(field: string): string; // 'post-1-total' -> 'Post 2: total'; throws for a text that fails DRAFT_FIELD
export function typedRows(
  action: DraftAction,
  fields: Record<string, string>,
  basic: DraftBasic | null,
): { label: string; present: string | null; typed: string }[];
export function draftOutcome(action: DraftAction, answer: PostAnswer): DraftOutcome;
export function readDraftNotice(params: Params): DraftNoticeCode | undefined;

// draft-act.server.ts
export function draftAct(request: NextRequest, pathId: string | null): Promise<Response>;
```

Rules:

- `rupeesToPaise`: the text must match `/^(0|[1-9][0-9]{0,6})(\.[0-9]{1,2})?$/` and be 1 000 000 at
  most. The paise come from the 2 text parts, never from a float.
- `numberOfText` (P17): trim; `''` gives `{ ok: true, value: null }`; a text that matches
  `/^-?(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/` gives `Number(text)`; each other text gives
  `{ ok: false }`. So `-1`, `1.5` and `1000001` go to the API and the check shows their error; `abc`,
  `১০০`, `1e3` and `1,000` are form errors.
- `draftFormErrors` gives 1 entry for each bad value, with the name of its field:
  `fee-<i>-applicationFee`, `fee-<i>-processingCharge` and `fees-chargePaise` with
  `amount_invalid`; `post-<i>-total` and `edit-window-maxEdits` with `not_a_number`. Each `field`
  matches `DRAFT_FIELD`: `/^(?:(?:names|dates|edit-window|fees)-[A-Za-z]{1,24}|(?:post|fee)-(?:[0-9]|[1-9][0-9]{1,2})-[A-Za-z]{1,24})$/`.
  `fieldLabel` makes the label from the parts of the name with the fixed texts of `DRAFT_TEXT`
  (the row number is the index + 1).
- `fieldOfError`: the paths `names.en`, `names.bn`, `advertisementNo`, `opensAt`, `closesAt`,
  `ageReferenceDate` and `rules.age.referenceDate` (1 field: the first input of the date,
  `dates-ageReferenceDate-day`), `editWindow.*`, `posts[i].*` (the row `i` of `basic.posts`),
  `posts`, `rules.fee.rows[i].applicationFee|processingCharge|channels*` (the row with the ID of
  `basic.feeRows[i]`), and `esahaj.*`. For `seatMatrix.posts[j].vertical` with
  `seat_total_mismatch`: the code is `basic.seatMatrixPosts[j]`; the field is the total of the
  first row of `basic.posts` with that code (`post-<i>-total`). The loader gives this error with
  the path of the matrix entry and only the params `expected` and `actual`
  (`packages/drives/src/seat-matrix.ts`), and the order of the matrix entries can be different
  from the order of the posts; do not use `j` as the row of `basic.posts`. When
  `seatMatrixPosts` is `null`, `j` is out of range, or no post has the code: `null`. Each other
  path gives `null`: the general list. The field ID is the name of the field (`names-nameEn`,
  `post-<i>-total`), in the way of `MasterChangeForm`.
- `checkErrorText`: 1 sentence of `DRAFT_TEXT.checkErrors` for each known code, with the numbers of
  `params`. An unknown code gives the fixed sentence of `DRAFT_TEXT.checkErrors.other`. A text is
  never only a path or a code. An error of the general list ends with "A technical person must
  correct this."
- `valuesPage` has the frame of `plainPage` (the same head, `<main>`, the request ID and the home
  link). It adds: a list of the errors (`label`: `text`), a table with a caption and the header
  cells "Field", "Value now" (only when 1 row has a `present` that is not `null`) and "Your value",
  and the link `back`. Each text goes through `escapeHtml`. No script and no style.
- `draftAct` follows the order of `masterAct` (`lib/master-act.server.ts`): the request ID; a path
  ID that fails `DRAFT_ID` gives a plain 404; no session cookie gives 303 to `endedPath(page)`;
  the form; an action that is not in the closed list gives 404 (`start` only with `pathId ===
null`; each other action only with an ID); `draftTokenOk`, else a plain 403; a text with U+0000,
  a hidden `revision` that fails `/^[1-9][0-9]{0,8}$/`, or a posts form that `postRowsOf` refuses
  gives a plain 400; `draftFormErrors`; then 1 `actDraft` call.
  - **A form error (P17):** no `actDraft` call. The answer is status 422 with `valuesPage`: the
    title `DRAFT_TEXT.formRefusedTitle`, the errors (`fieldLabel(field)` and the sentence of
    `DRAFT_TEXT.formErrors[error]`), the rows of `typedRows(action, fields, null)` (each typed
    value of the form, `present: null`), and the link back to
    `/drives/config-drafts/<id>#<action>`. It reads no draft.
  - The posts form: the hidden `rows` (0 to 60), the fields
    `post-<i>-from|code|nameEn|nameBn|total` read by index, and `step` = `save`, `add-row` or
    `remove-<i>`. `post-<i>-from` is `''` (a new row) or the index of the row in the stored list;
    a text that fails `/^(0|[1-9][0-9]?)$/` makes the form malformed. `add-row` and `remove-<i>`
    also save the typed rows: `add-row` adds a row `{ from: null, code: '', nameEn: '', nameBn: '',
total: null }`; `remove-<i>` leaves out the row `i`. After the 303 the page shows the stored
    rows, each with `from` = its index. The body of the call has `from` as a number or `null`.
  - Outcomes of a save: 200 gives 303 to
    `/drives/config-drafts/<id>?notice=<code>&check=1#<action>`; 409 `config_draft_changed` gives
    status 409 with `valuesPage` (it reads the draft 1 time with `getDraft` for the present
    values, the last writer and the time; the rows of `typedRows(action, fields, basic)`; P6); 400
    and 422 of the API give status 422 with `valuesPage` (the lead text
    `DRAFT_TEXT.saveRefused`, no error list, the typed rows with `present: null`); 409
    `config_draft_closed` gives 303 to the draft with `?notice=closed`; 401 gives 303 to
    `endedPath(page)`; 403 a plain 403; 404 a plain 404; each other answer a plain page with 500
    or 503, `DRAFT_TEXT.actionFailed` and the request ID.
  - Outcomes of the start: 201 gives 303 to `/drives/config-drafts/<id>?notice=started`; 409
    `config_draft_exists` gives 303 to the open draft with `?notice=exists` (the `draftId` of the
    body, only when it passes `DRAFT_ID`); 404 `version_not_found`, 409 `drive_exists`, 409
    `config_draft_open_limit`, 422 `config_draft_code_invalid`, 422 `test_candidates_missing` and
    429 `config_draft_day_limit` give 303 to
    `/drives/config-drafts/new?drive=<code>&version=<n>&error=<code of a closed list>`. The hidden
    `drive` and `version` go into this URL only when they pass `DRIVE_CODE_PATTERN` and
    `/^[1-9][0-9]{0,5}$/`. The typed drive code of the draft does not go into the URL.
  - Each answer has `Cache-Control: no-store`. No typed value goes into a URL or a log line.
- `draft-messages.ts` has `DRAFT_TEXT` with the shape of `MASTER_TEXT`. `messages.ts` does not
  change.

- [ ] **Step 1: Write the failing tests:**
  - `TC-R1-108-37`: `0`, `150`, `150.5`, `19.99`, `8.29`, `1000000` give 0, 15000, 15050, 1999,
    829, 100000000; `1000000.01`, `-1`, `150.505`, `1e3`, `1,500`, `১৫০` and the empty text give
    `{ ok: false }`; `rupeesToPaise(paiseToRupees(p)).paise === p` for the 6 amounts.
    `draftFormErrors('fees', ...)` with `1,500` in `fee-1-applicationFee` and `-1` in
    `fees-chargePaise` gives exactly `[{ field: 'fee-1-applicationFee', error: 'amount_invalid' },
{ field: 'fees-chargePaise', error: 'amount_invalid' }]`; `fieldLabel` gives "Fee row 2:
    application fee" and "e-Sahaj charge"; each field matches `DRAFT_FIELD`.
  - `TC-R1-108-91 (number)`: `numberOfText`: `''` and `'  '` give `null`; `0`, `-1`, `1.5`,
    `1000001` give the number; `abc`, `১০০`, `1e3`, `1,000`, `0x10` and `--1` give `{ ok: false }`.
    `draftFormErrors('posts', ...)` with `abc` in `post-1-total` gives `[{ field: 'post-1-total',
error: 'not_a_number' }]`; with `x` in `edit-window-maxEdits`: `[{ field:
'edit-window-maxEdits', error: 'not_a_number' }]`; with `-1` in `post-1-total`: `[]`.
  - `TC-R1-108-91 (route)` in `draft-act-route.test.ts`: a posts form with 3 typed rows and `abc`
    in `post-1-total`: status 422, 0 `actDraft` calls, 0 `getDraft` calls; the HTML has "Post 2:
    total", the sentence of `not_a_number`, each of the 15 typed values of the 3 rows, and the
    link to `/drives/config-drafts/<id>#posts`. The same for `x` in the number of edits and for
    `1,500` in `fee-1-applicationFee`. A good posts form for which the API gives 422
    `config_draft_invalid`: status 422, 1 `actDraft` call, the text of `DRAFT_TEXT.saveRefused`
    and each typed value. A typed value `<b>x</b>` is in the HTML as `&lt;b&gt;x&lt;/b&gt;`. No
    answer has a `Location` header, and no log line has a typed value.
  - `TC-R1-108-45`: 1 error for each path and code above goes to the ID of its field (a post by its
    row, a fee by its row ID); `rules.form.fields[3].max`, `seatMatrix`, `''` and an unknown code
    give `null` and a text that ends with the sentence of the technical person; no text is equal to
    the path or the code; the count of the results is the count of the errors.
  - `TC-R1-108-45 (matrix order)`: `basic.posts` has the codes `si`, `lsi`, `wsi` and
    `basic.seatMatrixPosts` is `['wsi', 'si', 'lsi']`: `seat_total_mismatch` at
    `seatMatrix.posts[0].vertical` goes to `post-2-total`, and at `seatMatrix.posts[1].vertical`
    to `post-0-total`. With `seatMatrixPosts: null`, with `seatMatrix.posts[7].vertical`, and with
    a matrix code that no post has: `null`.
  - `TC-R1-108-50 (unit)`: `istStoredOf(istInputOf(x)) === x` for `2024-03-01T00:00:01+05:30` and
    `2024-03-29T23:59:59+05:30`; `istStoredOf('2027-03-01T00:00')` is
    `2027-03-01T00:00:00+05:30`.
  - `TC-R1-108-49 (page)`, `TC-R1-108-56 (page)` in `status-page.test.ts`: `valuesPage` with a
    typed value, a present value, a label and a lead text `<img src=x onerror=alert(1)>` has the
    text with `&lt;` and no `<img`; the page has no `<script` and no `style`; with each `present`
    `null` the table has no header "Value now". `plainPage` still gives the same text as before
    (1 present assertion or a snapshot).
  - `TC-R1-108-49 (route)`: a names form for which the API gives 409 `config_draft_changed`:
    status 409, 1 `getDraft` call, the HTML names the last writer and
    `formatIstDateTime(updatedAt)` and has the present and the typed value of each of the 3
    fields.
  - `TC-R1-108-48 (rows)`: `postRowsOf` reads `post-<i>-from` as `null` or a number; `add-row`
    gives the typed rows and 1 new row with `from: null`; `remove-0` of 2 rows gives 1 row with
    `from: 1`; a `from` text `x`, `-1` or `1.5` gives `undefined` (a plain 400 in the route).
  - `TC-R1-108-55`: no cookie: 303 to the sign-in after an end; no token and the token of another
    draft: 403; an unknown action: 404; an ID that is not a UUID: 404; no `actDraft` call for these 5. A good POST with an API answer 500: status 500, the general text and the request ID, no
    detail of the answer. The `Location` of each 303 and each log line have no typed value. A
    start that the API refuses with 422 `config_draft_code_invalid` gives 303 to
    `/drives/config-drafts/new?drive=kp_cons_2024&version=1&error=code_invalid`, with no typed
    drive code.
  - `TC-R1-108-55 (token)` in `form-token.test.ts`: the token depends on the session, the draft and
    the action; the ID is read in lower case.
  - `TC-R1-108-55 (client)` in `draft-api.test.ts`: `actDraft` posts the JSON body with a list and
    a number to `/admin/v1/drive-drafts/<id>/basic` with the `Origin` of the browser; an ID that is
    not a UUID makes no `fetch`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/draft-view.test.ts
  test/draft-act-route.test.ts test/draft-api.test.ts test/form-token.test.ts
  test/status-page.test.ts`. Expected: FAIL, the modules do not exist.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-37, -45, -48 to -50, -55, -56, -91 (unit)`.
- [ ] **Step 4: Write** the files. The changes of `admin-api.server.ts`, of
      `form-token.server.ts` and of `status-page.ts` are 3 small commits with only the new lines
      and the body type. `status-page.ts` keeps `escapeHtml` private; `draft-view.ts` has no HTML
      and no escape function.
- [ ] **Step 5: Run** `pnpm --filter console test`. Expected: PASS (also `boundaries.test.ts` and
      `ui-boundary.test.ts`). Commit `feat(console): the draft view rules and the act routes`.

## Task 7a: The list, the start page, the access and the read only view

**Files:**

- Create: `apps/console/lib/draft-page.server.ts`
- Create: `apps/console/app/drives/config-drafts/page.tsx`, `not-found.tsx`, `new/page.tsx`,
  `[id]/page.tsx`, `[id]/other-parts/page.tsx`
- Create: `apps/console/components/drive-drafts/DraftNotice.tsx`, `ReadOnlyBasic.tsx`,
  `OtherParts.tsx`, `drive-drafts.css`
- Create: `apps/console/test/draft-pages.test.tsx`, `apps/console/e2e/admin/draft-world.ts`,
  `draft-access.spec.ts`
- Modify: `apps/console/app/drives/page.tsx` (1 link "Configuration drafts"),
  `apps/console/app/drives/[code]/versions/[version]/page.tsx` (1 link "Make a draft from this
  version" for a writer)

**Interfaces:** `readDraft = cache(async (path, id) => ({ call, loaded }))` and `readDraftCheck` in
`draft-page.server.ts`, in the pattern of `readVersion` of `lib/drive-page.server.ts`. Each page
follows the 8 page steps of the master data pages: the path check by `DRAFT_ID` and `notFound()`
with no API call, `pageCall`, the cached read, `metadataNotFound`, `loadedValue`, the closed lists
for the query, the title prefix "Error: ", the notice only with no form error.

- `/drives/config-drafts`: the list (`DataTable`: drive code, names, version, source, last writer,
  time) or `EmptyState`. It says how to start a draft.
- `/drives/config-drafts/new?drive=<code>&version=<n>`: `forbidden()` when `!canWriteDrafts(me)`.
  It reads the version with `getVersion`. `testCandidates.status === 'missing'`: the text "This
  version has no test candidates. You cannot copy it." and no form (TC-R1-108-14). Else 1 form:
  the drive code of the draft (default: the source code), POST to `/drives/config-drafts/act`. The
  query value `error` is read against a closed list (`code_invalid`, `drive_exists`,
  `version_not_found`, `test_candidates_missing`, `open_limit`, `day_limit`); each has 1 sentence
  of `DRAFT_TEXT` beside the drive code field.
- `/drives/config-drafts/[id]` in this task: the header (the drive code as text, the version, the
  source, the last writer and `formatIstDateTime(updatedAt)`), `DraftNotice`, and `ReadOnlyBasic`
  (`ReviewList`, no input, no button) for each reader. Task 7b replaces `ReadOnlyBasic` with the
  forms for a writer of an open draft.
  - A link to the read only view, with the text: "A technical person must change the rules, the
    form fields, the documents and the declarations until the full editor (R1-30) is built."
- `/drives/config-drafts/[id]/other-parts`: `OtherParts` shows the age bands, the eligibility
  rules, the sections and fields, the documents and the declarations in `DataTable`s with captions
  and `LangText` for the Bengali text, and the seat matrix with the present `SeatMatrixTable`. No
  input, select, textarea, button or form in the main part.

- [ ] **Step 1: Write the failing tests.** `draft-world.ts` follows `master-world.ts`:
      `draftWorld()` calls `drivesWorld()`, removes the rows of the 3 draft tables with `guardOff`
      in its `reset()`, and has `startDraft(name, source, code)` through the API.
  - `TC-R1-108-14 (page)` in `draft-pages.test.tsx` (`renderToStaticMarkup` with mocked reads):
    the text of the missing test candidates and no form; the start page with `error=day_limit`
    shows the sentence of the limit beside the drive code field, and an `error` that is not in
    the list shows no error.
  - `TC-R1-108-51` (e2e, DS1, in `draft-access.spec.ts`): each part and its Bengali text are
    visible; the main part has 0 `input, select, textarea, button, form`; the sentence of the
    technical person and R1-30 is visible.
  - `TC-R1-108-54` (e2e): PA1 sees the list and the draft with no input, no save and no start
    button, and gets "no access" for the start page; PU1 gets "no access" for the 3 URLs; a browser
    with no login gets the login page.
  - `TC-R1-108-47 (start)` (e2e): SA1 opens a version, selects "Make a draft from this version",
    types `kp_cons_2027` and sends: the draft page opens with the notice, the drive code as text
    and the name of SA1 as the last writer; the list shows the draft.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/draft-pages.test.tsx`, then
      `pnpm turbo run build --filter=console` and `draft-access.spec.ts` with the Playwright
      command. Expected: FAIL (no page module; 404 for the pages).
- [ ] **Step 3: Commit** `test(red): TC-R1-108-14, -47, -51, -54 (pages)`.
- [ ] **Step 4: Write** the pages and the components with the present parts of `@prb/ui`. The CSS
      file has no `.rb-` selector and no token definition. No `style=` attribute (CSP).
- [ ] **Step 5: Build and run** the unit file, the spec file and the present specs
      `drives-read.spec.ts`, `drives-actions.spec.ts`, `drives-a11y.spec.ts` and
      `seat-matrix.spec.ts` (the 2 new links can break an exact assertion; correct only the
      expected lists). Expected: PASS. Commit `feat(console): the list, the start and the read
  only view of the configuration drafts`. Push.

## Task 7b: The forms, the conflict and the check result

**Files:**

- Modify: `apps/console/app/drives/config-drafts/[id]/page.tsx`,
  `apps/console/components/drive-drafts/drive-drafts.css`, `apps/console/test/draft-pages.test.tsx`
- Create: `apps/console/components/drive-drafts/DraftForm.tsx`, `DateTimeField.tsx`,
  `PostRows.tsx`, `FeeAmounts.tsx`, `CheckResult.tsx`
- Create: `apps/console/e2e/admin/draft-flow.spec.ts`, `draft-forms.spec.ts`

**Interfaces:** the functions of Task 6 and `readDraft`, `readDraftCheck` of Task 7a.

- `/drives/config-drafts/[id]`: for a writer and an open draft, 5 sections with 1 `DraftForm` each
  (own action, token and hidden `revision`): names and advertisement number; dates (2
  `DateTimeField`: `<input type="datetime-local" step="1">` with a visible label that ends with
  "(IST)", and `DateOfBirth` with `autoComplete="off"` for the age reference date); edit window
  (the 2 times, the number of edits, a "no edit window" choice); posts (`PostRows`: 1 `fieldset`
  for each post with visible labels, never a table of inputs; a hidden `post-<i>-from` with the
  index of the stored row; "Save" is the first submit button in the DOM; "Add a post"; "Remove
  post <n>"); fees (`FeeAmounts`: the e-Sahaj switch and charge, and for each fee row its ID as
  text and 2 amounts in rupees). The ID of each input is the name of its field (`post-1-total`,
  `fee-0-applicationFee`), so the link of an error goes to it. For each other reader:
  `ReadOnlyBasic` (Task 7a).
  - The total of a post and the number of edits are `<input type="text" inputmode="numeric">`,
    not `type="number"`: the browser must send the typed text, so `numberOfText` decides (P17).
  - The warnings of the answer as `Notice` with the tone `warning`. A draft with `version > 1`
    also shows: the corrigendum steps of design §8.4, and "The system cannot yet apply a
    corrigendum to the applications (R1-54)."
  - A link "Check the draft" to `?check=1#check`. With `check=1` the page also reads the check and
    shows `CheckResult`: the status, the 4 numbers, the text of P9 when the status is `failed`,
    the warnings, the errors beside their fields (`fieldOfError`, with `ErrorSummary` first) and
    the general list. The result names its revision.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-108-41 (page)`, `TC-R1-108-44 (page)`, `TC-R1-108-53 (page)` in
    `draft-pages.test.tsx`: the text of P9 for a `failed` check; a page with no `check=1` shows no
    status, and the shown result names the revision of the check answer; the corrigendum text only
    for `version > 1`. `TC-R1-108-36 (page)`: a check answer with `seat_total_mismatch` at
    `seatMatrix.posts[0].vertical` and `seatMatrixPosts` `['lsi', 'si']` shows the error at the
    total of the post `lsi`.
  - `TC-R1-108-47` (e2e, `draft-flow.spec.ts`): SA1 opens a version, starts `kp_cons_2027`,
    changes the English name, the closing time and the fee of `fee_full`, saves each part: after
    each save the notice, the last writer and the time are visible and the inputs have the saved
    values; the check section shows the count of failed test candidates.
  - `TC-R1-108-48` (e2e, `javaScriptEnabled: false`, `draft-forms.spec.ts`): add 2 posts (2 times
    "Add a post" with no typed code, so 2 rows with an empty code are stored), type the codes, the
    names and `-1` in the total of the second, save: the save gives the notice (not a refusal),
    and the 2 rows have the typed values. Check, then remove the first: no typed value is lost at
    "Add a post" and "Remove"; the error is beside the total of the second post and has a link in
    the error list; the second post stays.
  - `TC-R1-108-91` (e2e, `javaScriptEnabled: false`): type `abc` in the total of the second post
    and save: status 422, the page names "Post 2: total" and shows each typed value; the link
    goes back to the form; the stored posts did not change.
  - `TC-R1-108-49` (e2e): SA2 saves the names; SA1 changes the names and saves: status 409; the
    page names SA2 and the time, shows the present and the typed values; the stored names are those
    of SA2.
  - `TC-R1-108-50` (e2e, `timezoneId: 'America/New_York'`): the inputs have
    `2024-03-01T00:00:01` and `2024-03-29T23:59:59` and labels with "IST"; a save with no change
    keeps the stored values and the content hash of the check.
  - `TC-R1-108-52` (e2e): D1 with 2027 dates shows the warnings of the fixed years and of the edit
    window with no field; a draft with 2024 dates shows the warning of the closing time in the
    past; a save still passes.
  - `TC-R1-108-53` (e2e): D2 shows the drive code as text, the corrigendum steps and the R1-54
    sentence; D1 does not show this sentence.
  - `TC-R1-108-56` (e2e): a draft with the English name `<img src=x onerror=alert(1)>` and a post
    name `<b>x</b>` (saved through the API): the list, the draft and the check show the same
    characters; no dialog opens; the page has no `img[src="x"]` and no `b` with the text `x`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/draft-pages.test.tsx`, then
      `pnpm turbo run build --filter=console` and the 2 spec files with the Playwright command.
      Expected: FAIL (the draft page has no form and no check result).
- [ ] **Step 3: Commit** `test(red): TC-R1-108-36, -41, -44, -47 to -50, -52, -53, -56, -91
  (pages)`.
- [ ] **Step 4: Write** the components and the changes of the draft page with the present parts of
      `@prb/ui`. No `style=` attribute (CSP).
- [ ] **Step 5: Build and run** the unit file, the 2 spec files and `draft-access.spec.ts`.
      Expected: PASS. Commit `feat(console): the forms and the check result of a configuration
  draft`. Push.

## Task 8: Accessibility, screenshots and documents

**Files:**

- Create: `apps/console/e2e/admin/draft-a11y.spec.ts`, `draft-shots.spec.ts`,
  `docs/ux/screens/r1-108/README.md`, `packages/repo-tests/src/draft-docs.test.ts`
- Modify (separate commit): `README.md`

- [ ] **Step 1: Write the failing tests:**
  - `TC-R1-108-57` in `draft-a11y.spec.ts` (the pattern of `master-a11y.spec.ts`): the editor of D1
    with 3 posts and 2 errors, the empty list and the read only view, in Light and Dark at 1366 and
    375 px: `expectNoAxeViolations`; `structureProblems` is empty (a visible label for each input);
    each error is linked to its input and the error list has the focus after the check;
    `findReflowProblems` is empty at 375 px; with the keyboard, Enter in a field of the posts form
    saves and the count of posts stays. The 2 plain pages of `valuesPage` (a conflict and a
    refused save) also pass `expectNoAxeViolations` and have a `caption` and header cells for the
    table.
  - `TC-R1-108-57 (docs)` in `draft-docs.test.ts`: the README has a section that names
    `/drives/config-drafts`, the 3 tables, that only `prb_admin` has rights on them, that the
    database writes the writer rows, the 2 start limits, that pull request 1 records nothing, and
    the migration order note for 0035, 0036 and 0037.
- [ ] **Step 2: Run** the spec and `pnpm --filter @prb/repo-tests exec vitest run
  src/draft-docs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-57`.
- [ ] **Step 4: Repair** each finding in the components of Tasks 7a and 7b. Write the README
      section (1 small commit). Write `draft-shots.spec.ts` as a copy of `master-shots.spec.ts`
      (`OUT` is `docs/ux/screens/r1-108/`; it runs only with `R1_108_SCREENS=1`): the list, the
      start page, the editor, the editor with errors, the check, the conflict page, the page of a
      refused save and the read only view, in Light and Dark at 1366 and 375 px. The README of the
      screens says that the 2 plain pages have no theme, so their Light and Dark pictures are
      equal.
- [ ] **Step 5: Run** the spec, the docs test and `pnpm lint && pnpm typecheck && pnpm
  format:check`. Expected: PASS. Run the screenshots:
      `R1_108_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter console
  test:e2e --project=admin e2e/admin/draft-shots.spec.ts`. Commit `feat(console): the draft
  pages pass WCAG 2.1 AA` and `docs: the configuration drafts`.

## Task 9: Discard a draft (TC-R1-108-58 and -59; an addition to the scope, owner question Q6)

The 2 test cases are in the test-case file. If the lead refuses the discard, do not build this
task (see "Notes for the lead agent").

**Files:**

- Modify: `packages/drive-config/src/draft/store.ts`, `draft-entry.ts`,
  `apps/api/src/drive-draft/*`, `apps/api/test/staff-routes.test.ts`,
  `apps/console/lib/draft-view.ts`, `draft-act.server.ts`, `admin-api.server.ts`
- Create: `apps/console/app/drives/config-drafts/[id]/discard/page.tsx`,
  `apps/api/test/drive-draft-discard.test.ts`, `apps/console/e2e/admin/draft-discard.spec.ts`

**Interfaces:**

```ts
export function discardDraft(
  trx: Trx,
  input: { id: string; revision: number; actorId: string },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>>;
// POST admin/v1/drive-drafts/:id/discard  body { revision: number; reason: string }  -> 200 DraftBody
```

`discardDraft`: the row lock, the checks of `saveDraft`, then `update ... set state = 'discarded',
revision = revision + 1, updated_by = $, updated_at = now() where id = $ and revision = $ and state =
'open'`. The service uses `checkReason` of `../duplicate/reason.js` (`reason_required`,
`reason_too_long`, 1000 code points) and `reasonRequired: true`; the event
`drive_config_draft.discarded` has `oldValue` `{ state: 'open', revision }` and `newValue`
`{ state: 'discarded', revision }`. The confirm page is a page of its own (the pattern of
`master-data/[list]/[code]/active/page.tsx`), with the reason as a textarea; `forbidden()` when
`!canWriteDrafts(me)`. The reason is the 1 form value of this action: an empty reason gives 303 to
the discard page with `?error=reason_required` (a closed list; the reason never goes into a URL).
A discarded draft is not in the list; its URL shows it as read only with the state, the person and
the time.

- [ ] **Step 1: Write the failing tests** with the assertions of the 2 test cases.
  - `TC-R1-108-58` in `drive-draft-discard.test.ts`: PA1 and PU1 get 403, VO1 401, no write; no
    reason and a reason of spaces give 422 `reason_required`; 1001 code points give 422
    `reason_too_long`; revision 9 gives 409 `config_draft_changed`; no write for these. A good
    discard by SA2 gives 200, the state `discarded`, revision 2; 1 `audit_change` row of
    `drive_config_draft` (update, `actor_id` SA2) and 1 `audit_event`
    `drive_config_draft.discarded` with the reason, `old_value` `{ state: 'open', revision: 1 }`,
    `new_value` `{ state: 'discarded', revision: 2 }` and `expectActor(row, SA2, IPA, res)`; the
    count of the rows of the 3 draft tables does not fall. A save and a second discard give 409
    `config_draft_closed`, no write. `GET` of the list has no D1; `GET` of D1 gives 200 with the
    state `discarded`. A new start with `kp_cons_2027` gives 201 with another ID. With
    `withBlockedAudit(w, 'drive_config_draft.discarded', ...)`: 500, and D1 is `open` with
    revision 1. The POST with no `Origin` gives 403.
  - `TC-R1-108-59` in `draft-discard.spec.ts` (`javaScriptEnabled: false`): PA1 sees no link
    "Discard this draft" and gets "no access" for the discard page. SA1 sends the form with no
    reason: the error is at the reason field, with a link in the error list, and the draft is
    open. With the reason: the list shows the notice and no D1; the URL of D1 shows the state
    "discarded", the name of SA1 and the time, with no input; the URL of each step has no part of
    the reason; `expectNoAxeViolations` on the discard page.
- [ ] **Step 2: Run** the 2 files. Expected: FAIL, 404 for the route.
- [ ] **Step 3: Commit** `test(red): TC-R1-108-58, -59`.
- [ ] **Step 4: Write** the function, the route, the action `discard` and the page.
- [ ] **Step 5: Run** `pnpm --filter api test`, `pnpm --filter console test` and the spec. Expected:
      PASS. Commit `feat: discard a configuration draft`.

After Task 9: the item gate (`.claude/workflows/item-gate.js`), then the draft pull request with
the screenshots, the list "Edits to the test cases", the note about the discard, the note about
the plain pages and the owner questions.

---

# Pull request 2 (outline)

Do not build this before the word of the lead. The security review of the next section was done
on 2026-12-24; the section has its results. Branch: `item/R1-108-b-record`. Migration
`0038_drive_config_record`.

- **Task B1. Migration 0038 and the login.** The request table; the new draft states; **the index
  `drive_config_draft_one_open_key` is dropped and made again with `where state in ('open',
'sent')`** in the same migration; the 2 guard triggers; the trigger of the requester (§3); the
  writer trigger for an update of the test set; the rights of `prb_recorder` (with `insert` and no
  `select` on `audit_event`); the `update` right of `prb_admin` on
  `drive_config_draft_test_set (candidates)` and on `drive_config_draft (version)`.
  `bootstrapRoles` gets the login. A test pins the exact rights list of `prb_recorder`, as
  `admin-login.test.ts` does. TC-R1-108-81, -94, -95, -97.
- **Task B2. The seat matrix part** (`part: 'seatMatrix'` of the save; the kinds with the English
  and Bengali names; the page `/drives/config-drafts/<id>/seat-matrix` with 1 table for each post,
  folded as `<details>` above 5 posts; the menu key `seats` and `/seat-matrix`). This task needs a
  path-level body limit for 1 route. TC-R1-108-60 to -65, -88.
- **Task B3. The changed results.** The list with the old and the new result from
  `mismatches` of `runDrive`; the accept with a reason writes only the compared keys that changed
  into the candidate text; a gap or a loader error cannot be accepted. The person who accepts gets
  a writer row from the trigger of 0038. TC-R1-108-66 to -71.
- **Task B4. The send.** `POST .../send` (the check again, the version check, the request row, the
  draft state `sent`), the cancel of a waiting request, and "bring the draft to the next
  version". `startDraft` uses the predicate `state in ('open', 'sent')` in `on conflict` and in
  the read of the present draft. TC-R1-108-72, -76, -79, -94.
- **Task B5. `record.ts`.** A mode for a login that is not the owner; no change for the command.
  In this mode: no call of `backfillTestSet`; an existing version is `recorded` only when the
  content hash and the SHA-256 of the stored candidates and open points are equal to the request,
  else `version_conflict`; the request ID goes into the audit context of `recordVersion`.
  TC-R1-108-74, -75, -78, -79, -83, -93 (the tests of `record-*.test.ts` stay green).
- **Task B6. The app `apps/recorder`**, its boundary test, its Dockerfile, the CI matrix (20
  checks; the README sentence and `ci-workflow.test.ts`). The claim with `attempts`, the fence, the
  worker thread with a time limit and a memory limit, the comparison with the source version
  (`changedOutsideEditor`, a pure function of `packages/drive-config/src/draft/tree.ts` that
  `applyBasicChange` tests also use), the requester check and the reserved drive codes.
  TC-R1-108-73 to -78, -80, -81, -92, -95, -96, -97.
- **Task B7. No creator in pull request 2.** With owner answer Q4 (a) an operator runs
  `create-drive`, and the page shows the command and the state. A creator (Q4 (b)) is a later item
  with the conditions of §6.
- **Task B8. The preparer rule** (only with owner answer Q1 (a)): `decisionContext` reads the
  writers. `approveVersion` and `refuseVersion` then read `drive_config_draft_writer` and the
  request table, on which only `prb_admin` has a right. The present tests of the publish store
  (`packages/drive-config/test/publish.test.ts` opens `world.appUrl`, the login `prb_app`) change
  to a connection of the login `prb_admin`, as the admin group of the API uses it. `prb_app` gets
  no right on the draft tables or on the request table. TC-R1-108-82, -83.
- **Task B9. The result on the page, the download of the 3 files, the README and the runbook, the
  end-to-end test.** TC-R1-108-84 to -87, -89.
- **Task B10. The alert** (only with owner answer Q8 (a)): the worker sends 1 notice to each
  active super admin for each recorded version and each publish.

## Record process: design and rights

This section was checked by the security reviewer on 2026-12-24. Its findings 1 to 11 are applied
here. Nothing of it is built in pull request 1.

### 1. The problem

`recordPrepared` runs only with a login that is a member of `prb_owner`
(`pg_has_role(session_user, 'prb_owner', 'MEMBER')`), and version 1 of a new drive calls
`createDriveDatabase`, which needs `CREATEDB` and the owner role. The owner role owns each table:
it can disable the insert-only triggers and the audit triggers. A new login with these 2 rights is
the migration login with another name. So this design splits the work:

- **The record of a version** needs no owner right. It gets a login with only table rights.
- **The database of a new drive** needs the owner right. In pull request 2 an operator makes it
  (owner question Q4 (a)). No process that runs all the time has the owner right.

### 2. The parts

- **The admin group of the API** (login `prb_admin`, reachable through the WAF). It writes the
  request. It has no secret of the process and never gets the migration login.
- **The recorder**, a new app `apps/recorder`. Login `prb_recorder`. It reads the request, checks
  all again and records the version. It never makes a database.
- **No creator in pull request 2.** §6 gives the conditions for a creator as a later item.
- The recorder has no HTTP server and no listening port. It is not a part of `apps/api` or of
  `apps/worker` (their boundary tests forbid the record code, and the worker has Chromium, S3, SMS
  and a Redis that the candidate group shares).

### 3. The hand-over: 1 table, no queue in Redis

A row in PostgreSQL keeps the trust in the rights and in the audit log. A Redis job does not prove
who asked.

`drive_config_record_request` (0038):

- `id uuid` (primary key), `draft_id uuid` (foreign key), `drive_code`, `version`,
  `draft_revision integer`, `content_hash text` (64 hex: the hash that the check of the send gave),
  `candidates_hash text` and `open_points_hash text null` (SHA-256 of the 2 stored texts),
  `requested_by uuid` (foreign key to `staff_account`), `requested_at`, `reason text` (1 to 1000
  code points, no control character).
- `state text`: `queued`, `running`, `recorded`, `refused`, `failed`, `cancelled`.
  `attempts integer` (default 0), `next_attempt_at`, `claimed_at`, `finished_at`.
- `result_code text null` with a check for a closed list. `expected_version integer null` (for
  `version_gap`). **No free text and no detail column.**
- A partial unique index on `(draft_id)` for the states that are not an end state: 1 live request
  for each draft.

The draft gets the states `sent` and `recorded` (0038 replaces the state check of 0037). **0038
also drops the index `drive_config_draft_one_open_key` and makes it again with `where state in
('open', 'sent')`.** Else a second draft of the same drive code can start while the first is
`sent`, and the step `sent -> open` of the first then fails with 23505 in each transaction that
ends its request. `startDraft` uses the same predicate in `on conflict` and in the read of the
present draft.

**State machine of the request**

- `queued -> running` and `running -> running` (a stale claim): the recorder, in 1 `update` that
  also sets `attempts = attempts + 1` and `claimed_at = now()`, for the row of `select ... where
(state = 'queued' and next_attempt_at <= now()) or (state = 'running' and claimed_at < now() -
interval '10 minutes') order by next_attempt_at, id for update skip locked limit 1`. This
  transaction commits before a text is parsed. So a run that kills the process is counted.
- **The fence.** The claimed `attempts` value is the fence. Each later update of the request by
  this run has `where id = $ and state = 'running' and attempts = $`. An update that changes 0
  rows means that a new run has the request: the old run stops and writes no result and no draft
  state.
- `attempts` above 5 at the claim: `running -> failed` with `too_many_attempts`, with no check.
- `running -> recorded` (the version is recorded, or the same version exists with the same content
  hash and the same test set; §8).
- `running -> refused` (a refusal that a new try cannot change: a failed check, `check_timeout`,
  `not_editable_changed`, `requester_not_allowed`, `drive_code_reserved`, `version_conflict`,
  `version_gap`, `content_changed`, `drive_not_found`, `drive_not_ready`).
- `running -> queued` (a fault that can end: no connection, `busy`, an unexpected error; a later
  `next_attempt_at`. The count is already made at the claim).
- `queued -> cancelled` (the admin group, for a super admin).
- There is no state `needs_database` and no state `creating_database` (Q4 (a)).

**State machine of the draft:** `open -> sent` (the admin group, in the transaction that inserts the
request); `sent -> recorded` (recorder); `sent -> open` (recorder after `refused` or `failed`; the
admin group with the cancel); `open -> discarded` (the admin group).

**Who can write what** (column rights, and guard triggers that read `session_user` and the old
and the new state; the triggers use no dynamic SQL):

- `prb_admin`: `select`; `insert` of the request columns (not `state`, `attempts`, the times of the
  process, the result); `update (state)` only `queued -> cancelled`. On the draft: the rights of
  0037, and the trigger permits only `open -> sent`, `open -> discarded` and `sent -> open` (the
  last only when the live request is `cancelled` in the same transaction). When the draft is not
  `open`, the trigger refuses a change of `config`, `version` and `revision`, and an update of the
  test set. So a bug of the API cannot change a sent draft (TC-R1-108-76).
- **The requester trigger.** A `before insert` trigger on the request table refuses the row with
  42501 unless `requested_by::text = current_setting('prb.actor_id')` and
  `current_setting('prb.actor_role') = 'super_admin'` (TC-R1-108-95).
- **The writer trigger of the test set.** 0038 adds the trigger of P19 to an update of
  `drive_config_draft_test_set`: the person of the audit context gets a writer row of the draft.
  So a person who only accepts changed results is a writer (Q1).
- `prb_recorder`: `select` on the request, the 3 draft tables, `drive_database`, `district`,
  `subdivision` (the 2 tables of `listAreaMasters`), the table of the versions and the table of the
  test sets; `select (id, role, status)` on `staff_account` and on no other column; `insert` on the
  table of the versions and on the table of the test sets (both are insert-only by trigger);
  **`grant insert on audit_event to prb_recorder`, with no `select`** (the grant of 0002 to
  `prb_app` is `select, insert`; do not copy it: `insertEvent` of `@prb/audit` has no
  `returning`); `update (state, attempts, next_attempt_at, claimed_at, finished_at, result_code,
expected_version)` on the request; `update (state)` on the draft, only `sent -> recorded` and
  `sent -> open`.
- `prb_recorder` has **no** right on: the other columns of the staff tables, the candidate tables,
  the publish tables, `audit_change`, a read of `audit_event`, `notification_log`, the master
  tables for a write, any drive database (no `connect`). It is not a member of a role, has no
  `CREATEDB`, and has no `delete` or `truncate`. `prb_app`, `prb_read` and `prb_otp_dir` have no
  right on the request table. A test pins the exact rights list of `prb_recorder` and shows that a
  `select` on `audit_event` and on `audit_change` gives 42501 (TC-R1-108-97).

### 4. The login `prb_recorder`

- `bootstrapRoles` makes it: `LOGIN`, no `CREATEDB`, no `CREATEROLE`, no membership (add it to the
  role list, so the bootstrap removes each membership that someone adds later), `connect` on
  `prb_central`. New password key `PRB_RECORDER_PASSWORD`. The bootstrap must run before the
  migration 0038.
- `record.ts` gets a second mode. `recordPrepared(record, { actor, reason, url, login: 'recorder',
requestId })`: step 3 checks `has_table_privilege(session_user, <table of the versions>,
'INSERT')` and that the login is **not** a member of `prb_owner` (else `not_record_login`); step
  5 never calls `createDriveDatabase`: no drive row or a `failed` row gives `drive_not_found` or
  `drive_not_ready`; step 6 follows §8 for a version that exists and never calls
  `backfillTestSet`. The default mode stays the present one, and the command does not change.
  `prb_app` and `prb_admin` still get a refusal (`record-login.test.ts`).
- `audit_change` rows of `prb_recorder` have `db_user = 'prb_recorder'` and no actor: the audit
  function reads the actor settings only for the logins of `APPLICATION_LOGINS`. This is the same
  as for the command now. **Decision of the security review: accepted, on 1 condition.** Each
  recorder transaction that changes a draft or a version also writes 1 `audit_event` with the
  request ID. So each such `audit_change` row leads to the request and its sender through the
  transaction ID. A test checks this for each end state.

### 5. What the recorder checks again

The recorder trusts no flag and no value of the API. For a claimed request it does these steps in
this order, and each failure gives a fixed code:

1. The draft has the state `sent`, the drive code, the version and the revision of the request.
2. The sizes: the configuration 1 MiB, the candidates 8 MiB, the open points 1 MiB, before a parse.
3. `sha256Hex` of the stored configuration text is `content_hash`, and the hashes of the 2 other
   texts are equal (`content_changed`, TC-R1-108-75).
4. **The requester.** The actor text is `requested_by` of the row (a UUID), the account of that ID
   has the role `super_admin` and the status `active` (read from the 3 columns of
   `staff_account`; else `requester_not_allowed`), and the reason passes the rule of
   `recordOptions`.
5. The drive code is not in the setting `RECORDER_RESERVED_DRIVE_CODES` (the codes of the drives
   that the technical team makes from files; else `drive_code_reserved`).
6. **Only editor paths are different from the source** (finding 1). The recorder reads the source
   version of the draft from the table of the versions, checks `sha256Hex` of its content against
   `source_content_hash` of the draft and against the stored `content_hash` of the version, and
   calls the pure function `changedOutsideEditor(sourceContent, config)` of
   `packages/drive-config/src/draft/tree.ts`. The paths that can be different: `driveCode`,
   `version`, `rules.version`, `names.en`, `names.bn`, `advertisementNo`, `opensAt`, `closesAt`,
   `ageReferenceDate`, `rules.age.referenceDate`, `editWindow` (present or absent; `opensAt`,
   `closesAt`, `maxEdits`; its `fields` and `categoryChanges` must be equal to the source values
   when the source has them), `posts`, `seatMatrix`, `esahaj.enabled`, `esahaj.chargePaise`, and
   in each row of `rules.fee.rows` only `applicationFee`, `processingCharge` and
   `channels.esahaj`. Each other difference gives `not_editable_changed`. The test candidates are
   compared with the test set of the source in the same way: only `driveCode`, `version` and the
   expected keys that the accept step can write can be different; a new candidate, a removed
   candidate or another input value gives `not_editable_changed`. The API tests of pull request 1
   (Review Focus 2) and the recorder use this 1 function (TC-R1-108-92).
7. `prepareRecord` with the 3 texts and the path `<driveCode>/v<version>.json`: the loader with
   `layoutCheck`, the file name rule (so the code and the version of the content are those of the
   request) and all test candidates must pass (`invalid_config`, `test_candidates_failed`). Steps
   6 and 7 and the loader call of step 3b of `recordOn` run in a `node:worker_threads` worker with
   `resourceLimits` (`maxOldGenerationSizeMb: 512`) and a time limit of 60 s. The main thread
   reads the area codes first and gives them to the worker. A time-out or a worker that ends with
   an error gives `refused` with `check_timeout`. The limit is much shorter than the 10 minutes of
   a stale claim.
8. `recordPrepared` in the recorder mode: the session lock (7265, the drive code), the drive state,
   the version is the highest + 1, the insert of the version and of the test set with 1
   `audit_event` in 1 transaction. The audit context has the request ID.
9. In 1 transaction, with the fence: the request gets `recorded`, the draft gets `recorded`, and 1
   `audit_event` `drive_config_draft.recorded` with the request ID.

The recorder needs a direct connection or a session pool: the session lock does not work through a
transaction pooler.

### 6. How version 1 makes the drive database (owner question Q4)

- **(a) An operator makes it (recommended; the plan of pull request 2).** The recorder refuses
  version 1 of a drive with no row with `drive_not_found`, and the draft is open again. The page
  says: "An operator must make the database of the drive: `pnpm --filter @prb/db cli create-drive
<code>`." Then the super admin sends the draft again, and the recorder records version 1 for the
  `ready` drive (this works with the present code; the start of a draft for such a drive is
  accepted, P5). No new process has the owner right. A new drive is not self-service.
- **(b) A creator, only as a later item and only with all these conditions** (security review,
  findings 6, 8 and 9). The migration login is a member of `prb_owner`, which owns each table of
  each database; it must not be in a container that runs all the time.
  - A job that starts on demand and then ends.
  - An own image with only `@prb/db`: no loader and no record code, with a boundary test.
  - An own login (for example `prb_creator` with `CREATEDB` and `prb_owner`), separate from
    `prb_migrator`, so `db_user` shows it and it can be stopped alone. `audit_require_context`
    accepts a login other than `prb_migrator` when a reason and an actor ID are set; `releaseClaim`
    then sets the actor ID of the request. No change of the audit function is necessary.
  - A day limit that is counted in the database, in the transaction of the claim and below an
    advisory lock (not a count in memory, which a restart clears), and the reserved drive codes.
  - An exit for each waiting state: a super admin can cancel a request that waits for a database,
    and the recorder sets a creation that is older than a fixed time to `failed` with
    `drive_stuck_creating`.
- **(c) One process with the migration login does all.** Refused: a process that parses up to
  10 MiB of text from staff then has the owner right in each database.

### 7. The audit actor

- The send: `drive_config_draft.sent` by the admin group, in the transaction of the request insert,
  with the person, the role, the IP address, the device, the reason, and `newValue` `{ requestId,
driveCode, version, revision, contentHash }`.
- The record: `drive_config.recorded` by `recordVersion`: `actorRole: 'system'` (the IP address is
  `null`, which the audit rules permit only for `system`), `actorId` = `requested_by`, the reason
  of the sender, and, only in the recorder mode, the request ID as `requestId` of the audit
  context. So the immutable event leads to the send, its IP address and its device. The recorder
  also writes `drive_config_draft.recorded` or `drive_config_draft.record_refused` with the request
  ID and the result code.
- The database checks at the insert that `requested_by` is the person of the audit context and
  that the role is `super_admin` (§3). The recorder checks that the account is an active super
  admin (§5 step 4).
- The recorder cannot prove that the named person sent the request: the API stays the only witness
  of the person, because the same login sets the audit context. See T1.

### 8. Replay, races and failures

- **A request 2 times:** the unique index gives 1 live request for each draft; a second send gives 409. A `recorded` draft cannot be sent.
- **A second draft during `sent`:** the index covers `open` and `sent`; the start gives 409
  `config_draft_exists` (TC-R1-108-94).
- **2 recorders:** `skip locked` gives a row to 1 of them; the fence stops an old run; the session
  lock 7265 runs 2 records of 1 drive one after the other.
- **The version exists already** (the recorder mode): the result is `recorded` with no second
  version and no second event only when the stored `content_hash` is equal AND the SHA-256 of the
  stored `candidates` and `open_points` of the test set are equal to `candidates_hash` and
  `open_points_hash` of the request (TC-R1-108-77, -78). Each other case gives `version_conflict`:
  another content hash, another test set, or **no test set row**. The recorder never adds a test
  set to a version that exists; the backfill stays for the command only (TC-R1-108-93).
- **A save after the send:** the save statement has `state = 'open'`, and the trigger refuses it
  (TC-R1-108-76).
- **The command records the same version first:** `version_conflict` -> `refused`, the draft is
  `open` again, and the super admin brings it to the next version (TC-R1-108-79).
- **The recorder stops in `running`:** the row is claimed again after 10 minutes, and the claim
  counts the try. After 5 tries the request is `failed`, and the draft is `open` again. A request
  that fails does not block the other requests: the order is `next_attempt_at`, and a failed try
  gets a later time (TC-R1-108-96).
- **The check does not end:** the worker thread is stopped after 60 s; `refused` with
  `check_timeout`.
- **No drive database for version 1:** `drive_not_found` -> `refused`; the page names the command
  for the operator (TC-R1-108-73).
- **The database refuses the login, or a time-out:** a new try with a wait; after 5 tries `failed`.
  The page shows a fixed text for the code and the request ID (TC-R1-108-80).

### 9. Logs, network and secrets

- **Logs:** pino, with the event, the request ID, the draft ID, the drive code, the version, the
  result code and a SQLSTATE of 5 characters at most. Never the configuration, the candidates, the
  reason, a URL or `detail` of a `RecordResult`. `collectSecrets` knows the new settings.
- **Network:** no listening port (a test opens the app and checks that the process has no server
  handle). Outbound only to PostgreSQL, database `prb_central`. No Redis, no object storage, no
  SMS, no e-mail. Private network only (design §16.1).
- **Secrets:** `RECORDER_DATABASE_URL` only in the recorder container, from the secret manager.
  The recorder refuses to start when `MIGRATION_DATABASE_URL` is set or when its login is a member
  of `prb_owner`. A new boundary test: no file of `apps/recorder` names the migration setting or
  `createDriveDatabase`; no file of `apps/api`, `apps/worker` or `apps/otp` names
  `RECORDER_DATABASE_URL`; `.env.example`, the README and `env-example.test.ts` get the new
  settings (`RECORDER_DATABASE_URL`, `RECORDER_RESERVED_DRIVE_CODES`).

### 10. Threats and answers

- **T1. The admin API or its login is taken over.** Today `prb_admin` has `insert` and `update` on
  `drive_config_publish` (through `prb_app`), so a taken-over API can already forge the 2 persons
  of a publish. But it can publish only a version that the migration login recorded. **The
  recorder makes this worse:** the attacker can then also choose a part of the content. The test
  candidates are no barrier, because the attacker writes the expected results too. Answers: (1)
  step 6 of §5: the recorder accepts a difference from a recorded source version only in the paths
  of the editor, so the rules, the form fields, the documents and the declarations cannot be
  chosen. (2) The requester checks of §3 and §5. (3) Each row is in the hash-chained audit log
  with `db_user`. **Remaining risk, for the owner:** a taken-over API can still choose the names,
  the dates, the posts, the seats and the fee amounts of a new version and publish them. Proposal
  (owner question Q8): the worker sends an alert to all active super admins on each record and
  each publish, so a forged version is seen by persons. Also: the send needs a second factor of
  the last 300 s (`requireRecentFactor`, Q7), which stops a stolen session cookie, not a
  taken-over API.
- **T2. A configuration that attacks the parser.** The sizes are checked before the parse; the
  loader has a depth limit of 64 and never throws; the check runs in a worker thread with a time
  limit and a memory limit; the try is counted before the parse; the recorder has only table
  rights.
- **T3. A process with the owner right is taken over.** There is no such process in pull request 2
  (Q4 (a)). The conditions for a later creator are in §6 (b).
- **T4. A request is used again or changed.** The API cannot update a content column of a request
  (no right). The recorder compares 3 hashes and the revision, and the fence stops an old run.
- **T5. A person approves the own work.** With Q1 (a): `approveVersion` and `refuseVersion` refuse
  an actor who is in `drive_config_draft_writer` of the draft of a `recorded` request with the
  same drive code, version and content hash, or who is its `requested_by`. The writer rows are
  written by a trigger of the database for each save, each start and each accept; no application
  login has a right to insert, change or remove one. Limit: the same login sets `prb.actor_id`, so
  this stops a fault of the API and a missing row; it does not stop a taken-over login (T1).
- **T6. A secret or a stack in a page or a log.** Closed result codes, no detail column, fixed page
  texts (TC-R1-108-80).
- **T7. Many drafts, many versions, a used-up drive code.** The 2 limits of the start (P18). No
  process makes a database. The reserved drive codes stop a version 1 for a code that the
  technical team plans for a file. Each record needs a valid configuration with passing test
  candidates.
- **T8. The process is down, or a request stops it.** A `queued` request waits. The page shows the
  wait time, and a super admin can cancel it; the draft is then `open` again. A request that kills
  the process is `failed` after 5 tries (§3), and the other requests continue.

### 11. Why the tables of 0037 fit

- The draft row has the drive code, the target version, the revision and the configuration text
  that the request pins by hash. No column changes its meaning in 0038.
- The candidate text is 1 row for each draft, so the accept step updates 1 row and the recorder
  reads the exact text that it hashes.
- The writers are rows that the database writes and that no application login can insert, change
  or remove (P19). The preparer rule uses them, with the limit of T5.
- 0038 adds: 2 states to the state check, the new index predicate (`open` and `sent`), 2 column
  grants (`version`, `candidates`), the writer trigger for the test set, the request table with
  its requester trigger, the guard triggers, and the rights of `prb_recorder`.

## Owner questions (recommendation first)

1. **Q1. A person who changed the draft approves it.** (a) Refused: each writer of the draft and
   the sender count as preparer. (b) Only the person who selects "Prepare" counts. Recommendation:
   (a). Pull request 1 stores the writers for both answers.
2. **Q2. A PRB admin in the editor.** (a) Reads a draft. (b) Also writes one, and a super admin
   sends it. Recommendation: (a). With (b), the write roles of P2 change in 1 line, and the
   preparer rule of Q1 needs a new look.
3. **Q3. The copy in git.** (a) The technical team adds the downloaded files. (b) No copy in git
   for a drive from the console (this changes design §8.3). Recommendation: (a).
4. **Q4. The database of a new drive.** (a) An operator runs `create-drive`; then the console
   records version 1. (b) A separate creator job with an own login and 1 drive code as its input,
   as a later item with the conditions of the security review. (c) One process with the migration
   login. Recommendation: **(a)** for pull request 2 (the answer of the security review). (b) only
   later and only as a job on demand. Not (c).
5. **Q5. Many changed results.** A new date changes 60 to 80 % of the test candidates. (a) 1 accept
   with 1 reason can cover many candidates; each one stays visible with its old and new result and
   is in the audit log. (b) 1 reason for each candidate. (c) The editor also moves the birth dates
   of the candidates with the reference date, so most results stay (more work; a later item).
   Recommendation: (a) now, and (c) as a later item, because after (a) a boundary candidate no
   longer tests its boundary and its note is wrong.
6. **Q6. Discard** (an addition to the scope of the brief, in pull request 1). (a) A super admin
   can discard a draft with a reason (Task 9). (b) No discard; a wrong draft blocks its drive
   code. Recommendation: (a).
7. **Q7. A second factor of the last 300 s for the send** (pull request 2). (a) Yes; design §10
   then names it. (b) No. Recommendation: (a).
8. **Q8. An alert to all super admins for each recorded version and each publish** (pull request
   2). After the record process is built, a taken-over admin API can choose the names, the dates,
   the posts, the seats and the fees of a new version and publish it with forged persons. (a) The
   worker sends the alert, so persons see each record and publish. (b) No alert; the owner accepts
   this risk. Recommendation: (a).

## Design conflicts

Pull request 1: none.

Pull request 2 has 3 points that change or sharpen the design. The lead takes them to the owner
before the build:

- **C1. Design §16, "The application database login has only the permissions it needs. It is not
  the owner."** The record of version 1 needs the owner right for the drive database. Problem: a
  console flow for a new drive needs a process with that right, or an operator. Proposal: owner
  question Q4, answer (a): an operator makes the database, and no running process has the owner
  right. The design then names the recorder in §5 and §17. A creator (answer (b)) is a later item.
- **C2. Design §8.4 point 1, "One person prepares a configuration. A second person checks and
  approves it."** The design does not say who "prepares" a configuration that many persons edited.
  Proposal: owner question Q1 (a), and 1 sentence in §8.4.
- **C3. Design §10, the list of the actions that need a second factor of the last 300 s.** The send
  is not in it. Proposal: owner question Q7 (a), and 1 line in §10.
- With answer Q3 (b), design §8.3 ("A copy goes to git") changes. With Q3 (a) there is no conflict.

## Review of the plan

The plan critic and the security design reviewer read this plan on 2026-12-24. Each finding was
compared with the code on the branch.

### Plan critic

| Finding                                                                                 | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The key `was` makes a draft with 2 equal or 2 empty post codes impossible to correct | Applied. A row is identified by `from`, its index in the stored list (P7, the bodies, Task 2 rule and tests `TC-R1-108-34 (tree, same codes)` and `-36`, Task 5 DTO, Task 6 form, Task 7b e2e). A matrix entry moves only when the old code is there 1 time. TC-R1-108-34 has the correction.                                                                                                                                                                                      |
| 2. The store does not give the source content that `draftWarnings` needs                | Applied. `readDraft` and `startDraft` give `DraftRead` (`{ draft, sourceContent }`), `saveDraft` gives `sourceContent` too; `listOpenDrafts` does not (Task 3, Task 5, test `TC-R1-108-52 (store)`).                                                                                                                                                                                                                                                                               |
| 3. `fieldOfError` cannot find the post of a `seat_total_mismatch`                       | Applied. Checked in `packages/drives/src/seat-matrix.ts`: the path is `seatMatrix.posts[j].vertical` and the params are only `expected` and `actual`. `DraftBasic.hasSeatMatrix` is replaced with `seatMatrixPosts: string[] \| null`; `fieldOfError` maps `j` to the code and then to the post row. Tests in Tasks 2, 6 and 7b. The loader does not change.                                                                                                                       |
| 4. The form errors name no row, and the typed values are lost with no script            | Applied (P17). `draftFormErrors` gives `{ field, error }[]` with a closed field pattern. A form error and a refused save answer 422 with the plain page `valuesPage` and each typed value; no redirect. The number rule is `numberOfText`. New case TC-R1-108-91. Difference from the proposal: the field name is not read from a query, because there is no redirect; only the start form (1 short field) keeps a 303 with a closed error code, and its typed drive code is lost. |
| 5. `drive_exists` also refuses a drive that has a database and no version               | Applied. Checked in `recordOn`: version 1 is accepted for a `ready` drive with no version, and a `failed` drive is made again. `startDraft` refuses only a code with a recorded version (P5, Task 3 step 4, tests in Tasks 3 and 5, TC-R1-108-12).                                                                                                                                                                                                                                 |
| 6. Task 9 has no test cases and starts before the owner answers Q6                      | Applied. TC-R1-108-58 and -59 are in the test-case file, with the route, the codes and the audit action. The discard is marked as an addition to the scope (P5, Notes for the lead, Q6), with the steps to remove it.                                                                                                                                                                                                                                                              |
| 7. The names of the persons come from 1 query for each person                           | Applied. Checked: `findStaffNames(db, ids)` is in `packages/staff/src/store.ts`. Global Constraints and Task 5 use it; a missing ID gives `''`; a test shows that `findStaffById` is not called.                                                                                                                                                                                                                                                                                   |
| 8. The conflict page is a plain page and needs a second HTML escape                     | Applied. Checked: `escapeHtml` of `status-page.ts` is not exported, and `plainPage` takes 1 text. `valuesPage` is in `status-page.ts` and uses that function. The note for the lead about the look is in P6 and in "Notes for the lead agent".                                                                                                                                                                                                                                     |
| 9. Task 7 is too large for 1 task                                                       | Applied. Task 7a (the list, the start page, the access, the read only view) and Task 7b (the forms, the conflict, the check result), each with its red and green commit and a push.                                                                                                                                                                                                                                                                                                |
| 10. `checkDraft` uses a type that no package file defines                               | Applied. `DraftCheckResult` and `DraftWarningCode` are in `types.ts`; `DraftCheckBody` of the API extends `DraftCheckResult`.                                                                                                                                                                                                                                                                                                                                                      |
| 11. PR2: the preparer rule reads a table that `prb_app` cannot read                     | Applied in Task B8. Checked: `publish.test.ts` opens `world.appUrl` (`prb_app`). The tests of the publish store change to the login `prb_admin`; `prb_app` gets no new right.                                                                                                                                                                                                                                                                                                      |

### Security design review

| Finding                                                                                                   | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. T1 is wrong: the recorder gives a compromised admin API the power to publish content of its own choice | Applied. Checked in 0012: `prb_app` (and so `prb_admin`) has `insert` and `update` on `drive_config_publish` and only `select` on the versions. §5 step 6 compares the draft and its candidates with the source version (`changedOutsideEditor`, `not_editable_changed`). T1 has the correct text and the remaining risk. The alert is owner question Q8 and Task B10. New case TC-R1-108-92.                                                                                                                                                                                                         |
| 2. The recorder can attach a test set to an old recorded version                                          | Applied. Checked in `record.ts`: `insertVersion` gives `needsTestSet` when the version exists with no test set, and `backfillTestSet` then inserts the candidates of the caller. In the recorder mode there is no backfill, and `recorded` needs the equal hashes of the stored test set (§4, §8, Task B5). New case TC-R1-108-93.                                                                                                                                                                                                                                                                    |
| 3. The unique index covers only `open`                                                                    | Applied. 0038 makes the index again for `open` and `sent`, and `startDraft` uses the same predicate (§3, §11, Tasks B1 and B4; the header of 0037 says it). New case TC-R1-108-94.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 4. The writer rows cannot be trusted: the API chooses them and can leave them out                         | Applied in pull request 1 (P19, Task 1). 0037 has the `security definer` trigger function `drive_config_draft_writer_set()` (`search_path = pg_catalog, pg_temp`, no `EXECUTE` for `public`); `prb_admin` has no insert right on the writer table; the store inserts no writer row. The check applies to each login and to each update that changes `config`, `revision` or `updated_by`, so a later recorder that changes only `state` is not refused. 0038 adds the trigger to the test set. The limit (the same login sets `prb.actor_id`) is in P19, Review Focus 8 and T5. TC-R1-108-05 changed. |
| 5. No server check that `requested_by` is an active super admin and the audit actor                       | Applied. The requester trigger, `select (id, role, status)` on `staff_account` for the recorder, `requester_not_allowed`, the request ID in the audit context of `recordVersion`, and the text that the API stays the only witness (§3, §5, §7). New case TC-R1-108-95.                                                                                                                                                                                                                                                                                                                               |
| 6. The creator of Q4 (b) keeps the migration login in a container that always runs                        | Applied. Checked in `roles.ts`: `prb_migrator` has `CREATEDB` and is a member of `prb_owner`. The recommendation of Q4 is now (a); pull request 2 has no creator (Task B7, §2, §6, T3, C1). The conditions for a later creator are in §6 (b). TC-R1-108-73 and -78 changed.                                                                                                                                                                                                                                                                                                                           |
| 7. A request that stops the process is claimed again without end                                          | Applied. `attempts` rises in the claim `update`, which commits before the parse; `failed` above 5; a worker thread with 60 s and a memory limit (`check_timeout`); the fence `attempts = $`; the order `next_attempt_at` (§3, §5 step 7, §8). New case TC-R1-108-96.                                                                                                                                                                                                                                                                                                                                  |
| 8. `needs_database` and `creating_database` have no exit                                                  | Applied. With Q4 (a) both states are removed. §6 (b) has the exits as a condition for a later creator.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 9. The day limit of the creator is not defined, and a drive code can be used up                           | Applied in part. The reserved drive codes are in the recorder (§5 step 5, `drive_code_reserved`, TC-R1-108-97). The day limit of the creator is not built, because pull request 2 has no creator; the count in the database is a condition of §6 (b).                                                                                                                                                                                                                                                                                                                                                 |
| 10. "The same grant that prb_app has" on `audit_event` also gives SELECT                                  | Applied. Checked in 0002: the grant to `prb_app` is `select, insert`. §3 names `grant insert on audit_event to prb_recorder` with no `select`, and Task B1 pins the exact rights list (TC-R1-108-97).                                                                                                                                                                                                                                                                                                                                                                                                 |
| 11. Start and discard have no limit                                                                       | Applied in pull request 1 (P18). `startDraft` takes the advisory transaction lock `(7271, 1)` and refuses with `config_draft_open_limit` (409, 20 open drafts) or `config_draft_day_limit` (429, 20 starts of the person in 24 hours, discarded drafts count). A discard needs a start before it, so the day limit also limits the discard loop. New case TC-R1-108-90, with 1 test for each limit.                                                                                                                                                                                                   |
