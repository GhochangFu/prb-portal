// The education and the languages of the profile (R1-12, Task 12): PUT
// /candidate/v1/profile/education and PUT /candidate/v1/profile/languages. The audit event of a
// change, the limits of the education list, the year in IST, and the value lists of the
// languages.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, T0, eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  ADDR1,
  EDU1,
  LANG1,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';

const world = useProfileWorld();

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// A1 with a session K1 on a new app C, PERS1 and ADDR1 (same true): version 2. With education,
// also EDU1: version 3.
async function start(w: ProfileWorld, education = false): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const cookie = await w.login(c, '9876500001', P1);
  const steps: [Parameters<ProfileWorld['put']>[0], Record<string, unknown>][] = [
    ['personal', { ...PERS1 }],
    [
      'address',
      {
        permanent: ADDR1,
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      },
    ],
  ];
  if (education) steps.push(['education', { items: EDU1 }]);
  for (const [index, [section, body]] of steps.entries()) {
    const res = await w.put(section, cookie, { version: index, ...body });
    expect(res.status, section).toBe(200);
  }
  return { c, id: account.id, cookie };
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

function completeOf(res: request.Response): string[] {
  return (res.body as { completeSections: string[] }).completeSections;
}

// The seconds from T0 to the time.
function secondsTo(time: string): number {
  return (Date.parse(time) - T0) / 1000;
}

// 1 education item with the changes.
function item(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    level: 'madhyamik',
    board: 'West Bengal Board of Secondary Education',
    year: 2019,
    rollNumber: null,
    marks: 60,
    grade: null,
    ...changes,
  };
}

