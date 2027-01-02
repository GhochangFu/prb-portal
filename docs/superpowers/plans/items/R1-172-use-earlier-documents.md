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

## File structure

| File                                                                    | Responsibility                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `packages/application/src/reuse.ts` (new)                               | The rules of section 5 of the spec, pure functions            |
| `apps/api/src/application/reuse-config.ts` (new)                        | The 2 settings                                                |
| `apps/api/src/application/earlier-documents.service.ts` (new)           | Find the source, offers, view link, copy                      |
| `apps/api/src/application/earlier-documents.controller.ts` (new)        | The 3 routes                                                  |
| `apps/api/src/application/application-draft.service.ts`                 | `submittedSource()`, a public read of a submitted application |
| `apps/api/src/application/application-files.module.ts`                  | The new service and controller                                |
| `apps/portal/components/apply/upload/EarlierDocument.tsx` (new)         | The offer box of 1 document                                   |
| `apps/portal/components/apply/upload/useEarlierDocuments.ts` (new)      | Load the offers, use 1                                        |
| `apps/portal/components/apply/upload/DocumentRow.tsx`, `UploadStep.tsx` | Show the box                                                  |
| `apps/portal/lib/candidate-api.client.ts`                               | The 3 calls                                                   |

## Task 1: the rules (pure)

**Files:** create `packages/application/src/reuse.ts`, `packages/application/test/reuse.unit.test.ts`; export from
`src/index.ts`.

**Produces:**

```ts
/** The field IDs in `requiredIf` of a document, without the detail fields of the configuration. */
export function reasonFieldsOf(rules: RuleConfig, documentId: string): Set<string>;

export interface ReuseSide {
  rules: RuleConfig;
  /** The form values with the profile values (effectiveValues). */
  values: Readonly<Record<string, unknown>>;
}

/** The details to copy, or null when the document cannot be offered. {} for a document with no details. */
export function reusableDetails(input: {
  documentId: string;
  source: ReuseSide;
  target: ReuseSide & { facts: DriveFacts; profile: ProfileFormValues; day: string };
}): Record<string, unknown> | null;
```

`reusableDetails` gives null when one of these is true:

1. One of the 2 configurations does not have the document, or its values do not require it.
2. A field of `reasonFieldsOf` of **either** side has a different value, or only one side has the field.
3. The `details` lists are not the same, or a detail field has another `type`.
4. `checkSection` of the target details section, with the saved details and the copied ones, gives an issue for
   a copied field.
5. `evaluateCandidate` of the target with the copied details has a failed eligibility rule whose `check` names a
   copied field.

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
- [ ] Run `npx vitest run test/reuse.unit.test.ts` in the package: FAIL, module not found.
- [ ] Implement. Walk `requiredIf` for each key `field`, also in `of`.
- [ ] Run again: PASS. Lint and type check. Commit `feat(application): R1-172 rules to use a document again`.

## Task 2: settings and offers

**Files:** create `reuse-config.ts`, `earlier-documents.service.ts`, `earlier-documents.controller.ts`,
`apps/api/test/earlier-documents-offers.test.ts`, `apps/api/test/reuse-config.unit.test.ts`; change the draft
service, the module and `.env.example`.

**Consumes:** `reusableDetails`; `readCandidateApplications` of `@prb/summary`; `readCheckedFiles`; `contextOf`.

**Produces:**

```ts
export interface ReuseConfig { drives: ReadonlySet<string>; never: ReadonlySet<string> }
export function loadReuseConfig(env: NodeJS.ProcessEnv): ReuseConfig; // a bad code: ConfigError

// application-draft.service.ts: the submitted application of the account in another drive, at its own
// version, or undefined (no application, or its state is not 'submitted').
submittedSource(req: Request, driveCode: string, candidateId: string): Promise<
  { db: DriveDb; drive: Drive; applicationNo: string; submittedAt: Date;
    values: Record<string, unknown> } | undefined>;

export interface EarlierDocument {
  slot: string;
  applicationNo: string;
  contentType: string;
  sizeBytes: number;
  details: Record<string, unknown>;
}
// GET candidate/v1/drives/:driveCode/application/earlier-documents -> 200 { documents: EarlierDocument[] }
```

The source search: the summary rows of the account with an application number, state `submitted`, and another
drive; the 5 newest; each read in parallel. A source that fails or needs more than 2 seconds gives no offer and 1
log line `earlier_drive_skipped` (account ID, drive code, error name). For each slot, the source with the newest
`submittedAt` that gives details (not null) and has a checked file whose type and size obey the target limits
(`checkDeclared`). A slot that already has a checked file in the draft gets no offer.

The answer is `{ documents: [] }` with no read of another drive when the switch is off, the window is not open or
the draft is submitted.

- [ ] Write the failing tests (2 drives in the test world, as `files-world.ts`):
  - TC-R1-172-10 the switch is off: an empty list, and no connection to the source drive.
  - TC-R1-172-11 a caste certificate: the offer has the slot, the application number and the 3 details, and no
    path, upload ID or checksum.
  - TC-R1-172-12 photo, signature and `noc_certificate`: no offer.
  - TC-R1-172-13 another account with the same category: no offer.
  - TC-R1-172-14 a cancelled application, and a draft: no offer.
  - TC-R1-172-15 a file of the edit window that no save uses: no offer.
  - TC-R1-172-16 2 sources: the newer one; the newer one has no such document: the older one.
  - TC-R1-172-17 the source drive does not answer: 200 with an empty list in less than 3 seconds.
  - TC-R1-172-18 no session: 401. The draft is submitted or the window is closed: an empty list.
  - TC-R1-172-19 the slot has a file: no offer.
  - TC-R1-172-20 settings: empty gives no drive; `a,b` gives 2; a bad code gives ConfigError with the name only.
