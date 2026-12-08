import { evaluateAge } from './age.js';
import { evaluateCondition } from './conditions.js';
import type { UsableValue } from './conditions.js';
import type { Condition, EligibilityResult, Outcome, RuleConfig, RuleResult } from './types.js';

type Used = ReadonlyMap<string, UsableValue>;

/** The limits of a rule that has this leaf as its check. Null for a part that is not a leaf. */
function limitsOf(check: Condition): Record<string, unknown> | null {
  switch (check.op) {
    case 'eq':
      return { equals: check.value };
    case 'ne':
      return { notEquals: check.value };
    case 'in':
      return { values: [...check.values] };
    case 'not_in':
      return { notValues: [...check.values] };
    case 'gt':
      return { moreThan: check.value };
    case 'gte':
      return { min: check.value };
    case 'lt':
      return { lessThan: check.value };
    case 'lte':
      return { max: check.value };
    case 'is_true':
      return { equals: true };
    default:
      return null;
  }
}

/** The field of a leaf check, or null for a part that is not a leaf. */
function checkField(check: Condition): string | null {
  switch (check.op) {
    case 'all':
    case 'any':
    case 'not':
      return null;
    default:
      return check.field;
  }
}

function outcomeOf(result: boolean | null): Outcome {
  if (result === null) {
    return 'unknown';
  }
  return result ? 'meets' : 'does_not_meet';
}

function overallOf(rules: RuleResult[]): EligibilityResult['overall'] {
  if (rules.some((rule) => rule.outcome === 'does_not_meet')) {
    return 'not_eligible';
  }
  if (rules.some((rule) => rule.outcome === 'unknown')) {
    return 'unknown';
  }
  return 'eligible';
}

/**
 * Checks each rule of the configuration. The age rules come first. A rule whose `when` is false
 * is not in the list. A rule with a missing value gives `unknown`: the engine does not guess.
 */
export function evaluateEligibility(config: RuleConfig, used: Used): EligibilityResult {
  const rules = evaluateAge(config, used);
  for (const rule of config.eligibility.rules) {
    const applies = evaluateCondition(rule.when, used);
    if (applies === false) {
      continue;
    }
    const field = checkField(rule.check);
    const value = field === null ? undefined : used.get(field);
    rules.push({
      ruleId: rule.id,
      outcome: applies === null ? 'unknown' : outcomeOf(evaluateCondition(rule.check, used)),
      value: value ?? null,
      limits: limitsOf(rule.check),
    });
  }
  return { overall: overallOf(rules), rules };
}
