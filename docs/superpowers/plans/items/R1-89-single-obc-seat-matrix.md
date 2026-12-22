# R1-89 Single OBC Vertical Category In The Seat Matrix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A seat matrix can have 1 single vertical category `OBC` in place of `OBC-A` + `OBC-B`
(owner decision Q3 of 2026-12-10). A drive file uses 1 form, never the 2 forms. The form agrees
with the option codes of the category pick-list. The sum checks, the horizontal checks, the gender
split (all or none), the runner report, the view of `@prb/drive-config`, the admin API answer and
the console tables work with the 2 forms. The past drives and their reports do not change.

**Architecture:** No new table, no migration, no new route, no new audit action, no new i18n key.
4 parts:

- **`@prb/drives` (change).** `VerticalCategory` gets `OBC`. `packages/drives/src/seat-matrix.ts`
  finds the OBC form of the matrix, refuses a matrix with 2 forms (`seat_obc_form_mixed`) and makes
  the totals over the categories of the form. `SeatMatrixFacts` gets `categories`.
  `packages/drives/src/loader.ts` gets the link check against the category pick-list
  (`seat_obc_form_mismatch`).
- **`@prb/drive-config` (change).** `seatMatrixView` makes the cells of the categories of the
  form. The view gets no new key. New test support for the single form.
- **`apps/api` (tests only).** `drive-publish.dto.ts` imports the type `SeatMatrixView` from
  `@prb/drive-config/publish`, so the answer type follows. No file of `apps/api/src` changes.
- **`apps/console` (change).** `SeatMatrixTable` makes its category columns and rows from the form
  of the answer. The types of `apps/console/lib/admin-api.server.ts` get `OBC`.

**Tech Stack:** TypeScript (ES modules, NodeNext, relative imports with `.js`), Node.js 24, NestJS,
Next.js, Vitest with V8 coverage, Testcontainers, supertest, Playwright. No new outside dependency.
`pnpm-lock.yaml` does not change.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.5, with §8.3, §8.4, §14 and
§16. Owner decision Q3 of 2026-12-10 (`ROADMAP.md`, note of R1-12 for R1-13). Test cases:
`docs/superpowers/plans/items/R1-89-single-obc-seat-matrix.test-cases.md` (32 cases, TC-R1-89-01 to
TC-R1-89-32). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the assertions that the plan fixes.

**Branch:** `item/R1-89-single-obc-seat-matrix`, made from `main` (`a7e47d3e` or later). Do not
push to `main`. No rebase and no force-push. Merge `main` into the branch when `main` moves.

**Commits:** Each commit message ends with the trailer lines that the session rules give. This
plan does not write them in each step.

**Roadmap:** The row R1-89 is in `ROADMAP.md` (below R1-11, state `in progress`). Only this row
changes, in the last step of Task 8.

---

## Status of the rules

Design §8.5 lists the vertical seats as "UR, SC, ST, OBC-A, OBC-B, EWS". The owner decision Q3 of
2026-12-10 says: from the current drive on, OBC is 1 category; `A` and `B` are only for past
drives. This item applies Q3 to the seat matrix. See "Design conflicts" for the text of §8.5.

The rules below are **planner decisions** on the lead brief of 2026-12-21. The owner did not
approve them yet. They go to the owner as open questions in the pull request (see "Open questions
for the pull request").

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). This item adds no SQL text.
- Rules are data, not code. A rule contains no SQL text and no procedure name (spec §8.2). A
  category key and an option code are data only. No code path runs them, and they never go into an
  SQL text.
- No dynamic SQL from user input. All queries use parameters (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16). This item adds no
  route. The route `GET /admin/v1/drives/:driveCode/versions/:version` keeps its guard
  (`config.read`).
- Every data change writes to the audit log (spec §14). It is a hard requirement. This item adds
  no data change (see "Audit and permission gates").
- Error responses show no technical detail (spec §16). A loader error has only `path`, `code` and
  `params`, and never a value of the file. The `params` of the 2 new codes hold only fixed texts.
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Test data is synthetic. The seat numbers of the fixtures are made up. No connection to a legacy
  database.
- Library choices: Vitest for tests, Testcontainers for integration tests, Playwright for browser
  tests.
- Repository text follows the repository style. ESLint `strictTypeChecked`: no `any`, no
  `eslint-disable`, no non-null assertion.

Limits of this item (lead brief):

- **Do not change:** a file in `drives/`, `.github/workflows/ci.yml`, a migration file, an
  existing i18n key, `apps/portal`, `packages/eligibility/src`.
- `@prb/drives` runs in the browser too. `seat-matrix.ts` and `loader.ts` use no Node.js API.
- The committed files `drives/*/v*.report.json` must not change. A split-form report keeps its
  keys and its key order. The report gets no new key.
- Never log a value of a candidate. This item touches no candidate data.

## Review Focus

No line of the build plan Review Focus names R1-89. So this plan copies no Review Focus line as an
owned test step. Line 4 touches this item, because the posts have Bengali names and a file can
write the category key with a spelling variant:

- **Line 4. "Names in Bengali, and names in English with different spellings or spaces. Expected:
  ... forms and PDFs show Bengali text correctly."** Test steps: Task 1 (TC-R1-89-06: a spelling
  variant of the key `OBC` is an unknown key, not a form), Task 2 (TC-R1-89-21: the Bengali names
  in the view), Task 3 (TC-R1-89-13: the link uses the option code, not a Bengali or English
  label), Task 5 (TC-R1-89-27: UTF-8 in the answer), Task 6 (TC-R1-89-22: `lang="bn"`), Task 7
  (TC-R1-89-32: `lang="bn"` in the browser). This item has no name match.

## Audit and permission gates

- **Audit (design §14, delivery §3).** This item adds no data change: no table, no column, no
  write route, no audit action. Only `drive-config record` (R1-10) and the publish flow (R1-29)
  write, with their existing audit rows. The tests that show it for the single form: TC-R1-89-24
  (1 `audit_event` `drive_config.recorded`, the same audit counts as a record of `SM2`),
  TC-R1-89-25 and TC-R1-89-26 (a refused or repeated record writes no audit row), TC-R1-89-27 (the
  read writes 1 `audit_event` `drive_config.version_read` and 0 `audit_change`), TC-R1-89-30 (each
  publish step writes its R1-29 audit row).
- **Permission (design §16).** The tests for a caller without the permission: TC-R1-89-28 (API: no
  cookie `401`, `PU1` `403`, no seat data in the body, no audit row) and TC-R1-89-32 (console:
  `PU1` sees "You do not have access to this page").

## The format (planner decision; the README gets this text in Task 8)

`seatMatrix.posts[j].vertical` has the keys of 1 of 2 forms:

| Form   | Keys of `vertical` (all required, this order in each output) | Needed option codes of the field `category` |
| ------ | ------------------------------------------------------------ | ------------------------------------------- |
| single | `UR`, `SC`, `ST`, `OBC`, `EWS`                               | `O`                                         |
| split  | `UR`, `SC`, `ST`, `OBC-A`, `OBC-B`, `EWS`                    | `A` and `B`                                 |

Each other rule of R1-11 stays (cell keys, integers 0 to 1000000, the horizontal kinds, the gender
split, the post references).

New error codes (`<e>` = `seatMatrix.posts[j]`):

| Code                     | Path           | `params`                                                                | When                                                                                                                     |
| ------------------------ | -------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `seat_obc_form_mixed`    | `<e>.vertical` | `{}`                                                                    | The entry has `OBC` and 1 or both of `OBC-A`, `OBC-B`; or its form is not the form of the matrix                         |
| `seat_obc_form_mismatch` | `seatMatrix`   | `{ options: ["O"] }` (single form) or `{ options: ["A", "B"] }` (split) | The field `category` does not have each option code that the form of the matrix needs (the needed codes are in `params`) |

Form rules:

1. **The form of 1 entry.** The entry is an object and its `vertical` is an object. It has the
   form `single` when `vertical` has the own key `OBC` and no own key `OBC-A` or `OBC-B`. It has
   the form `split` when it has `OBC-A` or `OBC-B` and no `OBC`. It has the form `mixed` when it
   has `OBC` and 1 or both of the other 2 keys. In each other case it has the form `none`. The
   value of the key has no effect (a key with `null` counts). A key matches only exactly: `obc`,
   `OBC ` and `ওবিসি` are unknown keys.
2. **The form of the matrix.** It is the form of the first entry of `seatMatrix.posts` (file
   order) with the form `single` or `split`. When no entry has such a form, the checks use the
   split form (so each R1-11 error stays the same) and the matrix has no form for rule 6.
3. **A form error.** An entry with the form `mixed`, and an entry with the form `single` or
   `split` that is not the form of the matrix, gets 1 error `seat_obc_form_mixed` at its
   `vertical`. For this entry the loader does these checks only: the post reference (`post`), the
   keys of `vertical` against the 7 known keys, the 4 common cells (`UR`, `SC`, `ST`, `EWS`) and
   `gender_split_partial` over the 4 common cells. It does not look into an OBC cell. It gives no
   `missing` and no `unknown_key` for an OBC key, and no `seat_total_mismatch`. Reason: 1 error for
   1 fault (as `checkEditFields` of `loader.ts` does); the person repairs the form first.
4. **An entry with no form error** (also the form `none`) is checked against the categories of the
   matrix form: `checkKeys`, each cell, `gender_split_partial` over these categories, and the sum
   of these cells against the `total` of the post. So an entry with the form `none` gets `missing`
   for `OBC`, or for `OBC-A` and `OBC-B`.
5. **Facts, report, view.** `SeatMatrixFacts.categories` is a new list with the categories of the
   matrix form. Each `vertical` of the facts, each `vertical` and `totals.vertical` of the report
   and each `cells` of the view has exactly these keys in this order. A single-form matrix has no
   key `OBC-A` or `OBC-B` (not with 0).
6. **The link check** (`loader.ts`). It runs only when the rules parse (`parseRuleConfig` gives
   `ok: true`), the matrix has a form (rule 2) and no entry has a form error. It reads the option
   codes of the field with the ID `category` (`EDIT_PROFILE_FIELDS.category`) of
   `rules.form.fields`. A field that is not a `pick_list`, and no field, give no option code. The
   single form needs `O`. The split form needs `A` and `B`. A list with `A`, `B` and `O` is valid
   for the 2 forms. Only the code counts, not the label. A file with no `seatMatrix` gets no link
   check. The check does not depend on the other seat errors (TC-R1-89-14 (d), (e)).

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Error codes: `seat_obc_form_mixed` and `seat_obc_form_mismatch` (the proposals of the test-case file). They start with `seat_`, as the R1-11 codes do.                                                                                                                                                                                                                                                                                                                                                            |
| P2  | Types: `VerticalRecord<T> = Record<'UR' \| 'SC' \| 'ST' \| 'EWS', T> & Partial<Record<'OBC' \| 'OBC-A' \| 'OBC-B', T>>`. Reason: the 4 common keys stay not optional, so each existing read (`vertical.UR.seats`) compiles with no change. A full `Partial<Record<...>>` makes each read optional. A record with all 7 keys is not true for a matrix.                                                                                                                                                             |
| P3  | `SeatMatrixFacts` gets `categories: VerticalCategory[]` (lead proposal). The facts are not in the canonical text, so no content hash changes. `VERTICAL_CATEGORIES` stays the split list (compatibility). The new list is `SINGLE_OBC_VERTICAL_CATEGORIES`.                                                                                                                                                                                                                                                       |
| P4  | **The view gets no key `categories`** (this is different from the lead proposal). Reason: TC-R1-89-21 and TC-R1-89-27 give the full view object with no such key; TC-R1-89-21 says that the view of `SM1` is `SM1_VIEW` "with no change"; TC-R1-11-31, TC-R1-11-36 and TC-R1-11-38 compare with `toStrictEqual`. A new key changes the answer of each past version. The own keys of `totals.vertical` already give the form. The console uses its own 2 fixed lists and does not use the key order of the answer. |
| P5  | Column order and labels. Single form: `UR, SC, ST, OBC, EWS`; `OBC` is at the place of `OBC-A` and `OBC-B`. Split form: no change. The column head and the row head are the code text, as for the other codes, in each language of the console. So this item adds no i18n key and no Bengali text.                                                                                                                                                                                                                |
| P6  | Link rule: see form rule 6. Reason for the place: the loader has the parsed rules and the checked seat matrix in `checkRules`, next to `checkEditFields`, which also reads the options of the category field. The needed codes are in `OBC_FORM_OPTIONS` of `seat-matrix.ts`. They are the 2 code sets of `CATEGORY_CODES.OBC` of `@prb/eligibility` (`@prb/eligibility` depends on `@prb/drives`, so a test of `@prb/eligibility` compares the 2, as for `EDIT_PROFILE_FIELDS`).                                 |
| P7  | A file with a seat matrix (with a form) and no field `category`: the loader refuses it with `seat_obc_form_mismatch` (TC-R1-89-14 (f) confirmed). Reason: the vertical seats are seats by category. With no category field, no candidate can go to a vertical category, so the matrix cannot agree with the form. It is the "deny by default" rule that `checkCategoryPairs` uses.                                                                                                                                |
| P8  | The link check does not run when the rules do not parse. Reason: `checkEditFields` and `checkDocumentRanges` do the same; the rule errors come first; the next run gives the link error.                                                                                                                                                                                                                                                                                                                          |
| P9  | Corrigendum: a later version can have the other form. The check is for 1 file only. Reason: the loader is a pure function of 1 file (it also runs in the browser) and has no other version. The compare view shows the change (6 changes in "Other changes" for 2 posts), and a second super admin approves the version. It is an open owner question. If the owner says no, a later item adds the check to `record` or to the prepare step and replaces TC-R1-89-20 and TC-R1-89-31.                             |
| P10 | The runner report gets no new key. A split-form report is byte-equal to the R1-11 report: the totals are made with `Object.fromEntries` over `VERTICAL_CATEGORIES` as before.                                                                                                                                                                                                                                                                                                                                     |
| P11 | Fixtures: `SO1` and the pick-lists are in `packages/drives/test/support/seat-matrix.ts`. `packages/drive-config/src/test-support/seat-matrix.ts` has a second copy for the tests of `@prb/drive-config`, `apps/api` and the console e2e (R1-11 decision P6: `@prb/drives` cannot import `@prb/drive-config`).                                                                                                                                                                                                     |
| P12 | Fixture of TC-R1-89-14 (f) ("no form field `category`"): the field ID `category` and each `field: "category"` of the rules are renamed to `category_x`. So the file has no field with the ID `category`, and the rules stay valid.                                                                                                                                                                                                                                                                                |
| P13 | The new console tests go into the existing files `apps/console/test/seat-matrix-table.test.tsx` and `apps/console/e2e/admin/seat-matrix.spec.ts`, because their helpers (`headOf`, `rowsOf`, `asNewSignIn`) are local to these files.                                                                                                                                                                                                                                                                             |

