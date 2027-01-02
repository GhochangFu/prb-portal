# Security test against the legacy problems and design §16 (R1-35)

Date: 2026-12-24. Item: R1-35 of `ROADMAP.md`. Design: §16, §16.1 and §11.4. Test cases:
[R1-35-security-test.test-cases.md](../superpowers/plans/items/R1-35-security-test.test-cases.md).

## Result

- None of the 10 groups of legacy problems of 00-summary §5 is present in the new system. The payment part waits for R1-18: no
  payment code is present now.
- No serious and no high finding. No path for an SQL injection was found.
- 7 findings are repaired in this item (2 medium, 5 low). 1 medium finding and 8 low findings are open: each one is a proposed
  roadmap row or an owner question below.
- What needs the hosting is **not tested yet** (R1-32, R1-33). The test is not complete before these points are tested there.

## Method

7 readers and 1 critic compared each legacy problem and each rule of §16 with the code and the present tests. A rule with a good
present test has no new test. Each rule without a proof has a new test (TC-R1-35-01 to TC-R1-35-34). The code of the cited tests was read:
a title was not enough. Where 1 test proves only a part of a rule, the other tests of the row prove the rest. All tests ran only against the local test stack (Testcontainers and the test world) with invented data. No
live server and no legacy server was contacted.

This is an internal test by reading and by automatic tests. It is not an independent penetration test.

The words in the column "Result":

- **Not present**: the problem is not in the new system, and a test proves it.
- **Repaired**: a test failed before this item, and passes now.
- **Open**: see the section "Open findings".
- **Later**: the function is not built yet, or the rule needs the hosting.

## Matrix 1: legacy problems (00-summary §5)

This table names the kind of the problem only. The legacy system is still in use.

