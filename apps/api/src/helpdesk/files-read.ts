// The files of a candidate in the helpdesk detail (R1-25, planner decisions P5, P6, P8). Pure
// functions: the order and the labels of the checked files, the slot of a path and the form of a
// candidate ID. No object key, upload ID, checksum or link goes into an item.
import { PHOTO_LABEL, SIGNATURE_LABEL, parseSlot } from '@prb/application';
import type { FileRow } from '../application/file.store.js';

// The time limit of each read of a drive database (planner decision P7).
export const HELPDESK_DRIVE_TIMEOUT_MS = 5000;

// A version 1 to 8 UUID, also in capital letters (planner decision P5). The nil UUID does not
// match.
export const CANDIDATE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// A text of the characters of a slot that is not a slot (for example video): 404, not 400
// (pre-flight ruling F3: the slot rule is parseSlot; only another character gives 400).
const SLOT_CHARACTERS = /^[A-Za-z0-9_.]+$/;

export interface FileLabel {
  en: string;
  bn: string;
}

export interface FileItem {
  slot: string;
  label: FileLabel | null;
  contentType: string;
  sizeBytes: number;
  checkedAt: string | null; // ISO 8601
}

type SlotOf = 'photo' | 'signature' | { documentId: string };

// The place of a slot in the order: photo, signature, then the documents.
function rankOf(slot: SlotOf | null): number {
  if (slot === 'photo') return 0;
  if (slot === 'signature') return 1;
  return 2;
}

function labelOf(
  slot: SlotOf | null,
  documentLabels: ReadonlyMap<string, FileLabel>,
): FileLabel | null {
  if (slot === 'photo') return { ...PHOTO_LABEL };
  if (slot === 'signature') return { ...SIGNATURE_LABEL };
  if (slot === null) return null;
  const label = documentLabels.get(slot.documentId);
  return label === undefined ? null : { en: label.en, bn: label.bn };
}

// The items of the checked rows: photo, signature, then the documents by slot (code unit compare,
// no localeCompare). A document with no label in the published configuration: label null.
export function fileItemsOf(
  rows: readonly FileRow[],
  documentLabels: ReadonlyMap<string, FileLabel>,
): FileItem[] {
  const ranked = rows.map((row) => {
    const slot = parseSlot(row.slot);
    return { row, slot, rank: rankOf(slot) };
  });
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.row.slot === b.row.slot) return 0;
    return a.row.slot < b.row.slot ? -1 : 1;
  });
  return ranked.map(({ row, slot }) => ({
    slot: row.slot,
    label: labelOf(slot, documentLabels),
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    checkedAt: row.checkedAt?.toISOString() ?? null,
  }));
}

// The slot of a path (planner decision P6 with pre-flight ruling F3, the slot rule of parseSlot
// of @prb/application): photo, signature or a document; 'unknown' for another text of the
// characters A-Z, a-z, 0-9, _ and . (404 slot_not_found); null for each other text (400).
export function slotOfPath(slot: string): SlotOf | 'unknown' | null {
  const parsed = parseSlot(slot);
  if (parsed !== null) return parsed;
  return SLOT_CHARACTERS.test(slot) ? 'unknown' : null;
}

// True when a row is a document: only then does the detail read the labels of the drive.
export function hasDocument(rows: readonly FileRow[]): boolean {
  return rows.some((row) => {
    const slot = parseSlot(row.slot);
    return slot !== null && typeof slot === 'object';
  });
}
