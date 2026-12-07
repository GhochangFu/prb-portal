# R1-04 Outbox and Candidate Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Build the 2 summaries of the central database (design §6.4). Each change of a summary
value of an application writes an outbox row in the drive database, in the same transaction. The
worker copies the outbox rows to the table `candidate_summary`, with a version number. A job
calculates the table `drive_statistic` again every minute. A rebuild job makes all summaries again
from the drive databases.

**Architecture:** The item has 4 parts.

- **SQL (in `@prb/db`).** 2 new migration files `0003_outbox_summary.sql` (central and drive). The
  drive file adds 6 columns to `application`, the table `summary_outbox` and 2 triggers on
  `application`. The central file adds `candidate_summary`, `drive_statistic` and
  `drive_statistic_run`. Each new table gets explicit grants for `prb_app` (migration 0002 took
  away the default rights) and the R1-03 audit triggers (the runner calls `audit_ensure_triggers`).
- **`@prb/summary` (new package `packages/summary`).** The 3 job functions `runSummaryCopy`,
  `runDriveStatistics` and `runSummaryRebuild`, the payload parser and the settings. Its source
  imports `@prb/audit` (`withAudit`, `openAuditDatabases`, `isUnavailable`, `errorFields`,
  `AuditLogger`) and `@prb/config`. Its source does not import `@prb/db` (lead agent ruling 5).
- **`@prb/audit` (small change).** `withAudit` gets the option `newValue` (the `new_value` of the
  `audit_event` row from the result of `fn`). `openAuditDatabases` and `isUnavailable` become
  public exports.
- **Worker (`apps/worker`).** 3 new BullMQ queues, each with its own worker and concurrency 1:
  `summary-copy` (scheduler, each `SUMMARY_COPY_INTERVAL_SECONDS`), `drive-statistics` (scheduler,
  each 60 s) and `summary-rebuild` (no scheduler, on demand).

The test support package `@prb/test-world` gets the state `P` and the fixtures `F1` and `F2`.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, PostgreSQL 16 (PL/pgSQL),
Kysely 0.29, `pg` 8, Zod 4, BullMQ 6, pino 10, Vitest 5 with V8 coverage, Testcontainers 12. No new
external dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §6.4 (with §6.1, §6.3, §14,
§16). Test cases: `docs/superpowers/plans/items/R1-04-outbox-summary.test-cases.md` (71 cases,
TC-R1-04-01 to TC-R1-04-71).

**Before you start:** read the section "Design conflicts and plan changes" at the end. The owner
has not answered the questions Q1 to Q13 of the test-case file. The plan uses the proposals of the
test designer and the rulings of the lead agent. None of them is an owner decision.

---

## Test case → task

| Test case                           | Task        | Test file                                                                                              |
| ----------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| TC-R1-04-01, -06                    | 3           | `packages/db/test/summary-central.test.ts`                                                             |
| TC-R1-04-02                         | 4 and 5     | `packages/db/test/summary-drive.test.ts`; `packages/db/test/summary-trigger.test.ts`                   |
| TC-R1-04-03, -08                    | 3 and 4     | `summary-central.test.ts` (central part); `summary-drive.test.ts` (drive part)                         |
| TC-R1-04-04                         | 5 and 9     | `packages/db/test/summary-migrate.test.ts`; `packages/summary/test/rebuild.test.ts`                    |
| TC-R1-04-05                         | 4 and 7     | `summary-drive.test.ts`; `packages/summary/test/copy.test.ts`                                          |
| TC-R1-04-07                         | 8           | `packages/summary/test/statistics.test.ts`                                                             |
| TC-R1-04-09 to -15, -18, -48        | 5           | `packages/db/test/summary-trigger.test.ts`                                                             |
| TC-R1-04-16, -17                    | 5 and 7     | `summary-trigger.test.ts` (SQL part); `copy.test.ts` (job part)                                        |
| TC-R1-04-19 to -26, -28 to -32, -34 | 7           | `packages/summary/test/copy.test.ts`                                                                   |
| TC-R1-04-27, -33                    | 7 and 10    | `copy.test.ts`; `apps/worker/test/summary-jobs.test.ts`                                                |
| TC-R1-04-35                         | 7 and 9     | `copy.test.ts`; `rebuild.test.ts`                                                                      |
| TC-R1-04-36, -37                    | 7           | `copy.test.ts`                                                                                         |
| TC-R1-04-38, -62, -66, -67, -68     | 10          | `apps/worker/test/summary-jobs.test.ts`                                                                |
| TC-R1-04-39 to -47, -50             | 8           | `packages/summary/test/statistics.test.ts`                                                             |
| TC-R1-04-49                         | 8 and 10    | `statistics.test.ts`; `summary-jobs.test.ts`                                                           |
| TC-R1-04-51 to -61, -63             | 9           | `packages/summary/test/rebuild.test.ts`                                                                |
| TC-R1-04-64                         | 7           | `packages/repo-tests/src/summary-boundaries.test.ts`                                                   |
| TC-R1-04-65                         | 6, 10, 11   | `packages/summary/test/config.unit.test.ts`; `apps/worker/test/config.test.ts`; `env-example.test.ts`  |
| TC-R1-04-69                         | 7, 8, 9, 10 | `copy.test.ts`; `statistics.test.ts`; `rebuild.test.ts`; `summary-jobs.test.ts`                        |
| TC-R1-04-70                         | 5 and 6     | `packages/repo-tests/src/summary-migrations.test.ts`; `packages/repo-tests/src/summary-source.test.ts` |
| TC-R1-04-71                         | 6           | `packages/summary/test/payload.unit.test.ts`                                                           |
| TC-R1-04-20, -30 (support tests)    | 1           | `packages/audit/test/with-audit-result.test.ts`; `packages/audit/test/exports.unit.test.ts`            |
| TC-R1-04-04, -09 (support tests)    | 2 and 5     | `packages/test-world/src/summary.test.ts`                                                              |

Count: 71 cases, TC-R1-04-01 to TC-R1-04-71. Each test case has 1 or more tests (`it` or
`it.each`). The name of each test starts with its ID. When a test case is in 2 tasks, each task has
its own `it` with the same ID and a different text. No test case goes to "Design conflicts".

## Task order and parallel work

```
Task 1 (@prb/audit) ───────────────────────┐
Task 2 (test world) → Task 3 → Task 4 → Task 5 ─┤
Task 6 (@prb/summary, unit tests only) ────┴→ Task 7 → Task 8 → Task 9 → Task 10 → Task 11 → Task 12
```

- Task 1, Task 6 and the chain Task 2 to Task 5 are independent. They can run in parallel.
- Task 1 changes only `packages/audit/src/with-audit.ts`, `packages/audit/src/index.ts` and 2 new
  test files. It does not change `packages/audit/test/with-audit.test.ts` (Tasks 3 to 5 change it).
- Tasks 3, 4 and 5 are a chain. They share `packages/audit/test/with-audit.test.ts`,
  `packages/db/test/audit-triggers.test.ts`, `packages/test-world/src/support.test.ts` and (Tasks 4
  and 5) the file `packages/db/migrations/drive/0003_outbox_summary.sql`.
- Tasks 7, 8 and 9 are a chain. They share `packages/summary/src/index.ts`,
  `packages/summary/src/drives.ts` and `packages/summary/src/tables.ts`.
- Only Task 6 and Task 10 change `pnpm-lock.yaml` (workspace links only). Do not run them at the
  same time as another `pnpm install`.
