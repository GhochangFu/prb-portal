# R1-131 Official PDF of an advertisement: test cases

Roadmap item: R1-131, "Official PDF of an advertisement ("Information to applicants"): staff upload it in the
console, and the public page has a link to it; before the EFR go-live". Depends on R1-103 and R1-108. There is
no lead brief. These cases come before the build. The plan is `R1-131-official-pdf.md`.

Sources: the task of the owner (2026-12-25); the ROADMAP.md row; design §8.3, §8.4, §10, §12.1, §14 and §16;
the plans of R1-15 (upload) and R1-103 (public page).

## Gates of delivery.md §3 for this item

- **Audit (design §14).** Each change writes 1 audit event with the actor: TC-R1-131-05, 12, 14, 16 and 18.
- **Permission (design §10, §16).** Each admin route refuses a role with no permission: TC-R1-131-10. The
  database refuses a wrong login and an approval by the uploader: TC-R1-131-02 and 03.
- **Repeated request, and 2 requests at the same time.** TC-R1-131-15 and 17.
- **Legacy problems (00-summary §5).** Open files with a public address: TC-R1-131-20 and 23. Error detail:
  TC-R1-131-19 and 24. No second person: TC-R1-131-03 and 16.

## Fixed values

| Name    | Value                                                                         |
| ------- | ----------------------------------------------------------------------------- |
| `SA`    | An active super admin, who uploads                                            |
| `SB`    | Another active super admin                                                    |
| `PA`    | A PRB admin: `config.read`, and no `config.publish`                           |
| `PDF`   | A small readable PDF of `@prb/files/test-support`                             |
| `ADMIN` | `/admin/v1/drives/:driveCode/official-pdf`                                    |
| `OPEN`  | `GET /candidate/v1/public/advertisements/:driveCode/official-pdf`             |
| States  | `pending` (link given), `refused`, `waiting`, `public`, `replaced`, `removed` |

## A. The database (`packages/db`, integration)

| ID           | Given / When                                                               | Then                                                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-131-01 | The migration                                                              | 1 table with named constraints and the 3 audit triggers                                                                                                                       |
| TC-R1-131-02 | Each login                                                                 | `prb_admin` reads, inserts and updates the state columns only. `prb_app` reads only the columns of a public PDF. No login deletes. `prb_read` and `prb_otp_dir` have no right |
| TC-R1-131-03 | A row with the uploader as the approver; 2 waiting rows; 2 public rows     | The database refuses each                                                                                                                                                     |
| TC-R1-131-04 | A state with a missing or an extra value (for example public, no approver) | The database refuses it                                                                                                                                                       |

## B. The admin routes (`apps/api`, integration with the object store)

| ID           | Given / When                                                                                                         | Then                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| TC-R1-131-05 | `SA` asks for an upload link                                                                                         | 200 with a PUT link for 1 new key. 1 row `pending` and 1 audit event with no key and no link                        |
| TC-R1-131-06 | Another type; 0 bytes; 1 byte more than the maximum; a bad checksum; an unknown key                                  | 422 `file_invalid` with the code, or 400. No row                                                                    |
| TC-R1-131-07 | An unknown drive; a code with a bad form                                                                             | 404 `drive_not_found`                                                                                               |
| TC-R1-131-08 | A PDF waits; `SA` asks for a new link                                                                                | 409 `official_pdf_waiting`                                                                                          |
| TC-R1-131-09 | The link limit of 1 hour is used up                                                                                  | 429 `too_many_uploads` with `Retry-After`                                                                           |
| TC-R1-131-10 | No session; `PA`; a role with no `config.read`                                                                       | 401; `PA` reads the state and the file, and each change gives 403; the other role gets 403 for each route           |
| TC-R1-131-11 | Confirm: no object; an HTML file named PDF; an encrypted or cut PDF                                                  | 422 `file_missing` (the row stays `pending`); 422 `wrong_type`; 422 `unreadable` (the row is `refused`)             |
| TC-R1-131-12 | Confirm of a good PDF                                                                                                | 200, state `waiting`, 1 audit event. The public answer does not change                                              |
| TC-R1-131-13 | Confirm after the time limit; by another person; of an unknown upload                                                | 409 `upload_expired`; 404; 404                                                                                      |
| TC-R1-131-14 | `ADMIN` read, and the read link of a waiting or a public PDF                                                         | The state with names, sizes and times, and no key. The link gives the bytes of the PDF. Each read has 1 audit event |
| TC-R1-131-15 | The same confirm 2 times, and 2 times at the same time; 2 uploads confirmed at the same time                         | 1 change and the same answer; 1 of the 2 uploads waits and the other gets 409                                       |
| TC-R1-131-16 | Approve by `SA`; by `SB`; with the ID of another upload                                                              | 403 `approver_is_uploader`; 200, state `public`, the old public PDF is `replaced`, 1 audit event; 409               |
| TC-R1-131-17 | 2 approvals at the same time; an approve and a remove at the same time                                               | 1 change; the other request gets 409                                                                                |
| TC-R1-131-18 | Remove a waiting or a public PDF: with a reason, with none, with 1001 characters; from a page of before the approval | 200, state `removed`, 1 audit event with the reason; 422; 422; 409 and the public PDF stays                         |
| TC-R1-131-19 | The store does not answer; the database gives an error                                                               | 503 `storage_unavailable`; 500 with no detail. No log line has a key or a link                                      |

