import type { RuleConfig } from '@prb/rules';
import { ownValue } from './own.js';

/** The values of the audit event of a section save. */
export interface AuditValues {
  oldValue: { section: string; values: Record<string, unknown> };
  newValue: { section: string; values: Record<string, unknown> };
}

/**
 * The audit values of a save (planner decision P6): each stored value that the save changes, with
 * the value before (when it had one) and after (when it has one). This covers the fields of the
 * saved section and the values that the save removes elsewhere: a field of another section that
 * showIf now hides, or a field that the current configuration no longer has (P7, design §14.1).
 * The form order comes first, then the other keys in their stored order.
 */
export function auditValuesOf(
  rules: RuleConfig,
  sectionId: string,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): AuditValues {
  const keys = new Set<string>(rules.form.fields.map((field) => field.id));
  for (const key of [...Object.keys(before), ...Object.keys(after)]) keys.add(key);
  const old = new Map<string, unknown>();
  const next = new Map<string, unknown>();
  for (const key of keys) {
    const was = ownValue(before, key);
    const is = ownValue(after, key);
    if (was === is) continue;
    if (was !== undefined) old.set(key, was);
    if (is !== undefined) next.set(key, is);
  }
  return {
    oldValue: { section: sectionId, values: Object.fromEntries(old) },
    newValue: { section: sectionId, values: Object.fromEntries(next) },
  };
}