describe('the education and the languages of the profile', () => {
  it('TC-R1-12-50 saves the education list with 1 audit event', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    const changesBefore = (await w.auditChanges('candidate_profile')).length;

    const res = await w.put('education', cookie, { version: 2, items: EDU1 });
    expect(res.status).toBe(200);
    expect(versionOf(res)).toBe(3);
    expect((res.body as { education: unknown }).education).toStrictEqual(EDU1);
    expect(completeOf(res)).toContain('education');

    const events = await w.auditEvents('profile.education_update');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: id,
      object_type: 'candidate_profile',
      object_id: id,
    });
    expect(events[0]?.old_value).toStrictEqual({ education: [] });
    expect(events[0]?.new_value).toStrictEqual({ education: EDU1 });
    const changes = (await w.auditChanges('candidate_profile')).slice(changesBefore);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'UPDATE' });
    expect((await w.profileRow(id))?.education).toStrictEqual(EDU1);
    expect(eventsOf(c, 'profile_updated').at(-1)).toMatchObject({
      accountId: id,
      section: 'education',
      result: 'changed',
      requestId: res.headers['x-request-id'],
    });
  });

  it('TC-R1-12-51 the limits of the education list and the IST year', async () => {
    const w = world();
    const started = await start(w, true);
    const { c, id } = started;
    let { cookie } = started;
    let version = 3;
    // A request that the server accepts: 200 and the next version.
    const accepted = async (items: unknown[]): Promise<request.Response> => {
      const res = await w.put('education', cookie, { version, items });
      expect(res.status).toBe(200);
      expect(versionOf(res)).toBe(version + 1);
      version = versionOf(res);
      return res;
    };
    const refused = (items: unknown[]): Promise<request.Response> =>
      w.put('education', cookie, { version, items });

    // (a) An empty list.
    const a = await accepted([]);
    expect((a.body as { education: unknown }).education).toStrictEqual([]);
    expect(completeOf(a)).not.toContain('education');

    // (b) 10 items.
    const ten = [
      item(),
      item({ level: 'higher_secondary', year: 2021 }),
      item({ level: 'graduation', year: 2024 }),
      item({ level: 'post_graduation', year: 2026 }),
      ...Array.from({ length: 6 }, (_, index) => item({ level: 'other', year: 2010 + index })),
    ];
    expect(ten).toHaveLength(10);
    await accepted(ten);

    await expectNoChange(w, id, async () => {
      // (c) 11 items.
      expectFieldErrors(await refused([...ten, item({ level: 'other', year: 2000 })]), [
        { path: 'items', code: 'too_many' },
      ]);
      // (e) A board of 201 code points.
      expectFieldErrors(await refused([item({ board: 'B'.repeat(201) })]), [
        { path: 'items.0.board', code: 'too_long' },
      ]);
      // (h) The year 1949.
      expectFieldErrors(await refused([item({ year: 1949 })]), [
        { path: 'items.0.year', code: 'year_out_of_range' },
      ]);
      // (l) An unknown level.
      expectFieldErrors(await refused([item({ level: 'phd' })]), [
        { path: 'items.0.level', code: 'value_not_allowed' },
      ]);
      // (m) 2 items with the level madhyamik.
      expectFieldErrors(await refused([item(), item({ year: 2020 })]), [
        { path: 'items.1.level', code: 'duplicate' },
      ]);
      // (n) An extra key.
      expectError(await refused([item({ percent: 512 })]), 400, 'bad_request');
      // (o) A roll number of 31 code points.
      expectFieldErrors(await refused([item({ rollNumber: '1'.repeat(31) })]), [
        { path: 'items.0.rollNumber', code: 'too_long' },
      ]);
    });

    // (d) A board of 200 code points.
    await accepted([item({ board: 'B'.repeat(200) })]);
    // (f) A board in Bengali script.
    const f = await accepted([item({ board: 'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ' })]);
    expect((f.body as { education: { board: string }[] }).education[0]?.board).toBe(
      'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ',
    );
    // (g) The year 1950.
    await accepted([item({ year: 1950 })]);
    // (i) The year 2026 at T0.
    await accepted([item({ year: 2026 })]);

    // (j) The year 2027 at 23:59:59 IST on 2026-12-31. The session of K1 is idle at that time:
    // a new login.
    w.at(secondsTo('2026-12-31T18:29:59Z'));
    cookie = await w.login(c, '9876500001', P1);
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await refused([item({ year: 2027 })]), [
        { path: 'items.0.year', code: 'year_out_of_range' },
      ]);
    });

    // (k) The year 2027 at 00:00:00 IST on 2027-01-01.
    w.at(secondsTo('2026-12-31T18:30:00Z'));
    const k = await accepted([item({ year: 2027 })]);
    expect((k.body as { education: { year: number }[] }).education[0]?.year).toBe(2027);
  });

  it('TC-R1-12-52 saves the languages and refuses a value outside the lists', async () => {
    const w = world();
    const { id, cookie } = await start(w, true);

    // (a)
    const a = await w.put('languages', cookie, { version: 3, items: LANG1 });
    expect(a.status).toBe(200);
    expect(versionOf(a)).toBe(4);
    expect((a.body as { languages: unknown }).languages).toStrictEqual(LANG1);
    expect(completeOf(a)).toContain('languages');
    const events = await w.auditEvents('profile.languages_update');
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toStrictEqual({ languages: [] });
    expect(events[0]?.new_value).toStrictEqual({ languages: LANG1 });

    await expectNoChange(w, id, async () => {
      // (b)
      expectFieldErrors(
        await w.put('languages', cookie, {
          version: 4,
          items: [{ language: 'hindi', ability: 'none' }],
        }),
        [{ path: 'items.0.language', code: 'value_not_allowed' }],
      );
      // (c)
      expectFieldErrors(
        await w.put('languages', cookie, {
          version: 4,
          items: [{ language: 'bengali', ability: 'speak_only' }],
        }),
        [{ path: 'items.0.ability', code: 'value_not_allowed' }],
      );
      // (d)
      expectFieldErrors(
        await w.put('languages', cookie, {
          version: 4,
          items: [
            { language: 'bengali', ability: 'read_write_speak' },
            { language: 'bengali', ability: 'none' },
          ],
        }),
        [{ path: 'items.1.language', code: 'duplicate' }],
      );
    });

    // (e)
    const e = await w.put('languages', cookie, { version: 4, items: [] });
    expect(e.status).toBe(200);
    expect(versionOf(e)).toBe(5);
    expect((e.body as { languages: unknown }).languages).toStrictEqual([]);
    expect(completeOf(e)).not.toContain('languages');
  });
});
