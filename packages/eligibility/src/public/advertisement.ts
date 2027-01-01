// The public facts of 1 advertisement (R1-103): the age limits, the fee rows, who can apply, the
// rules, the documents and the posts, in words. As drive.ts: each key is made by name, so a new key
// of the drive file does not become public by accident.
import { documentUploadRule } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import { conditionFields, evaluateCondition } from '@prb/rules';
import type {
  AgeBand,
  Condition,
  DocumentConfig,
  FieldConfig,
  LocalText,
  RuleConfig,
} from '@prb/rules';
import { EWS_LABEL, PROFILE_FIELDS, fieldOf, hasOption } from '../mapping.js';
import { RuleTextError, conditionText, ruleText, serviceRunText } from '../texts.js';
import type { AreaNames, RuleTextCause } from '../texts.js';
import { windowOf } from '../window.js';
import { shortBands } from './ages.js';
import { documentRuleOf, editDatesOf, publicFactsOf } from './drive.js';
import type {
  PublicAdvertisement,
  PublicAdvertisementFacts,
  PublicChoice,
  PublicOfficialPdf,
} from './types.js';

/** The group of a row whose condition has no text. The page then says that it has not each rule. */
export const GENERIC_GROUP_TEXT: LocalText = {
  en: 'A group that the application form shows',
  bn: 'আবেদনপত্রে দেখানো একটি শ্রেণি',
};

/** A rule, a band, a row or a document with no text. It has no value of the drive file. */
export interface LeftOutRule {
  id: string;
  cause: RuleTextCause;
}

export interface AdvertisementResult {
  advertisement: PublicAdvertisementFacts;
  /** The rules with no text, for the log. */
  leftOut: LeftOutRule[];
}

type FeeRow = RuleConfig['fee']['rows'][number];
type PickList = Extract<FieldConfig, { type: 'pick_list' }>;

function textOf({ en, bn }: LocalText): LocalText {
  return { en, bn };
}

/** The fee rows up to and with the first one for each candidate: a later row never applies. */
function reachableFees(rows: readonly FeeRow[]): readonly FeeRow[] {
  const last = rows.findIndex((row) => row.when === undefined);
  return last === -1 ? rows : rows.slice(0, last + 1);
}

/**
 * The bands that can apply (`evaluateAge` of @prb/rules). After a band for each candidate with a
 * service rule, only a band with no service rule can apply, inside its age limits. After a band for
 * each candidate with no service rule, no band can apply.
 */
function reachableBands(bands: readonly AgeBand[]): AgeBand[] {
  const reachable: AgeBand[] = [];
  let serviceForAll = false;
  for (const band of bands) {
    const service = band.minService !== undefined || band.minAgeAfterService !== undefined;
    if (service && serviceForAll) continue;
    reachable.push(band);
    if (band.when !== undefined) continue;
    if (!service) break;
    serviceForAll = true;
  }
  return reachable;
}

/** True when the condition reads only this field and refuses its value (R1-145). */
function refuses(check: Condition, fieldId: string, code: string): boolean {
  return (
    conditionFields(check).every((id) => id === fieldId) &&
    evaluateCondition(check, new Map([[fieldId, code]])) === false
  );
}

/** A rule on this option refuses 1 of the codes of the limit: the rule has the exact condition. */
function hasExactRule(
  rules: RuleConfig,
  field: PickList,
  limit: PickList,
  option: string,
  codes: readonly string[],
): boolean {
  return rules.eligibility.rules.some(
    ({ when, check }) =>
      conditionFields(when).includes(field.id) &&
      evaluateCondition(when, new Map([[field.id, option]])) !== false &&
      codes.some((code) => refuses(check, limit.id, code)),
  );
}

/**
 * The options of a list that a candidate can have: not those that a rule refuses for each candidate
 * (R1-145). An option of a limited list has the values that permit it in brackets, but not when a
 * rule has the exact condition: the page shows that rule.
 */
function optionsOf(
  rules: RuleConfig,
  field: PickList,
  limit: FieldConfig | undefined,
): LocalText[] {
  const shown = field.options.filter(
    ({ code }) =>
      !rules.eligibility.rules.some(
        ({ when, check }) => when === undefined && refuses(check, field.id, code),
      ),
  );
  return shown.map(({ code, label, allowedFor }) => {
    if (
      allowedFor === undefined ||
      limit?.type !== 'pick_list' ||
      hasExactRule(rules, field, limit, code, allowedFor)
    ) {
      return textOf(label);
    }
    const labels = limit.options.filter((option) => allowedFor.includes(option.code));
    const named = (lang: 'en' | 'bn'): string =>
      `${label[lang]} (${labels.map((option) => option.label[lang]).join(', ')})`;
    return { en: named('en'), bn: named('bn') };
  });
}

/** R1-153: the line of a drive with an issue date that cannot be in the future. */
const NOT_FUTURE_TEXT: LocalText = {
  en: 'The issue date of a certificate cannot be in the future',
  bn: 'শংসাপত্র প্রদানের তারিখ ভবিষ্যতের হতে পারে না',
};

