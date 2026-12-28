// R1-93 (owner decision 2026-12-21, point 2): the profile lines of the category in the application
// form. A profile category EWS maps to the drive values category G (or E) and ews true
// (@prb/eligibility driveValuesOf). The form shows 1 line "Category: EWS" and no separate EWS line.
// The stored values do not change. Safe for the browser.
import { PROFILE_DISPLAY_FIELDS } from '@prb/drives';

// The field IDs of the drive forms for the category and the EWS answer (in @prb/drives: no source
// of the application draft names a field ID, TC-R1-14-54).
export { PROFILE_DISPLAY_FIELDS };

/** The profile category that shows as the category EWS. */
const EWS_PROFILE_CATEGORY = 'EWS';

export interface ProfileDisplay {
  /** True: the category line shows the text of EWS in place of the option label. */
  categoryEws: boolean;
  /** The IDs of the profile fields that do not show. */
  hidden: string[];
}

/**
 * The display of the profile lines of the category. A profile category EWS with the category from
 * the profile gives categoryEws true and, when the ews answer also comes from the profile, hidden
 * ['ews']. Another category gives no change. Never throws.
 */
export function profileDisplayOf(view: {
  fromProfile: readonly string[];
  profile: { personal: { category: string | null } };
}): ProfileDisplay {
  const isEwsProfile = view.profile.personal.category === EWS_PROFILE_CATEGORY;
  const category = isEwsProfile && view.fromProfile.includes(PROFILE_DISPLAY_FIELDS.category);
  return {
    categoryEws: category,
    hidden:
      category && view.fromProfile.includes(PROFILE_DISPLAY_FIELDS.ewsAnswer)
        ? [PROFILE_DISPLAY_FIELDS.ewsAnswer]
        : [],
  };
}

/**
 * R1-142 (owner decision of 2026-12-28): the ID of the community question of a drive, which shows
 * beside the category: the first pick-list that the category limits (`limitBy`), or null.
 */
export function communityFieldOf(
  fields: readonly { id: string; type: string; limitBy?: string | undefined }[],
): string | null {
  const found = fields.find(
    (field) => field.type === 'pick_list' && field.limitBy === PROFILE_DISPLAY_FIELDS.category,
  );
  return found?.id ?? null;
}
