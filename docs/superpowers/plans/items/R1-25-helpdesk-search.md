# R1-25 Helpdesk Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A staff member with the permission `helpdesk.search` finds a candidate in the admin
console (by application number, registration number, mobile number, e-mail address, or name with
date of birth), sees the profile and the state of each application, and opens the files of R1-15
through a signed link that expires after 60 s. No route of this item changes candidate data. Each
search, each detail read and each file link writes 1 audit event.

**Architecture:** 5 parts.

- **`@prb/db` (change).** 1 new central migration `0024_summary_application_no_index.sql` (a partial
  index for the exact search by application number). No table change.
- **`@prb/accounts`, `@prb/summary`, `@prb/files` (small changes).** New read functions
  `findAccountContacts`, `findApplicationsByNo`, `readApplicationsOfCandidates`; the option
  `contentType` of `presignGet`. Only these packages have the SQL of their tables.
- **`apps/api`, admin group (new module `apps/api/src/helpdesk`).** 3 routes under
  `/admin/v1/helpdesk`. The admin group reads the Aadhaar key ring (to decrypt only) and, at the
  first use, the `FILES_S3_*` settings and the drive connections.
- **`apps/console` (new pages).** `/helpdesk` (search form and results), the `POST` route
  `/helpdesk/search`, `/helpdesk/candidates/<candidateId>` and the `GET` route
  `/helpdesk/candidates/<candidateId>/files/<driveCode>/<slot>` (answers `303` to the signed link).
  The console server calls only the admin group (`lib/admin-api.server.ts`).
- **README and `.env.example`.**

**Tech Stack:** TypeScript, Node.js 24, NestJS, Kysely, PostgreSQL 16, Redis 7, `@aws-sdk/client-s3`
(through `@prb/files`), Next.js 16.4 (App Router, `proxy.ts`), React 19, Vitest, Testcontainers,
supertest, Playwright with `expectNoAxeViolations`. No new outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §10, §11.2 item 4, §12.1, §14,
§16, §16.1 (also §6.1, §6.4, §17.1). Test cases:
`docs/superpowers/plans/items/R1-25-helpdesk-search.test-cases.md` (TC-R1-25-01 to TC-R1-25-84; this
plan adds TC-R1-25-85). The row of a test case in that file is the source of each test: its Given,
When and Then, with the changes of the section "Test-case edits" of this plan.

**Branch:** `claude/eloquent-clarke-6nebby` (L8). No task makes a branch. No rebase and no
force-push.

**Roadmap:** The lead agent changes the row R1-25 of `ROADMAP.md`. No task changes `ROADMAP.md`.

---

## Lead decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | **Roles.** Do not change `packages/staff/src/catalogue.ts`. `helpdesk.search` keeps `{ scopes: ['drive'], roles: ['super_admin', 'prb_user'] }`. A `prb_admin` gets `403`, no audit row and no menu entry. Owner Q1 stays open.                                                                                           |
| L2  | **Migrations.** No change of an existing migration. A new one is central `0024` (Task 1).                                                                                                                                                                                                                                 |
| L3  | **Profile through the view.** The API reads the profile only with `readProfileRow`, `readAddressMasters` and `buildProfileView` of `@prb/profile` and gives the `ProfileView` with no change of keys. The console shows each key of the view with a generic function (P12): a new key of R1-61 shows with no code change. |
| L4  | **Log rule.** No log line has a candidate value, a search text, a file key, a signed link or file content. The search is a `POST` with a JSON body. The audit row of a search has no search text.                                                                                                                         |
| L5  | **i18n.** The console is English only. No change of an existing i18n key. This plan adds no key to `packages/ui/i18n/*.json`: the new texts are constants in `apps/console/lib/messages.ts`.                                                                                                                              |
| L6  | Do not change `.github/workflows/ci.yml`.                                                                                                                                                                                                                                                                                 |
| L7  | **e2e.** Web-first waits; axe only through `expectNoAxeViolations`; after a page load, click again until the target opens (as TC-R1-58-43).                                                                                                                                                                               |
| L8  | **Branch.** `claude/eloquent-clarke-6nebby`.                                                                                                                                                                                                                                                                              |
| L9  | **TDD.** Each task: the `test(red)` commit with the failing tests (each name starts with the TC ID), then the code commit.                                                                                                                                                                                                |

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). The folder `apps/api/src/helpdesk`
  has no SQL and no table name. Only `packages/accounts/src` has SQL for `candidate_account`, only
  `packages/summary/src` has the text `candidate_summary`
  (`packages/repo-tests/src/summary-boundaries.test.ts`), only `packages/profile/src` has SQL for
  `candidate_profile`, and only `apps/api/src/application/file.store.ts` has SQL for
  `application_file`.
- No dynamic SQL from user input. All queries use parameters (spec §16). No `sql.raw`, `sql.lit`,
  `sql.id`, `sql.ref`, `sql.table`, `.unsafe(` or `console.log` in the new code.
- Each endpoint checks the login and the permission on the server (spec §16). Each route has
  exactly 1 access marker (R1-07 route check).
- Every data change writes to the audit log (spec §14). This item changes no candidate data; each
  read of candidate data writes 1 audit event in the central database (design §14 point 1).
- Error responses and error pages show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16). The text
  `AADHAAR_ENC_KEYS` stays only in `packages/profile/src/aadhaar/key-ring.ts` and
  `apps/api/src/config.ts` (TC-R1-12-01).
- Test data is synthetic. Each test file is made at test time (`@prb/files/test-support`); no
  candidate file is in git.

Rules of this item:

- L1 to L9.
- No task changes `packages/staff/src/catalogue.ts`, `packages/profile/src/**` or
  `apps/api/src/profile/**` (R1-61 is in build on another branch and changes the profile).
- In the console, each link to a detail page and to a file is a plain `a` element, never
  `next/link`: a prefetch would write an audit event without an action of a person.
- e2e: each test that runs axe has `test.setTimeout` longer than 30 s.

## Review Focus

The build plan Review Focus has 5 lines. No line names R1-25. So this plan copies no Review Focus
line. Line 4 ("Sk. Rahaman" and "Shaikh Rahman") is owned by R1-08; TC-R1-25-30 (Task 6) shows that
the name search uses `nameLevel` of R1-08 and finds `SHAIKH RAHMAN` for `Sk. Rahaman`.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Migration `0024` (L2).** `candidate_summary` has no index on `application_no` (only the key `(drive_code, application_id)` and the unique `(candidate_id, drive_code)`). An exact search would read each row (about 2 million rows in the 2024 season, design §15). So Task 1 adds `create index candidate_summary_application_no_idx on candidate_summary (application_no) where application_no is not null and not deleted;`. Task 1 depends on no other task. If the lead removes Task 1, remove TC-R1-25-85 and the `EXPLAIN` assertion of Task 2; no other step changes.                                                                                                                                                              |
| P2  | **Drive scope `D`.** In the audited transaction: `readDashboardDrives(trx)` of `@prb/summary` (ready drives, "C" order), filtered with `visibleDrives` of `apps/api/src/dashboard/drive-scope.ts` and `allows(role, grants, 'helpdesk.search', { kind: 'drive', driveCode })`. `D` empty: `ForbiddenException` (the transaction rolls back: no event). `allCandidates = !GRANT_ROLES.includes(role)` (a role with built-in permissions also finds a candidate with no application). For each role, the visible rows of a candidate are the `candidate_summary` rows with `deleted = false` and `drive_code` in `D`. A role of `GRANT_ROLES` sees only a candidate with 1 visible row or more; else the answer is the answer of no candidate. |
| P3  | **Application number and the scope.** `findApplicationsByNo` gives the candidate ID and the drive code of each row. The service keeps only the rows whose drive is in `D`. So a `prb_user` cannot use a number of another drive to find a candidate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| P4  | **Search body.** `NestFactory.create` gets `rawBody: true` for the admin group only (`apps/api/src/app.factory.ts`). The controller reads `req.rawBody` (`RawBodyRequest<Request>` of `@nestjs/common`): more than `HELPDESK_BODY_MAX_BYTES` (1024) bytes gives `PayloadTooLargeException` (`413 payload_too_large` of `SafeErrorFilter`). `parseSearchBody` accepts only a flat JSON object whose members are all strings, refuses a key given 2 times (it reads the member keys from the raw text), and refuses each key that is not `kind`, `value` or `dateOfBirth`. The route has no DTO class and no `@Body()`.                                                                                                                        |
| P5  | **Candidate ID in a path.** `CANDIDATE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` (the nil UUID gives `400`, TC-R1-25-22). The service uses the lower-case form in each read, in the answer and in the audit event.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P6  | **Slot in a path.** `photo`, `signature` or `document.<id>` with `<id>` matching `^[a-z][a-z0-9_]{0,63}$`: a slot. Another text that matches `^[a-z][a-z0-9_]{0,63}$` (for example `video`): `404 slot_not_found`. Each other text: `400`. The drive code must match `DRIVE_CODE_PATTERN` of `@prb/summary`, else `400`.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P7  | **File rows.** The helpdesk module reads the rows with `readCheckedFiles(db, candidateId)` of `apps/api/src/application/file.store.ts` (the owner of the table in the API; `@prb/files` has no SQL for it) through `DriveConnectionsHolder`. Each drive read has a limit of `HELPDESK_DRIVE_TIMEOUT_MS` (5000). `DriveUnavailableError`, `DriveNotReadyError`, `DriveNotFoundError` or the time limit: the detail gives `"files": null` and 1 warn line `helpdesk_drive_unavailable` (`driveCode`, `requestId`, `errorName`); the link gives `503 drive_unavailable` with `retryAfterSeconds: 30`.                                                                                                                                           |
| P8  | **File labels.** `photo` and `signature`: `PHOTO_LABEL` and `SIGNATURE_LABEL` of `@prb/application`. A document: the label of `rules.documents` of the published configuration (`readCurrentDrive(db, driveCode)` of `apps/api/src/application/drive-reader.ts`). No published configuration, or no such document in it: `"label": null`, and the console shows the document ID.                                                                                                                                                                                                                                                                                                                                                             |
| P9  | **Signed link.** `presignGet(key, { attachment: true })` for a document. `presignGet(key, { contentType: 'image/jpeg' })` for `photo` and `signature` (new option, Task 3). The link is made in the audited transaction and goes out only after the commit: with no audit row, no link.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P10 | **Aadhaar keys in the admin group (owner Q2, default).** `loadApiConfig` reads `AADHAAR_ENC_KEYS` and `AADHAAR_ENC_ACTIVE_KEY_ID` also for `API_GROUP=admin` and gives `helpdesk: { aadhaarKeys }`. `HelpdeskModule.forConfig(keys)` is added by `groupCoreModules` of `app.factory.ts` (as `StaffCoreModule`: it needs the settings). The module calls only `decryptAadhaar` (through `AadhaarReader`).                                                                                                                                                                                                                                                                                                                                     |
| P11 | **Console search without a page `POST`.** A Next.js page cannot answer a form `POST` (the repository has no Server Action). The search form is a client component (the pattern of the sign-in forms: `useFormErrors`). It sends `fetch('/helpdesk/search', { method: 'POST' })` with a JSON body. The route handler checks the session cookie and the form token, validates, calls the admin group with `post()` of `lib/admin-api.server.ts`, and answers JSON. The browser URL stays `/helpdesk`; the search text is only in a `POST` body. This changes TC-R1-25-60, -61, -63, -64 and -65 (section "Test-case edits").                                                                                                                   |
| P12 | **Generic profile render.** `profileGroups(view: unknown)` of `lib/helpdesk-view.ts` walks the view. A known key has a label of `HELPDESK_TEXT.profileLabels`; an unknown key shows its key text as the label; an object is a group; a list shows its items. No key is dropped. Each value is React text (never HTML).                                                                                                                                                                                                                                                                                                                                                                                                                       |
| P13 | **Proxy rule for write methods.** `proxy.ts`: a request to `/helpdesk` or below with a method that is not `GET` or `HEAD`, except `POST /helpdesk/search`, gets `405` with `Allow: GET, HEAD` and an empty body, before any call. A Next.js route handler with only 1 method gives `405` for the others.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P14 | **Headers.** `next.config.ts` gets a second `headers()` entry: `source: '/helpdesk/:path*'` with `Referrer-Policy: no-referrer` (the last entry wins). The file route sets `Cache-Control: no-store` and `Referrer-Policy: no-referrer` itself.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P15 | **Form token.** `helpdeskTokenOf(sessionToken)`: base64url of HMAC-SHA256 with the session token as the key over the text `helpdesk-search`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P16 | **Staff seeds.** `PU7` of the R1-26 worlds has another grant. The API world of this item (`apps/api/test/helpdesk-world.ts`) has its own seeds `PA2`, `PU1`, `PU4`, `PU6`, `PU7`. The console e2e world gets the new seed `PU6` only; no e2e test of this item uses `PU7`. `VO1` cannot sign in to the admin group (R1-07).                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P17 | **Guard tests.** TC-R1-25-01, -35, -48 and -54 pass before the code of their task (they pin a state that is true now). Say so in the `test(red)` commit message of the task.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Contract (exact values)

