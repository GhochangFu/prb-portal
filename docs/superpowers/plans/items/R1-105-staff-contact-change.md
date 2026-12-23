# R1-105 Staff change of a lost mobile number or e-mail address: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A PRB admin opens a request to change a lost mobile number, a lost e-mail address or both. The candidate confirms it in the portal with 2 codes. The old values get a warning. A request for both values waits 24 hours.

**Architecture:** A new central table `contact_request` changes its state only through SECURITY DEFINER functions. A new package `packages/contact-requests` holds the store, the rules, the masks and the parser. The admin group has the finder, the create, the list and the cancel. The candidate group has 2 public routes (codes, complete) and 2 session routes (read, refuse). A new paired code service in `packages/notify/src/otp` keeps 2 code hashes for each request in Redis. The console and the portal get new pages.

**Tech Stack:** TypeScript, NestJS, Kysely (`sql` tag only), PostgreSQL 16 (plpgsql), Redis 7 (Lua with `defineCommand`), BullMQ, Zod, Vitest, Testcontainers, Next.js, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §14, §16, §16.1, §18. The brief `R1-105-staff-contact-change.brief.md` (owner decisions of 2026-12-23) wins over §7. The test cases are in `R1-105-staff-contact-change.test-cases.md`: its section "Lead rulings" R1 to R9 wins over its readings.

## Global Constraints

