// The changed results of the test candidates of a draft and their accept (R1-108). Pure: the caller
// gives the area codes. The check, the page, the accept, the send and the recorder use the same list.
import { DRIVE_LIMITS, encodeUtf8, loadDriveConfigText, runDrive } from '@prb/drives';
import type { AreaCodes, CandidateFee, CandidateResult, Json, RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import { treeOf } from './tree.js';

type Tree = Record<string, Json>;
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

function isTree(value: Json | undefined): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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
 * The entries of a result list with their 2 keys, and with the optional key only where the expected
 * list has an entry with the same first key and with the optional key.
 */
function listValue(
  expected: Json,
  actual: Json,
  [first, second, optional]: [string, string, string],
): Json {
  const wanted = (Array.isArray(expected) ? expected : []).filter(isTree);
  return (Array.isArray(actual) ? actual : []).filter(isTree).map((entry) => {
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
function newValue({ path, expected, actual }: Mismatch): Json {
  switch (path) {
    case 'rules':
      return listValue(expected, actual, ['ruleId', 'outcome', 'limits']);
    case 'fieldErrors':
      return listValue(expected, actual, ['path', 'code', 'params']);
    case 'fee':
      // The whole fee: `{ code, params }` or `{ rowId, online, esahaj }`, with no empty key.
      return Object.fromEntries(
        Object.entries(isTree(actual) ? actual : {}).filter(([, value]) => value !== null),
      );
    default:
      return actual;
  }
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
    const changes = found.get(mismatch.candidateId) ?? [];
    changes.push({ path: mismatch.path, old: mismatch.expected, new: newValue(mismatch) });
    found.set(mismatch.candidateId, changes);
  }
  return report.results.flatMap((result) => {
    const { id } = result;
    const entry = entries.get(id);
    const changes = found.get(id) ?? [];
    const lost = lostEsahaj(result, expectedFee(entry), sources.get(id), sourceOff);
    if (lost !== null) {
      changes.push(lost);
      changes.sort((a, b) => (a.path < b.path ? -1 : 1));
    }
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