| No. | What the legacy system did wrong                          | How the new system stops it                                                                                                                       | Proof                                                                                                                                                                     | Result                    |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 1a  | Text of a request header went into dynamic SQL            | The client IP address must be a valid address, else `400`. Each value is an SQL parameter                                                         | TC-R1-03-47, TC-R1-46-27, TC-R1-07-24, TC-R1-45-20, TC-R1-97-10; `User-Agent`: TC-R1-35-08; OTP service: TC-R1-35-14                                                      | Not present               |
| 1b  | The same for other inputs: body, path, query, cookie, job | Field patterns, refused unknown keys, parameters. The use of raw SQL has a fixed list of files                                                    | TC-R1-06-28, TC-R1-06-50, TC-R1-25-32, TC-R1-14-34, TC-R1-29-57, TC-R1-26-18, TC-R1-28-22, TC-R1-107-14, TC-R1-17-57; cookie: TC-R1-35-09; list: TC-R1-01-41, TC-R1-35-19 | Not present               |
| 2   | Personal data of a candidate without a login              | Each route needs a session, except a fixed public list. A public answer has no personal data                                                      | TC-R1-06-58, TC-R1-07-56, TC-R1-05-66, TC-R1-97-05, TC-R1-22-67                                                                                                           | Not present               |
| 3   | The browser named the database procedure                  | Fixed statements for a fixed list of names. An unknown name is refused                                                                            | TC-R1-107-14, TC-R1-107-09, TC-R1-28-24, TC-R1-13-27                                                                                                                      | Not present               |
| 4   | A payment was marked as paid without a check              | No payment route is present. No code writes the state `paid`                                                                                      | TC-R1-35-27, TC-R1-69-06, TC-R1-69-07, TC-R1-22-41                                                                                                                        | Later (R1-18)             |
| 5a  | Fixed codes for staff                                     | 1 path for the check of a code, with no constant. R1-139: a fixed code for candidates, only on a test server, never for staff                     | TC-R1-05-05, TC-R1-05-21, TC-R1-05-26, TC-R1-07-31, TC-R1-45-21, TC-R1-35-29                                                                                              | Not present               |
| 5b  | The code went to the caller or the browser                | The answers have fixed fields without a code                                                                                                      | TC-R1-05-11, TC-R1-05-66, TC-R1-06-87, TC-R1-45-15, TC-R1-105-63                                                                                                          | Not present               |
| 5c  | The code came from a weak random source                   | `randomInt` and `randomBytes` of Node.js                                                                                                          | TC-R1-05-05, TC-R1-05-07, TC-R1-05-08                                                                                                                                     | Not present               |
| 5d  | 1 correct code of 2 was enough                            | Both codes are necessary. A code is bound to its purpose, channel and target                                                                      | TC-R1-06-79, TC-R1-06-107, TC-R1-05-24, TC-R1-06-106, TC-R1-105-39, TC-R1-35-10                                                                                           | Not present               |
| 6a  | Passwords in plain text                                   | Argon2id with a random salt. A database check refuses another form                                                                                | TC-R1-06-42, TC-R1-07-10, TC-R1-06-69, TC-R1-07-83                                                                                                                        | Not present               |
| 6b  | A password reset without a code, with the password sent   | The reset needs a code to the number of the account. No message has a password                                                                    | TC-R1-06-69, TC-R1-06-71, TC-R1-06-74, TC-R1-45-30, TC-R1-45-33, TC-R1-06-87                                                                                              | Not present               |
| 7   | Secrets in the source, the configuration and the tables   | gitleaks on the full history, fake values only in `.env.example`, hashes and encryption in the tables. No start with an example key in production | TC-R1-05-03, TC-R1-01-49, TC-R1-01-36, TC-R1-07-07, TC-R1-07-09, TC-R1-35-16, TC-R1-35-23, TC-R1-35-25, TC-R1-35-26                                                       | Not present, 1 repaired   |
| 8a  | Admin functions without a session check                   | Deny by default: the admin API does not start with a route that has no access marker                                                              | TC-R1-07-55, TC-R1-07-56, TC-R1-07-53, TC-R1-35-02, TC-R1-35-03 and the access tests of matrix 3                                                                          | Not present               |
| 8b  | The server trusted an ID from the browser                 | The account comes only from the session. Each query has the account in its condition                                                              | TC-R1-06-66, TC-R1-14-44, TC-R1-15-27, TC-R1-16-45, TC-R1-17-32, TC-R1-22-64, TC-R1-23-14, TC-R1-12-28, TC-R1-105-54, TC-R1-35-10, TC-R1-35-11                            | Not present               |
| 8c  | Device endpoints without a login                          | No such endpoint is present. A new route without a decision fails a test                                                                          | TC-R1-06-58, TC-R1-07-56, TC-R1-05-66                                                                                                                                     | Not present               |
| 8d  | A live token of a file service went to the browser        | The browser gets only a signed link to 1 file, after the permission check                                                                         | TC-R1-15-39, TC-R1-25-45, TC-R1-25-47                                                                                                                                     | Not present               |
| 8e  | Uploaded files were public                                | A private bucket and links that end after 60 seconds                                                                                              | TC-R1-15-19, TC-R1-15-38, TC-R1-15-39, TC-R1-35-11, TC-R1-35-12                                                                                                           | Not present; bucket later |
| 9   | Candidate files and archives in git                       | `.gitignore`, and a test of each file that git tracks                                                                                             | TC-R1-35-28, TC-R1-17-59                                                                                                                                                  | Not present               |
| 10a | The application login owned the database                  | Separate logins with named rights. No login of a service is an owner                                                                              | TC-R1-02-51 to TC-R1-02-56, TC-R1-117-01, TC-R1-117-06, TC-R1-35-30, TC-R1-35-31                                                                                          | Not present               |
| 10b | Error pages with technical details                        | 1 error filter with fixed codes; fixed texts on the pages                                                                                         | TC-R1-01-18, TC-R1-01-21, TC-R1-01-22, TC-R1-05-17, TC-R1-14-46, TC-R1-44-78, TC-R1-38-32, TC-R1-24-71, TC-R1-35-07, TC-R1-35-14, TC-R1-35-32                             | Not present               |

## Matrix 2: rules of design §16 and §16.1

