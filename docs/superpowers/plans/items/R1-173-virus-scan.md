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
  that AWS adds later), no tag, an error and a request that is too slow (3 seconds) give no link.
- **D3. Only the staff route asks.** The upload, the confirm, the submit, "use the earlier document", the preview of
  the candidate, the print copy and the PDF do not read the tag and do not wait. A copy of an earlier document is a
  new object: AWS scans it again.
- **D4. The same object.** In a bucket with versioning, the answer of the tag request has the version ID. The link is
  signed for this version, so it opens the version that was checked. In a bucket with no versioning there is no
  version ID. There, the random key and the signed SHA-256 of the upload protect: the content of a key cannot change
  through the portal. What stays: a person with write rights in AWS can replace an object in the 60 seconds of the
  link.
- **D5. The setting.** `FILES_SCAN=off|required`, only for the admin group. With `NODE_ENV=production`, a missing,
  empty or wrong value stops the start, and the error names `FILES_SCAN`. This is the rule of `TRUST_PROXY_HOPS`. A
  refusal at the start is better than a warning: a warning in a log is easy to miss, and the old release continues to
  run when the new one does not start. In development and test, a missing value is `off`. With `off` in production the
  admin group writes 1 warning `files_scan_off` at its start. With `off` the code sends no tag request, and the answer,
  the link and the events are the same as today.
- **D6. The present test server** runs with `NODE_ENV=production`. So it needs the line `FILES_SCAN=off` in
  `settings/api-admin.env` **before** the update. The script `make-settings.sh` writes the line for a new server. The
  README of the test server and the deployment entry tell it.
- **D7. The list of files does not show the result.** 1 candidate can have 18 files for each drive. This would be 18
  more requests for each page, and a result in the list can be old at the press. The page after the press shows the
  state (question 3).
- **D8. Audit.** A permitted opening writes `helpdesk.file_link_issued` today. A refusal because of the scan writes
  `helpdesk.file_link_refused` with the drive, the slot, the file ID and 1 word for the result. So staff with the
  audit view find each dangerous file that a person tried to open. The other refusals (404, no right, drive not
  available) do not change.
- **D9. The worker.** The worker reads only the photo and the signature, never a certificate. `makePrintCopy` checks
  the SHA-256, decodes with `jpeg-js` (JavaScript only, limits of 4 megapixels and 64 MB) and writes a new JPEG from
  the pixels. The PDF uses only this new JPEG, in a Chromium with no JavaScript and no network. The API reads the
  bytes at the confirm and at a copy, but it only compares and looks at the first bytes and the sizes. The risk is
  low: a virus for the computer of a person does not run in these steps. So nothing waits for the scan.
- **D10. A dangerous file of a candidate.** No message, no change of the application, no deletion. Staff see the
  result at the press; the operator gets the alarm of AWS (question 1).
- **D11. Official PDF.** Not in this item (question 2). The file comes from a super admin and a second super admin
  approves it. A check there can stop the publication of an advertisement in the days before the opening.
- **D12. The sample policy of AWS.** Use only the part `OnlyGuardDutyCanTagScanStatus`. The part
  `NoReadUnlessClean` would stop the confirm of each upload, the preview of the candidate, the print copy and the PDF.
  The documents say this clearly.

## The ways around the check

| Way                                                           | Protection                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The candidate sends the tag with the upload (`x-amz-tagging`) | The upload link does not sign this header, so S3 refuses the request. The roles of the portal also have no `s3:PutObjectTagging`. The bucket policy is the third protection |
| The candidate replaces the file after the scan                | The upload link signs the SHA-256: only the same bytes. A new object has no tag, so the check is closed again                                                               |
| Staff change the address of the file                          | The route finds the file by candidate, drive and slot in the database. No key comes from the browser                                                                        |
| Staff use an old link                                         | A link lives 60 seconds and comes only after a clean result                                                                                                                 |
| A tag with the right key in other letters, or with a space    | The comparison is exact                                                                                                                                                     |
| The setting is forgotten                                      | The service does not start                                                                                                                                                  |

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

