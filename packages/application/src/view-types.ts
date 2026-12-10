// The types of the answer of the draft routes. They are in the entry `./form`, so this file
// imports only @prb/rules (view.ts checks that a rule item is a DriveRuleItem of R1-13).
import type { LocalText } from '@prb/rules';
import type { DraftValues, FormModel, SectionState } from './types.js';

/** A rule row of the view: the rule item of R1-13 plus `params` (P10). */
export interface DraftRuleItem {
  ruleId: string;
  outcome: 'meets' | 'does_not_meet' | 'unknown';
  reason: 'over_age' | 'under_age' | 'no_band' | 'depends_on_claim' | 'depends_on_form' | null;
  text: LocalText;
  value: LocalText | null;
  /** `{ years }` for min_service and min_age_after_service, else null. */
  params: Record<string, number> | null;
}

/** The answer of the draft routes. */
export interface DraftView {
  driveCode: string;
  configVersion: number;
  version: number;
  state: 'draft';
  names: { en: string; bn: string };
  advertisementNo: string;
  window: 'open' | 'upcoming' | 'closed';
  closesAt: string;
  savedAt: string | null;
  form: FormModel;
  values: DraftValues;
  fromProfile: string[];
  allowedOptions: Record<string, string[]>;
  visibleFields: string[];
  sections: { id: string; state: SectionState }[];
  eligibility: { overall: 'eligible' | 'not_eligible' | 'unknown'; rules: DraftRuleItem[] };
  fee: { onlinePaise: number } | null;
}
