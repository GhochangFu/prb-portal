// The masks and the audit values of a request (TC-R1-105-06).
import { describe, expect, it } from 'vitest';
import { maskEmail, maskMobile, requestAuditValue, type Lost } from '../src/index.js';
import { REASON, SECRETS, requestOf } from './support/samples.js';

describe('the audit values', () => {
  it('TC-R1-105-06 the masks show only a part of the value', () => {
    expect(maskMobile('9876500001')).toBe('98XXXXX001');
    expect(maskEmail('a1@example.test')).toBe('a1***@example.test');
    expect(maskEmail('new.a1@example.test')).toBe('ne***@example.test');
    expect(maskEmail('a@example.test')).toBe('a***@example.test');
  });

  it('TC-R1-105-06 the audit values have the masked old and new values that the request changes', () => {
    expect(requestAuditValue(requestOf('both'))).toStrictEqual({
      old: { mobile: '98XXXXX001', email: 'a1***@example.test' },
      new: { mobile: '98XXXXX111', email: 'ne***@example.test', proofKind: 'madhyamik_admit' },
    });
    expect(requestAuditValue(requestOf('mobile'))).toStrictEqual({
      old: { mobile: '98XXXXX001' },
      new: { mobile: '98XXXXX111', proofKind: 'madhyamik_admit' },
    });
    expect(requestAuditValue(requestOf('email'))).toStrictEqual({
      old: { email: 'a1***@example.test' },
      new: { email: 'ne***@example.test', proofKind: 'madhyamik_admit' },
    });
    expect(requestAuditValue(requestOf('email', { oldEmail: 'a@example.test' })).old).toStrictEqual(
      { email: 'a***@example.test' },
    );
  });

  it('TC-R1-105-06 an account with no e-mail address has an empty old value, and no mask', () => {
    for (const lost of ['email', 'both'] as const) {
      const value = requestAuditValue(requestOf(lost, { oldEmail: '' }));
      expect(value.old.email).toBe('');
      expect(value.new.email).toBe('ne***@example.test');
    }
  });

  it('TC-R1-105-06 the audit values have no secret and no proof reference', () => {
    const kinds: readonly Lost[] = ['mobile', 'email', 'both'];
    for (const lost of kinds) {
      const text = JSON.stringify(requestAuditValue(requestOf(lost)));
      for (const secret of [...SECRETS, REASON, 'proofReference']) {
        expect(text).not.toContain(secret);
      }
      expect(text).toContain('proofKind');
    }
  });
});
