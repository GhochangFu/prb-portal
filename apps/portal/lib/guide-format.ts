// The form of guide.json (R1-144): the guide "How to apply" of 1 drive. The script of
// apps/portal/guide writes the file, and the portal reads it. The 2 use this check. Each value goes
// into the public page, so the check is strict: no unknown key, and only plain file names.
//
// The browser gets only the types of this file: the values are for the server and for the script.
import { z } from 'zod';

export const GUIDE_FORMAT_VERSION = 1;

/** The name of the file in the folder of the drive. */
export const GUIDE_FILE = 'guide.json';

/** The form of a drive code (@prb/drives). It has no character with a meaning in a path. */
const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
/** An ID of a step or a field: a part of an anchor of the page. */
const ID = /^[a-zA-Z][a-zA-Z0-9._-]{0,99}$/;
const STEP_ID = /^[a-z][a-z0-9-]{0,59}$/;
const PICTURE_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;

const localText = z.strictObject({
  en: z.string().trim().min(1).max(1000),
  /** No value: the page shows the English text. */
  bn: z.string().trim().min(1).max(1000).optional(),
});
const box = z.strictObject({
  x: z.int().nonnegative(),
  y: z.int().nonnegative(),
  w: z.int().positive(),
  h: z.int().positive(),
});
const shot = z.strictObject({
  file: z.string().max(120).regex(PICTURE_FILE),
  width: z.int().positive().max(4000),
  height: z.int().positive().max(8000),
});
const field = z.strictObject({
  id: z.string().regex(ID),
  /** The label on the page of the portal. */
  label: localText,
  /** The help text on the page of the portal. */
  help: localText.optional(),
  /** What the candidate does. */
  action: localText,
  /** 1 more sentence, for example for this drive only. */
  note: localText.optional(),
  /** The place of the field in each picture, in the pixels of the picture. */
  boxes: z.strictObject({ desktop: box, phone: box.optional() }),
});
const step = z.strictObject({
  id: z.string().regex(STEP_ID),
  title: localText,
  lead: localText,
  shots: z.strictObject({ desktop: shot, phone: shot.optional() }),
  fields: z.array(field).max(40),
});
/** The rules of the recruitment in clear words (R1-160), in groups. */
export const guideRules = z
  .array(z.strictObject({ title: localText, items: z.array(localText).min(1).max(20) }))
  .min(1)
  .max(20);
const guide = z.strictObject({
  formatVersion: z.literal(GUIDE_FORMAT_VERSION),
  driveCode: z.string().regex(DRIVE_CODE),
  /** The version of the drive file that the pictures show. */
  configVersion: z.int().positive(),
  madeOn: z.iso.date(),
  /** No value: a guide made before R1-160. */
  rules: guideRules.exactOptional(),
  steps: z.array(step).min(1).max(60),
});

export type Guide = z.infer<typeof guide>;
export type GuideStep = Guide['steps'][number];
export type GuideField = GuideStep['fields'][number];
export type GuideText = z.infer<typeof localText>;
export type GuideShot = z.infer<typeof shot>;
export type GuideBox = z.infer<typeof box>;

export function isGuideDriveCode(code: string): boolean {
  return DRIVE_CODE.test(code);
}

function allDifferent(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function inside(place: GuideBox, picture: GuideShot): boolean {
  return place.x + place.w <= picture.width && place.y + place.h <= picture.height;
}

/** The files of the pictures of a guide. */
export function guideFiles(value: Guide): string[] {
  return value.steps.flatMap(({ shots }) =>
    shots.phone === undefined ? [shots.desktop.file] : [shots.desktop.file, shots.phone.file],
  );
}

function agrees({ shots, fields }: GuideStep): boolean {
  return (
    allDifferent(fields.map(({ id }) => id)) &&
    fields.every(
      ({ boxes }) =>
        inside(boxes.desktop, shots.desktop) &&
        (boxes.phone === undefined ||
          (shots.phone !== undefined && inside(boxes.phone, shots.phone))),
    )
  );
}

/** The guide, or `null` when the value has another form or a box is out of its picture. */
export function parseGuide(value: unknown): Guide | null {
  const result = guide.safeParse(value);
  if (!result.success) return null;
  const { data } = result;
  return allDifferent(data.steps.map(({ id }) => id)) &&
    allDifferent(guideFiles(data)) &&
    data.steps.every(agrees)
    ? data
    : null;
}
