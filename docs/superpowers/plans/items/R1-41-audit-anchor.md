# R1-41 Hourly Audit Anchor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Each hour, the worker writes the last linked `seq` and its `hash` of each audit chain
(`audit_event` and `audit_change` of `prb_central` and of each ready drive) to the write-once
store. The chain check compares each chain with all its anchors. A row at an anchored `seq` that is
missing, or that has another hash, makes the entry `broken` with the new reason `anchor_mismatch`.
Thus the check finds a full recalculation of a chain by a superuser.

**Architecture:** The item has 5 parts.

- **SQL (`@prb/db`).** 1 new central migration file, `central/0006_audit_anchor.sql`. It replaces
  the constraint `audit_chain_check_reason_check` with the same list plus `anchor_mismatch`. The
  drive folder gets no file. No applied file (`0001` to `0005`) is edited.
- **Anchor format (`@prb/audit`, new `src/anchors.ts`).** The key, the bytes, the retain-until time
  and the reader of an anchor object, and `readAnchors(store)`, which reads all anchor objects
  (the oldest version of each key) into an `AnchorSet`. Only this file and the put step of the job
  know the layout of the objects (see decision D1).
- **Anchor job (`@prb/audit`, new `src/jobs/anchor.ts`).** `runAuditAnchor(deps)` reads the last
  linked row of each table with 1 fixed statement for each table, then puts 1 object for the run.
  It writes no database row. Thus it needs no `withAudit` and no advisory lock.
- **Chain check (`@prb/audit`).** `checkAuditChain` reads the anchors before the chain walk and
  compares them after the walk. `runAuditChainCheck` reads the anchors 1 time for the run and gives
  them to each table.
- **Worker (`apps/worker`).** A new queue `audit-anchor` with its own `Worker` (1 job at a time) and
  the job scheduler `audit-anchor` (`5 * * * *`, `Asia/Kolkata`). Only `src/worker.ts` and
  `src/processors/audit.processor.ts` change.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Kysely 0.29, `pg` 8, `@aws-sdk/client-s3`
3.1179.0, BullMQ 6.7.10, PostgreSQL 16, Vitest with V8 coverage, Testcontainers (PostgreSQL, Redis,
SeaweedFS with Object Lock). No new dependency. No new setting.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 item 4 ("Hourly anchor (my
call, revision 3)"), with §14.3, §14.5, §16 and §17.1. Test cases:
`docs/superpowers/plans/items/R1-41-audit-anchor.test-cases.md` (42 cases: TC-R1-41-01 to
TC-R1-41-42). Roadmap row: R1-41, depends on R1-03.

**Before you start:** read "Decisions of this plan", "Changes to the test-case file" and "Hard
limits". The 3 open questions for the owner (Q-a, Q-b, Q-c) are not decided here. The build uses
the defaults of the test-case file until the owner answers.

---

## Hard limits (PR #30 is open in another session)

- Do not change `apps/api/**`, `apps/otp/**`, `apps/worker/test/config.test.ts` and the root
  `package.json`.
- In `apps/worker`, change only `src/worker.ts` and `src/processors/audit.processor.ts`, and add
  new test files. Do not change `apps/worker/src/queues.ts`, `apps/worker/package.json` and the
  test files that exist.
- No new setting. `.env.example` does not change.
- In `ROADMAP.md`, only the lead agent changes the R1-41 row.
- Nothing from the legacy system. No secret in a file.

## Decisions of this plan

| ID  | Decision                                                                                                                                                                                                                                                                                | Reason                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **1 anchor object for each run** (default for open question Q-b). The object holds `anchoredAt` and the list `anchors`, 1 anchor for each database and table that the run read.                                                                                                         | The check reads all anchors on each run (D5). With 1 object for each table, the number of reads is 24 × (2 + 2 × drives) for each day of history. With 20 drives and 1 year, that is about 368 000 reads for each daily check. With 1 object for each run, it is 8 760. 1 put for each hour is also 1 point of failure, not 42. Cost: 1 object that cannot be read makes each table `broken` (see Risks). |
| D2  | **The key is different for each run:** `audit-anchor/YYYY/MM/DD/HH/mmssSSS-<nonce>.json`. Day, hour, minute, second and millisecond are the IST clock of the job. `<nonce>` is 32 lowercase hexadecimal characters from `randomBytes(16)`.                                              | A person with the worker store keys cannot put an object at the key of a future run, because the key is not known. The job never reads before it puts, so no object in the store can stop an anchor. A retry and 2 workers put 2 objects with 2 keys: no key gets a second version.                                                                                                                       |
| D3  | **The job writes no database row.** No table `audit_anchor`, no `withAudit`, no advisory lock.                                                                                                                                                                                          | The evidence is the object in the store. A database row can be changed by a superuser, so the check must not read it. The minimum is best.                                                                                                                                                                                                                                                                |
| D4  | **No status `already_anchored`.** The statuses of an entry are `anchored`, `skipped`, `unavailable`, `failed`. The info line has no field `alreadyAnchored`.                                                                                                                            | With D2, a run never finds its key. A field that is always 0 is not useful.                                                                                                                                                                                                                                                                                                                               |
| D5  | **The check compares each anchor, not only the newest, and does no binary search.** The anchors of a table are grouped by `seq`. The check reads the rows of the anchored seqs with 1 query for each page of 1000 seqs, in `seq` order, and stops at the first seq that does not match. | A person with the worker store keys and the superuser right can put many new anchors that are true for the changed chain. A binary search can then miss the old anchors. A table that gets no new row has 1 anchored `seq` for many hours: 1 row is read.                                                                                                                                                 |
| D6  | **A missing row at an anchored seq is `anchor_mismatch` at that seq.** The anchored seq is not put into the `missing_row` rule of step 3 (the expected last seq).                                                                                                                       | The test cases TC-R1-41-27 (a) to (d) give this result. A chain that is truncated below an anchor is found in each case. TC-R1-41-27 (e) keeps the R1-03 result (`missing_row` at the lowest seq) when an earlier check row has the last seq.                                                                                                                                                             |
| D7  | **A table with no linked row gets an anchor with `seq: null` and `hash: null`.**                                                                                                                                                                                                        | The object then shows that the job read the table. A drive that does not answer has no anchor in the object.                                                                                                                                                                                                                                                                                              |
| D8  | **The anchors are read before the chain walk.**                                                                                                                                                                                                                                         | Each anchor names a row that was linked before the anchor was put. Thus the walk reads that row, and an anchor run during the check gives no false report (TC-R1-41-34).                                                                                                                                                                                                                                  |
| D9  | **`MAX_ANCHOR_BYTES` is 1 048 576.** The writer refuses a larger body with `AuditJobError('anchor_too_large')` before the put.                                                                                                                                                          | An anchor is about 150 bytes, so the limit holds about 6 900 anchors (about 3 400 drives). Without the guard of the writer, a run could put an object that the check does not read, and each table would be `broken` for the retention period.                                                                                                                                                            |
| D10 | **The names `AUDIT_ANCHOR_JOB` and `AUDIT_ANCHOR_QUEUE` (both `'audit-anchor'`) are exports of `@prb/audit`.**                                                                                                                                                                          | `apps/worker/src/queues.ts` cannot change now. After PR #30 is merged, a follow-up moves the 2 names to `QUEUES` and `AUDIT_JOBS`.                                                                                                                                                                                                                                                                        |

D1 must be easy to change. Thus only these functions know the layout: `anchorKey`, `anchorBytes`,
`readAnchorObject` and `readAnchors` of `src/anchors.ts`, and `putAnchors` of `src/jobs/anchor.ts`.
The chain check sees only `AnchorSet.forTable(database, table)`. A change to 1 object for each
table changes these 5 functions and the tests of TC-R1-41-05, 09 (b), 31 and 32. An anchor object
cannot be removed before its retain-until time. Thus, after the first production run, a new layout
must still read the old objects. The owner must answer Q-b before the first production run.

## Open questions for the owner (not decided here)

| Question                                      | Default of the build                                                                                                                                                                                                         | Where                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Q-a. An hour with no anchor (a gap).          | The check does not report it. The anchors that exist are compared.                                                                                                                                                           | TC-R1-41-33, Task 4              |
| Q-b. 1 object for each run or for each table. | 1 object for each run (D1).                                                                                                                                                                                                  | Tasks 2, 3, 4                    |
| Q-c. A drive that becomes ready later.        | The job reads the list of the databases 1 time, at the start of the run. A drive that is `ready` in that list gets its anchor in that run. A drive that is not `ready` gets none, and gets its first anchor in the next run. | TC-R1-41-13, TC-R1-41-14, Task 3 |

## Changes to the test-case file

The test-case file permits a change of a proposed name or value when the plan says so. The lead
agent updates the test-case file. The build uses the text below.

| Test case                       | Change                                                                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All                             | The S3 store of `startObjectStore()` is SeaweedFS with Object Lock (see `packages/testing/src/object-store.ts`), not MinIO. The test steps do not change.                                                                   |
| TC-R1-41-03, 05, 15, 17, 31, 32 | Only the text of "one object for each run" applies (D1). TC-R1-41-17: only the design without a database table applies (D3).                                                                                                |
| TC-R1-41-04                     | The reader is `readAnchorObject(bytes)` (proposal `readAnchor`). The writer is `anchorBytes(anchoredAt, anchors)`.                                                                                                          |
| TC-R1-41-05                     | The function is `anchorKey(at, nonce)` (proposal `anchorKeys`). The key has the form of D2: for the clock `2026-12-07T10:05:00+05:30` and the nonce `n`, it is `audit-anchor/2026/12/07/10/0500000-<n>.json`.               |
| TC-R1-41-01, 21, 22             | No status `already_anchored` and no log field `alreadyAnchored` (D4). Each entry of a second run is `anchored`. The second run puts a new object at a new key.                                                              |
| TC-R1-41-09 (b)                 | The test store fails its **first** `put` 1 time (a run has 1 put).                                                                                                                                                          |
| TC-R1-41-30 (3), 31             | "The key(s) of hour 12" is `anchorKey(new Date('2026-12-07T12:05:00+05:30'), <a nonce of the test>)`.                                                                                                                       |
| TC-R1-41-31 (n)                 | The bad keys are `audit-anchor/2026/12/07/1x/0500000-<nonce>.json`, `audit-anchor/2026/12/07/12/0500000-<nonce>.json.bak` and `audit-anchor/2026/12/07/12.json` (the form of the proposal, which is not an anchor key now). |
| TC-R1-41-32                     | `MAX_ANCHOR_BYTES` is 1 048 576. New part `(writer)`: `anchorBytes` throws `AuditJobError` with `code: 'anchor_too_large'` for a body over the limit (D9).                                                                  |
| TC-R1-41-33                     | The drive `drive_n` is made after the last anchor run, so that it has rows and no anchor.                                                                                                                                   |
| TC-R1-41-35                     | 2 parts: `(list)` the first `listOldest` with the prefix `audit-anchor/` fails 1 time; `(read)` the first `getVersion` of a key under `audit-anchor/` fails 1 time.                                                         |
| TC-R1-41-36                     | The test is in `packages/audit/test` (it uses `withAudit`; `@prb/db` cannot use it, plan change P2 of R1-03).                                                                                                               |
| TC-R1-41-39                     | The long job is an `audit-chain-check` job whose store waits in `listOldest` of a prefix that starts with `audit/` until the test releases it (as the gate of TC-R1-03-66 (link queue)). It does not run for a fixed 10 s.  |
| TC-R1-41-42                     | The test calls `getNextMillis` of `bullmq` (the function that BullMQ uses for a `pattern`). `apps/worker` cannot import `cron-parser` directly, and its `package.json` cannot change.                                       |

---

## Test case → task

| Test case                                                                                        | Task | Test file                                        |
| ------------------------------------------------------------------------------------------------ | ---- | ------------------------------------------------ |
| TC-R1-41-36                                                                                      | 1    | `packages/audit/test/anchor-migration.test.ts`   |
| TC-R1-41-04, -05, -06, -32 `(writer)`                                                            | 2    | `packages/audit/test/anchor.unit.test.ts`        |
| TC-R1-41-01, -02, -03, -07, -08, -09, -10, -11, -12, -13, -14, -15, -16, -17, -20, -21, -22, -23 | 3    | `packages/audit/test/anchor-job.test.ts`         |
| TC-R1-41-19                                                                                      | 3    | `packages/audit/test/anchor-source.unit.test.ts` |
| TC-R1-41-24, -25, -26, -27, -28, -29, -30, -31, -32, -33, -34, -35, -37                          | 4    | `packages/audit/test/anchor-check.test.ts`       |
| TC-R1-41-18, -38, -39, -40, -41, -42; the worker parts of -08, -09, -15, -22                     | 5    | `apps/worker/test/audit-anchor.test.ts`          |

Count: 1 + 3 + 19 + 13 + 6 = 42. The name of each test starts with its ID. When a test case has a
part in 2 files, each file has its own `it` with the same ID and the text in brackets, for example
`TC-R1-41-08 (worker)`. No test case goes to "Design conflicts".

## Task order

```
Task 1 (migration)  ─┐
Task 2 (format) → Task 3 (job) ─┬→ Task 4 (check) → Task 6 (documents and gates)
                                └→ Task 5 (worker) ┘
```

