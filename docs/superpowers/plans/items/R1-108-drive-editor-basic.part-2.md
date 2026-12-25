# R1-108 Drive Editor, Basic Part: Implementation Plan of Pull Request 2

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. It replaces the section "Pull request 2 (outline)" of
[the first plan](R1-108-drive-editor-basic.md). The section "Record process: design and rights" of
that plan (called **SEC** here) stays binding; each deviation is in the table "Deviations from SEC".
Test cases: [groups G to K](R1-108-drive-editor-basic.test-cases.md).

**Goal:** A super admin types the seat matrix, accepts the changed results of the test candidates and
sends the draft. A process with a small database login checks all again and records the version. 2
other persons publish it as now. The super admins get an e-mail for each record and each publish.

**Architecture:** The admin API writes 1 request row into PostgreSQL. The new app `apps/recorder`
(login `prb_recorder`, no port, no Redis) claims the row, checks the content against the recorded
source version and inserts the version. Triggers of the database guard each state and write the
alert rows. The worker sends the alerts.

**Tech stack:** TypeScript, Node 24, NestJS, Kysely `sql` templates, PostgreSQL 16, BullMQ, Next.js,
Vitest with Testcontainers, Playwright.

**Branch:** `item/R1-108-b-seats-record-publish`. Migration `0038_drive_config_record`.

## Owner answers of 2026-12-25 (decided)

| No.    | Answer                                                                                                                         | Effect here                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| Q1 (a) | A person who changed or sent the draft can never approve the version                                                           | R14, Task 8                     |
| Q2 (a) | A PRB admin only reads                                                                                                         | Each write route: `WRITE_ROLES` |
| Q3 (a) | The technical team adds the files to git after the publish; the publish does not wait                                          | Tasks 15, 22, 24                |
| Q4 (a) | An operator runs `create-drive`; then the console records version 1. No creator                                                | R15; ROADMAP row                |
| Q5 (a) | 1 accept with 1 reason for many results; each one visible and in the audit log                                                 | R9, Tasks 5, 10                 |
| Q6 (a) | The discard stays                                                                                                              | No change                       |
| Q7 (a) | A second factor of the last 300 s for the send                                                                                 | R12, Tasks 11, 21               |
| Q8 (a) | An alert to all super admins for each recorded version and each publish                                                        | R16, Task 16                    |
| Q9     | Refuse the same person: who prepared, approved or published a version cannot approve its re-check, also after a change of role | R14, Task 8                     |

The design conflicts C1 to C3 are approved. Task 24 writes them into the design document.

## Global Constraints

The section "Global Constraints" of the first plan applies. These lines are new or more exact:

- Never put `drives/efr_rifleman_2027` or a test drive folder into a commit. `git add` names each
  file; never `git add -A` or `git add drives`.
- Never give the API the migration login or the recorder login. No process that runs all the time
  has the owner right.
- Do not change the drive file format, a loader result or a content hash. Do not change a file of
  `packages/drives/src`.
- Only `sql` templates with parameters. No dynamic SQL, also not in a trigger function.
- Each change of a row runs in `withAudit`, or (claim, alert mark) in `withAuditContext`.
- No file of `apps/api`, `apps/otp` or `apps/worker` has a word of `FORBIDDEN_WORDS`
  (`packages/repo-tests/src/drives-boundaries.test.ts:13`) or the text `@prb/db`, also not in a
  comment. No export of `/draft` or `/publish` has `record`, `insert` or `create` in its name.
- Log lines: event, IDs, drive code, version, result code, SQLSTATE. Never a configuration, a
  candidate, a reason, an e-mail address, a name, a URL or a driver message.
- **Lock order, for each transaction: the draft row first, then the request row.** The claim locks
  only the request row and commits. So a cancel and the end of a request cannot block each other.
- Texts for people: ASD-STE100, in `apps/console/lib/*-messages.ts` or `messages.ts`.
- Test names start with the ID. A test that another task adds for a case it does not own has the ID
  and a suffix in brackets, for example `TC-R1-108-76 (record)`. The owner task answers for the case.

## Planner decisions

- **R1. The matrix has its own route** `POST .../:id/seat-matrix`, not a `part` of `/basic`.
  Reason: a path limit on `/basic` raises the limit of all parts.
- **R2. The body limit is 512 KiB for this path only**, with an own middleware function
  `seatMatrixBody`. Reason: `express.json` on a path has the function name `jsonParser`, and Nest then
  adds no JSON parser for the other routes. `express` is not a dependency of `apps/api`; the
  middleware reads the bytes as `helpdeskSearchBody` does, and no new dependency is necessary.
- **R3. A save has the whole matrix.** The present rule "the last save has the full part" stays, and
  1 revision covers all cells. 1 form for each post would need a merge rule for the kinds.
- **R4. One zero rule.** A kind with 0 or an empty value is not written; an empty `horizontal` is not
  written. A post with a gender split has `byGender` in **each** cell, without its zero keys
  (`{}` for a cell with 0 seats is valid). A post with no split has no `byGender`. So 1 content
  gives 1 text and 1 hash (the fixture SM1 has this form).
- **R5. The form decides the categories.** Options `A` and `B` in the field `category`: the split
  form; else `O`: the single form; else the split form. A save with other categories gives 422
  `config_draft_invalid`, so a mix is never stored.
- **R6. The matrix view is tolerant.** `draftSeatMatrix(config)` reads the raw tree and never needs
  a loader success, so a wrong matrix stays visible (TC-R1-108-100).
- **R7. The changed results are 1 pure function** (`changedResults`), used by the check, the page, the
  accept, the send and the recorder. The page never sends a result: it sends only candidate IDs.
- **R8. e-Sahaj amounts come back.** `fee.esahaj` that an accept removed (e-Sahaj off) is an open
  change again when e-Sahaj is on: the old value is the amount of the source version, or "not
  tested" when the source had e-Sahaj off. The check is then `failed`. Reason: else an amount has
  no test and nobody sees it.
- **R9. An accept raises the revision** and is refused for an empty list, an ID 2 times, an unknown
  ID or an ID with no open change. A gap or a loader error cannot be accepted.
- **R10. The send changes only `state`.** The revision, `updated_by` and the text stay. The request
  row is written first, then the draft state; the guard needs this order.
- **R11. A cancel names the request** (`requestId`). So a page from before a newer send cannot
  cancel the newer request. It needs no reason and no second factor.
- **R12. The order of the send is role, factor, first read.** The page has 1 form with the reason
  and a code field. With a typed code the console first renews the factor, then sends. So the step
  works with no script (TC-R1-108-105).
- **R13. The next version** is the highest recorded version of the **own** drive code + 1, and only for
  a draft whose source is a version of the same drive code. The content of the draft stays; the page
  says that it does not contain the changes of the newer version (`newerVersion`). No merge. A draft of a
  new code (its source is another drive) whose code has a version now gets 409 `drive_exists`, as the
  start: else version 2 replaces all rules of version 1 with those of the other drive. The person
  discards the draft and starts a new one from version 1 of the own code.
- **R14. The preparer rule does not read the state of the request.** The version insert and the end
  of the request are 2 transactions, so a recorded version can have a `running` request. Writers
  are matched by drive code, version and content hash of a request in **any** state. The refuse
  has the same rule as the approve, as now in R1-29. `approveRecheck` has the rule too, because it makes
  the version live: a super admin who wrote the draft can get the role `prb_admin` later
  (`updateStaffRole`). **Owner answer Q9 of 2026-12-25 ("Refuse the same person"):** `approveRecheck` also
  refuses the persons of the publish row (`prepared_by`, `decided_by`, `published_by`), with the code
  `approver_took_part` (403). The rule also covers a person whom a later prepare or publish replaced: the
  column `persons` of the publish row has each person who was ever in the 3 columns, but not a person who only refused the version
  (`decided_by` in the state `refused`): a refusal is no approval. A trigger of 0038 keeps
  it, ignores a value of the statement and never removes a person; the migration fills the present rows.
  A person who was replaced before 0038 is not known. `recheckApproverRefusal` has the 2 rules, the writers first. The API calls it before
  it reads the port, and the store calls it again under the lock. `refuseRecheck` does not change: it makes
  nothing live.
- **R15. The state of the drive database is on the page before the send.** The command text is in
  `apps/console` (the boundary test refuses `@prb/db` in `apps/api/src`).
- **R16. The alert is an outbox table with triggers**, `drive_config_alert`, 1 row for each person.
  The first map proposed that the worker reads the 2 tables. It cannot meet TC-R1-108-120 (2 fast
  publishes), -123 (an old `live_at`) and -124 (first run, long stop, later super admin) together.
  A row in the same transaction meets all of them. The row ID is the job ID, so no message goes
  out 2 times. There is **no** unique key on the version and the person: an old version that becomes live
  again gives new alerts. E-mail only: a staff account has no mobile number.
- **R17. The recorder has its own function** in `packages/drive-config/src/recorder/`, and the
  common SQL of `record.ts` moves to `src/record-version.ts` with no change of behaviour. Reason:
  the recorder then does not load `record.ts` and `createDriveDatabase`, and the command does not
  change at all.
- **R18. An equal version is found first**, before the attempt limit. A recorded version never gives
  `too_many_attempts` and never opens the draft (TC-R1-108-111).
- **R19. The claim writes no audit event.** It changes only `state`, `attempts` and `claimed_at` of
  the request. Its `audit_change` row has `db_user = 'prb_recorder'` and no actor. SEC §4 needs an
  event only for a change of a draft or a version. A test states it.
- **R20. The settings check that names `MIGRATION_DATABASE_URL` is in the package**, so no file of
  `apps/recorder` names it (SEC §9).
- **R21. The writer of the alert rows and of the guards are `security definer` functions** with
  `search_path = pg_catalog, pg_temp`. They read `session_user`, which does not change in such a
  function; `current_user` does. No body and no comment in a body has the text `prb_app`
  (TC-R1-117-14 finds it).
- **R22. The guards look only at `prb_admin` and `prb_recorder`.** `prb_migrator` and a superuser
  pass: TC-R1-108-75 and present tests need this, and the owner can disable a trigger in any case.
- **R23. The files are JSON with 2 spaces** (`JSON.stringify(x, null, 2)` + line end) for the
  configuration and the open points, and the stored text for the candidates. The page names the
  Prettier command. The hash does not change, because it is of the canonical text.
- **R24. The reason of a send and of an accept has 1 line.** The API replaces each run of control
  characters and line separators (`/[\p{Cc}\p{Zl}\p{Zp}]+/gu`) with 1 space, trims, and then uses
  `checkReason`. Reason: a line break of a text area must not give a 500 from the check of the table, and
  the recorder has the rule of `recordOptions`. The check of the table uses a fixed range and not
  `[[:cntrl:]]`, because that class depends on the locale of the database.
- **R25. The database binds each version of the recorder to a request.** For `session_user =
'prb_recorder'`, a trigger refuses a version with no `running` request for the same drive code, version and
  content hash, and a test set whose 2 hashes are not those of the request or whose version row is not
  from the same transaction. So this login alone cannot add content of its own choice or a test set to an
  old version. The triggers lock only the request row, so the lock order stays correct.
- **R26. The fence is in the transaction of the insert.** The recorder locks the request row (`for update`,
  `state = 'running'`, the same `attempts`) in the transaction that inserts the version. A claim skips a
  locked row, so no other run can end the request between the check and the insert.
- **R27. A version above 1 has a source of the same drive code**, else `not_editable_changed`. The
  recorder trusts no value of the API. No second read below the session lock is necessary: the insert
  accepts version 1 only for a drive with no version, and a higher version only after the one before it.
- **R28. A run has a total limit of 8 minutes**, less than the 10 minutes of a stale claim, and each statement
  has a limit of 150 s (more than the lock wait of 120 s). A run above the limit is left alone: the recorder
  opens a new pool and gives `fault`. When the old run continues, the fence decides.
- **R29. A send has a day limit**: 20 sends of 1 person in 24 hours, counted in the request table (cancelled
  ones count). A send and a cancel write 4 copies of the configuration into the insert-only audit log.
  2 sends of 1 person at the same moment for 2 drafts can pass the limit by 1; this does no harm.
- **R30. No limit for the check routes in this pull request.** Measured on 2026-12-24 with the loader and
  the runner for `kp_cons_2024` (195 candidates): 72 ms for the first run, 21 to 32 ms for the next 7. The
  routes are only for a super admin and a PRB admin, and nobody can add a candidate in the console. Task 11
  measures the send and the accept through the API; above 1 s, the lead decides on a limit.
- **R31. A recorded version never gets an open draft by a cancel.** (a) `cancelSend` refuses with
  `config_draft_send_closed` when a version with the drive code, the version number and the content hash of the
  request is there. (b) After the version is stored, a fault never puts the request back to `queued`: the claim
  stays `running`, and a later run ends it as `recorded` (R18). (a) also covers a commit with an unknown
  result, where the request can wait again. `versionStored` tells the page, which then has no cancel form.
- **R32. The limits of a rule and the parameters of a field error come back**, as R8. The runner does not
  test an absent `limits` or `params`. When the source tests the key, the result has it and the draft does
  not have it, the list is an open change. The recorder refuses it with `test_candidates_failed`, and an
  accept writes the key again. A key that the result does not have is not lost. The value of `fee.params`
  and the fee amounts already have a rule (`feeKeys`, R8).

## Deviations from SEC

| SEC                                                                                            | Here                                                                                  | Reason                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| §3: `sent -> open` by `prb_admin` only when the request is `cancelled` in the same transaction | The newest request is `cancelled`, and none is live                                   | SQL has no simple test for "same transaction". The API always does both in 1 transaction, and `open` is the only correct next state |
| §3: `attempts` above 5 gives `failed` with no check                                            | The search for the equal version runs first                                           | R18: else a recorded version has an open draft                                                                                      |
| §4: `recordPrepared(..., login: 'recorder')`, code `not_record_login`                          | An own function; the start check of the recorder has the code                         | R17                                                                                                                                 |
| §5: the order of the checks                                                                    | Step 3 (hashes) is followed by "equal version exists?"; then steps 4 to 9             | R18. The equal content was already checked when it was recorded                                                                     |
| §5 step 6: `editWindow.fields` and `categoryChanges` are equal "when the source has them"      | Equal presence and equal value                                                        | Else a request can add them (TC-R1-108-114)                                                                                         |
| §5 step 6: candidates "in the same way"                                                        | An exact list (see `changedOutsideEditor`), and the open points must be equal         | The text was not exact enough                                                                                                       |
| §5 step 7: a dead or slow worker thread gives `check_timeout` at once                          | The same. The death of the **process** gives a new try                                | More exact                                                                                                                          |
| §10 T5: the request is `recorded`                                                              | Any state of the request                                                              | R14                                                                                                                                 |
| §3: result codes                                                                               | `draft_not_sent`, `content_too_large` and `test_candidates_missing` are added         | Steps 1 and 2 of §5 had no code                                                                                                     |
| §9: the image has no code that makes a database                                                | The load path has none; `@prb/db` stays in the image, because `@prb/profile` needs it | The rights are the protection: `prb_recorder` has no `CREATEDB` and no owner role                                                   |
| §10 T1 answer (1): the source is a recorded version                                            | For a version above 1 the source has the same drive code                              | R27: else a live drive gets the rules of another drive                                                                              |
| §4 and §8: the code alone binds the insert to the request                                      | Also 2 triggers of the database, and the fence is in the insert transaction           | R25, R26                                                                                                                            |
| §5: no total limit                                                                             | 150 s for a statement, 8 minutes for a run                                            | R28                                                                                                                                 |
| §9: the reserved codes are a setting                                                           | The setting must be there; an empty value is valid and writes a warn line             | A setting that is forgotten must not look like a decision                                                                           |
| New                                                                                            | The table `drive_config_alert`, 2 triggers                                            | R16                                                                                                                                 |

## Shared names and signatures

New files of `packages/drive-config/src` and who can import them:

| File                                                                                                  | Entry                       | Used by                             |
| ----------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------- |
| `draft/matrix.ts`, `draft/results.ts`, `draft/compare-source.ts`, `draft/send.ts`, `draft/writers.ts` | `/draft` (not `writers.ts`) | admin API                           |
| `record-version.ts`                                                                                   | none                        | `record.ts`, `recorder/`            |
| `recorder/{settings,store,check,check-worker,run}.ts`, `recorder-entry.ts`                            | `/recorder`                 | `apps/recorder`, tests, console e2e |
| `alert/store.ts`, `alert-entry.ts`                                                                    | `/alert`                    | `apps/worker`                       |