- No dynamic SQL. Each statement uses parameters. No `sql.raw(`. No SQL text made with `+`.
- Only `packages/accounts` names `candidate_account` in TypeScript. Only `packages/staff` reads the staff tables. Only `packages/summary` reads `candidate_summary`. Only `packages/duplicates` reads `candidate_link`.
- Each endpoint checks the login and the permission on the server. Each staff route has exactly 1 access marker.
- Each data change runs in `withAudit` and writes 1 audit event (§14). No change with no record.
- Never log a mobile number, an e-mail address (also not masked), a code, a date of birth, a registration number of a public step, or a proof reference. A log line has only IDs, the event name, and `errorFields(error)`.
- No contact value, registration number or date of birth in a URL path or a query.
- A code comes from `generateOtpCode()`. The server never sends a code to a browser. A code has 6 digits, a life of 600 s, 5 tries for the set, and is valid 1 time.
- An error answer has only the error code and the request ID.
- All times come from the service clock (`runtime.now()`), never from the request and never from `now()` of PostgreSQL.
- The test name starts with the test case ID. The `test(red)` commit comes before the code commit. Commit and push after each step. Never push to `main`, never force-push, never merge.
- R1-97 runs in parallel (draft #127). Do not change its files, except in 1 own block where this plan says so.

## Review Focus

No line of the build plan Review Focus names R1-105. Review Focus 5 applies to the public steps: "the response does not show whether an account exists". Tasks 7 and 10 pin it with TC-R1-105-40 and TC-R1-105-41.

## Lead decisions

- **L1 Database.** Central migration `0031_contact_request.sql`. Check the next free number when `main` is merged in. State changes only in 4 SECURITY DEFINER functions with a fixed `search_path`, no dynamic SQL, the service clock as a parameter and fixed error names. The 24 hours and the 72 hours are constants in the functions. The end by time is computed at read time. There is no job.
- **L2 Trigger.** A trigger on `candidate_account` AFTER UPDATE OF `mobile`, `email` ends the waiting row as `invalid` / `value_changed`. `contact-change.service.ts` does not change.
- **L3 Redaction.** A new redaction list for `old_mobile`, `old_email`, `new_mobile`, `new_email`, `proof_reference`, in the migration and in `packages/db/src/audit-triggers.ts`.
- **L4 Package.** New package `packages/contact-requests` (`@prb/contact-requests`).
- **L5 Hold and link.** A hold is `applicationState === 'held'` in a row of `readCandidateApplications` of `@prb/summary`. A link is a non-empty `linkedAccountsOf` of `@prb/duplicates`. Both reads are in the transaction of the check.
- **L6 Codes.** Not the normal `OtpService`. A paired code service. A case with no account, a block or a wait runs the same SQL statements and Redis commands with a decoy key and random hashes. The code jobs go into the queue after the answer.
- **L7 Create.** Transaction 1 opens the request and writes the event. Then the warnings go into the queue. Then transaction 2 sets `warned_at`. A queue error ends the request as `invalid` / `notice_failed` and gives `503`. The message to the candidate goes last, best effort.
- **L8 Complete.** Take the pair in Redis. Then 1 transaction: locks, all checks again, `contact_request_complete`, `updateContact` for each lost value, the event `account.contact_change`, then `sessions.endAll` and `loginTrust.revokeAll` before the commit (fail closed), and again after the commit (best effort). The notices go after the commit.
- **L9 Recent second factor.** A Redis store with the key of the keyed hash of the session token. 300 s on the service clock. No change of the session Lua. The check is in the handler service, after `StaffGuard`.
- **L10 Permissions.** `candidate.contact_change` (`super_admin`, `prb_admin` built-in) and `candidate.contact_change_review` (`super_admin`). `helpdesk.search` does not change.
- **L11 Pages.** Console: `/contact-changes`, `/contact-changes/candidates/[candidateId]`, `/contact-changes/requests`. Portal: `/contact-request`, `/bn/contact-request`.
- **L12 R1-97.** The i18n JSON edit is in Task 16, after the merge of `main`.

## Planner decisions

- **P1.** `CONTACT_CHANGE_DAILY_LIMIT` (1 to 100, default 10) goes into `packages/staff/src/config.ts` (`StaffConfig.contactChangeDailyLimit`). `loadApiConfig` calls `loadStaffConfig` for the admin group, so `apps/api/src/config.ts` (an R1-97 file) does not change. The candidate group does not read the setting.
- **P2.** `apps/api/src/account/account.runtime.ts` (an R1-97 file) does not change. The candidate module makes the paired code service and the address limit as its own providers from `ACCOUNT_RUNTIME` (`redis`, `config.otp`, `now`).
- **P3.** `STAFF_RECENT_FACTOR_SECONDS` = 300 and the limits of reading 8 are constants in the code, not settings. The only new setting is P1.
- **P4.** The daily count does not include a row with `end_reason = 'notice_failed'`: no warning went out, and a queue failure must not use the limit of the staff member.
- **P5.** The limit "20 wrong pairs for 1 request" counts each take of a pair of the request. A right pair ends the request, so the result is the same.
- **P6.** The lock order is always: the row of `candidate_account`, then the row of `contact_request`.
- **P7.** The portal address in the messages is the fixed text `PORTAL_ADDRESS_TEXT` in `templates.ts` (a DLT text is fixed, and an SMS variable has at most 30 characters). Its value is a placeholder until the DLT registration (owner question OQ-A).
- **P8.** Console texts go into `apps/console/lib/messages.ts` (`CONTACT_TEXT`, English only). So the console pages need no i18n JSON and are complete before the merge of `main`.

**Owner decision (2026-12-23, after the start of the build).** SMS and e-mail messages are in English only. The Bengali texts of the portal pages stay. On the Bengali pages, the labels "This was not me" and "I have a contact change request" also show the English text in brackets, because the English messages name them.

**Lead check (2026-12-23).** The lead confirms P1 to P8. P4 replaces the words "each created request counts" of reading 9 for the rows `notice_failed` only (owner question OQ-B). The advisory lock number is 7270 (7268 and 7269 are in use). Task 3 needs the functions of Task 1 for its store tests, so Task 3 comes after Task 1. Tasks 2 and 4 run in parallel with them.

## File Structure

```
packages/db/migrations/central/0031_contact_request.sql        new
packages/db/src/audit-triggers.ts                              CONTACT_REQUEST_MIGRATION, new list
packages/staff/src/catalogue.ts, config.ts, store.ts           2 codes, 1 setting, staff names
packages/contact-requests/src/{index,rules,parse,mask,store,errors}.ts   new package
packages/notify/src/recipient.ts, templates.ts                 purpose, templates
packages/notify/src/otp/{pair.service,pair.scripts,pair.keys}.ts          new
apps/api/src/contact-request/admin/{contact-request-admin.module,finder.controller,finder.service,
    contact-request.controller,contact-request.service,review.service,contact-request.dto}.ts   new
apps/api/src/contact-request/candidate/{contact-request.module,public.controller,public.service,
    account.controller,account.service,contact-request.dto,address-limit.store,tokens}.ts       new
apps/api/src/staff/session/{recent-factor.store,second-factor.controller,second-factor.service}.ts  new
apps/api/src/staff/staff.runtime.ts, staff-core.module.ts, session/staff-login.service.ts       change
apps/api/src/helpdesk/helpdesk.service.ts                      history in the detail
apps/api/src/groups.ts                                         1 own block (R1-97 file)
apps/console/app/contact-changes/**, apps/console/lib/{contact-view,contact-api.server}.ts      new
apps/console/lib/{messages,form-token.server,navigation}.ts    change
apps/portal/app/contact-request/page.tsx, app/bn/contact-request/page.tsx                       new
apps/portal/components/account/contact-request-page.tsx, lib/contact-request-api.server.ts      new
apps/portal/components/account/log-in-page.tsx, app/dashboard/page.tsx (+ bn)                   change
packages/ui/i18n/{en,bn}.json, apps/portal/proxy.ts, lib/account-paths.ts                       Task 16 only
```

## Task order and shared files

Tasks 1 to 4 are independent and can run in parallel. Tasks 5 to 14 are the backend, in this order. Tasks 15 and 16 are the UI. Task 17 is the docs and the gate.

| Task | Subject                                   | Files shared with R1-97                                 |
| ---- | ----------------------------------------- | ------------------------------------------------------- |
| 1    | Migration, functions, redaction list      | none                                                    |
| 2    | Permissions and the daily limit setting   | `.env.example`, `README.md` (1 own block each)          |
| 3    | Package `@prb/contact-requests`           | none                                                    |
| 4    | Purpose, templates, paired code service   | none                                                    |
| 5    | Admin module and the finder               | `apps/api/src/groups.ts` (1 own block, the only edit)   |
| 6    | Create                                    | none                                                    |
| 7    | Public step: codes                        | none                                                    |
| 8    | Public step: complete                     | none                                                    |
| 9    | Invalid reasons and replace               | none                                                    |
| 10   | No signal, input rules, limits            | none                                                    |
| 11   | After the completion, readers             | none                                                    |
| 12   | List, cancel, "This was not me", helpdesk | none                                                    |
| 13   | Recent second factor                      | none                                                    |
| 14   | Audit, logs, errors, route tables         | none                                                    |
| 15   | Console pages                             | none                                                    |
| 16   | Merge of `main`, portal pages, i18n       | `packages/ui/i18n/{en,bn}.json`, `apps/portal/proxy.ts` |
| 17   | Docs and gate                             | `README.md`, `ROADMAP.md` (1 own block each)            |

## Test case owners

| Task | Test cases (`TC-R1-105-nn`)                    |
| ---- | ---------------------------------------------- |
| 1    | 70, 71, 72                                     |
| 2    | 01, 04                                         |
| 3    | 02, 03, 06                                     |
| 4    | 05                                             |
| 5    | 90                                             |
| 6    | 11, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25 |
| 7    | 33, 43                                         |
| 8    | 31, 34, 35, 36, 37, 38, 39, 44, 45, 46, 57, 58 |
| 9    | 24, 26, 27, 28, 29                             |
| 10   | 40, 41, 42, 49                                 |
| 11   | 47, 48, 73, 74                                 |
| 12   | 10, 12, 32, 50, 51, 52, 53, 54, 55, 56         |
| 13   | 14                                             |
| 14   | 08, 09, 60, 61, 62, 63, 64, 65                 |
| 15   | 80, 81, 84                                     |
| 16   | 07, 82, 83, 85, 86, 87, 88                     |
| 17   | none                                           |

Total: 78 cases, each in exactly 1 task.

Commands: `pnpm --filter ./<path> exec vitest run <file>` for 1 file, `pnpm --filter ./<path> test` for the package, `pnpm --filter ./apps/<app> test:e2e -- <spec>` for Playwright. Put each test file in the test folder that the package already uses.

---

### Task 1: Migration, functions and redaction list

**Files:** Create `packages/db/migrations/central/0031_contact_request.sql`. Modify `packages/db/src/audit-triggers.ts`. Test `packages/db/test/contact-request-migration.test.ts`, and the unit test that compares each list digest with its file.

**Interfaces (SQL):**

```sql
create table contact_request (
  id uuid not null, account_id uuid not null, lost text not null,
  old_mobile text not null, old_email text not null, new_mobile text, new_email text,
  proof_kind text not null, proof_reference text not null, reason text not null,
  state text not null, end_reason text,
  requested_by uuid not null, requested_at timestamptz not null,
  warned_at timestamptz, completable_from timestamptz, expires_at timestamptz not null,
  ended_at timestamptz, ended_by uuid, end_text text,
  constraint contact_request_pkey primary key (id),
  constraint contact_request_account_id_fkey foreign key (account_id) references candidate_account (id),
  constraint contact_request_requested_by_fkey foreign key (requested_by) references staff_account (id),
  constraint contact_request_ended_by_fkey foreign key (ended_by) references staff_account (id),
  constraint contact_request_lost_check check (lost in ('mobile', 'email', 'both')),
  constraint contact_request_new_mobile_check
    check ((lost in ('mobile', 'both')) = (new_mobile is not null) and new_mobile ~ '^[6-9][0-9]{9}$'),
  constraint contact_request_new_email_check
    check ((lost in ('email', 'both')) = (new_email is not null) and char_length(new_email) between 3 and 254),
  constraint contact_request_proof_check check (proof_kind ~ '^[a-z_]{1,40}$'
    and char_length(proof_reference) between 1 and 100 and char_length(reason) between 1 and 1000),
  constraint contact_request_state_check
    check (state in ('waiting', 'completed', 'cancelled', 'refused', 'expired', 'invalid')),
  constraint contact_request_end_check check ((state = 'waiting') = (ended_at is null)),
  constraint contact_request_end_reason_check check ((state = 'invalid') = (end_reason is not null)
    and end_reason in ('replaced', 'value_changed', 'value_taken', 'on_hold', 'linked', 'notice_failed')),
  constraint contact_request_cancel_check check (state <> 'cancelled'
    or (ended_by is not null and char_length(end_text) between 1 and 1000)),
  constraint contact_request_wait_check check ((warned_at is null) = (completable_from is null)
    and completable_from = warned_at
      + case lost when 'both' then interval '24 hours' else interval '0' end),
  constraint contact_request_expiry_check check (expires_at = requested_at + interval '72 hours')
);
create unique index contact_request_waiting_key on contact_request (account_id) where state = 'waiting';
create index contact_request_staff_day_idx on contact_request (requested_by, requested_at);
create index contact_request_list_idx on contact_request (requested_at desc, id);
```

Rights: `revoke all` on the table from `public`, `prb_app`, `prb_read` and each other login role of the earlier files (`prb_otp_dir`). `grant select on contact_request to prb_app`. `grant select (id, account_id, lost, proof_kind, state, end_reason, requested_by, requested_at, warned_at, completable_from, expires_at, ended_at, ended_by) on contact_request to prb_read`. For each function: `revoke all ... from public`, `grant execute ... to prb_app`.

Functions: `language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'`, no `execute`, each catalogue function with `pg_catalog.`. An error is `raise exception '<name>' using errcode = 'P0001'` with no value of a row.

| Function                                                                                                                                                                                                                                                      | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contact_request_open(p_id uuid, p_account_id uuid, p_lost text, p_new_mobile text, p_new_email text, p_proof_kind text, p_proof_reference text, p_reason text, p_requested_by uuid, p_replaces uuid, p_daily_limit integer, p_now timestamptz) returns void` | (1) `p_daily_limit` not 1 to 100: `contact_request_bad_input`. (2) No active `staff_account` row of `p_requested_by`: `contact_request_staff_not_found`. (3) `pg_advisory_xact_lock(7270, hashtext(p_requested_by::text))`. (4) `select mobile, email ... from candidate_account where id = p_account_id for update`; no row: `contact_request_candidate_not_found`. (5) Count the rows of `p_requested_by` with `requested_at` in the IST day of `p_now` (`date_trunc('day', p_now at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`, plus 1 day) and `end_reason is distinct from 'notice_failed'`; count >= limit: `contact_request_daily_limit`. (6) The `waiting` row of the account `for update`: when `p_now >= expires_at`, set `expired` with `ended_at = p_now`; else when `p_replaces` is its ID, set `invalid` / `replaced` with `ended_by = p_requested_by`; else `contact_request_open`. No waiting row and `p_replaces` not null: `contact_request_not_open`. (7) `p_lost = 'mobile'` and the stored e-mail is `''`: `contact_request_email_required`. (8) A new value equal to the stored value: `contact_request_bad_input`. (9) Insert with `old_mobile`, `old_email` from the locked row, `state` `waiting`, `expires_at = p_now + interval '72 hours'`. |
| `contact_request_warned(p_id uuid, p_now timestamptz) returns void`                                                                                                                                                                                           | Row `for update`, `waiting`, `warned_at` null, `p_now < expires_at`, else `contact_request_not_open`. Set `warned_at = p_now`, `completable_from = p_now + 24 hours` for `both`, else `p_now`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `contact_request_complete(p_id uuid, p_now timestamptz) returns void`                                                                                                                                                                                         | Read `account_id`; lock the `candidate_account` row, then the request row. Not `waiting`: `contact_request_not_open`. `warned_at` null: `contact_request_not_warned`. `p_now < completable_from`: `contact_request_too_early`. `p_now >= expires_at`: `contact_request_expired`. `old_mobile` or `old_email` not the stored value: `contact_request_value_changed`. Set `completed`, `ended_at = p_now`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `contact_request_end(p_id uuid, p_state text, p_end_reason text, p_ended_by uuid, p_end_text text, p_now timestamptz) returns void`                                                                                                                           | `p_state` in `cancelled`, `refused`, `invalid`, `expired`, else `contact_request_bad_input`. Row `for update`, `waiting`, else `contact_request_not_open`. At or after `expires_at`, only `expired` and `invalid` are permitted, else `contact_request_not_open`. `expired` before `expires_at`: `contact_request_bad_input`. `cancelled` needs an active staff row of `p_ended_by` (`contact_request_staff_not_found`) and a text of 1 to 1000 characters. `invalid` needs `p_end_reason` in `value_changed`, `value_taken`, `on_hold`, `linked`, `notice_failed`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `contact_request_account_changed() returns trigger`                                                                                                                                                                                                           | `create trigger contact_request_account_changed after update of mobile, email on candidate_account for each row when (old.mobile is distinct from new.mobile or old.email is distinct from new.email)`. It sets the `waiting` row of `new.id` to `invalid` / `value_changed` with `ended_at = greatest(new.updated_at, requested_at)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

No function takes `completable_from`, `expires_at` or `warned_at` as a parameter, and no function changes a new value, `requested_by` or a time after the insert.

`audit-triggers.ts`: `export const CONTACT_REQUEST_MIGRATION = '0031_contact_request'`; a list `CONTACT_REQUEST_LIST` = the columns of `STAFF_LIST` plus `['contact_request', 'old_mobile']`, `['contact_request', 'old_email']`, `['contact_request', 'new_mobile']`, `['contact_request', 'new_email']`, `['contact_request', 'proof_reference']`; add it to `REDACTION_LISTS`; `AUDIT_REDACTED_COLUMNS` = its columns. The migration replaces `audit_record_change()` and `audit_trigger_problems()` as `0009_staff_account.sql` does, with the new `values` list and the new digest (`auditFunctionDigest(auditRecordChangeSource(columns))`).

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-70`: with `RB` open, as `prb_app` each of `insert`, `update`, `delete`, `truncate` on `contact_request` gives SQLSTATE `42501`. Each function works inside `withAudit` and gives `audit_context_missing` (`42501`) outside it. As `prb_read` and as `prb_otp_dir`: `select old_mobile`, `old_email`, `new_mobile`, `new_email`, `proof_reference`, `reason`, `end_text` and each function give `42501`. `has_table_privilege('public', ...)` and `has_function_privilege('public', ...)` are false. For each of the 5 functions: `prosecdef` is true, `proconfig` has `search_path=public, pg_temp`, and `prosrc` has no `execute`.
  - `TC-R1-105-71`: a second `contact_request_open` for `A1` with no `p_replaces` gives `contact_request_open`. A direct `insert` of a second `waiting` row as the owner gives `23505` on `contact_request_waiting_key`. A direct `update` of an `RB` row to `completable_from = requested_at` as the owner gives `23514` (`contact_request_wait_check`). `contact_request_complete` before `completable_from` gives `contact_request_too_early`, at `expires_at` gives `contact_request_expired`, and for each end state gives `contact_request_not_open`. `contact_request_end` with `cancelled` and a null staff ID, and with a staff ID of no account, gives `contact_request_staff_not_found`. `pg_proc.proargnames` of the functions has no `p_completable_from`, `p_expires_at`, `p_warned_at`. No error message has a value of the row. Each failed call leaves the table equal.
  - `TC-R1-105-72`: on a database at `0030` with accounts, the runner passes, and the second run changes nothing. `audit_row`, `audit_truncate` and `audit_delete_guard` are on `contact_request`. `auditTriggerProblems(db)` gives `[]`. (The self-service part of this case is in the same test file of `apps/api`: `apps/api/test/contact-request-migration.test.ts`. A change with a token of the new value only gives `422` `verification_invalid`. With 2 tokens it gives `204`.)
- [ ] **Step 2: Run** `pnpm --filter ./packages/db test`. Expected: FAIL, the migration file and `CONTACT_REQUEST_MIGRATION` are missing.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-70, TC-R1-105-71, TC-R1-105-72`.
- [ ] **Step 4: Write the migration and the list.** Compute the digest with the unit test, and put the same value in the file and in the list.
- [ ] **Step 5: Run** `pnpm --filter ./packages/db test` and `pnpm --filter ./apps/api exec vitest run test/contact-request-migration.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(db): contact_request table with state functions (R1-105)`.

### Task 2: Permissions and the daily limit setting

**Files:** Modify `packages/staff/src/catalogue.ts`, `packages/staff/src/config.ts`, `.env.example` (1 own block), `README.md` (1 row in the staff settings table). Tests `packages/staff/test/contact-change-catalogue.unit.test.ts`, `apps/api/test/contact-request-config.test.ts`.

**Interfaces:**

```ts
// catalogue.ts, in PERMISSIONS
'candidate.contact_change': { scopes: ['all'], roles: ['super_admin', 'prb_admin'] },
'candidate.contact_change_review': { scopes: ['all'], roles: ['super_admin'] },
// PRB_ADMIN_PERMISSIONS gets 'candidate.contact_change' only.
// config.ts: CONTACT_CHANGE_DAILY_LIMIT: wholeNumber(1, 100, 10) -> StaffConfig.contactChangeDailyLimit: number
```

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-01`: `allows(role, grants, 'candidate.contact_change', { kind: 'all' })` is `true` only for `super_admin` and `prb_admin`. It is `false` for `prb_user` with no grant, `prb_user` with a grant of `helpdesk.search`, `vle_operator` and `boss`. `candidate.contact_change_review` is `true` only for `super_admin`. `checkGrant('prb_user', code, { driveCode: null, boardCode: null, venueCode: null })` is `permission_not_allowed`, and `checkGrant('prb_admin', code, ...)` is `role_takes_no_grants`, for both codes.
  - `TC-R1-105-04`: `loadApiConfig` with the admin environment and no new setting gives `staff.contactChangeDailyLimit === 10`. `1` and `100` load. `0`, `101`, empty, `-1`, `2.5`, `ten` each give `ConfigError` whose message has `CONTACT_CHANGE_DAILY_LIMIT` and not the value. `loadApiConfig` with the candidate environment and `CONTACT_CHANGE_DAILY_LIMIT=ten` loads (the group does not read it). No key of the staff schema, the candidate schema or `.env.example` matches `/WAIT|24_HOUR|86400/` for this item. `.env.example` and `README.md` have `CONTACT_CHANGE_DAILY_LIMIT` with "1 to 100. Default 10."
- [ ] **Step 2: Run** the 2 files. Expected: FAIL (`allows` gives `false`; `contactChangeDailyLimit` is `undefined`).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-01, TC-R1-105-04`.
- [ ] **Step 4: Write the code and the 2 doc blocks.**
- [ ] **Step 5: Run** `pnpm --filter ./packages/staff test` and the API file. Expected: PASS. Run the existing catalogue tests of R1-25: they must stay green (`helpdesk.search` did not change).
- [ ] **Step 6: Commit** `feat(staff): contact change permissions and daily limit setting (R1-105)`.

### Task 3: Package `@prb/contact-requests`

**Files:** Create `packages/contact-requests/{package.json,tsconfig.json,vitest.config.ts}` (copy the shape of `packages/duplicates`) and `src/{index,errors,rules,parse,mask,store}.ts`. Tests `test/{rules,parse,mask}.unit.test.ts`, `test/store.test.ts`.

**Interfaces:**

```ts
export type Lost = 'mobile' | 'email' | 'both';
export type RequestState =
  'waiting' | 'completed' | 'cancelled' | 'refused' | 'expired' | 'invalid';
export type EndReason =
  'replaced' | 'value_changed' | 'value_taken' | 'on_hold' | 'linked' | 'notice_failed';
export const PROOF_KINDS = ['madhyamik_admit'] as const; // placeholder list (owner Q1)
export const REQUEST_WAIT_SECONDS = 86400;
export const REQUEST_LIFE_SECONDS = 259200;
export const CONTACT_REQUEST_OBJECT_TYPE = 'contact_request';
export interface ContactRequest {
  id: string;
  accountId: string;
  lost: Lost;
  oldMobile: string;
  oldEmail: string;
  newMobile: string | null;
  newEmail: string | null;
  proofKind: string;
  proofReference: string;
  reason: string;
  state: RequestState;
  endReason: EndReason | null;
  requestedBy: string;
  requestedAt: Date;
  warnedAt: Date | null;
  completableFrom: Date | null;
  expiresAt: Date;
  endedAt: Date | null;
  endedBy: string | null;
  endText: string | null;
}
// rules.ts
export function completableFromOf(lost: Lost, warnedAt: Date): Date;
export function expiresAtOf(requestedAt: Date): Date;
export function stateAt(
  request: Pick<ContactRequest, 'state' | 'expiresAt'>,
  now: Date,
): RequestState; // waiting at or after expiresAt gives 'expired'
export function isOpen(request: Pick<ContactRequest, 'state' | 'expiresAt'>, now: Date): boolean;
export function canComplete(
  request: Pick<ContactRequest, 'state' | 'expiresAt' | 'warnedAt' | 'completableFrom'>,
  now: Date,
): boolean;
// parse.ts: strict Zod object. Throws ContactRequestInputError (message 'bad_request', no value).
export interface CreateInput {
  candidateId: string;
  lost: Lost;
  newMobile?: string;
  newEmail?: string;
  proofKind: (typeof PROOF_KINDS)[number];
  proofReference: string;
  reason: string;
  replaces?: string;
}
export function parseCreateBody(body: unknown): CreateInput;
// mask.ts
export function maskMobile(mobile: string): string; // '98XXXXX001'
export function maskEmail(email: string): string; // maskStaffEmail of @prb/staff
export function requestAuditValue(request: ContactRequest): {
  old: Record<string, string>;
  new: Record<string, string>;
};
// errors.ts
export type ContactRequestErrorCode =
  | 'bad_input'
  | 'staff_not_found'
  | 'candidate_not_found'
  | 'daily_limit'
  | 'open'
  | 'not_open'
  | 'email_required'
  | 'not_warned'
  | 'too_early'
  | 'expired'
  | 'value_changed';
export class ContactRequestError extends Error {
  readonly code: ContactRequestErrorCode;
}
// store.ts: each write is `select public.contact_request_<name>(...)` with parameters, inside withAudit.
// A P0001 error with the message 'contact_request_<code>' gives ContactRequestError(code). No other mapping.
export function openRequest(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountId: string;
    lost: Lost;
    newMobile?: string;
    newEmail?: string;
    proofKind: string;
    proofReference: string;
    reason: string;
    requestedBy: string;
    replaces?: string;
    dailyLimit: number;
    now: Date;
  },
): Promise<ContactRequest>;
export function markWarned(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<ContactRequest>;
export function completeRequest(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<ContactRequest>;
export function endRequest(
  trx: Transaction<unknown>,
  input: {
    id: string;
    state: 'cancelled' | 'refused' | 'invalid' | 'expired';
    endReason?: EndReason;
    endedBy?: string;
    endText?: string;
    now: Date;
  },
): Promise<void>;
export function findRequest(db: Db, id: string): Promise<ContactRequest | undefined>;
export function findWaitingOf(db: Db, accountId: string): Promise<ContactRequest | undefined>; // the stored state 'waiting'
export function requestsOf(db: Db, accountId: string): Promise<ContactRequest[]>; // newest first
export function listRequests(
  db: Db,
  filter: { open?: boolean; now: Date; after?: { requestedAt: Date; id: string }; limit: number },
): Promise<ContactRequest[]>;
```

`parseCreateBody` rules: `candidateId` a UUID; `newMobile` and `newEmail` through `normalizeRecipient` of `@prb/notify` (so `+91 98765 11111` gives `9876511111`, `New.A1@Example.TEST` gives `new.a1@example.test`, 254 characters pass, 255 fail, Bengali digits fail); `newMobile` necessary for `mobile` and `both` and refused for `email`; `newEmail` the same for `email`; `proofReference` 1 to 100 code points after trim; `reason` 1 to 1000 code points after trim (only spaces fail); `proofKind` in `PROOF_KINDS`; `replaces` an optional UUID; each other key fails.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-02`: each value of the test case. Valid: the bodies of `RM`, `RE`, `RB`, `+91 98765 11111`, `New.A1@Example.TEST`, 254 characters, a reference of 1 and of 100, a reason of 1, of 1000 and of 1000 × `আ`. Each other value (`5999999999`, 9 digits, 11 digits, empty, `৯৮৭৬৫১১১১১`, 255 characters, `a@@b.test`, `lost` `none`, `mobile` with `newEmail`, `both` with no `newEmail`, a reference of 0 and of 101, a reason of 0, of spaces and of 1001, `proofKind` `other_paper`, the keys `file`, `actorId`, `state`) throws `ContactRequestInputError`, and `String(error)` and `error.message` have no value of the body.
  - `TC-R1-105-03`: for a request at `T0` warned at `T0`: `canComplete` for `mobile` and `email` is `true` at `T0`, `T0+86399.999`, `T0+86400`, `T0+259199.999`. For `both` it is `false` at `T0` and `T0+86399.999`, and `true` at `T0+86400` and `T0+259199.999`. `isOpen` and `canComplete` are `false` for each kind at `T0+259200`. `canComplete` is `false` when `warnedAt` is null.
  - `TC-R1-105-06`: `requestAuditValue(RB)` gives old `98XXXXX001`, `a1***@example.test` and new `98XXXXX111`, `ne***@example.test`. `maskEmail('a@example.test')` is `a***@example.test`. `JSON.stringify` of each result has none of the secrets, has `proofKind`, and has no `proofReference`.
  - Store tests with no case ID (`R1-105 store: ...`): each function maps each error name of Task 1.
- [ ] **Step 2: Run** `pnpm --filter ./packages/contact-requests test`. Expected: FAIL, the modules are missing.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-02, TC-R1-105-03, TC-R1-105-06`.
- [ ] **Step 4: Write the package.** No file names `candidate_account`.
- [ ] **Step 5: Run** the package tests. Expected: PASS, line coverage 80 % or more.
- [ ] **Step 6: Commit** `feat(contact-requests): store, rules, masks and parser (R1-105)`.

### Task 4: Purpose, templates and the paired code service

**Files:** Modify `packages/notify/src/recipient.ts`, `templates.ts`, `index.ts`. Create `packages/notify/src/otp/pair.service.ts`, `pair.scripts.ts`, `pair.keys.ts`. Tests `packages/notify/test/contact-request-templates.unit.test.ts`, `test/pair-service.test.ts`.

**Interfaces:**

```ts
// recipient.ts: PURPOSES gets 'contact_request'. PUBLIC_PURPOSES does not change.
// templates.ts
export const PORTAL_ADDRESS_TEXT = 'prb.wb.gov.in'; // placeholder until the DLT registration (P7)
// pair.service.ts
export const PAIR_MAX_TRIES = 5;
export const PAIR_COOLDOWN_SECONDS = 60;
export const PAIR_ACCOUNT_CODES_LIMIT = 5;
export const PAIR_ACCOUNT_COMPLETE_LIMIT = 10;
export const PAIR_ACCOUNT_WINDOW_SECONDS = 3600;
export const PAIR_REQUEST_SETS_LIMIT = 10;
export const PAIR_REQUEST_TRIES_LIMIT = 20;
export interface PairTarget {
  requestId: string;
  mobile: string;
  email: string;
} // normal forms
export interface PairedCodeService {
  // target null: a decoy (random hashes, no job). The same script and the same key count for each case.
  issue(input: {
    key: string;
    accountKey: string;
    target: PairTarget | null;
  }): Promise<{ jobs: EnqueueInput[]; expiresAt: Date }>;
  // true only when both codes are right, the set is live, and this call removed it (1 time).
  take(input: {
    key: string;
    accountKey: string;
    target: PairTarget | null;
    mobileCode: string;
    emailCode: string;
  }): Promise<boolean>;
  clear(key: string): Promise<void>; // the set and its cooldown (an enqueue failure)
}
export function pairAccountKey(
  hmacKey: string,
  registrationNo: string,
  dateOfBirth: string,
): string; // HMAC of 'cr-account:<no>:<date>'
export function createPairedCodeService(deps: {
  redis: Redis;
  config: OtpConfig;
  now?: () => Date;
}): PairedCodeService;
```

Redis: all key names hold only `HMAC(otpHmacKey, ...)` in hex. The state is 1 hash `cr:pair:<h(key)>` with exactly `mobileHash`, `emailHash`, `expiresAt`, `tries`. Other keys: `cr:cool:<h(key)>`, `cr:sets:<h(key)>` and `cr:tries:<h(key)>` (life 259200 s + 60 s), `cr:acct:codes:<accountKey>:<window>`, `cr:acct:complete:<accountKey>:<window>`. A code hash is `otpHash(hmacKey, { purpose: 'contact_request', channel, recipient: requestId + ':' + recipient, code })`. 3 Lua scripts with `defineCommand`: `crPairIssue` (5 keys: account limit, cooldown, sets limit, then write the set and replace the old set), `crPairTake` (3 keys: account limit, request tries limit, life, `tries < 5`, then `tries + 1`, returns the 2 stored hashes), `crPairFinish` (1 key: delete only when the 2 hashes are still the stored hashes). `take` always computes and compares both hashes with `otpHashMatches` before it uses a result. A decoy `issue` stores `randomBytes(32)` hashes. `issue` returns the jobs `otp_contact_request_sms` and `otp_contact_request_email` with `variables: { code }`, `purpose: 'contact_request'` and `expiresAt`. It does not call the notifier.

Templates (each SMS with its own DLT ID from `1007000000000000021` up, header `WBPRBT`; English only, owner decision of 2026-12-23):

| Code                                                                  | Channel | Variables                | Text rule                                                                                                                             |
| --------------------------------------------------------------------- | ------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `otp_contact_request_sms`, `otp_contact_request_email`                | both    | `code`                   | `smsOtp` / `emailOtp` with "a staff change of your WBPRB contact details". English only.                                              |
| `contact_request_warning_sms_en`                                      | sms     | none                     | A change of the contact details was requested. If it was not you: log in and select "This was not me", or contact the WBPRB helpdesk. |
| `contact_request_warning_email`                                       | email   | none                     | The same text.                                                                                                                        |
| `contact_request_message_sms_en`                                      | sms     | none                     | Open `PORTAL_ADDRESS_TEXT`, select "I have a contact change request".                                                                 |
| `contact_request_message_wait_sms_en`                                 | sms     | `completableFrom`        | The same, and "from {#var#}" (for example `29 Dec 2026, 12:00 IST`, 22 characters).                                                   |
| `contact_request_message_email`, `contact_request_message_wait_email` | email   | none / `completableFrom` | The same texts.                                                                                                                       |
| `contact_request_done_sms_en`, `contact_request_done_email`           | both    | none                     | The contact details were changed. If it was not you, contact the WBPRB helpdesk.                                                      |

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-05`: `validateTemplates(TEMPLATES)` passes. Each new SMS template has a DLT ID that matches `/^[0-9]{19}$/` and that no other template has. No template of this item has a Bengali code point, and no code ends with `_bn`. The warning text has `This was not me` and `helpdesk`. The rendered message has `PORTAL_ADDRESS_TEXT`; the wait form rendered with `29 Dec 2026, 12:00 IST` has that text. No rendered warning or message matches `/[0-9]{6}/`, `/[?&=]/`, a UUID pattern, `/[6-9][0-9]{9}/` or `/@/`.
  - Service tests with no case ID (`R1-105 pair: ...`): the cooldown (59 s refused, 60 s new set), the life (599.999 s right, 600 s refused), 5 tries, 1 use, 2 parallel takes give 1 `true`, a decoy never gives `true`, the 6th `issue` in 3600 s gives no job, the 11th set and the 21st take of 1 key are refused, a code of another request, of the other channel, of `contact_change` and of `password_reset` gives `false`, `dumpRedis` has no code and no recipient.
- [ ] **Step 2: Run** `pnpm --filter ./packages/notify test`. Expected: FAIL (`unknown_template`, missing module).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-05`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** the package tests. Expected: PASS. Run the tests of `apps/otp`: `contact_request` is not a public purpose.
- [ ] **Step 6: Commit** `feat(notify): contact request templates and paired code service (R1-105)`.

### Task 5: Admin module and the finder (ruling R1)

**Files:** Create `apps/api/src/contact-request/admin/{contact-request-admin.module,finder.controller,finder.service}.ts` and an empty `apps/api/src/contact-request/candidate/contact-request.module.ts`. Modify `apps/api/src/groups.ts`: 1 own block with the 2 imports and the 2 list entries (`ContactRequestModule` in `candidate`, `ContactRequestAdminModule` in `admin`). This is the only edit of `groups.ts` in the item. Test `apps/api/test/contact-request-finder.test.ts`.

**Interfaces:**

```ts
// POST /admin/v1/contact-requests/find    @RequirePermission('candidate.contact_change', { kind: 'all' })  @HttpCode(200)
// body: the body of the helpdesk search without the kind application_no; strict; a query parameter gives 400.
// answer: { items: { candidateId, registrationNo, name, dateOfBirth, mobile, email }[]; more: boolean }  (masked; at most HELPDESK_MAX_RESULTS = 20)
// GET /admin/v1/contact-requests/candidates/:candidateId   same permission; ParseUUIDPipe (400)
// answer: { candidateId, registrationNo, name, dateOfBirth, mobile, email, hasEmail: boolean,
//   requests: { id, lost, state, endReason, requestedAt, completableFrom, expiresAt, endedAt, requestedByName }[],
//   closingDrives: { driveCode, name, closesAt }[] }
```

Use `normalizeRegistrationNo`, `normalizeMobile`, `normalizeEmail`, `checkNameDob` of `apps/api/src/helpdesk/search-input.ts` and `findAccountContacts` of `@prb/accounts` (`by: 'registrationNo' | 'mobile' | 'email' | 'dateOfBirth'`). The finder has no drive scope and reads no profile and no file. `state` in an answer is `stateAt(request, now)`. `closingDrives` are the drives where the candidate has a row of `readCandidateApplications` and where the application end is after now and before now + 86400 s. Read the drive end with the reader that `apps/api/src/drives/drive-list.service.ts` uses: find its exact signature in the code before the test is written. Staff names come from `@prb/staff`: if `store.ts` has no read of names by a list of IDs, add `findStaffNames(db: Db, ids: readonly string[]): Promise<Map<string, string>>`. Each `200` is in `withAudit` with the event `contact_request.find` (`newValue: { kind, candidateIds, more }`, no search text) or `contact_request.candidate_read` (`objectId` = the candidate ID).

- [ ] **Step 1: Write the failing test.** `TC-R1-105-90`: `PA1` finds `A1` by `WBPRB26R0000001`, `9876500001`, `a1@example.test`, and `ANANYA MONDAL` with `2003-08-14`. Each answer is `200` with 1 item whose keys are exactly `candidateId`, `registrationNo`, `name`, `dateOfBirth`, `mobile` (`98XXXXX001`), `email` (`a1***@example.test`). The kind `application_no`, an unknown key and `?x=1` give `400`. The page of `A1` has no key `profile`, `applications`, `files`, `applicationNo`, and its JSON has no `9876500001` and no `a1@example.test`. An unknown UUID gives `404` `candidate_not_found`. `abc` gives `400`. `PU1` gets `403` `forbidden` for each request. Each `200` adds exactly 1 `audit_event` row, with the IDs found, and its JSON has no search text.
- [ ] **Step 2: Run** `pnpm --filter ./apps/api exec vitest run test/contact-request-finder.test.ts`. Expected: FAIL with `404` (no route).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-90`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** the file, then `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): contact change finder for PRB admin (R1-105)`.

### Task 6: Create

**Files:** Create `apps/api/src/contact-request/admin/{contact-request.controller,contact-request.service,contact-request.dto}.ts`. Tests `apps/api/test/contact-request-create.test.ts`, `contact-request-create-limit.test.ts`, `contact-request-create-notices.test.ts`.

**Interfaces:**

```ts
// POST /admin/v1/contact-requests   @RequirePermission('candidate.contact_change', { kind: 'all' })  @HttpCode(201)
// body: parseCreateBody(body) of @prb/contact-requests (the handler takes the raw body object; ContactRequestInputError gives 400)
// answer: { id: string; state: 'waiting'; completableFrom: string; expiresAt: string }   (ISO 8601; no contact value)
create(call: { actor: StaffAccount; auditOf: (action: AuditAction) => AuditContext; requestId: string | null }, input: CreateInput): Promise<CreateAnswer>;
```

Steps of `create` (L7):

1. Transaction 1, `withAudit(db, auditOf({ action: 'contact_request.create', objectType: CONTACT_REQUEST_OBJECT_TYPE, objectId: id, reason: input.reason, newValue }))`. `id` is `randomUUID()` made before. `newValue` is `{ candidateId, lost, proofKind, ...requestAuditValue, replaces }`: masked values, no proof reference.
   1. `findAccountContacts(trx, { by: 'id', id })`; none: `404` `candidate_not_found`.
   2. A new value equal to the present value: `400`. `accountHasMobile(trx, newMobile)` or `accountHasEmail(trx, newEmail)`: `409` `account_exists` with `{ field: 'mobile' | 'email' }`.
   3. `readCandidateApplications(trx, id)` has `applicationState === 'held'`: `409` `account_on_hold`. `linkedAccountsOf(trx, id).length > 0`: `409` `account_linked`.
   4. `openRequest(trx, { ..., dailyLimit: runtime.config.contactChangeDailyLimit, now })`. Map `ContactRequestError`: `open` gives `409` `request_open`; `not_open` gives `409` `request_not_open`; `daily_limit` gives `429` `daily_limit_reached` with `retryAfterSeconds = ceil((endOfIstDay(now) - now) / 1000)`, at least 1 (`endOfIstDay` of `@prb/audit`); `email_required` gives `409` `email_required`; `candidate_not_found` gives `404`; `bad_input` gives `400`.
2. Warnings with `runtime.notifier.enqueue` (not `sendNotices`): `contact_request_warning_sms_en` to `oldMobile`, and `contact_request_warning_email` to `oldEmail` when it is not `''`. Purpose `contact_request_warning`.
3. An enqueue error: transaction with the event `contact_request.invalidate` and `endRequest(trx, { state: 'invalid', endReason: 'notice_failed' })`, 1 log line `contact_request_notice_failed` (the request ID, `errorFields`), then `503` `notice_failed`.
4. Transaction 2, `withAudit` with the action `contact_request.warn`: `markWarned(trx, id, now)`.
5. `sendNotices` (best effort) with the message to the candidate: `contact_request_message_*` or `contact_request_message_wait_*` with `completableFrom` in the form `29 Dec 2026, 12:00 IST`; the SMS to `newMobile` and the e-mail to `newEmail`, each when the request has it.
6. 1 log line `contact_request_created` with the request ID, the candidate ID, the staff ID and `lost`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-11`: `PU1` gets `403` `forbidden`; `VO1` gets `401`; `PA1` with `password_must_change` gets `403` `password_change_required`; `Origin: https://evil.example` gets `403`. In these 4 cases the table has 0 rows, and there is no new audit row and no job. `PA1` and `SA1` get `201`.
  - `TC-R1-105-13`: after `SA1` disables `PA1`, the old cookie gives `401`. After a role change to `prb_user`, it gives `403` `forbidden`. 0 rows.
  - `TC-R1-105-15`: `RM`, `RE`, `RB` each give `201`, `state` `waiting`, `expiresAt` = `T0+259200`. `completableFrom` = `T0` for `RM` and `RE`, `T0+86400` for `RB`. The row has `requested_by` = the ID of `PA1`, the old and new values, `proof_kind`, the reference and the reason. `candidate_account` is equal. The answer keys are exactly `id`, `state`, `completableFrom`, `expiresAt`.
  - `TC-R1-105-16`: `newMobile` `9876500002`, `newEmail` `A2@EXAMPLE.TEST`, and `both` with `N1` and `a2@example.test` each give `409` `account_exists` with the field name and no ID of `A2`. The present number of `A1` gives `400`. An unknown `candidateId` gives `404` `candidate_not_found`. `' or 1=1--` gives `400`. 0 rows, no job.
  - `TC-R1-105-17`: (a) a summary row with `held` gives `409` `account_on_hold`; (c) an active link gives `409` `account_linked`; (b) hold released, (d) link removed, (e) an `open` queue entry with no link: `201`.
  - `TC-R1-105-18`: after 10 requests of `PA1` on 28 Dec IST (2 `cancelled`), the create at `2026-12-28T18:29:59.999Z` gives `429` `daily_limit_reached` with `Retry-After: 1`, no row and no job. `PA2` at the same time gets `201`. `PA1` at `2026-12-28T18:30:00.000Z` gets `201`. In the second run (9 requests, 1 `409`, 1 `400`) the create gives `201`.
  - `TC-R1-105-19`: 5 parallel creates from 2 sessions with 9 rows before, 20 runs: exactly 1 `201` and 4 `429` each run, and 10 rows of `PA1` for the day. After `FLUSHALL` and a new sign-in, 1 more create gives `429`.
  - `TC-R1-105-20`: in each of the 3 runs the jobs for `9876500001` (SMS) and `a1@example.test` (e-mail) are in the queue when the `201` arrives. The message goes to `N1` (`RM`), `E1` (`RE`), `N1` and `E1` (`RB`). No job of the create has a template `otp_*`. No warning has a new value as recipient or in its variables.
  - `TC-R1-105-21`: with 1 refused warning e-mail job, the create gives `503` `notice_failed`, the row is `invalid` / `notice_failed`, and the log line has no recipient. With a hook that stops the process after transaction 1, the row has `warned_at` null, and `contact_request_complete` at `T0+86400` gives `contact_request_not_warned`. A second create gives `201` with `completableFrom` = its own time + 86400 s. (Task 7 adds to this file the check that codes send nothing for the 2 rows.)
  - `TC-R1-105-22`: for `A4` (e-mail `''`), `lost` `mobile` gives `409` `email_required`. `both` gives `201`, the SMS warning is in the queue, no job has an empty recipient, and `completableFrom` is `T0+86400`.
  - `TC-R1-105-23`: for `A3` with `both`, after the worker `W` runs: the fake SMS sender has 1 warning for `9876500003`; the fake e-mail sender has 1 warning e-mail; the new values each have 1 message with `29 Dec 2026, 12:00 IST`; each `notification_log.recipient_masked` is masked.
  - `TC-R1-105-25`: `PA1` and `PA2` create at the same time, 20 runs: the table has exactly 1 `waiting` row of `A1`; the other answer is `409` `request_open`; no answer is `500`.
- [ ] **Step 2: Run** the 3 files. Expected: FAIL with `404` (no route).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-11, -13, -15, -16, -17, -18, -19, -20, -21, -22, -23, -25`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): create a contact change request (R1-105)`.

### Task 7: Public step: codes

**Files:** Fill `apps/api/src/contact-request/candidate/contact-request.module.ts`. Create `public.controller.ts`, `public.service.ts`, `contact-request.dto.ts`, `address-limit.store.ts`, `tokens.ts`. Test `apps/api/test/contact-request-codes.test.ts`.

**Interfaces:**

```ts
// tokens.ts
export const CONTACT_PAIR_CODES = Symbol('CONTACT_PAIR_CODES');     // PairedCodeService, useFactory from ACCOUNT_RUNTIME
export const CONTACT_ADDRESS_LIMIT = Symbol('CONTACT_ADDRESS_LIMIT');
// address-limit.store.ts: 30 requests in 600 s for 1 address on the 2 public routes together
export interface AddressLimit { take(ip: string): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> }
// POST /candidate/v1/contact-request/codes   @Public()  @HttpCode(202)
// body (strict class-validator DTO): { registrationNo: string; dateOfBirth: string; botCheck?: unknown }
// answer always: { status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 }
codes(input: { registrationNo: string; dateOfBirth: string }, req: Request, res: Response): Promise<Accepted>;
```

Order in `codes`: (1) `addressLimit.take(ip)`: refused gives `429` `too_many_requests` with `retryAfterSeconds`. (2) The form rules: the registration number through the rule of `parseLogin` of `@prb/accounts` (small letters become capital letters; a mobile number is refused) and a real date `YYYY-MM-DD`; else `400`, with no read of an account. (3) `enforceBotCheck(runtime, logger, req, res, 'otp_request', body.botCheck)`. (4) The SQL statements, always all of them: `findAccountByLogin`; `findWaitingOf(db, accountId ?? DECOY_UUID)`; `readCandidateApplications(db, same ID)`; `linkedAccountsOf(db, same ID)`. `DECOY_UUID` is a fixed UUID that no account has. (5) The target is real only when the account exists, the date of birth is equal, the request is `waiting`, `canComplete(request, now)` is true, there is no `held` row and no link. Else the target is `null` and the key is `'decoy:' + accountKey`. The real key is the request ID. (6) `pairs.issue(...)`. (7) Give the answer. After the answer (`setImmediate`), enqueue the jobs with `runtime.notifier.enqueue`; an error gives 1 log line `contact_request_code_enqueue_failed` (`errorFields`, the request ID of the HTTP request) and `pairs.clear(key)`.

The SMS code goes to `request.newMobile ?? account.mobile`, the e-mail code to `request.newEmail ?? account.email`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-33`: with `RB`, codes at `T0` and `T0+86399.999` give `202` `ACC`, no job with a template `otp_*`, and no key `cr:pair:*` for the request ID. At `T0+86400` the answer is `202` `ACC` and 2 code jobs go to `N1` and `E1`.
  - `TC-R1-105-43`: with `BOT_CHECK_IP_FREE=1`, the second request with no solution gives `428` `bot_check_required` for `A1` and for `WBPRB26R0000099`, and no code. The right solution gives `202`. The same solution again gives `428`. In the second run, 30 requests from 1 address with 30 registration numbers pass, and the 31st gives `429` with `Retry-After`, for a real and for an unknown number. Another address and the next window give `202`.
  - Add to `contact-request-create-notices.test.ts` (TC-R1-105-21): codes for the `notice_failed` row and for the row with `warned_at` null send no code.
- [ ] **Step 2: Run** the file. Expected: FAIL with `404`.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-33, TC-R1-105-43`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): codes for a contact change request (R1-105)`.

### Task 8: Public step: complete

**Files:** Modify `public.controller.ts`, `public.service.ts`, `contact-request.dto.ts`. Tests `apps/api/test/contact-request-complete.test.ts`, `contact-request-complete-codes.test.ts`, `contact-request-complete-races.test.ts`.

**Interfaces:**

```ts
// POST /candidate/v1/contact-request/complete   @Public()  @HttpCode(204)
// body (strict): { registrationNo: string; dateOfBirth: string; mobileCode: string; emailCode: string }  (each code /^[0-9]{6}$/)
// 204 with no Set-Cookie, or 422 otp_invalid
complete(input: CompleteInput, req: Request): Promise<void>;
```

Order: steps (1), (2) and (4) of Task 7 (no bot check); then `pairs.take(...)` with the real target or `null`; `false` gives `422` `otp_invalid`. With `true`, make the context before the transaction: `anonymousAuditContextOf(req, { action: 'account.contact_change', objectType: ACCOUNT_OBJECT_TYPE, objectId: account.id, oldValue, newValue })`, where the values are the masked values of `requestAuditValue` and `newValue` also has `requestId` and `requestedBy`. Then `withAudit(db, context, async (trx) => { ... })`:

1. `completeRequest(trx, request.id, now)` (it locks the account row, then the request row). `ContactRequestError` gives `422`.
2. The hold check and the link check again in `trx`. A hit throws an inner error with the reason `on_hold` or `linked`.
3. For `mobile` and `both`: `updateContact(trx, { id, channel: 'sms', oldValue: request.oldMobile, newValue: request.newMobile, now })`. For `email` and `both`: the same with `'email'`. `false` throws `value_changed`. `AccountConflictError` throws `value_taken`.
4. `await runtime.sessions.endAll(account.id)` and `await runtime.loginTrust.revokeAll(account.id)`. An error rolls back (fail closed).

After the commit: `endAll` and `revokeAll` again (an error gives 1 log line only), then `sendNotices` with `contact_request_done_sms_en` to each old and each present mobile number, and `contact_request_done_email` to each old and each present e-mail address that is not `''` (each recipient 1 time), then the log line `contact_request_completed` (request ID, account ID). An error that is not an `HttpException` gives 1 log line `contact_request_failed` and `500`. Task 9 adds the second transaction for the inner errors; in this task they give `422`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-31`: codes give `202` `ACC`. The SMS code goes to `N1`, `9876500001`, `N1`, and the e-mail code to `a1@example.test`, `E1`, `E1`, for `RM`, `RE`, `RB`. The complete gives `204` and no `Set-Cookie`. The account has (`N1`, old address), (old number, `E1`), (`N1`, `E1`). The state is `completed`. No code job has a lost value as recipient.
  - `TC-R1-105-34`: with a right set written into the state by the test, the complete at `T0+86399.999` gives `422` `otp_invalid` and nothing changes; at `T0+86400` it gives `204`. A direct call of `contact_request_complete` at `T0+86399.999` gives `contact_request_too_early`.
  - `TC-R1-105-35`: `RM` codes and complete at `T0+1` give `204`. For `RB` at `T0+1`, a `Date` header of `T0+90000` changes nothing (no code job), and the body key `now` gives `400`.
  - `TC-R1-105-36`: (a) codes at `T0+259140`, complete at `T0+259199.999`: `204`. (b) complete at `T0+259200`: `422`, nothing changes. (c) codes at `T0+259200`: `202`, no code. (d) a create at `T0+259200` gives `201`, and the old row is `expired`, not `invalid`. No worker job ran. (Task 12 adds the list check `expired` to this case file.)
  - `TC-R1-105-37`: (a) `T0+599.999`: `204`. (b) `T0+600`: `422` `otp_invalid`. (c) codes at `T0+59`: `202` and no new job; at `T0+60`: `202` and a new set; the first set gives `422`, the last set gives `204`.
  - `TC-R1-105-38`: (a) 4 wrong pairs then the right pair: `204`. (b) 5 wrong pairs then the right pair: `422`. (c) the same pair after a `204`: `422`, 1 event `account.contact_change`, no second notice. (d) a right SMS code with a wrong e-mail code, and the opposite: 2 answers `422` whose bodies are equal except `requestId`; nothing changes.
  - `TC-R1-105-39`: complete `A1` with the codes of `A2`, with the 2 codes in the other fields, with the code of the self-service change to `N1`, with the code of the password reset, and with the codes of a replaced request: each `422`. A code of `RM` in the self-service verify gives `422` `otp_invalid`. No account changes.
  - `TC-R1-105-44`: after the complete, each of the 2 sessions of `A1` gives `401`, and no trust of `A1` passes an account lock, for `RM`, `RE` and `RB`. The session and the trust of `A2` work.
  - `TC-R1-105-45`: with a hook that fails (a) the second `updateContact`, (b) the insert of the audit event, (c) `sessions.endAll`: `500` `internal_error` with only the code and the request ID; both values are the old values; the state is `waiting`; there is no event `account.contact_change`. A retry with new codes gives `204`.
  - `TC-R1-105-46`: the notice jobs go to each old value, each new value and the value that did not change; no notice text has a contact value. With a queue that fails after the commit: `204`, the change stays, and there is 1 log line `notice_enqueue_failed` with no recipient for each notice.
  - `TC-R1-105-57`: the same complete 2 times at the same time, 20 runs: 1 `204` and 1 `422`, 1 event, 1 set of notices, `updated_at` changes 1 time.
  - `TC-R1-105-58`: with a hook that stops a log-in of `A1` after the password check, the complete gives `204`, and the log-in then gives `401` and makes no session.
