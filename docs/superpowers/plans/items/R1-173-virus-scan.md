# R1-173 Staff open a file only after a clean virus scan: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or
> superpowers:executing-plans. Steps use checkbox syntax.

This file is written in ASD-STE100 Simplified Technical English.

**Goal:** A member of staff gets the link of an uploaded file of a candidate only when AWS says that the file is
clean.

**Architecture:** AWS GuardDuty Malware Protection for S3 writes the result as a tag of the object. At the press,
the admin group of the API reads this tag and then decides. `@prb/files` reads the tag and gives 1 word. The
helpdesk service gives the link or refuses it with an audit event. The file route of the console shows the text.

**Tech stack:** the present one. No new package. No migration. No change of the portal.

**Owner decision:** 2 January 2027, before the first real drive opens on 10 January 2027.

## Facts

### AWS (read on 2 January 2027)

| Fact                                                                                                                                  | Page of the AWS documentation           |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| The tag key is `GuardDutyMalwareScanStatus`. 5 values: `NO_THREATS_FOUND`, `THREATS_FOUND`, `UNSUPPORTED`, `ACCESS_DENIED`, `FAILED`  | "Monitoring S3 object scans"            |
| A file with a password is `UNSUPPORTED`                                                                                               | "Monitoring with Amazon EventBridge"    |
| The tag is an option of the set-up. An object that came before the option was on gets no tag                                          | "Enabling S3 object tagging"            |
| Old objects are not scanned. `SendObjectMalwareScan` scans 1 old object. The page does not say if this scan writes the tag            | "On-demand S3 malware scan"             |
| `PutObject` and `CopyObject` start a scan, also of a new version                                                                      | "How Malware Protection for S3 works"   |
| `GetObjectTagging` needs `s3:GetObjectTagging`. The answer has the version ID of the object in a bucket with versioning               | S3 API, `GetObjectTagging`              |
| A `PUT` with the header `x-amz-tagging` needs `s3:PutObjectTagging`                                                                   | S3 API, `PutObject`                     |
| The sample bucket policy has 2 parts: `NoReadUnlessClean` (nobody reads a file with no clean tag) and `OnlyGuardDutyCanTagScanStatus` | "Using tag-based access control (TBAC)" |

### The code

| Caller of `presignGet`                                                                   | Who opens the file                        | Check in this item |
| ---------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------ |
| `helpdesk/helpdesk.service.ts` `fileLink`                                                | **Staff, a file of a candidate**          | **Yes**            |
| `application/application-files.service.ts` `readLink`                                    | The candidate, their own file             | No                 |
| `application/earlier-documents.service.ts` `readLink`                                    | The candidate, their own file             | No                 |
| `application/application-pdf.service.ts`, `application/application-draft-pdf.service.ts` | The candidate, a PDF that our worker made | No                 |
| `official-pdf/official-pdf.service.ts` `readLink`                                        | Staff, the official PDF from staff        | No (question 2)    |
| `drives/public-drives.service.ts` `officialPdfLink`                                      | The public, the approved official PDF     | No (question 2)    |

There are no more callers in the product code. No other route of the admin group gives a file of a candidate or its
bytes: the exports are CSV files of the database, and no staff route gives the application PDF.

Each object key is `files/<drive>/<128 random bits>` and the server chooses it. The upload link signs the size and
the SHA-256 of the content. So a second `PUT` with the same link can only write the same bytes again.

The local store of the tests (SeaweedFS) supports object tags: it was tried. With a second `PUT`, the tag goes away.
In a bucket with versioning, the answer of the tag request has the version ID. The login of the files bucket in the
tests can read a tag and cannot write one.

## Decisions

- **D1. At the press, no migration.** The API asks S3 for the tag at each press. The tag is always the newest
  result, and no job must copy it. A column in the database would need a migration, an event queue and a repair job,
  and it could be old.
