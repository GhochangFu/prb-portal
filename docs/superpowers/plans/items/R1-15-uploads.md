# R1-15 Photo, Signature and Documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A candidate with a draft crops the photo and the signature in the browser, sends each
file directly to the object storage with a signed link, and the API checks and records the file.
The worker makes a print copy of the photo and of the signature. The rules (type, KB limits, pixel
size) come from the drive configuration. This item has no final submit, no PDF, no payment, no
virus scan and no deletion of a storage object.

**Architecture:** The item has 8 parts.

- **Drive file format (L1).** `@prb/rules`: optional `contentTypes`, `minKb`, `maxKb` on each
  entry of `rules.documents`. `@prb/drives`: optional top-level key `uploads`; `facts.uploads` with
  frozen legacy defaults. `formatVersion` stays 1. The canonical text is made from the keys of the
  file as written (`canonicalText(parsed.root)` in `loader.ts`), so a file with no `uploads` keeps
  its text and its hash.
- **`@prb/application`.** `uploadSlotsOf`; the draft view `DV` gets `uploads` and `files`.
- **Drive migration `0008_application_file.sql`** and the table type in `packages/db/src/schema.ts`.
- **`@prb/files` (new package, `packages/files`, L2).** Entry `./pure` (safe for the browser): type
  sniff, JPEG size reader, PDF check, limit check, codes. Entry `.`: all of `./pure`, the settings
  parser, the key maker, the S3 store. Entry `./jobs`: the print copy encoder and the 2 job
  functions of the worker. Entry `./test-support`: the makers of the test files.
- **`@prb/http` and `@prb/ui`.** 8 error codes, the body of `file_invalid`; the texts `upload.*`;
  3 optional props of `FileUpload`.
- **`apps/api`, candidate group.** `ApplicationFilesModule` in `apps/api/src/application/`: 3
  routes behind `LoginGuard`, the store of `application_file`, the file store holder, the producer
  of the queue `file-print`.
- **`apps/worker`.** The queues `file-print` and `file-print-sweep`, the processor
  `file-print.processor.ts`.
- **`apps/portal`.** The upload step `?section=uploads` of `/drives/<code>/apply` and
  `/bn/drives/<code>/apply`, the crop dialog, the browser encoder, the CSP.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, NestJS, Kysely, PostgreSQL 16,
Redis 7, BullMQ, Next.js (App Router), React, Zod, Vitest with V8 coverage, supertest,
Testcontainers (PostgreSQL, Redis, SeaweedFS), Playwright with `@axe-core/playwright`. New outside
dependencies: `@aws-sdk/client-s3` `3.1179.0` (the pinned version of `@prb/audit`),
`@aws-sdk/s3-request-presigner` `3.1179.0`, `jpeg-js` (pure JavaScript, L6), and `sharp` as a
`devDependency` of `@prb/files` only (planner decision P14).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §12.1 (also §6.2, §8.1, §8.2,
§8.4, §14, §15, §16, §16.1, §17.1). Test cases:
`docs/superpowers/plans/items/R1-15-uploads.test-cases.md` (70 cases, TC-R1-15-01 to TC-R1-15-70).
The row of a test case is the source of each test: its Given, When and Then. This plan gives the
task, the file and the assertions that shape the code. The section "Test cases that change" of
this plan wins over the row where they differ.

**Branch:** `item/R1-15-uploads` from `main` (`docs/process/delivery.md` §2 step 3), unless the
lead agent gives another branch.

**Before each command:** `export PATH=/opt/node24/bin:$PATH`. Docker must work: the integration
tests start PostgreSQL, Redis and SeaweedFS with Testcontainers.

---

## Lead decisions

These are decisions of the lead agent for R1-15. They are not owner decisions.

| No. | Decision (short form; the lead text is the source)                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Optional key `uploads` in the drive file (`photo`, `signature`, `documents`); optional `contentTypes`, `minKb`, `maxKb` on each `rules.documents` entry. Frozen legacy defaults. `formatVersion` 1. The 4 published v1 files keep their canonical text and hash. No new drive file version.                       |
| L2  | New package `@prb/files`: settings parser, S3 client with presigned PUT and GET, bounded read, type sniff, JPEG SOF reader, PDF check, limit check, key maker. `packages/config` does not change. The signing clock is the real time, separate from the service clock, and a test can set it.                     |
| L3  | Drive migration `0008_application_file.sql`: table `application_file`, checks, partial unique index on (`candidate_id`, `slot`) where `state = 'checked'`, grants `select`, `insert`, `update` to `prb_app`. The runner adds the audit triggers. Kysely type in `packages/db/src/schema.ts`.                      |
| L4  | API module in `apps/api/src/application/`, in the candidate group. 3 routes. The confirm adds 1 to the draft `version` in the transaction of the file row and the audit event. The rate limit counts rows of `application_file` (no Redis). `DV` gets `uploads` and `files`.                                      |
| L5  | After the confirm commits, the API adds the BullMQ job `print-copy` (queue `file-print`, job ID `print-<driveCode>-<fileId>`, data `{driveCode, fileId}`, 5 attempts, exponential backoff 5 s). A failed add logs `print_job_not_queued`; the confirm gives `200`. Sweep `file-print-sweep`, 60 s.                |
| L6  | Print copy with `jpeg-js` (no native dependency in a product image). The pixel size of the drive rule, 3 channels, no EXIF, no ICC, at most 25600 bytes (photo) and 10240 bytes (signature), the highest quality of 85, 80, 75, 70, 65, 60, 55, 50 that fits.                                                     |
| L7  | Portal upload step in `apps/portal/components/apply/` with `FileUpload` of `@prb/ui`, a crop dialog, the browser encoder (qualities 0.92 down to 0.3, a bisect in a gap), upload with `XMLHttpRequest`, "Try again", 1 request at a time, no "Remove". Texts only in `packages/ui/i18n`. CSP: the storage origin. |
| L8  | Dev stack: bucket `prb-dev` of `infra/dev/docker-compose.yml`; CORS; `.env.example` with fake values; README.                                                                                                                                                                                                     |
| L9  | Tests use `startObjectStore` of `@prb/testing`, real PostgreSQL and Redis. `.github/workflows/ci.yml` does not change.                                                                                                                                                                                            |
| L10 | No object key, no signed link, no file bytes and no sha256 in a log line or a span.                                                                                                                                                                                                                               |
| L11 | Not in scope: final submit and lock (R1-16), PDF (R1-17), payment, virus scan, deletion of storage objects.                                                                                                                                                                                                       |
| L12 | Do not change: `.github/workflows/ci.yml`, `packages/config`, `apps/console`, the R1-06 account behaviour, the published drive files.                                                                                                                                                                             |

## Planner decisions

The lead agent can change one. Then the lead agent tells the test designer.

| No. | Decision and cause                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | `uploadSlotsOf` is in `@prb/application` (L2 allows it). It calls `evaluateCandidate(rules, 'draft', values)` of `@prb/drives` and reads `requiredDocuments`. So the item has no condition code of its own.                                                                                                                                                                                                                                                                                                                                             |
| P2  | The engine codes stay: a reserved ID gives `reserved_id` with `{ id }` (not `reserved`). A repeated content type gives the new code `duplicate`. The section ID `uploads` is reserved by the loader of `@prb/drives`, because the portal uses `?section=uploads`.                                                                                                                                                                                                                                                                                       |
| P3  | The ID of a document follows `otherId` of `@prb/rules` (`^[A-Za-z][A-Za-z0-9_]{0,63}$`); the engine allows capital letters. So a slot is `photo`, `signature` or `document.<id>` with that pattern, and the API accepts a document slot only when the ID is in the configuration of the draft.                                                                                                                                                                                                                                                          |
| P4  | A document entry with only `minKb` or only `maxKb` is checked against the document default of the same file. `@prb/rules` reports `min_above_max` when both keys are there; `@prb/drives` reports it when 1 key is there (TC-R1-15-04 (c)). No double error.                                                                                                                                                                                                                                                                                            |
| P5  | A JPEG whose SOF width or height is above 16384 px is `unreadable` for each slot (TC-R1-15-24 `BOMB`), before the pixel rule. The JPEG size reader needs `FFD8` at the start, a SOF0, SOF1 or SOF2 segment and `FFD9` as the last 2 bytes (TC-R1-15-55 `TRUNC`).                                                                                                                                                                                                                                                                                        |
| P6  | The file check of a confirm has this order: object missing (`file_missing`), size not equal to the declared size (`size_mismatch`), limits of the slot (`too_small`, `too_large`), checksum (`checksum_mismatch`), type from the bytes (`wrong_type`), readable (`unreadable`), pixel size (`wrong_dimensions`).                                                                                                                                                                                                                                        |
| P7  | `ApplicationDraftService` gets 1 public method `contextOf(req, driveCode)` (the drive, the drive database, the account, the draft row, the drive at the version of the draft, the window, the profile values). `read`, `save` and the file service use it. The R1-14 tests stay green with no change of their assertions, except the 2 new parts of `DV`.                                                                                                                                                                                               |
| P8  | The file store of the API is a holder (`FileStoreHolder`, as `DriveConnectionsHolder`): it reads `loadFilesConfig(process.env)` at the first use. A test gets it with `app.get(FILE_STORE, { strict: false })` and calls `use(store)` to give a store with its own signing clock. No file of `apps/*/src` calls `use(` (repo test, Task 15). Missing settings give `503` `storage_unavailable` and 1 log line with the names of the settings.                                                                                                           |
| P9  | `AccountRuntime` gets 1 read-only field `queue: { prefix?: string; telemetry?: BullmqTelemetry }` (the values that `openAccountRuntime` already gives to the notification queue). The producer of `file-print` uses `runtime.queueRedis` and this field. No account behaviour changes. This is the only change of `apps/api/src/account`.                                                                                                                                                                                                               |
| P10 | The 2 files with SQL for `application_file`: `apps/api/src/application/file.store.ts` (Kysely builder) and `packages/files/src/jobs/rows.ts` (fixed `sql` templates with parameters, as `@prb/summary`). `bumpDraftVersion` is in `draft.store.ts`, the only file with SQL for `application_draft`.                                                                                                                                                                                                                                                     |
| P11 | The worker has `files: FilesConfig \| null` in its settings. `null` when `FILES_S3_BUCKET` is not set: no print worker, 1 warn line `file_print_worker_disabled` (as the notification worker). So the worker tests of other items need no new setting.                                                                                                                                                                                                                                                                                                  |
| P12 | A print job of a row that is not `checked` sets `print_state` `skipped`. This is a data change, so it writes the audit event `application.file_print_copy_skipped` with `new_value` `{ "reason": <reason> }` (a 6th action; the test-case file lists 5).                                                                                                                                                                                                                                                                                                |
| P13 | `FileUpload` of `@prb/ui` gets 3 optional props with the old behaviour as default: `removable?: boolean` (default `true`; `false` shows no "Remove"), `onRetry?: () => void` (shows the button `upload.tryAgain` in the state `error`), `preview?: ReactNode` (in place of the icon). Cause: L7 (no "Remove", "Try again", preview). The gallery pages do not change.                                                                                                                                                                                   |
| P14 | `jpeg-js` cannot write a progressive or a CMYK JPEG, a PNG, a GIF or a WebP. The test files of the test-case file need them. `packages/files/src/test-support/` makes them at test time with `sharp` (`devDependency` of `@prb/files` only; prebuilt binary, no compile). No product file imports `sharp` or `@prb/files/test-support` (repo test, Task 15). If the lead refuses `sharp`: the alternative is hand-built byte fixtures in the test-support code.                                                                                         |
| P15 | Read link of a document: the signed GET has `response-content-disposition=attachment`. A browser does not show an uploaded PDF in the storage origin. A photo and a signature have no such parameter (the preview needs them inline).                                                                                                                                                                                                                                                                                                                   |
| P16 | `startObjectStore` of `@prb/testing` gets 1 optional argument `{ hostPort?: number }` and the result gets `filesBucket` (`prb-files-test`) and `filesKeys` (identity `prb-files-app`, actions `Read:prb-files-test` and `Write:prb-files-test` only). The test-case file proposes `prb-files-<run>`; each test file starts its own store, so a fixed name is safe. The portal e2e needs a fixed port, because the portal server reads the storage origin at its start.                                                                                  |
| P17 | Until R1-16 there is no step after the upload step. "Save and continue" with each required file `checked` shows the success notice `upload.stepDone` and stays on the step. R1-16 changes the target to the preview.                                                                                                                                                                                                                                                                                                                                    |
| P18 | Log events (L10): `file_link_issued` (`accountId`, `driveCode`, `slot`, `uploadId`, `requestId`), `file_checked` (+ `result` `added` or `unchanged`), `file_refused` (+ `code`), `file_storage_unavailable` (+ `errorFields(error)`), `print_job_not_queued` (+ `fileId`, `errorFields`), and in the worker `print_copy_made`, `print_copy_exists`, `print_copy_skipped` (+ `reason`), `print_copy_failed` (+ `code`), each with `driveCode`, `slot`, `fileId`, `jobId`. No line has a key, a link, a checksum, a file name or the message of an error. |
| P19 | Line coverage: 95 % for `@prb/rules` (the setting that exists) and for `@prb/files` entry `./pure`; 80 % for each other changed package.                                                                                                                                                                                                                                                                                                                                                                                                                |

## Test cases that change

The lead agent tells the test designer. The intent of each test case stays.

- **TC-R1-15-03 (n):** the code is `reserved_id` with `{ "id": "uploads" }` (P2).
- **TC-R1-15-04 (b):** the code `duplicate` is new, at `rules.documents[3].contentTypes[1]`.
- **TC-R1-15-06 (a):** `compareDriveConfigs` gives exactly 3 changes: `rules.version`,
  `uploads.photo.maxKb` (from `50` to `60`) and `version` (a v2 file has `version` 2).
  `describeConfigChanges` hides `version` and `rules.version` and gives exactly 1 change, in the
  section `form`. **(b):** the item of the change is `document msp_cert` (the R1-29 form);
  `labelsOf` of `@prb/drive-config` gives the label "MSP certificate" for that ID, and the console
  shows it. `apps/console` does not change (L12).
- **TC-R1-15-24:** `BOMB` is `unreadable` because of P5.
- **TC-R1-15-49:** 1 audit row `application.file_print_copy_skipped` for `U1` (P12).
- **TC-R1-15-68:** after the second press, the notice `upload.stepDone` shows (P17). "The next
  step opens" comes with R1-16.
- **Test data `S`:** the bucket name is `prb-files-test` (P16).

## Shared files changed (each change is small)

