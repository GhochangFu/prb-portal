// The public facts of 1 advertisement (R1-103): the age limits, the fee rows, the rules, the
// documents, the posts, the state at a time and the check of the answer.
import type { AgeBand, Condition, LocalText, RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import {
  GENERIC_GROUP_TEXT,
  publicAdvertisementAt,
  publicAdvertisementOf,
} from '../src/public/advertisement.js';
import { publicDriveAt } from '../src/public/drive.js';
import { parsePublicAdvertisementsResponse } from '../src/public/response.js';
import type { PublicAdvertisementFacts } from '../src/public/types.js';
import type { AreaNames } from '../src/texts.js';
import { efr } from './support/areas.js';
import { fieldOf, repoDrive, rulesOf } from './support/drives.js';
import type { JsonObject, LoadedDrive } from './support/drives.js';
import { C3, D4, END, LAST, factsOf, tEdit, testDrive } from './support/public.js';

const HILLS = ['55', '56', '58', '68'];
const AREAS: AreaNames = {
  districts: new Map(),
  subdivisions: new Map(
    HILLS.map((code) => [code, { en: `Hill ${code}`, bn: 'পাহাড়' }] as [string, LocalText]),
  ),
};

function adOf(drive: LoadedDrive, areaNames?: AreaNames) {
  return publicAdvertisementOf(drive.facts, drive.rules, null, areaNames);
}

function ad(drive: LoadedDrive, areaNames?: AreaNames): PublicAdvertisementFacts {
  return adOf(drive, areaNames).advertisement;
}

/** A copy of wbp_cons_2024 with a change of `rules`. */
function withRules(edit: (rules: JsonObject, config: JsonObject) => void): LoadedDrive {
  return testDrive('t_ad', (config) => {
    edit(rulesOf(config), config);
  });
}

const SC_ST: Condition = { op: 'in', field: 'category', values: ['C', 'T'] };
const IS_SC: Condition = { op: 'eq', field: 'category', value: 'C' };

function enOf(rows: readonly { who: LocalText | null }[]): (string | null)[] {
  return rows.map((row) => row.who?.en ?? null);
}

/** Each key of a value, with its path; the items of a list have the path of the list. */
function keyPaths(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => keyPaths(item, path));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => {
    const at = path === '' ? key : `${path}.${key}`;
    return [at, ...keyPaths(item, at)];
  });
}