- [ ] **Step 2: Run** the 3 files. Expected: FAIL with `404`.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-31, -34, -35, -36, -37, -38, -39, -44, -45, -46, -57, -58`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): complete a contact change request with 2 codes (R1-105)`.

### Task 9: Invalid reasons and replace

**Files:** Modify `public.service.ts`. Test `apps/api/test/contact-request-invalid.test.ts`.

**Interface:** After the rollback of an inner error `on_hold`, `linked`, `value_taken` or `value_changed`, a second `withAudit` with `anonymousAuditContextOf(req, { action: 'contact_request.invalidate', objectType: CONTACT_REQUEST_OBJECT_TYPE, objectId: request.id, newValue: { reason } })` calls `endRequest(trx, { id, state: 'invalid', endReason: reason, now })`. `ContactRequestError('not_open')` there is ignored (another step ended the request). The answer is always `422` `otp_invalid`. An end `replaced` or `value_changed` by the function or the trigger has no own event (ruling R9).

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-24`: at `T0+80000`, `PA2` creates with no `replaces`: `409` `request_open`, nothing changes. With `replaces` = the ID of `RB`: `201`, and `RB` is `invalid` / `replaced`. Codes at `T0+86400` send nothing. At `T0+166400` the codes go to `9876522222` and `E1`, and the complete gives `204` with those values. New warning jobs exist for `RB2`.
  - `TC-R1-105-26`: (a) a self-service change of the mobile number and (b) of the e-mail address: `RM` is `invalid` / `value_changed`, and the `audit_change` row of `contact_request` has the `request_id` of the self-service request. (c) After a direct SQL update of `mobile`, `RM` is `invalid` / `value_changed`. Each complete with the right codes gives `422` `otp_invalid`, and the account keeps the value of the other change.
  - `TC-R1-105-27`: the complete and a self-service change to `9876533333` at the same time, 20 runs: exactly 1 changes the row; the loser gets `422` or `401`; the stored number is the number of the winner; there is 1 event `account.contact_change`; when the self-service change wins, `RM` is `invalid`.
  - `TC-R1-105-28`: (a) a `held` row comes after the creation, (b) a link is confirmed: the complete gives `422` `otp_invalid`, the account is equal and its sessions work, the request is `invalid` with `on_hold` or `linked`, there is 1 event `contact_request.invalidate`, and later codes send nothing. (c) The hold is released before the complete: `204`. Before the complete in (a) and (b), codes send nothing and the request stays `waiting` (ruling R6).
  - `TC-R1-105-29`: (a) `A2` takes `N1`, (b) a new candidate registers with `E1`: the complete gives `422` with a body equal to the body of a wrong code except `requestId`; both values of `A1` are the old values; the request is `invalid` / `value_taken`. (c) 2 requests with the same `N1` complete at the same time: 1 `204` and 1 `422`; 1 account has `N1`; no `500`.
- [ ] **Step 2: Run** the file. Expected: FAIL (the state stays `waiting`, there is no event `contact_request.invalidate`).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-24, -26, -27, -28, -29`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): end a contact change request as invalid (R1-105)`.

### Task 10: No signal, input rules and limits

**Files:** Modify `public.service.ts`, `public.controller.ts` only where a test fails. Tests `apps/api/test/contact-request-no-signal.test.ts`, `contact-request-limits.test.ts`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-40` (Review Focus 5: "the response does not show whether an account exists"): codes for (a) `A1` right, (b) `A1` with `2003-08-15`, (c) `WBPRB26R0000099`, (d) `A2`, (e) `A3` in its wait, (f) `A1` after a cancel (use `endRequest` directly until Task 12). Each answer is `202` with the same body and the same sorted list of header names, and the body has no name, no masked value and no time. Only (a) makes code jobs. Each complete with `000000` and `000000` for (b) to (f) gives `422` with bodies equal except `requestId`.
  - `TC-R1-105-41`: with a recorder of the SQL statements (the text with parameters as `$n`) and of the Redis command names, the list before the answer is equal for the 6 cases, for codes and for a complete with a wrong pair. With a queue delay of 500 ms, the answer of (a) comes in less than 500 ms. The test compares no other clock time.
  - `TC-R1-105-42`: `wbprb26r0000001` works as the capital letters. `WBPRB26R000000`, `9876500001`, empty, the dates `2003-02-29`, `14-08-2003`, empty, and the codes `12345`, `1234567`, `১২৩৪৫৬` give `400` `bad_request` for an existing and for an unknown number, and the SQL recorder has no statement. An `Origin` of another site gives `403`. `text/plain` gives `415`.
  - `TC-R1-105-49`: (a) the 6th codes in 1 hour (each from another address, 60 s apart): `202`, no code. (b) 10 completes with wrong pairs over 2 sets, then the right pair of a third set: `422`. (c) the 11th set in 20 hours: `202`, no code. (d) 20 wrong pairs in 20 hours, then a right pair: `422`. (e) the same answers as (a) and (b) for `WBPRB26R0000099`. A limit of `A1` does not stop codes and complete of `A2`. With the right number and a wrong date of birth, the limit of the right pair (number, date) is not used (ruling R2). `loginLimit.lockActive` is `false` for each subject of `A1`.
