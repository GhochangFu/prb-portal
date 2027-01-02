# R1-172 Use earlier documents: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or
> superpowers:executing-plans. Steps use checkbox syntax.

This file is written in ASD-STE100 Simplified Technical English.

**Goal:** A candidate uses a document of an earlier submitted application, with its details, in the draft
of another drive, with 1 press for each document.

**Architecture:** A pure module of `@prb/application` decides if a document can be offered. A new API service
finds the source with the account of the session, reads the earlier drive, and copies the file and the
details into the draft in 1 transaction. The upload step of the portal shows the offer.

**Tech stack:** the present one. No new package. No migration.

**Spec:** `docs/superpowers/specs/2027-01-02-use-earlier-documents-design.md`

## Global constraints

- Photo, signature and the IDs of `REUSE_DOCUMENTS_NEVER` (default `noc_certificate`) are never offered.
- `REUSE_DOCUMENTS_DRIVES` is empty by default. With the switch off, each present answer and page stays the
  same.
- The browser never sends an account ID, a path, an upload ID or a drive code of the source.
- No log line has a path, a link, a checksum or a detail value.
- The API never writes in the source drive.
- A copy counts in `UPLOAD_LINKS_PER_HOUR`.
- The code has no field ID or document ID of a drive (TC-R1-14-54). The setting `REUSE_DOCUMENTS_NEVER` has the
  only document ID.
- All texts in English and Bengali, new keys at the end of `en.json` and `bn.json`. The category is always
  "Unreserved (UR)".
- SQL text of a test query is a string literal. Tests first.

## Review focus

1. The profile changed between the 2 applications (SC, now OBC): the old certificate is not offered.
2. The candidate typed a detail that is not saved yet, then presses the button: the typed value of another
   document is not lost.
3. 2 tabs, or 2 quick presses: 1 file is checked for the slot, the other press gets 409.
4. The earlier drive does not answer: the upload step opens in the normal time and shows no offer.
5. The use of an old OBC certificate makes the renewed one necessary: its offer shows without a page reload.

## Corrections after the EGM review (2027-01-02)

3 new readers read the design and this plan before any code. The table of the findings is in the pull request. The
tasks below have the corrections. The most important ones:

1. The details section must be in the saved sections after "use". Without this, the submit refuses the draft.
2. The page must put the copied details in the input boxes before the next save. Without this, the next save
   sends empty boxes and removes the copied details.
3. A temporary failure of an earlier drive gives no offer at all, and "use" gives 503. Without this, an older
   certificate could take the place of the newest one and nobody would see it.
4. A held application is a source: it is submitted and not cancelled (rule 4 of section 5 of the design).
5. The number of uploads and the draft version are checked before the copy in the file store, and again in the
   transaction.

Facts to know: no drive file with documents is in this repository. So nobody could check here that the real
drives use the same IDs for the documents and the details. If the IDs are different, the page shows no offer and
no error. Task 5 has this check.

## File structure

| File                                                                                        | Responsibility                                                |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `packages/application/src/reuse.ts` (new)                                                   | The rules of section 5 of the spec, pure functions            |
| `apps/api/src/application/reuse-config.ts` (new), `apps/api/src/config.ts`                  | The 2 settings, read at the start of the API                  |
| `apps/api/src/application/earlier-documents.service.ts` (new)                               | Find the source, offers, view link, copy                      |
| `apps/api/src/application/earlier-documents.controller.ts` (new)                            | The 3 routes                                                  |
| `apps/api/src/application/application-draft.service.ts`                                     | `submittedSource()`, a public read of a submitted application |
| `apps/api/src/application/file.store.ts`, `file-upload.ts`                                  | Small exports for the count of the uploads                    |
| `apps/api/src/application/application-files.module.ts`                                      | The new service and controller                                |
| `packages/http/src/error.filter.ts`                                                         | The 2 new error codes                                         |
| `apps/portal/components/apply/upload/EarlierDocument.tsx` (new)                             | The text and the buttons of 1 offer                           |
| `apps/portal/components/apply/upload/useEarlierDocuments.ts` (new)                          | Load the offers, use 1, the result of each error              |
| `useDetails.ts`, `DetailsRow.tsx`, `DocumentTable.tsx`, `DocumentRow.tsx`, `UploadStep.tsx` | Show the offer and take the answer of "use"                   |
| `apps/portal/lib/candidate-api.client.ts`                                                   | The 3 calls                                                   |

