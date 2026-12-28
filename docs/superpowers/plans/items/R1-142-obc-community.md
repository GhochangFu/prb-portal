# R1-142 The OBC community and the community beside the category Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-142-obc-community.test-cases.md](R1-142-obc-community.test-cases.md).

**Goal:** A candidate of the category OBC gives 1 of the 66 OBC communities in the profile. The
application form, the preview and the PDF show the category and the community side by side.

**Source:** the messages of the owner of 2026-12-28, and the list of the 66 communities of the legacy
master (`MST_SubCategory_NEW`, category `O`).

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **The profile asks "OBC community" only for the category OBC.** The list is required. A profile with another category cannot have a value. The hint says what to do when the community is not in the list.                                                                                                                |
| P2  | **The list is in the code** (`packages/profile/src/rules/obc-communities.ts`): 66 codes and names. The names are the legacy names with repaired spaces and 1 repaired spelling (`Kaibartta`). They are the same in English and Bengali. The Board confirms the list.                                                      |
| P3  | **Column** `candidate_profile.obc_community` (central migration `0041`), with a check: only with the category OBC. An old OBC profile has `null`: the section is pending. The candidate can fill a draft, but cannot submit before the value is given.                                                                    |
| P4  | **An address in another state** makes the category UR (R1-93) and clears the OBC community.                                                                                                                                                                                                                               |
| P5  | **A submitted application does not change.** When the candidate selects another category in the profile, and has submitted applications, the form shows a warning with their names and numbers. A list that does not load gives the text only.                                                                            |
| P6  | **The application shows `OBC (Kurmi)`** in the category line: the form, the preview, the stored answers and the PDF. The value comes from the profile (a draft) or from the snapshot of the submit. The brackets show only when the category of the application is OBC, because the edit window can change that category. |
| P7  | **The community of a drive is beside the category.** It is the first pick-list of the form with `limitBy: "category"` (no field ID in the code). In the form, the pair starts "For this advertisement". In the read views, the pair starts its section. A drive with no such field does not change.                       |
| P8  | **PDF:** `application_pdf_legacy` version `7` is version `6` with the row "Category, Community". The own line of the community in the `pdf` block of the drive does not print a second time. A drive without the block keeps version `4`.                                                                                 |
| P9  | **`hintBelow`** of `SelectField` and `ChoiceGroup` puts the hint under the control, so the boxes of a row are level.                                                                                                                                                                                                      |

## Tasks

- [x] **Task 1 (red):** the tests of the test cases file.
- [x] **Task 2 (green):** `packages/profile`, `packages/db` (0041), `packages/application`,
      `packages/documents` (version 7), `packages/ui`, `apps/api`, `apps/portal`.
- [x] **Task 3:** the documents and the pull request.
