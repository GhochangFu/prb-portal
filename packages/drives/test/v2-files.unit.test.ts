// R1-61 Task 6: the `v2` files of the 3 drives of 2024 (revamp §9.2 to §9.4.1). Each `v2.json`
// is its `v1.json` with the legacy fields, the help texts and the legacy preview checklist.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import { DRIVES_ROOT, driveBytes, drivePath, driveText } from './support/files.js';

interface Text {
  en: string;
  bn: string;
}
interface Option {
  code: string;
  label: Text;
}
interface Field {
  id: string;
  section: string;
  type: string;
  label: Text;
  help?: Text;
  required: boolean;
  showIf?: { op: string; field: string };
  maxLength?: number;
  options?: Option[];
  [key: string]: unknown;
}
interface DriveFile {
  version: number;
  previewChecklist?: string[];
  rules: { version: string; form: { fields: Field[] } };
  [key: string]: unknown;
}

const CONSTABLE = ['kp_cons_2024', 'wbp_cons_2024'] as const;
const SI = 'wbp_si_2024';
const ALL = [...CONSTABLE, SI] as const;

const BENGALI = /[ঀ-৿]/;

const MSP_AREAS: [string, string][] = [
  ['international', 'International competition'],
  ['national', 'National competition'],
  ['inter_university', 'Inter-university tournament'],
  ['school_games', 'National sports or games for school education'],
];

const MSP_DISCIPLINES: [string, string][] = [
  ['athletics', 'Athletics (including track and field events)'],
  ['badminton', 'Badminton'],
  ['basketball', 'Basketball'],
  ['boxing', 'Boxing'],
  ['cricket', 'Cricket'],
  ['cycling', 'Cycling'],
  ['football', 'Football'],
  ['gymnastics', 'Gymnastics'],
  ['hockey', 'Hockey'],
  ['judo', 'Judo'],
  ['kabaddi', 'Kabaddi'],
  ['kho_kho', 'Kho-kho'],
  ['rifle_shooting', 'Rifle shooting'],
  ['swimming', 'Swimming'],
  ['table_tennis', 'Table tennis'],
  ['tennis', 'Tennis'],
  ['volleyball', 'Volleyball'],
  ['weightlifting', 'Weightlifting'],
  ['wrestling', 'Wrestling'],
];

const HELP_GENDER =
  'Select your gender correctly. If it is wrong, the Board will cancel your candidature at any time during the recruitment.';
const HELP_CATEGORY =
  'Select the category of your caste certificate issued by the Government of West Bengal. If you do not have one, select General (UR).';
const HELP_PAPER = 'Choose carefully. You cannot change this choice later.';

const NCO_LABEL = 'Do you belong to the exempted category?';
// Owner answer OQ1 (2026-12-17): MSP is the Meritorious Sports Person quota.
const MSP_LABEL: Text = {
  en: 'Are you a Meritorious Sports Person?',
  bn: 'আপনি কি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন)?',
};
// Owner answer of 2026-12-17 (after PR #101): the 2 dates of the MSP question have the meaning of
// the legacy form (item 14c "Represented in game / event ... From Date / To Date").
const MSP_DATE_LABELS: Record<string, Text> = {
  msp_from: {
    en: 'Represented in the game or event: from date',
    bn: 'খেলা বা ইভেন্টে প্রতিনিধিত্ব: শুরুর তারিখ',
  },
  msp_to: {
    en: 'Represented in the game or event: to date',
    bn: 'খেলা বা ইভেন্টে প্রতিনিধিত্ব: শেষের তারিখ',
  },
};
const MSP_DATE_OLD_LABELS: Record<string, string> = {
  msp_from: 'Military service from',
  msp_to: 'Military service to',
};
const NCO_REGISTRATION_LABEL =
  'Registration and NCO no. issued by the labour department, Govt. of W.B.';

const CHECKLIST_CONSTABLE = [
  'name',
  'father_name',
  'mother_name',
  'gender',
  'category',
  'birth_date',
  'service_group',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'msp',
  'community',
  'nco',
  'nco_registration_no',
];
const CHECKLIST_SI = [
  'name',
  'father_name',
  'mother_name',
  'gender',
  'category',
  'birth_date',
  'departmental',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'community',
];

/** The new fields of each drive (TC-R1-61-67 to -69). */
const NEW_FIELDS: Record<string, string[]> = {
  kp_cons_2024: [
    'govt_employed',
    'govt_organisation',
    'criminal_case',
    'nco_registration_no',
    'msp_area',
    'msp_discipline',
  ],
  wbp_cons_2024: [
    'govt_employed',
    'govt_organisation',
    'criminal_case',
    'nco_registration_no',
    'msp_area',
    'msp_discipline',
  ],
  wbp_si_2024: ['govt_employed', 'govt_organisation', 'criminal_case'],
};

