# R1-121 and R1-95 Small Points of the Candidate Portal: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the 5 points of the lead brief, in 1 small pull request. No migration, no new setting.

## Decisions

- **D1 Edit dates.** `DraftView.editWindow` is already in the answer and is null after the submit. The
  API now gives the count of the edits that are left to `buildDraftView`; with 1 or more, the view of
  a submitted application has the window of its own drive version. `maxEdits` is then the count that is
  left. A held or cancelled application has 0. The PDF job gives no count, so its view does not change.
- **D2 Text.** 2 new keys, `submitted.edit.one` and `submitted.edit.many`: the words of the preview
  page without "After you submit". The names of the fields use `preview.lockEdit.fields`. 1 component
  writes the text on the 2 pages.
- **D3 Closed drive.** The link uses the present text `applications.empty.action` and the route of the
  advertisements, in the notice.
- **D4 Choice lists.** `fieldSpan` of `@prb/ui`: a list of 5 or more radios gives 3 in place of 2. The
  answer Q4 is about the choices that show on the page ("the last of the 5 choices is alone on line
  2"). A select shows 1 line, so it keeps 1 column (revamp design §6.4). Owner question.
- **D5 Profile.** The count stays in the page head, as in the approved sample. The summary strip keeps
  the progress bar and "You can apply".
- **D6 EWS.** `categoryLabelOf` gives the text of the application form (R1-93) for the profile category
  EWS, also for a drive with its own option E (as R1-94 D2). Only the shown text changes.

## Tasks

Each task: the failing tests (`test(red)`), the code, commit and push.

- [ ] **Task 1 (R1-95):** TC-R1-95-01, -02. `packages/eligibility/src/mapping.ts`.
- [ ] **Task 2 (point 1, server):** TC-R1-121-01 to -03. `packages/application/src/view.ts`,
      `view-types.ts`, `apps/api/src/application/application-draft.service.ts`.
- [ ] **Task 3 (point 1, page):** TC-R1-121-04, -10. `apps/portal/components/apply/preview/`,
      `packages/ui/i18n`.
- [ ] **Task 4 (points 2 and 4):** TC-R1-121-05, -09. `StartPanel.tsx`, `ProfileSummary.tsx`.
- [ ] **Task 5 (point 3):** TC-R1-121-06 to -08. `packages/ui/src/layout/fieldSpan.ts`.
- [ ] **Task 6:** TC-R1-121-11, -14, the pictures, the design table §6.4, the README, the roadmap rows.
- [ ] **Task 7:** the item gate, then the draft pull request.

## Item gate

The first gate run (2026-12-24) gave `passed: false`: 2 confirmed findings (1 important, 1 nit).

- **Important, accepted by the owner: the TDD order of the browser tests.** TC-R1-121-08 and TC-R1-121-11 came in
  `5cdecfd`, after the code, with no `test(red)` commit. This is a deviation from delivery.md §2. The
  history cannot change without a rewrite, so a mutation check replaces the red step, as for R1-01. On
  the product code of `main`, TC-R1-121-08 fails for KP SI 2023 v1 and WBP Constable 2024 v1 and v2
  (the 3 files with a list of 5 choices) and passes for the other 4 files, and TC-R1-121-11 fails (no
  edit dates). With only the link of point 2 removed, TC-R1-121-11 fails (no link). On the code of
  R1-121 all 10 tests pass. **The owner accepted this
  deviation on 2026-12-24**, with the mutation check in place of the red step. It is not an open finding.
- **Nit, repaired:** TC-R1-121-11 now presses Tab 1 time, so the link must be the first Tab stop.
