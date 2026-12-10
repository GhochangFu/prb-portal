# R1-14 Application Draft Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A candidate with a session starts 1 application draft for an open drive, reads it, and
saves it section by section. The form comes from the drive configuration. The server checks each
save with the rules of the configuration. The draft is in the drive database. This item has no
upload, no final submit and no payment.

**Architecture:** The item has 6 parts.

- **`@prb/application` (new package, `packages/application`).** Pure code: no `node:` import, no
  database. Entry `./form` (safe for the browser): the types, `parseSaveBody`, `mergeSection`,
  `checkSection`, `effectiveValues`, `formRulesOf`, `parseDraftView`. Entry `.`: all of `./form`
  and `profileFormValues`, `sectionStates`, `buildDraftView` (they use `@prb/eligibility`).
- **Drive migration `0007_application_draft.sql`** and the table type in `packages/db/src/schema.ts`.
- **`@prb/http` (small change).** 7 new error codes; `fields` for `draft_invalid`;
  `missingSections` for `profile_incomplete`.
- **`@prb/ui` (texts only).** The keys `apply.*` in `i18n/en.json` and `i18n/bn.json`.
- **`apps/api`, candidate group.** `ApplicationDraftModule` in `apps/api/src/application/`: the
  drive connections provider (R1-02 note 2), the store of `application_draft`, the service and the
  controller with 3 routes behind `LoginGuard`.
- **`apps/portal`.** `/drives/[code]/apply` and `/bn/drives/[code]/apply`: a server page that reads
  the draft, a start panel, and a client form in `components/apply/`.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, NestJS, Kysely, PostgreSQL 16,
Redis 7, Next.js (App Router), React, Zod, Vitest with V8 coverage, supertest, Testcontainers,
Playwright with `@axe-core/playwright`. pnpm. No new outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §6.2 and §8 (also §5.1, §6.1,
§6.3, §6.4, §11.1 item 4, §14, §16). Test cases:
`docs/superpowers/plans/items/R1-14-application-draft.test-cases.md` (66 cases, TC-R1-14-01 to
TC-R1-14-66). The row of a test case is the source of each test: its Given, When and Then. Its
section "Alignment with the lead decisions" wins over older names in the rows. This plan gives the
task, the file and the assertions that shape the code.

**Branch (L14):** `claude/optimistic-wozniak-bwiyxw`. Do not make `item/R1-14-...`.

**Before each command:** `export PATH=/opt/node24/bin:$PATH`. Docker works: the integration tests
start PostgreSQL and Redis with Testcontainers, as the tests on `main` do.

---

## Lead decisions

| No. | Decision (short form; the lead text is the source)                                                                                                                                                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Storage: the new table `application_draft` in each drive database (`0007_application_draft.sql`). Not the table `application`. R1-16 moves a draft into `application`. `prb_app` gets `select`, `insert`, `update`, no `delete`. Owner question OQ1.                                                                                                                               |
| L2  | The API adds the provider of R1-02 note 2: `createDriveConnections(loadDriveConnectionsConfig(process.env))` of `@prb/db`, `destroyAll()` at module destroy. `AppConfig` does not change. Only the new module and its registration in `groups.ts`.                                                                                                                                 |
| L3  | New pure package `@prb/application`: form model, section merge, engine run, errors by section, profile values through `driveValuesOf`.                                                                                                                                                                                                                                             |
| L4  | Only `birth_date`, `gender`, `category`, `domicile_state`, `ews` come from the profile. More than 1 value set: the keys that differ are asked, and only the values of the sets are allowed (`allowedOptions`, else `not_in_list`). Claims and choices are never prefilled. A body key of a profile field: `422` `from_profile`. The view has `fromProfile`.                        |
| L5  | Routes: `POST` and `GET /candidate/v1/drives/:driveCode/application`; `PUT /candidate/v1/drives/:driveCode/application/sections/:sectionId` with `{ version, values }`. `201` first start, `200` repeat. Other methods: `404` after `LoginGuard`.                                                                                                                                  |
| L6  | The drive: `listReadyDrives` + `readConfigVersion`. Not known, not ready, not readable: `404` `drive_not_found`. Start and save only in the window `open` (`409` `drive_not_open`). Read is allowed after the close. Start needs the profile sections (`409` `profile_incomplete` with `missingSections`) and `canStartOf` (`409` `not_eligible`). Time only from `runtime.now()`. |
| L7  | Changed after the item gate (decided by the user of this session, 2026-12-10): a draft keeps the configuration version it started with. The read and the save use that version; a new draft starts with the highest recorded version. Design §8.4: the system changes nothing before the PRB admin approves the corrigendum re-check, which moves the drafts (a later item).       |
| L8  | The save: only fields of the section (`unknown_field`); merge; profile values on top; drop values of hidden fields; engine run. Errors of this section give `422` and no write. Errors of other sections do not block. Section `state`: `not_started`, `incomplete`, `complete`. The view has the advisory eligibility and the fee. Equal values: `200`, no write, no audit row.   |
| L9  | Audit: `withAudit` on the drive database. Actions `application.draft_started` and `application.draft_saved`, object type `application_draft`, object ID the account ID. A save audits only the changed fields of the section.                                                                                                                                                      |
| L10 | New texts only in `packages/ui/i18n/en.json` and `bn.json` (`apply.*`, `apply.error.<code>`). The API gives codes, params and labels. The portal makes the texts. Owner question OQ3.                                                                                                                                                                                              |
| L11 | Portal: server pages (`force-dynamic`) that only read. No draft: a "Start application" button sends the `POST`. A client form, 1 section at a time, "Save and continue", `ErrorSummary`, `409` message and reload. Profile fields are read-only with "From your profile". E2E in `apps/portal/e2e/profile/drives/`.                                                                |
| L12 | Body limit 16384 bytes. Keys of a save ≤ fields of the section. `LIMITS` of `@prb/rules` apply. No form value in a log line.                                                                                                                                                                                                                                                       |
| L13 | Errors: `401`; `400`; `404` `drive_not_found`, `section_not_found`, `draft_not_found`; `409` `drive_not_open`, `profile_incomplete`, `not_eligible`, `draft_changed`; `422` `draft_invalid`; `500` with a log line.                                                                                                                                                                |
| L14 | Work on the branch `claude/optimistic-wozniak-bwiyxw`.                                                                                                                                                                                                                                                                                                                             |
| L15 | The "Alignment" section of the test-case file wins over older names. A name difference: the test-case file wins. A substance difference: these decisions win, and this plan names the test case.                                                                                                                                                                                   |

## Planner decisions

The lead agent can change one. Then the lead agent tells the test designer.

