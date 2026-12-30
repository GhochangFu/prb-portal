# R1-153 Board points C Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-153-board-points-c.test-cases.md](R1-153-board-points-c.test-cases.md).

**Goal:** the details of each certificate, a preview of each document, a draft PDF that the candidate
checks before the final submit, and some approved texts.

**Architecture:** `packages/rules` gets 3 optional keys and the day as an input. The browser makes each
preview from the file of the store. The worker makes the draft PDF with the builder of the final PDF.
A new table in each drive database has the state of the draft PDFs. No file under `drives/` changes.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Details are normal form fields.** A document can have `details`: a list of the IDs of text and date fields. All detail fields are in 1 section of the form, and this section has no other field. So `showIf`, the rules, the save, the audit, the snapshot and the edit work as today. The pages show the fields with their document, not as a step.  |
| P2  | **The save of the details section permits missing values.** A candidate must save the date of the first certificate before the server accepts the second one. The section stays `incomplete`, so the submit refuses it. Each value that is given is checked.                                                                                            |
| P3  | **`notFuture: true`** on a date field, and an optional third input `day` of `evaluateApplication`. The error is `future_date` with the param `day`. Without the setting or the day, the result keeps its bytes.                                                                                                                                         |
| P4  | **`latestDayOf(facts, at)`** gives the day of India of `at`, never after the last date to apply. `at` is the present time for a draft, and the time of the submit or of the last edit for an application. The browser uses the later of the day of the view and its own day, so a wrong clock of a phone does not stop a good date. The server decides. |
| P5  | **OBC and EWS need no code.** `showIf` of the renewed fields, `requiredIf` of the renewed document and 2 rules of `eligibility` say it. The label of the date field names the certificate, because the text of the rule uses the label.                                                                                                                 |
| P6  | **The refusal** `not_eligible` shows the text of each rule that fails.                                                                                                                                                                                                                                                                                  |
| P7  | **The details are not in the PDF** until the owner answers. The model of the standard template leaves out the details section. The legacy form prints only its own lines.                                                                                                                                                                               |
| P8  | **Preview: fetch to a blob** from the signed link of 60 s. The link keeps `attachment` (P15 of R1-15), because a fetch does not read this header. So no route changes. The store needs `GET` in its CORS rule, which the present rule has.                                                                                                              |
| P9  | **A JPEG is an `img` of a blob address; a PDF is a canvas of pdf.js.** No iframe and no object. pdf.js runs with no eval, no XFA, no wasm and no annotation layer, so no script and no link of the PDF works. Its worker comes from our own origin: `worker-src 'self'` is the only CSP change.                                                         |
| P10 | **The memory of the page** holds each file until the page closes: at most 10 to 15 files with the limits of the drive. 2 loads at the same time.                                                                                                                                                                                                        |
| P11 | **The draft PDF is a job of the worker**, on its own queue `draft-documents`, so many drafts do not delay a final PDF. The API has no Chromium, and a browser cannot use the builder.                                                                                                                                                                   |
| P12 | **The confirmation is tied to a digest of the content**: the drive version, the saved answers, the upload declarations, the checksum of each file, the profile snapshot without its version, the place and the language. The submit computes it again in its transaction, behind the locks of the draft and the account.                                |
| P13 | **The table `application_draft_pdf`** has the digest, the state and the times. It has no answer and no profile value, because the audit keeps each row for years. The worker reads the draft again and compares the digest.                                                                                                                             |
| P14 | **"Opened"** is the time when the server gave the link of the PDF. The confirm needs it.                                                                                                                                                                                                                                                                |
| P15 | **The mark** is a fixed layer that Chromium prints on each page. The number is `DRAFT`, and there is no barcode and no checksum.                                                                                                                                                                                                                        |
| P16 | **Clean-up:** the sweep deletes the file of a draft PDF that is replaced, submitted or older than 1 day. The store gets 1 delete function that accepts only keys under `draft-documents/`. A lifecycle rule of the store on this prefix is a second guard.                                                                                              |
| P17 | **When the draft PDF fails:** the way out is behind the setting `DRAFT_PDF_FALLBACK`, off by default, until the owner answers. On: after a failure, or 5 minutes without a result, the candidate confirms the preview page in place of the draft PDF, and the audit says so.                                                                            |
| P18 | The edit after the submit gets no draft PDF (question for the owner).                                                                                                                                                                                                                                                                                   |

## Tasks

- [ ] **Task 1:** the keys, the day and the engine (`packages/rules`, `packages/drives`). TC 01 to 12, 22, 24.
- [ ] **Task 2:** the save, the view, the edit, the API and the PDF model. TC 13 to 21, 23.
- [ ] **Task 3:** the pages of the details. TC 25 to 29.
- [ ] **Task 4:** the preview. TC 40 to 50.
- [ ] **Task 5:** the draft PDF: table, builder, job, clean-up, API. TC 60 to 72, 76.
- [ ] **Task 6:** the last step of the application. TC 73 to 75.
- [ ] **Task 7:** the texts and the small points. TC 80 to 89.
- [ ] **Task 8:** the guide script, README, deploy notes, measures, item gate, pull request. TC 90.

Each task has its `test(red)` commit first.
