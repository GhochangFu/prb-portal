# R1-120 E-mail warning when a candidate changes their own mobile number: item plan

**Goal:** A change of the mobile number by the candidate also sends 1 warning to the e-mail address of the account.

**Architecture:** `afterChange` of `apps/api/src/account/contact-change/contact-change.service.ts` adds 1 notice to its
list. The template `account_security_notice_email` ("Your WBPRB password or contact details were changed. If you did not
do this, contact the WBPRB helpdesk.") is right for this case, so there is no new text. `sendNotices` does not change.

**Tech Stack:** NestJS, Vitest with Testcontainers, Playwright.

**Spec:** [brief](R1-120-mobile-change-email.brief.md), [test cases](R1-120-mobile-change-email.test-cases.md), design §14, §16, §18.

## Global Constraints

- No migration, no new template, no new setting.
- Change only `afterChange`, its tests and the documents. R1-115 and R1-116 run at the same time.
- The notices go out after the commit. A queue error does not change the answer. No log line has a contact value.

## Decisions

- **P1.** A legacy account can have no e-mail address (`''`, R1-105). Then the change sends only the 2 SMS, as
  `doneNotices` of R1-105 does. Without this rule, each such change gives a false log line `notice_enqueue_failed`.
- **P2.** The address is the address of the account that the request read before the change. A change of the e-mail address
  at the same time sends its own notice to its old address.

## Task 1: The e-mail notice

**Files:** `apps/api/src/account/contact-change/contact-change.service.ts`, `apps/api/test/contact-change.test.ts`,
`apps/portal/e2e/account/contact-change.spec.ts`.

- [ ] Write TC-R1-120-01 to TC-R1-120-05 in `contact-change.test.ts` and TC-R1-120-06 in the test of TC-R1-44-65. Change the
      exact lists of TC-R1-06-78 (2 tests), TC-R1-110-98 and TC-R1-44-65.
- [ ] Run `pnpm --filter api exec vitest run test/contact-change.test.ts`. Expected: TC-R1-120-01, -04 and -05 and the changed
      lists fail, because the e-mail job is missing. TC-R1-120-02 and -03 pass: they protect the present behaviour.
- [ ] Commit `test(red): TC-R1-120-01 to TC-R1-120-06`.
- [ ] In `afterChange`, for the channel `sms`: the 2 SMS notices, then `securityNotice('email', account.email)` when
      `account.email` is not `''`. Update the comment.
- [ ] Run the tests again: all pass. Commit `feat(R1-120): ...`.

## Task 2: The documents

**Files:** `README.md`, `ROADMAP.md` (only the row of this item, after pull request 141).

- [ ] README "SMS relay", "Notices" (the text and the row of `account_security_notice_email`).
- [ ] Commit `docs(R1-120): ...`.

## Design conflicts

None.
