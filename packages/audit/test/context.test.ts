import { describe, expect, it } from 'vitest';
import { ACTOR_ROLES, AuditError, validateAuditContext } from '../src/index.js';
import type { AuditContext, AuditErrorCode } from '../src/index.js';

const CTX1 = {
  actorId: 'cand-0001',
  actorRole: 'candidate',
  action: 'application.update',
  objectType: 'application',
  objectId: 'A-0001',
  oldValue: { payment_state: null },
  newValue: { payment_state: 'paid' },
  ip: '203.0.113.7',
  device: 'Mozilla/5.0 (Linux; Android 14)',
  requestId: 'req-0001',
} as const satisfies AuditContext;

function ctx(change: Partial<AuditContext>): AuditContext {
  return { ...CTX1, ...change };
}

function codeOf(context: AuditContext): AuditErrorCode | undefined {
  try {
    validateAuditContext(context);
  } catch (error) {
    if (error instanceof AuditError) return error.code;
    throw error;
  }
  return undefined;
}

describe('validateAuditContext', () => {
  it.each(ACTOR_ROLES)('TC-R1-03-37 the role %s is accepted', (actorRole) => {
    const input = ctx({ actorRole, ip: actorRole === 'system' ? null : '203.0.113.7' });
    expect(validateAuditContext(input)).toEqual(input);
  });

  it('TC-R1-03-37 the 7 roles are exactly the roles of the plan', () => {
    expect([...ACTOR_ROLES]).toEqual([
      'candidate',
      'prb_user',
      'prb_admin',
      'super_admin',
      'vle_operator',
      'anonymous',
      'system',
    ]);
  });

  it.each(['admin', 'CANDIDATE', '', 'candidate '])(
    'TC-R1-03-37 the role %j is refused',
    (role) => {
      // The cast makes a role that the type refuses, as a caller from outside the type system.
      const input = { ...CTX1, actorRole: role } as unknown as AuditContext;
      expect(codeOf(input)).toBe('invalid_actor_role');
    },
  );

  it('TC-R1-03-37 the error code is the message', () => {
    expect(() => validateAuditContext(ctx({ action: '' }))).toThrow(AuditError);
    expect(() => validateAuditContext(ctx({ action: '' }))).toThrow('invalid_action');
  });

  it('TC-R1-03-37 an empty action and 101 characters are refused; 100 are accepted', () => {
    expect(codeOf(ctx({ action: '' }))).toBe('invalid_action');
    expect(codeOf(ctx({ action: 'a'.repeat(101) }))).toBe('invalid_action');
    expect(codeOf(ctx({ action: 'a'.repeat(100) }))).toBeUndefined();
  });

  it('TC-R1-03-37 (unit) the action is counted in code points, not in bytes', () => {
    expect(codeOf(ctx({ action: 'ক'.repeat(100) }))).toBeUndefined();
    expect(codeOf(ctx({ action: 'ক'.repeat(101) }))).toBe('invalid_action');
  });

  it('TC-R1-03-39 a reason of 1 and 1000 characters is accepted', () => {
    for (const reason of ['a', 'a'.repeat(1000), 'ক'.repeat(1000)]) {
      expect(codeOf(ctx({ reasonRequired: true, reason }))).toBeUndefined();
    }
  });

  it('TC-R1-03-39 a reason of 1001 characters is refused', () => {
    for (const reason of ['a'.repeat(1001), 'ক'.repeat(1001)]) {
      expect(codeOf(ctx({ reasonRequired: true, reason }))).toBe('reason_too_long');
    }
  });

  it('TC-R1-03-39 an order number of 100 characters is accepted; 101 are refused', () => {
    expect(codeOf(ctx({ reasonRequired: true, orderNo: '9'.repeat(100) }))).toBeUndefined();
    expect(codeOf(ctx({ reasonRequired: true, orderNo: '9'.repeat(101) }))).toBe(
      'order_no_too_long',
    );
  });

  it('TC-R1-03-39 (unit) the order number is counted in code points, not in bytes', () => {
    expect(codeOf(ctx({ orderNo: 'ক'.repeat(100) }))).toBeUndefined();
    expect(codeOf(ctx({ orderNo: 'ক'.repeat(101) }))).toBe('order_no_too_long');
  });

  it('TC-R1-03-39 (unit) the length limits hold without reasonRequired', () => {
    expect(codeOf(ctx({ reason: 'a'.repeat(1001) }))).toBe('reason_too_long');
    expect(codeOf(ctx({ orderNo: '9'.repeat(101) }))).toBe('order_no_too_long');
    expect(codeOf(ctx({ reason: 'a'.repeat(1000), orderNo: '9'.repeat(100) }))).toBeUndefined();
  });

  it('TC-R1-03-36 (unit) the device is cut in code points; a surrogate pair is not split', () => {
    const emoji = '\u{1F600}';
    const cut = validateAuditContext(ctx({ device: emoji.repeat(513) })).device;
    expect(Array.from(cut ?? '')).toHaveLength(512);
    expect(cut).toBe(emoji.repeat(512));
    const pair = 'a'.repeat(511) + emoji + 'x';
    expect(validateAuditContext(ctx({ device: pair })).device).toBe('a'.repeat(511) + emoji);
    expect(validateAuditContext(ctx({ device: emoji.repeat(512) })).device).toBe(emoji.repeat(512));
  });

  it('TC-R1-03-37 (unit) the action is counted in code points for non-BMP characters', () => {
    const emoji = '\u{1F600}';
    expect(codeOf(ctx({ action: emoji.repeat(100) }))).toBeUndefined();
    expect(codeOf(ctx({ action: emoji.repeat(101) }))).toBe('invalid_action');
  });

  it('TC-R1-03-39 (unit) the reason and the order number are counted in code points for non-BMP characters', () => {
    const emoji = '\u{1F600}';
    expect(codeOf(ctx({ reason: emoji.repeat(1000) }))).toBeUndefined();
    expect(codeOf(ctx({ reason: emoji.repeat(1001) }))).toBe('reason_too_long');
    expect(codeOf(ctx({ orderNo: emoji.repeat(100) }))).toBeUndefined();
    expect(codeOf(ctx({ orderNo: emoji.repeat(101) }))).toBe('order_no_too_long');
  });

  it('TC-R1-03-38 (unit) with reasonRequired, no reason and no order number is refused', () => {
    const required = { reasonRequired: true } as const;
    expect(codeOf(ctx({ ...required }))).toBe('reason_required');
    expect(codeOf(ctx({ ...required, reason: '' }))).toBe('reason_required');
    expect(codeOf(ctx({ ...required, reason: '   ' }))).toBe('reason_required');
    expect(codeOf(ctx({ ...required, orderNo: '  ' }))).toBe('reason_required');
    expect(codeOf(ctx({ ...required, reason: null, orderNo: null }))).toBe('reason_required');
  });

  it('TC-R1-03-38 (unit) with reasonRequired, a reason or an order number is accepted', () => {
    const required = { reasonRequired: true } as const;
    expect(codeOf(ctx({ ...required, reason: 'Correction by board order' }))).toBeUndefined();
    expect(codeOf(ctx({ ...required, orderNo: 'PRB/2026/ORD-17' }))).toBeUndefined();
  });

  it('TC-R1-03-38 (unit) without reasonRequired, no reason is accepted', () => {
    expect(codeOf(ctx({}))).toBeUndefined();
    expect(codeOf(ctx({ reasonRequired: false, reason: '   ' }))).toBeUndefined();
  });

  it.each(['203.0.113.7', '2001:db8::1', '::ffff:127.0.0.1'])(
    'TC-R1-03-40 the address %s is accepted',
    (ip) => {
      expect(codeOf(ctx({ ip }))).toBeUndefined();
    },
  );

  it('TC-R1-03-40 ip null is accepted with the role system', () => {
    expect(codeOf(ctx({ ip: null, actorRole: 'system' }))).toBeUndefined();
  });

  it.each([
    '999.1.1.1',
    '',
    '1.2.3.4, 5.6.7.8',
    "1.2.3.4'); drop table audit_event; --",
    'fe80::1%eth0',
    'fe80::1%1',
  ])('TC-R1-03-40 the address %j is refused', (ip) => {
    expect(codeOf(ctx({ ip }))).toBe('invalid_ip');
  });

  it('TC-R1-03-40 ip null is refused with the role candidate', () => {
    expect(CTX1.actorRole).toBe('candidate');
    expect(codeOf(ctx({ ip: null }))).toBe('invalid_ip');
  });

  it('TC-R1-03-36 (unit) a device of 513 code points is cut to 512', () => {
    const result = validateAuditContext(ctx({ device: 'ক'.repeat(513) }));
    expect(Array.from(result.device ?? '')).toHaveLength(512);
    expect(result.device).toBe('ক'.repeat(512));
  });

  it('TC-R1-03-36 (unit) a device of 512 code points, null or absent is not changed', () => {
    const long = 'ক'.repeat(512);
    expect(validateAuditContext(ctx({ device: long })).device).toBe(long);
    expect(validateAuditContext(ctx({ device: null })).device).toBeNull();
    const withoutDevice: AuditContext = {
      actorId: null,
      actorRole: 'anonymous',
      action: 'a',
      ip: '::1',
    };
    expect(validateAuditContext(withoutDevice)).not.toHaveProperty('device');
  });

  it('TC-R1-03-36 (unit) the result is a copy; the input is not changed', () => {
    const input = ctx({ device: 'ক'.repeat(513) });
    const result = validateAuditContext(input);
    expect(result).not.toBe(input);
    expect(Array.from(input.device ?? '')).toHaveLength(513);
  });
});
