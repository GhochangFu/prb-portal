# R1-11 Seat Matrix Entry And Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A drive configuration file can hold the posts of the drive and the seat matrix of the
advertisement (design §8.5). The loader checks the format and the totals. `drive-config check`
shows the totals. The seat matrix is a part of the configuration text, so it follows the version
rules, the compare view and the 2-person publish of R1-10 and R1-29 with no new rule. The admin
console shows the seat matrix of a version as read-only tables.

**Architecture:** No new table, no migration, no new route, no new audit action. 5 parts:

- **`@prb/drives` (change).** 2 new optional root keys `posts` and `seatMatrix`. The new module
  `packages/drives/src/seat-matrix.ts` checks them and makes the totals. `DriveFacts` gets
  `posts: PostFacts[] | null` and `seatMatrix: SeatMatrixFacts | null`. `RunnerReport` gets the
  optional key `seatMatrix`. The compare view gets readable item names for the 3 new lists.
- **`@prb/drive-config` (change).** The new mapper `seatMatrixView` next to `labelsOf`, exported
  from `@prb/drive-config/publish`. New test support. The commands `check` and `record` do not
  change: they call the loader and the runner.
- **`apps/api`, admin group (small change).** The answer of
  `GET /admin/v1/drives/:driveCode/versions/:version` gets the key `seatMatrix`.
- **`apps/console` (change).** The new component `SeatMatrixTable` on the version page.
- **`README.md` (change).** The file format, the error codes and the report key.

**Tech Stack:** TypeScript (ES modules, NodeNext, relative imports with `.js`), Node.js 24, NestJS,
Next.js, Kysely, PostgreSQL 16, Redis 7, Vitest with V8 coverage, Testcontainers, supertest,
Playwright. No new outside dependency. `pnpm-lock.yaml` does not change.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.5, with §8.1, §8.3, §8.4, §14
and §16. Test cases: `docs/superpowers/plans/items/R1-11-seat-matrix.test-cases.md` (43 cases,
TC-R1-11-01 to TC-R1-11-43). The row of a test case in that file is the source of each test: its
Given, When and Then. This plan gives the task, the file, the test name and the assertions that the
plan fixes.

**Branch:** The work is on the existing branch `claude/sweet-fermi-ql2g02` (session rule). Do not
make a branch `item/R1-11-seat-matrix`. Do not push to `main`.

**Roadmap:** Only the row R1-11 of `ROADMAP.md` changes: to `review`, with the link to this plan,
in the last step of Task 7.

---

## Status of the rules

Design §8.5 gives the content of the seat matrix and the sentence "The system checks the totals".
The format, the error codes, the limits and the answers to the questions Q1 to Q4 of the test-case
file are **lead decisions of 2026-12-14**. The owner did not approve them yet. They go to the owner
as open questions in the pull request. This plan is made to these decisions:

| Question | Lead decision for this plan                                                                                                                                                                                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1       | **Owner answer (b), 2026-12-14.** The loader checks each horizontal kind alone (`horizontal_above_vertical`) and the sum of the kinds of a cell (`horizontal_sum_above_vertical`).                                                                                                                             |
| Q2       | **Owner answer (b), 2026-12-14.** All or none for each post: when 1 or more cells of a `seatMatrix.posts` entry have `byGender`, each other cell without it gets `gender_split_partial`. In the report and in the view, the `byGender` of a post is the sum of the 6 splits, or `null` when the post has none. |
| Q3       | A code matches only exactly. `si` and `SI` are 2 codes.                                                                                                                                                                                                                                                        |
| Q4       | Yes. The API gives the full matrix (for each category: the seats, each horizontal kind, the gender split) and the totals. The console shows, for each post, 1 table with 1 row for each vertical category and a total row.                                                                                     |

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). This item adds no SQL text.
- Rules are data, not code. A rule contains no SQL text and no procedure name (spec §8.2). A post
  code and a kind code are data only: they are keys and texts. No code path runs them, and they
  never go into an SQL text.
- No dynamic SQL from user input. All queries use parameters (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16). This item adds no
  route. The changed route keeps its guard (`config.read`).
- Every data change writes to the audit log (spec §14). It is a hard requirement. This item adds no
  data change (see "Audit and permission gates").
- Error responses show no technical detail (spec §16). A loader error has only `path`, `code` and
  `params`, and never the value of the file.
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Test data is synthetic. The seat numbers of the fixtures are made up. No connection to a legacy
  database.
- Library choices: Vitest for tests, Testcontainers for integration tests, Playwright for browser
  tests.
- Repository text follows the repository style. ESLint `strictTypeChecked`: no `any`, no
  `eslint-disable`.

Limits of this item (lead decision):

- **Do not change:** a file in `drives/`, `apps/portal`, the tokens of `packages/ui`,
  `.github/workflows/ci.yml`, a migration file, `packages/config`.
- `@prb/drives` runs in the browser too (`packages/drives/browser`). `seat-matrix.ts` uses no
  Node.js API.
- The committed files `drives/*/v1.report.json` must not change. A report has the key `seatMatrix`
  only when the configuration has a `seatMatrix`.

## Review Focus

No line of the build plan Review Focus names R1-11. So this plan copies no Review Focus line as an
owned test step. Line 4 touches this item, because the posts and the horizontal kinds have Bengali
names:

- **Line 4. "Names in Bengali, and names in English with different spellings or spaces. Expected:
  ... forms and PDFs show Bengali text correctly."** Test steps: Task 1 (TC-R1-11-08, TC-R1-11-11,
  TC-R1-11-15, TC-R1-11-21, TC-R1-11-22: NFC, the length in code points, exact keys), Task 4
  (TC-R1-11-32: the same code points after the record), Task 5 (TC-R1-11-36: UTF-8 in the answer),
  Task 6 (TC-R1-11-41, TC-R1-11-43: `lang="bn"`). This item has no name match.

## Audit and permission gates

- **Audit (design §14, delivery §3).** This item adds no data change: no table, no column, no
  write route, no audit action. Only `drive-config record` (R1-10) writes the configuration text,
  and it writes 1 `audit_event` `drive_config.recorded` for each version. The tests that show it:
  TC-R1-11-32 (a record with a seat matrix writes the same audit rows as each other record),
  TC-R1-11-33, TC-R1-11-34, TC-R1-11-35 (a repeated or refused record writes no audit row; 2
  records at the same time write 1), TC-R1-11-36 (the read writes 1 `audit_event`
  `drive_config.version_read`, 0 `audit_change`, and no seat number), TC-R1-11-40 (each publish
  step writes its R1-29 audit row).
- **Permission (design §16).** The test for a caller without the permission is TC-R1-11-38 (API:
  no cookie `401`, `PU1` `403`, no seat data in the body, no audit row) and TC-R1-11-43 (console:
  `PU1` sees "You do not have access to this page").

## The format (lead decision; the README gets this text in Task 7)

```jsonc
{
  // ... the root keys of R1-10 ...
  "posts": [
    // optional; 1 to 50 entries
    { "code": "si", "names": { "en": "Sub-Inspector", "bn": "সাব-ইন্সপেক্টর" }, "total": 100 },
  ],
  "seatMatrix": {
    // optional; needs "posts"
    "horizontalKinds": [
      // required; 0 to 20 entries
      { "code": "exsm", "names": { "en": "Ex-servicemen", "bn": "প্রাক্তন সৈনিক" } },
    ],
    "posts": [
      // required; 1 to 50 entries; 1 entry for each root post
      {
        "post": "si",
        "vertical": {
          // all 6 keys required: UR, SC, ST, OBC-A, OBC-B, EWS
          "UR": { "seats": 40, "horizontal": { "exsm": 2 }, "byGender": { "M": 30, "F": 10 } },
          // "horizontal" and "byGender" are optional. "byGender" keys: M, F, T (each optional).
        },
      },
    ],
  },
}
```

Exact values:

| Value                              | Rule                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Code of a post and of a kind       | `^[A-Za-z0-9_]{1,32}$`, unique in its list, exact match                                                       |
| `names.en`, `names.bn`             | The rules of the root `names`: 1 to 200 code points, no white space at the start or the end, NFC, only 2 keys |
| Each integer (`total`, `seats`, …) | An integer from 0 to 1000000                                                                                  |
| `posts`, `seatMatrix.posts`        | A list of 1 to 50 entries                                                                                     |
| `horizontalKinds`                  | A list of 0 to 20 entries                                                                                     |
| Vertical categories                | `UR`, `SC`, `ST`, `OBC-A`, `OBC-B`, `EWS` (this order in each output)                                         |
| Gender keys                        | `M`, `F`, `T` (this order in each output)                                                                     |

Error codes and paths (`<p>` = `posts[i]`, `<e>` = `seatMatrix.posts[j]`, `<c>` =
`<e>.vertical.<category>`):

| Code                            | Path                                   | `params`               | When                                                                                            |
| ------------------------------- | -------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| `missing`                       | `posts`                                | `{}`                   | The file has `seatMatrix` and no `posts`                                                        |
| `missing`                       | the path of the key                    | `{}`                   | A required key is not there                                                                     |
| `invalid_value`                 | the path of the value                  | `{}`                   | A wrong type, a number out of range, a bad code, a list with a wrong count                      |
| `unknown_key`                   | the path of the key                    | `{}`                   | A key that the format does not know                                                             |
| `missing_label`, `too_long`     | `….names.en`, `….names.bn`             | `{}`, `{ max: 200 }`   | As the root `names`                                                                             |
| `not_nfc`                       | the path of the text                   | `{}`                   | A text that is not NFC (the check of R1-10 on the full file)                                    |
| `duplicate_code`                | `<p>.code`, `…horizontalKinds[k].code` | `{}`                   | The later entry of 2 entries with the same code                                                 |
| `seat_post_unknown`             | `<e>.post`                             | `{}`                   | `post` is a text that is not the code of a root post                                            |
| `seat_post_duplicate`           | `<e>.post`                             | `{}`                   | An earlier entry of `seatMatrix.posts` has the same post                                        |
| `seat_post_missing`             | `seatMatrix.posts`                     | `{ post }`             | A root post has no entry in `seatMatrix.posts` (1 error for each post)                          |
| `seat_total_mismatch`           | `<e>.vertical`                         | `{ expected, actual }` | The sum of the 6 `seats` is not the `total` of the post                                         |
| `horizontal_above_vertical`     | `<c>.horizontal.<kind>`                | `{ max }`              | The number of a kind is above the `seats` of its cell                                           |
| `horizontal_sum_above_vertical` | `<c>`                                  | `{ max }`              | The sum of the numbers of the kinds of a cell is above its `seats` (owner answer Q1 (b))        |
| `unknown_horizontal_kind`       | `<c>.horizontal.<key>`                 | `{}`                   | A key of `horizontal` is not the code of a kind                                                 |
| `gender_split_mismatch`         | `<c>.byGender`                         | `{ expected, actual }` | The sum of `M`, `F`, `T` (a missing key is 0) is not the `seats` of the cell                    |
| `gender_split_partial`          | `<c>`                                  | `{}`                   | 1 or more other cells of the entry have `byGender` and this cell has none (owner answer Q2 (b)) |

