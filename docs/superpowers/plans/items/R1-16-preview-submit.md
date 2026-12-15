# R1-16 Preview, declarations, final submit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the last step of the application form, "Preview and submit". The candidate reads the preview, ticks each box of the checklist and the declaration, gives the place, and makes the final submit. The server checks all rules again with the version of the draft (owner decision OQ3 (b)), locks the form, copies the profile snapshot into the drive database, gives the application number, and writes the outbox row and the audit rows in 1 transaction. After the submit the portal shows a confirmation and the form is read-only.

**Architecture:** `@prb/drives` gets 2 optional keys of the drive file (`previewChecklist`, `declaration`). `@prb/application` gets the pure functions: the application number, the submit body, the place, the checklist, the declaration set, the typed columns, and the new keys of `DraftView`. A new drive migration adds 1 sequence, the submit columns of `application`, and the lock columns of `application_draft`. In `apps/api`, a new `ApplicationSubmitService` makes the submit in 1 `withAudit` transaction with a row lock on the draft; the draft service and the file service refuse a change of a submitted draft and read a submitted application from the `application` row (not from the profile). The portal gets the step `?section=preview`, the confirmation at `?section=submitted`, and the read-only view.

**Tech Stack:** TypeScript, NestJS (`apps/api`, group `candidate`), Kysely, PostgreSQL, Zod, Next.js and React 19 (`apps/portal`), plain CSS in `packages/ui/src/styles/portal.css`, Vitest (unit; integration with real PostgreSQL, Redis and an S3 store through `@prb/testing` and `@prb/test-world`), Playwright with `@axe-core/playwright` (project `profile`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.1 to §6.4, §8.1, §8.4, §14, §16. `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §5 D5, §6.1 to §6.4, §8.7, §10. `ROADMAP.md` row R1-16. Lead brief of 2026-12-15. Test cases: `docs/superpowers/plans/items/R1-16-preview-submit.test-cases.md` (TC-R1-16-01 to TC-R1-16-64).

**Branch:** `claude/peaceful-rubin-93m39h` (lead decision: the session uses this branch, not `item/R1-16-...`).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- A separate database for each drive. A module never reads the tables of another module.
- Rules are data, not code. A rule contains no SQL text and no procedure name.
- No dynamic SQL from user input. All queries use parameters (design §16). TC-R1-16-63.
- Each endpoint checks the login and the permission on the server (design §16). TC-R1-16-44, TC-R1-16-45.
- Every data change writes to the audit log (design §14). TC-R1-16-37.
- Error responses show no technical detail (design §16). TC-R1-16-31.
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic.
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

Owner rules for this item:

- **Do not change:** `.github/workflows/ci.yml`; each file of `drives/`; `apps/console`; an existing migration file; an existing key or value of `packages/ui/i18n/en.json` and `bn.json` (add new keys only, in both files; the Bengali values are drafts).
- **Migration name:** `packages/db/migrations/drive/0011_application_submit.sql` (built as `0010_application_submit.sql`; renamed in the merge of `main` with R1-60, because `main` has the drive file `0010_draft_declarations.sql`). Each list of migration names has `0010_draft_declarations`, then `0011_application_submit`.
- **Never log a candidate value.** No log line has a value of the form or of the profile, the place, a declaration text, a file key, a signed link or the message of an error. No `console.` call in `apps/portal/components/apply/**`.
- **No field ID of a drive file** (for example `post_option`) and no drive code in the source files of `apps/api/src/application`, `apps/portal/components/apply` and `packages/application/src` (the existing test `TC-R1-14-54` of `packages/repo-tests`). The field IDs that this item needs are constants of `@prb/eligibility`.
- **Module rules of `TC-R1-14-54`:** only `draft.store.ts` has a Kysely call on `application_draft`; no file of `apps/api/src/application` imports `@prb/profile`; the entry `@prb/application/form` imports only `@prb/rules`, `@prb/drives` and `zod`; no `new Date()` and no `Date.now(` in these folders (the time comes from the service clock).
- **No inline style** (CSP). Each new CSS rule is in `portal.css` and has `.rb-portal` in each selector.
- **e2e tests use web-first waits only** (`toHaveTitle`, `toBeVisible`, `waitFor`, `expect.poll`, `page.waitForResponse`). Do not add `page.waitForTimeout`. An axe test has a time limit of 90 s.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where Task 10 lists it.
- **Test names** start with the test case ID, for example `it('TC-R1-16-20 normal submit', ...)`. A test of a planner decision that has no test case starts with `R1-16 P<n>`.
- The menu links Dashboard, My applications and Admit cards stay.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-16. No line is copied.

Points that the reviewers of this item must check:

1. The submit is 1 transaction. A refusal and a failure leave no row, no outbox row and no audit row (TC-R1-16-31, TC-R1-16-39).
2. The draft row is locked with `select ... for update` before each check that reads the draft. 2 submits and a save with a submit cannot both write (TC-R1-16-41, TC-R1-16-43).
3. The application row has only values of the server: the stored draft values and the profile of the central database. No value of the body goes into a form column (TC-R1-16-21).
4. After the submit, the read of the application does not use the current profile (TC-R1-16-21, TC-R1-16-34).
5. `application_no` comes only from `applicationNumberOf` (TC-R1-16-08). No code cuts a number.
6. No log line has a candidate value (TC-R1-16-61, TC-R1-16-62).
7. The hash of each file of `drives/` and the canonical text of a drive file without the new keys do not change (TC-R1-16-01, TC-R1-16-03).

## Lead decisions

These are decisions of the lead agent. They are **not** owner approvals. The PR body lists them as open questions for the owner.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Drive-file format: 2 new optional top-level keys. `previewChecklist`: a list of form field IDs and the pseudo IDs `name` and `post` (never `photo` or `signature`). `declaration`: `{ "items": [{ "id", "en", "bn" }] }`. The canonical text and the hash of a file without the keys do not change. No file of `drives/` changes.                                                                                                                                                                                                                                                                         |
| L2  | The default declaration texts of the drives of 2024 are text keys of `packages/ui/i18n`: the set `constable2024` (items a to e) and the set `si2024` (items a to f). 1 function of `@prb/application` chooses the set of a drive with no `declaration` key. Item (d) of `constable2024` keeps the legacy "have / have not" wording. The place for the R1-61 choice is ready; the choice is not built.                                                                                                                                                                                                     |
| L3  | `applicationNumberOf(prefix, year, seq)` = prefix + the 2-digit year of the drive + `seq` padded with `0` to 6 digits (`WC24000123`); a larger value makes a longer number (`WC241000000`), never a failure. `driveYearOf(facts)` gives the year of `opensAt` of the drive file (IST, as written), never the clock. `applicationPrefixOf(driveCode)` gives `WC`, `WS`, `KC`, `KS`. 1 sequence for each drive database. Gaps are permitted. Owner decision of 2026-12-15, OQ1 (c); it replaces the first text of L3 (prefix + `seq` to 8 characters).                                                      |
| L4  | The submit checks with the version of the **draft** (`row.configVersion`) and stores `config_version` and `rules_version` of that version. A new published version does not change a draft; the corrigendum re-check (R1-54) moves the drafts. The saves of R1-14 do not change (a draft keeps its version). Owner decision of 2026-12-15, OQ3 (b); it replaces the first text of L4 (the current published version). See "Design conflicts", point 1.                                                                                                                                                    |
| L5  | Drive migration `0010_application_submit.sql`: the submit columns of `application`, the lock columns of `application_draft`. The row is inserted with `state` `submitted` and `payment_state` `pending`; the R1-04 trigger writes the `summary_outbox` row.                                                                                                                                                                                                                                                                                                                                               |
| L6  | Submit transaction: the draft row `for update`; a submitted draft gives the stored result (`200`, no audit row); else the checks, `nextval`, the insert, the mark of the draft and 1 audit event `application.submitted`. The snapshot is the profile that the server reads in the submit. Owner decision OQ6 (2026-12-15): before the sections, the digest of the checklist values of the body must be the digest that the server makes from the profile and the draft, else `409` `profile_changed` (no write).                                                                                         |
| L7  | Lock: a save, an upload link and an upload confirm of a submitted draft give `409` `application_submitted`. The read and the start give the submitted view.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| L8  | Portal: step `?section=preview`; confirmation `?section=submitted`; a locked `?section=preview` shows the first open step; a disabled `Pay the fee` with the text `Payment is not open yet.`; read-only form after the submit.                                                                                                                                                                                                                                                                                                                                                                            |
| L9  | **Closed by the owner decision of 2026-12-15: R1-60 owns the upload declarations.** The submit reads `application_draft.declarations` (the R1-60 column, `{ photo, signature }`) with `storedDeclarationsOf`, compares each with `DECLARATION_TEXTS` of the API (`DeclarationTextsHolder`) and refuses a missing declaration or an old `textVersion` with `422` `upload_declarations_missing` (list `declarations`). Else it copies both into `application.declarations`. (Before: copied only when the draft has them; 1 small function read them. That function, `upload-declarations.ts`, is removed.) |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                                            | Reason                                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | The loader also reserves the section IDs `preview` and `submitted` (as `uploads` today).                                                                                                                                                                                                                                            | The portal uses `?section=preview` and `?section=submitted`. No file of `drives/` has such a section.                                                                                                                                |
| P2  | The SI marker of L2 is the form field `paper_language` (constant `STANDARD_FIELDS.paperLanguage` of `@prb/eligibility`). A drive whose form has this field gets `si2024`; each other drive gets `constable2024`.                                                                                                                    | Item (f) of the SI set speaks of "the language option", and this field is that option. A part of the drive code (`_si_`) is a name, not data. Result: `kp_si_2023` gets `si2024` (the test-case file Q7 proposed the Constable set). |
| P3  | The stored declaration record holds the set, the item IDs, the language and the time. It does not hold the text. A released default set never changes its text: a new wording is a new set name. A test pins the SHA-256 of the texts of the 2 sets.                                                                                | The API does not import the portal texts. A text of the drive file is in the recorded configuration version.                                                                                                                         |
| P4  | The place for the R1-61 choice: each declaration item of the view has `choiceField: string \| null`, always `null` in R1-16. The drive-file format gets no `choiceField` key now.                                                                                                                                                   | A format key with no use has no test. R1-61 adds the key with its check.                                                                                                                                                             |
| P5  | The field IDs that the application record needs are in `@prb/eligibility` (`STANDARD_FIELDS`, `SERVICE_GROUP_CODES`), next to `PROFILE_FIELDS` and `NO_CLAIM_VALUES`.                                                                                                                                                               | `TC-R1-14-54` forbids a field ID in `@prb/application` and in the API module.                                                                                                                                                        |
| P6  | Typed columns and `extra_fields` (design §6.3): a form field with its own column (`dob`, `gender`, `caste`, `domicile_state`, `post`) is not in `extra_fields`. Each other visible value is in `extra_fields` by its field ID. `formValuesOf` makes the full value map again. A unit test shows the round trip.                     | Design §6.3: `extra_fields` is "only for the fields of this drive that do not need a column". 1 source for each value.                                                                                                               |
| P7  | The profile snapshot is the profile view without `aadhaar` and without `completeSections`. No Aadhaar value goes into a drive table, so the redaction list of the audit triggers does not change.                                                                                                                                   | Note of R1-12 for R1-16.                                                                                                                                                                                                             |
| P8  | `withAudit` of `@prb/audit` gets the option `objectId` (from the result of the callback), as the option `newValue` of today.                                                                                                                                                                                                        | TC-R1-16-37 wants the `id` of the new `application` row as the object ID. The `id` exists only after the insert.                                                                                                                     |
| P9  | A database trigger refuses each update of an `application_draft` row whose `submitted_at` is not null. The service checks come first; the trigger is the second guard.                                                                                                                                                              | R1-60 is built at the same time and adds a write to the draft. The lock must hold for a write that does not know `submitted_at`.                                                                                                     |
| P10 | The body of the submit: only the keys `version`, `checklist`, `declaration`, `place`, `language`. Another key gives `400` `bad_request`. `checklist`, `declaration` and `place` that are absent are "not given" (`422`). `language` (`en` or `bn`, default `en`) is the language of the page at the tick.                           | TC-R1-16-21 lets the planner choose 1 way. The declaration record needs the language (L5).                                                                                                                                           |
| P11 | A checklist ID of the body that is not a box of the draft gives `400` `bad_request`. This check needs the drive, so it comes with the checklist check (after the rules), not with the body check.                                                                                                                                   | TC-R1-16-26 (d).                                                                                                                                                                                                                     |
| P12 | `409` `profile_incomplete` keeps the key `missingSections` of the existing code. `409` `not_eligible` of the submit has the key `rules`: the failed rule IDs, then the unknown rule IDs.                                                                                                                                            | The portal reads `missingSections` today.                                                                                                                                                                                            |
| P13 | After the submit, each URL of the application page (`W`, each `?section=`) shows the same submitted page: the confirmation panel, then the read-only answers and files. The portal goes to `?section=submitted` after the `200`.                                                                                                    | TC-R1-16-50 permits it. 1 page is simpler than 5 read-only pages.                                                                                                                                                                    |
| P14 | The preview shows the name, the father's name and the mother's name from the profile in the first group, then the fields of each section, then the files. The address, the contact details and the education of the profile are in the snapshot but not in the preview; 1 text line says that they come from the profile.           | TC-R1-16-12 wants exactly 4 groups. See open question OQ11.                                                                                                                                                                          |
| P15 | The "Edit" link of a preview group is a client link: it calls `requestSettle()` and `router.push`.                                                                                                                                                                                                                                  | TC-R1-16-13 wants the focus on the `h2` of the step. A full page load loses the request.                                                                                                                                             |
| P16 | The alt texts of the photo and the signature are the existing `upload.previewAlt` texts (`Photograph that you uploaded`, `Signature that you uploaded`).                                                                                                                                                                            | The preview uses `FilePreview` of R1-15 with no change.                                                                                                                                                                              |
| P17 | **Replaced by the owner decision of 2026-12-15.** R1-16 adds no column for the R1-60 declarations: the draft column is `application_draft.declarations` of R1-60 (`0010_draft_declarations`); the application column is `application.declarations` (`jsonb`, an object; set with `submitted_at`, in `application_submitted_check`). | R1-60 merged first and stores the declarations in its own column. (Before: the column `application_draft.upload_declarations`, a list, that R1-16 only read; OQ9.)                                                                   |
| P18 | The test resets of `draft-world.ts` (API) and `apply-world.ts` (e2e) also remove each `application` and `summary_outbox` row and restart `application_no_seq`.                                                                                                                                                                      | Each test then starts at `WC24000001`.                                                                                                                                                                                               |
| P19 | TC-R1-16-39 uses no product hook. The test adds, as the superuser, a trigger on `audit_event` that raises an error for the action `application.submitted`, and removes it after the first request.                                                                                                                                  | No test code in the product.                                                                                                                                                                                                         |
| P20 | A fee that the engine cannot give (no fee row) stores `fee` null. R1-18 decides what the payment does then.                                                                                                                                                                                                                         | No payment in this item.                                                                                                                                                                                                             |

## Changes to the test-case file (the lead agent makes them before the build)

| TC                  | Change                                                                                                                                                                                                                                                               | Reason                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Table of codes      | `profile_changed` stays (owner decision OQ6: the checklist digest). `profile_incomplete` has the extra key `missingSections`.                                                                                                                                        | L6, P12.                                                                                                                                                                      |
| TC-R1-16-03         | "The 5 drive files" becomes "each file under `drives/`" (13 files).                                                                                                                                                                                                  | `drives/` has 4 drives and `open-points.json`.                                                                                                                                |
| TC-R1-16-12         | The alt texts are `Photograph that you uploaded` and `Signature that you uploaded`. The first group also shows the father's name and the mother's name.                                                                                                              | P14, P16.                                                                                                                                                                     |
| TC-R1-16-21         | The extra keys give `400` `bad_request`. The accepted case is a second request with `B0`.                                                                                                                                                                            | P10.                                                                                                                                                                          |
| TC-R1-16-25 (d)     | The drive is `t_docs_2024` and the account is `P7` (OBC). The photo, the signature and `document.madhyamik_admit` are checked. `slots` is `["document.caste_cert"]`.                                                                                                 | The document IDs of `files-world.ts`.                                                                                                                                         |
| TC-R1-16-29         | The body is `{"error":"profile_incomplete","missingSections":["address"],"requestId":...}`.                                                                                                                                                                          | P12.                                                                                                                                                                          |
| TC-R1-16-36         | New text: the father's name of the profile changes after the `GET` of the preview. `S` with `B0` gives `200`, and `profile_snapshot` holds the new father's name (the server copy at the submit). `S` with `B0` and `"profileVersion": 7` gives `400` `bad_request`. | L6. **Replaced by the owner decision OQ6 (2026-12-15):** the first text of the test designer is back (`409` `profile_changed`), with the digest in place of `profileVersion`. |
| TC-R1-16-45 (a)     | `400` `bad_request`.                                                                                                                                                                                                                                                 | P10.                                                                                                                                                                          |
| TC-R1-16-51         | The element with the focus is `div#rb-submit-notice` (`tabindex="-1"`); it holds the element with `role="alert"`. The link text is `Edit profile`.                                                                                                                   | The `Notice` component of `@prb/ui` cannot take the focus.                                                                                                                    |
| Fixed values, `D4s` | If `P1` (age 28) is not eligible for `wbp_si_2024` at `T1`, `D4s` uses `P4` (born `1998-06-15`). The builder checks this with `precheckDrive` before the test and writes the result in the PR.                                                                       | The planner did not run the SI rules.                                                                                                                                         |

## File structure

```
packages/drives/
  src/types.ts                         + DeclarationFacts; DriveFacts.previewChecklist, .declaration
  src/limits.ts                        + previewChecklist, declarationItems, declarationTextLength
  src/preview.ts                       NEW  checkPreview
  src/facts.ts                         ROOT_KEYS + 2 keys; calls checkPreview
  src/loader.ts                        reserved section IDs: uploads, preview, submitted
  src/index.ts                         + exports
  test/preview-loader.unit.test.ts     NEW  TC-01, TC-02, P1
packages/repo-tests/
  src/drives-unchanged.test.ts         NEW  TC-03
  src/application-submit-source.test.ts NEW TC-08, TC-59 (static)
packages/audit/
  src/with-audit.ts                    + option objectId (P8)
  test/with-audit-result.test.ts       + P8
packages/db/
  migrations/drive/0010_application_submit.sql   NEW
  src/schema.ts                        ApplicationTable, ApplicationDraftTable: new columns
  test/application-submit-migration.test.ts      NEW  P9, the checks of the columns
  test/*.test.ts (lists of drive migration names) + '0010_application_submit'
packages/eligibility/
  src/standard-fields.ts               NEW  STANDARD_FIELDS, SERVICE_GROUP_CODES (P5)
  src/index.ts                         + exports
packages/application/
  src/number.ts                        NEW  applicationNumberOf, applicationPrefixOf
  src/place.ts                         NEW  parsePlace, PLACE_MAX            (entry ./form)
  src/submit-body.ts                   NEW  parseSubmitBody                  (entry ./form)
  src/checklist.ts                     NEW  checklistOf
  src/declaration.ts                   NEW  declarationOf, DEFAULT_DECLARATION_SETS
  src/record.ts                        NEW  applicationColumnsOf, formValuesOf
  src/view-types.ts, view-schema.ts, view.ts     the new keys of DraftView
  src/form.ts, src/index.ts            + exports
  test/number.unit.test.ts             NEW  TC-06, TC-07
  test/checklist.unit.test.ts          NEW  TC-05
  test/declaration.unit.test.ts        NEW  TC-04 (sets)
  test/submit-body.unit.test.ts, place.unit.test.ts, record.unit.test.ts   NEW
  test/view.unit.test.ts               + the new keys
packages/ui/
  i18n/en.json, bn.json                + the keys of Task 4
  src/styles/portal.css                + 3 rules (Task 8)
  test/i18n-r1-16.test.ts              NEW  TC-04 (texts), TC-19 (bn), TC-58
apps/api/
  src/drives/profile-input.ts          + ProfileSnapshot, profileOf
  src/application/draft.store.ts       + lock columns, lockDraft, markDraftSubmitted
  src/application/application.store.ts NEW  the only file with SQL for the table application
  src/application/snapshot.ts          NEW  parseSnapshot
  src/application/upload-declarations.ts NEW storedUploadDeclarations (L9)  [replaced: not built; see note]
  src/application/application-submit.service.ts  NEW
  src/application/application-draft.service.ts   submitted context, lock of the save
  src/application/application-files.service.ts   lock of the link and the confirm
  src/application/application-draft.controller.ts + POST submit
  src/application/application-draft.module.ts    + the service
  test/submit-world.ts                 NEW
  test/submit.test.ts                  NEW  TC-20, -21, -22, -35, -37, -38, -47, -63
  test/submit-refusals.test.ts         NEW  TC-23 to -31, -36, -39, -44
  test/submit-lock.test.ts             NEW  TC-32, -33, -34, -40, -45
  test/submit-concurrency.test.ts      NEW  TC-41, -42, -43
  test/submit-logs.test.ts             NEW  TC-61
  test/draft-world.ts                  reset (P18)
apps/portal/
  lib/drive-paths.ts                   + PREVIEW_STEP, SUBMITTED_STEP
  lib/candidate-api.client.ts          + submitApplication; application_submitted
  components/apply/steps.ts            preview step, previewOpenOf
  components/apply/ApplyScreen.tsx     preview and submitted branches
  components/apply/useDraftSave.ts     status submitted
  components/apply/upload/UploadStep.tsx  goes to the preview
  components/apply/upload/messages.ts  + application_submitted
  components/apply/preview/notice.ts          NEW  submitNoticeOf
  components/apply/preview/checklistText.ts   NEW
  components/apply/preview/declarationText.ts NEW
  components/apply/preview/PreviewGroups.tsx  NEW
  components/apply/preview/PreviewStep.tsx    NEW
  components/apply/preview/useSubmit.ts       NEW
  components/apply/preview/SubmittedScreen.tsx, SubmittedPanel.tsx  NEW
  test/apply-fixtures.ts               the new keys of the view
  test/preview-steps.test.ts           NEW  TC-09
  test/preview-notice.test.ts          NEW  TC-54
  test/preview-step.test.tsx           NEW  TC-14, -18, -19, -59
  e2e/profile/drives/apply-world.ts    reset (P18)
  e2e/profile/drives/submit-world.ts   NEW
  e2e/profile/drives/preview.spec.ts   NEW  TC-10 to -13, -15, -16, -17
  e2e/profile/drives/submit-flow.spec.ts  NEW  TC-46, -48 to -53, -62
  e2e/profile/drives/submit-a11y.spec.ts  NEW  TC-55, -56, -57
README.md, ROADMAP.md
```

> **Replaced (owner decision of 2026-12-15, R1-60 PR #84).** `upload-declarations.ts` and the
> columns `upload_declarations` are not built: the submit reads `application_draft.declarations`
> of R1-60 with `storedDeclarationsOf` and writes `application.declarations`. See "After R1-60
> (owner decision of 2026-12-15)".

## Commands

```bash
# Unit and integration tests of 1 file
pnpm --filter @prb/drives exec vitest run test/<file>
pnpm --filter @prb/application exec vitest run test/<file>
pnpm --filter @prb/db exec vitest run test/<file>
pnpm --filter @prb/audit exec vitest run test/<file>
pnpm --filter @prb/ui exec vitest run test/<file>
pnpm --filter @prb/repo-tests exec vitest run src/<file>
pnpm --filter api exec vitest run test/<file>
pnpm --filter portal exec vitest run test/<file>

# All tests of a package, with coverage
pnpm --filter <name> test

# e2e of the portal with the profile world. Build first.
pnpm turbo run build --filter=portal
cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project=profile e2e/profile/drives/<spec>

# Static checks
pnpm lint && pnpm typecheck && pnpm format:check
```

A package that another package imports is built before the test of the importer (`pnpm turbo run build --filter=<name>`).

## Task order

```
Task 1 (@prb/drives) ──────────────┐
Task 2 (number, migration, audit) ─┼─> Task 5 (submit) ─> Task 6 (lock, read, races) ─┐
Task 3 (model) <── Task 1 ─────────┘                                                    ├─> Task 10 (e2e) ─> Task 11
Task 4 (texts) ──> Task 7 (steps, client) ─> Task 8 (preview step) ─> Task 9 (wiring) ─┘
```

Tasks 1, 2 and 4 have no shared file: they can run at the same time. Task 3 starts after Task 1. Task 7 starts after Tasks 3 and 4. Tasks 5 and 6 change the same files; do them in order. Tasks 7, 8 and 9 change the same files; do them in order. Tasks 5 to 6 and Tasks 7 to 9 can run at the same time.

---

### Task 1: `@prb/drives`: the keys `previewChecklist` and `declaration`

**Files:**

- Create: `packages/drives/src/preview.ts`, `packages/drives/test/preview-loader.unit.test.ts`, `packages/repo-tests/src/drives-unchanged.test.ts`
- Modify: `packages/drives/src/types.ts`, `limits.ts`, `facts.ts`, `loader.ts`, `index.ts`; each test of `packages/drives/test` that compares a full `DriveFacts` object (add `previewChecklist: null, declaration: null`)

**Interfaces:**

```ts
// types.ts
/** 1 item of the declaration of a drive. */
export interface DeclarationItemFacts {
  id: string;
  en: string;
  bn: string;
}
/** The declaration of a drive. */
export interface DeclarationFacts {
  items: DeclarationItemFacts[];
}
// DriveFacts gets, after `seatMatrix`:
//   /** The boxes of the preview checklist, in order. `null`: the file has no `previewChecklist`. */
//   previewChecklist: string[] | null;
//   /** `null`: the file has no `declaration`. */
//   declaration: DeclarationFacts | null;

// limits.ts: DRIVE_LIMITS gets previewChecklist: 40, declarationItems: 20, declarationTextLength: 2000

// preview.ts
/** The pseudo IDs of a checklist entry that are not form fields. */
export const PREVIEW_PSEUDO_IDS = ['name', 'post'] as const;
/** The 2 upload checks. They are always in the checklist, never in the list of the file. */
export const PREVIEW_UPLOAD_IDS = ['photo', 'signature'] as const;
/** The pattern of the ID of a declaration item. */
export const DECLARATION_ITEM_ID = /^[a-z][a-z0-9_]{0,31}$/;
/** Checks the root keys `previewChecklist` and `declaration`. A key that is absent gives null. */
export function checkPreview(
  root: JsonObject,
  errors: ErrorList,
): { previewChecklist: string[] | null; declaration: DeclarationFacts | null };
```

The checks of `checkPreview` (path, code, params):

| Input                                                                                  | Error                                                                          |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `previewChecklist` is not a list, has 0 entries or more than 40                        | `previewChecklist`, `invalid_value`                                            |
| An entry is not a text                                                                 | `previewChecklist[i]`, `invalid_value`                                         |
| An entry is `photo` or `signature`                                                     | `previewChecklist[i]`, `reserved_id`, `{ id }`                                 |
| An entry is not `name`, not `post` and not the `id` of an entry of `rules.form.fields` | `previewChecklist[i]`, `unknown_field`, `{ field }` (with `echo`)              |
| An entry is equal to an earlier entry                                                  | `previewChecklist[i]`, `duplicate_id`, `{ id }`                                |
| `declaration` is not an object                                                         | `declaration`, `invalid_value`                                                 |
| A key of `declaration` that is not `items`                                             | `unknown_key` (through `checkKeys`)                                            |
| `declaration.items` is absent                                                          | `declaration.items`, `missing`                                                 |
| `declaration.items` is not a list of 1 to 20 entries                                   | `declaration.items`, `invalid_value`                                           |
| An item is not an object                                                               | `declaration.items[i]`, `invalid_value`                                        |
| A key of an item that is not `id`, `en`, `bn`                                          | `unknown_key`                                                                  |
| `id` absent; not a text or not `DECLARATION_ITEM_ID`; equal to an earlier `id`         | `declaration.items[i].id`: `missing`; `invalid_value`; `duplicate_id` `{ id }` |
| `en` or `bn` absent                                                                    | `declaration.items[i].en` (or `.bn`), `missing`                                |
| `en` or `bn` not a text, or with a space at an end                                     | `invalid_value`                                                                |
| `en` or `bn` empty after trim                                                          | `missing_label`                                                                |
| `en` or `bn` longer than 2000 code points                                              | `too_long`, `{ max: 2000 }`                                                    |

The field IDs come from `root.rules.form.fields` (each entry that is an object with a text `id`). When `rules.form.fields` is not a list, the unknown-field check does not run. `checkFacts` adds the 2 keys to `ROOT_KEYS` (after `seatMatrix`), calls `checkPreview(root, errors)` after `checkSeats`, and puts the 2 values into `facts`. In `loader.ts`, `RESERVED_SECTION_ID` becomes `RESERVED_SECTION_IDS = ['uploads', 'preview', 'submitted']`; `checkSectionIds` gives `reserved_id` with `{ id }` for each of them.

- [ ] **Step 1: Write the failing tests** in `preview-loader.unit.test.ts` (the helpers `set`, `load`, `errorsOf`, `err` as in `seat-matrix-loader.unit.test.ts`; the fixture `test/fixtures/minimal.json`, whose only field is `dob`; for the cases with more fields add 2 fields `gender` (`pick_list`) and `class_x_year` (`number`) to the copy).
  - `it('TC-R1-16-01 the new optional lists load', ...)`:
    (a) the fixture with no change: `result.ok` is `true`; `facts.previewChecklist` is `null`; `facts.declaration` is `null`; `result.canonicalText` is equal to the text of `test/fixtures/minimal.canonical.json`; `result.contentHash` is equal to the text of `test/fixtures/minimal.sha256` (trimmed).
    (b) with `previewChecklist: ['dob', 'gender', 'class_x_year']`: `facts.previewChecklist` is `['dob', 'gender', 'class_x_year']` (this order). (The test-case file writes `birth_date`; the fixture names the field `dob`.)
    (c) with `declaration: { items: [{ id: 'a', en: 'First.', bn: 'প্রথম।' }, { id: 'b', en: 'Second.', bn: 'দ্বিতীয়।' }] }`: `facts.declaration` is equal to that object (same order, both languages).
    (d) `previewChecklist: ['name', 'post', 'dob']` loads.
  - `it('TC-R1-16-02 the check refuses a bad checklist or declaration', ...)`: `it.each` with the 7 cases; each `errorsOf(result)` is equal to exactly 1 error:
    (a) `[]` gives `err('previewChecklist', 'invalid_value')`;
    (b) `['xyz']` gives `err('previewChecklist[0]', 'unknown_field', { field: 'xyz' })`;
    (c) `['gender', 'gender']` gives `err('previewChecklist[1]', 'duplicate_id', { id: 'gender' })`;
    (d) `['photo']` gives `err('previewChecklist[0]', 'reserved_id', { id: 'photo' })`;
    (e) an item `{ id: 'a', en: 'First.' }` gives `err('declaration.items[0].bn', 'missing')`;
    (f) an item `{ id: 'a', en: '', bn: 'প্রথম।' }` gives `err('declaration.items[0].en', 'missing_label')`;
    (g) `previewChecklist: 'gender'` gives `err('previewChecklist', 'invalid_value')`.
  - `it('R1-16 P1 a form section cannot have the ID preview or submitted', ...)`: a section `{ id: 'preview', ... }` gives `err('rules.form.sections[<n>].id', 'reserved_id', { id: 'preview' })`; the same for `submitted`; `uploads` stays refused.
  - `it('R1-16 the other limits of the 2 keys', ...)`: 41 entries; 21 items; an item ID `A`; 2 items with the ID `a`; a text of 2001 code points; a key `text` in an item. Each gives the error of the table.
- [ ] **Step 2: Write `packages/repo-tests/src/drives-unchanged.test.ts`.** `it('TC-R1-16-03 the files of drives/ do not change', ...)`: read each file under `drives/` (recursive, sorted); the list of the relative paths is equal to a constant list of 13 paths (`kp_cons_2024/v1.candidates.json`, `kp_cons_2024/v1.json`, `kp_cons_2024/v1.report.json`, the same 3 for `kp_si_2023`, `wbp_cons_2024`, `wbp_si_2024`, and `open-points.json`); the SHA-256 of the bytes of each file is equal to a constant. Compute the 13 constants now, on the unchanged tree (`sha256sum drives/*/* drives/open-points.json`). Do not write a hash by hand. This test passes at once (a guard test).
- [ ] **Step 3: Run and see the failure.**
      Run: `pnpm --filter @prb/drives exec vitest run test/preview-loader.unit.test.ts`
      Expected: FAIL. TC-01 (b), (c), (d) fail with `unknown_key` at `previewChecklist` or `declaration`; TC-02 fails (the errors are `unknown_key`); P1 fails (no error for `preview`).
      Run: `pnpm --filter @prb/repo-tests exec vitest run src/drives-unchanged.test.ts`. Expected: PASS.
- [ ] **Step 4: Commit.** `git commit -m "test(red): TC-R1-16-01, TC-R1-16-02; test(guard): TC-R1-16-03"`
- [ ] **Step 5: Write the code** as "Interfaces" gives it. Export `checkPreview`, `PREVIEW_PSEUDO_IDS`, `PREVIEW_UPLOAD_IDS`, `DECLARATION_ITEM_ID` and the 2 types from `index.ts`. Add `previewChecklist: null, declaration: null` to each full `DriveFacts` object of the existing tests of `packages/drives/test` and of each other package that builds a `DriveFacts` by hand (search: `seatMatrix: null`).
- [ ] **Step 6: Run.** `pnpm --filter @prb/drives test` and `pnpm --filter @prb/repo-tests exec vitest run src/drives-unchanged.test.ts src/drives-files.test.ts`. Expected: PASS. `pnpm typecheck` passes.
- [ ] **Step 7: Commit.** `git commit -m "feat(drives): optional previewChecklist and declaration keys of the drive file"`

---

### Task 2: The application number, the drive migration, the `objectId` option of `withAudit`

**Files:**

- Create: `packages/application/src/number.ts`, `packages/application/test/number.unit.test.ts`, `packages/db/migrations/drive/0010_application_submit.sql`, `packages/db/test/application-submit-migration.test.ts`
- Modify: `packages/application/src/index.ts`, `packages/db/src/schema.ts`, `packages/audit/src/with-audit.ts`, `packages/audit/test/with-audit-result.test.ts`; each test with a full list of the drive migration names (search `'0009_audit_read_index'` in `packages/` and `apps/`): add `'0010_application_submit'` after it

**Interfaces:**

```ts
// packages/application/src/number.ts
/** The length of each application number. */
export const APPLICATION_NUMBER_LENGTH = 8;
export class ApplicationNumberError extends RangeError {
  readonly code = 'application_number_invalid';
}
/**
 * prefix + seq, with '0' between them to a total of 8 characters. Throws ApplicationNumberError
 * when the prefix is not 1 to 7 letters A to Z, when seq is not an integer of 1 or more, or when
 * the result would have more than 8 characters. It never cuts a digit.
 */
export function applicationNumberOf(prefix: string, seq: number): string;
/**
 * The first letter, in upper case, of each of the first 2 parts of the drive code that start with
 * a letter (the parts are divided by '_'): wbp_cons_2024 gives WC, wbp_si_2024 WS, kp_cons_2024 KC.
 * Throws ApplicationNumberError when no part starts with a letter.
 */
export function applicationPrefixOf(driveCode: string): string;

// packages/audit/src/with-audit.ts: WithAuditOptions<T> gets
//   /** The object_id of the audit_event row, made from the result of fn. When it is given,
//    *  context.objectId is not used. '' gives no value (SQL null). */
//   objectId?: (result: T) => string;
```

`0010_application_submit.sql` (the content as built). The build first removed 2 checks of the
first text of this plan (commit fe5fb93). Review fix 6 of PR #83:

- The foreign key `application_draft_application_id_fkey` from `application_draft.application_id`
  to `application (id)` is back (`23503`). The test fixtures changed, not the check: the tests of
  R1-03 and R1-42 that `TRUNCATE` `application` name `application_draft` in the same statement,
  and the tests that turn off the triggers of `application` use `disable trigger user` (the
  system triggers of a foreign key can be turned off only by a superuser).
- The check "a row with the state `'submitted'` has `submitted_at`" is **not** back.
  `application_submitted_check` reads `submitted_at`, and a row with `submitted_at` needs a
  `candidate_id` (the first text of this plan had this too). With both rules, a row with the state
  `'submitted'` can never lose its candidate. R1-04 permits that: TC-R1-04-26, -36, -37, -53 and
  -55 release or move the candidate of a row with the state `'submitted'` (10 tests of
  `@prb/summary`). New fixture columns are not enough for these tests: they must use other rows or
  other states, which changes the R1-04 test cases. See "Design conflicts", point 5.

> **Replaced (owner decision of 2026-12-15, R1-60 PR #84).** The columns `upload_declarations` of
> `application` and `application_draft` below (SQL and schema) are not built: the migration is
> `0011_application_submit.sql`, the draft column is `application_draft.declarations` of R1-60 and
> the application column is `application.declarations`. See "After R1-60 (owner decision of
> 2026-12-15)". The text below stays as planned.

```sql
-- R1-16 (lead decision L5): the final submit. 1 sequence for the application numbers of this
-- drive (gaps are permitted), the submit columns of application, and the lock of a draft.
create sequence application_no_seq as bigint start with 1 increment by 1 no cycle;
revoke all on sequence application_no_seq from public, prb_app;
grant usage on sequence application_no_seq to prb_app;

alter table application
  add column config_version      integer,
  add column rules_version       text,
  add column profile_snapshot    jsonb,
  add column place               text,
  add column declaration         jsonb,
  add column checklist           jsonb,
  add column upload_declarations jsonb,
  add column submitted_at        timestamptz,
  add constraint application_config_version_check check (config_version >= 1),
  add constraint application_profile_snapshot_check check (jsonb_typeof(profile_snapshot) = 'object'),
  add constraint application_place_check check (place <> '' and char_length(place) <= 50),
  add constraint application_declaration_check check (jsonb_typeof(declaration) = 'object'),
  add constraint application_checklist_check check (jsonb_typeof(checklist) = 'array'),
  add constraint application_upload_declarations_check
    check (jsonb_typeof(upload_declarations) = 'array'),
  -- The submit sets the state 'submitted', submitted_at and each submit column together. A
  -- later state keeps submitted_at.
  add constraint application_submitted_check check (
    (state is distinct from 'submitted' or submitted_at is not null)
    and (submitted_at is null
      or (candidate_id is not null and config_version is not null and rules_version is not null
        and profile_snapshot is not null and place is not null and declaration is not null
        and checklist is not null)));

alter table application_draft
  add column submitted_at        timestamptz,
  add column application_id      bigint,
  add column upload_declarations jsonb,
  -- The submit sets application_id in the transaction of the insert of the application row.
  add constraint application_draft_application_id_fkey
    foreign key (application_id) references application (id),
  add constraint application_draft_application_id_key unique (application_id),
  add constraint application_draft_submitted_check
    check ((submitted_at is null) = (application_id is null)),
  add constraint application_draft_upload_declarations_check
    check (jsonb_typeof(upload_declarations) = 'array');

-- The second guard of the lock (planner decision P9): no update of a submitted draft.
create function application_draft_lock() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.submitted_at is not null then
    raise exception 'application_submitted' using errcode = '23514',
      constraint = 'application_draft_lock';
  end if;
  return new;
end $$;
create trigger application_draft_lock before update on application_draft
  for each row execute function application_draft_lock();
revoke all on function application_draft_lock() from public;
```

A check with a null value passes in PostgreSQL, so the old rows stay valid. The file has no `lpad(` (TC-R1-16-08).

```ts
// packages/db/src/schema.ts
// ApplicationTable gets:
//   config_version: number | null;
//   rules_version: string | null;
//   profile_snapshot: ColumnType<Record<string, unknown> | null, string | null | undefined, never>;
//   place: string | null;
//   declaration: ColumnType<Record<string, unknown> | null, string | null | undefined, never>;
//   checklist: ColumnType<unknown[] | null, string | null | undefined, never>;
//   upload_declarations: ColumnType<unknown[] | null, string | null | undefined, never>;
//   submitted_at: ColumnType<Date | null, Date | null | undefined, never>;
// ApplicationDraftTable gets:
//   submitted_at: ColumnType<Date | null, never, Date>;
//   application_id: ColumnType<string | null, never, string>;
//   upload_declarations: ColumnType<unknown[] | null, never, never>;
```

- [ ] **Step 1: Write the failing tests.**
  - `number.unit.test.ts`:
    - `it('TC-R1-16-06 normal numbers', ...)`: `applicationNumberOf('WC', 2024, 1)` is `'WC24000001'`; `('WC', 2024, 123)` is `'WC24000123'`; `('WS', 2024, 7)` is `'WS24000007'`; `('KC', 2024, 123456)` is `'KC24123456'`; `('KS', 2023, 42)` is `'KS23000042'`; each result has the length 10. `driveYearOf({ opensAt })` gives the year of `opensAt` as written (OQ1 (c)).
    - `it('TC-R1-16-07 boundaries: no cut, no bad input', ...)`: `('WC', 2024, 999999)` is `'WC24999999'`. `('WC', 2024, 1000000)` is `'WC241000000'` (a larger value makes a longer number). A bad prefix, a year that is not an integer of 4 digits, or a `seq` that is not a safe integer of 1 or more throws an `ApplicationNumberError` whose `code` is `'application_number_invalid'`; so does `driveYearOf` for an `opensAt` that does not start with a year of 4 digits (OQ1 (c)).
    - `it('R1-16 L3 the prefix of a drive code', ...)`: `applicationPrefixOf('wbp_cons_2024')` is `'WC'`; `'wbp_si_2024'` gives `'WS'`; `'kp_cons_2024'` gives `'KC'`; `'kp_si_2023'` gives `'KS'`; `'t_docs_2024'` gives `'TD'`; `'test'` gives `'T'`; `'x_2024'` gives `'X'`; `'_'` and `''` throw `ApplicationNumberError`.
  - `application-submit-migration.test.ts` (the world, `withLogin`, `withAdmin`, `withTestActor`, `sqlState` and `historyOf` as in `application-file-migration.test.ts`; the drive `drive_a`, with 1 draft row and 1 `application` row with `state` `'draft'` that exist before the check):
    - `it('R1-16 L5 the migration 0010 is in the history after 0009', ...)`.
    - `it('R1-16 L5 prb_app can take a number and cannot set the sequence', ...)`: as `prb_app`, `select nextval('application_no_seq')` gives `1` then `2`; `select setval('application_no_seq', 1)` fails with SQLSTATE `42501`.
    - `it('R1-16 L5 a submitted application needs each submit column', ...)`: as `prb_app` in `withTestActor`, an insert with `submitted_at` set and no `place` (or no other submit column) fails with `23514` and the constraint `application_submitted_check`; a row with no `submitted_at` needs no submit column; with each column it passes; a `place` of 51 characters fails with `application_place_check`; a `place` of 50 Bengali code points passes; `checklist` `'{}'` fails with `application_checklist_check`.
    - `it('R1-16 L5 the lock columns of a draft go together', ...)`: an update that sets only `submitted_at` fails with `application_draft_submitted_check`; an update with an `application_id` that is not a row of `application` fails with `23503` (`application_draft_application_id_fkey`, review fix 6); an update with `submitted_at` and `application_id` of a row of `application` passes; a second draft with the same `application_id` fails with `23505`.
    - `it('R1-16 P9 no update of a submitted draft', ...)`: after the mark, `update application_draft set version = version + 1` as `prb_app` and as the superuser fails with `23514` and the constraint name `application_draft_lock`; a draft that is not submitted updates.
    - `it('R1-16 the audit triggers are complete', ...)`: `select * from audit_trigger_problems()` gives 0 rows; the insert of the application and the update of the draft each gave 1 `audit_change` row.
  - `with-audit-result.test.ts`: `it('R1-16 P8 the object ID of the event can come from the result', ...)`: `withAudit(db, { ...context, objectId: 'before' }, async () => ({ id: '42' }), { objectId: (r) => r.id })` writes 1 `audit_event` row with `object_id` `'42'`; with no option the row has `'before'`; an option that returns `''` gives null; an option that throws rolls back the transaction (0 rows).
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/application exec vitest run test/number.unit.test.ts`. Expected: FAIL, "Cannot find module '../src/number.js'".
      Run: `pnpm --filter @prb/db exec vitest run test/application-submit-migration.test.ts`. Expected: FAIL, the history has no `0010_application_submit`.
      Run: `pnpm --filter @prb/audit exec vitest run test/with-audit-result.test.ts`. Expected: FAIL, `object_id` is `'before'`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-06, TC-R1-16-07, migration 0010, withAudit objectId"`
- [ ] **Step 4: Write the code.** `number.ts` (the prefix pattern is `/^[A-Z]{1,7}$/`; `Number.isSafeInteger(seq) && seq >= 1`; the digits are `String(seq)`; throw when `prefix.length + digits.length > 8`; else `prefix + digits.padStart(8 - prefix.length, '0')`). Export the 4 names from `packages/application/src/index.ts`. Write the migration file and the schema types. In `with-audit.ts`, after `fn`, `const objectId = options.objectId === undefined ? event.objectId : text(options.objectId(result));` and use it in the insert. Add the migration name to each list.
- [ ] **Step 5: Run.** `pnpm --filter @prb/application test`, `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat: application number function, drive migration 0010, objectId option of withAudit"`

---

### Task 3: The model in `@prb/eligibility` and `@prb/application`

**Files:**

- Create: `packages/eligibility/src/standard-fields.ts`; in `packages/application/src`: `place.ts`, `submit-body.ts`, `checklist.ts`, `declaration.ts`, `record.ts`; in `packages/application/test`: `place.unit.test.ts`, `submit-body.unit.test.ts`, `checklist.unit.test.ts`, `declaration.unit.test.ts`, `record.unit.test.ts`
- Modify: `packages/eligibility/src/index.ts`; `packages/application/src/view-types.ts`, `view-schema.ts`, `view.ts`, `form.ts`, `index.ts`; `packages/application/test/view.unit.test.ts`; `apps/api/test/draft-start.test.ts` (the full view of line 83 gets the new keys); `apps/portal/test/apply-fixtures.ts` (the new keys)

**Interfaces:**

```ts
// packages/eligibility/src/standard-fields.ts
/** The field IDs of the drive forms that the application record reads (R1-16). */
export const STANDARD_FIELDS = {
  post: 'post_option',
  paperLanguage: 'paper_language',
  serviceGroup: 'service_group',
  msp: 'msp',
} as const;
/** The option codes of the field serviceGroup that have a typed column. */
export const SERVICE_GROUP_CODES = {
  exServiceman: 'E',
  homeGuard: 'H',
  civicVolunteer: 'C',
} as const;

// packages/application/src/place.ts (entry ./form; no import)
export const PLACE_MAX = 50;
export type PlaceResult =
  | { ok: true; place: string }
  | { ok: false; code: 'place_required' | 'place_too_long' | 'place_invalid' };
/**
 * The place of the declaration: NFC, then trim. Not a text, or empty: place_required. A control
 * character (\p{Cc}): place_invalid. More than 50 code points: place_too_long.
 */
export function parsePlace(value: unknown): PlaceResult;

// packages/application/src/submit-body.ts (entry ./form)
export interface SubmitBody {
  version: number;
  /** The ticked boxes, each 1 time, in the order of the body. Absent: []. */
  checklist: string[];
  /** Absent: false. */
  declaration: boolean;
  /** Absent: undefined. */
  place: string | undefined;
  /** Absent: 'en'. */
  language: 'en' | 'bn';
}
/**
 * null: not a plain object; a key that is not version, checklist, declaration, place, language;
 * version absent or not an integer from 1 to 2147483647; checklist not a list, with more than 64
 * entries, or with an entry that does not match /^[a-z][a-z0-9_]{0,63}$/; declaration not a
 * boolean; place not a text; language not 'en' or 'bn'.
 */
export function parseSubmitBody(body: unknown): SubmitBody | null;

// packages/application/src/view-types.ts (types only)
export interface ChecklistItem {
  /** The ID of the box in the body: 'name', a field ID, 'post', 'photo' or 'signature'. */
  id: string;
  kind: 'name' | 'field' | 'post' | 'photo' | 'signature';
  /** The form field of the value. null for name, photo and signature. */
  fieldId: string | null;
}
export interface DeclarationItemView {
  id: string;
  /** null: the text is the portal text `declaration.<set>.<id>`. */
  text: { en: string; bn: string } | null;
  /** The yes/no field that chooses the wording (R1-61). Always null in R1-16. */
  choiceField: string | null;
}
export interface DeclarationView {
  source: 'drive' | 'default';
  set: 'drive' | 'constable2024' | 'si2024';
  items: DeclarationItemView[];
}
// DraftView changes:
//   state: 'draft' | 'submitted';
//   /** null for a draft. */
//   applicationNo: string | null;
//   /** ISO. null for a draft. */
//   submittedAt: string | null;
//   /** null for a draft. */
//   place: string | null;
//   applicant: { name: string; fatherName: string | null; motherName: string | null };
//   checklist: ChecklistItem[];
//   declaration: DeclarationView;

// packages/application/src/checklist.ts (main entry; imports @prb/eligibility)
/**
 * The boxes of the preview checklist. The list of the drive, or the default list: name, the birth
 * date field of the age rule, PROFILE_FIELDS.gender, .category, .domicile, post. A field entry
 * gives a box only when the form has the field and the field is visible. `post` gives a box only
 * when STANDARD_FIELDS.post is a visible field. Then photo and signature, always.
 */
export function checklistOf(input: {
  previewChecklist: readonly string[] | null;
  rules: RuleConfig;
  visibleFields: readonly string[];
}): ChecklistItem[];

// packages/application/src/declaration.ts (main entry)
export const DEFAULT_DECLARATION_SETS = {
  constable2024: ['a', 'b', 'c', 'd', 'e'],
  si2024: ['a', 'b', 'c', 'd', 'e', 'f'],
} as const;
/**
 * The declaration of a drive: the items of the drive file (source 'drive', set 'drive', each with
 * its text), else the default set (source 'default', text null): si2024 when the form has the
 * field STANDARD_FIELDS.paperLanguage, else constable2024. choiceField is null.
 */
export function declarationOf(
  facts: Pick<DriveFacts, 'declaration'>,
  rules: RuleConfig,
): DeclarationView;

// packages/application/src/record.ts (main entry)
export interface ApplicationColumns {
  /** YYYY-MM-DD. */
  dob: string | null;
  gender: string | null;
  caste: string | null;
  domicileState: string | null;
  post: string | null;
  isExServiceman: boolean;
  isCivicVolunteer: boolean;
  isHomeGuard: boolean;
  isMsp: boolean;
  /** Rupees with 2 decimals, for example '170.00'. null: the engine gave no fee row (P20). */
  fee: string | null;
  /** Each other value, by field ID, in the field order of the form. */
  extraFields: Record<string, DraftValue>;
}
/** The typed columns and extra_fields of the visible values of a draft (P6). */
export function applicationColumnsOf(
  rules: RuleConfig,
  effective: DraftValues,
  fee: CandidateFee,
): ApplicationColumns;
/** The values by field ID again, in the field order of the form. */
export function formValuesOf(
  rules: RuleConfig,
  columns: Pick<
    ApplicationColumns,
    'dob' | 'gender' | 'caste' | 'domicileState' | 'post' | 'extraFields'
  >,
): DraftValues;

// packages/application/src/view.ts: the input of buildDraftView gets
//   applicant: { name: string; fatherName: string | null; motherName: string | null };
//   /** With it, the view has the state 'submitted'. */
//   submitted?: { applicationNo: string; submittedAt: Date; place: string };
```

The column of a field (P6): the field `rules.age.birthDateField` gives `dob`; `PROFILE_FIELDS.gender` gives `gender`; `PROFILE_FIELDS.category` gives `caste`; `PROFILE_FIELDS.domicile` gives `domicileState`; `STANDARD_FIELDS.post` gives `post`. Only a text value goes to a column; a field that the form does not have gives null. `isExServiceman`, `isHomeGuard` and `isCivicVolunteer` are true when the value of `STANDARD_FIELDS.serviceGroup` is the code of `SERVICE_GROUP_CODES`; `isMsp` is true when the value of `STANDARD_FIELDS.msp` is `true`. These 2 fields stay in `extraFields` (the flags are a second form of them for filters). `fee`: `'rowId' in fee ? (fee.online / 100).toFixed(2) : null`.

`buildDraftView` computes `checklist` with `checklistOf({ previewChecklist: facts.previewChecklist, rules, visibleFields: result.visibleFields })` and `declaration` with `declarationOf(facts, rules)`. `view-schema.ts` gets the new keys (`state: z.enum(['draft', 'submitted'])`, `applicationNo: z.string().nullable()`, `submittedAt` an ISO date-time or null, `place: z.string().nullable()`, `applicant`, `checklist` with the `kind` enum, `declaration` with the 2 enums). `form.ts` exports `parsePlace`, `PLACE_MAX`, `PlaceResult`, `parseSubmitBody`, `SubmitBody` and the 3 new types. `index.ts` exports `checklistOf`, `declarationOf`, `DEFAULT_DECLARATION_SETS`, `applicationColumnsOf`, `formValuesOf`, `ApplicationColumns`.

- [ ] **Step 1: Write the failing tests** (the drives come from `test/support/drives.ts`: `repoDrive`, `editedDrive`, `profileOf`, `svcH`, `EDU_W`).
  - `checklist.unit.test.ts`: `it('TC-R1-16-05 default checklist and the list from the drive', ...)`. The visible fields come from `effectiveValues(rules, values, profile).result.visibleFields`. The test reads the IDs with `.map((item) => item.id)`.
    (a) `repoDrive('wbp_cons_2024')`, `previewChecklist` null: `['name', 'birth_date', 'gender', 'category', 'domicile_state', 'photo', 'signature']`; the kinds are `name`, `field` (4 times), `photo`, `signature`; `fieldId` is null for `name`, `photo`, `signature`.
    (b) `repoDrive('wbp_si_2024')` with a value for the post field: the 5 of (a), then `post` (kind `post`, `fieldId` `'post_option'`), then `photo`, `signature`.
    (c) `editedDrive('wbp_cons_2024', ...)` with `previewChecklist: ['birth_date', 'class_x_year']`: `['birth_date', 'class_x_year', 'photo', 'signature']`.
    (d) an edited copy of `wbp_si_2024` where the post field has a `showIf` that is false for the values: as (a), no `post`.
    (e) a list `['name', 'msp_from']` with `msp` false: `['name', 'photo', 'signature']` (a hidden field has no box).
  - `declaration.unit.test.ts`: `it('TC-R1-16-04 the declaration set of each drive', ...)`: `declarationOf` of `wbp_cons_2024` and `kp_cons_2024`: `source` `'default'`, `set` `'constable2024'`, item IDs `a` to `e`, each `text` null and `choiceField` null. `wbp_si_2024` and `kp_si_2023`: `set` `'si2024'`, item IDs `a` to `f`. A drive with `declaration.items` of 2 items: `source` `'drive'`, `set` `'drive'`, the 2 items with their texts in order.
  - `place.unit.test.ts`: `it('TC-R1-16-28 the place rules', ...)`: `''`, `'   '`, `undefined`, `7` give `place_required`; 50 `A` gives `{ ok: true, place }` with 50 `A`; 51 `A` gives `place_too_long`; `'  কলকাতা  '` gives the place `'কলকাতা'`; a Bengali text of 50 code points in NFD that has 49 in NFC (build it with `.normalize('NFD')` and assert both counts in the test) gives ok and the NFC text; `'Kol\u0000kata'` and `'a\u007fb'` give `place_invalid`; 50 emoji (100 UTF-16 units) give ok.
  - `submit-body.unit.test.ts`: `it('TC-R1-16-21 the body of a submit', ...)`: `B0` gives the body with `language` `'en'`; `B0` plus `name`, `values`, `applicationNo`, `candidateId` or `profileVersion` gives null; no `version` gives null; `version` `0`, `1.5`, `'4'` give null. `it('TC-R1-16-26 the checklist of the body', ...)`: `['gender', 'gender']` gives `['gender']`; `[]` and an absent key give `[]`; `'gender'`, `[7]`, `['Gender']`, a list of 65 entries give null. `it('TC-R1-16-27 the declaration of the body', ...)`: `false` and absent give `false`; `'true'` and `1` give null. `place` `7` gives null; `language` `'hi'` gives null; `'bn'` gives `'bn'`.
  - `record.unit.test.ts`: `it('R1-16 P6 the typed columns of wbp_cons_2024', ...)`: with the profile of `P1`, `svcH(3, 0, 0)` and `EDU_W`: `dob` `'1995-06-15'`, `gender` `'M'`, `caste` `'G'`, `domicileState` `'36'`, `post` null, `isHomeGuard` true, the other 3 flags false, `fee` a text that matches `/^\d+\.\d{2}$/`; `extraFields` has `service_years` `3` and has no key `gender`, `category`, `birth_date` or `domicile_state`. `it('R1-16 P6 the round trip', ...)`: for `wbp_cons_2024` and `wbp_si_2024`, `formValuesOf(rules, applicationColumnsOf(rules, effective, fee))` is equal to `effective` (`toStrictEqual`, and the same key order). `it('R1-16 P20 no fee row gives a null fee', ...)`.
  - `view.unit.test.ts`: the full view of the existing test gets `applicationNo: null, submittedAt: null, place: null, applicant, checklist, declaration`. New: `it('TC-R1-16-34 the submitted view', ...)`: with `submitted: { applicationNo: 'WC24000001', submittedAt: new Date('2024-03-10T06:30:00.000Z'), place: 'Kolkata' }` the view has `state` `'submitted'`, `applicationNo` `'WC24000001'`, `submittedAt` `'2024-03-10T06:30:00.000Z'`, `place` `'Kolkata'`; `parseDraftView(JSON.parse(JSON.stringify(view)))` is equal to the view; a view with `state` `'paid'` gives null.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/application exec vitest run test/checklist.unit.test.ts test/declaration.unit.test.ts test/place.unit.test.ts test/submit-body.unit.test.ts test/record.unit.test.ts test/view.unit.test.ts`
      Expected: FAIL. The 5 new files fail with "Cannot find module"; `view.unit.test.ts` fails because the view has no key `applicationNo`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-04 (sets), TC-R1-16-05, place, submit body, typed columns, submitted view"`
- [ ] **Step 4: Write the code** as "Interfaces" gives it. No source file of `packages/application/src` contains a field ID: use `STANDARD_FIELDS`, `PROFILE_FIELDS` and `rules.age?.birthDateField`. `place.ts` and `submit-body.ts` import nothing outside `./own.js`. In `apps/api`, give `buildDraftView` a temporary `applicant` (`{ name: account.name, fatherName: null, motherName: null }`) so that the package compiles; Task 5 gives the real values.
- [ ] **Step 5: Run.** `pnpm --filter @prb/eligibility test`, `pnpm --filter @prb/application test`, `pnpm --filter @prb/repo-tests exec vitest run src/application-draft-source.test.ts`, `pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(application): checklist, declaration set, place, submit body, typed columns, submitted view"`

---

### Task 4: The texts in `packages/ui/i18n`

**Files:**

- Create: `packages/ui/test/i18n-r1-16.test.ts`
- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`

**Interfaces:** new keys, at the end of each file, in this order. The Bengali values are drafts for the Bengali reader of the Board.

| Key                           | en                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | bn (draft)                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview.editGroup`           | `Edit {group}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `{group} সম্পাদনা করুন`                                                                                                                                                                                                                                                                                                                                                             |
| `preview.profileNote`         | `Your address, contact details and education come from your profile as they are when you submit.`                                                                                                                                                                                                                                                                                                                                                                                                              | `আপনার ঠিকানা, যোগাযোগের বিবরণ ও শিক্ষাগত তথ্য জমা দেওয়ার সময় আপনার প্রোফাইলে যেমন থাকবে তেমনই নেওয়া হবে।`                                                                                                                                                                                                                                                                           |
| `preview.fileUploaded`        | `Uploaded, {size}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `আপলোড হয়েছে, {size}`                                                                                                                                                                                                                                                                                                                                                             |
| `preview.checklist.legend`    | `Checklist`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `যাচাই তালিকা`                                                                                                                                                                                                                                                                                                                                                                    |
| `preview.checklist.lead`      | `Before proceeding further, carefully go through the below checklist and confirm accordingly. If you find any mismatch, go to the previous step and correct the data.`                                                                                                                                                                                                                                                                                                                                         | `এগিয়ে যাওয়ার আগে নিচের যাচাই তালিকাটি মন দিয়ে পড়ুন এবং সেই অনুযায়ী নিশ্চিত করুন। কোনো অমিল পেলে আগের ধাপে গিয়ে তথ্য ঠিক করুন।`                                                                                                                                                                                                                                                         |
| `preview.check.name`          | `My name is {value}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `আমার নাম {value}`                                                                                                                                                                                                                                                                                                                                                                |
| `preview.check.field`         | `My {label} is {value}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `আমার {label}: {value}`                                                                                                                                                                                                                                                                                                                                                           |
| `preview.check.post`          | `My post is {value}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `আমার পদ: {value}`                                                                                                                                                                                                                                                                                                                                                                |
| `preview.check.photo`         | `I have checked my uploaded and cropped photo`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `আমি আমার আপলোড ও ক্রপ করা ছবি যাচাই করেছি`                                                                                                                                                                                                                                                                                                                                        |
| `preview.check.signature`     | `I have checked my uploaded and cropped signature`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `আমি আমার আপলোড ও ক্রপ করা স্বাক্ষর যাচাই করেছি`                                                                                                                                                                                                                                                                                                                                     |
| `preview.declaration.title`   | `Declaration`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ঘোষণা`                                                                                                                                                                                                                                                                                                                                                                           |
| `preview.declaration.agree`   | `I agree to the declaration above.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `আমি উপরের ঘোষণায় সম্মত।`                                                                                                                                                                                                                                                                                                                                                          |
| `preview.place`               | `Place`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `স্থান`                                                                                                                                                                                                                                                                                                                                                                            |
| `preview.lockNote`            | `After you submit, you cannot change this application.`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `জমা দেওয়ার পরে আপনি এই আবেদন পরিবর্তন করতে পারবেন না।`                                                                                                                                                                                                                                                                                                                            |
| `preview.submit`              | `Submit application`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `আবেদন জমা দিন`                                                                                                                                                                                                                                                                                                                                                                   |
| `preview.error.checklist`     | `Tick each box of the checklist.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `যাচাই তালিকার প্রতিটি ঘরে টিক দিন।`                                                                                                                                                                                                                                                                                                                                               |
| `preview.error.declaration`   | `Tick the declaration.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `ঘোষণায় টিক দিন।`                                                                                                                                                                                                                                                                                                                                                                 |
| `preview.error.place`         | `Enter the place.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `স্থান লিখুন।`                                                                                                                                                                                                                                                                                                                                                                      |
| `preview.error.placeLong`     | `Enter a place of {max} characters or fewer.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `{max} বা তার কম অক্ষরে স্থান লিখুন।`                                                                                                                                                                                                                                                                                                                                                |
| `preview.error.placeInvalid`  | `Remove the characters that are not allowed from the place.`                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `স্থান থেকে অননুমোদিত অক্ষর সরান।`                                                                                                                                                                                                                                                                                                                                                   |
| `submit.error.profile`        | `Complete your profile before you submit. Missing: {sections}.`                                                                                                                                                                                                                                                                                                                                                                                                                                                | `জমা দেওয়ার আগে আপনার প্রোফাইল সম্পূর্ণ করুন। বাকি আছে: {sections}।`                                                                                                                                                                                                                                                                                                                   |
| `submit.error.sections`       | `Complete these steps before you submit: {steps}.`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `জমা দেওয়ার আগে এই ধাপগুলি সম্পূর্ণ করুন: {steps}।`                                                                                                                                                                                                                                                                                                                                    |
| `submit.error.uploads`        | `Add these files before you submit: {files}.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `জমা দেওয়ার আগে এই ফাইলগুলি যোগ করুন: {files}।`                                                                                                                                                                                                                                                                                                                                     |
| `submit.error.notEligible`    | `You do not meet the rules of this advertisement now. See the eligibility check on this page.`                                                                                                                                                                                                                                                                                                                                                                                                                 | `আপনি এখন এই বিজ্ঞপ্তির নিয়ম পূরণ করছেন না। এই পাতার যোগ্যতা যাচাই দেখুন।`                                                                                                                                                                                                                                                                                                             |
| `submit.error.failed`         | `We could not submit your application. Try again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `আমরা আপনার আবেদন জমা দিতে পারিনি। আবার চেষ্টা করুন।`                                                                                                                                                                                                                                                                                                                               |
| `submit.locked`               | `You submitted this application. You cannot change it.`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `আপনি এই আবেদন জমা দিয়েছেন। আপনি এটি পরিবর্তন করতে পারবেন না।`                                                                                                                                                                                                                                                                                                                     |
| `submitted.title`             | `Application submitted`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `আবেদন জমা হয়েছে`                                                                                                                                                                                                                                                                                                                                                                 |
| `submitted.number`            | `Application number`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `আবেদন নম্বর`                                                                                                                                                                                                                                                                                                                                                                      |
| `submitted.on`                | `Submitted on {date}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `জমা দেওয়ার সময়: {date}`                                                                                                                                                                                                                                                                                                                                                          |
| `submitted.pay`               | `Pay the fee`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ফি দিন`                                                                                                                                                                                                                                                                                                                                                                          |
| `submitted.payNote`           | `Payment is not open yet.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `ফি দেওয়া এখনও চালু হয়নি।`                                                                                                                                                                                                                                                                                                                                                         |
| `declaration.constable2024.a` | `I possess all the Essential Qualifications for the post.`                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `এই পদের জন্য প্রয়োজনীয় সমস্ত আবশ্যিক যোগ্যতা আমার আছে।`                                                                                                                                                                                                                                                                                                                               |
| `declaration.constable2024.b` | `I solemnly declare that all statements made in this application form are true, complete and correct to the best of my knowledge and belief. In the event of any information being found suppressed / false or incorrect or if my ineligibility is detected before during or after the test and medical examination, my candidature / appointment will stand cancelled and my claim to recruitment will stand forfeited. I also declare that I have submitted no other application form for this examination.` | `আমি সত্যনিষ্ঠভাবে ঘোষণা করছি যে এই আবেদনপত্রে দেওয়া সমস্ত বিবরণ আমার জ্ঞান ও বিশ্বাস অনুযায়ী সত্য, সম্পূর্ণ ও সঠিক। কোনো তথ্য গোপন করা, মিথ্যা বা ভুল বলে প্রমাণিত হলে, অথবা পরীক্ষা ও স্বাস্থ্য পরীক্ষার আগে, চলাকালীন বা পরে আমার অযোগ্যতা ধরা পড়লে, আমার প্রার্থীপদ / নিয়োগ বাতিল হবে এবং নিয়োগের উপর আমার দাবি বাজেয়াপ্ত হবে। আমি আরও ঘোষণা করছি যে এই পরীক্ষার জন্য আমি অন্য কোনো আবেদনপত্র জমা দিইনি।` |
| `declaration.constable2024.c` | `I have never been debarred from any examination conducted by any Service Commission / Recruitment Board of the Government of West Bengal.`                                                                                                                                                                                                                                                                                                                                                                    | `পশ্চিমবঙ্গ সরকারের কোনো সার্ভিস কমিশন / রিক্রুটমেন্ট বোর্ড পরিচালিত কোনো পরীক্ষা থেকে আমাকে কখনও বহিষ্কার করা হয়নি।`                                                                                                                                                                                                                                                                      |
| `declaration.constable2024.d` | `I have / have not been subjected to a criminal investigation involving moral turpitude.`                                                                                                                                                                                                                                                                                                                                                                                                                      | `নৈতিক স্খলনজনিত কোনো ফৌজদারি তদন্তের সম্মুখীন আমি হয়েছি / হইনি।`                                                                                                                                                                                                                                                                                                                     |
| `declaration.constable2024.e` | `I shall submit the No Objection Certificate from the Head of the Office / Disciplinary Authority if shortlisted for interview (applicable only for the candidates in Government service).`                                                                                                                                                                                                                                                                                                                    | `সাক্ষাৎকারের জন্য নির্বাচিত হলে আমি অফিস প্রধান / শৃঙ্খলা রক্ষাকারী কর্তৃপক্ষের অনাপত্তি শংসাপত্র জমা দেব (শুধুমাত্র সরকারি চাকরিতে থাকা প্রার্থীদের জন্য প্রযোজ্য)।`                                                                                                                                                                                                                                |
| `declaration.si2024.a`        | the same as `declaration.constable2024.a`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | the same                                                                                                                                                                                                                                                                                                                                                                          |
| `declaration.si2024.b`        | the text of `declaration.constable2024.b` with `after the tests and medical examination` in place of `after the test and medical examination`                                                                                                                                                                                                                                                                                                                                                                  | the same `bn` text as `constable2024.b`                                                                                                                                                                                                                                                                                                                                           |
| `declaration.si2024.c`        | the same as `declaration.constable2024.c`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | the same                                                                                                                                                                                                                                                                                                                                                                          |
| `declaration.si2024.d`        | `I have not been subjected to a criminal investigation involving moral turpitude.`                                                                                                                                                                                                                                                                                                                                                                                                                             | `নৈতিক স্খলনজনিত কোনো ফৌজদারি তদন্তের সম্মুখীন আমি হইনি।`                                                                                                                                                                                                                                                                                                                             |
| `declaration.si2024.e`        | `I shall submit the No Objection Certificate from the Head of the Office / Disciplinary Authority if shortlisted for Personality Test. (applicable only for candidates in Government service)`                                                                                                                                                                                                                                                                                                                 | `ব্যক্তিত্ব পরীক্ষার জন্য নির্বাচিত হলে আমি অফিস প্রধান / শৃঙ্খলা রক্ষাকারী কর্তৃপক্ষের অনাপত্তি শংসাপত্র জমা দেব। (শুধুমাত্র সরকারি চাকরিতে থাকা প্রার্থীদের জন্য প্রযোজ্য)`                                                                                                                                                                                                                            |
| `declaration.si2024.f`        | `I have carefully exercised the language option for Final Combined Competitive Examination and shall under no circumstances request for change.`                                                                                                                                                                                                                                                                                                                                                               | `চূড়ান্ত সম্মিলিত প্রতিযোগিতামূলক পরীক্ষার ভাষার বিকল্প আমি সতর্কভাবে বেছে নিয়েছি এবং কোনো অবস্থাতেই তা পরিবর্তনের অনুরোধ করব না।`                                                                                                                                                                                                                                                           |

Write each `si2024` value in full in the JSON files (a key does not refer to another key). The existing keys that the item uses with no change: `apply.step.preview`, `apply.closed`, `apply.changed`, `apply.unavailable`, `apply.editProfile`, `profile.edit`, `profile.notGiven`, `profile.field.name`, `profile.field.fatherName`, `profile.field.motherName`, `upload.stepTitle`, `upload.previewAlt`, `errsum.one`, `errsum.many`, `title.error`, `frame.stepOf`, `frame.progress`, `frame.completed`, `frame.inProgress`, `frame.notStarted`, `stepper.locked`, `field.requiredNote`, `nav.dashboard`, `nav.applications`, `nav.admit`.

- [ ] **Step 1: Write the failing tests** in `i18n-r1-16.test.ts` (as `i18n-r1-59.test.ts`). `NEW` is the list of the 43 keys of the table. `USED` is the list of the existing keys above.
  - `it('TC-R1-16-58 the keys and values of main do not change', ...)`: for each language, the SHA-256 of `JSON.stringify(Object.entries(messages).filter(([key]) => !NEW.includes(key)))` is equal to a constant. Compute the 2 constants now, before the JSON files change. `checkTranslations(en, bn)` is `[]` (the 2 files have the same key set).
  - `it('TC-R1-16-58 each text of the item is in en.json and bn.json', ...)`: each key of `NEW` and `USED` is in both files with a value that is not empty.
  - `it('TC-R1-16-04 the declaration texts of 2024', ...)`: `en['declaration.constable2024.d']` is `I have / have not been subjected to a criminal investigation involving moral turpitude.`; `en['declaration.constable2024.e']` ends with `(applicable only for the candidates in Government service).`; `en['declaration.si2024.b']` contains `tests and medical examination`; `en['declaration.constable2024.b']` contains `the test and medical examination` and does not contain `tests and`; `en['declaration.si2024.d']` is `I have not been subjected to a criminal investigation involving moral turpitude.`; `en['declaration.si2024.e']` ends with `if shortlisted for Personality Test. (applicable only for candidates in Government service)`; `en['declaration.si2024.f']` is the text of the table. The keys `declaration.constable2024.*` are exactly `a` to `e`; the keys `declaration.si2024.*` are exactly `a` to `f`. Each of the 11 `bn` values is not empty, matches `/[ঀ-৿]/` and has no `[A-Za-z]`.
  - `it('TC-R1-16-19 the bn texts of the item have no Latin letter', ...)`: for each key of `NEW`, the `bn` value without each `{placeholder}` has no `[A-Za-z]` and matches `/[ঀ-৿]/`.
  - `it('R1-16 P3 the texts of a released declaration set do not change', ...)`: the SHA-256 of the `en` values of each set (joined with `\n`, in the order of the IDs) is equal to a constant, and the same for `bn`. Write the 4 constants after Step 4 and before the code commit (the first run prints them); the comment of the test says: "A new wording is a new set name."
  - `it('TC-R1-16-54 no text of the item has a code, a status number or the word Error', ...)`: no `en` value of `NEW` matches `/\b(4\d\d|5\d\d)\b|_|Error/`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-16.test.ts`
      Expected: FAIL. "TC-R1-16-58 each text" fails for `preview.editGroup`; the first test passes (the files did not change).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-04 (texts), TC-R1-16-19 (bn), TC-R1-16-58"`
- [ ] **Step 4: Add the keys** to both files, at the end, in the order of the table. Then write the 4 constants of the P3 test.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test`. Expected: PASS (also `i18n-r1-58.test.ts` and `i18n-r1-59.test.ts`; if one of them pins the full key list, add the new keys to its "new keys" list and name the change in the PR).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): texts of the preview step, the confirmation and the 2 declaration sets of 2024"`

---

### Task 5: The final submit in `apps/api`

**Files:**

- Create: `apps/api/src/application/application.store.ts`, `snapshot.ts`, `upload-declarations.ts` (replaced by `application_draft.declarations`, #84: not built), `application-submit.service.ts`; `apps/api/test/submit-world.ts`, `submit.test.ts`, `submit-refusals.test.ts`
- Modify: `apps/api/src/drives/profile-input.ts`, `apps/api/src/application/draft.store.ts`, `application-draft.service.ts`, `application-draft.controller.ts`, `application-draft.module.ts`, `apps/api/test/draft-world.ts`, `apps/api/package.json` (dev dependency `@prb/summary`, `workspace:*`)

**Interfaces:**

```ts
// apps/api/src/drives/profile-input.ts
/** The copy of the profile in a submitted application (P7): no Aadhaar value. */
export interface ProfileSnapshot {
  profileVersion: number;
  personal: ProfileView['personal'];
  contact: ProfileView['contact'];
  address: ProfileView['address'];
  education: ProfileView['education'];
  languages: ProfileView['languages'];
}
/** The eligibility input and the snapshot of 1 read of the profile. */
export function profileOf(
  db: AccountRuntime['db'],
  account: CandidateAccount,
): Promise<{ input: ProfileInput; snapshot: ProfileSnapshot }>;
// profileInputOf(db, account) stays, with the same signature: (await profileOf(db, account)).input.

// apps/api/src/application/draft.store.ts
// DraftRow gets: submittedAt: Date | null; applicationId: string | null; uploadDeclarations: unknown;
/** select ... where candidate_id = ? for update. The lock of the submit. */
export function lockDraft(trx: DriveTrx, candidateId: string): Promise<DraftRow | undefined>;
/** Sets submitted_at, application_id, config_version and rules_version where submitted_at is null.
 *  true when 1 row changed. */
export function markDraftSubmitted(
  trx: DriveTrx,
  change: { candidateId: string; applicationId: string; configVersion: number; rulesVersion: string; now: Date },
): Promise<boolean>;
// updateDraft and bumpDraftVersion get the condition `.where('submitted_at', 'is', null)`.

// apps/api/src/application/application.store.ts: the only file of the API with SQL for the table
// application and the sequence application_no_seq.
export interface ApplicationRow {
  id: string;
  applicationNo: string;
  candidateId: string;
  configVersion: number;
  rulesVersion: string;
  columns: Pick<ApplicationColumns, 'dob' | 'gender' | 'caste' | 'domicileState' | 'post' | 'extraFields'>;
  profileSnapshot: unknown;
  place: string;
  submittedAt: Date;
}
export interface NewApplication {
  applicationNo: string;
  candidateId: string;
  name: string;
  columns: ApplicationColumns;
  /** The permanent district code of a West Bengal address, else null. */
  district: string | null;
  configVersion: number;
  rulesVersion: string;
  profileSnapshot: ProfileSnapshot;
  place: string;
  declaration: DeclarationRecord;
  checklist: string[];
  uploadDeclarations: UploadDeclaration[] | null;
  now: Date;
}
/** select nextval('public.application_no_seq'). */
export function nextApplicationSeq(trx: DriveTrx): Promise<number>;
/** Inserts the row with state 'submitted' and payment_state 'pending'. The id of the row. */
export function insertApplication(trx: DriveTrx, row: NewApplication): Promise<string>;
/** The submitted application of a candidate (dob as the text YYYY-MM-DD), or undefined. */
export function readApplication(db: DriveDb | DriveTrx, candidateId: string): Promise<ApplicationRow | undefined>;

// apps/api/src/application/snapshot.ts
/** The stored snapshot (zod), or null for another shape. */
export function parseSnapshot(value: unknown): ProfileSnapshot | null;
/** The 4 eligibility values of a snapshot, or null when one is missing. */
export function snapshotFactsOf(snapshot: ProfileSnapshot): ProfileFacts | null;

// apps/api/src/application/upload-declarations.ts (L9, P17). Replaced by application_draft.declarations
// of R1-60 (#84, owner decision 2026-12-15): not built.
export interface UploadDeclaration {
  slot: 'photo' | 'signature';
  textKey: string;
  textVersion: number;
  language: 'en' | 'bn';
  /** ISO. */
  tickedAt: string;
}
/** The R1-60 records of a draft row, or null when the row has none or the value has another shape. */
export function storedUploadDeclarations(value: unknown): UploadDeclaration[] | null;

// apps/api/src/application/application-submit.service.ts
export interface DeclarationRecord {
  source: 'drive' | 'default';
  set: string;
  itemIds: string[];
  language: 'en' | 'bn';
  /** ISO. */
  tickedAt: string;
}
@Injectable()
export class ApplicationSubmitService {
  /** POST submit: 200 with the submitted view. */
  submit(req: Request, driveCode: string, body: unknown): Promise<DraftView>;
}

// apps/api/src/application/application-draft.service.ts: these private methods become public
// (same code): currentDrive, driveDb, guarded. New public methods:
/** The drive at a recorded version, with the window dates of `current` (the code of draftDrive). */
versionDrive(req: Request, current: Drive, version: number): Promise<Drive>;
/** The view of the submitted application of the candidate. Throws when the row is missing. */
submittedView(req: Request, current: Drive, db: DriveDb, candidateId: string, draftVersion: number): Promise<DraftView>;

// apps/api/src/application/application-draft.controller.ts
//   @Post('submit') @HttpCode(200) submit(@Req() req, @Param('driveCode') driveCode, @Body() body)
//   @Get('submit'), @Put('submit'), @Patch('submit'), @Delete('submit'): NotFoundException (the
//   guard runs first, as for the other paths).
```

**The submit** (`ApplicationSubmitService.submit`). The route is `POST /candidate/v1/drives/:driveCode/application/submit`. `LoginGuard` gives `403` (Origin) and `401` (session) first.

1. `parseSubmitBody(body)`; null gives `BadRequestException` (`400`).
2. Inside `drafts.guarded(req, driveCode, ...)`:
   1. `current = await drafts.currentDrive(req, driveCode)` (`404` `drive_not_found`); `db = await drafts.driveDb(driveCode)`; `account` from `sessionAccountOf`.
   2. `seen = await readDraft(db, account.id)`; undefined gives `404` `draft_not_found`. `seen.submittedAt !== null` gives `return drafts.submittedView(...)` and the log line `application_submit_repeated` (no write).
   3. `profile = await profileOf(runtime.db, account)`; `now = runtime.now()`.
   4. `withAudit(db, auditContextOf(req, { action: 'application.submitted', objectType: 'application', objectId: account.id }), fn, { isolationLevel: 'read committed', objectId: (r) => r.applicationId, newValue: (r) => r.audit })`. In `fn(trx)`, in this order:
      1. `row = await lockDraft(trx, account.id)`. undefined: `404` `draft_not_found`. `row.submittedAt !== null`: throw the local error `AlreadySubmitted`.
      2. `windowOf(current.facts, now) !== 'open'`: `409` `drive_not_open`.
      3. `parsed.version !== row.version`: `409` `draft_changed`.
      4. `missing = missingSectionsOf(profile.input.completeSections)`. A section of `REQUIRED_SECTIONS` in `missing`, or a null `gender`, `category` or `permanentStateCode`: `409` `profile_incomplete` with `{ missingSections: missing }`.
      5. `formProfile = profileFormValues(facts, current.rules)`; `{ effective, result } = effectiveValues(current.rules, row.fieldValues, formProfile)`; `states = sectionStates(current.rules, row.savedSections, row.fieldValues, formProfile, result)`. A state that is not `complete`: `409` `section_incomplete` with `{ sections: <ids in form order> }`.
      6. `files = await readCheckedFiles(trx, account.id)`; each slot of `uploadSlotsOf(current.facts, current.rules, effective)` with no checked file: `409` `upload_incomplete` with `{ slots: <slot names in order> }`.
      7. `result.overall !== 'eligible'`: `409` `not_eligible` with `{ rules: [...result.failedRules, ...result.unknownRules] }`.
      8. `items = checklistOf({ previewChecklist: current.facts.previewChecklist, rules: current.rules, visibleFields: result.visibleFields })`. An ID of `parsed.checklist` that is not an item: `BadRequestException` (`400`). Items that are not in `parsed.checklist`: `422` `checklist_not_ticked` with `{ items: <ids in checklist order> }`.
      9. `parsed.declaration !== true`: `422` `declaration_not_ticked`.
      10. `parsePlace(parsed.place)` not ok: `422` with its code.
      11. `seq = await nextApplicationSeq(trx)`; `applicationNo = applicationNumberOf(applicationPrefixOf(driveCode), seq)`.
      12. `applicationId = await insertApplication(trx, { ... })` with `name` = `profile.snapshot.personal.name`, `columns` = `applicationColumnsOf(current.rules, effective, result.fee)`, `configVersion` = `current.version`, `rulesVersion` = `current.rulesVersion`, `declaration` = the record of `declarationOf(current.facts, current.rules)` with `parsed.language` and `now.toISOString()`, `checklist` = the item IDs, `uploadDeclarations` = `storedUploadDeclarations(row.uploadDeclarations)`.
      13. `await markDraftSubmitted(trx, ...)`; false throws `Error('the draft is not locked')`.
      14. Return `{ applicationId, audit }`. `audit` is `{ applicationNo, configVersion, rulesVersion, place, checklist, declaration }` plus `uploadDeclarations` only when it is not null.
   5. `AlreadySubmitted` from the transaction: `return drafts.submittedView(...)` (no audit row: the transaction rolled back).
   6. After the commit: the log line `application_submitted` (`accountId`, `driveCode`, `configVersion`, `requestId`); then `return drafts.submittedView(...)`.
3. A `CodedHttpException` of the checks gets 1 log line `application_submit_refused` with `code` (and `accountId`, `driveCode`, `requestId`), then goes to the caller. Each other error goes through `guarded` (`500`, the line `application_draft_failed` with the name and the code of the error only). An `ApplicationNumberError` is such an error.

No value of the body goes into a form column: the columns come from `effective` (the stored draft and the profile) and from `profile.snapshot`.

`submittedView`: `app = await readApplication(db, candidateId)` (undefined throws); `drive = await versionDrive(req, current, app.configVersion)`; `snapshot = parseSnapshot(app.profileSnapshot)` and `facts = snapshotFactsOf(snapshot)` (null throws); `values = formValuesOf(drive.rules, app.columns)`; then `buildDraftView` with `draft: { version: draftVersion, fieldValues: values, savedSections: <each section ID>, updatedAt: app.submittedAt }`, `profile: profileFormValues(facts, drive.rules)`, `birthDate: facts.dateOfBirth`, the checked files, `applicant` from `snapshot.personal`, and `submitted: { applicationNo, submittedAt, place }`. It never reads the current profile.

`viewOf` of the draft service gets the `applicant` of the current profile: `contextOf` and `start` call `profileOf` in place of `profileInputOf` and keep `{ name, fatherName, motherName }` of `snapshot.personal` in the `DraftContext` (new key `applicant`).

**The test world** (`apps/api/test/submit-world.ts`, on `useFilesWorld` of `files-world.ts`):

```ts
export {
  P1,
  P4,
  P7,
  T1,
  cand,
  setClock,
  driveChanges,
  driveEvents,
  draftRow,
  driveRows,
} from './files-world.js'; // and draft-world.js
export const LAST = '2024-04-05T18:29:59.999Z';
export const AFTER = '2024-04-05T18:30:00.000Z';
export function SUBMIT(code: string): string; // `${APP(code)}/submit`
/** B0 of the test-case file with the version. */
export function B0(version: number): Record<string, unknown>;
/** POST SUBMIT(code). */
export function submit(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  options?: CallOptions,
): Promise<request.Response>;
/** D4: a new account (P1 by default) with the 3 sections saved (service SVC_H(3, 0, 0), education
 *  EDU_W) and the photo and the signature checked. The account and the draft version. */
export function draftD4(
  w: ProfileWorld,
  c: ApiApp,
  values?: CandValues,
  name?: string,
): Promise<Cand & { version: number }>;
/** D4s: the same for wbp_si_2024 (see "Changes to the test-case file"). */
export function draftD4s(
  w: ProfileWorld,
  c: ApiApp,
  values?: CandValues,
): Promise<Cand & { version: number }>;
/** The counts of application, summary_outbox, audit_event, audit_change and the draft version. */
export function countsOf(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<Record<string, number>>;
/** last_value and is_called of application_no_seq. */
export function sequenceOf(
  w: ProfileWorld,
  code: string,
): Promise<{ last: number; called: boolean }>;
export function useSubmitWorld(): () => ProfileWorld;
```

`draft-world.ts` (P18): in the `beforeEach` loop of `useDraftWorld`, after the delete of `application_draft`: `delete from public.summary_outbox`, `delete from public.application`, `alter sequence public.application_no_seq restart with 1`. `useSubmitWorld` also removes each `candidate_summary` row of `prb_central` (with `guardOff`). The JPEG files of the photo (138 x 177) and the signature (350 x 90) come from the helpers that `files-confirm.test.ts` uses.

- [ ] **Step 1: Write the failing tests.** Each test sets the clock to `T1` and logs in after the change of the clock.
  - `submit.test.ts`:
    - `it('TC-R1-16-20 normal submit', ...)`: `draftD4`; `S` with `B0`. Status `200`; body `state` `'submitted'`, `applicationNo` `'WC24000001'`, `submittedAt` `'2024-03-10T06:30:00.000Z'`, `place` `'Kolkata'`. Exactly 1 `application` row with `application_no` `'WC24000001'`, `candidate_id` of `P1`, `state` `'submitted'`, `name` `'ANANYA MONDAL'`, `dob` `1995-06-15`, `gender` `'M'`, `caste` `'G'`, `domicile_state` `'36'`, `is_home_guard` true, `is_ex_serviceman` false, `payment_state` `'pending'`, `place` `'Kolkata'`, `extra_fields.service_years` `3`. The draft row has `submitted_at` equal to `T1` and `application_id` equal to the `id` of the row.
    - `it('TC-R1-16-21 profile snapshot from the server copy', ...)`: `B0` plus `"name": "X"`, then plus `"values": {"service_years": 9}`, then plus `"applicationNo": "WC999999"`: each `400` `{ error: 'bad_request', requestId }` and 0 `application` rows. Then `S` with `B0`: `200`; `profile_snapshot.personal.name` is `'ANANYA MONDAL'`; `profile_snapshot` has the father's name, `address.permanent.line` and `profileVersion` of the profile; it has no key `aadhaar`; `extra_fields.service_years` is `3`; `application_no` is `'WC24000001'`. Then change the name of the account of `P1` to `'ANANYA MONDAL DAS'` in `prb_central` (as the superuser, with `guardOff`): the `application` row and the body of `GET` still have `'ANANYA MONDAL'` (`applicant.name`).
    - `it('TC-R1-16-22 the configuration version of the draft checks it', ...)`: `draftD4` on v1; `seedVersion(w, { code: 'wbp_cons_2024', version: 2, edit })` where `edit` changes only the `help` text of 1 field; `S` with `B0`: `200`; `config_version` `1`, `rules_version` `'wbp_cons_2024.v1'` (OQ3 (b)). A second account with no v2: `1` and `'wbp_cons_2024.v1'`. A third draft that the test moves to v2 (`moveDraft`, as the re-check of R1-54): `2` and `'wbp_cons_2024.v2'`.
    - `it('TC-R1-16-35 1 sequence for each drive; numbers are unique', ...)`: `P1` and a second account (`P3` of the test-case file: the values of `P1`, name `RAHUL DAS`) on `wbp_cons_2024`, `P1` (or `P4`) with `draftD4s` on `wbp_si_2024`: the numbers are `WC24000001`, `WC24000002`, `WS24000001`. A direct insert of an `application` row with `application_no` `'WC24000001'` as `prb_migrator` fails with `23505` and the constraint `application_application_no_key`.
    - `it('TC-R1-16-37 audit rows of the submit', ...)`: exactly 1 new `audit_event` row of the drive database: `action` `'application.submitted'`, `object_type` `'application'`, `object_id` the `id` of the new row, `actor_id` the account of `P1`, `actor_role` `'candidate'`, `ip` `IPA`, `device` `UA`, `new_value.applicationNo` `'WC24000001'`, `new_value.configVersion` `1`, `new_value.rulesVersion` `'wbp_cons_2024.v1'`. `driveChanges(w, code, 'application')` has 1 row with `operation` `'INSERT'`; `driveChanges(w, code, 'application_draft')` has 1 row with `operation` `'UPDATE'`. `checkAuditChain` of `@prb/audit` for `audit_event` and `audit_change` of the drive database gives the status `ok` (as `apps/api/test/audit.test.ts` calls it).
    - `it('TC-R1-16-38 outbox row and the candidate summary', ...)`: after `S`: exactly 1 `summary_outbox` row; `payload.application_no` `'WC24000001'`, `payload.application_state` `'submitted'`, `payload.payment_state` `'pending'`, `payload.candidate_id` of `P1`, `payload.version` `1`, `payload.deleted` false, `processed_at` null. Then `runSummaryCopy(deps)` of `@prb/summary` 1 time (the `deps` as `packages/summary/test/support/world.ts` makes them): the `candidate_summary` row of `P1` and `wbp_cons_2024` has `application_no` `'WC24000001'` and the application state `'submitted'`; the outbox row has `processed_at` set.
    - `it('TC-R1-16-47 copy the stored upload declarations only if they exist', ...)`: (a) put the 2 records of the test-case file into `application_draft.upload_declarations` (as the superuser, with `guardOff`): `200`; `application.upload_declarations` is equal to the 2 records (4 values each plus `slot`); `new_value.uploadDeclarations` is equal to them. (b) no records: `200`; `application.upload_declarations` is null; `new_value` has no key `uploadDeclarations`; `S` with `B0` without `photo` gives `422` `checklist_not_ticked` with `items` `['photo']`. (c) a value of another shape (`[{ "slot": "photo" }]`): `200` and null.
    - `it('TC-R1-16-63 SQL text in the place is only text', ...)`: `place` `"x'); drop table application; --"`: `200`; `select to_regclass('public.application')` is not null; the stored `place` is the same text; `new_value.place` is the same text.
  - `submit-refusals.test.ts`. A helper `refused(run, expected)` reads `countsOf` and `sequenceOf` before, runs the request, asserts the status and the body with `toStrictEqual` (`{ error, requestId: res.headers['x-request-id'], ...extra }`), and asserts that the counts and the draft version are equal and that the draft has `submitted_at` null (TC-R1-16-31 for each case). It also asserts that `res.text` has none of `ANANYA`, `1995`, `Kolkata`, `stack`, `SQL` and no blank followed by a lower-case word of 4 letters or more after the `error` value (no English sentence).
    - `it('TC-R1-16-23 rule re-check with the version of the draft', ...)`: v2 with the upper age limit of the band of `G` at 27 (`seedVersion` with an edit of `rules.age.bands`); a draft on v1 gives `200` with `config_version` `1`; a draft that the test moves to v2 (`moveDraft`) gives `409` `{ error: 'not_eligible', rules: ['age'], requestId }`; `sequenceOf` did not change.
    - `it('TC-R1-16-24 a form section is not complete', ...)`: (a) a draft with `education` not saved (photo and signature checked): `409` `section_incomplete`, `sections` `['education']`. (b) `D4`, then the category of the profile of `P1` changes (as TC-R1-14-14): `sections` `['personal']`.
    - `it('TC-R1-16-25 a required upload is not checked', ...)`: (a) only the photo; (b) the signature link issued and not confirmed; (c) the signature refused (a file of a wrong size, as `files-confirm-checks.test.ts`): each `409` `upload_incomplete`, `slots` `['signature']`. (d) `P7` on `t_docs_2024` (`fileDrive(w, 't_docs_2024')`, the clock in its window) with the photo, the signature and `document.madhyamik_admit` checked: `slots` `['document.caste_cert']`.
    - `it('TC-R1-16-26 a checklist box is not ticked', ...)`: (a) without `gender`: `422` `checklist_not_ticked`, `items` `['gender']`; (b) without `photo`: `['photo']`; (c) `[]`: the 7 IDs in the order `name`, `birth_date`, `gender`, `category`, `domicile_state`, `photo`, `signature`; (d) with `xyz` added: `400` `bad_request`; (e) with `gender` 2 times: `200`.
    - `it('TC-R1-16-27 the declaration is not ticked', ...)`: (a) `false` and (b) absent: `422` `declaration_not_ticked`; (c) `'true'`: `400` `bad_request`.
    - `it('TC-R1-16-28 place: empty, length, Bengali, bad characters', ...)`: a new draft for each case. (a) `''`, (b) `'   '`, (h) absent: `422` `place_required`. (c) 50 `A`: `200`, stored 50 `A`. (d) 51 `A`: `422` `place_too_long`. (e) `'  কলকাতা  '`: `200`, stored `'কলকাতা'`. (f) the NFD text of Task 3: `200`, the stored text is the NFC text (49 code points, `char_length`). (g) `'Kol\u0000kata'`: `422` `place_invalid`.
    - `it('TC-R1-16-29 D5: the profile misses a required field', ...)`: remove the address of the profile of `P1` (as `draft-profile.test.ts` does): `409` `{ error: 'profile_incomplete', missingSections: ['address'], requestId }`. Put the address again: the same request gives `200`.
    - `it('TC-R1-16-30 window: last moment and first moment after', ...)`: (a) clock `LAST`: `200`, `submittedAt` `'2024-04-05T18:29:59.999Z'`. (b) clock `AFTER`: `409` `drive_not_open`.
    - `it('TC-R1-16-31 the order of the checks', ...)`: 1 draft that fails 2 checks gives the first code of the order: an old `version` with the clock `AFTER` gives `drive_not_open`; an old `version` with the address removed gives `draft_changed`; the address removed with `education` not saved gives `profile_incomplete`; `education` not saved with no signature gives `section_incomplete`; no signature with the v2 of TC-23 gives `upload_incomplete`; the v2 of TC-23 with `checklist` `[]` gives `not_eligible`; `checklist` `[]` with `declaration` false gives `checklist_not_ticked`; `declaration` false with no `place` gives `declaration_not_ticked`. A draft of an unknown drive (`xx_2099`) gives `404` `drive_not_found`; an account with no draft gives `404` `draft_not_found`.
    - `it('TC-R1-16-36 the profile changes after the preview was read', ...)`: `GET`; change the father's name of the profile through the profile route; `S` with `B0`: `200`; `profile_snapshot.personal.fatherName` is the new value. A new draft: `S` with `B0` plus `"profileVersion": 7`: `400` `bad_request`, no write.
    - `it('TC-R1-16-39 all in 1 transaction; a failure leaves no part', ...)`: as the superuser in the drive database, create the function `t_r1_16_fail()` (`raise exception 'test'`) and the trigger `t_r1_16_fail before insert on audit_event for each row when (new.action = 'application.submitted')`. `S` with `B0`: `500` `{ error: 'internal', requestId }` (the body of the other `500` answers of the API). 0 `application` rows, 0 `summary_outbox` rows, 0 new audit rows; the draft has `submitted_at` null and the same version. Drop the trigger and the function (in `finally`). `S` with `B0` again: `200`; the number matches `/^WC\d{6}$/` and its digits are greater than `1`.
    - `it('TC-R1-16-44 no session; a bad Origin', ...)`: (a) no cookie: `401`. (b) the cookie and `Origin: https://evil.example`, (c) the cookie and no `Origin`: `403`. 0 `application` rows; 0 `application.submitted` events. `GET`, `PUT`, `PATCH` and `DELETE` of `SUBMIT(code)` with the session give `404`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter api exec vitest run test/submit.test.ts test/submit-refusals.test.ts`
      Expected: FAIL. Each `S` request gives `404` (the route does not exist).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-20 to -31, -35 to -39, -44, -47, -63"`
- [ ] **Step 4: Write the code** as "Interfaces" and "The submit" give it. `application.store.ts`: Kysely builder calls with parameters; the sequence with ``sql<{ seq: string }>`select nextval('public.application_no_seq')::text as seq` ``; `dob` is read with ``sql<string | null>`dob::text` ``; the JSON columns go in as `JSON.stringify(...)` text. Register `ApplicationSubmitService` in `application-draft.module.ts` and add the routes to the controller.
- [ ] **Step 5: Run.** `pnpm --filter api exec vitest run test/submit.test.ts test/submit-refusals.test.ts` and each `test/draft-*.test.ts` and `test/files-*.test.ts`. Expected: PASS. `pnpm --filter @prb/repo-tests exec vitest run src/application-draft-source.test.ts` passes.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): final submit with lock, snapshot, application number, outbox and audit"`

---

### Task 6: The lock after the submit, the read of a submitted application, the races, the logs

**Files:**

- Create: `apps/api/test/submit-lock.test.ts`, `submit-concurrency.test.ts`, `submit-logs.test.ts`, `packages/repo-tests/src/application-submit-source.test.ts`
- Modify: `apps/api/src/application/application-draft.service.ts`, `application-files.service.ts`

**Interfaces:**

```ts
// application-draft.service.ts: DraftContext gets
//   state: 'draft' | 'submitted';
//   applicant: { name: string; fatherName: string | null; motherName: string | null };
//   /** Only for the state 'submitted'. */
//   submitted?: { applicationNo: string; submittedAt: Date; place: string };
```

- `contextOf`: directly after `readDraft` and the `404`, when `row.submittedAt !== null`, the context comes from the application (the reads of `submittedView`): `drive` at `app.configVersion`, `facts` and `applicant` from the snapshot, `row` with `fieldValues` = `formValuesOf(...)` and `savedSections` = each section ID, `state` `'submitted'`. It does not call `profileOf`, so a profile that is not complete now gives no `409`. `viewOfContext` gives the submitted view for such a context.
- `start`: when `existing.submittedAt !== null`, `return { created: false, view: await this.submittedView(...) }` (after the window check, as today).
- `save`: after `contextOf`, `context.state === 'submitted'` gives `409` `application_submitted` (before the section check). After a `VersionMoved`: when the row that is read again has `submittedAt !== null`, `409` `application_submitted`.
- `ApplicationFilesService.issueLink` and `confirm`: after `contextOf`, `context.state === 'submitted'` gives `409` `application_submitted`. `readLink` stays open (the candidate sees the photo of the submitted application).

- [ ] **Step 1: Write the failing tests.**
  - `submit-lock.test.ts` (each test starts with `draftD4` and a `200` submit):
    - `it('TC-R1-16-32 a save after the submit is refused', ...)`: `PUT .../sections/service` with the current version and `SVC_H(5, 0, 0)`: `409` `{ error: 'application_submitted', requestId }`. The draft row and the `application` row did not change (`extra_fields.service_years` is `3`); 0 new audit rows.
    - `it('TC-R1-16-33 an upload after the submit is refused', ...)`: the link `U1` of the photo is issued before the submit. (a) `POST .../files` for `photo`: `409` `application_submitted`. (b) `POST .../files/U1/confirm`: `409` `application_submitted`. No new `application_file` row; the row of `U1` is `pending`; the checked photo row is the same; 0 new audit rows. `GET .../files/photo/link` gives `200`.
    - `it('TC-R1-16-34 start and read after the submit', ...)`: (a) `POST` of the draft path: `200`; (b) `GET`: `200`. Each body has `state` `'submitted'`, `applicationNo` `'WC24000001'`, `submittedAt` and `place` `'Kolkata'`, and `values.service_years` `3`. No new row; 0 new audit rows. Then remove the address of the profile: `GET` still gives `200` with the same body.
    - `it('TC-R1-16-40 a second submit gives the same result', ...)`: `S` again with (a) `B0`; (b) `B0` with `place` `'Howrah'` and `version` `1`; (c) `B0` with `declaration` false: each `200` with a body that is equal to the body of the first submit. `place` stays `'Kolkata'`. The counts of `application`, `summary_outbox`, `audit_event` and `audit_change` are the same; `sequenceOf` did not change.
    - `it('TC-R1-16-45 another candidate cannot submit or read it', ...)`: `P1` with `D4` (not submitted); the second account with no draft: (a) `S` with `B0` plus `"candidateId": "<id of P1>"`: `400` `bad_request`; `S` with `B0`: `404` `draft_not_found`; the draft of `P1` has `submitted_at` null and the same version. (b) `GET`: `404` `draft_not_found`. `P1` submits. (c) `GET` of the second account: `404`; no body has `WC24000001` or `ANANYA`. `S` on `/candidate/v1/drives/xx_2099/application/submit`: `404` `drive_not_found`.
  - `submit-concurrency.test.ts` (2 apps of the world, so 2 connection pools; each loop run makes new accounts):
    - `it('TC-R1-16-41 2 submits of 1 candidate at the same time', ...)`: 20 runs: `Promise.all` of 2 `S` with `B0`. Both `200`; equal `applicationNo` and `submittedAt`; 1 `application` row, 1 `summary_outbox` row and 1 `application.submitted` event for the account. Time limit 120 s.
    - `it('TC-R1-16-42 20 candidates submit at the same time', ...)`: 20 accounts with `D4`; 20 `S` in parallel: 20 times `200`; 20 different numbers that match `/^WC\d{6}$/`; 20 `application` rows and 20 outbox rows.
    - `it('TC-R1-16-43 a save and a submit at the same time', ...)`: 20 runs: in parallel `PUT .../sections/service` (version `v`, `SVC_H(5, 0, 0)`) and `S` with `B0` (version `v`). Exactly 1 of: (a) the save `200`, the submit `409` `draft_changed`, 0 `application` rows of the account; (b) the submit `200`, the save `409` with `application_submitted` or `draft_changed`, and `extra_fields.service_years` is `3`. Never 2 times `200`. In (b) the draft row still has `service_years` `3`.
  - `submit-logs.test.ts`: `it('TC-R1-16-61 no candidate value in an API log', ...)`: with the log lines and the spans of `logTexts()` of `files-world.ts`, run: a normal submit, a refusal `section_incomplete`, the place of 51 `A`, the refusal `profile_incomplete`, the first request of TC-R1-16-39, and TC-R1-16-47 (a). No line and no span has `ANANYA`, `1995-06-15`, the mobile number of the account, `Kolkata`, 51 `A`, the father's name of the profile, `upload.declaration.photo`, `criminal investigation`, `X-Amz-Signature` or `sig=`; `expectNoFileSecret(lines, spans)` passes. The lines have the events `application_submitted`, `application_submit_refused` (with `code`) and `application_draft_failed`.
  - `application-submit-source.test.ts`:
    - `it('TC-R1-16-08 the format is in 1 function only', ...)`: in the code lines (`codeLinesOf`) of the non-test `.ts` files of `apps/api/src` and `packages/*/src`: only `apps/api/src/application/application.store.ts` contains `application_no` in a write (`insertInto('application')` in that file; `packages/db/src/schema.ts` is a type file and is permitted; `packages/summary/src` reads the payload key and is permitted: assert the exact file list). In `application-submit.service.ts`, the value of `applicationNo` comes from a call `applicationNumberOf(` and the file has no `padStart` and no `slice(`. `padStart` shows in exactly 1 file of `packages/application/src` (`number.ts`). `0010_application_submit.sql` has no `lpad(` (case-insensitive). No file of `apps/api/src/application` contains `nextval` except `application.store.ts`.
    - `it('TC-R1-16-59 no dangerouslySetInnerHTML in the files of the item', ...)`: no file of `apps/portal/components/apply/**` contains `dangerouslySetInnerHTML` or `innerHTML`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter api exec vitest run test/submit-lock.test.ts test/submit-concurrency.test.ts test/submit-logs.test.ts`
      Expected: FAIL. TC-32 gives `500` (the trigger `application_draft_lock` refuses the update) or `200`; TC-33 (a) gives `201`; TC-34 fails after the removal of the address (`409` `profile_incomplete`); TC-43 has a save with `500`.
      Run: `pnpm --filter @prb/repo-tests exec vitest run src/application-submit-source.test.ts`. Expected: PASS for TC-08 if Task 5 is correct (a guard test), PASS for TC-59 (the files of Task 8 do not exist yet; the test runs again in Task 9).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-32, -33, -34, -40 to -43, -45, -61; test(guard): TC-R1-16-08, TC-R1-16-59"`
- [ ] **Step 4: Write the code** as "Interfaces" gives it.
- [ ] **Step 5: Run.** `pnpm --filter api test` (all files). Expected: PASS, no `500` in the concurrency tests.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): lock of a submitted application and its read from the application row"`

---

### Task 7: Portal: the steps, the paths and the client call

**Files:**

- Create: `apps/portal/components/apply/preview/notice.ts`, `apps/portal/test/preview-steps.test.ts`, `apps/portal/test/preview-notice.test.ts`
- Modify: `apps/portal/lib/drive-paths.ts`, `apps/portal/lib/candidate-api.client.ts`, `apps/portal/components/apply/steps.ts`, `apps/portal/components/apply/useDraftSave.ts`, `apps/portal/components/apply/upload/messages.ts`, `apps/portal/test/apply-fixtures.ts`, `apps/portal/test/apply-layout.test.ts` (line 256: see Task 10)

**Interfaces:**

```ts
// lib/drive-paths.ts
/** The last step: the preview, the checklist, the declaration and the final submit (R1-16). */
export const PREVIEW_STEP = 'preview';
/** The query value of the confirmation after the final submit. */
export const SUBMITTED_STEP = 'submitted';

// components/apply/steps.ts
/** true when each section and the upload step are complete. */
export function previewOpenOf(view: DraftView): boolean;
// currentSectionOf(view, sectionParam):
//   a submitted view gives PREVIEW_STEP;
//   a section ID or 'uploads' gives the value (as today);
//   'preview' gives PREVIEW_STEP when previewOpenOf(view);
//   else the first section that is not complete; else 'uploads' when it is not complete; else PREVIEW_STEP.
// stepperStepsOf(view, current, lang): the last step is
//   submitted view: each of the steps 'completed', no href; the last step is the current step;
//   else !previewOpenOf(view): { state: 'locked', current: false };
//   else current === PREVIEW_STEP: { state: 'inProgress', current: true };
//   else { state: 'notStarted', current: false } (no href).
// stepPositionOf(view, PREVIEW_STEP) gives { step: total, total }.

// lib/candidate-api.client.ts
export type SubmitResult =
  | { status: 'submitted'; view: DraftView }
  | { status: 'profile_incomplete'; missingSections: MissingSection[] }
  | { status: 'section_incomplete'; sections: string[] }
  | { status: 'upload_incomplete'; slots: string[] }
  | { status: 'checklist_not_ticked'; items: string[] }
  | {
      status: 'refused';
      code:
        | 'drive_not_open'
        | 'draft_changed'
        | 'not_eligible'
        | 'declaration_not_ticked'
        | 'place_required'
        | 'place_too_long'
        | 'place_invalid';
    }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'failed' };
/** POST /candidate/v1/drives/<code>/application/submit. */
export function submitApplication(
  driveCode: string,
  body: {
    version: number;
    checklist: string[];
    declaration: boolean;
    place: string;
    language: 'en' | 'bn';
  },
): Promise<SubmitResult>;
// DraftSaveResult gets { status: 'submitted' } (409 application_submitted).
// LINK_REFUSALS and CONFIRM_REFUSALS get 'application_submitted'.

// components/apply/preview/notice.ts
export interface SubmitNotice {
  text: string;
  links: { href: string; text: string }[];
}
/**
 * The notice of a submit that the server refused. undefined: the result has no notice (submitted,
 * unauthorized, or a code that shows as a field error: checklist_not_ticked,
 * declaration_not_ticked, place_*).
 */
export function submitNoticeOf(
  lang: Lang,
  view: DraftView,
  result: SubmitResult,
): SubmitNotice | undefined;
/** The field errors of a result: checklist_not_ticked, declaration_not_ticked, place_*. Else []. */
export function submitErrorsOf(
  lang: Lang,
  view: DraftView,
  result: SubmitResult,
): { field: string; message: string }[];
```

The texts of `submitNoticeOf`:

| Result                     | Text                                                                                                                       | Links                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `profile_incomplete`       | `submit.error.profile` with the names of `sectionNames(missingSections, lang)`                                             | `apply.editProfile` to `languageHref(PORTAL_ROUTES.profile, lang)`        |
| `section_incomplete`       | `submit.error.sections` with the titles of the sections (in `lang`, joined with `, `)                                      | 1 link for each section: its title, to `sectionHref(driveCode, id, lang)` |
| `upload_incomplete`        | `submit.error.uploads` with the labels of the files of the view (a slot with no file in the view shows `upload.stepTitle`) | `upload.stepTitle` to `sectionHref(driveCode, UPLOADS_STEP, lang)`        |
| `refused` `drive_not_open` | `apply.closed` with `formatDateTime(view.closesAt, lang)`                                                                  | none                                                                      |
| `refused` `draft_changed`  | `apply.changed`                                                                                                            | none                                                                      |
| `refused` `not_eligible`   | `submit.error.notEligible`                                                                                                 | none                                                                      |
| `unavailable`              | `apply.unavailable`                                                                                                        | none                                                                      |
| `failed`                   | `submit.error.failed`                                                                                                      | none                                                                      |

`submitErrorsOf`: `checklist_not_ticked` gives `preview.error.checklist` with the field `preview-check-<first item of the answer>`; `declaration_not_ticked` gives `preview.error.declaration` with the field `preview-declaration`; `place_required` gives `preview.error.place`, `place_too_long` gives `preview.error.placeLong` with `max` = `formatNumber(PLACE_MAX, lang)`, `place_invalid` gives `preview.error.placeInvalid`, each with the field `preview-place`.

`submitApplication` maps the answer: `200` with `parseDraftView` gives `submitted` (null gives `failed`); `401` gives `unauthorized`; `409` and `422` by the `error` code (a list key that is not a list of texts gives `failed`); `503` with `drive_unavailable` gives `unavailable`; each other answer, `400`, `404`, `500` and a network error give `failed`. `useDraftSave`: the status `submitted` calls `router.refresh()` (the page then shows the submitted application). `upload/messages.ts`: the refusal `application_submitted` shows the text `submit.locked`.

- [ ] **Step 1: Write the failing tests** (the view fixture of `apply-fixtures.ts` gets the new keys: `state: 'draft'`, `applicationNo: null`, `submittedAt: null`, `place: null`, `applicant: { name: 'ANANYA MONDAL', fatherName: 'BIMAL MONDAL', motherName: 'RINA MONDAL' }`, `checklist` with the 7 items of `wbp_cons_2024`, `declaration` with the set `constable2024`).
  - `preview-steps.test.ts`: `it('TC-R1-16-09 step 5 unlocks only when all steps are complete', ...)` with `stepperStepsOf(view, current, 'en')`:
    (a) 3 sections `complete`, photo and signature `checked`, current `uploads`: step 5 is `{ state: 'notStarted', current: false }` and has no `href`.
    (b) (a) with `service` `incomplete`; (c) (a) with the signature `missing`: step 5 `locked`, no `href`.
    (d) a view with `files: []` and each section `complete`, current the last section: step 5 `notStarted`.
    (e) (a) with current `preview`: step 5 `inProgress` and `current` true; steps 1 to 4 `completed`, each with the `href` `sectionHref('wbp_cons_2024', id, 'en')`.
    (f) (a) with `state: 'submitted'`: 5 steps `completed`; no step has an `href`; exactly 1 step (the last) is current.
    Also: `currentSectionOf` of (a) with `'preview'` is `'preview'`; of (b) with `'preview'` is `'service'`; of (c) with `'preview'` is `'uploads'`; of (a) with `undefined` is `'preview'`; of (c) with `undefined` is `'uploads'`; of (a) with `'submitted'` is `'preview'`; of (f) with `'service'` is `'preview'`. `stepPositionOf(view, 'preview')` is `{ step: 5, total: 5 }`. `HorizontalStepper` renders the steps of (a), (e) and (f) with no error.
  - `preview-notice.test.ts`: `it('TC-R1-16-54 text of each refusal code', ...)`: for `en` and `bn`, each row of the table above gives its text and links (`en`: `profile_incomplete` with `['address']` gives `Complete your profile before you submit. Missing: Address.` and the link `Edit profile` to `/profile`; `section_incomplete` with `['service']` gives `Complete these steps before you submit: Service.` and 1 link `Service` to `/drives/wbp_cons_2024/apply?section=service`; `upload_incomplete` with `['signature']` gives `Add these files before you submit: Signature.`; `drive_not_open` gives `Applications for this drive closed on 5 April 2024, 11:59 pm.`). `submitErrorsOf` gives the 5 field errors. No text contains a code of the table of codes, a number of 3 digits from 400 to 599, or `Error`. With a mocked `fetch`: `submitApplication` gives `unauthorized` for `401`, `failed` for `500`, `unavailable` for `503` `drive_unavailable`, `failed` for a network error, `failed` for `409` with an unknown code, and the status of each code of the table; the request has the method `POST`, the path `/candidate/v1/drives/wbp_cons_2024/application/submit`, `credentials` `same-origin` and the 5 body keys. `saveDraftSection` gives `submitted` for `409` `application_submitted`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/preview-steps.test.ts test/preview-notice.test.ts`
      Expected: FAIL. TC-09 (a) fails: step 5 is `locked`. `preview-notice.test.ts` fails with "Cannot find module".
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-09, TC-R1-16-54"`
- [ ] **Step 4: Write the code** as "Interfaces" gives it.
- [ ] **Step 5: Run.** `pnpm --filter portal test`. Expected: PASS, except the assertion of `apply-layout.test.ts` line 256 if its draft is complete (see the table of Task 10; change it only as the table says).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): preview step in the stepper, submit call, refusal texts"`

