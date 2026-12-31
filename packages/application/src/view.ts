import { EDIT_PROFILE_FIELDS, editWindowStateOf, latestDayOf } from '@prb/drives';
import type { CandidateResult, DriveFacts, UploadFacts } from '@prb/drives';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText, ruleText } from '@prb/eligibility';
import type { AreaNames, DriveRuleItem } from '@prb/eligibility';
import { conditionFields } from '@prb/rules';
import type { LocalText, RuleConfig } from '@prb/rules';
import { checklistOf } from './checklist.js';
import { declarationOf } from './declaration.js';
import { detailFieldsOf, detailsSectionOf } from './details.js';
import { effectiveValues } from './merge.js';
import { ownValue } from './own.js';
import type { PaymentState } from './payment.js';
import type { FormModel, ProfileFormValues, SectionState } from './types.js';
import { storedDeclarationsOf } from './declarations.js';
import { documentRowsOf, uploadSlotsOf } from './uploads.js';
import type {
  DraftEditWindow,
  DraftFile,
  DraftProfile,
  DraftRuleItem,
  DraftView,
} from './view-types.js';

export type { DraftRuleItem, DraftView } from './view-types.js';

type EngineRule = CandidateResult['rules'][number];

const AGE_RULE = 'age';
/** The service rules of the engine and the key of their limit in years (P10). */
const SERVICE_LIMITS: Readonly<Record<string, string>> = {
  min_service: 'years',
  min_age_after_service: 'minYears',
};
const VALUES_PREFIX = 'values.';

/** The field ID of an error path `values.<id>`, else ''. */
function fieldOfPath(path: string): string {
  return path.startsWith(VALUES_PREFIX) ? path.slice(VALUES_PREFIX.length) : '';
}

export function sectionStates(
  rules: RuleConfig,
  savedSections: readonly string[],
  storedValues: Readonly<Record<string, unknown>>,
  profile: ProfileFormValues,
  result: CandidateResult,
): { id: string; state: SectionState }[] {
  // A cross_field error has the path of its left field: it belongs to the section of that field.
  const failed = new Set(result.fieldErrors.map((error) => fieldOfPath(error.path)));
  // A profile field that showIf hides is not stored (merge.ts), so it is not compared.
  const visible = new Set(result.visibleFields);
  // R1-152: an exam year is compared also when the profile has none: a typed year of an old draft
  // is no longer used, so the candidate must see the section again.
  const fromProfile = new Set([...profile.fromProfile, ...Object.keys(profile.examYears ?? {})]);
  // R1-153: a candidate with no certificate has no detail to save.
  const details = detailsSectionOf(rules);
  return rules.form.sections.map((section) => {
    const empty =
      section.id === details &&
      !rules.form.fields.some((field) => field.section === section.id && visible.has(field.id));
    if (empty) {
      return { id: section.id, state: 'complete' };
    }
    if (!savedSections.includes(section.id)) {
      return { id: section.id, state: 'not_started' };
    }
    const fields = rules.form.fields.filter((field) => field.section === section.id);
    const incomplete = fields.some(
      (field) =>
        failed.has(field.id) ||
        (fromProfile.has(field.id) &&
          visible.has(field.id) &&
          ownValue(storedValues, field.id) !== ownValue(profile.values, field.id)),
    );
    return { id: section.id, state: incomplete ? 'incomplete' : 'complete' };
  });
}

/** A new copy of the generic text. */
function genericText(): LocalText {
  return { en: GENERIC_RULE_TEXT.en, bn: GENERIC_RULE_TEXT.bn };
}

/** The text of a rule; the generic text and a call of onTextError when it cannot be made. */
function textOf(
  make: () => LocalText,
  ruleId: string,
  onTextError: ((ruleId: string) => void) | undefined,
): LocalText {
  try {
    return make();
  } catch {
    onTextError?.(ruleId);
    return genericText();
  }
}

/** The item of the rule `age`: the outcome and the reason come from the age result. */
function ageItem(
  rules: RuleConfig,
  result: CandidateResult,
  birthDate: string,
  onTextError: ((ruleId: string) => void) | undefined,
): DriveRuleItem {
  const text = textOf(() => ageRuleText(rules, result.bandId), AGE_RULE, onTextError);
  const value = ageValueText(rules, birthDate);
  switch (result.ageResult) {
    case 'meets':
      return { ruleId: AGE_RULE, outcome: 'meets', reason: null, text, value };
    case 'unknown':
      return { ruleId: AGE_RULE, outcome: 'unknown', reason: 'depends_on_form', text, value };
    default:
      return { ruleId: AGE_RULE, outcome: 'does_not_meet', reason: result.ageResult, text, value };
  }
}

/** `{ years }` of a service rule (P10), else null. */
function paramsOf(rule: EngineRule): Record<string, number> | null {
  const key = ownValue(SERVICE_LIMITS, rule.ruleId);
  const years = typeof key === 'string' && rule.limits !== null ? rule.limits[key] : undefined;
  return typeof years === 'number' ? { years } : null;
}

