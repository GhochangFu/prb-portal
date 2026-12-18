# R1-22 Edit window after submit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A candidate with a submitted application can change the fields that the drive file permits, while the edit window of the drive is open, at most `maxEdits` times. Each save needs an OTP that goes by SMS to the mobile number of the account. The system checks all rules of the configuration version of the application again. A saved edit makes a new version of the application, an edit record, 1 audit event with the old and the new values, a new PDF and 1 SMS and 1 e-mail. The fee stays 0 (owner decision of 2026-12-15); a change that makes the fee higher is refused until R1-18.

**Architecture:** `@prb/drives` reads 2 new optional keys of `editWindow` (`fields`, `categoryChanges`) and gets 2 pure functions (`editWindowStateOf`, `editsLeftOf`). `@prb/application` gets 1 pure file `edit.ts` (`parseEditBody`, `planEdit`, `editedProfileValues`) and `feeAfterEdit` in `payment.ts`. Drive migration `0018` adds `application.edit_count`, the table `application_edit`, the column `edit_no` on `application_document` and `application_message`, the message kind `edit`, the todo kind `edit_notice`, and replaces 3 trigger functions. `@prb/notify` gets the OTP purpose `application_edit` and 4 notice templates. `@prb/documents` makes a PDF for each edit number and gets the job `edit-notice`. The API gets `ApplicationEditService` in the existing application module with 4 routes on the existing controller. `nextActionOf` gets an optional `edit` input. The portal gets `EditScreen` in layout A for `?section=edit`.