```ts
// draft/types.ts
export type DraftState = 'open' | 'sent' | 'recorded' | 'discarded'; // also in tables.ts
export type RequestState = 'queued' | 'running' | 'recorded' | 'refused' | 'failed' | 'cancelled';
export type ResultCode =
  | 'draft_not_sent'
  | 'content_too_large'
  | 'content_changed'
  | 'requester_not_allowed'
  | 'drive_code_reserved'
  | 'not_editable_changed'
  | 'invalid_config'
  | 'test_candidates_missing'
  | 'test_candidates_failed'
  | 'check_timeout'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'version_conflict'
  | 'version_gap'
  | 'too_many_attempts';

export interface SeatMatrixInput {
  kinds: { code: string; nameEn: string; nameBn: string }[];
  posts: {
    post: string;
    split: boolean;
    cells: {
      category: string;
      seats: number | null;
      horizontal: { kind: string; seats: number | null }[];
      gender: { M: number | null; F: number | null; T: number | null } | null;
    }[];
  }[];
}
/** The raw values of the tree; a value of a wrong type is '' or null. */
export interface DraftSeatMatrix extends SeatMatrixInput {
  /** false: the tree has no matrix; `posts` then has 1 empty entry for each post. */
  present: boolean;
  categories: string[];
}
// draft/matrix.ts (pure)
export function draftSeatMatrix(config: string): DraftSeatMatrix;
export function applySeatMatrix(
  config: string,
  input: SeatMatrixInput,
): { ok: true; config: string } | { ok: false; code: 'config_draft_invalid' };

// draft/results.ts (pure)
export interface ResultChange {
  path: string;
  old: Json | null;
  new: Json | null;
}
export interface ChangedCandidate {
  id: string;
  note: string;
  changes: ResultChange[];
}
export interface ChangedResults {
  /** null: a loader error, a file error or a gap; nothing can be accepted. */
  changed: ChangedCandidate[] | null;
  total: number;
  gaps: number;
}
export interface SourceTexts {
  content: string;
  candidates: string;
  openPoints: string | null;
}
export interface CheckInput {
  driveCode: string;
  version: number;
  config: string;
  candidates: string;
  openPoints: string | null;
  areaCodes: AreaCodes;
  source: SourceTexts;
}
export function changedResults(input: CheckInput): ChangedResults;
export function acceptedCandidates(
  input: CheckInput,
  ids: readonly string[],
):
  | { ok: true; candidates: string; accepted: ChangedCandidate[] }
  | { ok: false; code: 'config_draft_not_acceptable' | 'config_draft_result_unknown' };
// draft/check.ts: checkDraft(input: CheckInput) (new key `source`; the caller gives it)

// draft/compare-source.ts (pure)
export function changedOutsideEditor(source: SourceTexts, draft: SourceTexts): string[]; // paths, at most 20

// draft/store.ts: also
export function saveSeatMatrix(
  trx: Trx,
  input: { id: string; revision: number; actorId: string; matrix: SeatMatrixInput },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>>;
export function acceptResults(
  trx: Trx,
  input: {
    id: string;
    revision: number;
    actorId: string;
    ids: readonly string[];
    areaCodes: AreaCodes;
  },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; accepted: ChangedCandidate[] }>>;
export function moveDraftVersion(
  trx: Trx,
  input: { id: string; revision: number; actorId: string },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow }>>;
/** 1 read, as now, and the 3 texts of the source version: `sourceContent` becomes `source.content`. */
export function readDraftFiles(
  db: Db,
  id: string,
): Promise<
  | { draft: DraftRow; candidates: string; openPoints: string | null; source: SourceTexts }
  | undefined
>;
// DRAFT_LIMITS gets `sendsPerDay: 20`.

// draft/send.ts
export interface SendView {
  id: string;
  state: RequestState;
  version: number;
  requestedBy: string;
  requestedAt: Date;
  finishedAt: Date | null;
  resultCode: ResultCode | null;
  expectedVersion: number | null;
  versionStored: boolean; // R31
}
export function sendDraft(
  trx: Trx,
  input: { id: string; revision: number; actorId: string; reason: string; areaCodes: AreaCodes },
  limits?: { sendsPerDay: number }, // default DRAFT_LIMITS
): Promise<DraftOutcome<{ requestId: string; draft: DraftRow; contentHash: string }>>;
export function cancelSend(
  trx: Trx,
  input: { id: string; requestId: string },
): Promise<DraftOutcome<{ draft: DraftRow }>>;
/** The newest request, the state of the drive database and `newerVersion` (see "Routes"). */
export function readSend(
  db: Db,
  draft: Pick<DraftRow, 'id' | 'driveCode' | 'version' | 'state' | 'source'>,
): Promise<{
  request: SendView | null;
  database: 'none' | 'creating' | 'ready' | 'failed';
  newerVersion: number | null;
}>;

// draft/writers.ts
export function draftWritersOf(
  trx: Trx,
  version: { driveCode: string; version: number; contentHash: string },
): Promise<ReadonlySet<string>>; // staff IDs, lower case
/** The source of the draft of a version, from its newest request (in `/publish`). null: no draft. */
export function versionOrigin(
  db: Db,
  version: { driveCode: string; version: number; contentHash: string },
): Promise<{ sourceDrive: string; sourceVersion: number } | null>;

// publish/files.ts (in `/publish`)
export type VersionFileName = 'config' | 'candidates' | 'open-points';
export function readVersionFile(
  db: Db,
  input: { driveCode: string; version: number; name: VersionFileName },
): Promise<{ fileName: string; bytes: Uint8Array } | undefined>;

// recorder-entry.ts
export interface RecorderSettings {
  databaseUrl: string;
  reservedDriveCodes: ReadonlySet<string>;
}
export function loadRecorderSettings(env: NodeJS.ProcessEnv): RecorderSettings; // ConfigError with names
export function openRecorder(
  settings: RecorderSettings,
  deps: {
    log: RecorderLog;
    now?: () => Date;
    checkTimeoutMs?: number; // default 60 s
    runTimeoutMs?: number; // default 8 minutes (R28)
    workerUrl?: URL;
  },
): Promise<Recorder>; // throws RecorderRefused('not_record_login')
export interface Recorder {
  runOnce(): Promise<RunResult>;
  close(): Promise<void>;
}
export type RunResult =
  | { kind: 'idle' }
  | { kind: 'fault' }
  | { kind: 'lost' }
  | {
      kind: 'done';
      requestId: string;
      state: 'recorded' | 'refused' | 'failed' | 'queued';
      code: ResultCode | null;
    };
export type RecorderLog = (line: {
  event: string;
  level: 'info' | 'warn' | 'error';
  requestId?: string;
  draftId?: string;
  driveCode?: string;
  version?: number;
  code?: string;
  sqlState?: string;
}) => void;

// alert-entry.ts
export interface PendingAlert {
  id: string;
  kind: 'recorded' | 'published';
  driveCode: string;
  version: number;
  staffId: string;
  createdAt: Date;
}
export function pendingAlerts(db: Db, limit: number): Promise<PendingAlert[]>;
export function markAlerts(db: Db, ids: readonly string[]): Promise<void>; // withAuditContext, system

// @prb/staff
export function activeSuperAdmins(
  db: Kysely<StaffTables>,
): Promise<{ id: string; email: string }[]>;
/** Selects only `id, role, status`: the login prb_recorder has no other column. */
export function findStaffRoleAndStatus(
  db: Kysely<StaffTables>,
  id: string,
): Promise<{ id: string; role: StaffRole; status: StaffStatus } | undefined>;
```

SQL with `staff_account` is only in `packages/staff/src` (`staff-boundaries.test.ts`, TC-R1-07-07): the recorder
uses `findStaffRoleAndStatus`. Use the present type names of `@prb/staff` and `@prb/drive-config` where they differ from this text.

**`changedResults`, exact rules**

1. Run the loader and `runDrive` as `checkDraft` does. A status `invalid_config` or `invalid_file`,
   or 1 or more gaps: `changed: null`.
2. Each `Mismatch` of the report is 1 change: `path`, `old: expected`, `new: actual`.
   - `rules`: `new` is the list of the result with only `ruleId`, `outcome`, and `limits` for an entry
     whose expected entry has `limits`, in the draft or in the source (R32). `fieldErrors`: the same with
     `path`, `code` and `params`. An entry that the 2 expected lists do not have gets no `limits` and no
     `params`.
   - `fee` (the whole object): `new` is `{ code }` or `{ rowId, online }`, with `params` or `esahaj` only
     when the result has a value that is not `null`.
   - `fee.esahaj` with `actual: null`: `new: null`. The accept **deletes** the key.
3. R8: for a candidate whose result has an `esahaj` amount and whose `expected.fee` has amounts and no
   key `esahaj`: read the candidate with the same ID in `source.candidates`. When its
   `expected.fee.esahaj` is a number, add the change `{ path: 'fee.esahaj', old: <that number>, new:
<amount> }`. When the source configuration has `esahaj.enabled` false, add it with `old: null`.
4. `checkDraft` has the status `failed` when the list is not empty; `candidates.failed` is the
   number of candidates in the list. `drive-config check` and `record` do not have rule 3.

`acceptedCandidates` writes only the changed paths of the given IDs with `JSON.stringify(x, null, 2)` +
line end (the form of the candidate files), and then runs rule 1 again: `invalid_file` throws, because
it is a fault of the code.

**`changedOutsideEditor`, exact rules.** It returns each path that is different and not permitted.

- Configuration: the paths of SEC §5 step 6. `editWindow` can be present or absent. When the draft
  has it: its keys are `opensAt`, `closesAt`, `maxEdits`, `fields`, `categoryChanges`; `fields` and
  `categoryChanges` have the same presence and the same value as in the source (`changeEditWindow`
  writes exactly this); when the source has no edit window, both are absent. In `rules.fee.rows`:
  the same number of rows, the same IDs in the same order. An absent `esahaj` or `channels` counts as
  `{}`, because `changeFees` writes the object.
- Candidates: only `driveCode` and `version` of the root can be different. The list has the same IDs in
  the same order. In each entry `note`, `values`, `legacy` and `openPoint` have equal presence and equal
  value. `expected` has the same keys; the values can be different. In `expected.fee` the keys can
  be different only when 1 of the 2 has the form `{ code }`; else only `esahaj` can be missing or
  added, and missing only when the draft has `esahaj.enabled` false.
- Open points: equal canonical JSON, or both `null`.
- A text that is not JSON gives `['']`.

## Migration 0038, final SQL

`packages/db/migrations/central/0038_drive_config_record.sql`. The header comment says: R1-108 (2 of
2); each table; the login that writes; that `cli bootstrap` must run before; that no column is a
secret; that the runner adds the 3 audit triggers; the lock order; R19; the limits of the alert.

