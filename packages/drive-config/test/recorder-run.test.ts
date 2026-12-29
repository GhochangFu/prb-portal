// The record of a sent draft (R1-108): the good runs, and what a person can do after each end.
import { createDriveDatabase } from '@prb/db';
import { encodeUtf8 } from '@prb/drives';
import type { Kysely } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelSend,
  checkDraft,
  listOpenDrafts,
  moveDraftVersion,
  saveDraft,
  startDraft,
} from '../src/draft-entry.js';
import { recordDriveConfig } from '../src/index.js';
import { prepareRecord } from '../src/prepare-record.js';
import { compareVersions, listVersions } from '../src/publish-entry.js';
import { publishForTest } from '../src/test-support/index.js';
import { NEW_CODE, good, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { ACTOR, REASON } from './support/record.js';
import {
  directRequest,
  directTexts,
  expectRefused,
  recorderEvents,
  requestRow,
  sent,
  sentDraft,
  testRecorder,
  versionRows,
} from './support/recorder.js';
import type { TestRecorder } from './support/recorder.js';
import { CODE, REPO_DRIVES_ROOT, configPath } from './support/trees.js';

let w: DraftWorld;
let recorder: TestRecorder;

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
  recorder = await testRecorder(w);
});

afterEach(async () => {
  await recorder.close();
});

/** The drive databases of the server. */
function databases(): Promise<string[]> {
  return w.superuser(async (client) => {
    const result = await client.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_drive\\_%' order by 1",
    );
    return result.rows.map((row) => row.datname);
  });
}

async function recordedRun(requestId: string): Promise<void> {
  expect(await recorder.runOnce()).toStrictEqual({
    kind: 'done',
    requestId,
    state: 'recorded',
    code: null,
  });
}

describe('the record of a sent draft', () => {
  it('TC-R1-108-73 version 1 of a new drive, after an operator made the database', async () => {
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'idle' });
    const first = await sentDraft(w, (draft) => w.saved(draft, names('KP Constable 2027')));
    const before = await databases();
    await expectRefused(w, recorder, first, 'drive_not_found');
    expect(await databases()).toEqual(before);
    const rows = await w.superuser((client) =>
      client.query('select 1 from drive_database where drive_code = $1', [NEW_CODE]),
    );
    expect(rows.rows).toEqual([]);

    await createDriveDatabase({ code: NEW_CODE }, { url: w.migratorUrl });
    const { draft, requestId } = await sent(w, { ...first.draft, state: 'open' });
    expect(requestId).not.toBe(first.requestId);
    await recordedRun(requestId);

    const files = await w.filesOf(draft.id);
    expect(await versionRows(w)).toStrictEqual({
      versions: [{ drive_code: NEW_CODE, version: 1, content: draft.config }],
      sets: [
        {
          drive_code: NEW_CODE,
          version: 1,
          candidates: files.candidates,
          open_points: files.openPoints,
        },
      ],
    });
    // The hash of the check, of the command and of the table is the same.
    const { config, driveCode, version } = draft;
    const check = checkDraft({ driveCode, version, config, ...files, areaCodes: w.areaCodes });
    const prepared = prepareRecord({
      configPath: configPath(REPO_DRIVES_ROOT, NEW_CODE, 1),
      config: encodeUtf8(config),
      candidates: encodeUtf8(files.candidates),
      openPoints: encodeUtf8(files.openPoints ?? ''),
    });
    if (!prepared.ok) {
      throw new Error(prepared.code);
    }
    const stored = await w.superuser((client) =>
      client.query(
        'select content_hash, rules_version, recorded_by from drive_config_version where drive_code = $1',
        [NEW_CODE],
      ),
    );
    expect(stored.rows).toStrictEqual([
      {
        content_hash: prepared.record.contentHash,
        rules_version: `${NEW_CODE}.v1`,
        recorded_by: 'prb_recorder',
      },
    ]);
    expect(check.contentHash).toBe(prepared.record.contentHash);

    expect(await requestRow(w, requestId)).toMatchObject({
      state: 'recorded',
      attempts: 1,
      result_code: null,
    });
    expect(await w.draftOf(draft.id)).toStrictEqual({ ...draft, state: 'recorded' });
    await w.refused(
      () =>
        w.step(w.sa1, (trx) =>
          saveDraft(trx, {
            id: draft.id,
            revision: draft.revision,
            actorId: w.sa1,
            change: names('Another name'),
          }),
        ),
      'config_draft_closed',
    );
    expect(recorder.lines).toStrictEqual([
      {
        event: 'recorder_request_done',
        level: 'info',
        requestId: first.requestId,
        draftId: draft.id,
        driveCode: NEW_CODE,
        version: 1,
        code: 'drive_not_found',
      },
      {
        event: 'recorder_request_done',
        level: 'info',
        requestId,
        draftId: draft.id,
        driveCode: NEW_CODE,
        version: 1,
        code: 'recorded',
      },
    ]);
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'idle' });
  });

  it('TC-R1-108-74 version 2 of a drive with a published version', async () => {
    await publishForTest(w.first as unknown as Kysely<unknown>, {
      driveCode: CODE,
      version: 1,
      now: new Date(),
    });
    const before = await databases();
    const { requestId } = await sentDraft(
      w,
      (draft) => w.saved(draft, names('KP Constable 2027')),
      CODE,
    );
    await recordedRun(requestId);
    expect(await databases()).toEqual(before);
    expect(good(await listVersions(w.first, CODE))).toMatchObject({ publishedVersion: 1 });
    const compared = good(await compareVersions(w.first, CODE, 1, 2));
    const paths = Object.values(compared.sections)
      .flat()
      .map((change) => (change as { path: string }).path)
      .sort();
    // The label of the category UR: a new draft has "Unreserved (UR)" (R1-149).
    const label = 'rules.form.fields[2].options[0].label';
    expect(paths).toEqual([
      'advertisementNo',
      'names.bn',
      'names.en',
      `${label}.bn`,
      `${label}.en`,
    ]);
  });

  it('TC-R1-108-76 (record) the stored texts are the bytes that the sender sent', async () => {
    await w.setDrive(NEW_CODE, 'ready');
    const texts = directTexts(w, NEW_CODE, 1);
    // The same candidates with other white space.
    const candidates = `${JSON.stringify(JSON.parse(texts.candidates))}\n\n`;
    const { requestId } = await directRequest(w, { ...texts, candidates });
    await recordedRun(requestId);
    const { versions, sets } = await versionRows(w);
    expect(versions[0]?.content).toBe(texts.config);
    expect(sets[0]?.candidates).toBe(candidates);
    expect(sets[0]?.open_points).toBe(texts.openPoints);
  });

  it('TC-R1-108-125 (recorded) the event has the source of the draft', async () => {
    const start = await w.started(CODE);
    await w.addVersion(CODE, 2);
    await w.addVersion(CODE, 3);
    const moved = good(
      await w.step(w.sa1, (trx) =>
        moveDraftVersion(trx, { id: start.id, revision: start.revision, actorId: w.sa1 }),
      ),
    ).after;
    const { requestId } = await sent(w, moved);
    await recordedRun(requestId);
    const events = await recorderEvents(w, requestId);
    expect(events.map(({ action }) => action)).toEqual([
      'drive_config.recorded',
      'drive_config_draft.recorded',
    ]);
    expect(events[1]?.new_value).toStrictEqual({
      driveCode: CODE,
      version: 4,
      sourceDrive: CODE,
      sourceVersion: 1,
      resultCode: null,
    });
  });
});