| Rule                                                                                                   | How the new system does it                                                                                                                                       | Proof                                                                                                                                                             | Result                    |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| No dynamic SQL from user input                                                                         | See 1a and 1b                                                                                                                                                    | TC-R1-01-41, TC-R1-02-60, TC-R1-02-18, TC-R1-02-20, TC-R1-02-65, TC-R1-02-68, TC-R1-35-19                                                                         | Pass                      |
| Each endpoint checks the login and the permission                                                      | See 2 and 8a                                                                                                                                                     | TC-R1-06-58, TC-R1-07-56, TC-R1-35-03, TC-R1-35-22                                                                                                                | Pass                      |
| Passwords as hashes; the reset uses a code                                                             | See 6a and 6b                                                                                                                                                    | TC-R1-06-42, TC-R1-06-69, TC-R1-45-33                                                                                                                             | Pass                      |
| OTP: random source, never in an answer                                                                 | See 5b and 5c                                                                                                                                                    | TC-R1-05-07, TC-R1-05-11, TC-R1-06-87                                                                                                                             | Pass                      |
| OTP: end time, limit on tries, 1 use                                                                   | 1 script in Redis counts the tries and deletes the code                                                                                                          | TC-R1-05-20, TC-R1-05-22, TC-R1-05-23, TC-R1-05-27, TC-R1-05-37, TC-R1-05-38                                                                                      | Pass                      |
| The text of each SMS and email is saved with the full recipient; an OTP in clear (owner decision D1)   | The worker writes 1 row of `notification_log` for each message. The risk of the clear code is accepted by the owner; the rights limit who reads it               | TC-R1-113-05 to TC-R1-113-08, TC-R1-113-12, TC-R1-113-17, TC-R1-113-23                                                                                            | Pass                      |
| No log line, job error, audit event, metric or API answer has the text, the code or the full recipient | Errors with a code only; the logger hides fields by their name; the job data is encrypted                                                                        | TC-R1-05-65, TC-R1-06-87, TC-R1-05-10, TC-R1-05-45, TC-R1-05-46, TC-R1-05-48, TC-R1-40-60 to TC-R1-40-64, TC-R1-105-64, TC-R1-113-21 to TC-R1-113-23, TC-R1-35-18 | Repaired (F6)             |
| The code of a staff password reset is not saved                                                        | The saved text has `******`                                                                                                                                      | TC-R1-113-16, TC-R1-113-17                                                                                                                                        | Pass                      |
| Staff search of the messages, with a live code hidden                                                  | Built after this test (R1-114). The query hides the text until 60 s after the end of the code; the permission is `message.search`; 1 audit event for each search | TC-R1-114-03 to TC-R1-114-30                                                                                                                                      | Pass (R1-114)             |
| `prb_app` cannot read a message                                                                        | Rights: insert, and select of `job_id` only                                                                                                                      | TC-R1-113-04, TC-R1-113-33, TC-R1-35-31                                                                                                                           | Pass                      |
| No fixed OTP and no master password                                                                    | See 5a                                                                                                                                                           | TC-R1-05-05, TC-R1-06-56, TC-R1-35-29                                                                                                                             | Pass                      |
| No secret in code, configuration or tables                                                             | See 7                                                                                                                                                            | TC-R1-35-16, TC-R1-35-23, TC-R1-35-25, TC-R1-35-26                                                                                                                | Repaired (F1)             |
| Secret manager                                                                                         | The services read the environment only                                                                                                                           | —                                                                                                                                                                 | Later (R1-32)             |
| The database login has only the rights that it needs                                                   | See 10a and the section "Database rights"                                                                                                                        | TC-R1-35-30, TC-R1-35-31, TC-R1-117-05                                                                                                                            | Pass, with the R1-118 gap |
| Error pages show no technical details                                                                  | See 10b                                                                                                                                                          | TC-R1-35-07, TC-R1-35-14, TC-R1-35-15, TC-R1-35-32                                                                                                                | Repaired (F3)             |
| Aadhaar and other sensitive fields are encrypted                                                       | Aadhaar and the TOTP secret: AES-256-GCM. The other fields have only the protection of the rights                                                                | TC-R1-12-10, TC-R1-12-53, TC-R1-12-60, TC-R1-12-61, TC-R1-25-38, TC-R1-07-09                                                                                      | Pass for Aadhaar; see Q6  |
| §16.1: WAF, DDoS protection, IP allow list, private endpoints                                          | Needs the hosting                                                                                                                                                | —                                                                                                                                                                 | Later (R1-32)             |
| §16.1: no public file, signed links with a short life                                                  | See 8e. The address must be `https:` in production                                                                                                               | TC-R1-15-18, TC-R1-15-19, TC-R1-15-38, TC-R1-35-11, TC-R1-35-17                                                                                                   | Repaired (F2)             |
| §16.1: bot check of the registration and the OTP request                                               | A signed task, bound to the action, 1 use                                                                                                                        | TC-R1-06-31 to TC-R1-06-38, TC-R1-06-40, TC-R1-06-102, TC-R1-105-43                                                                                               | Pass                      |
| §16.1: limits in Redis                                                                                 | Limits by recipient, account, IP address and device. A stopped Redis refuses the request                                                                         | TC-R1-05-28 to TC-R1-05-36, TC-R1-46-20 to TC-R1-46-25, TC-R1-46-34, TC-R1-72-22, TC-R1-05-17                                                                     | Pass; see Q2              |
| §16.1: bank callbacks                                                                                  | Not built                                                                                                                                                        | TC-R1-35-27                                                                                                                                                       | Later (R1-18)             |

