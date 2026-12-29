// The basic data of a configuration draft through the API (R1-108, design §8.1, §8.5 to §8.7): each
// part is stored as typed, and the check of the loader and the runner judges the values.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import {
  CODE,
  seatMatrixEdit,
  setUnreserved,
  type JsonObject,
} from '@prb/drive-config/test-support';
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import type { DraftBody } from '../src/drive-draft/drive-draft.dto.js';
import {
  NEW_CODE,
  SEAT_CODE,
  d1,
  dates,
  ds1,
  editor,
  found,
  names,
  nothingWritten,
  putSource,
  save,
  started,
  stateOf,
  useDraftWorld,
  type Change,
  type Editor,
} from './drive-draft-world.js';
import { expectError } from './staff-world.js';

const world = useDraftWorld();

const OPENS = '2027-03-01T00:00:01+05:30';
const CLOSES = '2027-03-31T23:59:59+05:30';

type PostPart = NonNullable<Change['posts']>[number];
type PostRow = Pick<PostPart, keyof PostPart>;
type Fees = NonNullable<Change['fees']>;

const post = (from: number | null, code: string, total: number | null = 1): PostRow => ({
  from,
  code,
  nameEn: `Post ${code}`,
  nameBn: 'পদ',
  total,
});
const posts = (...rows: PostRow[]): Change => ({ part: 'posts', posts: rows });
const windowOf = (opensAt: string, closesAt: string, maxEdits: number | null = 1): Change => ({
  part: 'editWindow',
  editWindow: { opensAt, closesAt, maxEdits },
});

// The fees of the draft with a change.
function fees(body: DraftBody, edit: (value: Fees) => void = () => undefined): Change {
  const { esahaj, feeRows } = body.basic;
  const value: Fees = {
    esahaj: { enabled: esahaj.enabled, chargePaise: esahaj.chargePaise ?? 0 },
    rows: feeRows.map((row) => ({
      id: row.id,
      applicationFee: row.applicationFee ?? 0,
      processingCharge: row.processingCharge ?? 0,
    })),
  };
  edit(value);
  return { part: 'fees', fees: value };
}

// Each part with its present values.
function present(body: DraftBody): Change[] {
  const { basic } = body;
  const { editWindow } = basic;
  return [
    names(basic.names.en, basic.names.bn, basic.advertisementNo),
    dates(body, {}),
    editWindow === null
      ? { part: 'editWindow', editWindow: null }
      : windowOf(editWindow.opensAt, editWindow.closesAt, editWindow.maxEdits),
    posts(...basic.posts.map((row, from) => ({ from, ...row }))),
    fees(body),
  ];
}

const rulesOf = (tree: JsonObject): JsonObject => tree.rules as JsonObject;
const feeRowsOf = (tree: JsonObject) =>
  (rulesOf(tree).fee as { rows: { id: string; applicationFee: number; channels: JsonObject }[] })
    .rows;
const codesOf = (body: DraftBody): string[] => body.basic.posts.map((row) => row.code);

// Saves a part, checks the draft and gives `path: code` of each error.
async function errorsOf(draft: Editor, change: Change): Promise<string[]> {
  await draft.save(change);
  return found(await draft.check());
}
const pathsOf = (errors: string[]): string[] => errors.map((error) => error.split(': ')[0] ?? '');