When a check runs (the same idea as `rules.version` in `loader.ts`):

1. The reference checks (`seat_post_unknown`, `seat_post_duplicate`, `seat_post_missing`) run only
   when root `posts` is a list of 1 to 50 entries. The known codes are the valid codes of its
   entries (the first entry of each code), also when the `names` or the `total` of an entry has an
   error. `seat_post_missing` runs only when `seatMatrix.posts` is a list of 1 to 50 entries.
2. The sum check of an entry runs only when: its post is known, the entry is the first entry of
   that post, the `total` of the post has no error, and each of the 6 cells has a valid `seats`.
3. The kind check (`unknown_horizontal_kind`) runs only when `horizontalKinds` is a list of 0 to 20
   entries. The known kinds are the valid codes of its entries (the first entry of each code). For
   an unknown key, the loader gives only `unknown_horizontal_kind` and does not check the value.
4. The value of a known kind (or of each key, when rule 3 does not run) must be an integer from 0
   to 1000000 (`invalid_value`). `horizontal_above_vertical` runs only when the value and the
   `seats` of the cell have no error.
5. `gender_split_mismatch` runs only when `byGender` is an object, the `seats` of the cell has no
   error, and each of the present keys `M`, `F`, `T` has a valid value. An unknown key gives
   `unknown_key` and is not in the sum.
6. `horizontal_sum_above_vertical` (owner answer Q1 (b)) runs only when the `seats` of the cell
   has no error and each counted number has no error (`invalid_value`). The counted numbers are the
   numbers of rule 4: of a known kind, or of each key when rule 3 does not run; an unknown kind is
   not counted. A kind not written in the cell is 0. The check does not depend on
   `horizontal_above_vertical`: a kind above the `seats` also makes the sum above, so the cell gets
   the 2 errors. `params.max` is the `seats` of the cell.
7. `gender_split_partial` (owner answer Q2 (b)) runs for each entry of `seatMatrix.posts` whose
   `vertical` is an object. A cell has a split when it has the key `byGender` (also with a value
   that is not valid, which gets `invalid_value`). When 1 or more cells (objects) have a split,
   each other cell that is an object gets the error at its path. A missing cell gets only
   `missing`; a cell that is not an object gets only `invalid_value`. The check does not depend on
   the post (`seat_post_unknown`, `seat_post_duplicate`) or on the `seats` of the cells.
8. A key from the file goes into a path with `keyPath` of `errors.ts` (a key of more than 64 units
   gives the path of the parent).

## Types and signatures (all tasks use them)

`packages/drives/src/types.ts` (new exports; `DriveFacts` and `RunnerReport` change):

```ts
export type VerticalCategory = 'UR' | 'SC' | 'ST' | 'OBC-A' | 'OBC-B' | 'EWS';

/** 1 post of a drive. */
export interface PostFacts {
  code: string;
  names: { en: string; bn: string };
  total: number;
}

export interface HorizontalKindFacts {
  code: string;
  names: { en: string; bn: string };
}

export interface GenderSplit {
  M: number;
  F: number;
  T: number;
}

/**
 * 1 cell. `horizontal` has 1 own key for each kind of `horizontalKinds`, in that order (0 when the
 * file does not write the kind). `byGender` is `null` when the file has none; a missing key is 0.
 */
export interface SeatCellFacts {
  seats: number;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

export interface SeatPostFacts {
  post: string;
  vertical: Record<VerticalCategory, SeatCellFacts>;
}

/** `posts` is in the order of the file. */
export interface SeatMatrixFacts {
  horizontalKinds: HorizontalKindFacts[];
  posts: SeatPostFacts[];
}

export interface SeatMatrixPostReport {
  post: string;
  total: number;
  vertical: Record<VerticalCategory, number>;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

export interface SeatMatrixReport {
  posts: SeatMatrixPostReport[];
  totals: {
    total: number;
    vertical: Record<VerticalCategory, number>;
    horizontal: Record<string, number>;
  };
}

// DriveFacts: 2 new keys after `uploads`.
//   posts: PostFacts[] | null;            // null: the file has no `posts`
//   seatMatrix: SeatMatrixFacts | null;   // null: the file has no `seatMatrix`
// RunnerReport: 1 new optional key after `errors`.
//   seatMatrix?: SeatMatrixReport;
```

`packages/drives/src/seat-matrix.ts` (new):

```ts
export const VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'] as const;
export const GENDER_KEYS = ['M', 'F', 'T'] as const;
export const SEAT_CODE_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

/** Checks the root keys `posts` and `seatMatrix`. Each value is `null` when the file has no key or the key has an error. */
export function checkSeats(
  root: JsonObject,
  errors: ErrorList,
): { posts: PostFacts[] | null; seatMatrix: SeatMatrixFacts | null };

/** The totals of a checked seat matrix. The posts come in the order of `posts`. */
export function seatMatrixTotals(
  posts: readonly PostFacts[],
  matrix: SeatMatrixFacts,
): SeatMatrixReport;
```

`packages/drives/src/facts.ts`: the 2 name functions get a path, and `checkNames` is exported:

```ts
function checkName(names: JsonObject, key: string, path: string, errors: ErrorList): string | null;
/** `parent` is the path of the node that holds the key `names` ('' for the root). */
export function checkNames(
  node: JsonObject,
  parent: string,
  errors: ErrorList,
): { en: string; bn: string } | null;
```

`packages/drives/src/limits.ts`: `DRIVE_LIMITS` gets `posts: 50`, `horizontalKinds: 20`,
`seatCount: 1_000_000`.

`packages/drive-config/src/publish/seat-matrix-view.ts` (new):

```ts
import type {
  DriveFacts,
  GenderSplit,
  SeatMatrixPostReport,
  SeatMatrixReport,
  VerticalCategory,
} from '@prb/drives';
import type { LabelText } from './labels.js';

export interface SeatMatrixCellView {
  seats: number;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

/** The report entry of a post, with its names and its 6 cells (lead answer Q4). */
export interface SeatMatrixPostView extends SeatMatrixPostReport {
  names: LabelText;
  cells: Record<VerticalCategory, SeatMatrixCellView>;
}

export interface SeatMatrixView {
  horizontalKinds: { code: string; names: LabelText }[];
  posts: SeatMatrixPostView[];
  totals: SeatMatrixReport['totals'];
}

/** The seat matrix of a loaded configuration as new objects, or `null` when it has none. */
export function seatMatrixView(config: { facts: DriveFacts }): SeatMatrixView | null;
```

The parameter is `{ facts: DriveFacts }`, so a `LoadedDriveConfig` (`readVersionConfig`) and the
result of `readConfigVersion` (`@prb/drive-config/read`) both fit.

**Own keys only.** A code such as `__proto__`, `constructor` or `total` is a valid code. Make each
object whose keys come from the file with `Object.fromEntries` (never `object[key] = value`), and
read it with `Object.hasOwn`.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | `packages/drives/src/errors.ts` does not change: a code is a text, and the file has no list of codes. `seat-matrix.ts` imports `facts.ts`, and `facts.ts` imports `seat-matrix.ts`, as `uploads.ts` does (function declarations only at the top level, so the cycle is safe).                                                                                                       |
| P2  | The cell facts are normalised (see `SeatCellFacts`). So the runner, the view and the console need no rule for a missing key.                                                                                                                                                                                                                                                        |
| P3  | The report key `seatMatrix` is only in a report with the status `passed` or `failed`. A report `invalid_config` or `invalid_file` (`emptyReport`) has no key.                                                                                                                                                                                                                       |
| P4  | The totals have 1 source: `seatMatrixTotals` of `@prb/drives`. `runDrive` and `seatMatrixView` call it. The mapper is in `@prb/drive-config/publish` (lead decision), not in `@prb/drives`.                                                                                                                                                                                         |
| P5  | Compare view: the item of a change below `seatMatrix.posts[j]` is `seat post <post>`, below `posts[i]` it is `post <code>`, below `seatMatrix.horizontalKinds[k]` it is `horizontal kind <code>`. The section stays `other`. `NAMED_LISTS` gets a 3rd value: the key that holds the name (`id` for the 5 lists of R1-29).                                                           |
| P6  | The fixture of `@prb/drives` is in `packages/drives/test/support/seat-matrix.ts`. `@prb/drives` cannot import `@prb/drive-config`, so `packages/drive-config/src/test-support/seat-matrix.ts` has a second copy of the `SM1` values for the tests of `@prb/drive-config`, `apps/api` and the console e2e.                                                                           |
| P7  | Each run of `runDrive` on a copy of `kp_si_2023` uses the committed `drives/open-points.json`: 12 candidates of the committed `kp_si_2023` candidate file name an open point, so a run with no list gives `invalid_file`.                                                                                                                                                           |
| P8  | In the tests of `packages/drive-config`, "G1" is `world.stateC()` and then a record of the committed `kp_si_2023` `v1` (this world has no staff account and no publish state; `record` does not read the publish state). The actor is `staff-0001` (the pattern of `--actor`), the reason is `R1-11 seat matrix`. The publish states of `G1` and `H` are in the API tests (Task 5). |
| P9  | In the API tests, `H` is `w.g1()` and then `w.recordEdited('kp_si_2023', 2, seatMatrixEdit)`. The record of the world uses its own actor and reason (`staff-0001`, `R1-29 test seed`).                                                                                                                                                                                              |
| P10 | The console component tests use `renderToStaticMarkup` and the helpers of `apps/console/test/drive-tables.test.tsx` (the repository has no Testing Library test for these tables).                                                                                                                                                                                                  |
| P11 | A post cell of a console table shows `<names.en> (<span lang="bn"><names.bn></span>)`, as `itemOf` of `TestCandidateTable.tsx` does. The text of the cell is `Sub-Inspector (সাব-ইন্সপেক্টর)`.                                                                                                                                                                                        |
| P12 | The key of a kind column of a `DataTable` is `kind:<code>` (a code `post` or `total` must not replace another column). The rows are made with `Object.fromEntries`.                                                                                                                                                                                                                 |
| P13 | Each number of the console tables goes through `formatNumber` of `@prb/ui` (it gives the Indian grouping: `10,00,000`).                                                                                                                                                                                                                                                             |

