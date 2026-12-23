// The shared values of the test-case file of R1-105 (synthetic data): the candidate A1, the new
// values N1 and E1, the create bodies and the requests RM, RE and RB.
import type { ContactRequest, Lost } from '../../src/index.js';

export const T0 = new Date('2026-12-28T06:30:00.000Z');
export const DAY_MS = 86_400_000;
export const at = (ms: number): Date => new Date(T0.getTime() + ms);

export const A1 = { mobile: '9876500001', email: 'a1@example.test' };
export const A2 = { mobile: '9876500002', email: 'a2@example.test' };
export const N1 = '9876511111';
export const E1 = 'new.a1@example.test';
export const PROOF = 'WB-REF-77812';
export const REASON = 'Phone lost, ticket 4411';
export const CANDIDATE_ID = '3f0c1f5e-8a52-4a49-9d3a-0b1f0a6f0c11';
export const REQUEST_ID = '7b1d2c3e-4f50-4617-8283-94a5b6c7d8e9';

// The secrets of the test-case file, also with +91 or spaces.
export const SECRETS = [
  A1.mobile,
  A1.email,
  N1,
  E1,
  '98765 11111',
  '98765 00001',
  'New.A1@Example.TEST',
  PROOF,
];

const COMMON = {
  candidateId: CANDIDATE_ID,
  proofKind: 'madhyamik_admit',
  proofReference: PROOF,
  reason: REASON,
};

export const BODIES = {
  mobile: { ...COMMON, lost: 'mobile', newMobile: N1 },
  email: { ...COMMON, lost: 'email', newEmail: E1 },
  both: { ...COMMON, lost: 'both', newMobile: N1, newEmail: E1 },
} as const;

// A waiting request of A1 at T0, warned at T0 (RM, RE or RB).
export function requestOf(lost: Lost, change: Partial<ContactRequest> = {}): ContactRequest {
  return {
    id: REQUEST_ID,
    accountId: CANDIDATE_ID,
    lost,
    oldMobile: A1.mobile,
    oldEmail: A1.email,
    newMobile: lost === 'email' ? null : N1,
    newEmail: lost === 'mobile' ? null : E1,
    proofKind: 'madhyamik_admit',
    proofReference: PROOF,
    reason: REASON,
    state: 'waiting',
    endReason: null,
    requestedBy: '5c9e7b1a-2d3f-4a5b-8c6d-7e8f9a0b1c2d',
    requestedAt: T0,
    warnedAt: T0,
    completableFrom: lost === 'both' ? at(DAY_MS) : T0,
    expiresAt: at(3 * DAY_MS),
    endedAt: null,
    endedBy: null,
    endText: null,
    ...change,
  };
}