## Types and signatures (all tasks use them)

`packages/drives/src/types.ts` (change):

```ts
/** A vertical category of the seat matrix (design §8.5). `OBC`: the single form (R1-89). */
export type VerticalCategory = 'UR' | 'SC' | 'ST' | 'OBC' | 'OBC-A' | 'OBC-B' | 'EWS';

/** R1-89: the OBC form of a seat matrix. `single`: `OBC`. `split`: `OBC-A` and `OBC-B`. */
export type ObcForm = 'single' | 'split';

/**
 * 1 value for each vertical category of the form of a matrix. The 4 common keys are always
 * there. The single form has `OBC`; the split form has `OBC-A` and `OBC-B`. The own keys are in
 * the order of `SeatMatrixFacts.categories`.
 */
export type VerticalRecord<T> = Record<'UR' | 'SC' | 'ST' | 'EWS', T> &
  Partial<Record<'OBC' | 'OBC-A' | 'OBC-B', T>>;

/** The cells of 1 post. */
export interface SeatPostFacts {
  post: string;
  vertical: VerticalRecord<SeatCellFacts>;
}

/** The seat matrix of a drive. `posts` is in the order of the file. */
export interface SeatMatrixFacts {
  horizontalKinds: HorizontalKindFacts[];
  /** R1-89: the vertical categories of the form of the matrix, in the order of each output. */
  categories: VerticalCategory[];
  posts: SeatPostFacts[];
}

export interface SeatMatrixPostReport {
  post: string;
  total: number;
  vertical: VerticalRecord<number>;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

export interface SeatMatrixReport {
  posts: SeatMatrixPostReport[];
  totals: {
    total: number;
    vertical: VerticalRecord<number>;
    horizontal: Record<string, number>;
  };
}
```

`packages/drives/src/seat-matrix.ts` (change; new exports):

```ts
/** The vertical categories of the split form (R1-11; the past drives), in the order of each output. */
export const VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'] as const;
/** The vertical categories of the single form (R1-89), in the order of each output. */
export const SINGLE_OBC_VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;
/**
 * The option codes of the category field that each form needs (R1-89). They are the 2 code sets of
 * `CATEGORY_CODES.OBC` of `@prb/eligibility` (that package depends on this one; a test of
 * `@prb/eligibility` compares the 2).
 */
export const OBC_FORM_OPTIONS = { single: ['O'], split: ['A', 'B'] } as const;

/** The vertical categories of a form, in the order of each output. */
export function verticalCategoriesOf(form: ObcForm): readonly VerticalCategory[];

export function checkSeats(
  root: JsonObject,
  errors: ErrorList,
): {
  posts: PostFacts[] | null;
  seatMatrix: SeatMatrixFacts | null;
  /** R1-89: the form for the link check. `null`: no matrix, no entry with a form, or a form error. */
  obcForm: ObcForm | null;
};

/** No change of the signature. The totals are over `matrix.categories`. */
export function seatMatrixTotals(
  posts: readonly PostFacts[],
  matrix: SeatMatrixFacts,
): SeatMatrixReport;
```

`packages/drives/src/facts.ts` (change): `CheckedFacts` gets
`seatObcForm: ObcForm | null` (the `obcForm` of `checkSeats`). Each `return` of `checkFacts` gives
it.

`packages/drives/src/loader.ts` (change; new private function):

```ts
function checkSeatObcForm(rules: RuleConfig | null, form: ObcForm | null, errors: ErrorList): void;
```

`packages/drives/src/index.ts` (change): export the types `ObcForm` and `VerticalRecord`, and the
values `OBC_FORM_OPTIONS`, `SINGLE_OBC_VERTICAL_CATEGORIES` and `verticalCategoriesOf`.

`packages/drive-config/src/publish/seat-matrix-view.ts` (change):
`SeatMatrixPostView.cells` is `VerticalRecord<SeatMatrixCellView>`. The signature of
`seatMatrixView(config: { facts: DriveFacts }): SeatMatrixView | null` does not change.

`apps/console/lib/admin-api.server.ts` (change):

```ts
/** A vertical category of a seat matrix (R1-11). `OBC`: the single form (R1-89). */
export type SeatCategory = 'UR' | 'SC' | 'ST' | 'OBC' | 'OBC-A' | 'OBC-B' | 'EWS';

/** 1 value for each category of the form of the matrix: `OBC`, or `OBC-A` and `OBC-B`. */
export type SeatRecord<T> = Record<'UR' | 'SC' | 'ST' | 'EWS', T> &
  Partial<Record<'OBC' | 'OBC-A' | 'OBC-B', T>>;
```

`SeatPostView.vertical`, `SeatPostView.cells` and `SeatMatrixView.totals.vertical` use
`SeatRecord<...>`.

**Own keys only.** A key from the file is read with `Object.hasOwn`. An object whose keys come
from a list is made with `Object.fromEntries` (never `object[key] = value`).

## Test case → task

| Task                                        | Test cases                                                   |
| ------------------------------------------- | ------------------------------------------------------------ |
| 1 Seat matrix module: form, checks, totals  | 01, 02 (run), 03, 04, 05, 06, 07, 08, 09, 10, 17, 18, 19, 20 |
| 2 View mapper and test support              | 21; part `(command)` of 02                                   |
| 3 Link rule in the loader                   | 11, 12, 13, 14, 16; 15 (in `@prb/drive-config`)              |
| 4 Record (`@prb/drive-config`, integration) | 24, 25, 26                                                   |
| 5 Admin API (integration)                   | 27, 28, 29, 30, 31                                           |
| 6 Console component                         | 22, 23                                                       |
| 7 Console e2e                               | 32                                                           |
| 8 Documents, gates, roadmap                 | none (the command check `git diff main -- drives/` of 16)    |

Each of the 32 test cases has 1 owner task. No test case goes to "Design conflicts".

## Task order

```
Task 1 → Task 2 → Task 3 → Task 4 ─┐
                  Task 3 → Task 5 ─┼→ Task 8
         Task 2 → Task 6 → Task 7 ─┘
```

Do Task 2 directly after Task 1. Between the code commit of Task 1 and the code commit of Task 2,
the build of `@prb/drive-config` fails at `seat-matrix-view.ts` (the type of `vertical`). This is
expected. Run only the commands of `@prb/drives` in Task 1.

## Commands

Node.js 24. **Docker is not available in this session.** The integration tests (Tasks 4 and 5)
and the e2e test (Task 7) run only in CI. Write them, commit them, push, and read the CI result.

- 1 test file: `pnpm --filter <package> exec vitest run <file>`.
- A package uses the `dist` of the packages below it. After a change of `packages/drives/src`, run
  `pnpm --filter @prb/drives build` before a test of `@prb/drive-config`, `@prb/api` or
  `@prb/console`. After a change of `packages/drive-config/src`, run
  `pnpm --filter @prb/drive-config build` before a test of `@prb/api` or `@prb/console`.
- All: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (the tests that need Docker
  fail on this machine; CI is the gate for them).

## File structure

```
packages/drives/src/types.ts, seat-matrix.ts, index.ts        change (Task 1)
packages/drives/src/facts.ts, loader.ts                       change (Task 1: obcForm; Task 3: link)
packages/drives/test/support/seat-matrix.ts                   change (fixtures SO1, SOX, pick-lists)
packages/drives/test/seat-matrix-obc-loader.unit.test.ts      new (Tasks 1 and 3)
packages/drives/test/seat-matrix-obc-report.unit.test.ts      new (Tasks 1 and 3)
packages/drives/test/compare-view.unit.test.ts                change (Task 1: 2 new describe blocks)
packages/drives/test/seat-matrix-loader.unit.test.ts          change (Task 1: TC-R1-11-15 (b))
packages/eligibility/test/mapping.unit.test.ts                change (Task 3: 1 new test)
packages/drive-config/src/publish/seat-matrix-view.ts         change (Task 2)
packages/drive-config/src/test-support/seat-matrix.ts         change (Task 2)
packages/drive-config/src/test-support/index.ts               change (Task 2: exports)
packages/drive-config/test/seat-matrix-obc-view.unit.test.ts  new (Task 2)
packages/drive-config/test/seat-matrix-obc-check.unit.test.ts new (Tasks 2 and 3)
packages/drive-config/test/seat-matrix-obc-record.test.ts     new (Task 4)
apps/api/test/drive-publish-seat-matrix-obc.test.ts           new (Task 5)
apps/console/lib/admin-api.server.ts                          change (Task 6: types)
apps/console/components/drives/SeatMatrixTable.tsx            change (Task 6)
apps/console/test/seat-matrix-table.test.tsx                  change (Task 6)
apps/console/e2e/admin/services.ts                            change (Task 7: EditName 'SO2')
apps/console/e2e/admin/seat-matrix.spec.ts                    change (Task 7: 1 new test)
README.md                                                     change (Task 8)
ROADMAP.md                                                    change (Task 8: row R1-89 only)
docs/superpowers/plans/items/R1-89-single-obc-seat-matrix.test-cases.md   change (Task 1 Step 1)
```

Not changed: each file of `drives/`, `apps/api/src`, `packages/drives/src/compare-view.ts`,
`packages/drives/src/runner.ts`, `apps/console/lib/messages.ts`, each migration,
`.github/workflows/ci.yml`.

---

### Task 1: Seat matrix module: form, checks and totals (`@prb/drives`)

**Files:**

- Modify: `packages/drives/src/types.ts`, `packages/drives/src/seat-matrix.ts`,
  `packages/drives/src/facts.ts`, `packages/drives/src/index.ts`
- Modify: `packages/drives/test/support/seat-matrix.ts`
- Create: `packages/drives/test/seat-matrix-obc-loader.unit.test.ts`
- Create: `packages/drives/test/seat-matrix-obc-report.unit.test.ts`
- Modify: `packages/drives/test/compare-view.unit.test.ts` (new blocks only)
- Modify: `packages/drives/test/seat-matrix-loader.unit.test.ts` (TC-R1-11-15 (b) only)
- Modify: `docs/superpowers/plans/items/R1-89-single-obc-seat-matrix.test-cases.md` (Step 1)

**Interfaces:**

- Consumes (they exist, do not change them): `ErrorList`, `childPath`, `keyPath` of `errors.ts`;
  `isObject`, `checkKeys(node, allowed, path, errors)`, `required(node, key, path, errors)` of
  `facts.ts`; `loadDriveConfig(bytes: Uint8Array, filePath: string): DriveConfigResult`,
  `loadDriveConfigText(text: string): DriveConfigResult`; `runDrive({ configPath, config,
candidates, openPoints }): RunnerReport`; `describeConfigChanges(a, b)`; the test helpers
  `edited`, `getAt`, `setAt`, `removeAt` of `test/support/edit.ts`, `driveBytes`, `rootBytes`,
  `drivePath` of `test/support/files.ts`, and `sm1`, `k1`, `sm1Kinds`, `sm1Posts`, `SI`, `LSI`,
  `BENGALI`, `numbered`, `SEAT_DRIVE` of `test/support/seat-matrix.ts`.
- Produces: the types and signatures of "Types and signatures"; the fixtures `so1Matrix`, `so1`,
  `sox`.

- [ ] **Step 1: Fix the placeholders of the test-case file.** In
      `docs/superpowers/plans/items/R1-89-single-obc-seat-matrix.test-cases.md`, replace each
      `<obc_form_mixed>` with `seat_obc_form_mixed` and each `<obc_form_mismatch>` with
      `seat_obc_form_mismatch`. Apply the other edits of the section "Changes to the test-case
      file" of this plan. Commit: `docs: R1-89 test cases: error codes of the plan`.

- [ ] **Step 2: Add the fixtures.** In `packages/drives/test/support/seat-matrix.ts`, below
      `sm1`:

```ts
/** The seat matrix of SO1 (R1-89): SM1 with 1 cell `OBC` in place of `OBC-A` and `OBC-B`. */
export function so1Matrix(): JsonObject {
  return {
    horizontalKinds: sm1Kinds(),
    posts: [
      {
        post: 'si',
        vertical: {
          UR: { seats: 40, horizontal: { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 } },
          SC: { seats: 22, horizontal: { exsm: 1, cv: 2 } },
          ST: { seats: 6 },
          OBC: { seats: 17, horizontal: { msp: 1 } },
          EWS: { seats: 15, horizontal: { others: 1 } },
        },
      },
      {
        post: 'lsi',
        vertical: {
          UR: { seats: 8, horizontal: { cv: 1 }, byGender: { F: 8 } },
          SC: { seats: 4, byGender: { F: 4 } },
          ST: { seats: 1, byGender: { F: 1 } },
          OBC: { seats: 4, byGender: { F: 4 } },
          EWS: { seats: 3, byGender: { F: 3 } },
        },
      },
    ],
  };
}

/** SO1 with a change, as version `version` (SO2 for 2, SO3 for 3). */
export function so1(change: (config: JsonObject) => void = () => undefined, version = 1): FileCopy {
  return versionCopy(version, (config) => {
    config.posts = sm1Posts();
    config.seatMatrix = so1Matrix();
    change(config);
  });
}
```

Add `sox()` as a copy of `smx()` with these 2 differences: the cell with `seats: max`, the 20
kinds and `byGender: { M: max }` is `OBC` (not `UR`); the cells `UR`, `SC`, `ST`, `EWS` are
`empty`; no key `OBC-A` or `OBC-B`.

- [ ] **Step 3: Write the failing loader tests.** Create
      `packages/drives/test/seat-matrix-obc-loader.unit.test.ts`. Copy the helpers `load`,
      `errorsOf`, `err`, `set`, `remove`, `append` from `seat-matrix-loader.unit.test.ts`. Add:

```ts
const MIXED = 'seat_obc_form_mixed';
const SINGLE = ['UR', 'SC', 'ST', 'OBC', 'EWS'];
const SPLIT = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];

/** Renames the key `from` of the node at `parent` to `to`. `to` can hold a dot or a space. */
function renameKey(parent: string, from: string, to: string): Change {
  return (config) => {
    const node = getAt(config, parent) as JsonObject;
    const value = node[from];
    Reflect.deleteProperty(node, from);
    Object.defineProperty(node, to, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
}

/** The errors in the order of the loader: by path, in UTF-16 code unit order. */
function sorted(errors: ReturnType<typeof err>[]): ReturnType<typeof err>[] {
  return [...errors].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
```

The tests (each `it` name starts with the ID; `(x)` is the part of the test case):

