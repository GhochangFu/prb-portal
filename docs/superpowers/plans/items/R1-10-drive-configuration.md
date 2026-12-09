# R1-10 Drive Configuration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A drive configuration is a versioned file in git (`drives/<driveCode>/v<version>.json`).
A loader checks the file and gives clear errors. A compare function shows the changes between 2
versions. A runner sends made-up test candidates through the configuration and compares each result
with the expected result in the file. A command creates the drive database and records each version
in the central database, with audit rows. The 4 drives of design §11.4 (ExamID 31 to 34) are
configured again, and their test candidates are the acceptance tests.

**Architecture:** 2 new packages and 1 data folder. `packages/rules` is not changed, except for
the owner decision O4 (2026-12-08: whole years of service; 2026-12-09: the normal band wins; see
"Open points for the owner").

- `drives/` (repository root): the configuration files, the test candidate files, the committed
  runner reports and `open-points.json`. This is the "copy in git" of design §8.3.
- `@prb/drives` (`packages/drives`): pure TypeScript with no Node API. It holds the strict JSON
  parser, the canonical text (RFC 8785), SHA-256, the loader, the compare, the candidate file check,
  the runner and the gap check. It uses only `@prb/rules`. It gives the same result in Node and in a
  browser. Line coverage gate: 95 % (rule code).
- `@prb/drive-config` (`packages/drive-config`): Node code. It reads the files from the `drives/`
  root, and it has the command `drive-config` with 3 subcommands: `check` (the runner, no database),
  `record` (drive creation and version record, migration login only) and `open-points` (the list of
  questions for the owner). It also has the read functions for the `prb_app` login. It uses
  `@prb/drives`, `@prb/db` (`createDriveDatabase`, `loadMigrationConfig`) and `@prb/audit`
  (`openDatabase`, `parseConnectionUrl`, `isUnavailable`). Line coverage gate: 80 %.
- `packages/db`: 1 new central migration file (`drive_config_version`) and the lists of some tests.
  No change to `packages/db/src`.

Why 2 packages and not 1 (lead decision 1 allows the planner to decide):

1. The loader and the runner must run in a browser (TC-R1-10-37) and must not import `@prb/db`
   (TC-R1-10-07). A package with `"types": []` in `tsconfig.build.json` cannot hold code that uses
   `node:fs` or `pg`.
2. The 95 % gate applies to rule code. The command and the database code have many error paths of
   the connection; they have the 80 % gate.
3. Later items (R1-13, R1-14, R1-16) use `@prb/drives` in the portal and in the API. They must not
   get the migration-login code with it.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Vitest 5.1.2 with V8 coverage,
`@vitest/browser-playwright` 5.1.2 and `playwright` 1.65.1 (development only, the versions of
`@prb/rules`), Kysely ^0.29.9, pg ^8.23.1, Testcontainers (through `@prb/testing`), PostgreSQL 16.
No new library is added to the lockfile.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.3, §8.4 and §11.4, with §8.1,
§8.2, §8.6, §8.7, §14 and §16. Legacy rules: only `docs/discovery/07-drive-rules-2023-2024.md`
(doc 07). Test cases: `docs/superpowers/plans/items/R1-10-drive-configuration.test-cases.md`
(89 cases, TC-R1-10-01 to TC-R1-10-89).

**Branch:** `claude/r1-10-drive-configuration` (from main 33f180e). Do not make a branch
`item/R1-10-drive-configuration`.

**Before you start:** read "Changes to the test-case proposals" (C1 to C16), "Lead limit that the
plan cannot keep" (L1) and "Design conflicts" (D1 to D4) at the end. The lead agent must update the
test-case file for C1 to C16 before the build starts.

---

## Test case → task

| Test case                                                   | Task     | Test file                                                                                                   |
| ----------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| TC-R1-10-02, -03, -05, -18, -19 (parser, hash parts)        | 1        | `packages/drives/test/json.unit.test.ts`, `canonical.unit.test.ts`, `sha256.unit.test.ts`                   |
| TC-R1-10-01 to -19                                          | 2        | `packages/drives/test/loader.unit.test.ts`, `loader-facts.unit.test.ts`, `loader-rules.unit.test.ts`        |
| TC-R1-10-07 (module part)                                   | 1 and 14 | `packages/drives/test/source.unit.test.ts`; `packages/repo-tests/src/drives-boundaries.test.ts`             |
| TC-R1-10-20 to -25                                          | 3        | `packages/drives/test/compare.unit.test.ts`                                                                 |
| TC-R1-10-26 to -34                                          | 4        | `packages/drives/test/candidates.unit.test.ts`, `runner.unit.test.ts`, `gaps.unit.test.ts`                  |
| TC-R1-10-58, -36 (files part)                               | 5        | `packages/drives/test/acceptance/facts.test.ts`, `files.test.ts`                                            |
| TC-R1-10-59 to -74, -77                                     | 6        | `packages/drives/test/acceptance/age-bands.test.ts`, `service.test.ts`, `fee.test.ts`                       |
| TC-R1-10-75, -76, -78 to -89, -34 (a), -36                  | 7        | `packages/drives/test/acceptance/eligibility.test.ts`, `open-points.test.ts`, `files.test.ts`               |
| TC-R1-10-37                                                 | 8        | `packages/drives/browser/*.browser.test.ts`, `test/report.test.ts`, `repo-tests/src/drives-browser.test.ts` |
| TC-R1-10-47, -48, -49                                       | 9        | `packages/db/test/drive-config-version.test.ts`                                                             |
| TC-R1-10-26, -30, -31, -32, -33 (command part), -35         | 10       | `packages/drive-config/test/check.unit.test.ts`, `check-process.test.ts`                                    |
| TC-R1-10-38 to -45, -53, -55 (record part), -57, -46 (a, c) | 11       | `packages/drive-config/test/record.test.ts`, `record-refused.test.ts`, `record-login.test.ts`               |
| TC-R1-10-54, -55 (read part), -56                           | 12       | `packages/drive-config/test/read.test.ts`                                                                   |
| TC-R1-10-50, -51, -52                                       | 13       | `packages/drive-config/test/record-race.test.ts`                                                            |
| TC-R1-10-46 (b), -36 (scan part)                            | 14       | `packages/repo-tests/src/drives-boundaries.test.ts`, `drives-files.test.ts`                                 |
| TC-R1-10-36 (open point list part)                          | 15       | `packages/drive-config/test/open-points.unit.test.ts`                                                       |

Count: 89 cases. Each test case has 1 or more tests (`it` or `it.each`). The name of each test
starts with its ID. When a test case is in 2 or more tasks, each task has its own `it` with the same
ID and a text in brackets, for example `TC-R1-10-30 (command) ...`. No test case goes to "Design
conflicts".

## Task order

```
Task 1 → Task 2 → Task 3
              └──→ Task 4 → Task 5 → Task 6 → Task 7 → Task 8
                        └──→ Task 10 ─────────────┐
Task 9 (no dependency) ───────────────────────────┼→ Task 11 → Task 12
                                                  │          → Task 13
                                                  │          → Task 14
                                       Task 12, 13, 14 → Task 15 → Task 16
```

Independent tasks (the lead agent can run them in parallel):

- **Task 9** has no dependency on Tasks 1 to 8. It changes only `packages/db/migrations`,
  `packages/db/test`, `packages/summary/test` and `packages/test-world/src`.
- **Task 3** and **Task 4** change different source files. The only shared file is
  `packages/drives/src/index.ts` (export lines). Merge it by hand.
- **Task 10** can run at the same time as Tasks 5, 6 and 7 (other package).
- **Tasks 12, 13 and 14** can run at the same time after Task 11 (each adds its own test file;
  Task 12 adds `src/read.ts`; Tasks 13 and 14 add no source file of `@prb/drive-config`).
- Tasks 6 and 7 write the same generated files (`drives/*/v1.candidates.json`). Do not run them at
  the same time.
- Only Task 1 and Task 10 change `pnpm-lock.yaml` (new workspace packages). Do not run them at the
  same time as another `pnpm install`.

---

## Global Constraints

