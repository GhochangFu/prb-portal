# R1-68 First Complete Application Stays Valid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** In each drive, only the first complete application of a group of linked candidate
accounts stays valid. The system holds the others (`application.state = 'held'`). A hold starts at
the submit of a complete application, or at a new link. After an unlink, the system lifts a hold
that has no reason. A PRB admin or a super admin sees the queue of the open holds of 1 drive and
decides each hold (`release` or `cancel`) with a reason. Each data change is in the audit log.

**Architecture:** The item has 8 parts.

- **`@prb/db` (change).** Drive migration `0016_application_hold.sql` (the table
  `application_hold`). Central migration `0025_hold_check_work.sql` (the table `hold_check_work`
  and the trigger `hold_check_enqueue` on `candidate_link`).
- **`@prb/audit` (small change).** 2 new functions: `addAuditEvent` and `withAuditContext`. A
  transaction of the rule writes 0 to n audit events. `withAudit` writes exactly 1.
- **`@prb/staff` (small change).** The code `hold.decide`, built-in for `prb_admin`.
- **`@prb/holds` (new package, `packages/holds`).** The pure rule `holdPlanOf`. The store of
  `application_hold` and of the 3 state changes of `application`. The function `holdCheckOfAccount`
  that the submit calls (R1-18 calls it later, after a paid result). The worker step
  `runHoldCheck` and the job `runHoldCheckJob`.
- **`apps/api`, candidate group (1 small change).** `application-submit.service.ts` calls
  `holdCheckOfAccount` in its transaction, after `markDraftSubmitted`.
- **`apps/api`, admin group (new module `apps/api/src/hold`).** 3 routes for the queue, 1 hold and
  the decision.
- **`apps/worker` (change).** The queue `hold-check` with its processor and its scheduler (each
  5 s).
- **`apps/console`, `apps/portal`, `@prb/summary`, `@prb/ui` (change).** The screen "Held
  applications". The text "Cancelled" on "My applications".

Applications are in 1 database for each drive. Links are in the central database. No transaction
covers both. So the link and the unlink write work rows in the central database (in their own
transaction, by a trigger), and the worker does the re-check in each ready drive database.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, NestJS 12, class-validator,
Kysely 0.29, `pg` 8, PostgreSQL 16, Redis 7, BullMQ, Next.js, Vitest 5 with V8 coverage,
Testcontainers 12, supertest, Playwright. No new outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §11.1 item 11, §11.2,
§14, §16. Test cases:
`docs/superpowers/plans/items/R1-68-first-complete-valid.test-cases.md` (83 cases, TC-R1-68-01 to
TC-R1-68-83). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** The lead agent changes the row R1-68 of `ROADMAP.md`. No task of this plan changes
`ROADMAP.md`.

---

## Status of the rules

The design gives 2 sentences (§7): "In each drive, only the first complete application stays
valid. The system holds the others for a decision by the PRB admin." The owner answer OQ10 of #83
(2026-12-15) adds the state `held`, the queue for each drive and the decision. All other values
(A1 to A6 and the "proposed values" of the test-case file) are **assumptions**. The owner did not
approve them. This plan is made to these assumptions. The questions go to the owner in the pull
request (see "Design conflicts and open questions").

## Global Constraints

From `docs/superpowers/plans/2026-12-05-release-1-build-plan.md`. Each task obeys them.

- A module never reads the tables of another module (spec §5.1). Only `packages/holds/src` has SQL
  for `application_hold` and `hold_check_work`. Only `packages/duplicates/src` has SQL for
  `candidate_link`: this item reads the links only with `linkedAccountsOf`. See conflict C1 for
  the table `application`.
- No dynamic SQL from user input. All queries use parameters (spec §16). No `sql.raw`, `sql.lit`,
  `sql.id`, `sql.ref`, `sql.table`, `.unsafe(` or `console.log` in `packages/holds/src` and
  `apps/api/src/hold`.
- Each endpoint checks the login and the permission on the server (spec §16).
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Test data is synthetic. No connection to a legacy database.
- Repository text follows the repository style.

Limits of this item (lead agent decisions):

- Migration numbers: drive `0016` and central `0024` only. Do not change an existing migration
  file. Before the merge request, the lead agent checks `main` for a higher number.
- `apps/api/src/application/application-submit.service.ts`: R1-61 and R1-17 also change this file.
  The change of this item is 1 import line, 1 call, 1 field of the result and 1 log call (Task 6).
  The file keeps its 95 % line coverage (`packages/repo-tests/src/coverage-thresholds.test.ts`).
- Never log a candidate value (owner log rule). A log line of this item has only `event`,
  `driveCode`, `holdId`, `trigger` or `decision`, `actorId` (staff ID, decision only), `workId`,
  `requestId`, counts, and `errorName` / `errorCode`.
- New i18n keys only (`packages/ui/i18n/en.json`, `bn.json`). No existing key or value changes.
  The Bengali text is a draft for the Board's Bengali reader.
- Do not change `.github/workflows/ci.yml`. The menu links "Dashboard", "My applications" and
  "Admit cards" of the portal stay.
- Zero fee (owner, 2026-12-15): no payment step. "Complete" is `isApplicationComplete` of
  `@prb/application` (`submitted` and `not_required` or `paid`).

## Review Focus