**Routes of the admin group.** Each answer has `Cache-Control: no-store`. A query parameter on any
route gives `400`.

| Route                                                                        | Marker                                                                         | Answer                               |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------ |
| `POST /admin/v1/helpdesk/search`                                             | `@StaffSession()`, `@HttpCode(200)`                                            | `{ "kind", "items": [...], "more" }` |
| `GET /admin/v1/helpdesk/candidates/:candidateId`                             | `@StaffSession()`                                                              | the detail                           |
| `GET /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link` | `@RequirePermission('helpdesk.search', { kind: 'drive', drive: 'driveCode' })` | `{ "slot", "url", "expiresAt" }`     |

**Search kinds** (`normalize*` gives the text or `null`):

| `kind`            | Rule                                                                                                                                                                                                            | Compare                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `application_no`  | Only ASCII. `trim()`, capital letters, then `^[A-Z]{2}[0-9]{8,10}$`.                                                                                                                                            | `findApplicationsByNo`, rows in `D`.                                                                    |
| `registration_no` | Only ASCII. `trim()`, capital letters, then `REGISTRATION_NO_PATTERN` of `@prb/accounts`.                                                                                                                       | `findAccountContacts({ by: 'registrationNo' })`.                                                        |
| `mobile`          | Remove each space and each `-`; then remove 1 leading `+91` or 1 leading `0`; then `^[6-9][0-9]{9}$`.                                                                                                           | `findAccountContacts({ by: 'mobile' })`.                                                                |
| `email`           | `trim()`, lower case; 3 to 254 code points; exactly 1 `@` with text before and after it; no space and no control character (`\p{Cc}`).                                                                          | `findAccountContacts({ by: 'email' })`, an equal compare (`%`, `_`, `*` are normal characters).         |
| `name_dob`        | `value`: NFC, `trim()`; 1 to 100 code points; 2 letters (`\p{L}`) or more; no `\p{Cc}`. `dateOfBirth`: `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` and a real date. Reasons: `required`, `too_short`, `too_long`, `invalid`. | `findAccountContacts({ by: 'dateOfBirth' })`, then `nameLevel(value, name, 'name') >= FIELD_THRESHOLD`. |

`dateOfBirth` is required with `name_dob` and refused with each other kind. Another `kind` (also
`aadhaar`, `MOBILE`): `400`. `HELPDESK_MAX_RESULTS = 20`: the items are in the order of
`registrationNo` (code unit compare, no `localeCompare`); more than 20: the first 20 and
`"more": true`.

**Item:** `{ candidateId, registrationNo, name, dateOfBirth, mobile, email, applications, lastActivityAt }`.
`maskMobile('9876543210')` is `98XXXXX210`. `maskEmail`: the first 2 code points of the local part
(1 when it has 1 or 2), then `***@` and the domain. `applications`: the number of visible rows.
`lastActivityAt`: the newest `changedAt` of them (`toISOString()`), or `null`.

**Detail:** `{ candidateId, registrationNo, registeredAt, profile, applications }`. `applications`:
the visible rows in the order of `readCandidateApplications`, each
`{ driveCode, applicationNo, applicationState, paymentState, changedAt, files }`. `files`: the
`checked` rows in the order `photo`, `signature`, then the documents by slot (code unit compare),
each `{ slot, label, contentType, sizeBytes, checkedAt }`; or `null` (P7). No object key, upload ID,
`sha256` or link.

**Errors:** `400 bad_request`, `401 unauthorized`, `403 forbidden`, `403 password_change_required`,
`404 candidate_not_found` (new code in `HttpErrorCode`), `404 drive_not_found`,
`404 slot_not_found`, `404 file_not_found`, `413 payload_too_large`, `503 drive_unavailable`
(`Retry-After: 30`), `503 storage_unavailable` (`Retry-After: 30`, bad `FILES_S3_*`),
`500 internal_error`.

**Audit** (central `audit_event`, in the transaction of the read, 0 `audit_change` rows,
`old_value` null; a refused or failed request writes no event):

| Request | `action`                    | `object_type` | `object_id`  | `new_value`                                        |
| ------- | --------------------------- | ------------- | ------------ | -------------------------------------------------- |
| Search  | `helpdesk.search`           | `candidate`   | null         | `{ kind, resultCount, more, candidateIds }`        |
| Detail  | `helpdesk.candidate_read`   | `candidate`   | candidate ID | `{ drives: [<driveCode of each application>] }`    |
| Link    | `helpdesk.file_link_issued` | `candidate`   | candidate ID | `{ driveCode, slot, fileId }` (`fileId` is a text) |

**Log lines of the module:** `helpdesk_error` (error; `errorName`, `errorCode`, `accountId` of the
staff member, `requestId`), `helpdesk_drive_unavailable` (warn), `helpdesk_storage_unavailable`
(warn; `errorName`, `requestId`), `aadhaar_decrypt_failed` (of `AadhaarReader`). No other field.

**Console.** Pages and texts: the tables "Console pages" and "Screen texts" of the test-case file,
with P11 (the search goes to `POST /helpdesk/search`). New texts of this plan: file route `503`:
"The file cannot be opened now. Try again later."; a document with no label: "Download `<document ID>`".

## Test-case ownership

| Task | Test cases                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------- |
| 1    | TC-R1-25-85 (new)                                                                               |
| 2, 3 | Store parts of 24 to 28, 40, 44, 46 (the names end with `(store)`; the owner is Task 6, 7 or 8) |
| 4    | 66                                                                                              |
| 5    | 04, 05, 06, 07, 08 (API part), 09                                                               |
| 6    | 01, 03, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 51, 59                                      |
| 7    | 10, 22, 36, 37, 38, 39, 40, 41, 42, 43, 52, 56                                                  |
| 8    | 02, 15, 16, 17, 18, 19, 20, 21, 34, 35, 44, 45, 46, 47, 48, 49, 50, 53, 54, 55, 57              |
| 9    | 08 (console part), 12, 13, 14                                                                   |
| 10   | 11, 60, 63, 64, 67, 68, 69, 70, 71, 72, 76, 78                                                  |
| 11   | 61, 73, 77, 79, 81, 82, 83, 84                                                                  |
| 12   | 58, 62, 65, 74, 75, 80                                                                          |

---

## Task 1: Central migration `0024` (index for the application number)

**Files:**

- Create: `packages/db/migrations/central/0024_summary_application_no_index.sql`
- Create: `packages/db/test/summary-application-no-index.test.ts`
- Modify (the list of migration names gets `'0024_summary_application_no_index'` after
  `'0019_candidate_link_reason'`): `packages/db/test/audit-default-rights.test.ts`,
  `audit-redaction.test.ts`, `candidate-account.test.ts`, `delete-guard-runner.test.ts`,
  `duplicate-check.test.ts`, `notification-log.test.ts`, `staff-account.test.ts`,
  `summary-migrate.test.ts`.

**Interfaces:** the migration text of P1, with the first line
`-- Index for the helpdesk search by application number (design 11.2 item 4). Item R1-25.`