- [ ] **Step 2: Run** the 2 files. Expected: a part can pass after Tasks 7 and 8. Each test that passes at once must be shown to fail with a temporary break of the code (for example, skip the decoy statements), then restore. Record this in the commit text.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-40, -41, -42, -49`.
- [ ] **Step 4: Repair each difference** (statement order, header names, limit keys).
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(api): equal work for each case of the public contact request steps (R1-105)`.

### Task 11: After the completion, and the readers of the number

**Files:** Tests `apps/api/test/contact-request-after.test.ts`, `contact-request-readers.test.ts`, `apps/api/test/contact-readers.unit.test.ts`. Product code only where a test fails.

- [ ] **Step 1: Write the tests.**
  - `TC-R1-105-47`: with locks on the account, on `9876500001`, on `N1` and on `WBPRB26R0000001`: complete `RM`; reset the password with `N1` to `P3`. There is 1 row `account.login_unlock`. The log-in with `N1` and with the registration number and `P3` gives `200`. After the end of its lock, the log-in with `9876500001` gives the same `401` body as a number with no account.
  - `TC-R1-105-48`: after the complete, the log-in with the registration number and `P1` gives `200`. The reset complete with the token of before gives `422` `verification_invalid`. A reset with the login `9876500001` gives `202` and no job. A reset with `WBPRB26R0000001` sends the code only to `N1` and ends with `204`. The log-in with `P1` then gives `401`.
  - `TC-R1-105-73`: after `RB` `completed`, the snapshot, the PDF bytes and the checksum of the submitted application are equal to the values of before. The submission of the draft has `N1` and `E1` in its snapshot.
  - `TC-R1-105-74`: the confirmation job and the edit notice job made before the change go to `N1` or `E1`. The codes of an application edit and of a password reset go to `N1` or `E1`. The account, the profile and the helpdesk detail show the new values. The helpdesk search by `N1` finds `A1`, and by `9876500001` finds no one. The unit test `contact-readers.unit.test.ts` scans `apps/*/src` and `packages/*/src` for `.mobile`, `mobile:` of an account row and `account.email`, and compares the file list with a fixed list `CONTACT_READERS` in the test: a file that is not in the list fails the test with the text "add the file to CONTACT_READERS and check that it reads the stored value at send time".