- Task 6 makes `packages/repo-tests/src/summary-source.test.ts`. Task 5 makes
  `summary-migrations.test.ts`. Task 7 makes `summary-boundaries.test.ts`. They are 3 different
  files, so Task 5 and Task 6 do not share a file.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`, no `nosemgrep`.
- No dynamic SQL from user input (§16). The root ESLint rule refuses `raw(...)`, `query(...)` and
  `unsafe(...)` whose first argument is not one string literal. Rules for this item:
  - A value goes into SQL only as a parameter: a drive code, a batch of rows (1 `jsonb`
    parameter), an `id` list (1 `bigint[]` parameter), a limit.
  - No source file of `@prb/summary` uses `sql.raw`, `sql.lit`, `sql.id`, `sql.ref` or `sql.table`.
    No source file builds SQL text with `+` or with a value in a template literal outside the
    `sql` tag.
  - The 2 trigger functions have no `execute` and no `format(`.
- Each endpoint checks the login and the permission on the server (§16). R1-04 adds no endpoint.
  The permission tests of this item are the database logins: TC-R1-04-05 to -08, -15, -16, -67.
- No secret in code, configuration files, tables, logs or test fixtures (§16). A log line, a job
  result and a job error never hold a password or a database URL. No test file has a literal
  password: use `APP_PASSWORD` and `MIGRATOR_PASSWORD` of `@prb/test-world` (made at run time) or
  `testPassword()` of `@prb/testing`. Where a test case says `app-Test-Pw2`, the test uses
  `APP_PASSWORD`.
- No new column holds a secret or a hash: the R1-03 audit triggers copy each column into
  write-once storage (lead agent ruling 4).
- Every data change writes to the audit log (§14). The data changes of this item and their tests:
  the outbox insert (TC-R1-04-09, -16), the outbox mark and the summary write of the copy
  (TC-R1-04-20, -29), the statistics (TC-R1-04-39 to -41), the rebuild (TC-R1-04-53, -59). The new
  tables have the R1-03 triggers (TC-R1-04-03).
- Error responses show no technical detail (§16). A job error that BullMQ keeps is a clean error
  with only the name and the code.
- Tests: Vitest. The integration tests use real PostgreSQL 16 and Redis 7 (Testcontainers). No
  `.skip`, no `.only`, no `.todo`. A test that reads `pg_stat_activity` leaves out the sessions of
  `world.containerDatabase` (the health check of the container). Line coverage of `@prb/db`,
  `@prb/audit`, `@prb/summary`, `@prb/test-world` and `worker` is 80 % or more.
- **TDD:** each code change comes after its failing test. For each task: the `test(red)` commit,
  then the code commit. A migration file is code. A test support file is not code, and goes into
  the `test(red)` commit.
- **Never edit `0001_*.sql` or `0002_*.sql`** of `packages/db/migrations`. Their checksums are
  recorded (`migration_changed`).
- A migration file has no top-level statement that starts with `begin`, `start`, `commit`, `end`,
  `rollback`, `abort`, `savepoint` or `release`, and no word `concurrently` (the runner refuses
  it: `controlsTransaction`).
- Dependencies: `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`. This item adds only
  workspace links and packages that the lockfile already has (`kysely`, `pg`, `zod`).
- Test data is synthetic. No connection to a legacy database.
- Library facts: before you write code that uses BullMQ job schedulers (`upsertJobScheduler`,
  `getJobSchedulers`), `INSERT ... ON CONFLICT` with a deferrable constraint, or the Kysely
  transaction builder (`setIsolationLevel`, access mode), read the documentation of the version in
  `pnpm-lock.yaml` (Context7). The planner has only the tools Read, Grep, Glob and Write.

## Review Focus

The build plan names no Review Focus line for R1-04 (lines 1 to 5 name R1-18, R1-02, R1-03, R1-08,
R1-17 and R1-05). Thus no line is copied. Points for the reviewers of this item:

- Rule 1 of §6.4: no file outside `packages/summary/src` reads `candidate_summary` or
  `drive_statistic` (TC-R1-04-64). No job changes `application` (TC-R1-04-63).
- Rule 3: no write lowers a version (TC-R1-04-25, -26, -27, -54, -55, -56).
- Rule 4: no trigger keeps a counter; an insert of an application does not wait for another
  insert, for the copy or for the statistics run (TC-R1-04-47, -48).
- `prb_app` has only: `SELECT` and `UPDATE (processed_at)` on `summary_outbox`; `SELECT, INSERT,
UPDATE` on `candidate_summary` and `drive_statistic_run`; `SELECT, INSERT, UPDATE, DELETE` on
  `drive_statistic`. `prb_read` has no right on the 4 tables.
- The 10 or more R1-03 tests that Task 5 changes: each change is a filter or a number that follows
  from 1 more `audit_change` row for each outbox row. No R1-03 assertion is removed.
- Legacy problems 1, 2, 7, 8 and 10 of `docs/discovery/00-summary.md` §5 (table in the test-case
  file).

## Values of this plan (exact)

| Name                         | Value                                                                                                                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration files              | `packages/db/migrations/central/0003_outbox_summary.sql`, `packages/db/migrations/drive/0003_outbox_summary.sql`                                                                                                                                                              |
| New columns of `application` | `candidate_id text`, `state text`, `stage text`, `district text` (null allowed); `summary_version bigint not null default 0`; `changed_at timestamptz not null default now()`                                                                                                 |
| New constraints of it        | `application_candidate_id_key unique (candidate_id)`; `application_candidate_id_check check (candidate_id <> '')` (plan change P5)                                                                                                                                            |
| Summary columns              | `application_no`, `candidate_id`, `state`, `payment_state`, `stage`                                                                                                                                                                                                           |
| Statistic columns            | `stage`, `state`, `caste` (as `category`), `gender`, `district`, `post`                                                                                                                                                                                                       |
| Drive table                  | `summary_outbox` (`id`, `application_id`, `version`, `payload`, `created_at`, `processed_at`); index `summary_outbox_unprocessed_idx on (id) where processed_at is null`; no foreign key                                                                                      |
| Payload keys (exactly 8)     | `application_id`, `application_no`, `candidate_id`, `application_state`, `payment_state`, `current_stage`, `changed_at`, `version`                                                                                                                                            |
| Triggers on `application`    | `summary_version` (`BEFORE INSERT OR UPDATE FOR EACH ROW`, `summary_version_set()`); `summary_outbox` (`AFTER INSERT OR UPDATE FOR EACH ROW`, `summary_outbox_write()`, `security definer`, `search_path = public, pg_temp`)                                                  |
| Central tables               | `candidate_summary` (primary key `(drive_code, application_id)`; unique `(candidate_id, drive_code)`), `drive_statistic` (unique index `drive_statistic_group_key`, `nulls not distinct`), `drive_statistic_run` (primary key `drive_code`)                                   |
| Package                      | `@prb/summary` (`packages/summary`)                                                                                                                                                                                                                                           |
| Job functions                | `runSummaryCopy(deps)`, `runDriveStatistics(deps)`, `runSummaryRebuild(deps, { driveCode? })`                                                                                                                                                                                 |
| Queues and jobs              | Queue `summary-copy`, job and scheduler `summary-copy` (each `SUMMARY_COPY_INTERVAL_SECONDS`); queue `drive-statistics`, job and scheduler `drive-statistics` (`every` `60000`); queue `summary-rebuild`, job `summary-rebuild` (no scheduler). Each queue: concurrency 1     |
| Worker settings              | `SUMMARY_COPY_INTERVAL_SECONDS` (integer 1 to 60, default `5`); `SUMMARY_BATCH_SIZE` (integer 1 to 10000, default `1000`)                                                                                                                                                     |
| Audit context of a job       | `actorRole: 'system'`, `ip: null`, `actorId` = the job name, `objectType: 'drive'`, `objectId` = the drive code                                                                                                                                                               |
| Audit actions                | `summary.copy` (central), `summary.outbox_processed` (drive), `drive_statistics.calculate` (central), `summary.rebuild` (central)                                                                                                                                             |
| `new_value` of the events    | copy: `{ processed, written, ignored }`; outbox mark: `{ processed }`; statistics: `{ applications, groups, inserted, updated, deleted }`; rebuild: `{ read, written, unchanged, newer, skipped }`                                                                            |
| Entry statuses               | copy: `copied`, `skipped`, `unavailable`, `failed`; statistics: `calculated`, `skipped`, `unavailable`, `failed`; rebuild: `rebuilt`, `skipped`, `unavailable`, `failed`                                                                                                      |
| `SummaryJobError` code       | `drives_failed`                                                                                                                                                                                                                                                               |
| `SummaryError` codes         | `invalid_drive_code`, `drive_not_found`, `drive_not_ready`, `invalid_summary_payload`, `invalid_job_data`, `invalid_batch_size` (plan change P10)                                                                                                                             |
| Drive code pattern           | `^[a-z][a-z0-9_]{0,52}$` (the check `drive_database_code_check`)                                                                                                                                                                                                              |
| Log events                   | `summary_copy_run`, `drive_statistics_run`, `summary_rebuild_run` (level `info`); `summary_drive_unavailable`, `summary_drive_failed` (level `error`; fields `job`, `drive`, and for `failed` the fields of `errorFields`); `summary_job_failed` (worker, level `error`, P10) |
| Advisory lock                | Statistics of 1 drive: `pg_advisory_xact_lock(7264, pg_catalog.hashtext(<drive code>))` in the central transaction (7262 is the migration lock, 7263 the audit locks)                                                                                                         |
| Pools of a job run           | `openAuditDatabases(centralDatabaseUrl)`: the central pool and 1 pool for each drive, each of 2 connections, all closed at the end of the run                                                                                                                                 |

### The SQL of the migration files

Central file, in this order:

```sql
create table candidate_summary (
  drive_code        text        not null,
  application_id    bigint      not null,
  candidate_id      text        not null,
  application_no    text        not null,
  application_state text,
  payment_state     text,
  current_stage     text,
  changed_at        timestamptz not null,
  version           bigint      not null,
  copied_at         timestamptz not null default now(),
  constraint candidate_summary_pkey primary key (drive_code, application_id),
  constraint candidate_summary_candidate_drive_key unique (candidate_id, drive_code)
    deferrable initially deferred,
  constraint candidate_summary_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint candidate_summary_version_check check (version >= 1)
);
create table drive_statistic (
  id                bigint  generated always as identity,
  drive_code        text    not null,
  stage             text,
  state             text,
  category          text,
  gender            text,
  district          text,
  post              text,
  application_count integer not null,
  constraint drive_statistic_pkey primary key (id),
  constraint drive_statistic_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint drive_statistic_application_count_check check (application_count > 0)
);
create unique index drive_statistic_group_key on drive_statistic
  (drive_code, stage, state, category, gender, district, post) nulls not distinct;
create table drive_statistic_run (
  drive_code        text        not null,
  calculated_at     timestamptz not null,
  application_count integer     not null,
  group_count       integer     not null,
  constraint drive_statistic_run_pkey primary key (drive_code),
  constraint drive_statistic_run_drive_code_fkey foreign key (drive_code)
    references drive_database (drive_code),
  constraint drive_statistic_run_application_count_check check (application_count >= 0),
  constraint drive_statistic_run_group_count_check check (group_count >= 0)
);
revoke all on candidate_summary, drive_statistic, drive_statistic_run
  from public, prb_app, prb_read;
grant select, insert, update on candidate_summary to prb_app;
grant select, insert, update, delete on drive_statistic to prb_app;
grant select, insert, update on drive_statistic_run to prb_app;
```

`prb_app` gets no right on the sequence of `drive_statistic.id` (plan change P3).

Drive file, part 1 (Task 4):

```sql
alter table application
  add column candidate_id    text,
  add column state           text,
  add column stage           text,
  add column district        text,
  add column summary_version bigint      not null default 0,
  add column changed_at      timestamptz not null default now(),
  add constraint application_candidate_id_key unique (candidate_id),
  add constraint application_candidate_id_check check (candidate_id <> '');
create table summary_outbox (
  id             bigint      generated always as identity,
  application_id bigint      not null,
  version        bigint      not null,
  payload        jsonb       not null,
  created_at     timestamptz not null default now(),
  processed_at   timestamptz,
  constraint summary_outbox_pkey primary key (id),
  constraint summary_outbox_version_check check (version >= 1),
  constraint summary_outbox_payload_check check (
    case when jsonb_typeof(payload) = 'object' then
      payload ?& array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version']
      and payload - array['application_id', 'application_no', 'candidate_id', 'application_state',
        'payment_state', 'current_stage', 'changed_at', 'version'] = '{}'::jsonb
      and payload -> 'version' = to_jsonb(version)
      and payload -> 'application_id' = to_jsonb(application_id)
    else false end)
);
create index summary_outbox_unprocessed_idx on summary_outbox (id) where processed_at is null;
revoke all on summary_outbox from public, prb_app, prb_read;
grant select on summary_outbox to prb_app;
grant update (processed_at) on summary_outbox to prb_app;
```

Drive file, part 2 (Task 5), after part 1:

```sql
-- The version and the time of the last change of the summary values. The values of the caller
-- for summary_version and changed_at have no effect.
create function summary_version_set() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if TG_OP = 'INSERT' then
    new.summary_version := 1;
    new.changed_at := pg_catalog.now();
  elsif (new.application_no, new.candidate_id, new.state, new.payment_state, new.stage)
      is distinct from (old.application_no, old.candidate_id, old.state, old.payment_state,
        old.stage) then
    new.summary_version := old.summary_version + 1;
    new.changed_at := pg_catalog.now();
  else
    new.summary_version := old.summary_version;
    new.changed_at := old.changed_at;
  end if;
  return new;
end $$;

-- 1 outbox row for each insert and for each update that changed the version. Security definer:
-- no login has INSERT on summary_outbox.
create function summary_outbox_write() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  if TG_OP = 'UPDATE' and new.summary_version = old.summary_version then
    return null;
  end if;
  insert into summary_outbox (application_id, version, payload)
    values (new.id, new.summary_version, pg_catalog.jsonb_build_object(
      'application_id', new.id, 'application_no', new.application_no,
      'candidate_id', new.candidate_id, 'application_state', new.state,
      'payment_state', new.payment_state, 'current_stage', new.stage,
      'changed_at', new.changed_at, 'version', new.summary_version));
  return null;
end $$;

create trigger summary_version before insert or update on application
  for each row execute function summary_version_set();
create trigger summary_outbox after insert or update on application
  for each row execute function summary_outbox_write();
revoke all on function summary_version_set() from public;
revoke all on function summary_outbox_write() from public;
```

Facts that the tests of Task 5 prove:

- For an `UPDATE`, PostgreSQL locks the row before it calls the `BEFORE` row trigger, and `old` is
  the last committed row. Thus 20 updates at the same time give 20 different versions
  (TC-R1-04-17).
- The `AFTER` row triggers run in name order: `audit_row`, then `summary_outbox`. Thus the
  `audit_change` row of `application` has a lower `id` than that of `summary_outbox`.
- `audit_record_change` uses `session_user`. Thus the `audit_change` row of an outbox insert has
  the login that changed `application` (TC-R1-04-16), and a change by `prb_app` without an actor
  context is refused as before.
- `ALTER TABLE` calls no row trigger. Thus the migration writes no outbox row (TC-R1-04-04).

### The algorithms of the jobs

**Copy, for each `ready` drive, in "C" order of `drive_code`.** Repeat until a batch is empty:

1. Open `withAudit` on the drive (`action: 'summary.outbox_processed'`, `isolationLevel: 'read
committed'`, `newValue: (r) => ({ processed: r.processed })`).
2. In it: `select o.id::text as id, o.payload from public.summary_outbox o where o.processed_at is
null order by o.id limit <batchSize> for update skip locked`. No row: throw the internal signal
   `EmptyBatch` (the transaction rolls back, no audit row), and the drive is complete.
3. Call `hooks.afterDriveRead`. Parse each payload with `parseSummaryPayload`. For each
   `application_id`, keep the payload with the highest `version`. Leave out a payload with
   `candidate_id` null.
4. Call `hooks.beforeCentralWrite`. Open `withAudit` on the central database (`action:
'summary.copy'`, `isolationLevel: 'read committed'`, `newValue: (written) => ({ processed,
written, ignored: processed - written })`). In it, if 1 or more payloads stay, run the fixed
   upsert (below). `written` is the count of the returned rows. The central transaction commits.
5. In the drive transaction: `update public.summary_outbox set processed_at =
pg_catalog.clock_timestamp() where id = any(<ids>::bigint[])`. Commit.

Each batch with 1 or more outbox rows gives 1 `audit_event` row in the central database and 1 in
the drive database. A run with no unprocessed row opens no audit transaction. If step 5 fails, the
summary rows stay, the outbox rows stay unprocessed, and the next run counts them as `ignored`.

The upsert of the copy (1 statement, the rows are 1 `jsonb` parameter, in `application_id` order so
that 2 transactions lock the rows in the same order):

```sql
insert into public.candidate_summary as s (drive_code, application_id, candidate_id,
    application_no, application_state, payment_state, current_stage, changed_at, version)
  select $1, r.application_id, r.candidate_id, r.application_no, r.application_state,
      r.payment_state, r.current_stage, r.changed_at, r.version
    from pg_catalog.jsonb_to_recordset($2::jsonb) as r(application_id bigint, candidate_id text,
      application_no text, application_state text, payment_state text, current_stage text,
      changed_at timestamptz, version bigint)
   order by r.application_id
on conflict (drive_code, application_id) do update
  set candidate_id = excluded.candidate_id, application_no = excluded.application_no,
      application_state = excluded.application_state, payment_state = excluded.payment_state,
      current_stage = excluded.current_stage, changed_at = excluded.changed_at,
      version = excluded.version, copied_at = pg_catalog.now()
  where s.version < excluded.version
returning s.application_id
```

`changed_at` goes into the parameter as the text of the payload, not as a JavaScript `Date` (a
`Date` loses the microseconds, and the summary row must equal the drive row).

**Rebuild, for each selected drive.** Repeat with `lastId` (start `0`) until a batch is empty:

1. Drive (no transaction, no write): `select a.id::text as application_id, a.candidate_id,
a.application_no, a.state as application_state, a.payment_state, a.stage as current_stage,
pg_catalog.to_jsonb(a.changed_at) #>> '{}' as changed_at, a.summary_version::text as version from
public.application a where a.id > <lastId>::bigint order by a.id limit <batchSize>`.
2. Call `hooks.afterDriveRead`. `read` = the row count. `skipped` = the rows with `candidate_id`
   null or `version` `0`.
3. Call `hooks.beforeCentralWrite`. Open `withAudit` on the central database (`action:
'summary.rebuild'`, `read committed`, `newValue` = the 5 counts of the batch). In it: the upsert
   of the copy, but with this condition: `where s.version < excluded.version or (s.version =
excluded.version and (s.candidate_id, s.application_no, s.application_state, s.payment_state,
s.current_stage, s.changed_at) is distinct from (excluded.candidate_id, excluded.application_no,
excluded.application_state, excluded.payment_state, excluded.current_stage,
excluded.changed_at))`. `written` = the returned rows. Then 1 fixed select: the count of the sent
   rows whose summary row has a higher `version` (`newer`). `unchanged` = sent − `written` −
   `newer`.

After the last batch of the drive, the rebuild calls the statistics function for that drive with
the actor `summary-rebuild` and without hooks (TC-R1-04-61). The rebuild does not write to a drive
database, does not mark an outbox row and deletes no summary row.

**Statistics, for each `ready` drive.** 1 `withAudit` on the central database (`action:
'drive_statistics.calculate'`, `read committed`, `newValue` = the 5 counts). In it:

1. `select pg_catalog.pg_advisory_xact_lock(7264, pg_catalog.hashtext(<drive code>))`.
2. On the drive, in 1 `repeatable read`, read-only transaction (1 snapshot): `select a.stage,
a.state, a.caste as category, a.gender, a.district, a.post, count(*)::int as application_count from
public.application a group by a.stage, a.state, a.caste, a.gender, a.district, a.post`. Call
   `hooks.afterDriveRead` in this transaction. No audit row in the drive (no write).
3. Central, with the groups as 1 `jsonb` parameter and `jsonb_to_recordset`, 4 fixed statements
   that compare the 6 group columns with `is not distinct from`: delete the rows of the drive that
   have no group (`deleted`); update the rows whose `application_count` differs (`updated`);
   insert the groups that have no row (`inserted`); then `insert into public.drive_statistic_run
... values (<code>, pg_catalog.now(), <applications>, <groups>) on conflict (drive_code) do
update set calculated_at = excluded.calculated_at, application_count =
excluded.application_count, group_count = excluded.group_count`.

An error of the drive read rolls back the central transaction (no audit row, the old rows stay).

**All 3 jobs.**

- A drive whose state is not `ready`: entry `skipped`, all counts `0`, no log line.
- An error of a drive for which `isUnavailable(error)` is true: entry `unavailable`, 1 log line at
  level `error` (`event: 'summary_drive_unavailable'`, `job`, `drive`). The run continues.
- Each other error of a drive (also a SQL error of the central write of that drive): entry
  `failed`, 1 log line at level `error` (`event: 'summary_drive_failed'`, `job`, `drive`,
  `...errorFields(error)`). The run continues.
- An error of the central database for which `isUnavailable(error)` is true, and each error of
  the read of `drive_database`: the run throws that error at once (BullMQ records it).
- The entries of `unavailable` and `failed` hold the counts of the batches that were complete
  before the error.
- At the end: close all pools (also on an error), write 1 log line at level `info` (the sums of
  the counts, and the counts of the entries `skipped`, `unavailable` and `failed`), then throw
  `SummaryJobError('drives_failed')` if 1 or more entries are `failed`.
- A log line and a result hold the drive code and counts only: no URL, no value of an application.

## File Structure

```
packages/db/
  migrations/central/0003_outbox_summary.sql   new (Task 3)
  migrations/drive/0003_outbox_summary.sql     new (Tasks 4 and 5)
  src/schema.ts                                + the 6 columns of ApplicationTable (Task 4)
  test/summary-central.test.ts  summary-drive.test.ts  summary-trigger.test.ts  summary-migrate.test.ts
  test/support/actor.ts                        + inCandidateActor (Task 4)
  test/support/schema-description.ts           + column privileges (Task 4)
packages/audit/
  src/with-audit.ts                            + option newValue (Task 1)
  src/index.ts                                 + openAuditDatabases, isUnavailable (Task 1)
  test/with-audit-result.test.ts  exports.unit.test.ts     new (Task 1)
packages/test-world/
  src/world.ts                                 + stateP (Task 2)
  src/summary.ts  summary.test.ts              new (Task 2)
packages/summary/                              new package @prb/summary (Task 6)
  package.json  tsconfig.json  tsconfig.build.json  vitest.config.ts  turbo.json
  src/index.ts           public exports
  src/errors.ts          SummaryError, SummaryJobError
  src/payload.ts         parseSummaryPayload, SummaryPayload
  src/config.ts          loadSummaryJobsConfig
  src/job-data.ts        parseRebuildJobData
  src/tables.ts          the fixed statements on the 4 tables (Tasks 7 to 9)
  src/drives.ts          the loop over the drives, the entries, the log lines (Task 7)
  src/jobs/copy.ts       runSummaryCopy (Task 7)
  src/jobs/statistics.ts runDriveStatistics, the statistics of 1 drive (Task 8)
  src/jobs/rebuild.ts    runSummaryRebuild (Task 9)
  test/*.test.ts  test/support/world.ts
packages/repo-tests/src/
  summary-source.test.ts (Task 6)  summary-migrations.test.ts (Task 5)  summary-boundaries.test.ts (Task 7)
  db-boundaries.test.ts  env-example.test.ts   changed (Tasks 6 and 11)
apps/worker/
  src/config.ts  queues.ts  worker.ts          changed (Task 10)
  src/processors/summary.processor.ts  clean-error.ts      new (Task 10)
  src/processors/audit.processor.ts            uses clean-error.ts (Task 10)
  test/summary-jobs.test.ts                    new (Task 10)
  test/config.test.ts  system.test.ts  main.test.ts  audit-jobs.test.ts   changed (Task 10)
.env.example  README.md                        changed (Task 11)
```

---

### Task 1: `@prb/audit`: `new_value` from the result of `fn`, and 2 public exports

**Files:**

- Create: `packages/audit/test/with-audit-result.test.ts`, `packages/audit/test/exports.unit.test.ts`
- Modify: `packages/audit/src/with-audit.ts`, `packages/audit/src/index.ts`

**Interfaces:**

- Consumes (as they are on `main`): `withAudit<DB, T>(db: Kysely<DB>, context: AuditContext, fn:
(trx: Transaction<DB>) => Promise<T>, options?: WithAuditOptions): Promise<T>`;
  `openAuditDatabases(centralDatabaseUrl: string): AuditDatabases` (`src/databases.ts`);
  `isUnavailable(error: unknown): boolean` (`src/connection.ts`).
- Produces:

```ts
export interface WithAuditOptions<T = unknown> {
  isolationLevel?: 'read committed';
  // The new_value of the audit_event row, made from the result of fn. When it is given,
  // context.newValue is not used. The value must be plain JSON, as context.newValue.
  newValue?: (result: T) => unknown;
}
export async function withAudit<DB, T>(
  db: Kysely<DB>,
  context: AuditContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
  options?: WithAuditOptions<T>,
): Promise<T>;
// index.ts, new exports:
export { openAuditDatabases } from './databases.js';
export type { AuditDatabaseRef, AuditDatabases } from './databases.js';
export { isUnavailable } from './connection.js';
```

A value of `newValue` that is not plain JSON throws `TypeError('audit_value_not_json')` after `fn`.
The transaction rolls back.

- [ ] **Step 1: Write the failing tests.**
  - `with-audit-result.test.ts` (`startAuditWorld()`, `stateA()`, a `prb_app` Kysely on
    `prb_drive_drive_a`, the context `CTX1` of `@prb/test-world`):
    - `TC-R1-04-20 (withAudit) the option newValue gives new_value from the result of fn`:
      `withAudit(drive, { ...CTX1, newValue: { a: 1 } }, async () => 6, { newValue: (n) => ({
processed: n }) })` returns `6`. The new `audit_event` row has `new_value` exactly
      `{ processed: 6 }`.
    - `TC-R1-04-20 (withAudit) without the option, context.newValue is stored as before`: the same
      call without options. `new_value` is `{ a: 1 }`.
    - `TC-R1-04-20 (withAudit) a result value that is not JSON rolls back`: `fn` inserts 1
      `application` row; `newValue: () => new Map()`. The call throws a `TypeError` with the
      message `audit_value_not_json`. The counts of `application`, `audit_event` and
      `audit_change` do not change.
  - `exports.unit.test.ts`:
    - `TC-R1-04-30 (exports) openAuditDatabases and isUnavailable are public`: import both from
      `../src/index.js`. `typeof` each is `'function'`. `isUnavailable({ code: 'ECONNREFUSED' })`
      is true. `isUnavailable({ code: '23505' })` is false. `isUnavailable(new Error('Connection
terminated unexpectedly'))` is true.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL. `new_value` is `{ a: 1 }` in
      the first test, the third test does not throw, and `openAuditDatabases` is not exported.
      Commit: `git commit -m "test(red): TC-R1-04-20, TC-R1-04-30 (@prb/audit support)"`.
- [ ] **Step 3: Implement** the option in `with-audit.ts` (call `jsonText(options.newValue(result))`
      after `fn` and before the insert of `audit_event`) and the 3 export lines.
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test` and `pnpm --filter @prb/audit typecheck`.
      Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): new_value from the result of fn; export the job database helpers"`

---

### Task 2: The test world: state `P` and the R1-04 fixtures

This task has test support only. It has no product code.

**Files:**

- Create: `packages/test-world/src/summary.ts`, `packages/test-world/src/summary.test.ts`
- Modify: `packages/test-world/src/world.ts`, `packages/test-world/src/index.ts`

**Interfaces:**

- Consumes: `testFolder(kind, extra, edit?, options?: { only?: readonly string[] })`;
  `AuditWorld` and `startAuditWorld()`; `driveDb(code)`; `withAdmin(world, database, fn)`.
- Produces:

```ts
// world.ts, new member of AuditWorld. State P: only the files 0001 and 0002 of each folder,
// prb_central and prb_drive_drive_a. Then link().
stateP(): Promise<void>;

// summary.ts
export const CTX_C = {
  actorId: 'cand-0001', actorRole: 'candidate', action: 'application.update',
  objectType: 'application', ip: '203.0.113.7', requestId: 'req-0001',
} as const; // the test adds objectId = the application_no
export const CTX_S = { actorId: 'test-job', actorRole: 'system', action: 'test.summary', ip: null } as const;
export interface SummaryApplication {
  applicationNo: string; candidateId: string | null; state: string | null; stage: string | null;
  paymentState: string | null; caste: string | null; gender: string | null;
  district: string | null; post: string | null;
}
export const F1: readonly SummaryApplication[]; // A-0001 to A-0006, the table of the test-case file
export const F2: readonly SummaryApplication[]; // B-0001, B-0002
export const GROUPS: Record<'G1' | 'G2' | 'G3' | 'G4' | 'GB', readonly (string | null)[]>;
// A change as prb_app in its own audited transaction. The test file makes it with withAudit:
// test-world does not import @prb/audit.
export type AuditedChange = (
  database: string, objectId: string, fn: (trx: Transaction<unknown>) => Promise<void>,
) => Promise<void>;
// 1 audited insert for each row, in order, with name = `Test <application_no>`. Each value is a parameter.
export function insertApplications(
  change: AuditedChange, database: string, rows: readonly SummaryApplication[],
): Promise<void>;
// The count of audit_event and of audit_change of prb_central and of each drive database.
export function auditCounts(world: AuditWorld): Promise<Record<string, { event: number; change: number }>>;
// The registry rows drive_c1 (creating) and drive_f1 (failed) of TC-R1-02-31, as prb_migrator.
export function addUnreadyDrives(world: AuditWorld): Promise<void>;
```

State `B` of the test cases is `world.stateA()` after Task 5 (all files, `drive_a`, `drive_b`, the
link).

- [ ] **Step 1: Write the support and its tests** in `summary.test.ts`.
  - `TC-R1-04-04 (world support) state P has only the files 0001 and 0002`: `stateP()`.
    `schema_migration` of `prb_central` is `['0001_platform', '0002_audit_log']` and of
    `prb_drive_drive_a` is `['0001_standard_schema', '0002_audit_log']`. No database
    `prb_drive_drive_b`.
  - `TC-R1-04-04 (world support) F1 and F2 are the rows of the test-case file`: `F1` has 6 rows
    and `F2` 2. `F1[3].district` is `পূর্ব মেদিনীপুর`. `F1[4]` has `caste`, `gender`, `district` and
    `post` null. `GROUPS.G4` is `['application', 'draft', null, null, null, null]`.
  - `TC-R1-04-04 (world support) addUnreadyDrives and auditCounts`: `stateA()`,
    `addUnreadyDrives`. `drive_database` has `drive_c1` (`creating`) and `drive_f1` (`failed`).
    `auditCounts` has the keys `prb_central`, `prb_drive_drive_a`, `prb_drive_drive_b`, each with
    2 numbers.
- [ ] **Step 2: Run** `pnpm --filter @prb/test-world test`. Expected: PASS (test support). Commit:
      `git commit -m "test: test world state P and the R1-04 fixtures"`.

The test of `insertApplications` needs the new columns. Task 5 adds it (`TC-R1-04-09 (world
support)`).

---

### Task 3: Migration 0003, central: the 3 summary tables and their grants

**Files:**

- Create: `packages/db/migrations/central/0003_outbox_summary.sql`,
  `packages/db/test/summary-central.test.ts`
- Modify (R1-02 and R1-03 tests, in the `test(red)` commit): `packages/audit/test/with-audit.test.ts`
  (TC-R1-03-03), `packages/db/test/audit-triggers.test.ts` (TC-R1-03-21),
  `packages/db/test/migrate-central.test.ts` (the table list of `prb_central`),
  `packages/db/test/audit-default-rights.test.ts` (the `applied` list of the central database),
  `packages/test-world/src/support.test.ts` (the history of `prb_central`)

**Interfaces:**

- Consumes: `world.stateC()`, `world.drives(...codes)` of `packages/db/test/support/world.ts`;
  `withTestActor(client, fn)` and `inTestActor(db, fn)` of `packages/db/test/support/actor.ts`;
  `migrateCentral({ url })`.
- Produces: the SQL of "Central file" above.

- [ ] **Step 1: Write the failing tests** in `summary-central.test.ts` (state: `world.drives(
'drive_a', 'drive_b')`).
  - `TC-R1-04-01 the 3 summary tables of the central database`: `schema_migration` has
    `0003_outbox_summary`. Read `information_schema.columns`, `pg_constraint` and `pg_index`.
    Assert each column, type and null rule of TC-R1-04-01; the primary key `(drive_code,
application_id)`; the unique constraint `candidate_summary_candidate_drive_key` on
    `(candidate_id, drive_code)`; the 3 foreign keys to `drive_database`; the checks `version >=
1`, `application_count > 0`, `application_count >= 0`, `group_count >= 0`; `id` of
    `drive_statistic` is an identity column; the index `drive_statistic_group_key` is unique, has
    the 7 columns in order and `indnullsnotdistinct` true. The owner of each new table and
    sequence is `prb_owner`.
  - `TC-R1-04-01 an upsert on the primary key works with the deferred unique constraint`: as
    admin, in 1 transaction: insert the row (`drive_a`, `1`, `cand-1`, version `1`) and the row
    (`drive_a`, `2`, `cand-2`, version `1`); `insert ... on conflict (drive_code, application_id)
do update set candidate_id = excluded.candidate_id` for (`drive_a`, `2`, `cand-1`) and then
    for (`drive_a`, `1`, `cand-3`); commit. No error. Then a transaction that sets `cand-3` on
    the row `2` fails at the commit with SQLSTATE `23505`.
  - `TC-R1-04-03 the central summary tables have the audit triggers`: `audit_trigger_problems()`
    returns 0 rows. Each of the 3 tables has the enabled triggers `audit_row` and
    `audit_truncate`. The arguments of `audit_row`: `drive_code, application_id`; `id`;
    `drive_code`.
  - `TC-R1-04-06 the rights of prb_app on the central summary tables`: `has_table_privilege` for
    the 7 privileges: `candidate_summary` `SELECT, INSERT, UPDATE` true and the other 4 false;
    `drive_statistic` `SELECT, INSERT, UPDATE, DELETE` true and the other 3 false;
    `drive_statistic_run` `SELECT, INSERT, UPDATE` true and the other 4 false. `prb_app` has no
    right on `drive_statistic_id_seq` (`has_sequence_privilege` false for `USAGE`, `SELECT`,
    `UPDATE`), and an insert into `drive_statistic` as `prb_app` in `inTestActor` works (P3). With
    1 row in each table (admin insert): as `prb_app`, each in its own `inTestActor`: `delete from
candidate_summary`, `truncate candidate_summary`, `truncate drive_statistic`, `delete from
drive_statistic_run`, `alter table candidate_summary add column y int`. Each fails with
    SQLSTATE `42501`. The rows do not change. Each of the 7 privileges is false for `prb_read` on
    each table.
  - `TC-R1-04-08 (e) to (h) the checks of the central tables`: as admin, each in its own
    transaction: (e) `candidate_summary` with `version` `0` → `23514`; (f) `drive_code`
    `drive_zz` → `23503`; (g) `drive_statistic` with `application_count` `0` → `23514`; (h) 2
    rows of `drive_a` with the 6 group values of `G4` (`'application'`, `'draft'`, 4 nulls) and
    `application_count` `1`: the first works, the second fails with `23505`. No other row is
    inserted.
  - Change the R1-02 and R1-03 tests:
    - TC-R1-03-03 (`with-audit.test.ts`): the `prb_central` lists get `candidate_summary:
['SELECT', 'INSERT', 'UPDATE']`, `drive_statistic: ['SELECT', 'INSERT', 'UPDATE', 'DELETE']`,
      `drive_statistic_run: ['SELECT', 'INSERT', 'UPDATE']` for `prb_app`, and `[]` for `prb_read`.
    - TC-R1-03-21 (`audit-triggers.test.ts`): the `data` and the `all` list of `prb_central` get
      the 3 tables (the `all` list in "C" order).
    - `migrate-central.test.ts`: each expected table list of `prb_central` gets the 3 tables.
    - `audit-default-rights.test.ts` line 132: `applied: ['0002_audit_log',
'0003_outbox_summary']` for the central database.
    - `support.test.ts` line 80: the history of `prb_central` gets `'0003_outbox_summary'`.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/test-world test`. Expected: FAIL: `candidate_summary` does not exist
      (SQLSTATE `42P01`), and the changed lists do not match. Commit:
      `git commit -m "test(red): TC-R1-04-01, -03, -06, -08 (central); TC-R1-03-03, -21 lists"`.
- [ ] **Step 3: Write the central migration file** with the SQL of "Central file". If the test
      `an upsert on the primary key works with the deferred unique constraint` fails with an error
      of the `on conflict` statement, stop and tell the lead agent (plan change P4).
- [ ] **Step 4: Run** the 3 commands again, and each other package whose tests migrate the central
      database (`pnpm --filter worker test`, `pnpm --filter api test`). Expected: PASS. A test
      that fails only because it lists the tables or the migrations of `prb_central` gets the new
      names; name it in the commit message.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): central tables candidate_summary, drive_statistic, drive_statistic_run"`

---

### Task 4: Migration 0003, drive part 1: the new columns and `summary_outbox`

**Files:**

- Create: `packages/db/migrations/drive/0003_outbox_summary.sql`,
  `packages/db/test/summary-drive.test.ts`
- Modify: `packages/db/src/schema.ts`, `packages/db/test/support/actor.ts`,
  `packages/db/test/support/schema-description.ts`
- Modify (R1-02 and R1-03 tests, in the `test(red)` commit): `packages/audit/test/with-audit.test.ts`
  (TC-R1-03-03, drive lists), `packages/db/test/audit-triggers.test.ts` (TC-R1-03-21, drive
  lists), `packages/db/test/audit-default-rights.test.ts` line 137,
  `packages/test-world/src/support.test.ts` line 81, and each R1-02 test that lists the tables or
  the migrations of a drive database

**Interfaces:**

- Produces: the SQL of "Drive file, part 1"; and

```ts
// packages/db/src/schema.ts, ApplicationTable: 6 more columns
candidate_id: string | null;
state: string | null;
stage: string | null;
district: string | null;
summary_version: ColumnType<string, never, never>; // the trigger sets it
changed_at: ColumnType<Date, never, never>; // the trigger sets it

// packages/db/test/support/actor.ts: the actor of ctxC, for the transaction only
export async function inCandidateActor<DB, T>(
  db: Kysely<DB>,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T>; // prb.actor_id 'cand-0001', prb.actor_role 'candidate', prb.ip '203.0.113.7', prb.request_id 'req-0001'
```

`describeSchema` gets 1 more list, `columnPrivileges`: `relname`, `attname` and the sorted
`attacl` of each column of schema `public` whose `attacl` is not null.

- [ ] **Step 1: Write the failing tests** in `summary-drive.test.ts` (state: `world.drives(
'drive_a', 'drive_b')`).
  - `TC-R1-04-02 the new columns of application and the table summary_outbox`: both drive
    databases have the `schema_migration` row `0003_outbox_summary`. `application` has
    `candidate_id`, `state`, `stage`, `district` (text, null allowed), `summary_version` (bigint,
    not null, default `0`), `changed_at` (timestamptz, not null), the unique constraint
    `application_candidate_id_key` on `candidate_id` and the check
    `application_candidate_id_check`. `summary_outbox` has the 6 columns of "Values" with their
    types, `id` as an identity column and primary key, the checks `summary_outbox_version_check`
    and `summary_outbox_payload_check`, the partial index `summary_outbox_unprocessed_idx` (its
    `pg_get_indexdef` ends with `WHERE (processed_at IS NULL)`), and no foreign key
    (`pg_constraint` has no row with `contype` `f` for it). The owner of each new object is
    `prb_owner`. `describeSchema` of `drive_a` equals that of `drive_b`. A select of
    `summary_version` and `changed_at` through `Kysely<DriveDatabase>` compiles and returns a
    string and a `Date` (after an admin insert).
  - `TC-R1-04-03 summary_outbox has the audit triggers`: `audit_trigger_problems()` returns 0
    rows in both drives. `summary_outbox` has the enabled triggers `audit_row` (argument `id`)
    and `audit_truncate`.
  - `TC-R1-04-05 the rights of prb_app on summary_outbox`: `has_table_privilege('prb_app',
'summary_outbox', p)` is true only for `SELECT`. `has_column_privilege(..., 'processed_at',
'UPDATE')` is true; for each other column it is false. No right on the sequence of
    `summary_outbox`. With the row `o1` (an admin insert with a valid payload): as `prb_app`,
    each in its own `inTestActor`: the insert `(1, 9, <a valid payload>)`; `update summary_outbox
set payload = '{}' where id = o1`; `set version = 9`; `delete ... where id = o1`; `truncate
summary_outbox`. Each fails with SQLSTATE `42501`. Then `update summary_outbox set processed_at
= now() where id = o1` changes 1 row, and the other columns of `o1` do not change. `select ...
from summary_outbox where processed_at is null order by id limit 10 for update skip locked` as
    `prb_app` works.
  - `TC-R1-04-08 (a) to (d) the checks of summary_outbox`: as admin, each in its own transaction:
    (a) `version` `0`; (b) `payload` `'[]'`; (c) a payload without the key `version`; (d) a
    payload with the extra key `name`. Each fails with SQLSTATE `23514`. Also: `payload` `'1'`
    (a scalar) → `23514`; a valid payload whose `version` key differs from the column → `23514`.
    `summary_outbox` has 0 rows.
  - `TC-R1-04-18 (constraint) a candidate has 1 application in a drive`: as admin: 2 rows with
    `candidate_id` `cand-0001` in `drive_a` → the second fails with `23505`, constraint
    `application_candidate_id_key`. 2 rows with `candidate_id` null work. `candidate_id` `''` →
    `23514`.
  - Change the R1-02 and R1-03 tests:
    - TC-R1-03-03: the drive lists get `summary_outbox: ['SELECT']` for `prb_app` and `[]` for
      `prb_read` (the column right on `processed_at` is not a table right).
    - TC-R1-03-21: the `data` and the `all` list of the drive get `summary_outbox`.
    - `audit-default-rights.test.ts` line 137: `applied: ['0002_audit_log',
'0003_outbox_summary']`. `support.test.ts` line 81: the drive history gets
      `'0003_outbox_summary'`.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`, `pnpm --filter @prb/audit test`,
      `pnpm --filter @prb/test-world test`. Expected: FAIL: the row `0003_outbox_summary` is not
      in a drive, `summary_outbox` does not exist, and the type test does not compile. Commit:
      `git commit -m "test(red): TC-R1-04-02, -03, -05, -08, -18 (drive tables); TC-R1-03-03, -21 lists"`.
- [ ] **Step 3: Write the drive migration file** with the SQL of "Drive file, part 1", and add the
      6 columns to `ApplicationTable`.
- [ ] **Step 4: Run** the 3 commands, `pnpm --filter worker test` and `pnpm --filter api test`.
      Expected: PASS. A test that fails only because it lists the tables, the columns or the
      migrations of a drive database gets the new names (for example TC-R1-02-16 if it has an
      exact column list); name it in the commit message. The flat view `v_application` gets the 6
      new columns without a code change: the runner makes it again after the files (`driveHooks`).
- [ ] **Step 5: Commit.** `git commit -m "feat(db): application summary columns and the table summary_outbox"`

---

### Task 5: Migration 0003, drive part 2: the version trigger and the outbox trigger

**Files:**

- Create: `packages/db/test/summary-trigger.test.ts`, `packages/db/test/summary-migrate.test.ts`,
  `packages/repo-tests/src/summary-migrations.test.ts`
- Modify: `packages/db/migrations/drive/0003_outbox_summary.sql` (add part 2 at the end),
  `packages/test-world/src/summary.test.ts`
- Modify (R1-03 tests, in the `test(red)` commit): `packages/audit/test/with-audit.test.ts`,
  `packages/audit/test/chain-check.test.ts`, and each file that Step 1 finds in
  `packages/db/test`, `packages/audit/test`, `packages/test-world/src`, `apps/worker/test`,
  `apps/api/test`

**Interfaces:**

- Consumes: `inCandidateActor` (Task 4); `SQL_WRITER_1` of `packages/db/test/support/world.ts`;
  `describeSchema(client)`; `testFolder` of `packages/db/test/support/folders.ts`;
  `migrateCentral`, `migrateAllDrives`, `createDriveDatabase`.
- Produces: the SQL of "Drive file, part 2".

"An audited change" in this task is a change as `prb_app` in `inCandidateActor(drive, ...)`, in its
own transaction (plan change P7). `F1` is inserted with a local helper that makes 1 such insert for
each row.

- [ ] **Step 1: Write the failing tests.**
  - `summary-trigger.test.ts`:
    - `TC-R1-04-02 the triggers and the functions of the drive database`: the triggers on
      `application` are exactly `audit_row`, `audit_truncate`, `summary_outbox`, `summary_version`,
      all enabled. `summary_version` has `tgtype` `23` (row, before, insert, update).
      `summary_outbox` has `tgtype` `21` (row, after, insert, update). `summary_outbox_write()` has
      `prosecdef` true and `proconfig` with `search_path=public, pg_temp`. The owner of both
      functions is `prb_owner`. `has_function_privilege` is false for `public`, `prb_app` and
      `prb_read` on both. `describeSchema` of `drive_a` equals that of `drive_b`.
    - `TC-R1-04-09 an insert writes 1 outbox row in the same transaction, and both are audited`:
      audited insert of `A-0001` (values of `F1`). `summary_version` is `'1'`. `summary_outbox`
      has exactly 1 row: `application_id` `1`, `version` `1`, `processed_at` null. Its payload has
      exactly the 8 keys (`Object.keys(payload).sort()`), with `application_id` `1`,
      `application_no` `A-0001`, `candidate_id` `cand-0001`, `application_state` `submitted`,
      `payment_state` `paid`, `current_stage` `application`, `version` `1`, and `(payload ->>
'changed_at')::timestamptz = application.changed_at` (checked in SQL). 2 new `audit_change`
      rows, in `id` order: `application` `INSERT`, `summary_outbox` `INSERT`. Both have the same
      `txid`, `db_user` `prb_app`, `actor_id` `cand-0001` and `request_id` `req-0001`.
    - `TC-R1-04-10 an update of a summary column adds 1 to the version`: `F1`; audited update of
      `A-0002`, `payment_state` = `paid`. `summary_version` `'2'`, `changed_at` later than before.
      1 new outbox row: `application_id` `2`, `version` `2`; payload `payment_state` `paid`,
      `version` `2`, the other keys equal to the values of `A-0002`.
    - `TC-R1-04-11 an update of another column writes no outbox row` (`it.each`):
      `extra_fields` = `{"father_occupation": "Farmer"}`; `name` = `Rahim Sk`; `caste` = `ST`;
      `gender` = `F`; `district` = `Howrah`; `post` = `SI`; `payment_state` = `pending` (the same
      value). Each update changes 1 row. `summary_version` and `changed_at` of `A-0002` and the
      count of `summary_outbox` are the recorded values.
    - `TC-R1-04-12 more changes in 1 transaction, more rows in 1 statement`: (a), (b), (c) of the
      test case. (a): 1 outbox row for `A-0003`, `version` `2`. (b): 2 outbox rows with `version`
      `3` and `4` in `id` order, the same `txid` in their `audit_change` rows; the payload of `4`
      has `payment_state` `paid` and `current_stage` `scrutiny`. (c): 3 outbox rows, each
      `version` `2` and `current_stage` `closed`, each with the `application_no` of its own
      application.
    - `TC-R1-04-13 a rollback removes the outbox row`: (a) `inCandidateActor` whose `fn` inserts
      `A-0007` (`cand-0008`) and then throws `new Error('stop')`: the call throws `stop`; `A-0007`
      is not in `application`; the count of `summary_outbox`, of `audit_event` and of
      `audit_change` are the recorded values. (b) insert `A-0008` (`cand-0009`), `savepoint s1`,
      `payment_state` = `pending`, `rollback to savepoint s1`, commit: `summary_version` `'1'`,
      `payment_state` null, exactly 1 outbox row for `A-0008` with `version` `1` and payload
      `payment_state` null.
    - `TC-R1-04-14 a failed statement writes no outbox row`: audited insert of `application_no`
      `A-0001` (`cand-0010`) → `23505`. Audited update of `A-0002`, `application_no` = `A-0001` →
      `23505`. `A-0002` has `summary_version` `'1'`. The count of `summary_outbox` does not change.
    - `TC-R1-04-15 a caller cannot give a version or a time`: the 4 statements of the test case.
      `A-0009` has `summary_version` `'1'`, a `changed_at` in the last minute, and an outbox row
      with `version` `1`. After the statements 2 and 3, `A-0001` has `summary_version` `'1'` and
      `changed_at` `t1`, and no new outbox row. After statement 4, `summary_version` `'2'`, and 1
      new outbox row with `version` `2` and `payment_state` `failed`.
    - `TC-R1-04-16 (SQL part) a change with SQL by a named person writes the outbox row`: `F1`;
      make `sql_writer_1` (as the R1-03 tests of this folder do). As `sql_writer_1`: the update of
      `A-0002` changes 1 row. `summary_version` `'2'`. 1 new outbox row with `version` `2` and
      `payment_state` `paid`. The 2 new `audit_change` rows (`application` `UPDATE`,
      `summary_outbox` `INSERT`) have `db_user` `sql_writer_1` and `actor_id` null. As
      `sql_writer_1`: `insert into summary_outbox ...` and `update summary_outbox set processed_at
= now()` each fail with `42501`.
    - `TC-R1-04-17 (SQL part) 20 updates of 1 row at the same time give the versions 2 to 21`:
      `F1`; 20 `prb_app` clients, `Promise.all`, each an audited update of `A-0001` with
      `payment_state` `p01` to `p20`. No call rejects. `summary_version` `'21'`. The versions of
      the outbox rows of `A-0001` are `1` to `21`, each 1 time, and go up in `id` order. The
      payload with `version` `21` has the `payment_state` of `A-0001`.
    - `TC-R1-04-18 a second application of a candidate writes no outbox row`: `F1` and `F2`.
      Audited inserts: `A-0010` with `cand-0001` in `drive_a` → `23505` (constraint
      `application_candidate_id_key`), and no outbox row for it. `B-0003` with `cand-0002` in
      `drive_b`, and `A-0011` and `A-0012` with `candidate_id` null in `drive_a` work.
    - `TC-R1-04-48 no trigger keeps a counter`: the triggers on `application` are exactly the 4
      names. `summary_outbox`, `candidate_summary`, `drive_statistic` and `drive_statistic_run`
      have only `audit_row` and `audit_truncate`. The base tables of a drive database are exactly
      `application`, `audit_change`, `audit_copy`, `audit_event`, `drive_column`,
      `schema_migration`, `summary_outbox`. `pg_extension` of `drive_a` and of `drive_b` has only
      `plpgsql`.
  - `summary-migrate.test.ts`:
    - `TC-R1-04-04 the migration keeps the rows, writes no outbox row, and is safe to repeat`:
      state `P` with test folders (`only: ['0001_platform', '0002_audit_log']` and `only:
['0001_standard_schema', '0002_audit_log']`), `drive_a` with the row `A-0001` (`name` `Rahim
Sk`, inserted in `inTestActor`). Record `to_jsonb` of the `application` rows and the
      `schema_migration` rows. `migrateCentral` and `migrateAllDrives()` with the real folders:
      each `applied` list is exactly `['0003_outbox_summary']`. The recorded columns of `A-0001`
      have the same values. `candidate_id`, `state`, `stage` and `district` are null and
      `summary_version` is `'0'`. `summary_outbox` has 0 rows. The old `schema_migration` rows are
      the recorded rows. Both calls again: `applied: []`. `createDriveDatabase({ code: 'drive_c'
})`: `describeSchema` of `drive_a` equals that of `drive_c` when the `schema_migration` rows
      are compared by `name` and `checksum` (the description has the privileges, the column
      privileges, the triggers and the definition of `v_application`). `audit_trigger_problems()`
      returns 0 rows in each database.
  - `summary-migrations.test.ts` (repo test):
    - `TC-R1-04-70 (migrations) the trigger functions have no dynamic SQL`: both files
      `0003_outbox_summary.sql` exist. The bodies of `summary_version_set` and
      `summary_outbox_write` (the text between the first 2 `$$` after `create function <name>(`)
      do not match `/\bexecute\b/` or `/\bformat\s*\(/`. No file contains `eslint-disable` or
      `nosemgrep`. The files `0001_*.sql` and `0002_*.sql` have the checksums that
      `git show main:<path>` gives (they are not edited).
  - `packages/test-world/src/summary.test.ts`: `TC-R1-04-09 (world support) insertApplications
makes 1 audited insert for each row`: `stateA()`; a local `AuditedChange` that makes the 7
    `set_config` calls of `CTX_C` in a transaction; `insertApplications(change, driveDb('drive_a'),
F1)`. `application` has 6 rows with the `id` 1 to 6 and `name` `Test A-0001` to `Test A-0006`.
    `summary_outbox` has 6 rows.
  - **Find and change the R1-03 tests that count the rows of `audit_change`.** With the trigger,
    each insert of an application and each update of a summary column writes 1 more `audit_change`
    row (`table_name` `summary_outbox`) in the same transaction, after the row of `application`.
    To find each test: add part 2 to the drive file in the work tree (do not commit it), run
    `pnpm --filter @prb/db --filter @prb/audit --filter @prb/test-world --filter worker --filter
api test`, and list the failed tests. Then take part 2 out again (`git stash` of the SQL file)
    before the `test(red)` commit. Rules for each change:
    1. Where the test checks the audit row of the change of `application`: filter. Count or read
       only the rows with `table_name` `application`.
    2. Where the test checks the chain (`seq`, `prev_hash`, the count of `audit_link`): a filter is
       not correct, because the outbox rows are in the chain. Change the number, and say in a
       comment that each application change gives 2 `audit_change` rows.
    3. Do not remove an assertion. Do not change a test of `audit_event` (the count of
       `audit_event` rows does not change).

    The planner found these tests in the code. Step 1 must find the others.

    | Test                                                               | Change                                                                                                                                                                                                                                    |
    | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `with-audit.test.ts`, helper `changesAfter`                        | New optional parameter `table?: string`. With it, the query adds `and table_name = $2`. Each test below that checks a change of `application` calls it with `'application'`.                                                              |
    | TC-R1-03-22 (`with-audit.test.ts`)                                 | `changesAfter(from, DRIVE, 'application')`; `toHaveLength(1)` stays.                                                                                                                                                                      |
    | TC-R1-03-23                                                        | The same filter. `new_row` is `{ ...oldRow, payment_state: 'paid', summary_version: 2, changed_at: expect.any(String) }`, and `new_row.changed_at` is not `old_row.changed_at`.                                                           |
    | TC-R1-03-24, -25, -35, -36, -38, -41, -43 (uses of `changesAfter`) | The same filter where the test inserts an application or updates a summary column. The lengths stay.                                                                                                                                      |
    | TC-R1-03-103                                                       | Rule 2: each count of unlinked or linked `audit_change` rows of application inserts is 2 times the old number (`5` → `10`, `10` → `20`), or the filter `'application'` where the test reads only `seq` null of its own rows.              |
    | TC-R1-03-90 (`chain-check.test.ts`)                                | `added` is filtered to `table_name` `application`; `toHaveLength(1)` stays. Add: the unfiltered list has 2 rows, and the second has `table_name` `summary_outbox`, `operation` `INSERT`, `db_user` `sql_writer_1`. The chain checks stay. |
    | TC-R1-03-100                                                       | For `audit_change`: 2 added rows; the test takes the row of `application` (the first, `seq` = `maxSeq + 1`) and also checks that the outbox row has `seq` = `maxSeq + 2` after the link.                                                  |
    | TC-R1-03-101                                                       | `linked` is `4`. `rowA.seq` is `n + 1`; `rowB.seq` is `n + 3`.                                                                                                                                                                            |
    | TC-R1-03-102 (`chain-check.test.ts` and `audit-jobs.test.ts`)      | `2000` added rows, the sum of the link counts is `2000`, `seq` is `n + 1` to `n + 2000` (if the worker test makes its rows with application inserts; if it uses `seedLinkedRows`, no change).                                             |
    | TC-R1-03-104                                                       | `rowB.seq` is `n + 1`. After the second link `rowA.seq` is `n + 3`, and `rowA.prev_hash` is the `hash` of the row with `seq` `n + 2` (the outbox row of `A-0041`).                                                                        |
    | TC-R1-03-114 (`chain-check.test.ts`, `audit-link.test.ts`)         | The list of `seq` after 2 inserts has 4 nulls; `linked` is `4` (and the count of `audit-link.test.ts` line 430 follows the same rule if its row is an application insert as a data login).                                                |

- [ ] **Step 2: Run** the command of Step 1 without part 2 in the SQL file. Expected: FAIL in the
      new tests: no outbox row, `summary_version` `'0'`, the trigger list has 2 names; and FAIL in
      the R1-03 tests of rule 2 (the old numbers are true without the trigger). The R1-03 tests of
      rule 1 pass before and after. Commit: `git commit -m "test(red): TC-R1-04-02, -04, -09..18,
-48, -70; R1-03 audit_change counts with the outbox row"`. The commit message lists each
      R1-03 test that changed.
- [ ] **Step 3: Add part 2** to the drive migration file.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS in all packages. Each R1-02 or R1-03 test that
      still fails because of the outbox row is a test that Step 1 did not find: change it by the 3
      rules, in a new `test(red)`-style commit before the next code commit, and add it to the list
      of "Design conflicts and plan changes" in the pull request.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): summary version and outbox triggers on application"`

---

### Task 6: The package `@prb/summary`: errors, payload, settings, job data

Unit tests only. This task can run in parallel with Tasks 1 to 5.

**Files:**

- Create: `packages/summary/package.json` (name `@prb/summary`; the scripts of
  `packages/audit/package.json`; dependencies `@prb/audit`, `@prb/config`, `kysely`, `zod` with
  the versions of `packages/audit/package.json`; dev dependencies `@prb/db`, `@prb/test-world`,
  `@prb/testing`, `pg`, `@types/pg`), `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts` (copy those of `packages/audit`: `testTimeout: 60_000`, `hookTimeout:
180_000`, `env: { TEST_POSTGRES_URL: '' }`, coverage `thresholds: { lines: 80 }`),
  `src/index.ts`, `src/errors.ts`, `src/payload.ts`, `src/config.ts`, `src/job-data.ts`,
  `test/payload.unit.test.ts`, `test/config.unit.test.ts`, `test/job-data.unit.test.ts`,
  `packages/repo-tests/src/summary-source.test.ts`
- Modify: `packages/repo-tests/src/db-boundaries.test.ts`, `packages/repo-tests/package.json` (dev
  dependency `@prb/summary`), `pnpm-lock.yaml`

**Interfaces:**

- Consumes: `ConfigError` of `@prb/config` (`new ConfigError(variables: string[])`).
- Produces:

```ts
// errors.ts. The message of each error is its code: it never holds a value.
export type SummaryErrorCode =
  | 'invalid_drive_code'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'invalid_summary_payload'
  | 'invalid_job_data'
  | 'invalid_batch_size';
export class SummaryError extends Error {
  readonly code: SummaryErrorCode;
  constructor(code: SummaryErrorCode);
} // name 'SummaryError'
export type SummaryJobErrorCode = 'drives_failed';
export class SummaryJobError extends Error {
  readonly code: SummaryJobErrorCode;
  constructor(code: SummaryJobErrorCode);
} // name 'SummaryJobError'

// payload.ts
export interface SummaryPayload {
  applicationId: number; // a safe integer, 1 or more
  applicationNo: string; // not empty
  candidateId: string | null; // not ''
  applicationState: string | null;
  paymentState: string | null;
  currentStage: string | null;
  changedAt: Date;
  changedAtText: string; // the text of the payload; the SQL of the copy uses it
  version: number; // a safe integer, 1 or more
}
export function parseSummaryPayload(value: unknown): SummaryPayload; // throws SummaryError('invalid_summary_payload')

// config.ts
export interface SummaryJobsConfig {
  copyIntervalSeconds: number;
  batchSize: number;
} // defaults 5 and 1000
export function loadSummaryJobsConfig(env: NodeJS.ProcessEnv): SummaryJobsConfig; // throws ConfigError

// job-data.ts
export const DRIVE_CODE_PATTERN: RegExp; // /^[a-z][a-z0-9_]{0,52}$/
export function parseRebuildJobData(data: unknown): { driveCode?: string }; // throws SummaryError('invalid_job_data')
```

`parseSummaryPayload` accepts only a plain object with exactly the 8 keys. `changed_at` must be a
string that `Date.parse` accepts. Each setting is a string that the regular expression
`^[0-9]{1,5}$` checks before `Number(...)` (as `loadAuditJobsConfig`). `parseRebuildJobData`
accepts only a plain object with no key, or with the 1 key `driveCode` whose value is a string. It
does not check the pattern of the code: `runSummaryRebuild` does (`invalid_drive_code`).

- [ ] **Step 1: Write the failing tests.**
  - `payload.unit.test.ts`:
    - `TC-R1-04-71 a valid payload gives the typed object`: the payload of TC-R1-04-09 with
      `changed_at` `'2026-12-07T04:30:00.123456+00:00'`. The result has `version` `1`,
      `applicationId` `1`, `candidateId` `'cand-0001'`, `changedAt` an instance of `Date` with the
      time `2026-12-07T04:30:00.123Z`, and `changedAtText` the same text as the input.
      `candidate_id`, `application_state`, `payment_state`, `current_stage` null are accepted.
    - `TC-R1-04-71 a bad payload throws invalid_summary_payload` (`it.each`): no key `version`;
      the extra key `name` (value `'Rahim Sk'`); `version` `0`; `-1`; `1.5`; `'3'`;
      `application_id` null; `candidate_id` `''`; `changed_at` `'not-a-date'`; the value `[]`;
      `null`; `'x'`. Each throws `SummaryError` with `code` `invalid_summary_payload`. `message`
      and `String(error)` do not contain `Rahim Sk`, `A-0001`, `cand-0001` or `not-a-date`.
  - `config.unit.test.ts`:
    - `TC-R1-04-65 (package) SUMMARY_COPY_INTERVAL_SECONDS`: missing → `5`; `'1'` → `1`; `'60'` →
      `60`; `'0'`, `'61'`, `'1.5'`, `'abc'`, `''` → `ConfigError` with `variables` exactly
      `['SUMMARY_COPY_INTERVAL_SECONDS']`.
    - `TC-R1-04-65 (package) SUMMARY_BATCH_SIZE`: missing → `1000`; `'1'` → `1`; `'10000'` →
      `10000`; `'0'`, `'10001'`, `'-1'`, `'2.5'`, `'x'`, `''` → `variables` exactly
      `['SUMMARY_BATCH_SIZE']`. Both `'0'`: `variables` is `['SUMMARY_COPY_INTERVAL_SECONDS',
'SUMMARY_BATCH_SIZE']`.
  - `job-data.unit.test.ts`:
    - `TC-R1-04-62 (job data) only {} or { driveCode } is job data`: `{}` → `{}`; `{ driveCode:
'drive_a' }` → the same; `{ driveCode: 'x; drop' }` → the same (the job function refuses the
      code). `{ driveCode: 'drive_a', extra: 1 }`, `{ driveCode: 1 }`, `null`, `undefined`, `[]`,
      `'drive_a'` → `SummaryError` with `code` `invalid_job_data`.
    - `TC-R1-04-57 (pattern) the drive code pattern`: `DRIVE_CODE_PATTERN` accepts `drive_a` and
      `a` followed by 52 times `9`; it refuses `''`, `Drive_A`, `drive_a; drop table
candidate_summary`, `ড্রাইভ`, `1a` and `a` followed by 53 times `9`.
  - `summary-source.test.ts` (repo test):
    - `TC-R1-04-70 (source) the summary package has no dynamic SQL and passes lint`: the folder
      `packages/summary/src` has 5 or more `.ts` files. No file contains `eslint-disable`,
      `nosemgrep`, `sql.raw`, `sql.lit`, `sql.id`, `sql.ref`, `sql.table` or `.unsafe(`.
      `execFileSync('pnpm', ['--filter', '@prb/summary', 'lint'], { cwd: repoRoot })` does not
      throw (timeout 180 s).
  - `db-boundaries.test.ts`, TC-R1-02-04: add the files of `packages/summary/src` to the checked
    files (as `auditFiles`), with `expect(summaryFiles.length).toBeGreaterThan(0)`.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/summary test` and
      `pnpm --filter @prb/repo-tests test`. Expected: FAIL: the modules `../src/payload.js`,
      `../src/config.js` and `../src/job-data.js` do not exist, and `packages/summary/src` has no
      file. Commit: `git commit -m "test(red): TC-R1-04-65, -70, -71; job data of TC-R1-04-62"`.
- [ ] **Step 3: Implement** the 4 source files and `index.ts`.
- [ ] **Step 4: Run** the 2 commands, `pnpm --filter @prb/summary lint` and
      `pnpm --filter @prb/summary typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(summary): package with payload parser, settings and errors"`

---

### Task 7: The copy job

Start this task after Tasks 1, 5 and 6.

**Files:**

- Create: `packages/summary/src/tables.ts`, `packages/summary/src/drives.ts`,
  `packages/summary/src/jobs/copy.ts`, `packages/summary/test/support/world.ts`,
  `packages/summary/test/copy.test.ts`, `packages/repo-tests/src/summary-boundaries.test.ts`
- Modify: `packages/summary/src/index.ts`

**Interfaces:**

- Consumes: `withAudit` with the option `newValue`, `openAuditDatabases`, `AuditDatabases`,
  `AuditDatabaseRef`, `isUnavailable`, `errorFields`, `AuditLogger` (`@prb/audit`, Task 1);
  `parseSummaryPayload` (Task 6); `runAuditLink(deps: AuditJobDeps)` and `checkAuditChain` (tests
  only); `startAuditWorld`, `startSecondServer`, `insertApplications`, `auditCounts`,
  `addUnreadyDrives`, `F1`, `F2`, `CTX_C`, `APP_PASSWORD` (`@prb/test-world`).
- Produces:

```ts
export type SummaryJobName = 'summary-copy' | 'drive-statistics' | 'summary-rebuild';
export interface SummaryHooks {
  // Test option. Each hook can wait for a test signal.
  afterDriveRead?(info: { job: SummaryJobName; drive: string }): Promise<void>;
  beforeCentralWrite?(info: { job: SummaryJobName; drive: string }): Promise<void>;
}
export interface SummaryJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  batchSize?: number; // default 1000; not an integer from 1 to 10000: SummaryError('invalid_batch_size')
  hooks?: SummaryHooks;
}
export interface SummaryCopyEntry {
  drive: string;
  status: 'copied' | 'skipped' | 'unavailable' | 'failed';
  processed: number; // the outbox rows that the run marked
  written: number; // the summary rows that the run inserted or updated
  ignored: number; // processed - written
}
export function runSummaryCopy(deps: SummaryJobDeps): Promise<{ entries: SummaryCopyEntry[] }>;

// drives.ts (not exported from the package): the loop that the 3 jobs share
export function forEachDrive<E extends { drive: string; status: string }>(options: {
  job: SummaryJobName;
  deps: SummaryJobDeps;
  only?: string; // 1 drive code
  skipped(drive: string): E;
  // Returns the entry. `counts` is filled while the drive runs, for an entry after an error.
  run(databases: AuditDatabases, ref: AuditDatabaseRef, counts: E): Promise<void>;
  start(drive: string): E; // the entry with all counts 0 and the status of success
}): Promise<E[]>;
```

The behaviour is in "The algorithms of the jobs" (Copy, All 3 jobs). `test/support/world.ts` has
the helpers of the tests of this package: `change` (an `AuditedChange` made with `withAudit` and
`CTX_C`), `stateB()` (= `world.stateA()`), `stateB1()` (`stateB`, `F1`, `F2`, 1 `runSummaryCopy`,
the link), `summaryRows()`, `outboxRows(database)`, `recordingLogger()` (the `info` and `error`
calls), and `signal()` (a promise and its `release`).

- [ ] **Step 1: Write the failing tests** in `copy.test.ts` (`run(options?)` = `runSummaryCopy`
      with `world.appUrl` and a recording logger). "A summary row equals its drive row" is 1 SQL
      comparison for each drive: the 9 columns of the definition of the test-case file,
      `changed_at` compared as `timestamptz`.
  - `TC-R1-04-19 the copy job copies each outbox row to the summary`: state `B`, `F1`, `F2`. The
    result is exactly `{ entries: [{ drive: 'drive_a', status: 'copied', processed: 6, written: 6,
ignored: 0 }, { drive: 'drive_b', status: 'copied', processed: 2, written: 2, ignored: 0 }] }`.
    `candidate_summary` has 8 rows; each equals its drive row and has a `copied_at`. Each of the 8
    outbox rows has `processed_at`. 1 `info` line with `event` `summary_copy_run`, `processed`
    `8`, `written` `8`. No `error` line.
  - `TC-R1-04-20 the copy is audited in the 3 databases`: record `auditCounts` before the run of
    TC-R1-04-19. `prb_central`: 2 new `audit_event` rows with `action` `summary.copy`, `actor_id`
    `summary-copy`, `actor_role` `system`, `ip` null, `object_type` `drive`, `object_id` `drive_a`
    and `drive_b`, `new_value` `{ processed: 6, written: 6, ignored: 0 }` and `{ processed: 2,
written: 2, ignored: 0 }`; 8 new `audit_change` rows with `table_name` `candidate_summary`,
    `operation` `INSERT`, `db_user` `prb_app`, `actor_role` `system`, and `new_row` equal to
    `to_jsonb` of the summary row. `drive_a`: 1 `audit_event` with `action`
    `summary.outbox_processed`, `object_id` `drive_a`, `new_value` `{ processed: 6 }`; 6
    `audit_change` rows `summary_outbox` `UPDATE` whose `old_row` and `new_row` differ only in
    `processed_at` (null before). `drive_b`: the same with 2 rows. Then `runAuditLink` and
    `checkAuditChain` for both tables of the 3 databases: each `status` is `ok`.
  - `TC-R1-04-21 a change is copied with its version and time`: state `B1`; record all columns of
    all summary rows. Audited update of `A-0002`, `payment_state` = `paid`. `run()`: `drive_a`
    `processed: 1, written: 1, ignored: 0`; `drive_b` all `0`. The row of `A-0002` has
    `payment_state` `paid`, `version` `2`, `changed_at` = the `changed_at` of `A-0002`, and a
    later `copied_at`. The other 7 rows equal the recorded rows (`copied_at` too). 1 new
    `audit_change` row of `candidate_summary`: `UPDATE`, `old_row.version` `1`, `new_row.version`
    `2`.
  - `TC-R1-04-22 a run with no unprocessed row changes nothing`: state `B1`; record `auditCounts`
    and the summary rows. `run()`: both entries `copied` with `processed: 0, written: 0, ignored:
0`. The summary rows and `auditCounts` are the recorded values. 1 `info` line.
  - `TC-R1-04-23 2 runs, one after the other`: state `B`, `F1`, `F2`. The first run is as
    TC-R1-04-19. The second: all counts `0`, no row change, `auditCounts` unchanged.
  - `TC-R1-04-24 the highest version of 1 application in a batch wins`: the 3 changes of the test
    case. `drive_a`: `processed: 3, written: 1, ignored: 2`. The summary row has `version` `3` and
    `payment_state` `paid`. Exactly 1 `audit_change` row of `candidate_summary` for `A-0001`:
    `INSERT` with `new_row.version` `3`. The 3 outbox rows have `processed_at`.
  - `TC-R1-04-25 an older or an equal version is ignored`: the Given of the test case (as admin
    with `world.guardOff`, set `processed_at` = null for the outbox rows of `A-0002` with
    `version` `2` and `3`). `run()`: `drive_a` `processed: 2, written: 0, ignored: 2`. The row of
    `A-0002` is the recorded row (`copied_at` too). No new `audit_change` row of
    `candidate_summary`. The 2 outbox rows have `processed_at`.
  - `TC-R1-04-26 a version that arrives late does not replace a newer version`: state `B1`;
    update to version 2. Start `R1` with `hooks.afterDriveRead` that waits for a signal (for the
    first call for `drive_a` only). Wait until the hook started. Audited update to version 3.
    Start and wait for `R2` (no hook). After 2 s, release the signal. Wait for `R1`. Both
    resolve. The row of `A-0002` has `version` `3` and `payment_state` `paid`. The last
    `audit_change` row of `candidate_summary` for `A-0002` has `new_row.version` `3`. No
    `audit_change` row of `candidate_summary` has `new_row.version` lower than `old_row.version`.
    Each outbox row has `processed_at`.
  - `TC-R1-04-27 2 copy runs at the same time`: the Given of the test case (200 inserts and 800
    updates in `drive_a`, 100 inserts in `drive_b`; make them with 10 pools in parallel).
    `Promise.all([run(), run()])`: both resolve. The sum of `processed` for `drive_a` is `1000`,
    for `drive_b` `100`. Each outbox row has `processed_at`. `candidate_summary` has 300 rows;
    each equals its drive row (`version` `5` in `drive_a`, `1` in `drive_b`). Exactly 300
    `audit_change` rows of `candidate_summary` have `operation` `INSERT`. For each `UPDATE` row,
    `new_row.version` is higher than `old_row.version`. Timeout 300 s.
  - `TC-R1-04-28 a transaction that commits late is copied in a later run`: session A (a client
    with `begin`, the 7 settings of `CTX_C`, the insert of `A-0040`) stays open. Session B inserts
    `A-0041` and commits. Run 1: `drive_a` `processed: 1`; `A-0041` has a summary row; `A-0040`
    has none. A commits. Run 2: `processed: 1`; `A-0040` has a summary row with `version` `1`. No
    outbox row has `processed_at` null. The outbox `id` of `A-0040` is lower than that of
    `A-0041`.
  - `TC-R1-04-29 the batch boundary` (3 tests): 1001 audited inserts (`cand-5001` to `cand-6001`),
    default batch: `processed: 1001, written: 1001`; 1001 summary rows of `drive_a`; 2 new
    `audit_event` rows `summary.copy` for `drive_a` with `new_value.processed` `1000` and `1`; 2
    new `audit_event` rows `summary.outbox_processed` in `drive_a`. Exactly 1000 inserts: 1
    `audit_event` row in each database. `batchSize: 1` with 3 rows: 3 `audit_event` rows in each
    database. Also: `batchSize: 0`, `10001` and `1.5` → `SummaryError` with `code`
    `invalid_batch_size`, before any connection.
  - `TC-R1-04-30 a drive server that is stopped does not stop the run`: the Given of the test
    case with `startSecondServer()` (`drive_big`) and `drive_c`. Stop the second server. First
    run: the entries in this order: `drive_a` `copied` (`processed: 1, written: 1`), `drive_b`
    `copied` (all `0`), `drive_big` `unavailable`, `drive_c` `copied` (`processed: 1, written:
1`). The run resolves. Exactly 1 `error` line: `event` `summary_drive_unavailable`, `job`
    `summary-copy`, `drive` `drive_big`. `JSON.stringify` of the log lines and of the result does
    not contain `APP_PASSWORD` or `postgres://`. No summary row of `drive_big`. Start the server.
    Second run: `drive_big` is `copied` with `processed: 3, written: 3`.
  - `TC-R1-04-31 a drive that is not ready is skipped`: state `B1`, `addUnreadyDrives`. The
    entries of `drive_c1` and `drive_f1` are `{ status: 'skipped', processed: 0, written: 0,
ignored: 0 }`. No `error` line. `drive_a` and `drive_b` are `copied`.
  - `TC-R1-04-32 the central database is not reachable`: state `B`, `F1`. A central URL with the
    app login and a free port (no listener). `run()` rejects with an error whose `code` is
    `ECONNREFUSED`. Each outbox row of `drive_a` has `processed_at` null. No log line contains
    `APP_PASSWORD` or `postgres://`.
  - `TC-R1-04-33 a failure after the central commit is safe to repeat`: state `B`, `F1`, `F2`. As
    admin in `drive_a`: a function that raises `test_fail` with `errcode` `P0001`, and the trigger
    `test_fail before update on summary_outbox for each row`. First run: it rejects with
    `SummaryJobError`, `code` `drives_failed`. `candidate_summary` has the 6 rows of `drive_a` and
    the 2 of `drive_b`. The 6 outbox rows of `drive_a` have `processed_at` null; the 2 of
    `drive_b` have it. The `error` line: `event` `summary_drive_failed`, `job` `summary-copy`,
    `drive` `drive_a`, `errorCode` `P0001`; `JSON.stringify` of it does not contain `test_fail`.
    The `info` line is before the rejection (it is in the recorded lines). `drive_a` has no new
    `audit_event` row `summary.outbox_processed`. Drop the trigger. Second run: `drive_a`
    `processed: 6, written: 0, ignored: 6`. The summary rows are unchanged (`copied_at` too). No
    new `audit_change` row of `candidate_summary`.
  - `TC-R1-04-34 the drive of a summary row comes from the database that the job reads`: state
    `B1`. The rows with `candidate_id` `cand-0001`: (`drive_a`, `1`, `A-0001`) and (`drive_b`,
    `1`, `B-0001`). Audited update of `B-0001`, `payment_state` = `refunded`. `run()`. Only
    (`drive_b`, `1`) has `payment_state` `refunded` and `version` `2`; (`drive_a`, `1`) is
    unchanged. No payload of `summary_outbox` of both drives has a key that contains `drive`.
  - `TC-R1-04-35 (copy) Bengali text, 1000 characters and SQL text are copied as they are`: the 3
    inserts of the test case. `run()`. `candidate_summary` exists and has 3 rows. `application_no`
    and `application_state` are equal to the drive values (compare in SQL with `=` on the 2
    databases' values read as text, and compare the code points in the test). `select count(*)
from candidate_summary where application_no = $1` with `আ-০০০১` gives `1`.
  - `TC-R1-04-36 an application without a candidate has no summary row`: the steps of the test
    case. First run: `drive_a` `processed: 1, written: 0, ignored: 1`; no summary row of
    `A-0009`; the outbox row has `processed_at`. Second run: `processed: 1, written: 1`; the
    summary row has `candidate_id` `cand-0009` and `version` `2`.
  - `TC-R1-04-37 the candidate of an application changes`: audited update of `A-0003`,
    `candidate_id` = `cand-0099`. `run()`. The row (`drive_a`, `3`) has `candidate_id` `cand-0099`
    and `version` `2`. No summary row of `drive_a` has `cand-0003`.
  - `TC-R1-04-05 (withAudit) prb_app marks an outbox row in withAudit and cannot change it`: state
    `B1`. In `withAudit(driveA, { ...CTX_S }, ...)`: `update summary_outbox set payload = '{}'
where id = $1` → `42501`; `update summary_outbox set processed_at = now() where id = $1`
    changes 1 row.
  - `TC-R1-04-16 (job part) the copy job copies a change with SQL`: state `B1`,
    `world.sqlWriter1()`. As `sql_writer_1`: the update of `A-0002`. `run()`. The summary row of
    `A-0002` has `payment_state` `paid` and `version` `2`.
  - `TC-R1-04-17 (job part) the summary has the last of 20 versions`: 20 audited updates at the
    same time (as Task 5). `run()`. The summary row of `A-0001` equals its drive row (`version`
    `21`).
  - `TC-R1-04-69 (copy) no personal value in the logs, the results and the summary columns`: after
    TC-R1-04-19: `JSON.stringify` of the log lines and of the result does not contain
    `APP_PASSWORD`, `postgres://`, `A-000` or `cand-000`. Each payload of `summary_outbox` has
    exactly the 8 keys. The columns of `candidate_summary` are exactly the 10 names of "Central
    file" (no column for the name, the date of birth, the Aadhaar number, the mobile number or
    the email).
  - `summary-boundaries.test.ts` (repo test): `TC-R1-04-64 no file outside packages/summary/src
uses the summaries`: each file of `apps/*/src` and `packages/*/src` that is not a test file
    (`.test.ts`) and is not in `packages/summary/src`: its text does not contain
    `candidate_summary` or `drive_statistic`. 1 or more files of `packages/summary/src` contain
    `candidate_summary`. The allow list `READ_ONLY_FILES` is an empty array with the comment:
    "R1-23 and R1-24 add their read-only files. Never a file of the rule engine, the application,
    payment, edit or verification code." R1-04 has no reader function (plan change P15).
- [ ] **Step 2: Run** `pnpm --filter @prb/summary test` and `pnpm --filter @prb/repo-tests test`.
      Expected: FAIL: `runSummaryCopy` is not exported, and no file of `packages/summary/src`
      contains `candidate_summary`. Commit: `git commit -m "test(red): TC-R1-04-05, -16, -17,
-19..37, -64, -69 (copy job)"`.
- [ ] **Step 3: Implement** `tables.ts` (the fixed statements of the copy), `drives.ts` and
      `jobs/copy.ts`.
- [ ] **Step 4: Run** the 2 commands. Expected: PASS. Coverage of `@prb/summary` is 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(summary): copy job from the outbox to candidate_summary"`

---

### Task 8: The drive statistics job

**Files:**

- Create: `packages/summary/src/jobs/statistics.ts`, `packages/summary/test/statistics.test.ts`
- Modify: `packages/summary/src/tables.ts`, `packages/summary/src/index.ts`

**Interfaces:**

- Consumes: `forEachDrive`, `SummaryJobDeps`, `SummaryHooks` (Task 7); `GROUPS`, `SQL_USER_1`,
  `world.sqlUser1()`, `world.guardOff(database, fn)` (`@prb/test-world`).
- Produces:

```ts
export interface DriveStatisticsEntry {
  drive: string;
  status: 'calculated' | 'skipped' | 'unavailable' | 'failed';
  applications: number;
  groups: number;
  inserted: number;
  updated: number;
  deleted: number;
}
export function runDriveStatistics(
  deps: SummaryJobDeps,
): Promise<{ entries: DriveStatisticsEntry[] }>;
// statistics.ts, not exported from the package: the rebuild uses it (Task 9)
export function calculateDriveStatistics(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  options: { actorId: SummaryJobName; hooks?: SummaryHooks },
): Promise<Omit<DriveStatisticsEntry, 'drive' | 'status'>>;
```

The behaviour is in "The algorithms of the jobs" (Statistics). The `info` line has `event`
`drive_statistics_run`.

- [ ] **Step 1: Write the failing tests** in `statistics.test.ts` (`run()` = `runDriveStatistics`).
      `statisticRows(drive)` reads the 6 group columns and `application_count` of a drive.
  - `TC-R1-04-39 the statistics come from the drive databases and are audited`: state `B`, `F1`,
    `F2`; no copy run (`candidate_summary` has 0 rows). The entries: `drive_a` `{ status:
'calculated', applications: 6, groups: 4, inserted: 4, updated: 0, deleted: 0 }`; `drive_b`
    `{ applications: 2, groups: 1, inserted: 1, updated: 0, deleted: 0 }`. `drive_statistic` is
    exactly: `drive_a` `G1` `3`, `G2` `1`, `G3` `1`, `G4` `1`; `drive_b` `GB` `2`.
    `drive_statistic_run`: `drive_a` (`6`, `4`), `drive_b` (`2`, `1`), each `calculated_at`
    between the start and the end of the run (database clock). `prb_central`: 2 new `audit_event`
    rows with `action` `drive_statistics.calculate`, `actor_id` `drive-statistics`, `actor_role`
    `system`, `object_id` `drive_a` and `drive_b`; 5 new `audit_change` rows `drive_statistic`
    `INSERT` and 2 `drive_statistic_run` `INSERT`. 1 `info` line, `event` `drive_statistics_run`.
    The drive databases have no new audit row.
  - `TC-R1-04-40 a change between 2 runs`: after TC-R1-04-39, the 3 audited changes of the test
    case. `drive_a`: `applications: 7, groups: 4, inserted: 2, updated: 1, deleted: 2`. The rows
    of `drive_a` are exactly the 4 of the test case. New `audit_change` rows: `drive_statistic` 2
    `INSERT`, 1 `UPDATE` (`application_count` `3` to `4`), 2 `DELETE`; `drive_statistic_run` 1
    `UPDATE` for `drive_a`. The rows of `drive_b` are unchanged.
  - `TC-R1-04-41 a run with no change`: after TC-R1-04-39; record the rows and `auditCounts`.
    `run()`. The rows of `drive_statistic` are the recorded rows. For each drive: `inserted: 0,
updated: 0, deleted: 0`; 1 new `audit_event` row; exactly 1 new `audit_change` row,
    `drive_statistic_run` `UPDATE`, whose `old_row` and `new_row` differ only in `calculated_at`.
  - `TC-R1-04-42 spelling variants and null are different groups`: the 8 inserts of the test
    case. 6 rows of `drive_a`, with `district` exactly as stored (compare the code points) and the
    counts `2`, `1`, `1`, `1`, `2`, `1`. The sum of `application_count` is `8` =
    `drive_statistic_run.application_count`.
  - `TC-R1-04-43 a drive with no application; the last application of a group goes` (2 tests):
    state `B`: `drive_b` has no `drive_statistic` row, and its run row has `0` and `0`. After
    TC-R1-04-39 and the audited delete of `B-0001` and `B-0002`: the row of `GB` is deleted (1
    `audit_change` `DELETE`), and the run row of `drive_b` has `0` and `0`.
  - `TC-R1-04-44 a drive server that is stopped keeps its old statistics`: the Given of the test
    case. The entry of `drive_big` is `unavailable`. Its `drive_statistic` row and its run row
    (`calculated_at` `t1`) are unchanged. `prb_central` has no new audit row with `object_id`
    `drive_big`. The other entries are `calculated`. Exactly 1 `error` line: `event`
    `summary_drive_unavailable`, `job` `drive-statistics`, `drive` `drive_big`. The run resolves.
    (`TC-R1-04-69`: the lines and the result have no `APP_PASSWORD`, no `postgres://`.)
  - `TC-R1-04-45 a drive that is not ready is skipped`: `addUnreadyDrives`. The entries of
    `drive_c1` and `drive_f1` are `skipped`. They have no row in the 2 tables. No `error` line.
  - `TC-R1-04-46 each run has 1 snapshot while candidates write`: state `B`, `F1`. 20 sessions
    make the audited inserts `A-2001` to `A-2020` (values of `G1`) with random waits of 0 to 500
    ms, while the test runs the job 5 times, one after the other. After each run: the sum of
    `application_count` of `drive_a` = its `drive_statistic_run.application_count`. Then 1 more
    run: `application_count` `26`, and `G1` has `23`.
  - `TC-R1-04-47 an insert does not wait for another insert, for a row lock or for the statistics
run`: state `B`, `F1`. Session H: the audited update of `A-0001` (`payment_state` = `failed`),
    not committed. A statistics run that waits in `hooks.afterDriveRead` for `drive_a`. 50
    `prb_app` clients, each with `set lock_timeout = '1s'`, make the audited inserts `A-3001` to
    `A-3050` (`Promise.all`). No call rejects (no SQLSTATE `55P03`). 50 new outbox rows. Then H
    commits, the signal is released, and the run resolves.
  - `TC-R1-04-49 2 statistics runs at the same time`: state `B`, `F1`, `F2`.
    `Promise.all([run(), run()])`: both resolve (no `23505`, `40P01`, `40001`). The rows of the 2
    tables are as in TC-R1-04-39 (no group has 2 rows).
  - `TC-R1-04-50 1,000,000 applications in less than 30 s`: state `B`. With `world.guardOff` on
    `drive_a`: 1 `insert ... select ... from generate_series(1, 1000000) g` with `application_no`
    `'L-' || g`, `name` `'Load'`, `state` `'submitted'`, `stage` `'application'`, `district`
    `'D' || (g % 500)` (500 groups of 2000 rows). `run()` ends in less than 30 000 ms.
    `drive_statistic` of `drive_a` has 500 rows, each with `application_count` `2000`. The run row
    has `application_count` `1000000`. Test timeout 300 s.
  - `TC-R1-04-07 prb_read has no right on the summary tables`: state `B1`, 1 `run()`,
    `world.sqlUser1()`. As `sql_user_1`: select from `candidate_summary`, `drive_statistic`,
    `drive_statistic_run` (in `prb_central`) and `summary_outbox` (in `drive_a`): each fails with
    `42501`. `select application_no from v_application order by application_no` gives the 6 rows
    of `F1`. Each of the 7 privileges is false for `prb_read` on each of the 4 tables.
- [ ] **Step 2: Run** `pnpm --filter @prb/summary test`. Expected: FAIL, `runDriveStatistics` is
      not exported. Commit: `git commit -m "test(red): TC-R1-04-07, -39..47, -49, -50 (statistics job)"`.
- [ ] **Step 3: Implement** `jobs/statistics.ts` and its fixed statements in `tables.ts`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(summary): drive statistics job"`

---

### Task 9: The rebuild job

**Files:**

- Create: `packages/summary/src/jobs/rebuild.ts`, `packages/summary/test/rebuild.test.ts`
- Modify: `packages/summary/src/tables.ts`, `packages/summary/src/index.ts`

**Interfaces:**

- Consumes: `forEachDrive`, `calculateDriveStatistics`, `DRIVE_CODE_PATTERN`,
  `runSummaryCopy`, `runDriveStatistics`; `world.stateP()`, `migrateCentral`, `migrateAllDrives`
  (tests).
- Produces:

```ts
export interface SummaryRebuildEntry {
  drive: string;
  status: 'rebuilt' | 'skipped' | 'unavailable' | 'failed';
  read: number; // application rows read
  written: number; // summary rows inserted or updated
  unchanged: number; // the summary row was equal
  newer: number; // the summary row has a higher version: no write
  skipped: number; // no candidate, or summary_version 0
}
export function runSummaryRebuild(
  deps: SummaryJobDeps,
  options?: { driveCode?: string },
): Promise<{ entries: SummaryRebuildEntry[] }>;
```

With `driveCode`: a value that does not match `DRIVE_CODE_PATTERN` → `SummaryError(
'invalid_drive_code')` before any connection; no row in `drive_database` → `drive_not_found`; a
state that is not `ready` → `drive_not_ready`. These 3 errors come before any write. Else the
result has 1 entry. Without `driveCode`: each drive (a drive that is not `ready` is `skipped`). The
behaviour is in "The algorithms of the jobs" (Rebuild). The `info` line has `event`
`summary_rebuild_run`.

- [ ] **Step 1: Write the failing tests** in `rebuild.test.ts` (`rebuild(options?)` =
      `runSummaryRebuild`).
  - `TC-R1-04-51 the rebuild makes all summaries from the drive databases`: state `B`, `F1`, `F2`,
    no copy run. `rebuild()`: `drive_a` `{ status: 'rebuilt', read: 6, written: 6, unchanged: 0,
newer: 0, skipped: 0 }`; `drive_b` `{ read: 2, written: 2 }`. Each summary row equals its
    drive row. The 8 outbox rows have `processed_at` null. Then `runSummaryCopy`: `processed: 6,
written: 0, ignored: 6` and `processed: 2, written: 0, ignored: 2`, and no new `audit_change`
    row of `candidate_summary`.
  - `TC-R1-04-52 the rebuild gives the same rows as the copy`: state `B`. A generator with the
    seed `42` (a small local linear congruential generator, not `Math.random`) makes 30 audited
    inserts `A-4001` to `A-4030` and 120 audited updates of `state`, `stage`, `payment_state` or
    `candidate_id` (new values `cand-4101` and up), each with 1 of 4 fixed statements. Copy.
    Record the rows of `drive_a` without `copied_at`. As admin, delete them. `rebuild({
driveCode: 'drive_a' })`. The rows without `copied_at` equal the recorded rows.
  - `TC-R1-04-53 the rebuild repairs a false summary, and is audited`: the Given of the test case
    (admin changes with `world.guardOff` on `prb_central`, so that they write no audit row).
    Record `auditCounts` and `to_jsonb` of each `application` row. `rebuild()`: `drive_a` `read:
6, written: 3, unchanged: 3, newer: 0, skipped: 0`; `drive_b` `read: 2, written: 0, unchanged:
2`. Each summary row equals its drive row. The 3 other rows of `drive_a` are unchanged
    (`copied_at` too). `prb_central`: 1 new `audit_event` row for each drive with `action`
    `summary.rebuild`, `actor_id` `summary-rebuild`, `new_value` `{ read: 6, written: 3,
unchanged: 3, newer: 0, skipped: 0 }` and `{ read: 2, written: 0, unchanged: 2, newer: 0,
skipped: 0 }`; 3 new `audit_change` rows of `candidate_summary` (2 `UPDATE` with the false
    value in `old_row`, 1 `INSERT`). The drive databases have no new audit row, and the
    `application` rows are the recorded rows. Then `runDriveStatistics`: the 2 tables are as in
    TC-R1-04-39.
  - `TC-R1-04-54 the rebuild does not lower a version`: as admin, `version` = `9` and
    `payment_state` = `x` on the row of `A-0001`. `rebuild()`. The row is unchanged. `drive_a` has
    `newer: 1, written: 0`.
  - `TC-R1-04-55 the rebuild is safe while the copy runs`: state `B1`. Start `rebuild({
driveCode: 'drive_a' })` with `hooks.afterDriveRead` that waits. Audited update of `A-0002` to
    version 2. `runSummaryCopy`. Release. The rebuild resolves. The row of `A-0002` has `version`
    `2` and `payment_state` `paid`. `drive_a` has `newer: 1`. No `audit_change` row of
    `candidate_summary` has `new_row.version` lower than `old_row.version`.
  - `TC-R1-04-56 rebuild, copy and updates at the same time`: state `B`; 200 applications `A-1001`
    to `A-1200`, copied. `Promise.all` of: `rebuild()`, `runSummaryCopy`, and 10 sessions that
    each make 20 audited updates of `payment_state` of applications chosen by a generator with
    the seed `7`. No promise rejects. Then 1 more copy run. Each summary row of `drive_a` equals
    its drive row. No `audit_change` row of `candidate_summary` has `new_row.version` lower than
    `old_row.version`. Timeout 300 s.
  - `TC-R1-04-57 the rebuild of 1 drive, and the bad drive codes`: state `B1`,
    `addUnreadyDrives`; as admin, `payment_state` = `x` on the row of `B-0002`. `rebuild({
driveCode: 'drive_a' })` returns exactly 1 entry, `drive_a`. The row of `B-0002` still has `x`.
    Record `auditCounts` and all rows of the 3 central tables. Then (`it.each`): `drive_zz` →
    `SummaryError` `drive_not_found`; `''`, `Drive_A`, `drive_a; drop table candidate_summary`,
    `ড্রাইভ` → `invalid_drive_code`; `drive_c1` → `drive_not_ready`. After each: the recorded rows
    and `auditCounts` of `prb_central` are the same, and `to_regclass(
'public.candidate_summary')` is not null.
  - `TC-R1-04-58 a drive server that is stopped`: the Given of the test case. `rebuild()`: the
    entry of `drive_big` is `unavailable`; its 3 summary rows are unchanged; the other entries are
    `rebuilt`; exactly 1 `error` line: `event` `summary_drive_unavailable`, `job`
    `summary-rebuild`, `drive` `drive_big`; the run resolves. `rebuild({ driveCode: 'drive_big'
})` returns 1 entry, `unavailable`. (`TC-R1-04-69`: no `APP_PASSWORD`, no `postgres://`.)
  - `TC-R1-04-59 2 rebuild runs change no summary row`: state `B1`; record `auditCounts`. Each of
    the 2 runs: `drive_a` `written: 0, unchanged: 6`; `drive_b` `written: 0, unchanged: 2`. No new
    `audit_change` row with `table_name` `candidate_summary`. Each run writes exactly 2
    `audit_event` rows with `action` `summary.rebuild` (1 for each drive). The statistics part of
    the rebuild writes its own rows (`action` `drive_statistics.calculate`, `actor_id`
    `summary-rebuild`): the test counts them apart (plan change P6): the first run 5
    `drive_statistic` `INSERT` and 2 `drive_statistic_run` `INSERT`; the second run only 2
    `drive_statistic_run` `UPDATE`.
  - `TC-R1-04-60 the batch boundary` (2 tests): 1001 applications, empty summary: `rebuild({
driveCode: 'drive_a' })` → `read: 1001, written: 1001`; 1001 summary rows; 2 new `audit_event`
    rows `summary.rebuild` with `new_value.read` `1000` and `1`. Exactly 1000 applications: 1
    `audit_event` row `summary.rebuild`.
  - `TC-R1-04-61 the rebuild makes the drive statistics again`: state `B1`, 1
    `runDriveStatistics`. As admin: delete the `drive_statistic` rows of `drive_a`; set
    `application_count` = `99` on the row of `GB`. `rebuild()`. The 2 tables are as in
    TC-R1-04-39.
  - `TC-R1-04-63 no job changes an application`: state `B`, `F1`, `F2`; record `to_jsonb` of each
    `application` row and `auditCounts`. Run the copy, the statistics and the rebuild. The
    `application` rows are the recorded rows. In each drive database, each new `audit_change` row
    with `actor_id` `summary-copy`, `drive-statistics` or `summary-rebuild` has `table_name`
    `summary_outbox` and `operation` `UPDATE`, and its `old_row` and `new_row` differ only in
    `processed_at`. No new `audit_change` row with `table_name` `application` has such an
    `actor_id`.
  - `TC-R1-04-04 (rebuild) a row from before R1-04 is skipped`: `world.stateP()`; the row `A-0001`
    (`name` `Rahim Sk`) in `drive_a` through `change`; `migrateCentral({ url: world.migratorUrl
})` and `migrateAllDrives({ url: world.migratorUrl })` (read the exact options in
    `packages/db/src/migrate-drives.ts`). `rebuild()`: the entry of `drive_a` has `read: 1,
written: 0, skipped: 1`. `candidate_summary` has 0 rows.
  - `TC-R1-04-35 (rebuild) the rebuild after the copy changes nothing`: the 3 inserts of
    TC-R1-04-35, copy, `rebuild()`: `drive_a` has `written: 0, unchanged: 3`. `candidate_summary`
    exists and has 3 rows.
- [ ] **Step 2: Run** `pnpm --filter @prb/summary test`. Expected: FAIL, `runSummaryRebuild` is
      not exported. Commit: `git commit -m "test(red): TC-R1-04-04, -35, -51..61, -63 (rebuild job)"`.
- [ ] **Step 3: Implement** `jobs/rebuild.ts` and its fixed statements in `tables.ts`.
- [ ] **Step 4: Run** `pnpm --filter @prb/summary test` and `pnpm --filter @prb/repo-tests test`.
      Expected: PASS. Coverage of `@prb/summary` is 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(summary): rebuild job for the summaries and the statistics"`

---

### Task 10: The worker: settings, 3 queues, 2 schedulers

**Files:**

- Create: `apps/worker/src/processors/summary.processor.ts`,
  `apps/worker/src/processors/clean-error.ts`, `apps/worker/test/summary-jobs.test.ts`
- Modify: `apps/worker/src/config.ts`, `apps/worker/src/queues.ts`, `apps/worker/src/worker.ts`,
  `apps/worker/src/processors/audit.processor.ts` (imports `cleanError` from `clean-error.ts`; no
  change of behaviour), `apps/worker/package.json` (dependency `@prb/summary`), `pnpm-lock.yaml`,
  `apps/worker/test/config.test.ts`, and each test that makes a `WorkerConfig` object or counts
  the queues (`system.test.ts`, `main.test.ts`, `audit-jobs.test.ts`)

**Interfaces:**

- Consumes: `startWorker(config: WorkerConfig, options?: WorkerOptions): Promise<RunningWorker>`,
  `QUEUES`, `AUDIT_JOBS`, `createAuditProcessor(deps, jobs)`, `loadWorkerConfig(env)`,
  `LogCapture` (`apps/worker/test/log-capture.ts`); the 3 job functions,
  `loadSummaryJobsConfig`, `parseRebuildJobData`, `SummaryHooks` (`@prb/summary`).
- Produces:

```ts
// config.ts
export type WorkerConfig = AppConfig & { audit: AuditJobsConfig; summary: SummaryJobsConfig };
// loadWorkerConfig: 1 ConfigError with the variables of loadConfig, loadAuditJobsConfig and
// loadSummaryJobsConfig, in this order.

// queues.ts
export const QUEUES = {
  system: 'system', audit: 'audit', auditLink: 'audit-link',
  summaryCopy: 'summary-copy', driveStatistics: 'drive-statistics', summaryRebuild: 'summary-rebuild',
} as const;
export const SUMMARY_JOBS = {
  copy: 'summary-copy', statistics: 'drive-statistics', rebuild: 'summary-rebuild',
} as const;

// worker.ts, WorkerOptions: 1 more test option
summaryHooks?: SummaryHooks;

// processors/clean-error.ts (moved from audit.processor.ts, the same code)
export function cleanError(error: unknown): Error;

// processors/summary.processor.ts
export interface SummaryProcessorDeps { config: WorkerConfig; logger: AuditLogger; hooks?: SummaryHooks | undefined; }
// `jobs`: the names of the jobs of the queue of this processor. Another name: Error('unknown_job').
export function createSummaryProcessor(
  deps: SummaryProcessorDeps, jobs: readonly string[],
): (job: Job) => Promise<unknown>;
```

`startWorker` makes 3 more BullMQ workers, each with `concurrency: 1`: the queue `summary-copy`
with the job `summary-copy`, the queue `drive-statistics` with the job `drive-statistics`, the
queue `summary-rebuild` with the job `summary-rebuild`. The processor gives
`config.centralDatabaseUrl`, the logger, `config.summary.batchSize` and the hooks to the job
function. The rebuild job gives `parseRebuildJobData(job.data)` as the option. The job result is the
return value of the job function. An error of a job function is thrown again through `cleanError`
(the message is the code). With `schedule` not `false`, `startWorker` also calls
`upsertJobScheduler('summary-copy', { every: config.summary.copyIntervalSeconds * 1000 }, ...)` on
the queue `summary-copy` and `upsertJobScheduler('drive-statistics', { every: 60_000 }, ...)` on
the queue `drive-statistics`. The scheduler IDs are the job names, so 2 workers make each scheduler
1 time. The queue `summary-rebuild` gets no scheduler. The template options of the 2 schedulers:
`attempts: 1` (the next run of the scheduler is the retry), `removeOnComplete: { count: 1000 }`,
`removeOnFail: { count: 5000 }`. Each of the 3 workers logs a failed job with `event:
'summary_job_failed'`, `job`, `attempt` and `errorFields(error)`. `close()` closes the 3 workers
and the 3 queues too.

- [ ] **Step 1: Write the failing tests.**
  - `config.test.ts` (unit, the environment of TC-R1-03-80 with valid values):
    - `TC-R1-04-65 the summary settings of the worker`: the same values and results as the 2
      tests of Task 6, through `loadWorkerConfig(env).summary`. Both bad (`'0'` and `'0'`):
      `variables` has exactly the 2 names. A bad `AUDIT_RETENTION_DAYS` with a bad
      `SUMMARY_BATCH_SIZE`: `variables` is `['AUDIT_RETENTION_DAYS', 'SUMMARY_BATCH_SIZE']`.
  - `summary-jobs.test.ts` (Redis from `startRedis()`, `startAuditWorld()`, a new BullMQ prefix
    for each test, `LogCapture` as the log stream, fake audit S3 settings; the tests that count
    rows start the workers with `schedule: false` and add each job by hand, as
    `audit-jobs.test.ts` does):
    - `TC-R1-04-66 the schedulers and the concurrency of the 3 queues`: default settings and the
      default schedule. `getJobSchedulers()` of the queue `summary-copy`: exactly 1, key
      `summary-copy`, `every` `5000`. Queue `drive-statistics`: exactly 1, key `drive-statistics`,
      `every` `60000`. Queue `summary-rebuild`: none. Each queue has concurrency 1: check it as
      TC-R1-03-66 does in `audit-jobs.test.ts`. Other test: `SUMMARY_COPY_INTERVAL_SECONDS=1` →
      `every` `1000`. Other test: 2 workers with the same Redis and prefix → each queue still has
      exactly 1 scheduler.
    - `TC-R1-04-38 a change is in the summary within 15 s`: state `B1`, the default schedule, the
      real clock. Audited update of `A-0002`, `payment_state` = `paid`. Read the summary row each
      500 ms. Within 15 000 ms of the commit it has `payment_state` `paid` and `version` `2`.
    - `TC-R1-04-27 (worker) 2 workers copy at the same time`: the Given of TC-R1-04-27 with 2
      workers on the same Redis and prefix; add 2 `summary-copy` jobs. Both complete. The sum of
      `processed` of the 2 results is `1000` for `drive_a` and `100` for `drive_b`. Each outbox
      row has `processed_at`. 300 summary rows, each equal to its drive row. Timeout 300 s.
    - `TC-R1-04-33 (worker) a failed copy job has a clean reason, and a later job completes`: the
      test trigger of TC-R1-04-33. Add 1 `summary-copy` job: it fails; `failedReason` is exactly
      `drives_failed`. Drop the trigger. Add 1 more job: it completes, and the outbox rows of
      `drive_a` have `processed_at`. 1 log line with `event` `summary_job_failed`.
    - `TC-R1-04-49 (worker) 2 workers calculate at the same time`: state `B`, `F1`, `F2`; 2
      workers; add 2 `drive-statistics` jobs. Both complete. The 2 tables are as in TC-R1-04-39.
    - `TC-R1-04-62 the rebuild job on demand, and its job data`: state `B1`. The queue
      `summary-rebuild` has no scheduler. Data `{}`: the job completes; its result has 1 entry
      for each drive. `{ driveCode: 'drive_a' }`: 1 entry. `{ driveCode: 'x; drop' }`: the job
      fails with `failedReason` `invalid_drive_code`. `{ driveCode: 'drive_a', extra: 1 }`:
      `failedReason` `invalid_job_data`. `candidate_summary` exists.
    - `TC-R1-04-62 a long rebuild does not stop the copy or the statistics`: the default
      schedule; `summaryHooks.afterDriveRead` waits 20 s for the job `summary-rebuild` only. Add
      the rebuild job. During the wait: audited update of `A-0002` (`payment_state` = `paid`).
      Within 15 000 ms of the update, the summary row of `A-0002` has `version` `2`, and 1
      `drive-statistics` job is completed, while the rebuild job is still active
      (`job.getState()` is `active`). Timeout 90 s.
    - `TC-R1-04-67 the jobs connect only as prb_app`: state `B1` with 1 unprocessed outbox row.
      While the 3 jobs run, read `pg_stat_activity` each 50 ms as admin: the rows with `datname`
      not null, `datname <> world.containerDatabase`, and a `pid` that is not the pid of the test
      sessions. The 3 jobs complete. Each such session has `usename` `prb_app`.
      `JSON.stringify(config)` contains `APP_PASSWORD` only in `centralDatabaseUrl`, and no
      `prb_migrator`, `prb_owner`, `prb_read` or admin user name. After the jobs,
      `pg_stat_activity` has no `prb_app` session (poll up to 5 s).
    - `TC-R1-04-68 a wrong job fails with unknown_job, and no failed job shows a secret`: add the
      job `summary-copy` to the queue `drive-statistics`, and a job `x` to each of the 3 queues:
      each `failedReason` is exactly `unknown_job`. For these jobs and the failed jobs of
      TC-R1-04-33 (worker) and TC-R1-04-62 (made again in this test): no `failedReason` and no
      `stacktrace` entry contains `postgres://`, `APP_PASSWORD` or `world.host`.
    - `TC-R1-04-69 (worker) the job results and the log lines have no personal value`: after 1
      job of each kind in state `B` with `F1` and `F2`: `JSON.stringify` of the 3 `returnvalue`
      objects and of the log lines does not contain `APP_PASSWORD`, `postgres://`, `A-000` or
      `cand-000`.
  - Change `system.test.ts`, `main.test.ts` and `audit-jobs.test.ts`: each `WorkerConfig` object
    gets `summary: { copyIntervalSeconds: 5, batchSize: 1000 }`. A test that expects an exact list
    of queues or schedulers of the worker gets the new names. The names and the other assertions
    of the R1-01 and R1-03 tests stay.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter worker test`. Expected: FAIL:
      `loadWorkerConfig(env).summary` is undefined, and `QUEUES.summaryCopy` is undefined. Commit:
      `git commit -m "test(red): TC-R1-04-27, -33, -38, -49, -62, -65..69 (worker)"`.
- [ ] **Step 3: Implement** the config, the queue names, `clean-error.ts`,
      `summary.processor.ts` and the 3 workers and 2 schedulers in `startWorker`.
- [ ] **Step 4: Run** `pnpm --filter worker test`. Expected: PASS. Coverage of `worker` is 80 % or
      more.
- [ ] **Step 5: Commit.** `git commit -m "feat(worker): summary copy, drive statistics and rebuild queues"`

---

### Task 11: Settings file and documents

**Files:**

- Modify: `.env.example`, `README.md`, `packages/repo-tests/src/env-example.test.ts`

- [ ] **Step 1: Write the failing test.** In `env-example.test.ts`, add
      `TC-R1-04-65 .env.example has the summary settings`: the text of `.env.example` has the 2
      lines `# SUMMARY_COPY_INTERVAL_SECONDS=5` and `# SUMMARY_BATCH_SIZE=1000` (as the 2 optional
      audit settings). `loadSummaryJobsConfig(parsed)` returns `{ copyIntervalSeconds: 5,
batchSize: 1000 }`.
- [ ] **Step 2: Run** `pnpm --filter @prb/repo-tests test`. Expected: FAIL, the 2 lines are not in
      the file. Commit: `git commit -m "test(red): TC-R1-04-65 (.env.example)"`.
- [ ] **Step 3: Write `.env.example`:** after the audit settings, the comment "The summaries
      (R1-04). The worker uses these settings." and the 2 commented lines with their ranges (1 to
      60; 1 to 10000).
