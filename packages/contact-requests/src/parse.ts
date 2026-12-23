// The parsers of the create body and of the cancel body (R1-105). A body that is not valid throws
// ContactRequestInputError: it has no value of the body, and no Zod error leaves this file.
import { normalizeRecipient, type Channel } from '@prb/notify';
import { z } from 'zod';
import { ContactRequestInputError } from './errors.js';
import { PROOF_KINDS, referenceAllowed, type ProofKind } from './proofs.js';
import type { Lost } from './rules.js';

export const REFERENCE_MAX = 100; // code points
export const REASON_MAX = 1000; // code points

export interface CreateInput {
  candidateId: string;
  lost: Lost;
  newMobile?: string; // the normal form: 10 digits
  newEmail?: string; // the normal form: lower case
  proofKind: ProofKind;
  proofReference: string; // an ID document: only the last 4 characters of its number
  reason: string;
  replaces?: string; // the ID of the open request that this request replaces
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONE_SURROGATE = /\p{Cs}/u;

const uuid = z
  .string()
  .regex(UUID_PATTERN)
  .transform((id) => id.toLowerCase());

// 1 to max code points after the trim. PostgreSQL cannot store U+0000 or a lone surrogate.
function trimmedText(max: number) {
  return z
    .string()
    .transform((text) => text.trim())
    .refine((text) => {
      const length = Array.from(text).length;
      return length >= 1 && length <= max && !text.includes('\0') && !LONE_SURROGATE.test(text);
    });
}

// The normal form of @prb/notify: the database functions do not make or check the lower case.
function recipient(channel: Channel) {
  return z.string().transform((value, context) => {
    try {
      return normalizeRecipient(channel, value);
    } catch {
      context.addIssue({ code: 'custom', message: 'invalid_recipient' });
      return z.NEVER;
    }
  });
}

const COMMON = {
  candidateId: uuid,
  proofKind: z.enum(PROOF_KINDS),
  proofReference: trimmedText(REFERENCE_MAX),
  reason: trimmedText(REASON_MAX),
  replaces: uuid.optional(),
};

// 1 strict object for each kind: a new value that the kind does not have is an unknown key.
const CREATE_BODY = z.discriminatedUnion('lost', [
  z.strictObject({ ...COMMON, lost: z.literal('mobile'), newMobile: recipient('sms') }),
  z.strictObject({ ...COMMON, lost: z.literal('email'), newEmail: recipient('email') }),
  z.strictObject({
    ...COMMON,
    lost: z.literal('both'),
    newMobile: recipient('sms'),
    newEmail: recipient('email'),
  }),
]);

const CANCEL_BODY = z.strictObject({ reason: trimmedText(REASON_MAX) });

// Throws ContactRequestInputError (message 'bad_request').
export function parseCancelBody(body: unknown): { reason: string } {
  const parsed = CANCEL_BODY.safeParse(body);
  if (!parsed.success) throw new ContactRequestInputError();
  return parsed.data;
}

// Throws ContactRequestInputError (message 'bad_request').
export function parseCreateBody(body: unknown): CreateInput {
  const parsed = CREATE_BODY.safeParse(body);
  if (!parsed.success) throw new ContactRequestInputError();
  const { replaces, ...input } = parsed.data;
  if (!referenceAllowed(input.proofKind, input.proofReference))
    throw new ContactRequestInputError();
  return replaces === undefined ? input : { ...input, replaces };
}
