// The publish store of the configuration versions for the prb_admin login (R1-29, design §8.3,
// §8.4): the version list, prepare, approve, refuse, the first publish, the re-check list of a
// corrigendum and its approval by a PRB admin, and the withdraw of an approved version (R1-56). Each function that changes a row takes a
// transaction of withAudit (@prb/audit) and gives a refusal as a result: the caller then throws in
// the callback, so a refusal writes nothing. Such a function first takes the transaction lock of
// the drive and then reads the rows again, so 2 requests on 1 drive run one after the other. Each
// query is a fixed `sql` template with parameters (never sql.raw); a bad drive code or version
// makes no query.
import {
  DRIVE_CODE_PATTERN,
  describeConfigChanges,
  encodeUtf8,
  loadDriveConfigText,
  runDrive,
  sha256Hex,
} from '@prb/drives';
import type { RecheckFee, RecheckFeeChange, RecheckNotEligible } from '@prb/drives';
import { sql } from 'kysely';
import { draftWritersOf } from '../draft/writers.js';
import type { DriveState } from '../tables.js';
import type {
  CompareSections,
  Db,
  DriveStateEntry,
  LoadedDriveConfig,
  Outcome,
  PublishPlan,
  PublishState,
  RecheckExpectation,
  RecheckMarker,
  RecheckRun,
  RecheckState,
  RecheckView,
  Refusal,
  TestCandidateReport,
  Trx,
  VersionEntry,
} from './types.js';

/**
 * The first key of the transaction lock of a drive; the second is hashtext(<driveCode>). The keys
 * in use: 7262 migrations (@prb/db), 7263 audit, 7264 drive statistics (@prb/summary), 7265 record,
 * 7266 masters (@prb/profile, with the second key 1), 7267 unlink (@prb/duplicates, R1-50, with the
 * second key 1), 7268 publish.
 */
const LOCK_KEY = 7268;

/** The most entries of each list of a re-check answer (planner decision P9). */
const RECHECK_LIST_LIMIT = 1000;

/** The highest version of the table check `drive_config_version_version_check`. */
const MAX_VERSION = 999_999;

/** The item rows of 1 insert statement (12 parameters each). */
const ITEM_GROUP = 500;

/** The states of a version in progress: a drive has at most 1 (unique index). */
const IN_PROGRESS: readonly PublishState[] = ['prepared', 'approved', 'awaiting_recheck'];

type Refused = { ok: false } & Refusal;

/** The refusal codes with no more key. */
type PlainCode = Exclude<
  Refusal,
  { state: PublishState } | { version: number } | { detail: string }
>['code'];

export function refuse(code: PlainCode): Refused {
  return { ok: false, code };
}

function invalidState(state: PublishState): Refused {
  return { ok: false, code: 'invalid_state', state };
}

function sameMarker(a: RecheckMarker, b: RecheckMarker): boolean {
  return a.count === b.count && a.lastId === b.lastId;
}

function isVersion(version: number): boolean {
  return Number.isInteger(version) && version >= 1 && version <= MAX_VERSION;
}

/** The pattern checks before any query. */
export function badInput(driveCode: string, version: number): Refused | null {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) {
    return refuse('drive_not_found');
  }
  return isVersion(version) ? null : refuse('version_not_found');
}

/**
 * A write function of the store ran in a transaction that is not read committed. This is an error
 * of the caller (the API runs each write in withAudit with read committed), not a refusal.
 */
export class PublishNeedsReadCommitted extends Error {
  constructor() {
    super('publish_needs_read_committed');
    this.name = 'PublishNeedsReadCommitted';
  }
}

/**
 * The transaction lock of a drive. The functions read the rows again after the lock, so the
 * transaction must have the isolation read committed (each statement sees the rows that the
 * transaction before committed). Throws PublishNeedsReadCommitted with another isolation.
 */
async function lockDrive(trx: Trx, driveCode: string): Promise<void> {
  const level = await sql<{
    level: string;
  }>`select pg_catalog.current_setting('transaction_isolation') as level`.execute(trx);
  if (level.rows[0]?.level !== 'read committed') {
    throw new PublishNeedsReadCommitted();
  }
  await sql`select pg_advisory_xact_lock(${sql.lit(LOCK_KEY)}, hashtext(${driveCode}))`.execute(
    trx,
  );
}

export async function driveStateOf(db: Db, driveCode: string): Promise<DriveState | undefined> {
  const result = await sql<{
    state: DriveState;
  }>`select state from drive_database where drive_code = ${driveCode}`.execute(db);
  return result.rows[0]?.state;
}

