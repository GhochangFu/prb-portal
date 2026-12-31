import { evaluateApplication } from '@prb/rules';
import type { FeeResult, RuleConfig, RuleResult } from '@prb/rules';
import type { AgeResult, CandidateFee, CandidateResult } from './types.js';

/** A new copy of JSON data. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The age result: from the rule `age` only, never from the service rules. */
function ageResultOf(rule: RuleResult | undefined): AgeResult {
  if (rule === undefined || rule.outcome === 'unknown') {
    return 'unknown';
  }
  if (rule.outcome === 'meets') {
    return 'meets';
  }
  if (rule.reason === 'no_band') {
    return 'no_band';
  }
  const after = rule.limits?.bornOnOrAfter;
  return typeof rule.value === 'string' && typeof after === 'string' && rule.value < after
    ? 'over_age'
    : 'under_age';
}

/** The fee: the row and the total of the channels `online` and `esahaj`, in this key order. */
function feeOf(fee: FeeResult): CandidateFee {
  if (!fee.ok) {
    return { code: fee.code, params: copy(fee.params) };
  }
  const total = (channel: string) => fee.channels.find((entry) => entry.channel === channel)?.total;
  // The loader requires the channel `online`. Without it, the fee has no channel charge.
  const online = total('online') ?? fee.applicationFee + fee.processingCharge;
  const esahaj = total('esahaj');
  return esahaj === undefined ? { rowId: fee.rowId, online } : { rowId: fee.rowId, online, esahaj };
}

/**
 * The result of 1 set of values. It calls `evaluateApplication` of `@prb/rules` 1 time and only
 * maps its result. Never throws. `day` (R1-153): the latest date of a field with `notFuture`, from
 * `latestDayOf`.
 */
export function evaluateCandidate(
  rules: RuleConfig,
  id: string,
  values: unknown,
  day?: string,
): CandidateResult {
  const result = evaluateApplication(rules, values, day);
  const all = result.eligibility.rules;
  // The age rules come first. The rule `age` has the key `bandId`.
  const age = all.find((rule) => rule.ruleId === 'age' && rule.bandId !== undefined);
  const ruleList = all.map((rule) => ({
    ruleId: rule.ruleId,
    outcome: rule.outcome,
    limits: rule.limits === null ? null : copy(rule.limits),
  }));
  return {
    id,
    overall: result.eligibility.overall,
    ageResult: ageResultOf(age),
    bandId: age?.bandId ?? null,
    limits: age?.limits ? copy(age.limits) : null,
    rules: ruleList,
    failedRules: ruleList
      .filter((rule) => rule.outcome === 'does_not_meet')
      .map((rule) => rule.ruleId),
    unknownRules: ruleList.filter((rule) => rule.outcome === 'unknown').map((rule) => rule.ruleId),
    fieldErrors: copy(result.fieldErrors),
    fee: feeOf(result.fee),
    visibleFields: [...result.visibleFields],
    requiredFields: [...result.requiredFields],
    requiredDocuments: [...result.requiredDocuments],
    configVersion: result.configVersion,
  };
}