## Test case → task

| Task                        | Test cases                                                     |
| --------------------------- | -------------------------------------------------------------- |
| 1 Loader: format and checks | 01, 03 to 22, 23 (loader), 44, 45; parts `(load)` of 02 and 27 |
| 2 Report totals and `check` | 02, 24, 25, 26, 27, 28, 29; part `(command)` of 23             |
| 3 Compare view              | 30                                                             |
| 4 View mapper and record    | 31, 32, 33, 34, 35                                             |
| 5 API                       | 36, 37, 38, 39, 40                                             |
| 6 Console                   | 41, 42, 43                                                     |
| 7 Documents, gates, roadmap | none                                                           |

Each of the 45 test cases has 1 owner task (TC-R1-11-44 and TC-R1-11-45 come from the owner
answers of 2026-12-14). No test case goes to "Design conflicts".

## Task order

```
Task 1 → Task 2 ─┐
Task 1 → Task 3 ─┼→ Task 4 → Task 5 → Task 6 → Task 7
```

Tasks 2 and 3 can run at the same time after Task 1. They share only the export lines of
`packages/drives/src/index.ts` and the file `packages/drives/src/compare-view.ts` is only in
Task 3. The component part of Task 6 (Steps 1 to 4) can start after Task 4 (it uses only the type
`SeatMatrixView`). The e2e part of Task 6 needs Task 5.

## Commands

Node.js 24. Docker runs for Testcontainers. `TEST_POSTGRES_URL` and `TEST_REDIS_URL` are set on
this machine for the API tests (the tests of `packages/drive-config` start their own container:
their Vitest configuration sets `TEST_POSTGRES_URL` to empty).

- 1 test file: `pnpm --filter <package> exec vitest run <file>`.
- A package uses the `dist` of the packages below it. After a change of `packages/drives/src`, run
  `pnpm --filter @prb/drives build` before a test of `@prb/drive-config`, `@prb/api` or
  `@prb/console`. After a change of `packages/drive-config/src`, run
  `pnpm --filter @prb/drive-config build` before a test of `@prb/api` or `@prb/console`.
