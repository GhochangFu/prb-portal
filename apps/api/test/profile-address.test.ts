// The address of the profile (R1-12, Task 11): PUT /candidate/v1/profile/address. The typed master
// columns, the address for communication, the master checks (unknown, mismatch, inactive), the
// limits of the free text and of the PIN code, and the shared lock of the masters (planner
// decision P11) against a master load at the same time (in a fixed order with held locks).
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, eventsOf, expectError, type ApiApp, type Row } from './account-world.js';
import {
  ADDR1,
  ADDR2,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type MastersFile,
  type ProfileWorld,
} from './profile-world.js';
import {
  untilAdvisoryWait,
  untilRowWait,
  withMigrator,
  withRepeatableRead,
} from './profile-locks.js';

const world = useProfileWorld();

const ACTION = 'profile.address_update';

type Address = typeof ADDR1;

// The round numbers in English words.
const WORDS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];

// No answer shows a technical detail.
const TECHNICAL =
  /stack|select |SQLSTATE|candidate_profile|police_station|perm_|comm_|23503|23514/i;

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

// PUT address with the permanent address, same and the address for communication.
function address(
  w: ProfileWorld,
  cookie: string,
  version: number,
  permanent: Address,
  same = true,
  communication: Address | null = null,
): Promise<request.Response> {
  return w.put('address', cookie, {
    version,
    permanent,
    confirmPermanentStateCode: permanent.stateCode,
    communicationSameAsPermanent: same,
    communication,
  });
}

// A1 with PERS1 and ADDR1 with the changes (same true), version 2.
async function startWithAddress(w: ProfileWorld, changes: Partial<Address> = {}): Promise<Started> {
  const started = await start(w);
  const res = await address(w, started.cookie, 1, { ...ADDR1, ...changes });
  expect(res.status).toBe(200);
  expect(versionOf(res)).toBe(2);
  return started;
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function completeOf(res: request.Response): string[] {
  return (res.body as { completeSections: string[] }).completeSections;
}

interface AddressAnswer {
  permanent: Record<string, unknown>;
  communicationSameAsPermanent: boolean | null;
  communication: Record<string, unknown> | null;
}

function addressOf(res: request.Response): AddressAnswer {
  return (res.body as { address: AddressAnswer }).address;
}

// M0 with the row of the code inactive.
function inactive(file: MastersFile, code: string): MastersFile {
  for (const rows of [file.districts, file.subdivisions, file.policeStations]) {
    for (const row of rows) if (row.code === code) row.active = false;
  }
  return file;
}

// Case (i) of TC-R1-12-49: a connection holds the exclusive lock of the masters (as a load); the
// save of ADDR1 (TP111) waits for the shared lock; then the connection makes TP111 inactive (the
// change of M4) and commits. The answer of the save.
function loadWinsOnTheLock(w: ProfileWorld, started: Started): Promise<request.Response> {
  return withMigrator(w, async (holder) => {
    await holder.query('begin');
    await holder.query('select pg_catalog.pg_advisory_xact_lock(7266, 1)');
    const saving = address(w, started.cookie, 2, ADDR1);
    await untilAdvisoryWait(w, 'ShareLock');
    await holder.query(
      "select pg_catalog.set_config('prb.actor_role', 'system', true), pg_catalog.set_config('prb.reason', 'R1-12 test', true)",
    );
    await holder.query(
      "update police_station set active = false, updated_at = now() where code = 'TP111'",
    );
    await holder.query('commit');
    return saving;
  });
}

// The save of case (i) lost: 422 master_inactive, no audit event of the save, the old address,
// and no log line profile_update_failed (never a 500).
async function expectLoadWon(
  w: ProfileWorld,
  started: Started,
  res: request.Response,
): Promise<void> {
  expect(res.status).not.toBe(500);
  expectFieldErrors(res, [{ path: 'permanent.policeStationCode', code: 'master_inactive' }]);
  // Only the event of the address of the start.
  expect(await w.auditEvents(ACTION)).toHaveLength(1);
  const row = await w.profileRow(started.id);
  expect(row).toMatchObject({ version: 2, perm_police_station_code: 'TP112' });
  expect(eventsOf(started.c, 'profile_update_failed')).toEqual([]);
}

// The text of an answer without the JSON form of the given value (a value of the address can hold
// any text).
function withoutValue(res: request.Response, value: string): string {
  return res.text.split(JSON.stringify(value).slice(1, -1)).join('');
}

const IN_WB = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };
const TD1 = { code: 'TD1', nameEn: 'Paschim Bardhaman', nameBn: 'পশ্চিম বর্ধমান', active: true };
const TS11 = { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true };
const TP111 = { code: 'TP111', nameEn: 'Asansol (North)', nameBn: 'আসানসোল (উত্তর)', active: true };

