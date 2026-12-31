// The drive file of the guide script (R1-144): the values of the invented candidate, the answers of
// the form of 1 drive, and the sentences for this drive only. The file of a real drive is not in
// git. The labels, the help texts and the options come from the pages, never from this file.
import { z } from 'zod';
import { guideRules, isGuideDriveCode } from '../lib/guide-format.ts';

const text = z.union([
  z.string().trim().min(1).max(1000),
  z.strictObject({
    en: z.string().trim().min(1).max(1000),
    bn: z.string().trim().min(1).max(1000).optional(),
  }),
]);
/** The value of a control: the value or the visible text of an option, or the typed text. */
const answers = z.record(
  z.string().max(100),
  z.union([z.string().max(500), z.number(), z.boolean()]),
);

export const stepTexts = z.strictObject({
  title: text.optional(),
  lead: text.optional(),
  fields: z
    .record(z.string(), z.strictObject({ action: text.optional(), note: text.optional() }))
    .optional(),
});

const driveFile = z.strictObject({
  driveCode: z.string().refine(isGuideDriveCode, 'not a drive code'),
  candidate: z.strictObject({
    name: z.string().trim().min(1).max(100),
    dateOfBirth: z.iso.date(),
  }),
  /** The controls of the profile, by name. No Aadhaar number: the guide shows the empty box. */
  profile: answers.refine(
    (value) => !Object.keys(value).some((name) => name.toLowerCase().includes('aadhaar')),
    'no Aadhaar number',
  ),
  /** The controls of the application form, by field ID. */
  answers,
  /** The place of the declaration. */
  place: z.string().trim().min(1).max(50),
  /** The rules of the recruitment in clear words (R1-160). */
  rules: guideRules.exactOptional(),
  texts: z.record(z.string(), stepTexts).default({}),
});

export type DriveFile = z.infer<typeof driveFile>;
export type Answers = z.infer<typeof answers>;
export type TextValue = z.infer<typeof text>;
export type StepTexts = z.infer<typeof stepTexts>;

export function parseDriveFile(
  value: unknown,
): { ok: true; file: DriveFile } | { ok: false; message: string } {
  const result = driveFile.safeParse(value);
  if (result.success) return { ok: true, file: result.data };
  return {
    ok: false,
    message: result.error.issues
      .map((issue) => `${issue.path.join('.') || 'the file'}: ${issue.message}`)
      .join('\n'),
  };
}

/** The message for a required control that the drive file has no value for. */
export function missingAnswer(field: {
  id: string;
  label: string;
  options: readonly string[];
}): string {
  const options = field.options.length === 0 ? '' : ` Options: ${field.options.join(' | ')}.`;
  return `The drive file needs a value for "${field.id}" (${field.label}).${options}`;
}