/** The fields that a rule reads: of the rule `age` and the service rules, those of the age bands. */
function fieldsOfRule(rules: RuleConfig, ruleId: string): string[] {
  if (ruleId === AGE_RULE || Object.hasOwn(SERVICE_LIMITS, ruleId)) {
    return (rules.age?.bands ?? []).flatMap((band) => [
      ...conditionFields(band.when),
      ...(band.serviceFields === undefined
        ? []
        : [band.serviceFields.years, band.serviceFields.months, band.serviceFields.days]),
    ]);
  }
  const rule = rules.eligibility.rules.find((item) => item.id === ruleId);
  return rule === undefined ? [] : [...conditionFields(rule.when), ...conditionFields(rule.check)];
}

/** R1-157: `{ fieldId }` with the last visible answer that a rule with `does_not_meet` reads. */
function answerOf(
  rules: RuleConfig,
  item: DriveRuleItem,
  visibleFields: readonly string[],
  fromProfile: readonly string[],
): { fieldId?: string } {
  if (item.outcome !== 'does_not_meet') return {};
  const read = fieldsOfRule(rules, item.ruleId);
  const answer = rules.form.fields.findLast(
    ({ id }) => read.includes(id) && visibleFields.includes(id) && !fromProfile.includes(id),
  );
  return answer === undefined ? {} : { fieldId: answer.id };
}

function ruleItem(
  rules: RuleConfig,
  rule: EngineRule,
  result: CandidateResult,
  birthDate: string,
  onTextError: ((ruleId: string) => void) | undefined,
  areaNames: AreaNames | undefined,
): DraftRuleItem {
  if (rule.ruleId === AGE_RULE) {
    return { ...ageItem(rules, result, birthDate, onTextError), params: null };
  }
  const base = { ruleId: rule.ruleId, outcome: rule.outcome, reason: null, value: null };
  if (Object.hasOwn(SERVICE_LIMITS, rule.ruleId)) {
    // The engine has no text for the service rules: the portal shows apply.rule.<ruleId> (P10).
    const item: DriveRuleItem = { ...base, text: genericText() };
    return { ...item, params: paramsOf(rule) };
  }
  const item: DriveRuleItem = {
    ...base,
    text: textOf(() => ruleText(rules, rule.ruleId, areaNames), rule.ruleId, onTextError),
  };
  return { ...item, params: null };
}

/** A file of the draft that the store has checked. */
interface CheckedFile {
  slot: string;
  sizeBytes: number;
  contentType: string;
  checkedAt: Date;
}

/** 1 item for each required slot; a file of another slot is not in the list. */
function filesOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
  files: readonly CheckedFile[],
): DraftFile[] {
  return uploadSlotsOf(facts, rules, values).map((slot) => {
    const file = files.find((entry) => entry.slot === slot.slot);
    return {
      slot: slot.slot,
      label: slot.label,
      required: true,
      state: file === undefined ? 'missing' : 'checked',
      sizeBytes: file?.sizeBytes ?? null,
      contentType: file?.contentType ?? null,
      checkedAt: file?.checkedAt.toISOString() ?? null,
      limits: slot.limits,
    };
  });
}

/**
 * The edit after the submit (R1-97, owner answer Q10), with the limits of the edit routes
 * (planEdit, checkState): only a listed field that shows now, and the category only when a pair
 * starts at the category of the candidate. null when nothing is left, or after the last moment.
 * R1-153: also a detail field that does not show now: a new category can need its certificate.
 */
function editWindowOf(
  facts: DriveFacts,
  rules: RuleConfig,
  values: Readonly<Record<string, unknown>>,
  visibleFields: readonly string[],
  editsLeft: number,
  now: Date | undefined,
): DraftEditWindow | null {
  const window = facts.editWindow;
  if (window === null || editsLeft === 0) return null;
  if (now !== undefined && editWindowStateOf(facts, now) === 'closed') return null;
  const category = ownValue(values, EDIT_PROFILE_FIELDS.category);
  const details = detailFieldsOf(rules);
  const fields = rules.form.fields
    .map((field) => field.id)
    .filter(
      (id) =>
        window.fields.includes(id) &&
        (visibleFields.includes(id) || details.has(id)) &&
        (id !== EDIT_PROFILE_FIELDS.category ||
          window.categoryChanges.some((change) => change.from === category)),
    );
  if (!fields.some((id) => visibleFields.includes(id))) return null;
  const { opensAt, closesAt } = window;
  return { opensAt, closesAt, maxEdits: editsLeft, fields };
}