- [ ] **Step 4: Write the README.** In "Layout": the package `packages/summary`. In "Settings":
      the 2 settings with range and default. A new section "Candidate summary and drive
      statistics" before "Database operations (runbook)". It tells:
  - the 4 tables and what writes them; rule 1 (the drive database is the master copy; no decision
    reads the summary; TC-R1-04-64 guards it);
  - the 2 triggers on `application`, the 5 summary columns, and that code never sets
    `summary_version` or `changed_at`;
  - the 3 jobs, their queues and times; that the copy can be some seconds late;
  - the audit rows of each job (the table "Values": actions and `new_value`);
  - the log events and what to do: `summary_drive_unavailable` (the drive server does not
    answer; the next run tries again), `summary_drive_failed` (read `errorCode`; the outbox rows
    stay and the next run tries again), `summary_job_failed`;
  - the operation "rebuild": when to use it (a summary row is wrong or missing, after a repair
    of a drive database), that it never lowers a version and never deletes a row, that it also
    calculates the statistics, and that it is safe while the copy runs. R1-04 has no command and
    no screen to start it (open point O12): until the owner decides, a developer adds the job
    `summary-rebuild` to the queue `summary-rebuild` with the data `{}` or `{ "driveCode":
"<code>" }`;
  - the open points that operations must know: the outbox has no clean-up (O3); a dev database
    that was migrated on this branch before the merge must be made again (the file
    `0003_outbox_summary.sql` grew during the item).