- [ ] **Step 1 (red).** Write the test `TC-R1-25-85 the index candidate_summary_application_no_idx exists and is partial`: after `migrate`, `pg_indexes.indexdef` of the index contains
      `(application_no)` and `WHERE ((application_no IS NOT NULL) AND (NOT deleted))`; the central
      migration list ends with `0024_summary_application_no_index`; `prb_app` has no new right.
      Change the 8 lists. Run `pnpm --filter @prb/db test`. Expected: the new test fails (no such
      index); the 8 files fail on the list.
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-85`.
- [ ] **Step 3.** Add the migration file. Run `pnpm --filter @prb/db test`. Expected: pass.
- [ ] **Step 4.** Commit: `feat(db): central 0024, index of candidate_summary.application_no (R1-25)`.

## Task 2: Read functions of `@prb/accounts` and `@prb/summary`

**Files:**

- Modify: `packages/accounts/src/store.ts`, `packages/accounts/src/index.ts`
- Create: `packages/summary/src/helpdesk-read.ts`; modify `packages/summary/src/index.ts`
- Create: `packages/accounts/test/account-contacts.test.ts`,
  `packages/summary/test/helpdesk-read.test.ts`

**Interfaces:**

```ts
// packages/accounts/src/store.ts (after findAccountIdentities)
// The account for the helpdesk (R1-25): the identity, the mobile number and the e-mail address.
// No password hash.
export interface AccountContact extends AccountIdentity {
  mobile: string;
  email: string;
}
export type AccountContactKey =
  | { by: 'id'; id: string }
  | { by: 'registrationNo'; registrationNo: string }
  | { by: 'mobile'; mobile: string }
  | { by: 'email'; email: string }
  | { by: 'dateOfBirth'; dateOfBirth: string };
// The accounts of the key, in the order of registration_no collate "C". 1 fixed statement for each
// kind; each value is a parameter; an equal compare (no LIKE). An id that does not match
// UUID_PATTERN or a date that does not match DATE_PATTERN: [] with no query.
export async function findAccountContacts(
  db: Db,
  key: AccountContactKey,
): Promise<AccountContact[]>;

// packages/summary/src/helpdesk-read.ts
// The rows with the application number and deleted false (limit 50). 1 statement, no lock.
export async function findApplicationsByNo(
  db: Kysely<unknown> | Transaction<unknown>,
  applicationNo: string,
): Promise<{ candidateId: string; driveCode: string }[]>;
// The rows with deleted false of each candidate of the list (candidate_id = any($1::text[])), each
// list in the order of readCandidateApplications. A candidate with no row has no entry. An empty
// list: an empty map with no query.
export async function readApplicationsOfCandidates(
  db: Kysely<unknown> | Transaction<unknown>,
  candidateIds: readonly string[],
): Promise<Map<string, CandidateApplicationRow[]>>;
```

- [ ] **Step 1 (red).** Integration tests (PostgreSQL of `@prb/testing`, the seed pattern of the
      existing store tests of each package):
  - `TC-R1-25-25 (store) by registrationNo: 1 account or []`.
  - `TC-R1-25-26 (store) by mobile: exact`.
  - `TC-R1-25-27 (store) by email: %@example.com, _nanya.mondal@example.com and *@example.com give []`;
    the row has `mobile`, `email`, `registeredAt` and no key `passwordHash`.
  - `TC-R1-25-28 (store) by dateOfBirth: the accounts of the date in the order of registrationNo`;
    `2003-08-14' or '1'='1` and `abc` give `[]`; `EXPLAIN` names
    `candidate_account_date_of_birth_idx`.
  - `TC-R1-25-22 (store) by id: capital letters find the account; abc gives []`.
  - `TC-R1-25-24 (store) findApplicationsByNo: KS26000001 gives 1 row; a deleted row and a draft give []`;
    `EXPLAIN` names `candidate_summary_application_no_idx` (remove this assertion with Task 1).
  - `TC-R1-25-40 (store) readApplicationsOfCandidates: no deleted row; order changed_at desc, drive_code`.
  - Run `pnpm --filter @prb/accounts test` and `pnpm --filter @prb/summary test`. Expected: fail
    (the functions are not exported).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-22, -24 to -28, -40 (store)`.
- [ ] **Step 3.** Write the 3 functions with the signatures above and export them (and the types).
      Run the 2 commands and `pnpm --filter @prb/repo-tests test`. Expected: pass.
- [ ] **Step 4.** Commit: `feat(accounts,summary): read functions for the helpdesk search (R1-25)`.

## Task 3: `presignGet` option `contentType`

**Files:**

- Modify: `packages/files/src/store.ts`
- Create: `packages/files/test/presign-get-type.test.ts`

**Interfaces:**

```ts
// FileStore
presignGet(
  key: string,
  options?: { attachment?: boolean; contentType?: string },
): Promise<{ url: string; expiresAt: Date }>;
// contentType: GetObjectCommand ResponseContentType (the signed query response-content-type).
```

- [ ] **Step 1 (red).** `TC-R1-25-44 (store) presignGet with contentType image/jpeg`: the query has
      `X-Amz-Expires=60` and `response-content-type=image/jpeg`; a `GET` of the link from
      `startObjectStore()` gives `Content-Type: image/jpeg` and the bytes.
      `TC-R1-25-46 (store) presignGet with attachment`: `response-content-disposition=attachment`
      and no `response-content-type`. Run `pnpm --filter @prb/files test`. Expected: the first test
      fails (no such query part).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-44, -46 (store)`.
- [ ] **Step 3.** Add the option. Run the command. Expected: pass.
- [ ] **Step 4.** Commit: `feat(files): response content type of a read link (R1-25)`.

## Task 4: The admin group reads the Aadhaar key ring

**Files:**

- Modify: `apps/api/src/config.ts`, `.env.example`
- Create: `packages/testing/src/admin-env.ts` (export it from the index of `@prb/testing`)
- Create: `apps/api/test/helpdesk-config.test.ts`
- Modify (existing tests): `apps/api/test/config.test.ts` (`TC-R1-06-03 (a)`,
  `TC-R1-06-03 (names)`), and each admin environment that has no keys: `apps/api/test/staff-world.ts`,
  `audit-flows-world.ts`, `queue-redis-world.ts`, `no-otp.test.ts`, `login-limit-config.test.ts`,
  `staff-config.test.ts`, `telemetry/no-secret-flows.ts`, `timing/main.test.ts`,
  `apps/console/e2e/admin/services.ts`, `packages/repo-tests/src/env-example.test.ts`.

**Interfaces:**

```ts
// apps/api/src/config.ts
export type ApiConfig = AppConfig & {
  candidate: CandidateConfig | null;
  staff?: StaffConfig;
  // Only in the admin group (R1-25): the key ring to decrypt the Aadhaar number for the helpdesk.
  helpdesk?: { aadhaarKeys: AadhaarKeyRing };
  telemetry: TelemetryConfig;
};
// loadApiConfig, branch API_GROUP === 'admin': names.push(...keyRingNames(env)) after the staff
// names; the result has helpdesk: { aadhaarKeys: loadAadhaarKeyRing(env) }.

// packages/testing/src/admin-env.ts
// staffTestEnv() and a key ring with 1 new random key: AADHAAR_ENC_KEYS 'k1:<base64 of 32 bytes>',
// AADHAAR_ENC_ACTIVE_KEY_ID 'k1'.
export function adminTestEnv(): StaffTestEnv & {
  AADHAAR_ENC_KEYS: string;
  AADHAAR_ENC_ACTIVE_KEY_ID: 'k1';
};
```

- [ ] **Step 1 (red).** `TC-R1-25-66 the admin group needs the Aadhaar key ring`: (a)
      `loadApiConfig({ ...admin env, ...adminTestEnv() })` gives `helpdesk.aadhaarKeys`, and
      `JSON.stringify(config)` has no key text; (b) without `AADHAAR_ENC_KEYS`: `ConfigError` with
      `variables` `['AADHAAR_ENC_KEYS']`, the message has no value; (c) a key of 31 bytes:
      `ConfigError` that names `AADHAAR_ENC_KEYS`; `.env.example` has no line that starts with
      `AADHAAR_`; no file under `apps/api/src/helpdesk` has the text `encryptAadhaar` (the folder
      can be empty now). Change `TC-R1-06-03 (names)` to: the candidate group and the admin group
      read the 2 settings; `apps/otp`, `packages/bot-check` and `packages/notify` do not. Change
      `TC-R1-06-03 (a)` to give the 2 settings. Run
      `pnpm --filter api exec vitest run test/helpdesk-config.test.ts test/config.test.ts`.
      Expected: fail ((a): `helpdesk` is undefined; (b), (c): no error).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-66`.
- [ ] **Step 3.** Change `config.ts`. Add `adminTestEnv`. In each file of the list, use
      `adminTestEnv()` where the admin environment is made. Change the 2 comment lines of
      `.env.example` to say "the candidate group and the admin group". Run `pnpm --filter api test`,
      `pnpm --filter @prb/repo-tests test` and `pnpm --filter @prb/testing test`. Each other admin
      test that fails with `Invalid or missing settings: AADHAAR_ENC_KEYS` gets `adminTestEnv()`.
      Expected: pass.
- [ ] **Step 4.** Commit: `feat(api): the admin group reads the Aadhaar key ring (R1-25)`. List each
      changed existing test in the commit body.

## Task 5: Pure functions of the helpdesk module

**Files:**

- Create: `apps/api/src/helpdesk/search-input.ts`, `mask.ts`, `audit-value.ts`
- Create: `apps/api/test/helpdesk-input.unit.test.ts`, `helpdesk-mask.unit.test.ts`,
  `helpdesk-audit-value.unit.test.ts`

**Interfaces:**

```ts
// search-input.ts
export const HELPDESK_MAX_RESULTS = 20;
export const HELPDESK_BODY_MAX_BYTES = 1024;
export const SEARCH_KINDS = [
  'application_no',
  'registration_no',
  'mobile',
  'email',
  'name_dob',
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export type SearchInput =
  | { kind: 'application_no' | 'registration_no' | 'mobile' | 'email'; value: string }
  | { kind: 'name_dob'; value: string; dateOfBirth: string };
export interface InputProblem {
  field: 'value' | 'dateOfBirth';
  reason: 'required' | 'too_short' | 'too_long' | 'invalid';
}
export function normalizeApplicationNo(text: string): string | null;
export function normalizeRegistrationNo(text: string): string | null;
export function normalizeMobile(text: string): string | null;
export function normalizeEmail(text: string): string | null;
export function checkNameDob(
  value: string,
  dateOfBirth: string | undefined,
): { ok: true; value: string; dateOfBirth: string } | { ok: false; problem: InputProblem };
// The members of a flat JSON object whose values are all strings. null: not such an object, or a
// key given 2 times.
export function flatStringObject(text: string): Record<string, string> | null;
// null: the body gives 400 (P4 and the table "Search kinds").
export function parseSearchBody(raw: Buffer | undefined): SearchInput | null;

// mask.ts
export function maskMobile(mobile: string): string;
export function maskEmail(email: string): string;

// audit-value.ts (the function gets no search text)
export function searchAuditValue(
  kind: SearchKind,
  candidateIds: readonly string[],
  more: boolean,
): { kind: SearchKind; resultCount: number; more: boolean; candidateIds: string[] };
```