---

### Task 8: Portal: the preview step

**Files:**

- Create: in `apps/portal/components/apply/preview`: `checklistText.ts`, `declarationText.ts`, `PreviewGroups.tsx`, `PreviewStep.tsx`, `useSubmit.ts`; `apps/portal/test/preview-step.test.tsx`
- Modify: `packages/ui/src/styles/portal.css`

**Interfaces:**

```ts
// checklistText.ts
/** In English, the label with a lower-case first letter when its second letter is lower case. */
export function labelInSentence(label: string, lang: Lang): string;
/** The text of a box: preview.check.name, .field, .post, .photo or .signature. */
export function checklistTextOf(lang: Lang, view: DraftView, item: ChecklistItem): string;

// declarationText.ts
/** The text of an item: its own text in the language, else the portal text declaration.<set>.<id>.
 *  '' when the portal has no such text. */
export function declarationTextOf(
  lang: Lang,
  declaration: DeclarationView,
  item: DeclarationItemView,
): string;

// PreviewGroups.tsx ('use client')
/** 1 group for each section of the form, then the group of the files. `edit` false: no Edit link. */
export function PreviewGroups(props: { lang: Lang; view: DraftView; edit: boolean }): ReactElement;

// useSubmit.ts ('use client')
export interface Submit {
  errors: readonly { field: string; message: string }[];
  notice: SubmitNotice | undefined;
  busy: boolean;
  errorOf: (field: 'checklist' | 'declaration' | 'place') => string | undefined;
  submit: (form: HTMLFormElement) => void;
}
export function useSubmit(options: { lang: Lang; view: DraftView }): Submit;

// PreviewStep.tsx ('use client')
export function PreviewStep(props: {
  lang: Lang;
  view: DraftView;
  step: number;
  total: number;
}): ReactElement;
```