- [ ] **Step 5: Run** `pnpm test && pnpm lint && pnpm typecheck && pnpm format:check`. Expected:
      PASS. Commit: `git commit -m "docs: summary settings, jobs and the rebuild operation"`.

---

### Task 12: Item gate and pull request

- [ ] **Step 1: Check the test cases.** For each ID from `TC-R1-04-01` to `TC-R1-04-71`, run
      `grep -rn "TC-R1-04-<nn> " packages apps --include=*.test.ts`. Expected: 1 or more tests
      for each of the 71 IDs. `grep -rnE "\.skip|\.only|\.todo|eslint-disable|nosemgrep" packages
apps --include=*.ts` gives no line of this item.
- [ ] **Step 2: Check the TDD order.** `git log --oneline main..HEAD`: for each of Tasks 1 and 3 to
      11, the `test(red)` commit is before the code commit. Task 2 has 1 test support commit.
- [ ] **Step 3: Check the coverage.** `pnpm test`: line coverage of `@prb/db`, `@prb/audit`,
      `@prb/summary`, `@prb/test-world` and `worker` is 80 % or more.
- [ ] **Step 4: Run the item gate.** `item-gate` with
      `{ itemId: 'R1-04', base: 'main', specSections: ['§6.4', '§6.1', '§6.3', '§14', '§16'] }`.
      Repair each confirmed "important" finding with a failing test first. Run it again until
      `passed: true`.
