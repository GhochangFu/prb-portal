// The payload of an outbox row. The parser accepts only the 8 keys of the drive trigger. A bad
// payload gives a SummaryError with the code only: the payload holds personal data.
import { z } from 'zod';
import { SummaryError } from './errors.js';

export interface SummaryPayload {
  applicationId: number;
  applicationNo: string;
  candidateId: string | null;
  applicationState: string | null;
  paymentState: string | null;
  currentStage: string | null;
  changedAt: Date;
  // The text of the payload. The SQL of the copy uses it: a Date keeps only milliseconds.
  changedAtText: string;
  version: number;
}

const positiveInteger = z.number().int().min(1);

const schema = z.strictObject({
  application_id: positiveInteger,
  application_no: z.string().min(1),
  candidate_id: z.string().min(1).nullable(),
  application_state: z.string().nullable(),
  payment_state: z.string().nullable(),
  current_stage: z.string().nullable(),
  changed_at: z.string().refine((text) => !Number.isNaN(Date.parse(text))),
  version: positiveInteger,
});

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
  };
}