- All: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`.

## File structure

```
packages/drives/src/seat-matrix.ts                          new
packages/drives/src/types.ts, facts.ts, limits.ts           change
packages/drives/src/runner.ts, index.ts                     change
packages/drives/src/compare-view.ts                         change (Task 3)
packages/drives/test/support/seat-matrix.ts                 new (fixtures SM1, SP1, SMX)
packages/drives/test/seat-matrix-loader.unit.test.ts        new (Task 1)
packages/drives/test/seat-matrix-report.unit.test.ts        new (Task 2)
packages/drives/test/compare-view.unit.test.ts              change (Task 3)
packages/drive-config/src/publish/seat-matrix-view.ts       new
packages/drive-config/src/publish-entry.ts                  change (exports)
packages/drive-config/src/test-support/seat-matrix.ts       new
packages/drive-config/src/test-support/index.ts             change (exports)
packages/drive-config/test/support/record.ts                change (seatTree)
packages/drive-config/test/seat-matrix-check.unit.test.ts   new (Task 2)
packages/drive-config/test/seat-matrix-view.unit.test.ts    new (Task 4)
packages/drive-config/test/seat-matrix-record.test.ts       new (Task 4)
apps/api/src/drive-publish/drive-publish.dto.ts             change
apps/api/src/drive-publish/drive-publish.service.ts         change
apps/api/test/publish-world.ts                              change (putVersion)
apps/api/test/drive-publish-seat-matrix.test.ts             new
apps/console/lib/admin-api.server.ts                        change (types)
apps/console/lib/messages.ts                                change (texts)
apps/console/components/drives/SeatMatrixTable.tsx          new
apps/console/app/drives/[code]/versions/[version]/page.tsx  change
apps/console/test/seat-matrix-table.test.tsx                new
apps/console/test/drive-pages.test.tsx                      change (the literal VIEW gets seatMatrix: null)
apps/console/e2e/admin/services.ts                          change (EditName 'SM2')
apps/console/e2e/admin/seat-matrix.spec.ts                  new
README.md                                                   change
ROADMAP.md                                                  change (row R1-11 only)
```

---

### Task 1: Loader: format and checks (`@prb/drives`)

**Files:**

- Create: `packages/drives/src/seat-matrix.ts` (`checkSeats` and the constants only in this task)
- Create: `packages/drives/test/support/seat-matrix.ts`
- Create: `packages/drives/test/seat-matrix-loader.unit.test.ts`
- Modify: `packages/drives/src/types.ts`, `packages/drives/src/facts.ts`,
  `packages/drives/src/limits.ts`, `packages/drives/src/index.ts`

**Interfaces:**

- Consumes (they exist, do not change their behaviour): `ErrorList`, `childPath`, `keyPath` of
  `errors.ts`; `isObject`, `isIntegerIn`, `checkKeys`, `required`, `JsonObject` of `facts.ts`;
  `loadDriveConfig(bytes: Uint8Array, filePath: string): DriveConfigResult` and
  `loadDriveConfigText(text: string): DriveConfigResult` of `loader.ts`; `edited`, `committed`,
  `setAt`, `removeAt`, `getAt`, `FileCopy`, `JsonObject` of `test/support/edit.ts`; `drivePath`,
  `driveBytes` of `test/support/files.ts`.
- Produces: the types of "Types and signatures", `checkSeats`, `VERTICAL_CATEGORIES`,
  `GENDER_KEYS`, `SEAT_CODE_PATTERN`, the exported `checkNames(node, parent, errors)`.

- [ ] **Step 1: write the fixture file** `packages/drives/test/support/seat-matrix.ts`:

```ts
export const SEAT_DRIVE = 'kp_si_2023';
/** The paths of the 2 UR cells of SM1. */
export const SI = 'seatMatrix.posts[0].vertical';
export const LSI = 'seatMatrix.posts[1].vertical';
export function sm1Posts(): JsonObject[]; // si (total 100), lsi (total 20), names as the test-case file
export function sm1Kinds(): JsonObject[]; // exsm, cv, hg_nvf, msp, sports, others, in this order
export function sm1Matrix(): JsonObject; // { horizontalKinds, posts } with the cells of the test-case file
/** SM1 with a change, as version `version` (the path is drives/kp_si_2023/v<version>.json). */
export function sm1(change?: (config: JsonObject) => void, version?: number): FileCopy;
/** SP1: the committed file with only `posts`. */
export function sp1(change?: (config: JsonObject) => void): FileCopy;
/** K1 as version `version` (K2 for 2). */
export function k1(version?: number): FileCopy;
/** SMX of TC-R1-11-24 (50 posts, 20 kinds). */
export function smx(): FileCopy;
```

Use `edited(SEAT_DRIVE, change, drivePath(SEAT_DRIVE, 'v<n>.json'))`. For a version above 1, set
`version` and `rules.version` (`kp_si_2023.v<n>`) before the change. Write the Bengali text
`খেলোয়াড়` in NFC (য় is U+09AF U+09BC); add a test line
`expect(text.normalize('NFC')).toBe(text)` for each Bengali text of the fixture. `smx()`: in each
post the cell UR is `{ seats: 1000000, horizontal: { k01..k20: 1000000 }, byGender: { M: 1000000 } }`
and each of the other 5 cells is `{ seats: 0, byGender: {} }` (see "Changes to the test-case file" 1).

- [ ] **Step 2: write the failing tests** in `packages/drives/test/seat-matrix-loader.unit.test.ts`.
      The name of each test starts with the ID. Use `it.each` for the lettered cases. A helper
      `errorsOf(result)` gives `result.ok ? [] : result.errors`; each "exactly" below is
      `expect(errorsOf(result)).toStrictEqual([...])` (the list is sorted by path, then by code).

| Test name starts with  | Assertions that this plan fixes (the other values are in the row of the test-case file)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-01`          | `ok: true`. `facts.posts` equals `sm1Posts()`. `facts.seatMatrix.horizontalKinds` equals `sm1Kinds()`. `facts.seatMatrix.posts[0].vertical.UR` equals `{ seats: 40, horizontal: { exsm: 2, cv: 4, hg_nvf: 2, msp: 0, sports: 1, others: 0 }, byGender: null }`; `posts[1].vertical.UR` equals `{ seats: 8, horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 }, byGender: { M: 0, F: 8, T: 0 } }`. `Object.isFrozen` is true for `facts.posts`, `facts.seatMatrix`, a cell and its `horizontal`. `rules` deep-equals the `rules` of the load of `K1`. `contentHash` differs from `K1`. `loadDriveConfigText(result.canonicalText)` gives the same `facts` (`toStrictEqual`) and the same `contentHash`. |
| `TC-R1-11-02 (load)`   | `SP1`: `ok: true`; `facts.posts` has the 2 posts; `facts.seatMatrix` is `null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `TC-R1-11-03`          | Exactly `[{ path: 'posts', code: 'missing', params: {} }]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `TC-R1-11-04`          | (a), (b) `ok: true`. (c) to (g): exactly 1 error `invalid_value` at `posts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `TC-R1-11-05`          | (a), (b) `ok: true`. (c) to (i): exactly `[{ path: 'posts[0].code', code: 'invalid_value', params: {} }]`; `JSON.stringify(errors)` does not contain `DROP`. (j): exactly 1 error `missing` at `posts[0].code`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `TC-R1-11-06`          | (a): exactly 1 error `duplicate_code` at `posts[2].code`. (b): `ok: true`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `TC-R1-11-07`          | As the row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `TC-R1-11-08`          | As the row; for (a) `Array.from(facts.posts[0].names.bn).length` is 200; for (b) `params` is `{ max: 200 }`; for (g) exactly 1 error `not_nfc` at `posts[0].names.bn`. **Review Focus line 4.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `TC-R1-11-09`          | As the row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `TC-R1-11-10`          | (a), (c), (d), (e), (g), (h): exactly 1 error, as the row. (b): exactly 1 error `missing` at `seatMatrix.horizontalKinds`. (f): exactly `[{ path: 'seatMatrix.posts', code: 'seat_post_missing', params: { post: 'si' } }, { path: 'seatMatrix.posts[0]', code: 'invalid_value', params: {} }]`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `TC-R1-11-11`          | As the row. (c): exactly 1 error. **Review Focus line 4** (the Bengali names of (d), (g)). More: `TC-R1-11-11 (own key)`: a 7th kind with the code `__proto__` and `si` cell UR `horizontal.__proto__` `1` (write the JSON text by hand, because `JSON.stringify` of an object literal drops the key) gives `ok: true`, and `Object.hasOwn(cell.horizontal, '__proto__')` is true with the value 1.                                                                                                                                                                                                                                                                                                                         |
| `TC-R1-11-12`          | Exactly the 2 errors of the row, in the order of the row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `TC-R1-11-13`          | (a): exactly 1 error. (b): exactly 2 errors, `{ post: 'sergeant' }` first, then `{ post: 'asi' }` (the order of root `posts`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `TC-R1-11-14`          | Exactly 1 error `seat_post_duplicate` at `seatMatrix.posts[2].post`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `TC-R1-11-15`          | As the row, each case "exactly". (d): the path `seatMatrix.posts[0].vertical.OBC A`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `TC-R1-11-16` to `-22` | As the rows, each failing case "exactly". TC-R1-11-19 (e): the error at `…horizontal.cv` comes before the error at `…horizontal.exsm`. TC-R1-11-21 (d): exactly 9 errors in the sorted order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `TC-R1-11-23`          | Exactly the 4 errors of the row, in the order of the row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `TC-R1-11-27 (load)`   | Each of the 4 committed `v1.json` files loads `ok: true`; `facts.posts` and `facts.seatMatrix` are `null`; `contentHash` equals the `contentHash` of the committed `v1.report.json`; the parsed file has no own key `posts` or `seatMatrix`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

- [ ] **Step 3: run.** `pnpm --filter @prb/drives exec vitest run test/seat-matrix-loader.unit.test.ts`.
      Expected: fail. Each test that expects `ok: true` fails with the errors `unknown_key` at
      `posts` and at `seatMatrix`; each test that expects a seat error gets only `unknown_key`;
      TC-R1-11-27 (load) fails on `facts.posts` (`undefined`, not `null`).
- [ ] **Step 4: commit.** `test(red): TC-R1-11-01, TC-R1-11-03 to TC-R1-11-23, TC-R1-11-02 (load), TC-R1-11-27 (load)`.
- [ ] **Step 5: write the code.**
  - `types.ts`: the types of "Types and signatures"; `DriveFacts` gets `posts` and `seatMatrix`
    (not `RunnerReport` in this task).
  - `limits.ts`: `posts: 50`, `horizontalKinds: 20`, `seatCount: 1_000_000`.
  - `facts.ts`: `ROOT_KEYS` gets `'posts'` and `'seatMatrix'`. `checkName` and `checkNames` get
    the path (signatures above); the root call is `checkNames(root, '', errors)` and the error
    paths of the root `names` do not change. In `checkFacts`, after `checkUploads`:
    `const seats = checkSeats(root, errors);`. The `DriveFacts` literal gets
    `posts: seats.posts, seatMatrix: seats.seatMatrix`.
  - `seat-matrix.ts`: `checkSeats` with the rules of the section "The format" (the table of the
    codes and the 6 rules "When a check runs"). It returns `{ posts: null, seatMatrix: null }`
    parts for a key that has an error. Build each `horizontal` with `Object.fromEntries` over the
    known kinds, in the order of `horizontalKinds`. Build `vertical` in the order of
    `VERTICAL_CATEGORIES`.
  - `index.ts`: export the new types, `VERTICAL_CATEGORIES` and `GENDER_KEYS`.
- [ ] **Step 6: run.** `pnpm --filter @prb/drives test` and `pnpm typecheck`. Expected: pass; each
      test of R1-10 and R1-29 passes with no change; the line coverage of `@prb/drives` is 95 %
      or more; `pnpm typecheck` passes for the full repository (the only `DriveFacts` literal is
      in `facts.ts`).
- [ ] **Step 7: commit.** `feat(drives): posts and seat matrix in the drive file, with checks (R1-11)`.

---

### Task 2: Report totals and `drive-config check`

**Files:**

- Modify: `packages/drives/src/seat-matrix.ts` (`seatMatrixTotals`), `packages/drives/src/types.ts`
  (`RunnerReport.seatMatrix?`), `packages/drives/src/runner.ts`, `packages/drives/src/index.ts`
- Create: `packages/drives/test/seat-matrix-report.unit.test.ts`
- Create: `packages/drive-config/test/seat-matrix-check.unit.test.ts`
- Modify: `packages/drive-config/src/test-support/seat-matrix.ts` (create it here: Task 4 adds to
  it), `packages/drive-config/src/test-support/index.ts`

**Interfaces:**

- Consumes: `runDrive(files: DriveFiles): RunnerReport`, `reportText(report: RunnerReport): string`,
  `rootBytes('open-points.json')` and `driveBytes(code, 'v1.candidates.json')` of
  `test/support/files.ts`; `runDriveConfigCli(argv, env, io)` and `recordIo()` as
  `packages/drive-config/test/check.unit.test.ts` uses them.
- Produces: `seatMatrixTotals(posts, matrix): SeatMatrixReport`; in
  `@prb/drive-config/test-support`: `SEAT_DRIVE = 'kp_si_2023'`,
  `seatMatrixEdit(config: JsonObject): void` (adds `posts` and `seatMatrix` of `SM1`),
  `postsOnlyEdit(config: JsonObject): void` (adds only `posts`),
  `seatMatrixThirdEdit(config: JsonObject): void` (`seatMatrixEdit`, then `si` UR `seats` 39 and SC
  `seats` 23), `SM1_REPORT` (the object of TC-R1-11-25).

- [ ] **Step 1: write the failing tests.**

`packages/drives/test/seat-matrix-report.unit.test.ts` (each run uses the committed
`v1.candidates.json` of `kp_si_2023` and the committed `open-points.json`, decision P7):

| Test name starts with | Assertions                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-02`         | `SP1`: `status` `passed`; `Object.hasOwn(report, 'seatMatrix')` is false.                                                                                                                                                                                                                                                                                                             |
| `TC-R1-11-24`         | The bytes of `smx()` are less than 1,048,576. `ok: true`. `report.seatMatrix.posts` has 50 entries; each has `horizontal.k01` to `k20` = `1000000` and `byGender` `{ M: 1000000, F: 0, T: 0 }`. `totals.total`, `totals.vertical.UR`, `totals.horizontal.k01` are each `50000000` (`toBe`).                                                                                           |
| `TC-R1-11-25`         | `status` `passed`. `report.seatMatrix` `toStrictEqual` the object of the row. `JSON.stringify(report.seatMatrix)` equals `JSON.stringify(<the object of the row, written in the order of the row>)` (this pins the key order). The last key of the report is `seatMatrix`.                                                                                                            |
| `TC-R1-11-26`         | (a), (b) as the row. More, owner answer Q2 (b): `TC-R1-11-26 (partial)`: `SM1` with `byGender` removed from the `lsi` cell EWS gives the report `invalid_config` with exactly 1 error `gender_split_partial` at `seatMatrix.posts[1].vertical.EWS` and no key `seatMatrix`.                                                                                                           |
| `TC-R1-11-27`         | For each of the 4 committed drives: `reportText(runDrive(...))` is equal to the text of the committed `v1.report.json` (`toBe`); the report has no own key `seatMatrix`.                                                                                                                                                                                                              |
| `TC-R1-11-28`         | `SM1` with `si` UR `seats` 41: the report `toStrictEqual` `{ status: 'invalid_config', driveCode: null, version: null, contentHash: null, total: 0, passed: 0, failed: 0, results: [], mismatches: [], openPointResults: [], gaps: [], notConfigured: [], errors: [{ path: 'seatMatrix.posts[0].vertical', code: 'seat_total_mismatch', params: { expected: 100, actual: 101 } }] }`. |
| `TC-R1-11-29`         | The reports of `K1` and `SM1` are equal for each of the 12 keys of the row; `contentHash` differs; only the `SM1` report has `seatMatrix`.                                                                                                                                                                                                                                            |

`packages/drive-config/test/seat-matrix-check.unit.test.ts` (a temporary drives root with the
folder `kp_si_2023`: the edited `v1.json`, a copy of the committed `v1.candidates.json`, and a copy
of the committed `open-points.json`; remove the root after the tests):

