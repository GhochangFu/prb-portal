// The check of the answer of the draft routes where the portal receives it: the portal does not
// cast an answer of another shape. A key that a newer API adds is dropped (z.object), not refused;
// the enums stay strict. The form is checked with the rule engine (parseRuleConfig).
import { z } from 'zod';
import { formRulesOf } from './form-rules.js';
import type { FormModel } from './types.js';
import type { DraftView } from './view-types.js';

const localText = z.object({ en: z.string(), bn: z.string() });

const ruleItem = z.object({
  ruleId: z.string(),
  outcome: z.enum(['meets', 'does_not_meet', 'unknown']),
  reason: z
    .enum(['over_age', 'under_age', 'no_band', 'depends_on_claim', 'depends_on_form'])
    .nullable(),
  text: localText,
  value: localText.nullable(),
  params: z.record(z.string(), z.number()).nullable(),
});

const draftView = z.object({
  driveCode: z.string(),
  configVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  state: z.literal('draft'),
  names: localText,
  advertisementNo: z.string(),
  window: z.enum(['open', 'upcoming', 'closed']),
  closesAt: z.iso.datetime({ offset: true }),
  savedAt: z.iso.datetime({ offset: true }).nullable(),
  form: z.unknown(),
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  fromProfile: z.array(z.string()),
  allowedOptions: z.record(z.string(), z.array(z.string())),
  visibleFields: z.array(z.string()),
  sections: z.array(
    z.object({ id: z.string(), state: z.enum(['not_started', 'incomplete', 'complete']) }),
  ),
  eligibility: z.object({
    overall: z.enum(['eligible', 'not_eligible', 'unknown']),
    rules: z.array(ruleItem),
  }),
  fee: z.object({ onlinePaise: z.number().int().nonnegative() }).nullable(),
});

/** The form, when the rule engine accepts it; else null. */
function formOf(value: unknown): FormModel | null {
  try {
    const form = formRulesOf(value as FormModel).form;
    return JSON.parse(JSON.stringify(form)) as FormModel;
  } catch {
    return null;
  }
}

/** The answer, or null for an answer of another shape. */
export function parseDraftView(value: unknown): DraftView | null {
  const result = draftView.safeParse(value);
  if (!result.success) {
    return null;
  }
  const form = formOf(result.data.form);
  return form === null ? null : { ...result.data, form };
}