```sql
alter table drive_config_draft drop constraint drive_config_draft_state_check;
alter table drive_config_draft add constraint drive_config_draft_state_check
  check (state in ('open', 'sent', 'recorded', 'discarded'));
drop index drive_config_draft_one_open_key;
create unique index drive_config_draft_one_open_key on drive_config_draft (drive_code)
  where state in ('open', 'sent');

create table drive_config_record_request (
  id uuid not null default gen_random_uuid(),
  draft_id uuid not null,
  drive_code text not null,
  version integer not null,
  draft_revision integer not null,
  content_hash text not null,
  candidates_hash text not null,
  open_points_hash text,
  requested_by uuid not null,
  -- clock_timestamp: the requests of 1 draft are in the order of their inserts, also when a
  -- transaction waited for the lock of the draft.
  requested_at timestamptz not null default clock_timestamp(),
  reason text not null,
  state text not null default 'queued',
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  result_code text,
  expected_version integer,
  constraint drive_config_record_request_pkey primary key (id),
  constraint drive_config_record_request_draft_id_fkey
    foreign key (draft_id) references drive_config_draft (id) on delete restrict,
  constraint drive_config_record_request_requested_by_fkey
    foreign key (requested_by) references staff_account (id),
  constraint drive_config_record_request_drive_code_check
    check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
  constraint drive_config_record_request_version_check check (version between 1 and 999999),
  constraint drive_config_record_request_draft_revision_check check (draft_revision >= 1),
  constraint drive_config_record_request_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_candidates_hash_check
    check (candidates_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_open_points_hash_check
    check (open_points_hash ~ '^[0-9a-f]{64}$'),
  constraint drive_config_record_request_reason_check
    check (char_length(reason) between 1 and 1000 and reason !~ '[\u0001-\u001f\u007f-\u009f]'),
  constraint drive_config_record_request_state_check
    check (state in ('queued', 'running', 'recorded', 'refused', 'failed', 'cancelled')),
  constraint drive_config_record_request_attempts_check check (attempts between 0 and 1000),
  constraint drive_config_record_request_claimed_check
    check (state <> 'running' or claimed_at is not null),
  constraint drive_config_record_request_finished_check
    check ((finished_at is not null) = (state in ('recorded', 'refused', 'failed', 'cancelled'))),
  constraint drive_config_record_request_result_check
    check ((result_code is not null) = (state in ('refused', 'failed'))),
  constraint drive_config_record_request_result_code_check check (result_code in (
    'draft_not_sent', 'content_too_large', 'content_changed', 'requester_not_allowed',
    'drive_code_reserved', 'not_editable_changed', 'invalid_config', 'test_candidates_missing',
    'test_candidates_failed', 'check_timeout', 'drive_not_found', 'drive_not_ready',
    'version_conflict', 'version_gap', 'too_many_attempts')),
  constraint drive_config_record_request_expected_version_check
    check ((expected_version is not null) = (result_code is not distinct from 'version_gap')
      and (expected_version is null or expected_version between 1 and 1000000))
);
create unique index drive_config_record_request_one_live_key
  on drive_config_record_request (draft_id) where state in ('queued', 'running');
create index drive_config_record_request_claim_idx
  on drive_config_record_request (next_attempt_at, id) where state in ('queued', 'running');
create index drive_config_record_request_version_idx
  on drive_config_record_request (drive_code, version, content_hash);

-- Each insert, for each login: the person of the request is the super admin of the audit context,
-- and the request is for the present state of an open draft.
create function drive_config_record_request_check() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.requested_by::text is distinct from lower(nullif(btrim(
        current_setting('prb.actor_id', true)), ''))
      or btrim(current_setting('prb.actor_role', true)) is distinct from 'super_admin' then
    raise exception 'drive_config_record_request_actor_mismatch' using errcode = '42501';
  end if;
  perform 1 from public.drive_config_draft d
    where d.id = new.draft_id and d.state = 'open' and d.drive_code = new.drive_code
      and d.version = new.version and d.revision = new.draft_revision
    for share;
  if not found then
    raise exception 'drive_config_record_request_draft_mismatch' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_record_request_check() from public;
create trigger drive_config_record_request_check before insert on drive_config_record_request
  for each row execute function drive_config_record_request_check();

-- The states of a request. The login of the admin group: only queued to cancelled. The recorder:
-- the claim counts the try; an end keeps the count (the fence). An end state never changes.
create function drive_config_record_request_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user = 'prb_admin' then
    if old.state <> 'queued' or new.state <> 'cancelled' then
      raise exception 'drive_config_record_request_state' using errcode = '42501';
    end if;
    -- This login has no right on the column finished_at.
    new.finished_at := clock_timestamp();
  elsif session_user = 'prb_recorder' then
    if not (
      (old.state in ('queued', 'running') and new.state = 'running'
        and new.attempts = old.attempts + 1)
      or (old.state = 'running' and new.state in ('queued', 'recorded', 'refused', 'failed')
        and new.attempts = old.attempts)
    ) then
      raise exception 'drive_config_record_request_state' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function drive_config_record_request_guard() from public;
create trigger drive_config_record_request_guard before update on drive_config_record_request
  for each row execute function drive_config_record_request_guard();

-- The states of a draft for the 2 service logins. The request row changes first, then the draft.
create function drive_config_draft_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_request text;
begin
  if session_user not in ('prb_admin', 'prb_recorder') then
    return new;
  end if;
  if old.state <> 'open' and (new.config <> old.config or new.version <> old.version
      or new.revision <> old.revision or new.updated_by <> old.updated_by
      or new.updated_at <> old.updated_at) then
    raise exception 'drive_config_draft_not_open' using errcode = '42501';
  end if;
  if new.version <> old.version
      and (new.revision <> old.revision + 1 or new.config = old.config) then
    raise exception 'drive_config_draft_version' using errcode = '42501';
  end if;
  if new.state = old.state then
    if session_user = 'prb_recorder' then
      raise exception 'drive_config_draft_state' using errcode = '42501';
    end if;
    return new;
  end if;
  select r.state into v_request from public.drive_config_record_request r
    where r.draft_id = old.id and r.version = old.version and r.draft_revision = old.revision
    order by r.requested_at desc, r.id desc limit 1;
  if session_user = 'prb_admin' and (
      (old.state = 'open' and new.state = 'discarded')
      or (old.state = 'open' and new.state = 'sent' and new.revision = old.revision
        and new.config = old.config and v_request is not distinct from 'queued')
      or (old.state = 'sent' and new.state = 'open'
        and v_request is not distinct from 'cancelled')) then
    return new;
  end if;
  if session_user = 'prb_recorder' and old.state = 'sent' and (
      (new.state = 'recorded' and v_request is not distinct from 'recorded')
      or (new.state = 'open' and v_request in ('refused', 'failed'))) then
    return new;
  end if;
  raise exception 'drive_config_draft_state' using errcode = '42501';
end $$;
revoke all on function drive_config_draft_guard() from public;
create trigger drive_config_draft_guard before update on drive_config_draft
  for each row execute function drive_config_draft_guard();

-- An update of the test set: the draft is open (for the 2 service logins), and the person of the
-- audit context gets a writer row (for each login), as in 0037.
create function drive_config_draft_test_set_guard() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor text := lower(nullif(btrim(current_setting('prb.actor_id', true)), ''));
begin
  if new.draft_id <> old.draft_id or v_actor is null then
    raise exception 'drive_config_draft_actor_mismatch' using errcode = '42501';
  end if;
  if session_user in ('prb_admin', 'prb_recorder') then
    perform 1 from public.drive_config_draft d
      where d.id = old.draft_id and d.state = 'open' for share;
    if not found then
      raise exception 'drive_config_draft_not_open' using errcode = '42501';
    end if;
  end if;
  insert into public.drive_config_draft_writer (draft_id, staff_id)
    values (old.draft_id, v_actor::uuid)
    on conflict (draft_id, staff_id) do nothing;
  return new;
end $$;
revoke all on function drive_config_draft_test_set_guard() from public;
create trigger drive_config_draft_test_set_guard before update on drive_config_draft_test_set
  for each row execute function drive_config_draft_test_set_guard();

-- Each version of the login prb_recorder belongs to a request that runs now. Only the request row is
-- locked. The table check of 0008 already binds content_hash to the content.
create function drive_config_version_request() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user <> 'prb_recorder' then
    return new;
  end if;
  perform 1 from public.drive_config_record_request r
    where r.state = 'running' and r.drive_code = new.drive_code and r.version = new.version
      and r.content_hash = new.content_hash
    for share;
  if not found then
    raise exception 'drive_config_version_no_request' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_version_request() from public;
create trigger drive_config_version_request before insert on drive_config_version
  for each row execute function drive_config_version_request();

-- The same for the test set. xmin: the version row is from this transaction, so an old version never
-- gets a test set from this login. (The insert of the version must not be in a savepoint.)
create function drive_config_test_set_request() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user <> 'prb_recorder' then
    return new;
  end if;
  perform 1 from public.drive_config_version v
    join public.drive_config_record_request r on r.drive_code = v.drive_code
      and r.version = v.version and r.content_hash = v.content_hash
    where v.drive_code = new.drive_code and v.version = new.version
      and v.xmin = pg_current_xact_id()::xid and r.state = 'running'
      and r.candidates_hash = encode(sha256(convert_to(new.candidates, 'UTF8')), 'hex')
      and r.open_points_hash is not distinct from
        encode(sha256(convert_to(new.open_points, 'UTF8')), 'hex')
    for share of r;
  if not found then
    raise exception 'drive_config_test_set_no_request' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_test_set_request() from public;
create trigger drive_config_test_set_request before insert on drive_config_test_set
  for each row execute function drive_config_test_set_request();

-- The alerts (owner answer Q8). 1 row for each person who is an active super admin at this moment.
-- No unique key on the version: a version that becomes live again gives new rows.
-- The ID is the job ID of the message. There is no foreign key to the version: a row must not stop
-- the clean-up of a test system.
create table drive_config_alert (
  id uuid not null default gen_random_uuid(),
  kind text not null,
  drive_code text not null,
  version integer not null,
  staff_id uuid not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint drive_config_alert_pkey primary key (id),
  constraint drive_config_alert_kind_check check (kind in ('recorded', 'published')),
  constraint drive_config_alert_staff_id_fkey foreign key (staff_id) references staff_account (id)
);
create index drive_config_alert_pending_idx on drive_config_alert (created_at, id)
  where processed_at is null;

-- An alert is processed 1 time: the mark goes only from null to a time, for each login.
create function drive_config_alert_guard() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.processed_at is not null or new.processed_at is null then
    raise exception 'drive_config_alert_processed' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function drive_config_alert_guard() from public;
create trigger drive_config_alert_guard before update on drive_config_alert
  for each row execute function drive_config_alert_guard();

create function drive_config_alert_recorded() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  insert into public.drive_config_alert (kind, drive_code, version, staff_id)
    select 'recorded', new.drive_code, new.version, s.id from public.staff_account s
      where s.role = 'super_admin' and s.status = 'active';
  return null;
end $$;
revoke all on function drive_config_alert_recorded() from public;
create trigger drive_config_alert_recorded after insert on drive_config_version
  for each row execute function drive_config_alert_recorded();

create function drive_config_alert_published() returns trigger
  language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if new.state <> 'published' or (TG_OP = 'UPDATE' and old.state = 'published') then
    return null;
  end if;
  insert into public.drive_config_alert (kind, drive_code, version, staff_id)
    select 'published', new.drive_code, new.version, s.id from public.staff_account s
      where s.role = 'super_admin' and s.status = 'active';
  return null;
end $$;
revoke all on function drive_config_alert_published() from public;
create trigger drive_config_alert_published after insert or update on drive_config_publish
  for each row execute function drive_config_alert_published();

-- The persons of a publish row (owner answer Q9): the IDs of all persons who ever
-- prepared, approved or published the version. decided_by of a refused version is a person who
-- refused it, not one who approved it, so this person is not added. A new prepare or a new publish writes other persons into
-- these columns; a person who took part can still never approve the re-check of the version. Only
-- this trigger writes the column: a value of the statement has no effect, for each login, and a
-- person never goes away.
alter table drive_config_publish add column persons uuid[] not null default '{}';

create function drive_config_publish_persons() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare
  v_persons uuid[] := array[new.prepared_by, new.published_by,
    case when new.state <> 'refused' then new.decided_by end];
begin
  if TG_OP = 'UPDATE' then
    v_persons := v_persons || old.persons;
  end if;
  new.persons := array(select distinct p.id from unnest(v_persons) p (id)
    where p.id is not null order by p.id);
  return new;
end $$;
revoke all on function drive_config_publish_persons() from public;
create trigger drive_config_publish_persons before insert or update on drive_config_publish
  for each row execute function drive_config_publish_persons();
-- The present rows: the trigger adds the persons.
update drive_config_publish set state = state;

revoke all on drive_config_record_request, drive_config_alert
  from public, prb_app, prb_admin, prb_read, prb_otp_dir, prb_recorder;

grant select on drive_config_record_request to prb_admin;
grant insert (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash,
  open_points_hash, requested_by, reason) on drive_config_record_request to prb_admin;
grant update (state) on drive_config_record_request to prb_admin;
grant update (version) on drive_config_draft to prb_admin;
grant update (candidates) on drive_config_draft_test_set to prb_admin;

grant select on drive_config_alert to prb_app;
grant update (processed_at) on drive_config_alert to prb_app;

grant select on drive_config_record_request, drive_config_draft, drive_config_draft_test_set,
  drive_config_draft_writer, drive_database, district, subdivision, drive_config_version,
  drive_config_test_set to prb_recorder;
grant select (id, role, status) on staff_account to prb_recorder;
grant insert (drive_code, version, content_hash, content, rules_version)
  on drive_config_version to prb_recorder;
grant insert (drive_code, version, candidates, open_points) on drive_config_test_set to prb_recorder;
-- INSERT only: insertEvent of @prb/audit has no RETURNING.
grant insert on audit_event to prb_recorder;
grant update (state, attempts, next_attempt_at, claimed_at, finished_at, result_code,
  expected_version) on drive_config_record_request to prb_recorder;
grant update (state) on drive_config_draft to prb_recorder;
```

**State of this SQL.** On 2026-12-24 this file was applied after 0001 to 0037 with the migration command (so with
the audit triggers of the runner) on an empty PostgreSQL 16 with the 7 logins. These steps were run by hand
and gave the result of this plan: the draft, the request and the send as `prb_admin`; the claim, the fence, the
insert of the version and the test set and the end as `prb_recorder`; a version with no `running` request, with
another hash, a test set with another text and a test set in a later transaction (`42501`); the alerts for a
record and for `published -> superseded -> published`; the mark of an alert as `prb_app`, and a second mark
(`42501`). `audit_trigger_problems()` had no row. This does not replace the tests of Task 2.

**Effects to know**

- `requested_at` uses `clock_timestamp()`: the "newest request" of the guard is then the last insert.
- The trigger `drive_config_draft_test_set_guard` runs for each login. A test that changes the test set
  as `prb_migrator` must set `prb.actor_id`.
- The 2 request triggers look only at the login `prb_recorder`: the command and the present tests do not
  change. A test that inserts a version as `prb_recorder` first needs a `running` request.
- The alert rows are written with the rights of the function owner; the recorder and the admin group have
  no insert right. `prb_admin` has the rights of `prb_app` on the alert table (membership): see "Limits".
- Each insert of a version, also by the command, now has 1 alert row for each active super admin and
  1 `audit_change` row for each of them.
- No column goes into a redaction list, and `APPLICATION_LOGINS` does not change.

## The login `prb_recorder`

`bootstrapRoles` (`packages/db/src/roles.ts`) gets the login at the 6 places of `prb_otp_dir`: the
create block, the attributes, the name list of the membership clean-up, `set_config`, the password,
`grant connect on database prb_central`. No membership. `RolePasswords` gets
`PRB_RECORDER_PASSWORD: string`. `run-cli.ts`: the schema, `collectSecrets` (the password and the
password of `RECORDER_DATABASE_URL`), `runBootstrap`. A drive database gives it no `connect`. The
bootstrap must run before 0038.

## Routes of the admin group

All in `apps/api/src/drive-draft/`, except the files (`drive-publish`). A caller with no session gets 401,
a role outside the list 403 `forbidden`; both with no audit event. `:id` is a UUID, else 404. Each body
has the global pipe (an unknown key gives 400). The answer `DraftBody` is the present one with the 3 new
keys of the table below.

| Route                                                          | Roles                        | Body                                             | Answer 200                                                       | Audit action                                         |
| -------------------------------------------------------------- | ---------------------------- | ------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------- |
| `POST :id/seat-matrix`                                         | super admin                  | `{ revision, kinds, posts }` (`SeatMatrixInput`) | `DraftBody`                                                      | `drive_config_draft.saved` with `part: 'seatMatrix'` |
| `GET :id/seat-matrix`                                          | both                         | none                                             | `{ revision, state, matrix: DraftSeatMatrix }`                   | `drive_config_draft.read` with `part: 'seatMatrix'`  |
| `GET :id/results`                                              | both                         | none                                             | `{ revision, total, gaps, changed: ChangedCandidate[] \| null }` | `drive_config_draft.results_read`                    |
| `POST :id/results/accept`                                      | super admin                  | `{ revision, reason, candidateIds }`             | `DraftBody`                                                      | `drive_config_draft.results_accepted`                |
| `POST :id/send`                                                | super admin, factor of 300 s | `{ revision, reason }`                           | `DraftBody`                                                      | `drive_config_draft.sent`                            |
| `POST :id/send/cancel`                                         | super admin                  | `{ requestId }`                                  | `DraftBody`                                                      | `drive_config_draft.send_cancelled`                  |
| `POST :id/next-version`                                        | super admin                  | `{ revision }`                                   | `DraftBody`                                                      | `drive_config_draft.version_moved`                   |
| `GET admin/v1/drives/:driveCode/versions/:version/files/:name` | `config.read` of the drive   | none                                             | the file                                                         | `drive_config.file_downloaded`                       |

New keys of `DraftBody`:

- `request: null | { id, state, version, requestedBy: Person, requestedAt, finishedAt, resultCode, expectedVersion, versionStored }`
  (the newest request; the reason is not in it).
- `database: 'none' | 'creating' | 'ready' | 'failed'`.
- `newerVersion: number | null`: the highest recorded version of the drive code, when it is higher than the
  source version (source of the same code) or 0 (source of another code). `null` for the state `recorded`.
  When `newerVersion >= version` and the draft is `open`: with a source of the same drive code, the page
  shows "Bring to version n"; with a source of another code, it says "Version n of this drive exists now.
  Discard this draft and start a new one from version n." (R13).

`DraftSummary.state` has the 4 states; the list has the `open` and `sent` drafts.

**DTO limits.** `kinds`: at most 40 (the 21st must reach the check). `posts`: at most 60. `cells`: at most 6.
`horizontal`: at most 40. `code`, `kind`, `post`, `category`: text of at most 64. Names: 400. A number:
`IsAmount`, or `null`. `candidateIds`: 1 to 1000 texts of 1 to 64 characters; a double ID gives 400
(`ArrayUnique`). `reason`: `IsOptional` as in the discard, then R24 and `checkReason`.

**Error codes** (new members of `HttpErrorCode`; the 422 and 409 codes have no detail key):

| Code                          | Status | Cause                                                                                 |
| ----------------------------- | ------ | ------------------------------------------------------------------------------------- |
| `approver_changed_draft`      | 403    | The person changed or sent the draft of this version                                  |
| `config_draft_send_closed`    | 409    | The request is not `queued`, its version is recorded, or it is not the newest one     |
| `config_draft_version_free`   | 409    | The version of the draft is still free: no move is necessary                          |
| `config_draft_not_passed`     | 422    | The check of the send is not `passed`                                                 |
| `config_draft_not_acceptable` | 422    | A loader error, a file error or a gap: nothing can be accepted                        |
| `config_draft_result_unknown` | 422    | An ID that is not in the list of the changed results                                  |
| `config_draft_send_limit`     | 429    | 20 sends of the person in 24 hours; with `Retry-After`, as the day limit of the start |

Present codes: `config_draft_not_found` 404, `config_draft_changed` 409, `config_draft_closed` 409 (each write of
a draft that is not `open`), `drive_exists` 409 (the next version of a draft from another drive),
`config_draft_invalid` 422, `config_draft_too_large` 422, `reason_required` and
`reason_too_long` 422, `second_factor_required` 403, `payload_too_large` 413, `version_not_found` 404,
`file_not_found` 404 (a name outside the closed list).

**Audit values.** `results_accepted`: the reason; `oldValue { revision }`, `newValue { revision, results:
[{ id, changes: [{ path, old, new }] }] }`. `sent`: the reason; `newValue { requestId, driveCode, version,
revision, contentHash, sourceDrive, sourceVersion }`. `send_cancelled`: `newValue { requestId }`. `version_moved`: `oldValue` and
`newValue` `{ version, revision }`. `file_downloaded`: object `drive_config`, `<code>/<version>`, `newValue
{ name, sha256 }`. The save of the matrix has the old and the new matrix (`DraftSeatMatrix`).

**`seatMatrixBody`** (`apps/api/src/drive-draft/matrix-body.ts`):

```ts
export const MATRIX_BODY_MAX_BYTES = 512 * 1024;
const MATRIX_PATH = /^\/admin\/v1\/drive-drafts\/[^/]+\/seat-matrix\/?$/;
export function seatMatrixBody(req: Request, res: Response, next: NextFunction): void;
```

It calls `next()` for each other method or path. Else: a `content-type` that is not `application/json`, or a
`content-encoding` that is not `identity`, gives `UnsupportedMediaTypeException`; a declared or real length
above the limit gives `PayloadTooLargeException` and the rest is not read; then `req.body` is
`JSON.parse` of the UTF-8 text (a fatal decoder; a fault, or a value that is not an object, gives
`BadRequestException`). The parser of Nest finds the request read and keeps `req.body` (`body-parser`
2.4.0, `lib/read.js`). Take the byte reader out of `helpdesk/raw-body.ts` into `apps/api/src/http/limited-body.ts`
(`readLimitedBody(req, maxBytes, done)`) and use it 2 times. In `app.factory.ts`: 1 import and the line
`app.use(seatMatrixBody);` after the helpdesk line. The path must also match with `%`-text and capital letters
as the router does: use the flag `i`.