- [ ] **Step 1 (red).** Unit tests with each value of the test-case rows:
  - `TC-R1-25-04 normalizeMobile`: the first 8 values give `9876543210` (6 times), `6000000000`,
    `9999999999`; each other value gives `null`.
  - `TC-R1-25-05 normalizeApplicationNo and normalizeRegistrationNo`.
  - `TC-R1-25-06 normalizeEmail` (254 code points valid, 255 `null`, `%@example.com` valid, a line
    feed `null`).
  - `TC-R1-25-07 checkNameDob`: the 6 valid inputs; the NFD text gives the NFC text; each other
    input gives its `field` and `reason` (`A`, `A.`, `. -`: `value`/`too_short`; 101 × `আ`:
    `value`/`too_long`; the empty text: `value`/`required`; a line feed: `value`/`invalid`; no
    date: `dateOfBirth`/`required`; `2003-02-29`, `14-08-2003`, `2003-8-14`: `dateOfBirth`/`invalid`).
  - `TC-R1-25-33 (unit) parseSearchBody`: each bad body of TC-R1-25-33 that has 1024 bytes or
    fewer gives `null` (also the key `kind` 2 times, `["mobile"]`, a number value, `MOBILE`,
    `aadhaar`, a `dateOfBirth` with `mobile`).
  - `TC-R1-25-08 (api) maskMobile and maskEmail`: `98XXXXX210`, `60XXXXX000`, `an***@example.com`,
    `a***@x.in`, `a***@x.in`, `ab***@x.in`, `রহ***@example.com`.
  - `TC-R1-25-09 searchAuditValue`: exactly the keys `kind`, `resultCount`, `more`,
    `candidateIds`; for each kind and the results `[]`, `[id]`, 20 IDs with `more` true; the JSON
    text does not contain the `value` or the `dateOfBirth` text of any input of TC-R1-25-04 to -07.
  - Run `pnpm --filter api exec vitest run test/helpdesk-input.unit.test.ts test/helpdesk-mask.unit.test.ts test/helpdesk-audit-value.unit.test.ts`.
    Expected: fail (no such module).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-04 to -09`.
- [ ] **Step 3.** Write the 3 files. Run the command. Expected: pass.
- [ ] **Step 4.** Commit: `feat(api): input rules, masks and audit value of the helpdesk search`.

## Task 6: Module, drive scope and the search route

**Files:**

- Create: `apps/api/src/helpdesk/tokens.ts`, `helpdesk.module.ts`, `helpdesk.controller.ts`,
  `helpdesk.service.ts`, `scope.ts`
- Modify: `apps/api/src/app.factory.ts` (`rawBody`, `groupCoreModules`),
  `packages/http/src/error.filter.ts` (`| 'candidate_not_found' // 404`, under the comment
  `// The code of the helpdesk search (R1-25).`)
- Create (test support): `apps/api/test/helpdesk-world.ts`
- Create: `apps/api/test/helpdesk-catalogue.unit.test.ts`, `helpdesk-static.unit.test.ts`,
  `helpdesk-search.test.ts`, `helpdesk-search-input.test.ts`, `helpdesk-search-audit.test.ts`

**Interfaces:**

```ts
// tokens.ts
export const HELPDESK_KEYS = Symbol('HELPDESK_KEYS'); // AadhaarKeyRing

// scope.ts
export interface HelpdeskScope {
  drives: string[]; // D
  allCandidates: boolean; // !GRANT_ROLES.includes(role)
}
export function helpdeskScope(
  readyDrives: readonly { driveCode: string }[],
  role: string,
  grants: readonly GrantView[],
): HelpdeskScope;

// helpdesk.module.ts
export class HelpdeskModule {
  // providers: HelpdeskService, { provide: HELPDESK_KEYS, useValue: keys },
  // { provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() },
  // { provide: FILE_STORE, useFactory: () => new FileStoreHolder() } (the tokens of
  // apps/api/src/application/tokens.ts). STAFF_RUNTIME and LOGGER come from the global modules.
  static forConfig(keys: AadhaarKeyRing): DynamicModule;
}
// app.factory.ts, admin branch of groupCoreModules:
//   if (config.helpdesk === undefined) throw new Error('helpdesk_settings_missing');
//   return [StaffCoreModule.forConfig(...), HelpdeskModule.forConfig(config.helpdesk.aadhaarKeys)];
// NestFactory.create(root, { ...nestOptions, rawBody: config.apiGroup === 'admin' })

// helpdesk.service.ts
export interface HelpdeskCall {
  actor: StaffAccount;
  grants: readonly StaffGrant[];
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}
export interface SearchItem {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string; // masked
  email: string; // masked
  applications: number;
  lastActivityAt: string | null;
}
export interface SearchAnswer {
  kind: SearchKind;
  items: SearchItem[];
  more: boolean;
}
// HelpdeskService
search(call: HelpdeskCall, input: SearchInput): Promise<SearchAnswer>;

// helpdesk.controller.ts
@Controller('admin/v1/helpdesk')
export class HelpdeskController {
  @StaffSession()
  @Post('search')
  @HttpCode(200)
  search(@Req() req: RawBodyRequest<Request>): Promise<SearchAnswer>;
}
```

`search` is 1 `withAudit(this.runtime.db, call.auditOf({ action: 'helpdesk.search', objectType:
'candidate' }), fn, { newValue: (answer) => searchAuditValue(input.kind, answer.items.map((i) =>
i.candidateId), answer.more) })`. `fn`: (1) `helpdeskScope(await readDashboardDrives(trx), ...)`,
`D` empty: `ForbiddenException`; (2) the accounts of the kind (table "Search kinds", P3); (3)
`readApplicationsOfCandidates(trx, ids)` and the visible rows; (4) with `allCandidates` false, keep
only the accounts with a visible row; (5) the order, the limit 20 and `more`; (6) the items with
the masks. The controller: `noQuery(req)` (as `dashboard.controller.ts`), the size check and
`parseSearchBody` (P4), `callOf(req)` as `dashboard.controller.ts`. `guarded()` as
`dashboard.service.ts` with the event `helpdesk_error`.

