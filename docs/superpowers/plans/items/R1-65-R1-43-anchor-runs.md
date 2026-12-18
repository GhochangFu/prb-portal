# R1-65 + R1-43 Anchor Run Table and Windowed Chain Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:**

1. **R1-65.** Each run of the hourly anchor job writes its result to the new central table
   `audit_anchor_run`: 1 row for each database and audit table, also for a failed run. The audit
   chain status page shows the time of the last anchor of each chain, and a warning when that time is
   more than 2 hours old.
2. **R1-43.** The chain check job reads only the anchor objects of a window of IST days (default 7
   days) and 1 daily summary object as the start point. The number of objects that it reads does not
   grow with the history.

**Architecture:** The item has 6 parts.

- **SQL (`@prb/db`).** 1 new central file, `central/0029_audit_anchor_run.sql`: the table
  `audit_anchor_run`, its 2 indexes, its rights, and the new column
  `audit_chain_check.first_checked_seq`. No drive file. No applied file changes.
- **Run rows (`@prb/audit`, new `src/jobs/anchor-run.ts`).** `recordAnchorRun` writes all rows of a
  run in 1 `withAudit` transaction. `runAuditAnchor` calls it after the put, and before each throw.
  The run table is not a source of truth: no code of the chain check reads it.
- **Daily summary (`@prb/audit`, new `src/anchor-summary.ts` and `src/jobs/anchor-day.ts`).** A run
  at or after 01:00 IST puts 1 write-once summary object of the day before, when that day has anchor
  objects and no summary.
- **Windowed check (`@prb/audit`, new `src/anchor-window.ts`; changes in `src/anchors.ts`,
  `src/chain-check.ts`, `src/jobs/chain-check.ts`).** With the option `windowDays`, the check lists
  only the day prefixes of the window, starts the chain walk at the start point of each table, and
  reports the start seq as `firstCheckedSeq`. Without the option, the code path of R1-41 does not
  change.
- **Read (`@prb/audit` `src/read/`, `apps/api` `src/audit-view/`).** `GET /admin/v1/audit/chains`
  (permission `audit.read`) reads the newest run rows of each chain with 1 statement.
- **Console (`apps/console`) and worker (`apps/worker`).** The chain table shows the IST time, the
  warning text and the "not checked" text. The worker gives `AUDIT_CHECK_WINDOW_DAYS` to the check
  job.

**Tech Stack:** TypeScript (ES modules, NodeNext), Kysely, `pg`, `@aws-sdk/client-s3`, BullMQ,
PostgreSQL 16, Zod, Next.js, Vitest with V8 coverage, Testcontainers (PostgreSQL, Redis, SeaweedFS
with Object Lock), Playwright. No new dependency. 1 new optional setting:
`AUDIT_CHECK_WINDOW_DAYS`.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14 items 3, 4 and 5, with §16
and §17.1. Test cases: `R1-65-anchor-run-table.test-cases.md` (TC-R1-65-01 to 26) and
`R1-43-windowed-chain-check.test-cases.md` (TC-R1-43-01 to 32). Roadmap rows: R1-65 (depends on
R1-41, R1-28) and R1-43 (depends on R1-41). Branch: `item/R1-65-R1-43-anchor-runs`.

**Before you start:** read "Decisions of this plan", "Changes to the test-case files" and "Changed
existing tests". The open questions Q1 to Q5 are not decided here. The build uses the defaults of
this plan until the owner answers.

---

## Global Constraints

From the build plan (`2026-12-05-release-1-build-plan.md`), as they apply to this item:

- No dynamic SQL from user input. All queries use parameters. A table name is never put into SQL
  text: 1 fixed statement for each audit table (as `chain-check.ts` does now).
- Each endpoint checks the login and the permission on the server (`audit.read`).
- No secret in code, configuration files, tables, logs or test fixtures.
- Every data change writes to the audit log. The rows of `audit_anchor_run` and of
  `audit_chain_check` are written in `withAudit`.
- Error responses show no technical detail.
- A module never reads the tables of another module: only `packages/audit/src` has SQL for
  `audit_anchor_run`.

Hard rules of the lead brief (2026-12-17):

- Central migration number `0029` only. No drive migration. Do not edit an applied migration.
- Do not change `.github/workflows/ci.yml`. Do not change an i18n key that exists: add new keys only
  (English, and Bengali as a draft).
- Never log a candidate value or an audit row value. A log line of this item holds no hash, no key
  of the store, no URL and no `last_seq`.
- The chain check never reads `audit_anchor_run`.
- `checkAuditChain` and `runAuditChainCheck` without `windowDays` keep the R1-41 behaviour and the
  R1-41 result object.
- No code of this item deletes an audit row, an anchor, a summary, a copy or a run row.
- In `ROADMAP.md`, change only the R1-65 row and the R1-43 row.
- Each task: the `test(red)` commit comes before the code commit. Each test name starts with its
  test case ID. Each commit message ends with the trailer lines that the lead brief gives.

## Review Focus

No Review Focus line of the build plan names R1-65 or R1-43. Thus no test step copies one. Line 3
(owner R1-03: "a row deleted from the audit table breaks the chain check") stays true for the rows
inside the window: TC-R1-43-15 (b) shows it for the start row.

