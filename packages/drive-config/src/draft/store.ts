// The store of the drive drafts for the prb_admin login (R1-108): the start of a draft from a
// recorded version, the save of 1 part or of the seat matrix, the accept of changed results, the
// move to the next version, the discard and the reads. The write functions take a transaction of
// withAudit or withAuditContext (@prb/audit) with the option `{ isolationLevel: 'read committed' }`
// and the `actorId` of the input: the trigger of 0037 writes the writer rows and refuses another
// person (42501). A refusal is a result: the caller then throws in the callback, so a refusal
// writes nothing. Each query is a fixed `sql` template with parameters.
import { DRIVE_CODE_PATTERN, DRIVE_LIMITS, encodeUtf8, sha256Hex } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import { sql } from 'kysely';
import type { Db, Trx } from '../publish/types.js';
import { applySeatMatrix } from './matrix.js';
import type { SeatMatrixInput } from './matrix.js';
import { acceptedCandidates } from './results.js';
import type { ChangedCandidate, SourceTexts } from './results.js';
import { applyBasicChange, draftBasic, startTexts, withVersion } from './tree.js';
import type { BasicChange, DraftState } from './types.js';

/**
 * The transaction lock of the starts (P18), with the second key 1. The keys 7262 to 7270 are in
 * use.
 */
const LOCK_KEY = 7271;

/** The highest version of the table check `drive_config_version_version_check`. */
const MAX_VERSION = 999_999;

/** The table check of `config`, in bytes. */
const MAX_CONFIG_BYTES = 1_048_576;

/** The table check of `candidates`, in bytes. The loader has the same limit. */
export const MAX_CANDIDATES_BYTES = DRIVE_LIMITS.candidateBytes;

/** The most drafts of the list. */
const LIST_LIMIT = 200;

/**
 * The limits of the start: the live drafts (open or sent), and the starts of 1 person in 24 hours
 * (P18). `sendsPerDay`: the sends of 1 person in 24 hours (R29).
 */
export const DRAFT_LIMITS = { open: 20, perDay: 20, sendsPerDay: 20 } as const;

/** 1 draft. A person is a staff account ID. */
export interface DraftRow {
  id: string;
  driveCode: string;
  version: number;
  state: DraftState;
  revision: number;
  /** The canonical text of the configuration tree. The loader can refuse it. */
  config: string;
  source: { driveCode: string; version: number; contentHash: string };
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
  /** Each person who made or saved the draft, the first one first. */
  writers: string[];
}

/** A draft with the content of its source version (for draftWarnings). */
export interface DraftRead {
  draft: DraftRow;
  sourceContent: string;
}

export type DraftRefusal =
  | {
      code:
        | 'config_draft_not_found'
        | 'version_not_found'
        | 'version_unreadable'
        | 'test_candidates_missing'
        | 'drive_exists'
        | 'config_draft_code_invalid'
        | 'config_draft_changed'
        | 'config_draft_closed'
        | 'config_draft_invalid'
        | 'config_draft_too_large'
        | 'config_draft_open_limit'
        | 'config_draft_day_limit'
        | 'config_draft_version_free'
        | 'config_draft_not_acceptable'
        | 'config_draft_result_unknown'
        | 'config_draft_not_passed'
        | 'config_draft_send_closed'
        | 'config_draft_send_limit';
    }
  | { code: 'config_draft_exists'; draftId: string };

export type DraftOutcome<T> = ({ ok: true } & T) | ({ ok: false } & DraftRefusal);

type Refused = { ok: false } & DraftRefusal;
type PlainCode = Exclude<DraftRefusal, { draftId: string }>['code'];

export function refuse(code: PlainCode): Refused {
  return { ok: false, code };
}

interface DraftColumns {
  id: string;
  drive_code: string;
  version: number;
  state: DraftState;
  revision: number;
  config: string;
  source_drive_code: string;
  source_version: number;
  source_content_hash: string;
  created_by: string;
  created_at: Date;
  updated_by: string;
  updated_at: Date;
  writers: string[];
}

