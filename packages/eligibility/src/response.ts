// The check of the answer of GET /candidate/v1/drives where the portal receives it (item gate of
// R1-13): the portal does not cast an answer of another shape. During a deployment with 2 versions
// of the API, a key that the newer API adds is dropped (z.object), not refused; the enums stay
// strict. The date-times must have an offset, because the page formats them.
import { z } from 'zod';
import type { DriveListResponse } from './types.js';

const localText = z.object({ en: z.string(), bn: z.string() });

const ruleItem = z.object({
  ruleId: z.string(),
  outcome: z.enum(['meets', 'does_not_meet', 'unknown']),
  reason: z
    .enum(['over_age', 'under_age', 'no_band', 'depends_on_claim', 'depends_on_form'])
    .nullable(),
  text: localText,
  value: localText.nullable(),
});

const driveItem = z.object({
  driveCode: z.string(),
  version: z.number().int().positive(),
  names: localText,
  advertisementNo: z.string(),
  opensAt: z.iso.datetime({ offset: true }),
  closesAt: z.iso.datetime({ offset: true }),
  window: z.enum(['open', 'upcoming']),
  eligibility: z.object({
    overall: z.enum(['eligible', 'not_eligible', 'unknown', 'profile_incomplete']),
    missingSections: z.array(z.enum(['personal', 'address', 'education', 'languages'])),
    rules: z.array(ruleItem),
  }),
  fee: z.object({ onlinePaise: z.number().int().nonnegative() }).nullable(),
  canStart: z.boolean(),
  // R1-67. An older API has no key: the check gives null, so the portal reads 1 type.
  categoryLabel: localText.nullable().default(null),
});

const driveListResponse = z.object({ drives: z.array(driveItem) });

/** The answer, or `null` when it has another shape. */
export function parseDriveListResponse(value: unknown): DriveListResponse | null {
  const result = driveListResponse.safeParse(value);
  return result.success ? result.data : null;
}