describe('the format of the drive file', () => {
  it('TC-R1-108-26 the same values from the console and from a file: 1 content hash', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const window = {
      opensAt: '2027-04-02T00:00:00+05:30',
      closesAt: '2027-04-08T23:59:59+05:30',
      maxEdits: 2,
    };
    await draft.save(names('KP 2027', 'কেপি ২০২৭', 'KPC/2027'));
    await draft.save({
      part: 'dates',
      dates: { opensAt: OPENS, closesAt: CLOSES, ageReferenceDate: '2027-01-01' },
    });
    await draft.save({ part: 'editWindow', editWindow: window });
    await draft.save(
      posts(
        { from: null, code: 'si', nameEn: 'Sub-Inspector', nameBn: 'এসআই', total: 100 },
        { from: null, code: 'lsi', nameEn: 'Lady SI', nameBn: 'এলএসআই', total: 20 },
      ),
    );
    await draft.save(
      fees(draft.body, (value) => {
        value.esahaj.chargePaise = 2500;
        for (const row of value.rows) if (row.id === 'fee_full') row.applicationFee = 16000;
      }),
    );

    const file = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, CODE, 'v1.json'), 'utf8'),
    ) as JsonObject;
    setUnreserved(file);
    file.driveCode = NEW_CODE;
    file.names = { en: 'KP 2027', bn: 'কেপি ২০২৭' };
    file.advertisementNo = 'KPC/2027';
    file.opensAt = OPENS;
    file.closesAt = CLOSES;
    file.editWindow = window;
    file.ageReferenceDate = '2027-01-01';
    file.posts = [
      { code: 'si', names: { en: 'Sub-Inspector', bn: 'এসআই' }, total: 100 },
      { code: 'lsi', names: { en: 'Lady SI', bn: 'এলএসআই' }, total: 20 },
    ];
    file.esahaj = { enabled: true, chargePaise: 2500 };
    rulesOf(file).version = 'kp_cons_2027.v1';
    (rulesOf(file).age as JsonObject).referenceDate = '2027-01-01';
    for (const row of feeRowsOf(file)) {
      row.channels.esahaj = 2500;
      if (row.id === 'fee_full') row.applicationFee = 16000;
    }
    const loaded = loadDriveConfigText(JSON.stringify(file, null, 2));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    expect((await draft.check()).contentHash).toBe(loaded.contentHash);
  });

  it('TC-R1-108-27 a save with the present values changes no byte', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const start = await draft.check();
    const tree = await draft.tree();
    for (const change of present(draft.body)) await draft.save(change);
    expect(await draft.tree()).toStrictEqual(tree);
    const { names: old, advertisementNo } = draft.body.basic;
    await draft.save(names('Another name', old.bn, advertisementNo));
    expect((await draft.check()).contentHash).not.toBe(start.contentHash);
    await draft.save(names(old.en, old.bn, advertisementNo));
    expect(start.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await draft.check()).contentHash).toBe(start.contentHash);
    const after = await draft.tree();
    expect(after).not.toHaveProperty('uploads');
    expect(after).not.toHaveProperty('posts');
    expect(after.editWindow).not.toHaveProperty('fields');
  });
});

describe('the names', () => {
  it('TC-R1-108-28 the limits of the names and the advertisement number', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const good = [
      names('n'.repeat(200)),
      names('ক'.repeat(200), 'ক'.repeat(200)),
      names('KP', 'ক', 'a'.repeat(64)),
      names('KP', 'ক', 'KPC/2027.A_1-2'),
    ];
    for (const change of good) expect(await errorsOf(draft, change)).toStrictEqual([]);
    expect(await errorsOf(draft, names('n'.repeat(201)))).toStrictEqual(['names.en: too_long']);
    expect(await errorsOf(draft, names('KP', ''))).toStrictEqual(['names.bn: missing_label']);
    expect(await errorsOf(draft, names('KP', 'ক', 'a'.repeat(65)))).toStrictEqual([
      'advertisementNo: too_long',
    ]);
    for (const no of ['KPC 2027', '']) {
      expect(pathsOf(await errorsOf(draft, names('KP', 'ক', no)))).toStrictEqual([
        'advertisementNo',
      ]);
    }
  });

  it('TC-R1-108-29 a Bengali name is trimmed and in NFC', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    for (const [typed, stored] of [
      [' \u09DF ', '\u09AF\u09BC'],
      ['\u0995\u09C7\u09BE', '\u0995\u09CB'],
    ] as const) {
      expect(await errorsOf(draft, names('KP', typed))).toStrictEqual([]);
      expect(draft.body.basic.names.bn).toBe(stored);
      expect(await errorsOf(draft, posts({ ...post(null, 'si'), nameBn: typed }))).toStrictEqual(
        [],
      );
      expect(draft.body.basic.posts[0]?.nameBn).toBe(stored);
      expect(await draft.tree()).toMatchObject({
        names: { bn: stored },
        posts: [{ names: { bn: stored } }],
      });
    }
  });
});