| Test name starts with   | Assertions                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-25 (command)` | `check` of `SM1`: exit code 0; `stderr` is empty; `JSON.parse(stdout).seatMatrix` `toStrictEqual` `SM1_REPORT`.                                                                                                                                                                                                                                                                                                                                                            |
| `TC-R1-11-23 (command)` | `check` of the file with the 4 faults: exit code 2 (as each other loader error, TC-R1-10-26); `stderr` is empty; `report.status` is `invalid_config`; `report.errors.map((e) => [e.path, e.code])` equals the 4 pairs of the row in the order of the row. Then `record` of the same file with no `MIGRATION_DATABASE_URL` (`cli([...], null)`): exit code 1 and `stderr` is exactly the 4 lines `<path>: <code>`, in the same order (the loader runs before the settings). |
| `TC-R1-11-28 (command)` | `check` of `SM1` with `si` UR `seats` 41: exit code 2; `report.errors` has the 1 error; `stdout` has no key `seatMatrix`. `record` with no settings: exit code 1; `stderr` is exactly `['seatMatrix.posts[0].vertical: seat_total_mismatch']`. No output line matches `/\bat \S*[/\\]/` or contains `Error:` or `41`.                                                                                                                                                      |

- [ ] **Step 2: run.** `pnpm --filter @prb/drives exec vitest run test/seat-matrix-report.unit.test.ts`,
      then `pnpm --filter @prb/drives build` and
      `pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-check.unit.test.ts`.
      Expected: fail. TC-R1-11-24, -25, -26, -29 and TC-R1-11-25 (command) fail because
      `report.seatMatrix` is `undefined`. TC-R1-11-02, -27, -28 and the 2 other command tests can
      pass at once (they pin what must not change); say so in the commit text.
- [ ] **Step 3: commit.** `test(red): TC-R1-11-02, TC-R1-11-24 to TC-R1-11-29, TC-R1-11-23 (command)`.
- [ ] **Step 4: write the code.**
  - `types.ts`: `seatMatrix?: SeatMatrixReport;` as the last key of `RunnerReport`.
  - `seat-matrix.ts`: `seatMatrixTotals`. For each post of `posts` (root order): the entry of
    `matrix.posts` with that post; `vertical` = the `seats` of the 6 cells in the order of
    `VERTICAL_CATEGORIES`; `horizontal` = for each kind in the order of `horizontalKinds`, the sum
    over the 6 cells (`Object.fromEntries`); `byGender` = the sum of `M`, `F`, `T` over the 6 cells
    when each cell has `byGender`, else `null` (after the owner answer Q2 (b), the loader allows
    only all or none). The key order of a post entry is `post`, `total`,
    `vertical`, `horizontal`, `byGender`. `totals` = `{ total, vertical, horizontal }`, the sums
    over the posts.
  - `runner.ts`: in the last `return` of `runDrive`, after `errors: []`:
    `...(posts !== null && seatMatrix !== null ? { seatMatrix: seatMatrixTotals(posts, seatMatrix) } : {})`
    with `const { posts, seatMatrix } = config.facts;`. `emptyReport` does not change.
  - `index.ts`: export `seatMatrixTotals`.
  - `packages/drive-config/src/check-command.ts` and `record-command.ts` do not change.
- [ ] **Step 5: run.** `pnpm --filter @prb/drives test`, `pnpm --filter @prb/drives test:browser`
      (the report of the browser is equal to the committed report files),
      `pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-check.unit.test.ts test/check.unit.test.ts`.
      Expected: pass. `git status --short drives/` shows no change.
- [ ] **Step 6: commit.** `feat(drives): seat matrix totals in the runner report (R1-11)`.

---

### Task 3: Compare view (`@prb/drives`)

**Files:**

- Modify: `packages/drives/src/compare-view.ts`
- Modify: `packages/drives/test/compare-view.unit.test.ts`

**Interfaces:**

- Consumes: `describeConfigChanges(a: DriveConfigResult, b: DriveConfigResult): ConfigChangeView`
  (the signature does not change).

- [ ] **Step 1: write the failing test** `TC-R1-11-30 a change of the posts or of the seat matrix
shows in the section other` in `compare-view.unit.test.ts`. `K2` = `k1(2)`, `SM2` = `sm1(undefined, 2)`,
      `SM3` = `sm1(<si UR seats 39, SC seats 23>, 3)`, each loaded with `loadDriveConfig`.
  - `describeConfigChanges(K2, SM2)`: `ok: true`, `identical: false`; `sections.other`
    `toStrictEqual` `[{ path: 'posts', item: 'posts', change: 'added', new: sm1Posts() }, { path: 'seatMatrix', item: 'seatMatrix', change: 'added', new: sm1Matrix() }]`;
    `dates`, `eligibility`, `form`, `fees` are `[]`.
  - `describeConfigChanges(SM2, SM3)`: `sections.other` `toStrictEqual`
    `[{ path: 'seatMatrix.posts[0].vertical.SC.seats', item: 'seat post si', change: 'changed', old: 22, new: 23 }, { path: 'seatMatrix.posts[0].vertical.UR.seats', item: 'seat post si', change: 'changed', old: 40, new: 39 }]`;
    the other 4 sections are `[]`.
  - More (decision P5): `SM2` against `SM2` with `posts[1].total` 21 and the `lsi` cell UR `seats`
    9 and `byGender.F` 9 gives a change at `posts[1].total` with the item `post lsi`; `SM2` against
    `SM2` with `horizontalKinds[1].names.en` `Civic volunteers` gives the item
    `horizontal kind cv`.
  - No result has a change with the path `version` or `rules.version`.
- [ ] **Step 2: run.** `pnpm --filter @prb/drives exec vitest run test/compare-view.unit.test.ts`.
      Expected: fail on the item (`seatMatrix.posts 0`, `posts 1`, `seatMatrix.horizontalKinds 1`
      in place of the readable names). The part (K2, SM2) passes at once.
- [ ] **Step 3: commit.** `test(red): TC-R1-11-30`.
- [ ] **Step 4: write the code.** In `compare-view.ts`, `NAMED_LISTS` becomes
      `readonly (readonly [list: string, word: string, key: string])[]`: the 5 entries of R1-29
      with the key `'id'`, and `['posts', 'post', 'code']`,
      `['seatMatrix.posts', 'seat post', 'post']`,
      `['seatMatrix.horizontalKinds', 'horizontal kind', 'code']`. `idOf` gets the key as a 4th
      parameter and reads it with `Object.hasOwn`. `sectionOf` does not change.
- [ ] **Step 5: run.** `pnpm --filter @prb/drives test`. Expected: pass, also each TC-R1-29 test of
      the file.
- [ ] **Step 6: commit.** `feat(drives): readable item names for the seat matrix in the compare view (R1-11)`.

---

### Task 4: View mapper and record (`@prb/drive-config`)

**Files:**

- Create: `packages/drive-config/src/publish/seat-matrix-view.ts`
- Modify: `packages/drive-config/src/publish-entry.ts` (export `seatMatrixView` and the types
  `SeatMatrixView`, `SeatMatrixPostView`, `SeatMatrixCellView`)
- Modify: `packages/drive-config/src/test-support/seat-matrix.ts` (add `SM1_VIEW`),
  `packages/drive-config/src/test-support/index.ts`
- Modify: `packages/drive-config/test/support/record.ts` (add `seatTree`)
- Create: `packages/drive-config/test/seat-matrix-view.unit.test.ts`
- Create: `packages/drive-config/test/seat-matrix-record.test.ts`

**Interfaces:**

- Consumes: `seatMatrixTotals` of `@prb/drives`;
  `editedVersionFiles(input: { root: string; driveCode: string; version: number; edit: (config: JsonObject) => void }): DriveFileSet`
  of `src/test-support/versions.ts`;
  `readConfigVersion(db: QueryExecutorProvider, driveCode: string, version: number): Promise<ReadVersionResult>`
  of `src/read.ts`; `cli(argv: readonly string[], url: string | null): Promise<RecordRun>`,
  `expectSafeOutput`, `removeTrees` of `test/support/record.ts`;
  `runProcess(args, env): Promise<ProcessResult>` of `test/support/cli.ts`; `startConfigWorld()`,
  `withClient`, `ConfigWorld.counts()` of `test/support/world.ts`; `REPO_DRIVES_ROOT`,
  `configPath(root, code, version)` of `test/support/trees.ts`.
- Produces: `seatMatrixView(config: { facts: DriveFacts }): SeatMatrixView | null`;
  `SM1_VIEW: SeatMatrixView` in `@prb/drive-config/test-support`;
  `seatTree(versions: readonly { version: number; edit: (config: JsonObject) => void }[]): Promise<string>`
  in `test/support/record.ts`.

`SM1_VIEW` is `SM1_REPORT` with these added keys: `horizontalKinds` (the 6 `{ code, names }` of
`SM1` in file order, as the first key); in each post entry `names` and `cells`. `cells` of `si`:
`UR { seats: 40, horizontal: { exsm: 2, cv: 4, hg_nvf: 2, msp: 0, sports: 1, others: 0 }, byGender: null }`,
`SC { 22, { exsm: 1, cv: 2, others 0 … }, null }`, `ST { 6, all 0, null }`,
`OBC-A { 10, { msp: 1, others 0 … }, null }`, `OBC-B { 7, all 0, null }`,
`EWS { 15, { others: 1, the other kinds 0 }, null }`. `cells` of `lsi`: `UR { 8, { cv: 1, the
other kinds 0 }, { M: 0, F: 8, T: 0 } }`, `SC { 4, all 0, { M: 0, F: 4, T: 0 } }`, `ST { 1, … F: 1 }`,
`OBC-A { 2, … F: 2 }`, `OBC-B { 2, … F: 2 }`, `EWS { 3, … F: 3 }`. Each `horizontal` has all 6
kinds.

`seatTree(versions)`: a new temporary drives root (registered for `removeTrees`). It copies
`kp_si_2023/v1.json`, `kp_si_2023/v1.candidates.json` and `open-points.json` from
`REPO_DRIVES_ROOT`. For each entry it writes `v<n>.json` and `v<n>.candidates.json` from the
`config` and `candidates` bytes of
`editedVersionFiles({ root: REPO_DRIVES_ROOT, driveCode: 'kp_si_2023', version, edit })`. An entry
whose edited file does not load cannot use `editedVersionFiles` (it throws): for TC-R1-11-34 write
`v2.json` from the `SM2` config bytes with `si` UR `seats` 41 set after the parse, and the
candidate bytes of `SM2`.

- [ ] **Step 1: write the failing tests.**

`seat-matrix-view.unit.test.ts`:

| Test name starts with | Assertions                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TC-R1-11-31`         | `seatMatrixView` of the load of `SM1` `toStrictEqual` `SM1_VIEW`. Without `names`, `cells` and `horizontalKinds`, the view `toStrictEqual` `runDrive(SM1).seatMatrix`. `SP1`: `null`. `K1`: `null`. The result has no frozen object of the facts: `view.posts[0].names !== facts.posts[0].names`, and a change of the view does not throw. |