Task 1 and Task 2 can run in parallel. Task 4 needs Tasks 1, 2 and 3. Task 5 needs Task 3. Tasks 4
and 5 change different files and can run in parallel.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`.
- No dynamic SQL from user input (§16). Each query has one fixed statement for each audit table, as
  in `chain-check.ts`. No `sql.raw`, `sql.id`, `sql.ref`, `sql.table`, `sql.lit`, and no template
  literal that puts `table` or `database` into SQL text (TC-R1-41-19). Each value is a parameter of
  the Kysely `sql` tag.
- Each endpoint checks the login and the permission on the server (§16). This item has no endpoint.
  The permission gate is the database login and the store keys. The tests for a caller without the
  permission are TC-R1-41-07, TC-R1-41-18, TC-R1-41-30 and TC-R1-41-36.
- Every data change writes to the audit log (§14). The anchor job changes no row (TC-R1-41-17
  shows it). The data change of the item is the `audit_chain_check` row with the reason
  `anchor_mismatch`: TC-R1-41-25 and TC-R1-41-36 show its `audit_change` row.
- No secret in code, configuration files, tables, logs or test fixtures (§16). A log line holds no
  key of an object, no URL, no hash and no value of a row (TC-R1-41-15). No test file has a literal
  password: use the values of `@prb/test-world` and `@prb/testing`.
- Error responses show no technical detail (§16). A job error is an `AuditJobError` (the message is
  the code) or goes through `cleanError` of the worker (TC-R1-41-41).
- No code changes or deletes the audit log or the store (TC-R1-03-81, TC-R1-41-19). No source file
  has the words `DeleteObject`, `PutObjectRetention`, `PutObjectLegalHold` or
  `BypassGovernanceRetention`, also not in a comment. The text of the new SQL file, also in a
  comment, must not have `delete from`, `truncate` or `update` directly before a name that starts
  with `audit_`.
- Tests: Vitest, real PostgreSQL 16, Redis 7 and the S3 store in Testcontainers. No `.skip`, no
  `.only`, no `.todo`. Line coverage of `@prb/audit`, `@prb/db` and `worker` stays 80 % or more.
- Test data is synthetic. No connection to a legacy database.
- Each task follows TDD (`docs/process/delivery.md` §2 step 4): the `test(red)` commit comes before
  the code commit.

## Review Focus

No Review Focus line of the build plan names R1-41. Line 3 names R1-03, and this item changes the
code of that line (the chain check). Thus the line is copied here:

> 3. **Someone changes data with direct SQL, not through the API.** Expected: the audit trigger
>    records the change with the database user, and the hash chain check still passes. A row
>    deleted from the audit table breaks the chain check. Owner: R1-03 (tests `direct update is
audited`, `deleted audit row fails chain check`).

The test steps that keep it true: TC-R1-41-24 (Task 4, Step 1: the check with anchors still
passes), TC-R1-41-27 (Task 4, Step 1: a deleted audit row breaks the check, also when the chain
that remains is correct) and TC-R1-41-28 (Task 4, Step 1: the reasons of R1-03 come first). The
R1-03 tests of the line must stay green: Task 4, Step 6 runs all tests of `@prb/audit`.

---

## Values of this plan (exact)

| Name                                | Value                                                                                                                                                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Job name and scheduler ID           | `audit-anchor` (`AUDIT_ANCHOR_JOB`)                                                                                                                                                                                                                   |
| Queue                               | `audit-anchor` (`AUDIT_ANCHOR_QUEUE`), its own `Worker`, `concurrency: 1`                                                                                                                                                                             |
| Scheduler                           | `{ pattern: '5 * * * *', tz: 'Asia/Kolkata' }`, template `{ name: 'audit-anchor', opts: TEMPLATE_OPTIONS }` (`attempts` 5, `backoff` `{ type: 'exponential', delay: 60000 }`, `removeOnComplete` `{ count: 1000 }`, `removeOnFail` `{ count: 5000 }`) |
| Key prefix                          | `audit-anchor/` (`ANCHOR_PREFIX`). It is outside `audit/`.                                                                                                                                                                                            |
| Key                                 | `audit-anchor/YYYY/MM/DD/HH/mmssSSS-<nonce>.json` (IST clock; nonce `^[0-9a-f]{32}$`)                                                                                                                                                                 |
| Key name pattern (after the prefix) | `^[0-9]{4}\/(0[1-9]\|1[0-2])\/(0[1-9]\|[12][0-9]\|3[01])\/([01][0-9]\|2[0-3])\/[0-5][0-9][0-5][0-9][0-9]{3}-[0-9a-f]{32}\.json$`                                                                                                                      |
| Body                                | `canonicalJson({ anchoredAt, anchors })`, UTF-8. `anchoredAt` is `at.toISOString()`. An anchor is `{ database, table, seq, hash }`. `seq` is a `JsonNumber` of the bigint text, or null. `hash` is 64 lowercase hexadecimal characters, or null.      |
| Object                              | Object Lock mode `COMPLIANCE`, SSE-S3 (`AES256`), retain-until `retainUntil(istDay(at), retentionDays)` of `days.ts` (the `put` of `store.ts`)                                                                                                        |
| `MAX_ANCHOR_BYTES`                  | 1 048 576                                                                                                                                                                                                                                             |
| Read concurrency of `readAnchors`   | 8 objects at a time                                                                                                                                                                                                                                   |
| Page of the compare                 | 1000 seqs (`PAGE_ROWS` of `chain-check.ts`)                                                                                                                                                                                                           |
| Entry                               | `{ database, table, status, seq }`; `status`: `anchored`, `skipped`, `unavailable`, `failed`; `seq`: a number or null                                                                                                                                 |
| Info line                           | `event` `audit_anchor_run`, fields `anchored`, `skipped`, `unavailable`, `failed`; message `audit anchor run`                                                                                                                                         |
| New reason                          | `anchor_mismatch` (`ChainReason`, constraint `audit_chain_check_reason_check`)                                                                                                                                                                        |
| New job error code                  | `anchor_too_large` (`AuditJobErrorCode`). The job also throws `bucket_not_write_once` and `tables_failed`.                                                                                                                                            |
| Migration                           | `packages/db/migrations/central/0006_audit_anchor.sql` (central only)                                                                                                                                                                                 |

---

## File structure

```
packages/db/migrations/central/0006_audit_anchor.sql      new
packages/db/test/audit-default-rights.test.ts             edit (list of applied files)
packages/db/test/summary-migrate.test.ts                  edit (list of applied files)
packages/db/test/notification-log.test.ts                 edit (list of applied files)
packages/db/test/delete-guard-runner.test.ts              edit (list of applied files)
packages/summary/test/rebuild.test.ts                     edit (list of applied files)
packages/test-world/src/support.test.ts                   edit (history of state A)
packages/audit/src/json-read.ts                           new (3 helpers moved from chain-check.ts)
packages/audit/src/anchors.ts                             new
packages/audit/src/days.ts                                edit (istClock)
packages/audit/src/errors.ts                              edit (anchor_too_large)
packages/audit/src/jobs/store-check.ts                    new (checkStore moved from daily-copy.ts)
packages/audit/src/jobs/daily-copy.ts                     edit (imports checkStore)
packages/audit/src/jobs/anchor.ts                         new
packages/audit/src/chain-check.ts                         edit
packages/audit/src/jobs/chain-check.ts                    edit
packages/audit/src/index.ts                               edit (exports)
packages/audit/test/support/anchor-world.ts               new (state K and helpers)
packages/audit/test/anchor-migration.test.ts              new
packages/audit/test/anchor.unit.test.ts                   new
packages/audit/test/anchor-source.unit.test.ts            new
packages/audit/test/anchor-job.test.ts                    new
packages/audit/test/anchor-check.test.ts                  new
apps/worker/src/worker.ts                                 edit
apps/worker/src/processors/audit.processor.ts             edit
apps/worker/test/audit-anchor.test.ts                     new
README.md                                                 edit (section "Audit log")
```

---

## Task 1: The reason `anchor_mismatch` in the central database

**Files:**

- Create: `packages/db/migrations/central/0006_audit_anchor.sql`
- Create: `packages/audit/test/anchor-migration.test.ts`
- Modify: `packages/db/test/audit-default-rights.test.ts` (lines 132 to 137)
- Modify: `packages/db/test/summary-migrate.test.ts` (lines 93 to 97 and 143 to 148)
- Modify: `packages/db/test/notification-log.test.ts` (line 235)
- Modify: `packages/db/test/delete-guard-runner.test.ts` (lines 318 to 320)
- Modify: `packages/summary/test/rebuild.test.ts` (lines 1377 to 1379)
- Modify: `packages/test-world/src/support.test.ts` (lines 80 to 86)

**Interfaces:**

- Uses: `migrateCentral(options: { url: string; migrationsDir?: string }): Promise<{ applied: string[] }>`
  of `@prb/db`; `testFolder(kind, extra, edit?, options?: { only?: readonly string[] })`,
  `startAuditWorld()`, `AuditWorld.stateP()`, `AuditWorld.migratorUrl`, `AuditWorld.appDb(database)`,
  `AuditWorld.guardOff(database, fn)`, `withAdmin`, `sqlState` of `@prb/test-world`;
  `withAudit(db, context, fn)` of `@prb/audit`.
- Produces: the constraint `audit_chain_check_reason_check` with 7 reasons.

- [ ] **Step 1: Write the failing test TC-R1-41-36**

  File `packages/audit/test/anchor-migration.test.ts`. One `it`:
  `TC-R1-41-36 the migration 0006 adds the reason anchor_mismatch and keeps the rows`.

  1. `await world.stateP()` (`prb_central` with the files `0001` and `0002` only).
  2. `const five = await testFolder('central', {}, undefined, { only: ['0001_platform', '0002_audit_log', '0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard'] })`.
     `expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: five })).toEqual({ applied: ['0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard'] })`.
     This is `prb_central` of `main` before R1-41.
  3. With `world.guardOff('prb_central', ...)`, insert 3 rows in `audit_chain_check`
     (`database_name` `prb_central`, `table_name` `audit_event`; `status` and `reason`: `ok` and
     null, `broken` and `hash_mismatch`, `broken` and `copy_mismatch`). Record
     `select pg_catalog.to_jsonb(c)::text from audit_chain_check c order by id` and
     `select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"`.
  4. Assertions:
     - `expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: ['0006_audit_anchor'] })`
       (no `MigrationError` with the code `migration_changed`).
     - The second call: `toEqual({ applied: [] })`.
     - The `schema_migration` rows of `0001` to `0005` are equal to the recorded rows.
     - The 3 recorded `audit_chain_check` rows are equal to the recorded rows.
     - For each of the 7 reasons `anchor_mismatch`, `hash_mismatch`, `prev_hash_mismatch`,
       `missing_row`, `copy_mismatch`, `trigger_missing`, `unlinked_row_too_old`: as `prb_app`,
       this call resolves:
       ```ts
       withAudit(
         world.appDb('prb_central'),
         {
           actorId: 'audit-chain-check',
           actorRole: 'system',
           action: 'audit.chain_check',
           ip: null,
         },
         (trx) =>
           sql`insert into public.audit_chain_check (database_name, table_name, status,
               checked_rows, last_seq, first_broken_seq, reason)
             values ('prb_central', 'audit_event', 'broken', 0, null, null, ${reason})`.execute(
             trx,
           ),
       );
       ```
       After it, `audit_change` of `prb_central` has 1 new row with `table_name`
       `audit_chain_check`, `operation` `INSERT`, `actor_role` `system` and
       `new_row->>'reason'` = the reason.
     - The same call with `'anchor_mismatch '` (a space at the end) and with `'Anchor_Mismatch'`:
       `expect(await sqlState(<the call>)).toBe('23514')`.
     - `has_table_privilege('prb_app', 'public.audit_chain_check', p)` is `true` for `SELECT` and
       `INSERT`, and `false` for `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`.

- [ ] **Step 2: Change the 6 tests that list the applied central files**

  Each list of the real central files gets `'0006_audit_anchor'` as its last name. The drive lists
  do not change.

  - `audit-default-rights.test.ts`: `applied: ['0002_audit_log', '0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard', '0006_audit_anchor']`.
  - `summary-migrate.test.ts`: `central.applied` gets `'0006_audit_anchor'`; the filter of
    `historyAfter.central` gets `&& r.name !== '0006_audit_anchor'`.
  - `notification-log.test.ts`: `applied: ['0004_notification_log', '0005_audit_delete_guard', '0006_audit_anchor']`.
  - `delete-guard-runner.test.ts` (TC-R1-42-58): the central result becomes
    `toMatchObject({ applied: [DELETE_GUARD_MIGRATION, '0006_audit_anchor'] })`. The drive results
    do not change.
  - `packages/summary/test/rebuild.test.ts`: `applied: ['0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard', '0006_audit_anchor']`.
  - `packages/test-world/src/support.test.ts`: the list of `history(CENTRAL)` gets
    `'0006_audit_anchor'`.

  Then search for other lists:
  `grep -rn "0005_audit_delete_guard'" packages apps --include=*.ts`. Each hit that is a list of
  the real central files gets the new name. Do not change a file of `apps/api` or `apps/otp`: if a
  hit is there, stop and tell the lead agent.

- [ ] **Step 3: Run the tests and see them fail**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor-migration.test.ts`
  Expected: FAIL. The call of `migrateCentral` with all files returns `{ applied: [] }`, not
  `{ applied: ['0006_audit_anchor'] }`.

  Run: `pnpm --filter @prb/test-world exec vitest run src/support.test.ts`
  Expected: FAIL. The history has no `0006_audit_anchor`.

- [ ] **Step 4: Commit the red tests**

  ```bash
  git add packages/audit/test/anchor-migration.test.ts packages/db/test packages/summary/test/rebuild.test.ts packages/test-world/src/support.test.ts
  git commit -m "test(red): TC-R1-41-36"
  ```

- [ ] **Step 5: Write the migration file**

  File `packages/db/migrations/central/0006_audit_anchor.sql`:

  ```sql
  -- R1-41: the chain check compares each audit chain with its hourly anchors in the write-once
  -- store (design 14.4). The result table gets the reason anchor_mismatch. The list has the 6
  -- reasons of 0002 and the new one. The rows that exist stay as they are. The rights of the table
  -- do not change: prb_app has SELECT and INSERT only. A drive database has no such table, so the
  -- drive folder has no file with this number.
  alter table audit_chain_check
    drop constraint audit_chain_check_reason_check,
    add constraint audit_chain_check_reason_check check (reason in ('hash_mismatch',
      'prev_hash_mismatch', 'missing_row', 'copy_mismatch', 'trigger_missing',
      'unlinked_row_too_old', 'anchor_mismatch'));
  ```

  The file has no `begin`, `commit` or `concurrently` (`controlsTransaction` of
  `migration-scan.ts` refuses them).

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter @prb/db build && pnpm --filter @prb/audit exec vitest run test/anchor-migration.test.ts`
  Expected: PASS.

  Run: `pnpm --filter @prb/db test && pnpm --filter @prb/test-world test && pnpm --filter @prb/summary test && pnpm --filter @prb/repo-tests test`
  Expected: PASS (TC-R1-03-81 of `audit-files.test.ts` reads the new file too).

- [ ] **Step 7: Commit**

  ```bash
  git add packages/db/migrations/central/0006_audit_anchor.sql
  git commit -m "feat(db): reason anchor_mismatch for audit_chain_check (R1-41)"
  ```

---

## Task 2: The format of an anchor object

**Files:**

- Create: `packages/audit/src/json-read.ts`
- Create: `packages/audit/src/anchors.ts`
- Modify: `packages/audit/src/chain-check.ts` (imports the 3 moved helpers; no change of behaviour)
- Modify: `packages/audit/src/days.ts`
- Modify: `packages/audit/src/errors.ts`
- Modify: `packages/audit/src/index.ts`
- Test: `packages/audit/test/anchor.unit.test.ts`

**Interfaces:**

- Uses: `canonicalJson(value: JsonValue): string`, `JsonNumber`, `parseLossless(text: string): JsonValue`
  of `canonical-json.ts`; `istDay(at: Date): string`,
  `retainUntil(day: string, retentionDays: number): Date` of `days.ts`; `AuditJobError` of
  `errors.ts`; `AuditTable` of `hash.ts`.