Guards that change: `account-routes.test.ts`, the 2 files of the audit acceptance, `uploads-source.test.ts`,
`i18n-later.ts` and the tests that filter new keys, `config.test.ts`, `.env.example` (comment lines),
`infra/test-server/make-settings.sh` and its README.

## Task 1: the rules (pure)

**Files:** create `packages/application/src/reuse.ts`, `packages/application/test/reuse.unit.test.ts`; export from
`src/index.ts`.

**Produces:**

```ts
/** The field IDs in `requiredIf` of a document, without the detail fields of the configuration. */
export function reasonFieldsOf(rules: RuleConfig, documentId: string): Set<string>;

/** The draft after the copy of the details, or null when the document cannot be offered. */
export function reuseDetails(input: {
  documentId: string;
  /** `values`: the effective values of the submitted application. */
  source: { rules: RuleConfig; values: Readonly<Record<string, unknown>> };
  /** `stored`: the stored values of the draft. */
  target: {
    rules: RuleConfig;
    stored: Readonly<Record<string, unknown>>;
    profile: ProfileFormValues;
    day: string;
  };
}): {
  details: Record<string, unknown>;
  stored: Record<string, unknown>;
  section: string | null;
} | null;
```

`details` is `{}` for a document with no details. `stored` has the values to save, `section` the details section.

It gives null when one of these is true:

1. One of the 2 configurations does not have the document, or its values do not require it.
2. A field of `reasonFieldsOf` (made with `conditionFields` of `@prb/rules`) of **either** side is not in the form
   of both sides, or has a different value. 2 missing values are equal.
3. The `details` lists are not the same, or a detail field has another `type`.
4. First **all** detail fields of the document leave the saved details, then the values of the source go in. So
   the details of 2 certificates never mix. `checkSection` of the details section then gives an issue for a field
   of the document, or its result has a field error for it (also a required detail that the source does not have),
   or a value of the source is not in `stored` (the target hides the field).
5. The result has a rule of the eligibility with the outcome "does not meet" **or** "unknown" whose `check` names
   a detail field of the document.

- [ ] Write the failing tests:
  - TC-R1-172-01 same category C on both sides: `{ caste_no, caste_date, caste_authority }` of the source.
  - TC-R1-172-02 category C, then O: null.
  - TC-R1-172-03 NCC B, then C: null.
  - TC-R1-172-04 the community certificate, always required in the source and `in [gorkha, garhwali]` in the
    target: gorkha and gorkha is offered; jharua and gorkha is null.
  - TC-R1-172-05 EWS date 2026-03-31 with the target rule `gte 2026-04-01`: null. 2026-04-01: offered.
  - TC-R1-172-06 a detail date after `day`: null.
  - TC-R1-172-07 a document with no `requiredIf` and no details (Madhyamik admit card): `{}`.
  - TC-R1-172-08 the document is missing in the source, or is not required there: null.
  - TC-R1-172-09 OBC `caste_date` 2025-05-01: offered (the date makes the renewed certificate necessary, and
    this is not a failed rule).
  - TC-R1-172-39 the draft has the saved details of a new certificate: each of them is replaced; the details of
    another document stay.
  - TC-R1-172-40 the source has no value for a required detail, or the target hides a detail: null.
- [ ] Build the packages that it uses. Run `npx vitest run test/reuse.unit.test.ts` in the package: FAIL, module not found.
- [ ] Implement.
- [ ] Run again: PASS. Lint and type check. Commit `feat(application): R1-172 rules to use a document again`.

## Task 2: settings and offers

**Files:** create `reuse-config.ts`, `earlier-documents.service.ts`, `earlier-documents.controller.ts`,
`apps/api/test/earlier-documents-offers.test.ts`, `apps/api/test/reuse-config.unit.test.ts`; change the draft
service, the module and `.env.example`.

**Consumes:** `reuseDetails`; `readCandidateApplications` of `@prb/summary`; `readCheckedFiles`; `contextOf`.

**Produces:**