/** The columns of a DraftRow of `drive_config_draft d`. */
const DRAFT_COLUMNS = sql`d.id::text as id, d.drive_code, d.version, d.state, d.revision, d.config,
  d.source_drive_code, d.source_version, d.source_content_hash, d.created_by::text as created_by,
  d.created_at, d.updated_by::text as updated_by, d.updated_at,
  array(select w.staff_id::text from drive_config_draft_writer w where w.draft_id = d.id
    order by w.added_at, w.staff_id) as writers`;

function draftRow(row: DraftColumns): DraftRow {
  return {
    id: row.id,
    driveCode: row.drive_code,
    version: row.version,
    state: row.state,
    revision: row.revision,
    config: row.config,
    source: {
      driveCode: row.source_drive_code,
      version: row.source_version,
      contentHash: row.source_content_hash,
    },
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    writers: row.writers,
  };
}

/** A draft with the content of its source version. It does not read the candidate file. */
export async function readDraft(db: Db, id: string): Promise<DraftRead | undefined> {
  const result = await sql<
    DraftColumns & { source_content: string }
  >`select ${DRAFT_COLUMNS}, v.content as source_content
    from drive_config_draft d
    join drive_config_version v
      on v.drive_code = d.source_drive_code and v.version = d.source_version
    where d.id = ${id}`.execute(db);
  const row = result.rows[0];
  return row === undefined
    ? undefined
    : { draft: draftRow(row), sourceContent: row.source_content };
}

/** The read of a draft that this transaction wrote or locked. */
export async function presentDraft(trx: Trx, id: string): Promise<DraftRead> {
  const read = await readDraft(trx, id);
  if (read === undefined) {
    // No login can delete a draft or a version.
    throw new Error('draft: no row');
  }
  return read;
}

/** The open and the sent drafts, newest change first. */
export async function listOpenDrafts(db: Db): Promise<DraftRow[]> {
  const result = await sql<DraftColumns>`select ${DRAFT_COLUMNS} from drive_config_draft d
    where d.state in ('open', 'sent') order by d.updated_at desc, d.id limit ${LIST_LIMIT}`.execute(
    db,
  );
  return result.rows.map(draftRow);
}

/** A draft with its candidate file, its open points and the 3 texts of its source version. */
export async function readDraftFiles(
  db: Db,
  id: string,
): Promise<
  | { draft: DraftRow; candidates: string; openPoints: string | null; source: SourceTexts }
  | undefined