`helpdesk-world.ts` (`W25` and `HW` of the test-case file): `useFilesWorld()` of
`apps/api/test/files-world.ts` (the candidate group, the store `S` and `FILES_S3_*` in
`process.env`); the admin app `M` with `adminTestEnv()` and the clock at `T0`
(`2026-12-16T10:00:00.000Z`), `staff()` and `staffLogin()` in the pattern of
`apps/api/test/duplicate-world.ts` (`admin()`, lines 428 to 470); the seeds of P16; `H1` to `H6`
through the R1-06 seed and the R1-12 store (the Aadhaar of `H1` encrypted with the key `k1` of the
ring of `M`; `H3` with a ring that has `k9`); `seedSummary` of `apps/api/test/applications-world.ts`;
the files through `up()` of `files-world.ts` (or rows and objects with the same values); the
recorded and published configuration of `kpsi26` with the document `madhyamik_admit` (`testDrive`
of `draft-world.ts`); the helpers `S(app, cookie, body)` (with the `Origin` of the console),
`G(...)`, `L(...)`, `auditCounts()`, `helpdeskEvents()`.

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-01 helpdesk.search is for super_admin and for a prb_user with a grant` (L1, guard
    test P17): `PERMISSIONS['helpdesk.search']` equals
    `{ scopes: ['drive'], roles: ['super_admin', 'prb_user'] }`; `PRB_ADMIN_PERMISSIONS` does not
    include it; `allows` (a) and (c) `true`, (b) and (d) to (h) `false`; `checkGrant` gives
    `scope_not_allowed`, `null`, `role_takes_no_grants`.
  - `TC-R1-25-03 the helpdesk module has no SQL, no table name and no log of a candidate value`:
    the folder `apps/api/src/helpdesk` has 1 file or more; no file there has `from 'kysely'` with
    the import `sql`, the texts `sql.raw(`, `sql.lit(`, `sql.ref(`, `sql.id(`, `sql.table(`,
    `sql.join(`, `candidate_account`, `candidate_profile`, `candidate_summary`,
    `application_file`, `insert into`, `update `, `delete from` (case-insensitive), `encryptAadhaar`,
    `writeSection`, `insertAccount`, `updateContact`; each `logger.` call there has only the keys
    `event`, `errorName`, `errorCode`, `accountId`, `driveCode`, `requestId`;
    `packages/accounts/src/store.ts` (`findAccountContacts`) and
    `packages/summary/src/helpdesk-read.ts` have no `sql.raw(`, `sql.lit(`, `sql.ref(`, `sql.id(`,
    `sql.table(`.
  - `TC-R1-25-23`: the exact body and `Cache-Control: no-store`; the text has no `9876543210` and
    no `ananya.mondal@`.
  - `TC-R1-25-24`, `-25`, `-26`, `-27`, `-28`, `-29`, `-30`, `-31`, `-32`, `-33`: the rows of the
    test-case file. TC-R1-25-33: the body of 1025 bytes gives `413`; each other gives exactly
    `{ error: 'bad_request', requestId }`. TC-R1-25-30 (f): `Sk. Rahaman` with `1999-01-15` gives
    only `H2`.
  - `TC-R1-25-51`: 3 events with the exact `new_value`, `object_id` null, `old_value` null, the
    actor context of `SA1`, `request_id` equal to `X-Request-Id`; 0 `audit_change` rows.
  - `TC-R1-25-59`: the stopped central database gives `500 internal_error` (or `503`), no SQL text,
    no host; then `200`.
  - Run `pnpm --filter api exec vitest run test/helpdesk-catalogue.unit.test.ts test/helpdesk-static.unit.test.ts test/helpdesk-search.test.ts test/helpdesk-search-input.test.ts test/helpdesk-search-audit.test.ts`.
    Expected: fail (`404 not_found` for the route; TC-R1-25-03 finds no module file); TC-R1-25-01
    passes (P17).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-01, -03, -23 to -33, -51, -59` (the body says that
      TC-R1-25-01 passes now).
- [ ] **Step 3.** Write the module, the scope, the service method `search` and the route. Run the
      command, then `pnpm --filter api test`. Expected: pass.
- [ ] **Step 4.** Commit: `feat(api): helpdesk search route with the drive scope and the audit event`.

## Task 7: Detail of 1 candidate

**Files:**

- Create: `apps/api/src/helpdesk/profile-read.ts`, `files-read.ts`
- Modify: `apps/api/src/helpdesk/helpdesk.service.ts`, `helpdesk.controller.ts`,
  `helpdesk.module.ts`
- Create: `apps/api/test/helpdesk-detail.unit.test.ts`, `helpdesk-detail.test.ts`,
  `helpdesk-detail-aadhaar.test.ts`, `helpdesk-detail-drive.test.ts`

**Interfaces:**

```ts
// profile-read.ts: the only place of the module that makes the view. It copies no profile key.
@Injectable()
export class HelpdeskProfileReader {
  constructor(
    @Inject(HELPDESK_KEYS) private readonly keys: AadhaarKeyRing,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}
  // readProfileRow, new AadhaarReader(keys, logger, requestId, account.id).read(row?.aadhaar ?? null),
  // aadhaarViewOf, readAddressMasters for each stored address, buildProfileView({ account: { name,
  // dateOfBirth, mobile, email }, row, permanentMasters, communicationMasters, aadhaar }).
  read(
    db: Kysely<unknown> | Transaction<unknown>,
    account: AccountContact,
    requestId: string | null,
  ): Promise<ProfileView>;
}

// files-read.ts
export const HELPDESK_DRIVE_TIMEOUT_MS = 5000;
export interface FileItem {
  slot: string;
  label: { en: string; bn: string } | null;
  contentType: string;
  sizeBytes: number;
  checkedAt: string | null;
}
// The order photo, signature, then the documents by slot. labels: P8.
export function fileItemsOf(
  rows: readonly FileRow[],
  documentLabels: ReadonlyMap<string, { en: string; bn: string }>,
): FileItem[];
// 'photo' | 'signature' | { documentId } | 'unknown' (404 slot_not_found) | null (400): P6.
export function slotOfPath(slot: string): 'photo' | 'signature' | { documentId: string } | 'unknown' | null;
export const CANDIDATE_ID_PATTERN: RegExp; // P5

// helpdesk.service.ts
export interface ApplicationItem {
  driveCode: string;
  applicationNo: string | null;
  applicationState: string | null;
  paymentState: string | null;
  changedAt: string;
  files: FileItem[] | null;
}
export interface CandidateDetail {
  candidateId: string;
  registrationNo: string;
  registeredAt: string;
  profile: ProfileView;
  applications: ApplicationItem[];
}
candidate(call: HelpdeskCall, candidateId: string): Promise<CandidateDetail>;

// helpdesk.controller.ts
@StaffSession()
@Get('candidates/:candidateId')
candidate(@Param('candidateId') candidateId: string, @Req() req: Request): Promise<CandidateDetail>;
```

`candidate` is 1 `withAudit` (`action: 'helpdesk.candidate_read'`, `objectType: 'candidate'`,
`objectId` the lower-case ID, `newValue: (detail) => ({ drives: detail.applications.map((a) =>
a.driveCode) })`). `fn`: the scope (`D` empty: `403`); `findAccountContacts(trx, { by: 'id', id })`
(none: `CodedHttpException(404, 'candidate_not_found')`); the visible rows of
`readCandidateApplications(trx, id)`; with `allCandidates` false and no visible row:
`404 candidate_not_found`; `this.profiles.read(trx, account, call.requestId)`; for each visible row
at the same time, the files (P7, P8). The controller checks `CANDIDATE_ID_PATTERN` (`400`) and
`noQuery`.

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-10 the service passes the profile view through with no change` (unit): the service
    with a test double of `HelpdeskProfileReader` that gives the view of `H1` with
    `personal.maritalStatus` and the section `extra`; `profile` is deep-equal to the value of the
    double; no file of `apps/api/src/helpdesk` has the texts `fatherName`, `motherName`,
    `completeSections`, `communicationSameAsPermanent`.
  - `TC-R1-25-22`, `-36`, `-37` (`profile` deep-equals the body of `GET /candidate/v1/profile` of
    `H1`, and `Object.keys` are in the same order), `-38` (1 line `aadhaar_decrypt_failed` with
    only `accountId`, `keyId` `k9`, `requestId`; no body has the number, the ciphertext,
    `aadhaar_ciphertext` or `"k1"`), `-39`, `-40`, `-41` (`"files": null` for `kpc26`, 1 line with
    `kpc26` and the request ID, the event `{"drives":["wbpc26","kpc26"]}`, less than 10 s), `-42`,
    `-43`, `-52`, `-56` (10 requests at the same time, 10 events, `checkAuditChain` gives `ok`).
  - Run `pnpm --filter api exec vitest run test/helpdesk-detail.unit.test.ts test/helpdesk-detail.test.ts test/helpdesk-detail-aadhaar.test.ts test/helpdesk-detail-drive.test.ts`.
    Expected: fail (`404 not_found` for the route).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-10, -22, -36 to -43, -52, -56`.
- [ ] **Step 3.** Write the code. Run the command, then `pnpm --filter api test`. Expected: pass.
- [ ] **Step 4.** Commit: `feat(api): helpdesk detail of 1 candidate (profile view, applications, files)`.

## Task 8: Staff read link, and the tests of all 3 routes

**Files:**

- Modify: `apps/api/src/helpdesk/helpdesk.service.ts`, `helpdesk.controller.ts`
- Create: `apps/api/test/helpdesk-routes.unit.test.ts`, `helpdesk-link.test.ts`,
  `helpdesk-access.test.ts`, `helpdesk-scope.test.ts`, `helpdesk-read-only.test.ts`,
  `helpdesk-audit.test.ts`

**Interfaces:**

```ts
// helpdesk.service.ts
export interface FileLink {
  slot: string;
  url: string;
  expiresAt: string;
}
fileLink(
  call: HelpdeskCall,
  target: { candidateId: string; driveCode: string; slot: string },
): Promise<FileLink>;

// helpdesk.controller.ts
@RequirePermission('helpdesk.search', { kind: 'drive', drive: 'driveCode' })
@Get('candidates/:candidateId/files/:driveCode/:slot/link')
fileLink(
  @Param('candidateId') candidateId: string,
  @Param('driveCode') driveCode: string,
  @Param('slot') slot: string,
  @Req() req: Request,
): Promise<FileLink>;
```

`fileLink`: before the transaction, P5 (`400`), `DRIVE_CODE_PATTERN` (`400`) and P6 (`400` or
`404 slot_not_found`). Then 1 `withAudit` (`action: 'helpdesk.file_link_issued'`, `objectType:
'candidate'`, `objectId` the candidate ID, `newValue: (r) => ({ driveCode, slot, fileId: r.fileId
})`): the drive is in `readDashboardDrives(trx)`, else `404 drive_not_found`; the account exists,
else `404 file_not_found`; the drive connection with the limit of P7 (`503 drive_unavailable`);
`readCheckedFiles(db, id).find((f) => f.slot === slot)`, else `404 file_not_found`;
`this.files.get()` (`ConfigError` or `FileStorageError`: `503 storage_unavailable` with
`retryAfterSeconds: 30` and the line `helpdesk_storage_unavailable`); `presignGet` (P9). The
permission of the route is checked by `StaffGuard` before the service (design §16: "Each endpoint
checks the login and the permission on the server").

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-02 the 3 helpdesk routes and their markers` (`StaffRouteCheck.routes()` of the admin
    app): exactly 3 routes under `/admin/v1/helpdesk` with the markers of the table "Routes"; no
    `@Public()`; no `PUT`, `PATCH` or `DELETE`; `routeProblems` gives `[]`.
  - `TC-R1-25-15` (`401` for the 3 requests, 4 ways), `-16` (`PA1`, `PU4`, `PU7`: `403 forbidden`
    with no permission name; `VO1`: `401`), `-17`, `-18` (`PA1`: 3 × `403`, 0 events; `SA1`:
    3 × `200`, 3 events), `-19`, `-20`, `-21`. This is the test for a caller without the
    permission of each endpoint.
  - `TC-R1-25-34` (no data change; each new event is central and has 1 of the 3 actions; `PA1`
    gets `403` and writes no event), `-35` (guard test P17).
  - `TC-R1-25-44`, `-45` (`setSigningClock` of `files-world.ts` on the app `M`; 59 s `200`, 61 s
    `403`, `PUT` `403`, changed key `403`, changed expiry `403`), `-46`, `-47`, `-48` (guard test
    P17), `-49`, `-50` (`503`, `Retry-After: 30`, no event).
  - `TC-R1-25-53` (the central event; the row text has no `files/`, `X-Amz-` or `http`; the
    `audit_event` of `kpsi26` has no new row), `-54` (guard test P17), `-55` (`INSERT` on central
    `audit_event` revoked: 3 × `500 internal_error`, no item, no profile value, no `url`), `-57`
    (after the flow of TC-R1-25-34 with each status checked, no row text has a candidate value).
  - Run `pnpm --filter api exec vitest run test/helpdesk-routes.unit.test.ts test/helpdesk-link.test.ts test/helpdesk-access.test.ts test/helpdesk-scope.test.ts test/helpdesk-read-only.test.ts test/helpdesk-audit.test.ts`.
    Expected: fail (the link route gives `404 not_found`); TC-R1-25-35, -48 and -54 pass (P17).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-02, -15 to -21, -34, -35, -44 to -50, -53 to -55, -57`.
- [ ] **Step 3.** Write `fileLink` and the route. Run the command, then `pnpm --filter api test`
      and `pnpm --filter @prb/repo-tests test`. Expected: pass; line coverage of `apps/api` is 80 %
      or more.
- [ ] **Step 4.** Commit: `feat(api): staff read link for the files of a candidate, with the audit event`.

## Task 9: Console functions with no page

**Files:**

- Create: `apps/console/lib/helpdesk-view.ts`
- Modify: `apps/console/lib/messages.ts` (new constant `HELPDESK_TEXT` with each text of the table
  "Screen texts" and of "Contract"; no existing constant changes)
- Create: `apps/console/test/helpdesk-view.test.ts`

**Interfaces:**

```ts
// lib/helpdesk-view.ts (no 'server-only': the form uses it in the browser)
export const CANDIDATE_ID: RegExp; // P5
export const SEARCH_KINDS: readonly [
  'application_no',
  'registration_no',
  'mobile',
  'email',
  'name_dob',
];
export type SearchKind = (typeof SEARCH_KINDS)[number];
export interface SearchForm {
  kind: string;
  value: string;
  dateOfBirth: string;
}
// The body for the admin group ({ kind, value } and, only for name_dob, dateOfBirth), or the errors
// (field: the id of the form field, 'helpdesk-value' or 'helpdesk-dob').
export function validateSearch(
  form: SearchForm,
):
  | { ok: true; body: Record<string, string> }
  | { ok: false; errors: { field: string; message: string }[] };
export function formatMaskedMobile(masked: string): string; // '98XXXXX210' -> '+91 98XXX XX210'
export function formatMobile(mobile: string): string; // '9876543210' -> '+91 98765 43210'
export function aadhaarText(aadhaar: unknown): string; // 'XXXX XXXX 0124' | 'Cannot be read' | 'Not given'
export function formatDate(date: string): string; // '2003-08-14' -> '14 Aug 2003'
export function formatTime(iso: string | null): string; // formatIst of lib/audit-view.ts form, or 'Not given'
export function applicationStateWord(state: string | null): string;
export function paymentStateWord(state: string | null): string;
export function fileLinkText(file: { slot: string; label: { en: string } | null }): string;
export function countCaption(n: number): string; // '1 candidate found' | 'n candidates found'
export interface ProfileRowView {
  key: string;
  label: string;
  value: string;
}
export interface ProfileGroupView {
  key: string;
  title: string;
  rows: ProfileRowView[];
  groups: ProfileGroupView[];
}
export function profileGroups(view: unknown): ProfileGroupView[]; // P12
```

The normalization rules of `validateSearch` are those of the table "Search kinds" (the same test
values as Task 5).

- [ ] **Step 1 (red).** Unit tests: `TC-R1-25-08 (console) the mobile and the Aadhaar texts`;
      `TC-R1-25-12 validateSearch` ((a) to (i) the exact messages of the test-case row; (j) no
      error and the body has no `dateOfBirth`); `TC-R1-25-13 times, states and file texts`
      (`15 Dec 2026, 23:59 IST`, `16 Dec 2026, 00:00 IST`, `Not given`, `14 Aug 2003`, the state
      words, `Open the photo`, `Open the signature`, `Download Madhyamik admit card`, and
      `Download madhyamik_admit` for a `null` label); `TC-R1-25-14 profileGroups keeps each key`
      (the view of `H1`: 1 row for each key with the known labels; with `personal.maritalStatus`
      and `extra.religion`: a row with the label `maritalStatus` and the value `unmarried`, a group
      `extra` with a row `religion` `x`; a value `<b>x</b>` stays this text). Run
      `pnpm --filter console exec vitest run test/helpdesk-view.test.ts`. Expected: fail (no such
      module).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-08 (console), -12, -13, -14`.
- [ ] **Step 3.** Write `helpdesk-view.ts` and `HELPDESK_TEXT`. Run the command. Expected: pass.
- [ ] **Step 4.** Commit: `feat(console): helpdesk view functions and texts`.

## Task 10: Console search page

**Files:**

- Modify: `apps/console/lib/navigation.ts` (`BUILT_FUNCTIONS` gets `'helpdesk'` after `'drives'`),
  `lib/admin-api.server.ts`, `lib/form-token.server.ts`, `proxy.ts` (P13), `next.config.ts` (P14)
- Create: `apps/console/app/helpdesk/page.tsx`, `app/helpdesk/search/route.ts`,
  `components/helpdesk/SearchForm.tsx` (`'use client'`), `components/helpdesk/ResultTable.tsx`
- Modify (test support): `apps/console/e2e/admin/services.ts` (the store `S` with
  `startObjectStore()` of `@prb/testing`, `FILES_S3_*` in `process.env` before `startM`, stop at
  the end), `e2e/admin/world.ts` (seed `PU6`), `e2e/admin/control.ts` (the operations of the seed)
- Create (test support): `apps/console/e2e/admin/helpdesk-world.ts` (`HW`, `reset()`, the 21
  accounts of TC-R1-25-31, the events of M), `e2e/admin/helpdesk-pages.ts`
- Create: `apps/console/test/helpdesk-search-route.test.ts`, `e2e/admin/helpdesk-server.spec.ts`,
  `e2e/admin/helpdesk-search.spec.ts`
- Modify (existing tests): `apps/console/test/navigation.test.ts`, `test/proxy.test.ts`,
  `test/security.test.ts` and each e2e test whose assertion depends on `helpdesk` not being built
  (for example the first page and the navigation of `PU1`). Change only that assertion. List each
  in the commit body.

**Interfaces:**

```ts
// lib/form-token.server.ts
/** base64url(HMAC-SHA256(key = session token, 'helpdesk-search')). */
export function helpdeskTokenOf(sessionToken: string): string;
export function helpdeskTokenOk(sessionToken: string, given: unknown): boolean;

// lib/admin-api.server.ts
export interface HelpdeskItem {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  applications: number;
  lastActivityAt: string | null;
}
export interface HelpdeskSearchAnswer {
  kind: string;
  items: HelpdeskItem[];
  more: boolean;
}
/** 1 POST of /admin/v1/helpdesk/search with post(). The log line has only the path. */
export function searchHelpdesk(
  token: string,
  forward: Forward & { origin: string | null },
  body: Record<string, string>,
): Promise<{ status: number; body: unknown } | { network: true }>;

// app/helpdesk/search/route.ts
export async function POST(request: NextRequest): Promise<Response>;
```

`POST /helpdesk/search` (JSON in, JSON out, each answer `Cache-Control: no-store`), in this order:
no valid session cookie: `401 { "error": "unauthorized" }`; a body that is not a JSON object, or
`helpdeskTokenOk` false: `403 { "error": "forbidden" }`; `validateSearch` not ok:
`400 { "error": "bad_request" }`; then 1 `searchHelpdesk` call with the `Forward` values of
`duplicates/[id]/act/route.ts` (the client address, the User-Agent, the request ID, the `Origin`
of the browser). `200`: the body of the admin group. `401`, `403`, `400`: the same status and code.
Each other answer: `502 { "error": "unavailable", "requestId" }`. The handler logs nothing of the
body.

`/helpdesk` page (server): `PageHeader` "Helpdesk search", the lead text, `SearchForm` with
`token={helpdeskTokenOf(call.token)}` (`pageCall('/helpdesk')`). `SearchForm`: `role="search"`,
"Search by" (a `select`), "Search text", "Date of birth (only for a name search)" (`type="date"`),
the 1 button "Search"; `useFormErrors` of `components/sign-in/useFormErrors.ts` (the
`ErrorSummary`, the title prefix "Error: ", `run()` so that a second activation does nothing, and
`aria-disabled="true"` while `busy`); the results in the state of the component: `h2` "Results"
with `tabIndex={-1}` that takes the focus after each answer, the caption, `ResultTable` (a
`DataTable` with a `caption` and `th scope="col"`; the link "View `<registration number>`" is a
plain `a`; a Bengali name in `span lang="bn"` with `langOf`), the `EmptyState`, the `Notice` for
more than 20, the `Notice` (danger) with the request ID for `502`; `401` goes to
`endedPath('/helpdesk')`; `403` shows the text "You do not have access to this page".

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-11 the navigation shows Helpdesk search only with helpdesk.search` (unit, L1):
    `SA1` `['dashboard', 'drives', 'helpdesk', 'duplicates', 'audit']`; `PA1`
    `['dashboard', 'drives', 'duplicates', 'audit']`; `PU1` and `PU6` `['helpdesk']`; `PU4`
    `['duplicates']`; `PU7` and `VO1` `[]`.
  - `TC-R1-25-60 (unit)` in `helpdesk-search-route.test.ts` (the pattern of
    `test/duplicate-act-route.test.ts`): the order of the checks and that (b), (c), (d) make no
    call.
  - `helpdesk-server.spec.ts` (Playwright `request`, the pattern of `duplicates-server.spec.ts`):
    `TC-R1-25-60` ((a) `200` with 1 item; (b) no token, (c) the token of `PU1`, (d) a changed
    token: `403` and M gets no search request; (e) another `Origin`: `403` from M; no new event
    for (b) to (e)); `TC-R1-25-63` (the `GET` requests: `303` to `/sign-in` with their own
    `returnTo`; `POST /helpdesk/search` with no cookie: `401` JSON; no candidate value; M gets no
    helpdesk request); `TC-R1-25-64` (`PUT`, `PATCH`, `DELETE`, `POST` to the 2 candidate paths
    and `PUT`, `DELETE`, `POST` to `/helpdesk`: `405`; `GET /helpdesk/search`: `405`; M gets no
    request; no data change).
  - `helpdesk-search.spec.ts`: `TC-R1-25-67` (`PU1`; the form, the lead text, 1 button, 1 form;
    axe), `-68` (URL stays `/helpdesk`; the row; the focus on "Results"; axe), `-69`
    (`lang="bn"`), `-70` (the `ErrorSummary`, the title starts with "Error: ", `aria-invalid`; no
    new event; axe), `-71`, `-72` (20 rows, the notice, no "Next page"), `-76` (`PU4` and `PA1`:
    no "Helpdesk search" link; `/helpdesk` and `/helpdesk/candidates/<id(H1)>` give `403` "You do
    not have access to this page"; axe), `-78` (double click, then 2 × `Enter`: exactly 1 new
    `helpdesk.search` event; `aria-disabled="true"` while the search runs).
  - Run `pnpm --filter console exec vitest run test/navigation.test.ts test/helpdesk-search-route.test.ts`
    and `pnpm --filter console exec playwright test e2e/admin/helpdesk-server.spec.ts e2e/admin/helpdesk-search.spec.ts`.
    Expected: fail (`helpdesk` is not built: `/helpdesk` gives `404`).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-11, -60, -63, -64, -67 to -72, -76, -78`.
- [ ] **Step 3.** Write the code and the test support. Change the existing tests of the list. Run
      `pnpm --filter console test` and `pnpm --filter console test:e2e`. Expected: pass.
- [ ] **Step 4.** Commit: `feat(console): helpdesk search page`.

## Task 11: Console detail page

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts`
- Create: `apps/console/app/helpdesk/candidates/[candidateId]/page.tsx`, `not-found.tsx`,
  `components/helpdesk/ProfileView.tsx`, `ApplicationTable.tsx`, `FileList.tsx`
- Modify (test support): `e2e/admin/helpdesk-world.ts` (the profiles with the Aadhaar values, the
  file rows and objects, the published configuration of `kpsi26`, `kpc26` with its port closed,
  the account with a name of 100 characters and an e-mail of 254 characters)
- Create: `apps/console/test/helpdesk-components.test.tsx`, `e2e/admin/helpdesk-detail.spec.ts`,
  `e2e/admin/helpdesk-a11y.spec.ts`

**Interfaces:**

```ts
// lib/admin-api.server.ts
export interface HelpdeskFile {
  slot: string;
  label: { en: string; bn: string } | null;
  contentType: string;
  sizeBytes: number;
  checkedAt: string | null;
}
export interface HelpdeskCandidateAnswer {
  candidateId: string;
  registrationNo: string;
  registeredAt: string;
  profile: unknown; // the ProfileView of the admin group, shown with profileGroups()
  applications: {
    driveCode: string;
    applicationNo: string | null;
    applicationState: string | null;
    paymentState: string | null;
    changedAt: string;
    files: HelpdeskFile[] | null;
  }[];
}
/** GET /admin/v1/helpdesk/candidates/:id. An id that fails CANDIDATE_ID makes no call: not_found. */
export function getHelpdeskCandidate(
  token: string,
  forward: Forward,
  candidateId: string,
): Promise<Loaded<HelpdeskCandidateAnswer>>;
```

The page (the pattern of `app/duplicates/[id]/page.tsx`: `cache`, `pageCall`, `loadedValue`,
`metadataNotFound`): the title "Candidate `<registration number>` – WBPRB Admin Console"; `h1` the
name (with `lang="bn"` for a Bengali name) and "Read only"; the link "New search" to `/helpdesk`;
`h2` "Profile" with `ProfileView` (a `dl` from `profileGroups`; the rows of `contact.mobile`,
`aadhaar` and the dates use the format functions of Task 9); `h2` "Applications" with
`ApplicationTable`; for each application `h2` "Files of `<drive code>`" with `FileList` ("No
files"; `null`: "The files of drive `<code>` cannot be shown now. Try again later."). Each file
link is a plain `a` to `/helpdesk/candidates/<id>/files/<driveCode>/<slot>`; "Open the photo" and
"Open the signature" have `target="_blank" rel="noopener noreferrer"`. No `img`, no `input`, no
`form`. `not-found.tsx`: the title and the heading "Candidate not found".

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-14 (component) ProfileView shows an unknown key` and
    `TC-R1-25-73 (component) the page parts have no form control` in
    `helpdesk-components.test.tsx`.
  - `helpdesk-detail.spec.ts`: `TC-R1-25-61` (`GET /helpdesk`, `POST /helpdesk/search`,
    `GET /helpdesk/candidates/<id(H1)>`: `Cache-Control` with `no-store`, `X-Frame-Options: DENY`,
    a CSP with a nonce and no `'unsafe-inline'` in `script-src`, `Referrer-Policy: no-referrer`;
    the `POST` answer is `200` JSON with no redirect; no new cookie), `-73`, `-77` ((a) the
    `Notice` with the request ID, the form keeps the kind and the text; (b) the text for `kpc26`;
    axe), `-81`, `-83`, `-84`.
  - `helpdesk-a11y.spec.ts`: `TC-R1-25-79` (the themes `light`, `dark`, `contrast` at 1280 px and
    320 px, each page of the row, through `expectNoAxeViolations`), `-82` (`findReflowProblems` of
    `@prb/ui/testing` gives `[]`).
  - Run `pnpm --filter console exec vitest run test/helpdesk-components.test.tsx` and
    `pnpm --filter console exec playwright test e2e/admin/helpdesk-detail.spec.ts e2e/admin/helpdesk-a11y.spec.ts`.
    Expected: fail (the detail path gives `404`).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-61, -73, -77, -79, -81 to -84`.
- [ ] **Step 3.** Write the code. Run `pnpm --filter console test` and
      `pnpm --filter console test:e2e`. If an existing e2e test of the drive pages fails because
      `kpsi26` now has a published configuration, do not change that test: stop and tell the lead
      agent (open point 2). Expected: pass.
- [ ] **Step 4.** Commit: `feat(console): helpdesk detail page of 1 candidate`.

## Task 12: Console file route

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts`
- Create: `apps/console/app/helpdesk/candidates/[candidateId]/files/[driveCode]/[slot]/route.ts`
- Create: `apps/console/test/helpdesk-file-route.test.ts`, `e2e/admin/helpdesk-files.spec.ts`,
  `e2e/admin/helpdesk-logs.spec.ts`

**Interfaces:**

```ts
// lib/admin-api.server.ts
export type HelpdeskLinkLoaded =
  | { status: 'ok'; url: string }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'bad_request' }
  | { status: 'not_found'; code: 'drive_not_found' | 'slot_not_found' | 'file_not_found' | null }
  | { status: 'unavailable' };
/**
 * GET /admin/v1/helpdesk/candidates/:id/files/:driveCode/:slot/link. A candidate ID, a drive code
 * (DRIVE_CODE) or a slot (the form of P6) that fails its check makes no call: bad_request. ok only
 * for an https or http url text. The log line has only the route pattern, never the url.
 */
export function getHelpdeskFileLink(
  token: string,
  forward: Forward,
  target: { candidateId: string; driveCode: string; slot: string },
): Promise<HelpdeskLinkLoaded>;

// route.ts
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string; driveCode: string; slot: string }> },
): Promise<Response>;
```

`GET` (the pattern of `app/audit-log/export/route.ts`): no valid cookie: `303` to
`endedPath(<path>)`; `ok`: `303` with `Location` the link, `Cache-Control: no-store`,
`Referrer-Policy: no-referrer`, an empty body; `bad_request`: `400` plain page; `forbidden`: `403`
plain page "You do not have access to this page"; `not_found`: `404` plain page ("Drive not found"
for `drive_not_found`, else "File not found"); `unavailable`: `503` plain page "The file cannot be
opened now. Try again later." The handler never logs the link.

- [ ] **Step 1 (red).** Write the tests:
  - `TC-R1-25-62 (unit)` in `helpdesk-file-route.test.ts`: each answer of the list above; a bad
    slot makes no call; no log call gets the link.
  - `helpdesk-files.spec.ts`: `TC-R1-25-62` (`SA1`: `303`, `X-Amz-Expires=60`, the `Location`
    gives the bytes of `FP`; `PU1` for `wbpc26`: `403` page, no `Location`; `photo%2F..`: `400`
    page and M gets no link request; `zz99`: `404` page "Drive not found"), `-65` ((a), (b): the
    events of the search and of the link have `ip` `203.0.113.7` and `device` `prb-test/1.0`; (c):
    `400`, no event, no SQL error in the logs), `-74` (the new tab shows the image; 1 download with
    the bytes of `FD`; 2 new `helpdesk.file_link_issued` events; the HTML of the detail page has
    no `X-Amz-`), `-75`, `-80` (keyboard only; the `Tab` order; the focus outline of 3 px).
  - `helpdesk-logs.spec.ts`: `TC-R1-25-58` (after each search kind, each detail, each file open
    and the failing requests of TC-R1-25-29 and -33 through the console: no line of the log of M
    or of the console log has a candidate value of the list "No candidate value", `9830000002`,
    `রহিম শেখ`, `1998-05-02`, `@example.com`, a session token, a form token, a value of a
    `FILES_S3_*` or `AADHAAR_ENC_*` setting, or the host of the store with a query; the request
    log line of the search has the path `/admin/v1/helpdesk/search` and no body).
  - Run `pnpm --filter console exec vitest run test/helpdesk-file-route.test.ts` and
    `pnpm --filter console exec playwright test e2e/admin/helpdesk-files.spec.ts e2e/admin/helpdesk-logs.spec.ts`.
    Expected: fail (the file path gives `404`).
- [ ] **Step 2.** Commit: `test(red): TC-R1-25-58, -62, -65, -74, -75, -80`.
- [ ] **Step 3.** Write the code. Run `pnpm --filter console test` and
      `pnpm --filter console test:e2e`. Expected: pass; line coverage of `apps/console` is 80 % or
      more.
- [ ] **Step 4.** Commit: `feat(console): staff read link route for the files of a candidate`.

## Task 13: README and the final checks

**Files:**

- Modify: `README.md`

- [ ] **Step 1.** Change `README.md`: the 2 rows `AADHAAR_ENC_KEYS` and
      `AADHAAR_ENC_ACTIVE_KEY_ID` and the sentence after the table ("the candidate group only" ->
      "the candidate group and the admin group; the admin group only decrypts, for the last 4
      digits in the helpdesk search"); the `FILES_S3_*` settings are also read by the admin group
      at the first file link (the storage login of the admin group needs only `s3:GetObject`); the
      3 routes, the permission `helpdesk.search` and the 3 audit actions; the log events of
      "Contract"; the central migration `0024`; the runbook line "To see who looked at a candidate:
      the audit log view with the action `helpdesk.candidate_read` and the object ID of the
      candidate".
- [ ] **Step 2.** Run `pnpm lint`, `pnpm typecheck`, `pnpm format:check` and `pnpm test`. Expected:
      pass. Check that each ID from TC-R1-25-01 to TC-R1-25-85 is at the start of a test name:
      `grep -rhoE "TC-R1-25-[0-9]{2}" apps packages --include=*.ts --include=*.tsx | sort -u | wc -l`
      gives `85`.
- [ ] **Step 3.** Commit: `docs: helpdesk search routes, settings and audit actions (R1-25)`.

---

## Notes for the lead agent

1. **Existing tests that change** (each in the task of its cause; list them in the PR body):
   `apps/api/test/config.test.ts` `TC-R1-06-03 (a)` and `(names)`; the admin environments of Task
   4; the 8 migration lists of Task 1; `apps/console/test/navigation.test.ts` (TC-R1-24-32,
   TC-R1-28-63, TC-R1-26-03 where they use `BUILT_FUNCTIONS`), `test/proxy.test.ts`,
   `test/security.test.ts` and the e2e assertions of Task 10. The catalogue tests of R1-07, R1-26,
   R1-29 and R1-50 do not change (L1).
2. **Open point: the configuration of `kpsi26` in the console e2e services.** The file labels come
   from the published configuration (P8). The e2e seed of Task 11 records and publishes 1 version
   for `kpsi26`. The R1-24 and R1-29 e2e tests keep their drive lists stable on purpose
   (`services.ts` sets the configuration drives to `failed`). If they fail, the lead decides: seed
   the configuration only in the helpdesk tests and remove its effect, or accept the document ID as
   the link text in the e2e tests.
3. **R1-61 merge.** `apps/api/src/helpdesk/profile-read.ts` calls `buildProfileView` with the same
   input as `ProfileService.viewOf`. If R1-61 adds an input of `buildProfileView`, the type check
   fails there and TC-R1-25-37 shows a difference: add the same input. A new key of the row or of
   the view needs no change.
4. **Not checked by the planner.** The planner could not run code or read the library documents
   (no Context7 tool in this session). Check these 2 library facts in Task 6 and Task 10 before the
   code: the NestJS option `rawBody: true` with `RawBodyRequest`; the answer `405` of a Next.js
   16.4 route handler for a method that it does not export. The proxy rule P13 does not depend on
   the second fact for the page paths.
5. **Deployment.** The admin group gets 2 more secrets (the Aadhaar key ring) and the storage
   settings. This is a part of owner Q2.

## Open questions

The lead agent takes these to the owner. The plan uses the default of each.

| No. | Question                                                                  | Options                                                                                                                                   | Recommendation and state in this plan                                                                                                                      |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Which roles may search?                                                   | (a) `super_admin` and a `prb_user` with a grant (the catalogue now). (b) Also `prb_admin`, built-in, all drives (a change of design §10). | Recommended (b). The plan uses (a) (L1). With (b): 1 line in the catalogue and `PRB_ADMIN_PERMISSIONS`, and the test cases 01, 11, 16, 18, 34, 76 go back. |
| Q2  | Which fields show masked? Does the admin group get the Aadhaar keys?      | (a) List masked, detail full, Aadhaar last 4 digits; the admin group decrypts. (b) No Aadhaar in the helpdesk: no key in the admin group. | Recommended (a), used. With (b): remove Task 4 and P10; `aadhaar` shows only "Given" or "Not given".                                                       |
| Q3  | What is the minimum search input?                                         | (a) A full identifier; a name only with the date of birth; 2 letters; 20 results; no paging. (b) Also a part of a number.                 | Recommended (a), used.                                                                                                                                     |
| Q4  | May a PRB user find a candidate with no application in the granted drive? | (a) No (the same answer as no candidate). (b) Yes, with no applications shown.                                                            | Recommended (a), used (P2, P3).                                                                                                                            |
| Q5  | Can staff open a document before the malware scan of R1-32 exists?        | (a) Yes, only as a download. (b) No document link until R1-32.                                                                            | Recommended (a), used (P9).                                                                                                                                |
| Q6  | Is the registration number a search kind?                                 | (a) Yes. (b) No.                                                                                                                          | Recommended (a), used.                                                                                                                                     |
| Q7  | A limit on the number of searches of 1 staff member?                      | (a) No limit now; each search is in the audit log. (b) A limit (for example 300 in 1 hour).                                               | Recommended (a), used. No test case.                                                                                                                       |
| Q8  | A search by Aadhaar number?                                               | (a) No (`400`). (b) Yes, after a keyed HMAC column (R1-12 open point).                                                                    | Recommended (a), used.                                                                                                                                     |

## Test-case edits

The lead copies this list into the PR body and into the test-case file. Form: old -> new.

1. **TC-R1-25-01 (L1).** Then: "`roles: ['super_admin', 'prb_admin', 'prb_user']`.
   `PRB_ADMIN_PERMISSIONS` has `helpdesk.search`. (a), (b), (c): `true`. (d) to (h): `false`" ->
   "`roles: ['super_admin', 'prb_user']`. `PRB_ADMIN_PERMISSIONS` does not have `helpdesk.search`.
   (a), (c): `true`. (b), (d) to (h): `false`". The `checkGrant` results do not change.
2. **TC-R1-25-11 (L1).** `PA1`: `['dashboard', 'drives', 'helpdesk', 'duplicates', 'audit']` ->
   `['dashboard', 'drives', 'duplicates', 'audit']`.
3. **TC-R1-25-16 (L1, P16).** Given "`PU4`, `PU7` and `VO1` signed in"; Then "Each answer is
   `403`" -> Given "`PA1`, `PU4` and `PU7` signed in; `VO1` has no session (R1-07: a
   `vle_operator` cannot sign in to the admin group)"; Then "`PA1`, `PU4`, `PU7`: `403 forbidden`.
   `VO1`: `401`. The audit counts do not change."
4. **TC-R1-25-18 (L1).** "Each answer is `200`. The 2 search answers and the 2 detail answers are
   equal for `PA1` and `SA1`. 6 new events, 3 with the actor `id(PA1)`" -> "`PA1`: each answer is
   `403 forbidden`, 0 events. `SA1`: each answer is `200`, 3 new events with the actor `id(SA1)`
   and role `super_admin`."
5. **TC-R1-25-34 (L1).** "`SA1`, `PA1`, `PU1` and `PU6` each send" -> "`SA1`, `PU1` and `PU6` each
   send …; `PA1` sends the same requests, gets `403` for each and writes no event."
6. **TC-R1-25-76 (L1).** Given "`PU4` signed in" -> "`PU4`, and in a second run `PA1`, signed in".
   The Then does not change.
7. **Notes, "Drive scope" (L1, P2).** "For `super_admin` and `prb_admin`, `D` is all ready drives"
   -> "For `super_admin`, `D` is all ready drives. For `prb_admin`, `D` is empty (`403`)." The
   section "Existing tests that this item changes", first bullet: removed.
8. **Notes, facts (code).** "`findAccountsBornOn` … reads the accounts of 1 date of birth" and
   "`findAccountsBornOn(dateOfBirth)`" -> "`findAccountContacts({ by: 'dateOfBirth' })` of
   `@prb/accounts` (new; `findAccountsBornOn` needs an account to leave out and gives no contact)."
   "The candidate link writes `application.file_link_issued`" -> "The candidate read link writes
   no audit event (R1-15); the upload link writes `application.file_link_issued`."
9. **Notes, "Detail" (P8).** "`label` is `{ "en", "bn" }` of the drive file" -> "`label` is
   `{ "en", "bn" }` of the published configuration of the drive, or `null` when the configuration
   does not have the document; the console then shows the document ID." Add `503
storage_unavailable` to "Errors".
10. **Notes, "Console pages", row `/helpdesk` (P11).** "`POST` (with a form token …): runs the
    search and shows the results on the same URL" -> "`GET` only: the search form. The form sends
    `POST /helpdesk/search` (JSON body with the form token, `fetch`); the page shows the results
    with no change of the URL."
11. **TC-R1-25-60 (P11).** "`POST /helpdesk` … with the fields" -> "`POST /helpdesk/search` with
    the JSON body `{ token, kind, value }`". "(a) `200` with the result table. (b) to (e): `403`
    page … and `M` gets no search request" -> "(a) `200` JSON with 1 item. (b), (c), (d): `403`
    JSON `{ "error": "forbidden" }` and `M` gets no search request. (e): `403` from `M` (the
    `Origin` check of R1-07). No new event for (b) to (e)."
12. **TC-R1-25-61 (P11).** "the `POST /helpdesk` of TC-R1-25-60 (a) … The `POST` answer is `200` on
    the URL `/helpdesk`" -> "the `POST /helpdesk/search` of TC-R1-25-60 (a) … The `POST` answer is
    `200` JSON with no redirect (the headers of a JSON answer: `Cache-Control: no-store`,
    `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`; the CSP check is for the 2 pages)."
13. **TC-R1-25-63 (P11).** "`POST /helpdesk` with `kind=mobile&value=9876543210` … The `POST`:
    `303` to `/sign-in?returnTo=%2Fhelpdesk`" -> "`POST /helpdesk/search` with the JSON body … The
    `POST`: `401` JSON `{ "error": "unauthorized" }` with no search text."
14. **TC-R1-25-64 (P13).** "`PUT` and `DELETE` to `/helpdesk`. Each answer is `405` or `404`" ->
    "`PUT`, `DELETE` and `POST` to `/helpdesk`; `GET` to `/helpdesk/search`. Each answer is `405`."
15. **TC-R1-25-65 (P11).** "`POST /helpdesk` (valid search)" -> "`POST /helpdesk/search` (valid
    search)".
16. **TC-R1-25-62.** "`zz99`: `404` page "Drive not found"; for both, `M` gets no link request" ->
    "`zz99`: `404` page "Drive not found" (`M` answers `404 drive_not_found` and writes no event);
    only for `photo%2F..`, `M` gets no link request." (The console cannot know the drives without a
    call.)
17. **TC-R1-25-22 (wording).** "Each other value: `400`" stays; add "(the nil UUID does not have
    the form of a candidate ID, P5)".
18. **New: TC-R1-25-85** (integration, Task 1): "Given the central database after `migrate`. Then
    the index `candidate_summary_application_no_idx` is on `(application_no)` with the condition
    `application_no is not null and not deleted`; the statement of `findApplicationsByNo` uses it."
    The count line: 84 -> 85 test cases; 52 -> 53 `integration`.
19. **Split test cases (the names have a part mark).** TC-R1-25-08: `(api)` in Task 5 and
    `(console)` in Task 9. TC-R1-25-14, -60, -62, -73: a unit or component part and the e2e part.
    The store parts of Task 2 and Task 3 (`(store)`).

## Design conflicts

None. The plan changes no decision of the design. L1 keeps design §10 as it is (owner Q1 is open).
The plan gives the Aadhaar key ring to the admin group (P10): design §16 ("Aadhaar … encrypted in
the database", "All secrets are in the secret manager") stays true, and R1-12 owner answer Q12 left
this decision to R1-25; it is owner Q2 in "Open questions".
