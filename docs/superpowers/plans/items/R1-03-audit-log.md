# R1-03 Audit Log Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Build the audit log of the portal. Each database (the central database and each drive
database) gets 2 audit tables that accept INSERT only, with a hash chain. Triggers on all data
tables write each change. The API gives the actor context. The worker links the chain, checks the
chain and copies the log each day to write-once storage.

**Architecture:** The item has 4 parts.

- **SQL (in `@prb/db`).** 2 new migration files `0002_audit_log.sql` (central and drive). They take
  away the default rights of `prb_app`, make the tables `audit_event`, `audit_change`, `audit_copy`
  (and `audit_chain_check` in the central database), the stamp trigger, the guard triggers, the data
  triggers and the functions `audit_row_hash`, `audit_link`, `audit_ensure_triggers` and
  `audit_trigger_problems`. The migration runner attaches the data triggers to each new table and
  refuses a migration that turns a trigger off.
- **`@prb/audit` (new package `packages/audit`).** The code that the API and the worker use:
  `withAudit`, `auditHash`, `checkAuditChain`, the 3 job functions and the S3 store. Its source does
  not import `@prb/db` (lead agent ruling 2). It connects with `pg` and Kysely as `prb_app`.
- **Worker (`apps/worker`).** 2 BullMQ queues (plan change P11): the queue `audit-link` with the
  repeatable job `audit-link`, and the queue `audit` with the repeatable jobs `audit-chain-check`
  and `audit-daily-copy`. Each job calls one job function of `@prb/audit`.
- **API (`apps/api`).** The setting `TRUST_PROXY_HOPS` and the function that makes the audit context
  of a request from the session user (never from the browser).

A new test support package `@prb/test-world` (`packages/test-world`) gives the database states of
the test cases to the tests of `@prb/audit`, the worker and the API.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, PostgreSQL 16 (PL/pgSQL),
Kysely 0.29, `pg` 8, `pg-connection-string`, Zod 4, BullMQ 6, pino 10, `@aws-sdk/client-s3` (new
dependency), `pg-copy-streams` (new test dependency), Vitest 5 with V8 coverage, Testcontainers 12.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 (with §6.1, §10, §15, §16,
§17). Test cases: `docs/superpowers/plans/items/R1-03-audit-log.test-cases.md` (97 cases), with its
sections "Owner requirements (2026-12-06)" and "Owner answers (2026-12-06)".

**Before you start:** read the section "Design conflicts and plan changes" at the end. Point N1
(Object Lock in the test S3 store) is not answered. Task 1 is the check. If Task 1 fails, stop and
tell the lead agent. Do not start Task 12.

---

## Test case → task

| Test case                                                     | Task      | Test file                                                                            |
| ------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------ |
| TC-R1-03-01, -02, -04                                         | 2         | `packages/db/test/audit-default-rights.test.ts`                                      |
| TC-R1-03-03, -05                                              | 7         | `packages/audit/test/with-audit.test.ts`                                             |
| TC-R1-03-06, -07                                              | 8         | `packages/audit/test/hash.test.ts`                                                   |
| TC-R1-03-08 to -19                                            | 3         | `packages/db/test/audit-tables.test.ts`                                              |
| TC-R1-03-20                                                   | 3 and 9   | `audit-tables.test.ts`; `chain-check.test.ts`                                        |
| TC-R1-03-21, -27 to -31, -44, -45                             | 5         | `packages/db/test/audit-triggers.test.ts`                                            |
| TC-R1-03-22 to -26, -32, -35, -36, -38, -41 to -43, -50, -103 | 7         | `packages/audit/test/with-audit.test.ts`                                             |
| TC-R1-03-33, -34, -49, -53, -54, -55                          | 9         | `packages/audit/test/chain-check.test.ts`                                            |
| TC-R1-03-37, -39, -40                                         | 6         | `packages/audit/test/context.test.ts`                                                |
| TC-R1-03-46, -48                                              | 15        | `apps/api/test/audit.test.ts`                                                        |
| TC-R1-03-47                                                   | 15        | `apps/api/test/audit.test.ts`; `packages/config/src/index.test.ts`                   |
| TC-R1-03-51, -105                                             | 8         | `packages/audit/test/hash.test.ts`                                                   |
| TC-R1-03-52                                                   | 8         | `packages/audit/test/hash.unit.test.ts`                                              |
| TC-R1-03-56                                                   | 11 and 14 | `chain-check-job.test.ts`; `apps/worker/test/audit-jobs.test.ts`                     |
| TC-R1-03-57 to -60, -62 to -65, -109                          | 11        | `packages/audit/test/chain-check-job.test.ts`                                        |
| TC-R1-03-61, -111, -112                                       | 13        | `packages/audit/test/chain-check-copy.test.ts`                                       |
| TC-R1-03-66, -79, -113                                        | 14        | `apps/worker/test/audit-jobs.test.ts`                                                |
| TC-R1-03-67, -69 to -72, -74, -77, -78, -110                  | 12        | `packages/audit/test/daily-copy.test.ts`                                             |
| TC-R1-03-68                                                   | 1 and 13  | `packages/testing/src/object-store.test.ts`; `chain-check-copy.test.ts`              |
| TC-R1-03-73, -75                                              | 12 and 14 | `daily-copy.test.ts`; `audit-jobs.test.ts`                                           |
| TC-R1-03-76                                                   | 1 and 12  | `object-store.test.ts`; `daily-copy.test.ts`                                         |
| TC-R1-03-80, -108                                             | 14        | `apps/worker/test/config.test.ts`                                                    |
| TC-R1-03-81, -106                                             | 4         | `packages/repo-tests/src/audit-files.test.ts`; `packages/db/test/audit-link.test.ts` |
| TC-R1-03-90, -91, -100, -101, -104                            | 9         | `packages/audit/test/chain-check.test.ts`                                            |
| TC-R1-03-102                                                  | 9 and 14  | `chain-check.test.ts`; `audit-jobs.test.ts`                                          |
| TC-R1-03-107                                                  | 10 and 14 | `packages/audit/test/link-job.test.ts`; `audit-jobs.test.ts`                         |
| TC-R1-03-51 (extra test)                                      | 7         | `packages/audit/test/world.test.ts`                                                  |
| TC-R1-03-69 (extra test)                                      | 12        | `packages/audit/test/days.unit.test.ts`                                              |
| TC-R1-03-80 (extra test)                                      | 16        | `packages/repo-tests/src/env-example.test.ts`                                        |
| TC-R1-03-114                                                  | 4         | `packages/db/test/audit-link.test.ts`                                                |
| TC-R1-03-115                                                  | 14        | `apps/worker/test/config.test.ts`                                                    |

Count: 81 cases from TC-R1-03-01 to -81, 2 cases (-90, -91) and 16 cases from -100 to -115. Total 99.
TC-R1-03-114 (the `25001` refusal of `audit_link`) is the check that Task 4 has inside TC-R1-03-106:
Task 4 gives it its own `it` with this ID. TC-R1-03-115 (`loadWorkerConfig`: region default, the 2
S3 keys both or none) goes into the red step of Task 14.
Each test case has 1 or more tests (`it` or `it.each`). The name of each test starts with its ID.
When a test case is in 2 tasks, each task has its own `it` with the same ID and a different text.

## Task order and parallel work

```
Task 1 (S3 store check) ───────────────────────────────────────────────┐
Task 2 → Task 3 → Task 4 → Task 5 ─┐                                    │
                   Task 6 ─────────┴→ Task 7 → Task 8 → Task 9 → Task 10 → Task 11 ─┴→ Task 12 → Task 13 → Task 14 ─┐
                                                 Task 15 (after Task 7) ────────────────────────────────────────────┴→ Task 16 → Task 17
```