> {
  const result = await sql<
    DraftColumns & {
      candidates: string;
      open_points: string | null;
      source_content: string;
      source_candidates: string;
      source_open_points: string | null;
    }
  >`select ${DRAFT_COLUMNS}, t.candidates, t.open_points, v.content as source_content,
      s.candidates as source_candidates, s.open_points as source_open_points
    from drive_config_draft d
    join drive_config_draft_test_set t on t.draft_id = d.id
    join drive_config_version v
      on v.drive_code = d.source_drive_code and v.version = d.source_version
    join drive_config_test_set s on s.drive_code = v.drive_code and s.version = v.version
    where d.id = ${id}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) {
    return undefined;
  }
  return {
    draft: draftRow(row),
    candidates: row.candidates,
    openPoints: row.open_points,
    source: {
      content: row.source_content,
      candidates: row.source_candidates,
      openPoints: row.source_open_points,
    },
  };
}

/** The age date of the highest version of each drive. A version with no such text is left out. */
export async function listDriveAgeDates(
  db: Db,
): Promise<{ driveCode: string; ageReferenceDate: string }[]> {
  const result = await sql<{
    drive_code: string;
    content: string;
  }>`select distinct on (drive_code) drive_code, content from drive_config_version
    order by drive_code, version desc`.execute(db);
  return result.rows
    .map(({ drive_code: driveCode, content }) => {
      return { driveCode, ageReferenceDate: draftBasic(content).ageReferenceDate };
    })
    .filter(({ ageReferenceDate }) => ageReferenceDate !== '');
}

interface SourceVersion {
  content: string;
  content_hash: string;
  candidates: string | null;
  open_points: string | null;
}

/** The highest recorded version of a drive code, or 0. */
async function highestVersion(trx: Trx, driveCode: string): Promise<number> {
  const result = await sql<{
    last: number | null;
  }>`select max(version) as last from drive_config_version where drive_code = ${driveCode}`.execute(
    trx,
  );
  return result.rows[0]?.last ?? 0;
}

/** The version that a new draft of a drive code is for. */
async function targetVersion(
  trx: Trx,
  sourceDrive: string,
  driveCode: string,
): Promise<number | null> {
  const last = await highestVersion(trx, driveCode);
  return driveCode === sourceDrive || last === 0 ? last + 1 : null;
}

/** The open or sent draft of a drive code: 1 at most (the key of 0038). */
async function openDraftOf(trx: Trx, driveCode: string): Promise<Refused | null> {
  const result = await sql<{ id: string }>`select id::text as id from drive_config_draft
    where drive_code = ${driveCode} and state in ('open', 'sent')`.execute(trx);
  const row = result.rows[0];
  return row === undefined ? null : { ok: false, code: 'config_draft_exists', draftId: row.id };
}

async function limitOf(
  trx: Trx,
  actorId: string,
  limits: { open: number; perDay: number },
): Promise<Refused | null> {
  const result = await sql<{
    open: number;
    day: number;
  }>`select count(*) filter (where state in ('open', 'sent'))::int as open,
      count(*) filter (where created_by = ${actorId}
        and created_at > now() - interval '24 hours')::int as day
    from drive_config_draft`.execute(trx);
  const { open, day } = result.rows[0] ?? { open: 0, day: 0 };
  if (open >= limits.open) {
    return refuse('config_draft_open_limit');
  }
  return day >= limits.perDay ? refuse('config_draft_day_limit') : null;
}

/**
 * Makes a draft from a recorded version. The same drive code: the next version of the drive.
 * Another code: version 1 of a drive that has no recorded version.
 */
export async function startDraft(
  trx: Trx,
  input: { sourceDrive: string; sourceVersion: number; driveCode: string; actorId: string },
  limits: { open: number; perDay: number } = DRAFT_LIMITS,
): Promise<DraftOutcome<DraftRead>> {
  const { sourceDrive, sourceVersion, driveCode, actorId } = input;
  if (!DRIVE_CODE_PATTERN.test(driveCode)) {
    return refuse('config_draft_code_invalid');
  }
  if (
    !DRIVE_CODE_PATTERN.test(sourceDrive) ||
    !Number.isInteger(sourceVersion) ||
    sourceVersion < 1 ||
    sourceVersion > MAX_VERSION
  ) {
    return refuse('version_not_found');
  }
  // The starts run one after another, so 2 starts at the same time cannot pass a limit.
  await sql`select pg_catalog.pg_advisory_xact_lock(${sql.lit(LOCK_KEY)}, 1)`.execute(trx);

  const found = await sql<SourceVersion>`select v.content, v.content_hash, t.candidates,
      t.open_points
    from drive_config_version v
    left join drive_config_test_set t on t.drive_code = v.drive_code and t.version = v.version
    where v.drive_code = ${sourceDrive} and v.version = ${sourceVersion}`.execute(trx);
  const source = found.rows[0];
  if (source === undefined) {
    return refuse('version_not_found');
  }
  if (sha256Hex(encodeUtf8(source.content)) !== source.content_hash) {
    return refuse('version_unreadable');
  }
  if (source.candidates === null) {
    return refuse('test_candidates_missing');
  }
  const version = await targetVersion(trx, sourceDrive, driveCode);
  if (version === null) {
    return refuse('drive_exists');
  }
  const refusal = (await openDraftOf(trx, driveCode)) ?? (await limitOf(trx, actorId, limits));
  if (refusal !== null) {
    return refusal;
  }

  const { config, candidates } = startTexts(
    { content: source.content, candidates: source.candidates },
    { driveCode, version },
  );
  const added = await sql<{ id: string }>`insert into drive_config_draft (drive_code, version,
      config, source_drive_code, source_version, source_content_hash, created_by, updated_by)
    values (${driveCode}, ${version}, ${config}, ${sourceDrive}, ${sourceVersion},
      ${source.content_hash}, ${actorId}, ${actorId})
    on conflict (drive_code) where state in ('open', 'sent') do nothing
    returning id::text as id`.execute(trx);
  const id = added.rows[0]?.id;
  if (id === undefined) {
    const open = await openDraftOf(trx, driveCode);
    if (open === null) {
      throw new Error('draft: no row after a conflict');
    }
    return open;
  }
  await sql`insert into drive_config_draft_test_set (draft_id, candidates, open_points)
    values (${id}, ${candidates}, ${source.open_points})`.execute(trx);
  return { ok: true, ...(await presentDraft(trx, id)) };
}

/** Locks a draft for a change: it must be open, and the revision must be the present one. */
export async function lockDraft(
  trx: Trx,
  id: string,
  revision: number,
): Promise<DraftOutcome<{ before: DraftRow; sourceContent: string }>> {
  // The lock first: the read after it sees the save that this one waited for.
  const locked = await sql`select 1 from drive_config_draft where id = ${id} for update`.execute(
    trx,
  );
  if (locked.rows.length === 0) {
    return refuse('config_draft_not_found');
  }
  const { draft: before, sourceContent } = await presentDraft(trx, id);
  if (before.state !== 'open') {
    return refuse('config_draft_closed');
  }
  if (before.revision !== revision) {
    return refuse('config_draft_changed');
  }
  return { ok: true, before, sourceContent };
}

/** The change of a draft: its rows before and after, and the content of its source version. */
type Changed = DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>;

function tooLong(text: string, limit: number): boolean {
  return encodeUtf8(text).length > limit;
}

/** Writes the next revision of a draft that this transaction locked. */
async function storeNext(
  trx: Trx,
  before: DraftRow,
  actorId: string,
  next: { config: string; version: number },
): Promise<DraftOutcome<{ after: DraftRow }>> {
  const { id, revision } = before;
  if (tooLong(next.config, MAX_CONFIG_BYTES)) {
    return refuse('config_draft_too_large');
  }
  const updated = await sql`update drive_config_draft
    set config = ${next.config}, version = ${next.version}, revision = revision + 1,
      updated_by = ${actorId}, updated_at = now()
    where id = ${id} and revision = ${revision} and state = 'open'
    returning id`.execute(trx);
  if (updated.rows.length === 0) {
    return refuse('config_draft_changed');
  }
  const { draft: after } = await presentDraft(trx, id);
  return { ok: true, after };
}

/**
 * Writes the candidate file of a draft that this transaction locked. The trigger of 0038 writes the
 * writer row of the person.
 */
async function storeCandidates(trx: Trx, id: string, candidates: string): Promise<Refused | null> {
  if (tooLong(candidates, MAX_CANDIDATES_BYTES)) {
    return refuse('config_draft_too_large');
  }
  await sql`update drive_config_draft_test_set set candidates = ${candidates}
    where draft_id = ${id}`.execute(trx);
  return null;
}

/** The files of a draft that this transaction locked. */
export async function lockedFiles(trx: Trx, id: string) {
  const files = await readDraftFiles(trx, id);
  if (files === undefined) {
    // A start writes the draft and its test set in 1 transaction, and no login can delete them.
    throw new Error('draft: no test set');
  }
  return files;
}

/** Writes 1 changed configuration into an open draft, when the revision is the present one. */
async function saveConfig(
  trx: Trx,
  input: { id: string; revision: number; actorId: string },
  change: (
    config: string,
    sourceContent: string,
  ) => { ok: true; config: string } | { ok: false; code: 'config_draft_invalid' },
): Promise<Changed> {
  const locked = await lockDraft(trx, input.id, input.revision);
  if (!locked.ok) {
    return locked;
  }
  const { before, sourceContent } = locked;
  const changed = change(before.config, sourceContent);
  if (!changed.ok) {
    return refuse(changed.code);
  }
  const { version } = before;
  const stored = await storeNext(trx, before, input.actorId, { config: changed.config, version });
  return stored.ok ? { ok: true, before, after: stored.after, sourceContent } : stored;
}

/** Writes 1 change into an open draft, when the revision is the present one. */
export function saveDraft(
  trx: Trx,
  input: { id: string; revision: number; actorId: string; change: BasicChange },
): Promise<Changed> {
  return saveConfig(trx, input, (config, sourceContent) =>
    applyBasicChange(config, input.change, sourceContent),
  );
}

/** Writes the whole seat matrix into an open draft, when the revision is the present one. */
export function saveSeatMatrix(
  trx: Trx,
  input: { id: string; revision: number; actorId: string; matrix: SeatMatrixInput },
): Promise<Changed> {
  return saveConfig(trx, input, (config) => applySeatMatrix(config, input.matrix));
}

/**
 * Accepts all changed results of the given test candidates: the new results go into the candidate
 * file of the draft. The revision also goes up, so 2 accepts at the same time give 1 (R9).
 */
export async function acceptResults(
  trx: Trx,
  input: {
    id: string;
    revision: number;
    actorId: string;
    ids: readonly string[];
    areaCodes: AreaCodes;
  },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; accepted: ChangedCandidate[] }>> {
  const { id, revision, actorId, ids, areaCodes } = input;
  const locked = await lockDraft(trx, id, revision);
  if (!locked.ok) {
    return locked;
  }
  const { before } = locked;
  const { driveCode, version, config } = before;
  const { candidates, openPoints, source } = await lockedFiles(trx, id);
  const result = acceptedCandidates(
    { driveCode, version, config, candidates, openPoints, areaCodes, source },
    ids,
  );
  if (!result.ok) {
    return refuse(result.code);
  }
  const refusal = await storeCandidates(trx, id, result.candidates);
  if (refusal !== null) {
    return refusal;
  }
  const stored = await storeNext(trx, before, actorId, { config, version });
  return stored.ok ? { ok: true, before, after: stored.after, accepted: result.accepted } : stored;
}

/**
 * Moves an open draft to the version after the highest recorded one of its drive, when another
 * version took its number. The content stays. A draft from another drive cannot move (R13): else
 * the next version gets the rules of the other drive.
 */
export async function moveDraftVersion(
  trx: Trx,
  input: { id: string; revision: number; actorId: string },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow }>> {
  const { id, revision, actorId } = input;
  const locked = await lockDraft(trx, id, revision);
  if (!locked.ok) {
    return locked;
  }
  const { before } = locked;
  const { driveCode, config } = before;
  const highest = await highestVersion(trx, driveCode);
  if (highest < before.version) {
    return refuse('config_draft_version_free');
  }
  if (before.source.driveCode !== driveCode) {
    return refuse('drive_exists');
  }
  const version = highest + 1;
  if (version > MAX_VERSION) {
    return refuse('config_draft_invalid');
  }
  const { candidates } = await lockedFiles(trx, id);
  const texts = withVersion({ config, candidates }, { driveCode, version });
  const refusal = await storeCandidates(trx, id, texts.candidates);
  if (refusal !== null) {
    return refusal;
  }
  const stored = await storeNext(trx, before, actorId, { config: texts.config, version });
  return stored.ok ? { ok: true, before, after: stored.after } : stored;
}

/** Closes an open draft, when the revision is the present one. No row is deleted. */
export async function discardDraft(
  trx: Trx,
  input: { id: string; revision: number; actorId: string },
): Promise<DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>> {
  const { id, revision, actorId } = input;
  const locked = await lockDraft(trx, id, revision);
  if (!locked.ok) {
    return locked;
  }
  const updated = await sql`update drive_config_draft
    set state = 'discarded', revision = revision + 1, updated_by = ${actorId}, updated_at = now()
    where id = ${id} and revision = ${revision} and state = 'open'
    returning id`.execute(trx);
  if (updated.rows.length === 0) {
    return refuse('config_draft_changed');
  }
  const { draft: after } = await presentDraft(trx, id);
  return { ok: true, before: locked.before, after, sourceContent: locked.sourceContent };
}