export function buildDraftView(input: {
  facts: DriveFacts;
  rules: RuleConfig;
  window: 'open' | 'upcoming' | 'closed';
  draft: {
    version: number;
    fieldValues: Readonly<Record<string, unknown>>;
    savedSections: readonly string[];
    updatedAt: Date;
    /** The stored column; storedDeclarationsOf keeps only the good entries. */
    declarations: unknown;
  };
  profile: ProfileFormValues;
  birthDate: string;
  files: readonly CheckedFile[];
  /** The names of the profile for the preview. */
  applicant: { name: string; fatherName: string | null; motherName: string | null };
  /** The profile snapshot without profileVersion (R1-61 P12): the same snapshot as `applicant`. */
  draftProfile: DraftProfile;
  /** With it, the view has the state 'submitted'. */
  submitted?: {
    applicationNo: string;
    submittedAt: Date;
    place: string;
    /** As stored in the application row (R1-69). */
    paymentState: PaymentState;
    /** R1-121: the edits that the server still permits. None (the PDF job) or 0: no editWindow. */
    editsLeft?: number;
    /** R1-147: the candidate saved an edit after the submit. */
    edited?: boolean;
  };
  /** The name of the account (planner decision P5). */
  applicantName: string;
  onTextError?: (ruleId: string) => void;
  /** R1-87 P9: the master names for the text of a rule on an area field. */
  areaNames?: AreaNames;
  /** The time of the read: an edit window that is over gives no `editWindow`, and the latest date
   *  of a field with `notFuture` (R1-153). */
  now?: Date;
  /** R1-147: the profile changed after the start of the draft (not used with `submitted`). */
  profileChanged?: boolean;
  /** R1-153: the draft PDF is necessary before the submit (not used with `submitted`). */
  draftPdf?: { fallback: boolean } | undefined;
}): DraftView {
  const { facts, rules, draft, profile, birthDate, onTextError, files, applicant, submitted } =
    input;
  const latestDay = input.now === undefined ? undefined : latestDayOf(facts, input.now);
  // R1-153: the dates of an application passed the check of their day at the submit or at the
  // edit. A read gives no day, so its result never changes later.
  const day = submitted === undefined ? latestDay : undefined;
  const { effective, result } = effectiveValues(rules, draft.fieldValues, profile, day);
  const editsLeft = submitted === undefined ? facts.editWindow?.maxEdits : submitted.editsLeft;
  return {
    driveCode: facts.driveCode,
    configVersion: facts.version,
    version: draft.version,
    state: submitted === undefined ? 'draft' : 'submitted',
    applicationNo: submitted?.applicationNo ?? null,
    submittedAt: submitted?.submittedAt.toISOString() ?? null,
    place: submitted?.place ?? null,
    paymentState: submitted?.paymentState ?? null,
    names: { en: facts.names.en, bn: facts.names.bn },
    advertisementNo: facts.advertisementNo,
    window: input.window,
    closesAt: facts.closesAt,
    editWindow: editWindowOf(
      facts,
      rules,
      effective,
      result.visibleFields,
      editsLeft ?? 0,
      input.now,
    ),
    savedAt: draft.version === 1 ? null : draft.updatedAt.toISOString(),
    form: JSON.parse(JSON.stringify(rules.form)) as FormModel,
    values: effective,
    fromProfile: [...profile.fromProfile],
    allowedOptions: Object.fromEntries(
      Object.entries(profile.allowedOptions).map(([key, codes]) => [key, [...codes]]),
    ),
    visibleFields: [...result.visibleFields],
    sections: sectionStates(rules, draft.savedSections, draft.fieldValues, profile, result),
    eligibility: {
      overall: result.overall,
      rules: result.rules.map((rule) => {
        const item = ruleItem(rules, rule, result, birthDate, onTextError, input.areaNames);
        return { ...item, ...answerOf(rules, item, result.visibleFields, profile.fromProfile) };
      }),
    },
    fee: 'rowId' in result.fee ? { onlinePaise: result.fee.online } : null,
    uploads: JSON.parse(JSON.stringify(facts.uploads)) as UploadFacts,
    files: filesOf(facts, rules, effective, files),
    applicant: {
      name: applicant.name,
      fatherName: applicant.fatherName,
      motherName: applicant.motherName,
    },
    // A copy: the view holds no object of the input.
    profile: JSON.parse(JSON.stringify(input.draftProfile)) as DraftProfile,
    checklist: checklistOf({
      previewChecklist: facts.previewChecklist,
      rules,
      visibleFields: result.visibleFields,
      community: input.draftProfile.personal.community,
    }),
    declaration: declarationOf(facts, rules),
    declarations: storedDeclarationsOf(draft.declarations),
    documents: documentRowsOf(facts, rules, effective),
    applicantName: input.applicantName,
    ...(latestDay === undefined ? {} : { latestDay }),
    ...(profile.examYears === undefined ? {} : { examYears: { ...profile.examYears } }),
    ...(submitted === undefined && input.draftPdf !== undefined
      ? { draftPdf: { fallback: input.draftPdf.fallback } }
      : {}),
    ...(submitted?.edited === true ? { edited: true } : {}),
    ...(submitted === undefined && input.profileChanged === true ? { profileChanged: true } : {}),
  };
}