From the build plan and the lead decisions. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`.
- Rules are data, not code (§8.2). A configuration file holds no SQL text and no procedure name. A
  key that the format does not know is refused. No code path runs a text of a file.
- No dynamic SQL from user input (§16). Each query is a Kysely `sql` template with parameters. The
  drive code goes into a database name only through `createDriveDatabase` of `@prb/db`.
- Each endpoint checks the login and the permission on the server (§16). R1-10 adds no HTTP
  endpoint. The permission tests are the database logins and the command: TC-R1-10-46, -47, -48.
- Every data change writes to the audit log (§14). The only data change of this item is the version
  record. TC-R1-10-39 shows the `audit_change` row and the `audit_event` row. The drive creation
  uses `createDriveDatabase` (R1-02), whose `drive_database` rows are audited by R1-03.
- No secret in code, configuration files, tables, logs or test fixtures (§16). A test makes each
  password and each "secret" text at run time (`testPassword` of `@prb/testing`, or a `join` of
  parts), because gitleaks reads each commit. `drives/` gets no allow-list entry in `.gitleaks.toml`.
- Error results show no technical detail (§16). An error object has exactly the keys `path`, `code`
  and `params`. A command line has a fixed text or a code. No stack, no SQL text, no URL.
- Test data is synthetic. Each test candidate is made up. No candidate file holds a name, a mobile
  number, an e-mail address or an Aadhaar number. No connection to a legacy database.
- The fee is in whole paise. Do not change `packages/ui` (`formatMoney`).
- **Closed paths (other pull requests are open):** do not change `apps/api/**`, `apps/otp/**`,
  `apps/worker/**`, `packages/ui/**`, `packages/audit/**`, and in `packages/db/src` the files
  `roles.ts`, `migration-runner.ts`, `audit-triggers.ts`. This plan changes no file of
  `packages/db/src` and no file of `packages/rules` (except the owner decision O4). The one exception is L1 (1 test file of
  `packages/audit`, in Task 16, only with the permission of the lead agent).
- `@prb/drives`: no Node API in `src` (`tsconfig.build.json`: `"lib": ["ES2023", "DOM"]`,
  `"types": []`; `DOM` gives `TextDecoder` and `TextEncoder`, which Node 24 and each browser have).
  No clock, no random source, no locale: no `Date.now`, no `new Date()` without arguments, no
  `Math.random`, no `Intl`, no `localeCompare`. Sort text with `<`. The one use of `Date` is
  `Date.UTC(...)` and `toISOString()` in `datetime.ts` (integer arithmetic, no time zone).
- `@prb/drives` knows no field id of a drive. The gap fields come from the candidate file. The
  personal-data check uses the format names of `@prb/rules` and the one fixed key name `aadhaar`.
- Tests: Vitest. No `.skip`, no `.only`, no `.todo`. Coverage: `@prb/drives` `thresholds: { lines:
95 }`; `@prb/drive-config` `thresholds: { lines: 80 }` (`src/cli.ts` is excluded, as in
  `@prb/db`); `@prb/db` stays 80 %.
- Each integration test file starts its own PostgreSQL container (`vitest.config.ts`:
  `env: { TEST_POSTGRES_URL: '' }`), as `@prb/db` does. Roles are server-wide.
- **TDD:** each code change comes after its failing test. For each task: the `test(red)` commit with
  the TC IDs, then the code commit. A test support file, a table of expected values and a fixture
  are not product code. A configuration file of `drives/` is product data: it comes in the code
  commit. If a test passes at once, write that in the commit message and check that the test fails
  when its rule is removed.
- Each commit message ends with the 2 attribution lines of the session (`Co-Authored-By: ...` and
  `Claude-Session: ...`).
- `pnpm format:check` must pass. The hand-written files of `drives/` (`v<n>.json`,
  `open-points.json`) follow Prettier. The generated files (`*.candidates.json`, `*.report.json`)
  are in `.prettierignore`.
- In `ROADMAP.md`, change only the R1-10 row (state, plan link, PR link).
- Library facts: the planner had only the tools Read, Grep, Glob and Write. Before you write code
  that uses Vitest browser mode (`projects`, `playwright({ ... })`, `import.meta.glob` with `?raw`,
  `server.fs`), Vitest module mocks (`vi.mock` with a factory), or Kysely `db.connection()`, read
  the documentation of the version in `pnpm-lock.yaml` (Context7). The option names in this plan
  are a sketch. The signatures of `@prb/db`, `@prb/audit` and `@prb/rules` are copied from the code
  on main 33f180e.

## Review Focus

No Review Focus line of the build plan names R1-10 (lines 1 to 5 name R1-18, R1-02, R1-03, R1-08,
R1-17 and R1-05). Thus no line is copied. Line 4 ("Names in Bengali, and names in English with
different spellings or spaces") belongs to R1-08 and R1-17. R1-10 handles drive names and labels in
Bengali, so its part of line 4 is in these test steps: TC-R1-10-16 (Task 2: the loader keeps a
Bengali text byte-equal, refuses a text that is not NFC and merges no spaces), TC-R1-10-24 (Task 3:
the compare gives the 2 Bengali texts byte-equal and does not merge spelling or space variants) and
TC-R1-10-55 (Tasks 11 and 12: a Bengali name goes into the table, the audit row and the read result
byte-equal). Points for the reviewers of this item:

- No path lets a file select code or SQL: unknown keys are refused at each level
  (TC-R1-10-05, -14), the drive code is checked before it is used (TC-R1-10-07), a label with SQL
  text is stored as text (TC-R1-10-55).
- No input makes the loader throw, recurse without a limit, read more than the size limit, or echo
  a long value (TC-R1-10-02, -03, -18).
- A version record cannot change (TC-R1-10-48), and a repeated or parallel request gives 1 row
  (TC-R1-10-40, -50, -51, -52, -53).
- Where the engine and the legacy rule differ, the difference is in the report
  (`openPointResults`), never hidden (TC-R1-10-32, -73, -78, -88).
- The expected values of the acceptance candidates come from the tables of the test-case file,
  typed by hand into `test/acceptance/tables/*.ts`. They are not made by a call to the engine.
- Legacy problems 1, 3, 7, 8 and 10 of `docs/discovery/00-summary.md` §5.

## Values of this plan (exact)

### Configuration file `drives/<driveCode>/v<version>.json`

Root keys (all required, except `editWindow`): `formatVersion`, `driveCode`, `version`, `names`,
`advertisementNo`, `opensAt`, `closesAt`, `editWindow`, `ageReferenceDate`, `esahaj`, `rules`. An
unknown key at each level gives `unknown_key` at the key path. The error never holds the value.

| Key                                     | Rule                                                                                      | Error                                                                                                                                                            |
| --------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| file                                    | 1,048,576 bytes or less; UTF-8; no byte order mark; no byte `00`                          | `file_too_large` `{ max: 1048576 }`; `invalid_encoding`                                                                                                          |
| file                                    | strict JSON; nesting 64 or less; no key 2 times in 1 object; the root is an object        | `invalid_json` `{ line, column }`; `too_deep` `{ max: 64 }`; `duplicate_key`; `invalid_value` at `""`                                                            |
| file path                               | last 2 segments `<folder>/v<n>.json`; file name `^v[1-9][0-9]{0,5}\.json$`                | `invalid_file_name` at `""` (the content is not checked)                                                                                                         |
| each text value                         | Unicode NFC (`text.normalize('NFC') === text`)                                            | `not_nfc`                                                                                                                                                        |
| `formatVersion`                         | the number `1`                                                                            | another positive integer: `unsupported_format_version` `{ supported: [1] }`; else `invalid_value`                                                                |
| `driveCode`                             | `^[a-z][a-z0-9_]{0,52}$`; equal to `<folder>`                                             | `invalid_value`; `file_name_mismatch` `{ expected: <folder> }`                                                                                                   |
| `version`                               | integer 1 to 999,999; equal to `<n>` of the file name                                     | `invalid_value`; `file_name_mismatch` `{ expected: <n> }`                                                                                                        |
| `names.en`, `names.bn`                  | text; not empty after `trim()`; no space at the start or the end; 200 code points or less | `missing_label`; `invalid_value`; `too_long` `{ max: 200 }`                                                                                                      |
| `advertisementNo`                       | `^[A-Za-z0-9/._-]{1,64}$`                                                                 | more than 64 characters of the class: `too_long` `{ max: 64 }`; else `invalid_value`                                                                             |
| `opensAt`, `closesAt`, `editWindow.*At` | text `YYYY-MM-DDTHH:mm:ss+05:30`, a real date and time                                    | not a text: `invalid_value`; no offset, `Z` or another offset: `invalid_timezone`; else `invalid_datetime`                                                       |
| `closesAt`                              | after `opensAt`                                                                           | `closes_before_opens` at `closesAt`                                                                                                                              |
| `editWindow` (optional)                 | object with `opensAt`, `closesAt`, `maxEdits`                                             | `missing`; `invalid_value`                                                                                                                                       |
| `editWindow.opensAt`                    | after `closesAt` of the drive                                                             | `edit_before_close`                                                                                                                                              |
| `editWindow.closesAt`                   | after `editWindow.opensAt`                                                                | `closes_before_opens` at `editWindow.closesAt`                                                                                                                   |
| `editWindow.maxEdits`                   | integer 1 to 10                                                                           | `invalid_value`                                                                                                                                                  |
| `ageReferenceDate`                      | real `YYYY-MM-DD`; equal to `rules.age.referenceDate`                                     | `invalid_date`; `reference_date_mismatch` `{ rules: <date of the rules> }`                                                                                       |
| `esahaj.enabled`                        | boolean                                                                                   | `invalid_value`                                                                                                                                                  |
| `esahaj.chargePaise`                    | integer 0 to 100,000,000                                                                  | `invalid_value`                                                                                                                                                  |
| `rules`                                 | object; `parseRuleConfig` of `@prb/rules`; each error path gets the prefix `rules.`       | not an object: `invalid_value` at `rules`; the R1-09 codes                                                                                                       |
| `rules.age`                             | present (R1-09 lets it be absent; a drive needs it)                                       | `missing` at `rules.age`                                                                                                                                         |
| `rules.version`                         | equal to `<driveCode>.v<version>`                                                         | `rules_version_mismatch` `{ expected }`                                                                                                                          |
| `rules.fee.rows[i].channels`            | key `online` in each row; no key other than `online` and `esahaj`                         | `missing` at `...channels.online`; `unknown_key` at `...channels.<key>`                                                                                          |
| `rules.fee.rows[i].channels.esahaj`     | `enabled` true: present and equal to `chargePaise`. `enabled` false: absent               | `esahaj_channel_mismatch`: absent → at `...channels`; wrong value → at `...channels.esahaj` `{ expected: <chargePaise> }`; not allowed → at `...channels.esahaj` |

Order and stop rules (they make the "exactly 1 error" results of the test cases):

1. Size, then encoding, then the file name, then the JSON parse. Each of them stops the load with
   its 1 error.
2. A file with a duplicate key gives only the `duplicate_key` errors (1 for each repeat, at the path
   of the key). No other check runs: the loader does not choose a value.
3. A date relation is checked only when its 2 date-times are valid.
4. `file_name_mismatch` is checked only when the value is valid. `rules_version_mismatch` is checked
   only when `driveCode` and `version` have no error (also no `file_name_mismatch`).
5. `reference_date_mismatch` is checked only when `ageReferenceDate` is valid and
   `rules.age.referenceDate` is a text.
6. The e-Sahaj channel checks run only when `esahaj.enabled` and `esahaj.chargePaise` are valid, and
   only for a row whose `channels` is an object.
7. A missing key gives `missing` at the key, and no error below it.
8. The errors are sorted by path, then by code (`<`, UTF-16 code unit order). A text in `params` has
   64 UTF-16 units or less; a longer text is left out.
9. The loader gives `rules` and `facts` from the **canonical text**, not from the text as written.
   Thus the key order of each object (for example the order of the channels in a fee result) is the
   same for a file and for a version that comes from the database.

### Canonical text and content hash

- Canonical text: RFC 8785. Object keys sorted in UTF-16 code unit order, no white space, list
  order kept, a number as `JSON.stringify` gives it (`1.0` becomes `1`), a text as `JSON.stringify`
  gives it (non-ASCII characters stay as they are; the encoding is UTF-8).
- The parser refuses a number that is not finite after the conversion and a `\u` escape that makes a
  lone surrogate (`invalid_json`).
- `contentHash`: SHA-256 of the UTF-8 bytes of the canonical text, 64 lowercase hexadecimal
  characters.

### Candidate file `drives/<driveCode>/v<version>.candidates.json`

```json
{
  "formatVersion": 1,
  "driveCode": "kp_cons_2024",
  "version": 1,
  "gapFields": ["category", "gender", "domicile_state", "service_group"],
  "notConfigured": [
    { "id": "msp_from_year_min", "source": "doc 07 §6", "openPoint": "O19", "note": "..." }
  ],
  "candidates": [
    {
      "id": "c32-61-01-a-minus",
      "note": "Table 61 row 61-01, A - 1 day",
      "values": { "birth_date": "1993-12-31", "gender": "M", "category": "G" },
      "expected": {
        "overall": "not_eligible",
        "ageResult": "over_age",
        "bandId": "g_mf",
        "fee": { "online": 17000, "esahaj": 19300 }
      }
    }
  ]
}
```

- Largest file: 8,388,608 bytes (`file_too_large` `{ max: 8388608 }`). The same parser and the same
  encoding rules as the configuration file.
- Required root keys: `formatVersion` (1), `driveCode`, `version`, `gapFields`, `candidates`.
  Optional: `notConfigured`. `driveCode` and `version` must equal the configuration
  (`candidate_set_mismatch` at the key).
- `gapFields`: 0 to 8 field ids of the form, each of type `pick_list` or `yes_no`, no repeat
  (`invalid_value` at `gapFields[i]`). More than 10,000 combinations: `too_large` at `gapFields`
  `{ max: 10000 }`.
- `notConfigured[i]`: `id` (`^[a-z][a-z0-9_]{0,63}$`), `source` (text, 1 to 200 code points),
  `openPoint` (an id of the open point list), `note` (text, 1 to 1,000 code points). 0 to 50
  entries.
- `candidates`: 1 to 5,000 entries (`invalid_value` for 0; `too_large` `{ max: 5000 }`).
- Candidate keys: `id` (`^[a-z0-9][a-z0-9_-]{0,63}$`, unique: `duplicate_id` at the second `id`),
  `note` (optional text, 1,000 code points or less), `values` (object), `expected` (object),
  `legacy` (optional: `null` or an object), `openPoint` (optional).
- `expected`: required keys `overall`, `ageResult`, `bandId`, `fee`. Optional keys `limits`,
  `rules`, `failedRules`, `unknownRules`, `fieldErrors`, `visibleFields`, `requiredFields`,
  `requiredDocuments`. Another key: `unknown_key`. The runner compares only the keys that are
  present.
- `expected.fee`: `{ online, esahaj? }` (paise; `rowId` optional) or `{ code }` (`params` optional).
- `expected.rules`: a list of `{ ruleId, outcome, limits? }`. The runner compares the whole list in
  order; `limits` only where the entry has it.
- `expected.fieldErrors`: a list of `{ path, code, params? }`. The runner compares the whole list in
  order; `params` only where the entry has it.
- `legacy`: `null` (no legacy result exists) or an object with keys of the result (the same key
  names as `expected`; the values are free JSON, for example `{ "fee": { "challan": 30600 } }`).
- `legacy` and `openPoint` come together. `legacy` without `openPoint`: `open_point_missing` at
  `candidates[i].openPoint`. `openPoint` without `legacy`: `missing` at `candidates[i].legacy`. An
  `openPoint` that is not in the list: `unknown_open_point`.
- Personal data: a key of `values` whose field has the format `name_en`, `name_bn`, `mobile_in` or
  `email`, and the key `aadhaar`, give `personal_data_not_allowed` at `candidates[i].values.<key>`
  (no value in the error). Before the run, the runner sets each required field with such a format to
  its fixed value: `Test Candidate`, `পরীক্ষা প্রার্থী`, `9000000001`, `test@example.invalid`.

### Open point list `drives/open-points.json`

`{ "formatVersion": 1, "points": [ { "id", "source", "drives", "current", "question", "options",
"recommendation", "decision"? } ] }`. `id`: `^O[1-9][0-9]{0,2}$`, unique. `source`, `current`, `question`,
`recommendation`: text, 1 to 1,000 code points. `drives`: 1 to 20 drive codes. `options`: 2 to 5
texts. `decision` (optional, added by the owner review of #36): `{ "date", "text" }`, an ISO date
and a text of 1 to 1,000 code points; a point without it is open. A missing file is an empty list.
The content of O1 to O20 is in "Open points for the owner".

### Runner result and report (`@prb/drives`)

```ts
export type AgeResult = 'meets' | 'over_age' | 'under_age' | 'no_band' | 'unknown';
export type CandidateFee =
  | { rowId: string; online: number; esahaj?: number } // the total of each channel, in paise
  | { code: 'no_fee_rule' | 'missing_value' | 'invalid_config'; params: Record<string, unknown> };
export interface CandidateResult {
  id: string;
  overall: 'eligible' | 'not_eligible' | 'unknown';
  ageResult: AgeResult;
  bandId: string | null;
  limits: Record<string, unknown> | null; // the limits of the rule `age`
  rules: { ruleId: string; outcome: Outcome; limits: Record<string, unknown> | null }[];
  failedRules: string[]; // outcome does_not_meet, in the order of `rules`
  unknownRules: string[]; // outcome unknown, in the order of `rules`
  fieldErrors: RuleError[];
  fee: CandidateFee;
  visibleFields: string[];
  requiredFields: string[];
  requiredDocuments: string[];
  configVersion: string | null;
}
export interface RunnerReport {
  status: 'passed' | 'failed' | 'invalid_file' | 'invalid_config';
  driveCode: string | null;
  version: number | null;
  contentHash: string | null;
  total: number;
  passed: number;
  failed: number;
  results: CandidateResult[];
  mismatches: { candidateId: string; path: string; expected: Json; actual: Json }[];
  openPointResults: {
    candidateId: string;
    openPoint: string;
    legacy: Json;
    actual: Json;
    differsFromLegacy: boolean;
  }[];
  gaps: { values: Record<string, string | boolean>; ageResult?: 'no_band'; fee?: 'no_fee_rule' }[];
  notConfigured: { id: string; source: string; openPoint: string; note: string }[];
  errors: RuleError[];
}
```

- `ageResult` comes from the rule `age` only: outcome `meets` → `meets`; outcome `unknown` →
  `unknown`; reason `no_band` → `no_band`; else `value < limits.bornOnOrAfter` → `over_age`, else
  `under_age`. `rules` is the list of `eligibility.rules` of `evaluateApplication` (age rules first).
- `fee`: `rowId` and, for the channels `online` and `esahaj`, the `total`. The key order is `rowId`,
  `online`, `esahaj`.
- `mismatches`: candidate order, then path (`<`). The path is the key of `expected`; for `fee` with
  2 amounts it is `fee.online`, `fee.esahaj` or `fee.rowId`; else `fee`.
- `openPointResults`: 1 entry for each candidate with `openPoint`, in candidate order. `actual` has
  the values of the result for the keys of `legacy` (`null` when `legacy` is `null`).
  `differsFromLegacy` is true when `legacy` is `null` or when 1 key is not deep-equal.
- `gaps`: for each combination of the values of `gapFields` (a `pick_list`: the codes that a
  condition of the rules names for the field, in list order, then the first other code of the list;
  a `yes_no`: `true`, `false`), with the birth date `referenceDate` minus
  `floor((minYears + maxYears) / 2)` years of the first band with the largest `maxYears - minYears`
  (29 February goes back to 28 February). 1 entry for each combination with the age reason
  `no_band` or the fee code `no_fee_rule`.
- `status`: `invalid_config` (the configuration has errors; `errors` holds them; 0 candidates run);
  `invalid_file` (the candidate file has errors); `failed` (1 or more mismatches or gaps); else
  `passed`. `passed` + `failed` = `total`. The report has no clock time.
- Report text: `JSON.stringify(report, null, 2) + '\n'`.

### The command `drive-config` (`@prb/drive-config`)

```
drive-config check <file> [--root <dir>]
drive-config record <file> --actor <staff id> --reason <text> [--root <dir>]
drive-config open-points [--root <dir>]
```

- `<file>`: the path of a configuration file. A path that is not absolute is resolved against the
  environment variable `INIT_CWD` (pnpm sets it), else against the current folder. `--root`: the
  drives root; the default is the folder `drives/` of the repository
  (`new URL('../../../drives/', import.meta.url)`).
- File rule (before any read): the path relative to the root has exactly 2 segments, no segment is
  `..`, and the second matches `^v[1-9][0-9]{0,5}\.json$`. The real path (`realpath`) is inside the
  real path of the root. Else `invalid_file_name`. The command reads at most 1,048,577 bytes of a
  configuration file and 8,388,609 bytes of a candidate file.
- `check`: prints the report text on stdout. Exit code 0 = `passed`, 1 = `failed`, 2 =
  `invalid_file`, `invalid_config`, a missing file or a usage error. Fixed stderr lines:
  `file not found`, `invalid_file_name`, `unknown option`, `usage: ...`.
- `record`: exit code 0 or 1. `--actor`: `^[A-Za-z0-9._-]{1,64}$`. `--reason`: 1 to 1,000 code
  points after `trim()`, no control character. A missing or bad option is a usage error (exit code
  1. before any read and any connection.
- `record` output (stdout): `drive <code>: created (prb_drive_<code>)`,
  `drive <code> version <n>: recorded`, `drive <code> version <n>: already recorded`.
- `record` errors (stderr, exit code 1): loader errors as `<path>: <code>` (1 line for each);
  `test_candidates_missing`; `test_candidates_failed (failed: <n>, gaps: <n>)` then 1 line for each
  mismatch (`<candidateId> <path>: expected <json>, actual <json>`, each JSON text cut to 64
  characters) and for each gap (`gap <json of values>: <no_band|no_fee_rule>`);
  `drive <code> version <n>: version_conflict`; `drive <code> version <n>: version_gap (expected
<m>)`; `drive <code>: drive_not_found`; `drive <code>: drive_not_ready`; `drive_exists: <code>`
  (the message of `@prb/db`); `not_migration_login`; `invalid_file_name`;
  `database_unavailable` or `database_unavailable (<code>)` with a code of the list `ECONNREFUSED`,
  `ECONNRESET`, `ETIMEDOUT`, `EHOSTUNREACH`, `ENOTFOUND`; `busy` (lock wait of 120 s);
  `drive <code> version <n>: record_failed (SQLSTATE <state>)`; `unexpected error`.
- Each line goes through a `redact` function (the passwords of `MIGRATION_DATABASE_URL`, raw and
  URL-decoded, and each `postgres://` URL), as `packages/db/src/run-cli.ts` does.

### `record` steps

1. Usage check. File rule. Read the configuration file; `loadDriveConfig`. Errors stop here.
2. Read `v<n>.candidates.json` (absent: `test_candidates_missing`) and `open-points.json`.
   `runDrive`; a status other than `passed` stops here (`test_candidates_failed`, or the loader
   lines of the candidate file).
3. `loadMigrationConfig(env)`. Open `prb_central` with pool size 1. Check the login
   (`select pg_has_role(session_user, 'prb_owner', 'MEMBER')`; false, or SQLSTATE `28P01`, `28000`
   or `42501`: `not_migration_login`).
4. On 1 pinned connection: `set_config('lock_timeout', '120s', false)`, then
   `select pg_advisory_lock(7265, hashtext(<driveCode>))`. The lock serialises all `record` runs of
   1 drive. It is released in a `finally` (`pg_advisory_unlock`) and when the connection ends.
5. Read `state` of the `drive_database` row.
   - No row: `version` must be 1, else `drive_not_found`. Call
     `createDriveDatabase({ code }, { url })`. Print the `created` line.
   - `failed`: `version` must be 1, else `drive_not_ready`. Call `createDriveDatabase` (the R1-02
     retry). Print the `created` line.
   - `creating`: `drive_not_ready`.
   - `ready`: continue.
6. In 1 transaction (`read committed`):
   - Read the row (`drive_code`, `version`). Found with the same `content_hash`: `already recorded`
     (exit code 0, no write). Found with another hash: `version_conflict`.
   - Read `max(version)`. `version` must be `max + 1` (1 when there is no row), else `version_gap`.
   - Insert the `drive_config_version` row (`drive_code`, `version`, `content_hash`, `content`,
     `rules_version`). The trigger `audit_row` writes the `audit_change` row.
   - Through `withAudit` of `@prb/audit` (design §5.1; gate of the owner review), 1 `audit_event`
     row: `actor_id` = `--actor`, `actor_role` `system` (the `--actor` value is not verified until
     R1-29), `action` `drive_config.recorded`, `object_type` `drive_config`, `object_id`
     `<code>/<version>`, `new_value` `{ "driveCode", "version", "contentHash" }`, `reason` =
     `--reason`, `ip` null (allowed for `system`). When no row is inserted (already recorded,
     conflict, gap), the transaction ends without an `audit_event` row. See D3.
7. Print the `recorded` line.

### Central table `drive_config_version` (migration `<NNNN>_drive_config_version.sql`)

`<NNNN>` is the next free number of `packages/db/migrations/central` on the branch at the time of
Task 9 (on main 33f180e: `0006`). It is a working number. Task 16 sets the final number after the
merge of main. The file is central only. There is no drive migration.

```sql
-- The record of each configuration version of a drive (design 8.3, 8.4). Item R1-10.
-- The table accepts INSERT only, for each login and also for the owner. prb_app reads it.
create table drive_config_version (
  drive_code    text        not null,
  version       integer     not null,
  content_hash  text        not null,
  content       text        not null,
  rules_version text        not null,
  recorded_at   timestamptz not null default now(),
  recorded_by   text        not null default session_user,
  constraint drive_config_version_pkey primary key (drive_code, version),
  constraint drive_config_version_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code) on delete restrict,
  constraint drive_config_version_version_check check (version between 1 and 999999),
  constraint drive_config_version_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'
    and content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')),
  constraint drive_config_version_content_size_check check (octet_length(content) <= 1048576),
  constraint drive_config_version_rules_version_check
    check (rules_version = drive_code || '.v' || version::text)
);
revoke all on drive_config_version from public, prb_app, prb_read;
grant select on drive_config_version to prb_app;

create function drive_config_version_insert_only() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'drive_config_version_is_insert_only' using errcode = '42501';
end $$;
revoke all on function drive_config_version_insert_only() from public;

create trigger drive_config_version_insert_only
  before update or delete or truncate on drive_config_version
  for each statement execute function drive_config_version_insert_only();
```

The migration runner adds `audit_row` (arguments `drive_code`, `version`), `audit_truncate` and
`audit_delete_guard` after the file (`audit_ensure_triggers`). The triggers of 1 kind run in name
order, so `audit_delete_guard` runs before `drive_config_version_insert_only` (see C9).

### The 4 acceptance configurations

Facts: Table 58 of the test-case file. `esahaj` `{ "enabled": true, "chargePaise": 2300 }` in each.
`names.en`: `KP SI / LSI / Sergeant 2023`, `KP Constable / Lady Constable 2024`, `WBP SI / LSI
2024`, `WBP Constable / Lady Constable 2024` (doc 07 §1). `names.bn` (made up; a Bengali reader of
the Board checks it before go-live): `কলকাতা পুলিশ এসআই / এলএসআই / সার্জেন্ট ২০২৩`,
`কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪`, `পশ্চিমবঙ্গ পুলিশ এসআই / এলএসআই ২০২৪`,
`পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪`. Each label and help text has `en` and a made-up `bn`
in NFC. `rules.documents` is `[]` in each file.

Fields, in this order (`R` = `required: true`; each `number` has `decimals` 0):

| Field               | Exams  | Type and values                                                                        | `showIf`                                             |
| ------------------- | ------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `birth_date`        | all    | `date`, R                                                                              |                                                      |
| `gender`            | all    | `pick_list` `M`, `F`, `T`, R                                                           |                                                      |
| `tg_declaration`    | 33, 34 | `yes_no`, R                                                                            | `gender` eq `T`                                      |
| `category`          | all    | `pick_list` `G`, `A`, `B`, `O`, `C`, `T` (exam 33: also `E`, after `G`), R             |                                                      |
| `domicile_state`    | all    | `pick_list` `36` (West Bengal), `10` (stand-in for "another state"), R                 |                                                      |
| `ews`               | all    | `yes_no`, R                                                                            |                                                      |
| `service_group`     | 32, 34 | `pick_list` `N`, `E`, `H`, `C` (exam 34: also `V`), R                                  |                                                      |
| `service_years`     | 32, 34 | `number` 0 to 40, R                                                                    | `service_group` in `E`, `H`, `C` (exam 34: also `V`) |
| `service_months`    | 32, 34 | `number` 0 to 11, R                                                                    | the same                                             |
| `service_days`      | 32, 34 | `number` 0 to 29, R                                                                    | the same                                             |
| `nco`               | 32, 34 | `yes_no`, R                                                                            |                                                      |
| `msp`               | 32, 34 | `yes_no`, R                                                                            |                                                      |
| `msp_from`          | 32, 34 | `date`, R                                                                              | `msp` is_true                                        |
| `msp_to`            | 32, 34 | `date`, R                                                                              | `msp` is_true                                        |
| `departmental`      | 31, 33 | `yes_no`, R                                                                            |                                                      |
| `previous_attempts` | 31, 33 | `number` 0 to 3, R                                                                     | `departmental` is_true                               |
| `post_option`       | 31, 33 | `pick_list` exam 31: `UB`, `AB`, `SGT`, `BOTH`, `ALL3`; exam 33: `UB`, `AB`, `BOTH`; R |                                                      |
| `post_pref_2`       | 31     | `pick_list` `UB`, `AB`, `SGT`, R                                                       | `post_option` eq `ALL3`                              |
| `paper_language`    | 31, 33 | `pick_list` `BN`, `HI`, `NE`, `UR`, R                                                  |                                                      |
| `class_x_year`      | all    | `number` 1970 to 2023, R                                                               |                                                      |
| `hs_passed`         | 32, 34 | `yes_no`, R                                                                            |                                                      |
| `hs_year`           | all    | `number` 1970 to 2023 (exam 31) or 2024; R                                             | exams 32, 34: `hs_passed` is_true                    |
| `graduation_year`   | all    | `number` 1970 to 2023 (exam 31) or 2024; exams 31, 33: R; exams 32, 34: not required   | exams 32, 34: `hs_passed` is_true                    |

The state list has only the 2 codes, because doc 07 gives no list of states. The masters of R1-12
give the full list (PR body, "Limits").

Cross-field rules: exams 31, 33: `hs_after_x` (`left` `hs_year`, `op` `gte`, `right`
`class_x_year`, `offset` 2), `grad_after_hs` (`left` `graduation_year`, `gte`, `right` `hs_year`,
`offset` 2). Exams 32, 34: `msp_order` (`left` `msp_to`, `op` `gt`, `right` `msp_from`).

Eligibility rules, in this order (`kind` `condition`):

| Rule id            | Exams  | `when`                                                       | `check`                                       |
| ------------------ | ------ | ------------------------------------------------------------ | --------------------------------------------- |
| `domicile_ur`      | all    | `domicile_state` ne `36`                                     | `category` in `["G"]`                         |
| `ews_wb`           | all    | `ews` is_true                                                | `domicile_state` eq `36`                      |
| `ews_ur`           | all    | `ews` is_true                                                | `category` in `["G"]` (exam 33: `["G", "E"]`) |
| `service_group_wb` | 32, 34 | `service_group` in `["H", "C"]` (exam 34: `["H", "C", "V"]`) | `domicile_state` eq `36`                      |
| `nco_wb`           | 32, 34 | `nco` is_true                                                | `domicile_state` eq `36`                      |
| `msp_from_min`     | 32, 34 | `msp` is_true                                                | `msp_from` gte `2021-01-01`                   |
| `msp_to_max`       | 32, 34 | `msp` is_true                                                | `msp_to` lte `2024-01-01`                     |
| `post_gender`      | 31     | `post_option` in `["AB", "SGT", "BOTH", "ALL3"]`             | `gender` eq `M`                               |
| `post_gender`      | 33     | `post_option` in `["AB", "BOTH"]`                            | `gender` in `["M", "T"]`                      |

Age: `birthDateField` `birth_date`; `referenceDate` of Table 58. The bands are the table "Age bands"
of the test-case file ("Notes for the planner"), in that order. A `when` with more than 1 part is
`{ "op": "all", "of": [...] }`; a `when` with 1 part is the leaf. A group of codes is an `in` leaf
(`category` in `["A", "B", "O"]`), a single code of `service_group` is an `eq` leaf, "departmental"
is `departmental` is_true, "WB" is `domicile_state` eq `36`. "svc" is `minService`
`{ "years": 3, "months": 0, "days": 0 }`, `minAgeAfterService` 18, `serviceFields`
`{ "years": "service_years", "months": "service_months", "days": "service_days" }`. The band `ex`
has no service key.

Fee rows, in this order: `fee_sc_st` (`when` `category` in `["C", "T"]`, `applicationFee` 0,
`processingCharge` 2000), `fee_full` (`when` `category` in `["G", "A", "B", "O"]`, exam 33
`["G", "E", "A", "B", "O"]`; `applicationFee` 25000 for exams 31 and 33, 15000 for exams 32 and 34;
`processingCharge` 2000). `channels` of each row: `{ "online": 0, "esahaj": 2300 }`.

Base values of a test candidate (the table row or the test case replaces a value):

| Exam | Base values                                                                                                                                                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 31   | `ews` false, `departmental` false, `previous_attempts` 0, `post_option` `UB`, `paper_language` `BN`, `class_x_year` 2015, `hs_year` 2017, `graduation_year` 2020           |
| 33   | the values of exam 31, and `tg_declaration` true                                                                                                                           |
| 32   | `ews` false, `service_group` `N`, `service_years` 0, `service_months` 0, `service_days` 0, `nco` false, `msp` false, `class_x_year` 2015, `hs_passed` true, `hs_year` 2017 |
| 34   | the values of exam 32, and `tg_declaration` true                                                                                                                           |

A value of a field that is not shown gives no error in `@prb/rules` (the field is not read). Thus
the base values can hold `tg_declaration`, `previous_attempts` and the service values for each
candidate. `gapFields`: exam 31 `category`, `gender`, `domicile_state`, `departmental`; exam 32
`category`, `gender`, `domicile_state`, `service_group`; exam 33 as exam 31; exam 34 as exam 32.
`notConfigured` (each with `openPoint` `O19`): `msp_from_year_min` (exams 32, 34),
`class_x_year_min` (all), `previous_attempt_year` (exams 31, 33), `srw_language` (all).

## File Structure

```
drives/
  open-points.json                          O1 to O20 (hand-written, Prettier)
  kp_si_2023/v1.json  v1.candidates.json  v1.report.json        exam 31
  kp_cons_2024/v1.json  v1.candidates.json  v1.report.json      exam 32
  wbp_si_2024/v1.json  v1.candidates.json  v1.report.json       exam 33
  wbp_cons_2024/v1.json  v1.candidates.json  v1.report.json     exam 34
packages/drives/                            @prb/drives (no Node API in src)
  package.json  tsconfig.json  tsconfig.build.json  turbo.json
  vitest.config.ts  vitest.browser.config.ts  vitest.candidates.config.ts
  src/index.ts  limits.ts  types.ts  errors.ts  utf8.ts  json.ts  canonical.ts  sha256.ts
  src/datetime.ts  facts.ts  loader.ts  compare.ts
  src/open-points.ts  candidates.ts  runner.ts  gaps.ts  report.ts
  test/*.unit.test.ts  test/source.unit.test.ts  test/bundle.test.ts  test/report.test.ts
  test/support/files.ts  edit.ts            read the committed files; make an edited copy
  test/fixtures/minimal.json  minimal.canonical.json  minimal.sha256
  test/acceptance/tables/*.ts               the acceptance tables, typed by hand
  test/acceptance/build-candidates.ts       tables → candidate lists (no call to the engine)
  test/acceptance/write-candidates.ts       writes the candidate files and the report files
  test/acceptance/*.test.ts
  browser/kolkata.browser.test.ts  utc.browser.test.ts  report-suite.ts
packages/drive-config/                      @prb/drive-config (Node)
  package.json  tsconfig.json  tsconfig.build.json  turbo.json  vitest.config.ts
  src/index.ts  read-entry.ts  cli.ts  run-cli.ts  redact.ts  files.ts
  src/check-command.ts  record.ts  record-command.ts  read.ts  tables.ts  open-points-command.ts
  test/*.test.ts  test/support/world.ts  trees.ts  cli.ts
packages/db/migrations/central/<NNNN>_drive_config_version.sql
packages/db/test/drive-config-version.test.ts
packages/repo-tests/src/drives-boundaries.test.ts  drives-files.test.ts  drives-browser.test.ts
```

Changed files: `.prettierignore` (2 lines), `.github/workflows/ci.yml` (1 line in the e2e step),
`README.md`, `ROADMAP.md` (the R1-10 row), `pnpm-lock.yaml`, `packages/repo-tests/package.json`
(2 workspace dependencies), and the lists of applied migrations and of central tables in tests of
`packages/db/test`, `packages/summary/test` and `packages/test-world/src` (Task 9).

---

### Task 1: `@prb/drives` package, strict JSON parser, canonical text, SHA-256

**Files:**

- Create: `packages/drives/package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts`
- Create: `packages/drives/src/index.ts`, `limits.ts`, `types.ts`, `errors.ts`, `utf8.ts`,
  `json.ts`, `canonical.ts`, `sha256.ts`
- Create: `packages/drives/test/json.unit.test.ts`, `canonical.unit.test.ts`,
  `sha256.unit.test.ts`, `source.unit.test.ts`, `bundle.test.ts`
- Create: `packages/drives/test/fixtures/minimal.json`, `minimal.canonical.json`, `minimal.sha256`
- Change: `pnpm-lock.yaml` (`pnpm install`)

**Interfaces:**

```ts
// limits.ts
export const DRIVE_LIMITS = {
  configBytes: 1_048_576,
  candidateBytes: 8_388_608,
  jsonDepth: 64,
  nameLength: 200,
  advertisementNoLength: 64,
  maxVersion: 999_999,
  maxEdits: 10,
  candidates: 5_000,
  gapFields: 8,
  gapCombinations: 10_000,
  echoLength: 64,
} as const;
export const DRIVE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,52}$/; // the pattern of @prb/db (R1-02)

// utf8.ts
export function decodeUtf8(bytes: Uint8Array): string | null; // null: not UTF-8, a BOM, or a byte 00
export function encodeUtf8(text: string): Uint8Array;

// json.ts
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonParseResult =
  | { ok: true; value: Json; duplicates: string[] } // the paths of the repeated keys
  | { ok: false; code: 'invalid_json'; line: number; column: number }
  | { ok: false; code: 'too_deep' };
export function parseJson(text: string): JsonParseResult;

// canonical.ts
export function canonicalText(value: Json): string;

// sha256.ts
export function sha256Hex(bytes: Uint8Array): string;
```

- `parseJson`: a hand-written parser (no `JSON.parse`: it drops a repeated key and gives no line).
  Each object is made with `Object.create(null)`, so the key `__proto__` is a normal key. The depth
  limit is 64 (a depth counter; the recursion is safe below it). Line and column start at 1; the
  column counts UTF-16 units. The end of the text where a value must be is at the position after
  the last character.
- Package wiring: copy `packages/rules/package.json` (scripts `build`, `lint`, `typecheck`, `test`,
  `test:ci`), `tsconfig.json`, `tsconfig.build.json` (`"lib": ["ES2023", "DOM"]`, `"types": []`)
  and `turbo.json`. `name` `@prb/drives`. `dependencies`: `{ "@prb/rules": "workspace:*" }`.
  `vitest.config.ts`: `include: ['test/**/*.test.ts']`, coverage `include: ['src/**/*.ts']`,
  `thresholds: { lines: 95 }`. No timing run.

