# R1-141 Points of the owner from the test server Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-141-profile-points.test-cases.md](R1-141-profile-points.test-cases.md).

**Goal:** Repair the points that the owner found on the test server on 2026-12-28, before the
demonstration to the Board.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **The profile does not ask the community** (owner decision). A drive that needs it asks it in its own form, for example `efr_community`. The form, the read view and the preview lose the row. A preview of an older snapshot with a value keeps its row.                                                             |
| P2  | **A save sends `community: null`.** A stored value is cleared, because the candidate cannot see it, and a hidden `rajbansi` would refuse a change of the category (`community_category`). The database column, the API contract and the server rule stay. No migration.                                               |
| P3  | **PDF:** `application_pdf_legacy` version `6` is version `5` without "Your Community". It is for the drives with a `pdf` block, and their own lines print the community of the application. A drive without the block keeps version `4`. A stored PDF does not change.                                                |
| P4  | **Marks or grade:** 1 of the 2 is needed, so neither has "(optional)". The text "Enter the percentage of marks or the grade" is at the start of each qualification and describes the 2 boxes. The rule does not change.                                                                                               |
| P5  | **The hint of a read-only value is after the value**, so the boxes of a row start at the same height (name and date of birth, state and district, category).                                                                                                                                                          |
| P6  | **Width of a field:** a label of more than 40 characters or a help text of more than 65 gives 2 columns; more than 95 or 130 gives the full row. Radios that show more fields take the full row, so the years, months and days are together. A date with a long label takes the full row. The rule reads no field ID. |

## Tasks

- [x] **Task 1 (red):** the tests of the test cases file.
- [x] **Task 2 (green):** `packages/ui` (`ReadOnlyField`, `TextField`, `fieldSpan`),
      `packages/documents` (version 6), `apps/portal` (profile, preview, `span.ts`).
- [x] **Task 3:** the documents and the pull request.