- [ ] Implement, run the unit tests locally (the Docker tests run in CI), lint, type check, commit.

## Task 3: view and use

**Files:** the service and the controller of task 2; create `apps/api/test/earlier-documents-use.test.ts`; move the
private `logFile` of the files service only if both services need it.

**Produces:**

```ts
// GET  .../application/earlier-documents/:slot/link -> 200 { slot, applicationNo, url, expiresAt }
// POST .../application/earlier-documents/:slot/use  { version: number, applicationNo: string } -> 200 DraftView
```

Errors: 400 bad body; 404 `slot_not_found`; 404 `earlier_document_not_found`; 409 `earlier_document_changed`
(another application number than the source now); 409 `draft_changed`, `application_submitted`, `drive_not_open`;
422 `file_invalid`; 429 `too_many_uploads`; 503 as `guardFiles`.

The order of "use": body, context, state, window, draft version, slot, source (search of task 2 again),
application number, read of the earlier object, `checkObject` with the target limits, `put` under
`newObjectKey(target)`, then 1 transaction with `withAudit` (action `application.file_added`, new value with `source:
{ driveCode, uploadId }`):

1. `lockCandidateFiles`, then `lockDraft` (the same order as the upload link);
2. a submitted draft: 409; another version: 409 `draft_changed`;
3. the count of the last hour: 429;
4. `insertPendingFile`, `replaceCheckedFile`, `markFileChecked`;
5. `updateDraft` with the merged details and the saved sections (1 version step).

If the details are `{}`, step 5 is `bumpDraftVersion`.

- [ ] Write the failing tests:
  - TC-R1-172-21 use: the draft has 1 checked file under `files/<target>/`, other path than the source, same
    bytes, the 3 details, version + 1; the source drive has the same rows and object as before.
  - TC-R1-172-22 2 presses at the same time: 1 answer 200, 1 answer 409, 1 checked row.
  - TC-R1-172-23 a submit at the same time: 409 `application_submitted` or a submitted application with the file;
    never a changed submitted application.
  - TC-R1-172-24 an old version: 409, no row, no audit event.
  - TC-R1-172-25 the source was cancelled, or a newer application exists, after the offer: 404 or 409, no row.
  - TC-R1-172-26 the slot `photo`, and a slot that the answers do not need: 404.
  - TC-R1-172-27 the object of the source is missing or has other bytes: 422, no row, no details.
  - TC-R1-172-28 the 61st upload of the hour: 429 with the waiting time.
  - TC-R1-172-29 the link: another account gets 404; the log lines have no path and no detail value.
  - TC-R1-172-30 a later upload in the target replaces the copy; the source does not change; the reverse also.
  - TC-R1-172-31 the store fails: 503, the draft does not change.
  - TC-R1-172-32 a detail of another document that was saved before stays.
- [ ] Implement, lint, type check, commit.

## Task 4: the upload step

**Files:** the portal files of the table above; messages in `en.json` and `bn.json`; the source guards
(`rule-files.json`, `R1_159_OLD`) where a changed text needs them; create
`apps/portal/e2e/profile/drives/earlier-documents.spec.ts`.

**Consumes:** the 3 routes. **Produces:** `EarlierDocument` with the props `offer`, `onUse`, `busy`, `error`.

Texts (English):

- "You uploaded this document for application {applicationNo}."
- "View", "Use the earlier one", "Upload a new one"
- "The earlier document is added. Check the details."
- "The earlier document is not available now. Upload a new one."

Behaviour: the offers load after the page shows, so the step does not wait for them. They load again after each
new draft version that changes the needed documents. "Use" runs in the upload queue, after a pending save of the
details. "View" uses the present preview window. After "use", the focus goes to the row, and the live region reads
the success text. A 404 or 409 of the offer removes the box and shows the last text; the upload button stays.

- [ ] Write the failing browser tests:
  - TC-R1-172-33 the switch is off: the page has no new text (the present screens do not change).
  - TC-R1-172-34 view, use, change 1 detail, submit: the PDF has the changed detail.
  - TC-R1-172-35 "Upload a new one" works as today, and the box goes away after the upload.
  - TC-R1-172-36 a typed detail of another document that is not saved yet stays after "use".
  - TC-R1-172-37 an old OBC certificate: the offer of the renewed certificate shows without a reload.
  - TC-R1-172-38 Bengali, 390 px and 1440 px, axe: no finding, no cut text, each button at least 44 px high.
- [ ] Implement, lint, type check, unit tests, commit.

## Task 5: documents and live test

- [ ] README: the 2 settings, and a deployment point "no migration; set `REUSE_DOCUMENTS_DRIVES` and start the API
      again". ROADMAP row R1-172. A note in the security document: the API reads an earlier drive for the same account.
- [ ] Item gate: tests, code review, security review. Then the pull request.
- [ ] After the word of the owner: install with the switch off and look at the present pages. Then turn it on for
      the test drives and do EFR to constable and constable to constable with invented candidates.
- [ ] Only for a drive whose switch stays on: the step in the "How to apply" page and its PDF.
