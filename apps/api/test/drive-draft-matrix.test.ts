// The seat matrix of a configuration draft through the API (R1-108, design §8.5): the whole matrix
// is stored as typed, the check judges the numbers, and 1 content gives 1 content hash.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type { SeatMatrixInput } from '@prb/drive-config/draft';
import {
  SM1_VIEW,
  SO1_VIEW,
  seatMatrixEdit,
  seatSingleObcEdit,
  setUnreserved,
  type JsonObject,
} from '@prb/drive-config/test-support';
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import {
  NO_ID,
  SEAT_CODE,
  d1,
  draftRows,
  ds1,
  editor,
  found,
  matrixInput,
  matrixOf,
  names,
  nothingWritten,
  putSource,
  saveMatrix,
  started,
  stateOf,
  useDraftWorld,
  type Editor,
} from './drive-draft-world.js';
import type { PublishName, PublishWorld } from './publish-world.js';
import { both, split } from './race-helpers.js';
import { IPA, eventsOf, expectActor, expectError, withBlockedAudit } from './staff-world.js';

const world = useDraftWorld();
const DS1_CODE = 'kp_si_2027';

type Cell = SeatMatrixInput['posts'][number]['cells'][number];

function at<T>(list: readonly T[], index: number): T {
  const entry = list[index];
  if (entry === undefined) throw new Error(`no entry ${String(index)}`);
  return entry;
}

const cellOf = (input: SeatMatrixInput, post: number, category: string): Cell =>
  at(
    at(input.posts, post).cells.filter((cell) => cell.category === category),
    0,
  );

function kindOf(input: SeatMatrixInput, post: number, category: string, kind: string) {
  return at(
    cellOf(input, post, category).horizontal.filter((entry) => entry.kind === kind),
    0,
  );
}

// The matrix of SM1 after an edit.
function edited(edit: (input: SeatMatrixInput) => void): SeatMatrixInput {
  const input = matrixInput();
  edit(input);
  return input;
}

// Takes a kind out of each cell.
function withoutCells(input: SeatMatrixInput, code: string): void {
  for (const { cells } of input.posts) {
    for (const cell of cells) {
      cell.horizontal = cell.horizontal.filter(({ kind }) => kind !== code);
    }
  }
}

// The answer of GET :id/seat-matrix.
async function matrixBody(w: PublishWorld, id: string, name: PublishName = 'SA1') {
  const res = await w.send(name, 'get', matrixOf(id));
  expect(res.status, res.text).toBe(200);
  return res.body as { revision: number; state: string; matrix: SeatMatrixInput };
}

// The hash of the file of kp_si_2023 version 1 with SM1, for the drive code of the draft.
async function hashOfFile(): Promise<string> {
  const file = JSON.parse(
    await readFile(join(DEFAULT_DRIVES_ROOT, SEAT_CODE, 'v1.json'), 'utf8'),
  ) as JsonObject;
  file.driveCode = DS1_CODE;
  (file.rules as JsonObject).version = `${DS1_CODE}.v1`;
  seatMatrixEdit(file);
  setUnreserved(file);
  const loaded = loadDriveConfigText(JSON.stringify(file));
  if (!loaded.ok) throw new Error('the file does not load');
  return loaded.contentHash;
}

const configOf = async (w: PublishWorld): Promise<unknown> =>
  (await draftRows(w)).drafts[0]?.config;

// Saves the matrix and gives the errors of the check, as `path: code`.
async function errorsOf(draft: Editor, matrix: SeatMatrixInput): Promise<string[]> {
  await draft.saveMatrix(matrix);
  return found(await draft.check());
}

