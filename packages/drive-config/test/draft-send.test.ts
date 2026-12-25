// Tests of the send of a draft, its cancel, the move to the next version and the read of the send
// (R1-108), with the login prb_admin.
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelSend,
  checkDraft,
  draftBasic,
  moveDraftVersion,
  readSend,
  sendDraft,
  startDraft,
} from '../src/draft-entry.js';
import type { DraftRow } from '../src/draft-entry.js';
import type { CentralTables } from '../src/tables.js';
import { fullFee, objectOf, post, posts } from './support/draft.js';
import { NEW_CODE, NO_ID, good, hashOf, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { CODE } from './support/trees.js';

const REASON = 'Record the new drive';

let w: DraftWorld;

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
});

interface SendOptions {
  actorId?: string;
  revision?: number;
  limits?: { sendsPerDay: number };
  db?: Kysely<CentralTables>;
}

function send(draft: Pick<DraftRow, 'id' | 'revision'>, options: SendOptions = {}) {
  const { actorId = w.sa1, revision = draft.revision, limits, db } = options;
  const input = { id: draft.id, revision, actorId, reason: REASON, areaCodes: w.areaCodes };
  return w.step(actorId, (trx) => sendDraft(trx, input, limits), db);
}

function cancel(id: string, requestId: string, actorId = w.sa1) {
  return w.step(actorId, (trx) => cancelSend(trx, { id, requestId }));
}

function move(
  draft: Pick<DraftRow, 'id' | 'revision'>,
  actorId = w.sa1,
  db?: Kysely<CentralTables>,
) {
  const input = { id: draft.id, revision: draft.revision, actorId };
  return w.step(actorId, (trx) => moveDraftVersion(trx, input), db);
}

function requests(): Promise<Record<string, unknown>[]> {
  return w.superuser(async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select * from drive_config_record_request order by requested_at',
    );
    return result.rows;
  });
}

/** Sets the state of a request as the superuser, with valid other columns. */
function setRequest(
  id: string,
  state: string,
  resultCode: string | null = null,
  expectedVersion: number | null = null,
): Promise<void> {
  return w.forced((client) =>
    client.query(
      "update drive_config_record_request set state = $2, claimed_at = now(), finished_at = case when $2 in ('recorded', 'refused', 'failed', 'cancelled') then now() end, result_code = $3, expected_version = $4 where id = $1",
      [id, state, resultCode, expectedVersion],
    ),
  );
}

function setState(id: string, state: string): Promise<void> {
  return w.forced((client) =>
    client.query('update drive_config_draft set state = $2 where id = $1', [id, state]),
  );
}