**TC-R1-89-01** `it('TC-R1-89-01 SO1 loads with the 5 single-form cells, frozen facts and its own hash')`:

```ts
const result = load(so1());
const plain = load(k1());
const split = load(sm1());
expect(errorsOf(result)).toStrictEqual([]);
if (!result.ok || !plain.ok || !split.ok) throw new Error('a fixture does not load');
const { posts, seatMatrix } = result.facts;
expect(posts).toEqual(sm1Posts());
expect(seatMatrix?.categories).toStrictEqual(SINGLE);
expect(split.facts.seatMatrix?.categories).toStrictEqual(SPLIT);
for (const entry of seatMatrix?.posts ?? []) {
  expect(Object.keys(entry.vertical)).toStrictEqual(SINGLE);
}
expect(seatMatrix?.posts[0]?.vertical.OBC).toStrictEqual({
  seats: 17,
  horizontal: { exsm: 0, cv: 0, hg_nvf: 0, msp: 1, sports: 0, others: 0 },
  byGender: null,
});
expect(seatMatrix?.posts[1]?.vertical.OBC).toStrictEqual({
  seats: 4,
  horizontal: { exsm: 0, cv: 0, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
  byGender: { M: 0, F: 4, T: 0 },
});
expect(seatMatrix?.posts[0]?.vertical.UR.seats).toBe(40);
expect(Object.isFrozen(seatMatrix)).toBe(true);
expect(Object.isFrozen(seatMatrix?.categories)).toBe(true);
expect(Object.isFrozen(seatMatrix?.posts[0]?.vertical.OBC)).toBe(true);
expect(result.rules).toEqual(plain.rules);
expect(result.contentHash).not.toBe(split.contentHash);
const again = loadDriveConfigText(result.canonicalText);
expect(again.ok && again.facts).toStrictEqual(result.facts);
expect(again.ok && again.contentHash).toBe(result.contentHash);
```

**TC-R1-89-03** `it.each` `'TC-R1-89-03 (%s) OBC and OBC-A or OBC-B in 1 entry'`. Each case
expects `toStrictEqual([err(SI, MIXED)])`:

| Part | Copy                                                                          |
| ---- | ----------------------------------------------------------------------------- |
| a    | `so1(set({ [`${SI}.OBC-A`]: { seats: 10 } }))`                                |
| b    | `so1(set({ [`${SI}.OBC-A`]: { seats: 10 }, [`${SI}.OBC-B`]: { seats: 7 } }))` |
| c    | `so1(set({ [`${SI}.OBC-B`]: { seats: 0 } }))`                                 |
| d    | `sm1(set({ [`${SI}.OBC`]: { seats: 17 } }))`                                  |
| e    | `sm1(renameKey(SI, 'OBC-A', 'OBC'))`                                          |

**TC-R1-89-04** `'TC-R1-89-04 (%s) the 2 forms in different entries'`:

| Part | Copy                                                                                                                                                                                                                                                                                         | Expected errors                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| a    | `so1`: remove `${LSI}.OBC`; set `${LSI}.OBC-A` and `${LSI}.OBC-B` to `{ seats: 2, byGender: { F: 2 } }`                                                                                                                                                                                      | `[err(LSI, MIXED)]`                            |
| b    | `sm1`: remove `${LSI}.OBC-A` and `${LSI}.OBC-B`; set `${LSI}.OBC` to `{ seats: 4, byGender: { F: 4 } }`                                                                                                                                                                                      | `[err(LSI, MIXED)]`                            |
| c    | `so1`: append to `posts` `{ code: 'hc', names: { en: 'Head Constable', bn: 'হেড কনস্টেবল' }, total: 10 }`; append to `seatMatrix.posts` `{ post: 'hc', vertical: { UR: { seats: 4 }, SC: { seats: 2 }, ST: { seats: 1 }, 'OBC-A': { seats: 1 }, 'OBC-B': { seats: 1 }, EWS: { seats: 1 } } }` | `[err('seatMatrix.posts[2].vertical', MIXED)]` |

**TC-R1-89-05** `'TC-R1-89-05 (%s) an incomplete form and an entry with no OBC key'`:

| Part | Copy                                                       | Expected errors (`toStrictEqual`)                                                                                                |
| ---- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| a    | `sm1(remove(`${SI}.OBC-B`))`                               | `[err(`${SI}.OBC-B`, 'missing')]`                                                                                                |
| b    | `sm1(remove(`${SI}.OBC-A`))`                               | `[err(`${SI}.OBC-A`, 'missing')]`                                                                                                |
| c    | `so1(remove(`${SI}.OBC`))`                                 | `[err(`${SI}.OBC`, 'missing')]`                                                                                                  |
| d    | `sm1`: remove `${SI}.OBC-A` and `${SI}.OBC-B`              | `[err(`${SI}.OBC-A`, 'missing'), err(`${SI}.OBC-B`, 'missing')]`                                                                 |
| e    | `sm1`: remove `OBC-A` and `OBC-B` from `SI` and from `LSI` | `[err(`${SI}.OBC-A`, 'missing'), err(`${SI}.OBC-B`, 'missing'), err(`${LSI}.OBC-A`, 'missing'), err(`${LSI}.OBC-B`, 'missing')]` |

**TC-R1-89-06** `'TC-R1-89-06 (%s) a spelling variant of the key OBC is an unknown key (Review Focus line 4)'`.
Keys: (a) `obc`; (b) `Obc`; (c) `'OBC '`; (d) `O.B.C.`; (e) `OBC-`; (f) `OBC_A`; (g) `ওবিসি`;
(h) `OBC'; DROP TABLE drive_config_version;--`. Each case:

```ts
const result = load(so1(renameKey(SI, 'OBC', key)));
expect(errorsOf(result)).toStrictEqual(
  sorted([err(`${SI}.OBC`, 'missing'), err(`${SI}.${key}`, 'unknown_key')]),
);
expect(JSON.stringify(errorsOf(result))).not.toContain(MIXED);
```

**TC-R1-89-07** `'TC-R1-89-07 (%s) the values of the cell OBC'`. `at` = `${SI}.OBC`:

| Part | Copy (`so1` with)                                                                                                                                            | Expected errors                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| a    | `set({ [`${at}.seats`]: 0, 'posts[0].total': 83 })`                                                                                                          | `[]`                                     |
| b    | `posts[1].total` `1000000`; `${LSI}.OBC` `{ seats: 1000000, byGender: { F: 1000000 } }`; `${LSI}.UR`, `.SC`, `.ST`, `.EWS` each `{ seats: 0, byGender: {} }` | `[]`                                     |
| c–g  | `${at}.seats` = `1000001`, `-1`, `16.5`, `'17'`, `null`                                                                                                      | `[err(`${at}.seats`, 'invalid_value')]`  |
| h    | `remove(`${at}.seats`)`                                                                                                                                      | `[err(`${at}.seats`, 'missing')]`        |
| i    | `set({ [at]: 17 })`                                                                                                                                          | `[err(at, 'invalid_value')]`             |
| j    | `set({ [at]: {} })`                                                                                                                                          | `[err(`${at}.seats`, 'missing')]`        |
| k    | `set({ [at]: null })`                                                                                                                                        | `[err(at, 'invalid_value')]`             |
| l    | `set({ [`${at}.reserved`]: 1 })`                                                                                                                             | `[err(`${at}.reserved`, 'unknown_key')]` |

**TC-R1-89-08** `'TC-R1-89-08 (%s) the sum of the 5 seats of a post'`:

| Part | Copy (`so1` with)                                                                                                                                                        | Expected errors                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| a    | `${SI}.OBC.seats` `18`                                                                                                                                                   | `[err(SI, 'seat_total_mismatch', { expected: 100, actual: 101 })]` |
| b    | `${SI}.OBC.seats` `16`                                                                                                                                                   | `[err(SI, 'seat_total_mismatch', { expected: 100, actual: 99 })]`  |
| c    | `${SI}.OBC.seats` `16` and `${SI}.UR.seats` `41`                                                                                                                         | `[]`                                                               |
| d    | `posts[1].total` `21`                                                                                                                                                    | `[err(LSI, 'seat_total_mismatch', { expected: 21, actual: 20 })]`  |
| e    | append root post `{ code: 'nil', names: { en: 'Nil post', bn: 'শূন্য পদ' }, total: 0 }` and entry `{ post: 'nil', vertical: <each of UR, SC, ST, OBC, EWS> { seats: 0 } }` | `[]`                                                               |

**TC-R1-89-09** `'TC-R1-89-09 (%s) the horizontal checks of the cell OBC'`. `at` = `${SI}.OBC`,
each case sets `${at}.horizontal`:

| Part | `horizontal`          | Expected errors                                                                                                                  |
| ---- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| a    | `{ msp: 17 }`         | `[]`                                                                                                                             |
| b    | `{ msp: 18 }`         | `[err(at, 'horizontal_sum_above_vertical', { max: 17 }), err(`${at}.horizontal.msp`, 'horizontal_above_vertical', { max: 17 })]` |
| c    | `{ exsm: 10, cv: 8 }` | `[err(at, 'horizontal_sum_above_vertical', { max: 17 })]`                                                                        |
| d    | `{ msp: 1, ncc: 1 }`  | `[err(`${at}.horizontal.ncc`, 'unknown_horizontal_kind')]`                                                                       |
| e    | `{ msp: -1 }`         | `[err(`${at}.horizontal.msp`, 'invalid_value')]`                                                                                 |
| f    | `{ exsm: 9, cv: 8 }`  | `[]`                                                                                                                             |

**TC-R1-89-10 (load)** `'TC-R1-89-10 (%s) a split by gender in each of the 5 cells or in none'`:

| Part | Copy (`so1` with)                                                     | Expected errors                                                                                      |
| ---- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| a    | no change                                                             | `[]`                                                                                                 |
| b    | `remove(`${LSI}.OBC.byGender`)`                                       | `[err(`${LSI}.OBC`, 'gender_split_partial')]`                                                        |
| c    | remove `byGender` from `${LSI}.UR`, `.SC`, `.ST`, `.EWS`              | `gender_split_partial` at `${LSI}.EWS`, `${LSI}.SC`, `${LSI}.ST`, `${LSI}.UR` (this order, 4 errors) |
| d    | `${LSI}.OBC.byGender` `{ F: 3 }`                                      | `[err(`${LSI}.OBC.byGender`, 'gender_split_mismatch', { expected: 4, actual: 3 })]`                  |
| e    | each of the 5 `si` cells gets `byGender` `{ M: <seats of the cell> }` | `[]`                                                                                                 |
| f    | `${LSI}.OBC.byGender` `{ F: 2, T: 2 }`                                | `[]`                                                                                                 |

**Changed existing test.** In `packages/drives/test/seat-matrix-loader.unit.test.ts`, the case
`'b'` of TC-R1-11-15 changes only its expected list:

- old: `[err(`${SI}.OBC`, 'unknown_key'), err(`${SI}.OBC-A`, 'missing')]`
- new: `[err(SI, 'seat_obc_form_mixed')]`

- [ ] **Step 4: Write the failing report tests.** Create
      `packages/drives/test/seat-matrix-obc-report.unit.test.ts`. Copy the helper `run` of
      `seat-matrix-report.unit.test.ts`. Add the functions `so1Report()` (the object of
      TC-R1-89-02, written in its key order) and `sm1Report()` (a copy of the function of
      `seat-matrix-report.unit.test.ts`):

```ts
function so1Report() {
  return {
    posts: [
      {
        post: 'si',
        total: 100,
        vertical: { UR: 40, SC: 22, ST: 6, OBC: 17, EWS: 15 },
        horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
        byGender: null,
      },
      {
        post: 'lsi',
        total: 20,
        vertical: { UR: 8, SC: 4, ST: 1, OBC: 4, EWS: 3 },
        horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
        byGender: { M: 0, F: 20, T: 0 },
      },
    ],
    totals: {
      total: 120,
      vertical: { UR: 48, SC: 26, ST: 7, OBC: 21, EWS: 18 },
      horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
    },
  };
}
```

- **TC-R1-89-02** `it('TC-R1-89-02 SO1 passes and its report has the single-form totals in a fixed key order')`:
  `report.status` is `'passed'`; `report.seatMatrix` `toStrictEqual(so1Report())`;
  `JSON.stringify(report.seatMatrix)` is `JSON.stringify(so1Report())` (the key order);
  `JSON.stringify(report.seatMatrix)` does not contain `OBC-A` or `OBC-B`;
  `Object.keys(report).at(-1)` is `'seatMatrix'`.
- **TC-R1-89-10 (report)** 3 tests `'TC-R1-89-10 (a|e|f) (report) ...'`: (a) `run(so1())`:
  `posts[1].byGender` is `{ M: 0, F: 20, T: 0 }`; (e) the copy of part (e) above: `posts[0].byGender`
  is `{ M: 100, F: 0, T: 0 }`; (f) the copy of part (f): `posts[1].byGender` is
  `{ M: 0, F: 18, T: 2 }`.
- **TC-R1-89-17** `it('TC-R1-89-17 the reports of K1, SM1 and SO1 differ only in contentHash and seatMatrix')`:
  for each key of `status`, `driveCode`, `version`, `total`, `passed`, `failed`, `results`,
  `mismatches`, `openPointResults`, `gaps`, `notConfigured`, `errors`: the values of
  `run(sm1())` and `run(so1())` `toStrictEqual` the value of `run(k1())`. The 3 `contentHash`
  values are different. `run(sm1()).seatMatrix` `toStrictEqual(sm1Report())`, its JSON text is
  `JSON.stringify(sm1Report())`, and the text does not contain `"OBC":`.
- **TC-R1-89-18** `it('TC-R1-89-18 SOX loads and its totals are exact integers')`: `sox().bytes.length`
  is less than `1_048_576`; the load has no error; the report has 50 posts; each `vertical`
  `toStrictEqual({ UR: 0, SC: 0, ST: 0, OBC: 1_000_000, EWS: 0 })`; each `byGender`
  `toStrictEqual({ M: 1_000_000, F: 0, T: 0 })`; `totals.total` is `50_000_000`; `totals.vertical`
  `toStrictEqual({ UR: 0, SC: 0, ST: 0, OBC: 50_000_000, EWS: 0 })`; `totals.horizontal.k01` is
  `2_500_000`.

