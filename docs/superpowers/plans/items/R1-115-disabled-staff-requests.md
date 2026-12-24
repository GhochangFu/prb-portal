# R1-115 Open contact change requests end when the staff account is disabled: item plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or
> superpowers:executing-plans to do this plan task by task. Each step has a checkbox (`- [ ]`).

**Goal:** When a super admin disables a staff account, each open contact change request (R1-105) that
this account opened ends in the same transaction, with the audit log. A race with an open, a complete,
a replace, a cancel or a contact change leaves no open request and gives no deadlock.

**Architecture:** The database does the work. The central migration `0035_staff_disabled_requests` adds a
trigger on `staff_account` (owner rights, no `EXECUTE` right for a login) and puts a row lock on the staff
row into `contact_request_open`. The API changes in 2 small places: the create answers `401` when it
loses against the disable, and the read of 1 staff account gives the number of open requests. The
console shows the new end reason and the number on the confirmation page of the disable.

**Tech Stack:** PostgreSQL (PL/pgSQL, read committed), Kysely `sql` templates, NestJS, Next.js, Vitest,
Testcontainers, Playwright.

**Spec:** design §7 (contact change requests), §10 (staff accounts), §14 (audit), §16 (security). Brief:
`R1-115-disabled-staff-requests.brief.md`. Test cases: `R1-115-disabled-staff-requests.test-cases.md` (25
cases). Branch: `item/R1-115-disabled-staff-requests`.

## Global Constraints

The Global Constraints of `docs/superpowers/plans/2026-12-05-release-1-build-plan.md` apply. These bind
this item most:

- A module never reads the tables of another module (§5.1). SQL for `contact_request` stays in
  `packages/contact-requests/src/` (`packages/repo-tests/src/contact-request-boundaries.test.ts`).
- No dynamic SQL. Each value is a parameter. No function body of 0035 has the word `execute` or a call
  of `format(`: the tests look for these words.
- Each endpoint checks the login and the permission on the server (TC-R1-115-04, -22).
- Each data change writes to the audit log (TC-R1-115-16). No contact value and no proof reference is in
  clear in an audit value or a log line.
- An application login gets no new right (TC-R1-115-20).
- Do not change `apps/api/src/account/` (R1-116 and R1-120 work there). The central migration 0036
  belongs to R1-116.
- Test data is synthetic. Never push to `main`, never force-push, never merge.

## Review Focus

