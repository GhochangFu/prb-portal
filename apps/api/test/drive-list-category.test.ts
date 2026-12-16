// The category text of the drive in the drive list answer (R1-67): the label of the option of the
// drive field `category` for the profile category of the account, null when there is no single
// option or the profile is not complete. No data change, no text without a session, and only the
// category of the account of the session.
import type { DriveListItem, DriveListResponse } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  T1,
  bare,
  cand,
  driveJson,
  expectNothingWritten,
  itemOf,
  list,
  personal,
  seedVersion,
  setClock,
  useDriveListWorld,
  type Cand,
} from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useDriveListWorld();

const GENERAL = { en: 'General', bn: 'সাধারণ' };
const SC = { en: 'SC', bn: 'তফসিলি জাতি' };
const ST = { en: 'ST', bn: 'তফসিলি উপজাতি' };
const OBC = { en: 'OBC', bn: 'ওবিসি' };
const EWS = { en: 'EWS', bn: 'আর্থিকভাবে দুর্বল শ্রেণি (ইডব্লিউএস)' };

/** The 10 keys of the item on main, in their order. */
const MAIN_KEYS = [
  'driveCode',
  'version',
  'names',
  'advertisementNo',
  'opensAt',
  'closesAt',
  'window',
  'eligibility',
  'fee',
  'canStart',
];