- Produces (all exported from `index.ts`):

  ```ts
  // days.ts: the IST wall clock of the time as 'YYYY-MM-DDTHH:mm:ss.SSS'.
  export function istClock(at: Date): string;

  // json-read.ts: moved from chain-check.ts with the same bodies.
  export const SHA256_HEX: RegExp; // /^[0-9a-f]{64}$/
  export function seqOf(value: unknown): bigint | undefined; // an integer JsonNumber from 1 to 2^63 - 1
  export function decode(bytes: Uint8Array): string | undefined; // UTF-8, fatal
  export function jsonObject(text: string): Record<string, unknown> | undefined;

  // anchors.ts
  export const ANCHOR_PREFIX = 'audit-anchor/';
  export const MAX_ANCHOR_BYTES = 1_048_576;

  export interface AuditAnchor {
    database: string;
    table: AuditTable;
    seq: bigint | null; // null: the table has no linked row
    hash: string | null;
  }

  export type ReadAnchor =
    | { database: string; table: AuditTable; kind: 'point'; seq: bigint; hash: string }
    | { database: string; table: AuditTable; kind: 'empty' }
    | { database: string; table: AuditTable; kind: 'bad'; seq: bigint | null };

  export function anchorKey(at: Date, nonce: string): string; // TypeError for a nonce that is not 32 hex
  export function isAnchorKey(key: string): boolean;
  export function anchorRetainUntil(at: Date, retentionDays: number): Date;
  export function anchorBytes(anchoredAt: Date, anchors: readonly AuditAnchor[]): Buffer; // AuditJobError('anchor_too_large')
  export function readAnchorObject(bytes: Uint8Array): ReadAnchor[] | null; // null: the object cannot be read
  ```

  `errors.ts`: `AuditJobErrorCode` gets `| 'anchor_too_large'` with the comment "The anchor object
  of a run is over MAX_ANCHOR_BYTES: the check would not read it."

- [ ] **Step 1: Write the failing tests**

  File `packages/audit/test/anchor.unit.test.ts` (no container). `NONCE = 'ab'.repeat(16)`.
  `A64 = 'a'.repeat(64)`.

  - `it('TC-R1-41-04 the bytes of an anchor keep each digit of the seq, and the reader gives it back')`:
    - For each seq text `'1'`, `'9007199254740993'`, `'9223372036854775807'`:
      `const bytes = anchorBytes(new Date('2026-12-07T04:35:00.000Z'), [{ database: 'prb_drive_drive_a', table: 'audit_change', seq: BigInt(text), hash: A64 }])`.
      `expect(bytes.toString('utf8')).toMatch(new RegExp('"seq": ?' + text + '[,}]'))`.
      For the second seq: `expect(bytes.toString('utf8')).not.toContain('9007199254740992')`.
      `expect(readAnchorObject(bytes)).toEqual([{ database: 'prb_drive_drive_a', table: 'audit_change', kind: 'point', seq: BigInt(text), hash: A64 }])`.
    - `seq: null, hash: null`: `readAnchorObject(bytes)` is equal to
      `[{ database: 'prb_drive_drive_a', table: 'audit_change', kind: 'empty' }]`.
    - `expect(anchorBytes(at, anchors).equals(anchorBytes(at, anchors))).toBe(true)`, and
      `expect(bytes.toString('utf8')).toBe(canonicalJson(parseLossless(bytes.toString('utf8'))))`.
    - The fields: the parsed object has exactly the keys `anchoredAt` and `anchors`; each anchor
      has exactly `database`, `hash`, `seq`, `table`; `anchoredAt` is `'2026-12-07T04:35:00.000Z'`.
  - `it('TC-R1-41-05 the key names the IST day and hour of the clock')`:

    | Clock                           | `anchorKey(new Date(clock), NONCE)`                |
    | ------------------------------- | -------------------------------------------------- |
    | `2026-12-07T10:05:00+05:30`     | `audit-anchor/2026/12/07/10/0500000-${NONCE}.json` |
    | `2026-12-07T10:59:59.999+05:30` | `audit-anchor/2026/12/07/10/5959999-${NONCE}.json` |
    | `2026-12-07T11:00:00.000+05:30` | `audit-anchor/2026/12/07/11/0000000-${NONCE}.json` |
    | `2026-12-07T23:59:59.999+05:30` | `audit-anchor/2026/12/07/23/5959999-${NONCE}.json` |
    | `2026-12-08T00:00:00.000+05:30` | `audit-anchor/2026/12/08/00/0000000-${NONCE}.json` |
    | `2026-12-07T18:29:59.999Z`      | `audit-anchor/2026/12/07/23/5959999-${NONCE}.json` |

    Each key: `expect(key.startsWith('audit-anchor/')).toBe(true)`,
    `expect(key.startsWith('audit/')).toBe(false)`, `expect(isAnchorKey(key)).toBe(true)`.
    `expect(() => anchorKey(new Date(), 'x')).toThrow(TypeError)`.
    `isAnchorKey` is `false` for `audit-anchor/2026/12/07/1x/0500000-${NONCE}.json`,
    `audit-anchor/2026/12/07/12/0500000-${NONCE}.json.bak`, `audit-anchor/2026/12/07/12.json`,
    `audit-anchor/2026/13/07/12/0500000-${NONCE}.json`,
    `audit-anchor/2026/12/07/24/0500000-${NONCE}.json` and
    `audit/2026/12/07/12/0500000-${NONCE}.json`.

  - `it('TC-R1-41-06 the retain-until time is the end of the IST day of the run plus the retention days')`:

    | Clock                           | Days  | `anchorRetainUntil(...).toISOString()` |
    | ------------------------------- | ----- | -------------------------------------- |
    | `2026-12-07T10:05:00+05:30`     | 1     | `2026-12-08T18:30:00.000Z`             |
    | `2026-12-07T10:05:00+05:30`     | 3650  | `2036-12-04T18:30:00.000Z`             |
    | `2026-12-07T10:05:00+05:30`     | 36500 | `2126-11-13T18:30:00.000Z`             |
    | `2026-12-07T23:59:59.999+05:30` | 3650  | `2036-12-04T18:30:00.000Z`             |
    | `2026-12-08T00:00:00+05:30`     | 3650  | `2036-12-05T18:30:00.000Z`             |

    Each: `expect(anchorRetainUntil(at, days)).toEqual(retainUntil(istDay(at), days))`.

  - `it('TC-R1-41-32 (writer) anchorBytes refuses a body over MAX_ANCHOR_BYTES')`:
    `expect(MAX_ANCHOR_BYTES).toBe(1_048_576)`. With 8000 anchors (`database` `'prb_drive_d' + i`,
    `seq` `BigInt(i + 1)`, `hash` `A64`): `anchorBytes` throws an `AuditJobError` with
    `code: 'anchor_too_large'`. With 100 anchors: no error, and
    `bytes.length <= MAX_ANCHOR_BYTES`.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor.unit.test.ts`
  Expected: FAIL. `anchorBytes`, `anchorKey`, `anchorRetainUntil`, `readAnchorObject`,
  `isAnchorKey` and `MAX_ANCHOR_BYTES` are not exports of `../src/index.js`.

- [ ] **Step 3: Commit the red tests**

  ```bash
  git add packages/audit/test/anchor.unit.test.ts
  git commit -m "test(red): TC-R1-41-04, TC-R1-41-05, TC-R1-41-06, TC-R1-41-32 (writer)"
  ```

- [ ] **Step 4: Write the code**

  1. `days.ts`: add
     ```ts
     // The IST wall clock of the time: 'YYYY-MM-DDTHH:mm:ss.SSS'.
     export function istClock(at: Date): string {
       return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 23);
     }
     ```
  2. `json-read.ts`: move `SHA256_HEX`, `INTEGER`, `INT8_MAX`, `UTF8`, `seqOf`, `decode` and
     `jsonObject` from `chain-check.ts`, with the same bodies and comments. `chain-check.ts`
     imports `SHA256_HEX`, `seqOf`, `decode` and `jsonObject` from `./json-read.js`.
  3. `anchors.ts` (the part without the store; `readAnchors` comes in Task 4):
     ```ts
     const ANCHOR_NAME =
       /^[0-9]{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12][0-9]|3[01])\/([01][0-9]|2[0-3])\/[0-5][0-9][0-5][0-9][0-9]{3}-[0-9a-f]{32}\.json$/;
     const NONCE = /^[0-9a-f]{32}$/;
     const ANCHORED_AT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
     const DATABASE_NAME = /^[a-z0-9_]{1,63}$/;

     export function anchorKey(at: Date, nonce: string): string {
       if (!NONCE.test(nonce)) throw new TypeError('bad anchor nonce');
       const clock = istClock(at); // 'YYYY-MM-DDTHH:mm:ss.SSS'
       const day = clock.slice(0, 10).replaceAll('-', '/');
       const time = `${clock.slice(14, 16)}${clock.slice(17, 19)}${clock.slice(20, 23)}`;
       return `${ANCHOR_PREFIX}${day}/${clock.slice(11, 13)}/${time}-${nonce}.json`;
     }

     export function isAnchorKey(key: string): boolean {
       return key.startsWith(ANCHOR_PREFIX) && ANCHOR_NAME.test(key.slice(ANCHOR_PREFIX.length));
     }

     export function anchorRetainUntil(at: Date, retentionDays: number): Date {
       return retainUntil(istDay(at), retentionDays);
     }

     export function anchorBytes(anchoredAt: Date, anchors: readonly AuditAnchor[]): Buffer {
       const body = Buffer.from(
         canonicalJson({
           anchoredAt: anchoredAt.toISOString(),
           anchors: anchors.map((anchor) => ({
             database: anchor.database,
             table: anchor.table,
             seq: anchor.seq === null ? null : new JsonNumber(anchor.seq.toString()),
             hash: anchor.hash,
           })),
         }),
         'utf8',
       );
       if (body.length > MAX_ANCHOR_BYTES) throw new AuditJobError('anchor_too_large');
       return body;
     }
     ```
  4. `readAnchorObject(bytes)`. The rules, in this order:
     - The bytes are not UTF-8, the text is not a JSON object, the object has a key that is not
       `anchoredAt` or `anchors`, `anchoredAt` is not a string that matches `ANCHORED_AT`, or
       `anchors` is not an array: return `null`.
     - An element that is not a JSON object, whose `database` is not a string that matches
       `DATABASE_NAME`, or whose `table` is not `audit_event` or `audit_change`: return `null` (the
       object cannot say which table the anchor is for).
     - Else, for each element, with `seq = seqOf(element.seq)`:
       - a key that is not `database`, `table`, `seq` or `hash`: `kind: 'bad'`, `seq: seq ?? null`;
       - `element.seq === null && element.hash === null` (both keys are there): `kind: 'empty'`;
       - `seq !== undefined` and `hash` is a string that matches `SHA256_HEX`: `kind: 'point'`;
       - else `kind: 'bad'`, `seq: seq ?? null`.
     - 2 or more elements with the same `database` and `table`: each of them becomes `kind: 'bad'`
       with its `seq` (`null` for an `empty` one).
  5. `errors.ts`: add the code `anchor_too_large`.
  6. `index.ts`: export `ANCHOR_PREFIX`, `MAX_ANCHOR_BYTES`, `anchorBytes`, `anchorKey`,
     `anchorRetainUntil`, `isAnchorKey`, `readAnchorObject`, the types `AuditAnchor` and
     `ReadAnchor`, and `istClock`.

- [ ] **Step 5: Run the tests and see them pass**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor.unit.test.ts test/days.unit.test.ts test/chain-check.seam.test.ts`
  Expected: PASS.

  Run: `pnpm --filter @prb/audit test`
  Expected: PASS (the move of the helpers changes no result of R1-03).

- [ ] **Step 6: Commit**

  ```bash
  git add packages/audit/src
  git commit -m "feat(audit): key, bytes and reader of an anchor object (R1-41)"
  ```

---

## Task 3: The anchor job `runAuditAnchor`

**Files:**

- Create: `packages/audit/src/jobs/anchor.ts`
- Create: `packages/audit/src/jobs/store-check.ts`
- Modify: `packages/audit/src/jobs/daily-copy.ts` (imports `checkStore`; its own copy is removed)
- Modify: `packages/audit/src/index.ts`
- Create: `packages/audit/test/support/anchor-world.ts`
- Test: `packages/audit/test/anchor-job.test.ts`, `packages/audit/test/anchor-source.unit.test.ts`

**Interfaces:**

- Uses (exact signatures of `main`):
  - `openAuditDatabases(centralDatabaseUrl: string): AuditDatabases` with `central`, `list()`,
    `open(ref)`, `close()`; `AuditDatabaseRef { database, driveCode, host, port, state }`.
  - `isUnavailable(error: unknown): boolean` of `connection.ts`.
  - `storage<T>(operation: () => Promise<T>): Promise<T>`,
    `AuditStore.put(key: string, body: Uint8Array, retainUntil: Date): Promise<void>` and
    `AuditStore.assertWriteOnce(): Promise<void>` of `store.ts`.
  - `logTableFailed(logger: AuditLogger, database: string, table: AuditTable, error: unknown): void`
    of `jobs/failures.ts`.
  - `AuditJobDeps { centralDatabaseUrl: string; logger: AuditLogger; now?: () => Date }` and
    `AuditLogger` of `jobs/link.ts`.
  - `anchorKey`, `anchorBytes`, `anchorRetainUntil`, `AuditAnchor` of Task 2.
- Produces:

  ```ts
  // jobs/store-check.ts: moved from daily-copy.ts with the same body.
  export async function checkStore(store: AuditStore, logger: AuditLogger): Promise<void>;

  // jobs/anchor.ts
  export const AUDIT_ANCHOR_JOB = 'audit-anchor';
  export const AUDIT_ANCHOR_QUEUE = 'audit-anchor';

  export interface AuditAnchorEntry {
    database: string;
    table: AuditTable;
    status: 'anchored' | 'skipped' | 'unavailable' | 'failed';
    seq: number | null; // the anchored seq; null: no linked row, or no anchor
  }

  export type AuditAnchorDeps = AuditJobDeps & { store: AuditStore; retentionDays: number };

  export async function runAuditAnchor(
    deps: AuditAnchorDeps,
  ): Promise<{ entries: AuditAnchorEntry[] }>;
  ```

  `index.ts` exports `runAuditAnchor`, `AUDIT_ANCHOR_JOB`, `AUDIT_ANCHOR_QUEUE` and the types
  `AuditAnchorDeps` and `AuditAnchorEntry`.