**The order in 1 transaction of `sendDraft`:** `lockDraft` (the row lock, `open`, the revision) ->
the day limit (R29, else `config_draft_send_limit`) -> `checkDraft` with the source texts (`passed`, else
`config_draft_not_passed`) -> the request insert (the hash of
the check, SHA-256 of the 2 stored texts) -> `update drive_config_draft set state = 'sent'`. The
area codes are read before the transaction with `listAreaMasters`. `cancelSend`: lock the draft row ->
state `sent`, else `config_draft_send_closed` -> `select ... where id = $ and draft_id = $ and state = 'queued' for
update` (0 rows: `config_draft_send_closed`) -> an own statement: the version of the request is recorded (R31):
`config_draft_send_closed` -> `update ... set state = 'cancelled'` -> the draft `open`.

**Sizes.** `saveSeatMatrix`, `acceptResults` and `moveDraftVersion` check the UTF-8 length of each new text before
the update: the configuration at most 1,048,576 bytes and the candidates at most 8,388,608 bytes, else
`config_draft_too_large`. So the check of the table never gives a 500.

**`moveDraftVersion`:** `lockDraft`; the highest version of `drive_code`; when it is lower than `draft.version`:
`config_draft_version_free`; a source of another drive code: `drive_exists` (R13); new version = highest + 1 (above 999999: `config_draft_invalid`). Write
`version`, `rules.version` (`<code>.v<n>`) and `version` of the candidate file with a helper that
`startTexts` also uses; then 1 update of the test set and 1 update of the draft with `config`,
`version`, `revision + 1`, `updated_by`.

## Console pages and the form contract

| Page                                     | Who           | Content                                                                                                           |
| ---------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/seat-matrix`                           | super admin   | The drafts, each with a link to its matrix; the text that says how to start a draft                               |
| `/drives/config-drafts/<id>/seat-matrix` | `config.read` | The entry form (super admin, `open`), else the values as text                                                     |
| `/drives/config-drafts/<id>/results`     | `config.read` | Each changed result: ID, note, old, new; the accept form for a super admin with an `open` draft                   |
| `/drives/config-drafts/<id>/send`        | `config.read` | The check, the state of the drive database, the operator step, the newer version; the send form for a super admin |
| `/drives/config-drafts/<id>`             | as now        | Also: the state of the request with its text, the cancel form, "Bring to version n", links to the 3 pages         |
| `/drives/<code>/versions/<n>`            | as now        | Also: the 3 file links with the note of Q3, the writer texts of Q1                                                |

Each form posts to `/drives/config-drafts/<id>/act` with the present hidden fields (`action`, `token`,
`revision`). New actions: `seat-matrix`, `accept`, `send`, `cancel`, `next-version`. `EditAction` does not get
them. After a success: 303 to the page with `?notice=<action>-saved`. No value of a form goes into a URL.

| Action         | Fields                                                                                                                                                                                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seat-matrix`  | `kinds` (count), `seat-kind-<k>-code`, `-nameEn`, `-nameBn`; `posts` (count), `seat-<p>-post` (hidden), `seat-<p>-split` (checkbox), `seat-<p>-<c>-category` (hidden), `seat-<p>-<c>-seats`, `seat-<p>-<c>-h-<k>`, `seat-<p>-<c>-g-M`, `-g-F`, `-g-T`; `step`: `save`, `add-kind`, `remove-kind-<k>` |
| `accept`       | `id` (1 checkbox for each candidate, many values), `reason`; `step`: `selected` or `all` with the hidden list `shown`                                                                                                                                                                                |
| `send`         | `reason`, `code` (6 digits, can be empty)                                                                                                                                                                                                                                                            |
| `cancel`       | `requestId`                                                                                                                                                                                                                                                                                          |
| `next-version` | none                                                                                                                                                                                                                                                                                                 |

- `<k>`, `<p>`, `<c>` are indexes from 0. The route reads only the names of the contract, by index, as
  `fieldNames` does now: an unknown field has no effect. A bad count, `step` or hidden value gives 400, as
  now. An empty number field is `null`; a text that is not 1 to 7 digits `0` to `9` gives the
  present sentence "Enter a number with the digits 0 to 9" and 422 with `valuesPage`, and nothing is stored.
- An empty kind row (code and both names empty) is not sent. A double code or an empty name is a form
  error at the kind.
- "Save" is the first submit button of the form. `add-kind` also saves the typed values; it shows 1
  empty row more with `?rows=<n>` (n at most 21). Beside "Remove" of a kind the page has the number of seats
  that it takes away ("This removes 1 seat of MSP").
- The matrix is 1 form. 5 posts or less: each table is open. 6 or more: each post is a `<details>` with the name
  and the total in the `<summary>`. A `<details>` with an error has `open`. Each input has a visible
  label (the present a11y rule); a wide table scrolls in its own box.
- `all` accepts exactly the IDs in `shown`: the API compares each ID with the present list, and the revision
  stops an old page.
- **The send with the factor (R12).** The form always has the code field with the text "Type the code of
  your authenticator app when your last code is older than 5 minutes." The route: (1) check the form; (2)
  with a code: `renewSecondFactor(token, forward, code)`; 401 `second_factor_invalid`, 409
  `enrolment_required` and 429 are errors of the code field and stop here; (3) the send. The answer 403
  `second_factor_required` is an error of the code field, never "no access": `draftOutcome` reads the code
  before the status. A 429 `config_draft_send_limit` has its own text. `SendForm` is a plain form in each
  case (no `fetch`, no JSON answer); with script it only checks the empty reason first, as `DraftForm` does.
  With an error of the code field: 422 `valuesPage` with the error, the typed reason as text, and a small
  form (new optional key `retry` of its input) with the hidden fields and the hidden reason, an empty code
  field with a visible label and the button "Send". So 1 path keeps the typed reason, with and without
  script. The page never has the typed code.
- **Text of the operator step** (`database: 'none'`), only in `apps/console`: "An operator must make the database of
  the drive first: `pnpm --filter @prb/db cli create-drive <code>`. Then send the draft again." For
  `creating` and `failed`: "The database of the drive is not ready. An operator must read entry 28 of the
  runbook." The page has no button, no host name and no login name for this.
- **Result texts:** 1 entry in `DRAFT_TEXT.requestResults: Record<ResultCode, { what: string; next: string; who:
string }>`. A code that is not known: "The draft was not recorded. Give the request ID to the technical
  team." `refused` and `failed` always add "The draft is open again. Nothing is recorded." The page shows
  the result only of the newest request.
- A waiting request shows the time of the send and the wait time in minutes ("Waits for 12 minutes").
- **Q1 on the version page.** The API view `VersionView` gets `decision: { mine: 'preparer' | 'writer' | null;
anySuperAdminLeft: boolean }` for the state `prepared`, else `null`. `versionControls` gives the new result
  `'changed_draft'` for `writer`. `anySuperAdminLeft` is false when each ID of `activeSuperAdmins` is the
  preparer or a writer; the page then says that another super admin account is necessary.
- **Source on the version page.** `VersionView` gets `origin: { sourceDrive, sourceVersion } | null`
  (`versionOrigin`; `null` for a version from the command). For each state the page says "This version comes
  from version 1 of kp_cons_2024." When the source is the same drive and is older than the version before
  this one: "It does not contain the changes of versions 2 to 3." with the link to the comparison. So
  the approver sees that an old version is the base, not only the sender.
- **Q3 note:** "The technical team adds these 3 files to git after the publish. The publish does not wait
  for it. `open-points.json` is for all drives: do not replace newer points. Format the files with `pnpm exec
prettier --write <file>`." It never says that a file is in git.

## The recorder

**Package part** (`packages/drive-config/src/recorder/`). `runOnce` on 1 pinned connection:

1. **Claim**, in `withAuditContext` (`actorId: null`, `actorRole: 'system'`, `ip: null`), read committed: the
   `update ... from (select ... for update skip locked limit 1)` of SEC §3 with `returning` of all columns.
   No row: `idle`. The `attempts` value is the fence. It commits before a text is parsed.
2. The draft row, the test set row. State `sent`, code, version, revision equal: else `draft_not_sent`.
   Sizes with `octet_length` before a read of the text: `content_too_large`. The 3 hashes:
   `content_changed`.
3. **Equal version?** The version row of the code and the version: the same content hash and a test set
   with the 2 equal hashes -> end `recorded` (no new version, no `drive_config.recorded` event). Another row, or
   no test set -> `version_conflict`.
4. `attempts > 5`: end `failed`, `too_many_attempts`.
5. The requester (`findStaffRoleAndStatus` of `@prb/staff`), the reason with `recordOptions(actor, reason)` (move
   this function to `src/record-options.ts`; `record-command.ts` imports `loadMigrationConfig`):
   `requester_not_allowed`. The reserved codes: `drive_code_reserved`.
6. The source version: its content hash is the SHA-256 of its content and is `source_content_hash`, and it has a
   test set; else `not_editable_changed`. A request for a version above 1 whose source is another drive code:
   `not_editable_changed` (R27).
7. **The worker thread** (`check-worker.ts`) gets the 6 texts, the code, the version and the area
   codes. It runs `changedOutsideEditor` (`not_editable_changed`), then `prepareRecord` with the path
   `<code>/v<version>.json` and `changedResults` (an open change, also of R8 and R32, is `test_candidates_failed`), then
   the loader with the area codes (`invalid_config`). Options: `resourceLimits: { maxOldGenerationSizeMb:
512 }`, `env: {}`, `stdin: false`; 60 s, then `terminate()`. A time-out, an error or an exit with no
   answer: `check_timeout`. Its content hash must be `content_hash`, else `content_changed`.
8. The session lock 7265 (`lock_timeout` 120 s) -> the drive state (`none`: `drive_not_found`; not `ready`:
   `drive_not_ready`) -> `recordVersion` of `record-version.ts` with `requestId` in the audit context. Its
   transaction first calls `before(trx)`: the recorder locks the request row there (R26; no row: `lost`, and
   the transaction rolls back). Then the insert, or `version_gap` with `expected`, or an equal version that
   came in between (step 3 again).
9. **End**, 1 `withAudit` transaction: `select ... from drive_config_draft ... for update`; `update` of the
   request with `where id = $ and state = 'running' and attempts = $` (0 rows: roll back, `lost`); `update` of
   the draft to `recorded` or `open`; the event `drive_config_draft.recorded` or `.record_refused`
   (`actorRole: 'system'`, `actorId` = the sender, the request ID, `newValue { driveCode, version, sourceDrive,
sourceVersion, resultCode }`). For `draft_not_sent` with a draft that is not `sent`, only the request changes.
10. **A fault** (no connection, SQLSTATE class 08, 53, 57, `55P03`, `40001`, `40P01`, `42501`, or an unexpected
    error): when the connection works, `running -> queued` with `next_attempt_at = now() + attempts * 1 minute`
    in `withAuditContext` (no event, as the claim, R19); else nothing, and the claim is stale after 10
    minutes. When the version is stored, the claim always stays `running` (R31). Log: 1 line with the SQLSTATE or the connection code. Result `fault`.
11. **The total limit** (R28). The pool has `statementTimeoutMs: 150_000` (`openDatabase` of `@prb/audit`).
    `runOnce` races the steps against `runTimeoutMs`. At the limit: 1 error line `recorder_run_timeout`, the
    worker thread ends, the old pool gets `destroy()` with no wait (its client can hang), the next run
    opens a new pool, result `fault`. A late result or error of the old run is caught and writes nothing.

`Version` and `PreparedRecord` stay in 1 place: `record-version.ts` exports `Version`, `LOCK_KEY`, `driveState`,
`insertVersion` and `recordVersion(db, record, { actor, reason, requestId?, backfill: boolean, before?: (trx) =>
Promise<void> })`. `record.ts` calls it with
`backfill: true`; the recorder with `false`, which gives `version_conflict` for a missing test set.
`prepareRecord` moves to `src/prepare-record.ts`. `record.ts` exports the same names as now.

**`loadRecorderSettings(env)`:** `MIGRATION_DATABASE_URL` present (also empty): `ConfigError(['MIGRATION_DATABASE_URL'])`.
`RECORDER_DATABASE_URL`: necessary, `parseConnectionUrl`. `RECORDER_RESERVED_DRIVE_CODES`: necessary, a list with
commas, each one in the form of a drive code. Absent or a wrong code: `ConfigError`. Empty is valid, and
`openRecorder` then writes 1 warn line `recorder_no_reserved_codes`.
`openRecorder` reads `pg_has_role(session_user, 'prb_owner', 'MEMBER')` (must be false) and
`has_table_privilege(session_user, 'public.drive_config_version', 'INSERT')` (must be true); else
`RecorderRefused` with the code `not_record_login`. A refused connection at the start is not a stop: the app tries
again (TC-R1-108-80).

**App part** (`apps/recorder/src`): `config.ts` (`loadRecorderConfig`: settings of the package, `LOG_LEVEL`,
telemetry), `app.ts` (`startRecorder(config, deps): Promise<{ close(): Promise<void> }>`: a loop of `runOnce`; after
`done` at once again, after `idle` 5 s, after `fault` 15 s), `main.ts` (as `apps/worker/src/main.ts`: `ConfigError` ->
the names on stderr, exit 1; `not_record_login` -> 1 log line, exit 1; `stopOnSignals`). `close()` stops the wait,
lets the running step end for at most 8 s, else terminates the worker thread and destroys the pool: the
claim is then stale and gets a new try. No HTTP server, no Redis, no port. Service name
`prb-recorder` (add it to the union in `packages/telemetry/src/telemetry.ts:35`).

**Telemetry** (`telemetry.ts`, added after the item gate, finding 9; design §17.1; TC-R1-108-146, -147). `main.ts` gives
the handle to `startRecorder`. Each run has 1 root span `recorder.run` with `prb.recorder.result` and
`prb.recorder.code`, so its log lines and its queries have the trace. The counter `prb.recorder.runs` counts each run
and each failed try to connect by `prb.recorder.result`: `idle`, `fault`, `lost`, `queued`, `recorded`, `refused` or
`failed`. The runs with no request count too: they are the sign of life of a process with no port. There is no metric
for the age of the oldest waiting request, because no app has a gauge that reads the database.

`package.json` script `dev`: `node --env-file-if-exists=.env dist/main.js` with the own file `apps/recorder/.env`,
because the shared `.env` has the migration setting. `.gitignore` covers it already.

## The alert

- Queue `drive-alert`, scheduler each 60 s, 1 attempt (as `hold-check`). The processor
  `apps/worker/src/processors/drive-alert.processor.ts` calls `runDriveAlertJob(deps)` of
  `apps/worker/src/drive-alert.ts`.
- 1 run: `pendingAlerts(db, 200)` (oldest first) -> `activeSuperAdmins(db)` -> for each row: a person who is not
  active or not a super admin now gets no message, and the row is marked; else `notifier.enqueue({ templateCode,
channel: 'email', recipient, variables, purpose: 'drive_config_alert', jobId: row.id })`, then `markAlerts(db, [row.id])`:
  - `NotifyError('invalid_recipient')`: the address is bad (the staff rule accepts some addresses that the
    notifier refuses). 1 error line `drive_alert_refused` with the alert ID, the staff ID and the code, never
    the address; the row is marked, because each new try gives the same error; the next row follows.
  - Another `NotifyError` (a fault of the code, for example a template): 1 error line, the row stays, the next
    row follows. The row is not marked, so a corrected release sends it.
  - Each other error (the queue or the database), or an `enqueue` that does not answer in 10 s (a closed Redis
    can keep `queue.add` waiting): the row stays, 1 error line, the run ends, and the next run tries again.
- `worker.ts`: the job name goes into `jobNames` of the telemetry (else it is counted as `other`), the kind
  `drive_alert` into the closed union of `logFailures` (event `drive_alert_job_failed`).
- **No 2nd message:** BullMQ ignores a job ID that it has; `notification_log_job_id_key` stops a repeat after the
  finished job was removed; `createNotificationLogStore(db).exists(row.id)` before the enqueue avoids the
  warn line `notification_duplicate`.
- The job makes its own notifier and pool; it does not depend on `startDocuments`. `config.notify` is `null`: no
  scheduler run does work, and the start writes 1 warn line `drive_alert_disabled`. The rows wait.
