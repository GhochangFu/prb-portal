import type { AgeBand, Condition, RuleConfig } from '@prb/rules';
import { isLeapYear } from './datetime.js';
import { evaluateCandidate } from './evaluate.js';
import type { Gap } from './types.js';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Each condition of a configuration: `showIf`, the eligibility rules, the bands, the fee rows. */
function conditionsOf(rules: RuleConfig): Condition[] {
  const found: (Condition | undefined)[] = [
    ...rules.form.fields.map((field) => field.showIf),
    ...rules.eligibility.rules.flatMap((rule) => [rule.when, rule.check]),
    ...(rules.age?.bands ?? []).map((band) => band.when),
    ...rules.fee.rows.map((row) => row.when),
    ...rules.documents.flatMap((document) => [document.requiredIf, document.note?.when]),
  ];
  return found.filter((condition) => condition !== undefined);
}

/** The codes that a condition of the configuration names for a field. An explicit stack is used. */
function namedCodes(rules: RuleConfig, fieldId: string): Set<string> {
  const named = new Set<string>();
  const stack = conditionsOf(rules);
  for (let condition = stack.pop(); condition !== undefined; condition = stack.pop()) {
    switch (condition.op) {
      case 'all':
      case 'any':
        stack.push(...condition.of);
        break;
      case 'not':
        stack.push(condition.of);
        break;
      case 'in':
      case 'not_in':
        if (condition.field === fieldId) {
          condition.values.forEach((code) => named.add(code));
        }
        break;
      case 'is_true':
      case 'is_set':
        break;
      default:
        if (condition.field === fieldId && typeof condition.value === 'string') {
          named.add(condition.value);
        }
    }
  }
  return named;
}

/**
 * The values of a field in the gap check. A pick-list: the codes that a condition names, in list
 * order, then the first other code of the list. A yes/no field: `true`, `false`. Another field (or
 * no field): no value.
 */
export function gapValues(rules: RuleConfig, fieldId: string): (string | boolean)[] {
  const field = rules.form.fields.find((entry) => entry.id === fieldId);
  if (field?.type === 'yes_no') {
    return [true, false];
  }
  if (field?.type !== 'pick_list') {
    return [];
  }
  const named = namedCodes(rules, fieldId);
  const codes = field.options.map((option) => option.code);
  const values = codes.filter((code) => named.has(code));
  const other = codes.find((code) => !named.has(code));
  if (other !== undefined) {
    values.push(other);
  }
  return values;
}

/** The field ids that a condition names, with the conditions inside it. An explicit stack is used. */
function fieldsOf(conditions: Condition[]): Set<string> {
  const fields = new Set<string>();
  const stack = [...conditions];
  for (let condition = stack.pop(); condition !== undefined; condition = stack.pop()) {
    switch (condition.op) {
      case 'all':
      case 'any':
        stack.push(...condition.of);
        break;
      case 'not':
        stack.push(condition.of);
        break;
      default:
        fields.add(condition.field);
    }
  }
  return fields;
}

/**
 * The pick-list and yes/no fields that the `when` of an age band or of a fee row names, in form
 * order. The gap check must vary each of them (TC-R1-10-90): a field left out hides a gap.
 */
export function bandAndFeeFields(rules: RuleConfig): string[] {
  const named = fieldsOf(
    [
      ...(rules.age?.bands ?? []).map((band) => band.when),
      ...rules.fee.rows.map((row) => row.when),
    ].filter((condition) => condition !== undefined),
  );
  return rules.form.fields
    .filter((field) => named.has(field.id))
    .filter((field) => field.type === 'pick_list' || field.type === 'yes_no')
    .map((field) => field.id);
}

/** The number of combinations of the gap check. */
export function gapCombinations(rules: RuleConfig, gapFields: readonly string[]): number {
  return gapFields.reduce((count, field) => count * gapValues(rules, field).length, 1);
}

/** The date `years` years before a date `YYYY-MM-DD`; 29 February goes back to 28 February. */
function minusYears(date: string, years: number): string | null {
  const match = DATE.exec(date);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]) - years;
  const month = Number(match[2]);
  let day = Number(match[3]);
  if (month === 2 && day === 29 && !isLeapYear(year)) {
    day = 28;
  }
  const pad = (value: number, size: number) => String(value).padStart(size, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/**
 * The birth date of the gap check: the reference date minus `floor((minYears + maxYears) / 2)`
 * years of the first band with the largest `maxYears - minYears`. `null` without an age part.
 */
export function gapBirthDate(rules: RuleConfig): string | null {
  const age = rules.age;
  if (age === undefined) {
    return null;
  }
  let widest: AgeBand | undefined;
  for (const band of age.bands) {
    if (widest === undefined || band.maxYears - band.minYears > widest.maxYears - widest.minYears) {
      widest = band;
    }
  }
  if (widest === undefined) {
    return null;
  }
  return minusYears(age.referenceDate, Math.floor((widest.minYears + widest.maxYears) / 2));
}

/**
 * The gap check (R1-09 question Q2): each combination of the values of the gap fields, with the
 * birth date of the widest band, without an age band (`no_band`) or without a fee row
 * (`no_fee_rule`). The first gap field changes slowest.
 */
export function findGaps(rules: RuleConfig, gapFields: readonly string[]): Gap[] {
  const lists = gapFields.map((field) => gapValues(rules, field));
  const count = lists.reduce((total, list) => total * list.length, 1);
  const birthDate = gapBirthDate(rules);
  const birthField = rules.age?.birthDateField;
  const gaps: Gap[] = [];
  for (let number = 0; number < count; number += 1) {
    const picked: (string | boolean)[] = [];
    let rest = number;
    for (let index = lists.length - 1; index >= 0; index -= 1) {
      const list = lists[index] ?? [];
      picked[index] = list[rest % list.length] ?? false;
      rest = Math.floor(rest / list.length);
    }
    const values: Record<string, string | boolean> = {};
    gapFields.forEach((field, index) => {
      values[field] = picked[index] ?? false;
    });
    const input: Record<string, unknown> = { ...values };
    if (birthDate !== null && birthField !== undefined) {
      input[birthField] = birthDate;
    }
    const result = evaluateCandidate(rules, 'gap', input);
    const noBand = result.ageResult === 'no_band';
    const noFee = 'code' in result.fee && result.fee.code === 'no_fee_rule';
    if (noBand || noFee) {
      gaps.push({
        values,
        ...(noBand ? { ageResult: 'no_band' as const } : {}),
        ...(noFee ? { fee: 'no_fee_rule' as const } : {}),
      });
    }
  }
  return gaps;
}