describe('the address of the profile', () => {
  it('TC-R1-12-42 saves the permanent address with typed master columns', async () => {
    const w = world();
    const { id, cookie } = await start(w);
    const changesBefore = (await w.auditChanges('candidate_profile')).length;

    const res = await address(w, cookie, 1, ADDR1);
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(2);
    expect(addressOf(res)).toStrictEqual({
      permanent: {
        state: IN_WB,
        line: ADDR1.line,
        district: TD1,
        districtName: null,
        subdivision: TS11,
        policeStation: TP111,
        policeStationName: null,
        postOffice: ADDR1.postOffice,
        pinCode: ADDR1.pinCode,
        railwayStation: ADDR1.railwayStation,
      },
      communicationSameAsPermanent: true,
      communication: null,
    });
    expect(completeOf(res)).toContain('address');

    const row = (await w.profileRow(id)) ?? {};
    expect(row).toMatchObject({
      perm_state_code: 'IN-WB',
      perm_line: ADDR1.line,
      perm_district_code: 'TD1',
      perm_district_name: null,
      perm_subdivision_code: 'TS11',
      perm_police_station_code: 'TP111',
      perm_police_station_name: null,
      perm_post_office: ADDR1.postOffice,
      perm_pin_code: ADDR1.pinCode,
      perm_railway_station: ADDR1.railwayStation,
      comm_same_as_perm: true,
    });
    // The 10 comm_ columns of an address.
    for (const column of [
      'comm_state_code',
      'comm_line',
      'comm_district_code',
      'comm_district_name',
      'comm_subdivision_code',
      'comm_police_station_code',
      'comm_police_station_name',
      'comm_post_office',
      'comm_pin_code',
      'comm_railway_station',
    ]) {
      expect(row[column], column).toBeNull();
    }

    const events = await w.auditEvents(ACTION);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expect(event).toMatchObject({
      actor_role: 'candidate',
      actor_id: id,
      object_type: 'candidate_profile',
      object_id: id,
    });
    // R1-93: the first address stores the state of residence too.
    expect(event.old_value).toStrictEqual({
      permanent: null,
      communicationSameAsPermanent: null,
      residenceStateCode: null,
    });
    expect(event.new_value).toStrictEqual({
      permanent: ADDR1,
      communicationSameAsPermanent: true,
      residenceStateCode: 'IN-WB',
    });
    const newValue = event.new_value as { permanent: Record<string, unknown> };
    // The 9 keys of the body (jsonb keeps no key order).
    expect(Object.keys(newValue.permanent).sort()).toEqual(Object.keys(ADDR1).sort());
    expect(Object.keys(newValue.permanent)).toHaveLength(9);
    expect(JSON.stringify(event.old_value)).not.toContain('subdivisionCode');
    expect(JSON.stringify(event.new_value)).not.toContain('subdivisionCode');
    const changes = (await w.auditChanges('candidate_profile')).slice(changesBefore);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'UPDATE', request_id: event.request_id });
  });

  it('TC-R1-12-43 saves another address for communication with Bengali text', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w);

    // (a)
    const a = await address(w, cookie, 2, ADDR1, false, ADDR2);
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(3);
    const line = String(addressOf(a).communication?.line);
    expect(Buffer.from(line, 'utf8')).toEqual(Buffer.from('১২ স্টেশন রোড, কৃষ্ণনগর', 'utf8'));
    expect(addressOf(a).communicationSameAsPermanent).toBe(false);
    expect(await w.profileRow(id)).toMatchObject({
      comm_same_as_perm: false,
      comm_state_code: 'IN-WB',
      comm_district_code: 'TD2',
      comm_subdivision_code: 'TS21',
      comm_police_station_code: 'TP211',
    });

    await expectNoChange(w, id, async () => {
      // (b)
      expectFieldErrors(await address(w, cookie, 3, ADDR1, true, ADDR2), [
        { path: 'communication', code: 'not_allowed' },
      ]);
      // (c)
      expectFieldErrors(await address(w, cookie, 3, ADDR1, false, null), [
        { path: 'communication', code: 'required' },
      ]);
    });
  });

  it('TC-R1-12-44 refuses a police station of another district', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w);

    await expectNoChange(w, id, async () => {
      // (a) A police station of another district.
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, policeStationCode: 'TP211' }), [
        { path: 'permanent.policeStationCode', code: 'master_mismatch' },
      ]);
      // (b) The subdivision is not a key of the body.
      expectError(
        await address(w, cookie, 2, { ...ADDR1, subdivisionCode: 'TS11' } as Address),
        400,
        'bad_request',
      );
      // (c) A police station that is not there.
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, policeStationCode: 'TP999' }), [
        { path: 'permanent.policeStationCode', code: 'master_unknown' },
      ]);
      // (d) Another district with TP111.
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, districtCode: 'TD2' }), [
        { path: 'permanent.policeStationCode', code: 'master_mismatch' },
      ]);
      // (e) The address for communication.
      expectFieldErrors(
        await address(w, cookie, 2, ADDR1, false, { ...ADDR2, policeStationCode: 'TP111' }),
        [{ path: 'communication.policeStationCode', code: 'master_mismatch' }],
      );
      // (f) A district that is not there.
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, districtCode: 'TD8' }), [
        { path: 'permanent.districtCode', code: 'master_unknown' },
        { path: 'permanent.policeStationCode', code: 'master_mismatch' },
      ]);
    });
  });

  it('TC-R1-12-45 refuses an inactive master row', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w);

    await expectNoChange(w, id, async () => {
      // (a) An inactive police station.
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, policeStationCode: 'TP119' }), [
        { path: 'permanent.policeStationCode', code: 'master_inactive' },
      ]);
      // (b) An active police station of an inactive subdivision (TS19).
      expectFieldErrors(await address(w, cookie, 2, { ...ADDR1, policeStationCode: 'TP191' }), [
        { path: 'permanent.policeStationCode', code: 'master_inactive' },
      ]);
      // (c) An inactive district.
      expectFieldErrors(
        await address(w, cookie, 2, { ...ADDR1, districtCode: 'TD9', policeStationCode: 'TP911' }),
        [
          { path: 'permanent.districtCode', code: 'master_inactive' },
          { path: 'permanent.policeStationCode', code: 'master_inactive' },
        ],
      );
    });
  });

  it('TC-R1-12-87 the stored subdivision is the subdivision of the police station', async () => {
    const w = world();
    const { id, cookie } = await start(w);

    // (a)
    const a = await address(w, cookie, 1, ADDR1);
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(2);
    expect(await w.profileRow(id)).toMatchObject({ perm_subdivision_code: 'TS11' });
    expect(addressOf(a).permanent.subdivision).toStrictEqual(TS11);

    // (b) Another police station of another subdivision of TD1.
    const changesBefore = (await w.auditChanges('candidate_profile')).length;
    const b = await address(w, cookie, 2, { ...ADDR1, policeStationCode: 'TP121' });
    expect(b.status).toBe(200);
    expect(versionOf(b)).toBe(3);
    expect(await w.profileRow(id)).toMatchObject({
      perm_subdivision_code: 'TS12',
      perm_police_station_code: 'TP121',
    });
    const changes = (await w.auditChanges('candidate_profile')).slice(changesBefore);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.old_row).toMatchObject({ perm_subdivision_code: 'TS11' });
    expect(changes[0]?.new_row).toMatchObject({ perm_subdivision_code: 'TS12' });
    const event = (await w.auditEvents(ACTION)).at(-1) ?? {};
    expect(event.request_id).toBe(b.headers['x-request-id']);
    expect(JSON.stringify(event.old_value)).not.toContain('subdivisionCode');
    expect(JSON.stringify(event.new_value)).not.toContain('subdivisionCode');

    // (c) A police station of another district.
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await address(w, cookie, 3, { ...ADDR1, policeStationCode: 'TP211' }), [
        { path: 'permanent.policeStationCode', code: 'master_mismatch' },
      ]);
    });

    // (d) M7: TS12 inactive.
    await w.loadFile(inactive(w.m0(), 'TS12'));
    const d = await w.getProfile(cookie);
    expect(d.status).toBe(200);
    expect(addressOf(d).permanent.subdivision).toStrictEqual({
      code: 'TS12',
      nameEn: 'Durgapur',
      nameBn: 'দুর্গাপুর',
      active: false,
    });
    expect(completeOf(d)).not.toContain('address');

    // (e) The police station of the inactive subdivision.
    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await address(w, cookie, 3, {
          ...ADDR1,
          policeStationCode: 'TP121',
          postOffice: 'Ushagram Bazar',
        }),
        [{ path: 'permanent.policeStationCode', code: 'master_inactive' }],
      );
    });

    // (f)
    const f = await address(w, cookie, 3, ADDR1);
    expect(f.status).toBe(200);
    expect(versionOf(f)).toBe(4);
    expect(await w.profileRow(id)).toMatchObject({ perm_subdivision_code: 'TS11' });
    expect(completeOf(f)).toContain('address');
  });

  it('TC-R1-12-46 a row that becomes inactive after the save', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w, { policeStationCode: 'TP112' });
    await w.loadFile(inactive(w.m0(), 'TP112'));

    // (a)
    const a = await w.getProfile(cookie);
    expect(a.status).toBe(200);
    expect(addressOf(a).permanent.policeStation).toStrictEqual({
      code: 'TP112',
      nameEn: 'Asansol (South)',
      nameBn: 'আসানসোল (দক্ষিণ)',
      active: false,
    });
    expect(completeOf(a)).not.toContain('address');

    // (b)
    await expectNoChange(w, id, async () => {
      const b = await address(w, cookie, 2, {
        ...ADDR1,
        policeStationCode: 'TP112',
        postOffice: 'Ushagram Bazar',
      });
      expectFieldErrors(b, [{ path: 'permanent.policeStationCode', code: 'master_inactive' }]);
    });

    // (c)
    const c = await address(w, cookie, 2, ADDR1);
    expect(c.status).toBe(200);
    expect(versionOf(c)).toBe(3);
    expect(completeOf(c)).toContain('address');
  });

  it('TC-R1-12-47 the limits of the PIN code and of the free text', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w);
    let version = 2;
    const accepted = async (changes: Partial<Address>): Promise<request.Response> => {
      const res = await address(w, cookie, version, { ...ADDR1, ...changes });
      expect(res.status, JSON.stringify(Object.keys(changes))).toBe(200);
      version = versionOf(res);
      return res;
    };
    const refused = async (
      changes: Partial<Address>,
      fields: { path: string; code: string }[],
    ): Promise<void> => {
      await expectNoChange(w, id, async () => {
        expectFieldErrors(await address(w, cookie, version, { ...ADDR1, ...changes }), fields);
      });
    };

    // (a), (b)
    await accepted({ pinCode: '100000' });
    await accepted({ pinCode: '999999' });
    // (c) to (f)
    for (const pinCode of ['71330', '7133030', '013303', '৭১৩৩০৩']) {
      await refused({ pinCode }, [{ path: 'permanent.pinCode', code: 'pin_invalid' }]);
    }
    // (g)
    await refused({ pinCode: '' }, [{ path: 'permanent.pinCode', code: 'required' }]);
    // (h), (i), (j)
    await accepted({ line: 'L'.repeat(200) });
    await refused({ line: 'L'.repeat(201) }, [{ path: 'permanent.line', code: 'too_long' }]);
    await refused({ line: '' }, [{ path: 'permanent.line', code: 'required' }]);
    // (k), (l)
    await accepted({ postOffice: 'P'.repeat(100) });
    await refused({ postOffice: 'P'.repeat(101) }, [
      { path: 'permanent.postOffice', code: 'too_long' },
    ]);
    await accepted({ railwayStation: 'R'.repeat(100) });
    await refused({ railwayStation: 'R'.repeat(101) }, [
      { path: 'permanent.railwayStation', code: 'too_long' },
    ]);
    // (m)
    const m = await accepted({ postOffice: 'উষাগ্রাম' });
    expect(addressOf(m).permanent.postOffice).toBe('উষাগ্রাম');
    // (n)
    const n = await accepted({ line: '  12/3   Station Road ' });
    expect(addressOf(n).permanent.line).toBe('12/3 Station Road');
    expect((await w.profileRow(id))?.perm_line).toBe('12/3 Station Road');
  });

  it('TC-R1-12-48 SQL text and HTML text are data; control characters are refused', async () => {
    const w = world();
    const { id, cookie } = await startWithAddress(w);
    const answers: request.Response[] = [];

    // (a)
    const sqlText = "12'; DROP TABLE candidate_profile;--";
    const a = await address(w, cookie, 2, { ...ADDR1, line: sqlText });
    expect(a.status).toBe(200);
    expect((await w.profileRow(id))?.perm_line).toBe(sqlText);
    const table = await w.central(async (client) => {
      const result = await client.query<{ name: string | null }>(
        "select to_regclass('public.candidate_profile')::text as name",
      );
      return result.rows[0]?.name;
    });
    expect(table).not.toBeNull();
    expect(withoutValue(a, sqlText)).not.toMatch(TECHNICAL);
    let version = versionOf(a);

    // (b), (c), (d)
    await expectNoChange(w, id, async () => {
      for (const line of ['12/3 Road\u0000', '12/3 Road\u0007', '12/3 Road\u202e']) {
        const res = await address(w, cookie, version, { ...ADDR1, line });
        expectFieldErrors(res, [{ path: 'permanent.line', code: 'invalid_character' }]);
        answers.push(res);
      }
    });

    // (e)
    const html = '<img src=x onerror=alert(1)>';
    const e = await address(w, cookie, version, { ...ADDR1, line: html });
    expect(e.status).toBe(200);
    expect((await w.profileRow(id))?.perm_line).toBe(html);
    expect(addressOf(e).permanent.line).toBe(html);
    expect(withoutValue(e, html)).not.toMatch(TECHNICAL);
    version = versionOf(e);

    // (f)
    await expectNoChange(w, id, async () => {
      const f = await address(w, cookie, version, {
        ...ADDR1,
        policeStationCode: "TP111' OR '1'='1",
      });
      expectError(f, 400, 'bad_request');
      answers.push(f);
    });
    for (const res of answers) expect(res.text).not.toMatch(TECHNICAL);
  });

  it('TC-R1-12-49 (i) the load commits while the save waits for the lock: 422', async () => {
    const w = world();
    const started = await startWithAddress(w, { policeStationCode: 'TP112' });
    const res = await loadWinsOnTheLock(w, started);
    await expectLoadWon(w, started, res);
  });

  it('TC-R1-12-49 (i) repeatable read: the check after the lock sees the load', async () => {
    const w = world();
    const started = await startWithAddress(w, { policeStationCode: 'TP112' });
    await withRepeatableRead(w, async () => {
      // A new app: its pool opens connections with the default of the role.
      const c = await w.c();
      const res = await loadWinsOnTheLock(w, started);
      await expectLoadWon(w, { ...started, c }, res);
    });
  });

  it('TC-R1-12-49 (ii) the save holds the lock: the load waits, the save comes first', async () => {
    const w = world();
    const { c, id, cookie } = await startWithAddress(w, { policeStationCode: 'TP112' });
    const m4 = inactive(w.m0(), 'TP111');

    const [res, load] = await withMigrator(w, async (holder) => {
      // The row is locked: the save takes the shared lock of the masters, then waits for the row.
      await holder.query('begin');
      await holder.query('select 1 from candidate_profile where account_id = $1 for update', [id]);
      const saving = address(w, cookie, 2, ADDR1);
      await untilRowWait(w);
      const loading = w.loadFile(m4);
      loading.catch(() => undefined);
      await untilAdvisoryWait(w, 'ExclusiveLock');
      await holder.query('commit');
      return Promise.all([saving, loading]);
    });
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(3);
    expect(load.updated).toBe(1);
    expect((await w.profileRow(id))?.perm_police_station_code).toBe('TP111');

    await w.pg.link();
    const requestId = res.headers['x-request-id'] as string;
    const saved = (await w.auditEvents(ACTION)).find((row) => row.request_id === requestId);
    const loaded = (await w.auditEvents('master.load')).at(-1);
    if (saved === undefined || loaded === undefined) throw new Error('no audit event');
    expect(BigInt(String(saved.seq)) < BigInt(String(loaded.seq))).toBe(true);
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });

  it('TC-R1-12-49 (iii) the load first, then the save: 422', async () => {
    const w = world();
    const { c, id, cookie } = await startWithAddress(w, { policeStationCode: 'TP112' });
    await w.loadFile(inactive(w.m0(), 'TP111'));
    await expectNoChange(w, id, async () => {
      const res = await address(w, cookie, 2, ADDR1);
      expectFieldErrors(res, [{ path: 'permanent.policeStationCode', code: 'master_inactive' }]);
    });
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });

  it('TC-R1-12-40 a save of 2 sections at the same time: 1 wins', async () => {
    const w = world();
    const { id, cookie } = await start(w);

    for (const word of WORDS) {
      const before = (await w.profileRow(id)) as Row;
      const version = before.version as number;
      const [personal, place] = await Promise.all([
        w.put('personal', cookie, { version, ...PERS1, fatherName: `FATHER A ${word}` }),
        address(w, cookie, version, { ...ADDR1, postOffice: `USHAGRAM ${word}` }),
      ]);
      expect([personal.status, place.status].sort(), word).toStrictEqual([200, 409]);
      const after = (await w.profileRow(id)) as Row;
      expect(after.version, word).toBe(version + 1);
      if (personal.status === 409) {
        expectError(personal, 409, 'profile_changed');
        expect(after.father_name).toBe(before.father_name);
        expect(after.perm_post_office).toBe(`USHAGRAM ${word}`);
      } else {
        expectError(place, 409, 'profile_changed');
        expect(after.perm_post_office).toBe(before.perm_post_office);
        expect(after.father_name).toBe(`FATHER A ${word}`);
      }
    }
  });
});