- **D2. Closed by default.** Only the exact value `NO_THREATS_FOUND` gives a link. Each other value (also a value
  that AWS adds later), no tag, an error and a request that is too slow (3 seconds) give no link. At the limit the API stops the request (an abort signal), so no request continues in the background.
- **D3. Only the staff route asks.** The upload, the confirm, the submit, "use the earlier document", the preview of
  the candidate, the print copy and the PDF do not read the tag and do not wait. A copy of an earlier document is a
  new object: AWS scans it again.
- **D4. The same object.** In a bucket with versioning, the answer of the tag request has the version ID. The link is
  signed for this version, so it opens the version that was checked. In a bucket with no versioning there is no
  version ID. There, the random key and the signed SHA-256 of the upload protect: the content of a key cannot change
  through the portal. What stays: a person with write rights in AWS can replace an object in the life of the link (60 seconds by default, `READ_LINK_TTL_SECONDS`, at most 300).
- **D5. The setting.** `FILES_SCAN=off|required`, only for the admin group. A wrong value always stops the start, and the error names `FILES_SCAN`. A missing or empty value is `off` only when `NODE_ENV` is `development` or `test`; with each other `NODE_ENV`, or none, it stops the start. This is the rule of R1-35 for the example secrets, and it is stricter than the rule of `TRUST_PROXY_HOPS`. A refusal at the start is better than a warning: a warning in a log is easy to miss. In a rolling deployment the old tasks continue when the new ones do not start. On a server with Docker Compose (the test server) the old container is gone, so the whole admin group is down until the line is there. With `off` in production the
  admin group writes 1 warning `files_scan_off` at its start. The documents ask for an alarm on this warning and for a check before the opening. With `off` the code sends no tag request, and the answer,
  the link and the events are the same as today.
- **D6. The present test server** runs with `NODE_ENV=production`. So it needs the line `FILES_SCAN=off` in
  `settings/api-admin.env` **before** the update. The script `make-settings.sh` writes the line for a new server. The update steps in the README of the test server and the deployment entry tell it, with a command that checks the line.
- **D7. The list of files does not show the result.** 1 candidate can have many files in many drives. This would be 1 more request for each file and page, and a result in the list can be old at the press. The page after the press shows the
  state (question 3).
- **D8. Audit.** A permitted opening writes `helpdesk.file_link_issued` today. A refusal because of the scan writes
  `helpdesk.file_link_refused` with the drive, the slot, the file ID and 1 word for the result. So staff with the
  audit view find each dangerous file that a person tried to open. With `required`, the event of a permitted opening also has `scan: clean`, so the audit log proves that the check ran. Each refusal also writes 1 warning in the log with the result word and the request ID, for an alarm: a scan that never ends makes no event in AWS. The other refusals (404, no right, drive not available, a bad setting of the store) do not change and write no event.
- **D9. The worker.** The worker reads only the photo and the signature, never a certificate. The print job checks the SHA-256. Then `makePrintCopy` decodes with `jpeg-js` (JavaScript only, limits of 4 megapixels and 64 MB) and writes a new JPEG from
  the pixels. The PDF uses only this new JPEG, in a Chromium with no JavaScript and no network. The API reads the
  bytes at the confirm and at a copy, but it only compares and looks at the first bytes and the sizes. The risk is
  low: a virus for the computer of a person does not run in these steps. So nothing waits for the scan.
- **D10. A dangerous file of a candidate.** No message, no change of the application, no deletion. Staff see the result at the press. The operator gets an alarm only when the AWS team makes a rule on the scan result (the documents say how) (question 1).
- **D11. Official PDF.** Not in this item (question 2). The file comes from a super admin and a second super admin
  approves it. A check there can stop the publication of an advertisement in the days before the opening.
- **D12. The sample policy of AWS.** Use only the part `OnlyGuardDutyCanTagScanStatus`, and add the action `s3:PutObjectVersionTagging` to it. The part
  `NoReadUnlessClean` would stop the confirm of each upload, the preview of the candidate, the print copy and the PDF.
  The documents say this clearly.

## The ways around the check

