// The rows of the eligibility list of 1 drive (R1-13): the text of the rule from the answer of the
// API, the result word, and the candidate's own value with the text of the reason.
import type { DriveRuleItem, Reason, RuleOutcome } from '@prb/eligibility';
import { t, type EligibilityRow, type Lang, type MessageKey } from '@prb/ui';

const RESULTS: Readonly<Record<RuleOutcome, EligibilityRow['result']>> = {
  meets: 'meets',
  does_not_meet: 'fails',
  unknown: 'unknown',
};

const REASON_KEYS: Readonly<Record<Reason, MessageKey>> = {
  over_age: 'drives.reason.over_age',
  under_age: 'drives.reason.under_age',
  no_band: 'drives.reason.no_band',
  depends_on_claim: 'drives.reason.depends_on_claim',
  depends_on_form: 'drives.reason.depends_on_form',
};

/** The rows of EligibilityList for the rules of a drive, in the language. */
export function rowsOf(rules: readonly DriveRuleItem[], lang: Lang): EligibilityRow[] {
  return rules.map((rule) => {
    const parts: string[] = [];
    if (rule.value !== null) parts.push(rule.value[lang]);
    if (rule.reason !== null) parts.push(t(lang, REASON_KEYS[rule.reason]));
    return {
      id: rule.ruleId,
      rule: rule.text[lang],
      result: RESULTS[rule.outcome],
      value: parts.join(' '),
    };
  });
}