- [ ] **Step 5: Write the failing compare tests.** In
      `packages/drives/test/compare-view.unit.test.ts`, add 2 `describe` blocks at the end (import
      `so1`). Use the local `load` and `sectionsOf` pattern of the block TC-R1-11-30 (copy the 3
      helpers into the new blocks; do not change the existing block).
  - **TC-R1-89-19** `it('TC-R1-89-19 a change of the seats of the cell OBC has the item seat post si')`:
    `so2 = load(so1(undefined, 2))`; `so3b = load(so1(set OBC 16 and UR 41, 3))`;
    `sectionsOf(so2, so3b).sections.other` `toStrictEqual`:

    ```ts
    [
      {
        path: 'seatMatrix.posts[0].vertical.OBC.seats',
        item: 'seat post si',
        change: 'changed',
        old: 17,
        new: 16,
      },
      {
        path: 'seatMatrix.posts[0].vertical.UR.seats',
        item: 'seat post si',
        change: 'changed',
        old: 40,
        new: 41,
      },
    ];
    ```

    `dates`, `eligibility`, `form`, `fees` are `[]`. No path is `version` or `rules.version`.

  - **TC-R1-89-20** 2 tests `'TC-R1-89-20 (a) a later version changes the split form to the single form'`
    and `'TC-R1-89-20 (b) ... the single form to the split form'`. (a): `load(sm1(undefined, 2))`
    and `load(so1(undefined, 3))` (each loads: `load` throws if not). `other` has length 6 and
    `toEqual(expect.arrayContaining([...]))` with these 6 objects:

    ```ts
    { path: `${SI}.OBC`, item: 'seat post si', change: 'added', new: { seats: 17, horizontal: { msp: 1 } } },
    { path: `${SI}.OBC-A`, item: 'seat post si', change: 'removed', old: { seats: 10, horizontal: { msp: 1 } } },
    { path: `${SI}.OBC-B`, item: 'seat post si', change: 'removed', old: { seats: 7 } },
    { path: `${LSI}.OBC`, item: 'seat post lsi', change: 'added', new: { seats: 4, byGender: { F: 4 } } },
    { path: `${LSI}.OBC-A`, item: 'seat post lsi', change: 'removed', old: { seats: 2, byGender: { F: 2 } } },
    { path: `${LSI}.OBC-B`, item: 'seat post lsi', change: 'removed', old: { seats: 2, byGender: { F: 2 } } },
    ```

    (b): `load(so1(undefined, 2))` and `load(sm1(undefined, 3))`: the same 6 paths and items with
    `added` and `removed` exchanged (`OBC` `removed` with `old`; `OBC-A`, `OBC-B` `added` with
    `new`). In (a) and (b): `dates`, `eligibility`, `form`, `fees` are `[]`.

- [ ] **Step 6: Run the tests and see them fail.**

Run: `pnpm --filter @prb/drives exec vitest run test/seat-matrix-obc-loader.unit.test.ts test/seat-matrix-obc-report.unit.test.ts test/compare-view.unit.test.ts test/seat-matrix-loader.unit.test.ts`

Expected: the new tests FAIL, because the loader refuses the key `OBC`: the load of `SO1` gives
`unknown_key` at `seatMatrix.posts[0].vertical.OBC` and `missing` at `...OBC-A` and `...OBC-B`
(TC-R1-89-01, 02, 07 to 10, 17 to 20), and no error has the code `seat_obc_form_mixed`
(TC-R1-89-03, 04, TC-R1-11-15 (b)). The parts (a), (b), (d), (e) of TC-R1-89-05 pass at once (they
pin R1-11 behaviour). Each other existing test passes.

- [ ] **Step 7: Commit the red tests.**

```bash
git add packages/drives/test
git commit -m "test(red): TC-R1-89-01 to TC-R1-89-10, TC-R1-89-17 to TC-R1-89-20, TC-R1-11-15 (b)"
```

- [ ] **Step 8: Change the types.** Apply the block `packages/drives/src/types.ts` of "Types and
      signatures". Export `ObcForm` and `VerticalRecord` from `packages/drives/src/index.ts`, and
      change its line 39 to:

```ts
export {
  GENDER_KEYS,
  OBC_FORM_OPTIONS,
  SINGLE_OBC_VERTICAL_CATEGORIES,
  VERTICAL_CATEGORIES,
  seatMatrixTotals,
  verticalCategoriesOf,
} from './seat-matrix.js';
```

- [ ] **Step 9: Change the checks of `seat-matrix.ts`.** Add the constants of "Types and
      signatures" and:

```ts
const COMMON_CATEGORIES = ['UR', 'SC', 'ST', 'EWS'] as const;
/** Each key that `vertical` can have in 1 of the 2 forms. */
const VERTICAL_KEYS = ['UR', 'SC', 'ST', 'OBC', 'OBC-A', 'OBC-B', 'EWS'];

export function verticalCategoriesOf(form: ObcForm): readonly VerticalCategory[] {
  return form === 'single' ? SINGLE_OBC_VERTICAL_CATEGORIES : VERTICAL_CATEGORIES;
}

type EntryForm = ObcForm | 'mixed' | 'none';

/** R1-89: the OBC form of 1 entry of `seatMatrix.posts`. Only the own keys count, not the values. */
function entryFormOf(entry: Json): EntryForm {
  const vertical = isObject(entry) ? entry.vertical : undefined;
  if (!isObject(vertical)) {
    return 'none';
  }
  const single = Object.hasOwn(vertical, 'OBC');
  const split = Object.hasOwn(vertical, 'OBC-A') || Object.hasOwn(vertical, 'OBC-B');
  if (single && split) {
    return 'mixed';
  }
  if (single) {
    return 'single';
  }
  return split ? 'split' : 'none';
}
```

`checkSplitInAllCells` gets the list of categories:

```ts
function checkSplitInAllCells(
  vertical: JsonObject,
  categories: readonly VerticalCategory[],
  path: string,
  errors: ErrorList,
): void;
```

(the body uses `categories` in place of `VERTICAL_CATEGORIES`).

`checkVertical` gets the categories of the matrix form, or `null` for an entry with a form error,
and gives the cells and their sum:

```ts
/**
 * The cells of an entry and the sum of their seats, or `null` when 1 of them is missing or not
 * valid. `categories` is `null` for an entry with a form error (R1-89): the entry gets
 * `seat_obc_form_mixed`, only its 4 common cells are checked, and the result is `null`.
 */
function checkVertical(
  entry: JsonObject,
  kinds: readonly string[] | null,
  categories: readonly VerticalCategory[] | null,
  path: string,
  errors: ErrorList,
): { vertical: VerticalRecord<SeatCellFacts>; sum: number } | null {
  const value = required(entry, 'vertical', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'vertical');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (categories === null) {
    errors.add(at, 'seat_obc_form_mixed');
    checkKeys(value, VERTICAL_KEYS, at, errors);
    for (const category of COMMON_CATEGORIES) {
      checkCell(value, category, kinds, at, errors);
    }
    checkSplitInAllCells(value, COMMON_CATEGORIES, at, errors);
    return null;
  }
  checkKeys(value, categories, at, errors);
  const cells = categories.map(
    (category) => [category, checkCell(value, category, kinds, at, errors)] as const,
  );
  checkSplitInAllCells(value, categories, at, errors);
  const valid = cells.flatMap(([category, cell]) =>
    cell === null ? [] : [[category, cell] as const],
  );
  if (valid.length !== cells.length) {
    return null;
  }
  return {
    vertical: Object.fromEntries(valid) as VerticalRecord<SeatCellFacts>,
    sum: valid.reduce((count, [, cell]) => count + cell.seats, 0),
  };
}
```

`checkEntries` finds the form before the loop and gives it back:

```ts
interface CheckedEntries {
  entries: SeatPostFacts[];
  categories: readonly VerticalCategory[];
  /** `null`: no entry has a form, or 1 or more entries have a form error. */
  obcForm: ObcForm | null;
}

function checkEntries(
  matrix: JsonObject,
  known: ReadonlyMap<string, number | null> | null,
  kinds: readonly string[] | null,
  errors: ErrorList,
): CheckedEntries | null;
```

In the body, after `list` is known:

```ts
const forms = list.map(entryFormOf);
const detected =
  forms.find((form): form is ObcForm => form === 'single' || form === 'split') ?? null;
// No entry with a form: the split form applies, so the R1-11 errors do not change.
const categories = verticalCategoriesOf(detected ?? 'split');
let formError = false;
```

In the loop (`index` is the index of the entry):

```ts
const form = forms[index] ?? 'none';
const wrongForm = form === 'mixed' || (form !== 'none' && form !== detected);
formError ||= wrongForm;
const { post, first } = checkEntryPost(entry, at, known, matched, errors);
const checked = checkVertical(entry, kinds, wrongForm ? null : categories, at, errors);
if (post === null || checked === null) {
  return;
}
const total = known?.get(post) ?? null;
if (first && total !== null && checked.sum !== total) {
  errors.add(childPath(at, 'vertical'), 'seat_total_mismatch', {
    expected: total,
    actual: checked.sum,
  });
}
entries.push({ post, vertical: checked.vertical });
```

At the end: `return { entries, categories, obcForm: formError ? null : detected };`.

`checkMatrix` gives `{ facts: SeatMatrixFacts | null; obcForm: ObcForm | null }`. Its facts are
`{ horizontalKinds: horizontalKinds.facts, categories: [...checked.categories], posts:
checked.entries }` (a new list: `deepFreeze` of the loader must not freeze the exported constant).
`obcForm` is `checked?.obcForm ?? null`, also when the matrix has other errors. For no
`seatMatrix` or a `seatMatrix` that is not an object, it gives `{ facts: null, obcForm: null }`.
`checkSeats` gives `{ posts: posts.facts, seatMatrix: matrix.facts, obcForm: matrix.obcForm }`.

In `packages/drives/src/facts.ts`: `CheckedFacts` gets `seatObcForm: ObcForm | null`, and each
`return` of `checkFacts` gives `seatObcForm: seats.obcForm`. (Task 3 reads it. It is in this task
because `checkSeats` changes here.)

- [ ] **Step 10: Change the totals of `seat-matrix.ts`.**

```ts
/** The cell of a category of the form of the matrix. The loader gives each cell of `categories`. */
function cellOf(entry: SeatPostFacts, category: VerticalCategory): SeatCellFacts {
  const cell = Object.hasOwn(entry.vertical, category) ? entry.vertical[category] : undefined;
  if (cell === undefined) {
    throw new Error('seat matrix: no cell');
  }
  return cell;
}

/** The sum of each category over a list of rows, in the order of `categories`. */
function sumVertical(
  categories: readonly VerticalCategory[],
  rows: readonly VerticalRecord<number>[],
): VerticalRecord<number> {
  return Object.fromEntries(
    categories.map((category) => [
      category,
      rows.reduce((sum, row) => sum + (row[category] ?? 0), 0),
    ]),
  ) as VerticalRecord<number>;
}
```

`postReport(post, entry, categories, codes)` uses `categories.map((category) => cellOf(entry,
category))` for the cells and makes `vertical` with `Object.fromEntries` over `categories`.
`seatMatrixTotals` passes `matrix.categories` to `postReport` and to `sumVertical`. Change the
comments that say "6 cells" to "the cells of the form".

- [ ] **Step 11: Run the tests and see them pass.**

Run: `pnpm --filter @prb/drives exec vitest run` and `pnpm --filter @prb/drives typecheck`

Expected: all tests of `@prb/drives` PASS (also each R1-11 test and TC-R1-11-27: the committed
reports are byte-equal). The type check passes.

- [ ] **Step 12: Commit.**

```bash
git add packages/drives/src
git commit -m "feat(drives): single OBC form of the seat matrix (R1-89)"
```

---

### Task 2: View mapper and test support (`@prb/drive-config`)

**Files:**

- Modify: `packages/drive-config/src/publish/seat-matrix-view.ts`
- Modify: `packages/drive-config/src/test-support/seat-matrix.ts`,
  `packages/drive-config/src/test-support/index.ts`
- Create: `packages/drive-config/test/seat-matrix-obc-view.unit.test.ts`
- Create: `packages/drive-config/test/seat-matrix-obc-check.unit.test.ts`

**Interfaces:**

- Consumes: `seatMatrixTotals`, `VerticalRecord`, `SeatMatrixFacts.categories` of `@prb/drives`
  (Task 1); `seatMatrixView`, `SM1_VIEW`, `SM1_REPORT`, `seatMatrixEdit`, `SEAT_DRIVE` (exist);
  `runDriveConfigCli(argv, env, io)`, `recordIo()` of `test/support/cli.ts`, `cli(argv, url)` of
  `test/support/record.ts`, `REPO_DRIVES_ROOT`, `configPath(root, code)` of
  `test/support/trees.ts`.
- Produces (exports of `@prb/drive-config/test-support`):
  - `seatSingleObcEdit(config: JsonObject): void` (adds the `posts` and the `seatMatrix` of `SO1`);
  - `seatMixedObcEdit(config: JsonObject): void` (`seatSingleObcEdit`, then the key `OBC-A`
    `{ seats: 10 }` in the `si` entry: the file of TC-R1-89-03 (a));
  - `categoryPickListEdit(codes: readonly string[]): (config: JsonObject) => void` (Task 3 gives
    its body; in this task it is not there yet);
  - `SO1_REPORT` (the object of TC-R1-89-02, `as const`) and `SO1_VIEW: SeatMatrixView`.

- [ ] **Step 1: Add the fixtures.** In `packages/drive-config/src/test-support/seat-matrix.ts`:
      a function `so1Matrix()` with the values of `so1Matrix` of Task 1 Step 2 (the kinds as in
      `sm1Matrix` of this file); `seatSingleObcEdit`; `seatMixedObcEdit`; `SO1_REPORT` (the
      values of `so1Report()` of Task 1 Step 4); and `SO1_VIEW`, made as `SM1_VIEW` is made:

```ts
export const SO1_VIEW: SeatMatrixView = {
  horizontalKinds: SM1_VIEW.horizontalKinds,
  posts: [
    {
      ...SO1_REPORT.posts[0],
      names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(40, { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 }, null),
        SC: sm1Cell(22, { exsm: 1, cv: 2 }, null),
        ST: sm1Cell(6, {}, null),
        OBC: sm1Cell(17, { msp: 1 }, null),
        EWS: sm1Cell(15, { others: 1 }, null),
      },
    },
    {
      ...SO1_REPORT.posts[1],
      names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(8, { cv: 1 }, female(8)),
        SC: sm1Cell(4, {}, female(4)),
        ST: sm1Cell(1, {}, female(1)),
        OBC: sm1Cell(4, {}, female(4)),
        EWS: sm1Cell(3, {}, female(3)),
      },
    },
  ],
  totals: SO1_REPORT.totals,
};
```

Export the new names from `packages/drive-config/src/test-support/index.ts`. `SM1_VIEW` and
`SM1_REPORT` do not change.