// The world, an app and the clock T1.
async function start(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// CAND of the test-case file with the category.
function candOf(w: ProfileWorld, c: ApiApp, category: string): Promise<Cand> {
  return cand(w, c, { dob: '1995-06-15', gender: 'male', category, state: 'IN-WB' });
}

// The items of the answer of an account; the status is 200.
async function itemsOf(c: ApiApp, who: Cand): Promise<DriveListItem[]> {
  const res = await list(c, who.cookie);
  expect(res.status).toBe(200);
  return (res.body as DriveListResponse).drives;
}

// The label of the option with the code in the field `category` of the drive file.
async function optionLabel(driveCode: string, code: string): Promise<unknown> {
  const config = await driveJson(driveCode);
  const form = (config.rules as { form: { fields: { id: string; options?: unknown[] }[] } }).form;
  const field = form.fields.find((entry) => entry.id === 'category');
  const option = (field?.options as { code: string; label: unknown }[] | undefined)?.find(
    (entry) => entry.code === code,
  );
  return option?.label;
}

// Takes the code out of the values of each condition on the field (a leaf `in` or `not_in`).
function dropValue(node: unknown, field: string, code: string): void {
  if (Array.isArray(node)) {
    node.forEach((part) => {
      dropValue(part, field, code);
    });
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const entry = node as { field?: unknown; values?: unknown };
  if (entry.field === field && Array.isArray(entry.values)) {
    entry.values = (entry.values as unknown[]).filter((value) => value !== code);
  }
  Object.values(node).forEach((value) => {
    dropValue(value, field, code);
  });
}

// A past drive shape: the option O leaves the field `category` and each condition on it.
function withoutO(config: Record<string, unknown>): void {
  const rules = config.rules as Record<string, unknown>;
  const form = rules.form as { fields: { id: string; options?: { code: string }[] }[] };
  const field = form.fields.find((entry) => entry.id === 'category');
  if (field?.options === undefined) throw new Error('no field category');
  field.options = field.options.filter((option) => option.code !== 'O');
  dropValue([rules.eligibility, rules.age, rules.fee, rules.documents], 'category', 'O');
}

describe('the category text of the drive list (R1-67)', () => {
  it('TC-R1-67-01 the category text for UR, SC, ST and OBC', async () => {
    const { w, c } = await start();
    const cases: [string, string, { en: string; bn: string }][] = [
      ['UR', 'G', GENERAL],
      ['SC', 'C', SC],
      ['ST', 'T', ST],
      ['OBC', 'O', OBC],
    ];
    for (const [category, code, label] of cases) {
      const items = await itemsOf(c, await candOf(w, c, category));
      for (const driveCode of ['wbp_cons_2024', 'kp_cons_2024']) {
        const item = items.find((entry) => entry.driveCode === driveCode);
        expect(item?.categoryLabel, `${category} ${driveCode}`).toStrictEqual(label);
        expect(item?.categoryLabel).toStrictEqual(await optionLabel(driveCode, code));
        expect(item?.categoryLabel?.en).toBe(label.en.normalize('NFC'));
        expect(item?.categoryLabel?.bn).toBe(label.bn.normalize('NFC'));
      }
      for (const item of items) {
        expect(Object.keys(item)).toStrictEqual([...MAIN_KEYS, 'categoryLabel']);
      }
    }
  });

  it('TC-R1-67-02 the category text for EWS: E, else G', async () => {
    const { w, c } = await start();
    const items = await itemsOf(c, await candOf(w, c, 'EWS'));
    const of = (code: string) => items.find((entry) => entry.driveCode === code)?.categoryLabel;
    expect(of('wbp_si_2024')).toStrictEqual(EWS);
    expect(of('wbp_si_2024')).toStrictEqual(await optionLabel('wbp_si_2024', 'E'));
    for (const code of ['wbp_cons_2024', 'kp_cons_2024']) {
      expect(of(code), code).toStrictEqual(GENERAL);
      expect(of(code), code).toStrictEqual(await optionLabel(code, 'G'));
    }
    for (const item of items) {
      expect(item.categoryLabel?.bn, item.driveCode).not.toMatch(/[A-Za-z]/);
    }
  });

  it('TC-R1-67-03 (integration) OBC on a past drive with A and B and no O: null', async () => {
    const { w, c } = await start();
    await seedVersion(w, { code: 't_obc_ab', version: 1, edit: withoutO });
    const who = await candOf(w, c, 'OBC');
    const res = await list(c, who.cookie);
    expect(res.status).toBe(200);
    const item = itemOf(res, 't_obc_ab');
    expect(item.categoryLabel).toBeNull();
    expect(JSON.stringify(item)).not.toContain('OBC-A');
    expect(JSON.stringify(item)).not.toContain('OBC-B');
    expect(itemOf(res, 'wbp_cons_2024').categoryLabel).toStrictEqual(OBC);
  });

  it('TC-R1-67-05 (integration) no profile row and a profile that is not complete: null', async () => {
    const { w, c } = await start();
    // (e) No profile row.
    const none = await bare(w, c, '1995-06-15');
    // (f) Only the personal section.
    const partial = await bare(w, c, '1995-06-15');
    const put = await w.put('personal', partial.cookie, { version: 0, ...personal('male', 'UR') });
    expect(put.status).toBe(200);
    for (const who of [none, partial]) {
      const items = await itemsOf(c, who);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item.eligibility.overall, item.driveCode).toBe('profile_incomplete');
        expect(item.fee, item.driveCode).toBeNull();
        expect(item.categoryLabel, item.driveCode).toBeNull();
      }
    }
  });

  it('TC-R1-67-11 no session, another candidate, no write, repeated reads', async () => {
    const { w, c } = await start();
    const a = await candOf(w, c, 'UR');
    const b = await candOf(w, c, 'SC');
    // (a) The read writes no row.
    await expectNothingWritten(w, async () => {
      expect((await list(c, a.cookie)).status).toBe(200);
    });
    // (b) No session.
    const anonymous = await list(c, undefined);
    expect(anonymous.status).toBe(401);
    for (const word of ['categoryLabel', 'General', 'সাধারণ', '"SC"']) {
      expect(anonymous.text, word).not.toContain(word);
    }
    // (c) 2 accounts at the same time: each answer has only its own category.
    const [resA, resB] = await Promise.all([list(c, a.cookie), list(c, b.cookie)]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const itemsA = (resA.body as DriveListResponse).drives;
    const itemsB = (resB.body as DriveListResponse).drives;
    expect(itemsA.length).toBeGreaterThan(0);
    expect(itemsB.length).toBeGreaterThan(0);
    for (const item of itemsA) expect(item.categoryLabel?.en, item.driveCode).toBe('General');
    for (const item of itemsB) expect(item.categoryLabel, item.driveCode).toStrictEqual(SC);
    expect(resA.text).not.toContain('তফসিলি জাতি');
    expect(resA.text).not.toContain('"en":"SC"');
    expect(resB.text).not.toContain('General');
    expect(resB.text).not.toContain('সাধারণ');
    // (d) The same read 2 times gives the same answer.
    const first = await list(c, a.cookie);
    const second = await list(c, a.cookie);
    expect(second.status).toBe(200);
    expect(second.body).toStrictEqual(first.body);
  });
});
