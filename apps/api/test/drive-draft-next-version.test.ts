// The move of a draft to the next version (R1-108, design §8.4 step 3): the drive got the version of
// the draft in another way.
import { CODE, type JsonObject } from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import {
  NEW_CODE,
  NO_ID,
  d1,
  d2,
  draftRows,
  editor,
  fullFee,
  getDraft,
  names,
  nextVersion,
  nextVersionOf,
  nothingWritten,
  putSource,
  sent,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import type { PublishName, PublishWorld } from './publish-world.js';
import { both, split } from './race-helpers.js';
import { IPA, eventsOf, expectActor, expectError, withBlockedAudit } from './staff-world.js';

const world = useDraftWorld();

// The versions 1 to 3 of exam 32 are in `G`: the draft has the version 4. The command records
// another version 4.
const other = (config: JsonObject): void => {
  config.advertisementNo = 'KPC/OTHER-4';
};
async function moved(w: PublishWorld) {
  const draft = editor(w, await d2(w));
  await draft.save(names('KP Constable 2027'));
  await w.recordEdited(CODE, 4, other);
  return draft;
}

describe('the next version of a draft', () => {
  it('TC-R1-108-109 a super admin brings the draft to the next version', async () => {
    const w = world();
    const draft = await moved(w);
    const { id } = draft;
    const tree = await draft.tree();
    expect(tree.rules).toMatchObject({ version: `${CODE}.v4` });
    expect(await getDraft(w, id)).toMatchObject({ version: 4, newerVersion: 4 });
    await w.cookie('SA2');
    await w.cookie('PA1');
    const before = await stateOf(w);
    expectError(await nextVersion(w, id, 2, 'PA1'), 403, 'forbidden');
    expectError(await nextVersion(w, id, 1, 'SA2'), 409, 'config_draft_changed');
    expectError(await nextVersion(w, NO_ID, 2, 'SA2'), 404, 'config_draft_not_found');
    for (const body of [{}, { revision: 0 }, { revision: '2' }, { revision: 2, version: 9 }]) {
      const res = await w.send('SA2', 'post', nextVersionOf(id), { body });
      expectError(res, 400, 'bad_request');
    }
    await nothingWritten(w, before);

    const res = await nextVersion(w, id, 2, 'SA2');
    expect(res.status, res.text).toBe(200);
    const people = (['SA1', 'SA2'] as const).map((name) => {
      const { id: person, name: text } = w.account(name).account;
      return { id: person, name: text };
    });
    expect(res.body).toMatchObject({
      version: 5,
      revision: 3,
      state: 'open',
      updatedBy: people[1],
      writers: people,
      basic: draft.body.basic,
      // The draft still comes from version 1.
      source: { driveCode: CODE, version: 1 },
      newerVersion: 4,
    });
    const rules = tree.rules as JsonObject;
    expect(await draft.tree()).toStrictEqual({
      ...tree,
      version: 5,
      rules: { ...rules, version: `${CODE}.v5` },
    });
    const [set] = (await draftRows(w)).testSets;
    expect(JSON.parse(set?.candidates as string)).toMatchObject({ driveCode: CODE, version: 5 });
    const events = await w.auditEvents('drive_config_draft.version_moved');
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) throw new Error('no event');
    expectActor(event, w.account('SA2').account, IPA, res);
    expect(event.object_id).toBe(id);
    expect(event.old_value).toStrictEqual({ version: 4, revision: 2 });
    expect(event.new_value).toStrictEqual({ version: 5, revision: 3 });
    expect(eventsOf(w.M, 'drive_draft_version_moved')).toHaveLength(1);
    // The new version is free, and the check passes, so the draft can be sent.
    expectError(await nextVersion(w, id, 3), 409, 'config_draft_version_free');
    expect(await sent(w, await getDraft(w, id))).toMatchObject({ request: { version: 5 } });
  });

  it('TC-R1-108-109 (refused) another source drive, a free version and a sent draft', async () => {
    const w = world();
    const fresh = editor(w, await d1(w));
    await fresh.save(fullFee(fresh.body, 16_000));
    const free = await d2(w);
    await w.cookie('SA2');
    const before = await stateOf(w);
    for (const name of ['SA1', 'SA2'] as PublishName[]) {
      expectError(await nextVersion(w, fresh.id, 2, name), 409, 'config_draft_version_free');
      expectError(await nextVersion(w, free.id, 1, name), 409, 'config_draft_version_free');
    }
    await nothingWritten(w, before);

    // The version 2 would replace all rules of the version 1 of the new drive.
    await putSource(w, { code: NEW_CODE });
    expect(await getDraft(w, fresh.id)).toMatchObject({ version: 1, newerVersion: 1 });
    const taken = await stateOf(w);
    expectError(await nextVersion(w, fresh.id, 2), 409, 'drive_exists');
    await nothingWritten(w, taken);

    const waiting = await sent(w, free);
    await w.recordEdited(CODE, 4, other);
    const state = await stateOf(w);
    expectError(await nextVersion(w, waiting.id, 1), 409, 'config_draft_closed');
    await nothingWritten(w, state);
  });

  it('TC-R1-108-109 (race) of 2 moves at the same time, exactly 1 is stored', async () => {
    const w = world();
    const { id } = await moved(w);
    for (const name of ['SA1', 'SA2'] as const) await w.cookie(name);
    const before = await stateOf(w);
    const blocked = await withBlockedAudit(w, 'drive_config_draft.version_moved', () =>
      nextVersion(w, id, 2),
    );
    expectError(blocked, 500, 'internal_error');
    await nothingWritten(w, before);
    const { lost } = split(
      await both(
        () => nextVersion(w, id, 2, 'SA1'),
        () => nextVersion(w, id, 2, 'SA2'),
      ),
      'next version',
    );
    expectError(lost, 409, 'config_draft_changed');
    expect(await getDraft(w, id)).toMatchObject({ version: 5, revision: 3 });
    expect(await w.auditEvents('drive_config_draft.version_moved')).toHaveLength(1);
  });
});
