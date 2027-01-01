// The upload slots of a draft. The slots follow the saved values: a document is a slot when the
// engine lists it in `requiredDocuments`.
import { documentUploadRule, evaluateCandidate } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import type { DraftDocument, SlotLimits, UploadSlot } from './view-types.js';

export const PHOTO_LABEL = { en: 'Photograph', bn: 'ছবি' } as const;
export const SIGNATURE_LABEL = { en: 'Signature', bn: 'স্বাক্ষর' } as const;

/** The ID of the engine run of the slots. */
const RUN_ID = 'draft';
const DOCUMENT_PREFIX = 'document.';
/** The ID of a document follows `otherId` of @prb/rules (P3). */
const DOCUMENT_ID = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

type DocumentConfig = RuleConfig['documents'][number];

/** The limits of a document: a new copy. */
function documentLimitsOf(facts: DriveFacts, document: DocumentConfig): SlotLimits {
  const limits = documentUploadRule(facts.uploads, document);
  return { ...limits, contentTypes: [...limits.contentTypes], widthPx: null, heightPx: null };
}

/** The IDs of the documents that the values require now (the engine). */
function requiredDocumentsOf(
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): Set<string> {
  return new Set(evaluateCandidate(rules, RUN_ID, values).requiredDocuments);
}

/** The IDs of the documents whose note shows for the values (R1-169): the engine reads `note.when`. */
function notedDocumentsOf(
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): Set<string> {
  const documents = rules.documents.flatMap(({ id, label, note }) =>
    note === undefined ? [] : [{ id, label, requiredIf: note.when }],
  );
  return documents.length === 0 ? new Set() : requiredDocumentsOf({ ...rules, documents }, values);
}

/** photo, signature, then the required documents in configuration order. */
export function uploadSlotsOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): UploadSlot[] {
  const { photo, signature } = facts.uploads;
  const required = requiredDocumentsOf(rules, values);
  const documents = rules.documents
    .filter((document) => required.has(document.id))
    .map((document): UploadSlot => ({
      slot: `${DOCUMENT_PREFIX}${document.id}`,
      kind: 'document',
      label: { en: document.label.en, bn: document.label.bn },
      limits: documentLimitsOf(facts, document),
    }));
  return [
    {
      slot: 'photo',
      kind: 'photo',
      label: { ...PHOTO_LABEL },
      limits: { ...photo, contentTypes: [...photo.contentTypes] },
    },
    {
      slot: 'signature',
      kind: 'signature',
      label: { ...SIGNATURE_LABEL },
      limits: { ...signature, contentTypes: [...signature.contentTypes] },
    },
    ...documents,
  ];
}

/** Each document of rules.documents in order; `needed` from requiredDocuments of the engine. */
export function documentRowsOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): DraftDocument[] {
  const required = requiredDocumentsOf(rules, values);
  const noted = notedDocumentsOf(rules, values);
  return rules.documents.map((document) => ({
    slot: `${DOCUMENT_PREFIX}${document.id}`,
    label: { en: document.label.en, bn: document.label.bn },
    ...(document.caption === undefined
      ? {}
      : { caption: { en: document.caption.en, bn: document.caption.bn } }),
    ...(document.note === undefined || !noted.has(document.id)
      ? {}
      : { note: { en: document.note.text.en, bn: document.note.text.bn } }),
    ...(document.details === undefined ? {} : { details: [...document.details] }),
    needed: required.has(document.id),
    requiredIf:
      document.requiredIf === undefined
        ? null
        : (JSON.parse(JSON.stringify(document.requiredIf)) as Record<string, unknown>),
    limits: documentLimitsOf(facts, document),
  }));
}

/** 'photo' | 'signature' | { documentId } | null (not the form of a slot). */
export function parseSlot(slot: string): 'photo' | 'signature' | { documentId: string } | null {
  if (slot === 'photo' || slot === 'signature') {
    return slot;
  }
  if (!slot.startsWith(DOCUMENT_PREFIX)) {
    return null;
  }
  const documentId = slot.slice(DOCUMENT_PREFIX.length);
  return DOCUMENT_ID.test(documentId) ? { documentId } : null;
}