describe('the send of a draft', () => {
  it('TC-R1-108-77 (store) the request row, and only the state of the draft changes', async () => {
    const draft = await w.started();
    const files = await w.filesOf(draft.id);
    const check = checkDraft({
      driveCode: draft.driveCode,
      version: draft.version,
      config: draft.config,
      candidates: files.candidates,
      openPoints: files.openPoints,
      areaCodes: w.areaCodes,
      source: files.source,
    });
    expect(check.status).toBe('passed');

    // The sender is not the last writer.
    const sent = good(await send(draft, { actorId: w.sa2 }));
    expect(sent.contentHash).toBe(check.contentHash);
    expect(sent.contentHash).toBe(hashOf(draft.config));
    expect(sent.draft).toStrictEqual({ ...draft, state: 'sent' });
    expect(await w.draftOf(draft.id)).toStrictEqual(sent.draft);
    expect(sent.draft.writers).toStrictEqual([w.sa1]);

    const rows = await requests();
    expect(rows).toHaveLength(1);
    expect(files.openPoints).not.toBeNull();
    expect(rows[0]).toMatchObject({
      id: sent.requestId,
      draft_id: draft.id,
      drive_code: NEW_CODE,
      version: 1,
      draft_revision: 1,
      content_hash: check.contentHash,
      candidates_hash: hashOf(files.candidates),
      open_points_hash: hashOf(files.openPoints ?? ''),
      requested_by: w.sa2,
      reason: REASON,
      state: 'queued',
      attempts: 0,
      finished_at: null,
      result_code: null,
    });
  });

  it('TC-R1-108-77 (store, open points) a draft with no open points has no hash of them', async () => {
    const draft = await w.started();
    const files = await w.filesOf(draft.id);
    const root = objectOf(files.candidates);
    for (const entry of root.candidates as Record<string, unknown>[]) {
      delete entry.openPoint;
      delete entry.legacy;
    }
    delete root.notConfigured;
    await w.forced((client) =>
      client.query(
        'update drive_config_draft_test_set set candidates = $2, open_points = null where draft_id = $1',
        [draft.id, JSON.stringify(root)],
      ),
    );
    good(await send(draft));
    expect((await requests())[0]).toMatchObject({
      candidates_hash: hashOf(JSON.stringify(root)),
      open_points_hash: null,
    });
  });

  it('TC-R1-108-77 (store, race) 2 sends at the same time give 1 request', async () => {
    const draft = await w.started();
    const results = await Promise.all([send(draft), send(draft, { actorId: w.sa2, db: w.second })]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_closed' },
    ]);
    expect(await requests()).toHaveLength(1);
    await w.refused(() => send(draft), 'config_draft_closed');
  });

  it('TC-R1-108-72 (store) a draft that is not ready is not sent', async () => {
    const draft = await w.started();
    await w.refused(() => send({ id: NO_ID, revision: 1 }), 'config_draft_not_found');
    await w.refused(() => send(draft, { revision: 2 }), 'config_draft_changed');
    // An open change of an expected result.
    const failed = await w.saved(draft, fullFee(draftBasic(draft.config), 16000));
    await w.refused(() => send(failed), 'config_draft_not_passed');
    // An error of the loader: a post with no matrix and a wrong total.
    const invalid = await w.saved(failed, posts(post(null, 'si', -1)));
    await w.refused(() => send(invalid), 'config_draft_not_passed');
  });

  it('TC-R1-108-129 (store) the sends of 1 person in 24 hours', async () => {
    const limits = { sendsPerDay: 2 };
    const draft = await w.started();
    const one = good(await send(draft, { limits }));
    good(await cancel(draft.id, one.requestId));
    const two = good(await send(draft, { limits }));
    good(await cancel(draft.id, two.requestId));
    // The 2 cancelled requests count.
    await w.refused(() => send(draft, { limits }), 'config_draft_send_limit');
    // The limit comes before the check.
    const failed = await w.saved(draft, fullFee(draftBasic(draft.config), 16000));
    await w.refused(() => send(failed, { limits }), 'config_draft_send_limit');

    const other = await w.started('kp_a_2027');
    const three = good(await send(other, { actorId: w.sa2, limits }));
    good(await cancel(other.id, three.requestId));
    await w.forced((client) =>
      client.query(
        "update drive_config_record_request set requested_at = now() - interval '25 hours' where id = $1",
        [one.requestId],
      ),
    );
    good(await send(other, { limits }));
  });
});

describe('the cancel of a send', () => {
  it('TC-R1-108-106 (store) the draft is open again with the same revision', async () => {
    const draft = await w.started();
    await w.refused(() => cancel(NO_ID, NO_ID), 'config_draft_not_found');
    await w.refused(() => cancel(draft.id, NO_ID), 'config_draft_send_closed');
    const one = good(await send(draft));
    await w.refused(() => cancel(draft.id, NO_ID), 'config_draft_send_closed');

    const done = good(await cancel(draft.id, one.requestId, w.sa2));
    expect(done.draft).toStrictEqual(draft);
    expect(await w.draftOf(draft.id)).toStrictEqual(draft);
    const [row] = await requests();
    expect(row).toMatchObject({ state: 'cancelled', result_code: null });
    expect(row?.finished_at).toBeInstanceOf(Date);

    await w.refused(() => cancel(draft.id, one.requestId), 'config_draft_send_closed');
    // The draft can be changed and sent again. An old page cannot cancel the new request.
    const next = await w.saved(draft, names('KP Constable 2027'));
    const two = good(await send(next));
    expect(two.requestId).not.toBe(one.requestId);
    await w.refused(() => cancel(draft.id, one.requestId), 'config_draft_send_closed');
    expect((await requests()).map(({ state }) => state)).toStrictEqual(['cancelled', 'queued']);
  });

  it('TC-R1-108-106 (store, states) only a waiting request can be cancelled', async () => {
    const draft = await w.started();
    const { requestId } = good(await send(draft));
    // The request of another draft.
    const other = await w.started('kp_a_2027');
    const otherSent = good(await send(other));
    await w.refused(() => cancel(draft.id, otherSent.requestId), 'config_draft_send_closed');

    await setRequest(requestId, 'running');
    await w.refused(() => cancel(draft.id, requestId), 'config_draft_send_closed');
    for (const [state, code] of [
      ['recorded', null],
      ['refused', 'invalid_config'],
      ['failed', 'too_many_attempts'],
    ] as const) {
      await setRequest(requestId, state, code);
      // The end of the request and the state of the draft are 2 steps of a fault.
      await w.refused(() => cancel(draft.id, requestId), 'config_draft_send_closed');
      await setState(draft.id, state === 'recorded' ? 'recorded' : 'open');
      await w.refused(() => cancel(draft.id, requestId), 'config_draft_send_closed');
      await setState(draft.id, 'sent');
    }
  });

  it('TC-R1-108-106 (store, race) a claim before the cancel wins', async () => {
    const draft = await w.started();
    const { requestId } = good(await send(draft));
    await w.superuser(async (client) => {
      await client.query('begin');
      await client.query(
        "update drive_config_record_request set state = 'running', attempts = 1, claimed_at = now() where id = $1",
        [requestId],
      );
      const late = cancel(draft.id, requestId);
      await w.lockWait();
      await client.query('commit');
      expect(await late).toStrictEqual({ ok: false, code: 'config_draft_send_closed' });
    });
    expect((await w.draftOf(draft.id)).state).toBe('sent');
    expect((await requests())[0]).toMatchObject({ state: 'running', finished_at: null });
  });
});

