# Roadmap: new WBPRB recruitment portal, release 1

Release 1 is the application part (design §11). Each row is one item. Each item gets its own
plan, branch, pull request and gates ([delivery process](docs/process/delivery.md)). The states are
`todo`, `blocked`, `planning`, `planned`, `building`, `review` and `done`.

Design: [2026-12-05-prb-portal-design.md](docs/superpowers/specs/2026-12-05-prb-portal-design.md).
Build plan: [2026-12-05-release-1-build-plan.md](docs/superpowers/plans/2026-12-05-release-1-build-plan.md).

The order follows design §11.3. Each milestone gives a system that can run more of a drive. If the
time is short, M7 items R1-29 and R1-30 move to a later release.

## M0 Platform

| ID    | Item                                                                                                                                                                                                                                   | Design          | Depends      | State  | Plan                                                                               | PR                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------ | ------ | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| R1-00 | Private GitHub repo, `main` (no protection, see build plan Task 4), pull request template, GitHub Actions CI, GitLab copy as a second remote, agent and workflow files                                                                 | §17, process    | —            | `done` | [build plan](docs/superpowers/plans/2026-12-05-release-1-build-plan.md#item-r1-00) | [#4](https://github.com/GhochangFu/prb-portal/pull/4)                                                            |
| R1-01 | Monorepo: pnpm + Turborepo, NestJS API with candidate and admin groups, worker, 2 Next.js apps, config package, dev stack (PostgreSQL, Redis, S3 store, Mailpit), Dockerfiles                                                          | §5, §17         | R1-00        | `done` | [build plan](docs/superpowers/plans/2026-12-05-release-1-build-plan.md#item-r1-01) | [#6](https://github.com/GhochangFu/prb-portal/pull/6)                                                            |
| R1-02 | Database platform: central migrations, drive database creation from the standard schema, connection for each drive, migrations to all drive databases, least-privilege logins, flat views                                              | §6.1, §6.3, §16 | R1-01        | `done` | [item plan](docs/superpowers/plans/items/R1-02-database-platform.md)               | [#8](https://github.com/GhochangFu/prb-portal/pull/8)                                                            |
| R1-03 | Audit log: INSERT-only tables, hash chain, triggers, actor context, chain check job, daily write-once copy                                                                                                                             | §14             | R1-02        | `done` | [item plan](docs/superpowers/plans/items/R1-03-audit-log.md)                       | [#10](https://github.com/GhochangFu/prb-portal/pull/10)                                                          |
| R1-04 | Outbox and candidate summary: outbox rows, copy job, summary rows with versions, drive statistics job, rebuild job                                                                                                                     | §6.4            | R1-02, R1-03 | `done` | [item plan](docs/superpowers/plans/items/R1-04-outbox-summary.md)                  | [#13](https://github.com/GhochangFu/prb-portal/pull/13)                                                          |
| R1-39 | Separate Redis for the queues: setting `REDIS_QUEUE_URL` with `REDIS_URL` as the default, in the config package, the worker and the OTP service                                                                                        | §15             | R1-05        | `done` | [item plan](docs/superpowers/plans/items/R1-39-queue-redis.md)                     | [#45](https://github.com/GhochangFu/prb-portal/pull/45)                                                          |
| R1-40 | OpenTelemetry: traces, metrics and structured logs with the trace identifier in the API, the worker and the OTP service; no secret in a log line (the 2 web apps: R1-48)                                                               | §17.1           | R1-01, R1-05 | `done` | [item plan](docs/superpowers/plans/items/R1-40-opentelemetry.md)                   | [#45](https://github.com/GhochangFu/prb-portal/pull/45), [#47](https://github.com/GhochangFu/prb-portal/pull/47) |
| R1-41 | Hourly anchor of the audit hash chains in the write-once storage, and a check of the chains against the anchors                                                                                                                        | §14             | R1-03        | `done` | [item plan](docs/superpowers/plans/items/R1-41-audit-anchor.md)                    | [#35](https://github.com/GhochangFu/prb-portal/pull/35), [#40](https://github.com/GhochangFu/prb-portal/pull/40) |
| R1-42 | Audit context for each DELETE and TRUNCATE of a data table (option B of PR #15)                                                                                                                                                        | §14, §16        | R1-03        | `done` | [item plan](docs/superpowers/plans/items/R1-42-delete-audit-context.md)            | [#26](https://github.com/GhochangFu/prb-portal/pull/26)                                                          |
| R1-43 | Chain check reads only a window or a daily summary of anchors; needed before production audit retention is set (follow-up of R1-41, owner review of #35)                                                                               | §14             | R1-41        | `todo` |                                                                                    |                                                                                                                  |
| R1-47 | Trace context through `summary_outbox`: a nullable `trace_carrier` column in a drive migration, set by the API with `injectTraceCarrier`, read by the summary copy job; owns TC-R1-40-47 (owner answer A of 2026-12-10, review of #45) | §6.4, §17.1     | R1-40        | `todo` |                                                                                    |                                                                                                                  |
| R1-48 | OpenTelemetry in the 2 web apps (`apps/portal`, `apps/console`): traces, metrics and structured logs with the trace identifier (owner answer B of 2026-12-10, review of #45)                                                           | §17.1           | R1-40, R1-38 | `todo` |                                                                                    |                                                                                                                  |
| R1-49 | The log line `unhandled error` of `SafeErrorFilter` writes only the error name and code, not the message (owner answer F(b) of 2026-12-10, review of #45)                                                                              | §16, §17.1      | R1-40        | `todo` |                                                                                    |                                                                                                                  |

R1-39, R1-40 and R1-41 come from design revision 3 (the external review of 2026-12-07,
[report](docs/reviews/2026-12-07-chatgpt-architecture-review.md)). R1-40 must be done before M3 starts.

- CI note (2026-12-09): the `test` job took 27 to 29 min after R1-12 and R1-10, and 21 to 30 min
  on main after both (run 48275276755 was cancelled at the old limit; each test passed). Done in
  [#44](https://github.com/GhochangFu/prb-portal/pull/44): the job is split into 4 parallel jobs
  by package (`test (audit)`, `test (db)`, `test (apps)`, `test (e2e)`), each with its own
  PostgreSQL and Redis; the longest took 10.8 min on the pull request. The limit of each job is
  30 min. Follow-up only if a job comes near 20 min: make the tests of `@prb/audit` faster.

## M1 Identity

| ID    | Item                                                                                                                                                                                                                                              | Design         | Depends             | State    | Plan                                                                  | PR                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------- | -------- | --------------------------------------------------------------------- | ------------------------------------------------------- |
| R1-05 | OTP and notification service: cryptographic OTP, Redis limits, SMS and email adapters (fake first), DLT template IDs, queue                                                                                                                       | §5.2, §16, §18 | R1-01               | `done`   | [item plan](docs/superpowers/plans/items/R1-05-otp-notification.md)   | [#19](https://github.com/GhochangFu/prb-portal/pull/19) |
| R1-06 | Candidate accounts: registration with mobile and email OTP, Argon2id login, sessions, password reset, change of mobile or email with 2 OTPs, optional encrypted Aadhaar, bot check (CAPTCHA after a limit) on registration and on the OTP request | §7, §16, §16.1 | R1-03, R1-05        | `done`   | [item plan](docs/superpowers/plans/items/R1-06-candidate-accounts.md) | [#30](https://github.com/GhochangFu/prb-portal/pull/30) |
| R1-07 | Staff accounts: roles, permissions, scope, authenticator 2FA, admin group guard                                                                                                                                                                   | §10, §16       | R1-03               | `done`   | [item plan](docs/superpowers/plans/items/R1-07-staff-accounts.md)     | [#38](https://github.com/GhochangFu/prb-portal/pull/38) |
| R1-08 | Duplicate check: name, date of birth, father's name and mother's name with tolerance (Bengali and English), queue, link decision                                                                                                                  | §7             | R1-06, R1-07, R1-12 | `done`   | [item plan](docs/superpowers/plans/items/R1-08-duplicate-check.md)    | [#46](https://github.com/GhochangFu/prb-portal/pull/46) |
| R1-46 | Login lock per account and IP address or device, or a growing delay, for staff and candidates (ASVS 2.2.1), follow-up of R1-07 Q15                                                                                                                | §16            | R1-06, R1-07        | `todo`   |                                                                       |                                                         |
| R1-50 | Unlink with a reason: a PRB admin or a super admin removes a wrong link of 2 candidate accounts (R1-08 owner answer Q7 of 2026-12-10); needed before R1-16 goes live                                                                              | §7             | R1-08               | `review` | [item plan](docs/superpowers/plans/items/R1-50-unlink-reason.md)      |                                                         |

R1-05 follow-ups (owner answers of 2026-12-07 in the review of #19):

- A failed enqueue after the Redis script keeps the state and the resend wait (up to 60 s). Repair it
  in a later change of the request rule, with its own tests.
  With R1-39 the queue Redis can be down alone; the same change releases the cooldown and the OTP
  state when the add fails, and so a timed-out add cannot send a late SMS (owner answer C(b) of
  2026-12-10, review of #45).
- A search column (keyed hash of the mobile number or e-mail) for `notification_log` comes with the
  helpdesk item. It needs a design decision, because of the R1-04 rule "no hash in a new column".
- R1-39 moves the queues to their own Redis. The OTP state stays on a Redis with `noeviction`.
- The apps stay out of the dev compose file; they run with pnpm in development.
- The real SMS and e-mail providers and the DLT values (the Board has them in the legacy system) come
  in a later item. Until then a staging system can use `NOTIFY_ALLOW_FAKE_SENDERS=true`.

## M2 Drive configuration and rules

| ID    | Item                                                                                                                                                                                                                                                 | Design            | Depends      | State  | Plan                                                                                             | PR                                                                                                               |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------ | ------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| R1-09 | Rule engine package: form definition schema, library of parts, eligibility, age, fee, "show field if", same result in browser and server                                                                                                             | §8.1, §8.2        | R1-01        | `done` | [item plan](docs/superpowers/plans/items/R1-09-rule-engine.md)                                   | [#29](https://github.com/GhochangFu/prb-portal/pull/29)                                                          |
| R1-10 | Drive configuration as versioned file, test candidates, drive creation, the 2024 drives (ExamID 31 to 34) as acceptance tests                                                                                                                        | §8.3, §8.4, §11.4 | R1-02, R1-09 | `done` | [item plan](docs/superpowers/plans/items/R1-10-drive-configuration.md)                           | [#36](https://github.com/GhochangFu/prb-portal/pull/36)                                                          |
| R1-11 | Seat matrix entry and checks                                                                                                                                                                                                                         | §8.5              | R1-10        | `todo` |                                                                                                  |                                                                                                                  |
| R1-38 | UI foundation: UX design from the design system "WBPRB Candidate Portal" (candidate flow, admin layout, languages, mobile first, accessibility, GIGW check), mockups for owner approval, shared UI component package for the portal and console apps | §11.1, §11.2, §20 | R1-01        | `done` | [UX design](docs/ux/README.md), [item plan](docs/superpowers/plans/items/R1-38-ui-foundation.md) | [#25](https://github.com/GhochangFu/prb-portal/pull/25), [#32](https://github.com/GhochangFu/prb-portal/pull/32) |

M2 follow-ups (from the reviews of #29 and #32, 2026-12-08):

- R1-09 open points for the Board: the 29 February rule of "reference date minus N years", the
  service length at the end of a month (R1-10 compares the 2024 drives with the legacy results), a
  rule whose `when` is false is left out of the eligibility list, and a fee row with an unknown `when`
  shows no fee (see the body of #29).
- The rule engine gives the fee in whole paise; `formatMoney` of `@prb/ui` takes whole rupees. The
  first screen that shows a fee connects them (for example a `formatPaise`).
- The Board gives the helpline number, the hours and the e-mail address before go-live
  (`packages/ui/site-settings.json`).
- A Bengali reader of the Board checks `packages/ui/i18n/bn.json` before go-live.

R1-38 needs no back-end item, so it can run at the same time as M1 and M2. The screens of R1-06,
M3, M5, M6 and R1-30 use its components.
For the UX design and the mockups of R1-38, use the skills or plugins taste
(`design-taste-frontend`), hallmark and `impeccable` (owner decision 2026-12-07).

R1-38 uses the design system "WBPRB Candidate Portal" (owner decision 2026-12-07) as the reference for
the UI and the UX: [claude.ai artifact](https://claude.ai/artifact/9Xgr6SrZPPM6pX6tGMofAW), version
`1796646482-d308`. It is private to the owner. It holds:

- the visual language: a Swiss grid with one Kantha detail, the running stitch, for progress and
  completion;
- the tokens (`tokens.json`): colour, type, spacing and radii, with Light, Dark and High contrast
  (GIGW) themes;
- the type: Public Sans, with Noto Sans Bengali and Noto Sans Devanagari, and JetBrains Mono for
  numbers that a candidate copies;
- 23 components as HTML and CSS recipes (`components/bundle.css`, an `rb-*` class for each);
- the rules for voice and content, the application form and accessibility (WCAG 2.1 AA, GIGW);
- the logo of the Board (`assets/Logos/wbprb-logo.png`).

A copy of the design system is in [docs/design-system](docs/design-system/), so that cloud sessions
can read it. R1-38 makes the component package from it. Where the design system and the design
document do not agree, the owner decisions in
[OWNER-DECISIONS.md](docs/design-system/OWNER-DECISIONS.md) apply: e-mail with OTP is required,
the languages are English and Bengali, there is no "Withdraw application", the fonts are hosted
with the apps, and the admin console uses the same tokens.

## M3 Candidate application

| ID    | Item                                                                                                                                                                                                          | Design            | Depends      | State    | Plan                                                                      | PR                                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------ | -------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| R1-12 | Profile in the central database, with state, district, subdivision, police station and commissionerate masters, optional encrypted Aadhaar (last 4 digits shown)                                              | §6.2, §7          | R1-06, R1-38 | `done`   | [item plan](docs/superpowers/plans/items/R1-12-candidate-profile.md)      | [#37](https://github.com/GhochangFu/prb-portal/pull/37), [#41](https://github.com/GhochangFu/prb-portal/pull/41) |
| R1-44 | Portal screens: registration, log-in, password reset, contact change (on the R1-06 API)                                                                                                                       | §7, §11.1         | R1-06, R1-38 | `done`   | [item plan](docs/superpowers/plans/items/R1-44-portal-account-screens.md) | [#51](https://github.com/GhochangFu/prb-portal/pull/51)                                                          |
| R1-13 | Drive list with eligibility before the start                                                                                                                                                                  | §11.1             | R1-10, R1-12 | `done`   | [item plan](docs/superpowers/plans/items/R1-13-drive-list.md)             | [#50](https://github.com/GhochangFu/prb-portal/pull/50)                                                          |
| R1-14 | Application draft in the drive database, form from the configuration, checks on each save                                                                                                                     | §6.2, §8          | R1-13        | `review` | [item plan](docs/superpowers/plans/items/R1-14-application-draft.md)      | [#56](https://github.com/GhochangFu/prb-portal/pull/56)                                                          |
| R1-15 | Photo, signature and documents: browser crop, signed upload, check after upload, print copy                                                                                                                   | §12.1             | R1-14        | `todo`   |                                                                           |                                                                                                                  |
| R1-16 | Preview, declarations, final submit: lock, profile snapshot, rule version, application number, outbox                                                                                                         | §6.2              | R1-04, R1-15 | `todo`   |                                                                           |                                                                                                                  |
| R1-17 | Templates and PDF renderers, application PDF, confirmation SMS and email                                                                                                                                      | §12.2, §12.3, §18 | R1-16, R1-05 | `todo`   |                                                                           |                                                                                                                  |
| R1-53 | Move the account texts of R1-44 (`apps/portal/i18n/account.en.json`, `account.bn.json`) into the 1 translation file of each language in `packages/ui/i18n` (owner answer Q6 (b) of 2026-12-10, review of #51) | §18               | R1-44        | `todo`   |                                                                           |                                                                                                                  |

- R1-12 open point (owner, 2026-12-09): decide "1 Aadhaar number on 1 account" before release.
  The rule needs a keyed HMAC column of the number. R1-12 has no such column.
- R1-12 note for R1-13 and R1-14: the profile stores the category `OBC` and the state `IN-WB`. The
  drive files use the option codes `G`, `A`, `B`, `O`, `C`, `T` (and `E` in `wbp_si_2024` only)
  and the domicile codes `"36"` (West Bengal) and `"10"` (another state). R1-13 maps the profile
  values to the drive values in `@prb/eligibility`; R1-14 uses the same mapping. Owner decision
  (2026-12-10): from the current drive on, OBC is 1 category (code `O`, with the criteria and the
  fee of OBC-A or OBC-B); `A` and `B` are only for past drives, and the profile has no OBC
  sub-category.

## M4 Payment

| ID    | Item                                                                                                                                                                                                                                                 | Design    | Depends      | State                                                                | Plan | PR  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------ | -------------------------------------------------------------------- | ---- | --- |
| R1-18 | Payment service: payment interface, payment database, test-mode adapter, signed result to the API, paid in one transaction with a row lock, repeat-safe, repay until the closing date, outbox of verified results with resend until the API confirms | §5.2, §13 | R1-16        | `todo`                                                               |      |     |
| R1-19 | Real gateway adapter, ported from the legacy `portal-pg-service` mappings                                                                                                                                                                            | §13       | R1-18        | `blocked` (open item 1: gateway)                                     |      |     |
| R1-20 | Nightly reconciliation and the mismatch list, the list of double payments and the refund record (policy: open item 13)                                                                                                                               | §13       | R1-18        | `todo`                                                               |      |     |
| R1-21 | e-Sahaj channel: VLE role and accounts, kiosk flow with candidate OTP, e-Sahaj adapter, VLE mobile block, report by VLE                                                                                                                              | §8.7      | R1-18, R1-07 | `todo` (the e-Sahaj interface details are needed before the adapter) |      |     |

## M5 Edit window and candidate dashboard

| ID    | Item                                                                                                      | Design      | Depends      | State  | Plan | PR  |
| ----- | --------------------------------------------------------------------------------------------------------- | ----------- | ------------ | ------ | ---- | --- |
| R1-22 | Edit window: allowed fields, edit count, OTP, fee difference payment, old and new values in the audit log | §8.6        | R1-18        | `todo` |      |     |
| R1-23 | "My applications" from the candidate summary, with the next action                                        | §6.4, §11.1 | R1-04, R1-16 | `todo` |      |     |

## M6 Admin console

| ID    | Item                                                                                                                                                                              | Design    | Depends             | State  | Plan                                                             | PR                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------- | ------ | ---------------------------------------------------------------- | ------------------------------------------------------- |
| R1-24 | Admin console shell and live dashboard from the drive statistics                                                                                                                  | §11.2     | R1-04, R1-07, R1-38 | `done` | [item plan](docs/superpowers/plans/items/R1-24-admin-console.md) | [#49](https://github.com/GhochangFu/prb-portal/pull/49) |
| R1-25 | Helpdesk search, read only                                                                                                                                                        | §11.2     | R1-24               | `todo` |                                                                  |                                                         |
| R1-26 | Duplicate-check queue screen                                                                                                                                                      | §7, §11.2 | R1-08, R1-24        | `todo` |                                                                  |                                                         |
| R1-27 | Reconciliation screen                                                                                                                                                             | §13       | R1-20, R1-24        | `todo` |                                                                  |                                                         |
| R1-28 | Audit log view and export                                                                                                                                                         | §14       | R1-03, R1-24        | `todo` |                                                                  |                                                         |
| R1-45 | Staff password reset with an OTP to the staff e-mail (design §16), follow-up of R1-07 Q3                                                                                          | §16       | R1-07               | `todo` |                                                                  |                                                         |
| R1-51 | Registration count on the admin dashboard: the number of central candidate accounts (owner answer Q1 A of 2026-12-10, review of #49); the payment counts come with R1-18 or R1-20 | §11.2     | R1-24               | `todo` |                                                                  |                                                         |
| R1-52 | Staff session warning in the admin console before the idle end ("Stay signed in"), follow-up of R1-24 Q5 (owner answer A of 2026-12-10, review of #49)                            | §16       | R1-24               | `todo` |                                                                  |                                                         |

- R1-26 note (owner answer Q4 B of 2026-12-10, review of #54): a PRB admin has `duplicate.unlink`
  (R1-50) but cannot read the duplicate queue (`duplicate.check` is only for `super_admin` and
  `prb_user`). R1-26 decides the read access of the PRB admin to the queue.

## M7 Configuration publish and editors

| ID    | Item                                                                                           | Design      | Depends      | State    | Plan                                                              | PR                                                      |
| ----- | ---------------------------------------------------------------------------------------------- | ----------- | ------------ | -------- | ----------------------------------------------------------------- | ------------------------------------------------------- |
| R1-29 | 2-person publish, version compare, corrigendum re-check with PRB admin approval                | §8.4        | R1-10, R1-24 | `review` | [item plan](docs/superpowers/plans/items/R1-29-config-publish.md) | [#53](https://github.com/GhochangFu/prb-portal/pull/53) |
| R1-30 | Visual editor of the configuration and the template editor                                     | §8.3, §12.2 | R1-29, R1-17 | `todo`   |                                                                   |                                                         |
| R1-31 | Agent helper: draft configuration from an advertisement, source line for each rule, no publish | §8.3        | R1-29        | `todo`   |                                                                   |                                                         |

## M8 Release readiness

| ID    | Item                                                                                                                                                                                                                      | Design            | Depends      | State                          | Plan | PR  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------ | ------------------------------ | ---- | --- |
| R1-32 | Infrastructure as code for the first cloud, environments, deploy stage of the pipeline with rollback, CDN and WAF with DDoS protection, private endpoints, more than one availability zone, separate Redis for the queues | §16.1, §17, §17.1 | R1-01        | `blocked` (open item 2: cloud) |      |     |
| R1-33 | Operations: backups, point-in-time recovery with a restore test, RPO and RTO (open item 12), monitoring, alerts, runbooks, SQL team access with personal logins, read replica, pgaudit                                    | §17, §17.1        | R1-32        | `blocked` (R1-32)              |      |     |
| R1-34 | Load test with k6 at 3 times the measured peak, including the OTP peak                                                                                                                                                    | §15, §11.4        | R1-32, R1-23 | `blocked` (R1-32)              |      |     |
| R1-35 | Security test against the legacy problems and design §16                                                                                                                                                                  | §16, §11.4        | R1-23        | `todo`                         |      |     |
| R1-36 | Audit acceptance test: each function and direct SQL show in the audit log                                                                                                                                                 | §14, §11.4        | R1-28        | `todo`                         |      |     |
| R1-37 | Reporting database on the read replica server: `postgres_fdw` views across the drive databases for the SQL team and the cross-drive dashboards                                                                            | §6.1, §17         | R1-02, R1-33 | `blocked` (R1-33)              |      |     |
