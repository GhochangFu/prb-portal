// Helpers of the recorder tests (R1-108): a draft that a person sent, a request that the login
// prb_admin wrote directly, and a recorder with the login prb_recorder. The worker thread runs from
// `dist`, so the package must be built first (the script `test` does it).
import { withAudit } from '@prb/audit';
import { sql } from 'kysely';
import { expect } from 'vitest';
import { checkDraft, sendDraft } from '../../src/draft-entry.js';
import type { DraftRow } from '../../src/draft-entry.js';
import { startTexts } from '../../src/draft/tree.js';
import { openRecorderWith } from '../../src/recorder/run.js';
import type { Recorder, RecorderDeps, RecorderLog, RunHooks } from '../../src/recorder/run.js';
import type { SourceTexts } from './draft.js';
import { good, hashOf } from './draft-world.js';
import type { DraftWorld } from './draft-world.js';
import { CODE } from './trees.js';
import { RECORDER_PASSWORD } from './world.js';

export const SEND_REASON = 'Record the new drive of 2027';

export type LogLine = Parameters<RecorderLog>[0];

export interface SentDraft {
  draft: DraftRow;
  requestId: string;
}

/** The URL of a login of the world of the test. */
function urlOf(w: DraftWorld, user: string, password: string): string {
  const url = new URL(w.migratorUrl);
  url.username = user;
  url.password = password;
  return url.href;
}

export function recorderUrl(w: DraftWorld): string {
  return urlOf(w, 'prb_recorder', RECORDER_PASSWORD);
}

export interface TestRecorder extends Recorder {
  lines: LogLine[];
}

/** A recorder of a test. Each log line is in `lines`. */
export async function testRecorder(
  w: DraftWorld,
  options: Omit<Partial<RecorderDeps>, 'log'> & {
    url?: string;
    reserved?: readonly string[];
    hooks?: RunHooks;
  } = {},
): Promise<TestRecorder> {
  const { url = recorderUrl(w), reserved = ['efr_rifleman_2027'], hooks = {}, ...deps } = options;
  const lines: LogLine[] = [];
  const recorder = await openRecorderWith(
    { databaseUrl: url, reservedDriveCodes: new Set(reserved) },
    {
      workerUrl: new URL('../../dist/recorder/check-worker.js', import.meta.url),
      ...deps,
      log: (line) => lines.push(line),
    },
    hooks,
  );
  return { ...recorder, lines };
}

/** Sends a draft with the store function of the API. */
export async function sent(w: DraftWorld, draft: DraftRow, actorId = w.sa1): Promise<SentDraft> {
  const { id, revision } = draft;
  const input = { id, revision, actorId, reason: SEND_REASON, areaCodes: w.areaCodes };
  const result = good(await w.step(actorId, (trx) => sendDraft(trx, input)));
  return { draft: result.draft, requestId: result.requestId };
}

/** A new draft of version 1 of exam 32 with an edit, and its request. */
export async function sentDraft(
  w: DraftWorld,
  edit: (draft: DraftRow) => Promise<DraftRow> = (draft) => Promise.resolve(draft),
  driveCode?: string,
): Promise<SentDraft> {
  return sent(w, await edit(await w.started(driveCode)));
}

export interface DirectTexts {
  driveCode: string;
  version: number;
  config: string;
  candidates: string;
  openPoints: string | null;
  source: { driveCode: string; version: number; contentHash: string };
}

/** The texts of a draft that the store would start: only the code and the version are new. */
export function directTexts(
  w: DraftWorld,
  driveCode: string,
  version: number,
  source: SourceTexts = w.r,
): DirectTexts {
  return {
    driveCode,
    version,
    ...startTexts(source, { driveCode, version }),
    openPoints: source.openPoints,
    source: { driveCode: CODE, version: 1, contentHash: hashOf(source.content) },
  };
}

/** The check of the page for the texts: a test shows that only the recorder refuses them. */
export function checkOf(w: DraftWorld, texts: DirectTexts, source: SourceTexts = w.r): string {
  const { driveCode, version, config, candidates, openPoints } = texts;
  const { areaCodes } = w;
  return checkDraft({ driveCode, version, config, candidates, openPoints, areaCodes, source })
    .status;
}

/**
 * A draft and its request as a taken-over login prb_admin writes them: with SQL, with correct hashes
 * and with no check.
 */
