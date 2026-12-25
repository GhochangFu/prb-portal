# R1-122 Password Notice by E-mail and Code Limits: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the e-mail warning of R1-122, the separate wait time of the reset code and the limit of 15
codes for 1 recipient in 1 day, in 1 small pull request. No migration, no new route.

**Test cases:** [R1-122-password-code-safety.test-cases.md](R1-122-password-code-safety.test-cases.md).

## Decisions

- **D1 E-mail text.** The present template `account_security_notice_email` already names the password.
  `packages/notify/src/templates.ts` does not change (R1-108 part 2 changes it now). Owner question.
- **D2 Notices.** 1 function `passwordChangedNotices(account)` in `apps/api/src/account/notices.ts` gives
  the SMS and the e-mail for the 2 flows. An account with no e-mail address gets only the SMS, as in
  R1-120.
- **D3 Wait time.** The code request of `password_reset` has its own wait time, with the same length
  (`OTP_RESEND_COOLDOWN_SECONDS`) and its own key. Each other purpose keeps the present key, so a wait
  that runs during the deployment stays. The wait time of the staff reset does not change.
  The public OTP route also takes the purpose `password_reset` (the portal does not use it). There a
  limit now gives the same answer as an accepted request, as the reset route of the API does (owner
  answer Q17 of R1-06).
- **D4 Limit of the day.** A new setting `OTP_RECIPIENT_DAY_LIMIT` (1 to 100, default 15). The day is the
  Indian day (from 00:00 IST), as for the day limits of the password change and the contact change. The same atomic script checks it, so a refused request
  changes no key. The limits of the R1-105 codes (staff change of contact details,
  `contact_request`) do not change. The owner decided (2026-12-25)
  separate counts of 1 hour and of 1 day for the candidate reset and for the staff reset. All other
  purposes have 1 count together, with the present keys. Each count has the same 2 limits.
- **D5 Countdown.** A wait can now be longer than 1 hour. The 2 countdowns show hours from 1 hour.
- **D6 Help page (owner decision of 2026-12-25).** The help text also names the limit of the day. The portal
  server reads `OTP_RECIPIENT_DAY_LIMIT`, as the other settings of R1-104. The English text is version 5.
- **D7 Message at the limit of the day (owner decision of 2026-12-25).** The OTP service marks a refusal by
  the limit of the day. The public OTP route, the contact change and the edit of an application then give
  `429` `daily_limit_reached` (an existing code), and the portal shows a message with the helpdesk contact
  from the site settings. The password reset gives no sign: its page shows the same line about the limit,
  with the contact, after each code request. At sign-up, the wait of a refused mobile number or e-mail
  address ends when the candidate types another valid one (gate finding, TC-R1-122-19).

## Tasks

Each task: the failing tests (`test(red)`), the code, commit and push.

- [x] **Task 1 (e-mail):** TC-R1-122-01 to -04. `apps/api/src/account/notices.ts`,
      `password/password.service.ts`, `password-reset/password-reset.service.ts`.
- [x] **Task 2 (wait time):** TC-R1-122-05, -06, -13. `packages/notify/src/otp/keys.ts`, `service.ts`,
      `apps/otp/src/otp/otp.controller.ts`.
- [x] **Task 3 (limit of the day):** TC-R1-122-07 to -11. `packages/notify/src/config.ts`,
      `otp/keys.ts`, `otp/scripts.ts`, `otp/service.ts`, `.env.example`, the README.
- [x] **Task 4 (countdown):** TC-R1-122-12. `apps/portal/lib/account-format.ts`,
      `packages/ui/src/form/OtpInput.tsx`.
- [x] **Task 5:** the README, the answers in the security test document, the roadmap row.
- [x] **Task 7 (message at the limit of the day):** TC-R1-122-14 to -17. `packages/notify/src/otp`,
      `apps/otp`, `contact-change.service.ts`, `application-edit.service.ts`, the account screens and the edit
      screen of the portal.
- [x] **Task 8 (help page):** TC-R1-122-18. `portal-env.ts`, `text-values.ts`, `help.json`, `.env.example`,
      the README.
- [x] **Task 9 (separate counts, gate finding):** TC-R1-122-20, -21. `packages/notify/src/otp/keys.ts`,
      `service.ts`, `SignUpFlow.tsx`, the README.
- [x] **Task 6:** the item gate, then the draft pull request.
