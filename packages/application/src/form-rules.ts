import { parseRuleConfig } from '@prb/rules';
import type { RuleConfig } from '@prb/rules';
import type { FormModel } from './types.js';

/** The rule version of a configuration with only the form. */
const FORM_VERSION = 'form';
/** @prb/rules needs 1 fee row. The form check does not read it. */
const NO_FEE_ROW = {
  id: 'form',
  applicationFee: 0,
  processingCharge: 0,
  channels: { online: 0 },
};

/**
 * A parsed configuration with only the form (P5): no eligibility rule, no age, 1 fee row of 0
 * paise. Throws RangeError for a form that parseRuleConfig refuses.
 */
export function formRulesOf(form: FormModel): RuleConfig {
  const parsed = parseRuleConfig({
    schemaVersion: 1,
    version: FORM_VERSION,
    form,
    eligibility: { rules: [] },
    fee: { rows: [NO_FEE_ROW] },
    documents: [],
  });
  if (!parsed.ok) {
    throw new RangeError('the form is not a valid form of a configuration');
  }
  return parsed.config;
}