Markup of `PreviewStep` (inside `<form id="rb-apply-form" tabIndex={-1} method="post" noValidate>`): a `StepCard` with `id="rb-apply-section"`, the title `apply.step.preview`, `primaryLabel` `preview.submit`, `busy`. In the body, in this order:

1. The notice: `<div id="rb-submit-notice" tabIndex={-1}>` with a `Notice` (`tone="danger"`, `announce`), its text and its links. It takes the focus when it shows.
2. `ErrorSummary` with the errors.
3. `PreviewGroups` with `edit`. Each group: `<div className="rb-grouphead"><h3>{title}</h3><a className="rb-grouphead-link" href={sectionHref(...)} aria-label={t(lang, 'preview.editGroup', { group: title })}>{t(lang, 'profile.edit')}</a></div>` and a `<dl className="rb-kv rb-preview-list">`. The click of the link calls `event.preventDefault()`, `requestSettle()` and `router.push(href)` (P15). The first group starts with the rows `profile.field.name`, `profile.field.fatherName`, `profile.field.motherName` (from `view.applicant`; null shows `profile.notGiven`). Then 1 row for each visible field of the section: the label and `displayValue(field, view.values[field.id], lang)` (`''` shows `profile.notGiven`). The first group ends with the text `preview.profileNote`. The last group has the title `upload.stepTitle` and 1 row for each file of `view.files`: a `FilePreview` for a checked photo or signature; `preview.fileUploaded` with `formatFileSize` for a checked document; `upload.missing` for a missing file.
4. `<fieldset className="rb-fieldset" id="preview-checklist" aria-describedby=...>` with the `legend` `preview.checklist.legend`, the text `preview.checklist.lead`, and 1 `<label className="rb-choice"><input type="checkbox" name="checklist" value={item.id} id={`preview-check-${item.id}`} /><span>{checklistTextOf(...)}</span></label>` for each item of `view.checklist`. With an error: the error text under the legend and `aria-invalid="true"` on each box that is not ticked.
5. `<h3>` `preview.declaration.title`; `<ol className="rb-declare-list">` with 1 `li` for each item (`declarationTextOf`); `<label className="rb-choice"><input type="checkbox" name="declaration" id="preview-declaration" /><span>{t(lang, 'preview.declaration.agree')}</span></label>` with its error text.
6. `TextField` with `id="preview-place"`, `name="place"`, the label `preview.place`, `required`, `autoComplete="off"`. (Review fix 3: no `maxLength`; `maxlength` counts UTF-16 units before NFC, `parsePlace` counts code points after NFC.)
7. The text `preview.lockNote`.

