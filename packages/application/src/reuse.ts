// R1-172: may a document of an earlier application be used in a draft of another drive, and with
// which details. Pure: no clock, no database. The rules are in section 5 of
// docs/superpowers/specs/2027-01-02-use-earlier-documents-design.md.
import { evaluateCandidate } from '@prb/drives';
import { conditionFields } from '@prb/rules';
import type { RuleConfig } from '@prb/rules';
import { checkSection } from './check.js';
import { detailFieldsOf, detailsSectionOf } from './details.js';
import { effectiveValues } from './merge.js';
import { ownValue } from './own.js';
import type { ProfileFormValues } from './types.js';

type Values = Readonly<Record<string, unknown>>;

export interface ReuseInput {
  documentId: string;
  /** `values`: the effective values of the submitted application. */
  source: { rules: RuleConfig; values: Values };
  /** `stored`: the stored values of the draft. `day`: the latest date of a detail. */
  target: { rules: RuleConfig; stored: Values; profile: ProfileFormValues; day: string };
}

export interface ReusedDetails {
  /** The details of the earlier application: empty for a document with no details. */
  details: Record<string, unknown>;
  /** The values of the draft to save. */
  stored: Record<string, unknown>;
  /** The section of the details; null for a document with no details. */
  section: string | null;
}

const documentOf = (rules: RuleConfig, id: string): RuleConfig['documents'][number] | undefined =>
  rules.documents.find((document) => document.id === id);

/** The field IDs in `requiredIf` of a document, without the detail fields of the configuration. */
export function reasonFieldsOf(rules: RuleConfig, documentId: string): Set<string> {
  const details = detailFieldsOf(rules);
  const fields = conditionFields(documentOf(rules, documentId)?.requiredIf);
  return new Set(fields.filter((id) => !details.has(id)));
}

/** True when each answer that makes the document necessary is the same on both sides. */
function sameReason(
  documentId: string,
  source: ReuseInput['source'],
  target: { rules: RuleConfig; values: Values },
): boolean {
  const sides = [source, target];
  const reasons = new Set(sides.flatMap(({ rules }) => [...reasonFieldsOf(rules, documentId)]));
  return [...reasons].every(
    (id) =>
      sides.every(({ rules }) => rules.form.fields.some((field) => field.id === id)) &&
      ownValue(source.values, id) === ownValue(target.values, id),
  );
}

/** True when both forms have the same details with the same types. */
function sameDetails(a: RuleConfig, b: RuleConfig, ids: readonly string[]): boolean {
  const typeOf = (rules: RuleConfig, id: string) =>
    rules.form.fields.find((field) => field.id === id)?.type;
  return ids.every((id) => typeOf(a, id) === typeOf(b, id));
}

/** The draft after the copy of the details, or null when the document cannot be used. */
export function reuseDetails({ documentId, source, target }: ReuseInput): ReusedDetails | null {
  const from = documentOf(source.rules, documentId);
  const to = documentOf(target.rules, documentId);
  if (from === undefined || to === undefined) return null;
  const { rules, stored, profile, day } = target;
  const now = effectiveValues(rules, stored, profile, day);
  const needed =
    now.result.requiredDocuments.includes(documentId) &&
    evaluateCandidate(source.rules, 'source', source.values).requiredDocuments.includes(documentId);
  if (!needed || !sameReason(documentId, source, { rules, values: now.effective })) return null;

  const ids = to.details ?? [];
  const sameList = ids.join() === (from.details ?? []).join();
  if (!sameList || !sameDetails(source.rules, rules, ids)) return null;
  const section = ids.length === 0 ? null : detailsSectionOf(rules);
  if (section === null) return { details: {}, stored: { ...stored }, section };

  // The details of this document leave the draft first, so the details of 2 certificates never mix.
  const values: Record<string, unknown> = {};
  for (const id of detailFieldsOf(rules)) {
    const value = ownValue(ids.includes(id) ? source.values : stored, id);
    if (value !== undefined) values[id] = value;
  }
  const check = checkSection(rules, section, values, stored, profile, day);
  const own = new Set(ids);
  // A missing required detail is an error of the engine, but not an issue of the save.
  const wrong =
    check.issues.some((issue) => own.has(issue.fieldId)) ||
    check.result.fieldErrors.some((error) => ids.some((id) => error.path === `values.${id}`));
  const hidden = ids.some((id) => Object.hasOwn(values, id) && !Object.hasOwn(check.stored, id));
  if (wrong || hidden) return null;

  const open = new Set([...check.result.failedRules, ...check.result.unknownRules]);
  const refused = rules.eligibility.rules.some(
    (rule) => open.has(rule.id) && conditionFields(rule.check).some((id) => own.has(id)),
  );
  if (refused) return null;
  const details = Object.fromEntries(
    ids.flatMap((id) =>
      Object.hasOwn(check.stored, id) ? [[id, check.stored[id]] as [string, unknown]] : [],
    ),
  );
  return { details, stored: check.stored, section };
}
