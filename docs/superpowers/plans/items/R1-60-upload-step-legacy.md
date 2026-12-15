# R1-60 Upload Step with the Legacy Content Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as they are.

**Goal:** Put the upload step (`?section=uploads` of `/drives/<code>/apply`) into the R1-59 step card and give it the legacy content: the 3-month photo warning, the photo card and the signature card with the legacy rules and print sizes, the rules and samples window with 4 new sample SVGs, the crop additions (rotate, reset, guide, print-size preview), the document table with "Needed because" and "Download", and the 2 upload declarations stored with the draft.

**Architecture:** The item has 6 parts.

- **Storage (L1).** Drive migration `0010_draft_declarations.sql` adds the column `declarations jsonb` to `application_draft`. `packages/db/src/schema.ts` gets the column type.
- **`@prb/application`.** New file `declarations.ts` (the 2 declaration IDs, their text keys and text versions, the body parser, the pure change function). The draft view gets 3 additive parts: `declarations`, `documents`, `applicantName` (L3). `files` does not change.
- **`apps/api`, candidate group (L2).** 1 new route `PUT candidate/v1/drives/:driveCode/application/declarations/:declarationId` in `ApplicationDraftController`; the method `saveDeclaration` in `ApplicationDraftService` (it uses `contextOf`, `guarded` and `withAudit` as the save of a section). The R1-15 files routes do not change.
- **`@prb/ui`.** New texts in `i18n/en.json` and `bn.json` (new keys only). 4 sample SVG components in `src/content/samples/`, 4 gallery fixtures, 3 optional props of `FileUpload`. All new portal CSS is in `styles/portal.css`; the sample CSS is in `styles/additions.css`.
- **`apps/portal`, pure modules and components.** `needed-because.ts`, `file-rules.ts`, `file-name.ts`, `print-size.ts`, `rotate.ts`, `declarations.ts` (portal), `RulesWindow`, `RulesList`, `DeclarationCheckbox`, `DocumentTable`, `DownloadButton`, `PictureCard`.
- **`apps/portal`, the step.** `UploadStep` renders a `StepCard` with the warning, the 2 cards and the table. The declaration `PUT` goes through the upload queue of the page (`useUploadQueue`), so it never sends an old draft version (L5).

