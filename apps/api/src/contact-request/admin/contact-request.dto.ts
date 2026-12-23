// The body and the answer of the create of a contact change request (R1-105). The parser of
// @prb/contact-requests checks the raw body (no DTO class), so that no error text has a value of
// the body.
import { BadRequestException } from '@nestjs/common';
import { ContactRequestInputError, parseCreateBody, type CreateInput } from '@prb/contact-requests';

// No contact value: the staff member already has the new values.
export interface CreateAnswer {
  id: string;
  state: 'waiting';
  completableFrom: string; // ISO 8601
  expiresAt: string; // ISO 8601
}

// Throws BadRequestException (400) for a body that is not valid.
export function createInputOf(body: unknown): CreateInput {
  try {
    return parseCreateBody(body);
  } catch (error) {
    if (error instanceof ContactRequestInputError) throw new BadRequestException();
    throw error;
  }
}
