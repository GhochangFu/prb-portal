# R1-09 Rule Engine Package Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Build the package `@prb/rules` (`packages/rules`). It checks a drive configuration
(`parseRuleConfig`) and it evaluates the values of one candidate against a configuration
(`evaluateApplication`): the fields shown, the required fields, the field errors, the eligibility
result for each rule, the fee and the required documents. The package gives the same result in a
browser and on the server. Tests with one set of vector files show this in Node and in headless
Chromium.

**Architecture:** A pure TypeScript package with 2 public functions and no state.

- `parseRuleConfig(input)` copies the input into a clean tree with a loop (no recursion), then
  checks each node against the library of parts, then checks the references (field ids, option
  codes, duplicate ids, loops of "show field if"). It collects all errors and never throws.
- `evaluateApplication(config, values)` uses only the configuration and the values. It evaluates
  the fields in the order of their "show field if" references, then the cross-field rules, the age
  rules, the eligibility rules, the fee rows and the documents. It never throws.
- A condition has 3 results: true, false and unknown. A missing value gives unknown. The engine
  does not guess.
- Dates are 3 integers (year, month, day). The source does not use `Date`. Thus the result does
  not depend on the time zone, the locale or the clock.
- `zod` holds the leaf value schemas (types and ranges). The tree walk, the keys and the references
  are plain code with loops, because `zod` uses recursion and stops at the first structure error.