interface VersionRow {
  content_hash: string;
  content: string;
  rules_version: string;
}

export async function versionRow(
  db: Db,
  driveCode: string,
  version: number,
): Promise<VersionRow | undefined> {
  const result = await sql<VersionRow>`select content_hash, content, rules_version
    from drive_config_version where drive_code = ${driveCode} and version = ${version}`.execute(db);
  return result.rows[0];
}

interface PublishRow {
  version: number;
  state: Exclude<PublishState, 'recorded'>;
  content_hash: string;
  prepared_by: string;
  decided_by: string | null;
  published_by: string | null;
}

/** The publish rows of a drive. */
async function publishRows(db: Db, driveCode: string): Promise<PublishRow[]> {
  const result = await sql<PublishRow>`select version, state, content_hash, prepared_by,
      decided_by, published_by
    from drive_config_publish where drive_code = ${driveCode} order by version`.execute(db);
  return result.rows;
}

interface OpenRecheck {
  id: string;
  from_version: number;
  marker_count: number;
  marker_last_id: string | null;
}

/** The re-check row of a version in the state `awaiting_approval` (at most 1, unique index). */
async function openRecheck(
  db: Db,
  driveCode: string,
  version: number,
): Promise<OpenRecheck | undefined> {
  const state: RecheckState = 'awaiting_approval';
  const result = await sql<OpenRecheck>`select id::text as id, from_version, marker_count,
      marker_last_id
    from drive_config_recheck
    where drive_code = ${driveCode} and to_version = ${version} and state = ${state}`.execute(db);
  return result.rows[0];
}

/** The stored content loaded again: its hash, its drive code, its version, its rules version. */
function loadRow(
  row: VersionRow,
  driveCode: string,
  version: number,
):
  | { ok: true; config: LoadedDriveConfig }
  | { ok: false; detail: 'content_hash_mismatch' | 'invalid_content' } {
  if (sha256Hex(encodeUtf8(row.content)) !== row.content_hash) {
    return { ok: false, detail: 'content_hash_mismatch' };
  }
  // No page 2 check: a stored version always loads again (owner answer Q4 (b) of #122).
  const loaded = loadDriveConfigText(row.content);
  if (
    !loaded.ok ||
    loaded.facts.driveCode !== driveCode ||
    loaded.facts.version !== version ||
    loaded.rules.version !== row.rules_version
  ) {
    return { ok: false, detail: 'invalid_content' };
  }
  return { ok: true, config: loaded };
}

/** The drive, the version row and the publish rows, or the refusal of a missing drive or version. */
interface Context {
  driveState: DriveState;
  row: VersionRow;
  rows: PublishRow[];
  own: PublishRow | undefined;
  state: PublishState;
  published: number | null;
}

async function contextOf(
  db: Db,
  driveCode: string,
  version: number,
): Promise<({ ok: true } & Context) | Refused> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  const driveState = await driveStateOf(db, driveCode);
  if (driveState === undefined) {
    return refuse('drive_not_found');
  }
  const row = await versionRow(db, driveCode, version);
  if (row === undefined) {
    return refuse('version_not_found');
  }
  const rows = await publishRows(db, driveCode);
  const own = rows.find((entry) => entry.version === version);
  const published = rows.find((entry) => entry.state === 'published')?.version ?? null;
  return { ok: true, driveState, row, rows, own, state: own?.state ?? 'recorded', published };
}

/** The content check of a version: the loaded configuration, or `version_unreadable`. */
function contentOf(
  row: VersionRow,
  driveCode: string,
  version: number,
): { ok: true; config: LoadedDriveConfig } | Refused {
  const loaded = loadRow(row, driveCode, version);
  return loaded.ok ? loaded : { ok: false, code: 'version_unreadable', detail: loaded.detail };
}

/**
 * The content check of the version that the publish makes live (prepare, approve, plan): also the
 * page 2 check of R1-90 (owner answer Q4 (b) of #122). A version that does not fit is refused with
 * `legacy_layout_overflow`; it still reads (contentOf).
 */
function publishContentOf(
  row: VersionRow,
  driveCode: string,
  version: number,
): { ok: true; config: LoadedDriveConfig } | Refused {
  const loaded = contentOf(row, driveCode, version);
  if (!loaded.ok) {
    return loaded;
  }
  const checked = loadDriveConfigText(row.content, { layoutCheck: true });
  return checked.ok ? loaded : refuse('legacy_layout_overflow');
}

