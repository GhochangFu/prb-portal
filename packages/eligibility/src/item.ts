import type { DriveFacts } from '@prb/drives';
import type { LocalText, RuleConfig } from '@prb/rules';
import { categoryLabelOf } from './mapping.js';
import type { ExamYears } from './mapping.js';
import { precheckDrive } from './precheck.js';
import type { PrecheckRule } from './precheck.js';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText, ruleText } from './texts.js';
import type { AreaNames } from './texts.js';
import type { DriveListItem, DriveRuleItem, DriveWindow, ProfileSection } from './types.js';
import { canStartOf } from './window.js';

export interface ProfileInput {
  dateOfBirth: string;
  gender: string | null;
  category: string | null;
  permanentStateCode: string | null;
  /** R1-87: the master code of the district of the permanent address, else null. */
  permanentDistrictCode: string | null;
  /** R1-87: the master code of the subdivision of the permanent address, else null. */
  permanentSubdivisionCode: string | null;
  /** R1-152: the year of pass of the 3 levels, for the form of a draft. */
  examYears?: ExamYears;
  /** ProfileView.completeSections */
  completeSections: readonly string[];
  /** ProfileView.pendingSections (R1-61 rule D5). The start rule does not use it; the final submit
   *  refuses a profile with a pending section. */
  pendingSections: readonly string[];
}

/** The sections of the answer, in their order. `contact` is not a section here. */
const SECTIONS: readonly ProfileSection[] = ['personal', 'address', 'education', 'languages'];

/** The sections that decide `profile_incomplete` (Q1). */
export const REQUIRED_SECTIONS: readonly ProfileSection[] = ['personal', 'address'];

const AGE_RULE = 'age';

/** In the order personal, address, education, languages. `contact` is not a section here. */
export function missingSectionsOf(completeSections: readonly string[]): ProfileSection[] {
  return SECTIONS.filter((section) => !completeSections.includes(section));
}

/** The text of a rule; the generic text when the package cannot make it (P7). */
function textOf(make: () => LocalText, ruleId: string, onTextError?: (id: string) => void) {
  try {
    return make();
  } catch {
    onTextError?.(ruleId);
    return GENERIC_RULE_TEXT;
  }
}

function ruleItem(
  rules: RuleConfig,
  rule: PrecheckRule,
  dateOfBirth: string,
  onTextError?: (ruleId: string) => void,
  areaNames?: AreaNames,
): DriveRuleItem {
  const base = { ruleId: rule.ruleId, outcome: rule.outcome, reason: rule.reason };
  if (rule.ruleId === AGE_RULE) {
    return {
      ...base,
      text: textOf(() => ageRuleText(rules, rule.bandId), rule.ruleId, onTextError),
      value: ageValueText(rules, dateOfBirth),
    };
  }
  if (rules.eligibility.rules.some((entry) => entry.id === rule.ruleId)) {
    return {
      ...base,
      text: textOf(() => ruleText(rules, rule.ruleId, areaNames), rule.ruleId, onTextError),
      value: null,
    };
  }
  return { ...base, text: GENERIC_RULE_TEXT, value: null };
}

/**
 * 1 item of the answer. Never throws. onTextError: a rule got the generic text (P7).
 * areaNames: the master names for the text of a rule on an area field (R1-87 P9).
 */
export function buildDriveItem(
  drive: { facts: DriveFacts; rules: RuleConfig },
  profile: ProfileInput,
  window: DriveWindow,
  onTextError?: (ruleId: string) => void,
  areaNames?: AreaNames,
): DriveListItem {
  const { facts, rules } = drive;
  const missingSections = missingSectionsOf(profile.completeSections);
  const head = {
    driveCode: facts.driveCode,
    version: facts.version,
    names: { en: facts.names.en, bn: facts.names.bn },
    advertisementNo: facts.advertisementNo,
    opensAt: facts.opensAt,
    closesAt: facts.closesAt,
    window,
  };
  const { gender, category, permanentStateCode } = profile;
  if (
    REQUIRED_SECTIONS.some((section) => missingSections.includes(section)) ||
    gender === null ||
    category === null ||
    permanentStateCode === null
  ) {
    return {
      ...head,
      eligibility: { overall: 'profile_incomplete', missingSections, rules: [] },
      fee: null,
      canStart: false,
      categoryLabel: null,
    };
  }
  const result = precheckDrive(rules, {
    dateOfBirth: profile.dateOfBirth,
    gender,
    category,
    permanentStateCode,
    permanentDistrictCode: profile.permanentDistrictCode,
    permanentSubdivisionCode: profile.permanentSubdivisionCode,
  });
  return {
    ...head,
    eligibility: {
      overall: result.overall,
      missingSections,
      rules: result.rules.map((rule) =>
        ruleItem(rules, rule, profile.dateOfBirth, onTextError, areaNames),
      ),
    },
    fee: result.onlinePaise === null ? null : { onlinePaise: result.onlinePaise },
    canStart: canStartOf(window, result.overall),
    categoryLabel: categoryLabelOf(rules, category),
  };
}