- [ ] **Step 2: Run** the 3 files. A job that keeps an old recipient in its data is the expected failure of TC-R1-105-74: if it fails, the repair is to read the recipient from the account when the job runs. For each test that passes at once, show the failure with a temporary break and restore.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-47, -48, -73, -74`.
- [ ] **Step 4: Repair each reader that fails.** Do not change `contact-change.service.ts`.
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test` and the worker tests. Expected: PASS.
- [ ] **Step 6: Commit** `fix: readers use the contact values of the account at send time (R1-105)` (or `test:` when no code changed).

### Task 12: List, cancel, "This was not me" and the helpdesk history

**Files:** Create `apps/api/src/contact-request/admin/review.service.ts`, `apps/api/src/contact-request/candidate/{account.controller,account.service}.ts`. Modify `contact-request.controller.ts`, `contact-request.dto.ts` (admin), `apps/api/src/helpdesk/helpdesk.service.ts`. Tests `apps/api/test/contact-request-review.test.ts`, `contact-request-refuse.test.ts`, `contact-request-access.test.ts`.

**Interfaces:**

```ts
// Each with @RequirePermission('candidate.contact_change_review', { kind: 'all' })
// GET  /admin/v1/contact-requests?state=open&cursor=<opaque>   200 { items: ListItem[]; nextCursor: string | null }   (50 for each page, newest first)
// GET  /admin/v1/contact-requests/:id                           200 DetailItem   (ParseUUIDPipe; 404 request_not_found)
// POST /admin/v1/contact-requests/:id/cancel  body { reason: string }  (1 to 1000 code points after trim)   204
interface ListItem {
  id: string;
  candidateId: string;
  registrationNo: string;
  lost: Lost;
  bothLost: boolean;
  state: RequestState;
  endReason: EndReason | null;
  requestedByName: string;
  requestedAt: string;
  completableFrom: string | null;
  expiresAt: string;
  endedAt: string | null;
  oldMobile: string;
  oldEmail: string;
  newMobile: string | null;
  newEmail: string | null;
} // masked
type DetailItem = ListItem & {
  proofKind: string;
  proofReference: string;
  reason: string;
  endText: string | null;
  endedByName: string | null;
};
// Candidate, LoginGuard (no @Public()):
// GET  /candidate/v1/account/contact-request          200 { open: false } | { open: true; lost; createdAt; completableFrom; expiresAt }
// POST /candidate/v1/account/contact-request/refuse   204   (no body key; the request is the open request of the session account)
// helpdesk CandidateDetail gets: contactRequests: { id, lost, state, endReason, requestedAt, completableFrom, expiresAt, endedAt, requestedByName }[]
```

