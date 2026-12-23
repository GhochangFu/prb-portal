// The check of the answer of GET /candidate/v1/public/drives where the portal receives it (R1-97).
// As parseDriveListResponse: a key that a newer API adds is dropped; the enums stay strict.
import { z } from 'zod';
import type { PublicDrivesResponse } from './types.js';

const dateTime = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const documentRule = z.object({
  contentTypes: z.array(z.string()),
  minBytes: count,
  maxBytes: count,
});
const imageRule = documentRule.extend({ widthPx: count, heightPx: count });
const dates = z.object({
  opensAt: dateTime,
  closesAt: dateTime,
  opensAtInstant: dateTime,
  closesAtInstant: dateTime,
});

const publicDrive = dates.extend({
  driveCode: z.string(),
  names: z.object({ en: z.string(), bn: z.string() }),
  advertisementNo: z.string(),
  window: z.enum(['open', 'upcoming', 'closed']),
  fee: z.object({ minPaise: count, maxPaise: count }).nullable(),
  editWindow: dates.extend({ state: z.enum(['not_open', 'open']) }).nullable(),
  uploads: z.object({ photo: imageRule, signature: imageRule, documents: documentRule.nullable() }),
  newVersionAt: dateTime.nullable(),
});

const publicDrivesResponse = z.object({ now: dateTime, drives: z.array(publicDrive) });

/** The answer, or `null` when it has another shape. */
export function parsePublicDrivesResponse(value: unknown): PublicDrivesResponse | null {
  const result = publicDrivesResponse.safeParse(value);
  return result.success ? result.data : null;
}