## Matrix 3: points of the lead brief

| Point                                                         | Proof                                                                                                                                           | Result        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Application, file or PDF of another candidate by a changed ID | See 8b. Read links of a file that is not checked: TC-R1-35-12                                                                                   | Pass          |
| Admin routes with no session, and with a wrong role           | TC-R1-07-56, TC-R1-07-81, TC-R1-24-43, TC-R1-25-15, TC-R1-68-47, TC-R1-26-07, TC-R1-50-09, TC-R1-29-55, TC-R1-28-04, TC-R1-105-10, TC-R1-107-03 | Pass          |
| Admin routes with a grant for another drive                   | TC-R1-07-58, TC-R1-07-59, TC-R1-24-44, TC-R1-25-20, TC-R1-68-48, TC-R1-68-60, TC-R1-29-55, TC-R1-25-47                                          | Pass          |
| A login that waits for the second factor opens no admin route | TC-R1-35-03 (each route), TC-R1-07-17, TC-R1-07-34, TC-R1-45-39                                                                                 | Pass          |
| Staff cannot raise their own rights                           | TC-R1-07-72, TC-R1-07-77, TC-R1-112-01 to TC-R1-112-05                                                                                          | Pass; see Q4  |
| 2 persons for a drive version                                 | TC-R1-29-13, TC-R1-29-14, TC-R1-56-04                                                                                                           | Pass; see Q3  |
| Cookie flags                                                  | TC-R1-06-110, TC-R1-07-51, TC-R1-07-17, TC-R1-70-01, TC-R1-70-40, TC-R1-06-122, TC-R1-38-30; no cookie at another place: TC-R1-35-20            | Pass          |
| Session fixation                                              | TC-R1-06-64, TC-R1-06-117, TC-R1-07-50                                                                                                          | Pass          |
| End of a session: log out, idle, absolute, password, disabled | TC-R1-06-60, TC-R1-06-61, TC-R1-06-63, TC-R1-06-73, TC-R1-06-75, TC-R1-07-47, TC-R1-07-48, TC-R1-07-49, TC-R1-07-63, TC-R1-07-70, TC-R1-45-36   | Open (P3)     |
| TOTP and recovery codes                                       | TC-R1-07-28 to TC-R1-07-30, TC-R1-07-32, TC-R1-07-38, TC-R1-07-43 to TC-R1-07-46                                                                | Pass          |
| No costly work before a check on the public write routes      | TC-R1-35-04, TC-R1-06-104, TC-R1-105-49, TC-R1-45-16, TC-R1-45-17                                                                               | Pass          |
| No answer shows that an account exists                        | TC-R1-46-24, TC-R1-72-20, TC-R1-06-51, TC-R1-05-91, TC-R1-06-70, TC-R1-06-103, TC-R1-105-40 to TC-R1-105-42, TC-R1-07-19, TC-R1-45-12           | Open (P4, Q1) |
| CSRF of each route that changes data                          | TC-R1-35-01 (candidate), TC-R1-35-02 (admin), TC-R1-35-14 (OTP service), TC-R1-106-34, TC-R1-29-74, TC-R1-26-40 (console forms)                 | Pass          |
| Security headers and CSP                                      | TC-R1-35-05, TC-R1-35-13, TC-R1-35-32, TC-R1-01-34, TC-R1-15-69, TC-R1-24-68                                                                    | Repaired, P6  |
| No other site can read an answer                              | TC-R1-35-06, TC-R1-35-14                                                                                                                        | Pass          |
| Open redirects                                                | TC-R1-44-05, TC-R1-24-73, TC-R1-38-16, TC-R1-25-62, TC-R1-35-33                                                                                 | Pass          |
| No script from stored text                                    | TC-R1-44-83, TC-R1-26-49, TC-R1-16-59, TC-R1-17-02, TC-R1-17-26, TC-R1-35-21                                                                    | Pass          |
| File type, size and content; a very large image               | TC-R1-15-09, TC-R1-15-10, TC-R1-15-21 to TC-R1-15-25, TC-R1-15-45, TC-R1-15-54, TC-R1-15-55                                                     | Pass          |
| File names, keys and paths                                    | TC-R1-15-07, TC-R1-17-31, TC-R1-17-57, TC-R1-25-46                                                                                              | Pass          |
| The PDF program loads no file and no address                  | TC-R1-17-22, TC-R1-17-26                                                                                                                        | Pass          |
| Formulas in a CSV export                                      | TC-R1-28-46, TC-R1-28-50, TC-R1-55-01, TC-R1-55-05                                                                                              | Pass          |
| Long hostile text in a parser                                 | TC-R1-35-34                                                                                                                                     | Pass          |
| Personal pages and answers are not kept in a cache            | TC-R1-06-111, TC-R1-97-75, TC-R1-44-77, TC-R1-14-63, TC-R1-35-13                                                                                | Repaired (F4) |
| The audit tables are append only                              | TC-R1-03-14 to TC-R1-03-16, TC-R1-03-20, TC-R1-117-06                                                                                           | Pass          |
| No secret in the images and the client files; not root        | TC-R1-01-36, TC-R1-01-49, TC-R1-35-25, TC-R1-35-26, TC-R1-24-02                                                                                 | Pass          |