- [ ] **Step 1: Write the failing tests**

  `json.unit.test.ts`:
  - `TC-R1-10-02 (parser) an empty text gives invalid_json at line 1, column 1`.
  - `TC-R1-10-03 (parser) {"formatVersion": 1,} gives invalid_json at line 1, column 21`.
  - `TC-R1-10-03 (parser) a key 2 times gives its path in duplicates`: `{"a":1,"a":2}` →
    `duplicates` `["a"]`; `{"rules":{"fee":{"rows":[{},{"x":1,"x":2}]}}}` → `["rules.fee.rows[1].x"]`.
  - `TC-R1-10-03 (encoding) decodeUtf8 gives null for the bytes C3 28, for a byte order mark, and
for UTF-16LE text`; it gives the text for valid UTF-8 with Bengali characters.
  - `TC-R1-10-05 (parser) the keys __proto__ and constructor are own keys of the result`: after
    `parseJson('{"__proto__":{"polluted":true}}')`, `({} as Record<string, unknown>).polluted` is
    `undefined`, and `Object.keys(value)` is `["__proto__"]`.
  - `TC-R1-10-18 (parser) 100,000 "[" characters give too_deep in less than 1 s, with no
RangeError` (build the text in a loop).
  - `TC-R1-10-18 (parser) the values null, [], 42 and "text" parse` (`ok: true`).
  - More: a lone surrogate escape (`"\ud800"`) and `1e400` give `invalid_json`; `1.0` gives the
    number `1`; white space other than space, tab, LF and CR gives `invalid_json`.

  `canonical.unit.test.ts`:
  - `TC-R1-10-19 (canonical) key order and white space do not change the text` (2 texts of the same
    data).
  - `TC-R1-10-19 (canonical) list order changes the text`.
  - `TC-R1-10-19 (canonical) a Bengali text stays as UTF-8, with no \u09 escape`.
  - `TC-R1-10-19 (canonical) minimal.json gives minimal.canonical.json byte for byte`.

  `sha256.unit.test.ts`:
  - `TC-R1-10-19 (hash) the hash of minimal.canonical.json is the value of minimal.sha256`
    (`minimal.sha256` is the output of `sha256sum minimal.canonical.json`, first 64 characters).
  - `TC-R1-10-19 (hash) sha256Hex is equal to node:crypto for 200 inputs` (lengths 0 to 300 bytes,
    made with a fixed counter, and the lengths 55, 56, 63, 64, 65 and 1,048,576).

  `source.unit.test.ts` (copy the pattern of `packages/rules/test/source.unit.test.ts`):
  - `TC-R1-10-07 (module) each source file imports only @prb/rules and relative files`.
  - `TC-R1-10-07 (module) package.json has only @prb/rules as a runtime dependency`.
  - No source file matches `require(`, `process`, `Buffer`, `__dirname`, `eval(`, `new Function`,
    `new RegExp`, `Math.random`, `localeCompare`, `Intl`, `Date.now`, `new Date()`, `eslint-disable`.
  - `tsconfig.build.json` has `types` `[]` and only the libs `ES2023` and `DOM`.

  `bundle.test.ts` (copy `packages/rules/test/bundle.test.ts`):
  - `TC-R1-10-37 (bundle) the built package has only browser-safe imports`: from `dist/index.js`,
    each import is relative or `@prb/rules`; no text `node:`, `require(`, `process.`, `Buffer`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm install && pnpm --filter @prb/drives test`
  Expected: FAIL. The build fails or the tests fail with "Cannot find module '../src/json.js'".

- [ ] **Step 3: Commit the red tests**

  `git commit -m "test(red): TC-R1-10-02, -03, -05, -07, -18, -19 (parser, canonical text, hash)"`

- [ ] **Step 4: Write the code** with the signatures of "Interfaces". `index.ts` exports
      `DRIVE_LIMITS`, `DRIVE_CODE_PATTERN`, `canonicalText`, `sha256Hex`, `encodeUtf8` and the type
      `Json`. `parseJson` and `decodeUtf8` are not public.

- [ ] **Step 5: Run the tests and see them pass**

  Run: `pnpm --filter @prb/drives test && pnpm --filter @prb/drives lint && pnpm --filter @prb/drives typecheck`
  Expected: PASS, line coverage 95 % or more.

- [ ] **Step 6: Commit**

  `git commit -m "feat(drives): strict JSON parser, canonical text and SHA-256"`

---

### Task 2: The loader and the exam 32 configuration file

**Files:**

- Create: `packages/drives/src/datetime.ts`, `facts.ts`, `loader.ts`
- Change: `packages/drives/src/index.ts`, `types.ts`
- Create: `drives/kp_cons_2024/v1.json` (the exam 32 configuration of "Values of this plan")
- Create: `packages/drives/test/support/files.ts`, `edit.ts`
- Create: `packages/drives/test/loader.unit.test.ts`, `loader-facts.unit.test.ts`,
  `loader-rules.unit.test.ts`

**Interfaces:**

```ts
// types.ts
import type { RuleConfig, RuleError } from '@prb/rules';
export interface EditWindowFacts {
  opensAt: string; // as written
  closesAt: string;
  opensAtInstant: string; // UTC, for example 2024-03-31T18:30:00.000Z
  closesAtInstant: string;
  maxEdits: number;
}
export interface DriveFacts {
  formatVersion: 1;
  driveCode: string;
  version: number;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  opensAtInstant: string;
  closesAtInstant: string;
  editWindow: EditWindowFacts | null;
  ageReferenceDate: string;
  esahaj: { enabled: boolean; chargePaise: number };
}
export type DriveConfigResult =
  | { ok: true; facts: DriveFacts; rules: RuleConfig; canonicalText: string; contentHash: string }
  | { ok: false; errors: RuleError[] };

