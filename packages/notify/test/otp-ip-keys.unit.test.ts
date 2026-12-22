// The keyed hash of the IP limit key in the key names of the OTP limit (R1-71): no key name has an
// IP address, the spelling variants of 1 address give 1 name, and the hash has its own input text.
import { createHmac } from 'node:crypto';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { NotifyError, otpIpCounterKey, otpIpHash, recipientHash } from '../src/index.js';
import { KEYRE, expectNoClear } from './support/otp-world.js';

const K1 = notifyTestEnv().OTP_HMAC_KEY;
const K2 = notifyTestEnv().OTP_HMAC_KEY;

// H(k, x): the expected hash of the IP limit key x, computed with createHmac.
function H(key: string, ipKey: string): string {
  return createHmac('sha256', key).update(`ip:${ipKey}`).digest('hex');
}

function name(ip: string): string {
  return otpIpCounterKey('req', otpIpHash(K1, ip), 2994396);
}

function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return null;
}

describe('the IP hash in the key names of the OTP limit', () => {
  it('TC-R1-71-01 the key name has the keyed hash of the IP limit key', () => {
    const req = otpIpCounterKey('req', otpIpHash(K1, '203.0.113.7'), 2994396);
    const verify = otpIpCounterKey('verify', otpIpHash(K1, '203.0.113.7'), 2994396);
    const v6 = otpIpCounterKey('req', otpIpHash(K1, '2001:db8:1:2::1'), 2994397);
    expect(req).toBe(`otp:ip:req:${H(K1, '203.0.113.7')}:2994396`);
    expect(req).toHaveLength(83);
    expect(verify).toBe(`otp:ip:verify:${H(K1, '203.0.113.7')}:2994396`);
    expect(verify).toHaveLength(86);
    expect(v6).toBe(`otp:ip:req:${H(K1, '2001:db8:1:2::/64')}:2994397`);
    for (const key of [req, verify, v6]) {
      expect(key).toMatch(KEYRE);
      expectNoClear(key);
    }
    const reqPart = req.slice('otp:ip:req:'.length, -':2994396'.length);
    const verifyPart = verify.slice('otp:ip:verify:'.length, -':2994396'.length);
    expect(reqPart).toBe(verifyPart);
  });

  it('TC-R1-71-02 the spelling variants of 1 address give 1 key name', () => {
    const a = ['203.0.113.7', '::ffff:203.0.113.7', '::ffff:cb00:7107', '::FFFF:203.0.113.7'];
    const b = [
      '2001:db8:1:2::1',
      '2001:db8:1:2:ffff:ffff:ffff:ffff',
      '2001:DB8:1:2::1',
      '2001:0db8:0001:0002:0000:0000:0000:0001',
      '2001:db8:1:2::abcd',
    ];
    const c = [
      '203.0.113.8',
      '2001:db8:1:3::1',
      '::203.0.113.7',
      '64:ff9b::203.0.113.7',
      '0.0.0.0',
      '::',
    ];
    const namesA = new Set(a.map(name));
    const namesB = new Set(b.map(name));
    const namesC = new Set(c.map(name));
    expect(namesA.size).toBe(1);
    expect(namesB.size).toBe(1);
    expect(namesC.size).toBe(5);
    expect(name('::203.0.113.7')).toBe(name('::'));
    for (const key of namesC) {
      expect(namesA.has(key)).toBe(false);
      expect(namesB.has(key)).toBe(false);
    }
  });

  it('TC-R1-71-03 the IP hash has its own input text and is different for each key', () => {
    expect(K1).not.toBe(K2);
    const hash = otpIpHash(K1, '203.0.113.7');
    expect(hash).toBe(H(K1, '203.0.113.7'));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const values = [
      hash,
      otpIpHash(K2, '203.0.113.7'),
      createHmac('sha256', K1).update('203.0.113.7').digest('hex'),
      recipientHash(K1, 'sms', '9876500001'),
      recipientHash(K1, 'email', 'ip@example.test'),
      createHmac('sha256', K1)
        .update('token:' + 'A'.repeat(43))
        .digest('hex'),
    ];
    expect(new Set(values).size).toBe(6);
    for (const value of values) {
      expect(value).not.toContain(K1);
      expect(value).not.toContain(K2);
    }
    for (const ip of ['fe80::1%eth0', '2001:db8:1:2::/64']) {
      const error = thrown(() => otpIpHash(K1, ip));
      expect(error).toBeInstanceOf(NotifyError);
      expect((error as NotifyError).code).toBe('invalid_ip');
    }
  });
});
