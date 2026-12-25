// The public facts of a drive and its state at a time (R1-97 D-1). Each key is made by name: a new
// key of the drive file does not become public by accident.
import { documentUploadRule } from '@prb/drives';
import type { DocumentUploadRule, DriveFacts, ImageUploadRule } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { windowOf } from '../window.js';
import { publicFeeOf } from './fee.js';
import type { PublicDrive, PublicDriveFacts, PublicEditDates, PublicWindow } from './types.js';

const WINDOW_ORDER: Record<PublicWindow, number> = { open: 0, upcoming: 1, closed: 2 };

export function editDatesOf(window: PublicEditDates): PublicEditDates {
  return {
    opensAt: window.opensAt,
    closesAt: window.closesAt,
    opensAtInstant: window.opensAtInstant,
    closesAtInstant: window.closesAtInstant,
  };
}

export function documentRuleOf(rule: DocumentUploadRule): DocumentUploadRule {
  return {
    contentTypes: [...rule.contentTypes].sort(),
    minBytes: rule.minBytes,
    maxBytes: rule.maxBytes,
  };
}

function imageRuleOf(rule: ImageUploadRule): ImageUploadRule {
  return { ...documentRuleOf(rule), widthPx: rule.widthPx, heightPx: rule.heightPx };
}

/**
 * Each different file rule of the documents, 1 time. The limits of a document win over the file's.
 * The order in the drive file does not change the list: equal rules give equal lists.
 */
function documentRulesOf(facts: DriveFacts, rules: Pick<RuleConfig, 'documents'>) {
  const found = new Set<string>();
  for (const document of rules.documents) {
    found.add(JSON.stringify(documentRuleOf(documentUploadRule(facts.uploads, document))));
  }
  return [...found].sort().map((key) => JSON.parse(key) as DocumentUploadRule);
}

/** `newVersionAt`: the live date of the version when it replaced an earlier one, else `null`. */
export function publicFactsOf(
  facts: DriveFacts,
  rules: Pick<RuleConfig, 'fee' | 'documents'>,
  newVersionAt: string | null,
): PublicDriveFacts {
  const edit = facts.editWindow;
  return {
    driveCode: facts.driveCode,
    names: { en: facts.names.en, bn: facts.names.bn },
    advertisementNo: facts.advertisementNo,
    opensAt: facts.opensAt,
    closesAt: facts.closesAt,
    opensAtInstant: facts.opensAtInstant,
    closesAtInstant: facts.closesAtInstant,
    fee: publicFeeOf(rules),
    // The rule `none` of editWindowStateOf: no edit window or no editable field.
    editWindow: edit === null || edit.fields.length === 0 ? null : editDatesOf(edit),
    uploads: {
      photo: imageRuleOf(facts.uploads.photo),
      signature: imageRuleOf(facts.uploads.signature),
      documents: documentRulesOf(facts, rules),
    },
    newVersionAt,
  };
}

/** The edit window with its state at a time; `null` when it is closed. */
function editWindowAt(dates: PublicEditDates | null, now: Date): PublicDrive['editWindow'] {
  if (dates === null) return null;
  const window = windowOf(dates, now);
  if (window === 'closed') return null;
  return { ...editDatesOf(dates), state: window === 'open' ? 'open' : 'not_open' };
}

/**
 * The drive at a time. `null`: the drive is closed and its edit window is closed or does not exist,
 * so it is not in the answer. A `PublicDrive` is also correct input: the state is made again.
 */
export function publicDriveAt(facts: PublicDriveFacts, now: Date): PublicDrive | null {
  const window = windowOf(facts, now);
  const editWindow = editWindowAt(facts.editWindow, now);
  if (window === 'closed' && editWindow === null) return null;
  return {
    driveCode: facts.driveCode,
    names: facts.names,
    advertisementNo: facts.advertisementNo,
    opensAt: facts.opensAt,
    closesAt: facts.closesAt,
    opensAtInstant: facts.opensAtInstant,
    closesAtInstant: facts.closesAtInstant,
    window,
    fee: facts.fee,
    editWindow,
    uploads: facts.uploads,
    newVersionAt: facts.newVersionAt,
  };
}

function compareDrives(left: PublicDrive, right: PublicDrive): number {
  return (
    WINDOW_ORDER[left.window] - WINDOW_ORDER[right.window] ||
    Date.parse(left.closesAtInstant) - Date.parse(right.closesAtInstant) ||
    Number(left.driveCode > right.driveCode) - Number(left.driveCode < right.driveCode)
  );
}

/** The `open`, then the `upcoming`, then the `closed` drives; then the last date, then the code. */
export function publicDrivesAt(facts: readonly PublicDriveFacts[], now: Date): PublicDrive[] {
  return facts
    .map((item) => publicDriveAt(item, now))
    .filter((drive) => drive !== null)
    .sort(compareDrives);
}
