import { evaluateCandidate } from '@prb/drives';
import type { CandidateResult } from '@prb/drives';
import type { Condition, FieldConfig, RuleConfig } from '@prb/rules';
import { NO_CLAIM_VALUES, PROFILE_FIELDS, driveValuesOf } from './mapping.js';
import type { DriveValues, ProfileFacts } from './mapping.js';
import type { Reason, RuleOutcome } from './types.js';

/** The largest number of engine runs for the value sets, and for the claims of 1 value set. */
export const MAX_RUNS = 256;

export interface PrecheckRule {
  ruleId: string;
  outcome: RuleOutcome;
  reason: Reason | null;
  /** Only for the rule `age`: the band of all value sets, or null when they do not agree. */
  bandId: string | null;
}

export interface PrecheckResult {
  overall: 'eligible' | 'not_eligible' | 'unknown';
  rules: PrecheckRule[];
  /** The online fee in paise when each value set gives the same fee, else null. */
  onlinePaise: number | null;
}

type Value = string | boolean;

/** The result of 1 rule in 1 value set. */
interface RunRule {
  outcome: RuleOutcome;
  reason: Reason | null;
  bandId: string | null;
}

/** The result of 1 value set. */
interface RunResult {
  rules: Map<string, RunRule>;
  fee: number | null;
}

const AGE_RULE = 'age';
/** The age rules of the engine, in the order of the answer. */
const AGE_RULE_IDS = [AGE_RULE, 'min_service', 'min_age_after_service'];
const RUN_ID = 'precheck';

/** The field IDs of the leaves of a condition. */
function fieldsOf(condition: Condition | undefined): string[] {
  if (condition === undefined) {
    return [];
  }
  switch (condition.op) {
    case 'all':
    case 'any':
      return condition.of.flatMap(fieldsOf);
    case 'not':
      return fieldsOf(condition.of);
    default:
      return [condition.field];
  }
}

/** The field IDs that the `when` of an age band names. */
function bandFields(rules: RuleConfig): Set<string> {
  return new Set((rules.age?.bands ?? []).flatMap((band) => fieldsOf(band.when)));
}

/** The field IDs that an eligibility rule or an age band names. */
function ruleFields(rules: RuleConfig): Set<string> {
  const named = bandFields(rules);
  for (const rule of rules.eligibility.rules) {
    for (const id of [...fieldsOf(rule.when), ...fieldsOf(rule.check)]) {
      named.add(id);
    }
  }
  return named;
}

/** The values of a field for a combination: the option codes, or false and true. */
function choicesOf(field: FieldConfig): Value[] {
  if (field.type === 'pick_list') {
    return field.options.map((option) => option.code);
  }
  return [false, true];
}

/** The number of combinations of the lists. */
function countOf(lists: readonly (readonly Value[])[]): number {
  return lists.reduce((count, list) => count * list.length, 1);
}

/** Each combination of 1 value of each list, in order. */
function combinations(lists: readonly (readonly Value[])[]): Value[][] {
  let out: Value[][] = [[]];
  for (const list of lists) {
    out = out.flatMap((head) => list.map((value) => [...head, value]));
  }
  return out;
}

/** The pick-list fields that are not profile or claim fields and that a rule names (P4). */
function choiceFields(rules: RuleConfig): FieldConfig[] {
  const named = ruleFields(rules);
  const profile: readonly string[] = Object.values(PROFILE_FIELDS);
  return rules.form.fields.filter(
    (field) =>
      field.type === 'pick_list' &&
      named.has(field.id) &&
      !profile.includes(field.id) &&
      !Object.hasOwn(NO_CLAIM_VALUES, field.id),
  );
}

/** The value sets: each base set with each combination of the choice fields (P4, P5). */
function valueSets(rules: RuleConfig, base: DriveValues[]): DriveValues[] {
  const fields = choiceFields(rules);
  const lists = fields.map(choicesOf);
  if (base.length * countOf(lists) > MAX_RUNS) {
    return base;
  }
  const combos = combinations(lists);
  return base.flatMap((set) =>
    combos.map((combo) => {
      const values: DriveValues = { ...set };
      fields.forEach((field, index) => {
        const value = combo[index];
        if (value !== undefined) {
          values[field.id] = value;
        }
      });
      return values;
    }),
  );
}

function ageAllowsClaim(result: CandidateResult): boolean {
  return result.ageResult === 'meets' || result.ageResult === 'unknown';
}