describe('the dates and the edit window', () => {
  it('TC-R1-108-30 the opening and the closing time', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const errorsAt = (closesAt: string): Promise<string[]> =>
      errorsOf(draft, dates(draft.body, { opensAt: OPENS, closesAt }));
    expect(await errorsAt(OPENS)).toContain('closesAt: closes_before_opens');
    for (const closesAt of ['2027-03-01T00:00:02+05:30', CLOSES]) {
      const errors = await errorsAt(closesAt);
      expect(pathsOf(errors)).not.toContain('closesAt');
      expect(errors).toContain('editWindow.opensAt: edit_before_close');
      expect(draft.body.basic).toMatchObject({ opensAt: OPENS, closesAt });
    }
  });

  it('TC-R1-108-31 the edit window and the number of edits', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await draft.save(dates(draft.body, { opensAt: OPENS, closesAt: CLOSES }));
    const open = '2027-04-01T00:00:00+05:30';
    const close = '2027-04-07T23:59:59+05:30';
    expect(await errorsOf(draft, windowOf(CLOSES, close))).toStrictEqual([
      'editWindow.opensAt: edit_before_close',
    ]);
    expect(await errorsOf(draft, windowOf(open, open))).toStrictEqual([
      'editWindow.closesAt: closes_before_opens',
    ]);
    for (const maxEdits of [1, 10]) {
      expect(await errorsOf(draft, windowOf(open, close, maxEdits))).toStrictEqual([]);
    }
    for (const maxEdits of [0, 11, null, 1.5]) {
      const errors = await errorsOf(draft, windowOf(open, close, maxEdits));
      expect(pathsOf(errors)).toStrictEqual(['editWindow.maxEdits']);
      expect(draft.body.basic.editWindow?.maxEdits).toBe(maxEdits);
    }
  });

  it('TC-R1-108-32 a new edit window has the fields of the source', async () => {
    const w = world();
    const extra = { fields: ['category'], categoryChanges: [{ from: 'G', to: ['C'] }] };
    await putSource(w, {
      code: 'kp_window_2024',
      edit: (config) => {
        Object.assign(config.editWindow as JsonObject, extra);
      },
    });
    const draft = editor(w, await started(w, { sourceDrive: 'kp_window_2024' }));
    const close = '2024-04-03T00:00:00+05:30';
    expect(await errorsOf(draft, { part: 'editWindow', editWindow: null })).toStrictEqual([]);
    expect(await draft.tree()).not.toHaveProperty('editWindow');
    expect(draft.body.basic.editWindow).toBeNull();
    const open = '2024-04-02T00:00:00+05:30';
    expect(await errorsOf(draft, windowOf(open, close, 2))).toStrictEqual([]);
    expect((await draft.tree()).editWindow).toStrictEqual({
      opensAt: open,
      closesAt: close,
      maxEdits: 2,
      ...extra,
    });
  });

  it('TC-R1-108-33 the 2 age reference dates are always equal', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    for (const [date, wrong] of [
      ['2027-01-01', false],
      ['2028-02-29', false],
      ['2027-02-29', true],
      ['', true],
    ] as const) {
      const errors = await errorsOf(draft, dates(draft.body, { ageReferenceDate: date }));
      const tree = await draft.tree();
      expect(tree.ageReferenceDate).toBe(date);
      expect((rulesOf(tree).age as JsonObject).referenceDate).toBe(date);
      expect(pathsOf(errors).includes('ageReferenceDate'), date).toBe(wrong);
      if (!wrong) expect(errors).toStrictEqual([]);
      expect(errors.join()).not.toContain('reference_date_mismatch');
    }
  });

  it('TC-R1-108-52 (API) new dates give the warning about the years of the source', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const codes = (body: DraftBody): string[] => body.warnings.map(({ code }) => code);
    expect(codes(draft.body)).toStrictEqual(['closes_in_past', 'edit_window_no_fields']);
    const saved = await draft.save(dates(draft.body, { opensAt: OPENS, closesAt: CLOSES }));
    expect(codes(saved)).toStrictEqual(['edit_window_no_fields', 'source_years']);
    const res = await w.send('PA1', 'get', `/admin/v1/drive-drafts/${draft.id}`);
    expect(codes(res.body as DraftBody)).toStrictEqual(codes(saved));
  });
});