No Review Focus line of the build plan names R1-115. Line 3 (R1-03, "direct SQL is audited and the hash
chain check passes") is close: TC-R1-115-16 checks the hash chain after the disable.

## Decisions of the lead (do not open them again)

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Migration `packages/db/migrations/central/0035_staff_disabled_requests.sql` has 3 parts: the check with `staff_disabled`, the trigger, and `contact_request_open` with a lock on the staff row. `contact_request_complete`, `_warned` and `_end` do not change.                                                                                                                                                                                                                                                                              |
| D2  | Lock order. Open: staff row (`FOR SHARE`), advisory lock 7270, account row, request row. Disable: advisory lock 7265, staff row (`FOR NO KEY UPDATE`, from the `UPDATE`), request rows. The disable locks no account row. Complete, cancel and a contact change take at most `FOR KEY SHARE` on a staff row (the foreign key), which does not wait for the disable. So there is no cycle. All transactions are read committed: after the wait on the staff row, the statement of the trigger has a new snapshot and sees the committed open. |
| D3  | The migration changes no request row. A request of an account that was disabled before 0035 stays `waiting`. The README tells the operator to look at the open requests after the migration and to cancel them by hand.                                                                                                                                                                                                                                                                                                                      |
| D4  | A create that loses against the disable answers `401` `unauthorized`, as `StaffGuard` does: `refusalOf` in `contact-request.service.ts` maps `staff_not_found` to `UnauthorizedException`.                                                                                                                                                                                                                                                                                                                                                   |
| D5  | `@prb/contact-requests`: `EndReason` gets `'staff_disabled'`. New function `countOpenOf(db, staffId, now): Promise<number>`. `StaffAdminService.get` adds `openContactRequests` to `StaffDetailView`, inside the same `withAudit`. The list does not have the key.                                                                                                                                                                                                                                                                           |
| D6  | Console, English only: `endReasonWords.staff_disabled` is `The staff account was disabled`. `RequestTable` uses `StateText`. `StaffDetailAnswer.openContactRequests`. The confirmation page of the disable shows 1 of the 3 sentences of reading 7, only when the disable is offered.                                                                                                                                                                                                                                                        |
| D7  | The lists of applied migrations in the tests, the `ROADMAP.md` row and the README each go in small, separate commits.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D8  | Owner question 1 is not built. This plan gives the size of option (a) (see "Owner questions").                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Readings 1 to 8 of the test-case file are approved as they are. `ended_by` and `end_text` of a request
that the disable ended stay null: the audit log has the actor and the reason.

## Facts from the code (checked on 2026-12-24)

- `audit_stamp` and `audit_record_change` take no advisory lock at the insert (the link job takes 7263
  later). So the audit rows add no lock to D2.
- `staff_account_email_key` is a partial index on an expression (`lower(email)` where `status =
'active'`). PostgreSQL does not count its columns as key columns, so the `UPDATE` of `status` takes
  `FOR NO KEY UPDATE`. `contact_request_end` writes `ended_by`, and its foreign key takes only `FOR KEY
SHARE` on the staff row. TC-R1-115-12 (b) fails if one of these 2 facts changes.
- `withAudit` writes the `audit_event` row as its last statement before the commit
  (`packages/audit/src/with-audit.ts`). The admin group uses the login `prb_admin`, a member of
  `prb_app` (0032, 0033): `has_function_privilege('prb_admin', contact_request_open, 'execute')` is true
  before and after 0035.
- `StaffAdminService.setStatus` passes no isolation level: it runs in read committed. `updateStaffStatus`
  writes `updated_at = now`: the trigger uses `new.updated_at` as the time of the disable.
- `disableExpiredSuperAdmins` (`packages/staff/src/bootstrap.ts`) also changes `status` to `disabled`. The
  trigger ends the requests of that account too. This agrees with rule 1. No new test.
- The working tree already has `packages/db/test/staff-disabled-requests.test.ts` (cases 02, 03, 06 to 13,
  20, 21) and parts of the D7 edits (`duplicate-check.test.ts` 17/16/12, `summary-migrate.test.ts` line
  210, `OTHER_TRIGGERS.staff_account` in `audit-triggers.test.ts`). Task 1 completes and commits them.
- `useContactAdminWorld`: candidate `A4` has an empty e-mail address, so a request with `lost: 'mobile'`
  for it gives `409` `email_required`. Use `w.candidates(n)` for the accounts that the test cases call
  `A4` and `A5`.

## File structure

| File                                                                                                                                                                                        | Task | Change                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------- |
| `packages/db/migrations/central/0035_staff_disabled_requests.sql`                                                                                                                           | 1    | new                                   |
| `packages/db/test/staff-disabled-requests.test.ts`                                                                                                                                          | 1    | new (in the working tree)             |
| `apps/api/test/staff-disabled-requests.test.ts`                                                                                                                                             | 1    | new: 01, 04, 05, 16, 17, 18, 19       |
| `apps/api/test/staff-disabled-requests-races.test.ts`                                                                                                                                       | 1, 3 | new: 10, 15 (task 1); 08, 14 (task 3) |
| the test lists of D7 (see task 1, step 3)                                                                                                                                                   | 1    | edit                                  |
| `packages/contact-requests/src/rules.ts`, `store.ts`, `index.ts`, `test/store.test.ts`                                                                                                      | 2    | edit                                  |
| `apps/api/src/staff/admin/staff-admin.service.ts`                                                                                                                                           | 2    | edit                                  |
| `apps/api/test/staff-disabled-requests-read.test.ts`, `apps/api/test/staff-admin.test.ts`                                                                                                   | 2    | new, edit                             |
| `apps/api/src/contact-request/admin/contact-request.service.ts`                                                                                                                             | 3    | edit                                  |
| `apps/console/lib/messages.ts`, `lib/staff-text.ts`, `lib/staff-view.ts`, `components/contact/RequestTable.tsx`, `components/staff/StaffActionForm.tsx`, `app/staff/[id]/[action]/page.tsx` | 4    | edit                                  |
| `apps/console/test/contact-components.test.tsx`, `test/staff-account.test.tsx`, `test/staff-view.test.ts`                                                                                   | 4    | edit                                  |
| `apps/console/e2e/admin/staff-disabled-requests.spec.ts`                                                                                                                                    | 5    | new                                   |
| `README.md`, the design file (§7), `ROADMAP.md` (row R1-115)                                                                                                                                | 6    | edit                                  |

---

## Task 1: Migration 0035, the database tests and the API tests of the disable

The API cases 01, 04, 05, 10, 15, 16, 17, 18 and 19 need only the migration. They go into a `test(red)`
commit before the migration, so that each one fails first for the expected reason.

**Interfaces (SQL, exact):**

```sql
alter table contact_request drop constraint contact_request_end_reason_check,
  add constraint contact_request_end_reason_check check ((state = 'invalid') = (end_reason is not null)
    and end_reason in ('replaced', 'value_changed', 'value_taken', 'on_hold', 'linked',
      'notice_failed', 'staff_disabled'));

create function contact_request_staff_disabled() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
-- body: 1 update, then return null
--   update public.contact_request r
--      set state = case when new.updated_at >= r.expires_at then 'expired' else 'invalid' end,
--          end_reason = case when new.updated_at >= r.expires_at then null else 'staff_disabled' end,
--          ended_at = least(greatest(new.updated_at, r.requested_at), r.expires_at)
--    where r.requested_by = new.id and r.state = 'waiting';
revoke all on function contact_request_staff_disabled() from public;
create trigger contact_request_staff_disabled after update of status on staff_account
  for each row when (old.status is distinct from new.status and new.status = 'disabled')
  execute function contact_request_staff_disabled();

create or replace function contact_request_open(/* the 12 parameters of 0031, same order and types */)
-- the body of 0031, with this staff check in place of the "if not exists" check:
--   perform 1 from public.staff_account s
--     where s.id = p_requested_by and s.status = 'active' for share;
--   if not found then raise exception 'contact_request_staff_not_found' using errcode = 'P0001';
```

`create or replace` keeps the grants of 0031 (`prb_app` only, not `public`). Write no `grant` in 0035.

- [ ] **Step 1: the database tests (red).** File `packages/db/test/staff-disabled-requests.test.ts`. The
      file is in the working tree. Check each test against this list, and add what is missing:
  - `TC-R1-115-02`: disable at `LIFE - 1` ms gives `invalid`, `staff_disabled`, `ended_at` = the time of the
    disable. At `LIFE` (`T0+259200` s) and at `T0+300000` s: `expired`, `end_reason` null, `ended_at` =
    `expires_at`.
  - `TC-R1-115-03`: 10 ended rows (4 states, and `invalid` with the 6 reasons of 0031). After the disable,
    `rows()` equals the rows before, and the count of `audit_change` rows of `contact_request` is the same.
  - `TC-R1-115-06`: 4 updates of the staff row (`role = 'prb_user'`, `password_hash`, `totp_secret_enc`,
    `status = 'active'` with a new `updated_at`). The row and the change count stay. Control: the disable
    then ends the row.
  - `TC-R1-115-07`: `race(openAs(PA1, { ms: TD + 1 }), disable(PA1))` gives `'ok'`. The row is `invalid`
    with `staff_disabled`, `ended_at` = `TD + 1`.
  - `TC-R1-115-08` (db): with `rollback`, the open gives `'ok'` and the row is `waiting`. With `commit`, the
    open gives `contact_request_staff_not_found` and no new row.
  - `TC-R1-115-09`: complete first: `completed`, `end_reason` null, the account has `9876511111`, `PA1` is
    `disabled`. The same file also has the database part of TC-R1-115-10 (disable first:
    `contact_request_not_open`, the old number stays).
  - `TC-R1-115-11`: the 4 runs. (a) replace first: old `replaced`, new `waiting` of `PA2`; disable first:
    `contact_request_not_open`, old `staff_disabled`. (b) replace first: old `replaced`, new
    `staff_disabled`; disable first: `contact_request_staff_not_found`.
  - `TC-R1-115-12`: for the owner `PA1` and for the owner `SA1` (the super admin who cancels): cancel first
    gives `cancelled` and the disable commits; disable first gives `contact_request_not_open` and
    `staff_disabled`.
  - `TC-R1-115-13`: both orders commit, the account has `9876533333`; `value_changed` when the change is
    first, `staff_disabled` when the disable is first.
  - `TC-R1-115-20`: `contact_request_end(id, 'invalid', 'staff_disabled', null, null, now)` gives
    `contact_request_bad_input` for `prb_app` and `prb_admin`. `INSERT`, `UPDATE` and `DELETE` give `42501`.
    `pg_proc`: `contact_request_staff_disabled` has no `EXECUTE` right for `public`, `prb_app`, `prb_admin`,
    `prb_read` and `prb_otp_dir`; `contact_request_open` has `['prb_app', 'prb_admin']`. Both are `SECURITY
DEFINER` with `proconfig` `['search_path=public, pg_temp', 'TimeZone=UTC']` and no `execute` in the
    source. **Add:** `has_table_privilege` for `prb_read` and `prb_otp_dir` gives no `insert`, `update` or
    `delete` on `contact_request` (the test case names the 4 logins), and the source has no `format(`.
  - `TC-R1-115-21`: migrate to all files before 0035, write the rows (also 1 `waiting` request of a
    disabled account), migrate: `applied` has `0035_staff_disabled_requests`, the second run gives
    `{ applied: [] }`, the rows are equal, `audit_trigger_problems()` gives no row. `invalid` with
    `staff_disabled` passes. `cancelled` with `staff_disabled` and `invalid` with `other` give `23514` on
    `contact_request_end_reason_check`. Cancel, open, warned and complete work.
  - Each race uses `race()`: it waits until `pg_stat_activity.wait_event_type` is `Lock` (no fixed sleep),
    and `lock_timeout` is 5000 ms. A deadlock gives its own message, so `'ok'` or the expected refusal also
    proves "no deadlock".
- [ ] **Step 2: the API tests of the disable (red).** Use `useContactAdminWorld` (M, C and W). Set the clock
      to `TD` = `atSeconds(w, 3600)` before the sign-in of `SA1`. The requests come from
      `w.seedRequests(staffId, accountIds)` at `T0`, or from `create()` where the case needs the warnings.
      "Ended by the disable" = `state` `invalid`, `end_reason` `staff_disabled`, `ended_at` = `TD`.
      `apps/api/test/staff-disabled-requests.test.ts`:
  - `TC-R1-115-01`: `RM`, `RB`, `RP`, 1 request of `PA1` with `warned_at` null, and a request of `PA2` that
    replaced one of `PA1`. `POST /admin/v1/staff/:id/disable` with `Misuse, order 77` gives `200`
    `{ status: 'disabled' }`. The 3 open requests of `PA1` are ended by the disable. The 2 requests of
    `PA2` are equal in each column. Each `candidate_account` row is equal. `w.jobPayloads()` has no new job.
  - `TC-R1-115-04`: (a) `revoke insert on audit_event from prb_admin, prb_app` (grant it again in
    `finally`): `500` `internal_error`, `PA1` stays `active`. (b) no reason: `422` `reason_required`. (c)
    `SA2` disables `SA2`: `409` `self_change_refused`. (d) `PA2` disables `PA1`: `403` `forbidden`. (e) no
    session: `401` `unauthorized`. After each run `stateOf(w)` has the same requests and the same audit
    counts. Control at the end: the right disable ends `RM`.
  - `TC-R1-115-05`: `vi.spyOn(m.runtime().sessions, 'endAll').mockRejectedValueOnce(...)` (as
    `failFirstEndAll` in `staff-admin.test.ts`). First disable: `500`, `PA1` `disabled`, `RM` ended by the
    disable. Second at `TD+60`: `409` `no_change`. `RM.ended_at` = `TD`. `w.auditChanges('contact_request')`
    has 1 `UPDATE` row of `RM` after the seed.
  - `TC-R1-115-16`: 1 event `staff.disable` (actor `SA1`, role `super_admin`, reason `Misuse, order 77`). 2
    `audit_change` rows of `contact_request`, 1 for each ID, with the same `actor_id`, `actor_role`,
    `reason`, `ip` and `request_id` as the event. `old_row.state` is `waiting`; `new_row.state` is
    `invalid` and `new_row.end_reason` is `staff_disabled`. `old_mobile`, `old_email`, `new_mobile`,
    `new_email` and `proof_reference` are `{ redacted: true, changed: false }` (null columns stay null).
    No audit row and no line of `m.logs` has `9876500001`, `a1@example.test`, `9876511111`,
    `new.a2@example.test` or `WB-REF-77812`. The chain check of `@prb/audit`
    (`packages/audit/src/chain-check.ts`) gives `ok` after the link. This is the audit test of the item
    (design §14) and the test of Review Focus line 3 for this change.
  - `TC-R1-115-17`: enable `PA1`: `200`, `RM` is equal, no new change row of `contact_request`. `PA2` creates
    with `replaces` = `RM`: `409` `request_not_open`. With no `replaces`: `201`, `waiting`, and the 2 new
    warnings are in `w.jobPayloads()`.
  - `TC-R1-115-18`: `w.seedRequests(PA1, 9 accounts)`, disable, enable, sign in again. Create: `201`. Create:
    `429` `daily_limit_reached` and no row. At `2026-12-28T18:30:00.000Z`: `201`. Assert first that the 9
    requests have `staff_disabled`.
  - `TC-R1-115-19`: after the disable, for `A1` (2 right codes from `sendCodes`) and for a candidate with no
    request: `complete` gives `422` `otp_invalid`; `codes` gives `202` and no code job. The 2 bodies are
    equal except the request ID, and the header names are equal. With the session of `A1`: the `GET` gives
    `{ open: false }`, the refuse gives `409` `request_not_open`. No answer text has `staff_disabled` or
    the name of `PA1`. `A1` keeps `9876500001`. Assert first that `RM` has `staff_disabled`.

  `apps/api/test/staff-disabled-requests-races.test.ts`:
  - `TC-R1-115-10`: the hook is a gate on `pg.Client.prototype.query` (the pattern of `recordWork` in
    `contact-request-work.ts`): it holds the statement `insert into public.audit_event` whose values have
    `staff.disable`. So the disable stops after the trigger and before its commit. Send the complete with
    the 2 right codes, wait until its connection has `wait_event_type` `Lock`, then open the gate. The
    complete: `422` `otp_invalid`. `A1` keeps `9876500001`, `sessionKeys(w)` of `A1` stay. `RM` has
    `staff_disabled`. `w.auditEvents('account.contact_change')` is empty. Both answers come in 5 s.
  - `TC-R1-115-15`: `w.admin({ notifier })` with a notifier that stops after the last warning is in the
    queue. Disable `PA1`, then continue. Run 1: `409` `request_not_open`, the request is ended by the
    disable, `warned_at` is null, no job with the template `contact_request_message_email`. Run 2 (the
    notifier stops, then throws): `503` `notice_failed`, `end_reason` stays `staff_disabled`. Then `codes`
    gives no code and `complete` gives `422`.

- [ ] **Step 3: the lists of D7 (red).** Add `'0035_staff_disabled_requests'` after `'0034_master_manage'`
      in: `packages/audit/test/anchor-migration.test.ts` (2 lists), `packages/db/test/` files
      `audit-default-rights`, `audit-redaction`, `candidate-account`, `delete-guard-runner`,
      `notification-log`, `staff-account`, `summary-migrate` (2 places), and
      `packages/summary/test/rebuild.test.ts`, `packages/test-world/src/support.test.ts`.
      `duplicate-check.test.ts`: `central: applied` 16, 15, 11 become 17, 16, 12. Add the trigger
      `contact_request_staff_disabled` (enabled `O`, no arguments; type 17, `qual` true, 1 column) to the
      trigger lists of `staff_account` in `audit-triggers.test.ts` and `staff-account.test.ts`. In
      `packages/db/test/contact-request-migration.test.ts`: add `'contact_request_staff_disabled'` to
      `FUNCTIONS` (after `contact_request_open`), and the grant check expects `[]` for the 2 trigger
      functions. Check: `grep -rn "0034_master_manage" packages apps --include=*.ts` shows 0035 after each
      list entry.
- [ ] **Step 4: run and see the failures.**
      `pnpm --filter @prb/db exec vitest run test/staff-disabled-requests.test.ts` and
      `pnpm --filter api exec vitest run test/staff-disabled-requests.test.ts test/staff-disabled-requests-races.test.ts`.
      Expected: the requests stay `waiting` (01, 02, 05, 06 control, 07 to 13, 16 to 19, 04 control, 10,
      15), `race()` gives `the second connection did not wait` (07, 08), and 20 and 21 do not find the
      function or the migration. TC-R1-115-03 is a guard and passes.
- [ ] **Step 5: commit.** 3 commits: `test(red): TC-R1-115-02, -03, -06 to -13, -20, -21 (db)`;
      `test(red): TC-R1-115-01, -04, -05, -10, -15 to -19 (api)`;
      `test(red): the lists of applied migrations expect 0035`. Push.
- [ ] **Step 6: write the migration** with the 3 parts above. The header comment gives the lock order of
      D2 and says that 0031's order "account row, then request row" now has the staff row first in the
      open. Put no comment in a function body that has the word `execute`.
- [ ] **Step 7: run.** The 2 commands of step 4, then `pnpm --filter @prb/db test`,
      `pnpm --filter @prb/audit test`, `pnpm --filter @prb/summary test`, `pnpm --filter @prb/test-world test`
      and `pnpm --filter @prb/repo-tests test`. Expected: all pass. Run the 2 race files 5 times: no result
      changes.
- [ ] **Step 8: commit.** `feat(db): the disable of a staff account ends its open contact change requests
    (0035)`. Push.

## Task 2: The number of open requests in the read of 1 staff account

**Interfaces:**

```ts
// packages/contact-requests/src/rules.ts
export type EndReason =
  | 'replaced'
  | 'value_changed'
  | 'value_taken'
  | 'on_hold'
  | 'linked'
  | 'notice_failed'
  | 'staff_disabled';
// packages/contact-requests/src/store.ts (export it from index.ts). Not a UUID: 0.
export async function countOpenOf(db: Db, staffId: string, now: Date): Promise<number>;
//   select count(*)::int ... where requested_by = ${staffId}::uuid and state = 'waiting' and expires_at > ${now}
// apps/api/src/staff/admin/staff-admin.service.ts
export type StaffDetailView = StaffView & { loginLock: LoginLockView; openContactRequests: number };
```

- [ ] **Step 1: tests (red).**
  - `packages/contact-requests/test/store.test.ts`, `TC-R1-115-22 (store) countOpenOf counts the open
requests of 1 staff member`: 3 open, 1 `waiting` row after its `expires_at`, 1 `cancelled`: 3. Another
    staff member with 1: 1. No request: 0. `'x'`: 0.
  - `apps/api/test/staff-disabled-requests-read.test.ts`, `TC-R1-115-22`: `SA1` reads
    `GET /admin/v1/staff/:id` of `PA1`, `PA2`, `PU1`: `openContactRequests` is 3, 1, 0. No item of
    `GET /admin/v1/staff` has the key. `PA1`, `PA2` and `PU1` read the account of `PA1`: `403` `forbidden`.
    No session: `401` `unauthorized`. No refused body has the key. Each `200` writes 1 event `staff.read`.
    The body has no request ID, and no mobile number or e-mail address of a candidate.
  - Change the present tests of the key list: `apps/api/test/staff-admin.test.ts` line 1155 (add
    `openContactRequests: 0`) and line 1198 (`[...VIEW_KEYS, 'loginLock', 'openContactRequests']`).
- [ ] **Step 2: run.** `pnpm --filter @prb/contact-requests test` and
      `pnpm --filter api exec vitest run test/staff-disabled-requests-read.test.ts test/staff-admin.test.ts`.
      Expected: `countOpenOf is not a function`, and `openContactRequests` is `undefined`.
- [ ] **Step 3: commit.** `test(red): TC-R1-115-22`. Push.
- [ ] **Step 4: code.** Add the type value and `countOpenOf`. In `StaffAdminService.get`, call
      `countOpenOf(trx, id, this.runtime.now())` inside the present `withAudit`, after the 404 check, and
      return it with the view. `list` does not change. The SQL is only in `packages/contact-requests/src/`.
- [ ] **Step 5: run.** The commands of step 2, then `pnpm --filter @prb/repo-tests test` and
      `pnpm typecheck`. Expected: pass.
- [ ] **Step 6: commit.** `feat(api): the read of 1 staff account gives the number of its open contact
    change requests`. Push.

## Task 3: A create that loses against the disable answers 401

**Interface:** `refusalOf(error: ContactRequestError, now: Date): HttpException` in
`apps/api/src/contact-request/admin/contact-request.service.ts` gets
`case 'staff_not_found': return new UnauthorizedException();`.

- [ ] **Step 1: tests (red)** in `apps/api/test/staff-disabled-requests-races.test.ts`:
  - `TC-R1-115-08` (api): the hook is `vi.spyOn(m.runtime().recentFactor, 'isRecent')` with a gate. It runs
    after `StaffGuard` and before transaction 1. `PA1` sends the create, the gate holds it, `SA1` disables
    `PA1` (`200`), the gate opens. The create: `401` `unauthorized`. No request row,
    `w.auditEvents('contact_request.create')` is empty, no job, and `m.logs` has no event
    `contact_request_admin_error`.
  - `TC-R1-115-14`: 20 runs. In each run: enable and sign in `PA1`, seed `RM` with codes, then
    `Promise.all` of the disable, the complete of `RM` and a create of `PA1` for a candidate with no
    request. The disable: `200`. No status is `500`. `PA1` has no `waiting` row. `RM` is `completed` and the
    account has the new number, or `RM` is `staff_disabled` and the account has the old number. The value
    `deadlocks` of `pg_stat_database` for `prb_central` is the same before and after the 20 runs. Each run
    is in its own hour (the limits), as TC-R1-105-57.
- [ ] **Step 2: run.** `pnpm --filter api exec vitest run test/staff-disabled-requests-races.test.ts`.
      Expected: TC-R1-115-08 gives `500` in place of `401`. TC-R1-115-14 can pass by chance: TC-R1-115-08
      is the sure red test.
- [ ] **Step 3: commit.** `test(red): TC-R1-115-08 (api), TC-R1-115-14`. Push.
- [ ] **Step 4: code.** Add the case. Change the comment of `create` (`401` when the account was disabled
      after the guard).
- [ ] **Step 5: run.** The command of step 2, 3 times, then `pnpm --filter api test`. Expected: pass.
- [ ] **Step 6: commit.** `fix(api): the create of a contact change request answers 401 when the staff
    account was disabled`. Push.

## Task 4: Console texts and components

**Interfaces:**

```ts
// apps/console/lib/messages.ts, CONTACT_TEXT.endReasonWords
staff_disabled: 'The staff account was disabled',
// apps/console/lib/staff-text.ts, STAFF_TEXT
openRequests: (count: number) => string,
//   0: 'This account has no open contact change requests.'
//   1: '1 open contact change request of this account ends now.'
//   n: `${n} open contact change requests of this account end now.`
// apps/console/lib/staff-view.ts
export type StaffDetailAnswer = StaffAccountView & {
  loginLock: { lockedSeconds: number; failures: number };
  openContactRequests: number;
};
// apps/console/components/staff/StaffActionForm.tsx: new optional prop
openRequests?: number | undefined; // disable only: the page gives it when the disable is offered
```

- [ ] **Step 1: tests (red).**
  - `apps/console/test/contact-components.test.tsx`, `TC-R1-115-23`: render `RequestTable`,
    `RequestDetail` and `HistoryTable` with 1 request `invalid` / `staff_disabled` and 1 `waiting`
    request. Each of the 3 has `Not valid` and `The staff account was disabled`. None has `staff_disabled`
    or `Unknown`. The row of the `waiting` request has `Waiting` and no `<small>`.
  - `apps/console/test/staff-account.test.tsx`, `TC-R1-115-24`: the disable page with `openContactRequests`
    0, 1 and 3 shows the right sentence 1 time, before the button `Disable the account` in the HTML, and
    the present text `cannot sign in after this. All sessions of this account end now. The permissions
stay.`. The page of an account that is already disabled (the form with `This account is already
disabled.`), and the `enable`, `role` and `totp-reset` pages with 3, have none of the 3 sentences
    (look for `contact change request`).
  - Add `openContactRequests: 0` to the fixtures (`staff-account.test.tsx` line 73, `staff-view.test.ts`
    line 87).
- [ ] **Step 2: run.** `pnpm --filter console exec vitest run test/contact-components.test.tsx
    test/staff-account.test.tsx`. Expected: `Unknown` in place of the reason, the list has no reason, and
      the pages have no sentence.
- [ ] **Step 3: commit.** `test(red): TC-R1-115-23, TC-R1-115-24`. Push.
- [ ] **Step 4: code.** The 2 texts. `RequestTable`: `state: <StateText state={item.state}
    endReason={item.endReason} />` (remove the import of `stateWord` if it has no other use).
      `StaffActionForm`: when `action === 'disable'` and `openRequests !== undefined`, show
      `<p>{STAFF_TEXT.openRequests(openRequests)}</p>` after `Effect` and before the form. The page
      `app/staff/[id]/[action]/page.tsx` passes `openRequests={account.openContactRequests}` only when
      `action === 'disable'` and `already === undefined`.
- [ ] **Step 5: run.** `pnpm --filter console test`, `pnpm lint`, `pnpm typecheck`. Expected: pass.
- [ ] **Step 6: commit.** `feat(console): the end reason "staff account disabled" and the number of open
    requests on the disable page`. Push.

## Task 5: Console end-to-end test

- [ ] **Step 1: test.** `apps/console/e2e/admin/staff-disabled-requests.spec.ts`, `TC-R1-115-25`, with
      `contactWorld`, `createRequest` (`contact-world.ts`) and `openAction`, `confirm`, `noticeOf`
      (`staff-pages.ts`). `PA1` has 2 open requests. `SA1` opens `Disable the account`: the page has `2
    open contact change requests of this account end now.`. `PA1` opens 1 more request. `SA1` enters
      the reason and confirms: the notice is `The account is disabled. Its sessions ended.`. The list of
      all requests shows the 3 requests with `Not valid` and `The staff account was disabled`, and the
      detail of 1 request shows the same. The filter for the open requests shows none of the 3.
      `AxeBuilder` gives 0 violations on the confirmation page and on the list (the pattern of
      `contact-a11y.spec.ts`).
- [ ] **Step 2: run.** `pnpm --filter console test:e2e -- staff-disabled-requests`. Expected: pass (tasks 1
      to 4 are there). To see it fail first, run it 1 time on the commit before task 4: the sentence is
      not there.
- [ ] **Step 3: commit.** `test(e2e): TC-R1-115-25`. Push. If the test is written before task 4, commit it
      as `test(red): TC-R1-115-25` before the commit of task 4, step 6.

## Task 6: Documents (each in its own small commit)

- [ ] **README.md.** A new part `### The migration 0035_staff_disabled_requests` after the part of 0034: what
      the trigger does, the lock order of D2, and the runbook line of D3: "After the migration, a super
      admin opens the list of all requests with the filter for the open requests, and cancels each
      request of a staff account that is disabled. The migration changes no request." In the part of the
      contact change requests: the end reason `staff_disabled`, the `401` of the create, and the key
      `openContactRequests` of `GET /admin/v1/staff/:id`. Commit: `docs: README for R1-115`.
- [ ] **Design §7** (the line "A request is `waiting`, ..."): add to the list of `invalid`: "or the staff
      account that opened it was disabled (R1-115; owner answer Q14 of 2026-12-23)". This records an owner
      answer. It changes no decision. Commit: `docs(design): §7, a disable ends the open requests`.
- [ ] **ROADMAP.md**, only the row R1-115: the state and the pull request link when the draft pull request
      is open. The lead sets `done`. Commit: `docs(roadmap): R1-115`.
- [ ] **Last checks.** `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`. Each of the 25 IDs is
      in a test name: `grep -rhoE "TC-R1-115-[0-9]{2}" packages apps | sort -u | wc -l` gives 25. Then the
      item gate, the 19 CI checks and the draft pull request with the gate result and the 2 owner
      questions.

## Test case map

| Task    | Test cases                                                    |
| ------- | ------------------------------------------------------------- |
| 1 (db)  | 02, 03, 06, 07, 08 (db), 09, 10 (db part), 11, 12, 13, 20, 21 |
| 1 (api) | 01, 04, 05, 10, 15, 16, 17, 18, 19                            |
| 2       | 22                                                            |
| 3       | 08 (api), 14                                                  |
| 4       | 23, 24                                                        |
| 5       | 25                                                            |

Audit (design §14): TC-R1-115-16, and 03, 04, 05, 06, 17 for "no audit row when nothing changes". Caller
without the permission (design §16): TC-R1-115-04 (d), (e) and TC-R1-115-22.

## Owner questions for the pull request

1. **A role change that removes the right to open requests.** (b) is built: only a disable ends the
   requests (TC-R1-115-06). Size of (a): 1 more central migration with a trigger `after update of role on
staff_account` (when the old role is `super_admin` or `prb_admin` and the new role is not), and the
   role in the locked check of `contact_request_open` (`and s.role in ('super_admin', 'prb_admin')`).
   Today the SQL does not check the role: only the API guard does. The 2 roles come from
   `'candidate.contact_change'` in `packages/staff/src/catalogue.ts`, so a repo test must keep the SQL
   list and the catalogue equal. The race argument is the same: the `UPDATE` of `role` takes `FOR NO KEY
UPDATE` on the staff row, which waits for the `FOR SHARE` of the open, and `changeRoleOnce` already
   takes the advisory lock 7265. Open points: the end reason (`staff_disabled` or a new value) and 1
   sentence on the role page. Work: about 6 database cases, 2 API cases, 1 console case, README. About 1
   day. Recommendation: (b) now, (a) as a new item if the owner wants it.
2. **A message to the candidate when the request ends.** (a) is built: no message; a PRB admin contacts
   the candidate and opens a new request (TC-R1-115-01, -17). (b) an e-mail needs a new template and a
   decision about the address (the old address can be the lost one). Recommendation: (a).

## Notes for the lead (no design conflict)

- `ReviewService.cancel` does not map `staff_not_found`: a super admin whose account is disabled between
  `StaffGuard` and `contact_request_end` gets `500`. No test case covers it, and D4 names only the create.
  The same 1-line mapping (`401`) is possible in task 3 if the lead wants it.
- TC-R1-115-03 and the refusals of TC-R1-115-04 are guards: they pass before the migration. The red
  commits fail through the other cases and the controls.

## Design conflicts

None. Design §7 does not yet name the end by a disable, but the owner answer Q14 of 2026-12-23 decides it,
and task 6 writes it into §7.