`useSubmit.submit(form)`: a second call while a run is active does nothing (a `running` ref, as `useDraftSave`). The old errors and the old notice go first with `flushSync`. Client check: the items of `view.checklist` that are not in `new FormData(form).getAll('checklist')` give the error `preview.error.checklist` with the field `preview-check-<first missing id>`; no `declaration` gives `preview.error.declaration`; `parsePlace` not ok gives its text. With an error: no request. Else `submitApplication(view.driveCode, { version: view.version, checklist, declaration: true, place, language: lang })`. Result `submitted`: `requestSettle()`, `router.replace(sectionHref(view.driveCode, SUBMITTED_STEP, lang))`, `router.refresh()`; the form stays busy. `unauthorized`: `window.location.assign(applyLogInHref(view.driveCode, lang))`. `refused` `draft_changed`: `requestSettle(t(lang, 'apply.changed'))` and `router.refresh()`. `refused` `drive_not_open`: `router.refresh()`. Each other result: `submitErrorsOf` for the errors and `submitNoticeOf` for the notice. `PreviewStep` calls `useSettleOnMount()` and `useDocumentTitle([title, view.names[lang]], errors.length > 0, lang)`.

CSS (`portal.css`, each selector with `.rb-portal`):

- `.rb-portal .rb-declare-list { list-style: lower-alpha; padding-inline-start: 1.5rem; margin: 0 0 0.75rem; }`
- `.rb-portal .rb-preview-list { margin: 0 0 0.75rem; }`
- `.rb-portal .rb-stepcard-body .rb-choice { min-block-size: var(--density-control-h); }` (on a phone this token is 44 px, so each checkbox target is 44 px high: TC-R1-16-49). If `.rb-choice` has this size already in the compact scope, do not add the rule.