- [ ] **Step 2: Write the failing view test.** Create
      `packages/drive-config/test/seat-matrix-obc-view.unit.test.ts`. Copy `PATH`, `bytesOf` and
      `loaded` from `seat-matrix-view.unit.test.ts`.
  - **TC-R1-89-21** `it('TC-R1-89-21 SO1 gives SO1_VIEW with the cells UR, SC, ST, OBC, EWS (Review Focus line 4)')`:

    ```ts
    const config = loaded(seatSingleObcEdit);
    const view = seatMatrixView(config);
    expect(view).toStrictEqual(SO1_VIEW);
    expect(JSON.stringify(view)).toBe(JSON.stringify(SO1_VIEW));
    if (view === null) throw new Error('no view');
    expect(Object.keys(view)).toStrictEqual(['horizontalKinds', 'posts', 'totals']);
    for (const post of view.posts) {
      expect(Object.keys(post.cells)).toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS']);
    }
    expect(JSON.stringify(view)).not.toContain('OBC-');
    expect(view.posts[1]?.names).toStrictEqual({
      en: 'Lady Sub-Inspector',
      bn: 'লেডি সাব-ইন্সপেক্টর',
    });
    ```

    Then, as TC-R1-11-31 does: the view without `names`, `cells` and `horizontalKinds`
    `toStrictEqual` the `seatMatrix` of `runDrive` on the same bytes (the committed
    `v1.candidates.json` and `open-points.json`); `view.posts[0].cells.OBC` is not the object
    `config.facts.seatMatrix.posts[0].vertical.OBC`; a write to `view.posts[0].cells.OBC.seats`
    does not throw, and `config.facts.seatMatrix?.posts[0]?.vertical.OBC?.seats` is still `17`.

  - `it('TC-R1-89-21 (split) SM1 still gives SM1_VIEW')`: `seatMatrixView(loaded(seatMatrixEdit))`
    `toStrictEqual(SM1_VIEW)` and the JSON texts are equal.

- [ ] **Step 3: Write the command test of TC-R1-89-02.** Create
      `packages/drive-config/test/seat-matrix-obc-check.unit.test.ts`. Copy the helpers `seatTree`,
      `check`, `recordWithoutSettings` (reason `'R1-89 single OBC'`), `reportOf` and
      `expectNoTechnicalDetail` from `seat-matrix-check.unit.test.ts`.
  - **TC-R1-89-02 (command)** `it('TC-R1-89-02 (command) check of SO1 passes and its report has the single-form seat matrix')`:
    `run.err` is `[]`; `run.code` is `0`; `reportOf(run).seatMatrix` `toStrictEqual(SO1_REPORT)`;
    `run.stdout()` does not contain `OBC-A`.

- [ ] **Step 4: Run the tests and see the view test fail.**

Run: `pnpm --filter @prb/drives build && pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-obc-view.unit.test.ts test/seat-matrix-obc-check.unit.test.ts`

Expected: TC-R1-89-21 FAILS: the `cells` of the view have the keys `OBC-A` and `OBC-B` with a
cell error (the view reads `VERTICAL_CATEGORIES`; `copyCell` gets `undefined` and throws).
TC-R1-89-21 (split) passes. TC-R1-89-02 (command) passes at once: `check` calls `runDrive`, which
Task 1 changed (see "TDD gaps").

- [ ] **Step 5: Commit the red tests.**

```bash
git add packages/drive-config/src/test-support packages/drive-config/test
git commit -m "test(red): TC-R1-89-21, TC-R1-89-02 (command)"
```

- [ ] **Step 6: Change the view.** In `packages/drive-config/src/publish/seat-matrix-view.ts`:
      import the type `VerticalRecord` (not `VerticalCategory`, and no value
      `VERTICAL_CATEGORIES`); `cells: VerticalRecord<SeatMatrixCellView>`; and:

```ts
cells: Object.fromEntries(
  seatMatrix.categories.flatMap((category) => {
    // The loader gives each cell of `categories`.
    const cell = Object.hasOwn(matrix.vertical, category) ? matrix.vertical[category] : undefined;
    return cell === undefined ? [] : [[category, copyCell(cell)] as const];
  }),
) as VerticalRecord<SeatMatrixCellView>,
```

Change the comments "its 6 cells" to "its cells (R1-89: 5 or 6)".

- [ ] **Step 7: Run the tests and see them pass.**

Run: `pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-obc-view.unit.test.ts test/seat-matrix-obc-check.unit.test.ts test/seat-matrix-view.unit.test.ts test/seat-matrix-check.unit.test.ts` and `pnpm --filter @prb/drive-config typecheck`

Expected: PASS. The type check passes again.

- [ ] **Step 8: Commit.**

```bash
git add packages/drive-config/src/publish
git commit -m "feat(drive-config): the seat matrix view has the cells of the OBC form (R1-89)"
```

---

### Task 3: Link rule: the OBC form against the category pick-list (`@prb/drives`)

**Files:**

- Modify: `packages/drives/src/loader.ts`
- Modify: `packages/drives/test/support/seat-matrix.ts` (pick-list fixtures)
- Modify: `packages/drives/test/seat-matrix-obc-loader.unit.test.ts`,
  `packages/drives/test/seat-matrix-obc-report.unit.test.ts`
- Modify: `packages/eligibility/test/mapping.unit.test.ts` (1 new test)
- Modify: `packages/drive-config/src/test-support/seat-matrix.ts` (`categoryPickListEdit`)
- Modify: `packages/drive-config/test/seat-matrix-obc-check.unit.test.ts`

**Interfaces:**

- Consumes: `CheckedFacts.seatObcForm` and `OBC_FORM_OPTIONS` (Task 1); `EDIT_PROFILE_FIELDS` of
  `edit-window.ts` (already imported in `loader.ts`); `RuleConfig`, `FieldConfig` of `@prb/rules`
  (`FieldConfig` with `type: 'pick_list'` has `options: OptionConfig[]`, each with `code`);
  `CATEGORY_CODES` of `packages/eligibility/src/mapping.ts`.
- Produces: `checkSeatObcForm` (private, `loader.ts`); the test helpers `PL`, `pickList`,
  `renameCategoryField` (`@prb/drives` tests) and `categoryPickListEdit`
  (`@prb/drive-config/test-support`).

- [ ] **Step 1: Add the pick-list fixtures.** In `packages/drives/test/support/seat-matrix.ts`:

```ts
/** The option codes of the category pick-lists of the R1-89 test-case file. */
export const PL = {
  ALL: ['G', 'A', 'B', 'O', 'C', 'T'],
  O: ['G', 'O', 'C', 'T'],
  AB: ['G', 'A', 'B', 'C', 'T'],
  AO: ['G', 'A', 'O', 'C', 'T'],
  BO: ['G', 'B', 'O', 'C', 'T'],
  A: ['G', 'A', 'C', 'T'],
  GCT: ['G', 'C', 'T'],
} as const;

function categoryField(config: JsonObject): JsonObject {
  const form = (config.rules as JsonObject).form as JsonObject;
  const field = (form.fields as JsonObject[]).find((entry) => entry.id === 'category');
  if (field === undefined) {
    throw new Error('no field category');
  }
  return field;
}

/**
 * A change that gives the field `category` the committed options with these codes (in this
 * order), then the extra options. A code that is removed is also removed from the `values` of
 * each age band and each fee row that reads `category`; a band or a row with no value left is
 * removed. So the only error of the file comes from the seat matrix.
 */
export function pickList(
  codes: readonly string[],
  extra: readonly JsonObject[] = [],
): (config: JsonObject) => void {
  return (config) => {
    const field = categoryField(config);
    const options = field.options as JsonObject[];
    field.options = [
      ...codes.map((code) => {
        const option = options.find((entry) => entry.code === code);
        if (option === undefined) {
          throw new Error(`no option ${code}`);
        }
        return option;
      }),
      ...extra,
    ];
    const kept = new Set<unknown>([...codes, ...extra.map((option) => option.code)]);
    const keep = (entry: JsonObject): boolean => {
      const when = entry.when as JsonObject | undefined;
      if (when?.field !== 'category' || !Array.isArray(when.values)) {
        return true;
      }
      when.values = (when.values as unknown[]).filter((code) => kept.has(code));
      return (when.values as unknown[]).length > 0;
    };
    const rules = config.rules as JsonObject;
    const age = rules.age as JsonObject;
    age.bands = (age.bands as JsonObject[]).filter(keep);
    const fee = rules.fee as JsonObject;
    fee.rows = (fee.rows as JsonObject[]).filter(keep);
  };
}

/** A change after which the file has no field with the ID `category` (the ID is `category_x`). */
export function renameCategoryField(config: JsonObject): void {
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (typeof node === 'object' && node !== null) {
      const object = node as JsonObject;
      if (object.field === 'category') {
        object.field = 'category_x';
      }
      Object.values(object).forEach(walk);
    }
  };
  walk(config.rules);
  categoryField(config).id = 'category_x';
}
```

In `packages/drive-config/src/test-support/seat-matrix.ts`, add `categoryPickListEdit(codes)` with
the body of `pickList` (no `extra` parameter), and export it from `test-support/index.ts`.

- [ ] **Step 2: Write the fixture check and the failing link tests.** In
      `packages/drives/test/seat-matrix-obc-loader.unit.test.ts`, add
      `const MISMATCH = 'seat_obc_form_mismatch';`, a helper
      `both(...changes: Change[]): Change` (applies each change in order) and:
  - `it.each(Object.entries(PL))('R1-89 fixtures: K1 with the pick-list %s loads')`:
    `errorsOf(load(edited(SEAT_DRIVE, pickList(codes))))` is `[]`. And
    `it('R1-89 fixtures: K1 with no field category loads')`:
    `errorsOf(load(edited(SEAT_DRIVE, renameCategoryField)))` is `[]`. **These fixture tests must
    pass before the code step.** If 1 fails, repair the helper (not the loader) until the file
    has no error.
  - **TC-R1-89-11** `'TC-R1-89-11 (%s) the single form needs the option O'`: `so1(pickList(PL.x))`:
    (a) `ALL` → `[]`; (b) `O` → `[]`; (c) `AB`, (d) `A`, (e) `GCT` →
    `[err('seatMatrix', MISMATCH, { options: ['O'] })]`.
  - **TC-R1-89-12** `'TC-R1-89-12 (%s) the split form needs the options A and B'`:
    `sm1(pickList(PL.x))`: (a) `ALL` → `[]`; (b) `AB` → `[]`; (c) `O`, (d) `AO`, (e) `BO`,
    (f) `GCT` → `[err('seatMatrix', MISMATCH, { options: ['A', 'B'] })]`.
  - **TC-R1-89-13** `'TC-R1-89-13 (%s) the link uses the option code, not the label (Review Focus line 4)'`:
    (a) `so1(pickList(PL.AB, [{ code: 'X', label: { en: 'OBC', bn: 'ওবিসি' } }]))` and
    (b) `so1(pickList(PL.AB, [{ code: 'Q', label: { en: 'O', bn: 'ও' } }]))` →
    `[err('seatMatrix', MISMATCH, { options: ['O'] })]`;
    (c) `so1` with `pickList(PL.O)` and then the `label` of the option `O` set to
    `{ en: 'Other Backward Classes', bn: 'অন্যান্য অনগ্রসর শ্রেণি' }` → `[]`;
    (d) `sm1(pickList(PL.O, [{ code: 'X', label: { en: 'OBC-A', bn: 'ওবিসি-এ' } }, { code: 'Y', label: { en: 'OBC-B', bn: 'ওবিসি-বি' } }]))`
    → `[err('seatMatrix', MISMATCH, { options: ['A', 'B'] })]`.
  - **TC-R1-89-14** `'TC-R1-89-14 (%s) when the link check runs'`:

    | Part | Copy                                                                  | Expected errors (`toStrictEqual`)                                                                                   |
    | ---- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
    | a    | `sp1(pickList(PL.GCT))`                                               | `[]`                                                                                                                |
    | b    | `edited(SEAT_DRIVE, pickList(PL.O))`                                  | `[]`                                                                                                                |
    | c    | `so1(both(pickList(PL.AB), set({ [`${SI}.OBC-A`]: { seats: 10 } })))` | `[err(SI, MIXED)]`                                                                                                  |
    | d    | `so1(both(pickList(PL.AB), set({ [`${SI}.OBC.seats`]: 18 })))`        | `[err('seatMatrix', MISMATCH, { options: ['O'] }), err(SI, 'seat_total_mismatch', { expected: 100, actual: 101 })]` |
    | e    | `so1(both(pickList(PL.AB), remove('posts')))`                         | `[err('posts', 'missing'), err('seatMatrix', MISMATCH, { options: ['O'] })]`                                        |
    | f    | `so1(renameCategoryField)`                                            | `[err('seatMatrix', MISMATCH, { options: ['O'] })]`                                                                 |

  - In each failing case, check that `Object.keys(error)` is `['path', 'code', 'params']` for
    each error.

- [ ] **Step 3: Write the guard test of the committed drives (TC-R1-89-16).** In
      `packages/drives/test/seat-matrix-obc-report.unit.test.ts`:

```ts
const COMMITTED: [string, number][] = [
  ['kp_si_2023', 1],
  ['kp_cons_2024', 1],
  ['kp_cons_2024', 2],
  ['wbp_cons_2024', 1],
  ['wbp_cons_2024', 2],
  ['wbp_si_2024', 1],
  ['wbp_si_2024', 2],
];

describe('TC-R1-89-16 the committed drive files give the same results', () => {
  it.each(COMMITTED)(
    'TC-R1-89-16 %s v%i: the load, the content hash and the report text',
    (code, n) => {
      const name = `v${String(n)}`;
      const config = driveBytes(code, `${name}.json`);
      const path = drivePath(code, `${name}.json`);
      const committed = driveText(code, `${name}.report.json`);
      const loaded = loadDriveConfig(config, path);
      expect(loaded.ok ? [] : loaded.errors).toStrictEqual([]);
      expect(loaded.ok && loaded.contentHash).toBe(
        (JSON.parse(committed) as { contentHash: string }).contentHash,
      );
      expect(loaded.ok && loaded.facts.seatMatrix).toBeNull();
      const report = runDrive({
        configPath: path,
        config,
        candidates: driveBytes(code, `${name}.candidates.json`),
        openPoints: rootBytes('open-points.json'),
      });
      expect(reportText(report)).toBe(committed);
      expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    },
  );
});
```

This test passes before and after the code step (a guard; see "TDD gaps"). The part
"`git diff main -- drives/` is empty" is a command check in Task 8.

- [ ] **Step 4: Write the code-set test.** In `packages/eligibility/test/mapping.unit.test.ts`,
      add (import `OBC_FORM_OPTIONS` from `@prb/drives`):

