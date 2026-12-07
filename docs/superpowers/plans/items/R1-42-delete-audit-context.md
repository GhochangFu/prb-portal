# R1-42 Delete Audit Context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Each `DELETE` and each `TRUNCATE` on a data table of the central database and of each
drive database is refused when the transaction has no audit context. With the context, the
`audit_change` row of the delete records the person (the 7 actor columns), for each database login.
The error names the rule (`audit_delete_context_missing`), never a value.

**Architecture:** The item has 4 parts.

- **SQL (`@prb/db`).** 1 new migration file for each database kind, with the same name and the same
  audit text: `central/0005_audit_delete_guard.sql` and `drive/0005_audit_delete_guard.sql`. The
  file adds the function `audit_require_context()` and replaces `audit_record_change()`,
  `audit_ensure_triggers()` and `audit_trigger_problems()`. The runner adds the trigger
  `audit_delete_guard` to each data table. No applied file (`0001` to `0004`) is edited.
- **Runner (`@prb/db`).** The fixed query text of `auditTriggerProblems` gets the same new line as
  the SQL function. `ensureAuditTriggers` gets the parameter `guardRequired`. `runMigrations`
  requires the guard from the file `0005_audit_delete_guard` on.
- **`releaseClaim` (`@prb/db`).** It sets `prb.actor_role` `system` and a fixed `prb.reason` in its
  transaction before its delete.
- **Tests and documents.** The test helpers that delete or truncate data rows set a context. The
  README gets the procedure for an approved manual delete in `psql`.