// datetime.ts
export type IstDateTime =
  | { ok: true; instant: string; epochSeconds: number }
  | { ok: false; code: 'invalid_value' | 'invalid_timezone' | 'invalid_datetime' };
export function parseIstDateTime(value: unknown): IstDateTime;

// loader.ts
/** Loads a configuration file. `filePath` gives the folder and the file name. Never throws. */
export function loadDriveConfig(bytes: Uint8Array, filePath: string): DriveConfigResult;
/** Loads the canonical text of a recorded version. No file name check. Never throws. */
export function loadDriveConfigText(text: string): DriveConfigResult;
```

- `facts` and `rules` are deep-frozen. `rules` is the result of `parseRuleConfig` (frozen by R1-09).
- `loadDriveConfig` does not change `bytes`.
- `parseIstDateTime`: the form `^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})?$`;
  no match → `invalid_datetime`; the offset is not `+05:30` → `invalid_timezone`; then a real date,
  hour 0 to 23, minute and second 0 to 59, else `invalid_datetime`. The instant is
  `Date.UTC(y, m - 1, d, h, mi, s) - 19_800_000` ms, as `toISOString()`.
- `test/support/files.ts`: `driveBytes(code, name)` reads a file of `drives/` (Node `fs`).
  `test/support/edit.ts`: `edited(code, (config) => void, path?)` gives `{ bytes, path }` of a copy
  of the committed configuration with a change; `withRaw(text, path)` for a text that is not JSON.
  A test that needs a "secret" value makes it with `['S3cret', 'Value', 'For', 'Test'].join('-')`.

- [ ] **Step 1: Write the failing tests.** 1 `it` or `it.each` for each test case TC-R1-10-01 to
      TC-R1-10-19. Each asserts all values of the "Then" column of the test-case file. The main
      assertions:

  `loader.unit.test.ts`:
  - `TC-R1-10-01 loads the committed exam 32 file`: `ok` true; `facts.driveCode` `kp_cons_2024`;
    `facts.version` 1; `facts.opensAt` `2024-03-01T00:00:01+05:30`, `facts.opensAtInstant`
    `2024-02-29T18:30:01.000Z`; `facts.closesAt` `2024-03-29T23:59:59+05:30`,
    `facts.closesAtInstant` `2024-03-29T18:29:59.000Z`; `facts.editWindow` matches
    `{ opensAt: '2024-04-01T00:00:00+05:30', closesAt: '2024-04-07T23:59:59+05:30', maxEdits: 1 }`;
    `facts.esahaj` equals `{ enabled: true, chargePaise: 2300 }`; `Object.isFrozen` is true for
    `rules` and for each object below it; `rules.version` `kp_cons_2024.v1`; `contentHash` matches
    `^[0-9a-f]{64}$`.
  - `TC-R1-10-02 the size limit`: (a) 1,048,576 bytes `ok` true; (b), (c) exactly
    `[{ path: '', code: 'file_too_large', params: { max: 1048576 } }]` and the mock of `parseJson`
    has 0 calls (`vi.mock('../src/json.js', ...)` with a spy around the real function); (d)
    `[{ path: '', code: 'invalid_json', params: { line: 1, column: 1 } }]`.
  - `TC-R1-10-03 bad JSON, duplicate keys and encodings`: (a) `{ path: '', code: 'invalid_json',
params: { line: 1, column: 21 } }`; (b) errors equal `[{ path: 'driveCode', code:
'duplicate_key', params: {} }]`; (c) `duplicate_key` at `rules.fee.rows[1].applicationFee`;
    (d), (e), (f) exactly `[{ path: '', code: 'invalid_encoding', params: {} }]`; the JSON text of
    each result holds no part of the file content (`wbp_cons_2024`, `KP Constable`).
  - `TC-R1-10-04 missing keys` (`it.each` of the 17 key paths, then `{}` with its 10 errors in the
    order of the test case, then the copy without `editWindow`: `facts.editWindow` is `null`).
  - `TC-R1-10-05 unknown keys, also __proto__ and constructor` (8 copies; the JSON text of the
    result has no `S3cret-Value-For-Test`, no `Get_ValidateDOB_WBPCons24`, no `select`;
    `({}).polluted` is `undefined`).
  - `TC-R1-10-06 formatVersion and version` (the values of the test case; for `version` 999999 the
    path is `drives/kp_cons_2024/v999999.json` and `rules.version` `kp_cons_2024.v999999`).
  - `TC-R1-10-07 driveCode` (the 10 values; each bad value gives exactly 1 `invalid_value` at
    `driveCode`).
  - `TC-R1-10-08 file name, drive code and version do not agree` ((a) to (d) as the test case).
  - `TC-R1-10-18 the loader never throws` ((a) to (e); for (e), set `process.env.TZ` in the test, call the loader 2
    times and compare; no error object has a key `message` or `stack`; (d) the `Buffer` is
    byte-equal to its copy).
  - `TC-R1-10-19 canonical text and content hash` ((a) to (e) as the test case).

  `loader-facts.unit.test.ts`:
  - `TC-R1-10-09 date-times in IST` (`it.each` of the 13 values for each of the 4 keys).
  - `TC-R1-10-10 the order of the dates` ((a) to (g)).
  - `TC-R1-10-11 editWindow.maxEdits` (the 7 values).
  - `TC-R1-10-12 the age reference date` ((a) to (f)).
  - `TC-R1-10-16 names in English and Bengali` ((a) to (i); (a) `facts.names.bn` is byte-equal to
    the input; (f) the 2 spaces stay; (g), (h) the forms with U+09C7 U+09BE and with U+09DC give
    `not_nfc`).
  - `TC-R1-10-17 advertisementNo` (the 8 values).

  `loader-rules.unit.test.ts`:
  - `TC-R1-10-13 rule errors with their path`: exactly the 4 errors of the test case, in that order;
    `"rules": []` gives `[{ path: 'rules', code: 'invalid_value', params: {} }]`.
  - `TC-R1-10-14 no SQL text and no procedure name as a part` ((a) to (e); for (c) the copy adds 1
    valid document with the extra key `applicableFor`).
  - `TC-R1-10-15 the e-Sahaj switch and charge` ((a) to (i)).

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/drives test`
  Expected: FAIL: `loadDriveConfig` is not exported, and `drives/kp_cons_2024/v1.json` does not
  exist.

- [ ] **Step 3: Commit the red tests**

  `git commit -m "test(red): TC-R1-10-01 to TC-R1-10-19 (loader)"`

- [ ] **Step 4: Write `drives/kp_cons_2024/v1.json`** from "The 4 acceptance configurations" (the
      columns of exam 32) and Table 58. Run `pnpm prettier --write drives/kp_cons_2024/v1.json`.

- [ ] **Step 5: Write the code** (`datetime.ts`, `facts.ts`, `loader.ts`) with the rules of
      "Configuration file" and "Order and stop rules". Export `loadDriveConfig`, `loadDriveConfigText`
      and the types from `index.ts`.

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter @prb/drives test && pnpm lint --filter=@prb/drives && pnpm format:check`
  Expected: PASS, coverage 95 % or more.

- [ ] **Step 7: Commit**

  `git commit -m "feat(drives): configuration loader and the exam 32 configuration"`

---

### Task 3: Compare of 2 versions

**Files:**

- Create: `packages/drives/src/compare.ts`; change `src/index.ts`
- Create: `packages/drives/test/compare.unit.test.ts`

**Interfaces:**

```ts
export interface ConfigChange {
  path: string;
  change: 'added' | 'removed' | 'changed';
  old?: Json;
  new?: Json;
}
export type CompareResult =
  { ok: true; changes: ConfigChange[] } | { ok: false; code: 'different_drive' | 'invalid_config' };
export function compareDriveConfigs(a: DriveConfigResult, b: DriveConfigResult): CompareResult;
```

- The function reads `JSON.parse(canonicalText)` of each side (the values as written). Objects: key
  by key. Lists: by index. Different JSON types or a leaf that differs: 1 `changed` entry.
- Sort: split each path into keys and indexes; compare part by part; 2 keys with `<`, 2 indexes as
  numbers.
- `old` and `new` are new copies. The inputs are not changed.

- [ ] **Step 1: Write the failing tests** (`compare.unit.test.ts`):
  - `TC-R1-10-20 equal files give an empty list` (`compare(v1, v1)` and `compare(v1, b)`, both
    `{ ok: true, changes: [] }`).
  - `TC-R1-10-21 a corrigendum gives the changed paths with old and new values` (exactly the 4
    changes of the test case, in that order).
  - `TC-R1-10-22 added and removed paths` (both directions; no path starts with
    `rules.age.bands[0]` to `rules.age.bands[9]`).
  - `TC-R1-10-23 list order is a change, key order is not` ((a), (b), (c)).
  - `TC-R1-10-24 another drive is refused; Bengali and space variants are not merged` ((a) to (e);
    (c) `old` and `new` are byte-equal to the 2 Bengali texts; (e) the index 2 comes before 10).
  - `TC-R1-10-25 the compare is pure` (2 calls deep-equal; inputs deep-equal to their copies; a
    change of result 1 changes nothing else).
  - A result that is not `ok` gives `{ ok: false, code: 'invalid_config' }`.

- [ ] **Step 2: Run** `pnpm --filter @prb/drives test`. Expected: FAIL (`compareDriveConfigs` is
      not exported).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-20 to TC-R1-10-25 (compare)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter @prb/drives test`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(drives): compare of 2 configuration versions"`

---

### Task 4: Candidate file, runner, gap check, open point list

**Files:**

- Create: `packages/drives/src/open-points.ts`, `candidates.ts`, `runner.ts`, `gaps.ts`,
  `report.ts`; change `src/index.ts`, `types.ts`
- Create: `packages/drives/test/candidates.unit.test.ts`, `runner.unit.test.ts`,
  `gaps.unit.test.ts`; `packages/drives/test/support/candidates.ts`

**Interfaces:**

```ts
// open-points.ts
export interface OpenPoint {
  id: string;
  source: string;
  drives: string[];
  current: string;
  question: string;
  options: string[];
  recommendation: string;
}
export type OpenPointsResult =
  { ok: true; points: OpenPoint[] } | { ok: false; errors: RuleError[] };
export function parseOpenPoints(bytes: Uint8Array | null): OpenPointsResult; // null: an empty list

// runner.ts
export interface DriveFiles {
  configPath: string;
  config: Uint8Array;
  candidates: Uint8Array;
  openPoints: Uint8Array | null;
}
/** Loads the configuration and the candidate file, runs each candidate and the gap check. */
export function runDrive(files: DriveFiles): RunnerReport;
/** The result of 1 set of values. Used by the tests and by later items. */
export function evaluateCandidate(rules: RuleConfig, id: string, values: unknown): CandidateResult;

// report.ts
export function reportText(report: RunnerReport): string;
```

The types `CandidateResult`, `RunnerReport`, `AgeResult` and `CandidateFee` are in "Values of this
plan". `test/support/candidates.ts`: `candidateBytes(code, candidates, more?)` makes a candidate
file text for a drive (with `gapFields: []` if not given), and `sample32()` gives the values of
`c32-sample` (base values of exam 32, `gender` `M`, `category` `G`, `domicile_state` `36`,
`birth_date` `1999-06-15`).

- [ ] **Step 1: Write the failing tests**

  `candidates.unit.test.ts`:
  - `TC-R1-10-26 a candidate file with a fault runs no candidate` ((a) to (j): `status`
    `invalid_file`, `total` 0, `results` `[]`, and the error of the test case; (k) 5,000 candidates
    made in a loop: `status` `passed`, `total` 5000).
  - `TC-R1-10-27 personal data is refused, and the runner fills the required personal fields`
    (the fixture configuration is an edited copy of exam 32 with the 4 text fields; (a) to (e) 1
    error `personal_data_not_allowed` at `candidates[0].values.<key>`, the JSON text of the report
    does not hold the value; (f) no `required` error for `full_name` or `mobile`).
  - `TC-R1-10-32 an open point shows the legacy result` ((a) `openPointResults` equals
    `[{ candidateId: 'c32-o4', openPoint: 'O4', legacy: { overall: 'eligible' }, actual: { overall:
'not_eligible' }, differsFromLegacy: true }]`, `status` `passed`; (b) `open_point_missing` at
    `candidates[0].openPoint`; (c) `unknown_open_point`; (d) `differsFromLegacy` false). The open
    point list of the test has O3 and O4.

  `runner.unit.test.ts`:
  - `TC-R1-10-28 the result of 1 candidate` (`c32-sample`: `overall` `eligible`, `ageResult`
    `meets`, `bandId` `g_mf`, `limits` `{ bornOnOrAfter: '1994-01-01', bornOnOrBefore:
'2006-01-01' }`, `failedRules` `[]`, `unknownRules` `[]`, `fieldErrors` `[]`, `fee`
    `{ rowId: 'fee_full', online: 17000, esahaj: 19300 }`, `visibleFields` without the 3 service
    fields, `requiredDocuments` `[]`, `configVersion` `kp_cons_2024.v1`; `c32-sample-h`: `bandId`
    `hg_g_mf`, `rules` holds `{ ruleId: 'min_service', outcome: 'meets', limits: { years: 3,
months: 0, days: 0 } }` and `{ ruleId: 'min_age_after_service', outcome: 'meets', limits:
{ minYears: 18, bornOnOrBefore: '2001-01-01' } }`, the 3 service fields are in `visibleFields`
    and `requiredFields`).
  - `TC-R1-10-29 the age result` ((a) `over_age`, `g_mf`, `not_eligible`; (b) `under_age`; (c)
    `unknown`, `g_mf`, `overall` `unknown`, `fieldErrors` `[{ path: 'values.birth_date', code:
'required', params: {} }]`; (d) `unknown`, `bandId` null; (e) `no_band`, null, `not_eligible`;
    and a candidate of band `hg_g_mf` that fails only `min_age_after_service` has `ageResult`
    `meets`).
  - `TC-R1-10-30 a set with equal expected values passes` (`runDrive`: `status` `passed`, `total`
    3, `passed` 3, `failed` 0, `mismatches` `[]`, `openPointResults` `[]`, `gaps` `[]`, with
    `driveCode`, `version` and `contentHash` of the file).
  - `TC-R1-10-31 each mismatch is in the report` (`status` `failed`, `total` 3, `passed` 1, `failed`
    2, `mismatches` exactly the 3 entries of the test case in that order; `results` has 3 entries).
  - `TC-R1-10-33 a configuration with a fault runs no candidate` (`status` `invalid_config`,
    `errors` `[{ path: 'closesAt', code: 'closes_before_opens', params: {} }]`, `total` 0).
  - `reportText` of the same report 2 times gives the same text; it ends with `\n`.

  `gaps.unit.test.ts`:
  - `TC-R1-10-34 the gap check finds a missing band and a missing fee row` ((b) the copy of exam 32
    without the band `ct`, `gapFields` `category`, `gender`, `domicile_state`, `service_group`:
    `status` `failed`, exactly 12 gaps, each `{ ageResult: 'no_band' }` with `category` `C` or `T`,
    `service_group` `N`; (c) without `fee_sc_st`: 48 gaps, each `fee` `no_fee_rule` and `category`
    `C` or `T`; a `gapFields` entry that is not a field gives `invalid_value` at `gapFields[0]`).
    Part (a) is in Task 7.

- [ ] **Step 2: Run** `pnpm --filter @prb/drives test`. Expected: FAIL (`runDrive` is not exported).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-26 to TC-R1-10-34 (candidates, runner, gaps)"`
- [ ] **Step 4: Write the code** with the rules of "Candidate file", "Open point list" and "Runner
      result and report". `runner.ts` calls `evaluateApplication(rules, values)` of `@prb/rules` 1 time
      for each candidate. It changes nothing of the engine result; it only maps it.
- [ ] **Step 5: Run** `pnpm --filter @prb/drives test`. Expected: PASS, coverage 95 % or more.
- [ ] **Step 6: Commit** `git commit -m "feat(drives): test candidate runner with gap check"`

---

### Task 5: The configurations of exams 31, 33 and 34, and the open point list

**Files:**

- Create: `drives/kp_si_2023/v1.json`, `drives/wbp_si_2024/v1.json`, `drives/wbp_cons_2024/v1.json`,
  `drives/open-points.json`
- Create: `packages/drives/test/acceptance/facts.test.ts`, `files.test.ts`

- [ ] **Step 1: Write the failing tests**

  `facts.test.ts`:
  - `TC-R1-10-58 each of the 4 files loads with the facts of Table 58` (`it.each` of the 4 rows:
    each value of the row; `esahaj` `{ enabled: true, chargePaise: 2300 }`; `ageReferenceDate`
    equals `rules.age.referenceDate`; `names.en` of doc 07 §1; `opensAtInstant` of exam 33 is
    `2024-03-09T00:30:01.000Z`; `editWindow.opensAt` ends with `T00:00:00+05:30` and
    `editWindow.closesAt` with `T23:59:59+05:30`).
  - `TC-R1-10-58 (rules) each file has the bands, the rules and the fee rows of the plan`: for each
    drive, the list of band ids with `minYears` and `maxYears`, the list of eligibility rule ids and
    the 2 fee rows equal a table typed in the test from "The 4 acceptance configurations".
  - `TC-R1-10-60 (bands) no band of exam 31 names departmental in its when`.

  `files.test.ts`:
  - `TC-R1-10-36 (files) drives/ has the 4 drive folders and open-points.json`: each `v1.json` loads
    with `ok` true.
  - `TC-R1-10-36 (open points) open-points.json holds exactly O1 to O19`: `parseOpenPoints` is `ok`;
    the ids are `O1` to `O19` in this order; each has a `source` that names `doc 07 §` or `R1-09`;
    each `drives` entry is 1 of the 4 codes; the `current` text of O8 holds `R1-22`; each point has
    2 or more `options` and a `recommendation`.

