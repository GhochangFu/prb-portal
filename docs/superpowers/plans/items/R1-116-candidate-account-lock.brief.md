# Lead brief: R1-116 A super admin locks and unlocks a candidate account

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-116-candidate-account-lock`, cut from `main` at
`bd5c33ef`. The item must be done before the EFR go-live.

## Goal

Owner answer Q15 of 2026-12-23 (review of #131): if a false contact change request succeeds, a stranger has the account of
the candidate. Staff can open a new request (R1-105) to give it back, but the stranger is logged in and can refuse it with
"This was not me". A super admin must be able to lock the account, with a reason and the audit log. The lock ends
the sessions, and a locked account cannot refuse a contact change request.

## What exists

- `packages/db/migrations/central/0007_candidate_account.sql`: `candidate_account` with explicit column rights and no status.
- `apps/api/src/account/`: login, sessions in Redis (`sessions.endAll`), device trust (`loginTrust.revokeAll`), password reset,
  own contact change. `request.ts` `sessionAccountOf` reads the account; some routes use only `sessionOf` or `LoginGuard`.
- `apps/api/src/contact-request/`: the requests of R1-105. `candidate/account.service.ts` has the refusal by the candidate.
- `packages/staff/src/catalogue.ts`: the permissions. `apps/console/app/contact-changes/`: the small candidate search.
- The login `prb_admin` of the admin group (R1-117). Newer items give a write right of the console only to it (0033, 0034).

## Rules

1. Lock and unlock need a new permission for the super admin only, a reason, and an authenticator code of the last 5 minutes, as in
   R1-105. Each one gives 1 audit event with the old and the new state.
2. Only `prb_admin` can write the lock. `prb_app` can read it. Extend the exact rights lists of TC-R1-117-05 and
   `with-audit.test.ts`; do not make them wider.
3. The lock ends all sessions and the device trust of the account. The database is the authority: a session that starts at the same
   time as the lock, or stays because Redis has a fault, must not work. **Each** candidate route with a session refuses a
   locked account. Prove it with a test that walks the list of routes, so that a later route cannot forget it.
4. A locked account cannot log in, reset the password, change its contact values, refuse a contact change request, save a
   draft, submit or edit. A public route gives no signal that an account exists or is locked (same answer and time as now).
5. Staff can open a contact change request for a locked account, and the candidate can complete it with the 2 codes while the
   account is locked. This is the purpose of the lock. The 24-hour wait and the warnings of R1-105 do not change.
6. **The password.** The stranger can know or have changed the password. After an unlock, the old password must not
   work: the candidate sets a new one with the password reset (codes to the confirmed contact values).
7. Applications, files, audit records and messages do not change. The work of the staff on a submitted application
   continues.
8. Console: the super admin finds the candidate with the present small search, sees the lock state (since when, by whom, the
   reason), and locks or unlocks. The page warns when an open drive closes soon, because a locked candidate cannot submit.
9. The lock is not the temporary login delay of R1-46 (`account.login_locked`). Use different names in the code, the audit
   log and the console.

Central migration number: **0036**. R1-115 runs at the same time and takes 0035.

## Owner questions for the pull request (recommendation first)

1. What does a candidate with a locked account see at the log-in? (a) "Contact the WBPRB helpdesk", only after a correct password;
   (b) the same general error as for a wrong password.
2. When does the lock end after a completed contact change? (a) a super admin unlocks it; (b) automatically.
3. Does the candidate get a message at a lock or an unlock? (a) no, because the stranger can hold the contact values; (b) an
   e-mail at the unlock only.

Build (a) in each case. If rule 6 needs a decision that changes the design, stop and ask before you build it.

## Parallel items

R1-115 (requests of disabled staff) changes `staff-admin.service.ts` and the end reasons of `contact_request`. R1-120 changes only
`contact-change.service.ts` (`afterChange`). Avoid these places. Shared files (`ROADMAP.md`, the README, the menu, the catalogue,
the i18n files, the lists of applied migrations in the tests): small, separate commits. The pull request has screenshots
of the console pages (Light and Dark, 1366 and 375 px). WCAG 2.1 AA.

## Process

- `docs/process/delivery.md`: test cases, then the item plan, then a failing test commit (`test(red)`) before each code
  commit. Commit and push after each task, so that a stopped session loses no work.
- Item gate `.claude/workflows/item-gate.js` until it passes. All 19 CI checks green on the head. Then a draft pull request
  with the gate result and the owner questions, each with options and a recommendation.
- Never push to `main`, never force-push, never merge. The lead session reviews, and the owner gives the merge word.
- Never put real contact data, codes, keys or candidate rows in the repository, a log line or the pull request.
- Change `ROADMAP.md` only in the row of this item. The lead sets the state `done`.
