// R1-153: the bodies of the routes of the draft PDF. Strict, as the body of the submit.
import { z } from 'zod';

/** What the candidate checked: the draft PDF, or the preview page when no PDF can be made. */
export type DraftPdfKind = 'pdf' | 'preview';

const BODY = z.strictObject({
  version: z.int().min(1).max(2_147_483_647),
  place: z.string().optional(),
  language: z.enum(['en', 'bn']).default('en'),
});
const CONFIRM = z.strictObject({ kind: z.enum(['pdf', 'preview']) });

export interface DraftPdfBody {
  version: number;
  /** As sent: parsePlace checks it. */
  place: string | undefined;
  language: 'en' | 'bn';
}
export interface DraftPdfConfirmBody {
  kind: DraftPdfKind;
}

/** null: a body that is not valid. */
export function parseDraftPdfBody(body: unknown): DraftPdfBody | null {
  const result = BODY.safeParse(body);
  if (!result.success) return null;
  const { version, place, language } = result.data;
  return { version, place, language };
}

/** null: a body that is not valid. */
export function parseDraftPdfConfirmBody(body: unknown): DraftPdfConfirmBody | null {
  const result = CONFIRM.safeParse(body);
  return result.success ? result.data : null;
}