Each read is in `withAudit` with `contact_request.list` (`newValue: { count, open }`) or `contact_request.read` (`objectId`). The cancel is `withAudit(auditOf({ action: 'contact_request.cancel', objectId: id, reason }))` with `endRequest(trx, { state: 'cancelled', endedBy: actor.id, endText: reason, now })`; `not_open` gives `409` `request_not_open`. No notice goes out (ruling R7). The refuse is `withAudit(auditContextOf(req, { action: 'contact_request.refuse', ... }))` with `endRequest(trx, { state: 'refused', now })`; no waiting row, or `not_open`, gives `409` `request_not_open`; the session stays. `state` in each answer is `stateAt(request, now)`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-10`: the create, the list, the 1-request read and the cancel with no cookie, with the pending cookie of `PA1`, with the session cookie of `A1`, and with the token of `SA1` in `Authorization`: each `401` `unauthorized`. Nothing changes.
  - `TC-R1-105-12`: `PA1`, `PA2`, `PU1` get `403` `forbidden` for the list, the read and the cancel, and `RM` stays `waiting`. `SA1` gets `200`, `200`, `204`.
  - `TC-R1-105-32`: the JSON of each answer of the admin group for `RM` (create, list, read, finder page), the row and each audit event have no code job value and no 64-character hex text. An extra key `mobileCode` or `emailCode` in the create and in the cancel gives `400`. The route table of the admin group has no path with `code`.
  - `TC-R1-105-50`: with 51 requests, the first page has 50 items newest first and a `nextCursor`; the next page has 1. `state=open` gives only open requests. `bothLost` is `true` only for `both`. The list JSON has no proof reference and no full contact value. The read has `proofKind`, `proofReference`, `reason`. Each read adds 1 audit event. Add the list check `expired` of TC-R1-105-36 (c).
  - `TC-R1-105-51`: an empty reason and 1001 characters give `400`; an unknown ID gives `404`; `Proof is not real` gives `204`, state `cancelled` with `ended_by` = `SA1` and the text. Then codes give `202` with no code job, and the complete gives `422`, also at `T0+86400`. No job is made by the cancel.
  - `TC-R1-105-52`: a cancel of a request in each end state (also `expired` by time only) gives `409` `request_not_open`, no change and no event. 2 cancels at the same time: 1 `204`, 1 `409`, 1 event.
  - `TC-R1-105-53`: `SA1` and `PU1` see both requests in the helpdesk detail with the kind, the state, the times and the staff name. `PA1` sees them on the finder page. No answer has the proof reference, the reason or a new value. `PA1` gets `403` for the helpdesk detail.
  - `TC-R1-105-54`: no session: `401`. `A2`: `409` `request_not_open`, and `RB` is equal. `A1`: the `GET` gives `open: true` with exactly `lost`, `createdAt`, `completableFrom`, `expiresAt`; the refuse gives `204`, state `refused`, and the session still works; again `409`. At `T0+86400`: no code, `422`.
  - `TC-R1-105-55`: the list shows `refused`. A new create gives `201`, new warning jobs and a new `completableFrom`. The finder page shows the `refused` request. The create body takes no key `previousRefused` (`400`).
  - `TC-R1-105-56`: the complete against the cancel, and against the refuse, 20 runs each: exactly 1 wins; (`204`, new value, `completed`, and `409` or `401` for the other) or (`204`, old value, `cancelled` or `refused`, and `422` for the complete). The state and the account agree in each run.
- [ ] **Step 2: Run** the 3 files. Expected: FAIL with `404`.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-10, -12, -32, -50, -51, -52, -53, -54, -55, -56`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS. The R1-25 helpdesk tests stay green.
- [ ] **Step 6: Commit** `feat(api): review, cancel and refuse of contact change requests (R1-105)`.

