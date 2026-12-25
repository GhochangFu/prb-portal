// The changed results of the test candidates of a draft and their accept (R1-108). Pure: the caller
// gives the area codes. The check, the page, the accept, the send and the recorder use the same list.
import { DRIVE_LIMITS, encodeUtf8, loadDriveConfigText, runDrive } from '@prb/drives';
import type { AreaCodes, CandidateFee, CandidateResult, Json, RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import { isTree, treeOf } from './tree.js';
import type { Tree } from './tree.js';

type Mismatch = RunnerReport['mismatches'][number];

export interface ResultChange {
  path: string;
  old: Json | null;
  new: Json | null;
}

export interface ChangedCandidate {
  id: string;
  note: string;
  changes: ResultChange[];
}

export interface ChangedResults {
  /** null: a loader error, a file error or a gap; nothing can be accepted. */
  changed: ChangedCandidate[] | null;
  total: number;
  gaps: number;
}

/** The 3 texts of a version or of a draft. */
export interface SourceTexts {
  content: string;
  candidates: string;
  openPoints: string | null;
}

export interface CheckInput {
  driveCode: string;
  version: number;
  config: string;
  candidates: string;
  openPoints: string | null;
  areaCodes: AreaCodes;
  source: SourceTexts;
}

/** 1 run of the loader and of the test candidates. `errors`: the loader refuses the configuration. */
export type DraftRun =
  | { ok: false; errors: RuleError[] }
  | { ok: true; report: RunnerReport; changed: ChangedCandidate[] | null };

/** The candidate entries of a text by their ID. The entries are parts of `root`. */
function entriesById(root: Tree | null): Map<string, Tree> {
  const list = root?.candidates;
  const entries = Array.isArray(list) ? list.filter(isTree) : [];
  return new Map(
    entries.flatMap((entry) => (typeof entry.id === 'string' ? [[entry.id, entry]] : [])),
  );
}

/** The expected fee of a candidate entry, or an empty object. */
function expectedFee(entry: Tree | undefined): Tree {
  const expected = entry?.expected;
  const fee = isTree(expected) ? expected.fee : undefined;
  return isTree(fee) ? fee : {};
}

/**
 * The 2 lists of an expected result and the keys of an entry. The runner tests the third key only
 * where the expected entry has it.
 */
const LIST_KEYS = {
  fieldErrors: ['path', 'code', 'params'],
  rules: ['ruleId', 'outcome', 'limits'],
} as const;
type ListPath = keyof typeof LIST_KEYS;

function isListPath(path: string): path is ListPath {
  return Object.hasOwn(LIST_KEYS, path);
}

/** The entries of a list, or no entry. */
function listOf(value: Json | undefined): Tree[] {
  return (Array.isArray(value) ? value : []).filter(isTree);
}

/** The list of an expected result in a candidate entry. */
function expectedList(entry: Tree | undefined, path: ListPath): Tree[] {
  const expected = entry?.expected;
  return listOf(isTree(expected) ? expected[path] : undefined);
}

/**
 * The entries of a result list with their 2 keys, and with the optional key only where an entry of
 * `wanted` (the expected list of the draft and of the source) has the same first key and the
 * optional key.
 */
function listValue(path: ListPath, wanted: Tree[], actual: Json): Tree[] {
  const [first, second, optional] = LIST_KEYS[path];
  return listOf(actual).map((entry) => {
    const value: Tree = { [first]: entry[first] ?? null, [second]: entry[second] ?? null };
    const extra = entry[optional];
    const tested = wanted.some(
      (want) => want[first] === entry[first] && Object.hasOwn(want, optional),
    );
    if (tested && extra !== undefined) {
      value[optional] = extra;
    }
    return value;
  });
}

/** The value that an accept writes for a difference of the runner. */
function newValue({ path, expected, actual }: Mismatch, source: Tree | undefined): Json {
  if (isListPath(path)) {
    return listValue(path, [...listOf(expected), ...expectedList(source, path)], actual);
  }
  if (path === 'fee') {
    // The whole fee: `{ code, params }` or `{ rowId, online, esahaj }`, with no empty key.
    return Object.fromEntries(
      Object.entries(isTree(actual) ? actual : {}).filter(([, value]) => value !== null),
    );
  }
  return actual;
}

/**
 * Rule R32: the limits of a rule or the parameters of a field error that the source tests and the
 * draft does not test. The runner gives no difference for an absent key. A key that the result does
 * not have is not lost: an accept cannot write it.
 */
function lostListKey(
  path: ListPath,
  result: CandidateResult,
  entry: Tree | undefined,
  source: Tree | undefined,
): ResultChange | null {
  const [first, , optional] = LIST_KEYS[path];
  const draft = expectedList(entry, path);
  const before = expectedList(source, path);
  const full = listValue(path, [...draft, ...before], result[path] as unknown as Json);
  const count = (list: Tree[], key: Json | undefined): number =>
    list.filter((item) => item[first] === key && Object.hasOwn(item, optional)).length;
  // The source can test the key of only 1 of 2 entries with the same first key.
  const lost = full.some(({ [first]: key }) => {
    return count(draft, key) < Math.min(count(before, key), count(full, key));
  });
  return lost ? { path, old: draft, new: full } : null;
}

function esahajOf(fee: CandidateFee): number | undefined {
  return 'rowId' in fee ? fee.esahaj : undefined;
}

/**
 * Rule R8: an e-Sahaj amount that has no test because an accept wrote the fee while e-Sahaj was
 * off. The source version shows it: it tests the amount, or it could not test it.
 */
function lostEsahaj(
  result: CandidateResult,
  expected: Tree,
  source: Tree | undefined,
  sourceOff: boolean,
): ResultChange | null {
  const amount = esahajOf(result.fee);
  if (
    amount === undefined ||
    source === undefined ||
    Object.hasOwn(expected, 'code') ||
    Object.hasOwn(expected, 'esahaj')
  ) {
    return null;
  }
  const before = expectedFee(source);
  if (typeof before.esahaj === 'number') {
    return { path: 'fee.esahaj', old: before.esahaj, new: amount };
  }
  // With a fee code in the source, only an accept can have written the amounts.
  return sourceOff || Object.hasOwn(before, 'code')
    ? { path: 'fee.esahaj', old: null, new: amount }
    : null;
}

/** The changes of a report whose files are valid, in the order of the candidate file. */
function changesOf(input: CheckInput, report: RunnerReport): ChangedCandidate[] {
  const entries = entriesById(treeOf(input.candidates));
  const sources = entriesById(treeOf(input.source.candidates));
  const sourceEsahaj = treeOf(input.source.content)?.esahaj;
  const sourceOff = isTree(sourceEsahaj) && sourceEsahaj.enabled === false;
  const found = new Map<string, ResultChange[]>();
  for (const mismatch of report.mismatches) {
    const { candidateId, path, expected } = mismatch;
    const changes = found.get(candidateId) ?? [];
    changes.push({ path, old: expected, new: newValue(mismatch, sources.get(candidateId)) });
    found.set(candidateId, changes);
  }
  return report.results.flatMap((result) => {
    const { id } = result;
    const entry = entries.get(id);
    const source = sources.get(id);
    const differences = found.get(id) ?? [];
    const lost = [
      lostEsahaj(result, expectedFee(entry), source, sourceOff),
      // A list with a difference already has a new value with each key.
      ...(['fieldErrors', 'rules'] as const)
        .filter((path) => !differences.some((change) => change.path === path))
        .map((path) => lostListKey(path, result, entry, source)),
    ].filter((change) => change !== null);
    const changes = [...differences, ...lost].sort((a, b) => (a.path < b.path ? -1 : 1));
    const note = typeof entry?.note === 'string' ? entry.note : '';
    return changes.length === 0 ? [] : [{ id, note, changes }];
  });
}

/** Runs the loader with the layout check and the area codes, then the test candidates, 1 time. */
export function runDraft(input: CheckInput): DraftRun {
  const { areaCodes } = input;
  // The runner has no layout check, and `record` has one.
  const loaded = loadDriveConfigText(input.config, { layoutCheck: true, areaCodes });
  if (!loaded.ok) {
    return { ok: false, errors: loaded.errors };
  }
  const report = runDrive({
    configPath: `${input.driveCode}/v${String(input.version)}.json`,
    config: encodeUtf8(input.config),
    candidates: encodeUtf8(input.candidates),
    openPoints: input.openPoints === null ? null : encodeUtf8(input.openPoints),
    areaCodes,
  });
  const usable =
    (report.status === 'passed' || report.status === 'failed') && report.gaps.length === 0;
  return { ok: true, report, changed: usable ? changesOf(input, report) : null };
}

/** The test candidates whose result is not the expected one, each with the old and the new value. */
export function changedResults(input: CheckInput): ChangedResults {
  const run = runDraft(input);
  return run.ok
    ? { changed: run.changed, total: run.report.total, gaps: run.report.gaps.length }
    : { changed: null, total: 0, gaps: 0 };
}

/** Writes 1 change into the expected result of an entry. */
function writeChange(entry: Tree | undefined, change: ResultChange): void {
  const expected = entry?.expected;
  if (!isTree(expected)) {
    throw new Error('draft: a changed candidate has no expected result');
  }
  if (!change.path.startsWith('fee.')) {
    expected[change.path] = change.new;
    return;
  }
  const fee = expectedFee(entry);
  if (change.path === 'fee.esahaj' && change.new === null) {
    // The file has no empty amount: with e-Sahaj off the key is absent.
    delete fee.esahaj;
  } else {
    fee[change.path.slice('fee.'.length)] = change.new;
  }
}

/**
 * The candidate text after the accept of all changes of the given candidates. Only the changed keys
 * are new. The text can be longer than the limit of the table: the caller checks the size.
 */
export function acceptedCandidates(
  input: CheckInput,
  ids: readonly string[],
):
  | { ok: true; candidates: string; accepted: ChangedCandidate[] }
  | { ok: false; code: 'config_draft_not_acceptable' | 'config_draft_result_unknown' } {
  const { changed } = changedResults(input);
  if (changed === null) {
    return { ok: false, code: 'config_draft_not_acceptable' };
  }
  const wanted = new Set(ids);
  const accepted = changed.filter(({ id }) => wanted.has(id));
  // Also an empty list and an ID 2 times: a person accepts only what the page shows.
  if (ids.length === 0 || accepted.length !== ids.length) {
    return { ok: false, code: 'config_draft_result_unknown' };
  }
  const root = treeOf(input.candidates);
  const entries = entriesById(root);
  for (const { id, changes } of accepted) {
    for (const change of changes) {
      writeChange(entries.get(id), change);
    }
  }
  const candidates = `${JSON.stringify(root, null, 2)}\n`;
  // The runner refuses a file above the limit, so only a file below it is run again.
  if (
    encodeUtf8(candidates).length <= DRIVE_LIMITS.candidateBytes &&
    changedResults({ ...input, candidates }).changed === null
  ) {
    throw new Error('draft: the accepted candidate file is not valid');
  }
  return { ok: true, candidates, accepted };
}