- 2 templates in `EMAIL_NOTICES` (variables `driveCode`, `version`, `time`; plain text):
  - `staff_config_recorded_email`, subject "WBPRB: a configuration version was recorded": "Version {{version}} of the
    drive {{driveCode}} was recorded on {{time}}. You get this message because you are a super admin. If you do not
    know this change, open the version in the admin console and tell the technical team at once. Do
    not approve it."
  - `staff_config_published_email`, subject "WBPRB: a configuration version was published": "Version {{version}} of the drive
    {{driveCode}} was published on {{time}}. Candidates see it now. You get this message because you are a super
    admin. If you do not know this change, tell the technical team at once."
- `time` is `created_at` in IST with the present formatter of the notify variables.
- The alert is in the transaction of the record or the publish, and the send is not: a fault of the e-mail
  never stops a record or a publish.

## Limits to write down (design document and README)

- The second factor and the person of the audit context come from the API. A taken-over admin API passes both. It can
  choose the names, dates, posts, seats and fees of a new version.
- An attacker who controls **an API group or the worker** can also stop an alert. The candidate group and the
  worker have the login `prb_app`, which can mark an alert row and change `drive_config_publish` (0012), so
  it can publish a recorded version and hide it. The admin group has the same rights, and can also change
  a staff account. The mark goes only from null to a time, and the immutable audit log keeps each change.
  An own login for the worker is a proposal for a later item (see the notes for the
  lead).
- The guards do not stop the owner role.

## Commands

The section "Commands" of the first plan, and:

```
pnpm turbo run build --filter=@prb/drive-config...   # before each test of the recorder: the worker thread runs from dist
pnpm turbo run build --filter=recorder...
pnpm --filter recorder exec vitest run
pnpm --filter worker exec vitest run test/<file>
pnpm --filter @prb/notify exec vitest run test/templates.unit.test.ts
pnpm --filter @prb/staff exec vitest run
```

Each task ends with `pnpm lint && pnpm typecheck && pnpm format:check` and the full test command of each package
that it changed. Set `TEST_POSTGRES_URL=` and `TEST_REDIS_URL=` empty, as in the first plan.

## Task order

The numbers are the order of the work. An agent that works alone does 1 to 24.

| Wave | Tasks                                                                                                                      | Parallel in own worktrees?     |
| ---- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1    | 1 (login), 3 (codes), 4 (matrix functions), 5 (result functions)                                                           | Yes, all 4: they share no file |
| 2    | 2 (migration 0038; after 1)                                                                                                | Can run beside 3, 4 and 5      |
| 3    | 6 (entries and shared parts; after 2, 3, 4, 5)                                                                             | No                             |
| 4    | 7 (draft store), 12 (record modules), 16 (alert); each after 6                                                             | Yes, all 3                     |
| 5    | 8 (preparer rule; after 7), 9 (API matrix; after 7), 13 (recorder checks; after 7 and 12), 18 (console libraries; after 7) | Yes, all 4                     |
| 6    | 10 then 11 (after 9); 14 (after 13); 19 (after 18)                                                                         | The 3 lines are parallel       |
| 7    | 15 (files; after 8 and 11), 17 (the app; after 14), 20 (e2e harness; after 8, 14 and 19)                                   | Yes, all 3                     |
| 8    | 21 (results and send pages; after 11, 19 and 20)                                                                           | No                             |
| 9    | 22 (version page; after 15 and 21)                                                                                         | No                             |
| 10   | 23 (end to end; after all above)                                                                                           | No                             |
| 11   | 24 (documents)                                                                                                             | No                             |

Tasks 9, 10, 11 and 15 change the same files of `apps/api`, so they run one after another. The same is true for
Tasks 18, 19, 21 and 22 and the console libraries.

**File owners (so that parallel tasks share no file).** `packages/drive-config/package.json`: only Task 6.
`draft-entry.ts`, `draft/store.ts`, `draft/types.ts`: Task 6, then Task 7. `publish-entry.ts` and
`publish/{store,types}.ts`: Task 8, then Task 15 (only `publish-entry.ts`). `packages/repo-tests/src/drives-boundaries.test.ts`:
Task 6, then Tasks 7, 8 and 15. `packages/staff/src`: only Task 6. `packages/http`: only Task 3.
`packages/drive-config/src/tables.ts`: only Task 2. `.env.example` and `env-example.test.ts`: Task 1, then Task 17.
`README.md`: Task 17 (only the 2 numbers of the checks) and Task 24. `pnpm-lock.yaml`: Task 16 (worker dependencies),
then Task 17 (importer `recorder`); run `pnpm install --lockfile-only` again after a merge.
`apps/console/e2e/admin/services.ts`: Task 8 (1 login), then Task 20.

## Owners of the test cases

| Task | Cases (TC-R1-108-)                                 |
| ---- | -------------------------------------------------- |
| 2    | 108, 126                                           |
| 8    | 82, 83, 112, 130, 132, 133, 134, 135, 136          |
| 9    | 60, 61, 62, 63, 65, 98, 99, 100                    |
| 10   | 66, 67, 68, 69, 70, 71, 101, 102, 103, 131         |
| 11   | 72, 76, 104, 106, 109, 129                         |
| 13   | 75, 92, 93, 95, 97, 114                            |
| 14   | 73, 74, 77, 78, 79, 80, 94, 96, 107, 111, 127, 128 |
| 15   | 85, 86, 87                                         |
| 16   | 119, 120, 121, 122, 123, 124                       |
| 17   | 81, 117, 146, 147                                  |
| 19   | 64, 88                                             |
| 21   | 105, 110, 115, 116                                 |
| 22   | 113, 118, 125                                      |
| 23   | 84, 89                                             |

Tasks 1, 3, 4, 5, 6, 7, 12, 18, 20 and 24 own no case. Their tests have the ID of the case that they prepare
with a suffix, for example `TC-R1-108-99 (pure)`.

**Rule for each task:** write the tests with **each** assertion of the row of the test-case file; the steps below give only
the exact values that the row does not have. Commit 1: `test(red): <IDs>`. Then the code, then the green run, then
the code commit. Each commit has the attribution lines of the session.

---

## Task 1: The login `prb_recorder`

**Files**

- Modify: `packages/db/src/roles.ts`, `packages/db/src/run-cli.ts`, `.env.example` (new lines after line 113),
  `packages/repo-tests/src/env-example.test.ts` (only the exact lists at 55 and 249), `packages/test-world/src/{world.ts,index.ts,support.test.ts}`
- Modify (1 password or 1 list line each): `packages/db/test/support/{world,roles}.ts`, `packages/db/test/{admin-login,candidate-account,cli,other-server,roles,privileges}.test.ts`,
  `packages/audit/test/{anchor-job,chain-check-job,daily-copy,link-job}.test.ts`, `packages/summary/test/{copy,rebuild,statistics}.test.ts`,
  `packages/drive-config/test/support/world.ts`, `apps/api/test/no-migration.test.ts`

**Produces:** `RolePasswords.PRB_RECORDER_PASSWORD`; `AuditWorld.recorderUrl`; `ConfigWorld.adminGroupUrl` and
`ConfigWorld.recorderUrl`.

- [x] **Step 1: Failing tests** in `roles.test.ts`: `TC-R1-108-97 (login)`: `prb_recorder` has `LOGIN`, no `SUPERUSER`, `CREATEDB`,
      `CREATEROLE`, `REPLICATION`, `BYPASSRLS`; no membership; a second bootstrap removes `grant prb_owner to prb_recorder`; it connects to
      `prb_central` and gets `42501` for a drive database; an empty password gives a `ConfigError` with only the name
      `PRB_RECORDER_PASSWORD`. In `cli.test.ts`: the password and the password in `RECORDER_DATABASE_URL` are not in the output.
- [x] **Step 2: Run** `pnpm --filter @prb/db exec vitest run test/roles.test.ts test/cli.test.ts`. Expected: FAIL, role `prb_recorder` does not exist.
- [x] **Step 3: Commit** the red tests.
- [x] **Step 4: Code** as in "The login". Comment of the file: "The 7 roles". `.env.example`: `PRB_RECORDER_PASSWORD=` with a fake
      development value in the form of line 113. Update each caller of the list.
- [x] **Step 5: Run** the tests of `@prb/db`, `@prb/audit`, `@prb/summary`, `@prb/test-world`, `@prb/drive-config`, and
      `vitest run src/env-example.test.ts src/dev-stack.test.ts` of `@prb/repo-tests`. Expected: PASS. Commit `feat(db): the login prb_recorder`.

## Task 2: Migration 0038 (TC-R1-108-108, -126)

**Files**

- Create: `packages/db/migrations/central/0038_drive_config_record.sql`, `packages/db/test/drive-config-record.test.ts`
- Modify: `packages/drive-config/src/tables.ts` (the 2 tables, `DraftState`), `packages/db/test/drive-config-draft.test.ts`, and
  the lists: `admin-login.test.ts` (157-205), `audit-triggers.test.ts` (209, 220, 556, 840, 865), `delete-guard-refusal.test.ts` (376),
  `packages/audit/test/with-audit.test.ts` (193, 240), the 11 migration-name lists and the 3 counts of `duplicate-check.test.ts`
  (292: 20, 666: 19, 919: 15), `packages/repo-tests/src/audit-files` list if it fails

- [x] **Step 1: Failing tests** in `drive-config-record.test.ts`:
  - `TC-R1-108-108`: a table of steps with the login, the statement and the result. All refused steps of the row give `42501` and
    change no row; the good steps of "Migration 0038" pass in the order request, then draft. Also: `open -> sent` with no request;
    a cancel of a `running` request; `running -> recorded` with another `attempts`; a version change with no new revision.
  - `TC-R1-108-108 (shape)`: columns, defaults, constraint names, the 3 indexes of the request and the index of the alert, the 9 functions (owner, definer (not `drive_config_alert_guard`), `search_path`, no
    `EXECUTE` for `public` and the 5 login roles), the trigger names, `audit_trigger_problems()` is `[]`.
  - `TC-R1-108-97 (rights)`: the exact rights of `prb_recorder` read from the catalogue (pattern `candidate-account.test.ts:388`):
    exactly the grants of the SQL, no function, no sequence, no `delete`, no `truncate`. `select` on `audit_event` and `audit_change`: `42501`.
  - `TC-R1-108-95 (trigger)`: another person, the role `prb_admin`, an empty context: `42501`; the ID in capital letters passes.
  - `TC-R1-108-119 (trigger)` and `-120 (trigger)`: the rows of the alert for 2 active super admins, 1 disabled one, 1 PRB admin; an
    update `prepared -> approved` gives none; `awaiting_recheck -> published` gives 1 for each person;
    an update of a `published` row that keeps the state gives none; `published -> superseded -> published` gives 2 for each person. As `prb_app` and as `prb_admin`: `processed_at` from null to a time passes; a second change and a change to null give `42501`.
  - `TC-R1-108-126`: with the rows of the case, as `prb_recorder`. The command login inserts a version and a test set with no request, as now.
  - Each good step runs with the audit triggers of the runner on, also the alert insert inside a record (`prb_recorder`) and a publish (`prb_admin`).
  - `23514` for: a reason with a line break or with U+0085 (a reason with U+2028 and Bengali text passes: the range is fixed), 1001 characters, `result_code` with the state `recorded`, `version_gap` with no `expected_version`.
- [x] **Step 2: Run** `pnpm --filter @prb/db exec vitest run test/drive-config-record.test.ts`. Expected: FAIL, `relation "drive_config_record_request" does not exist`.
- [x] **Step 3: Commit** the red tests.
- [x] **Step 4: Write** the SQL of "Migration 0038, final SQL" and the types.
- [x] **Step 5: Correct `drive-config-draft.test.ts`**: the constraint text, the 2 new triggers, the index text; `update version` and `update candidates`
      are now column rights of `prb_admin` (the guard decides); the state `sent` is a permitted value; a second draft beside a `sent` one gives `23505`.
      Do not remove a refusal that is still true.
- [x] **Step 6: The lists.** Run the tests of `@prb/db`, `@prb/audit`, `@prb/summary`, `@prb/test-world`, `@prb/drive-config`. Only lines of this migration change.
      A test that counts all `audit_change` rows of a record or a publish gets the alert rows. Commit 1 `feat(db): the record request, the guards and the alerts (0038)`,
      commit 2 `test(db): the lists know 0038`.

## Task 3: The error codes

**Files:** Modify `packages/http/src/error.filter.ts`, `packages/http/test/` (the filter test).

- [x] **Step 1: Failing test** `TC-R1-108-72 (codes)`: each of the 7 new codes with its status (`config_draft_send_limit` with `Retry-After`) passes the filter with the body `{ error, requestId }` as
      the present draft codes do, with no detail key.
- [x] **Step 2: Run** `pnpm --filter @prb/http exec vitest run`. Expected: FAIL (type error or `internal_error`). Commit red.
- [x] **Step 3: Add** the 7 members with their comments. Run again: PASS. Commit `feat(http): the codes of the send of a draft`.

## Task 4: The pure functions of the seat matrix

**Files:** Create `packages/drive-config/src/draft/matrix.ts`, `packages/drive-config/test/draft-matrix.unit.test.ts`. The types `SeatMatrixInput` and
`DraftSeatMatrix` are in `matrix.ts`; Task 6 exports them.

- [x] **Step 1: Failing tests**
  - `TC-R1-108-60 (pure)`: `applySeatMatrix` with the values of SM1 on a configuration with the posts of SM1 gives the same `canonicalText` as `seatMatrixEdit`.
  - `TC-R1-108-99 (pure)`: `0` and `null` for a kind give the same text; a split post has `byGender` in 6 cells; SC with F 0 and seats 4, M 4 gives `{ M: 4 }`; a cell
    with 0 seats gives `byGender: {}` and the loader accepts it.
  - `TC-R1-108-62 (pure)`: options A, B, O give the 6 split categories; O only gives 5; cells of the other form, a missing category, a double category,
    an unknown post, a missing post and a post 2 times give `config_draft_invalid`.
  - `TC-R1-108-63 (pure)`: 21 kinds are stored; the loader gives `invalid_value` at `seatMatrix.horizontalKinds`. A cell with an unknown kind: `config_draft_invalid`.
  - `TC-R1-108-100 (pure)`: `draftSeatMatrix` shows UR 39, a text in place of a number (`null`), a cell with no `seats`, a matrix with the wrong form (the
    categories of the form, `null` seats) and never throws for 200 random trees.
  - `null` seats: the key `seats` is absent, so the check gives `missing` at the cell.
- [x] **Step 2: Run** `pnpm --filter @prb/drive-config exec vitest run test/draft-matrix.unit.test.ts`. Expected: FAIL, no module. Commit red.
- [x] **Step 3: Write** R3 to R6. Codes and names are trimmed as in `changePosts`. The posts are written in the order of root `posts`, the cells in the order of
      `verticalCategoriesOf(form)`, the kinds in the order of the input. Do not write a rule of the loader again: the check judges the numbers.
- [x] **Step 4: Run**: PASS. Commit `feat(drive-config): write and read the seat matrix of a draft`.

## Task 5: The pure functions of the results and of the source compare

**Files:** Create `packages/drive-config/src/draft/{results,compare-source}.ts`, `packages/drive-config/test/{draft-results,compare-source}.unit.test.ts`.

- [x] **Step 1: Failing tests**
  - `TC-R1-108-66 (pure)`: the full fee 160 rupees in `kp_cons_2024` v1: 195 total, 150 candidates, each with `fee.online` and `fee.esahaj` as the paths.
  - `TC-R1-108-68 (pure)`: accept 149, then 1: 1 open change, then `[]`; a deep compare shows that only the changed keys are new.
  - `TC-R1-108-101 (pure)`: e-Sahaj off: 193 candidates; after the accept no `null` in the text and `parse` is good; on again with 3000 paise: 193 changes at
    `fee.esahaj` with the source amount as `old`. A source with e-Sahaj off: `old: null`.
  - `TC-R1-108-70 (pure)`: a gap and a loader error give `changed: null`, and the accept gives `config_draft_not_acceptable`.
  - `TC-R1-108-103 (pure)`: an unknown ID and an ID with no change give `config_draft_result_unknown`.
  - Changes of `rules` (with and with no `limits`), `fieldErrors`, `fee` from amounts to `{ code }` and back: the accepted file passes.
  - `TC-R1-108-92 (pure)` and `-114 (pure)`: `changedOutsideEditor` is `[]` for a chain of all changes of `applyBasicChange`, `applySeatMatrix` and an accept, for each
    committed drive; it has the path for each case of the 2 rows, for an added root key, a changed `channels.online`, a changed order of the fee rows.