`seat-matrix-record.test.ts` (1 `startConfigWorld()` for the file; before each test
`world.stateC()` and a record of `kp_si_2023` version 1 from the tree with exit code 0, decision
P8; `ARGS(root, version)` = `['record', configPath(root, 'kp_si_2023', version), '--root', root, '--actor', 'staff-0001', '--reason', 'R1-11 seat matrix']`):

| Test name starts with | Assertions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-32`         | `stdout` is exactly `['drive kp_si_2023 version 2: recorded']`, exit code 0, `stderr` empty. 1 new version row; its `content_hash` equals the `contentHash` of `check` on the same file. `readConfigVersion(appDb, 'kp_si_2023', 2)` (a Kysely of `world.appUrl`, as `read.test.ts` opens it) is `ok: true`; its `facts.posts` and `facts.seatMatrix` `toStrictEqual` those of `loadDriveConfig` of the file; `seatMatrixView(read)` `toStrictEqual` `SM1_VIEW`; `read.facts.posts[1].names.bn` is `লেডি সাব-ইন্সপেক্টর` (`toBe`). **Audit:** the difference of `world.counts()` is `versionRows` +1, `recordEvents` +1, `auditEvents` +1, `versionChanges` +1, `driveDatabases` 0, `registryRows` 0. The new `audit_event` has `action` `drive_config.recorded`, `object_type` `drive_config`, `object_id` `kp_si_2023/2`. The difference of `auditChanges` is equal to the difference that a record of `K2` (the committed file as version 2, no seat matrix) gives after a new `stateC()` and version 1 in the same test: no other audit row. **Review Focus line 4.** |
| `TC-R1-11-33`         | (a) the same record again: `stdout` exactly `['drive kp_si_2023 version 2: already recorded']`, exit code 0; `world.counts()` is equal to the counts before. (b) a second tree with `seatMatrixThirdEdit` as version 2: `stderr` exactly `['drive kp_si_2023 version 2: version_conflict']`, exit code 1; the stored `content` of version 2 is equal to the text before; `world.counts()` does not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `TC-R1-11-34`         | `stderr` exactly `['seatMatrix.posts[0].vertical: seat_total_mismatch']`; exit code 1; no version row for version 2; `world.counts()` is equal to the counts before; `expectSafeOutput(run, [MIGRATOR_PASSWORD])`; no output line contains `41` or `Sub-Inspector`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TC-R1-11-35`         | 5 runs, each on a new state with version 1: 2 `runProcess(ARGS(root, 2), { MIGRATION_DATABASE_URL: world.migratorUrl })` in 1 `Promise.all`. Both exit codes are 0. The 2 sorted `stdout` line lists are `['drive kp_si_2023 version 2: already recorded']` and `['drive kp_si_2023 version 2: recorded']`. Exactly 1 version row for version 2 and exactly 1 `audit_event` `drive_config.recorded` with `object_id` `kp_si_2023/2`. Test time limit 600 s.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

- [ ] **Step 2: run.** `pnpm --filter @prb/drives build`, then
      `pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-view.unit.test.ts test/seat-matrix-record.test.ts`.
      Expected: TC-R1-11-31 fails (`seatMatrixView` is not exported). TC-R1-11-32 fails at
      `seatMatrixView`. TC-R1-11-33, -34, -35 can pass at once after Tasks 1 and 2 (`record` has
      no code change in this item: the tests pin that a seat matrix does not change its rules).
      To see them fail for the expected reason, run them 1 time with
      `git stash push packages/drives/src` and a build of `@prb/drives` (expected: `unknown_key`
      lines at `posts` and `seatMatrix`), then `git stash pop` and build again. Say so in the
      commit text.
- [ ] **Step 3: commit.** `test(red): TC-R1-11-31 to TC-R1-11-35`.
- [ ] **Step 4: write the code.** `seat-matrix-view.ts`: return `null` when `facts.posts` or
      `facts.seatMatrix` is `null`. Else call `seatMatrixTotals(facts.posts, facts.seatMatrix)`
      and add, for each post entry, `names` (a new `{ en, bn }` from the root post) and `cells`
      (for each category in the order of `VERTICAL_CATEGORIES`: `seats`, a new `horizontal` made
      with `Object.fromEntries`, a new `byGender` or `null`). `horizontalKinds` = new
      `{ code, names: { en, bn } }` objects. The key order of the view is `horizontalKinds`,
      `posts`, `totals`. Export from `publish-entry.ts`.
- [ ] **Step 5: run.** `pnpm --filter @prb/drive-config test`. Expected: pass; coverage 80 % or more.
- [ ] **Step 6: commit.** `feat(drive-config): seat matrix view of a configuration version (R1-11)`.

---

### Task 5: API (`apps/api`, admin group)

**Files:**

- Modify: `apps/api/src/drive-publish/drive-publish.dto.ts`,
  `apps/api/src/drive-publish/drive-publish.service.ts`
- Modify: `apps/api/test/publish-world.ts` (add `putVersion`)
- Create: `apps/api/test/drive-publish-seat-matrix.test.ts`
- Modify: an R1-29 test that pins the full key list of the version answer, if one exists (search
  `apps/api/test/drive-publish-*.test.ts` for a `toStrictEqual` on the body or on
  `Object.keys(res.body)` of `versionOf(...)`): add only the key `seatMatrix`.

**Interfaces:**

- Consumes: `seatMatrixView` and the type `SeatMatrixView` of `@prb/drive-config/publish`;
  `readVersionConfig(db, driveCode, version): Promise<Outcome<{ config: LoadedDriveConfig; contentHash: string }>>`
  (the service calls it already); `usePublishWorld()`, `versionOf`, `compareOf`,
  `PublishWorld.g1()`, `recordEdited(code, version, edit)`, `send`, `cookie`, `prepareAs`,
  `approveAs`, `hashOf`, `snapshot`, `nothingChanged`, `auditCounts`, `auditEvents` of
  `apps/api/test/publish-world.ts`; `expectError`, `expectActor`, `IPA` of `staff-world.ts`;
  `seatMatrixEdit`, `postsOnlyEdit`, `SM1_VIEW` of `@prb/drive-config/test-support`.
- Produces: `VersionBody.seatMatrix: SeatMatrixView | null`;
  `PublishWorld.putVersion(code: string, version: number, config: JsonObject): Promise<void>`.

`putVersion`: the canonical text of the object (`canonicalText` of `@prb/drives`), its hash
(`sha256Hex(encodeUtf8(text))`), and 1 `insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)`
in `base.pg.guardOff(CENTRAL, …)`, as the world does for its test drives. `rules_version` is
`<code>.v<version>`. The reset of the world removes the row (each version above 1 of a drive other
than `kp_cons_2024`). The object is not loaded: the test gives a text that the loader refuses.

- [ ] **Step 1: write the failing tests** in `drive-publish-seat-matrix.test.ts`
      (`const world = usePublishWorld()`; `h(w)` = `await w.g1(); await w.recordEdited('kp_si_2023', 2, seatMatrixEdit);`).

| Test name starts with | Assertions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-36`         | `H`, `SA1`. First `GET` version 1, then version 2. Version 2: `200`; `cache-control` is `no-store`; `Object.keys(body).sort()` equals the sorted keys of the version 1 body (each key of the R1-29 answer and `seatMatrix`); `body.seatMatrix` `toStrictEqual` `SM1_VIEW`; `res.text` contains `সাব-ইন্সপেক্টর` (UTF-8, not `\u09`). **Audit:** from before the second `GET`: `event` +1, `change` +0. The last `drive_config.version_read` event has `object_type` `drive_config`, `object_id` `kp_si_2023/2`; `expectActor(event, SA1, IPA, res)`; `Object.keys(event)` equals the keys of the event of version 1; `JSON.stringify(event)` does not contain `seats`, `seatMatrix` or `Sub-Inspector`. **Review Focus line 4.**                                                      |
| `TC-R1-11-37`         | `H`, then `w.recordEdited('kp_si_2023', 3, postsOnlyEdit)`. `GET` `kp_si_2023` 1, `kp_si_2023` 3, `kp_cons_2024` 1: each `200`; `Object.hasOwn(body, 'seatMatrix')` is true and the value is `null`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `TC-R1-11-38`         | `H`. Log in `PU1` and `PA1` first. (a) no cookie: `expectError(res, 401, 'unauthorized')`. (b) `PU1`: `expectError(res, 403, 'forbidden')`. For (a) and (b): `res.text` does not contain `seatMatrix`, `Sub-Inspector` or `সাব`; `w.auditCounts()` is equal to the counts before. (c) `PA1`: `200`, `body.seatMatrix` `toStrictEqual` `SM1_VIEW`, `event` +1 (`drive_config.version_read`). **This is the test for a caller without the permission (design §16).**                                                                                                                                                                                                                                                                                                                  |
| `TC-R1-11-39`         | `H`, then `w.putVersion('kp_si_2023', 4, <the committed v1 object with version 4, rules.version kp_si_2023.v4, seatMatrixEdit, and si UR seats 41>)`. `SA1` `GET` version 4: `200`; `labels` `toStrictEqual` `{ fields: {}, documents: {} }`; `seatMatrix` is `null`; `res.text` does not contain `seat_total_mismatch`, `select `, `Error` or `   at`; `event` +1 (`drive_config.version_read`, `kp_si_2023/4`).                                                                                                                                                                                                                                                                                                                                                                   |
| `TC-R1-11-40`         | `H`. `SA1` `POST …/versions/2/prepare`: `200`, `state` `prepared`. Take `w.snapshot()`. `SA1` `POST …/approve` with the hash of version 2: `expectError(res, 403, 'approver_is_preparer')`; `w.nothingChanged(before)`. `SA2` approve with `w.hashOf('kp_si_2023', 2)`: `200`, `state` `approved`. `SA1` `POST …/publish`: `200`, `state` `awaiting_recheck`. The counts of the events `drive_config.prepared`, `drive_config.approved`, `drive_config.published` with `object_id` `kp_si_2023/2` are each 1. `SA1` `GET` `compareOf('kp_si_2023', 'from=1&to=2')`: `200`; `sections.other` has exactly the 2 entries with `path` and `item` `posts` and `seatMatrix`, each `change` `added`; `dates`, `eligibility`, `form`, `fees` are `[]`; 1 new event `drive_config.compared`. |

- [ ] **Step 2: run.** `pnpm --filter @prb/drives build && pnpm --filter @prb/drive-config build`,
      then `pnpm --filter @prb/api exec vitest run test/drive-publish-seat-matrix.test.ts`.
      Expected: fail. TC-R1-11-36, -37, -38 (c), -39 fail because the body has no key
      `seatMatrix`. TC-R1-11-40 and TC-R1-11-38 (a), (b) can pass at once (no code change for the
      publish flow and the guard); say so in the commit text. If TC-R1-11-39 gives a status other
      than `200`, stop and tell the lead agent (it is then a defect of the R1-29 route, not of
      this item).
- [ ] **Step 3: commit.** `test(red): TC-R1-11-36 to TC-R1-11-40`.
- [ ] **Step 4: write the code.**
  - `drive-publish.dto.ts`: import the type `SeatMatrixView`; `VersionBody` gets
    `seatMatrix: SeatMatrixView | null;` after `labels`, with a comment: the seat matrix of the
    configuration of the version (R1-11, design §8.5); `null` when the version has none or its
    content cannot be loaded.
  - `drive-publish.service.ts`, method `version`: after `labels`, add
    `seatMatrix: config.ok ? seatMatrixView(config.config) : null,`. Add `seatMatrixView` to the
    import of `@prb/drive-config/publish`. No new query, no new audit call, no change of the guard.
- [ ] **Step 5: run.** `pnpm --filter @prb/api test`. Expected: pass; each R1-29 test of the route
      passes with no change except the new key; coverage 80 % or more.
      `pnpm --filter @prb/repo-tests test` passes (the boundary scans of R1-29: `apps/api/src`
      imports only `@prb/drive-config/publish` and `/read`).
- [ ] **Step 6: commit.** `feat(api): seat matrix in the version answer of the admin group (R1-11)`.

---

### Task 6: Console (`apps/console`)

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts` (types), `apps/console/lib/messages.ts`
- Create: `apps/console/components/drives/SeatMatrixTable.tsx`
- Modify: `apps/console/app/drives/[code]/versions/[version]/page.tsx`
- Create: `apps/console/test/seat-matrix-table.test.tsx`
- Modify: `apps/console/test/drive-pages.test.tsx` (the literal `VIEW` gets `seatMatrix: null`)
- Modify: `apps/console/e2e/admin/services.ts` (`EditName` gets `'SM2'`; `EDITS.SM2` =
  `seatMatrixEdit` of `@prb/drive-config/test-support`)