describe('the posts', () => {
  it('TC-R1-108-34 the limits of the posts, and equal codes can be corrected', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const many = (count: number): Change =>
      posts(...Array.from({ length: count }, (_, index) => post(null, `p${String(index)}`)));
    const si = {
      from: null,
      code: 'si',
      nameEn: 'Sub-Inspector',
      nameBn: 'সাব-ইন্সপেক্টর',
      total: 100,
    };
    for (const change of [
      posts(si),
      many(50),
      posts(post(null, 'a'.repeat(32))),
      posts(post(null, 'si', 0)),
      posts(post(null, 'si', 1_000_000)),
    ]) {
      expect(await errorsOf(draft, change)).toStrictEqual([]);
    }
    expect(pathsOf(await errorsOf(draft, many(51)))).toStrictEqual(['posts']);
    for (const code of ['a'.repeat(33), 's-i']) {
      expect(pathsOf(await errorsOf(draft, posts(si, post(null, code))))).toStrictEqual([
        'posts[1].code',
      ]);
    }
    for (const total of [1_000_001, -1, 1.5, null]) {
      expect(pathsOf(await errorsOf(draft, posts(si, post(null, 'lsi', total))))).toStrictEqual([
        'posts[1].total',
      ]);
    }
    for (const [code, path] of [
      ['si', 'posts[1].code: duplicate_code'],
      ['', 'posts[0].code'],
    ] as const) {
      const errors = await errorsOf(draft, posts(post(null, code), post(null, code)));
      expect(errors.join()).toContain(path);
      expect(await errorsOf(draft, posts(post(0, 'si'), post(1, 'lsi')))).toStrictEqual([]);
      expect(codesOf(draft.body)).toStrictEqual(['si', 'lsi']);
    }
    const before = await stateOf(w);
    for (const rows of [[post(5, 'si')], [post(0, 'si'), post(0, 'lsi')]]) {
      const res = await save(w, draft.id, { revision: draft.body.revision, ...posts(...rows) });
      expectError(res, 422, 'config_draft_invalid');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-35 remove 1 post, then the last post', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await draft.save(posts(post(null, 'si', 100), post(null, 'lsi', 20)));
    expect(await errorsOf(draft, posts(post(1, 'lsi', 20)))).toStrictEqual([]);
    expect(draft.body.basic.posts).toStrictEqual([
      { code: 'lsi', nameEn: 'Post lsi', nameBn: 'পদ', total: 20 },
    ]);
    expect(await errorsOf(draft, posts())).toStrictEqual([]);
    expect(await draft.tree()).not.toHaveProperty('posts');
  });

  it('TC-R1-108-36 the entry of the seat matrix follows its post', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    expect(draft.body.basic.seatMatrixPosts).toStrictEqual(['si', 'lsi']);
    expect(draft.body.otherParts.seatMatrixState).toBe('shown');
    const matrix = async (): Promise<{ post: string }[]> =>
      ((await draft.tree()).seatMatrix as { posts: { post: string }[] }).posts;
    const [si, lsi] = await matrix();

    expect(await errorsOf(draft, posts(post(0, 'si', 100), post(1, 'wsi', 20)))).toStrictEqual([]);
    expect(await matrix()).toStrictEqual([si, { ...lsi, post: 'wsi' }]);

    await draft.save(posts(post(0, 'si', 101), post(1, 'wsi', 20)));
    expect((await draft.check()).errors).toStrictEqual([
      {
        source: 'config',
        path: 'seatMatrix.posts[0].vertical',
        code: 'seat_total_mismatch',
        params: { expected: 101, actual: 100 },
      },
    ]);
    expect(draft.body.otherParts).toMatchObject({
      seatMatrix: null,
      seatMatrixState: 'hidden_by_errors',
    });

    // 2 posts with the same code move no entry, and the codes can be put back.
    await draft.save(posts(post(0, 'wsi', 100), post(1, 'wsi', 20)));
    expect(draft.body.basic.seatMatrixPosts).toStrictEqual(['si', 'wsi']);
    expect(await errorsOf(draft, posts(post(0, 'si', 100), post(1, 'wsi', 20)))).toStrictEqual([]);

    await draft.save(posts(post(0, 'si', 100)));
    expect(await matrix()).toStrictEqual([si]);
  });

  it('TC-R1-108-36 (order) a matrix with another order than the posts', async () => {
    const w = world();
    await putSource(w, {
      code: 'kp_turned_2023',
      from: SEAT_CODE,
      edit: (config) => {
        seatMatrixEdit(config);
        (config.seatMatrix as { posts: unknown[] }).posts.reverse();
      },
    });
    const source = { sourceDrive: 'kp_turned_2023', driveCode: 'kp_si_2027' };
    const draft = editor(w, await started(w, source));
    expect(codesOf(draft.body)).toStrictEqual(['si', 'lsi']);
    expect(draft.body.basic.seatMatrixPosts).toStrictEqual(['lsi', 'si']);
    // The path has the index of the matrix entry of the post that changed.
    expect(await errorsOf(draft, posts(post(0, 'si', 100), post(1, 'lsi', 21)))).toStrictEqual([
      'seatMatrix.posts[0].vertical: seat_total_mismatch',
    ]);
  });
});