**Tech Stack:** TypeScript, NestJS, Kysely, PostgreSQL 16, Zod, React 19, Next.js (`apps/portal`, `apps/ui-gallery`), plain CSS, Vitest (jsdom and node), supertest, Testcontainers (PostgreSQL, Redis, SeaweedFS), Playwright with `@axe-core/playwright`. No new outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §2, §5 (D3, D4), §6.2 item 4, §6.3, §6.4, §7 (W9, W10), §8.1 to §8.8, §9.1, §12, §13 call 1. Also `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14, §16, §17.1, and `ROADMAP.md` row R1-60. Test cases: `docs/superpowers/plans/items/R1-60-upload-step-legacy.test-cases.md` (70 cases, TC-R1-60-01 to TC-R1-60-70). The row of a test case is the source of each test: its Given, When and Then. This plan gives the task, the file and the assertions that shape the code. The section "Changes to the test-case file" of this plan wins over the row where they differ.

**Branch:** `item/R1-60-upload-step-legacy` from `main` (`docs/process/delivery.md` §2 step 3), unless the lead agent gives another branch.

**Before each command:** `export PATH=/opt/node24/bin:$PATH`. Docker must work: the integration tests and the e2e world start PostgreSQL, Redis and SeaweedFS.

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- A separate database for each drive. The new column is in the drive database.
- No dynamic SQL from user input. All queries use parameters (design §16). The declaration ID is compared with a constant list before a query; it is never in SQL text (TC-R1-60-46).
- Each endpoint checks the login and the permission on the server (design §16). The new route is behind `LoginGuard`; the account comes only from the session (TC-R1-60-52).
- Every data change writes to the audit log (design §14). The only new data change is the stored declaration (TC-R1-60-43, TC-R1-60-44).
- Error responses show no technical detail.
- No secret in code, configuration files, logs or test fixtures. Test data is synthetic. No picture of a real person is in the repository (D4).
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

Lead rules for this item:

- **Do not change:** `.github/workflows/ci.yml`, `apps/console`, each file of `drives/`, each existing migration file, `packages/ui/src/styles/tokens.css`, `packages/ui/src/styles/recipes.css`, the 3 routes of `application-files.controller.ts` and their answers.
- **Not in scope:** live photo (R1-63), preview and submit (R1-16), profile fields (R1-61), the print copy, the upload limits.
- **Texts (L9):** add keys only, in both files. Do not change or remove a key or a value of `main`. The Bengali values are drafts. Only Task 1 changes `en.json` and `bn.json`. A task that needs one more text stops and reports it to the lead agent.
- **CSS:** each new portal rule is in `portal.css` and has `.rb-portal` in each selector. No `!important`. No `px` value for `font-size` or `line-height`. No new colour value in a CSS file. Only Tasks 9 and 10 change `portal.css`; only Task 4 changes `additions.css`.
- **No inline style:** no `style` attribute and no `style={...}` (CSP). A size is in a CSS class or in the `width` and `height` attributes of a `canvas` or an `svg`.
- **Never log a candidate value:** no `console.` call in `apps/portal/components/apply/**` and in `packages/ui/src/**`. The applicant name, the browser file name, a file key and a signed link never go into a log line, a span or an audit value.
- **TDD (L10):** each task has a `test(red)` commit before its code commit. A test that proves "no change" and passes at once is a guard test; its commit is `test(guard)`.
- **e2e tests use web-first waits only.** Do not add `page.waitForTimeout`.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where "Existing tests that change" lists it, or report the test to the lead agent first.
- **Test names** start with the test case ID, for example `it('TC-R1-60-43 ...')`. A unit test that shadows an e2e test case has the ID and a part in brackets, for example `TC-R1-60-27 (step)`.
- A pixel value in a test has a tolerance of 0.5 px, at `size=100` if the test gives no size.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-60. No line is copied.

Points that the reviewers of this item must check:

1. The tick, the draft version and the audit event are in 1 transaction (TC-R1-60-43). A refused or a repeated request writes nothing (TC-R1-60-46 to TC-R1-60-50).
2. The route takes the account only from the session (TC-R1-60-52). The page with no session shows no name and no declaration (TC-R1-60-64).
3. The meaning of each legacy text of revamp §9.1 is in the new English text (anti-goal 3). Compare the table of Task 1 with §9.1 line by line.
4. The page HTML has no signed link; a "Download" asks for a new link at each click; a document is an attachment (TC-R1-60-40, TC-R1-60-41).
5. The rotated JPEG has exactly the pixel size of the drive (TC-R1-60-29); the R1-15 crop math functions keep their signatures and results.
6. No log line, span, audit value or browser console message has the applicant name or the browser file name (TC-R1-60-53, TC-R1-60-67, TC-R1-60-39).
7. No key or value of `en.json` and `bn.json` of `main` changed (TC-R1-60-66). Each existing test that changed is in "Existing tests that change", with its design section.

## Lead decisions (fixed)

These are decisions of the lead agent. They are not owner approvals.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L1  | Drive migration `0010_draft_declarations.sql`: `declarations jsonb not null default '{}'::jsonb` on `application_draft`, with checks (object, small size). Shape `{ photo?: { textKey, textVersion, lang, tickedAt }, signature?: {...} }`. The constants of the 2 declarations are in `@prb/application`. If `main` takes `0010` before the merge, the file gets the next number.                     |
| L2  | Route `PUT candidate/v1/drives/:driveCode/application/declarations/:declarationId`, body `{ version, textVersion, lang, ticked }`. Check order: 400 body; 404 `drive_not_found`, `draft_not_found`; 404 `declaration_not_found`; 409 `drive_not_open`; 409 `declaration_outdated`; same state `200` with no write; 409 `draft_changed`; then 1 transaction (version + 1, the column, the audit event). |
| L3  | The draft view gets `declarations`, `documents` and `applicantName`. `files` stays as R1-15.                                                                                                                                                                                                                                                                                                           |
| L4  | "Needed because" is made in the portal from `requiredIf` with the labels of `view.form`. No new key of the drive file.                                                                                                                                                                                                                                                                                 |
| L5  | The checkbox is enabled after the candidate closed the rules window with that tab seen, or when the declaration is stored. A tick saves at once through the upload queue. "Save and continue" refuses a missing file or a missing tick. A replace of a file keeps the tick.                                                                                                                            |
| L6  | 4 SVG React components in `packages/ui/src/content/samples/`, theme tokens for frames and marks, `role="img"` with a text alternative, gallery fixtures and a gallery e2e.                                                                                                                                                                                                                             |
| L7  | The rules window is a new portal component on a native `<dialog>`, as `Modal.tsx`.                                                                                                                                                                                                                                                                                                                     |
| L8  | Rotation is a rotated source, so the R1-15 crop math stays. Reset gives rotation 0 and the initial crop. The guide is an SVG over the canvas. The preview has the real size at 96 CSS px for each inch; on a narrow screen the preview is smaller, with a note.                                                                                                                                        |
| L9  | All new texts are in `en.json` and `bn.json`. 1 task owns them. The hash tests of R1-58 and R1-59 leave out the new keys.                                                                                                                                                                                                                                                                              |
| L10 | TDD in each task; parallel groups with no shared file.                                                                                                                                                                                                                                                                                                                                                 |

## Planner decisions

The lead agent can change one. Then the lead agent tells the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                             | Cause                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| P1  | The method `saveDeclaration` is in `ApplicationDraftService`, and the route is in `ApplicationDraftController`. No new service.                                                                                                                                                                                                                                                                      | It uses the private `guarded`, the `VersionMoved` retry and the log form of `save`. L2 permits it.             |
| P2  | The current text versions come from a holder `DeclarationTextsHolder` (token `DECLARATION_TEXT_VERSIONS`, file `declaration-texts.provider.ts`). `get()` gives `DECLARATION_TEXTS` of `@prb/application`. A test calls `use(texts)`. No file of `apps/*/src` calls `use(` (the R1-15 P8 rule).                                                                                                       | TC-R1-60-47 (g) and TC-R1-60-55 set the current text version to 2.                                             |
| P3  | 2 new error codes in `HttpErrorCode` of `packages/http/src/error.filter.ts`: `declaration_not_found` (404), `declaration_outdated` (409). No other change of the filter.                                                                                                                                                                                                                             | `CodedHttpException` takes only a code of the list.                                                            |
| P4  | The body limit of the route is the limit of the candidate group (`CANDIDATE_BODY_LIMIT_BYTES` = 16384). No limit for this route only.                                                                                                                                                                                                                                                                | The parser refuses each extra key, so a valid body is smaller than 100 bytes. TC-R1-60-46 changes (see below). |
| P5  | `applicantName` is `account.name` of `DraftContext` (`CandidateAccount.name`, the name of the profile view). No new read of the profile store.                                                                                                                                                                                                                                                       | `profileInputOf` gives `buildProfileView` the same value.                                                      |
| P6  | `documents[n].requiredIf` is the JSON of the condition of the drive file, or `null`. The portal schema accepts each JSON object for it; `neededBecauseOf` reads it with checks and gives the generic text for a shape that it does not know. The schema gives no default to the 3 new parts: the API is deployed before the portal (Task 12, README).                                                | A default of `null` would show "Needed for every applicant" for a condition that the portal cannot read.       |
| P7  | Audit values. Tick: `old_value` null when nothing is stored, else the stored object with `declaration`; `new_value` `{ declaration, textKey, textVersion, lang }`. Untick: `old_value` the stored object with `declaration`; `new_value` `{ declaration }`. Object type `application_draft`, object ID the account ID.                                                                               | TC-R1-60-43, -44, -55.                                                                                         |
| P8  | Same state: for `ticked` true, a stored declaration with the same `textVersion`; for `ticked` false, no stored declaration. The stored `lang` and `tickedAt` stay. After `VersionMoved` the service reads the draft again: same state gives `200`, else `409 draft_changed`.                                                                                                                         | TC-R1-60-48, -50.                                                                                              |
| P9  | The photo and signature card titles come from new text keys (`upload.photo.title`, `upload.signature.title`), not from `files[n].label` (the API label `Signature` stays). Each card shows the title of the page language and, under it, the title of the other language.                                                                                                                            | TC-R1-60-06, -11; `files` does not change (L3).                                                                |
| P10 | The old keys `upload.crop.help`, `upload.crop.keys`, `upload.specType.jpeg` and `upload.replace` stay in the files. The item uses the new keys `upload.crop.helpPhoto`, `upload.crop.helpSignature`, `upload.crop.keysAll`, `upload.chip.jpeg`, `upload.replacePhoto`, `upload.replaceSignature`.                                                                                                    | L9 (no change of an existing key). TC-R1-60-31 and -66 change (see below).                                     |
| P11 | A rotate gives the initial crop of the rotated source (the zoom and the place are not kept).                                                                                                                                                                                                                                                                                                         | 4 rotations give exactly the start state (TC-R1-60-28 (c)) with no rounding error.                             |
| P12 | `CropDialog` gives the rotated picture to its host: `onConfirm(crop, picture)`. `UploadField` draws the JPEG from `picture` with the R1-15 `drawCrop`.                                                                                                                                                                                                                                               | The R1-15 output code does not change (L8).                                                                    |
| P13 | The print preview is a second `canvas` in a box of the fixed print size. A signature of another shape (350 x 63 px) shows inside the 9.2 cm x 2.4 cm box with white bands (`object-fit: contain`). Below the print width the box is `width: 100%` with the same aspect ratio, and a CSS container query shows the note `upload.crop.previewSmaller`.                                                 | Q3 and Q4 of the test-case file; L8.                                                                           |
| P14 | The guide stroke uses `--line-strong` (3:1 or more on the white canvas in each theme; see the comment at `.rb-crop-canvas` in `additions.css` and `packages/ui/test/crop-frame.test.ts`).                                                                                                                                                                                                            | TC-R1-60-32; no new colour value.                                                                              |
| P15 | Sample SVGs: the frame, the label text and the cross mark use theme tokens through CSS classes; each cross is on a disc with the fill `--surface`. The picture inside a frame (paper, figure, dark ground) uses fixed neutral greys as SVG attributes, so "dark background" stays dark in each theme. If a test of `packages/ui/test` refuses a colour literal in a `.tsx` file, stop and report it. | Revamp §8.8; TC-R1-60-60.                                                                                      |
| P16 | The document table has its own row component (`DocumentRow`) with `useUpload`; it does not use `FileUpload`. An uploaded row has `Download` and then a chooser `Replace` (existing key `upload.replace`, with the document title in a visually hidden part). A document that is not needed has no action.                                                                                            | Revamp §8.6 (compact table); R1-15 L7 (a new file replaces the old). TC-R1-60-63 changes (see below).          |
| P17 | `Download` calls `loadFileLink` (R1-15) at the click, then `window.location.assign(url)`. The link is an attachment, so the page stays.                                                                                                                                                                                                                                                              | TC-R1-60-40; revamp §13 call 1.                                                                                |
| P18 | The browser file name of a document is kept only in the React state of its row (`useUpload` gets an optional `name`). It is not sent and not logged. After a reload the name is `<document title>.pdf` or `.jpg` (from `contentType`).                                                                                                                                                               | Revamp §8.6; owner answer OQ6 of R1-15.                                                                        |
| P19 | The upload step is `complete` only with each required file `checked` and the 2 declarations at the current text version. The step is `not_started` with no checked file and no declaration; else `incomplete`.                                                                                                                                                                                       | TC-R1-60-69.                                                                                                   |
| P20 | The checkbox does not take a second click while its request runs (a ref guard; the element is not disabled, so it keeps the focus). 1 request for a double press.                                                                                                                                                                                                                                    | TC-R1-60-25.                                                                                                   |
| P21 | The upload step now has a step card, so the save of the last section asks `requestSettle(undefined, true)` (as the other steps). The saved text is only in the card head.                                                                                                                                                                                                                            | TC-R1-60-01, -02; revamp W4.                                                                                   |
| P22 | The fixture map of the samples is a new 8th map `sampleFixtures` (`packages/ui/src/fixtures/samples.tsx`) with the names `sample-photo-correct`, `sample-photo-mistakes`, `sample-signature-correct`, `sample-signature-wrong`. The gallery has 49 fixtures.                                                                                                                                         | L6.                                                                                                            |
| P23 | `PNG1000` of the tests: 1000 x 1000 px, 4 quarters; each 4 x 4 px block is the base colour of its quarter with a seeded noise of ±30 on each channel. The colour test reads the mean of a 20 x 20 px area.                                                                                                                                                                                           | A flat picture gives a JPEG below 10 KB, and the upload is refused (`too_small`).                              |

## Changes to the test-case file (the lead agent makes them before the build)

| TC               | Change                                                                                                                                                                                        | Reason                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| TC-R1-60-31      | The key help text is the new key `upload.crop.keysAll`. `upload.crop.keys` stays in the files and is not used.                                                                                | P10.                                  |
| TC-R1-60-34, -66 | "No key has the text `face or signature`" becomes: no key that the item uses, and no new key, has this text. The old key `upload.crop.help` stays in the files.                               | L9, P10.                              |
| TC-R1-60-46      | The body of 1025 bytes becomes a body of 16385 bytes (`413` `payload_too_large`).                                                                                                             | P4.                                   |
| TC-R1-60-63      | After `Download` of an uploaded row the focus stops on `Replace` of that row.                                                                                                                 | P16.                                  |
| TC-R1-60-70      | More known changes: the lists in "Existing tests that change". The chip text is the new key `upload.chip.jpeg` (`JPEG`). TC-R1-15-67: 48 x 48 px becomes 44 x 44 px on a phone (revamp §6.3). | P10; the step is inside `rb-compact`. |
| Fixed values     | `PNG1000` has noise (P23).                                                                                                                                                                    | P23.                                  |
| TC-R1-60-23, -22 | An unticked declaration stays enabled until the page loads again; after a reload it is disabled until the window is opened again. (No change of the Then; this line makes the rule clear.)    | The enable flag is page state.        |

## Existing tests that change

Each row is a change of an expected result because of this design. The PR body has this table. A test that fails and is not in the table: do not change it; report it to the lead agent with the failure text.

| No. | Test (file)                                                                                                                                                                                                                            | Change                                                                                                                                                                                                                                                                                                                                        | Why                                  | Task |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---- |
| X1  | `i18n-r1-58.test.ts`, `i18n-r1-59.test.ts` (`packages/ui/test`)                                                                                                                                                                        | The new keys of R1-60 are left out of the hash (`LATER`). No constant of a hash changes.                                                                                                                                                                                                                                                      | L9                                   | 1    |
| X2  | The lists of the drive migration names: `packages/db/test/audit-default-rights.test.ts`, `delete-guard-runner.test.ts` (2 lists), `summary-migrate.test.ts` (1 list and 1 filter), `packages/test-world/src/support.test.ts` (2 lists) | Add `0010_draft_declarations` after `0009_audit_read_index`                                                                                                                                                                                                                                                                                   | L1                                   | 2    |
| X3  | `TC-R1-14-48 (migration) the table has the columns of L1` (`packages/db/test/application-draft-migration.test.ts`)                                                                                                                     | The column list has `declarations` (`jsonb`, not null, default `'{}'::jsonb`) as the last column                                                                                                                                                                                                                                              | L1                                   | 2    |
| X4  | The R1-14 and R1-15 tests that compare the whole `DraftView` (`apps/api/test/draft-*.test.ts`, `files-*.test.ts`, `packages/application/test/view.unit.test.ts`)                                                                       | Add `declarations`, `documents`, `applicantName` to the expected view                                                                                                                                                                                                                                                                         | L3                                   | 2    |
| X5  | `TC-R1-06-58` (`apps/api/test/account-routes.test.ts`, `ALL_ROUTES`)                                                                                                                                                                   | 5 new lines: `GET`, `POST`, `PUT`, `PATCH`, `DELETE` of `/candidate/v1/drives/:driveCode/application/declarations/:declarationId`                                                                                                                                                                                                             | L2                                   | 3    |
| X6  | `TC-R1-38-74 (fixture index)` (`packages/ui/test/fixtures.test.ts`), `TC-R1-38-82` render count (`static-rules.test.ts`), `TC-R1-38-74` and `TC-R1-58-43` (`apps/ui-gallery/e2e/a11y.spec.ts`, `layout-a-a11y.spec.ts`)                | 45 fixtures become 49; 7 maps become 8 (`[4, 6, 1, 9, 15, 2, 8, 4]`); the render count gets the 4 samples in English and Bengali                                                                                                                                                                                                              | P22                                  | 4    |
| X7  | `TC-R1-15-61 (dialog) ...` (2 tests) and `TC-R1-15-61 (step) ...` (`apps/portal/test/upload-step.test.ts`)                                                                                                                             | The help text is `upload.crop.helpPhoto` or `upload.crop.helpSignature`; the keys text is `upload.crop.keysAll`; `onConfirm` gets 2 arguments                                                                                                                                                                                                 | Revamp §8.5                          | 5    |
| X8  | `TC-R1-59-18 (review) mapping ...` (d), (e) and `TC-R1-15-68 (page) ...` (`apps/portal/test/apply-layout.test.ts`, `upload-step.test.ts`)                                                                                              | The upload step is `completed` only with the 2 declarations in the view                                                                                                                                                                                                                                                                       | Revamp §8.1; P19                     | 7    |
| X9  | `apps/portal/test/upload-step.test.ts`, `upload-summary.test.ts`, `upload-body.test.ts` with `test/baseline/r1-59-upload-body.html`                                                                                                    | The step is a `StepCard`; the photo and the signature are cards; a document is a table row; `Replace` becomes `Replace photo` or `Replace signature`; `Step 4 of 5` is in `.rb-stepcard-step`; the views of the tests get the declarations where a test wants "all saved". Record the baseline again (`R1_59_RECORD=1`) and name it in the PR | Revamp §6.2 item 4, §8.1, §8.2, §8.6 | 8    |
| X10 | `apps/portal/e2e/profile/drives/upload-*.spec.ts`, `layout-upload.spec.ts`, `layout-save.spec.ts` (TC-R1-59-32: `#rb-apply-live` after the last section), `apply-form.spec.ts` (TC-R1-14-56 (gate)), `layout-screens.spec.ts`          | New selectors and texts of the step (as X9); the saved text after the last section is in `.rb-stepcard-saved`, and `#rb-apply-live` is `''`; TC-R1-15-67: 44 x 44 px on a phone, and the helper `smallButtons` needs no stepper exception for the size; TC-R1-15-68: the second press needs the 2 ticks                                       | Revamp §6.2, §6.3, §8; P21           | 11   |

## File structure

```
packages/db/
  migrations/drive/0010_draft_declarations.sql        NEW
  src/schema.ts                                       + declarations
  test/draft-declarations-migration.test.ts           NEW  TC-45 (a) to (c)
packages/application/
  src/declarations.ts                                 NEW  constants, parseDeclarationBody, declarationChangeOf
  src/view-types.ts, view-schema.ts, view.ts, uploads.ts, form.ts, index.ts
  test/declarations.unit.test.ts                      NEW  TC-54, TC-43/-44/-48/-55 (pure)
  test/view.unit.test.ts, test/uploads.unit.test.ts   + TC-51 (pure)
packages/http/src/error.filter.ts                     + 2 codes
apps/api/
  src/application/draft.store.ts                      + declarations, setDraftDeclarations
  src/application/application-draft.service.ts        + saveDeclaration; the view parts
  src/application/application-draft.controller.ts     + the route and 4 "404" handlers
  src/application/declaration-texts.provider.ts       NEW  DeclarationTextsHolder
  src/application/tokens.ts, application-draft.module.ts
  test/declaration-world.ts                           NEW  DECL, useDeclarationWorld
  test/draft-view-r1-60.test.ts                       NEW  TC-45 (d), TC-51
  test/declaration-save.test.ts                       NEW  TC-43, -44, -48, -55, -53
  test/declaration-checks.test.ts                     NEW  TC-46, -47
  test/declaration-concurrency.test.ts                NEW  TC-49, -50
  test/declaration-access.test.ts                     NEW  TC-52
packages/ui/
  i18n/en.json, bn.json                               + the keys of Task 1
  test/i18n-r1-60.test.ts                             NEW  TC-66
  src/content/samples/{SamplePhotoCorrect,SamplePhotoMistakes,SampleSignatureCorrect,SampleSignatureWrong}.tsx, index.ts   NEW
  src/content/index.ts                                + the 4 exports
  src/fixtures/samples.tsx, fixtures/index.ts         NEW map sampleFixtures
  src/form/FileUpload.tsx                             + replaceLabel, headless, describedBy
  src/styles/additions.css                            + the sample classes (Task 4 only)
  src/styles/portal.css                               + the upload step rules (Tasks 9 and 10 only)
  test/components/Samples.test.tsx                    NEW  TC-57, -58, -59, -68
  test/components/FileUpload.test.tsx                 + TC-09 (FileUpload)
  test/upload-step-css.test.ts                        NEW  TC-03, -33 (CSS)
apps/ui-gallery/e2e/samples.spec.ts                   NEW  TC-60
apps/portal/
  lib/candidate-api.client.ts                         + saveDeclaration
  components/apply/steps.ts                           stateOf with the declarations
  components/apply/useSavedShown.ts                   NEW (moved from SectionForm.tsx)
  components/apply/SectionForm.tsx, useDraftSave.ts   use the hook; P21
  components/apply/upload/print-size.ts               NEW  PRINT_CM, cssPxOfCm
  components/apply/upload/rotate.ts                   NEW  rotatedSourceOf
  components/apply/upload/crop-math.ts                + Rotation, CropView, initialView, rotateView, rotatedSize
  components/apply/upload/CropDialog.tsx              rotate, reset, guide, preview, name, caution
  components/apply/upload/needed-because.ts           NEW
  components/apply/upload/file-rules.ts               NEW  chipsOf, fileRulesText, cautionOf
  components/apply/upload/file-name.ts                NEW  shownFileName
  components/apply/upload/DocumentTable.tsx, DocumentRow.tsx, DownloadButton.tsx   NEW
  components/apply/upload/useUpload.ts                + optional name
  components/apply/upload/declarations.ts             NEW  tickedOf, uploadStepState
  components/apply/upload/useDeclaration.ts           NEW
  components/apply/upload/DeclarationCheckbox.tsx     NEW
  components/apply/upload/RulesList.tsx               NEW  PhotoRules, SignatureRules
  components/apply/upload/RulesWindow.tsx             NEW
  components/apply/upload/PictureCard.tsx             NEW
  components/apply/upload/UploadField.tsx             card props; onConfirm(crop, picture)
  components/apply/upload/UploadStep.tsx              StepCard, warning, cards, table, refusal
  components/apply/upload/ReadOnlyFiles.tsx           declarations as text, table, Download
  test/apply-fixtures.ts                              draftView() with the 3 new parts
  test/upload-crop-math.test.ts                       + TC-28
  test/upload-crop-rotate.test.ts                     NEW  TC-31 (dialog), -32, -33, -34 (dialog), -68
  test/upload-needed-because.test.ts                  NEW  TC-35, -36
  test/upload-document-table.test.ts                  NEW  TC-37 to -42 (table), -68
  test/upload-rules-window.test.ts                    NEW  TC-07, -12, -16, -20, -68
  test/upload-declaration.test.ts                     NEW  TC-21 to -25 (checkbox), -54 (texts), -69, -68
  test/upload-cards.test.ts                           NEW  TC-04, -08, -13, -14 (card), -27 (step), -56 (page), -68
  test/apply-static.test.ts                           + TC-67 (static)
  e2e/profile/drives/legacy-world.ts                  NEW  shared values and helpers
  e2e/profile/drives/legacy-step.spec.ts              NEW  TC-01, -02, -03, -05, -06, -09, -10, -11, -14
  e2e/profile/drives/legacy-rules.spec.ts             NEW  TC-15, -17, -18, -19, -21
  e2e/profile/drives/legacy-declare.spec.ts           NEW  TC-22 to -27, -56, -64
  e2e/profile/drives/legacy-crop.spec.ts              NEW  TC-29 to -34
  e2e/profile/drives/legacy-docs.spec.ts              NEW  TC-37 to -42
  e2e/profile/drives/legacy-a11y.spec.ts              NEW  TC-61, -62, -63, -65, -67
  e2e/profile/drives/legacy-screens.spec.ts           NEW  screenshots (Task 12)
docs/ux/screens/r1-60/                                NEW  README.md and the PNG files
README.md, packages/ui/README.md, ROADMAP.md
```

## Commands

```bash
# Unit and integration tests of 1 package (with coverage)
corepack pnpm --filter @prb/application test
corepack pnpm --filter @prb/db test
corepack pnpm --filter api test
corepack pnpm --filter @prb/ui test
corepack pnpm --filter portal test
# 1 test file
corepack pnpm --filter <package> exec vitest run test/<file>

# e2e of the portal with the profile world (real API, PostgreSQL, Redis, file store). Build first.
corepack pnpm turbo run build --filter=portal
cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium corepack pnpm exec playwright test --project=profile e2e/profile/drives/<spec>
# e2e of the gallery
corepack pnpm turbo run build --filter=ui-gallery
cd apps/ui-gallery && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium corepack pnpm exec playwright test e2e/<spec>

# Static checks
corepack pnpm lint && corepack pnpm typecheck && corepack pnpm format:check
```

## Task order and parallel groups

| Group | Tasks                                                                                                            | Rule                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A     | 1 (texts), 2 (storage and view)                                                                                  | In parallel. They share no file.                                                                                                     |
| B     | 3 (API route), 4 (`@prb/ui` samples and `FileUpload`), 5 (crop), 6 (documents), 7 (rules window and declaration) | In parallel, after group A. They share no file (see the Files of each task). Tasks 3, 6 and 7 need Task 2. Tasks 4 to 7 need Task 1. |
| C     | 8 (cards and step), 9 (e2e A to F and CSS), 10 (e2e G to K and CSS), 11 (existing e2e), 12 (full run)            | In this order, one at a time. They change `UploadStep.tsx`, `UploadField.tsx` and `portal.css`.                                      |

From Task 8 to Task 11 the existing e2e specs of R1-15 and R1-59 on the upload step can fail on old selectors. This is expected; Task 11 changes them. The unit tests of each package must pass at each code commit.

---

### Task 1: The texts (group A)

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/test/i18n-r1-58.test.ts`, `packages/ui/test/i18n-r1-59.test.ts`
- Test: `packages/ui/test/i18n-r1-60.test.ts` (new)

**Interfaces:** the new keys, at the end of each file, in this order. `{...}` is a placeholder. The `bn` value of each key is a draft by the implementer: a translation of the `en` value with the same placeholders, Bengali letters, and no Latin letter except in placeholders, `KB`, `JPEG`, `PDF`, and the example names `ABC DEF`, `Abc Def`, `MD. ABC DEF`, `Md. Abc Def`. Numbers in a `bn` value use Bengali digits (`৩`).

| Key                                | en                                                                                                                                                                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `upload.warning.recentPhoto`       | `Upload a recent passport-size photograph, taken in the last 3 months before the date of your application. The Board compares it with the photographs taken at each stage of the recruitment. If one does not match, your candidature can be rejected.`        |
| `upload.photo.title`               | `Photograph` (bn `ছবি`)                                                                                                                                                                                                                                        |
| `upload.signature.title`           | `Full signature in longhand` (bn `পূর্ণাঙ্গ স্বাক্ষর`)                                                                                                                                                                                                              |
| `upload.chip.jpeg`                 | `JPEG`                                                                                                                                                                                                                                                         |
| `upload.chip.pdf`                  | `PDF`                                                                                                                                                                                                                                                          |
| `upload.chip.cm`                   | `{width} cm × {height} cm` (bn with `সেমি`)                                                                                                                                                                                                                    |
| `upload.rules.typesOr`             | `{a} or {b}`                                                                                                                                                                                                                                                   |
| `upload.rules.line`                | `{types}, {size}`                                                                                                                                                                                                                                              |
| `upload.photo.ruleLine`            | `Face forward, eyes open, no head covering, no dark glasses, background in clear contrast.`                                                                                                                                                                    |
| `upload.replacePhoto`              | `Replace photo`                                                                                                                                                                                                                                                |
| `upload.replaceSignature`          | `Replace signature`                                                                                                                                                                                                                                            |
| `upload.rules.link`                | `See the rules and samples`                                                                                                                                                                                                                                    |
| `upload.rules.title`               | `Rules and samples`                                                                                                                                                                                                                                            |
| `upload.rules.tabPhoto`            | `Photo`                                                                                                                                                                                                                                                        |
| `upload.rules.tabSignature`        | `Signature`                                                                                                                                                                                                                                                    |
| `upload.photo.rulesTitle`          | `Photo rules`                                                                                                                                                                                                                                                  |
| `upload.photo.lead1`               | `Check how your uploaded photo must look. The pictures below are samples only.`                                                                                                                                                                                |
| `upload.photo.lead2`               | `To prevent a rejection at any stage, your photo must obey these rules:`                                                                                                                                                                                       |
| `upload.photo.rule1`               | `A recent photo, facing forward and looking straight at the camera.`                                                                                                                                                                                           |
| `upload.photo.rule2`               | `Nothing covers the face.`                                                                                                                                                                                                                                     |
| `upload.photo.rule3`               | `The background is in clear contrast to you.`                                                                                                                                                                                                                  |
| `upload.photo.rule4`               | `No head covering.`                                                                                                                                                                                                                                            |
| `upload.photo.rule5`               | `Eyes open and visible, with no reflection or glare from glasses.`                                                                                                                                                                                             |
| `upload.photo.rule6`               | `No sunglasses, tinted glasses, glass frames or hair over the eyes.`                                                                                                                                                                                           |
| `upload.photo.rule7`               | `No "red eye".`                                                                                                                                                                                                                                                |
| `upload.photo.rule8`               | `No shadows in the picture.`                                                                                                                                                                                                                                   |
| `upload.photo.rule9`               | `A normal expression.`                                                                                                                                                                                                                                         |
| `upload.caution.lead`              | `Caution:`                                                                                                                                                                                                                                                     |
| `upload.photo.caution`             | `Check that your photo fits well inside the white box. If it does not, scan the photo again and upload it again. Keep the proportion: {pixels}, or {cm}.`                                                                                                      |
| `upload.signature.rulesTitle`      | `Signature rules`                                                                                                                                                                                                                                              |
| `upload.signature.lead1`           | `How to sign in longhand. The pictures below are samples only.`                                                                                                                                                                                                |
| `upload.signature.lead2`           | `Obey this rule when you upload the full signature in longhand:`                                                                                                                                                                                               |
| `upload.signature.rule`            | `Sign your full name as you wrote it in "Applicant's name", in longhand.`                                                                                                                                                                                      |
| `upload.signature.exampleA`        | `Example a) Applicant's name: ABC DEF. Signature: Abc Def`                                                                                                                                                                                                     |
| `upload.signature.exampleB`        | `Example b) Applicant's name: MD. ABC DEF. Signature: Md. Abc Def`                                                                                                                                                                                             |
| `upload.signature.caution`         | `Check that your signature fits inside the white box. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size {size}; {pixels}, or {cm}.` |
| `upload.signature.matchNote`       | `Check that the signature matches the name in your application.`                                                                                                                                                                                               |
| `upload.applicantName`             | `Applicant name: {name}`                                                                                                                                                                                                                                       |
| `upload.declaration.photo`         | `I have seen how the photo must look, and I uploaded and cropped it accordingly.`                                                                                                                                                                              |
| `upload.declaration.signature`     | `I have seen how to sign, and I uploaded and cropped it accordingly.`                                                                                                                                                                                          |
| `upload.declaration.hint`          | `Open "See the rules and samples" first.`                                                                                                                                                                                                                      |
| `upload.declaration.ticked`        | `Ticked: {text}`                                                                                                                                                                                                                                               |
| `upload.declaration.openPhoto`     | `Open the photo rules and samples, then tick the declaration.`                                                                                                                                                                                                 |
| `upload.declaration.openSignature` | `Open the signature rules and samples, then tick the declaration.`                                                                                                                                                                                             |
| `upload.declaration.tick`          | `Tick the declaration: {title}`                                                                                                                                                                                                                                |
| `upload.declaration.failed`        | `We could not save your tick. Try again.`                                                                                                                                                                                                                      |
| `upload.declaration.outdated`      | `The text of this declaration changed. Read it again, then tick it.`                                                                                                                                                                                           |
| `upload.crop.rotateLeft`           | `Rotate left`                                                                                                                                                                                                                                                  |
| `upload.crop.rotateRight`          | `Rotate right`                                                                                                                                                                                                                                                 |
| `upload.crop.reset`                | `Reset`                                                                                                                                                                                                                                                        |
| `upload.crop.keysAll`              | `Use the arrow keys to move the picture, + and - to zoom, [ and ] to rotate, 0 to reset, and Enter to use it.`                                                                                                                                                 |
| `upload.crop.helpPhoto`            | `Move and zoom the picture until your face fits inside the oval and the frame.`                                                                                                                                                                                |
| `upload.crop.helpSignature`        | `Move and zoom the picture until your whole signature fills the frame. Do not cut the tails or tops of letters.`                                                                                                                                               |
| `upload.crop.printPreview`         | `Print size preview`                                                                                                                                                                                                                                           |
| `upload.crop.previewSmaller`       | `Shown smaller than the print size`                                                                                                                                                                                                                            |
| `upload.docs.caption`              | `Documents`                                                                                                                                                                                                                                                    |
| `upload.docs.colDocument`          | `Document`                                                                                                                                                                                                                                                     |
| `upload.docs.colNeeded`            | `Needed because`                                                                                                                                                                                                                                               |
| `upload.docs.colRules`             | `File rules`                                                                                                                                                                                                                                                   |
| `upload.docs.colStatus`            | `Status`                                                                                                                                                                                                                                                       |
| `upload.docs.colAction`            | `Action`                                                                                                                                                                                                                                                       |
| `upload.docs.notNeeded`            | `Not needed`                                                                                                                                                                                                                                                   |
| `upload.docs.notUploaded`          | `Not uploaded`                                                                                                                                                                                                                                                 |
| `upload.docs.uploaded`             | `Uploaded`                                                                                                                                                                                                                                                     |
| `upload.docs.download`             | `Download`                                                                                                                                                                                                                                                     |
| `upload.docs.downloadFailed`       | `We could not get the file. Try again.`                                                                                                                                                                                                                        |
| `upload.needed.all`                | `Needed for every applicant`                                                                                                                                                                                                                                   |
| `upload.needed.generic`            | `Needed for some answers in this form`                                                                                                                                                                                                                         |
| `upload.needed.is`                 | `{field} is {value}` (bn `{field}: {value}`)                                                                                                                                                                                                                   |
| `upload.needed.isNot`              | `{field} is not {value}`                                                                                                                                                                                                                                       |
| `upload.needed.gte`                | `{field} is {value} or more`                                                                                                                                                                                                                                   |
| `upload.needed.gt`                 | `{field} is more than {value}`                                                                                                                                                                                                                                 |
| `upload.needed.lte`                | `{field} is {value} or less`                                                                                                                                                                                                                                   |
| `upload.needed.lt`                 | `{field} is less than {value}`                                                                                                                                                                                                                                 |
| `upload.needed.isSet`              | `{field} is answered`                                                                                                                                                                                                                                          |
| `upload.needed.listOr`             | `{list} or {last}` (bn `{list} বা {last}`)                                                                                                                                                                                                                     |
| `upload.needed.and`                | `{a} and {b}`                                                                                                                                                                                                                                                  |
| `upload.needed.or`                 | `{a}, or {b}`                                                                                                                                                                                                                                                  |
| `sample.photoCorrect.alt`          | `Sample of a correct photo: head and shoulders, face forward, plain light background.`                                                                                                                                                                         |
| `sample.photoMistakes.alt`         | `Samples of 4 wrong photos: with a cap, with dark glasses, with the face to the side, with a dark background.`                                                                                                                                                 |
| `sample.signatureCorrect.alt`      | `Sample of a correct signature: Abc Def in longhand.`                                                                                                                                                                                                          |
| `sample.signatureWrong.alt`        | `Samples of 2 wrong signatures: initials only, and a signature with the tails cut.`                                                                                                                                                                            |
| `sample.label.cap`                 | `Cap`                                                                                                                                                                                                                                                          |
| `sample.label.darkGlasses`         | `Dark glasses`                                                                                                                                                                                                                                                 |
| `sample.label.sideFace`            | `Side face`                                                                                                                                                                                                                                                    |
| `sample.label.darkBackground`      | `Dark background`                                                                                                                                                                                                                                              |
| `sample.label.initials`            | `Initials only`                                                                                                                                                                                                                                                |
| `sample.label.tailsCut`            | `Tails cut`                                                                                                                                                                                                                                                    |

