import type { CandidateResult } from '@prb/drives';
import { LIMITS } from '@prb/rules';
import type { RuleConfig, RuleError } from '@prb/rules';
import { mergeWithResult, profileOnlyFields, storedWithResult } from './merge.js';
import { isAccessor, isPlainObject, ownValue } from './own.js';
import type { FieldIssue, ProfileFormValues } from './types.js';

export interface SectionCheck {
  /** The errors of this section only; [] = the section can be saved. */
  issues: FieldIssue[];
  stored: Record<string, unknown>;
  effective: Record<string, unknown>;
  /** evaluateCandidate(rules, 'draft', effective) */
  result: CandidateResult;
}

/** The keys of the params of an engine error that an issue keeps (P11). */
const PARAM_KEYS: readonly string[] = ['min', 'max', 'decimals', 'ruleId'];
const VALUES = 'values';
const CROSS_FIELD = 'cross_field';

function fieldIssue(fieldId: string, code: string, params: FieldIssue['params'] = {}): FieldIssue {
  return { path: `${VALUES}.${fieldId}`, fieldId, code, params };
}

function rootIssue(code: string): FieldIssue {
  return { path: VALUES, fieldId: '', code, params: {} };
}

/** An unknown key: with its name when it has 64 characters or fewer (P11). */
function unknownIssue(key: string): FieldIssue {
  return key.length <= LIMITS.echoLength
    ? fieldIssue(key, 'unknown_field')
    : rootIssue('unknown_field');
}

export function paramsOf(error: RuleError): FieldIssue['params'] {
  const params: FieldIssue['params'] = {};
  for (const key of PARAM_KEYS) {
    const value = ownValue(error.params, key);
    if (typeof value === 'string' || typeof value === 'number') {
      params[key] = value;
    }
  }
  return params;
}

/** The index of a value in a list; the list length when it is not in the list. */
function rank(list: readonly string[], value: unknown): number {
  const index = typeof value === 'string' ? list.indexOf(value) : -1;
  return index < 0 ? list.length : index;
}

/** The result of a body that gives 1 issue for the whole body: no section value changes. */
function wholeBody(
  rules: RuleConfig,
  code: string,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): SectionCheck {
  return { issues: [rootIssue(code)], ...storedWithResult(rules, storedValues, profile) };
}

/** Throws RangeError when the configuration has no section with the ID. */
export function checkSection(
  rules: RuleConfig,
  sectionId: string,
  sectionValues: unknown,
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
): SectionCheck {
  if (!rules.form.sections.some((section) => section.id === sectionId)) {
    throw new RangeError('the configuration has no section with this ID');
  }
  const fieldIds = rules.form.fields.map((field) => field.id);
  const sectionFields = new Set(
    rules.form.fields.filter((field) => field.section === sectionId).map((field) => field.id),
  );
  if (!isPlainObject(sectionValues)) {
    return wholeBody(rules, 'wrong_type', storedValues, profile);
  }
  const keys = Object.keys(sectionValues);
  if (keys.length > sectionFields.size) {
    return wholeBody(rules, 'too_large', storedValues, profile);
  }
  // An area field (R1-87 P6) or an exam year (R1-152) is never a value of the body, also when the
  // profile gives none.
  const fromProfile = new Set([...profile.fromProfile, ...profileOnlyFields(rules, profile)]);
  const refused = new Map<string, FieldIssue>();
  const unknown: FieldIssue[] = [];
  const accepted = new Map<string, unknown>();
  for (const key of keys) {
    if (!sectionFields.has(key)) {
      unknown.push(unknownIssue(key));
      continue;
    }
    if (fromProfile.has(key)) {
      refused.set(key, fieldIssue(key, 'from_profile'));
      continue;
    }
    if (isAccessor(sectionValues, key)) {
      refused.set(key, fieldIssue(key, 'wrong_type'));
      continue;
    }
    const value = ownValue(sectionValues, key);
    const allowed = ownValue(profile.allowedOptions, key);
    if (Array.isArray(allowed) && typeof value === 'string' && !allowed.includes(value)) {
      refused.set(key, fieldIssue(key, 'not_in_list'));
      continue;
    }
    accepted.set(key, value);
  }
  // Each key of `accepted` is a field ID of the section: never __proto__.
  const merged = mergeWithResult(
    rules,
    sectionId,
    Object.fromEntries(accepted),
    storedValues,
    profile,
  );
  const known: FieldIssue[] = [...refused.values()];
  const cross: FieldIssue[] = [];
  for (const error of merged.result.fieldErrors) {
    const fieldId = error.path.startsWith(`${VALUES}.`) ? error.path.slice(VALUES.length + 1) : '';
    if (!sectionFields.has(fieldId) || refused.has(fieldId)) {
      continue;
    }
    const item = fieldIssue(fieldId, error.code, paramsOf(error));
    (error.code === CROSS_FIELD ? cross : known).push(item);
  }
  const ruleIds = rules.form.crossFieldRules.map((rule) => rule.id);
  known.sort((a, b) => rank(fieldIds, a.fieldId) - rank(fieldIds, b.fieldId));
  cross.sort((a, b) => rank(ruleIds, a.params.ruleId) - rank(ruleIds, b.params.ruleId));
  return { issues: [...known, ...cross, ...unknown], ...merged };
}