## Decisions of this plan

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Run table columns** as L1: `id`, `run_id` (uuid), `run_at`, `database_name`, `table_name`, `status`, `last_seq`, `error_code`, `recorded_at`. Statuses: `anchored`, `skipped`, `unavailable`, `failed`, `not_put`, `run_failed`. Check constraints fix the status list, the code list, and which columns can be null (see Task 1). Unique: (`run_id`, `database_name`, `table_name`).                                                                                                                                                                                                                                                                               | The owner asked for database, table, time, last sequence number and result. The constraints make a row that does not agree with itself not possible (for example `anchored` without a database).                                                                                                                                                                                                                                                        |
| D2  | **6 error codes**, not 5: `lock_timeout`, `table_failed`, `bucket_not_write_once`, `storage_error`, `central_failed`, and the new `anchor_invalid`. `failed` uses `lock_timeout` or `table_failed`. `not_put` uses `storage_error` or `anchor_invalid`. `run_failed` uses `bucket_not_write_once`, `storage_error` or `central_failed`.                                                                                                                                                                                                                                                                                                                               | `anchorBytes` can refuse the body before the put (`anchor_too_large`, `anchor_database_invalid`). That is not a storage error. With `storage_error`, an operator would look at the store.                                                                                                                                                                                                                                                               |
| D3  | **Failed runs are recorded.** Store check fails or the central read fails: 1 row `run_failed` with no database and no table. Put fails: each table that was read gets `not_put` with `last_seq` null; each table that was not read keeps its own status (`skipped`, `unavailable`, `failed`). The first error is thrown as before. An invalid `emptyReadLockTimeoutMs` writes no row (the run did not start).                                                                                                                                                                                                                                                         | Brief: "a failed run records the failure". `last_seq` null for `not_put`: no object holds that seq, so the page must not show it.                                                                                                                                                                                                                                                                                                                       |
| D4  | **`last_seq` comes from the bigint of the anchor** (`AuditAnchor.seq`), as decimal text with a `::bigint` cast. Never from `AuditAnchorEntry.seq`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The entry seq is a JavaScript number: a seq above 2^53 loses digits (TC-R1-65-05).                                                                                                                                                                                                                                                                                                                                                                      |
| D5  | **1 `withAudit` transaction for each run**, on a new central pool, after the put: actor `audit-anchor`, role `system`, action `audit.anchor_run`. An error of this write gives 1 error line `audit_anchor_run_record_failed` with `errorFields(error)` (`errorName`, `errorCode`) and nothing more. After a good put the run still returns.                                                                                                                                                                                                                                                                                                                           | A retry after a good put would put a second anchor object. The fields are those of `errorFields` of `jobs/failures.ts`: 1 convention for all audit jobs.                                                                                                                                                                                                                                                                                                |
| D6  | **Who reads: `audit.read`** (`super_admin`, `prb_admin`), only through `GET /admin/v1/audit/chains`. `prb_app` has SELECT and INSERT. `prb_read` has no right. No new permission.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The page that shows the value has `audit.read` now. Open question Q4.                                                                                                                                                                                                                                                                                                                                                                                   |
| D7  | **Status answer.** `anchorSource` is `'run_table'`. Each chain has `lastAnchorAt` (`run_at` of its newest `anchored` row, or null), `anchorState` (`not_recorded`, `recent`, `stale`), `lastRunStatus` (status of its newest row, or null). The field `anchorTime` goes away. `stale` is: read time minus `lastAnchorAt` is more than `ANCHOR_STALE_MS` = 7 200 000 (a constant, not a setting). The read time is the clock of the admin group (`runtime.now()`). The page does not show `lastRunStatus` in this item.                                                                                                                                                | L4. A constant until the owner answers Q2: the warning text has the words "2 hours". A `run_failed` row has no chain: the stale state shows that problem after 2 hours.                                                                                                                                                                                                                                                                                 |
| D8  | **The read is 1 statement with 2 lateral reads for each chain**, on 2 indexes of `audit_anchor_run`. Run rows add no chain to the answer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The read time then does not grow with the number of run rows (TC-R1-65-23). 1 statement is 1 snapshot (TC-R1-65-22).                                                                                                                                                                                                                                                                                                                                    |
| D9  | **Window rule: IST days.** `anchorWindow(readAt, W)`: the anchor days are `istDay(readAt) − W` to `istDay(readAt)` (`W + 1` prefixes `audit-anchor/YYYY/MM/DD/`). The start day is `istDay(readAt) − W − 1`. `W` is `AUDIT_CHECK_WINDOW_DAYS`, a whole number 1 to 366, default 7.                                                                                                                                                                                                                                                                                                                                                                                    | L6. Day prefixes are the layout of the keys, so a listing reads only its day. A window of "the last N anchors" needs a listing of all keys to find them.                                                                                                                                                                                                                                                                                                |
| D10 | **Daily summary** `audit-anchor-day/YYYY/MM/DD/<32 hex>.json`: canonical JSON `{ anchors, day, objectCount }`; for each database and table the point anchor with the highest seq of that day; anchors in byte order of `database`, then `table`. Object Lock `COMPLIANCE`, retain-until `anchorRetainUntil(<run time>, retentionDays)`. No signature. The job writes the summary of day D only in a run at or after 01:00 IST of day D + 1, only when D has 1 or more anchor objects and the summary prefix of D has no key. Only the day before the run is looked at. A storage error of this step gives 1 error line `audit_anchor_day_failed` and the run returns. | L7 and lead answer 3: at 01:00 the 23:05 run of day D has finished its put, so `objectCount` is complete. A missed summary is not written later: the check then uses rule (b) of D11. Open question Q5 for a signature.                                                                                                                                                                                                                                 |
| D11 | **Start of a windowed walk** for each table, in this order: (a) the point of the table in the summaries of the start day; (b) else the point anchor with the lowest seq in the window; (c) else a full walk from seq 1. The walk reads from row `s`: no row `s` is `missing_row` at `s`; then `hash_mismatch` at `s` when the stored hash is not the computed hash; then `anchor_mismatch` at `s` when the hash is not the 1 hash of the start point. On a problem of row `s`: `checkedRows` 0, `lastSeq` null. `prev_hash` of row `s` is not compared (for `s` = 1 it must be 64 zeros, as now). Rows below `s` are not read.                                        | L8. The summary is write-once, so the hash of row `s` is fixed outside the database. Row `s` links each later row to it by `prev_hash`.                                                                                                                                                                                                                                                                                                                 |
| D12 | **Summaries of the start day.** Each key under the prefix is read in its oldest version. A summary that cannot be read (P-e) gives each table 1 `anchor_mismatch` without a seq. A summary whose `LastModified` is before the end of its IST day (or has no `LastModified`) is not a start point: each of its points gives its table 1 `anchor_mismatch` at the seq of the point. 2 points of 1 table that differ (seq or hash) give `anchor_mismatch` at the lower seq, and the walk starts at the lower seq.                                                                                                                                                        | L7, L8. An object that was put before its day ended cannot hold the last anchor of that day.                                                                                                                                                                                                                                                                                                                                                            |
| D13 | **Result field `firstCheckedSeq`** is in the result only in a windowed check: `s`, or 1 for a full walk (rule c) of a table with a linked row, or null for a table with no linked row. A check without `windowDays` has no such field, and the job then writes `first_checked_seq` null.                                                                                                                                                                                                                                                                                                                                                                              | Hard rule: without the option, the R1-41 result object and the R1-41 tests do not change. The test helpers of R1-41 and R1-03 compare the full result object with `toEqual`. Null and 1 both show no "not checked" text on the page.                                                                                                                                                                                                                    |
| D14 | **Copies in a windowed check** (lead answer 1 and 2). The manifests are listed for each copy day: the start day and the window days (`W + 2` prefixes `audit/<database>/<table>/YYYY/MM/DD.`). Each manifest with rows is compared with the rows as now. Coverage rule: a linked row with `linked_at` at or after 00:00 IST of the start day and before 00:00 IST of the day before the check day, and a seq above the higher of (the highest `lastSeq` of these manifests, the start seq `s`; 0 when there is none), is `copy_mismatch` at the lowest such seq.                                                                                                      | A row that was linked before the copy days is outside the window: an older copy holds it, and the check does not read that copy. So a table with no row in the window gets no false `copy_mismatch` (TC-R1-43-10). The bound by seq keeps the query on the index of `seq`. Only 1 day before the window is read, not 2: with the bound by `linked_at`, the second day is not necessary, and TC-R1-43-20 permits no call for a day before the start day. |
| D15 | **Other anchor rules in a window** (L9, lead answer 4): the compare of anchors, the 2-hour rule, the empty-anchor rule and the orphan rule use only the anchors of the window days. The empty-anchor rule still reports at the seq of the first linked row of the table (R1-41). A point of a summary is not an anchor for these rules.                                                                                                                                                                                                                                                                                                                               | TC-R1-43-21, 22.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D16 | **A full check for an operator:** an `audit-chain-check` job with the data `{ "full": true }` runs without the window. Each other data value runs with the window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | L10 ("a full check stays possible"). The worker always has the setting, so the option must come with the job.                                                                                                                                                                                                                                                                                                                                           |
| D17 | **Retention: nothing is deleted, and no setting deletes.** The rule for a later item is in "Retention rule for a later item".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | L5, L12. The value is an owner decision.                                                                                                                                                                                                                                                                                                                                                                                                                |
| D18 | **New texts** are keys of `packages/ui/i18n/en.json` and `bn.json`: `console.audit.anchorLate` and `console.audit.rowsNotChecked`. The console shows the English text with `t('en', …)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The console is English only (TC-R1-28-86). The brief asks for English and Bengali keys. `t` of `@prb/ui` is in use in the console now.                                                                                                                                                                                                                                                                                                                  |

## Open questions for the owner (PR body; not decided here)

| Question                            | Default of the build                                                          | Options                                              | Recommendation                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Q1. Window size and summary period. | `AUDIT_CHECK_WINDOW_DAYS` 7; 1 summary for each IST day.                      | 7 days; 31 days; 1 day.                              | 7 days: the daily check then reads about 200 anchor objects.                                                                  |
| Q2. Stale-anchor alert time.        | 2 hours (`ANCHOR_STALE_MS`, the value of `ANCHOR_MAX_AGE_MS`).                | 2 hours; 3 hours; a setting.                         | 2 hours, the same as the `anchor_missing` rule.                                                                               |
| Q3. How long to keep run rows.      | No deletion.                                                                  | Keep for ever; the audit retention value; 1 year.    | The audit retention value, in the later retention item.                                                                       |
| Q4. Who reads the run table.        | `audit.read`.                                                                 | `audit.read`; a new permission `audit.anchor_read`.  | `audit.read`: the value is on a page that needs it now.                                                                       |
| Q5. Sign the daily summary.         | Object Lock, oldest version, random key and the `LastModified` rule; no HMAC. | No signature; HMAC with a key of the secret manager. | No signature in release 1: a person with the store keys cannot change a locked object, and a key adds a secret to the worker. |

### Owner answers (2026-12-18, review of PR #108)

Q1 A (7 days, 1 summary each day), Q2 A (2 hours, a constant), Q3 B (the audit retention value, in
the later retention item), Q4 A (`audit.read`), Q5 A (no signature). The build defaults above stay.

### Lead review of PR #108 (2026-12-18)

- D10 gets 1 more rule: exactly 1 writer for each day. `writeDaySummary` looks for a summary, reads
  the anchors and puts the summary only while it holds the advisory lock `(7263, 21)` of
  `prb_central` (`pg_try_advisory_xact_lock`, 1 short transaction). A run that cannot take the lock
  at once writes nothing (result `claimed`). Reason: 2 runs could both see no summary; with an
  anchor of day D put between their reads, the 2 locked summaries differ and each table gets an
  `anchor_mismatch` for that day that nobody can clear. TC-R1-43-07 now requires exactly 1 summary;
  new TC-R1-43-07 (claim).
- Item gate of this fix: the claim session can end while the store calls run (the pool's
  `idle_in_transaction_session_timeout` of 15 minutes, with a slow store), and that frees the lock.
  So the run runs `select 1` on the claim session just before the put; when the session has ended,
  this throws and no summary is put (`audit_anchor_day_failed`). New TC-R1-43-07 (lost claim). A
  short time between this check and the put stays; it needs a session end in that time.
- Follow-up R1-79: write a missed daily summary later (backfill), so that the windowed check never
  falls back to rule (b) of D11 after an outage.

## Retention rule for a later item (not built here)

This item deletes nothing and adds no setting that deletes (TC-R1-43-30, TC-R1-65-16). The later
retention item must keep these rules:

1. The retention value is a setting with no default. Not set: no deletion.
2. An audit row, an anchor object, a copy or a summary can go only when all of these are true: it is
   older than the retention value; its IST day is before the start day of the window (thus the
   retention value must be more than `AUDIT_CHECK_WINDOW_DAYS + 2` days, and the config must refuse a
   lower value); a readable summary that was put in time holds a point of its table with a higher or
   equal seq, and that summary stays; the last windowed check of its chain was `ok`. An object can go
   only after its Object Lock retain-until time.
3. The check then needs a floor seq for each table. These code points read rows below the start seq
   now and must change in that item: `firstLinked` (the empty-anchor rule and the 2-hour rule),
   `compareCopy` of the manifest of the start day, `compareAnchors` for an anchor below `s`, and
   `expectedLastSeq`.
4. Design §14 item 3 says that no login can DELETE an audit row. A deletion of audit rows needs an
   owner decision on that sentence first.
5. Run rows are not evidence. They can go after their own period (Q3).

## Changes to the test-case files

The lead agent updates the 2 test-case files. The build uses the text below. Nothing else changes.

| Test case                   | Old                                                                      | New                                                                                                                                                                                                                                                                                                                   | Reason                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TC-R1-65-01 to 16           | World `W` with `kpsi26`, `wbpc26`, `kpc26`, `wbn26`, `wbps26`, `wbx26`.  | The audit world of `packages/audit/test`: `drive_a` for `kpsi26`, `drive_b` for `wbpc26`, `drive_c` on a stopped second server for `kpc26`, `drive_n` for `wbn26`, and 2 `drive_database` rows with state `creating` and `failed`. `L0` has the same counts.                                                          | The job tests are in `packages/audit`, with its test world (as R1-41).                                                                                       |
| TC-R1-65-03, L1             | "the 5 codes of L1".                                                     | The 6 codes of D2.                                                                                                                                                                                                                                                                                                    | D2.                                                                                                                                                          |
| TC-R1-65-08                 | 2 runs.                                                                  | New part `(invalid)`: a seam test where `anchorBytes` throws `AuditJobError('anchor_too_large')`: the tables that were read get `not_put` with `anchor_invalid`, and the run throws that error.                                                                                                                       | D2.                                                                                                                                                          |
| TC-R1-65-09, 10, 13         | Log fields `event`, `name`, `code`.                                      | `event`, `errorName`, `errorCode` (for example `errorCode: '42501'`).                                                                                                                                                                                                                                                 | D5.                                                                                                                                                          |
| TC-R1-65-17, 18             | Level unit; `buildChainStatus` gets run rows.                            | 2 tests each: unit (`buildChainStatus` gets the newest values of each chain) and integration `(read)` (`readLastAnchorRuns` from seeded rows). Part (e) of TC-R1-65-18 is in the `(read)` test.                                                                                                                       | D8: SQL finds the newest rows.                                                                                                                               |
| TC-R1-65-22                 | The anchor job writes the rows of `R2` during the 50 requests.           | The test holds 1 open transaction with the 6 rows of `R2`, sends 25 requests, commits, and sends 25 requests.                                                                                                                                                                                                         | A fixed order. TC-R1-65-11 (b) shows that the job uses 1 transaction.                                                                                        |
| TC-R1-65-23                 | `seedRun` with triggers.                                                 | 1 `insert … select` statement with the audit triggers off for that session, then `analyze audit_anchor_run`.                                                                                                                                                                                                          | 100,000 audit rows are not the subject of the test.                                                                                                          |
| TC-R1-65-24                 | "each new key".                                                          | The 2 keys of D18. English: "Late: no anchor for more than 2 hours" and "Rows before seq {seq} were not checked".                                                                                                                                                                                                     | Names fixed.                                                                                                                                                 |
| TC-R1-65-26                 | The anchor job ran at `R1` with `S3`.                                    | The e2e test adds the 6 run rows with `seedRuns`.                                                                                                                                                                                                                                                                     | The e2e stack has no write-once store. TC-R1-65-01 shows the job.                                                                                            |
| TC-R1-43-04, 07, 08, 09, 29 | The anchor job runs at `2026-12-08T00:05:00+05:30` and puts the summary. | It runs at `2026-12-08T01:05:00+05:30`; its own anchor is under `audit-anchor/2026/12/08/01/`. The second run of TC-R1-43-08 is at `02:05`. TC-R1-43-09: only the first run moves; the run of `2026-12-09T00:05` stays. New part TC-R1-43-04 `(early)`: a run at `00:05` puts no summary and lists no summary prefix. | D10, lead answer 3.                                                                                                                                          |
| TC-R1-43-04                 | "No row of any table changes".                                           | No row of a drive database changes. `prb_central` gets only the run rows of R1-65: 6 `audit_anchor_run` rows, 1 `audit_event` row, 6 `audit_change` rows.                                                                                                                                                             | R1-65 is in the same branch.                                                                                                                                 |
| TC-R1-43-05                 | (a) retry `00:05`; (b) `01:05`; (c) `2026-12-09T00:05`.                  | (a) retry `01:05`; (b) `02:05`; (c) `2026-12-09T01:05`. `objectCount` of `2026-12-08` stays `3`.                                                                                                                                                                                                                      | D10.                                                                                                                                                         |
| TC-R1-43-11 (b)             | `anchor_mismatch`, `firstBrokenSeq: 130`.                                | `copy_mismatch`, `firstBrokenSeq: 125`, `checkedRows: 81`.                                                                                                                                                                                                                                                            | State `W` has the copy of `2026-12-13`, which holds the first hash of row 125. The lowest seq is the result (rule of R1-41). Part (d) shows the anchor path. |
| TC-R1-43-12, 24             | Full check: `firstCheckedSeq: 1`.                                        | Full check: the result has no field `firstCheckedSeq`, and `first_checked_seq` is null.                                                                                                                                                                                                                               | D13.                                                                                                                                                         |
| TC-R1-43-19 (a)             | "no `getVersion` of a key of a day before `2026-12-10`".                 | "no `getVersion` of a key under `audit-anchor/` of a day before `2026-12-10`".                                                                                                                                                                                                                                        | The summary and the manifest of the start day `2026-12-09` are read (D11, D14).                                                                              |
| TC-R1-43-24                 | The 4 R1-41 test files pass without a change.                            | `anchor-check.test.ts`, `anchor-job.seam.test.ts` and `anchor.unit.test.ts` pass without a change. `anchor-job.test.ts` has only the R1-65 changes of "Changed existing tests".                                                                                                                                       | R1-65.                                                                                                                                                       |
| TC-R1-43-25                 | (a), (b).                                                                | New part (c): a job with the data `{ full: true }` writes `first_checked_seq` null and `checked_rows` `170` for `DA`.                                                                                                                                                                                                 | D16.                                                                                                                                                         |
| TC-R1-43-31                 | "each chain has `firstCheckedSeq`: `1`, `90`, `null`".                   | `lastCheck.firstCheckedSeq` is `'1'`, `'90'` and `null` (decimal text, as the other bigint fields).                                                                                                                                                                                                                   | The value belongs to the check row.                                                                                                                          |
| TC-R1-43-32                 | The page in English, then in Bengali.                                    | The page in English only. A unit test shows `t('bn', 'console.audit.rowsNotChecked', { seq: '90' })`: it has `90`, a Bengali letter and no English word.                                                                                                                                                              | D18: the console has no language switch.                                                                                                                     |
| L9, P-g                     | "Only the copies of the days of the window".                             | D14: the start day and the window days, with the coverage rule of D14.                                                                                                                                                                                                                                                | Lead answer 1.                                                                                                                                               |

## Changed existing tests (list each in the PR body)

| File                                                                                                                                                                                                                             | Test                                                                 | Change                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/audit/test/anchor-job.test.ts`                                                                                                                                                                                         | TC-R1-41-08                                                          | Old: no row of any table changes. New: `prb_central` gets 1 `run_failed` row and its audit rows; the drives do not change; the log lines get no new line.                          |
| same                                                                                                                                                                                                                             | TC-R1-41-09 (stopped store)                                          | As TC-R1-41-08, with `error_code` `storage_error`.                                                                                                                                 |
| same                                                                                                                                                                                                                             | TC-R1-41-17                                                          | Old: the job changes no row; `audit_anchor` is not a table. New: the job changes only `audit_anchor_run`, `audit_event` and `audit_change` of `prb_central`; no drive row changes. |
| same                                                                                                                                                                                                                             | TC-R1-41-12, TC-R1-41-15                                             | Only if they compare all log lines: the line `audit_anchor_run_record_failed` is added when `prb_central` does not answer.                                                         |
| `packages/audit/test/read-chain-status.unit.test.ts`                                                                                                                                                                             | all                                                                  | New arguments of `buildChainStatus`; the new fields of D7 and `lastCheck.firstCheckedSeq`.                                                                                         |
| `packages/audit/test/anchor-migration.test.ts` and each test that lists the central migration names (search for `0026_summary_application_no_index` in `packages/**/test`, `packages/test-world/src`, `packages/repo-tests/src`) | lists                                                                | Add `0029_audit_anchor_run`.                                                                                                                                                       |
| `apps/api/test/audit-view-chains.test.ts`                                                                                                                                                                                        | TC-R1-28-57, 58, 59, 61                                              | `anchorSource` `'none'` -> `'run_table'`; `anchorTime: 'not_recorded'` -> `anchorState: 'not_recorded'`; `lastRunStatus: null`; `lastCheck` gets `firstCheckedSeq: null`.          |
| `apps/console/test/audit-components.test.tsx`, `apps/console/test/audit-api.test.ts`                                                                                                                                             | "R1-28 support: the chain table …"; the fixture of the chains answer | The new answer type. "Not recorded" still shows 5 times.                                                                                                                           |
| `apps/worker/test/config.test.ts`                                                                                                                                                                                                | TC-R1-03-80                                                          | The expected `audit` config gets `checkWindowDays: 7`.                                                                                                                             |
| `packages/ui/test/i18n-r1-*.test.ts`                                                                                                                                                                                             | hash of the keys of `main`                                           | Each filter of later keys also leaves out `R1_65_KEYS`.                                                                                                                            |

