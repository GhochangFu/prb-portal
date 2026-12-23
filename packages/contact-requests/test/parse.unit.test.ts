// The parser of the create body (TC-R1-105-02).
import { describe, expect, it } from 'vitest';
import {
  ContactRequestInputError,
  PROOFS,
  PROOF_KINDS,
  REFERENCE_MAX,
  REASON_MAX,
  parseCancelBody,
  parseCreateBody,
} from '../src/index.js';
import { BODIES, CANDIDATE_ID, E1, N1, REQUEST_ID, SECRETS } from './support/samples.js';

// An address with the given length (1 to 63 characters in the last label).
function emailOf(length: number): string {
  const head = `${'l'.repeat(64)}@${'d'.repeat(63)}.${'e'.repeat(63)}.`;
  return `${head}${'t'.repeat(length - head.length)}`;
}

// The parse fails with ContactRequestInputError, and no text of the error has a value of the body.
function refused(body: unknown, values: readonly string[] = []): void {
  let caught: unknown;
  try {
    parseCreateBody(body);
  } catch (error) {
    caught = error;
  }
  const label = JSON.stringify(body);
  expect(caught, label).toBeInstanceOf(ContactRequestInputError);
  const error = caught as ContactRequestInputError;
  expect(error.message).toBe('bad_request');
  expect(error.cause).toBeUndefined();
  const text = `${String(error)} ${error.message} ${JSON.stringify(error)}`;
  for (const value of [...SECRETS, ...values]) expect(text).not.toContain(value);
}

