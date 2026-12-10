// The rules of the drive list through the API (R1-13): the mapping of the profile values to the
// drive values, the age bands at the reference date, the claim and the form values, the fee, no
// data change, and the privacy of the answer. Guard tests: the rules are in @prb/eligibility and
// the route is in DriveListModule.
import type { DriveListItem, DriveListResponse } from '@prb/eligibility';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, UA, type ApiApp } from './account-world.js';
import {
  DRIVES,
  T1,
  T2,
  cand,
  expectNothingWritten,
  itemOf,
  list,
  personal,
  ruleOf,
  setClock,
  useDriveListWorld,
  type Cand,
} from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useDriveListWorld();

type Values = Parameters<typeof cand>[2];
const MALE_UR_WB = { gender: 'male', category: 'UR', state: 'IN-WB' } as const;
const P1_VALUES: Values = { dob: '1995-06-15', ...MALE_UR_WB };

// The world, an app and the clock of the test (T1 if the test gives no other value).
async function start(clock = T1): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, clock);
  return { w, c: await w.c() };
}

// The item of a drive for an account.
async function item(c: ApiApp, who: Cand, driveCode: string): Promise<DriveListItem> {
  const res = await list(c, who.cookie);
  expect(res.status).toBe(200);
  return itemOf(res, driveCode);
}

// The rule IDs of an item with the outcome does_not_meet.
function failed(entry: DriveListItem): string[] {
  return entry.eligibility.rules
    .filter((rule) => rule.outcome === 'does_not_meet')
    .map((rule) => rule.ruleId);
}

