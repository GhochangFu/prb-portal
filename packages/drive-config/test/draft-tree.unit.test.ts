// The pure changes and views of the tree of a draft (R1-108). No database.
import { readFile } from 'node:fs/promises';
import { canonicalText, loadDriveConfigText } from '@prb/drives';
import type { Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyBasicChange, draftBasic, draftOtherParts, startTexts } from '../src/draft/tree.js';
import type { BasicChange } from '../src/draft/types.js';
import { SEAT_DRIVE, SM1_VIEW, seatMatrixEdit, setUnreserved } from '../src/test-support/index.js';
import {
  changed,
  feesOf,
  fullFee,
  objectOf,
  post,
  posts,
  sourceOf,
  startOf,
} from './support/draft.js';
import type { SourceTexts } from './support/draft.js';
import type { JsonObject } from './support/trees.js';

const CODE = 'kp_cons_2027';
const CERTIFICATES = new URL('../../drives/test/fixtures/cert_test/v1.json', import.meta.url);
const REFUSED = { ok: false, code: 'config_draft_invalid' };

let r: SourceTexts;
let s1: SourceTexts;
/** The start texts of the drafts D1 and DS1. */
let d1: string;
let ds1: string;

beforeAll(async () => {
  r = await sourceOf('kp_cons_2024');
  s1 = await sourceOf(SEAT_DRIVE, seatMatrixEdit);
  d1 = startOf(r, CODE);
  ds1 = startOf(s1, 'kp_si_2027');
});

interface PostTree {
  code: string;
  names: { en: string; bn: string };
  total: number;
}
interface EntryTree {
  post: string;
  vertical: JsonObject;
}
interface RowTree extends JsonObject {
  id: string;
  applicationFee: number;
  channels: Record<string, number>;
}

