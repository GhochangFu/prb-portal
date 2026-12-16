# R1-17 Templates, Application PDF and Confirmation Messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The worker makes 1 application PDF for each submitted application, from a template of a
library, and stores it in the object storage. The candidate downloads the PDF through a signed link
after a login and ownership check. When the application is complete (`state = 'submitted'` and
`payment_state in ('not_required', 'paid')`), the candidate gets 1 confirmation SMS and 1
confirmation e-mail. This item has no template editor (R1-30), no admit card, no payment step
(R1-18), no edit (R1-22) and no change to the submit service of R1-16.

**Architecture:** The item has 8 parts.

- **Drive migration `0015_application_document.sql`** (the only migration): the tables
  `application_document` and `application_message`, and their Kysely types in
  `packages/db/src/schema.ts`. No central migration: central `0016` is not used.
- **`@prb/drives`.** Optional top-level key `templates` of the drive file
  (`{ "applicationPdf"?: "<library code>" }`). The canonical text comes from the keys of the file
  as written, so a file with no `templates` keeps its text and its hash.
- **`@prb/notify`.** 4 new templates (`application_complete_sms_en`, `application_complete_sms_bn`,
  `application_complete_email_en`, `application_complete_email_bn`) and the optional `jobId` of
  `EnqueueInput`.
- **`@prb/documents` (new package, `packages/documents`, L2).** Entry `.`: the template check and
  the template renderer, the library, the document model of an application, the HTML maker, the
  interface `PdfRenderer`, the Chromium renderer and the settings. Entry `./jobs`: the job
  functions `runApplicationPdf`, `runConfirmation` and `runDocumentsSweep`. Entry
  `./test-support`: the fake renderer and the seed of a submitted application.
- **`@prb/files` and `@prb/ui`.** `presignGet` gets the optional `fileName`;
  `readApplicationImages` in `jobs/rows.ts` (the only file with SQL for `application_file` in a
  job). `@prb/ui` gets the entry `./text` (the texts and the date formats, no React) and the new
  i18n keys.
- **`apps/worker`.** The queues `documents` and `documents-sweep`, the processor
  `documents.processor.ts`, the wiring file `documents.ts`, Chromium in the image.
- **`apps/api`, candidate group.** `ApplicationPdfModule`: 1 route
  `GET /candidate/v1/drives/:driveCode/application/pdf` behind `LoginGuard`.
