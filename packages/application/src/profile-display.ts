// R1-93 (owner decision 2026-12-21, point 2): the profile lines of the category in the application
// form. A profile category EWS maps to the drive values category G (or E) and ews true
// (@prb/eligibility driveValuesOf). The form shows 1 line "Category: EWS" and no separate EWS line.
// The stored values do not change. Safe for the browser: no import.

/** The field IDs of the drive forms for the category and the EWS answer (PROFILE_FIELDS of
 *  @prb/eligibility; a unit test checks that they are the same). */
export const PROFILE_DISPLAY_FIELDS = { category: 'category', ews: 'ews' } as const;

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
  const ews = view.profile.personal.category === EWS_PROFILE_CATEGORY;
  const category = ews && view.fromProfile.includes(PROFILE_DISPLAY_FIELDS.category);
  return {
    categoryEws: category,
    hidden:
      category && view.fromProfile.includes(PROFILE_DISPLAY_FIELDS.ews)
        ? [PROFILE_DISPLAY_FIELDS.ews]
        : [],
  };
}
