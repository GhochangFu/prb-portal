// The field IDs of the drive forms that the application record reads (R1-16, planner decision P5).
// They are here, next to PROFILE_FIELDS, because the sources of @prb/application and of the API
// module contain no field ID (TC-R1-14-54).

/** The field IDs of the drive forms that the application record reads (R1-16). */
export const STANDARD_FIELDS = {
  post: 'post_option',
  paperLanguage: 'paper_language',
  serviceGroup: 'service_group',
  /** The 1 list of the horizontal categories of a drive of 2026 (R1-164). It is in place of the
   *  fields serviceGroup, mspClaim and exemptedCategory. */
  horizontal: 'horizontal',
  /** The yes/no claim field of the MSP quota (Meritorious Sports Person). Its checklist entry
   *  gives a box of the kind 'sportsPerson' (R1-61 P22). */
  mspClaim: 'msp',
  /** The yes/no claim field of the sports quota (column is_sports). No drive of 2023 or 2024 has
   *  it, so their is_sports is false. */
  sportsClaim: 'sports',
  /** The yes/no field of a pending criminal case (R1-61 P13). Its answer chooses the wording of
   *  item (d) of the declaration sets `*_v2`. */
  criminalCase: 'criminal_case',
  /** The yes/no field of the exempted category (R1-61 P22). Its checklist entry gives a box of the
   *  kind 'exempted'. */
  exemptedCategory: 'nco',
} as const;

/** The prefix of a post preference field after the first: post_pref_2, post_pref_3, ... */
const POST_PREFERENCE_PREFIX = 'post_pref_';

/** The field of the post preference of a rank (column post_preferences, design §6.3): rank 1 is
 *  the post field, rank n >= 2 is post_pref_<n>. */
export function postPreferenceFieldOf(rank: number): string {
  if (!Number.isSafeInteger(rank) || rank < 1) throw new RangeError('rank must be 1 or more');
  return rank === 1 ? STANDARD_FIELDS.post : `${POST_PREFERENCE_PREFIX}${String(rank)}`;
}

/** The option codes of the field serviceGroup that have a typed column. */
export const SERVICE_GROUP_CODES = {
  exServiceman: 'E',
  homeGuard: 'H',
  civicVolunteer: 'C',
} as const;

/** The option codes of the field horizontal that the application record reads (R1-164). */
export const HORIZONTAL_CODES = {
  exServiceman: 'exsm',
  homeGuardOrNvf: 'hgnvf',
  sportsPerson: 'msp',
} as const;

/** The value of the field serviceGroup or, when the form has no such value, the service group of the
 *  horizontal category. Home Guard and NVF are 1 category there: the code of a home guard. */
export function serviceGroupOf(serviceGroup: unknown, horizontal: unknown): unknown {
  if (serviceGroup !== undefined && serviceGroup !== null) return serviceGroup;
  if (horizontal === HORIZONTAL_CODES.exServiceman) return SERVICE_GROUP_CODES.exServiceman;
  if (horizontal === HORIZONTAL_CODES.homeGuardOrNvf) return SERVICE_GROUP_CODES.homeGuard;
  return serviceGroup;
}