/** The drives of the drive list with their publish states, in the order of the drive code. */
export async function listDriveStates(db: Db): Promise<DriveStateEntry[]> {
  const drives = await sql<{
    drive_code: string;
    state: DriveState;
    latest: number | null;
  }>`select d.drive_code, d.state, max(v.version) as latest
    from drive_database d
    left join drive_config_version v on v.drive_code = d.drive_code
    group by d.drive_code, d.state
    order by d.drive_code`.execute(db);
  const publish = await sql<{
    drive_code: string;
    version: number;
    state: PublishState;
  }>`select drive_code, version, state from drive_config_publish
    where state in ('published', 'prepared', 'approved', 'awaiting_recheck')`.execute(db);
  const entries: DriveStateEntry[] = [];
  for (const drive of drives.rows) {
    const rows = publish.rows.filter((row) => row.drive_code === drive.drive_code);
    const published = rows.find((row) => row.state === 'published')?.version ?? null;
    const open = rows.find((row) => IN_PROGRESS.includes(row.state));
    entries.push({
      driveCode: drive.drive_code,
      driveState: drive.state,
      names: await namesOf(db, drive.drive_code, published, drive.latest),
      publishedVersion: published,
      inProgress:
        open === undefined
          ? null
          : {
              version: open.version,
              state: open.state as 'prepared' | 'approved' | 'awaiting_recheck',
            },
      latestVersion: drive.latest,
    });
  }
  return entries;
}

/** The names of a drive: from the published version, else from the highest readable version. */
async function namesOf(
  db: Db,
  driveCode: string,
  published: number | null,
  latest: number | null,
): Promise<{ en: string; bn: string } | null> {
  const order: number[] = published === null ? [] : [published];
  for (let version = latest ?? 0; version >= 1; version -= 1) {
    if (version !== published) {
      order.push(version);
    }
  }
  for (const version of order) {
    const row = await versionRow(db, driveCode, version);
    const loaded = row === undefined ? null : loadRow(row, driveCode, version);
    if (loaded?.ok === true) {
      return { ...loaded.config.facts.names };
    }
  }
  return null;
}

/** The versions of a drive with their publish states, highest version first. */
export async function listVersions(
  db: Db,
  driveCode: string,
): Promise<Outcome<{ publishedVersion: number | null; versions: VersionEntry[] }>> {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) {
    return refuse('drive_not_found');
  }
  if ((await driveStateOf(db, driveCode)) === undefined) {
    return refuse('drive_not_found');
  }
  const result = await sql<{
    version: number;
    state: PublishState | null;
    content_hash: string;
    recorded_at: Date;
    prepared_by: string | null;
    prepared_at: Date | null;
    decided_by: string | null;
    decided_at: Date | null;
    refusal_reason: string | null;
    published_by: string | null;
    published_at: Date | null;
    live_at: Date | null;
    withdrawn_by: string | null;
    withdrawn_at: Date | null;
    withdrawal_reason: string | null;
  }>`select v.version, p.state, v.content_hash, v.recorded_at, p.prepared_by, p.prepared_at,
      p.decided_by, p.decided_at, p.refusal_reason, p.published_by, p.published_at, p.live_at,
      p.withdrawn_by, p.withdrawn_at, p.withdrawal_reason
    from drive_config_version v
    left join drive_config_publish p on p.drive_code = v.drive_code and p.version = v.version
    where v.drive_code = ${driveCode}
    order by v.version desc`.execute(db);
  const versions = result.rows.map((row): VersionEntry => ({
    version: row.version,
    state: row.state ?? 'recorded',
    contentHash: row.content_hash,
    recordedAt: row.recorded_at,
    preparedBy: row.prepared_by,
    preparedAt: row.prepared_at,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    refusalReason: row.refusal_reason,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
    liveAt: row.live_at,
    withdrawnBy: row.withdrawn_by,
    withdrawnAt: row.withdrawn_at,
    withdrawalReason: row.withdrawal_reason,
  }));
  const publishedVersion = versions.find((entry) => entry.state === 'published')?.version ?? null;
  return { ok: true, publishedVersion, versions };
}

/** The configuration of 1 version, loaded again from the stored content. */
export async function readVersionConfig(
  db: Db,
  driveCode: string,
  version: number,
): Promise<Outcome<{ config: LoadedDriveConfig; contentHash: string }>> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  if ((await driveStateOf(db, driveCode)) === undefined) {
    return refuse('drive_not_found');
  }
  const row = await versionRow(db, driveCode, version);
  if (row === undefined) {
    return refuse('version_not_found');
  }
  const loaded = contentOf(row, driveCode, version);
  return loaded.ok ? { ok: true, config: loaded.config, contentHash: row.content_hash } : loaded;
}

