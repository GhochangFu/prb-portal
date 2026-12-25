// The public facts of 1 advertisement (R1-103): the age limits, the fee rows, who can apply, the
// rules, the documents and the posts, in words. As drive.ts: each key is made by name, so a new key
// of the drive file does not become public by accident.
import { documentUploadRule } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { AgeBand, Condition, FieldConfig, LocalText, RuleConfig } from '@prb/rules';
import { EWS_LABEL, PROFILE_FIELDS, fieldOf, hasOption } from '../mapping.js';
import { RuleTextError, conditionText, ruleText } from '../texts.js';
import type { AreaNames, RuleTextCause } from '../texts.js';
import { windowOf } from '../window.js';
import { documentRuleOf, editDatesOf, publicFactsOf } from './drive.js';
import type { PublicAdvertisement, PublicAdvertisementFacts, PublicChoice } from './types.js';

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

type PickList = Extract<FieldConfig, { type: 'pick_list' }>;

function textOf({ en, bn }: LocalText): LocalText {
  return { en, bn };
}

/** The rows up to and with the first one that fits each candidate: a later row never applies. */
function reachable<T>(rows: readonly T[], fitsAll: (row: T) => boolean): readonly T[] {
  const last = rows.findIndex(fitsAll);
  return last === -1 ? rows : rows.slice(0, last + 1);
}

/** A band with a service rule does not end the list: with too little service, a later one applies. */
function bandFitsAll(band: AgeBand): boolean {
  return (
    band.when === undefined &&
    band.minService === undefined &&
    band.minAgeAfterService === undefined
  );
}

/** The options of a list. An option of a limited list has the values that permit it in brackets. */
function optionsOf(field: PickList, limit: FieldConfig | undefined): LocalText[] {
  return field.options.map(({ label, allowedFor }) => {
    if (allowedFor === undefined || limit?.type !== 'pick_list') return textOf(label);
    const labels = limit.options.filter((option) => allowedFor.includes(option.code));
    const named = (lang: 'en' | 'bn'): string =>
      `${label[lang]} (${labels.map((option) => option.label[lang]).join(', ')})`;
    return { en: named('en'), bn: named('bn') };
  });
}

/** The genders, the categories and each required list that a category or a gender limits. */
function choicesOf(rules: RuleConfig): PublicChoice[] {
  const choices: PublicChoice[] = [];
  for (const id of [PROFILE_FIELDS.gender, PROFILE_FIELDS.category]) {
    const field = fieldOf(rules, id);
    if (field?.type !== 'pick_list') continue;
    const options = optionsOf(field, undefined);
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
      const options = optionsOf(field, fieldOf(rules, field.limitBy));
      choices.push({ label: textOf(field.label), options });
    }
  }
  return choices;
}

/**
 * The public facts of the advertisement. `newVersionAt`: as `publicFactsOf`. A drive with a rule on
 * an area needs `areaNames`; without them, the rules on the area are in `leftOut`.
 */
export function publicAdvertisementOf(
  facts: DriveFacts,
  rules: RuleConfig,
  newVersionAt: string | null,
  areaNames?: AreaNames,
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

  const ages = reachable(rules.age?.bands ?? [], bandFitsAll).map((band) => ({
    who: groupOf(band.id, band.when),
    minYears: band.minYears,
    maxYears: band.maxYears,
    minServiceYears: band.minService?.years ?? null,
    minAgeAfterService: band.minAgeAfterService ?? null,
  }));
  const fees = reachable(rules.fee.rows, (row) => row.when === undefined).map((row) => {
    const { online } = row.channels;
    return {
      who: groupOf(row.id, row.when),
      paise: online === undefined ? null : row.applicationFee + row.processingCharge + online,
    };
  });
  const texts = rules.eligibility.rules
    .map((rule) => tryText(rule.id, () => ruleText(rules, rule.id, areaNames)))
    .filter((text) => text !== null);
  const documents = rules.documents.map((document) => ({
    label: textOf(document.label),
    when: groupOf(document.id, document.requiredIf),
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
