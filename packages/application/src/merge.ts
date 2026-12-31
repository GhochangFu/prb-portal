import { areaFieldsOf, evaluateCandidate } from '@prb/drives';
import type { CandidateResult } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { isDraftValue, ownValue } from './own.js';
import type { DraftValue, DraftValues, ProfileFormValues } from './types.js';

/** The ID of the engine run of a draft. */
const RUN_ID = 'draft';

/** The result of a merge: the values to store, the values to check and the engine result. */
export interface Merged {
  stored: Record<string, unknown>;
  effective: Record<string, unknown>;
  result: CandidateResult;
}

/**
 * The fields that take their value only from the profile, also when the profile gives none: the
 * area fields (R1-87 P6) and the exam years (R1-152). A typed value of them is never used.
 */
export function profileOnlyFields(rules: RuleConfig, profile: ProfileFormValues): string[] {
  return [...areaFieldsOf(rules), ...Object.keys(profile.examYears ?? {})];
}

/** The object of the values in the field order of the configuration, without the hidden fields. */
function ordered<T>(
  rules: RuleConfig,
  values: ReadonlyMap<string, T>,
  visible: ReadonlySet<string>,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const field of rules.form.fields) {
    const value = values.get(field.id);
    // A field ID of a parsed configuration matches ^[a-z][a-z0-9_]*$: never __proto__.
    if (value !== undefined && visible.has(field.id)) {
      out[field.id] = value;
    }
  }
  return out;
}

/** Step 1 of the merge: the stored values of the fields of the configuration (L7). */
function knownStored(
  rules: RuleConfig,
  storedValues: Readonly<Record<string, unknown>>,
): Map<string, DraftValue> {
  const base = new Map<string, DraftValue>();
  for (const field of rules.form.fields) {
    const value = ownValue(storedValues, field.id);
    if (isDraftValue(value)) {
      base.set(field.id, value);
    }
  }
  return base;
}

/**
 * The stored values without a value that the profile no longer allows: when the profile gives a
 * list of allowed options for a field (an OBC candidate on a drive with A and B, L4), a stored
 * value outside the list (for example C from an earlier SC profile) is not used.
 */
function withoutStaleChoices<T>(
  stored: ReadonlyMap<string, T>,
  profile: ProfileFormValues,
): Map<string, T> {
  const kept = new Map(stored);
  for (const [key, value] of stored) {
    const allowed = ownValue(profile.allowedOptions, key);
    if (Array.isArray(allowed) && !allowed.includes(value)) {
      kept.delete(key);
    }
  }
  return kept;
}

/** Steps 4 to 6 of the merge: the profile values on top, 1 engine run, no hidden field. */
function settle<T>(
  rules: RuleConfig,
  stored: ReadonlyMap<string, T>,
  profile: ProfileFormValues,
  day: string | undefined,
): {
  stored: Record<string, T>;
  effective: Record<string, T | DraftValue>;
  result: CandidateResult;
} {
  const kept = withoutStaleChoices(stored, profile);
  // A stored value of such a field with no profile value does not stay.
  for (const id of profileOnlyFields(rules, profile)) {
    if (!Object.hasOwn(profile.values, id)) {
      kept.delete(id);
    }
  }
  const effective = new Map<string, T | DraftValue>(kept);
  for (const field of rules.form.fields) {
    const value = ownValue(profile.values, field.id);
    if (isDraftValue(value)) {
      effective.set(field.id, value);
    }
  }
  const all = new Set(rules.form.fields.map((field) => field.id));
  // The engine ignores the values of hidden fields, so the run on the values with the hidden
  // fields gives the same result as a run on the values without them.
  const result = evaluateCandidate(rules, RUN_ID, ordered(rules, effective, all), day);
  const visible = new Set(result.visibleFields);
  return {
    stored: ordered(rules, kept, visible),
    effective: ordered(rules, effective, visible),
    result,
  };
}

/**
 * The merge of the values of 1 section, with the engine result. Never throws. `day` (R1-153): the
 * latest date of a field with `notFuture`; without it, no date is too late.
 */
export function mergeWithResult(
  rules: RuleConfig,
  sectionId: string,
  sectionValues: Readonly<Record<string, unknown>>,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  day?: string,
): Merged {
  const base = new Map<string, unknown>(knownStored(rules, storedValues));
  const fromProfile = new Set(profile.fromProfile);
  const profileOnly = new Set(profileOnlyFields(rules, profile));
  const answers: object =
    typeof sectionValues === 'object' && (sectionValues as unknown) !== null ? sectionValues : {};
  for (const field of rules.form.fields) {
    if (field.section !== sectionId) {
      continue;
    }
    base.delete(field.id);
    // A profile-only field takes the profile value, never the answer of the body.
    const value =
      fromProfile.has(field.id) || profileOnly.has(field.id)
        ? ownValue(profile.values, field.id)
        : ownValue(answers, field.id);
    if (value !== undefined && value !== null) {
      base.set(field.id, typeof value === 'string' ? value.normalize('NFC') : value);
    }
  }
  return settle(rules, base, profile, day);
}

/** The values to store and the values to check. Never throws. The inputs do not change. */
export function mergeSection(
  rules: RuleConfig,
  sectionId: string,
  sectionValues: Readonly<Record<string, unknown>>,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): { stored: Record<string, unknown>; effective: Record<string, unknown> } {
  const { stored, effective } = mergeWithResult(
    rules,
    sectionId,
    sectionValues,
    storedValues,
    profile,
  );
  return { stored, effective };
}

/** The stored values with no change of a section, with the engine result. */
export function storedWithResult(
  rules: RuleConfig,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  day?: string,
): { stored: Record<string, DraftValue>; effective: DraftValues; result: CandidateResult } {
  return settle(rules, knownStored(rules, storedValues), profile, day);
}

/** The stored values with the current profile values on top, without unknown and hidden fields. */
export function effectiveValues(
  rules: RuleConfig,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  day?: string,
): { effective: DraftValues; result: CandidateResult } {
  const { effective, result } = storedWithResult(rules, storedValues, profile, day);
  return { effective, result };
}