If one more existing test must change, add it to this list in the PR body (old -> new). Do not
change an assertion for another reason.

## File structure

```
packages/db/migrations/central/0029_audit_anchor_run.sql        new
packages/audit/src/jobs/anchor-run.ts                           new   recordAnchorRun
packages/audit/src/jobs/anchor-day.ts                           new   writeDaySummary
packages/audit/src/anchor-summary.ts                            new   summary key, bytes, reader
packages/audit/src/anchor-window.ts                             new   anchorWindow, readWindowAnchors
packages/audit/src/read/anchor-runs.ts                          new   readLastAnchorRuns
packages/audit/src/anchors.ts  chain-check.ts  config.ts  index.ts            changed
packages/audit/src/jobs/anchor.ts  jobs/chain-check.ts  read/chain-status.ts  changed
packages/audit/test/support/run-world.ts  memory-store.ts  window-world.ts    new
apps/api/src/audit-view/audit-view.service.ts                   changed
apps/console/components/audit/AuditChainTable.tsx  lib/admin-api.server.ts    changed
apps/worker/src/processors/audit.processor.ts                   changed
packages/ui/i18n/en.json  bn.json                               2 new keys
README.md  .env.example  ROADMAP.md (2 rows)                    changed
```

Commands: `pnpm --filter <package> exec vitest run <file>` for 1 file; `pnpm --filter <package>
test` for the package; `pnpm --filter @prb/console test:e2e` for the browser tests.

---

### Task 1: Migration `0029_audit_anchor_run`

**Files:**

- Create: `packages/db/migrations/central/0029_audit_anchor_run.sql`
- Create: `packages/audit/test/anchor-run-migration.test.ts`
- Modify: the tests that list the central migration names (see "Changed existing tests")

**Interfaces (the SQL of the file, complete):**

```sql
-- R1-65: the result of each run of the hourly anchor job, 1 row for each database and audit table.
-- It is not evidence: the anchor objects in the write-once store are. R1-43: the first seq of a
-- windowed chain check. The runner adds audit_row (argument id), audit_truncate and
-- audit_delete_guard to audit_anchor_run after this file.
create table audit_anchor_run (
  id            bigint      generated always as identity,
  run_id        uuid        not null,
  run_at        timestamptz not null,
  database_name text,
  table_name    text,
  status        text        not null,
  last_seq      bigint,
  error_code    text,
  recorded_at   timestamptz not null default now(),
  constraint audit_anchor_run_pkey primary key (id),
  constraint audit_anchor_run_run_chain_key unique (run_id, database_name, table_name),
  constraint audit_anchor_run_database_name_check check (database_name ~ '^[a-z0-9_]{1,63}$'),
  constraint audit_anchor_run_table_name_check
    check (table_name in ('audit_event', 'audit_change')),
  constraint audit_anchor_run_status_check check (status in ('anchored', 'skipped',
    'unavailable', 'failed', 'not_put', 'run_failed')),
  constraint audit_anchor_run_error_code_check check (error_code in ('lock_timeout',
    'table_failed', 'bucket_not_write_once', 'storage_error', 'central_failed',
    'anchor_invalid')),
  constraint audit_anchor_run_chain_check check (
    (status = 'run_failed') = (database_name is null)
    and (status = 'run_failed') = (table_name is null)),
  constraint audit_anchor_run_last_seq_check
    check (last_seq is null or (status = 'anchored' and last_seq >= 1)),
  constraint audit_anchor_run_error_check
    check ((error_code is not null) = (status in ('failed', 'not_put', 'run_failed')))
);
create index audit_anchor_run_chain_idx
  on audit_anchor_run (database_name, table_name, run_at desc, id desc);
create index audit_anchor_run_anchored_idx
  on audit_anchor_run (database_name, table_name, run_at desc, id desc)
  where status = 'anchored';
revoke all on audit_anchor_run from public, prb_app, prb_read;
grant select, insert on audit_anchor_run to prb_app;

alter table audit_chain_check add column first_checked_seq bigint;
```

- [ ] **Step 1: Write the failing tests** in `anchor-run-migration.test.ts` (pattern:
      `anchor-migration.test.ts`; `startAuditWorld`, `migrateCentral`, `withAudit`, `withLogin`,
      `sqlState`).
  - `TC-R1-65-12 prb_app can only read and add run rows`: seed the 6 rows of TC-R1-65-01 as the
    superuser. As `prb_app`: (a) `UPDATE audit_anchor_run SET last_seq = 99`, (b) `DELETE FROM
audit_anchor_run`, (c) `TRUNCATE audit_anchor_run` each fail with SQLSTATE `42501`; in
    `withAudit`, (d) status `x`, (e) `anchored` with `database_name` null, (f) `run_failed` with
    `table_name` `other` each fail with `23514`; (g) SELECT gives 6 rows. The 6 rows keep their
    values. As the superuser, `DELETE FROM audit_anchor_run` with no audit context fails with
    `42501` and the message `audit_delete_context_missing`. `has_table_privilege('prb_read',
'audit_anchor_run', 'select')` is false. `audit_trigger_problems()` gives no row.
  - `TC-R1-43-26 the migration 0029 adds first_checked_seq and keeps the rows`: start with the
    files before `0029` and 3 `audit_chain_check` rows (reason null, `hash_mismatch`,
    `anchor_mismatch`). Run `migrateCentral` 2 times: the first run applies only
    `0029_audit_anchor_run` and changes no checksum of `schema_migration`; the second applies no
    file. The 3 rows have the same values and `first_checked_seq` null. In `withAudit` as `prb_app`,
    insert `first_checked_seq` `9223372036854775807` and null: both are accepted, each with 1
    `audit_change` `INSERT` row, and `first_checked_seq::text` reads `9223372036854775807`.
    `prb_app` has SELECT and INSERT and no UPDATE, DELETE or TRUNCATE on `audit_chain_check`;
    `prb_read` has no right.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit exec vitest run test/anchor-run-migration.test.ts`.
      Expected: FAIL, `relation "audit_anchor_run" does not exist` and `column "first_checked_seq"
does not exist`.
- [ ] **Step 3: Commit** `test(red): TC-R1-65-12, TC-R1-43-26`.
- [ ] **Step 4: Add the migration file** with the SQL above. Add `0029_audit_anchor_run` to each
      list of migration names in the existing tests.
- [ ] **Step 5: Run** the test file (PASS), then `pnpm --filter @prb/db test` and
      `pnpm --filter @prb/audit test` (PASS).
- [ ] **Step 6: Commit** `feat(db): central 0029 audit_anchor_run and first_checked_seq (R1-65, R1-43)`.

---

### Task 2: The anchor job writes the run rows (R1-65)

**Files:**

- Create: `packages/audit/src/jobs/anchor-run.ts`
- Modify: `packages/audit/src/jobs/anchor.ts`, `packages/audit/src/index.ts`
- Create: `packages/audit/test/support/run-world.ts`, `packages/audit/test/anchor-run.test.ts`,
  `packages/audit/test/anchor-run.seam.test.ts`
- Modify: `packages/audit/test/anchor-job.test.ts` (only the tests of "Changed existing tests")

**Interfaces:**

```ts
// jobs/anchor-run.ts
export type AnchorRunStatus =
  'anchored' | 'skipped' | 'unavailable' | 'failed' | 'not_put' | 'run_failed';
export type AnchorRunErrorCode =
  | 'lock_timeout'
  | 'table_failed'
  | 'bucket_not_write_once'
  | 'storage_error'
  | 'central_failed'
  | 'anchor_invalid';
