# R1-84, R1-85 and R1-86 Edit Window Follow-up: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "My applications" shows the edit link only while an edit is left (R1-84), from the edit
window of the application's own drive version (R1-86); the candidate uploads a document in the edit
window when an edit makes it necessary (R1-85). 1 central and 1 drive migration, no new setting.

There is no lead brief. The Board has not given the edit window of EFR: this item puts no value for
EFR in any file. See "Owner questions".

## Decisions

- **D1 Numbers.** R1-108 part 2 has central `0038`. This item has central `0039_summary_edit_count`
  and drive `0039_summary_edit_count`. The runner refuses a file that is lower than the last applied
  file, so R1-108 part 2 must merge (and deploy) first.
- **D2 Summary.** `candidate_summary` gets `edit_count` and `config_version`, both can be null (a draft,
  or not known yet). The payload of an application gets the 2 keys; the payload of a draft keeps its 9
  keys. The parser and the database check take both forms: both new keys, or none.
- **D3 Old rows.** The drive migration writes 1 outbox row for each application (the same version, the
  2 new keys). The copy job then fills the summary: an equal version with other values is a repair
  (R1-04). No manual rebuild is necessary. An old payload of the same version never clears a value.
  The file locks `application` first, so a change that comes during the migration waits and gets the 2
  new keys too (TC-R1-84-14).
- **D4 Not known.** With no count or no version in the summary there is no edit link. This is the time
  between the migration and the first copy run only.
- **D5 Own version.** The list reads the configuration of the version of the row for the edit window.
  The names and the application window stay those of the published version. An own version that is not
  readable gives no edit link and the present log line. A published version that is not readable also
  gives no edit link, because the edit page answers `404` in that state.
- **D6 Dashboard.** Its check of the edits that are left (R1-97 D-11) stays: the summary can be some
  seconds old after an edit.
- **D7 Upload routes.** `POST …/application/edit/files` (the version, the changes, the slot, the file
  facts) and `POST …/application/edit/files/:uploadId/confirm` (the version). The API runs the plan of
  the edit (`planEdit`) on the changes: only a document that the change makes necessary gets a link. A
  file of the submitted application (the photo, the signature, a document that is necessary now) can
  never be replaced.
- **D8 Same guards.** The checks of the edit (state, window, count, version) and those of R1-15 (type,
  size, checksum, links per hour, time limit) apply. The confirm locks the application row, as the save
  does. The file rows and the audit events are those of R1-15, with the edit number.
- **D9 No OTP for the upload.** A file alone changes nothing in the application. The save still needs
  the 2 OTPs.
- **D10 Page.** The form rules of the page get the documents of the view, so the page shows the upload
  row when the change needs the document, and hides it when the change goes back. "Send OTP" and "Save
  changes" stop while a file is missing. There is no "Download" before the save. "Save changes" also
  stops while an upload runs, and no file can be chosen during a save: a document that was saved can
  not be replaced later. After a failed upload of a new file, the row shows the error and the file
  before it stays valid, as in the upload step.
- **D11 View.** `EditView.uploads`: the checked document files that the submitted application does not
  need (slot, type, size, time). No key and no link.

## Tasks

Each task: the failing tests (`test(red)`), the code, commit and push.

- [x] **Task 1:** TC-R1-84-01 to -04. The 2 migrations.
- [x] **Task 2:** TC-R1-84-05 to -10. `packages/summary`.
- [x] **Task 3:** TC-R1-84-11, -12, TC-R1-86-01 to -03. `apps/api/src/applications`.
- [x] **Task 4:** TC-R1-85-01 to -20. `apps/api/src/application`.
- [x] **Task 5:** TC-R1-85-21 to -24. `packages/application`, `apps/portal`, `packages/ui/i18n`.
- [x] **Task 6:** TC-R1-84-13, TC-R1-85-25, the pictures, the README, the roadmap rows.
- [x] **Task 7:** the item gate, then the draft pull request.

## Owner questions

The recommendation is first. A text "not decided" means that this item does nothing for it.

**For EFR (the Board must answer; not decided):**

