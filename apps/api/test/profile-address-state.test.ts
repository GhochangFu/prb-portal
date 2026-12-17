// An address in another state (R1-12, owner answer Q5): PUT /candidate/v1/profile/address with a
// state that is not West Bengal. Such an address has the district and the police station names as
// free text and no master code; an address in West Bengal (IN-WB) has the 2 master codes and no
// free-text name. The state is a master row: an unknown or inactive state is refused.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  ADDR1,
  ADDR3,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';

const world = useProfileWorld();

const ACTION = 'profile.address_update';

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// A1 with a session K1 on a new app C, and PERS1 (version 1).
async function start(w: ProfileWorld): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const cookie = await w.login(c, '9876500001', P1);
  const res = await w.put('personal', cookie, { version: 0, ...PERS1 });
  expect(res.status).toBe(200);
  return { c, id: account.id, cookie };
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function completeOf(res: request.Response): string[] {
  return (res.body as { completeSections: string[] }).completeSections;
}

function permanentOf(res: request.Response): Record<string, unknown> {
  return (res.body as { address: { permanent: Record<string, unknown> } }).address.permanent;
}

describe('an address in another state', () => {
  it('TC-R1-12-84 an address in another state has free-text names and no master codes', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    let version = 1;
    const statuses: number[] = [];
    const put = async (permanent: unknown): Promise<request.Response> => {
      const res = await w.put('address', cookie, {
        version,
        permanent,
        confirmPermanentStateCode: (permanent as { stateCode: string }).stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      });
      statuses.push(res.status);
      return res;
    };
    const accepted = async (permanent: unknown): Promise<request.Response> => {
      const res = await put(permanent);
      expect(res.status, JSON.stringify(permanent)).toBe(200);
      version = versionOf(res);
      return res;
    };
    const refused = async (
      permanent: unknown,
      fields: { path: string; code: string }[],
    ): Promise<void> => {
      await expectNoChange(w, id, async () => {
        expectFieldErrors(await put(permanent), fields);
      });
    };
    const badRequest = async (permanent: unknown): Promise<void> => {
      await expectNoChange(w, id, async () => {
        expectError(await put(permanent), 400, 'bad_request');
      });
    };

    // (a)
    const a = await accepted(ADDR3);
    expect(version).toBe(2);
    expect(permanentOf(a)).toStrictEqual({
      state: { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true },
      line: '45 Lake View Road',
      district: null,
      districtName: 'Sample District',
      subdivision: null,
      policeStation: null,
      policeStationName: 'Sample Town',
      postOffice: 'Sample Town',
      pinCode: '560001',
      railwayStation: 'Sample Town Halt',
    });
    expect(completeOf(a)).toContain('address');
    expect(await w.profileRow(id)).toMatchObject({
      perm_state_code: 'IN-AS',
      perm_district_code: null,
      perm_subdivision_code: null,
      perm_police_station_code: null,
      perm_district_name: 'Sample District',
      perm_police_station_name: 'Sample Town',
    });
    expect(await w.auditEvents(ACTION)).toHaveLength(1);

    // (b), (c) A master code in another state.
    await refused({ ...ADDR3, districtCode: 'TD1' }, [
      { path: 'permanent.districtCode', code: 'not_allowed' },
    ]);
    await refused({ ...ADDR3, policeStationCode: 'TP111' }, [
      { path: 'permanent.policeStationCode', code: 'not_allowed' },
    ]);
    // (d), (e) No district name.
    for (const districtName of [null, '   ']) {
      await refused({ ...ADDR3, districtName }, [
        { path: 'permanent.districtName', code: 'required' },
      ]);
    }
    // (f) 100 code points each; (g) 101 code points each.
    await accepted({
      ...ADDR3,
      districtName: 'জ'.repeat(100),
      policeStationName: 'থ'.repeat(100),
    });
    await refused({ ...ADDR3, districtName: 'জ'.repeat(101), policeStationName: 'থ'.repeat(101) }, [
      { path: 'permanent.districtName', code: 'too_long' },
      { path: 'permanent.policeStationName', code: 'too_long' },
    ]);
    // (h) Bengali names (sent in NFD) are stored and given in NFC.
    const districtName = 'নমুনা জেলা'.normalize('NFC');
    const policeStationName = 'নমুনা থানা'.normalize('NFC');
    const h = await accepted({
      ...ADDR3,
      districtName: districtName.normalize('NFD'),
      policeStationName: policeStationName.normalize('NFD'),
    });
    const row = (await w.profileRow(id)) ?? {};
    for (const [stored, given, nfc] of [
      [row.perm_district_name, permanentOf(h).districtName, districtName],
      [row.perm_police_station_name, permanentOf(h).policeStationName, policeStationName],
    ]) {
      expect(Buffer.from(String(stored), 'utf8')).toStrictEqual(Buffer.from(String(nfc), 'utf8'));
      expect(Buffer.from(String(given), 'utf8')).toStrictEqual(Buffer.from(String(nfc), 'utf8'));
    }
    // (i) No police station name.
    await refused({ ...ADDR3, policeStationName: null }, [
      { path: 'permanent.policeStationName', code: 'required' },
    ]);
    // (j), (k) A free-text name in West Bengal.
    await refused({ ...ADDR1, districtName: 'Paschim Bardhaman' }, [
      { path: 'permanent.districtName', code: 'not_allowed' },
    ]);
    await refused({ ...ADDR1, policeStationName: 'Asansol (North)' }, [
      { path: 'permanent.policeStationName', code: 'not_allowed' },
    ]);
    // (l), (m) No master code in West Bengal.
    await refused({ ...ADDR1, districtCode: null }, [
      { path: 'permanent.districtCode', code: 'required' },
    ]);
    await refused({ ...ADDR1, policeStationCode: null }, [
      { path: 'permanent.policeStationCode', code: 'required' },
    ]);
    // (n) An inactive state; (o) a state that is not there; (p) no state.
    await refused({ ...ADDR3, stateCode: 'IN-LD' }, [
      { path: 'permanent.stateCode', code: 'master_inactive' },
    ]);
    await refused({ ...ADDR3, stateCode: 'IN-ZZ' }, [
      { path: 'permanent.stateCode', code: 'master_unknown' },
    ]);
    await refused({ ...ADDR3, stateCode: null }, [
      { path: 'permanent.stateCode', code: 'required' },
    ]);
    // (q) A state code that does not have the ISO form (2 requests).
    await badRequest({ ...ADDR3, stateCode: 'in-as' });
    await badRequest({ ...ADDR3, stateCode: 'WB' });
    // (r) The PIN code of another state has the same rule.
    await refused({ ...ADDR3, pinCode: '056001' }, [
      { path: 'permanent.pinCode', code: 'pin_invalid' },
    ]);
    // (s) No key districtName.
    const { districtName: _left, ...noDistrictName } = ADDR3;
    expect(_left).toBe('Sample District');
    await badRequest(noDistrictName);
    // (u) The 2 master codes in another state.
    await refused({ ...ADDR1, stateCode: 'IN-AS' }, [
      { path: 'permanent.districtCode', code: 'not_allowed' },
      { path: 'permanent.districtName', code: 'required' },
      { path: 'permanent.policeStationCode', code: 'not_allowed' },
      { path: 'permanent.policeStationName', code: 'required' },
    ]);

    // (t) Back to West Bengal (after (a): the last saved address is an address in IN-AS).
    const changesBefore = (await w.auditChanges('candidate_profile')).length;
    await accepted(ADDR1);
    expect(await w.profileRow(id)).toMatchObject({
      perm_state_code: 'IN-WB',
      perm_district_code: 'TD1',
      perm_subdivision_code: 'TS11',
      perm_police_station_code: 'TP111',
      perm_district_name: null,
      perm_police_station_name: null,
    });
    const changes = (await w.auditChanges('candidate_profile')).slice(changesBefore);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.old_row).toMatchObject({
      perm_district_name: districtName,
      perm_police_station_name: policeStationName,
    });
    expect(changes[0]?.new_row).toMatchObject({
      perm_district_name: null,
      perm_police_station_name: null,
    });

    expect(statuses).not.toContain(500);
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });
});