```ts
it('TC-R1-89-11 (codes) the option codes of the 2 seat matrix forms are the code sets of OBC', () => {
  expect([OBC_FORM_OPTIONS.single, OBC_FORM_OPTIONS.split]).toStrictEqual(CATEGORY_CODES.OBC);
});
```

This test passes at once (Task 1 made the constant; see "TDD gaps").

- [ ] **Step 5: Write the failing command tests of TC-R1-89-15.** In
      `packages/drive-config/test/seat-matrix-obc-check.unit.test.ts`:
  - **TC-R1-89-15** `it('TC-R1-89-15 (mismatch) check and record of SO1 with the pick-list PL-AB show no technical detail')`:
    the tree of `(config) => { seatSingleObcEdit(config); categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])(config); }`.
    `check`: `code` `2`; `run.err` `[]`; the report has `status` `'invalid_config'`, `errors`
    `toStrictEqual([{ path: 'seatMatrix', code: 'seat_obc_form_mismatch', params: { options: ['O'] } }])`
    and no own key `seatMatrix`. `recordWithoutSettings`: `code` `1`; `err`
    `toStrictEqual(['seatMatrix: seat_obc_form_mismatch'])`.
  - `it('TC-R1-89-15 (mixed) check and record of SO1 with OBC and OBC-A in the si entry')`: the
    tree of `seatMixedObcEdit`. `check`: `code` `2`; `errors`
    `toStrictEqual([{ path: 'seatMatrix.posts[0].vertical', code: 'seat_obc_form_mixed', params: {} }])`;
    no key `seatMatrix`. `record`: `code` `1`; `err`
    `toStrictEqual(['seatMatrix.posts[0].vertical: seat_obc_form_mixed'])`.
  - In the 2 tests, for each line of `[...run.out, ...run.err, ...recorded.out, ...recorded.err]`:
    `expectNoTechnicalDetail(lines)`; no line contains `Sub-Inspector`; no line contains `"seats"`.

- [ ] **Step 6: Run the tests and see them fail.**

Run: `pnpm --filter @prb/drives exec vitest run test/seat-matrix-obc-loader.unit.test.ts test/seat-matrix-obc-report.unit.test.ts` and `pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-obc-check.unit.test.ts`

Expected: the fixture tests PASS. TC-R1-89-11 (c) to (e), TC-R1-89-12 (c) to (f), TC-R1-89-13
(a), (b), (d), TC-R1-89-14 (d), (e), (f) and TC-R1-89-15 (mismatch) FAIL: the error list has no
`seat_obc_form_mismatch` (the load is `ok: true`, or it has only the other error). The other
parts, TC-R1-89-15 (mixed) and TC-R1-89-16 pass at once.

- [ ] **Step 7: Commit the red tests.**

```bash
git add packages/drives/test packages/eligibility/test packages/drive-config/src/test-support packages/drive-config/test
git commit -m "test(red): TC-R1-89-11 to TC-R1-89-16"
```

- [ ] **Step 8: Add the link check.** In `packages/drives/src/loader.ts` (import
      `OBC_FORM_OPTIONS` from `./seat-matrix.js` and the type `ObcForm` from `./types.js`), below
      `checkEditFields`:

```ts
/**
 * R1-89: the OBC form of the seat matrix agrees with the option codes of the category field. The
 * single form needs the option `O`; the split form needs `A` and `B` (a list with `A`, `B` and `O`
 * is valid for the 2 forms). No category field, or a field that is not a pick-list: no option
 * (deny by default). Only the code counts, not the label.
 */
function checkSeatObcForm(rules: RuleConfig | null, form: ObcForm | null, errors: ErrorList): void {
  if (rules === null || form === null) {
    return;
  }
  const field = rules.form.fields.find((entry) => entry.id === EDIT_PROFILE_FIELDS.category);
  const options = field?.type === 'pick_list' ? field.options.map((option) => option.code) : [];
  const needed = OBC_FORM_OPTIONS[form];
  if (!needed.every((code) => options.includes(code))) {
    errors.add('seatMatrix', 'seat_obc_form_mismatch', { options: [...needed] });
  }
}
```

In `checkRules`, after the line `checkEditFields(config, checked.facts?.editWindow ?? null, errors);`:

```ts
checkSeatObcForm(config, checked.seatObcForm, errors);
```

- [ ] **Step 9: Run the tests and see them pass.**

Run: `pnpm --filter @prb/drives exec vitest run` (with the coverage: `pnpm --filter @prb/drives test`), then `pnpm --filter @prb/drives build && pnpm --filter @prb/drive-config exec vitest run test/seat-matrix-obc-check.unit.test.ts test/seat-matrix-check.unit.test.ts` and `pnpm --filter @prb/eligibility exec vitest run test/mapping.unit.test.ts`

Expected: PASS. The line coverage of `@prb/drives` is 95 % or more (the threshold of its
`vitest.config.ts`). Each R1-11 test passes: `SM1` is on `kp_si_2023`, whose list has `A` and `B`.

- [ ] **Step 10: Commit.**

```bash
git add packages/drives/src/loader.ts
git commit -m "feat(drives): the OBC form of the seat matrix agrees with the category pick-list (R1-89)"
```

---

### Task 4: Record of a single-form version (`@prb/drive-config`, integration)

No product code: `record` calls the loader. The tests pin that the single form follows the version
rules and the audit rules of R1-10. **They need Docker: they run only in CI.**

**Files:**

- Create: `packages/drive-config/test/seat-matrix-obc-record.test.ts`

**Interfaces:**

- Consumes: `startConfigWorld()`, `withClient`, `MIGRATOR_PASSWORD`, `ConfigWorld`, `Counts` of
  `test/support/world.ts`; `cli`, `createdLines`, `expectSafeOutput`, `removeTrees`,
  `seatTree(versions: readonly { version: number; edit: (config: JsonObject) => void }[]): Promise<string>`
  of `test/support/record.ts`; `configPath(root, code, version)` of `test/support/trees.ts`;
  `readConfigVersion(db, code, version)` of `../src/index.js`; `seatMatrixView`; `SO1_VIEW`,
  `seatSingleObcEdit`, `seatMixedObcEdit`, `seatMatrixEdit`, `categoryPickListEdit`, `SEAT_DRIVE`.

- [ ] **Step 1: Write the tests.** Copy the set-up of `seat-matrix-record.test.ts`: `world`,
      `ARGS` (reason `'R1-89 single OBC'`), `recordVersion`, `g1`, `difference`, `versionRows`,
      `beforeAll` (the tree `so2Root = await seatTree([{ version: 2, edit: seatSingleObcEdit }])`),
      `beforeEach(() => g1(so2Root))`, `afterAll`.
  - **TC-R1-89-24** `it('TC-R1-89-24 a record of SO2 stores the single-form seat matrix and writes the audit rows of each record')`:
    - `run.out` `toStrictEqual(['drive kp_si_2023 version 2: recorded'])`; `run.err` `[]`;
      `run.code` `0`;
    - the difference of `world.counts()` `toMatchObject({ versionRows: 1, recordEvents: 1, auditEvents: 1, versionChanges: 1, driveDatabases: 0, registryRows: 0 })`;
    - `versionRows(2)` has 1 row; its `content_hash` is the `contentHash` of the report of
      `cli(['check', configPath(so2Root, SEAT_DRIVE, 2), '--root', so2Root], null)`;
    - with the `prb_app` login: `readConfigVersion(app, SEAT_DRIVE, 2)` is `ok`;
      `seatMatrixView(read)` `toStrictEqual(SO1_VIEW)`; `read.facts.posts?.[0]?.names.bn` is
      `'সাব-ইন্সপেক্টর'` (Review Focus line 4);
    - the query of `audit_event` with the action `drive_config.recorded` and the object ID
      `kp_si_2023/2` gives exactly
      `[{ action: 'drive_config.recorded', object_type: 'drive_config', object_id: 'kp_si_2023/2' }]`;
    - a record of `SM2` (`seatTree([{ version: 2, edit: seatMatrixEdit }])`) in a new `g1` gives a
      count difference that `toStrictEqual` the difference of the record of `SO2`.
  - **TC-R1-89-25** `it.each` `'TC-R1-89-25 (%s) a refused single-form file writes no row'`. Make
    the tree with `seatTree([{ version: 2, edit: seatSingleObcEdit }])`. Then read
    `configPath(root, SEAT_DRIVE, 2)`, apply the second change to the parsed object and write the
    file again (`editedVersionFiles` throws for a file that does not load; TC-R1-11-34 does the
    same): (a) `categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])`; (b) the key `OBC-A`
    `{ seats: 10 }` in the `si` entry. Expected: (a) `run.err`
    `toStrictEqual(['seatMatrix: seat_obc_form_mismatch'])`; (b)
    `toStrictEqual(['seatMatrix.posts[0].vertical: seat_obc_form_mixed'])`. Each: `run.code` `1`;
    `versionRows(2)` is `[]`; `world.counts()` `toStrictEqual(before)`;
    `expectSafeOutput(run, [MIGRATOR_PASSWORD])`; no output line contains `Sub-Inspector` or
    `"seats"`.
  - **TC-R1-89-26** `it('TC-R1-89-26 a repeated record is already recorded; a split-form version 2 is a version conflict')`:
    record `SO2`; read `versionRows(2)` as `stored`; (a) the same record again: `out`
    `['drive kp_si_2023 version 2: already recorded']`, `code` `0`, the counts do not change;
    (b) `recordVersion(await seatTree([{ version: 2, edit: seatMatrixEdit }]), 2)`: `err`
    `['drive kp_si_2023 version 2: version_conflict']`, `code` `1`; `versionRows(2)`
    `toStrictEqual([stored])`; `stored.content` contains `"OBC"` and does not contain `"OBC-A"`;
    the counts do not change.

- [ ] **Step 2: Check the file without Docker.**

Run: `pnpm --filter @prb/drive-config typecheck` and `pnpm --filter @prb/drive-config exec eslint test/seat-matrix-obc-record.test.ts`

Expected: PASS. The test run itself is in CI (no Docker in this session).

- [ ] **Step 3: Commit.**

```bash
git add packages/drive-config/test/seat-matrix-obc-record.test.ts
git commit -m "test: TC-R1-89-24, TC-R1-89-25, TC-R1-89-26 (record of a single-form version)"
```

---

### Task 5: Admin API answer with the single form (`apps/api`, integration)

No product code: `drive-publish.dto.ts` uses the type `SeatMatrixView` of
`@prb/drive-config/publish`, and `drive-publish.service.ts` calls `seatMatrixView`. **The tests
need Docker: they run only in CI.**

**Files:**

- Create: `apps/api/test/drive-publish-seat-matrix-obc.test.ts`

**Interfaces:**

- Consumes: `usePublishWorld()`, `versionOf(code, version)`, `compareOf(code, query)`,
  `PublishWorld` (`g1()`, `recordEdited(code, version, edit)`, `putVersion(code, version, config)`,
  `send(name, method, path, options?)`, `cookie(name)`, `auditCounts()`, `auditEvents(action)`,
  `snapshot()`, `nothingChanged(before)`, `hashOf(code, version)`, `account(name)`) of
  `apps/api/test/publish-world.ts`; `IPA`, `expectActor`, `expectError`, `Row` of
  `apps/api/test/staff-world.ts`; `DEFAULT_DRIVES_ROOT` of `@prb/drive-config`; `SO1_VIEW`,
  `seatSingleObcEdit`, `seatMixedObcEdit`, `seatMatrixEdit`, `categoryPickListEdit`, `JsonObject`
  of `@prb/drive-config/test-support`.

- [ ] **Step 1: Write the tests.** Copy `lastEvent` of `drive-publish-seat-matrix.test.ts`.

```ts
const SEAT_DRIVE = 'kp_si_2023';

// HO: G1, and kp_si_2023 version 2 = SO2 recorded.
async function ho(w: PublishWorld): Promise<void> {
  await w.g1();
  await w.recordEdited(SEAT_DRIVE, 2, seatSingleObcEdit);
}

// HS: H of R1-11 (version 2 = SM2), and version 3 = SO3 recorded.
async function hs(w: PublishWorld): Promise<void> {
  await w.g1();
  await w.recordEdited(SEAT_DRIVE, 2, seatMatrixEdit);
  await w.recordEdited(SEAT_DRIVE, 3, seatSingleObcEdit);
}
```

- **TC-R1-89-27** `it('TC-R1-89-27 the answer of a single-form version has the cells UR, SC, ST, OBC, EWS (Review Focus line 4)')`:
  `ho`; read version 1 first (`first`, `firstEvent`), as TC-R1-11-36 does; then
  `GET versionOf(SEAT_DRIVE, 2)` as `SA1`: status `200`; `cache-control` `no-store`; the sorted
  keys of the body are the sorted keys of `first.body`; `body.seatMatrix`
  `toStrictEqual(SO1_VIEW)`; `JSON.stringify(body.seatMatrix)` is `JSON.stringify(SO1_VIEW)` (the
  key order `UR, SC, ST, OBC, EWS` in `cells`, `vertical` and `totals.vertical`); `res.text`
  contains `সাব-ইন্সপেক্টর` and does not contain `\\u09` or `OBC-A`; audit: `event` +1, `change`
  +0; the last event `drive_config.version_read` has `object_type` `drive_config` and `object_id`
  `kp_si_2023/2`; `Object.keys(event)` `toStrictEqual(Object.keys(firstEvent))`; the JSON text of
  the event does not contain `seats`, `seatMatrix`, `OBC` or `Sub-Inspector`.
- **TC-R1-89-28** `it('TC-R1-89-28 a caller without config.read gets no seat data and writes no audit row')`:
  `ho`; `w.cookie('PU1')`, `w.cookie('PA1')`; `before = auditCounts()`; (a) no cookie:
  `expectError(res, 401, 'unauthorized')`; (b) `PU1`: `expectError(res, 403, 'forbidden')`; in (a)
  and (b) `res.text` does not contain `seatMatrix`, `OBC`, `Sub-Inspector` or `সাব`;
  `auditCounts()` `toStrictEqual(before)`; (c) `PA1`: `200`, `seatMatrix`
  `toStrictEqual(SO1_VIEW)`, `event` +1, the last event `drive_config.version_read` for
  `kp_si_2023/2` with the actor `PA1` (`expectActor`).
