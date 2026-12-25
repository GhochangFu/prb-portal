// The audit acceptance test of the candidate profile (R1-12), of the lists of the profile page and
// of the public pages (R1-36).
import { describe, expect, it } from 'vitest';
import { P1 } from './account-world.js';
import { useAcceptance } from './audit-acceptance-world.js';
import { AA1, MASTERS, useProfileWorld } from './profile-world.js';

const world = useProfileWorld();
const log = useAcceptance('profile', () => world().pg);

describe('the functions of the profile in the audit log', () => {
  it('TC-R1-36-05 (a) each section is saved, the Aadhaar number is set and removed, the profile is read', async () => {
    const w = world();
    const account = await w.seedA1();
    const c = await w.c();
    const cookie = await w.login(c, account.mobile, P1);
    await w.full(cookie, AA1);
    expect((await w.getProfile(cookie)).status).toBe(200);
    const removed = await w.put('aadhaar', cookie, { version: 5, aadhaar: null });
    expect(removed.status, removed.text).toBe(200);
  });

  it('TC-R1-36-05 (b) the lists and the public pages', async () => {
    const w = world();
    const c = await w.c();
    const cookie = await w.login(c, (await w.seedA1()).mobile, P1);
    for (const path of [
      `${MASTERS}/states`,
      `${MASTERS}/districts`,
      `${MASTERS}/districts/TD1/police-stations`,
      '/candidate/v1/public/drives',
      '/candidate/v1/public/advertisements',
    ]) {
      const res = await c.send('get', path, { cookie });
      expect(res.status, `${path} ${res.text}`).toBe(200);
    }
  });

  it('TC-R1-36-05 (c) each function of the profile is proved', () => {
    log.expectAreaProved();
  });
});
