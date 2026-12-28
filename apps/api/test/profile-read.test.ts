// The profile read route of the candidate group (R1-12): an account with no profile row, and the
// admin group, which has no profile route and needs no Aadhaar key.
import { describe, expect, it } from 'vitest';
import { P1, expectError } from './account-world.js';
import { MASTERS, PERS1, PROFILE, useProfileWorld } from './profile-world.js';

const world = useProfileWorld();

describe('the profile read route', () => {
  it('TC-R1-12-24 an account with no profile row gives version 0 and writes nothing', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const before = await w.auditCounts();

    const res = await w.getProfile(k1);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toBe(
      '{"version":0,"personal":{"name":"ANANYA MONDAL","dateOfBirth":"2003-08-14","fatherName":null,"motherName":null,"gender":null,"category":null,"maritalStatus":null,"husbandName":null,"religion":null,"religionOther":null,"community":null,"obcCommunity":null},"contact":{"mobile":"9876500001","email":"ananya@example.test"},"aadhaar":null,"address":null,"permanentState":null,"education":[],"languages":[],"completeSections":["contact"],"pendingSections":[]}',
    );
    expect(await w.profileRow(a1.id)).toBeUndefined();
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-12-29 the admin group has no profile route and needs no key', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);

    // S2 without the 2 Aadhaar settings: loadApiConfig and createApp of the admin group pass.
    w.env = Object.fromEntries(
      Object.entries(w.env).filter(([name]) => !name.startsWith('AADHAAR_')),
    );
    expect(Object.keys(w.env).filter((name) => name.includes('AADHAAR'))).toEqual([]);
    const m = await w.m();

    const answers = [
      await m.send('get', PROFILE, { cookie: k1 }),
      await m.send('put', `${PROFILE}/personal`, { cookie: k1, body: { version: 0, ...PERS1 } }),
      await m.send('get', `${MASTERS}/states`, { cookie: k1 }),
      await m.send('get', `${MASTERS}/districts`, { cookie: k1 }),
    ];
    for (const res of answers) expectError(res, 404, 'not_found');
  });
});