```ts
export interface ReuseConfig { drives: ReadonlySet<string>; never: ReadonlySet<string> }
export function loadReuseConfig(env: NodeJS.ProcessEnv): ReuseConfig; // a bad code: ConfigError

// application-draft.service.ts: the submitted application of the account in another drive, at its own
// version, with its checked files. undefined: no application, or it is cancelled.
submittedSource(req: Request, driveCode: string, candidateId: string): Promise<SubmittedSource | undefined>;

export interface EarlierDocument {
  slot: string;
  applicationNo: string;
  contentType: string;
  sizeBytes: number;
  details: Record<string, unknown>;
}
// GET candidate/v1/drives/:driveCode/application/earlier-documents -> 200 { documents: EarlierDocument[] }
```

**The settings** are in `loadApiConfig`, so a bad value stops the start. An empty value is the same as no value.
`REUSE_DOCUMENTS_NEVER` adds IDs: `noc_certificate` is always in the set (decision 4 of the owner), also when the
setting has other IDs. The photo and the signature are not documents, so they are never in the search.

**The order:** session, switch (off: the empty list with no read of a database), `contextOf`, state and window
(the empty list), the slots that the saved answers need, that are not "always new" and that have no checked file.
No such slot: the empty list with no read of another drive.

**The search.** The summary only tells which drives to read, because it can be late: the rows with an application
number, not cancelled, another drive, the 10 with the newest change. The state comes from the drive database.
Each source is read in parallel in 1 read-only transaction (`repeatable read`, `statement_timeout` and
`lock_timeout` 2 seconds), and the API waits 2 seconds at most. A late error is caught and makes no second line.

- A drive that is not on the server or not ready (404) is not a source.
- Any other failure: the search is **not complete**. Then there is no offer at all, and 1 log line
  `earlier_drive_skipped` (account ID, drive code, error name). The newest application could be in that drive.

For each slot: the source with the newest `submittedAt` that has a checked file whose type and size obey the
target limits (`checkDeclared`), and that `reuseDetails` accepts.

- [ ] Write the failing tests (2 drives in the test world, as `files-world.ts`):
  - TC-R1-172-10 the switch is off: an empty list, and no connection to the source drive.
  - TC-R1-172-11 a caste certificate: the offer has the slot, the application number and the 3 details, and no
    path, upload ID or checksum.
  - TC-R1-172-12 photo, signature and `noc_certificate`: no offer.
  - TC-R1-172-13 another account with the same category: no offer.
  - TC-R1-172-14 a cancelled application (also when the summary is late), and a draft: no offer.
  - TC-R1-172-15 a file of the edit window that no save uses (state `checked`): no offer.
  - TC-R1-172-16 2 sources: the newer one; the newer one has no such document: the older one.
  - TC-R1-172-17 the source drive does not answer, or its query is slow, or it fails after the time limit: 200 with
    an empty list in less than 3 seconds, also when another drive has the document; no unhandled rejection.
  - TC-R1-172-18 no session: 401. The draft is submitted or the window is closed: an empty list.
  - TC-R1-172-19 the slot has a file: no offer.
  - TC-R1-172-20 settings: empty gives no drive; `a,b` gives 2; a bad code gives ConfigError with the name only; an
    empty or another `REUSE_DOCUMENTS_NEVER` still has `noc_certificate`.
  - TC-R1-172-41 a held application is a source.
  - TC-R1-172-42 a file that is too large, or of a type that the target does not accept: no offer.
- [ ] Implement, run the unit tests locally (the Docker tests run in CI), lint, type check, commit.

## Task 3: view and use

**Files:** the service and the controller of task 2; create `apps/api/test/earlier-documents-use.test.ts`; move the
private `logFile` of the files service only if both services need it.

**Produces:**

```ts
// GET  .../application/earlier-documents/:slot/link -> 200 { slot, applicationNo, url, expiresAt }
// POST .../application/earlier-documents/:slot/use  { version: number, applicationNo: string } -> 200 DraftView
```

The method of the service for "use" is `copy` (TC-R1-15-31 does not permit `.use(`). The body has exactly the 2
keys and 1,024 bytes at most.

