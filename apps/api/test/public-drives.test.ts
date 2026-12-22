// The public read route of the published drives (R1-97): the public facts, the window at each
// clock, no version that is not published, no session and no write.
import { publishForTest } from '@prb/drive-config/test-support';
import { noticesOf } from '@prb/eligibility';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, ORIGIN, UA, expectError, setCookiesOf, SESSION_COOKIE } from './account-world.js';
import {
  expectNothingWritten,
  publishDb,
  seedVersion,
  setClock,
  type Cand,
} from './drive-list-world.js';
import { expectNotInText, routesOf } from './helpers.js';
import {
  C0,
  C0U,
  C1,
  C1U,
  C2,
  C3,
  END,
  HIDDEN_STATES,
  LAST,
  OPEN_C3,
  PUB,
  bodyOf,
  clearCache,
  driveOf,
  hidden,
  later,
  namesOf,
  pub,
  seedEdit,
  setPublishState,
  windowsOf,
} from './public-drives-world.js';
import { B0, P1, cand, draftD4, draftD4s, submit, useSubmitWorld } from './submit-world.js';

// The submit world has the drive list world and a file store: TC-R1-97-05 needs an application.
const world = useSubmitWorld();

const JPEG = ['image/jpeg'];
/** The upload rules of a D4 file (no key `uploads`). */
const UPLOADS = {
  photo: { contentTypes: JPEG, minBytes: 10240, maxBytes: 51200, widthPx: 138, heightPx: 177 },
  signature: { contentTypes: JPEG, minBytes: 10240, maxBytes: 30720, widthPx: 350, heightPx: 90 },
  documents: { contentTypes: ['application/pdf'], minBytes: 102400, maxBytes: 307200 },
};

/** The fixed key list of the contract (D-1), with the path of each key. */
const KEYS = [
  'now',
  'drives',
  'drives.driveCode',
  'drives.names',
  'drives.names.en',
  'drives.names.bn',
  'drives.advertisementNo',
  'drives.opensAt',
  'drives.closesAt',
  'drives.opensAtInstant',
  'drives.closesAtInstant',
  'drives.window',
  'drives.fee',
  'drives.fee.minPaise',
  'drives.fee.maxPaise',
  'drives.editWindow',
  'drives.editWindow.opensAt',
  'drives.editWindow.closesAt',
  'drives.editWindow.opensAtInstant',
  'drives.editWindow.closesAtInstant',
  'drives.editWindow.state',
  'drives.uploads',
  ...['photo', 'signature', 'documents'].flatMap((part) => [
    `drives.uploads.${part}`,
    `drives.uploads.${part}.contentTypes`,
    `drives.uploads.${part}.minBytes`,
    `drives.uploads.${part}.maxBytes`,
  ]),
  ...['photo', 'signature'].flatMap((part) => [
    `drives.uploads.${part}.widthPx`,
    `drives.uploads.${part}.heightPx`,
  ]),
  'drives.newVersionAt',
].sort();

/** The path of each key of a value; the items of a list have the path of the list. */
function keyPaths(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => keyPaths(item, path));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => {
    const at = path === '' ? key : `${path}.${key}`;
    return [at, ...keyPaths(item, at)];
  });
}

