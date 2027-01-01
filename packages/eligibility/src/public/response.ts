// The check of the answer of GET /candidate/v1/public/drives where the portal receives it (R1-97).
// As parseDriveListResponse: a key that a newer API adds is dropped; the enums stay strict.
import { z } from 'zod';
import type { PublicAdvertisementsResponse, PublicDrivesResponse } from './types.js';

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

const localText = z.object({ en: z.string(), bn: z.string() });

const driveFacts = dates.extend({
  driveCode: z.string(),
  names: localText,
  advertisementNo: z.string(),
  fee: z.object({ minPaise: count, maxPaise: count }).nullable(),
  editWindow: dates.nullable(),
  uploads: z.object({ photo: imageRule, signature: imageRule, documents: z.array(documentRule) }),
  newVersionAt: dateTime.nullable(),
});

const publicDrive = driveFacts.extend({
  window: z.enum(['open', 'upcoming', 'closed']),
  editWindow: dates.extend({ state: z.enum(['not_open', 'open']) }).nullable(),
});

const publicDrivesResponse = z.object({ now: dateTime, drives: z.array(publicDrive) });

/** The answer, or `null` when it has another shape. */
export function parsePublicDrivesResponse(value: unknown): PublicDrivesResponse | null {
  const result = publicDrivesResponse.safeParse(value);
  return result.success ? result.data : null;
}

const publicAdvertisement = driveFacts.extend({
  ageOn: z.iso.date().nullable(),
  ages: z.array(
    z.object({
      who: localText.nullable(),
      minYears: count,
      maxYears: count,
      minServiceYears: count.nullable(),
      minAgeAfterService: count.nullable(),
      note: localText.optional(),
    }),
  ),
  fees: z.array(z.object({ who: localText.nullable(), paise: count.nullable() })),
  choices: z.array(z.object({ label: localText, options: z.array(localText) })),
  rules: z.array(localText),
  moreRules: z.boolean(),
  documents: z.array(
    z.object({
      label: localText,
      when: localText.nullable(),
      caption: localText.optional(),
      note: localText.optional(),
      file: documentRule,
    }),
  ),
  posts: z.array(z.object({ names: localText, total: count })),
  // An API before R1-131 does not have the key.
  officialPdf: z.object({ sizeBytes: count, publishedAt: dateTime }).nullable().default(null),
  // An API before R1-144 does not have the key.
  configVersion: z.number().int().positive().nullable().default(null),
});

const publicAdvertisementsResponse = z.object({
  now: dateTime,
  advertisements: z.array(publicAdvertisement),
});

/** R1-103: the answer of GET /candidate/v1/public/advertisements, or `null` as above. */
export function parsePublicAdvertisementsResponse(
  value: unknown,
): PublicAdvertisementsResponse | null {
  const result = publicAdvertisementsResponse.safeParse(value);
  return result.success ? result.data : null;
}
