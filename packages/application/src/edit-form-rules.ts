import { parseRuleConfig } from '@prb/rules';
import type { RuleConfig } from '@prb/rules';
import { formRulesOf } from './form-rules.js';
import type { FormModel } from './types.js';
import { parseSlot } from './uploads.js';
import type { DraftDocument } from './view-types.js';

/** The parts of a document of the view that the rules read. */
type RuleDocument = Pick<DraftDocument, 'slot' | 'label' | 'requiredIf' | 'details'>;

/** The document of a configuration for a document of the view. */
function documentOf({ slot, label, requiredIf, details }: RuleDocument): Record<string, unknown> {
  const parsed = parseSlot(slot);
  return {
    id: typeof parsed === 'object' && parsed !== null ? parsed.documentId : slot,
    label,
    ...(requiredIf === null ? {} : { requiredIf }),
    ...(details === undefined ? {} : { details }),
  };
}

/**
 * formRulesOf with the documents of the view (R1-85) and their details (R1-153): the engine run also gives the documents that
 * the values need, so the edit page shows the upload rows as the API decides them. Throws
 * RangeError for a form or a document that parseRuleConfig refuses.
 */
export function editFormRulesOf(form: FormModel, documents: readonly RuleDocument[]): RuleConfig {
  const parsed = parseRuleConfig({ ...formRulesOf(form), documents: documents.map(documentOf) });
  if (!parsed.ok) {
    throw new RangeError('a document of the view is not a valid document of a configuration');
  }
  return parsed.config;
}