export interface AnchorRunRow {
  database: string | null; // null only for run_failed
  table: AuditTable | null;
  status: AnchorRunStatus;
  lastSeq: bigint | null; // the seq of the anchor; null: empty anchor or no anchor
  errorCode: AnchorRunErrorCode | null;
}
export function runFailedRow(errorCode: AnchorRunErrorCode): AnchorRunRow;
// Writes all rows in 1 withAudit transaction on a new central pool, with 1 new run_id
// (randomUUID). True when the rows are written. On an error: 1 error line
// { event: 'audit_anchor_run_record_failed', ...errorFields(error) } and false. It never throws.
export async function recordAnchorRun(
  centralDatabaseUrl: string,
  logger: AuditLogger,
  runAt: Date,
  rows: readonly AnchorRunRow[],
): Promise<boolean>;
```

The context is `{ actorId: 'audit-anchor', actorRole: 'system', action: 'audit.anchor_run', ip:
null }`. The insert is 1 fixed statement for each row:

```sql
insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status,
    last_seq, error_code)
  values (${runId}::uuid, ${runAt.toISOString()}::timestamptz, ${row.database}, ${row.table},
    ${row.status}, ${row.lastSeq === null ? null : row.lastSeq.toString()}::bigint,
    ${row.errorCode})
```

In `jobs/anchor.ts`: the type `Read` gets `errorCode?: 'lock_timeout' | 'table_failed'` (set where
`readDatabase` makes a `failed` entry: `lock_timeout` for SQLSTATE `55P03`, else `table_failed`).
`runAuditAnchor` keeps its signature and its return value `{ entries }`. Its new steps:

1. Store check fails: `recordAnchorRun(…, [runFailedRow(code)])`, where `code` is
   `bucket_not_write_once` for that `AuditJobError`, else `storage_error`. Then throw the error.
2. `readAll` fails: close the pools, `recordAnchorRun(…, [runFailedRow('central_failed')])`, throw.
3. `putAnchors` fails: record the rows of the reads, where each read with an anchor becomes
   `not_put` with `lastSeq` null and `errorCode` `anchor_invalid` (an `AuditJobError`) or
   `storage_error` (each other error). Then throw the error.
4. After a good put: record the rows of the reads (`lastSeq` = `read.anchor.seq`, a bigint). A
   `false` result does not stop the run. Then the info line `audit_anchor_run` as now.

- [ ] **Step 1: Write the support file** `run-world.ts`: `stateL0(world)` (empty the audit tables
      and `audit_anchor_run`; `seedRange`: `prb_central` `audit_event` 1 to 5 and `audit_change` 1
      to 7; `drive_a` 1 to 3 and 1 to 20; `drive_b` 1 to 2 and 1 to 4), `runRows(world)` (all rows
      as admin, `last_seq::text`, ordered by `id`), `seedRun(world, rows)`, and the clocks `R1`,
      `R2`, `R3` of the test-case file.
- [ ] **Step 2: Write the failing tests** in `anchor-run.test.ts`. Each uses a new bucket and
      `runAnchor` of `anchor-world.ts`.
  - `TC-R1-65-01 a run writes 1 row for each of the 6 tables`: 6 entries `anchored`; exactly 6
    rows, 1 `run_id`, `run_at` `2026-12-17T04:35:00.000Z`, the 6 tuples of the test case, each
    `error_code` null; each `last_seq` is the seq text of that table in the anchor object
    (`anchorsOf(anchorObjects(…))`).
  - `TC-R1-65-02 skipped and unavailable tables get their own row`: with `drive_c` (stopped second
    server) and the `creating` and `failed` drives: the rows have the database, table and status of
    each entry; `skipped` and `unavailable` rows have `last_seq` null and `error_code` null; no 2
    rows have the same database and table.
  - `TC-R1-65-03 a failed table has a fixed error code`: `drive_n` `audit_event` with the lock `(7263,
1)` held and `emptyReadLockTimeoutMs: 1000` gives `failed`, `lock_timeout`; `audit_change` of
    `drive_a` with SELECT revoked from `prb_app` gives `failed`, `table_failed`; each `error_code` of
    the table is null or 1 of the 6 codes.
  - `TC-R1-65-04 an empty anchor has last_seq null`: the 2 rows of `drive_n` are `anchored`, null,
    null; the object has 2 empty anchors.
  - `TC-R1-65-05 last_seq keeps each digit of a bigint`: `9007199254740993` and
    `9223372036854775807` (rows seeded as TC-R1-41-04), equal to the seq in the object.
  - `TC-R1-65-06 a bucket without Object Lock records run_failed`: the run throws `AuditJobError`
    `bucket_not_write_once`; the bucket has no version; exactly 1 row (null, null, `run_failed`,
    null, `bucket_not_write_once`, `run_at` `2026-12-17T04:35:00.000Z`); the audit rows of the
    drives do not change.
  - `TC-R1-65-07 a failed central read records run_failed`: SELECT on `drive_database` revoked: the
    thrown error has `code` `42501`; no anchor object; 1 row `run_failed`, `central_failed`.
  - `TC-R1-65-08 a failed put records not_put, and the retry records anchored`: first run throws
    the `SlowDown` error; 6 rows `not_put`, `storage_error`, `last_seq` null and 2 `unavailable`;
    second run: a new `run_id`, 6 `anchored` (values of TC-R1-65-01), 2 `unavailable`; 16 rows; 1
    anchor object.
  - `TC-R1-65-09 the first error is thrown when the run row cannot be written`: INSERT revoked:
    throws `bucket_not_write_once`; no row; exactly 1 error line with `event`
    `audit_anchor_run_record_failed` whose keys are exactly `event`, `errorName`, `errorCode`
    (`'42501'`); the line `audit_store_check_failed` is there.
  - `TC-R1-65-10 a run row error after a good put does not fail the run`: 6 `anchored` entries; 1
    object with 6 anchors; no row; no `audit_event` with action `audit.anchor_run`; 1 line
    `audit_anchor_run_record_failed`; the info line `audit_anchor_run`.
  - `TC-R1-65-11 the run rows are 1 audited transaction`: (a) after TC-R1-65-01: exactly 1
    `audit_event` with action `audit.anchor_run`, `actor_id` `audit-anchor`, `actor_role` `system`;
    exactly 6 `audit_change` rows with `table_name` `audit_anchor_run`, `operation` `INSERT`,
    `actor_id` `audit-anchor`. (b) a test trigger that raises for (`prb_drive_drive_a`,
    `audit_change`): the run returns; no row; no event; 1 line `audit_anchor_run_record_failed`.
  - `TC-R1-65-13 no log line of the runs has a hash, a row value or a key`: the lines of the runs
    of TC-R1-65-01, 03, 06, 08, 09, 10 as JSON text hold no `hash` of an `L0` row, no `new_row`
    value, no field `last_seq` or `lastSeq`, no `postgres://`, no password, no store URL, no
    `audit-anchor/`.
  - `TC-R1-65-14 2 runs at the same time both write their rows`: `Promise.all` of 2 runs at `R1`
    ends in less than 30 s; 12 rows, 2 `run_id` values with 6 rows each; 2 objects; 2 events.
  - `TC-R1-65-15 the chain check never reads the run table`: after TC-R1-65-01, `seedRun` a false
    row (`prb_drive_drive_a`, `audit_change`, `anchored`, 999, `R2`), revoke SELECT on
    `audit_anchor_run` from `prb_app`, `runCheck` at `2026-12-17T10:30:00+05:30`: no error; 6
    entries `ok`, equal to the entries of a check with an empty table; no result has 999. Also: no
    file of `src/chain-check.ts`, `src/jobs/chain-check.ts`, `src/anchors.ts`, `src/anchor-window.ts`
    and `src/anchor-summary.ts` has the text `audit_anchor_run`.
  - `TC-R1-65-16 no job deletes a run row`: runs at `R1`, `R2`, `R3` (18 rows); then
    `runAuditLink`, `runAuditChainCheck` and `runAuditDailyCopy` 1 time each; the 18 rows have the
    same values. No file of `packages/audit/src` and `apps/worker/src` has `delete from` or
    `truncate` with `audit_anchor_run`.
  - In `anchor-run.seam.test.ts`: `TC-R1-65-08 (invalid) a body that anchorBytes refuses records
anchor_invalid` (mock `../src/anchors.js` as `anchor-job.seam.test.ts` does): the read tables
    get `not_put`, `anchor_invalid`; the run throws the `AuditJobError`.
- [ ] **Step 3: Change the existing tests** TC-R1-41-08, TC-R1-41-09 (stopped store) and
      TC-R1-41-17 in `anchor-job.test.ts` to the new text of "Changed existing tests".
- [ ] **Step 4: Run** `pnpm --filter @prb/audit exec vitest run test/anchor-run.test.ts
test/anchor-run.seam.test.ts test/anchor-job.test.ts`. Expected: FAIL, `audit_anchor_run` has
      0 rows (and the import of `recordAnchorRun` fails in the seam test).
- [ ] **Step 5: Commit** `test(red): TC-R1-65-01 to 11, 13 to 16; changed TC-R1-41-08, 09, 17`.
- [ ] **Step 6: Write the code** of `jobs/anchor-run.ts` and the 4 steps in `jobs/anchor.ts`.
      Export `recordAnchorRun` and the 3 types from `index.ts`. Update the header comment of
      `jobs/anchor.ts` (decision D3 of R1-41 is replaced by the owner answer Q3 of 2026-12-14).
- [ ] **Step 7: Run** the 3 files (PASS), then `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/worker exec vitest run test/audit-anchor.test.ts` (PASS). If another
      R1-41 test fails for the new rows or the new line, change it and add it to the list.
- [ ] **Step 8: Commit** `feat(audit): the anchor job records each run in audit_anchor_run (R1-65)`.

---

### Task 3: The chain status answer (R1-65, and `firstCheckedSeq` of R1-43)

**Files:**

- Create: `packages/audit/src/read/anchor-runs.ts`
- Modify: `packages/audit/src/read/chain-status.ts`, `packages/audit/src/index.ts`,
  `apps/api/src/audit-view/audit-view.service.ts`
- Create: `packages/audit/test/read-anchor-runs.test.ts`,
  `apps/api/test/audit-view-anchor-runs.test.ts`
- Modify: `packages/audit/test/read-chain-status.unit.test.ts`,
  `apps/api/test/audit-view-world.ts` (new helper `seedRuns`, and `firstCheckedSeq` in `SeedCheck`),
  `apps/api/test/audit-view-chains.test.ts`

**Interfaces:**

```ts
// read/anchor-runs.ts
export type AuditChainRunStatus = 'anchored' | 'skipped' | 'unavailable' | 'failed' | 'not_put';
export interface AuditAnchorRunLast {
  databaseName: string;
  tableName: string;
  lastAnchorAt: string | null; // run_at of the newest anchored row; 3 decimals, Z
  lastRunStatus: AuditChainRunStatus | null; // status of the newest row of the chain
}
export function lastAnchorRunsQuery(chains: readonly { database: string; table: string }[]);
export async function readLastAnchorRuns(
  central: Kysely<unknown>,
  chains: readonly { database: string; table: string }[],
): Promise<AuditAnchorRunLast[]>;

// read/chain-status.ts
export const ANCHOR_STALE_MS = 2 * 60 * 60 * 1000;
export interface AuditChainCheck {
  /* as now */ firstCheckedSeq: string | null;
}
export interface AuditChainEntry {
  database: string;
  driveCode: string | null;
  table: string;
  lastAnchorAt: string | null;
  anchorState: 'not_recorded' | 'recent' | 'stale';
  lastRunStatus: AuditChainRunStatus | null;
  lastCheck: Omit<AuditChainCheck, 'databaseName' | 'tableName'> | null;
}
export interface AuditChainStatus {
  anchorSource: 'run_table';
  chains: AuditChainEntry[];
}
// The chains of the answer, in its order: the ready databases, then the other check rows.
export function auditChainKeys(
  databases: AuditReadDatabase[],
  checks: AuditChainCheck[],
): { database: string; table: string }[];
export function buildChainStatus(
  databases: AuditReadDatabase[],
  checks: AuditChainCheck[],
  runs: AuditAnchorRunLast[],
  readAt: Date,
): AuditChainStatus;
```

