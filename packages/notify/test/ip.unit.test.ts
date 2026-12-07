import { describe, expect, it } from 'vitest';
import { NotifyError, ipLimitKey } from '../src/index.js';

describe('the IP limit key', () => {
  it('TC-R1-05-31 (unit) the limit key of an IP address', () => {
    const cases: [string, string][] = [
      ['203.0.113.7', '203.0.113.7'],
      ['::ffff:203.0.113.7', '203.0.113.7'],
      ['::ffff:cb00:7107', '203.0.113.7'],
      ['2001:db8:1:2::10', '2001:db8:1:2::/64'],
      ['2001:0DB8:0001:0002:0000:0000:0000:0011', '2001:db8:1:2::/64'],
      ['2001:db8:1:3::10', '2001:db8:1:3::/64'],
      ['::1', '0:0:0:0::/64'],
    ];
    for (const [ip, key] of cases) expect(ipLimitKey(ip), ip).toBe(key);

    for (const ip of [
      'fe80::1%eth0',
      "203.0.113.7'; drop table notification_log; --",
      '',
      '198.51.100.99, 203.0.113.7',
    ]) {
      let error: unknown;
      try {
        ipLimitKey(ip);
      } catch (e) {
        error = e;
      }
      expect(error, ip).toBeInstanceOf(NotifyError);
      expect((error as NotifyError).code).toBe('invalid_ip');
      expect((error as NotifyError).message).toBe('invalid_ip');
    }
  });

  it('TC-R1-05-31 (unit, forms) other IPv6 forms give the key of their /64', () => {
    expect(ipLimitKey('::')).toBe('0:0:0:0::/64');
    expect(ipLimitKey('2001:db8::')).toBe('2001:db8:0:0::/64');
    expect(ipLimitKey('2001:DB8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(ipLimitKey('64:ff9b::203.0.113.7')).toBe('64:ff9b:0:0::/64');
    expect(ipLimitKey('::203.0.113.7')).toBe('0:0:0:0::/64');
  });
});