/** The fields that get a `help` text in `v2` (TC-R1-61-68, -71). */
const HELP_FIELDS: Record<string, string[]> = {
  kp_cons_2024: ['gender', 'category', 'nco'],
  wbp_cons_2024: ['gender', 'category', 'nco'],
  wbp_si_2024: ['gender', 'category', 'paper_language'],
};

function parsed(code: string, name: string): DriveFile {
  return JSON.parse(driveText(code, name)) as DriveFile;
}

function v1(code: string): DriveFile {
  return parsed(code, 'v1.json');
}

function v2(code: string): DriveFile {
  return parsed(code, 'v2.json');
}

function fieldOf(file: DriveFile, id: string): Field {
  const field = file.rules.form.fields.find((entry) => entry.id === id);
  if (field === undefined) {
    throw new Error(`no field ${id}`);
  }
  return field;
}

/** A copy of a field without the keys. */
function withoutKeys(field: Field, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(field).filter(([key]) => !keys.includes(key)));
}

function ids(file: DriveFile): string[] {
  return file.rules.form.fields.map((field) => field.id);
}

function optionPairs(field: Field): [string, string][] {
  return (field.options ?? []).map((option) => [option.code, option.label.en]);
}

describe('TC-R1-61-04 the MSP lists of the v2 files', () => {
  it.each(CONSTABLE)('TC-R1-61-04 %s: area and discipline lists of revamp §9.4.1', (code) => {
    const file = v2(code);
    const area = fieldOf(file, 'msp_area');
    const discipline = fieldOf(file, 'msp_discipline');
    expect(optionPairs(area)).toStrictEqual(MSP_AREAS);
    expect(optionPairs(discipline)).toStrictEqual(MSP_DISCIPLINES);
    for (const option of [...(area.options ?? []), ...(discipline.options ?? [])]) {
      expect(option.label.bn, option.code).toBe(option.label.en);
    }
  });

  it('TC-R1-61-04 the 2 constable files have equal lists', () => {
    const [kp, wbp] = CONSTABLE.map((code) => v2(code));
    for (const id of ['msp_area', 'msp_discipline']) {
      expect(fieldOf(kp as DriveFile, id).options).toStrictEqual(
        fieldOf(wbp as DriveFile, id).options,
      );
    }
  });
});