- Task 1 changes only `packages/testing`. It can run in parallel with Tasks 2 to 11.
- Task 6 (unit tests only) can run in parallel with Tasks 2 to 5.
- Task 15 (API) can run in parallel with Tasks 8 to 14. It has no shared source file with them.
- Tasks 2 to 5 change the same 2 migration files. They are a chain.
- Task 6 adds all new dependencies and workspace links of `@prb/audit` and `@prb/test-world`. Task 1
  adds the dependencies of `@prb/testing`. Task 14 and Task 15 add only workspace links. Do these
  `pnpm-lock.yaml` changes one at a time (not in parallel).

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`.
- No dynamic SQL from user input (§16). The root ESLint rule refuses `raw(...)`, `query(...)` and
  `unsafe(...)` whose first argument is not one string literal. Rules for this item:
  - A value goes into SQL only as a parameter.
  - The audit table name is never put into SQL text. In TypeScript, each query has 2 fixed
    statements (one for `audit_event`, one for `audit_change`), selected by the type
    `AuditTable`. In PL/pgSQL, `audit_link` and the guard have one fixed branch for each table. No
    `execute format(...)` with the argument of the caller.
  - No source file builds SQL text with `+` or with a template literal.
- Each endpoint checks the login and the permission on the server (§16). R1-03 has no endpoint for
  a user. Task 15 has the test for a caller without login (TC-R1-03-48).
- No secret in code, configuration files, tables, logs or test fixtures (§16). An error message, a
  log line and a job result never hold a password, an S3 key or a database URL.
- Every data change writes to the audit log (§14). The data changes of this item are the rows of
  `audit_copy`, `audit_chain_check`, `drive_database`, `drive_column` and `schema_migration`. The
  tests: TC-R1-03-05, -29, -56, -67.
- Error responses show no technical detail (§16).
- Tests: Vitest. The integration tests use real PostgreSQL 16 and Redis 7 (Testcontainers). No test
  is skipped. Line coverage of `@prb/db`, `@prb/audit`, `worker` and `api` is 80 % or more.
- **TDD, owner rule for R1-03, no exception:** each code change comes after its failing test. For
  each task: the `test(red)` commit, then the code commit. A migration file is code. A test support
  file is not code, and goes into the `test(red)` commit.
- **Never edit `packages/db/migrations/*/0001_*.sql`.** Their checksums are recorded
  (`migration_changed`).
- Dependencies: `minimumReleaseAge: 10080`. A new version must be older than 7 days.
- Test data is synthetic. No connection to a legacy database.
- Library facts: before you write code that uses BullMQ job schedulers, the AWS SDK v3 S3 client or
  `JSON.parse` with the source text of a number, read the documentation of the version in
  `pnpm-lock.yaml` (Context7). The planner had no access to Context7. See point N1.

## Review Focus

The build plan names this item in line 3. Task 9 holds it as TC-R1-03-90 and TC-R1-03-91:

> **Someone changes data with direct SQL, not through the API.** Expected: the audit trigger
> records the change with the database user, and the hash chain check still passes. A row deleted
> from the audit table breaks the chain check. Owner: R1-03 (tests `direct update is audited`,
> `deleted audit row fails chain check`).

Build plan line 4 (Bengali text) names R1-08 and R1-17. R1-03 has only the storage part
(TC-R1-03-33, -39, -41, -52, -77).

Other points for the reviewers of this item:

- Owner rules 1 and 2 and the owner answers Q1, Q2, Q3 and Q5 (test-case file).
- `prb_app` has `SELECT` and `INSERT` on the audit tables and `EXECUTE` on `audit_link` and
  `audit_trigger_problems`. It has no other right on them.
- `update audit_` is only in the body of `audit_link` (TC-R1-03-81).
- Legacy problems 1, 7, 8 and 10 of `docs/discovery/00-summary.md` §5 (table in the test-case file).
- The gap that stays: a row is not in the chain until the link job links it (about 1 minute).

## Values of this plan (exact)

| Name                         | Value                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration files              | `packages/db/migrations/central/0002_audit_log.sql`, `packages/db/migrations/drive/0002_audit_log.sql`                                                                                                                                                                                                                                                                                    |
| Audit tables                 | `audit_event`, `audit_change` (each database)                                                                                                                                                                                                                                                                                                                                             |
| Other tables                 | `audit_copy` (each database), `audit_chain_check` (central database only)                                                                                                                                                                                                                                                                                                                 |
| Sequences                    | `audit_event_id_seq`, `audit_change_id_seq` (`as bigint`, no right for `prb_app`)                                                                                                                                                                                                                                                                                                         |
| Actor roles                  | `candidate`, `prb_user`, `prb_admin`, `super_admin`, `vle_operator`, `anonymous`, `system`                                                                                                                                                                                                                                                                                                |
| Operations                   | `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`                                                                                                                                                                                                                                                                                                                                                  |
| Limits                       | `action` 1 to 100; `reason` 1 to 1000; `order_no` 1 to 100; `device` cut to 512. A length is a count of Unicode code points                                                                                                                                                                                                                                                               |
| First `prev_hash`            | 64 times `0`                                                                                                                                                                                                                                                                                                                                                                              |
| Hash                         | SHA-256, 64 lowercase hexadecimal characters, of the canonical text (see "The canonical text")                                                                                                                                                                                                                                                                                            |
| Transaction settings         | `prb.actor_id`, `prb.actor_role`, `prb.ip`, `prb.device`, `prb.request_id`, `prb.reason`, `prb.order_no`; `prb.audit_link` (`on` only in `audit_link`)                                                                                                                                                                                                                                    |
| Triggers on a data table     | `audit_row` (`AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW`), `audit_truncate` (`AFTER TRUNCATE FOR EACH STATEMENT`)                                                                                                                                                                                                                                                                     |
| Triggers on an audit table   | `audit_stamp` (`BEFORE INSERT FOR EACH ROW`), `audit_guard_row` (`BEFORE UPDATE OR DELETE FOR EACH ROW`), `audit_guard_stmt` (`BEFORE UPDATE OR DELETE OR TRUNCATE FOR EACH STATEMENT`)                                                                                                                                                                                                   |
| Refusal on an audit table    | SQLSTATE `42501`, message `audit_log_is_insert_only`                                                                                                                                                                                                                                                                                                                                      |
| No actor context             | SQLSTATE `42501`, message `audit_context_missing`                                                                                                                                                                                                                                                                                                                                         |
| Bad argument of `audit_link` | SQLSTATE `22023`, message `not_an_audit_table`                                                                                                                                                                                                                                                                                                                                            |
| `audit_link` isolation       | Only `read committed`. Other: SQLSTATE `25001`, message `audit_link_needs_read_committed`                                                                                                                                                                                                                                                                                                 |
| Advisory locks               | Link: `pg_advisory_xact_lock(7263, 1)` (`audit_event`), `(7263, 2)` (`audit_change`). Daily copy: `(7263, 11)`, `(7263, 12)`                                                                                                                                                                                                                                                              |
| Runner error code            | `audit_trigger_disabled`                                                                                                                                                                                                                                                                                                                                                                  |
| `AuditError` codes           | `invalid_actor_role`, `invalid_action`, `reason_required`, `reason_too_long`, `order_no_too_long`, `invalid_ip`                                                                                                                                                                                                                                                                           |
| Chain check reasons          | `hash_mismatch`, `prev_hash_mismatch`, `missing_row`, `copy_mismatch`, `trigger_missing`, `unlinked_row_too_old`                                                                                                                                                                                                                                                                          |
| Job error code               | `bucket_not_write_once`                                                                                                                                                                                                                                                                                                                                                                   |
| Log events                   | `audit_chain_broken`, `audit_unlinked_too_old`, `audit_database_unavailable`, `audit_link_run`, `audit_chain_check_run`, `audit_daily_copy_run`                                                                                                                                                                                                                                           |
| Queue and jobs               | Queue `audit`. `audit-link` (each `AUDIT_LINK_INTERVAL_SECONDS`), `audit-daily-copy` (cron `0 1 * * *`, `Asia/Kolkata`), `audit-chain-check` (cron `0 2 * * *`, `Asia/Kolkata`)                                                                                                                                                                                                           |
| Worker settings              | `AUDIT_S3_BUCKET`; `AUDIT_S3_ENDPOINT` (optional URL); `AUDIT_S3_REGION` (optional, default `ap-south-1`); `AUDIT_S3_ACCESS_KEY_ID` and `AUDIT_S3_SECRET_ACCESS_KEY` (optional, both or none); `AUDIT_RETENTION_DAYS` (1 to 36500, no default); `AUDIT_LINK_INTERVAL_SECONDS` (10 to 3600, default 60); `AUDIT_UNLINKED_MAX_AGE_MINUTES` (5 to 10080, default 60, more than the interval) |
| API setting                  | `TRUST_PROXY_HOPS` (integer 0 to 10, default 0)                                                                                                                                                                                                                                                                                                                                           |
| Object keys                  | `audit/<database>/<table>/<yyyy>/<mm>/<dd>.ndjson`, `audit/<database>/<table>/<yyyy>/<mm>/<dd>.manifest.json`                                                                                                                                                                                                                                                                             |
| Manifest                     | `{ firstSeq, lastSeq, rowCount, lastHash, sha256 }`                                                                                                                                                                                                                                                                                                                                       |
| Object Lock                  | Mode `COMPLIANCE`. Retain until: the end of the day (00:00 IST of the next day) plus `AUDIT_RETENTION_DAYS` days                                                                                                                                                                                                                                                                          |
| Day                          | A calendar day in `Asia/Kolkata` (UTC+05:30, no summer time)                                                                                                                                                                                                                                                                                                                              |

### The columns

Common columns of `audit_event` and `audit_change`, in this order:
`id bigint not null` (primary key), `seq bigint` (unique), `prev_hash text`, `hash text`,
`linked_at timestamptz`, `recorded_at timestamptz not null`, `db_user text not null`,
`txid bigint not null`, `request_id text`, `actor_id text`, `actor_role text`, `ip inet`,
`device text`, `reason text`, `order_no text`.

- `audit_event` also has: `action text not null`, `object_type text`, `object_id text`,
  `old_value jsonb`, `new_value jsonb`. `actor_role` is `not null` in `audit_event`.
- `audit_change` also has: `table_name text not null`, `operation text not null`, `row_key jsonb`,
  `old_row jsonb`, `new_row jsonb`.
- Checks on both tables: `prev_hash` and `hash` match `^[0-9a-f]{64}$`;
  `num_nulls(seq, prev_hash, hash, linked_at) in (0, 4)`; `actor_role` is one of the 7 roles (or
  null in `audit_change`); `char_length(device) <= 512`; `char_length(reason) between 1 and 1000`;
  `char_length(order_no) between 1 and 100`. `audit_event`: `char_length(action) between 1 and 100`.
  `audit_change`: `operation` is one of the 4 operations.
- `audit_copy`: `table_name text not null` (one of the 2 audit tables), `day date not null`,
  `first_seq bigint`, `last_seq bigint`, `row_count bigint not null` (0 or more), `last_hash text`,
  `object_key text not null`, `object_sha256 text not null` (64 hexadecimal characters),
  `copied_at timestamptz not null default now()`. Primary key `(table_name, day)`.
- `audit_chain_check` (central): `id bigint generated always as identity` (primary key),
  `database_name text not null`, `table_name text not null`, `checked_at timestamptz not null
default now()`, `status text not null` (`ok`, `broken`, `unavailable`), `checked_rows bigint`,
  `last_seq bigint`, `first_broken_seq bigint`, `reason text` (one of the 6 reasons, or null).

### The canonical text

The hash of a row is `encode(sha256(convert_to(<canonical text>, 'UTF8')), 'hex')`.

- The canonical text is the PostgreSQL text of a `jsonb` object (`jsonb::text`). The object has
  exactly the hash columns of the table as keys, and `to_jsonb(row) -> key` as values, made with
  `TimeZone` = `UTC`.
- Hash columns of `audit_event`: `id`, `seq`, `prev_hash`, `linked_at`, `recorded_at`, `db_user`,
  `txid`, `request_id`, `actor_id`, `actor_role`, `ip`, `device`, `reason`, `order_no`, `action`,
  `object_type`, `object_id`, `old_value`, `new_value`.
- Hash columns of `audit_change`: the same 14 common columns, then `table_name`, `operation`,
  `row_key`, `old_row`, `new_row`.
- `hash` is not a hash column. A column that a later migration adds is not a hash column. Thus the
  hashes of old rows stay correct.
- The TypeScript side makes the same text (`canonicalJson`). The rules of `jsonb::text`:
  - an object is `{"k": v, "k2": v2}`: `": "` after a key and `", "` between members; an empty
    object is `{}`;
  - the keys of an object are in the `jsonb` order: first the length in UTF-8 bytes, then the bytes;
  - an array is `[v, v2]`; an empty array is `[]`;
  - a string is written as `JSON.stringify` writes it (`\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`,
    `\u00xx` for the other characters below U+0020; all other characters as they are);
  - a number is written with its source text (`100.50` stays `100.50`; `9007199254740993` stays);
  - a `timestamptz` is `YYYY-MM-DDTHH:MM:SS[.ffffff]+00:00`, with no zeros at the end of the
    fraction and no fraction when it is 0;
  - `id`, `seq` and `txid` are numbers; `ip` is the text of `inet` (for example `203.0.113.7`).
- A SQL null and a `jsonb` null in a JSON column give the same text. The plan accepts this.

## File Structure

```
packages/db/
  migrations/central/0002_audit_log.sql     new (Tasks 2 to 5)
  migrations/drive/0002_audit_log.sql       new (Tasks 2 to 5)
  src/errors.ts                             + code audit_trigger_disabled (Task 5)
  src/audit-triggers.ts                     new: ensureAuditTriggers (Task 5)
  src/migration-runner.ts                   calls ensureAuditTriggers after each file (Task 5)
  test/audit-default-rights.test.ts  audit-tables.test.ts  audit-link.test.ts  audit-triggers.test.ts
  test/support/actor.ts                     new: withTestActor, inTestActor
  test/support/folders.ts  schema-description.ts     more options
packages/audit/                             new package @prb/audit
  package.json  tsconfig.json  tsconfig.build.json  vitest.config.ts  turbo.json
  src/index.ts            public exports
  src/errors.ts           AuditError, AuditJobError
  src/context.ts          ACTOR_ROLES, AuditContext, validateAuditContext
  src/with-audit.ts       withAudit
  src/canonical-json.ts   JsonNumber, parseLossless, canonicalJson
  src/hash.ts             AUDIT_EVENT_COLUMNS, AUDIT_CHANGE_COLUMNS, auditHash, auditLine, parseAuditLine
  src/connection.ts       parseConnectionUrl, openDatabase, isUnavailable
  src/databases.ts        openAuditDatabases (the central database and each drive database)
  src/rows.ts             readLinkedLines, the fixed queries on the audit tables
  src/chain-check.ts      checkAuditChain
  src/config.ts           loadAuditJobsConfig
  src/store.ts            AuditStore, createS3AuditStore
  src/days.ts             istDay, endOfIstDay, objectKeys
  src/jobs/link.ts        runAuditLink
  src/jobs/chain-check.ts runAuditChainCheck
  src/jobs/daily-copy.ts  runAuditDailyCopy
  test/*.test.ts
packages/test-world/                        new package @prb/test-world (test support only)
  src/index.ts  world.ts  clients.ts  errors.ts  folders.ts  second-server.ts  seed.ts  world.test.ts
packages/testing/src/object-store.ts        new: startObjectStore (Task 1)
packages/config/src/index.ts                + trustProxyHops (Task 15)
apps/worker/src/config.ts  logger.ts  processors/audit.processor.ts   new (Task 14)
apps/worker/src/queues.ts  worker.ts  main.ts                         changed (Task 14)
apps/api/src/common/session-user.ts  audit/request-audit.ts           new (Task 15)
apps/api/src/app.factory.ts                                           trust proxy (Task 15)
```

---

### Task 1: The test S3 store with Object Lock (`@prb/testing`)

This task answers point N1 with a test. It does not change the dev stack.

**Files:**

- Create: `packages/testing/src/object-store.ts`, `packages/testing/src/object-store.test.ts`
- Modify: `packages/testing/src/index.ts`, `packages/testing/package.json` (dependency
  `@aws-sdk/client-s3` as a dev dependency of the test only; `testcontainers` is there)

**Interfaces:**

- Produces:

```ts
export interface StartedObjectStore {
  endpoint: string; // http://host:port
  region: string; // 'us-east-1'
  rootKeys: { accessKeyId: string; secretAccessKey: string };
  workerKeys: { accessKeyId: string; secretAccessKey: string }; // read, write, list; not admin
  stopServer(): Promise<void>; // docker stop: the data stays
  startServer(): Promise<void>; // docker start, then wait until the store answers
  stop(): Promise<void>; // remove the container
}
export function startObjectStore(): Promise<StartedObjectStore>;
```

The image is the pinned image of `infra/dev/docker-compose.yml`: `chrislusf/seaweedfs:4.56` with its
digest. The keys are fixed fake test values (`s3-Test-Root1` / `s3-Test-RootKey1`, `s3-Test-Work1`
/ `s3-Test-Key7`), given to the container in an S3 identity file. The host port is fixed (as
`startSecondServer` of `@prb/db`), so the endpoint is the same after `stopServer` and `startServer`.

- [ ] **Step 1: Write the failing tests** in `object-store.test.ts`. Each test makes its buckets
      with the S3 API and the root keys.
  - `TC-R1-03-68 the test S3 store keeps a locked object version`: make the bucket `prb-lock-probe`
    with `CreateBucket` and `ObjectLockEnabledForBucket: true`. Expect
    `GetObjectLockConfiguration` → `ObjectLockEnabled` `Enabled`, and `GetBucketVersioning` →
    `Status` `Enabled`. Put the object `a.txt` with the worker keys, with `ObjectLockMode`
    `COMPLIANCE` and `ObjectLockRetainUntilDate` = now plus 1 day. Then, with the worker keys and
    then with the root keys, expect:
    - `DeleteObject` with the `VersionId` of the object is refused (`AccessDenied`);
    - `PutObjectRetention` with an earlier date is refused (`AccessDenied`);
    - `PutObjectRetention` with the same mode and an earlier date and
      `BypassGovernanceRetention: true` is refused;
    - `GetObjectRetention` gives mode `COMPLIANCE` and the first date;
    - a second `PutObject` with the same key makes a second version, and `ListObjectVersions` gives
      2 versions with the oldest first by `LastModified`;
    - `GetObject` with the first `VersionId` gives the first bytes.
  - `TC-R1-03-76 the test S3 store tells that a bucket has no Object Lock`: make the bucket
    `prb-plain-probe` without Object Lock. Expect that `GetObjectLockConfiguration` fails with the
    error name `ObjectLockConfigurationNotFoundError`, or returns no `ObjectLockEnabled`.
  - `TC-R1-03-75 the test S3 store stops and starts with the same endpoint and data`: put an
    object, `stopServer()`, expect a put to fail, `startServer()`, expect the object.
- [ ] **Step 2: Run** `pnpm --filter @prb/testing test`. Expected: FAIL, `startObjectStore` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-68, TC-R1-03-75, TC-R1-03-76 (test S3 store)"`.
- [ ] **Step 3: Implement `startObjectStore`** with `GenericContainer` of `testcontainers`.
- [ ] **Step 4: Run** the tests.
  - Expected: PASS. Then commit: `git commit -m "test: S3 store with Object Lock for integration tests"`.
  - **If a check of TC-R1-03-68 or TC-R1-03-76 fails because SeaweedFS 4.56 does not do it: STOP.**
    Do not change the expected result. Do not use another store. Write the failed checks to the
    lead agent (point N1). Tasks 2 to 11 and Task 15 can continue.

---

### Task 2: Migration 0002, part 1: take away the default rights of `prb_app`

**Files:**

- Create: `packages/db/migrations/central/0002_audit_log.sql`,
  `packages/db/migrations/drive/0002_audit_log.sql`
- Create: `packages/db/test/audit-default-rights.test.ts`
- Modify: `packages/db/test/support/folders.ts`, `packages/db/test/support/schema-description.ts`,
  `packages/db/test/migrate-drives.test.ts` (TC-R1-02-57), and each R1-02 test that expects the
  exact list of migration names (`applied: ['0001_...']`, `schema_version`, the rows of
  `schema_migration`)

**Interfaces:**

- Consumes: `migrateCentral`, `migrateAllDrives`, `createDriveDatabase`, `startWorld`, `testFolder`,
  `withAdmin`, `withLogin`, `sqlState`, `describeSchema` (all exist).
- Produces:
  - `testFolder(kind, extra, edit?, options?: { only?: readonly string[] })`: with `only`, the copy
    has only the named real files (for state `U`: `only: ['0001_platform']` or
    `['0001_standard_schema']`);
  - `describeSchema` also returns `privileges` (the `relacl` of each table, view and sequence of
    schema `public`, as sorted text), `triggers` (table, name, `tgenabled`, `pg_get_triggerdef`),
    `functions` (name, arguments, owner, `prosecdef`, `proconfig`, `proacl`) and `defaultAcl` (the
    rows of `pg_default_acl`).

- [ ] **Step 1: Write the failing tests** in `audit-default-rights.test.ts`.
  - `TC-R1-03-01 a new central table gives prb_app no right`: state `C` plus the drives `drive_a`
    and `drive_b`. A central folder with `9001_test_after_audit`
    (`create table t_after (id int generated always as identity, v text)`). Call `migrateCentral`.
    Expect `has_table_privilege('prb_app', 't_after', p)` false for `SELECT`, `INSERT`, `UPDATE`,
    `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`; `has_sequence_privilege('prb_app',
't_after_id_seq', p)` false for `USAGE`, `SELECT`, `UPDATE`; as `prb_app`,
    `select * from t_after` and `insert into t_after (v) values ('x')` each fail with `42501`; no
    row of `pg_default_acl` of `prb_central` has `prb_app` in `defaclacl`.
  - `TC-R1-03-02 a new drive table gives prb_app no right`: a drive folder with
    `9201_test_after_audit` (the same table). Call `migrateAllDrives()`, then
    `createDriveDatabase({ code: 'drive_n' })` with the same folder. In `prb_drive_drive_a`,
    `prb_drive_drive_b` and `prb_drive_drive_n`: the checks of TC-R1-03-01 on `t_after` and
    `t_after_id_seq`, and no `prb_app` entry in `pg_default_acl`. As `prb_app`,
    `select * from t_after` fails with `42501` in `drive_a` and in `drive_n`.
  - `TC-R1-03-04 an R1-02 database gets the new files, and a second run changes nothing`: make
    state `U` with `testFolder(..., { only })` (only the `0001` files). Insert `A-0001` (`name`
    `Rahim Sk`) as admin into `drive_a`. Record the rows of `application` and `schema_migration`
    of both databases. Call `migrateCentral` and `migrateAllDrives()` with the real folders.
    Expect no error, `applied` equal to `['0002_audit_log']` (central, and `drive_a`), the recorded
    rows with the same values. Call both again: `applied: []`. Make `drive_c` with
    `createDriveDatabase`. Expect `describeSchema(drive_a)` equal to `describeSchema(drive_c)`
    (without the rows of `schema_migration.applied_at`). Expect the `checksum` of each `0001` row
    equal to a constant in the test. Get the 2 constants with
    `git show 0a52e00:packages/db/migrations/central/0001_platform.sql | sha256sum` and the same
    for `drive/0001_standard_schema.sql`.
  - Change `TC-R1-02-57` in `migrate-drives.test.ts` (lead agent ruling 1). New name:
    `TC-R1-02-57 prb_app gets no right on a table that a later file adds (R1-03 owner rule 1)`.
    New assertions: as `prb_app`, the insert into `t_new` fails with `42501`; each of the 7
    privileges is false for `prb_app` and for `prb_read`.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. TC-R1-03-01 and -02: the
      privileges are true. TC-R1-03-04: `applied` is `[]`. TC-R1-02-57: the insert works. Commit:
      `git commit -m "test(red): TC-R1-03-01, TC-R1-03-02, TC-R1-03-04, TC-R1-02-57"`.
- [ ] **Step 3: Write the 2 files `0002_audit_log.sql`.** Both start with a comment
      (`-- Audit log (design 14). Item R1-03.`) and these statements:

```sql
alter default privileges for role prb_owner in schema public revoke all on tables from prb_app;
alter default privileges for role prb_owner in schema public revoke all on sequences from prb_app;
-- No function of this schema is for PUBLIC. This default is for the role, not for one schema.
alter default privileges for role prb_owner revoke execute on functions from public;
```

Put the marker lines `-- audit:common:begin` and `-- audit:common:end` in both files. All text
between the markers is the same in both files (Task 4 Step 1 tests it). The central file has its
own part after the end marker. Do not write `update audit_`, `delete from audit_` or
`truncate audit_` in a comment (TC-R1-03-81).

- [ ] **Step 4: Update the R1-02 tests** that expect only the `0001` name. Then run
      `pnpm --filter @prb/db test`. Expected: PASS (all tests of the package).
- [ ] **Step 5: Commit.** `git commit -m "feat(db): new tables give prb_app no right by default"`

---

### Task 3: Migration 0002, part 2: the audit tables, the stamp and the guard

**Files:**

- Modify: both `0002_audit_log.sql` (common part)
- Create: `packages/db/test/audit-tables.test.ts`

**Interfaces:**

- Produces (SQL, common part, owner `prb_owner`):
  - the sequences and the tables `audit_event` and `audit_change` (section "The columns");
  - `audit_stamp()` trigger function, `security definer`, `set search_path = public, pg_temp`. It
    sets `new.id := nextval(<the sequence of the table>)`, `new.recorded_at := now()`,
    `new.db_user := session_user`, `new.txid := txid_current()`, and `new.seq`, `new.prev_hash`,
    `new.hash`, `new.linked_at` to null. One fixed branch for each table (`TG_TABLE_NAME`);
  - `audit_guard_stmt()` trigger function. `DELETE` and `TRUNCATE`: always
    `raise exception 'audit_log_is_insert_only' using errcode = '42501'`. `UPDATE`: the same, if
    `current_setting('prb.audit_link', true)` is not `on`;
  - `audit_guard_row()` trigger function, `set search_path = public, pg_temp`,
    `set timezone = 'UTC'`. `DELETE`: raise as above. `UPDATE`: raise as above. (Task 4 adds the
    one permitted update.);
  - the 3 triggers on each audit table (table "Values");
  - `revoke all on audit_event, audit_change from public, prb_app, prb_read;`
    `grant select, insert on audit_event, audit_change to prb_app;`
  - `revoke all on function ... from public` for each function.

- [ ] **Step 1: Write the failing tests** in `audit-tables.test.ts`. State: `world.drives('drive_a',
'drive_b')`. Each test first inserts, as `prb_app`, the 2 rows of TC-R1-03-06 in the database
      that it uses. `sql_user_1`, `sql_writer_1` and `prb_probe` are as in the test-case file.
      "Each in its own transaction" means `begin` ... `rollback`, as `TC-R1-02-55`.
  - `TC-R1-03-08` (central) and `TC-R1-03-09` (drive), `it.each` on the database: as `prb_app`,
    `update audit_event set reason = 'x' where seq = 1`, `update audit_change set new_row = '{}'
where seq = 1`, `update audit_event set reason = 'x' where false` → each `42501`. All rows of
    both tables are equal to the recorded rows.
  - `TC-R1-03-10` and `TC-R1-03-11`: `delete from audit_event where seq = 1`, `delete from
audit_change`, `delete from audit_event where false` → each `42501`; the rows do not change.
  - `TC-R1-03-12` and `TC-R1-03-13`: `truncate audit_event`, `truncate audit_change`, `truncate
audit_event, audit_change` → each `42501`; the counts do not change.
  - `TC-R1-03-14`: in both databases, for each audit table: `INSERT` true, `SELECT` true; `UPDATE`,
    `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` false; `has_column_privilege` for `UPDATE` and
    `REFERENCES` false on each column (read the column list from `information_schema.columns`).
  - `TC-R1-03-15`: in both databases, as `prb_app`, the 10 statements of the test case, each in its
    own transaction. Expected `42501` for each statement, but see point N2 for the `grant`
    statement: the test accepts for `grant update on audit_event to prb_app` "SQLSTATE `42501`, or
    no error with no effect". After it, `has_table_privilege('prb_app', 'audit_event', 'UPDATE')`
    is false. All audit rows are the recorded rows.
  - `TC-R1-03-16`: as `prb_migrator` in both databases, for each audit table:
    `update ... set reason = 'x' where seq = 1`, `delete from ... where seq = 1`, `truncate ...` →
    each `42501`. Then the same after `set role prb_owner` → each `42501` with the message
    `audit_log_is_insert_only`. The rows do not change.
  - `TC-R1-03-17`: 3 central folders (`9002_test_audit_update`: `update audit_event set reason =
'x'`; `9002_test_audit_delete`: `delete from audit_change`; `9002_test_audit_truncate`:
    `truncate audit_event`) and the same 3 as `9202_...` drive folders. `migrateCentral` throws
    `MigrationError` with `code: 'migration_failed'` and `sqlState: '42501'`. `migrateAllDrives()`
    returns `status: 'failed'`, `failedDrive: 'drive_a'`, `reason: 'migration_failed'`. No
    `schema_migration` row for these files. No audit row changes.
  - `TC-R1-03-18`: as `sql_user_1` and as `prb_probe`, in each database, on each audit table:
    `select`, the insert of TC-R1-03-06, `update`, `delete`, `truncate` → each `42501`. Each
    privilege of `public` and `prb_read` on each audit table is false. No audit row changes.
  - `TC-R1-03-19`: in each database, for each function of schema `public` (`pg_proc`): the owner is
    `prb_owner`; a function with `prosecdef` has `search_path` in `proconfig`; `public` and
    `prb_read` have no `EXECUTE`; `prb_app` has `EXECUTE` only on the functions of the list
    `APP_FUNCTIONS` of the test (empty in this task). As `sql_user_1`, a call of each function
    that is not a trigger function fails with `42501`. The test reads the functions from the
    catalog, so it also checks the functions of Tasks 4 and 5.
  - `TC-R1-03-20 the database ignores the link values and the stamps of an insert`: in
    `prb_drive_drive_a`, record `max(id)` (`i`). As `prb_app`, insert into `audit_event` the forged
    row of the test case. Expect 1 row; `id` > `i` and not `1`; `seq`, `prev_hash`, `hash`,
    `linked_at` null; `recorded_at` within 5 s of the database time; `db_user` `prb_app`.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL, relation `audit_event` does not
      exist (SQLSTATE `42P01`). Commit:
      `git commit -m "test(red): TC-R1-03-08..19, TC-R1-03-20 (insert part)"`.
- [ ] **Step 3: Write the SQL** of "Produces" in the common part of both files.
- [ ] **Step 4: Run** `pnpm --filter @prb/db test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): audit tables that accept INSERT only"`

---

### Task 4: Migration 0002, part 3: the hash function and the link function

**Files:**

- Modify: both `0002_audit_log.sql` (common part)
- Create: `packages/db/test/audit-link.test.ts`, `packages/repo-tests/src/audit-files.test.ts`

**Interfaces:**

- Produces (SQL, owner `prb_owner`, `EXECUTE` revoked from `public`):
  - `audit_row_hash(p_table text, p_row jsonb) returns text`, `immutable`. `p_table` must be
    `audit_event` or `audit_change` (else `22023`, `not_an_audit_table`). It makes the object with
    the hash columns of that table (a fixed `text[]` for each table) and returns the hash of its
    text (section "The canonical text"). No `EXECUTE` for `prb_app`;
  - `audit_link(p_table text) returns bigint`, `security definer`,
    `set search_path = public, pg_temp`, `set timezone = 'UTC'`. `grant execute ... to prb_app`.
    The steps:
    1. `p_table` is null or not exactly `audit_event` or `audit_change` → `22023`,
       `not_an_audit_table`.
    2. `current_setting('transaction_isolation')` is not `read committed` → `25001`.
    3. `pg_advisory_xact_lock(7263, 1)` or `(7263, 2)`.
    4. `v_now := clock_timestamp()` (after the lock, so `linked_at` never decreases with `seq`).
    5. Read `seq` and `hash` of the linked row with the highest `seq` (none: `0` and 64 times `0`).
    6. `set_config('prb.audit_link', 'on', true)`.
    7. For each row with `seq is null`, in ascending `id` order (a fixed statement for each table):
       set `seq`, `prev_hash` and `linked_at` in the row variable, compute
       `audit_row_hash(<table>, to_jsonb(<row variable>))`, then run one statement
       `update <table> set seq = ..., prev_hash = ..., hash = ..., linked_at = ... where id = ...
and seq is null`. One `UPDATE` for each row (a later row must see the row before it).
    8. `set_config('prb.audit_link', 'off', true)`. Return the count.
  - `audit_guard_row()` now permits one `UPDATE`: `old.seq is null`, and `to_jsonb(new)` without
    the keys `seq`, `prev_hash`, `hash`, `linked_at` is equal to `to_jsonb(old)` without them, and
    `new.seq` = the highest `seq` of the table plus 1 (or `1`), and `new.prev_hash` = the `hash` of
    the row with `seq = new.seq - 1` (or 64 times `0`), and `new.linked_at is not null`, and
    `new.hash = audit_row_hash(TG_TABLE_NAME, to_jsonb(new))`. Each other `UPDATE`: raise `42501`.

- [ ] **Step 1: Write the failing tests.**
  - In `audit-link.test.ts`, `TC-R1-03-106 audit_link changes only the link columns of unlinked
rows`: `drive_a`. As `prb_app`, insert 2 rows into `audit_change` and call
    `select audit_link('audit_change')` (linked rows `seq` 1 to `n`). Insert 3 more rows. Record
    all columns of all rows of both audit tables (as `to_jsonb(t)::text`). Call
    `audit_link('audit_change')` → `3`. Each linked row from before is equal to its record. The 3
    rows have `seq` `n + 1` to `n + 3` in `id` order, `prev_hash` = the `hash` of the row before,
    `hash` = `audit_row_hash('audit_change', to_jsonb(row))` (read as admin with `set timezone =
'UTC'`), `linked_at` not null; each other column is equal to its record. Then, each in its own
    transaction: `audit_link('application')`, `audit_link('audit_change; truncate audit_event')`,
    `audit_link('Audit_Change')`, `audit_link('')`, `audit_link(null)` → each `22023` with the
    message `not_an_audit_table`; no row changes; `audit_event` has all its recorded rows.
    `has_function_privilege('prb_app', 'audit_link(text)', 'EXECUTE')` true; for `prb_read` false.
    `pg_proc.pronargs` of `audit_link` is `1`. Extra: in a `repeatable read` transaction,
    `audit_link('audit_change')` fails with `25001` and links no row. A second call with no new
    row returns `0`.
  - Add `'audit_link(text)'` to `APP_FUNCTIONS` of the TC-R1-03-19 test.
  - In `audit-files.test.ts`, `TC-R1-03-81 no code changes or deletes the audit log`: read each
    file of `packages/*/src`, `packages/*/migrations` and `apps/*/src` that is not a test file
    (`*.test.ts`) and not in `node_modules`, `dist` or `.next`. Case-insensitive: no file contains
    `delete from audit_`, `truncate audit_` or `DeleteObject`. `update audit_` is only in the 2
    files `0002_audit_log.sql`: each has exactly 2 matches (`update audit_event` and
    `update audit_change`), both between the lines `create function audit_link` and the end of
    that function body; the text from each match to the next `;` has `set seq`, `prev_hash`,
    `hash`, `linked_at`, no other column of the tables, and `seq is null`. Also: the text between
    `-- audit:common:begin` and `-- audit:common:end` is equal in both files.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test` and `pnpm --filter @prb/repo-tests test`.
      Expected: FAIL. TC-R1-03-106: function `audit_link(unknown)` does not exist (`42883`).
      TC-R1-03-81: 0 matches of `update audit_`. Commit:
      `git commit -m "test(red): TC-R1-03-81, TC-R1-03-106"`.
