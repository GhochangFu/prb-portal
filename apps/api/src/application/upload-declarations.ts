// The upload declarations of R1-60 (R1-16 lead decision L9, planner decision P17): the column
// application_draft.upload_declarations holds a list of records. R1-16 only reads it: the submit
// copies the records into the application only when the draft has them.
import { z } from 'zod';

export interface UploadDeclaration {
  slot: 'photo' | 'signature';
  textKey: string;
  textVersion: number;
  language: 'en' | 'bn';
  /** ISO. */
  tickedAt: string;
}

const RECORD = z.strictObject({
  slot: z.enum(['photo', 'signature']),
  textKey: z.string().regex(/^[a-z][a-zA-Z0-9_.]{0,127}$/),
  textVersion: z.number().int().min(1),
  language: z.enum(['en', 'bn']),
  tickedAt: z.iso.datetime(),
});

const RECORDS = z.array(RECORD).min(1).max(2);

/** The R1-60 records of a draft row, or null when the row has none or the value has another
 *  shape. */
export function storedUploadDeclarations(value: unknown): UploadDeclaration[] | null {
  const parsed = RECORDS.safeParse(value);
  return parsed.success ? parsed.data : null;
}
