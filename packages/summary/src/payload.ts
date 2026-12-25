// The payload of an outbox row. The parser accepts only the 9 keys of the drive trigger, and
// for an application the 2 keys of drive migration 0039 (R1-84, R1-86): both or none. A bad
// payload gives a SummaryError with the code only: the payload holds personal data.
// R1-23 (owner decision 2026-12-15, item plan L11, L13): the payload of a draft has the negative
// draft id, the state 'draft' and no application number. A negative id comes only with the state
// 'draft', and a null number only with a negative id.
import { z } from 'zod';
import { SummaryError } from './errors.js';

export interface SummaryPayload {
  applicationId: number; // negative: the key of a draft (-draft id)
  applicationNo: string | null; // null only for a draft
  candidateId: string | null;
  applicationState: string | null;
  paymentState: string | null;
  currentStage: string | null;
  changedAt: Date;
  // The text of the payload. The SQL of the copy uses it: a Date keeps only milliseconds.
  changedAtText: string;
  version: number;
  // True: the payload of a delete (item plan L6). Then candidateId is null.
  deleted: boolean;
  // R1-84: the count of the saved edits. Null: a draft, or a payload before drive migration 0039.
  editCount: number | null;
  // R1-86: the config version of the application. Null: as editCount, or the application has none.
  configVersion: number | null;
}

const positiveInteger = z.number().int().min(1);

const schema = z
  .strictObject({
    application_id: z
      .number()
      .int()
      .refine((id) => id !== 0),
    // The drive schema allows an empty application number (no check), so the parser does too.
    application_no: z.string().nullable(),
    candidate_id: z.string().min(1).nullable(),
    application_state: z.string().nullable(),
    payment_state: z.string().nullable(),
    current_stage: z.string().nullable(),
    changed_at: z.string().refine((text) => !Number.isNaN(Date.parse(text))),
    version: positiveInteger,
    deleted: z.boolean(),
    edit_count: z.number().int().min(0).max(10).optional(),
    config_version: positiveInteger.nullable().optional(),
  })
  .refine((p) => p.application_id > 0 || p.application_state === 'draft')
  .refine((p) => p.application_no !== null || p.application_id < 0)
  .refine((p) => (p.edit_count === undefined) === (p.config_version === undefined));

export function parseSummaryPayload(value: unknown): SummaryPayload {
  const result = schema.safeParse(value);
  if (!result.success) throw new SummaryError('invalid_summary_payload');
  const p = result.data;
  return {
    applicationId: p.application_id,
    applicationNo: p.application_no,
    candidateId: p.candidate_id,
    applicationState: p.application_state,
    paymentState: p.payment_state,
    currentStage: p.current_stage,
    changedAt: new Date(p.changed_at),
    changedAtText: p.changed_at,
    version: p.version,
    deleted: p.deleted,
    editCount: p.edit_count ?? null,
    configVersion: p.config_version ?? null,
  };
}