## C. The public routes (`packages/eligibility`, `apps/api`)

| ID           | Given / When                                                                                | Then                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| TC-R1-131-20 | The advertisement list with a public PDF, a waiting one, a removed one, none                | `officialPdf` has `sizeBytes` and `publishedAt` for the public PDF only; else `null`. No key, checksum or name |
| TC-R1-131-21 | The parser: `officialPdf` is missing, `null`, correct, wrong                                | A missing value is `null` (an older API); a wrong value refuses the answer                                     |
| TC-R1-131-22 | `OPEN` for a public PDF                                                                     | 200 with a link of a short life; it downloads the PDF as `<code>.pdf`. No cookie, `no-store`                   |
| TC-R1-131-23 | `OPEN`: a waiting PDF; a removed one; a drive that is not published; an unknown or bad code | 404, the same body for each                                                                                    |
| TC-R1-131-24 | `OPEN`: the limit of 1 address is used up; the store settings are bad; another method       | 429; 503 with no detail; as in TC-R1-103-14                                                                    |
| TC-R1-131-35 | The PDF is approved before the drive is published; the drive has a corrigendum              | `publishedAt` is the first day of the advertisement; a corrigendum does not change it                          |
| TC-R1-131-36 | An upload, its approval and its removal                                                     | The public answer has the PDF only between the approval and the removal                                        |

## D. The portal (`apps/portal`)

| ID           | Given / When                                                                   | Then                                                                                               |
| ------------ | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| TC-R1-131-25 | The page of a drive with a PDF and with none, English and Bengali              | 1 link to `/drives/<code>/official-pdf` with the type and the size; with none: no link and no card |
| TC-R1-131-26 | `GET /drives/<code>/official-pdf`                                              | 303 to the signed link, `no-store`. Requests in a short time share 1 link and 1 call to the API    |
| TC-R1-131-27 | The PDF is not there, the API does not answer, or the link is not of the store | 303 to the page of the advertisement, which shows a message. Another method: 405                   |
| TC-R1-131-28 | Browser, no JavaScript: the link of the page                                   | The PDF is downloaded. axe finds no problem                                                        |

## E. The console (`apps/console`)

| ID           | Given / When                                                                      | Then                                                                                                                          |
| ------------ | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-131-29 | The page for `SA`, `SB` and `PA`, in each state                                   | Only the actions that the person can do. The uploader sees that another person must approve                                   |
| TC-R1-131-30 | The approve and the remove form: a bad token, a missing reason, each refusal code | A fixed message; no change. No text of the address goes into the page                                                         |
| TC-R1-131-31 | The security headers                                                              | Only the PDF page permits a connection to the origin of the store                                                             |
| TC-R1-131-32 | A wrong file, an upload error, an ended session in the upload form                | A clear message with the next step. The form can be used again                                                                |
| TC-R1-131-33 | Browser: `SA` uploads; `SB` opens the file and approves; a super admin removes it | Each state shows. The public read of the database has the PDF only between the approval and the removal. axe finds no problem |
| TC-R1-131-34 | The dev stack                                                                     | The store permits the portal and the console origin, and no other                                                             |