The statement of `lastAnchorRunsQuery` (1 statement; the 2 arrays are parameters):

```sql
select c.database_name as "databaseName", c.table_name as "tableName",
  pg_catalog.to_char(a.run_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    as "lastAnchorAt",
  l.status as "lastRunStatus"
from pg_catalog.unnest(${databases}::text[], ${tables}::text[]) as c(database_name, table_name)
left join lateral (select r.run_at from public.audit_anchor_run r
    where r.database_name = c.database_name and r.table_name = c.table_name
      and r.status = 'anchored'
    order by r.run_at desc, r.id desc limit 1) a on true
left join lateral (select r.status from public.audit_anchor_run r
    where r.database_name = c.database_name and r.table_name = c.table_name
    order by r.run_at desc, r.id desc limit 1) l on true
```

`readLastChainChecks` also selects `first_checked_seq::text as "firstCheckedSeq"`. `anchorState`:
`not_recorded` when `lastAnchorAt` is null; `stale` when `readAt.getTime() −
Date.parse(lastAnchorAt) > ANCHOR_STALE_MS`; else `recent`. In `AuditViewService.chains`: after
`readLastChainChecks`, call `readLastAnchorRuns(central, auditChainKeys(ready, checks))`, then
`buildChainStatus(ready, checks, runs, this.runtime.now())`. The permission marker, the 400 rule
and the read event `audit.chain_status_read` do not change.

- [ ] **Step 1: Write the failing tests.**
  - `read-chain-status.unit.test.ts`:
    `TC-R1-65-17 the status has the last anchor time, the state and the last run status of each
chain`: `buildChainStatus` with `prb_central` and `prb_drive_kpsi26`, no checks, read time
    `2026-12-17T05:00:00.000Z` and the 4 values of the test case: `anchorSource` `'run_table'`;
    the 4 entries of the test case (`recent`/`anchored`; `not_recorded`/null;
    `not_recorded`/`failed`; `recent`/`anchored`).
    `TC-R1-65-18 stale is more than 2 hours`: `lastAnchorAt` `2026-12-17T04:35:00.000Z` and the read
    times (a) `04:35:00.000Z` `recent`, (b) `06:35:00.000Z` `recent`, (c) `06:35:00.001Z` `stale`,
    (d) `04:34:59.999Z` `recent`; `ANCHOR_STALE_MS` is `7200000`.
    Update the tests that exist to the new arguments.
  - `read-anchor-runs.test.ts` (audit world, `seedRun`):
    `TC-R1-65-17 (read) the newest anchored row and the newest row of each chain`: the 4 seeds of
    TC-R1-65-17 give (`04:35:00.000Z`, `anchored`), (null, null), (null, `failed`),
    (`04:35:00.000Z`, `anchored`).
    `TC-R1-65-18 (read) a run_failed row belongs to no chain`: an `anchored` row at `R1` and a newer
    `run_failed` row at `06:00:00.000Z`: `lastRunStatus` `anchored`; with `buildChainStatus` at
    `06:35:00.001Z` the state is `stale`.
  - `audit-view-anchor-runs.test.ts` (API world; `seedRuns` inserts as the superuser):
    `TC-R1-65-19 a later failed run does not hide the last anchor time`: seeds of the test case,
    clock `2026-12-17T07:00:00.000Z`, `SA1`: `200`; `lastAnchorAt` `2026-12-17T04:35:00.000Z`,
    `anchorState` `stale`, `lastRunStatus` `failed`.
    `TC-R1-65-20 the answer has the run values in the order of R1-28`: `PA1`: `200`,
    `anchorSource` `run_table`, the 6 chains in order, each `2026-12-17T04:35:00.000Z`, `recent`,
    `anchored`; no entry of `prb_drive_wbps26` or `prb_drive_old25`; the audit counts change by 1
    event `audit.chain_status_read` and 0 change rows; `audit_anchor_run` has no new row.
    `TC-R1-65-21 a caller without audit.read gets no run value`: `PU1`: `403`
    `permission_not_allowed`, the body text has no `lastAnchorAt` and no `lastRunStatus`; no
    cookie: `401`; no `audit.chain_status_read` event.
    `TC-R1-65-22 an answer never mixes 2 runs`: the test opens 1 transaction with the 6 `anchored`
    rows of `R2`, sends 25 requests, commits, sends 25 requests: each is `200`, and its 6 chains all
    have `…04:35:00.000Z` or all have `…05:35:00.000Z`.
    `TC-R1-65-23 the read of the run rows uses an index`: 100,000 rows by 1 statement (16,667 hourly
    runs × 6 chains back from `R1`), `analyze`; `200` in less than 2 s, each `lastAnchorAt`
    `2026-12-17T04:35:00.000Z`; `EXPLAIN` of `lastAnchorRunsQuery(…)` has `Index` and no `Seq Scan
on audit_anchor_run`.
    `TC-R1-43-31 the answer has firstCheckedSeq of the newest check of each chain`: 3 check rows
    (`first_checked_seq` 1, 90, null): `super_admin` and `prb_admin` get `200` with
    `lastCheck.firstCheckedSeq` `'1'`, `'90'`, `null` and 1 `audit.chain_status_read` event for
    each read; `prb_user` gets `403` `permission_not_allowed`, no chain in the body and no event; no
    session gets `401`.
  - Change TC-R1-28-57, 58, 59, 61 in `audit-view-chains.test.ts` as in "Changed existing tests".
- [ ] **Step 2: Run** `pnpm --filter @prb/audit exec vitest run test/read-chain-status.unit.test.ts
test/read-anchor-runs.test.ts` and `pnpm --filter @prb/api exec vitest run
test/audit-view-anchor-runs.test.ts test/audit-view-chains.test.ts`. Expected: FAIL
      (`readLastAnchorRuns` is not exported; `anchorSource` is `'none'`).
- [ ] **Step 3: Commit** `test(red): TC-R1-65-17 to 23, TC-R1-43-31; changed TC-R1-28-57, 58, 59, 61`.
- [ ] **Step 4: Write the code** (the interfaces above). Export `ANCHOR_STALE_MS`, `auditChainKeys`,
      `lastAnchorRunsQuery`, `readLastAnchorRuns` and the new types from `index.ts`.
- [ ] **Step 5: Run** the 4 files (PASS), then `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/api test` (PASS).
- [ ] **Step 6: Commit** `feat(audit-view): last anchor time and first checked seq in the chain status (R1-65, R1-43)`.

---

### Task 4: The console page and the texts

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`,
  `packages/ui/test/support/i18n-later.ts` (new `R1_65_KEYS`), the earlier `i18n-r1-*.test.ts` hash
  filters
- Create: `packages/ui/test/i18n-r1-65.test.ts`
- Modify: `apps/console/lib/admin-api.server.ts` (`AuditChainAnswer`),
  `apps/console/components/audit/AuditChainTable.tsx`, `apps/console/app/audit-log/chains/page.tsx`
  (comment only), `apps/console/test/audit-components.test.tsx`,
  `apps/console/test/audit-api.test.ts`, `apps/console/e2e/admin/audit-world.ts` (new `seedRuns`;
  `firstCheckedSeq` in `SeedCheck`)
- Create: `apps/console/e2e/admin/audit-anchor.spec.ts`

**Interfaces:**

New keys (add at the end of each file; no key that exists changes):

| Key                            | English                                  | Bengali (draft; list it in the PR body)     |
| ------------------------------ | ---------------------------------------- | ------------------------------------------- |
| `console.audit.anchorLate`     | `Late: no anchor for more than 2 hours`  | `দেরি: ২ ঘণ্টার বেশি সময় কোনো অ্যাঙ্কর নেই`    |
| `console.audit.rowsNotChecked` | `Rows before seq {seq} were not checked` | `ক্রম {seq}-এর আগের সারিগুলি পরীক্ষা করা হয়নি` |

`AuditChainAnswer` gets the shape of `AuditChainStatus` of Task 3. In `AuditChainTable`:

- cell "Last anchor": `not_recorded` -> `AUDIT_TEXT.notRecorded`; `recent` ->
  `formatIst(chain.lastAnchorAt)`; `stale` -> the time, then in a second element the text
  `t('en', 'console.audit.anchorLate')` (a word, not only a colour).
- cell "Last check": the time as now; when `lastCheck.firstCheckedSeq` is not null and
  `BigInt(firstCheckedSeq) > 1n`, a second element with
  `t('en', 'console.audit.rowsNotChecked', { seq: firstCheckedSeq })`.

- [ ] **Step 1: Write the failing tests.**
  - `i18n-r1-65.test.ts`: `TC-R1-65-24 the 2 new keys are in en.json and bn.json, and no other key
or value changes`: `R1_65_KEYS` is the 2 keys; the English values are the texts above; each
    Bengali value is not empty, is not the English value, has a Bengali letter and is NFC;
    `checkTranslations(en, bn)` is `[]`; the SHA-256 of the other entries is the value of `main`
    (pattern of `i18n-r1-68.test.ts`, with the later key lists left out).
    `TC-R1-43-32 (text) the Bengali draft of the not-checked text has the seq`:
    `t('bn', 'console.audit.rowsNotChecked', { seq: '90' })` contains `90`, matches `/[ঀ-৿]/` and
    does not contain `Rows` or `console.audit`.
  - `audit-components.test.tsx`: `TC-R1-65-25 the last anchor cell shows the IST time, the late
warning and "Not recorded"`: the 4 chains of the test case give (a) `17 Dec 2026, 10:05:00 IST`
    with no warning, (b) the same time and `Late: no anchor for more than 2 hours`, (c) `Not
recorded`, (d) `16 Dec 2026, 23:59:59 IST`; `Not recorded` is in the HTML 1 time; the warning 1
    time. `TC-R1-43-32 (table) a check that started above seq 1 shows the not-checked text`:
    `firstCheckedSeq` `'90'` gives `Rows before seq 90 were not checked`; `'1'` and null give no
    such text. Update the R1-28 support test to the new type.
  - `audit-anchor.spec.ts` (e2e, clock of M `2026-12-17T05:00:00.000Z`):
    `TC-R1-65-26 the chain page shows the last anchor time`: `seedRuns` for the 6 chains at `R1`,
    plus a ready drive with no run row: 6 rows show `17 Dec 2026, 10:05:00 IST` with no warning; the
    2 rows of the new drive show `Not recorded`; `axe` gives 0 violations; the console log has no
    error.
    `TC-R1-65-21 (console) a staff member without audit.read gets the 403 page`: `PU1` opens
    `/audit-log/chains`: status `403`, the text "You do not have access to this page", no time of a
    run in the page.
    `TC-R1-43-32 the chain page shows the rows that were not checked`: the check rows of
    TC-R1-43-31; `prb_admin` sees `Rows before seq 90 were not checked` in the row of that chain
    only; `prb_user` gets the 403 page with no chain data.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui exec vitest run test/i18n-r1-65.test.ts`,
      `pnpm --filter @prb/console exec vitest run test/audit-components.test.tsx`,
      `pnpm --filter @prb/console test:e2e -- audit-anchor`. Expected: FAIL (the keys do not exist;
      the cell shows "Not recorded").
- [ ] **Step 3: Commit** `test(red): TC-R1-65-21 (console), 24, 25, 26, TC-R1-43-32`.
- [ ] **Step 4: Write the code:** the 2 keys, `R1_65_KEYS`, the filters of the earlier hash tests,
      the answer type and the 2 cells. Update the header comments of `AuditChainTable.tsx` and
      `page.tsx`.
- [ ] **Step 5: Run** the 3 commands (PASS), then `pnpm --filter @prb/ui test`,
      `pnpm --filter @prb/console test` and the e2e file of TC-R1-28-80 (PASS).