- [ ] **Step 2: Run** `pnpm --filter @prb/drives test`. Expected: FAIL (the files do not exist).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-58, TC-R1-10-36 (files), TC-R1-10-60 (bands)"`
- [ ] **Step 4: Write the 3 configuration files** from "The 4 acceptance configurations" and the
      band table of the test-case file. Write `drives/open-points.json` from "Open points for the
      owner". Run `pnpm prettier --write drives`.
- [ ] **Step 5: Run** `pnpm --filter @prb/drives test && pnpm format:check`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(drives): configurations of exams 31, 33, 34 and the open point list"`

---

### Task 6: Acceptance candidates A: age bands, service checks, service groups, fee

**Files:**

- Create: `packages/drives/test/acceptance/tables/p6.ts` (Tables 59, 61, 62, 65 to 69),
  `p6s.ts` (Tables 63, 64, 70, 71), `service.ts` (Tables 72, 73, 74), `fee.ts` (Table 77),
  `base.ts` (the base values)
- Create: `packages/drives/test/acceptance/build-candidates.ts`, `write-candidates.ts`,
  `packages/drives/vitest.candidates.config.ts`
- Create: `packages/drives/test/acceptance/age-bands.test.ts`, `service.test.ts`, `fee.test.ts`
- Create (generated): `drives/*/v1.candidates.json`
- Change: `packages/drives/package.json` (script `candidates:write`), `.prettierignore`

**Interfaces:**

```ts
// build-candidates.ts (test support; it never calls @prb/rules or @prb/drives)
export interface CandidateSource {
  id: string;
  note?: string;
  values: Record<string, string | number | boolean>;
  expected: Record<string, unknown>;
  legacy?: Record<string, unknown> | null;
  openPoint?: string;
}
export function buildCandidates(driveCode: string): CandidateSource[]; // in a fixed order
export function candidateFileText(driveCode: string): string; // JSON.stringify(file, null, 2) + '\n'
```

- The tables are typed by hand from the test-case file (the acceptance tables and the patterns P6
  and P6S). A P6 row gives 6 candidates with the ids `<prefix>-a-minus`, `-a`, `-a-plus`,
  `-b-minus`, `-b`, `-b-plus` (prefix `c<exam>-<row>`, for example `c32-61-01`). The birth dates
  A − 1 day, A + 1 day, B − 1 day and B + 1 day are typed in the table or made with integer date
  arithmetic in the test support (no call to the engine).
- Each P6 and P6S candidate has `expected` with `overall`, `ageResult`, `bandId`, `limits`,
  `failedRules`, `fieldErrors` `[]`, `fee` (Table 77 for the category) and `requiredDocuments` `[]`.
- `write-candidates.ts` (run by `pnpm --filter @prb/drives candidates:write`, as `vectors:write` of
  `@prb/rules`) writes `drives/<code>/v1.candidates.json` from `candidateFileText`.
- `.prettierignore`: add `drives/*/*.candidates.json` and `drives/*/*.report.json`.

- [ ] **Step 1: Write the failing tests.** Each test reads the committed candidate file, selects its
      candidates by id prefix, asserts that the committed `values` and `expected` equal the table, runs
      `runDrive` on the committed files and asserts the `results` of the selected candidates.

  `age-bands.test.ts`:
  - `TC-R1-10-59 exam 31 normal band (Table 59, P6)`: 54 candidates; each result has the P6 values
    with the band and the limits of its row; rows 59-03, 59-06, 59-09 (gender `T`) have the limits
    of the rows with `M`; no candidate has `legacy`.
  - `TC-R1-10-60 exam 31 has no departmental band (O16)`: (a) `over_age`, `g`, limits `1996-01-01`
    to `2003-01-01`, `not_eligible`, `openPoint` `O16`, `legacy` `{ ageResult: 'over_age' }`,
    `differsFromLegacy` false; (b) `meets`, `g`, `eligible`; (c) `over_age`, `ct`, limits
    `1991-01-01` to `2003-01-01`, `O16`; (d) `fieldErrors` `[{ path: 'values.service_group', code:
'unknown_field' }]` and the age result of (a).
  - `TC-R1-10-61 exam 32 normal band (Table 61, P6)`: 60 candidates.
  - `TC-R1-10-62 exam 32 ex-servicemen (Table 62, P6)`: 24 candidates, `bandId` `ex`, limits
    `1984-01-01` to `2006-01-01`; row 62-02 (domicile `10`) is `eligible` from A to B; no result has
    the rule `min_service` or `min_age_after_service`; the fee of a G candidate is `{ rowId:
'fee_full', online: 17000, esahaj: 19300 }`.
  - `TC-R1-10-63 exam 32 Home Guard (Table 63, P6S)`: 24 candidates; `min_age_after_service` has
    `limits.bornOnOrBefore` `2001-01-01` for service 5/0/0 and `2003-01-01` for 3/0/0.
  - `TC-R1-10-64 exam 32 civic volunteer (Table 64, P6S)`: 18 candidates, `bandId` `cv`, limits
    `1989-01-01` to `2006-01-01`.
  - `TC-R1-10-65 exam 33 normal band (Table 65, P6); exam 32 has no category E`: 66 candidates; the
    exam 32 candidate with `category` `E`: `fieldErrors` `[{ path: 'values.category', code:
'not_in_list' }]`, `ageResult` `unknown`, `overall` `unknown`.
  - `TC-R1-10-66 exam 33 departmental, WB (Table 66, P6)`: 42 candidates.
  - `TC-R1-10-67 exam 33 departmental, not WB (Table 67, P6, O2)`: (a) 12 candidates with the normal
    band, `openPoint` `O2`, `differsFromLegacy` false; (b) domicile `36`: `meets`, `dept_g_mf`,
    `eligible`; domicile `10`: `over_age`, `g_mf`, limits `1994-01-01` to `2004-01-01`,
    `not_eligible`, `O2`.
  - `TC-R1-10-68 exam 34 normal band (Table 68, P6)`: 54 candidates.
  - `TC-R1-10-69 exam 34 ex-servicemen (Table 69, P6)`: 24 candidates; row 69-02 `eligible` from A
    to B; no `min_service` and no `min_age_after_service`.
  - `TC-R1-10-70 exam 34 Home Guard and NVF (Table 70, P6S)`: 24 candidates, `bandId` `ex_hv`.
  - `TC-R1-10-71 exam 34 civic volunteer (Table 71, P6S)`: 36 candidates; rows 71-01 and 71-02 have
    the same band `cv_g`.

  `service.test.ts`:
  - `TC-R1-10-72 service checks where the engine and the legacy rule agree (Table 72)`: 11 cases in
    each of the 2 drives; `rules` has the outcomes and the limits of the table; cases 72-09 to 72-11
    have 1 field error `above_max` at `values.service_days`, `values.service_months` or
    `values.service_years`; no candidate has `openPoint`.
  - `TC-R1-10-73 age minus service near the limit (Table 73, O4)`: 8 cases in each of the 2 drives;
    each has `openPoint` `O4` and `legacy` with the legacy result. Changed by the owner (2026-12-08:
    whole years; 2026-12-09: the normal band wins): each case is inside the normal band, so each is
    `eligible` with the normal band; only 73-05 of each drive has `differsFromLegacy` true (legacy
    `not_eligible`).
  - `TC-R1-10-74 service groups and the departmental field of each drive (Table 74)`: the 10 cases.

  `fee.test.ts`:
  - `TC-R1-10-77 the fee of each category and channel (Table 77)`: for each row, `fee` equals
    `{ rowId, online, esahaj }` of the table; `esahaj` = `online` + 2300; the extra G candidate of
    each drive (gender `T`; `service_group` `E` with service 5/0/0, or `departmental` true) has the
    fee of the G row; the G candidates with domicile `10` and `36` have the same fee.

  Also in `age-bands.test.ts`:
  - `TC-R1-10-59 (file) the committed candidate files are the text of the tables`: for each drive,
    the file text equals `candidateFileText(code)`.

- [ ] **Step 2: Run** `pnpm --filter @prb/drives test`. Expected: FAIL (the candidate files do not
      exist).
- [ ] **Step 3: Commit** (tests, tables, builder; no candidate file)
      `git commit -m "test(red): TC-R1-10-59 to TC-R1-10-74, TC-R1-10-77 (acceptance tables)"`
- [ ] **Step 4: Write the candidate files:** `pnpm --filter @prb/drives candidates:write`.
- [ ] **Step 5: Run** `pnpm --filter @prb/drives test`. Expected: PASS. If a candidate fails, the
      configuration file or the table has a fault: compare both with doc 07. Do not change an expected
      value to the engine result. A real difference to doc 07 is a new open point: stop and tell the
      lead agent.
- [ ] **Step 6: Commit** `git commit -m "feat(drives): acceptance candidates for age bands, service and fee"`

---

### Task 7: Acceptance candidates B: eligibility, open points, form rules; the reports

**Files:**

- Create: `packages/drives/test/acceptance/tables/eligibility.ts` (Tables 75, 76, 85),
  `open-points.ts` (TC-78 to TC-84, TC-86 to TC-89), `not-configured.ts`
- Change: `packages/drives/test/acceptance/build-candidates.ts`, `write-candidates.ts`
- Create: `packages/drives/test/acceptance/eligibility.test.ts`, `open-points.test.ts`,
  `packages/drives/test/report.test.ts`
- Change: `packages/drives/test/acceptance/files.test.ts`
- Change (generated): `drives/*/v1.candidates.json`; create (generated): `drives/*/v1.report.json`

`write-candidates.ts` now also writes `drives/<code>/v1.report.json` =
`reportText(runDrive(files))`. The report is the "result for each test candidate" of design §8.4
step 2 as a file in git, and the browser test of Task 8 compares with it.

Legacy values of the candidates with an open point (where the test case gives no value):

| Test case                      | `legacy`                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 75-09 (O15)                    | `{ "overall": "not_eligible" }`                                                                                    |
| 76-09 (O15)                    | `{ "overall": "eligible" }`                                                                                        |
| 76-13 (O13)                    | `{ "overall": "not_eligible" }`                                                                                    |
| 78 (a) (O5)                    | `null`                                                                                                             |
| 78 (b) (O17)                   | G: `{ "fee": { "challan": 30600 } }` (exams 31, 33) or `20600` (exams 32, 34); C: `{ "fee": { "challan": 5600 } }` |
| 79 (O1)                        | `{ "ageResult": "meets" }`                                                                                         |
| 80 (O3)                        | `{ "ageResult": <the engine value of the test case> }`                                                             |
| 81 (O6)                        | `{ "ageResult": <the value of the test case>, "bandId": <the band of the test case> }`                             |
| 82 (O7)                        | `{ "overall": "eligible" }`                                                                                        |
| 83 (O9)                        | 2023: `{ "fieldErrors": [] }`; 2024: `{ "fieldErrors": [{ "path": "values.class_x_year", "code": "above_max" }] }` |
| 84 (a), (c) (O10)              | `{ "fieldErrors": [] }`                                                                                            |
| 87 (b) (O11)                   | `null`                                                                                                             |
| 88 (b) born `2003-03-01` (O12) | `{ "overall": "eligible" }`                                                                                        |
| 89 (a) (O13)                   | `{ "overall": "eligible" }`                                                                                        |
| 89 (b) (O14)                   | `{ "overall": "unknown" }`                                                                                         |

A test case that uses a "test-only copy" of a configuration (TC-87 (b), (c), TC-88 (b), TC-29 (e),
TC-34 (b), (c)) makes the copy in the test with `edited(...)`. Its candidates are in the test, not
in the committed files; the candidates of TC-87 (b) and TC-88 (b) with an open point are also in
the committed file of the drive only if they run on the committed configuration. They do not: keep
them in the test with their `legacy` and `openPoint`, and assert `openPointResults` of the test run.

- [ ] **Step 1: Write the failing tests**

  `eligibility.test.ts`:
  - `TC-R1-10-75 not WB needs the category UR (Table 75)`: the 12 cases; in case 75-12 the rule id
    `domicile_ur` is not in `rules`; case 75-09 has `openPoint` `O15`.
  - `TC-R1-10-76 EWS (Table 76)`: the 13 cases; with `ews` false, `ews_wb` and `ews_ur` are not in
    `rules`; 76-07 has `failedRules` `['domicile_ur', 'ews_wb', 'ews_ur']`.
  - `TC-R1-10-85 other rules of doc 07 §6 (Table 85)`: the 20 cases; `notConfigured` of each report
    has the entries of "The 4 acceptance configurations", each with `openPoint` `O19` and a `source`
    that names doc 07 §6.
  - `TC-R1-10-86 the fields shown and the documents required`: (a) to (c) as the test case; (d)
    each result of each committed report has `requiredDocuments` `[]`.

  `open-points.test.ts`:
  - `TC-R1-10-78 the fee of the categories O and E; no challan channel (O5, O17)`: (a) `fee`
    `{ rowId: 'fee_full', online: 27000, esahaj: 29300 }` (exams 31, 33) or `17000`, `19300`
    (exams 32, 34), `legacy` null, `O5`, `differsFromLegacy` true; (b) for each result with a fee
    row, `Object.keys(fee)` is `['rowId', 'online', 'esahaj']`; 1 candidate of each drive has `O17`
    and the legacy challan total.
  - `TC-R1-10-79 exam 33 uses the bands of MST_Category (O1)`.
  - `TC-R1-10-80 the Ex band of exam 32 is 18 to 40 (O3)`: the `note` of each candidate names
    `MaxAgeEx`.
  - `TC-R1-10-81 the Home Guard band of exams 32 and 34 (O6)`.
  - `TC-R1-10-82 no minimum service for ex-servicemen (O7)`: no `min_service` in `rules`; the 3
    service fields are in `visibleFields`.
  - `TC-R1-10-83 the Class X year has a fixed maximum (O9)`.
  - `TC-R1-10-84 the HS and graduation checks run in the engine (O10)`: (a) `fieldErrors` holds
    `{ path: 'values.hs_year', code: 'cross_field', params: { ruleId: 'hs_after_x' } }`; (c)
    `ruleId` `grad_after_hs` at `values.graduation_year`; (e), (f) as the test case.
  - `TC-R1-10-87 the 29 February rule (O11)`.
  - `TC-R1-10-88 the service length at the end of a month (O12)`: (a) 144 cases made in a loop in
    the test (not in the committed file): years 3 → `min_service` `meets`, years 2 →
    `does_not_meet`; (b) `limits.bornOnOrBefore` `2003-02-28`.
  - `TC-R1-10-89 a rule with a false when, and a fee row with an unknown when (O13, O14)`: (a) the
    rule ids are exactly `['age']`; (b) `fee` `{ code: 'missing_value', params: { fields:
['category'] } }`, `ageResult` `unknown`, `bandId` null, `overall` `unknown`, `fieldErrors`
    `[{ path: 'values.category', code: 'required', params: {} }]`.

  `files.test.ts` (add):
  - `TC-R1-10-36 each committed candidate set passes with 0 mismatches and 0 gaps`.
  - `TC-R1-10-34 (acceptance) the 4 acceptance files have no gap` (`gaps` `[]`).
  - `TC-R1-10-36 (open points) each openPoint of a candidate is in the list, and each of O1 to O19
is used`: assert: each point
    except O8 has 1 or more candidates or `notConfigured` entries; O8 has none and its `current`
    text names `R1-22`.

  `report.test.ts`:
  - `TC-R1-10-37 (node) each committed report file is the text of a new run in Node`.
  - `TC-R1-10-35 (report) the report text has no clock time` (no key matches `/time|date|At$/i`
    at the root of the report).

- [ ] **Step 2: Run** `pnpm --filter @prb/drives test`. Expected: FAIL (the candidates and the
      report files do not exist).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-75, -76, -78 to -89, -34, -36 (acceptance, open points)"`
- [ ] **Step 4: Write the files again:** `pnpm --filter @prb/drives candidates:write`.
- [ ] **Step 5: Run** `pnpm --filter @prb/drives test && pnpm format:check`. Expected: PASS,
      coverage 95 % or more. The rule of Task 6 Step 5 applies.
- [ ] **Step 6: Commit** `git commit -m "feat(drives): acceptance candidates for eligibility and open points, runner reports"`

---

### Task 8: The acceptance candidates in the browser

**Files:**

- Create: `packages/drives/vitest.browser.config.ts`, `packages/drives/browser/report-suite.ts`,
  `kolkata.browser.test.ts`, `utc.browser.test.ts`
- Change: `packages/drives/package.json` (script `test:browser`, the 2 `devDependencies`
  `@vitest/browser-playwright` `5.1.2` and `playwright` `1.65.1`), `packages/drives/tsconfig.json`
  (`include` `browser` and the config files)
- Change: `.github/workflows/ci.yml` (e2e step: the line `pnpm --filter @prb/drives test:browser`
  after `pnpm --filter @prb/rules test:browser`)
- Create: `packages/repo-tests/src/drives-browser.test.ts`

**Interfaces:**

- `vitest.browser.config.ts`: copy `packages/rules/vitest.browser.config.ts`. 2 projects:
  `chromium-kolkata` (`browser/kolkata.browser.test.ts`, `Asia/Kolkata`, `en-IN`) and
  `chromium-utc` (`browser/utc.browser.test.ts`, `UTC`, `en-IN`).
- `report-suite.ts`: `defineReportSuite({ tc, timeZone, offsetMinutes })`. It imports `runDrive`
  and `reportText` from `../dist/index.js`. It reads the files of `drives/` with
  `import.meta.glob('../../../drives/**/*.json', { query: '?raw', import: 'default', eager: true })`
  and makes the bytes with `new TextEncoder().encode(text)`.