describe('the public list of the drives', () => {
  it('TC-R1-97-01 the public list at C3', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const res = await pub(c);
    expect(res.status).toBe(200);
    const values = {
      window: 'open',
      editWindow: null,
      uploads: UPLOADS,
      newVersionAt: null,
    };
    expect(res.body).toStrictEqual({
      now: C3,
      drives: [
        {
          driveCode: 'kp_cons_2024',
          names: await namesOf('kp_cons_2024'),
          advertisementNo: 'KPCONSLADYCONS24',
          opensAt: '2024-03-01T00:00:01+05:30',
          closesAt: '2024-03-29T23:59:59+05:30',
          opensAtInstant: '2024-02-29T18:30:01.000Z',
          closesAtInstant: '2024-03-29T18:29:59.000Z',
          fee: { minPaise: 2000, maxPaise: 17000 },
          ...values,
        },
        {
          driveCode: 'wbp_cons_2024',
          names: await namesOf('wbp_cons_2024'),
          advertisementNo: 'CONLADYCON24',
          opensAt: '2024-03-07T00:00:01+05:30',
          closesAt: '2024-04-05T23:59:59+05:30',
          opensAtInstant: '2024-03-06T18:30:01.000Z',
          closesAtInstant: '2024-04-05T18:29:59.000Z',
          fee: { minPaise: 2000, maxPaise: 17000 },
          ...values,
        },
        {
          driveCode: 'wbp_si_2024',
          names: await namesOf('wbp_si_2024'),
          advertisementNo: 'SUBINSP2024',
          opensAt: '2024-03-09T06:00:01+05:30',
          closesAt: '2024-04-07T23:59:59+05:30',
          opensAtInstant: '2024-03-09T00:30:01.000Z',
          closesAtInstant: '2024-04-07T18:29:59.000Z',
          fee: { minPaise: 2000, maxPaise: 27000 },
          ...values,
        },
      ],
    });
    expect(driveOf(res, 'kp_cons_2024')?.names.en).toBe('KP Constable / Lady Constable 2024');
  });

  it('TC-R1-97-02 open or open soon', async () => {
    const w = world();
    setClock(w, C0);
    const c = await w.c();
    const lists: [string, string[]][] = [
      [C0, []],
      [C0U, ['upcoming kp_cons_2024', 'upcoming wbp_cons_2024', 'upcoming wbp_si_2024']],
      [C1U, ['open kp_cons_2024', 'upcoming wbp_cons_2024', 'upcoming wbp_si_2024']],
      [C2, ['open wbp_cons_2024', 'open wbp_si_2024']],
      [C1, ['open wbp_si_2024']],
    ];
    for (const [time, expected] of lists) {
      setClock(w, time);
      const res = await pub(c);
      expect(res.status, time).toBe(200);
      expect(windowsOf(res), time).toEqual(expected);
      expect(bodyOf(res).now).toBe(time);
    }
  });

  it('TC-R1-97-03 the first second', async () => {
    const w = world();
    setClock(w, '2024-02-29T18:30:00.999Z');
    const c = await w.c();
    expect(driveOf(await pub(c), 'kp_cons_2024')?.window).toBe('upcoming');
    setClock(w, '2024-02-29T18:30:01.000Z');
    expect(driveOf(await pub(c), 'kp_cons_2024')?.window).toBe('open');
  });

  it('TC-R1-97-04 the last minute in 3 time zones', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_CACHE_SECONDS: '0' });
    setClock(w, C3);
    const c = await w.c();
    const zone = process.env.TZ;
    const bodies: string[][] = [];
    try {
      for (const tz of ['UTC', 'Asia/Kolkata', 'America/New_York']) {
        process.env.TZ = tz;
        const texts: string[] = [];
        for (const time of ['2024-03-29T18:29:00.000Z', LAST, END]) {
          setClock(w, time);
          const res = await pub(c);
          expect(res.status).toBe(200);
          const window = driveOf(res, 'kp_cons_2024')?.window;
          expect(window, `${tz} ${time}`).toBe(time === END ? undefined : 'open');
          texts.push(res.text);
        }
        bodies.push(texts);
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
    expect(bodies[1]).toStrictEqual(bodies[0]);
    expect(bodies[2]).toStrictEqual(bodies[0]);
  });

  it('TC-R1-97-05 only the keys of the contract', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await seedEdit(w);
    // 1 candidate with a profile and a submitted application, and 1 with a draft.
    const submitted = await draftD4(w, c);
    const done = await submit(c, submitted.cookie, 'wbp_cons_2024', B0(submitted.version));
    expect(done.status, done.text).toBe(200);
    const applicationNo = (done.body as { applicationNo: string }).applicationNo;
    expect(applicationNo).toMatch(/^[A-Z0-9]+$/);
    const drafted = await draftD4s(w, c);

    const res = await pub(c, { cookie: submitted.cookie });
    expect(res.status).toBe(200);
    expect(windowsOf(res)).toContain('open t_edit');
    expect([...new Set(keyPaths(res.body))].sort()).toStrictEqual(KEYS);
    const words = [
      'eligibility',
      'canStart',
      'categoryLabel',
      'missingSections',
      'rules',
      'contentHash',
      'rulesVersion',
      'recordedAt',
      'maxEdits',
      'nco',
      'esahaj',
      'prb_drive_',
      'prb_central',
      'published',
      'superseded',
      'SEED',
      'reason',
      'MONDAL',
      applicationNo,
    ];
    const people = [submitted, drafted].flatMap((who: Cand) => [who.id, who.mobile, who.email]);
    for (const word of [...words, ...people]) expectNotInText(res.text, word);
  });

  it('TC-R1-97-06 no version that is not published', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const before = bodyOf(await pub(c)).drives;
    expect(before.map((drive) => drive.driveCode)).toEqual(OPEN_C3);

    const check = async (label: string): Promise<void> => {
      await clearCache(c);
      const res = await pub(c);
      expect(res.status, label).toBe(200);
      expect(res.text, label).not.toMatch(/HIDDEN|t_hid|t_creating|t_failed/);
      expect(bodyOf(res).drives, label).toStrictEqual(before);
    };
    await seedVersion(w, {
      code: 't_hid',
      version: 1,
      publish: false,
      edit: hidden('HIDDEN DRIVE'),
    });
    // A published version in a database that is not ready.
    await seedVersion(w, { code: 't_creating', version: 1, state: 'creating' });
    await seedVersion(w, { code: 't_failed', version: 1, state: 'failed' });
    await seedVersion(w, {
      code: 'wbp_cons_2024',
      version: 2,
      publish: false,
      edit: hidden('HIDDEN V2'),
    });
    await check('recorded');
    for (const state of HIDDEN_STATES) {
      await setPublishState(w, 'wbp_cons_2024', state);
      await check(state);
    }
  });

  it('TC-R1-97-07 no session is read', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    // The session of p1 is after its idle end (1800 s); the second session is active.
    setClock(w, later(C3, 1801));
    const cookie = await w.login(c, p1.mobile, p1.password);
    const key = w.sessionKey(cookie.slice(`${SESSION_COOKIE}=`.length));
    const sessionState = async () => ({
      value: await w.redis.hgetall(key),
      expires: await w.redis.expiretime(key),
      keys: await w.keys('sess:*'),
    });
    const before = await sessionState();
    expect(Object.keys(before.value).length).toBeGreaterThan(0);
    // A read of the session at this time would move its idle end.
    setClock(w, later(C3, 1900));

    const plain = await pub(c);
    expect(plain.status).toBe(200);
    for (const value of [undefined, cookie, p1.cookie, 'x', `${SESSION_COOKIE}=x`]) {
      const res = await pub(c, value === undefined ? {} : { cookie: value });
      expect(res.status).toBe(200);
      expect(res.text).toBe(plain.text);
      expect(setCookiesOf(res)).toEqual([]);
      expect(res.headers['cache-control']).toBe('no-store');
    }
    expect(await sessionState()).toStrictEqual(before);
  });

  it('TC-R1-97-08 only GET, and no write', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    await expectNothingWritten(w, async () => {
      expect((await pub(c)).status).toBe(200);
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        for (const [origin, cookie, status, error] of [
          ['https://evil.example.test', undefined, 403, 'forbidden'],
          ['https://evil.example.test', p1.cookie, 403, 'forbidden'],
          [ORIGIN, undefined, 401, 'unauthorized'],
          [ORIGIN, p1.cookie, 404, 'not_found'],
        ] as const) {
          let call = request(c.server)
            [method](PUB)
            .set('X-Forwarded-For', IPA)
            .set('User-Agent', UA)
            .set('Origin', origin);
          if (cookie !== undefined) call = call.set('Cookie', cookie);
          expectError(await call, status, error);
        }
      }
    });
    const m = await w.m();
    expect(routesOf(m.app).filter((route) => route.includes('public/drives'))).toEqual([]);
  });

  it('TC-R1-97-15 the edit window', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await seedEdit(w);
    const dates = {
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      opensAtInstant: '2024-04-07T18:30:00.000Z',
      closesAtInstant: '2024-04-14T18:29:59.000Z',
    };
    const steps: [string, string, string][] = [
      [C3, 'open', 'not_open'],
      ['2024-04-07T18:29:59.999Z', 'closed', 'not_open'],
      ['2024-04-07T18:30:00.000Z', 'closed', 'open'],
      ['2024-04-14T18:29:59.999Z', 'closed', 'open'],
    ];
    for (const [time, window, state] of steps) {
      setClock(w, time);
      const res = await pub(c);
      expect(driveOf(res, 't_edit'), time).toMatchObject({
        window,
        editWindow: { ...dates, state },
      });
      for (const drive of bodyOf(res).drives) {
        if (drive.driveCode !== 't_edit') expect(drive.editWindow, drive.driveCode).toBeNull();
      }
    }
    setClock(w, '2024-04-14T18:30:00.000Z');
    expect(bodyOf(await pub(c)).drives).toEqual([]);
  });

  it('TC-R1-97-21 the new-version date', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_CACHE_SECONDS: '0' });
    setClock(w, C3);
    const c = await w.c();
    const newVersion = async () => {
      const res = await pub(c);
      expect(res.status).toBe(200);
      const notices = noticesOf(bodyOf(res).drives, new Date(C3));
      return {
        at: driveOf(res, 'wbp_cons_2024')?.newVersionAt,
        notices: notices.filter((notice) => notice.type === 'version'),
      };
    };
    expect(await newVersion()).toStrictEqual({ at: null, notices: [] });
    await seedVersion(w, { code: 'wbp_cons_2024', version: 2, publish: false });
    expect(await newVersion()).toStrictEqual({ at: null, notices: [] });

    // 10 March 2024, 10:00 India time.
    const live = '2024-03-10T04:30:00.000Z';
    await publishForTest(publishDb(), {
      driveCode: 'wbp_cons_2024',
      version: 2,
      now: new Date(live),
    });
    const { at, notices } = await newVersion();
    expect(at).toBe(live);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ driveCode: 'wbp_cons_2024', atMs: Date.parse(live) });

    // The first published version of a drive is version 2.
    await seedVersion(w, { code: 't_first', version: 2 });
    const first = driveOf(await pub(c), 't_first');
    expect(first?.window).toBe('open');
    expect(first?.newVersionAt).toBeNull();
  });
});