const VIEW = { present: true, categories: ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'] };

describe('the save of the seat matrix', () => {
  it('TC-R1-108-60 the matrix of the console and of the file: 1 content hash', async () => {
    const w = world();
    const source = { sourceDrive: SEAT_CODE, driveCode: DS1_CODE };
    const draft = editor(w, await started(w, source));
    await draft.save({
      part: 'posts',
      posts: SM1_VIEW.posts.map((post) => ({
        from: null,
        code: post.post,
        nameEn: post.names.en,
        nameBn: post.names.bn,
        total: post.total,
      })),
    });
    expect(await matrixBody(w, draft.id)).toMatchObject({
      revision: 2,
      state: 'open',
      matrix: { ...VIEW, present: false, kinds: [], posts: [{ post: 'si' }, { post: 'lsi' }] },
    });

    const body = await draft.saveMatrix(matrixInput());
    const check = await draft.check();
    expect(check.errors).toStrictEqual([]);
    expect(check.contentHash).toBe(await hashOfFile());
    expect(body.otherParts.seatMatrixState).toBe('shown');
    expect(body.otherParts.seatMatrix).toStrictEqual(SM1_VIEW);
    expect(body.otherParts.seatMatrix?.totals).toMatchObject({
      total: 120,
      vertical: { UR: 48, SC: 26 },
    });
    const { id, name } = w.account('SA1').account;
    expect(body.updatedBy).toStrictEqual({ id, name });
    expect(body.writers).toStrictEqual([{ id, name }]);
  });

  it('TC-R1-108-61 the check finds each wrong number at its cell', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    const si = 'seatMatrix.posts[0].vertical';
    const cases: [string, (input: SeatMatrixInput) => void, string[]][] = [
      [
        'UR 39',
        (input) => {
          cellOf(input, 0, 'UR').seats = 39;
        },
        [`${si}: seat_total_mismatch`],
      ],
      [
        'exsm 41',
        (input) => {
          kindOf(input, 0, 'UR', 'exsm').seats = 41;
        },
        [
          `${si}.UR.horizontal.exsm: horizontal_above_vertical`,
          `${si}.UR: horizontal_sum_above_vertical`,
        ],
      ],
      [
        'the sum 41',
        (input) => {
          kindOf(input, 0, 'UR', 'exsm').seats = 34;
        },
        [`${si}.UR: horizontal_sum_above_vertical`],
      ],
      [
        'female 7',
        (input) => {
          cellOf(input, 1, 'UR').gender = { M: 0, F: 7, T: 0 };
        },
        ['seatMatrix.posts[1].vertical.UR.byGender: gender_split_mismatch'],
      ],
      ...([null, -1, 1.5, 1_000_001] as const).map(
        (seats): [string, (input: SeatMatrixInput) => void, string[]] => [
          `ST ${String(seats)}`,
          (input) => {
            cellOf(input, 0, 'ST').seats = seats;
          },
          [`${si}.ST.seats: ${seats === null ? 'missing' : 'invalid_value'}`],
        ],
      ),
    ];
    for (const [label, edit, errors] of cases) {
      const result = await errorsOf(draft, edited(edit));
      expect(result.sort(), label).toStrictEqual(errors.sort());
    }
    const params = async (edit: (input: SeatMatrixInput) => void) => {
      await draft.saveMatrix(edited(edit));
      return (await draft.check()).errors[0];
    };
    expect(
      await params((input) => {
        cellOf(input, 0, 'UR').seats = 39;
      }),
    ).toMatchObject({ code: 'seat_total_mismatch', params: { expected: 100, actual: 99 } });
    await draft.saveMatrix(
      edited((input) => {
        kindOf(input, 0, 'UR', 'exsm').seats = 41;
      }),
    );
    expect(
      (await draft.check()).errors.find(({ code }) => code === 'horizontal_above_vertical'),
    ).toMatchObject({ params: { max: 40 } });
  });

  it('TC-R1-108-62 the options of the form decide the categories', async () => {
    const w = world();
    const splitForm = editor(w, await ds1(w));
    await putSource(w, { code: 'kp_single_2023', from: SEAT_CODE, edit: seatSingleObcEdit });
    const source = { sourceDrive: 'kp_single_2023', driveCode: 'kp_single_2027' };
    const singleForm = editor(w, await started(w, source));
    for (const [draft, own, other, categories] of [
      [splitForm, SM1_VIEW, SO1_VIEW, VIEW.categories],
      [singleForm, SO1_VIEW, SM1_VIEW, ['UR', 'SC', 'ST', 'OBC', 'EWS']],
    ] as const) {
      const { matrix } = await matrixBody(w, draft.id);
      expect(matrix).toMatchObject({ present: true, categories });
      const config = (await draft.tree()).seatMatrix;
      // The page sends the matrix that it got.
      await draft.saveMatrix({ kinds: matrix.kinds, posts: matrix.posts });
      expect((await draft.tree()).seatMatrix).toStrictEqual(config);

      const before = await stateOf(w);
      const mixed = matrixInput(own);
      at(mixed.posts, 0).cells = matrixInput(other).posts[0]?.cells ?? [];
      for (const input of [matrixInput(other), mixed]) {
        const res = await saveMatrix(w, draft.id, { revision: draft.body.revision, ...input });
        expectError(res, 422, 'config_draft_invalid');
      }
      await nothingWritten(w, before);
    }
  });

  it('TC-R1-108-63 the kinds of the horizontal seats', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    const kind = (code: string) => ({ code, nameEn: `Kind ${code}`, nameBn: 'ধরন' });
    const withKinds = (count: number): SeatMatrixInput =>
      edited((input) => {
        while (input.kinds.length < count) {
          input.kinds.push(kind(`k${String(input.kinds.length)}`));
        }
      });
    expect(await errorsOf(draft, withKinds(20))).toStrictEqual([]);
    expect((await matrixBody(w, draft.id)).matrix.kinds.slice(6)).toHaveLength(14);
    await draft.saveMatrix(withKinds(21));
    expect((await draft.check()).errors).toStrictEqual([
      {
        source: 'config',
        path: 'seatMatrix.horizontalKinds',
        code: 'invalid_value',
        params: expect.any(Object) as object,
      },
    ]);
    const wrong = await errorsOf(
      draft,
      edited((input) => {
        input.kinds.push(kind('msp'), { ...kind('dff'), nameBn: '' });
      }),
    );
    expect(wrong.map((error) => error.split(': ')[0])).toStrictEqual([
      'seatMatrix.horizontalKinds[6].code',
      'seatMatrix.horizontalKinds[7].names.bn',
    ]);

    const removed = edited((input) => {
      input.kinds = input.kinds.filter(({ code }) => code !== 'msp');
    });
    const before = await stateOf(w);
    const res = await saveMatrix(w, draft.id, { revision: draft.body.revision, ...removed });
    expectError(res, 422, 'config_draft_invalid');
    await nothingWritten(w, before);
    withoutCells(removed, 'msp');
    expect(await errorsOf(draft, removed)).toStrictEqual([]);
    expect(await configOf(w)).not.toContain('msp');
  });

  it('TC-R1-108-65 2 persons save the matrix at the same time, and a PRB admin saves it', async () => {
    const w = world();
    const draft = await ds1(w);
    for (const name of ['SA1', 'SA2', 'PA1'] as const) await w.cookie(name);
    const old = (await matrixBody(w, draft.id)).matrix;
    const inputs = [39, 38].map((seats) =>
      edited((input) => {
        cellOf(input, 0, 'UR').seats = seats;
      }),
    );
    const people = ['SA1', 'SA2'] as const;
    const send = (index: 0 | 1) =>
      saveMatrix(w, draft.id, { revision: 1, ...inputs[index] }, people[index]);
    const { winner, lost, won } = split(
      await both(
        () => send(0),
        () => send(1),
      ),
      'matrix',
    );
    expectError(lost, 409, 'config_draft_changed');

    const { account } = w.account(people[winner]);
    const events = await w.auditEvents('drive_config_draft.saved');
    expect(events).toHaveLength(1);
    const event = at(events, 0);
    expectActor(event, account, IPA, won);
    const { matrix } = await matrixBody(w, draft.id);
    expect(cellOf(matrix, 0, 'UR').seats).toBe([39, 38][winner]);
    expect(event).toMatchObject({
      object_type: 'drive_config_draft',
      object_id: draft.id,
      old_value: { revision: 1, matrix: old },
      new_value: { driveCode: DS1_CODE, part: 'seatMatrix', revision: 2, matrix },
    });
    const lines = eventsOf(w.M, 'drive_draft_saved');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ draftId: draft.id, part: 'seatMatrix' });
    expect(w.M.logs.lines.join('\n')).not.toContain('Ex-servicemen');

    const before = await stateOf(w);
    const body = { revision: 2, ...matrixInput() };
    expectError(await saveMatrix(w, draft.id, body, 'PA1'), 403, 'forbidden');
    expectError(await saveMatrix(w, NO_ID, body), 404, 'config_draft_not_found');
    expectError(await w.send('SA1', 'get', matrixOf(NO_ID)), 404, 'config_draft_not_found');
    await nothingWritten(w, before);
    expect((await matrixBody(w, draft.id, 'PA1')).matrix).toStrictEqual(matrix);
    const reads = await w.auditEvents('drive_config_draft.read');
    expect(reads.at(-1)).toMatchObject({
      object_id: draft.id,
      actor_id: w.account('PA1').account.id,
      new_value: { part: 'seatMatrix' },
    });
  });

  it('TC-R1-108-65 (audit) a save with no audit event changes nothing', async () => {
    const w = world();
    const draft = await ds1(w);
    const before = await stateOf(w);
    const res = await withBlockedAudit(w, 'drive_config_draft.saved', () =>
      saveMatrix(w, draft.id, { revision: 1, ...matrixInput(undefined, null) }),
    );
    expectError(res, 500, 'internal_error');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-65 (size) a matrix that makes the configuration too long', async () => {
    const w = world();
    const draft = await d1(w);
    const row = JSON.parse((await configOf(w)) as string) as JsonObject;
    row.posts = [{ code: 'si', names: { en: 'SI', bn: 'এসআই' }, total: 1 }];
    row.filler = '';
    row.filler = 'x'.repeat(1_048_576 - 100 - Buffer.byteLength(JSON.stringify(row)));
    await w.pg.guardOff('prb_central', (c) =>
      c.query('update public.drive_config_draft set config = $1', [JSON.stringify(row)]),
    );
    const before = await stateOf(w);
    const cells = VIEW.categories.map((category) => ({
      category,
      seats: 1,
      horizontal: [],
      gender: null,
    }));
    const body = { revision: 1, kinds: [], posts: [{ post: 'si', split: false, cells }] };
    expectError(await saveMatrix(w, draft.id, body), 422, 'config_draft_too_large');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-99 a 0 and an empty value give 1 text and 1 hash; a text is refused', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    const hash = await hashOfFile();
    const texts: unknown[] = [];
    for (const none of [0, null] as const) {
      await draft.saveMatrix(matrixInput(undefined, none));
      texts.push(await configOf(w));
      expect((await draft.check()).contentHash).toBe(hash);
    }
    expect(texts[0]).toBe(texts[1]);

    const women = edited((input) => {
      cellOf(input, 1, 'SC').gender = { M: 4, F: 0, T: null };
    });
    expect(await errorsOf(draft, women)).toStrictEqual([]);
    const stored = (await draft.tree()).seatMatrix as {
      posts: { vertical: Record<string, { byGender?: object }> }[];
    };
    const cells = Object.values(at(stored.posts, 1).vertical);
    expect(cells.map(({ byGender }) => byGender)).toHaveLength(6);
    for (const cell of cells) expect(cell).toHaveProperty('byGender');

    const before = await stateOf(w);
    const { revision } = draft.body;
    const good = matrixInput();
    const post = at(good.posts, 0);
    const cell = at(post.cells, 0);
    const gender = { M: 1, F: 0, T: 0 };
    const withCell = (change: object) => ({
      posts: [{ ...post, cells: [{ ...cell, ...change }] }],
    });
    const kind = at(good.kinds, 0);
    const wrong: object[] = [
      withCell({ seats: '১২' }),
      withCell({ seats: '40' }),
      withCell({ seats: undefined }),
      withCell({ seats: 1e13 }),
      withCell({ horizontal: [{ kind: 'exsm', seats: '১২' }] }),
      withCell({ horizontal: [{ kind: 'exsm' }] }),
      withCell({ horizontal: null }),
      withCell({ horizontal: Array.from({ length: 41 }, () => ({ kind: 'exsm', seats: 1 })) }),
      withCell({ gender: { ...gender, M: '১' } }),
      withCell({ gender: { M: 1, F: 0 } }),
      withCell({ gender: { ...gender, X: 1 } }),
      withCell({ category: 'x'.repeat(65) }),
      withCell({ total: 1 }),
      { posts: [{ ...post, split: 'yes' }] },
      { posts: [{ ...post, post: 'x'.repeat(65) }] },
      { posts: [{ ...post, cells: Array.from({ length: 7 }, () => cell) }] },
      { posts: Array.from({ length: 61 }, () => post) },
      { posts: [null] },
      { posts: {} },
      { posts: undefined },
      { kinds: Array.from({ length: 41 }, () => kind) },
      { kinds: [{ ...kind, code: 'x'.repeat(65) }] },
      { kinds: [{ ...kind, nameEn: 'x'.repeat(401) }] },
      { kinds: [{ ...kind, nameBn: 'ক\u0000' }] },
      { kinds: [{ ...kind, seats: 1 }] },
      { kinds: undefined },
      { revision: 0 },
      { revision: '1' },
      { part: 'seatMatrix' },
    ];
    for (const change of wrong) {
      const res = await saveMatrix(w, draft.id, { revision, ...good, ...change });
      expect(res.status, JSON.stringify(change).slice(0, 200)).toBe(400);
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-100 a wrong matrix is stored and stays visible', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    const wrong = edited((input) => {
      cellOf(input, 0, 'UR').seats = 39;
    });
    const saved = await draft.saveMatrix(wrong);
    expect(saved.otherParts).toMatchObject({
      seatMatrix: null,
      seatMatrixState: 'hidden_by_errors',
    });
    // Also with an error in another part.
    await draft.save(names('KP SI', ''));
    const { matrix } = await matrixBody(w, draft.id);
    // The view has null for a number that is not stored.
    const view = matrixInput(undefined, null);
    cellOf(view, 0, 'UR').seats = 39;
    expect(matrix).toStrictEqual({ ...VIEW, ...view });
    expect(found(await draft.check())).toStrictEqual([
      'names.bn: missing_label',
      'seatMatrix.posts[0].vertical: seat_total_mismatch',
    ]);
    await draft.save(names('KP SI'));
    cellOf(matrix, 0, 'UR').seats = 40;
    const { kinds, posts } = matrix;
    expect(await errorsOf(draft, { kinds, posts })).toStrictEqual([]);
  });
});