- [ ] **Step 5: Pull request.** Fill in the template. Add the gate result and the section "Design
      conflicts and plan changes" with the answers that exist then. Give the changes of the
      test-case texts (P3, P4, P5, P6, P7, P15) to the `test-designer` agent. Set R1-04 to
      `review` in `ROADMAP.md`.
- [ ] **Step 6: After the owner approves and merges:** R1-04 → `done` with the pull request link.

---

## Design conflicts and plan changes

The owner has accepted nothing in this section. Each point is open until the owner answers.

### Design conflicts

**D1. §6.4 "Candidate summary": 5 values of the summary row are not built.**

- Design section: §6.4, the list of the summary row.
- Decision: the row holds "the result of each stage that is published; the roll number, the
  admit-card state and the file key of the admit PDF; the next action for the candidate".
- Problem: release 1 has no stage after the application, no admit card and no result. No item
  before R1-04 gives these values. The test-case file has no test case for them (question Q5).
- Proposal: R1-04 adds no column for them. R1-23 adds the next action. Each later item that makes
  a value adds its column, its payload key and its test. The payload check
  (`summary_outbox_payload_check`) has exactly 8 keys: a later item changes the check, the trigger
  function and `parseSummaryPayload` together, in a new migration file.

**D2. §6.4 rule 2 "A change in a drive database writes an 'outbox' row": a delete writes none.**

