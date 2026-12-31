import { parseIsoDate } from './dates.js';
import { requiredDocuments } from './documents.js';
import { ErrorList } from './errors.js';
import { evaluateEligibility } from './eligibility.js';
import { calculateFee } from './fee.js';
import { evaluateForm } from './form.js';
import { parseRuleConfig } from './schema.js';
import { CONFIG_MARK } from './types.js';
import type { ApplicationResult, RuleConfig } from './types.js';

/** The result for a configuration that is not valid. */
function invalidConfigResult(): ApplicationResult {
  return {
    configVersion: null,
    valuesUsed: {},
    visibleFields: [],
    requiredFields: [],
    fieldErrors: [{ path: 'config', code: 'invalid_config', params: {} }],
    eligibility: { overall: 'unknown', rules: [] },
    fee: { ok: false, code: 'invalid_config', params: {} },
    requiredDocuments: [],
  };
}

function isMarked(config: unknown): config is RuleConfig {
  if (typeof config !== 'object' || config === null || !Object.isFrozen(config)) {
    return false;
  }
  return (config as { [CONFIG_MARK]?: unknown })[CONFIG_MARK] === true;
}

/**
 * Checks the values of a candidate against a configuration. The function never throws. A
 * configuration that `parseRuleConfig` did not return is parsed first. `day` (R1-153): the latest
 * date (`YYYY-MM-DD`) of a date field with `notFuture`. The engine reads no clock. Without a real
 * day, no date is too late.
 */
export function evaluateApplication(
  config: RuleConfig,
  values: unknown,
  day?: string,
): ApplicationResult {
  try {
    let parsed: RuleConfig;
    if (isMarked(config)) {
      parsed = config;
    } else {
      const result = parseRuleConfig(config);
      if (!result.ok) {
        return invalidConfigResult();
      }
      parsed = result.config;
    }
    const form = evaluateForm(parsed, values, parseIsoDate(day) === null ? undefined : day);
    const errors: ErrorList = form.errors;
    return {
      configVersion: parsed.version,
      valuesUsed: Object.fromEntries(form.used),
      visibleFields: form.visibleFields,
      requiredFields: form.requiredFields,
      fieldErrors: errors.sorted(),
      eligibility: evaluateEligibility(parsed, form.used),
      fee: calculateFee(parsed, form.used),
      requiredDocuments: requiredDocuments(parsed, form.used),
    };
  } catch {
    return invalidConfigResult();
  }
}