describe('a version that is there while its request waits', () => {
  /** Version 1 of the new drive with the content. */
  const addVersion = (config: string) =>
    w.superuser((client) =>
      client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
        [NEW_CODE, hashOf(config), config, `${NEW_CODE}.v1`],
      ),
    );

  it('TC-R1-108-137 (store) nobody cancels the send of a recorded version', async () => {
    const draft = await w.started();
    const { requestId, draft: sent } = good(await send(draft));
    expect((await readSend(w.first, sent)).request).toMatchObject({ versionStored: false });
    await w.setDrive(NEW_CODE, 'ready');
    await addVersion(sent.config);
    await w.refused(() => cancel(draft.id, requestId, w.sa2), 'config_draft_send_closed');
    expect((await readSend(w.first, sent)).request).toMatchObject({
      state: 'queued',
      versionStored: true,
    });
  });

  it('TC-R1-108-137 (store, other content) the version of another content does not stop a cancel', async () => {
    const draft = await w.started();
    const { requestId, draft: sent } = good(await send(draft));
    await w.setDrive(NEW_CODE, 'ready');
    await addVersion(`${sent.config} `);
    expect((await readSend(w.first, sent)).request).toMatchObject({ versionStored: false });
    good(await cancel(draft.id, requestId));
    expect((await w.draftOf(draft.id)).state).toBe('open');
  });
});