describe('TC-R1-61-66 v2 differs from v1 only by the new content', () => {
  it.each(ALL)('TC-R1-61-66 %s: version and rules.version', (code) => {
    const file = v2(code);
    expect(file.version).toBe(2);
    expect(file.rules.version).toBe(`${code}.v2`);
  });

  it.each(ALL)('TC-R1-61-66 %s: without the new content v2 equals v1', (code) => {
    const old = v1(code);
    const file = v2(code);
    const fresh = new Set(NEW_FIELDS[code]);
    const helped = new Set(HELP_FIELDS[code]);
    const stripped = structuredClone(file);
    delete stripped.previewChecklist;
    stripped.version = old.version;
    stripped.rules.version = old.rules.version;
    stripped.rules.form.fields = stripped.rules.form.fields
      .filter((field) => !fresh.has(field.id))
      .map((field) => {
        const copy = { ...field };
        if (helped.has(field.id)) {
          delete copy.help;
        }
        if (['nco', 'msp', 'msp_from', 'msp_to'].includes(field.id)) {
          copy.label = fieldOf(old, field.id).label;
        }
        return copy;
      });
    expect(stripped).toEqual(old);
    // The key order of the file is the order of v1 (previewChecklist before rules).
    expect(Object.keys(file)).toStrictEqual([
      ...Object.keys(old).filter((key) => key !== 'rules'),
      'previewChecklist',
      'rules',
    ]);
  });

  it.each(CONSTABLE)(
    'TC-R1-61-66 %s: the msp label of v2 names the Meritorious Sports Person quota',
    (code) => {
      const { label, ...rest } = fieldOf(v2(code), 'msp');
      const { label: oldLabel, ...oldRest } = fieldOf(v1(code), 'msp');
      expect(label).toStrictEqual(MSP_LABEL);
      expect(oldLabel.en).toBe('Military service');
      expect(rest).toStrictEqual(oldRest);
    },
  );

  it.each(CONSTABLE)(
    'TC-R1-61-66 %s: the msp dates of v2 name the game or event of the legacy form',
    (code) => {
      for (const id of ['msp_from', 'msp_to']) {
        const { label, ...rest } = fieldOf(v2(code), id);
        const { label: oldLabel, ...oldRest } = fieldOf(v1(code), id);
        expect(label, id).toStrictEqual(MSP_DATE_LABELS[id]);
        expect(oldLabel.en, id).toBe(MSP_DATE_OLD_LABELS[id]);
        expect(rest, id).toStrictEqual(oldRest);
      }
    },
  );

  it('TC-R1-61-66 wbp_si_2024: no v1 field changes other than its help', () => {
    const old = v1(SI);
    const file = v2(SI);
    for (const field of old.rules.form.fields) {
      const { help, ...rest } = fieldOf(file, field.id);
      expect(rest, field.id).toEqual(field);
      expect(help === undefined, field.id).toBe(!HELP_FIELDS[SI]?.includes(field.id));
    }
  });

  it.each(ALL)('TC-R1-61-66 %s: each new field comes after the field of its showIf', (code) => {
    const order = ids(v2(code));
    for (const id of NEW_FIELDS[code] ?? []) {
      const field = fieldOf(v2(code), id);
      if (field.showIf !== undefined) {
        expect(order.indexOf(id), id).toBeGreaterThan(order.indexOf(field.showIf.field));
      }
    }
  });

  it.each(ALL)('R1-61 P14 %s: the order of the new fields', (code) => {
    const order = ids(v2(code));
    const after = (id: string) => order[order.indexOf(id) + 1];
    expect(order.slice(order.indexOf('ews') + 1, order.indexOf('ews') + 4)).toStrictEqual([
      'govt_employed',
      'govt_organisation',
      'criminal_case',
    ]);
    if (code !== SI) {
      expect(after('nco')).toBe('nco_registration_no');
      expect(order.slice(order.indexOf('msp_to') + 1, order.indexOf('msp_to') + 3)).toStrictEqual([
        'msp_area',
        'msp_discipline',
      ]);
    }
  });

  it.each(ALL)('TC-R1-61-66 %s: the loader accepts v2', (code) => {
    const result = loadDriveConfig(driveBytes(code, 'v2.json'), drivePath(code, 'v2.json'));
    expect(result.ok ? [] : result.errors).toStrictEqual([]);
  });
});

describe('TC-R1-61-67 MSP area and discipline fields', () => {
  it.each(CONSTABLE)('TC-R1-61-67 %s', (code) => {
    for (const id of ['msp_area', 'msp_discipline']) {
      const field = fieldOf(v2(code), id);
      expect(field.type, id).toBe('pick_list');
      expect(field.section, id).toBe('service');
      expect(field.required, id).toBe(true);
      expect(field.showIf, id).toStrictEqual({ op: 'is_true', field: 'msp' });
      expect(field.label.en.length, id).toBeGreaterThan(0);
      expect(field.label.bn, id).toMatch(BENGALI);
    }
    expect(fieldOf(v2(code), 'msp_area').label.en).toBe('MSP area');
    expect(fieldOf(v2(code), 'msp_discipline').label.en).toBe('MSP discipline');
  });
});

describe('TC-R1-61-68 NCO registration field', () => {
  it.each(CONSTABLE)('TC-R1-61-68 %s: nco_registration_no', (code) => {
    const field = fieldOf(v2(code), 'nco_registration_no');
    expect(field.type).toBe('text');
    expect(field.maxLength).toBe(30);
    expect(field.section).toBe('service');
    expect(field.required).toBe(true);
    expect(field.showIf).toStrictEqual({ op: 'is_true', field: 'nco' });
    expect(field.label.en).toBe(NCO_REGISTRATION_LABEL);
    expect(field.label.bn).toMatch(BENGALI);
  });

  it.each(CONSTABLE)('TC-R1-61-68 %s: the label and the help of nco', (code) => {
    const field = fieldOf(v2(code), 'nco');
    expect(field.label.en).toBe(NCO_LABEL);
    expect(field.label.bn).toMatch(BENGALI);
    expect(field.label.bn).not.toBe(fieldOf(v1(code), 'nco').label.bn);
    expect(field.help?.en).toContain('labour department, Govt. of W.B.');
    expect(field.help?.bn).toMatch(BENGALI);
    expect(withoutKeys(field, 'label', 'help')).toStrictEqual(
      withoutKeys(fieldOf(v1(code), 'nco'), 'label'),
    );
  });
});

