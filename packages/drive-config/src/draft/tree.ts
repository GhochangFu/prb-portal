// The changes and the views of the configuration tree of a draft (R1-108). Pure. A change edits the
// raw JSON tree: a text made from the loaded facts has added defaults, and so another content hash.
import { canonicalText, loadDriveConfigText } from '@prb/drives';
import type { Json } from '@prb/drives';
import type { LabelText } from '../publish/labels.js';
import { seatMatrixView } from '../publish/seat-matrix-view.js';
import type { BasicChange, DraftBasic, DraftOtherParts } from './types.js';
import { withUnreserved } from './unreserved.js';

export type Tree = Record<string, Json>;
type PostRow = Extract<BasicChange, { part: 'posts' }>['posts'][number];
type FeesChange = Extract<BasicChange, { part: 'fees' }>;

export function isTree(value: Json | undefined): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The JSON object of a text, or `null`. Never throws. */
export function treeOf(text: string): Tree | null {
  try {
    const value = JSON.parse(text) as Json;
    return isTree(value) ? value : null;
  } catch {
    return null;
  }
}

function startTree(text: string): Tree {
  const tree = treeOf(text);
  if (tree === null) {
    throw new Error('draft: the text is not a JSON object');
  }
  return tree;
}

/** The own value of a key: a code of a kind can be a name of the prototype. */
function valueAt(tree: Tree, key: string): Json | undefined {
  return Object.hasOwn(tree, key) ? tree[key] : undefined;
}

/** The object at a key, or an empty object that is not in the tree. */
export function objectAt(tree: Tree, key: string): Tree {
  const value = valueAt(tree, key);
  return isTree(value) ? value : {};
}

/** The list at a key. An entry that is not an object is an empty object, so each index stays. */
export function listAt(tree: Tree, key: string): Tree[] {
  const value = valueAt(tree, key);
  return Array.isArray(value) ? value.map((entry) => (isTree(entry) ? entry : {})) : [];
}

export function textAt(tree: Tree, key: string): string {
  const value = valueAt(tree, key);
  return typeof value === 'string' ? value : '';
}

export function numberAt(tree: Tree, key: string): number | null {
  const value = valueAt(tree, key);
  return typeof value === 'number' ? value : null;
}

function labelAt(tree: Tree, key: string): LabelText {
  const label = objectAt(tree, key);
  return { en: textAt(label, 'en'), bn: textAt(label, 'bn') };
}

/** A name as the loader accepts it: no outer space, and NFC. */
export function nameText(value: string): string {
  return value.trim().normalize('NFC');
}

/**
 * The 2 texts of a draft with a drive code and a version: also `rules.version`, and the candidate
 * file. The candidate text keeps each note and has the format of the file on disk. Throws when a
 * text is not a JSON object (the texts of a version and of a draft always are).
 */
export function withVersion(
  texts: { config: string; candidates: string },
  target: { driveCode: string; version: number },
): { config: string; candidates: string } {
  const { driveCode, version } = target;
  const config = startTree(texts.config);
  config.driveCode = driveCode;
  config.version = version;
  if (isTree(config.rules)) {
    config.rules.version = `${driveCode}.v${String(version)}`;
  }
  const candidates = startTree(texts.candidates);
  candidates.driveCode = driveCode;
  candidates.version = version;
  return {
    config: canonicalText(config),
    candidates: `${JSON.stringify(candidates, null, 2)}\n`,
  };
}

/**
 * The texts of a new draft: the source with the drive code and the version of the target, and with
 * the name "Unreserved (UR)" of the category (R1-149).
 */
export function startTexts(
  source: { content: string; candidates: string },
  target: { driveCode: string; version: number },
): { config: string; candidates: string } {
  const config = canonicalText(withUnreserved(startTree(source.content)));
  return withVersion({ config, candidates: source.candidates }, target);
}

function changeEditWindow(
  tree: Tree,
  editWindow: Extract<BasicChange, { part: 'editWindow' }>['editWindow'],
  sourceContent: string,
): void {
  if (editWindow === null) {
    delete tree.editWindow;
    return;
  }
  let window = tree.editWindow;
  if (!isTree(window)) {
    // A new window gets the parts that the editor does not show from the source version (P12).
    window = {};
    const source = objectAt(treeOf(sourceContent) ?? {}, 'editWindow');
    for (const key of ['fields', 'categoryChanges']) {
      const value = source[key];
      if (value !== undefined) {
        window[key] = value;
      }
    }
    tree.editWindow = window;
  }
  window.opensAt = editWindow.opensAt;
  window.closesAt = editWindow.closesAt;
  window.maxEdits = editWindow.maxEdits;
}

