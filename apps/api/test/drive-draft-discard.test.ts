// The discard of a configuration draft (R1-108, design §10, §14): who can do it, the reason, the
// revision, the audit rows and the free drive code. No row is deleted.
import { describe, expect, it } from 'vitest';
import {
  DRAFTS,
  NEW_CODE,
  NO_ID,
  basicOf,
  d1,
  discard,
  draftRows,
  getDraft,
  names,
  nothingWritten,
  save,
  started,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import type { PublishName } from './publish-world.js';
import { IPA, eventsOf, expectActor, expectError, withBlockedAudit } from './staff-world.js';

const world = useDraftWorld();

const REASON = 'Wrong source version';
const GOOD = { revision: 1, reason: REASON };

describe('the discard of a draft', () => {
  it('TC-R1-108-58 a refused discard writes nothing', async () => {
    const w = world();
    const { id } = await d1(w);
    for (const name of ['SA2', 'PA1', 'PU1', 'VO1'] as const) await w.cookie(name);
    const before = await stateOf(w);

    const refusals: [PublishName, object, number, string][] = [
      ['PA1', GOOD, 403, 'forbidden'],
      // The role comes before the reason.
      ['PA1', { revision: 1 }, 403, 'forbidden'],
      ['PU1', GOOD, 403, 'forbidden'],
      ['VO1', GOOD, 401, 'unauthorized'],
      ['SA2', { revision: 1 }, 422, 'reason_required'],
      ['SA2', { revision: 1, reason: null }, 422, 'reason_required'],
      ['SA2', { revision: 1, reason: ' \n\t ' }, 422, 'reason_required'],
      // 1001 code points, each of 2 UTF-16 units.
      ['SA2', { revision: 1, reason: '😀'.repeat(1001) }, 422, 'reason_too_long'],
      ['SA2', { ...GOOD, revision: 9 }, 409, 'config_draft_changed'],
    ];
    for (const [name, body, status, code] of refusals) {
      expectError(await discard(w, id, body, name), status, code);
    }
    expectError(await discard(w, NO_ID, GOOD, 'SA2'), 404, 'config_draft_not_found');
    expectError(await discard(w, 'x', GOOD, 'SA2'), 404, 'config_draft_not_found');
    for (const body of [
      { reason: REASON },
      { ...GOOD, revision: '1' },
      { ...GOOD, revision: 0 },
      { ...GOOD, reason: 5 },
      { ...GOOD, reason: 'a\u0000b' },
      { ...GOOD, state: 'open' },
    ]) {
      expect((await discard(w, id, body, 'SA2')).status, JSON.stringify(body)).toBe(400);
    }
    expect((await discard(w, id, GOOD, 'SA2', { origin: null })).status).toBe(403);
    await nothingWritten(w, before);
  });

  it('TC-R1-108-58 a super admin discards the draft of another person with a reason', async () => {
    const w = world();
    const draft = await d1(w);
    const { id } = draft;
    const sa2 = w.account('SA2').account;
    const rows = await draftRows(w);
    const seen = (await w.auditChanges('drive_config_draft')).length;

    const res = await discard(w, id, GOOD, 'SA2');
    expect(res.status, res.text).toBe(200);
    expect(res.body).toMatchObject({
      id,
      driveCode: NEW_CODE,
      state: 'discarded',
      revision: 2,
      updatedBy: { id: sa2.id, name: sa2.name },
      basic: draft.basic,
    });

    const changes = (await w.auditChanges('drive_config_draft')).slice(seen);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      operation: 'UPDATE',
      db_user: 'prb_admin',
      actor_id: sa2.id,
      actor_role: 'super_admin',
      old_row: { state: 'open', revision: 1 },
      new_row: { state: 'discarded', revision: 2 },
    });
    const events = await w.auditEvents('drive_config_draft.discarded');
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) throw new Error('no event');
    expect(event).toMatchObject({
      object_type: 'drive_config_draft',
      object_id: id,
      reason: REASON,
      old_value: { state: 'open', revision: 1 },
      new_value: { state: 'discarded', revision: 2 },
    });
    expectActor(event, sa2, IPA, res);

    // No row is deleted. The person of the discard is one more writer.
    const after = await draftRows(w);
    expect(after.drafts).toHaveLength(rows.drafts.length);
    expect(after.drafts[0]?.config).toBe(rows.drafts[0]?.config);
    expect(after.testSets).toStrictEqual(rows.testSets);
    expect(after.writers).toHaveLength(rows.writers.length + 1);

    // 1 log line with no reason.
    const lines = eventsOf(w.M, 'drive_draft_discarded');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: sa2.id,
      draftId: id,
      requestId: res.headers['x-request-id'],
    });
    expect(w.M.logs.lines.join('\n')).not.toContain(REASON);
  });

  it('TC-R1-108-58 a discarded draft is closed, and its drive code is free', async () => {
    const w = world();
    const { id } = await d1(w);
    expect((await discard(w, id, GOOD, 'SA2')).status).toBe(200);
    await w.cookie('SA1');
    const before = await stateOf(w);
    for (const revision of [1, 2]) {
      const body = { revision, ...names('KP Constable 2027') };
      expectError(await save(w, id, body), 409, 'config_draft_closed');
      expectError(await discard(w, id, { ...GOOD, revision }, 'SA2'), 409, 'config_draft_closed');
    }
    await nothingWritten(w, before);

    const list = await w.send('SA1', 'get', DRAFTS);
    expect(list.body).toStrictEqual({ drafts: [] });
    expect(await getDraft(w, id)).toMatchObject({ id, state: 'discarded', revision: 2 });
    const next = await started(w);
    expect(next).toMatchObject({ driveCode: NEW_CODE, state: 'open', revision: 1 });
    expect(next.id).not.toBe(id);
    expect((await draftRows(w)).drafts).toHaveLength(2);
  });

  it('TC-R1-108-58 a discard with no audit event changes nothing', async () => {
    const w = world();
    const draft = await d1(w);
    await w.cookie('SA2');
    const before = await stateOf(w);
    const res = await withBlockedAudit(w, 'drive_config_draft.discarded', () =>
      discard(w, draft.id, GOOD, 'SA2'),
    );
    expectError(res, 500, 'internal_error');
    await nothingWritten(w, before);
    expect(await getDraft(w, draft.id)).toStrictEqual(draft);
    expect(eventsOf(w.M, 'drive_draft_discarded')).toStrictEqual([]);
  });

  it('TC-R1-108-58 a discard and a save at the same time: exactly 1 is stored', async () => {
    const w = world();
    const { id } = await d1(w);
    await w.cookie('SA1');
    await w.cookie('SA2');
    const [gone, saved] = await Promise.all([
      discard(w, id, GOOD, 'SA2'),
      w.send('SA1', 'post', basicOf(id), { body: { revision: 1, ...names('KP 2027') } }),
    ]);
    expect([gone.status, saved.status].sort()).toStrictEqual([200, 409]);
    if (gone.status === 200) expectError(saved, 409, 'config_draft_closed');
    else expectError(gone, 409, 'config_draft_changed');
    expect(await getDraft(w, id)).toMatchObject({
      state: gone.status === 200 ? 'discarded' : 'open',
      revision: 2,
    });
  });
});
