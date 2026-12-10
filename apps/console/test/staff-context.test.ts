import { describe, expect, it } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import {
  decodeStaff,
  encodeStaff,
  requestIdOfRequest,
  staffOfRequest,
} from '../lib/staff-context.js';

const SB: MeView = {
  id: '7d0c9a36-5a8e-4b3b-9d55-0c0c7a0f6b11',
  email: 'sb@prb.example.test',
  name: 'সৌরভ পাল',
  role: 'super_admin',
  passwordMustChange: false,
  permissions: [{ code: 'helpdesk.search', driveCode: 'kpsi26', boardCode: null, venueCode: null }],
};

describe('the staff header of proxy.ts', () => {
  it('TC-R1-24-36 (context) the header keeps the answer of /admin/v1/me', () => {
    const value = encodeStaff(SB);
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeStaff(value)).toEqual(SB);
    for (const bad of [null, '', 'abc', Buffer.from('{"name":1}').toString('base64url')]) {
      expect(decodeStaff(bad), String(bad)).toBeUndefined();
    }
  });
});

describe('a request that the proxy did not see', () => {
  const headersOf =
    (values: Record<string, string>) =>
    (name: string): string | null =>
      values[name] ?? null;

  it('TC-R1-24-36 (context) a prefetch request gives no staff member and no request ID', () => {
    const staff = encodeStaff(SB);
    // The matcher of proxy.ts skips these requests, so their x-prb-* headers come from the browser.
    for (const prefetch of [
      { 'next-router-prefetch': '1' },
      { purpose: 'prefetch' },
      { purpose: 'Prefetch' },
    ]) {
      const get = headersOf({ 'x-prb-staff': staff, 'x-prb-request-id': 'x', ...prefetch });
      expect(staffOfRequest(get), JSON.stringify(prefetch)).toBeUndefined();
      expect(requestIdOfRequest(get), JSON.stringify(prefetch)).toBeUndefined();
    }
  });

  it('TC-R1-24-36 (context) a request of the proxy gives the staff member and the request ID', () => {
    const get = headersOf({ 'x-prb-staff': encodeStaff(SB), 'x-prb-request-id': 'rid-1' });
    expect(staffOfRequest(get)).toEqual(SB);
    expect(requestIdOfRequest(get)).toBe('rid-1');
    expect(staffOfRequest(headersOf({}))).toBeUndefined();
    expect(requestIdOfRequest(headersOf({}))).toBeUndefined();
  });
});