describe('TC-R1-61-69 government employment and criminal investigation', () => {
  it.each(ALL)('TC-R1-61-69 %s', (code) => {
    const file = v2(code);
    const employed = fieldOf(file, 'govt_employed');
    expect(employed).toMatchObject({ type: 'yes_no', section: 'personal', required: true });
    expect(employed.showIf).toBeUndefined();
    const organisation = fieldOf(file, 'govt_organisation');
    expect(organisation).toMatchObject({
      type: 'text',
      section: 'personal',
      maxLength: 200,
      required: true,
    });
    expect(organisation.showIf).toStrictEqual({ op: 'is_true', field: 'govt_employed' });
    const criminal = fieldOf(file, 'criminal_case');
    expect(criminal).toMatchObject({ type: 'yes_no', section: 'personal', required: true });
    expect(criminal.showIf).toBeUndefined();
    expect(employed.label.en).toBe('Employed in a government organisation');
    expect(organisation.label.en).toBe('Name of the organisation');
    expect(criminal.label.en).toBe('Criminal investigation involving moral turpitude');
    for (const field of [employed, organisation, criminal]) {
      expect(field.label.bn, field.id).toMatch(BENGALI);
    }
  });
});

describe('TC-R1-61-70 the SI file has no MSP and no NCO fields', () => {
  it('TC-R1-61-70 wbp_si_2024: 16 fields', () => {
    const order = ids(v2(SI));
    for (const id of [
      'msp',
      'msp_area',
      'msp_discipline',
      'msp_from',
      'msp_to',
      'nco',
      'nco_registration_no',
    ]) {
      expect(order, id).not.toContain(id);
    }
    expect(order).toHaveLength(16);
    expect(order).toEqual(
      expect.arrayContaining([
        ...ids(v1(SI)),
        'govt_employed',
        'govt_organisation',
        'criminal_case',
      ]),
    );
  });
});

describe('TC-R1-61-71 help texts of §9.3', () => {
  it.each(ALL)('TC-R1-61-71 %s', (code) => {
    const file = v2(code);
    expect(fieldOf(file, 'gender').help?.en).toBe(HELP_GENDER);
    // The legacy note is firm: the candidature "will be cancelled" (design §13 call 5).
    expect(fieldOf(file, 'gender').help?.bn).toMatch(/বাতিল করবে।$/);
    expect(fieldOf(file, 'gender').help?.bn).not.toContain('করতে পারে');
    expect(fieldOf(file, 'category').help?.en).toBe(HELP_CATEGORY);
    expect(fieldOf(file, 'category').help?.bn).toContain('পশ্চিমবঙ্গ');
    // paper_language has a help text only in S2 (the constable files have no such field).
    const paper = file.rules.form.fields.find((field) => field.id === 'paper_language');
    expect(paper?.help !== undefined).toBe(code === SI);
    for (const field of file.rules.form.fields) {
      if (field.help === undefined) {
        continue;
      }
      expect(field.help.bn, field.id).toMatch(BENGALI);
      expect(Array.from(field.help.en).length, field.id).toBeLessThanOrEqual(2000);
      expect(Array.from(field.help.bn).length, field.id).toBeLessThanOrEqual(2000);
    }
  });

  it('TC-R1-61-71 wbp_si_2024: the Paper-III note', () => {
    expect(fieldOf(v2(SI), 'paper_language').help?.en).toBe(HELP_PAPER);
  });
});

describe('TC-R1-61-123 the v2 preview checklists', () => {
  it.each(CONSTABLE)('TC-R1-61-123 %s', (code) => {
    expect(v2(code).previewChecklist).toStrictEqual(CHECKLIST_CONSTABLE);
  });

  it('TC-R1-61-123 wbp_si_2024', () => {
    const list = v2(SI).previewChecklist;
    expect(list).toStrictEqual(CHECKLIST_SI);
    for (const id of ['msp', 'nco', 'nco_registration_no']) {
      expect(list, id).not.toContain(id);
    }
  });

  it.each(ALL)(
    'TC-R1-61-123 %s: no domicile, state, contact, Aadhaar, photo or signature',
    (code) => {
      const list = v2(code).previewChecklist ?? [];
      for (const id of [
        'domicile_state',
        'perm_state',
        'mobile',
        'aadhaar',
        'email',
        'photo',
        'signature',
      ]) {
        expect(list, id).not.toContain(id);
      }
      const result = loadDriveConfig(driveBytes(code, 'v2.json'), drivePath(code, 'v2.json'));
      expect(result.ok && result.facts.previewChecklist).toStrictEqual(list);
    },
  );

  it('TC-R1-61-123 kp_si_2023 has no v2', () => {
    expect(existsSync(new URL('kp_si_2023/v2.json', DRIVES_ROOT))).toBe(false);
  });
});