describe('after a refusal', () => {
  it('TC-R1-108-79 the command records the version first', async () => {
    const request = await sentDraft(w, undefined, CODE);
    const files = await w.filesOf(request.draft.id);
    const other = await w.started('kp_a_2027');
    const named = await w.saved(other, names('The version of the command'));
    const config = JSON.parse(named.config) as Record<string, unknown>;
    config.driveCode = CODE;
    config.version = 2;
    (config.rules as Record<string, unknown>).version = `${CODE}.v2`;
    const result = await recordDriveConfig({
      files: {
        configPath: configPath(REPO_DRIVES_ROOT, CODE, 2),
        config: encodeUtf8(JSON.stringify(config)),
        candidates: encodeUtf8(files.candidates),
        openPoints: encodeUtf8(files.openPoints ?? ''),
      },
      actor: ACTOR,
      reason: REASON,
      url: w.migratorUrl,
    });
    expect(result).toMatchObject({ ok: true, recorded: true });
    await expectRefused(w, recorder, request, 'version_conflict');

    const { id, revision } = request.draft;
    const { after } = good(
      await w.step(w.sa1, (trx) => moveDraftVersion(trx, { id, revision, actorId: w.sa1 })),
    );
    expect(after.version).toBe(3);
    const next = await sent(w, after);
    await recordedRun(next.requestId);
    const { versions } = await versionRows(w);
    expect(versions.map(({ version }) => version)).toEqual([2, 3]);
    expect(versions[0]?.content).toContain('The version of the command');
  });

  it('TC-R1-108-94 a sent draft is live, and each end opens it again', async () => {
    const start = (limits?: { open: number; perDay: number }, driveCode = NEW_CODE) =>
      w.step(w.sa2, (trx) =>
        startDraft(trx, { sourceDrive: CODE, sourceVersion: 1, driveCode, actorId: w.sa2 }, limits),
      );
    let draft = await w.started();
    const ends = {
      refused: () => expect(recorder.runOnce()).resolves.toMatchObject({ state: 'refused' }),
      failed: async (requestId: string) => {
        await w.forced((client) =>
          client.query('update drive_config_record_request set attempts = 5 where id = $1', [
            requestId,
          ]),
        );
        await expect(recorder.runOnce()).resolves.toMatchObject({ state: 'failed' });
      },
      cancelled: async (requestId: string) => {
        good(await w.step(w.sa2, (trx) => cancelSend(trx, { id: draft.id, requestId })));
      },
    };
    for (const [state, end] of Object.entries(ends)) {
      const request = await sent(w, draft);
      expect(await start(), state).toStrictEqual({
        ok: false,
        code: 'config_draft_exists',
        draftId: draft.id,
      });
      expect(await listOpenDrafts(w.first)).toStrictEqual([request.draft]);
      expect(await start({ open: 1, perDay: 20 }, 'kp_a_2027')).toStrictEqual({
        ok: false,
        code: 'config_draft_open_limit',
      });
      await end(request.requestId);
      expect(await requestRow(w, request.requestId)).toMatchObject({ state });
      expect(await w.draftOf(draft.id)).toStrictEqual({ ...draft, state: 'open' });
      draft = await w.saved(draft, names(`KP Constable ${state}`));
    }
  });
});
