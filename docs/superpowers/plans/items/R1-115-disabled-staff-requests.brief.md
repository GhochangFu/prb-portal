# Lead brief: R1-115 Open contact change requests end when the staff account is disabled

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-115-disabled-staff-requests`, cut from `main`
at `bd5c33ef`. The item must be done before the EFR go-live.

## Goal

Owner answer Q14 of 2026-12-23 (review of #131): when a super admin disables a staff account, for example after misuse, the open
contact change requests (R1-105) that this staff member opened end automatically, with the audit log. Now a
false request can still be completed within 72 hours if the super admin forgets to cancel it.

## What exists

- `packages/db/migrations/central/0031_contact_request.sql`: the table `contact_request` (states, `end_reason` list,
  `requested_by`), the functions `contact_request_open`, `_warned`, `_complete`, `_end`, and the trigger
  `contact_request_account_changed`, which ends the waiting request when the contact values of an account change.
- `apps/api/src/staff/admin/staff-admin.service.ts`, `setStatus`: the disable, in 1 transaction with the audit context.
- `apps/api/src/contact-request/` (admin and candidate routes) and `apps/console/app/contact-changes/` (list and detail).

## Rules

1. Each request in the state `waiting` with `requested_by` = the disabled account ends in the **same transaction** as the
   disable. If the disable rolls back, no request ends.
2. The ended request has the state `invalid` and a new end reason, for example `staff_disabled`. A request that ended by
   time before the disable becomes `expired`, as in the present trigger. A request that ended before does not change.
3. **Races.** `contact_request_open` reads "the staff account is active" with no lock. A disable at the same time must not leave an
   open request behind. Prove it with tests of 2 connections: open against disable, and complete against disable. Check the
   lock order against a deadlock.
4. Audit: the change of each request is in the audit log with the super admin as the actor and the reason of the
   disable. No contact value is in clear in an audit value (the redaction list of 0031).
5. Enable does not open a request again. A PRB admin opens a new one.
6. An application login gets no new right to change the table directly. A trigger or function of the owner role is the
   present pattern. Keep the function rights as narrow as they are now.
7. Console: the list and the detail show the new end reason in clear words. The confirmation of a disable tells how many
   open requests end. English and Bengali only where the console has both.
8. The candidate side keeps its present neutral answer for a request that is not open. It gives no new signal.
9. Do not count these requests differently for the limit of 10 requests a day.

Central migration number: **0035**. R1-116 runs at the same time and takes 0036. If the order of the merges changes, the lead tells
you.

## Owner questions for the pull request (recommendation first)

1. A super admin changes the role of the staff member, so that they can no longer open requests. Do the open requests end too?
   (a) yes, in this item; (b) no, only a disable. Build only the disable, and give the size of (a).
2. Does the candidate get a message that the request ended? (a) no, a PRB admin contacts them; (b) an e-mail.

## Parallel items

R1-116 (lock of a candidate account) and R1-120 (e-mail warning) run at the same time. Do not change
`apps/api/src/account/`. Shared files (`ROADMAP.md`, the README, the lists of applied migrations in the tests): small, separate
commits.

## Process

- `docs/process/delivery.md`: test cases, then the item plan, then a failing test commit (`test(red)`) before each code
  commit. Commit and push after each task, so that a stopped session loses no work.
- Item gate `.claude/workflows/item-gate.js` until it passes. All 19 CI checks green on the head. Then a draft pull request
  with the gate result and the owner questions, each with options and a recommendation.
- Never push to `main`, never force-push, never merge. The lead session reviews, and the owner gives the merge word.
- Never put real contact data, codes, keys or candidate rows in the repository, a log line or the pull request.
- Change `ROADMAP.md` only in the row of this item. The lead sets the state `done`.