describe('the public facts of an advertisement', () => {
  it('TC-R1-103-01 the facts of the 4 drives in the 2 languages', () => {
    for (const code of D4) {
      const drive = repoDrive(code);
      const { advertisement, leftOut } = adOf(drive);
      const { rules } = drive;
      expect(leftOut, code).toEqual([]);
      expect(advertisement.moreRules, code).toBe(false);
      expect(advertisement, code).toMatchObject(factsOf(drive));
      expect(advertisement.ageOn, code).toBe(rules.age?.referenceDate);
      expect(advertisement.ages, code).toHaveLength(rules.age?.bands.length ?? 0);
      expect(advertisement.fees, code).toHaveLength(rules.fee.rows.length);
      expect(advertisement.rules, code).toHaveLength(rules.eligibility.rules.length);
      for (const { en, bn } of advertisement.rules) {
        expect(en).toMatch(/^If .+, then /);
        expect(bn).toMatch(/^যদি /);
      }
    }
    const si = ad(repoDrive('kp_si_2023'));
    expect(si.ageOn).toBe('2023-01-01');
    expect(si.ages).toEqual(
      [
        ['Category is General', 'শ্রেণি হল সাধারণ', 27],
        ['Category is OBC-A or OBC-B or OBC', 'শ্রেণি হল ওবিসি-এ বা ওবিসি-বি বা ওবিসি', 30],
        ['Category is SC or ST', 'শ্রেণি হল তফসিলি জাতি বা তফসিলি উপজাতি', 32],
      ].map(([en, bn, maxYears]) => ({
        who: { en, bn },
        minYears: 20,
        maxYears,
        minServiceYears: null,
        minAgeAfterService: null,
      })),
    );
    expect(si.fees.map((row) => [row.who?.en, row.paise])).toEqual([
      ['Category is SC or ST', 2000],
      ['Category is General or OBC-A or OBC-B or OBC', 27000],
    ]);
    expect(si.rules[0]?.en).toBe(
      'If State of domicile is not West Bengal, then Category is General',
    );
  });

  it('TC-R1-103-02 the fee rows', () => {
    // The loader needs the channel `online` in each row; the type of the rules does not.
    const drive = repoDrive('wbp_cons_2024');
    const row = { applicationFee: 5000, processingCharge: 1000 };
    const rows = [
      { id: 'a', when: SC_ST, ...row, channels: { esahaj: 2300 } },
      { id: 'b', ...row, channels: { online: 100 } },
      { id: 'c', when: IS_SC, ...row, channels: { online: 100 } },
    ];
    const rules = { ...drive.rules, fee: { rows } };
    const { advertisement } = publicAdvertisementOf(drive.facts, rules, null);
    expect(advertisement.fees).toEqual([
      {
        who: { en: 'Category is SC or ST', bn: 'শ্রেণি হল তফসিলি জাতি বা তফসিলি উপজাতি' },
        paise: null,
      },
      { who: null, paise: 6100 },
    ]);
  });

  it('TC-R1-103-03 the age bands and their service rules', () => {
    const band = { minYears: 18, maxYears: 30 };
    const bands = (list: JsonObject[]): LoadedDrive =>
      withRules((rules) => {
        (rules.age as JsonObject).bands = list;
      });
    const service = ((): JsonObject => {
      const all = (repoDrive('wbp_cons_2024').rules.age?.bands ?? []) as unknown as JsonObject[];
      const found = all.find((one) => one.minService !== undefined);
      if (found === undefined) throw new Error('no service band');
      return JSON.parse(JSON.stringify(found)) as JsonObject;
    })();
    delete service.when;
    const withService = ad(
      bands([
        { ...service, id: 'a' },
        { id: 'b', ...band },
        { id: 'c', when: IS_SC, ...band },
      ]),
    );
    expect(withService.ages).toEqual([
      {
        who: null,
        minYears: service.minYears,
        maxYears: service.maxYears,
        minServiceYears: (service.minService as { years: number }).years,
        minAgeAfterService: service.minAgeAfterService ?? null,
      },
      { who: null, ...band, minServiceYears: null, minAgeAfterService: null },
    ]);

    // After a service band for all, only a band with no service rule can apply (`evaluateAge`).
    const twoServices = ad(
      bands([
        { ...service, id: 'a' },
        { ...service, id: 'b', when: IS_SC },
        { id: 'c', when: IS_SC, ...band },
        { ...service, id: 'd' },
        { id: 'e', ...band },
        { id: 'f', when: IS_SC, ...band },
      ]),
    );
    expect(twoServices.ages.map((row) => [row.who?.en, row.minServiceYears !== null])).toEqual([
      [undefined, true],
      ['Category is SC', false],
      [undefined, false],
    ]);

    const none = repoDrive('kp_si_2023');
    const rules: RuleConfig = { ...none.rules };
    delete rules.age;
    const { advertisement } = publicAdvertisementOf(none.facts, rules, null);
    expect(advertisement.ageOn).toBeNull();
    expect(advertisement.ages).toEqual([]);
  });

  it('TC-R1-103-04 who can apply', () => {
    const [gender, category] = ad(repoDrive('wbp_si_2024')).choices;
    expect(gender?.label.en).toBe('Gender');
    expect(gender?.options.map((option) => option.en)).toEqual(['Male', 'Female', 'Transgender']);
    // The option E of the drive is EWS: it shows 1 time.
    expect(category?.options.map((option) => option.en)).toEqual([
      'General',
      'EWS',
      'OBC-A',
      'OBC-B',
      'OBC',
      'SC',
      'ST',
    ]);
    // No option E, and the yes/no field ews.
    expect(ad(repoDrive('kp_si_2023')).choices[1]?.options.at(-1)).toEqual({
      en: 'EWS',
      bn: 'ইডব্লিউএস',
    });
    // The list of the community is not required in the fixture: it does not limit who can apply.
    expect(ad(efr(), AREAS).choices.map((choice) => choice.label.en)).toEqual([
      'Gender',
      'Category',
    ]);
    const required = efr((config) => {
      fieldOf(config, 'efr_community').required = true;
    });
    const community = ad(required, AREAS).choices[2];
    expect(community?.options.slice(0, 2)).toEqual([
      { en: 'Gorkha', bn: 'গোর্খা' },
      { en: 'Rabha (ST)', bn: 'রাভা (তফসিলি উপজাতি)' },
    ]);
    // A drive with none of the lists.
    const drive = repoDrive('kp_si_2023');
    const rules = { ...drive.rules, form: { ...drive.rules.form, fields: [] } };
    expect(publicAdvertisementOf(drive.facts, rules, null).advertisement.choices).toEqual([]);
  });

  it('TC-R1-145-01 an option that a rule refuses for each candidate does not show', () => {
    const genders = (rules: object[]): (string | undefined)[] | undefined =>
      ad(
        withRules((config) => {
          config.eligibility = { rules };
        }),
      ).choices[0]?.options.map((option) => option.en);
    const male = { op: 'eq', field: 'gender', value: 'M' };
    expect(genders([{ id: 'male_only', kind: 'condition', check: male }])).toEqual(['Male']);
    // A rule for some candidates only hides nothing.
    const all = ['Male', 'Female', 'Transgender'];
    expect(genders([{ id: 'some', kind: 'condition', when: SC_ST, check: male }])).toEqual(all);
  });

  it('TC-R1-145-02 no categories in brackets when a rule has the exact condition', () => {
    const optionsWith = (allowedFor: string[]): (string | undefined)[] | undefined =>
      ad(
        efr((config) => {
          const field = fieldOf(config, 'efr_community') as {
            required: boolean;
            options: { code: string; allowedFor?: string[] }[];
          };
          field.required = true;
          for (const option of field.options) {
            if (option.code === 'rabha') option.allowedFor = allowedFor;
          }
        }),
        AREAS,
      ).choices[2]?.options.map((option) => option.en);
    // The rule community_st of the drive asks for ST: "(General, ST)" says something different.
    expect(optionsWith(['T', 'G'])?.slice(0, 2)).toEqual(['Gorkha', 'Rabha']);
    expect(optionsWith(['T'])?.slice(0, 2)).toEqual(['Gorkha', 'Rabha (ST)']);
  });

  it('TC-R1-146-01 1 short row for the years of service, with an example', () => {
    const drive = repoDrive('wbp_cons_2024');
    const years = {
      id: 'service_years',
      section: 'personal',
      type: 'number',
      label: { en: 'Completed service: years', bn: 'সম্পূর্ণ পরিষেবা: বছর' },
      required: false,
      min: 0,
      max: 40,
      decimals: 0,
    } as const;
    const band = (n: number, maxYears: number, op: 'eq' | 'gte' = 'eq'): AgeBand => ({
      id: `s_${String(n)}`,
      when: { op: 'all', of: [SC_ST, { op, field: 'service_years', value: n }] },
      minYears: 18,
      maxYears,
    });
    const agesOf = (bands: AgeBand[]): PublicAdvertisementFacts['ages'] =>
      publicAdvertisementOf(
        drive.facts,
        {
          ...drive.rules,
          form: { ...drive.rules.form, fields: [...drive.rules.form.fields, years] },
          age: { birthDateField: 'birth_date', referenceDate: '2027-01-01', bands },
        },
        null,
      ).advertisement.ages;
    const normal: AgeBand = { id: 'n', minYears: 18, maxYears: 40 };
    const run = [band(0, 40), band(1, 41), band(2, 42), band(3, 43), band(4, 44)];
    const short = agesOf([...run, band(5, 45, 'gte'), normal]);
    expect(short).toHaveLength(2);
    expect(short[0]).toMatchObject({ minYears: 18, maxYears: 45 });
    expect(short[0]?.who?.en).toBe('Category is SC or ST');
    expect(short[0]?.note).toEqual({
      en: 'The highest age is 40 years, plus 1 year for each completed year of service, but not more than 45 years. Example: with 3 years of service, up to 43 years.',
      bn: 'সর্বোচ্চ বয়স ৪০ বছর, তার সঙ্গে সম্পূর্ণ পরিষেবার প্রতি বছরের জন্য ১ বছর, তবে ৪৫ বছরের বেশি নয়। উদাহরণ: ৩ বছরের পরিষেবা থাকলে সর্বোচ্চ ৪৩ বছর।',
    });
    expect(short[1]).not.toHaveProperty('note');
    // A run that is not exactly this rule keeps each of its rows.
    expect(agesOf([...run, normal])).toHaveLength(6);
    expect(agesOf([...run, band(5, 50, 'gte'), normal])).toHaveLength(7);
    expect(agesOf([...run.slice(1), band(5, 45, 'gte'), normal])).toHaveLength(6);
    const other = [band(0, 40), band(1, 43), band(2, 44, 'gte'), normal];
    expect(agesOf(other)).toHaveLength(4);
  });

  it('TC-R1-103-05 the documents', () => {
    const label = { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' };
    const drive = withRules((rules) => {
      rules.documents = [
        {
          id: 'a',
          label,
          requiredIf: SC_ST,
          contentTypes: ['application/pdf'],
          minKb: 5,
          maxKb: 100,
        },
        { id: 'b', label },
      ];
    });
    const { documents } = drive.facts.uploads;
    expect(ad(drive).documents).toEqual([
      {
        label,
        when: { en: 'Category is SC or ST', bn: 'শ্রেণি হল তফসিলি জাতি বা তফসিলি উপজাতি' },
        file: { contentTypes: ['application/pdf'], minBytes: 5120, maxBytes: 102400 },
      },
      { label, when: null, file: documents },
    ]);
    expect(ad(repoDrive('kp_si_2023')).documents).toEqual([]);
  });

  it('TC-R1-103-06 a rule whose text cannot be made', () => {
    const hill = { op: 'is_true', field: 'hill_area' };
    const drive = efr((config) => {
      const rules = rulesOf(config);
      const channels = { online: 0 };
      rules.fee = {
        rows: [
          { id: 'hill_fee', when: hill, applicationFee: 0, processingCharge: 0, channels },
          { id: 'fee', applicationFee: 100, processingCharge: 0, channels },
        ],
      };
      (rules.age as { bands: JsonObject[] }).bands.unshift({
        id: 'hill_age',
        when: hill,
        minYears: 18,
        maxYears: 40,
      });
      rules.documents = [{ id: 'hill_doc', label: { en: 'Proof', bn: 'প্রমাণ' }, requiredIf: hill }];
    });
    const { advertisement, leftOut } = adOf(drive);
    expect(leftOut).toEqual(
      ['hill_age', 'hill_fee', 'bengali_required', 'hill_doc'].map((id) => ({
        id,
        cause: 'unknown_area',
      })),
    );
    expect(advertisement.moreRules).toBe(true);
    expect(advertisement.rules).toHaveLength(2);
    expect(enOf(advertisement.ages)).toEqual([GENERIC_GROUP_TEXT.en, null]);
    expect(advertisement.fees).toEqual([
      { who: GENERIC_GROUP_TEXT, paise: 0 },
      { who: null, paise: 100 },
    ]);
    expect(advertisement.documents[0]?.when).toEqual(GENERIC_GROUP_TEXT);

    // With the names, each text is there.
    const full = adOf(drive, AREAS);
    expect(full.leftOut).toEqual([]);
    expect(full.advertisement.moreRules).toBe(false);
    expect(full.advertisement.rules[0]?.en).toContain('the subdivision Hill 55 or Hill 56');

    // Another error is not hidden.
    const broken = { ...drive.rules, eligibility: { rules: [{ id: 'x', kind: 'condition' }] } };
    expect(() => publicAdvertisementOf(drive.facts, broken as unknown as RuleConfig, null)).toThrow(
      TypeError,
    );
  });

  it('TC-R1-103-07 the posts', () => {
    const posts = [
      { code: 'P2', names: { en: 'Constable', bn: 'কনস্টেবল' }, total: 1200 },
      { code: 'P1', names: { en: 'Lady Constable', bn: 'লেডি কনস্টেবল' }, total: 300 },
    ];
    const drive = repoDrive('wbp_cons_2024');
    const facts = { ...drive.facts, posts };
    expect(publicAdvertisementOf(facts, drive.rules, null).advertisement.posts).toEqual([
      { names: posts[0]?.names, total: 1200 },
      { names: posts[1]?.names, total: 300 },
    ]);
    expect(ad(drive).posts).toEqual([]);
  });

  it('TC-R1-103-08 only the fixed keys', () => {
    const drive = withRules((rules) => {
      rules.documents = [{ id: 'a', label: { en: 'A', bn: 'ক' }, requiredIf: SC_ST }];
    });
    const facts = {
      ...drive.facts,
      editWindow: tEdit().facts.editWindow,
      posts: [{ code: 'P', names: { en: 'P', bn: 'প' }, total: 1 }],
    };
    const { advertisement } = publicAdvertisementOf(facts, drive.rules, C3);
    const known = new Set(keyPaths(publicDriveAt(advertisement, new Date(C3))));
    const text = ['en', 'bn'];
    const keys = [...new Set(keyPaths(advertisement))].filter((key) => !known.has(key)).sort();
    expect(keys).toEqual(
      [
        'ageOn',
        'ages',
        ...['who', 'minYears', 'maxYears', 'minServiceYears', 'minAgeAfterService'].map(
          (key) => `ages.${key}`,
        ),
        ...text.map((key) => `ages.who.${key}`),
        'fees',
        'fees.who',
        ...text.map((key) => `fees.who.${key}`),
        'fees.paise',
        'choices',
        'choices.label',
        ...text.map((key) => `choices.label.${key}`),
        'choices.options',
        ...text.map((key) => `choices.options.${key}`),
        'rules',
        ...text.map((key) => `rules.${key}`),
        'moreRules',
        'officialPdf',
        'configVersion',
        'documents',
        'documents.label',
        ...text.map((key) => `documents.label.${key}`),
        'documents.when',
        ...text.map((key) => `documents.when.${key}`),
        'documents.file',
        ...['contentTypes', 'minBytes', 'maxBytes'].map((key) => `documents.file.${key}`),
        'posts',
        'posts.names',
        ...text.map((key) => `posts.names.${key}`),
        'posts.total',
      ].sort(),
    );
  });

  it('TC-R1-103-09 the state at a time', () => {
    const facts = ad(tEdit());
    for (const [now, window, edit] of [
      ['2024-03-06T18:30:00.999Z', 'upcoming', 'not_open'],
      ['2024-03-06T18:30:01.000Z', 'open', 'not_open'],
      ['2024-04-05T18:29:59.999Z', 'open', 'not_open'],
      ['2024-04-05T18:30:00.000Z', 'closed', 'not_open'],
      ['2024-04-07T18:30:00.000Z', 'closed', 'open'],
      ['2024-04-14T18:29:59.999Z', 'closed', 'open'],
      ['2024-04-14T18:30:00.000Z', 'closed', 'closed'],
    ] as const) {
      const state = publicAdvertisementAt(facts, new Date(now));
      expect([state.window, state.editWindow?.state], now).toEqual([window, edit]);
      const drive = publicDriveAt(facts, new Date(now));
      if (drive !== null) {
        expect([drive.window, drive.editWindow?.state], now).toEqual([window, edit]);
      }
    }
    const kp = ad(repoDrive('kp_cons_2024'));
    expect(publicAdvertisementAt(kp, new Date(LAST)).window).toBe('open');
    expect(publicAdvertisementAt(kp, new Date(END))).toEqual({
      ...kp,
      window: 'closed',
      editWindow: null,
    });
  });

  it('TC-R1-103-10 the check of the answer', () => {
    const good = {
      now: C3,
      advertisements: [...D4.map((code) => ad(repoDrive(code))), ad(tEdit()), ad(efr(), AREAS)],
    };
    const copy = (): typeof good => JSON.parse(JSON.stringify(good)) as typeof good;
    expect(parsePublicAdvertisementsResponse(copy())).toEqual(good);

    const more = copy();
    Object.assign(more, { extra: 1 });
    Object.assign(more.advertisements[0] ?? {}, { extra: 1 });
    expect(parsePublicAdvertisementsResponse(more)).toEqual(good);

    for (const key of Object.keys(good.advertisements[0] ?? {})) {
      if (key === 'officialPdf' || key === 'configVersion') continue;
      const bad = copy();
      Reflect.deleteProperty(bad.advertisements[0] ?? {}, key);
      expect(parsePublicAdvertisementsResponse(bad), key).toBeNull();
    }
    for (const change of [
      { ageOn: '2024-13-01' },
      {
        ages: [
          {
            who: null,
            minYears: '18',
            maxYears: 30,
            minServiceYears: null,
            minAgeAfterService: null,
          },
        ],
      },
      { fees: [{ who: null, paise: -1 }] },
      { rules: ['text'] },
      { moreRules: 'no' },
    ]) {
      const bad = copy();
      Object.assign(bad.advertisements[0] ?? {}, change);
      expect(parsePublicAdvertisementsResponse(bad), JSON.stringify(change)).toBeNull();
    }
    for (const bad of [null, [], {}, { now: 'x', advertisements: [] }, { now: C3 }]) {
      expect(parsePublicAdvertisementsResponse(bad)).toBeNull();
    }
  });

  it('TC-R1-131-21 the official PDF: missing is null, a wrong value refuses the answer', () => {
    const publishedAt = '2024-02-20T06:30:00.000Z';
    const answer = (officialPdf?: unknown): unknown => ({
      now: C3,
      advertisements: [
        { ...ad(repoDrive('kp_si_2023')), officialPdf: undefined },
        ...(officialPdf === undefined ? [] : [{ ...ad(repoDrive('kp_si_2023')), officialPdf }]),
      ],
    });
    const read = (value: unknown) =>
      parsePublicAdvertisementsResponse(value)?.advertisements.map((one) => one.officialPdf);
    expect(read(answer())).toEqual([null]);
    expect(read(answer(null))).toEqual([null, null]);
    const pdf = { sizeBytes: 5, publishedAt };
    expect(read(answer({ ...pdf, objectKey: 'x' }))).toEqual([null, pdf]);
    for (const bad of [
      'x',
      {},
      { sizeBytes: -1, publishedAt },
      { sizeBytes: 5, publishedAt: 'x' },
    ]) {
      expect(read(answer(bad)), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it('TC-R1-144-06 the version of the drive: missing is null, a wrong value refuses the answer', () => {
    const drive = repoDrive('wbp_cons_2024');
    expect(ad(drive).configVersion).toBe(drive.facts.version);
    const facts = { ...drive.facts, version: 7 };
    expect(publicAdvertisementOf(facts, drive.rules, null).advertisement.configVersion).toBe(7);
    // The list of the home page does not have the number.
    expect(publicDriveAt(ad(drive), new Date(C3))).not.toHaveProperty('configVersion');

    const read = (configVersion: unknown): unknown =>
      parsePublicAdvertisementsResponse({
        now: C3,
        advertisements: [{ ...ad(drive), configVersion }],
      })?.advertisements[0]?.configVersion;
    expect(read(undefined)).toBeNull();
    expect(read(null)).toBeNull();
    expect(read(5)).toBe(5);
    for (const bad of [0, -1, 1.5, '5', {}]) {
      expect(read(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });
});