/** The genders, the categories and each required list that a category or a gender limits. */
function choicesOf(rules: RuleConfig): PublicChoice[] {
  const choices: PublicChoice[] = [];
  for (const id of [PROFILE_FIELDS.gender, PROFILE_FIELDS.category]) {
    const field = fieldOf(rules, id);
    if (field?.type !== 'pick_list') continue;
    const options = optionsOf(rules, field, undefined);
    // A drive with the yes/no field ews has no option for it (as categoryLabelOf).
    if (
      id === PROFILE_FIELDS.category &&
      !hasOption(field, 'E') &&
      fieldOf(rules, PROFILE_FIELDS.ews)?.type === 'yes_no'
    ) {
      options.push(textOf(EWS_LABEL));
    }
    choices.push({ label: textOf(field.label), options });
  }
  for (const field of rules.form.fields) {
    if (field.type === 'pick_list' && field.required && field.limitBy !== undefined) {
      const options = optionsOf(rules, field, fieldOf(rules, field.limitBy));
      choices.push({ label: textOf(field.label), options });
    }
  }
  return choices;
}

/**
 * The public facts of the advertisement. `newVersionAt`: as `publicFactsOf`. A drive with a rule on
 * an area needs `areaNames`; without them, the rules on the area are in `leftOut`.
 * `officialPdf`: it is not a part of the drive file (R1-131).
 */
export function publicAdvertisementOf(
  facts: DriveFacts,
  rules: RuleConfig,
  newVersionAt: string | null,
  areaNames?: AreaNames,
  officialPdf: PublicOfficialPdf | null = null,
): AdvertisementResult {
  const leftOut: LeftOutRule[] = [];
  /** The text, or null when it cannot be made. */
  const tryText = (id: string, make: () => LocalText): LocalText | null => {
    try {
      return make();
    } catch (error) {
      if (!(error instanceof RuleTextError)) throw error;
      leftOut.push({ id, cause: error.cause });
      return null;
    }
  };
  const groupOf = (id: string, when: Condition | undefined): LocalText | null =>
    when === undefined
      ? null
      : (tryText(id, () => conditionText(rules, id, when, areaNames)) ??
        textOf(GENERIC_GROUP_TEXT));

  // R1-169: each candidate can read the page, so the note has its condition in front.
  const noteOf = ({ id, note }: DocumentConfig): { note?: LocalText } => {
    const when = groupOf(id, note?.when);
    if (note === undefined || when === null) return {};
    return {
      note: { en: `${when.en}: ${note.text.en}`, bn: `${when.bn}: ${note.text.bn}` },
    };
  };

  const ages = shortBands(reachableBands(rules.age?.bands ?? [])).map(({ band, run }) => ({
    who: groupOf(band.id, band.when),
    minYears: band.minYears,
    maxYears: band.maxYears,
    minServiceYears: band.minService?.years ?? null,
    minAgeAfterService: band.minAgeAfterService ?? null,
    ...(run === undefined ? {} : { note: serviceRunText(run) }),
  }));
  const fees = reachableFees(rules.fee.rows).map((row) => {
    const { online } = row.channels;
    return {
      who: groupOf(row.id, row.when),
      paise: online === undefined ? null : row.applicationFee + row.processingCharge + online,
    };
  });
  const texts = rules.eligibility.rules
    .map((rule) => tryText(rule.id, () => ruleText(rules, rule.id, areaNames)))
    .filter((text) => text !== null);
  // R1-153: the setting `notFuture` is on the field and not in the rules. It has 1 line.
  if (rules.form.fields.some((field) => field.type === 'date' && field.notFuture === true)) {
    texts.push(textOf(NOT_FUTURE_TEXT));
  }
  const documents = rules.documents.map((document) => ({
    label: textOf(document.label),
    when: groupOf(document.id, document.requiredIf),
    ...(document.caption === undefined ? {} : { caption: textOf(document.caption) }),
    ...noteOf(document),
    file: documentRuleOf(documentUploadRule(facts.uploads, document)),
  }));

  return {
    advertisement: {
      ...publicFactsOf(facts, rules, newVersionAt),
      ageOn: rules.age?.referenceDate ?? null,
      ages,
      fees,
      choices: choicesOf(rules),
      rules: texts,
      moreRules: leftOut.length > 0,
      documents,
      posts: (facts.posts ?? []).map(({ names, total }) => ({ names: textOf(names), total })),
      officialPdf,
      configVersion: facts.version,
    },
    leftOut,
  };
}

/** The advertisement at a time. A closed drive and a closed edit window stay, with their state. */
export function publicAdvertisementAt(
  facts: PublicAdvertisementFacts,
  now: Date,
): PublicAdvertisement {
  const edit = facts.editWindow;
  const state = edit === null ? null : windowOf(edit, now);
  return {
    ...facts,
    window: windowOf(facts, now),
    editWindow:
      edit === null || state === null
        ? null
        : { ...editDatesOf(edit), state: state === 'upcoming' ? 'not_open' : state },
  };
}