The item also uses these existing keys with no change: `upload.stepTitle`, `upload.choosePhoto`, `upload.chooseSignature`, `upload.chooseFile`, `upload.replace`, `upload.specSize`, `upload.specPixels`, `upload.fileLine`, `upload.missing`, `upload.stepDone`, `upload.done`, `upload.error.*`, `upload.crop.title`, `upload.crop.titleSignature`, `upload.crop.area`, `upload.crop.usePhoto`, `upload.crop.useSignature`, `upload.crop.cancel`, `upload.crop.zoomIn`, `upload.crop.zoomOut`, `upload.previewAlt`, `modal.close`, `apply.changed`, `apply.closed`, `apply.yes`, `apply.no`, `apply.savedAt`, `apply.saveContinue`, `frame.stepOf`, `field.requiredNote`.

- [ ] **Step 1: Write the failing test** `packages/ui/test/i18n-r1-60.test.ts` (the form of `i18n-r1-59.test.ts`). `NEW_EN` is a record of each key of the table with its `en` value. `USED` is the list of the existing keys above.
  - `it('TC-R1-60-66 the keys and values of main do not change', ...)`: for each language, the SHA-256 of `JSON.stringify(Object.entries(messages).filter(([key]) => !NEW.includes(key)))` is equal to a constant. Compute the 2 constants now, before the JSON files change. `Object.keys(bn).sort()` equals `Object.keys(en).sort()`. `checkTranslations(en, bn)` is `[]`.
  - `it('TC-R1-60-66 each new text is in en.json and bn.json', ...)`: each key of `NEW_EN` has its `en` value; each key of `NEW` and `USED` is in both files; each `bn` value of `NEW` is not `''`, matches `/[ঀ-৿]/` (but not `upload.chip.jpeg`, `upload.chip.pdf`, `upload.rules.line`, which have no word), and has no `[A-Za-z]` after the removal of `{placeholders}`, `KB`, `JPEG`, `PDF`, `ABC DEF`, `Abc Def`, `MD. ABC DEF`, `Md. Abc Def`.
  - `it('TC-R1-60-66, TC-R1-60-34 no new key has the text "face or signature"', ...)`: no `en` value of `NEW` contains `face or signature`; `en['upload.crop.help']` is equal to its value on `main` (the old key stays).
  - `it('TC-R1-60-05 (text) the warning has the 3 facts', ...)`: the `en` value of `upload.warning.recentPhoto` contains `3 months`, `compares` and `rejected`; the `bn` value contains `৩` and no `[0-9]`.
  - `it('TC-R1-60-54 (texts) the 2 declaration texts', ...)`: `en['upload.declaration.photo']` is `DP` and `en['upload.declaration.signature']` is `DS` of the test-case file.
- [ ] **Step 2: Change the 2 hash tests (X1).** In `i18n-r1-58.test.ts` add the keys of R1-60 to `LATER` (import the list from a small shared file `packages/ui/test/support/i18n-later.ts`, new, that exports `R1_60_KEYS`). In `i18n-r1-59.test.ts` add `const LATER = R1_60_KEYS;` and filter `!NEW.includes(key) && !LATER.includes(key)`. Do not change a hash constant.
- [ ] **Step 3: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/ui exec vitest run test/i18n-r1-60.test.ts test/i18n-r1-58.test.ts test/i18n-r1-59.test.ts`
      Expected: `i18n-r1-60.test.ts` FAIL (the key `upload.warning.recentPhoto` is `undefined`). The 2 old tests PASS (no key is added yet).
- [ ] **Step 4: Commit the red tests.** `git commit -m "test(red): TC-R1-60-66, TC-R1-60-05 (text), TC-R1-60-54 (texts)"`
- [ ] **Step 5: Add the keys** to both files. Change no other line.
- [ ] **Step 6: Run.** `corepack pnpm --filter @prb/ui test` — Expected: PASS (TC-R1-58-42 and TC-R1-59-52 stay green with their old hash constants).
- [ ] **Step 7: Commit.** `git commit -m "feat(ui): the texts of the upload step with the legacy content (R1-60)"`

---

### Task 2: Storage and the 3 new parts of the draft view (group A)

**Files:**

- Create: `packages/db/migrations/drive/0010_draft_declarations.sql`, `packages/db/test/draft-declarations-migration.test.ts`, `packages/application/src/declarations.ts`, `packages/application/test/declarations.unit.test.ts`, `apps/api/test/draft-view-r1-60.test.ts`
- Modify: `packages/db/src/schema.ts`; the tests of X2 and X3; `packages/application/src/view-types.ts`, `view-schema.ts`, `view.ts`, `uploads.ts`, `form.ts`, `index.ts`; `packages/application/test/view.unit.test.ts`, `uploads.unit.test.ts`; `apps/api/src/application/draft.store.ts` (`DraftRow`, `readDraft`), `application-draft.service.ts` (`ViewRow`, `viewOf`, the 2 `ViewRow` literals); the tests of X4; `apps/portal/test/apply-fixtures.ts`

**Interfaces:**

```sql
-- 0010_draft_declarations.sql (R1-60, lead decision L1). The runner keeps the audit triggers.
alter table application_draft
  add column declarations jsonb not null default '{}'::jsonb,
  add constraint application_draft_declarations_check check (jsonb_typeof(declarations) = 'object'),
  add constraint application_draft_declarations_size check (octet_length(declarations::text) <= 2048);
```

```ts
// packages/db/src/schema.ts, ApplicationDraftTable
declarations: ColumnType<Record<string, unknown>, string | undefined, string>; // JSON text in, object out

// packages/application/src/declarations.ts (entry ./form: safe for the browser)
export const DECLARATION_IDS = ['photo', 'signature'] as const;
export type DeclarationId = (typeof DECLARATION_IDS)[number];
export interface DeclarationText {
  textKey: string;
  textVersion: number;
}
export type DeclarationTexts = Readonly<Record<DeclarationId, DeclarationText>>;
/** photo: upload.declaration.photo, version 1. signature: upload.declaration.signature, version 1. */
export const DECLARATION_TEXTS: DeclarationTexts;
export interface StoredDeclaration {
  textKey: string;
  textVersion: number;
  lang: 'en' | 'bn';
  tickedAt: string;
}
export type DraftDeclarations = Partial<Record<DeclarationId, StoredDeclaration>>;
export interface DeclarationBody {
  version: number;
  textVersion: number;
  lang: 'en' | 'bn';
  ticked: boolean;
}
export function isDeclarationId(value: string): value is DeclarationId;
/** null: not a plain object; a key that is not 1 of the 4; version or textVersion not an integer from 1 to 2147483647; lang not 'en' or 'bn'; ticked not a boolean. */
export function parseDeclarationBody(body: unknown): DeclarationBody | null;
/** The stored column as DraftDeclarations: only the 2 IDs, only an entry with the 4 keys of the right types. */
export function storedDeclarationsOf(value: unknown): DraftDeclarations;

// view-types.ts
/** A document of the drive in configuration order. It has no key and no link. */
export interface DraftDocument {
  slot: string; // `document.<id>`
  label: { en: string; bn: string };
  needed: boolean; // the saved answers require it now
  /** The condition of the drive file as JSON, or null (needed for each applicant). */
  requiredIf: Readonly<Record<string, unknown>> | null;
  limits: SlotLimits;
}
// DraftView gets: declarations: DraftDeclarations; documents: DraftDocument[]; applicantName: string;

// uploads.ts
/** Each document of rules.documents in order; `needed` from requiredDocuments of the engine. */
export function documentRowsOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): DraftDocument[];

// view.ts, buildDraftView input gets: draft.declarations: unknown; applicantName: string;
// draft.store.ts: DraftRow gets `declarations: Record<string, unknown>`; readDraft selects the column.
// application-draft.service.ts: ViewRow = Pick<DraftRow, 'version' | 'fieldValues' | 'savedSections' | 'updatedAt' | 'declarations'>;
// viewOf(req, db, account: { id: string; name: string }, drive, window, row, facts)
```

`view-schema.ts`: `declarations: z.object({ photo: stored.optional(), signature: stored.optional() })` with `stored = z.object({ textKey: z.string(), textVersion: z.number().int().positive(), lang: z.enum(['en', 'bn']), tickedAt: z.iso.datetime({ offset: true }) })`; `documents: z.array(z.object({ slot: z.string(), label: localText, needed: z.boolean(), requiredIf: z.record(z.string(), z.unknown()).nullable(), limits }))`; `applicantName: z.string()`. No default (P6). `updateDraft` and `bumpDraftVersion` do not name the new column, so a save and a confirm keep it. The `ViewRow` literal of `start` gets `declarations: {}`; the literal of `save` gets `declarations: row.declarations`.

- [ ] **Step 1: Write the failing tests.**
  - `packages/db/test/draft-declarations-migration.test.ts` (the world and the helpers of `application-draft-migration.test.ts`):
    - `it('TC-R1-60-45 (migration) 0010 adds declarations with the default {}', ...)`: a drive database with 2 drafts made before the column exists is not possible in the test world (the runner runs all files), so: insert 2 drafts with no `declarations` (b): each row has `{}`. As `prb_app`: (a) `update application_draft set declarations = null` is refused (`23502`); a `declarations` of `'[]'` is refused (`application_draft_declarations_check`); a `declarations` of 2049 bytes is refused (`application_draft_declarations_size`). (c) The history has `0010_draft_declarations` directly after `0009_audit_read_index`, and it is the last name. An update of `declarations` by `prb_app` makes 1 `audit_change` `UPDATE` row.
    - Change X2 and X3.
  - `packages/application/test/declarations.unit.test.ts`:
    - `it('TC-R1-60-54 the body parser', ...)`: `parseDeclarationBody` gives `null` for: `undefined`, `null`, `[]`, `{}`, each of the 4 keys missing (1 at a time), an extra key `x`, `version` `0`, `'4'`, `4.5`, `textVersion` `0`, `'1'`, `lang` `'hi'`, `'EN'`, `''`, `ticked` `'true'`, `1`, `null`. It gives `{ version: 1, textVersion: 1, lang: 'en', ticked: true }` for that body.
    - `it('TC-R1-60-54 the constant of the declarations', ...)`: `Object.keys(DECLARATION_TEXTS)` is `['photo', 'signature']`; the keys are `upload.declaration.photo` and `upload.declaration.signature`; each `textVersion` is an integer ≥ 1; `isDeclarationId` is `true` for the 2 IDs and `false` for `Photo`, `document`, `sig`, `photo'--`, `'x'.repeat(200)`, `__proto__`, `constructor`.
    - `it('TC-R1-60-51 (stored) storedDeclarationsOf keeps only good entries', ...)`: `{}` gives `{}`; a good `photo` stays; an entry with a missing key, an extra ID `document` or `lang` `'hi'` is dropped; `null`, `[]` and `'x'` give `{}`.
  - `packages/application/test/view.unit.test.ts` and `uploads.unit.test.ts`:
    - `it('TC-R1-60-51 (pure) the view has declarations, documents and applicantName', ...)`: with the drive `t_docs_2024` of `test/support/drives.ts` (add it there if it is not there: `wbp_cons_2024` v1 with the 4 documents of `apps/api/test/files-world.ts`), values with category `G`, `service_group` `N`, `msp` false: `documentRowsOf` gives 4 items in the order `document.madhyamik_admit`, `document.caste_cert`, `document.msp_cert`, `document.exsm_cert`; each has exactly the keys `slot`, `label`, `needed`, `requiredIf`, `limits`; `needed` is `true, false, false, false`; `requiredIf` is `null`, then `{ op: 'in', field: 'category', values: ['C', 'T', 'O'] }`, `{ op: 'is_true', field: 'msp' }`, `{ op: 'eq', field: 'service_group', value: 'E' }`; the limits of `exsm_cert` are `['application/pdf', 'image/jpeg']`, 51200, 512000, `widthPx` and `heightPx` `null`. A drive with no document gives `[]`. `buildDraftView` with `draft.declarations` `{ photo: <stored> }` and `applicantName` `'ANANYA MONDAL'` gives these 2 values in the view; `files` equals the result before the change. `parseDraftView(JSON.parse(JSON.stringify(view)))` gives the same view; a view with no `documents` gives `null`.
  - `apps/api/test/draft-view-r1-60.test.ts` (`useFilesWorld` of `files-world.ts`; `fileDrive(w, 't_docs_2024')`):
    - `it('TC-R1-60-51 the draft view has declarations, documents and applicantName', ...)`: `P1` with a draft in `t_docs_2024`, `service` saved with `SVC_N`. Set `declarations` of the row to a stored `photo` with a direct SQL update as `prb_migrator` (the route comes in Task 3). `GET`: the body has `declarations` as stored; `documents` as the pure test; `applicantName` equal to the name of the account of `cand`; `files` has the slots `photo`, `signature`, `document.madhyamik_admit`. `JSON.stringify(body)` has no `files/`, no `X-Amz-` and no `objectKey`. A draft in `wbp_cons_2024` has `documents` `[]` and `declarations` `{}`.
    - `it('TC-R1-60-45 (d) a save of a section and a confirm of a file keep the declarations', ...)`: a draft with a stored `photo` declaration (direct SQL); `saveSection` of `service` (200) and `up` of a photo (200): the row has the same `declarations`; each answer has them.
  - Change X4: add the 3 parts to each expected whole view.
  - `apps/portal/test/apply-fixtures.ts`: `draftView()` gives `declarations: {}`, `documents: []` and `applicantName: 'ANANYA MONDAL'` (so that `portal` type-checks).
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/db exec vitest run test/draft-declarations-migration.test.ts`; `corepack pnpm --filter @prb/application exec vitest run test/declarations.unit.test.ts test/view.unit.test.ts test/uploads.unit.test.ts`; `corepack pnpm --filter api exec vitest run test/draft-view-r1-60.test.ts`
      Expected: FAIL. The column `declarations` does not exist; the module `../src/declarations.js` is not found; the view has no `documents`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-45, TC-R1-60-51, TC-R1-60-54"`
- [ ] **Step 4: Write the code** (the migration, the column type, `declarations.ts` without `declarationChangeOf`, the view parts, `documentRowsOf`, the exports in `form.ts` and `index.ts`, the store and the service read path).
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/db test`, `corepack pnpm --filter @prb/test-world test`, `corepack pnpm --filter @prb/application test`, `corepack pnpm --filter api test`, `corepack pnpm --filter portal test`, `corepack pnpm typecheck` — Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(application): stored declarations column; the draft view has declarations, documents and applicantName"`

---

### Task 3: The declaration route (group B)

**Files:**

- Create: `apps/api/src/application/declaration-texts.provider.ts`, `apps/api/test/declaration-world.ts`, `apps/api/test/declaration-save.test.ts`, `declaration-checks.test.ts`, `declaration-concurrency.test.ts`, `declaration-access.test.ts`
- Modify: `packages/application/src/declarations.ts` (+ `declarationChangeOf`), `packages/application/test/declarations.unit.test.ts`, `packages/application/src/form.ts`, `packages/http/src/error.filter.ts` (2 codes), `apps/api/src/application/tokens.ts`, `application-draft.module.ts`, `draft.store.ts` (+ `setDraftDeclarations`), `application-draft.service.ts`, `application-draft.controller.ts`, `apps/api/test/account-routes.test.ts` (X5)