/** The stored test candidates of a version, run with the stored content (design §8.4 point 2). */
export async function runTestCandidates(
  db: Db,
  driveCode: string,
  version: number,
): Promise<TestCandidateReport> {
  const missing: TestCandidateReport = {
    status: 'missing',
    total: 0,
    passed: 0,
    failed: 0,
    results: [],
  };
  if (badInput(driveCode, version) !== null) {
    return missing;
  }
  const result = await sql<{
    content: string;
    candidates: string;
    open_points: string | null;
  }>`select v.content, s.candidates, s.open_points
    from drive_config_version v
    join drive_config_test_set s on s.drive_code = v.drive_code and s.version = v.version
    where v.drive_code = ${driveCode} and v.version = ${version}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) {
    return missing;
  }
  const report = runDrive({
    configPath: `${driveCode}/v${String(version)}.json`,
    config: encodeUtf8(row.content),
    candidates: encodeUtf8(row.candidates),
    openPoints: row.open_points === null ? null : encodeUtf8(row.open_points),
  });
  return {
    status: report.status === 'passed' ? 'passed' : 'failed',
    total: report.total,
    passed: report.passed,
    failed: report.failed,
    results: report.results,
  };
}

/** The readable changes from version `from` to version `to` of 1 drive. */
export async function compareVersions(
  db: Db,
  driveCode: string,
  from: number,
  to: number,
): Promise<Outcome<{ identical: boolean; sections: CompareSections }>> {
  const bad = badInput(driveCode, from) ?? badInput(driveCode, to);
  if (bad !== null) {
    return bad;
  }
  if (from === to) {
    return refuse('same_version');
  }
  const a = await readVersionConfig(db, driveCode, from);
  if (!a.ok) {
    return a;
  }
  const b = await readVersionConfig(db, driveCode, to);
  if (!b.ok) {
    return b;
  }
  const view = describeConfigChanges(a.config, b.config);
  if (!view.ok) {
    return refuse('version_unreadable');
  }
  return { ok: true, identical: view.identical, sections: view.sections };
}

/** Step 1 of design §8.4: a super admin prepares a recorded version. */
export async function prepareVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; now: Date },
): Promise<Outcome<{ state: 'prepared'; contentHash: string; from: PublishState }>> {
  const { driveCode, version, actorId, now } = input;
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const context = await contextOf(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  const { row, rows, state } = context;
  if (context.driveState !== 'ready') {
    return refuse('drive_not_ready');
  }
  if (IN_PROGRESS.includes(state) || state === 'published') {
    return invalidState(state);
  }
  const live = rows.filter((entry) => entry.state === 'published' || entry.state === 'superseded');
  if (live.some((entry) => entry.version >= version)) {
    return refuse('version_not_newer');
  }
  const other = rows.find(
    (entry) => entry.version !== version && IN_PROGRESS.includes(entry.state),
  );
  if (other !== undefined) {
    return { ok: false, code: 'version_in_progress', version: other.version };
  }
  const loaded = publishContentOf(row, driveCode, version);
  if (!loaded.ok) {
    return loaded;
  }
  const set = await sql<{
    found: number;
  }>`select 1 as found from drive_config_test_set
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  if (set.rows.length === 0) {
    return refuse('test_candidates_missing');
  }
  if (context.own === undefined) {
    await sql`insert into drive_config_publish (drive_code, version, state, content_hash,
        prepared_by, prepared_at)
      values (${driveCode}, ${version}, 'prepared', ${row.content_hash}, ${actorId}, ${now})`.execute(
      trx,
    );
  } else {
    // From `refused`, `recheck_refused` or `withdrawn` (R1-56, D13): a new 2-person approval.
    await sql`update drive_config_publish set state = 'prepared', content_hash = ${row.content_hash},
        prepared_by = ${actorId}, prepared_at = ${now}, decided_by = null, decided_at = null,
        refusal_reason = null, published_by = null, published_at = null, live_at = null,
        withdrawn_by = null, withdrawn_at = null, withdrawal_reason = null
      where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  }
  return { ok: true, state: 'prepared', contentHash: row.content_hash, from: state };
}

/**
 * True when the person changed or sent the draft of the version (owner answer Q1 (a) of R1-108):
 * the person can then not decide on the version.
 */
async function changedDraft(
  db: Db,
  driveCode: string,
  version: number,
  contentHash: string,
  actorId: string,
): Promise<boolean> {
  const writers = await draftWritersOf(db, { driveCode, version, contentHash });
  return writers.has(actorId.toLowerCase());
}

/**
 * The checks of approve and refuse: the state `prepared` and a second person, who did not change or
 * send the draft of the version.
 */
async function decisionContext(
  trx: Trx,
  driveCode: string,
  version: number,
  actorId: string,
): Promise<({ ok: true } & Context & { own: PublishRow }) | Refused> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const context = await contextOf(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  const { own } = context;
  if (own?.state !== 'prepared') {
    return invalidState(context.state);
  }
  if (own.prepared_by === actorId) {
    return refuse('approver_is_preparer');
  }
  if (await changedDraft(trx, driveCode, version, context.row.content_hash, actorId)) {
    return refuse('approver_changed_draft');
  }
  return { ...context, own };
}

/** Step 2 of design §8.4: a second super admin approves the content that the approver saw. */
export async function approveVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; contentHash: string; now: Date },
): Promise<Outcome<{ state: 'approved'; contentHash: string }>> {
  const { driveCode, version, actorId, contentHash, now } = input;
  const context = await decisionContext(trx, driveCode, version, actorId);
  if (!context.ok) {
    return context;
  }
  if (contentHash !== context.row.content_hash || contentHash !== context.own.content_hash) {
    return refuse('content_changed');
  }
  const loaded = publishContentOf(context.row, driveCode, version);
  if (!loaded.ok) {
    return loaded;
  }
  const report = await runTestCandidates(trx, driveCode, version);
  if (report.status === 'missing') {
    return refuse('test_candidates_missing');
  }
  if (report.status === 'failed') {
    return refuse('test_candidates_failed');
  }
  await sql`update drive_config_publish set state = 'approved', decided_by = ${actorId},
      decided_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return { ok: true, state: 'approved', contentHash };
}

/** A second super admin refuses a prepared version, with a reason. */
export async function refuseVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'refused' }>> {
  const { driveCode, version, actorId, reason, now } = input;
  const context = await decisionContext(trx, driveCode, version, actorId);
  if (!context.ok) {
    return context;
  }
  await sql`update drive_config_publish set state = 'refused', decided_by = ${actorId},
      decided_at = ${now}, refusal_reason = ${reason}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return { ok: true, state: 'refused' };
}

/** The most code points of a withdrawal reason (table check of migration 0023). */
const MAX_REASON = 1000;

/**
 * A super admin withdraws an approved version, with a reason (R1-56, lead decisions D9 to D11): the
 * version is not in progress after it, so the next version can be prepared. 1 person is enough (the
 * preparer and the approver can also withdraw), and the state of the drive does not matter. A
 * reason that is empty or has more than 1000 code points is an error of the caller (the API checks
 * the reason first): the function throws a RangeError before any query.
 */
export async function withdrawVersion(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'withdrawn' }>> {
  const { driveCode, version, actorId, reason, now } = input;
  const length = Array.from(reason).length;
  if (length < 1 || length > MAX_REASON) {
    throw new RangeError('withdrawal_reason_length');
  }
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const context = await contextOf(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  if (context.state !== 'approved') {
    return invalidState(context.state);
  }
  await sql`update drive_config_publish set state = 'withdrawn', withdrawn_by = ${actorId},
      withdrawn_at = ${now}, withdrawal_reason = ${reason}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return { ok: true, state: 'withdrawn' };
}

