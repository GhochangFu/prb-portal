# R1-13 Drive List with Eligibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A candidate with a session sees the drives that are open now or open soon. For each
drive, the candidate sees the result of each eligibility rule against the current profile, in
English and in Bengali, before the application starts. The result is advisory and read-only. The
form of R1-14 makes the final check.

**Architecture:** The item has 6 parts.

- **`@prb/eligibility` (new package, `packages/eligibility`).** Pure code, no `node:` import, no
  database. It maps the profile values to the drive values (`driveValuesOf`), runs the engine for
  each value set (`precheckDrive`), makes the texts in English and Bengali (`ruleText`,
  `ageRuleText`, `ageValueText`), and makes 1 item of the answer (`buildDriveItem`, `windowOf`,
  `canStartOf`, `orderDrives`). It uses only `evaluateCandidate` of `@prb/drives`, the types of
  `@prb/rules`, and the constants of `@prb/profile/rules`.
- **`@prb/rules` (1 new function).** `ageOn(birthDate, referenceDate)` gives the age in years,
  months and days. All age arithmetic stays in the engine package (owner decision O4).
- **`@prb/drive-config` (1 new read function).** `listReadyDrives(db)` in the entry
  `@prb/drive-config/read`. Only this package has SQL for `drive_database` and
  `drive_config_version` (design §5.1).
- **`apps/api`, candidate group.** `DriveListModule` in `apps/api/src/drives/`:
  `GET /candidate/v1/drives` behind `LoginGuard`. No write, no audit row, no cache in the process.
- **`@prb/ui` (small additive changes).** The third state `unknown` of `EligibilityRow`, the new
  texts in `i18n/en.json` and `i18n/bn.json`, `formatPaise`, and `PORTAL_ROUTES.adverts`.
- **`apps/portal`.** `/drives` and `/bn/drives`: a server page that reads the list from the
  candidate group with the session cookie. No client component.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, NestJS 12, Kysely 0.29, `pg` 8,
PostgreSQL 16, Redis 7, Next.js 16 (App Router), React 19, Vitest 5 with V8 coverage, supertest,
Playwright with `@axe-core/playwright`. pnpm 11. No new outside dependency. No database migration.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §11.1 item 3 (also §5.1, §6.1,
§6.2, §8.1, §8.2, §8.4 point 3, §14, §16). Test cases:
`docs/superpowers/plans/items/R1-13-drive-list.test-cases.md` (39 cases, TC-R1-13-01 to
TC-R1-13-39). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** Task 9 changes the row R1-13 of `ROADMAP.md` to `review` and corrects the M3 note
(lead instruction).

---

## Open questions (not decided by the owner)

