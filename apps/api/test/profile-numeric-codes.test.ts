// Numeric text codes at the API (R1-12, owner answer Q7, second answer): a master code is text.
// The code "17" works, "017" is another code, and a JSON number, Bengali digits or a code with a
// space are refused. An English name in nameBn is given as it is.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, expectError, type ApiApp } from './account-world.js';
import {
  ADDR1,
  MASTERS,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type MastersFile,
  type ProfileWorld,
} from './profile-world.js';

const world = useProfileWorld();

// M10 of TC-R1-12-103: M0 with the districts 17 and 017, the subdivision 1701 of 17 and the
// police station 170101 of 1701 (commissionerate 17).
function m10(file: MastersFile): MastersFile {
  file.districts.push(
    {
      code: '17',
      nameEn: 'Test District Seventeen',
      nameBn: 'পরীক্ষা জেলা সতেরো',
      active: true,
    },
    {
      code: '017',
      nameEn: 'Test District Zero One Seven',
      nameBn: 'পরীক্ষা জেলা শূন্য এক সাত',
      active: true,
    },
  );
  file.subdivisions.push({
    code: '1701',
    districtCode: '17',
    nameEn: 'Test Subdivision',
    nameBn: 'পরীক্ষা মহকুমা',
    active: true,
  });
  file.policeStations.push({
    code: '170101',
    subdivisionCode: '1701',
    commissionerateCode: '17',
    nameEn: 'Test PS',
    nameBn: 'পরীক্ষা থানা',
    active: true,
  });
  return file;
}

interface Started {
  c: ApiApp;
  id: string;
  k1: string;
}

// A1 with a session K1 on a new app C, and PERS1 (version 1).
async function start(w: ProfileWorld): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const k1 = await w.login(c, '9876500001', P1);
  expect((await w.put('personal', k1, { version: 0, ...PERS1 })).status).toBe(200);
  return { c, id: account.id, k1 };
}

describe('numeric text codes', () => {
  it('TC-R1-12-103 a code is text: "17" works, and "017" is another code', async () => {
    const w = world();
    const { c, id, k1 } = await start(w);
    const answers: request.Response[] = [];
    const get = async (path: string): Promise<request.Response> => {
      const res = await c.send('get', path, { cookie: k1 });
      answers.push(res);
      return res;
    };
    const address = async (
      version: number,
      permanent: Record<string, unknown>,
    ): Promise<request.Response> => {
      const res = await w.put('address', k1, {
        version,
        permanent,
        confirmPermanentStateCode: permanent.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      });
      answers.push(res);
      return res;
    };

    // (a)
    expect(await w.loadFile(m10(w.m0()), 'R1-12 test change')).toStrictEqual({
      inserted: 4,
      updated: 0,
      unchanged: 21,
    });

    // (b) Each code is a JSON string.
    const b = await get(`${MASTERS}/districts`);
    expect(b.status).toBe(200);
    expect(b.text).toBe(
      '[{"code":"TD2","nameEn":"Nadia","nameBn":"নদিয়া"},{"code":"TD1","nameEn":"Paschim Bardhaman","nameBn":"পশ্চিম বর্ধমান"},{"code":"17","nameEn":"Test District Seventeen","nameBn":"পরীক্ষা জেলা সতেরো"},{"code":"017","nameEn":"Test District Zero One Seven","nameBn":"পরীক্ষা জেলা শূন্য এক সাত"}]',
    );
    for (const item of b.body as { code: unknown }[]) expect(typeof item.code).toBe('string');

    // (c), (d)
    const cc = await get(`${MASTERS}/districts/17/police-stations`);
    expect(cc.status).toBe(200);
    expect(cc.text).toBe('[{"code":"170101","nameEn":"Test PS","nameBn":"পরীক্ষা থানা"}]');
    const d = await get(`${MASTERS}/districts/017/police-stations`);
    expect(d.status).toBe(200);
    expect(d.text).toBe('[]');

    // (e)
    const e = await address(1, { ...ADDR1, districtCode: '17', policeStationCode: '170101' });
    expect(e.status).toBe(200);
    expect((e.body as { version: number }).version).toBe(2);
    const district = (e.body as { address: { permanent: { district: { code: unknown } } } }).address
      .permanent.district;
    expect(district.code).toBe('17');
    expect(typeof district.code).toBe('string');
    expect(await w.profileRow(id)).toMatchObject({
      perm_district_code: '17',
      perm_subdivision_code: '1701',
      perm_police_station_code: '170101',
    });
    const events = (await w.auditEvents('profile.address_update')).filter(
      (row) => row.request_id === e.headers['x-request-id'],
    );
    expect(events).toHaveLength(1);
    const newValue = events[0]?.new_value as { permanent: { districtCode: unknown } };
    expect(newValue.permanent.districtCode).toBe('17');

    await expectNoChange(w, id, async () => {
      // (f) 017 is not 17.
      expectFieldErrors(
        await address(2, { ...ADDR1, districtCode: '017', policeStationCode: '170101' }),
        [{ path: 'permanent.policeStationCode', code: 'master_mismatch' }],
      );
      // (g) A JSON number; (h) Bengali digits; (i) a space.
      for (const districtCode of [17, '১৭', ' 17']) {
        expectError(
          await address(2, { ...ADDR1, districtCode, policeStationCode: '170101' }),
          400,
          'bad_request',
        );
      }
      // (j) Bengali digits in the path.
      expectError(
        await get(`${MASTERS}/districts/%E0%A7%A7%E0%A7%AD/police-stations`),
        400,
        'bad_request',
      );
    });
    for (const res of answers) expect(res.status).not.toBe(500);

    // 1 check of the loader with the test world: the code "1.7" of a new district.
    const bad = m10(w.m0());
    bad.districts.push({ code: '1.7', nameEn: 'Bad Code', nameBn: 'ভুল কোড', active: true });
    await expect(w.loadFile(bad, 'R1-12 test change')).rejects.toMatchObject({
      code: 'master_code_invalid',
      row: null,
    });
  });

  it('TC-R1-12-105 (API) the English name in nameBn is given as it is', async () => {
    const w = world();
    const { c, k1 } = await start(w);
    const file = w.m0();
    for (const row of file.districts) if (row.code === 'TD2') row.nameBn = 'Nadia';
    expect(await w.loadFile(file, 'R1-12 test change')).toStrictEqual({
      inserted: 0,
      updated: 1,
      unchanged: 20,
    });
    const res = await c.send('get', `${MASTERS}/districts`, { cookie: k1 });
    expect(res.status).toBe(200);
    expect(res.text).toContain('{"code":"TD2","nameEn":"Nadia","nameBn":"Nadia"}');
  });
});