- `test:browser`: `pnpm run build && vitest run --config vitest.browser.config.ts
--reporter=default --reporter=junit --outputFile.junit=reports/e2e-junit.xml`.

- [ ] **Step 1: Write the failing tests**

  `report-suite.ts` (3 tests for each project, the names start with `TC-R1-10-37`):
  - `TC-R1-10-37 the page has the time zone of the case`
    (`new Date(2024, 0, 1).getTimezoneOffset()` is `-330` or `0`).
  - `TC-R1-10-37 each browser report is byte-equal to the committed Node report`: for each of the 4
    drives, `reportText(runDrive(files))` equals the text of `v1.report.json`; `status` is `passed`.
    The run has no global `process` (delete it for the loop and put it back, as
    `packages/rules/browser/vector-suite.ts` does).
  - `TC-R1-10-37 the 4 drives are found` (4 configuration files, 4 candidate files, 4 report files).

  `drives-browser.test.ts` (copy `packages/repo-tests/src/rules-browser.test.ts`):
  - `TC-R1-10-37 (CI) the browser run of @prb/drives is in the CI e2e step`, after the line with
    `playwright install --with-deps chromium`.
  - `TC-R1-10-37 (CI) the Node tests of @prb/drives need no browser` (`test` and `test:ci` have no
    `browser`; `test:browser` has `vitest.browser.config.ts` and `reports/e2e-junit.xml`).

- [ ] **Step 2: Run** `pnpm --filter @prb/repo-tests test` and
      `pnpm --filter @prb/drives exec vitest run --config vitest.browser.config.ts`.
      Expected: FAIL (no script `test:browser`, no line in `ci.yml`, no config file).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-37 (browser run)"`
- [ ] **Step 4: Add** the config file, the script, the 2 `devDependencies` and the CI line. Run
      `pnpm install`.
- [ ] **Step 5: Run** `pnpm --filter portal exec playwright install chromium` (if no Chromium is
      there; or set `PLAYWRIGHT_CHROMIUM_PATH`), then `pnpm --filter @prb/drives test:browser` and
      `pnpm --filter @prb/repo-tests test`. Expected: PASS, 6 browser tests. TC-R1-09-71 still passes.
- [ ] **Step 6: Commit** `git commit -m "test(drives): acceptance candidates in headless Chromium, 2 time zones"`

---

### Task 9: The central table `drive_config_version` (independent)

**Files:**

- Create: `packages/db/migrations/central/<NNNN>_drive_config_version.sql`
- Create: `packages/db/test/drive-config-version.test.ts`
- Change (lists only): `packages/db/test/audit-triggers.test.ts` (`KEYS`: `drive_config_version:
['drive_code', 'version']`; the lists `data` and `all` of the central database in TC-R1-03-21; the
  trigger `drive_config_version_insert_only` in `OTHER_TRIGGERS` if the test lists each trigger),
  and each test with an exact list of the applied central migrations or of the central tables.
  Known on main 33f180e: `packages/db/test/audit-default-rights.test.ts`,
  `notification-log.test.ts`, `summary-migrate.test.ts`, `migrate-central.test.ts`,
  `privileges.test.ts`, `packages/summary/test/rebuild.test.ts`,
  `packages/test-world/src/support.test.ts`. Find the others with the test run of Step 6.
- Do not change `packages/audit/test/with-audit.test.ts` in this task (see L1 and Task 16).

**Interfaces:** the SQL text of "Central table `drive_config_version`".

- [ ] **Step 1: Write the failing tests** (`drive-config-version.test.ts`, with `startWorld` of
      `packages/db/test/support/world.ts`; `beforeAll`: `world.drives('kp_cons_2024')`, then as
      `prb_migrator` insert 1 row: `version` 1, `content` `{"a":1}`, `content_hash` = SHA-256 of the
      content (`node:crypto`), `rules_version` `kp_cons_2024.v1`):
  - `TC-R1-10-47 prb_app reads the version record and cannot change it`: as `prb_app` in a
    transaction with `set_config('prb.actor_role', 'super_admin', true)` and
    `set_config('prb.actor_id', 'staff-0001', true)`: `select` gives 1 row; `insert` (a valid row
    for version 2), `update ... set rules_version = 'x'`, `delete`, `truncate`: each SQLSTATE
    `42501` with a message that holds `permission denied`. As superuser with `set role prb_read`:
    `select` gives `42501`. The row is unchanged.
  - `TC-R1-10-48 no login can update, delete or truncate a version record`: for a `prb_migrator`
    connection and for a superuser connection with `set role prb_owner`, in a transaction with
    `prb.actor_role` `system`, `prb.actor_id` `staff-0001` and `prb.reason` `test` (all with
    `is_local` true): `update drive_config_version set content_hash = repeat('0', 64)`, `delete
from drive_config_version`, `truncate drive_config_version`: each SQLSTATE `42501` with the
    message `drive_config_version_is_insert_only`. The row is unchanged. `audit_change` has no row
    with `table_name` `drive_config_version` and `operation` `UPDATE`, `DELETE` or `TRUNCATE`.
  - `TC-R1-10-49 the constraints of the version record`: as `prb_migrator`: (a) `drive_code`
    `no_such_drive` → `23503`; (b) `content_hash` `ABC` → `23514`; (c) the valid hash of another
    content → `23514`; (d) `version` 0 → `23514`; (e) (`kp_cons_2024`, 1) again → `23505`; (f) with
    the audit context, `delete from drive_database where drive_code = 'kp_cons_2024'` → `23503`,
    and the registry row stays. Also: `rules_version` `x.v1` → `23514`.
  - `TC-R1-10-39 (triggers) the table has the audit triggers`: `audit_trigger_problems()` gives no
    row; the insert of `beforeAll` wrote 1 `audit_change` row with `table_name`
    `drive_config_version`, `operation` `INSERT`, `db_user` `prb_migrator`, `row_key`
    `{ "drive_code": "kp_cons_2024", "version": 1 }`.
  - `TC-R1-10-38 (columns) recorded_by is the session user and recorded_at is the time of the
insert`.

- [ ] **Step 2: Run** `pnpm --filter @prb/db test -- drive-config-version`.
      Expected: FAIL with SQLSTATE `42P01` (relation "drive_config_version" does not exist).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-47, -48, -49 (version record table)"`
- [ ] **Step 4: Write the migration file** with the working number.
- [ ] **Step 5: Run** `pnpm --filter @prb/db test -- drive-config-version`. Expected: PASS.
- [ ] **Step 6: Run** `pnpm --filter @prb/db test`, `pnpm --filter @prb/summary test`,
      `pnpm --filter @prb/test-world test`, `pnpm --filter @prb/notify test`,
      `pnpm --filter @prb/repo-tests test`. A test that fails because of an exact list of migrations or
      of tables gets the new name in its list. Change no assertion of another kind. Expected after the
      list changes: PASS. `pnpm --filter @prb/audit test` fails in TC-R1-03-03 (L1): write this in the
      commit message; Task 16 repairs it.
- [ ] **Step 7: Commit** `git commit -m "feat(db): central table drive_config_version (insert only)"`

---

### Task 10: `@prb/drive-config` package, the files and the `check` command

**Files:**

- Create: `packages/drive-config/package.json`, `tsconfig.json`, `tsconfig.build.json`,
  `turbo.json`, `vitest.config.ts`
- Create: `packages/drive-config/src/index.ts`, `cli.ts`, `run-cli.ts`, `redact.ts`, `files.ts`,
  `check-command.ts`
- Create: `packages/drive-config/test/check.unit.test.ts`, `check-process.test.ts`,
  `test/support/trees.ts`, `test/support/cli.ts`
- Change: `pnpm-lock.yaml`

**Interfaces:**

```ts
// run-cli.ts
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}
export function runDriveConfigCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number>;

// files.ts
export interface DriveFileSet {
  configPath: string; // <root>/<folder>/v<n>.json
  config: Uint8Array;
  candidates: Uint8Array | null; // null: no candidate file
  openPoints: Uint8Array | null; // null: no open-points.json
}
export type DriveFilesResult =
  { ok: true; files: DriveFileSet } | { ok: false; code: 'invalid_file_name' | 'file_not_found' };
export function readDriveFiles(file: string, root: string): Promise<DriveFilesResult>;
export const DEFAULT_DRIVES_ROOT: string; // fileURLToPath(new URL('../../../drives/', import.meta.url))
```

- Package wiring: copy `packages/db` (`package.json` scripts `build`, `cli`, `lint`, `typecheck`,
  `test`, `test:ci`; `tsconfig*.json`; `turbo.json`; `vitest.config.ts` with
  `env: { TEST_POSTGRES_URL: '' }`, `exclude: ['src/cli.ts']` for coverage, `thresholds: { lines:
80 }`). `name` `@prb/drive-config`. `exports`: `.` (`dist/index.js`) and `./read`
  (`dist/read-entry.js`, Task 12). `dependencies`: `@prb/audit`, `@prb/config`, `@prb/db`,
  `@prb/drives`, `@prb/rules` (`workspace:*`), `kysely` `^0.29.9`. `devDependencies`:
  `@prb/testing` (`workspace:*`), `@types/pg` `^8.23.1`, `pg` `^8.23.1`.
- `test/support/trees.ts`: `makeTree(drives)` writes a drives root in a new temporary folder
  (`mkdtemp`) from the committed exam 32 files with edits (other drive code, other version, a
  change of the configuration, a list of candidates, or no candidate file) and gives the root path.
  `test/support/cli.ts`: `recordIo()` (lines of stdout and stderr, apart) and `runProcess(args,
env)` that starts `node dist/cli.js` and never rejects.

- [ ] **Step 1: Write the failing tests**

  `check.unit.test.ts` (calls `runDriveConfigCli(['check', ...], {}, io)`):
  - `TC-R1-10-30 (command) a set that passes gives exit code 0 and the report on stdout`.
  - `TC-R1-10-31 (command) a mismatch gives exit code 1` (the report has the 3 mismatches).
  - `TC-R1-10-32 (command) an open point with a legacy difference gives exit code 0; a candidate
file fault gives exit code 2`.
  - `TC-R1-10-33 (command) a configuration with a fault gives exit code 2` (`status`
    `invalid_config`).
  - `TC-R1-10-26 (command) a candidate file with a fault gives exit code 2`.
  - `TC-R1-10-34 (command) a gap gives exit code 1`.
  - `TC-R1-10-35 a path that does not exist and an unknown option give exit code 2 and 1 fixed line`
    (stderr is exactly `file not found`, or a line that starts with `unknown option`; no line holds
    `at ` followed by a file path, and none holds `Error:`).
  - `TC-R1-10-57 (check) a path outside the root gives invalid_file_name and reads no file`
    (`../../etc/passwd`, and a symbolic link in the tree that points outside the root).

  `check-process.test.ts`:
  - `TC-R1-10-35 the report text is the same in 2 time zones`: `runProcess(['check',
'kp_cons_2024/v1.json'-path], { TZ: 'UTC' })` 2 times and with `TZ: 'Asia/Kolkata'` 1 time: the
    3 stdout texts are byte-equal, exit code 0, and equal to `drives/kp_cons_2024/v1.report.json`.

- [ ] **Step 2: Run** `pnpm install && pnpm --filter @prb/drive-config test`. Expected: FAIL (no
      module `../src/run-cli.js`).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-30 to -35 (check command), TC-R1-10-57 (file rule)"`
- [ ] **Step 4: Write the code.** `run-cli.ts` uses `parseArgs` (`strict: true`) as
      `packages/db/src/run-cli.ts` does. `cli.ts` is the entry file (copy `packages/db/src/cli.ts`).
- [ ] **Step 5: Run** `pnpm --filter @prb/drive-config test && pnpm --filter @prb/drive-config lint`.
      Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(drive-config): drive file reader and the check command"`

---

### Task 11: Drive creation and version record (`record`)

**Files:**

- Create: `packages/drive-config/src/tables.ts`, `record.ts`, `record-command.ts`
- Change: `packages/drive-config/src/run-cli.ts`, `index.ts`
- Create: `packages/drive-config/test/support/world.ts`
- Create: `packages/drive-config/test/record.test.ts`, `record-refused.test.ts`,
  `record-login.test.ts`

**Interfaces:**

```ts
// record.ts
export interface RecordOptions {
  files: DriveFileSet; // from readDriveFiles
  actor: string;
  reason: string;
  url: string; // MIGRATION_DATABASE_URL
}
export type RecordErrorCode =
  | 'invalid_config'
  | 'test_candidates_missing'
  | 'test_candidates_failed'
  | 'not_migration_login'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'drive_exists'
  | 'version_conflict'
  | 'version_gap'
  | 'database_unavailable'
  | 'busy'
  | 'record_failed';
export type RecordResult =
  | { ok: true; driveCode: string; version: number; created: boolean; recorded: boolean }
  | {
      ok: false;
      code: RecordErrorCode;
      driveCode: string | null;
      version: number | null;
      created: boolean; // the drive database was made before the error
      errors?: RuleError[]; // invalid_config
      report?: RunnerReport; // test_candidates_failed
      expected?: number; // version_gap
      detail?: string; // a SQLSTATE or a connection code of the fixed list
    };
export function recordDriveConfig(options: RecordOptions): Promise<RecordResult>;
```

Functions of other packages, with their signatures on main (do not invent others):

```ts
// @prb/db
export function createDriveDatabase(
  drive: NewDrive,
  options: MigrationOptions,
): Promise<CreatedDrive>;
// NewDrive { code: string; host?: string; port?: number }   MigrationOptions { url: string; migrationsDir?: string }
// CreatedDrive { code: string; databaseName: string; state: 'ready'; schemaVersion: string }
// It throws DriveExistsError, DriveCreationError, DriveUnavailableError, MigrationError (all DbPlatformError).
export function loadMigrationConfig(env: NodeJS.ProcessEnv): MigrationConfig; // { migrationDatabaseUrl }
export function bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void>;
export function migrateCentral(options: MigrationOptions): Promise<{ applied: string[] }>;
// @prb/audit
export function parseConnectionUrl(url: string): ConnectionTarget;
export function openDatabase<T>(target: ConnectionTarget, poolMax: number): Kysely<T>;
export function isUnavailable(error: unknown): boolean;
export function checkAuditChain(options: ChainCheckOptions): Promise<ChainCheckResult>;
// @prb/testing
export function startPostgres(): Promise<StartedService>;
export function testPassword(label: string): string;
```

- `tables.ts`: the Kysely table types `drive_config_version` and `drive_database` (the columns that
  this package reads) of the central database.
- `test/support/world.ts`: copy `packages/db/test/support/world.ts` on the public functions of
  `@prb/db` (`startConfigWorld()` with `stateC()` = drop each `prb_*` database, `bootstrapRoles`,
  `migrateCentral`; `admin`, `as`, `migratorUrl`, `appUrl`, `link()` = `audit_link` for the 2 audit
  tables as `prb_app`; `counts()` = the number of `prb_drive_*` databases, of `drive_database`
  rows, of `drive_config_version` rows, of `audit_change` rows of `drive_config_version`, and of
  `audit_event` rows with the action `drive_config.recorded`).
- Each test runs the command in the test process: `runDriveConfigCli(['record', file, '--root',
root, '--actor', 'staff-0001', '--reason', 'R1-10 test'], { MIGRATION_DATABASE_URL }, io)`.