- [ ] **Step 6: Commit** `feat(console): last anchor time, late warning and not-checked text on the chain page (R1-65, R1-43)`.

---

### Task 5: Window days, summary format and the setting (units)

**Files:**

- Create: `packages/audit/src/anchor-summary.ts`, `packages/audit/src/anchor-window.ts` (only
  `anchorWindow` in this task)
- Modify: `packages/audit/src/anchors.ts` (export `DATABASE_NAME`; new `anchorPrefixOfDay`),
  `packages/audit/src/config.ts`, `packages/audit/src/index.ts`
- Create: `packages/audit/test/anchor-window.unit.test.ts`,
  `packages/audit/test/anchor-summary.unit.test.ts`, `packages/audit/test/config.unit.test.ts`
- Modify: `apps/worker/test/config.test.ts` (TC-R1-03-80: `checkWindowDays: 7`)

**Interfaces:**

```ts
// anchors.ts
export const DATABASE_NAME = /^[a-z0-9_]{1,63}$/;
export function anchorPrefixOfDay(day: string): string; // 'audit-anchor/YYYY/MM/DD/'

// anchor-window.ts
export const MAX_WINDOW_DAYS = 366;
export interface AnchorWindow {
  windowDays: number;
  anchorDays: string[]; // 'YYYY-MM-DD', oldest first: windowDays + 1 days
  anchorPrefixes: string[]; // anchorPrefixOfDay of each anchor day
  startDay: string; // the day before the first anchor day
  copyDays: string[]; // startDay, then the anchor days
}
// RangeError for a windowDays that is not an integer from 1 to MAX_WINDOW_DAYS.
export function anchorWindow(readAt: Date, windowDays: number): AnchorWindow;

// anchor-summary.ts
export const SUMMARY_PREFIX = 'audit-anchor-day/';
export interface SummaryPoint {
  database: string;
  table: AuditTable;
  seq: bigint;
  hash: string;
}
export interface AnchorSummary {
  day: string;
  anchors: SummaryPoint[];
  objectCount: number;
}
export function summaryPrefix(day: string): string; // 'audit-anchor-day/YYYY/MM/DD/'
export function summaryKey(day: string, nonce: string): string; // TypeError: bad day or nonce
export function isSummaryKey(key: string): boolean;
// Canonical JSON with the fields anchors, day, objectCount. The anchors are sorted by database,
// then table (byte order). AuditJobError('anchor_database_invalid') or ('anchor_too_large').
export function summaryBytes(
  day: string,
  points: readonly SummaryPoint[],
  objectCount: number,
): Buffer;
// Null when the object cannot be read: the key is not a summary key, not UTF-8, not a JSON
// object, other fields, day is not the day of the key, objectCount is not an integer JSON number
// from 1 to 9999999, a point with other fields, a bad database, table, seq (seqOf) or hash
// (SHA256_HEX), or 2 points of 1 database and table. It never throws.
export function readSummaryObject(key: string, bytes: Uint8Array): AnchorSummary | null;

// config.ts
export interface AuditJobsConfig {
  /* as now */ checkWindowDays: number;
} // default 7
// schema, after AUDIT_UNLINKED_MAX_AGE_MINUTES:
//   AUDIT_CHECK_WINDOW_DAYS: wholeNumber(1, 366).optional(),
```

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-43-01 the window has W + 1 anchor day prefixes and 1 start day`: the 6 calls of the test
    case give: (a) 8 prefixes `audit-anchor/2026/12/10/` to `audit-anchor/2026/12/17/`, start day
    `2026-12-09`; (b) `…/12/09/` to `…/12/16/`, `2026-12-08`; (c) as (a); (d)
    `audit-anchor/2026/12/27/` to `audit-anchor/2027/01/03/`, `2026-12-26`; (e) 367 prefixes from
    `audit-anchor/2027/03/01/` to `audit-anchor/2028/03/01/`, with `audit-anchor/2028/02/29/`,
    start day `2027-02-28`; (f) 2 prefixes, `2026-12-15`. No prefix is `audit-anchor/`. `copyDays`
    of (a) is `2026-12-09` to `2026-12-17`. `anchorWindow(at, 0)`, `367` and `1.5` throw
    `RangeError`.
  - `TC-R1-43-02 the summary key and bytes, and the reader`: (a) `summaryKey('2026-12-07', n)` is
    `audit-anchor-day/2026/12/07/<n>.json`; a nonce of 31 characters throws `TypeError`; the key
    does not start with `audit-anchor/` or `audit/`; `isAnchorKey(key)` is false. (b) 2 calls of
    `summaryBytes` give equal bytes; the top-level keys are exactly `anchors`, `day`,
    `objectCount`; the order is `prb_central`, then `prb_drive_drive_a`; the text has
    `"seq":9223372036854775807`. (c) `readSummaryObject` gives the day, `objectCount` 24, and both
    points with a bigint seq. (d) each bad input of the test case gives null and does not throw.
  - `TC-R1-43-03 AUDIT_CHECK_WINDOW_DAYS is a whole number from 1 to 366, default 7`: not set ->
    `checkWindowDays` 7; `1` -> 1; `366` -> 366; `0`, `367`, the empty text, `7.5`, `-1`, ` 7`,
    `seven`, `99999999` -> `ConfigError` with `variables` `['AUDIT_CHECK_WINDOW_DAYS']`; with
    `AUDIT_RETENTION_DAYS` `0` too -> `['AUDIT_RETENTION_DAYS', 'AUDIT_CHECK_WINDOW_DAYS']`;
    `String(error)` and `JSON.stringify(error)` hold no bad value and not `s3-Test-Key7`.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit exec vitest run test/anchor-window.unit.test.ts
test/anchor-summary.unit.test.ts test/config.unit.test.ts`. Expected: FAIL (modules not
      found; `checkWindowDays` is undefined).
- [ ] **Step 3: Commit** `test(red): TC-R1-43-01, 02, 03`.
- [ ] **Step 4: Write the code.** Use `istDay`, `addDays` of `days.ts`, `canonicalJson`,
      `JsonNumber`, `decode`, `jsonObject`, `seqOf`, `SHA256_HEX`. Export the new names from
      `index.ts`. Change TC-R1-03-80 in the worker config test.
- [ ] **Step 5: Run** the 3 files (PASS), then `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/worker exec vitest run test/config.test.ts` (PASS).
- [ ] **Step 6: Commit** `feat(audit): anchor window, daily summary format and AUDIT_CHECK_WINDOW_DAYS (R1-43)`.

---

### Task 6: The anchor job writes the daily summary

**Files:**

- Create: `packages/audit/src/jobs/anchor-day.ts`
- Modify: `packages/audit/src/jobs/anchor.ts`
- Create: `packages/audit/test/anchor-day.test.ts`

**Interfaces:**

```ts
// jobs/anchor-day.ts
export type DaySummaryResult = 'too_early' | 'exists' | 'no_anchors' | 'written';
// The summary of the IST day before `now`. A storage error is thrown (marked with storage()).
export async function writeDaySummary(
  store: AuditStore,
  now: Date,
  retentionDays: number,
): Promise<DaySummaryResult>;
```

Steps of `writeDaySummary`:

1. `istClock(now).slice(11, 13) < '01'` -> `too_early` (no call of the store).
2. `day = addDays(istDay(now), -1)`. `listOldest(summaryPrefix(day))` has 1 or more keys -> `exists`.
3. `keys = listOldest(anchorPrefixOfDay(day))`. No key -> `no_anchors`. `objectCount = keys.length`
   (also a key that cannot be read).
4. Read the oldest version of each key that `isAnchorKey` accepts and that is `MAX_ANCHOR_BYTES` or
   less, 8 at a time, with `readAnchorObject`. For each database and table keep the `point` anchor
   with the highest seq (same seq: the first key in byte order). Empty and bad anchors give no point.
5. `put(summaryKey(day, randomBytes(16).toString('hex')), summaryBytes(day, points, objectCount),
anchorRetainUntil(now, retentionDays))` -> `written`.

In `runAuditAnchor`, after the run rows are recorded and before the info line:

```ts
try {
  await writeDaySummary(deps.store, now, deps.retentionDays);
} catch (error) {
  deps.logger.error(
    { event: 'audit_anchor_day_failed', ...errorFields(error) },
    'audit anchor day failed',
  );
}
```

The summary writes no database row and no run row.

- [ ] **Step 1: Write the failing tests** in `anchor-day.test.ts` (real bucket, `stateK`,
      `runAnchor`; a helper `summaryObjects(root, bucket)` reads each version under
      `audit-anchor-day/` with its retention and SSE, as `anchorObjects`).
  - `TC-R1-43-04 a run after 01:00 IST puts 1 summary of the day before`: run at
    `2026-12-08T01:05:00+05:30`: exactly 1 key `audit-anchor-day/2026/12/07/<32 hex>.json`, 1
    version, mode `COMPLIANCE`, retain-until `2036-12-05T18:30:00.000Z`, SSE `AES256`; `day`
    `2026-12-07`, `objectCount` 2, 6 anchors in the order of D10, `DA` seq `40`, the others `5`,
    each a true anchor (`expectTrueAnchors`); the run puts its anchor under
    `audit-anchor/2026/12/08/01/`; 6 `anchored` entries; no row of a drive database changes, and
    `prb_central` gets only 6 `audit_anchor_run` rows, 1 `audit_event` and 6 `audit_change` rows; no
    error line.
  - `TC-R1-43-04 (early) a run before 01:00 IST puts no summary`: run at
    `2026-12-08T00:05:00+05:30` with a store that counts `listOldest`: no key under
    `audit-anchor-day/`; no `listOldest` call.
  - `TC-R1-43-05 a retry and the next hours put no second summary`: (a) `01:05` again and (b)
    `02:05`: no new summary key, 1 version, the same bytes; (c) `2026-12-09T01:05:00+05:30`: 1 new
    key of `2026-12-08` with `objectCount` 3, `DA` seq `40`, the others `5`; no key has 2 versions.
  - `TC-R1-43-06 empty and bad anchors are left out, and a day with no anchor gets no summary`: (a)
    a second new bucket, run at `2026-12-07T10:05:00+05:30`: no summary key; (b) first bucket, run
    at `2026-12-08T01:05:00+05:30`: `objectCount` 4; `prb_central`/`audit_event` seq `5`; `DA` seq
    `99` with 64 times `a`; the bytes have no `null`.
  - `TC-R1-43-07 2 runs at the same time`: `Promise.all` of 2 runs at `01:05`: no error; 1 or 2
    summary keys, each with 1 version; 2 keys have equal `day`, `anchors`, `objectCount`; 2 anchor
    objects at 2 keys.
  - `TC-R1-43-08 a failed summary put does not fail the run`: the first put under
    `audit-anchor-day/` fails with `SlowDown`: the run returns 6 `anchored` entries; its anchor
    object is there; no summary key; exactly 1 error line `{ event: 'audit_anchor_day_failed',
errorName: 'SlowDown', errorCode: 'SlowDown' }`; then the info line. Run at `02:05`: exactly 1
    summary with `objectCount` 2.
- [ ] **Step 2: Run** `pnpm --filter @prb/audit exec vitest run test/anchor-day.test.ts`. Expected:
      FAIL (no key under `audit-anchor-day/`).
- [ ] **Step 3: Commit** `test(red): TC-R1-43-04 to 08`.
- [ ] **Step 4: Write the code.** Update the header comment of `jobs/anchor.ts` (the job now lists 2
      prefixes after the put; it still does not read the store before the put).
- [ ] **Step 5: Run** the file (PASS), then `pnpm --filter @prb/audit test` and
      `pnpm --filter @prb/worker exec vitest run test/audit-anchor.test.ts` (PASS).
- [ ] **Step 6: Commit** `feat(audit): the anchor job writes a daily summary object (R1-43)`.

---