/**
 * The kind of a publish (no lock, no write): `first` with no published version, `corrigendum`
 * for an approved version after a published version, `renew` for a version in `awaiting_recheck`
 * (planner decision P1). The API calls it before the port, and the write functions call it again
 * under the lock.
 */
export async function planPublish(
  db: Db,
  input: { driveCode: string; version: number },
): Promise<Outcome<PublishPlan>> {
  const { driveCode, version } = input;
  const context = await contextOf(db, driveCode, version);
  if (!context.ok) {
    return context;
  }
  const { state, published, row } = context;
  if (state !== 'approved' && state !== 'awaiting_recheck') {
    return invalidState(state);
  }
  if (context.driveState !== 'ready') {
    return refuse('drive_not_ready');
  }
  if (published !== null && version <= published) {
    return refuse('version_not_newer');
  }
  const newConfig = publishContentOf(row, driveCode, version);
  if (!newConfig.ok) {
    return newConfig;
  }
  if (published === null) {
    return state === 'approved' ? { ok: true, kind: 'first' } : invalidState(state);
  }
  const publishedRow = await versionRow(db, driveCode, published);
  const oldConfig =
    publishedRow === undefined
      ? refuse('version_unreadable')
      : contentOf(publishedRow, driveCode, published);
  if (!oldConfig.ok) {
    return oldConfig;
  }
  const configs = {
    fromVersion: published,
    oldConfig: oldConfig.config,
    newConfig: newConfig.config,
  };
  if (state === 'approved') {
    return { ok: true, kind: 'corrigendum', ...configs };
  }
  const open = await openRecheck(db, driveCode, version);
  if (open === undefined) {
    return refuse('recheck_not_found');
  }
  const stored: RecheckMarker = { count: open.marker_count, lastId: open.marker_last_id };
  return { ok: true, kind: 'renew', ...configs, stored };
}