| Way                                                           | Protection                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The candidate sends the tag with the upload (`x-amz-tagging`) | The upload link does not sign this header, so S3 refuses the request. The roles of the portal also have no `s3:PutObjectTagging`. The bucket policy is the third protection |
| The candidate replaces the file after the scan                | The upload link signs the SHA-256: only the same bytes. A new object has no tag, so the check is closed again                                                               |
| Staff change the address of the file                          | The route finds the file by candidate, drive and slot in the database. No key comes from the browser                                                                        |
| Staff use an old link                                         | A link lives 60 seconds (default; at most 300) and comes only after a clean result                                                                                          |
| A tag with the right key in other letters, or with a space    | The comparison is exact                                                                                                                                                     |
| The setting is forgotten                                      | The service does not start                                                                                                                                                  |
| The setting is `off` by mistake                               | A warning at each start, an alarm on it, and a line in the checklist of the opening                                                                                         |
| The release goes back to an older one                         | The older release has no check. The documents say: go forward, or close the helpdesk permission first                                                                       |

## Answers and texts

| Result word                                         | From                                          | Answer of the API                              | Page of the console                                                       |
| --------------------------------------------------- | --------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------- |
| `clean`                                             | `NO_THREATS_FOUND`                            | `200` with the link                            | `303` to the link                                                         |
| `pending`                                           | No tag with the key                           | `409` `file_scan_pending`                      | `409`, text A                                                             |
| `threat`                                            | `THREATS_FOUND`                               | `409` `file_scan_threat`                       | `409`, text B                                                             |
| `unsupported`, `access_denied`, `failed`, `unknown` | The 3 other values, or a value we do not know | `409` `file_not_scanned`                       | `409`, text C                                                             |
| `unreadable`                                        | The tag request failed or took over 3 seconds | `503` `storage_unavailable`, `Retry-After: 30` | `503`, the present text "The file cannot be opened now. Try again later." |

- Text A: title "The virus scan is not finished", text "Wait some minutes, then open the file again. If you still see
  this page after 1 hour, tell the technical team."
- Text B: title "This file is dangerous and is blocked", text "The virus scan found a threat in this file. You cannot
  open it. Tell the technical team."
- Text C: title "The virus scan could not check this file", text "You cannot open it. The file can have a password, or
  the scan did not work. Tell the technical team."

The pages are the plain pages that the route uses today (`plainPage`): a heading, a text, the request ID and a link to
the home page. The console is English only, so there are no Bengali texts. The keys go at the end of `HELPDESK_TEXT`.

## Global constraints

- No log line, event or page has a file key, a link, a tag value that we do not know, or a value of a candidate.
- With `FILES_SCAN=off`, `helpdesk-link.test.ts` and the other tests of the helpdesk pass with no change of an
  expected value.
- The tag request runs with no open database transaction.
- The event of a refusal is committed before the answer goes out.

## File structure