**Tech Stack:** PostgreSQL 16 (PL/pgSQL, statement triggers), TypeScript ~6.0 (ES modules,
NodeNext), Kysely 0.29, `pg` 8, Vitest 5 with V8 coverage, Testcontainers 12. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (14.2, 14.3) and §16. Test
cases: `docs/superpowers/plans/items/R1-42-delete-audit-context.test-cases.md` (71 cases:
TC-R1-42-01 to TC-R1-42-72, without TC-R1-42-70). Owner requirement (summary, not the words of the
owner): option B of the owner decision "A, plus B later" (PR #15). The rule covers all audited data
tables in the central database and in each drive database, and each DELETE and each TRUNCATE.

**Roadmap row (the lead agent adds it; `ROADMAP.md` has no row now):**
`R1-42 | Audit context for each DELETE and TRUNCATE of a data table (option B of PR #15) | §14, §16 | R1-03 | building`.
The ID `R1-42` can clash with a row that another session adds. The lead agent must check the ID
before the row is written. If the ID changes, the slug, the file names of this plan and of the
test-case file, and each test name change with it.

**Before you start:** read "Open points for the owner" at the end. The owner gave the requirement
only. The exact context rule is the build of the lead agent. It is not an owner decision.

---

## Test case → task

| Test case                                                                               | Task | Test file                                                                                                                               |
| --------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-42-01, -02, -05 to -12, -22 to -26, -28, -35, -42                                 | 1    | `packages/db/test/delete-guard-refusal.test.ts`                                                                                         |
| TC-R1-42-03, -04                                                                        | 1    | `delete-guard-refusal.test.ts` (`(sql)`); `packages/audit/test/delete-guard.test.ts` (`(withAudit)`)                                    |
| TC-R1-42-34, -44, -45, -51, -52, -53, -54                                               | 1    | `packages/db/test/delete-guard-schema.test.ts`                                                                                          |
| TC-R1-42-55, -56, -57, -58, -59                                                         | 1    | `packages/db/test/delete-guard-runner.test.ts`                                                                                          |
| TC-R1-42-62                                                                             | 1    | `packages/db/test/create-drive.test.ts`                                                                                                 |
| TC-R1-42-13, -46                                                                        | 1    | `packages/audit/test/delete-guard.test.ts`                                                                                              |
| TC-R1-42-14                                                                             | 1    | `packages/summary/test/delete-guard.test.ts`                                                                                            |
| TC-R1-42-68                                                                             | 1    | `packages/repo-tests/src/audit-files.test.ts`                                                                                           |
| TC-R1-42-16, -17, -19, -20, -21, -27, -29 to -32, -36 to -41, -43, -47 to -50, -60, -65 | 2    | `packages/db/test/delete-guard-person.test.ts`                                                                                          |
| TC-R1-42-61                                                                             | 2    | `packages/db/test/create-drive.test.ts`                                                                                                 |
| TC-R1-42-63                                                                             | 2    | `packages/db/test/audit-triggers.test.ts` (`(1)`); `create-drive.test.ts` (`(2)`); `packages/summary/test/delete-guard.test.ts` (`(3)`) |
| TC-R1-42-15, -18, -33, -66                                                              | 2    | `packages/audit/test/delete-guard.test.ts`                                                                                              |
| TC-R1-42-67                                                                             | 2    | `packages/repo-tests/src/audit-files.test.ts`                                                                                           |
| TC-R1-42-64                                                                             | 3    | `packages/audit/test/delete-guard-runbook.test.ts`                                                                                      |

Count: 37 (Task 1) + 30 (Task 2) + 1 (Task 3) = 68. The name of each test starts with its ID. When
a test case is in 2 or 3 files, each file has its own `it` with the same ID and the text in
brackets from the table. No test case goes to "Design conflicts".

`@prb/db` cannot use `withAudit` (plan change P2 of R1-03). Thus each test case that needs
`withAudit`, `guardOff`, the link job or a job of `@prb/summary` is in `packages/audit/test` or
`packages/summary/test`.

## Task order

```
Task 1 (the guard) → Task 2 (the person of a delete) → Task 3 (documents)
```

The 3 tasks are a chain. Task 1 and Task 2 change the same 2 migration files. Do not run them in
parallel. A dev database that got `0005` after Task 1 must be made again after Task 2 (the checksum
changes on the branch; the file is not on `main` before the merge).

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`.
- No dynamic SQL from user input (§16). The bodies of `audit_require_context()` and
  `audit_record_change()` have no `EXECUTE` and no `format(` (TC-R1-42-67). The only dynamic SQL of
  the item is in `audit_ensure_triggers()`, as in `0002`: the table name comes from the catalog and
  goes through `%I`. In TypeScript, each value is a parameter of the Kysely `sql` tag.
- Each endpoint checks the login and the permission on the server (§16). This item has no endpoint.
  The permission gate is the database login. The tests for a caller without the permission are
  TC-R1-42-01 to TC-R1-42-11, TC-R1-42-44, TC-R1-42-45, TC-R1-42-46 and TC-R1-42-65.
- Every data change writes to the audit log (§14). The data changes of this item are the delete of
  `releaseClaim` (TC-R1-42-61) and each delete or truncate with a context (TC-R1-42-13 to
  TC-R1-42-21, TC-R1-42-36 to TC-R1-42-39, TC-R1-42-60). The migration `0005` changes no data row
  (TC-R1-42-58).
- Error responses show no technical detail (§16). The guard error has the message
  `audit_delete_context_missing` only: no `detail`, no `hint`, no value of a setting, no table name,
  no login name (TC-R1-42-12).
- No secret in code or test fixtures (§16). No test file has a literal password: use
  `testPassword()` of `@prb/testing` (plan change P1).
- No code changes or deletes the audit log (TC-R1-03-81). The text of the 2 new SQL files, also in
  a comment, must not have the words `delete from`, `truncate` or `update` directly before a name
  that starts with `audit_` (for example, do not write "update audit_ensure_triggers()" in a
  comment). The repo test reads the text with a pattern.
- Tests: Vitest, real PostgreSQL 16 in Testcontainers. No `.skip`, no `.only`, no `.todo`. Line
  coverage of `@prb/db`, `@prb/audit` and `@prb/summary` stays 80 % or more.
- Each task follows TDD (`docs/process/delivery.md` §2 step 4): the `test(red)` commit comes before
  the code commit.

## Review Focus

No Review Focus line of the build plan names R1-42. Line 3 names R1-03, and this item changes the
code of that line. Thus the line is copied here:

> 3. **Someone changes data with direct SQL, not through the API.** Expected: the audit trigger
>    records the change with the database user, and the hash chain check still passes. A row
>    deleted from the audit table breaks the chain check. Owner: R1-03 (tests `direct update is
audited`, `deleted audit row fails chain check`).

The test steps that keep it true: TC-R1-42-43 `direct update is audited` (Task 2, Step 1),
TC-R1-42-66 `the hash chain check still passes` (Task 2, Step 1) and TC-R1-42-35 (Task 1, Step 1:
the context does not open the audit tables). The R1-03 tests of the line must stay green.

---

## Values of this plan (exact)

| Name                             | Value                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------- |
| Migration name (both folders)    | `0005_audit_delete_guard`                                                         |
| Function                         | `public.audit_require_context()`                                                  |
| Trigger                          | `audit_delete_guard`, `BEFORE DELETE OR TRUNCATE FOR EACH STATEMENT`              |
| `tgtype` / `tgenabled`           | `42` / `O` (the check accepts `O` and `A`)                                        |
| Tables with the trigger          | each base table of schema `public` except `audit_event`, `audit_change`           |
| Error                            | message `audit_delete_context_missing`, SQLSTATE `42501`                          |
| Problem name of both checks      | `audit_delete_guard`                                                              |
| New `values` line of both checks | `('data', 'audit_delete_guard', 'public.audit_require_context()', 42)`            |
| `DELETE_GUARD_MIGRATION`         | `'0005_audit_delete_guard'`                                                       |
| `RELEASE_CLAIM_REASON`           | `'release of a drive claim that failed'`                                          |
| Test context `ctxT`              | `prb.actor_id` `test-actor`, `prb.actor_role` `system`, `prb.reason` `test setup` |

### The context rule (the build of the lead agent)

The function reads `session_user`, not `current_user`.

1. For each login: `btrim(prb.actor_role)` is not empty.
2. For a login other than `prb_app`: `prb.reason` is not empty.
3. For a login other than `prb_app`: `prb.actor_id` is not empty. Only `prb_migrator` (the
   migration runner and `releaseClaim`) can use the role `system` without `prb.actor_id` (P10).
4. Else: `raise exception 'audit_delete_context_missing' using errcode = '42501'`.

Each of the 3 values is trimmed: a role, a reason or an actor ID of only spaces is "empty"
(TC-R1-42-30, open point O1; lead change P7). The function does not check the role against the list of roles: the check constraint
`audit_change_actor_role_check` does that later (TC-R1-42-31).

### The SQL of the 2 files

Both files have the same text between `-- audit:common:begin` and `-- audit:common:end`. After the
block, each file ends with `select audit_ensure_triggers();` (as `0002`).

**(a) `audit_require_context()`** (new):

```sql
create function audit_require_context() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare
  v_role text;
begin
  v_role := pg_catalog.btrim(coalesce(pg_catalog.current_setting('prb.actor_role', true), ''));
  if v_role = '' then
    raise exception 'audit_delete_context_missing' using errcode = '42501';
  end if;
  if session_user <> 'prb_app' then
    if coalesce(pg_catalog.current_setting('prb.reason', true), '') = '' then
      raise exception 'audit_delete_context_missing' using errcode = '42501';
    end if;
    if (v_role <> 'system' or session_user <> 'prb_migrator')
        and coalesce(pg_catalog.current_setting('prb.actor_id', true), '') = '' then
      raise exception 'audit_delete_context_missing' using errcode = '42501';
    end if;
  end if;
  return null;
end $$;
revoke all on function audit_require_context() from public;
```

Not `security definer`. No grant to `prb_app` or `prb_read`. PostgreSQL does not check `EXECUTE`
when a trigger fires, so each login can fire it.

**(b) `audit_record_change()`** (Task 2): `create or replace function` with the same header as
`0002` (`language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
set extra_float_digits = 1`; `create or replace` drops each `set` clause that is not given again)
and the same `declare` block. Only the first `if` block changes:

```sql
  if session_user = 'prb_app' or TG_OP in ('DELETE', 'TRUNCATE') then
    v_actor_role := nullif(pg_catalog.current_setting('prb.actor_role', true), '');
    if v_actor_role is null and session_user = 'prb_app' then
      raise exception 'audit_context_missing' using errcode = '42501';
    end if;
    v_actor_id := nullif(pg_catalog.current_setting('prb.actor_id', true), '');
    v_ip := nullif(pg_catalog.current_setting('prb.ip', true), '')::inet;
    v_device := nullif(pg_catalog.current_setting('prb.device', true), '');
    v_request_id := nullif(pg_catalog.current_setting('prb.request_id', true), '');
    v_reason := nullif(pg_catalog.current_setting('prb.reason', true), '');
    v_order_no := nullif(pg_catalog.current_setting('prb.order_no', true), '');
  end if;
```

The rest of the body is the text of `0002`, with no change. `INSERT` and `UPDATE` of a login other
than `prb_app` keep the 7 actor columns null. A privileged delete with the guard disabled and no
context writes the row with the 7 columns null and no error (TC-R1-42-46). The owner and the rights
of the function stay (`create or replace` keeps them). Change the comment above the function: a
login other than `prb_app` "cannot write an actor that it is not" is true for `INSERT` and `UPDATE`
only (open point O5).

**(c) `audit_ensure_triggers()`**: `create or replace function` with the full header and body of
central `0004_notification_log.sql`, and 1 more block in the loop, after the block of
`audit_truncate`:

```sql
    if not exists (select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = v_table.oid and t.tgname = 'audit_delete_guard') then
      execute pg_catalog.format('create trigger audit_delete_guard before delete or truncate '
        'on public.%I for each statement execute function public.audit_require_context()',
        v_table.relname);
    end if;
```

A trigger `audit_delete_guard` that is there in a wrong form or disabled is not repaired: the check
reports it (as for `audit_truncate`).

**(d) `audit_trigger_problems()`**: `create or replace function` with the full header and body of
central `0004`, and 1 more line in the `values` list, after the line of `audit_truncate`:

```sql
          ('data', 'audit_delete_guard', 'public.audit_require_context()', 42),
```

Each drive database gets the central `0004` text of (c) and (d) too. Thus the 2 functions of a
drive now have the exception for the fixed name `notification_log` (the runner text had it
already). A drive has no table of that name.

---

## File Structure

```
packages/db/migrations/central/0005_audit_delete_guard.sql   new (Task 1, Task 2)
packages/db/migrations/drive/0005_audit_delete_guard.sql     new (Task 1, Task 2)
packages/db/src/audit-triggers.ts                            change (Task 1)
packages/db/src/migration-runner.ts                          change (Task 1)
packages/db/src/registry.ts                                  change (Task 1)
packages/db/test/support/actor.ts                            change (Task 1)
packages/db/test/support/broken-triggers.ts                  change (Task 1)
packages/db/test/support/delete-guard-state.ts               new (Task 1): state G1, M(), expectRefused()
packages/db/test/delete-guard-refusal.test.ts                new (Task 1)
packages/db/test/delete-guard-schema.test.ts                 new (Task 1)
packages/db/test/delete-guard-runner.test.ts                 new (Task 1)
packages/db/test/delete-guard-person.test.ts                 new (Task 2)
packages/audit/test/delete-guard.test.ts                     new (Task 1, Task 2)
packages/audit/test/delete-guard-runbook.test.ts             new (Task 3)
packages/summary/test/delete-guard.test.ts                   new (Task 1, Task 2)
packages/summary/test/support/world.ts                       change (Task 1)
packages/repo-tests/src/audit-files.test.ts                  change (Task 1, Task 2)
README.md                                                    change (Task 3)
```

---

### Task 1: The guard: `audit_require_context()`, the trigger, the 2 checks, the runner, `releaseClaim`

**Files:**

- Create: the 2 files `0005_audit_delete_guard.sql` (parts (a), (c), (d)), the 3 new test files of
  `packages/db/test`, `packages/db/test/support/delete-guard-state.ts`,
  `packages/audit/test/delete-guard.test.ts`, `packages/summary/test/delete-guard.test.ts`
- Modify: `packages/db/src/audit-triggers.ts`, `packages/db/src/migration-runner.ts`,
  `packages/db/src/registry.ts`, `packages/db/test/support/actor.ts`,
  `packages/db/test/support/broken-triggers.ts`, `packages/db/test/audit-trigger-check.test.ts`,
  `packages/db/test/audit-triggers.test.ts`, `packages/db/test/audit-tables.test.ts`,
  `packages/db/test/create-drive.test.ts`, `packages/db/test/summary-central.test.ts`,
  `packages/summary/test/support/world.ts`, `packages/repo-tests/src/audit-files.test.ts`

**Interfaces:**

- Consumes (exact, from `main`):
  - `auditTriggerProblems(db: QueryExecutorProvider): Promise<TriggerProblem[]>` and
    `AUDIT_MIGRATION` of `packages/db/src/audit-triggers.ts`;
  - `runMigrations(db, files, hooks?)` of `packages/db/src/migration-runner.ts`;
  - `releaseClaim(db: Kysely<CentralDatabase>, code: string): Promise<void>` of
    `packages/db/src/registry.ts`;
  - `testFolder(kind, extra, edit?, options?: { only?: readonly string[] })` of
    `packages/db/test/support/folders.ts`; `withAdmin`, `withLogin`, `driveDb` of
    `support/clients.ts`; `attempt` of `support/attempt.ts`; `world.drives(...codes)`;
  - `withAudit(db, context, fn, options?)` of `@prb/audit`; `AuditWorld` of `@prb/test-world`
    (`stateA`, `appDb`, `as`, `urlFor`, `guardOff`, `link`).
- Produces:
  - `export const DELETE_GUARD_MIGRATION = '0005_audit_delete_guard';`
  - `export async function ensureAuditTriggers(trx: Transaction<unknown>, migration: string, required: boolean, guardRequired: boolean): Promise<void>`
  - `export const RELEASE_CLAIM_REASON = 'release of a drive claim that failed';` (`registry.ts`;
    the signature of `releaseClaim` does not change)
  - Test support (`delete-guard-state.ts`): `stateG1(world: World): Promise<G1>` (the rows of `G1`
    of the test-case file, written as the superuser with `ctxT`; it returns the IDs of `ds1`,
    `ds2`, `n1`, `A-0001`, `A-0002`); `manual(client: pg.Client, ctx: { id: string; role: string;
reason: string }, statement: string, values?: unknown[]): Promise<pg.QueryResult>` (the form
    `M` of the test-case file: `begin`, the 3 `set_config` calls with `is_local` true and
    parameters, the statement, `commit`; `rollback` on an error); `expectRefused(error: unknown):
void` (the refusal `E`: `code` `42501`, `message` exactly `audit_delete_context_missing`,
    `detail` and `hint` undefined); `auditCounts(world, database)` (the count of `audit_change` and
    of `audit_event`).

- [ ] **Step 1: Write the failing tests.** State for each test: `G1` (`world.drives('drive_a',
'drive_b')`, then `stateG1`), if the test case gives no other state. Each test that expects `E`
      uses `expectRefused` and compares the rows of the table and `auditCounts` before and after.
  - `packages/db/test/delete-guard-refusal.test.ts`: TC-R1-42-01, -02, -03 `(sql)` (steps 1 and 2),
    -04 `(sql)` (step 1, and step 2 with no context), -05, -06, -07, -08, -09, -10, -11, -12, -22,
    -23, -24, -25, -26, -28, -35, -42. Exact assertions that are easy to miss:
    - TC-R1-42-03 and -04: the refusal `P(t)` has `code` `42501` and the message `permission denied
for table <t>`; assert also that the message is not `audit_delete_context_missing`.
    - TC-R1-42-08: after `set role prb_owner` the result is `E`.
    - TC-R1-42-12: the fields `message`, `detail`, `hint`, `where`, `internalQuery`, `table`,
      `column` and `constraint` of the error contain none of `adm-SECRET-91`, `reason-SECRET-92`,
      `ORD-SECRET-93`, `A-0001`, `application`, `prb_migrator`.
    - TC-R1-42-22 to -26 and -28: `it.each` on the logins `mig` and `su` and on the 2 statements
      (`delete from application where application_no = 'A-0001'`, `truncate summary_outbox`) on
      `prb_drive_drive_a`. TC-R1-42-26 runs with the roles `super_admin` and `prb_admin`.
    - TC-R1-42-35: link first (`select audit_link('audit_change'), audit_link('audit_event')` as
      `prb_app`). Each statement fails with `42501` and the message `audit_log_is_insert_only`.
    - TC-R1-42-42: the message is `audit_context_missing`.
  - `packages/db/test/delete-guard-schema.test.ts` (state `G`): TC-R1-42-34 (the table lists of the
    test case, for `prb_central`, `drive_a` and a new drive `drive_n`; each guard: `tgtype` 42,
    `tgenabled` `O`, function `audit_require_context`, no argument, no `tgqual`, no `tgattr`; the 2
    audit tables have exactly `audit_guard_row`, `audit_guard_stmt`, `audit_stamp`), -44, -45, -51,
    -52, -53, -54. For -52 to -54, call both checks in 1 transaction that rolls back, as in
    `bothChecks` of `audit-trigger-check.test.ts`; each expected result is exactly 1 row
    `{ table_name, problem: 'audit_delete_guard' }`, or no row for TC-R1-42-53 (c).
  - `packages/db/test/delete-guard-runner.test.ts`: TC-R1-42-55, -56, -57, -58, -59, with the file
    names and texts of the test cases. Make a folder without `0005` with the option `only` of
    `testFolder`. Exact values: TC-R1-42-55 `code` `audit_trigger_disabled`, `detail`
    `drive_statistic: audit_delete_guard` and `application: audit_delete_guard`; TC-R1-42-56 second
    call `code` `migration_failed`, `sqlState` `42883`; TC-R1-42-58 and -59 `applied` is
    `['0005_audit_delete_guard']`, then `[]`. In TC-R1-42-57 the delete from `t_new` gives `E`.
  - `packages/db/test/create-drive.test.ts`: TC-R1-42-62 (`releaseClaim` on the `ready` row
    `drive_a`: no error, the row stays, no new `audit_change` row of `drive_database`).
  - `packages/audit/test/delete-guard.test.ts` (state `world.stateA()` and the rows `A-0001`,
    `A-0002`, `ds1`, `ds2`, written with `guardOff` or with `ctxT`): TC-R1-42-03 `(withAudit)` (step
    3: `withAudit` rejects with `P(drive_statistic)`, no `audit_event` row), TC-R1-42-04
    `(withAudit)` (step 2 in `withAudit` with `ctxA`: `P(application)`), TC-R1-42-13 (each of the 7
    actor values of `ctxA`, `db_user` `prb_app`, 1 `audit_event` row with `action`
    `drive_statistic.delete`), TC-R1-42-46 (both steps; step 2 asserts that the guard is enabled
    after the rollback).
  - `packages/summary/test/delete-guard.test.ts`: TC-R1-42-14 (both steps; copy the call of
    `calculateDriveStatistics` from `statistics.test.ts`).
  - `packages/repo-tests/src/audit-files.test.ts`: TC-R1-42-68. Both `0005` files exist. The common
    part of central `0005` equals that of drive `0005` (`commonPart`). The body of
    `audit_trigger_problems` in the `0005` common part equals the text between `` sql<TriggerProblem>` ``
    and `` `.execute(db) `` of `packages/db/src/audit-triggers.ts`, after `.replace(/\s+/g, ' ').trim()`
    on both. Add a helper `replacedBody(text, name)` that finds `create or replace function
<name>(` (the helper `functionBody` finds `create function` only). The test `TC-R1-03-81 no
code changes or deletes the audit log` stays as it is and must pass with the new files.
  - Change the R1-02, R1-03, R1-04 and R1-05 tests in the same commit:
    - `support/actor.ts`: `setTestActor` and `setTestActorIn` also set `prb.reason` to `test
setup` (`ctxT`).
    - `audit-triggers.test.ts`: a constant `GUARD_TRIGGER` (`name` `audit_delete_guard`, `enabled`
      `O`, `type` 42, `row` false, `before` true, `insert` false, `update` false, `delete` true,
      `truncate` true, `fn` `audit_require_context`, `qual` false, `columns` 0, `args` `[]`) is the
      first entry of the list in `expectDataTriggers` (name order "C"). TC-R1-03-27: the file
      `9207_test_truncate` becomes `select set_config('prb.actor_role', 'system', true),
set_config('prb.reason', 'migration 9207 cleanup', true); truncate application`; its
      assertions stay.
    - `audit-trigger-check.test.ts` and `support/broken-triggers.ts`: each state whose text makes
      a data table without a guard, or disables each trigger, gets 1 more problem row
      `audit_delete_guard`, before the row `audit_row` of the same table: `DISABLE_ALL`
      (`application`), `FOREIGN_KEY_TO_AUDIT` (`t_ref`), `9243` and `9247` (`audit_change_x`),
      `9245` (`audit_event_x`). The `detail` values do not change.
    - `audit-tables.test.ts`: `AUDIT_FUNCTIONS` gets `'audit_require_context()'`.
    - `create-drive.test.ts`: the helper `orphan` deletes the `drive_database` row in
      `withTestActor(client, ...)`.
    - `summary-central.test.ts` line 267: the superuser delete from `drive_statistic` runs in
      `withTestActor(client, ...)`.
    - `packages/summary/test/support/world.ts`: `privilegedChange` calls `withAudit(db, { ...CTX_C,
objectId, reason: 'test setup' }, fn)`.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test`,
      `pnpm --filter @prb/summary test` and `pnpm --filter @prb/repo-tests test`. Expected: FAIL.
      The refusal tests fail because the delete works (no error). The schema and runner tests fail
      because `audit_delete_guard` and `audit_require_context()` are missing (`42704`, `42883`, or
      an empty trigger list). TC-R1-42-68 fails because the files are missing. These tests pass
      before the code (no regression; say so in the commit message): TC-R1-42-03, -04, -13, -14,
      -35, -42, -62, and step 1 of TC-R1-42-46. Commit:
      `git commit -m "test(red): TC-R1-42-01 to -14, -22 to -26, -28, -34, -35, -42, -44 to -46, -51 to -59, -62, -68; R1-03 lists"`.
- [ ] **Step 3: Write the 2 migration files** with the parts (a), (c) and (d) of "The SQL of the 2
      files", in an `-- audit:common:begin` / `-- audit:common:end` block, then `select
audit_ensure_triggers();`. Copy the bodies of (c) and (d) from central `0004` character by
      character and add only the block and the line of this plan.
- [ ] **Step 4: Change the runner.**
  - `audit-triggers.ts`: add the same `values` line to the query text, at the same position, with
    the same whitespace as the SQL function. Add `DELETE_GUARD_MIGRATION`. Change
    `ensureAuditTriggers` to the signature of "Produces". When `guardRequired` is false, remove
    from the result of `auditTriggerProblems(trx)` each row with `problem === 'audit_delete_guard'`
    and a `table_name` other than `audit_event` and `audit_change` (an extra trigger of that name
    on an audit table stays a failure). The query text does not depend on `guardRequired`.
  - `migration-runner.ts`: `let guardRequired = applied.has(DELETE_GUARD_MIGRATION);` next to
    `auditRequired`; in the loop, `if (file.name === DELETE_GUARD_MIGRATION) guardRequired = true;`
    before the file runs; call `ensureAuditTriggers(trx, file.name, auditRequired, guardRequired)`.
  - `registry.ts`: in the transaction of `releaseClaim`, before the delete:
    ``await sql`select pg_catalog.set_config('prb.actor_role', 'system', true), pg_catalog.set_config('prb.reason', ${RELEASE_CLAIM_REASON}, true)`.execute(trx);``
- [ ] **Step 5: Run** the 4 commands of Step 2, then `pnpm --filter @prb/notify test`,
      `pnpm --filter @prb/test-world test`, `pnpm --filter api test` and `pnpm --filter worker
test`. Expected: PASS. Find each other place that fails with
      `audit_delete_context_missing`: `rg -n -i "delete from|truncate " packages/*/test
packages/*/src apps/*/test apps/*/src`. A test statement that deletes or truncates a data
      row as `prb_migrator` or as the superuser, outside `guardOff`, gets `ctxT`. Do not change an
      assertion to make such a test pass. A test that fails only because it lists the migrations,
      the schema version, the triggers or the functions gets `0005_audit_delete_guard`,
      `audit_delete_guard` or `audit_require_context()`. A test that fails only because a row of
      `withTestActor` or `privilegedChange` now has the reason `test setup` gets that value. Name
      each such test in the commit message. If a product source file other than `registry.ts`
      fails with the guard error, stop and tell the lead agent.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): refuse DELETE and TRUNCATE of a data table without an audit context"`

---

### Task 2: The person of a delete: `audit_record_change()` reads the context for DELETE and TRUNCATE

**Files:**

- Create: `packages/db/test/delete-guard-person.test.ts`
- Modify: the 2 files `0005_audit_delete_guard.sql` (part (b), inside the common block),
  `packages/db/test/audit-triggers.test.ts`, `packages/db/test/create-drive.test.ts`,
  `packages/audit/test/delete-guard.test.ts`, `packages/summary/test/delete-guard.test.ts`,
  `packages/repo-tests/src/audit-files.test.ts`

**Interfaces:**

- Consumes: the test support of Task 1; `createLogin` of `packages/db/test/support/sql.ts`;
  `testPassword` of `@prb/testing`; `withAudit`, `checkAuditChain` and `auditHash` of `@prb/audit`;
  `world.link()`; `privilegedChange` of `packages/summary/test/support/world.ts`.
- Produces: the SQL of part (b). No TypeScript interface changes.

- [ ] **Step 1: Write the failing tests.** State `G1` if the test case gives no other state. "The
      7 actor columns" are `actor_id`, `actor_role`, `ip`, `device`, `request_id`, `reason`,
      `order_no`. `SU` is the result of `select session_user` as the superuser.
  - `packages/db/test/delete-guard-person.test.ts`: TC-R1-42-16, -17, -19, -20, -21, -27, -29, -30,
    -31, -32, -36, -37, -38, -39, -40, -41, -43, -47, -48, -49, -50, -60, -65. Exact assertions
    that are easy to miss:
    - TC-R1-42-16: no new `audit_event` row. TC-R1-42-17: `row_key`, `old_row` and `new_row` null;
      `summary_outbox` has the same rows.
    - TC-R1-42-21: (b) `reason` has 1000 code points; (c) SQLSTATE `23514`, constraint
      `audit_change_reason_check`, the row `b3` stays; (d) the reason is stored as given and
      `audit_change` keeps each earlier row.
    - TC-R1-42-31: (a) and (b) SQLSTATE `23514` with constraint `audit_change_actor_role_check`;
      (c) SQLSTATE `22P02`; no row changes.
    - TC-R1-42-36: step 3 writes no `audit_change` row; step 4 writes 1 `TRUNCATE` row.
    - TC-R1-42-39: 4 `TRUNCATE` rows, 1 for each of `drive_database`, `candidate_summary`,
      `drive_statistic`, `drive_statistic_run`.
    - TC-R1-42-40 and -41: the `INSERT` and `UPDATE` rows of `prb_migrator` have the 7 actor
      columns null; the `DELETE` row of TC-R1-42-41 has the 7 values.
    - TC-R1-42-43: the name is `TC-R1-42-43 direct update is audited (Review Focus 3)`.
    - TC-R1-42-49 and -50: 2 or 3 `pg.Client` sessions in the order of the test case; TC-R1-42-50
      waits for the lock wait in `pg_stat_activity` before session 1 commits.
    - TC-R1-42-60: the 2 folders with `9254_test_truncate_no_context` and
      `9255_test_truncate_context`; first call `migration_failed` with `sqlState` `42501`; second
      call 1 `TRUNCATE` row with `actor_role` `system`, `actor_id` null, `reason` `migration 9255
cleanup`.
    - TC-R1-42-65: make `sql_writer_2` with `createLogin` and `testPassword('sqlw2')` (plan change
      P1). If step 3 fails with a privilege error of `summary_outbox`, stop and tell the lead agent.
  - `packages/db/test/create-drive.test.ts`: TC-R1-42-61 (2 calls; each `DELETE` row of
    `drive_database` has `db_user` `prb_migrator`, `actor_role` `system`, `actor_id` null, `reason`
    = `RELEASE_CLAIM_REASON`); TC-R1-42-63 `(2)` (after `orphan('si27')`, the `DELETE` row of
    `drive_database` has `actor_role` and `reason` not null).
  - `packages/db/test/audit-triggers.test.ts`: TC-R1-42-63 `(1)`. Change TC-R1-03-21: the `DELETE`
    row now has `actor_id` `test-actor`, `actor_role` `system`, `reason` `test setup`; the
    `summary_outbox` `INSERT` row keeps `actor_id` null and `actor_role` null. Change its comment.
  - `packages/audit/test/delete-guard.test.ts`: TC-R1-42-15 (2 `audit_change` rows in order, 1
    `audit_event` row with `db_user` `prb_migrator`), TC-R1-42-18, TC-R1-42-33 (a Kysely pool of
    `prb_migrator` with `max: 1`; reset the role settings in a `finally` block), TC-R1-42-66 with
    the name `TC-R1-42-66 the hash chain check still passes (Review Focus 3)`: after the steps of
    TC-R1-42-15, -17 and -19, `world.link()`, then `checkAuditChain` of each audit table of
    `prb_central` and `prb_drive_drive_a` has `status` `ok`, and `auditHash(row)` equals `hash` for
    each new row.
  - `packages/summary/test/delete-guard.test.ts`: TC-R1-42-63 `(3)` (`privilegedChange` with a
    delete of `A-0002`: the `DELETE` row has `actor_id` `cand-0001`, `actor_role` `candidate`,
    `db_user` `prb_migrator`, `reason` not null).
  - `packages/repo-tests/src/audit-files.test.ts`: TC-R1-42-67. For each of the 2 files, the body
    of `audit_require_context` (`functionBody`) and of `audit_record_change` (`replacedBody`) is
    found. No body matches `/\bexecute\b/i` or `/\bformat\s*\(/i`. Each body contains
    `pg_catalog.current_setting`.
- [ ] **Step 2: Run** the 4 commands of Task 1 Step 2. Expected: FAIL. Each `DELETE` or `TRUNCATE`
      row of `prb_migrator`, the superuser or `sql_writer_2` has the actor columns null in place of
      the expected values. TC-R1-42-31 fails because the statements work. TC-R1-42-67 fails because
      `0005` has no `audit_record_change`. These tests pass before the code (no regression):
      TC-R1-42-29, -40, -43, -48. Commit:
      `git commit -m "test(red): TC-R1-42-15 to -21, -27, -29 to -33, -36 to -41, -43, -47 to -50, -60, -61, -63, -65 to -67; TC-R1-03-21"`.
- [ ] **Step 3: Add part (b)** to both `0005` files, inside the common block, with the same text.
      Copy the header, the `declare` block and the rest of the body from `0002` character by
      character.
- [ ] **Step 4: Run** the 4 commands again, then `pnpm --filter @prb/notify test`,
      `pnpm --filter @prb/test-world test`, `pnpm --filter api test` and `pnpm --filter worker
test`. Expected: PASS, with no skipped test (TC-R1-42-63). An existing test that fails only
      because a privileged `DELETE` or `TRUNCATE` row now has actor values gets the new values;
      name it in the commit message.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): a DELETE or TRUNCATE row of audit_change records the person for each login"`

---

### Task 3: Documents and the item gate

**Files:**

- Create: `packages/audit/test/delete-guard-runbook.test.ts`
- Modify: `README.md` (section "Audit log")

**Interfaces:**

- Consumes: `AuditWorld` (`stateA`, `admin`), `repoRoot` is not available in `@prb/audit`: read
  `README.md` with a path from `import.meta.url`.
- Produces: the README subsection `### An approved manual delete`, with 1 fenced `sql` block.

- [ ] **Step 1: Write the failing test** `TC-R1-42-64 the statements of the README section delete
with the person recorded`. It reads the text from the heading `### An approved manual delete` to
      the next heading, takes the first fenced `sql` block, and runs it as it is (1 `query` call
      with the full text) as the superuser on `prb_drive_drive_a`, where the row `A-0001` is.
      Assert: `A-0001` is gone; the `audit_change` `DELETE` row has `actor_id` `adm-0007`,
      `actor_role` `super_admin`, `reason` `Duplicate row, order PRB/2026/17` and `db_user` `SU`.
      Assert that the section text contains `audit_delete_context_missing`, and that each
      `set_config(` call of the block ends with `, true)`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL: the heading is not in
      `README.md`. Commit: `git commit -m "test(red): TC-R1-42-64"`.
- [ ] **Step 3: Write the README subsection** in "Audit log", after "The tables". Content:
  - The rule: each `DELETE` and each `TRUNCATE` on a data table needs the audit context in the same
    transaction. Without it, the statement fails with `audit_delete_context_missing` (SQLSTATE
    `42501`). The rule is for each login, also for `prb_migrator` and a superuser.
  - The block (an approved delete only; the values are an example):

    ```sql
    begin;
    select set_config('prb.actor_id', 'adm-0007', true),
           set_config('prb.actor_role', 'super_admin', true),
           set_config('prb.reason', 'Duplicate row, order PRB/2026/17', true);
    delete from application where application_no = 'A-0001';
    commit;
    ```

  - `prb.actor_id` is the ID of the person who does the delete. `prb.actor_role` is one of the 7
    roles of the audit log. `prb.reason` has 1 to 1000 characters. Each setting needs `true` as the
    third argument: the value then ends with the transaction.
  - The limits: a session with `session_replication_role = replica`, a disabled or dropped trigger
    and a changed function body let a delete pass (only a superuser or the table owner can do
    this; the migration runner reports a disabled or changed trigger). `db_user` is the proof of
    the real login; the actor values are what the operator wrote. A delete from `notification_log`
    with the context writes no `audit_change` row. A migration file that deletes or truncates rows
    must set `prb.actor_role` and `prb.reason` in the file.
  - Change the sentence "Do not set the `prb.*` settings by hand." to: "Do not set the `prb.*`
    settings by hand, except for an approved manual delete (see below)."
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test`, `pnpm lint`, `pnpm typecheck`,
      `pnpm format:check`. Expected: PASS. Commit:
      `git commit -m "docs: the audit context of a manual delete"`.
- [ ] **Step 5: Tell the lead agent** these changes of other documents (this plan does not make
      them): the row `R1-42` of `ROADMAP.md`; in the R1-03 test-case file, the row TC-R1-03-21 (the
      trigger list gets `audit_delete_guard`, the `DELETE` row has the actor), the row TC-R1-03-27
      (the file sets a context) and the row TC-R1-03-45 (true for `INSERT` and `UPDATE` only).
- [ ] **Step 6: Item gate and pull request** as `docs/process/delivery.md` §2 steps 5 to 7.

---

## Design conflicts

None with the design document. §14.2 says that the triggers write each change, "also when a person
changes data with SQL". The item keeps this, and adds a refusal for a delete without a context.

2 points do not fully meet the owner requirement (a privileged delete records the person). They
are not conflicts with the design. They are open points O3 and O6 below, and the owner must see
them.

## Plan changes (the lead agent must check them)

- **P1. No literal password.** TC-R1-42-65 gives the password `sqlw-Test-Pw7` for `sql_writer_2`.
  The Global Constraints do not permit a literal password in a test file. The plan uses
  `testPassword('sqlw2')`.
- **P2. `0005` is written in 2 steps.** Task 1 makes the file. Task 2 adds `audit_record_change()`
  to it. The file is not on `main` between the 2 tasks, so no applied file is edited.
- **P3. The filter of `guardRequired` keeps the audit tables.** Before `0005`, the runner drops the
  problem rows `audit_delete_guard` of data tables only. A trigger with the name
  `audit_delete_guard` on `audit_event` or `audit_change` stays a failure (the check reports each
  extra trigger of an audit table by its name).
- **P4. The drive functions get the central text.** `audit_ensure_triggers()` and
  `audit_trigger_problems()` of a drive database now have the `notification_log` exception of
  central `0004`. A drive has no such table, and the runner text had the exception already.
- **P5. More changed R1-03 states.** The lead build names the "disable all" state. The states
  `FOREIGN_KEY_TO_AUDIT`, `9243`, `9245` and `9247` also get 1 more problem row, because they make
  a data table with no guard and the check test does not call `audit_ensure_triggers()`.
- **P6. `withTestActor` sets a reason for each login.** A row that `prb_app` writes in
  `withTestActor` now has the reason `test setup`. An existing assertion of a null reason on such a
  row changes.

- **P7. A value of only spaces is empty (lead agent).** The planner trimmed only the role. The lead
  agent trims all 3 values (`btrim`), because a space is not a person and not a reason.
  TC-R1-42-30 now expects `E` for each of the 3 values.
- **P8. Test files (lead agent).** The db tests share 1 support file
  (`packages/db/test/support/delete-guard.ts`). The files are: Task 1
  `delete-guard-refusal.test.ts` (TC-01 to -12, -22 to -26, -28, -30, -34, -35, -42, -44 to -46)
  and `delete-guard-runner.test.ts` (TC-51 to -59, -62); Task 2 `delete-guard-person.test.ts`
  (TC-16, -17, -19 to -21, -27, -29, -31 to -33, -36 to -41, -43, -47 to -50, -65) and
  `delete-guard-claim.test.ts` (TC-60, -61, -63 (1) and (2)); Task 3 `delete-guard-runbook.test.ts`
  (TC-64, in `@prb/db`). TC-46 runs in `@prb/db` with `session_replication_role = replica` (the
  same as `guardOff`). TC-14 step 1 is in `packages/audit/test/delete-guard.test.ts`, step 2 in
  `packages/summary/test/delete-guard.test.ts` (an extra stale group, as `drive_statistic` of a
  real run). TC-29 and TC-30 do not need the code of Task 2; TC-30 moves to Task 1.

- **P9. Repairs of the item gate (lead agent).** (a) The runner sets the 7 `prb.*` settings to
  `''` before each file, because the run is 1 transaction and a context of one file stayed set for
  the next file (TC-R1-42-69). (b) `RELEASE_CLAIM_REASON` is exported from `registry.ts` with the
  planned text, and TC-R1-42-61 checks it. (c) `guardRequired` of `ensureAuditTriggers` is a
  required parameter. (d) The README limits name a dropped trigger and a changed function body.
  The README heading stays `### Approved manual delete` (TC-R1-42-64 reads it). (e) The refusal
  tests check that no `audit_change` row and no `audit_event` row is written (result `E`).

- **P10. Owner answers to PR #26 (2026-12-07).** (a) The role `system` without `prb.actor_id` is
  only for `session_user = 'prb_migrator'`. The superuser and a person with SQL must set
  `prb.actor_role`, `prb.reason` and `prb.actor_id` (TC-R1-42-27, -65, -71). `0005` is not applied
  anywhere yet, so the 2 files change in place, with the same text. (b) O2: the repo test
  TC-R1-42-72 (`packages/repo-tests/src/audit-context.test.ts`) fails if a source file sets a
  `prb.*` setting with `is_local` other than `true`. The README rule for `alter role ... set` and
  `alter database ... set` stays. (c) The owner requirement is written as a summary of the owner
  decision "A, plus B later" (PR #15), not as a quote. (d) The owner accepts O1 and O3 to O8 as
  documented limits, TC-R1-42-33 as it is, the ID R1-42, and the commit order as it is.
- **P11. CI change from `main` (owner, 2026-12-07).** PR #27 put the same CI change on `main` (the
  `main.js` tests run alone; TC-R1-01-51). This branch merged `main` and keeps the version of `main`
  for these files. TC-R1-42-70 is removed.

## Open points for the owner

The owner gave the requirement only. Each point below was a question, not a decision. The owner
answers are in P10.

- **O1. The exact context rule.** The build requires `prb.actor_role` for each login, and also
  `prb.reason` and (unless the role is `system`) `prb.actor_id` for each other login. Must
  `prb_app` also give a reason for a delete? Must `prb.order_no` be required for a privileged
  delete? Is a value of only spaces "empty" (TC-R1-42-30)? Must the guard accept only the roles of
  the list (now a wrong role fails later on the check constraint, TC-R1-42-31)?
- **O2. Settings that are not local to the transaction.** A value set with `is_local` false
  (TC-R1-42-32) and a default of `alter role ... set` or `alter database ... set` (TC-R1-42-33)
  also count. With transaction pooling, a session value of one client can stay on a connection that
  another client uses later. Is this accepted, or must the build refuse a value that is not local?
- **O3. What the guard does not stop.** A superuser (`session_replication_role = replica`, `alter
table ... disable trigger`, `set session authorization prb_app`) and the table owner
  (`prb_migrator` through `prb_owner`: `disable trigger`, `drop trigger`, a new body of
  `audit_require_context()`) can delete without the context (TC-R1-42-46). The trigger check finds
  a disabled or changed trigger, but not a changed function body. Only `pgaudit` (R1-33) records
  such a change. Thus "always" is "detected, not prevented" for these logins.
- **O4. Privileged INSERT and UPDATE.** They still record only `db_user` (TC-R1-42-41). Must they
  also record the person, and be refused without the context?
- **O5. The person of a privileged delete is a claim.** A privileged login now writes any
  `actor_id` and `actor_role` for a delete, also `candidate` or `system` (TC-R1-42-63). `db_user`
  stays the proof of the real login. Must the guard refuse some roles for a login other than
  `prb_app`?
- **O6. `notification_log`.** It has no `audit_row` (owner decision O5 of R1-05). A delete with the
  context works and writes no `audit_change` row, so the person is not recorded (TC-R1-42-36). Only
  a TRUNCATE is recorded. Must a delete on `notification_log` be refused for each login, or be
  recorded?
- **O7. A delete in a migration file.** The runner sets no context. A later migration file that
  deletes or truncates rows must set `prb.actor_role` and `prb.reason` in the file, or it fails
  with `migration_failed` and SQLSTATE `42501` (TC-R1-42-60). Is this correct, or must the runner
  set a context for each file?
- **O8. `releaseClaim` records no person.** Its delete is recorded with `actor_role` `system`,
  `db_user` `prb_migrator`, a fixed reason and no `actor_id` (TC-R1-42-61). The person who started
  the drive creation is not in the row. Is this accepted?
- **Roadmap ID.** `R1-42` has no row in `ROADMAP.md` yet. Another session can add a row with the
  same ID. The lead agent must check this before the row is written.