**Interfaces:**

```ts
// packages/application/src/declarations.ts
export type DeclarationChange =
  | { kind: 'unchanged' }
  | {
      kind: 'changed';
      action: 'application.declaration_ticked' | 'application.declaration_unticked';
      next: DraftDeclarations;
      oldValue: Record<string, unknown> | null; // P7
      newValue: Record<string, unknown>;        // P7
    };
/** Pure (P7, P8). `text` is the current text of the ID; body.textVersion is already equal to it. */
export function declarationChangeOf(
  stored: DraftDeclarations, id: DeclarationId, body: DeclarationBody, text: DeclarationText, now: Date,
): DeclarationChange;

// apps/api/src/application/tokens.ts
export const DECLARATION_TEXT_VERSIONS = Symbol('DECLARATION_TEXT_VERSIONS');
// declaration-texts.provider.ts
export class DeclarationTextsHolder {
  get(): DeclarationTexts;             // default DECLARATION_TEXTS
  use(texts: DeclarationTexts): void;  // tests only
}

// draft.store.ts
/** update ... set declarations, version + 1, updated_at where candidate_id = ? and version = ?. The new version, or undefined. */
export async function setDraftDeclarations(
  trx: DriveTrx,
  change: { candidateId: string; expectedVersion: number; declarations: DraftDeclarations; now: Date },
): Promise<number | undefined>;

// application-draft.service.ts
/** PUT of a declaration (L2). */
saveDeclaration(req: Request, driveCode: string, declarationId: string, body: unknown): Promise<DraftView>;

// application-draft.controller.ts
@Put('declarations/:declarationId') saveDeclaration(@Req() req, @Param('driveCode') driveCode, @Param('declarationId') declarationId, @Body() body): Promise<DraftView>
// @Get, @Post, @Patch, @Delete of 'declarations/:declarationId': throw new NotFoundException() (after LoginGuard, R1-13 P9).
```

The order of `saveDeclaration`: `parseDeclarationBody` (null: `BadRequestException`); inside `guarded`: `contextOf` (404 `drive_not_found`, 404 `draft_not_found`, 409 `profile_incomplete` as each draft route); `isDeclarationId` (else 404 `declaration_not_found`); `context.window !== 'open'` (409 `drive_not_open`); `body.textVersion !== holder.get()[id].textVersion` (409 `declaration_outdated`); `declarationChangeOf(storedDeclarationsOf(row.declarations), ...)` with `context.now`: `unchanged` gives the view with 1 log line (`result: 'unchanged'`); `body.version !== row.version` gives the log line `application_draft_conflict` and 409 `draft_changed`; else `withAudit(db, auditContextOf(req, { action, objectType: 'application_draft', objectId: account.id, oldValue?, newValue }), trx => setDraftDeclarations(...))` with `{ isolationLevel: 'read committed' }`; `undefined` throws `VersionMoved`. After `VersionMoved`: `readDraft`; `declarationChangeOf` on the moved row; `unchanged` gives the view of the moved row, else 409 `draft_changed`. The log line is `application_declaration_saved` with exactly `event`, `accountId`, `driveCode`, `declaration`, `result` (`changed` or `unchanged`) and `requestId`. `oldValue` null: do not give the key `oldValue` to `auditContextOf`.

`declaration-world.ts`: `DECL(c, cookie, code, id, body, options?)` = `call(c, 'put', `${APP(code)}/declarations/${encodeURIComponent(id)}`, ...)`; `useDeclarationWorld()` = `useFilesWorld()` plus an `afterEach` that checks each log line and span of the test (TC-R1-60-53) and that gives the holder its default texts again; `setTextVersions(c, texts)` gets the holder with `c.app.get(DECLARATION_TEXT_VERSIONS, { strict: false })` and calls `use`.

- [ ] **Step 1: Write the failing tests.**
  - `declarations.unit.test.ts`: `it('TC-R1-60-43, -44, -48, -55 (pure) the change of a declaration', ...)`: nothing stored + tick `bn` at `T1`: `changed`, action `application.declaration_ticked`, `next.photo` `{ textKey: 'upload.declaration.photo', textVersion: 1, lang: 'bn', tickedAt: '2024-03-10T06:30:00.000Z' }`, `oldValue` `null`, `newValue` exactly `{ declaration: 'photo', textKey: 'upload.declaration.photo', textVersion: 1, lang: 'bn' }`. Stored + tick with `lang` `en`: `unchanged`. Nothing stored + untick: `unchanged`. Stored (with a stored `signature` too) + untick: `application.declaration_unticked`, `next` has only `signature`, `oldValue` the stored object with `declaration: 'photo'`, `newValue` `{ declaration: 'photo' }`. Stored at version 1 + tick with the text version 2: `changed`, `next.photo.textVersion` 2 with the new time, `oldValue` the stored object.
  - `declaration-save.test.ts`:
    - `it('TC-R1-60-43 a tick is 1 transaction with the audit row', ...)`: the row of the test case with the header `User-Agent: tc-r1-60-43`. Assert: `200`; `cache-control` `no-store`; the body view; the row (`version` 5, `declarations`, `field_values` and `saved_sections` unchanged); `driveEvents(w, code)` has exactly 1 new row with `action`, `actor_role` `candidate`, `actor_id` and `object_id` the account ID, `object_type` `application_draft`, `old_value` `null`, `new_value` exact, `device` `tc-r1-60-43`; `driveChanges(w, code, 'application_draft')` has 1 new `UPDATE` row; the chain check of the drive passes (the helper that `draft-audit.test.ts` uses).
    - `it('TC-R1-60-44 an untick removes the declaration and writes the audit row', ...)`.
    - `it('TC-R1-60-48 the same state again gives 200 and writes nothing', ...)`: (a) to (d); `expectNothingWritten`; the stored `lang` is `bn` and `tickedAt` is `T1`; 1 log line `application_declaration_saved` with `result` `unchanged` for each call.
    - `it('TC-R1-60-55 a new text version makes the old tick outdated', ...)`: `setTextVersions` with `photo.textVersion` 2. (a) `GET` keeps the stored `textVersion` 1. (b) the tick with `textVersion` 2 gives `200`, the stored `textVersion` 2, a new `tickedAt`, 1 row `application.declaration_ticked`.
    - `it('TC-R1-60-53 no candidate value in a log line or a span', ...)`: run a tick, an untick, a same-state call and a `409`; `logTexts()`: each line with `event` `application_declaration_saved` has exactly the keys `event`, `accountId`, `driveCode`, `declaration`, `result`, `requestId` and the pino base keys; no line and no span contains the name of the account, `1995-06-15`, the mobile number, `"ticked"`, `textVersion`, `files/` or `X-Amz-`.
  - `declaration-checks.test.ts`:
    - `it('TC-R1-60-46 a bad body gives 400 and an unknown ID gives 404', ...)`: each body case (send `no body` and the 16385-byte body with `raw`): `400` with exactly `{ error: 'bad_request', requestId }`; 16385 bytes: `413` `payload_too_large`. Each ID case with a valid body: `404` `{ error: 'declaration_not_found', requestId }`. `expectNothingWritten` after each. For the ID `photo'--`: the statement log of PostgreSQL has no statement that contains `photo'--` (use the statement-log helper of `apps/api/test/publish-world.ts`; if it does not work with this world, report it to the lead agent and assert instead that `readDraft` is the only query of the request before the `404`).
    - `it('TC-R1-60-47 the order of the checks', ...)`: (a) to (i) of the test case; `setClock` then a new login for each clock; (g) with `setTextVersions`. Each refused request: `expectNothingWritten`.
  - `declaration-concurrency.test.ts`:
    - `it('TC-R1-60-49 an old version gives 409 draft_changed', ...)`: (a) and (b) (the confirm of (b) uses `link`, `putFile`, `confirm` of `files-world.ts` with the version 5).
    - `it('TC-R1-60-50 2 requests at the same time', ...)`: (a) `Promise.all` of 10 calls: each `200` with `version` 5; exactly 1 `application.declaration_ticked` row; the row has version 5. (b) 1 answer `200` and 1 answer `409` `draft_changed`; version 5; exactly 1 key in `declarations`; exactly 1 audit row.
  - `declaration-access.test.ts`: `it('TC-R1-60-52 the login, the Origin and another candidate', ...)`: (a) no cookie `401`; (b) the clock after the session end `401`; (c) `headers: { Origin: 'https://evil.example' }` `403` `forbidden`; (d) the cookie of `P7` with the version of the draft of `P1`: the answer is about the draft of `P7` (`200` or `409` by its own version), and the row and the audit rows of `P1` are equal to before; (e) a console session cookie (the helper that `draft-access.test.ts` or `files-access.test.ts` uses) `401`; (f) `GET`, `POST`, `DELETE` with the session `404` `not_found`, with no session `401`. No write in (a), (b), (c), (e), (f).
  - `account-routes.test.ts`: X5.
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/application exec vitest run test/declarations.unit.test.ts`; `corepack pnpm --filter api exec vitest run test/declaration-save.test.ts test/declaration-checks.test.ts test/declaration-concurrency.test.ts test/declaration-access.test.ts test/account-routes.test.ts`
      Expected: FAIL. `declarationChangeOf` is not exported; the `PUT` gives `404` `not_found` (no route); `ALL_ROUTES` has 5 lines too many.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-43, -44, -46 to -50, -52, -53, -55"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/application test`, `corepack pnpm --filter @prb/http test`, `corepack pnpm --filter api test` — Expected: PASS. Run `corepack pnpm --filter @prb/repo-tests test` (the rule on `use(`).
- [ ] **Step 6: Commit.** `git commit -m "feat(api): PUT of an upload declaration with the audit event"`

---

### Task 4: `@prb/ui`: the 4 sample SVGs, the fixtures, and 3 props of `FileUpload` (group B)

**Files:**

- Create: `packages/ui/src/content/samples/SamplePhotoCorrect.tsx`, `SamplePhotoMistakes.tsx`, `SampleSignatureCorrect.tsx`, `SampleSignatureWrong.tsx`, `samples/index.ts`, `packages/ui/src/fixtures/samples.tsx`, `packages/ui/test/components/Samples.test.tsx`, `apps/ui-gallery/e2e/samples.spec.ts`
- Modify: `packages/ui/src/content/index.ts`, `packages/ui/src/fixtures/index.ts`, `packages/ui/src/styles/additions.css`, `packages/ui/src/form/FileUpload.tsx`, `packages/ui/test/components/FileUpload.test.tsx`, `packages/ui/README.md`; the tests of X6

**Interfaces:**

```tsx
// Each: 1 inline svg, role="img", aria-labelledby the id of its <title> (useId), class "rb-sample".
export function SamplePhotoCorrect(props: { lang: Lang }): ReactElement;     // viewBox "0 0 138 177"
export function SamplePhotoMistakes(props: { lang: Lang }): ReactElement;    // 4 frames, each g[data-mistake] = cap | darkGlasses | sideFace | darkBackground
export function SampleSignatureCorrect(props: { lang: Lang }): ReactElement; // viewBox "0 0 350 90"
export function SampleSignatureWrong(props: { lang: Lang }): ReactElement;   // 2 frames, g[data-mistake] = initials | tailsCut

// FileUpload.tsx: 3 optional props; with none of them the markup of main does not change.
/** The text of the chooser in the state done. Default t(lang, 'upload.replace'). */
replaceLabel?: string | undefined;
/** true: the host shows the title and the rules. The title `p` has the class `rb-sr` and no `*`; no spec list. */
headless?: boolean | undefined;
/** More ids for aria-describedby of the chooser (the chips and the caution of the host). */
describedBy?: string | undefined;
```

CSS classes in `additions.css` (theme tokens only): `.rb-sample` (`display: block; max-width: 100%; height: auto`), `.rb-sample-frame` (`fill: var(--surface); stroke: var(--line-strong)`), `.rb-sample-markground` (`fill: var(--surface)`), `.rb-sample-cross` (`stroke: var(--danger); fill: none`), `.rb-sample-label` (`fill: var(--ink)` or the text token of the package). Each cross is a `g.rb-sample-mark` with 1 `circle.rb-sample-markground` and 1 `path.rb-sample-cross` (P15). The longhand `Abc Def` is a `path` with a stroke and no fill. No `image`, no `href`, no `foreignObject`, no `script`, no `style` attribute, no font file.

- [ ] **Step 1: Write the failing tests.**
  - `Samples.test.tsx` (`renderToStaticMarkup` and jsdom):
    - `it('TC-R1-60-57 each sample is 1 inline svg with no raster and no link', ...)`: for each component and each language: the markup starts with `<svg`; it has 1 `svg`; no `<image`, ` href=`, `xlink:href`, `data:`, `<foreignObject`, `<script`, ` style="`; its length is below 20480.
    - `it('TC-R1-60-58 the content of each sample', ...)`: (1) `viewBox` `0 0 138 177`; 0 `.rb-sample-cross`. (2) 4 `g[data-mistake]` in the order `cap`, `darkGlasses`, `sideFace`, `darkBackground`; each has 1 `.rb-sample-frame`, 1 `.rb-sample-cross` and 1 `text` with `Cap`, `Dark glasses`, `Side face`, `Dark background` (`bn`: the `bn` values of `sample.label.*`). (3) `viewBox` `0 0 350 90`; 1 `path`; no `text` with a `font-family` attribute. (4) 2 `g[data-mistake]` (`initials`, `tailsCut`), each with 1 `.rb-sample-cross`. No element with the class `rb-sample-frame` or `rb-sample-cross` has a `stroke` or `fill` attribute (the colour comes from the class).
    - `it('TC-R1-60-59 each sample has role img and a text alternative', ...)`: `role="img"`; `aria-labelledby` is the id of a `title` child; the `title` text is `t(lang, 'sample.<name>.alt')` in `en` and `bn`; 2 samples in 1 document have different ids.
    - `it('TC-R1-60-68 (samples) each sample renders with no console call', ...)`: spies on `console.*`; 0 calls.
  - `FileUpload.test.tsx`: `it('TC-R1-60-09 (FileUpload) replaceLabel, headless and describedBy', ...)`: state `done` with `replaceLabel` `Replace photo`: the chooser text is `Replace photo`; with no prop it is `Replace`. `headless`: `.rb-upload-title` has the class `rb-sr`, no `.rb-req`, no `.rb-upload-spec`. `describedBy` `a b`: the `aria-describedby` of the input ends with ` a b`. With none of the 3 props the markup is equal to a snapshot taken before the change (inline snapshot of the `done` and `empty` states).
  - X6: `fixtures.test.ts` (8 maps, `[4, 6, 1, 9, 15, 2, 8, 4]`, 49), `static-rules.test.ts` (the count; add `sampleFixtures` to the Bengali list), `a11y.spec.ts` and `layout-a-a11y.spec.ts` (49).
  - `apps/ui-gallery/e2e/samples.spec.ts`: `test('TC-R1-60-60 the 4 sample fixtures in the 3 themes', ...)`: for each fixture name of P22, each theme of `THEMES`, `en` and `bn`: the page shows 1 `svg[role="img"]`; `axeViolations` is `[]`; the computed `stroke` of `.rb-sample-frame` equals the computed value of `--line-strong`, and the computed `stroke` of `.rb-sample-cross` equals `--danger`; `contrastRatio` (of `@prb/ui/testing`) of the frame stroke against its own fill, and of the cross stroke against the fill of `.rb-sample-markground`, is ≥ 3. The source files of `src/content/samples` have no `#` colour in a line that has `rb-sample-frame` or `rb-sample-cross` (read the files in the test).
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/ui exec vitest run test/components/Samples.test.tsx test/components/FileUpload.test.tsx test/fixtures.test.ts test/static-rules.test.ts`
      Expected: FAIL. The module `content/samples` is not found; `replaceLabel` is not a prop; the fixture count is 45.
      Run (after a build of `ui-gallery`): `samples.spec.ts` — Expected: FAIL (`/sample-photo-correct` gives 404).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-57, -58, -59, -60, -09 (FileUpload)"`
- [ ] **Step 4: Write the code.** The fixtures render 1 sample each inside a `div` with `portal: true`. Add 1 line to `packages/ui/README.md` for the samples and the 3 props.
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/ui test` — PASS. Build `ui-gallery`; run `e2e/samples.spec.ts e2e/a11y.spec.ts e2e/layout-a-a11y.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): 4 sample illustrations for the photo and the signature; FileUpload card props"`

---

### Task 5: Crop: rotation, reset, guide, print-size preview, keys (group B)

**Files:**

- Create: `apps/portal/components/apply/upload/rotate.ts`, `apps/portal/components/apply/upload/print-size.ts`, `apps/portal/test/upload-crop-rotate.test.ts`
- Modify: `apps/portal/components/apply/upload/crop-math.ts`, `CropDialog.tsx`, `UploadField.tsx` (only `onConfirm` and `encodeCrop`), `apps/portal/test/upload-crop-math.test.ts`, `apps/portal/test/upload-step.test.ts` (X7)

**Interfaces:**

```ts
// crop-math.ts: the R1-15 exports (CropState, PixelSize, maxZoom, cropArea, initialCrop, moveCrop) do not change.
export type Rotation = 0 | 90 | 180 | 270;
export interface CropView {
  rotation: Rotation;
  crop: CropState;
}
/** The size of the source after the rotation (90 and 270 change width and height). */
export function rotatedSize(source: PixelSize, rotation: Rotation): PixelSize;
/** Rotation 0 and initialCrop(source, target). */
export function initialView(source: PixelSize, target: PixelSize): CropView;
/** by 90: to the right; by -90: to the left. The crop is initialCrop of the rotated size (P11). */
export function rotateView(
  view: CropView,
  by: 90 | -90,
  source: PixelSize,
  target: PixelSize,
): CropView;

// rotate.ts
/** Rotation 0: the source. Else a canvas of rotatedSize with the source drawn turned to the right by `rotation` degrees. */
export function rotatedSourceOf(
  source: CanvasImageSource & CropSource,
  rotation: Rotation,
): CanvasImageSource & CropSource;

// print-size.ts
export const PRINT_CM = {
  photo: { widthCm: 3.5, heightCm: 4.5 },
  signature: { widthCm: 9.2, heightCm: 2.4 },
} as const;
/** 96 CSS px for each inch, 2.54 cm for each inch. cssPxOfCm(3.5) is 132.28 (2 decimals). */
export function cssPxOfCm(cm: number): number;

// CropDialog.tsx
export interface CropDialogProps {
  lang: Lang;
  kind: 'photo' | 'signature';
  source: CanvasImageSource & CropSource;
  target: PixelSize;
  /** With it: "Applicant name: <NAME>" shows. */
  applicantName?: string | undefined;
  /** The caution text of the card. */
  caution?: string | undefined;
  /** `picture` is the rotated source: the host draws the JPEG from it with drawCrop. */
  onConfirm: (crop: CropState, picture: CanvasImageSource & CropSource) => void;
  onCancel: () => void;
}
```