- [ ] **Step 1: Write the failing tests** in `preview-step.test.tsx` (jsdom, `@testing-library/react`; mock `next/navigation` and `lib/candidate-api.client` as `apply-form-layout.test.ts` does; render inside `ApplyLive`).
  - `it('TC-R1-16-14 hidden fields and empty optional answers', ...)`: a view with `msp` false (the 2 fields that depend on it are not in `visibleFields`), an optional text field `t1` in the form with no value, and `files` with only the photo and the signature. In `en` and `bn`: no `dt` has the label of a hidden field; no row for a document; the row of `t1` shows `Not given` (`bn`: `t('bn', 'profile.notGiven')`); no `dd` has the text `undefined`, `null` or an empty text.
  - `it('TC-R1-16-18 place: length on the page', ...)`: the `Place` input has no `maxlength` (review fix 3) and has `required`; 51 `A` and 50 Bengali letters with U+09DC, U+09DD, U+09DF give `Enter a place of 50 characters or fewer.` and 0 calls; 50 emoji are sent. With each box ticked: 50 `A` and a submit gives 1 call of `submitApplication` with `place` of 50 `A`; 3 spaces give the error `Enter the place.`, 0 calls, and `aria-invalid="true"` on the input.
  - `it('TC-R1-16-19 Bengali texts of the checklist and declaration', ...)`: in `bn` with the view of `P1`: the lead is `t('bn', 'preview.checklist.lead')`; the box of the date of birth has the text `আমার জন্ম তারিখ: ১৫ জুন ১৯৯৫`; the box of the name has `আমার নাম ANANYA MONDAL`; the 2 upload boxes, the declaration label and (after an empty submit) the 3 error texts are the `bn` values. With a view whose `declaration.set` is `si2024`: 6 `li`, each equal to `t('bn', 'declaration.si2024.<id>')`. With a `declaration` of the source `drive`: the `li` texts are the `bn` texts of the items.
  - `it('TC-R1-16-15 (unit) the box texts in English', ...)`: the 7 labels are `My name is ANANYA MONDAL`, `My date of birth is 15 June 1995`, `My gender is Male`, `My category is General`, `My state of domicile is West Bengal`, `I have checked my uploaded and cropped photo`, `I have checked my uploaded and cropped signature`; `labelInSentence('HS passed', 'en')` is `'HS passed'`. A `post` item with the value `UB` gives `My post is SI (UB)`.
  - `it('TC-R1-16-17 (unit) errors before the request', ...)`: an empty submit: 0 calls; the summary heading is `There are 3 problems`; the 3 links have the texts `Tick each box of the checklist.`, `Tick the declaration.`, `Enter the place.` and the `href` `#preview-check-name`, `#preview-declaration`, `#preview-place`.
  - `it('TC-R1-16-52 (unit) a second press sends no second request', ...)`: `submitApplication` returns a promise that stays open; 2 submits of the form give 1 call.
  - `it('TC-R1-16-51 (unit) a server refusal keeps the ticks', ...)`: the result `profile_incomplete` with `['address']`: `#rb-submit-notice` has the focus and holds 1 `[role="alert"]` with the text and the link `Edit profile` (`href="/profile"`); each box stays checked and the place stays `Kolkata`; `router.replace` was not called.
  - `it('TC-R1-16-59 the preview escapes the values', ...)`: a view with a text value `<b>3</b>` and the applicant name `<img src=x onerror=alert(1)>`: the texts show as typed; the container has 0 `img[src="x"]` and 0 `b`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/preview-step.test.tsx`
      Expected: FAIL, "Cannot find module '../components/apply/preview/PreviewStep'".
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-16-14, -18, -19, -59, and the unit parts of -15, -17, -51, -52"`
- [ ] **Step 4: Write the code** as "Interfaces" gives it. No field ID, no drive code and no `console.` call in the new files.
- [ ] **Step 5: Run.** `pnpm --filter portal test`; `pnpm --filter @prb/ui exec vitest run test/portal-scope.test.ts`; `pnpm --filter @prb/repo-tests exec vitest run src/application-draft-source.test.ts src/application-submit-source.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): preview step with the checklist, the declaration and the place"`