- The vector files in `packages/rules/test-vectors/` are the shared proof. The same files run in
  Node (Vitest) and in Chromium (Vitest browser mode with Playwright, 2 projects: `Asia/Kolkata` +
  `en-IN` and `America/Los_Angeles` + `bn-IN`).

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Zod ^4.6.7, Vitest 5.1.2 with V8 coverage,
`@vitest/browser-playwright` 5.1.2 and `playwright` 1.65.1 (development only). No bundler is added.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.1 and §8.2, with §6.2
(final submit checks all rules; the copy records the configuration version), §8.4 item 2, §11.1
item 4 and §20 (rule format: data only, same result in the browser and on the server, with tests).
Test cases: `docs/superpowers/plans/items/R1-09-rule-engine.test-cases.md` (72 cases, TC-R1-09-01
to TC-R1-09-72; TC-R1-09-69 was added by the lead agent after the plan, see Task 4; TC-R1-09-70
to -72 were added after the lead review of PR #29).

**Owner decisions (fixed):**

1. Nothing about a drive is fixed in code. The categories, the sub-categories and the fees come
   from the configuration (`docs/ux/README.md` §13 answer 15).
2. The eligibility result has one entry for each rule, with the outcome and the candidate's own
   value, for "Meets the rule" and "Does not meet the rule" (§13 answer 16).
3. A result carries no display text. The UI formats Bengali digits (§13 answer 4).
4. An age band is a reference date with a minimum and a maximum age in years. The engine derives
   the birth-date band. The 2 ends of the band are included.
5. An English name has letters and spaces only, as the legacy form (owner answer 2026-12-08).

**Branch:** The work is on the branch `claude/great-mendel-hkyanx` (the fixed branch of the
session). Do not make a branch `item/R1-09-rule-engine`. `docs/process/delivery.md` §2 step 3 does
not apply to this item.

**Before you start:** read "Plan changes to the test cases" and "Open points" at the end. The
questions Q1, Q2, Q4 and Q5 of the test-case file are open. The plan uses the proposals of the test
designer. They are not owner decisions.

---

## Test case → task

| Test case                                     | Task    | Test file (under `packages/rules/` if no other path)                               |
| --------------------------------------------- | ------- | ---------------------------------------------------------------------------------- |
| TC-R1-09-26, -62                              | 1       | `test/source.unit.test.ts`                                                         |
| TC-R1-09-45, -49, -50, -51 (date arithmetic)  | 1       | `test/dates.unit.test.ts`                                                          |
| TC-R1-09-01, -09, -12 to -19, -21, -22        | 2       | `test/schema.unit.test.ts`                                                         |
| TC-R1-09-10                                   | 2 and 3 | `test/schema.unit.test.ts` (b, c, d); `test/references.unit.test.ts` (a)           |
| TC-R1-09-02 to -08, -11, -20                  | 3       | `test/references.unit.test.ts`                                                     |
| TC-R1-09-23, -24, -27 to -31, -33 to -39, -69 | 4       | `test/form.unit.test.ts`                                                           |
| TC-R1-09-25, -32                              | 4, 5, 6 | `test/form.unit.test.ts`; `test/eligibility.unit.test.ts`; `test/fee.unit.test.ts` |
| TC-R1-09-29 (fee part)                        | 6       | `test/fee.unit.test.ts`                                                            |
| TC-R1-09-41 to -44                            | 5       | `test/eligibility.unit.test.ts`                                                    |
| TC-R1-09-45 to -53                            | 5       | `test/age.unit.test.ts`                                                            |
| TC-R1-09-70                                   | 5, 7    | `test/age.unit.test.ts`; the vectors (`tc-70.json`)                                |
| TC-R1-09-55 to -57                            | 6       | `test/fee.unit.test.ts`                                                            |
| TC-R1-09-40, -66                              | 7       | `test/vectors.test.ts`                                                             |
| TC-R1-09-54                                   | 7       | `test/timezone.test.ts`                                                            |
| TC-R1-09-58 to -61, -64, -65                  | 7       | `test/result.unit.test.ts`                                                         |
| TC-R1-09-63                                   | 7 and 8 | `test/bundle.test.ts`; the browser run of Task 8                                   |
| TC-R1-09-67                                   | 8       | `browser/kolkata.browser.test.ts`                                                  |
| TC-R1-09-71, -72                              | 8       | `packages/repo-tests/src/rules-browser.test.ts`                                    |
| TC-R1-09-68                                   | 8       | `browser/los-angeles.browser.test.ts`                                              |

Count: 72 cases. Each test case has 1 or more tests (`it` or `it.each`). The name of each test
starts with its ID. When a test case is in 2 or more tasks, each task has its own `it` with the
same ID and a text in brackets, for example `TC-R1-09-25 (fee) ...`. No test case goes to "Design
conflicts".

## Task order

```
Task 1 → Task 2 → Task 3 → Task 4 → Task 5 → Task 6 → Task 7 → Task 8
```

- The tasks are a chain: each task uses the code of the task before it.
- Tasks 5 and 6 change different source files (`eligibility.ts` and `age.ts`; `fee.ts`). The only
  shared files are `src/evaluate.ts` and `src/types.ts` (1 result key each). If they run in
  parallel, merge these 2 files by hand.
- In Task 8, the steps for `README.md`, `ROADMAP.md` and `.github/workflows/ci.yml` touch no file of
  the other tasks.
- Only Task 1 and Task 8 change `pnpm-lock.yaml`. Do not run them at the same time as another
  `pnpm install`.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`.
- Rules are data, not code (§8.2). A configuration holds no SQL text, no procedure name and no
  regular-expression text. The source has no `eval`, no `new Function`, no `new RegExp(`.
- The package name is `@prb/rules`. Its only runtime dependency is `zod` (`^4.6.7`).
- No Node-only API in `packages/rules/src`. `tsconfig.build.json` has `"lib": ["ES2023"]` and
  `"types": []`, so a Node API (`process`, `Buffer`, `node:fs`) does not compile. If `zod` types do
  not compile with this `lib`, use `["ES2023", "DOM"]`. Do not add `@types/node` to the build.
- No clock, no random source, no locale: the source has no `Date`, no `Math.random`, no `Intl`, no
  `.toLocale...(` call and no `localeCompare`. Sort text with `<` (UTF-16 code unit order).
- The source knows no field id and no code of a drive (owner decision 1). Do not write the words
  `category`, `gender`, `religion`, `criminal`, `husband`, `birth_date`, `process`, `global` or
  `ExamID` in a source file, also not in a comment (TC-R1-09-26 and TC-R1-09-62 scan the text).
- The engine never looks up a part by name on a normal object. Use `switch` or a `Map`.
- All checks of size and depth are loops with an explicit stack. No recursion on unchecked input.
- Each endpoint checks the login and the permission on the server (§16). R1-09 adds no endpoint.
  Thus this item has no permission test. The API items that call the engine own these tests.
- Every data change writes to the audit log (§14). R1-09 changes no data: it has no database, no
  file write and no network call. Thus this item has no audit test. R1-10 owns the audit tests of
  the configuration versions.
- Error results show no technical detail (§16). An error object has exactly the keys `path`, `code`
  and `params`. It has no message text and no stack.
- No secret in code or test fixtures. Test data is synthetic. No connection to a legacy database.
- Tests: Vitest. No `.skip`, no `.only`, no `.todo`. Line coverage of `@prb/rules` is 95 % or more
  (`thresholds: { lines: 95 }`). The Node scripts `test` and `test:ci` must not start a browser.
- **TDD:** each code change comes after its failing test. For each task: the `test(red)` commit
  with the TC IDs, then the code commit. A test support file and a vector file are not product
  code. If a test passes at once, write that in the commit message and check that the test fails
  when its rule is removed from the code.
- Dependencies: `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`. New packages:
  `@vitest/browser-playwright@5.1.2` and `playwright@1.65.1` as exact `devDependencies` of
  `@prb/rules` (Task 8). `playwright@1.65.1` is in the lockfile already.
- Do not edit `apps/api` auth code, `packages/ui` or `docs/ux`. In `ROADMAP.md`, change only the
  state cell of the R1-09 row.
- Library facts: the planner has only the tools Read, Grep, Glob and Write. Before you write code
  that uses Vitest browser mode (`browser.provider`, `playwright({ ... })`, `instances`,
  `projects`), `import.meta.glob` with `?raw`, or Zod 4 number schemas, read the documentation of
  the version in `pnpm-lock.yaml` (Context7). The option names of Task 8 are a sketch.

## Review Focus

The build plan names no Review Focus line for R1-09 (lines 1 to 5 name R1-18, R1-02, R1-03, R1-08,
R1-17 and R1-05). Thus no line is copied. Line 4 (names in Bengali and spelling variants) belongs
to R1-08 and R1-17. The engine part of it is TC-R1-09-34 and TC-R1-09-35 (Task 4): the engine
changes no name and does no duplicate match. Points for the reviewers of this item:

- No path lets data select code: no part lookup on an object, no `eval`, no regular expression from
  the configuration (TC-R1-09-03, -04, -15, -19, -62).
- No input makes the engine throw, recurse without a limit or run for a long time (TC-R1-09-16,
  -17, -22, -36, -64, -65).
- No input sets the fee, the band or an outcome (TC-R1-09-59).
- The expected data of the vectors is written by hand. It is not made by a call to the engine
  (Task 7 Step 1).
- Legacy problems 1, 3 and 4 of `docs/discovery/00-summary.md` §5 and item 2 of §6.

## Values of this plan (exact)

### Public interface (`packages/rules/src/index.ts`)

```ts
export interface RuleError {
  path: string;
  code: string;
  params: Record<string, unknown>;
}
export type ParseResult = { ok: true; config: RuleConfig } | { ok: false; errors: RuleError[] };

export function parseRuleConfig(input: unknown): ParseResult;
export function evaluateApplication(config: RuleConfig, values: unknown): ApplicationResult;

export type Outcome = 'meets' | 'does_not_meet' | 'unknown';
export interface RuleResult {
  ruleId: string;
  bandId?: string | null; // only the rule `age`
  outcome: Outcome;
  reason?: 'no_band'; // only the rule `age` with no band
  value: unknown;
  limits: Record<string, unknown> | null;
}
export interface EligibilityResult {
  overall: 'eligible' | 'not_eligible' | 'unknown';
  rules: RuleResult[];
}
export type FeeResult =
  | {
      ok: true;
      rowId: string;
      applicationFee: number;
      processingCharge: number;
      channels: { channel: string; charge: number; total: number }[];
    }
  | {
      ok: false;
      code: 'no_fee_rule' | 'missing_value' | 'invalid_config';
      params: Record<string, unknown>;
    };
export interface ApplicationResult {
  configVersion: string | null;
  valuesUsed: Record<string, string | number | boolean>;
  visibleFields: string[];
  requiredFields: string[];
  fieldErrors: RuleError[];
  eligibility: EligibilityResult;
  fee: FeeResult;
  requiredDocuments: string[];
}
export { LIMITS, FIELD_TYPES, FORMAT_NAMES, CONDITION_OPS } from './limits.js';
```

`index.ts` also exports the configuration types (`RuleConfig`, `FieldConfig`, `Condition`,
`LocalText`, `AgeBand`, `FeeRow`). No other function is public.

### The configuration (`RuleConfig`)

A key that is not in this table gives `unknown_key`. "Opt." means that the key can be absent.

| Node                          | Keys                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root                          | `schemaVersion` (the number `1`), `version` (text, 1 to 64 characters of `[A-Za-z0-9._-]`), `form`, `eligibility`, `fee`, `documents`, `age` (opt.)                                              |
| `form`                        | `sections` (1 to 50), `fields` (1 to 500), `crossFieldRules` (0 to 200)                                                                                                                          |
| Section                       | `id`, `title` (local text, 200)                                                                                                                                                                  |
| Field (each type)             | `id`, `section` (a section id), `type`, `label` (local text, 200), `help` (opt., local text, 2,000), `required` (boolean), `showIf` (opt., condition)                                            |
| Field `text`                  | also `maxLength` (integer 1 to 2,000), `format` (opt.: `name_en`, `name_bn`, `mobile_in`, `pin_in`, `email`)                                                                                     |
| Field `number`                | also `min`, `max` (finite numbers from -1e12 to 1e12, `min` ≤ `max`), `decimals` (integer 0 to 4)                                                                                                |
| Field `pick_list`             | also `options` (1 to 1,000). Option: `code` (`^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`), `label` (local text, 200)                                                                                      |
| Field `date`, `yes_no`        | no other key                                                                                                                                                                                     |
| Local text                    | `en`, `bn`: each a text that is not empty after `trim()`, with the given number of code points or less                                                                                           |
| Cross-field rule              | `id`, `left` (field id), `op` (`gt`, `gte`, `lt`, `lte`, `eq`, `ne`), `right` (field id), `offset` (opt., integer -1,000 to 1,000, only for number fields)                                       |
| `eligibility`                 | `rules` (0 to 200)                                                                                                                                                                               |
| Eligibility rule              | `id`, `kind` (only `condition`), `when` (opt., condition), `check` (1 leaf condition, not `is_set`)                                                                                              |
| `age`                         | `birthDateField` (id of a `date` field), `referenceDate` (ISO date, year 1900 to 2200), `bands` (1 to 200)                                                                                       |
| Age band                      | `id`, `when` (opt.), `minYears`, `maxYears` (integers 0 to 100, `minYears` ≤ `maxYears`), `minService` (opt.), `minAgeAfterService` (opt., integer 0 to 100), `serviceFields` (opt.)             |
| `minService`                  | `years` (integer 0 to 40), `months` (0 to 11), `days` (0 to 29). All 3 keys are necessary                                                                                                        |
| `serviceFields`               | `years`, `months`, `days`: each the id of a `number` field with `decimals` 0. Necessary when the band has `minService` or `minAgeAfterService`                                                   |
| `fee`                         | `rows` (1 to 200)                                                                                                                                                                                |
| Fee row                       | `id`, `when` (opt.), `applicationFee`, `processingCharge` (integers 0 to 100,000,000 paise), `channels` (object with 1 to 20 keys; key `^[a-z][a-z0-9_]{0,31}$`; value integer 0 to 100,000,000) |
| `documents` (array, 0 to 200) | Document: `id`, `label` (local text, 200), `requiredIf` (opt., condition)                                                                                                                        |

- Field id: `^[a-z][a-z0-9_]{0,63}$`. Each other id (section, rule, band, fee row, document):
  `^[A-Za-z][A-Za-z0-9_]{0,63}$`. An id that does not match gives `invalid_value`.
- Reserved names (a fixed list in `limits.ts`): `constructor`, `hasOwnProperty`, `isPrototypeOf`,
  `propertyIsEnumerable`, `toLocaleString`, `toString`, `valueOf`. An id or a channel key that
  matches its pattern and is in the list gives `reserved_id`. The rule ids `age`, `min_service` and
  `min_age_after_service` are reserved for the engine: an eligibility rule with one of them gives
  `reserved_id`.
- A `when`, `showIf` or `requiredIf` that is absent is true.
- `required: true` means: required when the field is shown.

### Condition parts

| `op`                     | Other keys                                   | Field types                             | `limits` when it is the `check` of an eligibility rule |
| ------------------------ | -------------------------------------------- | --------------------------------------- | ------------------------------------------------------ |
| `eq`, `ne`               | `field`, `value`                             | `pick_list`, `yes_no`, `number`, `date` | `{ equals: value }`, `{ notEquals: value }`            |
| `in`, `not_in`           | `field`, `values` (1 to 1,000, no duplicate) | `pick_list`                             | `{ values: [...] }`, `{ notValues: [...] }`            |
| `gt`, `gte`, `lt`, `lte` | `field`, `value`                             | `number`, `date`                        | `{ moreThan }`, `{ min }`, `{ lessThan }`, `{ max }`   |
| `is_true`                | `field`                                      | `yes_no`                                | `{ equals: true }`                                     |
| `is_set`                 | `field`                                      | each type                               | not allowed as a `check`                               |
| `all`, `any`             | `of` (array, 1 or more)                      | —                                       | not allowed as a `check`                               |
| `not`                    | `of` (1 condition)                           | —                                       | not allowed as a `check`                               |

- The `value` must have the type of the field: an option code (`unknown_option` if not in the
  list), a boolean, a finite number, or an ISO date (`invalid_date` if not).
- The path of a child is `<path>.of[k]` (`all`, `any`) or `<path>.of` (`not`).
- Result of a leaf: unknown when the field has no usable value (see "Evaluation"). Exception:
  `is_set` is true with a usable value and false without it.
- `all`: false if 1 child is false; else unknown if 1 child is unknown; else true. `any`: true if 1
  child is true; else unknown if 1 child is unknown; else false. `not`: true and false change
  places; unknown stays unknown.
- Numbers compare as numbers. ISO dates and codes compare as text with `===`, `<` and `>`.

### Limits (`LIMITS` in `src/limits.ts`)

Condition depth 16 (`all`, `any` and `not` nodes in one chain). 20,000 condition nodes in one
configuration. 500 fields. 1,000 options in one pick-list. Label 200 code points. Help text 2,000
code points. `maxLength` 2,000. Amount 100,000,000 paise. 1,000 keys in the candidate values. Echo
of a text in `params` or of a key in `path`: 64 UTF-16 units. Nesting of the input copy: 64 levels.
Errors that the input copy adds for values that are not JSON data (`maxCopyErrors`): 1,000. More
errors give 1 error `invalid_value` at the root, as an input that is too large.

### Error codes and `params`

Schema errors (`parseRuleConfig`):

| Code             | When                                                                                                                                                                     | `params`           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `unknown_key`    | A key that the node does not have. Path `<node>.<key>`. A key longer than 64 units: 1 error at `<node>`.                                                                 | `{}`               |
| `unknown_part`   | `op`, `kind`, `type` or `format` is a text that is not in the library. Path of that key.                                                                                 | `{ value }`        |
| `unknown_field`  | A reference to a field id that is not in `form.fields`. Path of the reference.                                                                                           | `{ field }`        |
| `unknown_option` | A `value` or `values[k]` that is not an option code of the field. Path of the value.                                                                                     | `{ field, value }` |
| `duplicate_id`   | The second entry with the same id (or option code) in one list. Path `<second entry>.id` (option: `.code`).                                                              | `{ id }`           |
| `reserved_id`    | See "Reserved names". Path of the id or `<row>.channels.<key>`.                                                                                                          | `{ id }`           |
| `cycle`          | A loop of "show field if" references. Path `form.fields[i].showIf` of the first field (configuration order) of the loop.                                                 | `{ cycle }`        |
| `missing_label`  | `en` or `bn` of a local text is absent, not a text, or empty after `trim()`. Path `<text>.en` or `<text>.bn`.                                                            | `{}`               |
| `invalid_value`  | A wrong type, a value out of range, a missing key, an operator that the field type does not allow (path `<condition>.op`), an empty list, a value that is not JSON data. | `{}`               |
| `invalid_date`   | A date in the configuration that is not a real ISO date `YYYY-MM-DD` with year 1 to 9999 (`referenceDate`: 1900 to 2200).                                                | `{}`               |
| `too_deep`       | A condition with a chain of more than 16 `all`, `any` or `not` nodes, or an input nested more than 64 levels. Path of the condition root.                                | `{ max: 16 }`      |
| `too_large`      | A list longer than its limit (path of the list), or the condition that takes the count above 20,000 (path of the condition root).                                        | `{ max }`          |
| `too_long`       | A label or help text longer than its limit. Path `<text>.en` or `<text>.bn`.                                                                                             | `{ max }`          |

- `params.value` and `params.field` are present only when the value is a text of 64 units or less.
  An `op`, `kind`, `type` or `format` that is not a text gives `invalid_value`.
- A node with `unknown_part` gives only that 1 error. Its other keys are not checked. Its `id` is
  recorded when it is valid.
- A reference with `unknown_field` gives only that 1 error (no option check, no type check).
- `params.cycle` starts at the first field of the loop, follows the references in the order of
  the condition text, and ends with the first field again. Example: `a` shown if `c`, `b` shown if
  `a`, `c` shown if `b` gives `["a", "c", "b", "a"]`. One loop gives 1 error.
- A value that is not JSON data (function, `undefined`, symbol, `BigInt`, `NaN`, `Infinity`, an
  object with a prototype other than `Object.prototype` or `null`, a property with a getter, an
  array with a hole) gives `invalid_value` at its path. No later check reads that value.
- The root path is the empty text `""`.
- The errors are sorted by `path`, then by `code`, with `<`.

Value errors (`fieldErrors`). The path is `values.<field id>`, or `values` for the whole object.

| Code                | When (in this order for one field)                                                                                                        | `params`       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `wrong_type`        | `values` is not a plain object. A value that does not have the type of the field. A date text that is not `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`. | `{}`           |
| `too_large`         | `values` has more than 1,000 keys.                                                                                                        | `{}`           |
| `unknown_field`     | A key that is not a field id. A key longer than 64 units: 1 error at `values` for all such keys.                                          | `{}`           |
| `required`          | A shown field with `required: true` and no value.                                                                                         | `{}`           |
| `invalid_date`      | A date text with the correct form that is not a real date (or year 0).                                                                    | `{}`           |
| `not_in_list`       | A text that is not an option code. No trim and no case change.                                                                            | `{}`           |
| `too_long`          | See "Text length".                                                                                                                        | `{ max }`      |
| `format`            | The text does not match the named format.                                                                                                 | `{}`           |
| `below_min`         | A number below `min`.                                                                                                                     | `{ min }`      |
| `above_max`         | A number above `max`.                                                                                                                     | `{ max }`      |
| `too_many_decimals` | A number with more decimals than `decimals`.                                                                                              | `{ decimals }` |
| `cross_field`       | A cross-field rule does not hold. Path `values.<left>`.                                                                                   | `{ ruleId }`   |
| `invalid_config`    | `config` is not a result of `parseRuleConfig` and is not a valid configuration. Path `config`.                                            | `{}`           |

### Evaluation (`evaluateApplication`)

1. **Configuration.** `parseRuleConfig` marks its `config` with a private symbol property (not
   enumerable) and freezes it deeply. When `config` has the mark, the engine uses it. Else the
   engine calls `parseRuleConfig(config)`. If that is not `ok`, the result is: `configVersion`
   `null`, `valuesUsed` `{}`, the 3 lists `[]`, `fieldErrors` `[{ path: 'config', code:
'invalid_config', params: {} }]`, `eligibility` `{ overall: 'unknown', rules: [] }`, `fee` `{ ok:
false, code: 'invalid_config', params: {} }`.
2. **Values root.** `values` must be a plain object (prototype `Object.prototype` or `null`, not an
   array). Else: 1 error `{ path: 'values', code: 'wrong_type', params: {} }`. More than 1,000 keys:
   1 error `too_large`. In these 2 cases each field has no value, and `fieldErrors` has only that 1
   error (no `required` error).
3. **Keys.** The engine reads only own enumerable text keys, with `Object.keys` and
   `Object.getOwnPropertyDescriptor`. A property with a getter gives `wrong_type`. A key that is
   not a field id (lookup in a `Map`) gives `unknown_field`.
4. **Fields**, in the order of the "show field if" references (a field after the fields that its
   condition names; else configuration order):
   - The field is shown only when `showIf` is absent or true. A hidden field gives no error, and
     its value is not used.
   - No value: the key is absent, the value is `null`, or (type `text`) the text is empty after
     `trim()`. A shown required field with no value gives `required`.
   - A value with an error (table above) is not used. It counts as missing in each condition.
   - A shown value without an error is a **usable value**. `valuesUsed` holds the usable values,
     unchanged (no trim, no case change, no normalisation).
5. **Type rules.** `text`: `typeof` `string`. `number`: `typeof` `number` and finite. `date`: text.
   `pick_list`: text. `yes_no`: `typeof` `boolean`. `false` and `0` are values.
6. **Text length.** A text with more than `8 * maxLength` UTF-16 units gives `too_long` at once
   (no normalisation). Else the engine makes the NFC form, counts its code points, and gives
   `too_long` when the count is more than `maxLength`. The format check uses the NFC form.
7. **Formats** (literal patterns in `src/formats.ts`, each with linear run time):
   - `name_en`: `/^[A-Za-z]+(?: [A-Za-z]+)*$/`
   - `name_bn`: `/^[ঀ-৿]+(?:[\u200C\u200D][ঀ-৿]+)*(?: [ঀ-৿]+(?:[\u200C\u200D][ঀ-৿]+)*)*$/`
     (U+200C and U+200D only inside a word; TC-R1-09-69)
   - Each `text` value (with or without a format) that has a character U+0000 to U+001F or U+007F
     gives `format` (TC-R1-09-69). This check comes after the length check.
   - `mobile_in`: `/^[6-9][0-9]{9}$/`
   - `pin_in`: `/^[1-9][0-9]{5}$/`
   - `email`: 254 code points or less and `/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/`
8. **Decimals.** `s = String(value)`. With `e-` in `s`: too many decimals. With `e+` or no `.`: 0
   decimals. Else the count of digits after `.`. The range check comes before the decimals check.
9. **Cross-field rules**, in configuration order: the rule is checked only when `left` and `right`
   have usable values. It holds when `left op (right + offset)` is true (`offset` 0 if absent).
   Dates compare as ISO text. `left` and `right` must have the same type (`number` or `date`).
10. **Lists.** `visibleFields`: the shown fields in configuration order. `requiredFields`: the
    shown fields with `required: true`, in configuration order.
11. **Age** (only when the configuration has `age`): see "Age rules".
12. **Eligibility rules**, in configuration order: `when` false: the rule is not in the list.
    `when` unknown, or the `check` field has no usable value: `outcome` `unknown`. `value` is the
    usable value of the `check` field, or `null`. `limits` comes from the `check` (table above).
13. **Overall:** `not_eligible` if 1 rule has `does_not_meet`; else `unknown` if 1 rule has
    `unknown`; else `eligible`.
14. **Fee**, rows in order: `when` true: this row gives the amounts; stop. `when` unknown: `{ ok:
false, code: 'missing_value', params: { fields } }`; stop. `fields` holds the field ids of the
    leaves of that condition that have no usable value, in the order of the condition text, each 1
    time. No row is true: `{ ok: false, code: 'no_fee_rule', params: {} }`. For a row:
    `total = applicationFee + processingCharge + charge` for each channel, in the key order of
    `channels`.
15. **Documents:** the ids of the documents whose `requiredIf` is absent or true, in configuration
    order.
16. **Never throw.** The body of each public function is in `try`/`catch`. The `catch` of
    `parseRuleConfig` returns `{ ok: false, errors: [{ path: '', code: 'invalid_value', params: {}
}] }`. The `catch` of `evaluateApplication` returns the result of step 1.
17. Each result object and array is made by the engine as a normal object or array, with the keys
    in the fixed order of this plan.

### Age rules

Dates are `{ y, m, d }` integers (`src/dates.ts`). No `Date` object.

- **Band.** The bands in order. `when` true: this band applies; stop. `when` unknown: no band can
  be chosen; the age rule is `{ ruleId: 'age', bandId: null, outcome: 'unknown', value, limits:
null }`; stop. No band is true: `{ ruleId: 'age', bandId: null, outcome: 'does_not_meet', reason:
'no_band', value, limits: null }`. `value` is the usable birth date, or `null`.
- **Limits of a band.** `bornOnOrBefore` = reference date minus `minYears` years; a result on 29
  February in a year that is not a leap year goes back to 28 February. `bornOnOrAfter` = reference
  date minus `maxYears` years; such a result goes forward to 1 March.
- **Age rule with a band.** `{ ruleId: 'age', bandId, outcome, value, limits: { bornOnOrAfter,
bornOnOrBefore } }`. No usable birth date: `outcome` `unknown`, `value` `null`. Else `meets` when
  `bornOnOrAfter <= birth date <= bornOnOrBefore`.
- **`min_service`** (only when the band has `minService`): `value` is `{ years, months, days }` of
  the candidate (the usable values of `serviceFields`), `limits` is the `minService` object. The
  service start and the limit start are found as for `min_age_after_service` (reference date
  minus the years, then the months, then the days), so values that are not normalised (14 months,
  400 days) count. It meets when the service start is on or before the limit start (changed after
  the lead review of PR #29, TC-R1-09-70). A service value that is not usable: `outcome`
  `unknown`, `value` `null`. A usable value that is not safe (negative, not whole, too large):
  `outcome` `unknown`, `value` the candidate's values.
- **`min_age_after_service`** (only when the band has `minAgeAfterService`): service start =
  reference date minus the years (29 February goes back to 28 February), then minus the months (a
  day that the month does not have goes back to the last day of the month), then minus the days.
  `bornOnOrBefore` = service start minus `minAgeAfterService` years (29 February goes back to 28
  February). `value` is `{ birthDate, serviceStart }`. `limits` is `{ minYears, bornOnOrBefore }`.
  It meets when the birth date is on or before `bornOnOrBefore`. A service value that is not
  usable: `outcome` `unknown`, `value` `null`, `limits` `{ minYears, bornOnOrBefore: null }`. No
  usable birth date: `outcome` `unknown`, `value` `null`.
- **Order of the list:** `age`, `min_service`, `min_age_after_service`, then the eligibility rules.

```ts
// src/dates.ts
export interface CivilDate {
  y: number;
  m: number;
  d: number;
}
export function parseIsoDate(text: unknown): CivilDate | null; // null: not a real YYYY-MM-DD date, or year 0
export function hasIsoDateForm(text: string): boolean; // ^[0-9]{4}-[0-9]{2}-[0-9]{2}$
export function formatIsoDate(date: CivilDate): string;
export function isLeapYear(y: number): boolean;
export function daysInMonth(y: number, m: number): number;
export function minusYears(date: CivilDate, years: number, feb29: 'back' | 'forward'): CivilDate;
export function minusMonths(date: CivilDate, months: number): CivilDate;
export function minusDays(date: CivilDate, days: number): CivilDate;
```

### Fixtures (`packages/rules/test/support/fixtures.ts`)

`S1`, `S2` and `C1` are the fixtures of the test-case file. The plan adds these details:

- Sections of S1: `personal` (fields 0 to 5), `reservation` (6 to 13), `other` (14 to 16),
  `education` (17 to 22), `contact` (23). Field indexes: 0 `full_name`, 1 `name_bn`, 2
  `birth_date`, 3 `gender`, 4 `marital_status`, 5 `husband_name`, 6 `domicile_state`, 7 `category`,
  8 `ews`, 9 `sub_category`, 10 `departmental`, 11 `service_years`, 12 `service_months`, 13
  `service_days`, 14 `religion`, 15 `criminal_case`, 16 `criminal_case_details`, 17 `class_x_year`,
  18 `hs_year`, 19 `class_x_percent`, 20 `msp`, 21 `msp_from`, 22 `msp_to`, 23 `mobile`.
- `mobile` has `maxLength` 20 (so that an 11-character value gives `format`, TC-R1-09-36).
- `husband_name.showIf` is `{ op: 'all', of: [{ op: 'eq', field: 'gender', value: 'F' }, { op:
'eq', field: 'marital_status', value: 'M' }] }`. The other "and" conditions have the same form.
- Cross-field rules: `{ id: 'hs_after_x', left: 'hs_year', op: 'gte', right: 'class_x_year',
offset: 2 }` and `{ id: 'msp_order', left: 'msp_to', op: 'gt', right: 'msp_from' }`.
- The bands `ex_hv` and `cv` have `minService: { years: 3, months: 0, days: 0 }`,
  `minAgeAfterService: 18` and `serviceFields: { years: 'service_years', months: 'service_months',
days: 'service_days' }`.
- Each label, help text, option and document has `en` and `bn` text. The `bn` text is Bengali.
- Functions: `s1(change?: (config: JsonObject) => void): JsonObject` (a new deep copy of S1 for
  each call, made with `JSON.parse` of the S1 text), `c1(changes?: Record<string, unknown>,
without?: string[]): JsonObject`, `smallConfig(fields: JsonObject[], extra?: JsonObject):
JsonObject` (1 section `main`, the given fields, `eligibility.rules` `[]`, 1 fee row `{ id: 'F0',
applicationFee: 0, processingCharge: 0, channels: { online: 0 } }`, `documents` `[]`, no `age`),
  `parsed(input: unknown): RuleConfig` (calls `parseRuleConfig` and fails the test when it is not
  `ok`), `chainOfNot(depth: number, leaf: JsonObject): JsonObject` (a loop).
- `R1` is the full expected result of `(S1, C1)`, written by hand:

```ts
export const R1 = {
  configVersion: 'S1-v1',
  valuesUsed: C1, // the 16 keys of C1
  visibleFields: [
    'full_name',
    'name_bn',
    'birth_date',
    'gender',
    'marital_status',
    'domicile_state',
    'category',
    'ews',
    'sub_category',
    'departmental',
    'religion',
    'criminal_case',
    'class_x_year',
    'hs_year',
    'class_x_percent',
    'msp',
    'mobile',
  ],
  requiredFields: [
    'full_name',
    'birth_date',
    'gender',
    'marital_status',
    'domicile_state',
    'category',
    'ews',
    'sub_category',
    'departmental',
    'religion',
    'criminal_case',
    'class_x_year',
    'class_x_percent',
    'msp',
    'mobile',
  ],
  fieldErrors: [],
  eligibility: {
    overall: 'eligible',
    rules: [
      {
        ruleId: 'age',
        bandId: 'ur',
        outcome: 'meets',
        value: '2000-06-15',
        limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
      },
      { ruleId: 'min_percent', outcome: 'meets', value: 62.5, limits: { min: 35 } },
    ],
  },
  fee: {
    ok: true,
    rowId: 'F2',
    applicationFee: 12000,
    processingCharge: 3000,
    channels: [
      { channel: 'online', charge: 0, total: 15000 },
      { channel: 'esahaj', charge: 3000, total: 18000 },
    ],
  },
  requiredDocuments: [],
};
```

### Vector files (`packages/rules/test-vectors/`)

- One file for each test case with **[V]**: `tc-01.json`, `tc-02.json`, ... Each file is a JSON
  array of vectors.
- A vector: `{ "id", "tc", "config", "values", "expected" }`. `id` is unique (`tc41-c1`). `tc` is
  `TC-R1-09-nn`. `expected` is `{ "parse": { "ok": true } }` or `{ "parse": { "ok": false, "errors":
[...] } }`, with the key `"result"` (the full result of 8 keys) when the vector also evaluates.
  A vector without `"result"` runs only `parseRuleConfig`.
- The 40 test cases with **[V]**: 01, 02, 04, 06, 12, 14, 18, 23, 24, 25, 27, 28, 29, 30, 32, 33,
  34, 35, 37, 39, 41 to 53, 55, 56, 57, 58, 59, 60, 69. Each has 1 vector or more for each part of its
  "Then" column that names a different result.
- Source of the files: `test/support/vector-source.ts` exports `VECTORS`. It builds each vector
  from the fixtures. Each `expected` is written by hand, as `R1` with changes. This file does not
  import `src` or `dist`.
- `pnpm --filter @prb/rules vectors:write` writes the files (`JSON.stringify(vectors, null, 2)` and
  a new line at the end). `.prettierignore` gets the line `packages/rules/test-vectors/`.
- The tests read each file as text (`import.meta.glob('../../test-vectors/*.json', { query:
'?raw', import: 'default', eager: true })`) and call `JSON.parse`. Thus a key `__proto__` in a
  file is an own key in Node and in the browser.

---

### Task 1: Package, date arithmetic and source guards

**Files:**

- Create: `packages/rules/package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts`
- Create: `packages/rules/src/index.ts`, `src/dates.ts`, `src/limits.ts`
- Test: `packages/rules/test/dates.unit.test.ts`, `packages/rules/test/source.unit.test.ts`

**Interfaces:**

- Produces: the package `@prb/rules` with the scripts `build`, `lint`, `typecheck`, `test`,
  `test:ci`; the functions of `src/dates.ts` (signatures in "Age rules"); `LIMITS`, `FIELD_TYPES`,
  `FORMAT_NAMES`, `CONDITION_OPS`, `RESERVED_NAMES` in `src/limits.ts`.

- [ ] **Step 1: Write the package files** (configuration, not product code). Copy
      `packages/summary`:
  - `package.json`: name `@prb/rules`, the same `version`, `private`, `type`, `main`, `types`,
    `exports` and `files` as `@prb/summary`. Scripts: `build` `tsc -p tsconfig.build.json`; `lint`
    `eslint .`; `typecheck` `tsc -p tsconfig.json --noEmit`; `test` `pnpm run build && vitest run
--coverage`; `test:ci` `pnpm run build && vitest run --coverage --reporter=default
--reporter=junit --outputFile.junit=reports/junit.xml`. `dependencies`: only `"zod": "^4.6.7"`.
    No `devDependencies` in this task.
  - `tsconfig.json`: as `packages/summary/tsconfig.json`, with `"include": ["src", "test",
"browser", "vitest.config.ts", "vitest.browser.config.ts", "vitest.vectors.config.ts"]`.
  - `tsconfig.build.json`: `"extends": "../../tsconfig.base.json"`, `compilerOptions` `{ "rootDir":
"src", "outDir": "dist", "lib": ["ES2023"], "types": [] }`, `"include": ["src"]`.
  - `turbo.json`: as `packages/summary/turbo.json`, and also `"lint": { "dependsOn": ["^build",
"build"] }` and `"typecheck": { "dependsOn": ["^build", "build"] }` (the tests of Tasks 7 and 8
    import `dist`).
  - `vitest.config.ts`: `include: ['test/**/*.test.ts']`, `testTimeout: 30_000`, coverage as
    `packages/summary/vitest.config.ts` with `thresholds: { lines: 95 }`.
  - Run `pnpm install`. Expected: the lockfile gets only the new importer `packages/rules`.
- [ ] **Step 2: Write the failing tests.**

  `test/dates.unit.test.ts`:
  - `TC-R1-09-12 (dates) parses only real ISO dates`: `parseIsoDate('2024-02-29')` is `{ y: 2024,
m: 2, d: 29 }`. Each of `'2023-02-29'`, `'2024-02-30'`, `'2024-13-01'`, `'2024-1-1'`,
    `'2024-01-01T00:00:00Z'`, `''`, `20240101`, `'0000-01-01'`, `'২০২৪-০১-০১'` gives `null`.
  - `TC-R1-09-45 (dates) minus years on a normal day`: `minusYears(2024-01-01, 30, 'forward')` is
    `1994-01-01`; `minusYears(2024-01-01, 20, 'back')` is `2004-01-01`.
  - `TC-R1-09-49 (dates) 29 February as the result`: `minusYears(2024-02-29, 18, 'back')` is
    `2006-02-28`; `minusYears(2024-02-29, 30, 'forward')` is `1994-03-01`;
    `minusYears(2024-02-29, 32, 'forward')` is `1992-02-29`.
  - `TC-R1-09-50 (dates) a reference date near 29 February`: `minusYears(2018-02-28, 18, 'back')`
    is `2000-02-28`; `minusYears(2018-03-01, 18, 'back')` is `2000-03-01`.
  - `TC-R1-09-51 (dates) service start`: `minusDays(minusMonths(minusYears(2024-01-01, 3, 'back'),
6), 15)` is `2020-06-16`. `minusMonths(2024-03-31, 1)` is `2024-02-29`. `minusMonths(2023-03-31,
1)` is `2023-02-28`. `minusMonths(2024-01-15, 2)` is `2023-11-15`. `minusDays(2024-03-01, 1)` is
    `2024-02-29`. `minusDays(2024-01-01, 29)` is `2023-12-03`. `isLeapYear` of 1900, 2000, 2023,
    2024 is `false`, `true`, `false`, `true`. `formatIsoDate({ y: 994, m: 1, d: 5 })` is
    `'0994-01-05'`.

  `test/source.unit.test.ts` (it reads the files with `node:fs`):
  - `TC-R1-09-26 the source knows no field id and no code of a drive`: the list of `.ts` files
    under `packages/rules/src` has 1 file or more. No file text matches: `/\bExamID\b/`; one of
    `UR`, `SC`, `ST`, `EWS`, `WB` in quotes (`'`, `"` or a backtick); `/["'`]OBC/`; the whole words
`religion`, `criminal`, `birth_date`, `category`, `gender`, `husband` (`/\b<word>/`); a number
30 to 34 in a comparison
(`/(?:[<>]=?|[!=]==?)\s*3[0-4]\b|\b3[0-4]\s*(?:[<>]=?|[!=]==?)/`).
  - `TC-R1-09-26 (checks) the scan finds each kind of problem`: each pattern matches a sample text
    (`"if (id === 'UR')"`, `'age <= 30'`, `'ExamID == 34'`, `'// fee by category'`) and does not
    match `'birthDateField'`, `'processingCharge'`, `'[31, 28, 31, 30]'`.
  - `TC-R1-09-62 the source has no Node API, no dynamic code, no clock and no locale`: each import
    specifier of each source file is `zod` or starts with `./`. No file text matches: `require(`,
    `/\bprocess\b/`, `/\bBuffer\b/`, `/\bglobal(This)?\b/`, `__dirname`, `__filename`, `eval(`,
    `/\bFunction\s*\(/`, `new Function`, `setTimeout`, `setInterval`, `new RegExp`, `/\bDate\b/`,
    `Math.random`, `/\.toLocale[A-Za-z]*\s*\(/`, `localeCompare`, `/\bIntl\b/`, `eslint-disable`,
    `nosemgrep`. `Object.keys(packageJson.dependencies)` equals `['zod']`. `tsconfig.build.json`
    has `types` `[]` and no `lib` entry other than `ES2023` and `DOM`.
  - `TC-R1-09-62 (checks) the scan finds each kind of problem`: sample texts for 6 of the patterns.

- [ ] **Step 3: Run** `pnpm --filter @prb/rules test`. Expected: FAIL (`src` has no file; the
      build has no input). Commit: `git add packages/rules pnpm-lock.yaml && git commit -m
"test(red): TC-R1-09-12, -26, -45, -49, -50, -51, -62 (dates and source guards)"`.
- [ ] **Step 4: Write `src/limits.ts`, `src/dates.ts` and `src/index.ts`.** `limits.ts` exports
      `LIMITS` (the values of "Limits" as `as const`), `FIELD_TYPES`, `FORMAT_NAMES`,
      `CONDITION_OPS` and `RESERVED_NAMES` as `readonly` arrays. `dates.ts` uses only integer
      arithmetic: a table of month lengths, `isLeapYear`, and loops for months and days.
      `index.ts` exports the names of `limits.ts`.
- [ ] **Step 5: Run** `pnpm --filter @prb/rules test && pnpm --filter @prb/rules lint && pnpm
--filter @prb/rules typecheck`. Expected: PASS, line coverage 95 % or more.
- [ ] **Step 6: Commit.** `git commit -m "feat(rules): package, calendar arithmetic without Date,
source guards"`

### Task 2: `parseRuleConfig`: clean copy, structure and limits

**Files:**

- Create: `packages/rules/src/types.ts`, `src/errors.ts`, `src/snapshot.ts`, `src/leaf.ts`,
  `src/schema.ts`, `src/condition-schema.ts`
- Modify: `packages/rules/src/index.ts`
- Test: `packages/rules/test/support/fixtures.ts`, `test/support/random.ts`,
  `test/schema.unit.test.ts`

**Interfaces:**

- Consumes: `parseIsoDate`, `LIMITS`, the name lists (Task 1).
- Produces:
  - `parseRuleConfig(input: unknown): ParseResult` (structure checks; Task 3 adds the references);
  - `src/errors.ts`: `class ErrorList { add(path: string, code: string, params?: Record<string,
unknown>): void; sorted(): RuleError[] }`, `childPath(parent: string, key: string): string`,
    `indexPath(parent: string, index: number): string`, `echo(value: unknown): string | undefined`
    (a text of 64 units or less, else `undefined`);
  - `src/snapshot.ts`: `snapshot(input: unknown, errors: ErrorList, rootPath: string): Json |
typeof INVALID | typeof TOO_DEEP` (a loop with a stack; objects with a `null` prototype; own
    enumerable keys read with `Object.getOwnPropertyDescriptor`);
  - `src/leaf.ts`: the `zod` leaf schemas (`paise`, `years`, `fieldId`, `otherId`, `optionCode`,
    `channelCode`, `versionText`, `maxLength`, `decimals`, `bound`, `offset`) and `isValid(schema,
value): boolean`;
  - `src/condition-schema.ts`: `checkCondition(node: Json, path: string, state: SchemaState):
void` (a loop; depth 16; the count of 20,000; `unknown_part`; the keys of each `op`);
  - `test/support/fixtures.ts` and `test/support/random.ts` (`mulberry32(seed: number): () =>
number`, `randomJson(next: () => number, depth: number, keys: string[]): unknown`).

- [ ] **Step 1: Write the fixtures and the failing tests** in `test/schema.unit.test.ts`. Each
      test uses the inputs of its row in the test-case file. `i` is 5 (`husband_name`) and `r` is 14
      (`religion`).
  - `TC-R1-09-01 accepts S1`: `parseRuleConfig(JSON.parse(S1_TEXT))` is `{ ok: true, config }`;
    `config.form.fields.map((f) => f.id)` equals the 24 ids in the S1 order; `config.version` is
    `'S1-v1'`; `Object.isFrozen(config)` and `Object.isFrozen(config.form.fields[0])` are `true`.
  - `TC-R1-09-09 needs each label in English and Bengali` (`it.each`): (a) to (c) exactly `[{
path: 'form.fields[14].label.bn', code: 'missing_label', params: {} }]`; (d)
    `form.fields[23].help.bn`; (e) `form.fields[14].options[0].label.bn`; (f)
    `form.sections[2].title.en`; (g) `ok: true` and `config.form.fields[14].label.bn === 'ধর্ম'`.
  - `TC-R1-09-10 (list sizes)`: (b) `[{ path: 'form.fields[14].options', code: 'invalid_value',
params: {} }]`; (c) 1,000 options: `ok: true`; (d) 1,001: `[{ path: 'form.fields[14].options',
code: 'too_large', params: { max: 1000 } }]`.
  - `TC-R1-09-12 accepts only ISO reference dates` (`it.each` of the 9 values): `'2024-02-29'`
    gives `ok: true`; each other value gives exactly `[{ path: 'age.referenceDate', code:
'invalid_date', params: {} }]`. Also `'1899-12-31'` and `'2201-01-01'` give `invalid_date`.
  - `TC-R1-09-13 checks the years of an age band`: 20/30, 25/25, 0/100 give `ok: true`. 31/30 and
    -1/30 and 20.5/30 give 1 `invalid_value` at `age.bands[5].minYears`. 20/101 gives it at
    `age.bands[5].maxYears`. `minService` `{ years: 3, months: 12, days: 0 }` (with
    `serviceFields`) gives it at `age.bands[5].minService.months`.
  - `TC-R1-09-14 accepts only integer paise`: `0` and `100000000` give `ok: true`. Each of
    `100000001`, `1500.5`, `-1`, `'12000'`, `null` gives exactly `[{ path:
'fee.rows[1].applicationFee', code: 'invalid_value', params: {} }]`. Empty `fee.rows`:
    `invalid_value` at `fee.rows`. `F2.channels` `{}`: `invalid_value` at `fee.rows[1].channels`.
  - `TC-R1-09-15 has no pattern text from the configuration`: (a) `[{ path:
'form.fields[0].pattern', code: 'unknown_key', params: {} }]`; (b) `[{ path:
'form.fields[0].format', code: 'unknown_part', params: { value: 'regex:^(a+)+$' } }]`; (c) the
    same with `value: 'pan_card'`; (d) `it.each(FORMAT_NAMES)`: `ok: true`.
  - `TC-R1-09-16 refuses a deep condition without a stack overflow`: depth 16: `ok: true`. Depth
    17 and depth 100,000 (`chainOfNot`): exactly `[{ path: 'form.fields[5].showIf', code:
'too_deep', params: { max: 16 } }]`. No call throws. The call for 100,000 ends in less than
    1,000 ms (`performance.now()`).
  - `TC-R1-09-17 refuses a very large configuration`: (a) 500 fields (`smallConfig`): `ok: true`.
    (b) 501: `[{ path: 'form.fields', code: 'too_large', params: { max: 500 } }]`. (c) `[{ path:
'form.fields[5].showIf', code: 'too_large', params: { max: 20000 } }]`. (d) a Bengali label of
    200 code points: `ok: true`. (e) 201: `[{ path: 'form.fields[14].label.bn', code: 'too_long',
params: { max: 200 } }]`. (f) `[{ path: 'form.fields[0].maxLength', code: 'invalid_value',
params: {} }]`. Each call ends in less than 1,000 ms.
  - `TC-R1-09-18 has no prototype pollution`: (a) the paths of the `unknown_key` errors are
    exactly `['__proto__', 'form.fields[0].__proto__', 'form.fields[0].label.__proto__']`. (b) 1
    `unknown_key` at `constructor`. (c) field id `constructor`: `[{ path: 'form.fields[24].id', code:
'reserved_id', params: { id: 'constructor' } }]` and the `unknown_field` errors of the
    references to `full_name` are not there (the test changes the id of a new 25th field, not of a
    field with references); field id `__proto__`: 1 `invalid_value` at that `.id`. After all
    calls: `({} as Record<string, unknown>).polluted` is `undefined`, and
    `Object.getOwnPropertyNames(Object.prototype)` equals the list from before the calls.
  - `TC-R1-09-19 accepts only data` (`it.each`): a function as `showIf` (a `vi.fn()`; it has 0
    calls after the test): `invalid_value` at `form.fields[5].showIf`. `undefined` as the label of
    `religion`: `invalid_value` at `form.fields[14].label`. `NaN`, `Infinity`:
    `fee.rows[1].applicationFee`. A `Date` as `referenceDate`: `invalid_value` at
    `age.referenceDate`. `10n` as `processingCharge`: `fee.rows[1].processingCharge`. A class
    instance as field 0: `form.fields[0]`. `form: 'x'`: `form`. `null` as the input: path `''`.
    An object with a getter that throws as `fee`: `invalid_value` at `fee`, and the getter has 0
    calls. Each result has `ok: false` and exactly 1 error. No call throws.
  - `TC-R1-09-21 accepts only schemaVersion 1` (`it.each([2, undefined, '1'])`): exactly `[{ path:
'schemaVersion', code: 'invalid_value', params: {} }]`.
  - `TC-R1-09-22 never throws on random input`: `mulberry32(20261208)`, 1,000 values of
    `randomJson` (depth to 50; keys from the S1 field ids and `op`, `of`, `when`, `__proto__`,
    Bengali text). Each call returns `ok: true` with a `config`, or `ok: false` with `errors.length

> = 1`and each error with exactly the keys`path`, `code`, `params`. A second run with the same
    seed gives results that are equal (`toEqual`).

- [ ] **Step 2: Run** `pnpm --filter @prb/rules exec vitest run test/schema.unit.test.ts`.
      Expected: FAIL, `parseRuleConfig` is not exported. Commit: `git commit -m "test(red):
TC-R1-09-01, -09, -10, -12 to -19, -21, -22"`.
- [ ] **Step 3: Write the code.**
  - `snapshot.ts`: one loop with a stack of `{ source, target, path, depth }`. An array longer
    than 20,001 entries or an object with more than 2,000 keys is not copied: it becomes a marker
    `TOO_LARGE` (the node check then gives `too_large` or `invalid_value` at its path). A depth
    above 64 gives the marker `TOO_DEEP`. A value that is not JSON data gives `invalid_value` and
    the marker `INVALID`. The markers are frozen module constants, compared with `===`.
  - `schema.ts`: `parseRuleConfig` calls `snapshot`, then checks the nodes in this order: root,
    sections, fields, cross-field rules, eligibility rules, age, fee rows, documents. For each
    node: the node must be an object (`invalid_value`); each key must be in the key list of the
    node kind (a `readonly string[]`, checked with `includes`); each leaf goes through `isValid`
    of `leaf.ts`. A node with the marker `INVALID` gets no second error. A list above its limit
    gets `too_large`, and its entries are not checked.
  - `condition-schema.ts`: a loop with a stack. It counts the nodes in the `SchemaState` (`{
errors, conditionCount, fields, ... }`). A chain of more than 16 `all`/`any`/`not` nodes, or a
    `TOO_DEEP` marker, gives 1 `too_deep` at the root of the condition, and the other errors of
    that condition are dropped. A condition that takes the count above 20,000 gives 1 `too_large`
    at its root; its nodes are not added to the count.
  - On success: add the private symbol mark, freeze the copy deeply (a loop), return `{ ok: true,
config }`. On errors: `{ ok: false, errors: errors.sorted() }`.
  - The `try`/`catch` of "Evaluation" step 16.
- [ ] **Step 4: Run** `pnpm --filter @prb/rules test`. Expected: PASS, coverage 95 % or more. Add
      a test `TC-R1-09-19 (catch) returns an error when the input throws` (a `Proxy` whose traps
      throw gives `{ ok: false, errors: [{ path: '', code: 'invalid_value', params: {} }] }`) if
      the `catch` line has no coverage.
- [ ] **Step 5: Commit.** `git commit -m "feat(rules): parseRuleConfig with a clean copy, the
library of parts and limits"`

### Task 3: `parseRuleConfig`: references, duplicate ids and loops

**Files:**

- Create: `packages/rules/src/references.ts`
- Modify: `packages/rules/src/schema.ts`, `packages/rules/src/condition-schema.ts`
- Test: `packages/rules/test/references.unit.test.ts`

**Interfaces:**

- Consumes: `SchemaState`, `ErrorList`, `checkCondition` (Task 2).
- Produces: `checkReferences(config: Json, state: SchemaState): void` and `findCycles(fields:
FieldNode[], errors: ErrorList): void` in `src/references.ts`. `parseRuleConfig` keeps its
  signature.

- [ ] **Step 1: Write the failing tests** in `test/references.unit.test.ts`.
  - `TC-R1-09-02 refuses an unknown part`: exactly `{ ok: false, errors: [{ path:
'form.fields[5].showIf.op', code: 'unknown_part', params: { value: 'matches' } }] }`.
  - `TC-R1-09-03 does not reach Object.prototype` (`it.each` of the 5 names × `op` and `kind`):
    exactly 1 error, `unknown_part`, at `form.fields[5].showIf.op` or `eligibility.rules[0].kind`,
    `params: { value: <name> }`. No call throws.
  - `TC-R1-09-04 has no SQL text and no procedure name`: (a) `[{ path:
'eligibility.rules[2].kind', code: 'unknown_part', params: { value: 'sql' } }]`; (b) `[{ path:
'age.validateProc', code: 'unknown_key', params: {} }]`; (c) `[{ path:
'documents[0].requiredIfSql', code: 'unknown_key', params: {} }]`.
  - `TC-R1-09-05 refuses a reference to an unknown field`: exactly 6 errors, each `unknown_field`.
    The paths are, sorted with `<`: `age.birthDateField` (`params: { field: 'dob' }`),
    `documents[0].requiredIf.field`, `eligibility.rules[0].check.field`, `fee.rows[0].when.field`,
    `form.crossFieldRules[0].left`, `form.fields[5].showIf.of[0].field` (each `params: { field:
'gendr' }`). `errors` is in this order.
  - `TC-R1-09-06 refuses a field that refers to itself`: exactly `[{ path:
'form.fields[5].showIf', code: 'cycle', params: { cycle: ['husband_name', 'husband_name'] } }]`.
  - `TC-R1-09-07 refuses a loop`: 3 fields: exactly 1 error, `path` `form.fields[0].showIf`,
    `params.cycle` `['a', 'c', 'b', 'a']`. 200 fields (`f1` shown if `f2`, ..., `f200` shown if
    `f1`): 1 error, `params.cycle.length` 201, first and last entry `f1`, no `RangeError`. A second
    call gives an equal result.
  - `TC-R1-09-08 refuses a duplicate id`: exactly 6 errors `duplicate_id`. Paths and `params.id`:
    `form.fields[24].id` `religion`; `form.fields[7].options[5].code` `SC`;
    `eligibility.rules[2].id` `min_percent`; `fee.rows[2].id` `F1`; `documents[4].id`
    `caste_cert`; `age.bands[9].id` `ur`.
  - `TC-R1-09-10 (option) refuses an unknown option code`: (a) exactly `[{ path:
'form.fields[5].showIf.value', code: 'unknown_option', params: { field: 'category', value: 'OBC'
} }]`.
  - `TC-R1-09-11 checks the operator against the field type`: (a) 1 `invalid_value` at
    `<condition>.op`; (b) 1 `invalid_date` at `<condition>.value`; (c) 1 `invalid_value` at
    `<condition>.op`; (d) exactly `[{ path: 'eligibility.rules[1].check', code: 'invalid_value',
params: {} }]`. Also: a `check` with `is_set` gives `invalid_value` at `.check`; a band with
    `minService` and no `serviceFields` gives `invalid_value` at `age.bands[k].serviceFields`; a
    cross-field rule between a `number` and a `date` field gives `invalid_value` at `.right`; an
    eligibility rule with the id `age` gives `reserved_id`; a field with an unknown `section` gives
    `invalid_value` at `.section`.
  - `TC-R1-09-20 reports all errors, sorted, with a path`: exactly 3 errors, in this order:
    `form.fields[14].label.bn` `missing_label`; `form.fields[24].id` `duplicate_id`;
    `form.fields[5].showIf.op` `unknown_part`. For each error, `Object.keys(error).sort()` equals
    `['code', 'params', 'path']`.
- [ ] **Step 2: Run** `pnpm --filter @prb/rules exec vitest run test/references.unit.test.ts`.
      Expected: FAIL (for example TC-R1-09-05 gets `ok: true`). TC-R1-09-02, -03 and -04 can pass
      at once (Task 2 has the part and key checks): write that in the commit message. Commit: `git
commit -m "test(red): TC-R1-09-02 to -08, -10, -11, -20"`.
- [ ] **Step 3: Write the code.**
  - The field index is a `Map<string, FieldNode>` (the first entry with an id wins). Duplicate
    checks use a `Set` for each list.
  - `checkCondition` now checks each leaf against the field index: `unknown_field`, then the
    operator against the field type, then the value (`unknown_option`, `invalid_date`,
    `invalid_value`).
  - `findCycles`: a depth-first search with an explicit stack and 3 states for each field (new, on
    the stack, done). The references of a field are the `field` values of its `showIf`, in the
    order of the text. A reference to a field on the stack gives a loop: take the ids from that
    field to the top of the stack, turn the list so that the field with the lowest index is first,
    add that id again at the end.
  - On success, `parseRuleConfig` also proves that an evaluation order of the fields exists.
- [ ] **Step 4: Run** `pnpm --filter @prb/rules test`. Expected: PASS (also the tests of Task 2),
      coverage 95 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(rules): references, duplicate ids and loops in the
configuration check"`

### Task 4: `evaluateApplication`: form, "show field if", field checks, documents

**Files:**

- Create: `packages/rules/src/conditions.ts`, `src/formats.ts`, `src/form.ts`,
  `src/documents.ts`, `src/evaluate.ts`
- Modify: `packages/rules/src/types.ts`, `packages/rules/src/index.ts`
- Test: `packages/rules/test/form.unit.test.ts`

**Interfaces:**

- Consumes: `parseRuleConfig`, the mark of a parsed configuration, `ErrorList`, `parseIsoDate`.
- Produces:
  - `evaluateApplication(config: RuleConfig, values: unknown)`: in this task the result has the 6
    keys `configVersion`, `valuesUsed`, `visibleFields`, `requiredFields`, `fieldErrors`,
    `requiredDocuments`. Task 5 adds `eligibility`. Task 6 adds `fee`;
  - `src/conditions.ts`: `type Tri = true | false | null` (`null` is unknown);
    `evaluateCondition(condition: Condition | undefined, used: ReadonlyMap<string, UsableValue>):
Tri`; `missingFields(condition: Condition, used: ReadonlyMap<string, UsableValue>): string[]`;
    `type UsableValue = string | number | boolean`;
  - `src/formats.ts`: `matchesFormat(name: FormatName, nfcText: string): boolean`;
  - `src/form.ts`: `evaluateForm(config: RuleConfig, values: unknown): FormState` with `FormState
= { used: Map<string, UsableValue>; visibleFields: string[]; requiredFields: string[]; errors:
ErrorList }`;
  - `src/documents.ts`: `requiredDocuments(config: RuleConfig, used: ReadonlyMap<string,
UsableValue>): string[]`.

- [ ] **Step 1: Write the failing tests** in `test/form.unit.test.ts`. `S1p` is `parsed(s1())`.
      "errors for `x`" means the entries of `fieldErrors` with the path `values.x`.
  - `TC-R1-09-23 shows the fields of C1`: `visibleFields` equals `R1.visibleFields`; `fieldErrors`
    is `[]`; `valuesUsed` equals `C1`; `requiredFields` equals `R1.requiredFields`.
  - `TC-R1-09-24 asks only the questions that the configuration lists`: `(S1, C1)`:
    `visibleFields` contains `religion` and `criminal_case`. `(S2, C1b)`: it contains none of
    `religion`, `criminal_case`, `criminal_case_details`; `fieldErrors` is `[]`. `(S2, C1)`:
    `fieldErrors` equals `[{ path: 'values.criminal_case', code: 'unknown_field', params: {} }, {
path: 'values.religion', code: 'unknown_field', params: {} }]`.
  - `TC-R1-09-25 (form) takes the codes from the configuration`: `(S4, CAT_P)`: `fieldErrors`
    `[]`. `(S4, UR)`: `fieldErrors` equals `[{ path: 'values.category', code: 'not_in_list',
params: {} }]`, and `valuesUsed` has no `category` and no `ews`.
  - `TC-R1-09-27 shows the husband's name only for a married female` (`it.each` of the 4
    candidates): `F` + `M`: `husband_name` is in `visibleFields` and `requiredFields`,
    `fieldErrors` `[]`. The other 3: it is in none of the 2 lists, `fieldErrors` `[]`.
  - `TC-R1-09-28 does not require a hidden field`: (a) and (c): no error for `ews`, `ews` not in
    `requiredFields`. (b): `fieldErrors` equals `[{ path: 'values.ews', code: 'required', params:
{} }]`.
  - `TC-R1-09-29 does not use the value of a hidden field`: the 2 results are equal (`toEqual`).
    `valuesUsed` has none of `ews`, `criminal_case_details`, `service_years`. `requiredDocuments`
    is `['caste_cert']`. `fieldErrors` is `[]`.
  - `TC-R1-09-30 hides a field whose condition uses a hidden field`: `visibleFields` `['a']`;
    `requiredFields` `['a']` or `[]` as `a.required` says; `fieldErrors` `[]`; `requiredDocuments`
    `[]`.
  - `TC-R1-09-31 knows a missing value from false and 0`: `full_name` `''`, `'   '`, `null`,
    absent: `fieldErrors` equals `[{ path: 'values.full_name', code: 'required', params: {} }]`.
    `criminal_case` `false`: `fieldErrors` `[]`. Sub-category `H` with service 10/0/0:
    `fieldErrors` `[]`, and `valuesUsed.service_months` is `0`.
  - `TC-R1-09-32 (form) refuses a value of the wrong type` (`it.each`): `birth_date` `20000615`,
    `'15/06/2000'`: `wrong_type`. `'2000-02-30'`: `invalid_date`. `class_x_year` `'2016'`,
    `criminal_case` `'Y'`, `category` `1`, `gender` `['M']`, `full_name` `{}`: `wrong_type`. In
    each case `fieldErrors` has exactly that 1 error, with `params` `{}`. `values` `null`, `[]`,
    `'C1'`: `fieldErrors` equals `[{ path: 'values', code: 'wrong_type', params: {} }]`,
    `valuesUsed` `{}`. No call throws.
  - `TC-R1-09-33 checks the range and the decimals of a number` (`it.each`): `0`, `100`, `62.55`,
    `1950`, `2030`: no error for the field. `100.01`: `above_max`, `params` `{ max: 100 }`. `2031`:
    `above_max`, `{ max: 2030 }`. `-0.01`: `below_min`, `{ min: 0 }`. `1949`: `below_min`, `{ min:
1950 }`. `62.555`: `too_many_decimals`, `{ decimals: 2 }`. `2016.5`: `too_many_decimals`, `{
decimals: 0 }`.
  - `TC-R1-09-34 counts the length of a name after NFC and changes no text`: 45 Latin letters: no
    error. 46: `{ path: 'values.full_name', code: 'too_long', params: { max: 45 } }`. `name_bn`
    `'শেখ রহমান'`: no error, `valuesUsed.name_bn` is the same text (`toBe`). `'নিয়োগ'` and
    `'নিয়োগ'`: no error for both, and each `valuesUsed.name_bn` is the text as given.
    45 Bengali code points: no error; 46: `too_long`. `full_name` `'শেখ রহমান'`: `format`.
  - `TC-R1-09-35 does not guess a spelling or a code`: `'Shaikh Rahman'`: no error,
    `valuesUsed.full_name` is `'Shaikh Rahman'`. `'Sk. Rahaman'`, `' Shaikh Rahman'`, `'Shaikh
 Rahman'` (2 spaces): `format`. `category` `'ur'`, `'UR '`, `'Ur'`, `'U R'`: `not_in_list`.
  - `TC-R1-09-69 refuses control characters and permits Bengali joining characters`: the values and
    results of the test-case row TC-R1-09-69 (`smallConfig` with `a` and `b`). It has a vector.
  - `TC-R1-09-36 has safe formats`: `mobile` `'6000000000'`, `'9999999999'`: no error.
    `'5999999999'`, `'987654321'`, `'98765432101'`, `'98765 43210'`, `'９８７６５４３２１０'`:
    `format`. `full_name` of 100,000 `a` and `!`: `too_long`. A configuration with an optional
    field `email` (`text`, `format` `email`, `maxLength` 254) and a value of 100,000 `a` and `@`:
    `too_long`. `'kn@example.test'`: no error; `'a@b'`, `'a b@example.test'`, `'a@@example.test'`:
    `format`. For each of the 5 formats, a field with `maxLength` 2,000 and a value of 2,000
    characters of the form `'a.a.a. ... a!'` (and `'a a a ... a!'` for the 2 name formats): the
    result has `format`. Each call of this test ends in less than 200 ms.
  - `TC-R1-09-37 checks the cross-field rules`: `hs_year` `2018`: no error. `2017`: `fieldErrors`
    equals `[{ path: 'values.hs_year', code: 'cross_field', params: { ruleId: 'hs_after_x' } }]`.
    No `hs_year`: `[]`. MSP `true` with (`2020-01-01`, `2020-01-02`): `[]`. With equal dates and
    with reversed dates: `[{ path: 'values.msp_to', code: 'cross_field', params: { ruleId:
'msp_order' } }]`. `msp` `false` with reversed dates: `[]`, and `valuesUsed` has no `msp_from`.
  - `TC-R1-09-38 uses a text only as data`: `full_name` with the SQL text: 1 error `format`.
    `criminal_case_details` with the SQL text: `fieldErrors` `[]`, and
    `valuesUsed.criminal_case_details` is the text (`toBe`). The result for a text of the same
    length with only the letter `a` has the same `visibleFields`, `requiredFields` and
    `fieldErrors`.
  - `TC-R1-09-39 lists the required documents in configuration order` (`it.each`): `[]`;
    `['ews_cert']`; `['caste_cert']`; `['service_cert']`; `['caste_cert', 'discharge_cert']`.
  - `TC-R1-09-01 (unparsed) refuses a configuration that is not valid`:
    `evaluateApplication({ form: 'x' } as never, C1).fieldErrors` equals `[{ path: 'config', code:
'invalid_config', params: {} }]`. `evaluateApplication(s1() as never, C1)` (S1 without a call
    to `parseRuleConfig`) equals the result for `S1p`.
- [ ] **Step 2: Run** `pnpm --filter @prb/rules exec vitest run test/form.unit.test.ts`. Expected:
      FAIL, `evaluateApplication` is not exported. Commit: `git commit -m "test(red): TC-R1-09-23
to -25, -27 to -39"`.
- [ ] **Step 3: Write the code** as "Evaluation" steps 1 to 10, 15, 16 and 17 say.
  - `conditions.ts`: `evaluateCondition` uses a `switch` on `op`. Recursion is permitted here: a
    parsed configuration has a depth of 16 or less.
  - `form.ts`: make the field order with a loop (the references of each field are known to have
    no loop). Use a `Map` for the usable values. Build `valuesUsed` in configuration order.
  - `formats.ts`: a `switch` on the format name with the 5 literal patterns.
- [ ] **Step 4: Run** `pnpm --filter @prb/rules test`. Expected: PASS, coverage 95 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(rules): evaluateApplication for the form, field
checks and documents"`

### Task 5: Eligibility and age bands

**Files:**

- Create: `packages/rules/src/age.ts`, `packages/rules/src/eligibility.ts`
- Modify: `packages/rules/src/evaluate.ts`, `packages/rules/src/types.ts`
- Test: `packages/rules/test/eligibility.unit.test.ts`, `packages/rules/test/age.unit.test.ts`

**Interfaces:**

- Consumes: `FormState.used`, `evaluateCondition` (Task 4); the functions of `dates.ts` (Task 1).
- Produces: `evaluateAge(config: RuleConfig, used: ReadonlyMap<string, UsableValue>):
RuleResult[]` (`[]` when the configuration has no `age`); `evaluateEligibility(config:
RuleConfig, used: ReadonlyMap<string, UsableValue>): EligibilityResult` (it calls `evaluateAge`
  first); the key `eligibility` in the result of `evaluateApplication`.

- [ ] **Step 1: Write the failing tests.** `age(result)` is the rule with `ruleId` `'age'`.

  `test/eligibility.unit.test.ts`:
  - `TC-R1-09-41 gives each rule with the candidate's own value`: `eligibility` equals
    `R1.eligibility`. No rule has the id `domicile_category`.
  - `TC-R1-09-42 checks all rules, not only up to the first failure`: `overall` `'not_eligible'`.
    `rules` equals `[{ ruleId: 'age', bandId: 'scst', outcome: 'meets', value: '2000-06-15',
limits: { bornOnOrAfter: '1989-01-01', bornOnOrBefore: '2006-01-01' } }, { ruleId:
'domicile_category', outcome: 'does_not_meet', value: 'SC', limits: { values: ['UR'] } }, {
ruleId: 'min_percent', outcome: 'meets', value: 62.5, limits: { min: 35 } }]`.
  - `TC-R1-09-43 compares the marks with the limit`: `35`: `{ ruleId: 'min_percent', outcome:
'meets', value: 35, limits: { min: 35 } }`. `34.99`: `outcome` `'does_not_meet'`, `value`
    `34.99`, `limits` `{ min: 35 }`, `overall` `'not_eligible'`.
  - `TC-R1-09-44 has a third outcome for a missing value`: (a) `age` equals `{ ruleId: 'age',
bandId: 'ur', outcome: 'unknown', value: null, limits: { bornOnOrAfter: '1994-01-01',
bornOnOrBefore: '2006-01-01' } }`; `overall` `'unknown'`; `fieldErrors` contains `{ path:
'values.birth_date', code: 'required', params: {} }`. (b) `age` equals `{ ruleId: 'age', bandId:
null, outcome: 'unknown', value: '2000-06-15', limits: null }`; `overall` `'unknown'`. (c)
    `overall` `'not_eligible'`.
  - `TC-R1-09-25 (band) takes the band from the configuration`: `(S4, CAT_P)`: `age.bandId` is
    `'ur'`.
  - `TC-R1-09-32 (eligibility) gives unknown for values of the wrong type`: `values` `null`, `[]`
    and `'C1'`: `eligibility.overall` is `'unknown'`.

  `test/age.unit.test.ts`:
  - `TC-R1-09-45 includes the 2 ends of the band` (`it.each`): each `age.limits` equals `{
bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2004-01-01' }` and `age.value` is the birth date.
    `1994-01-01`, `2004-01-01`: `meets`. `1993-12-31`, `2004-01-02`: `does_not_meet`.
  - `TC-R1-09-46 gives the limits of the legacy age table` (`it.each`, configuration L made with
    `smallConfig` and 8 bands on a pick-list field `band_key`): the 8 pairs (`bornOnOrAfter`,
    `bornOnOrBefore`): `1994-01-01`/`2006-01-01`, `1991-01-01`/`2006-01-01`,
    `1991-01-01`/`2006-01-01`, `1989-01-01`/`2006-01-01`, `1986-01-01`/`2006-01-01`,
    `1994-01-01`/`2004-01-01`, `1991-01-01`/`2004-01-01`, `1989-01-01`/`2004-01-01`.
  - `TC-R1-09-47 uses the first band that is true`: `bandId` (a) `ur`, (b) `ur_t`, (c) `obc`, (d)
    `scst`, (e) `scst_t`, (f) `ex_ye`, (g) `dept`. With `ex_ye` and `ur` in changed places, (f)
    gives `ur`.
  - `TC-R1-09-48 does not meet when no band applies`: `age` equals `{ ruleId: 'age', bandId: null,
outcome: 'does_not_meet', reason: 'no_band', value: '2000-06-15', limits: null }`; `overall`
    `'not_eligible'`.
  - `TC-R1-09-49 handles a reference date on 29 February`: 18–30: `limits` `{ bornOnOrAfter:
'1994-03-01', bornOnOrBefore: '2006-02-28' }`; `1994-03-01`, `2006-02-28`: `meets`;
    `1994-02-28`, `2006-03-01`: `does_not_meet`. 18–32: `bornOnOrAfter` `'1992-02-29'`;
    `1992-02-29` `meets`; `1992-02-28` `does_not_meet`.
  - `TC-R1-09-50 handles a birth date on 29 February`: (a) `bornOnOrBefore` `'2000-02-28'`,
    `does_not_meet`. (b) `'2000-03-01'`, `meets`. (c) `fieldErrors` contains `{ path:
'values.birth_date', code: 'invalid_date', params: {} }`; `age.outcome` `'unknown'`; `age.value`
    `null`.
  - `TC-R1-09-51 checks the service length and the age after service` (`it.each`): the rule ids
    are `['age', 'min_service', 'min_age_after_service', 'min_percent']`. `age`: `bandId` `'cv'`,
    `limits` `{ bornOnOrAfter: '1989-01-01', bornOnOrBefore: '2006-01-01' }`. `min_service`:
    `value` `{ years, months, days }` of the case, `limits` `{ years: 3, months: 0, days: 0 }`.
    `min_age_after_service`: (a) to (c) `value.serviceStart` `'2019-01-01'`, `limits` `{ minYears:
18, bornOnOrBefore: '2001-01-01' }`; (d), (e) `'2020-06-16'` and `'2002-06-16'`. Outcomes of
    `min_age_after_service`: (a), (b), (d) `meets`; (c), (e) `does_not_meet`. Outcomes of
    `min_service`: (f) `meets`; (g) `does_not_meet`.
  - `TC-R1-09-52 gives the service rules only to the bands that have them`: (a) `age` `{ bandId:
'ex_hv', outcome: 'meets', limits: { bornOnOrAfter: '1984-01-01', bornOnOrBefore: '2006-01-01'
} }`, `min_service` `meets`, `min_age_after_service` `meets` with `value` `{ birthDate:
'1985-03-10', serviceStart: '2014-01-01' }` and `limits` `{ minYears: 18, bornOnOrBefore:
'1996-01-01' }`. (b) `min_service` `does_not_meet`. (c) the rule ids are `['age',
'min_percent']`, `bandId` `'ex_ye'`. (d) `bandId` `'dept'`, `meets`, `limits.bornOnOrAfter`
    `'1989-01-01'`. (e) `bandId` `'ur'`, no service rule, `valuesUsed` has no `service_years`.
  - `TC-R1-09-53 uses the legacy limits of the service length` (`it.each`): 40/11/29:
    `fieldErrors` `[]`. 41/0/0: `{ path: 'values.service_years', code: 'above_max', params: { max:
40 } }`. 10/12/0: `above_max` at `values.service_months`. 10/0/30: `above_max` at
    `values.service_days`. 10/-1/0: `below_min` at `values.service_months`. In the 4 error cases,
    `min_service` equals `{ ruleId: 'min_service', outcome: 'unknown', value: null, limits: {
years: 3, months: 0, days: 0 } }` and `min_age_after_service` has `outcome` `'unknown'`, `value`
    `null`, `limits` `{ minYears: 18, bornOnOrBefore: null }`.

- [ ] **Step 2: Run** `pnpm --filter @prb/rules exec vitest run test/eligibility.unit.test.ts
test/age.unit.test.ts`. Expected: FAIL, `eligibility` is `undefined`. Commit: `git commit -m
"test(red): TC-R1-09-41 to -53, -25 (band), -32 (eligibility)"`.
- [ ] **Step 3: Write `age.ts` and `eligibility.ts`** as "Age rules" and "Evaluation" steps 11 to
      13 say. Add the key `eligibility` to `ApplicationResult` and to `evaluate.ts`, after
      `fieldErrors`.
- [ ] **Step 4: Run** `pnpm --filter @prb/rules test`. Expected: PASS, coverage 95 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(rules): eligibility rules and age bands with a
result for each rule"`

### Task 6: Fee

**Files:**

- Create: `packages/rules/src/fee.ts`
- Modify: `packages/rules/src/evaluate.ts`, `packages/rules/src/types.ts`
- Test: `packages/rules/test/fee.unit.test.ts`

**Interfaces:**

- Consumes: `evaluateCondition`, `missingFields` (Task 4).
- Produces: `calculateFee(config: RuleConfig, used: ReadonlyMap<string, UsableValue>): FeeResult`;
  the key `fee` in the result of `evaluateApplication`.

- [ ] **Step 1: Write the failing tests** in `test/fee.unit.test.ts`.
  - `TC-R1-09-55 gives the fee by category in integer paise`: UR: `fee` equals `R1.fee`. SC: `{
ok: true, rowId: 'F1', applicationFee: 0, processingCharge: 3000, channels: [{ channel:
'online', charge: 0, total: 3000 }, { channel: 'esahaj', charge: 3000, total: 6000 }] }`. OBC-B:
    equals `R1.fee`. Each amount passes `Number.isSafeInteger`.
  - `TC-R1-09-56 uses the first row that is true`: `FX` first: `{ ok: true, rowId: 'FX',
applicationFee: 0, processingCharge: 0, channels: [{ channel: 'online', charge: 0, total: 0 }]
}`. `FX` after `F2`: `rowId` `'F2'`, `channels[0].total` `15000`.
  - `TC-R1-09-57 gives a defined result when no row applies`: (a) `fee` equals `{ ok: false, code:
'no_fee_rule', params: {} }`. (b) `{ ok: false, code: 'missing_value', params: { fields:
['category'] } }`. In both: no throw; `eligibility.rules.length` is more than 0;
    `visibleFields` and `requiredDocuments` are arrays.
  - `TC-R1-09-25 (fee) takes the fee from the configuration`: `(S4, CAT_P)`: `{ ok: true, rowId:
'FP', applicationFee: 4321, processingCharge: 0, channels: [{ channel: 'online', charge: 0,
total: 4321 }] }`. `(S4, UR)`: `{ ok: false, code: 'missing_value', params: { fields:
['category'] } }`.
  - `TC-R1-09-29 (fee) does not use a hidden value for the fee`: both candidates: `fee.rowId`
    `'F1'`.
  - `TC-R1-09-14 (amounts) adds the largest amounts without an error`: a row with `applicationFee`,
    `processingCharge` and a channel charge of `100000000` each gives `total` `300000000`.
- [ ] **Step 2: Run** `pnpm --filter @prb/rules exec vitest run test/fee.unit.test.ts`. Expected:
      FAIL, `fee` is `undefined`. Commit: `git commit -m "test(red): TC-R1-09-55 to -57, -25
(fee), -29 (fee)"`.
- [ ] **Step 3: Write `fee.ts`** as "Evaluation" step 14 says. Read the channels with
      `Object.keys(row.channels)`. Add the key `fee` to `ApplicationResult` and to `evaluate.ts`,
      after `eligibility`. Add `fee` to the result of step 1 of "Evaluation".
- [ ] **Step 4: Run** `pnpm --filter @prb/rules test`. Expected: PASS, coverage 95 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(rules): fee rows with a defined result when no row
applies"`

### Task 7: Whole result, safety of the values, vector files in Node

**Files:**

- Create: `packages/rules/test-vectors/tc-*.json` (39 files), `packages/rules/vitest.vectors.config.ts`
- Create: `packages/rules/test/support/vector-source.ts`, `test/support/vectors.ts`,
  `test/support/vector-checks.ts`, `test/support/write-vectors.ts`,
  `test/support/import-meta.d.ts`, `test/support/run-age-vectors.mjs`
- Modify: `packages/rules/package.json` (script `vectors:write`), `.prettierignore`,
  `packages/rules/src/form.ts`, `packages/rules/src/evaluate.ts`
- Test: `packages/rules/test/result.unit.test.ts`, `test/vectors.test.ts`,
  `test/timezone.test.ts`, `test/bundle.test.ts`

**Interfaces:**

- Consumes: the 2 public functions.
- Produces (test support, also for Task 8):
  - `test/support/vectors.ts`: `interface Vector { id: string; tc: string; config: unknown; values:
unknown; expected: { parse: unknown; result?: unknown } }`; `loadVectors(): Vector[]` (the glob
    with `?raw` of "Vector files", sorted by file name, then by the order in the file);
    `V_TEST_CASES: readonly string[]` (the 39 IDs);
  - `test/support/vector-checks.ts`: `interface Engine { parseRuleConfig(input: unknown):
unknown; evaluateApplication(config: never, values: unknown): unknown }`; `runVector(engine:
Engine, vector: Vector): { parse: unknown; result?: unknown }` (the `parse` part is `{ ok: true
}` or the full failure object); `walkResult(result: unknown, visit: (key: string, value:
unknown) => void): void` (it leaves out `valuesUsed`); `BENGALI_DIGIT = /[০-৯]/`.
    These 2 files use no Node API, because the browser tests import them;
  - `test/support/import-meta.d.ts`: `interface ImportMeta { glob(pattern: string, options: {
query: '?raw'; import: 'default'; eager: true }): Record<string, string> }`.

- [ ] **Step 1: Write `vector-source.ts`, `write-vectors.ts` and `vitest.vectors.config.ts`.**
      `VECTORS` has the vectors of the 39 test cases. Write each `expected` by hand from the
      test-case file and from "Evaluation": start from `R1` and change the keys that differ. Do
      not call the engine to make an `expected`. `write-vectors.ts` has 1 `it` that writes 1 file
      for each test case. `vitest.vectors.config.ts` includes only that file. Add the script
      `"vectors:write": "vitest run --config vitest.vectors.config.ts"` and the line
      `packages/rules/test-vectors/` in `.prettierignore`. Do not run the script before Step 3.
- [ ] **Step 2: Write the failing tests.**

  `test/result.unit.test.ts`:
  - `TC-R1-09-58 gives exactly the 8 keys`: `Object.keys(result)` equals `['configVersion',
'valuesUsed', 'visibleFields', 'requiredFields', 'fieldErrors', 'eligibility', 'fee',
'requiredDocuments']`; `result` equals `R1`.
  - `TC-R1-09-59 takes no result from the input`: with the 4 extra keys: `fieldErrors` equals the 4
    `unknown_field` errors at `values.bandId`, `values.eligible`, `values.fee`, `values.overall`
    (this order); `fee` equals `R1.fee`; `eligibility` equals `R1.eligibility`. `birth_date`
    `'1990-01-01'`: `age.outcome` `'does_not_meet'`, `overall` `'not_eligible'`.
  - `TC-R1-09-60 is deterministic and keeps no state`: `vi.useFakeTimers()`. Spies on `Date.now`
    and `Math.random`, and `vi.stubGlobal('Date', ...)` with a subclass that counts the calls of
    the constructor without arguments. 3 calls of `(S1, C1)` with `vi.setSystemTime` at
    `1970-01-02`, `2024-01-01` and `2099-12-31T23:59:59Z`: `JSON.stringify` of the 3 results is the
    same text (this checks the order of keys and arrays). Then `(S1, C1)`, `(S4, C1)`, `(S1, C1)`:
    the first and the third text are the same. 2 calls in `Promise.all`: the same text. The 3
    counts are 0.
  - `TC-R1-09-61 does not change its inputs`: deep copies of the S1 object and of C1 from before
    the calls equal the inputs after `parseRuleConfig(S1)` and `evaluateApplication(config, C1)`.
    Deeply frozen S1 and C1: no `TypeError`; the results equal the normal results.
  - `TC-R1-09-64 is safe with hostile values`: (a) `JSON.parse` of C1 with `"__proto__": {
"polluted": "yes" }`: `fieldErrors` equals `[{ path: 'values.__proto__', code: 'unknown_field',
params: {} }]`; `Object.keys(valuesUsed)` has no `__proto__`; `({}).polluted` is `undefined`.
    (b) the keys `constructor` and `toString`: 2 `unknown_field` errors; `valuesUsed` has none of
    them as an own key. (c) `fieldErrors` equals `[{ path: 'values.criminal_case_details', code:
'wrong_type', params: {} }]`, no `RangeError`. (d) 1,001 keys: `fieldErrors` equals `[{ path:
'values', code: 'too_large', params: {} }]`. (e) 10,000,000 characters: 1 error `too_long`
    with `params` `{ max: 500 }`; the call ends in less than 200 ms. Also: a key of 65 characters
    and a key of 70 characters give together 1 error `{ path: 'values', code: 'unknown_field',
params: {} }`; a value with a getter (a `vi.fn()`) gives `wrong_type` and the getter has 0
    calls; a `Proxy` as `values` whose traps throw gives a result with the 8 keys and
    `fieldErrors` `[{ path: 'config', code: 'invalid_config', params: {} }]`.
  - `TC-R1-09-65 never throws on random values`: `mulberry32(20261208)`, 1,000 value objects (keys
    from S1 and random keys; values of all JSON types, Bengali text, objects to depth 50). No call
    throws. `Object.keys(result).length` is 8 for each. A second run with the same seed gives equal
    results.

  `test/vectors.test.ts`:
  - `TC-R1-09-66 the vector files are complete`: `loadVectors().length` equals the count of the
    `VECTORS` source and is more than 0; the count of `*.json` files from `readdirSync` equals the
    count of files of the glob; each vector has an `id` (all different) and a `tc` that matches
    `/^TC-R1-09-[0-9]{2}$/`; each ID of `V_TEST_CASES` has 1 vector or more; `V_TEST_CASES` equals
    the IDs with `**[V]**` in the text of the test-case file (the test reads the file);
    `loadVectors()` equals `VECTORS` (the files are not out of date). The test prints
    `vectors: N` with `console.log`.
  - `TC-R1-09-66 each vector gives its expected result in Node` (`it.each(loadVectors())`, name
    `TC-R1-09-66 $id`): `runVector(engine, vector)` equals `vector.expected` (`toEqual`), with the
    engine from `../src/index.js`.
  - `TC-R1-09-40 a result carries no display text`: for each vector with a result, `walkResult` on
    the actual result: no key is `label`, `message`, `text` or `title`; each text value matches
    `/^[A-Za-z0-9_.\-[\]]+$/` and does not match `BENGALI_DIGIT`; each number is finite; each value
    under `fee` that is a number passes `Number.isSafeInteger`; no value is a `Date`.

  `test/timezone.test.ts`:
  - `TC-R1-09-54 the age results do not depend on the time zone` (`it.each(['Asia/Kolkata',
'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC'])`): the test starts `process.execPath` with
    `test/support/run-age-vectors.mjs` and `env: { ...process.env, TZ: zone }` (`execFileSync`).
    The script replaces `Date` with a subclass whose constructor without arguments and whose `now`
    give `2024-01-01T23:30:00-08:00`, imports `../../dist/index.js`, reads the files `tc-45.json`
    to `tc-53.json` with `node:fs`, runs each vector and prints `{ zone:
Intl.DateTimeFormat().resolvedOptions().timeZone, results: [{ id, actual }] }` as JSON. The test
    checks: `zone` is the zone of the case; the count of results equals the count of the vectors
    of TC-R1-09-45 to -53 and is more than 0; each `actual` equals the `expected` of its vector.

  `test/bundle.test.ts`:
  - `TC-R1-09-63 the built package has only browser-safe imports`: start at
    `packages/rules/dist/index.js`. Follow each relative import (a loop over the `import` and
    `export ... from` specifiers of each file). Each specifier starts with `./` or is `zod` (or
    starts with `zod/`). The count of files is equal to the count of `.ts` files in `src`. No file
    text has `require(`, `process.`, `node:`, `Buffer` or `__dirname`.

- [ ] **Step 3: Run** `pnpm --filter @prb/rules test`. Expected: FAIL: TC-R1-09-66 (no vector
      file), TC-R1-09-54 (no vector), TC-R1-09-64 (d) and the long-key case (no such rule yet).
      Tests that pass at once (possibly TC-R1-09-58, -59, -60, -61, -63, -65): write them in the
      commit message. Commit the tests and the test support, without the JSON files: `git commit
-m "test(red): TC-R1-09-40, -54, -58 to -61, -63 to -66"`.
- [ ] **Step 4: Write the code and the vector files.**
  - `form.ts`: the limit of 1,000 keys, the rule for a key longer than 64 units, the getter check
    (steps 2 and 3 of "Evaluation"), if Task 4 did not add them.
  - `evaluate.ts`: the `try`/`catch` of step 16, if not there.
  - Run `pnpm --filter @prb/rules vectors:write`. Then run the tests. When a vector fails, find
    the cause first. Change the engine when the engine is wrong against this plan. Change the
    `expected` in `vector-source.ts` only when the hand-written value was wrong against the
    test-case file, and write the reason in the commit message.
- [ ] **Step 5: Run** `pnpm --filter @prb/rules test && pnpm --filter @prb/rules lint && pnpm
--filter @prb/rules typecheck && pnpm format:check`. Expected: PASS, coverage 95 % or more.
      The output has the line `vectors: N`. Record N for Task 8.
- [ ] **Step 6: Commit.** `git add packages/rules .prettierignore && git commit -m "feat(rules):
whole result, safe candidate values, shared test vectors"`

### Task 8: The same vectors in Chromium, CI line, README, roadmap

**Files:**

- Create: `packages/rules/vitest.browser.config.ts`, `packages/rules/browser/vector-suite.ts`,
  `packages/rules/browser/kolkata.browser.test.ts`,
  `packages/rules/browser/los-angeles.browser.test.ts`
- Create: `packages/repo-tests/src/rules-browser.test.ts`
- Modify: `packages/rules/package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `README.md`,
  `ROADMAP.md`

**Interfaces:**

- Consumes: `loadVectors`, `runVector`, `walkResult`, `BENGALI_DIGIT` (Task 7); the built package
  `packages/rules/dist/index.js`.
- Produces: the script `test:browser` of `@prb/rules`; the report
  `packages/rules/reports/e2e-junit.xml` (the CI summary of `packages/repo-tests/src/test-summary.ts`
  reads this file name already).

**The mechanism (TC-R1-09-63, -67, -68):**

- Vitest browser mode with the provider of `@vitest/browser-playwright`, headless Chromium.
- The time zone and the locale are Playwright **context options** (`timezoneId`, `locale`).
  `vitest.browser.config.ts` has 2 projects (`test.projects`). Each project has its own provider
  with its own context options and includes 1 test file:
  - project `chromium-kolkata`: `browser/kolkata.browser.test.ts`, `timezoneId: 'Asia/Kolkata'`,
    `locale: 'en-IN'`;
  - project `chromium-los-angeles`: `browser/los-angeles.browser.test.ts`, `timezoneId:
'America/Los_Angeles'`, `locale: 'bn-IN'`.
- Each test file checks the zone and the locale in the page first. Thus a configuration that does
  not set them fails the test. If Vitest 5.1.2 cannot give different context options to 2 projects
  of one configuration, use 2 configuration files (`vitest.browser.kolkata.config.ts`,
  `vitest.browser.los-angeles.config.ts`) and run them one after the other in `test:browser`. The
  test files stay the same.
- **The bundle (TC-R1-09-63).** No bundler is added. The browser tests import
  `../dist/index.js`, the output of `tsc -p tsconfig.build.json`. The Vite server of Vitest
  (Vite 8 with Rolldown, in the lockfile already) transforms these files and pre-bundles `zod` for
  the browser, with no Node polyfill. A Node built-in in the import graph has no module in the
  browser, so the run fails. The 3 proofs together are: the build without Node types (Task 1), the
  import graph check of `dist` (Task 7), and this run in Chromium.

Sketch of `vitest.browser.config.ts` (confirm the option names with the Vitest 5.1.2
documentation):

```ts
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// A Chromium that is already installed can be used (PLAYWRIGHT_CHROMIUM_PATH), as apps/portal.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const launchOptions = executablePath ? { executablePath } : {};

function zoneProject(name: string, file: string, timezoneId: string, locale: string) {
  return {
    optimizeDeps: { include: ['zod'] },
    test: {
      name,
      include: [file],
      browser: {
        enabled: true,
        headless: true,
        screenshotFailures: false,
        provider: playwright({ launchOptions, contextOptions: { timezoneId, locale } }),
        instances: [{ browser: 'chromium' as const }],
      },
    },
  };
}

export default defineConfig({
  test: {
    projects: [
      zoneProject('chromium-kolkata', 'browser/kolkata.browser.test.ts', 'Asia/Kolkata', 'en-IN'),
      zoneProject(
        'chromium-los-angeles',
        'browser/los-angeles.browser.test.ts',
        'America/Los_Angeles',
        'bn-IN',
      ),
    ],
  },
});
```

- [ ] **Step 1: Add the development dependencies and the script.** In
      `packages/rules/package.json`: `devDependencies` `"@vitest/browser-playwright": "5.1.2"` and
      `"playwright": "1.65.1"`; script `"test:browser": "pnpm run build && vitest run --config
vitest.browser.config.ts --reporter=default --reporter=junit
--outputFile.junit=reports/e2e-junit.xml"`. Run `pnpm install`. Expected: the lockfile gets
      `@vitest/browser-playwright@5.1.2` and its dependencies; `playwright` stays at `1.65.1`. If
      pnpm stops for an install script that is not in `allowBuilds`, stop and tell the lead agent.
      Do not change `pnpm-workspace.yaml` without the lead agent.
- [ ] **Step 2: Write the failing tests.**

  `browser/vector-suite.ts` exports `defineVectorSuite(options: { tc: string; timeZone: string;
locale: string; offsetMinutes: number; bengaliDigits: boolean }): void`. It imports the engine
  from `../dist/index.js` and the support files of Task 7. It defines these tests (`<tc>` is
  `options.tc`):
  - `<tc> the page has the time zone and the locale of the case`:
    `Intl.DateTimeFormat().resolvedOptions().timeZone` is `options.timeZone`; `new Date(2024, 0,
1).getTimezoneOffset()` is `options.offsetMinutes`; `navigator.language` is `options.locale`.
    When `options.bengaliDigits` is `true`: `new Intl.NumberFormat(navigator.language).format(15)`
    matches `BENGALI_DIGIT` (the locale formats with Bengali digits, so the next test proves
    something).
  - `<tc> each vector gives its expected result in the browser`: the test takes away the global
    `process` when the test tool defines one (`Reflect.deleteProperty(globalThis, 'process')`, and
    it puts the value back in `finally`), puts a spy on `console.error`, and runs all vectors with
    `runVector` in one loop with no `await`. Then: `typeof process` was `'undefined'` during the
    loop (the test records it in the loop); the spy has 0 calls; `loadVectors().length` is more
    than 0 and equals `VECTOR_COUNT`; each actual result equals the `expected` of its vector
    (`toEqual`; on a failure the message names the vector `id`). The test prints `vectors: N`.
  - `<tc> no result has a Bengali digit`: `JSON.stringify` of each actual result without
    `valuesUsed` does not match `BENGALI_DIGIT`.

  `VECTOR_COUNT` is a constant in `test/support/vectors.ts` with the number N of Task 7 Step 5.
  Add to `test/vectors.test.ts` the assertion `loadVectors().length === VECTOR_COUNT` (the count
  in Node and in the browser is the same number).

  `browser/kolkata.browser.test.ts`: `defineVectorSuite({ tc: 'TC-R1-09-67', timeZone:
'Asia/Kolkata', locale: 'en-IN', offsetMinutes: -330, bengaliDigits: false })`.

  `browser/los-angeles.browser.test.ts`: `defineVectorSuite({ tc: 'TC-R1-09-68', timeZone:
'America/Los_Angeles', locale: 'bn-IN', offsetMinutes: 480, bengaliDigits: true })`.

  `packages/repo-tests/src/rules-browser.test.ts`:
  - `TC-R1-09-71 the browser run of the rule engine is in the CI e2e step`: in
    `.github/workflows/ci.yml`, the step of the job `test` with the name `e2e (Playwright)` has
    the line `pnpm --filter @prb/rules test:browser`, after the line with `playwright install
--with-deps chromium`. No other step of the workflow has the text `@prb/rules`.
  - `TC-R1-09-72 the Node tests of the rule engine need no browser`: in
    `packages/rules/package.json`, the scripts `test` and `test:ci` do not contain `browser`;
    `test:browser` contains `vitest.browser.config.ts` and `reports/e2e-junit.xml`.
    `packages/rules/vitest.config.ts` has the text `'test/**/*.test.ts'` and not the text
    `browser/`. `dependencies` equals `{ zod: '^4.6.7' }`.

- [ ] **Step 3: Run** `pnpm --filter @prb/rules test:browser` (locally with
      `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`, if the environment did not set it) and `pnpm
--filter @prb/repo-tests exec vitest run src/rules-browser.test.ts`. Expected: FAIL (no
      `vitest.browser.config.ts`; no CI line). Commit: `git commit -m "test(red): TC-R1-09-67,
-68"`.
- [ ] **Step 4: Write `vitest.browser.config.ts`** (the sketch above). Run `pnpm --filter
@prb/rules test:browser`. Expected: PASS, 2 projects, 3 tests each, the line `vectors: N` 2
      times with the N of Node. If the test of the global `process` fails because the property
      cannot be removed, stop and tell the lead agent: do not weaken the assertion.
- [ ] **Step 5: Add the CI line.** In `.github/workflows/ci.yml`, in the step `e2e (Playwright)`,
      add 1 line directly after the `playwright install` line. Change nothing else in the file:

```yaml
- name: e2e (Playwright)
  run: |
    pnpm --filter portal exec playwright install --with-deps chromium
    pnpm --filter @prb/rules test:browser
    pnpm turbo run build --filter=portal --filter=console
    pnpm --filter portal --filter console test:e2e
```

Change after the gate (commit f2e47fb): the time limits of the rule engine run in a second run,
after `pnpm test:ci`. This follows the timing convention of otp, api and worker. `ci.yml` has 1
more step: `pnpm --filter @prb/rules test:timing:ci`. The repo test of TC-R1-09-71 allows this
step. No other step has a command of the rule engine.

- [ ] **Step 6: Update `README.md`.**
  - In the table "Layout", after the row `packages/notify`, add the row (keep the column widths):
    ``| `packages/rules`      | `@prb/rules`: the rule engine of a drive configuration (browser and server).                          |``
  - In the table "Commands", add: `pnpm --filter @prb/rules test:browser` with the use "The rule
    engine vectors in headless Chromium (2 time zones)."
  - Add a section `## Rule engine` before `## Database operations (runbook)`, in Simplified
    Technical English, with: the 2 functions and what each returns; the list of parts (field
    types, condition parts, named formats, age band table, fee rows, cross-field rules, document
    required if); the rule "a result has codes and values only, no display text"; the limits; how
    to add a vector (`vector-source.ts`, then `pnpm --filter @prb/rules vectors:write`); how to
    run the browser test (`pnpm --filter portal exec playwright install chromium` one time, then
    `pnpm --filter @prb/rules test:browser`; `PLAYWRIGHT_CHROMIUM_PATH` for an installed
    Chromium); the open points Q1, Q2, Q4 and Q5.
- [ ] **Step 7: Run all checks.** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`
      and `pnpm --filter @prb/rules test:browser`. Expected: PASS.
      `packages/repo-tests/src/ci-workflow.test.ts` passes without a change (the job names, the
      pinned actions, the order of `pnpm test:ci` and the timing lines are the same).
- [ ] **Step 8: Roadmap.** In `ROADMAP.md`, change only the state cell of the R1-09 row from
      `` `todo`     `` to `` `review`   `` (the same width of 10 characters). The lead agent sets
      `done` after the merge.
- [ ] **Step 9: Commit.** `git add -A packages/rules packages/repo-tests .github README.md
ROADMAP.md pnpm-lock.yaml && git commit -m "feat(rules): the same vectors in headless Chromium,
CI line, README"`

---

## Not in this item

- The other parts of a drive configuration in §8.1: the drive data, the file type and size of a
  document, the photo and signature rules, the preview checklist, the declarations, the seat matrix
  and the stage pipeline. Storage, versions, publish, test candidates and the 2024 drives are
  R1-10. The seat matrix is R1-11.
- The duplicate check of names (R1-08) and the display of Bengali text and digits (the UI items).
- The audit and permission tests (see "Global Constraints").

## Plan changes to the test cases

The planner can write only this file. The lead agent must change the test-case file for these
points (its "Notes for the planner" permit a change of a name or a value by the planner):

| No. | Test case / note        | Change                                                                                                                                                                                                                 |
| --- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | TC-R1-09-63             | No esbuild (it is not in the lockfile; the owner constraint is "no new bundler"). The proof is: build without Node types, import graph check of `dist`, and the Chromium run through Vite 8 (Task 8, "The mechanism"). |
| P2  | TC-R1-09-67, -68        | "The bundle" is `packages/rules/dist/index.js`, served by the Vite server of Vitest browser mode. The "no `process` global" check removes a `process` that the test tool defines, for the time of the vector run.      |
| P3  | Vector format           | `expected` is `{ parse, result? }`. A file holds an array of vectors. The files come from `vector-source.ts` (hand-written expected data).                                                                             |
| P4  | Value codes             | New code `invalid_config` (a configuration that is not valid given to `evaluateApplication`). New fee code `invalid_config`.                                                                                           |
| P5  | Fixture S1              | `mobile` has `maxLength` 20. S1 has 5 sections. Each document has a `label`.                                                                                                                                           |
| P6  | Notes (age, fee)        | `age` can be absent. `when` (band, fee row, rule), `showIf` and `requiredIf` can be absent (true).                                                                                                                     |
| P7  | TC-R1-09-08             | The path of `duplicate_id` is `<second entry>.id` (option: `.code`).                                                                                                                                                   |
| P8  | TC-R1-09-12             | `referenceDate` must have a year from 1900 to 2200 (the arithmetic then stays in the years 1 to 9999).                                                                                                                 |
| P9  | Notes (formats, limits) | A text with more than `8 * maxLength` UTF-16 units is `too_long` without normalisation (TC-R1-09-36, -64 (e)).                                                                                                         |
| P10 | TC-R1-09-64             | An unknown key longer than 64 units is not put into a `path`: 1 error at `values`.                                                                                                                                     |
| P11 | Notes (conditions)      | `is_set` is never unknown. `eq` and `ne` are not allowed on a `text` field. An eligibility `check` cannot be `is_set`.                                                                                                 |
| P12 | TC-R1-09-44 (b)         | `value` of the age rule is the usable birth date also when no band can be chosen (`'2000-06-15'`).                                                                                                                     |

## Open points

- **Q1, Q2, Q4, Q5** of the test-case file are open (29 February rule, no band, service start,
  a rule that does not apply). The plan uses the proposals. The lead agent lists them in the pull
  request.
- **O1. Joining characters in a Bengali name. Decided by the lead agent:** `name_bn` permits
  U+200C and U+200D inside a word (TC-R1-09-69, Task 4).
- **O2. Control characters in a text. Decided by the lead agent:** each `text` value refuses
  U+0000 to U+001F and U+007F with `format` (TC-R1-09-69, Task 4).
- **O3. Vitest browser mode.** The planner could not read the Vitest 5.1.2 documentation. The
  option names of Task 8 and the removal of a `process` global of the test page are not confirmed.
  Task 8 names the fallback (2 configuration files) and the stop conditions.
- **O4. `typecheck` and `lint` of `@prb/rules` need its build** (the browser tests import `dist`).
  `turbo.json` of the package sets this. A direct `pnpm --filter @prb/rules typecheck` on a new
  clone needs `pnpm --filter @prb/rules build` first.

## Design conflicts

None. No decision of the design is changed. No test case is without a task.