- **`apps/portal`.** The component `ApplicationPdfLink` on the page of a submitted application.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, NestJS, Kysely, PostgreSQL 16,
Redis 7, BullMQ, Next.js (App Router), React, Zod, Vitest with V8 coverage, supertest,
Testcontainers (PostgreSQL, Redis, SeaweedFS), Playwright with `@axe-core/playwright`. New outside
dependencies: `playwright-core` `1.65.1` (in `pnpm-lock.yaml` now; a dependency of
`@prb/documents`) and `pdfjs-dist` (a `devDependency` of `portal` only, for the PDF checks of the
e2e group; pin a version that is older than 7 days, because `minimumReleaseAge` is `10080`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §12.2, §12.3, §18 (also §6.2
"Change of 2026-12-15: zero-fee drives", §12.1, §14, §16, §17.1). Test cases:
`docs/superpowers/plans/items/R1-17-templates-pdf-messages.test-cases.md` (64 cases, TC-R1-17-01
to TC-R1-17-63 and TC-R1-17-90). The row of a test case is the source of each test: its Given,
When and Then. The section "Test-case edits" at the end of this plan wins over the row where they
differ.

**Branch:** `item/R1-17-templates-pdf-messages` from `main` (`docs/process/delivery.md` §2 step 3),
unless the lead agent gives another branch.

**Before each command:** `export PATH=/opt/node24/bin:$PATH`. Docker must work: the integration
tests start PostgreSQL, Redis and SeaweedFS with Testcontainers.

---

## Lead decisions

These are decisions of the lead agent for R1-17 (`planner-brief.md`, 2026-12-15). The lead text is
the source. They are not owner decisions.

| No. | Decision (short form)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | PDF engine: headless Chromium through `playwright-core` `1.65.1`. Setting `PDF_CHROMIUM_PATH`. 1 browser for the worker process; a new context for each render with `javaScriptEnabled: false` and `offline: true`; a route that aborts each request that is not a `data:` URL; `page.setContent(html)`; `page.pdf({ format: 'A4', printBackground: true })`.                                                                                                                                                                                                                                                                                                                                                                                                     |
| L2  | New package `@prb/documents`. The worker app only wires the jobs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| L3  | Template format: `{{path.to.value}}` (always HTML-escaped), `{{#each list}} ... {{/each}}`, `{{image photo}}`. The validator refuses script, outside links and unknown placeholders. The message templates stay in `packages/notify` with 4 new codes. SMS variable: `applicationNo` only. E-mail variables: `applicationNo` and the drive name.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| L4  | Optional drive-file key `templates: { "applicationPdf"?: "<library code>" }`. Absent: `application_pdf_standard`. An unknown code is a check error.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| L5  | Drive migration `0015_application_document.sql`: `application_document` and `application_message`. Grants `select`, `insert` to `prb_app`. Item gate R2 (repair 2): the same file adds the table `document_todo` (`application_id`, `kind` `application_pdf` or `confirmation`, `created_at`; only `select` for `prb_app`). The trigger `document_todo` on `application` (security definer, enabled always, as the precedent of the 0003 summary triggers) adds a row when an application is submitted (`application_pdf`) or complete (`confirmation`); the triggers `document_todo` on `application_document` and `application_message` delete it in the transaction of the insert of the job. The sweep reads `document_todo`, not each submitted application. |
| L6  | Queue `documents` (jobs `application-pdf`, `confirmation`, data `{ driveCode, applicationId }`); queue `documents-sweep` (job `documents-sweep`, each 60 s). The sweep is the only trigger. Print copy `made`: the print copy; `failed`: the checked original; `none`: wait. (Repair 1: only print copies; `failed`/`skipped` give `print_copy_missing`, see DC5.)                                                                                                                                                                                                                                                                                                                                                                                                |
| L7  | `GET /candidate/v1/drives/:driveCode/application/pdf`: `302` to a signed GET link with attachment; `404 application_not_found`; `404 pdf_not_ready`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| L8  | Portal: a new component file after `SubmittedPanel`. `SubmittedScreen.tsx` changes by 1 import and 1 line.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| L9  | Log fields: `event`, `driveCode`, `applicationId`, `jobId`, `templateCode`, `templateVersion`, `language`, `errorCode`, `errorName`. Never a candidate value, a file key, a signed link, a message text or a PDF byte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| L10 | TDD for each task. Line coverage of each changed package 80 % or more.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Why the sweep is the only trigger.** The test designer proposed that the submit adds the jobs
after its commit, and that the sweep covers a lost job. That proposal gives the PDF some seconds
earlier. The lead decision stays: R1-69 changes `application-submit.service.ts` in parallel, and 2
items must not change that file at the same time. The largest delay is about 60 s plus the time of
the job. A later item can add the job at the submit with `documentJobOptions` (Task 7): the job ID
comes from the data, so the queue keeps 1 job.

## Owner constraints (2026-12-15)

- Zero fee: an application is complete when `state = 'submitted'` and `payment_state in
('not_required', 'paid')`. R1-17 only reads these values. R1-69 writes `not_required`. Until
  R1-69 is merged, the submit writes `pending`, so no confirmation goes out on `main`; the tests
  set `payment_state` with a test helper.
- Do not change `.github/workflows/ci.yml`, an existing migration or an existing i18n key.
- Migration numbers: drive `0015` only (drive `0012` is the number of R1-69, drive `0014` of R1-23; owner decision of 2026-12-16: renumbered from `0013`).
- Never log a candidate value, a file key, a signed link or a file content.
- Keep the changes of `SubmittedScreen.tsx` to 1 import and 1 line. Do not change
  `application-submit.service.ts`. Do not change a ROADMAP row.

## Where the tests with a real Chromium run (CI fact)

`.github/workflows/ci.yml` lines 168 to 175 are the step `e2e (Playwright)` of the test group
`e2e`. It runs these 5 commands:

```
pnpm --filter portal exec playwright install --with-deps chromium
pnpm --filter @prb/rules test:browser
pnpm --filter @prb/drives test:browser
pnpm turbo run build --filter=portal --filter=console --filter=ui-gallery
pnpm --filter portal --filter console --filter ui-gallery test:e2e
```

Only this group has a browser. The group `apps` runs `pnpm test:ci` for `@prb/documents`,
`worker`, `api` and `portal` (unit) with no browser. Thus:

- Each test that prints a real PDF is a Playwright spec of `apps/portal/e2e/`, which
  `pnpm --filter portal test:e2e` runs (line 175):
  - `apps/portal/e2e/pdf/render.spec.ts` in the Playwright project `chromium` (it needs no service):
    the PDF content checks and TC-R1-17-90;
  - `apps/portal/e2e/profile/drives/pdf-link.spec.ts` in the project `profile`: the download link.
- `portal` gets the `devDependencies` `@prb/documents` and `pdfjs-dist`. `turbo run build
--filter=portal` builds the workspace dependencies of `portal` first (as it builds `api` and
  `otp` now), so the specs import the built `@prb/documents`.
- `playwright-core` `1.65.1` of `@prb/documents` finds the Chromium that
  `playwright install chromium` of `@playwright/test` `1.65.1` installed (same version, same
  browser folder). The specs also read `PLAYWRIGHT_CHROMIUM_PATH`, as `playwright.config.ts` does.
- Each other test uses the fake renderer `createFakeRenderer()` of `@prb/documents/test-support`.
- No test is skipped and no test checks if a browser exists.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | `application_message` gets the column `state` (`'queued'` or `'skipped'`), and `job_id` is null only for `skipped`. Reason: L6 adds a confirmation job while an application has fewer than 2 rows. A candidate with no e-mail then gets a job each minute without end. The row `email`, `skipped` stops the sweep.                                                                                                                                 |
| P2  | `@prb/ui` gets the export `./text` (`dist/src/text/index.js`: `t`, `formatDate`, `formatDateTime`, `toBengaliDigits`; the folder has no React import). `@prb/documents` depends on `@prb/ui`, imports only `@prb/ui/text`, and reads the font files of `packages/ui/assets/fonts` through `createRequire(import.meta.url).resolve('@prb/ui/package.json')`. Thus the PDF has the same texts, date formats and font files as the portal (1 source). |
| P3  | The codes of the library that a drive file can name are in `@prb/drives` (`APPLICATION_PDF_TEMPLATE_CODES` in `limits.ts`), because `@prb/drives` cannot import `@prb/documents`. A unit test of `@prb/documents` compares the list with the library.                                                                                                                                                                                              |
| P4  | A block can hold 1 block of a list field of its item (`{{#each sections}} ... {{#each rows}} ... {{/each}} ... {{/each}}`), because the form of a drive has sections with rows. A deeper block and a block of the same list give `nested_block_not_allowed`. Inside a block, a name is a field of the item only (`{{title}}` or `{{this.title}}`).                                                                                                 |
| P5  | `renderTemplate` gives `missing_value` only for a required field that the template uses. A data key that is not in the field list gives `unknown_field`.                                                                                                                                                                                                                                                                                           |
| P6  | 1 PDF job for each application at a time: the job takes the PostgreSQL advisory lock `pg_advisory_lock(hashtextextended('application_pdf:<applicationId>', 0))` on 1 connection for the make step. A second run waits, then finds the row and returns `exists`. Thus 2 runs at the same time put 1 object.                                                                                                                                         |
| P7  | No row for a failed PDF (L5 has no state column). A failed job is a failed BullMQ job with a clean code and a log line. The sweep retries a failed job, and replaces a completed job of an application that still has no row. Item gate run 3 (G1): a job that failed with a permanent code (`failedReason`) stays failed; the sweep does not run it again. A failed job is never removed (`removeOnFail: false`).                                 |
| P8  | The print state `skipped` (a state of R1-15) is treated as `failed` (repair 1: both give `print_copy_missing`).                                                                                                                                                                                                                                                                                                                                    |
| P9  | The image checksums are a part of the digest: `source_digest` = SHA-256 hex of `canonicalJson({ model, images: { photo, signature }, template: { code, version }, language })`, where `photo` and `signature` are the stored SHA-256 texts of the 2 files that the PDF uses.                                                                                                                                                                       |
| P10 | The download link has the file name `<applicationNo>.pdf`: `presignGet(key, { attachment: true, fileName })` gives `attachment; filename="WC24000001.pdf"`. Without a name the browser stores the file with the 26 characters of the key and no extension.                                                                                                                                                                                         |
| P11 | Each download (the 302) writes 1 audit event `application.pdf_downloaded` with no data change, and 1 log line (owner decision of 2026-12-16: DC4 (b)).                                                                                                                                                                                                                                                                                             |
| P12 | The route answers `404 drive_not_found` for a drive that is not known or not ready (`ApplicationDraftService.driveDb`, as each route of the application). `404 application_not_found` is for a known drive with no submitted application of the account.                                                                                                                                                                                           |
| P13 | The component `ApplicationPdfLink` is a client component. The link has the `href` of the API route (it works with no script). With script, a click sends `fetch(href, { redirect: 'manual' })` first: an opaque redirect starts the download; `404` shows the text "not ready"; `401` reloads the page (the server page then goes to the log-in page); each other answer shows the text "cannot get the form now".                                 |
| P14 | The settings are `PDF_CHROMIUM_PATH` (optional, an absolute path) and `PDF_RENDER_TIMEOUT_MS` (default `30000`, `1000` to `120000`). The worker runs 2 jobs of the queue `documents` at a time (a constant, as `file-print`).                                                                                                                                                                                                                      |
| P15 | The value texts of the PDF use the rules of `apps/portal/components/apply/display.ts` (`displayValue`) and of `declarationText.ts`. `@prb/documents` has its own copy of these 2 small functions (`model.ts`), because a package cannot import a file of the portal. A unit test uses the same cases.                                                                                                                                              |
| P16 | The SQL of the jobs for `application`, `application_document` and `application_message` is in 1 file, `packages/documents/src/jobs/rows.ts` (fixed `sql` templates, each value a parameter). The account contact comes from `findAccountById` of `@prb/accounts`; the job uses only `mobile` and `email`.                                                                                                                                          |

## Open points for the lead

1. **React in the worker image (P2).** `@prb/ui` has the peer dependencies `react` and `react-dom`.
   pnpm installs them in the worker image. No worker code imports them. If the lead does not want
   them: copy the 2 JSON files and the 4 font files into `packages/documents/assets/` with a build
   script (as `packages/ui/scripts/copy-assets.mjs`), and copy `format.ts`.
2. **Chromium sandbox.** Playwright starts Chromium with no sandbox by default
   (`chromiumSandbox: false`). The worker runs as the user `node` in a container. The plan keeps
   the default and gives these guards: JavaScript off, offline, each request that is not `data:`
   aborted, HTML only from a checked template with escaped values. The security reviewer must
   look at this.
3. **Playwright API.** The Context7 tools were not available to the planner. The Playwright calls
   of Task 6 come from L1 and were not checked against the current documentation. The engineer
   checks them in Task 6 step 1.
4. **Sweep cost.** Closed at item gate R2 (repair 2): the sweep reads the table `document_todo`
   (L5), not each submitted application. A trigger on `application` adds a row when an application
   is submitted or complete (the precedent of the 0003 summary trigger), and a trigger deletes it
   in the transaction of the insert of the PDF row or of the second confirmation row. So the cost
   of a run follows the backlog. A keyset cursor per drive and per kind lets the sweep move past
   applications whose jobs keep failing (gate finding F1); each kind reads its page and adds its
   jobs before the next kind reads (item gate run 3, G3).
5. **Tests of other items that change.** `packages/notify/test/templates.unit.test.ts` (the counts
   `5` become `7`) and `packages/repo-tests/src/application-submit-source.test.ts` (TC-R1-16-08:
   the list of the files with `application_no` gets `packages/documents/src/jobs/rows.ts`, a read).
   Item gate run 3 (G2): the R1-23 tests `apps/api/test/application-item.unit.test.ts` (R1-23 P6),
   `apps/api/test/applications.test.ts` (TC-R1-23-11, R1-23 L1) and
   `apps/api/test/applications-world.ts` expect the PDF route
   `/candidate/v1/drives/<code>/application/pdf` as the `href` of the action `download` (was `CONF`,
   the confirmation page); the R1-23 portal fixtures of `apps/portal/test/applications-screen.test.ts`
   have the same `href`. This overrides `CONF` in TC-R1-23-11 of the R1-23 test-case file.

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`:

- TypeScript. NestJS for the backend, Next.js (React) for the frontend.
- PostgreSQL. A separate database for each drive.
- A module never reads the tables of another module.
- No dynamic SQL from user input. All queries use parameters.
- Each endpoint checks the login and the permission on the server.
- No secret in code, configuration files, tables, logs or test fixtures.
- Every data change writes to the audit log. It is a hard requirement.
- Error responses show no technical detail.
- Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- Test data is synthetic. No connection to a legacy database.
- Repository text follows the repository style.

For this item also:

- The name of each test starts with its test case ID.
- Each task has a `test(red)` commit with the failing tests before its code commit.
- No `skip` and no `only` in a test.
- e2e rules: web-first waits (`expect(locator)...`); each test with axe has
  `test.setTimeout(120_000)`; after a page load a click can come before hydration, so click again
  until the target opens (`expect(async () => { ... }).toPass()`, as `openRules` of
  `apps/portal/e2e/profile/drives/legacy-world.ts`).

## Review Focus

Build plan Review Focus line 4 names this item:

> 4. **Names in Bengali, and names in English with different spellings or spaces.** Expected:
>    - the duplicate check finds "Sk. Rahaman" and "Shaikh Rahman" with the same date of birth and
>      father's name;
>    - forms and PDFs show Bengali text correctly.
>
> Owners: R1-08 (test `matches common spelling variants`), R1-17 (`renders Bengali name in PDF`).

Task 6 owns the test `TC-R1-17-90 renders Bengali name in PDF`.

## Fixed values of the tests

| Name          | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Drive tables  | `application_document` (`id`, `application_id`, `kind`, `source_digest`, `template_code`, `template_version`, `language`, `object_key`, `size_bytes`, `sha256`, `made_at`). `application_message` (`id`, `application_id`, `kind`, `channel`, `state`, `job_id`, `template_code`, `queued_at`). `document_todo` (`application_id`, `kind`, `created_at`; the todo list of the sweep, written only by the triggers `document_todo`).                                                                                                                                                                                                                    |
| Jobs          | Queue `documents`: job `application-pdf` with the job ID `pdf-<driveCode>-<applicationId>`; job `confirmation` with the job ID `confirmation-<driveCode>-<applicationId>`. Data exactly `{ driveCode, applicationId }` (`applicationId`: a text of 1 to 19 digits). 5 attempts, exponential backoff from `5000` ms, `removeOnComplete` `{ count: 1000 }`, `removeOnFail` `false` (item gate run 3, G1). Queue `documents-sweep`: job `documents-sweep` each `60000` ms, 1 attempt.                                                                                                                                                                     |
| Job results   | PDF: `{ status: 'made' \| 'exists' \| 'not_found' \| 'not_submitted' }`. Confirmation: `{ status: 'queued' \| 'exists' \| 'not_complete' \| 'not_found' }`. Sweep: `{ pdfQueued, confirmationQueued }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Error codes   | `bad_job_data`, `drive_not_ready`, `config_unreadable`, `snapshot_unreadable`, `template_not_found`, `print_copy_missing`, `print_copy_not_ready`, `file_missing`, `checksum_mismatch`, `storage_unavailable`, `render_timeout`, `render_failed`, `renderer_unavailable`, `notify_disabled`, `account_not_found`, `template_invalid`, `view_not_submitted`, `internal_error`. Permanent (1 attempt; the sweep leaves the failed job): `bad_job_data`, `snapshot_unreadable`, `template_not_found`, `print_copy_missing`, `checksum_mismatch`, `account_not_found`, `template_invalid` (a `TemplateError`), `view_not_submitted` (item gate run 3, G1). |
| Audit         | Actor ID `documents`, role `system`, `ip` null, `request_id` the job ID. Actions `application.pdf_made` (object type `application_document`) and `application.confirmation_queued` (object type `application_message`, object ID the application ID).                                                                                                                                                                                                                                                                                                                                                                                                  |
| Download      | `DL` = `GET /candidate/v1/drives/<driveCode>/application/pdf` with the session cookie. Answer `302`, `Location: <signed link>`, `Cache-Control: no-store`, no body. Errors: `401`, `404 drive_not_found`, `404 application_not_found`, `404 pdf_not_ready`, `503 storage_unavailable` (`Retry-After: 30`), `503 drive_unavailable`.                                                                                                                                                                                                                                                                                                                    |
| SMS templates | `application_complete_sms_en`: DLT ID `1007000000000000016`, header `WBPRBT`, text `Your application {#var#} is complete. Download the application form from the WBPRB portal. - WBPRB`. `application_complete_sms_bn`: DLT ID `1007000000000000017`, header `WBPRBT`, text `আপনার আবেদন {#var#} সম্পূর্ণ হয়েছে। WBPRB পোর্টাল থেকে আবেদনপত্র ডাউনলোড করুন। - WBPRB`. Variables exactly `applicationNo`.                                                                                                                                                                                                                                                     |
| E-mail        | `application_complete_email_en`: subject `WBPRB: application {{applicationNo}} is complete`, text `Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.` `application_complete_email_bn`: subject `WBPRB: আবেদন {{applicationNo}} সম্পূর্ণ হয়েছে`, text `{{driveName}}-এর জন্য আপনার আবেদন {{applicationNo}} সম্পূর্ণ হয়েছে। আবেদনপত্র ডাউনলোড করতে WBPRB পোর্টালে লগ ইন করুন।` Variables exactly `applicationNo`, `driveName`.                                                                                                                                                        |
| Purpose       | `application_confirmation`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Log events    | `application_pdf_made`, `application_pdf_exists`, `application_pdf_skipped`, `application_pdf_waiting`, `application_pdf_retry`, `application_pdf_failed`, `confirmation_queued`, `confirmation_exists`, `confirmation_skipped`, `confirmation_retry`, `confirmation_failed`, `documents_sweep_run`, `documents_sweep_drive_failed`, `documents_sweep_add_failed`, `documents_job_failed`, `documents_worker_disabled`, `application_pdf_link_issued`, `application_pdf_storage_unavailable`.                                                                                                                                                          |
| Portal texts  | `pdf.download`: `Download the application form (PDF)` / `আবেদনপত্র ডাউনলোড করুন (পিডিএফ)`. `pdf.note`: `The portal makes the form in about a minute after you submit.` / `জমা দেওয়ার প্রায় এক মিনিটের মধ্যে পোর্টাল আবেদনপত্রটি তৈরি করে।` `pdf.notReady`: `The form is not ready yet. Try again in a minute.` / `আবেদনপত্রটি এখনও তৈরি হয়নি। এক মিনিট পরে আবার চেষ্টা করুন।` `pdf.unavailable`: `We cannot get the form now. Try again later.` / `এখন আবেদনপত্রটি পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।`                                                                                                                                                          |
| PDF labels    | New keys `pdf.form.title` (`Application form` / `আবেদনপত্র`), `pdf.form.advertisementNo` (`Advertisement number` / `বিজ্ঞাপন নম্বর`), `pdf.form.submittedOn` (`Submitted on` / `জমা দেওয়ার সময়`), `pdf.form.photo` (`Photograph` / `ছবি`), `pdf.form.signature` (`Signature` / `স্বাক্ষর`). Existing keys that the label set reads: `submitted.number`, `profile.field.name`, `profile.field.fatherName`, `profile.field.motherName`, `preview.declaration.title`, `preview.place`, `apply.yes`, `apply.no`, `profile.notGiven`.                                                                                                                            |
| Test world    | The drive `drive_a` of `startAuditWorld()` (`@prb/test-world`), a Redis of `startOwnRedis()`, a store of `startObjectStore()` (`@prb/testing`). `T1` = `2024-03-10T06:30:00.000Z`. `A1`: name `ANANYA MONDAL`, father `SUBHAS MONDAL`, born `1995-06-15`, mobile `9876610001`, e-mail `ananya@example.test`, number `WC24000001`, place `Kolkata`, language `en`. `A10`: name `রাহুল মণ্ডল`, father `সুভাষ মণ্ডল`, mobile `9876610010`, e-mail `rahul10@example.test`, number `WC24000002`, place `কলকাতা`, language `bn`. `A11`: name `SUMAN ROY`, mobile `9876610011`, e-mail `''`.                                                                      |

## File structure

```
packages/db/migrations/drive/0015_application_document.sql      new
packages/db/src/schema.ts                                       2 table types, 2 keys of DriveDatabase
packages/db/test/application-document-migration.test.ts         new
packages/drives/src/limits.ts  facts.ts  types.ts  index.ts     the key `templates`
packages/drives/test/templates-loader.unit.test.ts              new
packages/notify/src/templates.ts  notifier.ts  errors.ts        4 templates, jobId
packages/notify/test/confirmation-templates.unit.test.ts        new
packages/ui/package.json                                        the export ./text
packages/ui/i18n/en.json  bn.json                               new keys only
packages/files/src/store.ts  jobs/rows.ts                       fileName, readApplicationImages
packages/documents/                                             new package
  package.json  tsconfig.json  tsconfig.build.json  turbo.json  vitest.config.ts  README.md
  src/index.ts
  src/template/fields.ts  check.ts  render.ts  types.ts
  src/library/application-pdf-standard.ts  index.ts
  src/labels.ts  model.ts  fonts.ts  html.ts  keys.ts  config.ts
  src/renderer.ts  chromium-renderer.ts
  src/jobs/index.ts  errors.ts  queue.ts  rows.ts  pdf-job.ts  confirmation-job.ts  sweep-job.ts
  src/test-support/index.ts  fake-renderer.ts  seed.ts
  test/*.unit.test.ts  test/*.test.ts  test/support/world.ts
apps/worker/src/queues.ts  config.ts  worker.ts                 small additions
apps/worker/src/documents.ts                                    new: the wiring
apps/worker/src/processors/documents.processor.ts               new
apps/worker/test/documents-world.ts  documents.test.ts  documents-config.test.ts   new
apps/worker/Dockerfile                                          chromium, PDF_CHROMIUM_PATH
apps/api/src/application/application-pdf.controller.ts  .service.ts  .module.ts  .tokens.ts   new
apps/api/src/application/application-document.store.ts          new (repair 1: removed, readCurrentDocument of @prb/documents)
apps/api/src/groups.ts                                          1 import, 1 line
apps/api/test/pdf-world.ts  pdf-download.test.ts                new
apps/portal/components/apply/preview/ApplicationPdfLink.tsx  pdfLink.ts   new
apps/portal/components/apply/preview/SubmittedScreen.tsx        1 import, 1 line
apps/portal/test/pdf-link.test.ts                               new
apps/portal/e2e/pdf/render.spec.ts  pdf-read.ts                 new (project chromium)
apps/portal/e2e/profile/drives/pdf-world.ts  pdf-link.spec.ts   new (project profile)
.env.example  .gitignore  README.md                             settings and docs
```

---

## Task 1: Drive migration `0015_application_document.sql`

**Test cases:** TC-R1-17-29, TC-R1-17-62.

**Files:**

- Create: `packages/db/migrations/drive/0015_application_document.sql`
- Modify: `packages/db/src/schema.ts` (after `ApplicationFileTable`; 2 keys in `DriveDatabase`)
- Create: `packages/db/test/application-document-migration.test.ts`

**Interfaces:**

```sql
-- R1-17 (lead decision L5): the documents and the messages of a submitted application. The runner
-- adds the triggers audit_row (argument id), audit_truncate and audit_delete_guard after this file.
create table application_document (
  id               bigint      generated always as identity,
  application_id   bigint      not null,
  kind             text        not null,
  source_digest    text        not null,
  template_code    text        not null,
  template_version integer     not null,
  language         text        not null,
  object_key       text        not null,
  size_bytes       integer     not null,
  sha256           text        not null,
  made_at          timestamptz not null,
  constraint application_document_pkey primary key (id),
  constraint application_document_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_document_source_key unique (application_id, kind, source_digest),
  constraint application_document_object_key_key unique (object_key),
  constraint application_document_kind_check check (kind in ('application_pdf')),
  constraint application_document_source_digest_check check (source_digest ~ '^[0-9a-f]{64}$'),
  constraint application_document_template_code_check
    check (template_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  constraint application_document_template_version_check check (template_version >= 1),
  constraint application_document_language_check check (language in ('en', 'bn')),
  constraint application_document_object_key_check
    check (object_key ~ '^documents/[a-z][a-z0-9_]{0,52}/[a-z2-7]{26}$'),
  constraint application_document_size_bytes_check check (size_bytes between 1 and 20971520),
  constraint application_document_sha256_check check (sha256 ~ '^[A-Za-z0-9+/]{43}=$')
);
create index application_document_latest_idx
  on application_document (application_id, kind, id desc);
revoke all on application_document from public, prb_app;
grant select, insert on application_document to prb_app;

create table application_message (
  id             bigint      generated always as identity,
  application_id bigint      not null,
  kind           text        not null,
  channel        text        not null,
  state          text        not null,
  job_id         uuid,
  template_code  text        not null,
  queued_at      timestamptz not null,
  constraint application_message_pkey primary key (id),
  constraint application_message_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_message_channel_key unique (application_id, kind, channel),
  constraint application_message_kind_check check (kind in ('confirmation')),
  constraint application_message_channel_check check (channel in ('sms', 'email')),
  constraint application_message_state_check check (state in ('queued', 'skipped')),
  constraint application_message_job_id_check check ((state = 'queued') = (job_id is not null)),
  constraint application_message_template_code_check
    check (template_code ~ '^[a-z][a-z0-9_]{0,63}$')
);
revoke all on application_message from public, prb_app;
grant select, insert on application_message to prb_app;
```

```ts
// packages/db/src/schema.ts
export interface ApplicationDocumentTable {
  id: GeneratedAlways<string>;
  application_id: string;
  kind: 'application_pdf';
  source_digest: string;
  template_code: string;
  template_version: number;
  language: 'en' | 'bn';
  object_key: string;
  size_bytes: number;
  sha256: string;
  made_at: ColumnType<Date, Date, never>;
}
export interface ApplicationMessageTable {
  id: GeneratedAlways<string>;
  application_id: string;
  kind: 'confirmation';
  channel: 'sms' | 'email';
  state: 'queued' | 'skipped';
  job_id: string | null;
  template_code: string;
  queued_at: ColumnType<Date, Date, never>;
}
// DriveDatabase: application_document: ApplicationDocumentTable; application_message: ApplicationMessageTable;
```

- [ ] **Step 1: Write the failing tests.** Copy the world set-up of
      `packages/db/test/application-file-migration.test.ts`. Tests:
  - `TC-R1-17-29 prb_app can select and insert only`: `has_table_privilege` for `prb_app` on each
    of the 2 tables: `SELECT` true, `INSERT` true, `UPDATE` false, `DELETE` false, `TRUNCATE`
    false. `prb_read` (when the role exists in the world): each right false. As `prb_app`:
    `update application_document set sha256 = sha256` and `delete from application_document` fail
    with SQLSTATE `42501`; the same for `application_message`.
  - `TC-R1-17-29 the checks refuse a bad row`: as the migration login, an insert with
    `kind = 'admit_card'`, `language = 'hi'`, `object_key = 'files/drive_a/…'`,
    `source_digest` of 63 characters, `state = 'queued'` with `job_id` null, `state = 'skipped'`
    with a `job_id`: each fails with `23514`. A second row with the same (`application_id`, `kind`,
    `source_digest`) fails with `23505`; a second row with the same (`application_id`, `kind`,
    `channel`) fails with `23505`.
  - `TC-R1-17-62 the 2 tables have the audit triggers`: `select * from audit_trigger_problems()`
    gives 0 rows in the drive database; `pg_trigger` has `audit_row`, `audit_truncate` and
    `audit_delete_guard` on each of the 2 tables. An insert in `withAudit` writes 1 `audit_change`
    row with `table_name` = the table and `operation` = `INSERT`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/db test -- application-document-migration`.
      Expected: FAIL, `relation "application_document" does not exist`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-29, TC-R1-17-62`.
- [ ] **Step 4: Write the migration file and the 2 table types** (the text of "Interfaces").
- [ ] **Step 5: Run the package.** `pnpm --filter @prb/db test` and
      `pnpm --filter @prb/test-world test`. Expected: PASS. If a test of another item has a list of
      the drive migration files or of the data tables (search `0011_application_submit` and
      `application_file` in `packages/db/test` and `packages/test-world/src`), add the new file and
      the 2 tables to that list. Do not change an existing migration.
- [ ] **Step 6: Commit.** `feat(db): drive migration 0015 application_document and application_message`.

---

## Task 2: Drive-file key `templates`

**Test cases:** TC-R1-17-11, TC-R1-17-50.

**Files:**

- Modify: `packages/drives/src/limits.ts`, `packages/drives/src/facts.ts`,
  `packages/drives/src/types.ts`, `packages/drives/src/index.ts`
- Create: `packages/drives/test/templates-loader.unit.test.ts`

**Interfaces:**

```ts
// limits.ts
/** The library codes that `templates.applicationPdf` can name (R1-17 L4). */
export const APPLICATION_PDF_TEMPLATE_CODES = ['application_pdf_standard'] as const;
export const DEFAULT_APPLICATION_PDF_TEMPLATE = 'application_pdf_standard';

// types.ts, in DriveFacts (an optional key: a DriveFacts value of a test stays valid)
/** The templates that the drive file names. Absent: the file has no `templates`. */
templates?: { applicationPdf?: string };

// facts.ts
// ROOT_KEYS gets 'templates'. const TEMPLATE_KEYS = ['applicationPdf'];
/** The key `templates`: `null` when it is absent, `undefined` when it has an error. */
function checkTemplates(root: JsonObject, errors: ErrorList): { applicationPdf?: string } | null | undefined
```

Errors of `checkTemplates`: `templates` is not an object: `invalid_value` at `templates`. A key
that is not `applicationPdf`: `unknown_key` (`checkKeys`). `applicationPdf` is not a text:
`invalid_value` at `templates.applicationPdf`. A text that is not in
`APPLICATION_PDF_TEMPLATE_CODES`: `unknown_template` at `templates.applicationPdf`. `checkFacts`
adds `templates` to `facts` only when the file has the key and it has no error.

- [ ] **Step 1: Write the failing tests** with the fixture `packages/drives/test/fixtures/minimal.json`
      and the loader function that `loader-facts.unit.test.ts` uses:
  - `TC-R1-17-11 a file with no key templates loads and keeps its hash`: the result is `ok`;
    `facts.templates` is `undefined`; `canonicalText` and `contentHash` are equal to those of the
    file as it is on `main` (load the fixture with no change and compare with a load of the same
    text: also assert the `contentHash` of `drives/wbp_cons_2024/v1.json` is equal to the value
    that `loadDriveConfigText` gives before the change; write that hash in the test as a constant).
  - `TC-R1-17-11 templates.applicationPdf names a library code`: with
    `{ "templates": { "applicationPdf": "application_pdf_standard" } }` the result is `ok` and
    `facts.templates` is `{ applicationPdf: 'application_pdf_standard' }`. With `"templates": {}`
    the result is `ok` and `facts.templates` is `{}`.
  - `TC-R1-17-11 an unknown code is a check error`: `x_unknown` gives exactly 1 error
    `{ path: 'templates.applicationPdf', code: 'unknown_template' }`.
  - `TC-R1-17-11 a wrong form is a check error`: `applicationPdf` `1`, `null`, `''`, `{}`:
    `invalid_value` (for `''`: `unknown_template`) at `templates.applicationPdf`; `templates`
    `[]`, `'x'`, `null`: `invalid_value` at `templates`; `templates.admitCard`: `unknown_key` at
    `templates.admitCard`.
  - `TC-R1-17-11 no drive code in the renderer source` is in Task 4 (it reads
    `packages/documents/src`).
  - `TC-R1-17-50 the drive file has no key shortName`: a file with the root key `shortName` gives
    `unknown_key` at `shortName`. (The SMS has no drive name: L3.)
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/drives test -- templates-loader`.
      Expected: FAIL, `unknown_key` at `templates` for the first 2 tests of the key.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-11, TC-R1-17-50`.
- [ ] **Step 4: Write the code.** Export the 2 constants from `index.ts`.
- [ ] **Step 5: Run the packages that use the facts.** `pnpm --filter @prb/drives test`,
      `pnpm --filter @prb/drive-config test`, `pnpm --filter @prb/application test`,
      `pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(drives): optional key templates.applicationPdf`.

---

## Task 3: Confirmation templates and the job ID of the notifier

**Test cases:** TC-R1-17-49.

**Files:**

- Modify: `packages/notify/src/templates.ts` (append to `SMS_NOTICES` and `EMAIL_NOTICES`),
  `packages/notify/src/notifier.ts`, `packages/notify/src/errors.ts`
- Create: `packages/notify/test/confirmation-templates.unit.test.ts`
- Modify: `packages/notify/test/templates.unit.test.ts` (2 counts), `packages/notify/test/notifier.unit.test.ts`

**Interfaces:**

```ts
// notifier.ts
export interface EnqueueInput {
  templateCode: string;
  channel: Channel;
  recipient: string;
  variables: Record<string, string>;
  purpose: string;
  expiresAt?: Date; // given for an OTP: priority 1. Not given: priority 10
  /** R1-17: a job ID of the caller (a lower-case UUID text). Not given: randomUUID(). */
  jobId?: string;
}
// errors.ts: NotifyErrorCode gets | 'invalid_job_id'
```

`enqueue` checks `jobId` with `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`
(the pattern `JOB_ID` of `processor.ts`), after the purpose check; else
`NotifyError('invalid_job_id')`. The ID is the BullMQ job ID and the additional data of
`encryptJobPayload`. The templates have the values of "Fixed values of the tests".

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-17-49 the registry with the 4 confirmation templates is valid`:
    `validateTemplates(TEMPLATES)` does not throw. Each of the 2 SMS templates has a DLT ID of 19
    digits (`1007000000000000016`, `1007000000000000017`), the header `WBPRBT` and
    `variables` equal to `['applicationNo']`. The 2 DLT IDs are different, and no other template
    has them. Each e-mail template has `variables` equal to `['applicationNo', 'driveName']` and
    no key `dltTemplateId`.
  - `TC-R1-17-49 the SMS texts keep the DLT limits`: `createTemplateRenderer({ entityId: '1' })
.renderSms(code, { applicationNo })` with a value of 1 code point and of 30 code points gives
    a text equal to the registered text with only `{#var#}` replaced; `unicode` is false for `_en`
    and true for `_bn`; the `_bn` text is byte-equal (UTF-8) to the expected text. A value of 31
    code points, a value with `\n` and a value with `{` throw `NotifyError` with the code
    `invalid_template_variable`. `renderSms` with the extra variable `driveName` throws
    `unknown_template_variable`.
  - `TC-R1-17-49 the e-mail texts`: `renderEmail('application_complete_email_en', { applicationNo:
'WC24000001', driveName: 'WBP Constable 2024' })` gives the subject
    `WBPRB: application WC24000001 is complete` and the text of the table. No text of the 4
    templates has `http`, `{{candidateName}}` or `{{name}}`.
  - In `notifier.unit.test.ts`: `enqueue` with `jobId` `'0b6f6a1e-0000-4000-8000-000000000001'`
    calls `queue.add` with `options.jobId` equal to it, returns `{ jobId }` equal to it, and
    `decryptJobPayload(key, jobId, data)` reads the payload. `jobId` `'x'`, `''`, an upper-case
    UUID: `NotifyError('invalid_job_id')`, `queue.add` not called. With no `jobId`: a random UUID
    (the existing test stays).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/notify test -- confirmation-templates notifier`.
      Expected: FAIL, `unknown_template`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-49`.
- [ ] **Step 4: Write the code.** In `templates.unit.test.ts` change
      `expect(SMS_TEMPLATES).toHaveLength(5)` and `expect(EMAIL_TEMPLATES).toHaveLength(5)` to `7`
      (the test of R1-05 counts the registry; say this in the pull request).
- [ ] **Step 5: Run.** `pnpm --filter @prb/notify test`, `pnpm --filter worker test -- notification`,
      `pnpm --filter otp test`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(notify): confirmation templates and an optional job ID`.

---

## Task 4: `@prb/documents`: template check, template renderer and the library

**Test cases:** TC-R1-17-01 to TC-R1-17-10; the part "1 renderer serves all drives" of TC-R1-17-11.

**Files:**

- Create: `packages/documents/package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts` (copy those of `packages/files`; exports `.`, `./jobs`, `./test-support`;
  `files: ["dist"]`; scripts `build`, `lint`, `typecheck`, `test`, `test:ci` as `@prb/files`)
- Create: `packages/documents/src/template/types.ts`, `fields.ts`, `check.ts`, `render.ts`
- Create: `packages/documents/src/library/application-pdf-standard.ts`, `library/index.ts`
- Create: `packages/documents/src/index.ts`, `packages/documents/README.md`
- Modify: `packages/ui/package.json` (the export `./text`: `types`
  `./dist/src/text/index.d.ts`, `default` `./dist/src/text/index.js`)
- Create: `packages/documents/test/template-check.unit.test.ts`, `template-render.unit.test.ts`,
  `library.unit.test.ts`

`vitest.config.ts`: coverage `include: ['src/**/*.ts']`; thresholds `lines: 80` for the package
and `lines: 95` for `src/template/check.ts` and `src/template/render.ts` (TC-R1-17-63).

**Interfaces:**

```ts
// template/types.ts
export type TemplateKind = 'application_pdf';
export type TemplateLanguage = 'en' | 'bn';
export interface TemplateText {
  html: string;
  css: string;
}
export interface DocumentTemplate {
  code: string; // ^[a-z][a-z0-9_]{0,63}$
  version: number; // an integer of 1 or more
  kind: TemplateKind;
  texts: Readonly<Record<TemplateLanguage, TemplateText>>;
}
export type TemplateProblemCode =
  | 'template_empty'
  | 'template_too_large'
  | 'script_not_allowed'
  | 'outside_link_not_allowed'
  | 'bad_placeholder'
  | 'raw_output_not_allowed'
  | 'unknown_field'
  | 'not_a_list'
  | 'not_an_image'
  | 'block_not_closed'
  | 'block_not_open'
  | 'nested_block_not_allowed';
/** path: 'html:<line>:<column>' or 'css:<line>:<column>' (from 1) of the start of the problem. */
export interface TemplateProblem {
  code: TemplateProblemCode;
  path: string;
}
export type TemplateValue = string | Uint8Array | readonly TemplateItem[];
export interface TemplateItem {
  readonly [name: string]: string | readonly TemplateItem[];
}
export interface TemplateData {
  readonly [name: string]: TemplateValue | { readonly [key: string]: string } | null | undefined;
}

// template/fields.ts
export interface FieldSpec {
  type: 'text' | 'image' | 'list' | 'group';
  required: boolean;
  /** The fields of an item of a list, or the keys of a group. */
  fields?: Readonly<Record<string, FieldSpec>>;
}
export const DOCUMENT_FIELDS: Readonly<Record<TemplateKind, Readonly<Record<string, FieldSpec>>>>;

// template/check.ts
export const TEMPLATE_MAX_BYTES = 262_144;
export function checkTemplate(input: {
  kind: TemplateKind;
  html: string;
  css: string;
}): TemplateProblem[];

// template/render.ts
export type TemplateErrorCode =
  'invalid_template' | 'missing_value' | 'unknown_field' | 'bad_value' | 'bad_image';
/** The message is the code. `field` is a field name, never a value. */
export class TemplateError extends Error {
  readonly code: TemplateErrorCode;
  readonly field: string;
}
/** The HTML of the body. Throws TemplateError. It never logs. */
export function renderTemplate(
  template: { kind: TemplateKind; html: string; css: string },
  data: TemplateData,
): string;
export function escapeHtml(value: string): string;

// library/index.ts
export const LIBRARY: readonly DocumentTemplate[];
/** Throws Error('duplicate_template' | 'invalid_template') with the code and version, never a text. */
export function validateLibrary(library: readonly DocumentTemplate[]): void;
/** The template of the code with the highest version, or undefined. */
export function findTemplate(
  kind: TemplateKind,
  code: string,
  library?: readonly DocumentTemplate[],
): DocumentTemplate | undefined;
```

`DOCUMENT_FIELDS.application_pdf` (the fixed list):

| Field              | Type  | Required | Item or keys                                                                                                                                      |
| ------------------ | ----- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `application_no`   | text  | yes      |                                                                                                                                                   |
| `drive_name`       | text  | yes      |                                                                                                                                                   |
| `advertisement_no` | text  | yes      |                                                                                                                                                   |
| `name`             | text  | yes      |                                                                                                                                                   |
| `father_name`      | text  | no       |                                                                                                                                                   |
| `mother_name`      | text  | no       |                                                                                                                                                   |
| `submitted_on`     | text  | yes      |                                                                                                                                                   |
| `place`            | text  | yes      |                                                                                                                                                   |
| `photo`            | image | yes      |                                                                                                                                                   |
| `signature`        | image | yes      |                                                                                                                                                   |
| `sections`         | list  | yes      | `title` (text), `rows` (list of `label` (text), `value` (text))                                                                                   |
| `declarations`     | list  | yes      | `text` (text)                                                                                                                                     |
| `label`            | group | yes      | `title`, `application_no`, `advertisement_no`, `submitted_on`, `name`, `father_name`, `mother_name`, `photo`, `signature`, `declaration`, `place` |

**Rules of `checkTemplate`** (each problem has its path; a template with no problem gives `[]`):

1. `html` is `''` or only white space: `template_empty`. The UTF-8 byte length of `html` plus
   `css` is more than `262144`: `template_too_large`. Then no other check runs.
2. Placeholders. `{{{`: `raw_output_not_allowed`. A `{{ ... }}` whose content (after a trim) is
   not one of the 4 forms below: `bad_placeholder` (for example `{{name | upper}}`,
   `{{> partial}}`, `{{!comment}}`).
   - `name` or `group.key` or `this.name` (`^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$`): a text field
     of the list (outside a block), a key of a group, or a text field of the item (inside a
     block). Else `unknown_field`. `{{name.length}}`, `{{__proto__}}`, `{{constructor}}`,
     `{{aadhaar}}` and `{{password}}` give `unknown_field` (look up with `Object.hasOwn` only).
   - `image name`: an image field outside a block. A field of another type: `not_an_image`. A
     name that is not a field: `unknown_field`. `{{photo}}` (an image field as text): `not_an_image`.
   - `#each name`: a list field (outside a block), or a list field of the item (inside 1 block).
     A field of another type: `not_a_list`. Not a field: `unknown_field`. A block of the list that
     is open now, or a third level: `nested_block_not_allowed`.
   - `/each`: closes the open block. With no open block: `block_not_open`. An open block at the
     end of the text: `block_not_closed` (the path of its `#each`).
3. Script (`script_not_allowed`), case-insensitive, in `html`: a tag `<script`, `<iframe`,
   `<object`, `<embed`, `<form`, `<base`, `<link`? no: `<link` is rule 4; `<meta` with
   `http-equiv`; an attribute whose name starts with `on` (`/\son[a-z]+\s*=/i`); the text
   `javascript:` after the decode of the HTML character references (`&#x61;`, `&#97;`, `&colon;`)
   and the removal of white space and control characters. In `css`: `expression(`, `behavior:`,
   `-moz-binding`.
4. Outside link (`outside_link_not_allowed`): the tag `<link`; an attribute `src`, `srcset`,
   `action`, `formaction`, `poster`, `background`, `ping`, `data` or `xlink:href` (an image comes
   only from `{{image ...}}`); an attribute `href` whose value does not start with `#`; in `css`
   and in each `style` attribute and `<style>` text: `@import`, and each `url(` that `data:` does
   not follow (after optional white space and 1 quote); the texts `http:`, `https:` and `//` at
   the start of a URL value. A font name (`font-family: 'Noto Sans Bengali'`) and `href="#x"`
   are valid.

**Rules of `renderTemplate`:**

- A template with a problem of `checkTemplate` throws `TemplateError('invalid_template', '')`.
- A data key that is not in the field list: `unknown_field` with the key. A value of the wrong
  type: `bad_value` with the field.
- A text placeholder writes `escapeHtml(value)`: `&` `<` `>` `"` `'` become `&amp;` `&lt;` `&gt;`
  `&quot;` `&#39;`. No other change: no Unicode normalization, no trim, no removal of U+200C or
  U+200D. The output is made in 1 pass over the template, so a value that has the form of a
  placeholder stays as text.
- A required text field that the template uses and that is missing, null or `''`:
  `missing_value` with the field. An optional text field that is missing: the empty text.
- `{{image name}}` writes `<img src="data:image/jpeg;base64,<base64>" alt="">`. The value must be
  a `Uint8Array` that starts with the bytes `FF D8 FF`; else `bad_image` with the field.
- A block writes its inner text 1 time for each item, in the order of the data. 0 items: nothing.
- `message`, `String(error)` and `stack` of a `TemplateError` hold the code and the field name
  only.

**The standard template** (`library/application-pdf-standard.ts`; code `application_pdf_standard`,
version `1`, kind `application_pdf`; the `html` is the same for `en` and `bn`; the objects are
frozen with `Object.freeze`):

```html
<header class="head">
  <h1>{{label.title}}</h1>
  <p class="drive">{{drive_name}}</p>
  <p class="adv">{{label.advertisement_no}}: {{advertisement_no}}</p>
</header>
<section class="top">
  <table class="kv">
    <tr>
      <th>{{label.application_no}}</th>
      <td class="no">{{application_no}}</td>
    </tr>
    <tr>
      <th>{{label.name}}</th>
      <td>{{name}}</td>
    </tr>
    <tr>
      <th>{{label.father_name}}</th>
      <td>{{father_name}}</td>
    </tr>
    <tr>
      <th>{{label.mother_name}}</th>
      <td>{{mother_name}}</td>
    </tr>
    <tr>
      <th>{{label.submitted_on}}</th>
      <td>{{submitted_on}}</td>
    </tr>
  </table>
  <div class="images">
    <figure>
      {{image photo}}
      <figcaption>{{label.photo}}</figcaption>
    </figure>
    <figure>
      {{image signature}}
      <figcaption>{{label.signature}}</figcaption>
    </figure>
  </div>
</section>
{{#each sections}}
<section class="answers">
  <h2>{{title}}</h2>
  <table class="kv">
    {{#each rows}}
    <tr>
      <th>{{label}}</th>
      <td>{{value}}</td>
    </tr>
    {{/each}}
  </table>
</section>
{{/each}}
<section class="declaration">
  <h2>{{label.declaration}}</h2>
  <ol>
    {{#each declarations}}
    <li>{{text}}</li>
    {{/each}}
  </ol>
  <p class="place">{{label.place}}: {{place}}</p>
</section>
```

The `css`: `@page { size: A4; margin: 15mm; }`, `body` with `font-size: 10.5pt` and the font
stack `'Public Sans', 'Noto Sans Bengali', sans-serif` for `en` and
`'Noto Sans Bengali', 'Public Sans', sans-serif` for `bn` (use the family names of
`packages/ui/src/styles/fonts.css`), a table with borders, `.images img { max-height: 45mm; }`,
`.no { font-weight: 700; }`. No `url(`, no `@import`.

- [ ] **Step 1: Write the failing tests.**
  - `template-render.unit.test.ts`:
    - `TC-R1-17-01 renders the placeholders of the field list`: the template of the row with the
      data of the row gives exactly `<p>WC24000001</p><p>ANANYA MONDAL</p><p>Kolkata</p>`.
    - `TC-R1-17-02 escapes each value`: the template and the 5 values of the row. Assert the 5
      escapes in the text and in the attribute; the output has no `<script`, no `<img` and no
      `onerror=` that is not escaped (`output.replaceAll(/&lt;[^&]*&gt;/g, '')` has none); the
      value `{{application_no}}` comes out as the literal text `{{application_no}}`; the SQL text
      comes out equal except `'` as `&#39;`.
    - `TC-R1-17-03 repeats a block for each row of a list`: a template
      `<table>{{#each declarations}}<tr><td>{{text}}</td></tr>{{/each}}</table>` with 0, 1 and 3
      items gives `<table></table>`, 1 and 3 `<tr>` in the order of the data. The template
      `{{#each sections}}<h2>{{title}}</h2>{{#each rows}}<p>{{label}}={{this.value}}</p>{{/each}}{{/each}}`
      with 2 sections of 1 and 2 rows gives the 2 headings and the 3 rows in order.
    - `TC-R1-17-08 gives an error with the field name and no value`: with the standard template
      and the data of `A1`: `application_no` missing and `''`: `missing_value`, `field`
      `application_no`. `mother_name` missing: the render works and the cell is empty. The extra
      key `mobile_hash`: `unknown_field`, `field` `mobile_hash`. `photo` =
      `new TextEncoder().encode('GIF89a')`: `bad_image`, `field` `photo`. For each error:
      `message`, `String(error)` and `stack` do not contain `ANANYA`, `Kolkata` or `WC24000001`.
    - `TC-R1-17-09 keeps Bengali text and spelling variants byte-equal`: the template
      `<p>{{name}}</p><p>{{father_name}}</p>` with each of the 6 values of the row: the output
      holds `Buffer.from(value)` as a byte sub-sequence (the values have no character that the
      escape changes); the length in code units of the value in the output is equal.
  - `template-check.unit.test.ts`:
    - `TC-R1-17-03 finds each bad block`: `{{#each declarations}}` with no end:
      `block_not_closed`; `{{/each}}` with no start: `block_not_open`; `{{#each name}}`:
      `not_a_list`; `{{text}}` outside a block: `unknown_field`;
      `{{#each declarations}}{{#each declarations}}{{/each}}{{/each}}`:
      `nested_block_not_allowed`. Each has the path `html:<line>:<column>` of its start (assert the
      exact path of 1 case on line 2).
    - `TC-R1-17-04 accepts only the fixed field list`: `{{ name }}` gives `[]`. `{{aadhaar}}`,
      `{{password}}`, `{{__proto__}}`, `{{constructor}}`, `{{name.length}}`: `unknown_field`.
      `{{name | upper}}`, `{{> partial}}`, `{{!comment}}`: `bad_placeholder`. `{{{name}}}`:
      `raw_output_not_allowed`. `{{photo}}` and `{{image name}}`: `not_an_image`. No key of
      `DOCUMENT_FIELDS.application_pdf` (at each level) has `aadhaar`, `password`, `token`, `key`
      or `secret` in its name.
    - `TC-R1-17-05 refuses script`: the 16 changes of the row, each on a copy of a valid
      template: each gives a problem `script_not_allowed` with its path. The valid template gives
      `[]`.
    - `TC-R1-17-06 refuses an outside link`: the first 11 changes of the row: each gives
      `outside_link_not_allowed`. `<a href="#declarations">` and
      `font-family: 'Noto Sans Bengali'` give `[]`. `url(data:image/png;base64,AAAA)` in the CSS
      gives `[]`.
    - `TC-R1-17-07 has the size limit in bytes`: the 5 cases of the row (`template_empty` 2
      times, `[]` at exactly `262144` bytes, `template_too_large` at `262145` bytes with an ASCII
      byte and with 1 Bengali character).
  - `library.unit.test.ts`:
    - `TC-R1-17-10 the library has the standard template at version 1`: `LIBRARY` has exactly 1
      entry: `application_pdf_standard`, version `1`, kind `application_pdf`. For `en` and `bn`:
      `checkTemplate({ kind, ...text })` is `[]`. The placeholders of the `en` and `bn` HTML are
      equal. `validateLibrary(LIBRARY)` does not throw. A second entry with the same code and
      version makes `validateLibrary` throw `duplicate_template`. An entry with a bad text makes
      it throw `invalid_template`. A write to `LIBRARY[0].texts.en.html` throws `TypeError` (the
      library is frozen). `findTemplate('application_pdf', 'application_pdf_standard',
[v1, v2])` gives `v2`; an unknown code gives `undefined`. The codes of `LIBRARY` of the kind
      `application_pdf` are equal to `APPLICATION_PDF_TEMPLATE_CODES` of `@prb/drives`.
    - `TC-R1-17-11 one renderer serves all drives`: no `.ts` file under `packages/documents/src`
      (not `test-support`) contains `wbp_`, `kp_`, `cons_2024` or `si_202`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/documents test`. Expected: FAIL,
      the modules `../src/template/check.js` and `../src/template/render.js` are not found.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-01 to TC-R1-17-11`.
- [ ] **Step 4: Write the code** and the `README.md` (the template format of L3, the field list,
      the refused items, the error codes, 1 example). Run `pnpm install` for the new package
      (the lockfile gets the workspace entry; no new outside package in this task).
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter @prb/ui test`,
      `pnpm lint`, `pnpm typecheck`. Expected: PASS; coverage of `check.ts` and `render.ts` 95 %
      or more.
- [ ] **Step 6: Commit.** `feat(documents): template check, template renderer and the library`.

---

## Task 5: `@prb/documents`: labels, document model, fonts, HTML, settings, fake renderer

**Test cases:** TC-R1-17-61; the HTML parts of TC-R1-17-13, TC-R1-17-22, TC-R1-17-23 and
TC-R1-17-25.

**Files:**

- Create: `packages/documents/src/labels.ts`, `model.ts`, `fonts.ts`, `html.ts`, `keys.ts`,
  `config.ts`, `renderer.ts`
- Create: `packages/documents/src/test-support/index.ts`, `fake-renderer.ts`, `seed.ts` (the
  seed is written in Task 7; make the file with the view fixture now)
- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json` (the 5 keys `pdf.form.*` of
  "Fixed values"; new keys only, at the end of the file)
- Create: `packages/documents/test/model.unit.test.ts`, `html.unit.test.ts`,
  `config.unit.test.ts`, `fonts.unit.test.ts`

**Interfaces:**

```ts
// labels.ts
import type { Lang } from '@prb/ui/text';
/** The 11 keys of DOCUMENT_FIELDS.application_pdf.label, from the texts of @prb/ui. */
export function labelsOf(language: Lang): Readonly<Record<string, string>>;

// model.ts
import type { DraftView } from '@prb/application';
export interface ApplicationDocumentModel {
  application_no: string;
  drive_name: string;
  advertisement_no: string;
  name: string;
  father_name: string;
  mother_name: string;
  submitted_on: string;
  place: string;
  sections: { title: string; rows: { label: string; value: string }[] }[];
  declarations: { text: string }[];
  label: Record<string, string>;
}
/** The view must have the state 'submitted'. Throws Error('view_not_submitted'). */
export function documentModelOf(view: DraftView, language: Lang): ApplicationDocumentModel;
/** SHA-256 hex of canonicalJson (of @prb/audit) of the input (P9). */
export function sourceDigestOf(input: {
  model: ApplicationDocumentModel;
  images: { photo: string; signature: string };
  template: { code: string; version: number };
  language: Lang;
}): string;

// fonts.ts
export const PDF_FONT_FILES: readonly { family: string; weight: 400 | 700; file: string }[];
/** The @font-face rules with data: URLs. Read 1 time. Throws Error('font_missing: <file name>'). */
export function fontFaceCss(options?: { fontsDir?: string }): string;

// html.ts
/** The full HTML document of an application PDF. */
export function applicationHtmlOf(input: {
  template: DocumentTemplate;
  language: Lang;
  model: ApplicationDocumentModel;
  images: { photo: Uint8Array; signature: Uint8Array };
}): string;

// keys.ts
export function documentKeyOf(
  driveCode: string,
  applicationId: string,
  sourceDigest: string,
): string; // `documents/${driveCode}/<26 base32 characters of sha256('<driveCode>:<applicationId>:<digest>')>` (item gate, nit R3)

// config.ts
export interface DocumentsConfig {
  chromiumPath: string | undefined; // PDF_CHROMIUM_PATH: an absolute path, 1 to 255 characters
  renderTimeoutMs: number; // PDF_RENDER_TIMEOUT_MS: default 30000, 1000 to 120000
}
/** Throws ConfigError of @prb/config with the names of the bad settings, never a value. */
export function loadDocumentsConfig(env: NodeJS.ProcessEnv): DocumentsConfig;

// renderer.ts
export type PdfRenderErrorCode = 'render_timeout' | 'render_failed' | 'renderer_unavailable';
/** The message is the code: it never holds a part of the HTML. */
export class PdfRenderError extends Error {
  readonly code: PdfRenderErrorCode;
}
export interface PdfRenderer {
  /** Prints 1 HTML document to a PDF of A4 pages. Throws PdfRenderError. */
  render(html: string): Promise<Uint8Array>;
  close(): Promise<void>;
}

// test-support/fake-renderer.ts
export interface FakeRenderer extends PdfRenderer {
  /** Each HTML text that render got. */
  readonly calls: string[];
  /** The next `times` calls throw the error (a PdfRenderError or another error). */
  failNext(times: number, error: Error): void;
}
/** The PDF of the fake: `%PDF-1.4\n% fake <sha256 hex of the html>\n%%EOF\n` as bytes. */
export function createFakeRenderer(): FakeRenderer;
```

**Rules of `documentModelOf`:**

- `application_no` = `view.applicationNo`; `drive_name` = `view.names[language]`;
  `advertisement_no` = `view.advertisementNo`; `name` = `view.applicant.name`; `father_name` =
  `view.applicant.fatherName ?? ''`; `mother_name` = `view.applicant.motherName ?? ''`;
  `submitted_on` = `formatDateTime(view.submittedAt, language)`; `place` = `view.place`.
- `sections`: each section of `view.form.sections` in order, with `title` =
  `section.title[language]` and 1 row for each field of the section that is in
  `view.visibleFields`: `label` = `field.label[language]`, `value` = the text of the value, or
  `t(language, 'profile.notGiven')` when the text is `''`. The text of a value is the rule of
  `displayValue` of `apps/portal/components/apply/display.ts`: `pick_list` gives the option label;
  `yes_no` gives `apply.yes` or `apply.no`; `date` gives `formatDate(value, language)`; `number`
  gives the digits of the language (`toBengaliDigits` for `bn`); `text` gives the value.
- `declarations`: each item of `view.declaration.items` in order; `text` = `item.text[language]`,
  or for a null text the portal text `declaration.<set>.<id>` (the table of
  `apps/portal/components/apply/preview/declarationText.ts`: sets `constable2024` (a to e) and
  `si2024` (a to f)); an item with no text is left out.
- `label` = `labelsOf(language)`. The application number keeps Latin digits in each language.

**Rules of `applicationHtmlOf`:** the output is
`<!doctype html><html lang="<language>"><head><meta charset="utf-8"><title><label.title></title><style><fontFaceCss()><template css></style></head><body><renderTemplate(...)></body></html>`.
The title is empty (the PDF metadata then holds no name). The data of `renderTemplate` is the
model plus `photo` and `signature`.

`PDF_FONT_FILES`: `public-sans-latin-400-normal.woff2` and `public-sans-latin-700-normal.woff2`
(family `Public Sans`), `noto-sans-bengali-bengali-400-normal.woff2` and
`noto-sans-bengali-bengali-700-normal.woff2` (family `Noto Sans Bengali`). Each rule is
`@font-face{font-family:'<family>';font-weight:<weight>;font-style:normal;src:url(data:font/woff2;base64,<base64>) format('woff2')}`.

- [ ] **Step 1: Write the failing tests.** The file `test-support/seed.ts` exports the view
      fixtures `viewA1()` and `viewA10()`: a `DraftView` made with `buildDraftView` of
      `@prb/application` from `drives/wbp_cons_2024/v1.json` (loaded with `loadDriveConfigText`),
      the values of `A1` and `A10` of "Fixed values", and `submitted`.
  - `model.unit.test.ts`:
    - `TC-R1-17-13 the model has the values of the submitted view`: for `viewA1()`, `en`:
      `application_no` `WC24000001`, `name` `ANANYA MONDAL`, `father_name` `SUBHAS MONDAL`,
      `place` `Kolkata`, `submitted_on` `10 March 2024, 12:00 pm`; the rows hold the date of birth
      as `15 June 1995` and the category as the option label of `G`; `declarations` has 1 entry
      for each item of the drive, with the `en` text.
    - `TC-R1-17-25 the model is in the language of the candidate`: for `viewA10()`, `bn`: the
      labels are the `bn` texts; `submitted_on` starts with `১০ মার্চ ২০২৪`; `place` `কলকাতা`;
      `application_no` `WC24000002` (Latin); the number rows have Bengali digits; each declaration
      has the `bn` text.
    - `TC-R1-17-15 the digest changes with each part of the source`: `sourceDigestOf` gives 64
      hex characters; the same input 2 times gives the same text; a change of `place`, of an image
      checksum, of the template version, and of the language each gives another text; a change of
      the key order of the model gives the same text.
    - A view with the state `draft` throws `view_not_submitted`. The value rule has the cases of
      `displayValue` (an option that is not in the list shows the code; a bad date shows the
      text).
  - `html.unit.test.ts`:
    - `TC-R1-17-22 the HTML has the images as data URLs and no outside address`: the HTML of
      `A1` has exactly 2 `<img src="data:image/jpeg;base64,` and no `http://`, `https://`,
      `X-Amz-`, `files/`, `print/` or `documents/`; it has no `<script`.
    - `TC-R1-17-26 a value with HTML or SQL characters stays text`: with `place`
      `<b>x</b><img src=x>` the HTML has `&lt;b&gt;x&lt;/b&gt;&lt;img src=x&gt;` and still exactly
      2 `<img`; with `place` `x'); drop table application; --` the HTML has the text with `&#39;`.
    - `TC-R1-17-23 the HTML has the 4 font files of the portal`: 4 `@font-face` rules; the
      base64 text of each decodes to bytes whose SHA-256 is equal to the SHA-256 of the file in
      `packages/ui/assets/fonts`; no `fonts.googleapis.com` and no `fonts.gstatic.com` in the
      HTML, in a file of `packages/documents/src` or in `apps/worker/Dockerfile`.
  - `fonts.unit.test.ts`: `TC-R1-17-23 a missing font file stops the start`:
    `fontFaceCss({ fontsDir: <an empty temp folder> })` throws an error whose message is
    `font_missing: public-sans-latin-400-normal.woff2`.
  - `config.unit.test.ts`: `TC-R1-17-61 the settings of the renderer`:
    `PDF_RENDER_TIMEOUT_MS` not set gives `30000`; `1000` and `120000` load; `999`, `120001`,
    `abc`, `1.5` throw `ConfigError` whose `variables` is `['PDF_RENDER_TIMEOUT_MS']` and whose
    `message` does not hold the value; `''` is as not set. `PDF_CHROMIUM_PATH` not set or `''`
    gives `undefined`; `/usr/bin/chromium` loads; `chromium` (not absolute) and a text of 256
    characters throw `ConfigError` with the name. No file under
    `packages/documents/src/library` and no text of
    `packages/db/migrations/drive/0015_application_document.sql` has `http`, `password`, `secret`
    or a host name pattern (`/[a-z0-9-]+\.(com|in|org|net)\b/`).
  - The fake renderer: `render` gives bytes that start with `%PDF-` and end with `%%EOF\n`
    (`isReadablePdf` of `@prb/files` is true); `calls` has the HTML; `failNext(2, e)` makes 2
    calls throw `e`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/documents test`. Expected: FAIL,
      the modules are not found.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-13, -15, -22, -23, -25, -26, -61 (model and HTML)`.
- [ ] **Step 4: Write the code and the 5 i18n keys.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter @prb/ui test` (the
      translation check compares `en.json` and `bn.json`). Expected: PASS.
- [ ] **Step 6: Commit.** `feat(documents): document model, HTML, fonts and settings`.

---

## Task 6: Chromium renderer and the PDF content checks (e2e group)

**Test cases:** TC-R1-17-90, TC-R1-17-24, and the PDF parts of TC-R1-17-12, TC-R1-17-21,
TC-R1-17-22, TC-R1-17-23, TC-R1-17-25, TC-R1-17-26.

**Files:**

- Create: `packages/documents/src/chromium-renderer.ts` (export it from `src/index.ts`)
- Create: `packages/documents/test/chromium-renderer.unit.test.ts` (a fake launcher, no browser)
- Modify: `packages/documents/package.json` (dependency `playwright-core` `1.65.1`)
- Modify: `apps/portal/package.json` (`devDependencies`: `@prb/documents` `workspace:*`,
  `pdfjs-dist` pinned)
- Create: `apps/portal/e2e/pdf/pdf-read.ts`, `apps/portal/e2e/pdf/render.spec.ts`
- Create: the 2 golden PNG files that Playwright writes beside the spec
  (`apps/portal/e2e/pdf/render.spec.ts-snapshots/`)

**Interfaces:**

```ts
// chromium-renderer.ts
import { chromium, type Browser } from 'playwright-core';
export interface ChromiumRendererOptions {
  /** PDF_CHROMIUM_PATH. Not given: the default Chromium of playwright-core. */
  executablePath?: string;
  /** The limit of 1 render in ms. Default 30000. */
  timeoutMs?: number;
  /** Tests only: the launcher. Default chromium.launch of playwright-core. */
  launch?: (options: {
    executablePath?: string;
    headless: true;
    args: string[];
  }) => Promise<Browser>;
}
export function createChromiumRenderer(options?: ChromiumRendererOptions): PdfRenderer;
```

Rules (L1):

- The browser starts at the first `render` (1 start also for 2 renders at the same time: keep the
  promise) with `{ headless: true, args: ['--disable-gpu', '--font-render-hinting=none'] }` and
  the `executablePath` when it is given. A start that fails: `PdfRenderError('renderer_unavailable')`,
  and the next `render` tries the start again. A browser that is not connected is started again.
- Each `render`: `browser.newContext({ javaScriptEnabled: false, offline: true })`;
  `context.route('**/*', (route) => route.request().url().startsWith('data:') ? route.continue() : route.abort())`;
  `page = context.newPage()`; `page.setContent(html, { waitUntil: 'load', timeout })`;
  `page.pdf({ format: 'A4', printBackground: true })`; in `finally`: `context.close()` (also
  after an error).
- A render that takes more than `timeoutMs` (a `Promise.race` with a timer, and the Playwright
  `TimeoutError`): `PdfRenderError('render_timeout')`. Each other error of a render:
  `PdfRenderError('render_failed')`. The original error is not the `cause` and its message is
  never read: it can hold the HTML.
- `close()` closes the browser. A `render` after `close()` starts a new browser.
- The renderer writes no file and no log line.

`pdf-read.ts` (helpers of the spec, Node side):

```ts
/** The text of each page, in reading order, joined by '\n' (pdfjs-dist, legacy build). */
export function pdfText(bytes: Uint8Array): Promise<string>;
/** The pages: width and height in points. */
export function pdfPages(bytes: Uint8Array): Promise<{ width: number; height: number }[]>;
/** The names of the fonts of the PDF and if each one is embedded. */
export function pdfFonts(bytes: Uint8Array): Promise<{ name: string; embedded: boolean }[]>;
/** The pixel sizes of the image objects (the paintImageXObject operations). */
export function pdfImages(bytes: Uint8Array): Promise<{ width: number; height: number }[]>;
/** The bytes of the PDF with each FlateDecode stream inflated (node:zlib), as latin1 text. */
export function pdfRaw(bytes: Uint8Array): string;
/** The 4-hex-digit glyph IDs of each text string (`<....> Tj` and the strings of `[...] TJ`) of the inflated content streams. */
export function pdfGlyphIds(bytes: Uint8Array): string[];
/** Page 1 as PNG bytes at 150 dpi: pdf.js draws the page on a canvas of a Playwright page. */
export function pdfPagePng(
  page: import('@playwright/test').Page,
  bytes: Uint8Array,
): Promise<Buffer>;
```

The spec makes the renderer with
`createChromiumRenderer({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined })`
in `test.beforeAll` and closes it in `test.afterAll`. It makes each PDF from a document model with
`applicationHtmlOf` (the view fixtures `viewA1()`, `viewA10()` of `@prb/documents/test-support`,
the standard template, and the JPEG files `J(138, 177, 20480)` and `J(350, 90, 10240)` of
`@prb/files/test-support`). The spec writes a PDF only to `test.info().outputPath(...)` (a folder
that git ignores) when it needs a file.

- [ ] **Step 1: Check the Playwright calls.** Read the type file of `playwright-core` `1.65.1`
      in `node_modules` for `chromium.launch`, `browser.newContext` (`javaScriptEnabled`,
      `offline`), `context.route`, `page.setContent` and `page.pdf`. If a name differs from this
      plan, use the name of the type file and say it in the pull request.
- [ ] **Step 2: Write the failing unit tests** (`chromium-renderer.unit.test.ts`, with a fake
      `launch` that gives a fake browser, context and page that record their calls):
  - `TC-R1-17-21 the renderer uses 1 browser and a new context for each render`: 3 renders (2 of
    them at the same time) call `launch` 1 time and `newContext` 3 times with exactly
    `{ javaScriptEnabled: false, offline: true }`; `page.pdf` gets exactly
    `{ format: 'A4', printBackground: true }`; each context is closed.
  - `TC-R1-17-22 the route aborts each request that is not a data URL`: call the recorded route
    handler with fake routes for `http://127.0.0.1:9/a.png`, `https://x.example/a.css`,
    `file:///etc/passwd` and `data:image/jpeg;base64,AAAA`: `abort` 3 times, `continue` 1 time.
  - `TC-R1-17-21 a slow render gives render_timeout and closes its context`: `timeoutMs: 50` and
    a `setContent` that never ends: `PdfRenderError` with the code `render_timeout`; the context
    is closed; the next render works.
  - `TC-R1-17-56 an error of the browser gives render_failed with no text of it`: `page.pdf`
    throws `new Error('<html>ANANYA documents/drive_a/x</html>')`: the error is a `PdfRenderError`
    with the code and the message `render_failed`; `cause` is `undefined`; `String(error)` and
    `stack` do not contain `ANANYA` or `documents/`.
  - `TC-R1-17-21 a browser that does not start gives renderer_unavailable`: `launch` rejects 2
    times, then works: 2 errors `renderer_unavailable`, then a PDF. `close()` closes the browser;
    a render after it calls `launch` again.
- [ ] **Step 3: Write the failing e2e spec** `apps/portal/e2e/pdf/render.spec.ts`:
  - `TC-R1-17-90 renders Bengali name in PDF` (Review Focus 4: "forms and PDFs show Bengali text
    correctly"; also the spelling variants). 2 PDFs: `viewA10()` in `bn`, and a view in `en` with
    the name `শেখ রহমান` and the father `Sk. Rahaman`. Assert:
    - `pdfText` of the first contains `রাহুল মণ্ডল` and `সুভাষ মণ্ডল`, and of the second
      `শেখ রহমান` and `Sk. Rahaman`, each byte-equal in UTF-8
      (`Buffer.from(text).includes(Buffer.from(value))`; no normalization in the test);
    - `pdfFonts` has a font whose name contains `NotoSansBengali`, and each font is embedded;
    - no entry of `pdfGlyphIds` is `0000` (no `.notdef` glyph);
    - `expect(await pdfPagePng(page, bytes)).toMatchSnapshot('a10-bn-page1.png', { maxDiffPixelRatio: 0.005 })`
      and the same for `sk-en-page1.png`.
  - `TC-R1-17-12 the PDF has the number, the values, the 2 images and A4 pages`: the PDF of
    `viewA1()` in `en`: the text has `WC24000001`, `ANANYA MONDAL`, `SUBHAS MONDAL`,
    `15 June 1995`, the option label of the category `G`, `Kolkata`, `10 March 2024`, and the text
    of each declaration item; `pdfImages` has exactly 2 entries, `138 x 177` and `350 x 90`; each
    page of `pdfPages` is `595 x 842` points (± 1).
  - `TC-R1-17-25 the PDF is in the language of the candidate`: the `bn` PDF has the `bn` labels
    (`আবেদনপত্র`), `কলকাতা`, `১০ মার্চ ২০২৪` and `WC24000002`; the `en` PDF has `Application form`
    and no Bengali digit.
  - `TC-R1-17-26 HTML and SQL characters of a value are text in the PDF`: with `place`
    `<b>x</b><img src=x>` the text has it as typed and `pdfImages` has exactly 2 entries; with
    `place` `x'); drop table application; --` the text has it as typed.
  - `TC-R1-17-22 the renderer makes no network request and runs no script`: start a
    `node:http` server on `127.0.0.1` that counts the requests. Give
    `renderer.render(html)` an HTML that did not pass the check:
    `<img src="http://127.0.0.1:<port>/a.png">`, `<link rel="stylesheet" href="http://127.0.0.1:<port>/a.css">`,
    `<style>@import url(http://127.0.0.1:<port>/b.css);</style>`,
    `<p id="x">before</p><script>document.getElementById('x').textContent='after';fetch('http://127.0.0.1:<port>/c')</script>`.
    The server got 0 requests; the PDF text has `before` and not `after`.
  - `TC-R1-17-23 each font of the PDF is embedded and is a portal font`: the `bn` PDF: each font
    is embedded; the names include a subset of `NotoSansBengali` and of `PublicSans`.
  - `TC-R1-17-24 the PDF has no script, no link, no key and no secret`: `pdfRaw` of the PDF of
    `A1` has none of `/JavaScript`, `/JS`, `/Launch`, `/URI`, `/SubmitForm`, `/EmbeddedFile`,
    `/RichMedia`, `/OpenAction`, `http://`, `https://`, `documents/`, `files/`, `print/`,
    `X-Amz-`, `234567890123`; the values of `/Producer`, `/Creator` and `/Title` do not contain
    `/tmp`, `/app`, `/home`, the host name of the machine (`os.hostname()`) or `ANANYA`. The model
    has no Aadhaar field, so the text `0123` is not checked alone.
  - `TC-R1-17-21 the renderer leaves no page and no process`: after 3 renders and
    `renderer.close()`, a new render works (a new browser), and after the last `close()` the
    browser of the renderer is not connected. The spec lists the files of `os.tmpdir()` whose
    name starts with `playwright` before and after: the count does not grow after `close()`.
- [ ] **Step 4: Run and see the failures.** `pnpm --filter @prb/documents test -- chromium-renderer`
      and `pnpm turbo run build --filter=portal && pnpm --filter portal exec playwright test e2e/pdf --project=chromium`.
      Expected: FAIL, `createChromiumRenderer` is not exported.
- [ ] **Step 5: Commit.** `test(red): TC-R1-17-90, -12, -21, -22, -23, -24, -25, -26 (renderer)`.
- [ ] **Step 6: Write `chromium-renderer.ts`.** Run `pnpm install` (the lockfile has
      `playwright-core@1.65.1` now; `pdfjs-dist` is new).
- [ ] **Step 7: Make the 2 golden PNG files.** Run
      `pnpm --filter portal exec playwright test e2e/pdf --project=chromium --update-snapshots`
      1 time on Linux with the Chromium of `playwright install chromium`. Look at the 2 PNG files:
      the Bengali conjunct `ণ্ড` of `মণ্ডল` is 1 joined form and no empty box shows. Commit them
      with the code. The data is synthetic.
- [ ] **Step 8: Run.** `pnpm --filter @prb/documents test` and the Playwright command of step 4
      without `--update-snapshots`. Expected: PASS.
- [ ] **Step 9: Commit.** `feat(documents): Chromium renderer`.

If the golden PNG differs on the CI runner by more than 0.5 %, do not raise the limit: tell the
lead agent, who takes the PNG of the CI artifact after a check by eye.

---

## Task 7: Job `application-pdf`

**Test cases:** TC-R1-17-12 (the row), TC-R1-17-13 to TC-R1-17-20, TC-R1-17-27, TC-R1-17-28,
TC-R1-17-56, and the PDF parts of TC-R1-17-21, TC-R1-17-55, TC-R1-17-57, TC-R1-17-58.

**Files:**

- Create: `packages/documents/src/jobs/errors.ts`, `queue.ts`, `rows.ts`, `pdf-job.ts`, `index.ts`
- Modify: `packages/files/src/jobs/rows.ts` and `packages/files/src/jobs/index.ts`
  (`readApplicationImages`; `rows.ts` is not exported now: export only the new function and its
  type)
- Modify: `packages/documents/src/test-support/seed.ts` (the seed)
- Create: `packages/documents/test/support/world.ts`, `packages/documents/test/pdf-job.test.ts`,
  `packages/documents/test/job-data.unit.test.ts`
- Modify: `packages/repo-tests/src/application-submit-source.test.ts` (TC-R1-16-08: add
  `'packages/documents/src/jobs/rows.ts'` after `'packages/db/src/schema.ts'` in the list of the
  files with `application_no`; it is a read)

**Interfaces:**

```ts
// packages/files/src/jobs/rows.ts
export interface ApplicationImageRow {
  slot: 'photo' | 'signature';
  objectKey: string;
  sizeBytes: number;
  sha256: string;
  printState: 'none' | 'made' | 'skipped' | 'failed';
  printKey: string | null;
  printSizeBytes: number | null;
  printSha256: string | null;
}
/** The checked photo and signature rows of a candidate (0 to 2 rows). */
export async function readApplicationImages(db: Kysely<unknown>, candidateId: string): Promise<ApplicationImageRow[]>;
// select slot, object_key, size_bytes, sha256, print_state, print_key, print_size_bytes, print_sha256
//   from application_file where candidate_id = ${candidateId} and state = 'checked'
//   and slot in ('photo', 'signature') order by slot

// packages/documents/src/jobs/errors.ts
export type DocumentJobErrorCode = /* the 18 codes of "Fixed values of the tests" */;
/** The message is the code: it never holds a value. */
export class DocumentJobError extends Error { readonly code: DocumentJobErrorCode }
export const PERMANENT_DOCUMENT_ERRORS = [
  'bad_job_data', 'snapshot_unreadable', 'template_not_found', 'print_copy_missing',
  'checksum_mismatch', 'account_not_found',
] as const;
export function isPermanentDocumentError(error: unknown): error is DocumentJobError;

// packages/documents/src/jobs/queue.ts
export interface DocumentJobData { driveCode: string; applicationId: string }
/** Exactly { driveCode, applicationId }: a drive code (^[a-z][a-z0-9_]{0,52}$) and a text of 1 to 19 digits. Else DocumentJobError('bad_job_data'). */
export function parseDocumentJobData(data: unknown): DocumentJobData;
/** jobId `pdf-<driveCode>-<applicationId>` or `confirmation-<driveCode>-<applicationId>`, 5 attempts, exponential backoff from 5000 ms, removeOnComplete { count: 1000 }, removeOnFail false (item gate run 3, G1). */
export function documentJobOptions(job: 'application-pdf' | 'confirmation', data: DocumentJobData): {
  jobId: string; attempts: number; backoff: { type: 'exponential'; delay: number };
  removeOnComplete: { count: number }; removeOnFail: { count: number };
};

// packages/documents/src/jobs/rows.ts (fixed sql templates; each value a parameter)
export interface DocumentApplicationRow {
  id: string;
  applicationNo: string;
  candidateId: string | null;
  state: string | null;
  paymentState: string | null;
  submittedAt: Date | null;
  configVersion: number | null;
  columns: FormColumns;            // of @prb/application
  profileSnapshot: unknown;
  place: string | null;
  declaration: unknown;            // { language } is read from it
  declarations: unknown;
}
export async function readDocumentApplication(db: Kysely<unknown>, applicationId: string): Promise<DocumentApplicationRow | undefined>;
export async function findDocument(db: Kysely<unknown>, applicationId: string, sourceDigest: string): Promise<{ id: string } | undefined>;
/** The id of the new row, or undefined when the row of the digest exists (on conflict do nothing). */
export async function insertDocument(trx: Transaction<unknown>, row: {
  applicationId: string; sourceDigest: string; templateCode: string; templateVersion: number;
  language: 'en' | 'bn'; objectKey: string; sizeBytes: number; sha256: string; madeAt: Date;
}): Promise<string | undefined>;

// packages/documents/src/jobs/pdf-job.ts
export interface PdfJobDeps {
  centralDatabaseUrl: string;
  store: FileStore;                // of @prb/files
  renderer: PdfRenderer;
  logger: AuditLogger;             // of @prb/audit
  /** Tests only. Default LIBRARY. */
  library?: readonly DocumentTemplate[];
  now?: () => Date;
}
export type PdfJobResult = { status: 'made' | 'exists' | 'not_found' | 'not_submitted' };
/** lastAttempt: the processor gives job.attemptsMade + 1 >= (job.opts.attempts ?? 1). */
export async function runApplicationPdf(
  deps: PdfJobDeps,
  data: DocumentJobData,
  run: { jobId: string; lastAttempt: boolean },
): Promise<PdfJobResult>;

// packages/documents/src/test-support/seed.ts
/** Inserts the account, the drive version, the 2 file rows and objects, and the submitted application row of a test (as the superuser; a test setup, no audit row). */
export async function seedSubmittedApplication(world: SeedWorld, options: SeedOptions): Promise<{ applicationId: string; candidateId: string }>;
```

`select` of `readDocumentApplication` (the column names of `apps/api/src/application/application.store.ts`):
`id::text, application_no, candidate_id, state, payment_state, submitted_at, config_version,
dob::text, gender, caste, domicile_state, post, post_preferences, extra_fields, profile_snapshot,
place, declaration, declarations from application where id = ${applicationId}::bigint`.

**The steps of `runApplicationPdf`** (the order is fixed):

1. `parseDocumentJobData(data)`.
2. `openAuditDatabases(deps.centralDatabaseUrl)`; the ref of the drive code. Not in the list or
   not `ready`: `DocumentJobError('drive_not_ready')`. Close the databases in `finally`.
3. `readDocumentApplication`. No row: log `application_pdf_skipped` with `reason: 'not_found'`,
   return `{ status: 'not_found' }`. `submittedAt`, `candidateId`, `configVersion` or `place`
   null: `reason: 'not_submitted'`, return `{ status: 'not_submitted' }`.
4. `readConfigVersion(databases.central, driveCode, configVersion)` of `@prb/drive-config/read`.
   Not `ok`: `config_unreadable`.
5. The profile snapshot: a Zod object with `personal` (`name`, `dateOfBirth`, `fatherName`,
   `motherName`, `gender`, `category`) and `address.permanent.state.code` (other keys pass).
   Not readable, or `gender`, `category` or the state code null: `snapshot_unreadable`.
6. The view: `buildDraftView` of `@prb/application` with `facts` and `rules` of the version,
   `window: 'closed'`, `draft: { version: 1, fieldValues: formValuesOf(rules, columns),
savedSections: <each section ID>, updatedAt: submittedAt, declarations }`,
   `profile: profileFormValues(profileFacts, rules)`, `birthDate`, `files: []`, `applicant` and
   `applicantName` from the snapshot, `submitted: { applicationNo, submittedAt, place }`. It never
   reads the draft and never reads the current profile.
7. The language: `declaration.language` when it is `'en'` or `'bn'`, else `'en'`. The template:
   `findTemplate('application_pdf', facts.templates?.applicationPdf ?? DEFAULT_APPLICATION_PDF_TEMPLATE, deps.library)`.
   None: `template_not_found`.
8. The images: `readApplicationImages(db, candidateId)`. A missing photo or signature row:
   `print_copy_missing`. For each row: `made` gives (`printKey`, `printSizeBytes`, `printSha256`);
   `failed` and `skipped` give `print_copy_missing` (repair 1, DC5); `none` gives the log line
   `application_pdf_waiting` with `errorCode: 'print_copy_not_ready'` and
   `DocumentJobError('print_copy_not_ready')`.
9. `model = documentModelOf(view, language)`; `digest = sourceDigestOf(...)` (P9).
   `findDocument(db, id, digest)` gives a row: log `application_pdf_exists`, return
   `{ status: 'exists' }`. No store call and no render before this point.
10. On 1 connection (`db.connection().execute`): take the advisory lock of P6; in `finally`
    `pg_advisory_unlock` with the same key. Inside the lock:
    1. `findDocument` again: a row gives `exists`.
    2. `store.read(key, size)` for each image. `undefined`: `file_missing`. A SHA-256 (base64)
       that is not the stored one: `checksum_mismatch`. A `FileStorageError`:
       `storage_unavailable`.
    3. `html = applicationHtmlOf(...)`; `bytes = await deps.renderer.render(html)`. A
       `PdfRenderError` gives a `DocumentJobError` with its code. Each other error of the renderer
       gives `render_failed`.
    4. `key = documentKeyOf(driveCode, applicationId, digest)`; `store.put(key, bytes, 'application/pdf')`.
    5. `withAudit(connection, context, (trx) => insertDocument(trx, ...))` with the options
       `objectId: (id) => id` and the context: `actorId: 'documents'`, `actorRole: 'system'`,
       `ip: null`, `device: null`, `requestId: run.jobId`, `action: 'application.pdf_made'`,
       `objectType: 'application_document'`, `newValue: { applicationId, templateCode,
templateVersion, language, sizeBytes }`. An insert that made no row throws an inner error
       that rolls back the audit event; the result is `exists`.
    6. Log `application_pdf_made`; return `{ status: 'made' }`.
11. An error: when it is not the last attempt and not a permanent error, log
    `application_pdf_retry` (level `warn`) with `errorCode`; else log `application_pdf_failed`
    (level `error`). Then throw the `DocumentJobError` (an error that is not one becomes
    `internal_error`; `errorFields` of `@prb/audit` gives the name and the code, never the
    message).

Each log line has only the fields of L9: `event`, `driveCode`, `applicationId`, `jobId`, and when
known `templateCode`, `templateVersion`, `language`, `errorCode`, `errorName`, `reason`.

`test/support/world.ts` (copy the structure of `apps/worker/test/file-print-world.ts`, with no
worker and no Redis): `startAuditWorld()` with `stateA()`, `startObjectStore()`, a `FileStore` of
the file keys and a root store, a log capture (an `AuditLogger` that keeps each call), the audit
baseline, and these helpers: `seed(options)` (calls `seedSubmittedApplication`), `documents(applicationId)`,
`messages(applicationId)`, `events(prefix)`, `changes(table)`, `objectAt(key)`,
`documentObjectCount()` (the objects under `documents/`), `setPrintState(candidateId, slot, state)`,
`setPayment(applicationId, value)`, `setPlace(applicationId, place)`, `expectNoCandidateValue()`.
`afterEach` runs `expectNoCandidateValue()`: no log line and no audit value holds `ANANYA`,
`SUBHAS`, `রাহুল`, `9876610001`, `ananya@example.test`, `WC24000001`, `Kolkata`, `কলকাতা`,
`documents/`, `files/`, `print/`, `X-Amz-`, `%PDF`, `<html`, `data:image`, the store endpoint or a
store key value (TC-R1-17-55).

`seedSubmittedApplication` does these inserts as the superuser with `guardOff`: the account with
`seedCandidateAccount` of `@prb/test-world`; the row of `drive_config_version` for `drive_a`
version `1` from `drives/wbp_cons_2024/v1.json` with `driveCode` `drive_a` and `rules.version`
`drive_a.v1` (the SQL of `seedVersion` in `apps/api/test/drive-list-world.ts`; `options.edit` can
change the file, for example `templates`); the 2 objects and the 2 `application_file` rows (the
SQL of `checkedFile` in `apps/worker/test/file-print-world.ts`; `printState` `made` by default,
with a print object at `print_key`); the `application` row with the values of the option
(`applicationNo`, name, `place`, `language`, `paymentState`, `submittedAt` `T1`,
`state: 'submitted'`, the columns of the form of `A1`, `config_version` `1`, `rules_version`
`drive_a.v1`, a `profile_snapshot` with the shape of `apps/api/src/application/snapshot.ts`).

- [ ] **Step 1: Write the failing tests.**
  - `job-data.unit.test.ts`:
    - `TC-R1-17-57 the job data has exactly a drive code and a number`: valid data parses. Each
      of `applicationId` `'1; drop table application_document'`, `"' or 1=1 --"`, `''`, `1`
      (a number), a text of 20 digits; `driveCode` `"wbp_cons_2024'; --"`, `'../central'`, `''`;
      `null`, `[]`, a missing key: `DocumentJobError` with the code `bad_job_data`.
    - `TC-R1-17-58 an extra key is refused`: `{ driveCode, applicationId, recipient: '9000000000' }`
      and `{ driveCode, applicationId, applicationVersion: 7 }` give `bad_job_data`.
    - `TC-R1-17-54 the job options`: `documentJobOptions('application-pdf', { driveCode: 'drive_a', applicationId: '7' })`
      gives `jobId` `pdf-drive_a-7`, `attempts` `5`, `backoff` `{ type: 'exponential', delay: 5000 }`;
      `'confirmation'` gives `confirmation-drive_a-7`.
  - `pdf-job.test.ts` (real PostgreSQL and SeaweedFS, the fake renderer):
    - `TC-R1-17-12 makes 1 PDF row and 1 object for a submitted application`: `A1`. The result is
      `{ status: 'made' }`. 1 row: `kind` `application_pdf`, `language` `en`, `template_code`
      `application_pdf_standard`, `template_version` `1`, `source_digest` of 64 hex characters,
      `size_bytes` = the length of the object, `sha256` = the base64 SHA-256 of the object. The
      HTML of the fake renderer has `WC24000001`, `ANANYA MONDAL`, `SUBHAS MONDAL`,
      `15 June 1995`, `Kolkata`, `10 March 2024` and each declaration text.
    - `TC-R1-17-13 the PDF comes from the application row and its snapshot`: after the seed,
      change the central account name to `ANANYA MANDAL` and the draft row values (a test
      helper). The HTML has `MONDAL` and no `MANDAL`. The 2 data URLs of the HTML decode to bytes
      with the `print_sha256` of the 2 rows.
    - `TC-R1-17-14 only a submitted application gets a PDF`: an `applicationId` of no row gives
      `{ status: 'not_found' }`; a row with `submitted_at` null (a test insert) gives
      `{ status: 'not_submitted' }`. No row, no object under `documents/`, no audit row, 0 calls
      of the renderer.
    - `TC-R1-17-15 the row records the template version and the digest of its source`: the
      `source_digest` of the row is equal to `sourceDigestOf` of the model, the 2 `print_sha256`
      values, `{ code, version: 1 }` and `en`. With `deps.library` = `[v1, v2]` (a version 2 with
      another CSS) the job makes a second row with `template_version` `2` and another digest; the
      first row and its object do not change.
    - `TC-R1-17-16 a second run makes nothing`: 2 more runs return `{ status: 'exists' }`; the
      store `put` (a spy that wraps the store) and the renderer are not called again; 1 row, 1
      object under `documents/`, 1 audit event `application.pdf_made`.
    - `TC-R1-17-17 2 runs at the same time make 1 row and 1 object`: `Promise.all` of 2 runs with
      the same data, 20 times on new applications: each time 1 result `made` and 1 result
      `exists`, exactly 1 row, exactly 1 new object under `documents/`, 1 audit event; no error;
      no log line with `23505`.
    - `TC-R1-17-18 a changed application gets a new PDF`: after the PDF, `setPlace(id, 'Howrah')`
      (as R1-22 will change the row) and a run: 2 rows with different digests; the HTML of the
      second run has `Howrah`; the first row and its object stay.
    - `TC-R1-17-19 the job waits for the print copy and uses the original after a failed copy`:
      the photo with `print_state` `none`: the run throws `DocumentJobError` with the code
      `print_copy_not_ready`, logs `application_pdf_waiting`, writes no row and calls no render.
      After `setPrintState(..., 'made')` with a print object: `made`, and the data URL has the
      print copy. A photo with `print_state` `failed` (and `skipped`): `made`, and the data URL
      has the bytes of the checked original.
    - `TC-R1-17-20 a store error gives a retry and then 1 PDF`: a store that wraps the real one
      and throws `FileStorageError` for the next 2 `put` calls, then for the next 2 `read` calls:
      4 runs throw `storage_unavailable` with a log line `application_pdf_retry` (with
      `lastAttempt: false`) that has `errorCode` and no host, key or URL; the fifth run gives
      `made`. 1 row. (The objects of the failed `put` calls do not exist.)
    - `TC-R1-17-21 an error of the renderer gives its code`: `failNext(2, new PdfRenderError('render_timeout'))`:
      2 runs throw `render_timeout`, the third gives `made`. `failNext(1, new PdfRenderError('renderer_unavailable'))`
      with `lastAttempt: true`: the error has the code `renderer_unavailable`, the log has
      `application_pdf_failed`, and no row exists.
    - `TC-R1-17-56 an error text of the renderer goes nowhere`: `failNext(1, new Error(html + ' documents/drive_a/abc'))`:
      the thrown error is a `DocumentJobError` with the code and the message `render_failed`;
      its `stack`, its `cause` and each log line have no part of the HTML, no name and no key.
    - `TC-R1-17-27 the object is private and its key has no candidate value`: `object_key`
      matches `^documents/drive_a/[a-z2-7]{26}$` and does not contain the application number or
      the application ID; a `fetch` of `<endpoint>/<bucket>/<key>` with no signature gives `403`;
      a `HeadObject` with the root keys gives `ContentType` `application/pdf`.
    - `TC-R1-17-28 the insert writes the audit event and the trigger row in 1 transaction`: 1
      `audit_event`: `action` `application.pdf_made`, `object_type` `application_document`,
      `object_id` the row `id`, `actor_id` `documents`, `actor_role` `system`, `ip` null,
      `request_id` the job ID, `new_value` exactly `{ applicationId, templateCode: 'application_pdf_standard', templateVersion: 1, language: 'en', sizeBytes }`.
      1 `audit_change` with `table_name` `application_document`, `operation` `INSERT` and the same
      `txid`. `checkAuditChain` of `@prb/audit` passes for the drive database. The audit rows
      hold no name, no place, no number and no key (`expectNoCandidateValue`; the `audit_change`
      row holds `object_key` as a column of the new row: assert that the audit redaction of the
      table is not needed by the owner rule, or mask it; see the note below).
    - `TC-R1-17-57 an ID of the job data is a parameter`: a run with the drive code
      `wbp_si_2024` (not in the registry of the world) throws `drive_not_ready`; a UUID text as
      `applicationId` throws `bad_job_data`; after all runs the tables `application` and
      `application_document` exist with their rows.
    - `TC-R1-17-58 a job of another drive finds no application`: seed a second ready drive
      `drive_b` with no application; a run with `drive_b` and the ID of `A1` gives
      `{ status: 'not_found' }`.
    - `TC-R1-17-55 the log lines of the PDF job have only the permitted fields`: after the tests
      above, each line with an event `application_pdf_*` has only keys of the set `event`,
      `driveCode`, `applicationId`, `jobId`, `templateCode`, `templateVersion`, `language`,
      `errorCode`, `errorName`, `reason` (and the level and message of the logger).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/documents test -- pdf-job job-data`.
      Expected: FAIL, the module `../src/jobs/pdf-job.js` is not found.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-12 to -20, -27, -28, -56, -57, -58 (PDF job)`.
- [ ] **Step 4: Write the code.** If `prb_app` cannot call `pg_advisory_lock` in the test world,
      stop and tell the lead agent (the other way is a unique claim row; it needs a migration
      change).
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter @prb/files test`,
      `pnpm --filter @prb/repo-tests test`. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(documents): job application-pdf`.

**Note on the trigger row.** The trigger `audit_row` copies each column of a new row to
`audit_change.new_row`, so the audit table holds `object_key`, as it holds `object_key` and
`print_key` of `application_file` now (R1-15). The owner rule is about log lines. The test
asserts that no log line has the key, and that the `audit_event` row has no key.

---

## Task 8: Job `confirmation` and the sweep

**Test cases:** TC-R1-17-39 to TC-R1-17-44, TC-R1-17-47, TC-R1-17-48, TC-R1-17-51 to
TC-R1-17-53, TC-R1-17-30 (the sweep function), and the confirmation parts of TC-R1-17-55 and
TC-R1-17-58.

**Files:**

- Create: `packages/documents/src/jobs/confirmation-job.ts`, `sweep-job.ts`
- Modify: `packages/documents/src/jobs/rows.ts`, `index.ts`
- Create: `packages/documents/test/confirmation-messages.unit.test.ts`,
  `packages/documents/test/confirmation-job.test.ts`, `packages/documents/test/sweep-job.test.ts`

**Interfaces:**

```ts
// confirmation-job.ts
import type { EnqueueInput, Notifier } from '@prb/notify';
export const CONFIRMATION_PURPOSE = 'application_confirmation';
/** A UUID text made from sha256('confirmation:<driveCode>:<applicationId>:<channel>'): the first 32 hex characters as 8-4-4-4-12. */
export function confirmationJobId(
  driveCode: string,
  applicationId: string,
  channel: 'sms' | 'email',
): string;
export interface ConfirmationMessage {
  channel: 'sms' | 'email';
  state: 'queued' | 'skipped';
  templateCode: string;
  /** Only for the state 'queued'. */
  input?: EnqueueInput;
}
/** The 2 messages of an application. No candidate name. `driveName` is cut to 200 code points. */
export function confirmationMessagesOf(input: {
  driveCode: string;
  applicationId: string;
  applicationNo: string;
  driveName: string;
  language: 'en' | 'bn';
  mobile: string;
  email: string;
}): ConfirmationMessage[];
export interface ConfirmationJobDeps {
  centralDatabaseUrl: string;
  /** null: the notification settings are not set (DocumentJobError('notify_disabled')). */
  notifier: Notifier | null;
  logger: AuditLogger;
  now?: () => Date;
  /** Tests only: called after each enqueue and after the insert. */
  hooks?: { afterEnqueue?: (channel: 'sms' | 'email') => void; afterInsert?: () => void };
}
export type ConfirmationJobResult = { status: 'queued' | 'exists' | 'not_complete' | 'not_found' };
export async function runConfirmation(
  deps: ConfirmationJobDeps,
  data: DocumentJobData,
  run: { jobId: string; lastAttempt: boolean },
): Promise<ConfirmationJobResult>;

// rows.ts
export async function countMessages(db: Kysely<unknown>, applicationId: string): Promise<number>;
/** The count of the new rows (0 to 2): insert ... on conflict (application_id, kind, channel) do nothing. */
export async function insertMessages(
  trx: Transaction<unknown>,
  applicationId: string,
  rows: readonly {
    channel: 'sms' | 'email';
    state: 'queued' | 'skipped';
    jobId: string | null;
    templateCode: string;
    queuedAt: Date;
  }[],
): Promise<number>;
/** The IDs of the submitted applications with no application_pdf row, oldest first. */
export async function readPdfTodo(db: Kysely<unknown>, limit: number): Promise<string[]>;
/** The IDs of the complete applications with fewer than 2 confirmation rows, oldest first. */
export async function readConfirmationTodo(db: Kysely<unknown>, limit: number): Promise<string[]>;

// sweep-job.ts
export const DOCUMENTS_SWEEP_LIMIT = 500;
/** Each `add` gives true when it added, retried or replaced a job, false when the queue has the job. */
export async function runDocumentsSweep(
  deps: { centralDatabaseUrl: string; logger: AuditLogger; confirmations: boolean },
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
  },
): Promise<{ pdfQueued: number; confirmationQueued: number }>;
```

SQL of the 2 lists:

```sql
-- readPdfTodo
select a.id::text as id from application a
 where a.submitted_at is not null
   and not exists (select 1 from application_document d
                    where d.application_id = a.id and d.kind = 'application_pdf')
 order by a.id limit ${limit}
-- readConfirmationTodo
select a.id::text as id from application a
 where a.submitted_at is not null and a.state = 'submitted'
   and a.payment_state in ('not_required', 'paid')
   and (select count(*) from application_message m
         where m.application_id = a.id and m.kind = 'confirmation') < 2
 order by a.id limit ${limit}
```

**The steps of `runConfirmation`:**

1. `parseDocumentJobData`; the drive ref (`drive_not_ready`).
2. `readDocumentApplication`. No row: log `confirmation_skipped` (`reason: 'not_found'`), return
   `{ status: 'not_found' }`. Not complete (`submittedAt` null, `state` not `'submitted'`, or
   `paymentState` not `'not_required'` and not `'paid'`): log `confirmation_skipped`
   (`reason: 'not_complete'`), return `{ status: 'not_complete' }`. The job reads the row at run
   time; the job data holds no state.
3. `countMessages` is 2: log `confirmation_exists`, return `{ status: 'exists' }`.
4. `deps.notifier` null: `notify_disabled`.
5. `readConfigVersion` (`config_unreadable`) for `facts.names[language]`. The language is
   `declaration.language` (`'en'` or `'bn'`, else `'en'`).
6. `findAccountById(databases.central, candidateId)` of `@prb/accounts`. None:
   `account_not_found`. Use only `mobile` and `email`: the contact at the run time of the job.
7. `confirmationMessagesOf(...)`: the SMS (`application_complete_sms_<language>`, variables
   `{ applicationNo }`); the e-mail (`application_complete_email_<language>`, variables
   `{ applicationNo, driveName }`), or the state `skipped` when the e-mail is `''`. Each `input`
   has `purpose: CONFIRMATION_PURPOSE` and `jobId: confirmationJobId(...)`.
8. For each queued message, SMS first: `deps.notifier.enqueue(input)`, then `hooks.afterEnqueue`.
   The queue does not add a job with an ID that it keeps, and the notification processor refuses
   a second send of a job ID (`notification_log.job_id` is unique). A `NotifyError` gives a
   `DocumentJobError('internal_error')` whose log line has `errorCode` = the code of the
   `NotifyError`.
9. `withAudit(db, context, (trx) => insertMessages(...))` with `action:
'application.confirmation_queued'`, `objectType: 'application_message'`, `objectId:
applicationId`, actor as Task 7, `newValue: { language, channels: [{ channel, state,
templateCode }, ...] }` (no recipient, no job ID, no number). 0 new rows: the inner error
   rolls back the audit event; return `{ status: 'exists' }`. Then `hooks.afterInsert`.
10. Log `confirmation_queued` (fields of L9 only; `templateCode` is not in the line because there
    are 2). Return `{ status: 'queued' }`.
11. Errors as Task 7 step 11, with the events `confirmation_retry` and `confirmation_failed`.

**The steps of `runDocumentsSweep`** (the form of `runPrintSweep` of `@prb/files/jobs`): for each
drive of `openAuditDatabases(...).list()` with a drive code and the state `ready`:
`readPdfTodo(db, 500)` and `add.pdf` for each ID; when `deps.confirmations` is true,
`readConfirmationTodo(db, 500)` and `add.confirmation` for each ID. A drive that fails: 1 line
`documents_sweep_drive_failed`, then the next drive. An `add` that throws: 1 line
`documents_sweep_add_failed` with `driveCode`, `applicationId` and the error fields, then the next
ID. At the end 1 line `documents_sweep_run` with `pdfQueued` and `confirmationQueued`.

The integration tests use a fake notifier (`{ enqueue }` that records each input and returns
`{ jobId: input.jobId }`), and for TC-R1-17-43 and TC-R1-17-44 the real `createNotifier` with a
BullMQ queue on `startOwnRedis()` (add Redis to `test/support/world.ts` for these 2 tests).

- [ ] **Step 1: Write the failing tests.**
  - `confirmation-messages.unit.test.ts`:
    - `TC-R1-17-51 the 2 enqueue inputs of an application`: `A1` (`en`):
      `application_complete_sms_en` to `9876610001` with variables exactly
      `{ applicationNo: 'WC24000001' }`, and `application_complete_email_en` to
      `ananya@example.test` with exactly `{ applicationNo, driveName }`; both have the purpose
      `application_confirmation` and a `jobId` that matches the UUID pattern. `A10` (`bn`): the
      `_bn` codes. `A11` (e-mail `''`): the SMS `queued` and the e-mail `skipped` with no `input`.
      No variable value has `http` or `/`. `checkTemplateUse(TEMPLATES, code, channel, variables)`
      of `@prb/notify` does not throw for each input. A drive name of 250 code points is cut to 200.
    - `TC-R1-17-44 the job ID of a message comes from the drive, the application and the channel`:
      `confirmationJobId('drive_a', '7', 'sms')` gives the same text 2 times, another text for
      `'email'`, for `'8'` and for `'drive_b'`, and it matches the pattern of `processor.ts`.
  - `confirmation-job.test.ts`:
    - `TC-R1-17-39 a complete application gets 1 SMS job and 1 e-mail job`: `A1` with
      `payment_state` `not_required`: the result is `{ status: 'queued' }`; the fake notifier got
      exactly the 2 inputs of TC-R1-17-51; 2 `application_message` rows: (`sms`, `queued`,
      `application_complete_sms_en`, `job_id` = the ID of the input) and (`email`, `queued`,
      `application_complete_email_en`, `job_id`).
    - `TC-R1-17-40 an application that is not complete gets no message`: `payment_state`
      `pending`, `failed`, `refunded` and null: each run gives `{ status: 'not_complete' }`; 0
      calls of the notifier; 0 rows; `readConfirmationTodo` does not list them. After
      `setPayment(id, 'paid')` for the first: `readConfirmationTodo` lists only it, and a run
      gives `queued` with 2 inputs.
    - `TC-R1-17-41 the job reads the row at run time`: seed `A1` as `not_required`, then
      `setPayment(id, 'pending')`, then run with the same job data: `not_complete`, 0 calls, 0
      rows.
    - `TC-R1-17-42 a second run sends nothing`: after TC-R1-17-39, 2 more runs give
      `{ status: 'exists' }`; the notifier has 2 calls in total; 2 rows; no new audit row;
      `readConfirmationTodo` does not list `A1`.
    - `TC-R1-17-43 2 runs at the same time give 1 job for each channel`: the real notifier and
      queue; `Promise.all` of 2 runs, 20 times on new applications: each time the queue
      `notification` has exactly 2 new jobs (the 2 deterministic IDs), 2 rows, 1 audit event; 1
      result `queued` and 1 result `queued` or `exists`; no error; no line with `23505`.
    - `TC-R1-17-44 a stop between 2 steps does not send 2 times`: the real notifier and queue. A
      hook throws 1 time (a) in `afterEnqueue('sms')`, (b) in `afterEnqueue('email')`, (c) in
      `afterInsert`. Each time the first run throws and the second run ends (`queued` for (a) and
      (b), `exists` for (c)); the queue has exactly 1 job for each channel; 2 rows, each `queued`
      row with its `job_id`.
    - `TC-R1-17-47 a candidate with no e-mail gets only the SMS`: `A11`: 1 call (SMS to
      `9876610011`); rows (`sms`, `queued`) and (`email`, `skipped`, `job_id` null,
      `application_complete_email_en`); a second run gives `exists`; `readConfirmationTodo` does
      not list `A11`.
    - `TC-R1-17-48 the messages are in the language of the candidate`: `A10`: the codes
      `application_complete_sms_bn` and `application_complete_email_bn`; the e-mail variable
      `driveName` is the `bn` name of the drive file, byte-equal.
    - `TC-R1-17-52 the recipient is the contact of the account at the run time`: seed `A1`,
      change the mobile of the account to `9876610099` (a test update of `candidate_account`),
      run: the SMS input has the recipient `9876610099`; the `profile_snapshot` of the
      application row does not change.
    - `TC-R1-17-53 the rows write the audit event and the trigger rows`: for `A1`: 1
      `audit_event` `application.confirmation_queued` (`object_type` `application_message`,
      `object_id` the application ID, `actor_id` `documents`, `actor_role` `system`, `ip` null,
      `new_value` exactly `{ language: 'en', channels: [{ channel: 'sms', state: 'queued', templateCode: 'application_complete_sms_en' }, { channel: 'email', state: 'queued', templateCode: 'application_complete_email_en' }] }`)
      and 2 `audit_change` rows (`INSERT`, `application_message`) with the same `txid`. For `A11`
      the second channel has `state: 'skipped'`. The counts of `audit_event` and `audit_change`
      of `prb_central` do not change (owner decision O5 of R1-05). No audit value has a mobile
      number, an e-mail address or the application number.
    - `TC-R1-17-58 a confirmation job of another drive or with a recipient sends nothing`: the
      data with the extra key `recipient` throws `bad_job_data`; `drive_b` with the ID of `A1`
      gives `{ status: 'not_found' }`; 0 calls of the notifier.
    - `TC-R1-17-55 the log lines of the confirmation job have only the permitted fields` (the
      key set of Task 7 plus nothing).
    - A null notifier gives `notify_disabled` and no row.
  - `sweep-job.test.ts`:
    - `TC-R1-17-30 the sweep adds each missing job 1 time`: `A1` and `A11` submitted
      (`not_required`), no row. `runDocumentsSweep` with recording `add` functions that return
      true: `add.pdf` got the 2 IDs and `add.confirmation` got the 2 IDs; the result is
      `{ pdfQueued: 2, confirmationQueued: 2 }`. After the 2 PDF jobs and the 2 confirmation
      jobs run: a second sweep calls no `add` and gives `{ pdfQueued: 0, confirmationQueued: 0 }`.
    - `TC-R1-17-14 the sweep adds no job for a draft`: an `application` row with `submitted_at`
      null and an `application_draft` row: no `add`.
    - `TC-R1-17-40 the sweep adds no confirmation for an application that is not complete`:
      `pending`: `add.pdf` 1 time, `add.confirmation` 0 times.
    - With `confirmations: false`: no `add.confirmation`. An `add` that throws for 1 ID: the
      line `documents_sweep_add_failed`, and the other IDs are added. A drive with the state
      `creating` is not read.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/documents test -- confirmation sweep-job`.
      Expected: FAIL, the modules are not found.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-30, -39 to -44, -47, -48, -51, -52, -53 (confirmation and sweep)`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`. Expected: PASS; line coverage of the
      package 80 % or more (`chromium-renderer.ts` is covered by its unit test with the fake
      launcher).
- [ ] **Step 6: Commit.** `feat(documents): job confirmation and the documents sweep`.

---

## Task 9: Worker wiring and the image

**Test cases:** TC-R1-17-30 (through Redis), TC-R1-17-45, TC-R1-17-46, TC-R1-17-54, the worker
parts of TC-R1-17-39, TC-R1-17-48, TC-R1-17-55, TC-R1-17-57, TC-R1-17-61.

**Files:**

- Modify: `apps/worker/package.json` (dependency `@prb/documents`), `apps/worker/src/queues.ts`,
  `apps/worker/src/config.ts`, `apps/worker/src/worker.ts`
- Create: `apps/worker/src/documents.ts`, `apps/worker/src/processors/documents.processor.ts`
- Modify: `apps/worker/Dockerfile`
- Create: `apps/worker/test/documents-world.ts`, `apps/worker/test/documents.test.ts`,
  `apps/worker/test/documents-config.test.ts`
- Modify: `packages/repo-tests/src/images.test.ts` (1 check of the worker image)

**Interfaces:**

```ts
// queues.ts: QUEUES gets documents: 'documents', documentsSweep: 'documents-sweep'
export const DOCUMENT_JOBS = {
  applicationPdf: 'application-pdf',
  confirmation: 'confirmation',
  sweep: 'documents-sweep',
} as const;
export const DOCUMENTS_SWEEP_INTERVAL_MS = 60_000;

// config.ts: WorkerConfig gets
documents: DocumentsConfig; // loadDocumentsConfig(env) of @prb/documents; in the variablesOf list

// worker.ts: WorkerOptions gets
// Test option: the PDF renderer. Default: the Chromium renderer of the settings.
pdfRenderer?: PdfRenderer;

// processors/documents.processor.ts
export interface DocumentsProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  store: FileStore;
  renderer: PdfRenderer;
  notifier: Notifier | null;
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
  };
}
export function createDocumentsProcessor(
  deps: DocumentsProcessorDeps,
  jobs: readonly string[],
): (job: Job) => Promise<unknown>;

// documents.ts
export interface Documents {
  workers: Worker[];
  queues: Queue[];
  /** Closes the renderer and the notification queue (a renderer of the options stays open). */
  close(): Promise<void>;
  schedule(): Promise<void>;
}
/** null (with the warn line documents_worker_disabled) when config.files is null. */
export function startDocuments(
  config: WorkerConfig,
  options: WorkerOptions,
  context: {
    connection: Redis;
    logger: Logger;
    common: { prefix?: string; telemetry?: BullmqTelemetry };
    store: FileStore;
    templates: TemplateRegistry;
  },
): Documents | null;
```

Rules:

- The processor has the form of `createFilePrintProcessor`: a job name that is not in `jobs`
  throws `Error('unknown_job')`; `application-pdf` calls `runApplicationPdf(deps, parseDocumentJobData(job.data), { jobId: job.id ?? '', lastAttempt })`;
  `confirmation` calls `runConfirmation`; `documents-sweep` calls `runDocumentsSweep` with
  `confirmations: deps.notifier !== null`. An error goes out as `cleanUnrecoverableError(error)`
  when `isPermanentDocumentError(error)`, else as `cleanError(error)`. Thus `failedReason` is a
  code.
- `startDocuments`: 1 `Queue` and 1 `Worker` (concurrency `2`) on `documents`; 1 `Queue` and 1
  `Worker` (concurrency `1`) on `documents-sweep`. The renderer is
  `options.pdfRenderer ?? createChromiumRenderer({ executablePath: config.documents.chromiumPath, timeoutMs: config.documents.renderTimeoutMs })`
  (the browser starts at the first job). The notifier is null when `config.notify` is null; else
  `createNotifier({ queue: { add: (name, data, o) => notificationQueue.add(name, data, o) }, jobKey: config.notify.notifyJobKey, attempts: config.notify.attempts, backoffMs: config.notify.backoffMs, templates: context.templates })`
  with `openNotificationQueue({ connection, ...common })`.
- `add.pdf` and `add.confirmation` (the form of `add` of `startFilePrint`): with
  `documentJobOptions(name, data)`: no job of the ID: `queue.add`, true. A failed job:
  `job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true })`, true. A
  completed job: `job.remove()`, then `queue.add`, true (the application still has no row: for
  example the job ran before the payment was complete). Else false.
- The scheduler: `sweepQueue.upsertJobScheduler(DOCUMENT_JOBS.sweep, { every: DOCUMENTS_SWEEP_INTERVAL_MS }, { name: DOCUMENT_JOBS.sweep, opts: SUMMARY_TEMPLATE_OPTIONS })`
  (1 attempt). Pass `SUMMARY_TEMPLATE_OPTIONS` from `worker.ts` in the context, or export it.
- `worker.ts` changes: the import, `startDocuments(...)` after `startFilePrint(...)` with the
  same store (move the store of `startFilePrint` to a value that both use, or make a second
  store with the same options; keep the change small), the 2 lists `workers` and `queues`,
  `await documents?.schedule()`, `await documents?.close()` in `close`, the job names of
  `DOCUMENT_JOBS` in the telemetry list, and `'documents'` in the kind type of `logFailures`
  (the event `documents_job_failed`).
- `Dockerfile`, stage `run`, before `USER node`:

  ```dockerfile
  RUN apt-get update \
      && apt-get install -y --no-install-recommends chromium \
      && rm -rf /var/lib/apt/lists/*
  ENV PDF_CHROMIUM_PATH=/usr/bin/chromium
  ```

  The image has no font package for the PDF text: the fonts are in the HTML as `data:` URLs.

`documents-world.ts`: copy `file-print-world.ts`. It starts the worker with
`{ prefix, schedule: false, logStream, fileStore, pdfRenderer: createFakeRenderer(), smsAdapter, emailAdapter }`
(the fake SMS adapter and the memory e-mail adapter of `apps/worker/test/notify-world.ts`), seeds
applications with `seedSubmittedApplication`, and has `addSweepJob()`, `addJob(name, data, options)`,
`waitForJob`, `untilIdle()`, `documents(id)`, `messages(id)`, `notificationLog()`.

- [ ] **Step 1: Write the failing tests.**
  - `documents-config.test.ts`: `TC-R1-17-61 the worker loads the renderer settings`:
    `loadWorkerConfig` with the environment of `file-print-world.ts` gives
    `documents: { chromiumPath: undefined, renderTimeoutMs: 30000 }`; with
    `PDF_RENDER_TIMEOUT_MS=abc` it throws `ConfigError` whose `variables` has
    `PDF_RENDER_TIMEOUT_MS` and whose message has no `abc`.
  - `documents.test.ts`:
    - `TC-R1-17-30 1 sweep makes the PDF and the messages of each submitted application`: `A1`
      and `A11` (`not_required`), the 2 queues empty (`obliterate`). `addSweepJob()`, then
      `untilIdle()`: the sweep result is `{ pdfQueued: 2, confirmationQueued: 2 }`; each
      application has 1 `application_document` row and 2 `application_message` rows. A second
      sweep gives `{ pdfQueued: 0, confirmationQueued: 0 }` and adds no job (the job counts of the
      queue `documents` do not change).
    - `TC-R1-17-39 the candidate gets 1 SMS and 1 e-mail with the registered texts`: after the
      sweep for `A1`: the fake SMS adapter has 1 sent message: `to` `+919876610001`,
      `dltTemplateId` `1007000000000000016`, `header` `WBPRBT`, `unicode` false, `text` exactly
      `Your application WC24000001 is complete. Download the application form from the WBPRB portal. - WBPRB`.
      The memory e-mail adapter has 1 message to `ananya@example.test` with the subject
      `WBPRB: application WC24000001 is complete`, a text with `WC24000001` and the `en` drive
      name, no attachment, no `http` and no `X-Amz-`. 2 `notification_log` rows `sent` whose
      `job_id` values are the `job_id` values of the 2 `application_message` rows.
    - `TC-R1-17-48 the Bengali messages are byte-equal to the registered text`: `A10`: the SMS
      has `dltTemplateId` `1007000000000000017`, `unicode` true and the text
      `আপনার আবেদন WC24000002 সম্পূর্ণ হয়েছে। WBPRB পোর্টাল থেকে আবেদনপত্র ডাউনলোড করুন। - WBPRB`
      (compare the UTF-8 bytes); the e-mail has the subject `WBPRB: আবেদন WC24000002 সম্পূর্ণ হয়েছে`.
    - `TC-R1-17-45 a transient send error retries and sends 1 time`: `NOTIFY_BACKOFF_MS` `100`;
      the SMS adapter throws `TransientSendError` for the next 2 calls: 3 calls, 1 sent; the SMS
      `notification_log` row is `sent` with `attempts` `3`; the e-mail has 1 sent message; a
      second confirmation job (add it with a new job ID) gives `exists` and sends nothing.
    - `TC-R1-17-46 a permanent send error is not sent again`: the e-mail adapter throws
      `PermanentSendError` for the next call: 1 call; the e-mail `notification_log` row is
      `failed`; the SMS is sent 1 time; a second confirmation job and 2 sweeps send nothing.
    - `TC-R1-17-54 Redis holds no candidate value`: the worker stopped (start no worker for this
      test; add the 2 jobs of `A1` with `documentJobOptions`, and run 1 confirmation with the
      real notifier of the world): the data of the 2 `documents` jobs is exactly
      `{ driveCode: 'drive_a', applicationId }`; `dumpRedis` of `@prb/testing` has no
      `9876610001`, `ananya@example.test`, `ANANYA`, `WC24000001` or `Kolkata`.
    - `TC-R1-17-57 a bad job fails 1 time with a code`: jobs with the data of TC-R1-17-57 (5
      attempts): each ends `failed` with `attemptsMade` `1` and `failedReason` `bad_job_data`;
      its `stacktrace` has no part of the data. A job with the name `x` fails with `unknown_job`.
    - `TC-R1-17-56 the failed reason of a renderer error is a code`: the fake renderer throws
      `new Error('<html>ANANYA</html>')` for each call, a job with 2 attempts and a backoff of
      `20` ms: `failedReason` `render_failed`; `stacktrace` and each log line have no `ANANYA`
      and no `<html`.
    - `TC-R1-17-55 the worker log has no candidate value, key, link or content`: `LOG_LEVEL`
      `debug`; after the tests above the captured log text and the span attributes of the memory
      telemetry have none of `ANANYA`, `রাহুল`, `SUBHAS`, `9876610001`, `ananya@example.test`,
      `WC24000001`, `Kolkata`, `কলকাতা`, `documents/`, `files/`, `print/`, `X-Amz-`, `%PDF`,
      `<html`, `data:image`, the store endpoint, a setting value of the world or a text of a
      message template. The lines `application_pdf_made` and `confirmation_queued` have
      `driveCode`, `applicationId` and `jobId`.
    - Without the file settings (`config.files` null) the worker starts, writes the warn line
      `documents_worker_disabled`, and has no worker on `documents`.
  - `images.test.ts`: in the worker image, `/usr/bin/chromium --version` gives exit code 0 as
    the user of the image, and the environment has `PDF_CHROMIUM_PATH=/usr/bin/chromium` (use
    the helper of the file that runs a command in an image; the test runs only for the worker
    image, as the other checks of one image do).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter worker test -- documents`. Expected:
      FAIL, `QUEUES.documents` is undefined.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-30, -39, -45, -46, -48, -54, -55, -56, -57, -61 (worker)`.
- [ ] **Step 4: Write the code and the Dockerfile change.**
- [ ] **Step 5: Run.** `pnpm --filter worker test`, `pnpm --filter worker test:timing:ci`,
      `docker build -f apps/worker/Dockerfile -t prb-portal-worker:r1-17 .`, then the image test
      of the README of `packages/repo-tests` for the worker image. Expected: PASS. In the image,
      run 1 render by hand to check L1 in the container:
      `docker run --rm prb-portal-worker:r1-17 node -e "import('@prb/documents').then(async (d) => { const r = d.createChromiumRenderer({ executablePath: process.env.PDF_CHROMIUM_PATH }); const b = await r.render('<p>ok</p>'); await r.close(); console.log(b.length > 100); })"`.
      Expected: `true`. If Chromium does not start as the user `node`, stop and tell the lead
      agent (Open point 2).
- [ ] **Step 6: Commit.** `feat(worker): queues documents and documents-sweep, Chromium in the image`.

---

## Task 10: API download route

**Test cases:** TC-R1-17-31 to TC-R1-17-35, TC-R1-17-60, the route part of TC-R1-17-57.

**Files:**

- Modify: `packages/files/src/store.ts` (`presignGet` option `fileName`),
  `packages/files/test/store-links.unit.test.ts`
- Create: `apps/api/src/application/application-pdf.tokens.ts`,
  `application-document.store.ts`, `application-pdf.service.ts`,
  `application-pdf.controller.ts`, `application-pdf.module.ts`
- Modify: `apps/api/src/groups.ts` (1 import, `ApplicationPdfModule` after
  `ApplicationFilesModule` in the candidate list)
- Create: `apps/api/test/pdf-world.ts`, `apps/api/test/pdf-download.test.ts`

**Interfaces:**

```ts
// packages/files/src/store.ts
/** A GET link for 1 key. attachment: P15. fileName: the name of the download (^[A-Za-z0-9._-]{1,64}$), only with attachment. No call to the store. */
presignGet(
  key: string,
  options?: { attachment?: boolean; fileName?: string },
): Promise<{ url: string; expiresAt: Date }>;
// ResponseContentDisposition: 'attachment' or `attachment; filename="<fileName>"`.
// A fileName that does not match the pattern, or with no attachment: FileStorageError.

// application-pdf.tokens.ts
export const PDF_FILE_STORE = Symbol('PDF_FILE_STORE'); // a FileStoreHolder of this module

// application-document.store.ts (Kysely builder calls with parameters)
// Repair 1 (F15, design §5.1): removed; the service calls readCurrentDocument(db, applicationId)
// of @prb/documents (packages/documents/src/jobs/rows.ts).
export interface DocumentRow { id: string; objectKey: string }
/** The newest application_pdf row of an application (the highest id), or undefined. */
export async function readLatestDocument(db: DriveDb, applicationId: string): Promise<DocumentRow | undefined>;

// application-pdf.service.ts
@Injectable()
export class ApplicationPdfService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(PDF_FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}
  /** The signed link of the PDF of the account of the session. */
  link(req: Request, driveCode: string): Promise<{ url: string }>;
}

// application-pdf.controller.ts
@Controller('candidate/v1/drives/:driveCode/application')
export class ApplicationPdfController {
  @Get('pdf')
  async download(@Req() req: Request, @Res() res: Response, @Param('driveCode') driveCode: string): Promise<void>;
  // @Post('pdf'), @Put('pdf'), @Patch('pdf'), @Delete('pdf'): throw new NotFoundException()
  // (as the other controllers: the guard checks the Origin and the session first).
}
```

**The steps of `link`** (inside `this.drafts.guarded(req, driveCode, ...)`, which gives `401` for
no session, `503 drive_unavailable` and `500` with a log line):

1. `accountId = sessionOf(req).record.accountId` (`apps/api/src/account/request.ts`). The route
   takes no application ID and no account ID: a query text and a body are not read.
2. `db = await this.drafts.driveDb(driveCode)`: `404 drive_not_found`.
3. `application = await readApplication(db, accountId)` of `application.store.ts`. None:
   `CodedHttpException(404, 'application_not_found')`.
4. `document = await readLatestDocument(db, application.id)`. None:
   `CodedHttpException(404, 'pdf_not_ready')`.
5. `signed = await this.files.get().store.presignGet(document.objectKey, { attachment: true, fileName: `${application.applicationNo}.pdf` })`.
   A `FileStorageError` or a `ConfigError`: 1 warn line `application_pdf_storage_unavailable`
   (`accountId`, `driveCode`, the error fields, the names of the bad settings, `requestId`), then
   `CodedHttpException(503, 'storage_unavailable', { retryAfterSeconds: 30 })`. An application
   number that does not match the file name pattern gives the same `503` (it cannot occur with
   `applicationNumberOf`).
6. 1 info line `application_pdf_link_issued` with `accountId`, `driveCode`, `applicationId`,
   `documentId`, `requestId`. No key, no link, no number.
7. Return `{ url }`. The controller sends `res.status(302).setHeader('Location', url).setHeader('Cache-Control', 'no-store').end()`.

The route writes no row; each 302 writes 1 audit event with no data change (P11, owner decision on DC4). If the 2 error codes `application_not_found`
and `pdf_not_ready` are not in the code list of `@prb/http` (search the list that has
`draft_not_found`), add them there.

`pdf-world.ts`: the submit world (`apps/api/test/submit-world.ts`). `submittedCand(c, values)`
makes a candidate, fills the draft and submits (the helpers of `submit.test.ts`).
`seedDocument(w, code, applicationId, bytes)` puts the bytes at a new key `documents/<code>/<26>`
with `rootPut(key, bytes, 'application/pdf')` and inserts the `application_document` row as the
superuser (`guardOff`). `pdf(c, cookie, code, options)` sends `DL` with `redirects(0)`.
`usePdfStore(c, holderValue)` sets the holder of `PDF_FILE_STORE` (`c.app.get(PDF_FILE_STORE, { strict: false })`),
as `setSigningClock` of `files-world.ts` does for `FILE_STORE`.

- [ ] **Step 1: Write the failing tests.**
  - `store-links.unit.test.ts`: `TC-R1-17-31 the link of a download has the file name`:
    `presignGet('documents/drive_a/' + 'a'.repeat(26), { attachment: true, fileName: 'WC24000001.pdf' })`
    gives a URL whose query `response-content-disposition` is `attachment; filename="WC24000001.pdf"`.
    `fileName` `'a"b.pdf'`, `'../x.pdf'`, `''`, a name of 65 characters, and a `fileName` with no
    `attachment`: `FileStorageError`. With no `fileName` the value is `attachment` (the existing
    test stays).
  - `pdf-download.test.ts`:
    - `TC-R1-17-31 the owner gets a redirect to a signed link of the PDF`: `P1` submitted with a
      seeded document (bytes `%PDF-1.4 ... %%EOF`). `DL` gives `302`, an empty body,
      `Cache-Control: no-store`, and a `Location` on the origin of the store. A `fetch` of the
      `Location` gives `200`, `Content-Type` `application/pdf`, `Content-Disposition`
      `attachment; filename="WC24000001.pdf"` (the number of the application of the test), and
      bytes whose base64 SHA-256 is the `sha256` of the row. With 2 rows the link is for the row
      with the highest `id`.
    - `TC-R1-17-32 a caller with no permission gets no PDF`: (a) no cookie and (b) a cookie that
      is not a session: `401` with the body exactly `{ error: 'unauthorized', requestId }` (use
      the body assert of `submit-refusals.test.ts`); (c) `P3` logged in with a submitted
      application and no document, with `?applicationId=<id of the application of P1>&applicationNo=<number of P1>`:
      `404 pdf_not_ready`; after a seeded document for `P3`: `302` whose key is the key of `P3`
      (fetch it and compare the bytes), never the key of `P1`; (d) `P3` on
      `/candidate/v1/drives/xx_2099/application/pdf`: `404 drive_not_found`; (e) a staff session
      cookie of the admin group: `401`. No answer body and no `Location` of `P3` has the number,
      the name or the key of `P1`.
    - `TC-R1-17-33 an application with no PDF gives 404 with a code only`: a candidate with only
      a draft: `404 application_not_found`. A submitted application with no document row:
      `404 pdf_not_ready`. Each body is exactly `{ error, requestId }`; no stack, no key, no
      table name.
    - `TC-R1-17-34 the link has the life of the read links and the route writes no row`:
      `READ_LINK_TTL_SECONDS` `2` (the settings of the holder of the test). `DL` 3 times: each
      `302`. A `fetch` of the first `Location` at once gives `200`; after 3 s it gives `403`. The
      counts of `audit_event` and `audit_change` of the drive database do not change. The API
      log has 3 lines `application_pdf_link_issued`.
    - `TC-R1-17-35 no log line has the link, the key or a candidate value`: `LOG_LEVEL` `debug`;
      after the tests above: the lines `application_pdf_link_issued` have `accountId`,
      `driveCode`, `applicationId`, `documentId` and `requestId`; no line of the log and no span
      attribute has the `Location`, `X-Amz-`, `documents/`, the application number, the name or
      the place (`expectNoFileSecret` of `files-world.ts` plus these texts).
    - `TC-R1-17-57 a drive code with SQL characters gives 404`: `DL` on
      `/candidate/v1/drives/wbp_cons_2024';--/application/pdf` (URL-encoded): `404 drive_not_found`;
      the tables of the drive database exist with their rows.
    - `TC-R1-17-60 a store setting error gives 503 with no detail`: the holder throws
      `new ConfigError(['FILES_S3_BUCKET'])` at `get()`: `503`, the body exactly
      `{ error: 'storage_unavailable', requestId }`, `Retry-After: 30`; no host, port, bucket or
      stack in the answer; 1 line `application_pdf_storage_unavailable`. With the store server
      stopped (`stopStore()`), `DL` still gives `302`: the API makes no call to the store.
    - `POST`, `PUT`, `PATCH` and `DELETE` on the path give `404` with a session and `401` or
      `403` with none (the order of `LoginGuard`).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/files test -- store-links` and
      `pnpm --filter api test -- pdf-download`. Expected: FAIL, `404` for each `DL` (no route).
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-31 to -35, -57, -60 (download)`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/files test`, `pnpm --filter api test`,
      `pnpm --filter @prb/repo-tests test`. Expected: PASS. No new API file has the text
      `application_no` (TC-R1-16-08 lists the files).
- [ ] **Step 6: Commit.** `feat(api): download of the application PDF`.

---

## Task 11: Portal link and the browser tests

**Test cases:** TC-R1-17-36, TC-R1-17-37, TC-R1-17-38.

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json` (the 4 keys `pdf.download`,
  `pdf.note`, `pdf.notReady`, `pdf.unavailable` of "Fixed values"; new keys only)
- Create: `apps/portal/components/apply/preview/pdfLink.ts`,
  `apps/portal/components/apply/preview/ApplicationPdfLink.tsx`
- Modify: `apps/portal/components/apply/preview/SubmittedScreen.tsx` (1 import; 1 line
  `<ApplicationPdfLink lang={lang} driveCode={view.driveCode} />` after `<SubmittedPanel ... />`)
- Create: `apps/portal/test/pdf-link.test.ts`
- Create: `apps/portal/e2e/profile/drives/pdf-world.ts`,
  `apps/portal/e2e/profile/drives/pdf-link.spec.ts`

**Interfaces:**

```ts
// pdfLink.ts (no React)
export function pdfPath(driveCode: string): string; // `/candidate/v1/drives/${driveCode}/application/pdf`
export type PdfAnswer = 'ready' | 'not_ready' | 'unauthorized' | 'unavailable';
/** type 'opaqueredirect': ready. 404: not_ready. 401: unauthorized. Each other answer: unavailable. */
export function pdfAnswerOf(response: { type: string; status: number }): PdfAnswer;
/** The key of the text under the link: the note, or the text of an answer. */
export function pdfNoteKey(
  answer: PdfAnswer | null,
): 'pdf.note' | 'pdf.notReady' | 'pdf.unavailable';

// ApplicationPdfLink.tsx
('use client');
export function ApplicationPdfLink({
  lang,
  driveCode,
}: {
  lang: Lang;
  driveCode: string;
}): ReactElement;
```

The component writes a section `rb-panel` with: a link (`<a href={pdfPath(driveCode)}>` with the
text `pdf.download`, and the attribute `data-ready="true"` after the first effect ran) and a
paragraph with `role="status"` and the text of `pdfNoteKey(answer)`. The click handler:
`event.preventDefault()`; `fetch(href, { redirect: 'manual', credentials: 'same-origin', cache: 'no-store' })`;
`ready`: `window.location.assign(href)` (the answer is an attachment, so the page stays);
`unauthorized`: `window.location.reload()`; else set the answer. A `fetch` that throws gives
`unavailable`. The component puts no HTML text into the page (`dangerouslySetInnerHTML` and
`innerHTML` are not used: TC-R1-16-59 reads this folder) and never holds a signed link (the
answer of the `fetch` is opaque).

`pdf-world.ts` (e2e helpers, Node side; the state values come from `readState()` as in
`submit-world.ts`):

```ts
/** The submit of the draft of W through page.request with the language (200). */
export function submitIn(page: Page, language: 'en' | 'bn'): Promise<void>;
/** Makes the 2 print copies (runPrintCopy of @prb/files/jobs) and the PDF (runApplicationPdf of @prb/documents/jobs, with the Chromium renderer) of the application of the mobile number. */
export function makePdf(mobile: string, code?: string): Promise<void>;
/** The bytes of a Playwright download. */
export function downloadBytes(download: Download): Promise<Buffer>;
```

`makePdf` uses `PRB_E2E_APP_URL` as the central URL, a `FileStore` of the settings
`PRB_E2E_FILES_*` (the root keys), a logger that drops each line, and
`createChromiumRenderer({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined })`,
which it closes at the end. It reads the IDs of the 2 file rows and of the application as the
superuser (`asAdmin` of `submit-world.ts`; export it). Until R1-69 is merged, no helper for
`payment_state` is needed here: the PDF does not wait for the payment.

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/pdf-link.test.ts`:
    - `TC-R1-17-38 each answer of the download route has its page text`:
      `pdfAnswerOf({ type: 'opaqueredirect', status: 0 })` is `ready`; `{ type: 'basic', status: 404 }`
      is `not_ready`; `401` is `unauthorized`; `503`, `500`, `200` and `429` are `unavailable`.
      `pdfNoteKey(null)` is `pdf.note`; `not_ready` gives `pdf.notReady`; `unavailable` gives
      `pdf.unavailable`.
    - `TC-R1-17-38 the 2 translation files have the new keys`: `en.json` and `bn.json` have the
      same key set; both have the 4 keys `pdf.*` and the 5 keys `pdf.form.*` with the values of
      "Fixed values"; no value of these keys has a status number, a code with `_` or the word
      `Error`. `pdfPath('wbp_cons_2024')` is `/candidate/v1/drives/wbp_cons_2024/application/pdf`.
    - With `@testing-library/react`: the component shows the link with the `href` and the note;
      a click with a `fetch` mock that gives `404` shows `The form is not ready yet. Try again in a minute.`
      in the element with `role="status"`; a `fetch` that throws shows the text of
      `pdf.unavailable`.
  - `pdf-link.spec.ts` (project `profile`; `test.setTimeout(120_000)` in each test with axe):
    - `TC-R1-17-36 the candidate downloads the application PDF from the confirmation page`:
      `P1`, the draft `D4` (`draftD4`), the clock `T1`, viewport `1280 x 800`. Submit
      (`submitByRequest`). Open `CONF`. Assert with web-first waits: the link
      `Download the application form (PDF)` is visible and the note
      `The portal makes the form in about a minute after you submit.` is visible. Wait for
      `data-ready="true"` on the link, click it: the status text
      `The form is not ready yet. Try again in a minute.` shows, and the page URL is still
      `CONF`. Then `await makePdf(mobile)`. Click until the download starts:
      `await expect(async () => { const wait = page.waitForEvent('download', { timeout: 3000 }); await link.click(); download = await wait; }).toPass()`.
      The download has the suggested file name `WC24000001.pdf` (the number of the page); its
      bytes start with `%PDF-`; `pdfText` (of `e2e/pdf/pdf-read.ts`) has the application number
      and `ANANYA MONDAL`. `page.content()` before and after the click has no `X-Amz-`.
      `axeViolations` (the helper of `submit-a11y.spec.ts`) gives `[]` in the themes `light`,
      `dark` and `contrast`.
    - `TC-R1-17-36 the Bengali page has the Bengali texts and a Bengali PDF`: a new candidate,
      viewport `390 x 844`, `submitIn(page, 'bn')`, `/bn` + `CONF`: the link text
      `আবেদনপত্র ডাউনলোড করুন (পিডিএফ)` and the note of `pdf.note` in `bn`; after `makePdf` the
      download text has `আবেদনপত্র` (the `bn` label) and the application number in Latin digits.
      axe gives `[]`.
    - `TC-R1-17-37 a browser with no session and another candidate get no PDF`: after
      TC-R1-17-36 (the PDF of `P1` exists): a context with no cookie: `CONF` goes to
      `/log-in?returnTo=...` (the assert of `submit-flow.spec.ts` for a page with no session),
      and `request.get(DL, { maxRedirects: 0 })` gives `401`. A context of a second candidate
      with no application: `DL` gives `404` with `drive_not_found` or `application_not_found`,
      never `302`; no body has the application number of `P1`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal test -- pdf-link` and
      `pnpm turbo run build --filter=portal && pnpm --filter portal exec playwright test e2e/profile/drives/pdf-link.spec.ts --project=profile`.
      Expected: FAIL, the module `pdfLink` is not found; in the browser the link is not on the
      page.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-36, TC-R1-17-37, TC-R1-17-38`.
- [ ] **Step 4: Write the code.** Check the Bengali texts with the `bn` texts of the file (the
      Board reviewer checks each `bn` draft later, as for the other items).
- [ ] **Step 5: Run.** `pnpm --filter portal test`, `pnpm --filter @prb/ui test`, the Playwright
      command of step 2, and the specs that show the confirmation page
      (`submit-flow.spec.ts`, `submit-a11y.spec.ts`, `submit-screens.spec.ts`). If
      `submit-screens.spec.ts` compares the page with a stored size or image, make the baseline
      of the confirmation page again and say it in the pull request. Expected: PASS.
- [ ] **Step 6: Commit.** `feat(portal): download link of the application PDF`.

---

## Task 12: Settings, documents and the gates of the item

**Test cases:** TC-R1-17-59, TC-R1-17-63.

**Files:**

- Modify: `.gitignore` (the lines `*.pdf` and `!docs/**/*.pdf`), `.env.example`
  (`# PDF_CHROMIUM_PATH=/usr/bin/chromium`, `# PDF_RENDER_TIMEOUT_MS=30000`, as comments with
  fake values), `README.md` or the runbook that lists the settings and the queues of the worker
