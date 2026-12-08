// The branches of RegistrationService.complete that a test over HTTP cannot reach in a fixed
// order (task 12 review): the race of the e-mail step between the read and the claim, and a
// failed restore after an error of the hash. The runtime is a stub; no Redis and no PostgreSQL.
import { randomUUID } from 'node:crypto';
import { InternalServerErrorException } from '@nestjs/common';
import { CodedHttpException } from '@prb/http';
import { testPassword } from '@prb/testing';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import type { RegistrationDraft } from '../src/account/registration/draft.store.js';
import { RegistrationService } from '../src/account/registration/registration.service.js';

const P1 = testPassword('candidate');
const REGISTRATION_ID = 'r'.repeat(43);
const DRAFT: RegistrationDraft = {
  name: 'Ananya Mondal',
  dateOfBirth: '2003-08-14',
  mobile: '9876500003',
  email: 'ananya@example.test',
  expiresAt: Date.parse('2026-12-08T10:30:00.000Z'),
};
const WITHOUT_EMAIL: RegistrationDraft = {
  name: DRAFT.name,
  dateOfBirth: DRAFT.dateOfBirth,
  mobile: DRAFT.mobile,
  expiresAt: DRAFT.expiresAt,
};

interface Stub {
  service: RegistrationService;
  restore: ReturnType<typeof vi.fn>;
  errors: Record<string, unknown>[];
}

// A service with a stub runtime: read gives `read`, claim gives `claimed`, hash runs `hash`, and
// restore runs `restore`.
function stub(input: {
  read: RegistrationDraft;
  claimed: RegistrationDraft;
  hash?: () => Promise<string>;
  restore?: () => Promise<void>;
}): Stub {
  const restore = vi.fn(input.restore ?? (() => Promise.resolve()));
  const runtime = {
    now: () => new Date(Date.parse('2026-12-08T10:00:00.000Z')),
    drafts: {
      read: () => Promise.resolve(input.read),
      claim: () => Promise.resolve(input.claimed),
      restore,
    },
    hasher: { hash: input.hash ?? (() => Promise.resolve('$argon2id$stub')) },
  } as unknown as AccountRuntime;
  const errors: Record<string, unknown>[] = [];
  const logger = {
    error: (fields: Record<string, unknown>) => {
      errors.push(fields);
    },
    info: () => undefined,
  } as unknown as Logger;
  return { service: new RegistrationService(runtime, logger), restore, errors };
}

// A request of the complete route with an IP address and a request ID.
function requestOf(): Request {
  return {
    ip: '203.0.113.7',
    id: randomUUID(),
    get: () => 'prb-test/1.0',
  } as unknown as Request;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('no rejection');
}

describe('the registration complete (service)', () => {
  it('TC-R1-06-101 (race) the claim gives a draft without the e-mail address: the draft comes back and 422', async () => {
    // The read has the e-mail address; another complete lost it to a taken address before the
    // claim.
    const { service, restore, errors } = stub({ read: DRAFT, claimed: WITHOUT_EMAIL });
    const error = await rejection(
      service.complete({ registrationId: REGISTRATION_ID, password: P1 }, requestOf()),
    );
    expect(error).toBeInstanceOf(CodedHttpException);
    expect((error as CodedHttpException).getStatus()).toBe(422);
    expect((error as CodedHttpException).code).toBe('registration_incomplete');
    expect(restore).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledWith(REGISTRATION_ID, WITHOUT_EMAIL);
    expect(errors).toEqual([]);
  });

  it('TC-R1-06-17 (restore error) an error of the hash and of the restore gives 1 log line with the first error', async () => {
    const hashError = Object.assign(new Error('hash failed'), { code: 'HASH_FAILED' });
    const restoreError = Object.assign(new Error('restore failed'), { code: 'RESTORE_FAILED' });
    const req = requestOf();
    const { service, restore, errors } = stub({
      read: DRAFT,
      claimed: DRAFT,
      hash: () => Promise.reject(hashError),
      restore: () => Promise.reject(restoreError),
    });
    const error = await rejection(
      service.complete({ registrationId: REGISTRATION_ID, password: P1 }, req),
    );
    expect(error).toBeInstanceOf(InternalServerErrorException);
    // The restore ran with the claimed draft, and its error is not reported.
    expect(restore).toHaveBeenCalledWith(REGISTRATION_ID, DRAFT);
    expect(errors).toEqual([
      {
        event: 'registration_failed',
        errorName: 'Error',
        errorCode: 'HASH_FAILED',
        requestId: (req as Request & { id: string }).id,
      },
    ]);
    expect(JSON.stringify(errors)).not.toContain(P1);
  });
});