describe('parseCreateBody', () => {
  it('TC-R1-105-02 the 3 bodies are valid', () => {
    for (const body of Object.values(BODIES)) {
      expect(parseCreateBody(body)).toStrictEqual({ ...body });
    }
    expect(parseCreateBody({ ...BODIES.mobile, replaces: REQUEST_ID })).toStrictEqual({
      ...BODIES.mobile,
      replaces: REQUEST_ID,
    });
  });

  it('TC-R1-105-02 the mobile number and the e-mail address get their normal form', () => {
    expect(parseCreateBody({ ...BODIES.mobile, newMobile: '+91 98765 11111' }).newMobile).toBe(N1);
    expect(parseCreateBody({ ...BODIES.email, newEmail: 'New.A1@Example.TEST' }).newEmail).toBe(E1);
    const both = { ...BODIES.both, newMobile: '098765-11111', newEmail: ` ${E1.toUpperCase()} ` };
    expect(parseCreateBody(both)).toStrictEqual({ ...BODIES.both });
  });

  it('TC-R1-105-02 a new mobile number that is not valid fails', () => {
    for (const newMobile of [
      '5999999999',
      '987651111',
      '98765111112',
      '',
      '৯৮৭৬৫১১১১১',
      null,
      9876511111,
    ]) {
      const values = typeof newMobile === 'string' && newMobile !== '' ? [newMobile] : [];
      refused({ ...BODIES.mobile, newMobile }, values);
      refused({ ...BODIES.both, newMobile }, values);
    }
  });

  it('TC-R1-105-02 an e-mail address has at most 254 characters and a valid form', () => {
    const longest = emailOf(254);
    expect(longest).toHaveLength(254);
    expect(parseCreateBody({ ...BODIES.email, newEmail: longest }).newEmail).toBe(longest);
    for (const newEmail of [emailOf(255), 'a@@b.test', '', null]) {
      const values = newEmail === null || newEmail === '' ? [] : [newEmail];
      refused({ ...BODIES.email, newEmail }, values);
      refused({ ...BODIES.both, newEmail }, values);
    }
  });

  it('TC-R1-105-02 lost needs exactly its new values', () => {
    refused({ ...BODIES.mobile, lost: 'none' });
    refused({ ...BODIES.mobile, newEmail: E1 });
    refused({ ...BODIES.email, newMobile: N1 });
    refused({ ...BODIES.mobile, lost: 'both' });
    refused({ ...BODIES.email, lost: 'both' });
    refused({ ...BODIES.mobile, lost: 'email' });
    refused({ ...BODIES.email, lost: 'mobile' });
  });

  it('TC-R1-105-02 the reference has 1 to 100 code points', () => {
    expect(REFERENCE_MAX).toBe(100);
    for (const proofReference of ['x', 'x'.repeat(100), 'আ'.repeat(100), '𝒳'.repeat(100)]) {
      expect(parseCreateBody({ ...BODIES.mobile, proofReference }).proofReference).toBe(
        proofReference,
      );
    }
    expect(parseCreateBody({ ...BODIES.mobile, proofReference: ' WB 1 ' }).proofReference).toBe(
      'WB 1',
    );
    refused({ ...BODIES.mobile, proofReference: '' });
    refused({ ...BODIES.mobile, proofReference: '   ' });
    refused({ ...BODIES.mobile, proofReference: 'x'.repeat(101) }, ['x'.repeat(101)]);
  });

  it('TC-R1-105-91 the kinds of proof are the list of the owner', () => {
    expect(PROOF_KINDS).toStrictEqual([
      'madhyamik_admit',
      'aadhaar',
      'voter_id',
      'pan',
      'driving_licence',
      'passport',
    ]);
    expect(PROOFS.map((proof) => proof.label)).toStrictEqual([
      'Madhyamik admit card',
      'Aadhaar card',
      'Voter ID card',
      'PAN card',
      'Driving licence',
      'Passport',
    ]);
  });

  it('TC-R1-105-91 an ID document has only the last 4 characters of its number', () => {
    const ids = PROOF_KINDS.filter((kind) => kind !== 'madhyamik_admit');
    expect(ids).toHaveLength(5);
    for (const proofKind of ids) {
      const body = { ...BODIES.mobile, proofKind };
      expect(parseCreateBody({ ...body, proofReference: ' 234F ' }).proofReference).toBe('234F');
      // A full number, 5 characters, 3 characters, and 4 characters that are not letters or digits.
      for (const proofReference of ['234567890123', 'ABCDE1234F', '1234F', '34F', '3 4F', '৩৪৫৬']) {
        refused({ ...body, proofReference }, [proofReference]);
      }
    }
    // The number of the Madhyamik admit card is not an ID number.
    const admit = { ...BODIES.mobile, proofReference: 'WB-REF-77812' };
    expect(parseCreateBody(admit).proofReference).toBe('WB-REF-77812');
  });

  it('TC-R1-105-02 the reason has 1 to 1000 code points', () => {
    expect(REASON_MAX).toBe(1000);
    for (const reason of ['x', 'x'.repeat(1000), 'আ'.repeat(1000), '𝒳'.repeat(1000)]) {
      expect(parseCreateBody({ ...BODIES.mobile, reason }).reason).toBe(reason);
    }
    expect(parseCreateBody({ ...BODIES.mobile, reason: ' lost\n' }).reason).toBe('lost');
    refused({ ...BODIES.mobile, reason: '' });
    refused({ ...BODIES.mobile, reason: ' \n\t ' });
    refused({ ...BODIES.mobile, reason: 'x'.repeat(1001) }, ['x'.repeat(1001)]);
  });

  it('TC-R1-105-02 a text that PostgreSQL cannot store fails', () => {
    for (const text of ['a\0b', 'a\ud800b']) {
      refused({ ...BODIES.mobile, reason: text });
      refused({ ...BODIES.mobile, proofReference: text });
    }
  });

  it('TC-R1-105-02 another proof kind, another key and a bad ID fail', () => {
    refused({ ...BODIES.mobile, proofKind: 'other_paper' }, ['other_paper']);
    refused({ ...BODIES.mobile, file: 'f-77' }, ['f-77']);
    refused({ ...BODIES.mobile, actorId: REQUEST_ID }, [REQUEST_ID]);
    refused({ ...BODIES.mobile, state: 'completed' }, ['completed']);
    refused({ ...BODIES.mobile, candidateId: 'abc-id' }, ['abc-id']);
    refused({ ...BODIES.mobile, replaces: 'abc-id' }, ['abc-id']);
    refused({ ...BODIES.mobile, replaces: null });
    for (const key of ['candidateId', 'lost', 'proofKind', 'proofReference', 'reason']) {
      refused(Object.fromEntries(Object.entries(BODIES.mobile).filter(([name]) => name !== key)), [
        CANDIDATE_ID,
      ]);
    }
    for (const body of [undefined, null, '', 'text', 7, [], [BODIES.mobile]]) refused(body);
  });
});

describe('parseCancelBody', () => {
  it('TC-R1-105-51 the reason has 1 to 1000 code points after the trim, and no other key goes in', () => {
    expect(parseCancelBody({ reason: ' Proof is not real\n' })).toStrictEqual({
      reason: 'Proof is not real',
    });
    for (const reason of ['x', 'x'.repeat(1000), '𝒳'.repeat(1000)]) {
      expect(parseCancelBody({ reason })).toStrictEqual({ reason });
    }
    for (const body of [
      { reason: '' },
      { reason: ' \n\t ' },
      { reason: 'x'.repeat(1001) },
      { reason: 'a\0b' },
      { reason: 'a\ud800b' },
      { reason: 7 },
      { reason: 'x', mobileCode: '482913' },
      {},
      [],
      null,
      undefined,
    ]) {
      expect(() => parseCancelBody(body)).toThrow(ContactRequestInputError);
    }
  });
});