- [x] **Step 2: Run** the 2 files. Expected: FAIL, no module. Commit red.
- [x] **Step 3: Write** the 2 "exact rules" blocks. `changedResults` runs `loadDriveConfigText` and `runDrive` 1 time. Export 1 inner function that gives the report and the list,
      so that `checkDraft` (Task 6) does not run the candidates 2 times.
- [x] **Step 4: Run**: PASS. Commit `feat(drive-config): the changed results and the compare with the source`.

## Task 6: The entries and the shared parts of the store

**Files**

- Create: `packages/drive-config/src/{recorder-entry,alert-entry}.ts` (each only a header and `export {}`)
- Modify: `packages/drive-config/src/draft/{store,types,check,tree}.ts`, `draft-entry.ts`, `package.json` (exports `./recorder`, `./alert`),
  `packages/drive-config/test/{draft-store,draft-check.unit}.test.ts` (clean-up: requests and alerts first), `packages/staff/src/{store,index}.ts` and `packages/staff/test/store.test.ts`,
  `apps/api/src/drive-draft/drive-draft.service.ts` (only `source` of the read and of the check), `packages/repo-tests/src/drives-boundaries.test.ts`

**Produces:** `activeSuperAdmins`, `findStaffRoleAndStatus`, `readDraftFiles` with `source`, `checkDraft` with `source`, `withVersion(texts, { driveCode, version })` (in `tree.ts`), `MAX_CANDIDATES_BYTES`, `DRAFT_LIMITS.sendsPerDay`, the 2 empty entries.

- [x] **Step 1: Failing tests**
  - `TC-R1-108-94 (store)`: a `sent` draft (the state is set with SQL as the superuser) is in `listOpenDrafts`, counts in the limit, and a start gives `config_draft_exists` with its ID.
  - `TC-R1-108-119 (staff)`: `activeSuperAdmins` gives the ID and the e-mail of the active super admins only.
  - `TC-R1-108-95 (staff)`: `findStaffRoleAndStatus` with a connection of the login `prb_recorder` gives the role and the status of an active and a disabled account; an unknown ID and a text that is not a UUID give `undefined`. `findStaffById` with this login fails with `42501` (this shows why the function exists).
  - `TC-R1-108-101 (check)`: `checkDraft` gives `failed` for a change of rule 3 (R8). `readDraftFiles` gives the 3 texts of the source.
- [x] **Step 2: Run** the tests of the 2 packages. Expected: FAIL. Commit red.
- [x] **Step 3: Write.** Each `state = 'open'` of the list (154), `openDraftOf` (222), `limitOf` (229) and `on conflict` (304) becomes `state in ('open', 'sent')`. `readDraftFiles` (161-186) gets 1 more join on the test set of the source: no second read function.
      `startTexts` uses `withVersion`. `checkDraft` gets `source` and uses the inner function of Task 5; its present tests give the source.
- [x] **Step 4: The boundary test.** The list of `/draft` gets `changedResults` and `draftSeatMatrix`. SQL of the draft tables: only
      `draft/store.ts`, `draft/send.ts`, `draft/writers.ts`, `recorder/store.ts` (a list of permitted files; each existing file with such SQL must be in it). New rules: SQL of
      `drive_config_record_request` and `drive_config_alert` only in `packages/drive-config/src`; `FULL_IMPORT` permits `/alert` for `apps/worker/src` only; `/recorder` is refused for api,
      otp and worker. `staff-boundaries.test.ts` does not change.
- [x] **Step 5: Run** `pnpm --filter @prb/drive-config test`, `pnpm --filter @prb/staff test`, `pnpm --filter api exec vitest run test/drive-draft-*.test.ts` and the boundary tests. PASS. Commit
      `feat(drive-config): the shared parts of the record of a draft`.

## Task 7: The draft store: matrix, accept, send, cancel, move

**Files**

- Create: `packages/drive-config/src/draft/send.ts`, `packages/drive-config/test/{draft-send,draft-accept}.test.ts`
- Modify: `packages/drive-config/src/draft/{store,types}.ts`, `draft-entry.ts`, `packages/repo-tests/src/drives-boundaries.test.ts` (only the list of `/draft`)

- [x] **Step 1: Failing tests** (login `prb_admin`, `world.adminGroupUrl`)
  - `TC-R1-108-77 (store)`: 2 sends at the same time: 1 good, 1 `config_draft_closed`; 1 row. The row has the hash of the check and the SHA-256 of the 2 texts;
    revision, `updated_by` and the writers of the draft do not change.
  - `TC-R1-108-129 (store)`: with `sendsPerDay: 2`, the third send of the person gives `config_draft_send_limit` and writes nothing; a cancelled request counts; another person can send.
  - `TC-R1-108-106 (store)`: a cancel, a second cancel and a cancel with an old request ID (`config_draft_send_closed`); the draft is `open` with the same revision.
  - `TC-R1-108-109 (store)`: the version, `rules.version`, the version of the candidate file, the writer, the revision; `config_draft_version_free`; a draft from another drive: `drive_exists`, no write.
  - `TC-R1-108-65 (store)`: `saveSeatMatrix` writes the matrix, the writer row and the revision + 1; an old revision gives `config_draft_changed`.
  - `TC-R1-108-67 (store)` and `-102 (store)`: the accept, the writer row, the revision + 1; 2 accepts at the same time.
  - `TC-R1-108-131 (store)`: an accept whose new candidate text is above 8,388,608 bytes gives `config_draft_too_large` and writes nothing (a test text with a long note, 1 byte below the limit before the accept).
  - `TC-R1-108-111 (store)`: `readSend` gives the newest request, `database` for each of the 4 states, and `newerVersion`.
- [x] **Step 2: Run** the 2 new files. Expected: FAIL. Commit red.
- [x] **Step 3: Write** the functions of "Shared names" and the text below "Routes". `moveDraftVersion` uses `withVersion`. The list of `/draft` gets `acceptResults`, `cancelSend`, `moveDraftVersion`, `readSend`, `saveSeatMatrix` and `sendDraft`.
- [x] **Step 4: Run** `pnpm --filter @prb/drive-config test` and the boundary test. PASS. Commit `feat(drive-config): send, cancel, accept and move a draft`.

## Task 8: The preparer rule (TC-R1-108-82, -83, -112, -130)

**Files**

- Create: `packages/drive-config/src/draft/writers.ts`, `packages/drive-config/test/preparer-rule.test.ts`, `apps/api/test/drive-publish-writers.test.ts`
- Modify: `packages/drive-config/src/publish/{store,types}.ts` (`Refusal`), `publish-entry.ts` and `drives-boundaries.test.ts` (the export `versionOrigin`), `apps/api/src/drive-publish/{drive-publish.service,drive-publish.dto}.ts` (the service maps a refusal to its status)
- Modify (login `prb_app` -> `prb_admin`): `packages/drive-config/test/{publish,list-ready,layout-check}.test.ts`, `apps/api/test/{draft-versions-v2,drive-list-corrigendum}.test.ts`,
  `apps/api/test/drive-list-world.ts` (88), `apps/api/test/publish-world.ts` (357, 592: the request and the alert table), `apps/console/e2e/admin/services.ts` (318)

- [x] **Step 1: Failing tests** with the rows. Exact points: the 6 cases of -112 give `{ ok: false, code: 'approver_changed_draft' }` for the approve and for the refuse, and no row of
      `drive_config_publish` changes; the route gives 403. SA1 (preparer and writer) gets `approver_is_preparer`. A request with another content hash for the same version does not count.
      -130: SA2 writes the draft of a corrigendum and sends it; SA1 changes the role of SA2 to `prb_admin`; `approveRecheck` of SA2 gives `approver_changed_draft` (403), no row changes; PA1 can approve; SA2 can refuse the list.
      `TC-R1-108-125 (view)`: `versionOrigin` and `origin` for a version from a draft, and `null` for a version from the command.
      `TC-R1-108-113 (view)`: `decision` has `mine: 'writer'`, and `anySuperAdminLeft: false` when all active super admins wrote or prepared.
- [x] **Step 2: Run** the 2 files. Expected: FAIL, SA2 can approve. Commit red.
- [x] **Step 3: Write**

```ts
const result = await sql<{ id: string }>`select r.requested_by::text as id
    from drive_config_record_request r
    where r.drive_code = ${driveCode} and r.version = ${version} and r.content_hash = ${contentHash}
  union
  select w.staff_id::text from drive_config_draft_writer w
    join drive_config_record_request r on r.draft_id = w.draft_id
    where r.drive_code = ${driveCode} and r.version = ${version}
      and r.content_hash = ${contentHash}`.execute(trx);
```

`decisionContext` calls `draftWritersOf` after the test of `prepared_by`, with the content hash of the version row. `recheckContext` gives this hash too, and `approveRecheck` makes the same call before its other checks. The writer row stays when the draft moves to a later version: a person who
wrote only a later version of the same draft is then also refused. This is the safe side; a comment says it.

- [x] **Step 4: Run** the full tests of `@prb/drive-config`, `@prb/staff`, `api`. PASS. Commit `feat: a writer of a draft cannot approve its version`.

## Task 9: The API of the seat matrix (TC-R1-108-60 to -63, -65, -98 to -100)

**Files**

- Create: `apps/api/src/drive-draft/matrix-body.ts`, `apps/api/src/http/limited-body.ts`, `apps/api/test/{drive-draft-matrix,drive-draft-matrix-body}.test.ts`
- Modify: `apps/api/src/drive-draft/{drive-draft.controller,drive-draft.service,drive-draft.dto,drive-draft.errors}.ts`, `apps/api/src/helpdesk/raw-body.ts`, `apps/api/src/app.factory.ts` (2 lines),
  `apps/api/test/staff-routes.test.ts`, `apps/api/test/drive-draft-access.test.ts`

- [x] **Step 1: Failing tests** with the rows. Exact points:
  - -61: the paths `seatMatrix.posts[0].vertical` (`{ expected: 100, actual: 99 }`), `...vertical.UR.horizontal.exsm` (`{ max: 40 }`) and `...vertical.UR`, `seatMatrix.posts[1].vertical.UR.byGender`. An
    empty cell gives `missing` at `...seats`; `-1`, `1.5` and `1000001` give `invalid_value`.
  - -62: the refusal is 422 `config_draft_invalid`. -65: 1 `drive_config_draft.saved` event with `part: 'seatMatrix'` and both matrices.
  - -98: 524 288 bytes pass the limit, 524 289 give 413 `payload_too_large`, with and without a session, also with `Transfer-Encoding: chunked` and no length. 101 KiB to `/basic` and `/send`: 413. A small JSON
    body to 1 route of the helpdesk, contact, lock, master data, duplicates and holds modules is read. `Content-Encoding: gzip` and `text/plain`: 415. `{` : 400. The path in capital letters has the same limit.
  - -99: the hash is the hash of `seatMatrixEdit` for both saves; a text in place of a number gives 400 (the digits are a rule of the console, Task 18).
- [x] **Step 2: Run** the 2 files. Expected: FAIL, 404. Commit red.
- [x] **Step 3: Write** the routes, the DTO and the middleware. **Step 4: Run** `pnpm --filter api test`. PASS. Commit `feat(api): save the seat matrix of a draft`.

## Task 10: The API of the changed results (TC-R1-108-66 to -71, -101 to -103, -131)

**Files:** Create `apps/api/test/drive-draft-results.test.ts`. Modify the 4 files of `apps/api/src/drive-draft/`, `staff-routes.test.ts`, `drive-draft-access.test.ts`.

- [x] **Step 1: Failing tests** with the rows. Exact points: -67: a reason of 1000 code points with a line break, and 1 with U+2028, are stored with 1 space (R24); the event has 150 results. -69: the old accept gives 409
      `config_draft_changed`. -71: `values`, a new entry or `aadhaar` in the body gives 400. -102: `withBlockedAudit(w, 'drive_config_draft.results_accepted', ...)` gives 500 and no change. -103: an empty list and a
      double ID give 400; an unknown ID and an ID with no change give 422 `config_draft_result_unknown`. -131: 422 `config_draft_too_large`.
- [x] **Step 2: Run** `pnpm --filter api exec vitest run test/drive-draft-results.test.ts`. Expected: FAIL, 404. Commit red.
- [x] **Step 3: Write** the 2 routes. The area codes are read before the transaction. **Step 4: Run** the API tests. PASS. Commit `feat(api): show and accept the changed results`.

## Task 11: The API of the send (TC-R1-108-72, -76, -104, -106, -109, -129)

**Files:** Create `apps/api/test/{drive-draft-send,drive-draft-send-factor,drive-draft-next-version}.test.ts`. Modify the 4 files and the module of `apps/api/src/drive-draft/`, `staff-routes.test.ts`, `drive-draft-access.test.ts`.

- [x] **Step 1: Failing tests** with the rows. Exact points:
  - -72: an error and an open change give 422 `config_draft_not_passed`; the `sent` event has the content hash of the row and the source (`sourceDrive`, `sourceVersion`: `TC-R1-108-125 (sent)`).
  - -76: the 4 calls and the next version give 409 `config_draft_closed`; the direct updates of `config`, `version`, `revision` and `candidates` by `prb_admin` give `42501`. The last sentence of the row is `TC-R1-108-76 (record)` in Task 14.
  - -104: copy the clock and Redis steps of `candidate-lock.test.ts:199`. A spy shows that the check does not run for a refusal. PA1 with an old factor gets `forbidden`, not `second_factor_required`.
  - -106: the states `running`, `recorded`, `refused`, `failed` are set as the superuser. -109: the event `drive_config_draft.version_moved`; the draft from another drive gives 409 `drive_exists`. -129: 20 request rows of the person are inserted as the superuser; 429 with `Retry-After`; the check does not run.
- [x] **Step 2: Run** the 3 files. Expected: FAIL, 404. Commit red.
- [x] **Step 3: Write.** The controller gives `req` for the factor; the service order is role -> `requireRecentFactor(runtime, req)` -> reason -> read. `DraftBody` gets `request`, `database`, `newerVersion`.
- [x] **Step 4: Measure** 1 time the send and the accept of all changes for `kp_cons_2024` (195 candidates) and write the 2 times into the pull request body. If 1 of them is above 1 s, tell the lead before the next task (R30; the console waits 10 s).
- [x] **Step 5: Run** `pnpm --filter api test`. PASS. Commit `feat(api): send a draft, cancel the send, move the version`.

## Task 12: The record modules (no change of behaviour)

**Files:** Create `packages/drive-config/src/{record-version,record-options,prepare-record}.ts`, `packages/drive-config/test/record-modules.unit.test.ts`. Modify `packages/drive-config/src/{record,record-command}.ts`.

- [x] **Step 1: Failing test** `TC-R1-108-75 (modules)`: the 3 new modules export the names of "The recorder"; the imports from them never reach `record.ts`, `cli.ts` or `record-command.ts`, and no file has the name `createDriveDatabase`. Run it: FAIL, no module. Commit red.
- [x] **Step 2: Move** the common code out of `record.ts` and `record-command.ts`. New are only `requestId`, `backfill` and `before` of `recordVersion`; `record.ts` gives `backfill: true` and no `before`.
- [x] **Step 3: Run** `pnpm --filter @prb/drive-config test`. The present `record*.test.ts` are green with **no** edit. Commit `refactor(drive-config): the version insert has its own module`.

## Task 13: The recorder, checks and start (TC-R1-108-75, -92, -93, -95, -97, -114)

**Files**

- Create: `packages/drive-config/src/recorder/{settings,store,check,check-worker,run}.ts`,
  `packages/drive-config/test/support/recorder.ts`, `packages/drive-config/test/{recorder-checks,recorder-settings.unit,recorder-imports.unit}.test.ts`
- Modify: `packages/drive-config/src/recorder-entry.ts`

**Produces:** the names of `recorder-entry.ts`. `support/recorder.ts`: `sentDraft(world, edit)` (a draft and its request, written with the store functions) and `directRequest(world, texts)` (written as `prb_admin` with SQL).

- [x] **Step 1: Failing tests** with the rows. Exact points: each refusal gives the request `refused` with the code and `finished_at`, the draft `open` with the same text and revision, 1 event
      `drive_config_draft.record_refused` with the request ID and the sender, no version row. The `audit_change` rows have `db_user` `prb_recorder` and no actor; the claim has no event (R19). -75 (1): the migration login changes the text with
      `prb.actor_id` set. -95 (3): the account is disabled. -97: `RECORDER_RESERVED_DRIVE_CODES=efr_rifleman_2027`; the draft of this code is made in the test database only, never as a file. -92 (5): `content_hash` of the source draft row is changed as the
      superuser. -92 (6): version 2 of a drive with a recorded version 1, and the source is another drive; as `prb_admin` with SQL.
  - `recorder-imports.unit.test.ts`: walk the imports from `recorder-entry.ts` and `check-worker.ts` in `src`: none is `record.ts`, `cli.ts` or `record-command.ts`, and no file has the name `createDriveDatabase`. `check-worker.ts` reaches no module with `kysely` or `pg`.
  - `recorder-settings.unit.test.ts`: the rules of `loadRecorderSettings`; no value is in the error text. `TC-R1-108-97 (settings)`: absent reserved codes give a `ConfigError`, an empty value is valid and `openRecorder` writes 1 line `recorder_no_reserved_codes`.