| File                                                                                                                                                                                   | Change                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `packages/files/src/scan.ts` (new), `src/index.ts`                                                                                                                                     | The tag key, `ScanResult`, `scanResultOf(tags)`                                         |
| `packages/files/src/store.ts`                                                                                                                                                          | `scanOf(key)`; the option `versionId` of `presignGet`                                   |
| `packages/files/src/config.ts`                                                                                                                                                         | `loadFilesScan(env)`                                                                    |
| `apps/api/src/config.ts`, `app.factory.ts`, `helpdesk/helpdesk.module.ts`, `tokens.ts`                                                                                                 | `helpdesk.filesScan`, the token `HELPDESK_SCAN`, the warning at the start               |
| `apps/api/src/helpdesk/helpdesk.service.ts`                                                                                                                                            | The check in `fileLink`                                                                 |
| `packages/http/src/error.filter.ts`                                                                                                                                                    | The 3 new codes (409)                                                                   |
| `apps/console/lib/admin-api.server.ts`, `lib/messages.ts`, the file route                                                                                                              | The state `scan`, the texts, the pages                                                  |
| `packages/testing/src/admin-env.ts`, `object-store.ts`                                                                                                                                 | `FILES_SCAN: 'off'`; `tagObject(key, value)` and `untagObject(key)` with the root login |
| `packages/repo-tests/src/images-api.test.ts`                                                                                                                                           | `-e FILES_SCAN=off` (this test does not use `adminTestEnv`)                             |
| `apps/api/test/helpers.ts`, `helpdesk-world.ts`, 2 unit tests that build the service                                                                                                   | The new field and the 6th constructor parameter; `admin(env?)`, spread last             |
| `apps/console/e2e/admin/services.ts`, `control.ts`, `helpdesk-files.spec.ts`                                                                                                           | The control operation `file-tag` (the root login stays in the service process)          |
| `infra/test-server/make-settings.sh`, `README.md`                                                                                                                                      | The line `FILES_SCAN=off`                                                               |
| `.env.example`, `README.md`, `docs/deployment/aws-production-deployment.md`, `docs/deployment/production-setup-guide.md`, `docs/security/2026-12-r1-35-security-test.md`, `ROADMAP.md` | Documents                                                                               |

The test doubles of `FileStore` in `packages/documents/test` (3 files) get the new function. The list of the audit
events of the acceptance test (`audit-acceptance-catalog.ts`, `audit-acceptance-records.ts`) gets the new event in `refusals` (not in `actions`: these are for a successful call), and `audit-acceptance-helpdesk.test.ts` makes 1 refusal with a second admin app, because the test wants a proof of each event.

## Task 1: `@prb/files`

**Produces:**

```ts
export const SCAN_TAG_KEY = 'GuardDutyMalwareScanStatus';
export type ScanResult =
  'clean' | 'pending' | 'threat' | 'unsupported' | 'access_denied' | 'failed' | 'unknown';
/** No tag with the key: pending. 2 tags with the key, or another value: unknown. */
export function scanResultOf(tags: readonly { Key?: string; Value?: string }[] | undefined): ScanResult;

// FileStore
/** GetObjectTagging of the newest version. Each failure, also a missing object: FileStorageError. */
scanOf(key: string, options?: { signal?: AbortSignal }): Promise<{ result: ScanResult; versionId?: string }>;
presignGet(key, options?: { /* as today */; versionId?: string });

/** 'off' | 'required'. Not set or empty: 'off' in development and test, else ConfigError(['FILES_SCAN']). */
export function loadFilesScan(env: NodeJS.ProcessEnv): FilesScan;
```

`scanOf` uses the client of the calls (2 attempts). `versionId` goes into `GetObjectCommand` as `VersionId`, and only
when it is there, so each present link has the same form as today.

- [ ] Tests first: TC-R1-173-01 to 07. See them fail. Commit `test(red)`.
- [ ] Build. Run the package tests. Commit.

## Task 2: the admin group of the API

`fileLink` after the read of the row and before the event of the link:

1. `off`: go on as today.
2. `required`: `storeOf()` (a bad setting: `503` and the log line of today, no event), then `scanOf` with a limit of 3
   seconds (`HELPDESK_SCAN_TIMEOUT_MS`). The read of the drive has 5 seconds, and the console waits 10 seconds for the
   whole call. At the limit: the abort signal, and the error name `ScanTimeoutError`.
3. `clean`: go on, with the version ID for `presignGet` and `scan: 'clean'` in the event.
4. Else 1 `withAudit` with `helpdesk.file_link_refused` (object: the candidate; new value
   `{ driveCode, slot, fileId, scan }`), then 1 warning, then the
   error of the table. The warning is `helpdesk_scan_refused` with `scan` and `requestId`. For `unreadable` (the word is
   only in the service, not in `ScanResult`; a missing object is here too) it is `helpdesk_scan_unreadable` with
   `errorName`, `errorCode` (the name of the AWS error, for example `AccessDenied` or `NoSuchKey`) and `requestId`.

