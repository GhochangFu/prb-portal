// The compare of a draft with its source version (R1-108; security review, finding 1): the recorder
// trusts no value of the API. Each permitted path is in this file, each other difference is found.
// Pure. The loader and the test candidates judge the permitted values. The values of `expected` are
// permitted: a value or an optional key that lost its test is an open change of `runDraft` (R8, R32).
import type { Json } from '@prb/drives';
import type { SourceTexts } from './results.js';
import { isTree, treeOf } from './tree.js';
import type { Tree } from './tree.js';
import { withUnreserved } from './unreserved.js';

const MAX_PATHS = 20;
/** The longest key of the input in a path. */
const MAX_KEY = 64;

/** The value can be different, absent or new. */
const ANY = 'any';
interface Node {
  /** The keys with an own rule. A key that is not here must be equal. */
  keys?: ReadonlyMap<string, Permit>;
  /** The rule of each entry of a list. The length and the order must be equal. */
  items?: Permit;
  /** An absent value counts as an empty object: the editor writes the object. */
  absentIsEmpty?: true;
  /** The draft can have no value. */
  removable?: true;
}
type Permit = typeof ANY | Node;

function keys(entries: Record<string, Permit>): ReadonlyMap<string, Permit> {
  return new Map(Object.entries(entries));
}

/** The paths that the editor writes (`applyBasicChange`, `applySeatMatrix`, `startTexts`). */
const CONFIG: Permit = {
  keys: keys({
    driveCode: ANY,
    version: ANY,
    names: { keys: keys({ en: ANY, bn: ANY }) },
    advertisementNo: ANY,
    opensAt: ANY,
    closesAt: ANY,
    ageReferenceDate: ANY,
    // `fields` and `categoryChanges` stay equal: the editor takes them from the source.
    editWindow: {
      keys: keys({ opensAt: ANY, closesAt: ANY, maxEdits: ANY }),
      absentIsEmpty: true,
      removable: true,
    },
    posts: ANY,
    seatMatrix: ANY,
    esahaj: { keys: keys({ enabled: ANY, chargePaise: ANY }), absentIsEmpty: true },
    rules: {
      keys: keys({
        version: ANY,
        age: { keys: keys({ referenceDate: ANY }) },
        fee: {
          keys: keys({
            rows: {
              items: {
                keys: keys({
                  applicationFee: ANY,
                  processingCharge: ANY,
                  channels: { keys: keys({ esahaj: ANY }), absentIsEmpty: true },
                }),
              },
            },
          }),
        },
      }),
    },
  }),
};

/** The candidate file. `candidates` has its own compare. */
const CANDIDATE_FILE: Permit = {
  keys: keys({ driveCode: ANY, version: ANY, candidates: ANY }),
};
/** 1 candidate. `expected` has its own compare. */
const CANDIDATE: Permit = { keys: keys({ expected: ANY }) };

const AMOUNT_KEYS = ['rowId', 'online', 'esahaj'];
const CODE_KEYS = ['code', 'params'];

/** The own value of a key, never a value of the prototype. */
function valueAt(tree: Tree, key: string): Json | undefined {
  return Object.hasOwn(tree, key) ? tree[key] : undefined;
}

function keysOf(...trees: Tree[]): string[] {
  return [...new Set(trees.flatMap((tree) => Object.keys(tree)))].sort();
}

/** The path of a key. A key that is too long gives the path of its parent. */
function childPath(path: string, key: string): string {
  if (key.length > MAX_KEY) {
    return path;
  }
  return path === '' ? key : `${path}.${key}`;
}

/**
 * Adds the path of each difference that `permit` does not name. It goes down only where the 2 sides
 * have the same form, so the depth is never more than that of the source.
 */
function compare(
  source: Json | undefined,
  draft: Json | undefined,
  path: string,
  permit: Permit | undefined,
  found: string[],
): void {
  if (permit === ANY || found.length >= MAX_PATHS) {
    return;
  }
  if (permit?.removable === true && draft === undefined) {
    return;
  }
  const empty: Tree | undefined = permit?.absentIsEmpty === true ? {} : undefined;
  const left = source === undefined ? empty : source;
  const right = draft === undefined ? empty : draft;
  if (isTree(left) && isTree(right)) {
    for (const key of keysOf(left, right)) {
      const [before, after] = [valueAt(left, key), valueAt(right, key)];
      compare(before, after, childPath(path, key), permit?.keys?.get(key), found);
    }
  } else if (Array.isArray(left) && Array.isArray(right) && left.length === right.length) {
    left.forEach((entry, index) => {
      compare(entry, right[index], `${path}[${String(index)}]`, permit?.items, found);
    });
  } else if (left !== right) {
    found.push(path);
  }
}