- [ ] **Step 1: Write the test support file**

  File `packages/audit/test/support/anchor-world.ts` (not a test). It gives:

  - `T10 = '2026-12-07T10:05:00+05:30'`, `T11 = '2026-12-07T11:05:00+05:30'`,
    `RETAIN_UNTIL = '2036-12-04T18:30:00.000Z'`, `RETENTION_DAYS = 3650`.
  - `runAnchor(world, store, at, url = world.appUrl)`: calls
    `runAuditAnchor({ centralDatabaseUrl: url, logger, store, retentionDays: 3650, now: () => new Date(at) })`
    with a log recorder (as `recorder()` of `chain-check-copy.test.ts`). It returns
    `{ entries, lines }`, or `{ error, lines }` when the run throws.
  - `runCheck(world, store, at)`: calls
    `runAuditChainCheck({ centralDatabaseUrl: world.appUrl, logger, unlinkedMaxAgeMinutes: 60, store, now: () => new Date(at) })`
    and returns `{ entries, lines }`, or `{ error, lines }`.
  - `anchorObjects(root, bucket)`: with the root keys, `ListObjectVersions` with the prefix
    `audit-anchor/` (all pages), then for each version `GetObject` and `GetObjectRetention`. It
    returns `{ key, versionId, bytes, text, parsed, mode, retainUntil, sse }[]`.
  - `anchorsOf(objects)`: the list of `{ key, database, table, seq (text or null), hash }` of all
    objects.
  - `lastLinked(world, database, table)`: as admin, 1 fixed statement for each table:
    `select seq::text as seq, hash from audit_change where seq is not null order by seq desc limit 1`
    (and the same for `audit_event`). It returns `{ seq, hash }` or `{ seq: null, hash: null }`.
  - `expectTrueAnchors(world, anchors)`: for each anchor with a seq, the row of that `seq` in its
    database and table exists, and its `hash` column is equal to the anchor hash.
  - `seedRange(world, database, table, from, to, linkedAt: (seq: number) => string, reason = 'seed')`:
    `seedLinkedRows(world, database, table, rows, hashLine)` with
    `values: { ...seedValues(table, seq), reason }`.
  - `stateK1(world, ...moreDrives)`: `world.stateA(...moreDrives)`, `emptyAuditTables(world)`,
    then step 1 of state `K`: each of the 6 tables gets `seq` 1 to 5 with `linked_at`
    `2026-12-07T09:00:00+05:30` (the rows of `drive_b` with `reason` `'seed-b'`); `audit_change` of
    `prb_drive_drive_a` gets `seq` 1 to 20 with `linked_at` = 09:00 IST plus `seq` minutes.
  - `stateK(world, store)`: `stateK1`, `runAnchor` at `T10` (run `R10`), then `seq` 21 to 40 in
    `audit_change` of `prb_drive_drive_a` with `linked_at` = `2026-12-07T09:50:00+05:30` plus `seq`
    minutes, then `runAnchor` at `T11` (run `R11`).
  - `recalculateFrom(world, database, table, s)`: with `world.guardOff`, set `new_row` of the row
    `seq` `s` to `{"payment_state":"failed"}`. Then, for each row from `s` in `seq` order: set its
    `prev_hash` to the hash of the row before (64 times `0` for `seq` 1), read
    `to_jsonb(row)::text` with the time zone `UTC`, and set its `hash` to `hashLine(line)`. One
    fixed statement for each table. After it, the helper asserts that
    `checkAuditChain({ url: world.appUrl, database, table })` returns `status: 'ok'`.