## Route list

- **Candidate and admin group of the API.** The present lists are complete: TC-R1-06-58 and TC-R1-07-56 read all routes of the running
  application and fail for a route that is not in the list. TC-R1-07-55 stops the start of the admin group for a route with no
  access marker. No second list was written.
- TC-R1-35-01 to TC-R1-35-03 also read the routes from the running application. They thus test a new route with no change of the test.
- **R1-116 (staff lock of a candidate account)** came into `main` during this test. Its 3 admin routes (state, lock, unlock) are in the
  walks above, and only a super admin can use them (TC-R1-116-06, TC-R1-116-09, TC-R1-116-10). A reason with U+0000 gives `400`
  (TC-R1-35-15). The login guard refuses a locked account on each candidate route with a session, also when Redis keeps the session
  (TC-R1-116-18, TC-R1-116-20), and no route works when PostgreSQL does not answer (TC-R1-116-23). Result: no finding.
- **R1-108, part 1 (drafts of a drive configuration)** came into `main` during this test too. Its 6 admin routes are in the walks
  above. A super admin and a PRB admin read a draft, and only a super admin changes one (TC-R1-108-01 to TC-R1-108-04). A text with
  U+0000 gives `400` (TC-R1-108-58 and the tests of the start and the save). The 2 new route handlers of the console check the session
  first (TC-R1-35-22), and the new page with the typed values escapes each value (TC-R1-35-21). Only `prb_admin` has rights on the 3 new
  tables, with no delete (TC-R1-35-31). Result: no finding.
- **OTP service.** TC-R1-05-66.
- **Portal and console.** New: TC-R1-35-22 has the route handlers of both web applications with their access decision.

## Repaired in this item

| ID  | Severity | Finding                                                                                                    | Repair                                                                                                                                                                    | Test        |
| --- | -------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| F1  | Medium   | A service started in production with a key of `.env.example`, which is public in the repository            | The settings loaders refuse the example HMAC, encryption and S3 keys when `NODE_ENV` is not `development` or `test`. The passwords of the database logins are not checked | TC-R1-35-16 |
| F2  | Medium   | The file store accepted an `http:` address in production: the signed links and the files had no protection | `https:` is necessary when `NODE_ENV` is not `development` or `test`                                                                                                      | TC-R1-35-17 |
| F3  | Low      | The character U+0000 in the reason of a staff action gave `500` in 4 groups of routes                      | `400`, with no write                                                                                                                                                      | TC-R1-35-15 |
| F4  | Low      | The answers of the OTP service had no `Cache-Control: no-store`                                            | The same rule as the API                                                                                                                                                  | TC-R1-35-13 |
| F5  | Low      | The portal had no `Permissions-Policy`                                                                     | The header switches off the camera, the microphone and the location                                                                                                       | TC-R1-35-32 |
| F6  | Low      | An error of PostgreSQL that no service handles could write a row value to the log                          | The logger hides the 4 fields of the error that can have a row value, and the message of a data error (class 22)                                                          | TC-R1-35-18 |
| F7  | Low      | The build program of the 5 Dockerfiles had a version without a digest                                      | A digest                                                                                                                                                                  | TC-R1-35-24 |