/** The publish of the first version of a drive: it is live at once (no re-check). */
export async function publishFirst(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; now: Date },
): Promise<Outcome<{ state: 'published' }>> {
  const { driveCode, version, actorId, now } = input;
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const plan = await planPublish(trx, { driveCode, version });
  if (!plan.ok) {
    return plan;
  }
  if (plan.kind !== 'first') {
    return invalidState(plan.kind === 'renew' ? 'awaiting_recheck' : 'approved');
  }
  await sql`update drive_config_publish set state = 'published', published_by = ${actorId},
      published_at = ${now}, live_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return { ok: true, state: 'published' };
}

/** The values of 1 item row, in the order of the insert. */
function notEligibleValues(recheckId: string, entry: RecheckNotEligible) {
  return sql`(${recheckId}::bigint, ${entry.applicationId}, 'not_eligible', ${entry.status},
    null, ${entry.ageResult}, ${JSON.stringify(entry.failedRules)}::jsonb, null, null, null, null,
    null)`;
}

function paise(fee: RecheckFee): number | null {
  return typeof fee === 'number' ? fee : null;
}

function code(fee: RecheckFee): string | null {
  return typeof fee === 'number' ? null : fee.code;
}

function feeChangeValues(recheckId: string, entry: RecheckFeeChange) {
  return sql`(${recheckId}::bigint, ${entry.applicationId}, 'fee_change', ${entry.status},
    ${entry.channel}, null, null, ${paise(entry.oldFee)}::bigint, ${code(entry.oldFee)},
    ${paise(entry.newFee)}::bigint, ${code(entry.newFee)}, ${entry.differencePaise}::bigint)`;
}

/** The item rows of a re-check list, in groups of ITEM_GROUP rows with parameters. */
async function insertItems(trx: Trx, recheckId: string, run: RecheckRun): Promise<void> {
  const values = [
    ...run.notEligible.map((entry) => notEligibleValues(recheckId, entry)),
    ...run.feeChanges.map((entry) => feeChangeValues(recheckId, entry)),
  ];
  for (let start = 0; start < values.length; start += ITEM_GROUP) {
    const group = values.slice(start, start + ITEM_GROUP);
    await sql`insert into drive_config_recheck_item (recheck_id, application_id, kind, status,
        channel, age_result, failed_rules, old_fee_paise, old_fee_code, new_fee_paise,
        new_fee_code, difference_paise)
      values ${sql.join(group)}`.execute(trx);
  }
}

/**
 * The publish of a corrigendum (design §8.4 corrigendum points 1 and 2): stores the re-check list
 * and sets `awaiting_recheck`. The published version does not change until a PRB admin approves
 * the list. A `renew` (a version in `awaiting_recheck`) sets the open list to `stale` first.
 * `expect`: the plan that the caller saw before the port. Under the lock, a different plan kind, a
 * different stored marker, or a `renew` whose new marker is the stored marker (planner decision
 * P1) gives `invalid_state`: of 2 requests at the same time, only 1 stores a list.
 */
export async function storeRecheck(
  trx: Trx,
  input: {
    driveCode: string;
    version: number;
    actorId: string;
    now: Date;
    run: RecheckRun;
    expect: RecheckExpectation;
  },
): Promise<
  Outcome<{
    state: 'awaiting_recheck';
    recheck: { checked: number; notEligible: number; feeChanged: number };
  }>
> {
  const { driveCode, version, actorId, now, run, expect } = input;
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const plan = await planPublish(trx, { driveCode, version });
  if (!plan.ok) {
    return plan;
  }
  const state: PublishState = plan.kind === 'renew' ? 'awaiting_recheck' : 'approved';
  if (
    plan.kind === 'first' ||
    plan.kind !== expect.kind ||
    plan.fromVersion !== run.fromVersion ||
    run.toVersion !== version
  ) {
    return invalidState(state);
  }
  if (plan.kind === 'renew') {
    if (
      expect.kind !== 'renew' ||
      !sameMarker(plan.stored, expect.stored) ||
      sameMarker(plan.stored, run.marker)
    ) {
      return invalidState(state);
    }
    await sql`update drive_config_recheck set state = 'stale'
      where drive_code = ${driveCode} and to_version = ${version}
        and state = 'awaiting_approval'`.execute(trx);
  }
  const inserted = await sql<{ id: string }>`insert into drive_config_recheck (drive_code,
      from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version,
      marker_count, marker_last_id)
    values (${driveCode}, ${run.fromVersion}, ${version}, 'awaiting_approval', ${now},
      ${run.checked}, ${run.notEligible.length}, ${run.feeChanges.length}, ${run.otherVersion},
      ${run.marker.count}, ${run.marker.lastId})
    returning id::text as id`.execute(trx);
  const recheckId = inserted.rows[0]?.id;
  if (recheckId === undefined) {
    throw new Error('recheck_insert_failed');
  }
  await insertItems(trx, recheckId, run);
  await sql`update drive_config_publish set state = 'awaiting_recheck', published_by = ${actorId},
      published_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return {
    ok: true,
    state: 'awaiting_recheck',
    recheck: {
      checked: run.checked,
      notEligible: run.notEligible.length,
      feeChanged: run.feeChanges.length,
    },
  };
}