---

### Task 9: Portal: the confirmation, the read-only application, and the wiring

**Files:**

- Create: `apps/portal/components/apply/preview/SubmittedPanel.tsx`, `SubmittedScreen.tsx`; `apps/portal/test/submitted-screen.test.tsx`
- Modify: `apps/portal/components/apply/ApplyScreen.tsx`, `apps/portal/components/apply/upload/UploadStep.tsx`

**Interfaces:**

```ts
// SubmittedPanel.tsx ('use client'): the confirmation. It calls useSettleOnMount().
export function SubmittedPanel(props: { lang: Lang; view: DraftView }): ReactElement;
// SubmittedScreen.tsx: the page of a submitted application (P13).
export function SubmittedScreen(props: { lang: Lang; view: DraftView }): ReactElement;
```

`SubmittedScreen`: `ApplyFrame` with `current={PREVIEW_STEP}` and `eligibility={[]}`; inside it `ApplyLive` with: `DocumentTitle` (`submitted.title`, the drive name); `SubmittedPanel`; `ReadOnlyAnswers` with each section; `ReadOnlyFiles`; a `section.rb-panel` with the `h2` `preview.declaration.title`, the `ol.rb-declare-list` of the declaration, and a `dl.rb-kv` with `preview.place` and the place.

`SubmittedPanel`: `<section className="rb-panel" aria-labelledby="rb-apply-section-title">` with `<h2 id="rb-apply-section-title">` `submitted.title`; a `dl.rb-kv` with `submitted.number` and `<span className="rb-id">{view.applicationNo}</span>`, and `profile.field.name` with `view.applicant.name`; the text `submitted.on` with `formatDateTime(view.submittedAt, lang)`; `<Button variant="primary" inactive describedBy="rb-pay-note">` `submitted.pay`, and `<p id="rb-pay-note">` `submitted.payNote`. The id of the heading is `SECTION_HEADING_ID`, so `useSettleOnMount` puts the focus on it after the submit.

