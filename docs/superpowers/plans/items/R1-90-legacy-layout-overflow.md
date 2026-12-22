# R1-90 The Drive Check Refuses a `pdf` Block That Cannot Fit Page 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The drive file check (`loadDriveConfig`, used at the upload and at the publish of a drive
version) refuses a `pdf` block whose longest possible values cannot fit page 2 of the legacy
layout. The error is `{ path: 'pdf', code: 'legacy_layout_overflow' }`. Source: owner answer
OQ-10 (b) of #119. Before this item, the operator learned it only when a candidate got no PDF.

**Architecture:**

- **One measure.** The page 2 measure of R1-88 P11 (`LINES_ROW`, `PAGE_2_LINES_LIMITS`, the height
  formula) moves from `@prb/documents` to a new file `packages/drives/src/legacy-layout.ts`.
  `@prb/documents` imports it and exports the 2 constants again with no change. `@prb/drives`
  cannot import `@prb/documents` (the dependency goes the other way).
- **The worst page 2.** `legacyPage2WorstHeight(rules, facts)` counts the code points of the
  longest values and gives the height at `f2`. `checkLegacyLayout` adds the error when the height
  is more than `PAGE_2_LINES_LIMITS.max`. The loader calls it after `checkPdfFields`, only when the
  load has no other error (1 error for 1 fault).

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Worst candidate values.** Name 100 code points (`@prb/accounts`), board 200 code points in each examination row of the block (`@prb/profile` `LIMITS.board`). The constants are `LEGACY_WORST` in `@prb/drives`; guard tests (TC-R1-90-12) fail when a source limit changes.                                                                                                                                                                                                                                                                                                                  |
| P2  | **Longest text of a line.** `yes_no` 3, `pick_list` the longest English option label, `number` the longer of `min` and `max` with `decimals`, `date` 10, `text` `maxLength`. The rule `not_applicable` adds the choice of `Not Applicable` (14), for each field (safe: a field can be hidden by its section too). The field `ews` does not print (R1-94) and does not count. The label is the English label (the PDF is English only, R1-76 L10).                                                                                                                                               |
| P3  | **Declaration.** Own items of the drive file: their English texts. Else the default set that `declarationOf` (`@prb/application`) chooses: `si2024` with the field `paper_language`, else `constable2024`; `_v2` with the field `criminal_case`. `DEFAULT_DECLARATION_POINTS` in `@prb/drives` has the longest text of each item (the choice item: the longest of `yes`, `no`, `none`). A guard test in `@prb/documents` (TC-R1-90-11) computes them from the portal texts and from `declarationOf`. The item number is the roman number of the model (`(i)`, `(ii)`, ...), from the same list. |
| P4  | **Class.** The check uses `f2` only: the model throws only when `f2` does not fit, and a wider row never gives more height.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P5  | **Error form.** `{ path: 'pdf', code: 'legacy_layout_overflow', params: {} }`: no label, no field ID, no value. The operator shortens labels, sets a smaller `maxLength`, or removes a line or an examination row.                                                                                                                                                                                                                                                                                                                                                                              |
| P6  | **Result.** When a drive file loads, each candidate on it gets a page 2 that fits (TC-R1-90-13). The model keeps its own `legacy_layout_overflow` as a last guard (a default declaration text can change in a later release).                                                                                                                                                                                                                                                                                                                                                                   |
| P7  | **Only at upload and at publish (owner answer Q4 (b) of #122).** The loader option `layoutCheck: true` runs the check. The upload (`drive-config record`: `prepareRecord` and the record step) and the publish steps (prepare, approve, the new version of `planPublish`) set it. Each other load does not: the read of a stored version (`readConfigVersion`, the PDF job, the publish pages, the published version in `planPublish`) always loads a version that is already stored. The publish refuses a stored version that does not fit with the code `legacy_layout_overflow` (API 422).  |

## Tasks

### Task 1: one measure in `@prb/drives`

**Files:** `packages/drives/src/legacy-layout.ts` (new), `packages/drives/src/index.ts`,
`packages/documents/src/legacy/model.ts`.

- [ ] Red: TC-R1-90-01, -02, -03. Commit `test(red): ...`.
- [ ] Green: move the constants and the height formula; `longestLineValue`; the model uses
      `page2HeightOf`. All R1-88 tests stay green with no change.

### Task 2: the check in the loader

**Files:** `packages/drives/src/legacy-layout.ts`, `packages/drives/src/loader.ts`,
`packages/drives/test/legacy-layout.unit.test.ts` (new).

- [ ] Red: TC-R1-90-04 to -10.
- [ ] Green: `checkLegacyLayout` and its call in the loader.

### Task 3: guard tests

**Files:** `packages/documents/test/legacy-layout-guard.unit.test.ts` (new),
`packages/repo-tests` (board limit).

- [ ] TC-R1-90-11, -12, -13.

### Task 4: docs

- [ ] `ROADMAP.md`: R1-90 state `review` with the plan link and the pull request.
- [ ] README: the drive check gives `legacy_layout_overflow`; what the operator does.