- Design section: §6.4 rule 2.
- Problem: the design does not say if an application can be deleted (question Q6). TC-R1-02-54
  deletes a row as `prb_app`.
- Proposal: no outbox row for a `DELETE`, no delete of a summary row by the copy or the rebuild,
  `prb_app` has no `DELETE` on `candidate_summary`. After a delete of an application, its summary
  row stays until the owner decides.

No other decision of the design is changed. Rule 1, rule 3, rule 4 and rule 5 are met as written.

### Open points for the owner (the questions of the test-case file and the lead agent rulings)

| No. | Point                                                                                                                                                                                                                                          | What the plan uses                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | Q1: who adds `candidate_id`, `state`, `stage`, `district` to `application`, and who sets the allowed values. Lead agent ruling 1: use the names and values of the test-case notes.                                                             | R1-04 adds them as text columns that allow null, with no list of values. All names and values of the notes, except P3 to P5.                                                    |
| O2  | Q2: a trigger or the application code writes the outbox row. Lead agent rulings 1 and 2: the trigger option, and the R1-03 tests that count `audit_change` rows change in the task that adds the trigger.                                      | 2 triggers on `application`. Task 5 changes the R1-03 tests (table in Task 5).                                                                                                  |
| O3  | Q3: what happens to the processed outbox rows.                                                                                                                                                                                                 | No clean-up. The table grows by 1 row for each change of a summary value.                                                                                                       |
| O4  | Q4: the audit volume of the derived tables (about 3 audit rows for each change of an application, and the statistics rows each minute). Lead agent ruling 3: each data table gets the R1-03 triggers.                                          | All 4 tables have the triggers. The jobs write only the rows that change. 1 `audit_event` row for each batch.                                                                   |
| O5  | Q5: see D1.                                                                                                                                                                                                                                    | No column.                                                                                                                                                                      |
| O6  | Q6: see D2.                                                                                                                                                                                                                                    | L6: a delete writes an outbox row with `deleted` true. No job deletes a summary row.                                                                                            |
| O7  | Q7: a drive database restored from a backup has lower versions than the summary.                                                                                                                                                               | The rebuild never lowers a version (`newer`). No "replace" mode.                                                                                                                |
| O8  | Q8: the statistic dimensions.                                                                                                                                                                                                                  | `caste`, `gender`, `district`, `post`, `state`, for each `stage`. No payment state.                                                                                             |
| O9  | Q9: rights of `prb_read`. Also new: the flat view `v_application` shows each column of `application`, so `prb_read` now sees `candidate_id`, `state`, `stage`, `district`, `summary_version` and `changed_at` of each drive it can connect to. | No right for `prb_read` on the 4 tables. The view is not changed (R1-02 behaviour).                                                                                             |
| O10 | Q10: the largest copy lag and the largest drive for a statistics run of 1 minute.                                                                                                                                                              | Copy each 5 s (1 to 60), 15 s in the test; 1,000,000 applications in less than 30 s.                                                                                            |
| O11 | Q11: an application with no candidate.                                                                                                                                                                                                         | No summary row: `ignored` in the copy, `skipped` in the rebuild.                                                                                                                |
| O12 | Q12: who starts a rebuild and how; must the start have a reason (§14.1).                                                                                                                                                                       | Only a worker job on demand. No endpoint, no command. The README says this (Task 11).                                                                                           |
| O13 | Q13: 1 application for each candidate in a drive.                                                                                                                                                                                              | The unique constraint `application_candidate_id_key`.                                                                                                                           |
| O14 | Lead agent ruling 3: new files `0003_outbox_summary.sql`, explicit grants, least privilege.                                                                                                                                                    | The SQL of "Values".                                                                                                                                                            |
| O15 | Lead agent ruling 4: no secret and no hash in a new column.                                                                                                                                                                                    | True for each new column. `candidate_id` and `application_no` are identifiers, and they go into the write-once audit copies.                                                    |
| O16 | Lead agent ruling 5: the job connections as the R1-03 jobs; `@prb/summary` depends on `@prb/audit`, not on `@prb/db`.                                                                                                                          | `openAuditDatabases`. Each run opens and closes its pools: with a copy each 5 s, each drive gets a new connection each 5 s. R1-34 (load test) must measure it behind PgBouncer. |
| O17 | Lead agent ruling 6: 3 queues with concurrency 1 and schedulers with fixed IDs.                                                                                                                                                                | Task 10. The scheduled jobs have `attempts: 1` (P13).                                                                                                                           |
| O18 | Lead agent rulings 7 to 9: the test rules, the TDD order, no new external dependency.                                                                                                                                                          | Global Constraints. No new external dependency.                                                                                                                                 |