`ApplyScreen`: first `if (view.state === 'submitted') return <SubmittedScreen lang={lang} view={view} />;`. The title of the step `preview` is `apply.step.preview`. In the open branch: `current === PREVIEW_STEP` renders `<PreviewStep key={`preview:${String(view.version)}`} ... />`. The branch `view.window !== 'open'` does not change (a draft after the last date shows the read-only answers).

`UploadStep`: when no file is missing at "Save and continue", in place of `setComplete(true)` and `announce(...)`: `requestSettle(t(lang, 'upload.stepDone'))`, `router.push(sectionHref(view.driveCode, PREVIEW_STEP, lang))`, `router.refresh()`. Remove the state `complete` and its `Notice`. The key `upload.stepDone` stays in the JSON files. Do not change another line of this file: R1-60 changes it at the same time.

- [ ] **Step 1: Write the failing tests** in `submitted-screen.test.tsx`:
  - `it('TC-R1-16-48 (unit) the confirmation', ...)`: a submitted view (`applicationNo` `'WC24000001'`, `submittedAt` `'2024-03-10T06:30:00.000Z'`, `place` `'Kolkata'`): the `h2` `Application submitted`; `Application number` with `WC24000001`; `Submitted on 10 March 2024, 12:00 pm`; the button `Pay the fee` has `aria-disabled="true"` and `aria-describedby` of the element with the text `Payment is not open yet.`; the text of the container has no `R1-18`. In `bn`: the time has Bengali digits and the number is `WC24000001`.
  - `it('TC-R1-16-50 (unit) the form is read-only after the submit', ...)`: `ApplyScreen` with the submitted view and each `sectionParam` of `undefined`, `'personal'`, `'service'`, `'uploads'`, `'preview'`, `'submitted'`: 0 `input`, `select`, `textarea`; 0 buttons with the names `Save and continue`, `Submit application`, `Choose file`, `Replace`; 0 links `Edit`; 0 checkboxes; the texts `Home Guard`, `3` and `Kolkata` show; exactly 1 `h1`.
  - `it('TC-R1-16-59 the confirmation escapes the values', ...)`: the place `<img src=x onerror=alert(1)>` shows as text; 0 `img[src="x"]`.
  - `it('TC-R1-16-11 (unit) a locked preview shows the first open step', ...)`: `ApplyScreen` with a draft whose signature is missing and `sectionParam` `'preview'`: the `h2` is `Photo, signature and documents`; 0 checkboxes with the name `checklist`; no button `Submit application`.
  - `it('TC-R1-16-10 (unit) a complete upload step goes to the preview', ...)`: `UploadStep` with each file checked; a submit of the form calls `router.push('/drives/wbp_cons_2024/apply?section=preview')`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/submitted-screen.test.tsx`
      Expected: FAIL, "Cannot find module '../components/apply/preview/SubmittedScreen'".
- [ ] **Step 3: Commit.** `git commit -m "test(red): unit parts of TC-R1-16-10, -11, -48, -50, -59"`
- [ ] **Step 4: Write the code** as "Interfaces" gives it.
- [ ] **Step 5: Run.** `pnpm --filter portal test`. Expected: PASS, except the existing unit test of the upload step that expects the notice `upload.stepDone` (change it as the table of Task 10 says). `pnpm --filter @prb/repo-tests exec vitest run src/application-submit-source.test.ts` passes.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): confirmation and read-only view of a submitted application"`

---

### Task 10: Portal e2e, accessibility, and the existing tests

**Files:**

- Create: `apps/portal/e2e/profile/drives/submit-world.ts`, `preview.spec.ts`, `submit-flow.spec.ts`, `submit-a11y.spec.ts`
- Modify: `apps/portal/e2e/profile/drives/apply-world.ts` (reset, P18), and the existing tests of the table below

**Interfaces:**

```ts
// e2e/profile/drives/submit-world.ts. It imports from './upload-world', './layout-world', '../world'.
export const PREVIEW = `${W}?section=preview`;
export const CONF = `${W}?section=submitted`;
export const S = '/candidate/v1/drives/wbp_cons_2024/application/submit';
/** D4: draftD3 + the photo and the signature checked through upload.apiUpload. */
export function draftD4(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who?: CandValues,
): Promise<AccountInput>;
/** Ticks each box of the checklist and the declaration and types the place. */
export function fillPreview(page: Page, place?: string): Promise<void>;
/** D4, then the POST of the submit through page.request (200). */
export function submitted(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
): Promise<AccountInput>;
/** The application rows of the drive database, ordered by id. */
export function applicationRows(code?: string): Promise<Row[]>;
```

`apply-world.ts` (P18): in the reset loop, after the delete of `application_draft`: `delete from public.summary_outbox`, `delete from public.application`, `alter sequence public.application_no_seq restart with 1`. The JPEG bytes of `draftD4` come from the JPEG helpers of `@prb/files/test-support` (a photo of 138 x 177 and a signature of 350 x 90 inside the KB limits of `wbp_cons_2024`).

- [ ] **Step 1: Write the specs.** Each test sets the clock to `T1`. `V1280` and `V390` come from `e2e/helpers.ts`.
  - `preview.spec.ts`:
    - `test('TC-R1-16-10 from the upload step to the preview', ...)`: `D4`, `V1280`, `W?section=uploads`; click `Save and continue`. `await expect(page).toHaveURL(ORIGIN + PREVIEW)`; the `h2` `Preview and submit` is focused; in the stepper, step 5 has `aria-current="step"` and the state `In progress`, steps 1 to 4 `Completed`; the card head shows `Step 5 of 5`.
    - `test('TC-R1-16-11 the locked preview cannot open by its URL', ...)`: `draftD3` (no file); open `PREVIEW`. The `h2` is `Photo, signature and documents`; 0 checkboxes; no textbox `Place`; no button `Submit application`; step 5 shows `Locked`.
    - `test('TC-R1-16-12 groups, values and Edit links', ...)`: `D4`, `V1280`, `PREVIEW`. The `h3` texts of the step card start with `Personal details`, `Service`, `Education`, `Photo, signature and documents` in this order. 4 links with the names `Edit Personal details`, `Edit Service`, `Edit Education`, `Edit Photo, signature and documents` and the `href` `W?section=personal`, `...service`, `...education`, `...uploads`. The texts `ANANYA MONDAL`, `15 June 1995`, `Male`, `General`, `West Bengal`, `Home Guard`, `3`, `2011`, `Yes`, `2013` show in the groups. The images with the alt texts `Photograph that you uploaded` and `Signature that you uploaded` are visible and `naturalWidth > 0` (`expect.poll`). The groups have 0 `input` with a `name`.
    - `test('TC-R1-16-13 an Edit link opens the step', ...)`: click `Edit Service`. The URL is `W?section=service`; the `h2` `Service` is focused; the radio `Home Guard` is checked and the years box has `3`. The draft row has the version of before the click.
    - `test('TC-R1-16-15 checklist boxes and their texts', ...)`: the group with the name `Checklist` holds the lead text of the legacy heading and 7 checkboxes, none checked, with the 7 labels of Task 8 in order. A click on the text of the first label checks its box.
    - `test('TC-R1-16-16 declaration of the drive and the place', ...)`: `wbp_cons_2024`: an ordered list of 5 items with the texts `declaration.constable2024.a` to `.e`; then 1 checkbox `I agree to the declaration above.`, not checked; the textbox `Place` has `required`, no `maxlength` (review fix 3), the mark `*` and no value. Then a draft `D4s` on `/drives/wbp_si_2024/apply?section=preview` (the account of "Changes to the test-case file"): 6 items `a` to `f`; a checkbox `My post is <label of the chosen post option>`.
    - `test('TC-R1-16-17 errors before the request; focus on the summary', ...)`: record each `POST` request; click `Submit application` with nothing ticked. 0 `POST`. The error summary is focused; its heading is `There are 3 problems`; its links are `Tick each box of the checklist.`, `Tick the declaration.`, `Enter the place.` in this order; the error texts show under the checklist legend, the declaration box and `Place`; `await expect(page).toHaveTitle(/^Error: /)`.
  - `submit-flow.spec.ts`:
    - `test('TC-R1-16-46 no page without a session', ...)`: `submitted(...)` in a setup context; in a context with no cookie, `request.get` of `PREVIEW` and `CONF` with `maxRedirects: 0`: each status is from 300 to 399 and the `location` is `/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply`; no body has `WC24000001`, `ANANYA`, `Kolkata` or `1995`.
    - `test('TC-R1-16-48 full flow at 1280 px', ...)`: `D4`, `V1280`, `PREVIEW`; `fillPreview(page, 'Kolkata')`; wait for the response of `S` and click `Submit application`. Exactly 1 `POST` of `S`, status `200`. `toHaveURL(ORIGIN + CONF)`. The breadcrumb, the `h1` `WBP Constable / Lady Constable 2024`, the strip and the stepper with 5 steps `Completed` show. The `h2` `Application submitted` is focused. `Application number` with `WC24000001`; `Submitted on 10 March 2024, 12:00 pm`; the button `Pay the fee` has `aria-disabled="true"`; the text `Payment is not open yet.` shows. The text of `body` has no `R1-18`. The header has the links `Dashboard`, `My applications`, `Admit cards`.
    - `test('TC-R1-16-49 full flow on a phone', ...)`: the same at `V390`. On the preview and on `CONF`: `document.documentElement.scrollWidth` is `390`; `findReflowProblems(390)` is `[]`; the box of each `label.rb-choice` of the step and of `Submit application` is at least 44 x 44 px; the stepper line shows `Step 5 of 5: Preview and submit`; the right edge of each image is at most 390.
    - `test('TC-R1-16-50 the form is read-only after the submit', ...)`: `submitted(...)`; open `W`, `W?section=personal`, `...service`, `...uploads`, `...preview`. On each page: `WC24000001` shows; 0 `input`, `select`, `textarea` with a `name` in `main`; 0 buttons `Save and continue`, `Submit application`, `Choose file`, `Replace`; 0 links `Edit`; 0 checkboxes in `main`; `Home Guard`, `3` and `Kolkata` show.
    - `test('TC-R1-16-51 a server refusal on the page; D5 profile link', ...)`: `D4`; `fillPreview`; remove the address of the profile as the superuser in `prb_central` (the helper that the R1-14 e2e test of `profile_incomplete` uses; if there is none, a `delete` of the address columns with `session_replication_role = replica`, as the resets do); click `Submit application`. The `POST` answers `409`. `#rb-submit-notice` is focused and holds an alert with `Complete your profile before you submit. Missing: Address.` and the link `Edit profile` with `href="/profile"`. Each box is checked; `Place` has `Kolkata`; the URL is `PREVIEW`; `WC24000001` does not show; the text of `main` has no `409` and no `profile_incomplete`.
    - `test('TC-R1-16-52 double press of Submit application', ...)`: `fillPreview`; `dblclick` on `Submit application`. Exactly 1 `POST` of `S`. `CONF` shows `WC24000001` 1 time (`visibleCount`). `applicationRows()` has 1 row.
    - `test('TC-R1-16-53 second tab submits after the first', ...)`: 2 pages of 1 context on `PREVIEW`, both filled. Submit in tab A and wait for `CONF`. Submit in tab B: tab B shows `CONF` with `WC24000001`; 0 alerts in `main`; 1 `application` row.
    - `test('TC-R1-16-62 no candidate value in the browser log', ...)`: `page.on('console')`, `page.on('pageerror')` and `page.on('request')` from the start; run the flows of TC-48 and TC-51. No console text and no page error has `ANANYA`, `15 June 1995`, `1995-06-15`, `Kolkata` or `WC24000001`. The origin of each request is `ORIGIN` or `FILES_ORIGIN`.
  - `submit-a11y.spec.ts` (`test.setTimeout(90_000)`):
    - `test('TC-R1-16-55 axe in Standard, Dark and High contrast', ...)`: for `light`, `dark`, `contrast`, for `en` and `bn`, at `V1280` and `V390`: `axeViolations` (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) is `[]` on: the preview with no error; the preview with the 3 errors; the preview with the notice of TC-51; `CONF`; the read-only `W?section=service`. Each page has 1 `h1` and 1 `main#main`; no heading level is skipped (read the levels in the DOM order); the button `Pay the fee` has the visible text `Payment is not open yet.` as its description. Use the theme and language helpers of `layout-a11y.spec.ts`.
    - `test('TC-R1-16-56 Bengali flow', ...)`: `/bn` + `PREVIEW` at `V1280` and `V390`: the lead, the boxes, the declaration and the button have the `bn` texts; the date box shows `১৫ জুন ১৯৯৫`; type `কলকাতা`; submit. The URL is `/bn` + `CONF`; the time has Bengali digits; the number is `WC24000001`; the `application` row has the place `কলকাতা`; `cutTexts(page, 'label, li, legend')` is `[]`; `findReflowProblems(width)` is `[]`.
    - `test('TC-R1-16-57 keyboard only, and focus after error and after submit', ...)`: at `V1280`, with the keyboard only. From the `h2` of the step, the `Tab` order in the step card is: the 4 `Edit` links, the 7 boxes, the declaration box, `Place`, `Submit application` (no `li` of the declaration takes the focus). Each focused element has an outline of 3 px (computed style `outline-width`, tolerance 0.5 px). `Space` ticks 6 boxes and the declaration; type the place; `Enter` on `Submit application`: the error summary is focused with 1 link; `Enter` on the link `Tick each box of the checklist.` puts the focus on the box that is not ticked. `Space`, then submit again: the `h2` `Application submitted` is focused.
