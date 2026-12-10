// The check of the answer of GET /candidate/v1/drives where the portal receives it (item gate of
// R1-13): the portal does not cast an answer of another shape, for example during a deployment
// with 2 versions of the API.
import { z } from 'zod';
import type { DriveListResponse } from './types.js';

const localText = z.strictObject({ en: z.string(), bn: z.string() });

const ruleItem = z.strictObject({
  ruleId: z.string(),
  outcome: z.enum(['meets', 'does_not_meet', 'unknown']),
  reason: z
    .enum(['over_age', 'under_age', 'no_band', 'depends_on_claim', 'depends_on_form'])
    .nullable(),
  text: localText,
  value: localText.nullable(),
});

const driveItem = z.strictObject({
  driveCode: z.string(),
  version: z.number().int().positive(),
  names: localText,
  advertisementNo: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  window: z.enum(['open', 'upcoming']),
  eligibility: z.strictObject({
    overall: z.enum(['eligible', 'not_eligible', 'unknown', 'profile_incomplete']),
    missingSections: z.array(z.enum(['personal', 'address', 'education', 'languages'])),
    rules: z.array(ruleItem),
  }),
  fee: z.strictObject({ onlinePaise: z.number().int().nonnegative() }).nullable(),
  canStart: z.boolean(),
});

const driveListResponse = z.strictObject({ drives: z.array(driveItem) });

/** The answer, or `null` when it has another shape. */
export function parseDriveListResponse(value: unknown): DriveListResponse | null {
  const result = driveListResponse.safeParse(value);
  return result.success ? result.data : null;
}