`loadApiConfig` reads `loadFilesScan` only in the admin group, after the key ring. `HelpdeskModule.forConfig` takes
`{ aadhaarKeys, filesScan }`. `HELPDESK_SCAN` is the 6th constructor parameter of the service, with no default.

First step of the build: `admin-env.ts`, `images-api.test.ts` and the line in `make-settings.sh` (TC-23), so that no
test is red between the tasks. A test counts the tag requests with `wrapStore`.

- [ ] Tests first: TC-R1-173-08 to 19. See them fail. Commit `test(red)`.
- [ ] Build. Run the helpdesk tests, the configuration tests and the audit acceptance tests. Commit.

## Task 3: the console

`getHelpdeskFileLink` gives `{ status: 'scan', code }` for a `409` with 1 of the 3 codes. Another `409` is
`unavailable` with the log line of today. The route shows the texts A, B and C with status `409`.

- [ ] Tests first: TC-R1-173-20 to 22. See them fail. Commit `test(red)`.
- [ ] Build. Run the unit tests and the browser test (each press opens a new tab; the setting comes from
      `control.mStart({ FILES_SCAN: 'required' })`, and the next `world.reset()` puts it back). Take the 2 pictures. Commit.

## Task 4: the settings files and the documents

- [ ] TC-R1-173-24, `.env.example` (a comment line: an active line breaks TC-R1-05-78), the 2 README files (root: the
      settings, the helpdesk section, deployment entry 36), the AWS documents:
  - the rights of `api-admin`: `s3:GetObjectTagging` and `s3:GetObjectVersion`, both always. Without the second one, a clean file in a bucket with
    versioning opens an error page of S3, and the portal does not see it. No role of
    the portal gets `s3:PutObjectTagging`;
  - what the AWS team turns on: the protection plan for the prefix `files/` with the tags, before the first upload;
    the bucket policy of D12;
  - the alarms: a threat (urgent, an EventBridge rule on the scan result: a finding needs a GuardDuty detector), a result
    tag that could not be written (high), `files_scan_off`, `helpdesk_scan_unreadable`, many `helpdesk_scan_refused`
    with `pending`;
  - a rollback removes the check; the line in the checklist of the opening;
  - what to do for a dangerous file, a file that could not be scanned, and old files;
  - the EICAR test. The portal accepts only a PDF or JPEG, so the operator replaces the object of an invented
    application on staging. No test in the repository needs the EICAR text, because the tests write the tag;
  - on staging: open a clean photo and a clean document to the end, send an upload with a forged tag.

## Not in this item

The AWS set-up, a scan engine, a message to the candidate, the deletion of files, the check of the official PDF.

## Questions for the owner

1. **A candidate sends a dangerous file. What is the later step?** (a) Staff tell the candidate by the normal way, and
   a new item adds a state "send a new file" with a message. (b) An automatic message and an automatic refusal of the
   file. (c) Only the block, as now. Recommendation: **(a)**. A scan can be wrong, so a person decides.
2. **The official PDF.** AWS scans it too (the same prefix), but nobody reads the result. (a) A later small item checks it at the approval. (b) No check. Recommendation: **(a)**, after
   the first opening.
3. **The result in the list of files.** (a) Only after the press, as now. (b) In the list, with more requests for each
   page. Recommendation: **(a)**.
4. **A certificate with a password.** The portal accepts it today, and AWS cannot scan it. So staff can never open it. (a) A small item, which must be in production **before 10 January 2027**, refuses it at the upload, with a clear text; the rule exists for the official
   PDF. (b) Accept it, and staff ask the candidate for a new file. Recommendation: **(a)**.
5. **A missing setting in production.** (a) The admin group does not start, as now: all functions
   of the staff stop until the line is there. (b) It starts with the check on and a warning: only the files stop. Recommendation: **(a)**.

## EGM plan review

3 fresh readers read the plan and the test cases on 2 January 2027, before any code: the design critic (C), the checker of
the code facts (F) and the reader who says if an engineer can build (B). C found no way around the check. B: "yes, with the
corrections".

