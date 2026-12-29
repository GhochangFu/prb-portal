// The public route of the advertisements (R1-103): each published drive with its public facts, no
// version that is not published, no session and no write. It shares the cache and the limit of the
// public list (R1-97).
import type * as DriveConfigRead from '@prb/drive-config/read';
import type { PublicAdvertisementFacts, PublicAdvertisementsResponse } from '@prb/eligibility';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGIN, eventsOf, expectError, setCookiesOf, type ApiApp } from './account-world.js';
import { EFR, efrDrive, seedAreaMasters } from './area-world.js';
import {
  DRIVE_CODES,
  driveJson,
  expectNothingWritten,
  seedVersion,
  setClock,
} from './drive-list-world.js';
import { routesOf } from './helpers.js';
import {
  C3,
  HIDDEN_STATES,
  OPEN_C3,
  clearCache,
  hidden,
  later,
  pub,
  seedEdit,
  setPublishState,
  windowsOf,
  withoutDriveRights,
} from './public-drives-world.js';
import { P1, cand, useSubmitWorld } from './submit-world.js';

const ADS = '/candidate/v1/public/advertisements';

/** The reads of a version since the start of the test. */
const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock('@prb/drive-config/read', async (importOriginal) => {
  const original = await importOriginal<typeof DriveConfigRead>();
  return {
    ...original,
    readConfigVersion: (...args: Parameters<typeof original.readConfigVersion>) => {
      reads.count += 1;
      return original.readConfigVersion(...args);
    },
  };
});

const world = useSubmitWorld();

beforeEach(() => {
  reads.count = 0;
});

/** `GET ADS` as a visitor: no cookie and no Origin. */
function ads(c: ApiApp, options: { cookie?: string; ip?: string } = {}): Promise<request.Response> {
  return c.send('get', ADS, { origin: null, ...options });
}

function listOf(res: request.Response): PublicAdvertisementFacts[] {
  return (res.body as PublicAdvertisementsResponse).advertisements;
}

function adOf(res: request.Response, code: string): PublicAdvertisementFacts {
  const found = listOf(res).find((one) => one.driveCode === code);
  if (found === undefined) throw new Error(`no ${code}`);
  return found;
}

const CODES = [...DRIVE_CODES].sort();
const codesOf = (res: request.Response): string[] =>
  listOf(res)
    .map((one) => one.driveCode)
    .sort();

const FACT_KEYS = [
  'driveCode',
  'names',
  'advertisementNo',
  'opensAt',
  'closesAt',
  'opensAtInstant',
  'closesAtInstant',
  'fee',
  'editWindow',
  'uploads',
  'newVersionAt',
  'ageOn',
  'ages',
  'fees',
  'choices',
  'rules',
  'moreRules',
  'documents',
  'posts',
  'officialPdf',
  'configVersion',
].sort();