### Task 7: The windowed chain check

**Files:**

- Modify: `packages/audit/src/anchors.ts`, `packages/audit/src/anchor-window.ts`,
  `packages/audit/src/chain-check.ts`, `packages/audit/src/jobs/chain-check.ts`,
  `packages/audit/src/index.ts`
- Create: `packages/audit/test/support/memory-store.ts`,
  `packages/audit/test/support/window-world.ts`, `packages/audit/test/window-check.test.ts`,
  `packages/audit/test/window-check-store.test.ts`, `packages/audit/test/window-source.unit.test.ts`

**Interfaces:**

```ts
// anchors.ts
export interface AnchorStart {
  seq: bigint;
  hashes: ReadonlySet<string>;
}
export interface AnchorSet {
  /* as now, plus 2 optional members; a set of readAnchors has neither */
  window?: AnchorWindow;
  startFor?(database: string, table: AuditTable): AnchorStart | null;
}
// The body of readAnchors from the keys on: reads the objects and builds the set. `more` adds
// the problems and start points of the summaries (key: `${database}/${table}`).
export async function buildAnchorSet(
  store: AuditStore,
  keys: readonly AuditStoreKey[],
  readAt: Date,
  more?: {
    window: AnchorWindow;
    unreadable: number; // summaries that cannot be read
    bad: ReadonlyMap<string, readonly bigint[]>; // anchor_mismatch seqs of the summaries
    starts: ReadonlyMap<string, AnchorStart>; // rule (a)
  },
): Promise<AnchorSet>;
// readAnchors(store, readAt) keeps its signature and result: 1 listOldest(ANCHOR_PREFIX), then
// buildAnchorSet(store, keys, readAt).

// anchor-window.ts
// Lists each anchor day prefix of the window (1 listOldest for each, in day order), lists
// summaryPrefix(startDay) 1 time, reads each summary (D12), and builds the set. startFor: rule (a),
// else rule (b) (the lowest seq of `points` of the table with its hashes), else null.
export async function readWindowAnchors(
  store: AuditStore,
  readAt: Date,
  windowDays: number,
): Promise<AnchorSet>;

// chain-check.ts
export interface ChainCheckResult {
  /* as now */ firstCheckedSeq?: number | null;
}
export interface ChainCheckOptions {
  /* as now */ windowDays?: number;
}

// jobs/chain-check.ts
export type AuditChainCheckDeps = AuditJobDeps & {
  unlinkedMaxAgeMinutes: number;
  store?: AuditStore;
  windowDays?: number; // with a store: the windowed check. None: the R1-41 check.
};
```

Rules of the code (see D11 to D15):

- `checkAll` of the job: with `store` and `windowDays`, the anchors are
  `readWindowAnchors(store, readAt, windowDays)`; else as now. `checkAuditChain` is windowed when
  the set that it uses has `window` (a set of the job, or its own `readWindowAnchors` when
  `options.windowDays` and `options.store` are given and `options.anchors` is not). `windowDays`
  without a store has no effect.
- `readManifests(store, database, table, copyDays?)`: with `copyDays`, 1 `listOldest` for each day
  with the prefix `` `${copyPrefix(database, table)}${day.replaceAll('-', '/')}.` `` (it gives the
  manifest and the data object of that day); the rules for each key do not change.
- `walkChain(db, table, walk, start?)`: without `start` as now. With `start` and `start.seq` > 1:
  the first page is `readLinkedRows(db, table, start.seq − 1n, PAGE_ROWS)` and the expected first
  seq is `start.seq`; an empty first page is `missing_row` at `start.seq`. For the start row:
  `hash_mismatch`, then `anchor_mismatch` when `start.hashes.size !== 1` or it does not have the
  computed hash. With `start.seq` = 1: the walk of R1-41, plus the `anchor_mismatch` compare of row
  1. The seq is always a parameter of the fixed statements of `rows.ts`.
- `Walk` gets `firstCheckedSeq: bigint | null`: `start.seq` with a start; else 1 after the first
  page gave a row; else null. `result()` adds `firstCheckedSeq` only in a windowed check.
- Coverage in a windowed check: 1 new fixed statement for each table, `min(t.seq)` with `t.seq >
${after}::bigint and t.linked_at >= ${from}::timestamptz and t.linked_at < ${before}::timestamptz`;
  `after` is the higher of the highest `lastSeq` of the manifests and the start seq (0 when none);
  `from` is `endOfIstDay(addDays(window.startDay, -1))`; `before` is `coverageStart(checkTime)` as
  now.
- `compareAnchors`, `anchorTimes`, `expectedLastSeq`, step 4 and `orphanEntries` do not change:
  they get the anchors of the window.
- `writeResults` of the job adds the column `first_checked_seq` with the parameter
  `${entry.firstCheckedSeq ?? null}`.

- [ ] **Step 1: Write the support files.**
  - `memory-store.ts`: `memoryStore()` gives an `AuditStore` `M` plus `putAt(key, bytes,
lastModified)`, `calls: { op: 'listOldest' | 'getVersion' | 'put'; name: string }[]` and
    `resetCalls()`. `put` adds a version; `listOldest(prefix)` gives the keys in byte order with the
    oldest version (lowest `lastModified`); nothing removes a version; `assertWriteOnce` passes.
  - `window-world.ts`: `stateW(world, M)` (the 5 steps of state `W`: rows with `seedRange`, the
    copies with `runAuditDailyCopy` and `M` at 01:00 IST of each next day, the 17 anchor objects
    with `anchorBytes`/`anchorKey` and `putAt`, the 16 summaries with `summaryBytes`/`summaryKey`
    and `putAt` at 00:10 IST of the next day), `stateH(world, M, n)` (TC-R1-43-20),
    `runWindowCheck(world, store, at, windowDays = 7)`, `runFullCheck(world, store, at)`, the
    constants `R` and `DA`.
- [ ] **Step 2: Write the failing tests** in `window-check.test.ts` (store `M`). Each "other 5
      entries are `ok`" of the test cases is an assertion.
  - `TC-R1-43-10 a windowed check of true chains is ok and starts at the summary point`: 6 entries
    `ok`; `DA` `firstCheckedSeq: 90`, `checkedRows: 81`, `lastSeq: 170`; the other 5
    `firstCheckedSeq: 5`, `checkedRows: 1`, `lastSeq: 5`; 6 new `audit_chain_check` rows with
    `first_checked_seq` 90 or 5 and `checked_rows` 81 or 1; 1 `audit_change` `INSERT` row for each,
    `actor_id` `audit-chain-check`, `actor_role` `system`; the info line has `ok: 6`.
  - `TC-R1-43-11 a changed row inside the window is found` (4 parts, `it.each`): (a)
    `hash_mismatch` at 125, `firstCheckedSeq: 90`, `checkedRows: 35`, `lastSeq: 124`; (b)
    `copy_mismatch` at 125, `checkedRows: 81`; (c) `anchor_mismatch` at 90, `checkedRows: 0`,
    `lastSeq: null`; (d) `anchor_mismatch` at 170. Each: 1 `audit_chain_broken` line whose keys are
    `event`, `database`, `table`, `seq`, `reason`; 1 check row with `first_checked_seq` 90.
  - `TC-R1-43-12 rows below the start seq are not checked`: windowed (a) seq 50 and (b) seq 89:
    `ok`, `firstCheckedSeq: 90`, `checkedRows: 81`; (c) seq 90: `hash_mismatch` at 90,
    `checkedRows: 0`. Full check: `hash_mismatch` at 50 with `checkedRows: 49`, at 89, at 90; the
    full result has no property `firstCheckedSeq`.
  - `TC-R1-43-13 without a start summary the walk starts at the lowest anchor of the window`: `DA`
    `firstCheckedSeq: 100`, `checkedRows: 71`, `lastSeq: 170`; the others 5 and 1; `M.calls` has
    exactly 1 `listOldest` under `audit-anchor-day/` (`audit-anchor-day/2026/12/09/`) and no
    `getVersion` under `audit-anchor-day/`.
  - `TC-R1-43-14 a new chain is walked from seq 1, and an empty table has no first seq`: `drive_n`
    `audit_event`: `ok`, `firstCheckedSeq: 1`, `checkedRows: 3`, `lastSeq: 3`; `audit_change`:
    `ok`, `firstCheckedSeq: null`, `checkedRows: 0`; check rows with `first_checked_seq` 1 and
    null; the 6 entries of state `W` as TC-R1-43-10.
  - `TC-R1-43-15 the start row is compared with the start point`: (a) `anchor_mismatch` at 90,
    `firstCheckedSeq: 90`, `checkedRows: 0`, `lastSeq: null`; (b) `missing_row` at 90; (c)
    `hash_mismatch` at 90; (d) `prev_hash_mismatch` at 91, `checkedRows: 1`.
  - `TC-R1-43-16 a summary that was put before the end of its day is anchor_mismatch`: (a)
    `LastModified` `2026-12-09T23:59:59.999+05:30`: 6 entries `anchor_mismatch`, `firstBrokenSeq`
    90 for `DA` and 5 for the others; (b) `2026-12-10T00:00:00.000+05:30`: 6 `ok`.
  - `TC-R1-43-17 2 summaries of 1 day`: (a) a second summary with `DA` seq 88: `anchor_mismatch` at
    88; (b) the same 6 points: 6 `ok`, `DA` `firstCheckedSeq: 90`.
  - `TC-R1-43-18 a summary that cannot be read is anchor_mismatch without a seq`: (a) to (d): 6
    entries `anchor_mismatch`, `firstBrokenSeq: null`, no throw; (e) exactly `MAX_ANCHOR_BYTES`: 6
    `ok`.
  - `TC-R1-43-19 an anchor key of a day before the window is not read`: (a) key day `2026/12/09`:
    6 `ok`; no `listOldest` of `audit-anchor/` or of a day prefix before
    `audit-anchor/2026/12/10/`; no `getVersion` of a key under `audit-anchor/` of a day before
    `2026-12-10`; (b) key day `2026/12/10`: 6 entries `anchor_mismatch`, `firstBrokenSeq: null`.
  - `TC-R1-43-20 the number of store calls does not grow with the history`: in `H(10)` and
    `H(60)`: 6 `ok` with `checkedRows: 180`; `firstCheckedSeq` 48 and 1248; `lastSeq` 227 and 1427;
    exactly 8 `listOldest` under `audit-anchor/`, 1 under `audit-anchor-day/`, 179 `getVersion` of
    anchor keys, 1 of a summary key; the count of each kind of call (by `op` and first path part)
    is equal in the 2 worlds; no call has a day before `2026-12-09`. Timeout 300 s.
  - `TC-R1-43-21 the 2-hour rule uses the anchors of the window days`: `W` = 1: (a)
    `2026-12-17T00:30:00+05:30`: 6 `ok`, `DA` `firstCheckedSeq: 150`, `checkedRows: 21`, `lastSeq:
170`; (b) `01:06:00`: 6 entries `anchor_missing`, `firstBrokenSeq: null`.
  - `TC-R1-43-22 the orphan rule and the empty-anchor rule use the anchors of the window`: (a)
    windowed: 4 entries `ok` and no `anchor_orphan`; full: 1 more entry `prb_drive_drive_b` /
    `audit_event` `anchor_orphan`; (b) ghost at `2026-12-05`: 6 `ok`, no ghost entry; at
    `2026-12-12`: 6 `ok` and 1 `anchor_orphan` entry of `prb_drive_drive_ghost` / `audit_change`;
    (c) empty anchor of `DA` at `2026-12-05`: 6 `ok`; at `2026-12-12`: `anchor_mismatch`,
    `firstBrokenSeq: 1`.
  - `TC-R1-43-23 only the copies of the copy days are compared`: (a) manifest of `2026-12-05` is
    `{`: windowed 6 `ok`; full: `copy_mismatch`, `firstBrokenSeq: null`; (b) manifest of
    `2026-12-12` is `{`: `copy_mismatch`, null; (c) no copy of `2026-12-13` to `2026-12-16`:
    `copy_mismatch` at 121.
  - `TC-R1-43-24 a check without the window is the R1-41 check`: full check on state `W`: 6 `ok`;
    `DA` `checkedRows: 170`, `lastSeq: 170`, no property `firstCheckedSeq`; the others
    `checkedRows: 5`; `M.calls` has exactly 1 `listOldest` of `audit-anchor/` and none under
    `audit-anchor-day/`; `checkAuditChain` for `DA` with `store: M`, `now` `R` gives the same values.
    The check rows have `first_checked_seq` null.
  - `TC-R1-43-27 a storage error of the summary read fails the run` (`(list)`, `(read)`): the first
    run throws; `isStorageError` is true; no new check row; the second run gives TC-R1-43-10.
  - `TC-R1-43-28 2 windowed checks at the same time`: both complete; 6 `ok` each with the values of
    TC-R1-43-10; 12 new check rows, each with its `audit_change` row; no error has SQLSTATE `40P01`
    or `40001`.
  - `TC-R1-43-29 no log line and no summary has a hash, a key or a row value`: the 6 kinds of runs
    of the test case (with the anchor job runs at `01:05`): no log line matches `/[0-9a-f]{64}/`, or
    has `audit-anchor/`, `audit-anchor-day/`, `audit/`, `postgres://` or `রহিম`; each
    `audit_chain_broken` line has only `event`, `database`, `table`, `seq`, `reason`; each summary
    has only `day`, `anchors` (each `database`, `table`, `seq`, `hash`) and `objectCount`. The test
    makes its own state (it passes with `-t TC-R1-43-29`).
