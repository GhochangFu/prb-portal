# R1-90 The drive check refuses a `pdf` block that cannot fit page 2: test cases

Roadmap item: R1-90 (owner answer OQ-10 of pull request #119, 2026-12-21). Depends on R1-88
(`done`). Related: R1-94 (the line of the field `ews` does not print).

Sources of this file:

- the roadmap row R1-90 and the owner answer OQ-10 (b) of #119: the drive file check refuses a
  `pdf` block whose longest possible values cannot fit page 2, with the code
  `legacy_layout_overflow`, before publish;
- the R1-88 plan, decision P11 (the height of page 2 in 0.1 em, `LINES_ROW`,
  `PAGE_2_LINES_LIMITS`) and its build notes (the measures with Chromium);
- the code of `packages/documents/src/legacy/model.ts` (`linesHeightOf`, `linesFitOf`) and of
  `packages/drives/src/pdf.ts`, `loader.ts`;
- the limits of the candidate values: the name (100 code points, `@prb/accounts`
  `normalizeName`), the board of an examination (200 code points, `@prb/profile` `LIMITS.board`),
  the declaration texts (`packages/ui/i18n/en.json`, `declarationOf` of `@prb/application`).

The lead agent wrote this file before the plan. This file is written in ASD-STE100 Simplified
Technical English. All test data is invented.

## Rule under test

The worst page 2 of a block is the page 2 of a candidate with the longest possible values: a name
of 100 code points, a board of 200 code points in each examination row of the block, the longest
text of each line (below) and the longest text of each declaration item. The drive check computes
its height with the formula P11 of R1-88 at the class `f2`. A height above
`PAGE_2_LINES_LIMITS.max` gives 1 error `{ path: 'pdf', code: 'legacy_layout_overflow' }`. Then
each candidate of a drive that loads gets a PDF (the model never throws `legacy_layout_overflow`
for this reason).

The longest text of a line: `yes_no` 3 (`Yes`); `pick_list` the longest English option label;
`number` the longer of `min` and `max` written with `decimals`; `date` 10 (`dd/mm/yyyy`); `text`
its `maxLength`. A line with the rule `not_applicable` can also print `Not Applicable` (14). The
line of the field `ews` does not print (R1-94) and does not count.

## Test cases

| ID          | Source                   | Level | Given                                                                                                                                                           | When                                             | Then                                                                                                                                                                                         |
| ----------- | ------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-90-01 | R1-88 P11 (1 measure)     | unit  | The packages `@prb/drives` and `@prb/documents`.                                                                                                                | Read `LINES_ROW` and `PAGE_2_LINES_LIMITS`.      | `@prb/documents` gives the same objects as `@prb/drives` (1 source). The values are 52, 58, 71 and 640, 720, 850.                                                                             |
| TC-R1-90-02 | R1-88 P11                | unit  | Counts of code points for boards, lines, declaration items and a name.                                                                                         | Call `page2HeightOf` at `f0`, `f1`, `f2`.        | The height is the formula P11 (the test copies the formula with the literals 13, 5, 2, 3).                                                                                                    |
| TC-R1-90-03 | Rule (longest text)      | unit  | 1 form field of each type, each with and without the rule `not_applicable`; a `number` field with `min` -12.5, `max` 250, `decimals` 2.                          | Call `longestLineValue`.                         | `yes_no` 3; `pick_list` the longest label (code points, Bengali-free English); `number` 7 (`-12.50`, `250.00` gives 6 and 6; test with the longer); `date` 10; `text` `maxLength`; with `not_applicable` at least 14. |
| TC-R1-90-04 | OQ-10 (b)                | unit  | The EFR test drive `DRV_EFR` and the R1-88 longest lists (25 lines with 1 examination, 18 with 2, 11 with 3, 4 with 4; `yes_no` lines, labels of 50).           | Load each file.                                  | Each file loads (no `legacy_layout_overflow`).                                                                                                                                               |
| TC-R1-90-05 | OQ-10 (b)                | unit  | `DRV_EFR` with 12 more lines of `text` fields with `maxLength` 200.                                                                                             | Load the file.                                   | The result has exactly the error `{ path: 'pdf', code: 'legacy_layout_overflow', params: {} }`. No facts.                                                                                     |
| TC-R1-90-06 | Boundary                 | unit  | A block built so that its worst height is `PAGE_2_LINES_LIMITS.max`, and the same block with 1 more row.                                                       | Load each file.                                  | The first loads. The second has the error `legacy_layout_overflow`.                                                                                                                          |
| TC-R1-90-07 | Rule (declaration)       | unit  | The same block of 4 examinations and 4 lines on a form with the field `paper_language` (set `si2024_v2`) and on a form without it (set `constable2024_v2`); a drive with its own declaration items of 600 code points each. | Load each file.                                  | The constable form loads. The `si2024_v2` form and the own long items give `legacy_layout_overflow`.                                                                                          |
| TC-R1-90-08 | Rule (ews, R1-94)        | unit  | A block that is at the limit, plus 1 line of the field `ews`.                                                                                                   | Load the file.                                   | The file loads: the line `ews` does not count.                                                                                                                                               |
| TC-R1-90-09 | 1 error for 1 fault      | unit  | A block with a line for an unknown field and too many long lines.                                                                                              | Load the file.                                   | The result has the error `unknown_field` and no `legacy_layout_overflow` (the check runs only on a block with no other error).                                                               |
| TC-R1-90-10 | Design §16; legacy §5.10 | unit  | The file of TC-R1-90-05 with a label that has `WB-SECRET-LABEL`.                                                                                                | Load the file; `JSON.stringify` the errors.      | No error has a label text or a field ID.                                                                                                                                                     |
| TC-R1-90-11 | Guard (declaration texts) | unit | The portal texts of the 4 default declaration sets and `declarationOf`.                                                                                       | Compare with `DEFAULT_DECLARATION_POINTS` and `defaultDeclarationSetOf`. | For each set, each item count is the longest text of the item (for the choice item, the longest of `yes`, `no`, `none`). For each form (with or without `paper_language`, `criminal_case`), the set is the set of `declarationOf`. |
| TC-R1-90-12 | Guard (candidate limits) | unit  | `normalizeName` of `@prb/accounts` and `LIMITS.board` of `@prb/profile`.                                                                                        | Compare with `LEGACY_WORST`.                     | A name of `LEGACY_WORST.name` code points is valid and 1 more is not. `LIMITS.board` is `LEGACY_WORST.board`.                                                                                 |
| TC-R1-90-13 | Rule (no PDF failure)    | unit  | The R1-88 candidates `EMAX` and `EMAXB` on the longest lists of TC-R1-90-04.                                                                                     | Make the lines model; compute the worst height of the drive file. | The model height at `f2` is not more than the worst height, and the model does not throw.                                                                       |