- [ ] **Step 1: Write the failing tests**

  `record.test.ts`:
  - `TC-R1-10-38 record makes the drive database and the version record`: exit code 0; stdout
    exactly `['drive kp_cons_2024: created (prb_drive_kp_cons_2024)', 'drive kp_cons_2024 version
1: recorded']`; `pg_database` has `prb_drive_kp_cons_2024` and it has the table `application`;
    the `drive_database` row has `state` `ready`; `drive_config_version` has exactly 1 row with
    `drive_code` `kp_cons_2024`, `version` 1, `content_hash` = the loader `contentHash`, `content`
    = the loader `canonicalText`, `rules_version` `kp_cons_2024.v1`, `recorded_by` `prb_migrator`,
    `recorded_at` between the start and the end of the test; no column value holds the migrator
    password or `postgres://`.
  - `TC-R1-10-39 each version record writes audit rows`: after `world.link()`: `audit_change` has
    exactly 1 row with `table_name` `drive_config_version` (`operation` `INSERT`, `db_user`
    `prb_migrator`, `row_key` `{ drive_code: 'kp_cons_2024', version: 1 }`, `new_row.content_hash`
    = the hash) and the rows of `drive_database` (`INSERT` with `state` `creating`, `UPDATE` to
    `ready`); `audit_event` has exactly 1 row with `action` `drive_config.recorded`, `actor_id`
    `staff-0001`, `actor_role` `system`, `reason` `R1-10 test`, `object_type` `drive_config`,
    `object_id` `kp_cons_2024/1`, `new_value` `{ driveCode: 'kp_cons_2024', version: 1,
contentHash }`; `checkAuditChain({ url: world.appUrl, database: 'prb_central', table })` gives
    `status` `ok` for `audit_event` and for `audit_change`. A run on a new drive without `--actor`,
    and a run without `--reason`: exit code 1, a stderr line that starts with `usage` or holds
    `usage:`, and `world.counts()` is unchanged.
  - `TC-R1-10-40 the same version again is not recorded again`: the 2 runs (the same file; the
    reformatted copy in a second tree) give exit code 0 and `drive kp_cons_2024 version 1: already
recorded`; `counts()` is unchanged; the row is byte-equal.
  - `TC-R1-10-42 a second version is accepted; a gap is refused`: `v3` first: exit code 1, stderr
    `drive kp_cons_2024 version 3: version_gap (expected 2)`, `counts()` unchanged; `v2`: exit
    code 0, `version 2: recorded`, 2 rows, the row of version 1 unchanged, 1 more `audit_change`
    `INSERT` and 1 more `audit_event`, no new database; `v3`: recorded, 3 rows;
    `test_drive_c/v2.json`: exit code 1, `drive test_drive_c: drive_not_found` (C8), no database
    `prb_drive_test_drive_c`, no `drive_database` row.
  - `TC-R1-10-53 a failure of the insert leaves no half state, and the retry completes`: a test
    trigger (made by the superuser) raises on the first insert only (it uses a sequence and raises when
    `nextval` = 1). Run 1: exit code 1, stderr `drive
kp_cons_2024 version 1: record_failed (SQLSTATE P0001)`, the drive is `ready`, no version row,
    no `audit_event` row of the action. Drop the test trigger and the sequence. Run 2: exit code 0,
    stdout exactly `['drive kp_cons_2024 version 1: recorded']`, 1 version row, 1 `audit_event`.
  - `TC-R1-10-55 (record) Bengali text and SQL text in a label are stored as text`: exit code 0;
    the tables `drive_config_version` and `drive_database` exist; `content` holds the 3 texts
    (`কলকাতা পুলিশ কনস্টেবল ২০২৪`, `Robert'); DROP TABLE drive_config_version; --`, `EXEC
Get_ValidateDOB_SI24`) byte-equal; `audit_change.new_row ->> 'content'` holds them too.

  `record-refused.test.ts`:
  - `TC-R1-10-41 the same version with other content is refused`: exit code 1, stderr exactly
    `['drive kp_cons_2024 version 1: version_conflict']`, the row unchanged, `counts()` unchanged.
  - `TC-R1-10-43 a configuration that fails the loader creates nothing`: (a) stderr
    `closesAt: closes_before_opens`; (b) `rules.age.bands[0].maxYears: invalid_value`; exit code 1;
    `counts()` unchanged; no database of the 2 codes.
  - `TC-R1-10-44 test candidates that fail, are missing or show a gap create nothing`: (a) stderr
    line 1 `test_candidates_failed (failed: 1, gaps: 0)` and a line that holds the candidate id,
    `fee.online`, `17000` and `27000`; (b) `test_candidates_missing`; (c) line 1
    `test_candidates_failed (failed: 0, gaps: 12)`; exit code 1; `counts()` unchanged.
  - `TC-R1-10-45 a drive that is unknown or not ready is refused`: (a) `drive no_such_drive:
drive_not_found`; (b), (c) `drive_not_ready`; the registry rows are unchanged, `counts()`
    unchanged; (d) exit code 0, `test_failed` is `ready`, 1 version row. The rows `test_failed` and
    `test_creating` are made by the superuser with the host and the port of the test server.
  - `TC-R1-10-57 the output of record shows no secret and no technical detail`: (a) a
    `MIGRATION_DATABASE_URL` with a password made at run time that holds `@` (URL-encoded in the
    URL) and a free port with no server: exit code 1, stderr exactly `['database_unavailable
(ECONNREFUSED)']`; (b) the file argument `../../etc/passwd`: `invalid_file_name`, no file
    read; (c) the option `--force`: exit code 1 and the usage text; (d) the server stops after the
    drive creation (stop the container in a second test world after a first `record` of version 1, then run `record` of version 2): exit
    code 1, `database_unavailable`; after a restart of a new world the state is complete or empty.
    For each: no output line holds the password (raw or URL-decoded), `postgres://`, `at `
    followed by a path, `select `, or `insert `.

  `record-login.test.ts`:
  - `TC-R1-10-46 only the migration login records a version`: (a) `MIGRATION_DATABASE_URL` with
    the user `prb_app`: exit code 1, stderr `['not_migration_login']`, `counts()` unchanged, no
    output line holds the `prb_app` password; (c) as `prb_app`: `create database x` gives SQLSTATE
    `42501`.
  - `TC-R1-10-07 (pattern) DRIVE_CODE_PATTERN of @prb/drives is the pattern of @prb/db`
    (`.source` equal).

- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config test`. Expected: FAIL (the subcommand
      `record` gives a usage error; `recordDriveConfig` is not exported).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-38 to -46, -53, -55, -57 (record)"`
- [ ] **Step 4: Write the code** with the steps of "`record` steps" and the lines of "The command
      `drive-config`". Each query is a `sql` template with parameters. Map the errors: a
      `DbPlatformError` of `createDriveDatabase` → its `message` (fixed codes); `isUnavailable(error)`
      → `database_unavailable`; SQLSTATE `55P03` → `busy`; another error of the insert → `record_failed`
      with the SQLSTATE; all else → `unexpected error`.
- [ ] **Step 5: Run** `pnpm --filter @prb/drive-config test`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 6: Commit** `git commit -m "feat(drive-config): drive creation and version record with audit rows"`

---

### Task 12: Read functions for the `prb_app` login

**Files:**

- Create: `packages/drive-config/src/read.ts`, `read-entry.ts`; change `src/index.ts`
- Create: `packages/drive-config/test/read.test.ts`

**Interfaces:**

```ts
import type { QueryExecutorProvider } from 'kysely';
export type ReadVersionResult =
  | {
      ok: true;
      driveCode: string;
      version: number;
      facts: DriveFacts;
      rules: RuleConfig;
      contentHash: string;
      rulesVersion: string;
      recordedAt: Date;
    }
  | {
      ok: false;
      code: 'drive_not_found' | 'version_not_found' | 'content_hash_mismatch' | 'invalid_content';
    };
export function readConfigVersion(
  db: QueryExecutorProvider, // a Kysely or a transaction of the prb_app login on prb_central
  driveCode: string,
  version: number,
): Promise<ReadVersionResult>;
export type LatestVersionResult =
  | { ok: true; version: number | null } // null: the drive has no version
  | { ok: false; code: 'drive_not_found' };
export function latestConfigVersion(
  db: QueryExecutorProvider,
  driveCode: string,
): Promise<LatestVersionResult>;
```

- A `driveCode` that does not match `DRIVE_CODE_PATTERN` gives `drive_not_found` with no query. A
  `version` that is not an integer from 1 to 999,999 gives `version_not_found` with no query.
- The read calculates `sha256Hex(encodeUtf8(content))`. A value other than `content_hash` gives
  `content_hash_mismatch`, and no content. Then `loadDriveConfigText(content)`; not `ok`, or a
  `driveCode`, `version` or `rules.version` other than the row: `invalid_content`.
- `read-entry.ts` exports only the 2 functions and their types (the subpath `@prb/drive-config/read`
  for the API items).

- [ ] **Step 1: Write the failing tests** (`read.test.ts`; `beforeAll`: record versions 1 and 2 of
      `kp_cons_2024`, version 1 of `wbp_cons_2024` and version 1 of `test_drive_bn`; the reads use a
      Kysely of `prb_app`):
  - `TC-R1-10-54 a recorded version reads back equal to the file, and a changed content is
refused`: version 1: `facts` and `rules` deep-equal to `loadDriveConfig` of the committed
    `v1.json`, each level of `rules` frozen, `contentHash` equal to the row; version 2: the content
    of `v2`; version 7: `{ ok: false, code: 'version_not_found' }`; `no_such_drive`:
    `drive_not_found`; `latestConfigVersion('kp_cons_2024')`: `{ ok: true, version: 2 }`. Then the
    superuser runs `alter table drive_config_version disable trigger
drive_config_version_insert_only`, drops the constraint
    `drive_config_version_content_hash_check`, changes 1 character of `content` of version 2 (with
    the audit context is not necessary for an update), and puts the trigger back (the constraint
    stays away in this test database). The read of version 2: `{ ok: false, code:
'content_hash_mismatch' }`, with no key `facts` or `rules`.
  - `TC-R1-10-55 (read) the Bengali text and the SQL text read back byte-equal`.
  - `TC-R1-10-56 each version gives its own version text to the engine`: `evaluateApplication(rules,
sample32())` gives `configVersion` `kp_cons_2024.v1`, `kp_cons_2024.v2` and `wbp_cons_2024.v1`;
    each equals `rules_version` of its row; the 3 texts differ.
  - `TC-R1-10-54 (fee order) a fee result of a recorded version equals the fee result of the file`
    (`evaluateApplication(...).fee` deep-equal, also the order of `channels`).

- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config test -- read`. Expected: FAIL
      (`readConfigVersion` is not exported).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-54, -55, -56 (read of a version)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter @prb/drive-config test`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "feat(drive-config): read of a recorded configuration version"`

---

### Task 13: Requests at the same time

**Files:**

- Create: `packages/drive-config/test/record-race.test.ts`

No new source file. If a test fails, the repair is in `record.ts` (the lock of step 4 of "`record`
steps"), after the failing test is committed.

- [ ] **Step 1: Write the tests.** Each test starts 2 processes with `runProcess(['record', ...],
env)` in 1 `Promise.all` (the barrier: both `execFile` calls start before the first `await`). Each
      test runs 20 times in a loop with `world.stateC()` (and the setup of the test case) before each
      run. `testTimeout` 600,000 ms.
  - `TC-R1-10-50 2 record commands at the same time on a new drive`: each time exactly 1 database
    `prb_drive_kp_cons_2024`, 1 `drive_database` row with `state` `ready`, 1 version row, 1
    `audit_change` `INSERT` of the table, 1 `audit_event`. One process: exit code 0 with the
    `created` line and the `recorded` line. The other: exit code 0 with `already recorded`, or exit
    code 1 with `drive_exists` and no change.
  - `TC-R1-10-51 2 different contents for version 2 at the same time`: exactly 1 row for version 2
    with the `content_hash` of the process with exit code 0; the other process: exit code 1 with
    `version_conflict`; 1 `audit_change` `INSERT` and 1 `audit_event` for version 2.
  - `TC-R1-10-52 versions 2 and 3 at the same time`: version 2 is recorded; version 3 is recorded,
    or its process gives `version_gap (expected 2)`; never a row for version 3 without a row for
    version 2.

- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config test -- record-race`.
      Expected: PASS if the lock of Task 11 is correct. Then show that the tests can fail: remove the
      `pg_advisory_lock` call in a local change, run again, see TC-R1-10-50 or -51 fail in 20 runs
      (2 `created` lines, or SQLSTATE `23505` as `record_failed`), and put the call back. Write the
      result of this check in the commit message. If a test fails with the lock: commit the tests as
      `test(red)`, then repair `record.ts`.
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-50, -51, -52 (parallel record)"` (or
      `test:` with the note of Step 2, when no repair is necessary; then no code commit follows).

---

### Task 14: Boundaries of the new packages and of the files

**Files:**

- Create: `packages/repo-tests/src/drives-boundaries.test.ts`, `drives-files.test.ts`
- Change: `packages/repo-tests/package.json` (`devDependencies`: `@prb/drives`,
  `@prb/drive-config`, `workspace:*`)

- [ ] **Step 1: Write the tests**

  `drives-boundaries.test.ts`:
  - `TC-R1-10-46 (b) no API, OTP or worker source creates a drive or records a configuration
version`: no file of `apps/api/src`, `apps/otp/src`, `apps/worker/src` holds
    `recordDriveConfig`, `runDriveConfigCli`, `drive_config_version`, `drive-config record`,
    `createDriveDatabase` or `MIGRATION_DATABASE_URL`; no file imports `@prb/drive-config` without
    the subpath `/read`; no controller of `apps/api/src` has a route path that holds `drive-config`
    or `config-version`; `loadConfig` of `@prb/config` gives no key that holds `migration`
    (case-insensitive). (C10: this is a scan of the source. `apps/api/**` is closed for this pull
    request, so no test in `apps/api/test` starts the app and lists the routes.)
  - `TC-R1-10-07 (repo) @prb/drives does not use the database`: `packages/drives/package.json` has
    no dependency `@prb/db`, `@prb/audit`, `pg` or `kysely`; no file of `packages/drives/src`
    holds `@prb/db`, `pg` as an import, or `node:`.
  - `TC-R1-10-46 (read) the subpath @prb/drive-config/read exports only the 2 read functions`
    (`Object.keys(await import('@prb/drive-config/read')).sort()` equals `['latestConfigVersion',
'readConfigVersion']`).

  `drives-files.test.ts`:
  - `TC-R1-10-36 (scan) no file of drives/ has a key of a secret, SQL text or a procedure name`:
    each JSON file of `drives/` is parsed; no key at any level matches
    `/password|secret|token|apikey|checksumkey|connectionstring|procedure|sql/i`; no text value
    matches `/\b(select|insert|update|delete|exec)\b.*\b(from|into|set)\b/i` or `/Get_Validate/`.
  - `TC-R1-10-36 (scan) the CI secret scan covers drives/`: `.gitleaks.toml` has no path entry that
    matches `drives/`; `.gitleaksignore` has no line that holds `drives/`; the job `secret-scan` of
    `ci.yml` runs gitleaks on `/repo` (the whole repository).
  - `TC-R1-10-36 (format) the generated files of drives/ are in .prettierignore, the hand-written
files are not` (the 2 lines of Task 6; no line `drives/` alone).
  - `TC-R1-10-27 (files) no committed candidate has a key aadhaar, and no value looks like a mobile
number or an e-mail address` (`/^[6-9][0-9]{9}$/`, `/@/`).

- [ ] **Step 2: Run** `pnpm install && pnpm --filter @prb/repo-tests test`.
      Expected: PASS at once (the rules are already kept). Show that each test can fail: add a
      temporary line with `recordDriveConfig` to a file of `apps/api/src` and a key `"password"` to a
      file of `drives/` in a local change, see the 2 tests fail, and remove the lines (do not commit
      them). Write this in the commit message.
- [ ] **Step 3: Commit** `git commit -m "test: TC-R1-10-46 (b), -07, -36 (boundaries of drives and drive-config)"`

---

### Task 15: The list of open points for the owner, and the documents

**Files:**

- Create: `packages/drive-config/src/open-points-command.ts`; change `src/run-cli.ts`
- Create: `packages/drive-config/test/open-points.unit.test.ts`
- Change: `README.md`

**Interfaces:**

```ts
/** The Markdown text of the open points and of the legacy differences of each drive. */
export function openPointsMarkdown(points: OpenPoint[], reports: RunnerReport[]): string;
```

`drive-config open-points [--root <dir>]` prints, for each point in the order O1 to O19: a heading
`### O<n>: <question>`, then the lines `Source: ...`, `Drives: ...`, `Now: <current>`,
`Options:` with a lettered list, `Recommendation: ...`, and `Legacy differences: <n> test
candidates (<ids, at most 10>)` from the `openPointResults` with `differsFromLegacy` true of the
4 reports. Exit code 0; exit code 2 if a file of the root is not valid.

- [ ] **Step 1: Write the failing tests** (`open-points.unit.test.ts`):
  - `TC-R1-10-36 (owner list) the command prints the 19 open points with options and a
recommendation`: stdout has exactly 19 lines that start with `### O`, in the order O1 to O19;
    each part has a line `Options:` with 2 or more list lines and a line `Recommendation:`.
  - `TC-R1-10-73 (owner list) O4 shows the test candidates with a legacy difference`: after the owner
    decisions, `kp_cons_2024/c32-73-05` and `wbp_cons_2024/c34-73-05`.
  - `TC-R1-10-78 (owner list) O5 shows the candidates with no legacy result`.

- [ ] **Step 2: Run** `pnpm --filter @prb/drive-config test -- open-points`. Expected: FAIL (the
      subcommand gives a usage error).
- [ ] **Step 3: Commit** `git commit -m "test(red): TC-R1-10-36 (owner list of open points)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter @prb/drive-config test`. Expected: PASS.
- [ ] **Step 6: Change `README.md`:**
  - "Layout": the rows `drives/`, `packages/drives` and `packages/drive-config`.
  - "Commands": `pnpm --filter @prb/drive-config cli check <file>`, `... cli record <file> --actor
<id> --reason <text>`, `... cli open-points`, `pnpm --filter @prb/drives test:browser`,
    `pnpm --filter @prb/drives candidates:write`. The 3 `cli` commands need `pnpm build` first.
  - A new section "Drive configuration" after "Rule engine": the file layout; the keys and the
    limits of the configuration file; the error codes; the candidate file; the report and the exit
    codes; how to make a new version (copy `v<n>.json` to `v<n+1>.json`, change `version` and
    `rules.version`, write the candidates, run `check`, commit, run `record`); the table
    `drive_config_version` and its rights; the audit rows; the limits (`--actor` is a temporary
    record until R1-29; the state list has 2 codes until R1-12; no 2-person approval yet); the
    open points (a link to `drives/open-points.json`).
  - "Database operations (runbook)": an entry "Record a configuration version" with the command,
    the setting `MIGRATION_DATABASE_URL`, the error lines and what to do for `drive_not_ready`
    (the R1-02 runbook entry for a failed drive), `version_conflict` and `version_gap`.
- [ ] **Step 7: Run** `pnpm format:check`. Expected: PASS.
- [ ] **Step 8: Commit** `git commit -m "feat(drive-config): open point list for the owner; docs: drive configuration"`

---

### Task 16: Merge main, the final migration number, all gates, the pull request

**Files:**

- Rename: `packages/db/migrations/central/<NNNN>_drive_config_version.sql` (the final number)
- Change: the lists of Task 9 (the new name and the names that main brought)
- Change (only with the permission of the lead agent, L1): `packages/audit/test/with-audit.test.ts`
  (2 lines in TC-R1-03-03)
- Change: `ROADMAP.md` (the R1-10 row)

- [ ] **Step 1: Merge main.** `git fetch origin && git merge origin/main`. Repair each conflict.
      Other pull requests take the central numbers `0006` and `0007`.
- [ ] **Step 2: Take the next free central number.** List `packages/db/migrations/central/`. The
      final number is the highest number of main plus 1 (`0008` or higher). `git mv` the file. The
      migration runner refuses a file that sorts before an applied file (`migration_order`), so the
      file must sort last. Do not change the SQL text.
- [ ] **Step 3: Update the lists.** Put the final name into each list of Task 9, after the names
      that main added. Search for the working name: `git grep -n "_drive_config_version"` must show
      only the final name.