describe('the rules of the drive list', () => {
  it('TC-R1-13-11 the age band of each category', async () => {
    const { w, c } = await start();
    const of = async (category: string) =>
      item(c, await cand(w, c, { ...MALE_UR_WB, dob: '1991-01-01', category }), 'wbp_cons_2024');

    const ur = await of('UR');
    expect(ruleOf(ur, 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_claim',
      text: { en: 'Age on 1 January 2024: 18 to 30 years' },
    });
    expect(ur.eligibility.overall).toBe('unknown');
    expect(ur.canStart).toBe(true);

    const obc = await of('OBC');
    expect(ruleOf(obc, 'age')).toMatchObject({
      outcome: 'meets',
      text: { en: 'Age on 1 January 2024: 18 to 33 years' },
    });
    expect(obc.eligibility.overall).toBe('eligible');

    for (const category of ['SC', 'ST']) {
      const entry = await of(category);
      expect(ruleOf(entry, 'age'), category).toMatchObject({
        outcome: 'meets',
        text: { en: 'Age on 1 January 2024: 18 to 35 years' },
      });
      expect(entry.eligibility.overall).toBe('eligible');
    }

    const ews = await of('EWS');
    expect(ruleOf(ews, 'age')).toStrictEqual(ruleOf(ur, 'age'));
    expect(ruleOf(ews, 'ews_wb').outcome).toBe('meets');
    expect(ruleOf(ews, 'ews_ur').outcome).toBe('meets');
    expect(ews.eligibility.overall).toBe('unknown');
  });

  it('TC-R1-13-12 EWS in West Bengal and in another state', async () => {
    const { w, c } = await start();
    const wb = await cand(w, c, { ...P1_VALUES, category: 'EWS' });
    for (const code of ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024']) {
      expect((await item(c, wb, code)).eligibility.overall, code).toBe('eligible');
    }
    const si = await item(c, wb, 'wbp_si_2024');
    expect(ruleOf(si, 'ews_wb').outcome).toBe('meets');
    expect(ruleOf(si, 'ews_ur').outcome).toBe('meets');

    const as = await cand(w, c, { ...P1_VALUES, category: 'EWS', state: 'IN-AS' });
    for (const [code, rules] of [
      ['kp_cons_2024', ['ews_wb']],
      ['wbp_cons_2024', ['ews_wb']],
      ['wbp_si_2024', ['domicile_ur', 'ews_wb']],
    ] as const) {
      const entry = await item(c, as, code);
      expect(entry.eligibility.overall, code).toBe('not_eligible');
      expect(failed(entry), code).toEqual(rules);
      expect(entry.canStart).toBe(false);
    }
  });

  it('TC-R1-13-13 a reserved category with a domicile in another state', async () => {
    const { w, c } = await start();
    const p2 = await cand(w, c, { ...P1_VALUES, category: 'OBC', state: 'IN-AS' });
    const ur = await cand(w, c, { ...P1_VALUES, state: 'IN-AS' });
    for (const code of ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024']) {
      const entry = await item(c, p2, code);
      expect(entry.eligibility.overall, code).toBe('not_eligible');
      expect(ruleOf(entry, 'domicile_ur').outcome).toBe('does_not_meet');
      expect(entry.canStart).toBe(false);
      const other = await item(c, ur, code);
      expect(ruleOf(other, 'domicile_ur').outcome, code).toBe('meets');
      expect(other.eligibility.overall).toBe('eligible');
    }
  });

  it('TC-R1-13-14 the age band of a transgender candidate', async () => {
    const { w, c } = await start();
    const tg = await cand(w, c, { ...MALE_UR_WB, dob: '1991-01-01', gender: 'transgender' });
    const res = await list(c, tg.cookie);
    const entry = itemOf(res, 'wbp_cons_2024');
    expect(ruleOf(entry, 'age')).toMatchObject({
      outcome: 'meets',
      text: { en: 'Age on 1 January 2024: 18 to 33 years' },
    });
    expect(entry.eligibility.overall).toBe('eligible');
    expect(entry.eligibility.rules.map((rule) => rule.ruleId)).toEqual(['age']);
    expect(res.text).not.toContain('fieldErrors');

    const male = await cand(w, c, { ...MALE_UR_WB, dob: '1991-01-01' });
    expect(ruleOf(await item(c, male, 'wbp_cons_2024'), 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_claim',
      text: { en: 'Age on 1 January 2024: 18 to 30 years' },
    });
  });

  it('TC-R1-13-15 a rule that depends on the post option', async () => {
    const { w, c } = await start();
    const p3 = await cand(w, c, { ...MALE_UR_WB, dob: '1998-06-15', gender: 'female' });
    const p4 = await cand(w, c, { ...MALE_UR_WB, dob: '1998-06-15' });
    const expectFormRow = (entry: DriveListItem) => {
      const rule = ruleOf(entry, 'post_gender');
      expect(rule).toMatchObject({ outcome: 'unknown', reason: 'depends_on_form' });
      expect(entry.eligibility.overall).toBe('unknown');
      expect(entry.canStart).toBe(true);
      return rule;
    };
    const si = expectFormRow(await item(c, p3, 'wbp_si_2024'));
    expect(si.text.en).toContain('Post option');
    expect(si.text.en).toContain('SI (AB)');
    for (const code of ['kp_cons_2024', 'wbp_cons_2024']) {
      expect((await item(c, p3, code)).eligibility.overall, code).toBe('eligible');
    }
    const p4si = await item(c, p4, 'wbp_si_2024');
    expect(ruleOf(p4si, 'post_gender').outcome).toBe('meets');
    expect(p4si.eligibility.overall).toBe('eligible');

    // T2: log in again (the session of the other clock time is past its idle end).
    setClock(w, T2);
    const p3t2 = { ...p3, cookie: await w.login(c, p3.mobile, p3.password) };
    expectFormRow(await item(c, p3t2, 'kp_si_2023'));
    const p4t2 = { ...p4, cookie: await w.login(c, p4.mobile, p4.password) };
    const entry = await item(c, p4t2, 'kp_si_2023');
    expect(ruleOf(entry, 'post_gender').outcome).toBe('meets');
    expect(entry.eligibility.overall).toBe('eligible');
  });

  it('TC-R1-13-16 the limits of the age band of wbp_cons_2024', async () => {
    const { w, c } = await start();
    const cases = [
      ['1994-01-01', 'meets', null, 'eligible', true],
      ['2006-01-01', 'meets', null, 'eligible', true],
      ['1993-12-31', 'unknown', 'depends_on_claim', 'unknown', true],
      ['1984-01-01', 'unknown', 'depends_on_claim', 'unknown', true],
      ['1983-12-31', 'does_not_meet', 'over_age', 'not_eligible', false],
      ['2006-01-02', 'does_not_meet', 'under_age', 'not_eligible', false],
    ] as const;
    for (const [dob, outcome, reason, overall, canStart] of cases) {
      const entry = await item(c, await cand(w, c, { ...MALE_UR_WB, dob }), 'wbp_cons_2024');
      expect(ruleOf(entry, 'age'), dob).toMatchObject({ outcome, reason });
      expect(entry.eligibility.overall, dob).toBe(overall);
      expect(entry.canStart, dob).toBe(canStart);
    }
  });

  it('TC-R1-13-17 the limits of the age bands of kp_si_2023', async () => {
    const { w, c } = await start(T2);
    const cases = [
      ['UR', '1996-01-01', 'meets', null, 'eligible'],
      ['UR', '1995-12-31', 'does_not_meet', 'over_age', 'not_eligible'],
      ['UR', '2003-01-01', 'meets', null, 'eligible'],
      ['UR', '2003-01-02', 'does_not_meet', 'under_age', 'not_eligible'],
      ['SC', '1991-01-01', 'meets', null, 'eligible'],
      ['SC', '1990-12-31', 'does_not_meet', 'over_age', 'not_eligible'],
    ] as const;
    const texts: Record<string, string> = {};
    for (const [category, dob, outcome, reason, overall] of cases) {
      const who = await cand(w, c, { ...MALE_UR_WB, category, dob });
      const entry = await item(c, who, 'kp_si_2023');
      const age = ruleOf(entry, 'age');
      expect(age, dob).toMatchObject({ outcome, reason });
      expect(entry.eligibility.overall, dob).toBe(overall);
      texts[dob] = age.text.en;
    }
    expect(texts['1996-01-01']).toBe('Age on 1 January 2023: 20 to 27 years');
    expect(texts['1991-01-01']).toBe('Age on 1 January 2023: 20 to 32 years');
  });

  it('TC-R1-13-18 an over-age candidate with a possible service claim is unknown, never meets', async () => {
    const { w, c } = await start();
    const who = await cand(w, c, { ...MALE_UR_WB, dob: '1990-06-15' });
    const res = await list(c, who.cookie);
    for (const code of ['kp_cons_2024', 'wbp_cons_2024']) {
      const entry = itemOf(res, code);
      const age = ruleOf(entry, 'age');
      expect(age, code).toMatchObject({
        outcome: 'unknown',
        reason: 'depends_on_claim',
        value: { en: 'You are 33 years 6 months 17 days' },
      });
      expect(age.text.en.endsWith('18 to 30 years')).toBe(true);
      expect(entry.eligibility.overall).toBe('unknown');
      expect(entry.canStart).toBe(true);
    }
    for (const entry of (res.body as DriveListResponse).drives) {
      const ids = entry.eligibility.rules.map((rule) => rule.ruleId);
      expect(ids).not.toContain('min_service');
      expect(ids).not.toContain('min_age_after_service');
    }
  });

  it('TC-R1-13-25 a read changes no data and writes no audit row', async () => {
    const { w, c } = await start();
    const p1 = await cand(w, c, P1_VALUES);
    const row = JSON.stringify(await w.profileRow(p1.id));
    const audit = await w.auditCounts();
    await expectNothingWritten(w, async () => {
      for (let n = 0; n < 3; n += 1) expect((await list(c, p1.cookie)).status).toBe(200);
    });
    expect(await w.auditCounts()).toStrictEqual(audit);
    expect(JSON.stringify(await w.profileRow(p1.id))).toBe(row);
  });

  it('TC-R1-13-26 the same request many times, and with a change of the profile', async () => {
    const { w, c } = await start();
    const who = await cand(w, c, P1_VALUES);
    const v = 4;

    // (a) 20 requests at the same time.
    await expectNothingWritten(w, async () => {
      const answers = await Promise.all(Array.from({ length: 20 }, () => list(c, who.cookie)));
      const first = answers[0]?.text;
      for (const res of answers) {
        expect(res.status).toBe(200);
        expect(res.text).toBe(first);
      }
    });

    // (b) 20 requests at the same time as 1 change of the personal section.
    const events = (await w.auditEvents()).length;
    const [put, ...answers] = await Promise.all([
      w.put('personal', who.cookie, { version: v, ...personal('transgender', 'SC') }),
      ...Array.from({ length: 20 }, () => list(c, who.cookie)),
    ]);
    expect(put.status).toBe(200);
    for (const res of answers) {
      expect(res.status).toBe(200);
      const text = ruleOf(itemOf(res, 'wbp_cons_2024'), 'age').text.en;
      expect(
        ['18 to 30 years', '18 to 38 years'].some((end) => text.endsWith(end)),
        text,
      ).toBe(true);
    }
    const added = (await w.auditEvents()).slice(events);
    expect(added.map((event) => event.action)).toEqual(['profile.personal_update']);
  });

  it('TC-R1-13-27 the answer has only the result of the account of the session', async () => {
    const { w, c } = await start();
    const p1 = await cand(w, c, P1_VALUES);
    const p2 = await cand(w, c, { ...P1_VALUES, category: 'OBC', state: 'IN-AS' });
    const base = (await list(c, p1.cookie)).body as unknown;
    const drivesBefore = await w.central(async (client) => {
      const result = await client.query<{ n: number }>(
        'select count(*)::int as n from drive_database',
      );
      return result.rows[0]?.n;
    });

    const get = (path: string, headers: Record<string, string> = {}) => {
      let call = request(c.server)
        .get(path)
        .set('X-Forwarded-For', IPA)
        .set('User-Agent', UA)
        .set('Cookie', p1.cookie);
      for (const [name, value] of Object.entries(headers)) call = call.set(name, value);
      return call;
    };
    const query = new URLSearchParams({
      driveCode: "' OR 1=1--",
      proc: 'sp_who',
      sort: 'closesAt;DROP TABLE drive_database',
    }).toString();
    const answers = [
      await get(`${DRIVES}?accountId=${p2.id}`),
      await get(DRIVES, { 'X-Account-Id': p2.id }),
      await get(`${DRIVES}?${query}`),
      // The first hop of X-Forwarded-For (TRUST_PROXY_HOPS 1) is the client address.
      await get(DRIVES, { 'X-Forwarded-For': "1.2.3.4'; DROP TABLE x;--" }),
    ];
    const keys = [
      'valuesUsed',
      'fieldErrors',
      'visibleFields',
      'requiredFields',
      'requiredDocuments',
      'when',
      'check',
      'op',
      'field',
      'limits',
      'bandId',
      'content',
      'contentHash',
      'notConfigured',
    ];
    for (const res of answers) {
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual(base);
      expect(res.text).not.toContain('does_not_meet');
      for (const key of keys) expect(res.text).not.toContain(`"${key}":`);
      for (const text of ['MONDAL', p1.mobile, p1.email, 'Station Road']) {
        expect(res.text).not.toContain(text);
      }
    }
    const drivesAfter = await w.central(async (client) => {
      const result = await client.query<{ n: number }>(
        'select count(*)::int as n from drive_database',
      );
      return result.rows[0]?.n;
    });
    expect(drivesAfter).toBe(drivesBefore);
  });

  it('TC-R1-13-32 the online fee of the category in paise', async () => {
    const { w, c } = await start();
    for (const category of ['UR', 'OBC']) {
      const res = await list(c, (await cand(w, c, { ...P1_VALUES, category })).cookie);
      expect(itemOf(res, 'kp_cons_2024').fee, category).toStrictEqual({ onlinePaise: 17000 });
      expect(itemOf(res, 'wbp_cons_2024').fee, category).toStrictEqual({ onlinePaise: 17000 });
      expect(itemOf(res, 'wbp_si_2024').fee, category).toStrictEqual({ onlinePaise: 27000 });
    }
    const sc = await list(c, (await cand(w, c, { ...P1_VALUES, category: 'SC' })).cookie);
    for (const entry of (sc.body as DriveListResponse).drives) {
      expect(entry.fee, entry.driveCode).toStrictEqual({ onlinePaise: 2000 });
    }
  });
});