interface ItemRow {
  application_id: string;
  status: 'draft' | 'submitted';
  channel: 'online' | 'esahaj' | null;
  age_result: RecheckNotEligible['ageResult'] | null;
  failed_rules: string[] | null;
  old_fee_paise: string | null;
  old_fee_code: string | null;
  new_fee_paise: string | null;
  new_fee_code: string | null;
  difference_paise: string | null;
}

function feeOf(amount: string | null, feeCode: string | null): RecheckFee {
  return amount === null ? { code: feeCode ?? '' } : Number(amount);
}

/** `limit` as an integer from 0 to RECHECK_LIST_LIMIT (`NaN`: 0). */
function listLimit(limit: number): number {
  return Number.isNaN(limit) ? 0 : Math.min(RECHECK_LIST_LIMIT, Math.max(0, Math.trunc(limit)));
}

/**
 * The newest re-check list of a version with at most `limit` entries in each list (P9; at most
 * 1000).
 */
export async function readRecheck(
  db: Db,
  driveCode: string,
  version: number,
  limit: number,
): Promise<Outcome<RecheckView>> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  if ((await driveStateOf(db, driveCode)) === undefined) {
    return refuse('drive_not_found');
  }
  if ((await versionRow(db, driveCode, version)) === undefined) {
    return refuse('version_not_found');
  }
  const found = await sql<{
    id: string;
    from_version: number;
    to_version: number;
    state: RecheckState;
    made_at: Date;
    checked: number;
    not_eligible: number;
    fee_changed: number;
    other_version: number;
  }>`select id::text as id, from_version, to_version, state, made_at, checked, not_eligible,
      fee_changed, other_version
    from drive_config_recheck where drive_code = ${driveCode} and to_version = ${version}
    order by id desc limit 1`.execute(db);
  const row = found.rows[0];
  if (row === undefined) {
    return refuse('recheck_not_found');
  }
  const items = (kind: 'not_eligible' | 'fee_change') =>
    sql<ItemRow>`select application_id, status, channel, age_result, failed_rules,
        old_fee_paise::text as old_fee_paise, old_fee_code, new_fee_paise::text as new_fee_paise,
        new_fee_code, difference_paise::text as difference_paise
      from drive_config_recheck_item where recheck_id = ${row.id}::bigint and kind = ${kind}
      order by application_id collate "C" limit ${listLimit(limit)}`.execute(db);
  const notEligible = (await items('not_eligible')).rows.map((item): RecheckNotEligible => ({
    applicationId: item.application_id,
    status: item.status,
    ageResult: item.age_result ?? 'unknown',
    failedRules: item.failed_rules ?? [],
  }));
  const feeChanges = (await items('fee_change')).rows.map((item): RecheckFeeChange => ({
    applicationId: item.application_id,
    status: item.status,
    channel: item.channel ?? 'online',
    oldFee: feeOf(item.old_fee_paise, item.old_fee_code),
    newFee: feeOf(item.new_fee_paise, item.new_fee_code),
    differencePaise: item.difference_paise === null ? null : Number(item.difference_paise),
  }));
  return {
    ok: true,
    fromVersion: row.from_version,
    toVersion: row.to_version,
    state: row.state,
    madeAt: row.made_at,
    checked: row.checked,
    notEligibleCount: row.not_eligible,
    feeChangedCount: row.fee_changed,
    otherVersionCount: row.other_version,
    notEligible,
    feeChanges,
  };
}

