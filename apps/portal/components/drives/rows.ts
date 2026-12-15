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

/** The full stop of the language: '.' in English, the dari '।' in Bengali. */
const FULL_STOP: Readonly<Record<Lang, string>> = { en: '.', bn: '।' };

/** The value as a sentence before the reason: with the full stop of the language, never 2. */
function sentence(value: string, lang: Lang): string {
  const stop = FULL_STOP[lang];
  return value.endsWith(stop) ? value : `${value}${stop}`;
}

/**
 * The rows of EligibilityList for the rules of a drive, in the language. A value and its reason
 * are 2 sentences: the value ends with a full stop (R1-59 review, owner answer of 2026-12-15).
 */
export function rowsOf(rules: readonly DriveRuleItem[], lang: Lang): EligibilityRow[] {
  return rules.map((rule) => {
    const reason = rule.reason === null ? null : t(lang, REASON_KEYS[rule.reason]);
    const value = rule.value === null ? null : rule.value[lang];
    const parts: string[] = [];
    if (value !== null) parts.push(reason === null ? value : sentence(value, lang));
    if (reason !== null) parts.push(reason);
    return {
      id: rule.ruleId,
      rule: rule.text[lang],
      result: RESULTS[rule.outcome],
      value: parts.join(' '),
    };
  });
}