| File                                                                                    | Change                                                                              | Task   |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------ |
| `packages/rules/src/schema.ts`, `types.ts`, `limits.ts`, `index.ts`                     | 3 optional keys of a document; `UPLOAD_LIMITS`                                      | 1      |
| `packages/drives/src/facts.ts`, `types.ts`, `loader.ts`, `index.ts`                     | key `uploads`; `facts.uploads`; `compare-view.ts`: `uploads` is in section `form`   | 1      |
| `packages/application/src/view*.ts`, `index.ts`, `form.ts`                              | `uploads`, `files`; `uploadSlotsOf`                                                 | 2      |
| `packages/db/src/schema.ts`; tests that list the drive migrations                       | `ApplicationFileTable`; add `0008_application_file`                                 | 3      |
| `packages/testing/src/object-store.ts`                                                  | P16                                                                                 | 5      |
| `packages/http/src/error.filter.ts`                                                     | 8 codes; `code` and `params` of `file_invalid`; `storage_unavailable` in `KEPT_503` | 6      |
| `packages/ui/i18n/en.json`, `bn.json`; `src/form/FileUpload.tsx`                        | new keys `upload.*`; P13                                                            | 6      |
| `apps/api/src/groups.ts`, `apps/api/package.json`                                       | `ApplicationFilesModule`; `@prb/files`                                              | 7      |
| `apps/api/src/account/account.runtime.ts`                                               | P9 (1 field)                                                                        | 8      |
| `apps/api/src/application/application-draft.service.ts`, `.module.ts`, `draft.store.ts` | P7; exports; `bumpDraftVersion`; the view reads the files                           | 7, 8   |
| `apps/api/test/account-routes.test.ts`                                                  | the 3 new routes in `ALL_ROUTES` (TC-R1-06-58)                                      | 7 to 9 |
| R1-14 tests that compare the whole `DV`                                                 | add `uploads` and `files`                                                           | 2, 7   |
| `apps/worker/src/config.ts`, `queues.ts`, `worker.ts`, `package.json`                   | P11; 2 queues; the processor; `@prb/files`                                          | 11     |
| `apps/portal/proxy.ts` and its byte copy `apps/ui-gallery/proxy.ts`                     | the storage origin in `connect-src` and `img-src`                                   | 14     |
| `apps/portal/lib/candidate-api.client.ts`, `drive-paths.ts`, `package.json`             | the 3 calls; `uploads` step; `@prb/files`                                           | 13, 14 |
| `apps/portal/e2e/profile/services.ts`, `proxy.ts`, `playwright.config.ts`               | the object store on a fixed port; the settings `FILES_*`                            | 14     |
| `packages/repo-tests/src/application-draft-source.test.ts`                              | the folders stay; no new exception                                                  | 15     |
| `infra/dev/docker-compose.yml`, `.env.example`, `README.md`                             | CORS, settings, steps                                                               | 4, 15  |

Not changed: `.github/workflows/ci.yml`, `packages/config`, `apps/console`, `apps/api/src/app.factory.ts`,
`main.ts`, `drives/*/v1.json`, `drives/*/v1.report.json`, the publish code of `@prb/drive-config`.

## Test case → task

| Test cases (TC-R1-15-)                                     | Task | Test files                                                                                                                                          | CI group      |
| ---------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 01, 02, 03, 04, 06                                         | 1    | `packages/rules/test/document-limits.unit.test.ts`, `packages/drives/test/uploads.unit.test.ts`, `packages/drive-config/test/uploads-check.test.ts` | `apps`, `db`  |
| 05                                                         | 2    | `packages/application/test/uploads.unit.test.ts`                                                                                                    | `apps`        |
| 44                                                         | 3    | `packages/db/test/application-file-migration.test.ts`                                                                                               | `db`          |
| 43, 54, 55, 56                                             | 4    | `packages/files/test/config.unit.test.ts`, `sniff.unit.test.ts`, `jpeg-size.unit.test.ts`, `check.unit.test.ts`                                     | `apps`        |
| (parts `(store)` of 18, 19, 38)                            | 5    | `packages/files/test/store.test.ts`                                                                                                                 | `apps`        |
| 59                                                         | 6    | `packages/ui/test/upload-i18n.test.ts`, the `SafeErrorFilter` test file, `FileUpload` test file                                                     | `apps`        |
| 07, 08, 09, 10, 12, 13, 15, 18, 19, 36                     | 7    | `apps/api/test/files-link.test.ts`, `files-link-limits.test.ts`                                                                                     | `apps`        |
| 11, 14, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 42, 47 | 8    | `apps/api/test/files-confirm.test.ts`, `files-confirm-checks.test.ts`                                                                               | `apps`        |
| 16, 17, 31, 32, 33, 34, 35, 37, 38, 39, 40                 | 9    | `apps/api/test/files-read.test.ts`, `files-replace.test.ts`, `files-access.test.ts`                                                                 | `apps`        |
| (parts `(encoder)` of 45, 46, 52)                          | 10   | `packages/files/test/print-copy.unit.test.ts`                                                                                                       | `apps`        |
| 45, 46, 48, 49, 50, 52, 53                                 | 11   | `apps/worker/test/file-print.test.ts`, `file-print-config.test.ts`                                                                                  | `apps`        |
| 41, 51                                                     | 12   | `apps/api/test/e2e/files-flow.e2e.test.ts`                                                                                                          | `apps`        |
| 57, 58                                                     | 13   | `apps/portal/test/upload-encode.test.ts`, `upload-source.test.ts`, `upload-api.test.ts`                                                             | `apps`        |
| 60, 61, 62, 63, 64, 65, 68, 69, 70                         | 14   | `apps/portal/e2e/profile/drives/upload-*.spec.ts`, `apps/portal/test/proxy-csp.test.ts`                                                             | `e2e`, `apps` |
| 66, 67                                                     | 15   | `apps/portal/e2e/profile/drives/upload-bengali.spec.ts`, `upload-a11y.spec.ts`, `packages/repo-tests/src/uploads-source.test.ts`                    | `e2e`, `apps` |

Count: 5 + 1 + 1 + 4 + 0 + 1 + 10 + 15 + 11 + 0 + 7 + 2 + 2 + 9 + 2 = 70. Each test case has exactly
1 owner task. The name of each test starts with its ID. A part in another task is 1 more `it` with
the same ID and the text in brackets. No test case is without a task.

**CI groups (L9).** `test (db)` runs `@prb/db`, `@prb/summary`, `@prb/drive-config`. `test (apps)`
runs each other package (also the new `@prb/files`, by the filter of the workflow). `test (e2e)`
runs Playwright. Testcontainers work in these groups now: `startObjectStore` runs in
`test (audit)` (`packages/audit/test/*`) and in `test (apps)` (`apps/worker/test/audit-jobs.test.ts`,
`apps/api/test/profile-secrets.test.ts`); the portal e2e starts PostgreSQL and Redis containers in
`test (e2e)`. New in `test (e2e)`: the SeaweedFS image. Each API test file starts 1 object store;
keep the API files to the 7 files of the table (the `apps` group has a limit of 30 min).

## Task order and parallel work

```
Wave 1 (parallel):  Task 1 → Task 2      Task 3      Task 4 → Task 5      Task 6
Wave 2:             Task 7 (after 2, 3, 5, 6) → Task 8 → Task 9      Task 10 (after 4)
Wave 3:             Task 11 (after 3, 5, 10) → Task 12 (after 9, 11)
Wave 4:             Task 13 (after 4, 6) → Task 14 (after 9, 13) → Task 15
```

Each task is 1 `test(red)` commit and then 1 code commit (Task 1 has 2 pairs). Run
`pnpm exec prettier --write` on each changed file before each commit. End each commit message with
the attribution lines of the session.

## Global Constraints

From the build plan. Each task obeys them.

- TypeScript, ES modules (relative imports with `.js`). ESLint `strictTypeChecked`. No `any`, no
  `eslint-disable`, no `nosemgrep`.
- One NestJS code base with the groups `candidate` and `admin` (§5.1). `ApplicationFilesModule` is
  only in `GROUP_MODULES.candidate`.
- A module never reads the tables of another module (§5.1). SQL for `application_file` is only in
  the 2 files of P10. No file of this item has the text `candidate_account`, `candidate_profile`,
  `drive_database` or `drive_config_version`.
- Rules are data, not code (§8.2). No product file of the item has a drive code or a document ID.
  The limits come from `facts.uploads` and `rules.documents`. The legacy defaults are 1 frozen
  constant in `packages/drives/src/uploads.ts`.
- No dynamic SQL from user input (§16). Each query is a Kysely builder call or a fixed `sql`
  template with parameters. No `sql.raw(`, `sql.lit(`, `sql.id(`, `sql.ref(`, `sql.table(`.
- Each endpoint checks the login and the permission on the server (§16). `LoginGuard` denies by
  default. No route of this item has `@Public()`. The account ID comes only from the session. No
  route has an account ID or an object key.
- Every data change writes to the audit log (§14): each insert and update of `application_file`
  and the version change of the draft are in `withAudit` on the drive database.
- Error responses show no technical detail (§16). A storage error gives `503`
  `storage_unavailable` and a log line with `errorFields(error)` only.
- No secret in code, logs or test fixtures. The S3 keys come only from settings. `.env.example`
  has fake values. Test data is synthetic: no photo of a real person, no test file in git.
- The service time comes only from `runtime.now()`. No `new Date()` with no argument and no
  `Date.now()` in `apps/api/src/application` or `apps/portal/components/apply` (the R1-14 repo test
  checks these folders). The signing clock is in `@prb/files` (L2).
- No object key, no signed link, no file bytes and no sha256 in a log line or a span (L10).
- The item has no call that removes a storage object (`DeleteObject`, `DeleteObjects`) (L11, Q5).
- Tests use real PostgreSQL, Redis and SeaweedFS in test containers. No test is skipped.
- All text of a screen comes from `packages/ui/i18n/*.json`, from the answer of the API (labels of
  the configuration), or from a format function of `@prb/ui`. `bn.json` has each key of `en.json`.
  The Bengali texts are drafts for the Bengali reader of the Board.
- 1 KB is 1024 bytes (Q1, lead decision L1).

## Review Focus

No Review Focus line of the build plan names R1-15. 2 lines apply through the test cases. They are
copied here with the test steps that pin them.

- **Line 3.** "Someone changes data with direct SQL, not through the API. Expected: the audit
  trigger records the change with the database user, and the hash chain check still passes."
  Test steps: Task 3 (`audit_trigger_problems()` gives no row for `application_file`; an insert as
  `prb_migrator` gives 1 `audit_change` row with `db_user` `prb_migrator`), Task 12 (TC-R1-15-41:
  the chain check of the drive passes after the link, the confirm and the print copy).
- **Line 4 (the part for forms).** "Names in Bengali ... forms and PDFs show Bengali text
  correctly." Test steps: Task 6 (TC-R1-15-59), Task 15 (TC-R1-15-66).

## Conventions of the tests

- **Test files.** `@prb/files/test-support` exports `J`, `JP`, `JX`, `JC`, `JI`, `PNG`, `GIF`,
  `WEBP`, `SVG`, `HTML`, `ZIP`, `PDF`, `TRUNC`, `BOMB`, `NOSOF`, `F1`, `F2` and `sha(bytes)` as the
  test-case file names them. Each maker gives a `Uint8Array` of exactly `n` bytes (Task 4).
- **API world.** `useFilesWorld()` of `apps/api/test/files-world.ts` (Task 7). It wraps
  `useDraftWorld()` of `draft-world.ts` and uses its `T1`, `setClock`, `cand`, `withDraft`,
  `testDrive`, `saveSection`, `readDraft`, `driveEvents`, `driveChanges`, `expectNothingWritten`,
  `P1`, `P4`, `P7`, `SVC_N`, `EDU_W`. **After each change of the service clock, log in again.**
  It adds: 1 `startObjectStore()` for the test file, the settings `FILES_S3_*` in `process.env`
  (restored after the file), `SVC_MSP`, the drives `t_upload_2024`, `t_sign_old_2024`,
  `t_docs_2024` (through `testDrive(w, code, edit)`), and the helpers `link(c, cookie, code, slot,
file, headers?)`, `putFile(L, bytes, headers?)` (a `fetch` `PUT`), `confirm(c, cookie, code,
uploadId, version)`, `up(c, cookie, code, slot, file)`, `readLink(c, cookie, code, slot)`,
  `rootPut(key, bytes, contentType)` (the root keys of the store), `fileRows(code, accountId)`
  (as `prb_migrator`), `printJobs()` (the jobs of the queue `file-print` with the prefix of the
  world), `setSigningClock(c, now)` (P8), `stopStore()` and `startStore()`.
- Before each test the world removes each `application_file` row of each drive database (as the
  superuser with `pg.guardOff`, a test reset) and empties the queue `file-print`.
- **Log check.** `files-world.ts` registers an `afterEach` that runs `expectNoFileSecret(lines,
spans)` on the log lines and the spans of the test (TC-R1-15-17): no text `files/`, `print/`,
  `X-Amz-`, no host of the store followed by a path, no `sha256` value of the test, no 16 bytes of a
  test file (as base64 and as hex).
- **E2E world.** `apps/portal/e2e/profile/drives/upload-world.ts` extends `apply-world.ts` with
  `uploadStep(page, code, lang?)`, `pngFile(w, h)`, `pdfFile(n)`, `fileRows(code)`.

---

## Task 1: Drive file format: document limits (`@prb/rules`) and `uploads` (`@prb/drives`)

**Depends on:** nothing. **Parallel with:** Tasks 3, 4, 6. **Test cases:** TC-R1-15-01, -02, -03,
-04, -06.

**Files:**

- Modify: `packages/rules/src/schema.ts`, `types.ts`, `limits.ts`, `index.ts`
- Create: `packages/drives/src/uploads.ts`; Modify: `packages/drives/src/facts.ts`, `types.ts`,
  `loader.ts`, `compare-view.ts`, `index.ts`
- Create (tests): `packages/rules/test/document-limits.unit.test.ts`,
  `packages/drives/test/uploads.unit.test.ts`, `packages/drives/test/support/upload-drives.ts`
  (makes `t_upload_2024` v1 and v2, `t_sign_old_2024`, `t_docs_2024` from
  `drives/wbp_cons_2024/v1.json`), `packages/drive-config/test/uploads-check.test.ts`

**Interfaces (exact):**

```ts
// packages/rules/src/limits.ts
export const UPLOAD_LIMITS = {
  minKb: 1,
  maxKb: 2048,
  minPx: 32,
  maxPx: 2000,
  imageTypes: ['image/jpeg'],
  documentTypes: ['application/pdf', 'image/jpeg'],
} as const;

// packages/rules/src/types.ts
export interface DocumentConfig {
  id: string;
  label: LocalText;
  requiredIf?: Condition;
  contentTypes?: string[]; // 1 to 2 entries of UPLOAD_LIMITS.documentTypes, no repeat
  minKb?: number; // integer 1 to 2048
  maxKb?: number; // integer 1 to 2048, not below minKb
}

// packages/drives/src/types.ts
export interface ImageUploadRule {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number;
  heightPx: number;
}
export interface DocumentUploadRule {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
}
export interface UploadFacts {
  photo: ImageUploadRule;
  signature: ImageUploadRule;
  documents: DocumentUploadRule;
}
// DriveFacts gets: uploads: UploadFacts;

// packages/drives/src/uploads.ts
export const LEGACY_UPLOADS: UploadFacts; // deep frozen; the values of TC-R1-15-01
export function checkUploads(root: JsonObject, errors: ErrorList): UploadFacts | null;
export function documentUploadRule(
  uploads: UploadFacts,
  document: DocumentConfig,
): DocumentUploadRule;
```

- [ ] **Step 1 (red, `@prb/rules`).** `document-limits.unit.test.ts`, with `parseRuleConfig` on the
      rules of `t_docs_2024`:
  - `TC-R1-15-04 (rules) accepts the 3 keys`: `ok`; `config.documents[3]` has `contentTypes`
    `['application/pdf','image/jpeg']`, `minKb` 50, `maxKb` 500; the 3 other documents have none of
    the 3 keys.
  - `TC-R1-15-04 (rules) refuses a bad document limit`: (a) `documents[3].contentTypes[0]`
    `not_in_list` `{ allowed: ['application/pdf','image/jpeg'] }`; (b)
    `documents[3].contentTypes[1]` `duplicate`; (d) `documents[3].maxPages` `unknown_key`; (e)
    `documents[3].id` `invalid_value`; (f) the reference error of the engine for `zz_unknown`;
    `contentTypes` `[]` gives `below_min` `{ min: 1 }`; `minKb` `0` gives `below_min` `{ min: 1 }`;
    `maxKb` `2049` gives `above_max` `{ max: 2048 }`; `minKb` `10.5` and `"10"` give
    `invalid_value`; `minKb` 400 with `maxKb` 300 gives `documents[3]` `min_above_max`.
- [ ] **Step 2.** Run `pnpm --filter @prb/rules exec vitest run test/document-limits.unit.test.ts`.
      Expected: FAIL (`unknown_key` for `contentTypes`). Commit: `test(red): TC-R1-15-04 (rules)`.