- Create: `packages/repo-tests/src/documents-source.test.ts`

- [ ] **Step 1: Write the failing tests** (`documents-source.test.ts`):
  - `TC-R1-17-59 the repository holds no PDF file`: `git ls-files` (run with
    `execFileSync('git', ['ls-files'], { cwd: repoRoot })`) has no path that ends with `.pdf`
    outside `docs/`; `.gitignore` has the line `*.pdf`; each file under
    `apps/portal/e2e/pdf/render.spec.ts-snapshots/` ends with `.png`. No test file of the item
    calls `writeFile` with a path under the repository for a PDF (the specs use
    `test.info().outputPath` or `os.tmpdir()`): search the test files of
    `packages/documents/test`, `apps/worker/test/documents*.ts`, `apps/api/test/pdf-*.ts` and
    `apps/portal/e2e/**/pdf*` for `.pdf'` and assert that each hit is a file name of a download
    or of `outputPath`.
  - `TC-R1-17-63 no test of the item is skipped`: no file of the list above has `.skip(`,
    `.only(`, `it.todo(`, `test.fixme(` or `test.skip(`. Each of `TC-R1-17-01` to `TC-R1-17-63`
    and `TC-R1-17-90` is the start of the name of 1 test or more in these files (read the files
    and match `/['"`]TC-R1-17-(\d\d)\b/`).
  - `TC-R1-17-63 the SQL of the item is in the files of the plan`: the product files that have
    `application_document` or `application_message` in code are exactly
    `packages/db/src/schema.ts` and `packages/documents/src/jobs/rows.ts` (repair 1, F15: the
    API store `application-document.store.ts` is removed) (use `productSources` and `code` as
    `application-submit-source.test.ts` does; move the 2 helpers to a shared file of
    `packages/repo-tests/src` if they are not exported).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/repo-tests test -- documents-source`.
      Expected: FAIL, `.gitignore` has no line `*.pdf`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-17-59, TC-R1-17-63`.
- [ ] **Step 4: Write the 2 `.gitignore` lines, the `.env.example` lines and the docs.** The
      docs say: the 2 settings; the queues `documents` and `documents-sweep`; the worker role of
      the object storage needs `PutObject` on `documents/*` and `GetObject` on `files/*` and
      `print/*`; the API role signs `GetObject` links for `documents/*`; the PDF comes about 1
      minute after the submit; the confirmation goes out only for a complete application
      (`not_required` after R1-69, `paid` after R1-18).
- [ ] **Step 5: Run the gates of `docs/process/delivery.md` §3.** `pnpm lint`, `pnpm typecheck`,
      `pnpm format:check`, `pnpm test:ci` for the changed packages (`@prb/db`, `@prb/drives`,
      `@prb/notify`, `@prb/files`, `@prb/ui`, `@prb/documents`, `worker`, `api`, `portal`,
      `@prb/repo-tests`), `pnpm --filter worker test:timing:ci`, `pnpm --filter api test:timing:ci`,
      and the 5 commands of the e2e step. Expected: PASS; line coverage of each changed package
      80 % or more; `check.ts` and `render.ts` 95 % or more.
- [ ] **Step 6: Commit.** `docs: settings and operation of the application PDF`.
- [ ] **Step 7: Check the files that this item must not change.**
      `git diff --stat main... -- .github/workflows/ci.yml apps/api/src/application/application-submit.service.ts ROADMAP.md`
      gives no line. `git diff main... -- packages/db/migrations` shows only the new file
      `drive/0015_application_document.sql`. `git diff main... -- packages/ui/i18n` shows only
      added lines. `git diff main... -- apps/portal/components/apply/preview/SubmittedScreen.tsx`
      shows 2 added lines.

---

## Test case index

| Task | Test cases                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------ |
| 1    | -29, -62                                                                                         |
| 2    | -11, -50                                                                                         |
| 3    | -49                                                                                              |
| 4    | -01, -02, -03, -04, -05, -06, -07, -08, -09, -10, -11 (source scan)                              |
| 5    | -61, and parts of -13, -15, -22, -23, -25, -26                                                   |
| 6    | -90, -24, and the PDF parts of -12, -21, -22, -23, -25, -26, -56                                 |
| 7    | -12, -13, -14, -15, -16, -17, -18, -19, -20, -27, -28, -56, and parts of -21, -54, -55, -57, -58 |
| 8    | -39, -40, -41, -42, -43, -44, -47, -48, -51, -52, -53, and parts of -14, -30, -55, -58           |
| 9    | -30, -45, -46, -54, and parts of -39, -48, -55, -56, -57, -61                                    |
| 10   | -31, -32, -33, -34, -35, -60, and the route part of -57                                          |
| 11   | -36, -37, -38                                                                                    |
| 12   | -59, -63                                                                                         |

Each of the 64 cases has an owner task. A case with parts in 2 tasks has a test with its ID in
each task.

## Design conflicts

| No. | Design section                                                                                                                                                                        | Decision of the design                                               | Problem                                                                                                                                                                                                                                               | Proposal                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DC1 | §12.2 rules 1 and 4: "A drive and a stage select a template and can change a copy of it"; "Templates follow the configuration rules: versions, 2-person approval, lock after publish" | A template is configuration data with versions, approval and a lock. | L2, L3 and L5 put the library in the code of `@prb/documents` (a frozen list with an integer version). A drive names a library code only; it cannot change a copy. There is no template table, no approval and no database lock. The editor is R1-30. | Accept for R1-17: a template changes only through a pull request (code review is the approval, the release is the lock). R1-30 adds the table, the drive copy, the 2-person approval and the lock, and keeps `checkTemplate` and `renderTemplate`.                                                                                                                                     |
| DC2 | §12.2 rule 5: "Each document records the template version and the data that made it"                                                                                                  | The document row holds the data.                                     | L5 records the template code, the template version, the language and `source_digest` (a SHA-256 of the document model, the 2 image checksums and the template), not the data. A full copy is a second copy of personal data in the drive database.    | Accept the digest: the data can be made again from the application row, which is locked after the submit, and R1-22 writes old and new values to the audit log. The owner decides if a full copy is necessary (test-designer question Q2).                                                                                                                                             |
| DC3 | §12.3: "The PDF renderers are containers with a headless browser ... More copies start for a bulk job"; "The renderer makes many pages in one render ... and then splits them"        | Separate renderer containers; 1 render for many documents.           | L1 puts Chromium in the worker image (1 browser for the worker process). R1-17 makes 1 PDF for each job. There is no renderer container and no split.                                                                                                 | Accept for the application PDF (1 document for each submit, no bulk). The interface `PdfRenderer` stays, so the admit-card item can add a renderer service and the bulk render with split, after the speed test of §12.6.                                                                                                                                                              |
| DC4 | §14 item 1: "The API logs each action of each user"                                                                                                                                   | Each action has a record in the application log.                     | L7 names a log line for the download, not an audit event. The read link of R1-15 writes no audit event either. The test designer wanted 1 `audit_event` for each link (TC-R1-17-34).                                                                  | Keep the precedent of R1-15 (no audit event for a read; 1 structured log line with the account, the application and the document). If the owner wants the download in the audit log: 1 `withAudit` call with no data change in `link`, about 10 lines. Owner decision of 2026-12-16: (b), 1 audit event for each download (TC-R1-17-65).                                               |
| DC5 | §12.1: "All admit cards and venue documents use the print copies"                                                                                                                     | Printed documents use the print copies.                              | L6 uses the checked original in the application PDF when the print copy failed. §12.1 names the admit cards and the venue documents, not the application PDF, but the test designer read it as a rule for each document (TC-R1-17-19, question Q6).   | Accept L6 for the application PDF: the candidate gets the PDF also when a print copy failed; the original passed the size and type checks of R1-15. The admit-card items must use only print copies. The owner confirms question Q6. **Repair 1 (lead decision 2026-12-16): follow §12.1/§12.3, only print copies; `failed`/`skipped` give the permanent error `print_copy_missing`.** |

The lead agent takes each conflict to the project owner. The plan builds the lead decisions as
written.

## Test-case edits

The lead applies these edits to the test-case file and lists them in the pull request. Each case
keeps its intent.

**Fixed values of the test-case file**

- Tables: `application_document` with `application_version`, `lang`, `template_sha256`,
  `render_data`, `render_data_sha256`, `html_sha256`, `state`, `error_code` -> the columns of L5
  (`source_digest`, `language`; no version, no state). `application_message` with `lang`,
  `reason`, `notification_job_id` -> `state`, `job_id`. Central `document_template` -> no table
  (library in code).
- Jobs: queue `document-render` / job ID `pdf-<driveCode>-<applicationId>-v<version>` / data with
  `applicationVersion` -> queue `documents`, job ID `pdf-<driveCode>-<applicationId>`, data
  `{ driveCode, applicationId }`. Queue `application-confirm`, job `confirm`, ID
  `confirm-<driveCode>-<applicationId>` -> queue `documents`, job `confirmation`, ID
  `confirmation-<driveCode>-<applicationId>`. Sweep `document-sweep` -> `documents-sweep`. Audit
  actors `document-render`, `application-confirm` -> `documents`.
- Download: `200` with `{ url, expiresInSeconds }` -> `302` with `Location`; `409
document_not_ready` -> `404 pdf_not_ready`.
- SMS: codes `application_confirmed_sms_*`, DLT IDs `...021` and `...022`, variables
  `applicationNo`, `driveShortName` -> codes `application_complete_sms_*`, DLT IDs
  `1007000000000000016` and `1007000000000000017`, variable `applicationNo` only, the texts of
  this plan. E-mail: codes `application_confirmed_email_*` with `candidateName` -> codes
  `application_complete_email_*` with `applicationNo` and `driveName`.
- Drive names: the key `shortName` -> no key.
- The application ID is a number text (`bigint`), not a UUID. The image placeholder is
  `{{image photo}}`, not `{{photo}}`. `type` of a template -> `kind`.
- World: "the renderer container" -> the fake renderer in the groups `apps`; a real Chromium in
  the group `e2e`.

**Cases**

- TC-R1-17-01: `type` -> `kind`.
- TC-R1-17-03: list `education` with `level`, `year` -> the lists of the field list
  (`declarations` with `text`; `sections` with `rows`). Add: 1 block of a list field of the item
  is valid (P4).
- TC-R1-17-04: add `{{photo}}` and `{{image name}}` -> `not_an_image`.
- TC-R1-17-06: "An image only comes from an image field (`{{photo}}`, `{{signature}}`)" ->
  `{{image photo}}`, `{{image signature}}`. Add: `url(data:...)` in the CSS is valid (L3).
- TC-R1-17-08: optional field `husband_name` -> `mother_name`. "`photo` that is not a JPEG data
  value" -> bytes that are not a JPEG.
- TC-R1-17-10: integration, central table `document_template` with trigger and grants -> unit:
  the library of `@prb/documents` (version `1`, frozen, `validateLibrary`, `findTemplate` gives
  the highest version, each text passes `checkTemplate`, the same placeholders in `en` and `bn`).
- TC-R1-17-11: key `documents.applicationPdf.template { code, version }` ->
  `templates.applicationPdf: '<code>'`. (d) `unknown_template_version`, (e) version type cases and
  (f) `template_type_mismatch` -> a wrong type gives `invalid_value`, an unknown key gives
  `unknown_key`.
- TC-R1-17-12: "the submit adds the job" -> the sweep adds the job. Row columns -> L5. Date
  `15/06/1995` -> `15 June 1995` (the format of the confirmation page). The text, image and A4
  checks of the PDF -> level e2e (`apps/portal/e2e/pdf/render.spec.ts`); the row and HTML checks
  stay integration with the fake renderer.
- TC-R1-17-13: "`render_data` is equal to the values of the row" -> the HTML that the job gives
  to the renderer has the values of the row and its snapshot. "Replace the photo ... in a new
  draft of another drive" -> a change of the central account name and of the draft row.
- TC-R1-17-14: "a job with the `id` of the draft row" -> a job with an ID of no application row
  (`not_found`) and a row with `submitted_at` null (`not_submitted`).
- TC-R1-17-15: `render_data_sha256`, `template_sha256`, `html_sha256` -> `source_digest` (P9).
  "After the change to version `2`: no new row" -> a run with a library version `2` makes a
  second row with `template_version` `2`; the first row stays (L6: a new PDF when the digest
  differs).
- TC-R1-17-16: action `application.document_made` -> `application.pdf_made`.
- TC-R1-17-17: "2 worker processes" -> 2 calls of `runApplicationPdf` at the same time. "1 object
  under the prefix of the application" -> exactly 1 new object under `documents/<drive>/` (P6).
- TC-R1-17-18: `application_version` `2` and job `...-v2` -> a change of `place` in the row and a
  second run; 2 rows with 2 digests; `DL` gives the row with the highest `id`.
- TC-R1-17-19: `failed`: "1 row `state` `failed`, `error_code` `print_copy_missing` ... The
  original upload never goes into a PDF" -> the PDF is made with the checked original (L6, P8).
  `none`: log `document_waiting` -> `application_pdf_waiting`, error `print_copy_not_ready`.
- TC-R1-17-20: log `document_retry` -> `application_pdf_retry`. "A storage proxy" -> a store
  wrapper that throws `FileStorageError`.
- TC-R1-17-21: "a test hook makes the renderer hang", "the renderer container is stopped" -> the
  fake renderer throws `PdfRenderError`, and the unit test of the Chromium renderer has the
  timeout. "1 row `failed`" -> a failed job with `failedReason` `renderer_unavailable`, no row.
  The temp folder and process check -> the e2e spec.
- TC-R1-17-22, TC-R1-17-23, TC-R1-17-24, TC-R1-17-25, TC-R1-17-26: level integration -> e2e group
  for each check that reads a real PDF; the HTML checks stay unit. TC-R1-17-23: "Start the
  renderer with 1 font file removed" -> `fontFaceCss` with a folder that has no font file.
  TC-R1-17-24: "no `0123` of the Aadhaar" is removed (the model has no Aadhaar field; 4 digits
  alone can be in a year or a number). TC-R1-17-25: `lang` -> `language`.
- TC-R1-17-27: key `^documents/wbp_cons_2024/<uuid>/application-pdf-v1-[0-9a-f]{32}\.pdf$` ->
  `^documents/<driveCode>/[a-z2-7]{26}$` (L5).
- TC-R1-17-28: action `application.document_made`, actor `document-render`, `new_value`
  `{ applicationId, applicationVersion, templateCode, templateVersion, sha256 }` ->
  `application.pdf_made`, `documents`, `{ applicationId, templateCode, templateVersion, language,
sizeBytes }`. The part `application.document_failed` is removed (P7).
- TC-R1-17-29: `prb_app` `SELECT`, `INSERT`, `UPDATE` -> `SELECT`, `INSERT`. `document_template`
  is removed. "The update of a `made` row fails (trigger `document_made_locked`)" -> each update
  fails with `42501`.
- TC-R1-17-30: "Advance the sweep clock by 60 s" -> add 1 sweep job.
- TC-R1-17-31: `200` with a JSON body -> `302` with `Location`. The file name stays
  `WC24000001.pdf` (P10).
- TC-R1-17-32: (c) "if `P3` has no PDF: `404` `application_not_found`" -> `404 pdf_not_ready`
  when `P3` has a submitted application and no PDF; `application_not_found` when `P3` has no
  submitted application.
- TC-R1-17-33: `409 document_not_ready` -> `404 pdf_not_ready`. The case "a `failed` PDF" -> a
  submitted application with no document row.
- TC-R1-17-34: "3 different `url` values" is removed (the signing date has whole seconds, so 2
  links of the same second are equal). "3 `audit_event` rows `application.document_link_issued`"
  -> 3 audit events `application.pdf_downloaded`, 0 `audit_change` rows and 3 log lines `application_pdf_link_issued` (P11, owner decision on DC4).
- TC-R1-17-35: line `document_link_issued` -> `application_pdf_link_issued`; add the field
  `applicationId`.
- TC-R1-17-36: "Before: the text `We are making your application PDF...` and no link" -> the link
  and the note show always; a click before the PDF exists shows
  `The form is not ready yet. Try again in a minute.` Link text `Download application (PDF)` ->
  `Download the application form (PDF)`. "the render worker paused ... Resume the worker" -> the
  test calls the job functions with a real Chromium (`makePdf`).
- TC-R1-17-37: "open a signed link of `A1` that is 61 s old" is removed from the e2e case (the
  life of a link is TC-R1-17-34).
- TC-R1-17-38: `409` -> `404`; the `200` answer -> an opaque redirect; texts of this plan.
- TC-R1-17-39: SMS text and e-mail text -> the texts of this plan (no drive name in the SMS, no
  candidate name in the e-mail). "just submitted" -> after 1 sweep.
- TC-R1-17-40: "writes the outbox row (as R1-18 will)" is removed; the sweep finds the paid
  application.
- TC-R1-17-42: "Process the outbox row of `A1` again (R1-04 worker)" is removed.
- TC-R1-17-44: the 3 stop points -> (a) after the SMS enqueue, (b) after the e-mail enqueue, (c)
  after the insert of the rows (L6: enqueue first, then the rows). The notify job ID is a UUID
  made from `sha256('confirmation:<drive>:<applicationId>:<channel>')`.
- TC-R1-17-47: the e-mail row `skipped` with `reason` `no_email` -> `state` `skipped`, `job_id`
  null (no column `reason`).
- TC-R1-17-48: the Bengali SMS text -> the text of this plan. "the text has `রাহুল মণ্ডল`" is
  removed (no name in the e-mail). "Both rows have `lang` `bn`" -> both rows have a `_bn`
  template code.
- TC-R1-17-49: variables `applicationNo` and `driveShortName` -> `applicationNo` only.
- TC-R1-17-50: the key `shortName` with its limits -> the drive file has no key `shortName` (it
  gives `unknown_key`); the 30-character limit of an SMS variable is in TC-R1-17-49.
- TC-R1-17-51: template codes -> `application_complete_*`.
- TC-R1-17-53: "1 `audit_event` for each row ... (and 1 update when the job ID is set)" -> 1
  `audit_event` `application.confirmation_queued` for the 2 rows of 1 transaction and 2
  `audit_change` inserts; no update. `new_value` -> `{ language, channels }`. No action
  `application.confirmation_skipped`.
- TC-R1-17-54: queue names and data -> this plan.
- TC-R1-17-55: line names `document_*` -> `application_pdf_*`; `document_failed` only for a last
  attempt.
- TC-R1-17-57: `invalid_job_data` -> `bad_job_data`. "a UUID of no row" -> a number of no row
  (`not_found`); a UUID text is `bad_job_data`.
- TC-R1-17-58: "a render job with `applicationVersion` `7` -> `version_mismatch`" -> the extra key
  `applicationVersion` gives `bad_job_data`.
- TC-R1-17-60: "the storage stopped -> `503`" -> a settings or signing error gives `503
storage_unavailable`; with the storage stopped the route still gives `302` (it makes no call to
  the store).
- TC-R1-17-61: `PDF_RENDER_CONCURRENCY` is removed (P14). Add `PDF_CHROMIUM_PATH`.
- TC-R1-17-62: `document_template` is removed.
- TC-R1-17-90: level integration -> e2e group (`apps/portal/e2e/pdf/render.spec.ts`, Playwright
  project `chromium`). "Read the glyph IDs" -> the 4-hex-digit glyph IDs of the inflated content
  streams; none is `0000`.
