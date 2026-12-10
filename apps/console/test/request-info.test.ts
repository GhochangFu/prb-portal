import { describe, expect, it } from 'vitest';
import { clientIpOf } from '../lib/request-info.js';

describe('client address', () => {
  it('TC-R1-24-70 (unit) the client address is the last entry of X-Forwarded-For', () => {
    expect(clientIpOf(null)).toEqual({ ok: true, ip: undefined });
    expect(clientIpOf('203.0.113.7')).toEqual({ ok: true, ip: '203.0.113.7' });
    expect(clientIpOf('198.51.100.9, 203.0.113.7')).toEqual({ ok: true, ip: '203.0.113.7' });
    expect(clientIpOf('2001:db8::1')).toEqual({ ok: true, ip: '2001:db8::1' });
    for (const value of ["1.2.3.4'; drop table audit_event--", '', '203.0.113.7,']) {
      expect(clientIpOf(value), value).toEqual({ ok: false });
    }
  });
});