describe('the fees', () => {
  it('TC-R1-108-38 only the amounts of a fee row change', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const expected = await draft.tree();
    const full = feeRowsOf(expected).find((row) => row.id === 'fee_full');
    if (full === undefined) throw new Error('no fee_full');
    full.applicationFee = 16000;
    await draft.save(
      fees(draft.body, (value) => {
        for (const row of value.rows) if (row.id === 'fee_full') row.applicationFee = 16000;
      }),
    );
    expect(await draft.tree()).toStrictEqual(expected);

    const before = await stateOf(w);
    for (const change of [
      fees(draft.body, (value) => {
        if (value.rows[0] !== undefined) value.rows[0].id = 'fee_other';
      }),
      fees(draft.body, (value) => value.rows.pop()),
    ]) {
      const res = await save(w, draft.id, { revision: draft.body.revision, ...change });
      expectError(res, 422, 'config_draft_invalid');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-39 the e-Sahaj charge is in each fee row', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const { contentHash } = await draft.check();
    const switchTo = async (enabled: boolean, chargePaise: number): Promise<unknown[]> => {
      const change = fees(draft.body, (value) => {
        value.esahaj = { enabled, chargePaise };
      });
      expect(await errorsOf(draft, change)).toStrictEqual([]);
      const tree = await draft.tree();
      expect(tree.esahaj).toStrictEqual({ enabled, chargePaise });
      return feeRowsOf(tree).map((row) => row.channels.esahaj);
    };
    expect(await switchTo(true, 2500)).toStrictEqual([2500, 2500]);
    expect(await switchTo(false, 2500)).toStrictEqual([undefined, undefined]);
    for (const row of feeRowsOf(await draft.tree())) {
      expect(row.channels).not.toHaveProperty('esahaj');
    }
    expect(await switchTo(true, 2300)).toStrictEqual([2300, 2300]);
    expect((await draft.check()).contentHash).toBe(contentHash);
  });
});