function edited(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

const postsOf = (text: string) => objectOf(text).posts as PostTree[];
const codesOf = (text: string) => postsOf(text).map((entry) => entry.code);
const entriesOf = (tree: JsonObject) => (tree.seatMatrix as { posts: EntryTree[] }).posts;
const entryCodes = (text: string) => entriesOf(objectOf(text)).map((entry) => entry.post);
const verticals = (text: string) => entriesOf(objectOf(text)).map((entry) => entry.vertical);
const rulesOf = (tree: JsonObject) => tree.rules as JsonObject;
const feeRows = (tree: JsonObject) => (rulesOf(tree).fee as { rows: RowTree[] }).rows;

function hashOf(text: string): string {
  const loaded = loadDriveConfigText(text);
  if (!loaded.ok) {
    throw new Error(JSON.stringify(loaded.errors));
  }
  return loaded.contentHash;
}

/** The 5 changes with the present values of a draft. */
function presentChanges(text: string): BasicChange[] {
  const basic = draftBasic(text);
  const { editWindow } = basic;
  return [
    {
      part: 'names',
      nameEn: basic.names.en,
      nameBn: basic.names.bn,
      advertisementNo: basic.advertisementNo,
    },
    {
      part: 'dates',
      opensAt: basic.opensAt,
      closesAt: basic.closesAt,
      ageReferenceDate: basic.ageReferenceDate,
    },
    {
      part: 'editWindow',
      editWindow:
        editWindow === null
          ? null
          : {
              opensAt: editWindow.opensAt,
              closesAt: editWindow.closesAt,
              maxEdits: editWindow.maxEdits,
            },
    },
    posts(...basic.posts.map((row, from) => ({ from, ...row }))),
    feesOf(basic),
  ];
}

describe('the start texts of a draft', () => {
  it('TC-R1-108-08 (tree) only the drive code, the version and the name of UR are new', () => {
    const texts = startTexts(r, { driveCode: CODE, version: 1 });
    const config = objectOf(texts.config);
    expect(config).toMatchObject({ driveCode: CODE, version: 1 });
    expect(rulesOf(config).version).toBe('kp_cons_2027.v1');
    expect(texts.config).toBe(canonicalText(config as Json));
    config.driveCode = 'kp_cons_2024';
    rulesOf(config).version = 'kp_cons_2024.v1';
    const source = objectOf(r.content);
    setUnreserved(source);
    expect(config).toStrictEqual(source);

    const candidates = objectOf(texts.candidates);
    expect(candidates).toMatchObject({ driveCode: CODE, version: 1 });
    expect(texts.candidates).toBe(`${JSON.stringify(candidates, null, 2)}\n`);
    const notes = (candidates.candidates as JsonObject[]).filter((row) => 'note' in row);
    expect(notes.length).toBeGreaterThan(0);
    candidates.driveCode = 'kp_cons_2024';
    // The committed file has the format of the function: the rest is byte-equal, with each note.
    expect(`${JSON.stringify(candidates, null, 2)}\n`).toBe(r.candidates);
  });

  it('TC-R1-108-08 (tree) the next version of the same drive', () => {
    const texts = startTexts(r, { driveCode: 'kp_cons_2024', version: 3 });
    expect(objectOf(texts.config)).toMatchObject({
      version: 3,
      rules: { version: 'kp_cons_2024.v3' },
    });
    expect(objectOf(texts.candidates).version).toBe(3);
  });
});

describe('the changes of the basic data', () => {
  it('TC-R1-108-27 (tree) a save with the present values changes no byte', () => {
    for (const [text, source] of [
      [d1, r],
      [ds1, s1],
    ] as const) {
      for (const change of presentChanges(text)) {
        expect(changed(text, change, source), change.part).toBe(text);
      }
    }
    const [names] = presentChanges(d1);
    if (names?.part !== 'names') {
      throw new Error('no names');
    }
    const other = changed(d1, { ...names, nameEn: 'Another name' }, r);
    expect(other).not.toBe(d1);
    expect(changed(other, names, r)).toBe(d1);
  });

  it('TC-R1-108-26 (tree) the same values from the console and from a file: 1 hash', () => {
    const window = {
      opensAt: '2027-04-02T00:00:00+05:30',
      closesAt: '2027-04-08T23:59:59+05:30',
      maxEdits: 2,
    };
    const changes: BasicChange[] = [
      { part: 'names', nameEn: 'KP 2027', nameBn: 'কেপি ২০২৭', advertisementNo: 'KPC/2027' },
      {
        part: 'dates',
        opensAt: '2027-03-01T00:00:01+05:30',
        closesAt: '2027-03-31T23:59:59+05:30',
        ageReferenceDate: '2027-01-01',
      },
      { part: 'editWindow', editWindow: window },
      posts(
        { from: null, code: 'si', nameEn: 'Sub-Inspector', nameBn: 'এসআই', total: 100 },
        { from: null, code: 'lsi', nameEn: 'Lady SI', nameBn: 'এলএসআই', total: 20 },
      ),
      feesOf(draftBasic(d1), (change) => {
        change.esahaj.chargePaise = 2500;
        for (const row of change.rows) {
          if (row.id === 'fee_full') {
            row.applicationFee = 16000;
          }
        }
      }),
    ];
    const draft = changes.reduce((text, change) => changed(text, change, r), d1);

    const file = objectOf(r.content);
    setUnreserved(file);
    file.driveCode = CODE;
    file.names = { en: 'KP 2027', bn: 'কেপি ২০২৭' };
    file.advertisementNo = 'KPC/2027';
    file.opensAt = '2027-03-01T00:00:01+05:30';
    file.closesAt = '2027-03-31T23:59:59+05:30';
    file.editWindow = window;
    file.ageReferenceDate = '2027-01-01';
    file.posts = [
      { code: 'si', names: { en: 'Sub-Inspector', bn: 'এসআই' }, total: 100 },
      { code: 'lsi', names: { en: 'Lady SI', bn: 'এলএসআই' }, total: 20 },
    ];
    file.esahaj = { enabled: true, chargePaise: 2500 };
    rulesOf(file).version = 'kp_cons_2027.v1';
    (rulesOf(file).age as JsonObject).referenceDate = '2027-01-01';
    for (const row of feeRows(file)) {
      row.channels.esahaj = 2500;
      if (row.id === 'fee_full') {
        row.applicationFee = 16000;
      }
    }
    expect(hashOf(draft)).toBe(hashOf(JSON.stringify(file, null, 2)));
    expect(hashOf(draft)).not.toBe(hashOf(d1));
  });

  it('TC-R1-108-29 (tree) names are trimmed and in NFC', () => {
    const spellings = [
      [' \u09DF ', '\u09AF\u09BC'],
      ['\u09C7\u09BE', '\u09CB'],
    ] as const;
    for (const [typed, stored] of spellings) {
      const named = changed(
        d1,
        { part: 'names', nameEn: ' KP ', nameBn: typed, advertisementNo: ' A1 ' },
        r,
      );
      expect(objectOf(named)).toMatchObject({
        names: { en: 'KP', bn: stored },
        advertisementNo: 'A1',
      });
      const withPost = changed(d1, posts({ ...post(null, ' si '), nameBn: typed }), r);
      expect(postsOf(withPost)).toStrictEqual([
        { code: 'si', names: { en: 'Post  si', bn: stored }, total: 1 },
      ]);
    }
  });

  it('TC-R1-108-32 (tree) a new edit window has the fields of the source', async () => {
    const fields = ['category'];
    const categoryChanges = [{ from: 'G', to: ['C'] }];
    const source = await sourceOf('kp_cons_2024', (config) => {
      Object.assign(config.editWindow as JsonObject, { fields, categoryChanges });
    });
    const start = startOf(source, CODE);
    const removed = changed(start, { part: 'editWindow', editWindow: null }, source);
    expect(objectOf(removed)).not.toHaveProperty('editWindow');
    expect(loadDriveConfigText(removed).ok).toBe(true);
    const window = {
      opensAt: '2024-04-02T00:00:00+05:30',
      closesAt: '2024-04-03T00:00:00+05:30',
      maxEdits: 2,
    };
    const again = changed(removed, { part: 'editWindow', editWindow: window }, source);
    expect(objectOf(again).editWindow).toStrictEqual({ ...window, fields, categoryChanges });
    expect(loadDriveConfigText(again).ok).toBe(true);
    expect(draftBasic(again).editWindow).toStrictEqual({ ...window, fieldCount: 1 });

    // A source with no such keys, or with no window at all: only the 3 values.
    for (const content of [r.content, '{}', 'x']) {
      const plain = applyBasicChange(
        removed,
        { part: 'editWindow', editWindow: { ...window, maxEdits: null } },
        content,
      );
      if (!plain.ok) {
        throw new Error(plain.code);
      }
      expect(objectOf(plain.config).editWindow).toStrictEqual({ ...window, maxEdits: null });
    }
  });

  it('TC-R1-108-33 (tree) the 2 age reference dates are always equal', () => {
    for (const date of ['2027-01-01', '2028-02-29', '2027-02-29', '']) {
      const { opensAt, closesAt } = draftBasic(d1);
      const text = changed(d1, { part: 'dates', opensAt, closesAt, ageReferenceDate: date }, r);
      const tree = objectOf(text);
      expect(tree.ageReferenceDate).toBe(date);
      expect((rulesOf(tree).age as JsonObject).referenceDate).toBe(date);
    }
  });

  it('TC-R1-108-34 (tree, same codes) equal and empty codes can be corrected', () => {
    for (const code of ['', 'si']) {
      const same = changed(d1, posts(post(null, code), post(null, code)), r);
      expect(codesOf(same)).toStrictEqual([code, code]);
      const fixed = changed(same, posts(post(0, 'si'), post(1, 'lsi')), r);
      expect(codesOf(fixed)).toStrictEqual(['si', 'lsi']);
    }
  });

  it('TC-R1-108-34 (tree, same codes) a code of 2 posts moves no matrix entry', () => {
    const twice = edited(ds1, (tree) => {
      tree.posts = [
        { code: 'si', names: { en: 'A', bn: 'ক' }, total: 100 },
        { code: 'si', names: { en: 'B', bn: 'খ' }, total: 1 },
        { code: 'lsi', names: { en: 'C', bn: 'গ' }, total: 20 },
      ];
    });
    const renamed = changed(twice, posts(post(0, 'si'), post(1, 'xsi'), post(2, 'lsi')), s1);
    expect(codesOf(renamed)).toStrictEqual(['si', 'xsi', 'lsi']);
    expect(entryCodes(renamed)).toStrictEqual(['si', 'lsi']);
    expect(entryCodes(changed(twice, posts(post(1, 'si'), post(2, 'lsi')), s1))).toStrictEqual([
      'si',
      'lsi',
    ]);
    expect(entryCodes(changed(twice, posts(post(2, 'lsi')), s1))).toStrictEqual(['lsi']);
  });

  it('TC-R1-108-35 (tree) remove 1 post, then the last post', () => {
    const two = changed(d1, posts(post(null, 'si'), post(null, 'lsi', 20)), r);
    const one = changed(two, posts(post(1, 'lsi', 20)), r);
    expect(postsOf(one)).toStrictEqual([postsOf(two)[1]]);
    expect(changed(one, posts(), r)).toBe(d1);
    const none = objectOf(changed(ds1, posts(), s1));
    expect(none).not.toHaveProperty('posts');
    expect(none).not.toHaveProperty('seatMatrix');
  });

  it('TC-R1-108-36 (tree) the matrix entry follows its post', () => {
    const cells = verticals(ds1);
    const renamed = changed(ds1, posts(post(0, 'si', 100), post(1, 'wsi', 20)), s1);
    expect(entryCodes(renamed)).toStrictEqual(['si', 'wsi']);
    expect(verticals(renamed)).toStrictEqual(cells);

    const total = changed(ds1, posts(post(0, 'si', 101), post(1, 'lsi', 20)), s1);
    expect(postsOf(total)[0]?.total).toBe(101);
    expect(objectOf(total).seatMatrix).toStrictEqual(objectOf(ds1).seatMatrix);

    const removed = changed(ds1, posts(post(0, 'si', 100)), s1);
    expect(entryCodes(removed)).toStrictEqual(['si']);
    expect(verticals(removed)).toStrictEqual([cells[0]]);

    const swapped = changed(ds1, posts(post(0, 'lsi', 100), post(1, 'si', 20)), s1);
    expect(entryCodes(swapped)).toStrictEqual(['lsi', 'si']);
    expect(verticals(swapped)).toStrictEqual(cells);

    const turned = edited(ds1, (tree) => entriesOf(tree).reverse());
    const other = changed(turned, posts(post(0, 'si', 100), post(1, 'wsi', 20)), s1);
    expect(entryCodes(other)).toStrictEqual(['wsi', 'si']);
    expect(verticals(other)).toStrictEqual([cells[1], cells[0]]);

    // A new post has no entry; an entry of no stored post stays.
    const added = changed(ds1, posts(post(0, 'si'), post(1, 'lsi'), post(null, 'asi')), s1);
    expect(entryCodes(added)).toStrictEqual(['si', 'lsi']);
    const stray = edited(ds1, (tree) => {
      const [first] = entriesOf(tree);
      if (first) {
        first.post = 'zz';
      }
    });
    expect(entryCodes(changed(stray, posts(post(1, 'wsi')), s1))).toStrictEqual(['zz', 'wsi']);
  });

  it('TC-R1-108-36 (tree, same new code) the entries do not merge, and the code can be put back', () => {
    const cells = verticals(ds1);
    for (const [first, second] of [
      ['si', 'si'],
      ['wsi', ' wsi'],
      ['', ' '],
    ] as const) {
      const same = changed(ds1, posts(post(0, first, 100), post(1, second, 20)), s1);
      expect(codesOf(same)).toStrictEqual([first, first]);
      expect(entryCodes(same)).toStrictEqual(['si', 'lsi']);
      expect(verticals(same)).toStrictEqual(cells);
      const back = changed(same, posts(post(0, 'si', 100), post(1, 'lsi', 20)), s1);
      expect(codesOf(back)).toStrictEqual(['si', 'lsi']);
      expect(objectOf(back).seatMatrix).toStrictEqual(objectOf(ds1).seatMatrix);
    }
    // The code of a new post counts too.
    const added = changed(ds1, posts(post(0, 'si'), post(1, 'asi'), post(null, 'asi')), s1);
    expect(entryCodes(added)).toStrictEqual(['si', 'lsi']);
  });

  it('TC-R1-108-36 (tree, code in use) an entry does not move to the code of an entry that stays', () => {
    // 3 posts, 3 entries: a, b, c.
    const three = edited(ds1, (tree) => {
      const [first] = entriesOf(tree);
      if (first) {
        entriesOf(tree).push({ ...structuredClone(first), post: 'asi' });
      }
      (tree.posts as JsonObject[]).push({
        code: 'asi',
        names: { en: 'ASI', bn: 'এএসআই' },
        total: 100,
      });
    });
    const cells = verticals(three);
    // `si` cannot move to `asi` (2 rows have it), so `lsi` cannot move to `si`.
    const moved = changed(three, posts(post(0, 'asi'), post(1, 'si'), post(2, 'asi')), s1);
    expect(entryCodes(moved)).toStrictEqual(['si', 'lsi', 'asi']);
    expect(verticals(moved)).toStrictEqual(cells);
    // A move that has no conflict still occurs in the same save.
    const part = changed(three, posts(post(0, 'x'), post(1, 'x'), post(2, 'wasi')), s1);
    expect(entryCodes(part)).toStrictEqual(['si', 'lsi', 'wasi']);
    // The entry of no stored post stays, so its code is in use.
    const stray = edited(ds1, (tree) => {
      const [first] = entriesOf(tree);
      if (first) {
        first.post = 'zz';
      }
    });
    const taken = changed(stray, posts(post(0, 'si'), post(1, 'zz')), s1);
    expect(entryCodes(taken)).toStrictEqual(['zz', 'lsi']);
  });

  it('TC-R1-108-36 (tree) a wrong index of a row is refused', () => {
    for (const from of [2, -1, 1.5, Number.NaN]) {
      expect(applyBasicChange(ds1, posts(post(from, 'si')), s1.content)).toStrictEqual(REFUSED);
    }
    const twice = posts(post(1, 'si'), post(1, 'lsi'));
    expect(applyBasicChange(ds1, twice, s1.content)).toStrictEqual(REFUSED);
    // D1 has no stored post.
    expect(applyBasicChange(d1, posts(post(0, 'si')), r.content)).toStrictEqual(REFUSED);
  });

  it('TC-R1-108-38 (tree) only the amounts of a fee row change', () => {
    const basic = draftBasic(d1);
    const text = changed(d1, fullFee(basic, 16000), r);
    const expected = objectOf(d1);
    const full = feeRows(expected).find((row) => row.id === 'fee_full');
    if (full === undefined) {
      throw new Error('no fee_full');
    }
    expect(full.applicationFee).toBe(15000);
    full.applicationFee = 16000;
    expect(objectOf(text)).toStrictEqual(expected);

    const unknown = feesOf(basic, (change) => {
      if (change.rows[0]) {
        change.rows[0].id = 'fee_other';
      }
    });
    const short = feesOf(basic, (change) => change.rows.pop());
    const turned = feesOf(basic, (change) => change.rows.reverse());
    for (const change of [unknown, short, turned]) {
      expect(applyBasicChange(d1, change, r.content)).toStrictEqual(REFUSED);
    }
  });

  it('TC-R1-108-39 (tree) the e-Sahaj charge is in each fee row', () => {
    const channels = (text: string) => feeRows(objectOf(text)).map((row) => row.channels);
    const save = (text: string, enabled: boolean, chargePaise: number) =>
      changed(text, { ...feesOf(draftBasic(text)), esahaj: { enabled, chargePaise } }, r);

    const more = save(d1, true, 2500);
    expect(objectOf(more).esahaj).toStrictEqual({ enabled: true, chargePaise: 2500 });
    expect(channels(more)).toStrictEqual([
      { online: 0, esahaj: 2500 },
      { online: 0, esahaj: 2500 },
    ]);
    const off = save(more, false, 2500);
    expect(objectOf(off).esahaj).toStrictEqual({ enabled: false, chargePaise: 2500 });
    expect(channels(off)).toStrictEqual([{ online: 0 }, { online: 0 }]);
    expect(loadDriveConfigText(off).ok).toBe(true);
    expect(save(off, true, 2300)).toBe(d1);
  });

  it('a text that is not a JSON object is refused', () => {
    for (const text of ['x', '5', '[]', 'null']) {
      expect(applyBasicChange(text, posts(), r.content)).toStrictEqual(REFUSED);
    }
  });
});

describe('the views of a draft', () => {
  it('the basic data of D1', () => {
    expect(draftBasic(d1)).toStrictEqual({
      names: objectOf(r.content).names,
      advertisementNo: 'KPCONSLADYCONS24',
      opensAt: '2024-03-01T00:00:01+05:30',
      closesAt: '2024-03-29T23:59:59+05:30',
      ageReferenceDate: '2024-01-01',
      editWindow: {
        opensAt: '2024-04-01T00:00:00+05:30',
        closesAt: '2024-04-07T23:59:59+05:30',
        maxEdits: 1,
        fieldCount: 0,
      },
      posts: [],
      seatMatrixPosts: null,
      esahaj: { enabled: true, chargePaise: 2300 },
      feeRows: [
        { id: 'fee_sc_st', applicationFee: 0, processingCharge: 2000, hasRule: true },
        { id: 'fee_full', applicationFee: 15000, processingCharge: 2000, hasRule: true },
      ],
    });
  });

  it('TC-R1-108-36 (view) the posts of the matrix in the file order', () => {
    expect(draftBasic(ds1).seatMatrixPosts).toStrictEqual(['si', 'lsi']);
    const turned = edited(ds1, (tree) => entriesOf(tree).reverse());
    expect(draftBasic(turned).seatMatrixPosts).toStrictEqual(['lsi', 'si']);
    expect(draftBasic(d1).seatMatrixPosts).toBeNull();
    const broken = edited(ds1, (tree) => {
      tree.opensAt = '';
      const [first] = entriesOf(tree) as unknown as JsonObject[];
      if (first) {
        first.post = 5;
      }
    });
    expect(loadDriveConfigText(broken).ok).toBe(false);
    expect(draftBasic(broken).seatMatrixPosts).toStrictEqual(['', 'lsi']);
  });

  it('TC-R1-108-51 (view) each other part, with the Bengali text', async () => {
    const document = { id: 'caste', label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' } };
    const item = { id: 'truth', en: 'All is true.', bn: 'সব সত্য।' };
    // No committed file has a document or a declaration.
    const source = await sourceOf(SEAT_DRIVE, (config) => {
      seatMatrixEdit(config);
      rulesOf(config).documents = [document];
      config.declaration = { items: [item] };
    });
    const text = startOf(source, 'kp_si_2027');
    const loaded = loadDriveConfigText(text);
    if (!loaded.ok) {
      throw new Error(JSON.stringify(loaded.errors));
    }
    const { rules } = loaded;
    expect(rules.form.fields.length).toBeGreaterThan(5);
    expect(rules.age?.bands.length).toBeGreaterThan(1);
    expect(draftOtherParts(text)).toStrictEqual({
      ageBands: rules.age?.bands.map((band) => ({
        id: band.id,
        minYears: band.minYears,
        maxYears: band.maxYears,
        hasCondition: band.when !== undefined,
      })),
      eligibilityRules: rules.eligibility.rules.map((rule) => ({
        id: rule.id,
        hasCondition: rule.when !== undefined,
      })),
      sections: rules.form.sections.map(({ id, title }) => ({ id, title: { ...title } })),
      fields: rules.form.fields.map(({ id, section, type, required, label }) => ({
        id,
        section,
        type,
        required,
        label: { ...label },
      })),
      documents: [document],
      declarations: [item],
      seatMatrix: SM1_VIEW,
      seatMatrixState: 'shown',
    });
  });

  it('TC-R1-108-51 (view) the state of the matrix', () => {
    expect(draftOtherParts(d1)).toMatchObject({ seatMatrix: null, seatMatrixState: 'none' });
    const total = changed(ds1, posts(post(0, 'si', 101), post(1, 'lsi', 20)), s1);
    expect(draftOtherParts(total)).toMatchObject({
      seatMatrix: null,
      seatMatrixState: 'hidden_by_errors',
    });
  });

  it('TC-R1-153-24 a save of the draft keeps the new keys, and the view shows them', async () => {
    const text = await readFile(CERTIFICATES, 'utf8');
    const rules = objectOf(text).rules;
    const saved = applyBasicChange(
      canonicalText(objectOf(text) as Json),
      { part: 'names', nameEn: 'A new name', nameBn: 'নতুন নাম', advertisementNo: 'TEST-1' },
      text,
    );
    if (!saved.ok) throw new Error(saved.code);
    expect(objectOf(saved.config).names).toStrictEqual({ en: 'A new name', bn: 'নতুন নাম' });
    // The caption, the details, notFuture and the 2 fixed dates are in the rules.
    expect(objectOf(saved.config).rules).toStrictEqual(rules);
    const parts = draftOtherParts(saved.config);
    const ews = parts.documents.find(({ id }) => id === 'ews_certificate');
    expect(ews?.details).toStrictEqual(['ews_no', 'ews_date', 'ews_authority']);
    expect(ews?.caption?.en).toContain('Annexure-C');
    // R1-169: the text of the note, for the page of the draft.
    const tree = objectOf(saved.config);
    const list = (tree.rules as { documents: Record<string, unknown>[] }).documents;
    const text169 = { en: 'Only for some.', bn: 'শুধু কারও জন্য।' };
    Object.assign(list[0] ?? {}, {
      note: { when: { op: 'is_true', field: 'ews' }, text: text169 },
    });
    expect(draftOtherParts(JSON.stringify(tree)).documents[0]?.note).toStrictEqual(text169);
    expect(ews).not.toHaveProperty('note');
    expect(parts.fields.find(({ id }) => id === 'ews_date')?.notFuture).toBe(true);
    expect(parts.fields.find(({ id }) => id === 'ews_no')).not.toHaveProperty('notFuture');
  });

  it('TC-R1-108-51 (view) wrong types give empty values and no throw', () => {
    const empty = {
      ageBands: [],
      eligibilityRules: [],
      sections: [],
      fields: [],
      documents: [],
      declarations: [],
      seatMatrix: null,
      seatMatrixState: 'none',
    };
    for (const text of ['{"rules":5}', '{}', '[]', 'x', '{"rules":{"age":[],"form":null}}']) {
      expect(draftOtherParts(text)).toStrictEqual(empty);
    }
    expect(draftBasic('{"names":1,"opensAt":2,"posts":{},"esahaj":[]}')).toStrictEqual({
      names: { en: '', bn: '' },
      advertisementNo: '',
      opensAt: '',
      closesAt: '',
      ageReferenceDate: '',
      editWindow: null,
      posts: [],
      seatMatrixPosts: null,
      esahaj: { enabled: false, chargePaise: null },
      feeRows: [],
    });
    // The index of a post is its `from`: an entry of a wrong type keeps its place.
    expect(draftBasic('{"posts":[5,{"code":"si","total":"1"}]}').posts).toStrictEqual([
      { code: '', nameEn: '', nameBn: '', total: null },
      { code: 'si', nameEn: '', nameBn: '', total: null },
    ]);
  });
});
