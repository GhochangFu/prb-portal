# R1-112: own-account check in the staff API (lead brief)

Owner decision of 2026-12-23 (Q3, review of #128): a small server repair in its own item, test first, before the EFR go-live.
R1-111 is a different item: do not build it here.

## The defect

In `apps/api/src/staff/admin/staff-admin.service.ts`, `notSelf(call, id)` compares `call.actor.id === id` as text.
`ParseUUIDPipe` in `staff-admin.controller.ts` accepts capital letters and does not change them, and Postgres matches a
UUID in any letter case. So a super admin who calls the API directly with the own ID in capital letters passes the check
"a super admin never changes the own account". The console always sends small letters.

This was found by reading the code and is not proven by a test. If the failing test does not fail, stop and report that.

## Steps

1. Follow `docs/process/delivery.md` in the size of a small repair: a short item plan and test cases (`TC-R1-112-nn`).
2. Write the failing API tests first, in a `test(red)` commit: disable, enable, role, totp-reset and login-unlock with the
   own ID in capital letters. Expect 409 `self_change_refused` and no change of the account.
3. Repair it at 1 place if possible, so that the service always works with the ID in small letters. Check the other uses
   of the path ID in this service: session end, trusted devices, login limit subject, second-factor counters, the
   `found.accountId !== id` check of the revoke, and the `objectId` of the audit events. A key or an audit value made from
   an ID in capital letters must be the same as from small letters. Add a test where the behaviour was wrong.
4. Look for the same pattern (an ID of a path compared as text with an account ID) in the other admin controllers. Repair
   it here only if it is the same own-account or 2-person rule and the change is small. List the others in the pull request.
5. Run lint, typecheck, the format check, the tests of `delivery.md` and the item gate.
6. Open a draft pull request to main, set the roadmap row to `review`, and get all CI checks green.

## Limits

- No migration, no new route, no change of the console pages.
- R1-97, R1-105, R1-107 and R1-110 run at the same time: keep the change small and away from their files.
- Do not merge. Do not push to main. Do not force-push. No secrets in the repository or in logs.

## Done

The draft pull request is open, all CI checks are green and the gate passed. The final message gives the result, the places
checked in step 4, and the open questions for the owner, each with a recommendation.