### Plan changes (the lead agent must check them; the test-case file must get the changed texts)

**P1. `withAudit` gets the option `newValue` (Task 1).** The `new_value` of the job events
(`written`, `processed`) is known only after the statements of the transaction. `withAudit` on
`main` makes `new_value` from the context before `fn` runs. The option takes the value from the
result of `fn`. This is more than an export (lead agent ruling 5 names only exports). The other way
is a copy of the `set_config` and `audit_event` code of `withAudit` in `@prb/summary`, which the
plan does not want.

**P2. `openAuditDatabases` and `isUnavailable` become public exports of `@prb/audit` (Task 1,
ruling 5).** Test: `exports.unit.test.ts`.

**P3. TC-R1-04-06: `prb_app` gets no `USAGE` on the sequence of `drive_statistic`.** The test case
says "`USAGE` on its sequence true". An identity column needs no sequence right: `main` proves it
(`audit_chain_check` in `0002_audit_log.sql` has an identity column, `prb_app` has only `SELECT,
INSERT`, and the test "TC-R1-03-21 prb_app inserts into audit_copy and audit_chain_check" passes).
Least privilege (ruling 3) then gives no right. Task 3 asserts "no right, and the insert works".

**P4. TC-R1-04-01: the unique constraint `(candidate_id, drive_code)` is `deferrable initially
deferred`.** Cause: 2 applications of a drive can exchange a candidate between 2 copies (application
3 releases `cand-X`, application 5 takes it). Inside 1 batch the copy writes 1 row for each
application, and an immediate check can fail in the middle of the statement. With the deferred
check, only the state at the commit counts. Across 2 batches of 2 runs at the same time, the commit
can still fail with `23505`: the drive entry is then `failed`, nothing is marked, and the next run
repairs it. The primary key is the `on conflict` target, which PostgreSQL allows with a deferrable
constraint on other columns. Task 3 has a test for it. If the test fails, Task 3 stops (the
fallback is a constraint that is not deferrable, and the `failed` entry with the retry).

