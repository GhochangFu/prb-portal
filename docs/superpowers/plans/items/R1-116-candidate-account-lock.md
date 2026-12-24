# R1-116 A super admin locks and unlocks a candidate account: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A super admin locks and unlocks a candidate account, with a reason and the audit log. A locked account has no session that works, and cannot refuse a contact change request.

**Architecture:** 4 new columns of `candidate_account` hold the lock. Only `prb_admin` can write them. The database is the authority: `LoginGuard` of the candidate group reads the lock for each request with a session. The admin group has 3 new routes. The console has a new part on the page of a candidate and a new page for the form.

**Tech Stack:** TypeScript, NestJS, Kysely (`sql` tag only), PostgreSQL 16 (plpgsql), Redis 7, Vitest, Testcontainers, Next.js, Playwright.

**Spec:** the brief `R1-116-candidate-account-lock.brief.md`, and design §7, §10, §14 and §16. The test cases are in `R1-116-candidate-account-lock.test-cases.md`.

## Global Constraints

- No dynamic SQL. Each statement uses parameters. Only `packages/accounts` names `candidate_account` in TypeScript.
- Each staff route has exactly 1 access marker. Each write runs in `withAudit` and gives 1 audit event.
- A log line has only IDs, the event name and `errorFields(error)`. The reason is never in a log line or a URL.
- All times come from the service clock (`runtime.now()`).
- The test name starts with the test case ID. The `test(red)` commit comes before the code commit. Commit and push after each task. Never push to `main`, never force-push, never merge.
- Parallel items: do not change `staff-admin.service.ts`, the end reasons of `contact_request` (R1-115) or `afterChange` of `contact-change.service.ts` (R1-120).

## Review Focus

No line of the build plan Review Focus names R1-116. Review Focus 5 applies to the public steps: "the response does not show whether an account exists". TC-R1-116-25, TC-R1-116-28 and TC-R1-116-38 pin it.

## Decisions

- **P1 Names.** The name of the lock is "staff lock", never "login lock" (rule 9). Permission `candidate.account_lock`. Audit events `account.staff_lock` and `account.staff_unlock`. Error codes `account_staff_locked`, `already_locked`, `not_locked`. Columns `staff_locked_at`, `staff_locked_by`, `staff_lock_reason`, `staff_access_ended_at`. The console says "Account lock".
- **P2 The database ends the access.** The lock and the unlock each set `staff_access_ended_at`. The candidate group refuses a session that started at or before this time, also after the unlock. The admin group does not have the key of the candidate sessions (`SESSION_HMAC_KEY`), and does not get it. So it cannot remove the sessions in Redis. The candidate group removes the sessions and the trusts of the account from Redis when it refuses the first of them. A fault of Redis changes nothing in the result.
- **P3 The columns are in `candidate_account`,** not in a new table. The lock of the row makes a lock serial with a password reset, an own contact change and the completion of a contact change request.
- **P4 Rights.** `prb_admin` gets `update` on the 4 columns. `prb_app` loses the `insert` on the table and gets the `insert` on the 10 columns that the registration writes, so it cannot add a locked account. `prb_read` gets no right on the 4 columns.
- **P5 A trigger guards the state.** It refuses a second lock, a change of a part of the lock, and a lock or an unlock that does not move `staff_access_ended_at` forward or keep it. A check makes the time, the staff ID and the reason all present or all absent.
- **P6 The old password (rule 6).** A password is valid only when `password_changed_at` is after `staff_access_ended_at`. The unlock does not change the hash: thus the password reset can refuse the old password as the new one (`password_same`), and `prb_admin` writes no hash. This rule is 1 function in `packages/accounts`. It uses only the present columns and does not change the design. `updatePasswordHash` sets `password_changed_at` after `staff_access_ended_at` also when the clocks of 2 servers differ.
- **P7 Login.** The limits of R1-46 and R1-72 come first. A device trust does not count when the password is not valid. The password check always does the same hash work. A correct password of a locked account gives `403` `account_staff_locked`, before a rehash, a session or a trust. After an unlock, the old password gives the `401` of a wrong password. After `sessions.create` the login reads the account again: a lock during the login ends the new session.
- **P8 Password reset.** Steps 1 and 2 do not change. Step 3 writes only when the account is not locked. The token is used up.
- **P9 `updateContact`** refuses a locked account by default. Only the completion of a staff request allows it (rule 5). The refuse of a request first takes a share lock of the row of the account, and refuses when it is locked.
- **P10 Closing drives.** The warning shows each open drive that ends in less than 72 hours, the life of a contact change request. It does not depend on a draft of the candidate.
- **P11 Pages.** The page `/contact-changes/candidates/[candidateId]` shows the state to a super admin only. The page `/contact-changes/candidates/[candidateId]/lock` has the form for the lock or the unlock.
- **P12 The cost.** 1 more read of the primary key for each request with a session. A fault of PostgreSQL gives `500` for each route with a session (fail closed).

## Tasks

- [ ] **Task 1: Database.** `packages/db/migrations/central/0036_candidate_staff_lock.sql`; the exact lists of rights; the lists of applied migrations. Cases 01 to 05.
- [ ] **Task 2: Permission and store.** `packages/staff/src/catalogue.ts`; `packages/accounts/src/staff-lock.ts` (`readStaffLock`, `lockAccount`, `unlockAccount`, `accessOf`, `lockedForShare`, `passwordEnded`); `store.ts` (`updatePasswordHash`, `updateContact`). Cases 06 and parts of 04, 30, 35.
- [ ] **Task 3: Candidate group.** `LoginGuard` with `SessionCheck.access`; login; password reset; password change; contact change; refuse of a request; completion of a request. Cases 18 to 39.
- [ ] **Task 4: Admin group.** `apps/api/src/candidate-lock/`: `GET /admin/v1/candidate-locks/:candidateId`, `POST …/lock`, `POST …/unlock`. Cases 07 to 17 and 40 to 42, 46.
- [ ] **Task 5: Walk of the routes.** The test reads the routes of the running application. Cases 20 and 21.
- [ ] **Task 6: Portal.** The text of `account_staff_locked` in English and Bengali. Case 48.
- [ ] **Task 7: Console.** The state, the form page, the route handlers, the label of the permission. Cases 43 to 45, 47 and 49, with screenshots in Light and Dark at 1366 px and 375 px.
- [ ] **Task 8: Documents and checks.** README; coverage, lint, types, format; the item gate; the draft pull request.