- [ ] **Step 3: Write the SQL** of "Produces".
- [ ] **Step 4: Run** both commands. Expected: PASS (also TC-R1-03-08 to -20 of Task 3).
- [ ] **Step 5: Commit.** `git commit -m "feat(db): hash chain link function for the audit tables"`

---

### Task 5: Migration 0002, part 4: the data triggers, the actor context and the runner

**Files:**

- Modify: both `0002_audit_log.sql`; `packages/db/src/errors.ts`,
  `packages/db/src/migration-runner.ts`, `packages/db/src/schema.ts`
- Create: `packages/db/src/audit-triggers.ts`, `packages/db/test/audit-triggers.test.ts`,
  `packages/db/test/support/actor.ts`
- Modify (tests of R1-02, lead agent ruling 4): `create-drive.test.ts` (TC-R1-02-16, -24),
  `other-server.test.ts` (TC-R1-02-25), `drive-connections.test.ts` (TC-R1-02-28, -37),
  `migrate-drives.test.ts` (TC-R1-02-45), `privileges.test.ts` (TC-R1-02-54),
  `drive-column.test.ts` (TC-R1-02-67), and each other test that writes a data table as `prb_app`

**Interfaces:**

- Produces (SQL):
  - common part: `audit_copy` with `grant select, insert on audit_copy to prb_app`;
  - central part: `audit_chain_check` with `grant select, insert on audit_chain_check to prb_app`;
  - `audit_record_change()` trigger function, `security definer`,
    `set search_path = public, pg_temp`, `set timezone = 'UTC'`, `set extra_float_digits = 1`. It
    inserts 1 row into `audit_change`: `table_name` = `TG_TABLE_NAME`, `operation` = `TG_OP`,
    `row_key` = the object of the columns named in `TG_ARGV` (from `new`, or from `old` for
    `DELETE`; null for `TRUNCATE` and for a table with no primary key), `old_row` =
    `to_jsonb(old)` (`UPDATE`, `DELETE`), `new_row` = `to_jsonb(new)` (`INSERT`, `UPDATE`).
    The actor columns: when `session_user = 'prb_app'`, they come from the 7 transaction settings
    (`nullif(current_setting('prb.actor_id', true), '')` and so on; `prb.ip` cast to `inet`), and
    an empty `prb.actor_role` gives `raise exception 'audit_context_missing' using errcode =
'42501'`. For each other login, the actor columns are null;
  - `audit_ensure_triggers() returns void` (owner only): for each base table (`relkind = 'r'`) of
    schema `public` except `audit_event` and `audit_change` that has no trigger `audit_row` or
    `audit_truncate`, it makes them. The arguments of `audit_row` are the primary key columns in
    key order. This is the only `execute format(...)` of the item. Its names come from the catalog
    (`%I`), never from a caller. It does not enable a disabled trigger;
  - `audit_trigger_problems() returns table (table_name text, problem text)`,
    `grant execute ... to prb_app`: one row for each data table without an enabled (`tgenabled` in
    `'O'`, `'A'`) `audit_row` or `audit_truncate`, and for each audit table without an enabled
    `audit_stamp`, `audit_guard_row` or `audit_guard_stmt`. `problem` is the trigger name;
  - the last statement of each file: `select audit_ensure_triggers();`
- Produces (TypeScript, `@prb/db`):
  - `DbErrorCode` and `MigrationErrorCode` get `'audit_trigger_disabled'`;
  - `ensureAuditTriggers(trx: Transaction<unknown>, migration: string): Promise<void>` in
    `audit-triggers.ts`: if `to_regprocedure('public.audit_ensure_triggers()')` is not null, call
    `audit_ensure_triggers()`, then read `audit_trigger_problems()`. 1 or more rows →
    `throw new MigrationError('audit_trigger_disabled', { migration })`;
  - `runMigrations` calls `ensureAuditTriggers(trx, file.name)` after `executeMigrationSql` of each
    file and before the insert into `schema_migration`. A `MigrationError` from it is thrown as it
    is (not as `migration_failed`);
  - `schema.ts`: table types `AuditEventTable`, `AuditChangeTable`, `AuditCopyTable`,
    `AuditChainCheckTable` in `CentralDatabase` and `DriveDatabase`.
- Produces (test support, `packages/db/test/support/actor.ts`):
  - `withTestActor<T>(client: pg.Client, fn: () => Promise<T>): Promise<T>`: `begin`, then
    `select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system',
true)`, then `fn`, then `commit` (`rollback` on an error);
  - `inTestActor<DB, T>(db: Kysely<DB>, fn: (trx: Transaction<DB>) => Promise<T>): Promise<T>`: the
    same in `db.transaction()`.
    `@prb/db` cannot use `withAudit` (plan change P2). These helpers make the same `set_config`
    calls.

- [ ] **Step 1: Write the failing tests** in `audit-triggers.test.ts` (state: `drive_a`, `drive_b`).
  - `TC-R1-03-21`: in `prb_central` and `prb_drive_drive_a`, read each base table of `public` and
    its triggers. Central data tables: `drive_database`, `schema_migration`, `audit_copy`,
    `audit_chain_check`. Drive data tables: `application`, `drive_column`, `schema_migration`,
    `audit_copy`. Each has an enabled `audit_row` (`AFTER`, `FOR EACH ROW`, `INSERT`, `UPDATE`,
    `DELETE`) and an enabled `audit_truncate` (`TRUNCATE`, statement). `audit_event` and
    `audit_change` have `audit_guard_row`, `audit_guard_stmt` and `audit_stamp`, and no
    `audit_row`. `audit_trigger_problems()` returns 0 rows.
  - `TC-R1-03-27`: rows `A-0001` and `A-0002` (inserted as admin). A drive folder with
    `9207_test_truncate` (`truncate application`). `migrateAllDrives()`. `application` of `drive_a`
    is empty. 1 new `audit_change` row: `table_name` `application`, `operation` `TRUNCATE`,
    `db_user` `prb_migrator`. The 2 older `INSERT` rows still have `new_row.application_no`
    `A-0001` and `A-0002`.
  - `TC-R1-03-28`: as admin, `update application set caste = 'OBC-A' where application_no =
'A-0001'`. As `prb_migrator` with `set role prb_owner`, the update to `SC`. 2 new
    `audit_change` rows; `db_user` = the user of the admin URL, then `prb_migrator`; `actor_id`,
    `actor_role`, `ip`, `device`, `request_id` null; `old_row.caste` and `new_row.caste` correct.
  - `TC-R1-03-29`: `createDriveDatabase({ code: 'drive_n' })`. `audit_change` of `prb_central` has
    2 new rows for `drive_database` with `row_key` `{"drive_code": "drive_n"}`: `INSERT` with
    `new_row.state` `creating`, then `UPDATE` with `new_row.state` `ready`; both `db_user`
    `prb_migrator`.
  - `TC-R1-03-30`: a drive folder with `9206_test_new_table` (the text of the test case, no trigger
    statement). `migrateAllDrives()`. `t_new` has the enabled triggers of TC-R1-03-21 in `drive_a`
    and `drive_b`. In `withTestActor` as `prb_app`, insert `{ v: 'x' }` into `t_new` of `drive_a`.
    1 new `audit_change` row: `table_name` `t_new`, `operation` `INSERT`, `new_row`
    `{"id": 1, "v": "x"}`, `row_key` `null` (no primary key). The same file as `9006_...` in a
    central folder gives the same result in `prb_central`.
  - `TC-R1-03-31`: a drive folder with `9208_test_disable` (`alter table application disable
trigger all`) and a central folder with `9008_test_disable` (on `drive_database`).
    `migrateAllDrives()` returns `status: 'failed'`, `failedDrive: 'drive_a'`,
    `reason: 'audit_trigger_disabled'`, `migration: '9208_test_disable'`. `migrateCentral` throws
    `MigrationError` with `code: 'audit_trigger_disabled'`. The triggers are enabled. No
    `schema_migration` row for these files.
  - `TC-R1-03-44`: `A-0001` in `drive_a`. As `prb_app` with no context: `update application set
post = 'SI' where application_no = 'A-0001'` and `insert into application (application_no,
name) values ('A-0010', 'X')` → each `42501` with the message `audit_context_missing`. `A-0001`
    does not change. `A-0010` does not exist.
  - `TC-R1-03-45`: as `sql_writer_1`, in 1 transaction: the 7 `set_config` calls with the values of
    `ctx1`, then `update application set post = 'SI' where application_no = 'A-0001'`. The update
    works. The `audit_change` row has `db_user` `sql_writer_1`, and `actor_id`, `actor_role`, `ip`,
    `device`, `request_id` null.
  - Add `'audit_trigger_problems()'` to `APP_FUNCTIONS` of the TC-R1-03-19 test.
  - In the same commit, change the R1-02 tests of "Files" so that each write of a data table as
    `prb_app` runs in `withTestActor` or `inTestActor`. Keep the names and the assertions. These
    tests still pass before the code step.
- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. TC-R1-03-21: no trigger
      `audit_row`. TC-R1-03-44: the update works. TC-R1-03-31: `status` is `ok`. The R1-02 tests
      pass. Commit: `git commit -m "test(red): TC-R1-03-21, -27..31, -44, -45; R1-02 writes with an actor"`.
- [ ] **Step 3: Write the SQL and the TypeScript** of "Produces".
- [ ] **Step 4: Run** `pnpm --filter @prb/db test`. Expected: PASS. If an R1-02 test fails with
      `audit_context_missing`, it writes as `prb_app` without the helper: change the test, not the
      trigger.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): audit triggers on all data tables, actor context"`

---

### Task 6: The package `@prb/audit` and the check of the actor context

**Files:**

- Create: `packages/audit/package.json` (name `@prb/audit`, `main`/`types`/`exports`/`files` as
  `@prb/db`, without `migrations`), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`
  (as `@prb/db`: own containers, `thresholds: { lines: 80 }`), `turbo.json` (as `packages/db`)
- Create: `packages/audit/src/index.ts`, `src/errors.ts`, `src/context.ts`,
  `packages/audit/test/context.test.ts`
- Create: `packages/test-world/package.json` (name `@prb/test-world`, private; the scripts of
  `@prb/testing`), its `tsconfig` files and an empty `src/index.ts` (Task 7 fills it)
- Modify: `packages/repo-tests/src/db-boundaries.test.ts`, `packages/repo-tests/package.json`

Dependencies of `@prb/audit`: `@prb/config`, `kysely`, `pg`, `pg-connection-string`, `zod`,
`@aws-sdk/client-s3`. Dev dependencies: `@prb/db`, `@prb/test-world`, `@prb/testing`, `@types/pg`,
`pg-copy-streams`, `@types/pg-copy-streams`. Dependencies of `@prb/test-world`: `@prb/db`,
`@prb/testing`, `pg`, `@testcontainers/postgresql`. `@prb/test-world` does not depend on
`@prb/audit` (no cycle).

**Interfaces:**

- Produces:

```ts
export const ACTOR_ROLES = [
  'candidate',
  'prb_user',
  'prb_admin',
  'super_admin',
  'vle_operator',
  'anonymous',
  'system',
] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export interface AuditContext {
  actorId: string | null;
  actorRole: ActorRole;
  action: string;
  objectType?: string | null;
  objectId?: string | null;
  oldValue?: unknown; // JSON value
  newValue?: unknown; // JSON value
  ip: string | null; // null only with actorRole 'system'
  device?: string | null;
  reason?: string | null;
  orderNo?: string | null;
  requestId?: string | null;
  reasonRequired?: boolean;
}

export type AuditErrorCode =
  | 'invalid_actor_role'
  | 'invalid_action'
  | 'reason_required'
  | 'reason_too_long'
  | 'order_no_too_long'
  | 'invalid_ip';
export class AuditError extends Error {
  readonly code: AuditErrorCode;
} // message = code

// Returns a copy with `device` cut to 512 code points. Throws AuditError. Reads no other field.
export function validateAuditContext(context: AuditContext): AuditContext;
```

Rules of `validateAuditContext`: `actorRole` is exactly one of `ACTOR_ROLES`; `action` has 1 to 100
code points; with `reasonRequired`, a `reason` or an `orderNo` with 1 or more characters that are
not spaces must be there; `reason` 1001 or more code points → `reason_too_long`; `orderNo` 101 or
more → `order_no_too_long`; `ip`: `isIP(ip) !== 0` of `node:net`, or null with `actorRole`
`system`. Count code points with `[...text].length`.

- [ ] **Step 1: Write the failing tests** in `context.test.ts` (unit, no database).
  - `TC-R1-03-37` (`it.each`): `ctx1` with each of the 7 roles → accepted. `admin`, `CANDIDATE`,
    `` (empty), `candidate ` (space at the end) → `AuditError` with `code: 'invalid_actor_role'`.
    `action` empty and 101 times `a` → `code: 'invalid_action'`. 100 times `a` → accepted.
  - `TC-R1-03-39`: with `reasonRequired: true`: `reason` `a`, 1000 times `a`, 1000 times `ক` →
    accepted. 1001 times `a`, 1001 times `ক` → `code: 'reason_too_long'`. `orderNo` 100 times `9`
    → accepted; 101 times `9` → `code: 'order_no_too_long'`.
  - `TC-R1-03-40`: `ip` `203.0.113.7`, `2001:db8::1`, `::ffff:127.0.0.1`, and `null` with
    `actorRole: 'system'` → accepted. `999.1.1.1`, `` (empty), `1.2.3.4, 5.6.7.8`,
    `1.2.3.4'); drop table audit_event; --` → `code: 'invalid_ip'`. Extra: `null` with
    `actorRole: 'candidate'` → `invalid_ip`.
  - Change `TC-R1-02-04` in `db-boundaries.test.ts` (lead agent ruling 2): keep the check of
    `apps/api/src` and `apps/worker/src`. Add: no file of `packages/audit/src` contains one of the
    same 10 words (`@prb/db` included). This test passes when `packages/audit/src` has 1 or more
    files.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/audit test`. Expected: FAIL,
      `validateAuditContext` is not exported. Commit:
      `git commit -m "test(red): TC-R1-03-37, TC-R1-03-39, TC-R1-03-40; TC-R1-02-04 for @prb/audit"`.
- [ ] **Step 3: Implement** `errors.ts` and `context.ts`, and export them from `index.ts`.
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test` and `pnpm --filter @prb/repo-tests test`.
      Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): package @prb/audit with the actor context check"`

---

### Task 7: `withAudit`, and the test world

**Files:**

- Create: `packages/audit/src/with-audit.ts`, `packages/audit/test/with-audit.test.ts`
- Create: `packages/test-world/src/world.ts`, `clients.ts`, `errors.ts`, `folders.ts`,
  `second-server.ts`, `seed.ts`, `world.test.ts`; modify `src/index.ts`
- Modify: `packages/audit/src/index.ts`

**Interfaces:**

- Consumes: `validateAuditContext` (Task 6); the SQL of Tasks 2 to 5; `bootstrapRoles`,
  `migrateCentral`, `migrateAllDrives`, `createDriveDatabase`, `addDriveColumn`,
  `refreshFlatViews` of `@prb/db` (in tests only).
- Produces (`@prb/audit`):

```ts
// One transaction. It sets the 7 transaction settings, runs fn, then inserts 1 audit_event row.
// An error of fn or of the insert rolls back all of it. fn is not called when the context is bad.
export function withAudit<DB, T>(
  db: Kysely<DB>,
  context: AuditContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T>;
```

The settings are set with one statement of 7 `set_config(name, value, true)` calls (a null value
is `''`). The `audit_event` insert gives `actor_id`, `actor_role`, `action`, `object_type`,
`object_id`, `old_value`, `new_value`, `ip`, `device`, `reason`, `order_no`, `request_id` as
parameters. It gives no `recorded_at`, `db_user`, `txid`, `id` or link column.

- Produces (`@prb/test-world`, a copy of the support of `packages/db/test/support` on the public
  functions of `@prb/db`; plan change P3):

```ts
export interface AuditWorld {
  adminUrl: string; host: string; port: number; migratorUrl: string; appUrl: string;
  urlFor(user: string, password: string, database: string): string;
  admin(database: string): Promise<pg.Client>;
  as(user: string, password: string, database: string): Promise<pg.Client>;
  appDb(database: string, poolMax?: number): Kysely<unknown>; // prb_app; the world destroys it
  stateA(...moreDrives: string[]): Promise<void>; // drive_a, drive_b, more; then link()
  stateU(): Promise<void>; // only the 0001 files: prb_central and prb_drive_drive_a
  link(database?: string): Promise<Record<string, number>>; // as prb_app: audit_link for both tables
  guardOff<T>(database: string, fn: (admin: pg.Client) => Promise<T>): Promise<T>;
  sqlUser1(): Promise<void>; sqlWriter1(): Promise<void>; // the logins of the test-case file
  stop(): Promise<void>;
}
export function startAuditWorld(): Promise<AuditWorld>;
export const CTX1: {...}; // ctx1 of the test-case file (a plain object, no type of @prb/audit)
// Inserts linked rows with the guard off. The caller gives the hash function (auditHash).
export function seedLinkedRows(world: AuditWorld, database: string, table: 'audit_event' | 'audit_change',
  rows: readonly SeedRow[], hash: (row: Record<string, unknown>) => string): Promise<void>;
export { rejection, sqlState, testFolder, startSecondServer, withAdmin, withLogin };
```

`guardOff` runs `set session_replication_role = replica` in an admin session, then `fn`.
`SeedRow` = `{ seq: number; linkedAt: string; recordedAt?: string; values?: Record<string, unknown> }`.
`seedLinkedRows` gives `id` = `seq`, `db_user` `prb_app`, `txid` `1000 + seq`, and continues the
chain from the highest `seq` of the table.

- [ ] **Step 1: Write the failing tests.** State `A` for each file (`stateA()`), `drive_a` through
      `world.appDb('prb_drive_drive_a')`.
  - In `world.test.ts`: `TC-R1-03-51 state A has the audit tables and no unlinked row`: after
    `stateA()`, each of `prb_central`, `prb_drive_drive_a`, `prb_drive_drive_b` has both audit
    tables and no row with `seq is null`.
  - In `with-audit.test.ts`:
    - `TC-R1-03-22`: `withAudit(drive_a, CTX1, ...)` inserts `{ application_no: 'A-0001', name:
'Rahim Sk' }`. 1 new `audit_change` row: `table_name` `application`, `operation` `INSERT`,
      `row_key` `{"id": <id>}`, `old_row` null, `new_row` the full row (`application_no` `A-0001`,
      `name` `Rahim Sk`, `extra_fields` `{}`), `db_user` `prb_app`, `actor_id` `cand-0001`,
      `actor_role` `candidate`, `ip` `203.0.113.7`, `device` `Mozilla/5.0 (Linux; Android 14)`,
      `request_id` `req-0001`.
    - `TC-R1-03-23`: set `payment_state` = `paid`. 1 new row: `UPDATE`, `old_row.payment_state`
      null, `new_row.payment_state` `paid`, all other keys equal.
    - `TC-R1-03-24`: with action `application.delete`, delete `A-0001`. 1 new row: `DELETE`,
      `old_row` the full row (`payment_state` `paid`), `new_row` null.
    - `TC-R1-03-25`: rows `A-0001` to `A-0003`. Record `max(id)` (`i`) and `max(seq)` (`n`).
      `update application set post = 'SI'` → 3 new rows with `id` > `i`, 1 for each `row_key`, the
      same `txid`, `seq` null. `update application set post = 'X' where false` → no new row.
      `world.link('prb_drive_drive_a')` → the 3 rows have `seq` `n + 1` to `n + 3` in `id` order.
      Other test: `copy application (application_no, name) from stdin` (with `pg-copy-streams` on
      the connection of the transaction) with `A-0004`, `A-0005` → 2 rows `INSERT`. Other test:
      the upsert of the test case → 1 row `UPDATE` with `new_row.name` `R`.
    - `TC-R1-03-26`: `update application set payment_state = payment_state where application_no =
'A-0001'` → 1 new row `UPDATE` with `old_row` equal to `new_row`.
    - `TC-R1-03-32`: `fn` inserts `A-0005` then throws `new Error('stop')` → it throws `stop`; the
      counts of `application`, `audit_event`, `audit_change` do not change. Other test: as admin,
      add to `audit_change` the constraint `check (table_name <> 'application')`; `withAudit` with
      an `fn` that inserts `A-0006` → it throws with SQLSTATE `23514`; `A-0006` is not there; no
      new `audit_event` row. Remove the constraint in `finally`.
    - `TC-R1-03-35`: `reason` = `x'); delete from audit_change; --`, `name` = `Rahim'); delete
from audit_change; --`, `extra_fields` = `{"note": "'; truncate audit_event; --"}`. The
      insert works; `new_row` has these values exactly; `audit_event.reason` is the given text;
      the count of `audit_change` is the old count plus 1; `audit_event` is not empty.
    - `TC-R1-03-36`: `t0`, `withAudit(drive_a, CTX1, fn)` where `fn` sets `payment_state` = `paid`
      for `A-0001` and `A-0002`, `t1`. 1 new `audit_event` row with each value of the test case
      (`old_value` `{"payment_state": null}`, `new_value` `{"payment_state": "paid"}`, `db_user`
      `prb_app`, `t0` <= `recorded_at` <= `t1`, `reason` and `order_no` null). 2 new
      `audit_change` rows with the same `txid`, `request_id`, `actor_id`, `actor_role`, `ip`,
      `device`.
    - `TC-R1-03-38`: `reasonRequired: true` with (a) nothing, (b) `reason: ''`, (c) `reason: '   '`
      → `AuditError` `reason_required`; the spy `fn` was not called; no new audit row; `caste`
      does not change. (d) `reason: 'Correction by board order'` → the row has that `reason`. (e)
      only `orderNo: 'PRB/2026/ORD-17'` → `order_no` set, `reason` null.
    - `TC-R1-03-41`: `device` (a) 512 times `M` → the same; (b) 600 times `M` → the first 512; (c)
      511 times `M` then `কখ` → 511 times `M` and `ক`; (d) `Mozilla'); delete from audit_event;
--` → exactly the text.
    - `TC-R1-03-42`: `CTX1` plus `recordedAt: '2020-01-01T00:00:00Z'` (cast) → `recorded_at`
      within 5 s of the database time.
    - `TC-R1-03-43`: `world.appDb('prb_drive_drive_a', 1)`. `withAudit(CTX1)` updates `A-0001`;
      then the second context of the test case updates `A-0002`. The `audit_change` row of
      `A-0002` has `actor_id` `staff-7`, `ip` `198.51.100.4`, `request_id` `req-0002`. Then
      `select current_setting('prb.actor_id', true)` (and the 6 others) out of a transaction →
      each is `''` or null.
    - `TC-R1-03-50`: `stateA('drive_n')`. `withAudit(<drive_n>, CTX1, ...)` inserts `N-0001`.
      Before the link: the `audit_event` row has `seq` and `prev_hash` null. After
      `world.link('prb_drive_drive_n')`: `seq` `1`, `prev_hash` 64 times `0`. The `audit_change`
      row with the lowest `id` has `seq` `1` and `prev_hash` 64 times `0`.
    - `TC-R1-03-103`: 5 unlinked rows. Session L (`prb_app`): `begin; select
audit_link('audit_change');` (no commit). 10 other `prb_app` pools, each with
      `set lock_timeout = '1s'`, call `withAudit` that inserts `A-0101` to `A-0110` → no error
      (no `55P03`). L commits → the 5 old rows are linked. `world.link()` → the 10 new rows have
      the next 10 `seq` values.
    - `TC-R1-03-03`: read the privileges of `prb_app` and `prb_read` on each table and view of
      `prb_central` and `prb_drive_drive_a`: the values of the test case (and `SELECT`, `INSERT`
      only on the 2 audit tables, `audit_copy` and `audit_chain_check`). Then, in
      `withAudit(drive_a, CTX1, ...)`, the 4 statements of TC-R1-02-54 → each on exactly 1 row.
    - `TC-R1-03-05`: `addDriveColumn('drive_a', 'x_height_cm', 'integer', { url: migratorUrl })`
      and `refreshFlatViews('drive_a', ['father_occupation'], { url: migratorUrl })`. In
      `withAudit`, set `x_height_cm` = `170` for `A-0001` as `prb_app` → 1 row. `v_application`
      has only `SELECT` for `prb_app` and `prb_read`. `audit_change` has the 2 rows of the test
      case (`drive_column` `INSERT` by `prb_migrator`; `application` `UPDATE` with
      `new_row.x_height_cm` `170`, `db_user` `prb_app`, `actor_id` `cand-0001`).
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test` and `pnpm --filter @prb/test-world test`.
      Expected: FAIL, `withAudit` is not exported (the world test passes; record that in the
      commit message). Commit: `git commit -m "test(red): TC-R1-03-03, -05, -22..26, -32, -35, -36, -38, -41..43, -50, -51 (world), -103"`.
- [ ] **Step 3: Implement `withAudit`.**
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): withAudit sets the actor context and writes the audit event"`