/** True when each `from` is the index of a stored post and is there 1 time at most. */
function validIndexes(rows: readonly PostRow[], stored: number): boolean {
  const indexes = rows.flatMap((row) => (row.from === null ? [] : [row.from]));
  return (
    new Set(indexes).size === indexes.length &&
    indexes.every((index) => Number.isInteger(index) && index >= 0 && index < stored)
  );
}

/**
 * The entries of the seat matrix after a posts change (P7). `codes`: the old code of each stored
 * post. An entry follows its post only when 1 stored post has its code, 1 new row has the new code
 * and no entry that stays has the new code: so 2 posts with the same code by mistake do not merge
 * their seats. An entry of no stored post stays.
 */
function matrixEntries(
  entries: readonly Json[],
  codes: readonly (Json | undefined)[],
  rows: readonly PostRow[],
): Json[] {
  const newCodes = rows.map((row) => row.code.trim());
  const kept = entries.flatMap((entry): { entry: Json; to: string | null }[] => {
    if (!isTree(entry) || typeof entry.post !== 'string') {
      return [{ entry, to: null }];
    }
    const indexes = codes.flatMap((code, index) => (code === entry.post ? [index] : []));
    if (indexes.length === 0) {
      return [{ entry, to: null }];
    }
    const row = rows.find(({ from }) => from !== null && indexes.includes(from));
    if (row === undefined) {
      return [];
    }
    const code = row.code.trim();
    const moves = indexes.length === 1 && newCodes.filter((other) => other === code).length === 1;
    return [{ entry, to: moves ? code : null }];
  });
  // An entry that stays can stop another one, and that one can stop the next.
  for (;;) {
    const stay = kept.flatMap(({ entry, to }) =>
      to === null && isTree(entry) ? [entry.post] : [],
    );
    const stopped = kept.filter(({ to }) => to !== null && stay.includes(to));
    if (stopped.length === 0) {
      return kept.map(({ entry, to }) =>
        to !== null && isTree(entry) ? { ...entry, post: to } : entry,
      );
    }
    for (const move of stopped) {
      move.to = null;
    }
  }
}

function changePosts(tree: Tree, rows: readonly PostRow[]): boolean {
  const stored = listAt(tree, 'posts');
  if (!validIndexes(rows, stored.length)) {
    return false;
  }
  if (rows.length === 0) {
    delete tree.posts;
    delete tree.seatMatrix;
    return true;
  }
  const matrix = tree.seatMatrix;
  if (isTree(matrix) && Array.isArray(matrix.posts)) {
    const codes = stored.map((post) => post.code);
    matrix.posts = matrixEntries(matrix.posts, codes, rows);
  }
  tree.posts = rows.map((row) => ({
    code: row.code.trim(),
    names: { en: nameText(row.nameEn), bn: nameText(row.nameBn) },
    total: row.total,
  }));
  return true;
}

function changeFees(tree: Tree, change: FeesChange): boolean {
  const stored = listAt(objectAt(objectAt(tree, 'rules'), 'fee'), 'rows');
  if (
    stored.length !== change.rows.length ||
    change.rows.some((row, index) => stored[index]?.id !== row.id)
  ) {
    return false;
  }
  const { enabled, chargePaise } = change.esahaj;
  change.rows.forEach((row, index) => {
    const target = stored[index];
    if (target === undefined) {
      return;
    }
    target.applicationFee = row.applicationFee;
    target.processingCharge = row.processingCharge;
    // The loader wants the charge in each row, or in no row.
    const channels = objectAt(target, 'channels');
    if (enabled) {
      channels.esahaj = chargePaise;
    } else {
      delete channels.esahaj;
    }
    target.channels = channels;
  });
  tree.esahaj = { ...objectAt(tree, 'esahaj'), enabled, chargePaise };
  return true;
}

/** Writes 1 change into the tree. `false`: the change does not fit the tree. */
function changeTree(tree: Tree, change: BasicChange, sourceContent: string): boolean {
  switch (change.part) {
    case 'names':
      tree.names = {
        ...objectAt(tree, 'names'),
        en: nameText(change.nameEn),
        bn: nameText(change.nameBn),
      };
      tree.advertisementNo = change.advertisementNo.trim();
      return true;
    case 'dates': {
      tree.opensAt = change.opensAt;
      tree.closesAt = change.closesAt;
      tree.ageReferenceDate = change.ageReferenceDate;
      const { age } = objectAt(tree, 'rules');
      if (isTree(age)) {
        age.referenceDate = change.ageReferenceDate;
      }
      return true;
    }
    case 'editWindow':
      changeEditWindow(tree, change.editWindow, sourceContent);
      return true;
    case 'posts':
      return changePosts(tree, change.posts);
    case 'fees':
      return changeFees(tree, change);
  }
}

/**
 * The canonical text of the draft after 1 change. Only the named keys change. `sourceContent`: the
 * content of the source version (for a new edit window).
 */