The build plan Review Focus has 5 lines. No line names R1-68. So this plan copies no Review Focus
line. The related line 3 ("Someone changes data with direct SQL") is owned by R1-03; TC-R1-68-14
(i) shows it again for the new table.

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **New package `@prb/holds`.** The rule runs in the API (submit, decision) and in the worker (re-check). `apps/api/src/application/application.store.ts` cannot serve the worker. Copy the 5 configuration files of `packages/duplicates` (`package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`, `vitest.config.ts`). Dependencies: `@prb/accounts`, `@prb/application`, `@prb/audit`, `@prb/duplicates`, `kysely`. Dev dependencies as `packages/duplicates`. `holdPlanOf` is in this package, not in `@prb/application` (the test-case file gives the place as a proposed value): `@prb/application` has a browser entry and no database code.                                             |
| D2  | **Central and drive.** Central migration `0024` adds the trigger `hold_check_enqueue` on `candidate_link`: 1 work row for each of the 2 accounts at an insert, and at an update that sets `unlinked_at`. The function runs with the rights of the caller (as `duplicate_check_enqueue` of `0010`). `apps/api/src/duplicate` and `packages/duplicates/src` do not change.                                                                                                                                                                                                                                                                                                                                    |
| D3  | **Locks (drive database, advisory, transaction scope).** `HOLD_ACCOUNT_LOCK = 7268`: 1 key for each account, `pg_advisory_xact_lock(7268, hashtext(<account id>))`. `HOLD_RULE_LOCK = [7269, 1]`: 1 key for each drive database. The order is always: account keys (in ascending order of the hash), then the rule key. (a) The submit takes the key of its own account, then reads the links, then takes the rule key only if the account has a linked account. A submit of an account with no link never waits for another account. (b) The worker takes the account key of each account of the group, then the rule key. (c) The decision takes only the rule key. The keys `7262` to `7267` are in use. |
| D4  | **Why the submit reads the links after its account key.** A link that commits before the read is in the read. A link that commits after the read has work rows, and the worker waits for the account key, so it sees the application row of the submit. 2 linked accounts that submit at the same time both take the rule key: the second sees the committed row of the first (read committed).                                                                                                                                                                                                                                                                                                             |
| D5  | **The rule is 1 function for all triggers.** `applyHoldRule` reads the members with `select ... for update`, calls `holdPlanOf`, and applies the plan. So in a submit transaction the rule can hold the application of the other account, when that application has the later `submitted_at` (TC-R1-68-31).                                                                                                                                                                                                                                                                                                                                                                                                 |
| D6  | **Audit.** `withAudit` writes exactly 1 `audit_event`. The submit transaction needs 2 events (`application.submitted` and `application.held`). The worker transaction needs 0 to n events. New in `@prb/audit`: `addAuditEvent(trx, context)` and `withAuditContext(db, actor, fn, options)`. `packages/repo-tests/src/audit-event-boundaries.test.ts` stays true: only `packages/audit/src` inserts into `audit_event`. The `audit_change` rows of a transaction keep the actor context of the transaction (in a submit: the candidate). The event `application.held` has `actor_role` `system`.                                                                                                           |
| D7  | **Worker step.** 1 work row = 1 central `withAudit` transaction (`read committed`, action `hold.check`, actor `system`): claim the row (`for update skip locked`), read the group, run the rule in each ready drive (1 drive transaction for each drive, `withAuditContext`), mark the row. An error of a drive rolls back the central transaction: the row stays, the next run tries again. The rule is idempotent, so the drives that passed are safe. In 1 batch, a second work row of an account whose group passed is only marked, and a second work row of an account whose group failed is left with no second log line (TC-R1-68-40: 1 line).                                                       |
| D8  | **Database access.** The worker uses `openAuditDatabases` of `@prb/audit` (central pool and 1 pool of 2 for each drive that has work; `open(ref)` makes a new pool at each call, so the job keeps 1 pool for each database name in a `Map`). The admin group uses `DriveConnectionsHolder` of `apps/api/src/application/drive-connections.provider.ts` with its own token `HOLD_DRIVES` in `HoldModule`. No new setting: `DRIVE_POOL_MAX` and `CENTRAL_DATABASE_URL` exist.                                                                                                                                                                                                                                 |
| D9  | **A decided hold never changes.** Trigger `application_hold_decided_once` of `0016`: an update of a row whose old `status` is not `open` fails with `23514` (as `candidate_link_unlink_once` of R1-50). TC-R1-68-14 gets the part (j) for it (test-case addition).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D10 | **`trigger` values** are `submit` and `link`. R1-18 adds its value with its own migration and calls `holdCheckOfAccount`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D11 | **Queue item names.** `name` is `application.name` (the name at the submit). `registrationNo` comes from `findAccountIdentities` of `@prb/accounts` (central). `decidedBy.name` comes from `findStaffById` of `@prb/staff`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D12 | **An admin route error** that is not an `HttpException` gives 1 log line `hold_admin_error` and `500` (also when the drive database does not answer).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D13 | **Candidate text.** `applicationKindOf` of `@prb/summary/next-action` gets the kind `cancelled` (exact match of the state `cancelled`). `held` stays `other` ("In process").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D14 | **Console texts** are English constants in `apps/console/lib/messages.ts` (`HOLD_TEXT`), as `DUPLICATE_TEXT` of R1-26. The menu label is in `packages/ui/src/console/text.ts`. Only `applications.state.cancelled` goes into `packages/ui/i18n`.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D15 | **Test time.** The world `W68` uses the clock of the submit world (`T1` = `2024-03-10T06:30:00.000Z`, `setClock`). After each change of the clock, log in again (rule of `submit-world.ts`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Notes for the lead agent

1. **Existing tests that change** (each in the task that causes it; list them in the PR body):
   - Lists of applied migrations (Task 1): each test file with `'0019_candidate_link_reason'` gets
     `'0025_hold_check_work'` after it, and each file with `'0014_draft_summary_outbox'` gets
     `'0016_application_hold'` after it. Find them with
     `grep -rn "'0019_candidate_link_reason'\|'0014_draft_summary_outbox'" packages apps --include=*.ts`.
     R1-61 (`0020`) and R1-17 (`0015`) change the same lines: expect a merge conflict in these
     lists.
   - `TC-R1-08-01` and `TC-R1-03-21` (`packages/db/test/duplicate-check.test.ts`,
     `packages/db/test/audit-triggers.test.ts`): the new tables and the trigger
     `hold_check_enqueue`.
   - `TC-R1-08-58` (`apps/api/test/duplicate-decision.test.ts`): plus 2 `INSERT` on
     `hold_check_work`. `TC-R1-50-13` (`apps/api/test/unlink.test.ts`): 1 event and 4 changes.
   - `TC-R1-50-04` and each test that reads the full list `PRB_ADMIN_PERMISSIONS` (Task 3).
   - `TC-R1-24-32`, `TC-R1-28-63` (`apps/console/test/navigation.test.ts`,
     `apps/console/test/audit-view.test.ts`): the key `holds` (Task 12).
   - `TC-R1-16-08` (`packages/repo-tests/src/application-submit-source.test.ts`): the list of the
     files with `application_no` gets `packages/holds/src/store.ts` (Task 5).
   - R1-23 tests of `applicationKindOf` that give `cancelled` as an "other" state (Task 11).
2. **`packages/http`**: the 2 codes `hold_not_found` and `hold_already_decided` need 2 lines in
   the type `HttpErrorCode` (`packages/http/src/error.filter.ts`), as R1-50 did.
3. **Test resets.** `apps/api/test/duplicate-world.ts` and
   `apps/console/e2e/admin/duplicate-world.ts` delete `candidate_account` rows. They must delete
   `hold_check_work` before (Task 1 step 4).
4. **Order.** Tasks 1, 2, 3, 4 have no shared file and can run in parallel. Task 5 needs 1, 2, 4.
   Task 6 needs 5. Task 7 needs 5. Task 8 needs 7. Task 9 needs 3, 5, 6. Task 10 needs 7, 9.
   Task 11 needs 6 and 10. Tasks 12 and 13 need 10. Task 14 needs all. Task 15 is last.
5. **TDD gaps and test-case edits** are in the section "Test-case edits" at the end.

## File structure

```
packages/db/migrations/drive/0016_application_hold.sql        new
packages/db/migrations/central/0025_hold_check_work.sql       new
packages/db/test/application-hold-migration.test.ts           new (TC-R1-68-12..15)
packages/{audit,db,summary,test-world,repo-tests}/...         change: lists of applied migrations
packages/audit/src/with-audit.ts, src/index.ts                change (addAuditEvent, withAuditContext)
packages/audit/test/audit-context-events.test.ts              new
packages/staff/src/catalogue.ts                               change
packages/staff/test/catalogue.unit.test.ts                    change (TC-R1-68-10)
packages/http/src/error.filter.ts                             change (2 codes)
packages/holds/package.json, tsconfig*.json, turbo.json, vitest.config.ts   new
packages/holds/src/index.ts                                   new
packages/holds/src/plan.ts                                    new (holdPlanOf)
packages/holds/src/store.ts                                   new (drive SQL)
packages/holds/src/rule.ts                                    new (applyHoldRule, holdCheckOfAccount, decideHold)
packages/holds/src/work.ts                                    new (central SQL of hold_check_work)
packages/holds/src/check.ts                                   new (runHoldCheck)
packages/holds/src/job.ts                                     new (runHoldCheckJob)
packages/holds/test/plan.unit.test.ts                         new (TC-R1-68-01..09)
packages/holds/test/rule.test.ts                              new
packages/holds/test/check.test.ts                             new
apps/api/src/application/application-submit.service.ts        change (small)
apps/api/src/hold/hold.module.ts, hold.controller.ts,
  hold.service.ts, hold.dto.ts, hold-cursor.ts, tokens.ts     new
apps/api/src/groups.ts                                        change (HoldModule in `admin`)
apps/api/test/hold-world.ts                                   new (W68)
apps/api/test/hold-grant.test.ts                              new (TC-R1-68-11)
apps/api/test/hold-submit.test.ts                             new (TC-R1-68-16..25, -27, -28)
apps/api/test/hold-submit-errors.test.ts                      new (TC-R1-68-30..32)
apps/api/test/hold-link.test.ts                               new (TC-R1-68-33..41)
apps/api/test/hold-unlink.test.ts                             new (TC-R1-68-42..46)
apps/api/test/hold-queue.test.ts                              new (TC-R1-68-29, -50..55)
apps/api/test/hold-decision.test.ts                           new (TC-R1-68-26, -56..66, -71)
apps/api/test/hold-access.test.ts                             new (TC-R1-68-47..49, -67..70)
apps/api/test/hold-candidate.test.ts                          new (TC-R1-68-72, -73)
apps/api/test/hold-cursor.unit.test.ts                        new
apps/api/test/e2e/hold-flows.e2e.test.ts                      new (TC-R1-68-82)
apps/worker/src/queues.ts, src/worker.ts                      change
apps/worker/src/processors/hold.processor.ts                  new
apps/worker/test/hold-jobs.test.ts                            new
packages/summary/src/next-action.ts                           change (kind `cancelled`)
packages/summary/test/next-action.unit.test.ts (the R1-23 file of `nextActionOf`)   change (TC-R1-68-75)
apps/portal/components/applications/state-text.ts             change
apps/portal/test/applications-screen.test.ts                  change (TC-R1-68-74)
packages/ui/i18n/en.json, bn.json                             change (1 new key)
packages/ui/src/console/text.ts                               change (key `holds`)
apps/console/lib/navigation.ts, messages.ts,
  admin-api.server.ts, form-token.server.ts                   change
apps/console/lib/hold-view.ts                                 new
apps/console/app/holds/page.tsx                               new
apps/console/app/holds/[drive]/[id]/page.tsx, not-found.tsx   new
apps/console/app/holds/[drive]/[id]/act/route.ts              new
apps/console/components/holds/HoldDriveForm.tsx, HoldTable.tsx,
  HoldDetail.tsx, HoldDecisionForm.tsx, HoldNotice.tsx        new
apps/console/test/hold-view.test.ts, hold-api.test.ts,
  hold-act-route.test.ts, hold-components.test.tsx            new
apps/console/e2e/admin/hold-world.ts, holds-flow.spec.ts,
  holds-access.spec.ts, holds-keyboard.spec.ts                new (TC-R1-68-77..80, -83)
apps/portal/e2e/profile/applications/held.spec.ts             new (TC-R1-68-81)
packages/repo-tests/src/hold-boundaries.test.ts               new
packages/repo-tests/src/hold-docs.test.ts                     new (TC-R1-68-76)
README.md                                                     change
```

## Commands

Each command runs with Node.js 24: put `PATH=/opt/node24/bin:$PATH` before it. Docker runs for
Testcontainers. Run a test file from the folder of its package:

```
cd /home/user/prb-portal/<package folder> && PATH=/opt/node24/bin:$PATH pnpm exec vitest run <file>
```

When an export of a package changes, build the workspace first:
`cd /home/user/prb-portal && PATH=/opt/node24/bin:$PATH pnpm build`.

Each commit message ends with the 2 attribution lines that the lead agent gives.

---

## Task 1: The migrations `0016_application_hold` and `0025_hold_check_work`

**Files:**

- Create: `packages/db/migrations/drive/0016_application_hold.sql`
- Create: `packages/db/migrations/central/0025_hold_check_work.sql`
- Create: `packages/db/test/application-hold-migration.test.ts`
- Modify: the lists of applied migrations (Notes 1), `packages/db/test/audit-triggers.test.ts`
  (the key map: `application_hold: ['id']`, `hold_check_work: ['id']`; the table lists),
  `packages/db/test/duplicate-check.test.ts` (`TC-R1-08-01`: the trigger `hold_check_enqueue` on
  `candidate_link` when all files run), `apps/api/test/duplicate-world.ts` and
  `apps/console/e2e/admin/duplicate-world.ts` (the reset).

**Interfaces:** No TypeScript interface. The SQL of the 2 files:

```sql
-- 0016_application_hold.sql
-- R1-68 (design §7, §14, §16; owner answer OQ10 of 2026-12-15): 1 row for each hold of an
-- application. application_id is the held application; valid_application_id is the first complete
-- application of the link group at the time of the last check. decided_by is a staff ID of the
-- central database (no foreign key). The runner adds the audit triggers after this file.
create table application_hold (
  id                   uuid        not null,
  application_id       bigint      not null,
  valid_application_id bigint      not null,
  trigger              text        not null,
  held_at              timestamptz not null,
  status               text        not null default 'open',
  decided_at           timestamptz,
  decided_by           uuid,
  decision_reason      text,
  constraint application_hold_pkey primary key (id),
  constraint application_hold_application_id_fkey
    foreign key (application_id) references application (id),
  constraint application_hold_valid_application_id_fkey
    foreign key (valid_application_id) references application (id),
  constraint application_hold_trigger_check check (trigger in ('submit', 'link')),
  constraint application_hold_status_check
    check (status in ('open', 'released', 'cancelled', 'lifted')),
  constraint application_hold_self_check check (application_id <> valid_application_id),
  constraint application_hold_decision_check check (
    (status = 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 0)
    or (status in ('released', 'cancelled')
      and num_nonnulls(decided_at, decided_by, decision_reason) = 3)
    or (status = 'lifted' and decided_at is not null
      and num_nonnulls(decided_by, decision_reason) = 0)),
  constraint application_hold_reason_check
    check (decision_reason is null or char_length(decision_reason) between 1 and 1000)
);
create unique index application_hold_open_key on application_hold (application_id)
  where status = 'open';
create index application_hold_queue_idx on application_hold (held_at, id) where status = 'open';
create index application_hold_application_idx on application_hold (application_id);

-- A decided or lifted hold never changes (planner decision D9).
create function application_hold_decided_once() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.status <> 'open' then
    raise exception 'application_hold_decided' using errcode = '23514',
      constraint = 'application_hold_decided_once';
  end if;
  return new;
end $$;
create trigger application_hold_decided_once before update on application_hold
  for each row execute function application_hold_decided_once();
revoke all on function application_hold_decided_once() from public;

revoke all on application_hold from public, prb_app, prb_read;
grant select, insert on application_hold to prb_app;
grant update (valid_application_id, status, decided_at, decided_by, decision_reason)
  on application_hold to prb_app;
grant select on application_hold to prb_read;
```

```sql
-- 0025_hold_check_work.sql
-- R1-68: the work items of the hold re-check. A new link and an unlink of candidate_link write 1
-- row for each of the 2 accounts, in the transaction of the change (an outbox row in PostgreSQL,
-- design §15). The worker sets processed_at. Only packages/holds/src reads and changes this table.
create table hold_check_work (
  id           bigint      generated always as identity,
  account_id   uuid        not null,
  created_at   timestamptz not null default now(),
  processed_at timestamptz,
  constraint hold_check_work_pkey primary key (id),
  constraint hold_check_work_account_id_fkey foreign key (account_id)
    references candidate_account (id)
);
create index hold_check_work_pending_idx on hold_check_work (id) where processed_at is null;

revoke all on hold_check_work from public, prb_app, prb_read;
grant select, insert on hold_check_work to prb_app;
grant update (processed_at) on hold_check_work to prb_app;
grant select on hold_check_work to prb_read;

-- The function runs with the rights of the caller (prb_app has INSERT on the work table).
create function hold_check_enqueue() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' or (old.unlinked_at is null and new.unlinked_at is not null) then
    insert into public.hold_check_work (account_id) values (new.account_a), (new.account_b);
  end if;
  return null;
end $$;
revoke all on function hold_check_enqueue() from public;
create trigger hold_check_enqueue after insert or update of unlinked_at on candidate_link
  for each row execute function hold_check_enqueue();
```

- [ ] **Step 1: Write the failing tests** in `packages/db/test/application-hold-migration.test.ts`
      (the pattern of `packages/db/test/application-file-migration.test.ts` and
      `packages/db/test/duplicate-check.test.ts`: `filesBefore`, `runCli`, `asMigrator`,
      `inTestActor`, `refusal`, `changesOf`, `chainProblems`). The helper `seedRow(no, candidate,
state, paymentState, submittedAt)` inserts 1 submitted `application` row as the superuser
      with all columns of `application_submitted_check` and a fee that agrees with
      `application_fee_payment_check`.
  - `it('TC-R1-68-12 the drive migration adds application_hold, keeps the application rows, and a second run applies nothing')`:
    a drive database with each drive file before `0016_application_hold` and 2 `seedRow` rows.
    `runCli(['migrate'])` is `0`, and the lines of the drive contain `applied 1` and
    `  0016_application_hold`. The columns of `application_hold` are exactly the 9 columns of
    "Interfaces" with their types. The second run is `0` with `applied 0`.
    `select table_name, problem from audit_trigger_problems()` gives `[]`. The 2 application rows
    are equal to the rows of before (`state` `submitted`). `application_hold` has 0 rows.
  - `it('TC-R1-68-13 prb_app can read and add a hold and update only the 5 decision columns')`:
    2 `seedRow` rows (`TN24000001` at `T1`, `TN24000002` at `T1+60`, the second with `state`
    `held`) and 1 open hold of the second row that names the first (inserted as `prb_migrator`).
    `has_table_privilege('prb_app', 'public.application_hold', $1)`: `SELECT` and `INSERT` are
    `true`; `DELETE`, `TRUNCATE` are `false`. `has_column_privilege(..., 'UPDATE')` is `true`
    exactly for `valid_application_id`, `status`, `decided_at`, `decided_by`, `decision_reason`.
    As `prb_app`, each statement has SQLSTATE `42501`: (a) `delete from application_hold`; (b)
    `truncate application_hold`; (c) `update application_hold set application_id = <id of row 1>`;
    (d) `update application_hold set held_at = now()`; (e)
    `update application_hold set trigger = 'link'`. The owner of `application_hold` is not
    `prb_app`. `prb_read` has `SELECT` `true` and `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` `false`.
    The hold row is equal to the row of before.
  - `it('TC-R1-68-14 the database refuses a bad hold row, and a change with SQL is in the audit log')`:
    the state of TC-R1-68-13. As `prb_migrator`: (a) insert a second hold with `status` `open` for
    the same `application_id`: `23505`. (b) `status = 'released'` with `decided_at` only; (c)
    `status = 'lifted'` with `decided_by` set; (d) `status = 'done'`; (e) `decision_reason = ''`;
    (f) a `decision_reason` of 1001 times `a` (with `status` `released`, `decided_at`,
    `decided_by`); (g) `valid_application_id = application_id`: each `23514`. (h)
    `application_id = 999999`: `23503`. (i) `status = 'cancelled'`, `decided_at = now()`,
    `decided_by = <a random uuid>`, `decision_reason = 'sql'`: no error;
    `changesOf('application_hold')` has 1 new row `UPDATE` with `db_user` `prb_migrator`. (j)
    (D9) after (i), `update application_hold set status = 'open', decided_at = null, decided_by =
null, decision_reason = null`: `23514`. `chainProblems()` is
    `{ audit_event: 0, audit_change: 0 }`.
  - `it('TC-R1-68-15 the central migration adds hold_check_work and its trigger, and a second run applies nothing')`:
    a central database with each central file before `0025_hold_check_work`. The first run gives
    `0` with `central: applied 1` and `  0025_hold_check_work`; the second `central: applied 0`.
    `audit_trigger_problems()` gives `[]`. As `prb_app`: `delete from hold_check_work` and
    `update hold_check_work set account_id = <random uuid>` each fail with `42501`;
    `has_column_privilege('prb_app', 'public.hold_check_work', 'processed_at', 'UPDATE')` is
    `true`. With 2 seeded accounts, 1 entry and 1 staff account: an insert of a `candidate_link`
    row (as `prb_migrator`) makes exactly 2 `hold_check_work` rows (the 2 accounts,
    `processed_at` null); an update that sets the 4 unlink columns makes 2 more; an update of the
    same row that changes no column makes none.
  - Add the 2 migration names to the lists of "Files". Change `TC-R1-08-01` and `TC-R1-03-21` for
    the new tables and the new trigger.
- [ ] **Step 2: Run and see the failure.**
      `cd /home/user/prb-portal/packages/db && PATH=/opt/node24/bin:$PATH pnpm exec vitest run test/application-hold-migration.test.ts`.
      Expected: `TC-R1-68-12` and `TC-R1-68-15` fail (`applied 1` is not in the lines: the run
      applies 0). `TC-R1-68-13` and `TC-R1-68-14` fail (the relation `application_hold` does not
      exist, SQLSTATE `42P01`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-12, TC-R1-68-13, TC-R1-68-14, TC-R1-68-15`
- [ ] **Step 4: Write the 2 migration files** with the SQL of "Interfaces". In the 2 reset
      functions of "Files", add `delete from public.hold_check_work` before the delete of
      `candidate_link` (and before each delete of `candidate_account`).
- [ ] **Step 5: Run all tests of the packages.** `pnpm build` at the root. Then
      `pnpm exec vitest run` in `packages/db`, `packages/audit`, `packages/summary`,
      `packages/test-world`, `packages/repo-tests`. Expected: all pass. If a test fails because of
      a list or a count of migrations, tables or triggers that "Files" does not name, add the new
      names there.
- [ ] **Step 6: Commit.** `feat(db): application_hold (drive 0016) and hold_check_work (central 0024)`

## Task 2: `@prb/audit`: more than 1 event in a transaction

**Files:**

- Modify: `packages/audit/src/with-audit.ts`, `packages/audit/src/index.ts`
- Create: `packages/audit/test/audit-context-events.test.ts`
- Modify (only if it lists the exports or the files of the package):
  `packages/repo-tests/src/audit-files.test.ts`

**Interfaces:**

```ts
// The actor fields of a transaction: the 7 prb.* settings.
export type AuditActorContext = Pick<
  AuditContext,
  'actorId' | 'actorRole' | 'ip' | 'device' | 'requestId' | 'reason' | 'orderNo'
>;

// 1 more audit_event row in the transaction of withAudit or withAuditContext. The context is
// checked with validateAuditContext. The settings of the transaction do not change. A value that
// is not plain JSON throws a TypeError.
export async function addAuditEvent<DB>(trx: Transaction<DB>, context: AuditContext): Promise<void>;

// As withAudit: 1 transaction, the 7 settings of the actor for this transaction only. It writes
// no audit_event row: fn writes each event with addAuditEvent (0 to n events). For a step that
// can find no change (R1-68).
export async function withAuditContext<DB, T>(
  db: Kysely<DB>,
  actor: AuditActorContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
  options?: { isolationLevel?: 'read committed' },
): Promise<T>;
```

`withAudit` keeps its signature and its behaviour. Move the `set_config` statement and the insert
statement into 2 private functions that the 3 exported functions use.

- [ ] **Step 1: Write the failing tests** (the world of `packages/audit/test`, as the tests of
      `withAudit`):
  - `it('TC-R1-68-17 (audit) addAuditEvent writes a second event with its own actor in the transaction of withAudit')`:
    `withAudit` with a `candidate` context and the action `a.one`; in `fn`, 1 data change and
    `addAuditEvent(trx, { actorId: null, actorRole: 'system', ip: null, action: 'a.two',
objectType: 't', objectId: '7', oldValue: { s: 1 }, newValue: { s: 2 }, requestId: 'req-1' })`.
    After it: 2 `audit_event` rows with the same `txid`; the row `a.two` has `actor_role`
    `system`, `actor_id` null, `ip` null, `request_id` `req-1`, `old_value` `{ s: 1 }`; the
    `audit_change` row of the data change has `actor_role` `candidate`. An error after
    `addAuditEvent` rolls back both events.
  - `it('TC-R1-68-38 (audit) withAuditContext writes no event when fn adds none')`: `fn` runs 1
    select. The counts of `audit_event` and `audit_change` are equal to the counts of before.
  - `it('TC-R1-68-41 (audit) withAuditContext with 2 events and 1 change: 1 txid, the change has the actor of the transaction')`:
    actor `system`, `requestId` null; `fn` changes 1 row and calls `addAuditEvent` 2 times. 2
    events and 1 change with the same `txid`; the change has `actor_role` `system`.
  - `it('TC-R1-68-17 (audit) a bad context is refused before the insert')`: `addAuditEvent` with
    `actorRole: 'x'` throws `AuditError('invalid_actor_role')`; with a `Map` as `newValue` throws
    a `TypeError`; no row.
- [ ] **Step 2: Run and see the failure.** In `packages/audit`:
      `pnpm exec vitest run test/audit-context-events.test.ts`. Expected: each test fails
      (`addAuditEvent` and `withAuditContext` are not exports of the package).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-17 (audit), TC-R1-68-38 (audit), TC-R1-68-41 (audit)`
- [ ] **Step 4: Write the 2 functions** and export them (and the type) from
      `packages/audit/src/index.ts`.
- [ ] **Step 5: Run.** `pnpm build`, then `pnpm exec vitest run` in `packages/audit` and
      `packages/repo-tests`. Expected: all pass (`audit-event-boundaries.test.ts` too).
- [ ] **Step 6: Commit.** `feat(audit): addAuditEvent and withAuditContext`

## Task 3: The permission `hold.decide`

**Files:**

- Modify: `packages/staff/src/catalogue.ts`, `packages/staff/test/catalogue.unit.test.ts`
- Create: `apps/api/test/hold-grant.test.ts`

**Interfaces:**

```ts
// in PERMISSIONS, after 'duplicate.read':
// R1-68: the queue of the held applications of a drive and the decision of a hold (design §7).
// Built-in for prb_admin; a prb_user cannot get it.
'hold.decide': { scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] },

// PRB_ADMIN_PERMISSIONS: add 'hold.decide' at the end.
```

`allows` and `checkGrant` do not change.

- [ ] **Step 1: Write the failing tests.**
  - `packages/staff/test/catalogue.unit.test.ts`:
    `it('TC-R1-68-10 hold.decide is for super_admin and built-in for prb_admin')`:
    `PERMISSIONS['hold.decide']` is strictly
    `{ scopes: ['all', 'drive'], roles: ['super_admin', 'prb_admin'] }`. `PRB_ADMIN_PERMISSIONS`
    is strictly `['dashboard.read', 'results.confirm', 'audit.read', 'duplicate.unlink',
'duplicate.read', 'config.read', 'corrigendum.approve', 'hold.decide']`. With the target
    `{ kind: 'drive', driveCode: 't_nofee_2024' }`: (a) `super_admin`, `[]`: `true`; (b)
    `prb_admin`, `[]`: `true`; (c) `prb_user`, an active grant `hold.decide` in `t_nofee_2024`:
    `false`; (d) `prb_user`, an active grant `duplicate.check` with no drive: `false`; (e)
    `vle_operator`, `[]`: `false`. Change `TC-R1-50-04` and each other test of the file that
    compares the full list.
  - `apps/api/test/hold-grant.test.ts` (the pattern of `apps/api/test/unlink-grant.test.ts`):
    `it('TC-R1-68-11 a super admin cannot give hold.decide to a staff account')`: `SA1` logged in.
    (a) `POST /admin/v1/staff/<PU4 id>/permissions` with
    `{ code: 'hold.decide', driveCode: 't_nofee_2024', reason: 'Hold work' }`:
    `expectError(res, 422, 'permission_not_allowed')`; (b) the same with no `driveCode`: `422`
    `permission_not_allowed`; (c) the route of `PA1`: `422` `role_takes_no_grants`.
    `checkGrant('prb_user', 'hold.decide', { driveCode: 't_nofee_2024', boardCode: null,
venueCode: null })` is `'permission_not_allowed'`. `staff_permission_grant` has no new row.
    `w.auditEvents('staff.permission_grant')` has length 0.
- [ ] **Step 2: Run and see the failure.** In `packages/staff`:
      `pnpm exec vitest run test/catalogue.unit.test.ts`. Expected: `TC-R1-68-10` fails
      (`PERMISSIONS['hold.decide']` is `undefined`). In `apps/api`:
      `pnpm exec vitest run test/hold-grant.test.ts`. Expected: (a) gives `unknown_permission`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-10, TC-R1-68-11`
- [ ] **Step 4: Change the catalogue** as in "Interfaces".
- [ ] **Step 5: Build and run.** `pnpm build`. `pnpm exec vitest run` in `packages/staff`. In
      `apps/api`: `pnpm exec vitest run test/hold-grant.test.ts test/unlink-grant.test.ts`. Repair
      each R1-26 or R1-29 test that compares the full list (add `'hold.decide'`).
- [ ] **Step 6: Commit.** `feat(staff): the permission hold.decide`

## Task 4: The package `@prb/holds` and the pure rule `holdPlanOf`

**Files:**

- Create: `packages/holds/package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts` (copies of `packages/duplicates`; name `@prb/holds`; dependencies of D1;
  coverage `lines: 95` for `src/plan.ts`, `lines: 80` for the package)
- Create: `packages/holds/src/plan.ts`, `packages/holds/src/index.ts`
- Create: `packages/holds/test/plan.unit.test.ts`

**Interfaces:**

```ts
// packages/holds/src/plan.ts: no import of kysely, pg, a connection or a clock.
import { isApplicationComplete } from '@prb/application/form';

export interface HoldMember {
  id: string; // application.id (a bigint text)
  state: string | null;
  paymentState: string | null;
  submittedAt: Date;
  released: boolean; // the application has a hold with the status released
  openHoldValidId: string | null; // valid_application_id of its open hold, or null
}

export interface HoldPlan {
  validId: string | null;
  hold: { id: string; validId: string }[];
  lift: string[];
  move: { id: string; validId: string }[];
}

export function holdPlanOf(members: readonly HoldMember[]): HoldPlan;
```

The rule (assumptions A1 to A5):

1. A member counts when `isApplicationComplete(state === 'held' ? 'submitted' : state,
paymentState)` is true (exact compare). Each other row is in no list.
2. The first is the member with the earliest `submittedAt`. With equal times, the lower `id`
   (compare as `BigInt`). `validId` is its `id`, or `null` with no member.
3. The first: if its `state` is `held` and `openHoldValidId` is not null: `lift`.
4. Each other member: `released` true: no change. `state` `submitted`: `hold` with the `validId`
   of the first. `state` `held` with an `openHoldValidId` that is not the first: `move`. `state`
   `held` with `openHoldValidId` null: no change.
5. Each list is in the ascending order of `id` (as `BigInt`).

- [ ] **Step 1: Write the failing tests** in `packages/holds/test/plan.unit.test.ts`. `ta` is
      `new Date('2024-03-10T06:30:00.000Z')`, `tb` is `ta` + 60 s, `tc` is `ta` + 120 s. A helper
      `m(id, at, change = {})` gives a member `submitted` / `not_required`, `released` false,
      `openHoldValidId` null.
  - `it('TC-R1-68-01 the earliest submittedAt stays valid, not the lowest id')`: `m('7', ta)`,
    `m('3', tb)`, `m('9', tc)`: strictly `{ validId: '7', hold: [{ id: '3', validId: '7' },
{ id: '9', validId: '7' }], lift: [], move: [] }`.
  - `it('TC-R1-68-02 a tie gives the lower id, and 1 ms earlier wins over the lower id')`: (a)
    `m('12', ta)`, `m('5', ta)`: `validId` `'5'`, `hold` `[{ id: '12', validId: '5' }]`. (b)
    `m('5', ta + 1 ms)`, `m('12', ta)`: `validId` `'12'`, `hold` `[{ id: '5', validId: '12' }]`.
  - `it('TC-R1-68-03 only a complete application is a member (exact compare)')`: the 8 members of
    the test case at `ta`, `ta` + 10 s, …: `{ validId: '7', hold: [{ id: '8', validId: '7' }],
lift: [], move: [] }`. With ids `1` to `6` only: `{ validId: null, hold: [], lift: [],
move: [] }`.
  - `it('TC-R1-68-04 a held application is a member and gets no change')`: `m('1', ta)`,
    `m('2', tb, { state: 'held', openHoldValidId: '1' })`, `m('3', tc)`: `{ validId: '1',
hold: [{ id: '3', validId: '1' }], lift: [], move: [] }`.
  - `it('TC-R1-68-05 a released application is not held again and can be the first')`: (a)
    `m('1', ta)`, `m('2', tb, { released: true })`, `m('3', tc)`: `hold` is
    `[{ id: '3', validId: '1' }]`. (b) `m('2', ta, { released: true })`, `m('1', tb)`:
    `{ validId: '2', hold: [{ id: '1', validId: '2' }], lift: [], move: [] }`.
  - `it('TC-R1-68-06 a held first is lifted, and the other holds move to it')`: (a)
    `m('2', tb, { state: 'held', openHoldValidId: '1' })`: `{ validId: '2', hold: [],
lift: ['2'], move: [] }`. (b) plus `m('3', tc, { state: 'held', openHoldValidId: '1' })`:
    `{ validId: '2', hold: [], lift: ['2'], move: [{ id: '3', validId: '2' }] }`.
  - `it('TC-R1-68-07 a repeated plan has no change')`: (a) id `7` `submitted`, ids `3` and `9`
    `held` with `openHoldValidId` `'7'`: `{ validId: '7', hold: [], lift: [], move: [] }`, 2
    times. (b) 1 member: `validId` is its id, the 3 lists are empty. (c) `[]`:
    `{ validId: null, hold: [], lift: [], move: [] }`.
  - `it('TC-R1-68-08 the order of the input has no effect, and the module has no database and no clock')`:
    each of the 6 orders of the members of TC-R1-68-01 gives the output of TC-R1-68-01. The code
    lines of `packages/holds/src/plan.ts` do not contain `kysely`, `'pg'`, `connections`,
    `Date.now` or `new Date()`.
  - `it('TC-R1-68-09 a link of 2 groups holds the old first and moves its hold')`: `m('1', ta)`,
    `m('2', tb)`, `m('3', tc, { state: 'held', openHoldValidId: '2' })`: `{ validId: '1',
hold: [{ id: '2', validId: '1' }], lift: [], move: [{ id: '3', validId: '1' }] }`.
- [ ] **Step 2: Run and see the failure.** Make the 5 configuration files and an empty
      `src/index.ts` first, then `cd /home/user/prb-portal && pnpm install` and, in
      `packages/holds`, `pnpm exec vitest run test/plan.unit.test.ts`. Expected: each test fails
      (the module `../src/plan.js` does not exist).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-01 to TC-R1-68-09`
- [ ] **Step 4: Write `plan.ts`** with the rule, and export `holdPlanOf`, `HoldMember`,
      `HoldPlan` from `src/index.ts`.
- [ ] **Step 5: Run.** `pnpm build`, then `pnpm exec vitest run` in `packages/holds` and
      `packages/repo-tests` (`build-order.test.ts`). Expected: all pass.
- [ ] **Step 6: Commit.** `feat(holds): the package and the rule holdPlanOf`

## Task 5: The store and the rule in a drive database

**Files:**

- Create: `packages/holds/src/store.ts`, `packages/holds/src/rule.ts`
- Modify: `packages/holds/src/index.ts`
- Create: `packages/holds/test/rule.test.ts`
- Create: `packages/repo-tests/src/hold-boundaries.test.ts`
- Modify: `packages/repo-tests/src/application-submit-source.test.ts` (`TC-R1-16-08`: the list of
  the files with `application_no` gets `packages/holds/src/store.ts`, in the sort order)

**Interfaces:**

```ts
// packages/holds/src/store.ts: the only file with SQL for application_hold, and the only file
// outside apps/api/src/application/application.store.ts that changes application (the column
// state only). Each statement is a fixed text with parameters.
export const HOLD_ACCOUNT_LOCK = 7268;
export const HOLD_RULE_LOCK = [7269, 1] as const;
export const HOLD_OBJECT_TYPE = 'application_hold';
export const HOLD_TRIGGERS = ['submit', 'link'] as const;
export type HoldTrigger = (typeof HOLD_TRIGGERS)[number];
export type HoldStatus = 'open' | 'released' | 'cancelled' | 'lifted';

export interface MemberRow extends HoldMember {
  applicationNo: string;
  openHoldId: string | null;
  openHoldTrigger: HoldTrigger | null;
}

// pg_advisory_xact_lock(7268, hashtext(id)) for each account, in ascending order of the hash:
//   select pg_catalog.pg_advisory_xact_lock(${HOLD_ACCOUNT_LOCK}::int4, k.key)
//   from (select distinct pg_catalog.hashtext(x.id) as key
//         from unnest(${accountIds}::text[]) as x(id) order by 1) k
export async function lockAccounts<DB>(
  trx: Transaction<DB>,
  accountIds: readonly string[],
): Promise<void>;
// pg_advisory_xact_lock(7269, 1).
export async function lockRule<DB>(trx: Transaction<DB>): Promise<void>;
// The submitted applications (submitted_at is not null) of the accounts, in the order of id, with
// `for update of` the application rows.
export async function readMembers<DB>(
  trx: Transaction<DB>,
  accountIds: readonly string[],
): Promise<MemberRow[]>;
// Inserts the hold row (status open) and sets application.state 'held' where the state is
// 'submitted'. Throws Error('hold_state_invalid') when no application row changed.
export async function insertHold<DB>(
  trx: Transaction<DB>,
  input: {
    id: string;
    applicationId: string;
    validApplicationId: string;
    trigger: HoldTrigger;
    now: Date;
  },
): Promise<void>;
// Sets the hold lifted (decided_at now, where status open) and application.state 'submitted'
// where the state is 'held'. Throws Error('hold_state_invalid') when 1 of the 2 rows did not change.
export async function liftHold<DB>(
  trx: Transaction<DB>,
  input: { holdId: string; applicationId: string; now: Date },
): Promise<void>;
// Sets valid_application_id where the status is open.
export async function moveHold<DB>(
  trx: Transaction<DB>,
  input: { holdId: string; validApplicationId: string },
): Promise<void>;
```

```ts
// packages/holds/src/rule.ts
export interface HoldChange {
  holdId: string;
  applicationId: string;
  trigger: HoldTrigger;
}
export interface HoldRuleResult {
  held: HoldChange[];
  lifted: HoldChange[];
  moved: HoldChange[];
}
export const NO_HOLD_CHANGE: HoldRuleResult; // 3 empty lists (frozen)

// Call it in a transaction that has the account keys of `accountIds` and the rule key. Reads the
// members, makes the plan and applies it. Each change writes 1 audit event with addAuditEvent
// (actor_role system, actor_id null, ip null, the requestId of the input):
//   hold: application.held, object application / <application id>,
//         old { state: 'submitted' }, new { state: 'held', holdId, validApplicationNo, trigger }
//   move: application.hold_changed, object application_hold / <hold id>,
//         old { validApplicationNo: <old> }, new { validApplicationNo: <new> }
//   lift: application.hold_lifted, object application_hold / <hold id>,
//         old { status: 'open', state: 'held' }, new { status: 'lifted', state: 'submitted' }
// The order: lift, then move, then hold. No change: no row and no event.
export async function applyHoldRule<DB>(
  trx: Transaction<DB>,
  input: {
    accountIds: readonly string[];
    trigger: HoldTrigger;
    now: Date;
    requestId: string | null;
  },
): Promise<HoldRuleResult>;

// For the transaction that made an application complete (the submit of R1-16; later the paid
// result of R1-18). lockAccounts(trx, [accountId]); then linkedAccountsOf(central, accountId);
// no linked account: NO_HOLD_CHANGE with no other statement; else lockRule(trx) and applyHoldRule
// with the account and its linked accounts. An error of the central read goes to the caller.
export async function holdCheckOfAccount<DB>(
  trx: Transaction<DB>,
  input: {
    central: Parameters<typeof linkedAccountsOf>[0];
    accountId: string;
    trigger: HoldTrigger;
    now: Date;
    requestId: string | null;
  },
): Promise<HoldRuleResult>;

// The decision of a PRB admin. lockRule(trx) first. 'not_found': no hold with the ID (not a UUID
// too). 'already_decided': the status is not open. Else: the hold gets released or cancelled with
// decided_at, decided_by and the reason, and application.state changes from 'held' to 'submitted'
// (release) or 'cancelled' (cancel). Throws Error('hold_state_invalid') when the application row
// did not change.
export async function decideHold<DB>(
  trx: Transaction<DB>,
  input: {
    holdId: string;
    decision: 'release' | 'cancel';
    decidedBy: string;
    reason: string;
    now: Date;
  },
): Promise<
  { applicationId: string; state: 'submitted' | 'cancelled' } | 'not_found' | 'already_decided'
>;
```

The ID of a new hold is `randomUUID()` of `node:crypto`. `validApplicationNo` comes from the
member rows. `trigger` is not a reserved word in PostgreSQL 16.

- [ ] **Step 1: Write the failing tests** in `packages/holds/test/rule.test.ts` (a drive database
      and the central database of `@prb/test-world`, as `packages/duplicates/test/store.test.ts`;
      a pool of `prb_app`; a helper `seedApp(candidateId, state, paymentState, submittedAt)` that
      inserts 1 submitted row as the superuser and gives `{ id, applicationNo }`; each rule call
      runs in `withAuditContext(db, { actorId: null, actorRole: 'system', ip: null }, ...)` after
      `lockAccounts` and `lockRule`):
  - `it('TC-R1-68-16 (rule) the later application gets the state held and 1 open hold row')`: 2
    rows at `T1` and `T1+60` of the accounts `a1`, `a2`. `applyHoldRule(trx, { accountIds:
[a1, a2], trigger: 'submit', now: T1+60, requestId: 'req-1' })`. Row 2 has `state` `held` and
    the same `payment_state`; 1 hold row with `application_id` row 2, `valid_application_id` row
    1, `trigger` `submit`, `held_at` `T1+60`, `status` `open`, the 3 decision columns null. The
    result is `{ held: [{ holdId, applicationId: <row 2>, trigger: 'submit' }], lifted: [],
moved: [] }`.
  - `it('TC-R1-68-17 (rule) the hold writes 1 event application.held, 2 change rows and 1 outbox row in 1 txid')`:
    the event has `actor_role` `system`, `actor_id` null, `request_id` `req-1`, `object_type`
    `application`, `object_id` the id of row 2, `old_value` `{ state: 'submitted' }`, `new_value`
    `{ state: 'held', holdId, validApplicationNo: <no of row 1>, trigger: 'submit' }`. 1
    `audit_change` `INSERT` on `application_hold` and 1 `UPDATE` on `application`. 1 new
    `summary_outbox` row for row 2 with `application_state` `held`.
  - `it('TC-R1-68-07 (rule) a second run changes no row and writes no audit row')`: after
    TC-R1-68-16 (rule), run the rule again 2 times. The rows of `application` and
    `application_hold` and the counts of `audit_event`, `audit_change`, `summary_outbox` are
    equal to those of before. The result is `NO_HOLD_CHANGE`.
  - `it('TC-R1-68-41 (rule) a new first holds the old first and moves the open hold')`: rows 1
    (`T1`), 2 (`T1+60`), 3 (`T1+120`, `held`, an open hold to row 2). The rule with the 3
    accounts and `trigger: 'link'`: row 2 `held` with a hold to row 1 (`trigger` `link`); the
    hold of row 3 names row 1 and stays `open`. 1 event `application.held` and 1 event
    `application.hold_changed` (`object_type` `application_hold`, `old_value`
    `{ validApplicationNo: <no 2> }`, `new_value` `{ validApplicationNo: <no 1> }`).
  - `it('TC-R1-68-42 (rule) a held first is lifted')`: row 2 `held` with an open hold to row 1.
    The rule with only the account of row 2 at `T1+900`: row 2 `submitted`; the hold has `status`
    `lifted`, `decided_at` `T1+900`, `decided_by` null, `decision_reason` null. 1 event
    `application.hold_lifted` with `old_value` `{ status: 'open', state: 'held' }` and `new_value`
    `{ status: 'lifted', state: 'submitted' }`. 1 `summary_outbox` row with `application_state`
    `submitted`.
  - `it('TC-R1-68-27 (rule) pending, cancelled and paid rows')`: a `pending` row and a
    `cancelled` row hold no other row; a `paid` row at `T1` holds a `not_required` row at
    `T1+60`, whose `payment_state` and `fee` do not change.
  - `it('TC-R1-68-18 (rule) holdCheckOfAccount with no linked account runs no rule')`: the result
    is `NO_HOLD_CHANGE`; `pg_locks` shows the account key of class `7268` and no key of class
    `7269` in the transaction. With a link of `a1` and `a2` in the central database (the store
    functions of `@prb/duplicates` in `withAudit`): the result of TC-R1-68-16 (rule).
  - `it('TC-R1-68-31 (rule) 2 transactions at the same time give 1 valid and 1 held application')`:
    20 rounds. In each round: 2 new linked accounts, each with 1 row inserted in its own
    transaction (the same `submitted_at`), and each transaction calls `holdCheckOfAccount` after
    the insert, both at the same time. Exactly 1 row `submitted` and 1 `held`; the hold names the
    `submitted` row, which has the lower `id`. No error with the code `40P01`, `40001` or
    `23505`.
  - `it('TC-R1-68-56 (rule) decideHold release and cancel')`: release: the answer
    `{ applicationId, state: 'submitted' }`, the hold `released` with the 3 decision columns, the
    row `submitted`. Cancel (a second hold): `cancelled` / `cancelled`. A random UUID and the
    text `abc`: `'not_found'`. A second decision: `'already_decided'`, and the row does not
    change.
  - `it('TC-R1-68-63 (rule) 2 decisions at the same time: 1 wins')`: 20 rounds, 2 transactions
    (`release` and `cancel`): 1 gives the object, the other `'already_decided'`; the 2 rows have
    the values of the winner.
  - `packages/repo-tests/src/hold-boundaries.test.ts` (the pattern of
    `duplicate-boundaries.test.ts`):
    `it('TC-R1-68-08 (source) only packages/holds/src has SQL for application_hold and hold_check_work, and it has no raw SQL')`:
    the code lines with `application_hold` are only in `packages/holds/src/`; the code lines with
    `hold_check_work` are only in `packages/holds/src/work.ts`; no file of `packages/holds/src`
    and `apps/api/src/hold` has `sql.raw`, `sql.lit`, `sql.id`, `sql.ref`, `sql.table`,
    `.unsafe(` or `console.log`; no file of `packages/holds/src` has `candidate_link`,
    `candidate_profile` or `insertInto(`. (The parts for `work.ts` and `apps/api/src/hold` pass
    after Tasks 7 and 9: write them with `existsSync` guards that Task 7 and Task 9 remove.)
- [ ] **Step 2: Run and see the failure.** In `packages/holds`:
      `pnpm exec vitest run test/rule.test.ts`. Expected: each test fails (the modules
      `../src/store.js` and `../src/rule.js` do not exist).
- [ ] **Step 3: Commit.**
      `test(red): TC-R1-68-07, -16, -17, -18, -27, -31, -41, -42, -56, -63 (rule), TC-R1-68-08 (source)`
- [ ] **Step 4: Write `store.ts` and `rule.ts`** with the signatures of "Interfaces". The member
      read:

  ```sql
  select a.id::text as id, a.application_no, a.state, a.payment_state, a.submitted_at,
    exists (select 1 from public.application_hold r
      where r.application_id = a.id and r.status = 'released') as released,
    h.id::text as open_hold_id, h.valid_application_id::text as open_hold_valid_id,
    h.trigger as open_hold_trigger
  from public.application a
  left join public.application_hold h on h.application_id = a.id and h.status = 'open'
  where a.candidate_id = any(${accountIds}::text[]) and a.submitted_at is not null
  order by a.id
  for update of a
  ```

- [ ] **Step 5: Run.** `pnpm build`, then `pnpm exec vitest run` in `packages/holds` and
      `packages/repo-tests`. Expected: all pass; the line coverage of `packages/holds` is 80 % or
      more.
- [ ] **Step 6: Commit.** `feat(holds): the store, the rule and the decision of a hold`

## Task 6: The hold at the submit (trigger 1)

**Files:**

- Modify: `apps/api/src/application/application-submit.service.ts`
- Modify: `apps/api/package.json` (dependency `@prb/holds`)
- Modify: `apps/api/test/duplicate-world.ts` (add the word `export` to `STAFF_SEEDS` and to
  `sender`; no other change)
- Create: `apps/api/test/hold-world.ts`
- Create: `apps/api/test/hold-submit.test.ts`, `apps/api/test/hold-submit-errors.test.ts`

**Interfaces:**

The change of `application-submit.service.ts` (all of it):

```ts
import { holdCheckOfAccount, type HoldRuleResult } from '@prb/holds';

interface Submitted {
  /* the 4 fields of today */ hold: HoldRuleResult;
}

// in write(), after `if (!marked) throw new Error('the draft is not locked');`:
// R1-68: the first complete application of the linked accounts stays valid (design §7).
const hold =
  paymentState === 'not_required'
    ? await holdCheckOfAccount(trx, {
        central: this.runtime.db,
        accountId,
        trigger: 'submit',
        now,
        requestId: requestIdOf(req),
      })
    : NO_HOLD_CHANGE;
// ... `hold` goes into the returned object.

// in submit(), after log('application_submitted', ...):
for (const held of done.hold.held) {
  this.logger.info(
    {
      event: 'application_held',
      driveCode,
      holdId: held.holdId,
      trigger: held.trigger,
      requestId: requestIdOf(req),
    },
    'application held',
  );
}
```

The log line has no `accountId` (the held application can be the application of the other
account, D5). A `pending` application is not complete, so the submit runs no rule for it (R1-18
runs the rule after the paid result).

`apps/api/test/hold-world.ts` (the world `W68`), on `useSubmitWorld()` of `submit-world.ts`:

```ts
export const RD = 'Same person: the first application stays valid';
export const RB = 'একই ব্যক্তি: প্রথম আবেদন বৈধ থাকবে'.normalize('NFC');
export const HOLDS = (drive: string): string => `/admin/v1/drives/${drive}/holds`;
export type HoldAccountName = 'A1' | 'A2' | 'A3' | 'A4' | 'A5';
export const ACCOUNTS: Record<HoldAccountName, { name: string; father: string }>; // the table of the test-case file
export interface HoldAccount extends Cand {
  name: HoldAccountName | null;
  version: number;
}

export interface HoldWorld extends ProfileWorld {
  c(): Promise<ApiApp>; // the candidate group (1 app for each test)
  at(seconds: number): void; // T1 + seconds on the clocks of C, M, W8 and H68
  // A new account with the profile P1, the name and the parents of the row, and the draft D4z
  // on `drive` (default Z0). `draft: false`: no draft.
  account(
    name: HoldAccountName,
    options?: { drive?: string; draft?: boolean },
  ): Promise<HoldAccount>;
  pair(): Promise<[HoldAccount, HoldAccount]>; // 2 new matching accounts with drafts on Z0
  s(account: HoldAccount, drive?: string): Promise<request.Response>; // S(An): login again, then submit B0
  seedApp(
    account: Cand,
    drive: string,
    state: string,
    paymentState: string,
    submittedAt: string,
  ): Promise<{ id: string; applicationNo: string }>;
  seedHold(drive: string, heldAt: string): Promise<{ holdId: string; held: Cand; valid: Cand }>; // 2 new accounts, 2 seedApp rows, 1 open hold row (SQL, no rule)
  entry(x: Cand, y: Cand): Promise<string>; // e(x,y) after W8
  link(x: Cand, y: Cand): Promise<string>; // PU4 sends DD(e, duplicate, R1), then settle68()
  refuse(x: Cand, y: Cand): Promise<string>; // PU4 sends DD(e, not_duplicate, R1)
  unlink(x: Cand, y: Cand): Promise<request.Response>; // PA1 sends UB(e, UL1), then settle68()
  staff(
    name: StaffName | 'PA2' | 'PA3',
  ): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }>;
  runH68(): Promise<HoldCheckRun>; // 1 run of runHoldCheck (Task 7)
  settle68(): Promise<void>; // settle() of W8, then runH68 until no work row is left (at most 20 runs)
  app(account: Cand, drive?: string): Promise<Row | undefined>; // the application row
  holds(drive?: string): Promise<Row[]>; // application_hold, order by held_at, id
  holdOf(account: Cand, drive?: string): Promise<Row | undefined>; // the last hold of app(account)
  counts(drive: string): Promise<{ events: number; changes: number; outbox: number }>;
  workerLog: LogRecorder;
}
export function useHoldWorld(): () => HoldWorld;
```

The world records `t_nofee_2024` and `t_mixfee_2024` with `feeDrive` of `zero-fee-world.ts` before
each test. The staff seeds, the admin app and the login come from the exported `STAFF_SEEDS`,
`sender`, `seedStaffAccount`, `loginStaff` and `stepOf` (the body of `admin()` and `staff()` of
`duplicate-world.ts` is the pattern). `account()` sets the name with `setAccountName`, saves the
parents, and then inserts 1 `duplicate_check_work` row for the account as `prb_app` (the trigger
of R1-08 makes a row only when a parent name changes). `link`, `unlink`, `runH68` and `settle68`
need Tasks 7 and later; until then the world writes a link with the store functions of
`@prb/duplicates` in `withAudit` (as `seedEntry` of `duplicate-world.ts`). The reset before each
test deletes `application_hold` rows of each drive database before the `application` rows, and
the `hold_check_work` rows of the central database (as the superuser, no trigger).

- [ ] **Step 1: Write the failing tests.** `Z0`, `ZM` come from `zero-fee-world.ts`. Each test
      starts with `const w = world()`.
  - `apps/api/test/hold-submit.test.ts`:
    - `it('TC-R1-68-16 the second complete application of a linked account is held')`: `A1`, `A2`
      linked; `w.at(0)`, `S(A1)` is `200`; `w.at(60)`, `S(A2)` is `200`. `app(A2)`:
      `application_no` `TN24000002`, `state` `held`, `payment_state` `not_required`,
      `submitted_at` `T1+60`. `holds()` has 1 row: `application_id` `id(A2)`,
      `valid_application_id` `id(A1)`, `trigger` `submit`, `held_at` `T1+60`, `status` `open`,
      `decided_at`, `decided_by`, `decision_reason` null. `app(A1)` is `submitted`. The draft of
      `A2` has `submitted_at` set.
    - `it('TC-R1-68-17 the hold is in the audit log in the transaction of the submit')`: the
      audit rows that `S(A2)` adds in `Z0` have 1 `txid`. 1 event `application.submitted`. 1
      event `application.held`: `actor_role` `system`, `actor_id` null, `request_id` the request
      ID of the answer, `object_type` `application`, `object_id` `id(A2)`, `old_value`
      `{ state: 'submitted' }`, `new_value` `{ state: 'held', holdId: <hold(A2).id>,
validApplicationNo: 'TN24000001', trigger: 'submit' }`. The `audit_change` rows are the
      rows of a submit with no link (count them with `A5` in the same test) plus 1 `INSERT` on
      `application_hold` and 1 `UPDATE` on `application` whose `old_row.state` is `submitted` and
      `new_row.state` is `held`. 1 more `summary_outbox` row of `id(A2)` with `application_state`
      `held`. `checkAuditChain` of `Z0` passes for `audit_event` and `audit_change`.
    - `it('TC-R1-68-18 no link and an open entry hold nothing')`: `S(A1)`; `e(1,2)` is `open`;
      `S(A5)`, `S(A2)`: both `200`, both `submitted`, `holds()` is `[]`, no event
      `application.held`, and the audit counts of each of the 2 submits are equal to the counts
      of `S(A1)`.
    - `it('TC-R1-68-19 a draft of the linked account does not count: the first complete application is first')`:
      `S(A2)` at `T1`: `submitted`, no hold. `S(A1)` at `T1+60`: `held`, `hold(A1)` names
      `id(A2)`.
    - `it('TC-R1-68-20 an application with a fee that is not paid holds no other application')`:
      `seedApp(A1, Z0, 'submitted', 'pending', T1)`; `S(A2)`: `submitted` / `not_required`, 0
      holds, the row of `A1` does not change.
    - `it('TC-R1-68-21 an application in another drive is not counted')`:
      `seedApp(A1, ZM, 'submitted', 'not_required', T1)`; `S(A2)` on `Z0`: `submitted`; 0 holds
      in `Z0` and in `ZM`; `counts(ZM)` does not change.
    - `it('TC-R1-68-22 only a confirmed active link holds: a refused pair, an open pair and an unlinked pair do not')`:
      `S(A1)`; `refuse(A1, A2)`; `e(1,3)` open; `link(A1, A4)` then `unlink(A1, A4)` (until Task
      10: the store function `unlinkEntry` in `withAudit`). `S(A2)`, `S(A3)`, `S(A4)`: each `200`
      and `submitted`; 0 holds. The `name` of the 3 rows is equal to the profile name as `Buffer`
      (`অনন্যা মণ্ডল` in NFC).
    - `it('TC-R1-68-23 a chain of 3 accounts: both later applications are held against the first')`:
      `A1`-`A2`, `A2`-`A3` linked; `S(A1)` at `T1`; `S(A3)` at `T1+60`; `S(A2)` at `T1+120`.
      `hold(A3)` and `hold(A2)` name `id(A1)`; `app(A1)` is `submitted`; 2 events
      `application.held`, each with `validApplicationNo` `TN24000001`.
    - `it('TC-R1-68-24 a held application of a linked account stays as it is')`: `S(A1)`,
      `S(A2)` (held), `S(A3)` at `T1+120`: `hold(A3)` names `id(A1)`; `hold(A2)` is equal to the
      row of before.
    - `it('TC-R1-68-25 a cancelled application is not complete')`:
      `seedApp(A1, Z0, 'cancelled', 'not_required', T1)`; `S(A2)`: `submitted`, 0 holds.
    - `it('TC-R1-68-27 a paid application is complete, and the hold does not change the payment state')`:
      `seedApp(A1, Z0, 'submitted', 'paid', T1)`; `S(A2)`: `held`, `payment_state`
      `not_required`, `fee` `0.00`; `hold(A2)` names the row of `A1`.
    - `it('TC-R1-68-28 a repeated submit and 2 submits at the same time write nothing')`: after
      TC-R1-68-16: `S(A2)` again, then 2 `S(A2)` with `Promise.all`. Each `200` with the
      submitted view. 1 hold row, 1 application row of `A2`, `counts(Z0)` does not change.
  - `apps/api/test/hold-submit-errors.test.ts`:
    - `it('TC-R1-68-30 the candidate and the log do not learn of the other account')`: the Given
      of TC-R1-68-16. The text of the answer of `S(A2)` and of
      `GET /candidate/v1/drives/t_nofee_2024/application` has no ID of `A1`, no `TN24000001`, no
      registration number of `A1` and no `ANANYA MONDAL`. The log of `C` has exactly 1 line
      `application_held` with the keys `driveCode` `t_nofee_2024`, `holdId`, `trigger` `submit`,
      `requestId` (and the base fields of the logger). No log line has a name, an application
      number, a mobile number or the ID of `A1`.
    - `it('TC-R1-68-31 2 linked accounts that submit at the same time give 1 valid and 1 held application')`:
      5 rounds in 1 world (the 20 rounds are in TC-R1-68-31 (rule); see "Test-case edits").
      `w.pair()`, linked, then both `S` with `Promise.all`. Both `200`. 1 row `submitted`, 1
      `held`; the hold names the `submitted` row; the `submitted_at` of the held row is not
      earlier; with equal times the valid row has the lower `id`. No `500`. The log text has no
      `40P01` and no `40001`. 1 event `application.held` for each round.
    - `it('TC-R1-68-32 an error of the link read gives 500 with no detail and writes nothing')`:
      `S(A1)`. As the superuser: `revoke select on public.candidate_link from prb_app`. `S(A2)`
      is `500` `internal_error` with the body keys `error`, `requestId` only. No application row
      of `A2`, the draft of `A2` has `submitted_at` null, 0 holds, `counts(Z0)` does not change.
      The log line `application_draft_failed` has no name and no value of the form. Grant the
      right again (in `finally`): `S(A2)` is `200` and `app(A2)` is `held`.
- [ ] **Step 2: Run and see the failure.** In `apps/api`:
      `pnpm exec vitest run test/hold-submit.test.ts test/hold-submit-errors.test.ts`. Expected:
      `TC-R1-68-16`, `-17`, `-19`, `-23`, `-24`, `-27`, `-30`, `-31` and the last part of `-32`
      fail (`state` is `submitted`, not `held`). `TC-R1-68-18`, `-20`, `-21`, `-22`, `-25`, `-28`
      pass (they show that an account with no complete linked application gets no hold; say so
      in the commit body). The first part of `TC-R1-68-32` fails (`200`, not `500`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-16 to TC-R1-68-25, TC-R1-68-27, -28, -30, -31, -32`
- [ ] **Step 4: Change `application-submit.service.ts`** as in "Interfaces". Change no other
      line of the file.
- [ ] **Step 5: Run.** `pnpm build`. In `apps/api`:
      `pnpm exec vitest run test/hold-submit.test.ts test/hold-submit-errors.test.ts test/submit.test.ts test/submit-concurrency.test.ts test/submit-logs.test.ts test/zero-fee-submit.test.ts test/zero-fee-concurrency.test.ts`.
      Expected: all pass, with no change of an R1-16 or R1-69 test. Then
      `pnpm exec vitest run --coverage` for the package: the 2 files of `TC-R1-16-64` keep 95 %.
- [ ] **Step 6: Commit.** `feat(api): hold the later complete application of a linked account at the submit`

## Task 7: The re-check step (trigger 2 and the unlink)

**Files:**

- Create: `packages/holds/src/work.ts`, `packages/holds/src/check.ts`, `packages/holds/src/job.ts`
- Modify: `packages/holds/src/index.ts`
- Create: `packages/holds/test/check.test.ts`
- Modify: `apps/api/test/hold-world.ts` (`runH68`, `settle68`, `link`, `unlink` with the routes)
- Create: `apps/api/test/hold-link.test.ts`, `apps/api/test/hold-unlink.test.ts`
- Modify: `apps/api/test/duplicate-decision.test.ts` (`TC-R1-08-58`), `apps/api/test/unlink.test.ts`
  (`TC-R1-50-13`)

**Interfaces:**

```ts
// packages/holds/src/work.ts: the only file with SQL for hold_check_work (the pattern of the
// 3 work functions of packages/duplicates/src/store.ts).
export interface HoldWorkItem {
  id: string;
  accountId: string;
}
export async function pendingHoldWork(
  db: Kysely<unknown> | Transaction<unknown>,
  limit: number,
  skip?: readonly string[],
): Promise<HoldWorkItem[]>;
export async function claimHoldWork(trx: Transaction<unknown>, id: string): Promise<boolean>; // for update skip locked
export async function markHoldWorkProcessed(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<void>;

// packages/holds/src/check.ts
export const HOLD_CHECK_ACTOR = 'hold-check';
export const HOLD_CHECK_ACTION = 'hold.check';
export const HOLD_CHECK_BATCH = 100;

export interface HoldDrive {
  driveCode: string;
  db: Kysely<unknown>;
}
export interface HoldCheckDeps {
  central: Kysely<unknown>; // prb_central as prb_app
  drives: () => Promise<HoldDrive[]>; // the ready drives, in "C" order of the code
  logger: AuditLogger;
  now?: () => Date;
  batchSize?: number;
}
export interface HoldCheckRun {
  processed: number;
  skipped: number;
  failed: number;
  held: number;
  lifted: number;
  moved: number;
}

// 1 batch (D7). For each pending work row, in the order of id:
// - its account is in the set of the accounts that passed in this batch: only mark the row;
// - its account is in the set of the accounts that failed in this batch: count failed, no log;
// - else 1 central withAudit (read committed; actorId HOLD_CHECK_ACTOR, actorRole system, ip null,
//   action HOLD_CHECK_ACTION, objectType ACCOUNT_OBJECT_TYPE of @prb/accounts, objectId the
//   account; new_value { drives, held, lifted, moved }): claimHoldWork (else skipped); the group
//   [account, ...linkedAccountsOf(trx, account)]; for each drive: withAuditContext(drive.db,
//   { actorId: null, actorRole: 'system', ip: null }, ..., { isolationLevel: 'read committed' })
//   with lockAccounts(group), lockRule, applyHoldRule({ accountIds: group, trigger: 'link', now,
//   requestId: null }); markHoldWorkProcessed.
// After the commit of a drive: 1 info line for each change: application_held,
// application_hold_lifted, application_hold_changed with driveCode, holdId, trigger.
// An error: 1 error line hold_check_failed with driveCode (null for a central error), workId and
// errorFields(error); no account ID. It never throws for 1 work row.
export async function runHoldCheck(
  deps: HoldCheckDeps,
  passed?: Set<string>,
): Promise<HoldCheckRun>;

// packages/holds/src/job.ts (the pattern of packages/duplicates/src/job.ts)
export const HOLD_CHECK_MAX_BATCHES = 50;
export interface HoldJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}
// openAuditDatabases(centralDatabaseUrl); drives(): list() with state ready and a drive code,
// 1 pool for each database name for the time of the job (a Map); batches until a batch finds no
// work row; close() at the end, also on an error.
export async function runHoldCheckJob(deps: HoldJobDeps): Promise<HoldCheckRun>;
```

`passed` holds the IDs of the work rows that failed or that another run had in this job run (as
`runDuplicateCheck`).

- [ ] **Step 1: Write the failing tests.**
  - `packages/holds/test/check.test.ts` (central and 2 drive databases of `@prb/test-world`;
    links with the store functions of `@prb/duplicates`; `seedApp` of Task 5):
    - `it('TC-R1-68-33 (step) a new link holds the later application and marks the 2 work rows')`.
    - `it('TC-R1-68-38 (step) repeated work rows change nothing')`: 3 more work rows; 2 runs; the
      rows are marked; the drive rows and the drive audit counts are equal.
    - `it('TC-R1-68-39 (step) 2 runs at the same time: 1 hold, no failed row')`: 20 rounds;
      `Promise.all` of 2 `runHoldCheck`; the sum of `failed` is 0; 1 open hold; the log has no
      `23505`.
    - `it('TC-R1-68-40 (step) a drive that does not answer leaves the work rows, with 1 log line')`:
      `drives()` gives 1 drive whose `db` is a pool of a closed port. `failed` is 2; 0 rows
      marked; exactly 1 line `hold_check_failed` with `driveCode` and no account ID. Then with
      the good pool: the rows are marked and the hold is there.
    - `it('TC-R1-68-37 (job) runHoldCheckJob reads only the ready drives')`: a `drive_database`
      row with the state `creating` and no database: the job gives `failed` 0 and writes no
      `hold_check_failed` line.
  - `apps/api/test/hold-link.test.ts`:
    - `it('TC-R1-68-33 a link after 2 complete applications holds the later one')`: `S(A1)` at
      `T1`, `S(A2)` at `T1+60`; `w.at(600)`; `PU4` sends `DD(e(1,2), { decision: 'duplicate',
reason: R1 })`: `200`. `settle68()`. `app(A2)` `held`; `hold(A2)`: `valid_application_id`
      `id(A1)`, `trigger` `link`, `held_at` `T1+600`, `status` `open`. `app(A1)` `submitted`.
      Each `hold_check_work` row has `processed_at` set.
    - `it('TC-R1-68-34 the link and the hold of the worker are in the audit logs')`: central:
      the `txid` of the event `duplicate.decide` has the change rows of R1-08 plus 2 `INSERT` on
      `hold_check_work` (1 for each account). `Z0`: 1 `txid` with 1 event `application.held`
      (`actor_role` `system`, `request_id` null, `new_value` `{ state: 'held', holdId,
validApplicationNo: 'TN24000001', trigger: 'link' }`), 1 `INSERT` on `application_hold`, 1
      `UPDATE` on `application`. `checkAuditChain` passes for the 2 databases.
    - `it('TC-R1-68-35 a tie at the link: the lower id stays valid')`: 2 `seedApp` rows at `T1`,
      the row of `A2` first. After the link: `app(A1)` `held`, its hold names the row of `A2`.
    - `it('TC-R1-68-36 each drive alone')`: the seeds of the test case in `Z0`, `ZM` and
      `wbp_cons_2024`. After the link: `Z0` has the hold of the row of `A2`; `ZM` and
      `wbp_cons_2024` have no hold, and their `counts` do not change.
    - `it('TC-R1-68-37 a draft only, and a drive that is not ready')`: `S(A1)`; `A2` has a draft;
      a `drive_database` row `wbps26` with the state `creating`. After the link: no hold,
      `app(A1)` `submitted`, the work rows are processed, and `workerLog` has no
      `hold_check_failed`.
    - `it('TC-R1-68-38 a repeated re-check changes nothing')`: after TC-R1-68-33, insert 2 work
      rows of `A1` and 1 of `A2` as `prb_app`; `settle68()` 2 times. The 3 rows are processed;
      the rows of `application` and `application_hold` are equal; `counts(Z0)` does not change.
    - `it('TC-R1-68-39 a link and a submit at the same time, then 2 runs of H68 at the same time')`:
      5 rounds (20 rounds are in TC-R1-68-39 (step)). `X` submitted, `Y` with a draft, the entry
      open. `Promise.all` of the `DD` and `S(Y)`; then `Promise.all` of 2 `runH68()`; then
      `settle68()`. 1 hold row (`open`) of `Y` that names the row of `X`; `app(X)` `submitted`; 1
      event `application.held` for `Y`; no unprocessed work row; no `500`; no `23505`, `40P01` or
      `40001` in a log line.
    - `it('TC-R1-68-40 a drive database that is down keeps the work for the next run')`: `S(A1)`,
      `S(A2)`. The `DD`. 1 `runH68()` with `drives()` that gives a closed pool for `Z0` (an
      option of `runH68`): the work rows are not processed, 0 holds, 1 line `hold_check_failed`
      with `driveCode` `t_nofee_2024` and no account ID, no name and no SQL text. Then
      `settle68()`: `app(A2)` `held`, the rows processed.
    - `it('TC-R1-68-41 a link of 2 groups holds the old first and moves the open hold')`: the
      Given of the test case. After `link(A1, A2)`: `hold(A2)` names `id(A1)` with `trigger`
      `link`; `hold(A3)` is `open` and names `id(A1)`; 1 event `application.held` of `id(A2)`; 1
      event `application.hold_changed` of `hold(A3)` with `old_value`
      `{ validApplicationNo: 'TN24000002' }` and `new_value`
      `{ validApplicationNo: 'TN24000001' }`, with 1 `UPDATE` on `application_hold`.
  - `apps/api/test/hold-unlink.test.ts`:
    - `it('TC-R1-68-42 an unlink lifts the hold that has no reason')`: `S(A1)`, `S(A2)` (held);
      `w.at(900)`; `PA1` sends `UB(e(1,2), UL1)`: `200`; its transaction has 2 `INSERT` on
      `hold_check_work`. `settle68()`: `app(A2)` `submitted`; `hold(A2)`: `status` `lifted`,
      `decided_at` `T1+900`, `decided_by` null, `decision_reason` null. In `Z0`, 1 `txid`: 1
      event `application.hold_lifted` (`system`, the 2 values of the test case), 1 `UPDATE` on
      `application_hold`, 1 `UPDATE` on `application`, 1 `summary_outbox` row with
      `application_state` `submitted`.
    - `it('TC-R1-68-43 a pair that is still linked through other links keeps the hold')`: the
      triangle. `UB` answers `stillLinked: true`. `hold(A2)` `open`, names `id(A1)`;
      `counts(Z0)` does not change.
    - `it('TC-R1-68-44 a chain of 3: the middle is lifted and the last hold moves')`: after the
      unlink of `e(1,2)`: `app(A2)` `submitted`, `hold(A2)` `lifted`; `hold(A3)` `open`, names
      `id(A2)`; 1 event `application.hold_lifted` and 1 `application.hold_changed`
      (`TN24000001` to `TN24000002`).
    - `it('TC-R1-68-46 a lifted application is held again by a new link')`: `S(A3)` at `T1-60`
      first. After TC-R1-68-42, `link(A2, A3)`: a second hold row of `id(A2)` with `status`
      `open`, `trigger` `link`, `valid_application_id` `id(A3)`; the `lifted` row stays;
      `app(A2)` `held`.
  - Change `TC-R1-08-58` (plus 2 `INSERT` on `hold_check_work`) and `TC-R1-50-13` (1 event and 4
    changes).
- [ ] **Step 2: Run and see the failure.** In `packages/holds`:
      `pnpm exec vitest run test/check.test.ts` (the module `../src/check.js` does not exist). In
      `apps/api`: `pnpm exec vitest run test/hold-link.test.ts test/hold-unlink.test.ts`.
      Expected: each test fails at `runH68` (`runHoldCheck` is not an export of `@prb/holds`).
      `TC-R1-08-58` and `TC-R1-50-13` pass after Task 1 with their new counts.
- [ ] **Step 3: Commit.**
      `test(red): TC-R1-68-33 to TC-R1-68-44, TC-R1-68-46`
- [ ] **Step 4: Write `work.ts`, `check.ts`, `job.ts`** and the exports. Remove the `existsSync`
      guard of `work.ts` in `hold-boundaries.test.ts`.
- [ ] **Step 5: Run.** `pnpm build`. `pnpm exec vitest run` in `packages/holds`. In `apps/api`:
      the 2 new files, `test/duplicate-decision.test.ts`, `test/unlink.test.ts`,
      `test/hold-submit.test.ts`. Expected: all pass.
- [ ] **Step 6: Commit.** `feat(holds): the re-check of the link groups after a link and an unlink`

## Task 8: The worker queue `hold-check`

**Files:**

- Modify: `apps/worker/src/queues.ts`, `apps/worker/src/worker.ts`, `apps/worker/package.json`
- Create: `apps/worker/src/processors/hold.processor.ts`
- Create: `apps/worker/test/hold-jobs.test.ts`

**Interfaces:**

```ts
// queues.ts
// QUEUES: holdCheck: 'hold-check'
export const HOLD_JOBS = { check: 'hold-check' } as const;
export const HOLD_CHECK_INTERVAL_MS = 5000;

// hold.processor.ts (the form of duplicate.processor.ts)
export interface HoldProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  now?: (() => Date) | undefined;
}
export function createHoldProcessor(deps: HoldProcessorDeps): (job: Job) => Promise<unknown>;
// A job with another name: Error('unknown_job'). An error of runHoldCheckJob: cleanError(error).
```

In `worker.ts`: 1 `Worker` on `QUEUES.holdCheck` with `concurrency: 1`; `logFailures(worker,
logger, 'hold')` (add `'hold'` to the kind type: the line is `hold_job_failed`); 1 `Queue`; the
scheduler `HOLD_JOBS.check` each `HOLD_CHECK_INTERVAL_MS` with `SUMMARY_TEMPLATE_OPTIONS` (1
attempt: the next run is the retry); `...Object.values(HOLD_JOBS)` in the job names of the
telemetry.

- [ ] **Step 1: Write the failing tests** in `apps/worker/test/hold-jobs.test.ts` (the pattern of
      `apps/worker/test/duplicate-jobs.test.ts`):
  - `it('TC-R1-68-33 (worker) the job hold-check runs runHoldCheckJob and gives its sums')`: 2
    seeded complete application rows of 2 accounts, 1 link. Add the job `hold-check`. The job
    result has `processed` 2 and `held` 1; the later row is `held`.
  - `it('TC-R1-68-33 (worker, schedule) the worker registers the scheduler hold-check each 5 s')`.
  - `it('TC-R1-68-40 (worker) a job with another name fails with unknown_job, and a failed job writes hold_job_failed with no URL')`.
- [ ] **Step 2: Run and see the failure.** In `apps/worker`:
      `pnpm exec vitest run test/hold-jobs.test.ts`. Expected: each test fails (no worker reads
      the queue `hold-check`; the job stays in the state `waiting`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-33 (worker), TC-R1-68-40 (worker)`
- [ ] **Step 4: Write the processor** and change `queues.ts` and `worker.ts`.
- [ ] **Step 5: Run.** `pnpm build`, then `pnpm exec vitest run` in `apps/worker`. Repair each
      test that compares the full list of the queues, the schedulers or the job names.
- [ ] **Step 6: Commit.** `feat(worker): the queue hold-check`

## Task 9: The queue of the open holds (admin API, 2 read routes)

**Files:**

- Create: `apps/api/src/hold/tokens.ts`, `hold.module.ts`, `hold.controller.ts`,
  `hold.service.ts`, `hold.dto.ts`, `hold-cursor.ts`
- Modify: `apps/api/src/groups.ts` (`HoldModule` in `admin`)
- Modify: `packages/http/src/error.filter.ts` (`'hold_not_found'` 404,
  `'hold_already_decided'` 409)
- Modify: `packages/holds/src/store.ts`, `src/index.ts` (the 3 read functions)
- Create: `apps/api/test/hold-queue.test.ts`, `apps/api/test/hold-cursor.unit.test.ts`

**Interfaces:**

```ts
// packages/holds/src/store.ts
export interface HoldSide { applicationId: string; applicationNo: string; submittedAt: Date; candidateId: string; name: string }
export interface HoldRow {
  id: string; heldAt: Date; heldAtText: string; // the database text with microseconds, for the cursor
  trigger: HoldTrigger; status: HoldStatus;
  decidedAt: Date | null; decidedBy: string | null; decisionReason: string | null;
  held: HoldSide; valid: HoldSide;
}
// The open holds in the order held_at, id, after the position.
export async function listOpenHolds<DB>(db: Kysely<DB> | Transaction<DB>, input: { limit: number; after?: { heldAtText: string; id: string } }): Promise<HoldRow[]>;
export async function countOpenHolds<DB>(db: Kysely<DB> | Transaction<DB>): Promise<number>;
// Not a UUID: undefined.
export async function findHold<DB>(db: Kysely<DB> | Transaction<DB>, id: string): Promise<HoldRow | undefined>;

// apps/api/src/hold/tokens.ts
export const HOLD_DRIVES = Symbol('HOLD_DRIVES'); // a DriveConnectionsHolder

// apps/api/src/hold/hold-cursor.ts: `<payload>.<check>` as apps/api/src/duplicate/cursor.ts;
// the payload text is `h1|<drive code>|<held_at text>|<hold id>`.
export function encodeHoldCursor(position: { driveCode: string; heldAtText: string; id: string }): string;
export function decodeHoldCursor(text: string, driveCode: string): { heldAtText: string; id: string } | undefined;

// apps/api/src/hold/hold.dto.ts
export class HoldListQueryDto { limit?: string; cursor?: string } // the 2 patterns of ListQueryDto
export class HoldDecisionDto { decision!: string; reason?: string | null } // /^(release|cancel)$/; /^[\s\S]{0,4000}$/u

// apps/api/src/hold/hold.service.ts
export const DEFAULT_LIMIT = 50;
export interface HoldCall { actor: StaffAccount; auditOf: (action: AuditAction) => AuditContext; requestId: string | null }
export interface HoldParty { applicationNo: string; submittedAt: string; registrationNo: string; name: string }
export interface HoldItem { id: string; heldAt: string; trigger: HoldTrigger; held: HoldParty; valid: HoldParty }
export interface HoldPage { items: HoldItem[]; nextCursor: string | null; total: number }
export interface HoldView extends HoldItem {
  status: HoldStatus;
  decision:
    | { decision: 'release' | 'cancel'; reason: string; decidedAt: string; decidedBy: { name: string } }
    | { decision: 'lifted'; reason: null; decidedAt: string; decidedBy: null }
    | null;
}
export class HoldService {
  list(call: HoldCall, driveCode: string, query: HoldListQueryDto): Promise<HoldPage>;
  get(call: HoldCall, driveCode: string, pathId: string): Promise<HoldView>;
}

// apps/api/src/hold/hold.controller.ts: @Controller('admin/v1/drives/:driveCode/holds')
@RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' }) @Get()
list(@Param('driveCode') driveCode: string, @Query() query: HoldListQueryDto, @Req() req: Request): Promise<HoldPage>;
@RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' }) @Get(':id')
get(@Param('driveCode') driveCode: string, @Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request): Promise<HoldView>;
```

The service rules:

- The drive: `DRIVE_CODE_PATTERN` of `@prb/drives` does not match, or the holder throws
  `DriveNotFoundError` or `DriveNotReadyError`: `404` `drive_not_found`, before each read.
- `list`: 1 `withAudit` on the drive database (action `application_hold.list_read`, `objectType`
  `HOLD_OBJECT_TYPE`; `new_value` `{ limit, page: 'first' | 'next', returned, total }`). A cursor
  that `decodeHoldCursor` refuses: `400` (no audit row). `limit + 1` rows are read.
- `get`: 1 `withAudit` (action `application_hold.read`, `objectId` the ID in lower case). No row:
  `404` `hold_not_found` (thrown in the transaction: no audit row).
- The registration numbers: `findAccountIdentities(this.runtime.db, <candidate ids>)`. A missing
  identity throws `Error('hold_account_missing')`. The name of the staff member:
  `findStaffById(this.runtime.db, decidedBy)`.
- `guarded` (D12): an `HttpException` goes to the caller; each other error gives 1 error line
  `hold_admin_error` with `errorFields(error)`, `driveCode` (only when it matches the pattern),
  `accountId` (the staff ID) and `requestId`, then `500`.
- An answer has no account UUID, no mobile number, no e-mail address and no date of birth.

- [ ] **Step 1: Write the failing tests.** `d` is `Z0`. The default Given `G`: `A1`-`A2` linked,
      `S(A1)` at `T1`, `S(A2)` at `T1+60`; `h2` is the ID of `hold(A2)`.
  - `apps/api/test/hold-cursor.unit.test.ts`:
    `it('TC-R1-68-52 (cursor) a cursor of another drive, a changed cursor and a broken cursor are refused')`.
  - `apps/api/test/hold-queue.test.ts`:
    - `it('TC-R1-68-50 the queue of a drive shows the held and the valid application, and the read is in the audit log')`:
      `G`; `w.at(900)`; `PA1` and `SA1` send `HL(d)`. Each `200` with strictly `{ items: [{ id:
h2, heldAt: '2024-03-10T06:31:00.000Z', trigger: 'submit', held: { applicationNo:
'TN24000002', submittedAt: '2024-03-10T06:31:00.000Z', registrationNo: reg(A2), name:
'ANANYA MANDAL' }, valid: { applicationNo: 'TN24000001', submittedAt:
'2024-03-10T06:30:00.000Z', registrationNo: reg(A1), name: 'ANANYA MONDAL' } }],
nextCursor: null, total: 1 }`. The answer text has no account ID, no mobile number, no
      e-mail address and no `1995-06-15`. `Z0` has 2 events `application_hold.list_read`, each
      with the actor context of its reader and `new_value` `{ limit: 50, page: 'first',
returned: 1, total: 1 }`.
    - `it('TC-R1-68-51 only the open holds, in the order held_at then id')`: 4 `seedHold` rows
      with `held_at` `T1+10`, `T1+20`, `T1+20`, `T1+30`; `k4` is set `released` and `k1` is set
      `lifted` with SQL as the superuser (see "Test-case edits"). `HL(d)`: `items` are `[k2, k3]`
      (`k2` has the lower ID), `total` `2`.
    - `it('TC-R1-68-52 an empty list, the limit and the paging')`: (a) `HL(ZM)`: `{ items: [],
nextCursor: null, total: 0 }`. (b) 101 `seedHold` rows in `Z0` with distinct `held_at`:
      `HL(d, { limit: '100' })` gives 100 items and a `nextCursor`; `HL(d, { cursor })` gives 1
      item and `nextCursor` null; `total` is `101` in both; no ID is in both pages. (c)
      `{ limit: '1' }`: 1 item, a `nextCursor`, `total` `101`. (d) `{ limit: '0' }`,
      `{ limit: '101' }`, `{ limit: '050' }`, `{ limit: '' }`, `{ cursor: 'abc' }` and
      `?limit=1&limit=2`: each `400` `bad_request`, and no audit event.
    - `it('TC-R1-68-53 the drive comes only from the path')`: `h4` is an open hold of `ZM` (2
      `seedApp` rows of `A3`, `A4`, the link, `settle68()`). (a) `HL(ZM)`: only `h4`. (b)
      `HL('zz99')`, (c) `HL('wbps26')` (state `creating`), (e) `HL('T_NOFEE_2024')`: `404`
      `drive_not_found`. (d) `HL(encodeURIComponent("t_nofee_2024' OR '1'='1"))`: `404` or `400`,
      and the body has no SQL text. (f) `HL(d, { drive: 't_mixfee_2024' })`: `400`. Only (a)
      adds an audit event.
    - `it('TC-R1-68-54 a Bengali name and a spelling variant are shown as stored')`: `A1`-`A3`
      linked, `S(A1)`, `S(A3)`. In `HL(d)` and `HG(d, <hold(A3)>)`: `held.name` is equal to
      `অনন্যা মণ্ডল` (NFC) as `Buffer`, and `valid.name` to `ANANYA MONDAL`.
    - `it('TC-R1-68-55 1 hold, and the read is in the audit log')`: `HG(d, h2)` and
      `HG(d, h2.toUpperCase())`: each `200` with the keys of the item plus `status: 'open'` and
      `decision: null`; `id` is `h2` in lower case. 2 events `application_hold.read` with
      `object_id` `h2` in lower case.
    - `it('TC-R1-68-29 a hold of the last second of the window stays in the queue after the close')`:
      `S(A1)` at `LAST` − 60 s; clock `LAST`; `S(A2)`: `200`, `held`, `submitted_at` `LAST`.
      Clock `AFTER`; `PA1` sends `HL(d)`: `200` with 1 item, the hold of `A2`. (`LAST` and
      `AFTER` are the values of `submit-world.ts`: the last millisecond of the window and the
      first moment after it.)
- [ ] **Step 2: Run and see the failure.** In `apps/api`:
      `pnpm exec vitest run test/hold-queue.test.ts test/hold-cursor.unit.test.ts`. Expected:
      each route test fails with `404` (no route); the cursor test fails (no module).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-29, TC-R1-68-50 to TC-R1-68-55`
- [ ] **Step 4: Write the module**, the 2 routes, the 3 read functions of the store and the 2
      error codes. `HoldModule`: `controllers: [HoldController]`, `providers: [HoldService,
{ provide: HOLD_DRIVES, useFactory: () => new DriveConnectionsHolder() }]`. Remove the
      `existsSync` guard of `apps/api/src/hold` in `hold-boundaries.test.ts`.
- [ ] **Step 5: Run.** `pnpm build`. In `apps/api`: the 2 new files and each test that reads the
      route list of the admin group (`grep -rln "admin/v1/duplicates" apps/api/test`). In
      `packages/holds` and `packages/repo-tests`: `pnpm exec vitest run`.
- [ ] **Step 6: Commit.** `feat(api): the queue of the held applications of a drive`

## Task 10: The decision of a hold (admin API)

**Files:**

- Modify: `apps/api/src/hold/hold.controller.ts`, `apps/api/src/hold/hold.service.ts`
- Create: `apps/api/test/hold-decision.test.ts`, `apps/api/test/hold-access.test.ts`
- Modify: `apps/api/test/hold-unlink.test.ts` (TC-R1-68-45)

**Interfaces:**

```ts
// hold.service.ts
export interface HoldDecisionResult { id: string; decision: 'release' | 'cancel'; state: 'submitted' | 'cancelled'; decidedAt: string }
decide(call: HoldCall, driveCode: string, pathId: string,
  input: { decision: 'release' | 'cancel'; reason?: string | null | undefined }): Promise<HoldDecisionResult>;

// hold.controller.ts
@RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' }) @Post(':id/decision') @HttpCode(200)
decide(@Param('driveCode') driveCode: string, @Param('id', new ParseUUIDPipe()) id: string,
  @Body() body: HoldDecisionDto, @Req() req: Request): Promise<HoldDecisionResult>;
```

The order in `decide`: `checkReason` of `apps/api/src/duplicate/reason.ts` (`422`
`reason_required`, `422` `reason_too_long`; `MAX_REASON` 1000 code points); the drive (`404`
`drive_not_found`); 1 `withAudit` on the drive database (`read committed`; action
`application.hold_decided`, `objectType` `HOLD_OBJECT_TYPE`, `objectId` the ID in lower case,
`oldValue` `{ status: 'open', state: 'held' }`, `newValue` `{ status: 'released', state:
'submitted' }` or `{ status: 'cancelled', state: 'cancelled' }`, `reason`, `reasonRequired:
true`) with `decideHold(trx, { holdId, decision, decidedBy: call.actor.id, reason, now })`;
`'not_found'`: `404` `hold_not_found`; `'already_decided'`: `409` `hold_already_decided` (both
thrown in the transaction: no audit row). After the commit: 1 info line `hold_decided` with
`driveCode`, `holdId` (lower case), `decision`, `actorId`, `requestId`. The window of the drive
is not read.

- [ ] **Step 1: Write the failing tests.** `G`, `d`, `h2` as in Task 9. `HD(d, h, body)` is
      `POST ${HOLDS(d)}/${h}/decision`. A helper `plain(res)` asserts that the body keys are
      exactly `error` and `requestId` and that the body and the headers have none of: `stack`,
      a SQLSTATE of the form `[0-9A-Z]{5}` after `SQLSTATE`, `application_hold`, `application`
      as a table name, `decided_by`, `_check`, `_key`, `.ts`, `/home/`, and a candidate name.
      Each test that gets an error answer calls `plain(res)`.
  - `apps/api/test/hold-decision.test.ts`:
    - `it('TC-R1-68-56 a release makes the application valid again and is in the audit log')`:
      `G`; `w.at(900)`; `PA1` sends `HD(d, h2, { decision: 'release', reason: RD })`: `200` with
      strictly `{ id: h2, decision: 'release', state: 'submitted', decidedAt:
'2024-03-10T06:45:00.000Z' }`. `hold(A2)`: `released`, `decided_at` `T1+900`, `decided_by`
      the ID of `PA1`, `decision_reason` `RD`. `app(A2)`: `submitted` / `not_required`. 1 `txid`:
      1 event `application.hold_decided` (actor context of `PA1`, `actor_role` `prb_admin`,
      `object_type` `application_hold`, `object_id` `h2`, the 2 values, `reason` `RD`), 1
      `UPDATE` on `application_hold`, 1 `UPDATE` on `application`. 1 `summary_outbox` row with
      `application_state` `submitted`. The chain check passes.
    - `it('TC-R1-68-57 a cancel sets the application cancelled')`: `SA1`: `200` `{ id: h2,
decision: 'cancel', state: 'cancelled', decidedAt }`; the hold `cancelled` with
      `decided_by` `SA1`; `app(A2)` `cancelled` / `not_required`; the event has `actor_role`
      `super_admin` and `new_value` `{ status: 'cancelled', state: 'cancelled' }`; 1 `UPDATE` on
      each table; 1 `summary_outbox` row `cancelled`; `app(A1)` does not change.
    - `it('TC-R1-68-58 the body is a closed list')`: (a) to (j) of the test case: each `400`
      `bad_request`. (k) to (o): each `422` `reason_required`. `hold(A2)` and `app(A2)` do not
      change; no event `application.hold_decided`.
    - `it('TC-R1-68-59 the reason: 1 to 1000 code points, Bengali text, and SQL text as data')`:
      6 `seedHold` rows `g1` to `g6`. (a) `x`; (b) 1000 times `a`; (c) 500 times `কি`; (d) `RB`;
      (e) `x'); DROP TABLE application_hold;--`: each `200`, and `decision_reason` and the
      `reason` of the event are equal to the sent text as `Buffer`. `application_hold` exists.
      (f) 1001 times `a` and (g) 501 times `কি` to `g6`: `422` `reason_too_long`. (h) 4001 times
      `a`: `400`. `g6` stays `open`.
    - `it('TC-R1-68-60 a hold ID that is not a hold of this drive')`: `h4` of `ZM`. `HD` and `HG`
      with (a) a random UUID, (b) `h4`, (c) the account ID of `A2`: `404` `hold_not_found`. (d)
      `abc`, (e) `1' OR '1'='1` (encoded), (f) `id(A2)`: `400` `bad_request`. `h4` stays `open`.
      No body has SQL text. `counts(Z0)` and `counts(ZM)` do not change.
    - `it('TC-R1-68-61 a decided hold and a lifted hold cannot be decided')`: `hold(A2)` released
      by `PA1`; `A3`-`A4` linked, `S(A3)`, `S(A4)`, then the unlink. `SA1` sends `cancel` for
      `h2`; `PA1` sends `release` for `hold(A4)`: each `409` `hold_already_decided`. The 2 hold
      rows and the 2 application rows do not change.
    - `it('TC-R1-68-62 a repeated decision')`: 2 times `release`: `200`, then `409`.
      `decided_at` stays `T1+900`. 1 event `application.hold_decided` and 1 outbox row of the
      decision.
    - `it('TC-R1-68-63 2 decisions at the same time on 1 hold')`: 20 rounds with `seedHold`;
      `Promise.all` of `PA1` `release` (`RD`) and `PA3` `cancel` (`Wrong application`). 1 `200`
      and 1 `409` `hold_already_decided`; no `500`; the hold and the application have the pair
      of values of the `200` request; 1 event with the actor of the `200`.
    - `it('TC-R1-68-64 a decision and the lift at the same time')`: 5 rounds (see "Test-case
      edits"); `w.pair()`, linked, both submitted. `Promise.all` of `HD(…, cancel, RD)` and
      (`UB`, then `settle68()`). Result (a): `200`, hold `cancelled`, `app(Y)` `cancelled`, no
      `application.hold_lifted`. Or (b): `409`, hold `lifted`, `app(Y)` `submitted`, no
      `application.hold_decided`. Never both events. No unprocessed work row; no `500`.
    - `it('TC-R1-68-65 the browser cannot name a state, an application or the staff member')`:
      (a) to (d): each `400`; `hold(A2)` and `app(A1)` do not change. (e) the header
      `X-Staff-Id: <SA1 id>`: `200`; `decided_by` and the `actor_id` of the event are `PA1`.
    - `it('TC-R1-68-66 a decision after the close of the window')`: the clock of `M` is `AFTER`
      - 30 days: `200`; `app(A2)` `submitted`.
    - `it('TC-R1-68-26 a released application stays valid and still counts for the others')`:
      `A1`-`A2`, `A2`-`A3` linked; `S(A1)`, `S(A2)` (held); `PA1` releases `hold(A2)`; `S(A3)` at
      `T1+120`; `settle68()`. `hold(A3)` names `id(A1)`; `app(A2)` `submitted`; `hold(A2)`
      `released`; `holds()` has 1 row for `id(A2)`.
    - `it('TC-R1-68-71 after a release, a re-check never holds the application again')`: `PA1`
      released `h2`; `S(A3)` at `T1+30`; `link(A2, A3)`; `settle68()` 2 times. `app(A2)`
      `submitted`; 1 hold row for `id(A2)`; `app(A3)` `held`, its hold names `id(A1)`.
  - `apps/api/test/hold-unlink.test.ts`:
    `it('TC-R1-68-45 a decided hold does not change at the unlink')`: the 2 groups; `PA1`
    released `hold(A2)` and cancelled `hold(A4)`; the 2 unlinks; `settle68()`. `hold(A2)`
    `released` / `app(A2)` `submitted`; `hold(A4)` `cancelled` / `app(A4)` `cancelled`; no event
    `application.hold_lifted`.
  - `apps/api/test/hold-access.test.ts` (`ALL3` = `HL(d)`, `HG(d, h2)`, `HD(d, h2, { decision:
'release', reason: RD })`):
    - `it('TC-R1-68-47 no route answers without a staff session')`: `G`; step 1 of the login of
      `PA1`. `ALL3` with (a) no cookie, (b) `__Host-prb_staff=abc`, (c) the pending cookie, (d)
      the candidate cookie of `A2`: each `401`, `plain(res)`. (e) the 3 paths on `C` with the
      cookie of `A2`: each `404`. No answer has a name, a registration number or an application
      number. `hold(A2)` does not change.
    - `it('TC-R1-68-48 a staff member without hold.decide gets 403')`: `PU4`, `PU1`, `PU5`:
      `ALL3` each `403`, `plain(res)`, and the body does not contain `hold.decide`. `VO1`: `401`.
      `hold(A2)` does not change. No event `application_hold.list_read` or
      `application_hold.read`.
    - `it('TC-R1-68-49 the 3 routes have 1 permission marker, and the guard checks the Origin, the media type and the password rule')`:
      (a) `M` starts; the route check (the pattern of `TC-R1-08-50` in
      `apps/api/test/duplicate-access.test.ts`) gives for each of the 3 routes exactly the marker
      `{ kind: 'permission', code: 'hold.decide', scope: { kind: 'drive', drive: 'driveCode' } }`.
      (b) `Origin: https://evil.example.test`: `403`. (c) no `Origin`: `403`. (d)
      `Content-Type: text/plain`: `415` `unsupported_media_type`. (e) `PA2`: `403`
      `password_change_required`. `hold(A2)` does not change.
    - `it('TC-R1-68-67 a refused request writes no row')`: the 6 requests of the test case give
      `404`, `400`, `422`, `403`, `401`, `404`. After all: `counts(Z0)` does not change, and the
      rows of `application` and `application_hold` are equal.
    - `it('TC-R1-68-68 a database error gives 500 with no detail and changes nothing')`: as the
      superuser in `Z0`: `revoke update on public.application from prb_app` (see "Test-case
      edits"). `HD`: `500` `internal_error`, `plain(res)`. `hold(A2)` `open`, `app(A2)` `held`,
      `counts(Z0)` does not change. 1 line `hold_admin_error` with no reason text and no name.
      `grant update on public.application to prb_app` (in `finally`). `HD` again: `200`.
    - `it('TC-R1-68-69 each error answer has only error and requestId')`: collect 1 answer of
      each status of this file and of `hold-decision.test.ts` (`400`, `401`, `403`, `404` of the
      drive, `404` of the hold, `409`, `415`, `422`, `500`) and call `plain(res)` for each.
    - `it('TC-R1-68-70 no log line has a candidate value or a reason')`: the decisions of
      TC-R1-68-56, -57 and -59 (d), the hold of TC-R1-68-33 and the lift of TC-R1-68-42. Each
      decision writes 1 info line `hold_decided` with `driveCode`, `holdId` (lower case),
      `decision`, `actorId`, `requestId`. `workerLog` has `application_held` and
      `application_hold_lifted` lines with `driveCode`, `holdId`, `trigger`. The text of all log
      lines of `C`, `M` and the worker has none of: `RD`, `RB`, the 4 names, `TN24`, the
      registration numbers, the mobile numbers, the account ID of the valid application, a
      cookie value.
- [ ] **Step 2: Run and see the failure.** In `apps/api`:
      `pnpm exec vitest run test/hold-decision.test.ts test/hold-access.test.ts test/hold-unlink.test.ts`.
      Expected: each test that sends `HD` fails with `404` (no route `POST .../decision`).
- [ ] **Step 3: Commit.**
      `test(red): TC-R1-68-26, -45, -47, -48, -49, -56 to -71`
- [ ] **Step 4: Write `decide`** in the service and the route in the controller.
- [ ] **Step 5: Run.** `pnpm build`. In `apps/api`: each `test/hold-*.test.ts`. Expected: all
      pass.
- [ ] **Step 6: Commit.** `feat(api): the decision of a held application by a PRB admin`

## Task 11: What the candidate sees

**Files:**

- Modify: `packages/summary/src/next-action.ts` and its unit test file (find it with
  `grep -rln "nextActionOf" packages/summary/test`)
- Modify: `apps/portal/components/applications/state-text.ts`,
  `apps/portal/test/applications-screen.test.ts`
- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json` (1 new key each), and the test
  of the keys (the pattern of `packages/ui/test/i18n-r1-23.test.ts`: a new file
  `packages/ui/test/i18n-r1-68.test.ts`)
- Create: `apps/api/test/hold-candidate.test.ts`

**Interfaces:**

```ts
// next-action.ts
export type ApplicationKind = 'draft' | 'complete' | 'feeDue' | 'cancelled' | 'other';
// applicationKindOf: after the draft line: `if (state === 'cancelled') return 'cancelled';`
// nextActionOf: case 'cancelled': return { kind: 'none' };

// state-text.ts: KEYS.cancelled = 'applications.state.cancelled'; TONES.cancelled = 'neutral'.

// en.json: "applications.state.cancelled": "Cancelled"
// bn.json: "applications.state.cancelled": "বাতিল"   (draft for the Board's Bengali reader)
```

- [ ] **Step 1: Write the failing tests.**
  - The unit test file of `nextActionOf`:
    `it('TC-R1-68-75 held and cancelled have no action; a released application has the download')`:
    with `windowOpen` `true` and `false`: `('held', 'not_required')` gives `{ kind: 'none' }`;
    `('cancelled', 'not_required')` gives `{ kind: 'none' }`; `('submitted', 'not_required')`
    gives `{ kind: 'download', href: confirmationHref(driveCode) }`.
    `applicationKindOf('cancelled', 'not_required')` is `'cancelled'`;
    `applicationKindOf('held', 'not_required')` is `'other'`.
  - `apps/portal/test/applications-screen.test.ts`:
    `it('TC-R1-68-74 a held application shows In process and a cancelled one shows Cancelled, each with no action')`:
    (a) an entry `held` / `{ kind: 'none' }`: the card has the text `In process`, no button and
    no link. (b) `cancelled`: the text `Cancelled`, no button and no link. (c) `lang` `bn`: the
    Bengali value of `applications.state.other` and `বাতিল`.
  - `packages/ui/test/i18n-r1-68.test.ts`:
    `it('TC-R1-68-74 (keys) the key applications.state.cancelled is new in en.json and bn.json, and no other key or value changes')`:
    the pattern of `TC-R1-23-29 (keys)`: the keys and values of `main` are equal but for the 1
    new key; the `bn` value is Bengali and in NFC.
  - `apps/api/test/hold-candidate.test.ts` (`runSummaryCopy` as in
    `apps/api/test/applications-copy.test.ts`; `apps` of `applications-world.ts`):
    - `it('TC-R1-68-72 the summary row follows the hold and the release')`: `G`; the copy; the
      `candidate_summary` row of `TN24000002` has `application_state` `held` and `payment_state`
      `not_required`. `PA1` releases `h2`; the copy; the row has `submitted`. The row of
      `TN24000001` has `submitted` both times.
    - `it('TC-R1-68-73 My applications gives no action for a held application and no data of the other account')`:
      `G`; the copy; `GET /candidate/v1/applications` with the session of `A2`: `200`; the entry
      of `t_nofee_2024` has `applicationNo` `TN24000002` and `nextAction` `{ kind: 'none' }`; the
      answer text has no `TN24000001`, no registration number of `A1`, no `ANANYA MONDAL` and no
      hold ID.
- [ ] **Step 2: Run and see the failure.** `TC-R1-68-75` fails at `applicationKindOf` (`'other'`,
      not `'cancelled'`). `TC-R1-68-74` (b) fails (`In process`, not `Cancelled`).
      `TC-R1-68-74 (keys)` fails (no key). `TC-R1-68-72` and `TC-R1-68-73` pass (the feed of
      R1-04 and the rule of R1-23 serve the state `held` with no change; say so in the commit
      body).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-72, TC-R1-68-73, TC-R1-68-74, TC-R1-68-75`
- [ ] **Step 4: Change** `next-action.ts`, `state-text.ts` and the 2 translation files. Repair
      each R1-23 test that gives `cancelled` as an "other" state (list it for the PR body).
- [ ] **Step 5: Run.** `pnpm build`. `pnpm exec vitest run` in `packages/summary`, `packages/ui`
      and `apps/portal`; in `apps/api`: `test/hold-candidate.test.ts test/applications.test.ts`.
- [ ] **Step 6: Commit.** `feat(portal): the text Cancelled for a cancelled application`

## Task 12: Console: the function `holds` and the view functions

**Files:**

- Modify: `packages/ui/src/console/text.ts` (after `duplicates`:
  `{ key: 'holds', label: 'Held applications', href: '/holds' }`)
- Modify: `apps/console/lib/navigation.ts` (`BUILT_FUNCTIONS` gets `'holds'` after
  `'duplicates'`; `FUNCTION_RULE.holds = 'hold.decide'`)
- Modify: `apps/console/lib/messages.ts` (`HOLD_TEXT`), `apps/console/lib/admin-api.server.ts`,
  `apps/console/lib/form-token.server.ts`
- Create: `apps/console/lib/hold-view.ts`
- Create: `apps/console/test/hold-view.test.ts`, `apps/console/test/hold-api.test.ts`
- Modify: `apps/console/test/navigation.test.ts`, `apps/console/test/audit-view.test.ts`,
  `apps/console/test/form-token.test.ts`, and the `@prb/ui` tests that count the keys of
  `CONSOLE_FUNCTIONS`

**Interfaces:**

```ts
// hold-view.ts (no 'server-only')
export const HOLD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HOLD_DECISIONS = ['release', 'cancel'] as const;
export type HoldDecision = (typeof HOLD_DECISIONS)[number];
export type HoldFormError = 'decision_required' | 'reason_required' | 'reason_too_long';
export const HOLD_NOTICES = ['released', 'cancelled', 'already-decided'] as const;
export type HoldNoticeKey = (typeof HOLD_NOTICES)[number];
export interface HoldPartyView {
  applicationNo: string;
  submittedAt: string;
  registrationNo: string;
  name: string;
}
export interface HoldItemView {
  id: string;
  heldAt: string;
  trigger: string;
  held: HoldPartyView;
  valid: HoldPartyView;
}
export interface HoldListAnswer {
  items: HoldItemView[];
  nextCursor: string | null;
  total: number;
}
export interface HoldAnswer extends HoldItemView {
  status: string;
  decision: {
    decision: string;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string } | null;
  } | null;
}
// The query of /holds: drive (DRIVE_CODE of admin-api.server.ts) and cursor. No drive: the form
// only. A key given 2 times, another key or a bad value: 'error'.
export function holdQuery(
  params: Params,
): { drive: string | null; cursor: string | null } | { error: true };
export function holdListHref(drive: string, cursor: string | null): string; // `/holds?drive=<d>[&cursor=<c>]`
export function holdHref(drive: string, id: string): string; // `/holds/<d>/<id in lower case>`
export function holdFormErrors(decision: string, reason: string): HoldFormError[]; // reasonError of drive-view.ts
export function holdFormErrorText(error: HoldFormError): string;
export type HoldOutcome =
  | { kind: 'notice'; notice: HoldNoticeKey }
  | { kind: 'form-error'; error: HoldFormError }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };
// 200: released or cancelled. 409 hold_already_decided: the notice already-decided. 422: the
// form error of the code. 401: session-ended. 403: no-access. 404: not-found. Else failed.
export function holdOutcome(decision: HoldDecision, answer: ActAnswer): HoldOutcome;
export function decisionWordOf(decision: string): string; // 'Released', 'Cancelled', 'Lifted after an unlink'
export function readHoldNotice(params: Params): HoldNoticeKey | undefined;
export function readHoldFormError(params: Params): HoldFormError[];

// admin-api.server.ts (the form of getDuplicates, getDuplicate, actDuplicate)
export function getHolds(
  token: string,
  forward: Forward,
  drive: string,
  cursor: string | null,
): Promise<Loaded<HoldListAnswer> | { status: 'bad_request' }>;
export function getHold(
  token: string,
  forward: Forward,
  drive: string,
  id: string,
): Promise<Loaded<HoldAnswer>>;
export function actHold(
  token: string,
  forward: Forward,
  drive: string,
  id: string,
  body: { decision: HoldDecision; reason: string },
): Promise<ActAnswer>;

// form-token.server.ts
/** base64url(HMAC-SHA256(key = session token, 'hold-act:<drive>:<hold id in lower case>')). */
export function holdTokenOf(sessionToken: string, drive: string, holdId: string): string;
export function holdTokenOk(
  sessionToken: string,
  drive: string,
  holdId: string,
  given: unknown,
): boolean;
```

`ActAnswer` and `Params` are the types that `actDuplicate` and `duplicate-view.ts` use today
(copy their names from the code). `HOLD_TEXT` has each text of the part "Console (proposed
value)" of the test-case file, with the same words: the 2 titles, the 2 `h1`, the caption and the
4 column names, `viewLink(no)` (`View the hold of <no>`), the empty text, the form `h2`, the 2
radio texts, the field name, the button, the 3 notices, the 3 form errors (`Select a decision`,
`Enter the reason`, `The reason must be 1000 characters or fewer`), `noAccess`, `notFound`
(`Held application not found`), the drive form (`Drive`, `Show`), and the texts of a failed load
and a failed action (the words of the same keys of `DUPLICATE_TEXT`).

- [ ] **Step 1: Write the failing tests.**
  - `apps/console/test/navigation.test.ts`: change `TC-R1-24-32` (10 keys built: `PA1` and `SA1`
    get `holds` after `duplicates`; `PU4`, `PU1`, `PU5` do not), and add
    `it('TC-R1-68-79 (navigation) the function holds follows hold.decide')`: `consoleNavigation`
    for a `prb_admin` and a `super_admin` with no grant has `holds`; for a `prb_user` with a
    grant `duplicate.check` (no drive) and for one with `duplicate.review` in `t_nofee_2024` it
    has no `holds`. Change `TC-R1-28-63` if it compares the full list.
  - `apps/console/test/hold-view.test.ts`:
    - `it('TC-R1-68-77 (view) the query, the links and the words of a hold')`: `holdQuery({})`
      gives `{ drive: null, cursor: null }`; `{ drive: 't_nofee_2024' }` gives the drive;
      `{ drive: 'T_NOFEE' }`, `{ drive: ['a', 'b'] }`, `{ x: '1' }`: `{ error: true }`.
      `holdListHref('t_nofee_2024', null)` is `/holds?drive=t_nofee_2024`. `holdHref` gives the
      ID in lower case. `decisionWordOf('release')` is `Released`.
    - `it('TC-R1-68-78 (view) the form errors before the call')`: `holdFormErrors('', '')` is
      `['decision_required', 'reason_required']`; `('cancel', '')` is `['reason_required']`;
      `('cancel', 1001 times a)` is `['reason_too_long']`; `('lift', RD)` is
      `['decision_required']`; `('cancel', RD)` is `[]`. The 3 texts of `holdFormErrorText`.
    - `it('TC-R1-68-80 (view) a 409 gives the notice already-decided')`: `holdOutcome` for `200`
      with `release` (`released`) and with `cancel` (`cancelled`), `409` (`already-decided`),
      `422 reason_required` (form error), `401`, `403`, `404`, `500` and a network error.
  - `apps/console/test/hold-api.test.ts` (the pattern of `duplicate-api.test.ts`):
    `it('TC-R1-68-77 (api) the 3 calls send the session cookie, the forward headers and only the fields of the action')`:
    the paths `/admin/v1/drives/t_nofee_2024/holds`, `.../holds/<id>` and
    `.../holds/<id>/decision`; the body of `actHold` is exactly `{ decision, reason }`.
  - `apps/console/test/form-token.test.ts`:
    `it('TC-R1-68-83 (token) the hold token is bound to the session, the drive and the hold')`.
- [ ] **Step 2: Run and see the failure.** In `apps/console`:
      `pnpm exec vitest run test/navigation.test.ts test/hold-view.test.ts test/hold-api.test.ts test/form-token.test.ts`.
      Expected: the new tests fail (no key `holds`; no module `hold-view`; no export `getHolds`,
      `holdTokenOf`).
- [ ] **Step 3: Commit.**
      `test(red): TC-R1-68-77 (view, api), -78 (view), -79 (navigation), -80 (view), -83 (token)`
- [ ] **Step 4: Write the code** of "Interfaces".
- [ ] **Step 5: Run.** `pnpm build`. `pnpm exec vitest run` in `packages/ui` and `apps/console`.
      Repair each test and each snapshot that lists the console functions.
- [ ] **Step 6: Commit.** `feat(console): the function Held applications and its view functions`

## Task 13: Console: the pages and the decision form

**Files:**

- Create: `apps/console/app/holds/page.tsx`
- Create: `apps/console/app/holds/[drive]/[id]/page.tsx`, `not-found.tsx`
- Create: `apps/console/app/holds/[drive]/[id]/act/route.ts`
- Create: `apps/console/components/holds/HoldDriveForm.tsx`, `HoldTable.tsx`, `HoldDetail.tsx`,
  `HoldDecisionForm.tsx`, `HoldNotice.tsx`
- Create: `apps/console/test/hold-act-route.test.ts`, `apps/console/test/hold-components.test.tsx`

**Interfaces:** The pattern is the code of R1-26: `apps/console/app/duplicates/page.tsx`,
`apps/console/app/duplicates/[id]/page.tsx`, `apps/console/app/duplicates/[id]/act/route.ts`,
`apps/console/components/duplicates/*`.

- `/holds` (`page.tsx`): `generateMetadata` gives `HOLD_TEXT.listTitle` (with the prefix
  `Error: ` for a bad query). `PageHeader` with the `h1` `Held applications`. `HoldDriveForm`: a
  `GET` form to `/holds` with a `select` `drive` (label `Drive`; the options are the drive codes
  of `getDashboardDrives`) and the button `Show`. With a drive: `getHolds`; the table
  `HoldTable` (caption `Held applications`; columns `Held at`, `Held application`, `Valid
application`, `Hold`; each cell of an application has the number and the name, a Bengali name
  with `lang="bn"` from `langOf`; the link `View the hold of <held applicationNo>` to
  `holdHref`); `EmptyState` with `No held applications in this drive.`; the paging links of the
  cursor. `unauthorized`: `redirect(endedPath(...))`. `forbidden`: `forbidden()`. `404` (not a
  ready drive) and `bad_request`: the form with the `ErrorSummary`. Each other status: the
  danger `Notice` with the request ID.
- `/holds/[drive]/[id]` (`page.tsx`): a drive that does not match `DRIVE_CODE` or an ID that does
  not match `HOLD_ID`: `notFound()`. `getHold`. The `h1` `Held application`. `HoldDetail` shows
  the 2 applications (number, name, registration number, submit time in IST with
  `formatIstTime`), the hold time and the trigger. `status` `open`: `HoldDecisionForm` (`h2`
  `Decide this hold`; a `fieldset` with the 2 radios `decision`; the `textarea` `reason` with the
  label `Reason for the decision`; the hidden `token` (`holdTokenOf`); the button `Save the
decision` (`SubmitOnceButton`); `method="post"`, `action` `<page>/act`: it works with no
  JavaScript). A decided hold: the decision (`decisionWordOf`, the name of the staff member, the
  reason, the time) and no form. `HoldNotice` reads `readHoldNotice`: the notice has
  `role="status"` and gets the focus (the pattern of `DuplicateNotice`). Form errors
  (`readHoldFormError`): the title starts with `Error: `, the `ErrorSummary` `There is a problem`
  links to the fields, and the focus is on the summary.
- `act/route.ts` (`POST` only): the order of `duplicates/[id]/act/route.ts`: the path (`404`
  plain page), the session cookie (`303` to the ended path), `holdTokenOk` (else `403` plain
  page with `HOLD_TEXT.noAccess`), `holdFormErrors` (`303` to the page with `form=decision` and
  1 `error` key for each code; no call), `actHold`, then `holdOutcome`: `notice`: `303` to
  `<page>?notice=<key>`; `form-error`: `303`; `session-ended`: `303`; `no-access`: `403`;
  `not-found`: `404` with `Held application not found`; `failed`: `503` for a network error or a
  `502`, `503`, `504` answer, else `500`. Each answer has `Cache-Control: no-store`. The handler
  logs nothing of the form.

- [ ] **Step 1: Write the failing tests.**
  - `apps/console/test/hold-act-route.test.ts` (the pattern of `duplicate-act-route.test.ts`):
    - `it('TC-R1-68-78 (route) an empty reason gives 303 with the form error and no call')`.
    - `it('TC-R1-68-83 (route) a good form posts 1 call and answers 303 with the notice cancelled')`.
    - `it('TC-R1-68-80 (route) a 409 answers 303 with the notice already-decided')`.
    - `it('TC-R1-68-79 (route) no session, a bad token, a bad path and a 403 of the admin group')`:
      `303` to the ended path; `403` plain page with no name and no number; `404`; `403`.
  - `apps/console/test/hold-components.test.tsx` (the pattern of
    `duplicate-components.test.tsx`):
    - `it('TC-R1-68-77 (components) the table shows the 2 applications of each hold, a Bengali name with lang bn, and the link of the hold')`.
    - `it('TC-R1-68-77 (components) an open hold has the form; a decided hold shows the decision and no form')`.
    - `it('TC-R1-68-83 (components) each control of the form has a label, and the form posts with no script')`:
      the 2 radios are in a `fieldset` with a `legend`; the `textarea` has its label; the form
      has `method="post"` and the `action` of the act route.
- [ ] **Step 2: Run and see the failure.** In `apps/console`:
      `pnpm exec vitest run test/hold-act-route.test.ts test/hold-components.test.tsx`. Expected:
      each test fails (the modules do not exist).
- [ ] **Step 3: Commit.**
      `test(red): TC-R1-68-77 (components), -78 (route), -79 (route), -80 (route), -83 (route, components)`
- [ ] **Step 4: Write the pages, the components and the route.**
- [ ] **Step 5: Run.** `pnpm exec vitest run` in `apps/console` (also `boundaries.test.ts`,
      `ui-boundary.test.ts`, `security.test.ts`), then `pnpm lint` and `pnpm typecheck` for the
      package.
- [ ] **Step 6: Commit.** `feat(console): the pages of the held applications`

## Task 14: End-to-end tests

**Files:**

- Create: `apps/console/e2e/admin/hold-world.ts` (test support)
- Create: `apps/console/e2e/admin/holds-flow.spec.ts` (TC-R1-68-77, -78, -80),
  `holds-access.spec.ts` (TC-R1-68-79), `holds-keyboard.spec.ts` (TC-R1-68-83)
- Create: `apps/portal/e2e/profile/applications/held.spec.ts` (TC-R1-68-81)
- Create: `apps/api/test/e2e/hold-flows.e2e.test.ts` (TC-R1-68-82)

**Interfaces:**

```ts
// apps/console/e2e/admin/hold-world.ts: the console e2e services have no candidate group and no
// worker (R1-26 planner decision D20). The rows come from fixed inserts as the superuser in the
// drive database prb_drive_kpsi26 (no trigger), with parameters only.
export const HOLD_DRIVE = 'kpsi26';
export const RD = 'Same person: the first application stays valid';
export interface HoldE2e {
  reset(): Promise<void>; // no application_hold row and no application row in kpsi26; the rights of prb_app given back
  // 2 candidates (duplicateWorld.candidate), 2 submitted application rows (TN24000001 valid,
  // TN24000002 held, state 'held') and 1 open hold row. Gives the hold ID.
  seedHold(input?: {
    heldName?: string;
    validName?: string;
    numbers?: [string, string];
  }): Promise<string>;
  holdRow(id: string): Promise<Row | undefined>;
  applicationState(applicationNo: string): Promise<string | undefined>;
}
export function holdWorld(world: World, dup: DuplicateE2e): HoldE2e;
```

Rules of each Playwright test: web-first waits only; after a page load, click again until the
target opens (`expect(async () => { ... }).toPass()`, as `clickUntil` of
`apps/portal/e2e/profile/applications/applications-world.ts`; TC-R1-58-43); `axe` only through
the app helper (`expectNoAxeViolations` of `apps/console/e2e/helpers.ts`, `axeViolations` of
`apps/portal/e2e/helpers.ts`; they call `allowAxeTime()`); a test that runs `axe` has
`test.setTimeout` longer than 30 s.

- [ ] **Step 1: Write the tests** (the code of Tasks 1 to 13 is there, so these tests can pass at
      the first run: see "Test-case edits", TDD gap 1).
  - `holds-flow.spec.ts`:
    - `test('TC-R1-68-77 a PRB admin opens the queue of a drive and releases a hold')`:
      `seedHold({ heldName: 'অনন্যা মণ্ডল', validName: 'ANANYA MONDAL' })`. Sign in `PA1`;
      viewport 1280 x 800. Click the menu link `Held applications`. Select the drive `kpsi26`,
      press `Show`. `expectNoAxeViolations(page)`. The `h1` is `Held applications`; the table
      has 1 row with the "Held at" time, `TN24000002` and `অনন্যা মণ্ডল`, `TN24000001` and
      `ANANYA MONDAL`. Press `View the hold of TN24000002`. `expectNoAxeViolations(page)`. The
      page shows the 2 applications and the form. Select `Release: the application becomes
valid`, fill `Reason for the decision` with `RD`, press `Save the decision`. The URL is
      the hold page; the notice `The application is released. It is valid now.`; the page shows
      `Released`, `ANITA ROY` and `RD`, and no form. The list shows `No held applications in
this drive.`. `applicationState('TN24000002')` is `submitted`. The console log has no
      error.
    - `test('TC-R1-68-78 a cancel needs a reason')`: `SA1`. Select `Cancel the application`,
      press `Save the decision`: the title starts with `Error: `, the `ErrorSummary` `There is a
problem` has the link `Enter the reason`, the summary has the focus, and `holdRow(id)` has
      `status` `open`. Fill `RD`, press again: the notice `The application is cancelled.`, and
      `applicationState('TN24000002')` is `cancelled`.
    - `test('TC-R1-68-80 a second admin with an old page sees that the hold was decided')`: 2
      browser contexts (`PA1`, `PA3`), both on the hold page. `PA1` releases with `RD`. `PA3`
      selects `Cancel the application`, fills `Wrong application`, presses `Save the decision`:
      the notice `This hold was already decided. The page shows the current decision.` and the
      decision `Released` by `ANITA ROY`. The application is `submitted`. The drive database has
      1 event `application.hold_decided`.
  - `holds-access.spec.ts`:
    `test('TC-R1-68-79 a PRB user has no menu link and no page; no session goes to the sign-in page')`:
    `PU4`: the menu has no link `Held applications`; `/holds?drive=kpsi26` and
    `/holds/kpsi26/<h2>` each show `You do not have access to this page` with the status `403`,
    and no name and no application number. Sign out; `/holds` goes to the sign-in page. The hold
    row does not change.
  - `holds-keyboard.spec.ts`:
    `test('TC-R1-68-83 the decision with the keyboard only, and with no JavaScript')`: 2 holds
    (`numbers` `['TN24000001', 'TN24000002']` and `['TN24000003', 'TN24000005']`). Context 1
    (`PA1`): Tab to the radio, Space, Tab to the reason, type `RD`, Tab to the button, Enter;
    each control has a visible focus (an outline that is not `none`) and an accessible name; the
    notice has the focus or is in a live region. Context 2 (`javaScriptEnabled: false`, `PA1`):
    select `Cancel the application`, fill `RD`, press the button; the `POST` answers `303` to
    the hold page; the notice `The application is cancelled.`; the hold is `cancelled`.
  - `held.spec.ts` (the fixture `apps` of `applications-world.ts`; a seeded `candidate_summary`
    row of the account: drive `wbp_cons_2024`, `application_no` `TN24000002`, state `held`,
    payment state `not_required`):
    `test('TC-R1-68-81 a held application shows In process with no action, in English and in Bengali')`:
    for the viewports 1280 x 800 and 390 x 844: `/applications`: the card of the drive shows
    `TN24000002` and `In process`; it has no button and no link (no `Download the application`).
    The page has no text `held`, no `TN24000001` and no `ANANYA MONDAL`. The menu has the links
    `Dashboard`, `My applications` and `Admit cards`. `axeViolations(page)` is `[]`.
    `/bn/applications`: the Bengali value of `applications.state.other`; `axeViolations(page)`
    is `[]`. The browser console has no candidate value.
  - `hold-flows.e2e.test.ts` (the pattern of `apps/api/test/e2e/duplicate-flows.e2e.test.ts`: `C`
    and `M` listen on free ports, each step is a fetch; timers call `runDuplicateCheckJob`,
    `runHoldCheckJob` and `runSummaryCopy` each 200 ms):
    `it('TC-R1-68-82 link, hold, release: the candidate sees In process, then the complete state')`:
    `A1` and `A2` submit on `Z0`. `GET /candidate/v1/applications` of each has the entry with
    `nextAction.kind` `download`. `PU4` confirms the pair with `R1`. Wait (at most 10 s) until
    no `hold_check_work` row is pending and the summary row of `A2` has `held`. `A2`: the entry
    has `nextAction` `{ kind: 'none' }` and the state `held`. `PA1`: `HL(Z0)` has 1 item with
    `TN24000002`; `HD` `release` with `RD`: `200`. Wait for the copy. `A2`: `nextAction.kind`
    `download`. `checkAuditChain` passes for the central database and for `Z0` (both tables).
- [ ] **Step 2: Run.**
      `cd /home/user/prb-portal/apps/console && PATH=/opt/node24/bin:$PATH pnpm exec playwright test e2e/admin/holds-flow.spec.ts e2e/admin/holds-access.spec.ts e2e/admin/holds-keyboard.spec.ts`;
      `cd /home/user/prb-portal/apps/portal && PATH=/opt/node24/bin:$PATH pnpm exec playwright test e2e/profile/applications/held.spec.ts`;
      in `apps/api`: `pnpm exec vitest run test/e2e/hold-flows.e2e.test.ts`. To see each test
      fail for the expected reason first, run it 1 time with the menu key `holds` removed from
      `BUILT_FUNCTIONS` (console), with the seed state `submitted` (portal) and with no
      `runHoldCheckJob` timer (API flow); put the 3 failure texts in the commit body. Then run
      with the full code: all pass.
- [ ] **Step 3: Commit.** `test: TC-R1-68-77 to TC-R1-68-83 (end-to-end)`

## Task 15: Docs

**Files:**

- Create: `packages/repo-tests/src/hold-docs.test.ts`
- Modify: `README.md`

- [ ] **Step 1: Write the failing test** (the pattern of
      `packages/repo-tests/src/duplicate-queue-docs.test.ts`):
      `it('TC-R1-68-76 the README names the permission, the routes, the states, the worker step and the audit actions of the held applications, and .env.example has no new setting')`:
      the permission table has a row whose first cell is `` `hold.decide` ``, with the scopes
      `all` and `drive`, the roles `super_admin` and `prb_admin`, and the built-in mark of
      `prb_admin`. The section `## Held applications` contains: `/admin/v1/drives/`, `/holds`,
      `/decision`, `held`, `cancelled`, `open`, `released`, `lifted`, `hold-check`,
      `hold_check_work`, `application_hold`, `application.held`, `application.hold_changed`,
      `application.hold_lifted`, `application.hold_decided`, `application_hold.list_read`,
      `application_hold.read`, `hold.check`, `0016_application_hold`, `0025_hold_check_work`,
      `application_held`, `hold_check_failed`, `hold_admin_error`. The section
      `## The admin console` contains `/holds`. No line of `.env.example` matches `/hold/i`.
- [ ] **Step 2: Run and see the failure.** In `packages/repo-tests`:
      `pnpm exec vitest run src/hold-docs.test.ts`. Expected: fails (no row `hold.decide`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-68-76`
- [ ] **Step 4: Write the README part**: the new section `## Held applications` after
      `## Duplicate check` (the rule and its assumptions A1 to A5; the 2 tables; the locks of D3;
      the 3 routes with their errors; the worker job and its 5 log lines; the audit table of the
      test-case file plus the central action `hold.check`; a runbook line: the admin group now
      opens drive pools with `DRIVE_POOL_MAX`; a line for R1-18: call `holdCheckOfAccount` in
      the transaction of the paid result), the row of the permission table, `/holds` in
      `## The admin console`, and `packages/holds` in `## Layout`.
- [ ] **Step 5: Run.** `pnpm exec vitest run` in `packages/repo-tests`; then at the root
      `pnpm lint`, `pnpm typecheck`, `pnpm format:check`.
- [ ] **Step 6: Commit.** `docs: the held applications (R1-68)`

---

## Test case map

| Task   | Test cases                                                                               |
| ------ | ---------------------------------------------------------------------------------------- |
| 1      | TC-R1-68-12, -13, -14, -15                                                               |
| 2      | support tests named TC-R1-68-17 (audit), -38 (audit), -41 (audit)                        |
| 3      | TC-R1-68-10, -11                                                                         |
| 4      | TC-R1-68-01 to -09                                                                       |
| 5      | package tests "(rule)" of -07, -16, -17, -18, -27, -31, -41, -42, -56, -63; -08 (source) |
| 6      | TC-R1-68-16 to -25, -27, -28, -30, -31, -32                                              |
| 7      | TC-R1-68-33 to -44, -46                                                                  |
| 8      | worker tests of -33, -40                                                                 |
| 9      | TC-R1-68-29, -50 to -55                                                                  |
| 10     | TC-R1-68-26, -45, -47, -48, -49, -56 to -71                                              |
| 11     | TC-R1-68-72 to -75                                                                       |
| 12, 13 | unit tests of -77, -78, -79, -80, -83                                                    |
| 14     | TC-R1-68-77 to -83                                                                       |
| 15     | TC-R1-68-76                                                                              |

All 83 test cases have a test step. No test case is without an owner.

## Test-case edits (old -> new) and TDD gaps

The lead agent lists these in the PR body. Each edit keeps the Then of the test case.

| No. | Test case                       | Old                                                                               | New                                                                                                                                                                         | Reason                                                                                                                                                                     |
| --- | ------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | TC-R1-68-12, -15                | "migrations up to `0015`" / "up to `0020`"                                        | each file before `0016_application_hold` / before `0025_hold_check_work` on the branch                                                                                      | `0015` (R1-17) and `0020` (R1-61) are not on `main`.                                                                                                                       |
| E2  | TC-R1-68-13, -14                | Given: `W68`, `A1`-`A2` linked, 2 submits                                         | Given: 2 seeded application rows and 1 seeded open hold row in a drive database of `packages/db/test`                                                                       | The migration task needs its failing tests before the submit code exists. The checks are database checks only.                                                             |
| E3  | TC-R1-68-14                     | parts (a) to (i)                                                                  | plus (j): an update of a decided hold fails with `23514`                                                                                                                    | Planner decision D9 (a decided hold never changes), as the gate addition TC-R1-50-41.                                                                                      |
| E4  | TC-R1-68-68                     | "revokes `UPDATE (state)` on `application` from `prb_app`"                        | revokes `UPDATE` on the table `application` from `prb_app`, then grants it again                                                                                            | `prb_app` has the table right `UPDATE` on `application` (drive `0001`, `0004`). PostgreSQL ignores the revoke of a column right when the table right exists.               |
| E5  | TC-R1-68-31, -39, -64           | 20 rounds through the API                                                         | 5 rounds through the API; 20 rounds in the package tests `TC-R1-68-31 (rule)` and `TC-R1-68-39 (step)` (for -64: 5 rounds through the API, and `TC-R1-68-63 (rule)` has 20) | Each API round needs 2 full drafts with uploads. `test (apps)` takes 22 to 26 min now (ROADMAP CI note of 2026-12-16). The lock code is the same code in the package test. |
| E6  | TC-R1-68-51, -52 (b), -59, -63  | holds made with submits, links and admin actions                                  | hold rows made with `seedHold` (SQL as the superuser); `k4` and `k1` of -51 get their status with SQL                                                                       | 101 holds need 202 accounts. The cases test the list, the reason and the lock, not the rule.                                                                               |
| E7  | TC-R1-68-77, -78, -79, -80, -83 | drive `t_nofee_2024`, holds made with `S(An)`                                     | drive `kpsi26`, rows made with `seedHold` of `apps/console/e2e/admin/hold-world.ts`; the numbers `TN24000001` and `TN24000002` stay                                         | The console e2e services have no candidate group, no worker and no drive `t_nofee_2024` (R1-26 planner decision D20).                                                      |
| E8  | TC-R1-68-81                     | `A2` with the held application `TN24000002` of `t_nofee_2024`, "the copy job ran" | a seeded `candidate_summary` row of the signed-in account: drive `wbp_cons_2024`, `TN24000002`, `held`, `not_required`                                                      | The portal e2e services have no admin group and no worker; `t_nofee_2024` of the portal e2e has the clock of 2021. The copy of a held row is in TC-R1-68-72.               |
| E9  | TC-R1-68-82                     | Playwright flow with the portal, the console and the worker                       | API flow with no browser in `apps/api/test/e2e/hold-flows.e2e.test.ts` (`C`, `M`, the 3 jobs on timers)                                                                     | No Playwright world has the portal and the console together. A new world for 1 test is too costly for this item. The screens are in TC-R1-68-77 and TC-R1-68-81.           |
| E10 | section A text                  | `holdPlanOf` in `@prb/application`                                                | `holdPlanOf` in `@prb/holds`                                                                                                                                                | Planner decision D1.                                                                                                                                                       |
| E11 | TC-R1-68-29                     | `LAST` = the last second of the window                                            | `LAST` of `submit-world.ts` (`2024-04-05T18:29:59.999Z`, the last millisecond)                                                                                              | The existing constant of the R1-16 tests.                                                                                                                                  |

TDD gaps:

1. **Task 14** (end-to-end tests) comes after the code. The step tells the implementer to see
   each test fail 1 time with a part of the code switched off. The unit tests of Tasks 12 and 13
   are the red tests of the screen code.
2. **Tests that pass at the red step** because the old code already gives the result:
   TC-R1-68-18, -20, -21, -22, -25, -28 (Task 6), TC-R1-68-72, -73 (Task 11). The commit body
   names them.
3. **Task 2** has no test case of its own: its tests have the IDs of the test cases that need the
   2 functions.

## Design conflicts and open questions

### Conflicts

| No. | Design section                                                   | Decision of the design                                                                                                  | Problem                                                                                                                                                                   | Proposal                                                                                                                                                                                                                                                                            |
| --- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | §5.1 "A module never reads the tables of another module"         | The table `application` belongs to the application module (`apps/api/src/application/application.store.ts`).            | The hold must change `application.state` in the transaction of the hold row, in the API and in the worker. The worker cannot call the store of the API.                   | `@prb/holds` reads 7 columns of `application` and changes only the column `state` (`submitted` <-> `held`, `held` -> `cancelled`). `hold-boundaries.test.ts` pins it. The owner approves this as a part of the application module, or R1-68 waits for a shared application package. |
| C2  | §7 "The system holds the others for a decision by the PRB admin" | Each hold ends with a decision of the PRB admin.                                                                        | Assumption A4: after an unlink, the worker lifts an open hold with no decision of a PRB admin (status `lifted`).                                                          | Keep A4 (the unlink has the reason of a PRB admin already), and ask the owner (Q4). With the answer B, remove the lift: `holdPlanOf` gives no `lift`, and TC-R1-68-42, -44, -46, -64 change.                                                                                        |
| C3  | §10 role table                                                   | The row "PRB admin" does not name the decision of a held application. §7 names it. The super admin is not named for it. | The catalogue gives `hold.decide` to `prb_admin` and `super_admin`.                                                                                                       | Add the function to the PRB admin row of §10 when the owner answers Q2.                                                                                                                                                                                                             |
| C4  | §14 point 1 "The API logs each action of each user"              | 1 audit event for each action.                                                                                          | The submit of a linked account writes 2 events in 1 transaction (`application.submitted` by the candidate, `application.held` by `system`). `withAudit` writes exactly 1. | The 2 new functions of `@prb/audit` (D6). No change of the design text is necessary; the owner sees the new functions in the PR.                                                                                                                                                    |

### Owner answers (2026-12-17)

- **C1: A.** `@prb/holds` is approved as a part of the application module for the column
  `state` (design §5.1 exception, owner 2026-12-17). It reads the 7 columns of `application` and
  changes only `state`; `hold-boundaries.test.ts` keeps it to these columns.
- **C2: A.** The automatic lift after an unlink stays (status `lifted`, actor `system`): the
  unlink already has the reason of a PRB admin or a super admin (design §7, owner 2026-12-17).

### Open questions for the owner (not blocking; the plan uses the recommendation)

| No. | Question                                                                                                                                                   | Options                                                                                                                                                                                                                     | Recommendation                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | What "first" means.                                                                                                                                        | A: the earliest `submitted_at`, then the lower application ID. B: the lower application number only. C: the application of the account that registered first.                                                               | A.                                                                                                                                                                                                                         |
| Q2  | Who decides a held application, and the decisions.                                                                                                         | A: PRB admin and super admin; `release` or `cancel` with a reason; 1 decision only. B: A, plus a `prb_user` with a grant. C: A, plus a swap ("make this one valid and hold the other").                                     | A.                                                                                                                                                                                                                         |
| Q3  | What the candidate sees.                                                                                                                                   | A: held: "In process", no action; cancelled: "Cancelled", no action. B: held: a text that names the review. C: cancelled also shows "In process".                                                                           | A. Note: the apply page of the drive (`submittedView`) does not read the state, so it still shows the confirmation of a held or cancelled application. R1-17 and R1-22 decide the PDF and the edit of such an application. |
| Q4  | What happens at an unlink.                                                                                                                                 | A: the re-check lifts an open hold when the held application is now the first of its group; a decided hold does not change. B: no lift; the PRB admin decides each hold. C: A, and a cancelled application also comes back. | A (see C2).                                                                                                                                                                                                                |
| Q5  | The hold of a 3rd application when the valid application changes.                                                                                          | A: the hold stays open and names the new first application. B: the hold keeps the old name.                                                                                                                                 | A.                                                                                                                                                                                                                         |
| Q6  | The R1-17 confirmation (SMS, e-mail, PDF) of a held application.                                                                                           | A: the normal confirmation. B: no confirmation until the decision.                                                                                                                                                          | A for this item; R1-17 decides.                                                                                                                                                                                            |
| Q7  | (new) A `release` when the valid application of the hold is still valid: 2 valid applications of 1 person stay in the drive.                               | A: permit it (the PRB admin decides with a reason; the audit log has it). B: a release must also cancel the other application.                                                                                              | A. It is the smallest rule and follows "a decision by the PRB admin".                                                                                                                                                      |
| Q8  | (new) A fee drive (R1-18): a `pending` application is not complete, so the application that is paid first is "first", not the one that is submitted first. | A: the time of the payment result counts for a fee drive. B: `submitted_at` always counts.                                                                                                                                  | B for the order (the rule of this plan reads `submitted_at`); R1-18 confirms when it calls `holdCheckOfAccount`.                                                                                                           |