**Tech Stack:** TypeScript, NestJS (`apps/api`, group `candidate`), BullMQ (`apps/worker`), Kysely, PostgreSQL, Redis, Zod, Next.js and React 19 (`apps/portal`), Vitest (unit; integration with real PostgreSQL, Redis and an S3 store through `@prb/testing` and `@prb/test-world`), Playwright with `@axe-core/playwright` (project `profile`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.1, §6.2 (also the paragraph "Change of 2026-12-15 (owner decision): zero-fee drives"), §6.4, §8.4, §8.6, §12.3, §14, §16, §17.1, §18. `ROADMAP.md` row R1-22. Lead brief of 2026-12-17. Test cases: `docs/superpowers/plans/items/R1-22-edit-window.test-cases.md` (TC-R1-22-01 to TC-R1-22-89).

**Branch:** `item/R1-22-edit-window` (from `main`). No push to `main`. No rebase and no force-push.

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- A separate database for each drive. A module never reads the tables of another module.
- Rules are data, not code. The fields that can change, the category pairs, the window and the edit count come from the drive file. No code compares a drive code or names a field ID of a drive file. TC-R1-22-01 to -06.
- No dynamic SQL from user input. All queries use parameters (design §16). TC-R1-22-66.
- Each endpoint checks the login and the permission on the server (design §16). TC-R1-22-63, -64, -65, -67.
- Every data change writes to the audit log (design §14). TC-R1-22-53, -54, -55.
- Error responses show no technical detail (design §16). TC-R1-22-68, -86.
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic.
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

Owner and lead rules for this item:

- **Do not change:** `.github/workflows/ci.yml`; each file of `drives/`; an existing migration file; an existing key or value of `packages/ui/i18n/en.json` and `bn.json` (add new keys only, in both files; the Bengali values are drafts for the Bengali reader of the Board).
- **Migrations:** only `packages/db/migrations/drive/0018_application_edit.sql`. Drive `0017` and central `0027` to `0029` are reserved for other sessions. This plan needs no central migration (`0030` stays free).
- **Never log a candidate value**, a file key with a candidate value, a signed link or file content. No profile value in a log line, a span attribute or a span event. The audit tables and the table `application_edit` are the only places that get the old and the new values.
- **Zero fee now.** The edit keeps `fee` 0 and `payment_state` `not_required`. Only `feeAfterEdit` decides a new fee. `fee` and `payment_state` change in 1 `update` statement (`application_fee_payment_check` of drive `0012`). A `paid` row never gets `fee` 0.
- **Test data is invented.** The tests use synthetic zero-fee drives (`t_edit_2024` and its variants), as R1-69 does. No test uses real candidate data.
- **Other sessions run in parallel** (R1-78, R1-45 with R1-52, R1-65 with R1-43, R1-76). Change only the files of this plan. In `ROADMAP.md` change only the row R1-22.
- **Module rules of `TC-R1-14-54`** (`packages/repo-tests`): no drive code and no field ID of a drive file in `apps/api/src/application`, `apps/portal/components/apply` and `packages/application/src`; the entry `@prb/application/form` imports only `@prb/rules`, `@prb/drives` and `zod`; no `new Date()` and no `Date.now(` in these folders. The time comes from `this.runtime.now()`.
- **No inline style** (CSP). **e2e tests use web-first waits only**; no `page.waitForTimeout`. An axe test has a time limit of 90 s.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where this plan lists it ("Existing assertions that change").
- **Test names** start with the test case ID, for example `it('TC-R1-22-14 saved edit: version 2', ...)`. A test of a planner decision that has no test case starts with `R1-22 P<n>`.
- **Commits:** each commit message ends with the 2 lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01FvWvKAkKcPFQ4FyZF1dLUq`. A red commit has the form `test(red): <TC IDs> <words>`.
- **Read before you write.** Where a step says "the builder reads X first", read X on `main` and copy the exact signature. Do not invent a function of an earlier item. If the code does not agree with this plan, stop and report to the lead.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-22. No line is copied. Line 1 (a gateway response comes late or 2 times) stays with R1-18. Line 5 (OTP) stays with R1-05: this item adds a purpose and no OTP logic.

Points that the reviewers of this item must check:

1. No path changes a submitted application except `ApplicationEditService.save` (TC-R1-22-13, -21). The row is updated, never deleted and inserted (TC-R1-22-44).
2. The window, the field list, the category pairs and `maxEdits` come from the version of the application. The window check is at the save, not only at the OTP (TC-R1-22-10 to -12, -22, -73).
3. All rules run again on the full value set; a refused edit writes nothing and does not use the token (TC-R1-22-26, -36, -39, -72).
4. The candidate ID, the application ID and the mobile number come from the session and the databases, never from the body (TC-R1-22-28, -64).
5. The token is of the purpose `application_edit` and of the mobile of the account, and saves 1 edit only (TC-R1-22-32, -33).
6. 2 edits at the same time: 1 wins, the other gets `409`; the count never passes `maxEdits` (TC-R1-22-59, -60). A hold and an edit keep the lock order of R1-68 (TC-R1-22-61).
7. `fee` and `payment_state` change in 1 statement and only through `feeAfterEdit` (TC-R1-22-40 to -42).
8. 1 audit event with only the changed fields; the row, the edit record, the outbox row, the todo rows and the audit event are 1 transaction (TC-R1-22-52, -53).
9. The old PDF row and object stay; the download gives the PDF of the highest edit number (TC-R1-22-45 to -47).
10. No log line and no span holds a value, an OTP, a token, an object key or a signed link (TC-R1-22-56, -57, -85).
11. No file of `drives/` and no existing migration changes (TC-R1-22-88). Migration `0018` replaces 3 functions with `create or replace`; the old files stay as they are.

## Lead decisions

These are constraints of the lead brief of 2026-12-17. They are **not** owner approvals.

| No. | Decision                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | Drive migration `0018` only. Central `0030` only if it is truly necessary. No change of an existing migration, of `ci.yml` or of an existing i18n key.                                                                                       |
| L2  | Never log a candidate value, a file key with a candidate value, a signed link or file content. No profile value in a log line, a span attribute or a span event.                                                                             |
| L3  | Zero fee: `payment_state` `not_required`, `fee` 0. Keep the fee 0 path only; leave a clear hook for R1-18. Obey `application_fee_payment_check`.                                                                                             |
| L4  | Test data is invented. The tests use synthetic zero-fee drives.                                                                                                                                                                              |
| L5  | Extend the existing code (the application module, the store, the OTP service with the purpose `application_edit`, the `document_todo` trigger, the `application_message` kind, `nextActionOf`, the layout A components) before a new module. |

## Decisions of the planner

Each decision is a default. The owner answers the open questions later ("Open questions for the owner"). A decision with the mark **(Q)** has an open question.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Reason                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Drive file (Q).** `editWindow` gets 2 optional keys: `fields` (a list of 1 or more form field IDs, no duplicate) and `categoryChanges` (a list of `{ "from": <option>, "to": [<option>, ...] }`). `EditWindowFacts` gets `fields: readonly string[]` and `categoryChanges: readonly { from: string; to: readonly string[] }[]`. No `fields` key gives `fields` `[]`. No `editWindow` key gives `null` as now.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The window is there already (`opensAt`, `closesAt`, `maxEdits`). 1 object keeps all edit rules of a version together. Design §8.6: the config sets the fields.                                                                                                                                                                                 |
| P2  | **Default: no edit.** `editWindowStateOf` gives `none` when `editWindow` is null or `fields` is empty. The API then refuses with `409` `edit_not_available`. No default field list is in the code. The 2024 drive files (no `fields`) permit no edit until a new version lists the fields.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Brief: "Default for drives without them: no edit window (refuse)". A default list in the code is a rule in the code.                                                                                                                                                                                                                           |
| P3  | **Old files keep their hash.** The new keys are optional and the loader only adds checks. No file of `drives/` changes. The hash is the SHA-256 of the canonical text, so it does not change (TC-R1-22-01, -88).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Brief.                                                                                                                                                                                                                                                                                                                                         |
| P4  | **The loader refuses in `fields` (Q for identity):** an unknown ID; an upload slot; an identity field (the fields that the profile gives for the date of birth and the gender); a duplicate; an empty list; a listed field that shows (`showIf`) a field that is not in the list. The check runs in `loader.ts` after the rules are parsed, because `checkFacts` runs before.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A wrong list must fail at the validation, not at the edit. Identity fields feed the duplicate check (R1-08); an edit must not hide a duplicate. An upload cannot change in an edit (legacy, and the R1-16 lock).                                                                                                                               |
| P5  | `categoryChanges` needs the category field in `fields`. With the category field in `fields` and no `categoryChanges`, each option of the field is permitted (the rules still run). A pair not in the list gives `422` `category_change_not_allowed`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Legacy `MST_CategoryAllowedEdit` is a pair list. A drive that needs no limit writes no list.                                                                                                                                                                                                                                                   |
| P6  | `'edit'` is a reserved section ID (`RESERVED_SECTION_IDS`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The page is `/drives/<code>/apply?section=edit`. No drive file on `main` has a section `edit`.                                                                                                                                                                                                                                                 |
| P7  | **Version.** `application.edit_count` (0 to 10, default 0). The version of an application is `edit_count + 1`. A new table `application_edit` keeps 1 row for each saved edit: `application_id`, `edit_no`, `from_version`, `to_version`, `config_version`, `old_values`, `new_values`, `edited_by`, `edited_at`. `prb_app` has `select` and `insert` only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Design §6.1 puts "the edits" in the drive database. The row keeps its `id`, number and `submitted_at` (legacy defect: delete and insert). The values of each old version can be read from the edit records.                                                                                                                                    |
| P8  | **The write is 1 `update`** with `where id = <id> and edit_count = <expected>`: the form columns of `applicationColumnsOf`, `fee`, `payment_state`, `edit_count = edit_count + 1`. `name`, `application_no`, `candidate_id`, `state`, `submitted_at`, `config_version`, `rules_version`, `profile_snapshot`, `place`, `declaration`, `checklist`, `declarations`, `education_level`, `district` do not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `application_fee_payment_check` sees the 2 fee columns together. The `where` is a second guard behind the row lock.                                                                                                                                                                                                                            |
| P9  | **Rules.** The edit uses the drive at `application.config_version` (`versionDrive`). The service takes the stored values (`formValuesOf`), applies the changes, and runs `effectiveValues` on the full set. A result that is not `eligible` gives `409` `not_eligible` with `lists.rules` = the failed and the unknown rule IDs (as the submit).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Design §8.6: "An edit uses the configuration version of the application. The system checks all rules again after each edit."                                                                                                                                                                                                                   |
| P10 | **Profile values in an edit.** The values that come from the profile are read from `profile_snapshot` (never from the current profile), except the fields of `editWindow.fields`: for these the value of the application row applies. The pure function `editedProfileValues` makes this set. The submitted view and the PDF job use it also, so an edited category shows. `profile_snapshot` does not change. **(Q)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Design §6.2: the snapshot is the master after the submit; the edit changes only the copy. Without the function, the view and the PDF show the category of the snapshot after a category edit.                                                                                                                                                  |
| P11 | **Version rule (Q).** The window dates, `maxEdits`, `fields` and `categoryChanges` are those of the version of the application. An approved version that is not published, a withdrawn version and a later published version do not change an edit. R1-54 moves an application to a new version; then the new version applies. `versionDrive` copies only the 4 application window values of the current version; it does not touch `editWindow`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Design §8.6. 1 rule for all edit values. A corrigendum that extends the window reaches an application only through R1-54 (the PRB admin approval).                                                                                                                                                                                             |
| P12 | **Held and cancelled (Q).** State `held`: `409` `application_held`. State `cancelled`: `409` `application_cancelled`. `EV` gives `200` with `held: true` for a held application. The state is read from the locked row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A held application waits for a decision of the PRB admin (design §7). An edit would change the object of the decision.                                                                                                                                                                                                                         |
| P13 | **Concurrency.** The save runs in 1 `read committed` transaction: `lockHoldRuleOfAccount` (lock order of R1-68), then `select ... for update` of the application row, then each check on the locked row. The body has `version`; a version that is not `edit_count + 1` gives `409` `application_changed`. The count check is before the version check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 1 wins; the second waits for the lock, then reads the new count. No retry loop and no deadlock: each path takes the locks in the R1-68 order.                                                                                                                                                                                                  |
| P14 | **Check order of the save:** `Origin` 403; session 401; body shape 400; drive 404; no application and no draft 404 `application_not_found`; only a draft 409 `application_not_submitted`; unknown key of `changes` 400; `held` / `cancelled` 409; `none` 409 `edit_not_available`; window 409; count 409 `edit_limit_reached`; version 409 `application_changed`; field list 422 `field_not_editable`; values 422 `draft_invalid`; category pair 422; no change 422; token 422 `verification_invalid` (checked, not consumed); rules 409 `not_eligible`; fee 409 `fee_change_not_supported`; then the write. The token is consumed as the last step of the transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | The order of the test-case file. A refused edit keeps the token (TC-R1-22-26). An error of the write or of the audit insert does not use the token (TC-R1-22-52).                                                                                                                                                                              |
| P15 | **Error codes.** Existing codes are used where they exist: `draft_invalid` (422, `fields` of `HttpFieldError`) in place of `field_invalid`; `too_many_requests` (429, `retryAfterSeconds`) in place of `otp_limited`; `otp_invalid`, `verification_invalid`, `not_eligible`, `bad_request`, `drive_not_found`, `application_submitted` as they are. New codes in `HttpErrorCode`: `application_not_found`, `application_not_submitted`, `edit_not_available`, `edit_window_not_open`, `edit_window_closed`, `application_held`, `application_cancelled`, `edit_limit_reached` (number key `maxEdits`), `application_changed`, `field_not_editable` (list key `fields`), `category_change_not_allowed`, `no_change`, `fee_change_not_supported`. The builder first greps `error.filter.ts`: a code that exists already is not added again.                                                                                                                                                                                                                                                                                                                                                                                                                                    | 1 code for 1 meaning in the API. The portal has texts for the existing codes.                                                                                                                                                                                                                                                                  |
| P16 | **OTP (changed: owner answer Q5 (b) of 2026-12-18).** Purpose `application_edit`, 2 channels: 1 code by SMS to the mobile and 1 code by e-mail to the e-mail address of the account in the central database at the time of the request (as the 2 OTPs of the R1-06 contact change). `EO` takes the body `{}` only; it requests the SMS OTP, then the e-mail OTP. A limited channel gives `429` `too_many_requests`; when the SMS went out and the e-mail is limited, `retryAfterSeconds` is the longer of the wait of the e-mail and the resend time of the SMS, so the next `EO` can send both. `EOV` takes `{ "channel": "sms" \| "email", "code": <6 digits> }` and gives the verification token of that channel; another format gives `400`. `E` takes `smsToken` and `emailToken` (no `verificationToken`): both are checked after the plan refusals (P14, not consumed), and both are consumed as the last step of the transaction (both always, as the contact change). An account with an empty e-mail address gives `409` `email_required` on `EO`, `EOV` and `E`, before any OTP call. A wrong edit OTP does not count for the log-in lock of R1-46. The OTP e-mail text is English only, as each OTP template of R1-05 (1 template for each purpose and channel). | Owner answer Q5 (b). 2 tokens, both necessary: the legacy fault "one correct OTP of two is enough" cannot come back. 1 token for each channel (not 1 token after 2 codes): a wrong code of 1 channel does not use up the right code of the other channel. The session identifies the candidate, so the answer `429` tells an attacker nothing. |
| P17 | **Fee (Q).** `feeAfterEdit(current, newFee)`: same fee: no change. Not paid and a lower fee: the new fee and `paymentStateOf(newFee)`. `paid` and a lower fee: no change (no refund; never `fee` 0 with `paid`). A higher fee: `fee_change_not_supported` (the R1-18 hook). When the row becomes complete by the edit (fee to 0), the service calls `holdCheckOfAccount` as the submit does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Design §8.6 fee rules; R1-18 is blocked. The function is the 1 place that R1-18 changes.                                                                                                                                                                                                                                                       |
| P18 | **PDF.** The PDF job makes 1 PDF for each edit number. `application_document.edit_no` holds the edit count that the job read. `sourceDigestOf` gets `editNo` in its input when it is more than 0, so the digest of an application with no edit does not change and an edit back to old values (A, B, A) still gives a new PDF. Job ID: `pdf-<driveCode>-<applicationId>` for edit 0, `pdf-<driveCode>-<applicationId>-e<n>` for edit n. `readCurrentDocument` orders by `edit_no desc, id desc`. The old row and object stay; `prb_app` has no `delete`. No staff read route in this item (R1-25 is `todo`). No change of the PDF template.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | A completed or failed job of version 1 must not block version 2 (TC-R1-22-45). R1-76 changes the template library in parallel; a new text line needs a new template version.                                                                                                                                                                   |
| P19 | **Messages (Q for the DLT ID).** A new job `edit-notice` copies the confirmation job: message kind `edit`, 1 SMS row and 1 e-mail row for each edit number (`skipped` when the account has no e-mail), templates `application_edited_sms_en` / `_bn` and `application_edited_email_en` / `_bn`, the variable `applicationNo` only. The notice is for the latest edit only. The trigger adds no `confirmation` todo for an edit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Design §18; TC-R1-22-48, -51. The text holds no changed value.                                                                                                                                                                                                                                                                                 |
| P20 | **Outbox.** `summary_version_set()` also compares `edit_count`, so an edit makes 1 outbox row with a higher version. The payload keeps its 9 keys.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Design §6.4 rule 2: the outbox row is in the transaction of the change. `candidate_summary` gets the new time of the last change (TC-R1-22-50).                                                                                                                                                                                                |
| P21 | **"My applications" (Q).** `nextActionOf` gets the optional input `edit?: { open: boolean; editsLeft: number }` and the `download` action gets the optional key `edit` (the path `/drives/<code>/apply?section=edit`). The API item gives `open` from `editWindowStateOf` of the current published facts and `editsLeft` = `maxEdits` of these facts. The summary has no edit count, so the link stays after the last edit; the edit page then says `You have used all your edits.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Design §6.4: "My applications" reads only the summary and the published config. The count in the summary needs central `0030`, a new outbox payload key and a worker-first deploy: too much for this item.                                                                                                                                     |
| P22 | **Screen.** `/drives/<code>/apply?section=edit` of a submitted application shows `EditScreen` in `ApplyFrame` (layout A). Each field of `fields` that is visible is an input (`FieldControl`); each other value is text. `Send OTP` calls `EO`; then 2 OTP fields show (`OTP from the SMS`, `OTP from the e-mail`; `OtpInput` with a `legend`). `Save changes` needs a full code in each field without a token; it calls `EOV` for each such channel (SMS first), then `E` with the 2 tokens. A wrong code shows under its field, empties it and gives it the focus; the token of the other channel stays. The tokens live in React state only. 1 text for a wrong and an expired code of each channel (the API gives 1 code). The `Enter` key in a field before `Send OTP` asks for the OTP (review fix 5; the in-flight guard of `Send OTP` stops a second request).                                                                                                                                                                                                                                                                                                                                                                                                       | Brief: layout A with the R1-58/R1-59 components. A token in storage or in a URL can leak.                                                                                                                                                                                                                                                      |
| P23 | **e2e fixture.** `t_edit_2024` in e2e has its dates moved to 2020 (4 years back), as R1-69 P10 does with 2021. The API fixtures keep the 2024 dates.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The e2e world keeps a recorded drive; a drive in the window of `T1` adds a card to each drive list test. 2021 and 2022 are in use.                                                                                                                                                                                                             |
| P24 | **API fixture.** `testDrive` gets an optional 4th parameter for the source version (default: as now). `t_edit_2024` is built from `wbp_cons_2024` `v2.json` with each fee row at 0 and the `editWindow` of the test-case file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The fixture needs the fields `govt_employed` and `govt_organisation` of v2. `testDrive` and `seedVersion` build from v1 now.                                                                                                                                                                                                                   |
| P25 | The edit does not check the uploads again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | An upload cannot change in an edit. **(Q)**: a category that needs a certificate.                                                                                                                                                                                                                                                              |

## Changes to the test-case file (the lead agent makes them before the build)

| TC                                                       | Old                                                                                                                                                                                                                    | New                                                                                                                                                                                                                                                                                                                                                                              | Reason                                                                                                                                                                                                                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-22-71                                              | When: "`E` with `{ "category": "G" }` is not a change, so `E` with `B1` at `E_MID`; and `E` with `{ "class_x_year": 2012 }` on a new `A1`". Given: "v3 published with the upper age of `G` at 27". Then: "Both `200`." | Given: `E1` with the application `A1n` (as `A1`, service group `N`, so the category age band applies) on v1; then v2 approved by 2 persons, not published; v2 withdrawn; v3 published with the upper age of each band at 25. When: `E` with `{ "class_x_year": 2012 }` at `E_MID` (1 request). Then: `200`; `config_version` stays 1 and `rules_version` stays `t_edit_2024.v1`. | The old When cell holds a thought, not an action. For `A1` (service group `H`) the band of the Home Guard applies (18 to 40) for each category, so a `G` limit does not show which version ran. `E1` is 27 years on `2024-01-01`; 25 is clear of the boundary. |
| TC-R1-22-72                                              | "`409` `not_eligible` with the ID of the `G` age rule of v3"; "moved ... by the test helper of the R1-54 re-check"                                                                                                     | `A1n` moved to `config_version` 3 by a direct SQL update of the test (as the database owner). `409` `not_eligible` with `rules` `["age"]`.                                                                                                                                                                                                                                       | R1-54 is `todo`; no helper exists. The engine gives the rule ID `age`; `g_mf` is a band ID.                                                                                                                                                                    |
| TC-R1-22-36                                              | `"rules":[<ID of the G age rule, g_mf in the v2 file>]`                                                                                                                                                                | `A2` has the service group `N`. `"rules":["age"]`.                                                                                                                                                                                                                                                                                                                               | As above.                                                                                                                                                                                                                                                      |
| TC-R1-22-17                                              | `service_years` 0: `200`. Wrong values: `422` `field_invalid`                                                                                                                                                          | `service_years` 0 on `A1`: `409` `not_eligible` (expected rule `min_service`; the builder confirms the ID with the engine). 3 (no change) is not sent; 4 and 40: `200`. Wrong values: `422` `draft_invalid` with 1 entry of the field in `fields`.                                                                                                                               | `A1` is a Home Guard with 3 years; the band needs 3 years. P15.                                                                                                                                                                                                |
| TC-R1-22-19, -20                                         | `field_invalid`; (c) "stored `কলকাতা পুলিশ` (trimmed, NFC)"; (f) `422` `no_change`                                                                                                                                      | `draft_invalid`. (c), (e), (f): the value is stored as the R1-14 section save stores it. On `main` this is NFC and no trim: (c) is stored with its spaces; (f) is a change (`200`). The test first saves the same text through the R1-14 section save of a draft and compares.                                                                                                   | P15. `mergeWithResult` normalizes to NFC only. An edit must not store a value in another form than the first save. **(Q)** trim.                                                                                                                               |
| TC-R1-22-03                                              | (a) `name`, (c) `father_name`: "identity field"                                                                                                                                                                        | (a), (c): refused as an unknown field (they are not form fields; they are in the profile snapshot). (b) `birth_date`, (d) `gender`: identity field.                                                                                                                                                                                                                              | The 2024 forms have no field `name` or `father_name`.                                                                                                                                                                                                          |
| TC-R1-22-29                                              | (b), (c) `422` or `400`                                                                                                                                                                                                | (b), (c) `400` `bad_request`.                                                                                                                                                                                                                                                                                                                                                    | P16.                                                                                                                                                                                                                                                           |
| TC-R1-22-34                                              | `429` `otp_limited`                                                                                                                                                                                                    | `429` `too_many_requests` with `retryAfterSeconds`.                                                                                                                                                                                                                                                                                                                              | P15.                                                                                                                                                                                                                                                           |
| TC-R1-22-41                                              | "`G` 150 rupees online"                                                                                                                                                                                                | The fee of the row `fee_full` of `wbp_cons_2024` v2 (170.00 on `main`). The test reads the amount from the row of the fixture; it writes no number.                                                                                                                                                                                                                              | The file has 170, not 150.                                                                                                                                                                                                                                     |
| TC-R1-22-45                                              | "and the text `Edited on 10 April 2024` (proposal)"                                                                                                                                                                    | Removed. The PDF shows `5` for the service years.                                                                                                                                                                                                                                                                                                                                | P18. **(Q)**                                                                                                                                                                                                                                                   |
| TC-R1-22-46                                              | "The staff read route is a decision of the plan"                                                                                                                                                                       | No staff route in this item. The test reads the first row and its object with the store of the test world.                                                                                                                                                                                                                                                                       | P18.                                                                                                                                                                                                                                                           |
| TC-R1-22-58                                              | "`409` `application_changed` (or `422` `verification_invalid` ...)"                                                                                                                                                    | `409` `application_changed`.                                                                                                                                                                                                                                                                                                                                                     | P14.                                                                                                                                                                                                                                                           |
| TC-R1-22-60                                              | "`edit_limit_reached` or `application_changed`"                                                                                                                                                                        | `409` `edit_limit_reached`.                                                                                                                                                                                                                                                                                                                                                      | P14.                                                                                                                                                                                                                                                           |
| TC-R1-22-65                                              | "`EV` `409` ... (or `200` with `window` `none`)"                                                                                                                                                                       | `EV` `409` `application_not_submitted`.                                                                                                                                                                                                                                                                                                                                          | P14.                                                                                                                                                                                                                                                           |
| TC-R1-22-74                                              | "no `Edit the application` link on `MA`" after the save                                                                                                                                                                | After the save, `MA` still shows `Edit the application`; `WE` shows `You have used all your edits.` and no input.                                                                                                                                                                                                                                                                | P21.                                                                                                                                                                                                                                                           |
| TC-R1-22-77                                              | "(d) ... no `Edit the application` on `MA`"                                                                                                                                                                            | (d): `WE` as written; `MA` shows the link while the window is open. (a), (b), (c): no link.                                                                                                                                                                                                                                                                                      | P21.                                                                                                                                                                                                                                                           |
| TC-R1-22-80                                              | -                                                                                                                                                                                                                      | No change of the case. Note: the API gives `editsLeft` = `maxEdits`.                                                                                                                                                                                                                                                                                                             | P21.                                                                                                                                                                                                                                                           |
| TC-R1-22-76                                              | (a) `The code is not correct. Check the SMS and try again.` (b) `The code has expired. Send a new OTP.` (c) `You cannot change the category to General: the age limit for this category is not met.`                   | (a) and (b): `The code is not correct or has expired. Check the SMS or send a new OTP.`; `Send OTP` is active in both. (c): `You cannot save this change. With it, you do not meet the rules of this recruitment.`                                                                                                                                                               | The API gives `otp_invalid` for both (R1-05). A text for each rule ID would put rule IDs in the portal code (rules are data).                                                                                                                                  |
| TC-R1-22-74 to -79, -81 to -85                           | `TE24000001`, `E_MID`, `14 April 2024`, `8 April 2024`, `১৪ এপ্রিল ২০২৪`                                                                                                                                                | In e2e: the number of the 2020 fixture (expected `TE20000001`), the clock `2020-04-10T06:30:00.000Z`, `14 April 2020`, `8 April 2020`, `১৪ এপ্রিল ২০২০`. `E2` of e2e is born `1988-06-15`. Only the year digits change.                                                                                                                                                           | P23.                                                                                                                                                                                                                                                           |
| TC-R1-22-62                                              | -                                                                                                                                                                                                                      | Moved out of this item: see "Design conflicts".                                                                                                                                                                                                                                                                                                                                  | No task can own it.                                                                                                                                                                                                                                            |
| B1, TC-R1-22-27 to -35, -74, -76, -78, -82, -83, -85, Q5 | 1 SMS OTP; `EOV` `{ code }`; `E` with `verificationToken`                                                                                                                                                              | Owner answer Q5 (b) of 2026-12-18 (P16 changed): 1 SMS OTP and 1 e-mail OTP; `EOV` `{ channel, code }`; `E` with `smsToken` and `emailToken`; 2 OTP fields on the page. Each old -> new text is in the section "Changes of 2026-12-18" of the test-case file.                                                                                                                    |

## Existing assertions that change

| File                                                                                                                                                                                                 | Change                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Each list of drive migration names: `packages/db/test/*.test.ts` (grep `0016_application_hold`), `packages/test-world/src/support.test.ts`, `packages/repo-tests/src/hold-docs.test.ts`, `README.md` | Add `0018_application_edit` after the last name. Do not add `0017` (R1-76 adds it; the 2 lists meet at the merge). If the runner or a test refuses the gap between `0016` and `0018`, stop and report to the lead. |
| `packages/drives` tests that compare a full `editWindow` facts object                                                                                                                                | The object gets `fields: []` and `categoryChanges: []`.                                                                                                                                                            |
| `packages/drives` test of the reserved section IDs (if one pins the list)                                                                                                                            | The list gets `'edit'`.                                                                                                                                                                                            |
| `packages/notify` tests that pin `PURPOSES` or the count of the templates                                                                                                                            | `'application_edit'` after `'contact_change'`; the new templates.                                                                                                                                                  |
| `packages/documents` tests of `readPdfTodo`, `insertMessages`, `insertDocument`, `documentJobOptions`, `parseDocumentJobData`                                                                        | `readPdfTodo` gives `{ id, editNo }[]`; `insertMessages` gets `kind` and `editNo`; `insertDocument` gets `editNo`. Each old expected value stays (edit 0).                                                         |
| `packages/summary` tests of the answer schema; `apps/api` tests and fixtures of `DriveInfo`                                                                                                          | The `download` action can have `edit`; `DriveInfo` gets `editWindow`. No old expected value changes.                                                                                                               |
| `packages/db/src/schema.ts` type tests (if any)                                                                                                                                                      | The new columns and the new table.                                                                                                                                                                                 |
| Each test object of the types that `pnpm typecheck` names                                                                                                                                            | The new keys.                                                                                                                                                                                                      |
| P16 changed (owner answer Q5 (b)): `packages/notify/test/templates.unit.test.ts`                                                                                                                     | OTP texts 7 -> 8, e-mail templates 9 -> 10 (SMS stays 10), OTP length (TC-R1-06-123) 7 -> 8; `EMAIL_SUBJECTS` gets `otp_application_edit_email`.                                                                   |
| P16 changed: `packages/repo-tests/src/edit-source.test.ts` (TC-R1-22-35 static)                                                                                                                      | `const CHANNEL = 'sms';` -> `const CHANNELS = ['sms', 'email'] as const;`.                                                                                                                                         |
| P16 changed: `packages/application/test/edit.unit.test.ts` (`R1-22 P14`)                                                                                                                             | The good body has `smsToken` and `emailToken`; refused: 1 token of 2, the old key `verificationToken`, an empty or too long token.                                                                                 |
| P16 changed: `apps/api/test/edit-world.ts`, `edit-otp`, `edit-save`, `edit-logs` tests                                                                                                               | `eov` sends `{ channel, code }`; `editToken` gives `{ smsToken, emailToken }`; the job counts count SMS and e-mail jobs.                                                                                           |
| P16, P22 changed: `apps/portal/test/edit-form.test.ts`, `edit-api.test.ts`; e2e `edit-flow`, `edit-states`, `edit-axe`, `e2e/profile/drives/edit-world.ts`                                           | 12 OTP boxes (2 fields); 2 `EOV` calls before `E`; the save body has 2 tokens; e2e reads the SMS code and the e-mail code.                                                                                         |

The PR body names each changed existing test with its old and new assertion.

## File structure

```
packages/drives/
  src/types.ts                 EditWindowFacts.fields, .categoryChanges; EditWindowState
  src/facts.ts                 EDIT_WINDOW_KEYS + 'fields', 'categoryChanges'; shape checks
  src/loader.ts                checkEditFields (after the rules parse); RESERVED_SECTION_IDS + 'edit'
  src/edit-window.ts           NEW  editWindowStateOf, editsLeftOf
  src/index.ts                 + exports
  test/edit-window.unit.test.ts   NEW  TC-01 to -06
packages/application/
  src/edit.ts                  NEW  parseEditBody, planEdit, editedProfileValues
  src/payment.ts               + feeAfterEdit
  src/index.ts, src/form.ts    + exports (feeAfterEdit in ./form)
  test/edit.unit.test.ts       NEW  P tests of planEdit
  test/payment.unit.test.ts    + TC-40
  test/support/drives.ts       + editDrive
packages/db/
  migrations/drive/0018_application_edit.sql   NEW
  src/schema.ts                the new columns and the table
  test/application-edit-migration.test.ts      NEW  P tests, TC-41 (direct update), TC-46 (rights)
packages/notify/
  src/recipient.ts             PURPOSES + 'application_edit'
  src/templates.ts             OTP template of the purpose; 4 notice templates
  test/application-edit.unit.test.ts   NEW
packages/documents/
  src/jobs/queue.ts            editNo; job 'edit-notice'
  src/jobs/rows.ts             edit_no in the reads and the inserts; readEditNoticeTodo
  src/jobs/pdf-job.ts          editNo in the digest and the row; editedProfileValues
  src/jobs/edit-notice-job.ts  NEW  runEditNotice
  src/jobs/sweep-job.ts        the third list
  src/jobs/index.ts            + exports
  test/edit-jobs.test.ts       NEW  TC-45, -46, -47, -48, -49, -55
apps/worker/
  src/documents.ts (+ queues)  the job 'edit-notice'
  test/documents-edit.test.ts  NEW  TC-45 (b), -49 (job by hand), -56 (worker)
packages/http/
  src/error.filter.ts          the new codes; lists.fields; maxEdits
apps/api/
  src/application/application.store.ts          readApplicationForEdit, updateEditedApplication, insertApplicationEdit; editCount, state
  src/application/application-edit.service.ts   NEW
  src/application/application-edit.dto.ts       NEW  the Zod shapes of EO and EOV
  src/application/application-draft.controller.ts   the 4 routes and the 404 handlers
  src/application/application-draft.service.ts  the submitted view uses editedProfileValues
  src/application/application.module.ts         the provider
  src/applications/application-item.ts          DriveInfo.editWindow; the edit input
  test/draft-world.ts          testDrive: the source version
  test/edit-world.ts           NEW
  test/edit-view.test.ts       NEW  TC-07 to -13, -63, -64, -65, -67, -69, -70
  test/edit-otp.test.ts        NEW  TC-27 to -35
  test/edit-save.test.ts       NEW  TC-14 to -21, -23 to -26, -36 to -39, -41, -43, -44, -45 (a), -46, -50 to -54, -58, -66, -68
  test/edit-versions.test.ts   NEW  TC-22, -71, -72, -73
  test/edit-concurrency.test.ts   NEW  TC-59, -60, -61
  test/edit-logs.test.ts       NEW  TC-56, -57
packages/summary/
  src/next-action.ts           the edit input and the edit key
  src/applications-response.ts the schema
  test/next-action (existing file)   + TC-80
packages/repo-tests/
  src/edit-source.test.ts      NEW  TC-35 (static), -42, -88
packages/ui/
  i18n/en.json, i18n/bn.json   + the new keys
  test/i18n-r1-22.test.ts      NEW  TC-87
apps/portal/
  lib/candidate-api.server.ts  loadApplicationEdit
  lib/candidate-api.client.ts  requestEditOtp, verifyEditOtp, saveEdit
  lib/drive-paths.ts           EDIT_STEP
  lib/edit-messages.ts         NEW  the text key of an answer
  components/apply/ApplyScreen.tsx              the branch of section=edit
  components/apply/edit/EditScreen.tsx          NEW
  components/apply/edit/EditForm.tsx            NEW (client)
  components/apply/edit/useEdit.ts              NEW
  components/applications/ApplicationItemCard.tsx   the link "Edit the application"
  test/edit-messages.test.ts   NEW  TC-86
  test/edit-form.test.tsx      NEW  P tests
  e2e/profile/drives/edit-world.ts        NEW
  e2e/profile/drives/edit-flow.spec.ts    NEW  TC-74, -75, -78, -79, -81, -83
  e2e/profile/drives/edit-states.spec.ts  NEW  TC-76, -77, -84, -85
  e2e/profile/drives/edit-axe.spec.ts     NEW  TC-82
ROADMAP.md                     the row R1-22 only
README.md                      the list of drive migrations
docs/ (the file that describes editWindow; grep `editWindow` in docs/)   the 2 new keys; the deploy note
```

## Commands

Each command runs from the repository root. The filter is a path, so the package name does not matter.

- Unit and integration tests of 1 file: `pnpm --filter ./<path> exec vitest run <test file>`.
- e2e: `pnpm --filter ./apps/portal exec playwright test --project=profile <spec file>`.
- All: `pnpm typecheck && pnpm lint && pnpm test`, then the e2e command of `docs/process/delivery.md`.
- If a command of this plan does not agree with the "Commands" section of `docs/superpowers/plans/items/R1-69-zero-fee-drives.md`, use the command of that section.

---

## Task 1: `@prb/drives`: the edit keys and the 2 pure functions

**Files:** `packages/drives/src/types.ts`, `facts.ts`, `loader.ts`, `edit-window.ts` (new), `index.ts`; `packages/drives/test/edit-window.unit.test.ts` (new).

**Interfaces:**

```ts
// types.ts
export interface CategoryChange { from: string; to: readonly string[] }
export interface EditWindowFacts {
  opensAt: string; closesAt: string; opensAtInstant: ...; closesAtInstant: ...; maxEdits: number; // as now
  fields: readonly string[];
  categoryChanges: readonly CategoryChange[];
}
export type EditWindowState = 'none' | 'not_open' | 'open' | 'closed';

// edit-window.ts
export function editWindowStateOf(facts: Pick<DriveFacts, 'editWindow'>, now: Date): EditWindowState;
export function editsLeftOf(maxEdits: number, used: number): number;
```

The builder reads `facts.ts` (`checkEditWindow`, `EDIT_WINDOW_KEYS`, the type of the instants), `loader.ts` (`checkDocumentRanges` as the model of a check after the rules parse), `errors.ts` (the existing error codes) and the function `windowOf` first. `editWindowStateOf` uses the rule of `windowOf`: open while `opensAtInstant` <= now < `closesAtInstant` + 1 s.

Error codes of the new checks (use an existing code of `errors.ts` when it has the same meaning): `invalid_value` (wrong type), `empty_list`, `unknown_field`, `duplicate`, `upload_slot`, `identity_field`, `shows_unlisted_field` (parameter `field`), `unknown_option`, `same_category`, `needs_category`.

- [ ] **Step 1: test (red).** Write `packages/drives/test/edit-window.unit.test.ts`:
  - `TC-R1-22-01`: load (a) `minimal.json`, (b) a copy with `editWindow` and no `fields`, (c) `fields` `["category", "service_years"]`, (d) (c) plus `CC`. Assert: all load; `facts.editWindow` is (a) `null`; (b) `fields` `[]` and `categoryChanges` `[]`; (c) `fields` `['category', 'service_years']` in this order; (d) `categoryChanges` equal to `CC`. Assert that the hash of (a) and of each file of `drives/` is equal to the hash that `packages/repo-tests/src/drives-unchanged.test.ts` pins.
  - `TC-R1-22-02` (a) to (h): each file gives exactly 1 error. Assert the path and the code: (a) `editWindow.fields` `empty_list`; (b) `editWindow.fields[0]` `unknown_field`; (c) `editWindow.fields[1]` `duplicate`; (d) `["photo"]`, `["signature"]`, `["document.caste"]`: `editWindow.fields[0]` `upload_slot`; (e) `editWindow.fields` `invalid_value`; (f) `editWindow.categoryChanges[0].to[0]` `unknown_option`; (g) `editWindow.categoryChanges[0].to[0]` `same_category`; (h) `editWindow.categoryChanges` `needs_category`.
  - `TC-R1-22-03`: `["name"]` and `["father_name"]`: `editWindow.fields[0]` `unknown_field`. `["birth_date"]` and `["gender"]`: `editWindow.fields[0]` `identity_field`.
  - `TC-R1-22-04`: `["govt_employed"]` on a v2 copy: 1 error at `editWindow.fields`, code `shows_unlisted_field`, parameter `field` `govt_organisation`. `["govt_employed", "govt_organisation"]` loads.
  - `TC-R1-22-05`: `editWindowStateOf` with the facts of `D_E` at `E_BEFORE`, `E_OPEN`, `E_MID`, `E_LAST`, `E_AFTER`, `2024-04-07T18:30:00.000Z` gives `not_open`, `open`, `open`, `open`, `closed`, `open`. `D_N` and `D_F`: `none` each time. The source of `edit-window.ts` has no `Date.now` and no `new Date(`.
  - `TC-R1-22-06`: `editsLeftOf` with `(1,0)`, `(1,1)`, `(2,1)`, `(10,9)`, `(10,10)`, `(1,2)` gives `1`, `0`, `1`, `1`, `0`, `0`.
  - `R1-22 P6`: a file with a form section `edit` is refused with `reserved_id`.
- [ ] **Step 2: run.** `pnpm --filter ./packages/drives exec vitest run test/edit-window.unit.test.ts`. Expected: fails (no export `editWindowStateOf`; `unknown_key` for `fields`). The hash part of TC-01 passes already (a guard).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-01..06 edit keys of the drive file`.
- [ ] **Step 4: code.** Add the 2 keys to `EDIT_WINDOW_KEYS`. In `checkEditWindow` check only the shapes (a list of texts; a list of `{ from, to }` with exactly these keys). Add `checkEditFields(rules: RuleConfig | null, uploads: UploadFacts | null, editWindow: EditWindowFacts | null, errors: ErrorList): void` in `loader.ts` and call it after `checkDocumentRanges`. The identity fields and the category field are the form fields that the profile gives for the date of birth, the gender and the category: the builder reads `packages/application/src/profile-values.ts` and `record.ts` and reads the same keys of `RuleConfig`; no field ID is written in the code. Add `'edit'` to `RESERVED_SECTION_IDS`. Write `edit-window.ts`. Export from `index.ts`.
  - Builder check: if a field of `wbp_cons_2024` v2 has a `showIf` on the category field, the fixture `D_E` must list it also. Record it in the PR.
- [ ] **Step 5: run.** The command of step 2, then `pnpm --filter ./packages/drives exec vitest run` and `pnpm --filter ./packages/repo-tests exec vitest run src/drives-unchanged.test.ts`. Expected: pass.
- [ ] **Step 6: commit.** `feat(drives): edit fields and category pairs of the edit window (R1-22)`.

## Task 2: `@prb/application`: the pure edit plan and the fee decision

**Files:** `packages/application/src/edit.ts` (new), `payment.ts`, `index.ts`, `form.ts`; `test/edit.unit.test.ts` (new), `test/payment.unit.test.ts`, `test/support/drives.ts`.

**Interfaces:**

```ts
// payment.ts (entry ./form)
export type FeeAfterEdit =
  | { kind: 'same' }
  | { kind: 'change'; fee: string; paymentState: PaymentState }
  | { kind: 'refused'; code: 'fee_change_not_supported' };
/** fee: rupees text as ApplicationColumns.fee ('0.00'), or null (no fee row). */
export function feeAfterEdit(
  current: { fee: string | null; paymentState: PaymentState },
  newFee: string | null,
): FeeAfterEdit;

// edit.ts (main entry)
export interface EditBody {
  version: number;
  changes: Record<string, unknown>;
  verificationToken: string;
}
export function parseEditBody(body: unknown): EditBody | null;

export function editedProfileValues(
  base: ProfileFormValues, // profileFormValues(snapshot facts, rules)
  stored: DraftValues, // formValuesOf(rules, row.columns)
  editable: readonly string[], // editWindow.fields of the version, [] when null
): ProfileFormValues;

export type EditPlan =
  | { ok: false; code: 'bad_request' }
  | { ok: false; code: 'field_not_editable'; fields: string[] }
  | { ok: false; code: 'draft_invalid'; issues: FieldIssue[] }
  | { ok: false; code: 'category_change_not_allowed' }
  | { ok: false; code: 'no_change' }
  | { ok: false; code: 'not_eligible'; rules: string[] }
  | {
      ok: true;
      oldValues: DraftValues;
      newValues: DraftValues;
      effective: DraftValues;
      result: CandidateResult;
    };

export function planEdit(input: {
  rules: RuleConfig;
  editWindow: EditWindowFacts;
  stored: DraftValues;
  profile: ProfileFormValues; // of editedProfileValues
  changes: Record<string, unknown>;
}): EditPlan;
```

The builder reads `merge.ts` (`effectiveValues`, the NFC step), `check.ts` (the field check of `checkSection`), `record.ts`, `profile-values.ts`, `payment.ts` and `types.ts` first and uses their exact types (`DraftValues`, `FieldIssue`, `ProfileFormValues`, `PaymentState`). `planEdit` uses the field check of `check.ts`; if `checkSection` cannot check a field that comes from the profile, export the internal field check. Do not copy the check logic.

Rules of `planEdit`, in this order: a key that is not a form field: `bad_request`. A key not in `editWindow.fields`: `field_not_editable` with all such keys in the order of the body. Each value is normalized as the R1-14 save does (NFC); `null` removes the value. A value that fails the field check, or a changed field that is not visible after the change (`result.visibleFields`): `draft_invalid`. A category pair not in `categoryChanges` (when the list is not empty): `category_change_not_allowed`. Each value equal to the stored value: `no_change`. `result.overall` not `eligible`: `not_eligible` with `[...result.failedRules, ...result.unknownRules]`. `oldValues` and `newValues` hold only the changed fields. The token check of P14 is in the service, between `no_change` and the rules: the service calls `planEdit` 1 time and checks the token before it reads a `not_eligible` result (see Task 6).

`editedProfileValues`: a copy of `base`; for each ID of `editable` that is in `base.fromProfile`: `values[id]` = `stored[id]`, the ID is removed from `fromProfile`, and its entry of `allowedOptions` is removed.

`parseEditBody`: Zod strict: `version` an integer 1 to 11; `changes` an object with 0 to 50 keys (an empty object gives `422 no_change`, TC-R1-22-16 (a)), each value a text (at most 2000 characters), a finite number, a boolean, `null` or a list of at most 50 texts; `verificationToken` a text of 1 to 200 characters. Else `null`.

- [ ] **Step 1: test (red).**
  - `test/payment.unit.test.ts`: `TC-R1-22-40` with the rupees texts of `ApplicationColumns.fee`: (a) `('0.00', 'not_required')`, `'0.00'`: `{ kind: 'same' }`. (b) `('0.00', 'not_required')`, `'150.00'`: `refused`. (c) `('150.00', 'pending')`, `'0.00'`: `{ kind: 'change', fee: '0.00', paymentState: 'not_required' }`. (d) `('150.00', 'paid')`, `'0.00'`: `same`. (e) `('150.00', 'paid')`, `'200.00'`: `refused`. (f) `('150.00', 'pending')`, `'150.00'`: `same`. `R1-22 P17`: `('150.00', 'pending')`, `'100.00'`: `{ kind: 'change', fee: '100.00', paymentState: 'pending' }`; `('150.00', 'paid')`, `'100.00'`: `same`; `(null, 'pending')`, `null`: `same`; no result has `fee` `'0.00'` with `paid`.
  - `test/edit.unit.test.ts` with `editDrive` (a v2 copy with the `editWindow` of `D_E` and `CC`): `R1-22 P9 a` an unknown key gives `bad_request`; `b` `gender` gives `field_not_editable` `['gender']`, and with 2 bad keys the order of the body; `c` `service_years` 41 gives `draft_invalid` with 1 issue of the field; `d` a hidden field gives `draft_invalid`; `e` category `C` to `G` gives `category_change_not_allowed`; `f` the stored value gives `no_change`, and an NFD text equal to the stored NFC text gives `no_change`; `g` a candidate of 31 years with the service group `N`, category `O` to `G`: `not_eligible` with `['age']`; `h` a good change: `oldValues` and `newValues` hold only the changed field. `R1-22 P10`: `editedProfileValues` with `editable` `['category']` gives the stored category and keeps the date of birth of `base`; with `[]` it is equal to `base`. `R1-22 P14`: `parseEditBody` refuses an extra key, no `changes`, no `verificationToken`, `version` `0` and `"1"`.
- [ ] **Step 2: run.** `pnpm --filter ./packages/application exec vitest run test/payment.unit.test.ts test/edit.unit.test.ts`. Expected: fails (no export `feeAfterEdit`, no file `edit.ts`).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-40 feeAfterEdit and the edit plan`.
- [ ] **Step 4: code.** Write the functions. `feeAfterEdit` compares the amounts as numbers of paise and uses `paymentStateOf` for the new state; it writes no payment state literal.
- [ ] **Step 5: run.** The command of step 2, then `pnpm --filter ./packages/application exec vitest run` and the module rule tests of `packages/repo-tests` (`TC-R1-14-54`, `zero-fee-source.test.ts`). Expected: pass.
- [ ] **Step 6: commit.** `feat(application): planEdit, editedProfileValues and feeAfterEdit (R1-22)`.

## Task 3: drive migration `0018_application_edit.sql`

**Files:** `packages/db/migrations/drive/0018_application_edit.sql` (new), `packages/db/src/schema.ts`, `packages/db/test/application-edit-migration.test.ts` (new), the lists of migration names.

The builder reads `0003`, `0011`, `0012`, `0015`, `0016` and `packages/db/src/migration-scan.ts` first. If the scan refuses a statement of this file, stop and report.

**Content of the migration (1 file):**

1. `alter table application add column edit_count integer not null default 0, add constraint application_edit_count_check check (edit_count between 0 and 10);`
2. `create table application_edit`: `id bigint generated always as identity` (primary key), `application_id bigint not null references application (id)`, `edit_no integer not null check (edit_no between 1 and 10)`, `from_version integer not null`, `to_version integer not null check (to_version = from_version + 1 and from_version = edit_no)`, `config_version integer not null`, `old_values jsonb not null`, `new_values jsonb not null`, `edited_by text not null`, `edited_at timestamptz not null`, `unique (application_id, edit_no)`. `revoke all ... from public, prb_app; grant select, insert ... to prb_app;` The runner adds the audit triggers.
3. `alter table application_document add column edit_no integer not null default 0 check (edit_no between 0 and 10);` New index `application_document_current_idx on application_document (application_id, kind, edit_no desc, id desc)`.
4. `alter table application_message add column edit_no integer not null default 0`; replace `application_message_kind_check` with `kind in ('confirmation', 'edit')`; add `check ((kind = 'edit') = (edit_no > 0))`; drop `application_message_channel_key`; add `application_message_edit_channel_key unique (application_id, kind, edit_no, channel)`.
5. Replace `document_todo_kind_check` with `kind in ('application_pdf', 'confirmation', 'edit_notice')`.
6. `create or replace function summary_version_set()`: as `0003`, with `new.edit_count` and `old.edit_count` in the compared rows. Keep the language, the `search_path` and the rights of `0003`.
7. `create or replace function document_todo_add()`: as `0015`, plus: on `UPDATE` with `new.edit_count > old.edit_count`, insert the rows `application_pdf` and `edit_notice` (`on conflict do nothing`).
8. `create or replace function document_todo_done()`: on `application_document`: delete the row `application_pdf` only when `new.edit_no >=` the `edit_count` of the application. On `application_message` with `new.kind = 'confirmation'`: as `0015`. With `new.kind = 'edit'`: delete the row `edit_notice` when the application has 2 rows of kind `edit` with `edit_no` = its `edit_count`.

**Deploy note (for the docs of Task 10):** the documents worker of the old release uses `on conflict (application_id, kind, channel)`; after this migration that statement fails and the job tries again. Deploy the worker of this release together with the migration (stop the documents worker, migrate, start the new worker).

- [ ] **Step 1: test (red).** Write `packages/db/test/application-edit-migration.test.ts` (model: `application-fee-payment-migration.test.ts`):
  - `R1-22 P7 a`: after the migration, `application.edit_count` is 0 for an old row; 11 is refused by `application_edit_count_check`.
  - `R1-22 P7 b`: `prb_app` can `select` and `insert` on `application_edit`; `update` and `delete` fail with `42501`. A second row with the same `(application_id, edit_no)` fails with `23505`. `to_version` not `from_version + 1` fails with `23514`.
  - `R1-22 P20`: an update of `edit_count` from 0 to 1 raises `summary_version` by 1 and adds 1 `summary_outbox` row; an update that changes only `extra_fields` adds none (as now).
  - `R1-22 P18 a`: an update of `edit_count` from 0 to 1 adds the todo rows `application_pdf` and `edit_notice` and no row `confirmation`. An insert of an `application_document` row with `edit_no` 0 keeps the row `application_pdf`; with `edit_no` 1 the row goes.
  - `R1-22 P19 a`: 2 `application_message` rows of kind `edit`, `edit_no` 1, channels `sms` and `email`, remove the row `edit_notice`; a third row with the same `(application_id, 'edit', 1, 'sms')` fails with `23505`; a row `edit` with `edit_no` 2 and channel `sms` is accepted; a row `confirmation` with `edit_no` 1 fails with `23514`.
  - `TC-R1-22-41 (direct update)`: as `prb_app`, `update application set fee = 0` on a submitted row with `payment_state` `pending` fails with the constraint `application_fee_payment_check`.
  - `TC-R1-22-46 (rights)`: `prb_app` has no `delete` and no `update` on `application_document` (`has_table_privilege`).
  - `TC-R1-22-88 (migration)`: the list of the drive migration files ends with `0018_application_edit.sql`; no file `0017` is added by this branch.
- [ ] **Step 2: run.** `pnpm --filter ./packages/db exec vitest run test/application-edit-migration.test.ts`. Expected: fails (the column `edit_count` does not exist). `TC-R1-22-41 (direct update)` and `TC-R1-22-46 (rights)` pass already (guards).
- [ ] **Step 3: commit.** `test(red): R1-22 P7 P18 P19 P20 drive migration 0018`.
- [ ] **Step 4: code.** Write the migration. Add the columns and the table to `packages/db/src/schema.ts`. Add `0018_application_edit` to each list of migration names (see "Existing assertions that change").
- [ ] **Step 5: run.** The command of step 2, then `pnpm --filter ./packages/db exec vitest run` and `pnpm --filter ./packages/test-world exec vitest run`. Expected: pass.
- [ ] **Step 6: commit.** `feat(db): drive migration 0018 application_edit (R1-22)`.

## Task 4: `@prb/notify`: the OTP purpose and the notice templates

**Files:** `packages/notify/src/recipient.ts`, `templates.ts`; `packages/notify/test/application-edit.unit.test.ts` (new).

The builder reads `recipient.ts`, `templates.ts` (`smsOtp`, `emailOtp`, `SMS_NOTICES`, `EMAIL_NOTICES`, `application_complete_*`) and the tests of the template registry first. The purpose columns of central `0004` are plain text: no central migration.

- `PURPOSES = ['registration', 'password_reset', 'contact_change', 'application_edit'] as const`.
- OTP SMS template `otp_application_edit_sms` through `smsOtp('application_edit', <dltId>, <about>, <valid>)` with the texts in the style of the other purposes (`about`: `edit your application`). If the registry test needs an e-mail OTP template for each purpose, add `emailOtp` also; the API does not use it.
- Notice templates: `application_edited_sms_en`, `application_edited_sms_bn`, `application_edited_email_en`, `application_edited_email_bn`, built as `application_complete_*`. The only variable is `applicationNo`. English SMS text: `PRB: Your application {applicationNo} was changed. Log in to the portal to download the new application PDF.` The Bengali texts are drafts.
- Fake DLT template IDs: the next free IDs after `1007000000000000017` (take the next free IDs again at the merge). **(Q)** real IDs.

- [ ] **Step 1: test (red).** `R1-22 P16 a`: `PURPOSES` holds `application_edit`; the OTP SMS template of the purpose exists, has the code variable only, and no variable is longer than 30 characters. `R1-22 P19 b`: the 4 notice templates exist; each has only the variable `applicationNo`; the rendered English SMS with `TE24000001` holds `TE24000001` and no other digit group of 6 or more digits; each `bn` text has no Latin letter outside `{...}`.
- [ ] **Step 2: run.** `pnpm --filter ./packages/notify exec vitest run test/application-edit.unit.test.ts`. Expected: fails (the purpose and the templates do not exist).
- [ ] **Step 3: commit.** `test(red): R1-22 P16 P19 OTP purpose and edit notice templates`.
- [ ] **Step 4: code.** Add the purpose and the templates. Change the existing tests that pin the purpose list or the template count (list them in the PR).
- [ ] **Step 5: run.** `pnpm --filter ./packages/notify exec vitest run`. Expected: pass.
- [ ] **Step 6: commit.** `feat(notify): purpose application_edit and edit notice templates (R1-22)`.

## Task 5: `@prb/documents` and the worker: a PDF and a notice for each edit

**Files:** `packages/documents/src/jobs/queue.ts`, `rows.ts`, `pdf-job.ts`, `edit-notice-job.ts` (new), `sweep-job.ts`, `index.ts`; `apps/worker/src/documents.ts` and the queue registration; `packages/documents/test/edit-jobs.test.ts` (new); `apps/worker/test/documents-edit.test.ts` (new).

**Interfaces** (the existing signatures are in `rows.ts` and `queue.ts` on `main`; only the marked parts change):

```ts
// queue.ts
export interface DocumentJobData { driveCode: string; applicationId: string; editNo?: number } // editNo: integer 1 to 10
export type DocumentJobName = 'application-pdf' | 'confirmation' | 'edit-notice';
// parseDocumentJobData: exactly { driveCode, applicationId } or these 2 keys plus editNo.
// documentJobOptions: jobId `pdf-<driveCode>-<applicationId>` (no editNo), `pdf-<driveCode>-<applicationId>-e<n>`,
// `confirmation-<driveCode>-<applicationId>`, `edit-notice-<driveCode>-<applicationId>-e<n>` (editNo is necessary).

// rows.ts
export interface DocumentApplicationRow { /* as now */ editCount: number }
export async function insertDocument(trx, row: { /* as now */ editNo: number }): Promise<string | undefined>;
export async function insertMessages(trx: Transaction<unknown>, applicationId: string,
  kind: 'confirmation' | 'edit', editNo: number, rows: readonly { /* as now */ }[]): Promise<number>;
  // on conflict (application_id, kind, edit_no, channel) do nothing
export async function readPdfTodo(db: Kysely<unknown>, limit: number, afterId?: string): Promise<{ id: string; editNo: number }[]>;
  // no application_pdf row with d.edit_no >= a.edit_count
export async function readEditNoticeTodo(db: Kysely<unknown>, limit: number, afterId?: string): Promise<{ id: string; editNo: number }[]>;
  // todo kind 'edit_notice', a.edit_count > 0, fewer than 2 rows of kind 'edit' with edit_no = a.edit_count
export async function readCurrentDocument<DB>(db: Kysely<DB>, applicationId: string): Promise<{ id: string; objectKey: string } | undefined>;
  // order by edit_no desc, id desc limit 1

// edit-notice-job.ts
export async function runEditNotice(deps: ConfirmationJobDeps, data: DocumentJobData, run: /* as runConfirmation */): Promise<ConfirmationJobResult>;
```

The builder reads `pdf-job.ts` (`runApplicationPdf`, `viewOf`, `sourceDigestOf`, `makeLocked`), `confirmation-job.ts` (`runConfirmation`, `confirmationMessagesOf`, `confirmationJobId`), `sweep-job.ts` (`runDocumentsSweep`, the `add` object) and `apps/worker/src/documents.ts` (`adder`) first, and the existing tests of each.

Rules:

- The PDF job uses the `edit_count` that it reads from the row (not the `editNo` of the job data) for the digest input and for the column `edit_no`. `sourceDigestOf` gets `editNo` in its input only when it is more than 0. `viewOf` uses `editedProfileValues` with the `editWindow.fields` of the version of the application.
- `runEditNotice` reads the row; when `edit_count` is 0 or the 2 rows of the edit exist, it does nothing. It inserts the rows with kind `edit` and `edit_no` = `edit_count`, and queues the SMS and the e-mail with a job ID made as `confirmationJobId` with the edit number in the hashed text. The recipient values are read as the confirmation job reads them. The audit action is `application.edit_notice_queued` (add it to the list of audit actions where `application.confirmation_queued` is), actor `documents`, new value: the edit number and the channel states only.
- `runDocumentsSweep` gets a third adder: `add: { pdf, confirmation, editNotice }`. It gives `editNo` to the PDF job only when it is more than 0.
- No log line and no audit value of the jobs holds a field value, a mobile number, an e-mail address or an object key with a value.

- [ ] **Step 1: test (red).** Each integration test seeds a submitted application through the existing test support of the package, then sets the edit by SQL as the database owner (`update application set extra_fields = ..., edit_count = 1` plus 1 `application_edit` row), because the API is not in this package.
  - `TC-R1-22-45`: `A1` with 1 PDF row (digest `S1`). After the edit and 1 sweep and job run: 2 `application_document` rows; the second has `edit_no` 1, a digest that is not `S1` and a new `object_key`; the text of its PDF holds `5` at the service years (use the PDF text helper of the existing PDF tests). The job ID of the second job is `pdf-t_edit_2024-<id>-e1`.
  - `TC-R1-22-46`: the first row and its object stay; the SHA-256 of the object is the `sha256` of the first row. `readCurrentDocument` gives the second row.
  - `TC-R1-22-47`: start the PDF job of version 1 with a barrier before its insert (the hook that the existing PDF tests use; else a row lock on the application as `holdDraft` does); set the edit; open the barrier; run the sweep and the jobs again. Assert: the row of version 1 has `edit_no` 0; the todo row `application_pdf` is still there after its insert; after the second run `readCurrentDocument` gives the row with `edit_no` 1. `R1-22 P18 b`: when the row of `edit_no` 1 is inserted before the row of `edit_no` 0, `readCurrentDocument` still gives `edit_no` 1.
  - `TC-R1-22-48`: after the edit and the run: 2 new `application_message` rows, kind `edit`, `edit_no` 1, `sms` `queued` with `application_edited_sms_en` and `email` `queued` with `application_edited_email_en`. The SMS text of the fake adapter holds `TE24000001`, and not `5`, `RITWIK` or `Kolkata Police`. For `E7` (no e-mail) the `email` row is `skipped`.
  - `TC-R1-22-49`: 2 more runs: still 2 PDF rows, 1 `edit` row for each channel, 1 SMS and 1 e-mail. With `edit_count` 2 (drive `D_E2`): 2 more rows with `edit_no` 2.
  - `TC-R1-22-51 (worker)`: the `confirmation` rows stay 2 after the runs.
  - `TC-R1-22-55`: the new PDF row and the new message rows have `audit_event` rows with the actor `documents` (`application.pdf_made`, `application.edit_notice_queued`); the JSON of their values holds no `5`, no `Kolkata Police` and no mobile number.
  - `R1-22 P18 c`: `sourceDigestOf` with `editNo` 0 or absent gives the digest of `main` for the same model (compare with a digest that an existing test pins); `editNo` 1 and 2 give 2 other digests. `parseDocumentJobData` accepts `{ driveCode, applicationId }` and `{ ..., editNo: 1 }`; it refuses `editNo` `0`, `11`, `"1"` and a fourth key.
  - `apps/worker/test/documents-edit.test.ts`: `TC-R1-22-45 (b)`: a failed job `pdf-t_edit_2024-<id>` (a permanent error) stays in the queue; after the edit the sweep adds `pdf-t_edit_2024-<id>-e1` and it completes. `TC-R1-22-49 (by hand)`: add the job of version 2 again by hand: no new row. `TC-R1-22-56 (worker)`: the log sink of the worker (all levels) holds none of `RITWIK`, `1996-02-20`, `9876620001`, `e1@example.test`, `Kolkata Police`, `documents/`, `X-Amz-Signature`, `sig=`.
- [ ] **Step 2: run.** `pnpm --filter ./packages/documents exec vitest run test/edit-jobs.test.ts` and `pnpm --filter ./apps/worker exec vitest run test/documents-edit.test.ts`. Expected: fails (no second PDF row; no export `runEditNotice`; type errors of the new signatures).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-45..49 -51 -55 PDF and notice of an edit`.
- [ ] **Step 4: code.** Change the files as the interfaces say. Register the job `edit-notice` in the worker as `confirmation` is registered. Change the callers of `readPdfTodo`, `insertMessages` and `insertDocument` and their tests (edit 0; no old expected value changes).
- [ ] **Step 5: run.** The commands of step 2, then `pnpm --filter ./packages/documents exec vitest run`, `pnpm --filter ./apps/worker exec vitest run` and `pnpm --filter ./packages/repo-tests exec vitest run src/documents-source.test.ts`. Expected: pass.
- [ ] **Step 6: commit.** `feat(documents): PDF and notice for each edit of an application (R1-22)`.

## Task 6: the API: the edit service and its 4 routes

**Files:** `packages/http/src/error.filter.ts`; `apps/api/src/application/application.store.ts`, `application-edit.service.ts` (new), `application-edit.dto.ts` (new), `application-draft.controller.ts`, `application-draft.service.ts`, `application.module.ts`; the list of audit actions (where `application.submitted` is); `apps/api/test/draft-world.ts`, `edit-world.ts` (new) and the 6 new test files.

The builder reads first: `application-submit.service.ts` (the whole file: `guarded`, the audit context, the lock, the hold check, the log lines), `application-draft.service.ts` (`contextOf`, `submittedOf`, `viewOf`, `versionDrive`), `draft.store.ts` (`readDraft`), `account/contact-change/contact-change.service.ts` (the OTP calls and the mapping of their results), `packages/notify/src/otp/service.ts`, `packages/holds/src/rule.ts` (the trigger values of `holdCheckOfAccount`), `packages/http/src/error.filter.ts` (`LIST_KEYS`, how a number key is written), and the worlds `submit-world.ts`, `zero-fee-world.ts`, `legacy-fields-world.ts`, `hold-world.ts`, `files-world.ts`, `account-world.ts`.

**Routes** (on `ApplicationDraftController`, `@Controller('candidate/v1/drives/:driveCode/application')`; the session guard and the `Origin` check of the other routes apply; each other method on the 3 paths gets the explicit `404` handler, so the log-in guard runs):

| Name  | Route                                                          | Answer                                                    |
| ----- | -------------------------------------------------------------- | --------------------------------------------------------- |
| `EV`  | `GET edit`                                                     | `200` `EditView`                                          |
| `EO`  | `POST edit/otp`, body `{}` (strict)                            | `202` `{ expiresInSeconds: 600, resendAfterSeconds: 60 }` |
| `EOV` | `POST edit/otp/verify`, body `{ code }` (strict, `^[0-9]{6}$`) | `200` `{ verificationToken }`                             |
| `E`   | `POST edit`, body of `parseEditBody`                           | `200` `EditView`                                          |

**Interfaces:**

```ts
// application.store.ts
export interface ApplicationRow {
  /* as now */ state: string | null;
  editCount: number;
} // readApplication reads the 2 columns
export interface EditRow extends ApplicationRow {
  fee: string | null;
} // fee as rupees text
export async function readApplicationForEdit(
  trx: DriveTrx,
  candidateId: string,
): Promise<EditRow | undefined>; // ... for update
export async function updateEditedApplication(
  trx: DriveTrx,
  input: {
    id: string;
    expectedEditCount: number;
    columns: ApplicationColumns;
    fee: string | null;
    paymentState: PaymentState;
  },
): Promise<boolean>; // 1 update; false when no row matched
export async function insertApplicationEdit(
  trx: DriveTrx,
  row: {
    applicationId: string;
    editNo: number;
    configVersion: number;
    oldValues: DraftValues;
    newValues: DraftValues;
    editedBy: string;
    editedAt: Date;
  },
): Promise<void>;

// application-edit.service.ts
export interface EditView {
  applicationNo: string;
  version: number; // editCount + 1
  window: EditWindowState;
  held: boolean;
  editsUsed: number;
  editsLeft: number; // 0 when window is 'none'
  opensAt?: string;
  closesAt?: string;
  maxEdits?: number; // not for 'none'
  fields?: string[];
  categoryChanges?: CategoryChange[]; // not for 'none'
  view: DraftView; // the submitted view (the current values)
}
@Injectable()
export class ApplicationEditService {
  view(req: Request, driveCode: string): Promise<EditView>;
  requestOtp(
    req: Request,
    driveCode: string,
    body: unknown,
  ): Promise<{ expiresInSeconds: number; resendAfterSeconds: number }>;
  verifyOtp(req: Request, driveCode: string, body: unknown): Promise<{ verificationToken: string }>;
  save(req: Request, driveCode: string, body: unknown): Promise<EditView>;
}
```

**Rules of the service:**

- Each method runs in `this.drafts.guarded(req, driveCode, ...)` and uses `currentDrive`, `driveDb`, `sessionAccountOf(this.runtime, req)` as the submit service does.
- A shared private check `stateOf(row, drive, now)` gives the refusal of P14 for: no application (then `readDraft`: a draft gives `409` `application_not_submitted`, else `404` `application_not_found`), `held`, `cancelled`, `none`, the window, the count. `EO` and `EOV` run it without a lock, before the OTP call, so a refused request sends no SMS. `EV` refuses only for no application; it reports the other states in the view.
- `requestOtp`: `this.runtime.otp.requestOtp({ purpose: 'application_edit', channel: 'sms', recipient: <mobile of the account>, ip: clientIpOf(req) })`; a limited result gives `CodedHttpException(429, 'too_many_requests', { retryAfterSeconds })`, as the contact change service.
- `verifyOtp`: `this.runtime.otp.verifyOtp(...)`; map the results as the contact change service (`429`; not verified: `422` `otp_invalid`).
- `save`: `withAuditContext(db, <actor fields of auditContextOf(req, 'application.edited')>, fn, { isolationLevel: 'read committed' })`. In `fn`:
  1. `lockHoldRuleOfAccount(trx, { central: this.runtime.db, accountId })`, then `readApplicationForEdit`, then `const now = this.runtime.now()`.
  2. `versionDrive(req, current, row.configVersion)`; the checks of `stateOf`; `row.editCount + 1 !== body.version` gives `409` `application_changed`.
  3. `stored = formValuesOf(rules, row.columns)`; `profile = editedProfileValues(profileFormValues(snapshotFactsOf(parseSnapshot(row.profileSnapshot)), rules), stored, editWindow.fields)`; `plan = planEdit(...)`.
  4. A plan refusal other than `not_eligible` is thrown. Then `this.runtime.otp.checkVerification({ purpose: 'application_edit', channel: 'sms', recipient, token })`: false gives `422` `verification_invalid`. Then a `not_eligible` plan is thrown: `CodedHttpException(409, 'not_eligible', { lists: { rules } })`.
  5. `columns = applicationColumnsOf(rules, plan.effective, plan.result.fee)`; `feeAfterEdit({ fee: row.fee, paymentState: row.paymentState }, columns.fee)`; `refused` gives `409` `fee_change_not_supported`.
  6. `updateEditedApplication` (false gives `409` `application_changed`); `insertApplicationEdit`; when the row becomes complete by the fee change, `holdCheckOfAccount` as the submit calls it.
  7. `addAuditEvent(trx, { ...auditContextOf(req, 'application.edited'), objectType: 'application', objectId: row.id, oldValue: plan.oldValues, newValue: { ...plan.newValues, editNo, version } })`.
  8. Last: `this.runtime.otp.consumeVerification(...)`; false gives `422` `verification_invalid` and the transaction rolls back.
- After the commit: 1 log line `{ event: 'application_edited', accountId, driveCode, editNo, requestId }`. A refusal: `{ event: 'application_edit_refused', accountId, driveCode, code, requestId }`. No other key. No value, no field ID of the body, no token.
- The submitted view (`submittedOf` and its callers) and the `EditView` use `editedProfileValues`, so an edited category shows in the view.
- `error.filter.ts`: add the codes of P15; `HttpErrorLists.fields?: string[]` with `LIST_KEYS` `field_not_editable: 'fields'`; the option `maxEdits?: number`, written only for `edit_limit_reached`. `draft_invalid` keeps its `fields` of `HttpFieldError` (no value in it: assert this).

**Test support (`edit-world.ts`):** `editDrive(w, code)` for `t_edit_2024`, `t_edit2_2024` (`D_E2`), `t_edit10_2024` (`D_E10`), `t_noedit_2024` (`D_N`), `t_nofields_2024` (`D_F`), `t_fee_2024` (the fee rows of v2 kept), each through `testDrive(w, code, edit, 'v2')` and `feeRows(...).forEach(zero)` of `zero-fee-world.ts`. `submittedOn(w, c, code, values)` makes the account, fills the sections (the section values of `legacy-fields-world.ts` for v2, with `govt_employed` `Yes` and `govt_organisation` `Kolkata Police`; a variant with the service group `N` for `A1n` and `A2`), submits at `T1` and gives the cookie. `editToken(c, cookie, code)` runs `EO` and `EOV` with the code of the fake SMS adapter. `setClock`, then log in again (the rule of `submit-world.ts`). The accounts `E1` to `E7` use the invented values of the test-case file.

- [ ] **Step 1: test (red).** Write the 6 files. Each test name starts with its ID. Exact assertions:
  - **`edit-view.test.ts`**
    - `TC-R1-22-07`: `EV` at `E_MID`: `200`; `applicationNo` `TE24000001`, `version` 1, `window` `open`, `opensAt` `2024-04-08T00:00:00+05:30`, `closesAt` `2024-04-14T23:59:59+05:30`, `maxEdits` 1, `editsUsed` 0, `editsLeft` 1, `held` false, `fields` `['category', 'service_years', 'class_x_year', 'govt_organisation']`, `view.values.service_years` 3. The counts of `audit_event` and `audit_change` do not change.
    - `TC-R1-22-08` (`D_N`) and `TC-R1-22-09` (`D_F`): `EV` `200` with `window` `none` and no key `fields`; `EO` `409` `edit_not_available`; `E` with `B1` `409` `edit_not_available`; 0 SMS jobs; the row is equal to its copy before the calls.
    - `TC-R1-22-10`: (a) at `E_BEFORE`: `EO` `409` `edit_window_not_open`, 0 SMS jobs, `EV` `window` `not_open`. (b) at `E_OPEN`: `EO` `202`, `EOV` `200`, `E` `200`; `application_edit.edited_at` is `2024-04-07T18:30:00.000Z`.
    - `TC-R1-22-11`: token from `E_LAST` - 60 s. (a) `E` at `E_LAST`: `200`, `edited_at` `2024-04-14T18:29:59.999Z`. (b) new `A1`, `E` at `E_AFTER`: `409` `edit_window_closed`, no write; `EO` at `E_AFTER`: `409` `edit_window_closed`, 0 SMS jobs.
    - `TC-R1-22-12`: `EO` and `EOV` at `2024-04-14T23:59:50.000+05:30`; `E` at `E_AFTER`: `409` `edit_window_closed`; the row, `edit_count` and the audit counts do not change.
    - `TC-R1-22-13`: `PUT .../application/sections/service` with `service_years` 5 at `E_MID`: `409` `application_submitted`; the draft and the row do not change. (A guard: it passes before the code.)
    - `TC-R1-22-63`: `EV`, `EO`, `EOV`, `E`: (a) no cookie `401`; (b) `Origin: https://evil.example` `403`; (c) no `Origin` on the 3 `POST` `403`. 0 SMS jobs; no write; no body holds `TE24000001` or `RITWIK`.
    - `TC-R1-22-64`: `E3`: `EV` and `EO` `404` `application_not_found`, 0 SMS jobs; `E` with `B1` plus `candidateId` and `applicationId`: `400` `bad_request`. A staff session of a PRB admin on `EV`: `401`. An unknown drive: `404` `drive_not_found`. `A1` does not change.
    - `TC-R1-22-65`: `E6` (draft only): `EV`, `EO`, `E` each `409` `application_not_submitted`; 0 SMS jobs; the draft does not change.
    - `TC-R1-22-67`: `GET .../application/edit?applicationNo=TE24000001&dob=1996-02-20` with no cookie: `401`. The route list of the Nest application (the way an existing route test reads it) has exactly the 4 new edit routes plus their `404` handlers, each under the session guard. (The `401` passes before the code: a guard.)
    - `TC-R1-22-69`: `A1` held (the helper of `hold-world.ts`): `EV` `200` with `window` `open` and `held` true; `EO` and `E` `409` `application_held`; 0 SMS jobs. After the release by the PRB admin (the R1-68 helper): `EO`, `EOV`, `E` `200`.
    - `TC-R1-22-70`: `A1` cancelled: `EO` and `E` `409` `application_cancelled`; 0 SMS jobs; no write.
  - **`edit-otp.test.ts`**
    - `TC-R1-22-27`: `EO` with `{}`: `202` `{ expiresInSeconds: 600, resendAfterSeconds: 60 }`; 1 SMS job to `9876620001` with the template `otp_application_edit_sms`; 0 e-mail jobs; the body has no 6-digit group.
    - `TC-R1-22-28`: after the contact change to `9876620011`: `EO` with `{ mobile: '9876620003' }`: `400` `bad_request`, 0 SMS jobs; `EO` with `{}`: 1 SMS job to `9876620011`.
    - `TC-R1-22-29`: (a) a wrong 6-digit code `422` `otp_invalid`; (b) `"12a456"` and (c) `""`: `400` `bad_request`; (d) the right code `200` with a text `verificationToken`.
    - `TC-R1-22-30`: the right code at `E_MID` + 599.999 s: `200`; at + 600 s (new `EO`): `422` `otp_invalid`.
    - `TC-R1-22-31`: 5 wrong codes, then the right code: `422` `otp_invalid`. New `EO` at + 61 s: the old code `422`; the new code `200`.
    - `TC-R1-22-32`: `E` with (a) no `verificationToken`: `400`; (b) `"x"`: `422` `verification_invalid`; (c) the token at `E_MID` + 600 s: `422` `verification_invalid`; (d) on `D_E2`: the token at + 10 s `200`, then the same token with `version` 2 and another value: `422` `verification_invalid`. No write for each refusal.
    - `TC-R1-22-33`: tokens of the purposes `password_reset` and `contact_change` for `9876620001`, and a token of `E3` for `application_edit`: each `422` `verification_invalid`, no write; then each token passes `checkVerification` of its own purpose and recipient (it is not consumed).
    - `TC-R1-22-34`: (a) a second `EO` at + 30 s: `429` `too_many_requests`, `retryAfterSeconds` 30, 1 SMS job. (b) 6 `EO` in 1 hour with 61 s between them: the 6th `429`, 5 SMS jobs. (c) 5 wrong `EOV`, then the log-in of `E1` with `Ritwik#Test2024`: `200`; the R1-46 lock state of `E1` has 0 failures (read it as the R1-46 tests do).
    - `TC-R1-22-35`: `EOV` with `000000`, then `666666` (the test asks a new OTP if the issued code is 1 of them): both `422` `otp_invalid`. The bodies of `EO`, `EOV` and `E` do not hold the issued code.
  - **`edit-save.test.ts`**
    - `TC-R1-22-14`: `E` with `B1`: `200`; `version` 2, `editsUsed` 1, `editsLeft` 0, `view.values.service_years` 5. The row: the stored `service_years` is 5; `id`, `application_no`, `submitted_at`, `config_version` 1, `rules_version`, `fee` `0.00`, `payment_state` `not_required`, `profile_snapshot`, `place` and each other column are equal to the copy before (compare the full row except `extra_fields`, `edit_count`, `summary_version`, `changed_at`).
    - `TC-R1-22-15`: (a) `{ gender: 'F' }`: `422` `field_not_editable`, `fields` `['gender']`. (b) `{ service_years: 5, gender: 'F' }`: the same; `service_years` stays 3. (c) `{ birth_date: '1990-01-01', domicile_state: '10' }`: `fields` `['birth_date', 'domicile_state']`. `edit_count` 0; then `E` with `B1` and the same token: `200`.
    - `TC-R1-22-16`: (a) `changes` `{}`: `422` `no_change`. (b) no `changes`, (c) `{ xyz: 1 }`, (d) the extra key `applicationNo`: `400` `bad_request`. No write.
    - `TC-R1-22-17`: `service_years` 4, 40 and `class_x_year` 1970, 2023: `200` (a new `A1` and token each). `service_years` 0: `409` `not_eligible` (the builder writes the rule ID that the engine gives; expected `['min_service']`). 41, -1, `5.5`, `class_x_year` 1969, 2024, `category` `null`, `""`, `"X"`: `422` `draft_invalid` with exactly 1 entry of that field in `fields`; no write. `"5"`: the status and the code that the R1-14 section save gives for a text in a number field (the test sends the same value to the section save of a draft and compares).
    - `TC-R1-22-18`: `{ service_years: 3 }`: `422` `no_change`; `editsUsed` 0; version 1; 0 new audit rows; the token then saves `B1`.
    - `TC-R1-22-19`: (a) 200 `A`: `200`. (b) 201 `A`: `422` `draft_invalid`. (c) `"  কলকাতা পুলিশ  "`, (e) `"Kolkata  Police"`, (f) `"  Kolkata Police "`: the stored value is equal to the value that the R1-14 section save stores for the same text. (d) the NFD text: stored in NFC. The `new_value` of the audit event of (d) holds the NFC text.
    - `TC-R1-22-20`: `A1` with `govt_employed` `No`: `{ govt_organisation: 'Kolkata Police' }`: `422` `draft_invalid` with the field in `fields`; no write.
    - `TC-R1-22-21`: (a) `{ photo: 'x' }`: `400` `bad_request`. (b) `POST .../application/files` for `photo`: `409` `application_submitted`; the count of `application_file` rows and the checked photo do not change. ((b) is a guard.)
    - `TC-R1-22-23`: after 1 edit: (a) `EO`: `409` with `error` `edit_limit_reached` and `maxEdits` 1; 0 new SMS jobs. (b) `E` with `version` 2 and `{ service_years: 6 }` and a token from an `EO` before the edit: `409` `edit_limit_reached`. The stored value stays 5; `EV` `editsLeft` 0.
    - `TC-R1-22-24` (`D_E2`): edit 1 `200` version 2; edit 2 `200` version 3; edit 3 `409` `edit_limit_reached` `maxEdits` 2. 2 `application_edit` rows, `edit_no` 1 and 2.
    - `TC-R1-22-25` (`D_E10`): 10 edits `200`, the 11th `409` `edit_limit_reached` `maxEdits` 10. The clock moves 61 s before each `EO` and 1 hour after each 5th `EO`; each clock stays inside the window.
    - `TC-R1-22-26`: in order: `field_not_editable`, `no_change`, `not_eligible` (the value of TC-17), a wrong code at `EOV` (`otp_invalid`): `editsUsed` 0 after each. Then `B1` with the token of the first `EOV`: `200`, `editsUsed` 1, `edit_no` 1.
    - `TC-R1-22-36`: `E2`, `A2` (service group `N`, category `O`): `{ category: 'G' }`: `409`, body exactly `{ error: 'not_eligible', rules: ['age'], requestId }`. The category stays `O`; `editsUsed` 0; no new audit row; the token then saves a good change. The body text holds no `1992`.
    - `TC-R1-22-37`: `E1`: `{ category: 'O' }`: `200`; `caste` `O`, `fee` `0.00`, `payment_state` `not_required`, `config_version` 1; no todo row `confirmation`.
    - `TC-R1-22-38`: `E4` (category `C`): `{ category: 'G' }`, then `{ category: 'O' }`: both `422` `category_change_not_allowed`, no write. `E1`: `{ category: 'C' }`: `200`.
    - `TC-R1-22-39`: `E5` = a Home Guard candidate whose values the builder chooses with `precheckDrive` so that only the service rule keeps the candidate eligible; `{ service_years: 0 }`: `409` `not_eligible` with the service rule ID; the minimum service of the rule: `200`. Write the chosen values in the PR.
    - `TC-R1-22-41`: on `t_fee_2024`: `E1` with category `G` (`payment_state` `pending`, `fee` = the amount of the fixture row): `{ category: 'C' }`: `200`; the row has `fee` `0.00` and `payment_state` `not_required`; `audit_change` has exactly 1 update row of `application` for the request, and its changed columns hold `fee` and `payment_state`. A candidate with category `C` (fee 0): `{ category: 'G' }`: `409` `fee_change_not_supported`; no write.
    - `TC-R1-22-43`: the profile date of birth of `E1` changes to `1990-02-20` in the central database after the submit; `{ category: 'O' }`: `200`; `profile_snapshot` is equal to its copy before.
    - `TC-R1-22-44`: 1 new `application_edit` row: `application_id` of `A1`, `edit_no` 1, `from_version` 1, `to_version` 2, `old_values` `{ service_years: 3 }`, `new_values` `{ service_years: 5 }`, `config_version` 1, `edited_at` = `E_MID`, `edited_by` = the account ID of `E1`. The `id`, `application_no` and `submitted_at` of the row do not change; the count of `application` rows stays.
    - `TC-R1-22-45 (a)`: after `E`: 1 `document_todo` row `application_pdf` and 1 row `edit_notice` for `A1`.
    - `TC-R1-22-46 (download)`: seed a second PDF row with `edit_no` 1 (`seedDocument` of `pdf-world.ts`, extended with `editNo`): `GET .../application/pdf` gives `302` to the object of the second row; the first row stays.
    - `TC-R1-22-50`: after `E`: 1 new `summary_outbox` row with `version` = the last + 1, `application_state` `submitted`, `payment_state` `not_required`, `processed_at` null. After 1 run of the summary copy (as the tests of R1-23 run it): the time of the last change of the `candidate_summary` row is new; the state and the action `download` of "My applications" do not change.
    - `TC-R1-22-51`: `{ category: 'O' }`: no `document_todo` row `confirmation`; the `confirmation` rows stay 2.
    - `TC-R1-22-52`: with `withFailingAudit` (of `submit-world.ts`; extend it for the action `application.edited` if it is bound to the submit): `E` gives `500` `{ error: 'internal', requestId }`; the row, `application_edit`, `summary_outbox`, `document_todo` and the audit tables do not change; `editsUsed` 0. Then the same token saves `B1`: `200`, `edit_no` 1 (the token was not consumed). Then also the path of the test case: a new `EO` at + 61 s, `EOV`, `E` on a new `A1`: `200`.
    - `TC-R1-22-53`: `{ service_years: 5, category: 'O' }`: exactly 1 new `audit_event` row: `action` `application.edited`, `object_type` `application`, `object_id` of `A1`, the actor ID of `E1`, role `candidate`, the IP and the device of the request, `old_value` `{ service_years: 3, category: 'G' }`, `new_value` `{ service_years: 5, category: 'O', editNo: 1, version: 2 }`. `audit_change` of the request: 1 update of `application`, 1 insert of `application_edit`, 1 insert of `summary_outbox` (plus the `document_todo` rows if that table has the audit trigger: the builder asserts the exact set). The hash chain check of R1-03 passes.
    - `TC-R1-22-54`: after `EV`, `EO`, a wrong and a right `EOV`, and each refused `E` of this file: 0 new `application.edited` rows and 0 new `audit_change` rows of `application`.
    - `TC-R1-22-58` (`D_E2`): `E` with `B1` 2 times: the second `409` `application_changed`; `editsUsed` 1; 1 edit row, 1 `application.edited` row, 1 new outbox row.
    - `TC-R1-22-66`: `{ govt_organisation: "x'); drop table application; --" }`: `200`; the table exists; the stored value is the same text; the `new_value` of the audit event holds it as a JSON string.
    - `TC-R1-22-68`: a helper `expectPlainError(res, extraKey?)` runs on each refused answer of the 6 files: the keys of the body are exactly `error`, `requestId` and the extra key of the code (`fields`, `rules`, `maxEdits`, `retryAfterSeconds`); the body text holds no `stack`, `SQL`, `_check`, `RITWIK`, `1996`, `Kolkata`; a `draft_invalid` entry has no value key.
  - **`edit-versions.test.ts`**
    - `TC-R1-22-22`: `A1` on v1; v2 of the drive published (`seedVersion`) with `fields` plus `hs_year`: `{ hs_year: 2014 }`: `422` `field_not_editable`, `fields` `['hs_year']`; no write.
    - `TC-R1-22-71` (new text): `A1n` on v1; v2 recorded and approved by 2 persons, not published, then withdrawn (the helpers of the R1-55/R1-56 tests); v3 published with the upper age of each band at 25: `{ class_x_year: 2012 }` at `E_MID`: `200`; `config_version` 1 and `rules_version` `t_edit_2024.v1`.
    - `TC-R1-22-72` (new text): `A1n` set to `config_version` 3 and `rules_version` `t_edit_2024.v3` by SQL: `{ class_x_year: 2012 }`: `409` `not_eligible` with `rules` `['age']`.
    - `TC-R1-22-73`: v2 published with `closesAt` `2024-04-16T23:59:59+05:30` and `maxEdits` 2; `A1` on v1: `E` with `B1` at `2024-04-15T10:00:00+05:30`: `409` `edit_window_closed`. Then `A1` set to `config_version` 2 by SQL: `200`.
  - **`edit-concurrency.test.ts`**
    - `TC-R1-22-59` (`D_E2`, 20 rounds on new data): 2 `E` in `Promise.all` with `version` 1, 2 tokens (the second `EO` at + 61 s), `{ service_years: 5 }` and `{ service_years: 7 }`: exactly 1 `200` and 1 `409` `application_changed`; the row holds the value of the `200`; 1 edit row; 1 `application.edited` row; `edit_count` 1; no `500`.
    - `TC-R1-22-60` (`D_E`): a test transaction holds the row lock (as `holdDraft`); send edit 1 (`version` 1) and edit 2 (`version` 2); wait with `untilLockWaiters`; free the lock. Assert: 1 `200`; the other `409` (`edit_limit_reached`, or `application_changed` when the request with `version` 2 gets the lock first); `edit_count` 1; 1 edit row.
    - `TC-R1-22-61` (20 rounds): the link that makes the R1-68 hold of `A1` (helper of `hold-world.ts`) and `E` with `B1` at the same time: each round is 1 of: the edit `200` and the row `held` after; or the edit `409` `application_held`. Never an `application_edit` row with `edited_at` after the commit of the hold. No `500`, no deadlock error (`40P01`) in the logs.
  - **`edit-logs.test.ts`** (with `useFilesWorld`, the memory telemetry and `logTexts()`)
    - `TC-R1-22-56`: run the requests of TC-14, -19 (c), -29, -32 (b), -36, -52 (first request). No log line holds `RITWIK`, `MOUMITA`, `1996-02-20`, `9876620001`, `e1@example.test`, `কলকাতা পুলিশ`, `Kolkata Police`, an issued OTP code, a verification token, `documents/`, `X-Amz-Signature`, `sig=`, `old_values`, `new_values`, `oldValue` or `newValue`. A line `application_edited` exists and has exactly the keys of the rule above (plus the logger keys).
    - `TC-R1-22-57`: the same list on `logTexts().spans`. The route attribute of the span of `E` is the template with `:driveCode`.
- [ ] **Step 2: run.** `pnpm --filter ./apps/api exec vitest run test/edit-view.test.ts test/edit-otp.test.ts test/edit-save.test.ts test/edit-versions.test.ts test/edit-concurrency.test.ts test/edit-logs.test.ts`. Expected: fails (the routes give `404`; type errors of the new store functions). The guards TC-13, TC-21 (b) and the `401` of TC-67 pass already.
- [ ] **Step 3: commit.** `test(red): TC-R1-22-07..39 -41 -43 -44 -50..54 -56..61 -63..73 edit API`.
- [ ] **Step 4: code.** In this order: the codes in `error.filter.ts`; the store functions; the audit action `application.edited`; the service; the DTO shapes; the routes and the `404` handlers; the provider; `editedProfileValues` in the submitted view. Keep each SQL statement for `application` in `application.store.ts` (the builder reads `packages/repo-tests/src/application-submit-source.test.ts` and keeps its rules).
- [ ] **Step 5: run.** The command of step 2, then `pnpm --filter ./apps/api exec vitest run` and `pnpm --filter ./packages/http exec vitest run`. Expected: pass. The 20-round tests pass 3 times in a row.
- [ ] **Step 6: commit.** `feat(api): edit of a submitted application with OTP, rules and audit (R1-22)`.

## Task 7: `@prb/summary` and the API item: the edit link of "My applications"

**Files:** `packages/summary/src/next-action.ts`, `applications-response.ts`, the existing test file of `nextActionOf`; `apps/api/src/applications/application-item.ts`, `applications.service.ts` and their tests.

**Interfaces:**

```ts
export interface NextActionInput {
  /* as now */ edit?: { open: boolean; editsLeft: number };
}
export type NextAction =
  | { kind: 'continue'; href: string }
  | { kind: 'download'; href: string; edit?: string }
  | { kind: 'pay'; inactive: true }
  | { kind: 'none' };
/** `/drives/<code>/apply?section=edit` */
export function editHref(driveCode: string): string;
// application-item.ts
export type DriveInfo = Pick<
  DriveFacts,
  'names' | 'opensAtInstant' | 'closesAtInstant' | 'editWindow'
>;
```

`nextActionOf`: only the case `complete` reads `edit`; `edit.open && edit.editsLeft > 0` adds `edit: editHref(driveCode)`. The Zod schema of the answer gets `edit: portalHref.optional()` on the `download` member (use the existing path schema of the file). `applicationItemOf` gives `edit` = `{ open: editWindowStateOf(drive, now) === 'open', editsLeft: drive.editWindow?.maxEdits ?? 0 }` when the drive is known. `applications.service.ts` still reads no drive database.

- [ ] **Step 1: test (red).**
  - `TC-R1-22-80` in the test file of `nextActionOf`: a complete application (`submitted`, `not_required`) with (a) `{ open: true, editsLeft: 1 }`: `{ kind: 'download', href, edit: '/drives/t_edit_2024/apply?section=edit' }`; (b) `{ true, 0 }` and (c) `{ false, 1 }`: `download` with no key `edit`; (d) a draft with `{ true, 1 }`: `continue` with no key `edit`; (e) state `held` with `{ true, 1 }`: `{ kind: 'none' }`. Each existing expected result of the file is equal with no `edit` input.
  - `R1-22 P21 a` in the test file of `applicationItemOf`: a complete application on facts with the `editWindow` of `D_E`: at `E_MID` the action has `edit`; at `E_BEFORE` and `E_AFTER` it has no `edit`; with `editWindow` null or `fields` `[]` it has no `edit`.
  - `R1-22 P21 b` in an API test of `GET` "My applications" (the existing test file of R1-23, on `t_edit_2024`): at `E_MID` the item of `E1` has `nextAction.edit` `/drives/t_edit_2024/apply?section=edit`; the answer passes the Zod schema; a caller with no cookie gets `401` (existing assertion, named here for the permission gate).
- [ ] **Step 2: run.** `pnpm --filter ./packages/summary exec vitest run` and `pnpm --filter ./apps/api exec vitest run <the 2 files>`. Expected: the new tests fail (no key `edit`).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-80 edit link of the next action`.
- [ ] **Step 4: code.** Change the 4 files.
- [ ] **Step 5: run.** The commands of step 2. Expected: pass.
- [ ] **Step 6: commit.** `feat(summary): edit link of the next action (R1-22)`.

## Task 8: i18n and the portal screen in layout A

**Files:** `packages/ui/i18n/en.json`, `bn.json`, `packages/ui/test/i18n-r1-22.test.ts` (new); `apps/portal/lib/candidate-api.server.ts`, `candidate-api.client.ts`, `drive-paths.ts`, `edit-messages.ts` (new); `apps/portal/components/apply/ApplyScreen.tsx`, `components/apply/edit/EditScreen.tsx`, `EditForm.tsx`, `useEdit.ts` (new); `components/applications/ApplicationItemCard.tsx`; `apps/portal/test/edit-messages.test.ts`, `edit-form.test.tsx` (new).

The builder reads first: `ApplyScreen.tsx` (`applyPage`), `preview/SubmittedScreen.tsx`, `preview/useSubmit.ts` (the `running` ref, `requestSettle`, `router.refresh`, how it shows `not_eligible`), `FieldControl.tsx`, `components/account/OtpPanel.tsx` and `useOtp`, `OtpInput` of `@prb/ui`, `ApplicationItemCard.tsx` (`ActionFoot`), `lib/candidate-api.client.ts` (`submitApplication`, `SubmitResult`), `lib/candidate-api.server.ts` (`loadDraft`), `lib/drive-paths.ts`, and the date format helper that `SubmittedScreen` uses.

**New i18n keys** (English values; the Bengali values are drafts and use the Bengali words that `bn.json` already uses for OTP, SMS and PDF; no Latin letter outside `{...}`):

| Key                        | English                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `applications.action.edit` | `Edit the application`                                                                 |
| `edit.title`               | `Edit your application`                                                                |
| `edit.left.one`            | `You can edit your application 1 time.`                                                |
| `edit.left.many`           | `You can edit your application {count} times.`                                         |
| `edit.left.oneMore`        | `You can edit your application 1 more time.`                                           |
| `edit.left.manyMore`       | `You can edit your application {count} more times.`                                    |
| `edit.closesOn`            | `The edit window closes on {date}.`                                                    |
| `edit.closed`              | `The edit window closed on {date}.`                                                    |
| `edit.notOpen`             | `The edit window opens on {date}.`                                                     |
| `edit.used`                | `You have used all your edits.`                                                        |
| `edit.held`                | `You cannot edit this application now.`                                                |
| `edit.sendOtp`             | `Send OTP`                                                                             |
| `edit.otpSent`             | `We sent an OTP to your mobile number by SMS.`                                         |
| `edit.otpLabel`            | `OTP from the SMS`                                                                     |
| `edit.save`                | `Save changes`                                                                         |
| `edit.saved`               | `Your changes are saved. We will send you a new application PDF.`                      |
| `edit.error.otp`           | `The code is not correct or has expired. Check the SMS or send a new OTP.`             |
| `edit.error.verification`  | `The OTP check has expired. Send a new OTP.`                                           |
| `edit.error.otpWait`       | `You asked for too many codes. Try again later.`                                       |
| `edit.error.notEligible`   | `You cannot save this change. With it, you do not meet the rules of this recruitment.` |
| `edit.error.field`         | `You cannot change this field.`                                                        |
| `edit.error.value`         | `Check the marked answers.`                                                            |
| `edit.error.category`      | `You cannot change to this category.`                                                  |
| `edit.error.noChange`      | `You changed nothing. Change an answer, then save.`                                    |
| `edit.error.fee`           | `This change makes the fee different. You cannot make this change online now.`         |
| `edit.error.unavailable`   | `You cannot edit this application.`                                                    |
| `edit.error.generic`       | `We could not save your changes. Try again.`                                           |

The text of `application_changed` is the existing key `apply.changed` (`Your application changed in another window. We loaded the latest answers.`). The intro line of TC-R1-22-74 is `edit.left.one` + a space + `edit.closesOn`.

**Interfaces:**

```ts
// lib/drive-paths.ts
export const EDIT_STEP = 'edit';
// lib/candidate-api.server.ts
export function loadApplicationEdit(driveCode: string): Promise</* as loadDraft: the EditView, or the same refusal kinds */>;
// lib/candidate-api.client.ts (as submitApplication)
export function requestEditOtp(driveCode: string): Promise<EditOtpResult>;
export function verifyEditOtp(driveCode: string, code: string): Promise<EditVerifyResult>;
export function saveEdit(driveCode: string, body: { version: number; changes: Record<string, unknown>; verificationToken: string }): Promise<EditSaveResult>;
// lib/edit-messages.ts
export type EditOutcome = { kind: 'text'; key: string } | { kind: 'logIn' } | { kind: 'reload'; key: string };
export function editOutcomeOf(answer: { status: number; code: string | null } | { network: true }): EditOutcome;
```

`editOutcomeOf`: `401` gives `logIn` (the page goes to the log-in page with `returnTo`); `application_changed` gives `reload` with `apply.changed`; `otp_invalid` `edit.error.otp`; `verification_invalid` `edit.error.verification`; `too_many_requests` `edit.error.otpWait`; `not_eligible` `edit.error.notEligible`; `field_not_editable` `edit.error.field`; `draft_invalid` `edit.error.value`; `category_change_not_allowed` `edit.error.category`; `no_change` `edit.error.noChange`; `fee_change_not_supported` `edit.error.fee`; `edit_limit_reached` `edit.used`; `edit_window_closed` and `edit_window_not_open` give `reload` with `edit.error.unavailable` (the page then shows the dated text of the view); `edit_not_available`, `application_held`, `application_cancelled`, `application_not_submitted`, `application_not_found` `edit.error.unavailable`; each other answer (`400`, `403`, `500`, `503`, a network error) `edit.error.generic`.

**Screen rules:**

- `applyPage`: when the section is `edit` and the view is submitted, load the `EditView` and show `EditScreen` in `ApplyFrame` (breadcrumb, `h1` drive name, strip, side column, as `SubmittedScreen`). When the view is not submitted, the existing rule of an unknown section applies. No session: the existing redirect to the log-in page with `returnTo`.
- `EditScreen` (server component): `h2` `edit.title` with `tabIndex={-1}` (the client part moves the focus to it at the load). The state text: `open` with edits left: `edit.left.*` and `edit.closesOn`; `not_open`: `edit.notOpen`; `closed`: `edit.closed`; no edits left: `edit.used`; `held`: `edit.held`; `none`: no edit text. When the window is not `open`, or no edit is left, or `held`: all values as text; no input with a `name`; no `Send OTP`.
- `EditForm` (client): each visible field of `fields` through `FieldControl` on a copy of the view whose `fromProfile` has no field of `fields`; each other value as text. `Send OTP` calls `requestEditOtp`; then the OTP field shows (`OtpInput`, `autocomplete="one-time-code"`, `inputmode="numeric"`) and gets the focus. `Save changes` calls `verifyEditOtp`, keeps the token in state, then `saveEdit` with only the changed values. A refused save keeps the token for the next try while the API accepts it; `verification_invalid` clears it. An error of the code: the text under the OTP field, `aria-invalid="true"`, the focus on the field, the typed values stay, `Send OTP` stays active. Each other error and the saved text: a notice with `tabIndex={-1}` that gets the focus. After the save: `router.refresh()`. Both buttons use the `running` ref of `useSubmit` (1 request for a double click). Each button and the OTP field are at least 44 x 44 px (the existing button classes). No `console.` call. No token and no code in a URL, in storage or in an attribute.
- `ApplicationItemCard`: when the `download` action has `edit`, a second link `applications.action.edit` to that path (with the language part, as the other links).

- [ ] **Step 1: test (red).**
  - `packages/ui/test/i18n-r1-22.test.ts`: `TC-R1-22-87`: `en.json` and `bn.json` have the same key set; each key of the table exists with the English value of the table; each new `bn` value has no Latin letter outside `{...}` and has the same placeholders as the `en` value. The comparison with `main` uses the existing test that pins the old keys (the builder names it in the PR); if no such test exists, the test reads `git show origin/main:packages/ui/i18n/en.json` and `bn.json` and asserts that each key of `main` has its value of `main`.
  - `apps/portal/test/edit-messages.test.ts`: `TC-R1-22-86`: for each code of P15 and of the table above, a `500`, a `503` and a network error, `editOutcomeOf` gives a key that exists in `en.json` and `bn.json`; `401` gives `logIn`; no text of these keys in `en` holds a code of the API, a 3-digit number or `Error`.
  - `apps/portal/test/edit-form.test.tsx`: `R1-22 P22 a`: with an open `EditView` the form has an input for each of the 4 fields and no input for the other fields. `b`: a view with `window` `closed`, `not_open`, `none`, `held` true or `editsLeft` 0 has no input with a `name` and no button `Send OTP`. `c`: 2 fast clicks on `Save changes` call `saveEdit` 1 time (mocked client). `d`: after `otp_invalid` the OTP field has `aria-invalid="true"` and the focus; the changed value stays. `e`: the body of `saveEdit` holds only the changed fields. `f`: the card with an action `{ kind: 'download', href, edit }` shows the 2 links; without `edit` it shows 1 link (existing assertion).
- [ ] **Step 2: run.** `pnpm --filter ./packages/ui exec vitest run test/i18n-r1-22.test.ts` and `pnpm --filter ./apps/portal exec vitest run test/edit-messages.test.ts test/edit-form.test.tsx`. Expected: fails (no key, no module).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-86 -87 edit texts and the edit form`.
- [ ] **Step 4: code.** Add the keys (both files), the library functions and the components.
- [ ] **Step 5: run.** The commands of step 2, then `pnpm --filter ./packages/ui exec vitest run`, `pnpm --filter ./apps/portal exec vitest run` and `pnpm typecheck`. Expected: pass.
- [ ] **Step 6: commit.** `feat(portal): edit screen of a submitted application in layout A (R1-22)`.

## Task 9: e2e of the edit screen

**Files:** `apps/portal/e2e/profile/drives/edit-world.ts`, `edit-flow.spec.ts`, `edit-states.spec.ts`, `edit-axe.spec.ts` (new).

The builder reads `zero-fee-world.ts`, `legacy-world.ts`, `submit-world.ts` and `layout-world.ts` of the same folder first (how a `t_*` drive is recorded with moved dates, how the clock moves, how the fake SMS code is read, `findReflowProblems`, `axeViolations`, the viewports `V1280` and `V390`).

Fixture (P23): `t_edit_2024` from `wbp_cons_2024` v2, each fee row 0, its own names, all dates 4 years back, `editWindow` `{ opensAt: '2020-04-08T00:00:00+05:30', closesAt: '2020-04-14T23:59:59+05:30', maxEdits: 1, fields: [...], categoryChanges: CC }`; `t_edit2_2024` with `maxEdits` 2; `t_noedit_2024` with no `editWindow`. Clocks: the submit at `2020-03-10T06:30:00.000Z`; `E_MID` `2020-04-10T06:30:00.000Z`; `E_BEFORE` `2020-04-07T23:59:59.999+05:30`; `E_AFTER` `2020-04-15T00:00:00.000+05:30`. After each change of the clock, log in again. The first number is the number that the API gives (expected `TE20000001`).

These tests are acceptance tests: the code of Tasks 1 to 8 is there. The red run is the run before the fixture and the helpers exist (see "TDD gaps").

- [ ] **Step 1: test (red).**
  - `edit-flow.spec.ts`
    - `TC-R1-22-74` (`V1280`): `MA` shows the links `Download the application` and `Edit the application` (href ends with `/drives/t_edit_2024/apply?section=edit`). On `WE`: the layout A parts (breadcrumb, 1 `h1` with the drive name, the strip, the side column); the `h2` `Edit your application` is focused; the text `You can edit your application 1 time. The edit window closes on 14 April 2020, 11:59 pm.`; exactly 4 inputs with a `name`. Change `Service years` to `5`, `Send OTP`, type the code, `Save changes`: the notice `Your changes are saved. We will send you a new application PDF.` has the focus; the page shows `5` for the service years and `You have used all your edits.`; exactly 1 `POST` to `.../application/edit`.
    - `TC-R1-22-75` (`V390`): the same flow; `document.documentElement.scrollWidth` is `390`; `findReflowProblems(390)` gives `[]`; the bounding box of each button and of the OTP field is at least 44 x 44.
    - `TC-R1-22-78`: `dblclick` on `Send OTP`: 1 `POST` to `.../edit/otp`. With the code typed, `dblclick` on `Save changes`: 1 `POST` to `.../application/edit`. Then `EV` by request shows `editsUsed` 1.
    - `TC-R1-22-79` (`t_edit2_2024`, 2 pages of 1 context): save in page A; in page B send a new OTP (the test moves the clock 61 s) and save: the notice `Your application changed in another window. We loaded the latest answers.` has the focus; page B shows the value of page A and `You can edit your application 1 more time.`
    - `TC-R1-22-81` (`/bn`, `V1280` and `V390`): change the organisation to `কলকাতা পুলিশ`, send the OTP, save. The heading, the 2 buttons, the state text and the saved text are the `bn` values of the new keys; the date text holds `১৪ এপ্রিল ২০২০`; the number is `TE20000001`; `EV` by request gives the stored value `কলকাতা পুলিশ`; `findReflowProblems(width)` gives `[]`.
    - `TC-R1-22-83` (keyboard only): each focused element has an outline of 3 px (the helper of the layout tests); after `Enter` on `Send OTP` the focus is on the OTP field; after a wrong code the focus is on the OTP field and the error shows; after the right code the focus is on the saved notice.
  - `edit-states.spec.ts`
    - `TC-R1-22-76`: (a) a wrong code: under the OTP field `The code is not correct or has expired. Check the SMS or send a new OTP.`; the field has `aria-invalid="true"` and the focus; the changed value stays. (b) the right code after the clock moves 600 s: the same text; `Send OTP` is enabled. (c) `E2` (born `1988-06-15`, service group `N`, category `OBC`) changes the category to `General` and saves with the right code: the notice `You cannot save this change. With it, you do not meet the rules of this recruitment.` has the focus; after a reload the category is `OBC`. No visible text matches `/\b[45]\d\d\b/` or holds `not_eligible` or `otp_invalid`.
    - `TC-R1-22-77`: (a) at `E_AFTER`: `The edit window closed on 14 April 2020, 11:59 pm.` (b) at `E_BEFORE`: `The edit window opens on 8 April 2020, 12:00 am.` (c) `t_noedit_2024`: the read-only application, no text of the keys `edit.left.*`, `edit.closed`, `edit.notOpen`. (d) after 1 edit: `You have used all your edits.` In each case on `WE`: 0 `input[name]`, no `Send OTP`. On `MA`: no `Edit the application` in (a), (b), (c); the link shows in (d) (P21).
    - `TC-R1-22-84`: a context with no cookie: `GET` `WE` with `maxRedirects: 0`: a `3xx` status and a `location` that starts with the log-in path and holds `returnTo`; the body holds no `TE20000001`, `RITWIK` or `Kolkata Police`.
    - `TC-R1-22-85`: with `page.on('console')`, `page.on('pageerror')` and `page.on('request')` from the start of the flows of TC-74 and TC-76: no message holds `RITWIK`, `MOUMITA`, `20 February 1996`, `9876620001`, `Kolkata Police`, an issued code or a token; each request URL has the portal origin, the API origin or the storage origin of the e2e world; no URL holds a code or a token.
  - `edit-axe.spec.ts`
    - `TC-R1-22-82`: `axeViolations` (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) gives `[]` on: `WE` before the OTP, `WE` with the OTP field, `WE` with the code error, `WE` after the save, the closed `WE`; in `light`, `dark`, `contrast`; `en` and `bn`; `V1280` and `V390`. Each page has 1 `h1` and 1 `main#main`; no heading level is skipped; the OTP field has `autocomplete="one-time-code"` and `inputmode="numeric"`. Time limit 90 s for each test; split the matrix over tests so that each test stays under the limit.
- [ ] **Step 2: run.** `pnpm --filter ./apps/portal exec playwright test --project=profile e2e/profile/drives/edit-flow.spec.ts e2e/profile/drives/edit-states.spec.ts e2e/profile/drives/edit-axe.spec.ts`. Expected: fails (the fixture `t_edit_2024` is not recorded in the e2e world).
- [ ] **Step 3: commit.** `test(red): TC-R1-22-74..79 -81..85 e2e of the edit screen`.
- [ ] **Step 4: code.** Write `edit-world.ts` (the fixture and the helpers). Correct the components only where a test shows a defect; each such change gets a unit test in `edit-form.test.tsx` first.
- [ ] **Step 5: run.** The command of step 2, 2 times. Expected: pass both times. Then the full `profile` project: the drive list tests still pass (the fixture adds no card at `T1`).
- [ ] **Step 6: commit.** `test(portal): e2e of the edit screen (R1-22)`.

## Task 10: source guards, documents and the full run

**Files:** `packages/repo-tests/src/edit-source.test.ts` (new); `README.md` (the list of drive migrations); the drive file document that describes `editWindow` (grep `editWindow` in `docs/`); `ROADMAP.md` (the row R1-22 only).

- [ ] **Step 1: test.** Write `packages/repo-tests/src/edit-source.test.ts` (these tests are guards; see "TDD gaps"):
  - `TC-R1-22-35 (static)`: the files `packages/application/src/edit.ts`, `apps/api/src/application/application-edit.service.ts`, `application-edit.dto.ts`, `packages/documents/src/jobs/edit-notice-job.ts` and `apps/portal/components/apply/edit/*` hold no `Math.random`, no `000000` and no `666666`. The edit service calls `requestOtp` and `verifyOtp` only on `this.runtime.otp`.
  - `TC-R1-22-42`: the same files and `application.store.ts` hold no payment state literal other than through `PAYMENT_STATES`, `paymentStateOf` and `feeAfterEdit` (follow the pattern of `zero-fee-source.test.ts`); `PAYMENT_STATES` is equal to `['pending', 'not_required', 'paid']`; the only caller of `updateEditedApplication` is the edit service and it gives the result of `feeAfterEdit`.
  - `TC-R1-22-88`: `git diff --name-status origin/main...HEAD` shows no changed or deleted file under `packages/db/migrations` (only the added `drive/0018_application_edit.sql`) and no change under `drives/`; the added lines of the diff of the test files hold no `test.skip`, `it.skip`, `describe.skip`, `.only(`. If the repository has a rule that a test does not call `git`, pin the SHA-256 of each existing migration file as `drives-unchanged.test.ts` pins the drive files.
  - `R1-22 L2`: `application-edit.service.ts` has exactly 2 log events (`application_edited`, `application_edit_refused`) and no log call gets `body`, `changes`, `values`, `plan`, `token` or `code` of the OTP.
- [ ] **Step 2: run.** `pnpm --filter ./packages/repo-tests exec vitest run src/edit-source.test.ts`. Expected: pass (guards). To show that each guard can fail, the builder adds 1 forbidden text in a scratch copy, sees the failure, and removes it; no commit of the bad text.
- [ ] **Step 3: commit.** `test: TC-R1-22-35 -42 -88 source guards of the edit`.
- [ ] **Step 4: documents.** In the drive file document: the keys `editWindow.fields` and `editWindow.categoryChanges`, the default (no `fields`: no edit), the refused fields, and the rule that the version of the application gives the window. In the operations document of the worker (where R1-17 describes the documents worker): the deploy note of Task 3. `README.md`: the migration `0018_application_edit`. `ROADMAP.md`: the state of the row R1-22 as `docs/process/delivery.md` says.
- [ ] **Step 5: full run.** `pnpm typecheck && pnpm lint && pnpm test`, the coverage run and the full e2e run of `docs/process/delivery.md`.
  - `TC-R1-22-88`: all pass; no test is deleted.
  - `TC-R1-22-89`: line coverage of each changed package is 80 % or more; `application-edit.service.ts`, `feeAfterEdit` (`payment.ts`), `edit.ts` and `edit-window.ts` are 95 % or more. If a file is lower, add tests for the lines that the report names; do not change a threshold.
- [ ] **Step 6: commit.** `docs: edit window keys, deploy note, roadmap row (R1-22)`.
- [ ] **Step 7: PR body.** It has: the open questions (each with its options and the recommendation, from this plan); the TDD gaps; each changed existing test (old and new assertion); the test-case edits (old -> new, from this plan); the new `bn` texts for the Bengali reader of the Board; the values of `E5` (TC-R1-22-39); the fake DLT template IDs; the deploy note; the design conflicts. The body ends with the 2 lines that the session rules give.

---

## Test case map

| Task | Test cases                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-22-01, -02, -03, -04, -05, -06                                                                                                        |
| 2    | TC-R1-22-40                                                                                                                                 |
| 3    | TC-R1-22-41 (direct update), -46 (rights), -88 (migration)                                                                                  |
| 5    | TC-R1-22-45, -46, -47, -48, -49, -51 (worker), -55, -56 (worker)                                                                            |
| 6    | TC-R1-22-07 to -39 (but not -40), -41, -43, -44, -45 (a), -46 (download), -50, -51, -52, -53, -54, -56, -57, -58, -59, -60, -61, -63 to -73 |
| 7    | TC-R1-22-80                                                                                                                                 |
| 8    | TC-R1-22-86, -87                                                                                                                            |
| 9    | TC-R1-22-74, -75, -76, -77, -78, -79, -81, -82, -83, -84, -85                                                                               |
| 10   | TC-R1-22-35 (static), -42, -88, -89                                                                                                         |
| none | TC-R1-22-62 (see "Design conflicts")                                                                                                        |

Task 4 owns no test case; it has the tests `R1-22 P16 a` and `R1-22 P19 b`. Each of the 89 IDs is in the table: 01 to 06 (Task 1); 07 to 39 (Task 6); 40 (Task 2); 41 (Tasks 3 and 6); 42 (Task 10); 43, 44 (Task 6); 45 to 49 (Tasks 5 and 6); 50 to 54 (Task 6); 55 (Task 5); 56 (Tasks 5 and 6); 57 to 61 (Task 6); 62 (none); 63 to 73 (Task 6); 74 to 79 (Task 9); 80 (Task 7); 81 to 85 (Task 9); 86, 87 (Task 8); 88 (Tasks 3 and 10); 89 (Task 10).

## TDD gaps

The PR body lists these. Each is a test that cannot be red before its code, or code that has no test of its own.

| Gap                                                                     | Why                                                                                                                                                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-22-01 (hash part), TC-R1-22-88                                    | Guards: they pass before and after. They fail only if a file of `drives/` or an old migration changes.                                                                 |
| TC-R1-22-13, TC-R1-22-21 (b)                                            | The R1-16 lock exists. The tests pass before the code; they pin that the edit does not open the old paths.                                                             |
| TC-R1-22-34 (c)                                                         | The OTP service does not touch the log-in lock. The assertion passes when the routes exist; no code makes it pass.                                                     |
| TC-R1-22-35 (static), TC-R1-22-42, `R1-22 L2`, TC-R1-22-67 (`401` part) | Source and route guards. Task 10 shows each guard fail 1 time with a scratch change.                                                                                   |
| TC-R1-22-41 (direct update), TC-R1-22-46 (rights)                       | The check and the rights are of `0012` and `0015`.                                                                                                                     |
| TC-R1-22-74 to -79, -81 to -85                                          | Acceptance tests after Tasks 1 to 8. Their red run fails for the missing fixture, not for missing product code. Component rules are red first in `edit-form.test.tsx`. |
| TC-R1-22-89                                                             | A coverage gate; it has no test of its own.                                                                                                                            |
| Migration `0018`                                                        | The 3 replaced functions are tested through their effects (Task 3), not by a text compare with `0003` and `0015`. The reviewer compares the function bodies by eye.    |
| `editedProfileValues` in the submitted view and the PDF                 | Tested through TC-R1-22-37 (view) and the PDF of an edited category (add 1 assertion to TC-R1-22-45: a category edit shows in the PDF text).                           |

### TDD gaps found in the build (not planned)

The item gate found these. The history is not rewritten (no rebase); the PR body lists them.

- TC-R1-22-59, -60, -61 (commit `65c7894`): the lock order and the guarded update of the save
  (`f2b39d5`, `d841347`) came before these tests, so they were green when committed. A scratch
  check (the version check turned off) makes TC-R1-22-59 fail, so the test does catch the fault.
- TC-R1-22-22, -44, -50, -52 to -54, -57, -58, -66 (commit `6210fba`): the save, the audit
  triggers of `0018` and `versionDrive` came first. Only TC-R1-22-56 was red.
- TC-R1-22-27 to -35 (commit `a5af023`): the OTP routes of the first save commit (`f2b39d5`) came
  before these tests.
- TC-R1-22-17, -36, -38, -39, -43, -51 (commit `955a158`): they passed before the code.
- TC-R1-22-68 (named test) and TC-R1-22-89 (coverage limits): added after the item gate; the
  checks of TC-R1-22-68 ran before in the helper `expectPlainError`.
- `R1-22 P22 g` to `j` (commit `442e267`): the portal API calls and the edit branch (`0f7c3af`)
  came first.
- The layout-effect fix of the OTP boxes (`2f90917`): its red test was the existing `P22 e`,
  which failed under load.
- TC-R1-22-67 (b) (the `404` of the methods that are not served): written after the code.
- Fix branch `r1-22-fixB` (P16 changed by owner answer Q5 (b)): the e2e changes of TC-R1-22-74 to
  -85 are in the red commit `cf75ad6`, but the e2e red run was not done (only the run after the
  code); the red of the HTTP code `email_required` (`7124472`) is a typecheck red; the static
  TC-R1-22-35 change was written after the code, then committed red against the old code.

## Open questions for the owner

Each default is in force until the owner answers. The lead agent puts the list in the PR body.

| No. | Question                                                                                                                     | Options                                                                                                                                                                                                         | Recommendation (default of this plan)                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Default edit count.                                                                                                          | (a) `maxEdits` stays required in the file (1 to 10) when `editWindow` is set; (b) a default of 1 in the code.                                                                                                   | (a). The 2024 files have 1. A default in the code is a rule in the code.                                                                        |
| Q2  | Fields that can change for the 2024 drive files.                                                                             | (a) none until a new version of each file lists `fields`; (b) the owner gives a legacy list and a new version of each file gets it (a corrigendum version, not a code default).                                 | (a) now; (b) when the Board gives the list. Then also the category pairs (`MST_CategoryAllowedEdit`).                                           |
| Q3  | Identity fields (date of birth, gender; name and father's name are not form fields).                                         | (a) never in an edit; (b) permitted, and the edit sends a new duplicate-check request.                                                                                                                          | (a). A change of identity goes through the support desk.                                                                                        |
| Q4  | Does an edit reset the staff scrutiny?                                                                                       | (a) no reset: scrutiny starts after the window and the freeze (design §9.5); (b) a reset of the decision of the application.                                                                                    | (a). Scrutiny is not built in release 1. R1-55/R1-56 approvals are of config versions, not of applications; an edit does not touch them.        |
| Q5  | OTP channel.                                                                                                                 | (a) SMS to the mobile of the account; (b) SMS and e-mail, both codes necessary.                                                                                                                                 | **Owner answer (b) of 2026-12-18** (P16).                                                                                                       |
| Q6  | Fee difference before R1-18.                                                                                                 | (a) a higher fee is refused (`fee_change_not_supported`), a lower fee of an unpaid application is written, a paid amount stays; (b) each change of the fee is refused.                                          | (a). `feeAfterEdit` is the hook for R1-18.                                                                                                      |
| Q7  | Held application.                                                                                                            | (a) refuse the edit; (b) permit it.                                                                                                                                                                             | (a).                                                                                                                                            |
| Q8  | Which version gives the window and the count.                                                                                | (a) the version of the application; (b) the current published version (a corrigendum that extends the window applies at once).                                                                                  | (a), with R1-54 as the way to move applications. With (b), `maxEdits` and `fields` can still be of the application version; the owner must say. |
| Q9  | DLT template IDs and the approved text of the OTP SMS (`application_edit`) and of the edit notice SMS (English and Bengali). | The Board registers the templates.                                                                                                                                                                              | The fake IDs stay until then. Production cannot send these SMS without the IDs.                                                                 |
| Q10 | Edit count on "My applications".                                                                                             | (a) the link shows while the window is open (the page says when no edit is left); (b) the summary gets the count (central `0030`, a new outbox key, worker-first deploy) and the link goes after the last edit. | (a) now; (b) as a follow-up item.                                                                                                               |
| Q11 | Category in the profile snapshot.                                                                                            | (a) the snapshot does not change; the application row holds the edited category and the view and the PDF show it; (b) the edit also writes a note in the snapshot.                                              | (a). Design §6.2: the snapshot is the copy of the profile at the submit.                                                                        |
| Q12 | A category that needs a certificate upload.                                                                                  | (a) the edit permits the change with no new upload (the certificate is checked at the document verification); (b) such a change is refused until the edit can take an upload.                                   | (a), as the legacy edit form (upload disabled). The owner must confirm.                                                                         |
| Q13 | "Edited on" line in the PDF.                                                                                                 | (a) no line now; (b) a new template version with the line (after R1-76).                                                                                                                                        | (a). **Answered (b), 2026-12-18**: see "Q13 answer (b), 2026-12-18" below.                                                                      |
| Q14 | Spaces at the start and the end of a text value.                                                                             | (a) as the R1-14 save (NFC, no trim); (b) trim in R1-14 and in the edit.                                                                                                                                        | (a). (b) is a change of R1-14.                                                                                                                  |

### Q13 answer (b), 2026-12-18

The owner chose (b). Decisions (TC-R1-22-92):

1. **New versions, same codes.** `application_pdf_standard` version 2 and `application_pdf_legacy`
   version 2 join `LIBRARY`. Version 1 of each code stays in `LIBRARY` with the same bytes (the
   pins of TC-R1-76-18 and the SHA-256 of the legacy texts in TC-R1-22-92 (e)). No drive file and
   no code of `@prb/drives` changes: a drive names a code, not a version.
2. **Which version applies.** The rule of R1-17 (`findTemplate`: the highest version of the code;
   TC-R1-17-15) does not change. So each drive gets version 2 for each new PDF, also the PDF of the
   submit. The rows and the objects made with version 1 stay; the sweep does not make them again.
   A row of version 2 has `template_version` 2 (design §12.2 rule 5).
3. **The PDF of the submit does not change.** Version 2 is version 1 plus 1 block of the list
   `edited`. The model of a PDF with `edit_no` 0 has no key `edited` (the model and its JSON are
   those of version 1), so the HTML of version 2 is the HTML of version 1 byte for byte. Only the
   template version in the source digest changes.
4. **The line.** The model gets `edited: [{ text }]` only when `edit_count` is more than 0 (an
   optional list field `edited` of `DOCUMENT_FIELDS.application_pdf`). The date is
   `application_edit.edited_at` of the edit number `edit_count`, read in the statement that reads
   the row (no new column, no change of `0018`). Standard: in the head, the new i18n key
   `pdf.form.editedOn` with `formatDate` of `@prb/ui` (calendar date in Asia/Kolkata, as the other
   dates of the PDF): `Edited on 10 April 2024`, `bn` draft `সংশোধনের তারিখ: ১০ এপ্রিল ২০২৪`. Legacy:
   fixed English (R1-76 L10, OQ-6) in the foot of each page, with the format of the submit time of
   the layout: `Edited on 10 Apr 2024 01:30:00`. The foot has a fixed place, so the fit of a page
   does not change.
5. **A missing edit record.** `edit_count` more than 0 and no `application_edit` row: the permanent
   error `edit_record_missing` (no PDF without its date). The edit service writes both in 1
   transaction, so this is a fault of the data.
6. **No value in a log.** The date goes only into the model and the HTML; the log lines and the
   audit values of the job do not change.

Existing assertions that change (the highest version is now 2): TC-R1-17-10, TC-R1-17-12,
TC-R1-17-15 (its test version becomes 3), TC-R1-17-28 (audit `templateVersion`), TC-R1-76-17,
TC-R1-76-32, TC-R1-76-33 (digest of version 2, the HTML pin `S_A1` stays), and TC-R1-76-18 (it
reads version 1 by its number, its pins stay). TC-R1-22-87 gets the new key.

### Owner answers of 2026-12-18 (lead review of #111)

- Q1 (a), Q2 (a), Q3 (a), Q4 (a), Q6 (a) with C1, Q7 (a), Q8 (a), Q10 (a) now, Q11 (a), Q14 (a),
  Q15 (a): the defaults of this plan stay.
- Q5 (b), a change: the edit needs 2 OTPs, 1 by SMS to the mobile of the account and 1 by e-mail
  to the e-mail of the account. Both codes are necessary before the save (decision P16 changes).
- Q9: the fake DLT template IDs stay until the Board registers the templates.
- Q12, a change: an edit that makes a document necessary by the document rules is refused with
  `409 document_needed`. The upload in the edit window is R1-85.
- Q13 (b), a change: version 2 of the application PDF templates prints "Edited on" on a PDF made
  after an edit (see "Q13 answer (b), 2026-12-18").
- Q16: follow-up R1-86. Q10 (b): follow-up R1-84.
- Q17: TC-R1-22-43 gets the case where the profile date of birth changes after the submit.
- C2 is accepted: TC-R1-22-62 moves to R1-54.
- The recorded TDD gaps are accepted. Each fix of the review has a `test(red)` commit first.
- Review fixes: the category pairs are deny by default (the loader refuses `category` in `fields`
  with no `categoryChanges`); the comment on the token order in the save; the candidate PDF
  download gives `pdf_not_ready` until the PDF of the last edit exists; the deploy checklist in
  the runbook; Enter before the OTP is sent is not silent; TC-R1-22-31, -35, -59, -60 and -61 are
  made exact.

## Design conflicts

| No. | Design section                               | Decision of the design                                                   | Problem                                                                                                                                                                                                                                                           | Proposal                                                                                                                                                                                                |
| --- | -------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | §8.6                                         | "If the fee is higher after an edit, the candidate pays the difference." | No payment exists (R1-18 is blocked; owner decision of 2026-12-15: no fee now). The edit cannot take a payment.                                                                                                                                                   | Until R1-18: refuse an edit that makes the fee higher (`409` `fee_change_not_supported`). R1-18 replaces the 2 refusals of `feeAfterEdit`. The design text does not change. The owner confirms with Q6. |
| C2  | §8.4 (corrigendum re-check) with TC-R1-22-62 | The re-check of a new version and an edit must not lose a change.        | No task can own TC-R1-22-62: on `main` the R1-29 re-check export reads a stored list; no job reads the application rows of a drive for a re-check, and R1-54 (apply a corrigendum to applications) is `todo`. There is no code path to run "during the re-check". | Move TC-R1-22-62 to R1-54. R1-54 then reads `application.edit_count` (the version) with each row; this plan gives it that column.                                                                       |

No other decision of the design is changed by this plan.