- **E1 Does EFR have an edit window?** (a) Yes, after the last date of the application. (b) No.
  Recommendation: (a), because legacy drives had one and a wrong answer then needs no helpdesk call.
- **E2 From which date and time to which date and time (IST)?** (a) The Board gives 2 dates. (b) A fixed
  number of days after the last date. Recommendation: (a), printed in the advertisement.
- **E3 How many edits?** (a) 1. (b) 2 or more (the system permits 10 at most). Recommendation: (a), as
  in the drive files of 2023 and 2024.
- **E4 Which answers can the candidate change?** (a) A short list that the Board writes. (b) All
  answers. Recommendation: (a); never the name, the date of birth or the post.
- **E5 Which category changes are permitted?** (a) A list of pairs "from, to". (b) None.
  Recommendation: (a), with each pair written by the Board; a pair that is not in the list is refused.
- **E6 Which documents does each category or answer need, and what is the type and size?** (a) A list
  from the Board. (b) No document in the edit window: then the page refuses such a change.
  Recommendation: (a).

**For the function:**

- **F1 A document is necessary before and after the change, but its content must change** (example: SC to
  ST, both need "Caste certificate"). (a) The Board gives 2 documents with 2 IDs in the drive file (SC
  certificate, ST certificate); then the upload works with no more code. (b) The candidate can replace
  the certificate in the edit window (a new item). Recommendation: (a). Now the old file stays.
- **F2 A file that was uploaded, but the candidate did not save the edit.** (a) Keep it, as for a draft;
  the retention rules of R1-15 apply. (b) Remove it after the window. Recommendation: (a).
- **F3 The upload has no OTP; the save has 2.** (a) Keep it so. (b) Ask the OTPs before the upload.
  Recommendation: (a), because a file alone changes nothing.
- **F4 The Bengali texts of the upload are drafts.** (a) The Board reads them with the other texts. (b)
  Accept them now. Recommendation: (a).
- **F5 Merge order.** No answer is necessary now: R1-108 part 2 (central `0038`, #154) is in `main`
  since 2026-12-25, and this branch has that `main`.

## Item gate

- **Run 1** (4 reviewers, no reviewer failed): not passed. 9 findings, 8 confirmed, 2 important. All 8
  are repaired. Important: the test of TC-R1-86-03 could not fail (the drive had no edit fields); the
  test of TC-R1-85-07 did not reach the category pair. Smaller: an edit link that gives `404` when the
  published version is not readable (TC-R1-86-04, new); parts of TC-R1-84-06 and TC-R1-85-05, -08 and
  -09 that no test did; an old comment.
- **Run 2** (4 reviewers, no reviewer failed): not passed. 4 findings, 3 confirmed, 1 important. All 3
  are repaired. Important: an application that changed while the drive migration ran lost its edit
  count in the summary (the lock of D3, TC-R1-84-14, new). Smaller: 2 confirms of a bad file at the
  same time had no test (TC-R1-85-10); TC-R1-86-03 did not examine the code and the fields of the log
  line. Dismissed: the order of the e2e tests and the code (Task 6 has no product code).
- **Run 3** (4 reviewers, no reviewer failed): not passed. 2 findings, 2 confirmed, 1 important. Both
  are repaired. Important: "Save changes" during the upload of a new file saved the old file, and no
  file can be replaced after the save (D10, TC-R1-85-26, new; also a new file during a save). Smaller:
  the error summary took the focus after the upload of 1 of 2 missing files (TC-R1-85-27, new).
- **Run 4** (4 reviewers, no reviewer failed): **passed**. 3 findings, 3 confirmed, 0 important. All 3
  are repaired, in tests only: the 2 confirms of TC-R1-85-10 now meet at the lock of the application
  row; TC-R1-85-17 also has a save that waits for a confirm; TC-R1-85-14 also sends `PATCH`.
- **After run 4:** the merge of `main` (#153, #154). The conflicts were in lists of migrations, totals
  of tests, the README (this deployment is entry 29 now) and the helper of the i18n tests. No gate ran
  after the merge. The tests of these packages pass, and the CI runs all tests.