---

### Task 8: The canonical text and `auditHash`

**Files:**

- Create: `packages/audit/src/canonical-json.ts`, `src/hash.ts`, `src/connection.ts`, `src/rows.ts`
- Create: `packages/audit/test/hash.unit.test.ts`, `packages/audit/test/hash.test.ts`
- Modify: `packages/audit/src/index.ts`

**Interfaces:**

- Produces:

```ts
export type AuditTable = 'audit_event' | 'audit_change';
export class JsonNumber {
  readonly source: string;
} // the text of a JSON number, not changed
export type JsonValue =
  null | boolean | string | JsonNumber | JsonValue[] | { [key: string]: JsonValue };
// JSON.parse with the source text of each number (reviver argument `context.source`, Node.js 24).
export function parseLossless(text: string): JsonValue;
export function canonicalJson(value: JsonValue): string; // the jsonb::text rules of this plan

export const AUDIT_EVENT_COLUMNS: readonly string[]; // the 19 hash columns
export const AUDIT_CHANGE_COLUMNS: readonly string[]; // the 19 hash columns
export type AuditRow = Record<string, unknown>; // the columns of one audit row
// The table is audit_change when the row has the key `operation`, else audit_event.
export function auditHash(row: AuditRow): string;
// One line of a copy: the canonical text of the hash columns and `hash`.
export function auditLine(row: AuditRow): string;
export function parseAuditLine(line: string): AuditRow; // lossless

// connection.ts (not exported from index.ts)
export function parseConnectionUrl(url: string): ConnectionTarget;
export function openDatabase(target: ConnectionTarget, poolMax: number): Kysely<unknown>;
export function isUnavailable(error: unknown): boolean;
// rows.ts (not exported from index.ts): linked rows with seq > afterSeq, in seq order, as the
// text to_jsonb(t)::text, read in a transaction with set_config('TimeZone', 'UTC', true).
export function readLinkedLines(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: number,
  limit: number,
): Promise<string[]>;
```

`auditHash` accepts for `id`, `seq`, `txid`: a string of digits, a safe integer, a `bigint` or a
`JsonNumber`. For `linked_at` and `recorded_at`: a string `YYYY-MM-DDTHH:MM:SS[.f]` with `Z` or
`+00:00` (it never uses `Date`: a `Date` has no microseconds). For a JSON column: a `JsonValue`,
or a plain value whose numbers are written as `String(n)` (a number that `String` writes with an
exponent is refused with `TypeError`). A missing key is null. `connection.ts` has the same rules
as `packages/db/src/connection.ts` (plan change P4).

- [ ] **Step 1: Write the failing tests.**
  - `hash.unit.test.ts`, `TC-R1-03-52`: the fixed row of the test case. `auditHash(row)` is equal
    to the constant `EXPECTED` of the test. Get the constant 1 time from the database: in a test
    container with state `A`, as admin,
    `select audit_row_hash('audit_event', $1::jsonb)` with the row as JSON
    (`linked_at` `2026-12-06T04:46:00+00:00`, `recorded_at` `2026-12-06T04:45:30.123456+00:00`,
    `id`, `seq`, `txid` as numbers). Write the result into the test with a comment that tells how
    it was made. Then: 1 change of each of the 19 fields (`id`, `seq`, `linked_at` included) gives
    another value. `old_value` `{ a: 'রহিম', b: 1 }` gives the same value as `{ b: 1, a: 'রহিম' }`.
    Extra unit checks of `canonicalJson`: key order by byte length then bytes (`{"b": 1, "aa":
2}`), `{}`, `[]`, nested values, the string `"\u0001\n\"ক"`, the numbers `100.50` and
    `9007199254740993` through `parseLossless`.
  - `hash.test.ts` (state `A`):
    - `TC-R1-03-06` (central) and `TC-R1-03-07` (drive), `it.each`: record `max(id)` (`i1`, `i2`),
      `max(seq)` (`n1`, `n2`) and the `hash` of the last linked row (`h1`, `h2`). As `prb_app`, the
      2 inserts of the test case. Before the link: `id` > `i1` / `i2`, `db_user` `prb_app`, the 4
      link columns null. After `world.link(database)`: `seq` = `n1 + 1` / `n2 + 1`, `prev_hash` =
      `h1` / `h2`, `hash` matches `^[0-9a-f]{64}$` and is equal to
      `auditHash(parseAuditLine(<line of the row>))`, `linked_at` not null.
    - `TC-R1-03-51`: 10 `withAudit` inserts (`A-0001` to `A-0010`), then `world.link`. Read all
      `audit_change` lines with `readLinkedLines`. No row has `seq` null. `seq` is 1 to n with no
      gap. `prev_hash` = the `hash` of `seq - 1`. `hash` = `auditHash(row)`. `linked_at` does not
      decrease. In the rows with the same `linked_at`, the `seq` order is the `id` order.
    - `TC-R1-03-105`: 1 unlinked `audit_change` row `u` from `withAudit`. Record all audit rows,
      `n`, `h`. As each of `prb_app`, `sql_user_1`, `prb_migrator`, and `prb_migrator` with
      `set role prb_owner`: the 5 statements of the test case, each in its own transaction → each
      `42501`. The rows are the recorded rows; `u` has `seq` null. After `world.link`: `u` has
      `seq` `n + 1`, `prev_hash` `h`, `hash` = `auditHash(row)`; its other columns are the recorded
      values.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL, `auditHash` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-06, -07, -51, -52, -105"`.
- [ ] **Step 3: Implement** the 4 source files.
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test`. Expected: PASS. If `auditHash` is not equal
      to the database hash for a row, repair `canonicalJson`. Do not change the SQL function.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): auditHash gives the hash of the database"`

---

### Task 9: `checkAuditChain` (the chain, without the copies)

**Files:**

- Create: `packages/audit/src/chain-check.ts`, `src/databases.ts`,
  `packages/audit/test/chain-check.test.ts`
- Modify: `packages/audit/src/index.ts`

**Interfaces:**

- Produces:

```ts
export type ChainReason =
  | 'hash_mismatch'
  | 'prev_hash_mismatch'
  | 'missing_row'
  | 'copy_mismatch'
  | 'trigger_missing'
  | 'unlinked_row_too_old';
export interface ChainCheckResult {
  status: 'ok' | 'broken';
  checkedRows: number;
  lastSeq: number | null;
  firstBrokenSeq: number | null;
  oldestUnlinkedId: string | null; // a bigint as text
  reason: ChainReason | null;
  triggerTable: string | null; // the table of a trigger_missing result (plan change P6)
}
export interface ChainCheckOptions {
  url: string; // CENTRAL_DATABASE_URL (login prb_app)
  database: string; // 'prb_central' or 'prb_drive_<code>'
  table: AuditTable;
  unlinkedMaxAgeMinutes?: number; // default 60
}
export function checkAuditChain(options: ChainCheckOptions): Promise<ChainCheckResult>;

// databases.ts (not exported from index.ts)
export interface AuditDatabaseRef {
  database: string;
  driveCode: string | null;
  host: string;
  port: number;
  state: 'ready' | 'creating' | 'failed';
}
export interface AuditDatabases {
  central: Kysely<unknown>;
  list(): Promise<AuditDatabaseRef[]>; // prb_central first, then drive_database in "C" order
  open(ref: AuditDatabaseRef): Kysely<unknown>; // pool of 2; the user and password of the URL
  close(): Promise<void>;
}
export function openAuditDatabases(centralDatabaseUrl: string): AuditDatabases;
```

`checkAuditChain` only reads. The steps, in this order (the first problem is the result):

1. `audit_trigger_problems()` of the database. A row for a data table → the result of
   `audit_change` is `broken`, `trigger_missing`, `triggerTable` = that table. A row for an audit
   table → the result of that audit table. `checkedRows` `0`, `lastSeq` null.
2. Read the linked rows in `seq` order with `readLinkedLines` (1000 rows for each query, no long
   transaction). For each row: `seq` is not the `seq` before plus 1 (the first: not `1`) →
   `missing_row`, `firstBrokenSeq` = the expected `seq`. `hash` is not `auditHash(row)` →
   `hash_mismatch`. `prev_hash` is not the `hash` before (the first: not 64 times `0`) →
   `prev_hash_mismatch`.
3. The expected last `seq` = `max(last_seq)` of `audit_chain_check` of the central database for
   this database and table. The last `seq` that was read is lower → `missing_row`,
   `firstBrokenSeq` = the last read `seq` plus 1.
4. An unlinked row whose `recorded_at` is older than the database time minus
   `unlinkedMaxAgeMinutes` → `unlinked_row_too_old`, `oldestUnlinkedId` = the lowest such `id`,
   `firstBrokenSeq` null.

- [ ] **Step 1: Write the failing tests** in `chain-check.test.ts` (state `A`; `check(table)` =
      `checkAuditChain({ url: world.appUrl, database: 'prb_drive_drive_a', table })`).
  - `TC-R1-03-90 direct update is audited` (Review Focus 3): `A-0001` inserted with
    `withAudit(CTX1)`. As `sql_writer_1`, `update application set payment_state = 'paid' where
application_no = 'A-0001'` → 1 row. 1 new `audit_change` row: `table_name` `application`,
    `operation` `UPDATE`, `row_key` `{"id": <id>}`, `old_row.payment_state` null,
    `new_row.payment_state` `paid`, `db_user` `sql_writer_1`, `actor_id` and `actor_role` null.
    After `world.link`: both checks return `status: 'ok'`.
  - `TC-R1-03-91 deleted audit row fails chain check` (Review Focus 3): a new drive with 5 audited
    changes (`audit_change` `seq` 1 to 5); the check is `ok`. `guardOff`: `delete from audit_change
where seq = 3` → `status: 'broken'`, `firstBrokenSeq: 3`, `reason: 'missing_row'`. Other test
    (database reset): as `prb_migrator` with `set role prb_owner`, `alter table audit_change
disable trigger audit_guard_row`, `... disable trigger audit_guard_stmt`, `grant delete on
audit_change to prb_owner`, delete `seq` 3, enable both triggers → the same result.
  - `TC-R1-03-20 a forged insert is linked at the end of the chain`: the insert of Task 3, then
    `world.link`: `seq` = `n + 1` (only 1 row has `seq` 1), `prev_hash` = `h`, `hash` =
    `auditHash(row)`, `linked_at` within 5 s of the database time; `check('audit_event')` `ok`.
  - `TC-R1-03-33`: `withAudit` with `reason` `ভুল সংশোধন` and `reasonRequired: true` inserts the 4
    names (`রহিম শেখ`, `শেখ রহমান`, `Sk.  Rahaman `, `Shaikh Rahman`); the first row has
    `extra_fields` `{"father_name": "করিম শেখ"}`. `new_row.name` of each row is exactly the name
    (compare the code points). `new_row.extra_fields.father_name` is `করিম শেখ`.
    `audit_event.reason` is `ভুল সংশোধন`. Both checks `ok`.
  - `TC-R1-03-34`: 2 pools call `withAudit` at the same time (`Promise.all`): `payment_state` =
    `paid` and `failed` for `A-0001`. No error. 2 new `audit_change` rows. After the link: the
    `old_row.payment_state` of the row with the higher `seq` is the `new_row.payment_state` of the
    other; its `new_row.payment_state` is the value in `application`. The check is `ok`.
  - `TC-R1-03-49`: `withAudit(CTX1)` with an `fn` that updates `A-0001` then throws a test network
    error → no row. The same call 2 more times with an `fn` that works → each adds 1
    `audit_event` row with `request_id` `req-0001` and its own `txid`. The check is `ok`.
  - `TC-R1-03-53`: a `prb_app` pool whose connections run `set TimeZone = 'Asia/Kolkata'`,
    `set DateStyle = 'SQL, DMY'`, `set extra_float_digits = 0`; in `withAudit`, insert `A-0020`
    with `fee` `100.50`. As admin, insert `A-0021` with `id` = `9007199254740993`
    (`overriding system value`). Link. The check is `ok`. In the line of each row
    (`parseAuditLine`): `new_row.fee` has the source `100.50`; `new_row.id` of `A-0021` has the
    source `9007199254740993`. `auditHash` of each row is its `hash`.
  - `TC-R1-03-54`: record `n` of each table. 20 pools, each 50 times `withAudit` with 1 insert. A
    21st session runs `world.link` each 200 ms. Then 1 more link. Each call ends without error
    (no `40P01`, `40001`, `55P03`). 1000 new rows in each audit table; no `seq` null; `seq` is
    `n + 1` to `n + 1000` with no gap, each 1 time; no 2 rows have the same `prev_hash`. Both
    checks `ok`. Timeout 180 s.
  - `TC-R1-03-55`: record `i`, `n`, `h` of `audit_change`. Session A: `withAudit` inserts
    `A-0030`, waits 1 s, throws. Session B, 100 ms later: `withAudit` inserts `A-0031`. B ends
    before A. `A-0030` and its audit row do not exist. The audit row of `A-0031` has `id` >=
    `i + 2`. After the link: `seq` `n + 1`, `prev_hash` `h`. The check is `ok`.
  - `TC-R1-03-100`: no link after the insert. Record `n` of each table. `withAudit` inserts
    `A-0050`. 1 new row in each table with `id` set and the 4 link columns null. Each check: `ok`
    with `lastSeq` = `n` of its table. After the link: `seq` = `n + 1`, `prev_hash` = the `hash`
    of row `n`, `hash` = `auditHash(row)`, `linked_at` >= `recorded_at`; all other columns are
    equal to the values from before.
  - `TC-R1-03-101`: session A starts `withAudit` that inserts `A-0061` (row `id` `a`) and waits
    for a test signal. Session B inserts `A-0062` (`id` `b` > `a`) and commits. A commits.
    `select audit_link('audit_change')` → `2`; `a` has `seq` `n + 1`, `b` has `n + 2`; the same
    `linked_at`. A second run → `0` for each table, and no column of a row changes. The check is
    `ok`.
  - `TC-R1-03-102 two link calls at the same time`: 1000 unlinked `audit_change` rows (1
    `withAudit` with `insert ... select from generate_series(1, 1000)`). 2 `prb_app` sessions call
    `audit_link('audit_change')` with `Promise.all`. No error (no `40P01`, `40001`). The sum of
    the 2 results is `1000`. `seq` is `n + 1` to `n + 1000`, each 1 time; `prev_hash` = the `hash`
    of `seq - 1`. The check is `ok`.
  - `TC-R1-03-104`: session A inserts `A-0040` (`id` `a`) and waits. Session B inserts `A-0041`
    (`id` `b` > `a`) and commits. Link (run 1): `b` has `seq` `n + 1`; `a` is not visible. A
    commits: `a` has `seq` null. Link (run 2): `a` has `seq` `n + 2` and `prev_hash` = the `hash`
    of `b`. No `seq` null, no gap. The check is `ok`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL, `checkAuditChain` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-20, -33, -34, -49, -53..55, -90, -91, -100..102, -104"`.
- [ ] **Step 3: Implement** `databases.ts` and `chain-check.ts`. `list()` reads `drive_code`,
      `host`, `port`, `database_name`, `state` from `drive_database` with one fixed query.
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): chain check of the audit tables"`

---

### Task 10: The link job function

**Files:**

- Create: `packages/audit/src/jobs/link.ts`, `packages/audit/test/link-job.test.ts`
- Modify: `packages/audit/src/index.ts`

**Interfaces:**

- Produces:

```ts
export interface AuditLogger {
  info(fields: object, message?: string): void;
  error(fields: object, message?: string): void;
}
export interface AuditJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}
export interface AuditLinkEntry {
  database: string;
  table: AuditTable;
  status: 'linked' | 'skipped' | 'unavailable';
  linked?: number;
}
export function runAuditLink(deps: AuditJobDeps): Promise<{ entries: AuditLinkEntry[] }>;
```

For `prb_central` and each drive of `drive_database`: state not `ready` → 2 entries `skipped`. A
database that does not answer (`isUnavailable`) → 2 entries `unavailable` and 1 log line at level
`error` (`event: 'audit_database_unavailable'`, `database`, `drive`); the run continues. Else
`select audit_link(...)` for each table as `prb_app`, in its own transaction → `linked` with the
count. 1 log line at level `info` (`event: 'audit_link_run'`, the sum). A log line holds no URL.
If the central database does not answer, the function throws (BullMQ tries again).

- [ ] **Step 1: Write the failing tests** in `link-job.test.ts`.
  - `TC-R1-03-107 the link run links each database and skips a drive that is not ready`: state `A`
    plus the registry rows `drive_c1` (`creating`) and `drive_f1` (`failed`) (insert them as
    `prb_migrator`, as TC-R1-02-31). Unlinked rows: 2, 3 and 4 `audit_change` rows and 1
    `audit_event` row in `prb_central`, `drive_a`, `drive_b` (direct inserts as `prb_app`). Record
    the count of each audit table. `runAuditLink` with a logger that records. Entries: `linked`
    with `2`, `3`, `4` (`audit_change`) and `1` (`audit_event`); `skipped` for `drive_c1` and
    `drive_f1`. No row has `seq` null. The counts do not change. 1 line at level `info`.
  - `TC-R1-03-107 a drive server that is stopped does not stop the run`: `drive_big` on a second
    server (`startSecondServer`, as TC-R1-02-25) with unlinked rows; stop it. The entries of
    `drive_big` are `unavailable`; the other entries are `linked`; 1 line at level `error` names
    `drive_big`; no log line contains `app-Test-Pw2` or `postgres://`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL, `runAuditLink` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-107 (job function)"`.
- [ ] **Step 3: Implement `runAuditLink`.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): link run for all databases"`

---

### Task 11: The chain check job function

**Files:**

- Create: `packages/audit/src/jobs/chain-check.ts`, `packages/audit/test/chain-check-job.test.ts`
- Modify: `packages/audit/src/index.ts`

**Interfaces:**

- Produces:

```ts
export interface AuditChainCheckEntry extends Omit<ChainCheckResult, 'status'> {
  database: string;
  table: AuditTable;
  status: 'ok' | 'broken' | 'unavailable';
}
export function runAuditChainCheck(
  deps: AuditJobDeps & { unlinkedMaxAgeMinutes: number },
): Promise<{ entries: AuditChainCheckEntry[] }>;
```

For `prb_central` and each `ready` drive: `checkAuditChain` for both tables. A drive that is not
`ready` has no entry. A database that does not answer → 2 entries `unavailable` and 1 `error` log
line that names the drive. For a `broken` entry: 1 `error` log line with `event:
'audit_chain_broken'`, `database`, `table`, `seq` (= `firstBrokenSeq`), `reason`, and
`triggerTable` for `trigger_missing`. For `unlinked_row_too_old`: `event:
'audit_unlinked_too_old'`, `database`, `table`, `id`. A log line holds no value of a row. Then the
function writes 1 `audit_chain_check` row for each entry, in 1 `withAudit` on the central database
with `{ actorId: 'audit-chain-check', actorRole: 'system', action: 'audit.chain_check', ip: null }`.
Then 1 `info` line (`event: 'audit_chain_check_run'`, the counts for each status).

- [ ] **Step 1: Write the failing tests** in `chain-check-job.test.ts` (`run()` =
      `runAuditChainCheck` with a recording logger and `unlinkedMaxAgeMinutes: 60`; each test
      starts from state `A` with 100 audited changes in each of `prb_central`, `drive_a`,
      `drive_b`, made with `seedLinkedRows(..., auditHash)` or with `withAudit` and `world.link`).
  - `TC-R1-03-56 the check run writes its results and they are audited`: `run()`. 1 entry for each
    database and table (6), each `status: 'ok'`. `audit_chain_check` has 6 new rows with `status`
    `ok`, `checked_rows`, `last_seq`. `audit_change` of `prb_central` has their `INSERT` rows with
    `actor_role` `system`. 1 `info` line.
  - `TC-R1-03-57` (`it.each` (a) to (g), database reset for each): `guardOff`: change row `seq` 10
    of `audit_change` of `drive_a`: (a) `new_row` (`payment_state` `paid` → `failed`), (b)
    `reason`, (c) `ip`, (d) `recorded_at` plus 1 s, (e) `db_user`, (f) `linked_at` plus 1 s, (g)
    `id`. `run()`: that entry is `broken`, `firstBrokenSeq: 10`, `reason: 'hash_mismatch'`; the
    other entries `ok`; 1 `error` line with `event` `audit_chain_broken`, `database`
    `prb_drive_drive_a`, `table` `audit_change`, `seq` `10`; the line has no name and no IP
    address of the row.
  - `TC-R1-03-58`: `guardOff`: insert into `audit_event` of `drive_a` a row with `seq` 101,
    `prev_hash` 64 times `f`, `hash` = `auditHash` of it → `broken`, `firstBrokenSeq: 101`,
    `reason: 'prev_hash_mismatch'`.
  - `TC-R1-03-59`: after a first `run()` (`last_seq` 100), `guardOff`: delete `seq` 100 of
    `audit_change` of `drive_a` → `broken`, `firstBrokenSeq: 100`, `reason: 'missing_row'`.
  - `TC-R1-03-60`: after a first `run()`, `guardOff`: `truncate audit_change` in `drive_a` →
    `broken`, `firstBrokenSeq: 1`, `reason: 'missing_row'`.
  - `TC-R1-03-62`: `stateA('drive_n')` → the entry of `prb_drive_drive_n` / `audit_event` is
    `status: 'ok'`, `checkedRows: 0`.
  - `TC-R1-03-63`: as `prb_migrator` with `set role prb_owner`, `alter table application disable
trigger audit_row` in `drive_a`; `run()` → the entry `prb_drive_drive_a` / `audit_change` is
    `broken`, `reason: 'trigger_missing'`; the `error` line names the database and the table
    `application`. Other test: as admin, `drop trigger audit_row on drive_database` in
    `prb_central` → the entry `prb_central` / `audit_change`, the table `drive_database`.
  - `TC-R1-03-64`: `drive_big` on a second server with audit rows; stop it. `run()`: the entries
    of `prb_central` and `drive_a` are `ok`; the entries of `drive_big` are `unavailable`; 1
    `error` line names `drive_big`; no log line has a password or `postgres://`. Start the server,
    `run()`: all entries `ok`.
  - `TC-R1-03-65`: `drive_a` with 20 000 linked `audit_change` rows (`seedLinkedRows`). Record `n`.
    Start `run()`. While it runs, 5 `prb_app` pools do 200 audited inserts in sum, and
    `world.link` runs 2 times. Then `world.link` and `run()` again. Both runs: all entries `ok`.
    No insert fails. No `seq` null. The second run has `lastSeq` = `n + 200` for `audit_change` of
    `drive_a`. Timeout 300 s.
  - `TC-R1-03-109`: `guardOff`: insert the unlinked row `u1` with `recorded_at` = database time
    minus 59 minutes 50 s. `run()`: the entry `prb_drive_drive_a` / `audit_change` is `ok`,
    `checkedRows: 100`, `lastSeq: 100`, `oldestUnlinkedId: null`. Insert `u2` (minus 60 minutes
    10 s). `run()`: `broken`, `reason: 'unlinked_row_too_old'`, `firstBrokenSeq: null`,
    `oldestUnlinkedId` = the `id` of `u2`, `checkedRows: 100`; 1 `error` line with `event`
    `audit_unlinked_too_old`, the database, the table, `id`, and no value of the row.
    `world.link`, `run()`: `ok`, `lastSeq: 102`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL, `runAuditChainCheck` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-56..60, -62..65, -109"`.
- [ ] **Step 3: Implement `runAuditChainCheck`.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): chain check run with results and log events"`

---

### Task 12: The daily write-once copy

Start this task only after Task 1 passed (point N1).

**Files:**

- Create: `packages/audit/src/store.ts`, `src/days.ts`, `src/config.ts`,
  `src/jobs/daily-copy.ts`, `packages/audit/test/daily-copy.test.ts`,
  `packages/audit/test/days.unit.test.ts`
- Modify: `packages/audit/src/index.ts`, `packages/audit/src/errors.ts`

**Interfaces:**

- Consumes: `startObjectStore` (Task 1), `seedLinkedRows`, `auditLine`, `readLinkedLines`,
  `withAudit`.
- Produces:

```ts
export class AuditJobError extends Error {
  readonly code: 'bucket_not_write_once';
} // message = code

export interface AuditS3Config {
  bucket: string;
  endpoint: string | undefined;
  region: string;
  accessKeyId: string | undefined;
  secretAccessKey: string | undefined;
}
export interface AuditStore {
  assertWriteOnce(): Promise<void>; // throws AuditJobError('bucket_not_write_once')
  put(key: string, body: Uint8Array, retainUntil: Date): Promise<void>; // COMPLIANCE
  getOldest(key: string): Promise<Uint8Array | undefined>; // the oldest version, or undefined
  list(prefix: string): Promise<string[]>; // the keys, in byte order
}
export function createS3AuditStore(config: AuditS3Config): AuditStore;

export interface AuditCopyEntry {
  database: string;
  table: AuditTable;
  day?: string; // 'YYYY-MM-DD'
  status: 'copied' | 'already_copied' | 'skipped' | 'unavailable';
}
export function runAuditDailyCopy(
  deps: AuditJobDeps & { store: AuditStore; retentionDays: number },
): Promise<{ entries: AuditCopyEntry[] }>;

// days.ts
export function istDay(at: Date): string; // the IST calendar day 'YYYY-MM-DD'
export function endOfIstDay(day: string): Date; // 00:00 IST of the next day
export function retainUntil(day: string, retentionDays: number): Date;
export function objectKeys(
  database: string,
  table: AuditTable,
  day: string,
): { data: string; manifest: string };
```

`createS3AuditStore` uses `@aws-sdk/client-s3` (`forcePathStyle: true` when `endpoint` is set).
`assertWriteOnce` calls `GetObjectLockConfiguration`. `put` calls `PutObject` with `ObjectLockMode:
'COMPLIANCE'` and `ObjectLockRetainUntilDate`. `getOldest` uses `ListObjectVersions` and the
version with the lowest `LastModified`. The store never calls a delete operation.

The steps of `runAuditDailyCopy`:

1. `store.assertWriteOnce()`. An error → 1 `error` log line and the function throws.
2. `last` = the IST day before `istDay(now())`. For `prb_central` and each drive: not `ready` → 2
   entries `skipped` (no `day`). Not available → 2 entries `unavailable`, 1 `error` line, continue.
3. For each table, in 1 `withAudit` transaction on that database (`actorId: 'audit-daily-copy'`,
   `actorRole: 'system'`, `action: 'audit.copy'`, `ip: null`), after
   `pg_advisory_xact_lock(7263, 11 or 12)`:
   - `from` = the day after the highest `day` of `audit_copy` for the table. With no `audit_copy`
     row: the IST day of `linked_at` of the linked row with the lowest `seq`, or `last` when the
     table has no linked row or that day is after `last`.
   - For each day from `from` to `last`: the rows of the day are the linked rows with `seq` above
     the highest `last_seq` of `audit_copy` and `linked_at` before `endOfIstDay(day)`, in `seq`
     order. The data object is 1 `auditLine` and `\n` for each row (0 bytes for no row). The
     manifest is `{ firstSeq, lastSeq, rowCount, lastHash, sha256 }` (`null`, `null`, `0`, `null`
     for no row). If `store.getOldest(key)` gives bytes: equal bytes → no put; other bytes → the
     function throws. Else `store.put`. First the data object, then the manifest. Then insert the
     `audit_copy` row. Entry `copied`.
   - A day that has its `audit_copy` row gives the entry `already_copied`. A run always gives an
     entry for `last`.
4. 1 `info` line (`event: 'audit_daily_copy_run'`, the counts). A storage error makes the function
   throw; the transaction rolls back, so no `audit_copy` row stays.

- [ ] **Step 1: Write the failing tests.** `S3` = `startObjectStore()`; the bucket
      `prb-audit-test` is made with Object Lock; the store is `createS3AuditStore` with the worker
      keys; `retentionDays: 3650`; `now` is a fixed clock. Valid rows come from
      `seedLinkedRows(..., auditHash)`.
  - `days.unit.test.ts`, `TC-R1-03-69 the day limits are IST`: `istDay` of
    `2026-12-05T18:29:59.999Z` is `2026-12-05`, of `2026-12-05T18:30:00Z` is `2026-12-06`.
    `retainUntil('2026-12-06', 3650)` is `2036-12-03T18:30:00.000Z`. `objectKeys(
'prb_drive_drive_a', 'audit_event', '2026-12-06').data` is
    `audit/prb_drive_drive_a/audit_event/2026/12/06.ndjson`.
  - `daily-copy.test.ts`:
    - `TC-R1-03-67`: `drive_a` with `audit_event` `seq` 1 to 3 and `audit_change` `seq` 1 to 5,
      `linked_at` `2026-12-06T10:00:00+05:30`. Clock `2026-12-07T01:00:00+05:30`. Run. `S3` has
      `audit/prb_drive_drive_a/audit_event/2026/12/06.ndjson` with 3 lines (`seq` 1, 2, 3; each
      line has the 19 hash columns and `hash`) and its manifest `{ firstSeq: 1, lastSeq: 3,
rowCount: 3, lastHash: <hash of seq 3>, sha256: <SHA-256 of the data object> }`. The same for
      `audit_change` with 5 lines. Each object has mode `COMPLIANCE` and retain-until
      `2036-12-03T18:30:00Z` (`GetObjectRetention`). `audit_copy` of `drive_a` has 2 rows for
      `2026-12-06`, and `audit_change` has their `INSERT` rows with `actor_role` `system`.
    - `TC-R1-03-69`: `audit_event` rows with the 5 `linked_at` values of the test case (`seq` 2
      has `recorded_at` `2026-12-05T23:59:30+05:30`). Clock `2026-12-07T01:00:00+05:30`. The copy
      of 2026-12-05 has only `seq` 1. The copy of 2026-12-06 has `seq` 2, 3, 4. No object of
      2026-12-07. `seq` 5 is in no object.
    - `TC-R1-03-70`: rows on 2026-12-04 (4), 2026-12-05 (0), 2026-12-06 (3). Run with the clock at
      01:00 IST of 2026-12-05, 2026-12-06, 2026-12-07. Each row is in exactly 1 object. For
      2026-12-06: `firstSeq` = the `lastSeq` of 2026-12-04 plus 1, and the `prev_hash` of its
      first line = the `lastHash` of 2026-12-04.
    - `TC-R1-03-71`: no audit row on 2026-12-05. Clock `2026-12-06T01:00:00+05:30`. The data
      object of 2026-12-05 has 0 bytes; the manifest has `rowCount: 0`, `firstSeq: null`,
      `lastSeq: null`; both have the retention; `audit_copy` has 1 row with `row_count` `0` for
      each table.
    - `TC-R1-03-72`: after TC-R1-03-67, run again with the same clock. `ListObjectVersions` gives
      1 version for each key. `audit_copy` has 1 row for each table and day. Each entry of
      `drive_a` is `already_copied`.
    - `TC-R1-03-73 two runs at the same time make one copy`: 2 calls of `runAuditDailyCopy` with
      `Promise.all`. 1 version of each object. 1 `audit_copy` row for each table and day. For each
      table, 1 entry is `copied` and the other is `already_copied`.
    - `TC-R1-03-74`: rows on 2026-12-04, 2026-12-05, 2026-12-06; no copy. 1 run with the clock
      `2026-12-07T01:00:00+05:30`. The copies of the 3 days exist; `audit_copy` has their rows in
      day order.
    - `TC-R1-03-75 a put of the manifest that fails 1 time is repaired by the next run`: a store
      that wraps the real store and throws 1 time in `put` of a key that ends with
      `.manifest.json`. The first run throws; no `audit_copy` row for that table. The second run:
      the result of TC-R1-03-67, with exactly 1 version of each object.
    - `TC-R1-03-76`: the bucket `prb-plain` without Object Lock. The run throws `AuditJobError`
      with `code: 'bucket_not_write_once'`. `prb-plain` has no object. `audit_copy` has no row. 1
      `error` line.
    - `TC-R1-03-77`: audited inserts of `রহিম শেখ` and `Sk.  Rahaman ` with real `withAudit` and
      `world.link`; the clock is 01:00 IST of the day after the real day. Read the data object.
      The lines have the names as UTF-8 with the same code points and spaces.
      `auditHash(parseAuditLine(line))` is the `hash` of each line. The SHA-256 of the bytes is the
      `sha256` of the manifest.
    - `TC-R1-03-78`: state `A` plus the rows `drive_c1` (`creating`) and `drive_f1` (`failed`).
      Rows on 2026-12-06 in `prb_central`, `drive_a`, `drive_b`. Clock
      `2026-12-07T01:00:00+05:30`. Objects of 2026-12-06 exist for the 3 databases (2 tables
      each). No object and no error for `drive_c1` and `drive_f1`; their entries are `skipped`.
    - `TC-R1-03-110`: `audit_change` `seq` 1 to 3 on 2026-12-06. `guardOff`: 1 unlinked row `u`
      with `recorded_at` `2026-12-06T23:30:00+05:30`. Run with the clock
      `2026-12-07T01:00:00+05:30`: the copy of 2026-12-06 has 3 lines and `rowCount: 3`; no object
      has `u`. `guardOff`: make `u` a linked row (`seq` 4, `linked_at`
      `2026-12-07T00:30:00+05:30`, `prev_hash` and `hash` from `auditHash`). Run with the clock
      `2026-12-08T01:00:00+05:30`: the entry of 2026-12-06 is `already_copied` (1 version); the
      copy of 2026-12-07 has 1 line, `u` with `seq` 4, and its `prev_hash` is the `lastHash` of
      2026-12-06; `u` is in exactly 1 object.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL, `runAuditDailyCopy` is not
      exported. Commit: `git commit -m "test(red): TC-R1-03-67, -69..78, -110"`.
