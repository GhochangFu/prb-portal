// The compare of a draft with its source version (R1-108, TC-R1-108-92 and -114): each path that
// the editor cannot write is a difference. No database.
import { join } from 'node:path';
import { canonicalText } from '@prb/drives';
import type { AreaCodes, Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { changedOutsideEditor } from '../src/draft/compare-source.js';
import { applySeatMatrix, draftSeatMatrix } from '../src/draft/matrix.js';
import { acceptedCandidates, changedResults } from '../src/draft/results.js';
import type { CheckInput, SourceTexts } from '../src/draft/results.js';
import { applyBasicChange, draftBasic, startTexts } from '../src/draft/tree.js';
import type { BasicChange } from '../src/draft/types.js';
import { DEFAULT_MASTERS_FILE, readAreaCodes, readDriveFiles } from '../src/files.js';
import { seatMatrixEdit } from '../src/test-support/index.js';
import { feesOf, objectOf, post, posts, sourceOf } from './support/draft.js';
import { REPO_DRIVES_ROOT } from './support/trees.js';
import type { JsonObject } from './support/trees.js';

const DRIVES = [
  ['kp_cons_2024', 1],
  ['kp_cons_2024', 2],
  ['kp_si_2023', 1],
  ['wbp_cons_2024', 1],
  ['wbp_cons_2024', 2],
  ['wbp_si_2024', 1],
  ['wbp_si_2024', 2],
] as const;

interface Entry extends JsonObject {
  id: string;
  values: JsonObject;
  expected: JsonObject & { fee: JsonObject };
}
interface FeeRow extends JsonObject {
  id: string;
  channels: JsonObject;
}

let r: SourceTexts;
let draft: SourceTexts;
let areaCodes: AreaCodes;

beforeAll(async () => {
  r = await sourceOf('kp_cons_2024');
  draft = draftOf(r);
  const codes = await readAreaCodes(DEFAULT_MASTERS_FILE);
  if (codes === null) {
    throw new Error('no masters file');
  }
  areaCodes = codes;
});

/** The start texts of a draft of another drive, in the names of a version. */
function draftOf(source: SourceTexts): SourceTexts {
  const texts = startTexts(source, { driveCode: 'new_drive', version: 1 });
  return { content: texts.config, candidates: texts.candidates, openPoints: source.openPoints };
}

function edited(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

/** The differences after an edit of the configuration of the draft. */
const configDiff = (edit: (tree: JsonObject) => void, source = r, from = draft) =>
  changedOutsideEditor(source, { ...from, content: edited(from.content, edit) });

/** The differences after an edit of the candidate file of the draft. */
const fileDiff = (edit: (tree: JsonObject, list: Entry[]) => void, source = r, from = draft) =>
  changedOutsideEditor(source, {
    ...from,
    candidates: edited(from.candidates, (tree) => {
      edit(tree, tree.candidates as Entry[]);
    }),
  });

function at<T>(list: readonly T[], index: number): T {
  const entry = list[index];
  if (entry === undefined) {
    throw new Error(`no entry ${String(index)}`);
  }
  return entry;
}

const rulesOf = (tree: JsonObject) => tree.rules as JsonObject;
const rowsOf = (tree: JsonObject) => (rulesOf(tree).fee as { rows: FeeRow[] }).rows;
const indexOf = (test: (entry: Entry) => boolean) =>
  (objectOf(r.candidates).candidates as Entry[]).findIndex(test);

describe('the draft of the editor', () => {
  it.each(DRIVES)(
    'TC-R1-108-92 (pure) no difference after all changes of the editor: %s v%i',
    async (code, version) => {
      const file = join(REPO_DRIVES_ROOT, code, `v${String(version)}.json`);
      const read = await readDriveFiles(file, REPO_DRIVES_ROOT);
      if (!read.ok || read.files.candidates === null || read.files.openPoints === null) {
        throw new Error(`no files of ${code}`);
      }
      const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
      const source: SourceTexts = {
        content: canonicalText(objectOf(decode(read.files.config)) as Json),
        candidates: decode(read.files.candidates),
        openPoints: decode(read.files.openPoints),
      };
      const start = startTexts(source, { driveCode: 'new_drive', version: 1 });
      let input: CheckInput = {
        driveCode: 'new_drive',
        version: 1,
        ...start,
        openPoints: source.openPoints,
        areaCodes,
        source,
      };
      const diff = () =>
        changedOutsideEditor(source, {
          content: input.config,
          candidates: input.candidates,
          openPoints: input.openPoints,
        });
      const change = (next: BasicChange) => {
        const result = applyBasicChange(input.config, next, source.content);
        if (!result.ok) {
          throw new Error(result.code);
        }
        input = { ...input, config: result.config };
        expect(diff(), next.part).toStrictEqual([]);
      };
      const accept = () => {
        const ids = (changedResults(input).changed ?? []).map(({ id }) => id);
        expect(ids.length).toBeGreaterThan(0);
        const result = acceptedCandidates(input, ids);
        if (!result.ok) {
          throw new Error(result.code);
        }
        input = { ...input, candidates: result.candidates };
        expect(diff(), 'accept').toStrictEqual([]);
      };

      expect(diff()).toStrictEqual([]);
      change({ part: 'names', nameEn: 'N', nameBn: 'ক', advertisementNo: 'A-1' });
      change({
        part: 'dates',
        opensAt: '2027-03-01T00:00:01+05:30',
        closesAt: '2027-03-31T23:59:59+05:30',
        ageReferenceDate: '2027-01-01',
      });
      change({ part: 'editWindow', editWindow: null });
      change({
        part: 'editWindow',
        editWindow: {
          opensAt: '2027-04-01T00:00:00+05:30',
          closesAt: '2027-04-07T23:59:59+05:30',
          maxEdits: 2,
        },
      });
      const withMatrix = edited(input.config, seatMatrixEdit);
      change(posts(...draftBasic(withMatrix).posts.map((row) => ({ ...row, from: null }))));
      const matrix = applySeatMatrix(input.config, draftSeatMatrix(withMatrix));
      if (!matrix.ok) {
        throw new Error(matrix.code);
      }
      input = { ...input, config: matrix.config };
      expect(input.config).toBe(withMatrix);
      expect(diff(), 'seat matrix').toStrictEqual([]);
      accept();
      const esahaj = (enabled: boolean) =>
        feesOf(draftBasic(input.config), (fees) => {
          fees.esahaj = { enabled, chargePaise: 3000 };
          for (const row of fees.rows) {
            row.applicationFee += 100;
            row.processingCharge += 100;
          }
        });
      change(esahaj(false));
      accept();
      const on = applyBasicChange(input.config, esahaj(true), source.content);
      if (!on.ok) {
        throw new Error(on.code);
      }
      input = { ...input, config: on.config };
      // The removed amounts are a difference until a person accepts them again.
      expect(diff()).toHaveLength(20);
      accept();
      expect(changedResults(input).changed).toStrictEqual([]);
    },
  );

  it('TC-R1-108-114 (pure) the parts of the edit window that the editor keeps', () => {
    const window = {
      opensAt: 'a',
      closesAt: 'b',
      maxEdits: 1,
      fields: ['category'],
      categoryChanges: [{ from: 'G', to: ['A'] }],
    };
    const source = {
      ...r,
      content: edited(r.content, (tree) => {
        tree.editWindow = window;
      }),
    };
    const from = draftOf(source);
    const diff = (edit: (tree: JsonObject) => void) => configDiff(edit, source, from);
    expect(diff(() => undefined)).toStrictEqual([]);
    expect(diff((tree) => delete tree.editWindow)).toStrictEqual([]);
    expect(diff((tree) => (tree.editWindow = { ...window, maxEdits: 9 }))).toStrictEqual([]);
    expect(diff((tree) => delete (tree.editWindow as JsonObject).fields)).toStrictEqual([
      'editWindow.fields',
    ]);
    expect(diff((tree) => (tree.editWindow = { ...window, fields: ['gender'] }))).toStrictEqual([
      'editWindow.fields[0]',
    ]);
    expect(diff((tree) => (tree.editWindow = { ...window, categoryChanges: [] }))).toStrictEqual([
      'editWindow.categoryChanges',
    ]);
    expect(diff((tree) => (tree.editWindow = { ...window, extra: 1 }))).toStrictEqual([
      'editWindow.extra',
    ]);
    for (const value of [null, [], 'x']) {
      expect(diff((tree) => (tree.editWindow = value))).toStrictEqual(['editWindow']);
    }

    // (1) The source has none of the 2 keys, or no edit window.
    const none = {
      ...r,
      content: edited(r.content, (tree) => {
        delete tree.editWindow;
      }),
    };
    for (const base of [r, none]) {
      const add = (value: JsonObject) =>
        configDiff((tree) => (tree.editWindow = value), base, draftOf(base));
      expect(add({ opensAt: 'a', closesAt: 'b', maxEdits: 1 })).toStrictEqual([]);
      expect(add(window)).toStrictEqual(['editWindow.categoryChanges', 'editWindow.fields']);
    }
  });

  it('an absent object of the e-Sahaj switch or of the channels is an empty object', () => {
    const source = {
      ...r,
      content: edited(r.content, (tree) => {
        delete tree.esahaj;
        delete (at(rowsOf(tree), 0) as JsonObject).channels;
      }),
    };
    const from = draftOf(source);
    const diff = (edit: (tree: JsonObject) => void) => configDiff(edit, source, from);
    expect(
      diff((tree) => {
        tree.esahaj = { enabled: true, chargePaise: 1 };
        at(rowsOf(tree), 0).channels = { esahaj: 1 };
      }),
    ).toStrictEqual([]);
    expect(
      diff((tree) => {
        tree.esahaj = { enabled: true, other: 1 };
        at(rowsOf(tree), 0).channels = { online: 0 };
      }),
    ).toStrictEqual(['esahaj.other', 'rules.fee.rows[0].channels.online']);
  });
});

describe('a difference of the configuration', () => {
  it('TC-R1-108-92 (pure) (1) to (3) a rule, a form field, the rule of a fee row', () => {
    expect(
      configDiff((tree) => {
        const { rules } = rulesOf(tree).eligibility as { rules: JsonObject[] };
        at(rules, 0).id = 'other';
      }),
    ).toStrictEqual(['rules.eligibility.rules[0].id']);
    expect(
      configDiff((tree) => {
        const { fields } = rulesOf(tree).form as { fields: JsonObject[] };
        at(fields, 1).required = 'x';
      }),
    ).toStrictEqual(['rules.form.fields[1].required']);
    expect(
      configDiff((tree) => {
        (at(rowsOf(tree), 1).when as { values: string[] }).values.pop();
      }),
    ).toStrictEqual(['rules.fee.rows[1].when.values']);
    expect(configDiff((tree) => delete at(rowsOf(tree), 0).when)).toStrictEqual([
      'rules.fee.rows[0].when',
    ]);
  });

  it('TC-R1-108-92 (pure) the fee rows and their channels', () => {
    expect(configDiff((tree) => (at(rowsOf(tree), 1).channels.online = 5))).toStrictEqual([
      'rules.fee.rows[1].channels.online',
    ]);
    expect(configDiff((tree) => (at(rowsOf(tree), 1).channels.cash = 5))).toStrictEqual([
      'rules.fee.rows[1].channels.cash',
    ]);
    expect(configDiff((tree) => delete (at(rowsOf(tree), 1) as JsonObject).channels)).toStrictEqual(
      ['rules.fee.rows[1].channels.online'],
    );
    expect(configDiff((tree) => rowsOf(tree).reverse())).toEqual(
      expect.arrayContaining(['rules.fee.rows[0].id', 'rules.fee.rows[1].id']),
    );
    expect(configDiff((tree) => rowsOf(tree).pop())).toStrictEqual(['rules.fee.rows']);
    expect(configDiff((tree) => rowsOf(tree).push(at(rowsOf(tree), 0)))).toStrictEqual([
      'rules.fee.rows',
    ]);
  });

  it('TC-R1-108-92 (pure) a key next to each permitted path', () => {
    const cases: [string, (tree: JsonObject) => void][] = [
      ['added', (tree) => (tree.added = null)],
      ['formatVersion', (tree) => (tree.formatVersion = 2)],
      ['names.hi', (tree) => ((tree.names as JsonObject).hi = 'x')],
      ['names', (tree) => (tree.names = 'x')],
      ['esahaj.other', (tree) => ((tree.esahaj as JsonObject).other = 1)],
      ['esahaj', (tree) => (tree.esahaj = null)],
      ['uploads', (tree) => (tree.uploads = {})],
      ['previewChecklist', (tree) => (tree.previewChecklist = [])],
      ['rules.schemaVersion', (tree) => (rulesOf(tree).schemaVersion = 2)],
      ['rules.profileAreas', (tree) => (rulesOf(tree).profileAreas = [])],
      ['rules.age.bands', (tree) => ((rulesOf(tree).age as { bands: unknown[] }).bands = [])],
      ['rules.fee.other', (tree) => ((rulesOf(tree).fee as JsonObject).other = 1)],
      ['rules.names', (tree) => (rulesOf(tree).names = { en: 'x' })],
      // A key with a dot is not the path of 2 keys.
      ['rules.version', (tree) => (tree['rules.version'] = 'x')],
      // The names of the prototype.
      ['constructor', (tree) => Object.assign(tree, { constructor: 'x' })],
      ['toString', (tree) => Object.assign(tree, { toString: 'x' })],
    ];
    for (const [path, edit] of cases) {
      expect(configDiff(edit), path).toStrictEqual([path]);
    }
    expect(configDiff((tree) => delete tree.rules)).toStrictEqual(['rules']);
    const proto = draft.content.replace('{', '{"__proto__":{"posts":[]},');
    expect(changedOutsideEditor(r, { ...draft, content: proto })).toStrictEqual(['__proto__']);
  });

  it('at most 20 paths, and a text that is not a JSON object', () => {
    expect(
      configDiff((tree) => {
        for (let index = 0; index < 30; index += 1) {
          tree[`k${String(index)}`] = 1;
        }
      }),
    ).toHaveLength(20);
    for (const key of ['content', 'candidates', 'openPoints'] as const) {
      expect(changedOutsideEditor(r, { ...draft, [key]: '{' }), key).toStrictEqual(['']);
      expect(changedOutsideEditor({ ...r, [key]: '{' }, draft), key).toStrictEqual(['']);
    }
    for (const key of ['content', 'candidates'] as const) {
      expect(changedOutsideEditor({ ...r, [key]: '[]' }, { ...draft, [key]: '[]' })).toStrictEqual([
        '',
      ]);
    }
    // A very deep value does not stop the compare.
    const deep = `${'['.repeat(200_000)}${']'.repeat(200_000)}`;
    expect(
      changedOutsideEditor(r, {
        ...draft,
        content: draft.content.replace('{', `{"deep":${deep},`),
      }),
    ).toStrictEqual(['deep']);
  });
});

describe('a difference of the test candidates and of the open points', () => {
  it('TC-R1-108-92 (pure) (4) another input value', () => {
    expect(fileDiff((_, list) => (at(list, 3).values.category = 'X'))).toStrictEqual([
      'candidates[3].values.category',
    ]);
    expect(fileDiff((_, list) => delete at(list, 3).values.category)).toStrictEqual([
      'candidates[3].values.category',
    ]);
    expect(fileDiff((_, list) => (at(list, 3).values.other = null))).toStrictEqual([
      'candidates[3].values.other',
    ]);
  });

  it('TC-R1-108-114 (pure) (2) the open points', () => {
    const diff = (openPoints: string | null, source = r) =>
      changedOutsideEditor(source, { ...draft, openPoints });
    const text = r.openPoints ?? '';
    expect(diff(JSON.stringify(objectOf(text)))).toStrictEqual([]);
    expect(diff(null)).toStrictEqual(['openPoints']);
    expect(diff(text, { ...r, openPoints: null })).toStrictEqual(['openPoints']);
    expect(diff(null, { ...r, openPoints: null })).toStrictEqual([]);
    expect(
      diff(edited(text, (tree) => (at(tree.points as JsonObject[], 1).question = 'x'))),
    ).toStrictEqual(['openPoints.points[1].question']);
  });

  it('TC-R1-108-114 (pure) (3) (4) the list: a removed, a new and a moved candidate', () => {
    expect(fileDiff((_, list) => list.pop())).toStrictEqual(['candidates']);
    expect(fileDiff((_, list) => list.push(at(list, 0)))).toStrictEqual(['candidates']);
    expect(
      fileDiff((_, list) => {
        const [first, second] = [at(list, 0), at(list, 1)];
        list[0] = second;
        list[1] = first;
      }),
    ).toEqual(expect.arrayContaining(['candidates[0].id', 'candidates[1].id']));
    expect(fileDiff((_, list) => (list[0] = 5 as never))).toStrictEqual(['candidates[0]']);
    expect(fileDiff((tree) => (tree.candidates = {}))).toStrictEqual(['candidates']);
    expect(fileDiff((tree) => delete tree.candidates)).toStrictEqual(['candidates']);
  });

  it('TC-R1-108-114 (pure) (5) the note, legacy, the open point and the root keys', () => {
    const index = indexOf((entry) => 'legacy' in entry);
    const path = `candidates[${String(index)}]`;
    for (const key of ['note', 'legacy', 'openPoint']) {
      expect(
        fileDiff((_, list) => (at(list, index)[key] = null)),
        key,
      ).toStrictEqual([`${path}.${key}`]);
      expect(
        fileDiff((_, list) => Reflect.deleteProperty(at(list, index), key)),
        key,
      ).toStrictEqual([`${path}.${key}`]);
    }
    expect(fileDiff((_, list) => (at(list, 0).other = 1))).toStrictEqual(['candidates[0].other']);
    expect(fileDiff((tree) => (tree.gapFields = []))).toStrictEqual(['gapFields']);
    expect(fileDiff((tree) => delete tree.notConfigured)).toStrictEqual(['notConfigured']);
    expect(fileDiff((tree) => (tree.other = 1))).toStrictEqual(['other']);
    expect(fileDiff((tree) => (tree.formatVersion = 2))).toStrictEqual(['formatVersion']);
  });

  it('TC-R1-108-114 (pure) (6) the keys of the expected result', () => {
    expect(
      fileDiff((_, list) => {
        const { expected } = at(list, 0);
        expected.overall = 'eligible';
        expected.failedRules = [];
        expected.limits = null;
        expected.fee = { rowId: 'x', online: 1, esahaj: 2 };
      }),
    ).toStrictEqual([]);
    for (const key of ['overall', 'limits', 'failedRules', 'fee']) {
      expect(
        fileDiff((_, list) => Reflect.deleteProperty(at(list, 0).expected, key)),
        key,
      ).toStrictEqual([`candidates[0].expected.${key}`]);
    }
    expect(fileDiff((_, list) => (at(list, 0).expected.rules = []))).toStrictEqual([
      'candidates[0].expected.rules',
    ]);
    expect(fileDiff((_, list) => (at(list, 0).expected = null as never))).toStrictEqual([
      'candidates[0].expected',
    ]);
  });

  it('TC-R1-108-114 (pure) (6) the keys of the fee', () => {
    const plain = indexOf((entry) => 'rowId' in entry.expected.fee);
    const coded = indexOf((entry) => 'code' in entry.expected.fee);
    const off = {
      ...draft,
      content: edited(draft.content, (tree) => {
        (tree.esahaj as JsonObject).enabled = false;
        for (const row of rowsOf(tree)) {
          delete row.channels.esahaj;
        }
      }),
    };
    /** The fee keys that are a difference when the draft has this fee. */
    const feeDiff = (index: number, fee: unknown, from = draft) =>
      fileDiff((_, list) => (at(list, index).expected.fee = fee as JsonObject), r, from).map(
        (path) => path.replace(`candidates[${String(index)}].expected.fee`, ''),
      );
    const all = { rowId: 'x', online: 1, esahaj: 2 };
    expect(feeDiff(plain, { rowId: 'x', online: 1 })).toStrictEqual(['.esahaj']);
    expect(feeDiff(plain, { rowId: 'x', online: 1 }, off)).toStrictEqual([]);
    expect(feeDiff(plain, { online: 1, esahaj: 2 })).toStrictEqual(['.rowId']);
    expect(feeDiff(plain, { rowId: 'x' }, off)).toStrictEqual(['.online']);
    expect(feeDiff(plain, { ...all, other: 1 })).toStrictEqual(['.other']);
    expect(feeDiff(plain, null)).toStrictEqual(['']);
    // From amounts to a code and back: exactly the keys that the accept writes.
    expect(feeDiff(plain, { code: 'x', params: {} })).toStrictEqual([]);
    expect(feeDiff(plain, { code: 'x' })).toStrictEqual(['.params']);
    expect(feeDiff(plain, { code: 'x', params: {}, online: 1 })).toStrictEqual(['.online']);
    expect(feeDiff(coded, all)).toStrictEqual([]);
    expect(feeDiff(coded, { rowId: 'x', online: 1 }, off)).toStrictEqual([]);
    expect(feeDiff(coded, { online: 1 })).toStrictEqual(['.esahaj', '.rowId']);
    expect(feeDiff(coded, { code: 'x' })).toStrictEqual(['.params']);

    // The source has fewer keys: the accept can add an e-Sahaj amount and the parameters.
    const source = {
      ...r,
      candidates: edited(r.candidates, (tree) => {
        const list = tree.candidates as Entry[];
        at(list, plain).expected.fee = { online: 1 };
        at(list, coded).expected.fee = { code: 'x' };
      }),
    };
    const from = draftOf(source);
    const added = (index: number, fee: JsonObject) =>
      fileDiff((_, list) => (at(list, index).expected.fee = fee as never), source, from).length;
    expect(added(plain, { online: 1, esahaj: 2 })).toBe(0);
    expect(added(plain, all)).toBe(1);
    expect(added(coded, { code: 'x', params: {} })).toBe(0);
  });
});
