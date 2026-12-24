# Lead brief: R1-120 E-mail warning when a candidate changes their own mobile number

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-120-mobile-change-email`, cut from `main` at
`bd5c33ef`. The item must be done before the EFR go-live. It is a small item: keep the plan and the change small.

## Goal

Owner answer Q1 of 2026-12-24 (review of #137): when a candidate changes their own mobile number, the account also gets a warning by
e-mail. Now this change sends only SMS (to the old and the new number), and the SMS text `WBPRB_ACC_ALERT` has no DLT
approval yet, so the relay refuses it. If a stranger makes the change, the owner of the account sees nothing. The
e-mail stays useful after the approval too.

## What exists

- `apps/api/src/account/contact-change/contact-change.service.ts`, `afterChange`: the notices after the commit. A change of the e-mail
  address already sends an e-mail to the old address.
- The template `account_security_notice_email` in `packages/notify/src/templates.ts`. An e-mail needs no DLT approval.
- `apps/api/src/account/notices.ts` `sendNotices`: an error of the queue gives a log line and does not fail the change.

## Rules

1. A change of the mobile number adds 1 e-mail notice to the e-mail address of the account, next to the 2 SMS notices. The
   present template and purpose are sufficient: do not write a new text unless the present one is wrong for this case.
2. The present rules stay: the notices go out after the commit, a queue error does not change the answer, and no log line has a
   contact value.
3. A change that is refused sends no e-mail.
4. The tests that count or list the notices of this change get the new exact list. Do not make them wider.
5. Update the README and the comment of `afterChange`.
6. Look at the other changes of an account (password change, password reset, staff change of R1-105): report in the pull request if one of
   them sends only SMS. Do not repair it in this item.

No migration.

## Parallel items

R1-115 and R1-116 run at the same time. R1-116 changes other files of `apps/api/src/account/`. Change only `afterChange`, its tests and
the documents.

## Process

- `docs/process/delivery.md`: test cases, then the item plan, then a failing test commit (`test(red)`) before each code
  commit. Commit and push after each task, so that a stopped session loses no work.
- Item gate `.claude/workflows/item-gate.js` until it passes. All 19 CI checks green on the head. Then a draft pull request
  with the gate result and the owner questions, each with options and a recommendation.
- Never push to `main`, never force-push, never merge. The lead session reviews, and the owner gives the merge word.
- Never put real contact data, codes, keys or candidate rows in the repository, a log line or the pull request.
- Change `ROADMAP.md` only in the row of this item. The lead sets the state `done`.