- [ ] **Step 3: Implement** `days.ts`, `store.ts`, `jobs/daily-copy.ts`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): daily write-once copy of the audit log"`

---

### Task 13: The chain check compares the log with the copies

**Files:**

- Modify: `packages/audit/src/chain-check.ts`, `packages/audit/src/jobs/chain-check.ts`
- Create: `packages/audit/test/chain-check-copy.test.ts`

**Interfaces:**

- Produces: `ChainCheckOptions.store?: AuditStore`, and
  `runAuditChainCheck(deps: AuditJobDeps & { unlinkedMaxAgeMinutes: number; store?: AuditStore })`.
  With a store, `checkAuditChain` has these steps after step 2 of Task 9:
  - It lists the keys with the prefix `audit/<database>/<table>/` and reads each
    `*.manifest.json` (the oldest version). It does not use `audit_copy`.
  - The expected last `seq` of step 3 is also the highest `lastSeq` of the manifests.
  - For each manifest with rows: it reads the oldest version of the data object. The SHA-256 of
    the bytes is not the `sha256` of the manifest → `copy_mismatch` with `firstBrokenSeq` =
    `firstSeq`. For each line: no linked row with that `seq` → `missing_row` (that `seq`). The
    `hash` of the row is not the `hash` of the line → `copy_mismatch` (that `seq`). The lowest
    `seq` of a problem is the result. A chain problem of step 2 comes before a copy problem.

- [ ] **Step 1: Write the failing tests** in `chain-check-copy.test.ts` (`S3` as Task 12; `run()` =
      `runAuditChainCheck` with the store).
  - `TC-R1-03-61`: `audit_change` of `drive_a` `seq` 1 to 20 on 2026-12-06; the copy of that day is
    in `S3`. `guardOff`: change `new_row` of `seq` 10; write again `hash` of 10 and `prev_hash`
    and `hash` of 11 to 20 with `auditHash`. `run()` → `broken`, `firstBrokenSeq: 10`,
    `reason: 'copy_mismatch'`.
  - `TC-R1-03-68 no key can change a copy, and the check uses the oldest version`: after
    TC-R1-03-67. With the worker keys and then with the root keys: `DeleteObject` with the
    `VersionId` of `06.ndjson` → `AccessDenied`; `PutObjectRetention` with an earlier date →
    `AccessDenied`; `PutObject` of the same key with other bytes → a second version. The first
    version has the same bytes and retention. `run()` → all entries `ok`.
  - `TC-R1-03-111` (`it.each` (a) to (d), database reset for each): `seq` 1 to 20 on 2026-12-06,
    the copy in `S3`, a first `run()` with all entries `ok`. As `prb_migrator` with
    `set role prb_owner`: (a) disable `audit_guard_row` and `audit_guard_stmt`, `grant update on
audit_change to prb_owner`, change `new_row` of `seq` 10, enable both → `broken`,
    `firstBrokenSeq: 10`, `hash_mismatch`. (b) as (a), and write the hashes of 10 to 20 again →
    `broken`, `10`, `copy_mismatch`. (c) as (a), but do not enable the triggers → `broken`,
    `trigger_missing`, and the log line names the table `audit_change`. (d) `drop trigger` of both
    guards, `grant delete`, `delete from audit_change where seq = 20`, make both triggers again
    with the same definition → `broken`, `firstBrokenSeq: 20`, `missing_row`. Each run writes 1
    `error` line with `event` `audit_chain_broken`, the database and the table.
  - `TC-R1-03-112`: `seq` 1 to 5 on 2026-12-06; the copy in `S3` (manifest `lastSeq: 5`); a first
    `run()`. As admin with the guard off: delete `seq` 4 and 5, delete the `audit_copy` rows of
    that day in `drive_a`, delete the `audit_chain_check` rows of `prb_drive_drive_a` in
    `prb_central`. `run()` → `broken`, `firstBrokenSeq: 4`, `missing_row`; 1 `error` line with
    `event` `audit_chain_broken`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit test`. Expected: FAIL. TC-R1-03-61 and
      TC-R1-03-111 (b): the status is `ok`. TC-R1-03-112: the status is `ok`. TC-R1-03-68 can pass
      at once (record that in the commit message). Commit:
      `git commit -m "test(red): TC-R1-03-61, -68, -111, -112"`.
- [ ] **Step 3: Implement** the copy steps.
- [ ] **Step 4: Run** `pnpm --filter @prb/audit test`. Expected: PASS, and line coverage 80 % or
      more.
- [ ] **Step 5: Commit.** `git commit -m "feat(audit): chain check against the write-once copies"`

---

### Task 14: The worker: settings, queues `audit` and `audit-link`, the 3 repeatable jobs

**Files:**

- Create: `apps/worker/src/config.ts`, `apps/worker/src/logger.ts`,
  `apps/worker/src/processors/audit.processor.ts`, `apps/worker/test/config.test.ts`,
  `apps/worker/test/audit-jobs.test.ts`
- Modify: `apps/worker/src/queues.ts`, `apps/worker/src/worker.ts`, `apps/worker/src/main.ts`,
  `apps/worker/package.json` (dependencies `@prb/audit`, `pino`; dev dependencies `@prb/db`,
  `@prb/test-world`, `kysely`, `pg`, `@types/pg`), `apps/worker/test/system.test.ts` and
  `apps/worker/test/main.test.ts` (the new config type; `schedule: false`)
- Modify: `packages/audit/src/config.ts` (new in this task if Task 12 did not make it),
  `packages/audit/src/index.ts`

**Interfaces:**

- Produces (`@prb/audit`):

```ts
export interface AuditJobsConfig {
  s3: AuditS3Config;
  retentionDays: number;
  linkIntervalSeconds: number; // default 60
  unlinkedMaxAgeMinutes: number; // default 60
}
export function loadAuditJobsConfig(env: NodeJS.ProcessEnv): AuditJobsConfig; // throws ConfigError
```

Each setting is a string that a regular expression checks before `Number(...)` (as
`DRIVE_POOL_MAX` of `@prb/db`). `AUDIT_UNLINKED_MAX_AGE_MINUTES * 60 <=
AUDIT_LINK_INTERVAL_SECONDS` → `ConfigError` with `variables`
`['AUDIT_LINK_INTERVAL_SECONDS', 'AUDIT_UNLINKED_MAX_AGE_MINUTES']`. One S3 key without the other
→ `ConfigError` with both key names.

- Produces (worker):

```ts
// config.ts
export type WorkerConfig = AppConfig & { audit: AuditJobsConfig };
export function loadWorkerConfig(env: NodeJS.ProcessEnv): WorkerConfig;
// queues.ts
export const QUEUES = { system: 'system', audit: 'audit' } as const;
export const AUDIT_JOBS = { link: 'audit-link', chainCheck: 'audit-chain-check', dailyCopy: 'audit-daily-copy' } as const;
// worker.ts
export interface WorkerOptions {
  prefix?: string;
  schedule?: boolean; // default true: register the 3 repeatable jobs
  logStream?: DestinationStream;
  now?: () => Date;
  store?: AuditStore; // default: createS3AuditStore(config.audit.s3)
}
export function startWorker(config: WorkerConfig, options?: WorkerOptions): Promise<RunningWorker>;
// processors/audit.processor.ts
export function createAuditProcessor(deps: {...}): (job: Job) => Promise<unknown>; // unknown name: Error('unknown_job')
```

The repeatable jobs have fixed scheduler IDs (the job names), so 2 workers make each of them 1
time. `audit-link`: each `linkIntervalSeconds * 1000` ms. `audit-daily-copy`: `0 1 * * *`,
`Asia/Kolkata`. `audit-chain-check`: `0 2 * * *`, `Asia/Kolkata`. The jobs of the schedulers have
`attempts: 5` and an exponential backoff of 60 000 ms, and keep the last 1000 completed and 5000
failed jobs. `audit-link` is on its own queue `audit-link`; `audit-daily-copy` and
`audit-chain-check` are on the queue `audit` (plan change P11). Each queue has concurrency 1 for
each worker. A job name on the wrong queue fails with `unknown_job`. At start, the worker removes
a scheduler `audit-link` of the queue `audit` (from an older worker), so that the link does not
run 2 times. The logger is pino with `base: { service: 'worker' }` and the level of the config.
The job result is the return value of the job function. The worker gives only
`config.centralDatabaseUrl` to the job functions.

- [ ] **Step 1: Write the failing tests.**
  - `config.test.ts` (unit):
    - `TC-R1-03-80`: a valid environment with `AUDIT_S3_BUCKET=prb-audit-test`,
      `AUDIT_S3_ACCESS_KEY_ID`, `AUDIT_S3_SECRET_ACCESS_KEY=s3-Test-Key7`. `AUDIT_RETENTION_DAYS`
      `1`, `3650`, `36500` → numbers. `0`, `-1`, `36501`, `3.5`, `abc`, `` (empty), missing →
      `ConfigError` with `variables` exactly `['AUDIT_RETENTION_DAYS']`. `AUDIT_S3_BUCKET` empty →
      `['AUDIT_S3_BUCKET']`. No `message`, `String(e)` or `JSON.stringify(e)` contains
      `s3-Test-Key7`.
    - `TC-R1-03-108`: interval missing → `60`; `10`, `3600` → numbers; `9`, `3601`, `0`, `1.5`,
      `abc`, ``→ `['AUDIT_LINK_INTERVAL_SECONDS']`. Age missing → `60`; `5`, `10080` accepted;
`4`, `10081`, `abc`,`` → `['AUDIT_UNLINKED_MAX_AGE_MINUTES']`. Interval `600` with age `10`
      → `['AUDIT_LINK_INTERVAL_SECONDS', 'AUDIT_UNLINKED_MAX_AGE_MINUTES']`; age `11` → accepted.
  - `audit-jobs.test.ts` (Redis from `startRedis()`, `startAuditWorld()`, `startObjectStore()`, a
    new BullMQ prefix for each test, `LogCapture` as the log stream):
    - `TC-R1-03-107 the worker registers audit-link each 60000 ms and runs it`: the setup of
      Task 10 (first test), no `AUDIT_LINK_INTERVAL_SECONDS`. Start the worker. The job schedulers
      of the queue `audit-link` have `audit-link` with `every` `60000`. Add 1 `audit-link` job and wait
      (`waitUntilFinished`). Its result has the entries of Task 10. 1 `info` log line.
    - `TC-R1-03-56 the job audit-chain-check of the queue audit completes`: state `A` with audit
      rows. Add the job. It completes; each entry is `ok`; `audit_chain_check` has 1 new row for
      each entry.
    - `TC-R1-03-66`: start 2 workers on the same Redis and prefix. The queue has exactly 1
      scheduler `audit-link`, 1 `audit-chain-check` and 1 `audit-daily-copy`. Add 2
      `audit-chain-check` jobs at the same time. Both complete with all entries `ok`. No error
      with SQLSTATE `40P01`.
    - `TC-R1-03-73 two workers copy the same day one time`: the state of TC-R1-03-67 before the
      job; 2 workers with the clock `2026-12-07T01:00:00+05:30`; add 2 `audit-daily-copy` jobs. 1
      version of each object; 1 `audit_copy` row for each table and day; for each table 1 result
      `copied` and 1 `already_copied`.
    - `TC-R1-03-75 BullMQ tries again when the storage does not answer`: `stopServer()` of `S3`.
      Add the job with `{ attempts: 5, backoff: { type: 'fixed', delay: 1000 } }`. After the first
      failed attempt: no `audit_copy` row. `startServer()`. The job completes: the result of
      TC-R1-03-67.
    - `TC-R1-03-102 two workers link at the same time`: 1000 unlinked `audit_change` rows in
      `drive_a`. 2 workers; add 2 `audit-link` jobs. Both complete. The 2 results together give
      `linked` 1000 for `audit_change` of `drive_a`. `seq` is `n + 1` to `n + 1000`, each 1 time.
      `checkAuditChain` is `ok`.
    - `TC-R1-03-113`: unlinked rows in `drive_a`. While the 3 jobs run, read `pg_stat_activity`
      each 50 ms (admin). The 3 jobs complete. Each session with `application_name` or `datname`
      of the worker sessions (all sessions that are not the test) has `usename` `prb_app`.
      `JSON.stringify(config)` of the worker has `app-Test-Pw2` only in `centralDatabaseUrl`, and
      no `prb_migrator`, `prb_owner`, `prb_read` or admin user.
    - `TC-R1-03-79`: after TC-R1-03-67 through the worker with
      `AUDIT_S3_SECRET_ACCESS_KEY=s3-Test-Key7`: no object, log line, job result or `audit_copy`
      row contains `s3-Test-Key7`, `app-Test-Pw2` or `postgres://`. No file of `apps/worker/src`
      and `packages/audit/src` matches `/:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/` or contains
      `s3-Test-Key7`.
  - Change `system.test.ts` and `main.test.ts`: the config has `audit` (fake values), and the
    worker starts with `schedule: false`. The names and the assertions of the R1-01 tests stay.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter worker test`. Expected: FAIL,
      `loadWorkerConfig` is not exported and `QUEUES.audit` is undefined. Commit:
      `git commit -m "test(red): TC-R1-03-56, -66, -73, -75, -79, -80, -102, -107, -108, -113 (worker)"`.
- [ ] **Step 3: Implement** `loadAuditJobsConfig`, `loadWorkerConfig`, the logger, the processor,
      the schedulers in `startWorker`, and `main.ts` with `loadWorkerConfig`.
- [ ] **Step 4: Run** `pnpm --filter worker test` and `pnpm --filter @prb/audit test`. Expected:
      PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(worker): audit queue with link, chain check and daily copy jobs"`

---

### Task 15: The API: the audit context of a request

**Files:**

- Create: `apps/api/src/common/session-user.ts`, `apps/api/src/audit/request-audit.ts`,
  `apps/api/test/audit.test.ts`, `apps/api/test/audit-fixtures.ts`
- Modify: `packages/config/src/index.ts`, `packages/config/src/index.test.ts`,
  `apps/api/src/app.factory.ts`, `apps/api/package.json` (dependency `@prb/audit`; dev
  dependencies `@prb/test-world`, `kysely`), `apps/api/test/helpers.ts` and each test that makes an
  `AppConfig` object (`trustProxyHops: 0`)

**Interfaces:**

- Produces:

```ts
// @prb/config
export interface AppConfig {
  /* the 6 fields of R1-01 */ trustProxyHops: number;
} // TRUST_PROXY_HOPS, 0 to 10, default 0

// apps/api/src/common/session-user.ts
export interface SessionUser {
  id: string;
  role: Exclude<ActorRole, 'anonymous' | 'system'>;
}
export function sessionUserOf(req: Request): SessionUser | undefined; // reads req.sessionUser
// The identity items (R1-06, R1-07) set req.sessionUser in the login guard.

// apps/api/src/audit/request-audit.ts
export type AuditAction = Pick<
  AuditContext,
  | 'action'
  | 'objectType'
  | 'objectId'
  | 'oldValue'
  | 'newValue'
  | 'reason'
  | 'orderNo'
  | 'reasonRequired'
>;
// actorId and actorRole: only from sessionUserOf(req). No session user: UnauthorizedException.
// ip: req.ip. device: the User-Agent header. requestId: the request ID of pino-http (req.id).
export function auditContextOf(req: Request, action: AuditAction): AuditContext;
```