| Answer                                         | When                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| 400                                            | A bad body                                                                             |
| 404 `slot_not_found`                           | Not the form of a slot, or the drive does not have the document                        |
| 404 `earlier_document_not_found`               | Switch off; photo, signature, "always new"; not needed; the slot has a file; no source |
| 409 `earlier_document_changed`                 | The source now has another application number than the page                            |
| 409 `draft_changed`                            | Another draft version or drive version, or another press came first                    |
| 409 `application_submitted`, `drive_not_open`  | As for an upload                                                                       |
| 422 `file_invalid`                             | The object is missing or its type, size or content is not correct                      |
| 422 `draft_too_large`                          | As for a save                                                                          |
| 429 `too_many_uploads`                         | The limit of the hour                                                                  |
| 503 `drive_unavailable`, `storage_unavailable` | The search is not complete; the store does not answer                                  |

**The order of "use":** body, switch, context, state, window, draft version, slot, source (search of task 2 again),
application number, the count of the last hour (429, so that a refused press makes no object), 1 read of the
earlier object, `checkStoredBytes` of these bytes with the target limits and the recorded checksum, `put` of the
same bytes under `newObjectKey(target)`, then 1 transaction (`read committed`) with `withAudit` (action
`application.file_added`, new value with `source: { driveCode, uploadId }`):

1. `lockCandidateFiles`, then `lockDraft` (the same order as the upload link);
2. a submitted draft: 409 `application_submitted`; another version or configuration version: 409 `draft_changed`;
3. the count of the last hour again: 429;
4. `replaceCheckedFile` must change no row, else 409 `draft_changed`; `insertPendingFile`, `markFileChecked`;
5. a document with details: `updateDraft` with `stored` and the saved sections **plus the details section**, in the
   order of the configuration. A document with no details: `bumpDraftVersion`.

The old and the new details are in the `audit_change` row of the draft, as for each change. The log line is
`file_checked` with `result: 'copied'`.

**Accepted:** a press that loses a race after the `put` leaves 1 object that no row names. The API cannot remove a
candidate file (R1-15, L11). A cancel of the source between the last read and the commit is not seen: the copy is
the own file of the candidate.

- [ ] Write the failing tests:
  - TC-R1-172-21 use: the draft has 1 checked file under `files/<target>/`, other path than the source, same
    bytes, the 3 details, version + 1, the details
    section is saved; the audit event has the source; the source drive has the same rows and object as before.
  - TC-R1-172-22 2 presses at the same time: 1 answer 200, 1 answer 409, 1 checked row.
  - TC-R1-172-23 a submit at the same time: 409 `application_submitted` or a submitted application with the file;
    never a changed submitted application.
  - TC-R1-172-24 an old version: 409, no row, no audit event, no object.
  - TC-R1-172-25 the source was cancelled, or a newer application exists, after the offer: 404 or 409, no row.
  - TC-R1-172-26 link and use give 404 and read no other drive: the slot `photo`, `noc_certificate`, a slot that the
    answers do not need, a slot with a file, and each slot when the switch is off.
  - TC-R1-172-27 the object of the source is missing or has other bytes: 422, no row, no details.
  - TC-R1-172-28 1 upload more than the limit of the hour: 429 with the waiting time, no new object.
  - TC-R1-172-29 the link: another account gets 404; the log lines have no path and no detail value.
  - TC-R1-172-30 a later upload in the target replaces the copy; the source does not change; the reverse also.
  - TC-R1-172-31 the store fails, or the source drive does not answer: 503, the draft does not change.
  - TC-R1-172-32 a detail of another document that was saved before stays.
  - TC-R1-172-43 use each offer, change nothing, submit: 200.
  - TC-R1-172-44 the window closes between the offer and the press: 409 `drive_not_open`.
- [ ] Implement, lint, type check, commit.

## Task 4: the upload step

**Files:** the portal files of the table above; messages in `en.json` and `bn.json`; the source guards
(`rule-files.json`, `R1_159_OLD`) where a changed text needs them; create
`apps/portal/e2e/profile/drives/earlier-documents.spec.ts`.

**Consumes:** the 3 routes.

**Texts (English):**

- "You uploaded this document for application {applicationNo}."
- "View", "Use the earlier one", "Upload a new one"
- "The earlier document is added. Check the details."
- "The earlier document is not available now. Upload a new one."
- "You have a newer application with this document. Check it again." (only for `earlier_document_changed`)

