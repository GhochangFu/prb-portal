// The bodies, the query and the answers of the contact change requests of the admin group (R1-105).
// The parsers of @prb/contact-requests check the raw bodies (no DTO class), so that no error text
// has a value of the body.
import { BadRequestException } from '@nestjs/common';
import {
  ContactRequestInputError,
  parseCancelBody,
  parseCreateBody,
  type CreateInput,
  type EndReason,
  type Lost,
  type RequestState,
} from '@prb/contact-requests';
import { IsOptional, IsString, Matches } from 'class-validator';

// No contact value: the staff member already has the new values.
export interface CreateAnswer {
  id: string;
  state: 'waiting';
  completableFrom: string; // ISO 8601
  expiresAt: string; // ISO 8601
}

// The query of the list. The ValidationPipe refuses each other key and a key given 2 times (400).
export class ListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^open$/)
  state?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/)
  cursor?: string;
}

// Each contact value is masked. Each time is ISO 8601.
export interface ListItem {
  id: string;
  candidateId: string;
  registrationNo: string;
  lost: Lost;
  bothLost: boolean;
  state: RequestState; // the state at the time of the read
  endReason: EndReason | null;
  requestedByName: string;
  requestedAt: string;
  completableFrom: string | null;
  expiresAt: string;
  endedAt: string | null; // null also for a request that ended by time only
  oldMobile: string;
  oldEmail: string; // '' when the account had no e-mail address
  newMobile: string | null;
  newEmail: string | null;
}

export interface ListAnswer {
  items: ListItem[];
  nextCursor: string | null;
}

// 1 request: also the proof and the reason, so that the super admin can check them.
export type DetailItem = ListItem & {
  proofKind: string;
  proofReference: string;
  reason: string;
  endText: string | null;
  endedByName: string | null;
};

// Throws BadRequestException (400) for a body that is not valid.
export function createInputOf(body: unknown): CreateInput {
  return parsed(() => parseCreateBody(body));
}

// Throws BadRequestException (400) for a body that is not valid.
export function cancelInputOf(body: unknown): { reason: string } {
  return parsed(() => parseCancelBody(body));
}

function parsed<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ContactRequestInputError) throw new BadRequestException();
    throw error;
  }
}
