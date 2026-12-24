import type { LocalText } from '@prb/rules';

export type ProfileSection = 'personal' | 'address' | 'education' | 'languages';
export type DriveWindow = 'open' | 'upcoming';
export type Overall = 'eligible' | 'not_eligible' | 'unknown' | 'profile_incomplete';
export type RuleOutcome = 'meets' | 'does_not_meet' | 'unknown';
export type Reason = 'over_age' | 'under_age' | 'no_band' | 'depends_on_claim' | 'depends_on_form';

/** 1 rule row of the answer. The key order is the order of the proposed response. */
export interface DriveRuleItem {
  ruleId: string;
  outcome: RuleOutcome;
  reason: Reason | null;
  text: LocalText;
  value: LocalText | null;
}

/** 1 drive of the answer of GET /candidate/v1/drives. */
export interface DriveListItem {
  driveCode: string;
  version: number;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  window: DriveWindow;
  eligibility: { overall: Overall; missingSections: ProfileSection[]; rules: DriveRuleItem[] };
  fee: { onlinePaise: number } | null;
  canStart: boolean;
  /**
   * The label of the option of the drive field `category` for the profile category of the account
   * (R1-67). null: the profile is not complete, the drive has no pick-list `category`, no option
   * matches, or 2 or more option codes apply (OBC on a past drive with A and B and no O).
   * R1-95: the profile category EWS gives the text EWS of the application form.
   */
  categoryLabel: LocalText | null;
}

export interface DriveListResponse {
  drives: DriveListItem[];
}