describe('the public advertisements', () => {
  it('TC-R1-103-11 each published drive, also a closed one', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const res = await ads(c);
    expect(res.status, res.text).toBe(200);
    expect((res.body as PublicAdvertisementsResponse).now).toBe(C3);
    expect(codesOf(res)).toEqual(CODES);
    // The public list has no closed drive.
    expect((await pub(c)).text).not.toContain('kp_si_2023');
    for (const code of DRIVE_CODES) {
      const file = await driveJson(code);
      const one = adOf(res, code);
      expect(one).toMatchObject({
        names: file.names,
        advertisementNo: file.advertisementNo,
        opensAt: file.opensAt,
        closesAt: file.closesAt,
        ageOn: file.ageReferenceDate,
        moreRules: false,
        documents: [],
        posts: [],
      });
      expect(one.rules.length).toBeGreaterThan(0);
      expect(one.ages.length).toBeGreaterThan(0);
    }
    expect(adOf(res, 'kp_si_2023').fees).toEqual([
      { who: { en: 'Category is SC or ST', bn: expect.any(String) as string }, paise: 2000 },
      {
        who: {
          en: 'Category is General or OBC-A or OBC-B or OBC',
          bn: expect.any(String) as string,
        },
        paise: 27000,
      },
    ]);
  });

  it('TC-R1-103-12 no version that is not published', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const before = (await ads(c)).text;
    const check = async (label: string): Promise<void> => {
      await clearCache(c);
      const res = await ads(c);
      expect(res.status, label).toBe(200);
      expect(res.text, label).toBe(before);
    };
    await seedVersion(w, { code: 't_hid', version: 1, publish: false, edit: hidden('HIDDEN') });
    await seedVersion(w, { code: 't_creating', version: 1, state: 'creating' });
    await seedVersion(w, {
      code: 'wbp_cons_2024',
      version: 2,
      publish: false,
      edit: hidden('HIDDEN V2'),
    });
    expect(before).not.toContain('HIDDEN');
    await check('recorded');
    for (const state of HIDDEN_STATES) {
      await setPublishState(w, 'wbp_cons_2024', state);
      await check(state);
    }
  });

  it('TC-R1-103-13 only the keys of the contract', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await seedEdit(w);
    const res = await ads(c);
    expect(Object.keys(res.body as object).sort()).toEqual(['advertisements', 'now']);
    expect(codesOf(res)).toEqual([...CODES, 't_edit'].sort());
    for (const one of listOf(res)) expect(Object.keys(one).sort()).toEqual(FACT_KEYS);
    // No rule ID, no value of the staff and no internal name. TC-R1-103-08 has the inner keys.
    const words = [
      'ruleId',
      'domicile_ur',
      'ews_wb',
      'contentHash',
      'version',
      'recorded',
      'staff',
    ];
    for (const word of [...words, 'maxEdits', 'nco', 'esahaj', 'prb_', 'reason', 'SEED']) {
      expect(res.text).not.toContain(word);
    }
    const edit = adOf(res, 't_edit');
    expect(edit.editWindow?.opensAt).toBe('2024-04-08T00:00:00+05:30');
    expect(edit.documents.map((document) => [document.label.en, document.when])).toEqual([
      ['Mark sheet', null],
    ]);
  });

  it('TC-R1-103-14 no session is read, only GET, and no write', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    await expectNothingWritten(w, async () => {
      const plain = await ads(c);
      for (const cookie of [p1.cookie, 'x']) {
        const res = await ads(c, { cookie });
        expect(res.status).toBe(200);
        expect(res.text).toBe(plain.text);
        expect(setCookiesOf(res)).toEqual([]);
        expect(res.headers['cache-control']).toBe('no-store');
      }
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        for (const [origin, cookie, status, error] of [
          ['https://evil.example.test', p1.cookie, 403, 'forbidden'],
          [ORIGIN, undefined, 401, 'unauthorized'],
          [ORIGIN, p1.cookie, 404, 'not_found'],
        ] as const) {
          const call = request(c.server)[method](ADS).set('Origin', origin);
          expectError(
            await (cookie === undefined ? call : call.set('Cookie', cookie)),
            status,
            error,
          );
        }
      }
    });
    const m = await w.m();
    expect(routesOf(m.app).filter((route) => route.includes('advertisements'))).toEqual([]);
  });

  it('TC-R1-103-15 the limit of 1 address is for the 2 routes together', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_IP_LIMIT: '3' });
    setClock(w, C3);
    const c = await w.c();
    const ip = '203.0.113.10';
    expect((await pub(c, { ip })).status).toBe(200);
    expect((await ads(c, { ip })).status).toBe(200);
    expect((await pub(c, { ip })).status).toBe(200);
    const refused = await ads(c, { ip });
    expectError(refused, 429, 'too_many_requests');
    expect(refused.headers['retry-after']).toBe('60');
    expect((await ads(c, { ip: '203.0.113.11' })).status).toBe(200);
  });

  it('TC-R1-103-16 a rule on an area has the names of the places', async () => {
    const w = world();
    setClock(w, C3);
    await seedAreaMasters(w);
    await efrDrive(w);
    const c = await w.c();
    const efr = adOf(await ads(c), EFR);
    expect(efr.moreRules).toBe(false);
    expect(efr.rules[0]?.en).toContain('the subdivision Darjeeling or Kurseong Sub-Division');
    expect(eventsOf(c, 'public_rule_text_missing')).toEqual([]);

    // prb_app cannot read the masters: the drives stay, and the page says that a rule is not there.
    await w.central((client) => client.query('revoke select on subdivision from prb_app'));
    try {
      await clearCache(c);
      const res = await ads(c);
      expect(res.status).toBe(200);
      expect(codesOf(res)).toEqual([...CODES, EFR].sort());
      const without = adOf(res, EFR);
      expect(without.moreRules).toBe(true);
      expect(without.rules).toHaveLength(efr.rules.length - 1);
      expect(adOf(res, 'wbp_si_2024').moreRules).toBe(false);
    } finally {
      await w.central((client) => client.query('grant select on subdivision to prb_app'));
    }
    expect(eventsOf(c, 'public_area_names_failed')).toHaveLength(1);
    const lines = eventsOf(c, 'public_rule_text_missing');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      driveCode: EFR,
      ruleId: 'bengali_required',
      cause: 'unknown_area',
    });
    const log = c.logs.lines.join('\n');
    for (const part of ['Constable', 'Darjeeling', 'select ', 'postgres:']) {
      expect(log, part).not.toContain(part);
    }
  });

  it('TC-R1-103-17 the 2 routes share 1 load', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_IP_LIMIT: '1000' });
    setClock(w, C3);
    const c = await w.c();
    const all = await Promise.all(
      Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? ads(c) : pub(c))),
    );
    for (const res of all) expect(res.status).toBe(200);
    expect(reads.count).toBe(DRIVE_CODES.length);
    const list = all[1] as request.Response;
    expect(windowsOf(list)).toEqual(OPEN_C3.map((code) => `open ${code}`));
    for (const key of ['ages', 'fees', 'choices', 'moreRules', 'posts', 'ageOn']) {
      expect(list.text).not.toContain(`"${key}"`);
    }
  });

  it('TC-R1-103-18 an error of the database gives no empty list and no detail', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await withoutDriveRights(w, async () => {
      expectError(await ads(c), 500, 'internal_error');
    });
    expect((await ads(c)).status).toBe(200);
    // Old facts serve for 10 minutes.
    await withoutDriveRights(w, async () => {
      setClock(w, later(C3, 600));
      expect(codesOf(await ads(c))).toEqual(CODES);
      setClock(w, later(C3, 601));
      expectError(await ads(c), 500, 'internal_error');
    });
  });

  it('TC-R1-144-07 the number of the version that is published now', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    for (const code of DRIVE_CODES) expect(adOf(await ads(c), code).configVersion, code).toBe(1);
    // A version that is only recorded does not change the number.
    await seedVersion(w, { code: 'wbp_cons_2024', version: 2, publish: false });
    await clearCache(c);
    expect(adOf(await ads(c), 'wbp_cons_2024').configVersion).toBe(1);
    await seedVersion(w, { code: 'wbp_cons_2024', version: 3 });
    await clearCache(c);
    expect(adOf(await ads(c), 'wbp_cons_2024').configVersion).toBe(3);
    // The list of the home page does not have the number.
    expect((await pub(c)).text).not.toContain('configVersion');
  });
});
