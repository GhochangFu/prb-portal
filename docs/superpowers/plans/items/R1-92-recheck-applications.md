# R1-92 The re-check reads the submitted applications: implementation plan

This file is written in ASD-STE100 Simplified Technical English. The test cases are in
[R1-92-recheck-applications.test-cases.md](R1-92-recheck-applications.test-cases.md).

**Goal:** the re-check of a corrigendum (design §8.4) reads the submitted applications of the drive
database, for a drive of 1,000,000 applications too, and the PRB admin can approve it in an open drive.

**The problem:** `DrivePublishService` uses `NO_APPLICATIONS` when no application port is injected, and
no real port exists. Two drives with submitted applications got a version 2 with "Applications
checked: 0".

## What the code does today (facts that this plan uses)

- F1. An application is submitted when `application.submitted_at` is set. Its state is `submitted`,
  `held` or `cancelled`. `held` can go back to `submitted`. `cancelled` is final. A candidate has no
  withdraw; the cancel of a hold by PRB is the only end state.
- F2. `prb_app` (and `prb_admin`, which is a member of it) has no DELETE on `application` (drive 0004).
  An edit adds 1 to `edit_count` in the same UPDATE (`updateEditedApplication`). `config_version` and
  `profile_snapshot` do not change after the submit.
- F3. `prb_admin` has SELECT on `application` (drive 0001, default privileges) and on `application_edit`
  (drive 0018), because it is a member of `prb_app`.
- F4. The stored answers are typed columns and `extra_fields`; the profile answers come from
  `profile_snapshot`. `planValuesOf` (application-edit.service.ts) shows the way: `formValuesOf` +
  `profileFormValues` + `editedProfileValues`, and `effectiveValues` gives the values for the engine.
- F5. `recheckApplications` checks only the applications of the old published version. The others go to
  `otherVersion`. A result `unknown` (for example a new required field) shows nowhere.
- F6. The console stops a call to the admin API after 10 s (`ADMIN_API_TIMEOUT_MS`).
- F7. Each row that changes in `prb_central` makes 1 `audit_change` row. A DELETE needs more rights and
  a guard (R1-42).
- F8. A draft keeps the version that it started with (`application_draft.config_version`). The candidate
  can submit it under that version after a newer version is live. The window is always the window of the
  **current** version (`versionDrive`), also for the last day of `latestDayOf`.
- F9. Each write of `prb_admin` needs an audit actor. `withAuditContext` sets it with no event.
- F10. `snapshotFactsOf` uses 6 values of the snapshot: date of birth, gender, category, and the codes of
  the permanent state, district and subdivision.

## Decisions