- [ ] **Step 3 (green).** `DOCUMENT_KEYS` gets the 3 keys. `checkDocuments` checks them: a list
      first (`invalid_value` when not a list), then each entry, then the integers, then the range,
      then `min_above_max` only when both keys are valid. The clean copy keeps the 3 keys only when
      the file has them. Export `UPLOAD_LIMITS`.
- [ ] **Step 4.** Run `pnpm --filter @prb/rules test` (coverage 95 %) and
      `pnpm --filter @prb/rules test:browser`. Expected: PASS. Commit:
      `feat(rules): type and size limits of a document (R1-15)`.
- [ ] **Step 5 (red, `@prb/drives` and `@prb/drive-config`).** Before the change, record in the test
      the `contentHash` of the 4 files as fixed text (read them from `drive-config check` output on
      `main`; they are also in `drives/<code>/v1.report.json`). Tests in `uploads.unit.test.ts`:
  - `TC-R1-15-01 the 4 published files keep their text and hash and get the legacy defaults`: for
    each of `kp_si_2023`, `kp_cons_2024`, `wbp_si_2024`, `wbp_cons_2024`: `loadDriveConfig(bytes,
'<code>/v1.json')` is `ok`; `contentHash` is the recorded text; `canonicalText` is
    `canonicalText(JSON.parse(file))` and has no text `"uploads"`; `facts.uploads` is
    `toStrictEqual` the object of the test case; `Object.isFrozen` is true for `LEGACY_UPLOADS`,
    its 3 parts and its 3 lists.
  - `TC-R1-15-02 a file with uploads gives its limits in bytes`: the 3 Then parts; the hash of
    `t_upload_2024` is not the hash of the same file without `uploads`.
  - `TC-R1-15-03 refuses a bad uploads key`: (a) to (n) with exactly 1 error each, the paths, codes
    and params of the test case, with `reserved_id` `{ id: 'uploads' }` for (n); no `params` value
    has more than 64 characters; (o), (p), (q) are `ok`.
  - `TC-R1-15-04 a document has its own limits or the default`: `documentUploadRule` gives
    102400 to 307200 bytes and `['application/pdf']` for the 3 first documents, and
    `['application/pdf','image/jpeg']`, 51200 to 512000 for `exsm_cert`; (a), (b), (d), (e), (f)
    come through at `rules.documents[3]...`; (c) `rules.documents[3]` `min_above_max` (P4).
  - `TC-R1-15-06 the compare view shows a change of a limit`: the assertions of "Test cases that
    change"; (c) each published file with itself: `identical` true.
  - `packages/drive-config/test/uploads-check.test.ts`:
    `TC-R1-15-01 (check) drive-config check passes and the reports stay the same`: `runCheck` on
    each `drives/<code>/v1.json` gives exit code 0; the output is the bytes of `v1.report.json`
    without the last new line. `TC-R1-15-03 (check) drive-config check refuses a bad uploads key`:
    a temporary copy with `photo.minKb` 0 gives exit code 2 and the error in the report.
- [ ] **Step 6.** Run `pnpm --filter @prb/drives exec vitest run test/uploads.unit.test.ts`.
      Expected: FAIL (`facts.uploads` is `undefined`; `uploads` is `unknown_key`). Commit:
      `test(red): TC-R1-15-01, TC-R1-15-02, TC-R1-15-03, TC-R1-15-04, TC-R1-15-06`.
- [ ] **Step 7 (green).** `ROOT_KEYS` of `facts.ts` gets `uploads`. `checkUploads`: no key gives
      `LEGACY_UPLOADS`; `null` or not an object gives `uploads` `invalid_value`; keys `photo`,
      `signature`, `documents` are required (`missing`), each with exact keys (`unknown_key`);
      integers (`invalid_value`), then `below_min` / `above_max` with `UPLOAD_LIMITS`, then
      `min_above_max` at the part; `contentTypes`: `below_min` `{ min: 1 }`, `not_in_list` with
      `allowed`, `duplicate`. Bytes = KB × 1024. `checkFacts` puts the result in `facts.uploads`.
      `loader.ts` after `checkRules`: for each document with 1 of `minKb`, `maxKb`, compare with
      the default of the file (P4); a section with the ID `uploads` gives
      `rules.form.sections[i].id` `reserved_id`. `compare-view.ts`: `isUnder(path, 'uploads')` is
      section `form`. Do not change `canonicalText` or `loadText`.
- [ ] **Step 8.** Run `pnpm --filter @prb/drives test`, `pnpm --filter @prb/drives test:browser`,
      `pnpm --filter @prb/drive-config test`, `pnpm --filter @prb/eligibility test`,
      `pnpm --filter @prb/application test`. Expected: PASS (tests that build a `DriveFacts` by hand
      add `uploads: LEGACY_UPLOADS`). Commit: `feat(drives): upload rules of a drive (R1-15)`.

## Task 2: `@prb/application`: the slots and the 2 new parts of the view

**Depends on:** Task 1. **Test cases:** TC-R1-15-05.

**Files:**

- Create: `packages/application/src/uploads.ts`, `test/uploads.unit.test.ts`
- Modify: `src/view-types.ts`, `view.ts`, `view-schema.ts`, `form.ts`, `index.ts`,
  `test/view.unit.test.ts` (the 2 new parts)

**Interfaces (exact):**

```ts
// view-types.ts (entry ./form)
export interface SlotLimits {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number | null; // null for a document
  heightPx: number | null;
}
export interface UploadSlot {
  slot: string; // 'photo' | 'signature' | `document.${id}`
  kind: 'photo' | 'signature' | 'document';
  label: { en: string; bn: string };
  limits: SlotLimits;
}
export interface DraftFile {
  slot: string;
  label: { en: string; bn: string };
  required: true;
  state: 'missing' | 'checked';
  sizeBytes: number | null;
  contentType: string | null;
  checkedAt: string | null; // ISO
  limits: SlotLimits;
}
// DraftView gets: uploads: UploadFacts (a plain copy); files: DraftFile[];

// uploads.ts
export const PHOTO_LABEL = { en: 'Photograph', bn: 'ছবি' } as const;
export const SIGNATURE_LABEL = { en: 'Signature', bn: 'স্বাক্ষর' } as const;
/** photo, signature, then the required documents in configuration order. */
export function uploadSlotsOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): UploadSlot[];
/** 'photo' | 'signature' | { documentId } | null (not the form of a slot). */
export function parseSlot(slot: string): 'photo' | 'signature' | { documentId: string } | null;

// view.ts: buildDraftView input gets
//   files: readonly { slot: string; sizeBytes: number; contentType: string; checkedAt: Date }[];
```

- [ ] **Step 1 (red).** `uploads.unit.test.ts`:
  - `TC-R1-15-05 the slots follow the saved values`: (a) to (f) of the test case: the slot names in
    order, the 2 fixed labels, the labels of the configuration, the `limits` of each slot
    (`exsm_cert` with its own limits, `widthPx` and `heightPx` `null` for a document).
  - `TC-R1-15-40 (view) the view has files and no key`: `buildDraftView` with 1 file for `photo`
    and 1 file for a slot that is not required: `files` has `photo` `checked` with `sizeBytes`,
    `contentType`, `checkedAt`; `signature` `missing` with 3 `null`; the other slot is not in the
    list; each item has exactly the 8 keys; `uploads` equals `facts.uploads`.
  - `TC-R1-15-40 (schema) parseDraftView keeps uploads and files`, and gives `null` for a view
    with `files[0].state` `x`.
- [ ] **Step 2.** Run `pnpm --filter @prb/application exec vitest run test/uploads.unit.test.ts`.
      Expected: FAIL (`uploadSlotsOf` is not exported). Commit: `test(red): TC-R1-15-05`.
- [ ] **Step 3 (green).** `uploadSlotsOf`: `evaluateCandidate(rules, 'draft', values)
.requiredDocuments` gives the IDs; `documentUploadRule` gives the limits. `buildDraftView`
      calls it with the `effective` values and joins the files by `slot`. `parseSlot` uses the
      pattern of P3. The entry `./form` exports only types and `parseSlot`.
- [ ] **Step 4.** Run `pnpm --filter @prb/application test` (coverage 95 %). Expected: PASS.
      Commit: `feat(application): upload slots and files of the draft view (R1-15)`.

## Task 3: Drive migration `0008_application_file.sql`

**Depends on:** nothing. **Test cases:** TC-R1-15-44.

**Files:**

- Create: `packages/db/migrations/drive/0008_application_file.sql`,
  `packages/db/test/application-file-migration.test.ts`
- Modify: `packages/db/src/schema.ts`; each test that lists the drive migration files (Grep
  `'0007_application_draft'`): add `0008_application_file` after it in each **drive** list.

**Interfaces (exact):**

```sql
-- R1-15 (lead decision L3): 1 row for each upload link of a candidate. The runner adds the
-- triggers audit_row (argument id), audit_truncate and audit_delete_guard after this file.
create table application_file (
  id               bigint      generated always as identity,
  candidate_id     text        not null,
  upload_id        text        not null,
  slot             text        not null,
  object_key       text        not null,
  content_type     text        not null,
  size_bytes       integer     not null,
  sha256           text        not null,
  config_version   integer     not null,
  state            text        not null default 'pending',
  refusal_code     text,
  issued_at        timestamptz not null,
  checked_at       timestamptz,
  print_key        text,
  print_size_bytes integer,
  print_sha256     text,
  print_state      text        not null default 'none',
  constraint application_file_pkey primary key (id),
  constraint application_file_upload_id_key unique (upload_id),
  constraint application_file_object_key_key unique (object_key),
  constraint application_file_print_key_key unique (print_key),
  constraint application_file_candidate_id_check check (candidate_id <> ''),
  constraint application_file_upload_id_check check (upload_id ~ '^[a-z2-7]{26}$'),
  constraint application_file_slot_check
    check (slot ~ '^(photo|signature|document\.[A-Za-z][A-Za-z0-9_]{0,63})$'),
  constraint application_file_object_key_check check (object_key ~ '^files/[a-z0-9_]+/[a-z2-7]{26}$'),
  constraint application_file_content_type_check check (content_type in ('image/jpeg', 'application/pdf')),
  constraint application_file_size_bytes_check check (size_bytes between 1 and 2097152),
  constraint application_file_sha256_check check (sha256 ~ '^[A-Za-z0-9+/]{43}=$'),
  constraint application_file_config_version_check check (config_version >= 1),
  constraint application_file_state_check check (state in ('pending', 'checked', 'refused', 'replaced')),
  constraint application_file_refusal_check
    check ((state = 'refused') = (refusal_code is not null)
      and (refusal_code is null or refusal_code ~ '^[a-z_]{1,32}$')),
  constraint application_file_checked_at_check
    check ((state in ('checked', 'replaced')) = (checked_at is not null)),
  constraint application_file_print_state_check check (print_state in ('none', 'made', 'skipped', 'failed')),
  constraint application_file_print_check
    check ((print_state = 'made') = (print_key is not null)
      and (print_key is null) = (print_size_bytes is null)
      and (print_key is null) = (print_sha256 is null)
      and (print_key is null or print_key ~ '^print/[a-z0-9_]+/[a-z2-7]{26}$'))
);
create unique index application_file_checked_slot_key
  on application_file (candidate_id, slot) where state = 'checked';
create index application_file_candidate_issued_idx on application_file (candidate_id, issued_at);
create index application_file_print_todo_idx
  on application_file (id) where state = 'checked' and print_state = 'none';
revoke all on application_file from public, prb_app;
grant select, insert, update on application_file to prb_app;
```

Compare the drive code part of the 2 key checks with `DRIVE_CODE_PATTERN` of
`packages/drives/src/limits.ts` and use its character set. The table has no column for a file name
or a pixel size.

```ts
// packages/db/src/schema.ts
export interface ApplicationFileTable {
  id: GeneratedAlways<string>;
  candidate_id: string;
  upload_id: string;
  slot: string;
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  config_version: number;
  state: Generated<'pending' | 'checked' | 'refused' | 'replaced'>;
  refusal_code: string | null;
  issued_at: ColumnType<Date, Date, never>;
  checked_at: Date | null;
  print_key: string | null;
  print_size_bytes: number | null;
  print_sha256: string | null;
  print_state: Generated<'none' | 'made' | 'skipped' | 'failed'>;
}
// DriveDatabase gets: application_file: ApplicationFileTable;
```

- [ ] **Step 1 (red).** `application-file-migration.test.ts` with a drive database of the test
      world (`startAuditWorld`, state A), which has 1 `application_draft` row before the check of
      the history:
  - `TC-R1-15-44 (a) prb_app cannot remove a file row`: `has_table_privilege` is `true` for
    `SELECT`, `INSERT`, `UPDATE`, `false` for `DELETE`, `TRUNCATE`; `delete` and `truncate` as
    `prb_app` give `42501`.
  - `TC-R1-15-44 (b) the checks refuse bad rows`: `state` `x`, `size_bytes` `0`, `sha256` of 10
    characters, `refused` with no code, `made` with no `print_key`: each `23514`; a second
    `checked` row for 1 candidate and slot, a second row with the same `upload_id` or
    `object_key`: each `23505`. 2 `checked` rows of 2 slots and a `replaced` plus a `checked` row
    of 1 slot are accepted.
  - `TC-R1-15-44 (c) the file sorts after 0007 and runs on a database with drafts`: the migration
    history ends with `0008_application_file`; the draft row is there.
  - `TC-R1-15-44 (triggers) the audit triggers are on the table` (Review Focus line 3):
    `select * from audit_trigger_problems()` gives no row; an insert as `prb_migrator` gives 1
    `audit_change` row with `table_name` `application_file`, `operation` `INSERT`, `db_user`
    `prb_migrator`.
- [ ] **Step 2.** Run `pnpm --filter @prb/db exec vitest run test/application-file-migration.test.ts`.
      Expected: FAIL (`relation "application_file" does not exist`). Commit:
      `test(red): TC-R1-15-44`.
- [ ] **Step 3 (green).** Write the migration file and the schema type. Update the lists of drive
      migration files in the other tests. The runner needs no change: `ensureAuditTriggers` calls
      `audit_ensure_triggers()` after each file, and the redaction list has no column of this table.
- [ ] **Step 4.** Run `pnpm --filter @prb/db test`, `pnpm --filter @prb/test-world test`,
      `pnpm --filter @prb/repo-tests test`, `pnpm --filter @prb/summary test`,
      `pnpm --filter @prb/audit test`. Expected: PASS. Commit:
      `feat(db): drive table application_file (R1-15)`.

## Task 4: Package `@prb/files`: settings, file checks, keys, test files

**Depends on:** nothing (the limits type is its own). **Test cases:** TC-R1-15-43, -54, -55, -56.

**Files:**

- Create: `packages/files/package.json` (name `@prb/files`; exports `.`, `./pure`, `./jobs`,
  `./test-support`), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `turbo.json`
  (copies of `packages/application`)
- Create: `src/pure.ts` (the entry `./pure`), `src/sniff.ts`, `src/jpeg-size.ts`, `src/pdf.ts`,
  `src/check.ts`, `src/index.ts`, `src/config.ts`, `src/keys.ts`
- Create: `src/test-support/index.ts`, `src/test-support/jpeg.ts`, `src/test-support/other.ts`
- Create (tests): `test/config.unit.test.ts`, `sniff.unit.test.ts`, `jpeg-size.unit.test.ts`,
  `check.unit.test.ts`, `test-files.unit.test.ts`
- Modify: `.env.example`, `pnpm-lock.yaml` (by `pnpm install`)

**Interfaces (exact):**