- Create: `apps/console/e2e/admin/seat-matrix.spec.ts`

**Interfaces:**

- Consumes: `DataTable({ caption, columns, rows })` and `formatNumber(n: number): string` of
  `@prb/ui`; `DriveNames` and `VersionView` of `admin-api.server.ts`; `DRIVE_TEXT` of
  `messages.ts`; the e2e helpers `world.drivesWorld()`,
  `world.recordEdited(code, version, edit: EditName)`, `signInInBrowser`, `tableOf`, `tableTexts`,
  `expectNoAxeViolations`, and the local `asNewSignIn` pattern of `drives-read.spec.ts`.
- Produces: in `admin-api.server.ts` the types `SeatCategory`, `SeatGenderSplit`, `SeatCellView`,
  `SeatPostView`, `SeatMatrixView` (the shape of `SeatMatrixView` of
  `@prb/drive-config/publish`, written again as the other answer types of this file), and
  `VersionView.seatMatrix: SeatMatrixView | null`;
  `SeatMatrixTable({ seatMatrix }: { seatMatrix: SeatMatrixView | null }): ReactElement`.

New texts of `DRIVE_TEXT` (exact):

| Key                     | Text                                                                            |
| ----------------------- | ------------------------------------------------------------------------------- |
| `seatMatrixHeading`     | `Seat matrix`                                                                   |
| `noSeatMatrix`          | `This version has no seat matrix.`                                              |
| `seatVerticalCaption`   | `Vertical seats`                                                                |
| `seatHorizontalCaption` | `Horizontal seats`                                                              |
| `seatGenderCaption`     | `Seats by gender`                                                               |
| `seatPostCaption`       | `(name: string) => \`Seats of ${name} by category\``                            |
| `seatPostColumn`        | `Post`                                                                          |
| `seatCategoryColumn`    | `Category`                                                                      |
| `seatSeatsColumn`       | `Seats`                                                                         |
| `seatTotal`             | `Total` (the column of the vertical table and the first cell of each total row) |
| `seatMale`              | `Male`                                                                          |
| `seatFemale`            | `Female`                                                                        |
| `seatThirdGender`       | `Third gender`                                                                  |
| `seatNotGiven`          | `Not given`                                                                     |
| `noGenderSplit`         | `(names: string) => \`No gender split: ${names}\``                              |

The component (read-only: no `input`, `select`, `textarea`, `button` or `form`):

```
<section aria-labelledby="seat-matrix-heading">
  <h2 id="seat-matrix-heading">Seat matrix</h2>
  null:            <p>This version has no seat matrix.</p>          (no table)
  else:
    DataTable "Vertical seats":   Post | Total | UR | SC | ST | OBC-A | OBC-B | EWS
                                  1 row for each post, then the row "Total" (totals)
    DataTable "Horizontal seats": Post | <names.en of each kind>
                                  1 row for each post, then the row "Total"; not shown with 0 kinds
    DataTable "Seats by gender":  Post | Male | Female | Third gender
                                  1 row for each post with byGender !== null, then the row "Total"
                                  (the sums of these rows); not shown when no post has a split
    <p>No gender split: <names.en>, <names.en></p>   only when 1 or more posts have byGender null
    for each post (lead answer Q4): DataTable "Seats of <names.en> by category":
                                  Category | Seats | <names.en of each kind> | Male | Female | Third gender
                                  1 row for each of the 6 categories (cells), then the row "Total"
                                  (total, horizontal and byGender of the post). A cell or a post
                                  with byGender null shows "Not given" in the 3 gender columns.
</section>
```

Each number column has `numeric: true`. Each number is `formatNumber(n)`. The post cell follows
decision P11. The column keys follow decision P12.

- [ ] **Step 1: write the failing component tests** in `apps/console/test/seat-matrix-table.test.tsx`
      (`renderToStaticMarkup`; copy the helpers `textOf` and `bodyRows` of `drive-tables.test.tsx`
      and add `headOf(html, caption)` and `rowsOf(html, caption)` that read 1 table by its
      `caption`). `VIEW` is a literal copy of `SM1_VIEW` with the type `SeatMatrixView` of
      `admin-api.server.ts`.