- [x] **Step 2: Run** the 3 files. Expected: FAIL. Commit red.
- [x] **Step 3: Write** the steps 1 to 9 of "The recorder". The worker URL is `new URL('./check-worker.js', import.meta.url)`; the tests give `workerUrl` of `dist/recorder/check-worker.js`, so build first.
      `run.ts` starts the thread. `check-worker.ts` has only the message port and 1 call of the pure function `runCheck(input)` of `check.ts`, and `check.ts` has unit tests in the main thread: V8 coverage does not see code of `dist` in a thread. If the coverage limit fails, exclude only `src/recorder/check-worker.ts` in `vitest.config.ts`.
- [x] **Step 4: Run** `pnpm --filter @prb/drive-config test`. PASS. Commit `feat(drive-config): the checks of the recorder`.

## Task 14: The recorder, run and faults (TC-R1-108-73, -74, -77 to -80, -94, -96, -107, -111, -127, -128)

**Files:** Create `packages/drive-config/test/{recorder-run,recorder-faults,recorder-races}.test.ts`. Modify `packages/drive-config/src/recorder/{run,store}.ts`.

- [x] **Step 1: Failing tests** with the rows. Exact points:
  - -73: `create-drive` is `createDriveDatabase` of `@prb/db` with the migration URL in the test. The hash is equal to `checkDraft` and to `prepareRecord` of the same texts.
  - -74: `compareVersions` gives only the changed paths. -79: the command records first; `version_conflict`; then `moveDraftVersion` and a new send give version 3. The page text is in Task 21.
  - -78, -111: stop after the insert with a hook of the test (`onStep: 'version-inserted'` throws; the hook is an internal parameter, not in the entry). For -111 set `attempts = 5` and `claimed_at` 11 minutes back as the superuser.
  - -80 (1): `alter role prb_recorder nologin`, then `login`: `runOnce` gives `fault`, the request is `queued` with 0 tries. (2) `pg_terminate_backend` during the check; the next try is at `now() + 1 minute`; the
    test sets `next_attempt_at` back. Read each log line: no URL, password, reason or SQL text.
  - -94: the 3 ends. -96: (1) 5 claims with no end and an old `claimed_at`, the 6th gives `too_many_attempts`; (2) `checkTimeoutMs: 1`; (3) 2 drives, the first one with a fault; (4) an old run with a lower fence gives `lost` and writes no row.
  - -127: the internal hook `onStep: 'before-insert-transaction'` holds run A; the superuser sets `claimed_at` back and `attempts = 5`; run B gives `too_many_attempts`; run A continues: `lost`, no version row, no alert row, the draft is `open`. Then the same with a run B that holds a claim (`running`, `attempts` + 1).
  - -128: a TCP proxy in the test stops to forward (pattern of the proxy of `staff-lock-session.test.ts:161`), `runTimeoutMs: 2000`: `fault` in less than 4 s, 1 line `recorder_run_timeout`; the proxy forwards again and `claimed_at` is set back: the version is recorded 1 time. No unhandled rejection.
  - `TC-R1-108-125 (recorded)`: the event `drive_config_draft.recorded` has the source.
  - -107: 20 pairs of `cancelSend` and `runOnce`; then each order 2 times, forced: the claim in the open transaction
    of the cancel, and the cancel while the run is held before its insert. -137, -138: the version is stored. -77: 2 recorders at the same time, then 1 again: `idle`.
  - `TC-R1-108-76 (record)`: the recorded text and candidates are the bytes of the send.
- [x] **Step 2: Run** the 3 files. Expected: FAIL. Commit red. **Step 3: Write** steps 10 and 11, the fence and the stale claim. **Step 4: Run** the package tests 3 times for the race file. PASS. Commit `feat(drive-config): the recorder tries again and never records 2 times`.

## Task 15: The 3 files (TC-R1-108-85 to -87)

**Files:** Create `packages/drive-config/src/publish/files.ts`, `packages/drive-config/test/version-files.test.ts`, `apps/api/test/drive-version-files.test.ts`. Modify `publish-entry.ts`, `apps/api/src/drive-publish/{drive-publish.controller,drive-publish.service}.ts`,
`staff-routes.test.ts`, `drives-boundaries.test.ts` (`readVersionFile`).

- [x] **Step 1: Failing tests** with the rows. Exact points: `Content-Type: application/json; charset=utf-8`; `Content-Disposition: attachment; filename="v1.json"`; the names of -85; no byte order mark; `name` = `v1.json` or `../x` gives 404
      `file_not_found`; a version with no test set gives 404 for `candidates`; no open points give 404 for `open-points`. -85: write the files into a temp folder outside `drives/`, run `runDriveConfigCli(['check', ...])` and `prettier.check` on the 2 files. If
      `prettier.check` fails for a file, run `prettier.format` in the test: the hash must be equal (R23).
- [x] **Step 2: Run** the 2 files. Expected: FAIL, 404. Commit red. **Step 3: Write** (model `master-data.service.ts:156`: the event commits first). **Step 4: Run**: PASS. Commit `feat(api): download the files of a recorded version`.

## Task 16: The alert (TC-R1-108-119 to -124)

**Files**

- Create: `packages/drive-config/src/alert/store.ts`, `packages/drive-config/test/alert-store.test.ts`, `apps/worker/src/drive-alert.ts`, `apps/worker/src/processors/drive-alert.processor.ts`, `apps/worker/test/drive-alert.test.ts`
- Modify: `packages/drive-config/src/alert-entry.ts`, `apps/worker/src/{queues,worker}.ts`, `apps/worker/package.json` (`@prb/drive-config`, `@prb/staff`), `pnpm-lock.yaml`, `apps/worker/test/audit-jobs.test.ts` (447),
  `packages/notify/src/templates.ts`, `packages/notify/test/templates.unit.test.ts` (the 2 codes and a `continue` in the loop for templates with 2 or more variables)

`activeSuperAdmins` comes from Task 6.

- [x] **Step 1: Failing tests** with the rows. Exact points: the exact subject and text of each template with the variables `kp_cons_2027`, `1`, and an IST time; the recipients are exactly the 3 addresses. -120: `published -> superseded -> published` gives 2 alerts. -121: 2 runs at the same time give 1 `notification_log` row for each person.
      -122 (3): the queue has a closed Redis port; the run ends in less than 15 s (the limit of 10 s for `enqueue`); `processed_at` stays null; then a good port sends each one 1 time. (4) 1 line `drive_alert_disabled`. (5) the oldest row is for a person with the address `a@prb-.in` (written as the superuser): the row is marked, 1 line `drive_alert_refused` with no address, and the other persons get the alert in the same run; a notifier that throws `NotifyError('unknown_template')` for 1 row keeps this row and sends the others. -123: insert as `prb_recorder` (with a `running` request) and as `prb_admin` with SQL.
      `TC-R1-108-119 (telemetry)`: the job has the name `drive-alert` in the telemetry, not `other`. -124 (1): rows that exist before 0038 give no alert: apply 0001 to 0037, insert, then
      apply 0038 (pattern of the summary migration test); (3) SA5 has no row.
- [x] **Step 2: Run** the 3 test files. Expected: FAIL. Commit red. **Step 3: Write** "The alert". No worker file has the word `drive_config_version`. **Step 4: Run** the tests of worker, notify and drive-config. PASS. Commit `feat(worker): tell the super admins about each record and publish`.

## Task 17: The app `apps/recorder` (TC-R1-108-81, -117)

**Files**