```ts
// sniff.ts
export type SniffedType =
  'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'application/pdf' | 'unknown';
export function sniffType(bytes: Uint8Array): SniffedType;
// FFD8FF; 89 50 4E 47 0D 0A 1A 0A; 'GIF87a' | 'GIF89a'; 'RIFF'....'WEBP'; '%PDF-'

// jpeg-size.ts (headers only, no decode)
export const MAX_JPEG_SIDE_PX = 16384;
export function readJpegSize(
  bytes: Uint8Array,
): { ok: true; widthPx: number; heightPx: number } | { ok: false };

// pdf.ts: '%PDF-' at byte 0 and '%%EOF' in the last 1024 bytes
export function isReadablePdf(bytes: Uint8Array): boolean;

// check.ts
export interface SlotLimits {
  contentTypes: readonly string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number | null;
  heightPx: number | null;
}
export type FileCheckCode =
  | 'type_not_allowed'
  | 'too_small'
  | 'too_large'
  | 'size_mismatch'
  | 'checksum_mismatch'
  | 'wrong_type'
  | 'unreadable'
  | 'wrong_dimensions'
  | 'file_missing';
export type FileCheck =
  | { ok: true }
  | { ok: false; code: FileCheckCode; params: Record<string, number | string | string[]> };
/** The link request: type_not_allowed { allowed }, too_small / too_large { minBytes, maxBytes, sizeBytes }. */
export function checkDeclared(
  limits: SlotLimits,
  declared: { contentType: string; sizeBytes: number },
): FileCheck;
/** TC-R1-15-56: size, type, pixel size against the limits and the expected type. */
export function checkFileFacts(
  limits: SlotLimits,
  expectedType: string,
  facts: { sizeBytes: number; type: SniffedType; widthPx: number | null; heightPx: number | null },
): FileCheck;
/** The bytes of the stored object (P6, after file_missing and size_mismatch). sha256Base64 is made by the caller. */
export function checkStoredBytes(
  limits: SlotLimits,
  expected: { contentType: string; sha256: string },
  bytes: Uint8Array,
  sha256Base64: string,
): FileCheck;

// config.ts
export interface FilesConfig {
  s3: {
    bucket: string;
    endpoint: string | undefined; // undefined: AWS S3
    publicEndpoint: string; // the origin that the browser uses
    region: string;
    accessKeyId: string | undefined; // both undefined: the default credentials of the SDK
    secretAccessKey: string | undefined;
  };
  uploadLinkTtlSeconds: number; // UPLOAD_LINK_TTL_SECONDS, 300, 1 to 900
  readLinkTtlSeconds: number; // READ_LINK_TTL_SECONDS, 60, 1 to 300
  uploadConfirmTtlSeconds: number; // UPLOAD_CONFIRM_TTL_SECONDS, 1800, 60 to 86400
  uploadLinksPerHour: number; // UPLOAD_LINKS_PER_HOUR, 20, 1 to 1000
}
/** Throws ConfigError of @prb/config with the names of the bad settings, never a value. */
export function loadFilesConfig(env: NodeJS.ProcessEnv): FilesConfig;

// keys.ts (node:crypto randomBytes(16), base32 lower case a-z2-7, 26 characters)
export function newUploadId(): string;
export function newObjectKey(driveCode: string): string; // files/<driveCode>/<26 characters>
export function newPrintKey(driveCode: string): string; // print/<driveCode>/<26 characters>
```

`./pure` exports `sniff.ts`, `jpeg-size.ts`, `pdf.ts`, `check.ts` and no `node:` import.

- [ ] **Step 1 (red).**
  - `TC-R1-15-43 the settings parser names a bad setting and no value`: (a) all `FILES_S3_*` set
    gives the defaults 300, 60, 1800, 20; (b) no `FILES_S3_BUCKET`: `ConfigError` whose
    `variables` is `['FILES_S3_BUCKET']`; (c) `UPLOAD_LINK_TTL_SECONDS` `0` and `901`; (d)
    `READ_LINK_TTL_SECONDS` `301`; a `FILES_S3_PUBLIC_ENDPOINT` that is not an `http` or `https`
    origin (a path, a query or a user part); only 1 of the 2 key settings set. `String(error)` and
    `JSON.stringify(error)` have no value of the environment.
  - `TC-R1-15-43 (env example) .env.example has each new setting with a fake value`: the 10 names
    are in the file; no value of the 10 matches `[A-Za-z0-9+/]{20,}`.
  - `TC-R1-15-54 the type comes from the bytes`: the list of the test case; empty bytes and 3
    bytes give `unknown`; a file `a.jpg` name plays no part (the function takes only bytes).
  - `TC-R1-15-55 the JPEG size comes from the SOF segment`: `J(138,177,20480)` → 138 × 177;
    `JP(350,90,10240)` → 350 × 90; a JPEG with 3 APP segments before SOF0; `BOMB` → 65000 × 65000
    in less than 50 ms with no decode; `TRUNC`, `NOSOF`, a segment length that points after the
    end, `FFD8` alone → `{ ok: false }`.
  - `TC-R1-15-56 the limit check gives the codes and the params`: the 5 calls of the test case with
    the params of TC-R1-15-09 and TC-R1-15-22; `checkStoredBytes`: `F2` with the sha of `F1` →
    `checksum_mismatch` with `params` `{}`; `PNG(138,177,20480)` → `wrong_type`
    `{ expected: 'image/jpeg' }`; `BOMB` → `unreadable`; a PDF with no `%%EOF` → `unreadable`;
    `J(800,1000,204800)` for a document that allows `image/jpeg` → `ok`.
  - `test-files.unit.test.ts`: each maker gives exactly `n` bytes; `JX` has the text `TC-CAM`;
    `JC` has 4 components in its SOF; `JP` has a SOF2 segment; `F1` and `F2` have the same length
    and another sha.
- [ ] **Step 2.** Run `pnpm install`, then `pnpm --filter @prb/files exec vitest run`. Expected:
      FAIL (the modules do not exist). Commit:
      `test(red): TC-R1-15-43, TC-R1-15-54, TC-R1-15-55, TC-R1-15-56`.
- [ ] **Step 3 (green).** Write the modules. `readJpegSize` walks the segments from byte 2: a
      marker `FFC0`, `FFC1` or `FFC2` gives height (bytes 5 to 6) and width (bytes 7 to 8); `FFDA`
      before a SOF, or no SOF, or the last 2 bytes not `FFD9`, gives `{ ok: false }`. The
      test-support makers: `sharp` makes the picture (gradient with seeded noise); a JPEG is filled
      to `n` bytes with COM segments (`FFFE`, each at most 65533 bytes) after the SOI; `PNG`, `GIF`,
      `WEBP`, `ZIP`, `SVG`, `HTML` are filled with bytes at the end; `PDF(n)` is a 1-page PDF with
      a comment line before `%%EOF`. Add the 10 settings to `.env.example` with fake values
      (bucket `prb-dev`, endpoint `http://localhost:9000`, public endpoint
      `http://localhost:9000`, region `ap-south-1`, `fake-dev-access-key-id`,
      `fake-dev-secret-not-real`).
- [ ] **Step 4.** Run `pnpm --filter @prb/files test`. Expected: PASS. Commit:
      `feat(files): settings, file checks and keys (R1-15)`.

## Task 5: `@prb/files`: the S3 store with signed links

**Depends on:** Task 4. **Test cases:** parts `(store)` of TC-R1-15-18, -19, -38.

**Files:**

- Create: `packages/files/src/store.ts`, `test/store.test.ts`
- Modify: `packages/files/src/index.ts`, `packages/testing/src/object-store.ts`,
  `packages/testing/src/object-store.test.ts`

**Interfaces (exact):**

```ts
export interface FileStore {
  /** A PUT link for 1 key. It signs content-type, content-length and x-amz-checksum-sha256. No call to the store. */
  presignPut(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
  }): Promise<{
    url: string;
    headers: { 'Content-Type': string; 'Content-Length': string; 'x-amz-checksum-sha256': string };
    expiresAt: Date;
  }>;
  /** A GET link for 1 key. attachment: P15. No call to the store. */
  presignGet(
    key: string,
    options?: { attachment?: boolean },
  ): Promise<{ url: string; expiresAt: Date }>;
  /** The size of the object, or undefined when the key has no object (HeadObject). */
  sizeOf(key: string): Promise<number | undefined>;
  /** At most maxBytes + 1 bytes of the object (the stream stops there), or undefined when it is missing. */
  read(key: string, maxBytes: number): Promise<Uint8Array | undefined>;
  /** Puts the print copy (Content-Type image/jpeg, ChecksumAlgorithm SHA256). */
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  close(): void;
}
/** The error of a store call. Its message is the fixed text 'file_storage_error'; `cause` keeps the SDK error. */
export class FileStorageError extends Error {}
export function createFileStore(
  config: FilesConfig,
  options?: {
    now?: () => Date;
    connectionTimeoutMs?: number;
    requestTimeoutMs?: number;
    maxAttempts?: number;
  },
): FileStore;
```

**SDK use (verify first).** Before Step 3, read the README of `@aws-sdk/s3-request-presigner`
`3.1179.0` in `node_modules` and the Context7 docs of the AWS SDK for JavaScript v3. The plan
assumes: `getSignedUrl(client, command, { expiresIn, signingDate, signableHeaders, unhoistableHeaders })`;
`signableHeaders: new Set(['content-type', 'content-length'])` makes these 2 headers signed;
`unhoistableHeaders: new Set(['x-amz-checksum-sha256'])` keeps the checksum as a signed header and
not as a query parameter; the client option `requestChecksumCalculation: 'WHEN_REQUIRED'` stops the
SDK from adding a CRC32 checksum to the link. The tests of Step 1 pin the result
(`X-Amz-SignedHeaders`), so a wrong assumption fails a test and not a release. 2 clients: 1 with
`endpoint` (reads and puts), 1 with `publicEndpoint` (only for the links; the host is a part of the
signature); both `forcePathStyle: true` when an endpoint is set. Defaults of the API: connection
timeout 2000 ms, request timeout 5000 ms, 2 attempts. The interface has no delete.

- [ ] **Step 1 (red).** `store.test.ts` with `startObjectStore()` and a store made with the
      identity `filesKeys`:
  - `TC-R1-15-18 (store) a PUT link accepts only its key, its headers and its time`: (a) the PUT
    with the 3 headers gives `200`; the query has `X-Amz-Expires=300` and `X-Amz-SignedHeaders`
    with `content-length`, `content-type`, `x-amz-checksum-sha256`; `expiresAt` is `X-Amz-Date` +
    300 s; (b) `Content-Type: image/png` → `403`; (c) another length → `403`; (d) `GET` of the PUT
    url → `403`; (e) the query on another key → `403` and `sizeOf` of that key is `undefined`;
    (f) a link made with `now` 301 s in the past → `403`.
  - `TC-R1-15-19 (store) no object is public`: `GET <endpoint>/<bucket>/<key>` and a list of the
    bucket with no signature give `403`; the identity `filesKeys` cannot read the audit test
    bucket.
  - `TC-R1-15-38 (store) a GET link gives the bytes for 60 s`: `X-Amz-Expires=60`; the GET gives the
    bytes and `Content-Type: image/jpeg`; a link made with `now` 61 s in the past → `403`;
    `attachment: true` gives the header `Content-Disposition: attachment`.
  - `the read stops after maxBytes + 1 bytes`; `a missing key gives undefined`; `a stopped store
gives FileStorageError with no address in String(error)`; `presignPut and presignGet make no
call` (they work with the store stopped).
  - `the browser preflight is allowed for the portal origin only` (L8 probe): `OPTIONS` of a PUT
    link with `Origin: <portal>` and `Access-Control-Request-Headers: content-type,
x-amz-checksum-sha256` gives `Access-Control-Allow-Origin: <portal>`; with
    `Origin: https://evil.example` it gives no such header.
  - `object-store.test.ts`: `hostPort` is used; `filesBucket` exists with no Object Lock.
- [ ] **Step 2.** Run `pnpm --filter @prb/files exec vitest run test/store.test.ts`. Expected: FAIL
      (`createFileStore` is not exported). Commit:
      `test(red): TC-R1-15-18 (store), TC-R1-15-19 (store), TC-R1-15-38 (store)`.
- [ ] **Step 3 (green).** Write `store.ts`. `startObjectStore` (P16): the third identity, the
      bucket (made with `CreateBucketCommand` and the root keys after the start), and a function
      `allowOrigin(origin: string): Promise<void>` on the result that sets the CORS of the files
      bucket (`PutBucketCorsCommand`: methods `PUT`, `GET`; headers `content-type`,
      `x-amz-checksum-sha256`). If SeaweedFS 4.56 refuses `PutBucketCors`, use the server flag
      `-s3.allowedOrigins=<origin>` through a new option of `startObjectStore`, and write the
      result in the README text of Task 15.
- [ ] **Step 4.** Run `pnpm --filter @prb/files test`, `pnpm --filter @prb/testing test`,
      `pnpm --filter @prb/audit exec vitest run test/daily-copy.test.ts`. Expected: PASS. Commit:
      `feat(files): S3 store with signed links (R1-15)`.

## Task 6: Error codes (`@prb/http`), texts and `FileUpload` (`@prb/ui`)

**Depends on:** nothing. **Test cases:** TC-R1-15-59.

**Files:**

- Modify: `packages/http/src/error.filter.ts` and its test file in `packages/http/test`
- Modify: `packages/ui/i18n/en.json`, `bn.json`, `packages/ui/src/form/FileUpload.tsx` and its test
- Create: `packages/ui/test/upload-i18n.test.ts`

**Interfaces (exact):**

```ts
// HttpErrorCode gets:
//   'slot_not_found' (404) | 'upload_not_found' (404) | 'file_not_found' (404)
//   | 'document_not_needed' (409) | 'upload_expired' (409)
//   | 'file_invalid' (422: the body also has code and params)
//   | 'too_many_uploads' (429, with Retry-After) | 'storage_unavailable' (503, Retry-After 30)
// CodedHttpException options get:
//   file?: { code: string; params: Readonly<Record<string, string | number | readonly string[]>> };
// Body of file_invalid, exactly: { error: 'file_invalid', code, params, requestId }
```

The filter writes `code` and `params` only for `file_invalid`, only a `code` that matches
`^[a-z_]{1,32}$`, and only the param keys `minBytes`, `maxBytes`, `sizeBytes`, `expectedBytes`,
`widthPx`, `heightPx`, `expectedWidthPx`, `expectedHeightPx`, `expected`, `allowed`.
`storage_unavailable` goes into `KEPT_503`.