- [ ] **Step 2: Write the failing tests of the job**

  File `packages/audit/test/anchor-job.test.ts`. `beforeAll`: `startAuditWorld()` and
  `startObjectStore()`; a root client and a worker client (as `chain-check-copy.test.ts`). Each
  test uses a new bucket with `ObjectLockEnabledForBucket: true`. A module list `recorded: string[]`
  gets each log line (`JSON.stringify`), each result, `String(error)` of each thrown error and the
  text of each anchor object of the tests TC-R1-41-01, 03, 08, 09, 10, 11, 12 and 16.

  - `it('TC-R1-41-01 a run puts 1 object with a true anchor of each of the 6 tables')`: `stateK1`.
    Record `lastLinked` of the 6 tables. `runAnchor` at `T10`. Assertions:
    - `entries` is equal to the 6 entries in the order `prb_central`, `prb_drive_drive_a`,
      `prb_drive_drive_b`, each `audit_event` then `audit_change`, each `status: 'anchored'`, `seq`
      `5` (`20` for `prb_drive_drive_a` / `audit_change`).
    - `anchorObjects` has length 1. Its key passes `isAnchorKey` and starts with
      `audit-anchor/2026/12/07/10/0500000-`. `mode` is `COMPLIANCE`, `retainUntil.toISOString()` is
      `2036-12-04T18:30:00.000Z`, `sse` is `AES256`. The key has 1 version.
    - `anchorsOf` has exactly 6 anchors, 1 for each database and table, each with the recorded
      `seq` and `hash`. `parsed.anchoredAt` is `2026-12-07T04:35:00.000Z`.
    - No key of the bucket starts with `audit/`.
    - The `info` lines are exactly
      `[{ event: 'audit_anchor_run', anchored: 6, skipped: 0, unavailable: 0, failed: 0 }]`. No
      line at level `error`.
  - `it('TC-R1-41-02 only linked rows are anchored, and the job does not link')`: `world.stateA()`.
    Record `lastLinked(DRIVE_A, 'audit_change')` as `n`, `h`. 3 calls of
    `withAudit(world.appDb(DRIVE_A), CTX1, ...)` insert `A-0071`, `A-0072`, `A-0073`. `runAnchor`
    at `T10`: the anchor of the table has `seq` `n` and `hash` `h`; the 3 new `audit_change` rows
    still have `seq` null. `world.link()`. `runAnchor` at `T11`: the anchor of the second object
    has `seq` `n + 3` and the `hash` of that row. `expectTrueAnchors` for both objects.
  - `it('TC-R1-41-03 a table with no linked row gets a null anchor, and the job does not fail')`:
    `world.stateA('drive_n')`, then empty `audit_event` of `prb_drive_drive_n` (guard off).
    `runAnchor` at `T10`: no `error` line; the entry of `prb_drive_drive_n` / `audit_event` is
    `{ status: 'anchored', seq: null }`; its anchor is `{ seq: null, hash: null }`; the other
    anchors are true. `runCheck` at `2026-12-07T10:30:00+05:30`: that entry has `status: 'ok'` and
    `checkedRows: 0`. Then 1 `withAudit(world.appDb(<drive_n>), CTX1, ...)` that writes 1
    `audit_event` row, `world.link()`, `runAnchor` at `T11`: the anchor has `seq` `1` and the hash
    of row 1.
  - `it('TC-R1-41-07 no key can remove or change an anchor object, and the check reads the oldest version')`:
    the state of TC-R1-41-01. With the worker client, then with the root client, for the anchor
    object: (1) `DeleteObjectCommand` with `VersionId`; (2) `PutObjectRetentionCommand` mode
    `COMPLIANCE` until `2027-01-01T00:00:00Z`; (3) `PutObjectRetentionCommand` mode `GOVERNANCE`:
    each is rejected with the name `AccessDenied` (use the same matcher as the Object Lock test of
    `chain-check-copy.test.ts`). Then the first version still has the same bytes, mode `COMPLIANCE`
    and retain-until `2036-12-04T18:30:00.000Z`. (4) `DeleteObjectCommand` without `VersionId` adds
    a delete marker. (5) `PutObjectCommand` at the same key with the bytes `{}` adds a second
    version. `runCheck` at `2026-12-07T10:30:00+05:30`: all 6 entries have `status: 'ok'`.
  - `it('TC-R1-41-08 a bucket without Object Lock fails the run before any put')`: a bucket made
    without Object Lock. `stateK1`. Record all rows of the audit tables of the 3 databases.
    `runAnchor` at `T10`: `error` is an `AuditJobError` with `code: 'bucket_not_write_once'`. The
    bucket has no version and no delete marker. The recorded rows do not change. The log lines are
    exactly 1 `error` line `{ event: 'audit_store_check_failed', reason: 'bucket_not_write_once' }`,
    and no line `audit_anchor_run`.
  - `it('TC-R1-41-09 (stopped store) the run fails, and the next run puts the anchors')`:
    `stateK1`. `s3.stopServer()`. `runAnchor` at `T10` throws (not an `AuditJobError`; no entry).
    `s3.startServer()` (in `finally`). The bucket has no object; the audit rows do not change.
    The second `runAnchor` at `T10`: the assertions of TC-R1-41-01. Timeout 120 s.
  - `it('TC-R1-41-09 (put fails 1 time) the next run puts 1 object')`: a store
    `{ ...real, put }` whose first `put` rejects with
    `Object.assign(new Error('slow down'), { name: 'SlowDown' })`. The first run throws that
    error. The second run completes: 1 object, 6 true anchors, no key with more than 1 version.
  - `it('TC-R1-41-09 (no answer) a store that never answers makes the run fail within 30 s')`: a
    server that accepts the connection and never answers (copy the helper of
    `TC-R1-03-75 (no answer)` of `daily-copy.test.ts`), with
    `createS3AuditStore(config, { connectionTimeoutMs: 1000, requestTimeoutMs: 2000 })`. The run
    throws, and `Date.now() - started < 30_000`.
  - `it('TC-R1-41-10 a drive that does not answer gets unavailable entries, and the run goes on')`:
    `drive_a` on the first server, `drive_big` on a second server (`startSecondServer` of
    `@prb/test-world`, as `TC-R1-03-64` of `chain-check-job.test.ts`), and `drive_c` on the first
    server. Each drive has `seq` 1 to 3 in both audit tables. Stop the second server. `runAnchor`
    at `T10` completes: the 2 entries of `prb_drive_drive_big` are
    `{ status: 'unavailable', seq: null }`; the entries of `prb_central`, `prb_drive_drive_a` and
    `prb_drive_drive_c` are `anchored` with true anchors; the object has no anchor of
    `prb_drive_drive_big`. The `error` lines are exactly
    `[{ event: 'audit_database_unavailable', database: 'prb_drive_drive_big', drive: 'drive_big' }]`.
    The `info` line has `unavailable: 2`. No line holds `postgres://` or the app password. Start
    the second server. `runAnchor` at `T11`: the 2 entries are `anchored` with `seq: 3`.
  - `it('TC-R1-41-11 an error of one drive table gives a failed entry, the other anchors are put, and the run throws tables_failed')`:
    `world.stateA('drive_c')`. As admin in `prb_drive_drive_a`:
    `revoke select on audit_event from prb_app`. `runAnchor` at `T10`: `error` is an
    `AuditJobError` with `code: 'tables_failed'`. The `error` lines are exactly 1 line with the
    fields `event` `audit_table_failed`, `database` `prb_drive_drive_a`, `table` `audit_event`,
    `errorName` (a string) and `errorCode` `42501`, and no other field. The `info` line
    `{ event: 'audit_anchor_run', anchored: 7, skipped: 0, unavailable: 0, failed: 1 }` is the last
    line. The bucket has 1 object with 7 true anchors and no anchor of `prb_drive_drive_a` /
    `audit_event`.
  - `it('TC-R1-41-12 the run fails when the central database does not answer')`: the app URL with
    a port where no server listens (as the test `TC-R1-03-64 (central)` of
    `chain-check-job.test.ts`). `runAnchor`: the error has `code: 'ECONNREFUSED'`. The bucket has
    no object. `String(error)` and each log line hold no `postgres://` and no app password.
  - `it('TC-R1-41-13 a drive that is not ready gets skipped entries and no session')`: state `A`
    plus the registry rows `drive_c1` (`creating`) and `drive_f1` (`failed`) and their databases
    (as TC-R1-03-107 of `apps/worker/test/audit-jobs.test.ts`). A sampler reads
    `pg_stat_activity` each 50 ms during the run. `runAnchor` at `T10`: the 4 entries of the 2
    drives are `{ status: 'skipped', seq: null }`; the other 6 are `anchored`; the object has no
    anchor of the 2 drives; no sampled session has `datname` `prb_drive_drive_c1` or
    `prb_drive_drive_f1`; no `error` line; the `info` line has `skipped: 4`.
  - `it('TC-R1-41-14 a drive that becomes ready during a run gets its first anchor in the next run (default until the owner answers Q-c)')`:
    `world.stateA('drive_c1')`, `seq` 1 to 3 in both audit tables of `prb_drive_drive_c1`, then as
    admin (with the audit context of the test actor) set `drive_database.state` of `drive_c1` to
    `creating`. A test store `{ ...real, put }`: before its first `put`, it sets the state to
    `ready`. `runAnchor` at `T10` with the test store: the 2 entries of the drive are `skipped`;
    the object has no anchor of it. `runCheck` at `2026-12-07T10:30:00+05:30`: the 2 entries of
    the drive are `ok`. `runAnchor` at `T11` with the normal store: the 2 entries are `anchored`,
    `seq: 3`, with true anchors.
  - `it('TC-R1-41-16 the anchor holds the stored hash of a row with Bengali text, and no row value')`:
    `world.stateA()`. 2 audited inserts in `drive_a` with the names `রহিম শেখ` and
    `Sk.  Rahaman ` (as TC-R1-03-33), `world.link()`. `m` = `lastLinked(DRIVE_A, 'audit_change')`.
    `runAnchor` at `T10`: the anchor has `seq` `m.seq` and `hash` `m.hash`, and
    `m.hash === hashLine(<to_jsonb text of row m in UTC>)`. The object text holds no `রহিম` and no
    `Rahaman`. `runCheck` at `2026-12-07T10:30:00+05:30`: all entries `ok`.
  - `it('TC-R1-41-17 the anchor job changes no row of any table')`: `stateK1`. Record
    `select count(*)` of each table of schema `public` of the 3 databases, and
    `select to_jsonb(t)::text ... order by id` of both audit tables of each. `runAnchor` at `T10`.
    All counts and all audit rows are equal to the recorded values.
    `select to_regclass('public.audit_anchor')` is null in `prb_central`.
  - `it('TC-R1-41-20 the read of the last linked row uses the index of seq')`: `world.stateA()`.
    1 insert with the guard off (`world.guardOff`) writes 20 000 linked `audit_change` rows on
    `drive_a` after the rows of state A (the hashes are not true hashes). The test has the
    2 statement texts of the job as constants. It asserts that `src/jobs/anchor.ts` contains each
    text (compare with all white space as 1 space). As `prb_app`, `explain` of the `audit_change`
    statement: the plan text matches `/Index (Only )?Scan( Backward)? using audit_change_seq_key/`
    and does not contain `Seq Scan`. `runAnchor` at `T10`: the anchor `seq` is equal to
    `select max(seq) from audit_change`. Timeout 30 s.
  - `it('TC-R1-41-21 a second and a third run of the same hour put new keys, and no key gets a second version')`:
    the state of TC-R1-41-01; record the versions. `runAnchor` at `T10` again. Then `seq` 21 to 25
    in `audit_change` of `prb_drive_drive_a`, and `runAnchor` at `T10` again. Each run completes
    with no `error` line and each entry `anchored`. The bucket has 3 keys, each with 1 version;
    the recorded version is still there. `expectTrueAnchors` for all. The anchors of
    `prb_drive_drive_a` / `audit_change` are `20`, `20`, `25`. `runCheck` at
    `2026-12-07T10:30:00+05:30`: all entries `ok`.
  - `it('TC-R1-41-22 2 runs at the same time both complete with true anchors')`: `stateK1`.
    `Promise.all` of 2 `runAnchor` at `T10` and 1 `seedRange` of `seq` 21 to 25 in `audit_change`
    of `prb_drive_drive_a`. Both runs complete (no `error` field, no log text `40P01` or `40001`).
    The bucket has 2 keys, each with 1 version. `expectTrueAnchors`. Each anchor of
    `prb_drive_drive_a` / `audit_change` has `seq` `20` or `25`. `runCheck` at
    `2026-12-07T10:30:00+05:30`: all entries `ok`.
  - `it('TC-R1-41-23 the anchor job does not block an insert, and its seq does not go down')`:
    `world.stateA()`, `drive_a` with 2000 linked `audit_change` rows (`seedRange`). At the same
    time: 5 `prb_app` sessions with `set lock_timeout = '1s'`, each 200 audited inserts; a loop
    that calls `runAuditLink` each 100 ms; 10 `runAnchor` calls in sequence at
    `2026-12-07T10:05:00+05:30`, `11:05`, ... `19:05`. Then `world.link()` and `runCheck` at
    `2026-12-07T19:30:00+05:30`. No insert fails (no SQLSTATE `55P03`). `expectTrueAnchors` for
    all 10 objects. For each database and table, the anchored `seq` values in key order do not go
    down. All check entries `ok`. Timeout 300 s.
  - `it('TC-R1-41-15 no log line, result, error or object of the runs has a secret, a key, a hash or a row value')`
    (the last test of the file): `expect(recorded.length).toBeGreaterThan(20)`. No text of
    `recorded` holds `s3.workerKeys.secretAccessKey`, `s3.workerKeys.accessKeyId`,
    `APP_PASSWORD` or `postgres://`. No log line holds `audit-anchor/`, a match of
    `/[0-9a-f]{64}/`, `203.0.113.7`, `cand-0001` or `রহিম`. Each recorded object, parsed, has only
    the keys `anchoredAt` and `anchors`, and each anchor has only `database`, `table`, `seq`,
    `hash`.

  File `packages/audit/test/anchor-source.unit.test.ts`:

  - `it('TC-R1-41-19 the anchor code has no dynamic SQL and no call that removes or changes an object')`:
    read `anchors.ts`, `json-read.ts`, `jobs/anchor.ts`, `jobs/store-check.ts`, `chain-check.ts`
    and `jobs/chain-check.ts` of `packages/audit/src`, and each file under `apps/worker/src`.
    - No file contains `sql.raw`, `sql.id`, `sql.ref`, `sql.table`, `sql.lit`, `DeleteObject`,
      `PutObjectRetention`, `PutObjectLegalHold` or `BypassGovernanceRetention`.
    - In the 6 files of `packages/audit/src`: find each `sql` template (the text from `` sql` `` or
      `` sql<...>` `` to the next `` ` ``). No `${...}` of a template is `${table}`,
      `${database}`, `${ref.database}` or `${options.table}`, except as a value after `=` in a
      `where` clause (the 1 statement of `expectedLastSeq` in `chain-check.ts`). No `${...}` comes
      directly after `from`, `join`, `into` or `public.`.
    - `jobs/anchor.ts` contains the fixed texts `from public.audit_event t` and
      `from public.audit_change t`.

- [ ] **Step 3: Run the tests and see them fail**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor-job.test.ts test/anchor-source.unit.test.ts`
  Expected: FAIL. `runAuditAnchor` is not an export of `../src/index.js`; the file
  `src/jobs/anchor.ts` does not exist.

- [ ] **Step 4: Commit the red tests**

  ```bash
  git add packages/audit/test/support/anchor-world.ts packages/audit/test/anchor-job.test.ts packages/audit/test/anchor-source.unit.test.ts
  git commit -m "test(red): TC-R1-41-01 to -03, -07 to -17, -19 to -23"
  ```

- [ ] **Step 5: Write the code**

  1. `jobs/store-check.ts`: move `checkStore` from `daily-copy.ts` (same body, same log line
     `audit_store_check_failed` with `reason` `bucket_not_write_once` or `store_error`).
     `daily-copy.ts` imports it.
  2. `jobs/anchor.ts`. The header comment tells the rules below. The steps of `runAuditAnchor`:
     1. `const now = deps.now?.() ?? new Date();`
     2. `await checkStore(deps.store, deps.logger);` (before a database is opened).
     3. `const databases = openAuditDatabases(deps.centralDatabaseUrl);` and
        `const refs = await databases.list();` 1 time (default of Q-c).
     4. For each `ref` in order:
        - `ref.state !== 'ready'`: 2 entries `{ status: 'skipped', seq: null }`.
        - Else `db = ref.driveCode === null ? databases.central : databases.open(ref)`. For
          `audit_event`, then `audit_change`: `lastLinked(db, table)`.
          - An error of `prb_central` (`ref.driveCode === null`): throw it.
          - An error of a drive with `isUnavailable(error)`: 1 `error` line
            `{ event: 'audit_database_unavailable', database, drive }` for the drive; this table
            and each later table of the drive get `{ status: 'unavailable', seq: null }` (as
            `linkDatabase` of `jobs/link.ts`).
          - Each other error of a drive table: `logTableFailed(...)` and
            `{ status: 'failed', seq: null }`.
          - No error: keep the anchor `{ database, table, seq, hash }`.
     5. `putAnchors(deps.store, now, anchors, deps.retentionDays)`:
        ```ts
        const body = anchorBytes(now, anchors);
        const key = anchorKey(now, randomBytes(16).toString('hex'));
        await storage(() => store.put(key, body, anchorRetainUntil(now, retentionDays)));
        ```
        The job does not read the store before the put (D2). After the put, each kept anchor gives
        the entry `{ status: 'anchored', seq: seq === null ? null : Number(seq) }`. The entries
        keep the order of step 4.
     6. Close the pools as `runAuditLink` does (also on an error; an error of the close does not
        hide the error of the run).
     7. `deps.logger.info({ event: 'audit_anchor_run', anchored, skipped, unavailable, failed }, 'audit anchor run')`.
     8. `if (failed > 0) throw new AuditJobError('tables_failed');`
     9. Return `{ entries }`.

     `lastLinked` has one fixed statement for each table:

     ```ts
     interface LastLinked {
       seq: string;
       hash: string;
     }

     async function lastLinked(
       db: Kysely<unknown>,
       table: AuditTable,
     ): Promise<{ seq: bigint | null; hash: string | null }> {
       const found =
         table === 'audit_event'
           ? await sql<LastLinked>`select t.seq::text as seq, t.hash from public.audit_event t
               where t.seq is not null order by t.seq desc limit 1`.execute(db)
           : await sql<LastLinked>`select t.seq::text as seq, t.hash from public.audit_change t
               where t.seq is not null order by t.seq desc limit 1`.execute(db);
       const row = found.rows[0];
       return row === undefined
         ? { seq: null, hash: null }
         : { seq: BigInt(row.seq), hash: row.hash };
     }
     ```

     The statement reads `seq` and `hash` of 1 row in 1 snapshot. It takes no lock that an insert
     or the link job waits for (TC-R1-41-23). The job does not compute a hash.

  3. `index.ts`: the exports of "Interfaces".

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor-job.test.ts test/anchor-source.unit.test.ts`
  Expected: PASS.

  Run: `pnpm --filter @prb/audit test`
  Expected: PASS, line coverage 80 % or more.

- [ ] **Step 7: Commit**

  ```bash
  git add packages/audit/src
  git commit -m "feat(audit): hourly anchor job runAuditAnchor (R1-41)"
  ```

---

## Task 4: The chain check compares each chain with its anchors

**Files:**

- Modify: `packages/audit/src/anchors.ts` (`readAnchors`, `AnchorSet`, `TableAnchors`)
- Modify: `packages/audit/src/chain-check.ts`
- Modify: `packages/audit/src/jobs/chain-check.ts`
- Modify: `packages/audit/src/index.ts`
- Test: `packages/audit/test/anchor-check.test.ts`

**Interfaces:**

- Uses: `AuditStore.listOldest(prefix: string): Promise<AuditStoreKey[]>` (an item is
  `{ key, oldest: { versionId, size } | undefined }`),
  `AuditStore.getVersion(key: string, versionId: string): Promise<Uint8Array>` and `storage(...)`
  of `store.ts`; `rowHashes(db, table, seqs: readonly string[]): Promise<Map<string, string>>`,
  `lowest(problems)`, `Problem { reason; seq: bigint | null }` and `PAGE_ROWS` of `chain-check.ts`
  (private; the new function `compareAnchors` is in the same file); `readAnchorObject`,
  `isAnchorKey`, `ANCHOR_PREFIX`, `MAX_ANCHOR_BYTES` of Task 2; the migration of Task 1; `stateK`
  and `recalculateFrom` of Task 3.
- Produces:

  ```ts
  // anchors.ts
  export interface TableAnchors {
    // The anchored hashes of each anchored seq (the seq as bigint text).
    points: ReadonlyMap<string, ReadonlySet<string>>;
    // 1 item for each anchor problem of the table: the seq of the anchor, or null.
    badSeqs: readonly (bigint | null)[];
  }

  export interface AnchorSet {
    forTable(database: string, table: AuditTable): TableAnchors;
  }

  // All anchor objects of the store, each in its oldest version, from 1 listing of the versions.
  export async function readAnchors(store: AuditStore): Promise<AnchorSet>;

  // chain-check.ts
  export type ChainReason = /* the 6 reasons of R1-03 */ 'anchor_mismatch';

  export interface ChainCheckOptions {
    // ... the fields of main
    anchors?: AnchorSet; // the anchors that a job read for the run; none: read with `store`
  }
  ```

  `index.ts` exports `readAnchors` and the types `AnchorSet` and `TableAnchors`.

- [ ] **Step 1: Write the failing tests**

  File `packages/audit/test/anchor-check.test.ts`. `beforeAll` as `anchor-job.test.ts`. A helper
  `fresh()` gives a new bucket and its store (worker keys), then `stateK(world, store)`. "Reset"
  means a new call of `fresh()`. `CHANGE` is `prb_drive_drive_a` / `audit_change`.
  `T1130 = '2026-12-07T11:30:00+05:30'`, `T1230 = '2026-12-07T12:30:00+05:30'`. A helper
  `entryOf(run, database, table)`. A helper `putLocked(bucket, key, bytes)` puts with the root
  keys, `ObjectLockMode: 'COMPLIANCE'`, retain-until `2036-12-04T18:30:00Z` and
  `ChecksumAlgorithm: 'SHA256'`. A helper `objectWith(change)` makes the text of an anchor object
  with the true anchors of the 6 tables (`lastLinked`), where `change` replaces or adds the anchor
  text of `CHANGE`. It writes plain JSON text (the seq is put in as text), not `anchorBytes`, so
  that a bad value is possible.
  `KEY12 = anchorKey(new Date('2026-12-07T12:05:00+05:30'), 'cd'.repeat(16))`.

  - `it('TC-R1-41-24 the check with true anchors is ok for each table')`: `fresh()`. `runCheck` at
    `T1130`: all 6 entries `status: 'ok'`; the entry of `CHANGE` has `checkedRows: 40`,
    `lastSeq: 40`. `checkAuditChain({ url: world.appUrl, database, table, store, now: () => new Date(T1130) })`
    for each of the 6 tables returns `status: 'ok'`. `audit_chain_check` has 6 rows, each with
    `status` `ok`.
  - `it.each` over (a) to (f):
    `'TC-R1-41-25 (%s) a recalculated chain is broken with anchor_mismatch at the lowest anchored seq'`.
    Reset for each. `runCheck` at `T1130`.

    | Part | Change                                                                                                                                                                                                            | Expected entry of the changed table                                                                       |
    | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
    | (a)  | `recalculateFrom(DRIVE_A, 'audit_change', 12)`                                                                                                                                                                    | `broken`, `anchor_mismatch`, `firstBrokenSeq: 20`, `checkedRows: 40`, `lastSeq: 40`, `triggerTable: null` |
    | (b)  | from 20                                                                                                                                                                                                           | `firstBrokenSeq: 20`                                                                                      |
    | (c)  | from 21                                                                                                                                                                                                           | `firstBrokenSeq: 40`                                                                                      |
    | (d)  | from 1                                                                                                                                                                                                            | `firstBrokenSeq: 20`                                                                                      |
    | (e)  | as (a), but as `prb_migrator` with `set role prb_owner`: the guard trigger is turned off with DDL and `grant update on audit_change to prb_owner` (copy the steps of `TC-R1-03-111` (b) of `chain-check.test.ts`) | as (a)                                                                                                    |
    | (f)  | `recalculateFrom('prb_central', 'audit_event', 3)`                                                                                                                                                                | the entry of `prb_central` / `audit_event`: `anchor_mismatch`, `firstBrokenSeq: 5`                        |

    Each part: the other 5 entries are `ok`. Part (a) also asserts:
    - `checkAuditChain` without `store` returns `status: 'ok'` and `checkedRows: 40`;
    - the `error` lines of the run are exactly
      `[{ event: 'audit_chain_broken', database: 'prb_drive_drive_a', table: 'audit_change', seq: 20, reason: 'anchor_mismatch' }]`
      (no other field, so no hash and no value of a row);
    - `audit_chain_check` has the row `status` `broken`, `reason` `anchor_mismatch`,
      `first_broken_seq` `20`, `checked_rows` `40`, `last_seq` `40`;
    - `audit_change` of `prb_central` has the `INSERT` row of that `audit_chain_check` row, with
      `actor_role` `system` and `actor_id` `audit-chain-check` (the audit gate).

  - `it.each` `'TC-R1-41-26 (%s) only a change at or before the last anchor is found'`: `fresh()`
    plus `seq` 41 to 45 in `CHANGE` with `linked_at` 11:10 to 11:14 IST. (a) recalculate from 41,
    `runCheck` at `T1130`: all entries `ok`. (b) recalculate from 40: `anchor_mismatch`,
    `firstBrokenSeq: 40`.
  - `it.each` `'TC-R1-41-27 (%s) a missing row at an anchored seq is anchor_mismatch at that seq'`.
    Reset for each. Parts (a) to (d) also empty `audit_chain_check` (guard off). All changes are
    as admin with the guard off in `CHANGE`. `runCheck` at `T1130`.

    | Part | Change                                                                                  | Expected                                                                   |
    | ---- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
    | (a)  | delete the rows `seq` 31 to 40                                                          | `anchor_mismatch`, `firstBrokenSeq: 40`, `checkedRows: 30`, `lastSeq: 30`  |
    | (b)  | `truncate audit_change`                                                                 | `anchor_mismatch`, `firstBrokenSeq: 20`, `checkedRows: 0`, `lastSeq: null` |
    | (c)  | `truncate audit_change`, then `seedRange` `seq` 1 to 50 with `reason` `'other'`         | `anchor_mismatch`, `firstBrokenSeq: 20`, `checkedRows: 50`                 |
    | (d)  | delete the row `seq` 40                                                                 | `anchor_mismatch`, `firstBrokenSeq: 40`, `checkedRows: 39`                 |
    | (e)  | `runCheck` at `2026-12-07T11:20:00+05:30` first (keep `audit_chain_check`), then as (a) | `missing_row`, `firstBrokenSeq: 31`                                        |

    Parts (a) to (d): exactly 1 line `audit_chain_broken`, with `reason` `anchor_mismatch`.

  - `it.each` `'TC-R1-41-28 (%s) a problem of the trigger check or of the chain walk comes first'`:
    (a) as admin with the guard off, change `new_row` of `seq` 20 of `CHANGE` and do not write the
    hashes: `hash_mismatch`, `firstBrokenSeq: 20`. (b) `recalculateFrom(..., 12)` and, as
    `prb_migrator` with `set role prb_owner`, `alter table application disable trigger audit_row`
    in `drive_a`: `trigger_missing`, `triggerTable: 'application'`.
  - `it.each` `'TC-R1-41-29 (%s) the problem with the lowest seq of the copies and the anchors is the result'`:
    a new bucket; state `A` and empty audit tables; each table `seq` 1 to 5 with `linked_at`
    `2026-12-06T09:00:00+05:30`; `CHANGE` `seq` 1 to 20 with `linked_at`
    `2026-12-06T09:00:00+05:30` plus `seq` minutes; `runAnchor` at `2026-12-06T10:05:00+05:30`;
    `runAuditDailyCopy` at `2026-12-07T01:00:00+05:30`; `seq` 21 to 30 with `linked_at`
    `2026-12-07T09:00:00+05:30` plus `seq` minutes; `runAnchor` at `T10`. (a) recalculate from 5,
    `runCheck` at `2026-12-07T10:30:00+05:30`: `copy_mismatch`, `firstBrokenSeq: 5`.
    (b) recalculate from 25: `anchor_mismatch`, `firstBrokenSeq: 30`.
  - `it('TC-R1-41-30 a new version, a delete marker or a new anchor does not hide an old anchor')`:
    `fresh()`, `recalculateFrom(..., 12)`. With the worker client: (1) for each key of `R10` and
    `R11`, `PutObjectCommand` at the same key with an object whose anchors are true for the
    changed chain (`objectWith` after the change); `runCheck` at `T1230`. (2)
    `DeleteObjectCommand` without `VersionId` on each of the 2 keys; `runCheck`. (3)
    `PutObjectCommand` at `KEY12` with true anchors of the changed chain; `runCheck`. After each
    step: the entry of `CHANGE` is `broken`, `anchor_mismatch`, `firstBrokenSeq: 20`.
  - `it.each` `'TC-R1-41-31 (%s) an anchor that cannot be read is anchor_mismatch'`. Reset for
    each. No row changes. `putLocked` puts 1 more object at `KEY12` (except (n)). `runCheck` at
    `T1230` does not throw. `h40` is the true hash of `seq` 40.

    | Part | Object                                                                                                   | `firstBrokenSeq` of `CHANGE` | The other 5 entries               |
    | ---- | -------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------- |
    | (a)  | the bytes `{`                                                                                            | null                         | `broken`, `anchor_mismatch`, null |
    | (b)  | the bytes `0xff 0xfe`                                                                                    | null                         | `broken`, `anchor_mismatch`, null |
    | (c)  | `[]`                                                                                                     | null                         | `broken`, `anchor_mismatch`, null |
    | (d)  | `seq` `"40"` (a string), `hash` `h40`                                                                    | null                         | `ok`                              |
    | (e)  | `seq` `40.0`                                                                                             | null                         | `ok`                              |
    | (f)  | `seq` `0`                                                                                                | null                         | `ok`                              |
    | (g)  | `seq` `-1`                                                                                               | null                         | `ok`                              |
    | (h)  | `seq` `9223372036854775808`                                                                              | null                         | `ok`                              |
    | (i)  | `seq` `40`, `hash` = the first 63 characters of `h40`                                                    | 40                           | `ok`                              |
    | (j)  | `seq` `40`, `hash` = `h40` in uppercase                                                                  | 40                           | `ok`                              |
    | (k)  | `seq` `40`, `hash` `h40`, and `"note":"x"` in the anchor                                                 | 40                           | `ok`                              |
    | (l)  | `seq` `40` and no field `hash`                                                                           | 40                           | `ok`                              |
    | (m)  | `seq` null, `hash` = 64 times `0`                                                                        | null                         | `ok`                              |
    | (n)  | a true object at each of the 3 bad keys of "Changes to the test-case file" (3 runs, a reset before each) | null                         | `broken`, `anchor_mismatch`, null |
    | (o)  | 2 anchors of `CHANGE`, both `seq` `40` with `h40`                                                        | 40                           | `ok`                              |
    | (p)  | `seq` `41`, `hash` = 64 times `a`                                                                        | 41                           | `ok`                              |
    | (q)  | 0 bytes                                                                                                  | null                         | `broken`, `anchor_mismatch`, null |

    Each part: the entry of `CHANGE` has `status: 'broken'` and `reason: 'anchor_mismatch'`.

  - `it('TC-R1-41-32 an object of exactly MAX_ANCHOR_BYTES is read, and 1 byte more is not')`:
    `fresh()`; `putLocked` at `KEY12` the true object, padded with spaces after the JSON to
    exactly 1 048 576 bytes: `runCheck` at `T1230`: all entries `ok`. Reset; the same with
    1 048 577 bytes: each of the 6 entries is `broken`, `anchor_mismatch`, `firstBrokenSeq: null`.
  - `it('TC-R1-41-33 an hour without an anchor and a drive without an anchor are not reported (default until the owner answers Q-a)')`:
    `fresh()` plus `seq` 41 to 60 in `CHANGE` with `linked_at` from 12:00 to 15:00 IST (no anchor
    run for the hours 12 to 15), then `runAnchor` at `2026-12-07T16:05:00+05:30` (anchor `seq`
    60). Then `createDriveDatabase({ code: 'drive_n' }, { url: world.migratorUrl })` of `@prb/db`
    and `seq` 1 to 3 in both audit tables of `prb_drive_drive_n` with `linked_at`
    `2026-12-07T16:10:00+05:30`: the drive is `ready` and has no anchor. `runCheck` at
    `2026-12-07T16:30:00+05:30`: all 8 entries `ok`. Reset; the same state, then
    `recalculateFrom(DRIVE_A, 'audit_change', 45)`: `anchor_mismatch`, `firstBrokenSeq: 60`.
  - `it('TC-R1-41-34 an anchor run during the check gives no false anchor_mismatch')`:
    `world.stateA()`, `CHANGE` with 20 000 linked rows, `n` = `max(seq)`. `runAnchor` at `T10`.
    Start `runCheck` at `T1230` and, at the same time, 5 `prb_app` sessions with 200 audited
    inserts in total, 2 `runAuditLink` calls, and `runAnchor` at `T11` and at
    `2026-12-07T12:05:00+05:30`. Then `world.link()` and `runCheck` again. Both checks: all
    entries `ok`. The second check has `lastSeq: n + 200` for `CHANGE`. Timeout 300 s.
  - `it('TC-R1-41-35 (list) a storage error of the listing of the anchors fails the run, and the next run is ok')`:
    `fresh()`. A store `{ ...real, listOldest }` whose first `listOldest` with the prefix
    `audit-anchor/` rejects with `Object.assign(new Error('reset'), { code: 'ECONNRESET' })`.
    Record the rows of `audit_chain_check`. `runCheck` at `T1130` throws that error (no entry
    becomes `unavailable` or `failed`). The table has no new row. The second `runCheck`: the
    result of TC-R1-41-24.
  - `it('TC-R1-41-35 (read) a storage error of the read of an anchor fails the run, and the next run is ok')`:
    the same with the first `getVersion` of a key that starts with `audit-anchor/`.
  - `it('TC-R1-41-37 the daily copy and the anchors do not read the objects of each other')`: a
    new bucket; `drive_a` with rows on 2026-12-06 and on 2026-12-07 as `TC-R1-03-67`;
    `runAuditDailyCopy` at `2026-12-07T01:00:00+05:30`; `runAnchor` at
    `2026-12-06T10:05:00+05:30`, `T10` and `2026-12-07T23:05:00+05:30`. Then `runAuditDailyCopy`
    at `2026-12-08T01:00:00+05:30`: for each table, `already_copied` for 2026-12-06 and `copied`
    for 2026-12-07. `runCheck` at `2026-12-08T02:00:00+05:30`: no entry is `broken`. Each key of
    the bucket starts with `audit/` or with `audit-anchor/`; there are 3 keys under
    `audit-anchor/`, and each passes `isAnchorKey`; no key under `audit/` passes it.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor-check.test.ts`
  Expected: FAIL. TC-R1-41-25, 26 (b), 27 (a) to (d), 29 (b), 30, 31, 32 (second part) and 33
  (second part) get `status: 'ok'`, not `broken`. TC-R1-41-35 does not throw. TC-R1-41-24, 26 (a),
  27 (e), 28, 29 (a), 34 and 37 can pass now: they are the guard against a false report and
  against a change of the R1-03 results.

- [ ] **Step 3: Commit the red tests**

  ```bash
  git add packages/audit/test/anchor-check.test.ts
  git commit -m "test(red): TC-R1-41-24 to TC-R1-41-35, TC-R1-41-37"
  ```

- [ ] **Step 4: Write `readAnchors`**

  In `anchors.ts`:

  1. `const keys = await storage(() => store.listOldest(ANCHOR_PREFIX));`
  2. For each `{ key, oldest }`: when `!isAnchorKey(key)`, `oldest === undefined` (only delete
     markers) or `oldest.size > MAX_ANCHOR_BYTES`, count 1 object that cannot be read. Such an
     object is not read.
  3. Read the other objects, 8 at a time:
     `await Promise.all(page.map(({ key, oldest }) => storage(() => store.getVersion(key, oldest.versionId))))`.
     `readAnchorObject(bytes) === null`: count 1 object that cannot be read. Else, for each
     `ReadAnchor`, with the map key `database + '/' + table` (a database name has no `/`):
     - `point`: add `hash` to the set of `seq.toString()` in `points` of the table;
     - `bad`: add `seq` to `badSeqs` of the table;
     - `empty`: nothing.
  4. `forTable(database, table)` returns the `points` and the `badSeqs` of the table (both empty
     when the table has no anchor). When 1 or more objects cannot be read, `badSeqs` of each table
     also has 1 `null`.

  A delete marker does not hide a key, and a newer version does not replace the oldest version:
  `listOldest` gives this (as for the manifests).

- [ ] **Step 5: Change the chain check**

  In `chain-check.ts`:

  1. `ChainReason` gets `| 'anchor_mismatch'`. `ChainCheckOptions` gets `anchors?: AnchorSet`.
  2. The header comment gets the anchor steps: the anchors are read before step 2; they are
     compared after step 2; a problem of step 1 or 2 is the result; on the same seq, the anchor
     problem comes after the problems of step 3 and of the copies.
  3. In `runSteps`, after `readManifests` and before `walkChain`:
     ```ts
     const anchorSet =
       options.anchors ?? (store === undefined ? undefined : await readAnchors(store));
     const anchors = anchorSet?.forTable(database, table);
     ```
  4. After the coverage rule and before `lowest(problems)`:
     ```ts
     if (anchors !== undefined) problems.push(...(await compareAnchors(db, table, anchors)));
     ```
  5. New function:
     ```ts
     // Compares the linked rows with the anchors of the table. Each anchor that cannot be read is a
     // problem at its seq (null: not known). Then the anchored seqs in seq order, 1 query for each
     // page: a seq with no row, with another hash than the row, or with 2 anchored hashes is a
     // problem. The seqs are in order, so the first problem is the lowest: the compare stops there.
     async function compareAnchors(
       db: Kysely<unknown>,
       table: AuditTable,
       anchors: TableAnchors,
     ): Promise<Problem[]> {
       const problems: Problem[] = anchors.badSeqs.map((seq) => ({
         reason: 'anchor_mismatch',
         seq,
       }));
       const seqs = [...anchors.points.keys()]
         .map((seq) => BigInt(seq))
         .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
         .map((seq) => seq.toString());
       for (let start = 0; start < seqs.length; start += PAGE_ROWS) {
         const page = seqs.slice(start, start + PAGE_ROWS);
         const hashes = await rowHashes(db, table, page);
         for (const seq of page) {
           const hash = hashes.get(seq);
           const anchored = anchors.points.get(seq);
           if (hash === undefined || anchored?.size !== 1 || !anchored.has(hash)) {
             problems.push({ reason: 'anchor_mismatch', seq: BigInt(seq) });
             return problems;
           }
         }
       }
       return problems;
     }
     ```
     The expected last seq of step 3 does not change (D6).

  In `jobs/chain-check.ts`:

  1. `checkAll` reads the anchors 1 time, before the loop over the databases (before each chain
     walk of the run, D8):
     `const anchors = deps.store === undefined ? undefined : await readAnchors(deps.store);`
  2. `checkDatabase` gets the `anchors` and gives them to `checkAuditChain`
     (`...(anchors === undefined ? {} : { anchors })`).
  3. The header comment tells that the run reads the anchors 1 time. `logBroken` and
     `writeResults` do not change: the line `audit_chain_broken` has `seq` and `reason` only.

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter @prb/audit exec vitest run test/anchor-check.test.ts test/anchor-job.test.ts`
  Expected: PASS (the check parts of TC-R1-41-03, 07, 14, 16, 21, 22 and 23 run with the compare
  now).

  Run: `pnpm --filter @prb/audit test`
  Expected: PASS: each R1-03 test of the chain check and of the copies, also the tests of Review
  Focus line 3. Line coverage 80 % or more.

- [ ] **Step 7: Commit**

  ```bash
  git add packages/audit/src
  git commit -m "feat(audit): the chain check compares each chain with its anchors (R1-41)"
  ```

---

## Task 5: The queue `audit-anchor` of the worker

**Files:**

- Modify: `apps/worker/src/worker.ts`
- Modify: `apps/worker/src/processors/audit.processor.ts`
- Test: `apps/worker/test/audit-anchor.test.ts` (new)

**Interfaces:**

- Uses: `runAuditAnchor`, `AUDIT_ANCHOR_JOB`, `AUDIT_ANCHOR_QUEUE` of `@prb/audit` (Task 3);
  `createAuditProcessor(deps: AuditProcessorDeps, jobs: readonly string[]): (job: Job) => Promise<unknown>`;
  `TEMPLATE_OPTIONS` and `logFailures(worker: Worker, logger: Logger, kind: 'audit' | 'summary'): void`
  of `worker.ts`; `cleanError(error: unknown): Error`;
  `startWorker(config: WorkerConfig, options?: WorkerOptions): Promise<RunningWorker>` with the
  options `prefix`, `schedule`, `logStream`, `now`, `store`.
- Produces: no new export. `QUEUES` and `AUDIT_JOBS` of `queues.ts` do not change.

- [ ] **Step 1: Write the failing tests**

  File `apps/worker/test/audit-anchor.test.ts`. It has its own `setup()` (copy the helpers
  `newBucket`, `workerEnv`, `setup`, `waitFor`, `failedLines`, `linesAt`, `expectNoSecret` of
  `audit-jobs.test.ts`; that file cannot change). `setup()` also makes
  `anchorQueue = new Queue(AUDIT_ANCHOR_QUEUE, { connection, prefix })` and its `QueueEvents`. The
  2 names come from `@prb/audit`. Each test has a new BullMQ prefix and a new bucket.
  `RETRY = { attempts: 5, backoff: { type: 'exponential', delay: 60_000 } }`.

  - `it('TC-R1-41-38 two workers register the scheduler audit-anchor 1 time')`:
    `setup({ workers: 2, schedule: 'default' })`.
    `const schedulers = await anchorQueue.getJobSchedulers()`: length 1;
    `toMatchObject({ key: 'audit-anchor', name: 'audit-anchor', pattern: '5 * * * *', tz: 'Asia/Kolkata' })`;
    `schedulers[0].template?.opts` is equal to
    `{ attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: { count: 1000 }, removeOnFail: { count: 5000 } }`.
    `const next = schedulers[0].next`: `next - Date.now()` is more than 0 and at most 3 600 000;
    `new Date(next).getUTCMinutes()` is `35`, `getUTCSeconds()` is `0`, `getUTCMilliseconds()` is
    `0`. The schedulers of the queue `audit` are `['audit-chain-check', 'audit-daily-copy']` and of
    the queue `audit-link` `['audit-link']` (as TC-R1-03-66).
  - `it('TC-R1-41-38 (no schedule) schedule: false registers no scheduler audit-anchor')`:
    `expect(await anchorQueue.getJobSchedulers()).toEqual([])`.
  - `it('TC-R1-41-39 an audit-anchor job completes while a long job of the queue audit runs, and the worker runs 1 anchor job at a time')`:
    `world.stateA()`. A store `{ ...real, listOldest }`: a call with a prefix that starts with
    `audit/` sets `waiting = true` and waits for a gate. Add 1 `audit-chain-check` job to the
    queue `audit`. Wait for `waiting`. Add 1 `audit-anchor` job and wait for its result: 6 entries
    in the order of TC-R1-41-01, each `status: 'anchored'`; the state of the check job is still
    `active`. Release the gate in `finally`; the check job completes. Then add 2 `audit-anchor`
    jobs at the same time: the second `processedOn` is at or after the first `finishedOn`.
  - `it('TC-R1-41-40 a job with an unknown name or on the wrong queue fails with unknown_job')`:
    the jobs `audit-anchors` and `audit-link` on the queue `audit-anchor`, `audit-anchor` on the
    queue `audit`, and `audit-anchor` on the queue `audit-link`. Each `waitUntilFinished` rejects
    with `unknown_job`, and `failedReason` is `unknown_job`. The bucket has no key under
    `audit-anchor/`.
  - `it('TC-R1-41-41 the error of a failed anchor job is clean')`: a store `{ ...real, put }`
    whose `put` rejects with an `Error` that has `code: 'XAmzContentSHA256Mismatch'` and a message
    made at run time from `'put failed postgres://prb_app:'`, `APP_PASSWORD`,
    `'@db:5432/prb_central key '` and `s3.workerKeys.secretAccessKey`. Add 1 `audit-anchor` job
    with `RETRY`. Wait for 1 line `audit_job_failed`. The job: `failedReason` is
    `XAmzContentSHA256Mismatch`; `attemptsMade` is `1`; `getState()` is `delayed`; `job.delay` is
    `60000` (if BullMQ 6.7.10 does not keep the backoff in `delay`, assert the score of the job in
    the delayed set: 60 000 ms after its `processedOn`, or later). `failedReason`, each
    `stacktrace` item and the log text hold no `postgres://`, no `APP_PASSWORD` and no secret key.
    The line, without `time`, is equal to
    `{ level: 50, service: 'worker', event: 'audit_job_failed', job: 'audit-anchor', attempt: 1, errorName: 'Error', errorCode: 'XAmzContentSHA256Mismatch', msg: 'audit job failed' }`.
  - `it('TC-R1-41-42 the pattern 5 * * * * in Asia/Kolkata gives minute 5 of each IST hour')`:
    `import { getNextMillis } from 'bullmq'`. With
    `next = (at: string) => new Date(getNextMillis(Date.parse(at), { pattern: '5 * * * *', tz: 'Asia/Kolkata' }) ?? Number.NaN).toISOString()`:

    | After                           | `next`                     |
    | ------------------------------- | -------------------------- |
    | `2026-12-07T10:04:59.999+05:30` | `2026-12-07T04:35:00.000Z` |
    | `2026-12-07T10:05:00.000+05:30` | `2026-12-07T05:35:00.000Z` |
    | `2026-12-07T23:05:00.001+05:30` | `2026-12-07T18:35:00.000Z` |
    | `2026-12-31T23:59:59.999+05:30` | `2026-12-31T18:35:00.000Z` |

    `getNextMillis` is declared in `dist/esm/classes/job-scheduler.d.ts` of BullMQ 6.7.10. If the
    package root does not export it, use `vi.useFakeTimers({ toFake: ['Date'] })` with
    `vi.setSystemTime`, `upsertJobScheduler` on a test queue, and read `next` of the scheduler.

  - `it('TC-R1-41-08 (worker) a bucket without Object Lock fails the job, and BullMQ keeps it for a retry')`:
    a bucket without Object Lock. 1 `audit-anchor` job with `RETRY`: `failedReason`
    `bucket_not_write_once`, `attemptsMade` `1`, state `delayed`. The bucket has no version.
  - `it('TC-R1-41-09 (worker) BullMQ tries the anchor job again when the store does not answer')`:
    `world.stateA()`. `s3.stopServer()`. Add 1 `audit-anchor` job with `RETRY`. Wait for the first
    line `audit_job_failed`:
    `toMatchObject({ event: 'audit_job_failed', job: 'audit-anchor', attempt: 1 })`, with only the
    fields `level`, `time`, `service`, `msg`, `event`, `job`, `attempt`, `errorName`, `errorCode`.
    `s3.startServer()` (in `finally`). `await (await anchorQueue.getJob(id))?.promote()`. The job
    completes within 90 s with 6 `anchored` entries; the bucket has 1 anchor object. Timeout 120 s.
  - `it('TC-R1-41-22 (worker) 2 workers run 2 anchor jobs at the same time')`:
    `setup({ workers: 2 })`. Add 2 `audit-anchor` jobs with `Promise.all`. Both complete. The
    bucket has 2 keys under `audit-anchor/`, each with 1 version. No line `audit_job_failed`. The
    log text does not contain `40P01` or `40001`. Then 1 `audit-chain-check` job gives 6 `ok`
    entries.
  - `it('TC-R1-41-18 the anchor job uses only the login prb_app and needs no new setting')`:
    `world.stateA()`. A sampler reads `pg_stat_activity` each 50 ms (copy TC-R1-03-113). Run 1
    `audit-anchor` job. Each sampled session has `usename` `prb_app`, and there is 1 or more. The
    settings: only `centralDatabaseUrl` holds `APP_PASSWORD`; `JSON.stringify(config)` holds no
    `prb_migrator`, `prb_owner` or `prb_read`. `Object.keys(config.audit).sort()` is equal to
    `['linkIntervalSeconds', 'retentionDays', 's3', 'unlinkedMaxAgeMinutes']` (no new setting).
    As admin: `has_table_privilege('prb_app', t, p)` for `audit_event` and `audit_change` of each
    of the 3 databases and for `audit_chain_check` of `prb_central` is `true` for `SELECT` and
    `INSERT`, and `false` for `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`;
    `has_table_privilege('prb_read', t, p)` is `false` for each of the 7 privileges.
  - `it('TC-R1-41-15 (worker) no log line, job result or failedReason of the anchor jobs has a secret')`
    (the last test): the file keeps the log text, each job result and each `failedReason` of the
    tests above in a list. `expectNoSecret(list)`. No log line holds `audit-anchor/` or a match of
    `/[0-9a-f]{64}/`. No file under `apps/worker/src` matches the pattern of TC-R1-03-79 (a URL
    with a user and a password) or holds the worker secret key.

- [ ] **Step 2: Run the tests and see them fail**

  Run: `pnpm --filter @prb/audit build && pnpm --filter worker exec vitest run test/audit-anchor.test.ts`
  Expected: FAIL. No worker reads the queue `audit-anchor`: the jobs stay in `waiting` and the
  tests end with a timeout; TC-R1-41-38 gets 0 schedulers. TC-R1-41-42 can pass now (it tests the
  library).

- [ ] **Step 3: Commit the red tests**

  ```bash
  git add apps/worker/test/audit-anchor.test.ts
  git commit -m "test(red): TC-R1-41-18, TC-R1-41-38 to TC-R1-41-42, worker parts of TC-R1-41-08, -09, -15, -22"
  ```

- [ ] **Step 4: Change the processor**

  `apps/worker/src/processors/audit.processor.ts`: import `AUDIT_ANCHOR_JOB` and `runAuditAnchor`
  from `@prb/audit`. Add to the `switch`:

  ```ts
  case AUDIT_ANCHOR_JOB:
    return runAuditAnchor({ ...base, store, retentionDays: config.audit.retentionDays });
  ```

  The check `jobs.includes(job.name)` and `cleanError` do not change.

- [ ] **Step 5: Change the worker**

  `apps/worker/src/worker.ts`:

  1. Import `AUDIT_ANCHOR_JOB` and `AUDIT_ANCHOR_QUEUE` from `@prb/audit`.
  2. `schedule(queue, linkQueue, anchorQueue, config)` also does:
     ```ts
     await anchorQueue.upsertJobScheduler(
       AUDIT_ANCHOR_JOB,
       { pattern: '5 * * * *', tz: 'Asia/Kolkata' },
       template(AUDIT_ANCHOR_JOB),
     );
     ```
  3. In `startWorker`, after the `link` worker:
     ```ts
     // The hourly anchor has its own queue too: a long chain check or daily copy must not stop the
     // anchor of an hour. The names are in @prb/audit until queues.ts can change (R1-41, D10).
     const anchor = new Worker(AUDIT_ANCHOR_QUEUE, createAuditProcessor(deps, [AUDIT_ANCHOR_JOB]), {
       connection,
       concurrency: 1,
       ...prefix,
     });
     logFailures(anchor, logger, 'audit');
     ```
  4. `const workers = [system, audit, link, anchor, ...summary];`
  5. `const anchorQueue = new Queue(AUDIT_ANCHOR_QUEUE, { connection, ...prefix });` and
     `const queues = [queue, linkQueue, anchorQueue, copyQueue, statisticsQueue];`
  6. `await schedule(queue, linkQueue, anchorQueue, config);`
  7. Update the comments of `WorkerOptions.schedule` ("the 4 audit job schedulers") and of
     `schedule` ("the same 4 schedulers").

- [ ] **Step 6: Run the tests and see them pass**

  Run: `pnpm --filter worker exec vitest run test/audit-anchor.test.ts`
  Expected: PASS.

  Run: `pnpm --filter worker test`
  Expected: PASS: `audit-jobs.test.ts`, `summary-jobs.test.ts`, `system.test.ts`, the notification
  tests, `config.test.ts` and the timing run, with no change to these files. Check these points:
  - the queue `audit` still has exactly the schedulers `['audit-chain-check', 'audit-daily-copy']`,
    and the queue `audit-link` only `['audit-link']`;
  - `QUEUES` is still equal to the object of TC-R1-03-107;
  - a cron scheduler does not run a job at the start of the worker, so the tests with the default
    schedule get no line `audit_anchor_run` (see Risk 1).

- [ ] **Step 7: Commit**

  ```bash
  git add apps/worker/src/worker.ts apps/worker/src/processors/audit.processor.ts
  git commit -m "feat(worker): queue and hourly scheduler audit-anchor (R1-41)"
  ```

---

## Task 6: Documents and the gates

**Files:**

- Modify: `README.md` (section "Audit log": "The jobs", "Log events", the reasons, "Errors")

No runbook file for the audit jobs exists in `docs/`: the README section "Audit log" is the
runbook. `.env.example` does not change (no new setting).

- [ ] **Step 1: Update the README**

  1. "The jobs", first paragraph: the worker runs 3 audit queues, each 1 job at a time:
     `audit-link`, `audit` and `audit-anchor` (only the job `audit-anchor`). The anchor has its own
     queue because a long chain check or daily copy must not stop the anchor of an hour.
  2. The table of the jobs gets the row:
     `audit-anchor` | Every hour at minute 5 (`5 * * * *`, Asia/Kolkata) | Writes the last linked
     `seq` and its `hash` of each audit table to the write-once bucket: 1 object for each run. It
     writes no database row.
  3. The row of `audit-chain-check`: "Checks the chain, the copies and the anchors."
  4. The paragraph "At the end of the run": `audit-anchor` also fails with `tables_failed` when an
     entry is `failed`, after it put the anchors of the other tables.
  5. A new paragraph "The anchors":
     - the key `audit-anchor/YYYY/MM/DD/HH/mmssSSS-<32 hexadecimal characters>.json` (IST clock of
       the job; the last part is random, so no person can put an object at the key of a future
       run);
     - the body: `anchoredAt` and the list `anchors`, each `{ database, table, seq, hash }`; `seq`
       and `hash` are null for a table with no linked row; a drive that did not answer and a drive
       that was not `ready` at the start of the run have no anchor in the object;
     - mode `COMPLIANCE`, SSE-S3, kept `AUDIT_RETENTION_DAYS` days from the end of the IST day of
       the run; an object is 1 048 576 bytes or less (`MAX_ANCHOR_BYTES`);
     - a retry and 2 workers put 2 objects: this is correct;
     - the check reads the oldest version of each object under `audit-anchor/` on each run and
       compares each anchor; an hour with no anchor is not reported (default; open question Q-a);
     - the limit: a change after the last anchor, with the chain calculated again before the next
       anchor run, is not found by the anchors (at most 1 hour plus the retries of a run);
       `pgaudit` (R1-33) is the guard for this window.
  6. "Log events": the row `audit_anchor_run` | info | `anchored`, `skipped`, `unavailable`,
     `failed` | The anchor job ended. When `failed` is more than 0, look for `audit_table_failed`.
     When the event is missing for an hour, look for `audit_job_failed` with `job` `audit-anchor`.
     The row of `audit_store_check_failed`: "the copy job or the anchor job stopped".
  7. The reasons of `audit_chain_broken` get:
     `anchor_mismatch`: the row at an anchored `seq` is missing or has another hash than the
     anchor, or an object under `audit-anchor/` cannot be read (`seq` is null: a bad key, bad
     JSON, a bad field, or more than 1 048 576 bytes). A person changed rows and calculated the
     chain again, rows were removed, a database was restored to a time before the anchor, or a
     person with the store keys put an object. Stop all changes to the records of that table. Tell
     the project owner. Do not delete an object.
     Note: after a point-in-time restore of a database, each later check reports `anchor_mismatch`
     for it. The restore runbook (R1-32, R1-33) must tell how the team records this.
  8. "Errors": `bucket_not_write_once` and `tables_failed` are also thrown by `audit-anchor`. New:
     `anchor_too_large`: the anchor object of a run would be over 1 048 576 bytes (about 3 400
     drives). The run puts nothing. Tell the project owner: the layout of the anchors must change.
  9. A note on the order of a release: run the migration (`0006_audit_anchor`) before the new
     worker starts. Without it, the chain check run fails when it writes a row with the reason
     `anchor_mismatch` (SQLSTATE `23514`).

- [ ] **Step 2: Run the gates of `docs/process/delivery.md` §3**

  Run: `pnpm lint && pnpm typecheck && pnpm format:check`
  Expected: PASS. If `format:check` fails on a file of the item, run `pnpm exec prettier --write`
  on that file.

  Run: `pnpm test`
  Expected: PASS. No test is skipped. Line coverage of `@prb/audit`, `@prb/db` and `worker` is
  80 % or more.

  Run: `grep -rhoE "TC-R1-41-[0-9]+" packages apps --include=*.test.ts | sort -u | wc -l`
  Expected: `42`.

- [ ] **Step 3: Commit**

  ```bash
  git add README.md
  git commit -m "docs: the hourly audit anchor and the reason anchor_mismatch (R1-41)"
  ```

---

## Risks and notes for the lead agent

1. **A rare failure of tests that exist.** `apps/worker/test/audit-jobs.test.ts` (TC-R1-03-107)
   starts the worker with the default schedule and the real clock, and expects exactly 1 `info`
   line whose event starts with `audit_`. If that test runs across minute 35 of a UTC hour (minute
   5 of an IST hour), the anchor job runs and adds the line `audit_anchor_run`. The tests of
   `summary-jobs.test.ts` with the default schedule use a store that does not answer: there the
   anchor job would add lines `audit_job_failed`. The window is some seconds in each hour. The same
   risk exists on `main` for 19:30 and 20:30 UTC (the daily copy and the chain check). The files
   cannot change now. Proposal: after PR #30 is merged, a follow-up makes these tests ignore the
   lines of the cron jobs.
2. **1 object that cannot be read makes each table `broken`** until its retain-until time (D1). A
   person with the worker store keys can put such an object. This is the same rule as for a bad
   manifest of R1-03, but for all tables. With 1 object for each table, the report would be for 1
   table only. This is a part of open question Q-b.
3. **The number of objects grows by 24 for each day.** The check lists and reads all of them on
   each run (8 at a time). After 1 year: 8 760 reads. After 10 years: 87 600 reads and 88 pages of
   the listing. R1-35 must measure the time of the check with 1 year of anchors. A later item can
   add a roll-up object in the write-once store. A mark in a database table is not safe (a
   superuser can change it).
4. **The limit of the design.** A change after the last anchor, with the chain calculated again
   before the next anchor run, is not found (TC-R1-41-26 (a)). The window is at most 1 hour plus
   the retries of a run (1 + 2 + 4 + 8 minutes). The lead agent can tell the owner.
5. **Interpretation of "the anchored seq also counts as an expected last seq".** The plan follows
   the test cases: a chain truncated below an anchor is found as `anchor_mismatch` at the anchored
   seq (D6), not as `missing_row` at the first missing seq. If the owner wants `missing_row`,
   TC-R1-41-27 (a) to (d) and `runSteps` change.
6. **Release order.** The migration `0006_audit_anchor` must run before the new worker (Task 6,
   Step 1, point 9).
7. **The format of this plan.** The tables of this file are not aligned by Prettier. Run
   `pnpm exec prettier --write docs/superpowers/plans/items/R1-41-audit-anchor.md` before the
   commit of the plan.
8. **Follow-up after PR #30.** Move `AUDIT_ANCHOR_JOB` and `AUDIT_ANCHOR_QUEUE` into `QUEUES` and
   `AUDIT_JOBS` of `apps/worker/src/queues.ts` (D10).
9. **Not checked by the planner (no run of code).** The export of `getNextMillis` from the root of
   `bullmq`, the field `job.delay` after a failed attempt, and the exact error name of a refused
   Object Lock call on SeaweedFS. Each test step names the fallback or the R1-03 test to copy.

## Design conflicts

None. The plan changes no decision of the design. The 3 open questions (Q-a, Q-b, Q-c) are open
questions for the owner, not conflicts: the build uses the defaults of the table "Open questions
for the owner".

---

## Owner review of PR #35 (2026-12-08): changes

The owner answered the open questions and asked for 2 repairs. This section changes the decisions
above where it says so. Each change is built with TDD: the `test(red)` commit comes first.

### Owner answers

| Question | Answer                                                                                                                                           | Change                                       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Q-a      | Report a gap: new reason `anchor_missing`.                                                                                                       | Task 7. Replaces the default of TC-R1-41-33. |
| Q-b      | 1 object for each run. Keep it.                                                                                                                  | None (D1 stays).                             |
| Q-c      | A drive that becomes ready later gets its first anchor in the next run. Keep it. The 2-hour rule starts at its first anchor or first linked row. | Task 7 (the start time of the rule).         |
| Q4       | Report the anchors of a database that is not ready or not in the drive list: new reason `anchor_orphan`, 1 finding for each such database.       | Task 8.                                      |
| F1       | `runAuditAnchor` does not throw after a successful put. It throws only when no anchor object was written.                                        | Task 9. Replaces the last rule of the job.   |
| F2       | An error of `databases.close()` does not stop the put. The job logs it and goes on, as the chain check does.                                     | Task 9.                                      |
| Cost     | The cost of reading all anchors in the daily check is not in this PR.                                                                            | New ROADMAP row R1-43 (follow-up of R1-41).  |

Migration order: PR #30 is not on `main` (checked 2026-12-08), so the file stays
`central/0006_audit_anchor.sql`. It is not on `main` and not applied anywhere, so the build edits it:
the reason list also gets `anchor_missing` and `anchor_orphan`.

### Task 7: the reason `anchor_missing` (TC-R1-41-43 to TC-R1-41-47, TC-R1-41-33 changed)

The rule, for each checked chain table (a ready database, with a store):

- `limit` = 2 hours (`ANCHOR_MAX_AGE_MS = 2 * 60 * 60 * 1000`, a constant of `chain-check.ts`).
- The table has no linked row: no `anchor_missing`.
- `firstLinkedAt` = the `linked_at` of the linked row with the lowest `seq` (1 fixed statement for
  each table, on the index of `seq`).
- `newestAnchorAt` = the newest time of an anchor of the table, of any kind (a point, an empty
  anchor or a bad anchor with its names), or none. The time of an anchor is the lower of
  `anchoredAt` of its object and the `LastModified` of the oldest version of the object (the store
  sets `LastModified`; a person with the store keys can write any `anchoredAt`). Without a
  `LastModified`, `anchoredAt` only.
- `start` = the later of `newestAnchorAt` and `firstLinkedAt` (`firstLinkedAt` when no anchor).
- `now` = the `now` option of the check, else the database time (as the coverage rule).
- `now - start > limit` gives the problem `anchor_missing` with seq null. A problem with a seq comes
  first (rule `lowest`); `anchor_missing` comes before step 4 (`unlinked_row_too_old`).

`AuditStoredVersion` gets `lastModified: Date | undefined` (from `ListObjectVersions`).
`TableAnchors` gets `newestAt: Date | null`.

Test cases (all integration, `packages/audit/test/anchor-check.test.ts`):

- TC-R1-41-43: a table with linked rows whose newest anchor is 2 h 1 min older than `now` gives
  `broken`, `anchor_missing`, `firstBrokenSeq` null. The same with 1 h 59 min gives `ok`.
- TC-R1-41-44: a table with linked rows and no anchor at all: `anchor_missing` when its first
  linked row is more than 2 h older than `now`; `ok` when it is less than 2 h older. A table with no
  linked row and no anchor gives `ok`.
- TC-R1-41-45 (Q-c): a drive that becomes ready after the last anchor run. Its first linked row is
  1 h old, and the newest anchor of the other databases is 3 h old: `ok`. After 2 h 1 min without an
  anchor of the drive: `anchor_missing`. When its first anchor is 1 h old: `ok`.
- TC-R1-41-46: a forged anchor object with an `anchoredAt` 1 day in the future, put with the worker
  keys 3 h before `now` (by `LastModified`), does not hide the gap: `anchor_missing`.
- TC-R1-41-47: order of the reasons. A table with a hash mismatch at an anchored seq and an old
  newest anchor gives `anchor_mismatch` (the problem with a seq). A table with an old newest anchor
  and an unlinked row that is too old gives `anchor_missing`.
- TC-R1-41-33 (changed, owner answer Q-a): one hour without an anchor (10:05 missing, 09:05 and
  11:05 there, `now` 11:30) gives `ok`: the newest anchor is not older than 2 h.
- TC-R1-41-36 (changed): the constraint accepts `anchor_missing` and `anchor_orphan`.

### Task 8: the reason `anchor_orphan` (TC-R1-41-48 to TC-R1-41-50)

- `AnchorSet` gets `databases(): string[]`: each database name of a readable anchor (any kind),
  in byte order.
- `runAuditChainCheck`, with a store: after the checks of the ready databases, each database of
  `anchors.databases()` that is not in the list of `databases.list()` with state `ready` gives 1
  entry: `status` `broken`, `reason` `anchor_orphan`, `table` the first table of `TABLES` that has an
  anchor of that database, `checkedRows` 0, `lastSeq` null, `firstBrokenSeq` null. It gets 1
  `audit_chain_broken` line (database, table, seq null, reason) and 1 `audit_chain_check` row, as
  each other entry. A database that is ready but does not answer is not an orphan.

Test cases (integration):

- TC-R1-41-48: a drive with anchors whose state is set to `failed` by an admin with the audit
  context: 1 `anchor_orphan` entry for it, no other entry for it, its row in `audit_chain_check`,
  and 1 error line without a URL. The other entries are `ok`.
- TC-R1-41-49: anchors of a database name that is not in `drive_database` (an object put with the
  worker keys): 1 `anchor_orphan` entry.
- TC-R1-41-50: a ready drive that does not answer, with anchors: `unavailable` entries, no
  `anchor_orphan`.

### Task 9: the repairs F1 and F2 of the job (TC-R1-41-51, TC-R1-41-52, TC-R1-41-11 changed)

- F1: after a successful put, `runAuditAnchor` returns its entries; it does not throw
  `tables_failed`. Each failed table already has its `audit_table_failed` line (names and codes
  only); the info line `audit_anchor_run` also gets `failedTables`: a list of `database/table`
  names (no code, no message). The run throws only when no object was written: an error of the
  store check, of the central database, or of the put.
- F2: an error of `databases.close()` after the reads is logged (`audit_close_failed`, name and
  code only) and the put goes on.

Test cases (integration, `packages/audit/test/anchor-job.test.ts`):

- TC-R1-41-11 (changed): an error of 1 drive table gives a `failed` entry and 1
  `audit_table_failed` line; the other anchors are put in 1 object; the run does not throw; the
  info line has `failed: 1` and `failedTables`.
- TC-R1-41-51: a retry after a run with a failed table does not happen (the run returns), so 1 run
  puts exactly 1 object. Through the worker (apps/worker test): the job completes on the first
  attempt, with 1 object.
- TC-R1-41-52 (unit, new `packages/audit/test/anchor-job.seam.test.ts`, as the seam test of
  `audit_close_failed` in `chain-check-job.seam.test.ts`): a `close()` that fails gives 1 `audit_close_failed` line, 1 object put
  and no error of the run.

README: the anchor job does not throw `tables_failed`; the new reasons; `audit_anchor_run` has
`failedTables`; the 2-hour rule.

### Item gate of the owner review (round 2)

The item gate of the repairs above found 2 important problems and 3 nits. The repairs, built with
TDD (the `test(red)` commit first):

- **Important 1, the time of `anchor_missing` (TC-R1-41-53).** `runAuditChainCheck` reads the
  anchors 1 time, before the first database, but each table took its check time after its own
  chain walk. In a run longer than about 65 minutes, later tables got a false `anchor_missing`. Now
  the rule measures against the time when the anchors were read: `readAnchors(store, readAt)` keeps
  `readAt` in the `AnchorSet`. The caller takes `readAt` just before the listing of the anchors:
  the `now` option when it is given, else the database time of `prb_central`. `checkAuditChain`
  without `anchors` does the same before its own `readAnchors`. The coverage rule of the copies
  keeps its own time.
- **Important 2, empty anchors (TC-R1-41-54, TC-R1-41-55).** An empty anchor (`seq` null, `hash`
  null) is never compared with a row, but it set `newestAt` and so reset the 2-hour clock. A
  superuser who hides the linked rows from the anchor read each hour got only empty anchors: no
  mismatch and no `anchor_missing`. Now (a) an empty anchor does not count for `newestAt`; (b)
  `TableAnchors` gets `newestEmptyAt`, the newest time of an empty anchor of the table. When the
  table has a linked row and `newestEmptyAt` is more than `EMPTY_ANCHOR_SKEW_MS` (5 minutes, the
  limit of the link guard for the clocks of the worker and the database) after `linked_at` of its
  first linked row, the check gives `anchor_mismatch` at the `seq` of that row. An honest empty
  anchor is always before the first `linked_at`: the job takes `anchoredAt` before the read, and
  the read saw no linked row. The query of the first linked row also returns its `seq` (still 1
  fixed statement for each table). An orphan entry names the first table with an anchor of any
  kind (`newestAt` or `newestEmptyAt`).
- **Nit 3, the database name (TC-R1-41-56).** `anchorBytes` refuses an anchor whose database name
  fails the rule of the reader (`^[a-z0-9_]{1,63}$`) with `AuditJobError('anchor_database_invalid')`,
  before the put.
- **Nit 4.** TC-R1-41-08 and TC-R1-41-09 (a) also compare `tableCounts()` (count and md5 of each
  table of schema `public`), as TC-R1-41-17: no row of any table changes.
- **Nit 5.** TC-R1-41-25 (e) (as `prb_owner`) also checks the log line, the `audit_chain_check` row
  and its audit `INSERT` row, as part (a).

README "Audit log": the 2-hour rule (the time when the anchors are read; empty anchors do not
count), the reason `anchor_mismatch` (an empty anchor after the first link) and the error
`anchor_database_invalid`.

### Item gate of the owner review (round 3)

The item gate of the round-2 repairs found 1 important problem and 2 nits. The repairs, built with
TDD (the `test(red)` commit first):

- **Important, a false `anchor_mismatch` after a long first link (TC-R1-41-57 to TC-R1-41-59).**
  `audit_link` takes the advisory lock of its table (`(7263, 1)` for `audit_event`, `(7263, 2)` for
  `audit_change`), then sets `linked_at` 1 time (`L`) for each row of its transaction. When the first
  link of a table runs longer than 5 minutes, an anchor run at `T0 > L + 5 min` read before the
  commit, saw no linked row and wrote an empty anchor (locked for the retention). The check then
  gave `anchor_mismatch` for ever. Now, when the first read of a table finds no linked row, the job
  reads again in 1 short read-committed transaction: `set_config('lock_timeout', $1, true)` (the
  value is a parameter), then the advisory lock of the link of that table (1 fixed statement for
  each table), then the read of the last linked row. The lock waits until a running link commits,
  so the second read sees its rows (a point anchor). An empty result after the lock is honest: each
  later link takes the lock after this moment, so its `linked_at` is after `anchoredAt` (taken
  before the reads). The lock is released at the end of that transaction. A table with a linked row
  takes no lock. `prb_app` can call `pg_advisory_xact_lock` (`pg_catalog`, `execute` to `public`).
  - The lock timeout: the optional dep `emptyReadLockTimeoutMs`, default `600000` (10 minutes),
    allowed values an integer from 1 to 600000; another value makes the run throw
    `AuditJobError('anchor_lock_timeout_invalid')` before the store check. The worker does not set
    it.
  - A wait longer than the lock timeout (SQLSTATE `55P03`) gives the table a `failed` entry and 1
    `audit_table_failed` line (names and code only), and no anchor; the run puts the other anchors
    (owner answer F1). This is also so for a table of `prb_central`; each other error of
    `prb_central` still fails the run.
  - The comment of the empty-anchor rule in `chain-check.ts` and the header of `jobs/anchor.ts`
    tell why an honest empty anchor is before the first `linked_at`.
- **Nit 1.** The comment of `jobs/chain-check.ts` names owner answer Q4 (not Q-c) for the orphan
  rule.
- **Nit 2.** TC-R1-41-15 and TC-R1-41-15 (worker) read the records of the tests before them, so
  they failed when they ran alone. Now each test does its own representative runs (see the
  test-case file) and passes alone (`-t TC-R1-41-15`).

README "Audit log": the anchor job waits for a running link of a table without a linked row (at
most 10 minutes; then `audit_table_failed` with `55P03`).