One more change is not a repair of a finding: the e-mail check now looks at the length first, before it changes the letters. The time of the
check was already in proportion to the length of the text (TC-R1-35-34). The accepted addresses are the same.

## Open findings: proposed roadmap rows

The lead gives the numbers. The order is the severity. The rows: P1 and P5 are R1-127, P2 is R1-128, P3 is R1-129, P4 is in R1-82,
and P6 is on the check list for the EFR go-live.

| ID  | Severity | Proposed row                                                                                                                                                                                                 | Reason not in this item                                   |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| P1  | Medium   | Scan the operating system packages of the 5 images in the CI, and add the ecosystem `docker` to Dependabot. Before the EFR go-live                                                                           | The CI file is the area of R1-123                         |
| P2  | Low      | The worker and the OTP service refuse a database login that is not their own; the API refuses also the owner and the migration login. Do it with R1-118. Think about a separate login for the worker         | It changes the settings of 3 services; near R1-118        |
| P3  | Low      | Password change and reset of a candidate: end the sessions before the write and again after it, as the staff reset does. Now a failure of Redis at that moment keeps the old sessions until their normal end | It changes 2 flows of the account that R1-116 changed now |
| P4  | Low      | The password reset gives the same answer for each account text also when the queue Redis is down                                                                                                             | It changes the order of the steps in the OTP code         |
| P5  | Low      | Digests for the PostgreSQL and Redis images of the tests (`packages/testing`)                                                                                                                                | Only the tests use them                                   |
| P6  | Low      | Security headers on the `308` answers of Next.js that remove a `/` at the end of a path. The answers have no page content, and the target stays on the site. The load balancer can add the headers (R1-32)   | Next.js sends them before the code of the application     |

## Owner questions

- **Q1. Wait time between 2 codes (low).** In 1 special case the shared wait time of the codes can give a small signal about an
  account. The lead session has the details. A: keep it. B: change the wait time of the reset. Recommendation: B, as a small
  row before the EFR go-live. **Answer: B, built with R1-122.**
- **Q2. Codes for 1 recipient in 1 day (low).** The limit is 5 codes in 1 hour, with 5 tries each. There is no limit for a day. A: keep
  it. B: add a limit for a day, for example 15 codes. Recommendation: B. It limits the guesses and the SMS cost.
  **Answer: B with 15 codes, built with R1-122. The candidate reset, the staff reset and all other purposes together
  each have their own count (2026-12-25).**