/**
 * Why the person cannot approve the re-check of the version, or null (R1-108, R14, owner answers Q1
 * and Q9): the person changed or sent its draft, or prepared, approved or published it. The roles do
 * not matter: a super admin can get the role PRB admin later. The API calls it before it reads the
 * port, and approveRecheck calls it again under the lock.
 */
export async function recheckApproverRefusal(
  db: Db,
  driveCode: string,
  entry: Pick<VersionEntry, 'version' | 'contentHash' | 'preparedBy' | 'decidedBy' | 'publishedBy'>,
  actorId: string,
): Promise<'approver_changed_draft' | 'approver_took_part' | null> {
  if (await changedDraft(db, driveCode, entry.version, entry.contentHash, actorId)) {
    return 'approver_changed_draft';
  }
  const persons = [entry.preparedBy, entry.decidedBy, entry.publishedBy];
  return persons.includes(actorId.toLowerCase()) ? 'approver_took_part' : null;
}

/**
 * The checks of a re-check decision: the state `awaiting_recheck` and the open list. It also gives
 * the state of the drive, the hash of the content and the publish row: only the approval needs them.
 */
async function recheckContext(
  trx: Trx,
  driveCode: string,
  version: number,
): Promise<
  | {
      ok: true;
      open: OpenRecheck;
      driveState: DriveState;
      contentHash: string;
      own: PublishRow;
    }
  | Refused
> {
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const context = await contextOf(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  const { own } = context;
  if (own?.state !== 'awaiting_recheck') {
    return invalidState(context.state);
  }
  const open = await openRecheck(trx, driveCode, version);
  return open === undefined
    ? refuse('recheck_not_found')
    : {
        ok: true,
        open,
        driveState: context.driveState,
        contentHash: context.row.content_hash,
        own,
      };
}

/**
 * A PRB admin approves the re-check list (design §8.4 corrigendum point 3): the version is live.
 * The drive must still be ready (`drive_not_ready`, as the publish). `marker`: the marker that the
 * API read through the port now; a different marker changes nothing (`recheck_stale`, planner
 * decision P1). A person who worked on the version cannot approve (recheckApproverRefusal). The
 * refusal has no such check, because it makes nothing live.
 */
export async function approveRecheck(
  trx: Trx,
  input: {
    driveCode: string;
    version: number;
    actorId: string;
    reason: string | null;
    now: Date;
    marker: RecheckMarker;
  },
): Promise<Outcome<{ state: 'published'; fromVersion: number }>> {
  const { driveCode, version, actorId, reason, now, marker } = input;
  const context = await recheckContext(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  const { open, own, contentHash } = context;
  const refusal = await recheckApproverRefusal(
    trx,
    driveCode,
    {
      version,
      contentHash,
      preparedBy: own.prepared_by,
      decidedBy: own.decided_by,
      publishedBy: own.published_by,
    },
    actorId,
  );
  if (refusal !== null) {
    return refuse(refusal);
  }
  if (context.driveState !== 'ready') {
    return refuse('drive_not_ready');
  }
  if (!sameMarker({ count: open.marker_count, lastId: open.marker_last_id }, marker)) {
    return refuse('recheck_stale');
  }
  // The old published row first: a drive has at most 1 published row (unique index).
  await sql`update drive_config_publish set state = 'superseded', superseded_at = ${now}
    where drive_code = ${driveCode} and state = 'published'`.execute(trx);
  await sql`update drive_config_publish set state = 'published', live_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  await sql`update drive_config_recheck set state = 'approved', decided_by = ${actorId},
      decided_at = ${now}, reason = ${reason}
    where id = ${open.id}::bigint`.execute(trx);
  return { ok: true, state: 'published', fromVersion: open.from_version };
}

/** A PRB admin refuses the re-check list: the published version stays (P10: the reason is shown). */
export async function refuseRecheck(
  trx: Trx,
  input: { driveCode: string; version: number; actorId: string; reason: string; now: Date },
): Promise<Outcome<{ state: 'recheck_refused' }>> {
  const { driveCode, version, actorId, reason, now } = input;
  const context = await recheckContext(trx, driveCode, version);
  if (!context.ok) {
    return context;
  }
  await sql`update drive_config_publish set state = 'recheck_refused', refusal_reason = ${reason}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  await sql`update drive_config_recheck set state = 'refused', decided_by = ${actorId},
      decided_at = ${now}, reason = ${reason}
    where id = ${context.open.id}::bigint`.execute(trx);
  return { ok: true, state: 'recheck_refused' };
}
