# R1-94 The Legacy Application PDF Shows `Category: EWS` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The legacy application PDF (`application_pdf_legacy`) shows `Category : EWS` for an EWS
candidate and has no EWS line for any candidate. Source: owner answer Q2 of pull request #121
(2026-12-22). The screens do the same in R1-93 (#121).

**Architecture:** Only `packages/documents` changes. No file of the R1-93 area changes
(`packages/profile`, the profile and application pages of `apps/portal`,
`packages/eligibility/src/mapping.ts`, `packages/application/src/profile-values.ts`).

## How the PDF gets the category today

1. At the submit, the application keeps the drive values that the profile gives
   (`profile-values.ts`, `driveValuesOf` of `@prb/eligibility`). `CATEGORY_CODES.EWS` is
   `[['E'], ['G']]`: a drive with an option `E` gets `E`; another drive gets `G`, and the yes/no
   field `ews` gets `true` (for each other category `false`).
2. The legacy model reads the stored value of the field `category` and prints the English label
   of its option (`read.option`). So an EWS candidate on a drive without `E` prints `General`, and
   the separate block `EWS : Yes` prints `ews_text` (`ewsTextOf`).
3. The security marks (watermark, barcodes, checksum) use the drive code of the category.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **The rule.** `category_text` is `EWS` when the stored category is `E`, or when it is `G` and the stored `ews` is `true`. Else it is the English option label (no change). The rule reads the stored values of the application, not the profile: the values are the record of the submit (and of an edit), and a value can leave `fromProfile` after an edit (R1-22). For each normal application the result is the same as the screen rule of R1-93 (`profileDisplayOf`: profile EWS with the category from the profile).                                                                          |
| D2  | **Own option E (for example `wbp_si_2024`).** The PDF prints the portal text `EWS`, not the label of option `E`, the same as the screens (owner choice).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D3  | **No EWS line for each candidate.** The category line carries EWS. A new template version 4 (model `legacy`) is version 2 without the block ` <span class="gap">EWS : <b>{{ews_text}}</b></span>`. Versions 1, 2 and 3 do not change (design §12.2 rule 4: a released version keeps its bytes). `findTemplate` gives the highest version, so each new PDF of a drive with no `pdf` block gets version 4. The model keeps the key `ews_text`, because versions 1 and 2 stay in the library.                                                                                                          |
| D4  | **A `pdf` block that lists the field `ews` (EFR v3).** The lines model leaves out the line of the field `ews` for each candidate. The drive file still loads, so the operator can publish EFR v3 and remove the line in EFR v4. Alternative for the owner: the drive check refuses the field `ews` as a line (owner question). Item gate: the model change alters the output of the released version 3, so a new version 5 (the texts of version 3, model `legacy_lines`) records it (design §12.2 rules 4 to 6). `findTemplate` with `lines` gives version 5; version 3 stays for its stored PDFs. |
| D5  | **Security marks.** The watermark, the barcodes and the checksum keep the drive code (`G` or `E`). They are not text for a reader, and the verification of an old PDF must not change.                                                                                                                                                                                                                                                                                                                                                                                                              |
| D6  | **Bengali.** The legacy form is in English only (R1-76 lead decision L10). The `bn` text of version 4 is the same HTML with the Bengali font first. So the `bn` PDF also shows `Category : EWS`.                                                                                                                                                                                                                                                                                                                                                                                                    |

## Tasks

### Task 1: the category text and the `ews` line (model)

**Files:** `packages/documents/src/legacy/model.ts`, `packages/documents/src/legacy/lines.ts`,
`packages/documents/test/category-ews.unit.test.ts` (new).

- [ ] Red: TC-R1-94-01, -02, -03, -04, -08, -09. Commit `test(red): ...`.
- [ ] Green: `categoryTextOf(read)` in `model.ts` (rule D1) for both models. `pdfLinesOf` skips the
      field `ews` (D4). Commit `feat(R1-94): ...`.

### Task 2: template version 4

**Files:** `packages/documents/src/library/application-pdf-legacy.ts`,
`packages/documents/src/library/index.ts`, tests that pin the version of a new legacy PDF.

- [ ] Red: TC-R1-94-05, -06, -07, -10. Commit with Task 1 red.
- [ ] Green: `LEGACY_APPLICATION_PDF_V4` and its place in `LIBRARY`.

### Task 3: docs

- [ ] `ROADMAP.md`: the row R1-94 after R1-90 (state `review`, plan link, pull request).
- [ ] README: the section of the legacy PDF says `Category : EWS` and version 4.