**P5. 2 more checks in the drive file.** (a) `application_candidate_id_check check (candidate_id
<> '')`: TC-R1-04-71 refuses a payload with `candidate_id` `''`, so an empty candidate in a drive
would stop the copy of that drive. (b) `summary_outbox_payload_check` also checks that the keys
`version` and `application_id` of the payload are equal to the columns. TC-R1-04-02 names only "a
JSON object with exactly the 8 keys".

**P6. TC-R1-04-59 and TC-R1-04-61 do not agree.** TC-R1-04-61 says the rebuild makes the drive
statistics again. Then each rebuild run writes `audit_event` rows `drive_statistics.calculate` and
`audit_change` rows of `drive_statistic_run`. TC-R1-04-59 says "No new `audit_change` row". The
plan keeps TC-R1-04-61, and the test of TC-R1-04-59 counts the rows of `candidate_summary` and the
events `summary.rebuild` apart from the statistics rows. The statistics part of a rebuild has the
actor `summary-rebuild` and the action `drive_statistics.calculate`.

**P7. Where the tests are, and `inTestActor` in place of `withAudit`.** The tests of the migration
files are in `packages/db/test`. `@prb/db` cannot use `@prb/audit` in its tests (R1-03 plan change
P2, a dependency cycle). They use `inTestActor` and the new `inCandidateActor`, which make the same
`set_config` calls. A test case that also runs a job (TC-R1-04-04, -05, -16, -17, -35) has a second
test with the same ID in `packages/summary/test`.

**P8. The copy takes its batch with `for update skip locked` in the drive transaction.** 2 copy runs
at the same time never take the same outbox row, so `processed` is exact and no row is copied 2
times. The drive transaction is open during the central write (short). The order of the versions of
1 application is then not sure between 2 runs; the version check of the upsert keeps the highest
(TC-R1-04-26). Each batch with 1 or more outbox rows writes 1 `audit_event` row `summary.copy`,
also when `written` is `0` (TC-R1-04-25, -36, -51).

**P9. The statistics of 1 drive run under an advisory lock in the central database.** `(7264,
hashtext(drive code))`, taken before the read of the drive. 2 runs for 1 drive do not write at the
same time (TC-R1-04-49), and a later run never writes older counts. 2 drive codes with the same
hash only wait for each other. `calculated_at` is the start of the central transaction, which is
before the snapshot of the drive. The central transaction is open during the drive read (less than
30 s for 1,000,000 rows).

**P10. Names that the plan adds.** The `SummaryError` code `invalid_batch_size`; the worker log
event `summary_job_failed`; the worker test option `summaryHooks`; the internal function
`calculateDriveStatistics`; `SummaryPayload.changedAtText`; the test world members `stateP`,
`insertApplications`, `auditCounts`, `addUnreadyDrives`.

**P11. An entry `unavailable` or `failed` has the count fields too.** They hold the counts of the
complete batches. The notes give the fields only for a complete drive.

**P12. `skipped` of the rebuild also counts a row with `summary_version` `0`.** Such a row is from
before R1-04, or from a session with the triggers off (TC-R1-04-50). `candidate_summary` refuses
`version` `0`.

**P13. The scheduled jobs have `attempts: 1`.** The R1-03 schedulers have 5 attempts with a backoff
of 1 minute. For a job that runs each 5 s or each 60 s, the next run is the retry.

**P14. `ApplicationTable` of `@prb/db` gets the 6 new columns (Task 4).** Later items write `state`
and `stage` through this type. `summary_version` and `changed_at` are read-only in the type. The
types of the 4 new tables are only in `packages/summary/src` (TC-R1-04-64).

**P15. TC-R1-04-64: R1-04 has no reader function.** The test searches for the 2 table names
(`drive_statistic` also finds `drive_statistic_run`). R1-23 and R1-24 add the reader functions and
their allow-list entries.

**P16. Limits that the plan does not solve.**

- A group value of `drive_statistic` (stage, state, category, gender, district, post) longer than
  about 2,700 bytes in sum cannot go into the unique index. The statistics of that drive then
  fail (`summary_drive_failed`). R1-14 and R1-16 add the value checks (O1).
- A payload that a superuser changed to a bad value stops the copy of that drive at each run
  (`summary_drive_failed`, `errorCode` `invalid_summary_payload`) until a person repairs the row.
- TC-R1-04-50 inserts 1,000,000 rows in each test run (about 1 minute of test time). TC-R1-04-27,
  -29, -56 and -60 make 1000 or more audited changes each.
- The unique constraint and the 6 columns of `application` are added with `ALTER TABLE` under the
  5 s lock timeout of the runner. A drive database with many rows needs a maintenance time for
  this file. No production drive exists before R1-04.

**P17. The R1-03 tests that Task 5 changes.** The planner read the tests of the list of the
test-case notes and gives the change of each in Task 5. The planner did not read each test of the
5 packages. Task 5 Step 1 has the method to find the others (for example the R1-03 tests in
`with-audit.test.ts` that use `changesAfter`, and TC-R1-03-23, which compares the full `new_row`).
The lead agent must check the final list in the `test(red)` commit of Task 5.

### Changes of the lead agent during the build

The lead agent made these rulings during the build, after task reviews and the item gate. They are
plan changes, not owner decisions. Each one is also an open point for the owner in the pull
request.

**L1. A summary row can have no candidate (replaces copy step 3 "Leave out a payload with
`candidate_id` null", and the `not null` of `candidate_summary.candidate_id`).** The plan dropped a
payload without a candidate. Then a summary row kept the old candidate when its application lost
the candidate, and a candidate that moved to another application of the same drive made the
deferred unique key `(candidate_id, drive_code)` fail at each copy run: the drive stopped for good
(task review of Task 7). The item gate then found that an update-only release keeps no version
when no summary row exists, so an older payload could be written after it (gate run 1, finding
1). The rule now: `candidate_summary.candidate_id` allows null. Each payload, also one with no
candidate, goes through the same upsert with the version check. A row with no candidate is not
shown to a candidate (the readers of R1-23 select by candidate). The rebuild does the same, and its
`skipped` count is only the rows with `summary_version` `0`. This changes TC-R1-04-01, -04, -36 and
the answer that the test-case file proposes for Q11.

**L2. A moved candidate is cleared from the other summary row (new statement before the
upsert).** The drive database has a unique `candidate_id`, and it is the master copy. Before the
upsert of the rows with a candidate, the copy and the rebuild set `candidate_id` to null on each
other summary row of the same drive that holds one of these candidates. The version of that row
does not change. The clear does not run when the application of the batch row has a summary row
with a higher version (a stale row must not take a candidate). Without this statement, a rebuild
in batches, or a copy after a lost release, failed with `23505` at each run (task review of
Task 9).

**L3. An equal version with other values is written (copy and rebuild).** The drive trigger gives
1 version exactly 1 set of summary values. Thus a write with an equal version and other values is
a repair, for example of a row that L2 cleared. A lower version is never written.

**L4. The 3 group statements of the statistics also compare `jsonb_build_array` of the 6 group
columns.** The plan compared the columns with `is not distinct from` only. PostgreSQL then used a
nested loop: 1 run with 20,000 groups took 117.6 s, more than the interval of 60 s. With the
extra equality, the run took about 7 s (Task 8). The `is not distinct from` conditions stay.

**L5. Limits that stay.** 2 jobs that write the same summary rows at the same time can rarely end
with a deadlock (`40P01`) or a transient `23505`. The entry of that drive is then `failed`, no
outbox row is marked, and the next run repairs it. The guard of L2 reads the own row without a
lock: a copy that commits in that gap leaves a false row until the next repair.

**L6. A delete of an application writes an outbox row, and the summary row is marked (replaces
the proposal of D2).** The item gate (run 2) found that a delete wrote no outbox row. This breaks
§6.4 rule 2 ("A change in a drive database writes an 'outbox' row"), and the rebuild could not
make the summary again (rule 5). `prb_app` can delete an application (TC-R1-02-54, TC-R1-03-03),
so the delete stays allowed. The rule now:

- The outbox payload has a 9th key `deleted` (a JSON boolean). The check of the payload lists 9
  keys. An insert and an update give `deleted` false.
- A new trigger `summary_outbox_delete` (after delete, for each row, the same function
  `summary_outbox_write()`) writes 1 outbox row. Its version is `summary_version + 1`. The payload
  has the old values, `candidate_id` null, `changed_at` the time of the delete (UTC) and `deleted`
  true.
- `candidate_summary` gets the column `deleted` (boolean, not null, default false) and the check
  `candidate_summary_deleted_check` (`not deleted or candidate_id is null`). `prb_app` gets no new
  right: it has no `DELETE` on `candidate_summary`.
- The copy writes a delete payload with the same version-guarded upsert as each other payload.
  When the summary row is missing, it inserts the row (a tombstone that keeps the version). The
  upsert writes `deleted`, and the repair of an equal version (L3) also compares `deleted`. A
  later payload with a higher version sets `deleted` back.
- After the batches of a drive, the rebuild marks the orphan rows: a summary row of the drive with
  `deleted` false and no application in the drive database. It sets `deleted` true and
  `candidate_id` null, and keeps the version. The update has the condition `version = <the version
that the rebuild read>`, so a copy at the same time wins. It works in batches of
  `SUMMARY_BATCH_SIZE`, with the actor `summary-rebuild` and 1 `audit_event` row for each batch
  that marks a row. The result of a drive and the `info` line get the count `deleted`.
- A summary row with `deleted` true is not an application of the candidate. The readers (R1-23,
  R1-08) must not show it.
- The statistics do not change: they read the drive database (TC-R1-04-43).

The test cases are TC-R1-04-72 to TC-R1-04-76. The R1-03 tests TC-R1-03-21 and TC-R1-03-24 (a
DELETE) now also see the `audit_change` row `summary_outbox` `INSERT`. The owner can still decide
against L6.

Q6 answer (2026-12-07): the design has no delete feature for an application. `prb_app` has no
`DELETE` on `application` (drive migration `0004`): the drive database refuses each delete by the
application login (`42501`, TC-R1-02-54, TC-R1-03-03). The L6 path stays as it is for a delete by a
privileged login (for example `prb_migrator`, member of `prb_owner`). The tests of a delete
(TC-R1-03-21, TC-R1-03-24, TC-R1-04-43, TC-R1-04-72 to TC-R1-04-75) delete as `prb_migrator`. Then
`audit_change` has `db_user` `prb_migrator` and no actor: the trigger takes the actor context only
for `prb_app`.