- [ ] **Step 4 (L1): the audit test.** `packages/audit/test/with-audit.test.ts`, TC-R1-03-03, has an
      exact map of the rights of each central table. A new central table makes it fail. With the
      permission of the lead agent, add `drive_config_version: ['SELECT'],` to the `prb_app` map and
      `drive_config_version: [],` to the `prb_read` map of `prb_central` (in name order, after
      `drive_database`). Change nothing else in `packages/audit`. Without the permission: stop and
      tell the lead agent; the item cannot merge with a failing test.
- [ ] **Step 5: Run all database tests and all gates.**

  ```
  pnpm install
  pnpm build
  pnpm format:check && pnpm lint && pnpm typecheck
  pnpm test
  pnpm --filter @prb/drives test:browser
  pnpm --filter @prb/rules test:browser
  ```

  Expected: PASS. No skipped test. Coverage: `@prb/drives` 95 % or more; `@prb/drive-config`,
  `@prb/db` 80 % or more. `git diff origin/main --stat -- packages/db/src packages/ui apps` shows
  no line (`packages/rules` changes only for the owner decision O4).

- [ ] **Step 6: Commit** `git commit -m "chore(db): final number of the drive_config_version migration after the merge of main"`
- [ ] **Step 7: Check the test cases.** For each ID TC-R1-10-01 to TC-R1-10-89:
      `git grep -c "TC-R1-10-<nn>" -- packages` gives 1 or more test names. Check the TDD order in
      `git log --oneline`: each `test(red)` commit comes before its code commit.
- [ ] **Step 8: `ROADMAP.md`.** In the R1-10 row only: the state, the plan link
      `[item plan](docs/superpowers/plans/items/R1-10-drive-configuration.md)`, and later the PR link.
- [ ] **Step 9: The pull request body.** Use `.github/pull_request_template.md`. Add these parts:
  - **Questions for the owner (O1 to O19):** the output of
    `pnpm --filter @prb/drive-config cli open-points` (each point with its options, the
    recommendation and the number of test candidates with a legacy difference).
  - **Design conflicts:** D1 to D4 of this plan.
  - **Limits:** the state list has 2 codes until R1-12; `names.bn` and the Bengali labels are made
    up, a Bengali reader of the Board checks them before go-live; `--actor` is a temporary record
    until R1-29; the fee is in paise and `formatMoney` of `@prb/ui` takes rupees (roadmap "M2
    follow-ups").
  - **Changes to the test cases:** C1 to C16.
- [ ] **Step 10: Commit and push** `git commit -m "docs: R1-10 roadmap state and plan link"`, then
      `git push -u origin claude/r1-10-drive-configuration`. The lead agent runs the item gate and opens
      the pull request.

---

## Open points for the owner

The content of `drives/open-points.json` (Task 5) and of the pull request body (Task 16). "Now" is
what the 4 files do. Option A is always what the files do now. The recommendation is the proposal of
the planner; it is not an owner decision.

| ID  | Source             | Drives   | Question                                                                                                                                            | Options                                                                                                                                                                                       | Recommendation                                                                                                |
| --- | ------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| O1  | doc 07 §8 point 1  | 33       | Which age bands did the advertisement of WBP SI 2024 give?                                                                                          | A: the bands of `MST_Category` (G 20 to 30, with E and O). B: the bands of `MST_Category_OLD_EID33` (G 20 to 27).                                                                             | A. 13,341 submitted UR applications need the higher bands. The Board confirms with the advertisement.         |
| O2  | doc 07 §8 point 2  | 33       | Does a departmental candidate from another state get the departmental age band?                                                                     | A: no, the normal band (legacy result). B: yes, the departmental band for each state.                                                                                                         | A, until the Board confirms with the advertisement.                                                           |
| O3  | doc 07 §8 point 3  | 32       | Is the ex-serviceman band of KP Constable 2024 18 to 40 for each category?                                                                          | A: 18 to 40 (the legacy dates and the legacy result). B: the `MaxAgeEx` values 33, 36 and 38.                                                                                                 | A. The Board confirms with the advertisement.                                                                 |
| O4  | doc 07 §8 point 4  | 32, 34   | "Age minus service is 18 or more": with the exact service length, or with whole years as legacy?                                                    | A: the exact length (`@prb/rules` before the decision; stricter in 5 test cases of each drive). B: whole years as legacy (a developer change of `@prb/rules` that replaces the exact length). | B. Decided B; the exact-length mode is removed from `@prb/rules`, not kept as an option.                      |
| O5  | doc 07 §8 point 5  | 31 to 34 | Which fee do the categories O (OBC) and E (EWS) pay?                                                                                                | A: the full fee, as the legacy form charged. B: another fee from the advertisement.                                                                                                           | A. No legacy application has these categories.                                                                |
| O6  | doc 07 §8 point 6  | 32, 34   | Is the Home Guard band different in the 2 constable drives?                                                                                         | A: yes, as legacy (exam 32 the normal band, exam 34 the ex-serviceman band). B: the same band in both.                                                                                        | A, until the Board confirms each advertisement.                                                               |
| O7  | doc 07 §8 point 7  | 32, 34   | Does an ex-serviceman need a minimum service? Does the form ask the service length?                                                                 | A: no minimum; the form asks the length (legacy result). B: a minimum of 6 years, as the legacy table says.                                                                                   | A.                                                                                                            |
| O8  | doc 07 §8 point 8  | 33       | Is the category change matrix of exam 33 a copy error (OBC-A to OBC-A not allowed)?                                                                 | A: not in the R1-10 files; the edit item R1-22 configures the matrix. B: R1-22 copies the legacy matrix as it is.                                                                             | A. The Board gives the correct matrix for R1-22.                                                              |
| O9  | doc 07 §8 point 9  | 31 to 34 | How does a drive limit the Class X year?                                                                                                            | A: a fixed highest year in each file (2023 in the 4 files). B: a new part "not after the year of the reference date".                                                                         | A.                                                                                                            |
| O10 | doc 07 §8 point 10 | 31, 33   | Do the checks "HS 2 years after Class X", "graduation 2 years after HS" and "previous attempts only for departmental candidates" run on the server? | A: yes (design §8.2; a direct request with wrong years is refused). B: only in the browser, as legacy.                                                                                        | A.                                                                                                            |
| O11 | R1-09 Q1           | 31 to 34 | Reference date minus N years on 29 February: which limits?                                                                                          | A: the rule of R1-09 (born-on-or-before goes back to 28 February, born-on-or-after goes forward to 1 March). B: another rule of the Board.                                                    | A. It agrees with doc 07 §3. No 2023–2024 drive had such a reference date.                                    |
| O12 | R1-09 Q4           | 32, 34   | Service length when the month of the result has no such day (for example 31 March minus 1 month)?                                                   | A: the date arithmetic of R1-09 (the last day of the month). B: whole years only (see O4).                                                                                                    | The same decision as O4.                                                                                      |
| O13 | R1-09 Q5           | 31 to 34 | Is a rule whose condition does not apply left out of the eligibility list?                                                                          | A: yes (R1-09 now). B: it is in the list as "does not apply".                                                                                                                                 | A. The first screen with the list (R1-13) can ask again.                                                      |
| O14 | R1-09 (#29)        | 31 to 34 | A fee row needs a value that the candidate did not give: which fee shows?                                                                           | A: no fee, with the code `missing_value`. B: the highest fee of the drive.                                                                                                                    | A.                                                                                                            |
| O15 | doc 07 §4.3, §6    | 33       | Category E: is it for West Bengal only, and can it have EWS = Yes?                                                                                  | A: another state is refused (`domicile_ur`); EWS = Yes is allowed with E. B: E is allowed for each state.                                                                                     | A (doc 07 §6).                                                                                                |
| O16 | doc 07 §4.1, §5    | 31       | Does a departmental candidate of KP SI 2023 get the higher age band?                                                                                | A: no (legacy result; the OA dates of the table were not used). B: yes, the OA band.                                                                                                          | A, until the Board confirms with the advertisement.                                                           |
| O17 | doc 07 §7, §7.1    | 31 to 34 | Is there a challan payment channel?                                                                                                                 | A: no; only `online` and `esahaj` (design §13, §8.7). B: a challan channel with the bank charge of Rs. 36.                                                                                    | A. All legacy payments of the 4 drives were online.                                                           |
| O18 | doc 07 §2          | 31 to 34 | Which times does an edit window have?                                                                                                               | A: 00:00:00 of the first day to 23:59:59 of the last day, IST. B: other times of the Board.                                                                                                   | A.                                                                                                            |
| O19 | doc 07 §6          | 31 to 34 | 4 legacy rules need a new part of the library. Are they necessary?                                                                                  | A: yes, in a later item: MSP from-year, Class X year not before the birth year, the year of a previous attempt, the language list by district. B: no.                                         | A. 3 rules need a part "compare with the year of a date field"; the language list needs the masters of R1-12. |

**Owner decisions (2026-12-08, review of #36).** Each point has a `decision` in
`drives/open-points.json`. O4 is closed with option B: (1) whole years of service (age = full years
on the reference date; service = ServiceYear only; pass if ServiceYear >= 3 and age - ServiceYear >=
18; no exact service start date); (2) the bands come from the configuration with the legacy
MST_Category values (exam 34: C the OA band, H and V the Ex band; exam 32: C the OA band, H the
normal band; exam 32 has no V option, as the legacy form, so the V-to-Ex mapping is only for exam
34). R1-10 changes `@prb/rules` for it (TC-R1-10-93): the exact-length mode was removed, not kept as
an option. (3) Owner rule of 2026-12-09, "normal band wins": a birth date inside the normal band of
the category and gender meets the age check whatever the service claim; a service band (H, C, V
with service >= 3 whole years and age - service >= 18) only extends the upper age limit. The engine
takes the first later band without a service rule whose `when` is true (TC-R1-10-94, TC-R1-10-96).
O12 follows O4. O1 to
O3, O5 to O11 and O13 to O19: option A. New point O20 (source: the related rule of O4, doc 07 §5;
all 4 drives): a candidate competes for several vacancy types together; R1-11 and R1-22 build the
eligibility for each vacancy type (decision A); R1-10 does not (TC-R1-10-95).

## Changes to the test-case proposals

The lead agent must put these changes into the test-case file. No test case is removed.

| ID  | Change                                                                                                                                                                                                                                                                                                                                                                     | Test cases                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| C1  | 2 packages: `@prb/drives` (loader `loadDriveConfig`, compare `compareDriveConfigs`, runner `runDrive`) and `@prb/drive-config` (command `drive-config` with `check`, `record`, `open-points`; `readConfigVersion`, `latestConfigVersion`). The "runner command" is `drive-config check <file>`.                                                                            | notes; 26, 30 to 35                         |
| C2  | The runner result has a new key `rules` (`ruleId`, `outcome`, `limits` of each rule), and `expected` has the optional keys `rules` and `unknownRules`. "The rule list" of a test case is this key.                                                                                                                                                                         | notes; 28, 62, 63, 69, 72, 73, 82, 88, 89   |
| C3  | The report has the new keys `results` (the result of each candidate, design §8.4 step 2) and `notConfigured` (the "gap list of the drive" for rules that the parts cannot express).                                                                                                                                                                                        | notes; 30, 37, 85                           |
| C4  | The candidate file has a new required key `gapFields` (the fields of the gap check; the code knows no field id) and an optional key `notConfigured`. A pick-list of the gap check uses the codes that a condition names and the first other code.                                                                                                                          | notes; 34, 85                               |
| C5  | A committed report file `drives/<code>/v<n>.report.json` for each drive. The browser test compares with it.                                                                                                                                                                                                                                                                | notes (file layout); 35, 36, 37             |
| C6  | The candidate file can have 8,388,608 bytes (5,000 candidates do not fit in 1 MiB).                                                                                                                                                                                                                                                                                        | notes; 26                                   |
| C7  | `legacy` and `openPoint` come together (each candidate with an open point has `legacy`, an object or `null`). `legacy: null` gives `differsFromLegacy` true and `actual` null.                                                                                                                                                                                             | notes; 32, 60, 73, 75, 76, 78 to 84, 87, 89 |
| C8  | TC-R1-10-42 and TC-R1-10-45 (a) give 2 results for the same case (no registry row, version 2). The plan uses `drive_not_found` for both. In TC-R1-10-42, `test_drive_c/v2.json` gives `drive test_drive_c: drive_not_found`.                                                                                                                                               | 42, 45                                      |
| C9  | TC-R1-10-48: the 2 connections also set `prb.actor_id` `staff-0001`. Without it, the trigger `audit_delete_guard` of R1-42 refuses the `delete` and the `truncate` of the superuser first (SQLSTATE `42501`, message `audit_delete_context_missing`), before the insert-only trigger.                                                                                      | 48                                          |
| C10 | TC-R1-10-46 (b) is a scan of the source files in `packages/repo-tests`, not a route list of the started app (`apps/api/**` is closed for this pull request). Option: the lead agent allows 1 new test file in `apps/api/test`.                                                                                                                                             | 46                                          |
| C11 | Loader rules that the notes do not give: a duplicate key stops all other checks; a byte `00` gives `invalid_encoding`; a fee channel other than `online` and `esahaj` gives `unknown_key`; `rules_version_mismatch` is checked only when `driveCode` and `version` have no error; `too_deep` has `params` `{ max: 64 }`; `rules` and `facts` come from the canonical text. | notes; 03, 08, 15, 18, 54                   |
| C12 | `post_pref_2` is only in exam 31 (exam 33 has no option "all three").                                                                                                                                                                                                                                                                                                      | notes; 86                                   |
| C13 | The record command locks the drive for the whole run. Thus in TC-R1-10-50 the second command gives `already recorded` (exit code 0); `drive_exists` can come only when `create-drive` of `@prb/db` runs at the same time. A row in state `creating` gives `drive_not_ready` for each version.                                                                              | 45, 50                                      |
| C14 | Error lines: `version_gap` is `drive <code> version <n>: version_gap (expected <m>)`; a database error of the insert is `record_failed (SQLSTATE <state>)`; a connection error is `database_unavailable (<code>)`. A usage error of `record` gives exit code 1; of `check`, exit code 2.                                                                                   | 39, 42, 53, 57                              |
| C15 | The password of TC-R1-10-57 (a) and the "secret" values of TC-R1-10-05 are made at run time (gitleaks reads each commit). The password still has the character `@`.                                                                                                                                                                                                        | 05, 57                                      |
| C16 | The read functions give result objects: `latestConfigVersion` gives `{ ok: true, version: 2 }`; an error is `{ ok: false, code }`. A new code `invalid_content`. In TC-R1-10-54 the dropped constraint is not made again (the changed row does not pass it).                                                                                                               | 54                                          |

## Lead limit that the plan cannot keep

**L1. `packages/audit/**` must not change, but 1 test of it fails with each new central table.**
`packages/audit/test/with-audit.test.ts`, TC-R1-03-03, compares the rights of `prb_app` and
`prb_read` on each table of `prb_central` with an exact map (`toEqual`). The table
`drive_config_version` is necessary (design §8.4 points 4 and 5: a version record that later items
read). A drive migration has the same problem (the test also lists each drive table). Proposal: the
lead agent permits a change of 2 lines of this test file in Task 16, after the merge of main (the
other open pull requests with a central table change the same map). The plan changes no other file
of `packages/audit`.

## Design conflicts

| ID  | Design section   | Decision of the design                                                                                                                                                                                               | Problem                                                                                                                                                                                                                                                                                                                                                                                                                          | Proposal                                                                                                                                                                                                                                                                                        |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | §8.7             | "The drive configuration has a switch for the e-Sahaj channel, the e-Sahaj charge, and the application-number code of the channel."                                                                                  | The file of R1-10 has the switch and the charge. It has no application-number code: no test case and no source (doc 07) gives the codes, and the application number comes with R1-16.                                                                                                                                                                                                                                            | R1-16 (or R1-21) adds an optional key `esahaj.applicationNoCode` to format version 1. The owner confirms.                                                                                                                                                                                       |
| D2  | §8.1, §8.6       | The configuration holds the posts, the photo and signature rules, the preview checklist, the declarations, the seat matrix, the stage pipeline, and for an edit window the fields that can change and the fee rules. | The file of R1-10 holds the drive facts and the `RuleConfig` of R1-09 only. Unknown keys are refused, so each later part is a change of the format.                                                                                                                                                                                                                                                                              | No change of the design. Each later item adds its keys: R1-11 (posts, seat matrix), R1-15 (photo rules), R1-16 (checklist, declarations), R1-22 (edit fields, fee difference). The owner confirms the split.                                                                                    |
| D3  | §14 point 1, §16 | Each audit record holds the user, the role, the IP address and the device. Each action checks the login and the permission on the server.                                                                            | `record` is a command with the migration login. The staff login (R1-07) and the 2-person publish (R1-29) do not exist. The `audit_event` row has `actor_id` from the option `--actor`, `actor_role` `super_admin`, and no IP address and no device. The person is not checked. The real login is in `db_user` (`prb_migrator`) of both audit rows.                                                                               | Item gate repair (lead decision): the row has `actor_role` `system` (a command-line run), `actor_id` the unverified `--actor` value, and the real login in `db_user`. R1-29 replaces `--actor` with the staff login and the approval. The owner confirms or chooses another record until R1-29. |
| D4  | §11.4            | "For each one, test candidates must get the same eligibility, age result and fee as in the legacy rules."                                                                                                            | For "age minus service is 18 or more", `@prb/rules` uses the exact service length and the legacy procedures use whole years. 5 test candidates of each constable drive (Table 73) are `eligible` in the legacy rule and `not_eligible` in the engine. Lead decision 4 says: do not change the engine; assert the engine result and show the legacy result. Thus the acceptance rule of §11.4 is not met for these 10 candidates. | Resolved: the owner chose B (2026-12-08; the exact-length mode is removed) and the normal band rule (2026-12-09). The engine result equals the legacy result, except 73-05 of each drive (normal band wins).                                                                                    |