New i18n keys (English text; `bn.json` gets a Bengali draft of each): `upload.stepTitle` ("Photo,
signature and documents"), `upload.specType.jpeg`, `upload.specType.pdf`, `upload.specSize`
("{min} KB to {max} KB"), `upload.specPixels` ("{width} × {height} pixels"), `upload.tryAgain`
("Try again"), `upload.done` ("{title} is saved, {size}"), `upload.stepDone`, `upload.missing`
("Add: {title}"), `upload.crop.title`, `upload.crop.help`, `upload.crop.usePhoto` ("Use this
photo"), `upload.crop.useSignature`, `upload.crop.cancel`, `upload.crop.zoomIn`,
`upload.crop.zoomOut`, `upload.previewAlt` ("{title} that you uploaded"), and
`upload.error.<code>` for each of: `type_not_allowed`, `too_small` ("The {title} must be {min} KB
to {max} KB. Your file is {size} KB."), `too_large`, `size_mismatch`, `checksum_mismatch`,
`wrong_type.pdf` ("This file is not a PDF."), `wrong_type.jpeg`, `unreadable`, `wrong_dimensions`,
`file_missing`, `source_type`, `source_small`, `source_large`, `upload_expired`,
`too_many_uploads`, `document_not_needed`, `draft_changed`, `drive_not_open`,
`storage_unavailable`, `network` ("The upload stopped. Check your connection and try again."),
`failed`.

- [ ] **Step 1 (red).**
  - `TC-R1-15-59 each upload text is in English and in Bengali`: each key above is in both files;
    no text is empty; each Bengali text has a letter of U+0980 to U+09FF; each placeholder of the
    English text is in the Bengali text; `t('en', 'upload.error.too_small', { title: 'photo',
min: 10, max: 50, size: '9.9' })` is "The photo must be 10 KB to 50 KB. Your file is 9.9 KB.";
    each `FileCheckCode` of `@prb/files/pure` and each new `HttpErrorCode` has a text key (the test
    reads the code list from a fixed list in the test).
  - `TC-R1-15-59 (filter) file_invalid has code and params`: the exact body; a param key that is
    not in the list is dropped; `429` `too_many_uploads` has `Retry-After`; `503`
    `storage_unavailable` keeps its code, has `Retry-After: 30` and writes no `unhandled error`
    line.
  - `TC-R1-15-68 (component) FileUpload shows no Remove when removable is false`,
    `TC-R1-15-63 (component) FileUpload shows Try again in the error state with onRetry`,
    `TC-R1-15-60 (component) FileUpload shows the preview in place of the icon`. The old tests of
    `FileUpload` stay green with no change.
- [ ] **Step 2.** Run `pnpm --filter @prb/ui exec vitest run test/upload-i18n.test.ts` and
      `pnpm --filter @prb/http test`. Expected: FAIL (missing keys; unknown code). Commit:
      `test(red): TC-R1-15-59`.
- [ ] **Step 3 (green).** Add the codes, the body, the keys and the 3 props (P13).
- [ ] **Step 4.** Run `pnpm --filter @prb/http test`, `pnpm --filter @prb/ui test`,
      `pnpm --filter ui-gallery test`. Expected: PASS. Commit:
      `feat(http,ui): upload error codes and texts (R1-15)`.

## Task 7: API: the upload link

**Depends on:** Tasks 2, 3, 5, 6. **Test cases:** TC-R1-15-07, -08, -09, -10, -12, -13, -15, -18,
-19, -36.

**Files:**

- Create: `apps/api/src/application/application-files.module.ts`,
  `application-files.controller.ts`, `application-files.service.ts`, `file.store.ts`,
  `file-store.provider.ts`, `file-body.ts`
- Modify: `apps/api/src/application/tokens.ts` (`FILE_STORE`, `PRINT_QUEUE`),
  `application-draft.service.ts` (P7; the view reads the files), `application-draft.module.ts`
  (exports `ApplicationDraftService` and `DRIVE_CONNECTIONS`), `apps/api/src/groups.ts`,
  `apps/api/package.json` (`@prb/files`), `apps/api/test/account-routes.test.ts`
- Create (tests): `apps/api/test/files-world.ts`, `files-link.test.ts`, `files-link-limits.test.ts`

**Interfaces (exact):**

```ts
// application-draft.service.ts (P7)
export interface DraftContext {
  account: CandidateAccount;
  db: DriveDb;
  drive: Drive; // the drive at the version of the draft, with the window dates of the current version
  row: DraftRow;
  window: 'open' | 'upcoming' | 'closed';
  facts: ProfileFacts;
  profile: ProfileFormValues;
}
/** 404 drive_not_found, 404 draft_not_found, 409 profile_incomplete, as read() does now. */
contextOf(req: Request, driveCode: string): Promise<DraftContext>;
/** The view of a context, with the checked files of the account. */
viewOfContext(req: Request, context: DraftContext, row?: ViewRow): Promise<DraftView>;

// file.store.ts
export interface FileRow {
  id: string; candidateId: string; uploadId: string; slot: string; objectKey: string;
  contentType: string; sizeBytes: number; sha256: string; configVersion: number;
  state: 'pending' | 'checked' | 'refused' | 'replaced'; refusalCode: string | null;
  issuedAt: Date; checkedAt: Date | null; printState: 'none' | 'made' | 'skipped' | 'failed';
}
export function readCheckedFiles(db: DriveDb | DriveTrx, candidateId: string): Promise<FileRow[]>;
/** The number of rows with issued_at > since, and the oldest issued_at of them. */
export function countLinksSince(trx: DriveTrx, candidateId: string, since: Date): Promise<{ count: number; oldest: Date | null }>;
export function insertPendingFile(trx: DriveTrx, row: {
  candidateId: string; uploadId: string; slot: string; objectKey: string; contentType: string;
  sizeBytes: number; sha256: string; configVersion: number; now: Date;
}): Promise<string>; // the id
/** pg_advisory_xact_lock on the candidate (fixed sql template, 1 parameter). */
export function lockCandidateFiles(trx: DriveTrx, candidateId: string): Promise<void>;

// file-store.provider.ts (P8)
export class FileStoreHolder implements OnModuleDestroy {
  constructor(make?: () => { store: FileStore; config: FilesConfig });
  get(): { store: FileStore; config: FilesConfig }; // throws ConfigError for bad settings
  use(value: { store: FileStore; config: FilesConfig }): void; // tests only
  onModuleDestroy(): void;
}

// file-body.ts
/** { slot, contentType, sizeBytes, sha256 } with exactly these keys, else null. */
export function parseLinkBody(body: unknown): { slot: string; contentType: string; sizeBytes: number; sha256: string } | null;

// application-files.controller.ts: @Controller('candidate/v1/drives/:driveCode/application')
//   @Post('files') @HttpCode(201) issue(req, driveCode, body): Promise<UploadLink>
// application-files.service.ts
issueLink(req: Request, driveCode: string, body: unknown): Promise<UploadLink>;
```

`parseLinkBody`: `slot` a text of 1 to 73 characters; `contentType` a text of 1 to 100
characters; `sizeBytes` an integer from 0 to 2147483647; `sha256` matches `^[A-Za-z0-9+/]{43}=$`
and decodes to 32 bytes.

**Order of the checks of a link:** `Origin` (`403`, `LoginGuard`), session (`401`), body larger
than 1024 bytes (`413`; the controller reads `Content-Length`, and with no header the length of
the JSON text), body form (`400`), `contextOf` (`404` `drive_not_found`, `404` `draft_not_found`,
`409` `profile_incomplete`), slot (`parseSlot` is `null` or a document ID that is not in the
configuration: `404` `slot_not_found`; a document that `uploadSlotsOf` does not list: `409`
`document_not_needed`), window (`409` `drive_not_open`), `checkDeclared` with the limits of the
slot of the version of the draft (`422` `file_invalid`), then in 1 `withAudit` transaction
(`read committed`): `lockCandidateFiles`, `countLinksSince(now − 3600 s)`; a count of
`uploadLinksPerHour` or more: roll back and `429` `too_many_uploads` with `retryAfterSeconds` =
seconds until `oldest` + 3600 s (at least 1); else `insertPendingFile`. The audit context:
`auditContextOf(req, { action: 'application.file_link_issued', objectType: 'application_file',
objectId: account.id, newValue: { slot, uploadId, contentType, sizeBytes } })`. `presignPut` runs
before the transaction (it makes no call). The answer has exactly `uploadId`, `slot`, `method`
`'PUT'`, `url`, `headers`, `expiresAt`. Log line `file_link_issued` (P18). `issued_at` is
`runtime.now()`.

- [ ] **Step 1 (red).** `files-world.ts` (see "Conventions of the tests"). Tests:
  - `files-link.test.ts`: `TC-R1-15-07 issues a signed PUT link and records it` (each Then part:
    `Cache-Control: no-store`, the 6 keys, the url parts, the key is not the upload ID, no account
    ID, mobile number, name or date of birth of `P1` in the key or the url, the row, the draft row
    not changed, the audit event with `device` `tc-r1-15-07`, 1 `audit_change` `INSERT`, the same
    `201` with the store stopped); `TC-R1-15-08 issues links for the required documents`;
    `TC-R1-15-12 refuses an unknown slot and a document that is not needed`;
    `TC-R1-15-13 needs a draft, a ready drive and an open window` ((c) at `closesAt` gives `201`;
    (d) 1 s later and (e) 1 s before `opensAt` give `409`); `TC-R1-15-18 the storage accepts only
the signed request` ((a) to (e) with `putFile`; (f) with `setSigningClock` 301 s in the past);
    `TC-R1-15-19 an object has no public address`.
  - `files-link-limits.test.ts`: `TC-R1-15-09 checks the declared size at each boundary` (the 13
    sizes; the exact body of `photo` 10239; no row and no audit row for a refusal);
    `TC-R1-15-10 accepts only the exact content type of the slot`;
    `TC-R1-15-15 allows 20 links in 1 hour for a candidate and a drive` (the 21st: `429`,
    `Retry-After` from 1 to 3600, no row; the 22nd at `T1` + 3601 s: `201`; the same with the
    state Redis and the queue Redis stopped after the log-in is not possible, because the session
    is in Redis: assert in place that the service makes no Redis call for the count, with a spy on
    `runtime.redis` and `runtime.queueRedis`); `TC-R1-15-36 uses the limits of the version of the
draft` (`maxBytes` 51200 in the error and in `DV.uploads`).
  - `account-routes.test.ts`: `POST /candidate/v1/drives/:driveCode/application/files` in
    `ALL_ROUTES`.
  - The R1-14 tests that compare the whole view: add `uploads` and `files` (photo and signature
    `missing`).
- [ ] **Step 2.** Run `pnpm --filter api exec vitest run test/files-link.test.ts
test/files-link-limits.test.ts`. Expected: FAIL (`404` for the route). Commit:
      `test(red): TC-R1-15-07, TC-R1-15-08, TC-R1-15-09, TC-R1-15-10, TC-R1-15-12, TC-R1-15-13,
TC-R1-15-15, TC-R1-15-18, TC-R1-15-19, TC-R1-15-36`.
- [ ] **Step 3 (green).** Write the module (imports `ApplicationDraftModule`; providers: the
      service, `{ provide: FILE_STORE, useFactory: () => new FileStoreHolder() }`). Move the steps
      of `read` into `contextOf`; `read` and `save` call it; each view of the draft service gets
      `files` from `readCheckedFiles`. A storage or settings error in the service: log
      `file_storage_unavailable` and `CodedHttpException(503, 'storage_unavailable',
{ retryAfterSeconds: 30 })`. Each other error that is not an `HttpException`: the `guarded`
      pattern of the draft service (1 log line with `errorFields(error)`, then `500`).
- [ ] **Step 4.** Run `pnpm --filter api test`. Expected: PASS. Commit:
      `feat(api): signed upload link for the files of a draft (R1-15)`.

## Task 8: API: the confirm (check after upload), the draft version and the print job

**Depends on:** Task 7. **Test cases:** TC-R1-15-11, -14, -20, -21, -22, -23, -24, -25, -26, -27,
-28, -29, -30, -42, -47.

**Files:**

- Create: `apps/api/src/application/print-queue.provider.ts`,
  `apps/api/test/files-confirm.test.ts`, `files-confirm-checks.test.ts`
- Modify: `application-files.controller.ts`, `application-files.service.ts`, `file.store.ts`,
  `file-body.ts`, `draft.store.ts`, `application-files.module.ts`,
  `apps/api/src/account/account.runtime.ts` (P9), `apps/api/test/account-routes.test.ts`

**Interfaces (exact):**

```ts
// file-body.ts
export function parseConfirmBody(body: unknown): { version: number } | null; // exactly { version: integer >= 1 }
export const UPLOAD_ID_PATTERN = /^[a-z2-7]{26}$/;

// file.store.ts
export function readFileByUploadId(db: DriveDb | DriveTrx, candidateId: string, uploadId: string): Promise<FileRow | undefined>;
/** state pending -> refused with the code. false when the row is not pending. */
export function refuseFile(trx: DriveTrx, id: string, code: string): Promise<boolean>;
/** The checked row of the slot -> replaced. The upload ID of that row, or undefined. */
export function replaceCheckedFile(trx: DriveTrx, candidateId: string, slot: string): Promise<string | undefined>;
/** state pending -> checked, checked_at = now. false when the row is not pending. */
export function markFileChecked(trx: DriveTrx, id: string, now: Date): Promise<boolean>;

// draft.store.ts
/** version + 1 and updated_at = now where version = expectedVersion. The new version, or undefined. */
export function bumpDraftVersion(trx: DriveTrx, change: { candidateId: string; expectedVersion: number; now: Date }): Promise<number | undefined>;

// print-queue.provider.ts
export const FILE_PRINT_QUEUE = 'file-print';
export const PRINT_COPY_JOB = 'print-copy';
export class PrintQueueHolder implements OnModuleDestroy {
  constructor(runtime: AccountRuntime);
  /** Adds the job (job ID print-<driveCode>-<fileId>, 5 attempts, exponential backoff 5000 ms). Fails after 2000 ms. */
  add(data: { driveCode: string; fileId: string }): Promise<void>;
  onModuleDestroy(): Promise<void>;
}

// controller: @Post('files/:uploadId/confirm') @HttpCode(200) confirm(req, driveCode, uploadId, body): Promise<DraftView>
// service
confirm(req: Request, driveCode: string, uploadId: string, body: unknown): Promise<DraftView>;
```

**Order of the checks of a confirm:** `Origin` (`403`), session (`401`), body form (`400`),
`contextOf` (`404` `drive_not_found`, `404` `draft_not_found`), upload ID (not the pattern, or no
row of this account in this drive database: `404` `upload_not_found`), window (`409`
`drive_not_open`). Then by the state of the row (the time limit applies only to a `pending` row;
a `checked`, `replaced` or `refused` row keeps its answer after it: owner fix, PR #62):

1. `checked` or `replaced`: `200` with the current view; no write; log `file_checked` with
   `result` `unchanged`.
2. `refused`: `422` `file_invalid` with the stored code and `params` `{}`; no write.
3. `pending`: time limit (`now` > `issued_at` + `uploadConfirmTtlSeconds`: `409`
   `upload_expired`); `body.version` ≠ the draft version → `409` `draft_changed`. Then the object:
   `store.sizeOf(key)`: `undefined` → `422` `file_invalid` `file_missing`, no write, the row stays
   `pending`; not `size_bytes` → refuse with `size_mismatch` `{ sizeBytes, expectedBytes }`. Then
   `store.read(key, size_bytes)`, the SHA-256 of the bytes as base64 (`node:crypto`), and
   `checkStoredBytes` with the limits of the slot of the version of the draft (P6).
4. A refusal: 1 `withAudit` transaction: `refuseFile`; audit `application.file_refused`,
   `newValue` `{ slot, uploadId, code }`; log `file_refused`; `422` `file_invalid` with `code` and
   `params` (`checksum_mismatch` has `params` `{}`). The draft version does not change.
5. An accepted file: 1 `withAudit` transaction (`read committed`): `bumpDraftVersion` (`undefined`
   → roll back), `replaceCheckedFile`, `markFileChecked` (`false` → roll back). Audit
   `application.file_added`, `oldValue` `{ uploadId: <replaced upload ID> }` when a file was
   replaced, `newValue` `{ slot, uploadId, contentType, sizeBytes, sha256 }`. After a roll back,
   or an error `23505` of `application_file_checked_slot_key`: read the row again; `checked` →
   `200` with the current view (`result` `unchanged`); else `409` `draft_changed`.
6. After the commit, for the slots `photo` and `signature` only: `PrintQueueHolder.add`. A failed
   add: log `print_job_not_queued` (warn); the answer stays `200`. Then log `file_checked` with
   `result` `added`, and the view with the new version.

A `FileStorageError` at step 3: log `file_storage_unavailable`, `503` `storage_unavailable` with
`Retry-After: 30`, no write.

- [ ] **Step 1 (red).**
  - `files-confirm.test.ts`: `TC-R1-15-11 refuses a body of another form` (each link body and each
    confirm body of the test case: `400`; 1025 bytes: `413` `payload_too_large`; "no write");
    `TC-R1-15-14 refuses a confirm after the close` (`409` `drive_not_open`; the row stays
    `pending`; no `application.file_added` row);
    `TC-R1-15-20 checks and records the file and adds 1 to the draft version` (each Then part; the
    row has only the key, the size, the type and the checksum of the file; 1 job `print-copy` with
    the data exactly `{ driveCode: 'wbp_cons_2024', fileId }` and the job ID
    `print-wbp_cons_2024-<id>`);
    `TC-R1-15-26 a confirm before the upload can be tried again`;
    `TC-R1-15-27 an upload ID of another candidate or drive is not found` ((c) `../x` gives `404`
    `upload_not_found`; (e) a refused upload gives `422` with the stored code, no new row);
    `TC-R1-15-28 a confirm after 1800 s is refused` (at 1800 s: `200`; at 1801 s: `409`
    `upload_expired`);
    `TC-R1-15-29 a storage that does not answer gives 503` (`Retry-After: 30`; "no write"; 1 line
    `file_storage_unavailable` with the error name and no address; then `200`);
    `TC-R1-15-47 a document gets no print job`.
  - `files-confirm-checks.test.ts` (each case: a link for the declared values, then `rootPut`):
    `TC-R1-15-21 checks the size at each boundary`; `TC-R1-15-22 checks the exact pixel size`
    (the 9 files; the exact `params`); `TC-R1-15-23 takes the type from the bytes` (the 10 files;
    the row is `refused`; no print job); `TC-R1-15-24 refuses a file that cannot be read` (`TRUNC`,
    `NOSOF`, `BOMB`, the PDF with no `%%EOF`; for `BOMB`, `process.memoryUsage().heapUsed` grows
    less than 50 MB after `global.gc`-free measurement of 3 runs);
    `TC-R1-15-25 refuses another checksum` (`params` `{}`);
    `TC-R1-15-30 accepts a progressive, an EXIF and a CMYK JPEG`;
    `TC-R1-15-42 a refusal has an audit event with the code and no key` (for the refusals of
    TC-R1-15-21 to -25: `new_value` is exactly `{ slot, uploadId, code }`; the JSON text of each
    `audit_event` row of the test file has no `files/`, no `X-Amz-` and no host of the store).
  - `account-routes.test.ts`: the confirm route in `ALL_ROUTES`.
- [ ] **Step 2.** Run `pnpm --filter api exec vitest run test/files-confirm.test.ts
test/files-confirm-checks.test.ts`. Expected: FAIL (`404` for the route). Commit:
      `test(red): TC-R1-15-11, TC-R1-15-14, TC-R1-15-20 to TC-R1-15-30, TC-R1-15-42, TC-R1-15-47`.
- [ ] **Step 3 (green).** Write the confirm as above. `PrintQueueHolder` opens
      `new Queue(FILE_PRINT_QUEUE, { connection: runtime.queueRedis, ...runtime.queue })` at the
      first add, with `removeOnComplete: { count: 1000 }` and `removeOnFail: { count: 5000 }` in
      the job options. P9: `openAccountRuntime` returns `queue: { prefix, telemetry }`.
- [ ] **Step 4.** Run `pnpm --filter api test`. Expected: PASS. Commit:
      `feat(api): check after upload, draft version and print job (R1-15)`.

## Task 9: API: the read link, replace, repeats, access and logs

**Depends on:** Task 8. **Test cases:** TC-R1-15-16, -17, -31, -32, -33, -34, -35, -37, -38, -39,
-40.

**Files:**

- Modify: `application-files.controller.ts`, `application-files.service.ts`,
  `apps/api/test/account-routes.test.ts`
- Create (tests): `apps/api/test/files-read.test.ts`, `files-replace.test.ts`,
  `files-access.test.ts`

**Interfaces (exact):**

```ts
// controller: @Get('files/:slot/link') readLink(req, driveCode, slot): Promise<{ slot: string; url: string; expiresAt: string }>
// service
readLink(req: Request, driveCode: string, slot: string): Promise<{ slot: string; url: string; expiresAt: string }>;
```

**Order of the checks of a read link:** session (`401`), `contextOf` (`404`), slot form and
document ID (`404` `slot_not_found`), the slot is in `uploadSlotsOf` (else `404`
`file_not_found`), a `checked` row of the account for the slot (else `404` `file_not_found`),
`presignGet(key, { attachment: kind === 'document' })`. No window check: the read works after the
close. The read writes nothing and has no audit event. This task is mostly a guard task: the
replace and the repeats use the code of Task 8.

- [ ] **Step 1 (red).**
  - `files-read.test.ts`: `TC-R1-15-38 gives a signed GET link for 60 s` (`Cache-Control:
no-store`; exactly `slot`, `url`, `expiresAt`; `X-Amz-Expires=60`; the bytes of `F1` and
    `Content-Type: image/jpeg`; with `setSigningClock` 61 s in the past: `403`; "no write");
    `TC-R1-15-39 gives a link only for a checked file of the session account` ((a), (b) `404`
    `file_not_found`; (c) `404` `slot_not_found`; (d) `401`; (e) `200` after the close);
    `TC-R1-15-37 a document shows only while the answers require it` ((a) to (d));
    `TC-R1-15-40 the draft view has no key, link, upload ID or checksum`.
  - `files-replace.test.ts`: `TC-R1-15-31 a new file replaces the old file` (the states, the bytes
    of `F2`, `old_value`, the object of `U1` is still in the store, a direct second `checked`
    insert as `prb_migrator` gives `23505`);
    `TC-R1-15-32 a repeated confirm writes nothing`;
    `TC-R1-15-33 10 confirms at the same time make 1 change`;
    `TC-R1-15-34 2 confirms of 2 files with 1 version: 1 wins`;
    `TC-R1-15-35 a confirm and a section save share the draft version`.
  - `files-access.test.ts`: `TC-R1-15-16 each route needs the session and the Origin` (the 3
    routes: (a), (b) `401`; (c) the 2 `POST` routes `403`; (d) a cookie of the admin group `401`;
    no `url` key in a body; "no write"; no route of the controller has `@Public()` metadata);
    `TC-R1-15-17 no log line and no span has a key, a link, a checksum or file bytes` (a full flow
    of link, PUT, confirm, refusal, read link, storage error with the telemetry memory of the
    world; the line `file_link_issued` has exactly the keys `event`, `accountId`, `driveCode`,
    `slot`, `uploadId`, `requestId` and the standard keys of the logger; `expectNoFileSecret` on
    each line and each span attribute; the `afterEach` of the world runs the same check for
    TC-R1-15-07 to -42).
  - `account-routes.test.ts`: the read link route in `ALL_ROUTES`.
- [ ] **Step 2.** Run `pnpm --filter api exec vitest run test/files-read.test.ts
test/files-replace.test.ts test/files-access.test.ts`. Expected: FAIL (`404` for the read
      route; the other files can pass: record which). Commit:
      `test(red): TC-R1-15-16, TC-R1-15-17, TC-R1-15-31 to TC-R1-15-35, TC-R1-15-37 to TC-R1-15-40`.
- [ ] **Step 3 (green).** Write `readLink`. Repair each failure of the guard tests in the code of
      Task 8, not in the test.
- [ ] **Step 4.** Run `pnpm --filter api test`. Expected: PASS. Commit:
      `feat(api): signed read link for a checked file (R1-15)`.

## Task 10: `@prb/files/jobs`: the print copy encoder

**Depends on:** Task 4. **Test cases:** parts `(encoder)` of TC-R1-15-45, -46, -52.

**Files:**

- Create: `packages/files/src/jobs/print-copy.ts`, `src/jobs/index.ts`,
  `test/print-copy.unit.test.ts`
- Modify: `packages/files/package.json` (`jpeg-js` in `dependencies`)

**Interfaces (exact):**

```ts
export const PRINT_LIMITS = { photo: 25600, signature: 10240 } as const; // bytes
export const PRINT_QUALITIES = [85, 80, 75, 70, 65, 60, 55, 50] as const;
export type PrintCopy =
  | { ok: true; bytes: Uint8Array; quality: number; widthPx: number; heightPx: number }
  | { ok: false; code: 'unreadable' | 'print_too_large' };
/** Decodes the JPEG and encodes it again at the same pixel size. Never throws. */
export function makePrintCopy(source: Uint8Array, kind: 'photo' | 'signature'): PrintCopy;
```

**`jpeg-js` use (verify first).** Read `node_modules/jpeg-js/README.md` after the install. The
plan assumes: `decode(bytes, { useTArray: true, formatAsRGBA: true, tolerantDecoding: false,
maxResolutionInMP: 4, maxMemoryUsageInMB: 64 })` gives `{ width, height, data }` for baseline,
progressive and Adobe CMYK files and throws above the 2 limits; `encode({ data, width, height },
quality)` gives `{ data }` as a baseline JFIF file, and writes an EXIF segment only when the input
object has `exifBuffer` and comments only when it has `comments`. The code gives only `data`,
`width` and `height`. The source has the pixel size of the drive rule (the confirm checked it), so
the copy has that size with no scaling.

- [ ] **Step 1 (red).**
  - `TC-R1-15-45 (encoder) the photo copy is a baseline JPEG of at most 25600 bytes`:
    `J(138,177,51200)` → `ok`; `sniffType` `image/jpeg`; a SOF0 segment and no SOF2; 3 components;
    138 × 177; no APP1 and no APP2 segment; at most 25600 bytes; the quality is the first of the
    list whose result fits (a spy checks that a higher quality did not fit or was the first).
  - `TC-R1-15-46 (encoder) the signature copy is at most 10240 bytes`: `J(350,90,30720)`.
  - `TC-R1-15-52 (encoder) an EXIF, a CMYK and a P3 source give a plain copy`: `JX`, `JC`, `JI` →
    3 components, no `TC-CAM`, no text `Exif`, no text `ICC_PROFILE`, at most 25600 bytes.
  - `TRUNC`, `BOMB` and `PNG` bytes give `{ ok: false, code: 'unreadable' }` with no throw; the
    heap grows less than 80 MB for `BOMB`.
- [ ] **Step 2.** Run `pnpm install`, then
      `pnpm --filter @prb/files exec vitest run test/print-copy.unit.test.ts`. Expected: FAIL (the
      module does not exist). Commit:
      `test(red): TC-R1-15-45 (encoder), TC-R1-15-46 (encoder), TC-R1-15-52 (encoder)`.
- [ ] **Step 3 (green).** Write `makePrintCopy`: `readJpegSize` first (`unreadable` above
      `MAX_JPEG_SIDE_PX`), decode in a `try`, then the loop over `PRINT_QUALITIES`.
- [ ] **Step 4.** Run `pnpm --filter @prb/files test`. Expected: PASS. Commit:
      `feat(files): print copy encoder (R1-15)`.

## Task 11: Worker: the print copy job and the sweep

**Depends on:** Tasks 3, 5, 10. **Test cases:** TC-R1-15-45, -46, -48, -49, -50, -52, -53.

**Files:**

- Create: `packages/files/src/jobs/rows.ts`, `src/jobs/print-job.ts`, `src/jobs/sweep-job.ts`,
  `apps/worker/src/processors/file-print.processor.ts`
- Modify: `packages/files/src/jobs/index.ts`, `packages/files/package.json` (`@prb/audit`,
  `kysely`), `apps/worker/src/config.ts` (P11), `queues.ts`, `worker.ts`,
  `apps/worker/package.json`
- Create (tests): `apps/worker/test/file-print.test.ts`, `file-print-world.ts`,
  `file-print-config.test.ts`

**Interfaces (exact):**

```ts
// apps/worker/src/queues.ts
// QUEUES gets: filePrint: 'file-print', filePrintSweep: 'file-print-sweep'
export const FILE_JOBS = { printCopy: 'print-copy', sweep: 'file-print-sweep' } as const;
export const FILE_PRINT_SWEEP_INTERVAL_MS = 60_000;

// packages/files/src/jobs
export interface PrintJobDeps {
  centralDatabaseUrl: string;
  store: FileStore;
  logger: AuditLogger; // of @prb/audit
}
/** Exactly { driveCode, fileId }: a drive code and a text of 1 to 19 digits. Else PrintJobError('bad_job_data'). */
export function parsePrintJobData(data: unknown): { driveCode: string; fileId: string };
export class PrintJobError extends Error {
  readonly code:
    | 'bad_job_data'
    | 'drive_not_ready'
    | 'file_missing'
    | 'checksum_mismatch'
    | 'unreadable'
    | 'print_too_large'
    | 'storage_unavailable';
}
export type PrintJobResult = 'made' | 'exists' | 'skipped';
/** lastAttempt: the processor gives job.attemptsMade + 1 >= (job.opts.attempts ?? 1). */
export function runPrintCopy(
  deps: PrintJobDeps,
  data: { driveCode: string; fileId: string },
  run: { jobId: string; lastAttempt: boolean },
): Promise<PrintJobResult>;
/** Adds a job for each checked photo or signature row with print_state none of each ready drive (at most 500 for each drive and run). The count of added jobs. An add that throws logs print_sweep_add_failed (driveCode, fileId, error name and code; no key), counts its row as not queued, and the run goes on with the other rows and drives (owner fix, PR #62). */
export function runPrintSweep(
  deps: Omit<PrintJobDeps, 'store'>,
  add: (data: { driveCode: string; fileId: string }) => Promise<void>,
): Promise<{ queued: number }>;

// apps/worker/src/processors/file-print.processor.ts
export function createFilePrintProcessor(
  deps: {
    config: WorkerConfig;
    logger: AuditLogger;
    store: FileStore;
    add: (data: { driveCode: string; fileId: string }) => Promise<void>;
  },
  jobs: readonly string[],
): (job: Job) => Promise<unknown>;
```

**The job `print-copy`.** It opens the databases with `openAuditDatabases(centralDatabaseUrl)` (as
`packages/summary/src/drives.ts`) and closes them at the end, also on an error. Steps: the drive
must be `ready`; read the row by `id`; no row → `skipped` (`reason` `not_found`, no write); a slot
that is not `photo` or `signature` → `skipped` (`reason` `not_image`, no write); `print_state`
`made` → log `print_copy_exists`, result `exists`, no write (TC-R1-15-48); `state` not `checked` →
set `print_state` `skipped` with the audit event of P12, log `print_copy_skipped` with `reason`
`replaced` (or the state); else `store.read(object_key, size_bytes)`: `undefined` →
`file_missing`; SHA-256 not `sha256` → `checksum_mismatch`; `makePrintCopy`; `store.put(
newPrintKey(driveCode), bytes, 'image/jpeg')`; then 1 `withAudit` transaction with the context
`{ actorId: 'file-print', actorRole: 'system', ip: null, device: null, requestId: jobId, action:
'application.file_print_copy_made', objectType: 'application_file', objectId: candidate_id,
newValue: { slot, sizeBytes, quality } }` and the update `print_key`, `print_size_bytes`,
`print_sha256`, `print_state = 'made'` where `id` and `state = 'checked'` and `print_state =
'none'`. Log `print_copy_made`. An error throws a `PrintJobError` (a `FileStorageError` becomes
`storage_unavailable`); BullMQ tries again. The codes `unreadable`, `checksum_mismatch`,
`print_too_large` and `file_missing` cannot succeed on a retry (owner fix, PR #62): they mark the
row at once and the processor throws a BullMQ `UnrecoverableError` (1 attempt). When `lastAttempt`
is true or the code is one of these, before the throw: 1
`withAudit` transaction sets `print_state` `failed` with the action
`application.file_print_copy_failed` and `newValue` `{ code }`, and logs `print_copy_failed`. The
worker logs each failed attempt with `logFailures(worker, logger, 'file_print')` (the name and the
code of the error only).

**The worker.** With `config.files === null`: no print worker and the warn line
`file_print_worker_disabled`. Else: 1 `Worker` on `file-print` (concurrency 2), 1 `Worker` on
`file-print-sweep` (concurrency 1), 1 `Queue` object for each, and with `schedule` the scheduler
`file-print-sweep` each `FILE_PRINT_SWEEP_INTERVAL_MS` with `SUMMARY_TEMPLATE_OPTIONS`. The `add`
of the sweep uses the job ID `print-<driveCode>-<fileId>`, 5 attempts and exponential backoff
5000 ms (the same options as the API; BullMQ does not add a job ID that the queue has). The
telemetry job names get `print-copy` and `file-print-sweep`. `WorkerOptions` gets `fileStore?:
FileStore` (a test option, as `store`). The worker store has request timeout 30000 ms and 3
attempts.

- [ ] **Step 1 (red).** `file-print-world.ts`: PostgreSQL of `@prb/test-world` with 1 drive
      database, Redis, `startObjectStore()`, the worker with a queue prefix, and the helpers
      `checkedFile(slot, bytes)` (puts the object with the root keys and inserts a `checked` row as
      the superuser with the guard off), `addPrintJob(fileId, opts?)` (backoff 20 ms in the tests),
      `waitForJob(jobId)`, `objectAt(key)`, `fileRow(id)`, `events()`, `lines()`. Tests in
      `file-print.test.ts`:
  - `TC-R1-15-45 makes the print copy of a photo` (the object at `print_key`, a new key
    `print/<driveCode>/<26 characters>` that is not the object key; baseline, 138 × 177, 3
    components, no EXIF, no ICC, at most 25600 bytes; `print_state` `made`, `print_size_bytes` and
    `print_sha256` of the object; 1 audit row `application.file_print_copy_made` with `actor_role`
    `system`, `actor_id` `file-print`, `ip` null; 1 line `print_copy_made` with no key);
  - `TC-R1-15-46 makes the print copy of a signature` (350 × 90, at most 10240 bytes);
  - `TC-R1-15-48 the same job again changes nothing` (a second job with the same data and another
    job ID: no new object, no new audit row, the row is equal, line `print_copy_exists`);
  - `TC-R1-15-49 a replaced file gets no print copy` (`skipped`, the line with `reason`
    `replaced`, the audit row of P12; the job of `U2` makes its copy);
  - `TC-R1-15-50 other bytes at the key fail the job at once, with 1 attempt` (1 attempt; no print
    object; `failed`; 1 audit row `application.file_print_copy_failed` with `new_value` exactly
    `{ "code": "checksum_mismatch" }`; line `print_copy_failed`);
  - `TC-R1-15-52 an EXIF, a CMYK and a P3 photo give a plain copy`;
  - `TC-R1-15-53 the job waits for a storage that does not answer` (the store stopped for attempts
    1 and 2, each with a failure line that has the error name and no address; started before
    attempt 3; the copy is made);
  - `TC-R1-15-51 (sweep) the sweep queues each checked photo and signature with print_state none`
    (2 rows with no job, 1 document row, 1 `made` row: exactly 2 jobs; a second sweep adds none);
  - `no log line and no span has a key or a checksum` (`expectNoFileSecret` of
    `@prb/files/test-support`).
  - `file-print-config.test.ts`: `TC-R1-15-43 (worker) the worker reads the file settings`:
    with all `FILES_S3_*` set, `config.files` has the defaults; with no `FILES_S3_BUCKET`,
    `config.files` is `null`; with `FILES_S3_BUCKET` and `READ_LINK_TTL_SECONDS` `301`, a
    `ConfigError` names `READ_LINK_TTL_SECONDS`; the worker with `files` `null` starts and writes
    `file_print_worker_disabled`.
- [ ] **Step 2.** Run `pnpm --filter worker exec vitest run test/file-print.test.ts
test/file-print-config.test.ts`. Expected: FAIL (`QUEUES.filePrint` is `undefined`; no
      processor). Commit: `test(red): TC-R1-15-45, TC-R1-15-46, TC-R1-15-48, TC-R1-15-49,
TC-R1-15-50, TC-R1-15-52, TC-R1-15-53`.
- [ ] **Step 3 (green).** Write the 2 job functions, the processor and the worker changes.
- [ ] **Step 4.** Run `pnpm --filter @prb/files test`, `pnpm --filter worker test`. Expected:
      PASS. Commit: `feat(worker): print copy of the photo and the signature (R1-15)`.

## Task 12: The whole flow: API, storage and worker

**Depends on:** Tasks 9, 11. **Test cases:** TC-R1-15-41, -51.

**Files:**

- Create: `apps/api/test/e2e/files-flow.e2e.test.ts`
- Modify: `apps/worker/package.json` only if the package has no export of `startWorker` that
  `apps/api/test/e2e/account-flows.e2e.test.ts` can use (check how that file starts the worker and
  do the same).

- [ ] **Step 1 (red; this task is a guard task).**
  - `TC-R1-15-41 the audit log has each step of an upload and the chain check passes`: the worker
    is not started; `link`, `putFile`, `confirm` of the photo of `P1`; start the worker with the
    queue prefix of the world; wait for `print_state` `made`. The `audit_event` rows of `P1` in
    the drive database, in order: `application.file_link_issued`, `application.file_added`,
    `application.file_print_copy_made` (the last with `actor_role` `system`, `actor_id`
    `file-print`, `ip` null). The `audit_change` rows of `application_file`: 1 `INSERT` and 2
    `UPDATE`. The chain check of the drive database passes (the function that
    `apps/api/test/draft-audit.test.ts` uses for TC-R1-14-47) (Review Focus line 3).
  - `TC-R1-15-51 a confirm does not depend on the queue Redis`: the candidate group runs with a
    second Redis for the queue (`REDIS_QUEUE_URL`, as `apps/api/test/queue-redis-world.ts`); stop
    that Redis; `up` of a photo gives `200`; 1 line `print_job_not_queued`; the row is `checked`
    with `print_state` `none`. Start the queue Redis and the worker; run 1 sweep (add the job
    `file-print-sweep` by hand); the copy is made.
- [ ] **Step 2.** Run `pnpm --filter api exec vitest run test/e2e/files-flow.e2e.test.ts`. Record
      the result. Commit: `test(red): TC-R1-15-41, TC-R1-15-51` (when a test passes at once, the
      message says so: `test: TC-R1-15-41, TC-R1-15-51 (guard, green at once)`).
- [ ] **Step 3 (green).** Repair each failure in the product code of Tasks 8 and 11.
- [ ] **Step 4.** Run `pnpm --filter api test`, `pnpm --filter worker test`. Expected: PASS.
      Commit: `fix: ...` for each repair, or no commit.

## Task 13: Portal: the browser encoder, the source check and the API calls

**Depends on:** Tasks 4, 6. **Test cases:** TC-R1-15-57, -58.

**Files:**

- Create: `apps/portal/components/apply/upload/encode.ts`, `source.ts`, `messages.ts`, `put.ts`
- Modify: `apps/portal/lib/candidate-api.client.ts`, `apps/portal/package.json` (`@prb/files`)
- Create (tests): `apps/portal/test/upload-encode.test.ts`, `upload-source.test.ts`,
  `upload-api.test.ts`, `upload-messages.test.ts`

**Interfaces (exact):**

```ts
// encode.ts
export const BROWSER_QUALITIES = [
  0.92, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3,
] as const;
// A quality above the maximum and the next below the minimum: 5 bisect steps between them before
// too_small (owner fix, PR #62).
export const BISECT_STEPS = 5;
export type EncodeResult =
  { ok: true; blob: Blob; quality: number } | { ok: false; code: 'too_small' | 'too_large' };
/** The first quality of the list whose blob size is from minBytes to maxBytes. A size below minBytes stops with too_small (no padding). */
export function encodeWithinLimits(
  encode: (quality: number) => Promise<Blob>,
  limits: { minBytes: number; maxBytes: number },
): Promise<EncodeResult>;

// source.ts
export const SOURCE_MAX_BYTES = 15 * 1024 * 1024;
export type SourceCode =
  'source_type' | 'source_small' | 'source_large' | 'too_small' | 'too_large';
/** A photo or signature source: JPEG or PNG, at most 15 MB, at least the pixel size of the limits. */
export function checkImageSource(
  limits: SlotLimits,
  source: { type: string; sizeBytes: number; widthPx: number; heightPx: number },
): SourceCode | null;
/** A document: a type of the limits and a size in the limits. */
export function checkDocumentSource(
  limits: SlotLimits,
  source: { type: string; sizeBytes: number },
): SourceCode | null;

// messages.ts
/** The text of a code with the limits in KB (1 decimal for the file size). */
export function uploadErrorText(
  lang: Lang,
  code: string,
  context: { title: string; limits: SlotLimits; sizeBytes?: number; expected?: string },
): string;

// put.ts: XMLHttpRequest, because fetch has no upload progress. It does not set Content-Length (the browser sets it).
export function putFile(
  link: UploadLink,
  blob: Blob,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<'ok' | 'failed'>;

// candidate-api.client.ts
export interface UploadLink {
  uploadId: string;
  slot: string;
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}
export type UploadLinkResult =
  | { status: 'ok'; link: UploadLink }
  | { status: 'invalid'; code: string; params: Record<string, unknown> } // 422 file_invalid
  | {
      status: 'refused';
      code: 'drive_not_open' | 'document_not_needed' | 'too_many_uploads' | 'slot_not_found';
    }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'failed' };
export function requestUploadLink(
  driveCode: string,
  body: { slot: string; contentType: string; sizeBytes: number; sha256: string },
): Promise<UploadLinkResult>;
export type UploadConfirmResult =
  | { status: 'ok'; view: DraftView }
  | { status: 'invalid'; code: string; params: Record<string, unknown> }
  | { status: 'refused'; code: 'draft_changed' | 'drive_not_open' | 'upload_expired' }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'failed' };
export function confirmUpload(
  driveCode: string,
  uploadId: string,
  version: number,
): Promise<UploadConfirmResult>;
export function loadFileLink(driveCode: string, slot: string): Promise<string | undefined>; // the url
```

- [ ] **Step 1 (red).**
  - `TC-R1-15-57 the encoder picks the highest quality that fits and never pads`: (a) 60000 at
    0.92 and 48000 at 0.85 → the blob of 0.85, and the fake encoder was called 2 times; (b) 9000 at
    0.92 → `too_small`, 1 call; (c) 60000 at each quality → `too_large`, 13 calls (down to 0.3); a gap (above the maximum at
    one quality, below the minimum at the next) → a bisect of 5 steps between them before
    `too_small`.
  - `TC-R1-15-58 the source check gives the code of the browser text`: JPEG 1000 × 1000 → `null`;
    PNG 138 × 177 → `null`; PNG 137 × 177 → `source_small`; GIF → `source_type`; 15 MB + 1 byte →
    `source_large`; a PDF of 99 KB → `too_small`, 100 KB and 300 KB → `null`, 301 KB →
    `too_large`; a document of type `image/png` → `source_type`.
  - `upload-api.test.ts` (fake `fetch`): each status of the 3 calls maps to its result; a body of
    another shape gives `failed`; `loadFileLink` gives `undefined` for `404`.
  - `upload-messages.test.ts`: `TC-R1-15-59 (portal) each code has a text with the limits in KB`:
    `too_small` for the photo with 10137 bytes is "The photo must be 10 KB to 50 KB. Your file is
    9.9 KB."; `wrong_type` with `expected` `application/pdf` is "This file is not a PDF."; an
    unknown code gives `upload.error.failed`; each code in `bn` has Bengali letters.
- [ ] **Step 2.** Run `pnpm --filter portal exec vitest run test/upload-encode.test.ts
test/upload-source.test.ts test/upload-api.test.ts test/upload-messages.test.ts`. Expected:
      FAIL (the modules do not exist). Commit: `test(red): TC-R1-15-57, TC-R1-15-58`.
- [ ] **Step 3 (green).** Write the 4 modules and the 3 calls. They import only `@prb/files/pure`
      from `@prb/files`.
- [ ] **Step 4.** Run `pnpm --filter portal test`. Expected: PASS. Commit:
      `feat(portal): browser encoder, source check and upload calls (R1-15)`.

## Task 14: Portal: the upload step, the crop dialog and the CSP

**Depends on:** Tasks 9, 13. **Test cases:** TC-R1-15-60, -61, -62, -63, -64, -65, -68, -69, -70.

**Files:**

- Create: `apps/portal/components/apply/upload/UploadStep.tsx` (client), `UploadField.tsx`
  (client), `CropDialog.tsx` (client), `crop-math.ts`, `useUpload.ts`, `FilePreview.tsx` (client),
  `ReadOnlyFiles.tsx`
- Modify: `apps/portal/components/apply/ApplyScreen.tsx`, `ApplyFrame.tsx`, `SectionForm.tsx` (the
  step after the last section is `uploads`), `apps/portal/lib/drive-paths.ts`,
  `apps/portal/proxy.ts`, `apps/ui-gallery/proxy.ts` (the same bytes),
  `apps/portal/e2e/profile/services.ts`, `e2e/profile/proxy.ts` (`FILES_PORT`),
  `apps/portal/playwright.config.ts` (the setting `FILES_S3_PUBLIC_ENDPOINT` of the portal server)
- Create (tests): `apps/portal/test/proxy-csp.test.ts`, `upload-crop-math.test.ts`,
  `e2e/profile/drives/upload-world.ts`, `upload-crop.spec.ts`, `upload-flow.spec.ts`,
  `upload-errors.spec.ts`

**Interfaces (exact):**

```ts
// lib/drive-paths.ts
export const UPLOADS_STEP = 'uploads';

// ApplyFrame.tsx: the list of steps is the sections of the form and then the step `uploads`
// (title t(lang, 'upload.stepTitle')). Its state: `complete` when each item of view.files is
// `checked`, `not_started` when none is, else `incomplete`.
export function currentSectionOf(view: DraftView, sectionParam: string | undefined): string;
// the query value when it is a section ID or 'uploads'; else the first section that is not
// complete; else 'uploads'.

// crop-math.ts (pure)
export interface CropState { x: number; y: number; zoom: number } // the top left of the crop area in source pixels
export function initialCrop(source: { widthPx: number; heightPx: number }, target: { widthPx: number; heightPx: number }): CropState;
/** Keeps the crop area inside the source. zoom from 1 (the largest area) to the zoom at which 1 source pixel is 1 target pixel. */
export function moveCrop(state: CropState, change: { dx?: number; dy?: number; zoomBy?: number }, source: ..., target: ...): CropState;

// proxy.ts
/** The origin of FILES_S3_PUBLIC_ENDPOINT when it is an http or https URL, else undefined. */
function storageOrigin(): string | undefined;
// buildCsp(nonce): with an origin, img-src is `'self' blob: data: <origin>` and connect-src is `'self' <origin>`.
```

**Behaviour.**

- `UploadStep` shows 1 `UploadField` for each item of `view.files`, in order. `FileUpload` props:
  `kind`, `title` (the label of the item), `spec` (type, KB range, pixel size from `limits`),
  `accept` (`image/jpeg,image/png` for the photo and the signature; the types of the limits for a
  document), `required`, `removable={false}`, `onRetry`, `preview`.
- Photo and signature: choose → `createImageBitmap` → `checkImageSource` → `CropDialog` → a canvas
  of exactly `widthPx` × `heightPx` → `encodeWithinLimits(q => canvas.toBlob('image/jpeg', q))` →
  upload. Document: `checkDocumentSource` → upload. An error of a check shows at once and sends no
  request.
- Upload (`useUpload`): SHA-256 with `crypto.subtle.digest`, `requestUploadLink`, `putFile` (the
  progress goes to `FileUpload`), `confirmUpload` with `view.version`, then `router.refresh()`.
  `useBusy` of `lib/use-busy.ts` gives 1 run at a time for the page: a second press does nothing,
  and the confirms go one after the other (Q15). A failed PUT or a network error shows
  `upload.error.network` and "Try again"; the retry asks for a new link. `409` `draft_changed`:
  the text and a reload, as the section form does.
- `CropDialog` is a native `<dialog>` opened with `showModal()` (the browser keeps the focus in
  it; Escape closes it). Pointer drag moves the picture; the arrow keys move it by 1 % of the
  source (10 % with Shift); `+` and `-` zoom; Enter and the button `upload.crop.usePhoto` confirm;
  the buttons have at least 48 px. After the close the focus goes back to the choose button. The
  canvas has a text alternative with `upload.crop.help`. No inline style: the sizes are canvas
  attributes and CSS classes.
- `FilePreview` asks `loadFileLink` after the mount and shows an `img` with `width`, `height` and
  `alt` (`upload.previewAlt`). The HTML of the server has no link. After a crop, the preview is a
  `blob:` URL of the new file.
- "Save and continue" on the step: with a `missing` item, an `ErrorSummary` with 1 line
  `upload.missing` for each, linked to the field; with none, the notice `upload.stepDone` (P17).
- A drive that is not open: `ReadOnlyFiles` shows each `checked` file with its preview (photo and
  signature) or its size (document), with no input and no button.
- E2E services: `startObjectStore({ hostPort: FILES_PORT })`, `allowOrigin(E2E_ORIGIN)`, the
  settings `FILES_S3_*` with `filesKeys` in `process.env` before `createApp`; the state file gets
  `PRB_E2E_FILES_ENDPOINT` and the root keys for the helpers. No print worker in the e2e run.

- [ ] **Step 1 (red).**
  - `proxy-csp.test.ts`: `TC-R1-15-69 (proxy) the CSP adds only the storage origin`: with
    `FILES_S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000/x`, `img-src` is `'self' blob: data:
http://127.0.0.1:9000` and `connect-src` is `'self' http://127.0.0.1:9000`; each other
    directive is equal to the policy with no setting; a value `javascript:alert(1)` or `*` adds
    nothing; with no setting the policy is the old text. The tests `TC-R1-38-83 (csp copy)` of
    `apps/ui-gallery` and `TC-R1-44-77 (proxy)` stay green (the 2 files have the same bytes and
    import nothing from `lib/`).
  - `upload-crop-math.test.ts`: the crop area stays in the source at each edge and each zoom.
  - `upload-crop.spec.ts`: `TC-R1-15-60 crops a photo in the browser and uploads it` (the preview
    has `naturalWidth` 138 and `naturalHeight` 177; the state "done" with the size in KB; the
    drive database has 1 `checked` photo row; the stored object is a JPEG of 138 × 177 in the
    limits); `TC-R1-15-61 the crop works with the keyboard only` (Tab, Enter, the file chooser,
    arrow keys, `+`, `-`, Enter; open again and Escape; `document.activeElement` is in the dialog
    while it is open and is the choose button after the close).
  - `upload-flow.spec.ts`: `TC-R1-15-62 shows the progress and sends 1 upload for 2 presses` (CDP
    `Network.emulateNetworkConditions` at 400 kbit/s; a `progress` element with an accessible name
    whose `value` goes up in 2 reads; exactly 1 `POST .../files` and 1 `PUT`);
    `TC-R1-15-63 a cut upload can be tried again` (`page.route` aborts the first `PUT`; the text
    "The upload stopped. Check your connection and try again."; "Try again"; then "done" and 1
    `checked` row); `TC-R1-15-68 the step needs each required file and keeps the files` (the
    `ErrorSummary` names the photo and the signature; after 2 uploads the notice `upload.stepDone`;
    after log-out and log-in both files show "done" with "Replace" and no "Remove", and the
    preview request goes to the storage origin with `X-Amz-Signature`);
    `TC-R1-15-69 the page has no key and no link, and the CSP allows only the storage` (the HTML
    of the document request has no `files/` and no `X-Amz-`; the CSP header; no console message
    with `Content Security Policy`); `TC-R1-15-70 a closed drive shows the files read-only` (the
    e2e clock after `closesAt`; the previews load; no `input[type=file]`, no "Choose", no
    "Replace").
  - `upload-errors.spec.ts`: `TC-R1-15-64 the browser refuses a wrong source at once` (a GIF and a
    PDF of 99 KB; the texts; no request to the API files routes and none to the storage origin);
    `TC-R1-15-65 the server check shows in the field` (`P7` in `t_docs_2024`; `a.pdf` of 204800
    bytes that is not a PDF; "This file is not a PDF."; the state "error" with "Try again").
- [ ] **Step 2.** Run `pnpm --filter portal exec vitest run test/proxy-csp.test.ts
test/upload-crop-math.test.ts`, then `pnpm turbo run build --filter=portal` and
      `pnpm --filter portal exec playwright test e2e/profile/drives/upload-crop.spec.ts
e2e/profile/drives/upload-flow.spec.ts e2e/profile/drives/upload-errors.spec.ts`. Expected:
      FAIL (no storage origin in the CSP; no upload step). Commit:
      `test(red): TC-R1-15-60 to TC-R1-15-65, TC-R1-15-68, TC-R1-15-69, TC-R1-15-70`.
- [ ] **Step 3 (green).** Write the components, the CSP change in both `proxy.ts` files and the
      e2e services.
- [ ] **Step 4.** Run `pnpm --filter portal test`, `pnpm --filter ui-gallery test`,
      `pnpm turbo run build --filter=portal --filter=ui-gallery`,
      `pnpm --filter portal test:e2e`. Expected: PASS. Commit:
      `feat(portal): upload step with browser crop (R1-15)`.

## Task 15: Bengali, accessibility, source rules, dev stack and README

**Depends on:** Task 14. **Test cases:** TC-R1-15-66, -67.

**Files:**

- Create: `apps/portal/e2e/profile/drives/upload-bengali.spec.ts`, `upload-a11y.spec.ts`,
  `packages/repo-tests/src/uploads-source.test.ts`
- Modify: `infra/dev/docker-compose.yml` (only if CORS needs the server flag), `README.md`,
  `packages/repo-tests/src/application-draft-source.test.ts` (only if a folder list needs
  `packages/files/src`)

- [ ] **Step 1 (red).**
  - `TC-R1-15-66 the upload step is in Bengali` (Review Focus line 4): `/bn/drives/wbp_cons_2024/apply?section=uploads`;
    `html[lang="bn"]`; the step title, each button, each limit line and the error text of a file
    that is too large have Bengali letters and no English word of `en.json` for the same key; the
    numbers of the limits follow `formatNumber` of `@prb/ui`.
  - `TC-R1-15-67 the upload step has no axe violation and fits 320 px`: axe in the states empty,
    crop dialog, uploading (the PUT is held by `page.route`), done, error; at 1280 px, at 320 px
    and with the text at 200 %; `document.documentElement.scrollWidth <= clientWidth` at 320 px;
    each button has at least 48 px.
  - `uploads-source.test.ts`:
    `TC-R1-15-31 (source) no product file removes a storage object`: no file of `apps/*/src`,
    `apps/portal/components`, `packages/files/src` (without `test-support`) has `DeleteObject`,
    `DeleteObjects` or `DeleteBucket`;
    `TC-R1-15-17 (source) the log calls of the item have no key field`: no log call in
    `apps/api/src/application/application-files.service.ts`, `packages/files/src/jobs` and
    `apps/worker/src/processors/file-print.processor.ts` has the words `objectKey`, `object_key`,
    `printKey`, `print_key`, `url`, `sha256` or `err:`;
    `TC-R1-15-43 (source) the S3 keys come only from the settings`: the names
    `FILES_S3_ACCESS_KEY_ID` and `FILES_S3_SECRET_ACCESS_KEY` are only in
    `packages/files/src/config.ts`, in tests, in `.env.example` and in `README.md`;
    `no product file imports sharp or @prb/files/test-support` (P14); `no file of apps/*/src calls
FileStoreHolder.use` (P8); `packages/files/src/pure.ts and its imports have no node: import`;
    `apps/portal imports only @prb/files/pure from @prb/files`; `packages/config is not changed`
    is not a test (the reviewer checks the diff).
- [ ] **Step 2.** Run the 2 Playwright files and
      `pnpm --filter @prb/repo-tests exec vitest run src/uploads-source.test.ts`. Record the
      result. Commit: `test(red): TC-R1-15-66, TC-R1-15-67`.
- [ ] **Step 3 (green).** Repair each failure. Dev stack (L8): the bucket `prb-dev` exists. For
      the CORS of the development store use the result of the probe of Task 5: (a) the bucket CORS
      with 1 line in `s3-init` (the origin `http://localhost:3101`), or (b) the server flag
      `-s3.allowedOrigins=http://localhost:3101` in the command of the service `s3`. If the
      compose file cannot set it, write the manual step in the README. README "Run locally": the
      10 settings with their defaults; the worker makes the print copies; the development store
      has no login (each key is accepted and an object can be read with no signature: development
      only); the runbook note "a row with `print_state` `failed`: repair the cause, then set
      `print_state` to `none` with a named SQL login; the sweep queues it" (the old job ID must be
      removed from the failed set of the queue first).
- [ ] **Step 4.** Run `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test:ci
--filter=@prb/files --filter=api --filter=worker --filter=portal --filter=@prb/repo-tests`,
      `pnpm --filter @prb/repo-tests test:dev-stack`, `pnpm --filter portal test:e2e`. Expected:
      PASS; line coverage as P19. Commit:
      `feat: upload step in Bengali, accessibility checks and docs (R1-15)`.

---

## Design conflicts / open questions for the owner

The plan changes no decision of the design. These points need an answer of the project owner. The
lead agent takes them to the owner. Until then the plan uses the proposal.

| No.  | Design section      | Point                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OQ1  | §12.1, §16          | **Virus scan.** The design names type, size and dimensions only. A PDF with a valid form can hold malware for a staff member who opens it. Options: (a) no scan; the checks of this item, and P15 (a document link downloads, it does not open in the storage origin); (b) a ClamAV container that the worker calls before the state `checked` (a new service to run and to update, and a new state `scanning`); (c) the malware scan of the cloud storage (for example GuardDuty Malware Protection for S3 or Defender for Storage) with a `scan_state` column in a later migration. **Recommendation:** (c), decided with the cloud (open item 2, R1-32); until then (a), and no staff screen opens a document before a scan exists (R1-25 and later). |
| OQ2  | §12.1 (Q5)          | **Retention of replaced, refused and never-confirmed objects, and of orphan print objects** (a print job that stops between the put and the row update leaves 1 object with no row). R1-15 removes no object and never serves these objects. The owner decides the retention; a later item adds the cleanup job. Personal data stays in the storage until then.                                                                                                                                                                                                                                                                                                                                                                                          |
| OQ3  | §8.1 (Q4)           | **Document default.** The lead gives PDF, 100 KB to 300 KB (legacy). The mockup p12 says "PDF, up to 500 KB". The plan uses 100 KB to 300 KB; a drive can change it for each document. If the owner wants 500 KB, the default changes before the first drive with a document is published (the defaults are frozen with `formatVersion` 1).                                                                                                                                                                                                                                                                                                                                                                                                              |
| OQ4  | §8.1 (Q1)           | **1 KB is 1024 bytes** (10 KB = 10240 bytes). If the Board counts 1000 bytes, the limits of each drive change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| OQ5  | §12.1 (Q2)          | **The pixel size is exact** (138 × 177, 350 × 90). The browser crop makes it. A file of another size is refused, also a file that a candidate made with another tool.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| OQ6  | §12.1               | **"The database stores only the file key, the size, the type and the checksum."** The table also has the slot, the state, the configuration version, 2 times, the upload ID, the refusal code and the 4 print columns. They are needed to run the flow. It has no file name, no pixel size and no content. Is this reading of the sentence correct?                                                                                                                                                                                                                                                                                                                                                                                                      |
| OQ7  | §14, L10 (Q9)       | **Key and checksum in the audit tables.** `audit_change` holds the whole row of `application_file`, with `object_key` and `sha256`, because a trigger records each column. `audit_event` of `application.file_added` holds the `sha256` (TC-R1-15-20). No log line and no span holds them. If the owner wants no key in `audit_change`, the redaction list needs a new entry and a new migration.                                                                                                                                                                                                                                                                                                                                                        |
| OQ8  | §12.1               | **Colour of the print copy.** `jpeg-js` has no colour management. A source with a Display P3 profile gives a copy with no profile and the same pixel values (a small colour shift). The browser crop writes sRGB, so only a file from another tool has this. Accept, or refuse a JPEG with an ICC profile that is not sRGB?                                                                                                                                                                                                                                                                                                                                                                                                                              |
| OQ9  | §12.1 "about 25 KB" | **Print copy values (Q10):** a fixed print size, photo 138 × 177 px and signature 350 × 90 px (the legacy pixel sizes; the whole image is scaled with an area average to fit inside, the aspect ratio kept, the free space white, nothing cut: owner decision 2026-12-12), quality 85; the caps 25600 bytes and 10240 bytes stay as a safety limit (quality 80 down to 50 only over the cap). Item gate ruling B; the owner confirms the numbers. The printers of the admit cards can need another size or a DPI value.                                                                                                                                                                                                                                  |
| OQ10 | §12.1               | **"A candidate or a staff member gets a file ... after a permission check."** R1-15 gives the read link to the candidate only. The staff read link comes with the first staff screen that shows a file (R1-25), with its permission.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| OQ11 | §6.2                | **No step after the upload step until R1-16 (P17).** "Save and continue" shows a success notice. TC-R1-15-68 "the next step opens" moves to R1-16.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| OQ12 | §16.1               | **Encryption at rest and the private bucket are infrastructure.** The link does not sign an encryption header; the bucket needs default encryption (SSE-S3 or SSE-KMS), "block public access" and CORS for the portal origin only. R1-32 must set them. The development store has no login.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| OQ13 | §17.1               | **A print job that fails 5 times stays `failed`** (for example a storage that is down for more than about 75 s). The repair is manual (README). An alert on `print_copy_failed` comes with R1-33. R1-17 must not wait without end for `print_state` `made`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| OQ14 | proposals           | **Proposals of the test designer that the plan uses and the owner did not decide:** no grace time after the close (Q6); no "Remove", only "Replace" (Q7); a file of a document that is no longer required stays and shows again (Q8); no padding of a small JPEG (Q11); 20 links for each candidate and drive in 1 hour (Q12); sources JPEG and PNG up to 15 MB, no HEIC (Q13); no lock test before R1-16 (Q14).                                                                                                                                                                                                                                                                                                                                         |
| OQ15 | §8.2                | **Code names.** The plan keeps the engine code `reserved_id` and adds `duplicate`, `min_above_max`, `below_min` and `above_max` for the new keys (P2). The lead tells the test designer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Self-check of the plan

- Each of the 70 test cases has 1 owner task and a test name with its ID (table "Test case →
  task").
- Each data change has an audit test: link (TC-R1-15-07), accept and draft version (TC-R1-15-20),
  refusal (TC-R1-15-42), replace (TC-R1-15-31), print copy made, failed and skipped (TC-R1-15-45,
  -50, -49), the whole order and the chain (TC-R1-15-41), direct SQL (Task 3).
- Each of the 3 endpoints has the test for a caller with no session, with an expired session, with
  a session of the admin group and with another `Origin` (TC-R1-15-16), and for the file of another
  candidate (TC-R1-15-27, TC-R1-15-39).
- Values from the design and the lead: link 300 s, read link 60 s, confirm 1800 s, 20 links in 1
  hour, body 1024 bytes, 10240 to 51200 bytes and 138 × 177 px, 10240 to 30720 bytes and 350 × 90
  px, 102400 to 307200 bytes, print copy 25600 and 10240 bytes, 5 attempts, backoff 5000 ms, sweep
  60 s.
- Not changed: `.github/workflows/ci.yml`, `packages/config`, `apps/console`, the published drive
  files, the account behaviour (P9 adds 1 read-only field).
