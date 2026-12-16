import { describe, expect, it } from 'vitest';
import { clientIpOf } from '../lib/request-info.js';

describe('client address', () => {
  it('TC-R1-24-70 (unit) the client address is the last entry of X-Forwarded-For', () => {
    // 1 trusted proxy (TRUST_PROXY_HOPS=1, R1-46).
    expect(clientIpOf(null, 1)).toEqual({ ok: true, ip: undefined });
    expect(clientIpOf('203.0.113.7', 1)).toEqual({ ok: true, ip: '203.0.113.7' });
    expect(clientIpOf('198.51.100.9, 203.0.113.7', 1)).toEqual({ ok: true, ip: '203.0.113.7' });
    expect(clientIpOf('2001:db8::1', 1)).toEqual({ ok: true, ip: '2001:db8::1' });
    for (const value of ["1.2.3.4'; drop table audit_event--", '', '203.0.113.7,']) {
      expect(clientIpOf(value, 1), value).toEqual({ ok: false });
    }
  });
});

describe('client address with the hop count', () => {
  it('TC-R1-46-71 (unit) the client address is the entry of the first of TRUST_PROXY_HOPS trusted proxies', () => {
    const header = '198.51.100.9, 203.0.113.7, 10.0.0.1';
    // 2 hops (a CDN or WAF, then a load balancer): the entry that the first trusted proxy added.
    expect(clientIpOf(header, 2)).toEqual({ ok: true, ip: '203.0.113.7' });
    expect(clientIpOf(header, 1)).toEqual({ ok: true, ip: '10.0.0.1' });
    expect(clientIpOf(header, 3)).toEqual({ ok: true, ip: '198.51.100.9' });
    // Fewer entries than hops: the first entry (as the API: Express trust proxy).
    expect(clientIpOf('203.0.113.7', 2)).toEqual({ ok: true, ip: '203.0.113.7' });
    // 0 hops: the header is not read.
    expect(clientIpOf(header, 0)).toEqual({ ok: true, ip: undefined });
    expect(clientIpOf("1.2.3.4'; drop", 0)).toEqual({ ok: true, ip: undefined });
    // An entry of the client (before the trusted part) is not read; a bad trusted entry is 400.
    expect(clientIpOf("x'; drop, 203.0.113.7, 10.0.0.1", 2)).toEqual({
      ok: true,
      ip: '203.0.113.7',
    });
    for (const value of ['203.0.113.7, x', 'x, 203.0.113.7', '203.0.113.7,', ', 203.0.113.7']) {
      expect(clientIpOf(value, 2), value).toEqual({ ok: false });
    }
  });
});