### Task 13: Recent second factor

**Files:** Create `apps/api/src/staff/session/{recent-factor.store,second-factor.controller,second-factor.service}.ts`. Modify `apps/api/src/staff/staff.runtime.ts` (`recentFactor: RecentFactorStore`), `staff-core.module.ts`, `session/staff-login.service.ts`, `contact-request.service.ts`, `review.service.ts`. Test `apps/api/test/contact-request-second-factor.test.ts`.

**Interfaces:**

```ts
export const STAFF_RECENT_FACTOR_SECONDS = 300;
export interface RecentFactorStore {
  mark(sessionToken: string): Promise<void>;
  isRecent(sessionToken: string): Promise<boolean>;
}
export function createRecentFactorStore(deps: {
  redis: Redis;
  hmacKey: string;
  now: () => Date;
}): RecentFactorStore;
// key 'staff:2f:recent:' + HMAC(hmacKey, 'recent:' + token); value = epoch ms of the factor; PX 360000. isRecent: now - value < 300000.
export async function requireRecentFactor(runtime: StaffRuntime, req: Request): Promise<void>; // 403 second_factor_required
// POST /admin/v1/session/second-factor/renew   @StaffSession()   body { code: string } (/^[0-9]{6}$/)   204
```

`StaffLoginService.complete` calls `recentFactor.mark(created.token)` after the commit of the login event (TOTP, recovery code and enrolment). Make `checkCode` a public method `verifyTotp(accountId: string, secretEnc: string, code: string): Promise<boolean>`. The renew service: `secondFactorTries.take(staffAccountSubject(id))` (refused: `429`); `verifyTotp`; wrong: `secondFactorTries.fail`, 1 event `staff.second_factor_failed`, `401` `second_factor_invalid`; right: `secondFactorTries.succeed`, `mark(token)`, 1 event `staff.second_factor_renewed`. A session rotation gives a new token, so the new session has no mark. `create` and `cancel` call `requireRecentFactor` as their first step, before any read. The finder, the list and the reads do not need it.

- [ ] **Step 1: Write the failing test.** `TC-R1-105-14`: after a sign-in with TOTP at `T0`, the create for `A1` at `T0+299.999` gives `201`. The create for `A2` at `T0+300` gives `403` `second_factor_required`, and nothing changes. The renew with a wrong code and with the code of the sign-in each give `401` `second_factor_invalid`, each adds 1 to the failures of `secondFactorTries.state(subject)`, and the create stays `403`. The renew with a new right code gives `204`, and the create gives `201`. Second run: a change of the own password at `T0+290`, then the create at `T0+301` with the new cookie gives `403`. Third run: `SA1` cancels with a factor of 301 s before: `403` `second_factor_required`, and the request stays `waiting`.
- [ ] **Step 2: Run** the file. Expected: FAIL (the create at `T0+300` gives `201`; the renew route gives `404`).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-14`.
- [ ] **Step 4: Write the code.** Give the test helper of the staff sign-in a mark, so that the tests of Tasks 6 and 12 stay green.
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): recent second factor for contact change actions (R1-105)`.

### Task 14: Audit, logs, errors and route tables

**Files:** Tests `apps/api/test/contact-request-audit.test.ts`, `contact-request-logs.test.ts`, `contact-request-errors.test.ts`, `contact-request-static.unit.test.ts`, `contact-request-routes.unit.test.ts`. Product code only where a test fails.

- [ ] **Step 1: Write the tests.**
  - `TC-R1-105-08`: scan `packages/contact-requests/src`, `packages/notify/src/otp/pair.*`, `apps/api/src/contact-request` and `apps/api/src/staff/session/{recent-factor,second-factor}*`: no `sql.raw(`; no template or string with SQL keywords joined with `+`; `candidate_account` is in no scanned file; no `logger.<level>(` call has an argument with the keys `body`, `mobile`, `email`, `code`, `dateOfBirth`, `registrationNo`, `proofReference`, `recipient`.
  - `TC-R1-105-09`: in the admin route table, each route under `/admin/v1/contact-requests` has exactly 1 `RequirePermission` marker with `{ kind: 'all' }`: `candidate.contact_change` for the create and the 2 finder routes, `candidate.contact_change_review` for the list, the read and the cancel. The renew route has exactly 1 `StaffSession` marker. `routeProblems(routes)` is `[]`. In the candidate group, only `codes` and `complete` of the new routes are public. No new path has a parameter except `:id` and `:candidateId`, and no new handler reads `@Query` except the list (`state`, `cursor`).
  - `TC-R1-105-60`: the flow of the case gives exactly these events: `contact_request.create` and `contact_request.warn` for each create, `account.contact_change` with `requestId` and `requestedBy` in its value and `actor_role` anonymous, `contact_request.cancel`, `contact_request.refuse`, `contact_request.invalidate`. The create and the cancel have the staff ID, the role, the IP address, the device and the reason. The request that ended by time has no end event. `checkAuditChain` gives `ok`.
  - `TC-R1-105-61`: no column of the new `audit_event` rows and of the `audit_change` rows of `contact_request`, and no audit log answer of the admin group, has one of the secrets. In `audit_change`, `old_mobile`, `old_email`, `new_mobile`, `new_email`, `proof_reference` are `{"redacted": true, "changed": <boolean>}`. `audit_trigger_problems()` gives 0 rows. The `audit_change` rows of the account table still have `mobile` and `email` in the R1-06 form.
  - `TC-R1-105-62`: after `revoke insert on audit_event from prb_app`, the create, the complete, the cancel and the refuse each give `500` `internal_error`; no row of `contact_request` or of the account changes; the create makes no job.
  - `TC-R1-105-63`: with recorders of the logs, the traces and the metrics of the admin group, the candidate group and the worker: the flows of `RM` and `RB`, each refusal of the cases 16, 17, 38, 40 and 49, a unique conflict, and a failed SMS and e-mail send. No line, attribute, label, URL, `Location` or `Referer` has one of the secrets, a date of birth or a registration number of a public step. Each error line has only the name and the code of the error. No answer has a code. (Tasks 15 and 16 add `TC-R1-105-63 (console)` and `TC-R1-105-63 (portal)` to their e2e log specs for the 2 apps.)
  - `TC-R1-105-64`: with a sender that throws an error whose text has the recipient and the code, after the last try: the job data, the job IDs, `failedReason`, the stack, `dumpRedis` and `notification_log` have none of the secrets. Each Redis key of the item matches `/^[a-z:0-9]+[0-9a-f]{64}(:[0-9]+)?$/`. `recipient_masked` is masked and `error_code` is a code.
  - `TC-R1-105-65`: with PostgreSQL stopped, and with Redis stopped: the create, the codes and the complete give `500` or `503` with only the error code and the request ID; nothing changes; with no Redis the complete gives no `204` and the address limit does not pass a request. After the restart each step works.
- [ ] **Step 2: Run** the 5 files. For each test that passes at once, show the failure with a temporary break and restore.
- [ ] **Step 3: Commit** `test(red): TC-R1-105-08, -09, -60, -61, -62, -63, -64, -65`.
- [ ] **Step 4: Repair each finding.**
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test`, `pnpm lint`, `pnpm typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `fix: ...` for each repair, or `test: audit and log checks of R1-105` when no code changed.

### Task 15: Console pages

**Files:** Create `apps/console/app/contact-changes/page.tsx`, `find/route.ts`, `candidates/[candidateId]/{page.tsx,not-found.tsx,act/route.ts,renew/route.ts}`, `requests/page.tsx`, `requests/[id]/{page.tsx,not-found.tsx,act/route.ts}`, `apps/console/lib/{contact-view.ts,contact-api.server.ts}`. Modify `apps/console/lib/messages.ts` (`CONTACT_TEXT`), `form-token.server.ts` (`contactTokenOf(sessionToken, candidateId)`, `contactTokenOk`, `contactReviewTokenOf(sessionToken, requestId)`, `contactReviewTokenOk`), `navigation.ts` and the list of console functions (2 entries: "Contact changes" with `candidate.contact_change`, "Contact change requests" with `candidate.contact_change_review`). Tests `apps/console/test/contact-{view,api}.test.ts`, `apps/console/e2e/admin/contact-world.ts`, `contact-flow.spec.ts`, `contact-review.spec.ts`.

