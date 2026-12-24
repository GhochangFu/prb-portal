// Tests of the save of the seat matrix and of the accept of the changed results (R1-108), with the
// login prb_admin.
import { canonicalText } from '@prb/drives';
import type { Json } from '@prb/drives';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptResults,
  changedResults,
  checkDraft,
  draftBasic,
  draftSeatMatrix,
  saveSeatMatrix,
} from '../src/draft-entry.js';
import type { ChangedCandidate, DraftRow, SeatMatrixInput } from '../src/draft-entry.js';
import type { CentralTables } from '../src/tables.js';
import { seatMatrixEdit } from '../src/test-support/index.js';
import { fullFee, objectOf, post, posts } from './support/draft.js';
import { NO_ID, good, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';

const CANDIDATE_BYTES = 8_388_608;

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

type Target = Pick<DraftRow, 'id' | 'revision'>;

function saveMatrix(
  draft: Target,
  matrix: SeatMatrixInput,
  actorId = w.sa1,
  db?: Kysely<CentralTables>,
) {
  const input = { id: draft.id, revision: draft.revision, actorId, matrix };
  return w.step(actorId, (trx) => saveSeatMatrix(trx, input), db);
}

function accept(
  draft: Target,
  ids: readonly string[],
  actorId = w.sa1,
  db?: Kysely<CentralTables>,
) {
  const { id, revision } = draft;
  const input = { id, revision, actorId, ids, areaCodes: w.areaCodes };
  return w.step(actorId, (trx) => acceptResults(trx, input), db);
}

async function inputOf(id: string) {
  const { draft, ...files } = await w.filesOf(id);
  const { driveCode, version, config } = draft;
  return { driveCode, version, config, ...files, areaCodes: w.areaCodes };
}

async function changesOf(id: string): Promise<ChangedCandidate[]> {
  const { changed } = changedResults(await inputOf(id));
  if (changed === null) {
    throw new Error('nothing can be accepted');
  }
  return changed;
}

const idsOf = (list: readonly ChangedCandidate[]) => list.map(({ id }) => id);

/** A draft with a new full fee: many results of the test candidates change. */
async function withChanges(paise = 16000): Promise<DraftRow> {
  const draft = await w.started();
  return w.saved(draft, fullFee(draftBasic(draft.config), paise));
}

describe('the save of the seat matrix', () => {
  /** The matrix as the form sends it: the fixture SM1 on the posts of the draft. */
  function matrixOf(draft: DraftRow): { matrix: SeatMatrixInput; config: string } {
    const root = objectOf(draft.config);
    const stored = root.posts;
    seatMatrixEdit(root);
    root.posts = stored;
    const config = canonicalText(root as Json);
    const { kinds, posts: rows } = draftSeatMatrix(config);
    return { matrix: { kinds, posts: rows }, config };
  }

  /** A draft at revision 2 with the 2 posts of the fixture SM1. */
  async function withPosts(): Promise<DraftRow> {
    return w.saved(await w.started(), posts(post(null, 'si', 100), post(null, 'lsi', 20)));
  }

  it('TC-R1-108-65 (store) the matrix, the writer row and the next revision', async () => {
    const draft = await withPosts();
    const { matrix, config } = matrixOf(draft);
    const result = good(await saveMatrix(draft, matrix, w.sa2));
    expect(result.before).toStrictEqual(draft);
    expect(result.sourceContent).toBe(w.r.content);
    expect(result.after).toStrictEqual({
      ...draft,
      config,
      revision: 3,
      updatedBy: w.sa2,
      updatedAt: result.after.updatedAt,
      writers: [w.sa1, w.sa2],
    });
    expect(result.after.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());
    expect(await w.draftOf(draft.id)).toStrictEqual(result.after);
    expect(draftSeatMatrix(result.after.config)).toMatchObject({ present: true, ...matrix });

    await w.refused(() => saveMatrix(draft, matrix), 'config_draft_changed');
  });

  it('TC-R1-108-65 (store, race) 2 saves at the same time: exactly 1 is stored', async () => {
    const draft = await withPosts();
    const { matrix } = matrixOf(draft);
    const results = await Promise.all([
      saveMatrix(draft, matrix),
      saveMatrix(draft, matrix, w.sa2, w.second),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_changed' },
    ]);
    expect(await w.draftOf(draft.id)).toMatchObject({ revision: 3 });
  });

  it('TC-R1-108-65 (store, refusals) each other refusal of the save', async () => {
    const draft = await withPosts();
    const { matrix } = matrixOf(draft);
    await w.refused(() => saveMatrix({ id: NO_ID, revision: 1 }, matrix), 'config_draft_not_found');
    await w.refused(
      () => saveMatrix(draft, { ...matrix, posts: matrix.posts.slice(1) }),
      'config_draft_invalid',
    );
    // 1 Bengali letter has 3 bytes: the limit counts bytes.
    const kinds = matrix.kinds.map((kind) => ({ ...kind, nameBn: 'ক'.repeat(400_000) }));
    expect(kinds.length).toBeGreaterThan(0);
    await w.refused(() => saveMatrix(draft, { ...matrix, kinds }), 'config_draft_too_large');
    await w.forced((client) =>
      client.query("update drive_config_draft set state = 'sent' where id = $1", [draft.id]),
    );
    await w.refused(() => saveMatrix(draft, matrix), 'config_draft_closed');
  });
});

describe('the accept of the changed results', () => {
  it('TC-R1-108-67 (store) all changes, the writer row and the next revision', async () => {
    const draft = await withChanges();
    const list = await changesOf(draft.id);
    expect(list.length).toBeGreaterThan(100);
    const before = await w.filesOf(draft.id);

    // A person who only accepts is a writer too.
    const result = good(await accept(draft, idsOf(list), w.sa2));
    expect(result.accepted).toStrictEqual(list);
    expect(result.before).toStrictEqual(draft);
    expect(result.after).toStrictEqual({
      ...draft,
      revision: 3,
      updatedBy: w.sa2,
      updatedAt: result.after.updatedAt,
      writers: [w.sa1, w.sa2],
    });
    expect(result.after.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());

    const after = await w.filesOf(draft.id);
    expect(after.draft).toStrictEqual(result.after);
    expect(after.candidates).not.toBe(before.candidates);
    expect({ ...after, draft, candidates: before.candidates }).toStrictEqual(before);
    expect(checkDraft(await inputOf(draft.id)).status).toBe('passed');
    // Nothing is open now.
    await w.refused(
      () => accept(result.after, idsOf(list).slice(0, 1)),
      'config_draft_result_unknown',
    );
  });

  it('TC-R1-108-67 (store, part) only the given candidates', async () => {
    const draft = await withChanges();
    const list = await changesOf(draft.id);
    const [one] = list;
    if (one === undefined) {
      throw new Error('no change');
    }
    const result = good(await accept(draft, [one.id]));
    expect(result.accepted).toStrictEqual([one]);
    expect(await changesOf(draft.id)).toStrictEqual(list.slice(1));
  });

  it('TC-R1-108-102 (store) 2 accepts at the same time: exactly 1 is stored', async () => {
    const draft = await withChanges();
    const ids = idsOf(await changesOf(draft.id));
    const results = await Promise.all([accept(draft, ids), accept(draft, ids, w.sa2, w.second)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_changed' },
    ]);
    const winner = results[0].ok ? w.sa1 : w.sa2;
    expect(await w.draftOf(draft.id)).toMatchObject({
      revision: 3,
      updatedBy: winner,
      writers: [...new Set([w.sa1, winner])],
    });
    await w.refused(() => accept(draft, ids), 'config_draft_changed');
  });

  it('TC-R1-108-103 (store) what cannot be accepted', async () => {
    const draft = await withChanges();
    const ids = idsOf(await changesOf(draft.id));
    await w.refused(() => accept({ id: NO_ID, revision: 1 }, ids), 'config_draft_not_found');
    for (const wrong of [[], [...ids, 'no-candidate'], [...ids, ...ids.slice(0, 1)]]) {
      await w.refused(() => accept(draft, wrong), 'config_draft_result_unknown');
    }
    // The loader refuses the post.
    const invalid = await w.saved(draft, posts(post(null, 'si', -1)));
    await w.refused(() => accept(invalid, ids), 'config_draft_not_acceptable');
    await w.forced((client) =>
      client.query("update drive_config_draft set state = 'sent' where id = $1", [draft.id]),
    );
    await w.refused(() => accept(invalid, ids), 'config_draft_closed');
  });

  it('TC-R1-108-131 (store) a candidate file above the limit of the table', async () => {
    // The amount gets 1 digit more with the second fee.
    const first = await withChanges(97_999);
    const base = good(await accept(first, idsOf(await changesOf(first.id)))).after;
    const draft = await w.saved(base, fullFee(draftBasic(base.config), 98_000));
    const root = objectOf((await w.filesOf(draft.id)).candidates);
    const text = () => `${JSON.stringify(root, null, 2)}\n`;
    // A long input value that the form does not have fills the file.
    const values = (root.candidates as { values: Record<string, unknown> }[])[0]?.values ?? {};
    values.long_text = '';
    values.long_text = 'x'.repeat(CANDIDATE_BYTES - 1 - Buffer.byteLength(text()));
    expect(Buffer.byteLength(text())).toBe(CANDIDATE_BYTES - 1);
    await w.forced((client) =>
      client.query('update drive_config_draft_test_set set candidates = $2 where draft_id = $1', [
        draft.id,
        text(),
      ]),
    );
    const ids = idsOf(await changesOf(draft.id));
    await w.refused(() => accept(draft, ids), 'config_draft_too_large');
    // The size does not stop a save of the other parts.
    expect((await w.saved(draft, names('KP 2027'))).revision).toBe(draft.revision + 1);
  });
});