export function directRequest(w: DraftWorld, texts: DirectTexts): Promise<SentDraft> {
  const { driveCode, version, config, candidates, openPoints, source } = texts;
  return withAudit(
    w.first,
    { actorId: w.sa1, actorRole: 'super_admin', action: 'test.direct', ip: '192.0.2.7' },
    async (trx) => {
      const added = await sql<{ id: string }>`insert into drive_config_draft (drive_code, version,
          config, source_drive_code, source_version, source_content_hash, created_by, updated_by)
        values (${driveCode}, ${version}, ${config}, ${source.driveCode}, ${source.version},
          ${source.contentHash}, ${w.sa1}, ${w.sa1})
        returning id::text as id`.execute(trx);
      const id = added.rows[0]?.id ?? '';
      await sql`insert into drive_config_draft_test_set (draft_id, candidates, open_points)
        values (${id}, ${candidates}, ${openPoints})`.execute(trx);
      const request = await sql<{ id: string }>`insert into drive_config_record_request (draft_id,
          drive_code, version, draft_revision, content_hash, candidates_hash, open_points_hash,
          requested_by, reason)
        values (${id}, ${driveCode}, ${version}, 1, ${hashOf(config)}, ${hashOf(candidates)},
          ${openPoints === null ? null : hashOf(openPoints)}, ${w.sa1}, ${SEND_REASON})
        returning id::text as id`.execute(trx);
      await sql`update drive_config_draft set state = 'sent' where id = ${id}`.execute(trx);
      return { id, requestId: request.rows[0]?.id ?? '' };
    },
    { isolationLevel: 'read committed' },
  ).then(async ({ id, requestId }) => ({ draft: await w.draftOf(id), requestId }));
}

export interface RequestRow {
  state: string;
  attempts: number;
  result_code: string | null;
  expected_version: number | null;
  next_attempt_at: Date;
  claimed_at: Date | null;
  finished_at: Date | null;
}

export function requestRow(w: DraftWorld, id: string): Promise<RequestRow> {
  return w.superuser(async (client) => {
    const result = await client.query<RequestRow>(
      'select * from drive_config_record_request where id = $1',
      [id],
    );
    const [row] = result.rows;
    if (row === undefined) {
      throw new Error('no request');
    }
    return row;
  });
}

export interface VersionRows {
  versions: { drive_code: string; version: number; content: string }[];
  sets: { drive_code: string; version: number; candidates: string; open_points: string | null }[];
}

/** The versions and the test sets, but not version 1 of exam 32. */
export function versionRows(w: DraftWorld): Promise<VersionRows> {
  return w.superuser(async (client) => {
    const versions = await client.query<VersionRows['versions'][number]>(
      'select drive_code, version, content from drive_config_version where drive_code <> $1 or version > 1 order by 1, 2',
      [CODE],
    );
    const sets = await client.query<VersionRows['sets'][number]>(
      'select drive_code, version, candidates, open_points from drive_config_test_set where drive_code <> $1 or version > 1 order by 1, 2',
      [CODE],
    );
    return { versions: versions.rows, sets: sets.rows };
  });
}

export interface EventRow {
  action: string;
  actor_id: string | null;
  actor_role: string;
  object_id: string;
  new_value: unknown;
  reason: string | null;
  request_id: string | null;
  db_user: string;
}

/** The audit events of the login prb_recorder for a request, the oldest one first. */
export function recorderEvents(w: DraftWorld, requestId: string): Promise<EventRow[]> {
  return w.superuser(async (client) => {
    const result = await client.query<EventRow>(
      "select action, actor_id, actor_role, object_id, new_value, reason, request_id, db_user from audit_event where request_id = $1 and db_user = 'prb_recorder' order by id",
      [requestId],
    );
    return result.rows;
  });
}

/** 1 run gives the refusal, the draft is open again with the same text, and there is no version. */
export async function expectRefused(
  w: DraftWorld,
  recorder: Recorder,
  { draft, requestId }: SentDraft,
  code: string,
  state: 'refused' | 'failed' = 'refused',
): Promise<void> {
  const before = await versionRows(w);
  expect(await recorder.runOnce()).toStrictEqual({ kind: 'done', requestId, state, code });
  const row = await requestRow(w, requestId);
  expect(row).toMatchObject({ state, result_code: code });
  expect(row.finished_at).toBeInstanceOf(Date);
  expect(await w.draftOf(draft.id)).toStrictEqual({ ...draft, state: 'open' });
  expect(await versionRows(w)).toStrictEqual(before);
  expect(await recorderEvents(w, requestId)).toStrictEqual([
    {
      action: 'drive_config_draft.record_refused',
      actor_id: w.sa1,
      actor_role: 'system',
      object_id: draft.id,
      new_value: {
        driveCode: draft.driveCode,
        version: draft.version,
        sourceDrive: draft.source.driveCode,
        sourceVersion: draft.source.version,
        resultCode: code,
      },
      reason: null,
      request_id: requestId,
      db_user: 'prb_recorder',
    },
  ]);
}

/** The next run takes the request again: a stale claim, or the wait after a fault is over. */
export function dueAgain(w: DraftWorld, requestId: string): Promise<void> {
  return w.forced((client) =>
    client.query(
      "update drive_config_record_request set next_attempt_at = now() - interval '1 second', claimed_at = now() - interval '11 minutes' where id = $1",
      [requestId],
    ),
  );
}