| Test name starts with | Assertions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TC-R1-11-41`         | The HTML has `<h2 id="seat-matrix-heading">Seat matrix</h2>`. "Vertical seats": head `Post, Total, UR, SC, ST, OBC-A, OBC-B, EWS`; rows `['Sub-Inspector (সাব-ইন্সপেক্টর)', '100', '40', '22', '6', '10', '7', '15']`, `['Lady Sub-Inspector (লেডি সাব-ইন্সপেক্টর)', '20', '8', '4', '1', '2', '2', '3']`, `['Total', '120', '48', '26', '7', '12', '9', '18']`. "Horizontal seats": head `Post, Ex-servicemen, Civic volunteer, Home guard / NVF, MSP, Sports, Others`; number cells `3, 6, 2, 1, 1, 1`; `0, 1, 0, 0, 0, 0`; `Total` `3, 7, 2, 1, 1, 1`. "Seats by gender": head `Post, Male, Female, Third gender`; rows `Lady Sub-Inspector (…)` `0, 20, 0` and `Total` `0, 20, 0`; then a `p` with the text `No gender split: Sub-Inspector`. The HTML contains `<span lang="bn">সাব-ইন্সপেক্টর</span>` and `<span lang="bn">লেডি সাব-ইন্সপেক্টর</span>`. Each `table` has 1 `caption`, and each `th` of a `thead` has `scope="col"`. The HTML matches none of `/<(input | select | textarea | button | form)\b/`. **Review Focus line 4.** |
| `TC-R1-11-41 (cells)` | Lead answer Q4. "Seats of Sub-Inspector by category": head `Category, Seats, Ex-servicemen, Civic volunteer, Home guard / NVF, MSP, Sports, Others, Male, Female, Third gender`; first row `['UR', '40', '2', '4', '2', '0', '1', '0', 'Not given', 'Not given', 'Not given']`; 7 rows; last row `['Total', '100', '3', '6', '2', '1', '1', '1', 'Not given', 'Not given', 'Not given']`. "Seats of Lady Sub-Inspector by category": first row `['UR', '8', '0', '1', '0', '0', '0', '0', '0', '8', '0']`; last row `['Total', '20', '0', '1', '0', '0', '0', '0', '0', '20', '0']`.                                                                                                                                                                                                                                                                                                                                                                                 |
| `TC-R1-11-42`         | (a) `null`: the HTML contains `This version has no seat matrix.` and no `<table`. (b) a view with 1 post `p01` (`total` 1000000, UR `seats` 1000000, the other 5 cells 0, 1 kind `k01` 1000000, `byGender` of each cell given so the post has `{ M: 1000000, F: 0, T: 0 }`): the vertical row is `[…, '10,00,000', '10,00,000', '0', '0', '0', '0', '0']` and the "Total" row has `10,00,000`. (c) the `SM1` view with `horizontalKinds: []` and each `horizontal` `{}`: no caption `Horizontal seats`; the tables "Vertical seats" and "Seats by gender" have the rows of TC-R1-11-41; a table by category has the head `Category, Seats, Male, Female, Third gender`. More (decision P12): `TC-R1-11-42 (kind key)`: a view whose only kind has the code `total` and the name `Total kind` shows the post name in the column `Post` and the kind number in the column `Total kind`.                                                                                |

- [ ] **Step 2: write the failing e2e test** `apps/console/e2e/admin/seat-matrix.spec.ts`:
      `TC-R1-11-43 the version page shows the seat matrix (Review Focus line 4)`.
  - `await world.drivesWorld(); await world.recordEdited('kp_si_2023', 2, 'SM2');` Sign in `SA1`.
  - `/drives/kp_si_2023/versions/2`: status `200`. The `h2` texts of `main` have `Seat matrix`
    after `Test candidates` (compare the indexes in `page.locator('main h2').allInnerTexts()`).
    `tableTexts(tableOf(page, 'Vertical seats'))`, `'Horizontal seats'` and `'Seats by gender'`
    give the heads and the rows of TC-R1-11-41. `tableOf(page, 'Seats of Sub-Inspector by category')`
    has 7 body rows. `page.locator('main').getByText('সাব-ইন্সপেক্টর', { exact: true }).first()`
    has the attribute `lang` = `bn`. The section
    `page.locator('section[aria-labelledby="seat-matrix-heading"]')` has 0 elements
    `input, select, textarea, button, form`. `expectNoAxeViolations(page)`.
  - `/drives/kp_si_2023/versions/1`: the section has the text `This version has no seat matrix.`
    and 0 tables; the table `Results of the test candidates` is visible (the other content of the
    page as in TC-R1-29-73).
  - `/drives/kp_si_2023/compare?from=1&to=2`: the table of the section `Other changes` has a row
    whose first cell is `posts` and a row whose first cell is `seatMatrix`.
  - A new context signed in as `PU1` (the `asNewSignIn` pattern): `/drives/kp_si_2023/versions/2`
    gives status `403`; the `h1` is `You do not have access to this page`; the body text does not
    contain `Seat matrix` or `Sub-Inspector`. **This is the console test for a caller without the
    permission (design §16).**
- [ ] **Step 3: run.** `pnpm --filter @prb/console exec vitest run test/seat-matrix-table.test.tsx`
      and `pnpm --filter @prb/console exec playwright test --project admin seat-matrix`. Expected:
      fail (the component file does not exist; `'SM2'` is not an `EditName`; the heading
      `Seat matrix` is not found).
- [ ] **Step 4: commit.** `test(red): TC-R1-11-41, TC-R1-11-42, TC-R1-11-43`.
- [ ] **Step 5: write the code.**
  - `admin-api.server.ts`: the types of "Produces"; `VersionView` gets
    `seatMatrix: SeatMatrixView | null;` and its comment names R1-11.
  - `messages.ts`: the 15 texts. Run `test/messages.test.ts` and `test/display-copy.test.ts`; if
    one of them has a list of the texts, add the new keys there in this step.
  - `SeatMatrixTable.tsx`: the structure above. A head comment says: read-only; the totals come
    from the admin group (the console adds only the sums of the "Total" row of the gender table).
  - `page.tsx`: after the section `candidates-heading` and before the re-check section:
    `<SeatMatrixTable seatMatrix={view.seatMatrix} />`.
  - `e2e/admin/services.ts`: `export type EditName = 'K2F' | 'SM2';` and `SM2: seatMatrixEdit` in
    `EDITS`.
  - `test/drive-pages.test.tsx`: `seatMatrix: null` in `VIEW`.
- [ ] **Step 6: run.** `pnpm --filter @prb/console test`, `pnpm --filter @prb/console typecheck`,
      `pnpm --filter @prb/console exec playwright test --project admin`. Expected: pass, also each
      R1-24 and R1-29 test (`drives-read`, `drives-a11y`, `drives-actions`); coverage 80 % or more;
      `pnpm --filter @prb/repo-tests test` passes (`apps/console` imports no file of
      `@prb/drive-config/test-support` out of `e2e/` and `test/`).
- [ ] **Step 7: commit.** `feat(console): read-only seat matrix tables on the version page (R1-11)`.

---

### Task 7: Documents, gates, roadmap

**Files:**

- Modify: `README.md` (section "Drive configuration")
- Modify: `ROADMAP.md` (row R1-11 only)

No test case. No runbook change: the item adds no command, no setting and no operation
(`packages/drive-config` has no README file; the format is in `README.md`).

- [ ] **Step 1: README, "The configuration file".** Add `posts` (optional) and `seatMatrix`
      (optional; needs `posts`) to the sentence of the root keys. Add 1 list item with the rules
      of the section "The format" of this plan: the keys, the code pattern, the limits 50, 20 and
      1000000, the 6 categories, `horizontal` and `byGender` optional, "a kind that a cell does not
      write is 0", and the 3 sum rules (the 6 `seats` of a post add up to its `total`; no kind is
      above the `seats` of its cell; `M` + `F` + `T` is equal to the `seats` of the cell). After the
      owner answers: the sum of the kinds of a cell is not above its `seats` (Q1 (b)), and a post
      has `byGender` in all or in none of its cells (Q2 (b)). Add the 8 new
      codes to the list of the codes: `duplicate_code`, `seat_post_unknown`, `seat_post_missing`,
      `seat_post_duplicate`, `seat_total_mismatch`, `horizontal_above_vertical`,
      `unknown_horizontal_kind`, `gender_split_mismatch` (and, after the owner answers,
      `horizontal_sum_above_vertical`, `gender_split_partial`).
- [ ] **Step 2: README, "The candidate file and the report".** Add: a report of a configuration
      with a seat matrix has the key `seatMatrix` (`posts` and `totals`), so a person can compare
      the totals with the advertisement; the `byGender` of a post is `null` unless each of its 6
      cells has `byGender`. README, "Make a new version": add 1 sentence to step 1 (type `posts`
      and `seatMatrix` from the advertisement) and 1 sentence to step 6 (the version page of the
      console shows the seat matrix; the approver compares it with the advertisement).
- [ ] **Step 3: run the gates.** `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`,
      `pnpm --filter @prb/console exec playwright test --project admin`. Expected: pass; no test
      is skipped. `git diff --stat main -- drives apps/portal .github packages/ui packages/db/migrations`
      shows no file. `git log --oneline main..HEAD`: for each of the Tasks 1 to 6, the
      `test(red)` commit comes before the code commit.
- [ ] **Step 4: check the test cases.** For each ID `TC-R1-11-01` to `TC-R1-11-43`:
      `grep -rl "TC-R1-11-<nn>" packages apps` gives 1 or more test files.
- [ ] **Step 5: commit.** `docs: seat matrix in the drive file format (R1-11)`.
- [ ] **Step 6: ROADMAP.** In `ROADMAP.md`, change only the row R1-11: the state to `review` and
      the plan cell to `[item plan](docs/superpowers/plans/items/R1-11-seat-matrix.md)`. Commit:
      `docs(roadmap): R1-11 in review`. The lead agent runs the item-gate workflow and opens the
      pull request (delivery §2 steps 5 and 6).

---

## Changes to the test-case file (for the lead)

The lead decisions of 2026-12-14 and the code on `main` change these rows. The plan follows the
decisions. The lead agent (or the `test-designer` agent) must change the test-case file to agree.

1. **TC-R1-11-24 (answer Q2).** The fixture `SMX` gives `byGender` only in the UR cell. With the
   answer Q2 the report gives `byGender: null` for these posts, not `{ M: 1000000, F: 0, T: 0 }`.
   The plan gives each of the other 5 cells `byGender: {}` (valid for `seats` 0, as
   TC-R1-11-22 (i)), so the expected report of the row stays. Change the Given of the row.
2. **Notes "Report", and TC-R1-11-26 (answer Q2).** The sentence "`byGender` is `null` when no cell
   of the post has `byGender`" becomes "unless each of the 6 cells has `byGender`". The plan adds
   the test `TC-R1-11-26 (partial)`.
3. **TC-R1-11-31, TC-R1-11-36, TC-R1-11-38 (answer Q4).** The view has the added key `cells` in
   each post entry (`SM1_VIEW` in Task 4).
4. **TC-R1-11-41, TC-R1-11-42, TC-R1-11-43 (answer Q4).** The component has 1 more table for each
   post (`Seats of <names.en> by category`). The plan adds the test `TC-R1-11-41 (cells)`.
5. **TC-R1-11-41 (decisions P10, P11).** The test uses `renderToStaticMarkup`, not Testing Library.
   The text of a post cell is `Sub-Inspector (সাব-ইন্সপেক্টর)`.
6. **TC-R1-11-23 and TC-R1-11-28, "`drive-config check`: 1 line `<path>: <code>`".** On `main`,
   `check` prints the report (JSON) on stdout with exit code 2 and no line on stderr. The lines
   `<path>: <code>` come from `record` (exit code 1). The plan asserts both commands.
7. **TC-R1-11-25, "no open point list" (decision P7).** The committed candidate file of
   `kp_si_2023` names open points. Each run uses the committed `open-points.json`.
8. **TC-R1-11-30 (decision P5).** The item is `seat post si`.
9. **TC-R1-11-32 to TC-R1-11-35 and `H` (decisions P8, P9).** `G1` in `packages/drive-config` has
   no staff account and no publish state. The actor of the records is `staff-0001`.

## Owner answers (2026-12-14)

- Q1 (b): the new error `horizontal_sum_above_vertical` (rule 7 of "When a check runs",
  TC-R1-11-44). Q2 (b): all or none for each post, the new error `gender_split_partial` (rule 8,
  TC-R1-11-45, TC-R1-11-26 (partial)). The test data of TC-R1-11-19, TC-R1-11-22, TC-R1-11-23
  and TC-R1-11-24 changes to agree (each post has a full split or none; the 20 kinds of `SMX`
  have 50000 seats each). Q3 (a): exact code match, as built. Q4 (a): the full matrix in the
  console, as built. Q5 (a): the root `posts` now, as built; (c) the link of `post_option` to these
  post codes comes in a later selection item. Q6: the 2024 drives are configured for tests only;
  the owner has their seat matrices on paper and shares them later; no seat matrix in `drives/`
  in this item. Q7, Q8: follow-ups in R1-30 (a list of the kinds with the English and the Bengali
  names; fold the tables of each post when a drive has more than about 5 posts), not built here.
  Q9 (a): entry by file now, the screen editor in R1-30.

## Questions for the owner (PR)

1. Q1 to Q4 of the test-case file, with the lead answers of the section "Status of the rules".
2. The Bengali name of a horizontal kind is in the API answer, but the console does not show it:
   the header of a `DataTable` column is a text with 1 language. Should the console show a list of
   the kinds with their Bengali names?
3. A drive with 50 posts gives 53 tables on the version page. Should the tables by category fold
   (a `details` element, as the long list of the test candidates)?
4. The super admin "types" the seat matrix in the file in this item. The screen for the entry is
   the visual editor (R1-30). Is this order correct?

## Design conflicts

None.
