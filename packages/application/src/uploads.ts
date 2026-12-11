// The upload slots of a draft. The slots follow the saved values: a document is a slot when the
// engine lists it in `requiredDocuments`.
import { documentUploadRule, evaluateCandidate } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import type { UploadSlot } from './view-types.js';

export const PHOTO_LABEL = { en: 'Photograph', bn: 'ছবি' } as const;
export const SIGNATURE_LABEL = { en: 'Signature', bn: 'স্বাক্ষর' } as const;

/** The ID of the engine run of the slots. */
const RUN_ID = 'draft';
const DOCUMENT_PREFIX = 'document.';
/** The ID of a document follows `otherId` of @prb/rules (P3). */
const DOCUMENT_ID = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** photo, signature, then the required documents in configuration order. */
export function uploadSlotsOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
): UploadSlot[] {
  const { photo, signature } = facts.uploads;
  const required = new Set(evaluateCandidate(rules, RUN_ID, values).requiredDocuments);
  const documents = rules.documents
    .filter((document) => required.has(document.id))
    .map((document): UploadSlot => {
      const limits = documentUploadRule(facts.uploads, document);
      return {
        slot: `${DOCUMENT_PREFIX}${document.id}`,
        kind: 'document',
        label: { en: document.label.en, bn: document.label.bn },
        limits: {
          ...limits,
          contentTypes: [...limits.contentTypes],
          widthPx: null,
          heightPx: null,
        },
      };
    });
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