Markup added to the dialog body, in this order: the help `p` (`upload.crop.helpPhoto` or `upload.crop.helpSignature`); the keys `p` (`upload.crop.keysAll`); `p.rb-crop-name` (`upload.applicantName`) when the prop is there; `div.rb-crop-stage` with the R1-15 `canvas` and `svg.rb-crop-guide[aria-hidden="true"][viewBox="0 0 100 100"][preserveAspectRatio="none"]` (photo: 1 `ellipse` with `cx="50" cy="45" rx="32" ry="38"`; signature: 1 `line` with `x1="4" x2="96" y1="75" y2="75"`); `figure.rb-crop-printbox` with `canvas.rb-crop-print` (class `rb-crop-print-photo` or `rb-crop-print-sign`; `width` and `height` attributes `target * VIEW_SCALE`; `role="img"`; `aria-label` `upload.crop.printPreview`), `figcaption` `upload.crop.printPreview` and `p.rb-crop-print-note` `upload.crop.previewSmaller`; `p.rb-crop-caution` with `strong` `upload.caution.lead` and the caution text when the prop is there. The foot gets 3 buttons before `Zoom out`: `Rotate left`, `Rotate right`, `Reset` (`rb-btn rb-btn-secondary`, visible text). Keys: `[` rotate left, `]` rotate right, `0` reset; the R1-15 keys stay. The 2 canvases are drawn in 1 effect with `drawCrop(context, picture, view.crop, target)`. No live region announces a key press. `UploadField.onConfirm(crop, picture)` calls `encodeCrop(picture, crop, file.limits)`; the bitmap of the source is closed in `finally` as on `main`.

- [ ] **Step 1: Write the failing tests.**
  - `upload-crop-math.test.ts`: `it('TC-R1-60-28 the rotation in the crop math', ...)`: source 1000 x 600, target 138 x 177. (a) `rotateView(initialView, 90)`: rotation 90; `rotatedSize` is 600 x 1000; `cropArea` has the ratio 138 : 177 (6 decimals) and `x + w ≤ 600`, `y + h ≤ 1000`, `x ≥ 0`, `y ≥ 0`. (b) `rotateView(initialView, -90)`: rotation 270. (c) 4 times `90`: `toEqual(initialView(...))`. (d) rotate right, 3 times `moveCrop` with `zoomBy: 1.25` on the rotated size, rotate left: the area is inside the source of that step after each step. The rotation is one of 0, 90, 180, 270 after each step of a list of 12 random-order rotations. `cssPxOfCm`: 3.5 → 132.28, 4.5 → 170.08, 9.2 → 347.72, 2.4 → 90.71 (`toBeCloseTo(_, 2)`).
  - `upload-crop-rotate.test.ts` (jsdom; the fake source and canvas of the `TC-R1-15-61 (dialog)` tests of `upload-step.test.ts`; `rotatedSourceOf` is a mock that gives `{ width, height }` of `rotatedSize`):
    - `it('TC-R1-60-31 (dialog) the keys [ ] and 0, and the R1-15 keys', ...)`: `]` then `Enter`: `onConfirm` gets a `picture` of 600 x 1000 (source 1000 x 600); `[` from the start: `rotatedSourceOf` was called with 270; arrow keys, `+`, `-`, `=`, `_` change the crop as in the R1-15 test; `0` after a rotate and a zoom gives `initialView`. The keys `p` has the text of `upload.crop.keysAll`. The buttons `Rotate left`, `Rotate right`, `Reset` exist with these visible texts; a click on each does the same as its key; after a click on `Reset`, `document.activeElement` is the `Reset` button.
    - `it('TC-R1-60-32 (dialog) the guide of each kind', ...)`: photo: 1 `svg.rb-crop-guide[aria-hidden="true"]` with 1 `ellipse` whose `cx` is `50`; signature: 1 `line` with `y1` and `y2` `75`. The guide is not a child of a `canvas`, and `drawCrop` is the only draw call on the 2 canvases (the fake context records no `ellipse`, `arc` or `stroke` call).
    - `it('TC-R1-60-33 (dialog) the print preview', ...)`: photo: `canvas.rb-crop-print.rb-crop-print-photo` with the name `Print size preview`; signature: `rb-crop-print-sign`. After `ArrowLeft` the fake context of the preview canvas has 1 more `drawImage` call with the new `crop.x`.
    - `it('TC-R1-60-34 (dialog) the name, the caution and a help text for each kind', ...)`: with `applicantName` `ANANYA MONDAL` and a caution text: the dialog contains `Applicant name: ANANYA MONDAL` and the caution; photo help is `upload.crop.helpPhoto`, signature help is `upload.crop.helpSignature`; the dialog text has no `face or signature`; `bn`: the `bn` values, and the name stays Latin. With no `applicantName`: no `.rb-crop-name`.
    - `it('TC-R1-60-68 (crop) the dialog renders and acts with no console call', ...)`.
  - `upload-step.test.ts`: X7.
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter portal exec vitest run test/upload-crop-math.test.ts test/upload-crop-rotate.test.ts test/upload-step.test.ts`
      Expected: FAIL. `rotateView` is not exported; the module `print-size` is not found; the key `]` does nothing; the help text is `Move the picture and zoom until your face or signature fills the frame.`
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-28, -31 to -34 (dialog)"`
- [ ] **Step 4: Write the code.** Write no CSS (Task 10 writes it).
- [ ] **Step 5: Run.** `corepack pnpm --filter portal test` — PASS (the 4 `TC-R1-15-60 (crop math)` tests stay green with no change).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): crop with rotate, reset, a guide and a print-size preview"`

---

### Task 6: Documents: "Needed because", the table and "Download" (group B)

**Files:**

- Create: `apps/portal/components/apply/upload/needed-because.ts`, `file-rules.ts`, `file-name.ts`, `DocumentTable.tsx`, `DocumentRow.tsx`, `DownloadButton.tsx`, `apps/portal/test/upload-needed-because.test.ts`, `apps/portal/test/upload-document-table.test.ts`
- Modify: `apps/portal/components/apply/upload/useUpload.ts` (the optional name)

**Interfaces:**

```ts
// needed-because.ts (pure; no drive field ID in the source)
/** The longest text that shows; a longer text becomes the generic text. */
export const NEEDED_MAX_LENGTH = 160;
/**
 * null: upload.needed.all. A leaf: the label of the field of `form` and, for a pick_list, the labels of
 * the options in the order of the form; a yes_no value is apply.yes or apply.no; a number has the digits
 * of the language. `not` of is_true is "<field> is No"; `not` of eq, ne, in, not_in, gt, gte, lt, lte is
 * the opposite leaf. `all` joins with upload.needed.and, `any` with upload.needed.or.
 * A field that is not in the form, an option code that is not an option, a shape that is not known,
 * `not` of another node, or a text longer than NEEDED_MAX_LENGTH: upload.needed.generic.
 */
export function neededBecauseOf(condition: unknown, form: FormModel, lang: Lang): string;

// file-rules.ts
/** photo and signature: [JPEG, "10 KB to 50 KB", "138 × 177 pixels", "3.5 cm × 4.5 cm"]. The cm chip is PRINT_CM of the kind (fixed). */
export function chipsOf(kind: 'photo' | 'signature', limits: SlotLimits, lang: Lang): string[];
/** A document: "PDF, 100 KB to 300 KB"; 2 types: "PDF or JPEG, 50 KB to 500 KB". */
export function fileRulesText(limits: SlotLimits, lang: Lang): string;
/** The caution text of a card with the limits of the drive (upload.photo.caution, upload.signature.caution). */
export function cautionOf(kind: 'photo' | 'signature', limits: SlotLimits, lang: Lang): string;

// file-name.ts
/** `<title>.pdf` for application/pdf, `<title>.jpg` for image/jpeg, else the title. */
export function shownFileName(title: string, contentType: string | null): string;

// useUpload.ts: send(blob, contentType, name?) ; the state `file.name` is `name ?? title`. The name is not sent and not logged.

// DocumentTable.tsx
export interface DocumentTableProps {
  lang: Lang;
  view: DraftView;
  /** false: the read-only view (no chooser; Download stays). */
  editable: boolean;
  /** The error of "Save and continue" of a slot. */
  missingOf?: ((slot: string) => string | undefined) | undefined;
  queue?: UploadQueue | undefined;
  versionOf?: (() => number) | undefined;
  setVersion?: ((next: number) => void) | undefined;
  onChecked?: ((slot: string) => void) | undefined;
  onError?: ((slot: string, message: string | undefined) => void) | undefined;
}
/** null when view.documents is []. */
export function DocumentTable(props: DocumentTableProps): ReactElement | null;

// DownloadButton.tsx
/** A button "Download" with the title in a .rb-sr span. At the click: loadFileLink, then window.location.assign(url). undefined: onFailed(). */
export function DownloadButton(props: {
  lang: Lang;
  driveCode: string;
  slot: string;
  title: string;
  onFailed: () => void;
}): ReactElement;
```

Markup: `div.rb-doctable-wrap` > `table.rb-doctable` with `caption` (`upload.docs.caption`), `thead` with 5 `th[scope="col"]`, and 1 `tr` for each item of `view.documents` with `th[scope="row"]` (the label) and 4 `td`, each with `data-label` = its column name (for the stacked rows on a phone). A needed row: `div#<fieldIdOf(slot)>[tabindex="-1"]` in the action cell with the chooser (`label.rb-btn.rb-btn-secondary.rb-btn-sm` with `input[type="file"].rb-sr`, `accept` the content types, `aria-describedby` the ids of the row head and the rules cell and the error). States of a needed row: `Not uploaded` + `Choose file`; uploading: the R1-15 `progress` element and `upload.uploading`; error: the error text (`.rb-error-msg`), `Choose file`, and `Try again` when `canRetry`; uploaded (`file.state === 'checked'` of the view, or the state `done`): `<name>, <size>` (`upload.fileLine`), `Uploaded`, `Download`, then the chooser `Replace`. A row that is not needed: `Not needed`, the action cell is empty. The table has 1 `Notice` with `tone="danger"` and `announce` above it when a download failed (`upload.docs.downloadFailed`). The file is the `DraftFile` of `view.files` with the slot of the document.

- [ ] **Step 1: Write the failing tests.**
  - `upload-needed-because.test.ts` (the form of `draftView('wbp_cons_2024').form`):
    - `it('TC-R1-60-35 the text of each condition type', ...)`: the 12 calls (a) to (l) with the 12 `en` results of the test case. For (i), the label is read from the form in the test.
    - `it('TC-R1-60-36 the generic text and Bengali', ...)`: (a), (b), (c): `Needed for some answers in this form`. (d): an `all` 4 levels deep that gives more than 160 characters gives the generic text; a short one gives the full text. No result contains `zz_unknown`, `"Z"`, `{` or `op`. Inputs of a bad shape (`'x'`, `[]`, `{ op: 'eq' }`, `{ op: 'zz', field: 'category' }`, `{ op: 'in', field: 'category', values: 'C' }`) give the generic text and do not throw. (e): the `bn` results use the `bn` labels of the form and `t('bn', ...)` of the joiners; assert them with `t` and the labels (not a literal), and that no result has `[A-Za-z]`.
  - `upload-document-table.test.ts` (jsdom; the mocks of `upload-step.test.ts` for `next/navigation` and the API client; a view of `wbp_cons_2024` with `documents` and `files` of the 4 documents of `t_docs_2024`):
    - `it('TC-R1-60-37 (table) all documents show, with the reason', ...)`: the caption, the 5 column heads, 4 rows in order with `th[scope="row"]`; the 4 rows of the test case (reason, rules, status, action).
    - `it('TC-R1-60-38 (table) the status follows the view', ...)`: `needed` true with a `missing` file: `Not uploaded` + `Choose file`; with a `checked` file: `Uploaded` + `Download` + `Replace`; `needed` false with a `checked` file left in the store: `Not needed`, no `Download`, no chooser.
    - `it('TC-R1-60-39 (table) the file name of this page and the generated name', ...)`: choose a file `caste.pdf` of 204800 bytes for `document.caste_cert` (the mocks answer the link, the PUT and the confirm): the row has `caste.pdf, 200 KB`; the body of `requestUploadLink` and of `confirmUpload` has no `caste.pdf`. A view with the `checked` file and no upload in the page: `Caste certificate.pdf, 200 KB`; `image/jpeg` gives `.jpg`. `fileRulesText`: `PDF, 100 KB to 300 KB` and `PDF or JPEG, 50 KB to 500 KB`.
    - `it('TC-R1-60-40 (table) Download asks for a link at the click', ...)`: at the render `loadFileLink` has 0 calls and the markup has no `X-Amz-`, no `files/`, no `http`; the name of the button is `Download Caste certificate`; a click calls `loadFileLink('wbp_cons_2024', 'document.caste_cert')` 1 time and `window.location.assign` with its URL; a second click asks again.
    - `it('TC-R1-60-41 (table) the photo and the signature are not rows', ...)`: the row heads are only the 4 document labels.
    - `it('TC-R1-60-42 (table) a failed download shows a clear text', ...)`: `loadFileLink` resolves `undefined`: 1 `[role="alert"]` with `We could not get the file. Try again.`; `window.location.assign` has 0 calls; the button is enabled; the container text has no `404`, `503`, `file_not_found`.
    - `it('TC-R1-60-68 (table) the table renders and acts with no console call', ...)`; `editable` false: 0 `input`, `Download` stays for an uploaded needed row.
- [ ] **Step 2: Run and see the failure.** `corepack pnpm --filter portal exec vitest run test/upload-needed-because.test.ts test/upload-document-table.test.ts` — Expected: FAIL (the modules are not found).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-35, -36, -37 to -42 (table)"`
- [ ] **Step 4: Write the code.** Write no CSS.
- [ ] **Step 5: Run.** `corepack pnpm --filter portal test` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): document table with the reason, the file name and Download"`

---

### Task 7: Rules window, rule lists, declaration checkbox and the client call (group B)

**Files:**

- Create: `apps/portal/components/apply/upload/RulesList.tsx`, `RulesWindow.tsx`, `declarations.ts`, `useDeclaration.ts`, `DeclarationCheckbox.tsx`, `apps/portal/test/upload-rules-window.test.ts`, `apps/portal/test/upload-declaration.test.ts`
- Modify: `apps/portal/lib/candidate-api.client.ts`, `apps/portal/components/apply/steps.ts`, `apps/portal/test/upload-api.test.ts`, `apps/portal/test/apply-layout.test.ts` and `upload-step.test.ts` (X8)

**Interfaces:**

```ts
// candidate-api.client.ts
export type DeclarationSaveResult =
  | { status: 'ok'; view: DraftView }
  | { status: 'refused'; code: 'draft_changed' | 'declaration_outdated' | 'drive_not_open' }
  | { status: 'unauthorized' }
  | { status: 'failed' }; // each other answer, and a request with no answer
/** PUT /candidate/v1/drives/<code>/application/declarations/<id>. */
export async function saveDeclaration(
  driveCode: string,
  id: DeclarationId,
  body: { version: number; textVersion: number; lang: 'en' | 'bn'; ticked: boolean },
): Promise<DeclarationSaveResult>;

// upload/declarations.ts (pure)
/** true: the view has the declaration at the current text version. */
export function tickedOf(view: DraftView, id: DeclarationId, texts?: DeclarationTexts): boolean;

// steps.ts: stateOf(view, sectionId, texts: DeclarationTexts = DECLARATION_TEXTS) (P19). The other exports do not change.

// useDeclaration.ts
export interface DeclarationState {
  ticked: boolean; // the stored state that the page knows
  busy: boolean;
  error: string | undefined; // the text of the notice
  toggle: (next: boolean) => void;
}
export function useDeclaration(options: {
  lang: Lang;
  view: DraftView;
  id: DeclarationId;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
}): DeclarationState;

// DeclarationCheckbox.tsx
export function DeclarationCheckbox(props: {
  lang: Lang;
  id: string;
  label: string;
  hintId: string;
  enabled: boolean;
  checked: boolean;
  onChange: (next: boolean) => void;
}): ReactElement;

// RulesList.tsx
export function PhotoRules(props: { lang: Lang }): ReactElement; // ul with 9 li (upload.photo.rule1 to rule9)
export function SignatureRules(props: { lang: Lang }): ReactElement; // p (upload.signature.rule) and ul with 2 li (exampleA, exampleB)

// RulesWindow.tsx (mounted only while it is open, as CropDialog)
export type RulesTab = 'photo' | 'signature';
export function RulesWindow(props: {
  lang: Lang;
  initialTab: RulesTab;
  applicantName: string;
  /** The sample pictures of each tab (the step gives the 4 components of @prb/ui). */
  samples: Readonly<Record<RulesTab, ReactNode>>;
  /** The tabs that were shown, in the order of the first show. Called 1 time. */
  onClose: (viewed: readonly RulesTab[]) => void;
}): ReactElement;
```

`useDeclaration.toggle`: with a ref `running` true it returns (P20). Else it sets `busy`, and `queue(() => saveDeclaration(view.driveCode, id, { version: versionOf(), textVersion: DECLARATION_TEXTS[id].textVersion, lang, ticked: next }))`. `ok`: `setVersion(view.version)`, `ticked` = the stored state of the answer, `router.refresh()`. `refused` `draft_changed`: the error `apply.changed` and `router.refresh()`; `declaration_outdated`: `upload.declaration.outdated`; `drive_not_open`: `upload.error.drive_not_open` and `router.refresh()`. `unauthorized`: `window.location.assign(applyLogInHref(driveCode, lang))`. `failed`: `upload.declaration.failed`. On each failure `ticked` stays the stored state. A new `view` from the server sets `ticked` from `tickedOf`. `DeclarationCheckbox`: `label.rb-choice` with `input[type="checkbox"]` (controlled; `disabled` when not `enabled`; `aria-describedby={hintId}` when not `enabled`) and a `span`; the hint `p.rb-hint#<hintId>` (`upload.declaration.hint`) shows only when not `enabled`.

`RulesWindow`: `dialog.rb-modal.rb-ruleswin` opened with `showModal()` in an effect; `aria-labelledby` its `h2` (`upload.rules.title`); the head has the `Close` button (`rb-modal-close`, `aria-label` `modal.close`); `div[role="tablist"]` with 2 `button[role="tab"]` (roving `tabindex`, `aria-selected`, `aria-controls`); 2 `div[role="tabpanel"]` (`aria-labelledby` its tab; the panel that is not selected has `hidden`); each panel: lead-in 1, the samples of the tab, lead-in 2, the rules (`PhotoRules` or `SignatureRules`), `p` `upload.applicantName`. The first focus is on the selected tab. `ArrowRight` and `ArrowLeft` move with wrap, `Home` and `End` go to the first and the last tab; the tab that gets the focus is selected. `onCancel` (Escape): `preventDefault`, then the close. The close: `dialog.close()` first (the browser gives the focus back to the opener), then `onClose(viewed)`. A click on the backdrop does nothing. Only its own dialog handles the key: no listener on `document`.