- **TC-R1-89-29** `it('TC-R1-89-29 a stored text that the loader refuses now gives seatMatrix null and no detail')`:
  `ho`; make 2 objects from the committed `kp_si_2023/v1.json` (read with `readFile` from
  `DEFAULT_DRIVES_ROOT`, as TC-R1-11-39 does): version 3 (`version` 3, `rules.version`
  `kp_si_2023.v3`, `seatMixedObcEdit`) and version 4 (`version` 4, `rules.version`
  `kp_si_2023.v4`, `seatSingleObcEdit`, then `categoryPickListEdit(['G', 'A', 'B', 'C', 'T'])`);
  `w.putVersion(SEAT_DRIVE, 3, ...)`, `w.putVersion(SEAT_DRIVE, 4, ...)`. For each of the 2
  versions, `GET` as `SA1`: `200`; `body.labels` `toStrictEqual({ fields: {}, documents: {} })`;
  `body.seatMatrix` is `null`; `res.text` does not contain `seat_obc_form_mixed`,
  `seat_obc_form_mismatch`, `select `, `Error` or `   at`; `event` +1 with the object ID
  `kp_si_2023/3` or `kp_si_2023/4`.
- **TC-R1-89-30** `it('TC-R1-89-30 a single-form version follows the 2-person publish')`: `ho`;
  the steps and the assertions of TC-R1-11-40 up to the audit loop: prepare by `SA1` → `200`
  `prepared`; approve by `SA1` with the `contentHash` of `w.hashOf(SEAT_DRIVE, 2)` →
  `expectError(own, 403, 'approver_is_preparer')` and `w.nothingChanged(before)`; approve by
  `SA2` → `200` `approved`; publish by `SA1` → `200` `awaiting_recheck`; for each of
  `drive_config.prepared`, `drive_config.approved`, `drive_config.published`: exactly 1 event with
  the object ID `kp_si_2023/2`. Also check that no event of these 3 actions has another object ID
  of `kp_si_2023`.
- **TC-R1-89-31** `it('TC-R1-89-31 the compare of a split-form version and a single-form version shows the 6 changes')`:
  `hs`; `GET compareOf(SEAT_DRIVE, 'from=2&to=3')` as `SA1`: `200`; `sections.other` has length 6
  and `toEqual(expect.arrayContaining([...]))` with, for each of
  `['seatMatrix.posts[0].vertical', 'seat post si']` and
  `['seatMatrix.posts[1].vertical', 'seat post lsi']`:
  `expect.objectContaining({ path: `${p}.OBC-A`, item, change: 'removed' })`,
  `expect.objectContaining({ path: `${p}.OBC-B`, item, change: 'removed' })`,
  `expect.objectContaining({ path: `${p}.OBC`, item, change: 'added' })`; `dates`, `eligibility`,
  `form`, `fees` are `[]`; the count of the events `drive_config.compared` is +1.

- [ ] **Step 2: Check the file without Docker.**

Run: `pnpm --filter @prb/drive-config build && pnpm --filter @prb/api typecheck` and `pnpm --filter @prb/api exec eslint test/drive-publish-seat-matrix-obc.test.ts`

Expected: PASS. The test run itself is in CI.

- [ ] **Step 3: Commit.**

```bash
git add apps/api/test/drive-publish-seat-matrix-obc.test.ts
git commit -m "test: TC-R1-89-27 to TC-R1-89-31 (admin API answer of a single-form version)"
```

---

### Task 6: Console tables for the 2 forms (`apps/console`)

**Files:**

- Modify: `apps/console/lib/admin-api.server.ts` (types)
- Modify: `apps/console/components/drives/SeatMatrixTable.tsx`
- Modify: `apps/console/test/seat-matrix-table.test.tsx`

**Interfaces:**

- Consumes: `DataTable`, `formatNumber`, `DataTableColumn` of `@prb/ui`; `DRIVE_TEXT` of
  `apps/console/lib/messages.ts` (no new text); the helpers `render`, `headOf`, `rowsOf`, `cell`,
  `female`, `VIEW`, `SI`, `LSI`, `NOT_GIVEN`, `GENDER_HEAD`, `GENDER_ROWS` of the test file.
- Produces: `SeatCategory` with `OBC` and `SeatRecord<T>` (see "Types and signatures");
  `SeatMatrixTable({ seatMatrix }: { seatMatrix: SeatMatrixView | null })` (no change of the
  signature).

- [ ] **Step 1: Write the failing tests.** In `apps/console/test/seat-matrix-table.test.tsx`, add
      a constant `SINGLE_VIEW: SeatMatrixView` (a literal copy of `SO1_VIEW`: the kinds of `VIEW`;
      `si` `vertical` `{ UR: 40, SC: 22, ST: 6, OBC: 17, EWS: 15 }`, `horizontal` and `byGender`
      as in `VIEW`, `cells` `UR`, `SC`, `ST`, `EWS` as in `VIEW` and `OBC: cell(17, { msp: 1 }, null)`;
      `lsi` `vertical` `{ UR: 8, SC: 4, ST: 1, OBC: 4, EWS: 3 }`, `cells.OBC` `cell(4, {}, female(4))`;
      `totals.vertical` `{ UR: 48, SC: 26, ST: 7, OBC: 21, EWS: 18 }`) and a new `describe`:
  - **TC-R1-89-22** `it('TC-R1-89-22 the tables of a single-form matrix have the column OBC (Review Focus line 4)')`:

    ```ts
    const html = render(SINGLE_VIEW);
    expect(headOf(html, 'Vertical seats')).toEqual([
      'Post',
      'Total',
      'UR',
      'SC',
      'ST',
      'OBC',
      'EWS',
    ]);
    expect(rowsOf(html, 'Vertical seats')).toEqual([
      [SI, '100', '40', '22', '6', '17', '15'],
      [LSI, '20', '8', '4', '1', '4', '3'],
      ['Total', '120', '48', '26', '7', '21', '18'],
    ]);
    expect(rowsOf(html, 'Horizontal seats')).toEqual([
      [SI, '3', '6', '2', '1', '1', '1'],
      [LSI, '0', '1', '0', '0', '0', '0'],
      ['Total', '3', '7', '2', '1', '1', '1'],
    ]);
    expect(headOf(html, 'Seats by gender')).toEqual(GENDER_HEAD);
    expect(rowsOf(html, 'Seats by gender')).toEqual(GENDER_ROWS);
    const si = 'Seats of Sub-Inspector by category';
    expect(headOf(html, si)).toEqual([
      'Category',
      'Seats',
      'Ex-servicemen',
      'Civic volunteer',
      'Home guard / NVF',
      'MSP',
      'Sports',
      'Others',
      'Male',
      'Female',
      'Third gender',
    ]);
    expect(rowsOf(html, si)).toEqual([
      ['UR', '40', '2', '4', '2', '0', '1', '0', ...NOT_GIVEN],
      ['SC', '22', '1', '2', '0', '0', '0', '0', ...NOT_GIVEN],
      ['ST', '6', '0', '0', '0', '0', '0', '0', ...NOT_GIVEN],
      ['OBC', '17', '0', '0', '0', '1', '0', '0', ...NOT_GIVEN],
      ['EWS', '15', '0', '0', '0', '0', '0', '1', ...NOT_GIVEN],
      ['Total', '100', '3', '6', '2', '1', '1', '1', ...NOT_GIVEN],
    ]);
    const lsiRows = rowsOf(html, 'Seats of Lady Sub-Inspector by category');
    expect(lsiRows).toHaveLength(6);
    expect(lsiRows[3]).toEqual(['OBC', '4', '0', '0', '0', '0', '0', '0', '0', '4', '0']);
    expect(html).not.toContain('OBC-A');
    expect(html).not.toContain('OBC-B');
    expect(html).toContain('<span lang="bn">সাব-ইন্সপেক্টর</span>');
    ```

    Then the loop of TC-R1-11-41 over each table (1 `caption`; each `th` of the `thead` has
    `scope="col"`) and `expect(html).not.toMatch(/<(input|select|textarea|button|form)\b/)`.

  - **TC-R1-89-23** `it('TC-R1-89-23 the split form stays; the largest numbers of a single-form matrix; no matrix')`:
    (a) `render(VIEW)`: the head of "Vertical seats" is
    `['Post', 'Total', 'UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS']`; the rows are `VERTICAL_ROWS`;
    the first column of the rows of "Seats of Sub-Inspector by category" is
    `['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS', 'Total']`; no head cell is `'OBC'`.
    (b) a view with 1 kind `{ code: 'k01', names: { en: 'k01', bn: 'এক' } }`, 1 post `p01`
    (`names` `{ en: 'p01', bn: 'পদ এক' }`, `total` `1_000_000`, `vertical`
    `{ UR: 0, SC: 0, ST: 0, OBC: 1_000_000, EWS: 0 }`, `horizontal` `{ k01: 1_000_000 }`,
    `byGender` `{ M: 1_000_000, F: 0, T: 0 }`, `cells.OBC`
    `{ seats: 1_000_000, horizontal: { k01: 1_000_000 }, byGender: { M: 1_000_000, F: 0, T: 0 } }`,
    the other 4 cells `{ seats: 0, horizontal: { k01: 0 }, byGender: { M: 0, F: 0, T: 0 } }`) and
    the same numbers in `totals`: the head of "Vertical seats" is
    `['Post', 'Total', 'UR', 'SC', 'ST', 'OBC', 'EWS']`; its rows are
    `[['p01 (পদ এক)', '10,00,000', '0', '0', '0', '10,00,000', '0'], ['Total', '10,00,000', '0', '0', '0', '10,00,000', '0']]`;
    the head of "Seats of p01 by category" is
    `['Category', 'Seats', 'k01', 'Male', 'Female', 'Third gender']` and its row 3 is
    `['OBC', '10,00,000', '10,00,000', '10,00,000', '0', '0']`.
    (c) `render(null)`: contains `This version has no seat matrix.`; does not contain `<table`.

  **Changed existing test (the fixture only).** TC-R1-11-42 (c) builds `noKinds` with
  `post.cells['OBC-A']` and `post.cells['OBC-B']`, which are optional with the new type. Change
  only the `cells` of that fixture:
  - old: an object literal with the 6 keys, each `{ ...post.cells.<key>, horizontal: {} }`;
  - new:
    `cells: Object.fromEntries(Object.entries(post.cells).map(([key, value]) => [key, { ...value, horizontal: {} }])) as SeatPostView['cells']`
    (import the type `SeatPostView`).

  The assertions of TC-R1-11-42 do not change.

- [ ] **Step 2: Run the tests and see them fail.**

Run: `pnpm --filter @prb/console exec vitest run test/seat-matrix-table.test.tsx`

Expected: TC-R1-89-22 and TC-R1-89-23 (b) FAIL: the head of "Vertical seats" has `OBC-A` and
`OBC-B` and no `OBC`, and the render of a row by category reads `seats` of a cell that is not
there (a `TypeError`). TC-R1-89-23 (a) and (c) and each R1-11 test pass.

- [ ] **Step 3: Commit the red tests.**

```bash
git add apps/console/test/seat-matrix-table.test.tsx
git commit -m "test(red): TC-R1-89-22, TC-R1-89-23"
```

