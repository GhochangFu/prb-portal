# R1-23 "My applications" with the next action Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the candidate page "My applications". The page shows 1 card for each drive of the candidate: the drive name, the application number, the state, the time of the last change and the next action. The data comes only from the central table `candidate_summary` and the published drive configuration. The page changes no data.

**Architecture:** `@prb/summary` gets 3 new source files: the pure function `nextActionOf` (subpath `@prb/summary/next-action`, no import), the answer types with a Zod check (subpath `@prb/summary/applications-response`), and the reader `readCandidateApplications` (1 fixed `select` on `candidate_summary`, exported by the package index). `apps/api` gets the new module `apps/api/src/applications/` with `GET /candidate/v1/applications` in the candidate group. The portal gets `loadApplications`, the server component `ApplicationsScreen`, and the pages `/applications` and `/bn/applications`. No migration. No drive database is read.

**Tech Stack:** TypeScript, NestJS (`apps/api`, group `candidate`), Kysely, PostgreSQL, Zod, Next.js and React 19 (`apps/portal`), `@prb/ui`, Vitest (unit; integration with real PostgreSQL and Redis through `@prb/test-world`), Playwright with `@axe-core/playwright` (project `profile`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.2 (zero-fee paragraph of 2026-12-15), §6.4, §11.1 item 11, §14, §16. `ROADMAP.md` row R1-23. Lead brief of 2026-12-15. Test cases: `docs/superpowers/plans/items/R1-23-my-applications.test-cases.md` (TC-R1-23-01 to TC-R1-23-39).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- A module never reads the tables of another module (design §5.1). Only `@prb/summary` reads `candidate_summary`. Only `@prb/drive-config` reads the drive configuration tables.
- No dynamic SQL from user input. All queries use parameters (design §16). TC-R1-23-10.
- Each endpoint checks the login and the permission on the server (design §16). TC-R1-23-13, -14, -15.
- Every data change writes to the audit log (design §14). This item makes no data change. TC-R1-23-17 shows that a read writes no row and no audit row.
- Error responses show no technical detail (design §16). TC-R1-23-21.
- No secret in code, logs or test fixtures. Test data is synthetic.

Owner rules for this item:

- **Do not change:** `.github/workflows/ci.yml`; an existing migration; an existing key or value of `packages/ui/i18n/en.json` and `bn.json` (add new keys only, in both files; the Bengali values are drafts for the Bengali reader of the Board). English and Bengali only.
- **No migration.** The central number `0017` stays free (lead decision L2).
- **Never log a candidate value.** No log line has an application number, a candidate ID, a name, a mobile number or an e-mail address. No `console.` call in the new portal files.
- **Shared files.** Do not change the confirmation page (`apps/portal/components/apply/preview/**`), the application strip, or `apps/portal/components/apply/**`. They belong to R1-69 and R1-17.
- **The menu links** Dashboard, My applications and Admit cards stay.
- **Only R1-69 writes `not_required`.** This item reads `application_state` and `payment_state`. Product code of this item writes no row.
- **The time** comes only from `runtime.now()`. No `new Date(` and no `Date.now(` in `apps/api/src/applications/`.
- **e2e:** web-first waits only (no `page.waitForTimeout`). An axe test has `test.setTimeout(90_000)`. After a page load, a click can come before hydration: click again until the target opens (the `toPass` pattern of `openRules` in `apps/portal/e2e/profile/drives/legacy-world.ts`).
- **Tests:** the name of each test starts with its test case ID. A test of a decision with no test case starts with `R1-23 L<n>` or `R1-23 P<n>`. Do not delete a test. No `skip`, no `only`.
- **TDD:** for each task, the `test(red)` commit comes before the code commit.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-23. No line is copied.

Points that the reviewers of this item must check:

1. The account ID comes only from the session. No query value, header or body sets it (TC-R1-23-14).
2. The reader has the conditions `candidate_id = <account>` and `not deleted` in 1 statement, with parameters (TC-R1-23-10, -12).
3. No file of `apps/api/src/applications/` uses the drive connection provider or `@prb/db/connections` (TC-R1-23-10, -20).
4. `nextActionOf` never gives an active payment action. `pay` has `inactive: true` and no `href` (TC-R1-23-05, -25).
5. An unknown state or payment state gives `none` and the text "In process". It does not throw (TC-R1-23-09, -19, -28).
6. No log line has a candidate value (TC-R1-23-22, -39).
7. No existing i18n key or value changes (TC-R1-23-29).

## Lead decisions

These are decisions of the lead agent. They are **not** owner approvals. The PR body lists the open questions.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Endpoint `GET /candidate/v1/applications` in the new module `apps/api/src/applications/`, registered in the candidate group of `apps/api/src/groups.ts`. It follows `apps/api/src/drives/drive-list.*`: session through LoginGuard, `sessionAccountOf`, handlers that give `404` for POST, PUT, PATCH and DELETE, 1 error log line with no candidate value, then `500`. It reads `candidate_summary` where `candidate_id` = the account ID and `deleted = false` (central database, login `prb_app`). The drive names and the window come from `listReadyDrives` and `readConfigVersion` of `@prb/drive-config/read` and `windowOf` of `@prb/eligibility`, only for the drives of the rows. A drive with no readable published configuration: the row shows with the drive code as the name and a closed window; 1 warn line `applications_drive_config_unreadable` with `driveCode`. No drive connection. No write. No audit row. |
| L2  | A draft is only in the drive table `application_draft` (R1-14 OQ1 (a)). Today no draft gets to `candidate_summary`. R1-23 builds no draft feed and no migration. The reader, the function and the page handle a row with `application_state = 'draft'`. A test that needs a draft seeds such a row as the superuser, with a text in `application_no` (the column is `not null`). The API gives `applicationNo: null` for a draft. Owner question OQ1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| L3  | `nextActionOf` is in `packages/summary/src/next-action.ts`, subpath `@prb/summary/next-action`. Kinds: `continue`, `download`, `pay` (inactive, no `href`), `none`. "Complete" = state `submitted` and payment state `not_required` or `paid`. A closed drive with a draft gives `none`. An unknown state or payment state gives `none`. `pdfHref` is always `null` until R1-17.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| L4  | Answer: `{ applications: [{ driveCode, names: { en, bn }, applicationNo \| null, state, paymentState, changedAt (ISO), nextAction }] }`. `parseApplicationsResponse` checks it at the portal. Another shape gives the error page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| L5  | Order: `changed_at` descending, then `drive_code` in "C" order. Owner question OQ2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L6  | State texts (new keys): draft "Draft – not submitted"; complete "Submitted – complete"; fee due "Submitted – fee not paid"; each other value "In process". The inactive "Pay the fee" uses the existing keys `submitted.pay` and `submitted.payNote`. Owner question OQ3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| L7  | Portal: pages `apps/portal/app/applications/page.tsx` and `apps/portal/app/bn/applications/page.tsx`, `force-dynamic`; server component in `apps/portal/components/applications/`; `loadApplications` in `apps/portal/lib/candidate-api.server.ts`. No session: redirect to the log-in page with `returnTo`. The empty state links to `PORTAL_ROUTES.adverts`. The menu link "My applications" has `aria-current="page"` on this page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| L8  | e2e in `apps/portal/e2e/profile/applications/`, with a world that seeds `candidate_summary` rows as the superuser, and 1 test through the real R1-16 submit and `runSummaryCopy`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| L9  | Never log a candidate value. `test(red)` before each code commit. No change of `ci.yml` or of an existing migration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Reason                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| P1  | The `href` of a next action has no language part (`/drives/<code>/apply`). The portal makes the link with `languageHref(href, lang)`.                                                                                                                                                                                                                                                                                                                        | The API has no page language. The portal mapping stays 1 call.                                                    |
| P2  | `nextActionOf` gives no label. The portal maps the kind to a text key: `continue` -> `applications.action.continue`, `download` -> `applications.action.download`, `pay` -> `submitted.pay`.                                                                                                                                                                                                                                                                 | `@prb/summary` must not import `@prb/ui`.                                                                         |
| P3  | A `pdfHref` that does not start with `/`, or that starts with `//`, is not used (the confirmation page is used).                                                                                                                                                                                                                                                                                                                                             | No open redirect when R1-17 gives the value.                                                                      |
| P4  | The answer types and `parseApplicationsResponse` are in `packages/summary/src/applications-response.ts`, subpath `@prb/summary/applications-response`. It imports only `zod` and `./next-action.js`. `state` and `paymentState` are `string \| null` (not an enum): a new state of a later item must not give the error page. `nextAction.kind` is a strict enum.                                                                                            | L4. The pattern of `parseDriveListResponse`.                                                                      |
| P5  | The reader `readCandidateApplications` is in `packages/summary/src/applications-read.ts` and the package index exports it. It is 1 `select` with no lock clause.                                                                                                                                                                                                                                                                                             | Only `@prb/summary` reads its tables (R1-24 did the same with `read.ts`). 1 statement = 1 snapshot (TC-R1-23-18). |
| P6  | The pure function `applicationItemOf(row, drive, now)` in `apps/api/src/applications/application-item.ts` makes 1 entry of the answer. `windowOpen` = `drive !== undefined && windowOf(drive, now) === 'open'`.                                                                                                                                                                                                                                              | TC-R1-23-07 needs the window helper of R1-13 and the function together, with no database.                         |
| P7  | The error log line `applications_failed` has no `accountId` (the line `drive_list_failed` of R1-13 has one).                                                                                                                                                                                                                                                                                                                                                 | L9 and TC-R1-23-22: no candidate ID in a log.                                                                     |
| P8  | The page uses the layout-A shell of R1-58 (the bar and the 1320 px container of `PortalShell`), `PageHeader`, `EmptyState` and the card recipe (`rb-card`, `rb-card-body`, `rb-card-top`, `rb-card-meta`, `rb-card-foot`, `rb-badge`), as `DrivesScreen`. No side column and no dashboard frame (R1-62). The card markup is in the portal, not `ApplicationCard` of `@prb/ui`: that component has a closed list of statuses and the label "Application no.". | Scope: "Not in scope: the dashboard frame". TC-R1-23-23 wants the label "Application number".                     |
| P9  | `currentNavOf` of `apps/portal/lib/shell-context.ts` also gives `'applications'` for the pathname `/applications` and `/bn/applications`. This is the only change to an existing product file of the portal other than `candidate-api.server.ts` and `package.json`.                                                                                                                                                                                         | TC-R1-23-31 wants `aria-current="page"`. `PortalHeader` already supports `currentNav`.                            |
| P10 | The application number label is the existing key `submitted.number` ("Application number"). A draft shows the existing key `card.notSubmitted` ("Not submitted yet"). The `h1` is the existing key `nav.applications`.                                                                                                                                                                                                                                       | New keys only where no key fits.                                                                                  |
| P11 | The portal gets the dependency `"@prb/summary": "workspace:*"`. Product code of the portal imports only the 2 subpaths. The e2e world imports `runSummaryCopy` from the index.                                                                                                                                                                                                                                                                               | The index imports Kysely; the subpaths do not.                                                                    |

## Test-case edits (the lead agent applies them to the test-case file before the build)

| TC                              | Old -> new                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Reason                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Fixed values, `F`               | "The label comes from the i18n key" stays, but `F` gives no label key. The `href` has no language part. `CONF` of a drive = `/drives/<code>/apply?section=submitted`.                                                                                                                                                                                                                                                                                                                                                                                 | P1, P2.                                                       |
| TC-R1-23-01, -02                | "the label key gives ..." -> the label is checked in TC-R1-23-23 (page) and TC-R1-23-29 (keys).                                                                                                                                                                                                                                                                                                                                                                                                                                                       | P2.                                                           |
| TC-R1-23-11                     | `driveName` -> `names`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | L4.                                                           |
| Fixed values, `R3`; TC-R1-23-12 | "no application number" -> the seed row has `application_no` = `WS-DRAFT-0001` (the column is `not null`); the body has `applicationNo: null` and does not contain `WS-DRAFT-0001`.                                                                                                                                                                                                                                                                                                                                                                   | L2.                                                           |
| TC-R1-23-13                     | Body = `{ "error": "unauthorized", "requestId": <id> }` (the body of each `401` of the candidate group).                                                                                                                                                                                                                                                                                                                                                                                                                                              | Existing API.                                                 |
| TC-R1-23-15                     | "a staff session (`super_admin`)" -> a session of the staff session store of the admin group, sent as the cookie `__Host-prb_staff` (as `draft-access.test.ts` (g)).                                                                                                                                                                                                                                                                                                                                                                                  | Existing test pattern.                                        |
| TC-R1-23-16                     | "a 4th drive ... with a code that sorts before `kp_cons_2024`" -> the 4th row is `kp_si_2023` with `changed_at` = `T1` + 1 h. Order: `wbp_si_2024`, `kp_cons_2024`, `kp_si_2023`, `wbp_cons_2024`.                                                                                                                                                                                                                                                                                                                                                    | The 4 drives of `drives/`. The tie-break is still pinned.     |
| TC-R1-23-18                     | The copy is the real `runSummaryCopy`. `P1` submits `wbp_cons_2024` (R1-16) and the copy writes version 1. For each of 20 runs: the test changes `payment_state` of the drive `application` row (`paid`, then `pending`, in turn), then `G` and `runSummaryCopy` start at the same time. The entry equals the entry of the row before the run or of the row after the run, never a mix. "not blocked by more than 1 s" -> each copy run gives `written: 1`, and the reader has no lock clause (TC-R1-23-10). After all runs the row has `version` 21. | The copy needs a drive row. A time limit is not stable on CI. |
| TC-R1-23-20                     | "the drive databases are stopped" -> the test sets `host = '127.0.0.1'` and `port = 1` in each `drive_database` row for the time of the request (superuser, no trigger). "The provider has 0 calls" -> the source check of TC-R1-23-10.                                                                                                                                                                                                                                                                                                               | The candidate app has no stop switch for a drive database.    |
| TC-R1-23-21, -22                | `503` -> `500` with `{ "error": "internal_error", "requestId": <id> }`. "the central database refuses the connection" -> `prb_app` has no `select` right on `candidate_summary` for the time of the request.                                                                                                                                                                                                                                                                                                                                          | The existing status of the API (TC-R1-13-24).                 |
| TC-R1-23-27                     | "Not submitted" -> "Not submitted yet" (the value of `card.notSubmitted`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Existing value.                                               |
| TC-R1-23-31                     | "Open the Dashboard" -> open `/dashboard` (the not-found page with the shell, as TC-R1-13-34; R1-62 builds the dashboard).                                                                                                                                                                                                                                                                                                                                                                                                                            | No dashboard page on `main`.                                  |
| TC-R1-23-37                     | `WC000001` -> `WC24000001`. "the complete state text and Download; no Pay the fee" -> the state text and the action follow the `payment_state` of the copied summary row: `not_required` -> "Submitted – complete" and "Download the application", no "Pay the fee"; `pending` -> "Submitted – fee not paid" and the inactive "Pay the fee". On `main` at 521bd5d1 the submit writes `pending`. After R1-69 is on `main`, the lead agent changes the test to `not_required` only.                                                                     | R1-69 is not on `main`. Only R1-69 writes `not_required`.     |
| TC-R1-23-38                     | "After the log-in of `P1`" -> the log-in is `POST /candidate/v1/session` through `page.request` (as TC-R1-13-37), then the test opens the `returnTo` path.                                                                                                                                                                                                                                                                                                                                                                                            | Existing test pattern.                                        |

## File structure

```
packages/summary/
  package.json                          + exports "./next-action", "./applications-response"
  src/next-action.ts                    NEW  nextActionOf, confirmationHref, NextAction, NextActionInput
  src/applications-response.ts          NEW  ApplicationListItem, ApplicationsResponse, parseApplicationsResponse
  src/applications-read.ts              NEW  readCandidateApplications, CandidateApplicationRow
  src/index.ts                          + exports of the 3 files
  test/next-action.unit.test.ts         NEW
  test/applications-response.unit.test.ts  NEW
  test/applications-read.test.ts        NEW
apps/api/
  src/applications/application-item.ts          NEW  applicationItemOf, DriveInfo
  src/applications/applications.service.ts      NEW  ApplicationsService
  src/applications/applications.controller.ts   NEW  ApplicationsController
  src/applications/applications.module.ts       NEW  ApplicationsModule
  src/groups.ts                                 + ApplicationsModule in `candidate`
  test/applications-world.ts                    NEW
  test/application-item.unit.test.ts            NEW
  test/applications.test.ts                     NEW
  test/applications-access.test.ts              NEW
  test/applications-copy.test.ts                NEW
packages/repo-tests/src/applications-source.test.ts   NEW
packages/ui/
  i18n/en.json, i18n/bn.json            + 11 keys `applications.*`
  test/support/i18n-keys.ts             + R1_23_KEYS
  test/i18n-r1-23.test.ts               NEW
  test/i18n-r1-16.test.ts, i18n-r1-58.test.ts, i18n-r1-59.test.ts, i18n-r1-60.test.ts   the filter also leaves out R1_23_KEYS
apps/portal/
  package.json                          + "@prb/summary": "workspace:*"
  lib/candidate-api.server.ts           + loadApplications
  lib/application-paths.ts              NEW  applicationsLogInHref, actionHref
  lib/shell-context.ts                  currentNavOf: + 'applications'
  components/applications/state-text.ts            NEW  stateKeyOf, stateToneOf
  components/applications/ApplicationItemCard.tsx  NEW
  components/applications/ApplicationsScreen.tsx   NEW  applicationsPage, ApplicationsScreen
  app/applications/page.tsx             NEW
  app/bn/applications/page.tsx          NEW
  test/applications-api.test.ts         NEW
  test/applications-screen.test.ts      NEW
  test/applications-source.test.ts      NEW
  test/shell-context.test.ts            + 1 test
  e2e/profile/applications/applications-world.ts   NEW
  e2e/profile/applications/list.spec.ts            NEW
  e2e/profile/applications/a11y.spec.ts            NEW
  e2e/profile/applications/session.spec.ts         NEW
```

Task order: Tasks 1, 2 and 4 are independent. Task 3 needs Tasks 1 and 2. Task 5 needs Tasks 1 and 4. Task 6 needs all.

Shared values of the tests (from the test-case file): `T1` = `2024-03-10T06:30:00.000Z`; `NOW` = `2024-03-10T09:30:00.000Z` (`T1` + 3 h); `LAST` = `2024-04-05T18:29:59.999Z`; `AFTER` = `2024-04-05T18:30:00.000Z`; `MID` = `2024-03-09T18:30:00.000Z`; `CONF(code)` = `/drives/<code>/apply?section=submitted`.

---

### Task 1: `nextActionOf` and the answer check (`@prb/summary`)

**Files:**

- Create: `packages/summary/src/next-action.ts`, `packages/summary/src/applications-response.ts`
- Modify: `packages/summary/package.json` (exports), `packages/summary/src/index.ts`
- Test: `packages/summary/test/next-action.unit.test.ts`, `packages/summary/test/applications-response.unit.test.ts`

**Interfaces:**

```ts
// packages/summary/src/next-action.ts  (no import)
export interface NextActionInput {
  driveCode: string;
  state: string | null;
  paymentState: string | null;
  windowOpen: boolean;
  pdfHref: string | null;
}
export type NextAction =
  | { kind: 'continue'; href: string }
  | { kind: 'download'; href: string }
  | { kind: 'pay'; inactive: true }
  | { kind: 'none' };
/** `/drives/<code>/apply` */
export function applicationHref(driveCode: string): string;
/** `/drives/<code>/apply?section=submitted` */
export function confirmationHref(driveCode: string): string;
export function nextActionOf(input: NextActionInput): NextAction;

// packages/summary/src/applications-response.ts  (imports: zod, ./next-action.js)
export interface ApplicationListItem {
  driveCode: string;
  names: { en: string; bn: string };
  applicationNo: string | null;
  state: string | null;
  paymentState: string | null;
  changedAt: string; // ISO date-time with an offset or Z
  nextAction: NextAction;
}
export interface ApplicationsResponse {
  applications: ApplicationListItem[];
}
/** The answer, or `null` when it has another shape. */
export function parseApplicationsResponse(value: unknown): ApplicationsResponse | null;
```

- [ ] **Step 1: Write the failing tests of `nextActionOf`** in `test/next-action.unit.test.ts`. Import from `../src/next-action.js`. Use `toStrictEqual` for each output.

  - `TC-R1-23-01 a draft in an open window gives continue`: input `{ driveCode: 'wbp_si_2024', state: 'draft', paymentState: null, windowOpen: true, pdfHref: null }` -> `{ kind: 'continue', href: '/drives/wbp_si_2024/apply' }`.
  - `TC-R1-23-02 submitted and not_required gives download to the confirmation page`: `{ driveCode: 'wbp_cons_2024', state: 'submitted', paymentState: 'not_required', windowOpen: true, pdfHref: null }` -> `{ kind: 'download', href: '/drives/wbp_cons_2024/apply?section=submitted' }`. Also `expect(out.kind).not.toBe('pay')`.
  - `TC-R1-23-03 submitted and paid gives the same download`: the input of -02 with `paymentState: 'paid'` -> the output of -02.
  - `TC-R1-23-04 the PDF link when it exists`: the input of -02 with `pdfHref: '/drives/wbp_cons_2024/application/pdf'` -> `{ kind: 'download', href: '/drives/wbp_cons_2024/application/pdf' }`. With `pdfHref: ''` -> the output of -02. `R1-23 P3`: with `pdfHref: '//evil.example/x'` and with `pdfHref: 'https://evil.example/x'` -> the output of -02.
  - `TC-R1-23-05 submitted and pending gives an inactive pay with no href`: `{ driveCode: 'kp_cons_2024', state: 'submitted', paymentState: 'pending', windowOpen: false, pdfHref: null }` -> `{ kind: 'pay', inactive: true }`; `expect('href' in out).toBe(false)`. The same output with `windowOpen: true`.
  - `TC-R1-23-06 a draft in a closed window gives none`: the input of -01 with `windowOpen: false` -> `{ kind: 'none' }`.
  - `TC-R1-23-08 a submitted application keeps download after the close`: the input of -02 with `windowOpen: false` -> the output of -02.
  - `TC-R1-23-09 an unknown state or payment state gives none`: `it.each` on the pairs `['held', 'not_required']`, `['submitted', null]`, `['submitted', 'failed']`, `[null, null]`, `['', '']`, `['SUBMITTED', 'not_required']`, `['submitted', 'NOT_REQUIRED']`, with `windowOpen: true` and with `windowOpen: false` -> no throw, `{ kind: 'none' }`.
  - `TC-R1-23-10 (pure) the same input gives equal outputs and the input does not change`: call 2 times with `Object.freeze(input)`; `toStrictEqual`; the 2 outputs are not the same object.

- [ ] **Step 2: Write the failing tests of the answer check** in `test/applications-response.unit.test.ts`. Import from `../src/applications-response.js`.

  - `R1-23 L4 a good answer passes and an unknown key is dropped`: `{ applications: [ITEM] }` with `ITEM` = the `R1` entry of TC-R1-23-11 plus `extra: 1` -> the entry without `extra`. An item with `state: 'held'`, `paymentState: null`, `applicationNo: null`, `nextAction: { kind: 'none' }` passes.
  - `R1-23 L4 another shape gives null`: `{ items: [] }`; `{ applications: [{ driveCode: 'x' }] }`; `changedAt: '10 March'`; `nextAction: { kind: 'open' }`; `nextAction: { kind: 'download' }` (no `href`); `nextAction: { kind: 'continue', href: 'https://evil.example' }`; `nextAction: { kind: 'continue', href: '//evil.example' }`; `names: { en: 'A' }` -> `null` for each.

- [ ] **Step 3: Run the tests and see them fail.**

  Run: `pnpm --filter @prb/summary exec vitest run test/next-action.unit.test.ts test/applications-response.unit.test.ts`
  Expected: FAIL, the modules `../src/next-action.js` and `../src/applications-response.js` do not exist.

- [ ] **Step 4: Commit.** `git commit -m "test(red): TC-R1-23-01 to -06, -08, -09, -10 (pure), R1-23 L4 answer check"`

- [ ] **Step 5: Write `next-action.ts`.**

```ts
const COMPLETE_PAYMENT: readonly string[] = ['not_required', 'paid'];

export function applicationHref(driveCode: string): string {
  return `/drives/${encodeURIComponent(driveCode)}/apply`;
}

export function confirmationHref(driveCode: string): string {
  return `${applicationHref(driveCode)}?section=submitted`;
}

// A path of the portal: it starts with 1 slash.
function portalPath(value: string | null): string | null {
  return value !== null && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

export function nextActionOf(input: NextActionInput): NextAction {
  const { driveCode, state, paymentState, windowOpen, pdfHref } = input;
  if (state === 'draft') {
    return windowOpen ? { kind: 'continue', href: applicationHref(driveCode) } : { kind: 'none' };
  }
  if (state !== 'submitted' || paymentState === null) return { kind: 'none' };
  if (COMPLETE_PAYMENT.includes(paymentState)) {
    return { kind: 'download', href: portalPath(pdfHref) ?? confirmationHref(driveCode) };
  }
  // No payment now (owner decision of 2026-12-15): the action is text only.
  if (paymentState === 'pending') return { kind: 'pay', inactive: true };
  return { kind: 'none' };
}
```

- [ ] **Step 6: Write `applications-response.ts`.** Zod schema (pattern of `packages/eligibility/src/response.ts`): `localText = z.object({ en: z.string(), bn: z.string() })`; `portalHref = z.string().regex(/^\/(?!\/)/)`; `nextAction = z.discriminatedUnion('kind', [z.object({ kind: z.literal('continue'), href: portalHref }), z.object({ kind: z.literal('download'), href: portalHref }), z.object({ kind: z.literal('pay'), inactive: z.literal(true) }), z.object({ kind: z.literal('none') })])`; item = `z.object({ driveCode: z.string(), names: localText, applicationNo: z.string().nullable(), state: z.string().nullable(), paymentState: z.string().nullable(), changedAt: z.iso.datetime({ offset: true }), nextAction })`; `parseApplicationsResponse` uses `safeParse` and gives `null` on failure.

- [ ] **Step 7: Add the exports.** In `packages/summary/package.json` `exports`, after `"."`:

```json
"./next-action": { "types": "./dist/next-action.d.ts", "default": "./dist/next-action.js" },
"./applications-response": { "types": "./dist/applications-response.d.ts", "default": "./dist/applications-response.js" }
```

In `src/index.ts` add: `export { applicationHref, confirmationHref, nextActionOf } from './next-action.js'; export type { NextAction, NextActionInput } from './next-action.js'; export { parseApplicationsResponse } from './applications-response.js'; export type { ApplicationListItem, ApplicationsResponse } from './applications-response.js';`

- [ ] **Step 8: Run the tests and see them pass.**

  Run: `pnpm --filter @prb/summary exec vitest run test/next-action.unit.test.ts test/applications-response.unit.test.ts && pnpm --filter @prb/summary run build && pnpm --filter @prb/summary run lint && pnpm --filter @prb/summary run typecheck`
  Expected: PASS.

- [ ] **Step 9: Commit.** `git commit -m "feat(summary): next action of an application and the check of the applications answer (R1-23)"`

---

### Task 2: The reader of the candidate rows (`@prb/summary`)

**Files:**

- Create: `packages/summary/src/applications-read.ts`
- Modify: `packages/summary/src/index.ts`
- Test: `packages/summary/test/applications-read.test.ts`

**Interfaces:**

```ts
// packages/summary/src/applications-read.ts
import { sql, type Kysely, type Transaction } from 'kysely';
export interface CandidateApplicationRow {
  driveCode: string;
  applicationNo: string;
  applicationState: string | null;
  paymentState: string | null;
  changedAt: Date;
}
/** The rows of the candidate with deleted false: changed_at descending, then drive_code in "C" order.
 *  `db`: prb_central as prb_app. 1 statement, no lock. */
export function readCandidateApplications(
  db: Kysely<unknown> | Transaction<unknown>,
  candidateId: string,
): Promise<CandidateApplicationRow[]>;
```

- [ ] **Step 1: Write the failing tests** in `test/applications-read.test.ts`. Use `startSummaryWorld` of `./support/world.js` and the hooks of `test/read.test.ts` (start in `beforeAll`, stop in `afterAll`). Read with a Kysely of `prb_app` on `prb_central`, as `read.test.ts` does. Seed the rows as the superuser with no trigger (`world.guardOff('prb_central', ...)` of the audit world), with the drive codes `F1` and `F2` of `@prb/test-world`. Seed statement (parameters only): `insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7, $8, $9)`. Before each test: `delete from public.candidate_summary` (superuser, no trigger).

  - `TC-R1-23-12 (reader) gives only the rows of the candidate that are not deleted`: rows: (`F1`, 1, `cand-a`, `AA000001`, `submitted`, `not_required`, `T1`), (`F2`, 1, `cand-a`, `BB000001`, `draft`, null, `T1` + 2 h), (`F1`, 2, `cand-b`, `AA000002`, `submitted`, `not_required`, `T1`), (`F2`, 3, null, `BB000003`, `submitted`, `pending`, `T1`, deleted true). `readCandidateApplications(db, 'cand-a')` -> exactly 2 rows: `[{ driveCode: F2, applicationNo: 'BB000001', applicationState: 'draft', paymentState: null, changedAt: new Date(T1 + 2 h) }, { driveCode: F1, applicationNo: 'AA000001', applicationState: 'submitted', paymentState: 'not_required', changedAt: new Date(T1) }]` (`toStrictEqual`). `readCandidateApplications(db, 'cand-none')` -> `[]`.
  - `TC-R1-23-16 (reader) the order is changed_at descending, then drive_code`: 2 rows of `cand-a` with the same `changed_at`, in `F1` and `F2` -> the row of the code that is lower in code-point order is first. A third seed with a later `changed_at` (other candidate ID `cand-c`, 2 rows with different times) -> the later row is first.
  - `TC-R1-23-10 (reader) a candidate ID with SQL text is a value`: `readCandidateApplications(db, "x' or '1'='1")` -> `[]`, no error; the table still has its rows.
  - `TC-R1-23-17 (reader) a read changes no row`: the `version` and `copied_at` of each row and the counts of `audit_event` and `audit_change` of `prb_central` are equal before and after 3 reads.

- [ ] **Step 2: Run and see the failure.**

  Run: `pnpm --filter @prb/summary exec vitest run test/applications-read.test.ts`
  Expected: FAIL, `../src/applications-read.js` does not exist (or `readCandidateApplications` is not exported).

- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-23-10, -12, -16, -17 (reader)"`

- [ ] **Step 4: Write `applications-read.ts`.**

```ts
export async function readCandidateApplications(
  db: Kysely<unknown> | Transaction<unknown>,
  candidateId: string,
): Promise<CandidateApplicationRow[]> {
  const result = await sql<{
    drive_code: string;
    application_no: string;
    application_state: string | null;
    payment_state: string | null;
    changed_at: Date;
  }>`select s.drive_code, s.application_no, s.application_state, s.payment_state, s.changed_at
    from public.candidate_summary s
    where s.candidate_id = ${candidateId} and not s.deleted
    order by s.changed_at desc, s.drive_code collate "C"`.execute(db);
  return result.rows.map((row) => ({
    driveCode: row.drive_code,
    applicationNo: row.application_no,
    applicationState: row.application_state,
    paymentState: row.payment_state,
    changedAt: row.changed_at,
  }));
}
```

In `src/index.ts` add: `export { readCandidateApplications } from './applications-read.js'; export type { CandidateApplicationRow } from './applications-read.js';`

- [ ] **Step 5: Run the package tests.**

  Run: `pnpm --filter @prb/summary test`
  Expected: PASS, line coverage 80 % or more.

- [ ] **Step 6: Commit.** `git commit -m "feat(summary): read the summary rows of a candidate (R1-23)"`

---

### Task 3: `GET /candidate/v1/applications` (`apps/api`)

**Files:**

- Create: `apps/api/src/applications/application-item.ts`, `applications.service.ts`, `applications.controller.ts`, `applications.module.ts`
- Modify: `apps/api/src/groups.ts`
- Test: `apps/api/test/applications-world.ts`, `application-item.unit.test.ts`, `applications.test.ts`, `applications-access.test.ts`, `applications-copy.test.ts`, `packages/repo-tests/src/applications-source.test.ts`

**Interfaces (existing, do not change):**

- `sessionOf(req: Request): RequestSession` and `sessionAccountOf(deps: { db: Kysely<unknown>; sessions: SessionStore }, req: Request): Promise<SessionAccount>` of `apps/api/src/account/request.ts`.
- `listReadyDrives(db: QueryExecutorProvider): Promise<ReadyDrive[]>` (`{ driveCode, version }`) and `readConfigVersion(db: QueryExecutorProvider, driveCode: string, version: number): Promise<ReadVersionResult>` of `@prb/drive-config/read`. On `ok: true` the result has `facts: DriveFacts` with `names`, `opensAtInstant`, `closesAtInstant`.
- `windowOf(facts: Pick<DriveFacts, 'opensAtInstant' | 'closesAtInstant'>, now: Date): 'open' | 'upcoming' | 'closed'` of `@prb/eligibility`.
- `ACCOUNT_RUNTIME` (`AccountRuntime`: `db`, `sessions`, `now()`), `LOGGER` and `requestIdOf` of `@prb/http`, `errorFields` of `@prb/audit`.
- Test worlds: `useDriveListWorld`, `setClock`, `bare(w, c, dob)`, `seedVersion`, `expectNothingWritten`, `driveFile` of `apps/api/test/drive-list-world.ts`; `useSubmitWorld`, `draftD4`, `submit`, `B0` of `apps/api/test/submit-world.ts`; `expectError`, `records`, `eventsOf`, `randomToken`, `SESSION_COOKIE`, `IPA`, `UA`, `ORIGIN` of `apps/api/test/account-world.ts`.

**Interfaces (new):**

```ts
// apps/api/src/applications/application-item.ts
export type DriveInfo = Pick<DriveFacts, 'names' | 'opensAtInstant' | 'closesAtInstant'>;
/** 1 entry of the answer. `drive` undefined: the drive code is the name and the window is closed. */
export function applicationItemOf(
  row: CandidateApplicationRow,
  drive: DriveInfo | undefined,
  now: Date,
): ApplicationListItem;

// apps/api/src/applications/applications.service.ts
@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}
  /** Throws UnauthorizedException (no session or no account), InternalServerErrorException. */
  list(req: Request): Promise<ApplicationsResponse>;
}

// apps/api/src/applications/applications.controller.ts
@Controller('candidate/v1/applications')
export class ApplicationsController {
  /* @Get() list; @Post() @Put() @Patch() @Delete() -> NotFoundException */
}
```

**Test world `apps/api/test/applications-world.ts`:**

```ts
export const APPLICATIONS = '/candidate/v1/applications';
export const NOW = '2024-03-10T09:30:00.000Z';
export const CONF = (code: string): string => `/drives/${code}/apply?section=submitted`;
export interface SummarySeed {
  driveCode: string;
  applicationId: number;
  candidateId: string | null;
  applicationNo: string;
  state: string | null;
  paymentState: string | null;
  changedAt: string;
  version?: number; // default 1
  deleted?: boolean; // default false
}
/** useDriveListWorld() and, before each test, `delete from public.candidate_summary` (guardOff). */
export function useApplicationsWorld(): () => ProfileWorld;
/** The rows, as the superuser with no trigger (w.pg.guardOff('prb_central', ...)); parameters only. */
export function seedSummary(w: ProfileWorld, rows: readonly SummarySeed[]): Promise<void>;
/** GET APPLICATIONS. */
export function apps(c: ApiApp, cookie: string | undefined): Promise<request.Response>;
/** R1 to R5 of the test-case file for the 2 account IDs. R3 has applicationNo 'WS-DRAFT-0001'. */
export function rows(p1: string, p3: string): Record<'R1' | 'R2' | 'R3' | 'R4' | 'R5', SummarySeed>;
/** All columns of the summary rows, ordered by drive_code and application_id (superuser). */
export function summaryRows(w: ProfileWorld): Promise<Row[]>;
```

`rows`: `R1` (`wbp_cons_2024`, 1, p1, `WC000001`, `submitted`, `not_required`, `T1`); `R2` (`kp_cons_2024`, 7, p1, `KC000007`, `submitted`, `pending`, `T1` + 1 h); `R3` (`wbp_si_2024`, 1, p1, `WS-DRAFT-0001`, `draft`, null, `T1` + 2 h); `R4` (`wbp_cons_2024`, 2, p3, `WC000002`, `submitted`, `not_required`, `T1`); `R5` (`wbp_si_2024`, 3, null, `WS000003`, `submitted`, `pending`, `T1`, deleted true). Each test starts with `setClock(w, NOW)`, `const c = await w.c()`, then `bare(w, c, '1995-06-15')` for each account (`bare` gives the name `ANANYA MONDAL`; a profile is not necessary).

- [ ] **Step 1: Write the failing unit tests** in `apps/api/test/application-item.unit.test.ts`. The facts come from `loadDriveConfigText(await readFile(driveFile('wbp_cons_2024'), 'utf8'))` of `@prb/drives` (fail the test if `ok` is false).

  - `TC-R1-23-07 the last moment of the window`: row `{ driveCode: 'wbp_cons_2024', applicationNo: 'X', applicationState: 'draft', paymentState: null, changedAt: new Date(T1) }`. `windowOf(facts, new Date(LAST))` is `'open'` and `applicationItemOf(row, facts, new Date(LAST)).nextAction` is `{ kind: 'continue', href: '/drives/wbp_cons_2024/apply' }`. `windowOf(facts, new Date(AFTER))` is `'closed'` and the action is `{ kind: 'none' }`. Use `vi.useFakeTimers()` with the system time `2030-01-01T00:00:00Z` for the whole test: the results do not change (the time comes from the input).
  - `R1-23 P6 the entry of a row`: a submitted row with `changedAt: new Date(T1)` -> `{ driveCode, names: facts.names, applicationNo: 'WC000001', state: 'submitted', paymentState: 'not_required', changedAt: '2024-03-10T06:30:00.000Z', nextAction: { kind: 'download', href: CONF } }` (`toStrictEqual`). A draft row -> `applicationNo: null`. `drive` undefined -> `names: { en: 'wbp_cons_2024', bn: 'wbp_cons_2024' }` and, for a draft, `nextAction: { kind: 'none' }`. A row with state `held` keeps its `applicationNo`.

- [ ] **Step 2: Write the failing integration tests** in `apps/api/test/applications.test.ts` (`const world = useApplicationsWorld()`).

  - `TC-R1-23-11 the applications of the session`: seed `R1`, `R2`. `apps(c, p1.cookie)` -> 200, `content-type` `application/json; charset=utf-8`, `cache-control` `no-store`. `body.applications` has 2 entries. The `wbp_cons_2024` entry `toStrictEqual` `{ driveCode: 'wbp_cons_2024', names: (await driveJson('wbp_cons_2024')).names, applicationNo: 'WC000001', state: 'submitted', paymentState: 'not_required', changedAt: '2024-03-10T06:30:00.000Z', nextAction: { kind: 'download', href: CONF('wbp_cons_2024') } }`. The `kp_cons_2024` entry: `applicationNo: 'KC000007'`, `nextAction: { kind: 'pay', inactive: true }`. `names.bn` equals `names.bn.normalize('NFC')`. `parseApplicationsResponse(res.body)` is not `null`.
  - `TC-R1-23-12 no row of another candidate and no deleted row`: seed `R1` to `R5`. 200 with exactly 3 entries. `applicationNo` values: `['WC000001', 'KC000007', null]` as a set. The `wbp_si_2024` entry: `state: 'draft'`, `applicationNo: null`, `nextAction: { kind: 'continue', href: '/drives/wbp_si_2024/apply' }`. `res.text` does not contain `WC000002`, `WS000003`, `WS-DRAFT-0001` or `p3.id`.
  - `TC-R1-23-16 the order of the list`: seed `R1`, `R2`, `R3` and (`kp_si_2023`, 9, p1, `KS000009`, `submitted`, `not_required`, `T1` + 1 h). `driveCode` values in order: `['wbp_si_2024', 'kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024']`.
  - `TC-R1-23-17 a read changes no data; only GET has a result`: seed `R1`, `R2`. `const before = await summaryRows(w)`. Inside `expectNothingWritten(w, ...)`: 3 `apps` calls give 200 and equal `res.text`; for each of `post`, `put`, `patch`, `delete` on `APPLICATIONS` with the Origin `ORIGIN` and the cookie -> `expectError(res, 404, 'not_found')`, and with the Origin `https://evil.example.test` -> `expectError(res, 403, 'forbidden')` (the request shape of TC-R1-13-30). After: `summaryRows(w)` `toStrictEqual` `before` (thus `version` and `copied_at` are the same). `w.auditCounts()` before the 3 reads equals `w.auditCounts()` after.
  - `TC-R1-23-19 an unknown state does not break the answer`: seed `R1` with `state: 'held'`, `version: 2`. 200; the entry has `state: 'held'`, `applicationNo: 'WC000001'`, `nextAction: { kind: 'none' }`.
  - `TC-R1-23-20 no drive database is read`: seed `R1`, `R2`, `R3`. As the superuser with no trigger: `update public.drive_database set host = '127.0.0.1', port = 1` (keep the old values and put them back in `finally`). `apps` -> 200 with the 3 entries of TC-R1-23-12, the names of the 3 drive files, and the `wbp_si_2024` action `continue` (the window comes from the configuration). No log line has the event `applications_failed`.
  - `TC-R1-23-21 an error of the central database gives no detail`: seed `R1`. `await w.central((client) => client.query('revoke select on candidate_summary from prb_app'))`; in `finally` grant it again. `apps` -> `expectError(res, 500, 'internal_error')`, `cache-control` `no-store`. `res.text` does not contain `candidate_summary`, `select`, `permission`, `prb_app`, `localhost`, `127.0.0.1`, `at ` or `WC000001`. `eventsOf(c, 'applications_failed')` has 1 line.
  - `TC-R1-23-22 no candidate value in a log`: seed `R1`, `R2`. Record `const mark = c.logs.lines.length` after the log-in. Then `apps` (200), and `apps` with the `select` right revoked (500, as TC-R1-23-21). `const text = c.logs.lines.slice(mark).join('\n')`. `text` does not contain `WC000001`, `KC000007`, `ANANYA MONDAL`, `p1.mobile`, `p1.email` or `p1.id`. The line `applications_failed` has only the keys of the logger base plus `event`, `errorName`, `errorCode` (optional) and `requestId` (assert: no key `accountId`).
  - `R1-23 L1 a drive with no readable published configuration still shows`: `await seedVersion(w, { code: 't_gone_2024', version: 1, publish: false })`; seed (`t_gone_2024`, 1, p1, `TG-DRAFT-0001`, `draft`, null, `T1`) and `R1`. 200 with 2 entries; the `t_gone_2024` entry has `names: { en: 't_gone_2024', bn: 't_gone_2024' }` and `nextAction: { kind: 'none' }`; the `R1` entry is complete. `eventsOf(c, 'applications_drive_config_unreadable')` has exactly 1 line, with `driveCode: 't_gone_2024'` and no key `accountId`.
  - `R1-23 L1 no application gives an empty list`: no seed -> `res.text` is `{"applications":[]}`.

- [ ] **Step 3: Write the failing access tests** in `apps/api/test/applications-access.test.ts` (`useApplicationsWorld()`).

  - `TC-R1-23-13 no session gives 401 with no row value`: seed `R1`. Inside `expectNothingWritten`: (a) no cookie; (b) `${SESSION_COOKIE}=${randomToken()}`; (c) a session after `DELETE /candidate/v1/session`; (d) `Authorization: Bearer <token>` with no cookie; (e) the session of `p1` after `setClock(w, new Date(Date.parse(NOW) + 1801_000).toISOString())` (expired). Each: `expectError(res, 401, 'unauthorized')`, `cache-control` `no-store`, and `res.text` does not contain `WC000001`, `wbp_` or `kp_`.
  - `TC-R1-23-14 the account comes only from the session`: seed `R1`, `R4`. `c.send('get', `${APPLICATIONS}?candidateId=${p3.id}`, { cookie: p1.cookie })`, then `request(c.server).get(APPLICATIONS).set('X-Forwarded-For', IPA).set('User-Agent', UA).set('Cookie', p1.cookie).set('X-Candidate-Id', p3.id)`. Each: 200, `applicationNo` values `['WC000001']`, and `res.text` does not contain `WC000002`.
  - `TC-R1-23-15 a staff session gives 401`: seed `R1`. Make a staff session as `draft-access.test.ts` (g): `const m = await w.m(); const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false }); const staff = await sessions.create(id, await sessions.generation(id))`. `apps(c, `__Host-prb_staff=${staff.token}`)` -> `expectError(res, 401, 'unauthorized')`; no `WC000001` in `res.text`. Also: `apps(m, p1.cookie)` (the admin group) -> `expectError(res, 404, 'not_found')`.

- [ ] **Step 4: Write the failing concurrency test** in `apps/api/test/applications-copy.test.ts` (`const world = useSubmitWorld()`; `APPLICATIONS` and `apps` from `applications-world.ts`).

  - `TC-R1-23-18 a read during the summary copy gives 1 version of the row`: `setClock(w, T1)`; `const p1 = await draftD4(w, c)`; the submit gives 200 (`submit(c, p1.cookie, 'wbp_cons_2024', B0(p1.version))`); `await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger })` with a silent logger. `entryOf(row)` = `{ paymentState: row.payment_state, changedAt: new Date(row.changed_at).toISOString(), kind: row.payment_state === 'pending' ? 'pay' : 'download' }`. For `i` from 1 to 20: read the summary row (`before`); as the superuser on the drive database (`withAdmin(w.pg, driveDb('wbp_cons_2024'), ...)`, the triggers run): `update public.application set payment_state = $1 where candidate_id = $2` with `paid` for an odd `i` and `pending` for an even `i`; then `const [res, copy] = await Promise.all([apps(c, p1.cookie), runSummaryCopy(...)])`; read the row (`after`). Assert: `res.status` is 200; the entry `{ paymentState, changedAt, kind: nextAction.kind }` `toStrictEqual` `entryOf(before)` or `entryOf(after)` (`expect([entryOf(before), entryOf(after)]).toContainEqual(got)`); `applicationNo` is `WC24000001`; the copy entry of `wbp_cons_2024` has `status: 'copied'` and `written: 1`. After the loop the row has `version` 21.
  - If a trigger of the drive database refuses the superuser update, the builder sets `prb.actor_id` and `prb.reason` in that transaction (as `world.badAadhaar` of the e2e world does) and writes this in the PR body. The builder does not replace the real copy with a direct central write without a note in the PR body.

- [ ] **Step 5: Write the failing source test** in `packages/repo-tests/src/applications-source.test.ts` (helpers `sourcesOf`, `text`, `importsOf` as in `drive-list-source.test.ts`).

  - `TC-R1-23-10 the next-action module has no database and no clock; the reader builds no SQL text; the route reads no drive database`:
    - `packages/summary/src/next-action.ts`: `importsOf(...)` is `[]`; the text has no `new Date(`, `Date.now(`, `process.`, `sql`.
    - `packages/summary/src/applications-response.ts`: `importsOf(...)` sorted is `['./next-action.js', 'zod']`.
    - `packages/summary/src/applications-read.ts`: `importsOf(...)` is `['kysely']`; the text has no `sql.raw`, `sql.lit`, `sql.ref`, `sql.id`, `for update`, `for share`; it contains `s.candidate_id = ${candidateId}`, `not s.deleted` and `collate "C"`; it has exactly 1 match of `/sql</g`.
    - Each file of `sourcesOf('apps/api/src/applications')` (the list contains `applications.service.ts`): no import of `kysely`, `pg`, `@prb/db/connections` or a path that contains `drive-connections`; the text has no ``sql` ``, `sql.raw`, `DRIVE_CONNECTIONS`, `candidate_summary`, `drive_database`, `new Date(`, `Date.now(`, `accountId`, and none of the 4 drive codes of `drives/`.
    - `apps/api/src/groups.ts` has `ApplicationsModule` in the `candidate` list and not in the `admin` list (read the text between `candidate: [` and `admin: [`).

- [ ] **Step 6: Run and see the failures.**

  Run: `pnpm --filter @prb/summary run build && pnpm --filter api exec vitest run test/application-item.unit.test.ts test/applications.test.ts test/applications-access.test.ts test/applications-copy.test.ts; pnpm --filter ./packages/repo-tests exec vitest run src/applications-source.test.ts`
  Expected: FAIL. The unit test: the module `application-item.js` does not exist. The integration tests: `404` in place of `200` (no route). The source test: the folder `apps/api/src/applications` does not exist.

- [ ] **Step 7: Commit.** `git commit -m "test(red): TC-R1-23-07, -10 to -22, R1-23 L1"`

- [ ] **Step 8: Write `application-item.ts`.**

```ts
import type { DriveFacts } from '@prb/drives';
import { windowOf } from '@prb/eligibility';
import type { CandidateApplicationRow } from '@prb/summary';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { nextActionOf } from '@prb/summary/next-action';

export type DriveInfo = Pick<DriveFacts, 'names' | 'opensAtInstant' | 'closesAtInstant'>;

export function applicationItemOf(
  row: CandidateApplicationRow,
  drive: DriveInfo | undefined,
  now: Date,
): ApplicationListItem {
  const draft = row.applicationState === 'draft';
  return {
    driveCode: row.driveCode,
    names:
      drive === undefined
        ? { en: row.driveCode, bn: row.driveCode }
        : { en: drive.names.en, bn: drive.names.bn },
    // A draft has no application number (design §6.2).
    applicationNo: draft ? null : row.applicationNo,
    state: row.applicationState,
    paymentState: row.paymentState,
    changedAt: row.changedAt.toISOString(),
    nextAction: nextActionOf({
      driveCode: row.driveCode,
      state: row.applicationState,
      paymentState: row.paymentState,
      windowOpen: drive !== undefined && windowOf(drive, now) === 'open',
      pdfHref: null, // R1-17 gives the link of the application PDF.
    }),
  };
}
```

- [ ] **Step 9: Write the service.** The body of `list` (the structure of `DriveListService.list`):

```ts
async list(req: Request): Promise<ApplicationsResponse> {
  const requestId = requestIdOf(req);
  sessionOf(req); // No session gives 401 before the try block.
  try {
    const { account } = await sessionAccountOf(this.runtime, req);
    const now = this.runtime.now();
    const rows = await readCandidateApplications(this.runtime.db, account.id);
    if (rows.length === 0) return { applications: [] };
    const published = new Map(
      (await listReadyDrives(this.runtime.db)).map((ready) => [ready.driveCode, ready.version]),
    );
    const drives = new Map<string, DriveInfo>();
    for (const driveCode of new Set(rows.map((row) => row.driveCode))) {
      const version = published.get(driveCode);
      const read =
        version === undefined
          ? ({ ok: false, code: 'not_published' } as const)
          : await readConfigVersion(this.runtime.db, driveCode, version);
      if (read.ok) {
        drives.set(driveCode, read.facts);
        continue;
      }
      this.logger.warn(
        { event: 'applications_drive_config_unreadable', driveCode, code: read.code, requestId },
        'applications drive config unreadable',
      );
    }
    return {
      applications: rows.map((row) => applicationItemOf(row, drives.get(row.driveCode), now)),
    };
  } catch (error) {
    if (error instanceof HttpException) throw error;
    // No account ID and no row value (owner log rule).
    this.logger.error(
      { event: 'applications_failed', ...errorFields(error), requestId },
      'applications failed',
    );
    throw new InternalServerErrorException();
  }
}
```

The header comment of the file names the 2 log lines and says: central database only, no write, no audit row, the time from the service clock.

- [ ] **Step 10: Write the controller and the module** as `drive-list.controller.ts` and `drive-list.module.ts` (the same 4 handlers with `NotFoundException`; the same comment about LoginGuard). In `apps/api/src/groups.ts` add `import { ApplicationsModule } from './applications/applications.module.js';` and put `ApplicationsModule` after `ApplicationFilesModule` in `candidate`.

- [ ] **Step 11: Run the tests and see them pass.**

  Run: `pnpm --filter api exec vitest run test/application-item.unit.test.ts test/applications.test.ts test/applications-access.test.ts test/applications-copy.test.ts test/drive-list.test.ts && pnpm --filter ./packages/repo-tests exec vitest run && pnpm --filter api run lint && pnpm --filter api run typecheck`
  Expected: PASS.

- [ ] **Step 12: Commit.** `git commit -m "feat(api): GET /candidate/v1/applications from the candidate summary (R1-23)"`

---

### Task 4: The texts (`packages/ui/i18n`)

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/test/support/i18n-keys.ts`, `packages/ui/test/i18n-r1-16.test.ts`, `i18n-r1-58.test.ts`, `i18n-r1-59.test.ts`, `i18n-r1-60.test.ts`
- Test: `packages/ui/test/i18n-r1-23.test.ts`

The 11 new keys (add them at the end of each file, in this order; the Bengali values are drafts; write each value in NFC):

| Key                            | `en`                                                             | `bn` (draft)                                             |
| ------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------- |
| `applications.intro`           | Your applications in each recruitment drive, with the next step. | প্রতিটি নিয়োগে আপনার আবেদন এবং পরবর্তী ধাপ এখানে দেখা যায়। |
| `applications.state.draft`     | Draft – not submitted                                            | খসড়া – জমা দেওয়া হয়নি                                    |
| `applications.state.complete`  | Submitted – complete                                             | জমা দেওয়া হয়েছে – সম্পূর্ণ                                  |
| `applications.state.feeDue`    | Submitted – fee not paid                                         | জমা দেওয়া হয়েছে – ফি দেওয়া হয়নি                          |
| `applications.state.other`     | In process                                                       | প্রক্রিয়াধীন                                               |
| `applications.action.continue` | Continue the application                                         | আবেদন চালিয়ে যান                                         |
| `applications.action.download` | Download the application                                         | আবেদন ডাউনলোড করুন                                        |
| `applications.changed`         | Last change: {date}                                              | শেষ পরিবর্তন: {date}                                      |
| `applications.empty.title`     | You have no applications yet.                                    | আপনার এখনও কোনো আবেদন নেই।                               |
| `applications.empty.body`      | When you start an application, it shows here.                    | আপনি একটি আবেদন শুরু করলে তা এখানে দেখা যাবে।              |
| `applications.empty.action`    | See the advertisements                                           | বিজ্ঞপ্তিগুলি দেখুন                                          |

- [ ] **Step 1: Record the hash of `main`.** Before a change of the 2 files, calculate for each language `sha256(JSON.stringify(Object.entries(messages)))` (the function of `i18n-r1-16.test.ts`) and keep the 2 values as `MAIN_SHA256` of the new test.

- [ ] **Step 2: Write the failing test** `packages/ui/test/i18n-r1-23.test.ts` (the structure of `i18n-r1-16.test.ts`). Add `export const R1_23_KEYS: readonly string[] = [...]` (the 11 keys, in the order of the table) to `test/support/i18n-keys.ts`.

  - `TC-R1-23-29 (keys) the keys and values of main do not change`: for `en` and `bn`, the hash of the entries without `R1_23_KEYS` equals `MAIN_SHA256[lang]`. `checkTranslations(en, bn)` is `[]`.
  - `TC-R1-23-29 (keys) each text of the item is in en.json and bn.json`: `new Set(R1_23_KEYS).size` is 11. Each key of `R1_23_KEYS` and each used key (`nav.applications`, `nav.adverts`, `nav.dashboard`, `nav.admit`, `submitted.number`, `submitted.pay`, `submitted.payNote`, `card.notSubmitted`) has a value in both files. The exact `en` values of the table (`toBe` for each of the 11). `bn['nav.applications']` is `আমার আবেদন`.
  - `TC-R1-23-29 (keys) the bn texts are Bengali and in NFC`: for each key of `R1_23_KEYS`: the value matches `/[ঀ-৿]/`; the value without `{date}` has no Latin letter; `value === value.normalize('NFC')`; the `{date}` placeholder is in `bn` when it is in `en`.
  - `R1-23 L6 no text of the item has a code, a status number or the word Error`: each `en` value does not match `/\b(4\d\d|5\d\d)\b|_|Error/`.

- [ ] **Step 3: Run and see the failure.**

  Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-23.test.ts`
  Expected: FAIL, the 11 keys have no value.

- [ ] **Step 4: Commit.** `git commit -m "test(red): TC-R1-23-29 (keys)"`

- [ ] **Step 5: Add the 11 keys** to `en.json` and `bn.json`. Then, in each of the 4 older tests, add `R1_23_KEYS` to the list of the later keys that the hash leaves out: `i18n-r1-58.test.ts` and `i18n-r1-59.test.ts` (`LATER = [..., ...R1_23_KEYS]`), `i18n-r1-60.test.ts` and `i18n-r1-16.test.ts` (the filter also has `&& !R1_23_KEYS.includes(key)`). No other line of these 4 tests changes. List these 4 files in the PR body as "changed existing tests".

- [ ] **Step 6: Run all tests of the package.**

  Run: `pnpm --filter @prb/ui test`
  Expected: PASS. If another test of the package pins the full key list, add the keys there in the same way and list the file in the PR body.

- [ ] **Step 7: Commit.** `git commit -m "feat(ui): the texts of My applications in English and Bengali (R1-23)"`

---

### Task 5: The portal page

**Files:**

- Create: `apps/portal/lib/application-paths.ts`, `apps/portal/components/applications/state-text.ts`, `ApplicationItemCard.tsx`, `ApplicationsScreen.tsx`, `apps/portal/app/applications/page.tsx`, `apps/portal/app/bn/applications/page.tsx`
- Modify: `apps/portal/package.json` (+ `"@prb/summary": "workspace:*"` in `dependencies`; run `pnpm install`), `apps/portal/lib/candidate-api.server.ts`, `apps/portal/lib/shell-context.ts`
- Test: `apps/portal/test/applications-api.test.ts`, `applications-screen.test.ts`, `applications-source.test.ts`, `shell-context.test.ts` (1 new test)

**Interfaces:**

```ts
// lib/candidate-api.server.ts
/** GET /candidate/v1/applications (R1-23): the applications of the candidate summary. */
export async function loadApplications(
  sessionToken: string | undefined,
): Promise<Loaded<ApplicationsResponse>>;

// lib/application-paths.ts
/** `/log-in?returnTo=%2Fapplications`, `/bn/log-in?returnTo=%2Fbn%2Fapplications`. */
export function applicationsLogInHref(lang: Lang): string;
/** The link of a next action in the language: languageHref(href, lang). */
export function actionHref(href: string, lang: Lang): string;

// components/applications/state-text.ts
export function stateKeyOf(state: string | null, paymentState: string | null): MessageKey;
export function stateToneOf(
  state: string | null,
  paymentState: string | null,
): 'neutral' | 'success' | 'warning' | 'info';

// components/applications/ApplicationsScreen.tsx  (server component, no 'use client')
/** The page /applications or /bn/applications. No session: redirect(applicationsLogInHref(lang)). */
export async function applicationsPage(lang: Lang): Promise<ReactElement>;
export function ApplicationsScreen(props: {
  lang: Lang;
  applications: readonly ApplicationListItem[];
}): ReactElement;

// components/applications/ApplicationItemCard.tsx
export function ApplicationItemCard(props: { lang: Lang; item: ApplicationListItem }): ReactElement;
```

`stateKeyOf`: `draft` -> `applications.state.draft`; `submitted` with `not_required` or `paid` -> `applications.state.complete`; `submitted` with `pending` -> `applications.state.feeDue`; each other pair -> `applications.state.other`. `stateToneOf`: `neutral`, `success`, `warning`, `info` in the same order.

Card markup (classes that exist in `@prb/ui`; `React` writes each value as text):

```tsx
<article className="rb-card" aria-labelledby={headingId}>
  <div className="rb-card-body">
    <div className="rb-card-top">
      <h2 className="rb-h3 rb-h3-first" id={headingId}>
        {name}
      </h2>
      <span className={`rb-badge rb-badge-${stateToneOf(item.state, item.paymentState)}`}>
        {t(lang, stateKeyOf(item.state, item.paymentState))}
      </span>
    </div>
    <p className="rb-card-meta">
      {item.applicationNo === null ? (
        t(lang, 'card.notSubmitted')
      ) : (
        <>
          {`${t(lang, 'submitted.number')} `}
          <Identifier>{item.applicationNo}</Identifier>
        </>
      )}
    </p>
    <p className="rb-small rb-muted">
      {t(lang, 'applications.changed', { date: formatDateTime(item.changedAt, lang) })}
    </p>
  </div>
  {/* nextAction: continue or download */}
  <div className="rb-card-foot">
    <Button variant="primary" href={actionHref(item.nextAction.href, lang)}>
      {t(lang, key)}
      <span className="rb-sr"> {name}</span>
    </Button>
  </div>
  {/* nextAction: pay */}
  <div className="rb-card-foot">
    <Button variant="secondary" inactive describedBy={noteId}>
      {t(lang, 'submitted.pay')}
    </Button>
    <p id={noteId} className="rb-small">
      {t(lang, 'submitted.payNote')}
    </p>
  </div>
  {/* nextAction: none -> no rb-card-foot */}
</article>
```

`name` = `item.names[lang]`. `headingId` = `rb-app-${item.driveCode}`; `noteId` = `rb-app-pay-${item.driveCode}`. Use the default button size (a target of 44 px on a phone). `ApplicationsScreen`: `<PageHeader title={t(lang, 'nav.applications')} lead=... />` (the lead `applications.intro` only when the list is not empty); an empty list -> `<EmptyState title={t(lang, 'applications.empty.title')} body={t(lang, 'applications.empty.body')} action={{ label: t(lang, 'applications.empty.action'), href: languageHref(PORTAL_ROUTES.adverts, lang) }} />`; else `<div className="rb-stack">` with 1 card for each entry, in the given order, `key={item.driveCode}`. Prefer no new CSS. If a rule is necessary, put it in `packages/ui/src/styles/portal.css` with `.rb-portal` in each selector, and write it in the PR body.

- [ ] **Step 1: Write the failing tests of the loader** in `apps/portal/test/applications-api.test.ts` (the structure of `drives-api.test.ts`).

  - `R1-23 L7 no session gives unauthorized and calls nothing`: `loadApplications(undefined)` and `loadApplications('')` -> `{ status: 'unauthorized' }`; `fetch` is not called.
  - `R1-23 L7 sends only the session cookie with no-store to /candidate/v1/applications`: `fetch` is called with `'http://127.0.0.1:3104/candidate/v1/applications'` and `{ headers: { cookie: '__Host-prb_session=<TOKEN>' }, cache: 'no-store', signal: expect.any(AbortSignal) }`; the result is `{ status: 'ok', value: { applications: [] } }`.
  - `R1-23 L7 401 gives unauthorized; each other status throws`: 401 -> `unauthorized`; 500 -> rejects with `candidate_api_500`.
  - `R1-23 L4 an answer with another shape throws; it is not cast`: `{ applications: [{ driveCode: 'x' }] }` and `{ items: [] }` -> rejects with `candidate_api_bad_answer`.

- [ ] **Step 2: Write the failing tests of the page** in `apps/portal/test/applications-screen.test.ts` (`// @vitest-environment jsdom`; the mocks of `next/headers` and `next/navigation` of `drives-screen.test.ts`; `cleanup` in `afterEach`). Fixture entries: `E1` = the `wbp_cons_2024` entry of TC-R1-23-11 with `names: { en: 'WBP Constable / Lady Constable 2024', bn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪' }`; `E2` = the `kp_cons_2024` entry (`KC000007`, `pending`, `changedAt` `2024-03-10T07:30:00.000Z`, `{ kind: 'pay', inactive: true }`).

  - `TC-R1-23-23 1 card for each entry with the name, the number, the state, the last change and the action`: render `[E1, E2]`, `en`. 1 `h1` with the text `My applications`. 2 elements with the role `article`, in the given order (the `h2` texts). Card 1: the `h2` is the `en` name; the text `Application number`; `getByText('WC000001').className` is `rb-id`; the text `Submitted – complete`; the text `Last change: 10 March 2024, 12:00 pm`; 1 link whose text starts with `Download the application` and whose `href` is `/drives/wbp_cons_2024/apply?section=submitted`. No `table` element.
  - `TC-R1-23-24 the date is in Asia/Kolkata`: 1 entry with `changedAt: '2024-03-09T18:30:00.000Z'` -> the card contains `10 March 2024, 12:00 am` and does not contain `9 March`.
  - `TC-R1-23-25 Pay the fee is an inactive button with its reason`: render `[E2]`. `getByRole('button', { name: 'Pay the fee' })` has `aria-disabled="true"` and no `disabled` attribute; its `aria-describedby` is the id of an element with the text `Payment is not open yet.`. The card has no `a` element. `fireEvent.click(button)` gives `false` (default prevented) and `window.location.href` does not change. The card contains `Submitted – fee not paid`.
  - `TC-R1-23-26 no Pay the fee for a zero-fee application`: render `[E1]`. The card text does not contain `Pay the fee`, `Payment is not open yet.` or `₹`. No element with the role `button`.
  - `TC-R1-23-27 a closed drive with a draft has no action`: 1 entry `{ state: 'draft', paymentState: null, applicationNo: null, nextAction: { kind: 'none' } }` -> the card shows the drive name, `Not submitted yet` and `Draft – not submitted`; `queryAllByRole('button')` and `queryAllByRole('link')` inside the card are empty; no `.rb-card-foot`.
  - `TC-R1-23-28 an unknown state shows In process and no action`: an entry with `state: 'held'`, `paymentState: 'not_required'`, `nextAction: { kind: 'none' }`; a second render with `state: null`, `paymentState: null`. No throw. The card contains `In process`, does not contain `held`, and has no link and no button.
  - `TC-R1-23-29 the Bengali page`: render `[E1, E2]`, `bn`. The `h1` is `আমার আবেদন`. The `h2` of card 1 is exactly the `bn` name of `E1` (the same code points). The texts `t('bn', 'applications.state.complete')`, `t('bn', 'applications.action.download')`, `t('bn', 'submitted.pay')` and `t('bn', 'submitted.number')` are in the page. The link of card 1 has the `href` `/bn/drives/wbp_cons_2024/apply?section=submitted`. The date line has Bengali digits (`/১০ মার্চ ২০২৪/`) and no ASCII digit.
  - `TC-R1-23-30 the empty state links to the advertisements`: render `[]`, `en` -> the text `You have no applications yet.`; 1 link `See the advertisements` with the `href` `/drives`; no `article`, no `table`. Render `[]`, `bn` -> the link has the `href` `/bn/drives` and the text `t('bn', 'applications.empty.action')`.
  - `TC-R1-23-38 (page) no session redirects to the log-in page with the return path`: with no cookie, `applicationsPage('en')` rejects with `redirect /log-in?returnTo=%2Fapplications`; `applicationsPage('bn')` rejects with `redirect /bn/log-in?returnTo=%2Fbn%2Fapplications`. With a cookie and a `fetch` mock that gives 401 -> the same redirect. With a cookie and a 200 answer `{ applications: [E1] }` -> the rendered element shows 1 card.
  - `R1-23 L7 the 2 pages are dynamic and use the language of their path`: `(await import('../app/applications/page.js')).dynamic` and the `bn` page `.dynamic` are `'force-dynamic'`; with no cookie the default export of each page rejects with its redirect text.

  In `apps/portal/test/shell-context.test.ts` add 1 test (do not change the existing tests): `R1-23 P9 (current) marks My applications as the current page on its page`: `currentNavOf('/applications')`, `currentNavOf('/applications?x=1')`, `currentNavOf('/bn/applications')` -> `'applications'`; `currentNavOf('/applications/x')` and `currentNavOf('/bn/applicationsx')` -> `undefined`.

- [ ] **Step 3: Write the failing source test** `apps/portal/test/applications-source.test.ts` (the structure of `drives-source.test.ts`).

  - `TC-R1-23-39 (sources) the files of the page have no console call, no fetch, no client code and no drive code`: files: `app/applications/page.tsx`, `app/bn/applications/page.tsx`, `lib/application-paths.ts` and each file of `components/applications/` (the list contains `ApplicationsScreen.tsx`, `ApplicationItemCard.tsx`, `state-text.ts`). No file contains (texts made from parts): `console.`, `fetch(`, `'use client'`, `dangerouslySetInnerHTML`, the 4 drive codes, `not_required` outside `state-text.ts`. No file imports `@prb/summary` (the index): each import that starts with `@prb/summary` is `@prb/summary/next-action` or `@prb/summary/applications-response`. The same import rule holds for `lib/candidate-api.server.ts`.

- [ ] **Step 4: Run and see the failures.**

  Run: `pnpm --filter @prb/summary run build && pnpm --filter @prb/ui run build && pnpm --filter portal exec vitest run test/applications-api.test.ts test/applications-screen.test.ts test/applications-source.test.ts test/shell-context.test.ts`
  Expected: FAIL. `loadApplications` is not exported; the module `components/applications/ApplicationsScreen.js` does not exist; `currentNavOf('/applications')` gives `undefined`.

- [ ] **Step 5: Commit.** `git commit -m "test(red): TC-R1-23-23 to -30, -38 (page), -39 (sources), R1-23 L4, L7, P9"`

- [ ] **Step 6: Write the code.**
  - `package.json`: add the dependency; run `pnpm install` (the lockfile changes only for this link).
  - `candidate-api.server.ts`: `loadApplications` as `loadDrives`, with the path `/candidate/v1/applications` and `parseApplicationsResponse` of `@prb/summary/applications-response`; `null` -> `throw new Error('candidate_api_bad_answer')`.
  - `application-paths.ts`: `applicationsLogInHref` as `drivesLogInHref` with `PORTAL_ROUTES.applications`; `actionHref(href, lang)` = `languageHref(href, lang)`.
  - `shell-context.ts`: in `currentNavOf`, after the home check: `if (pathname === PORTAL_ROUTES.applications || pathname === `/bn${PORTAL_ROUTES.applications}`) return 'applications';` (import `PORTAL_ROUTES` from `@prb/ui`).
  - `state-text.ts`, `ApplicationItemCard.tsx`, `ApplicationsScreen.tsx` as given above. `applicationsPage`: `const token = (await cookies()).get(SESSION_COOKIE)?.value; const loaded = await loadApplications(token); if (loaded.status !== 'ok') redirect(applicationsLogInHref(lang)); return <ApplicationsScreen lang={lang} applications={loaded.value.applications} />;`
  - The 2 pages as `app/drives/page.tsx` (`export const dynamic = 'force-dynamic'`; `applicationsPage('en')` and `applicationsPage('bn')`).

- [ ] **Step 7: Run the tests and see them pass.**

  Run: `pnpm --filter portal test && pnpm --filter portal run lint && pnpm --filter portal run typecheck`
  Expected: PASS, line coverage 80 % or more. The existing test `TC-R1-38-20 (current)` passes with no change.

- [ ] **Step 8: Commit.** `git commit -m "feat(portal): the page My applications with the next action (R1-23)"`

---

### Task 6: The page in the browser (e2e)

**Files:**

- Create: `apps/portal/e2e/profile/applications/applications-world.ts`, `list.spec.ts`, `a11y.spec.ts`, `session.spec.ts`

**Interfaces (existing):** the `test` of `apps/portal/e2e/profile/drives/upload-world.ts` (fixtures `world`, `drives`, `apply`, `upload`); `drives.setClock`, `drives.seedD4`, `drives.cand(page, P1)` (name `ANANYA MONDAL`, mobile `987661nnnn`); `submitted(page, drives, apply, upload)` and `CONF` of `../drives/submit-world`; `V1280`, `V390`, `THEMES`, `axeViolations`, `setDisplayCookies` of `../../helpers`; `ORIGIN` of `../world`; `readState()` of `../state` (`PRB_E2E_ADMIN_URL`, `PRB_E2E_APP_URL`); `findReflowProblems` of `@prb/ui/testing`; `t` of `@prb/ui`; `runSummaryCopy` of `@prb/summary`.

**World `applications-world.ts`:**

```ts
export const PAGE = '/applications';
export const NOW = '2024-03-10T09:30:00.000Z';
export const NAMES = {
  wbp_cons_2024: 'WBP Constable / Lady Constable 2024',
  kp_cons_2024: 'KP Constable / Lady Constable 2024',
  wbp_si_2024: 'WBP SI / LSI 2024',
} as const;
export interface Apps {
  /** The account ID of the mobile number (superuser read). */
  accountId(mobile: string): Promise<string>;
  /** R1, R2 and R3 of the test-case file for the account (superuser, no trigger, parameters only). */
  seedRows(candidateId: string): Promise<void>;
  /** runSummaryCopy with PRB_E2E_APP_URL and a silent logger. */
  copy(): Promise<void>;
  /** payment_state of the summary row of the candidate in the drive, or undefined. */
  paymentState(candidateId: string, driveCode: string): Promise<string | null | undefined>;
}
export const test = base.extend<{ apps: Apps }>({/* see below */});
export { expect } from '@playwright/test';
/** The card of a drive: main article with the h2 of the name. */
export function card(page: Page, name: string): Locator;
/** Clicks the link until the URL is the target (a click can come before hydration). */
export function clickUntil(page: Page, link: Locator, url: string | RegExp): Promise<void>;
```

The fixture `apps` (on the `test` of `upload-world.ts`, depends on `drives`): `await drives.seedD4()`; `delete from public.candidate_summary` on `prb_central` as the superuser with `set session_replication_role = replica` (the `asAdmin` pattern of `submit-world.ts`); `use(apps)`; then the same delete again. `seedRows` inserts `R1` (`WC000001`), `R2` (`KC000007`) and `R3` (`WS-DRAFT-0001`, `draft`) with the times of the test-case file. `clickUntil`: `await expect(async () => { if (!urlMatches(page.url())) await link.click(); await expect(page).toHaveURL(url, { timeout: 1000 }); }).toPass();`. Each spec has `test.beforeEach`: `await drives.setClock(NOW)`.

Helper of the specs: `async function p1WithRows(page, drives, apps)`: `const input = await drives.cand(page, P1); const id = await apps.accountId(input.mobile); await apps.seedRows(id); return { input, id };`.

- [ ] **Step 1: Write `list.spec.ts`** (`test.describe('the page My applications')`).

  - `TC-R1-23-31 the page at 1280 px from the menu`: viewport `V1280`; `p1WithRows`; `page.goto('/dashboard')`; `clickUntil(page, page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My applications', exact: true }), ORIGIN + PAGE)`. Then: the menu link `My applications` has `aria-current="page"`; the links `Dashboard` and `Admit cards` of the banner are visible; `page.locator('h1')` has the count 1 and the text `My applications`; `main article` has the count 3 and the `h2` texts in order `[NAMES.wbp_si_2024, NAMES.kp_cons_2024, NAMES.wbp_cons_2024]`; `header.rb-banner .rb-bar` is visible and the width of each card is 1320 px or less; the card of `wbp_cons_2024` shows `WC000001` with the class `rb-id` and `Submitted – complete`; the card of `wbp_si_2024` shows `Not submitted yet` and does not contain `WS-DRAFT-0001`. `clickUntil` on the link `/Continue the application/` of the `wbp_si_2024` card -> the URL `ORIGIN + '/drives/wbp_si_2024/apply'`. `page.goto(PAGE)`; `clickUntil` on the link `/Download the application/` of the `wbp_cons_2024` card -> the URL `ORIGIN + '/drives/wbp_cons_2024/apply?section=submitted'`.
  - `TC-R1-23-32 the page at 390 px`: viewport `V390`; `p1WithRows`; `page.goto(PAGE)`; 3 cards visible. Each card has the same `left` (tolerance 1 px) and the `top` values grow (1 column). `document.documentElement.scrollWidth` is 390 or less; `page.evaluate(findReflowProblems, 390)` is `[]`. The button `Menu` of the banner: click it until `aria-expanded` is `true` (`toPass`); then the links `Dashboard`, `My applications` and `Admit cards` are visible; press `Escape`. Each `main a, main button` has a box of 44 x 44 px or more.
  - `TC-R1-23-35 the Bengali page`: viewport `V1280`; `p1WithRows`; `page.goto('/bn/applications')`. `html` has `lang="bn"`; the `h1` is `আমার আবেদন`; the 3 `h2` texts are the `names.bn` values of the 3 drive files (read them with `readFile(driveFile(code))` of `../drives/drives-world`); the texts `t('bn', 'applications.action.continue')`, `t('bn', 'applications.action.download')` and `t('bn', 'submitted.pay')` are visible; the `href` of the 2 links are `/bn/drives/wbp_si_2024/apply` and `/bn/drives/wbp_cons_2024/apply?section=submitted`; the pay button has the description `t('bn', 'submitted.payNote')`. At `V390` also: `findReflowProblems` gives `[]`.
  - `TC-R1-23-36 the empty state`: `drives.cand(page, P1)` and no row; `page.goto(PAGE)`. `You have no applications yet.` is visible; `main article` has the count 0; `clickUntil` on the link `See the advertisements` -> `ORIGIN + '/drives'`.
  - `TC-R1-23-37 the page after a real submit and the summary copy`: `drives.setClock(T1)` (of `../drives/upload-world`); `const input = await submitted(page, drives, apply, upload)`; `await apps.copy()`; `const id = await apps.accountId(input.mobile)`; `const state = await apps.paymentState(id, 'wbp_cons_2024')`. `page.goto(PAGE)`; `await expect(card(page, NAMES.wbp_cons_2024)).toBeVisible()`; the card shows `WC24000001` with the class `rb-id`. `expect(['pending', 'not_required']).toContain(state)`. With `not_required`: the card shows `Submitted – complete` and a link `/Download the application/` with the `href` `CONF`, and no `Pay the fee`. With `pending` (today, before R1-69): the card shows `Submitted – fee not paid` and the inactive button `Pay the fee`, and no link. Write a comment in the test: "After R1-69 is on main, keep only the not_required branch." List this test in the PR body.
  - `TC-R1-23-39 no candidate value in the browser log or in a request URL`: record `console` messages, `pageerror` and each request URL (as TC-R1-16-62). `const { input, id } = await p1WithRows(...)`; `page.goto(PAGE)`; `clickUntil` on Continue; back to `PAGE`; `clickUntil` on Download; back to `PAGE`; click `Pay the fee` (the URL stays `ORIGIN + PAGE`). No log text contains `WC000001`, `KC000007`, `ANANYA MONDAL` or `input.mobile`. No request URL contains `id`, `WC000001`, `KC000007` or `WS-DRAFT-0001`. Each request URL (not `data:` or `blob:`) has the origin `ORIGIN`.

- [ ] **Step 2: Write `a11y.spec.ts`.**

  - `TC-R1-23-33 axe in Standard, Dark and High contrast`: `test.setTimeout(90_000)`; `p1WithRows`; for each `theme` of `THEMES` (`setDisplayCookies(context, { theme }, ORIGIN)`) and each viewport of `[V1280, V390]`: `page.goto(PAGE)`; wait for 3 cards; `html` has no `data-theme` for `light`, else `data-theme` = the theme; wait until `document.getAnimations().length` is 0 (`expect.poll`); `expect.soft(await axeViolations(page), label).toStrictEqual([])`; `page.locator('h1')` has the count 1; the button `Pay the fee` has the description `Payment is not open yet.` and that text is visible. 6 runs. Then 1 run of the empty state in `light` at `V1280` with a second account (`R1-23 P8` in the label).
  - `TC-R1-23-34 keyboard`: viewport `V1280`; `p1WithRows`; `page.goto(PAGE)`; wait for 3 cards. Give the first card `h2` `tabIndex = -1` and focus it: `page.locator('main article h2').first().evaluate((h) => { (h as HTMLElement).tabIndex = -1; (h as HTMLElement).focus(); })`, then press `Tab` 3 times and record the focused element (`a:<text>` or `button:<text>`, the helper `focused` of `submit-a11y.spec.ts`). The 3 stops, in order: the link that starts with `Continue the application`, the button `Pay the fee`, the link that starts with `Download the application`. Each stop has an outline width of 3 px (`toBeCloseTo(3, 0)`). With the focus on `Pay the fee`: press `Enter` -> the URL stays `ORIGIN + PAGE` and the button keeps the focus. Also: from the top of the page, `Tab` gives the skip link first (`a.rb-skip` is focused). Then focus the Continue link with the keyboard order again and press `Enter` until the URL is `ORIGIN + '/drives/wbp_si_2024/apply'` (`toPass`, as `clickUntil`).

- [ ] **Step 3: Write `session.spec.ts`.**

  - `TC-R1-23-38 no session goes to the log-in page`: a context of its own with no cookie (`browser.newContext({ baseURL: ORIGIN })`): `goto('/bn/applications')` -> the URL `ORIGIN + '/bn/log-in?returnTo=%2Fbn%2Fapplications'`. For `/applications` and `/bn/applications`: `other.request.get(path, { maxRedirects: 0 })` has a status from 300 to 399 and a body with no `WC000001`, `KC000007`, `Application number` or `আবেদন নম্বর` (seed the rows of a logged-in account in a second context first, so the rows exist). Then `page.goto(PAGE)` with no session -> pathname `/log-in`, search `?returnTo=%2Fapplications`. Then `p1WithRows`; `page.goto('/applications')` (the `returnTo` value) -> the URL `ORIGIN + PAGE` and 3 cards.

- [ ] **Step 4: Run the specs.** The tests of Tasks 1 to 5 were red before their code. These e2e tests come after the product code: this is a TDD gap. Show that the tests can fail: run them 1 time against a build of the commit before Task 5 (`git stash` is not necessary: `git worktree add ../r1-23-red <commit of Task 4>` and build the portal there), or remove the route folder `apps/portal/app/applications` in a local copy. Expected: each test fails with `404` (no page). Write the result in the PR body under "TDD gaps".

  Run: `pnpm turbo run build --filter=portal... && pnpm --filter portal exec playwright test --project=profile e2e/profile/applications`
  Expected: PASS (9 tests: 6 in `list.spec.ts`, 2 in `a11y.spec.ts`, 1 in `session.spec.ts`; the axe test counts 1).

- [ ] **Step 5: Run the other e2e tests of the project `profile`** to see that the new world does not break them.

  Run: `pnpm --filter portal exec playwright test --project=profile`
  Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "test(e2e): TC-R1-23-31 to -39, the page My applications in the browser"`

---

### Task 7: Final checks and the pull request text

- [ ] **Step 1: Run all checks.**

  Run: `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`
  Expected: PASS. Line coverage of `@prb/summary`, `api`, `portal` and `@prb/ui` is 80 % or more.

- [ ] **Step 2: Check the test cases.** `grep -o "TC-R1-23-[0-9][0-9]" -r packages apps --include=*.ts --include=*.tsx | sort -u | wc -l` gives 39 IDs.

- [ ] **Step 3: Docs.** The item adds no command, no setting and no operation. The README and the runbook do not change. Write this in the PR body.

- [ ] **Step 4: Write the PR body** (draft pull request; do not merge). Sections: the summary; the test cases and where each one is; "TDD gaps" (Task 6 step 4); "Changed existing tests" (the 4 i18n tests; `shell-context.test.ts` + 1 test); "Test-case edits (old -> new)" (the table of this plan); "Open questions for the owner" (below, each with options and a recommendation); "Design conflicts" (below); the note that TC-R1-23-37 changes when R1-69 is on `main`.

- [ ] **Step 5: Merge `main`** into the branch when it moves (no rebase, no force-push). After a merge with R1-69 or R1-17: keep both key lists in `packages/ui/test/support/i18n-keys.ts` and both entries in `apps/api/src/groups.ts`; run Step 1 again.

## Open questions for the owner (for the PR body)

| No. | Question                                                                       | Options                                                                                                                                                                                                                                                                              | Recommendation                                                                                          |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| OQ1 | A draft is only in the drive database. "My applications" shows no draft today. | (a) A later item feeds drafts into `candidate_summary` (a trigger on `application_draft`, a drive migration, `application_no` can be null). (b) The page reads the drafts from each drive database. (c) No draft on this page; the Advertisements page starts and continues a draft. | (a). It keeps design §6.4 ("these pages do not query each drive database"). R1-23 is ready for the row. |
| OQ2 | The order of the list.                                                         | (a) Last change first, then the drive code. (b) The close date of the drive. (c) The drive name.                                                                                                                                                                                     | (a).                                                                                                    |
| OQ3 | The state texts, and the text for a held application (R1-68).                  | (a) The 4 texts of L6; a held application shows "In process" and no action until R1-68 adds its text. (b) R1-68 must add its text before R1-23 merges.                                                                                                                               | (a).                                                                                                    |
| OQ4 | The link of "Download the application" until R1-17 gives the PDF.              | (a) The confirmation page. (b) No action until R1-17.                                                                                                                                                                                                                                | (a).                                                                                                    |

## Design conflicts

1. **Design §6.4, "One row for each candidate and each drive" and "'My applications' ... read only this row"; design §6.2, "The draft is in the drive database from the first save".** Decision: the page reads only the summary row. Problem: a draft has no summary row (the outbox trigger is on `application` only; `candidate_summary.application_no` is `not null`), so the page cannot show "Continue the application" for a real draft without a query of a drive database. Proposal: owner question OQ1, option (a): a later item (with its own drive migration) feeds drafts into the summary. R1-23 builds the reader, the function and the page for the state `draft` and tests them with seeded rows.
2. **Design §6.4, the summary row holds "the next action for the candidate".** Problem: `candidate_summary` has no column for the next action. Proposal: the next action is a value that `nextActionOf` makes from the row (`application_state`, `payment_state`) and the window of the drive at each read. No column is added. A stored action would be wrong after the window closes with no change of the row.
3. **Design §6.4, "read only this row".** Problem: the row has no drive name and no dates of the drive. Proposal: the endpoint also reads the published drive configuration (central tables of `@prb/drive-config`) for the name and the window. It reads no drive database, so the aim of §6.4 holds.

## Addendum: owner decision of 2026-12-15 (question 1): drafts reach the candidate summary

The owner answered OQ1: drafts reach the candidate summary now, through the R1-04 path. Drive
migration `0014` is given to R1-23. This addendum replaces L2 and the "Design conflicts" point 1.

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L10 | Drive migration `0014_draft_summary_outbox.sql`: 1 trigger function `draft_summary_outbox_write()` (security definer, `search_path = public, pg_temp`, `timezone = 'UTC'`, as `summary_outbox_write` of `0003`) and 2 triggers on `application_draft`: `after insert` and `after delete`. No trigger on update: a save writes no outbox row. The table `application_draft` and the table `application` do not change.                                                                                                                                                                                                                                                                                                                                                             |
| L11 | The key of a draft in the summary path is `application_id = -draft.id` (a negative number). A draft id and an application id come from 2 identity sequences and can be equal; the sign keeps the key `(drive_code, application_id)` of R1-04 unique. Insert payload: `application_no` null, `candidate_id` the draft candidate, `application_state` `'draft'`, `payment_state` null, `current_stage` null, `changed_at` `new.created_at`, `version` 1, `deleted` false. Delete payload: `candidate_id` null, `changed_at` now(), `version` `old.version + 1` (the draft version only grows, so it is higher than 1), `deleted` true.                                                                                                                                              |
| L12 | Central migration `0017_summary_draft.sql`: `candidate_summary.application_no` drops `not null`; a check `candidate_summary_application_no_check`: `application_no is not null or application_id < 0`. No other change. The audit triggers of the table stay.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| L13 | `@prb/summary` payload parser: `application_id` is a non-zero integer (negative only with `application_state` `'draft'`); `application_no` is nullable (null only for a negative id).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| L14 | The submit (R1-16) inserts the `application` row: the R1-04 trigger writes its outbox row (positive id). The copy then clears the candidate of the draft row (`clearMovedCandidates`): 1 row for the candidate and the drive (`submitted`); the draft row keeps `deleted` false and `candidate_id` null, as R1-04 does for a moved candidate. Two guards in the copy: (a) when 1 batch has a draft payload and a positive payload of the same candidate, the draft payload is written with `candidate_id` null; (b) a draft payload never takes the candidate from a summary row with a positive id: it is written with `candidate_id` null when such a row holds the candidate in the drive (this covers 2 copy runs that read the outbox rows out of order with `skip locked`). |
| L15 | The rebuild job also reads the drafts that are not submitted (`submitted_at is null`) as negative ids with version 1 and the insert payload values. So its orphan step marks a draft row `deleted` only when the draft is submitted or gone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| L16 | The reader keeps `deleted = false and candidate_id = <account>`; a draft row has `application_no` null and the answer gives `applicationNo: null`. The seeded draft rows of Tasks 2 and 3 now use `application_no` null and a negative id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Task 2b: the draft feed (after Task 3)

Files: create `packages/db/migrations/drive/0014_draft_summary_outbox.sql`,
`packages/db/migrations/central/0017_summary_draft.sql`; modify `packages/summary/src/payload.ts`,
`packages/summary/src/jobs/copy.ts`, `packages/summary/src/jobs/rebuild.ts`,
`packages/summary/src/tables.ts` (as needed); tests in `packages/summary/test/draft-feed.test.ts`
(real PostgreSQL, the world of `packages/summary/test/support/world.ts`) and the migration lists of
the repo tests that list each migration file.

- [ ] Red: TC-R1-23-40 to -47. Commit `test(red): TC-R1-23-40 to -47 (draft feed)`.
- [ ] Green: the 2 migrations, the parser, the copy guards, the rebuild. Run `pnpm --filter @prb/summary test`, `pnpm --filter @prb/db test`, `pnpm --filter repo-tests test`. Commit `feat(summary): drafts reach the candidate summary (R1-23, owner decision 2026-12-15)`.

### Task 6 addition

TC-R1-23-48 (e2e): a real draft (the R1-14 start through the API of the e2e world), then the copy job
(`runSummaryCopy` with the e2e databases, or the worker of the e2e services if it runs the copy), then
the page shows the drive with "Draft – not submitted" and "Continue the application", which opens the
application page of the drive.

### L17: the draft row ends at the submit (lead answer of 2026-12-15)

The lead accepted L10 to L16 with 1 change. Drive `0014` also has a trigger `after update of
submitted_at on application_draft` with the condition `old.submitted_at is null and
new.submitted_at is not null` (the R1-16 submit sets `submitted_at` and `application_id` together:
check `application_draft_submitted_check` of drive `0011`). It writes the delete payload of the
draft key: `application_id` `-draft.id`, `version` `new.version + 1`, `candidate_id` null, `deleted`
true. A normal save still writes no row. After the copy the draft row has `deleted` true and
`candidate_id` null, and the row with the positive id is the only row of the candidate and the
drive. Note: the drive statistics of R1-04 count the drive table `application`, not the summary, so
a draft is never counted there; the test still checks that the application counts once.