describe('the move to the next version', () => {
  it('TC-R1-108-109 (store) the version is the highest one + 1, and the content stays', async () => {
    const first = await w.started(CODE);
    expect(first.version).toBe(2);
    const draft = await w.saved(first, names('KP Constable 2027'));
    const files = await w.filesOf(draft.id);
    await w.refused(() => move(draft), 'config_draft_version_free');
    await w.addVersion(CODE, 2);
    await w.addVersion(CODE, 3);
    await w.refused(() => move({ id: NO_ID, revision: 1 }), 'config_draft_not_found');
    await w.refused(() => move(first), 'config_draft_changed');

    const { before, after } = good(await move(draft, w.sa2));
    expect(before).toStrictEqual(draft);
    const config = objectOf(draft.config);
    config.version = 4;
    (config.rules as Record<string, unknown>).version = `${CODE}.v4`;
    expect(objectOf(after.config)).toStrictEqual(config);
    expect(after).toStrictEqual({
      ...draft,
      version: 4,
      revision: 3,
      config: after.config,
      updatedBy: w.sa2,
      updatedAt: after.updatedAt,
      writers: [w.sa1, w.sa2],
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());
    expect(await w.draftOf(draft.id)).toStrictEqual(after);
    const moved = await w.filesOf(draft.id);
    expect(objectOf(moved.candidates)).toStrictEqual({
      ...objectOf(files.candidates),
      version: 4,
    });
    expect(moved.openPoints).toBe(files.openPoints);

    await w.refused(() => move(after), 'config_draft_version_free');
    good(await send(after));
    expect((await requests())[0]).toMatchObject({ version: 4, draft_revision: 3 });
    await w.addVersion(CODE, 4);
    await w.refused(() => move(after), 'config_draft_closed');
  });

  it('TC-R1-108-109 (store, race) 2 moves at the same time: exactly 1 is stored', async () => {
    const draft = await w.started(CODE);
    await w.addVersion(CODE, 2);
    const results = await Promise.all([move(draft), move(draft, w.sa2, w.second)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_changed' },
    ]);
    expect(await w.draftOf(draft.id)).toMatchObject({ version: 3, revision: 2 });
  });

  it('TC-R1-108-109 (store, source) a draft from another drive does not move', async () => {
    const draft = await w.started();
    await w.refused(() => move(draft), 'config_draft_version_free');
    await w.setDrive(NEW_CODE, 'ready');
    await w.addVersion(NEW_CODE, 1);
    await w.refused(() => move(draft), 'drive_exists');
  });

  it('TC-R1-108-109 (store, limit) no version above the highest one of the table', async () => {
    const draft = await w.started(CODE);
    await w.addVersion(CODE, 999_999);
    await w.refused(() => move(draft), 'config_draft_invalid');
  });

  it('TC-R1-108-109 (store, size) a text above the limit of the table', async () => {
    // The names are free text of the test: the store does not judge them. `.v2` to `.v10` is longer.
    const draft = await w.started(CODE);
    const root = objectOf(draft.config);
    root.advertisementNo = '';
    const free = 1_048_576 - Buffer.byteLength(JSON.stringify(root));
    root.advertisementNo = 'x'.repeat(free);
    await w.forced((client) =>
      client.query('update drive_config_draft set config = $2 where id = $1', [
        draft.id,
        JSON.stringify(root),
      ]),
    );
    await w.addVersion(CODE, 9);
    await w.refused(() => move(draft), 'config_draft_too_large');
  });
});

describe('the read of the send', () => {
  it('TC-R1-108-111 (store) the newest request', async () => {
    const draft = await w.started();
    expect((await readSend(w.first, draft)).request).toBeNull();
    const one = good(await send(draft));
    const view = {
      id: one.requestId,
      state: 'queued',
      version: 1,
      requestedBy: w.sa1,
      finishedAt: null,
      resultCode: null,
      expectedVersion: null,
      versionStored: false,
    };
    const { request } = await readSend(w.first, one.draft);
    expect(request).toStrictEqual({ ...view, requestedAt: request?.requestedAt });
    expect(request?.requestedAt).toBeInstanceOf(Date);

    good(await cancel(draft.id, one.requestId));
    const cancelled = await readSend(w.first, draft);
    expect(cancelled.request).toMatchObject({ id: one.requestId, state: 'cancelled' });
    expect(cancelled.request?.finishedAt).toBeInstanceOf(Date);

    const two = good(await send(draft, { actorId: w.sa2 }));
    await setRequest(two.requestId, 'refused', 'version_gap', 3);
    expect((await readSend(w.first, draft)).request).toMatchObject({
      id: two.requestId,
      state: 'refused',
      requestedBy: w.sa2,
      resultCode: 'version_gap',
      expectedVersion: 3,
    });
    // The request of another draft is not in the answer.
    expect((await readSend(w.first, await w.started('kp_a_2027'))).request).toBeNull();
  });

  it('TC-R1-108-111 (store, database) the state of the drive database', async () => {
    const draft = await w.started();
    expect((await readSend(w.first, draft)).database).toBe('none');
    for (const state of ['creating', 'ready', 'failed']) {
      await w.setDrive(NEW_CODE, state);
      expect((await readSend(w.first, draft)).database).toBe(state);
    }
  });

  it('TC-R1-108-111 (store, newer) the version that came after the source', async () => {
    const own = await w.started(CODE);
    const other = await w.started();
    const newer = async (draft: DraftRow) => (await readSend(w.first, draft)).newerVersion;
    expect(await newer(own)).toBeNull();
    expect(await newer(other)).toBeNull();

    await w.addVersion(CODE, 2);
    await w.addVersion(CODE, 3);
    expect(await newer(own)).toBe(3);
    // A newer version of the source drive is not one of the new drive.
    expect(await newer(other)).toBeNull();
    await w.setDrive(NEW_CODE, 'ready');
    await w.addVersion(NEW_CODE, 1);
    expect(await newer(other)).toBe(1);
    expect(await newer({ ...own, state: 'recorded' })).toBeNull();

    // A draft from version 2 of the drive that has version 3.
    await w.superuser((client) =>
      client.query(
        'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, 3, $2, $3)',
        [CODE, w.r.candidates, w.r.openPoints],
      ),
    );
    await setState(own.id, 'discarded');
    const input = { sourceDrive: CODE, sourceVersion: 3, driveCode: CODE, actorId: w.sa1 };
    const latest = good(await w.step(w.sa1, (trx) => startDraft(trx, input))).draft;
    expect(await newer(latest)).toBeNull();
  });
});
