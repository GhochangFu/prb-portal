// The drive list of the candidate group (R1-13): GET /candidate/v1/drives with the eligibility of
// the profile of the session, the window of each drive, the profile that is not complete, the
// session, the cache header and the methods that are not GET.
import { readFile } from 'node:fs/promises';
import { publishForTest } from '@prb/drive-config/test-support';
import type { DriveListResponse } from '@prb/eligibility';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  IPA,
  ORIGIN,
  SESSION,
  SESSION_COOKIE,
  UA,
  eventsOf,
  expectError,
  randomToken,
} from './account-world.js';
import {
  DRIVES,
  T1,
  T2,
  T3,
  bare,
  cand,
  codesOf,
  driveFile,
  driveJson,
  expectNothingWritten,
  itemOf,
  list,
  personal,
  publishDb,
  ruleOf,
  seedVersion,
  setClock,
  useDriveListWorld,
} from './drive-list-world.js';
import { bad } from './profile-bad.js';
import { AA1, ADDR1, EDU1, LANG1 } from './profile-world.js';

const world = useDriveListWorld();

// The 3 open drives of T1, in their order (TC-R1-13-01).
const OPEN_T1 = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];
const P1_VALUES = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' } as const;

describe('the drive list', () => {
  it('TC-R1-13-01 lists the open drives with the eligibility of the profile', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);

    const res = await list(c, p1.cookie);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(codesOf(res)).toEqual(OPEN_T1);
    for (const code of OPEN_T1) {
      const item = itemOf(res, code);
      const file = await driveJson(code);
      expect(item.version).toBe(1);
      expect(item.window).toBe('open');
      expect(item.eligibility.overall).toBe('eligible');
      expect(item.eligibility.missingSections).toStrictEqual([]);
      expect(item.canStart).toBe(true);
      expect(item.names).toStrictEqual(file.names);
      expect(item.advertisementNo).toBe(file.advertisementNo);
      expect(item.opensAt).toBe(file.opensAt);
      expect(item.closesAt).toBe(file.closesAt);
      // The same bytes as in the file, in NFC.
      const raw = await readFile(driveFile(code));
      expect(raw.includes(Buffer.from(item.names.bn))).toBe(true);
      expect(item.names.bn).toBe(item.names.bn.normalize('NFC'));
      expect(item.eligibility.rules.map((rule) => rule.ruleId)).toEqual(
        code === 'wbp_si_2024' ? ['age', 'post_gender'] : ['age'],
      );
      for (const rule of item.eligibility.rules) {
        expect(rule.outcome, `${code} ${rule.ruleId}`).toBe('meets');
        expect(rule.reason).toBeNull();
      }
    }
    expect(itemOf(res, 'wbp_si_2024').names).toStrictEqual({
      en: 'WBP SI / LSI 2024',
      bn: 'পশ্চিমবঙ্গ পুলিশ এসআই / এলএসআই ২০২৪',
    });
    expect(itemOf(res, 'wbp_si_2024').opensAt).toBe('2024-03-09T06:00:01+05:30');
    const age = ruleOf(itemOf(res, 'wbp_cons_2024'), 'age');
    expect(age.text.en).toBe('Age on 1 January 2024: 18 to 30 years');
    expect(age.value?.en).toBe('You are 28 years 6 months 17 days');
  });

  it('TC-R1-13-02 lists a drive before its window, with canStart false', async () => {
    const w = world();
    setClock(w, T2);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const p4 = await cand(w, c, { ...P1_VALUES, dob: '1998-06-15' });

    for (const who of [p1, p4]) {
      const res = await list(c, who.cookie);
      expect(res.status).toBe(200);
      expect(codesOf(res)).toEqual(['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024']);
      const { drives } = res.body as DriveListResponse;
      expect(drives.map((item) => item.window)).toEqual([
        'open',
        'upcoming',
        'upcoming',
        'upcoming',
      ]);
      for (const item of drives.slice(1)) {
        expect(item.eligibility.overall, item.driveCode).toBe('eligible');
        expect(item.eligibility.rules.length).toBeGreaterThan(0);
        expect(item.canStart).toBe(false);
      }
    }

    const p4si = itemOf(await list(c, p4.cookie), 'kp_si_2023');
    expect(p4si.eligibility.overall).toBe('eligible');
    expect(ruleOf(p4si, 'age')).toMatchObject({
      outcome: 'meets',
      text: { en: 'Age on 1 January 2023: 20 to 27 years' },
    });
    expect(ruleOf(p4si, 'post_gender').outcome).toBe('meets');
    expect(p4si.canStart).toBe(true);

    const p1si = itemOf(await list(c, p1.cookie), 'kp_si_2023');
    expect(p1si.eligibility.overall).toBe('not_eligible');
    expect(ruleOf(p1si, 'age')).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'over_age',
      value: { en: 'You are 27 years 6 months 17 days' },
    });
    expect(p1si.canStart).toBe(false);
  });

  it('TC-R1-13-03 the first second of the window, in each time zone of the host', async () => {
    const w = world();
    const times = [
      '2024-03-09T00:30:00.000Z',
      '2024-03-09T00:30:00.999Z',
      '2024-03-09T00:30:01.000Z',
    ];
    setClock(w, times[0] ?? '');
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const bodies: Record<string, string[]> = {};
    const zone = process.env.TZ;
    try {
      for (const tz of ['UTC', 'Asia/Kolkata']) {
        process.env.TZ = tz;
        expect(new Date(0).getTimezoneOffset()).toBe(tz === 'UTC' ? 0 : -330);
        const texts: string[] = [];
        for (const [index, time] of times.entries()) {
          setClock(w, time);
          const cookie = await w.login(c, p1.mobile, p1.password);
          const res = await list(c, cookie);
          expect(res.status).toBe(200);
          const item = itemOf(res, 'wbp_si_2024');
          expect(item.window, time).toBe(index < 2 ? 'upcoming' : 'open');
          expect(item.canStart, time).toBe(index === 2);
          texts.push(res.text);
        }
        bodies[tz] = texts;
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
    expect(bodies.UTC).toStrictEqual(bodies['Asia/Kolkata']);
  });

  it('TC-R1-13-04 the last second of the window', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    for (const time of ['2024-04-05T18:29:00.000Z', '2024-04-05T18:29:59.999Z']) {
      setClock(w, time);
      const res = await list(c, await w.login(c, p1.mobile, p1.password));
      expect(codesOf(res), time).toEqual(['wbp_cons_2024', 'wbp_si_2024']);
      expect(itemOf(res, 'wbp_cons_2024')).toMatchObject({ window: 'open', canStart: true });
      expect(itemOf(res, 'wbp_si_2024').window).toBe('open');
    }
    setClock(w, '2024-04-05T18:30:00.000Z');
    const res = await list(c, await w.login(c, p1.mobile, p1.password));
    expect(codesOf(res)).toEqual(['wbp_si_2024']);
  });

  it('TC-R1-13-05 no drive in or before its window gives an empty list', async () => {
    const w = world();
    setClock(w, T3);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const res = await list(c, p1.cookie);
    expect(res.status).toBe(200);
    expect(res.text).toBe('{"drives":[]}');
  });

  it('TC-R1-13-07 a new version shows with no restart', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const first = await list(c, p1.cookie);
    expect(codesOf(first)).toEqual(OPEN_T1);

    await seedVersion(w, {
      code: 'wbp_cons_2024',
      version: 2,
      edit(config) {
        config.closesAt = '2024-04-12T23:59:59+05:30';
        // The edit window starts after the new close (a rule of the loader).
        config.editWindow = {
          opensAt: '2024-04-15T00:00:00+05:30',
          closesAt: '2024-04-21T23:59:59+05:30',
          maxEdits: 1,
        };
        const age = (config.rules as { age: { bands: { id: string; maxYears: number }[] } }).age;
        const band = age.bands.find((entry) => entry.id === 'g_mf');
        if (band === undefined) throw new Error('no band g_mf');
        band.maxYears = 27;
      },
    });
    const res = await list(c, p1.cookie);
    const item = itemOf(res, 'wbp_cons_2024');
    expect(item.version).toBe(2);
    expect(item.closesAt).toBe('2024-04-12T23:59:59+05:30');
    expect(ruleOf(item, 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_claim',
      text: { en: 'Age on 1 January 2024: 18 to 27 years' },
    });
    expect(item.eligibility.overall).toBe('unknown');
    expect(codesOf(res)).toEqual(['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024']);
  });

  it('TC-R1-29-54 (api) a recorded version that is not published is not in the list', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    await seedVersion(w, { code: 'kp_cons_2024', version: 2, publish: false });
    const before = await list(c, p1.cookie);
    expect(itemOf(before, 'kp_cons_2024').version).toBe(1);

    await publishForTest(publishDb(), { driveCode: 'kp_cons_2024', version: 2 });
    const after = await list(c, p1.cookie);
    expect(itemOf(after, 'kp_cons_2024').version).toBe(2);
  });

  it('TC-R1-13-22 a profile that is not complete', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const dob = '1995-06-15';
    const address = (stationCode: string) => ({
      version: 1,
      permanent: { ...ADDR1, policeStationCode: stationCode },
      confirmPermanentStateCode: ADDR1.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
    });
    const expectItems = async (
      cookie: string,
      check: (item: DriveListResponse['drives'][number]) => void,
    ) => {
      const res = await list(c, cookie);
      expect(res.status).toBe(200);
      expect(codesOf(res)).toEqual(OPEN_T1);
      for (const item of (res.body as DriveListResponse).drives) check(item);
    };
    const incomplete = (missing: string[]) => (item: DriveListResponse['drives'][number]) => {
      expect(item.eligibility).toStrictEqual({
        overall: 'profile_incomplete',
        missingSections: missing,
        rules: [],
      });
      expect(item.fee).toBeNull();
      expect(item.canStart).toBe(false);
    };

    // (a) No profile row.
    const a = await bare(w, c, dob);
    await expectItems(a.cookie, incomplete(['personal', 'address', 'education', 'languages']));

    // (b) Personal only.
    const b = await bare(w, c, dob);
    expect(
      (await w.put('personal', b.cookie, { version: 0, ...personal('male', 'UR') })).status,
    ).toBe(200);
    await expectItems(b.cookie, incomplete(['address', 'education', 'languages']));

    // (c) Each section, then the police station TP112 is made inactive.
    const cc = await bare(w, c, dob);
    const steps: [Parameters<typeof w.put>[0], Record<string, unknown>][] = [
      ['personal', { version: 0, ...personal('male', 'UR') }],
      ['address', address('TP112')],
      ['education', { version: 2, items: EDU1 }],
      ['languages', { version: 3, items: LANG1 }],
    ];
    for (const [section, body] of steps) {
      expect((await w.put(section, cc.cookie, body)).status, section).toBe(200);
    }
    const m0 = w.m0();
    for (const row of m0.policeStations) if (row.code === 'TP112') row.active = false;
    await w.loadFile(m0, 'R1-13 test change');
    await expectItems(cc.cookie, incomplete(['address']));

    // (d) Personal and the address only.
    const d = await bare(w, c, dob);
    expect(
      (await w.put('personal', d.cookie, { version: 0, ...personal('male', 'UR') })).status,
    ).toBe(200);
    expect((await w.put('address', d.cookie, address('TP111'))).status).toBe(200);
    await expectItems(d.cookie, (item) => {
      expect(item.eligibility.overall).toBe('eligible');
      expect(item.eligibility.missingSections).toStrictEqual(['education', 'languages']);
      expect(item.eligibility.rules.length).toBeGreaterThan(0);
      expect(item.canStart).toBe(true);
    });

    // (e) P1 with an Aadhaar number that does not decrypt: the same answer.
    const e = await cand(w, c, P1_VALUES);
    expect((await w.put('aadhaar', e.cookie, { version: 4, aadhaar: AA1 })).status).toBe(200);
    const before = await list(c, e.cookie);
    expect(before.status).toBe(200);
    await bad(w, 'k9', e.id);
    const after = await list(c, e.cookie);
    expect(after.status).toBe(200);
    expect(after.body).toStrictEqual(before.body);
    expect(eventsOf(c, 'aadhaar_decrypt_failed')).toEqual([]);
  });

  it('TC-R1-13-23 no session gives 401 with no drive data', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const token = p1.cookie.slice(`${SESSION_COOKIE}=`.length);
    // (e) A session after "Log out".
    const out = await w.login(c, p1.mobile, p1.password);
    expect((await c.send('delete', SESSION, { cookie: out })).status).toBe(204);

    const expect401 = (res: request.Response, label: string) => {
      expectError(res, 401, 'unauthorized');
      expect(res.headers['cache-control'], label).toBe('no-store');
      for (const text of ['kp_', 'wbp_', 'Constable', 'ruleId']) {
        expect(res.text, label).not.toContain(text);
      }
    };
    await expectNothingWritten(w, async () => {
      expect401(await list(c, undefined), '(a)');
      expect401(await list(c, `${SESSION_COOKIE}=abc`), '(b)');
      expect401(await list(c, `${SESSION_COOKIE}=${randomToken()}`), '(c)');
      expect401(await list(c, out), '(e)');
      const bearer = await request(c.server)
        .get(DRIVES)
        .set('X-Forwarded-For', IPA)
        .set('User-Agent', UA)
        .set('Authorization', `Bearer ${token}`);
      expect401(bearer, '(f)');
      // (d) The session of P1 after its idle end (SESSION_IDLE_SECONDS 1800).
      setClock(w, new Date(Date.parse(T1) + 1801_000).toISOString());
      expect401(await list(c, p1.cookie), '(d)');
    });
  });

  it('TC-R1-13-24 each answer has Cache-Control: no-store', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    const ok = await list(c, p1.cookie);
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    const none = await list(c, undefined);
    expect(none.status).toBe(401);
    expect(none.headers['cache-control']).toBe('no-store');
    await w.central((client) => client.query('revoke select on drive_database from prb_app'));
    try {
      const failed = await list(c, p1.cookie);
      expectError(failed, 500, 'internal_error');
      expect(failed.headers['cache-control']).toBe('no-store');
    } finally {
      await w.central((client) => client.query('grant select on drive_database to prb_app'));
    }
  });

  it('TC-R1-13-28 the result follows the current profile', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const who = await cand(w, c, { ...P1_VALUES, dob: '1990-06-15' });
    const first = itemOf(await list(c, who.cookie), 'wbp_cons_2024');
    expect(first.eligibility.overall).toBe('unknown');
    expect(ruleOf(first, 'age').reason).toBe('depends_on_claim');

    const put = await w.put('personal', who.cookie, { version: 4, ...personal('male', 'SC') });
    expect(put.status).toBe(200);
    const second = itemOf(await list(c, who.cookie), 'wbp_cons_2024');
    expect(second.eligibility.overall).toBe('eligible');
    expect(ruleOf(second, 'age')).toMatchObject({
      outcome: 'meets',
      text: { en: 'Age on 1 January 2024: 18 to 35 years' },
    });
  });

  it('TC-R1-13-30 only GET has a result', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    await expectNothingWritten(w, async () => {
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        for (const [origin, status, error] of [
          [ORIGIN, 404, 'not_found'],
          ['https://evil.example.test', 403, 'forbidden'],
        ] as const) {
          const res = await request(c.server)
            [method](DRIVES)
            .set('X-Forwarded-For', IPA)
            .set('User-Agent', UA)
            .set('Origin', origin)
            .set('Cookie', p1.cookie);
          expectError(res, status, error);
        }
      }
    });
  });
});