export function applyBasicChange(
  config: string,
  change: BasicChange,
  sourceContent: string,
): { ok: true; config: string } | { ok: false; code: 'config_draft_invalid' } {
  const tree = treeOf(config);
  if (tree === null || !changeTree(tree, change, sourceContent)) {
    return { ok: false, code: 'config_draft_invalid' };
  }
  return { ok: true, config: canonicalText(tree) };
}

/** The basic data of a draft. Never throws, also for a draft that the loader refuses. */
export function draftBasic(config: string): DraftBasic {
  const tree = treeOf(config) ?? {};
  const { editWindow } = tree;
  const matrix = objectAt(tree, 'seatMatrix');
  const esahaj = objectAt(tree, 'esahaj');
  return {
    names: labelAt(tree, 'names'),
    advertisementNo: textAt(tree, 'advertisementNo'),
    opensAt: textAt(tree, 'opensAt'),
    closesAt: textAt(tree, 'closesAt'),
    ageReferenceDate: textAt(tree, 'ageReferenceDate'),
    editWindow: isTree(editWindow)
      ? {
          opensAt: textAt(editWindow, 'opensAt'),
          closesAt: textAt(editWindow, 'closesAt'),
          maxEdits: numberAt(editWindow, 'maxEdits'),
          fieldCount: listAt(editWindow, 'fields').length,
        }
      : null,
    posts: listAt(tree, 'posts').map((post) => {
      const names = labelAt(post, 'names');
      return {
        code: textAt(post, 'code'),
        nameEn: names.en,
        nameBn: names.bn,
        total: numberAt(post, 'total'),
      };
    }),
    seatMatrixPosts: Array.isArray(matrix.posts)
      ? listAt(matrix, 'posts').map((entry) => textAt(entry, 'post'))
      : null,
    esahaj: { enabled: esahaj.enabled === true, chargePaise: numberAt(esahaj, 'chargePaise') },
    feeRows: listAt(objectAt(objectAt(tree, 'rules'), 'fee'), 'rows').map((row) => ({
      id: textAt(row, 'id'),
      applicationFee: numberAt(row, 'applicationFee'),
      processingCharge: numberAt(row, 'processingCharge'),
      hasRule: row.when !== undefined,
    })),
  };
}

function matrixOf(
  tree: Tree,
  config: string,
): Pick<DraftOtherParts, 'seatMatrix' | 'seatMatrixState'> {
  if (tree.seatMatrix === undefined) {
    return { seatMatrix: null, seatMatrixState: 'none' };
  }
  // The totals need checked facts.
  const loaded = loadDriveConfigText(config);
  const seatMatrix = loaded.ok ? seatMatrixView(loaded) : null;
  return { seatMatrix, seatMatrixState: seatMatrix === null ? 'hidden_by_errors' : 'shown' };
}

/** The read only parts of a draft. Never throws, also for a draft that the loader refuses. */
export function draftOtherParts(config: string): DraftOtherParts {
  const tree = treeOf(config) ?? {};
  const rules = objectAt(tree, 'rules');
  const form = objectAt(rules, 'form');
  return {
    ageBands: listAt(objectAt(rules, 'age'), 'bands').map((band) => ({
      id: textAt(band, 'id'),
      minYears: numberAt(band, 'minYears'),
      maxYears: numberAt(band, 'maxYears'),
      hasCondition: band.when !== undefined,
    })),
    eligibilityRules: listAt(objectAt(rules, 'eligibility'), 'rules').map((rule) => ({
      id: textAt(rule, 'id'),
      hasCondition: rule.when !== undefined,
    })),
    sections: listAt(form, 'sections').map((section) => ({
      id: textAt(section, 'id'),
      title: labelAt(section, 'title'),
    })),
    fields: listAt(form, 'fields').map((field) => ({
      id: textAt(field, 'id'),
      section: textAt(field, 'section'),
      type: textAt(field, 'type'),
      required: field.required === true,
      label: labelAt(field, 'label'),
      ...(field.notFuture === true ? { notFuture: true as const } : {}),
    })),
    documents: listAt(rules, 'documents').map((document) => ({
      id: textAt(document, 'id'),
      label: labelAt(document, 'label'),
      ...(document.caption === undefined ? {} : { caption: labelAt(document, 'caption') }),
      ...(document.note === undefined ? {} : { note: labelAt(objectAt(document, 'note'), 'text') }),
      ...(Array.isArray(document.details)
        ? { details: document.details.filter((id) => typeof id === 'string') }
        : {}),
    })),
    declarations: listAt(objectAt(tree, 'declaration'), 'items').map((item) => ({
      id: textAt(item, 'id'),
      en: textAt(item, 'en'),
      bn: textAt(item, 'bn'),
    })),
    ...matrixOf(tree, config),
  };
}