**Owner answers of 2026-12-10 (PR #50):** Q1, Q2, Q4, Q5, Q6, Q7 and Q8: option (a), as built. Q3:
not as built: `OBC` maps to the single OBC option `O`; only a past drive with `A` and `B` and no
`O` checks `OBC` as `A` and as `B`. The Bengali texts stay drafts for the Board's Bengali reader.
The text below is the state before these answers.

The questions Q1 to Q8 of the test-case file are open. The lead agent told the planner to build the
proposal of the test designer for each question. These are working defaults, not owner decisions.
The pull request lists them as open owner questions. Each default is in 1 place, so a change is
small.

| Question | What this plan builds (the proposal)                                                                                                          | The 1 place to change                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Q1       | Profile not complete: the drive shows, with `overall` `profile_incomplete`. Only `personal` and `address` decide it.                          | `REQUIRED_SECTIONS` in `packages/eligibility/src/item.ts` |
| Q2       | Claim fields get the "no claim" value. An over-age result with a possible claim band is `unknown`. A choice field is checked for each option. | `NO_CLAIM_VALUES` in `mapping.ts`; `precheck.ts`          |
| Q3       | Owner decision 2026-12-10: `OBC` is the single OBC option `O`; only a past drive with `A` and `B` and no `O` checks `A` and `B`.              | `CATEGORY_CODES` in `mapping.ts`                          |
| Q4       | The state of domicile is the state of the permanent address: `IN-WB` gives `"36"`, each other state gives `"10"`.                             | `DOMICILE_CODES` in `mapping.ts`                          |
| Q5       | A drive is listed when `drive_database.state` is `ready` and it has 1 or more recorded versions. The highest version is used.                 | `listReadyDrives` in `packages/drive-config/src/read.ts`  |
| Q6       | A drive before its window is in the list (`upcoming`, `canStart` `false`). A drive after its window is not.                                   | `windowOf` in `packages/eligibility/src/window.ts`        |
| Q7       | The list gives the online fee in paise.                                                                                                       | `buildDriveItem` in `item.ts`                             |
| Q8       | The page is `/drives` and `/bn/drives`. `PORTAL_ROUTES.adverts` is `/drives`.                                                                 | `packages/ui/src/shell/routes.ts`                         |

The answer has the form of the section "Proposed response (DL)" of the test-case file, with the
same key names and the same key order.

## Planner decisions (names and values that the design leaves to the builder)

The lead agent can change one. Then the lead agent tells the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The pure logic is in a new package `@prb/eligibility`. Cause: it needs `@prb/drives` (`evaluateCandidate`, `DriveFacts`) and the profile lists of `@prb/profile/rules`. `@prb/rules` must not know the profile, and `@prb/drives` must not depend on `@prb/profile`. The package has line coverage 95 % (the setting of `packages/drives/vitest.config.ts`), because it decides an eligibility result. The CI job `test (apps)` takes each package that is not in another group, so `ci.yml` does not change. |
| P2  | `ageOn` is in `@prb/rules` (file `src/age-value.ts`), not in `@prb/eligibility`. Cause: owner decision O4 and TC-R1-13-31 ("the age comes only from `@prb/rules`"). `@prb/rules` keeps its 95 % coverage.                                                                                                                                                                                                                                                                                                     |
| P3  | The mapping reads the option codes of the form fields of each drive. The field IDs that it reads are constants of `mapping.ts`: `gender`, `category`, `domicile_state`, `ews`, the birth date field of `rules.age.birthDateField`, and the claim fields of `NO_CLAIM_VALUES` (`service_group` `N`, `nco` `false`, `msp` `false`, `departmental` `false`). A value goes to the engine only when the drive has the field and, for a pick-list, the option code. No code branches on a drive code.               |
| P4  | A choice field is a pick-list field that is not a profile field, not a claim field, and that a leaf of an eligibility rule (`when` or `check`) or of an age band (`when`) names. In the 4 drives this is `post_option` only. `paper_language` is read by no rule, so its options give the same result and it is not expanded.                                                                                                                                                                                 |
| P5  | The claim check (Q2 point 2) runs the engine again: for a value set with the age result `over_age`, each other combination of the values of the claim fields that an age band names. When 1 run gives the age rule `meets` or `unknown`, the reason is `depends_on_claim`. The limit is `MAX_RUNS` = 256 engine runs for the value sets and 256 for the claim combinations of 1 value set. Above the limit: the choice fields get no value, and the claim check answers "possible". No own date arithmetic.   |
| P6  | The templates of the rule texts (English and Bengali) and the 2 month tables are data in `packages/eligibility/src/templates.ts`. The API cannot import `@prb/ui` (a React package). A portal test compares the dates of the package with `formatDate` of `@prb/ui` (no drift). The texts of the `reason` codes and of the page are in `packages/ui/i18n/*.json`. Other option: an entry `@prb/ui/text` with no React import; it needs a dependency of the API on `@prb/ui`.                                  |
| P7  | A rule whose text the package cannot make (an unknown field, an unknown option code, an operator with no template) throws `RuleTextError` in the unit tests (TC-R1-13-21). In the API, `buildDriveItem` catches it, gives the generic text ("A rule of this advertisement") and calls `onTextError`; the API writes 1 log line `drive_rule_text_missing` with the drive code and the rule ID. No empty text, no `500`.                                                                                        |
| P8  | The API has no cache of the configurations: each request reads the list and each listed version through `readConfigVersion`, which checks the content hash (§5.1: no state in the API; TC-R1-13-07 and TC-R1-13-26). The cost grows with the number of ready drives. A measurement of the load test (§15) decides a cache. R1-29 adds the "published" state.                                                                                                                                                  |
| P9  | The controller has a second handler `@All()` after the `GET` handler. It throws `NotFoundException`. Cause: TC-R1-13-30 (b). NestJS runs no guard for a path with no route, so without the handler a `POST` from another site gets `404`, not `403`. With the handler, `LoginGuard` checks the `Origin` first.                                                                                                                                                                                                |
| P10 | Log events: `drive_config_unreadable` (warn: `driveCode`, `version`, `code`, `requestId`), `drive_rule_text_missing` (warn: `driveCode`, `ruleId`, `requestId`), `drive_list_failed` (error: `accountId`, the error name and code of `errorFields`, `requestId`). A good read writes no line. No line has a profile value or a part of a configuration.                                                                                                                                                       |
| P11 | The drive list does not decrypt the Aadhaar number: it calls `buildProfileView` with `aadhaar: null`. It needs only `completeSections` and 4 values. So it writes no line `aadhaar_decrypt_failed` (TC-R1-13-22 (e)).                                                                                                                                                                                                                                                                                         |
| P12 | "Start application" links to `/drives/<driveCode>/apply` (and `/bn/...`), from `startHref` of `apps/portal/lib/drive-paths.ts`. R1-14 makes that page. Until then the link gives the not-found page of the portal.                                                                                                                                                                                                                                                                                            |
| P13 | Portal e2e: the specs are in `apps/portal/e2e/profile/drives/`, so the Playwright project `profile` runs them with its services and `playwright.config.ts` does not change. The test clock is a file `clock` in the temporary directory of the services process: `services.ts` gives the candidate group `now: () => <the time of the file, else the real time>`. This code is only in `apps/portal/e2e`. No production setting has a clock.                                                                  |
| P14 | API tests: the 4 drives of `D4` are recorded 1 time for each test file with `recordDriveConfig` of `@prb/drive-config` and the files of `drives/`. A test drive (`t_*`) and a version 2 are rows that the test puts in as the superuser (a seed, as the profile reset of R1-12), with the content and the hash of `loadDriveConfigText`.                                                                                                                                                                      |

---

## Test case → task

| Test cases                                                              | Task | Test files                                                                                                                        |
| ----------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-13-08, -09                                                        | 1    | `packages/eligibility/test/mapping.unit.test.ts`                                                                                  |
| TC-R1-13-10, -33                                                        | 2    | `packages/eligibility/test/precheck.unit.test.ts`, `window.unit.test.ts`                                                          |
| TC-R1-13-19, -20, -21                                                   | 3    | `packages/rules/test/age-value.unit.test.ts`, `packages/eligibility/test/texts.unit.test.ts`, `item.unit.test.ts`                 |
| (parts `(store)` of TC-R1-13-06 and -07)                                | 4    | `packages/drive-config/test/list-ready.test.ts`                                                                                   |
| TC-R1-13-01, -02, -03, -04, -05, -06, -07, -22, -23, -24, -28, -29, -30 | 5    | `apps/api/test/drive-list.test.ts`, `drive-list-unpublished.test.ts`, `account-routes.test.ts`                                    |
| TC-R1-13-11, -12, -13, -14, -15, -16, -17, -18, -25, -26, -27, -31, -32 | 6    | `apps/api/test/drive-list-rules.test.ts`, `packages/repo-tests/src/drive-list-source.test.ts`                                     |
| (parts `(i18n keys)` of TC-R1-13-21 and `(format)` of TC-R1-13-32)      | 7    | `packages/ui/test/components/EligibilityList.test.tsx`, `packages/ui/test/drives-i18n.test.ts`, `packages/ui/test/format.test.ts` |
| TC-R1-13-34, -35, -37, -38                                              | 8    | `apps/portal/test/drives-*.test.ts(x)`, `apps/portal/e2e/profile/drives/list.spec.ts`, `session.spec.ts`                          |
| TC-R1-13-36, -39                                                        | 9    | `apps/portal/e2e/profile/drives/bengali.spec.ts`, `mobile.spec.ts`                                                                |

Count: 2 + 2 + 3 + 0 + 13 + 13 + 0 + 4 + 2 = 39. Each test case has exactly 1 owner task. The name
of each test starts with its ID. 6 test cases have a part in another task, because the part needs
the code of that task. The other task adds 1 more `it` with the same ID and the text in brackets:
TC-R1-13-06 `(store)` and TC-R1-13-07 `(store)` (Task 4), TC-R1-13-21 `(i18n keys)` and
TC-R1-13-32 `(format)` (Task 7), TC-R1-13-24 `(d)`, TC-R1-13-31 `(portal sources)` and TC-R1-13-32
`(page)` (Task 8). TC-R1-13-90 to TC-R1-13-99 are in no task.

## Task order and parallel work

Each task is 1 pair of commits: `test(red)` and then the code commit. Task 6 is a guard task (see
the task).

```
Wave 1 (parallel):  Task 1 → Task 2 → Task 3        Task 4        Task 7
Wave 2:             Task 5 (after 3, 4) → Task 6
Wave 3:             Task 8 (after 5, 7) → Task 9
```

- **Independent:** Tasks 1 to 3 (`packages/eligibility`, 2 files of `packages/rules`), Task 4
  (`packages/drive-config`) and Task 7 (`packages/ui`) touch different packages.
- **Not independent:** Tasks 1 to 3 change the same package. Tasks 5 and 6 change the same test
  world. Tasks 8 and 9 change the same portal components. Do each group in sequence.

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`, no `nosemgrep`.
- NestJS for the back end. One code base with the groups `candidate` and `admin` (`API_GROUP`,
  §5.1). `DriveListModule` is only in `GROUP_MODULES.candidate`.
- A module never reads the tables of another module (§5.1). No file of `apps/api`, `apps/portal`
  or `packages/eligibility` has the text `drive_database`, `drive_config_version`,
  `candidate_profile` or `candidate_account`. The drive list uses only: `findAccountById` (through
  `sessionAccountOf`), `readProfileRow`, `readAddressMasters`, `buildProfileView`,
  `WEST_BENGAL_STATE_CODE`, `CATEGORIES`, `GENDERS` of `@prb/profile`; `evaluateCandidate` and the
  types of `@prb/drives`; the types and `ageOn` of `@prb/rules`; `listReadyDrives` and
  `readConfigVersion` of `@prb/drive-config/read`.
- Rules are data, not code (§8.2). No file of the item has a drive code (`kp_si_2023`,
  `kp_cons_2024`, `wbp_si_2024`, `wbp_cons_2024`), `ExamID` or `examId`, except test files and
  fixtures.
- No dynamic SQL from user input (§16). The 1 new SQL statement is a fixed text of the Kysely `sql`
  tag with no parameter. No `sql.raw(`, `sql.lit(`, `sql.id(`, `sql.ref(`, `sql.table(`. The route
  reads no query parameter, no path parameter and no body.
- Each endpoint checks the login and the permission on the server (§16). `LoginGuard` denies by
  default. No route of this item has `@Public()`. The account ID comes only from the session.
- Every data change writes to the audit log (§14). **This item changes no data.** It has no
  `withAudit` call, no `insert`, no `update` and no `delete`. TC-R1-13-25 is the evidence.
- Error responses show no technical detail (§16). Each error body is exactly
  `{ "error": <code>, "requestId": <uuid> }`. The service catches each error of its database
  calls, writes 1 log line with `errorFields(error)` of `@prb/audit`, and throws
  `InternalServerErrorException`.
- No secret in code, configuration files, logs or test fixtures (§16). Test data is synthetic.
- The time comes only from the service clock (`runtime.now()`), as in R1-12. No `new Date()` and
  no `Date.now()` in `apps/api/src/drives` or in `packages/eligibility/src`.
- The tests use real PostgreSQL and Redis. No test is skipped. The local environment has no
  Docker: each integration command of this plan starts with
  `TEST_POSTGRES_URL=postgres://postgres:test@localhost:5432/postgres TEST_REDIS_URL=redis://localhost:6379`
  (written below as `$TEST_ENV`).
- Line coverage: 80 % or more for each changed package; 95 % for `@prb/rules` and for
  `@prb/eligibility`.
- All text of a screen comes from `packages/ui/i18n/en.json` and `bn.json`, from the answer of the
  API, or from a format function of `@prb/ui`. `bn.json` has each key of `en.json`. The portal uses
  only components of `@prb/ui`.
- Do not change `.github/workflows/ci.yml`, `packages/config`, `apps/console`, or an app bootstrap
  (`apps/api/src/app.factory.ts`, `main.ts`). The only change to `apps/api/src/groups.ts` is the
  registration of the module.
- Another session (R1-44) works in the sign-in and account pages of `apps/portal`. Change a shared
  file only as the section "Shared files changed" says.
- Run `pnpm exec prettier --write` on each changed file before the commit.

## Review Focus

No Review Focus line of the build plan has "R1-13" as its owner (lines 1 to 5 name R1-18, R1-02,
R1-03, R1-08 and R1-17, R1-05). 2 lines apply through the test cases. They are copied here, with
the test steps that pin them.

- **Line 3 (R1-03, used again).** "Someone changes data with direct SQL, not through the API. ...
  the audit trigger records the change with the database user, and the hash chain check still
  passes." The drive list does not trust a changed row: a version whose content does not match its
  hash is not listed. Test step: Task 5 (TC-R1-13-06, `t_badhash`).
- **Line 4 (the part for forms).** "Names in Bengali ... forms and PDFs show Bengali text
  correctly." The item has no name of a person. The Bengali names of the drives and the Bengali
  rule texts apply. Test steps: Task 3 (TC-R1-13-19, TC-R1-13-21), Task 5 (TC-R1-13-01, the same
  bytes), Task 9 (TC-R1-13-36).

## Conventions of the tests

These come from the test-case file ("Test data"). Use the same names in the test code.

- `$TEST_ENV`: the 2 settings of "Global Constraints".
- `E`: `useProfileWorld()` of `apps/api/test/profile-world.ts`. `D4`: `useDriveListWorld()` of
  `apps/api/test/drive-list-world.ts` (Task 5). It wraps `useProfileWorld()`.
- `T1` `2024-03-10T06:30:00.000Z`, `T2` `2023-09-10T06:30:00.000Z`, `T3`
  `2025-01-01T06:30:00.000Z`: constants of `drive-list-world.ts`. `setClock(w, iso)` calls
  `w.at((Date.parse(iso) - T0) / 1000)`.
- **After each change of the clock, log in again.** A session of another clock time is past its
  idle end.
- `cand(w, c, { dob, gender, category, state })`: `seedAccount` with a new mobile number and
  e-mail address for each call, `login`, then the R1-12 routes: personal
  `{ fatherName: 'SUBRATA MONDAL', motherName: 'MITA MONDAL', gender, category }` (version 0), the
  address `ADDR1` (`IN-WB`) or `ADDR3` (`IN-AS`) with `communicationSameAsPermanent` `true`
  (version 1), `EDU1` (version 2), `LANG1` (version 3). It returns `{ id, cookie, mobile, password }`.
- `P1` = `cand(1995-06-15, male, UR, IN-WB)`. `P2` = `cand(1995-06-15, male, OBC, IN-AS)`. `P3` =
  `cand(1998-06-15, female, UR, IN-WB)`. `P4` = `cand(1998-06-15, male, UR, IN-WB)`.
- `DRIVES` = `/candidate/v1/drives`. `list(c, cookie)` gives the answer of `GET DRIVES`.
  `itemOf(res, driveCode)` gives the item of a drive or fails the test. `ruleOf(item, ruleId)`
  gives the rule row.
- "No change": the helper `expectNothingWritten(w, fn)`: the row counts of each table of
  `prb_central` and of each database `prb_drive_*`, and the counts of `audit_event` and
  `audit_change` of each database, are the same before and after `fn`.
- A search of log lines reads each field value except `time`.
- The planner checked these values by hand against the 4 files of `drives/` and `age.ts`:
  `1995-06-15` on `2024-01-01` is 28 years 6 months 17 days; on `2023-01-01` it is 27 years 6
  months 17 days; `1990-06-15` on `2024-01-01` is 33 years 6 months 17 days.

---

## Task 1: Package `@prb/eligibility` and the mapping of the profile values

**Depends on:** nothing. **Parallel with:** Tasks 4, 7. **Test cases:** TC-R1-13-08, TC-R1-13-09.

**Files:**

- Create: `packages/eligibility/package.json`, `tsconfig.json`, `tsconfig.build.json`,
  `vitest.config.ts`, `src/index.ts`, `src/mapping.ts`
- Create (tests): `packages/eligibility/test/support/drives.ts`, `test/mapping.unit.test.ts`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

`package.json`: name `@prb/eligibility`, the fields and scripts `build`, `lint`, `typecheck`,
`test`, `test:ci` of `packages/drives/package.json` (no `test:browser`, no `candidates:write`),
1 entry `.`, and `"dependencies": { "@prb/drives": "workspace:*", "@prb/profile": "workspace:*", "@prb/rules": "workspace:*" }`.
Copy `tsconfig.json`, `tsconfig.build.json` and `vitest.config.ts` (95 % lines) of
`packages/drives`. Import the profile lists only from `@prb/profile/rules` (no database code).

**Interfaces (exact):**

```ts
// packages/eligibility/src/mapping.ts
import type { RuleConfig } from '@prb/rules';
import type { Category, Gender } from '@prb/profile/rules';

/** The 4 profile values that the rules of a drive can read. No other profile value comes in. */
export interface ProfileFacts {
  dateOfBirth: string; // YYYY-MM-DD, from the account
  gender: string; // a value of GENDERS
  category: string; // a value of CATEGORIES
  permanentStateCode: string; // for example IN-WB
}

/** The values of 1 engine run, by field ID. */
export type DriveValues = Record<string, string | boolean>;

/** The field IDs of the drive forms that get a profile value. */
export const PROFILE_FIELDS = {
  gender: 'gender',
  category: 'category',
  domicile: 'domicile_state',
  ews: 'ews',
} as const;

export const GENDER_CODES: Readonly<Record<Gender, string>> = {
  male: 'M',
  female: 'F',
  transgender: 'T',
};

/**
 * The option codes of each profile category: a list of code sets in the order of preference. The
 * first set with 1 or more codes in the option list of the drive applies. Each of its codes that
 * the drive has gives 1 value set. OBC: O, else A and B on a past drive (owner decision Q3). EWS: E, else G (with `ews` true).
 */
export const CATEGORY_CODES: Readonly<Record<Category, readonly (readonly string[])[]>> = {
  UR: [['G']],
  SC: [['C']],
  ST: [['T']],
  OBC: [['O'], ['A', 'B']],
  EWS: [['E'], ['G']],
};

/** The option codes of the state of domicile (Q4). */
export const DOMICILE_CODES = { westBengal: '36', otherState: '10' } as const;

/** The "no claim" value of each claim field (Q2 point 1). */
export const NO_CLAIM_VALUES: Readonly<Record<string, string | false>> = {
  service_group: 'N',
  nco: false,
  msp: false,
  departmental: false,
};

/**
 * The value sets of a profile for the rules of a drive: 1 set, or 1 set for each category code
 * (OBC). A key is in a set only when the drive has the field with the right type and, for a
 * pick-list, the option code. A profile value that is not in GENDERS or CATEGORIES gives no key.
 * Key order: the birth date field, gender, category, domicile_state, ews, then the keys of
 * NO_CLAIM_VALUES. Never throws.
 */
export function driveValuesOf(profile: ProfileFacts, rules: RuleConfig): DriveValues[];
```

Rules of `driveValuesOf`:

- Birth date: the key is `rules.age.birthDateField` when `rules.age` is there and the field has the
  type `date`. The value is `profile.dateOfBirth`.
- `gender`: `GENDER_CODES[profile.gender]`.
- `category`: from `CATEGORY_CODES`. No set applies: no `category` key, 1 value set.
- `domicile_state`: `DOMICILE_CODES.westBengal` when `profile.permanentStateCode` is
  `WEST_BENGAL_STATE_CODE`, else `DOMICILE_CODES.otherState`.
- `ews` (a `yes_no` field): `true` when `profile.category` is `EWS`, else `false`.
- A claim field: `false` for a `yes_no` field; the code for a `pick_list` field that has the code.

- [ ] **Step 1: Write the test support and the failing tests.**
      `test/support/drives.ts`: `repoDrive(code)` reads `drives/<code>/v1.json` of the repository
      and gives the result of `loadDriveConfig` of `@prb/drives` (it throws when `ok` is false);
      `DRIVE_CODES` = the 4 codes; `editedDrive(code, edit)` reads the file as JSON, calls `edit`,
      and gives the result of `loadDriveConfigText(JSON.stringify(config))`.
      `test/mapping.unit.test.ts`, with `WB` =
      `{ dateOfBirth: '1995-06-15', gender: 'male', category: <c>, permanentStateCode: 'IN-WB' }`:
  - `it('TC-R1-13-08 maps each profile category to the option codes of each drive', ...)`: for
    each of the 4 drives: `UR` gives 1 set with `category` `'G'` and `ews` `false`; `SC` gives
    `'C'`, `false`; `ST` gives `'T'`, `false`; `OBC` gives exactly 2 sets, with `category` `'A'`
    then `'B'`, each `ews` `false`, and no set has `'O'`. `EWS`: `wbp_si_2024` gives 1 set with
    `category` `'E'`, `ews` `true`; each of the 3 other drives gives `category` `'G'`, `ews`
    `true`.
  - `it('TC-R1-13-08 the result comes from the option codes, not from the drive code', ...)`:
    `editedDrive('wbp_si_2024', ...)` with a new `driveCode` `t_copy` (and `rules.version`
    `t_copy.v1`) gives the same sets as `wbp_si_2024` for each category.
    `editedDrive('kp_cons_2024', ...)` with 1 more category option `E` gives `category` `'E'`
    for `EWS`.
  - `it('TC-R1-13-08 the mapping tables have each value of the profile lists', ...)`:
    `Object.keys(CATEGORY_CODES).sort()` equals `[...CATEGORIES].sort()`;
    `Object.keys(GENDER_CODES).sort()` equals `[...GENDERS].sort()`.
  - `it('TC-R1-13-09 maps the gender, the state and the birth date, and sets the no-claim values', ...)`:
    `male`, `female`, `transgender` give `gender` `'M'`, `'F'`, `'T'` in each drive. `IN-WB`
    gives `domicile_state` `'36'`; `IN-AS` and `IN-DL` give `'10'`. `birth_date` is
    `'1995-06-15'`. The exact key lists (`Object.keys` of the first set, `toStrictEqual`):
    `kp_si_2023` and `wbp_si_2024`:
    `['birth_date', 'gender', 'category', 'domicile_state', 'ews', 'departmental']`;
    `kp_cons_2024` and `wbp_cons_2024`:
    `['birth_date', 'gender', 'category', 'domicile_state', 'ews', 'service_group', 'nco', 'msp']`.
    `service_group` is `'N'`; `nco`, `msp`, `departmental` are `false`.
  - `it('TC-R1-13-09 no other profile value can go in', ...)`: call `driveValuesOf` with an
    object that also has `name`, `fatherName`, `motherName`, `mobile`, `email`,
    `aadhaar: { last4: '2346' }`, `education` and `languages` (cast in the test). The key lists
    are the same as above, and `JSON.stringify(result)` has none of the texts `MONDAL`, `98765`,
    `example.test`, `2346`, `madhyamik`, `bengali`.
  - `it('TC-R1-13-09 a value that the lists do not have gives no key', ...)`: `gender` `'x'`
    gives no `gender` key; `category` `'OBC-A'` gives no `category` key and `ews` `false`.
- [ ] **Step 2: Run.** `pnpm install && pnpm --filter @prb/eligibility exec vitest run test/mapping.unit.test.ts`
      Expected: FAIL, `driveValuesOf` is not exported (`src/mapping.ts` has only the types).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-08, TC-R1-13-09"`
- [ ] **Step 4: Write the code.** `driveValuesOf` and the 5 constants as above. A helper
      `fieldOf(rules, id)` gives the field configuration; `hasOption(field, code)` is true for a
      `pick_list` field with the code. `src/index.ts` exports `./mapping.js`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/eligibility exec vitest run test/mapping.unit.test.ts && pnpm --filter @prb/eligibility build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(eligibility): package and the mapping of the profile values to the drive values"`

## Task 2: The pre-check, the window and `canStart`

**Depends on:** Task 1. **Test cases:** TC-R1-13-10, TC-R1-13-33.

**Files:**

- Create: `packages/eligibility/src/precheck.ts`, `src/window.ts`, `src/types.ts`
- Modify: `packages/eligibility/src/index.ts`
- Create (tests): `packages/eligibility/test/precheck.unit.test.ts`, `test/window.unit.test.ts`

**Interfaces (exact):**

```ts
// packages/eligibility/src/types.ts
import type { LocalText } from '@prb/rules';

export type ProfileSection = 'personal' | 'address' | 'education' | 'languages';
export type DriveWindow = 'open' | 'upcoming';
export type Overall = 'eligible' | 'not_eligible' | 'unknown' | 'profile_incomplete';
export type RuleOutcome = 'meets' | 'does_not_meet' | 'unknown';
export type Reason = 'over_age' | 'under_age' | 'no_band' | 'depends_on_claim' | 'depends_on_form';

/** 1 rule row of the answer. The key order is the order of the proposed response. */
export interface DriveRuleItem {
  ruleId: string;
  outcome: RuleOutcome;
  reason: Reason | null;
  text: LocalText;
  value: LocalText | null;
}

/** 1 drive of the answer of GET /candidate/v1/drives. */
export interface DriveListItem {
  driveCode: string;
  version: number;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  window: DriveWindow;
  eligibility: { overall: Overall; missingSections: ProfileSection[]; rules: DriveRuleItem[] };
  fee: { onlinePaise: number } | null;
  canStart: boolean;
}

export interface DriveListResponse {
  drives: DriveListItem[];
}
```

```ts
// packages/eligibility/src/precheck.ts
export const MAX_RUNS = 256;

export interface PrecheckRule {
  ruleId: string;
  outcome: RuleOutcome;
  reason: Reason | null;
  /** Only for the rule `age`: the band of all value sets, or null when they do not agree. */
  bandId: string | null;
}

export interface PrecheckResult {
  overall: 'eligible' | 'not_eligible' | 'unknown';
  rules: PrecheckRule[];
  /** The online fee in paise when each value set gives the same fee, else null. */
  onlinePaise: number | null;
}

/** Checks a profile against the rules of a drive (Q2, Q3). Never throws. */
export function precheckDrive(rules: RuleConfig, profile: ProfileFacts): PrecheckResult;
```

```ts
// packages/eligibility/src/window.ts
import type { DriveFacts } from '@prb/drives';

/** open: opensAtInstant <= now < closesAtInstant + 1 s. upcoming: now < opensAtInstant. */
export function windowOf(
  facts: Pick<DriveFacts, 'opensAtInstant' | 'closesAtInstant'>,
  now: Date,
): DriveWindow | 'closed';

/** true only for (`open`, `eligible`) and (`open`, `unknown`). */
export function canStartOf(window: DriveWindow, overall: Overall): boolean;

/** The `open` drives, then the `upcoming` drives; in each group by `closesAt`, then `driveCode`. */
export function orderDrives(items: readonly DriveListItem[]): DriveListItem[];
```

The steps of `precheckDrive` (planner decisions P4 and P5):

1. `base` = `driveValuesOf(profile, rules)`.
2. The choice fields (P4), in the order of the form. A local function `fieldsOf(condition)` walks
   the type `Condition` of `@prb/rules` and gives the field IDs of its leaves.
3. The value sets = `base` × each combination of the options of the choice fields. More than
   `MAX_RUNS` sets: the value sets are `base` only.
4. For each value set: `evaluateCandidate(rules, 'precheck', values)` of `@prb/drives`. Keep
   `rules` (rule ID and outcome), `ageResult`, `bandId` and `fee`. The field errors are not read
   (a required form field with no value is normal here).
5. The age row of a value set, from `ageResult`: `meets` gives `meets`. `under_age` gives
   `does_not_meet` with the reason `under_age`. `no_band` gives `does_not_meet` with `no_band`.
   `unknown` gives `unknown` with `depends_on_form`. `over_age`: when the claim check says
   "possible", `unknown` with `depends_on_claim`; else `does_not_meet` with `over_age`. A
   configuration with no `age` has no age row.
6. The claim check of a value set: the claim fields are the keys of `NO_CLAIM_VALUES` that the
   value set has and that a leaf of the `when` of an age band names. Each combination of their
   values (`yes_no`: `false`, `true`; `pick_list`: each option code) except the combination of
   the value set is 1 engine run. "Possible" when 1 run has `ageResult` `meets` or `unknown`, or
   when there are more than `MAX_RUNS` combinations. No claim field: not possible.
7. Merge the value sets for each rule ID. A rule that is not in the result of a value set "does
   not apply" there (owner decision O13). `meets`: each value set has `meets` or does not apply,
   and 1 or more has `meets`. `does_not_meet`: each value set has `does_not_meet`; for `age` the
   reason is the reason of the first value set. Else `unknown`: for `age` the reason is
   `depends_on_claim` when each value set is `meets` or `depends_on_claim`, else
   `depends_on_form`; for each other rule `depends_on_form`. `bandId` of `age`: the band of each
   value set when they are equal, else `null`.
8. The order: `age`, `min_service`, `min_age_after_service`, then the IDs of
   `rules.eligibility.rules` in their order; only the rules that 1 or more value sets have.
9. `overall`: `not_eligible` when a rule is `does_not_meet`; else `unknown` when a rule is
   `unknown`; else `eligible`.

- [ ] **Step 1: Write the failing tests.** `test/precheck.unit.test.ts`. `OBC_M` =
      `{ dateOfBirth: '1994-06-01', gender: 'male', category: 'OBC', permanentStateCode: 'IN-WB' }`.
      `T_OBC_SPLIT` = `editedDrive('kp_si_2023', ...)`: `driveCode` `t_obc_split`, the band
      `abo` with `when` `{ op: 'eq', field: 'category', value: 'A' }` (20 to 30), and a new band
      `b` after it: `when` `{ op: 'eq', field: 'category', value: 'B' }`, `minYears` 20,
      `maxYears` 28. `T_NO_OBC` = `editedDrive('kp_si_2023', ...)`: `driveCode` `t_no_obc`, the
      category options `G`, `C`, `T` only, and each `values` list of a band or a fee row without
      `A`, `B`, `O` (the band `abo` is removed).
  - `it('TC-R1-13-10 OBC with the same band for A and B meets', ...)`: `kp_si_2023`: the rule
    `age` is `{ ruleId: 'age', outcome: 'meets', reason: null, bandId: 'abo' }`; `overall`
    `eligible`.
  - `it('TC-R1-13-10 OBC with different bands for A and B is unknown', ...)`: `T_OBC_SPLIT`:
    `age` is `{ outcome: 'unknown', reason: 'depends_on_form', bandId: null }`; `overall`
    `unknown`.
  - `it('TC-R1-13-10 a drive with no OBC option gets no category value', ...)`: `T_NO_OBC`:
    `driveValuesOf` gives 1 set with no key `category`; `age` is `unknown` with
    `depends_on_form`; `overall` `unknown`; `onlinePaise` `null`. With a profile in `IN-AS`: the
    rule `domicile_ur` is `unknown`.
  - `it('TC-R1-13-10 no value set has a category code that the drive does not have', ...)`: for
    each of the 3 configurations and each value set of `driveValuesOf`: `category` is `undefined`
    or is an option code of the field `category`.
  - Support tests of the same file (no test case ID; they pin the rules that Task 6 checks through
    the API): `the claim check: wbp_cons_2024, UR male` born `1994-01-01` `meets`; `1993-12-31`
    and `1984-01-01` `unknown` `depends_on_claim`; `1983-12-31` `does_not_meet` `over_age`;
    `2006-01-02` `does_not_meet` `under_age`. `no claim band: kp_si_2023, UR male` born
    `1995-12-31` is `does_not_meet` `over_age`. `a choice field: wbp_si_2024` female born
    `1998-06-15`: `post_gender` `unknown` `depends_on_form`; male: `meets`.
    `the fee: wbp_si_2024` `UR` gives `onlinePaise` 27000, `SC` gives 2000. `more than MAX_RUNS
value sets` (a copy with 9 pick-list fields of 2 options, each named by 1 rule): the result
    has `unknown` rules and no error.
    `test/window.unit.test.ts`:
  - `it('TC-R1-13-33 canStart is true only for an open drive that is eligible or unknown', ...)`:
    the 8 pairs: `true` for (`open`, `eligible`) and (`open`, `unknown`); `false` for the 6
    others.
  - Support tests: `windowOf` with `opensAtInstant` `2024-03-09T00:30:01.000Z` and
    `closesAtInstant` `2024-04-07T18:29:59.000Z`: `00:30:00.999Z` gives `upcoming`;
    `00:30:01.000Z` gives `open`; `2024-04-07T18:29:59.999Z` gives `open`;
    `2024-04-07T18:30:00.000Z` gives `closed`. `orderDrives`: 2 open and 2 upcoming items in a
    mixed order give open first, then `closesAt`, then `driveCode` (2 items with the same
    `closesAt`).
- [ ] **Step 2: Run.** `pnpm --filter @prb/eligibility exec vitest run test/precheck.unit.test.ts test/window.unit.test.ts`
      Expected: FAIL, `precheckDrive` and `canStartOf` are not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-10, TC-R1-13-33"`
- [ ] **Step 4: Write the code.** `types.ts`, `precheck.ts` and `window.ts` as above. `windowOf`
      and `orderDrives` use `Date.parse` of the instant texts only (no local time). `index.ts`
      exports the 3 files.
- [ ] **Step 5: Run.** `pnpm --filter @prb/eligibility test`
      Expected: PASS, line coverage 95 % or more.
- [ ] **Step 6: Commit.** `git commit -m "feat(eligibility): pre-check with claim and choice fields, window and canStart"`

## Task 3: The age value, the texts in English and Bengali, and the item of a drive

**Depends on:** Task 2. **Test cases:** TC-R1-13-19, TC-R1-13-20, TC-R1-13-21.

**Files:**

- Create: `packages/rules/src/age-value.ts`; modify `packages/rules/src/index.ts`
- Create: `packages/eligibility/src/templates.ts`, `src/texts.ts`, `src/item.ts`; modify
  `src/index.ts`
- Create (tests): `packages/rules/test/age-value.unit.test.ts`,
  `packages/eligibility/test/texts.unit.test.ts`, `test/item.unit.test.ts`

**Interfaces (exact):**

```ts
// packages/rules/src/age-value.ts (exported from index.ts with the type AgeValue)
export interface AgeValue {
  years: number;
  months: number;
  days: number;
}
/**
 * The age on the reference date in whole years, whole months and days. null when a text is not a
 * real YYYY-MM-DD date, or when the birth date is after the reference date. Integer arithmetic
 * only (parseIsoDate and daysInMonth of dates.ts); no Date object.
 */
export function ageOn(birthDate: string, referenceDate: string): AgeValue | null;
```

The steps of `ageOn`, with `b` and `r` from `parseIsoDate`: `total = (r.y - b.y) * 12 + (r.m - b.m)`.
When `r.d >= b.d`: `days = r.d - b.d`. Else: `total -= 1`, `p` = the number of days of the month
before the month of `r`, and `days = p - Math.min(b.d, p) + r.d`. `total < 0`: `null`. `years =
Math.floor(total / 12)`, `months = total % 12`. This agrees with the bands of `age.ts`: a person
born on 29 February is not N years old on 28 February of a year that is not a leap year.

```ts
// packages/eligibility/src/texts.ts
export type RuleTextCause =
  'unknown_rule' | 'unknown_field' | 'unknown_option' | 'unsupported_operator' | 'unsupported_value';
export class RuleTextError extends Error {
  constructor(readonly ruleId: string, readonly cause: RuleTextCause);
}
/** `1 January 2024` and `১ জানুয়ারি ২০২৪`. Throws RangeError for a text that is not a date. */
export function dateText(iso: string): LocalText;
/** Each ASCII digit as the Bengali digit. */
export function toBengaliDigits(text: string): string;
/** The text of the age rule: the reference date and the limits of the band (null: no limits). */
export function ageRuleText(rules: RuleConfig, bandId: string | null): LocalText;
/** "You are 28 years 6 months 17 days". null when `ageOn` gives null or the drive has no age. */
export function ageValueText(rules: RuleConfig, birthDate: string): LocalText | null;
/** The text of an eligibility rule, from the labels of the configuration. Throws RuleTextError. */
export function ruleText(rules: RuleConfig, ruleId: string): LocalText;
/** The text for a rule with no text of its own (P7). */
export const GENERIC_RULE_TEXT: LocalText;
```

```ts
// packages/eligibility/src/item.ts
export interface ProfileInput {
  dateOfBirth: string;
  gender: string | null;
  category: string | null;
  permanentStateCode: string | null;
  completeSections: readonly string[]; // ProfileView.completeSections
}
/** The sections that decide `profile_incomplete` (Q1). */
export const REQUIRED_SECTIONS: readonly ProfileSection[] = ['personal', 'address'];
/** In the order personal, address, education, languages. `contact` is not a section here. */
export function missingSectionsOf(completeSections: readonly string[]): ProfileSection[];
/** 1 item of the answer. Never throws. onTextError: a rule got the generic text (P7). */
export function buildDriveItem(
  drive: { facts: DriveFacts; rules: RuleConfig },
  profile: ProfileInput,
  window: DriveWindow,
  onTextError?: (ruleId: string) => void,
): DriveListItem;
```

`templates.ts` exports `TEMPLATES: Readonly<Record<'en' | 'bn', Readonly<Record<TemplateKey, string>>>>`
with these values, and `MONTHS: Readonly<Record<'en' | 'bn', readonly string[]>>`. Copy the 2
month tables from `packages/ui/src/text/format.ts` (`MONTHS_EN`, `MONTHS_BN`), character for
character. Each text of the file is in NFC (the test checks it).

| Key          | en                                                  | bn                                              |
| ------------ | --------------------------------------------------- | ----------------------------------------------- |
| `ageBand`    | `Age on {date}: {min} to {max} years`               | `{date} তারিখে বয়স: {min} থেকে {max} বছর`       |
| `ageNoBand`  | `Age on {date}`                                     | `{date} তারিখে বয়স`                             |
| `ageValue`   | `You are {years} years {months} months {days} days` | `আপনার বয়স {years} বছর {months} মাস {days} দিন` |
| `ruleWhen`   | `If {when}, then {check}`                           | `যদি {when}, তবে {check}`                       |
| `generic`    | `A rule of this advertisement`                      | `এই বিজ্ঞপ্তির একটি শর্ত`                          |
| `yes`        | `Yes`                                               | `হ্যাঁ`                                           |
| `no`         | `No`                                                | `না`                                            |
| `and`        | `and`                                               | `এবং`                                           |
| `or`         | `or`                                                | `বা`                                            |
| `eq`         | `{field} is {value}`                                | `{field} হল {value}`                            |
| `ne`         | `{field} is not {value}`                            | `{field} {value} নয়`                            |
| `in`         | `{field} is {value}`                                | `{field} হল {value}`                            |
| `not_in`     | `{field} is not {value}`                            | `{field} {value} নয়`                            |
| `is_true`    | `{field} is Yes`                                    | `{field} হল হ্যাঁ`                                |
| `is_set`     | `{field} is given`                                  | `{field} দেওয়া আছে`                             |
| `not`        | `not ({condition})`                                 | `({condition}) নয়`                              |
| `gt_date`    | `{field} is after {value}`                          | `{field} {value}-এর পরে`                        |
| `gte_date`   | `{field} is on or after {value}`                    | `{field} {value} বা তার পরে`                    |
| `lt_date`    | `{field} is before {value}`                         | `{field} {value}-এর আগে`                        |
| `lte_date`   | `{field} is on or before {value}`                   | `{field} {value} বা তার আগে`                    |
| `gt_number`  | `{field} is more than {value}`                      | `{field} {value}-এর বেশি`                       |
| `gte_number` | `{field} is {value} or more`                        | `{field} {value} বা তার বেশি`                   |
| `lt_number`  | `{field} is less than {value}`                      | `{field} {value}-এর কম`                         |
| `lte_number` | `{field} is {value} or less`                        | `{field} {value} বা তার কম`                     |

Rules of the texts:

- `{field}` is the label of the field (`label.en`, `label.bn`). An unknown field: `RuleTextError`
  `unknown_field`.
- `{value}` of `eq` and `ne`: a `pick_list` field gives the label of the option
  (`unknown_option` when the code is not an option); a `yes_no` field gives `yes` or `no`; a
  `date` field gives `dateText`; a `number` field gives the number (Bengali digits in `bn`). A
  `text` field: `unsupported_value`.
- `{value}` of `in` and `not_in`: the option labels, joined with `or`.
- `gt`, `gte`, `lt`, `lte`: the `_date` template for a `date` field, the `_number` template for a
  `number` field, else `unsupported_operator`.
- `all` joins its parts with `and`; `any` joins with `or`; a group inside a group is in round
  brackets. An operator that the table does not have: `unsupported_operator`.
- A rule with `when`: `ruleWhen` with the 2 texts. A rule with no `when`: the text of `check`.
- `ageRuleText`: `ageBand` with `dateText(rules.age.referenceDate)` and `minYears`, `maxYears` of
  the band with the ID; `ageNoBand` when `bandId` is `null` or no band has the ID. Each number in
  `bn` has Bengali digits.
- `buildDriveItem`: `missing = missingSectionsOf(profile.completeSections)`. When `missing` has a
  section of `REQUIRED_SECTIONS`, or `gender`, `category` or `permanentStateCode` is `null`:
  `overall` `profile_incomplete`, `rules` `[]`, `fee` `null`, `canStart` `false`. Else
  `precheckDrive`; the row `age` gets `ageRuleText(rules, bandId)` and `ageValueText`; each
  eligibility rule gets `ruleText` and `value` `null`; each other rule ID (`min_service`,
  `min_age_after_service`) gets `GENERIC_RULE_TEXT` and `value` `null`. `fee` is
  `{ onlinePaise }` or `null`. `canStart` is `canStartOf(window, overall)`. The item has the keys
  of `DriveListItem` in their order and no other key. `names`, `advertisementNo`, `opensAt` and
  `closesAt` are the values of `facts`, not changed.

- [ ] **Step 1: Write the failing tests.**
      `packages/rules/test/age-value.unit.test.ts`:
  - `it('TC-R1-13-19 (age value) gives the age in years, months and days', ...)`: the pairs
    (birth date, reference date) and results: (`1995-06-15`, `2024-01-01`) 28/6/17;
    (`1990-06-15`, `2024-01-01`) 33/6/17; (`1995-06-15`, `2023-01-01`) 27/6/17; (`1994-01-01`,
    `2024-01-01`) 30/0/0; (`1993-12-31`, `2024-01-01`) 30/0/1; (`2006-01-02`, `2024-01-01`)
    17/11/30; (`2004-02-29`, `2022-02-28`) 17/11/30; (`2004-02-29`, `2022-03-01`) 18/0/1;
    (`2000-03-31`, `2001-03-01`) 0/11/1; (`2024-01-01`, `2024-01-01`) 0/0/0. `null` for
    (`2024-01-02`, `2024-01-01`), (`2024-02-30`, `2025-01-01`), (`1995-6-15`, `2024-01-01`) and
    (`''`, `''`).
  - `it('TC-R1-13-19 (age value) agrees with the band limits of the engine', ...)`: for
    `wbp_cons_2024` values (the fixture style of `packages/rules/test`, or a small configuration
    with 1 band 18 to 30 and the reference date `2024-01-01`): for each birth date of the list
    above with that reference date, `evaluateApplication` gives the age rule `meets` exactly when
    `ageOn` gives `years` from 18 to 29, or 30/0/0.
    `packages/eligibility/test/texts.unit.test.ts` (`LATIN` = `/[A-Za-z]/`, `ASCII_DIGIT` =
    `/[0-9]/`):
  - `it('TC-R1-13-19 the age texts of wbp_cons_2024 for the band g_mf', ...)`:
    `ageRuleText(rules, 'g_mf').en` is exactly `Age on 1 January 2024: 18 to 30 years`.
    `ageValueText(rules, '1995-06-15')?.en` is exactly `You are 28 years 6 months 17 days`. The
    `bn` rule text contains `১ জানুয়ারি ২০২৪`, `১৮` and `৩০`; the `bn` value text contains `২৮`,
    `৬` and `১৭`. The 2 `bn` texts match neither `LATIN` nor `ASCII_DIGIT`. Each of the 4 texts
    is equal to its `normalize('NFC')`.
  - `it('TC-R1-13-20 each rule text uses the labels of the configuration, not the codes', ...)`:
    for each of the 4 drives and each rule of `rules.eligibility.rules`: `ruleText` gives `en`
    and `bn`. No text contains a field ID of the drive (each `id` of `rules.form.fields` as a
    whole word, for example `domicile_state`), `"`, `{`, `}`, or one of the words `ne`, `eq`,
    `not_in`, `is_true`, `gte`, `lte` as a whole word. Examples (`toContain`): `domicile_ur` of
    `wbp_cons_2024`: `en` has `State of domicile`, `West Bengal`, `Category`, `General`; `bn`
    has `স্থায়ী বসবাসের রাজ্য`, `পশ্চিমবঙ্গ`, `শ্রেণি`, `সাধারণ`. `ews_wb`: `en` has
    `Economically weaker section` and `West Bengal`. `msp_from_min`: `en` has
    `Military service from` and `1 January 2021`. `post_gender` of `wbp_si_2024`: `en` has
    `Post option` and `SI (AB)`. The set of operators of the 4 drives is
    `eq`, `ne`, `in`, `is_true`, `gte`, `lte`, `all` (assert it, so a new operator in a drive
    file makes the test name it).
  - `it('TC-R1-13-21 each rule and each age band of the 4 drives has a text in en and in bn', ...)`:
    for each rule (`ruleText`) and each band (`ageRuleText(rules, band.id)`): `en` and `bn` are
    not empty, `bn` is not equal to `en`, `bn` does not match `ASCII_DIGIT`, and each text is
    NFC. Each value of `TEMPLATES.en` has a value of `TEMPLATES.bn` with the same placeholders.
  - `it('TC-R1-13-21 a rule with no template fails, with no empty text', ...)`:
    `editedDrive('kp_si_2023', ...)` with a rule whose `check` is
    `{ op: 'is_set', field: 'post_option' }` gives a text (the template is there). The same rule
    with the `check` field `class_x_year` and `op` `eq` on a copy where that field has the type
    `text`: `ruleText` throws `RuleTextError` with `cause` `unsupported_value`. `ruleText(rules,
'no_such_rule')` throws with `unknown_rule`.
    `packages/eligibility/test/item.unit.test.ts` (support tests, no test case ID): the item of
    `wbp_cons_2024` for the facts of `P1` and `open` has exactly the keys `driveCode`,
    `version`, `names`, `advertisementNo`, `opensAt`, `closesAt`, `window`, `eligibility`,
    `fee`, `canStart` in this order, `fee` `{ onlinePaise: 17000 }`, and the rule row
    `{ ruleId: 'age', outcome: 'meets', reason: null, text, value }`. `completeSections`
    `['contact']` gives `profile_incomplete`, `missingSections`
    `['personal', 'address', 'education', 'languages']`, `rules` `[]`, `fee` `null`,
    `canStart` `false`. `['personal', 'contact', 'address']` gives the full result and
    `missingSections` `['education', 'languages']`. A rule that throws `RuleTextError` gets
    `GENERIC_RULE_TEXT`, and `onTextError` gets its rule ID 1 time.
- [ ] **Step 2: Run.** `pnpm --filter @prb/rules exec vitest run test/age-value.unit.test.ts; pnpm --filter @prb/eligibility exec vitest run test/texts.unit.test.ts test/item.unit.test.ts`
      Expected: FAIL, `ageOn`, `ruleText` and `buildDriveItem` are not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-19, TC-R1-13-20, TC-R1-13-21"`
- [ ] **Step 4: Write the code.** `age-value.ts` and its export; `templates.ts`, `texts.ts`,
      `item.ts` and their exports. `packages/eligibility/src/index.ts` exports each public name of
      this plan and the types of `types.ts`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/rules test && pnpm --filter @prb/eligibility test && pnpm --filter @prb/rules test:browser`
      Expected: PASS. Line coverage 95 % or more in each of the 2 packages.
- [ ] **Step 6: Commit.** `git commit -m "feat(eligibility): rule texts in English and Bengali, age value, drive item"`

## Task 4: `listReadyDrives` in `@prb/drive-config/read`

**Depends on:** nothing. **Parallel with:** Tasks 1 to 3, 7. **Test cases:** the parts `(store)`
of TC-R1-13-06 and TC-R1-13-07.

**Files:**

- Modify: `packages/drive-config/src/read.ts`, `src/read-entry.ts`, `src/index.ts`
- Create (tests): `packages/drive-config/test/list-ready.test.ts`

**Interface (exact):**

```ts
// packages/drive-config/src/read.ts
export interface ReadyDrive {
  driveCode: string;
  /** The highest recorded version. */
  version: number;
}
/**
 * The drives with the state `ready` and 1 or more recorded versions, ordered by drive code. `db`:
 * a Kysely or a transaction of the prb_app login on prb_central.
 */
export async function listReadyDrives(db: QueryExecutorProvider): Promise<ReadyDrive[]>;
```

The statement (a fixed text, no parameter):

```sql
select d.drive_code, max(v.version) as version
from drive_database d
join drive_config_version v on v.drive_code = d.drive_code
where d.state = 'ready'
group by d.drive_code
order by d.drive_code
```

- [ ] **Step 1: Write the failing tests.** `test/list-ready.test.ts`, with `startConfigWorld`,
      `tree`, `record` and `corrigendum` of `test/support` (as `test/read.test.ts`):
  - `it('TC-R1-13-06 (store) lists only a ready drive with a recorded version', ...)`: record
    `kp_cons_2024` v1 (state `ready`). As the superuser, put in 3 rows of `drive_database` with no
    database: `t_creating` (state `creating`), `t_failed` (`failed`), `t_noversion` (`ready`),
    and 1 version row for each of `t_creating` and `t_failed` (the content of a `tree` copy and
    its hash). `listReadyDrives(app)` gives exactly
    `[{ driveCode: 'kp_cons_2024', version: 1 }]`.
  - `it('TC-R1-13-07 (store) gives the highest recorded version', ...)`: record the corrigendum
    v2 of `kp_cons_2024`; the result is `[{ driveCode: 'kp_cons_2024', version: 2 }]`. The call
    works with the `prb_app` login, and `@prb/drive-config/read` exports the function (import it
    from `../src/read-entry.js`).
- [ ] **Step 2: Run.** `$TEST_ENV pnpm --filter @prb/drive-config exec vitest run test/list-ready.test.ts`
      Expected: FAIL, `listReadyDrives` is not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-06 (store), TC-R1-13-07 (store)"`
- [ ] **Step 4: Write the code.** The function and the type in `read.ts`; export them from
      `read-entry.ts` and `index.ts`.
- [ ] **Step 5: Run.** `$TEST_ENV pnpm --filter @prb/drive-config test`
      Expected: PASS. If `packages/repo-tests/src/drives-boundaries.test.ts` lists the exports or
      the SQL files of the package, update its list in this commit and run
      `pnpm --filter @prb/repo-tests exec vitest run src/drives-boundaries.test.ts`.
- [ ] **Step 6: Commit.** `git commit -m "feat(drive-config): listReadyDrives for the drive list"`

## Task 5: The route `GET /candidate/v1/drives`

**Depends on:** Tasks 3, 4. **Test cases:** TC-R1-13-01, -02, -03, -04, -05, -06, -07, -22, -23,
-24, -28, -29, -30.

**Files:**

- Create: `apps/api/src/drives/drive-list.module.ts`, `drive-list.controller.ts`,
  `drive-list.service.ts`
- Modify: `apps/api/src/groups.ts` (1 import line and 1 list entry, `candidate` only),
  `apps/api/package.json` (dependencies `@prb/drive-config`, `@prb/drives`, `@prb/eligibility`,
  `@prb/rules`: `workspace:*`), `pnpm-lock.yaml`
- Create (tests): `apps/api/test/drive-list-world.ts`, `apps/api/test/drive-list.test.ts`,
  `apps/api/test/drive-list-unpublished.test.ts`
- Modify (tests): `apps/api/test/account-routes.test.ts` (TC-R1-06-58)

**Interfaces (exact):**

```ts
// apps/api/src/drives/drive-list.controller.ts
@Controller('candidate/v1/drives')
export class DriveListController {
  constructor(@Inject(DriveListService) private readonly drives: DriveListService) {}

  @Get()
  list(@Req() req: Request): Promise<DriveListResponse>; // this.drives.list(req)

  // Each other method: the guard checks the Origin and the session first, then 404 (P9).
  @All()
  other(): never; // throw new NotFoundException()
}

// apps/api/src/drives/drive-list.service.ts
@Injectable()
export class DriveListService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}
  /** Throws UnauthorizedException (no session or no account), InternalServerErrorException. */
  list(req: Request): Promise<DriveListResponse>;
}
```

The steps of `list` (all in 1 `try`; an `HttpException` goes on; each other error gives the line
`drive_list_failed` and `InternalServerErrorException`):

1. `accountId = sessionOf(req).record.accountId` (for the log line), then
   `sessionAccountOf(this.runtime, req)`.
2. `now = this.runtime.now()`.
3. `row = readProfileRow(db, account.id)`; `readAddressMasters` for the stored permanent address
   and the stored address for communication (as `ProfileService.viewOf`);
   `view = buildProfileView({ account: { name, dateOfBirth, mobile, email }, row, permanentMasters, communicationMasters, aadhaar: null })`.
4. `profile: ProfileInput` = `{ dateOfBirth: view.personal.dateOfBirth, gender: view.personal.gender, category: view.personal.category, permanentStateCode: view.address?.permanent.state.code ?? null, completeSections: view.completeSections }`.
   No other value of the view goes on.
5. `ready = await listReadyDrives(db)`. For each entry: `readConfigVersion(db, driveCode, version)`.
   `ok` false: 1 line `drive_config_unreadable` and the drive is left out. `windowOf(facts, now)`
   `closed`: left out. Else `buildDriveItem({ facts, rules }, profile, window, onTextError)`.
6. Return `{ drives: orderDrives(items) }`.

- [ ] **Step 1: Write the test world and the failing tests.**
      `apps/api/test/drive-list-world.ts`: `useDriveListWorld()` wraps `useProfileWorld()`. In
      `beforeTest`: as the superuser with `pg.guardOff('prb_central', ...)`:
      `delete from drive_config_version where version > 1 or drive_code like 't\_%'`, then
      `delete from drive_database where drive_code like 't\_%'`; then, 1 time for each test file,
      `recordDriveConfig({ files, actor: 'staff-0001', reason: 'R1-13 test seed', url: pg.migratorUrl })`
      for each of the 4 drives (`files` from `readDriveFiles(<DEFAULT_DRIVES_ROOT>/<code>/v1.json, DEFAULT_DRIVES_ROOT)`;
      each result must be `ok`). It exports `T1`, `T2`, `T3`, `DRIVES`, `setClock`, `cand`, `list`,
      `itemOf`, `ruleOf`, `expectNothingWritten`, and `seedVersion(w, { code, version, state?, edit? })`:
      it reads `drives/wbp_cons_2024/v1.json`, sets `driveCode`, `version` and `rules.version`
      (`<code>.v<version>`), calls `edit`, loads the text with `loadDriveConfigText`, and puts in
      (superuser, `guardOff`) the `drive_database` row when the drive has none (`host`
      `localhost`, `port` 5432, `database_name` `prb_drive_<code>`, `state` default `ready`) and
      the version row (`content` = `canonicalText`, `content_hash` = `contentHash`).
      `apps/api/test/drive-list.test.ts`:
  - `it('TC-R1-13-01 lists the open drives with the eligibility of the profile', ...)`: `T1`,
    `P1`. `200`; `content-type` `application/json; charset=utf-8`. The drive codes in order:
    `['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024']`. Each item: `version` 1, `window` `open`,
    `eligibility.overall` `eligible`, `eligibility.missingSections` `[]`, `canStart` `true`.
    `names`, `advertisementNo`, `opensAt`, `closesAt` of each item `toStrictEqual` the values of
    its file (read the file in the test), for example `wbp_si_2024` `names`
    `{ en: 'WBP SI / LSI 2024', bn: 'পশ্চিমবঙ্গ পুলিশ এসআই / এলএসআই ২০২৪' }` and `opensAt`
    `2024-03-09T06:00:01+05:30`. `Buffer.from(item.names.bn)` equals the bytes of the value of
    the file, and the value is NFC. The rule IDs: `['age']` for the 2 constable drives;
    `['age', 'post_gender']` for `wbp_si_2024`; each `outcome` `meets`, each `reason` `null`.
    The age row of `wbp_cons_2024`: `text.en` `Age on 1 January 2024: 18 to 30 years`,
    `value.en` `You are 28 years 6 months 17 days`.
  - `it('TC-R1-13-02 lists a drive before its window, with canStart false', ...)`: `T2`, `P1`
    and `P4`. The codes: `['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024']`; the
    windows `['open', 'upcoming', 'upcoming', 'upcoming']`. `P4` `kp_si_2023`: `eligible`, `age`
    `meets` with `text.en` `Age on 1 January 2023: 20 to 27 years`, `post_gender` `meets`,
    `canStart` `true`. `P1` `kp_si_2023`: `not_eligible`, `age` `does_not_meet`, `reason`
    `over_age`, `value.en` `You are 27 years 6 months 17 days`, `canStart` `false`. Each
    `upcoming` item of `P1` and `P4`: `eligible`, with its rules, `canStart` `false`.
  - `it('TC-R1-13-03 the first second of the window, in each time zone of the host', ...)`: `P1`
    made at the first clock value. For each of `TZ` `UTC` and `Asia/Kolkata` (set
    `process.env.TZ` as `packages/rules/test/timezone.test.ts` does, and set it back in
    `finally`): at (a) `2024-03-09T00:30:00.000Z` and (b) `...00.999Z` the `wbp_si_2024` item
    has `window` `upcoming`, `canStart` `false`; at (c) `2024-03-09T00:30:01.000Z` it has `open`,
    `true`. The 3 bodies of the 2 time zones are equal.
  - `it('TC-R1-13-04 the last second of the window', ...)`: at (a) `2024-04-05T18:29:00.000Z`
    and (b) `2024-04-05T18:29:59.999Z` the codes are `['wbp_cons_2024', 'wbp_si_2024']`, both
    `open`, `wbp_cons_2024` `canStart` `true`. At (c) `2024-04-05T18:30:00.000Z` the codes are
    `['wbp_si_2024']`. No answer has `kp_cons_2024`.
  - `it('TC-R1-13-05 no drive in or before its window gives an empty list', ...)`: `T3`, `P1`:
    `200`, `res.text` is exactly `{"drives":[]}`.
  - `it('TC-R1-13-07 a new version shows with no restart', ...)`: `T1`, `P1`, 1 app. `list`
    (the answer of TC-R1-13-01). Then `seedVersion(w, { code: 'wbp_cons_2024', version: 2, edit })`
    with `closesAt` `2024-04-12T23:59:59+05:30` and the band `g_mf` with `maxYears` 27. `list`
    on the same app: the `wbp_cons_2024` item has `version` 2, `closesAt`
    `2024-04-12T23:59:59+05:30`, age `text.en` `Age on 1 January 2024: 18 to 27 years`, `age`
    `unknown` with `reason` `depends_on_claim`, `overall` `unknown`. The codes:
    `['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024']`.
  - `it('TC-R1-13-22 a profile that is not complete', ...)`: `T1`, 5 accounts born `1995-06-15`,
    male. (a) no profile row: each of the 3 items has `overall` `profile_incomplete`,
    `missingSections` `['personal', 'address', 'education', 'languages']`, `rules` `[]`, `fee`
    `null`, `canStart` `false`. (b) personal (`UR`) only: the same with
    `['address', 'education', 'languages']`. (c) personal, `ADDR1` with `policeStationCode`
    `TP112`, `EDU1`, `LANG1`, then `w.loadFile` of `M0` with `TP112` `active` `false`:
    `profile_incomplete`, `['address']`. (d) personal and `ADDR1` only: `eligible`,
    `['education', 'languages']`, `canStart` `true`, 1 or more rules. (e) `P1` with the Aadhaar
    number `AA1`, then `bad(w, 'k9', id)` of `apps/api/test/profile-bad.ts`: the body is equal
    to the body of `P1` before the change, and the app has no line `aadhaar_decrypt_failed`.
  - `it('TC-R1-13-23 no session gives 401 with no drive data', ...)`: `T1`, `P1`. (a) no cookie;
    (b) `__Host-prb_session=abc`; (c) a token of `randomToken()` that Redis does not have; (d)
    the cookie of `P1` after the idle end (`w.at` past `sessionIdleSeconds`); (e) after
    `DELETE /candidate/v1/session`; (f) no cookie and `Authorization: Bearer <token>`. Each:
    `expectError(res, 401, 'unauthorized')`, `cache-control` `no-store`, and `res.text` has no
    drive code, no `Constable` and no `ruleId`. All in `expectNothingWritten`.
  - `it('TC-R1-13-24 each answer has Cache-Control: no-store', ...)`: (a) `200` with the cookie;
    (b) `401` with no cookie; (c) `500` with the database read refused (see TC-R1-13-29): each
    has `cache-control` exactly `no-store`. (The words "no `ETag`" of the test case: see "Design
    conflicts and points for the lead agent", point C1. Part (d) is in Task 8.)
  - `it('TC-R1-13-28 the result follows the current profile', ...)`: `T1`,
    `cand(1990-06-15, male, UR, IN-WB)`. `list`: `wbp_cons_2024` `unknown`, `age` `reason`
    `depends_on_claim`. `PUT personal` with `category` `SC` (version 4). `list` on the same app:
    `eligible`, `age` `meets`, `text.en` `Age on 1 January 2024: 18 to 35 years`.
  - `it('TC-R1-13-30 only GET has a result', ...)`: `T1`, `P1`. For `post`, `put`, `patch`,
    `delete` (supertest directly, for `patch`): (a) with `Origin` `ORIGIN` and the cookie:
    `expectError(res, 404, 'not_found')`; (b) with `Origin` `https://evil.example.test` and the
    cookie: `expectError(res, 403, 'forbidden')`. All in `expectNothingWritten`.
    `apps/api/test/drive-list-unpublished.test.ts`:
  - `it('TC-R1-13-06 a drive that is not ready, has no version or has a changed content is not listed', ...)`:
    `T1`, `P1`. `seedVersion` for `t_creating` (state `creating`, v1), `t_failed` (`failed`,
    v1), `t_badhash` (`ready`, v1); a `drive_database` row `t_noversion` (`ready`) with no
    version. For `t_badhash`, as the superuser (as `packages/drive-config/test/read.test.ts`):
    disable the trigger `drive_config_version_insert_only`, drop the constraint
    `drive_config_version_content_hash_check`,
    `update drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = 't_badhash'`,
    enable the trigger. `list`: `200`, the codes are the 3 codes of TC-R1-13-01. The app has
    exactly 1 line `drive_config_unreadable` for the request, with `driveCode` `t_badhash`,
    `code` `content_hash_mismatch`, `version` 1 and the request ID. `JSON.stringify` of the line
    has none of the texts `formatVersion`, `eligibility`, `Constable`.
  - `it('TC-R1-13-29 an error of the database or of Redis gives 500 with no detail', ...)`: `T1`,
    `P1`. (a) As the superuser: `revoke select on drive_database from prb_app` (the test gives
    the right back in `finally`). `list`: `expectError(res, 500, 'internal_error')`; exactly 1
    line `drive_list_failed` with `accountId`, `errorName`/`errorCode` as `errorFields` gives
    them, and the request ID; the body and the line have none of the texts `select`,
    `drive_database`, `MONDAL`, `1995-06-15`, `Constable`. (b) Stop the Redis of the world (the
    way of the `session_check_failed` test of R1-06; this is the last test of the file):
    `expectError(res, 500, 'internal_error')` and 1 line `session_check_failed`.
    `apps/api/test/account-routes.test.ts`: add `'GET /candidate/v1/drives'` and the entry of
    the `@All()` handler (the text that `routesOf` gives for it) to the list of the routes that
    need a session, and change the count of TC-R1-06-58 from 27 to the new count.
- [ ] **Step 2: Run.** `$TEST_ENV pnpm --filter api exec vitest run test/drive-list.test.ts test/drive-list-unpublished.test.ts test/account-routes.test.ts`
      Expected: FAIL. Each `GET` gives `404` (no route); TC-R1-13-23 gets `404`, not `401`;
      TC-R1-06-58 fails on the route list.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-01 to -07, -22, -23, -24, -28, -29, -30"`
- [ ] **Step 4: Write the code.** The module (as `apps/api/src/profile/profile.module.ts`), the
      controller and the service as above. Register `DriveListModule` in
      `GROUP_MODULES.candidate` after `ProfileModule`. Run `pnpm install`.
- [ ] **Step 5: Run.** `pnpm turbo run build --filter=api... && $TEST_ENV pnpm --filter api exec vitest run test/drive-list.test.ts test/drive-list-unpublished.test.ts test/account-routes.test.ts`
      Expected: PASS. Then `pnpm --filter @prb/repo-tests test` (the build order test
      TC-R1-06-127: add each new package of `apps/api/src/config.ts` imports only if the test
      asks for it).
- [ ] **Step 6: Commit.** `git commit -m "feat(api): drive list with eligibility for the candidate group"`

## Task 6: The rules through the API, privacy, no data change (guard task)

**Depends on:** Task 5. **Test cases:** TC-R1-13-11, -12, -13, -14, -15, -16, -17, -18, -25, -26,
-27, -31, -32.

**Files:**

- Create (tests): `apps/api/test/drive-list-rules.test.ts`,
  `packages/repo-tests/src/drive-list-source.test.ts`

No product code changes: the rules are in Tasks 1 to 3 and the route is in Task 5. If a test of
this task fails, stop: write the smallest failing test of the cause, commit it as `test(red)`,
repair the code in its own commit, and tell the lead agent.

- [ ] **Step 1: Write the tests.** `apps/api/test/drive-list-rules.test.ts` (`D4`; clock `T1` if
      the test does not give another value; `age` = `ruleOf(item, 'age')`):
  - `it('TC-R1-13-11 the age band of each category', ...)`: 5 accounts born `1991-01-01`, male,
    `IN-WB`. `wbp_cons_2024`: `UR`: `age` `unknown`, `depends_on_claim`, `text.en`
    `Age on 1 January 2024: 18 to 30 years`, `overall` `unknown`, `canStart` `true`. `OBC`:
    `age` `meets`, `text.en` `... 18 to 33 years`, `eligible`. `SC` and `ST`: `meets`,
    `... 18 to 35 years`, `eligible`. `EWS`: `age` as `UR`; `ews_wb` and `ews_ur` `meets`;
    `overall` `unknown`.
  - `it('TC-R1-13-12 EWS in West Bengal and in another state', ...)`:
    `cand(1995-06-15, male, EWS, IN-WB)`: each of the 3 items `eligible`; `wbp_si_2024` has
    `ews_wb` and `ews_ur` `meets`. `cand(1995-06-15, male, EWS, IN-AS)`: `kp_cons_2024` and
    `wbp_cons_2024` `not_eligible`, and the rule IDs with `does_not_meet` are exactly
    `['ews_wb']`; `wbp_si_2024` `not_eligible` with exactly `['domicile_ur', 'ews_wb']`. Each
    `canStart` `false`.
  - `it('TC-R1-13-13 a reserved category with a domicile in another state', ...)`: `P2`: each of
    the 3 items `not_eligible`, `domicile_ur` `does_not_meet`, `canStart` `false`.
    `cand(1995-06-15, male, UR, IN-AS)`: `domicile_ur` `meets`, each item `eligible`.
  - `it('TC-R1-13-14 the age band of a transgender candidate', ...)`:
    `cand(1991-01-01, transgender, UR, IN-WB)`, `wbp_cons_2024`: `age` `meets`, `text.en`
    `Age on 1 January 2024: 18 to 33 years`, `eligible`; the rule IDs are `['age']` (no row for
    `tg_declaration`); `res.text` has no `fieldErrors`. `cand(1991-01-01, male, UR, IN-WB)`:
    `age` `unknown`, `depends_on_claim`, `... 18 to 30 years`.
  - `it('TC-R1-13-15 a rule that depends on the post option', ...)`: `P3` at `T1`: `wbp_si_2024`
    `post_gender` `unknown`, `reason` `depends_on_form`, `overall` `unknown`, `canStart` `true`,
    `text.en` contains `Post option` and `SI (AB)`; `kp_cons_2024` and `wbp_cons_2024`
    `eligible`. `P3` at `T2` (log in again): `kp_si_2023` the same `post_gender` row. `P4` at
    `T1` and `T2`: `post_gender` `meets`, `eligible`.
  - `it('TC-R1-13-16 the limits of the age band of wbp_cons_2024', ...)`: male, `UR`, `IN-WB`.
    (a) `1994-01-01` and (e) `2006-01-01`: `age` `meets`, `eligible`. (b) `1993-12-31` and (c)
    `1984-01-01`: `unknown`, `depends_on_claim`, `overall` `unknown`, `canStart` `true`. (d)
    `1983-12-31`: `does_not_meet`, `over_age`, `not_eligible`, `canStart` `false`. (f)
    `2006-01-02`: `does_not_meet`, `under_age`, `not_eligible`, `canStart` `false`.
  - `it('TC-R1-13-17 the limits of the age bands of kp_si_2023', ...)`: `T2`, male, `IN-WB`.
    `UR`: (a) `1996-01-01` and (c) `2003-01-01` `meets`, `eligible`; (b) `1995-12-31`
    `does_not_meet`, `over_age`, `not_eligible`; (d) `2003-01-02` `does_not_meet`, `under_age`.
    `SC`: (e) `1991-01-01` `meets`; (f) `1990-12-31` `does_not_meet`, `over_age`. `text.en` of
    (a): `Age on 1 January 2023: 20 to 27 years`; of (e): `... 20 to 32 years`.
  - `it('TC-R1-13-18 an over-age candidate with a possible service claim is unknown, never meets', ...)`:
    `cand(1990-06-15, male, UR, IN-WB)`. `kp_cons_2024` and `wbp_cons_2024`: `age` `unknown`,
    `depends_on_claim`, `text.en` ends with `18 to 30 years`, `value.en`
    `You are 33 years 6 months 17 days`, `overall` `unknown`, `canStart` `true`. No rule has the
    ID `min_service` or `min_age_after_service`.
  - `it('TC-R1-13-25 a read changes no data and writes no audit row', ...)`: `P1`. 3 × `list`
    inside `expectNothingWritten`: the counts of `audit_event` and `audit_change` of
    `prb_central` and of the 4 databases `prb_drive_<code>` are the same; the row counts of each
    table are the same; `w.profileRow(id)` as JSON is the same. **This test is the evidence for
    the audit gate: the item changes no data.**
  - `it('TC-R1-13-26 the same request many times, and with a change of the profile', ...)`:
    `cand(1995-06-15, male, UR, IN-WB)`, profile version `v` (4). (a) 20 × `list` with
    `Promise.all` inside `expectNothingWritten`: 20 × `200`, each `res.text` equal to the first.
    (b) 20 × `list` and 1 `PUT personal` (`gender` `transgender`, `category` `SC`, version `v`)
    with `Promise.all`: each `GET` `200`; the age `text.en` of `wbp_cons_2024` of each body ends
    with `18 to 30 years` or `18 to 38 years`, never `18 to 33 years` or `18 to 35 years`;
    `w.auditEvents()` has exactly 1 row, with the action `profile.personal_update`.
  - `it('TC-R1-13-27 the answer has only the result of the account of the session', ...)`: `P1`
    and `P2`. `base` = the body of `list` for `P1`. With the cookie of `P1`: (a)
    `?accountId=<id of P2>`; (b) the header `X-Account-Id: <id of P2>`; (c)
    `?driveCode=' OR 1=1--&proc=sp_who&sort=closesAt;DROP TABLE drive_database` (URL-encoded);
    (d) `X-Forwarded-For: 1.2.3.4'; DROP TABLE x;--`. Each body `toStrictEqual(base)`. `res.text`
    has no `does_not_meet`. For each of `valuesUsed`, `fieldErrors`, `visibleFields`,
    `requiredFields`, `requiredDocuments`, `when`, `check`, `op`, `field`, `limits`, `bandId`,
    `content`, `contentHash`, `notConfigured`: `res.text` has no `"<key>":`. `res.text` has none
    of `MONDAL`, the mobile number, the e-mail address, `Station Road`. After the 4 requests,
    `select count(*) from drive_database` is the count from before.
  - `it('TC-R1-13-32 the online fee of the category in paise', ...)`: `P1` and
    `cand(1995-06-15, male, OBC, IN-WB)`: `kp_cons_2024` and `wbp_cons_2024` `fee`
    `{ onlinePaise: 17000 }`, `wbp_si_2024` `{ onlinePaise: 27000 }`.
    `cand(1995-06-15, male, SC, IN-WB)`: `{ onlinePaise: 2000 }` in each of the 3 items.
    `packages/repo-tests/src/drive-list-source.test.ts`:
  - `it('TC-R1-13-31 the sources of the drive list have no drive code, no SQL text and no age arithmetic', ...)`:
    the files of `apps/api/src/drives` and of `packages/eligibility/src` (assert that the list
    has `apps/api/src/drives/drive-list.service.ts`). No file has `kp_si_2023`, `kp_cons_2024`,
    `wbp_si_2024`, `wbp_cons_2024`, `ExamID`, `examId`, `sql.raw`, `EXEC`, `service_months`,
    `service_days`, `drive_database`, `drive_config_version`, `candidate_profile`, `new Date(`,
    `Date.now(`, `getFullYear`, `getMonth`. No file of `apps/api/src/drives` imports `kysely`
    (no SQL of its own) and none has `` sql` ``. `packages/eligibility/package.json` has exactly
    the dependencies `@prb/drives`, `@prb/profile`, `@prb/rules`, and no file of
    `packages/eligibility/src` imports `@prb/profile` without `/rules` or a `node:` module.
- [ ] **Step 2: Run.** `$TEST_ENV pnpm --filter api exec vitest run test/drive-list-rules.test.ts && pnpm --filter @prb/repo-tests exec vitest run src/drive-list-source.test.ts`
      Expected: PASS (guard tests).
- [ ] **Step 3: Show that the tests can fail.** (1) In `mapping.ts` change `OBC: [['A', 'B']]` to
      `[['O']]`, build, run: TC-R1-13-11 does not fail (`O` is in the band `abo_mf`), so also
      change `DOMICILE_CODES.otherState` to `'36'`: TC-R1-13-13 fails. (2) In `precheck.ts` make
      the claim check answer "not possible": TC-R1-13-16 (b) and TC-R1-13-18 fail with
      `does_not_meet`. (3) Add the text `wbp_cons_2024` in a comment of
      `drive-list.service.ts`: TC-R1-13-31 fails. Undo each change and build again. Write the 3
      results in the pull request text.
- [ ] **Step 4: Run the package tests.** `$TEST_ENV pnpm --filter api test`
      Expected: PASS, line coverage of `apps/api` 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "test: TC-R1-13-11 to -18, -25, -26, -27, -31, -32 (guard tests, drive list rules)"`

## Task 7: `@prb/ui`: the state `unknown`, the texts, `formatPaise`, the route

**Depends on:** nothing. **Parallel with:** Tasks 1 to 6. **Test cases:** the parts `(i18n keys)`
of TC-R1-13-21 and `(format)` of TC-R1-13-32; TC-R1-38-73 changes.

**Files:**

- Modify: `packages/ui/src/content/EligibilityList.tsx`, `packages/ui/src/styles/additions.css`,
  `packages/ui/src/text/format.ts`, `packages/ui/src/text/index.ts` (export),
  `packages/ui/src/shell/routes.ts`, `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`
- Modify (tests): `packages/ui/test/components/EligibilityList.test.tsx`,
  `packages/ui/test/shell.test.tsx` (3 values `/advertisements` → `/drives`,
  `/bn/advertisements` → `/bn/drives`); the format test file of the package
- Create (tests): `packages/ui/test/drives-i18n.test.ts`

**Interfaces (exact):**

```ts
// packages/ui/src/content/EligibilityList.tsx
export interface EligibilityRow {
  rule: string;
  result: 'meets' | 'fails' | 'unknown';
  value: string;
}
// unknown: <span className="rb-rule-unknown"><Icon name="info" />{t(lang, 'eligible.unknown')}</span>

// packages/ui/src/text/format.ts
/** Paise as rupees: 17000 gives ₹170; 17050 gives ₹170.50. Throws RangeError as formatNumber. */
export function formatPaise(paise: number, lang: Lang = 'en'): string;

// packages/ui/src/shell/routes.ts
adverts: '/drives',
```

`additions.css`: add `.rb-rule-unknown` to the selector list of `.rb-rule-ok, .rb-rule-no` (the
layout rule). No colour rule: the words have the text colour of the row, so there is no new
colour pair.

The new keys (the same key in the 2 files). A Bengali reader of the Board checks the `bn` values
with the other values of `bn.json` (M2 follow-up).

| Key                              | en                                                                                                                                | bn                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `eligible.unknown`               | `Checked in the application form`                                                                                                 | `আবেদনপত্রে যাচাই করা হবে`                                                                               |
| `drives.title`                   | the value of `nav.adverts`                                                                                                        | the value of `nav.adverts`                                                                              |
| `drives.intro`                   | `These advertisements are open now or open soon. The results come from your profile. The application form makes the final check.` | `এই বিজ্ঞপ্তিগুলি এখন খোলা আছে বা শীঘ্রই খুলবে। ফলাফল আপনার প্রোফাইল থেকে এসেছে। চূড়ান্ত যাচাই আবেদনপত্রে হবে।`  |
| `drives.empty`                   | `No advertisement is open now.`                                                                                                   | `এখন কোনো বিজ্ঞপ্তি খোলা নেই।`                                                                            |
| `drives.advertisementNo`         | `Advertisement no. {number}`                                                                                                      | `বিজ্ঞপ্তি নম্বর {number}`                                                                                 |
| `drives.lastDate`                | `Last date to apply and pay: {date}`                                                                                              | `আবেদন ও ফি জমার শেষ তারিখ: {date}`                                                                     |
| `drives.opensOn`                 | `Opens on {date}`                                                                                                                 | `{date} তারিখে খুলবে`                                                                                    |
| `drives.fee`                     | `Fee for your category: {amount}`                                                                                                 | `আপনার শ্রেণির ফি: {amount}`                                                                             |
| `drives.start`                   | `Start application`                                                                                                               | `আবেদন শুরু করুন`                                                                                          |
| `drives.cannotApply`             | `You cannot apply to this advertisement.`                                                                                         | `আপনি এই বিজ্ঞপ্তিতে আবেদন করতে পারবেন না।`                                                               |
| `drives.cannotApplyHelp`         | `If a detail in your profile is wrong, correct it and open this page again.`                                                      | `প্রোফাইলের কোনো তথ্য ভুল থাকলে তা ঠিক করে এই পাতাটি আবার খুলুন।`                                            |
| `drives.editProfile`             | `Edit profile`                                                                                                                    | `প্রোফাইল সম্পাদনা করুন`                                                                                   |
| `drives.profileIncomplete`       | `Your profile is not complete. Complete these sections to see if you can apply: {sections}.`                                      | `আপনার প্রোফাইল সম্পূর্ণ নয়। আবেদন করতে পারবেন কি না দেখতে এই অংশগুলি সম্পূর্ণ করুন: {sections}।`                |
| `drives.completeProfile`         | `Complete your profile`                                                                                                           | `প্রোফাইল সম্পূর্ণ করুন`                                                                                     |
| `drives.sectionsMissing`         | `Complete these profile sections before you submit an application: {sections}.`                                                   | `আবেদন জমা দেওয়ার আগে প্রোফাইলের এই অংশগুলি সম্পূর্ণ করুন: {sections}।`                                       |
| `drives.reason.over_age`         | `Your age is above the upper limit.`                                                                                              | `আপনার বয়স ঊর্ধ্বসীমার বেশি।`                                                                             |
| `drives.reason.under_age`        | `Your age is below the lower limit.`                                                                                              | `আপনার বয়স নিম্নসীমার কম।`                                                                               |
| `drives.reason.no_band`          | `No age limit of this advertisement applies to your details.`                                                                     | `এই বিজ্ঞপ্তির কোনো বয়সসীমা আপনার তথ্যের সঙ্গে মেলে না।`                                                    |
| `drives.reason.depends_on_claim` | `A service group or a departmental claim can give a higher age limit. The application form checks it.`                            | `পরিষেবা গোষ্ঠী বা বিভাগীয় প্রার্থীর দাবি থাকলে বয়সের ঊর্ধ্বসীমা বেশি হতে পারে। আবেদনপত্রে তা যাচাই করা হবে।` |
| `drives.reason.depends_on_form`  | `The result depends on a choice in the application form.`                                                                         | `ফলাফল আবেদনপত্রে আপনার বাছাইয়ের উপর নির্ভর করে।`                                                         |

- [ ] **Step 1: Write the failing tests.**
  - `EligibilityList.test.tsx`: add
    `it('TC-R1-38-73 (d) the unknown state: the info icon and the words of eligible.unknown', ...)`:
    a row with `result` `'unknown'` gives `dd > span.rb-rule-unknown` whose first child is an
    `svg` with `aria-hidden` `true`, the text `Checked in the application form`, and the value
    text; in `bn` the text `আবেদনপত্রে যাচাই করা হবে`; no `.rb-badge`, no `.rb-rule-ok`, no
    `.rb-rule-no` in that row.
  - `drives-i18n.test.ts`:
    `it('TC-R1-13-21 (i18n keys) each new key is in en.json and bn.json, and each reason code has a text', ...)`:
    read the 2 files. Each key of the table above is in both, with a value that is not empty.
    Each of the 5 reason codes has the key `drives.reason.<code>`; its `bn` value is not equal
    to its `en` value and has no ASCII digit. `checkTranslations(en, bn)` gives `[]`.
  - The format test file:
    `it('TC-R1-13-32 (format) formatPaise gives rupees, never the paise number', ...)`:
    `formatPaise(17000)` `₹170`; `formatPaise(27000)` `₹270`; `formatPaise(2000)` `₹20`;
    `formatPaise(17050)` `₹170.50`; `formatPaise(12000000)` `₹1,20,000`;
    `formatPaise(17000, 'bn')` `₹১৭০`; `formatPaise(-1)` and `formatPaise(1.5)` throw
    `RangeError`.
  - `shell.test.tsx`: change the 3 expected paths.
- [ ] **Step 2: Run.** `pnpm --filter @prb/ui exec vitest run test/components/EligibilityList.test.tsx test/drives-i18n.test.ts test/shell.test.tsx test/format.test.ts`
      (use the real name of the format test file). Expected: FAIL: no class `rb-rule-unknown`,
      no key `eligible.unknown`, `formatPaise` is not exported, the path is `/advertisements`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-21 (i18n keys), TC-R1-13-32 (format), TC-R1-38-73 (d)"`
- [ ] **Step 4: Write the code.** The 4 changes above and the keys. Keep each text in NFC.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test && pnpm --filter ui-gallery build`
      Expected: PASS (the fixtures compile; the contrast and style tests pass).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): unknown state of the eligibility row, drive list texts, formatPaise"`

## Task 8: The portal page `/drives`

**Depends on:** Tasks 5, 7. **Test cases:** TC-R1-13-34, -35, -37, -38; the parts TC-R1-13-24
`(d)`, TC-R1-13-31 `(portal sources)`, TC-R1-13-32 `(page)`.

**Files:**

- Create: `apps/portal/app/drives/page.tsx`, `apps/portal/app/bn/drives/page.tsx`,
  `apps/portal/components/drives/DrivesScreen.tsx`, `DriveCard.tsx`, `rows.ts`,
  `apps/portal/lib/drive-paths.ts`
- Modify: `apps/portal/lib/candidate-api.server.ts` (1 new function), `apps/portal/package.json`
  (dependency `@prb/eligibility`; devDependencies `@prb/drive-config`), `pnpm-lock.yaml`,
  `apps/portal/e2e/profile/services.ts` (the test clock, P13)
- Create (tests): `apps/portal/test/drives-api.test.ts`, `drives-screen.test.tsx`,
  `drives-texts.test.ts`, `drives-source.test.ts`,
  `apps/portal/e2e/profile/drives/drives-world.ts`, `list.spec.ts`, `session.spec.ts`

**Interfaces (exact):**

```ts
// apps/portal/lib/candidate-api.server.ts (new function; `load` stays private)
/** GET /candidate/v1/drives. */
export async function loadDrives(
  sessionToken: string | undefined,
): Promise<Loaded<DriveListResponse>>; // type from '@prb/eligibility'

// apps/portal/lib/drive-paths.ts
/** `/log-in?returnTo=%2Fdrives`, `/bn/log-in?returnTo=%2Fbn%2Fdrives`. */
export function drivesLogInHref(lang: Lang): string;
/** `/drives/<driveCode>/apply` in the language (P12). */
export function startHref(driveCode: string, lang: Lang): string;

// apps/portal/components/drives/rows.ts
/** The rows of EligibilityList for the rules of a drive, in the language. */
export function rowsOf(rules: readonly DriveRuleItem[], lang: Lang): EligibilityRow[];

// apps/portal/components/drives/DrivesScreen.tsx
/** The page /drives or /bn/drives. No session: redirect(drivesLogInHref(lang)). */
export async function drivesPage(lang: Lang): Promise<ReactElement>;
export function DrivesScreen(props: { lang: Lang; drives: readonly DriveListItem[] }): ReactElement;

// apps/portal/components/drives/DriveCard.tsx
export function DriveCard(props: { lang: Lang; drive: DriveListItem }): ReactElement;
```

Rules of the page:

- `page.tsx` (each language) has `export const dynamic = 'force-dynamic'` and returns
  `drivesPage('en')` or `drivesPage('bn')`, as the 2 profile pages.
- `rowsOf`: `rule` = `text[lang]`; `result` = `meets`, `fails` (for `does_not_meet`) or
  `unknown`; `value` = `value[lang]` when it is not `null`; then, when `reason` is not `null`,
  the text of `drives.reason.<reason>` (after the value, with 1 space; alone when there is no
  value); else `''`.
- `DrivesScreen`: `PageHeader` with the title `drives.title` (the only `h1`) and the lead
  `drives.intro`. No drive: `EmptyState` with `drives.empty`. When 1 or more drives have
  `overall` `profile_incomplete`: 1 `Notice` (`tone` `warning`) above the list with
  `drives.profileIncomplete` (the names of the `missingSections` of the first such drive from
  `profile.section.personal`, `profile.section.address`, `profile.section.education`,
  `shell.language`, joined with `, `) and a `Button` (`secondary`) `drives.completeProfile` to
  `languageHref(PORTAL_ROUTES.profile, lang)`. Then 1 `DriveCard` for each drive, in the order of
  the answer.
- `DriveCard`: an `article` with the class `rb-card`. `h2`: `names[lang]`. A line
  `drives.advertisementNo` with the number in `Identifier`. The date line (class `rb-deadline`,
  icon `clock`): `open` gives `drives.lastDate` with `formatDateTime(closesAt, lang)`; `upcoming`
  gives `drives.opensOn` with `formatDateTime(opensAt, lang)`. `fee` not `null`: `drives.fee` with
  `formatPaise(fee.onlinePaise, lang)`. `EligibilityList` with `rowsOf` (not for
  `profile_incomplete`). `overall` `not_eligible`: a `Notice` (`tone` `danger`) with
  `drives.cannotApply` and `drives.cannotApplyHelp`, and a `Button` (`tertiary`)
  `drives.editProfile` to the profile page. A drive that is not `profile_incomplete` and has
  `missingSections`: a line `drives.sectionsMissing`. `canStart` `true`: 1 `Button` (`primary`)
  `drives.start` with `href` `startHref(driveCode, lang)` and a hidden text (`rb-sr`) with the
  drive name. `canStart` `false`: no such button.
- React writes each text as text. No `dangerouslySetInnerHTML`.

- [ ] **Step 1: Write the failing tests.**
      Unit (`apps/portal/test`):
  - `drives-api.test.ts`: (support) `loadDrives(undefined)` gives `unauthorized` with no
    `fetch`; a `401` gives `unauthorized`; a `200` gives the value; a `500` throws
    `candidate_api_500`; the request has only the cookie `__Host-prb_session` and
    `cache: 'no-store'`, and the path `/candidate/v1/drives` (the style of
    `test/profile-api.test.ts`).
  - `drives-screen.test.tsx` (jsdom; fixture items written in the test):
    `it('TC-R1-13-32 (page) the fee shows in rupees', ...)`: items with `onlinePaise` 17000,
    27000 and 2000 show `₹170`, `₹270`, `₹20`; the markup has no `₹17000` and no `17000`.
    Support tests: an `unknown` row shows `Checked in the application form` and the reason text;
    a `not_eligible` drive has no link `Start application` and has the link `Edit profile` with
    `href` `/profile`; an `upcoming` drive shows `Opens on 9 March 2024, 6:00 am` and no
    `Start application`; `lang` `bn` gives `/bn/profile` and `/bn/drives/<code>/apply`.
  - `drives-texts.test.ts`: (support, P6) for each month 1 to 12, `dateText('2024-<mm>-05')` of
    `@prb/eligibility` is equal to `formatDate('2024-<mm>-05', lang)` of `@prb/ui` in `en` and
    in `bn`; `toBengaliDigits` of the 2 packages give the same text for `0123456789`.
  - `drives-source.test.ts`:
    `it('TC-R1-13-31 (portal sources) the portal files of the drive list have no drive code and no arithmetic of their own', ...)`:
    the files `app/drives/page.tsx`, `app/bn/drives/page.tsx`, `components/drives/*`,
    `lib/drive-paths.ts`: none has `kp_si_2023`, `kp_cons_2024`, `wbp_si_2024`, `wbp_cons_2024`,
    `ExamID`, `examId`, `service_months`, `service_days`, `getFullYear`, `fetch(`,
    `dangerouslySetInnerHTML`, or `'use client'`.
    E2E (`apps/portal/e2e/profile/drives`). `drives-world.ts`: a fixture `drives` on the
    `world` fixture of `../fixtures`: `setClock(iso)` writes the file `clock` in
    `readState().dir` and the fixture removes the file after each test; `seedD4()` calls
    `recordDriveConfig` for the 4 drives with `PRB_E2E_MIGRATOR_URL` (a second call records
    nothing); `cand(page, { dob, gender, category, state, sections? })` seeds the account, logs
    in through `page.request` (the cookie is then in the browser context) and saves the
    sections through the profile routes. Each spec starts with `seedD4()` and `setClock(T1)`.
  - `list.spec.ts`:
    - `test('TC-R1-13-34 the drive list from the navigation', ...)`: 1280 × 800, `P1`. Open
      `/dashboard`, click the link `Advertisements` of the main navigation. The URL is
      `/drives`. 3 `article` elements; their `h2` texts in order: `KP Constable / Lady
Constable 2024`, `WBP Constable / Lady Constable 2024`, `WBP SI / LSI 2024`. Each shows
      its advertisement number; the first shows
      `Last date to apply and pay: 29 March 2024, 11:59 pm`. Each rule row shows
      `Meets the rule` in `.rb-rule-ok` with an `svg`; the age row shows
      `You are 28 years 6 months 17 days`. Each `article` has exactly 1 link
      `Start application`. `page.locator('h1')` has count 1. `AxeBuilder` with the tags
      `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` gives no violation.
    - `test('TC-R1-13-24 (d) the page is not kept in a cache', ...)`: `P1`;
      `page.request.get('/drives')`: `200`, the header `cache-control` contains `no-store`.
    - `test('TC-R1-13-35 a drive that the candidate cannot apply to', ...)`: `P2`. Each of the 3
      `article` elements shows `You cannot apply to this advertisement.`, a row with
      `Does not meet the rule` in `.rb-rule-no` whose rule text contains `State of domicile`,
      and a link `Edit profile` with `href` `/profile`. No link `Start application` on the page.
      The page text has none of `domicile_ur`, `"36"`, `does_not_meet`.
    - `test('TC-R1-13-38 a profile that is not complete', ...)`: the account with the personal
      section only. A notice before the first `article` contains `Your profile is not complete`,
      `Address`, `Education`, `Language`, and a link to `/profile`. Each `article` shows its
      name and its last date; the page has no `.rb-checks`, no `Start application`, no
      `Meets the rule` and no `Does not meet the rule`.
  - `session.spec.ts`:
    - `test('TC-R1-13-37 no session goes to the log-in page', ...)`: with no cookie, (a)
      `/drives` ends at the path `/log-in` with the query `returnTo=%2Fdrives`; (b)
      `/bn/drives` ends at `/bn/log-in?returnTo=%2Fbn%2Fdrives`. In both cases the page text has
      no `Constable` and no `Meets the rule`. Then, for (a): log in as `P1` and open the value
      of `returnTo`: the URL is `/drives` and the 3 drives show. (If the log-in page of R1-44 is
      on the branch, log in through that page; else through `page.request`. See point C2.)
- [ ] **Step 2: Run.** `pnpm --filter portal exec vitest run test/drives-api.test.ts test/drives-screen.test.tsx test/drives-texts.test.ts test/drives-source.test.ts`
      Expected: FAIL, `loadDrives` and `DrivesScreen` are not there. The e2e specs fail too
      (`/drives` gives the not-found page): run them in step 5.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-34, -35, -37, -38, -24 (d), -31 (portal sources), -32 (page)"`
- [ ] **Step 4: Write the code.** The files above. In `services.ts`: the option
      `account: { queuePrefix: QUEUE_PREFIX, now: e2eClock(dir) }` of `createApp`, and the local
      function `e2eClock(dir)`: it gives `() => Date`; each call reads the file `<dir>/clock`
      (`readFileSync`); an ISO text gives that time; no file or an empty file gives `new Date()`.
      Run `pnpm install`.
- [ ] **Step 5: Run.** `pnpm --filter portal test && pnpm turbo run build --filter=portal && $TEST_ENV pnpm --filter portal exec playwright test --project=profile e2e/profile/drives`
      Expected: PASS. Then `$TEST_ENV pnpm --filter portal exec playwright test --project=profile`
      to show that the profile specs of R1-12 still pass with the clock option (no clock file:
      the real time).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): drive list page with the eligibility of the profile"`

## Task 9: Bengali, mobile, documents, roadmap and the full gate

**Depends on:** Task 8. **Test cases:** TC-R1-13-36, TC-R1-13-39.

**Files:**

- Create (tests): `apps/portal/e2e/profile/drives/bengali.spec.ts`, `mobile.spec.ts`
- Modify: the components of Task 8 only if a test fails; `ROADMAP.md`; `README.md` only if it
  lists the pages of the portal or the routes of the candidate group

- [ ] **Step 1: Write the tests.**
  - `bengali.spec.ts`: `test('TC-R1-13-36 the language switch on the drive list', ...)`: `P1` on
    `/drives`. Use the language switch to Bengali: the URL is `/bn/drives`, `html` has `lang`
    `bn`. The `h2` texts in order are the `names.bn` of the 3 files (read the files in the
    test), for example `পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪`. Each rule row shows
    `শর্ত পূরণ হয়েছে`. The last date line and the age value have Bengali digits and no ASCII
    digit. `getComputedStyle` of a drive name has a `font-family` that contains
    `Noto Sans Bengali`. For each `h2` and each `dt`: `scrollWidth <= clientWidth`. The page
    text has no `�`. The list of the rule outcomes (the class of each result word, in
    order) is the same as on `/drives`. Use the switch again: the URL is `/drives`, `lang` `en`.
  - `mobile.spec.ts`: `test('TC-R1-13-39 a narrow screen, an unknown rule and a drive before its window', ...)`:
    `setClock(T2)`, viewport 360 × 800, `P3`. `document.documentElement.scrollWidth <= 360`. The
    first `article` is `KP SI / LSI / Sergeant 2023`; its `post_gender` row shows
    `Checked in the application form` in `.rb-rule-unknown` with an `svg`; it has the link
    `Start application`. Each of the 3 other `article` elements shows `Opens on` (for
    `WBP SI / LSI 2024`: `Opens on 9 March 2024, 6:00 am`), has 1 or more rule rows and no
    `Start application`. The bounding box of each link and button inside `main` is at least
    44 × 44 CSS px.
- [ ] **Step 2: Run.** `pnpm turbo run build --filter=portal && $TEST_ENV pnpm --filter portal exec playwright test --project=profile e2e/profile/drives`
      Expected: the 2 new tests FAIL or PASS. A failure names a real defect of Task 8 (a width, a
      target size, a font). If both pass at once, show that they can fail: remove the `lang`
      argument of `formatDateTime` in `DriveCard.tsx` (TC-R1-13-36 fails on the ASCII digit) and
      give the "Edit profile" link no button class (TC-R1-13-39 fails on 44 px); undo, and write
      the 2 results in the pull request text.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-13-36, TC-R1-13-39"` (when a test
      fails), else `git commit -m "test: TC-R1-13-36, TC-R1-13-39 (guard tests, Bengali and mobile)"`.
- [ ] **Step 4: Repair.** Change only `apps/portal/components/drives/*` until the 2 tests pass.
      Commit: `git commit -m "fix(portal): drive list on a narrow screen and in Bengali"` (only
      if there is a change).
- [ ] **Step 5: Roadmap.** In `ROADMAP.md`: the row R1-13 gets the state `review`, the plan link
      `[item plan](docs/superpowers/plans/items/R1-13-drive-list.md)` and the pull request link.
      Replace the M3 note "R1-12 note for R1-13 and R1-14" with: "R1-12 note for R1-13 and
      R1-14: the profile stores the category `OBC` and the state `IN-WB`. The drive files use
      the option codes `G`, `A`, `B`, `O`, `C`, `T` (and `E` in `wbp_si_2024` only) and the
      domicile codes `"36"` (West Bengal) and `"10"` (another state). R1-13 maps the profile
      values to the drive values in `@prb/eligibility`; R1-14 uses the same mapping."
- [ ] **Step 6: The full gate.**
      `pnpm lint && pnpm typecheck && pnpm format:check`, then
      `pnpm --filter @prb/rules test && pnpm --filter @prb/eligibility test && pnpm --filter @prb/ui test && pnpm --filter portal test && pnpm --filter @prb/repo-tests test`,
      then `$TEST_ENV pnpm --filter @prb/drive-config test && $TEST_ENV pnpm --filter api test`,
      then `$TEST_ENV pnpm --filter portal test:e2e`. Expected: PASS; line coverage 95 % for
      `@prb/rules` and `@prb/eligibility`, 80 % for `@prb/drive-config`, `@prb/ui`, `apps/api`
      and `apps/portal`. `git diff main --stat -- .github packages/config apps/console apps/api/src/app.factory.ts apps/api/src/main.ts packages/db/migrations`
      shows no line.
- [ ] **Step 7: Commit.** `git commit -m "docs: R1-13 in review, M3 note on the drive option codes"`

---

## Shared files changed

R1-44 works in `apps/portal` at the same time. This is each file that is not only of R1-13.

| File                                                             | Change                                                                                              | Task    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------- |
| `packages/ui/src/content/EligibilityList.tsx`                    | `result` gets the value `'unknown'`; 1 more branch. Additive: `meets` and `fails` do not change.    | 7       |
| `packages/ui/src/styles/additions.css`                           | `.rb-rule-unknown` in 1 selector list.                                                              | 7       |
| `packages/ui/src/text/format.ts`, `text/index.ts`                | New function `formatPaise` and its export.                                                          | 7       |
| `packages/ui/src/shell/routes.ts`                                | 1 line: `adverts: '/drives'` (Q8). 3 expected values of `packages/ui/test/shell.test.tsx`.          | 7       |
| `packages/ui/i18n/en.json`, `bn.json`                            | 20 new keys (`eligible.unknown`, `drives.*`), at the end of the `eligible.*` group. No key changes. | 7       |
| `apps/portal/lib/candidate-api.server.ts`                        | 1 new function `loadDrives` and 1 type import. `load`, `loadProfile`, `loadAccount` do not change.  | 8       |
| `apps/portal/package.json`                                       | Dependency `@prb/eligibility`; devDependency `@prb/drive-config`.                                   | 8       |
| `apps/portal/e2e/profile/services.ts`                            | The option `now` of the candidate group (the clock file) and the function `e2eClock`.               | 8       |
| `apps/api/src/groups.ts`                                         | 1 import and 1 entry in `GROUP_MODULES.candidate`.                                                  | 5       |
| `apps/api/package.json`                                          | 4 workspace dependencies.                                                                           | 5       |
| `apps/api/test/account-routes.test.ts`                           | The route list and the count of TC-R1-06-58.                                                        | 5       |
| `packages/rules/src/index.ts`                                    | Export of `ageOn` and `AgeValue` (new file `age-value.ts`).                                         | 3       |
| `packages/drive-config/src/read.ts`, `read-entry.ts`, `index.ts` | New function `listReadyDrives` and the type `ReadyDrive`.                                           | 4       |
| `ROADMAP.md`                                                     | The row R1-13 and the M3 note.                                                                      | 9       |
| `pnpm-lock.yaml`                                                 | By `pnpm install` (the new package and the new workspace links).                                    | 1, 5, 8 |

Not changed: `apps/portal/app/layout.tsx`, `apps/portal/lib/shell-context.ts` (the item
"Advertisements" does not get the "current page" mark; a later change of `currentNavOf` can add
it), `apps/portal/lib/profile-paths.ts`, `apps/portal/playwright.config.ts`,
`apps/portal/proxy.ts`, `.github/workflows/ci.yml`, `packages/config`, `apps/console`, the app
bootstraps, each migration file.

## Tests of other items that change

- **TC-R1-06-58** (`apps/api/test/account-routes.test.ts`): the route list gets the 2 entries of
  `DriveListController`; the count changes (Task 5).
- **TC-R1-38-73** (`packages/ui/test/components/EligibilityList.test.tsx`): 1 more part `(d)`
  (Task 7).
- **The shell tests of R1-38** (`packages/ui/test/shell.test.tsx`): the path of "Advertisements"
  (Task 7). If a portal e2e spec of R1-38 (`apps/portal/e2e/shell.spec.ts`) has the path
  `/advertisements`, change it in Task 7 too.
- **TC-R1-06-127** (`packages/repo-tests/src/build-order.test.ts`): no change is expected
  (`apps/api/src/config.ts` gets no new import).

## Notes for the lead agent

- The API tests and the e2e tests need PostgreSQL and Redis. `startAuditWorld` of
  `@prb/test-world` and `startOwnRedis` start their own containers in CI. Run the commands with
  `$TEST_ENV` in the local environment, as the lead instruction says. If a world does not use
  the 2 settings, the lead agent runs these tests in CI.
- The Bengali templates of `packages/eligibility/src/templates.ts` and the new `bn` values of
  Task 7 are drafts. A Bengali reader of the Board checks them with `bn.json` before go-live
  (M2 follow-up). Put the path of `templates.ts` in that follow-up.
- R1-14 uses `driveValuesOf` to fill the form from the profile and checks all rules again with
  the values of the form. R1-14 refuses a start outside the window on the server. R1-14 makes the
  page of `startHref` (P12).
- R1-29 changes `listReadyDrives` to "approved and published".
- The pull request lists Q1 to Q8 as open owner questions, with P5 (the claim check runs the
  engine), P6 (the place of the templates) and P9 (the `@All()` handler).

## Design conflicts and points for the lead agent

**Design conflicts: none.** The plan changes no decision of the design. Design §11.1 item 3 says
"the drives that are open now"; the list also has the drives before their window (Q6, a lead
default, an open owner question). Design §8.4 point 3 names an approved version; no approval
exists before R1-29 (Q5, a lead default).

2 points are not design conflicts. They are conflicts between a test case and a lead instruction
or another item. The lead agent decides them.

- **C1. TC-R1-13-24, the words "and no `ETag`" (lead decision: option (a)).** Express adds an `ETag` header to each JSON
  answer of the API (the tests of R1-06 and R1-12 know this header). Only the app bootstrap can
  switch it off (`app.set('etag', false)` in `apps/api/src/app.factory.ts`), for each route of
  each group. The lead instruction says: no change to an app bootstrap. **What the plan does:**
  Task 5 checks `Cache-Control: no-store` on the `200`, the `401` and the `500` answer, and does
  not check the `ETag`. With `no-store`, no cache keeps the answer, so the `ETag` has no use and
  no risk. **Proposal:** (a) the test designer removes "and no `ETag`" from TC-R1-13-24; or (b)
  the lead agent allows the 1 line in `app.factory.ts`, and Task 5 adds
  `expect(res.headers.etag).toBeUndefined()` to the 3 answers.
- **C2. TC-R1-13-34 and TC-R1-13-37, the log-in page.** "Logged in through the log-in page" and
  "after log-in ... the browser goes back to `/drives`" need the log-in page of R1-44, which is
  not on `main`. R1-13 depends only on R1-10 and R1-12. **What the plan does:** the e2e tests log
  in through `POST /candidate/v1/session` (as the R1-12 specs) and check the redirect with its
  `returnTo` value. When R1-44 is merged first, Task 8 logs in through the page. **Proposal:**
  R1-44 owns the test "the log-in page goes back to the `returnTo` path", with `/drives` as 1
  value.
