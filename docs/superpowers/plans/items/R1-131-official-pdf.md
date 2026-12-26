# R1-131 Official PDF of an advertisement: plan

Test cases: `R1-131-official-pdf.test-cases.md`. Branch: `item/R1-131-official-pdf`. There is no lead brief.

## Goal

A super admin uploads the official PDF ("Information to applicants") of a drive. Another super admin approves
it. Then the public advertisement page has a link to it.

## Decisions

| No  | Decision                                                                                                                                                                                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 1 public PDF for each drive. A new approved PDF replaces the old one. The rows and the files stay, for the audit.                                                                                                                                                                                     |
| D2  | 2 persons (design §8.4): the uploader cannot approve. The database checks it too. 1 super admin can remove a PDF, with a reason, so a wrong PDF can go quickly.                                                                                                                                       |
| D3  | No new permission: `config.publish` for changes, `config.read` for reads.                                                                                                                                                                                                                             |
| D4  | The PDF is not a part of the configuration. It has its own central table, so a new PDF needs no corrigendum. It shows only when the drive is published.                                                                                                                                               |
| D5  | The browser sends the file directly to the store (design §12.1). The API gives a signed link and then checks size, checksum, type and that the PDF is readable. PDF only, at most 10 MB.                                                                                                              |
| D6  | The store stays private (design §16.1). The public link is an address of the portal. It redirects to a signed link that lives 60 s. The portal keeps 1 signed link for each drive for 1 third of its life, at most 20 s, so the limit of 1 address does not count the portal server for each visitor. |
| D7  | The API keeps the public facts for 60 s and the portal for 5 s (R1-103). So a removed PDF can stay for about 2.5 minutes, with the links that are already given.                                                                                                                                      |
| D8  | The console has 1 new page. The drive page gets only 1 link, because R1-114 changes the console too.                                                                                                                                                                                                  |

## Tasks

Each task: a red commit with the tests, then a green commit.

1. **Database.** Migration `0040_drive_official_pdf.sql` (check the number again before the push): the table,
   its checks, the 2 partial unique indexes and the rights. TC 01 to 04.
2. **Store code.** `packages/drive-config/src/official-pdf/`, exported by the subpath `/publish` for the
   admin login; the public read goes into `/read`.
3. **Admin routes.** `apps/api/src/official-pdf/`. TC 05 to 19.
4. **Public facts and route.** `packages/eligibility`, `apps/api/src/drives`. TC 20 to 24.
5. **Portal.** The card, the route, the texts in English and Bengali. TC 25 to 28.
6. **Console.** The page, the upload form, the act and the file route, the security header of the page; the
   origin of the console in the dev store. TC 29 to 34.
7. **Close.** Screenshots in `docs/ux/screens/r1-131/`, README, ROADMAP.md, item gate.

## Routes

| Route                                                             | Permission       |
| ----------------------------------------------------------------- | ---------------- |
| `GET /admin/v1/drives/:driveCode/official-pdf`                    | `config.read`    |
| `GET /admin/v1/drives/:driveCode/official-pdf/:uploadId/link`     | `config.read`    |
| `POST /admin/v1/drives/:driveCode/official-pdf/uploads`           | `config.publish` |
| `POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/confirm` | `config.publish` |
| `POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/approve` | `config.publish` |
| `POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/remove`  | `config.publish` |
| `GET /candidate/v1/public/advertisements/:driveCode/official-pdf` | public           |

## Not in this item

- The store settings of production (R1-32): the origin of the console must be in the CORS of the files bucket.
- A virus scan: there is none in the system now. It is an owner question.

## Item gate

- Run 1: all "important" findings about the code and the tests are repaired.
- Run 2: 1 "important" finding and 4 nits. 3 nits are repaired.
- Q7, answer of the owner of 2026-12-26: the nit about design §12.1 is repaired. The section now has the
  exception for the approved official PDF.
- Q8, answer of the owner of 2026-12-26: the owner accepts that the browser tests TC-R1-131-28 and
  TC-R1-131-33 came after the page code (commit `2a46a6a`), as in R1-104.
- Run 3: 1 "important" finding and 4 nits. Repaired: the date on the public page was the approval of the PDF,
  also when the drive was published later (TC-R1-131-35); 2 nits about tests (TC-R1-131-32, 33 and 36). The 2
  other nits are the order of commits in the history: Q8, and a result field in commit `da164e2`.
- Run 4, after the merge of main (R1-114): **passed**, no "important" finding and 3 nits. The 3 nits are
  repaired after the run: the portal sends a visitor only to the origin of the file store (TC-R1-131-27), and
  2 more checks in TC-R1-131-25 and TC-R1-131-35. Two earlier runs were stopped, because the code changed.
