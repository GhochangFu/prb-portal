import { describe, expect, it } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import { decodeStaff, encodeStaff } from '../lib/staff-context.js';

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