- [ ] **Step 1: Write the failing tests.**
  - `upload-rules-window.test.ts` (jsdom; `HTMLDialogElement.prototype.showModal` and `close` fakes as the `CropDialog` tests):
    - `it('TC-R1-60-07 the 9 photo rules, in order, in each language', ...)`: `PhotoRules` `en`: 1 `ul`, 9 `li` with the 9 texts of the test case in order; `bn`: 9 `li`, each the `bn` value of its key, not `''`, no `[A-Za-z]`.
    - `it('TC-R1-60-12 the signature rule and the 2 examples', ...)`: the 3 `en` texts; `bn`: the 2 examples contain `ABC DEF`, `Abc Def`, `MD. ABC DEF`, `Md. Abc Def`; with these 4 names removed the `bn` texts have no `[A-Za-z]`.
    - `it('TC-R1-60-16 the tabs with the keyboard', ...)`: the 4 key presses of the test case; `tabindex`; `aria-controls` and `aria-labelledby` pairs; the panel that is not selected is `hidden`.
    - `it('TC-R1-60-20 the Close button, Escape and the backdrop', ...)`: (a) `Close`: `onClose` 1 call with `['photo']`; after `ArrowRight`: `['photo', 'signature']`. (b) a `cancel` event: the same. (c) a `click` event on the `dialog` element itself: `onClose` has 0 calls. A second `Close` click makes no second call.
    - `it('TC-R1-60-15 (window) the content of each tab', ...)`: `initialTab` `photo`: the dialog name is `Rules and samples`; the tab `Photo` is selected; its panel has lead-in 1, lead-in 2, 9 `li`, the `samples.photo` node and `Applicant name: ANANYA MONDAL`. `initialTab` `signature`: `How to sign in longhand. The pictures below are samples only.`, the rule, the 2 examples, the node, the name. `bn`: the label is the `bn` value and the name stays `ANANYA MONDAL`.
    - `it('TC-R1-60-68 (window) the window renders and acts with no console call', ...)`.
  - `upload-declaration.test.ts`:
    - `it('TC-R1-60-54 (texts) the keys of the constant are texts of @prb/ui', ...)`: for each ID, `t('en', DECLARATION_TEXTS[id].textKey)` is `DP` or `DS`, and `t('bn', ...)` is not the key.
    - `it('TC-R1-60-21 (checkbox) disabled with a hint until it is enabled', ...)`: `enabled` false: `disabled`, unchecked, `aria-describedby` to a visible `p` with `Open "See the rules and samples" first.`; a click calls `onChange` 0 times. `enabled` true: no hint, no `aria-describedby`, a click calls `onChange(true)`.
    - `it('TC-R1-60-22, -23 (hook) a tick and an untick send the version of the page', ...)`: a host component with `useUploadQueue(6)` and `useDeclaration`; `saveDeclaration` is a mock. Tick: 1 call with `('wbp_cons_2024', 'photo', { version: 6, textVersion: 1, lang: 'en', ticked: true })`; the answer view has version 7; untick: `{ version: 7, ..., ticked: false }`. `router.refresh` 1 call for each.
    - `it('TC-R1-60-24 (hook) a failed tick goes back and gives a plain text', ...)`: the 5 results: `refused` `draft_changed` → `Your application changed in another window. We loaded the latest answers.` and 1 `refresh`; `declaration_outdated` → `The text of this declaration changed. Read it again, then tick it.`; `drive_not_open` → `t('en', 'upload.error.drive_not_open')`; `failed` → `We could not save your tick. Try again.`; a rejected promise → the same. In each case `ticked` is false and the text has no `409`, `503`, `draft_changed`.
    - `it('TC-R1-60-25 (hook) a second press while the request runs sends nothing', ...)`: 2 `toggle(true)` calls before the mock resolves: 1 call of `saveDeclaration`.
    - `it('TC-R1-60-26 (hook) a tick waits for the upload of the queue', ...)`: put a task in the queue that sets the version to 5 at its end; call `toggle(true)` before the task ends: `saveDeclaration` gets `version: 5`, after the task.
    - `it('TC-R1-60-69 the upload step needs the declarations in the stepper', ...)`: `stepperStepsOf` with a view of `wbp_cons_2024`, all sections `complete`, current `uploads`: (a) all files checked, `declarations` `{}`: step 4 `inProgress`; (b) both declarations at version 1: `completed`; (c) `stateOf(view, 'uploads', texts)` with `texts.photo.textVersion` 2: `incomplete` (so `inProgress`). Step 5 is `locked` in each case. No file and no declaration: `notStarted` when it is not current.
  - `upload-api.test.ts`: `it('TC-R1-60-22 (api) saveDeclaration sends 1 PUT and reads each answer', ...)`: the URL `/candidate/v1/drives/wbp_cons_2024/application/declarations/photo`, the method, the JSON body with exactly the 4 keys, `credentials: 'same-origin'`; `200` with a view → `ok`; `200` with `{}` → `failed`; `409` with each of the 3 codes → `refused`; `401` → `unauthorized`; `503`, `500`, `404`, a rejected `fetch` → `failed`.
  - X8.
- [ ] **Step 2: Run and see the failure.** `corepack pnpm --filter portal exec vitest run test/upload-rules-window.test.ts test/upload-declaration.test.ts test/upload-api.test.ts test/apply-layout.test.ts` — Expected: FAIL (the modules are not found; `saveDeclaration` is not exported; step 4 is `completed` with no declaration).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-07, -12, -15 (window), -16, -20, -21 to -26 (hook), -54 (texts), -69"`
- [ ] **Step 4: Write the code.** Write no CSS.
- [ ] **Step 5: Run.** `corepack pnpm --filter portal test` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): rules and samples window, declaration checkbox and its save"`

---

### Task 8: The cards and the step in the step card (group C)

**Files:**

- Create: `apps/portal/components/apply/upload/PictureCard.tsx`, `apps/portal/components/apply/useSavedShown.ts`, `apps/portal/test/upload-cards.test.ts`
- Modify: `apps/portal/components/apply/upload/UploadStep.tsx`, `UploadField.tsx`, `ReadOnlyFiles.tsx`, `apps/portal/components/apply/SectionForm.tsx`, `useDraftSave.ts`, `ApplyScreen.tsx` (only if a prop changes), `apps/portal/test/apply-static.test.ts`; the tests of X9

**Interfaces:**

```ts
// useSavedShown.ts (the code of SectionForm.tsx lines 101 to 110, moved; SectionForm uses it)
/** view.savedAt; but undefined for 100 ms after the mount when a save asked for a settle (R1-59 P6). It follows each new savedAt. */
export function useSavedShown(savedAt: string | null): string | undefined;

// UploadField.tsx: 1 new optional prop; with no `card` the markup of main does not change.
card?: {
  title: string;               // the card title (P9): the name of the field group, the crop dialog and the texts
  replaceLabel: string;
  describedBy: string;         // the ids of the chips and the caution
  applicantName: string;
  caution: string;
} | undefined;

// PictureCard.tsx
export interface PictureCardProps {
  lang: Lang; kind: 'photo' | 'signature'; driveCode: string; file: DraftFile; applicantName: string;
  missing?: string | undefined;
  queue: UploadQueue; versionOf: () => number; setVersion: (next: number) => void;
  onChecked: (slot: string) => void;
  onError: (slot: string, message: string | undefined) => void;
  declaration: { checked: boolean; enabled: boolean; onChange: (next: boolean) => void };
  onOpenRules: () => void;
}
export function PictureCard(props: PictureCardProps): ReactElement;

// UploadStep.tsx: the props do not change ({ lang, view, step?, total? }); step and total default to stepPositionOf(view, UPLOADS_STEP).
```

Fixed ids: `rb-upload-<kind>` (`fieldIdOf`), `rb-upload-<kind>-rules` (the button "See the rules and samples"), `rb-upload-<kind>-declaration` (the checkbox), `rb-upload-<kind>-hint`, `rb-upload-<kind>-chips`, `rb-upload-<kind>-caution`.

Markup of a card, in this order (TC-R1-60-06, -11): `section.rb-upload-card[aria-labelledby]` > `h3` (the title of the page language, `span.rb-req[aria-hidden="true"]` `*`, `span.rb-sr` ` (required)` with the text that the R1-14 required mark uses) > `p.rb-upload-card-alt[lang]` (the title of the other language) > `ul.rb-chips#…-chips` (4 `li.rb-chip` from `chipsOf`) > (photo only) `p` `upload.photo.ruleLine` > `UploadField` with `card` (`FileUpload` with `headless`, `replaceLabel`, `describedBy`; `removable={false}`) > (signature only) `p` `upload.applicantName` and `p` `upload.signature.matchNote` beside the preview (they show with no preview too) > `button#…-rules.rb-btn.rb-btn-tertiary[type="button"]` `upload.rules.link` > `DeclarationCheckbox` > `details[open]` with `summary` (`upload.photo.rulesTitle` or `upload.signature.rulesTitle`) and `PhotoRules` or `SignatureRules` > `Notice tone="warning"` with `p#…-caution`: `strong` `upload.caution.lead` and `cautionOf(...)`.

`UploadStep`:

```tsx
<form id="rb-apply-form" tabIndex={-1} method="post" noValidate onSubmit={onSubmit}>
  <StepCard lang={lang} id="rb-apply-section" title={title} step={step} total={total} draftSavedAt={savedShown}>
    <Notice tone="danger">{t(lang, 'upload.warning.recentPhoto')}</Notice>   {/* not announced: no role */}
    {/* 1 Notice tone="danger" announce for a failed tick; the notice upload.stepDone; the ErrorSummary */}
    <PictureCard kind="photo" ... />
    <PictureCard kind="signature" ... />
    <DocumentTable lang={lang} view={view} editable ... />
    {rules === undefined ? null : <RulesWindow initialTab={rules} samples={...} onClose={onRulesClose} ... />}
  </StepCard>
</form>
```

State of the step: `enabled: ReadonlySet<DeclarationId>` starts with the IDs that `tickedOf` gives and only grows; `onRulesClose(viewed)` adds the viewed tabs (TC-R1-60-21, -22, -23). `onSubmit` makes the problems in this order: photo file, photo declaration, signature file, signature declaration, each needed document. A missing file: `{ field: fieldIdOf(slot), message: t(lang, 'upload.missing', { title }) }` (the card title for the 2 pictures). A declaration that is not ticked: when its checkbox is not enabled, `{ field: 'rb-upload-<kind>-rules', message: upload.declaration.openPhoto | openSignature }`; when it is enabled, `{ field: 'rb-upload-<kind>-declaration', message: t(lang, 'upload.declaration.tick', { title }) }`. With no problem: the notice `upload.stepDone` and `announce`. No request goes out from `onSubmit`. The W6 rule of R1-59 stays (the link of a file follows the error that the field shows now). `useDraftSave.ts`: remove the `next === UPLOADS_STEP` branch; each saved step asks `requestSettle(undefined, true)` (P21).

`ReadOnlyFiles` (a view that is not open): the photo and the signature with their previews and the card titles; `p` `upload.applicantName`; for each stored declaration at the current version, `p` `t(lang, 'upload.declaration.ticked', { text })`; the button "See the rules and samples" for each kind with a `RulesWindow` (a small client component in the same file or in `PictureCard.tsx`); `DocumentTable` with `editable={false}`. 0 `input`.

- [ ] **Step 1: Write the failing tests** `apps/portal/test/upload-cards.test.ts` (the harness of `upload-step.test.ts`), and change X9.
  - `it('TC-R1-60-04 the upload step in the StepCard', ...)`: (a) `savedAt` `T1`, `en`: `h2` `Photo, signature and documents`; `Step 4 of 5`; `Draft saved at 12:00 pm` in `.rb-stepcard-saved[role="status"]`. (b) `savedAt` null: the status element exists and is `''`. (c) `bn`: the `bn` value of `frame.stepOf` with `৪` and `৫`; the time has Bengali digits; the head has no `[0-9]`. In each: exactly 1 `button[type="submit"]`, inside `form#rb-apply-form`; 0 `.rb-form-section`; the first child of `.rb-stepcard-body` is `.rb-notice.rb-notice-danger` with 1 `svg[aria-hidden="true"]`, no `role` and no `aria-live` (TC-R1-60-05).
  - `it('TC-R1-60-08 the photo chips and caution use the drive limits', ...)`: (a) and (b) of the test case: the 4 chips in order, the full caution text, `strong` with `Caution`, the notice class `rb-notice-warning`.
  - `it('TC-R1-60-13 the signature chips and caution', ...)`: (a) and (b).
  - `it('TC-R1-60-06, -11 (card) the content of each card in order', ...)`: the DOM order above (`compareDocumentPosition`); the heading has `*` with `aria-hidden` and `(required)`; the other-language title; `Choose photo` / `Choose signature`; the checkbox with the label `DP` / `DS`, unchecked and disabled; `details[open]`; 9 `li` in the photo card; with a `checked` file: `Replace photo` and 0 `Choose photo`, 0 `Remove` (TC-R1-60-09).
  - `it('TC-R1-60-14 (card) the applicant name comes from the view', ...)`: `applicantName` `MD. ABC DEF`: the signature card has `Applicant name: MD. ABC DEF` and the match note, with and without a checked signature; a name of 45 characters is whole in the text; the name is not read from `view.values`.
  - `it('TC-R1-60-21 (step) a close of the rules window enables the checkbox of each tab seen', ...)`: open from the photo card, close: photo enabled, signature disabled; open, select `Signature`, close: both enabled. A view with a stored photo declaration: the photo checkbox is checked and enabled at the first render.
  - `it('TC-R1-60-27 (step) Save and continue refuses a missing file or tick', ...)`: (a) to (d) of the test case: the heading of the summary, the link texts, the `href` values (`#rb-upload-photo-rules`, `#rb-upload-signature-declaration`, `#rb-upload-photo`), no request (`saveDeclaration`, `requestUploadLink` 0 calls), (d) the notice `All photo, signature and document uploads are saved.`
  - `it('TC-R1-60-02 (step) the saved text follows a new view', ...)`: render with `savedAt` `T1`, then the same step with a view of `T1` + 5 min: `.rb-stepcard-saved` is `Draft saved at 12:05 pm`; `#rb-apply-live` does not contain `Draft saved`.
  - `it('TC-R1-60-56 (page) the read-only view after the close', ...)`: `ApplyScreen` with `window` `closed`, both files checked, both declarations: 2 texts that start with `Ticked: `; 0 `input`; 0 buttons `Choose photo`, `Replace photo`, `Choose file`, `Save and continue`; 2 buttons `See the rules and samples`.
  - `it('TC-R1-60-68 (cards) each new component renders in en and bn with no console call', ...)`: the step, the 2 cards, the read-only view; act: open and close the window, tick, submit.
  - `apply-static.test.ts`: `it('TC-R1-60-67 (static) no new source file has a console call', ...)`: no file of `apps/portal/components/apply/**` and of `packages/ui/src/content/samples/**` matches `/\bconsole\./`; `it('TC-R1-60-35 (static) no source file of the upload step has a field ID of a drive', ...)` (the pattern of TC-R1-59-25).
- [ ] **Step 2: Run and see the failure.** `corepack pnpm --filter portal exec vitest run test/upload-cards.test.ts test/upload-step.test.ts test/upload-summary.test.ts test/apply-static.test.ts` — Expected: FAIL (no `.rb-stepcard` on the upload step; the module `PictureCard` is not found).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-60-04, -06, -08, -11, -13, -14, -21, -27, -56 (unit), -67 (static)"`
- [ ] **Step 4: Write the code.** Record the baseline of `upload-body.test.ts` again (`R1_59_RECORD=1`), then run it without the variable. Write no CSS.
- [ ] **Step 5: Run.** `corepack pnpm --filter portal test` and `corepack pnpm --filter @prb/ui test` — PASS. `git diff main -- apps/portal/test/upload-step.test.ts apps/portal/test/upload-summary.test.ts` shows only changes of the kinds of X7, X8 and X9.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): upload step in the step card with the photo and signature cards and the document table"`

---

### Task 9: e2e of the step, the cards, the window and the declarations; their CSS (group C)

**Files:**

- Create: `apps/portal/e2e/profile/drives/legacy-world.ts`, `legacy-step.spec.ts`, `legacy-rules.spec.ts`, `legacy-declare.spec.ts`, `packages/ui/test/upload-step-css.test.ts`
- Modify: `packages/ui/src/styles/portal.css`; portal markup only to repair a failure

**Interfaces:**

```ts
// legacy-world.ts. It imports from './upload-world', './layout-world' and '../world'.
export const U = '/drives/wbp_cons_2024/apply?section=uploads';
export const UD = '/drives/t_docs_2024/apply?section=uploads';
export const DP = 'I have seen how the photo must look, and I uploaded and cropped it accordingly.';
export const DS = 'I have seen how to sign, and I uploaded and cropped it accordingly.';
export const PM = { ...P1, name: 'MD. ABC DEF' };
export const PL = { ...P1, name: 'SUBHANKAR CHATTOPADHYAY BANDYOPADHYAY MUKHERJE' };
/** PNG1000 (P23). */
export function quartersPng(name?: string): TestFile;
/** D3F: draftD3, then a checked photo and a checked signature through upload.apiUpload (version 6). The JPEG bytes come from the makers of @prb/files/test-support. */
export function draftD3F(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who?: CandValues,
): Promise<AccountInput>;
/** PUT of a declaration through page.request with the Origin of the portal and the current draft version. */
export function tickByApi(
  page: Page,
  id: 'photo' | 'signature',
  code?: string,
  lang?: 'en' | 'bn',
): Promise<APIResponse>;
/** A draft in t_docs_2024 (upload.docsDrive, clock T_DOCS) with `personal` and `service` saved. */
export function docsDraft(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues,
  service: Record<string, unknown>,
): Promise<AccountInput>;
export function card(page: Page, kind: 'photo' | 'signature'): Locator; // main section.rb-upload-card by its heading
export function rulesWindow(page: Page): Locator; // dialog named 'Rules and samples' (bn: the bn value)
export function openRules(page: Page, kind: 'photo' | 'signature'): Promise<void>;
/** The PUT requests of the declarations of the page, with their JSON bodies. */
export function declarationPuts(page: Page): { url: string; body: unknown }[];
```