- **Q3. Re-check after a corrigendum (low).** The approval of the re-check list needs another role than the publication, but it does not
  compare the persons. If the role of a person changes between the 2 steps, 1 person can do both. A: keep it. B: refuse the
  person who prepared or published the version. Recommendation: B, with R1-108 or after it.
  **Answer: B, built with R1-108 (#154).**
- **Q4. A new super admin (residual risk).** 1 super admin can make a second super admin alone. The audit log shows it. A: keep it. B: a
  second super admin approves. C: a message to all super admins. Recommendation: C. **Answer: A.**
- **Q5. Before the first drive.** This is an internal test. A: enough for EFR. B: an independent penetration test on the staging system.
  Recommendation: B, after R1-32. **Answer: A. Our team tests the points of the hosting before the go-live.**
- **Q6. "Other sensitive fields" of §16.** The design has no list. Now Aadhaar and the TOTP secret are encrypted in their columns. Date of
  birth, caste, mobile number, e-mail address and postal address are not. A: the encryption of the disks (R1-32) and the rights are
  enough for these fields, and the design says so. B: encrypt more columns. Recommendation: A, because the search and the rules use these
  fields. **Answer: A. The design §16 says so.**

## Database rights

TC-R1-35-31 reads the rights from the catalogue of PostgreSQL and compares them with a fixed list. A new right fails the test.

| Login         | Used by                 | Result                                                                                                                                 |
| ------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `prb_app`     | Candidate group, worker | No owner, no superuser, no `CREATE`, no delete of audit rows. It has the write rights below that only the admin functions use (R1-118) |
| `prb_admin`   | Admin group             | The rights of `prb_app` and its own named rights (messages, master data, staff lock of a candidate, drafts of a drive configuration)   |
| `prb_read`    | SQL team                | Writes nothing. It cannot read the Aadhaar column, the password hashes, the TOTP secrets and the messages                              |
| `prb_otp_dir` | OTP service             | Writes nothing. Its only right is to run `candidate_has_mobile`                                                                        |
| `PUBLIC`      | Each login              | No right on a table, a column, a sequence or a database, and no `CREATE` on the schema (TC-R1-35-30)                                   |

**The present gap (R1-118, not repaired here).** `prb_app` has these write and run rights, and only functions of the admin group use them:

- Central database, staff: `staff_account` (insert, and update of its columns), `staff_permission_grant` (insert, update of
  `revoked_at`), `staff_recovery_code` (insert, update of `used_at`).
- Central database, drives: `drive_config_publish` and `drive_config_recheck` (insert, update), `drive_config_recheck_item` (insert).
- R1-92 adds no right of `prb_app`: only `prb_admin` writes the marks and the run columns of the re-check.
- Central database, candidates: `duplicate_entry` (update of the 4 columns of the decision), `candidate_link` (insert, and update of the
  4 columns of the unlink), `hold_check_work` (insert, by the trigger of `candidate_link`), and the functions
  `contact_request_open` and `contact_request_warned`.
- Drive databases: `application_hold` (update of `decided_by` and `decision_reason`).

R1-118 must move them together with the 2 lists `R1_118_CENTRAL` and `R1_118_DRIVE` of the test. The read rights of `prb_app` were not
compared with the need of each function. The candidate group and the worker use the same login: see P2.

## Scans

| Scan                                      | Result                                | What is ignored, and why                                                                                                                                 |
| ----------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm audit`, production and all packages | No known vulnerability                | Nothing                                                                                                                                                  |
| OSV-Scanner, 686 packages of the lockfile | No issue, each severity               | Nothing: `osv-scanner.toml` has only a comment                                                                                                           |
| gitleaks, full history                    | No leak                               | 3 fingerprints of old invented values in `.gitleaksignore`; 1 path and 2 patterns for invented values in `.gitleaks.toml`. Each one has its reason there |
| semgrep                                   | Runs in the CI job `sast`: no finding | Only documents and copied skills (`.semgrepignore`). No comment in the code switches a rule off                                                          |
| Operating system packages of the images   | **No scan present** (P1)              | —                                                                                                                                                        |

The `overrides` of `pnpm-workspace.yaml` are upgrades of packages, not ignored advisories. TC-R1-35-23 fails when an ignore entry has no
reason and no end date.

## Not tested yet

These points need the hosting (R1-32, R1-33). Test them on the staging system before the go-live:

- WAF, DDoS protection, IP allow list or VPN of the console, and that the origin is not open to the Internet.
- TLS, the redirect to `https:`, TLS to PostgreSQL and Redis, and private network addresses.
- The cache rules of the CDN: no personal answer in a cache.
- The file bucket: public access blocked, encryption, CORS, malware scan. Since R1-173 staff open a file of a
  candidate only after a clean scan; test it with the steps of `docs/deployment/aws-production-deployment.md`,
  section 5.5.
- The secret manager and the rotation of the keys. `STAFF_TOTP_KEY` has no key ID now, and no command encrypts old Aadhaar rows
  again with a new key.
- Backups and a restore test.
- The log settings of the PostgreSQL server, and the access of the operators (personal logins, `pgaudit`).
- That `/health` is not open to the Internet.

These points need a later item: the payment answer, its signature and its amount (R1-18), and the moved rights (R1-118).

## Note of 2027-01-02: the documents of an earlier application (R1-172)

- With the switch `REUSE_DOCUMENTS_DRIVES` of a drive, the candidate API reads other drive databases for the
  same account. The account ID always comes from the session, never from the request. The browser
  gives only the slot, the version and the number of an application; the number is only compared.
- The read of the earlier drive is a read-only transaction with a time limit. Nothing is written there.
- "View" gives a read link of the file store with the short life of `READ_LINK_TTL_SECONDS`, as the
  read link of the draft.
- The copy examines the type, the size and the checksum of the stored file again, and has its own path.
- Each press writes its pending row before the file is put, so each object has a row and counts for
  `UPLOAD_LINKS_PER_HOUR`.
- "View" writes no audit event, as the present read link. Item R1-135 adds the event for both.
- With the switch off, the API reads no other drive.