Follow `apps/console/app/holds/[drive]/[id]/act/route.ts` and the helpdesk search route: a form posts to a route handler; the handler checks the path, the session cookie and the form token; it sends 1 call to the admin group; it answers `303` with a notice key or an error key of a closed list. No entered value goes into a URL: a form error redirect has only error keys, and the page keeps the entries only in the posted form answer (render the form from the `POST` handler, or keep nothing and say so). The form has: the name, the date of birth as `14 Aug 2003`, the registration number, the masked present values, the kind (radio: "Mobile number", "E-mail address", "Both"), the new value fields, the proof kind (a select of `PROOF_KINDS`), the proof reference, the reason, no file field, and the text "Do not ask the candidate for a code." For "Both" the page shows the wait of 24 hours and each drive of `closingDrives` with the text that there is no exception. An answer `403` `second_factor_required` shows the renew step (a field for the code of the authenticator app, `autocomplete="one-time-code"`, `inputmode="numeric"`), which posts to `renew/route.ts`. An answer `409` `request_open` shows the open request and a confirmation to replace it (the second post sends `replaces`). The send button is disabled after the first activation, and the form token is valid 1 time for the create.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-80`: `PA1` finds `A1` on `/contact-changes`, opens "Change contact details", selects "Mobile number", fills and sends. The form shows `ANANYA MONDAL`, `14 Aug 2003`, `WBPRB26R0000001`; `input[type=file]` has 0 matches; the text about the code is visible. The result shows "Waiting" and the end time. Each URL of the flow matches `/contact-changes(/candidates/<uuid>)?` with no other value. `PU1` sees no menu entry and no action on the helpdesk detail of `A1`, and the form address gives the `403` page.
  - `TC-R1-105-81`: at `T0+301`, the form with an empty reason shows the `ErrorSummary` with the focus and a link to the field. The page then asks for the code, and after the renew the other entries are still there. The number of `A2` gives an error at the field "New mobile number" with no name and no ID of `A2`. The right values make 1 row.
  - `TC-R1-105-84`: `SA1` sees 3 open requests, and the `both` row has the text "Both lost". The cancel asks for a reason and a confirmation, and the state shows "Cancelled". `PA1` has no menu entry for the list, and its address gives the `403` page.
  - Add `TC-R1-105-63 (console)`: the console log and each request URL have none of the secrets.
- [ ] **Step 2: Run** `pnpm --filter ./apps/console test` and `pnpm --filter ./apps/console test:e2e -- contact`. Expected: FAIL (`404` pages).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-80, -81, -84`.
- [ ] **Step 4: Write the pages.**
- [ ] **Step 5: Run** the 2 commands. Expected: PASS.
- [ ] **Step 6: Commit** `feat(console): contact change pages (R1-105)`.

### Task 16: Merge of `main`, portal pages and i18n

Start this task only after #127 (R1-97) is in `main`.

**Files:** Create `apps/portal/app/contact-request/page.tsx`, `apps/portal/app/bn/contact-request/page.tsx`, `apps/portal/components/account/contact-request-page.tsx`, `contact-request-banner.tsx`, `apps/portal/lib/contact-request-api.server.ts` (do not add to `account-api.server.ts`). Modify `apps/portal/components/account/log-in-page.tsx` (the link "I have a contact change request"), `apps/portal/app/dashboard/page.tsx` and `app/bn/dashboard/page.tsx` (the banner with "This was not me"), `apps/portal/lib/account-paths.ts` and `apps/portal/proxy.ts` (the path `/contact-request`, 1 line each; a test keeps the 2 lists equal), `packages/ui/i18n/en.json` and `bn.json` (1 block of keys `contactRequest.*`). Tests `packages/ui` i18n test for the new keys, `apps/portal/e2e/account/contact-request.spec.ts`, `contact-request-a11y.spec.ts`, and `apps/console/e2e/admin/contact-wait.spec.ts`, `contact-a11y.spec.ts`.

- [ ] **Step 0: Merge.** `git fetch origin && git merge origin/main` (a merge commit, no rebase). If `packages/db/migrations/central` now has a file `0031_*`, rename the file of Task 1 to the next free number and change `CONTACT_REQUEST_MIGRATION`. Run `pnpm test`. Commit and push.
- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-105-07`: each key `contactRequest.*` is in `en.json` and in `bn.json`; no value is empty; no Bengali value is equal to the English value; the `{name}` placeholders of each pair are equal. `CONTACT_TEXT` of the console has no Bengali code point.
  - `TC-R1-105-82`: in the console, `PA1` selects "Both" for `A1` with a draft in a drive that closes at `T0+36000`: before the sending the page shows the wait of 24 hours and the drive with "no exception". The result shows `29 Dec 2026, 12:00 IST`. In the portal the code step sends no code before `T0+86400` and completes at `T0+86400`. The super admin list has "Both lost".
  - `TC-R1-105-83`: from `/log-in`, the link opens `/contact-request`. The registration number and the date of birth give the page "If a request is open, we sent 2 codes". 1 wrong pair gives 1 message for both fields. The 2 right codes give the end page with a link to `/reset-password`. The reset and the log-in with `N1` work. With a wrong date of birth, the page and its text are equal (compare the `main` HTML). `/bn/contact-request` has `lang="bn"`, and no English text except the brand. No URL of the flow has an entered value.
  - `TC-R1-105-85`: after the log-in with the registration number and `P1`, the dashboard shows the banner with the kind and the time of the first possible change, and no new value. "This was not me" asks for a confirmation; then the page says that the request ended and shows the helpdesk way; after a reload the banner is gone. Both languages.
  - `TC-R1-105-86`: 2 activations of the console send button make 1 row and 1 set of warning jobs. "Back" and a second send show the open request and the confirmation to replace it. 2 activations of the portal code button end on the success page.
  - `TC-R1-105-87`: `axe` gives 0 violations on each new console page and portal page in `light`, `dark` and `contrast`, at 1280 px and 320 px, with errors and without, in both portal languages. Each flow works with the keyboard only, and each control has a visible focus and a label. The code fields have `autocomplete="one-time-code"` and `inputmode="numeric"`. `findReflowProblems` with 120 % text gives `[]`.
  - `TC-R1-105-88`: after the completion and after the staff sign-out, "Back" 2 times shows no code, no contact value and no proof reference. Each answer of the flows has `Cache-Control: no-store`. `localStorage` and `sessionStorage` have none of the secrets.
  - Add `TC-R1-105-63 (portal)`: the portal log and each request URL have none of the secrets.
- [ ] **Step 2: Run** `pnpm --filter ./packages/ui test`, `pnpm --filter ./apps/portal test:e2e -- contact-request`, `pnpm --filter ./apps/console test:e2e -- contact`. Expected: FAIL (missing keys, `404` pages).
- [ ] **Step 3: Commit** `test(red): TC-R1-105-07, -82, -83, -85, -86, -87, -88`.
- [ ] **Step 4: Write the pages and the texts.** The portal pages are server-rendered forms that post to route handlers, as the reset page. The handler keeps the registration number and the date of birth for the code step in an encrypted, `HttpOnly`, `SameSite=Strict` cookie with a life of 600 s (use the helper that the reset flow uses for its state, if it has one), never in the URL. The Bengali texts are drafts for the Board.
- [ ] **Step 5: Run** the 3 commands and `pnpm test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(portal): contact change request pages in English and Bengali (R1-105)`.

### Task 17: Docs and gate

**Files:** Modify `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (§7, §10), `README.md`, `ROADMAP.md`.

- [ ] **Step 1: Design §7.** Replace the line "A change of mobile number or email needs OTP on the old and the new value. (My call.)" with: the self-service rule stays; a lost value changes through a staff request (owner decisions 1 to 5 of 2026-12-23); the states; 72 hours; the wait of 24 hours for both; the refusal for a hold or a link; the risk text of the brief.
- [ ] **Step 2: Design §10.** PRB admin row: add "open a request to change a lost mobile number or e-mail address of a candidate (R1-105)". Super admin row: add "see and cancel these requests". Add under "My calls": the create and the cancel need a second factor of the last 300 s.
- [ ] **Step 3: README.** 1 own block: the new routes, the states, the limits, the log events, the runbook step "cancel a request", and the new rows of the DLT template table (`### DLT values`, the table with "Template | Channel | DLT template ID | When"). The setting row is from Task 2.
- [ ] **Step 4: ROADMAP.** The row R1-105: state `review`, the plan link and the pull request link (1 row only).
- [ ] **Step 5: Run** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`. Expected: PASS, coverage of each changed package 80 % or more.
- [ ] **Step 6: Commit** `docs: staff contact change in design §7 and §10, README, roadmap (R1-105)`. Then the lead agent runs the item gate (the security review is its main part) and opens the draft pull request with the owner questions.

## Owner questions for the pull request

**The owner answered on 2026-12-23.** 2 answers change this plan. (1) The list of proofs is in
`packages/contact-requests/src/proofs.ts`, with only the last 4 characters of an ID number. (2) The
portal address goes only by e-mail: there is no `PORTAL_ADDRESS_TEXT` and no
`contact_request_message*_sms_en`; the address is `PORTAL_ORIGIN` of the admin group. The test cases
are TC-R1-105-91 and TC-R1-105-92.

The test-case file has Q1 to Q12. This plan adds:

- **OQ-A (P7).** The portal address in the SMS texts. (a) Recommended: a fixed address in the registered DLT text, given by the Board. (b) No address in the SMS, only "the WBPRB portal".
- **OQ-B (P4).** Does a request that ended as `notice_failed` count for the daily limit? (a) Recommended: no. (b) Yes.

## Design conflicts

1. **§7, "A change of mobile number or email needs OTP on the old and the new value."** The item changes a value with no code from the old value. The owner decided this on 2026-12-23 (brief, decisions 1 to 5). Proposal: no new decision is necessary; Task 17 updates the text.
2. **§5.1, "A module never reads the tables of another module."** The functions of `0031_contact_request.sql` read and lock `candidate_account` and read `staff_account`, and a trigger on `candidate_account` writes `contact_request` (lead decisions L1 and L2). The TypeScript rule holds, the SQL rule does not. Proposal: accept it for this table, because the database must be the last guard of the 1-open-request rule and of the changed-value rule; name the exception in §7.
3. **§14 point 1, "Each record holds ... the old value and the new value."** The events of this item hold masked values, and the `audit_change` rows of the new table hold markers. The clear values are only in the `audit_change` rows of `candidate_account` (R1-06). This is owner question Q11. Proposal: keep the masks (the recommended option).
4. **§10, PRB user "helpdesk search" and PRB admin.** A PRB admin gets a finder for candidates with its own permission (ruling R1), a function that §10 does not list. This is owner question Q4. Proposal: Task 17 adds it to the PRB admin row.

## Problems with the lead decisions (for the lead agent)

- **`apps/portal/proxy.ts`** is an R1-97 file and is not in the list of permitted shared files. It keeps a copy of the account paths, and a test keeps it equal to `lib/account-paths.ts`. Task 16 plans 1 line there, after the merge of `main`.
- **`config.ts` and `account.runtime.ts`** do not change (P1, P2). This is different from the lead list, with fewer shared files.
- **TC-R1-105-26 (c)** says that a direct SQL change makes the request invalid "at the complete". With the trigger (L2) it is invalid at the SQL change. The end state and the answers are the same. The plan asserts the end state only.
- **The request limits** (10 sets, 20 takes) are in Redis (L6). A loss of Redis sets them to 0. The daily limit and the state are in PostgreSQL and are not lost.
- **Before the commit** (L8), `endAll` and `revokeAll` run. When the commit then fails, the sessions of the candidate are ended and the values did not change. This is the fail-closed side.
- **The drive end time** for `closingDrives` (Task 5) and the list of console functions (Task 15) were not read by the planner. The tasks tell the implementer to find the exact reader and file first.
