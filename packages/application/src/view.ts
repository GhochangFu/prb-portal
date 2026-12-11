import type { CandidateResult, DriveFacts } from '@prb/drives';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText, ruleText } from '@prb/eligibility';
import type { DriveRuleItem } from '@prb/eligibility';
import type { LocalText, RuleConfig } from '@prb/rules';
import { effectiveValues } from './merge.js';
import { ownValue } from './own.js';
import type { FormModel, ProfileFormValues, SectionState } from './types.js';
import type { DraftRuleItem, DraftView } from './view-types.js';

export type { DraftRuleItem, DraftView } from './view-types.js';

type EngineRule = CandidateResult['rules'][number];

const AGE_RULE = 'age';
/** The service rules of the engine and the key of their limit in years (P10). */
const SERVICE_LIMITS: Readonly<Record<string, string>> = {
  min_service: 'years',
  min_age_after_service: 'minYears',
};
const VALUES_PREFIX = 'values.';

/** The field ID of an error path `values.<id>`, else ''. */
function fieldOfPath(path: string): string {
  return path.startsWith(VALUES_PREFIX) ? path.slice(VALUES_PREFIX.length) : '';
}

export function sectionStates(
  rules: RuleConfig,
  savedSections: readonly string[],
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  result: CandidateResult,
): { id: string; state: SectionState }[] {
  // A cross_field error has the path of its left field: it belongs to the section of that field.
  const failed = new Set(result.fieldErrors.map((error) => fieldOfPath(error.path)));
  // A profile field that showIf hides is not stored (merge.ts), so it is not compared.
  const visible = new Set(result.visibleFields);
  const fromProfile = new Set(profile.fromProfile);
  return rules.form.sections.map((section) => {
    if (!savedSections.includes(section.id)) {
      return { id: section.id, state: 'not_started' };
    }
    const fields = rules.form.fields.filter((field) => field.section === section.id);
    const incomplete = fields.some(
      (field) =>
        failed.has(field.id) ||
        (fromProfile.has(field.id) &&
          visible.has(field.id) &&
          ownValue(storedValues, field.id) !== ownValue(profile.values, field.id)),
    );
    return { id: section.id, state: incomplete ? 'incomplete' : 'complete' };
  });
}

/** A new copy of the generic text. */
function genericText(): LocalText {
  return { en: GENERIC_RULE_TEXT.en, bn: GENERIC_RULE_TEXT.bn };
}

/** The text of a rule; the generic text and a call of onTextError when it cannot be made. */
function textOf(
  make: () => LocalText,
  ruleId: string,
  onTextError: ((ruleId: string) => void) | undefined,
): LocalText {
  try {
    return make();
  } catch {
    onTextError?.(ruleId);
    return genericText();
  }
}

/** The item of the rule `age`: the outcome and the reason come from the age result. */
function ageItem(
  rules: RuleConfig,
  result: CandidateResult,
  birthDate: string,
  onTextError: ((ruleId: string) => void) | undefined,
): DriveRuleItem {
  const text = textOf(() => ageRuleText(rules, result.bandId), AGE_RULE, onTextError);
  const value = ageValueText(rules, birthDate);
  switch (result.ageResult) {
    case 'meets':
      return { ruleId: AGE_RULE, outcome: 'meets', reason: null, text, value };
    case 'unknown':
      return { ruleId: AGE_RULE, outcome: 'unknown', reason: 'depends_on_form', text, value };
    default:
      return { ruleId: AGE_RULE, outcome: 'does_not_meet', reason: result.ageResult, text, value };
  }
}

/** `{ years }` of a service rule (P10), else null. */
function paramsOf(rule: EngineRule): Record<string, number> | null {
  const key = ownValue(SERVICE_LIMITS, rule.ruleId);
  const years = typeof key === 'string' && rule.limits !== null ? rule.limits[key] : undefined;
  return typeof years === 'number' ? { years } : null;
}

function ruleItem(
  rules: RuleConfig,
  rule: EngineRule,
  result: CandidateResult,
  birthDate: string,
  onTextError: ((ruleId: string) => void) | undefined,
): DraftRuleItem {
  if (rule.ruleId === AGE_RULE) {
    return { ...ageItem(rules, result, birthDate, onTextError), params: null };
  }
  const base = { ruleId: rule.ruleId, outcome: rule.outcome, reason: null, value: null };
  if (Object.hasOwn(SERVICE_LIMITS, rule.ruleId)) {
    // The engine has no text for the service rules: the portal shows apply.rule.<ruleId> (P10).
    const item: DriveRuleItem = { ...base, text: genericText() };
    return { ...item, params: paramsOf(rule) };
  }
  const item: DriveRuleItem = {
    ...base,
    text: textOf(() => ruleText(rules, rule.ruleId), rule.ruleId, onTextError),
  };
  return { ...item, params: null };
}

export function buildDraftView(input: {
  facts: DriveFacts;
  rules: RuleConfig;
  window: 'open' | 'upcoming' | 'closed';
  draft: {
    version: number;
    fieldValues: Readonly<Record<string, unknown>>;
    savedSections: readonly string[];
    updatedAt: Date;
  };
  profile: ProfileFormValues;
  birthDate: string;
  onTextError?: (ruleId: string) => void;
}): DraftView {
  const { facts, rules, draft, profile, birthDate, onTextError } = input;
  const { effective, result } = effectiveValues(rules, draft.fieldValues, profile);
  return {
    driveCode: facts.driveCode,
    configVersion: facts.version,
    version: draft.version,
    state: 'draft',
    names: { en: facts.names.en, bn: facts.names.bn },
    advertisementNo: facts.advertisementNo,
    window: input.window,
    closesAt: facts.closesAt,
    savedAt: draft.version === 1 ? null : draft.updatedAt.toISOString(),
    form: JSON.parse(JSON.stringify(rules.form)) as FormModel,
    values: effective,
    fromProfile: [...profile.fromProfile],
    allowedOptions: Object.fromEntries(
      Object.entries(profile.allowedOptions).map(([key, codes]) => [key, [...codes]]),
    ),
    visibleFields: [...result.visibleFields],
    sections: sectionStates(rules, draft.savedSections, draft.fieldValues, profile, result),
    eligibility: {
      overall: result.overall,
      rules: result.rules.map((rule) => ruleItem(rules, rule, result, birthDate, onTextError)),
    },
    fee: 'rowId' in result.fee ? { onlinePaise: result.fee.online } : null,
  };
}