| No. | Decision and cause                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | `field_values` holds the answers and the **confirmed** profile values. At the start it holds the current profile values (TC-R1-14-01). A save of a section stores again the profile values of the fields of that section only. Each read and each engine run puts the current profile values on top. Cause: L8 "the profile values of the section equal the values stored at its last save" needs the stored values, and L1 has no other column. **TC-R1-14-48 changes:** `field_values` also holds the 5 profile values.                                                                                                                                                                                                                                                                                                                      |
| P2  | The provider is `DriveConnectionsHolder` (`apps/api/src/application/drive-connections.provider.ts`). It calls `createDriveConnections(loadDriveConnectionsConfig(process.env))` at the first `get`, not at the start. Cause: the other test files of the candidate group make apps with an environment object and have no `CENTRAL_DATABASE_URL` in `process.env`. A unit test gives the holder its own `make` function. The draft tests set `process.env.CENTRAL_DATABASE_URL` to the `prb_app` URL of the test PostgreSQL.                                                                                                                                                                                                                                                                                                                   |
| P3  | (Lead change.) `packages/db` gets a new entry `@prb/db/connections` (`src/connections-entry.ts`, export `./connections` in `package.json`) with only `DriveConnections`, `createDriveConnections`, `loadDriveConnectionsConfig`, the 3 drive errors and the type `DriveDatabase`: no migration code. The provider file `apps/api/src/application/drive-connections.provider.ts` is the only file of `apps/api/src` that imports it. Task 6 changes the R1-02 test `db-boundaries.test.ts`: the import specifier `'@prb/db/connections'` is allowed (the test removes that exact text before the check of `@prb/db`); each other forbidden word stays forbidden in each file. A unit test in `packages/db` shows that the entry exports none of the migration functions. `@prb/db` moves to `dependencies` of `apps/api/package.json`. See OQ5. |
| P4  | The package calls `evaluateCandidate(rules, id, values)` of `@prb/drives`. It is 1 call of `evaluateApplication` of `@prb/rules` and it adds `ageResult` (`over_age`, `under_age`), as R1-13 uses. So the item has no age arithmetic of its own (TC-R1-14-54).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P5  | The browser check uses the same `checkSection`. The view has only the `form` part (TC-R1-14-12), so `formRulesOf(form)` makes a configuration with the form, no eligibility rule, no age and 1 fee row of 0 paise (`@prb/rules` needs 1 fee row). The portal reads only `issues` from it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P6  | The audit values of a save have the form of TC-R1-14-17: `old_value` `{ "section": <id>, "values": { <changed fields that had a value> } }`, `new_value` `{ "section": <id>, "values": { <changed fields that have a value> } }`. Where TC-R1-14-47 shows `{}` and the 3 values, read them as the `values` part.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P7  | A save writes when 1 of these is true: the section is not in `saved_sections`; a stored value of the section changes (also a hidden field of another section that the save removes). The save uses the version of the draft (L7), so it never changes `config_version`. Else it is "equal values": `200`, no write.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| P8  | The order of the checks of a `PUT` is the order of the test-case file (DV): `Origin`, session, body size, body form (`400`), drive (`404`), draft (`404`), section (`404`), window (`409`), values (`422`), equal values (`200`), `version` (`409`), write. The order of a `POST`: drive, window (`409`), a draft that exists (`200`), profile (`409` `profile_incomplete`), `canStartOf` (`409` `not_eligible`), insert (`201`). A `POST` body with a key gives `400`.                                                                                                                                                                                                                                                                                                                                                                        |
| P9  | The view also has `names` and `advertisementNo` of the drive (for the summary panel of TC-R1-14-55). `configVersion` of the view is the version of the draft (L7, TC-R1-14-15 (a)); a new draft has the current version. The dates of the window come from the current version for the start, the read and the save (TC-R1-14-15 (d), (e)). `savedAt` is `null` while `version` is `1`, else `updated_at`. `created_at` and `updated_at` come from `runtime.now()`.                                                                                                                                                                                                                                                                                                                                                                            |
| P10 | The engine has no text for `min_service` and `min_age_after_service`, and new texts go only into `packages/ui/i18n`. So a rule item of the view is the R1-13 item plus `params`: `{ "years": <limit years> }` for `min_service`, `{ "years": <minYears> }` for `min_age_after_service`, else `null`. For these 2 rules `text` is `GENERIC_RULE_TEXT`, and the portal shows `apply.rule.<ruleId>`.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P11 | An unknown body key gives 1 item `unknown_field` with `path` `values.<key>` and `fieldId` the key, when the key has 64 characters or fewer; a longer key gives `path` `values` and `fieldId` `""`. More keys than fields of the section gives 1 item `{ path: "values", fieldId: "", code: "too_large" }` (L12). An item has only these `params` keys: `min`, `max`, `decimals`, `ruleId`.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P12 | `FormStepFrame` of `@prb/ui` has 5 fixed steps of the legacy form. The sections of a drive come from the configuration (3 or 4, with their own titles). The page uses its own `ApplyFrame` in `apps/portal/components/apply/` with the CSS classes of the frame (`rb-app`, `rb-vsteps`, `rb-aside`, `rb-kv`) and the texts `frame.*` that exist. `@prb/ui` gets no component change. See OQ4.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P13 | The current section is the query parameter `?section=<id>`. With no parameter, the page opens the first section whose state is not `complete`; when each is `complete`, the last section. After a save the form goes to the next section with `router.push` and `router.refresh`. The client form has the React key `<section>:<version>`, so new answers of the server replace the fields.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| P14 | `profileInputOf(db, account)` moves from the private method `profileOf` of `DriveListService` to `apps/api/src/drives/profile-input.ts`. The drive list and the draft service use it. The R1-13 tests stay green with no change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P15 | Log events: `application_draft_started`, `application_draft_saved` (info: `accountId`, `driveCode`, `section`, `result` `changed` or `unchanged`, `requestId`), `application_draft_conflict` (info), `application_draft_failed` (error: `accountId`, `driveCode`, `errorFields(error)`, `requestId`), `drive_config_unreadable` (warn, the fields of R1-13). No line has a value of the form, of the profile or of the configuration.                                                                                                                                                                                                                                                                                                                                                                                                          |
| P16 | Line coverage of `@prb/application`: 95 % (it decides the result of a check), the setting of `packages/eligibility/vitest.config.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P17 | Test drives (`t_text_2024`, `t_obc_split_2024`) get a real drive database: the test world calls `createDriveDatabase({ code }, { url: pg.migratorUrl })` 1 time for each test file, then puts in the version row as `seedVersion` of `drive-list-world.ts` does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Test cases that change with the lead decisions (L15)

- **TC-R1-14-48:** `field_values` holds the 5 profile values too (P1).
- **TC-R1-14-55:** after "Start application" on `/drives`, the page `/drives/wbp_cons_2024/apply`
  shows the start panel; the test presses "Start application" there (L11). Then the Then applies.
- **TC-R1-14-63 (b):** the test opens the page, presses "Start application" 1 time, then opens the
  page 3 times and loads it again. Before the press, the counts do not change (L11).
- **TC-R1-14-08:** the body of `profile_incomplete` also has `missingSections` (L6).
- **TC-R1-14-04, -06, -07, -11:** names as the "Alignment" section says (`application_draft`,
  `drive_not_found`, `draft_not_found`).

## Shared files changed (each change is small)

| File                                                                 | Change                                                                       | Task  |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----- |
| `packages/db/src/schema.ts`                                          | `ApplicationDraftTable`; the key `application_draft` of `DriveDatabase`      | 1     |
| Tests that list the drive migration files (see Task 1)               | add `0007_application_draft`                                                 | 1     |
| `packages/ui/i18n/en.json`, `bn.json`                                | new keys `apply.*` only                                                      | 4     |
| `packages/http/src/error.filter.ts`                                  | 7 codes; `fields` of `draft_invalid`; `missingSections`                      | 5     |
| `apps/api/src/groups.ts`                                             | `ApplicationDraftModule` in `GROUP_MODULES.candidate`                        | 6     |
| `apps/api/package.json`                                              | `@prb/application` and `@prb/db` in `dependencies`                           | 6     |
| `apps/api/src/drives/drive-list.service.ts`, new `profile-input.ts`  | P14                                                                          | 6     |
| `packages/repo-tests/src/db-boundaries.test.ts`                      | P3                                                                           | 6     |
| `apps/api/test/account-routes.test.ts`                               | the 10 new routes in `ALL_ROUTES` (TC-R1-06-58)                              | 7     |
| `apps/portal/lib/candidate-api.server.ts`, `candidate-api.client.ts` | `loadDraft`; `startDraft`, `saveDraftSection`                                | 9, 10 |
| `apps/portal/package.json`                                           | `@prb/application` in `dependencies`                                         | 9     |
| `apps/portal/e2e/profile/services.ts`                                | 1 line: `process.env.CENTRAL_DATABASE_URL = audit.appUrl` before `createApp` | 9     |
| `README.md`                                                          | the API of the candidate group now reads `DRIVE_POOL_MAX`                    | 11    |

Not changed: `.github/workflows/ci.yml`, `packages/config`, `apps/api/src/app.factory.ts`,
`main.ts`, `apps/console`, the R1-06 account code, the publish code of `@prb/drive-config`,
`apps/portal/i18n/account.*.json`.

Change after the item gate (P12 is narrowed): the accessibility review of the gate found problems
that only `@prb/ui` can fix, so `@prb/ui` gets small backward-compatible changes. `DateOfBirth`
gets optional `hint` and `autoComplete` props (a service date is not a birth date, WCAG 1.3.5);
`pageTitle` gets an optional `lang` (the Bengali error prefix); `.rb-choice` gets the 48 px
minimum of the design system (this also applies to the radios of the profile forms);
`.rb-declare-check` keeps its box at the top of a long label; `TextField` accepts `inputMode` `decimal` (a number field with decimals gets the decimal keypad, the other number fields keep `numeric`). The key `title.error` (outside `apply.*`) is the error prefix of the page title that `pageTitle` needs. `FormStepFrame` is not changed.

## Test case → task

| Test cases (TC-R1-14-)                                                     | Task | Test files                                                                                                                   |
| -------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| (parts `(migration)` of 48 and `(rights)` of 43)                           | 1    | `packages/db/test/application-draft-migration.test.ts`                                                                       |
| 50, 51                                                                     | 2    | `packages/application/test/merge.unit.test.ts`, `check.unit.test.ts`, `body.unit.test.ts`                                    |
| 52                                                                         | 3    | `packages/application/test/profile-values.unit.test.ts`, `view.unit.test.ts`                                                 |
| (part `(i18n keys)` of 49)                                                 | 4    | `packages/ui/test/apply-i18n.test.ts`                                                                                        |
| (part `(filter)` of 30)                                                    | 5    | the `SafeErrorFilter` test file of `packages/http/test`                                                                      |
| 01, 03, 04, 05, 06, 07, 08, 11, 12, 13                                     | 6    | `apps/api/test/draft-start.test.ts`, `draft-read.test.ts`, `drive-connections.unit.test.ts`                                  |
| 02, 09, 10, 14, 15, 16, 17, 27, 28, 29, 30, 37, 41, 42, 43, 44, 46, 47, 48 | 7    | `apps/api/test/draft-save.test.ts`, `draft-access.test.ts`, `draft-audit.test.ts`                                            |
| 18, 19, 20, 21, 22, 23, 24, 25, 26, 31, 32, 33, 34, 35, 36, 38, 39, 40, 45 | 8    | `apps/api/test/draft-checks.test.ts`, `draft-rules.test.ts`, `draft-text.test.ts`, `draft-concurrency.test.ts`               |
| 55, 61, 62, 63                                                             | 9    | `apps/portal/test/apply-api.test.ts`, `apply-page.test.tsx`, `e2e/profile/drives/apply-start.spec.ts`                        |
| 49, 53, 56, 57, 58, 60, 65, 66                                             | 10   | `apps/portal/test/apply-messages.test.ts`, `apply-check.test.ts`, `e2e/profile/drives/apply-form.spec.ts`                    |
| 54, 59, 64                                                                 | 11   | `packages/repo-tests/src/application-draft-source.test.ts`, `e2e/profile/drives/apply-bengali.spec.ts`, `apply-a11y.spec.ts` |

Count: 0 + 2 + 1 + 0 + 0 + 10 + 19 + 19 + 4 + 8 + 3 = 66. Each test case has exactly 1 owner task.
The name of each test starts with its ID. A part in another task is 1 more `it` with the same ID and
the text in brackets. No test case is without a task.

## Task order and parallel work

```
Wave 1 (parallel):  Task 1      Task 2 → Task 3      Task 4      Task 5
Wave 2:             Task 6 (after 1, 3, 5) → Task 7 → Task 8
Wave 3:             Task 9 (after 4, 6; its e2e after 7) → Task 10 (after 7) → Task 11
```

Tasks 1, 2, 4 and 5 change different packages. Tasks 2 and 3 change the same package. Tasks 6 to 8
change the same module and test world. Tasks 9 to 11 change the same portal components. Do each
group in sequence. Each task is 1 `test(red)` commit and then 1 code commit. Task 8 is a guard task
(see the task). Run `pnpm exec prettier --write` on each changed file before each commit. End each
commit message with the attribution lines of the session.

## Global Constraints

From the build plan. Each task obeys them.

- TypeScript, ES modules (relative imports with `.js`). ESLint `strictTypeChecked`. No `any`, no
  `eslint-disable`, no `nosemgrep`.
- One NestJS code base with the groups `candidate` and `admin` (§5.1). `ApplicationDraftModule` is
  only in `GROUP_MODULES.candidate`.
- A module never reads the tables of another module (§5.1). Only `draft.store.ts` has SQL for
  `application_draft`. No file of this item has the text `drive_database`, `drive_config_version`,
  `candidate_profile` or `candidate_account`. The module uses: `findAccountById` (through
  `sessionAccountOf`), `readProfileRow`, `readAddressMasters`, `buildProfileView` of `@prb/profile`;
  `listReadyDrives`, `readConfigVersion` of `@prb/drive-config/read`; `DriveConnections` of
  `@prb/db`.
- Rules are data, not code (§8.2). No file of the item has a drive code, `ExamID` or `examId`, and
  no field ID of a drive file, except test files. The field IDs come from `PROFILE_FIELDS` and
  `NO_CLAIM_VALUES` of `@prb/eligibility` and from the configuration.
- No dynamic SQL from user input (§16). Each query is a Kysely builder call or a fixed `sql`
  template with parameters. No `sql.raw(`, `sql.lit(`, `sql.id(`, `sql.ref(`, `sql.table(`. The
  drive code is checked with `DRIVE_CODE_PATTERN` of `@prb/drives` before each query.
- Each endpoint checks the login and the permission on the server (§16). `LoginGuard` denies by
  default. No route of this item has `@Public()`. The account ID comes only from the session.
- Every data change writes to the audit log (§14): the start and each save that writes are in
  `withAudit` on the drive database. A read writes nothing.
- Error responses show no technical detail (§16). The service catches each error that is not an
  `HttpException`, writes 1 log line with `errorFields(error)` of `@prb/audit`, and throws
  `InternalServerErrorException`.
- No secret in code, logs or test fixtures. Test data is synthetic.
- The time comes only from `runtime.now()`. No `new Date()` with no argument and no `Date.now()` in
  `apps/api/src/application` or `packages/application/src`.
- Tests use real PostgreSQL and Redis in test containers. No test is skipped.
- Line coverage: 80 % for each changed package; 95 % for `@prb/application` (P16).
- All text of a screen comes from `packages/ui/i18n/*.json`, from the answer of the API (labels of
  the configuration), or from a format function of `@prb/ui`. `bn.json` has each key of `en.json`.
  The Bengali texts are drafts for the Bengali reader of the Board.

## Review Focus

No Review Focus line of the build plan names R1-14. 2 lines apply through the test cases. They are
copied here with the test steps that pin them.

- **Line 3.** "Someone changes data with direct SQL, not through the API. Expected: the audit
  trigger records the change with the database user, and the hash chain check still passes."
  Test step: Task 7, TC-R1-14-47 (a change of `field_values` by `prb_migrator` gives 1
  `audit_change` row with `db_user` `prb_migrator`; the chain check of the drive database passes).
  Task 1 shows that `audit_trigger_problems()` gives no row for `application_draft`.
- **Line 4 (the part for forms).** "Names in Bengali ... forms and PDFs show Bengali text
  correctly." Test steps: Task 8 (TC-R1-14-34, TC-R1-14-35: Bengali text is stored and returned as
  the same NFC bytes), Task 11 (TC-R1-14-59: the Bengali page).

## Conventions of the tests

- API world: `useDraftWorld()` of `apps/api/test/draft-world.ts` (Task 6). It wraps
  `useDriveListWorld()` of `drive-list-world.ts` and uses its `T1`, `T2`, `setClock`, `cand`,
  `bare`, `seedVersion`, `expectNothingWritten`, `driveJson`. **After each change of the clock, log
  in again.**
- `APP(code)` = `/candidate/v1/drives/${code}/application`. Helpers of the world:
  `start(c, cookie, code)`, `readDraft(c, cookie, code)`, `saveSection(c, cookie, code, section, version, values, headers?)`
  (each sends the `Origin` of the portal), `draftRow(code, accountId)` (the row as `prb_migrator`),
  `auditEvents(code)` and `auditChanges(code)` (the new rows of the drive database after the
  watermark), `testDrive(code, edit)` (P17).
- Before each test the world removes each `application_draft` row of each drive database (as the
  superuser with `pg.guardOff`), so each test starts with no draft.
- `P1` to `P10`, `SVC-N`, `SVC-H(y,m,d)`, `EDU-W`: the values of the test-case file, as constants
  of `draft-world.ts`.
- E2E world: `apps/portal/e2e/profile/drives/apply-world.ts` extends the fixture `drives` of
  `drives-world.ts` with `draft(page, code)` (the `POST` through `page.request`),
  `save(page, code, section, version, values)`, and `draftCounts(code)`.

---

## Task 1: Drive migration `0007_application_draft.sql`

**Depends on:** nothing. **Parallel with:** Tasks 2, 4, 5. **Test cases:** parts
`TC-R1-14-48 (migration)`, `TC-R1-14-43 (rights)`.

**Files:**

- Create: `packages/db/migrations/drive/0007_application_draft.sql`
- Create (test): `packages/db/test/application-draft-migration.test.ts`
- Modify: `packages/db/src/schema.ts`
- Modify (tests of other items): each test that lists the drive migration files. Find them with
  Grep `'0004_no_application_delete'` (now: `packages/db/test/audit-default-rights.test.ts`,
  `summary-migrate.test.ts`, `packages/test-world/src/support.test.ts`, and each drive list in
  `packages/repo-tests/src/audit-files.test.ts` and `packages/summary/test/rebuild.test.ts`). Add
  `0007_application_draft` after `0006_audit_redaction` in each **drive** list only.

**Interfaces (exact):**

```sql
-- R1-14 (lead decision L1): the draft of an application. 1 row for each candidate.
create table application_draft (
  id             bigint      generated always as identity,
  candidate_id   text        not null,
  config_version integer     not null,
  rules_version  text        not null,
  field_values   jsonb       not null default '{}'::jsonb,
  saved_sections text[]      not null default '{}',
  version        integer     not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint application_draft_pkey primary key (id),
  constraint application_draft_candidate_id_key unique (candidate_id),
  constraint application_draft_candidate_id_check check (candidate_id <> ''),
  constraint application_draft_config_version_check check (config_version >= 1),
  constraint application_draft_field_values_check check (jsonb_typeof(field_values) = 'object'),
  constraint application_draft_version_check check (version >= 1)
);
revoke all on application_draft from public, prb_app;
grant select, insert, update on application_draft to prb_app;
```

```ts
// packages/db/src/schema.ts
export interface ApplicationDraftTable {
  id: GeneratedAlways<string>;
  candidate_id: string;
  config_version: number;
  rules_version: string;
  field_values: ColumnType<Record<string, unknown>, string, string>; // JSON text in, object out
  saved_sections: ColumnType<string[], string[] | undefined, string[]>;
  version: Generated<number>;
  created_at: ColumnType<Date, Date, never>;
  updated_at: ColumnType<Date, Date, Date>;
}
// DriveDatabase gets: application_draft: ApplicationDraftTable;
```

- [ ] **Step 1 (red).** Write `application-draft-migration.test.ts` with a drive database of the
      test world (`startAuditWorld`, state A). Assertions:
  - `TC-R1-14-48 (migration) the table has the columns of L1`: the 9 columns with their types,
    `not null` and defaults (from `information_schema.columns`).
  - `TC-R1-14-48 (migration) the checks refuse bad rows`: a second row with the same
    `candidate_id` gives SQLSTATE `23505`; `candidate_id` `''`, `version` `0`, `field_values`
    `'[]'` each give `23514`.
  - `TC-R1-14-43 (rights) prb_app has select, insert and update only`:
    `has_table_privilege('prb_app', 'application_draft', <p>)` is `true` for `SELECT`, `INSERT`,
    `UPDATE` and `false` for `DELETE`, `TRUNCATE`. A `delete` as `prb_app` gives `42501`.
  - `TC-R1-14-47 (triggers) the audit triggers are on the table`:
    `select * from audit_trigger_problems()` gives no row; an insert as `prb_migrator` gives 1
    `audit_change` row with `table_name` `application_draft`, `operation` `INSERT`.
  - The migration history of the drive ends with `0007_application_draft`.
- [ ] **Step 2.** Run `pnpm --filter @prb/db exec vitest run test/application-draft-migration.test.ts`.
      Expected: FAIL (`relation "application_draft" does not exist`). Commit:
      `test(red): TC-R1-14-48 (migration), TC-R1-14-43 (rights)`.
- [ ] **Step 3 (green).** Write the migration file and the schema type. Update the lists of drive
      migration files in the other tests.
- [ ] **Step 4.** Run `pnpm --filter @prb/db test`, `pnpm --filter @prb/test-world test`,
      `pnpm --filter repo-tests test`, `pnpm --filter @prb/summary test`. Expected: PASS. Commit:
      `feat(db): drive table application_draft (R1-14)`.

## Task 2: Package `@prb/application`: body, merge and section check

**Depends on:** nothing. **Parallel with:** Tasks 1, 4, 5. **Test cases:** TC-R1-14-50, TC-R1-14-51.

**Files:**

- Create: `packages/application/package.json`, `tsconfig.json`, `tsconfig.build.json`,
  `vitest.config.ts`, `turbo.json` (copies of `packages/eligibility`; coverage 95 %)
- Create: `src/form.ts` (the entry `./form`), `src/types.ts`, `src/body.ts`, `src/merge.ts`,
  `src/check.ts`, `src/form-rules.ts`
- Create (tests): `test/support/drives.ts` (loads `drives/<code>/v1.json` with
  `loadDriveConfigText`; makes `t_text_2024` and `t_obc_split_2024` as the test-case file says),
  `test/body.unit.test.ts`, `test/merge.unit.test.ts`, `test/check.unit.test.ts`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

`package.json`: name `@prb/application`; the scripts of `packages/eligibility/package.json`; the
entries `.` (`dist/index.js`) and `./form` (`dist/form.js`); dependencies `@prb/drives`,
`@prb/eligibility`, `@prb/rules`, `zod` (`workspace:*`, zod as in `@prb/eligibility`). The files of
`./form` import only `@prb/rules` and `@prb/drives`.

**Interfaces (exact):**

```ts
// src/types.ts
import type { RuleConfig } from '@prb/rules';

export type DraftValue = string | number | boolean;
export type DraftValues = Record<string, DraftValue>;
export type FormModel = RuleConfig['form'];
export type SectionState = 'not_started' | 'incomplete' | 'complete';

/** An error of a field. It has no text and never a value of the candidate. */
export interface FieldIssue {
  path: string; // `values.<fieldId>`, or `values`
  fieldId: string;
  code: string; // a code of @prb/rules, or from_profile, too_large
  params: Record<string, string | number>; // only min, max, decimals, ruleId
}

/** The values that come from the profile (L4). */
export interface ProfileFormValues {
  values: DraftValues;
  fromProfile: string[];
  allowedOptions: Record<string, string[]>;
}

// src/body.ts
export interface SaveBody {
  version: number;
  values: Record<string, unknown>;
}
/** null: not an object, a key that is not `version` or `values`, `version` not an integer from 1
 * to 2147483647, `values` not a plain object. */
export function parseSaveBody(body: unknown): SaveBody | null;

// src/merge.ts
/** The values to store and the values to check. Never throws. The inputs do not change. */
export function mergeSection(
  rules: RuleConfig,
  sectionId: string,
  sectionValues: Readonly<Record<string, unknown>>,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): { stored: Record<string, unknown>; effective: Record<string, unknown> };

/** The stored values with the current profile values on top, without unknown and hidden fields. */
export function effectiveValues(
  rules: RuleConfig,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): { effective: DraftValues; result: CandidateResult };

// src/check.ts
export interface SectionCheck {
  issues: FieldIssue[]; // of this section only; [] = the section can be saved
  stored: Record<string, unknown>;
  effective: Record<string, unknown>;
  result: CandidateResult; // evaluateCandidate(rules, 'draft', effective)
}
/** Throws RangeError when the configuration has no section with the ID. */
export function checkSection(
  rules: RuleConfig,
  sectionId: string,
  sectionValues: unknown,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): SectionCheck;

// src/form-rules.ts
/** A parsed configuration with only the form (P5). Throws RangeError for a form that
 * parseRuleConfig refuses. */
export function formRulesOf(form: FormModel): RuleConfig;
```

Rules of `mergeSection` (read each key with `Object.hasOwn` and `Object.getOwnPropertyDescriptor`;
a getter is not called; build the results as objects with a `null` prototype copy step, then plain
objects):

1. Start with the stored keys that are fields of `rules.form.fields`. Drop each other key (L7).
2. For each field of the section that is not in `profile.fromProfile`: remove the stored value.
   When `sectionValues` has the key with a value that is not `undefined` or `null`, set it. A text
   value goes in as `value.normalize('NFC')`.
3. `stored`: step 2, and for each field of the section that is in `profile.fromProfile`, the value
   of `profile.values` (P1).
4. `effective`: `stored` with each key of `profile.values` on top.
5. `visible` = `evaluateCandidate(rules, 'draft', effective).visibleFields`. Remove each key that
   is not in `visible` from `stored` and from `effective`.
6. The key order of the 2 results is the field order of the configuration.

Rules of `checkSection`:

1. `sectionValues` is not a plain object: 1 issue `{ path: 'values', fieldId: '', code: 'wrong_type' }`.
2. More own keys than fields of the section: 1 issue `too_large` (P11), and no other check.
3. For each own key, in the order of the body: not a field of the section: `unknown_field` (P11);
   a field in `profile.fromProfile`: `from_profile`; a field in `profile.allowedOptions` with a
   text value that is not in its list: `not_in_list`; a property with a getter: `wrong_type`.
4. `mergeSection` with the keys that have no issue of step 3. Then the `fieldErrors` of the engine
   run on `effective` whose `path` is `values.<id>` of a field of the section and that has no issue
   of step 3. `cross_field` belongs to the section of its left field.
5. Order: the issues of known fields in the field order of the configuration, `cross_field` issues
   last in the order of `crossFieldRules`, then the unknown keys in the order of the body.
6. `params`: only the keys `min`, `max`, `decimals`, `ruleId` of the engine error.

- [ ] **Step 1 (red).** Write the 3 test files.
  - `body.unit.test.ts`, `TC-R1-14-30 (body) ...`: `null` for `[]`, `"x"`, `{}`,
    `{ version: '1', values: {} }`, `{ version: 0, values: {} }`, `{ version: 1.5, values: {} }`,
    `{ version: 1, values: [] }`, `{ version: 1, values: {}, candidateId: 'x' }`; a value for
    `{ version: 1, values: {} }`.
  - `merge.unit.test.ts`, `TC-R1-14-51 ...` (profile `{ values: {}, fromProfile: [], allowedOptions: {} }`
    unless the case needs one): (a) `stored` is exactly `{ service_group: 'N' }`; (b) exactly
    `{ class_x_year: 2011, hs_passed: false }`; (c) the text is U+09B0 U+09BE U+09AF U+09BC; (d)
    `typeof` stays `number` and `boolean`; (e) no key `old_field`; the key order is the field
    order. Also: a stored profile field of another section keeps its stored value in `stored` and
    has the current value in `effective` (P1).
  - `check.unit.test.ts`, `TC-R1-14-50 ...`: (a) `issues` `[]`; (b) exactly 1 issue
    `{ path: 'values.tg_declaration', fieldId: 'tg_declaration', code: 'required', params: {} }`;
    (c) 1 issue `hs_year`, `cross_field`, `params` `{ ruleId: 'hs_after_x' }`; (d) `issues` `[]`
    and `stored` has the `EDU-W` values; (e) frozen inputs: no throw, inputs are equal to their
    copies; (f) a getter and a key `__proto__`: no throw, `issues.length > 0`, and
    `Object.prototype` has no new key. More: `from_profile` for a profile field;
    `not_in_list` for `category` `G` with `allowedOptions` `{ category: ['A', 'B'] }`;
    `too_large`; an unknown section throws `RangeError`; `formRulesOf(rules.form)` gives the same
    `issues` as the full rules for the bodies (a) to (c).
- [ ] **Step 2.** Run `pnpm install` and `pnpm --filter @prb/application test`. Expected: FAIL
      (the modules do not exist). Commit: `test(red): TC-R1-14-50, TC-R1-14-51`.
- [ ] **Step 3 (green).** Write the source files with the exact signatures. `src/form.ts` exports
      the types and the functions above.
- [ ] **Step 4.** Run `pnpm --filter @prb/application test`,
      `pnpm --filter @prb/application lint`, `pnpm --filter @prb/application typecheck`. Expected:
      PASS, lines ≥ 95 %. Commit: `feat(application): section merge and check (R1-14)`.

## Task 3: `@prb/application`: profile values, section states and the view

**Depends on:** Task 2. **Test cases:** TC-R1-14-52.

**Files:**

- Create: `packages/application/src/index.ts`, `src/profile-values.ts`, `src/view.ts`,
  `src/view-schema.ts`
- Create (tests): `test/profile-values.unit.test.ts`, `test/view.unit.test.ts`
- Modify: `src/form.ts` (export `parseDraftView` and the view types)

**Interfaces (exact):**

```ts
// src/profile-values.ts
import type { ProfileFacts } from '@prb/eligibility';
/** driveValuesOf without the keys of NO_CLAIM_VALUES. A key with the same value in each set goes
 * to `values` and `fromProfile` (in the key order of driveValuesOf). A key whose values differ
 * goes to `allowedOptions` with its text values, in the order of the sets. Never throws. */
export function profileFormValues(profile: ProfileFacts, rules: RuleConfig): ProfileFormValues;

// src/view.ts
import type { DriveFacts } from '@prb/drives';
import type { DriveRuleItem } from '@prb/eligibility';

export type DraftRuleItem = DriveRuleItem & { params: Record<string, number> | null };

export interface DraftView {
  driveCode: string;
  configVersion: number;
  version: number;
  state: 'draft';
  names: { en: string; bn: string };
  advertisementNo: string;
  window: 'open' | 'upcoming' | 'closed';
  closesAt: string;
  savedAt: string | null;
  form: FormModel;
  values: DraftValues;
  fromProfile: string[];
  allowedOptions: Record<string, string[]>;
  visibleFields: string[];
  sections: { id: string; state: SectionState }[];
  eligibility: { overall: 'eligible' | 'not_eligible' | 'unknown'; rules: DraftRuleItem[] };
  fee: { onlinePaise: number } | null;
}

export function sectionStates(
  rules: RuleConfig,
  savedSections: readonly string[],
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  result: CandidateResult,
): { id: string; state: SectionState }[];

export function buildDraftView(input: {
  facts: DriveFacts;
  rules: RuleConfig;
  window: 'open' | 'upcoming' | 'closed';
  draft: {
    version: number;
    fieldValues: Readonly<Record<string, unknown>>;
    savedSections: readonly string[];
    updatedAt: Date;
  };
  profile: ProfileFormValues;
  birthDate: string;
  onTextError?: (ruleId: string) => void;
}): DraftView;

// src/view-schema.ts (Zod; exported from ./form)
/** null for an answer of another shape. */
export function parseDraftView(value: unknown): DraftView | null;
```

Rules:

- `sectionStates`: a section that is not in `savedSections`: `not_started`. Else `incomplete` when
  a `fieldErrors` item of `result` belongs to the section (`cross_field` by its left field), or
  when a field of the section in `profile.fromProfile` has a stored value that is not the value of
  `profile.values`. Else `complete`.
- `buildDraftView`: `effectiveValues` gives `values` and the result. `form` is a deep copy of
  `rules.form`. `configVersion` is `facts.version`. `savedAt` is `null` when `draft.version` is `1`,
  else `draft.updatedAt.toISOString()`. `fee` is `{ onlinePaise: fee.online }` when the fee has
  `rowId`, else `null`.
- The rule items, in the order of `result.rules`: `age`: `outcome` `meets` for `ageResult`
  `meets`; `does_not_meet` with `reason` `over_age`, `under_age` or `no_band`; `unknown` with
  `reason` `depends_on_form`; `text` `ageRuleText(rules, result.bandId)`, `value`
  `ageValueText(rules, birthDate)`. `min_service` and `min_age_after_service`: P10 (`params.years`
  from `limits.years` and `limits.minYears`). Each other rule: `text` `ruleText(rules, ruleId)`,
  `reason` `null`, `value` `null`, `params` `null`. A `RuleTextError` gives `GENERIC_RULE_TEXT`
  and a call of `onTextError`.
- The view has no key `age`, `bands`, `rows`, `documents`, `content`, `contentHash`, `bandId`,
  `limits` or `valuesUsed`.

- [ ] **Step 1 (red).** `profile-values.unit.test.ts`, `TC-R1-14-52 ...`: for each category,
      gender and state with each of the 4 drive files and `t_obc_split_2024`: `UR` `G`; `SC` `C`;
      `ST` `T`; `OBC` `O`; `EWS` gives `E` and `ews` `true` in `wbp_si_2024`, `G` and `ews` `true`
      in the 3 others; `IN-WB` `"36"`; `IN-AS` `"10"`; `OBC` with `t_obc_split_2024`: no key
      `category` in `values`, `fromProfile` `['birth_date','gender','domicile_state','ews']`,
      `allowedOptions` `{ category: ['A','B'] }`; no result has a key of `NO_CLAIM_VALUES` or
      `post_option` or `paper_language`; the same input with another `driveCode` text gives the
      same result. `view.unit.test.ts`, `TC-R1-14-12 (view) ...` and `TC-R1-14-14 (states) ...`:
      `form` deep-equals `rules.form`; the forbidden keys are not in `JSON.stringify(view)`; the 3
      section states; a stored `category` `G` with a current `C` gives `personal` `incomplete`;
      `savedAt` `null` at version 1; `parseDraftView(JSON.parse(JSON.stringify(view)))` deep-equals
      the view; `parseDraftView({})` is `null`.
- [ ] **Step 2.** Run `pnpm --filter @prb/application test`. Expected: FAIL (no
      `profileFormValues`). Commit: `test(red): TC-R1-14-52`.
- [ ] **Step 3 (green).** Write the 4 source files.
- [ ] **Step 4.** Run `pnpm --filter @prb/application test` and `lint` and `typecheck`. Expected:
      PASS, lines ≥ 95 %. Commit: `feat(application): profile values and draft view (R1-14)`.

## Task 4: The texts `apply.*` in `@prb/ui`

**Depends on:** nothing. **Parallel with:** Tasks 1, 2, 5. **Test cases:** part
`TC-R1-14-49 (i18n keys)`.

**Files:** Modify `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`. Create
`packages/ui/test/apply-i18n.test.ts`.

The English texts (exact). Write a Bengali draft for each key. A `bn` text has no ASCII digit of
its own; the portal fills numbers with Bengali digits.

| Key                                         | English text                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `apply.start.title`                         | `Start your application`                                                                   |
| `apply.start.lead`                          | `We fill the form from your profile. Then you answer the questions of this advertisement.` |
| `apply.start.button`                        | `Start application`                                                                        |
| `apply.start.failed`                        | `We could not start the application. Try again.`                                           |
| `apply.notOpen`                             | `This drive is not open for applications.`                                                 |
| `apply.closed`                              | `Applications for this drive closed on {date}.`                                            |
| `apply.fromProfile`                         | `From your profile.`                                                                       |
| `apply.editProfile`                         | `Edit profile`                                                                             |
| `apply.saveContinue`                        | `Save and continue`                                                                        |
| `apply.savedAt`                             | `Draft saved at {time}`                                                                    |
| `apply.changed`                             | `Your application changed in another window. We loaded the latest answers.`                |
| `apply.failed`                              | `We could not save this step. Try again.`                                                  |
| `apply.allSaved`                            | `You saved each step. You can change your answers until the last date.`                    |
| `apply.steps`                               | `Steps of the application`                                                                 |
| `apply.yes`, `apply.no`, `apply.select`     | `Yes`, `No`, `Select`                                                                      |
| `apply.eligibility.title`                   | `Eligibility check`                                                                        |
| `apply.rule.min_service`                    | `Service: {years} years or more`                                                           |
| `apply.rule.min_age_after_service`          | `Age minus the years of service: {years} years or more`                                    |
| `apply.error.required.enter`                | `Enter "{label}".` (text, number, date)                                                    |
| `apply.error.required.select`               | `Select an answer for "{label}".` (pick list, yes/no)                                      |
| `apply.error.range`                         | `Enter a number from {min} to {max} for "{label}".` (`below_min`, `above_max`)             |
| `apply.error.too_many_decimals.whole`       | `Enter a whole number for "{label}".`                                                      |
| `apply.error.too_many_decimals`             | `Enter "{label}" with {decimals} decimal places or fewer.`                                 |
| `apply.error.wrong_type.number`             | `Enter a number for "{label}".`                                                            |
| `apply.error.wrong_type.date`               | `Enter the day, the month and the year of "{label}".`                                      |
| `apply.error.wrong_type.select`             | `Select one of the answers for "{label}".`                                                 |
| `apply.error.wrong_type.text`               | `Enter text for "{label}".`                                                                |
| `apply.error.not_in_list`                   | `Select one of the answers for "{label}".`                                                 |
| `apply.error.too_long`                      | `Enter {max} characters or fewer for "{label}".`                                           |
| `apply.error.format`                        | `Remove the characters that are not allowed from "{label}".`                               |
| `apply.error.format.name_bn`                | `Use only Bengali letters for "{label}".`                                                  |
| `apply.error.format.name_en`                | `Use only English letters for "{label}".`                                                  |
| `apply.error.format.mobile_in`              | `Enter a 10-digit mobile number for "{label}".`                                            |
| `apply.error.format.pin_in`                 | `Enter a 6-digit PIN code for "{label}".`                                                  |
| `apply.error.format.email`                  | `Enter an e-mail address for "{label}".`                                                   |
| `apply.error.invalid_date`                  | `Enter a real date for "{label}".`                                                         |
| `apply.error.from_profile`                  | `"{label}" comes from your profile. To change it, edit your profile.`                      |
| `apply.error.unknown_field`                 | `"{label}" is not a field of this step. Load the page again.`                              |
| `apply.error.too_large`                     | `This step has too many answers. Load the page again.`                                     |
| `apply.error.cross_field.gt.date`           | `"{left}" must be after "{right}".`                                                        |
| `apply.error.cross_field.gte.date`          | `"{left}" must be on or after "{right}".`                                                  |
| `apply.error.cross_field.lt.date`           | `"{left}" must be before "{right}".`                                                       |
| `apply.error.cross_field.lte.date`          | `"{left}" must be on or before "{right}".`                                                 |
| `apply.error.cross_field.gt.number`         | `"{left}" must be more than "{right}".`                                                    |
| `apply.error.cross_field.gte.number`        | `"{left}" must be the same as "{right}" or more.`                                          |
| `apply.error.cross_field.lt.number`         | `"{left}" must be less than "{right}".`                                                    |
| `apply.error.cross_field.lte.number`        | `"{left}" must be the same as "{right}" or less.`                                          |
| `apply.error.cross_field.gte.number.offset` | `"{left}" must be {offset} or more above "{right}".`                                       |
| `apply.error.cross_field.gt.number.offset`  | `"{left}" must be more than {offset} above "{right}".`                                     |
| `apply.error.cross_field.other`             | `Check "{left}" against "{right}".` (`eq`, `ne`, each other case)                          |

- [ ] **Step 1 (red).** `apply-i18n.test.ts`, `TC-R1-14-49 (i18n keys) ...`: each key of the table
      is in `en.json` and `bn.json`; each `en` text is exactly the text of the table; each `bn`
      text is not empty, is in NFC, is not the `en` text, has the same `{...}` placeholders as the
      `en` text, and has no ASCII digit; no text has `invalid`, `Invalid` or `sorry`;
      `checkTranslations` of `@prb/ui` reports no problem.
- [ ] **Step 2.** Run `pnpm --filter @prb/ui exec vitest run test/apply-i18n.test.ts`. Expected:
      FAIL (the keys do not exist). Commit: `test(red): TC-R1-14-49 (i18n keys)`.
- [ ] **Step 3 (green).** Add the keys to the 2 files.
- [ ] **Step 4.** Run `pnpm --filter @prb/ui test`. Expected: PASS. Commit:
      `feat(ui): texts of the application form (R1-14)`.

## Task 5: `@prb/http`: the codes and the bodies of the draft errors

**Depends on:** nothing. **Parallel with:** Tasks 1, 2, 4. **Test cases:** part
`TC-R1-14-30 (filter)`.

**Files:** Modify `packages/http/src/error.filter.ts` and the test file of `SafeErrorFilter` in
`packages/http/test` (find it with Grep `profile_invalid`).

**Interfaces (exact):**

```ts
// HttpErrorCode gets:
  | 'section_not_found' // 404
  | 'draft_not_found' // 404
  | 'drive_not_open' // 409
  | 'profile_incomplete' // 409: the body also has missingSections
  | 'not_eligible' // 409
  | 'draft_changed' // 409
  | 'draft_invalid'; // 422: the body also has fields with fieldId and params

export interface HttpFieldError {
  path: string;
  code: string;
  fieldId?: string;
  params?: Readonly<Record<string, string | number>>;
}

// CodedHttpException: options gets `missingSections?: readonly string[]`, and the class gets
// `readonly missingSections: readonly string[] | undefined`.
```

The filter: for `draft_invalid` each item is exactly
`{ path, fieldId: fieldId ?? '', code, params: params ?? {} }`. For `profile_incomplete` with
`missingSections` the body is `{ error, missingSections, requestId }`. `profile_invalid` stays
`{ path, code }`. Each other code stays `{ error, requestId }`.

- [ ] **Step 1 (red).** Tests `TC-R1-14-30 (filter) ...`: a `CodedHttpException(422, 'draft_invalid', { fields: [{ path: 'values.a', fieldId: 'a', code: 'above_max', params: { max: 40 }, value: 'secret' } as HttpFieldError] })`
      gives exactly `{ error: 'draft_invalid', fields: [{ path: 'values.a', fieldId: 'a', code: 'above_max', params: { max: 40 } }], requestId }`
      (no key `value`); `profile_incomplete` with `missingSections: ['address']`; each of the 5
      other new codes gives `{ error, requestId }` with its status; `profile_invalid` with
      `fieldId` in an item still gives only `path` and `code`.
- [ ] **Step 2.** Run `pnpm --filter @prb/http test`. Expected: FAIL (type error and wrong body).
      Commit: `test(red): TC-R1-14-30 (filter)`.
- [ ] **Step 3 (green).** Change the filter.
- [ ] **Step 4.** Run `pnpm --filter @prb/http test` and `typecheck`. Expected: PASS. Commit:
      `feat(http): error codes of the application draft (R1-14)`.

## Task 6: API: drive connections, start and read

**Depends on:** Tasks 1, 3, 5. **Test cases:** TC-R1-14-01, -03, -04, -05, -06, -07, -08, -11,
-12, -13.

**Files:**

- Create: `apps/api/src/application/tokens.ts`, `drive-connections.provider.ts`, `draft.store.ts`,
  `drive-reader.ts`, `application-draft.service.ts`, `application-draft.controller.ts`,
  `application-draft.module.ts`; `apps/api/src/drives/profile-input.ts`
- Create (tests): `apps/api/test/draft-world.ts`, `draft-start.test.ts`, `draft-read.test.ts`,
  `drive-connections.unit.test.ts`
- Modify: `apps/api/src/groups.ts`, `apps/api/package.json`,
  `apps/api/src/drives/drive-list.service.ts` (P14),
  `packages/repo-tests/src/db-boundaries.test.ts` (P3)

**Interfaces (exact):**

```ts
// tokens.ts
export const DRIVE_CONNECTIONS = Symbol('DRIVE_CONNECTIONS');

// drive-connections.provider.ts  (the only file of apps/api/src that imports @prb/db/connections)
import {
  createDriveConnections, loadDriveConnectionsConfig,
  DriveNotFoundError, DriveNotReadyError, DriveUnavailableError,
  type DriveConnections, type DriveDatabase,
} from '@prb/db/connections';
export type DriveDb = Kysely<DriveDatabase>;
export type DriveTrx = Transaction<DriveDatabase>;
export { DriveNotFoundError, DriveNotReadyError, DriveUnavailableError };

export class DriveConnectionsHolder implements OnModuleDestroy {
  constructor(make?: () => DriveConnections); // default: createDriveConnections(loadDriveConnectionsConfig(process.env))
  get(driveCode: string): Promise<DriveDb>; // makes the connections at the first call
  onModuleDestroy(): Promise<void>; // destroyAll() when the connections were made
}

// drive-reader.ts
export type CurrentDrive =
  | { ok: true; facts: DriveFacts; rules: RuleConfig; version: number; rulesVersion: string }
  | { ok: false; unreadable?: { version: number; code: string } };
/** DRIVE_CODE_PATTERN first (no query for a bad code), then listReadyDrives, then readConfigVersion. */
export async function readCurrentDrive(db: Kysely<unknown>, driveCode: string): Promise<CurrentDrive>;

// drives/profile-input.ts (moved from DriveListService.profileOf, same body)
export async function profileInputOf(db: Kysely<unknown>, account: CandidateAccount): Promise<ProfileInput>;

// draft.store.ts
export interface DraftRow {
  candidateId: string;
  configVersion: number;
  rulesVersion: string;
  fieldValues: Record<string, unknown>;
  savedSections: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}
export async function readDraft(db: DriveDb | DriveTrx, candidateId: string): Promise<DraftRow | undefined>;
/** insert ... on conflict (candidate_id) do nothing. true when the row was made. */
export async function insertDraft(
  trx: DriveTrx,
  row: { candidateId: string; configVersion: number; rulesVersion: string; fieldValues: Record<string, unknown>; now: Date },
): Promise<boolean>;

// application-draft.service.ts
@Injectable()
export class ApplicationDraftService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) runtime: AccountRuntime,
    @Inject(DRIVE_CONNECTIONS) drives: DriveConnectionsHolder,
    @Inject(LOGGER) logger: Logger,
  );
  start(req: Request, driveCode: string, body: unknown): Promise<{ created: boolean; view: DraftView }>;
  read(req: Request, driveCode: string): Promise<DraftView>;
}

// application-draft.controller.ts
@Controller('candidate/v1/drives/:driveCode/application')
export class ApplicationDraftController {
  @Post() start(@Req() req, @Res({ passthrough: true }) res, @Param('driveCode') code: string, @Body() body: unknown): Promise<DraftView>; // res.status(created ? 201 : 200)
  @Get() read(@Req() req, @Param('driveCode') code: string): Promise<DraftView>;
  @Put() @Patch() @Delete() // 3 handlers, each throws NotFoundException (R1-13 P9)
}
```

`start` (P8): body is not `undefined`, `null` or an object with no own key: `BadRequestException`.
`readCurrentDrive` not ok: `CodedHttpException(404, 'drive_not_found')`; with `unreadable`, first 1
line `drive_config_unreadable`. `windowOf(facts, runtime.now())` is not `open`:
`409 drive_not_open`. `drives.get(code)`: `DriveNotFoundError` and `DriveNotReadyError` give
`404 drive_not_found`. `sessionAccountOf`, `profileInputOf`. A draft that exists: `200`. A section
of `REQUIRED_SECTIONS` in `missingSectionsOf(completeSections)`, or `gender`, `category` or
`permanentStateCode` `null`: `CodedHttpException(409, 'profile_incomplete', { missingSections })`.
`canStartOf('open', precheckDrive(rules, facts).overall)` false: `409 not_eligible`. Else
`withAudit(driveDb, auditContextOf(req, { action: 'application.draft_started', objectType: 'application_draft', objectId: account.id, newValue: { driveCode, configVersion } }), ..., { isolationLevel: 'read committed' })`
with `insertDraft` (`fieldValues` = `profileFormValues(...).values`, `now` = `runtime.now()`). When
`insertDraft` gives `false`, throw a private `DraftExists` error in the transaction (the audit row
rolls back), then read the row and answer `200`. `read`: drive, connection, account,
`readDraft` (`404 draft_not_found`), profile, `buildDraftView`.

- [ ] **Step 1 (red).** Write `draft-world.ts` (see "Conventions of the tests"; in `beforeAll` it
      sets `process.env.CENTRAL_DATABASE_URL` to the `prb_app` URL of `prb_central` and restores
      the old value in `afterAll`) and the tests:
  - `drive-connections.unit.test.ts`: `TC-R1-14-46 (holder) ...`: `make` is not called before the
    first `get`; 2 calls of `get` call `make` 1 time; `onModuleDestroy` calls `destroyAll` 1 time,
    and 0 times when `get` was never called.
  - `draft-start.test.ts`: TC-R1-14-01 (status `201`; the view keys and values of the row; the
    `application_draft` row; no `application` and no `summary_outbox` row; the `audit_event` row
    with `action` `application.draft_started`, `object_type` `application_draft`, `new_value`
    `{"driveCode":"wbp_cons_2024","configVersion":1}`, `device`, `request_id`, `ip`; 1
    `audit_change` `INSERT`); TC-R1-14-03 (10 at the same time, 20 runs: 1 × `201`, 9 × `200`, 1
    row, 1 `audit_event`, no log line `application_draft_failed`); TC-R1-14-04 (3 drive
    databases, each its own row and audit row, none in `prb_central`); TC-R1-14-05 (the 5 clock
    values; (a) and (e) `409` `{"error":"drive_not_open","requestId":<id>}`);
    TC-R1-14-06 (each code: `404` `drive_not_found`; the log line for `t_badhash`; for the 3 last
    codes the count of statements of `pg_stat_database` or a query log shows no new query of the
    request); TC-R1-14-07; TC-R1-14-08 (`not_eligible`, `201`, `201`,
    `profile_incomplete` with `missingSections`, `not_eligible`; each `409` with
    `expectNothingWritten`).
  - `draft-read.test.ts`: TC-R1-14-11 (`404` `draft_not_found`); TC-R1-14-12 (`form` deep-equals
    `rules.form` of each file; the forbidden keys); TC-R1-14-13 (the profile values of `P3`, `P6`,
    `P7`, `P8`, `P9`; `allowedOptions` `{}`; no claim key).
  - TC-R1-14-05 runs 2 times: `TZ=UTC` and `TZ=Asia/Kolkata`.
- [ ] **Step 2.** Run `pnpm install`, `pnpm --filter "api^..." build`, then
      `pnpm --filter api exec vitest run test/draft-start.test.ts test/draft-read.test.ts test/drive-connections.unit.test.ts`.
      Expected: FAIL (`404` for each route; no holder). Commit:
      `test(red): TC-R1-14-01, TC-R1-14-03, TC-R1-14-04, TC-R1-14-05, TC-R1-14-06, TC-R1-14-07, TC-R1-14-08, TC-R1-14-11, TC-R1-14-12, TC-R1-14-13`.
- [ ] **Step 3 (green).** Write the module. `ApplicationDraftModule` provides
      `{ provide: DRIVE_CONNECTIONS, useFactory: () => new DriveConnectionsHolder() }` and the
      service. Register the module in `GROUP_MODULES.candidate` after `DriveListModule`. Add the entry
      `@prb/db/connections` (P3) with its unit test in `packages/db/test/connections-entry.unit.test.ts`.
      Change `db-boundaries.test.ts`: each file is checked after the exact text
      `'@prb/db/connections'` is removed; each forbidden word stays forbidden.
- [ ] **Step 4.** Run the command of Step 2 again, then
      `TZ=Asia/Kolkata pnpm --filter api exec vitest run test/draft-start.test.ts -t TC-R1-14-05`,
      `pnpm --filter api exec vitest run test/drive-list.test.ts test/drive-list-rules.test.ts test/no-migration.test.ts`,
      `pnpm --filter repo-tests test`, `pnpm --filter api typecheck`, `pnpm --filter api lint`.
      Expected: PASS. Commit: `feat(api): start and read an application draft (R1-14)`.

## Task 7: API: save a section

**Depends on:** Task 6. **Test cases:** TC-R1-14-02, -09, -10, -14, -15, -16, -17, -27, -28, -29,
-30, -37, -41, -42, -43, -44, -46, -47, -48.

**Files:**

- Modify: `apps/api/src/application/draft.store.ts`, `application-draft.service.ts`,
  `application-draft.controller.ts`; `apps/api/test/account-routes.test.ts`, `draft-world.ts`
- Create (tests): `apps/api/test/draft-save.test.ts`, `draft-access.test.ts`,
  `draft-audit.test.ts`

**Interfaces (exact):**

```ts
// draft.store.ts
/** update ... where candidate_id = ? and version = ?, version + 1, returning version. undefined
 * when the stored version is not expectedVersion. */
export async function updateDraft(
  trx: DriveTrx,
  change: {
    candidateId: string;
    expectedVersion: number;
    configVersion: number;
    rulesVersion: string;
    fieldValues: Record<string, unknown>;
    savedSections: string[];
    now: Date;
  },
): Promise<number | undefined>;

// application-draft.service.ts
save(req: Request, driveCode: string, sectionId: string, body: unknown): Promise<DraftView>;

// application-draft.controller.ts, in the same controller
@Put('sections/:sectionId') save(@Req() req, @Param('driveCode') code: string, @Param('sectionId') sectionId: string, @Body() body: unknown): Promise<DraftView>;
@Get('sections/:sectionId') @Post('sections/:sectionId') @Patch('sections/:sectionId') @Delete('sections/:sectionId') // each throws NotFoundException
```

`save` (P8): `parseSaveBody(body)` `null`: `BadRequestException`. Drive (`404 drive_not_found`).
Connection, account, `readDraft` (`404 draft_not_found`). The section is not in
`rules.form.sections`: `404 section_not_found`. Window not `open`: `409 drive_not_open`. Profile
(a profile that is not complete: `409 profile_incomplete`). `checkSection(rules, sectionId, body.values, row.fieldValues, profile)`;
`issues` not empty: `CodedHttpException(422, 'draft_invalid', { fields: issues })`. Equal values
(P7): 1 line `application_draft_saved` with `result` `unchanged`, the current view, no write. Else
`body.version !== row.version`: 1 line `application_draft_conflict`,
`CodedHttpException(409, 'draft_changed')`. Else `withAudit` (`read committed`) with
`action` `application.draft_saved`, `objectType` `application_draft`, `objectId` the account ID,
the values of P6, and `updateDraft` (`configVersion` and `rulesVersion` of the version of the draft, L7;
`savedSections` with the section added in the order of the configuration, `now` =
`runtime.now()`). `updateDraft` gives `undefined`: throw a private `VersionMoved` error (the audit
row rolls back); read the row again; equal values give `200` with the current view, else
`409 draft_changed`. The whole method is in the `try`/`catch` of the Global Constraints
(`application_draft_failed`).

- [ ] **Step 1 (red).** Write the tests. The assertions that shape the code:
  - `draft-save.test.ts`: TC-R1-14-17 (`200`; `version` `2`; `savedAt`
    `2024-03-10T06:30:00.000Z`; section states `not_started`, `complete`, `not_started`; the row;
    `audit_event` `application.draft_saved` with `old_value` `{"section":"service","values":{}}`
    and `new_value` `{"section":"service","values":{"service_group":"N","nco":false,"msp":false}}`;
    1 `audit_change` `UPDATE`); TC-R1-14-02 (2 × `200`, the same view, no write);
    TC-R1-14-10 (3 equal `GET` bodies, equal to the body of the last `PUT`, no write);
    TC-R1-14-14 ((b) `values.category` `C`, `personal` `incomplete`, `version` `4`, no write; (c)
    `version` `5`, `personal` `complete`, the audit values `{"section":"personal","values":{"category":"G"}}`
    and `{"section":"personal","values":{"category":"C"}}`); TC-R1-14-15 ((a) `configVersion` `2`,
    the row still `config_version` `1`; (b) `version` `5`, the row `config_version` `2`);
    TC-R1-14-16; TC-R1-14-27 (the stored keys after each step; in (c) the 3 service keys are in
    `old_value.values` and not in `new_value.values`); TC-R1-14-28; TC-R1-14-29
    (`section_not_found`; `draft_not_found` for `P4`; the tables still exist); TC-R1-14-30 ((a),
    (b), (c) `422` `draft_invalid` with `unknown_field` items; (d) to (i) `400` `bad_request`; (j)
    `200`; (k) `413` `payload_too_large`; `Object.prototype` has no new key); TC-R1-14-37 (`409`
    `draft_changed`; `200` no write; `409`; `200` `version` `3`); TC-R1-14-41 ((b), (c), (e) `409`
    `drive_not_open`; (d) `200`).
  - `draft-access.test.ts`: TC-R1-14-42 (each of the 3 routes with each of the 7 callers: `401`,
    body exactly `{"error":"unauthorized","requestId":<id>}`, `Cache-Control: no-store`, no
    write); TC-R1-14-43 ((a) `403` `forbidden`; (b) `DELETE` and `PATCH`: `404` `not_found`; (c)
    the admin group: `404` `not_found` for each route; a `delete` as `prb_app` on
    `application_draft` gives SQLSTATE `42501`); TC-R1-14-44; TC-R1-14-46 ((a) the row of the
    drive in the registry points to a closed port, in a new app; (b) the central PostgreSQL is
    stopped; (c) Redis is stopped: `500`, body exactly `{"error":"internal_error","requestId":<id>}`,
    1 line `application_draft_failed` with `accountId`, `driveCode`, `errorName`, `requestId`, and
    for (c) `session_check_failed`; no line and no body has SQL text, a form value or a profile
    value). Also add the 10 routes to `ALL_ROUTES` of `account-routes.test.ts` (TC-R1-06-58):
    `POST`, `GET`, `PUT`, `PATCH`, `DELETE /candidate/v1/drives/:driveCode/application` and
    `GET`, `POST`, `PUT`, `PATCH`, `DELETE /candidate/v1/drives/:driveCode/application/sections/:sectionId`.
  - `draft-audit.test.ts`: TC-R1-14-47 (exactly 3 new `audit_event` rows in order; 1 `INSERT` and
    2 `UPDATE` `audit_change` rows; no audit row for the repeated start, the reads, the retry, the
    stale save and the invalid save; no new audit row in `prb_central` and the 3 other drive
    databases; `w.pg.link('prb_drive_wbp_cons_2024')` and the chain check of `@prb/audit` pass;
    **Review Focus line 3:** a change of `field_values` by `prb_migrator` with SQL gives 1
    `audit_change` `UPDATE` row with `db_user` `prb_migrator`); TC-R1-14-48 (the row: the columns,
    `saved_sections` with the 3 sections, `field_values` with the answers and their JSON types and
    the 5 profile values (P1); no `application` and no `summary_outbox` row; no other database has
    a value of the draft); TC-R1-14-09 (`runSummaryCopy` of `@prb/summary` 2 times: no
    `summary_outbox` row, no `application` row, no `candidate_summary` row for `P1`, no line
    `summary_drive_failed`).
- [ ] **Step 2.** Run
      `pnpm --filter api exec vitest run test/draft-save.test.ts test/draft-access.test.ts test/draft-audit.test.ts test/account-routes.test.ts`.
      Expected: FAIL (`404` for the `PUT`; the route list). Commit:
      `test(red): TC-R1-14-02, TC-R1-14-09, TC-R1-14-10, TC-R1-14-14, TC-R1-14-15, TC-R1-14-16, TC-R1-14-17, TC-R1-14-27, TC-R1-14-28, TC-R1-14-29, TC-R1-14-30, TC-R1-14-37, TC-R1-14-41, TC-R1-14-42, TC-R1-14-43, TC-R1-14-44, TC-R1-14-46, TC-R1-14-47, TC-R1-14-48`.
- [ ] **Step 3 (green).** Write `updateDraft`, `save` and the handlers.
- [ ] **Step 4.** Run the command of Step 2, then `pnpm --filter api typecheck` and
      `pnpm --filter api lint`. Expected: PASS. Commit:
      `feat(api): save a section of an application draft (R1-14)`.

## Task 8: API: the checks of the configuration and requests at the same time (guard task)

**Depends on:** Task 7. **Test cases:** TC-R1-14-18, -19, -20, -21, -22, -23, -24, -25, -26, -31,
-32, -33, -34, -35, -36, -38, -39, -40, -45.

This is a guard task, as Task 6 of R1-13: the code of Tasks 2, 3 and 7 must already give these
results. Write the tests and commit them as `test(red)`. Each test that fails shows a fault of an
earlier task: repair the code in a `fix:` commit after the test commit. When no test fails, the
task has only the test commit; say so in the hand-off.

**Files:** Create `apps/api/test/draft-checks.test.ts` (18 to 26), `draft-rules.test.ts` (31, 32,
33, 36), `draft-text.test.ts` (34, 35), `draft-concurrency.test.ts` (38, 39, 40, 45).

- [ ] **Step 1 (tests).** Each `422` test checks the status, `error` `draft_invalid`, and the list
      of `{ path, fieldId, code, params }` in order; then `expectNothingWritten`. No API test
      checks a message text (L10). The assertions that shape the code:
  - TC-R1-14-18 (b): 1 item `{ path: 'values.tg_declaration', fieldId: 'tg_declaration', code: 'required', params: {} }`;
    (d) `200` and no `tg_declaration` in the row.
  - TC-R1-14-19: each of (a) to (f) 1 item, `code` `from_profile`; the profile row does not change.
  - TC-R1-14-20 (a): 5 items in the order `service_years`, `service_months`, `service_days`,
    `nco`, `msp`. TC-R1-14-21: `below_min` `{ min: 0 }`, `above_max` `{ max: 40 }`,
    `too_many_decimals` `{ decimals: 0 }`, `wrong_type`, `{ max: 11 }`, `{ max: 29 }`, `required`.
  - TC-R1-14-22 to -26: the codes and params of the rows; TC-R1-14-25 (e):
    `{ path: 'values.msp_to', fieldId: 'msp_to', code: 'cross_field', params: { ruleId: 'msp_order' } }`;
    TC-R1-14-26 (d): `hs_after_x` then `grad_after_hs`.
  - TC-R1-14-31, -32, -36: each save `200`; `eligibility.overall` and the `outcome` and `reason`
    of the named rules; TC-R1-14-32: the rule list has or has not `min_service` and
    `min_age_after_service`, with `params.years`; the text of `age` names the limits of the row
    (for example `18 to 40 years`).
  - TC-R1-14-33: (a) no `values.category`, `fromProfile`
    `['birth_date','gender','domicile_state','ews']`, `allowedOptions.category` `['A','B']`; (c),
    (d) `not_in_list`; (f) `from_profile`.
  - TC-R1-14-34, -35 (**Review Focus line 4**): the stored and the returned text are the same NFC
    code points; `too_long` `{ max: 100 }` and `{ max: 50 }`; `required` for `""` and 3 spaces;
    `format`; (e) the second `PUT` gives `200`, `version` `2`, no write; (i), (j) the text is
    stored as plain text and the table exists.
  - TC-R1-14-38, -39, -40 (20 runs each, a barrier releases the requests together): the counts of
    `200` and `409` `draft_changed`; the row is the values of the `200`; exactly 1 new
    `audit_event` and 1 `audit_change` `UPDATE`; no `500`; no log line with `deadlock`.
  - TC-R1-14-45: `200`; `ip` of the audit row is the address of the test client.
- [ ] **Step 2.** Run
      `pnpm --filter api exec vitest run test/draft-checks.test.ts test/draft-rules.test.ts test/draft-text.test.ts test/draft-concurrency.test.ts`.
      Expected: PASS for a correct earlier task; a FAIL names the fault. Commit:
      `test(red): TC-R1-14-18, TC-R1-14-19, TC-R1-14-20, TC-R1-14-21, TC-R1-14-22, TC-R1-14-23, TC-R1-14-24, TC-R1-14-25, TC-R1-14-26, TC-R1-14-31, TC-R1-14-32, TC-R1-14-33, TC-R1-14-34, TC-R1-14-35, TC-R1-14-36, TC-R1-14-38, TC-R1-14-39, TC-R1-14-40, TC-R1-14-45`.
- [ ] **Step 3 (repair, only when a test fails).** Repair `packages/application` or
      `apps/api/src/application`. Add the missing unit test to the package first.
- [ ] **Step 4.** Run `pnpm --filter @prb/application test` and `pnpm --filter api test`. Expected:
      PASS, coverage of `apps/api` ≥ 80 %. Commit (when there is a repair):
      `fix(api): <the fault> (R1-14)`.

## Task 9: Portal: the page, the start panel and the states with no form

**Depends on:** Tasks 4, 6 (the e2e specs also need Task 7). **Test cases:** TC-R1-14-55, -61,
-62, -63.

**Files:**

- Create: `apps/portal/app/drives/[code]/apply/page.tsx`,
  `apps/portal/app/bn/drives/[code]/apply/page.tsx`,
  `apps/portal/components/apply/ApplyScreen.tsx` (server), `ApplyFrame.tsx`, `StartPanel.tsx`,
  `StartButton.tsx` (client), `ReadOnlyAnswers.tsx`, `display.ts`
- Create (tests): `apps/portal/test/apply-api.test.ts`, `apply-page.test.tsx`,
  `apps/portal/e2e/profile/drives/apply-world.ts`, `apply-start.spec.ts`
- Modify: `apps/portal/lib/candidate-api.server.ts`, `candidate-api.client.ts`,
  `lib/drive-paths.ts`, `apps/portal/package.json`, `apps/portal/e2e/profile/services.ts`

**Interfaces (exact):**

```ts
// lib/candidate-api.server.ts
export type LoadedDraft =
  | { status: 'ok'; value: DraftView }
  | { status: 'unauthorized' }
  | { status: 'drive_not_found' }
  | { status: 'draft_not_found' };
/** GET /candidate/v1/drives/<code>/application. 404 gives the status of its `error` code. Each
 * other status, a timeout, and an answer that parseDraftView refuses, throws. */
export async function loadDraft(
  sessionToken: string | undefined,
  driveCode: string,
): Promise<LoadedDraft>;

// lib/candidate-api.client.ts
export type DraftStartResult =
  | { status: 'started' }
  | { status: 'refused'; code: 'drive_not_open' | 'profile_incomplete' | 'not_eligible' }
  | { status: 'unauthorized' }
  | { status: 'failed' };
/** POST /candidate/v1/drives/<code>/application with the body {}. 200 and 201 give `started`. */
export async function startDraft(driveCode: string): Promise<DraftStartResult>;

// lib/drive-paths.ts
/** `/log-in?returnTo=%2Fdrives%2F<code>%2Fapply`, `/bn/log-in?returnTo=%2Fbn%2Fdrives%2F<code>%2Fapply`. */
export function applyLogInHref(driveCode: string, lang: Lang): string;
/** startHref(driveCode, lang) + `?section=<id>`. */
export function sectionHref(driveCode: string, sectionId: string, lang: Lang): string;

// components/apply/ApplyScreen.tsx
/** The page. No session: redirect(applyLogInHref). drive_not_found: notFound(). */
export async function applyPage(
  lang: Lang,
  driveCode: string,
  sectionParam: string | undefined,
): Promise<ReactElement>;

// components/apply/display.ts
/** The text of a value of a field: the option label, apply.yes or apply.no, formatDate, or the
 * number with formatNumber. */
export function displayValue(field: FieldConfig, value: unknown, lang: Lang): string;
/** The time part of formatDateTime(iso, lang) (the text after the last ", "). */
export function savedTimeOf(iso: string, lang: Lang): string;
```

The 2 `page.tsx` files: `export const dynamic = 'force-dynamic'`; they read `params.code` and
`searchParams.section` and call `applyPage('en' | 'bn', code, section)`. A drive code that
`DRIVE_CODE_PATTERN` refuses gives `notFound()` with no call to the API.

`applyPage`:

1. `loadDraft`. `unauthorized`: `redirect(applyLogInHref(code, lang))`. `drive_not_found`:
   `notFound()`.
2. `draft_not_found`: `loadDrives(token)` and the item of the drive. No item, or `window`
   `upcoming`: a `Notice` with `apply.notOpen`, no form. Else `StartPanel`: the drive name (`h1`),
   the advertisement number, the fee, `EligibilityList` with `rowsOf` of
   `components/drives/rows.ts`. `canStart`: `StartButton` (`apply.start.button`). `not_eligible`:
   the `Notice` of `DriveCard` (`drives.cannotApply`, `drives.cannotApplyHelp`, the link
   `drives.editProfile`), no button. `profile_incomplete`: `drives.profileIncomplete` and the link
   to the profile, no button.
3. `ok` and `window` not `open`: `ApplyFrame` with a `Notice` `apply.closed` (the date with
   `formatDateTime(view.closesAt, lang)`) and `ReadOnlyAnswers` (each visible field with its label
   and `displayValue`), no button.
4. `ok` and `open`: `ApplyFrame` with the form of Task 10. In this task the place of the form
   shows `ReadOnlyAnswers` of the current section.

`ApplyFrame` (P12): the breadcrumb, the drive name as the only `h1`, the list of the sections
(`<nav aria-label={t(lang, 'apply.steps')}>`; each section with its title of the configuration,
its state text `frame.completed`, `frame.inProgress` or `frame.notStarted`, and a link
`sectionHref` for each section that is not the current section), the summary panel
(`frame.summaryTitle`, `frame.post` the drive name, `frame.advtNo`, `frame.category` the label of
the option of `values.category`, `frame.fee` with `formatPaise`, `frame.lastDate` with
`formatDateTime(closesAt)`), and the children. The `<title>` starts with the title of the current
section (`generateMetadata` is not used; set it as the pages of the profile do).

`StartButton`: `startDraft`; `started`: `router.refresh()`; `refused`: `router.refresh()` (the
page then shows the cause); `unauthorized`: `window.location.assign(applyLogInHref)`; `failed`: a
`Notice` with `apply.start.failed`. The button is `disabled` while the call runs.

- [ ] **Step 1 (red).** Tests:
  - `apply-api.test.ts`: `TC-R1-14-61 (api) ...`: `loadDraft` gives `unauthorized` for no token
    and for `401` and makes no `fetch` for no token; `drive_not_found` and `draft_not_found` for
    the 2 `404` bodies; throws for `500` and for a `200` body that `parseDraftView` refuses; it
    sends only the cookie `__Host-prb_session` and `cache: 'no-store'`. `startDraft`: `POST`, the
    body `{}`, `credentials: 'same-origin'`; the 5 results.
  - `apply-page.test.tsx`: `TC-R1-14-63 (page) the page makes no POST`: with a mock of the 2 lib
    files, `applyPage` calls only `loadDraft` and `loadDrives`; `TC-R1-14-62 (page) ...`: the 4
    states of step 2 and step 3 render with no `form` element; 1 `h1`.
  - `apply-start.spec.ts`: TC-R1-14-55 (as changed above: the start panel, the press, then the 5
    read-only values with `apply.fromProfile`, the link "Edit profile" to `/profile`, the 3
    section titles in order, the summary panel values `CONLADYCON24`, `General`, `₹170`,
    `5 April 2024, 11:59 pm`, 1 `h1`, the `<title>`, axe with no WCAG 2.1 AA violation);
    TC-R1-14-61 (the 2 redirects with the exact `returnTo` values; after the log-in the browser is
    on the page); TC-R1-14-62 ((a) to (d); (c) has the status `404`); TC-R1-14-63 (as changed
    above: (a) hover on `/drives`, the counts of `application_draft` and `audit_event` do not
    change; opening the page does not change them; after 1 press, 3 more opens and 1 reload:
    exactly 1 row and 1 `application.draft_started`).
- [ ] **Step 2.** Run `pnpm install`, then `pnpm --filter portal exec vitest run test/apply-api.test.ts test/apply-page.test.tsx`
      and `pnpm --filter portal exec playwright test --project=profile e2e/profile/drives/apply-start.spec.ts`.
      Expected: FAIL (no `loadDraft`; the page gives the not-found page). Commit:
      `test(red): TC-R1-14-55, TC-R1-14-61, TC-R1-14-62, TC-R1-14-63`.
- [ ] **Step 3 (green).** Write the files. In `services.ts` set
      `process.env.CENTRAL_DATABASE_URL = audit.appUrl` before `createApp` (P2).
- [ ] **Step 4.** Run the 2 commands of Step 2, then `pnpm --filter portal typecheck` and
      `pnpm --filter portal lint`. Expected: PASS. Commit:
      `feat(portal): application page and start panel (R1-14)`.

## Task 10: Portal: the form of a section

**Depends on:** Tasks 7, 9. **Test cases:** TC-R1-14-49, -53, -56, -57, -58, -60, -65, -66.

**Files:**

- Create: `apps/portal/components/apply/SectionForm.tsx` (client), `FieldControl.tsx`,
  `formValues.ts`, `messages.ts`, `useDraftSave.ts`
- Create (tests): `apps/portal/test/apply-messages.test.ts`, `apply-check.test.ts`,
  `apply-form-values.test.ts`, `apps/portal/e2e/profile/drives/apply-form.spec.ts`
- Modify: `apps/portal/lib/candidate-api.client.ts`, `components/apply/ApplyScreen.tsx`

**Interfaces (exact):**

```ts
// lib/candidate-api.client.ts
export type DraftSaveResult =
  | { status: 'saved'; view: DraftView }
  | { status: 'invalid'; fields: FieldIssue[] } // 422 draft_invalid
  | { status: 'changed' } // 409 draft_changed
  | { status: 'closed' } // 409 drive_not_open
  | { status: 'unauthorized' }
  | { status: 'failed' };
/** PUT /candidate/v1/drives/<code>/application/sections/<sectionId>. */
export async function saveDraftSection(
  driveCode: string,
  sectionId: string,
  body: { version: number; values: Record<string, unknown> },
): Promise<DraftSaveResult>;

// components/apply/messages.ts
/** The text of an error in the page language. Throws RangeError for a code with no text. */
export function fieldErrorText(lang: Lang, issue: FieldIssue, form: FormModel): string;
/** The text of a rule row: apply.rule.<ruleId> with params.years (P10), else rule.text[lang]. */
export function ruleRowText(lang: Lang, rule: DraftRuleItem): string;

// components/apply/formValues.ts
/** The body values of the visible fields of the section that are not from the profile. */
export function readSectionValues(
  data: FormData,
  fields: readonly FieldConfig[],
): Record<string, unknown>;
```

Rules:

- `FieldControl` by field type: `yes_no`: `ChoiceGroup` `type="radio"` with `apply.yes` (`true`)
  and `apply.no` (`false`); `pick_list`: `ChoiceGroup` radios for 6 options or fewer, else
  `SelectField` with the placeholder `apply.select`; `date`: `DateOfBirth` with `name` the field
  ID; `number`: `TextField` with `inputMode="numeric"`; `text`: `TextField` with `maxLength`. Each
  gets `legend` or `label` = `field.label[lang]`, `hint` = `field.help?.[lang]`, `required`, and
  `error`. No radio is selected with no stored value (TC-R1-14-66). A field of `fromProfile`:
  `TextField` `readOnly` with `displayValue`, the hint `apply.fromProfile`, and no `name`. A field
  of `allowedOptions`: only the options of its list.
- `readSectionValues`: `yes_no`: `'true'` gives `true`, `'false'` gives `false`, else no key;
  `pick_list`: the text, `''` gives no key; `number`: `toAsciiDigits` of `@prb/ui`, then `''`
  gives no key, a text of `^-?[0-9]+(\.[0-9]+)?$` gives the number, each other text stays a text
  (the check gives `wrong_type`); `date`: the 3 parts give `YYYY-MM-DD`; 3 empty parts give no
  key; `text`: the text, `''` gives no key.
- `SectionForm`: 1 `FormSection` for the current section with the primary button
  `apply.saveContinue`. The `onChange` of the form reads the values and sets the visible fields:
  `checkSection(formRulesOf(view.form), sectionId, values, view.values, profileOf(view)).effective`
  through `evaluateCandidate(...).visibleFields`; a field that is not visible is not in the page.
  A field that depends on an answer shows directly after its position in the configuration. No
  check runs while the candidate types.
- `useDraftSave` on submit: `checkSection` (the import is from `@prb/application/form`); `issues`
  not empty: the `ErrorSummary` (it takes the focus) with `fieldErrorText` for each issue, the
  error under each field, the `<title>` with the "Error: " prefix that the profile forms use, and
  no request. Else `saveDraftSection` with `view.version`. `saved`: P13. `invalid`: the same error
  view. `changed`: `router.refresh()` and a `Notice` with `apply.changed`. `closed`:
  `router.refresh()`. `unauthorized`: `window.location.assign(applyLogInHref)`. `failed`: a
  `Notice` with `apply.failed`.
- The head of the panel shows `apply.savedAt` with `savedTimeOf(view.savedAt, lang)` when
  `savedAt` is not `null`. After the last section, the page shows `apply.allSaved`.
- `fieldErrorText`: `required`: `.enter` for `text`, `number`, `date`; `.select` for `pick_list`,
  `yes_no`. `below_min` and `above_max`: `apply.error.range` with `min` and `max` of the field.
  `too_many_decimals`: `.whole` when `decimals` is `0`. `wrong_type`: by field type (`.select`
  for `pick_list` and `yes_no`). `format`: `apply.error.format.<field.format>` when the field has
  a format and the issue is not a control-character case that the browser check can tell, else
  `apply.error.format`. `cross_field`: the rule of `params.ruleId`, the key
  `apply.error.cross_field.<op>.<date|number>` (`.offset` when the offset is not `0`), `left` and
  `right` the labels; each other case `.other`. `label` is `field.label[lang]`. Each number goes
  through `formatNumber(n, lang)` (Bengali digits in `bn`). An unknown field ID uses the ID as
  the label only for `unknown_field`; `too_large` has no label.

- [ ] **Step 1 (red).** Tests:
  - `apply-messages.test.ts`, `TC-R1-14-49 ...`: for each field of the 4 drive files and of
    `t_text_2024`, each code of its type, and each cross-field rule, in `en` and `bn`: the text
    is not empty, is in NFC, `bn` is not `en`, has the label of the language in double quotes, has
    no field ID, no `{` or `}`, no `invalid`, `Invalid` or `sorry`; a `bn` text has no ASCII
    digit. The exact `en` texts of the row (8 texts, for example
    `Enter a number from 0 to 40 for "Service: years".`,
    `"Military service to" must be after "Military service from".`). The code `no_such_code`
    throws.
  - `apply-check.test.ts`, `TC-R1-14-53 ...`: for the bodies of TC-R1-14-18 to -27, the list of
    `fieldId` and `code` of `checkSection(formRulesOf(view.form), ...)` equals the list of
    `checkSection(rules, ...)` and the list of the test-case row. A source check: `useDraftSave.ts`
    imports `checkSection` from `@prb/application/form`, and no file of `apps/portal` has the text
    `below_min` or `above_max` outside `messages.ts`.
  - `apply-form-values.test.ts`, `TC-R1-14-58 (values) ...`: the rules of `readSectionValues`.
  - `apply-form.spec.ts`: TC-R1-14-56 (keyboard only; "Draft saved at 12:00 pm"; "Completed"; the
    draft has `service_group` `H` and `version` `3`); TC-R1-14-57 (no error before the press; the
    5 texts in order; focus on the `ErrorSummary`; `aria-invalid` and `aria-describedby`; the
    `<title>`; no `PUT` request); TC-R1-14-58 (the fields show and hide; the `PUT` body has no
    service length key); TC-R1-14-60 (the page opens on "Education"; the stored answers show);
    TC-R1-14-65 (tab B shows `apply.changed` and then the values of tab A; `version` `3`);
    TC-R1-14-66 (no radio selected; the error text
    `Select an answer for "Transgender declaration".`).
- [ ] **Step 2.** Run
      `pnpm --filter portal exec vitest run test/apply-messages.test.ts test/apply-check.test.ts test/apply-form-values.test.ts`
      and `pnpm --filter portal exec playwright test --project=profile e2e/profile/drives/apply-form.spec.ts`.
      Expected: FAIL (no `fieldErrorText`; the page has no form). Commit:
      `test(red): TC-R1-14-49, TC-R1-14-53, TC-R1-14-56, TC-R1-14-57, TC-R1-14-58, TC-R1-14-60, TC-R1-14-65, TC-R1-14-66`.
- [ ] **Step 3 (green).** Write the files. `ApplyScreen` shows `SectionForm` for an open draft.
- [ ] **Step 4.** Run the 2 commands of Step 2, `pnpm --filter portal test`,
      `pnpm --filter portal typecheck`, `pnpm --filter portal lint`. Expected: PASS. Commit:
      `feat(portal): section form of the application draft (R1-14)`.

## Task 11: Bengali page, accessibility, source guard and documents

**Depends on:** Task 10. **Test cases:** TC-R1-14-54, -59, -64.

**Files:**

- Create (tests): `packages/repo-tests/src/application-draft-source.test.ts`,
  `apps/portal/e2e/profile/drives/apply-bengali.spec.ts`, `apply-a11y.spec.ts`
- Modify: `README.md`; the files of Tasks 9 and 10 when a test shows a fault

- [ ] **Step 1 (tests).**
  - `application-draft-source.test.ts`, `TC-R1-14-54 ...`: it reads each `.ts` and `.tsx` file of
    `apps/api/src/application`, `apps/portal/components/apply`,
    `apps/portal/app/drives/[code]`, `apps/portal/app/bn/drives/[code]` and
    `packages/application/src`. No file has: a drive code of `drives/`, `ExamID`, `examId`,
    `sql.raw`, `EXEC`, a field ID of a drive file (the test reads the IDs from the 4 files of
    `drives/`; the IDs `gender`, `category` are checked as quoted text), `service_months`,
    `service_days`, `candidate_account`, `candidate_profile`, `drive_database`,
    `drive_config_version`, `new Date()` or `Date.now(`. `packages/application/src` has no
    `node:` import and no import of `@prb/db`, `kysely` or `pg`. The files of
    `packages/application/src` that `form.ts` reaches import only `@prb/rules`, `@prb/drives` and
    `zod`. Only `draft.store.ts` has the text `application_draft` as a table name of a query.
  - `apply-bengali.spec.ts`, TC-R1-14-59 (**Review Focus line 4**): `<html lang="bn">`; the
    section titles and the labels are the `bn` texts of the configuration; the account name in
    Bengali shows; the computed font family of a Bengali label starts with `Noto Sans Bengali` and
    the font file comes from the origin of the portal; no element has a horizontal overflow; the
    page text has no U+FFFD; the error has `৪০` and `পরিষেবা: বছর`; the language switch goes to
    `/drives/wbp_cons_2024/apply` with `<html lang="en">` and the same stored values.
  - `apply-a11y.spec.ts`, TC-R1-14-64: axe (WCAG 2.1 AA tags) in English Light, Bengali, High
    contrast and Dark with the errors of TC-R1-14-57 on the page: no violation; each pick list
    and each yes/no field is a `fieldset` whose `legend` is the label; each input has a visible
    `label`; each required control has `required` and its `*` has `aria-hidden`; each number
    field has `inputmode="numeric"`; at 320 px no horizontal scroll and the button has the full
    width; with `A+` and 200 % no text is cut; each radio and input has a target of 48 × 48 CSS px
    or more.
- [ ] **Step 2.** Run `pnpm --filter repo-tests exec vitest run src/application-draft-source.test.ts`
      and
      `pnpm --filter portal exec playwright test --project=profile e2e/profile/drives/apply-bengali.spec.ts e2e/profile/drives/apply-a11y.spec.ts`.
      Expected: PASS for a correct earlier task; a FAIL names the fault. Commit:
      `test(red): TC-R1-14-54, TC-R1-14-59, TC-R1-14-64`.
- [ ] **Step 3 (repair and documents).** Repair each fault in the files of Tasks 2 to 10. In
      `README.md`, in the part of the API settings, add: the candidate group reads
      `DRIVE_POOL_MAX` (1 to 50, default 5) and opens 1 pool for each drive database at the first
      draft request, with the login of `CENTRAL_DATABASE_URL`.
- [ ] **Step 4.** Run the full gate commands: `pnpm lint`, `pnpm typecheck`, `pnpm format:check`,
      `pnpm test`, and `pnpm --filter portal test:e2e`. Expected: PASS; coverage 80 % for each
      changed package and 95 % for `@prb/application`. Commit:
      `docs: drive connections of the API (R1-14)` and, when there is a repair,
      `fix(portal): <the fault> (R1-14)`.

---

## Notes for later items

- **R1-15:** the uploads attach to the draft row and use its `version`. `requiredDocuments` of the
  engine result is not in the view yet; R1-15 adds it.
- **R1-16:** the final submit checks each section again, moves the draft into `application` (with
  the typed columns of §6.3, the application number and the outbox row), and makes the profile
  snapshot. After the submit, `start` and `save` of this item must give `409`. R1-16 decides what
  happens to the `application_draft` row.
- **R1-23:** a draft has no `candidate_summary` row (L1). See OQ1.
- **R1-29:** the rule "ready + highest recorded version" is in `readCurrentDrive` and in
  `listReadyDrives`; the "published" state changes these 2 places. A draft reads its own version
  with `readDriveVersion` (`readConfigVersion`).
- **The corrigendum item (§8.4):** a draft keeps its configuration version. The corrigendum
  re-check checks the drafts against the new version and, after the approval of a PRB admin,
  updates `config_version`, `rules_version` and drops the values of fields that the new version
  does not have.

## Design conflicts / owner questions

| No. | Design section and decision                                                                                                                                | Problem                                                                                                                                                                                                                                                                                                                                    | Options                                                                                                                                                                                                                                                                                                     | Recommendation                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OQ1 | §6.2 "The draft is in the drive database from the first save"; §6.1 application index; §6.4 "'My applications' ... read only this row"; §6.3 typed columns | L1 puts the draft in `application_draft`, not in `application`. So a draft has no outbox row, no `candidate_summary` row and no typed column. "My applications" (R1-23) cannot show a draft from the summary, the statistics of R1-04 do not count drafts, and the corrigendum check of §8.4 must read `application_draft` for the drafts. | (a) Keep the table (L1). R1-23 or R1-16 adds an outbox row for drafts if the owner wants drafts in "My applications". (b) Use `application` with `state` `draft`: `application_no` and `name` become nullable, and each draft makes summary rows.                                                           | (a). The owner must confirm that "My applications" can show drafts in a later item.                                                                    |
| OQ2 | §8.4 point 4 "Each application records the version that checked it"; corrigendum "checks all drafts"                                                       | A draft starts with version N. A higher version N+1 is current at a later save.                                                                                                                                                                                                                                                            | (a) The save uses N+1 and updates `config_version`. (b) The draft keeps N until the corrigendum job of §8.4 moves it (built, after the item gate).                                                                                                                                                          | (b): it follows §8.4 "The system changes nothing before this approval". The owner confirms it in the PR.                                               |
| OQ3 | §8.1 "labels and help text in English and Bengali"; §16                                                                                                    | Who makes the error texts.                                                                                                                                                                                                                                                                                                                 | (a) The API gives codes, params and labels; the portal makes the texts from `packages/ui/i18n` (L10). (b) The API gives the texts too.                                                                                                                                                                      | (a). It follows the owner rule for new texts.                                                                                                          |
| OQ4 | §8.1 "the form definition: sections"; `docs/ux` §5.2 (the frame with 5 steps); R1-38 `FormStepFrame`                                                       | `FormStepFrame` has the 5 fixed steps of the legacy form. The sections of a drive come from the configuration (3 or 4). The area rule of this item does not allow a component change in `@prb/ui`.                                                                                                                                         | (a) The portal has its own `ApplyFrame` with the same CSS classes (P12). (b) A later item gives `FormStepFrame` a `steps` property and the portal uses it. (c) The configuration sections become parts of step 1 of the 5 steps.                                                                            | (a) now, then (b) in the item that adds the upload and preview steps (R1-15, R1-16), when the full list of steps is known.                             |
| OQ5 | §16 "The application database login has only the permissions it needs"; R1-02 note 2; TC-R1-02-04                                                          | L2 needs `@prb/db` in `apps/api/src`. The test `db-boundaries.test.ts` of R1-02 forbids this text in each file of `apps/api/src`, because `@prb/db` also has the migration functions. The API image then has the `@prb/db` code (not the migration login).                                                                                 | (a) 1 named provider file can import `@prb/db`; each other forbidden word stays forbidden (P3). (b) Move `DriveConnections` to an entry `@prb/db/connections` with no migration code, and allow only that entry. (c) Use `openAuditDatabases` of `@prb/audit` (pools of 2, no cache; not fit for the peak). | (b) in this item (lead change): the entry has no migration code, and the R1-02 test still forbids each migration word and each other `@prb/db` import. |
| OQ6 | §6.2 point 2 "The candidate checks the data and confirms it"                                                                                               | P1: the profile values that the candidate confirmed are stored in `field_values`, and a profile change makes the section `incomplete` until the next save. The test-case file has 2 forms (TC-R1-14-01 and TC-R1-14-48).                                                                                                                   | (a) P1. (b) Store no profile value; then "confirmed" is only the section ID in `saved_sections`, and a profile change does not show.                                                                                                                                                                        | (a).                                                                                                                                                   |
| OQ7 | Owner rule "Bengali texts are drafts"                                                                                                                      | Task 4 adds about 50 Bengali draft texts (the form errors).                                                                                                                                                                                                                                                                                | The Bengali reader of the Board checks them before the release.                                                                                                                                                                                                                                             | Add them to the list of texts for the reader.                                                                                                          |

No decision of the design is changed by this plan.