/** The keys that the fee of a draft must have and can have, as the accept writes them. */
function feeKeys(source: Tree, draft: Tree, esahajOff: boolean): [string[], string[]] {
  const hasCode = Object.hasOwn(draft, 'code');
  const form = hasCode ? CODE_KEYS : AMOUNT_KEYS;
  const sameForm = hasCode === Object.hasOwn(source, 'code');
  // Another form: the accept wrote the whole fee. The same form: it adds 1 key at most.
  const before = sameForm ? Object.keys(source) : form;
  const added = hasCode ? 'params' : 'esahaj';
  const needed = before.filter((key) => hasCode || key !== 'esahaj' || !esahajOff);
  return [needed, [...before, added]];
}

/** The expected result: the same keys, and in `fee` only the keys that an accept can change. */
function compareExpected(
  source: Json | undefined,
  draft: Json | undefined,
  path: string,
  esahajOff: boolean,
  found: string[],
): void {
  if (!isTree(source) || !isTree(draft)) {
    compare(source, draft, path, undefined, found);
    return;
  }
  for (const key of keysOf(source, draft)) {
    if (Object.hasOwn(source, key) !== Object.hasOwn(draft, key)) {
      found.push(childPath(path, key));
    }
  }
  const [before, after] = [valueAt(source, 'fee'), valueAt(draft, 'fee')];
  if (before === undefined || after === undefined) {
    return;
  }
  const at = childPath(path, 'fee');
  if (!isTree(before) || !isTree(after)) {
    compare(before, after, at, undefined, found);
    return;
  }
  const [needed, permitted] = feeKeys(before, after, esahajOff);
  for (const key of keysOf(before, after, Object.fromEntries(needed.map((name) => [name, null])))) {
    const wrong = Object.hasOwn(after, key) ? !permitted.includes(key) : needed.includes(key);
    if (wrong) {
      found.push(childPath(at, key));
    }
  }
}

/** The candidate files: the same candidates in the same order. */
function compareCandidates(source: Tree, draft: Tree, esahajOff: boolean, found: string[]): void {
  compare(source, draft, '', CANDIDATE_FILE, found);
  const [before, after] = [valueAt(source, 'candidates'), valueAt(draft, 'candidates')];
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) {
    found.push('candidates');
    return;
  }
  before.forEach((entry, index) => {
    if (found.length >= MAX_PATHS) {
      return;
    }
    const path = `candidates[${String(index)}]`;
    const other = after[index];
    compare(entry, other, path, CANDIDATE, found);
    if (isTree(entry) && isTree(other)) {
      const expected = [valueAt(entry, 'expected'), valueAt(other, 'expected')] as const;
      compareExpected(...expected, `${path}.expected`, esahajOff, found);
    }
  });
}

/** The value of an open point text (`undefined`: no list), or `null` when it is not JSON. */
function pointsOf(text: string | null): { value: Json | undefined } | null {
  try {
    return { value: text === null ? undefined : (JSON.parse(text) as Json) };
  } catch {
    return null;
  }
}

/**
 * The paths that are different between a draft and its source version and that the editor cannot
 * write, 20 at most. An empty list: only editor changes. `['']`: a text is not JSON (or not an
 * object, for the configuration and the candidate file). A repeated key is not found here: the last
 * value counts, and the loader refuses the text.
 */
export function changedOutsideEditor(source: SourceTexts, draft: SourceTexts): string[] {
  const config = [treeOf(source.content), treeOf(draft.content)] as const;
  const candidates = [treeOf(source.candidates), treeOf(draft.candidates)] as const;
  const points = [pointsOf(source.openPoints), pointsOf(draft.openPoints)] as const;
  if (
    config[0] === null ||
    config[1] === null ||
    candidates[0] === null ||
    candidates[1] === null ||
    points[0] === null ||
    points[1] === null
  ) {
    return [''];
  }
  let found: string[] = [];
  compare(config[0], config[1], '', CONFIG, found);
  if (found.length > 0) {
    // R1-149: the start of a draft gives the category UR its new name. A draft from before R1-149 is
    // equal to the source itself; a mix of the 2 is a difference.
    found = [];
    compare(withUnreserved(config[0]), config[1], '', CONFIG, found);
  }
  const esahaj = valueAt(config[1], 'esahaj');
  const esahajOff = isTree(esahaj) && valueAt(esahaj, 'enabled') === false;
  compareCandidates(candidates[0], candidates[1], esahajOff, found);
  compare(points[0].value, points[1].value, 'openPoints', undefined, found);
  return found.slice(0, MAX_PATHS);
}