- [ ] **Step 3: Write the failing tests** in `window-check-store.test.ts` (real bucket):
  - `TC-R1-43-09 no key can remove or change a summary, and the check reads its oldest version`:
    state `K`; anchor job at `2026-12-08T01:05:00+05:30`; `runAuditDailyCopy` at
    `2026-12-08T01:00:00+05:30`; anchor job at `2026-12-09T00:05:00+05:30`. With the worker keys,
    then the root keys: (1) delete the version and (2) put retention `GOVERNANCE` are refused with
    `AccessDenied`, and the first version keeps its bytes, mode and retain-until; after each of (1)
    to (4), `runWindowCheck` at `2026-12-09T00:30:00+05:30` with `W` = 1: 6 `ok`, `DA`
    `firstCheckedSeq: 40`, `checkedRows: 1`, `lastSeq: 40`; after (5): `DA` `anchor_mismatch`,
    `firstBrokenSeq: 38`.
  - `TC-R1-43-24 (bucket) a summary in the bucket does not change the R1-41 check`: state `K`,
    anchor job at `2026-12-08T01:05:00+05:30`, `runCheck` (no window) at
    `2026-12-08T01:30:00+05:30`: 6 `ok`.
- [ ] **Step 4: Write the failing test** in `window-source.unit.test.ts`:
      `TC-R1-43-30 the window code has no dynamic SQL, no delete and no setting that deletes`: the
      files `src/anchor-window.ts`, `src/anchor-summary.ts`, `src/chain-check.ts`,
      `src/jobs/chain-check.ts`, `src/jobs/anchor-day.ts`, `src/jobs/anchor-run.ts`,
      `src/read/anchor-runs.ts`, each file of `apps/worker/src` and the migration `0029` have none
      of `sql.raw`, `sql.id`, `sql.ref`, `sql.table`, `sql.lit`, `DeleteObject`, `DeleteObjects`,
      `PutObjectRetention`, `PutObjectLegalHold`, `BypassGovernanceRetention`, `delete from`,
      `truncate` (no case), and no template literal that puts `table` or `database` into SQL text;
      the keys of the schema of `config.ts` that start with `AUDIT_` are the 8 of `main` plus
      `AUDIT_CHECK_WINDOW_DAYS`. (Pattern: `anchor-source.unit.test.ts`, which must still pass.)
- [ ] **Step 5: Run** `pnpm --filter @prb/audit exec vitest run test/window-check.test.ts
test/window-check-store.test.ts test/window-source.unit.test.ts`. Expected: FAIL (`windowDays`
      is not a known option: the entries have no `firstCheckedSeq` and `checkedRows` is 170;
      `anchor-window.ts` has no `readWindowAnchors`).
- [ ] **Step 6: Commit** `test(red): TC-R1-43-09 to 24, 27 to 30`.
- [ ] **Step 7: Write the code** in this order: `buildAnchorSet` (move the body of `readAnchors`;
      run `anchor-check.test.ts`, it must pass without a change); `readWindowAnchors`;
      `readManifests` with `copyDays`; `walkChain` with `start`; the coverage statement; the result
      field; the job. Update the header comments of `chain-check.ts` and `jobs/chain-check.ts`.
      Export `anchorWindow`, `readWindowAnchors`, `buildAnchorSet` and the new types from `index.ts`.
- [ ] **Step 8: Run** the 3 files (PASS), then `pnpm --filter @prb/audit test` (PASS; coverage 80 %
      or more). `anchor-check.test.ts`, `anchor-job.seam.test.ts`, `anchor.unit.test.ts`,
      `chain-check*.test.ts` pass without a change.
- [ ] **Step 9: Commit** `feat(audit): windowed chain check with a daily summary start point (R1-43)`.

---

### Task 8: Worker, documents, roadmap

**Files:**

- Modify: `apps/worker/src/processors/audit.processor.ts`
- Create: `apps/worker/test/audit-window.test.ts`
- Modify: `README.md`, `.env.example`, `ROADMAP.md` (rows R1-65 and R1-43 only)

**Interfaces:**

In `createAuditProcessor`, `run` gets the job: `run(job.name, job.data)`. For
`AUDIT_JOBS.chainCheck`:

```ts
const full =
  typeof data === 'object' && data !== null && (data as { full?: unknown }).full === true;
return runAuditChainCheck({
  ...base,
  unlinkedMaxAgeMinutes: config.audit.unlinkedMaxAgeMinutes,
  store,
  ...(full ? {} : { windowDays: config.audit.checkWindowDays }),
});
```

- [ ] **Step 1: Write the failing test** in `audit-window.test.ts` (pattern:
      `audit-jobs.test.ts`; `WorkerOptions.store` = `M`, `WorkerOptions.now` = `R`, state `W` from
      a copy of the helpers of `window-world.ts` or an import of them through a test export):
      `TC-R1-43-25 the check job uses the window of the settings and writes first_checked_seq`:
      (a) no `AUDIT_CHECK_WINDOW_DAYS`: the row of `DA` has `first_checked_seq` 90, `checked_rows`
      81, `last_seq` 170; (b) `AUDIT_CHECK_WINDOW_DAYS` `3`: `first_checked_seq` 130,
      `checked_rows` 41; each new row has 1 `audit_change` `INSERT` row with `actor_id`
      `audit-chain-check`, `actor_role` `system`, and `new_row` has the key `first_checked_seq`;
      (c) a job with the data `{ full: true }`: `first_checked_seq` null, `checked_rows` 170.
- [ ] **Step 2: Run** `pnpm --filter @prb/worker exec vitest run test/audit-window.test.ts`.
      Expected: FAIL (`first_checked_seq` is null in (a) and (b)).
- [ ] **Step 3: Commit** `test(red): TC-R1-43-25`.
- [ ] **Step 4: Write the code** of the processor.
- [ ] **Step 5: Run** the file (PASS), then `pnpm --filter @prb/worker test` (PASS). A worker test
      that fails because the check is now windowed goes to the list of changed tests.
- [ ] **Step 6: Commit** `feat(worker): the chain check job uses AUDIT_CHECK_WINDOW_DAYS (R1-43)`.
- [ ] **Step 7: Documents (Docs gate).** In `README.md`: the jobs table (the anchor writes the run
      rows and the daily summary; the check is windowed); section "The anchors" (the table
      `audit_anchor_run` and its statuses and codes, "not evidence"; the summary object, its key and
      the 01:00 rule; the window rule, the start point, `firstCheckedSeq`, the copy days and the
      coverage rule; how an operator runs a full check: an `audit-chain-check` job with the data
      `{ "full": true }`); the settings (`AUDIT_CHECK_WINDOW_DAYS`, 1 to 366, default 7); the
      chain status section and the console page table (`anchorSource` `run_table`, `anchorState`,
      `lastRunStatus`, `firstCheckedSeq`, the 2 new texts); the retention rule of this plan as "not
      built". In `.env.example`: `# AUDIT_CHECK_WINDOW_DAYS=7`. Run `pnpm --filter @prb/repo-tests
test` and repair a document test that names the old text (add it to the changed tests).
- [ ] **Step 8: `ROADMAP.md`.** Change only the rows R1-65 and R1-43: state `review`, the item plan
      link `[item plan](docs/superpowers/plans/items/R1-65-R1-43-anchor-runs.md)`, and the pull
      request link when it exists. The lead sets `done` after the merge.
- [ ] **Step 9: Run** `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`. All pass.
- [ ] **Step 10: Commit** `docs: anchor run table and windowed chain check (R1-65, R1-43)`.

---

## Order of the tasks

Task 1 is first. Then 3 lines can run at the same time: Task 2; Task 3 then Task 4; Task 5. Task 6
needs Tasks 2 and 5 (both change `jobs/anchor.ts`). Task 7 needs Tasks 5 and 6. Task 8 is last.

## Where each test case is

| Task | Test cases                                             |
| ---- | ------------------------------------------------------ |
| 1    | TC-R1-65-12; TC-R1-43-26                               |
| 2    | TC-R1-65-01 to 11, 13, 14, 15, 16                      |
| 3    | TC-R1-65-17, 18, 19, 20, 21 (API), 22, 23; TC-R1-43-31 |
| 4    | TC-R1-65-21 (console), 24, 25, 26; TC-R1-43-32         |
| 5    | TC-R1-43-01, 02, 03                                    |
| 6    | TC-R1-43-04, 05, 06, 07, 08                            |
| 7    | TC-R1-43-09 to 24, 27, 28, 29, 30                      |
| 8    | TC-R1-43-25                                            |

All 26 cases of R1-65 and all 32 cases of R1-43 have a task.

## Gates (delivery §3) and this item

- **Audit:** the run rows (TC-R1-65-11), the check rows with `first_checked_seq` (TC-R1-43-10, 25,
  26, 28). The summary object and the reads write no data row; the chain status read writes its
  read event (TC-R1-65-20, TC-R1-43-31).
- **Permission:** TC-R1-65-21, TC-R1-43-31, TC-R1-43-32; the database logins TC-R1-65-12,
  TC-R1-43-26; the store keys TC-R1-43-09.
- **TDD gaps to list in the PR body:** the documents and `ROADMAP.md` (Task 8 steps 7 and 8) have no
  red test; the support files `run-world.ts`, `memory-store.ts` and `window-world.ts` are test code.

## Risks

- **Real `LastModified` in bucket tests.** TC-R1-43-09 uses the real clock of the store. The rule of
  D12 passes only when the real date is after `2026-12-07`. This is true for this item.
- **`expectedLastSeq`** reads `max(last_seq)` of all `audit_chain_check` rows of a chain (about 365
  rows for each chain and year). It does not read the store. An index is not in this item.
- **The start row is the only link to the older rows.** A person who changes rows below `s` is found
  only by a full check (D16). The README must say this.
- **The warning text has "2 hours".** If the owner changes Q2, the 2 texts change too.
- **Migration number.** If `main` has a central file with a number above `0029` before the merge,
  rename the file to the next free number and update the test lists (say so in the PR body).

## Design conflicts

None for this item. Note for the later retention item: design §14 item 3 ("No login can do UPDATE or
DELETE on them") does not permit a deletion of audit rows. The retention rule of this plan is not
built, so this item does not change that decision.