- [ ] **Step 4: Change the types and the component.** Apply the block
      `apps/console/lib/admin-api.server.ts` of "Types and signatures" (change the comments "its
      6 cells" to "its cells"). In `SeatMatrixTable.tsx`:

```ts
const SPLIT_CATEGORIES: readonly SeatCategory[] = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const SINGLE_CATEGORIES: readonly SeatCategory[] = ['UR', 'SC', 'ST', 'OBC', 'EWS'];

// R1-89: a matrix has 1 OBC form. The own key OBC of the totals gives the single form.
function categoriesOf(view: SeatMatrixView): readonly SeatCategory[] {
  return Object.hasOwn(view.totals.vertical, 'OBC') ? SINGLE_CATEGORIES : SPLIT_CATEGORIES;
}

function verticalColumns(categories: readonly SeatCategory[]): DataTableColumn[] {
  return [
    POST_COLUMN,
    { key: 'total', label: DRIVE_TEXT.seatTotal, numeric: true },
    ...categories.map((category) => ({
      key: `vertical:${category}`,
      label: category,
      numeric: true,
    })),
  ];
}
```

- Remove the constants `CATEGORIES` and `VERTICAL_COLUMNS`.
- `verticalRow(first, total, vertical, categories)`: each number is read from an own key
  (`Object.hasOwn(vertical, category) ? (vertical[category] ?? 0) : 0`).
- `PostTable` gets the prop `categories`. Its category rows are made with `flatMap`: a category
  with no own cell in `post.cells` gives no row; the other rows are as before.
- `Matrix` calls `categoriesOf(view)` 1 time and passes the list to `verticalColumns`, to each
  `verticalRow` and to each `PostTable`.
- The column head and the row head stay the code text (decision P5). `messages.ts` does not
  change.

- [ ] **Step 5: Run the tests and see them pass.**

Run: `pnpm --filter @prb/console exec vitest run test/seat-matrix-table.test.tsx test/drive-pages.test.tsx` and `pnpm --filter @prb/console typecheck`

Expected: PASS.

- [ ] **Step 6: Commit.**

```bash
git add apps/console/lib/admin-api.server.ts apps/console/components/drives/SeatMatrixTable.tsx apps/console/test/seat-matrix-table.test.tsx
git commit -m "feat(console): the seat matrix tables show the single OBC column (R1-89)"
```

(The file of the tests is in this commit only for the fixture change of TC-R1-11-42 (c), if it was
not in the red commit. Put the fixture change into the red commit when possible.)

---

### Task 7: Console e2e with the single form (`apps/console/e2e/admin`)

No product code. **The test needs Docker and Chromium: it runs only in CI.**

**Files:**

- Modify: `apps/console/e2e/admin/services.ts` (`EditName`, `EDITS`)
- Modify: `apps/console/e2e/admin/seat-matrix.spec.ts` (1 new test)

**Interfaces:**

- Consumes: `world.drivesWorld()`, `world.recordEdited(code: string, version: number, edit: EditName)`,
  `signInInBrowser(page, world, name)`, `tableOf(page, caption)`, `tableTexts(table)`,
  `expectNoAxeViolations(page)`, the local `asNewSignIn(browser, world, name, fn)`;
  `seatSingleObcEdit` of `@prb/drive-config/test-support`.

- [ ] **Step 1: Add the edit name.** In `apps/console/e2e/admin/services.ts`:
      `export type EditName = 'K2F' | 'SM2' | 'K2A' | 'SO2';`, the entry `SO2: seatSingleObcEdit`
      in `EDITS`, the import of `seatSingleObcEdit`, and 1 sentence in the comment above
      `EditName`: "R1-89: SO2, version 1 with the posts and the single-form seat matrix of SO1."

- [ ] **Step 2: Write the test.** In `apps/console/e2e/admin/seat-matrix.spec.ts`, add:

```ts
test('TC-R1-89-32 the version page shows the single OBC column (Review Focus line 4)', async ({
  page,
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.recordEdited(CODE, 2, 'SO2');
  await signInInBrowser(page, world, 'SA1');

  const answer = await page.goto(`/drives/${CODE}/versions/2`);
  expect(answer?.status()).toBe(200);
  const heading = (name: string) =>
    page.locator('main').getByRole('heading', { level: 2, name, exact: true });
  await expect(heading('Test candidates')).toBeVisible();
  await expect(heading('Seat matrix')).toBeVisible();
  const headings = await page.locator('main h2').allInnerTexts();
  const candidates = headings.indexOf('Test candidates');
  expect(candidates).toBeGreaterThanOrEqual(0);
  expect(headings.indexOf('Seat matrix')).toBeGreaterThan(candidates);

  await expect
    .poll(() => tableTexts(tableOf(page, 'Vertical seats')))
    .toEqual({
      head: ['Post', 'Total', 'UR', 'SC', 'ST', 'OBC', 'EWS'],
      rows: [
        [SI, '100', '40', '22', '6', '17', '15'],
        [LSI, '20', '8', '4', '1', '4', '3'],
        ['Total', '120', '48', '26', '7', '21', '18'],
      ],
    });
  // The tables "Horizontal seats" and "Seats by gender": the 2 expect.poll blocks of TC-R1-11-43.
  const byCategory = tableOf(page, 'Seats of Sub-Inspector by category').locator('tbody tr');
  await expect(byCategory).toHaveCount(6);
  await expect
    .poll(async () => (await byCategory.nth(3).locator('th, td').allInnerTexts()).slice(0, 2))
    .toEqual(['OBC', '17']);
  const section = page.locator('section[aria-labelledby="seat-matrix-heading"]');
  await expect(section).not.toContainText('OBC-A');
  await expect(section).not.toContainText('OBC-B');
  await expect(
    page.locator('main').getByText('সাব-ইন্সপেক্টর', { exact: true }).first(),
  ).toHaveAttribute('lang', 'bn');
  await expect(section.locator('input, select, textarea, button, form')).toHaveCount(0);
  await expectNoAxeViolations(page);

  // A caller without the permission (design §16).
  await asNewSignIn(browser, world, 'PU1', async (other) => {
    const refused = await other.goto(`/drives/${CODE}/versions/2`);
    expect(refused?.status()).toBe(403);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    const body = await other.locator('body').innerText();
    expect(body).not.toContain('Seat matrix');
    expect(body).not.toContain('OBC');
    expect(body).not.toContain('Sub-Inspector');
  });
});
```

Copy the 2 `expect.poll` blocks of "Horizontal seats" and "Seats by gender" from TC-R1-11-43 in
place of the comment. TC-R1-11-43 does not change.

- [ ] **Step 3: Check the files without Docker.**

Run: `pnpm --filter @prb/console typecheck` and `pnpm --filter @prb/console lint`

Expected: PASS. The e2e run itself is in CI.

- [ ] **Step 4: Commit.**

```bash
git add apps/console/e2e/admin/services.ts apps/console/e2e/admin/seat-matrix.spec.ts
git commit -m "test: TC-R1-89-32 (console e2e of a single-form version)"
```

---

### Task 8: Documents, gates, roadmap

**Files:**

- Modify: `README.md` (the section of the drive file format, near lines 3852 to 3899)
- Modify: `ROADMAP.md` (row R1-89 only)

- [ ] **Step 1: README.** In the bullet "`posts`: 1 to 50 entries ...":
  - replace "`vertical` has the 6 categories `UR`, `SC`, `ST`, `OBC-A`, `OBC-B`, `EWS`, each a
    cell" with: "`vertical` has the categories of 1 of 2 forms, each a cell: the single form `UR`,
    `SC`, `ST`, `OBC`, `EWS` (R1-89; the current drives), or the split form `UR`, `SC`, `ST`,
    `OBC-A`, `OBC-B`, `EWS` (the past drives)";
  - replace "the 6 `seats` of a post" with "the `seats` of the cells of a post" and "in each of
    its 6 cells" with "in each of its cells";
  - add at the end of the bullet: "A matrix has 1 form: an entry with `OBC` and with `OBC-A` or
    `OBC-B`, and an entry whose form is not the form of the first entry that has one, gets
    `seat_obc_form_mixed` at its `vertical`. The form agrees with the option codes of the form
    field `category`: the single form needs the option `O`, the split form needs `A` and `B`
    (`seat_obc_form_mismatch` at `seatMatrix`; `params.options` has the needed codes). A file with
    a seat matrix and no field `category` is refused. The check is for 1 file: a later version can
    have the other form (open owner question)."
  - In the list of the codes, add `seat_obc_form_mixed`, `seat_obc_form_mismatch` after
    `gender_split_partial`.
  - In "The candidate file and the report", replace "the sum of the splits of its 6 cells" with
    "the sum of the splits of its cells", and add: "The `vertical` of a post and of the totals has
    the keys of the form of the matrix (`OBC`, or `OBC-A` and `OBC-B`)."

  No new command, setting or operation: the runbook does not change.

- [ ] **Step 2: Static checks and unit tests.**

Run: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, then `pnpm --filter @prb/drives test`, `pnpm --filter @prb/eligibility test`, `pnpm --filter @prb/console test`

Expected: PASS. `@prb/drives` has 95 % line coverage or more. (`pnpm --filter @prb/drive-config
test` and `pnpm --filter @prb/api test` need Docker: CI.)

- [ ] **Step 3: The drive files (TC-R1-89-16, command part).**

Run: `git fetch origin main && git diff origin/main -- drives/`

Expected: no output. Also `git diff origin/main --stat -- .github/workflows/ci.yml 'packages/**/migrations/**'`
gives no output.

- [ ] **Step 4: Commit the documents.**

```bash
git add README.md
git commit -m "docs: README: the single OBC form of the seat matrix (R1-89)"
```

- [ ] **Step 5: Item gate.** Run the item-gate workflow (`.claude/workflows/item-gate.js`).
      Repair each confirmed "important" finding (a failing test first, then the repair). Run the
      gate again until `passed: true`.

- [ ] **Step 6: Pull request.** Push the branch. Open a draft pull request. The body has:
  - "Migrations: none."
  - the open questions for the owner (section below), each with its options and the
    recommendation;
  - the TDD gaps (section below);
  - the changed existing tests (section below, old → new);
  - the test-case edits (section below, old → new);
  - "Bengali draft texts: none" (this item adds no i18n key; the Bengali texts of the fixtures
    are test data);
  - the note of "Design conflicts".

  Read the 19 checks (16 before R1-98). The integration and e2e tests (TC-R1-89-24 to TC-R1-89-32) run here for the
  first time: repair each failure with a new commit (a product fault gets a failing test first).
  Mark the pull request ready only when the 19 checks are green. Report the head commit and the
  19 checks. Do not merge.

- [ ] **Step 7: Roadmap.** In `ROADMAP.md`, change only the row R1-89: the state to `done` and the
      PR column to the link of the pull request (lead brief). Commit:
      `docs: ROADMAP: R1-89 done`.

---

## TDD gaps (for the pull request body)

| Test                                                                          | Gap                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-89-05 (a), (b), (d), (e)                                                | Green at once: they pin R1-11 behaviour that must not change.                                                                                                    |
| TC-R1-89-02 (command)                                                         | Green at once in Task 2: `check` has no code change; Task 1 changed `runDrive`.                                                                                  |
| TC-R1-89-11 (a), (b), (codes); 12 (a), (b); 13 (c); 14 (a) to (c); 15 (mixed) | Green at once in Task 3: valid files, the form error of Task 1, and the constant of Task 1.                                                                      |
| TC-R1-89-16                                                                   | A guard: green before and after. The committed drive files have no seat matrix.                                                                                  |
| TC-R1-89-23 (a), (c)                                                          | Green at once: they pin the split form and the text for no matrix.                                                                                               |
| TC-R1-89-24 to TC-R1-89-31                                                    | No product code in their tasks (`record`, the API and the DTO do not change). No red run and no local run: Docker is not available; CI runs them the first time. |
| TC-R1-89-32                                                                   | No product code in its task. No local run: CI runs it the first time.                                                                                            |

## Changed existing tests (for the pull request body)

| Test                                                                    | Old                                                                              | New                                                                                     | Reason                                                               |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| TC-R1-11-15 (b), `packages/drives/test/seat-matrix-loader.unit.test.ts` | `unknown_key` at `...posts[0].vertical.OBC` and `missing` at `...vertical.OBC-A` | 1 error `seat_obc_form_mixed` at `seatMatrix.posts[0].vertical`                         | `OBC` is a known key now; `OBC` + `OBC-B` in 1 entry are 2 forms.    |
| TC-R1-11-42 (c), `apps/console/test/seat-matrix-table.test.tsx`         | The fixture `noKinds` writes the 6 cells as a literal                            | The fixture makes the cells with `Object.fromEntries` over `Object.entries(post.cells)` | The type of the OBC cells is optional. The assertions do not change. |

Each other existing test stays as it is and stays green.

## Changes to the test-case file (old → new, for the pull request body)

| Place                             | Old                                                                                                                                                            | New                                                                                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| All rows and notes                | `<obc_form_mixed>`                                                                                                                                             | `seat_obc_form_mixed`                                                                                                                    |
| All rows and notes                | `<obc_form_mismatch>`                                                                                                                                          | `seat_obc_form_mismatch`                                                                                                                 |
| TC-R1-89-06, Then                 | "exactly 2 errors, sorted by path: `missing` at ... `OBC` and `unknown_key` at ..."                                                                            | "exactly 2 errors, `missing` at ... `OBC` and `unknown_key` at ..., in the order of the paths (in (d) the path of `O.B.C.` comes first)" |
| TC-R1-89-14 (f), Given            | "the rules that name `category` changed so that the loader gives no other error; the plan fixes the fixture"                                                   | "the field ID `category` and each `field: "category"` of the rules are renamed to `category_x`"                                          |
| TC-R1-89-14 (f), Then             | "the plan may change this, with a reason"                                                                                                                      | "confirmed by the plan (decision P7)"                                                                                                    |
| TC-R1-89-20, Then                 | "The order is the order of `compareDriveConfigs`."                                                                                                             | "The test checks the 6 changes and not their order."                                                                                     |
| TC-R1-89-23 (b), Given            | "1 kind `k01`"                                                                                                                                                 | "1 kind `k01` with the English name `k01`" (the column head is the English name of the kind)                                             |
| Notes for the planner, form rules | "An entry with `<obc_form_mixed>` gets no `missing`, no `unknown_key` for an OBC key, no `gender_split_partial` for an OBC cell and no `seat_total_mismatch`." | The same sentence with the code, plus: "The loader does not look into an OBC cell of this entry; it checks only the 4 common cells."     |
| Notes for the planner, link check | "It uses the option codes of the field with the id `category`"                                                                                                 | The same, plus: "The check does not run when the rules do not parse (decision P8)."                                                      |
| TC-R1-89-21, Then                 | (no text about the keys of the view)                                                                                                                           | Add: "The view has exactly the keys `horizontalKinds`, `posts`, `totals` (no key `categories`; decision P4)."                            |

## Open questions for the pull request (each with options and a recommendation)

1. **Bengali label of the single OBC column.** (a) The column head is the code text `OBC`, as for
   `UR`, `SC`, `ST`, `EWS`; no label, no new text. (b) Show a label, for example "ওবিসি" (the
   label of the pick-list option), in a new i18n key for each category. **Recommendation: (a).**
   The other columns are codes; a label for 1 column only is not consistent.
2. **A change of the OBC form in a corrigendum.** (a) Allowed: the check is for 1 file; the
   compare view shows the 3 changes of each post and a second super admin approves. (b) Refused: a
   later item adds a check across versions to `record` or to the prepare step, and TC-R1-89-20 and
   TC-R1-89-31 change. **Recommendation: (a)** until a drive needs (b).
3. **A seat matrix and no form field `category`.** (a) Refuse (`seat_obc_form_mismatch`). (b)
   Allow (no link check). **Recommendation: (a)** (deny by default).
4. **A single-form matrix with a pick-list that has `A`, `B` and `O`.** (a) Valid (the plan: the
   past pick-lists have the 3 codes). (b) Refuse `A` and `B` in the pick-list of a single-form
   drive. **Recommendation: (a)**; the mapping of R1-13 uses `O` when the list has it.
5. **The text of design §8.5** (see "Design conflicts").

## Design conflicts

1. **Design §8.5, "the vertical seats for each post: UR, SC, ST, OBC-A, OBC-B, EWS".**
   - **Decision of the design:** the seat matrix has these 6 vertical categories.
   - **Problem:** the owner decision Q3 of 2026-12-10 (1 OBC category from the current drive on)
     and the lead brief of R1-89 add the category `OBC` as a second form. The plan follows Q3 and
     the brief. The design text still names only the split form, so the spec check of the item
     gate finds a difference.
   - **Proposal:** the owner confirms that Q3 applies to §8.5, and the lead agent changes the
     line of §8.5 to "UR, SC, ST, OBC, EWS (the past drives: OBC-A and OBC-B in place of OBC)" in
     a design revision. This plan does not change the design file.

No test case goes to this section: each of the 32 test cases has an owner task.

## Notes for the lead agent

- The lead brief says that `drives/kp_cons_2024/v*.json` and `drives/wbp_cons_2024/v*.json` have
  seat matrices with `OBC-A` and `OBC-B`. On `main` no file of `drives/` has the key `posts` or
  `seatMatrix` (the test-case file says the same in TC-R1-89-14 and TC-R1-89-16). The split form
  is only in the R1-11 test fixtures (`SM1` on a copy of `kp_si_2023`).
- The view has no key `categories` (decision P4). If the lead wants the key, `SM1_VIEW`, the
  literal `VIEW` of the console test and TC-R1-11-31, TC-R1-11-36, TC-R1-11-38, TC-R1-11-41 and
  TC-R1-89-21, TC-R1-89-27 change.

## Owner answers (2026-12-21, review of #118)

- Q1: (a) the column head is the code text `OBC`; no new i18n key.
- Q2: (a) a corrigendum may change the OBC form; no check across versions.
- Q3: (a) a seat matrix with no field `category` is refused (`seat_obc_form_mismatch`).
- Q4: **(b)** a single-form drive must not have the options `A` or `B`: new error
  `seat_obc_option_refused` at `seatMatrix` (`params.options`: the refused codes of the list). It
  comes only when each needed code is there. The split form is unchanged (an extra `O` is valid).
  The single-form fixtures have the pick-list `G`, `O`, `C`, `T`; their runs use the committed
  candidates with `A` and `B` changed to `O`. New test cases TC-R1-89-33 to TC-R1-89-36.
- Q5: (a) design §8.5 is changed in revision 4; the spec finding is closed.
