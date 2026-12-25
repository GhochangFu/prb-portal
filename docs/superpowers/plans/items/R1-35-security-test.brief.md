# Lead brief: R1-35 Security test against the legacy problems and design §16

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-35-security-test`, cut from `main` at `8bf87677`.
The item must be done before the EFR go-live.

## Goal

Design §11.4: a security test covers the legacy problems of `docs/discovery/00-summary.md` §5, and none of them is present in the new
system. The same for each rule of design §16. The result is a set of automatic tests and 1 report.

## Scope

1. **Matrix.** 1 row for each legacy problem and each rule of §16: what the legacy system did wrong, how the new system stops it, the
   test that proves it (a present test with its ID, or a new one), and the result. Do not write a second test when a good one exists.
2. **New tests** for each row with no proof. Look at least at: SQL injection through each input (also headers and the client IP);
   access to the application, file, PDF or message of another candidate by a changed ID; each admin route with no session, with a
   wrong role and with a grant for another drive; the session cookie flags, fixation and the end of a session; OTP in an answer or a log
   line; limits on tries; CSRF of each route that changes data; the security headers and the CSP; open redirects; file type and size
   checks and signed links; error pages with no technical details; secrets in the code, the images and the client bundles.
3. **Route list.** A test walks all routes of both API groups and fails for a new route that has no decision about its access. Use
   the present route lists if they exist.
4. **Database rights.** The rights of `prb_app`, `prb_admin`, `prb_read` and the OTP login against what they need. R1-118 (move of the admin
   rights) is a separate item: name the present gap, do not repair it.
5. **Dependencies:** the result of the present scans, and what is ignored and why.

## Rules

- Run each test only against the local test stack of the repository (Testcontainers, the test world). **Never** test a live or
  legacy server, and never use a real login, a real number or a real candidate.
- A finding: write a failing test first. A small repair in 1 file area that no parallel item changes can be done in this item,
  with its own commit. A larger repair, or one in the area of R1-116 or R1-108, becomes a proposed roadmap row with its severity.
- **A serious finding** (access to data of another person, a bypass of the login or a permission): stop, do not write the details in the
  pull request text, a commit message or an issue, and tell the user in your session at once.
- The report has no text that helps an attacker of the legacy system, which is still in use: name the kind of the problem, not a URL,
  a parameter or a working input of the legacy system.
- What needs the hosting (WAF, network, TLS, backups) waits for R1-32: list it as "not tested yet".
- R1-116 adds the account lock and new routes. After the lead tells you that it is merged, take `main` in and add its routes.

The report goes to `docs/security/2026-12-r1-35-security-test.md`.

## Dynamic workflow (owner decision of 2026-12-23)

Use the Workflow tool with fewer than 10 agents in each run: parallel readers for the areas of the matrix, then 1 critic that looks for
missing rows, then the tests one area after another.

## Parallel items

These items run at the same time: R1-116 (lock of a candidate account, PR #142, merges first), R1-108 (drive editor), R1-123 (CI
split), R1-35 (security test) and R1-121 with R1-95 (small points of the portal).

- Do not write to the branch of another item, and do not change the files of its area.
- Shared files (`ROADMAP.md`, the README, the design document, the i18n files): change them late, in small, separate commits,
  and only in the lines of this item. In `ROADMAP.md` keep the width of the other rows.
- When the lead tells you that another item is merged, take `main` in with a merge commit.

## Process

- `docs/process/delivery.md`: test cases, then a short item plan, then a failing test commit (`test(red)`) before each code commit.
  Commit and push after each task, so that a stopped session loses no work.
- Item gate `.claude/workflows/item-gate.js` until it passes. All CI checks green on the head. Then a draft pull request
  with the gate result and the owner questions, each with options and a recommendation.
- Never push to `main`, never force-push, never merge. The lead session reviews, and the owner gives the merge word.
- Never put real contact data, codes, keys or candidate rows in the repository, a log line or the pull request.
- The lead sets the roadmap state `done`.