**The place.** A needed row of an open draft with an offer and no file: the text and the details (in the form of
the design) are in the status cell, and the 3 buttons are in the action cell. "Upload a new one" is the label of
the 1 chooser that the row has today. The caption, the note and the input boxes of the details stay below. The
edit page and the read-only view never show an offer.

**The load.** The offers load after the page shows. They load again when the list of needed documents with no file
in the view of the **server** changes. No such document: no request. Each error of the load gives no offer and no
text. An old answer is not used.

**View** opens `FileWindow` with the file of the link (`fetchLink`). It does not use the file memory of the page.
Another `applicationNo` in the answer than in the box: no file shows, and the offers load again.

**Use** runs in the upload queue of the page:

1. The typed details are saved first. If this save fails, "use" stops, and the page shows the message of the save.
2. The request goes out with the version of the page and the application number of the box.
3. After 200, still in the queue: the answer is the view of the page until the server gives a view with the same
   or a higher version. Only the input boxes of this document mount again, with the copied values. So each typed
   value of another document stays, also a wrong value and a value that was typed during the request.
4. The row mounts again, so an old upload error goes away. The focus goes to the chooser of the row when it was in
   the row. The live region reads the success text. Then `router.refresh()`.

| Answer of "use"                           | The page                                                 |
| ----------------------------------------- | -------------------------------------------------------- |
| `earlier_document_not_found`, 422         | The box goes away for this page; "not available now"     |
| `earlier_document_changed`                | The offers load again; the text of the newer application |
| `draft_changed`                           | The present text; the page and the offers load again     |
| `drive_not_open`, `application_submitted` | As an upload                                             |
| 429, 503, no answer, another error        | The present texts; the box stays                         |
| 401                                       | The log-in page                                          |

- [ ] Write the failing browser tests:
  - TC-R1-172-33 the switch is off: the page has no new text (the present screens do not change).
  - TC-R1-172-34 view, use, change 1 detail, submit: the PDF has the changed detail.
  - TC-R1-172-35 "Upload a new one" works as today, and the box goes away after the upload.
  - TC-R1-172-36 typed details of another document that are not saved yet stay after "use": a correct value, a wrong
    value, and a value that is typed during the request. A typed detail of the same document is replaced.
  - TC-R1-172-37 an old OBC certificate: the offer of the renewed certificate shows without a reload.
  - TC-R1-172-45 use, change nothing, type in another document at once, save: the copied details stay.
  - TC-R1-172-46 a failed upload, then use: the error goes away. A lost answer, then a second press: the page shows
    the file.
  - TC-R1-172-38 Bengali, 390 px and 1440 px, axe: no finding, no cut text, each button at least 44 px high.
- [ ] Implement, lint, type check, unit tests, commit.

**After the reviews of the code** (the decisions above change here):

- A copy has 2 transactions, as an upload has. The first one counts the uploads of the hour and writes the pending row.
  So each object of a press has a row and counts for the limit. The second one is the transaction of section 6 of the design.
- The summary only names the drives, also for a draft: its state is not used. An earlier drive whose
  configuration is not readable, or more than 10 earlier drives, is an incomplete search: no offer and 503.
- More test cases: TC-R1-172-47 the texts; 48 a press that loses a race counts for the limit; 49 a late summary has
  the draft of the newest application; 50 a configuration that is not readable; 51 the focus when the box goes away.

## Task 5: documents and live test

- [ ] README: a check before the switch of a drive: the documents and the details have the same IDs in the drive
      files, the No Objection Certificate has the ID of the setting, and the file has the 2 date rules (EWS and
      renewed OBC). Without a date rule, decision 5 of the owner has no effect.
- [ ] README: the 2 settings, and a deployment point "no migration; set `REUSE_DOCUMENTS_DRIVES` and start the API
      again". ROADMAP row R1-172. A note in the security document: the API reads an earlier drive for the same account.
- [ ] Item gate: tests, code review, security review. Then the pull request.
- [ ] After the word of the owner: install with the switch off and look at the present pages. Then turn it on for
      the test drives and do EFR to constable and constable to constable with invented candidates.
- [ ] Only for a drive whose switch stays on: the step in the "How to apply" page and its PDF.