**D1. Which applications: all submitted applications of each version (§8.4 step 2: "all submitted
applications").** Each application is compared between **its own** version (the version that accepted it)
and the new version. So "another configuration version (not checked)" is always 0 in a new list. A
`held` application is checked. A `cancelled` application is not checked: it cannot come back. The page
shows the count and the reason.

**D2. The values.** `stored = formValuesOf(own.rules, columns)`. For a version `target` (the own version,
then the new one): `profile = editedProfileValues(profileFormValues(snapshotFacts, target.rules), stored,
own.facts.editWindow?.fields ?? [])` and `values = effectiveValues(target.rules, stored, profile,
day).effective`. The edit fields are always those of the own version. The snapshot is used, never the
present profile (TC-R1-87-65). The day is the day in India of the submit or of the last edit. "Before":
not after the latest last date of the own and the published version (F8). "After": not after the last
date of the new version.

**D3. The application is named by its application number** (`application_no`), which staff can search.
The cursor of the port is the row ID (a number), so the text order plays no part.

**D4. The mark.** For each application: `mark = 1 + edit_count + (1 when cancelled)` (1 to 12). A row is
never deleted, `edit_count` only grows and `cancelled` is final (F1, F2). So each mark only grows, and
the **sum** of the marks changes if and only if an application was submitted, edited or cancelled. No
such change can hide another one. A payment or a hold changes no mark: it changes no answer. The sum of
1 drive is 1 query (0.4 s for 1,000,000 invented rows in a first test; Task 8 measures it again).
The list stores **1 byte for each row ID**: the mark (4 bits), "not decided" and "cancelled". The bytes
come from the rows that the run read. So a later check finds exactly the applications that changed, also
a row with a low ID that commits late. Times and the highest ID are not used for this: a commit order is
not an ID order. 1,000,000 applications are 1 MB, in 1000 rows.

**D5. The approval in an open drive.** The options:

| Option                                                                                       | Nothing missed                          | Possible in an open drive                       |
| -------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| A. Strict: each change gives `recheck_stale`, make the list again                            | Yes                                     | No: a new submit comes before the list is ready |
| B. Strict, and the PRB admin can tick "also check the applications that came after the list" | Yes, and the person agreed to it        | Yes                                             |
| C. Stop all submits during the approval                                                      | Yes                                     | Yes, but it stops candidates (not permitted)    |
| D. Approve with a cut-off time; a job checks the later ones after                            | Later; some are live before their check | Yes                                             |

Recommendation and build: **B**. Without the tick, the answer is 409 `recheck_stale` and nothing
changes, as today. With the tick (`includeLate: true`):

1. the checks of the person and of the drive (no application is read before them);
2. read the open list: its ID, `marker_sum` and the bytes;
3. with no central transaction: the sums of groups of 1000 IDs, then the marks of the groups that changed,
   then the full rows of the applications that changed, and the engine;
4. 1 `withAudit`: the lock of the drive, all checks again, the open list has the same ID and
   `marker_sum` (else `invalid_state`), write the entries, the bytes and the counts, and approve.

The body can name the list that the person saw (`recheckId`; the console sends it). Another open list
gives `recheck_stale`, with and without the tick.

More than 10,000 changed applications, or more than 6 s in step 3: 409 `recheck_too_many_late` ("make the
list again"), so that the answer comes in the 10 s of the console. The PRB admin sees the late entries
only after the approval: the text of the tick says so, and the page and the audit event give the numbers.
To show them first is not possible for a change that touches each application (for example a fee): new
ones come all the time. Question 2 asks the owner. No result goes to an application before R1-54.
A list from before this item (`total` null) has no bytes: each difference gives `recheck_stale`, also
with the tick.

**D6. What stays open after the approval.** An application that is submitted or edited after the last
look, for example from a draft of an older version (F8), is not in the list. This cannot be closed without
a stop of the submits. It is not hidden: the re-check page shows "Changes under an older version after this
list (submitted, edited or cancelled): N". N = the sum of the marks of the applications of an older
version now, minus the `marker_sum` of the list. The next re-check checks them too (D1). To move the
drafts is R1-54: question 1.

**D7. The run is a background run of the admin API.** 1,000,000 applications need minutes. `POST
publish` starts the run, waits at most 4 s, and gives the normal answer when the run is ready. Else it
gives `200` with `recheckRunning: true`, and the run goes on. The version page shows the progress.

- State: the row of `drive_config_recheck` with the new state `running`, then `awaiting_approval`, or
  `failed`. At most 1 `running` row for each drive (unique index). A second publish gives 409
  `recheck_running`.
- The version stays `approved` (or `awaiting_recheck` with its old list) until the run is complete.
- A timer writes a heartbeat with the progress each 10 s, also while a page waits. The time is the clock
  of the database. A run with no heartbeat for 60 s is dead (the process stopped); the next publish sets
  it to `failed` and starts again. Each write of a run needs the row to be `running`, so a dead run that
  wakes up writes nothing.
- `made_at` is the start of the run. The person of `published_by` is the person who started it, so the
  rule "a person who published cannot approve" stays.
- A withdraw of the version sets its run to `failed` (`version_changed`) in the same transaction.
- Start, finish and fail take the lock of the drive and write 1 audit event (`withAudit`). A batch and a
  heartbeat take no lock and write no event (`withAuditContext`).
- Reasons against a job of the worker: the worker has the login `prb_app`, the publish store is for the
  login `prb_admin`, and a queue adds 1 more way to fail. R1-54 can move it: `collectRecheck` has no
  HTTP in it.

**D8. Bounded memory and no lock on a submit.** 1 page = 1 `select` of 1000 rows with a keyset on the
primary key, in its own read-only transaction with a statement limit of 30 s. No transaction is open
between 2 pages. Entries go to `drive_config_recheck_item` in groups of 1000, in short transactions of the
central database; the last group goes with the finish. Memory holds 1 page, 1 group and 1 byte for each
ID. The engine runs on 100 applications, then gives the event loop free.

**D9. Least rights.** No new right on a drive database: `prb_admin` can already read `application`
(F3), and a narrower right has no effect while it is a member of `prb_app` (R1-118 owns that gap). The
query reads the answers (columns and `extra_fields`), the 6 values of F10 and the 3 exam years (for a year
field that is new in the new version) with a JSON path, and the columns of the port. It never reads the name, the parents, the contact, the address line, `candidate_id`,
`place` or `declaration`. The transaction is read only. The new rights of the central migration go to
`prb_admin` only, never to `prb_app`. No DELETE.

**D10. Failures.** `NO_APPLICATIONS` goes. `DrivePublishModule` always has the real source, and the
service uses it when no test gives another one with `applicationSourceModule` (the test one wins). So no
app can run with an empty source. A failure of a page, a row that cannot be read, a version that cannot
be loaded, or a stop of the API sets the run to `failed`: no list exists and the version does not change.
A row that cannot be read does not stop the reading: the run goes to the end, logs the first 20 row IDs
and the count, and then fails. So 1 run shows each bad row, and none is skipped in a list. The answer
within the wait: `source_unavailable`, `application_unreadable`, `version_unreadable`, `interrupted` give
503 `recheck_unavailable`; `version_changed` gives 409 `invalid_state`; `internal` (also a source that
breaks its contract) gives 500. Later, the version page shows the failure. The log has no value and no
text of a database error.

**D11. The counts.** A list shows: applications in the drive (total), checked, not checked because
cancelled, not decided, and late (D5). total = checked + cancelled. "Not decided" = the new version does not
refuse the application, but an eligibility rule has no result, or the new version finds an error in the
form that the own version does not find, for example a new required field that the candidate did not see,
or the new version needs a document that the own version did not need. The page shows a warning when this
count is not 0. The count "another version" shows only for an old list that has it. The page says that each
application is compared with the version that it was submitted under.

**D12. Late entries.** An item row cannot be deleted (F7). For a late application: its new entries are
inserted or updated in place, and an entry that is no longer true gets `dropped = true`. Each reader
ignores a dropped entry. The 2 counts of the list are counted again. The audit log keeps the old values.

## API

- `POST .../publish`: `200 { driveCode, version, state, recheck?, recheckRunning? }`. New: 409
  `recheck_running`.
- `POST .../recheck/approve`: body `{ reason?, includeLate?: boolean, recheckId?: string }`. New: 409
  `recheck_too_many_late`.
- `GET .../recheck`: new keys `total` (null for an old list), `cancelled`, `undecided`, `late`,
  `changedSince` (null when the drive database does not answer in 3 s: the page says so).
- `GET .../versions/:version`: new key `recheckRun: null | { state: 'running' | 'failed', checked,
total, startedAt, failure }`. `failure` is 1 of `source_unavailable`, `application_unreadable`,
  `version_unreadable`, `interrupted`, `version_changed`, `internal`. A `running` row with a dead
  heartbeat shows as `failed`, `interrupted`. `recheck` stays the newest complete list.
- Audit events: `drive_config.recheck_started` (start), `drive_config.published` (list complete, as
  today), `drive_config.recheck_failed` (with the code), `drive_config.recheck_approved` (with the late
  counts). No application value.

## Signatures

```ts
// types.ts: the port. A page is in the order of `id`.
interface SourceRow {
  id: number; // the row ID
  applicationId: string; // the application number
  status: 'draft' | 'submitted';
  configVersion: number;
  channel: 'online' | 'esahaj'; // always 'online' today: no column has it
  mark: number;
  cancelled: boolean;
  at: Date | null; // the submit or the last edit (null: no limit for a date)
  // The values for the engine. null: the row cannot be read.
  valuesFor(own: LoadedDriveConfig, target: LoadedDriveConfig, day?: string): Record<string, unknown> | null;
}
interface ApplicationSource {
  page(driveCode: string, o: { afterId: number; limit: number }): Promise<readonly SourceRow[]>;
  rows(driveCode: string, ids: readonly number[]): Promise<readonly SourceRow[]>; // at most 1000
  // The sum of the marks by floor((id - 1) / 1000), of the versions below `below`.
  sums(driveCode: string, below: number, maxMs?: number): Promise<{ count: number; sums: ReadonlyMap<number, number> }>;
  // The applications of these groups whose mark is not the stored one.
  changed(driveCode: string, below: number, stored: ReadonlyMap<number, Buffer>): Promise<readonly { id: number; mark: number }[]>;
}
// recheck-run.ts (no database)
collectRecheck(source, { driveCode, newConfig, configOf, emit, signal?, onProgress? }): Promise<RecheckCounts>
collectLate(source, { driveCode, newConfig, configOf, stored: MarkBytes, limit, until }): Promise<LateRun | 'too_many'>
// recheck-store.ts
startRecheck(trx, { driveCode, version, expect, total, deadMs }): Outcome<{ runId }>   // lock
writeRecheckItems(trx, runId, entries): boolean                                        // false: not running
beatRecheck(trx, runId, { checked, total }): boolean
finishRecheck(trx, { runId, driveCode, version, actorId, now, expect, counts, entries }): Outcome<...> // lock
failRecheck(trx, { runId, failure }): boolean                                          // lock
approveRecheck(trx, { ..., marker, late: { recheckId, run } | null })                  // lock
```

`storeRecheck` and `readRecheckMarker` go. `expect` is as today. `total` of the start is for the progress; the
finish writes the count of the rows that were read.

## Tables (central migration `0044_recheck_run.sql`)

`drive_config_recheck`: states `running` and `failed`; new columns `total integer` (null: an old list),
`cancelled`, `undecided`, `late` (integer, default 0), `marker_sum bigint default 0`, `heartbeat_at
timestamptz`, `failure text` (the list of codes, set if and only if `failed`). Unique index `(drive_code)
where state = 'running'`. `drive_config_recheck_item`: `dropped boolean default false`. New table
`drive_config_recheck_mark (recheck_id, chunk, marks bytea)`, primary key `(recheck_id, chunk)`. UPDATE rights for `prb_admin` only: on the new
columns, the counts and the marker of the list; on each column of an item that is not in its key; on
`marks`. A trigger refuses a change of a list with a decision, of its entries and of its marks for the
service logins. The migration goes first: the present release works with the migrated tables. After the first
run, the present release must not run again: it would show a `running` or `failed` row as a list. The
runbook says so.

## Tasks

| Task | Work                                                                                                                            | Files                                                                                                       | Test cases |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| 1    | `RecheckApplication` gets `newValues` and `newDay`; the result gets `undecided` (IDs)                                           | `packages/drives/src/recheck.ts`                                                                            | 01, 02     |
| 2    | The migration and the lists of migrations and rights in the tests                                                               | `packages/db/migrations/central/0044_recheck_run.sql`, `packages/db/test`                                   | 10, 11     |
| 3    | The port, `collectRecheck` (streams batches), marks, late check; fake port                                                      | `packages/drive-config/src/publish/recheck-run.ts`, `types.ts`, `test-support/applications.ts`              | 20 to 27   |
| 4    | The store: `startRecheck`, `writeRecheckBatch`, `finishRecheck`, `failRecheck`, `approveRecheck` with late entries, the readers | `store.ts`, new `recheck-store.ts`, `recheck-export.ts`, `tables.ts`, `publish-entry.ts`                    | 30 to 37   |
| 5    | The real port                                                                                                                   | new `apps/api/src/drive-publish/drive-applications.ts`, `application-source.ts`, `drive-publish.module.ts`  | 40 to 46   |
| 6    | The service: run, wait, heartbeat, stop, answers                                                                                | new `apps/api/src/drive-publish/recheck-runner.ts`, `drive-publish.service.ts`, `.dto.ts`, `.controller.ts` | 50 to 59   |
| 7    | The console: counts, tick, progress, failure, notices                                                                           | `apps/console/...drives`, `lib/messages.ts`, `lib/drive-view.ts`, `lib/admin-api.server.ts`                 | 60 to 65   |
| 8    | The measurement with 1,000,000 invented applications                                                                            | script in the scratchpad, numbers in this plan and the pull request                                         | 70 to 72   |
| 9    | README, runbook, ROADMAP; the brief goes in the last commit                                                                     | documents                                                                                                   | none       |

Each of the tasks 1 to 7: the red tests first (`test(red):` commit), then the code.

### Tests that change on purpose

| Test                                                            | Old                                            | New                                                                                      |
| --------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| TC-R1-29-42, 43, 49 (the port)                                  | 1 key `page`, a text cursor, `NO_APPLICATIONS` | The 4 reads, a number as cursor, no write function                                       |
| TC-R1-29-22, 24, 86 and the audit catalog                       | 1 event; nothing changes after a port error    | Also `recheck_started` and `recheck_failed`; the version and the open list do not change |
| TC-R1-29-65 (2 publishes)                                       | The loser gets `invalid_state`                 | `recheck_running` or `invalid_state`                                                     |
| TC-R1-29-30 to 35 with "another version"                        | Not checked                                    | Checked (D1)                                                                             |
| Tests that call `collectRecheck` and `storeRecheck`             | 2 calls                                        | 1 test helper `runRecheck` of `test-support`                                             |
| Lists of migrations, tables, columns, rights, exports and files | Up to 0042                                     | With 0044, the new names, and the new file that reads `application_no`                   |

The times and limits are in `RecheckRunner.settings` (`waitMs`, `heartbeatMs`, `deadMs`, `lateLimit`,
`lateMs`); a test changes them in its own app.

## Drafts (§8.4 step 2)

Today a draft keeps its old version (F8). It is not re-checked, and the candidate can submit it under the
old rules until the last date of the **current** version. R1-54 has "move the drafts to the new version" and
"connect the port to the drafts". This item does not change it. It is a gap while R1-54 is open.

## Questions for the owner (the build uses the recommendation)

1. **Drafts of an older version after a corrigendum.** (a) Keep today's state until R1-54; the page shows
   the count of D6. (b) Do the draft part of R1-54 before the first corrigendum of a live drive.
   Recommendation: (b) as a separate item before such a corrigendum; this item builds (a).
2. **The approval in an open drive (D5).** §8.4 step 3 says that a PRB admin checks the list and approves
   it. With the tick, the late entries are approved before a person has seen them. (a) Permit it, with the
   tick and its text. (b) Only strict: the submits must be quiet for the time of a run and the approval.
   (c) As (a), but refuse when a late application adds an entry; then a change that touches many
   applications cannot be approved in an open drive. Recommendation and build: (a).
3. **Cancelled applications (D1).** (a) Not checked, count shown. (b) Checked too. Recommendation and
   build: (a).
4. **Result of the re-check.** It is still not applied to the applications, and no candidate gets a
   message (R1-54). Until then PRB uses the CSV file of R1-55. Is R1-54 necessary before the first
   corrigendum of a live drive? Recommendation: yes, for a corrigendum that makes a person not eligible.
5. **"Not decided" applications.** The page shows only their count and a warning. A list of them needs a
   third list and a third CSV file. Is it necessary? Recommendation: not now; add it to R1-54.

## Plan review

3 new readers read the plan 1 time before any code: a design critic (D), a check against the code (F) and a
reader who asks if an engineer can build it (B). Tokens: D 197,355; F 149,806; B 260,472. The table joins
the findings that say the same.

| Finding                                                                                                 | Reader  | Level   | Real    | What changed                                                                                                      |
| ------------------------------------------------------------------------------------------------------- | ------- | ------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| Buckets of 100: about 200 edits in different places reach the limit of 20,000                           | D       | major   | yes     | 1 byte for each application: only the changed ones are read and counted (D4, D5)                                  |
| The sum of a bucket does not give the counts of cancelled, not decided and late                         | B       | blocker | yes     | The byte has the 2 marks; `late` = the changed applications                                                       |
| The tick approves entries that nobody saw                                                               | D       | major   | yes     | Kept, because the other way is not possible for a change that touches all; the text and question 2 say it clearly |
| An edit after the approval does not show                                                                | D       | major   | yes     | The page compares the sum of the marks, not the count of rows (D6)                                                |
| The mark query is a full scan; a wide row or a cold cache can be slow                                   | D       | major   | in part | A time limit on each read, a measure with wide rows and a cold cache; no index (no drive migration)               |
| "Not decided" is a count with no list                                                                   | D       | major   | in part | A warning on the page; the list is question 5                                                                     |
| A new required field with no rule does not give `unknown`                                               | B       | major   | yes     | "Not decided" also counts an error of the form (D11)                                                              |
| 1,000,000 fee differences write 2,000,000 rows                                                          | D       | major   | yes     | Measured (TC-72). No drive has a fee now; a note goes to R1-54                                                    |
| 1 bad row blocks each corrigendum, and each run shows only 1                                            | D       | major   | in part | The run reads to the end and logs all bad rows; it still fails: a list with a hole is not permitted               |
| The day uses the last date of the own version; the submit uses the current version                      | F       | major   | yes     | D2, F8, drafts                                                                                                    |
| The snapshot has names, contact and address                                                             | F       | major   | yes     | The query takes 6 values of the snapshot with a JSON path (D9)                                                    |
| New rights for `prb_app` also reach the candidate group and the worker                                  | F       | major   | yes     | The new rights go to `prb_admin` only                                                                             |
| Is a drive read inside the central transaction?                                                         | B, D, F | major   | yes     | The 4 steps of D5                                                                                                 |
| No signatures; who locks; what happens to the old functions                                             | B       | major   | yes     | Section "Signatures"                                                                                              |
| A module that gives the source itself hides the test source                                             | B, F    | major   | yes     | The test source wins (D10)                                                                                        |
| A batch needs an audit actor and must make no event                                                     | B, F    | major   | yes     | D7, F9                                                                                                            |
| The failures have no complete list of answers                                                           | B       | major   | yes     | D10                                                                                                               |
| The edit fields: of which version?                                                                      | B, F    | major   | yes     | D2                                                                                                                |
| Many present tests and exact lists change; the plan names few                                           | B, F    | major   | yes     | Section "Tests that change on purpose"                                                                            |
| `published_by` must be the person who started the run                                                   | F       | major   | yes     | D7                                                                                                                |
| The new holder needs the admin login in the tests; a stop must end the run before the pools             | F       | major   | yes     | Task 5 and 6                                                                                                      |
| The old release shows a running row as a list                                                           | D, F    | minor   | yes     | Runbook; each reader takes only complete lists                                                                    |
| Which clock; a page that waits longer than the heartbeat                                                | D, B    | minor   | yes     | The clock of the database, a timer, a limit for each page (D7, D8)                                                |
| The list of version 3 repeats the entries of version 2                                                  | D       | minor   | yes     | The page says what is compared; a note goes to R1-54                                                              |
| The answer can come after the 10 s of the console                                                       | D       | minor   | yes     | A time limit of 5 s (D5)                                                                                          |
| `made_at`, `total` during the run, an old list with the tick                                            | B       | minor   | yes     | D5, D7, "Signatures"                                                                                              |
| `channel` has no column; a host that hangs gives no 503 in 4 s; wrong source of a right; group size 500 | F       | minor   | yes     | Text corrected. A host that hangs shows as a failed run later                                                     |

## Measured numbers (task 8)

1,000,000 invented applications of about 2.1 kB (a table of 2.1 GB) in the real API with PostgreSQL 16 in
a container. 1 machine with 4 cores and 15 GB had the API, the 2 databases and the test. The numbers of a
server with another disk or a busy database are different.

| Measure                                                                      | Age change (155,318 not eligible) | Fee change (all have a new fee) |
| ---------------------------------------------------------------------------- | --------------------------------- | ------------------------------- |
| Answer of the publish (`recheckRunning`)                                     | 4.1 s                             | 4.1 s                           |
| The complete run                                                             | 6.6 minutes                       | 7.9 minutes                     |
| CPU time of the process (with the test)                                      | 259 s                             | 252 s                           |
| Memory of the process (with the test), before and at most                    | 347 MB, 580 MB                    | 352 MB, 738 MB                  |
| Delay of the event loop: mean, 99 %, most                                    | 15, 55, 140 ms                    | 13, 42, 114 ms                  |
| A small write in the drive database with no run: median, 95 %, most          | 3.7, 6.8, 39 ms                   | 3.7, 6.6, 35 ms                 |
| The same write during the run                                                | 3.0, 39, 244 ms                   | 2.5, 6.0, 157 ms                |
| 2 complete applications through the candidate API during the run (all steps) | 1.8 s, 1.7 s                      | 1.2 s, 1.0 s                    |
| Entries, marks and audit log in the central database                         | 22 MB, 1.2 MB, 103 MB             | 159 MB, 1.2 MB, 660 MB          |
| The sum of the marks: cold page cache, warm                                  | 1.3 s, 0.7 s                      | 1.1 s, 0.6 s                    |
| The re-check page                                                            | 0.8 s                             | 1.0 s                           |
| Approval with a change and no tick (`recheck_stale`)                         | 0.7 s                             | 0.6 s                           |
| Late check: 1,000 changes in 1,000 groups                                    | not measured with the final code  | 1.8 s                           |
| Late check: 9,982 changes                                                    | not measured with the final code  | 4.8 s                           |
| Approval with the tick and 9,982 late fee changes                            | not measured with the final code  | 6.6 s                           |

The first code needed 5.0 s for 1,000 changes and 11.6 s for 20,000. So the database now compares the
marks, and the limit is 10,000 in place of 20,000. The limit of 6 s keeps the answer in the 10 s of the
console. The cold number drops the page cache of this machine, not the cache of its host.

## Code and security review of the diff

Tokens: code review 205,370; security review 158,370; spec and test review 174,390.

| Finding                                                                         | Reader   | Level | Real or not | What changed                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------- | -------- | ----- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page loads can hold all drive connections, so a run fails                       | Both     | major | yes         | The database ends this read after 3 s; page loads at the same time share 1 read; a publish reads nothing while a run works                                                                                                         |
| The sum of the marks is not in the time limit of the request                    | Code     | major | partly      | Measured: 1.3 s with a cold cache. The wait of the publish now counts from the start of the request, and the approval limits this read to 6 s. A publish on a much slower database can answer late; the version page shows the run |
| The approval does not name the list that the person saw                         | Security | minor | yes         | `recheckId` in the page, the form and the approval                                                                                                                                                                                 |
| A withdraw does not end the run                                                 | Both     | minor | yes         | The withdraw sets the run to `failed`                                                                                                                                                                                              |
| The new rights make a list with a decision changeable                           | Security | minor | yes         | A trigger in migration 0044                                                                                                                                                                                                        |
| The right on `marker_last_id` is not needed                                     | Security | minor | yes         | Removed, with the code that wrote it                                                                                                                                                                                               |
| A run with a bad row still writes all its entries                               | Security | minor | yes         | No entry is written after the first bad row                                                                                                                                                                                        |
| The audit event of a late approval does not count the ones with no clear result | Security | minor | yes         | `undecided` and `cancelled` in the event                                                                                                                                                                                           |
| The warning of a failed run stays on a live version                             | Code     | minor | yes         | Shown only while the version can be published                                                                                                                                                                                      |
| A new exam year field gives no clear result, but the snapshot has the year      | Code     | minor | yes         | The re-check takes the year of the snapshot                                                                                                                                                                                        |
| No integration test for applications of 2 older versions                        | Spec     | major | yes         | TC-R1-92-48                                                                                                                                                                                                                        |
| The page does not say what is compared; 2 texts are not exact                   | Spec     | minor | yes         | Texts corrected                                                                                                                                                                                                                    |
| 6 weak tests                                                                    | Spec     | minor | yes         | Tests made stronger (24, 36, 43, 44, 56); TC-46: a submit during a run is in TC-70                                                                                                                                                 |
| A new necessary document shows nowhere                                          | Code     | minor | yes         | It counts as not decided                                                                                                                                                                                                           |
| An edited category is lost when the new version splits the options              | Code     | minor | yes         | The edited answer stays                                                                                                                                                                                                            |