CSS of this task in `portal.css` (each selector with `.rb-portal`; tokens only): `.rb-upload-card` (card padding `var(--density-card-pad)` or the token that `.rb-stepcard-body` uses; a border as the other compact cards; `grid-column: 1 / -1`), `.rb-upload-card h3` and `.rb-upload-card-alt`, `.rb-chips` (`display: flex; flex-wrap: wrap; gap`; `list-style: none`) and `.rb-chip` (`white-space: normal`; the help text size of the density table), the layout of the name and the note beside the signature preview (`overflow-wrap: anywhere` for the name), `.rb-upload-card details` and `summary` (the target size: 24 px on a desktop, 44 px on a phone), the checkbox target, `dialog.rb-ruleswin` (`max-width: min(100vw - 2rem, 56rem)`, `max-height: 100dvh - 2rem`, the body scrolls with `overflow: auto`, the head does not scroll), the `tablist` and the selected `tab` (the primary line of the stepper), `.rb-ruleswin .rb-sample` (`max-width: 100%; height: auto`), and the margin of a notice in the step card body (the R1-59 rule covers `.rb-notice`).

- [ ] **Step 1: Write the helpers, the CSS test and the specs.** `beforeEach`: clock `T1`; viewport `V1280` if the test gives no width.
  - `packages/ui/test/upload-step-css.test.ts` (`parseRules` of `test/support/css.ts`): `it('TC-R1-60-03 (CSS) the upload step rules are in the portal scope', ...)`: each rule of `portal.css` whose selector contains `rb-upload-card`, `rb-chip`, `rb-ruleswin`, `rb-doctable` or `rb-crop-` has `.rb-portal` in each selector; no such rule has `!important` or a `px` `font-size`; the rule `.rb-portal .rb-chips` has `flex-wrap: wrap`.
  - `legacy-step.spec.ts`:
    - `test('TC-R1-60-01 the upload body in the step card at 1280 px', ...)`: `draftD3`; open `U`. `section.rb-stepcard.rb-compact` labelled by the `h2`; `Step 4 of 5`; `SAVED` within 20 px of the head right; the body order (warning, photo card, signature card; 0 `table` for `wbp_cons_2024`); the foot with 1 primary `Save and continue` and `Fields marked * are required.`; 0 `.rb-form-section`; `visibleCount(page, SAVED)` is 1.
    - `test('TC-R1-60-02 the saved text follows each change', ...)`: `draftD3`; set the clock to `T1` + 5 min and log in again; (a) upload `quartersPng()` as the photo; `await expect(saved).toHaveText('Draft saved at 12:05 pm')`; (b) `openRules`, close, tick: the same text; `visibleCount` 1; exactly 1 `[role="status"], [aria-live]` holds the text; 0 `.rb-notice` holds `Draft saved`.
    - `test('TC-R1-60-03 the card sizes are rb-compact', ...)`: the computed values of the test case at `V1280` and `V390`, `en` and `bn`; each card is as wide as the content box of `.rb-stepcard-body` (1 px).
    - `test('TC-R1-60-05 the danger warning about the 3-month photo', ...)`: `en` and `bn`: the first element child of `.rb-stepcard-body` is `.rb-notice-danger` with the text of `upload.warning.recentPhoto`; `svg[aria-hidden="true"]`; no `role`; it is before the photo card; `bn` has `৩` and no `[0-9]`.
    - `test('TC-R1-60-06 the photo card content in order', ...)`, `test('TC-R1-60-11 the signature card content in order', ...)`: the rows of the test cases (accessible names with `(required)`; the 4 chips; the disabled checkbox; `details` open).
    - `test('TC-R1-60-09 "Choose photo" becomes "Replace photo"', ...)`: upload `quartersPng()`; the preview `img` is 138 x 177 px (attributes); the file line; `Replace photo`; 0 `Choose photo`, 0 `Remove`; the order of TC-R1-60-06 stays.
    - `test('TC-R1-60-10 the photo card on a phone and at 320 px with A+', ...)`: (a), (b), `en` and `bn`: `cutTexts(page, '.rb-chip')` is `[]`; `Choose photo` ≥ 44 x 44 px; the `label.rb-choice` of the checkbox ≥ 44 x 44 px; `findReflowProblems(width)` is `[]`; `scrollWidth` is the viewport width.
    - `test('TC-R1-60-14 the applicant name beside the signature preview', ...)`: (a) `draftD3F`; (b) `PM`; (c) `PL` at `V320` with `size=120` (`scrollWidth` 320; `cutTexts` of the name is `[]`); (d) `draftD3`.
  - `legacy-rules.spec.ts`:
    - `test('TC-R1-60-15 the window opens on the tab of its card', ...)`: (a) to (c); the 4 samples by `getByRole('img', { name: t('en', 'sample.<name>.alt') })`; with the window open, `page.locator('main').evaluate((el) => el.closest('[inert]') !== null || document.querySelector('dialog[open]')?.matches(':modal'))` is true and a click at the place of `Save and continue` sends no request and shows no error summary.
    - `test('TC-R1-60-17 the focus trap, Escape and the return of the focus', ...)`: 20 `Tab` and 20 `Shift+Tab`: `document.activeElement` is inside the dialog each time; the first focus is the selected tab; `Escape`: the dialog is gone; the active element is `#rb-upload-photo-rules` with `outline-width` `3px`.
    - `test('TC-R1-60-18 Escape acts only for its own dialog', ...)`: `V390`; open `All steps`; `openRules`; 1 `Escape`: the window is gone; `All steps` has `aria-expanded="true"`; the URL is the same; then focus `All steps` and press `Escape`: `aria-expanded="false"`.
    - `test('TC-R1-60-19 the window on a phone, in Bengali, with A+', ...)`: `/bn` + `U`; `V390`, and `V320` with `size=120`: the dialog box is inside the viewport; `document.documentElement.scrollWidth` is the viewport width; the dialog body has `scrollHeight > clientHeight` and the page does not scroll; `Close` is in the viewport and ≥ 44 x 44 px; the tab names and lead-ins are the `bn` values; each `svg.rb-sample` box is not wider than the dialog body and has its `viewBox` aspect ratio (1 %); the name is `ANANYA MONDAL`.
    - `test('TC-R1-60-21 the checkbox is disabled until the rules window closed', ...)`: `draftD3F`; steps (1) to (3); the request list has 0 `PUT` after a `click({ force: true })` on the disabled checkbox; then open, select `Signature`, close: both enabled.
  - `legacy-declare.spec.ts`:
    - `test('TC-R1-60-22 a tick stores the declaration', ...)`: the body `{ version: 6, textVersion: 1, lang: 'en', ticked: true }`; `200`; `apply.draftRows()`: `version` 7 and the exact `declarations`; 1 new `application.declaration_ticked` row (`newEvents`); after `page.reload()`: photo checked and enabled, signature unchecked and disabled.
    - `test('TC-R1-60-23 an untick removes the declaration', ...)`.
    - `test('TC-R1-60-24 a failed tick goes back; no technical text', ...)`: (a) to (e) with `page.route` (`route.abort()` for (e)); 1 `[role="alert"]` in `.rb-stepcard`; the checkbox is unchecked; `main` has no `409`, `503`, `draft_changed`, `declaration_outdated`, `stack`.
    - `test('TC-R1-60-25 a double press of the checkbox', ...)`: 2 clicks with `{ delay: 0 }` in 1 `evaluate` (`el.click(); el.click()`): the `PUT` list has 1 request with version 6 (P20); no alert; the stored state equals `isChecked()`; the new audit rows equal the count of `200` answers.
    - `test('TC-R1-60-26 a tick during an upload: 1 queue, no conflict', ...)`: `draftD3`; enable the photo checkbox (`openRules`, close); slow the network with a CDP session (`Network.emulateNetworkConditions`, 50000 bytes/s up); choose and crop `quartersPng()`; `await page.waitForRequest` of the storage `PUT`; tick; then: no `[role="alert"]` with the "changed" text; the row has version 6, a `checked` photo (`upload.fileRows`) and `declarations.photo`; 1 `application.file_added` and 1 `application.declaration_ticked` row.
    - `test('TC-R1-60-27 "Save and continue" refuses a missing declaration', ...)`: (a) to (d) (use `tickByApi` for the stored ticks); the summary is focused; a click on the first link focuses its target; 0 requests to `/candidate/v1/` after the click of `Save and continue` in (a) to (c).
    - `test('TC-R1-60-56 the read-only view after the close', ...)`: `draftD3F`, both ticks by API; clock `AFTER_CLOSE`; log in again; open `U`: the row of the test case; `axeViolations(page)` is `[]`. (The download part is in TC-R1-60-40, Task 10, with a closed `t_docs_2024`.)
    - `test('TC-R1-60-64 no session: no name and no declaration in the page', ...)`: make the draft and the ticks in a setup context; a context with no cookie: `request.get` of `U` and `/bn` + `U` with `maxRedirects: 0`: `3xx` to the log-in path of TC-R1-59-09; no body contains `ANANYA`, `Applicant name`, `I have seen how`, `X-Amz-`, `files/`.
- [ ] **Step 2: Run and see the failure.** Build the portal. Run `corepack pnpm --filter @prb/ui exec vitest run test/upload-step-css.test.ts` and the 3 specs.
      Expected: FAIL at least for TC-R1-60-03 (no card padding, the card is not a full row), TC-R1-60-10 and TC-R1-60-19 (no wrap, no dialog sizes), and the CSS test (no rule). Write down each failure with its measured value. A test that passes at once is a guard test.
- [ ] **Step 3: Commit the tests.** `git commit -m "test(red): TC-R1-60-03, -10, -19 (and each other failing ID); test(guard): <the IDs that pass>"`
- [ ] **Step 4: Write the CSS and repair each failure** with the minimum change. A repair of behaviour gets a failing unit test first (in the test file of its component). Do not change a density token.
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/ui test`, `corepack pnpm --filter portal test`; build; the 3 specs — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): styles of the upload cards and the rules window; e2e of the step and the declarations"`

---

### Task 10: e2e of the crop, the documents, accessibility, Bengali, keyboard and logs; their CSS (group C)

**Files:**

- Create: `apps/portal/e2e/profile/drives/legacy-crop.spec.ts`, `legacy-docs.spec.ts`, `legacy-a11y.spec.ts`
- Modify: `packages/ui/src/styles/portal.css`, `packages/ui/test/upload-step-css.test.ts`; portal markup only to repair a failure

CSS of this task: `.rb-portal dialog.rb-crop .rb-crop-stage` (`position: relative`; the size of the canvas), `.rb-crop-guide` (`position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none`; `stroke: var(--line-strong); fill: none; vector-effect: non-scaling-stroke`), `.rb-crop-printbox` (`container-type: inline-size; width: 100%`), `.rb-crop-print-photo` (`width: min(100%, 132.28px); aspect-ratio: 132.28 / 170.08; object-fit: contain`), `.rb-crop-print-sign` (`width: min(100%, 347.72px); aspect-ratio: 347.72 / 90.71; object-fit: contain`), `.rb-crop-print-note` (`display: none`; shown by `@container (width < 347.72px)` for the signature box and `@container (width < 132.28px)` for the photo box), the foot buttons (wrap; ≥ 24 px, ≥ 44 px on a phone), `.rb-doctable-wrap`, `.rb-doctable` (compact cells; `caption` as a group heading), and below 768 px the stacked rows (`thead` visually hidden with the `rb-sr` clip, `tr` as a block, each `td::before` with `content: attr(data-label)`).

- [ ] **Step 1: Write the specs and the CSS test.**
  - `upload-step-css.test.ts`: `it('TC-R1-60-33 (CSS) the print boxes have the real size', ...)`: the rule `.rb-portal .rb-crop-print-photo` has `132.28px` in `width` and `aspect-ratio: 132.28 / 170.08`; `.rb-crop-print-sign` has `347.72px` and `347.72 / 90.71`; the 2 numbers are equal to `(cm / 2.54 * 96).toFixed(2)` for 3.5, 4.5, 9.2, 2.4.
  - `legacy-crop.spec.ts` (`draftD3`, `V1280`):
    - `test('TC-R1-60-29 the rotated output has the exact size and the right pixels', ...)`: choose `quartersPng()`; `Rotate right`; `Use this photo`; wait for the confirm `200`; `upload.fileRows()`: the checked row has `size_bytes` from 10240 to 51200; read the object with `upload.object(key)`; decode it in the page (`createImageBitmap` of the bytes, draw on a canvas): 138 x 177; the mean of the 20 x 20 px area at (10, 10) is blue and at (108, 10) is red (tolerance 40 on each channel, base colours of P23).
    - `test('TC-R1-60-30 Reset gives the start state', ...)`: read `canvas.toDataURL()` at the open; `[`, 2 times `+`, 10 times `ArrowLeft`... (use the buttons and the keys of the test case); click `Reset`: the data URL equals the first; the focused element is `Reset`; `#rb-apply-live` is `''` and the dialog has 0 `[aria-live]`, `[role="status"]`, `[role="alert"]`.
    - `test('TC-R1-60-31 the rotate keys; the R1-15 keys stay', ...)`: `]`, `[`, `0`, the arrow keys, `+`, `-` change the canvas (data URL differs or equals as expected); the keys text; the 3 buttons have a visible text and are ≥ 24 x 24 px at `V1280` and ≥ 44 x 44 px at `V390`.
    - `test('TC-R1-60-32 the oval and the base line', ...)`: photo: `svg.rb-crop-guide[aria-hidden="true"]` with an `ellipse` whose box centre x is the canvas box centre x (1 px) and whose box is inside the canvas box; signature: a `line` whose y is 75 % of the canvas box height (1 px). In each theme: `contrastRatio` of the computed `stroke` against `#ffffff` ≥ 3. The canvas data URL is equal before and after `guide.evaluate((el) => el.remove())`; and the checked JPEG of a second account with the guide removed before `Use this photo` has the same `sha256` as with the guide (same file, same crop).
    - `test('TC-R1-60-33 the live preview at the real print size', ...)`: `size=100` and `size=120`: the photo preview box is 132.28 x 170.08 px, the signature box 347.72 x 90.71 px (0.5 px); the label `Print size preview`; after `ArrowLeft` the data URL of the preview canvas changes (`expect.poll`); the note `Shown smaller than the print size` is not visible at `V1280`.
    - `test('TC-R1-60-34 the name, the caution and a help text for each kind', ...)`: `en` and `bn`; then `V320` with `size=120`: `scrollWidth` 320; the signature preview box is not wider than the dialog body and has the ratio 347.72 : 90.71 (1 %); the note is visible; `cutTexts` of the dialog buttons is `[]`.
  - `legacy-docs.spec.ts` (`upload.docsDrive()`, clock `T_DOCS`, `V1280`):
    - `test('TC-R1-60-37 all documents show; "Not needed" with the reason', ...)`: `docsDraft` with `P1` and `{ service_group: 'N', nco: false, msp: false }`; the row of the test case.
    - `test('TC-R1-60-38 the status changes when an answer changes', ...)`: steps (1) to (3) with `apply.save` (`SVC_E` values of the API world: `{ ...SVC_H(5, 0, 0), service_group: 'E' }`) and `pdfFile(204800)`.
    - `test('TC-R1-60-39 an uploaded document: file name and size', ...)`: `P7`; `pdfFile(204800, 'caste.pdf')`; before and after the reload; as the superuser: no row of `application_file`, `application_draft`, `audit_event` and `audit_change` of the drive database contains `caste.pdf` (`row_to_json(t)::text like '%caste.pdf%'` with a parameter).
    - `test('TC-R1-60-40 "Download" gets the file with a short signed link', ...)`: `page.content()` has no `X-Amz-`, no `files/`, no `FILES_ORIGIN`; `Promise.all([page.waitForEvent('download'), page.waitForResponse(/files\/document\.caste_cert\/link$/), click])`; the bytes of `download.path()` equal the file; the link URL of the answer has `response-content-disposition=attachment` and `X-Amz-Expires=60`; `page.url()` is the same; `context.pages()` has length 1; a second click sends a second link request; the name `Download Caste certificate`. Then the clock after the close of `t_docs_2024` and a new login: `Download` still gives the file (TC-R1-60-56).
    - `test('TC-R1-60-41 the photo and the signature are not in the document table', ...)`: 4 row heads; 0 `Download` in the 2 cards; the 2 previews have a `src` of `FILES_ORIGIN` (the R1-15 read link); 0 `a[href^="<FILES_ORIGIN>"]`.
    - `test('TC-R1-60-42 a failed download shows a clear text', ...)`: (a) to (c).
  - `legacy-a11y.spec.ts`:
    - `test('TC-R1-60-61 axe in the 3 themes', ...)` (timeout 90 s for each state; make 1 test for each state with a title `TC-R1-60-61 (<state>) ...`): the 7 states of the test case; `light`, `dark`, `contrast`; `en`, `bn`; `V1280`, `V390`; `axeViolations` is `[]` (`expect.soft` with a label); `contrastRatio` ≥ 4.5 for the warning text, the caution text, a chip, a status cell and the hint; the heading levels in `main` have no skip.
    - `test('TC-R1-60-62 320 px with 120 % text', ...)`: `findReflowProblems(320)` `[]`; `scrollWidth` 320; at 320 px each `td` of the table is a block with its `data-label` shown, and `cutTexts(page, '.rb-doctable td, .rb-doctable th, .rb-chip, .rb-upload-card li, .rb-choice span')` is `[]`.
    - `test('TC-R1-60-63 the keyboard order of the step', ...)`: the order of the test case with `Replace` after each `Download` (P16); `outline-width` `3px`; `Space` ticks the photo checkbox.
    - `test('TC-R1-60-65 the Bengali page', ...)`: the 3 sizes; `lang="bn"`; the texts are the `bn` values (`t('bn', key)`); the chip numbers have no `[0-9]`; `cutTexts` `[]`; open the window and the crop dialog.
    - `test('TC-R1-60-67 no candidate value, file key or link in the browser log', ...)`: `page.on('console')` and `page.on('pageerror')` from the start; the flows of TC-R1-60-22, -27, -29 and -40 in 1 page; no message contains `ANANYA`, `MONDAL`, `1995`, `caste.pdf`, `files/`, `X-Amz-`, `"ticked"`.
- [ ] **Step 2: Run and see the failure.** Build. Expected: FAIL at least for TC-R1-60-32 (the guide has no size), TC-R1-60-33 (no print size), TC-R1-60-34 and TC-R1-60-62 (horizontal scroll), and the CSS test. Write down each failure.
- [ ] **Step 3: Commit the tests.** `git commit -m "test(red): TC-R1-60-32, -33, -34, -62 (and each other failing ID); test(guard): <the IDs that pass>"`
- [ ] **Step 4: Write the CSS and repair each failure** (the rule of Task 9 Step 4).
- [ ] **Step 5: Run.** The unit tests of `@prb/ui` and `portal`; build; the 3 specs and the 3 specs of Task 9 — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): styles of the crop additions and the document table; e2e of the crop, the documents and accessibility"`