- Create: `apps/recorder/{package.json,tsconfig.json,tsconfig.build.json,turbo.json,vitest.config.ts,vitest.timing.config.ts,Dockerfile}`, `apps/recorder/src/{main,app,config,logger}.ts`, `apps/recorder/test/app.test.ts`, `apps/recorder/test/timing/main.test.ts`, `packages/repo-tests/src/recorder-boundaries.test.ts`, `packages/repo-tests/src/recorder-env.test.ts`
- Modify: `packages/telemetry/src/telemetry.ts` (35), `.github/workflows/ci.yml` (195: the timing step; 332: the build matrix), `packages/repo-tests/src/{images,ci-workflow.test,telemetry-source.test}.ts`, `README.md` (112: 24 checks, 6 `build` jobs), `.env.example` (after the line of Task 1: `RECORDER_DATABASE_URL`, `RECORDER_RESERVED_DRIVE_CODES`, both as comments with the text "in
  apps/recorder/.env"), `packages/repo-tests/src/env-example.test.ts` (the exact list), `pnpm-lock.yaml`

- [x] **Step 1: Failing tests**
  - -117 in `test/timing/main.test.ts`: start `dist/main.js` as a process. The bad starts of the case give exit 1, no claim, and an output with no password and no URL. SIGTERM during a check: exit 0 in less than 10 s; after 1 more run the version is there 1 time.
  - -81 in `app.test.ts`: `process.getActiveResourcesInfo()` has no `TCPServerWrap`; `prb_app` and `prb_admin` get `42501` for an insert into the versions; `prb_recorder` gets `42501` for an update of `audit_event`, `drive_config_draft.config` and `staff_account`.
  - `recorder-boundaries.test.ts`, `TC-R1-108-81 (sources)`: no file of `apps/recorder/src`, nor its `package.json` and Dockerfile, has `MIGRATION_DATABASE_URL`, `createDriveDatabase`, `@prb/db`, `createServer`, `listen(`, `redis` or `bullmq`; it imports only `/recorder` of `@prb/drive-config`; no file of `apps/api`, `apps/worker`, `apps/otp`, `apps/portal`, `apps/console/{app,lib,components}` has
    `RECORDER_DATABASE_URL` or `/recorder'`. `package.json` has no HTTP, Redis, S3 or mail dependency.
  - `ci-workflow.test.ts` and `images.ts`: `recorder` after `worker`; the number is 24. TC-R1-01-51: `entryTests` gets `recorder: 'test/timing/main.test.ts'`; TC-R1-01-53: the list of the timing runs gets `pnpm --filter recorder test:timing:ci` after `worker`, with `matrix.group == 'apps'`.
- [x] **Step 2: Run** the new files. Expected: FAIL. Commit red.
- [x] **Step 3: Write** the app. Dockerfile: the text of `apps/otp/Dockerfile` with `recorder` and line 1 `# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183` (the form of #148). The scripts `test`, `test:ci` and `test:timing:ci` and the 2 vitest files are those of `apps/worker`: the entry file test runs alone (TC-R1-01-51).
      `pnpm install --lockfile-only`: only the importer entry is new.
- [x] **Step 4: Run** `pnpm --filter recorder test`, `pnpm --filter @prb/repo-tests test`, and `docker build -f apps/recorder/Dockerfile -t prb-portal-recorder .` when Docker is there. PASS. Commit `feat(recorder): the app that records a sent draft`.

## Task 18: The console libraries

**Files:** Modify `apps/console/lib/{draft-view,draft-act.server,draft-messages,admin-api.server,draft-page.server,status-page}.ts`, `apps/console/test/{draft-view,draft-act-route,draft-api}.test.ts`. Create `apps/console/lib/{seat-form,send-act.server}.ts`, `apps/console/test/{seat-form,send-act}.test.ts`.

**Produces:** `seatFormOf(form: FormData): SeatForm`, `seatInputOf(form: SeatForm): SeatMatrixInput`, `seatErrorsOf(errors, matrix)`, `requestText(request, now)`, `DRAFT_TEXT.requestResults`, `getDraftMatrix`, `getDraftResults`.

- [x] **Step 1: Failing tests** for the form contract: each field name; an unknown field has no effect (as now); a bad count or `step` gives 400; Bengali digits, `-1`, `1.5`, 8 digits give the sentence at the field and no call (`TC-R1-108-99 (console)`); the steps `add-kind` and `remove-kind-<k>` take the kind out of each cell; the
      error paths of -61 give the fields `seat-0-0-seats`, `seat-0-0-h-0` and so on; 1 text for each member of `ResultCode` and the unknown one (`TC-R1-108-116 (text)`); a 403 `second_factor_required` is not `no-access` (`TC-R1-108-105 (outcome)`); the renew runs before the send, a wrong code makes no send, and no answer has the code; the 422 page of a wrong code has the typed reason, the small form of `retry` and no code (`TC-R1-108-105 (retry)`); `config_draft_send_limit` has its own text.
- [x] **Step 2: Run** `pnpm --filter console exec vitest run test/seat-form.test.ts test/send-act.test.ts test/draft-act-route.test.ts`. Expected: FAIL. Commit red.
- [x] **Step 3: Write** the contract. Correct the texts that are wrong now: `draft-messages.ts` lines 79, 128, 154, 265, 268 and the state names; `draft-pages.test.tsx:644`. New sentences for `horizontal_above_vertical`, `horizontal_sum_above_vertical`, `gender_split_mismatch`, `gender_split_partial`, `seat_obc_form_mismatch`,
      `seat_obc_option_refused` and the list of the kinds ("At most 20 kinds").
- [x] **Step 4: Run** `pnpm --filter console test`. PASS. Commit `feat(console): the form contract of the matrix, the results and the send`.

## Task 19: The matrix pages (TC-R1-108-64, -88)

**Files:** Create `apps/console/app/drives/config-drafts/[id]/seat-matrix/page.tsx`, `apps/console/app/seat-matrix/page.tsx`, `apps/console/components/drive-drafts/{SeatMatrixForm,SeatKindRows,SeatPostCells}.tsx`, `apps/console/e2e/admin/draft-matrix.spec.ts`. Modify `lib/navigation.ts` (`seats`), `components/drive-drafts/drive-drafts.css`,
`[id]/page.tsx` (link), `test/navigation.test.ts` (83, 95, 127, 176, 223, 235), `e2e/admin/drives-read.spec.ts` (56-68), `test/draft-pages.test.tsx`.

- [x] **Step 1: Failing tests** with the 2 rows; also `TC-R1-108-63 (page)`: "This removes 1 seat of MSP" is there before the removal; `TC-R1-108-100 (page)`: 39 and its error are on the page; `TC-R1-108-98 (page)`: 50 posts and 20 kinds can be saved from the page.
- [x] **Step 2: Run** the spec. Expected: FAIL, 404. Commit red. **Step 3: Write** with the parts of `@prb/ui`; `SeatMatrixTable` does not change. **Step 4: Run** the console tests and the 2 specs. PASS. Commit `feat(console): type the seat matrix`.

## Task 20: The e2e harness of the record

**Files:** Modify `apps/console/e2e/admin/{services,control,world,draft-world}.ts`, `apps/console/e2e/admin/harness.spec.ts`.

- [x] **Step 1: Failing test** `TC-R1-108-73 (harness)` in `harness.spec.ts`: a draft of `kp_cons_2027` is sent through the API; `recorder-run` gives `drive_not_found`; `create-drive`; a new send; `recorder-run` gives `recorded`; `public-drives` does not have the drive yet. Then `reset()`, and the same test 1 more time: it passes, so the reset is complete. Run it: FAIL. Commit red.
- [x] **Step 2: Write** the control operations `recorder-run` (`openRecorder(...).runOnce()` with `recorderUrl`, 1 answer `{ kind, state, code }`), `create-drive { code }` and `public-drives` (`listPublicDrives`). `DraftWorld` gets `send(page, id, reason)` (the API route with a new second factor) and `recordNow()`.
      `reset()` first deletes `drive_config_alert` and `drive_config_record_request`, then the drafts, then **each** version, test set, publish row, `drive_database` row and database of a drive that is not in the start list, as the superuser.
- [x] **Step 3: Run** the complete project `admin` 1 time (each present draft test uses `reset()`). PASS. Commit `test(console): record a draft in the e2e services`.

## Task 21: The results page and the send page (TC-R1-108-105, -110, -115, -116)

**Files:** Create `apps/console/app/drives/config-drafts/[id]/{results,send}/page.tsx`, `apps/console/components/drive-drafts/{ChangedResults,AcceptForm,SendForm,RequestState,OperatorStep,NewerVersion}.tsx`, `apps/console/e2e/admin/draft-send.spec.ts`, `apps/console/test/draft-send-pages.test.tsx`. Modify `[id]/page.tsx`, `components/drive-drafts/CheckResult.tsx`.

- [x] **Step 1: Failing tests** with the rows (-115 and -116 in `draft-send-pages.test.tsx` with API answers; the recorder states of -115 are also in `TC-R1-108-73`). Exact points: -115: the page has the text `pnpm --filter @prb/db cli create-drive kp_cons_2027` 1 time, no host name, no `prb_`. -116: `queued` for 12 minutes shows "Waits for 12 minutes".
      -105: move the clock of the services before the second code (a TOTP step works 1 time); the good code goes into the small form of the 422 page, and the stored reason is the typed one. -110: the link goes to `/drives/kp_cons_2024/compare?from=1&to=2`; the draft from another drive has no "Bring to version" and the text of R13.
- [x] **Step 2: Run** both files. Expected: FAIL. Commit red. **Step 3: Write.** The list of 150 results shows all of them; the old and the new value are texts, never HTML. **Step 4: Run**: PASS. Commit `feat(console): accept the results and send the draft`.

## Task 22: The version page (TC-R1-108-113, -118, -125)

**Files:** Create `apps/console/app/drives/[code]/versions/[version]/files/[name]/route.ts`, `apps/console/components/drives/VersionFiles.tsx`, `apps/console/e2e/admin/draft-version.spec.ts`. Modify `apps/console/lib/{drive-view,admin-api.server,messages}.ts`, `[version]/page.tsx`, `test/{drive-view,drive-api,drive-pages}.test.ts*`.

- [x] **Step 1: Failing tests** with the 3 rows; `TC-R1-108-130 (console)`: the notice of `approver_changed_draft` on the re-check page; `TC-R1-108-86 (console)`: the route gives the bytes, `no-store` and `nosniff`, 401 to the sign-in, 403 and 404 as plain pages, and refuses an answer with another file name form (pattern `openRecheckExport`). `approver_changed_draft` has a text in `MESSAGE_OF_CODE`, `NOTICE_OF_CODE` and `DRIVE_NOTICES`.
- [x] **Step 2: Run.** Expected: FAIL. Commit red. **Step 3: Write.** **Step 4: Run** the console tests and the spec. PASS. Commit `feat(console): the files and the writer rule on the version page`.

## Task 23: End to end and accessibility (TC-R1-108-84, -89)

**Files:** Create `apps/console/e2e/admin/draft-publish.spec.ts`. Modify `apps/console/e2e/admin/{draft-pages,draft-a11y.spec,draft-shots.spec}.ts`, `docs/ux/screens/r1-108/`.

- [x] **Step 1: Failing tests** with the 2 rows. The harness is of Task 20. -84: the console stack has no portal, so the test reads the control operation `public-drives`: the names in 2 languages, the dates, the published version. Run the file 2 times to show that the reset is complete. -89: open each `<details>` before the check of the visible labels; no-script part with
      `javaScriptEnabled: false` for the matrix, the accept and the send.
- [x] **Step 2: Run** `... e2e/admin/draft-publish.spec.ts e2e/admin/draft-a11y.spec.ts`. Expected: FAIL. Commit red. **Step 3: Correct** the pages until the 2 files pass; then the complete project `admin`. Make the screenshots (Light, Dark, 1366, 375). Commit `test(console): a new drive from the draft to the publish`.

## Task 24: The documents

**Files:** `README.md`, `packages/repo-tests/src/draft-docs.test.ts`, `docs/superpowers/specs/2026-12-05-prb-portal-design.md`, `ROADMAP.md`. Do this task last, after a merge of `main`, with small edits (#150 changes other lines of the design document).

- [x] **Step 1: Failing test:** `draft-docs.test.ts`: `TC-R1-108-57` gets the 13 draft routes in the order of the README, the pages `/seat-matrix`, `/results`, `/send`, the 7 new codes; the sentence "The console does not record a version yet." must **not** be there; "Only the login `prb_admin` has rights on the 3 tables." becomes "The login `prb_admin` writes the 3 tables;
      `prb_recorder` reads them and changes only the state of a draft."; new `TC-R1-108-115 (docs)`: runbook entry 28 names the order password, `cli bootstrap`, `migrate`, admin group and worker, recorder. Run it: FAIL. Commit red.
- [x] **Step 2: README.** The section of the drafts (also lines 4781, 4795, 4803-4811: who writes a version, `db_user`, the actor); the settings and the login table; the package and app rows; the 2 mail templates; the telemetry services; the limits; runbook entry 28 at the end: (1) the password in the secret manager; (2) `cli bootstrap` on each server; (3) `migrate`; (4) the admin group and the
      worker; (5) the recorder with `RECORDER_DATABASE_URL` and `RECORDER_RESERVED_DRIVE_CODES` (it must be there; empty means "no reserved code", and the log has the line `recorder_no_reserved_codes`), 1 container, private network, a direct connection or a session pool; the operator step `create-drive`; what to do for `creating`, `failed`, `too_many_attempts`, a request that waits, the lines `recorder_run_timeout` and `drive_alert_refused` (correct the staff address). To go back: stop the recorder; the migration can stay.
- [x] **Step 3: The design document**, exactly these sentences:
  - C1, §5.2, new row after "Worker service": "Recorder service | It records a configuration version that a super admin sent. It checks the content again before the insert (§8.4). | Its database login can insert a version; no other running service has this right. It is not the owner, has no port and reads only the central database. | 1". §16, after "It is not the owner.":
    "The recorder has its own login with only the table rights of its task. No service that runs all the time has the owner login." §17: add "the recorder service" to the list of the containers.
  - C2, §8.4 point 1: "A person who changed or sent the draft of a version cannot approve it."
  - C3, §10: "The send of a configuration draft (R1-108) also needs a second factor of the last 300 s."
  - §8.3: "A copy goes to git." becomes "The technical team adds a copy to git after the publish. The publish does not wait for it."
  - §8.4, after point 5: "6. The system sends an e-mail to each active super admin when a version is recorded and when a version is published." and "Limit: an attacker who controls the admin group of the API can choose the basic data of a version. An attacker who controls an API group or the worker can stop these e-mails. The audit log keeps each step."
- [x] **Step 4: ROADMAP.** R1-108 to `review` with the link to this plan. 2 new rows with the next free IDs (R1-125 and R1-126 if `main` and #148 and #150 have no higher ID), status `todo`:
  - "A creator job makes the drive database of a new drive from the console: an own login, an own image, on demand, with the conditions of the R1-108 plan, section 'Record process' §6 (b) (owner answer Q4 of 2026-12-25)", §8.3, §16, needs R1-108.
  - "The birth dates of the test candidates move with the age reference date of a new drive, so that a new date does not change most results (owner answer Q5 of 2026-12-25)", §8.4, needs R1-108.
- [x] **Step 5: Run** `pnpm --filter @prb/repo-tests test` and `pnpm format:check`. PASS. Commit `docs: the record process of the console (R1-108)`.

---

## Edits to the test cases (old -> new)

The lead puts this list into the pull request body. The test-case file already has the changes of the 2 reviews: new
cases 125 to 131; changed cases 67, 92, 97, 108, 109, 110, 112, 117, 120, 122 and 123. It does not change for these points:

- The assumed routes become the routes of "Routes of the admin group"; the matrix has its own route and the accept is `results/accept`.
- TC-R1-108-62: "or a refusal" is 422 `config_draft_invalid`.
- TC-R1-108-76: the page text and the last sentence are tested in Tasks 18 and 14 with a suffix.
- TC-R1-108-84: "the public drive list" is `listPublicDrives`, because the console stack has no portal.
- TC-R1-108-96 (1): a claim with no end and an old `claimed_at` stands for the killed process.
- TC-R1-108-103: an empty list and a double ID give 400; the 2 other cases 422.
- TC-R1-108-106: the cancel has the body `{ requestId }`.
- TC-R1-108-115 (2), (3): "the runbook entry" is 28.

## Notes for the lead agent

- **#148.** Whichever merges second changes these exact lists: `packages/db/test/security-rights.test.ts` (the login `prb_recorder`, the rights of `prb_admin` on the request, `version`, `candidates`, and the rights of `prb_app` on the alert; also the tables of 0037), `web-source.test.ts` (the console routes `act`, `files/[name]`), `security-scan-config.test.ts` (the 6th
  Dockerfile). The change of this pull request in `app.factory.ts` is 2 lines.
- **#150.** The new lines of `.env.example` are after the present line 113; the new environment tests are in a new file; the design document is edited at other lines.
- **`main`** has #149 now (8663f09). Merge `main` before Task 1 starts.
- **Branch protection.** If a list of necessary checks exists, a person with the rights adds `build (recorder)`.
- **Deployment order** (runbook 28): password, `cli bootstrap`, `migrate`, admin group and worker, recorder. Without the bootstrap, 0038 fails with "role prb_recorder does not exist" and changes nothing.
- **Developers** must add `PRB_RECORDER_PASSWORD` to an old `.env` and run `cli bootstrap` again.
- **Gate.** The security reviewer reads Tasks 2, 6, 8, 11, 12, 13, 14, 16 and 17 with SEC and the table of the deviations.
- If the pull request is too large for 1 review: Tasks 1 to 14 and 17 need each other; Tasks 15, 16 and 22 can be a separate
  pull request, but 0038 already has the alert table.
- **Proposals for later items** (not in this pull request, no answer is necessary for the build): an own database login for the worker, so
  that the candidate group cannot mark an alert; 1 address rule for the staff accounts and the notifier.

## Owner questions

None. The answers of 2026-12-25 and the binding design decide each point; the choices R1 to R30 are technical.

## Design conflicts

C1 to C3 are approved (Task 24 writes them). One more sentence of the design document changes for the answer Q3: §8.3 "A copy goes to git." gets the time (after the publish). §8.4 gets the alert of Q8 with its limit. No other conflict.

## Review of the plan

The plan critic and the security reviewer read this plan on 2026-12-24. Each finding was compared with the code on
76c7371f. The task numbers in the findings are the old ones; the answers have the new ones.

### Plan critic

| Finding                                                                           | Answer                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The requester check breaks TC-R1-07-07, and `findStaffById` needs more columns | Applied. Checked: only `packages/staff/src` can name `staff_account`, and `ACCOUNT_COLUMNS` has 10 columns. New `findStaffRoleAndStatus` in Task 6, tested with the login `prb_recorder`; Task 13 uses it. The boundary test does not change.     |
| 2. 1 alert that `enqueue` always refuses stops all later alerts                   | Applied. Checked in `notifier.ts` and the 2 address rules. "The alert" has 3 kinds of error: a bad address marks the row, another `NotifyError` keeps the row, and both continue; only a queue or database error ends the run. TC-R1-108-122 (5). |
| 3. The e2e harness comes after the tasks that need it                             | Applied. New Task 20 (harness, reset, 3 control operations) before Tasks 21 and 22. Task 23 keeps -84, -89 and the screenshots. The file owners are correct now.                                                                                  |
| 4. `main.test.ts` in the normal run is against TC-R1-01-51                        | Applied. Task 17 has `test/timing/main.test.ts`, the timing configuration, `test:timing:ci`, the CI step and the 2 lists of `ci-workflow.test.ts` (TC-R1-01-51 and -53). The fallback sentence is removed.                                        |
| 5. Tasks 6 and 11 are too large                                                   | Applied. Task 6 (entries, shared parts) and Task 7 (send, cancel, accept, move, matrix save); Task 12 (modules of `record.ts`, no change of behaviour) and Task 13 (checks).                                                                      |
| 6. An unknown form field does not give 400 now                                    | Applied. Checked in `draft-act.server.ts`: only known names are read. The text and the test of Task 18 say "no effect".                                                                                                                           |
| 7. The mail templates have the wrong variable form                                | Applied. Checked: `EMAIL_VAR` is `{{name}}`.                                                                                                                                                                                                      |
| 8. 2 lists in `worker.ts` are not named                                           | Applied. "The alert" and Task 16 name `jobNames` and the kind `drive_alert`, with 1 telemetry check.                                                                                                                                              |
| 9. The boundary test refuses the own test file                                    | Applied. The rule covers `apps/recorder/src`, `package.json` and the Dockerfile.                                                                                                                                                                  |
| 10. The accept does not check the size                                            | Applied. "Sizes" in "Routes" covers the accept, the matrix and the move; Tasks 7 and 10; new case TC-R1-108-131.                                                                                                                                  |
| 11. `SendForm` has 2 paths                                                        | Applied. Only the plain form. The present `valuesPage` has only a table and a link, so the reason had to be typed again; the page gets a small form (`retry`) that keeps it, also with no script.                                                 |
| 12. `readDraftCheckInput` is a second read                                        | Applied. Removed; `readDraftFiles` gives the 3 source texts.                                                                                                                                                                                      |
| 13. The numbers and the waves do not agree                                        | Applied. The tasks are numbered 1 to 24 in the order of the work.                                                                                                                                                                                 |

The 2 points "Not checked" of the critic: the wait of `queue.add` has a limit of 10 s and a test (Task 16); the
coverage of the worker thread is in Task 13.

### Security design review

| Finding                                                                              | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A source of another drive for a drive that has versions                           | Applied, in a simpler form. Checked: `targetVersion` refuses it only in the API. The recorder refuses each version above 1 whose source is another code (R27). A second read below the lock is not necessary: `insertVersion` accepts version 1 only with no version, and a higher one only after it. `moveDraftVersion` gives `drive_exists` (R13). The source is in the 2 events and on the version page. TC-R1-108-92 (6), -109, -110, new case -125. |
| 2. No bond of a version to a request in the database, and a fence outside the insert | Applied (R25, R26). 2 new triggers in 0038; the fence is locked in the insert transaction. The SQL was run on PostgreSQL 16. New cases TC-R1-108-126 and -127.                                                                                                                                                                                                                                                                                           |
| 3. No alert when an old version becomes live again                                   | Applied for the alert: no unique key and no `on conflict`; TC-R1-108-120. **Refused:** the extra guard against `superseded -> published`. A taken-over login can also record the old content as a new version and publish it, so the guard stops nothing; the alert shows both. The table of R1-29 stays as it is.                                                                                                                                       |
| 4. 1 bad address stops all alerts                                                    | Applied, see finding 2 of the critic. **Refused:** `normalEmail` for a new staff address. `normalizeStaffEmail` is also the rule of the sign-in, so an existing account with such an address could not sign in; `normalEmail` is not exported, and #148 changes that file. It is a proposal in the notes for the lead.                                                                                                                                   |
| 5. The candidate group can also stop an alert                                        | Applied. The 2 texts name the API groups and the worker. The trigger `drive_config_alert_guard` permits the mark only 1 time. The own login of the worker is a proposal in the notes for the lead.                                                                                                                                                                                                                                                       |
| 6. A former super admin approves the re-check of the own draft                       | Applied (R14, Task 8, new case TC-R1-108-130). Checked: `approveRecheck` compares no person. `refuseRecheck` does not change, because it makes nothing live.                                                                                                                                                                                                                                                                                             |
| 7. U+2028 in a reason                                                                | Applied (R24). The check of the table has a fixed range. On the test database `[[:cntrl:]]` accepted U+2028, and the reviewer saw the other result in glibc, so it depends on the server.                                                                                                                                                                                                                                                                |
| 8. The heavy routes can block the admin API                                          | **Refused** for this pull request (R30). Measured: 72 ms for the first run and 21 to 32 ms after it, with 195 candidates. The routes need a super admin or a PRB admin. Task 11 now measures the accept too, with a limit of 1 s for a new decision.                                                                                                                                                                                                     |
| 9. Send and cancel in a loop                                                         | Applied (R29): 20 sends of a person in 24 hours, 429 `config_draft_send_limit`, new case TC-R1-108-129.                                                                                                                                                                                                                                                                                                                                                  |
| 10. A dead connection can hold the recorder                                          | Applied (R28): 150 s for a statement, 8 minutes for a run, new case TC-R1-108-128.                                                                                                                                                                                                                                                                                                                                                                       |
| 11. An empty list of reserved codes gives no sign                                    | Applied. Absent: `ConfigError`. Empty: 1 warn line `recorder_no_reserved_codes`. TC-R1-108-97, -117 and runbook entry 28.                                                                                                                                                                                                                                                                                                                                |

"Not proven yet" of the reviewer: 0038 was applied with the audit triggers of the runner, and the good steps ran as
the 3 logins (see "State of this SQL"). Task 2 has these steps as tests.
