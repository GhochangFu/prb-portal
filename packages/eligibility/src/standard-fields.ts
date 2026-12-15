// The field IDs of the drive forms that the application record reads (R1-16, planner decision P5).
// They are here, next to PROFILE_FIELDS, because the sources of @prb/application and of the API
// module contain no field ID (TC-R1-14-54).

/** The field IDs of the drive forms that the application record reads (R1-16). */
export const STANDARD_FIELDS = {
  post: 'post_option',
  paperLanguage: 'paper_language',
  serviceGroup: 'service_group',
  /** The yes/no claim field of the MSP quota. */
  mspClaim: 'msp',
} as const;

/** The option codes of the field serviceGroup that have a typed column. */
export const SERVICE_GROUP_CODES = {
  exServiceman: 'E',
  homeGuard: 'H',
  civicVolunteer: 'C',
} as const;