/** True when another claim of the value set can give the age rule `meets` or `unknown` (P5). */
function claimPossible(rules: RuleConfig, values: DriveValues): boolean {
  const named = bandFields(rules);
  const fields = rules.form.fields.filter(
    (field) =>
      Object.hasOwn(NO_CLAIM_VALUES, field.id) &&
      Object.hasOwn(values, field.id) &&
      named.has(field.id),
  );
  if (fields.length === 0) {
    return false;
  }
  const lists = fields.map(choicesOf);
  if (countOf(lists) - 1 > MAX_RUNS) {
    return true;
  }
  return combinations(lists).some((combo) => {
    const same = fields.every((field, index) => values[field.id] === combo[index]);
    if (same) {
      return false;
    }
    const changed: DriveValues = { ...values };
    fields.forEach((field, index) => {
      const value = combo[index];
      if (value !== undefined) {
        changed[field.id] = value;
      }
    });
    return ageAllowsClaim(evaluateCandidate(rules, RUN_ID, changed));
  });
}

/** The age row of 1 value set. */
function ageRow(rules: RuleConfig, values: DriveValues, result: CandidateResult): RunRule {
  const bandId = result.bandId;
  switch (result.ageResult) {
    case 'meets':
      return { outcome: 'meets', reason: null, bandId };
    case 'under_age':
      return { outcome: 'does_not_meet', reason: 'under_age', bandId };
    case 'no_band':
      return { outcome: 'does_not_meet', reason: 'no_band', bandId };
    case 'unknown':
      return { outcome: 'unknown', reason: 'depends_on_form', bandId };
    case 'over_age':
      return claimPossible(rules, values)
        ? { outcome: 'unknown', reason: 'depends_on_claim', bandId }
        : { outcome: 'does_not_meet', reason: 'over_age', bandId };
  }
}

function runOf(rules: RuleConfig, values: DriveValues): RunResult {
  const result = evaluateCandidate(rules, RUN_ID, values);
  const map = new Map<string, RunRule>();
  for (const rule of result.rules) {
    if (rule.ruleId === AGE_RULE) {
      continue;
    }
    map.set(rule.ruleId, { outcome: rule.outcome, reason: null, bandId: null });
  }
  if (rules.age !== undefined) {
    map.set(AGE_RULE, ageRow(rules, values, result));
  }
  return { rules: map, fee: 'rowId' in result.fee ? result.fee.online : null };
}

/** The rule of all value sets (step 7). */
function mergeRule(ruleId: string, runs: readonly RunResult[]): PrecheckRule {
  const rows = runs.map((run) => run.rules.get(ruleId));
  const present = rows.filter((row): row is RunRule => row !== undefined);
  const isAge = ruleId === AGE_RULE;
  const first = present[0];
  const bandId =
    isAge && first !== undefined && present.every((row) => row.bandId === first.bandId)
      ? first.bandId
      : null;
  if (present.every((row) => row.outcome === 'meets')) {
    return { ruleId, outcome: 'meets', reason: null, bandId };
  }
  if (present.length === rows.length && present.every((row) => row.outcome === 'does_not_meet')) {
    return {
      ruleId,
      outcome: 'does_not_meet',
      reason: isAge ? (first?.reason ?? null) : null,
      bandId,
    };
  }
  const claim =
    isAge && rows.every((row) => row?.outcome === 'meets' || row?.reason === 'depends_on_claim');
  return {
    ruleId,
    outcome: 'unknown',
    reason: claim ? 'depends_on_claim' : 'depends_on_form',
    bandId,
  };
}

/** True when a rule of the value set fails: this choice of the form cannot be eligible. */
function runFails(run: RunResult): boolean {
  return [...run.rules.values()].some((rule) => rule.outcome === 'does_not_meet');
}

/**
 * The overall result. `not_eligible` also when each value set fails, with a different rule in
 * each set: the merged rules can then all be `unknown`, but no choice of the form is eligible.
 */
function overallOf(
  rules: readonly PrecheckRule[],
  runs: readonly RunResult[],
): PrecheckResult['overall'] {
  if (
    rules.some((rule) => rule.outcome === 'does_not_meet') ||
    (runs.length > 0 && runs.every(runFails))
  ) {
    return 'not_eligible';
  }
  return rules.some((rule) => rule.outcome === 'unknown') ? 'unknown' : 'eligible';
}

/** Checks a profile against the rules of a drive (Q2, Q3). Never throws. */
export function precheckDrive(rules: RuleConfig, profile: ProfileFacts): PrecheckResult {
  const runs = valueSets(rules, driveValuesOf(profile, rules)).map((values) =>
    runOf(rules, values),
  );
  const order = [...AGE_RULE_IDS, ...rules.eligibility.rules.map((rule) => rule.id)];
  const merged = order
    .filter((ruleId) => runs.some((run) => run.rules.has(ruleId)))
    .map((ruleId) => mergeRule(ruleId, runs));
  const fees = runs.map((run) => run.fee);
  const fee = fees[0] ?? null;
  return {
    overall: overallOf(merged, runs),
    rules: merged,
    onlinePaise: fees.every((entry) => entry === fee) ? fee : null,
  };
}