- [ ] **Step 2: Run.** Build the portal. Run the 3 specs.
      Run: `cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project=profile e2e/profile/drives/preview.spec.ts e2e/profile/drives/submit-flow.spec.ts e2e/profile/drives/submit-a11y.spec.ts`
      Expected: PASS. These specs test the code of Tasks 5 to 9, so they have no red state in this task; a failure is a defect of an earlier task. Repair it there with a failing unit or integration test first (`delivery.md` §2 step 4).
- [ ] **Step 3: Commit.** `git commit -m "test(e2e): TC-R1-16-10 to -13, -15 to -17, -46, -48 to -53, -55 to -57, -62"`
- [ ] **Step 4: TC-R1-16-60, the existing tests.** Run all unit tests and all portal e2e specs. Change only these assertions, and name each in the PR body:

  | Test                                                                                                                                                                                                                                                              | Change                                                                                                                                                                      | Reason                                                          |
  | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
  | `apps/api/test/draft-start.test.ts` (the full view) and `packages/application/test/view.unit.test.ts`                                                                                                                                                             | The view has the new keys                                                                                                                                                   | Task 3                                                          |
  | Tests of `packages/drives` and other packages with a full `DriveFacts`                                                                                                                                                                                            | `previewChecklist: null`, `declaration: null`                                                                                                                               | Task 1                                                          |
  | Tests with the list of the drive migration names                                                                                                                                                                                                                  | `'0010_application_submit'`                                                                                                                                                 | Task 2                                                          |
  | `apps/portal/test/apply-layout.test.ts` line 256 (TC-R1-59-18), `e2e/profile/drives/layout-frame.spec.ts` lines 172 and 230 (TC-R1-59-15), `layout-upload.spec.ts` line 53 (TC-R1-59-17)                                                                          | Keep `Locked` when the draft of the test is not complete (no change). When the draft has each section and each file complete, the expected state of step 5 is `Not started` | Revamp §6.2 item 3: "Locked until ... all steps are complete"   |
  | TC-R1-59-43                                                                                                                                                                                                                                                       | The same rule as the line above                                                                                                                                             | The same                                                        |
  | The unit and e2e tests of the upload step that press `Save and continue` with each file checked and expect the notice `All photo, signature and document uploads are saved.` (search this text and `upload.stepDone` in `apps/portal/test` and `apps/portal/e2e`) | The page goes to `?section=preview`; the `h2` `Preview and submit` is focused                                                                                               | Task 9; R1-15 planner decision P17 ("R1-16 adds the next step") |
  | Tests that count the rows of `application` or `summary_outbox` after another test of the same file                                                                                                                                                                | No change is expected (P18 resets the rows)                                                                                                                                 | Report a failure to the lead agent                              |

  A test that fails and is not in this table: stop and report it. Do not change it.

- [ ] **Step 5: Run all.** `pnpm lint && pnpm typecheck && pnpm format:check`; `pnpm turbo run test`; all portal e2e specs of the project `profile`. Expected: PASS. `git grep -nE "\.(skip|only)\(" -- apps packages` shows no new line (compare with `main`).
- [ ] **Step 6: Commit.** `git commit -m "test: TC-R1-16-60 existing tests follow the preview step and the new view keys"`

---

### Task 11: Coverage, documents, roadmap, pull request

**Files:**

- Modify: `README.md`, `ROADMAP.md`

- [ ] **Step 1: TC-R1-16-64 coverage.** Run `pnpm --filter <name> test` for `@prb/drives`, `@prb/application`, `@prb/eligibility`, `@prb/audit`, `@prb/db`, `@prb/ui`, `api`, `portal`. The line coverage of each is 80 % or more. In the reports, `apps/api/src/application/application-submit.service.ts`, `application.store.ts` and `packages/application/src/number.ts` have 95 % or more. For a line with no test, write a failing test first, commit it as `test(red)`, then repair. If the coverage configuration of `apps/api` and `@prb/application` has per-file thresholds, add these 3 files with `lines: 95`; if it has none, write the 3 values in the PR body.
- [ ] **Step 2: README.** Add a section "Final submit (R1-16)" next to the sections of R1-14 and R1-15: the route `POST /candidate/v1/drives/<code>/application/submit` with the 5 body keys; the table of codes of this plan; the order of the checks; the lock (`409` `application_submitted`); the drive migration `0010_application_submit` (the sequence `application_no_seq`, the new columns, the trigger `application_draft_lock`); the number format (8 characters up to 999,999, then longer; gate 2); the 2 keys of the drive file with 1 example; the default declaration sets and the rule "a new wording is a new set name"; the log events `application_submitted`, `application_submit_refused`, `application_submit_repeated`. If a repository test pins the README sections, follow its form.
- [ ] **Step 3: ROADMAP.** Set only the row R1-16: state `review`, the plan link `[item plan](docs/superpowers/plans/items/R1-16-preview-submit.md)`, and the PR link when it exists.
- [ ] **Step 4: Check the migration name.** `git fetch origin main && git ls-tree --name-only origin/main packages/db/migrations/drive/`. If `main` has a file `0010_*`, rename this file to the next number, change each list of names and the README, and run `pnpm --filter @prb/db test` again.
- [ ] **Step 5: Run the static checks and commit.** `pnpm lint && pnpm typecheck && pnpm format:check`. `git commit -m "docs: final submit in the README; R1-16 in review"`
- [ ] **Step 6: PR body.** Use `.github/pull_request_template.md`. Include: the lead decisions L1 to L9; the planner decisions P1 to P20; the table of the changed existing tests (Task 10); the answer to brief item 4 ("text keys", L2); the sections "Design conflicts" and "Open questions for the owner" of this plan, each question with its options and the recommendation; the note that no file of `drives/` changed and no `v2.json` was added.

---

## Test case map

| TC  | Task                | TC  | Task         | TC  | Task         | TC  | Task             |
| --- | ------------------- | --- | ------------ | --- | ------------ | --- | ---------------- |
| 01  | 1                   | 17  | 8 (unit), 10 | 33  | 6            | 49  | 10               |
| 02  | 1                   | 18  | 8            | 34  | 3 (view), 6  | 50  | 9 (unit), 10     |
| 03  | 1                   | 19  | 4 (texts), 8 | 35  | 5            | 51  | 8 (unit), 10     |
| 04  | 3 (sets), 4 (texts) | 20  | 5            | 36  | 5            | 52  | 8 (unit), 10     |
| 05  | 3                   | 21  | 3 (body), 5  | 37  | 5            | 53  | 10               |
| 06  | 2                   | 22  | 5            | 38  | 5            | 54  | 4 (texts), 7     |
| 07  | 2                   | 23  | 5            | 39  | 5            | 55  | 10               |
| 08  | 6                   | 24  | 5            | 40  | 6            | 56  | 10               |
| 09  | 7                   | 25  | 5            | 41  | 6            | 57  | 10               |
| 10  | 9 (unit), 10        | 26  | 3 (body), 5  | 42  | 6            | 58  | 4                |
| 11  | 9 (unit), 10        | 27  | 3 (body), 5  | 43  | 6            | 59  | 6 (static), 8, 9 |
| 12  | 10                  | 28  | 3 (place), 5 | 44  | 5            | 60  | 10               |
| 13  | 10                  | 29  | 5            | 45  | 6            | 61  | 6                |
| 14  | 8                   | 30  | 5            | 46  | 10           | 62  | 10               |
| 15  | 8 (unit), 10        | 31  | 5            | 47  | 5            | 63  | 5                |
| 16  | 10                  | 32  | 6            | 48  | 9 (unit), 10 | 64  | 11               |

Each of the 64 test cases has a task. No test case is in "Design conflicts".

## After R1-60 (owner decision of 2026-12-15)

R1-60 (PR #84) merged first. The owner decided that R1-60 owns the upload declarations. The merge
of `main` into this branch changed the item as follows (the task steps below keep the text as
planned before; this section wins where they differ):

- The drive migration is `0011_application_submit.sql`. It has no column `upload_declarations`
  (not in `application`, not in `application_draft`). It adds `application.declarations` (`jsonb`,
  an object), part of `application_submitted_check`.
- The submit reads `application_draft.declarations` with `storedDeclarationsOf`, after the upload
  check: a declaration that is not stored or that has an old `textVersion` gives `422`
  `upload_declarations_missing` with the list `declarations` (`photo`, `signature`, in order) and no
  write. Else the 2 objects go into `application.declarations` and into the audit `new_value`
  (`declarations`). `apps/api/src/application/upload-declarations.ts` is removed.
- The PUT of a declaration (`/application/declarations/:declarationId`) of a submitted application
  gives `409` `application_submitted` before each other check; an update that the trigger
  `application_draft_lock` refuses also gives `409` (TC-R1-16-66).
- The preview keeps its own 2 checklist boxes `photo` and `signature`. Its notice shows
  `upload_declarations_missing` with a link to the upload step (focus on the notice).
- The upload step of R1-60 goes to the preview step when each file and both declarations are
  stored (no notice `upload.stepDone`; the live region reads it). Step 5 of the stepper opens
  only when the upload step is complete, so the declarations count too.

## Design conflicts

1. **Design §8.4 (corrigendum, item 3): "The system changes nothing before this approval." Brief item 6 and L4: the submit checks "with the current published version".** R1-14 follows §8.4: a draft keeps the version it started with until the corrigendum re-check of a PRB admin. With L4, a version 2 that is published changes the result of a submit at once (TC-R1-16-23), before a re-check is approved. A second effect: the preview page shows the draft with its own version (the form, the checklist and the declaration of version 1), and the submit checks with version 2. The candidate can then tick a checklist that the server does not accept (`400` or `422`), or agree to a declaration text that is not the text of the stored version. **Proposal:** keep L4 for the rule check (a published version is an approved version, design §8.4 item 1), and ask the owner to choose: (a) as built: the submit uses the current version, and the preview stays on the version of the draft; (b) the submit uses the version of the draft, and the corrigendum re-check moves the drafts (design §8.4 as written; then TC-R1-16-22 and TC-R1-16-23 change); (c) the read of a draft also uses the current version when all sections stay complete. The planner recommends (b) if the owner wants no change to the design, and (a) if the brief wins. The code change between (a) and (b) is 1 line of `ApplicationSubmitService` (`current` or the drive of `row.configVersion`). **Closed by the owner decision of 2026-12-15: option (b).** The submit uses the drive of `row.configVersion` (`versionDrive`); TC-R1-16-22 and TC-R1-16-23 changed to this rule.
2. **Design §7: "In each drive, only the first complete application stays valid. The system holds the others for a decision by the PRB admin."** The plan of R1-08 gave this rule to R1-16 (the call of `linkedAccountsOf` at the submit, the state "held", the queue of held applications). The brief of R1-16 does not have it, and no test case covers it. An application is "complete" only after the server check of the payment (design §6.2 step 3), so the rule cannot act at the submit. **Proposal:** R1-16 does not build it. The lead agent adds a roadmap item for it after R1-18 (or puts it into R1-18), and corrects the note of the R1-08 plan. The README line that names R1-16 for this rule changes in that item.
3. **Revamp §10: the declaration has "the "have / have not" wording from the criminal-investigation answer", and "the 2 stored upload declarations (8.7)".** The field of the answer does not exist before R1-61, and R1-60 is not on `main`. **Proposal:** as L2 and L9: the legacy wording of each drive shows as it is; `choiceField` is ready and null; the upload declarations are copied only when the draft has them. R1-61 sets `choiceField` and adds the choice; the item that merges second (R1-16 or R1-60) joins the column `upload_declarations`.
4. **Revamp §8.7: R1-16 "shows them in the preview checklist".** R1-16 shows the 2 upload checks as boxes that the candidate ticks again in the preview. It does not show the stored records of R1-60 (their time and language). **Proposal:** keep the 2 boxes; R1-60 or a later item shows the stored records if the owner wants them.

5. **Review fix 6 (b) of PR #83: "a row with the state `'submitted'` has `submitted_at`".** R1-04 (TC-R1-04-26, -36, -37, -53, -55) releases or moves the candidate of an application with the state `'submitted'`, and `application_submitted_check` needs a `candidate_id` when `submitted_at` is set. Both cannot be true. As built: the check reads `submitted_at` only (the submit sets the state and `submitted_at` together, and `readApplication` reads only rows with `submitted_at`). Options: (a) as built; (b) add the state rule and drop the `candidate_id` part of the check (a submitted application can lose its candidate, as R1-04); (c) add the state rule and change the R1-04 test cases so that only a row that is not submitted loses its candidate. The lead or the owner decides.

## Open questions for the owner (for the PR body)

| No.  | Question                                                                                                                                                                                                                                                                                                                                                                           | Options                                                                                                                             | Recommendation                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OQ1  | Application number format. See L3.                                                                                                                                                                                                                                                                                                                                                 | (a) prefix + 6 digits; (b) 10 characters; (c) a prefix with the year, for example `WC24`; (d) the prefix as a key of the drive file | **Closed by the owner on 2026-12-15: (c)**: prefix + 2-digit year of the drive (from `opensAt` of the drive file) + 6 digits, for example `WC24000123`; it grows past 999,999 (`WC241000000`).                                                                                                                                                                                    |
| OQ2  | **Closed (owner decision of 2026-12-15): (a) now; the full legacy list with R1-61.** Checklist field list. Default: name, date of birth, gender, category, state of domicile, post (when the drive has a post field), photo, signature.                                                                                                                                            | (a) as built; (b) the full legacy list `MST_PreviewCheckList` for each exam, with R1-61                                             | (a) now, (b) with the `v2` drive files of R1-61 (the key `previewChecklist`)                                                                                                                                                                                                                                                                                                      |
| OQ3  | Version at the submit. See "Design conflicts", point 1.                                                                                                                                                                                                                                                                                                                            | (a), (b), (c) of point 1                                                                                                            | **Closed by the owner on 2026-12-15: (b)**, the version of the draft                                                                                                                                                                                                                                                                                                              |
| OQ4  | **Closed (owner decision of 2026-12-15): 50.** Place: maximum 50 code points. The legacy length is not in the discovery notes.                                                                                                                                                                                                                                                     | 50; another value                                                                                                                   | **Closed by the owner on 2026-12-15: 50 accepted.** The page has no native `maxlength` (review fix 3): it checks with `parsePlace`, as the server (code points after NFC). `parsePlace` also refuses the bidi controls and U+2028/U+2029 (review fix 4; TC-R1-16-67).                                                                                                             |
| OQ5  | **Closed (owner decision of 2026-12-15): (a).** Confirmation before payment exists: an inactive button `Pay the fee` with the text `Payment is not open yet.`                                                                                                                                                                                                                      | (a) as built; (b) only a text                                                                                                       | (a)                                                                                                                                                                                                                                                                                                                                                                               |
| OQ6  | **Closed (owner decision of 2026-12-15): refuse: 409 `profile_changed` with the checklist digest.** The profile changes between the read of the preview and the submit. As built, the snapshot is the profile at the submit, with no check. The candidate can tick "My name is X" and the application stores a newer value. The confirmation page shows the stored values at once. | (a) as built; (b) the body carries a digest of the checklist values and the server refuses a difference with `409`                  | **Closed by the owner on 2026-12-15: (b), refuse.** The body carries `checklistDigest` (`checklistDigestOf` of `@prb/application/form`: SHA-256 hex of the canonical JSON of the box IDs and their values); the server makes it again at the submit; a difference gives `409` `profile_changed` with no write, and the preview loads the new values for a new tick (TC-R1-16-36). |
| OQ7  | **Closed (owner decision of 2026-12-15): (a).** Default declaration of a drive with no `declaration` key: `si2024` when the form has the Paper-III language field, else `constable2024`. So `kp_si_2023` gets `si2024`.                                                                                                                                                            | (a) as built; (b) a drive file of a new version must have a `declaration`                                                           | (a) now, (b) when the visual editor exists                                                                                                                                                                                                                                                                                                                                        |
| OQ8  | **Closed (owner decision of 2026-12-15): (a).** Item (d) "I have / have not been subjected to ..." shows as the legacy text until R1-61.                                                                                                                                                                                                                                           | (a) as built; (b) hide item (d) until R1-61                                                                                         | (a) (revamp anti-goal 3: no legacy instruction is lost)                                                                                                                                                                                                                                                                                                                           |
| OQ9  | **Closed (owner decision of 2026-12-15): R1-60 owns the declarations.** R1-16 reads `application_draft.declarations` of R1-60, refuses the submit when one is missing or has an old text version (`422` `upload_declarations_missing`), and copies both into `application.declarations`.                                                                                           | (b) the place that R1-60 chooses                                                                                                    | Done in the merge of `main` with R1-60 (TC-R1-16-47, TC-R1-16-65, TC-R1-16-66)                                                                                                                                                                                                                                                                                                    |
| OQ10 | **Closed (owner decision of 2026-12-15): R1-16 does not build it; roadmap row R1-68 takes it.** The rule of design §7 for linked accounts. See "Design conflicts", point 2.                                                                                                                                                                                                        | A new item after R1-18; or in R1-18                                                                                                 | A new item                                                                                                                                                                                                                                                                                                                                                                        |
| OQ11 | **Closed (owner decision of 2026-12-15): (b) with R1-61.** The preview shows the name, the father's name, the mother's name, the form answers and the files. It does not show the address, the contact details and the education of the profile (they are in the snapshot).                                                                                                        | (a) as built; (b) a fifth group "From your profile" with all snapshot values                                                        | (b) with R1-61, which changes the profile                                                                                                                                                                                                                                                                                                                                         |
| OQ12 | **Closed (owner decision of 2026-12-15): (a).** The stored declaration record has the set name and the item IDs, not the text. A released set never changes.                                                                                                                                                                                                                       | (a) as built; (b) also store the text in the language of the tick                                                                   | (a)                                                                                                                                                                                                                                                                                                                                                                               |
| OQ13 | **Closed (owner decision of 2026-12-15): R1-18 confirms.** `payment_state` is `pending` after the submit, and `fee` is the online fee in rupees. R1-18 owns these values.                                                                                                                                                                                                          | —                                                                                                                                   | R1-18 confirms                                                                                                                                                                                                                                                                                                                                                                    |
| OQ14 | **Closed (owner decision of 2026-12-15): (a).** The submit does not check the stored files again against the file limits of the current version.                                                                                                                                                                                                                                   | (a) as built; (b) check again                                                                                                       | (a) (a new limit is a corrigendum)                                                                                                                                                                                                                                                                                                                                                |
| OQ15 | **Closed (owner decision of 2026-12-15): (a).** The pseudo ID `post` in `previewChecklist` is accepted for each drive; a drive with no post field then shows no box.                                                                                                                                                                                                               | (a) as built; (b) the loader refuses it                                                                                             | (a)                                                                                                                                                                                                                                                                                                                                                                               |