| Finding                                                                            | Reader | Level     | Real? | Change                                                                         |
| ---------------------------------------------------------------------------------- | ------ | --------- | ----- | ------------------------------------------------------------------------------ |
| 1. A rollback removes the check, with no sign                                      | C      | Important | Yes   | Documents: section 10, entry 36                                                |
| 2. `off` in production is easy to miss                                             | C      | Important | Yes   | Alarm, checklist, `scan: clean` in the event                                   |
| 3. Without `s3:GetObjectVersion` a clean file fails outside the portal             | C      | Important | Yes   | The right is always in the list; a staging test                                |
| 4. "The old release continues" is false with Docker Compose                        | C      | Important | Yes   | D5, the update steps, question 5                                               |
| 5. A tag that never comes makes no alarm                                           | C      | Important | Yes   | Warning `helpdesk_scan_refused`; repair steps in the documents                 |
| 6. The sample policy forgets `s3:PutObjectVersionTagging`                          | C      | Minor     | Yes   | D12                                                                            |
| 7. No test for a forged tag                                                        | C      | Minor     | Yes   | TC-25                                                                          |
| 8. No test stops a new staff route with no check                                   | C      | Minor     | Yes   | TC-19 also has the list of the callers of `presignGet`                         |
| 9. The 3-second limit does not stop the request; wrong error name                  | C F B  | Minor     | Yes   | Abort signal, `ScanTimeoutError`                                               |
| 10. A missing right looks like a short fault                                       | C      | Minor     | Yes   | Alarm on `helpdesk_scan_unreadable`; the page stays                            |
| 11. AWS gives no alarm by itself                                                   | C      | Minor     | Yes   | D10, the documents                                                             |
| 12. 60 seconds is only the default                                                 | C      | Nit       | Yes   | D4 and the table                                                               |
| 13. `images-api.test.ts` does not use `adminTestEnv`                               | F B    | Important | Yes   | File table, Task 2                                                             |
| 14. An active line in `.env.example` breaks a test                                 | F B    | Important | Yes   | A comment line                                                                 |
| 15. The API test world cannot set `required`                                       | F B    | Important | Yes   | `admin(env?)`                                                                  |
| 16. The browser test cannot write a tag or is not described                        | F B    | Important | Yes   | Control operation `file-tag`, Task 3                                           |
| 17. `apps/api/test/helpers.ts` and 2 unit tests build the objects by hand          | F B    | Important | Yes   | File table                                                                     |
| 18. Red tests between Task 2 and Task 4                                            | B      | Important | Yes   | The order in Task 2                                                            |
| 19. The audit list needs `refusals`                                                | F B    | Important | Yes   | File structure                                                                 |
| 20. The rule is not the one of `TRUST_PROXY_HOPS`                                  | F B    | Minor     | Yes   | D5                                                                             |
| 21. `FILES_SCAN` is the first file setting that is read at the start               | F      | Minor     | Yes   | 1 sentence in the README                                                       |
| 22. The sum of the limits is near 10 seconds                                       | F      | Minor     | Part  | 5 + 3 is less than 10. After 10 seconds staff see the `503` page: still closed |
| 23. A bad store setting and a missing object have no rule                          | F B    | Minor     | Yes   | Task 2, TC-14                                                                  |
| 24. Names of README tables, `rds-setup-findings.md`, the parameter of `plain`      | F B    | Minor     | Yes   | Task 4; done in the build                                                      |
| 25. TC-06 needs its own bucket; the audit double has no action; how to count calls | B      | Minor     | Yes   | The test cases, Task 2                                                         |
| 26. The SHA-256 check is in the print job; "18 files" is no limit                  | F      | Nit       | Yes   | D9, D7                                                                         |
| 27. AWS also scans the official PDF (the same prefix)                              | F      | Nit       | Yes   | Question 2                                                                     |

Tokens (the largest context of each reader): C about 188,000; F about 366,000; B about 312,000.