`createApp` calls `app.set('trust proxy', config.trustProxyHops)`.

- [ ] **Step 1: Write the failing tests.**
  - `packages/config/src/index.test.ts`, `TC-R1-03-47 TRUST_PROXY_HOPS is 0 by default and
refuses a bad value`: missing → `trustProxyHops` `0`; `1` → `1`; `-1`, `11`, `1.5`, `abc` →
    `ConfigError` with `variables` `['TRUST_PROXY_HOPS']`. Change the existing `toEqual` of the
    valid environment (it gets `trustProxyHops: 0`).
  - `audit-fixtures.ts`: a test module with `POST /test/audit` (DTO `{ name: string }` with
    `@IsString()`). The handler calls `withAudit(driveA, auditContextOf(req, { action:
'application.create', objectType: 'application' }), ...)` and inserts
    `{ application_no: <new>, name }` into `application`; status `201`. Variant "with login": the
    class has `@Public()` and `@UseGuards(TestSessionGuard)`; the guard sets `req.sessionUser =
{ id: 'staff-1', role: 'prb_admin' }`. Variant "no login": no decorator of them.
  - `audit.test.ts` (`createApp` with group `admin`, `startAuditWorld().stateA()`, a `prb_app`
    Kysely on `prb_drive_drive_a`):
    - `TC-R1-03-46`: (a) `POST /test/audit` with `User-Agent: TestAgent/1.0`, `X-Actor-Id:
staff-999`, body `{ "name": "Rahim Sk" }` → `201`. The `audit_event` row has `actor_id`
      `staff-1`, `actor_role` `prb_admin`, `device` `TestAgent/1.0`, `ip` `127.0.0.1` or
      `::ffff:127.0.0.1`, `request_id` = the `requestId` of the HTTP log line. (b) body with
      `actorId` and `actorRole` → `400`; no new `audit_event`, `audit_change` or `application`
      row; no audit row has `staff-999` or `super_admin`.
    - `TC-R1-03-47`: (a) `trustProxyHops: 0`, `X-Forwarded-For: 198.51.100.5` → `201`, `ip` = the
      address of the test client. (b) `trustProxyHops: 1`, `X-Forwarded-For: 198.51.100.5,
203.0.113.9` → `201`, `ip` `203.0.113.9`. (c) `trustProxyHops: 1`, `X-Forwarded-For:
1.2.3.4'); drop table audit_event; --, 203.0.113.9` → `201`, `ip` `203.0.113.9`;
      `audit_event` exists.
    - `TC-R1-03-48 a caller without login gets 401 and changes nothing`: the variant "no login".
      Record the counts of `application`, `audit_event`, `audit_change`. `POST /test/audit` →
      `401`. The body is exactly `{ error: 'unauthorized', requestId: <uuid> }` (the form of the
      R1-01 error filter; read `error.filter.ts` for the exact text). The 3 counts do not change.
- [ ] **Step 2: Run** `pnpm install`, then `pnpm --filter @prb/config test` and
      `pnpm --filter api test`. Expected: FAIL, `trustProxyHops` is undefined and
      `auditContextOf` does not exist. Commit:
      `git commit -m "test(red): TC-R1-03-46, TC-R1-03-47, TC-R1-03-48"`.
- [ ] **Step 3: Implement** the config field, `session-user.ts`, `request-audit.ts` and the trust
      proxy line. Update each `AppConfig` object of the tests.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS (all packages).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): audit context of a request from the session, not from the browser"`

---

### Task 16: Settings file, dev stack and documents

**Files:**

- Modify: `.env.example`, `README.md`, `packages/repo-tests/src/env-example.test.ts`,
  `packages/repo-tests/package.json` (dev dependency `@prb/audit`)
- Modify (only after the answer to point N1): `infra/dev/docker-compose.yml` (`s3-init` makes the
  bucket `prb-audit-dev` with Object Lock) and its test `dev-compose.test.ts`
- Modify: `docs/superpowers/plans/items/R1-03-audit-log.test-cases.md` is not a file of this plan.
  The lead agent gives the changes of points P1, P7 and N2 to the `test-designer` agent.

- [ ] **Step 1: Write the failing test.** In `env-example.test.ts`, add
      `TC-R1-03-80 .env.example has the audit settings with fake values`:
      `loadAuditJobsConfig(parsed)` does not throw, `retentionDays` is a number, and the keys
      include `AUDIT_S3_BUCKET`, `AUDIT_S3_ENDPOINT`, `AUDIT_S3_ACCESS_KEY_ID`,
      `AUDIT_S3_SECRET_ACCESS_KEY`, `AUDIT_RETENTION_DAYS` and `TRUST_PROXY_HOPS`.
- [ ] **Step 2: Run** `pnpm --filter @prb/repo-tests test`. Expected: FAIL, `ConfigError` for
      `AUDIT_S3_BUCKET`. Commit: `git commit -m "test(red): TC-R1-03-80 (.env.example)"`.
- [ ] **Step 3: Write `.env.example`** (fake values: `AUDIT_S3_BUCKET=prb-audit-dev`,
      `AUDIT_S3_ENDPOINT=http://localhost:9000`, `AUDIT_RETENTION_DAYS=3650`,
      `TRUST_PROXY_HOPS=0`, fake keys).
- [ ] **Step 4: Write the README section "Audit log".** It tells: the 2 audit tables and what
      writes them; that each write as `prb_app` needs `withAudit`; the 3 jobs and their times; the
      settings of the table "Values"; that the retention period is open item 3 of design §19 and
      that a `COMPLIANCE` copy cannot be deleted before its date; the log events
      `audit_chain_broken` and `audit_unlinked_too_old` and what to do; that a dev database made
      on this branch before the merge must be made again (`0002_audit_log.sql` changed during the
      item); that `pgaudit` comes with R1-33.
- [ ] **Step 5: Run** `pnpm test && pnpm lint && pnpm typecheck && pnpm format:check`. Expected:
      PASS. Commit: `git commit -m "docs: audit log settings and operation"`.

---

### Task 17: Item gate and pull request

- [ ] **Step 1: Check the test cases.** For each ID of the table "Test case → task", run
      `grep -rn "TC-R1-03-<nn> " packages apps --include=*.test.ts`. Expected: 1 or more tests for
      each of the 97 IDs. No test is skipped (`grep -rn "\.skip\|\.todo" packages apps
--include=*.test.ts` gives no line of this item).
- [ ] **Step 2: Check the TDD order.** `git log --oneline main..HEAD`: for each task, the
      `test(red)` commit is before the code commit.
- [ ] **Step 3: Run the item gate.** `item-gate` with
      `{ itemId: 'R1-03', base: 'main', specSections: ['§14', '§6.1', '§10', '§16', '§17'] }`.
      Repair each confirmed "important" finding with a failing test first. Run it again until
      `passed: true`.
- [ ] **Step 4: Pull request.** Fill in the template. Add the gate result and the list "Design
      conflicts and plan changes" with the answers. Set R1-03 to `review` in `ROADMAP.md`.
- [ ] **Step 5: After the owner approves and merges:** R1-03 → `done` with the pull request link.

---

## Design conflicts and plan changes

### Needs an answer

**N1. Object Lock in the dev and test S3 store (question Q4, lead agent ruling 5). Not checked.**

- Design section: §14.4 "write-once storage (S3 Object Lock or Azure immutable Blob storage)".
- Decision that the tests need: a test store that makes a bucket with Object Lock and versioning,
  keeps mode `COMPLIANCE` and the retain-until date, refuses the delete of a locked version and an
  earlier date (also for the root keys), and gives `ListObjectVersions`.
- Problem: the planner could not check the documentation of SeaweedFS 4.56. The planner agent has
  only the tools Read, Grep, Glob and Write. The Context7 tools were not available to it. The
  repository has no SeaweedFS document. The plan does not guess.
- What the plan does: Task 1 is the check, as a test on the pinned image
  (`chrislusf/seaweedfs:4.56` of `infra/dev/docker-compose.yml`). Tasks 2 to 11 and 15 do not
  depend on it. Task 12 does.
- Proposal: (1) The lead agent checks the SeaweedFS documentation with Context7 before Task 12, or
  lets Task 1 run first. (2) If SeaweedFS 4.56 passes Task 1: no change; Task 16 adds the bucket
  `prb-audit-dev` with Object Lock to the dev stack. (3) If it fails: the smallest change is
  another S3 store **only in the Testcontainers tests of the copy** (`startObjectStore`), and the
  dev stack stays on SeaweedFS (the daily copy then fails in dev with `bucket_not_write_once`,
  which the README tells). The owner must name that store. The plan does not change the dev store
  and does not change the expected results of TC-R1-03-61, -67 to -79 and -110 to -112.

**N2. TC-R1-03-15: the `grant` statement gives a warning, not an error.** For the lead agent and
the test designer (not a design decision).

- Test case: `grant update on audit_event to prb_app`, as `prb_app`, must fail with `42501`.
- Problem: `prb_app` has `SELECT` and `INSERT` on the table (owner answer Q1) and no grant option.
  For a grantor that has a right on the object but no grant option, PostgreSQL gives the warning
  "no privileges were granted" and no error. The merged test TC-R1-02-55 records the same
  behaviour ("PostgreSQL gives a warning only").
- Proposal: change the "Then" of TC-R1-03-15 for this statement to "no error or SQLSTATE `42501`;
  `has_table_privilege('prb_app', 'audit_event', 'UPDATE')` is still false". Task 3 Step 1 uses
  this text. The other 9 statements keep `42501`.

**N3. TC-R1-03-63: which entry is `broken` for a data table without its trigger.** For the lead
agent.

- Test case: "the entry of that database has `status: 'broken'`". Each database has 2 entries.
- Plan: a missing or disabled trigger of a data table makes the entry of `audit_change` of that
  database `broken` (the trigger writes to `audit_change`). The entry of `audit_event` stays `ok`.
  A missing guard or stamp trigger makes the entry of its own audit table `broken`
  (TC-R1-03-111 (c)).

**N4. For the owner (information, from the test-case file): the gap of unlinked rows.** Until the
link job links a row (about 1 minute, `AUDIT_LINK_INTERVAL_SECONDS`), the chain and the copy do not
cover it. A change of an unlinked row by the owner role or the superuser is recorded only by
`pgaudit` (R1-33). This follows from owner answers Q3 and Q5. The plan adds no test for it.

### Plan changes (inside the lead agent rulings)

**P1. TC-R1-02-57 is replaced (ruling 1).** Task 2 changes its test in `migrate-drives.test.ts`:
`prb_app` gets no right on `t_new`. The row of TC-R1-02-57 in the R1-02 test-case file must get
the same text (the lead agent gives it to the test designer; the planner writes only this file).

**P2. `@prb/audit` and TC-R1-02-04 (ruling 2).** The new package works. No change of the meaning of
TC-R1-02-04 is necessary. The source of `@prb/audit` does not import `@prb/db`: it has its own
connection code, and it reads `drive_database` with one fixed query (as `DriveConnections` does).
Task 6 adds `packages/audit/src` to the files that TC-R1-02-04 checks. Result of this decision:
`@prb/db` cannot use `@prb/audit` in its tests (a dependency cycle: `@prb/audit` uses `@prb/db` in
its tests for the migrations). Thus the R1-02 tests and the SQL tests of R1-03 in `packages/db` use
the test helpers `withTestActor` and `inTestActor`. They make the same `set_config` calls as
`withAudit`. The note of the test-case file says "through `withAudit`"; this is the one difference.

**P3. New test support package `@prb/test-world`.** The tests of `@prb/audit`, the worker and the
API need the states `A` and `U`. The support of `packages/db/test/support` is not exported.
`@prb/test-world` is a copy of it on the public functions of `@prb/db`. `packages/db` keeps its
own support (a move would make a dependency cycle).

**P4. `packages/audit/src/connection.ts` repeats `packages/db/src/connection.ts`** (about 60
lines). The cause is P2.

**P5. `EXECUTE` for `prb_app` (ruling 3).** `prb_app` has `EXECUTE` on `audit_link(text)` and on
`audit_trigger_problems()` (the chain check reads the trigger state as `prb_app`). The second
function only reads the catalog. TC-R1-03-19 has the list.

**P6. TC-R1-03-44 and the R1-02 tests (ruling 4).** Task 5 changes, in its `test(red)` commit, each
R1-02 test that writes a data table as `prb_app` (TC-R1-02-16, -24, -25, -28, -37, -45, -54, -67,
and each other test that then fails with `audit_context_missing`). Task 2 changes the R1-02 tests
that expect only the migration name `0001_...`.

**P7. Names and values that the plan adds (question Q6 is open; the test-case file must get
them).**

- The setting `AUDIT_S3_REGION` (optional, default `ap-south-1`): the S3 client needs a region.
  `AUDIT_S3_ACCESS_KEY_ID` and `AUDIT_S3_SECRET_ACCESS_KEY` are optional (both or none), so a
  cloud role can give the keys.
- `ChainCheckResult.triggerTable` (the table of a `trigger_missing` result, for the log line of
  TC-R1-03-63).
- `ip: null` is accepted only with `actorRole: 'system'` (TC-R1-03-40 gives only this case).
- `audit_link` in a transaction that is not `read committed`: SQLSTATE `25001`,
  `audit_link_needs_read_committed` (a `repeatable read` snapshot does not see the rows of an
  earlier run).
- `checkAuditChain` takes the central URL in `url` and finds the server of `database` in
  `drive_database`. It has the option `store`.
- The statuses `skipped` and `unavailable` are in the results of all 3 jobs where they apply. A
  drive that is not `ready` has no entry in the chain check result.
- `TRUST_PROXY_HOPS` has the range 0 to 10.

**P8. "Run the job" in a test case.** The job functions are in `@prb/audit` (`runAuditLink`,
`runAuditChainCheck`, `runAuditDailyCopy`), and the BullMQ processor only calls them. A test case
that says "Run the job" calls the job function in `packages/audit/test` (so the coverage of
`@prb/audit` comes from its own tests). The test cases that name the queue, Redis, 2 workers, a
BullMQ retry or the worker settings also have a test in `apps/worker/test` (TC-R1-03-56, -66, -73,
-75, -79, -80, -102, -107, -108, -113).

**P9. The migration file `0002_audit_log.sql` grows in Tasks 2 to 5.** It is one file in each
folder at the merge. A dev database that was migrated in the middle of the item must be made
again. After the merge the file never changes.

**P10. Cost of the chain check.** Each run reads and hashes all linked rows and all copies. This
finds a change of an old record (§14.3), but the time grows with the log. The plan does not limit
it. R1-35 (load test) must measure it with the row counts of §15.

**P11. The link job has its own queue (item gate run 3, finding G4).** With 1 queue `audit` and
concurrency 1, a worker that runs a chain check or a daily copy takes no `audit-link` job until
that run ends. A run longer than `AUDIT_UNLINKED_MAX_AGE_MINUTES` then makes the chain check report
`unlinked_row_too_old` for rows that only wait for the link. So `audit-link` is on the queue
`audit-link` with its own worker (concurrency 1), and the queue `audit` keeps `audit-daily-copy`
and `audit-chain-check` (concurrency 1). The advisory locks still keep 2 runs of 1 job from
overlapping. Tests: TC-R1-03-66 (link queue, stale scheduler) and TC-R1-03-107 (the scheduler on
the queue `audit-link`, wrong queue).

### Design conflicts

None. The plan changes no decision of the design. §14.3 "No login can do UPDATE or DELETE" stays
true for a statement of a login: the only update is in `audit_link`, on the 4 link columns of an
unlinked row, which owner answer Q5 decided. `pgaudit` (§14.2, §17) is in R1-33 (note of the
test-case file).

### Answers of the lead agent (2026-12-06)

1. **N1:** the SeaweedFS documentation (Context7, `/seaweedfs/seaweedfs`, pages "S3 Object Lock and
   Retention" and "S3 API FAQ") says that SeaweedFS supports S3 Object Lock: `COMPLIANCE` and
   `GOVERNANCE` mode, legal hold, `PutObjectRetention` and `GetObjectRetention`. Object Lock must be
   enabled when the bucket is made, and it turns on versioning. The documentation does not name a
   version. Thus Task 1 stays the check on the pinned image `chrislusf/seaweedfs:4.56`, with its STOP
   rule. If Task 1 passes, Task 16 adds the bucket `prb-audit-dev`.
2. **N2:** accepted. The "Then" of TC-R1-03-15 for the `grant` statement is "no error or SQLSTATE
   `42501`; `UPDATE` is still false". The test designer updates the test-case file.
3. **N3:** accepted as the plan says.
4. **N4:** the lead agent told the owner on 2026-12-06. No test.
5. **P1, P7 and P8:** the test designer updates the R1-03 test-case file and the row of
   TC-R1-02-57 in the R1-02 test-case file.
6. **TC-R1-03-114 and TC-R1-03-115** are new test cases from P7 (the test designer added them):
   Task 4 and Task 14 own them (see the table "Test case → task").