| File                                                                                                                                                                                   | Change                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `packages/files/src/scan.ts` (new), `src/index.ts`                                                                                                                                     | The tag key, `ScanResult`, `scanResultOf(tags)`                                 |
| `packages/files/src/store.ts`                                                                                                                                                          | `scanOf(key)`; the option `versionId` of `presignGet`                           |
| `packages/files/src/config.ts`                                                                                                                                                         | `loadFilesScan(env)`                                                            |
| `apps/api/src/config.ts`, `app.factory.ts`, `helpdesk/helpdesk.module.ts`, `tokens.ts`                                                                                                 | `helpdesk.filesScan`, the token `HELPDESK_SCAN`, the warning at the start       |
| `apps/api/src/helpdesk/helpdesk.service.ts`                                                                                                                                            | The check in `fileLink`                                                         |
| `packages/http/src/error.filter.ts`                                                                                                                                                    | The 3 new codes (409)                                                           |
| `apps/console/lib/admin-api.server.ts`, `lib/messages.ts`, the file route                                                                                                              | The state `scan`, the texts, the pages                                          |
| `packages/testing/src/admin-env.ts`                                                                                                                                                    | `FILES_SCAN: 'off'` for the tests that start the admin group in production mode |
| `infra/test-server/make-settings.sh`, `README.md`                                                                                                                                      | The line `FILES_SCAN=off`                                                       |
| `.env.example`, `README.md`, `docs/deployment/aws-production-deployment.md`, `docs/deployment/production-setup-guide.md`, `docs/security/2026-12-r1-35-security-test.md`, `ROADMAP.md` | Documents                                                                       |

The test doubles of `FileStore` in `packages/documents/test` (3 files) get the new function. The list of the audit
events of the acceptance test (`audit-acceptance-catalog.ts`, `audit-acceptance-records.ts`) gets the new event, and
`audit-acceptance-helpdesk.test.ts` makes 1 refusal, because the test wants a proof of each event.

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
scanOf(key: string): Promise<{ result: ScanResult; versionId?: string }>;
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
2. `required`: `storeOf()` (a bad setting: `503` as today), then `scanOf` with a limit of 3 seconds
   (`HELPDESK_SCAN_TIMEOUT_MS`; the console waits 10 seconds for the whole call).
3. `clean`: go on, with the version ID for `presignGet`.
4. Else 1 `withAudit` with `helpdesk.file_link_refused` (object: the candidate; new value
   `{ driveCode, slot, fileId, scan }`), then the error of the table. `unreadable` also writes 1 warning
   `helpdesk_scan_unreadable` with `errorName`, `errorCode` (the name of the AWS error, for example `AccessDenied`) and
   `requestId`.

`loadApiConfig` reads `loadFilesScan` only in the admin group, after the key ring.

- [ ] Tests first: TC-R1-173-08 to 19. See them fail. Commit `test(red)`.
- [ ] Build. Run the helpdesk tests, the configuration tests and the audit acceptance tests. Commit.

## Task 3: the console

`getHelpdeskFileLink` gives `{ status: 'scan', code }` for a `409` with 1 of the 3 codes. Another `409` is
`unavailable` with the log line of today. The route shows the texts A, B and C with status `409`.

- [ ] Tests first: TC-R1-173-20 to 22. See them fail. Commit `test(red)`.
- [ ] Build. Run the unit tests and the browser test. Take the 2 pictures. Commit.

## Task 4: the settings files and the documents

- [ ] TC-R1-173-23 and 24, `.env.example`, the 2 README files, deployment entry 36, the AWS documents:
  - the rights of `api-admin`: `s3:GetObjectTagging`, and `s3:GetObjectVersion` in a bucket with versioning. No role of
    the portal gets `s3:PutObjectTagging`;
  - what the AWS team turns on: the protection plan for the prefix `files/` with the tags, before the first upload;
    the bucket policy of D12;
  - the alarms: a threat (urgent), and a result tag that could not be written (high);
  - what to do for a dangerous file, a file that could not be scanned, and old files;
  - the EICAR test. The portal accepts only a PDF or JPEG, so the operator replaces the object of an invented
    application on staging. No test in the repository needs the EICAR text, because the tests write the tag.

## Not in this item

The AWS set-up, a scan engine, a message to the candidate, the deletion of files, the check of the official PDF.

## Questions for the owner

1. **A candidate sends a dangerous file. What is the later step?** (a) Staff tell the candidate by the normal way, and
   a new item adds a state "send a new file" with a message. (b) An automatic message and an automatic refusal of the
   file. (c) Only the block, as now. Recommendation: **(a)**. A scan can be wrong, so a person decides.
2. **The official PDF.** (a) A later small item checks it at the approval. (b) No check. Recommendation: **(a)**, after
   the first opening.
3. **The result in the list of files.** (a) Only after the press, as now. (b) In the list, with more requests for each
   page. Recommendation: **(a)**.
4. **A certificate with a password.** The portal accepts it today, and AWS cannot scan it. So staff can never open it.
   (a) A small item before the opening refuses it at the upload, with a clear text; the rule exists for the official
   PDF. (b) Accept it, and staff ask the candidate for a new file. Recommendation: **(a)**.
5. **A missing setting in production.** (a) The admin group does not start, as now. (b) It starts with the check on and
   a warning. Recommendation: **(a)**.