---

### Task 11: Update the existing e2e tests (X10)

**Files:**

- Modify: `apps/portal/e2e/profile/drives/upload-a11y.spec.ts`, `upload-bengali.spec.ts`, `upload-crop.spec.ts`, `upload-errors.spec.ts`, `upload-flow.spec.ts`, `layout-upload.spec.ts`, `layout-save.spec.ts`, `apply-form.spec.ts`, `layout-screens.spec.ts`, `upload-world.ts` (only the helper `uploadStep` if its heading wait fails)

- [ ] **Step 1: Run all e2e specs of the profile project** and list each failing test with its failure text. Build first; `cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium corepack pnpm exec playwright test --project=profile`.
- [ ] **Step 2: Change each failing test of X10.** Keep the name and the test case ID of each test. Change only a selector, a text or a step that the new design changes: the field of a picture is the card (`role="group"` with the card title; the signature title is `Full signature in longhand`); `Replace` is `Replace photo` or `Replace signature`; a document is a table row; the crop help and keys texts; `Step 4 of 5` in `.rb-stepcard-step`; after the save of the last section `.rb-stepcard-saved` has `SAVED` and `#rb-apply-live` is `''`; TC-R1-15-67: 44 x 44 px at 320 px and 390 px; TC-R1-15-68: the second press of `Save and continue` needs the 2 ticks (`tickByApi` before the press). Write each change into the table for the PR body: test, file, old expected result, new expected result, revamp section.
- [ ] **Step 3: Run again.** All specs of the profile project — PASS. A failing test that X10 does not cover: do not change it; report it.
- [ ] **Step 4: Commit.** `git commit -m "test: the R1-15 and R1-59 e2e tests read the new upload step (TC-R1-60-70)"`

---

### Task 12: Full run, screenshots, documents and the roadmap (TC-R1-60-70)

**Files:**

- Create: `apps/portal/e2e/profile/drives/legacy-screens.spec.ts`, `docs/ux/screens/r1-60/README.md` and its PNG files
- Modify: `README.md` (runbook), `ROADMAP.md`

- [ ] **Step 1: Screenshots.** `legacy-screens.spec.ts` in the form of `layout-screens.spec.ts`: a normal test `TC-R1-60-61 (screens) each state of the screenshots opens` that writes a PNG only with `R1_60_SCREENS=1`: the step (`D3` and `D3F` with the ticks) at 1280 px and 390 px in the 3 themes; the step in `bn` at 1280 px; the rules window on each tab; the crop dialog of the photo (rotated) and of the signature; the document table of `t_docs_2024` at 1280 px and 390 px; the read-only view. Look at each picture: no cut text, no overlap. A defect is a finding: a failing assertion first, then the repair. Commit: `docs(ux): screenshots of the upload step with the legacy content (R1-60)`.
- [ ] **Step 2: Documents.** `README.md`, section "Database operations (runbook)": 1 new point: drive migration `0010_draft_declarations` adds a column with a constant default (no table rewrite) and 2 checks (1 scan of `application_draft`); deploy the API before the portal, because the portal needs the 3 new parts of the draft view. If a test of `packages/repo-tests` reads the runbook list, add the name there in a red step first.
- [ ] **Step 3: Static checks.** `corepack pnpm lint && corepack pnpm typecheck && corepack pnpm format:check` — PASS.
- [ ] **Step 4: All unit and integration tests.** `corepack pnpm test` — PASS. Line coverage of `@prb/application`, `@prb/db`, `api`, `@prb/ui` and `portal` is 80 % or more.
- [ ] **Step 5: All e2e tests.** Build `portal` and `ui-gallery`; in `apps/portal`: all projects; in `apps/ui-gallery`: all specs; in `apps/console`: its e2e suite (the CSS of `@prb/ui` changed) — PASS.
- [ ] **Step 6: Checks of TC-R1-60-70, TC-R1-60-57 and TC-R1-60-66.**
  - `git diff main --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file.
  - `git diff main | grep -E '^\+.*\b(test|it|describe)\.(skip|only)\b'` gives no line. `git diff main | grep -E '^\+.*waitForTimeout'` gives no line.
  - `git diff --name-only main -- apps/console .github/workflows/ci.yml drives packages/ui/src/styles/tokens.css packages/ui/src/styles/recipes.css apps/api/src/application/application-files.controller.ts` gives no line. `git diff --name-status main -- packages/db/migrations` shows only `A packages/db/migrations/drive/0010_draft_declarations.sql`.
  - `git diff --name-only --diff-filter=A main | grep -Ei '\.(jpe?g|png|gif)$'` shows only files of `docs/ux/screens/r1-60/` (TC-R1-60-57: the item adds no raster picture to a product folder).
  - `git diff main -- packages/ui/i18n | grep -E '^-[^-]'` gives no line (no key or value of `main` is removed or changed).
  - Each ID is in a test name: `for n in $(seq -w 1 70); do grep -rqE "TC-R1-60-$n\b" apps packages --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' || echo "missing $n"; done` prints only `missing 70` (TC-R1-60-70 is this step).
  - If `main` has a drive migration `0010` now, rename the file to the next number and change the name in the tests of X2 and in Task 2 (L1).
- [ ] **Step 7: Roadmap.** Set the row R1-60 of `ROADMAP.md` to `review` with the plan link `[item plan](docs/superpowers/plans/items/R1-60-upload-step-legacy.md)`; the PR link when the PR exists. Commit: `docs(roadmap): R1-60 in review`.
- [ ] **Step 8: PR body.** It has: the table "Existing tests that change" with the rows of Task 11; "Changes to the test-case file"; the planner decisions P1 to P23; "Open questions for the owner"; "Design conflicts"; the guard tests with their task; the sentence that each Bengali value of the new keys is a draft; the choice for "Needed because" (made from `requiredIf`, revamp §12); the table of Task 1 for the comparison with revamp §9.1; the pictures of Step 1.

---

## Coverage table: test case to task

| TC          | Task          | Test file                                                                                                                                                              |
| ----------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-60-01 | 9             | `legacy-step.spec.ts`                                                                                                                                                  |
| TC-R1-60-02 | 9 (8)         | `legacy-step.spec.ts`; `upload-cards.test.ts`                                                                                                                          |
| TC-R1-60-03 | 9             | `legacy-step.spec.ts`; `packages/ui/test/upload-step-css.test.ts`                                                                                                      |
| TC-R1-60-04 | 8             | `upload-cards.test.ts`                                                                                                                                                 |
| TC-R1-60-05 | 9 (1, 8)      | `legacy-step.spec.ts`; `i18n-r1-60.test.ts`; `upload-cards.test.ts`                                                                                                    |
| TC-R1-60-06 | 9 (8)         | `legacy-step.spec.ts`; `upload-cards.test.ts`                                                                                                                          |
| TC-R1-60-07 | 7             | `upload-rules-window.test.ts`                                                                                                                                          |
| TC-R1-60-08 | 8             | `upload-cards.test.ts`                                                                                                                                                 |
| TC-R1-60-09 | 9 (4, 8)      | `legacy-step.spec.ts`; `FileUpload.test.tsx`; `upload-cards.test.ts`                                                                                                   |
| TC-R1-60-10 | 9             | `legacy-step.spec.ts`                                                                                                                                                  |
| TC-R1-60-11 | 9 (8)         | `legacy-step.spec.ts`; `upload-cards.test.ts`                                                                                                                          |
| TC-R1-60-12 | 7             | `upload-rules-window.test.ts`                                                                                                                                          |
| TC-R1-60-13 | 8             | `upload-cards.test.ts`                                                                                                                                                 |
| TC-R1-60-14 | 9 (8)         | `legacy-step.spec.ts`; `upload-cards.test.ts`                                                                                                                          |
| TC-R1-60-15 | 9 (7)         | `legacy-rules.spec.ts`; `upload-rules-window.test.ts`                                                                                                                  |
| TC-R1-60-16 | 7             | `upload-rules-window.test.ts`                                                                                                                                          |
| TC-R1-60-17 | 9             | `legacy-rules.spec.ts`                                                                                                                                                 |
| TC-R1-60-18 | 9             | `legacy-rules.spec.ts`                                                                                                                                                 |
| TC-R1-60-19 | 9             | `legacy-rules.spec.ts`                                                                                                                                                 |
| TC-R1-60-20 | 7             | `upload-rules-window.test.ts`                                                                                                                                          |
| TC-R1-60-21 | 9 (7, 8)      | `legacy-rules.spec.ts`; `upload-declaration.test.ts`; `upload-cards.test.ts`                                                                                           |
| TC-R1-60-22 | 9 (7)         | `legacy-declare.spec.ts`; `upload-declaration.test.ts`; `upload-api.test.ts`                                                                                           |
| TC-R1-60-23 | 9 (7)         | `legacy-declare.spec.ts`; `upload-declaration.test.ts`                                                                                                                 |
| TC-R1-60-24 | 9 (7)         | `legacy-declare.spec.ts`; `upload-declaration.test.ts`                                                                                                                 |
| TC-R1-60-25 | 9 (7)         | `legacy-declare.spec.ts`; `upload-declaration.test.ts`                                                                                                                 |
| TC-R1-60-26 | 9 (7)         | `legacy-declare.spec.ts`; `upload-declaration.test.ts`                                                                                                                 |
| TC-R1-60-27 | 9 (8)         | `legacy-declare.spec.ts`; `upload-cards.test.ts`                                                                                                                       |
| TC-R1-60-28 | 5             | `upload-crop-math.test.ts`                                                                                                                                             |
| TC-R1-60-29 | 10            | `legacy-crop.spec.ts`                                                                                                                                                  |
| TC-R1-60-30 | 10            | `legacy-crop.spec.ts`                                                                                                                                                  |
| TC-R1-60-31 | 5, 10         | `upload-crop-rotate.test.ts`; `legacy-crop.spec.ts`                                                                                                                    |
| TC-R1-60-32 | 10 (5)        | `legacy-crop.spec.ts`; `upload-crop-rotate.test.ts`                                                                                                                    |
| TC-R1-60-33 | 10 (5)        | `legacy-crop.spec.ts`; `upload-step-css.test.ts`; `upload-crop-rotate.test.ts`                                                                                         |
| TC-R1-60-34 | 10 (1, 5)     | `legacy-crop.spec.ts`; `upload-crop-rotate.test.ts`; `i18n-r1-60.test.ts`                                                                                              |
| TC-R1-60-35 | 6             | `upload-needed-because.test.ts`                                                                                                                                        |
| TC-R1-60-36 | 6             | `upload-needed-because.test.ts`                                                                                                                                        |
| TC-R1-60-37 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-38 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-39 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-40 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-41 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-42 | 10 (6)        | `legacy-docs.spec.ts`; `upload-document-table.test.ts`                                                                                                                 |
| TC-R1-60-43 | 3             | `declaration-save.test.ts`; `declarations.unit.test.ts`                                                                                                                |
| TC-R1-60-44 | 3             | `declaration-save.test.ts`; `declarations.unit.test.ts`                                                                                                                |
| TC-R1-60-45 | 2             | `draft-declarations-migration.test.ts`; `draft-view-r1-60.test.ts` for (d)                                                                                             |
| TC-R1-60-46 | 3             | `declaration-checks.test.ts`                                                                                                                                           |
| TC-R1-60-47 | 3             | `declaration-checks.test.ts`                                                                                                                                           |
| TC-R1-60-48 | 3             | `declaration-save.test.ts`; `declarations.unit.test.ts`                                                                                                                |
| TC-R1-60-49 | 3             | `declaration-concurrency.test.ts`                                                                                                                                      |
| TC-R1-60-50 | 3             | `declaration-concurrency.test.ts`                                                                                                                                      |
| TC-R1-60-51 | 2             | `draft-view-r1-60.test.ts`; `view.unit.test.ts`, `uploads.unit.test.ts`, `declarations.unit.test.ts`                                                                   |
| TC-R1-60-52 | 3             | `declaration-access.test.ts`                                                                                                                                           |
| TC-R1-60-53 | 3             | `declaration-save.test.ts`; the `afterEach` of `declaration-world.ts`                                                                                                  |
| TC-R1-60-54 | 2 (1, 7)      | `declarations.unit.test.ts`; `i18n-r1-60.test.ts`; `upload-declaration.test.ts`                                                                                        |
| TC-R1-60-55 | 3             | `declaration-save.test.ts`; `declarations.unit.test.ts`                                                                                                                |
| TC-R1-60-56 | 9 (8, 10)     | `legacy-declare.spec.ts`; `upload-cards.test.ts`; the download part in `legacy-docs.spec.ts`                                                                           |
| TC-R1-60-57 | 4, 12         | `Samples.test.tsx`; the command of Task 12                                                                                                                             |
| TC-R1-60-58 | 4             | `Samples.test.tsx`                                                                                                                                                     |
| TC-R1-60-59 | 4             | `Samples.test.tsx`                                                                                                                                                     |
| TC-R1-60-60 | 4             | `apps/ui-gallery/e2e/samples.spec.ts`                                                                                                                                  |
| TC-R1-60-61 | 10 (12)       | `legacy-a11y.spec.ts`; `legacy-screens.spec.ts`                                                                                                                        |
| TC-R1-60-62 | 10            | `legacy-a11y.spec.ts`                                                                                                                                                  |
| TC-R1-60-63 | 10            | `legacy-a11y.spec.ts`                                                                                                                                                  |
| TC-R1-60-64 | 9             | `legacy-declare.spec.ts`                                                                                                                                               |
| TC-R1-60-65 | 10            | `legacy-a11y.spec.ts`                                                                                                                                                  |
| TC-R1-60-66 | 1             | `packages/ui/test/i18n-r1-60.test.ts`                                                                                                                                  |
| TC-R1-60-67 | 10 (8)        | `legacy-a11y.spec.ts`; `apply-static.test.ts`                                                                                                                          |
| TC-R1-60-68 | 4, 5, 6, 7, 8 | `Samples.test.tsx`, `upload-crop-rotate.test.ts`, `upload-document-table.test.ts`, `upload-rules-window.test.ts`, `upload-declaration.test.ts`, `upload-cards.test.ts` |
| TC-R1-60-69 | 7             | `upload-declaration.test.ts`                                                                                                                                           |
| TC-R1-60-70 | 11, 12        | the full run; no test file                                                                                                                                             |

All 70 test cases have a task. The first task of a row owns the test case; a task in brackets has a unit test of a part. TC-R1-60-70 is a run, not a test with a name.

## Open questions for the owner (the PR body lists them)

| No.  | Question                                                                 | Options                                                                                                                 | The plan uses          |
| ---- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| OQ1  | A replaced photo or signature and its declaration (Q2).                  | (a) The tick stays. (b) The confirm of a new file removes the tick in the same transaction, with an audit row.          | (a), lead decision L5. |
| OQ2  | 8 or 9 photo rules (Q1).                                                 | (a) 9 items: "red eye" and "shadows" are 2 items. (b) 8 items as the lines of §9.1 P.                                   | (a).                   |
| OQ3  | A drive with a signature of another shape, for example 350 x 63 px (Q3). | (a) The chip and the preview keep 9.2 cm x 2.4 cm; the preview has white bands. (b) The cm values come from the pixels. | (a), P13.              |
| OQ4  | The print-size preview on a narrow screen (Q4).                          | (a) Smaller, with the note "Shown smaller than the print size". (b) Real size with a scroll inside the dialog.          | (a), L8.               |
| OQ5  | A document whose condition is not known yet (Q5).                        | (a) "Not needed". (b) A third status "Depends on your answers".                                                         | (a).                   |
| OQ6  | Units in the Bengali chips (Q6).                                         | (a) `KB` in Latin (the existing key `upload.specSize`), `সেমি` for cm, Bengali digits. (b) Bengali units for both.      | (a).                   |
| OQ7  | A stored declaration of an old text version (Q7).                        | (a) The view keeps it; the portal shows it not ticked; R1-16 refuses the submit. (b) The API removes it.                | (a).                   |
| OQ8  | A rotate in the crop window.                                             | (a) It gives the initial crop of the turned picture. (b) It keeps the zoom and the centre.                              | (a), P11.              |
| OQ9  | An uploaded document row.                                                | (a) `Download` and `Replace`. (b) Only `Download`; a new file needs another control.                                    | (a), P16.              |
| OQ10 | The titles of a card.                                                    | (a) Both languages on each card (the legacy label). (b) Only the page language.                                         | (a), P9.               |

## Design conflicts

The plan changes no decision of the revamp design. These points are places where 2 source texts do not agree, or where the plan cannot do what a text says. The lead agent takes them to the project owner.

1. **Revamp §8.5 "A live preview at the real print size (... 9.2 × 2.4 cm at 96 CSS px per inch)" and §2 anti-goal 2 "A phone user gets ... a horizontal scroll".**
   - Problem: 9.2 cm is 347.72 CSS px. A 320 px screen has 288 px for the content. The real size and "no horizontal scroll" cannot both be true there.
   - Proposal: below the print width the preview is smaller with the same shape, and the note "Shown smaller than the print size" shows (L8, P13, OQ4).
2. **Revamp §8.2 chip "9.2 cm × 2.4 cm" and the drive limits of R1-15.**
   - Problem: the pixel size of the signature is a value of the drive file (`uploads.signature`). The R1-15 test drive `t_sign_old_2024` has 350 x 63 px; 350 : 63 is not 9.2 : 2.4. The design gives the print size as a fixed text.
   - Proposal: the print size stays fixed for each kind; the preview shows the picture inside the fixed box with white bands (P13, OQ3). R1-17 prints at the fixed size.
3. **Revamp §8.1 "the 9 legacy rules (section 9.1 item P)" and §9.1 P.**
   - Problem: §9.1 P has 2 lead-ins and 8 rule lines.
   - Proposal: 9 items; the line "Without any 'red eye' and without any shadows in the picture" becomes 2 items (the test-case file, OQ2). No meaning changes.
4. **Revamp §8.5 "The crop help text is different for the photo and the signature (no "face or signature")" and the lead rule "do not change an existing key".**
   - Problem: the text with "face or signature" is the value of the existing key `upload.crop.help`.
   - Proposal: 2 new keys carry the new texts; the old key stays in the files and no screen uses it (P10). The screen meets the design. A later clean-up item can remove unused keys with the owner's word.
5. **Revamp §8.6 "An uploaded document shows its file name, its size, and a "Download" link" and R1-15 (a file of a document that is no longer needed has no read link: `404 file_not_found`).**
   - Problem: a document that was uploaded and is not needed now cannot be downloaded without a change of the R1-15 read rule.
   - Proposal: such a row shows "Not needed" with the reason and no action (TC-R1-60-38). The R1-15 contract does not change (revamp §13 call 1).
